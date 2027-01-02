import {
  selectLifecycleRevision,
  selectedLifecycleRevision,
  readLifecycleRevision,
} from "../shell/lifecycle-revisions.ts";
import { readLifecycleBytes } from "../shell/authority-bytes.ts";
import { decodeLifecycleContent, lifecycleSchemas } from "../core/lifecycle-content.ts";
import { requireReviewCoverage, requireReviewEvidence } from "../core/readiness-evidence.ts";
import { isDeliverySchema } from "../core/work-item-source.ts";
import { revalidateWorkItemSource } from "./work-item-source.ts";
import { canonicalJson, canonicalUtf8 } from "../core/canonical.ts";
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
  type ReadinessRepairCommand,
  type ArtifactProposalCreatedContent,
  type ReadinessEdit,
  type WorkItem,
  type Sha256,
  ReadinessRepairCommandSchema,
  type RunMode,
  type StageDecisionCommand,
  type StartWorkItemRun,
  type WorkItemDecision,
  WorkItemDecisionSchema,
  type WorkItemId,
} from "../core/contracts.ts";
import { requireRequirementCoverage, isDeterministicTaskBlockFailure } from "../core/execution.ts";
import {
  changedApprovalMaterial,
  evaluateStageConformance,
  isPreSignoffStage,
  type PreSignoffStage,
} from "../core/governance.ts";
import { stageRank, transitionWorkItem } from "../core/lifecycle.ts";
import {
  currentLifecycleOutput,
  currentUnacceptedDraftHead,
  durableDecisionCompletionIsAdmitted,
  nextStageRunStatus,
  manifestPath,
  publicationPaths,
  publicationRegistration,
  proposalDecisionMatchesPhase,
  readinessAssessmentIsCurrent,
  requireScopeEvidence,
  readinessReturnTargetIsAdmitted,
  unresolvedStageSaveRequest,
  stageDecisionIsAdmitted,
  stageDecisionInputForCurrent,
  unsettledHumanStagePublications,
} from "../core/stage-admission";
import { deriveReachedStages } from "../core/workflow-observation.ts";
import { allowedR1CompletionsForSchema, prospectiveR1CompletionsForSchema } from "../core/work-item-source.ts";
import { productiveInvocationFailure } from "../shell/opencode.ts";
import { requireProposalIntentStagingAbsent } from "../shell/proposal-patch.ts";
import { loadValidatedProjectManifest, readProjectManifestSnapshot } from "../shell/project.ts";
import { readWorkingTreeFile } from "../shell/repository.ts";
import { newRunEventId, nowIsoDateTime, sha256 } from "../shell/runtime.ts";
import {
  blockExecutionTasksForApproval,
  loadCurrentApprovalForWorkItem,
  loadApprovalsForWorkItem,
  loadCandidateReviewEvents,
  loadWorkItemDecisions,
  storeWorkItemDecision,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import { checkRegistration, registrationIntent } from "./registration.ts";
import { approvalClosure, validateTaskDefinitions } from "./approval-authority.ts";
import {
  currentLifecycleArtifacts,
  currentArtifactBytesMatch,
  currentStageCompletionArtifacts,
  getArtifact,
  getWorkItem,
  repairContexts,
  prepareOutputContext,
  repairReceiptProof,
  requireCurrentR2Material,
  resolveCurrentStageAuthority,
  resolveStageContextState,
} from "./authority.ts";
import {
  admitPendingArtifactProposal,
  operatorStageRunFor,
  proposalAdoptionRequest,
  requireCurrentProposalDecision,
  runLatestSequence,
  editArtifacts,
  reviewBases,
  publishFindingsUnlocked,
  settlePreparedFindings,
  settledFindings,
  hasUnresolvedArtifactProposal,
  proposalDisposition,
} from "./proposal-publication.ts";
import {
  activeRunStatuses,
  appendRunEvent,
  getRun,
  getRunEvent,
  listRunEvents,
  listRuns,
  stopActiveProvider,
  updateRun,
} from "./run.ts";
import { assertIdleApprovalEffects } from "./execution-actions.ts";
import {
  acceptedStageConformanceDecision,
  acceptedStageConformanceArtifactRefId,
  draftInputForStageRun,
  writeStageEntryEvidence,
} from "./run-history.ts";
import { persistProviderEvents } from "./run-evidence";
import {
  type CoordinatorRuntime,
  requireRepositoryMutationAvailable,
  withRepositoryMutation,
  withWorkItemOperatorMutation,
} from "./runtime.ts";
import { stageSessionMaterialIsCurrent } from "./stage-currentness.ts";

type StageRunWake = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: RunMode | StartWorkItemRun,
  acceptedDecisionEventId?: RunEventId | null,
) => Promise<Run | null>;

