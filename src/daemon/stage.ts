import { resolveEffectiveInstructionModel, resolveInstructionMethod } from "../core/agent-instructions.ts";
import { latestCurrentStageRun } from "../core/canonical";
import { canonicalJson } from "../core/canonical.ts";
import {
  type ArtifactRef,
  type ArtifactRefId,
  type EvidenceRef,
  type InstructionMethod,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  type RunId,
  type RunMode,
  RunSchema,
  type Sha256,
  type StageDecisionCommand,
  type StartWorkItemRun,
  StartWorkItemRunSchema,
  type WorkItem,
  type WorkItemId,
} from "../core/contracts.ts";
import { isPreSignoffStage, type PreSignoffStage, permanentAuthorityProposalIsAdmitted } from "../core/governance.ts";
import { transitionWorkItem } from "../core/lifecycle.ts";
import type { RunEventPayloadJsonSchemaOptions } from "../core/provider-contract";
import {
  deriveProposalDecision,
  ordinaryStageStartIsAdmitted,
  stagePredecessorInteractionIsAdmitted,
  stageProviderBatchRejectionCode,
  stageRunInputRefusal,
  stageRunInteraction,
  stageEntryIsConsumed,
  stageStartOwnerIsAdmitted,
  validateStageProviderTurn,
} from "../core/stage-admission";
import { workItemKindForSchema } from "../core/work-item-source.ts";
import { readAgentInstructionsState } from "../shell/agent-instructions-config.ts";
import { captureCandidate, materializeStageInspectionWorkspace } from "../shell/candidate-workspace.ts";
import {
  admitProductiveOpenCode,
  productiveInvocationFailure,
  productiveInvocationFailureClassification,
  readAdmittedSessionModel,
  stopOpenCodeServer,
} from "../shell/opencode.ts";
import {
  type ProviderOutputProjection,
  providerOutputProjectionForRole,
  runOpenCodeTurn,
} from "../shell/opencode-turn";
import { loadValidatedProjectManifest } from "../shell/project.ts";
import { resolveHeadCommit } from "../shell/repository.ts";
import { freshStageWorkspacePath, newRunEventId, newRunId, nowIsoDateTime, sha256Text } from "../shell/runtime.ts";
import { updateWorkItemLifecycle, withTransaction } from "../shell/sqlite.ts";
import {
  currentStageCompletionArtifacts,
  currentStageDraftArtifacts,
  getArtifact,
  getWorkItem,
  linkedR3OutputArtifact,
  type ResolvedContext,
  resolveCurrentStageAuthority,
  resolveStageContextState,
  staleAuthorityFailure,
} from "./authority.ts";
import {
  hasInstructionBinding,
  instructionBindingEvidenceForRun,
  readInstructionBindingRoot,
  recordInstructionBinding,
  resolveBoundInstructionMethod,
  resolveRetainedModelForRun,
} from "./instruction-binding";
import { admittedProposalTuples, verifyStageProposalApplicability } from "./proposal-publication.ts";
import { createInvocationEvidenceSink, readConfirmedProviderTurnEvidence } from "./provider-invocation";
import {
  activeRunStatuses,
  appendRunEvent,
  getRun,
  getRunEvent,
  insertRun,
  listRunEvents,
  listRuns,
  nextAttempt,
  stopActiveProvider,
  updateRun,
} from "./run.ts";
import {
  confirmProviderResultEvidence,
  createAgentActivityRecorder,
  offeredProviderEvidence,
  persistProviderEvents,
  recordProviderDiagnostics,
  recordStageProviderBatchAdmissionDiagnostic,
} from "./run-evidence";
import { failRunForProductiveInvocation, failRunForProvider } from "./run-failure";
import { draftInputForStageRun, pendingStageEntry, stageChainEventHistory, stageEntryHistory } from "./run-history.ts";
import {
  type CoordinatorRuntime,
  latchRuntimeInfrastructureFault,
  overlappingDurableAdoption,
  rethrowUnprovedInfrastructureFailure,
  withWorkItemOperatorMutation,
} from "./runtime.ts";
import {
  observeStageAuthorityCurrentness,
  stageContinuationFailure,
  stageMaterialIdentity,
  stageSessionMaterialIsCurrent,
} from "./stage-currentness.ts";
import { stageDecisionEvidence } from "./stage-feedback";
import { stageCompletionOutcomes, stagePrompt } from "./stage-prompt.ts";
import {
  persistStageCompletionBatch,
  startAcceptedConformanceRunUnlocked,
  submitStageDecisionUnlocked,
} from "./stage-settlement.ts";

const cancelledStageRun = (runtime: CoordinatorRuntime, runId: RunId): Run | null => {
  const current = getRun(runtime, runId);
  if (current.status === "CANCELLED") return current;
  if (current.status !== "RUNNING") {
    throw new TypeError(`STAGE Run cannot continue from status ${current.status}`);
  }
  return null;
};

