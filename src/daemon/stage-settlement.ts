import { canonicalJson } from "../core/canonical.ts";
import {
  type ArtifactRef,
  type ArtifactRefId,
  type AuthorityLayer,
  type EvidenceRef,
  evidenceRefsInPayload,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  type RunMode,
  type StageDecisionCommand,
  type StartWorkItemRun,
  type WorkItemId,
} from "../core/contracts.ts";
import { isDeterministicTaskBlockFailure, parseSignedTaskBlockFromPlan } from "../core/execution.ts";
import { evaluateStageConformance, isPreSignoffStage, type PreSignoffStage } from "../core/governance.ts";
import { stageRank, transitionWorkItem } from "../core/lifecycle.ts";
import {
  currentUnacceptedDraftHead,
  durableDecisionCompletionIsAdmitted,
  type AdmittedDraftStage,
  unresolvedStageSaveRequest,
  type StageDecisionInput,
  stageAcceptanceIsCurrent,
  stageDecisionIsAdmitted,
  stageReturnIsAdmitted,
} from "../core/stage-admission";
import { deriveReachedStages } from "../core/workflow-observation.ts";
import {
  allowedR1CompletionsForSchema,
  authorityDispositionOwnerRefs,
  validateStageDocumentStructure,
  workItemDocumentPath,
} from "../core/work-item-source.ts";
import { productiveInvocationFailure } from "../shell/opencode.ts";
import { loadValidatedProjectManifest, repositoryPatternMatches } from "../shell/project.ts";
import { readWorkingTreeFile, readWorkingTreeFileIfPresent } from "../shell/repository.ts";
import { nowIsoDateTime, sha256 } from "../shell/runtime.ts";
import { storeArtifactDependency, updateWorkItemLifecycle, withTransaction } from "../shell/sqlite.ts";
import { validateTaskDefinitions } from "./approval-authority.ts";
import {
  currentProducingStageArtifact,
  currentStageCompletionArtifacts,
  getArtifact,
  getWorkItem,
  listArtifacts,
  resolveStageContextState,
} from "./authority.ts";
import { proposalDisposition } from "./proposal-publication.ts";
import { appendRunEvent, getRun, getRunEvent, listRunEvents, listRuns, updateRun } from "./run.ts";
import {
  acceptedStageConformanceDecision,
  acceptedStageConformanceArtifactRefId,
  draftInputForStageRun,
  recordStageEntry,
  writeStageEntryEvidence,
} from "./run-history.ts";
import { persistProviderEvents } from "./run-evidence";
import type { CoordinatorRuntime } from "./runtime.ts";
import { stageSessionMaterialIsCurrent } from "./stage-currentness.ts";