// The human Advance and the provider's readiness completion both require
// executable material. Neither may rely on an earlier document review.
const validateDeliveryPlan = async (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  artifacts: readonly ArtifactRef[],
  manifest: Awaited<ReturnType<typeof loadValidatedProjectManifest>>,
) => {
  const plan = currentLifecycleOutput(item.id, "PLAN", artifacts);
  if (!plan) throw new TypeError("R3 READY_FOR_SIGNOFF requires exactly one current PLAN artifact");
  const bytes = readLifecycleBytes(runtime.database, plan);
  if (sha256(bytes) !== plan.sha256) throw new TypeError("R3 READY_FOR_SIGNOFF references stale PLAN bytes");
  return validateTaskDefinitions(runtime.database, item, manifest, artifacts, bytes);
};

const resolveR2AuthorityProof = async (workItem: WorkItem) => {
  const [manifest, authority] = await resolveCurrentStageAuthority(workItem, "R2");
  const snapshot = readProjectManifestSnapshot(workItem.repositoryRoot);
  if (canonicalJson(manifest) !== canonicalJson(snapshot.manifest))
    throw new TypeError("R2 ProjectManifest changed during authority observation");
  const selectedP3 = authority.layers.find((entry) => entry.layer === "p3")?.sources ?? [];
  const paths = new Set(selectedP3);
  const proof = canonicalJson([
    snapshot.sha256,
    selectedP3,
    authority.authorityRefs.filter(([, path]) => paths.has(path)),
    selectedP3.map((path) => sha256(readWorkingTreeFile(workItem.repositoryRoot, path))),
  ]);
  return [authority, snapshot.sha256, proof] as const;
};

const validateAuthoringMaterial = async (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  stage: "R2" | "DESIGN" | "PLAN",
  artifacts: readonly ArtifactRef[],
  proposal: ArtifactProposalCreatedContent | null,
  postimage: Uint8Array | null,
  retainSources: boolean,
) => {
  const current = (owner: "R2" | "DESIGN" | "PLAN") => {
    const output = currentLifecycleOutput(item.id, owner, artifacts);
    if (!output) throw new TypeError("missing " + owner + " coverage input");
    const bytes = readLifecycleBytes(runtime.database, output);
    if (sha256(bytes) !== output.sha256) throw new TypeError("changed " + owner + " coverage input");
    return { output, bytes };
  };
  const saved = proposal ? null : current(stage);
  const bytes = saved?.bytes ?? postimage;
  if (!bytes) throw new TypeError("missing reviewed proposal bytes");
  if (stage === "PLAN") {
    if (!saved && proposal?.target.kind !== "LIFECYCLE") throw new TypeError("Missing PLAN candidate");
    const output =
      saved?.output ??
      (proposal?.target.kind === "LIFECYCLE" && getArtifact(runtime, proposal.target.candidateRevisionId));
    if (!output || output.sha256 !== sha256(bytes)) throw new TypeError("PLAN candidate content changed");
    const context = await prepareOutputContext(runtime, item, stage, output, bytes, retainSources);
    await validateTaskDefinitions(
      runtime.database,
      item,
      await loadValidatedProjectManifest(item.repositoryRoot),
      context.artifacts,
      bytes,
      [],
      "REVIEW",
    );
    if (proposal) requireScopeEvidence(context.source, proposal);
    return null;
  }
  if (proposal) requireScopeEvidence((await revalidateWorkItemSource(runtime, item.id)).source, proposal);
  const decode = new TextDecoder("utf-8", { fatal: true });
  if (stage === "DESIGN") {
    requireRequirementCoverage(item.schemaId, decode.decode(current("R2").bytes), decode.decode(bytes));
    return null;
  }
  const [authority, manifestSha256, proof] = await resolveR2AuthorityProof(item);
  const manifest = proposal && checkRegistration(item, proposal, authority);
  const selected =
    manifest && proposal?.registration
      ? (await resolveCurrentStageAuthority(item, stage, undefined, manifest))[1]
      : authority;
  requireCurrentR2Material(item.schemaId, bytes, selected);
  return { manifestSha256, proof };
};