const persistAndReactStageBatch = async (
  runtime: CoordinatorRuntime,
  run: Run,
  payloads: readonly RunEventPayload[],
  offeredArtifacts: readonly ArtifactRef[],
  assertOwner: () => void,
  confirmTurn: () => readonly EvidenceRef[],
  historicalDecisionEvidence: readonly RunEvent[] = [],
): Promise<Readonly<{ run: Run; persisted: readonly RunEvent[] }>> => {
  const currentRun = getRun(runtime, run.id);
  if (currentRun.status === "CANCELLED") {
    return { run: currentRun, persisted: [] };
  }
  if (!isPreSignoffStage(currentRun.stage)) {
    throw new TypeError("STAGE proposal admission requires a pre-signoff stage");
  }
  const currentStage = currentRun.stage;
  const currentWorkItem = getWorkItem(runtime, currentRun.workItemId);
  const [, currentAuthority] = await resolveCurrentStageAuthority(currentWorkItem, currentStage);
  const project = await loadValidatedProjectManifest(currentWorkItem.repositoryRoot);
  const tuples = await admittedProposalTuples(currentWorkItem, currentStage, currentAuthority, project);
  validateStageProviderTurn(
    currentRun,
    listRunEvents(runtime, currentRun.id),
    payloads,
    (proposal) => permanentAuthorityProposalIsAdmitted(currentStage, proposal, currentAuthority),
    historicalDecisionEvidence,
    tuples,
    draftInputForStageRun(runtime, currentRun),
  );
  const proposals = payloads.filter(
    (payload): payload is Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }> =>
      payload.tag === "ARTIFACT_PROPOSAL_CREATED",
  );
  if (proposals.length > 0) {
    for (const proposal of proposals) {
      await verifyStageProposalApplicability(
        currentWorkItem,
        currentStage,
        currentAuthority,
        project,
        proposal,
        tuples,
      );
    }
  }
  const completion = payloads.find(
    (payload): payload is Extract<RunEventPayload, { tag: "STAGE_COMPLETED" }> => payload.tag === "STAGE_COMPLETED",
  );
  if (completion !== undefined) {
    return persistStageCompletionBatch(
      runtime,
      currentRun,
      payloads,
      completion,
      offeredArtifacts,
      assertOwner,
      confirmTurn,
      historicalDecisionEvidence,
    );
  }

  return withTransaction(runtime.database, () => {
    const recheckedRun = getRun(runtime, currentRun.id);
    if (recheckedRun.status === "CANCELLED") {
      return { run: recheckedRun, persisted: [] };
    }
    if (recheckedRun.status !== "RUNNING") {
      throw new TypeError(`STAGE Run cannot accept provider result from status ${recheckedRun.status}`);
    }

    assertOwner();
    confirmTurn();
    const persisted = persistProviderEvents(runtime, recheckedRun, payloads);
    const requested = persisted.findLast((event) => event.event.tag === "HUMAN_INPUT_REQUESTED");
    if (requested !== undefined) {
      return {
        persisted,
        run: updateRun(runtime, recheckedRun.id, {
          status: "WAITING_FOR_INPUT",
        }),
      };
    }

    const blocked = persisted.findLast((event) => event.event.tag === "STAGE_BLOCKED");
    if (blocked !== undefined) {
      const workItem = getWorkItem(runtime, recheckedRun.workItemId);
      const transition = transitionWorkItem(workItem, {
        tag: "BLOCK_CURRENT_OWNER",
      });
      updateWorkItemLifecycle(runtime.database, recheckedRun.workItemId, transition);
      return {
        persisted,
        run: updateRun(runtime, recheckedRun.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    return { persisted, run: getRun(runtime, recheckedRun.id) };
  });
};

const retainedStageModel = async (
  runtime: CoordinatorRuntime,
  run: Run,
  key: Readonly<{ kind: ReturnType<typeof workItemKindForSchema>; stage: PreSignoffStage; role: "STAGE"; qa: false }>,
) => {
  if (!hasInstructionBinding(runtime, run)) return null;
  const method = resolveBoundInstructionMethod(runtime, run, null, key);
  const active = runtime.activeProviders.get(run.id);
  if (method.model !== undefined || active === undefined) {
    return resolveRetainedModelForRun(runtime, run, null, key);
  }
  const current = getRun(runtime, run.id);
  if (current.providerSessionId !== active.sessionId || runtime.activeProviderDrains.has(run.id)) {
    throw new TypeError("legacy stage session no longer belongs to the Run");
  }
  const observed = await readAdmittedSessionModel(active.server, active.sessionId, active.cancellation.signal);
  if (
    runtime.activeProviders.get(run.id) !== active ||
    runtime.activeProviderDrains.has(run.id) ||
    getRun(runtime, run.id).providerSessionId !== active.sessionId
  ) {
    throw new TypeError("legacy stage session retired during readback");
  }
  return resolveRetainedModelForRun(runtime, run, null, key, observed);
};

export const runStageTurn = async (
  runtime: CoordinatorRuntime,
  run: Run,
  triggeringEventId: RunEventId,
  context: ResolvedContext,
): Promise<Run> => {
  if (!isPreSignoffStage(run.stage)) {
    throw new TypeError("STAGE Run must use a pre-signoff lifecycle stage");
  }
  const runStage = run.stage;
  const initialCancellation = cancelledStageRun(runtime, run.id);
  if (initialCancellation !== null) return initialCancellation;

  let diagnosticEvidence: readonly EvidenceRef[] = [];
  try {
    const workItem = getWorkItem(runtime, run.workItemId);
    let active = runtime.activeProviders.get(run.id);
    const key = {
      kind: workItemKindForSchema(workItem.schemaId),
      stage: runStage,
      role: "STAGE" as const,
      qa: false as const,
    };
    let retainedModel: Awaited<ReturnType<typeof retainedStageModel>>;
    try {
      retainedModel = await retainedStageModel(runtime, run, key);
    } catch (error) {
      throw productiveInvocationFailure("PRECONDITION_FAILED", error);
    }
    if (retainedModel === null) {
      throw productiveInvocationFailure(
        "PRECONDITION_FAILED",
        new TypeError("a proved retained model is required for productive stage work"),
      );
    }
    if (active === undefined) {
      const configuredModel = retainedModel.model;
      let workspace: string;
      let currentProjectDeltaSha256: Sha256;
      try {
        workspace = freshStageWorkspacePath(runtime.stateRoot, run.id);
        currentProjectDeltaSha256 = await materializeStageInspectionWorkspace(
          workItem.repositoryRoot,
          workspace,
          run.baselineCommit,
        );
      } catch (error) {
        throw productiveInvocationFailure("PRECONDITION_FAILED", error);
      }
      const beforeAdmissionCancellation = cancelledStageRun(runtime, run.id);
      if (beforeAdmissionCancellation !== null) return beforeAdmissionCancellation;
      const admission = await admitProductiveOpenCode(
        runtime.stateRoot,
        workspace,
        configuredModel,
        runtime.environment,
        "STAGE",
        null,
        context.artifacts,
        runtime.config.referenceRoots,
        [],
        retainedModel,
      );
      const current = getRun(runtime, run.id);
      const owner = getWorkItem(runtime, workItem.id);
      if (
        runtime.schedulerStopped ||
        current.status !== "RUNNING" ||
        owner.stage !== runStage ||
        owner.status !== "ACTIVE" ||
        runtime.activeProviders.has(run.id) ||
        runtime.activeProviderDrains.has(run.id)
      ) {
        try {
          await stopOpenCodeServer(admission.server);
        } catch (error) {
          throw latchRuntimeInfrastructureFault(runtime, error);
        }
        if (current.status === "CANCELLED") return current;
        throw productiveInvocationFailure(
          "PRECONDITION_FAILED",
          new TypeError("stage admission retired before session publication"),
        );
      }
      active = {
        server: admission.server,
        sessionId: admission.sessionId,
        trustedAccountId: admission.trustedAccountId,
        stageMaterialIdentity: stageMaterialIdentity(run, currentProjectDeltaSha256),
        cancellation: new AbortController(),
      };
      runtime.activeProviders.set(run.id, active);
      updateRun(runtime, run.id, { providerSessionId: admission.sessionId });
    } else {
      let sourceHead: Run["baselineCommit"];
      let currentProjectDeltaSha256: Sha256;
      try {
        sourceHead = await resolveHeadCommit(workItem.repositoryRoot);
        currentProjectDeltaSha256 = (await captureCandidate(workItem.repositoryRoot)).patchSha256;
      } catch (error) {
        throw productiveInvocationFailure("PRECONDITION_FAILED", error);
      }
      if (sourceHead !== run.baselineCommit) {
        await stopActiveProvider(runtime, run.id);
        return failRunForProductiveInvocation(
          runtime,
          run.id,
          "PRECONDITION_FAILED",
          new TypeError("STAGE source HEAD no longer equals the Run baseline; retry after re-resolution"),
        );
      }
      const currentIdentity = stageMaterialIdentity(run, currentProjectDeltaSha256);
      if (active.stageMaterialIdentity !== currentIdentity) {
        await stopActiveProvider(runtime, run.id);
        return failRunForProductiveInvocation(
          runtime,
          run.id,
          "PRECONDITION_FAILED",
          new TypeError(
            "STAGE repository/context material changed during the active session; retry after re-resolution",
          ),
        );
      }
    }

    const latestContext = await resolveStageContextState(runtime, workItem, runStage, false);
    if (
      latestContext.staleStage !== null ||
      latestContext.context.contextHash !== run.contextHash ||
      canonicalJson(latestContext.context.upstreamConformance ?? []) !==
        canonicalJson(context.upstreamConformance ?? [])
    ) {
      await stopActiveProvider(runtime, run.id);
      return failRunForProductiveInvocation(
        runtime,
        run.id,
        "PRECONDITION_FAILED",
        new TypeError("STAGE context changed before the productive prompt; retry after re-resolution"),
      );
    }
    const [causalFeedback, decisionEvidence] = stageDecisionEvidence(runtime, run, triggeringEventId);
    const adoptedDecisionArtifacts = causalFeedback.flatMap((event) => {
      const payload = event.event;
      return payload.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && payload.adoptedArtifactRefId !== null
        ? [getArtifact(runtime, payload.adoptedArtifactRefId)]
        : [];
    });
    const drafts = await currentStageDraftArtifacts(runtime, workItem, run.stage);
    const offeredArtifacts = currentStageCompletionArtifacts(runtime, workItem, run.stage);
    const promptProject = await loadValidatedProjectManifest(workItem.repositoryRoot);
    const promptTuples = await admittedProposalTuples(workItem, runStage, context.authority, promptProject, [
      ...drafts,
      ...offeredArtifacts,
      ...context.artifacts,
    ]);
    const stageProjectionOptions: RunEventPayloadJsonSchemaOptions = {
      stageBlockedOwningStage: runStage,
      admittedProposalTuples: promptTuples,
      stageCompletion: {
        stage: runStage,
        outcomes: stageCompletionOutcomes(runStage, workItem.schemaId),
        offeredArtifactRefIds: offeredArtifacts.map((artifact) => artifact.id),
      },
      // A pre-signoff STAGE Run owns no signed ExecutionTask gates; no gate
      // checkpoint branch is admitted in its productive/repair projection.
      admittedGateIds: [],
      admittedEvidenceRefs: offeredProviderEvidence(runtime, run, [...causalFeedback, ...decisionEvidence]),
    };
    // One projection for the prompt contract, the productive/repair parser and
    // the confirmed-byte reconstruction. Lane A owns the canonical projection;
    // the daemon supplies the exact admitted tuples and stage owner.
    const projection: ProviderOutputProjection = providerOutputProjectionForRole("STAGE", stageProjectionOptions);
    const prompt = await stagePrompt(
      workItem,
      run.stage,
      context,
      drafts,
      runtime.config.referenceRoots,
      causalFeedback,
      offeredArtifacts,
      decisionEvidence,
      adoptedDecisionArtifacts,
      runtime.stateRoot,
      resolveBoundInstructionMethod(runtime, run, null, key),
      promptTuples,
    );
    const binding = instructionBindingEvidenceForRun(runtime, run);
    if (binding === null) throw new TypeError("productive stage requires exact instruction binding");
    const activeOwner = active;
    const assertOwner = (): void => {
      const current = getRun(runtime, run.id);
      const owner = getWorkItem(runtime, workItem.id);
      if (
        runtime.schedulerStopped ||
        current.status !== "RUNNING" ||
        owner.stage !== runStage ||
        owner.status !== "ACTIVE" ||
        current.providerSessionId !== activeOwner.sessionId ||
        runtime.activeProviders.get(run.id) !== activeOwner ||
        runtime.activeProviderDrains.has(run.id)
      ) {
        throw new TypeError("stage transport owner retired");
      }
    };
    const confirmTurn = (): readonly EvidenceRef[] => {
      assertOwner();
      if (
        canonicalJson(stageDecisionEvidence(runtime, run, triggeringEventId)) !==
        canonicalJson([causalFeedback, decisionEvidence])
      ) {
        throw new TypeError("stage feedback changed after productive prompt assembly");
      }
      return confirmProviderResultEvidence(runtime, run, events, () =>
        readConfirmedProviderTurnEvidence(
          runtime,
          run,
          null,
          triggeringEventId,
          binding,
          retainedModel,
          prompt,
          projection,
        ),
      );
    };
    const events = await runOpenCodeTurn(
      active.server,
      active.sessionId,
      run,
      triggeringEventId,
      "STAGE",
      null,
      runtime.config.referenceRoots,
      prompt,
      retainedModel,
      (record, stderr) => {
        diagnosticEvidence = recordProviderDiagnostics(runtime, run.id, record, stderr);
      },
      createAgentActivityRecorder(runtime, run.id),
      createInvocationEvidenceSink(runtime, run, null, triggeringEventId, binding, retainedModel),
      assertOwner,
      active.cancellation.signal,
      projection,
    );
    const cancelled = cancelledStageRun(runtime, run.id);
    if (cancelled !== null) return cancelled;
    assertOwner();
    const [, currentAuthority] = await resolveCurrentStageAuthority(workItem, runStage);
    const cancelledAfterAuthority = cancelledStageRun(runtime, run.id);
    if (cancelledAfterAuthority !== null) return cancelledAfterAuthority;
    assertOwner();
    const admittedProject = await loadValidatedProjectManifest(workItem.repositoryRoot);
    const admittedTuples = await admittedProposalTuples(workItem, runStage, currentAuthority, admittedProject);
    const rejection = stageProviderBatchRejectionCode(
      getRun(runtime, run.id),
      listRunEvents(runtime, run.id),
      events,
      (proposal) => permanentAuthorityProposalIsAdmitted(runStage, proposal, currentAuthority),
      admittedTuples,
      draftInputForStageRun(runtime, getRun(runtime, run.id)),
    );
    if (rejection !== null) {
      const admissionEvidence = recordStageProviderBatchAdmissionDiagnostic(
        runtime,
        run.id,
        triggeringEventId,
        rejection,
        events,
      );
      await stopActiveProvider(runtime, run.id);
      return failRunForProvider(runtime, run.id, new TypeError("Agent result could not be accepted"), [
        ...diagnosticEvidence,
        ...admissionEvidence,
      ]);
    }
    confirmTurn();
    const reaction = await persistAndReactStageBatch(
      runtime,
      run,
      events,
      offeredArtifacts,
      assertOwner,
      confirmTurn,
      [...causalFeedback, ...decisionEvidence].filter((event) => event.runId !== run.id),
    );
    const reacted = reaction.run;
    if (!activeRunStatuses.has(reacted.status)) {
      await stopActiveProvider(runtime, run.id);
    }
    return reacted;
  } catch (error) {
    await stopActiveProvider(runtime, run.id);
    rethrowUnprovedInfrastructureFailure(runtime, error);
    const classification = productiveInvocationFailureClassification(error);
    return classification === null
      ? failRunForProvider(runtime, run.id, error, diagnosticEvidence)
      : failRunForProductiveInvocation(runtime, run.id, classification, error, diagnosticEvidence);
  }
};

const scheduleStageTurn = (
  runtime: CoordinatorRuntime,
  run: Run,
  triggeringEventId: RunEventId,
  context: ResolvedContext,
): void => {
  const task = runStageTurn(runtime, run, triggeringEventId, context);
  runtime.stageTurnTasks.set(run.id, task);
  void task.then(
    () => {
      runtime.stageTurnTasks.delete(run.id);
      if (!runtime.schedulerStopped && runtime.infrastructureFault === null) {
        void wakePendingStageEntry(runtime, run.workItemId).catch((error) => {
          rethrowUnprovedInfrastructureFailure(runtime, error);
          console.error("Order deferred exact stage entry", run.workItemId, error);
        });
      }
    },
    (error: unknown) => {
      try {
        rethrowUnprovedInfrastructureFailure(runtime, error);
        if (runtime.activeProviders.has(run.id) || runtime.activeProviderDrains.has(run.id))
          throw latchRuntimeInfrastructureFault(runtime, error);
        const current = getRun(runtime, run.id);
        if (activeRunStatuses.has(current.status)) {
          failRunForProvider(runtime, run.id, error);
        }
        runtime.stageTurnTasks.delete(run.id);
      } catch (cleanupError) {
        latchRuntimeInfrastructureFault(runtime, cleanupError);
        console.error("Order could not finalize an unhandled stage turn failure", cleanupError);
      }
    },
  );
};

type StageStartPredecessorContext = Readonly<{
  runtime: CoordinatorRuntime;
  workItemId: WorkItemId;
  targetStage: PreSignoffStage;
  linked: boolean;
  expectedAdoptedArtifactRefId: ArtifactRefId | null;
  acceptedDecisionEventId: RunEventId | null;
}>;

const assertLatestStagePredecessor = (context: StageStartPredecessorContext, candidate: Run): void => {
  const latestStageRun = latestCurrentStageRun(
    { id: context.workItemId, stage: context.targetStage },
    listRuns(context.runtime, context.workItemId),
  );
  if (
    candidate.workItemId !== context.workItemId ||
    candidate.role !== "STAGE" ||
    candidate.stage !== context.targetStage ||
    latestStageRun?.id !== candidate.id
  ) {
    throw new TypeError("stage Start predecessor is not the latest exact Run");
  }
};

const assertPredecessorIsSettled = (context: StageStartPredecessorContext, candidate: Run): void => {
  if (
    context.runtime.stageTurnTasks.has(candidate.id) ||
    (context.runtime.activeProviders.has(candidate.id) &&
      !(context.linked && activeRunStatuses.has(candidate.status))) ||
    context.runtime.activeProviderDrains.has(candidate.id)
  ) {
    throw new TypeError("stage Start predecessor still owns active or draining work");
  }
};

const assertPredecessorInteraction = (
  context: StageStartPredecessorContext,
  candidate: Run,
  events: readonly RunEvent[],
): void => {
  if (!stagePredecessorInteractionIsAdmitted(candidate, stageRunInteraction(candidate, events), context.linked))
    throw new TypeError(
      context.linked
        ? "stage Continue requires a settled OPEN or REQUIRED_INPUT predecessor"
        : "terminal stage Start requires a settled terminal predecessor",
    );
};

const assertPredecessorHasNoProposalAttention = (context: StageStartPredecessorContext): void => {
  const runs = listRuns(context.runtime, context.workItemId);
  const decision = deriveProposalDecision({
    workItemId: context.workItemId,
    stage: context.targetStage,
    runs,
    events: runs.flatMap((run) => listRunEvents(context.runtime, run.id)),
  });
  if (decision.tag === "ADOPTION_IN_PROGRESS" || (!context.linked && decision.tag !== "NONE")) {
    throw new TypeError("stage Start predecessor retains unresolved proposal attention");
  }
};

const assertExpectedAdoptedArtifact = (
  context: StageStartPredecessorContext,
  candidate: Run,
  events: readonly RunEvent[],
): void => {
  const accepted =
    context.acceptedDecisionEventId === null
      ? undefined
      : events.find((event) => event.id === context.acceptedDecisionEventId);
  const target =
    accepted?.event.tag === "STAGE_DECISION_RECORDED" &&
    accepted.event.decision.tag === "ACCEPT" &&
    accepted.runId === candidate.id
      ? accepted.event.decision.target
      : undefined;
  if (context.acceptedDecisionEventId !== null && target === undefined)
    throw new TypeError("stage continuation requires the exact predecessor acceptance");
  if (target?.tag === "ARTIFACT") {
    const artifact = getArtifact(context.runtime, target.artifactRefId);
    if (
      target.artifactRefId !== context.expectedAdoptedArtifactRefId ||
      artifact.workItemId !== context.workItemId ||
      artifact.role !== context.targetStage ||
      artifact.authorityLayer !== null
    )
      throw new TypeError("stage continuation accepted artifact identity changed");
    return;
  }
  const adopted = [...events]
    .reverse()
    .find(
      (event) =>
        event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        event.event.disposition === "ADOPTED" &&
        (target?.tag === "PROPOSAL"
          ? event.event.proposalEventId === target.proposalEventId
          : event.runId === candidate.id),
    );
  const adoptedArtifactRefId =
    adopted?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ? adopted.event.adoptedArtifactRefId : null;
  if (adoptedArtifactRefId !== context.expectedAdoptedArtifactRefId) {
    throw new TypeError("stage Continue adopted artifact predecessor is stale");
  }
  if (adoptedArtifactRefId === null || adopted === undefined) return;
  if (adopted.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED") {
    throw new TypeError("stage Continue adopted artifact disposition is malformed");
  }
  const artifact = getArtifact(context.runtime, adoptedArtifactRefId);
  if (
    artifact.workItemId !== context.workItemId ||
    artifact.role !== context.targetStage ||
    artifact.authorityLayer !== null
  ) {
    throw new TypeError("stage Continue adopted artifact has foreign or partial identity");
  }
  const { proposalEventId } = adopted.event;
  const proposal = events.find((event) => event.id === proposalEventId);
  if (
    proposal === undefined ||
    proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
    proposal.runId !== adopted.runId ||
    proposal.event.role !== context.targetStage ||
    proposal.event.authorityLayer !== null ||
    proposal.event.targetPath !== artifact.repositoryPath
  ) {
    throw new TypeError("stage Continue adopted artifact does not bind its exact proposal");
  }
};

const assertPredecessor = (context: StageStartPredecessorContext, candidate: Run): void => {
  assertLatestStagePredecessor(context, candidate);
  assertPredecessorIsSettled(context, candidate);
  const events = listRunEvents(context.runtime, candidate.id);
  assertPredecessorInteraction(context, candidate, events);
  assertPredecessorHasNoProposalAttention(context);
  if (context.linked)
    assertExpectedAdoptedArtifact(context, candidate, stageChainEventHistory(context.runtime, candidate));
};

const assertNoConflictingActiveRun = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  predecessorId: RunId | null,
): void => {
  const competing = listRuns(runtime, workItemId).some(
    (run) => activeRunStatuses.has(run.status) && run.id !== predecessorId,
  );
  if (competing) {
    throw new TypeError("WorkItem already has a conflicting active Run");
  }
};

const stageStartEntry = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  predecessor: Run | null,
  requestedEntryEventId: RunEventId | null,
): Readonly<{ entryEventId: RunEventId | null; initialEntry: boolean }> => {
  const { head, runs, events } = stageEntryHistory(runtime, workItem.id);
  if (workItem.stage === "IDEA") {
    if (requestedEntryEventId !== null || predecessor !== null || head !== null || !ordinaryStageStartIsAdmitted(workItem, runs))
      throw new TypeError("initial Start is not admitted");
    return { entryEventId: null, initialEntry: true };
  }
  if (requestedEntryEventId !== null) {
    if (predecessor !== null || head?.id !== requestedEntryEventId || pendingStageEntry(runtime, workItem)?.id !== requestedEntryEventId)
      throw new TypeError("stage entry is absent, superseded or consumed");
    return { entryEventId: requestedEntryEventId, initialEntry: true };
  }
  if (predecessor === null) throw new TypeError("non-IDEA initial admission requires an exact stage entry");
  const start = events.find((event) => event.runId === predecessor.id && event.event.tag === "STAGE_STARTED");
  if (start?.event.tag !== "STAGE_STARTED") throw new TypeError("recovery predecessor has no Start evidence");
  const entryEventId = "entryEventId" in start.event ? start.event.entryEventId : null;
  if (entryEventId !== (head?.id ?? null) || (entryEventId !== null && !stageEntryIsConsumed(events, entryEventId)))
    throw new TypeError("stage recovery predecessor does not bind the current consumed entry");
  return { entryEventId, initialEntry: false };
};

