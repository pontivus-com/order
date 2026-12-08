import { type CoordinatorRuntime, withRepositoryMutation, withWorkItemOperatorMutation } from "./runtime.ts";
import { type ArtifactRef, type AuthorityLayer, type EvidenceRef, type Run, type RunEvent, type RunEventPayload, type StageDecisionCommand, type WorkItemId, evidenceRefsInPayload } from "../core/contracts.ts";
import { type PreSignoffStage, evaluateStageConformance, isPreSignoffStage } from "../core/governance.ts";
import { currentStageCompletionArtifacts, getArtifact, getWorkItem, resolveStageContextState } from "./authority.ts";
import { validateTaskDefinitions } from "./approval-authority.ts";
import { loadValidatedProjectManifest, repositoryPatternMatches } from "../shell/project.ts";
import { allowedR1CompletionsForSchema, authorityDispositionOwnerRefs, validateStageDocumentStructure, workItemDocumentPath } from "../core/work-item-source.ts";
import { canonicalJson } from "../core/canonical.ts";
import { readWorkingTreeFile, readWorkingTreeFileIfPresent } from "../shell/repository.ts";
import { nowIsoDateTime, sha256 } from "../shell/runtime.ts";
import { isDeterministicTaskBlockFailure, parseSignedTaskBlockFromPlan } from "../core/execution.ts";
import { productiveInvocationFailure } from "../shell/opencode.ts";
import { appendRunEvent, getRun, listRunEvents, updateRun } from "./run.ts";
import { storeArtifactDependency, updateWorkItemLifecycle, withTransaction } from "../shell/sqlite.ts";
import { transitionWorkItem } from "../core/lifecycle.ts";
import { stageSessionMaterialIsCurrent } from "./stage-currentness.ts";
import { adoptArtifactProposalUnlocked, proposalDisposition } from "./proposal-publication.ts";
import { preSignoffRank, startAcceptedConformanceRunUnlocked } from "./stage.ts";
import { persistProviderEvents } from "./run-evidence";
import { deriveProposalDecision, durableDecisionCompletionIsAdmitted, stageRunInteraction } from "../core/stage-admission";