export const observeProposalAdoptionEligibility = async (
  runtime: CoordinatorRuntime,
  proposalEventId: RunEventId,
  expectedRunId: Run["id"],
  expectedRunEventSequence: number,
): Promise<RunEvent> => {
  const proposal = getRunEvent(runtime, proposalEventId);
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") {
    throw new TypeError("proposalEventId does not identify an artifact proposal");
  }
  const run = getRun(runtime, proposal.runId);
  if (operatorStageRunFor(runtime, run).id !== expectedRunId)
    throw new TypeError("proposal current Run identity is stale");
  const p = proposal.event;
  const operation = p.role === "R3" && p.assessment?.result === "FINDINGS" ? "REPAIR" : "REVIEW";
  const admission = await admitPendingArtifactProposal(runtime, proposal, run, expectedRunEventSequence, operation);
  const item = admission.workItem;
  if (operation === "REPAIR") {
    const operator = getRun(runtime, expectedRunId);
    if (!readinessAssessmentIsCurrent(draftInputForStageRun(runtime, operator), proposal))
      throw new TypeError("stale or incomplete findings");
    await validateReadinessEdits(runtime, item, operator, p);
  } else if (isDeliverySchema(item.schemaId)) {
    if (p.role === "R3") {
      const state = await resolveStageContextState(runtime, item, "R3", false);
      await validateDeliveryPlan(runtime, item, state.context.artifacts, admission.project);
      requireScopeEvidence(state.context.source, p);
    } else if (p.role === "R2" || p.role === "DESIGN" || p.role === "PLAN") {
      await validateAuthoringMaterial(
        runtime,
        item,
        p.role,
        p.role === "DESIGN" ? await currentLifecycleArtifacts(runtime, item.id) : [],
        p,
        admission.verification.postimage,
        false,
      );
    }
  }
  const currentRun = getRun(runtime, run.id);
  if (
    operatorStageRunFor(runtime, currentRun).id !== expectedRunId ||
    runLatestSequence(runtime, expectedRunId) !== expectedRunEventSequence ||
    proposalAdoptionRequest(runtime, proposal) !== null ||
    proposalDisposition(runtime, proposal) !== null
  ) {
    throw new TypeError("proposal decision changed during eligibility proof");
  }
  const currentDecision = requireCurrentProposalDecision(runtime, proposal, currentRun);
  if (!proposalDecisionMatchesPhase(currentDecision, proposal.id, "PENDING")) {
    throw new TypeError("proposal decision changed during eligibility proof");
  }
  // Recheck read-only publication availability after every await; the observer
  // still never acquires custody, persists intent or changes durable state.
  requireRepositoryMutationAvailable(
    runtime,
    admission.workItem.repositoryRoot,
    publicationPaths(p, operation),
    proposal.id,
  );
  return proposal;
};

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
  const selectedId = selectedLifecycleRevision(runtime.database, workItem.id, run.stage)?.ref.id ?? null;
  const outputArtifacts = completionPayload.artifactRefIds.map((id) => getArtifact(runtime, id));
  const offeredById = new Map(offeredArtifacts.map((artifact) => [artifact.id, artifact]));
  const outputEvaluation = evaluateStageConformance(run.stage, workItem.id, selectedId, outputArtifacts);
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
    const bytes = readLifecycleBytes(runtime.database, outputEvaluation.output);
    if (sha256(bytes) !== outputEvaluation.output.sha256) {
      outputConformanceFailure = "stage completion references stale output bytes";
    } else {
      try {
        if (run.stage === "R2" && isDeliverySchema(workItem.schemaId)) {
          const [resolvedManifest, authority] = await resolveCurrentStageAuthority(workItem, run.stage);
          if (canonicalJson(resolvedManifest) !== canonicalJson(manifest))
            throw new TypeError("R2 project authority changed during conformance");
          requireCurrentR2Material(workItem.schemaId, bytes, authority);
        } else {
          const markdown = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
          decodeLifecycleContent(run.stage, workItem.schemaId, markdown);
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
    if (producingOutput === null) throw error;
    outputConformanceFailure = error instanceof Error ? error.message : String(error);
    current = await resolveStageContextState(runtime, workItem, run.stage, true, null);
  }
  // Earliest feasible PLAN proof: prove task-block grammar plus mechanically
  // resolvable signed refs, gates, concerns, changeSurface and dependencies
  // against the exact adopted PLAN and the currently available material. A
  // future R3 artifact is not required here; R3 still re-proves the full closure.
  if (outputConformanceFailure === null && run.stage === "PLAN" && producingOutput !== null) {
    try {
      const planBytes = readLifecycleBytes(runtime.database, producingOutput);
      if (sha256(planBytes) !== producingOutput.sha256) {
        throw new TypeError("PLAN task-definition proof references stale PLAN bytes");
      }
      await validateTaskDefinitions(
        runtime.database,
        workItem,
        manifest,
        [...current.context.artifacts, ...outputArtifacts],
        planBytes,
        [],
        "REVIEW",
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
  const staleReturnTo =
    current.staleStage ??
    (current.context.contextHash !== run.contextHash && outputConformanceFailure === null ? run.stage : null);

  if (outputConformanceFailure === null && run.stage === "R3" && completion.outcome === "READY_FOR_SIGNOFF") {
    try {
      await validateDeliveryPlan(runtime, workItem, [...current.context.artifacts, ...outputArtifacts], manifest);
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

  if (
    completion.stage === "R3" &&
    completion.returnTarget !== undefined &&
    !readinessReturnTargetIsAdmitted(completion.returnTarget, workItem.id, completion, current.context.artifacts)
  )
    throw new TypeError("R3 returnTarget does not name the exact current upstream artifact for its advisory owner");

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
  const beforeSettlement = getWorkItem(runtime, workItem.id).sourceRevisionId;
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
    const sourceCurrentAtSettlement = currentWorkItem.sourceRevisionId === workItem.sourceRevisionId;
    const settlementReturnTo = sourceCurrentAtSettlement ? staleReturnTo : null;
    const sourceConflict = !sourceCurrentAtSettlement;
    if (outputConformanceFailure === null && producingOutput !== null) {
      const currentBindings = currentStageCompletionArtifacts(runtime, currentWorkItem, completion.stage);
      const currentBinding = currentBindings.find((artifact) => artifact.id === producingOutput?.id);
      if (
        currentBinding === undefined ||
        canonicalJson(currentBinding) !== canonicalJson(producingOutput) ||
        !currentArtifactBytesMatch(runtime, currentWorkItem, producingOutput)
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
        admittedSourceRevisionId: workItem.sourceRevisionId,
        observedSourceRevisionId: currentWorkItem.sourceRevisionId,
        observedSourceBeforeSettlementRevisionId: beforeSettlement,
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
      void earlierOwner;
      void failure;
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: nextStageRunStatus(currentRun, { tag: "CONFORMANCE_FAILED" }),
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
      void earlierOwner;
      void failure;
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: nextStageRunStatus(currentRun, { tag: "CONFORMANCE_FAILED" }),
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
          status: nextStageRunStatus(currentRun, { tag: "CONFORMANCE_FAILED" }),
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
          status: nextStageRunStatus(currentRun, { tag: "CONFORMANCE_FAILED" }),
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    for (const output of outputArtifacts) {
      const sealed = readLifecycleRevision(runtime.database, output.id).dependencies.map((id) =>
        getArtifact(runtime, id),
      );
      if (changedApprovalMaterial(sealed, current.context.artifacts).length)
        throw new TypeError("Lifecycle input changed before conformance");
    }
    appendRunEvent(runtime, run.id, {
      tag: "CONFORMANCE_PASSED",
      stage: run.stage,
      outputArtifactRefIds: outputArtifacts.map((artifact) => artifact.id),
      contextHash: current.context.contextHash,
      evidence: completionEvidence,
    });
    return {
      persisted,
      run: updateRun(runtime, run.id, {
        status: nextStageRunStatus(currentRun, { tag: "CONFORMANCE_PASSED" }),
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

type ReviewBase = Pick<ReadinessEdit, "owner" | "baseArtifactRefId">;
const readReviewBases = (runtime: CoordinatorRuntime, item: WorkItem, members: readonly ReviewBase[]) =>
  new Map(
    members.map(({ owner, baseArtifactRefId }) => {
      const head = selectedLifecycleRevision(runtime.database, item.id, owner);
      if (!head || head.ref.id !== baseArtifactRefId) throw new TypeError("changed repair base");
      return [baseArtifactRefId, canonicalUtf8(head.content)] as const;
    }),
  );

const reviewBaseText = (members: readonly ReviewBase[], bases: ReadonlyMap<ArtifactRefId, Uint8Array>) => {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  return new Map(members.map((b) => [b.owner, decoder.decode(bases.get(b.baseArtifactRefId)!)]));
};

// Prove the proposed package before offering it, and again under the
// publication guards. A valid individual document can stale its dependents.
export const validateReadinessEdits = async (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  run: Run,
  proposal: ArtifactProposalCreatedContent,
) => {
  const { assessment, target } = proposal;
  if (
    assessment?.result !== "FINDINGS" ||
    !assessment.edits.length ||
    target.kind !== "LIFECYCLE" ||
    target.candidateRevisionId !== assessment.reviewRevisionId
  )
    throw new TypeError("No whole-set correction available");
  const { edits } = assessment;
  const authority = (await resolveCurrentStageAuthority(item, "R3"))[1];
  const manifest = checkRegistration(item, proposal, authority);
  const bases = readReviewBases(runtime, item, edits);
  const selected = reviewBases(runtime, item);
  const review = lifecycleSchemas.R3.parse(
    readLifecycleRevision(runtime.database, assessment.reviewRevisionId).content,
  ).body;
  requireReviewCoverage(
    review,
    lifecycleSchemas.R2.parse(selected.get("R2")!.content).body,
    lifecycleSchemas.PLAN.parse(selected.get("PLAN")!.content).body,
  );
  const postimages = new Map(
    edits
      .filter((edit) => !edit.revalidate)
      .map((edit) => [edit.owner, readLifecycleRevision(runtime.database, edit.postimageArtifactRefId).content]),
  );
  requireCurrentR2Material(
    item.schemaId,
    canonicalJson(postimages.get("R2") ?? selected.get("R2")!.content),
    authority,
    proposal.registration?.additions,
  );
  requireReviewEvidence(
    review,
    selected,
    postimages,
    new Set(proposal.registration?.additions.map((addition) => addition.key)),
    proposal.scopeEvidence?.deviations,
  );
  const outputs = editArtifacts(runtime, item, edits);
  const { contexts, plan } = await repairContexts(
    runtime,
    item,
    run,
    edits,
    outputs,
    bases,
    false,
    proposal.registration,
  );
  const planBytes = readLifecycleBytes(runtime.database, plan);
  if (sha256(planBytes) !== plan.sha256) throw new TypeError("plan changed during review");
  await validateTaskDefinitions(
    runtime.database,
    item,
    manifest,
    [...contexts.get(plan.id)!.artifacts, plan],
    planBytes,
    edits,
    "REVIEW",
  );
  if (isDeliverySchema(item.schemaId)) {
    requireScopeEvidence(contexts.get(plan.id)!.source, proposal, undefined, reviewBaseText(edits, bases));
  }
  return contexts;
};

export const submitReadinessRepair = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: ReadinessRepairCommand,
): Promise<WorkItemDecision> =>
  withWorkItemOperatorMutation(runtime, workItemId, () => {
    const command = ReadinessRepairCommandSchema.parse(input);
    const item = getWorkItem(runtime, workItemId);
    const proposal = getRunEvent(runtime, command.proposalEventId);
    const p = proposal.event;
    if (
      p.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
      p.assessment?.result !== "FINDINGS" ||
      p.assessment.reviewRevisionId !== command.reviewRevisionId
    )
      throw new TypeError("reviewed revision differs");
    const edits = p.assessment.edits;
    return withRepositoryMutation(
      runtime,
      item.repositoryRoot,
      publicationPaths(p, "REPAIR"),
      async () => {
        const run = getRun(runtime, command.expectedRunId);
        if (run.workItemId !== item.id || run.stage !== "R3") throw new TypeError("foreign review");
        const history = listRunEvents(runtime, run.id);
        const intent = history.find(
          (e) => e.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" && e.event.proposalEventId === proposal.id,
        );
        const { expectedStage, expectedRunId, reviewRevisionId: _, ...facts } = command;
        const payload = {
          tag: "READINESS_FINDINGS_ACCEPTED" as const,
          ...facts,
          revisionSha256: sha256(canonicalUtf8(p)),
        };
        if (intent) {
          const consent = history.find((e) => e.sequence === intent.sequence - 1);
          if (canonicalJson(consent?.event) !== canonicalJson(payload)) throw new TypeError("different findings retry");
          const prior = settledFindings(runtime, intent);
          if (prior?.event.tag === "READINESS_REPAIR_RECORDED") {
            for (const m of prior.event.members)
              repairReceiptProof(runtime, prior, getArtifact(runtime, m.artifactRefId));
            return prior;
          }
          return publishFindingsUnlocked(runtime, intent);
        }
        const check = () => {
          const current = getWorkItem(runtime, item.id);
          const runs = listRuns(runtime, item.id),
            events = runs.flatMap((r) => listRunEvents(runtime, r.id));
          const input = draftInputForStageRun(runtime, getRun(runtime, expectedRunId));
          if (
            current.stage !== expectedStage ||
            current.status !== "ACTIVE" ||
            current.sourceRevisionId !== command.expectedSourceRevisionId ||
            input.decisions.length !== command.expectedDecisionSequence ||
            listRunEvents(runtime, run.id).at(-1)?.sequence !== command.expectedRunEventSequence ||
            unsettledHumanStagePublications(input.decisions, events).length ||
            !stageReturnEffectsDrained(runtime, runs, events, run.id) ||
            !readinessAssessmentIsCurrent(input, proposal)
          )
            throw new TypeError("stale or incomplete findings");
        };
        check();
        await admitPendingArtifactProposal(
          runtime,
          proposal,
          getRun(runtime, proposal.runId),
          command.expectedRunEventSequence,
          false,
        );
        const selectedRegistration = publicationRegistration(p, "REPAIR");
        const inspect = () => {
          readReviewBases(runtime, item, edits);
          return edits.map((e) => ({
            owner: e.owner,
            baseRevisionId: e.baseArtifactRefId,
            postimageRevisionId: e.postimageArtifactRefId,
          }));
        };
        const members = inspect();
        const registration = registrationIntent(item, selectedRegistration);
        const contexts = await validateReadinessEdits(runtime, item, run, p);
        check();
        await stopActiveProvider(runtime, run.id);
        const recorded = withTransaction(runtime.database, () => {
          check();
          if (
            canonicalJson(registration) !== canonicalJson(registrationIntent(item, selectedRegistration)) ||
            canonicalJson(inspect()) !== canonicalJson(members) ||
            runtime.activeProviders.has(run.id)
          )
            throw new TypeError("member changed before consent");
          const id = newRunEventId();
          if (selectedRegistration) requireProposalIntentStagingAbsent(item.repositoryRoot, manifestPath, id);

          const consent = appendRunEvent(runtime, run.id, payload);
          const intent = appendRunEvent(
            runtime,
            run.id,
            {
              tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
              proposalEventId: proposal.id,
              consentEventId: consent.id,
              stageDecisionEventId: null,
              ...registration,
              members,
            },
            id,
          );
          return selectedRegistration ? { intent } : { receipt: settlePreparedFindings(runtime, intent, contexts) };
        });
        return recorded.intent ? publishFindingsUnlocked(runtime, recorded.intent) : recorded.receipt;
      },
      proposal.id,
    );
  }).then((receipt) => {
    runtime.requestRefill?.();
    return receipt;
  });

export const submitStageDecisionUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: StageDecisionCommand,
  settleEffects: (runtime: CoordinatorRuntime, decision: WorkItemDecision) => Promise<void>,
): Promise<WorkItemDecision> => {
  const workItem = getWorkItem(runtime, workItemId);
  const decisions = loadWorkItemDecisions(runtime.database, workItemId);
  if (
    workItem.stage !== command.expectedStage ||
    workItem.sourceRevisionId !== command.expectedSourceRevisionId ||
    decisions.length !== command.expectedDecisionSequence
  )
    throw new TypeError("human decision owner, source or sequence is stale");
  const runs = listRuns(runtime, workItemId);
  const events = runs.flatMap((member) => listRunEvents(runtime, member.id));
  const run = command.expectedRunId === null ? null : getRun(runtime, command.expectedRunId);
  if (run !== null && (run.workItemId !== workItemId || run.role !== "STAGE"))
    throw new TypeError("human decision references a foreign stage Run");
  if ((run === null ? 0 : (listRunEvents(runtime, run.id).at(-1)?.sequence ?? 0)) !== command.expectedRunEventSequence)
    throw new TypeError("human decision Run sequence is stale");
  const signed = workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE";
  const approval = signed ? loadCurrentApprovalForWorkItem(runtime.database, workItemId) : null;
  if (signed) {
    if (
      workItem.status !== "BLOCKED" ||
      command.decision.tag !== "RETURN" ||
      run !== null ||
      approval === null ||
      approval.id !== command.expectedApprovalId
    )
      throw new TypeError("signed Return requires the exact paused Approval");
    assertIdleApprovalEffects(runtime, approval);
  } else if (command.expectedApprovalId !== null) throw new TypeError("authoring decision has no Approval owner");
  if (runs.some((member) => hasUnresolvedArtifactProposal(runtime, member.id)))
    throw new TypeError("human decision cannot bypass unsettled publication");
  if (unsettledHumanStagePublications(decisions, events).length !== 0)
    throw new TypeError("human decision cannot bypass a prior publication receipt");
  const signedClosure = approval === null ? null : approvalClosure(runtime, approval);
  const signedArtifacts =
    signedClosure === null ? [] : [signedClosure.plan, signedClosure.r3, ...signedClosure.material];
  const retainedApprovals = loadApprovalsForWorkItem(runtime.database, workItemId);
  const citedReviews = new Set(
    events.flatMap((entry) =>
      entry.event.tag === "STAGE_ENTRY_RECORDED" &&
      entry.event.cause.tag === "SIGNED_RETURN" &&
      entry.event.cause.candidateReviewEventId !== null
        ? [entry.event.cause.approvalId]
        : [],
    ),
  );
  const retainedReviews = retainedApprovals.flatMap((member) =>
    citedReviews.has(member.id) ? loadCandidateReviewEvents(runtime.database, member.id) : [],
  );
  const reached = deriveReachedStages(
    workItem,
    runs,
    events,
    retainedApprovals,
    retainedReviews,
    decisions,
    signedArtifacts,
  );
  const stage =
    workItem.stage === "IDEA" ? "R1" : workItem.stage === "AWAITING_SIGNOFF" || signed ? "R3" : workItem.stage;
  if (!isPreSignoffStage(stage)) throw new TypeError("decision requires an authoring owner");
  const accepted = command.decision.tag === "ACCEPT" ? command.decision : null;
  const currentArtifacts = accepted === null ? [] : await currentLifecycleArtifacts(runtime, workItemId);
  const currentArtifactRefId: ArtifactRefId | null =
    currentLifecycleOutput(workItemId, stage, currentArtifacts)?.id ?? null;
  let reviewedProposal: Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }> | null = null;
  let reviewedPostimage: Uint8Array | null = null;
  let acceptedR2ProjectSha: Sha256 | null = null;
  let acceptedR2AuthorityProof: string | null = null;
  const decisionId = newRunEventId();
  let reviewedR3: ArtifactRef | null = null;
  if (accepted !== null) {
    if (accepted.target.tag === "ARTIFACT") {
      const artifact = getArtifact(runtime, accepted.target.artifactRefId);
      if (artifact.role !== workItem.stage || !currentArtifactBytesMatch(runtime, workItem, artifact))
        throw new TypeError("human Advance references changed or foreign artifact bytes");
      if (artifact.id !== currentArtifactRefId)
        throw new TypeError("human Advance requires the exact current lifecycle output");
      if (stage === "R3") throw new TypeError("Advance requires a current Readiness proposal");
    } else {
      const proposal = getRunEvent(runtime, accepted.target.proposalEventId);
      if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
        throw new TypeError("human Advance requires the exact reviewed proposal");
      reviewedProposal = proposal.event;
      const producer = getRun(runtime, proposal.runId);
      if (!run || operatorStageRunFor(runtime, producer).id !== run.id || producer.stage !== stage)
        throw new TypeError("proposal decision owner changed");
      reviewedPostimage = (
        await admitPendingArtifactProposal(runtime, proposal, producer, command.expectedRunEventSequence, "REVIEW")
      ).verification.postimage;
      if (reviewedProposal.target.kind !== "LIFECYCLE") throw new TypeError("Human Advance requires lifecycle content");
      if (stage === "R3") reviewedR3 = getArtifact(runtime, reviewedProposal.target.candidateRevisionId);
    }
  }
  if (accepted && isDeliverySchema(workItem.schemaId) && (stage === "R2" || stage === "DESIGN" || stage === "PLAN")) {
    const proof = await validateAuthoringMaterial(
      runtime,
      workItem,
      stage,
      currentArtifacts,
      reviewedProposal,
      reviewedPostimage,
      true,
    );
    if (proof) {
      acceptedR2ProjectSha = proof.manifestSha256;
      acceptedR2AuthorityProof = proof.proof;
    }
  }
  const input = stageDecisionInputForCurrent(
    workItem,
    run,
    runs,
    events,
    currentArtifacts,
    currentArtifactRefId,
    reached,
    decisions,
  );
  if (input === null || !stageDecisionIsAdmitted(input, command.decision))
    throw new TypeError("human phase decision does not bind the current reviewed owner");
  const reviewedContext =
    reviewedR3 && (await prepareOutputContext(runtime, workItem, "R3", reviewedR3, reviewedPostimage ?? undefined));
  if (reviewedContext && isDeliverySchema(workItem.schemaId)) {
    await validateDeliveryPlan(
      runtime,
      workItem,
      reviewedContext.artifacts,
      await loadValidatedProjectManifest(workItem.repositoryRoot),
    );
    if (reviewedProposal) {
      const edits = reviewedProposal.assessment!.edits;
      requireScopeEvidence(
        reviewedContext.source,
        reviewedProposal,
        undefined,
        reviewBaseText(edits, readReviewBases(runtime, workItem, edits)),
      );
    }
  }
  if (run !== null) await stopActiveProvider(runtime, run.id);
  if (!stageReturnEffectsDrained(runtime, runs, events, run?.id ?? ""))
    throw new TypeError("human decision requires drained effects and settled Save");
  if (acceptedR2AuthorityProof !== null) {
    const [, , currentProof] = await resolveR2AuthorityProof(workItem);
    if (currentProof !== acceptedR2AuthorityProof)
      throw new TypeError("reviewed R2 selected P3 authority changed before human decision commit");
  }
  const frozen = canonicalJson({ workItem, runs, events, decisions, approval });
  const receipt = withTransaction(runtime.database, () => {
    const currentOwner = getWorkItem(runtime, workItemId);
    const currentRuns = listRuns(runtime, workItemId);
    const currentEvents = currentRuns.flatMap((member) => listRunEvents(runtime, member.id));
    const currentDecisions = loadWorkItemDecisions(runtime.database, workItemId);
    const currentApproval = signed ? loadCurrentApprovalForWorkItem(runtime.database, workItemId) : null;
    if (
      canonicalJson({
        workItem: currentOwner,
        runs: currentRuns,
        events: currentEvents,
        decisions: currentDecisions,
        approval: currentApproval,
      }) !== frozen ||
      !stageReturnEffectsDrained(runtime, currentRuns, currentEvents, run?.id ?? "") ||
      unsettledHumanStagePublications(currentDecisions, currentEvents).length !== 0 ||
      currentRuns.some((member) => runtime.activeProviders.has(member.id))
    )
      throw new TypeError("human decision facts or physical drainage changed before commit");
    if (approval !== null) assertIdleApprovalEffects(runtime, approval);
    if (
      acceptedR2ProjectSha !== null &&
      readProjectManifestSnapshot(workItem.repositoryRoot).sha256 !== acceptedR2ProjectSha
    )
      throw new TypeError("reviewed R2 project authority changed before human decision commit");
    if (accepted?.target.tag === "ARTIFACT") {
      const artifact = getArtifact(runtime, accepted.target.artifactRefId);
      if (!currentArtifactBytesMatch(runtime, workItem, artifact))
        throw new TypeError("reviewed artifact bytes changed before decision commit");
    }
    if (reviewedProposal !== null) {
      if (reviewedProposal.assessment) readReviewBases(runtime, workItem, reviewedProposal.assessment.edits);
      if (
        reviewedProposal.target.kind !== "LIFECYCLE" ||
        (selectedLifecycleRevision(runtime.database, workItemId, stage)?.ref.id ?? null) !==
          reviewedProposal.target.expectedBaseRevisionId
      )
        throw new TypeError("reviewed proposal base changed before decision commit");
      requireRepositoryMutationAvailable(
        runtime,
        workItem.repositoryRoot,
        publicationPaths(reviewedProposal, "REVIEW"),
        accepted?.target.tag === "PROPOSAL" ? accepted.target.proposalEventId : undefined,
      );
    }
    const decision = command.decision;
    const transition =
      decision.tag === "START_RESEARCH"
        ? transitionWorkItem(workItem, { tag: "START_RESEARCH" })
        : decision.tag === "RETURN"
          ? transitionWorkItem(workItem, {
              tag: signed ? "HUMAN_SIGNED_RETURN" : "STAGE_RETURN",
              owner: decision.returnTo,
            })
          : transitionWorkItem(
              workItem,
              { tag: "HUMAN_STAGE_ACCEPTED", completion: decision.completion },
              prospectiveR1CompletionsForSchema(workItem.schemaId),
            );
    const stageRunEntry =
      !signed &&
      (transition.stage === "R1" ||
        transition.stage === "R2" ||
        transition.stage === "DESIGN" ||
        transition.stage === "PLAN" ||
        transition.stage === "R3");
    const recorded = WorkItemDecisionSchema.parse({
      id: decisionId,
      workItemId,
      sequence: decisions.length + 1,
      occurredAt: nowIsoDateTime(),
      sourceRevisionId: workItem.sourceRevisionId,
      event: {
        tag: "STAGE_DECISION_RECORDED",
        owningStage: workItem.stage,
        decision,
        ...(stageRunEntry ? { stageRunEntry: true } : {}),
      },
    });
    if (decision.tag === "RETURN") {
      const head = currentUnacceptedDraftHead(input.draftInput);
      if (head !== null && proposalDisposition(runtime, head.proposal) === null)
        appendRunEvent(runtime, head.run.id, {
          tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
          proposalEventId: head.proposal.id,
          disposition: "REJECTED",
          adoptedArtifactRefId: null,
        });
    }
    if (run !== null && activeRunStatuses.has(run.status) && decision.tag !== "START_RESEARCH")
      updateRun(runtime, run.id, {
        status: nextStageRunStatus(run, { tag: "HUMAN_DECISION", decision: decision.tag }),
        terminalClassification: null,
        endedAt: nowIsoDateTime(),
        providerSessionId: null,
      });
    storeWorkItemDecision(runtime.database, recorded);
    if (
      accepted?.target.tag === "PROPOSAL" &&
      reviewedProposal?.target.kind === "LIFECYCLE" &&
      !reviewedProposal.registration
    ) {
      const { proposalEventId } = accepted.target;
      const producer = getRunEvent(runtime, proposalEventId).runId;
      const { expectedBaseRevisionId, candidateRevisionId } = reviewedProposal.target;
      const { ref } = readLifecycleRevision(runtime.database, candidateRevisionId);
      appendRunEvent(runtime, producer, {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId,
        baseArtifactRefId: expectedBaseRevisionId,
        adoptedArtifactRefId: ref.id,
        stageDecisionEventId: recorded.id,
      });
      selectLifecycleRevision(runtime.database, ref, expectedBaseRevisionId);
      appendRunEvent(runtime, producer, {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId,
        disposition: "ADOPTED",
        adoptedArtifactRefId: ref.id,
      });
    }
    if (approval !== null) blockExecutionTasksForApproval(runtime.database, approval.id);
    updateWorkItemLifecycle(runtime.database, workItemId, transition);
    return recorded;
  });
  await settleEffects(runtime, receipt);
  return receipt;
};

type ConformanceOwnerFailure = Readonly<{
  owner: PreSignoffStage;
  defectiveLayer: AuthorityLayer | null;
  summary: string;
}>;