type CreateStageRunInput = Readonly<{
  runtime: CoordinatorRuntime;
  storedWorkItem: WorkItem;
  workItem: WorkItem;
  targetStage: PreSignoffStage;
  mode: RunMode;
  context: ResolvedContext;
  baselineCommit: Sha256;
  configurationSha256: Sha256;
  boundMethod: InstructionMethod;
  predecessor: Run | null;
  linked: boolean;
  expectedAdoptedArtifactRefId: ArtifactRefId | null;
  acceptedDecisionEventId: RunEventId | null;
  requestedEntryEventId: RunEventId | null;
}>;

const createStageRun = (input: CreateStageRunInput): { value: Run; started: RunEvent } => {
  const {
    runtime,
    storedWorkItem,
    workItem,
    targetStage,
    mode,
    context,
    baselineCommit,
    configurationSha256,
    boundMethod,
    predecessor,
    linked,
    expectedAdoptedArtifactRefId,
    acceptedDecisionEventId,
    requestedEntryEventId,
  } = input;
  const predecessorContext: StageStartPredecessorContext = {
    runtime,
    workItemId: workItem.id,
    targetStage,
    linked,
    expectedAdoptedArtifactRefId,
    acceptedDecisionEventId,
  };
  return withTransaction(runtime.database, () => {
    const recheckedWorkItem = getWorkItem(runtime, workItem.id);
    if (canonicalJson(recheckedWorkItem) !== canonicalJson(storedWorkItem))
      throw new TypeError("WorkItem changed during stage Start preparation");
    assertNoConflictingActiveRun(runtime, workItem.id, predecessor?.id ?? null);
    const entry = stageStartEntry(runtime, recheckedWorkItem, predecessor, requestedEntryEventId);
    if (predecessor !== null) {
      const currentPredecessor = getRun(runtime, predecessor.id);
      if (canonicalJson(currentPredecessor) !== canonicalJson(predecessor))
        throw new TypeError("stage Start predecessor changed");
      assertPredecessor(predecessorContext, currentPredecessor);
      if (linked && activeRunStatuses.has(currentPredecessor.status)) {
        updateRun(runtime, currentPredecessor.id, {
          status: "CANCELLED",
          terminalClassification: null,
          endedAt: nowIsoDateTime(),
          providerSessionId: null,
        });
      }
    }
    if (storedWorkItem.stage === "IDEA") {
      const transition = transitionWorkItem(recheckedWorkItem, {
        tag: "START_RESEARCH",
      });
      updateWorkItemLifecycle(runtime.database, workItem.id, transition);
    } else if (recheckedWorkItem.stage !== workItem.stage || recheckedWorkItem.status !== "ACTIVE") {
      throw new TypeError("WorkItem lifecycle changed before Run creation");
    }
    const value = insertRun(
      runtime,
      RunSchema.parse({
        id: newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: workItem.stage,
        mode,
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: nextAttempt(runtime, workItem.id, workItem.stage, null),
        baselineCommit,
        contextHash: context.contextHash,
        providerSessionId: null,
        terminalClassification: null,
        startedAt: nowIsoDateTime(),
        endedAt: null,
      }),
    );
    const startedId = newRunEventId();
    const started = appendRunEvent(runtime, value.id, {
      tag: "STAGE_STARTED",
      stage: workItem.stage,
      mode,
      contextHash: context.contextHash,
      ...(linked && predecessor !== null ? { continuedFromRunId: predecessor.id } : {}),
      ...(acceptedDecisionEventId !== null ? { acceptedDecisionEventId } : {}),
      entryEventId: storedWorkItem.stage === "IDEA" ? startedId : entry.entryEventId,
      initialEntry: entry.initialEntry,
    }, startedId);
    recordInstructionBinding(runtime, value, {
      workItemId: workItem.id,
      approvalId: null,
      executionTaskId: null,
      baselineCommit,
      configurationSha256,
      origin: "NEW_STAGE",
      legacyPredecessorRunId: linked ? (predecessor?.id ?? null) : null,
      legacyTriggerEventId: null,
      methods: [boundMethod],
    });
    return { value, started };
  });
};

const startStageRunUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: RunMode | StartWorkItemRun,
  acceptedDecisionEventId: RunEventId | null = null,
  requestedEntryEventId: RunEventId | null = null,
): Promise<Run> => {
  const start = StartWorkItemRunSchema.parse(typeof command === "string" ? { mode: command } : command);
  const mode: RunMode = start.mode;
  const storedWorkItem = getWorkItem(runtime, workItemId);
  const targetStage = storedWorkItem.stage === "IDEA" ? "R1" : storedWorkItem.stage;
  const workItem = storedWorkItem.stage === "IDEA" ? { ...storedWorkItem, stage: "R1" as const } : storedWorkItem;
  if (!isPreSignoffStage(targetStage) || !stageStartOwnerIsAdmitted(workItem)) {
    throw new TypeError("WorkItem cannot start a lifecycle Run in its current state");
  }
  if (overlappingDurableAdoption(runtime, workItem.repositoryRoot, ["."], null)) {
    throw new TypeError("repository has an unresolved artifact adoption intent");
  }
  const predecessorId =
    "continueFromRunId" in start
      ? start.continueFromRunId
      : "expectedTerminalRunId" in start
        ? start.expectedTerminalRunId
        : null;
  const linked = "continueFromRunId" in start;
  const predecessor = predecessorId === null ? null : getRun(runtime, predecessorId);
  const predecessorContext: StageStartPredecessorContext = {
    runtime,
    workItemId: workItem.id,
    targetStage,
    linked,
    expectedAdoptedArtifactRefId: linked ? start.expectedAdoptedArtifactRefId : null,
    acceptedDecisionEventId,
  };
  assertNoConflictingActiveRun(runtime, workItem.id, predecessorId);
  if (predecessor !== null) assertPredecessor(predecessorContext, predecessor);
  stageStartEntry(runtime, storedWorkItem, predecessor, requestedEntryEventId);
  const retainedBinding =
    linked && predecessor !== null ? readInstructionBindingRoot(runtime, predecessor, null) : null;

  const producingOutput =
    targetStage === "R3"
      ? linked && predecessor !== null
        ? linkedR3OutputArtifact(runtime, workItem, predecessor)
        : null
      : undefined;
  const observation = await resolveStageContextState(runtime, workItem, targetStage, false, producingOutput);
  if (observation.staleStage !== null)
    throw staleAuthorityFailure(observation.staleStage, "current upstream conformance is missing or stale");
  if (
    linked &&
    predecessorContext.acceptedDecisionEventId === null &&
    predecessor !== null &&
    activeRunStatuses.has(predecessor.status) &&
    (await stageSessionMaterialIsCurrent(runtime, workItem, predecessor, observation.context))
  )
    throw new TypeError("linked Continue requires invalid or unavailable session/material");
  const contextState = await resolveStageContextState(runtime, workItem, targetStage, true, producingOutput);
  if (contextState.staleStage !== null || contextState.context.contextHash !== observation.context.contextHash)
    throw new TypeError("stage authority changed during Start preparation");
  const context = contextState.context;
  const currentWorkItem = getWorkItem(runtime, workItem.id);
  const baselineCommit = await resolveHeadCommit(currentWorkItem.repositoryRoot);
  const stageKey = {
    kind: workItemKindForSchema(workItem.schemaId),
    stage: targetStage,
    role: "STAGE" as const,
    qa: false as const,
  };
  // D06.2: resolve the effective model exactly once at the D05.3 binding
  // point and retain it with the method evidence. resolveEffectiveInstructionModel
  // fails closed on missing/ambiguous selection before any Run is created.
  const binding =
    retainedBinding !== null && predecessor !== null
      ? await (async () => {
          const method = resolveBoundInstructionMethod(runtime, predecessor, null, stageKey);
          const model = await retainedStageModel(runtime, predecessor, stageKey);
          if (model === null) throw new TypeError("linked stage predecessor has no proved retained model");
          if (model.origin === "LEGACY_DEFAULT")
            throw new TypeError("linked STAGE cannot inherit a new legacy default");
          return {
            configurationSha256: retainedBinding.configurationSha256,
            boundMethod: { ...method, model: model.model, modelOrigin: model.origin },
          };
        })()
      : (() => {
          const instructions = readAgentInstructionsState(runtime.stateRoot);
          const selected = resolveEffectiveInstructionModel(instructions.configuration, stageKey, runtime.config.model);
          return {
            configurationSha256: instructions.sha256,
            boundMethod: {
              ...resolveInstructionMethod({
                config: instructions.configuration,
                ...stageKey,
                projectId: workItem.projectId,
                concernIds: workItem.concernIds,
                sha256Text,
                configuredDefault: runtime.config.model,
              }),
              model: selected.model,
              modelOrigin: selected.origin,
            },
          };
        })();
  const run = createStageRun({
    runtime,
    storedWorkItem,
    workItem,
    targetStage,
    mode,
    context,
    baselineCommit,
    ...binding,
    predecessor,
    linked,
    expectedAdoptedArtifactRefId: linked ? start.expectedAdoptedArtifactRefId : null,
    acceptedDecisionEventId,
    requestedEntryEventId,
  });

  if (linked && predecessor !== null) {
    try {
      await stopActiveProvider(runtime, predecessor.id);
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      return failRunForProductiveInvocation(runtime, run.value.id, "PRECONDITION_FAILED", error);
    }
  }
  scheduleStageTurn(runtime, run.value, run.started.id, context);
  return run.value;
};