export const persistStageCompletionBatch = async (
  runtime: CoordinatorRuntime,
  run: Run,
  payloads: readonly RunEventPayload[],
  completionPayload: Extract<RunEventPayload, { tag: "STAGE_COMPLETED" }>,
  offeredArtifacts: readonly ArtifactRef[],
  assertOwner: () => void,
  confirmTurn: () => readonly EvidenceRef[],
  historicalDecisionEvidence: readonly RunEvent[] = [],
): Promise<Readonly<{ run: Run; persisted: readonly RunEvent[] }>> => {
  const completion = completionPayload.completion;
  if (!isPreSignoffStage(run.stage) || completion.stage !== run.stage) {
    throw new TypeError("stage completion does not match Run stage");
  }

  const workItem = getWorkItem(runtime, run.workItemId);
  const manifest = await loadValidatedProjectManifest(workItem.repositoryRoot);
  const expectedOutputPath = workItemDocumentPath(
    manifest.workItems.root,
    workItem.id,
    run.stage,
  );
  const outputArtifacts = completionPayload.artifactRefIds.map((id) =>
    getArtifact(runtime, id)
  );
  const offeredById = new Map(offeredArtifacts.map((artifact) => [artifact.id, artifact]));
  const outputEvaluation = evaluateStageConformance(
    run.stage,
    workItem.id,
    expectedOutputPath,
    outputArtifacts,
  );
  let outputConformanceFailure =
    outputEvaluation.tag === "FAIL" ? outputEvaluation.summary : null;
  let conformanceOwnerFailure: ConformanceOwnerFailure | null = null;
  if (
    outputConformanceFailure === null &&
    (outputArtifacts.length !== 1 || !outputArtifacts.every((artifact) => {
      const offered = offeredById.get(artifact.id);
      return offered !== undefined && canonicalJson(offered) === canonicalJson(artifact);
    }))
  ) {
    outputConformanceFailure =
      "stage completion must bind exactly one current offered output identity";
  }
  let producingOutput: ArtifactRef | null = null;
  if (outputEvaluation.tag === "PASS") {
    const bytes = readWorkingTreeFile(
      workItem.repositoryRoot,
      outputEvaluation.output.repositoryPath,
    );
    if (sha256(bytes) !== outputEvaluation.output.sha256) {
      outputConformanceFailure = "stage completion references stale output bytes";
    } else {
      try {
        const markdown = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        validateStageDocumentStructure(
          workItem.schemaId,
          run.stage,
          markdown,
        );
        for (const authorityRef of authorityDispositionOwnerRefs(
          workItem.schemaId,
          run.stage,
          markdown,
        )) {
          const ownerPath = manifest.refs[authorityRef];
          if (ownerPath === undefined) {
            throw new TypeError(
              `functional authority disposition references unresolved owner: ${authorityRef}`,
            );
          }
          if (
            !manifest.authority.p3.some((pattern) =>
              repositoryPatternMatches(pattern, ownerPath)
            )
          ) {
            throw new TypeError(
              `functional authority disposition owner is not canonical P3 authority: ${authorityRef}`,
            );
          }
        }
        producingOutput = outputEvaluation.output;
      } catch (error) {
        outputConformanceFailure =
          error instanceof Error ? error.message : String(error);
      }
    }
  }

  let current: Awaited<ReturnType<typeof resolveStageContextState>>;
  try {
    current = await resolveStageContextState(runtime, workItem, run.stage, true, producingOutput);
  } catch (error) {
    if (!workItem.schemaId.endsWith("-v2") || producingOutput === null) throw error;
    outputConformanceFailure = error instanceof Error ? error.message : String(error);
    current = await resolveStageContextState(runtime, workItem, run.stage, true, null);
  }
  // Earliest feasible PLAN proof: prove task-block grammar plus mechanically
  // resolvable signed refs, gates, concerns, changeSurface and dependencies
  // against the exact adopted PLAN and the currently available material. A
  // future R3 artifact is not required here; R3 still re-proves the full closure.
  if (outputConformanceFailure === null && run.stage === "PLAN" && producingOutput !== null) {
    try {
      const planBytes = readWorkingTreeFile(
        workItem.repositoryRoot,
        producingOutput.repositoryPath,
      );
      if (sha256(planBytes) !== producingOutput.sha256) {
        throw new TypeError("PLAN task-definition proof references stale PLAN bytes");
      }
      // Existing canonical parser owner: one grammar/task-block meaning, shared
      // with authority.ts; no stage-local parser or schema policy.
      parseSignedTaskBlockFromPlan(planBytes);
      await validateTaskDefinitions(
        workItem,
        manifest,
        [...current.context.artifacts, ...outputArtifacts],
        planBytes,
      );
    } catch (error) {
      const summary = error instanceof Error ? error.message : String(error);
      if (isDeterministicTaskBlockFailure(error)) {
        conformanceOwnerFailure = Object.freeze({
          owner: "PLAN",
          defectiveLayer: "P7",
          summary: `adopted PLAN has a proved deterministic task-definition defect: ${summary}`,
        });
      } else {
        outputConformanceFailure = summary;
      }
    }
  }
  const staleReturnTo = current.staleStage ??
    (current.context.contextHash !== run.contextHash &&
      (!workItem.schemaId.endsWith("-v2") || outputConformanceFailure === null)
      ? run.stage : null);

  if (outputConformanceFailure === null && run.stage === "R3" &&
      completion.outcome === "READY_FOR_SIGNOFF") {
    try {
      const plans = current.context.artifacts.filter(
        (artifact) =>
          artifact.workItemId === workItem.id &&
          artifact.role === "PLAN",
      );
      if (plans.length !== 1 || plans[0] === undefined) {
        throw new TypeError(
          "R3 READY_FOR_SIGNOFF requires exactly one current PLAN artifact",
        );
      }
      const planBytes = readWorkingTreeFile(
        workItem.repositoryRoot,
        plans[0].repositoryPath,
      );
      if (sha256(planBytes) !== plans[0].sha256) {
        throw new TypeError(
          "R3 READY_FOR_SIGNOFF references stale PLAN bytes",
        );
      }
      // Same authoritative parser as PLAN completion and authority.ts; R3 may
      // only judge the exact adopted task block, never create a second one.
      parseSignedTaskBlockFromPlan(planBytes);
      await validateTaskDefinitions(
        workItem,
        manifest,
        [...current.context.artifacts, ...outputArtifacts],
        planBytes,
      );
    } catch (error) {
      const summary = error instanceof Error ? error.message : String(error);
      if (isDeterministicTaskBlockFailure(error)) {
        // Positive proof of an adopted upstream defect. Return to its owner with
        // the exact failed predicate; never repair the PLAN or invent an R3 verdict.
        conformanceOwnerFailure = Object.freeze({
          owner: "PLAN",
          defectiveLayer: "P7",
          summary: `adopted PLAN has a proved deterministic task-definition defect: ${summary}`,
        });
      } else {
        // Missing/stale PLAN bytes or unresolved context are operational
        // prerequisites, not evidence of an upstream defect or a defective R3
        // output. Fail closed without a synthetic owner return.
        throw productiveInvocationFailure("PRECONDITION_FAILED", error);
      }
    }
  }

  const allowedR1Completions =
    completion.stage === "R1"
      ? allowedR1CompletionsForSchema(workItem.schemaId)
      : null;
  const invalidR1Outcome =
    completion.stage === "R1" &&
    (
      allowedR1Completions === null ||
      !allowedR1Completions.includes(completion.outcome)
    );

  const currentBeforeSettlement = getRun(runtime, run.id);
  if (currentBeforeSettlement.status === "CANCELLED") return {run:currentBeforeSettlement,persisted:[]};
  assertOwner();
  const currentMaterial = await stageSessionMaterialIsCurrent(runtime, workItem, currentBeforeSettlement, current.context);
  if (!currentMaterial && staleReturnTo === null && outputConformanceFailure === null) {
    throw productiveInvocationFailure("PRECONDITION_FAILED", new TypeError("stage material changed before conformance settlement"));
  }
  const sourceCurrentBeforeSettlementBytes = readWorkingTreeFileIfPresent(
    workItem.repositoryRoot,
    workItem.sourcePath,
  );
  const sourceCurrentBeforeSettlement = sha256(sourceCurrentBeforeSettlementBytes ?? new Uint8Array()) ===
    workItem.sourceSha256;
  const sourceReturnTo = sourceCurrentBeforeSettlement ? null : "R1";
  return withTransaction(runtime.database, () => {
    const currentRun = getRun(runtime, run.id);
    if (currentRun.status === "CANCELLED") {
      return { run: currentRun, persisted: [] };
    }
    if (currentRun.status !== "RUNNING") {
      throw new TypeError(
        `STAGE Run cannot accept provider result from status ${currentRun.status}`,
      );
    }
    assertOwner();

    const currentWorkItem = getWorkItem(runtime, run.workItemId);
    if (currentWorkItem.stage !== workItem.stage || currentWorkItem.status !== "ACTIVE" ||
        currentRun.contextHash !== run.contextHash) {
      throw new TypeError("stage completion owner changed during the productive turn");
    }
    const sourceCurrentAtSettlementBytes = readWorkingTreeFileIfPresent(
      currentWorkItem.repositoryRoot,
      currentWorkItem.sourcePath,
    );
    const sourceCurrentAtSettlement = sha256(sourceCurrentAtSettlementBytes ?? new Uint8Array()) ===
      currentWorkItem.sourceSha256;
    const settlementReturnTo = sourceCurrentAtSettlement
      ? (sourceReturnTo ?? staleReturnTo)
      : "R1";
    if (outputConformanceFailure === null && producingOutput !== null) {
      const currentBindings = currentStageCompletionArtifacts(runtime, currentWorkItem, completion.stage);
      const currentBinding = currentBindings.find((artifact) => artifact.id === producingOutput!.id);
      if (currentBinding === undefined ||
          canonicalJson(currentBinding) !== canonicalJson(producingOutput) ||
          sha256(readWorkingTreeFile(currentWorkItem.repositoryRoot, producingOutput.repositoryPath)) !== producingOutput.sha256) {
        outputConformanceFailure = "stage completion binding changed after the productive prompt";
      }
    }
    const completionEvidence = [...new Map(
      [...confirmTurn(), ...payloads.flatMap(evidenceRefsInPayload)]
        .map(ref => [ref.relativePath + "\0" + ref.sha256, ref] as const),
    ).values()];
    assertOwner();
    const persisted = persistProviderEvents(runtime, currentRun, payloads);
    if (!durableDecisionCompletionIsAdmitted(
      currentRun,
      listRunEvents(runtime, currentRun.id),
      historicalDecisionEvidence,
    )) {
      throw new TypeError(
        "STAGE completion lacks rationale for the exact selected decision input",
      );
    }

    if (settlementReturnTo !== null) {
      const transition = transitionWorkItem(currentWorkItem, {
        tag: "LIFECYCLE_ARTIFACT_CHANGED",
        owner: settlementReturnTo,
      });
      appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_FAILED",
        stage: run.stage,
        defectiveLayer: null,
        summary:
          current.staleStage === null
            ? "stage context changed before promotion"
            : `upstream conformance is missing or stale: ${current.staleStage}`,
        evidence: [],
      });
      updateWorkItemLifecycle(runtime.database, run.workItemId, transition);
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    if (conformanceOwnerFailure !== null) {
      const transition = transitionWorkItem(currentWorkItem, {
        tag: "LIFECYCLE_ARTIFACT_CHANGED",
        owner: conformanceOwnerFailure.owner,
      });
      appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_FAILED",
        stage: run.stage,
        defectiveLayer: conformanceOwnerFailure.defectiveLayer,
        summary: conformanceOwnerFailure.summary,
        evidence: completionEvidence,
      });
      updateWorkItemLifecycle(runtime.database, workItem.id, transition);
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    if (outputConformanceFailure !== null) {
      const transition = transitionWorkItem(currentWorkItem, {
        tag: "LIFECYCLE_ARTIFACT_CHANGED",
        owner: completion.stage,
      });
      appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_FAILED",
        stage: run.stage,
        defectiveLayer: null,
        summary: outputConformanceFailure,
        evidence: [],
      });
      updateWorkItemLifecycle(runtime.database, workItem.id, transition);
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    if (invalidR1Outcome) {
      const transition = transitionWorkItem(currentWorkItem, {
        tag: "LIFECYCLE_ARTIFACT_CHANGED",
        owner: "R1",
      });
      appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_FAILED",
        stage: "R1",
        defectiveLayer: null,
        summary:
          `R1 outcome ${completion.outcome} is invalid for schema ${workItem.schemaId}`,
        evidence: [],
      });
      updateWorkItemLifecycle(runtime.database, workItem.id, transition);
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    const transition = transitionWorkItem(
      currentWorkItem,
      { tag: "STAGE_COMPLETED", completion },
      allowedR1Completions,
    );
    for (const output of outputArtifacts) {
      for (const dependency of current.context.artifacts) {
        if (output.id === dependency.id) continue;
        storeArtifactDependency(
          runtime.database,
          output.id,
          dependency.id,
        );
      }
    }
    appendRunEvent(runtime, run.id, {
      tag: "CONFORMANCE_PASSED",
      stage: run.stage,
      outputArtifactRefIds: outputArtifacts.map((artifact) => artifact.id),
      contextHash: current.context.contextHash,
      evidence: completionEvidence,
    });
    updateWorkItemLifecycle(runtime.database, workItem.id, transition);
    return {
      persisted,
      run: updateRun(runtime, run.id, {
        status: "COMPLETED",
        endedAt: nowIsoDateTime(),
      }),
    };
  });
};
const submitStageDecisionUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: StageDecisionCommand,
): Promise<RunEvent> => {
  const run = getRun(runtime, command.expectedRunId);
  if (run.workItemId !== workItemId || run.role !== "STAGE")
    throw new TypeError("stage decision requires the exact current STAGE Run");
  const workItem = getWorkItem(runtime, workItemId);
  if (workItem.stage !== command.expectedStage || workItem.status !== "ACTIVE")
    throw new TypeError("stage decision requires the exact current active owner");
  const signoffOwner = command.expectedStage === "AWAITING_SIGNOFF";
  if (!signoffOwner && !isPreSignoffStage(workItem.stage))
    throw new TypeError("stage decision requires a pre-signoff owner");
  // P6 §11.1: before first admission and at sign-off the controlling
  // predecessor is the terminal R3 completion Run, never a fabricated Run.
  if (signoffOwner && (run.stage !== "R3" || run.status !== "COMPLETED"))
    throw new TypeError("sign-off return requires the exact terminal R3 Run");

  const owningStage = workItem.stage as "R1" | "R2" | "DESIGN" | "PLAN" | "R3" | "AWAITING_SIGNOFF";
  const events = listRunEvents(runtime, run.id);
  const latest = events.at(-1)?.sequence ?? 0;
  if (command.expectedRunEventSequence !== latest)
    throw new TypeError("stage decision event sequence is stale");
  if (!signoffOwner && stageRunInteraction(run, events).tag !== "OPEN")
    throw new TypeError("stage decision requires a settled OPEN interaction");
  if (runtime.stageTurnTasks.has(run.id))
    throw new TypeError("stage decision cannot precede an owning turn");
  if (deriveProposalDecision(events).tag === "ADOPTION_IN_PROGRESS")
    throw new TypeError("a durable publication intent must be reconciled before a stage decision");
  // A still-open required question must be answered before acceptance.
  if (events.some((event) => event.event.tag === "HUMAN_INPUT_REQUESTED" &&
      !events.some((answer) => answer.sequence > event.sequence &&
        answer.event.tag === "HUMAN_INPUT_RECEIVED" &&
        (answer.event.requestEventId === null || answer.event.requestEventId === event.id))))
    throw new TypeError("stage decision requires the outstanding question to be answered");

  const decision = command.decision;
  const acceptedTarget = decision.tag === "ACCEPT" ? decision.target : null;
  const returnTo = decision.tag === "RETURN" ? decision.returnTo : null;
  if (decision.tag === "ACCEPT" && signoffOwner)
    throw new TypeError("sign-off is the only authorization at AWAITING_SIGNOFF");
  if (decision.tag === "ACCEPT" && acceptedTarget !== null) {
    const outcome = events.find((event) => event.id === decision.outcomeEventId);
    if (outcome?.event.tag !== "STAGE_OUTCOME_PROPOSED" || outcome.runId !== run.id ||
        outcome.event.completion.stage !== workItem.stage)
      throw new TypeError("ACCEPT requires the still-current typed outcome of this stage");
    if (events.some((event) => event.sequence > outcome.sequence && (
        event.event.tag === "ARTIFACT_PROPOSAL_CREATED" ||
        event.event.tag === "HUMAN_INPUT_RECEIVED" ||
        event.event.tag === "STAGE_DECISION_RECORDED")))
      throw new TypeError("the accepted outcome was superseded by later material");
    if (acceptedTarget.tag === "PROPOSAL") {
      const proposalId = acceptedTarget.proposalEventId;
      const proposal = events.find((event) => event.id === proposalId);
      if (proposal?.event.tag !== "ARTIFACT_PROPOSAL_CREATED" || proposal.runId !== run.id)
        throw new TypeError("ACCEPT requires an exact current draft of this Run");
    } else {
      const artifactId = acceptedTarget.artifactRefId;
      const artifact = getArtifact(runtime, artifactId);
      if (artifact.workItemId !== workItemId)
        throw new TypeError("ACCEPT requires an exact ArtifactRef of this WorkItem");
    }
    const recorded = withTransaction(runtime.database, () => {
      const current = listRunEvents(runtime, run.id);
      if ((current.at(-1)?.sequence ?? 0) !== command.expectedRunEventSequence)
        throw new TypeError("stage decision owner changed before commit");
      return appendRunEvent(runtime, run.id, {
        tag: "STAGE_DECISION_RECORDED",
        owningStage,
        decision,
      });
    });
    // CL-R02: accepting the stage and publishing its reviewed draft are one
    // operator decision. The adopted intent and guarded publication use the
    // existing owner; no second Adopt gate is exposed. An already published
    // ArtifactRef target is accepted without a write.
    if (acceptedTarget.tag === "PROPOSAL") {
      const proposalId = acceptedTarget.proposalEventId;
      const proposalEvent = events.find((candidate) => candidate.id === proposalId);
      if (proposalEvent?.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
        throw new TypeError("ACCEPT target is not the current reviewed draft");
      await withRepositoryMutation(
        runtime,
        workItem.repositoryRoot,
        [proposalEvent.event.targetPath],
        () => adoptArtifactProposalUnlocked(runtime, proposalId, false),
      );
    }
    // The decision durably precedes its internal effect. If conformance
    // admission fails, the recorded ACCEPT is recovered by the existing
    // reconciliation owner; it is never re-recorded or faked.
    await startAcceptedConformanceRunUnlocked(runtime, recorded.id);
    return recorded;
  }

  if (returnTo === null)
    throw new TypeError("stage decision requires an ACCEPT or RETURN outcome");
  const target: "R1" | "R2" | "DESIGN" | "PLAN" | "R3" = returnTo;
  if (!signoffOwner &&
      preSignoffRank[target] >= preSignoffRank[workItem.stage as keyof typeof preSignoffRank])
    throw new TypeError("RETURN requires an exact earlier reached owner");
  return withTransaction(runtime.database, () => {
    const current = listRunEvents(runtime, run.id);
    if ((current.at(-1)?.sequence ?? 0) !== command.expectedRunEventSequence)
      throw new TypeError("stage decision owner changed before commit");
    const recorded = appendRunEvent(runtime, run.id, {
      tag: "STAGE_DECISION_RECORDED",
      owningStage,
      decision,
    });
    // Settle the exact unaccepted head; a durable intent was fenced above.
    const draft = current.findLast((event) => event.event.tag === "ARTIFACT_PROPOSAL_CREATED");
    if (draft?.event.tag === "ARTIFACT_PROPOSAL_CREATED" &&
        proposalDisposition(runtime, draft) === null) {
      appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: draft.id,
        disposition: "REJECTED",
        adoptedArtifactRefId: null,
      });
    }
    // A sign-off return uses the already terminal R3 Run; it must not be
    // rewritten or fabricated as an active attempt.
    if (!signoffOwner) updateRun(runtime, run.id, {
      status: "CANCELLED", terminalClassification: null,
      endedAt: nowIsoDateTime(), providerSessionId: null,
    });
    updateWorkItemLifecycle(runtime.database, workItemId,
      transitionWorkItem(workItem, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: target }));
    return recorded;
  });
};
export const submitStageDecision = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: StageDecisionCommand,
): Promise<RunEvent> =>
  withWorkItemOperatorMutation(
    runtime,
    workItemId,
    () => submitStageDecisionUnlocked(runtime, workItemId, command),
  );
type ConformanceOwnerFailure = Readonly<{
  owner: PreSignoffStage;
  defectiveLayer: AuthorityLayer | null;
  summary: string;
}>;