type StageRunWake = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: RunMode | StartWorkItemRun,
  acceptedDecisionEventId?: RunEventId | null,
) => Promise<Run | null>;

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
  const expectedOutputPath = workItemDocumentPath(manifest.workItems.root, workItem.id, run.stage);
  const outputArtifacts = completionPayload.artifactRefIds.map((id) => getArtifact(runtime, id));
  const offeredById = new Map(offeredArtifacts.map((artifact) => [artifact.id, artifact]));
  const outputEvaluation = evaluateStageConformance(run.stage, workItem.id, expectedOutputPath, outputArtifacts);
  let outputConformanceFailure = outputEvaluation.tag === "FAIL" ? outputEvaluation.summary : null;
  let conformanceOwnerFailure: ConformanceOwnerFailure | null = null;
  if (
    outputConformanceFailure === null &&
    (outputArtifacts.length !== 1 ||
      !outputArtifacts.every((artifact) => {
        const offered = offeredById.get(artifact.id);
        return offered !== undefined && canonicalJson(offered) === canonicalJson(artifact);
      }))
  ) {
    outputConformanceFailure = "stage completion must bind exactly one current offered output identity";
  }
  let producingOutput: ArtifactRef | null = null;
  if (outputEvaluation.tag === "PASS") {
    const bytes = readWorkingTreeFile(workItem.repositoryRoot, outputEvaluation.output.repositoryPath);
    if (sha256(bytes) !== outputEvaluation.output.sha256) {
      outputConformanceFailure = "stage completion references stale output bytes";
    } else {
      try {
        const markdown = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        validateStageDocumentStructure(workItem.schemaId, run.stage, markdown);
        for (const authorityRef of authorityDispositionOwnerRefs(workItem.schemaId, run.stage, markdown)) {
          const ownerPath = manifest.refs[authorityRef];
          if (ownerPath === undefined) {
            throw new TypeError(`functional authority disposition references unresolved owner: ${authorityRef}`);
          }
          if (!manifest.authority.p3.some((pattern) => repositoryPatternMatches(pattern, ownerPath))) {
            throw new TypeError(
              `functional authority disposition owner is not canonical P3 authority: ${authorityRef}`,
            );
          }
        }
        producingOutput = outputEvaluation.output;
      } catch (error) {
        outputConformanceFailure = error instanceof Error ? error.message : String(error);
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
      const planBytes = readWorkingTreeFile(workItem.repositoryRoot, producingOutput.repositoryPath);
      if (sha256(planBytes) !== producingOutput.sha256) {
        throw new TypeError("PLAN task-definition proof references stale PLAN bytes");
      }
      // Existing canonical parser owner: one grammar/task-block meaning, shared
      // with authority.ts; no stage-local parser or schema policy.
      parseSignedTaskBlockFromPlan(planBytes);
      await validateTaskDefinitions(workItem, manifest, [...current.context.artifacts, ...outputArtifacts], planBytes);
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
  const staleReturnTo =
    current.staleStage ??
    (current.context.contextHash !== run.contextHash &&
    (!workItem.schemaId.endsWith("-v2") || outputConformanceFailure === null)
      ? run.stage
      : null);

  if (outputConformanceFailure === null && run.stage === "R3" && completion.outcome === "READY_FOR_SIGNOFF") {
    try {
      const plans = current.context.artifacts.filter(
        (artifact) => artifact.workItemId === workItem.id && artifact.role === "PLAN",
      );
      if (plans.length !== 1 || plans[0] === undefined) {
        throw new TypeError("R3 READY_FOR_SIGNOFF requires exactly one current PLAN artifact");
      }
      const planBytes = readWorkingTreeFile(workItem.repositoryRoot, plans[0].repositoryPath);
      if (sha256(planBytes) !== plans[0].sha256) {
        throw new TypeError("R3 READY_FOR_SIGNOFF references stale PLAN bytes");
      }
      // Same authoritative parser as PLAN completion and authority.ts; R3 may
      // only judge the exact adopted task block, never create a second one.
      parseSignedTaskBlockFromPlan(planBytes);
      await validateTaskDefinitions(workItem, manifest, [...current.context.artifacts, ...outputArtifacts], planBytes);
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

  const allowedR1Completions = completion.stage === "R1" ? allowedR1CompletionsForSchema(workItem.schemaId) : null;
  const invalidR1Outcome =
    completion.stage === "R1" && (allowedR1Completions === null || !allowedR1Completions.includes(completion.outcome));

  const currentBeforeSettlement = getRun(runtime, run.id);
  if (currentBeforeSettlement.status === "CANCELLED") return { run: currentBeforeSettlement, persisted: [] };
  assertOwner();
  const currentMaterial = await stageSessionMaterialIsCurrent(
    runtime,
    workItem,
    currentBeforeSettlement,
    current.context,
  );
  if (!currentMaterial && staleReturnTo === null && outputConformanceFailure === null) {
    throw productiveInvocationFailure(
      "PRECONDITION_FAILED",
      new TypeError("stage material changed before conformance settlement"),
    );
  }
  const sourceCurrentBeforeSettlementBytes = readWorkingTreeFileIfPresent(workItem.repositoryRoot, workItem.sourcePath);
  return withTransaction(runtime.database, () => {
    const currentRun = getRun(runtime, run.id);
    if (currentRun.status === "CANCELLED") {
      return { run: currentRun, persisted: [] };
    }
    if (currentRun.status !== "RUNNING") {
      throw new TypeError(`STAGE Run cannot accept provider result from status ${currentRun.status}`);
    }
    assertOwner();

    const currentWorkItem = getWorkItem(runtime, run.workItemId);
    if (
      currentWorkItem.stage !== workItem.stage ||
      currentWorkItem.status !== "ACTIVE" ||
      currentRun.contextHash !== run.contextHash
    ) {
      throw new TypeError("stage completion owner changed during the productive turn");
    }
    const sourceCurrentAtSettlementBytes = readWorkingTreeFileIfPresent(
      currentWorkItem.repositoryRoot,
      currentWorkItem.sourcePath,
    );
    const sourceCurrentAtSettlement =
      sha256(sourceCurrentAtSettlementBytes ?? new Uint8Array()) === currentWorkItem.sourceSha256;
    const settlementReturnTo = sourceCurrentAtSettlement ? staleReturnTo : null;
    const sourceConflict = !sourceCurrentAtSettlement;
    if (outputConformanceFailure === null && producingOutput !== null) {
      const currentBindings = currentStageCompletionArtifacts(runtime, currentWorkItem, completion.stage);
      const currentBinding = currentBindings.find((artifact) => artifact.id === producingOutput?.id);
      if (
        currentBinding === undefined ||
        canonicalJson(currentBinding) !== canonicalJson(producingOutput) ||
        sha256(readWorkingTreeFile(currentWorkItem.repositoryRoot, producingOutput.repositoryPath)) !==
          producingOutput.sha256
      ) {
        outputConformanceFailure = "stage completion binding changed after the productive prompt";
      }
    }
    // A linked provider turn may only complete the exact human-accepted
    // outcome and artifact. Recheck inside the settlement transaction so a
    // different valid stage outcome cannot silently replace the ACCEPT.
    const start = listRunEvents(runtime, currentRun.id).find((event) => event.event.tag === "STAGE_STARTED");
    if (
      start?.event.tag === "STAGE_STARTED" &&
      "acceptedDecisionEventId" in start.event &&
      typeof start.event.acceptedDecisionEventId === "string"
    ) {
      const { decision: accepted, outcome } = acceptedStageConformanceDecision(runtime, currentRun);
      if (
        accepted.event.tag !== "STAGE_DECISION_RECORDED" ||
        accepted.event.decision.tag !== "ACCEPT" ||
        outcome.event.tag !== "STAGE_OUTCOME_PROPOSED" ||
        canonicalJson(outcome.event.completion) !== canonicalJson(completion)
      )
        throw new TypeError("accepted conformance outcome changed before settlement");
      const acceptedArtifactId = acceptedStageConformanceArtifactRefId(runtime, currentRun);
      if (completionPayload.artifactRefIds.length !== 1 || completionPayload.artifactRefIds[0] !== acceptedArtifactId)
        throw new TypeError("accepted conformance output differs from the accepted artifact");
    }
    const completionEvidence = [
      ...new Map(
        [...confirmTurn(), ...payloads.flatMap(evidenceRefsInPayload)].map(
          (ref) => [`${ref.relativePath}\0${ref.sha256}`, ref] as const,
        ),
      ).values(),
    ];
    assertOwner();
    const persisted = persistProviderEvents(runtime, currentRun, payloads);
    if (
      !durableDecisionCompletionIsAdmitted(
        currentRun,
        listRunEvents(runtime, currentRun.id),
        historicalDecisionEvidence,
      )
    ) {
      throw new TypeError("STAGE completion lacks rationale for the exact selected decision input");
    }

    if (sourceConflict || settlementReturnTo !== null) {
      const earlierOwner =
        !sourceConflict &&
        settlementReturnTo !== null &&
        stageRank(settlementReturnTo) < stageRank(currentWorkItem.stage)
          ? settlementReturnTo
          : null;
      const evidence = writeStageEntryEvidence(runtime, currentRun, {
        staleStage: current.staleStage,
        returnTo: settlementReturnTo,
        admittedContextHash: currentRun.contextHash,
        observedContextHash: current.context.contextHash,
        admittedSourceSha256: currentWorkItem.sourceSha256,
        observedSourceSha256: sourceCurrentAtSettlementBytes === null ? null : sha256(sourceCurrentAtSettlementBytes),
        observedSourceBeforeSettlementSha256:
          sourceCurrentBeforeSettlementBytes === null ? null : sha256(sourceCurrentBeforeSettlementBytes),
      });
      const failure = appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_FAILED",
        stage: run.stage,
        defectiveLayer: null,
        summary: sourceConflict
          ? "stage source changed without an admitted source mutation"
          : current.staleStage === null
            ? "stage context changed before promotion"
            : `upstream conformance is missing or stale: ${current.staleStage}`,
        evidence: [evidence],
      });
      if (earlierOwner !== null) {
        recordStageEntry(runtime, currentRun, currentWorkItem.stage, earlierOwner, {
          tag: "CONFORMANCE_RETURN",
          failureEventId: failure.id,
          evidence: [evidence],
        });
        updateWorkItemLifecycle(
          runtime.database,
          run.workItemId,
          transitionWorkItem(currentWorkItem, { tag: "CONFORMANCE_RETURN", owner: earlierOwner }),
        );
      }
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    if (conformanceOwnerFailure !== null) {
      const earlierOwner =
        stageRank(conformanceOwnerFailure.owner) < stageRank(currentWorkItem.stage)
          ? conformanceOwnerFailure.owner
          : null;
      const evidence = [
        ...completionEvidence,
        writeStageEntryEvidence(runtime, currentRun, {
          failure: conformanceOwnerFailure,
          contextHash: current.context.contextHash,
          admittedContextHash: currentRun.contextHash,
        }),
      ];
      const failure = appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_FAILED",
        stage: run.stage,
        defectiveLayer: conformanceOwnerFailure.defectiveLayer,
        summary: conformanceOwnerFailure.summary,
        evidence,
      });
      if (earlierOwner !== null) {
        recordStageEntry(runtime, currentRun, currentWorkItem.stage, earlierOwner, {
          tag: "CONFORMANCE_RETURN",
          failureEventId: failure.id,
          evidence,
        });
        updateWorkItemLifecycle(
          runtime.database,
          workItem.id,
          transitionWorkItem(currentWorkItem, { tag: "CONFORMANCE_RETURN", owner: earlierOwner }),
        );
      }
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    if (outputConformanceFailure !== null) {
      appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_FAILED",
        stage: run.stage,
        defectiveLayer: null,
        summary: outputConformanceFailure,
        evidence: [],
      });
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    if (invalidR1Outcome) {
      appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_FAILED",
        stage: "R1",
        defectiveLayer: null,
        summary: `R1 outcome ${completion.outcome} is invalid for schema ${workItem.schemaId}`,
        evidence: [],
      });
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
        storeArtifactDependency(runtime.database, output.id, dependency.id);
      }
    }
    const conformance = appendRunEvent(runtime, run.id, {
      tag: "CONFORMANCE_PASSED",
      stage: run.stage,
      outputArtifactRefIds: outputArtifacts.map((artifact) => artifact.id),
      contextHash: current.context.contextHash,
      evidence: completionEvidence,
    });
    if (isPreSignoffStage(transition.stage)) {
      const completed = persisted.find((event) => event.event.tag === "STAGE_COMPLETED");
      if (completed === undefined) throw new TypeError("stage promotion lacks persisted completion");
      recordStageEntry(runtime, run, currentWorkItem.stage, transition.stage, {
        tag: "CONFORMANCE",
        completionEventId: completed.id,
        conformanceEventId: conformance.id,
      });
    }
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
/** Post-ACCEPT internal conformance admission. The scheduling wake is the
 * existing stage.ts owner's startStageRunUnlocked, passed explicitly so this
 * lower settlement owner never imports its orchestration consumer. */
export const startAcceptedConformanceRunUnlocked = async (
  runtime: CoordinatorRuntime,
  decisionEventId: RunEventId,
  startStageRunUnlocked: StageRunWake,
): Promise<Run | null> => {
  const decision = getRunEvent(runtime, decisionEventId);
  if (decision.event.tag !== "STAGE_DECISION_RECORDED" || decision.event.decision.tag !== "ACCEPT") {
    throw new TypeError("conformance requires the exact human ACCEPT decision");
  }
  const predecessor = getRun(runtime, decision.runId);
  const workItem = getWorkItem(runtime, predecessor.workItemId);
  if (
    workItem.stage !== decision.event.owningStage ||
    workItem.status !== "ACTIVE" ||
    !isPreSignoffStage(workItem.stage)
  ) {
    throw new TypeError("conformance requires the current ACTIVE owning stage");
  }
  const target = decision.event.decision.target;
  let artifactRefId: ArtifactRefId;
  if (target.tag === "ARTIFACT") {
    artifactRefId = target.artifactRefId;
    if (getArtifact(runtime, artifactRefId).workItemId !== workItem.id) {
      throw new TypeError("conformance ArtifactRef is foreign to the WorkItem");
    }
  } else {
    const disposition = draftInputForStageRun(runtime, predecessor).events.find(
      (event) =>
        event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        event.event.proposalEventId === target.proposalEventId &&
        event.event.disposition === "ADOPTED",
    );
    if (
      disposition?.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
      disposition.event.adoptedArtifactRefId === null
    ) {
      throw new TypeError("conformance requires the exact adopted output of the accepted draft");
    }
    artifactRefId = disposition.event.adoptedArtifactRefId;
  }
  if (runtime.stageTurnTasks.has(predecessor.id)) {
    throw new TypeError("the accepted predecessor still owns a turn");
  }
  return startStageRunUnlocked(
    runtime,
    workItem.id,
    {
      mode: "INTERACTIVE",
      continueFromRunId: predecessor.id,
      expectedAdoptedArtifactRefId: artifactRefId,
    },
    decision.id,
  );
};

const stageReturnEffectsDrained = (
  runtime: CoordinatorRuntime,
  runs: readonly Run[],
  events: readonly RunEvent[],
  controllingRunId: Run["id"],
): boolean =>
  !runtime.schedulerStopped &&
  runtime.unprovedProcessSettlement === null &&
  unresolvedStageSaveRequest(events) === null &&
  runs.every(
    (run) =>
      !runtime.stageTurnTasks.has(run.id) &&
      !runtime.activeProviderDrains.has(run.id) &&
      ((run.id === controllingRunId && (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT")) ||
        (!runtime.activeProviders.has(run.id) && run.status !== "RUNNING" && run.status !== "WAITING_FOR_INPUT")) &&
      (run.executionTaskId === null || !runtime.executionDrives.has(run.executionTaskId)),
  );

export const submitStageDecisionUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: StageDecisionCommand,
  continueAccepted: (runtime: CoordinatorRuntime, decision: RunEvent) => Promise<Run | null>,
): Promise<RunEvent> => {
  const run = getRun(runtime, command.expectedRunId);
  if (run.workItemId !== workItemId || run.role !== "STAGE")
    throw new TypeError("stage decision requires the exact current STAGE Run");
  const workItem = getWorkItem(runtime, workItemId);
  const decision = command.decision;
  if (
    workItem.stage !== command.expectedStage ||
    (decision.tag === "ACCEPT"
      ? workItem.status !== "ACTIVE"
      : workItem.status !== "ACTIVE" && workItem.status !== "BLOCKED")
  )
    throw new TypeError("stage decision requires the exact current active or return-eligible owner");
  const signoffOwner = command.expectedStage === "AWAITING_SIGNOFF";
  if (!signoffOwner && !isPreSignoffStage(workItem.stage))
    throw new TypeError("stage decision requires a pre-signoff owner");
  // P6 §11.1: before first admission and at sign-off the controlling
  // predecessor is the terminal R3 completion Run, never a fabricated Run.
  if (signoffOwner && (workItem.status !== "ACTIVE" || run.stage !== "R3" || run.status !== "COMPLETED"))
    throw new TypeError("sign-off return requires the exact terminal R3 Run");

  const owningStage = workItem.stage as "R1" | "R2" | "DESIGN" | "PLAN" | "R3" | "AWAITING_SIGNOFF";
  const events = listRunEvents(runtime, run.id);
  const latest = events.at(-1)?.sequence ?? 0;
  if (command.expectedRunEventSequence !== latest) throw new TypeError("stage decision event sequence is stale");
  if (runtime.stageTurnTasks.has(run.id)) throw new TypeError("stage decision cannot precede an owning turn");

  const runs = listRuns(runtime, workItemId);
  const allEvents = runs.flatMap((value) => listRunEvents(runtime, value.id));
  const artifacts = listArtifacts(runtime, workItemId);
  const preSignoff = !signoffOwner && isPreSignoffStage(workItem.stage);
  // The current draft folds the exact admitted linked STAGE history, never a
  // WorkItem-wide event scan or the operator-interaction Run in isolation.
  const draftInput =
    run.stage === workItem.stage || signoffOwner
      ? draftInputForStageRun(runtime, run)
      : {
          workItemId,
          stage: workItem.stage as AdmittedDraftStage,
          runs,
          events: allEvents,
        };
  // RETURN must carry actual reached-stage evidence from the canonical pure
  // derivation, including the terminal R3 sign-off owner.
  const reachedStages = deriveReachedStages(workItem, runs, allEvents, artifacts, []);
  const manifest = decision.tag === "ACCEPT" ? await loadValidatedProjectManifest(workItem.repositoryRoot) : null;
  const currentArtifactRefId =
    manifest !== null && preSignoff && decision.tag === "ACCEPT" && decision.target.tag === "ARTIFACT"
      ? ((await currentProducingStageArtifact(runtime, workItem, manifest, workItem.stage as PreSignoffStage))?.id ??
        null)
      : null;
  const acceptedTarget = decision.tag === "ACCEPT" ? decision.target : null;
  const outcomeEvent = events.findLast((event) => event.event.tag === "STAGE_OUTCOME_PROPOSED");
  if (decision.tag === "ACCEPT" && signoffOwner)
    throw new TypeError("sign-off is the only authorization at AWAITING_SIGNOFF");
  const input: StageDecisionInput = {
    workItem,
    run,
    runs,
    events: allEvents,
    artifacts,
    completion: outcomeEvent?.event.tag === "STAGE_OUTCOME_PROPOSED" ? outcomeEvent.event.completion : null,
    expectedRunEventSequence: command.expectedRunEventSequence,
    draftInput,
    reachedStages,
    currentArtifactRefId,
  };
  const admitted =
    decision.tag === "ACCEPT" ? stageDecisionIsAdmitted(input, decision) : stageReturnIsAdmitted(input, decision);
  if (!admitted) throw new TypeError("stage decision is not admitted by the current owner");
  if (decision.tag === "RETURN" && !stageReturnEffectsDrained(runtime, runs, allEvents, run.id))
    throw new TypeError("stage Return requires drained competing effects and settled Save");

  if (decision.tag === "ACCEPT" && acceptedTarget !== null) {
    const outcome = events.find((event) => event.id === decision.outcomeEventId);
    if (
      outcome?.event.tag !== "STAGE_OUTCOME_PROPOSED" ||
      outcome.runId !== run.id ||
      outcome.event.completion.stage !== workItem.stage
    )
      throw new TypeError("ACCEPT requires the still-current typed outcome of this stage");
    const recorded = withTransaction(runtime.database, () => {
      const current = listRunEvents(runtime, run.id);
      const currentWorkItem = getWorkItem(runtime, workItemId);
      const currentRun = getRun(runtime, run.id);
      const currentRuns = listRuns(runtime, workItemId);
      const currentEvents = currentRuns.flatMap((value) => listRunEvents(runtime, value.id));
      const currentArtifacts = listArtifacts(runtime, workItemId);
      if (
        (current.at(-1)?.sequence ?? 0) !== command.expectedRunEventSequence ||
        canonicalJson(currentWorkItem) !== canonicalJson(workItem) ||
        canonicalJson(currentRun) !== canonicalJson(run) ||
        canonicalJson(currentRuns) !== canonicalJson(runs) ||
        canonicalJson(currentEvents) !== canonicalJson(allEvents) ||
        canonicalJson(currentArtifacts) !== canonicalJson(artifacts) ||
        runtime.stageTurnTasks.has(run.id) ||
        !stageDecisionIsAdmitted(input, decision)
      )
        throw new TypeError("stage decision owner, material or effects changed before ACCEPT commit");
      return appendRunEvent(runtime, run.id, {
        tag: "STAGE_DECISION_RECORDED",
        owningStage,
        decision,
      });
    });
    // The committed consent is the only authority for publication and the
    // internal conformance successor; one orchestration owner also recovers it.
    const conformance = await continueAccepted(runtime, recorded);
    if (conformance === null) return recorded;
    // The adoption request appended by this ACCEPT is its own effect, not a
    // later competing decision. Check currentness against the decision-time
    // snapshot including the recorded ACCEPT itself.
    const settledEvents = [...events, recorded];
    if (!stageAcceptanceIsCurrent(settledEvents, outcome.event.completion))
      throw new TypeError("accepted outcome is no longer current after conformance admission");
    if (conformance.workItemId !== workItemId || !isPreSignoffStage(conformance.stage))
      throw new TypeError("conformance Run is not the exact admitted successor");
    const started = getRun(runtime, conformance.id);
    const startEvent = listRunEvents(runtime, started.id).find((event) => event.event.tag === "STAGE_STARTED");
    if (
      startEvent?.event.tag !== "STAGE_STARTED" ||
      startEvent.event.continuedFromRunId !== run.id ||
      !("acceptedDecisionEventId" in startEvent.event) ||
      startEvent.event.acceptedDecisionEventId !== recorded.id
    )
      throw new TypeError("conformance Run does not consume the exact recorded ACCEPT");
    return recorded;
  }

  if (decision.tag !== "RETURN") throw new TypeError("stage decision requires an ACCEPT or RETURN outcome");
  const target: "R1" | "R2" | "DESIGN" | "PLAN" | "R3" = decision.returnTo;
  return withTransaction(runtime.database, () => {
    const currentWorkItem = getWorkItem(runtime, workItemId);
    const currentRun = getRun(runtime, run.id);
    const currentRuns = listRuns(runtime, workItemId);
    const currentEvents = currentRuns.flatMap((value) => listRunEvents(runtime, value.id));
    const current = listRunEvents(runtime, run.id);
    if (
      (current.at(-1)?.sequence ?? 0) !== command.expectedRunEventSequence ||
      canonicalJson(currentWorkItem) !== canonicalJson(workItem) ||
      canonicalJson(currentRun) !== canonicalJson(run) ||
      canonicalJson(currentRuns) !== canonicalJson(runs) ||
      canonicalJson(currentEvents) !== canonicalJson(allEvents) ||
      !stageReturnEffectsDrained(runtime, currentRuns, currentEvents, run.id)
    )
      throw new TypeError("stage Return owner, Run history or effect drain changed before commit");
    const currentDraftInput =
      currentRun.stage === currentWorkItem.stage || signoffOwner
        ? draftInputForStageRun(runtime, currentRun)
        : {
            workItemId,
            stage: currentWorkItem.stage as AdmittedDraftStage,
            runs: currentRuns,
            events: currentEvents,
          };
    if (
      !stageReturnIsAdmitted(
        {
          ...input,
          workItem: currentWorkItem,
          run: currentRun,
          runs: currentRuns,
          events: currentEvents,
          draftInput: currentDraftInput,
          reachedStages: deriveReachedStages(currentWorkItem, currentRuns, currentEvents, artifacts, []),
        },
        decision,
      )
    )
      throw new TypeError("stage Return was superseded before commit");
    const recorded = appendRunEvent(runtime, run.id, {
      tag: "STAGE_DECISION_RECORDED",
      owningStage,
      decision,
    });
    // Settle the exact canonical unaccepted head of the admitted linked draft
    // lineage; superseded drafts remain immutable inspection history and a
    // durable intent was fenced above. Disposition is recorded on the Run that
    // owns the proposal event, never fabricated in the interaction Run.
    const head = currentUnacceptedDraftHead(draftInput);
    if (head !== null && proposalDisposition(runtime, head.proposal) === null) {
      appendRunEvent(runtime, head.run.id, {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: head.proposal.id,
        disposition: "REJECTED",
        adoptedArtifactRefId: null,
      });
    }
    // A sign-off return uses the already terminal R3 Run; it must not be
    // rewritten or fabricated as an active attempt.
    if (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT")
      updateRun(runtime, run.id, {
        status: "CANCELLED",
        terminalClassification: null,
        endedAt: nowIsoDateTime(),
        providerSessionId: null,
      });
    recordStageEntry(runtime, run, workItem.stage, target, {
      tag: "RETURN",
      decisionEventId: recorded.id,
    });
    updateWorkItemLifecycle(
      runtime.database,
      workItemId,
      transitionWorkItem(workItem, { tag: "STAGE_RETURN", owner: target }),
    );
    return recorded;
  });
};
type ConformanceOwnerFailure = Readonly<{
  owner: PreSignoffStage;
  defectiveLayer: AuthorityLayer | null;
  summary: string;
}>;