/** Wake only the committed, unconsumed causal entry after its predecessor's
 * productive effects have drained. Restart and normal settlement share it. */
const wakePendingStageEntryUnlocked = async (runtime: CoordinatorRuntime, workItemId: WorkItemId): Promise<Run | null> => {
  const owner = getWorkItem(runtime, workItemId);
  if (runtime.schedulerStopped || runtime.infrastructureFault !== null || owner.archived) return null;
  const entry = pendingStageEntry(runtime, owner);
  if (entry === null) return null;
  const runs = listRuns(runtime, workItemId);
  if (runs.some((run) => activeRunStatuses.has(run.status) || runtime.stageTurnTasks.has(run.id) ||
      runtime.activeProviders.has(run.id) || runtime.activeProviderDrains.has(run.id))) return null;
  return startStageRunUnlocked(runtime, workItemId, { mode: "INTERACTIVE" }, null, entry.id);
};

export const wakePendingStageEntry = (runtime: CoordinatorRuntime, workItemId: WorkItemId): Promise<Run | null> =>
  withWorkItemOperatorMutation(runtime, workItemId, () => wakePendingStageEntryUnlocked(runtime, workItemId));

export const startStageRun = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: RunMode | StartWorkItemRun,
): Promise<Run> =>
  withWorkItemOperatorMutation(runtime, workItemId, () => {
    const start = StartWorkItemRunSchema.parse(typeof command === "string" ? { mode: command } : command);
    if (
      !("continueFromRunId" in start) &&
      !("expectedTerminalRunId" in start) &&
      !ordinaryStageStartIsAdmitted(getWorkItem(runtime, workItemId), listRuns(runtime, workItemId))
    )
      throw new TypeError("ordinary Start requires stored IDEA without a prior STAGE Run");
    return startStageRunUnlocked(runtime, workItemId, start);
  });

const submitRunInputUnlocked = async (
  runtime: CoordinatorRuntime,
  runId: RunId,
  text: string,
  requestEventId: RunEventId | null,
): Promise<RunEvent> => {
  const run = getRun(runtime, runId);
  const currentEvents = listRunEvents(runtime, run.id);
  const refusal = stageRunInputRefusal(run, currentEvents, requestEventId, draftInputForStageRun(runtime, run));
  if (refusal !== null) throw new TypeError(refusal);
  // Narrow the stage for the effectful authority/session APIs below.
  if (!isPreSignoffStage(run.stage)) throw new TypeError("invalid STAGE Run stage");

  const workItem = getWorkItem(runtime, run.workItemId);
  if (workItem.stage !== run.stage || workItem.status !== "ACTIVE" || runtime.stageTurnTasks.has(run.id))
    throw new TypeError("stage input owner is not settled");
  await observeStageAuthorityCurrentness(runtime, workItem.id, run.stage, run.id);
  const contextState = await resolveStageContextState(runtime, workItem, run.stage);
  if (contextState.staleStage !== null)
    throw staleAuthorityFailure(contextState.staleStage, "current upstream authority is stale");
  const context = contextState.context;
  if (!(await stageSessionMaterialIsCurrent(runtime, workItem, run, context)))
    throw stageContinuationFailure("stage input requires a linked continuation");

  const received = withTransaction(runtime.database, () => {
    const currentRun = getRun(runtime, run.id);
    const currentEvents = listRunEvents(runtime, currentRun.id);
    const refusal = stageRunInputRefusal(
      currentRun,
      currentEvents,
      requestEventId,
      draftInputForStageRun(runtime, currentRun),
    );
    if (refusal !== null) throw new TypeError(refusal);
    const currentWorkItem = getWorkItem(runtime, currentRun.workItemId);
    if (currentWorkItem.stage !== currentRun.stage || currentWorkItem.status !== "ACTIVE") {
      throw new TypeError("WorkItem lifecycle changed before human input commit");
    }
    if (currentRun.status === "WAITING_FOR_INPUT") {
      updateRun(runtime, currentRun.id, { status: "RUNNING" });
    }
    return appendRunEvent(runtime, currentRun.id, {
      tag: "HUMAN_INPUT_RECEIVED",
      requestEventId,
      text,
    });
  });

  scheduleStageTurn(runtime, getRun(runtime, run.id), received.id, context);
  return received;
};

export const submitRunInput = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  text: string,
  requestEventId: RunEventId | null,
): Promise<RunEvent> => {
  const run = getRun(runtime, runId);
  return withWorkItemOperatorMutation(runtime, run.workItemId, () =>
    submitRunInputUnlocked(runtime, runId, text, requestEventId),
  );
};

/** The orchestration owner composes the exact scheduling wake that lower
 * stage-settlement invokes after a durable ACCEPT/publication. */
export const startAcceptedConformanceRun = (runtime: CoordinatorRuntime, decisionEventId: RunEventId): Promise<Run> => {
  const decision = getRunEvent(runtime, decisionEventId);
  const workItemId = getRun(runtime, decision.runId).workItemId;
  return withWorkItemOperatorMutation(runtime, workItemId, () =>
    startAcceptedConformanceRunUnlocked(runtime, decisionEventId, startStageRunUnlocked),
  );
};

export const submitStageDecision = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: StageDecisionCommand,
): Promise<RunEvent> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const decision = await submitStageDecisionUnlocked(runtime, workItemId, command, startStageRunUnlocked);
    if (command.decision.tag === "RETURN") {
      await stopActiveProvider(runtime, decision.runId);
      await wakePendingStageEntryUnlocked(runtime, workItemId);
    }
    return decision;
  });

export const resumeStageAfterSourceWrite = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedRunId: RunId,
): Promise<Run | null> => {
  const workItem = getWorkItem(runtime, workItemId);
  if (workItem.stage !== "R1" || workItem.status !== "ACTIVE") return null;
  const owning = getRun(runtime, expectedRunId);
  if (owning.workItemId !== workItemId || owning.role !== "STAGE")
    throw new TypeError("source write resume requires the exact authoring Run");
  for (const run of listRuns(runtime, workItemId)) {
    if (run.role !== "STAGE" || !activeRunStatuses.has(run.status)) continue;
    await stopActiveProvider(runtime, run.id);
    updateRun(runtime, run.id, {
      status: "CANCELLED",
      terminalClassification: null,
      endedAt: nowIsoDateTime(),
      providerSessionId: null,
    });
  }
  return wakePendingStageEntryUnlocked(runtime, workItemId);
};
