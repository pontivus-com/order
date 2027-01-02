import {
  currentArtifactBytesMatch,
  selectedProjectRequirements,
  prepareOutputContext,
  storeOutputDependencies,
  requireCurrentR2Material,
} from "./authority.ts";
import {
  decodeLifecycleContent,
  EditableRoleSchema,
  lifecycleSchemas,
  type LifecycleContent,
} from "../core/lifecycle-content.ts";
import { requireReviewCoverage, requireReviewEvidence } from "../core/readiness-evidence.ts";
import { selectedLifecycleRevision, storeLifecycleRevision } from "../shell/lifecycle-revisions.ts";
import { revalidateWorkItemSource } from "./work-item-source.ts";
import { readArtifactBytes } from "../shell/authority-bytes.ts";
import { selectProjectEffectiveMethod } from "../core/agent-instructions.ts";
import { latestCurrentStageRun } from "../core/canonical";
import { prepareProposalRegistration } from "./registration.ts";
import { RunEventPayloadSchema } from "../core/contracts.ts";
import { canonicalJson, currentReadinessFinding } from "../core/canonical.ts";
import {
  type ArtifactRef,
  type ArtifactRefId,
  type ProviderProposal,
  type ProviderPayload,
  type Registration,
  type ReadinessEdit,
  type LifecycleArtifactRef,
  type ReadinessGap,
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
  type WorkItemDecision,
  type WorkItemId,
} from "../core/contracts.ts";
import { isPreSignoffStage, type PreSignoffStage, permanentAuthorityProposalIsAdmitted } from "../core/governance.ts";
import { transitionWorkItem } from "../core/lifecycle.ts";
import type { RunEventPayloadJsonSchemaOptions } from "../core/provider-contract";
import {
  latestHumanStageDecision,
  humanStageDestination,
  stageRunBelongsToHumanDecision,
  readinessTargetMaterialIsCurrent,
  currentStageContinuationHold,
  deriveProposalDecision,
  nonExecutionResumeIsAdmitted,
  currentUnacceptedDraftHead,
  scopeEvidenceGaps,
  requireScopeEvidence,
  readinessCorrectionProposal,
  replacementGaps,
  nextStageRunStatus,
  ordinaryStageStartIsAdmitted,
  type StageContinuationOperation,
  stageContinuationControlEvent,
  stageEntryIsConsumed,
  stagePredecessorInteractionIsAdmitted,
  stageProviderBatchRejectionCode,
  stageProviderBatchRejectionMessage,
  stageRunInputRefusal,
  unsettledHumanStagePublications,
  stageRunInteraction,
  publicationPaths,
  stageStartOwnerIsAdmitted,
  unfinishedAcceptedDecisionForWorkItem,
  unfinishedAcceptedStageCustody,
  validateStageProviderTurn,
} from "../core/stage-admission";
import { stageRequiresScopeEvidence, workItemKindForSchema } from "../core/work-item-source.ts";
import { readAgentInstructionsState } from "../shell/agent-instructions-config.ts";
import { captureCandidate, materializeStageInspectionWorkspace } from "../shell/candidate-workspace.ts";
import { readOrderConfig } from "../shell/config.ts";
import {
  admitProductiveOpenCode,
  productiveInvocationFailure,
  productiveInvocationFailureClassification,
  stopOpenCodeServer,
} from "../shell/opencode.ts";
import {
  type ProviderOutputProjection,
  openCodePromptId,
  r3CorrectionPromptId,
  providerOutputProjectionForRole,
  runOpenCodeTurn,
} from "../shell/opencode-turn";
import { loadValidatedProjectManifest, readProjectManifestSnapshot } from "../shell/project.ts";
import { resolveHeadCommit } from "../shell/repository.ts";
import {
  newArtifactRefId,
  freshStageWorkspacePath,
  newRunEventId,
  newRunId,
  nowIsoDateTime,
  sha256Text,
} from "../shell/runtime.ts";
import { loadWorkItemDecisions, updateWorkItemLifecycle, withTransaction } from "../shell/sqlite.ts";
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
  type BoundInstructionMethod,
  toProjectMethod,
  instructionBindingEvidenceForRun,
  readInstructionBindingRoot,
  recordInstructionBinding,
  resolveBoundInstructionMethod,
  resolveRetainedModelForRun,
} from "./instruction-binding";
import {
  admittedProposalTuples,
  adoptArtifactProposalUnlocked,
  hasUnresolvedArtifactProposal,
  proposalAdoptionRequest,
  proposalDisposition,
  proveHeldAcceptedProposal,
} from "./proposal-publication.ts";
import {
  createInvocationEvidenceSink,
  r3MaterialRejectionPath,
  readConfirmedProviderTurnEvidence,
  stageTurnWasUninvoked,
} from "./provider-invocation";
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
  historicalAnchor,
  historicalInspectionUnavailable,
  createAgentActivityRecorder,
  offeredProviderEvidence,
  persistProviderEvents,
  recordProviderDiagnostics,
  writeRunEvidence,
  recordStageProviderBatchAdmissionDiagnostic,
} from "./run-evidence";
import { failRunForProductiveInvocation, failRunForProvider } from "./run-failure";
import {
  draftInputForStageRun,
  isProviderTurnTrigger,
  pendingStageEntry,
  stageChainEventHistory,
  stageContinuationHold,
  stageEntryHistory,
} from "./run-history.ts";
import {
  type CoordinatorRuntime,
  latchRuntimeInfrastructureFault,
  pendingStageSave,
  requireRepositoryMutationAvailable,
  rethrowUnprovedInfrastructureFailure,
  withRepositoryMutation,
  withWorkItemOperatorMutation,
} from "./runtime.ts";
import {
  observeStageAuthorityCurrentness,
  stageContinuationFailure,
  stageMaterialIdentity,
  stageSessionMaterialIsCurrent,
} from "./stage-currentness.ts";
import { projectReferenceRootsAreReady, readinessFailure, requireAvailableProjectModel } from "./settings-readiness.ts";
import { stageDecisionEvidence } from "./stage-feedback";
import { readinessCorrectionPrompt, stageCompletionOutcomes, stagePrompt } from "./stage-prompt.ts";
import {
  persistStageCompletionBatch,
  startAcceptedConformanceRunUnlocked,
  submitStageDecisionUnlocked,
} from "./stage-settlement.ts";

/**
 * Form the one immutable v3 Project method for a new root binding. A method
 * already carried by a v3 predecessor binding is retained byte-for-byte; a
 * freshly Project-selected method gains the exact WorkItem ProjectId and
 * canonical Git-root fence at the single binding point. No global model or
 * default is ever a source, and no v1/v2 method is rewritten in place.
 */
const cancelledStageRun = (runtime: CoordinatorRuntime, runId: RunId): Run | null => {
  const current = getRun(runtime, runId);
  if (current.status === "CANCELLED") return current;
  if (current.status !== "RUNNING") {
    throw new TypeError(`STAGE Run cannot continue from status ${current.status}`);
  }
  return null;
};

const currentRepairArtifacts = async (runtime: CoordinatorRuntime, run: Run) => {
  if (run.stage !== "R3") return [];
  const state = await resolveStageContextState(runtime, getWorkItem(runtime, run.workItemId), "R3", false);
  if (state.staleStage !== null || state.context.contextHash !== run.contextHash)
    throw new TypeError("R3 correction target changed during the provider turn");
  return state.context.artifacts;
};

const prepareCandidate = async (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  owner: PreSignoffStage,
  base: ArtifactRefId | null,
  content: LifecycleContent,
  registration?: Registration,
) => {
  const text = canonicalJson(content);
  const ref: LifecycleArtifactRef = {
    id: newArtifactRefId(),
    workItemId: item.id,
    role: owner,
    sha256: sha256Text(text),
  };
  const context = await prepareOutputContext(
    runtime,
    item,
    owner,
    ref,
    new TextEncoder().encode(text),
    true,
    registration,
  );
  return {
    ref,
    store: (earlier?: ReadonlyMap<ArtifactRefId, ArtifactRefId>) => {
      const selected = selectedLifecycleRevision(runtime.database, item.id, owner)?.ref.id ?? null;
      if (selected !== base) throw new TypeError("Lifecycle proposal base changed");
      const dependencies = storeOutputDependencies(runtime, item, ref, context, registration).map(
        (id) => earlier?.get(id) ?? id,
      );
      storeLifecycleRevision(runtime.database, ref, base, content, dependencies);
    },
  };
};

const prepareReviewEdits = async (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  proposal: ProviderProposal,
  review: import("../core/lifecycle-content.ts").Review,
  registration: Registration | undefined,
  authority: ResolvedContext["authority"],
  gaps: ReadinessGap[],
  writes: (() => void)[],
) => {
  const assessment = proposal.assessment;
  if (!assessment || (assessment.result === "CLEAR") !== (review.findings.length === 0))
    throw new TypeError("Assessment result does not match findings");
  const owners = ["R1", "R2", "DESIGN", "PLAN"] as const;
  const bases = new Map(
    owners.map((owner) => {
      const selected = selectedLifecycleRevision(runtime.database, item.id, owner);
      if (!selected) throw new TypeError("Missing Readiness input " + owner);
      return [owner, selected] as const;
    }),
  );
  const requirements = lifecycleSchemas.R2.parse(bases.get("R2")?.content);
  const plan = lifecycleSchemas.PLAN.parse(bases.get("PLAN")?.content);
  requireReviewCoverage(review, requirements.body, plan.body);
  requireReviewEvidence(review, bases, undefined, undefined, proposal.scopeEvidence?.deviations);
  if (stageRequiresScopeEvidence(item.schemaId, "R3")) {
    const missing = scopeEvidenceGaps(
      { artifactRef: { id: item.sourceRevisionId } },
      proposal,
      [],
      new Map([...bases].map(([owner, b]) => [owner, canonicalJson(b.content)])),
    );
    if (assessment.edits.length || registration) gaps.push(...missing);
  }
  if (!assessment.edits.length && !registration) return [];
  if (gaps.length && review.findings.every(({ owner }) => EditableRoleSchema.safeParse(owner).success)) return [];
  const changes = new Map<ReadinessEdit["owner"], LifecycleContent>();
  for (const edit of assessment.edits) {
    const base = bases.get(edit.owner);
    if (!base || changes.has(edit.owner) || base.ref.id !== edit.artifactRefId || base.ref.sha256 !== edit.baseSha256)
      throw new TypeError("Ambiguous or stale correction");
    const replacement = decodeLifecycleContent(edit.owner, item.schemaId, edit.content);
    if (canonicalJson(replacement) === canonicalJson(base.content)) throw new TypeError("Unchanged proposed edit");
    changes.set(edit.owner, replacement);
  }
  const registered = new Set(registration?.additions.map((entry) => entry.key));
  try {
    requireReviewEvidence(review, bases, changes, registered);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    // An invalid repair never suppresses a valid assessment.
    return undefined;
  }
  const r2 = changes.get("R2") ?? requirements;
  requireCurrentR2Material(item.schemaId, canonicalJson(r2), authority, registration?.additions, gaps);
  if (gaps.length) return [];
  const edits: ReadinessEdit[] = [];
  const prior = new Map<ArtifactRefId, ArtifactRefId>();
  for (const [owner, base] of bases) {
    const replacement = changes.get(owner);
    if (!replacement && !edits.length && !registration) continue;
    const candidate = await prepareCandidate(
      runtime,
      item,
      owner,
      base.ref.id,
      replacement ?? base.content,
      registration,
    );
    writes.push(() => {
      candidate.store(prior);
      prior.set(base.ref.id, candidate.ref.id);
    });
    edits.push({
      owner,
      baseArtifactRefId: base.ref.id,
      postimageArtifactRefId: candidate.ref.id,
      ...(!replacement ? { revalidate: true as const } : {}),
    });
  }
  return edits;
};

const persistAndReactStageBatch = async (
  runtime: CoordinatorRuntime,
  run: Run,
  admission: {
    project: Awaited<ReturnType<typeof resolveCurrentStageAuthority>>[0];
    currentAuthority: Awaited<ReturnType<typeof resolveCurrentStageAuthority>>[1];
    artifacts: readonly ArtifactRef[];
    tuples: Awaited<ReturnType<typeof admittedProposalTuples>>;
  },
  payloads: readonly ProviderPayload[],
  offeredArtifacts: readonly ArtifactRef[],
  assertOwner: () => void,
  confirmTurn: () => readonly EvidenceRef[],
  historicalDecisionEvidence: readonly RunEvent[] = [],
  unmet: readonly ReadinessGap[] = [],
): Promise<Readonly<{ run: Run; persisted: readonly RunEvent[] }> | { gaps: readonly ReadinessGap[] }> => {
  const currentRun = getRun(runtime, run.id);
  if (currentRun.status === "CANCELLED") {
    return { run: currentRun, persisted: [] };
  }
  if (!isPreSignoffStage(currentRun.stage)) {
    throw new TypeError("STAGE proposal admission requires a pre-signoff stage");
  }
  const currentStage = currentRun.stage;
  const currentWorkItem = getWorkItem(runtime, currentRun.workItemId);
  const { currentAuthority, tuples } = admission;
  const currentHistory = listRunEvents(runtime, currentRun.id);
  validateStageProviderTurn(
    currentRun,
    currentHistory,
    payloads,
    (proposal) => permanentAuthorityProposalIsAdmitted(currentStage, proposal, currentAuthority),
    historicalDecisionEvidence,
    tuples,
    draftInputForStageRun(runtime, currentRun),
  );
  const scoped = stageRequiresScopeEvidence(currentWorkItem.schemaId, currentStage);
  const prepared: RunEventPayload[] = [];
  const writes: (() => void)[] = [];
  for (const raw of payloads) {
    if (raw.tag !== "ARTIFACT_PROPOSAL_CREATED") {
      if (raw.tag === "HUMAN_INPUT_REQUESTED" && scoped && currentStage === "R3") {
        const { source } = await revalidateWorkItemSource(runtime, currentWorkItem.id);
        const selected = selectedLifecycleRevision(runtime.database, currentWorkItem.id, "PLAN");
        const ids = lifecycleSchemas.PLAN.parse(selected?.content).body.taskBlock.tasks.map((task) => task.id);
        requireScopeEvidence(source, raw, ids);
      }
      prepared.push(raw);
      continue;
    }
    const { registrationRequest, assessment, expectedBaseRevisionId, targetPath, baseSha256, content, ...fields } = raw;
    if (raw.role === "GOVERNANCE") {
      if (!targetPath || registrationRequest || assessment || expectedBaseRevisionId !== undefined)
        throw new TypeError("Invalid permanent authority proposal");
      prepared.push(
        RunEventPayloadSchema.parse({ ...fields, target: { kind: "PROJECT", targetPath, baseSha256, content } }),
      );
      continue;
    }
    if (raw.role !== currentStage || expectedBaseRevisionId === undefined || targetPath !== undefined)
      throw new TypeError("Invalid lifecycle proposal");
    let registration = prepareProposalRegistration(currentWorkItem, registrationRequest);
    const body = decodeLifecycleContent(currentStage, currentWorkItem.schemaId, content);
    if (currentStage === "R2")
      requireCurrentR2Material(currentWorkItem.schemaId, content, currentAuthority, registration?.additions);
    const candidate = await prepareCandidate(
      runtime,
      currentWorkItem,
      currentStage,
      expectedBaseRevisionId,
      body,
      currentStage === "R2" ? registration : undefined,
    );
    if (currentStage === "R2" && registration) {
      const prior = selectedLifecycleRevision(runtime.database, currentWorkItem.id, "R1");
      if (!prior) throw new TypeError("Registration requires accepted research");
      const research = await prepareCandidate(
        runtime,
        currentWorkItem,
        "R1",
        prior.ref.id,
        prior.content,
        registration,
      );
      writes.push(() => {
        research.store();
        candidate.store(new Map([[prior.ref.id, research.ref.id]]));
      });
    } else writes.push(() => candidate.store());
    const gaps = [...unmet];
    const edits =
      currentStage === "R3"
        ? await prepareReviewEdits(
            runtime,
            currentWorkItem,
            raw,
            lifecycleSchemas.R3.parse(body).body,
            registration,
            currentAuthority,
            gaps,
            writes,
          )
        : [];
    if (edits === undefined) registration = undefined;
    if (gaps.length && edits !== undefined)
      return { gaps: [...new Map(gaps.map((g) => [canonicalJson(g), g])).values()] };
    const event = RunEventPayloadSchema.parse({
      ...fields,
      target: { kind: "LIFECYCLE", expectedBaseRevisionId, candidateRevisionId: candidate.ref.id },
      ...(registration ? { registration } : {}),
      ...(assessment
        ? { assessment: { result: assessment.result, reviewRevisionId: candidate.ref.id, edits: edits ?? [] } }
        : {}),
    });
    if (event.tag !== "ARTIFACT_PROPOSAL_CREATED") throw new TypeError("Invalid proposal event");
    if (scoped && currentStage !== "R3") {
      const { source } = await revalidateWorkItemSource(runtime, currentWorkItem.id);
      requireScopeEvidence(source, event);
    }
    prepared.push(event);
  }
  const completion = prepared.find(
    (payload): payload is Extract<RunEventPayload, { tag: "STAGE_COMPLETED" }> => payload.tag === "STAGE_COMPLETED",
  );
  if (completion !== undefined) {
    return persistStageCompletionBatch(
      runtime,
      currentRun,
      prepared,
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
    if (
      canonicalJson(getWorkItem(runtime, currentWorkItem.id)) !== canonicalJson(currentWorkItem) ||
      canonicalJson(listRunEvents(runtime, currentRun.id)) !== canonicalJson(currentHistory)
    )
      throw new TypeError("Stage custody changed during proposal preparation");
    for (const write of writes) write();
    const persisted = persistProviderEvents(runtime, recheckedRun, prepared);
    const requested = persisted.findLast((event) => event.event.tag === "HUMAN_INPUT_REQUESTED");
    if (requested !== undefined) {
      return {
        persisted,
        run: updateRun(runtime, recheckedRun.id, {
          status: nextStageRunStatus(recheckedRun, { tag: "INPUT_REQUESTED" }),
        }),
      };
    }

    return { persisted, run: getRun(runtime, recheckedRun.id) };
  });
};

/** The exact v5 reference grant of the Run's registered Project, never a global root set. */
const projectReferenceRootsForRun = (runtime: CoordinatorRuntime, workItem: WorkItem): readonly string[] => {
  const config = readOrderConfig(runtime.stateRoot);
  const grants = config.projectReferences.filter(
    (grant) => grant.projectId === workItem.projectId && grant.repositoryRoot === workItem.repositoryRoot,
  );
  if (grants.length > 1) {
    throw productiveInvocationFailure(
      "PRECONDITION_FAILED",
      new TypeError(`Run Project ${workItem.projectId} has ambiguous v5 reference grants`),
    );
  }
  return grants[0]?.referenceRoots ?? [];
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
  let active = runtime.activeProviders.get(run.id);
  try {
    const workItem = getWorkItem(runtime, run.workItemId);
    const key = {
      kind: workItemKindForSchema(workItem.schemaId),
      stage: runStage,
      role: "STAGE" as const,
      qa: false as const,
    };
    let retainedModel: ReturnType<typeof resolveRetainedModelForRun>;
    try {
      // A retained current Project-qualified selection is the only admission
      // source; an unbound or unproved method is a typed refusal, never a live
      // provider readback used to fill a historical model claim.
      retainedModel = resolveRetainedModelForRun(runtime, run, null, key);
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
        projectReferenceRootsForRun(runtime, workItem),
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
    const promptTuples = await admittedProposalTuples(
      runtime,
      workItem,
      runStage,
      context.authority,
      promptProject,
      [...drafts, ...offeredArtifacts, ...context.artifacts],
      { run, events: listRunEvents(runtime, run.id), triggeringEventId, artifacts: latestContext.context.artifacts },
    );
    const capturedDraftHeadEventId =
      currentUnacceptedDraftHead(draftInputForStageRun(runtime, run))?.proposal.id ?? null;
    const requirements = runStage === "R3" ? selectedProjectRequirements(context.artifacts) : undefined;
    const readinessBases = new Map<ArtifactRefId, string>();
    for (const base of promptTuples.find((t) => t.role === "R3")?.editBases ?? []) {
      const artifact = latestContext.context.artifacts.find((a) => a.id === base.artifactRefId);
      if (!artifact) throw new TypeError("Missing Readiness edit base");
      const bytes = await readArtifactBytes(runtime.stateRoot, workItem.repositoryRoot, artifact, runtime.database);
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      if (sha256Text(text) !== base.baseSha256) throw new TypeError("Readiness edit base changed");
      readinessBases.set(base.artifactRefId, text);
    }
    const stageProjectionOptions: RunEventPayloadJsonSchemaOptions = {
      ...(requirements && {
        readinessBases,
        readinessSources: new Map(Array.from(requirements, ([path, source]) => [path, source.sha256] as const)),
      }),
      scopeSourceRevisionId: stageRequiresScopeEvidence(workItem.schemaId, runStage)
        ? context.source.artifactRef.id
        : undefined,
      stageBlockedOwningStage: runStage,
      admittedProposalTuples: promptTuples,
      draftHeadEventId: capturedDraftHeadEventId,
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
      projectReferenceRootsForRun(runtime, workItem),
      causalFeedback,
      offeredArtifacts,
      decisionEvidence,
      adoptedDecisionArtifacts,
      runtime.stateRoot,
      resolveBoundInstructionMethod(runtime, run, null, key),
      promptTuples,
      capturedDraftHeadEventId,
      requirements,
      runtime.database,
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
      if (correction) {
        const input = draftInputForStageRun(runtime, current);
        const tuple = promptTuples.find((t) => t.role === "R3");
        if (
          !tuple?.editBases ||
          !stageRunBelongsToHumanDecision(current, listRunEvents(runtime, current.id), input.decisions) ||
          (currentUnacceptedDraftHead(input)?.proposal.id ?? null) !== capturedDraftHeadEventId ||
          owner.sourceRevisionId !== context.source.artifactRef.id ||
          (selectedLifecycleRevision(runtime.database, owner.id, "R3")?.ref.id ?? null) !==
            tuple.expectedBaseRevisionId ||
          tuple.editBases.some(
            (b) => selectedLifecycleRevision(runtime.database, owner.id, b.owner)?.ref.id !== b.artifactRefId,
          ) ||
          readProjectManifestSnapshot(owner.repositoryRoot).sha256 !== correction.manifestHash
        )
          throw new TypeError("Readiness correction inputs changed");
      }
    };
    const startedAt = Date.now();
    let repairReason: import("../shell/opencode-turn.ts").RepairReason | undefined;
    const productiveId = openCodePromptId(run, triggeringEventId);
    let correction:
      | {
          original: ProviderProposal;
          gaps: readonly ReadinessGap[];
          prompt: string;
          projection: ProviderOutputProjection;
          evidence: EvidenceRef;
          manifestHash: Sha256;
        }
      | undefined;
    const recordActivity = createAgentActivityRecorder(runtime, run.id);
    for (;;) {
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
            correction,
            repairReason,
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
        projectReferenceRootsForRun(runtime, workItem),
        correction?.prompt ?? prompt,
        retainedModel,
        (record, stderr, reason) => {
          if (reason) repairReason = reason;
          diagnosticEvidence = [...diagnosticEvidence, ...recordProviderDiagnostics(runtime, run.id, record, stderr)];
        },
        recordActivity,
        createInvocationEvidenceSink(
          runtime,
          run,
          null,
          triggeringEventId,
          binding,
          retainedModel,
          correction?.evidence,
        ),
        assertOwner,
        active.cancellation.signal,
        correction?.projection ?? projection,
        runStage === "R3" ? startedAt : undefined,
      );
      const cancelled = cancelledStageRun(runtime, run.id);
      if (cancelled !== null) return cancelled;
      assertOwner();
      const [admittedProject, currentAuthority] = await resolveCurrentStageAuthority(workItem, runStage);
      const cancelledAfterAuthority = cancelledStageRun(runtime, run.id);
      if (cancelledAfterAuthority !== null) return cancelledAfterAuthority;
      assertOwner();
      const currentRun = getRun(runtime, run.id);
      const currentHistory = listRunEvents(runtime, run.id);
      const artifacts = await currentRepairArtifacts(runtime, currentRun);
      const admittedTuples = await admittedProposalTuples(
        runtime,
        workItem,
        runStage,
        currentAuthority,
        admittedProject,
        [],
        {
          run: currentRun,
          events: currentHistory,
          triggeringEventId,
          artifacts,
        },
      );
      const currentDraftInput = draftInputForStageRun(runtime, currentRun);
      const currentDraftHeadEventId = currentUnacceptedDraftHead(currentDraftInput)?.proposal.id ?? null;
      const rejection =
        currentDraftHeadEventId !== capturedDraftHeadEventId
          ? "STALE_DRAFT_SUPERSESSION"
          : stageProviderBatchRejectionCode(
              currentRun,
              listRunEvents(runtime, run.id),
              events,
              (proposal) => permanentAuthorityProposalIsAdmitted(runStage, proposal, currentAuthority),
              admittedTuples,
              currentDraftInput,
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
        const message =
          runStage === "R3"
            ? `${stageProviderBatchRejectionMessage(rejection)} (${rejection})`
            : "Agent result could not be accepted";
        return failRunForProvider(runtime, run.id, new TypeError(message), [
          ...diagnosticEvidence,
          ...admissionEvidence,
        ]);
      }
      confirmTurn();
      const candidate = readinessCorrectionProposal(events);
      if (correction && !candidate) throw new TypeError("incomplete Readiness correction");
      const reaction = await persistAndReactStageBatch(
        runtime,
        run,
        { project: admittedProject, currentAuthority, artifacts, tuples: admittedTuples },
        events,
        offeredArtifacts,
        assertOwner,
        confirmTurn,
        [...causalFeedback, ...decisionEvidence].filter((event) => event.runId !== run.id),
        correction && candidate ? replacementGaps(correction.original, candidate, correction.gaps) : [],
      );
      if ("gaps" in reaction) {
        const { gaps } = reaction;
        if (!candidate || runStage !== "R3")
          throw new TypeError("Readiness material failed validation: " + canonicalJson(gaps));
        const tuple = promptTuples.find((t) => t.role === "R3");
        const manifestHash = context.artifacts.find((a) => a.role === "PROJECT_MANIFEST")?.sha256;
        if (!tuple?.editBases || !manifestHash) throw new TypeError("unproved Readiness material");
        const obligations = {
          proposalSha256: sha256Text(canonicalJson(candidate)),
          draftHead: capturedDraftHeadEventId,
          sourceRevisionId: context.source.artifactRef.id,
          manifestSha256: manifestHash,
          bases: tuple.editBases,
          owners: candidate.assessment!.edits.map((e) => e.owner),
          deviations: candidate.scopeEvidence?.deviations ?? [],
          registrations: candidate.registrationRequest ?? [],
        };
        assertOwner();
        const evidence = writeRunEvidence(
          runtime,
          run.id,
          r3MaterialRejectionPath(correction ? r3CorrectionPromptId(productiveId) : productiveId),
          new TextEncoder().encode(canonicalJson({ gaps, obligations })),
          "application/json",
        );
        appendRunEvent(runtime, run.id, { tag: "PROVIDER_DIAGNOSTICS_RECORDED", evidence: [evidence] });
        diagnosticEvidence = [...diagnosticEvidence, evidence];
        if (correction) throw new TypeError("Readiness correction failed validation: " + canonicalJson(gaps));
        await currentRepairArtifacts(runtime, currentRun);
        confirmTurn();
        if (readProjectManifestSnapshot(workItem.repositoryRoot).sha256 !== manifestHash)
          throw new TypeError("Readiness manifest changed before correction");
        correction = {
          original: candidate,
          manifestHash,
          gaps,
          evidence,
          prompt: readinessCorrectionPrompt(gaps, obligations),
          projection: providerOutputProjectionForRole("STAGE", { ...stageProjectionOptions, r3Correction: true }),
        };
        continue;
      }
      const reacted = reaction.run;
      if (!activeRunStatuses.has(reacted.status)) {
        await stopActiveProvider(runtime, run.id);
      }
      return reacted;
    }
  } catch (error) {
    // Only the exact shutdown-caused abort retains the current Run for
    // recovery. A concurrent unrelated failure still owns its normal failure.
    const signal = active?.cancellation.signal;
    const shutdownInterruption =
      runtime.schedulerStopped && signal?.aborted === true && error instanceof Error && error.cause === signal.reason;
    await stopActiveProvider(runtime, run.id);
    rethrowUnprovedInfrastructureFailure(runtime, error);
    if (shutdownInterruption) return getRun(runtime, run.id);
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
  uninvokedTriggerId?: RunEventId | null;
  internalAcceptedRecovery?: boolean;
}>;

const assertLatestStagePredecessor = (context: StageStartPredecessorContext, candidate: Run): void => {
  const runs = listRuns(context.runtime, context.workItemId);
  if (context.internalAcceptedRecovery) {
    const custody = unfinishedAcceptedStageCustody({
      workItemId: context.workItemId,
      stage: context.targetStage,
      runs,
      events: runs.flatMap((run) => listRunEvents(context.runtime, run.id)),
    });
    if (
      !context.linked ||
      custody?.[0].id !== context.acceptedDecisionEventId ||
      custody?.[1].id !== candidate.id ||
      context.runtime.unprovedProcessSettlement !== null ||
      runs.some(
        (run) =>
          activeRunStatuses.has(run.status) ||
          context.runtime.stageTurnTasks.has(run.id) ||
          context.runtime.activeProviders.has(run.id) ||
          context.runtime.activeProviderDrains.has(run.id) ||
          context.runtime.executionGateAborts.has(run.id) ||
          (run.executionTaskId !== null && context.runtime.executionDrives.has(run.executionTaskId)),
      )
    )
      throw new TypeError("accepted recovery root, predecessor or complete effect drainage changed");
    return;
  }
  const latestStageRun = latestCurrentStageRun({ id: context.workItemId, stage: context.targetStage }, runs);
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
  const uninvoked =
    context.uninvokedTriggerId === undefined || context.uninvokedTriggerId === null
      ? null
      : events.find((event) => event.id === context.uninvokedTriggerId);
  if (
    context.linked &&
    uninvoked &&
    stageRunInteraction(candidate, events).tag === "PROCESSING" &&
    stageTurnWasUninvoked(context.runtime, candidate, uninvoked)
  )
    return;
  const interaction = stageRunInteraction(candidate, events);
  const owner = getWorkItem(context.runtime, context.workItemId);
  const runs = listRuns(context.runtime, context.workItemId);
  const accepted = unfinishedAcceptedDecisionForWorkItem(
    owner,
    runs,
    runs.flatMap((run) => listRunEvents(context.runtime, run.id)),
  );
  const started = events.find((event) => event.event.tag === "STAGE_STARTED");
  const acceptedCancelledPredecessor =
    context.linked &&
    candidate.status === "CANCELLED" &&
    interaction.tag === "CLOSED" &&
    accepted !== null &&
    accepted.id === context.acceptedDecisionEventId &&
    (candidate.id === accepted.runId ||
      (started?.event.tag === "STAGE_STARTED" &&
        "acceptedDecisionEventId" in started.event &&
        started.event.acceptedDecisionEventId === accepted.id));
  if (!acceptedCancelledPredecessor && !stagePredecessorInteractionIsAdmitted(candidate, interaction, context.linked))
    throw new TypeError(
      context.linked
        ? "stage Continue requires a settled OPEN or REQUIRED_INPUT predecessor"
        : "terminal stage Start requires a settled terminal predecessor",
    );
};

const assertPredecessorHasNoProposalAttention = (context: StageStartPredecessorContext): void => {
  const runs = listRuns(context.runtime, context.workItemId);
  const decision = deriveProposalDecision({
    decisions: loadWorkItemDecisions(context.runtime.database, context.workItemId),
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
    (accepted.runId === candidate.id ||
      listRunEvents(context.runtime, candidate.id).some(
        (event) =>
          event.event.tag === "STAGE_STARTED" &&
          "acceptedDecisionEventId" in event.event &&
          event.event.acceptedDecisionEventId === accepted.id,
      ))
      ? accepted.event.decision.target
      : undefined;
  if (context.acceptedDecisionEventId !== null && target === undefined)
    throw new TypeError("stage continuation requires the exact predecessor acceptance");
  if (target?.tag === "ARTIFACT") {
    const artifact = getArtifact(context.runtime, target.artifactRefId);
    if (
      target.artifactRefId !== context.expectedAdoptedArtifactRefId ||
      artifact.workItemId !== context.workItemId ||
      artifact.role !== context.targetStage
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
  if (artifact.workItemId !== context.workItemId || artifact.role !== context.targetStage) {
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
    proposal.event.target.kind !== "LIFECYCLE" ||
    proposal.event.target.candidateRevisionId !== artifact.id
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
): Readonly<{ entryEventId: RunEventId | null; initialEntry: boolean; humanDecisionId: RunEventId | null }> => {
  const decision = latestHumanStageDecision(workItem.id, loadWorkItemDecisions(runtime.database, workItem.id));
  if (decision !== undefined) {
    const destination = humanStageDestination(decision);
    if (destination !== workItem.stage || !isPreSignoffStage(destination))
      throw new TypeError("current human decision does not select this stage Run");
    if (requestedEntryEventId !== null) throw new TypeError("current decision has no historical StageEntry");
    const runs = listRuns(runtime, workItem.id);
    const events = runs.flatMap((run) => listRunEvents(runtime, run.id));
    if (predecessor === null) {
      if (
        events.some(
          (event) =>
            event.event.tag === "STAGE_STARTED" &&
            "humanDecisionId" in event.event &&
            event.event.humanDecisionId === decision.id,
        )
      )
        throw new TypeError("human stage entry was already consumed");
      return { entryEventId: null, initialEntry: true, humanDecisionId: decision.id };
    }
    const started = events.find((event) => event.runId === predecessor.id && event.event.tag === "STAGE_STARTED");
    if (
      started?.event.tag !== "STAGE_STARTED" ||
      !("humanDecisionId" in started.event) ||
      started.event.humanDecisionId !== decision.id
    )
      throw new TypeError("stage predecessor belongs to another human decision");
    return { entryEventId: null, initialEntry: false, humanDecisionId: decision.id };
  }
  const { head, runs, events } = stageEntryHistory(runtime, workItem.id);
  if (workItem.stage === "IDEA") {
    if (
      requestedEntryEventId !== null ||
      predecessor !== null ||
      head !== null ||
      !ordinaryStageStartIsAdmitted(workItem, runs)
    )
      throw new TypeError("initial Start is not admitted");
    return { entryEventId: null, initialEntry: true, humanDecisionId: null };
  }
  if (requestedEntryEventId !== null) {
    if (
      predecessor !== null ||
      head?.id !== requestedEntryEventId ||
      pendingStageEntry(runtime, workItem)?.id !== requestedEntryEventId
    )
      throw new TypeError("stage entry is absent, superseded or consumed");
    return { entryEventId: requestedEntryEventId, initialEntry: true, humanDecisionId: null };
  }
  if (predecessor === null) throw new TypeError("non-IDEA initial admission requires an exact stage entry");
  const start = events.find((event) => event.runId === predecessor.id && event.event.tag === "STAGE_STARTED");
  if (start?.event.tag !== "STAGE_STARTED") throw new TypeError("recovery predecessor has no Start evidence");
  const entryEventId = "entryEventId" in start.event ? start.event.entryEventId : null;
  if (entryEventId !== (head?.id ?? null) || (entryEventId !== null && !stageEntryIsConsumed(events, entryEventId)))
    throw new TypeError("stage recovery predecessor does not bind the current consumed entry");
  return { entryEventId, initialEntry: false, humanDecisionId: null };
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
  boundMethod: BoundInstructionMethod;
  predecessor: Run | null;
  linked: boolean;
  expectedAdoptedArtifactRefId: ArtifactRefId | null;
  acceptedDecisionEventId: RunEventId | null;
  requestedEntryEventId: RunEventId | null;
  uninvokedTriggerId: RunEventId | null;
  internalAcceptedRecovery: boolean;
  acceptedRecoveryHistory: string | null;
}>;

type InsertStageRunInput = Readonly<{
  runtime: CoordinatorRuntime;
  workItem: WorkItem;
  stage: PreSignoffStage;
  mode: RunMode;
  context: ResolvedContext;
  baselineCommit: Sha256;
  configurationSha256: Sha256;
  boundMethod: BoundInstructionMethod;
  predecessorId: RunId | null;
  linked: boolean;
  acceptedDecisionEventId: RunEventId | null;
  runId: RunId;
  startedEventId: RunEventId;
  entryEventId: RunEventId | null;
  initialEntry: boolean;
  humanDecisionId?: RunEventId | null;
}>;

/** The single Run/Start/instruction-binding writer shared by ordinary Start and
 * the anchorless atomic successor. Caller-owned transaction, no provider effect. */
const pendingReassessment = (runtime: CoordinatorRuntime, item: WorkItem) => {
  if (item.stage !== "R3" || item.status !== "ACTIVE" || item.archived) return null;
  const decisions = loadWorkItemDecisions(runtime.database, item.id);
  const receipt = decisions.at(-1);
  if (receipt?.event.tag !== "READINESS_REPAIR_RECORDED") return null;
  const epoch = latestHumanStageDecision(item.id, decisions);
  const runs = listRuns(runtime, item.id);
  const events = runs.flatMap((r) => listRunEvents(runtime, r.id));
  const consumed = events.filter(
    ({ event }) =>
      event.tag === "STAGE_STARTED" && "reassessmentReceiptId" in event && event.reassessmentReceiptId === receipt.id,
  );
  if (consumed.length > 1) throw new TypeError("duplicate reassessment");
  const predecessor = getRun(runtime, getRunEvent(runtime, receipt.event.consentEventId).runId);
  const start = events.find((e) => e.runId === predecessor.id && e.event.tag === "STAGE_STARTED")?.event;
  if (
    !epoch ||
    predecessor.workItemId !== item.id ||
    predecessor.stage !== "R3" ||
    predecessor.role !== "STAGE" ||
    predecessor.status !== "CANCELLED" ||
    start?.tag !== "STAGE_STARTED" ||
    !("humanDecisionId" in start) ||
    start.humanDecisionId !== epoch.id
  )
    throw new TypeError("invalid reassessment predecessor");
  const successor = consumed[0];
  if (successor) {
    const next = runs.find((r) => r.id === successor.runId);
    if (
      next?.role !== "STAGE" ||
      next.stage !== "R3" ||
      next.attempt !== predecessor.attempt + 1 ||
      successor.sequence !== 1 ||
      successor.event.tag !== "STAGE_STARTED" ||
      !("humanDecisionId" in successor.event) ||
      successor.event.humanDecisionId !== epoch.id ||
      successor.event.contextHash !== next.contextHash ||
      next.startedAt < receipt.occurredAt
    )
      throw new TypeError("invalid reassessment successor");
    return null;
  }
  if (
    receipt.sourceRevisionId !== item.sourceRevisionId ||
    latestCurrentStageRun(item, runs)?.id !== predecessor.id ||
    receipt.event.members.some((m) => !currentArtifactBytesMatch(runtime, item, getArtifact(runtime, m.artifactRefId)))
  )
    throw new TypeError("stale reassessment receipt");
  return { receipt, predecessor };
};

const insertStageRunWithEntry = (input: InsertStageRunInput): { value: Run; started: RunEvent } => {
  const {
    runtime,
    workItem,
    stage,
    mode,
    context,
    baselineCommit,
    configurationSha256,
    boundMethod,
    predecessorId,
    linked,
    acceptedDecisionEventId,
    runId,
    startedEventId,
    entryEventId,
    initialEntry,
    humanDecisionId,
  } = input;
  const pending = pendingReassessment(runtime, workItem);
  if (pending && (linked || predecessorId !== pending.predecessor.id || acceptedDecisionEventId !== null))
    throw new TypeError("pending reassessment requires independent start");
  const value = insertRun(
    runtime,
    RunSchema.parse({
      id: runId,
      workItemId: workItem.id,
      executionTaskId: null,
      stage,
      mode,
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: nextAttempt(runtime, workItem.id, stage, null),
      baselineCommit,
      contextHash: context.contextHash,
      providerSessionId: null,
      terminalClassification: null,
      startedAt: nowIsoDateTime(),
      endedAt: null,
    }),
  );
  const started = appendRunEvent(
    runtime,
    value.id,
    {
      tag: "STAGE_STARTED",
      stage,
      mode,
      contextHash: context.contextHash,
      ...(linked && predecessorId !== null ? { continuedFromRunId: predecessorId } : {}),
      ...(acceptedDecisionEventId !== null ? { acceptedDecisionEventId } : {}),
      ...(pending ? { reassessmentReceiptId: pending.receipt.id } : {}),
      ...(humanDecisionId !== null && humanDecisionId !== undefined ? { humanDecisionId } : {}),
      entryEventId,
      initialEntry,
    },
    startedEventId,
  );
  if (started.id !== startedEventId || started.event.tag !== "STAGE_STARTED")
    throw new TypeError("stage Start evidence encoding changed");
  recordInstructionBinding(runtime, value, {
    workItemId: workItem.id,
    approvalId: null,
    executionTaskId: null,
    baselineCommit,
    configurationSha256,
    projectId: workItem.projectId,
    repositoryRoot: workItem.repositoryRoot,
    origin: "NEW_STAGE",
    methods: [toProjectMethod(boundMethod, workItem, workItem.concernIds)],
  });
  return { value, started };
};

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
    uninvokedTriggerId,
    internalAcceptedRecovery,
  } = input;
  const predecessorContext: StageStartPredecessorContext = {
    runtime,
    workItemId: workItem.id,
    targetStage,
    linked,
    expectedAdoptedArtifactRefId,
    acceptedDecisionEventId,
    uninvokedTriggerId,
    internalAcceptedRecovery,
  };
  return withTransaction(runtime.database, () => {
    const recheckedWorkItem = getWorkItem(runtime, workItem.id);
    if (canonicalJson(recheckedWorkItem) !== canonicalJson(storedWorkItem))
      throw new TypeError("WorkItem changed during stage Start preparation");
    if (pendingStageSave(runtime, workItem.id) !== null)
      throw new TypeError("stage Start cannot bypass a pending Save at commit");
    if (readAgentInstructionsState(runtime.stateRoot).sha256 !== configurationSha256)
      throw new TypeError("Project instructions changed during stage admission");
    if (input.acceptedRecoveryHistory !== null) {
      const currentRuns = listRuns(runtime, workItem.id);
      if (
        canonicalJson([currentRuns, currentRuns.flatMap((run) => listRunEvents(runtime, run.id))]) !==
        input.acceptedRecoveryHistory
      )
        throw new TypeError("accepted recovery history changed during preparation");
    }
    assertNoConflictingActiveRun(runtime, workItem.id, predecessor?.id ?? null);
    const entry = stageStartEntry(runtime, recheckedWorkItem, predecessor, requestedEntryEventId);
    if (predecessor !== null) {
      const currentPredecessor = getRun(runtime, predecessor.id);
      if (canonicalJson(currentPredecessor) !== canonicalJson(predecessor))
        throw new TypeError("stage Start predecessor changed");
      assertPredecessor(predecessorContext, currentPredecessor);
      if (linked && activeRunStatuses.has(currentPredecessor.status)) {
        updateRun(runtime, currentPredecessor.id, {
          status: nextStageRunStatus(currentPredecessor, { tag: "RETIRE" }),
          terminalClassification: null,
          endedAt: nowIsoDateTime(),
          providerSessionId: null,
        });
      }
    }
    if (recheckedWorkItem.stage !== workItem.stage || recheckedWorkItem.status !== "ACTIVE") {
      throw new TypeError("WorkItem lifecycle changed before Run creation");
    }
    const startedId = newRunEventId();
    return insertStageRunWithEntry({
      runtime,
      workItem,
      stage: targetStage,
      mode,
      context,
      baselineCommit,
      configurationSha256,
      boundMethod,
      predecessorId: predecessor?.id ?? null,
      linked,
      acceptedDecisionEventId,
      runId: newRunId(),
      startedEventId: startedId,
      entryEventId: entry.entryEventId,
      initialEntry: entry.initialEntry,
      humanDecisionId: entry.humanDecisionId,
    });
  });
};

export const requireStageMethodAvailable = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  method: BoundInstructionMethod,
): Promise<void> => {
  if (method.model === undefined)
    throw readinessFailure("PROJECT_MODEL_REQUIRED", "Select a model in Project configuration");
  if (!projectReferenceRootsAreReady(runtime.config, workItem.projectId, workItem.repositoryRoot))
    throw readinessFailure("PROJECT_REFERENCE_ROOT_CONFIGURATION_REQUIRES_ATTENTION", "Repair Project references");
  await requireAvailableProjectModel(runtime, method.model);
};

/** Resolve the current Project method for a new STAGE Run, including recovery. */
export const resolveAnchorlessStageBinding = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
): { configurationSha256: Sha256; boundMethod: InstructionMethod } => {
  const stageKey = {
    kind: workItemKindForSchema(workItem.schemaId),
    stage,
    role: "STAGE" as const,
    qa: false as const,
  };
  const instructions = readAgentInstructionsState(runtime.stateRoot);
  // S-01's one pure Project selector: exact READY ProjectId + canonical Git
  // root, never the v4/global model or a default copied into a new Run.
  return {
    configurationSha256: instructions.sha256,
    boundMethod: selectProjectEffectiveMethod({
      config: instructions.configuration,
      ...stageKey,
      projectId: workItem.projectId,
      repositoryRoot: workItem.repositoryRoot,
      concernIds: workItem.concernIds,
      sha256Text,
    }).method,
  };
};

const prepareStageRunUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: RunMode | StartWorkItemRun,
  acceptedDecisionEventId: RunEventId | null = null,
  requestedEntryEventId: RunEventId | null = null,
  uninvokedTriggerId: RunEventId | null = null,
  resumeHoldId: RunEventId | null = null,
  afterLinkedStart?: (run: Run, started: RunEvent) => void,
  internalAcceptedRecovery = false,
): Promise<() => Promise<Run>> => {
  const start = StartWorkItemRunSchema.parse(typeof command === "string" ? { mode: command } : command);
  const mode: RunMode = start.mode;
  const persistedWorkItem = getWorkItem(runtime, workItemId);
  const hold = stageContinuationHold(runtime, persistedWorkItem);
  if ((hold?.id ?? null) !== resumeHoldId) throw new TypeError("exact stage continuation hold must be resolved");
  if (pendingStageSave(runtime, workItemId) !== null) throw new TypeError("stage Start cannot bypass a pending Save");
  const storedWorkItem =
    hold === null || persistedWorkItem.status === "ACTIVE"
      ? persistedWorkItem
      : { ...persistedWorkItem, ...transitionWorkItem(persistedWorkItem, { tag: "RESUME_CURRENT_OWNER" }) };
  const targetStage = storedWorkItem.stage;
  const workItem = storedWorkItem;
  if (!isPreSignoffStage(targetStage) || !stageStartOwnerIsAdmitted(workItem)) {
    throw new TypeError("WorkItem cannot start a lifecycle Run in its current state");
  }
  requireRepositoryMutationAvailable(runtime, workItem.repositoryRoot, ["."]);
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
    uninvokedTriggerId,
    internalAcceptedRecovery,
  };
  assertNoConflictingActiveRun(runtime, workItem.id, predecessorId);
  if (predecessor !== null) assertPredecessor(predecessorContext, predecessor);
  const acceptedRuns = internalAcceptedRecovery ? listRuns(runtime, workItemId) : null;
  let acceptedRecoveryHistory =
    acceptedRuns === null
      ? null
      : canonicalJson([acceptedRuns, acceptedRuns.flatMap((run) => listRunEvents(runtime, run.id))]);
  stageStartEntry(runtime, storedWorkItem, predecessor, requestedEntryEventId);
  // Verify productive predecessor provenance without inheriting its selection.
  if (linked && predecessor !== null) readInstructionBindingRoot(runtime, predecessor, null);
  const producingOutput =
    targetStage === "R3"
      ? linked && predecessor !== null
        ? linkedR3OutputArtifact(runtime, workItem, predecessor)
        : null
      : undefined;
  const observation = await resolveStageContextState(runtime, workItem, targetStage, false, producingOutput);
  if (
    linked &&
    predecessorContext.acceptedDecisionEventId === null &&
    predecessor !== null &&
    activeRunStatuses.has(predecessor.status) &&
    uninvokedTriggerId === null &&
    (await stageSessionMaterialIsCurrent(runtime, workItem, predecessor, observation.context))
  )
    throw new TypeError("linked Continue requires invalid or unavailable session/material");
  const context = observation.context;
  const currentWorkItem = getWorkItem(runtime, workItem.id);
  const baselineCommit = await resolveHeadCommit(currentWorkItem.repositoryRoot);
  // Lineage preserves the entitled operation; each new Run selects current
  // Project configuration and records its own immutable admission evidence.
  const binding = resolveAnchorlessStageBinding(runtime, workItem, targetStage);
  await requireStageMethodAvailable(runtime, workItem, binding.boundMethod);
  return async () => {
    const contextState = await resolveStageContextState(runtime, workItem, targetStage, true, producingOutput);
    if (contextState.context.contextHash !== context.contextHash)
      throw new TypeError("stage authority changed during Start preparation");
    if (readAgentInstructionsState(runtime.stateRoot).sha256 !== binding.configurationSha256)
      throw new TypeError("Project instructions changed during stage admission");
    if (hold !== null)
      withTransaction(runtime.database, () => {
        if (acceptedRecoveryHistory !== null) {
          const currentRuns = listRuns(runtime, workItemId);
          if (
            canonicalJson([currentRuns, currentRuns.flatMap((run) => listRunEvents(runtime, run.id))]) !==
            acceptedRecoveryHistory
          )
            throw new TypeError("held accepted recovery history changed during preparation");
        }
        if (
          canonicalJson(getWorkItem(runtime, workItemId)) !== canonicalJson(persistedWorkItem) ||
          stageContinuationHold(runtime, persistedWorkItem)?.id !== hold.id ||
          listRuns(runtime, workItemId).some(
            (run) =>
              runtime.stageTurnTasks.has(run.id) ||
              runtime.activeProviders.has(run.id) ||
              runtime.activeProviderDrains.has(run.id),
          )
        )
          throw new TypeError("continuation hold changed during preparation");
        appendRunEvent(runtime, hold.runId, { tag: "STAGE_CONTINUATION_RESUMED", holdEventId: hold.id });
        updateWorkItemLifecycle(runtime.database, workItemId, storedWorkItem);
        if (acceptedRecoveryHistory !== null) {
          const currentRuns = listRuns(runtime, workItemId);
          acceptedRecoveryHistory = canonicalJson([
            currentRuns,
            currentRuns.flatMap((run) => listRunEvents(runtime, run.id)),
          ]);
        }
      });
    const run = createStageRun({
      runtime,
      storedWorkItem,
      workItem,
      targetStage,
      mode,
      context: contextState.context,
      baselineCommit,
      ...binding,
      predecessor,
      linked,
      expectedAdoptedArtifactRefId: linked ? start.expectedAdoptedArtifactRefId : null,
      acceptedDecisionEventId,
      requestedEntryEventId,
      uninvokedTriggerId,
      internalAcceptedRecovery,
      acceptedRecoveryHistory,
    });

    // The linked Start is durable here; provider retirement and scheduling
    // have not begun. An observer may witness this exact interruption window.
    if (linked && acceptedDecisionEventId !== null) afterLinkedStart?.(run.value, run.started);

    if (linked && predecessor !== null) {
      try {
        await stopActiveProvider(runtime, predecessor.id);
      } catch (error) {
        rethrowUnprovedInfrastructureFailure(runtime, error);
        return failRunForProductiveInvocation(runtime, run.value.id, "PRECONDITION_FAILED", error);
      }
    }
    scheduleStageTurn(runtime, run.value, run.started.id, contextState.context);
    return run.value;
  };
};

const startStageRunUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: RunMode | StartWorkItemRun,
  acceptedDecisionEventId: RunEventId | null = null,
  requestedEntryEventId: RunEventId | null = null,
  uninvokedTriggerId: RunEventId | null = null,
  afterLinkedStart?: (run: Run, started: RunEvent) => void,
  internalAcceptedRecovery = false,
): Promise<Run> =>
  (
    await prepareStageRunUnlocked(
      runtime,
      workItemId,
      command,
      acceptedDecisionEventId,
      requestedEntryEventId,
      uninvokedTriggerId,
      null,
      afterLinkedStart,
      internalAcceptedRecovery,
    )
  )();

/** Wake only the committed, unconsumed causal entry after its predecessor's
 * productive effects have drained. Restart and normal settlement share it. */
const wakePendingStageEntryUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<Run | null> => {
  const owner = getWorkItem(runtime, workItemId);
  if (
    runtime.schedulerStopped ||
    runtime.infrastructureFault !== null ||
    owner.archived ||
    stageContinuationHold(runtime, owner) !== null ||
    pendingStageSave(runtime, owner.id) !== null
  )
    return null;
  const decisions = loadWorkItemDecisions(runtime.database, workItemId);
  const currentDecision = latestHumanStageDecision(workItemId, decisions);
  if (currentDecision === undefined) return null;
  if (
    currentDecision?.event.tag !== "STAGE_DECISION_RECORDED" ||
    currentDecision.event.stageRunEntry !== true ||
    owner.status !== "ACTIVE" ||
    !isPreSignoffStage(owner.stage)
  )
    return null;
  const runs = listRuns(runtime, workItemId);
  const events = runs.flatMap((run) => listRunEvents(runtime, run.id));
  if (
    !ordinaryStageStartIsAdmitted(owner, runs, events, decisions) ||
    unsettledHumanStagePublications(decisions, events).length !== 0 ||
    runs.some(
      (run) =>
        activeRunStatuses.has(run.status) ||
        runtime.stageTurnTasks.has(run.id) ||
        runtime.activeProviders.has(run.id) ||
        runtime.activeProviderDrains.has(run.id),
    )
  )
    return null;
  try {
    return await startStageRunUnlocked(runtime, workItemId, { mode: "INTERACTIVE" });
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    return null;
  }
};

const recordContinuationHold = (
  runtime: CoordinatorRuntime,
  owner: WorkItem,
  anchor: RunEvent,
  operation: StageContinuationOperation,
  error: unknown,
): void => {
  rethrowUnprovedInfrastructureFailure(runtime, error);
  if (
    owner.status !== "ACTIVE" ||
    runtime.unprovedProcessSettlement !== null ||
    pendingStageSave(runtime, owner.id) !== null
  )
    throw error;
  const runs = listRuns(runtime, owner.id);
  if (
    runs.some(
      (run) =>
        hasUnresolvedArtifactProposal(runtime, run.id) ||
        runtime.stageTurnTasks.has(run.id) ||
        runtime.activeProviders.has(run.id) ||
        runtime.activeProviderDrains.has(run.id) ||
        (activeRunStatuses.has(run.status) && (operation.tag === "ENTRY" || run.id !== anchor.runId)),
    )
  )
    throw error;
  const detail = error instanceof Error ? error.message : String(error);
  withTransaction(runtime.database, () => {
    if (
      canonicalJson(getWorkItem(runtime, owner.id)) !== canonicalJson(owner) ||
      stageContinuationHold(runtime, owner) !== null
    )
      throw error;
    appendRunEvent(runtime, anchor.runId, {
      tag: "STAGE_CONTINUATION_HELD",
      operation,
      classification:
        productiveInvocationFailureClassification(error) === "ENVIRONMENT_BLOCKED"
          ? "ENVIRONMENT_BLOCKED"
          : "PRECONDITION_FAILED",
      detail: detail.trim() || "stage continuation preparation failed",
      evidence: [],
    });
  });
};

export const wakePendingStageEntry = (runtime: CoordinatorRuntime, workItemId: WorkItemId): Promise<Run | null> =>
  withWorkItemOperatorMutation(runtime, workItemId, () => wakePendingStageEntryUnlocked(runtime, workItemId));

const linkedContinuationCommand = (
  runtime: CoordinatorRuntime,
  run: Run,
  decisionId: RunEventId | null,
): StartWorkItemRun => {
  const chain = stageChainEventHistory(runtime, run);
  const decision = decisionId === null ? null : getRunEvent(runtime, decisionId);
  const target =
    decision?.event.tag === "STAGE_DECISION_RECORDED" && decision.event.decision.tag === "ACCEPT"
      ? decision.event.decision.target
      : null;
  const disposition = chain.findLast(
    (event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
      event.event.disposition === "ADOPTED" &&
      (target?.tag === "PROPOSAL" ? event.event.proposalEventId === target.proposalEventId : event.runId === run.id),
  );
  return {
    mode: "INTERACTIVE",
    continueFromRunId: run.id,
    expectedAdoptedArtifactRefId:
      target?.tag === "ARTIFACT"
        ? target.artifactRefId
        : disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
          ? disposition.event.adoptedArtifactRefId
          : null,
  };
};

const acceptedIdForRun = (runtime: CoordinatorRuntime, run: Run): RunEventId | null => {
  const owner = getWorkItem(runtime, run.workItemId);
  const runs = listRuns(runtime, owner.id);
  const accepted = unfinishedAcceptedDecisionForWorkItem(
    owner,
    runs,
    runs.flatMap((member) => listRunEvents(runtime, member.id)),
  );
  const start = listRunEvents(runtime, run.id).find((event) => event.event.tag === "STAGE_STARTED");
  if (start?.event.tag !== "STAGE_STARTED" || accepted === null) return null;
  const inherits =
    run.id === accepted.runId ||
    ("acceptedDecisionEventId" in start.event && start.event.acceptedDecisionEventId === accepted.id);
  return inherits ? accepted.id : null;
};

export const resumeStageContinuation = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<WorkItem | null> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const owner = getWorkItem(runtime, workItemId);
    const { runs, events } = stageEntryHistory(runtime, workItemId);
    const hold = currentStageContinuationHold(owner, runs, events);
    if (hold === null) return null;
    if (!nonExecutionResumeIsAdmitted(owner, runs, events))
      throw new TypeError("stage continuation Resume requires a blocked owner without a competing Run");
    const operation = hold.event.operation;
    const run = getRun(runtime, hold.runId);
    if (
      runtime.unprovedProcessSettlement !== null ||
      runtime.activeProviders.has(run.id) ||
      runtime.activeProviderDrains.has(run.id) ||
      runtime.stageTurnTasks.has(run.id)
    )
      throw new TypeError("continuation predecessor is not drained");
    if (historicalAnchor(runtime, run) !== null)
      historicalInspectionUnavailable("a converted Run cannot resume a productive stage session");
    if (operation.tag === "ACCEPT") {
      const decision = getRunEvent(runtime, operation.decisionEventId);
      if (decision.event.tag !== "STAGE_DECISION_RECORDED" || decision.event.decision.tag !== "ACCEPT")
        throw new TypeError("held ACCEPT decision identity changed");
      const target = decision.event.decision.target;
      if (
        target.tag === "PROPOSAL" &&
        proposalDisposition(runtime, getRunEvent(runtime, target.proposalEventId)) === null
      ) {
        await requireRetainedStageMethod(runtime, owner, run);
        await proveHeldAcceptedProposal(runtime, target.proposalEventId, decision.id, hold.id);
        withTransaction(runtime.database, () => {
          if (
            canonicalJson(getWorkItem(runtime, workItemId)) !== canonicalJson(owner) ||
            stageContinuationHold(runtime, owner)?.id !== hold.id
          )
            throw new TypeError("continuation hold changed during publication proof");
          appendRunEvent(runtime, hold.runId, { tag: "STAGE_CONTINUATION_RESUMED", holdEventId: hold.id });
          if (owner.status === "BLOCKED")
            updateWorkItemLifecycle(
              runtime.database,
              workItemId,
              transitionWorkItem(owner, { tag: "RESUME_CURRENT_OWNER" }),
            );
        });
        await continueAcceptedStageUnlocked(runtime, decision);
        return getWorkItem(runtime, workItemId);
      }
    }
    try {
      if (operation.tag === "ENTRY") {
        const complete = await prepareStageRunUnlocked(
          runtime,
          workItemId,
          { mode: "INTERACTIVE" },
          null,
          operation.entryEventId,
          null,
          hold.id,
        );
        await complete();
      } else {
        const decisionId = operation.tag === "ACCEPT" ? operation.decisionEventId : acceptedIdForRun(runtime, run);
        const events = listRunEvents(runtime, run.id);
        const trigger = events.findLast((event) => isProviderTurnTrigger(run, event, events));
        const uninvoked =
          stageRunInteraction(run, events).tag === "PROCESSING" &&
          trigger &&
          stageTurnWasUninvoked(runtime, run, trigger)
            ? trigger.id
            : null;
        const complete = await prepareStageRunUnlocked(
          runtime,
          workItemId,
          linkedContinuationCommand(runtime, run, decisionId),
          decisionId,
          null,
          uninvoked,
          hold.id,
          undefined,
          decisionId !== null && latestCurrentStageRun(owner, listRuns(runtime, workItemId))?.id !== run.id,
        );
        await complete();
      }
    } catch (error) {
      const current = getWorkItem(runtime, workItemId);
      // A failure before Resume commits is a refusal; after that boundary
      // the same operation, not a different recovery attempt, owns the hold.
      if (stageContinuationHold(runtime, current)?.id === hold.id) throw error;
      if (stageContinuationHold(runtime, current, true)?.id !== hold.id) throw error;
      recordContinuationHold(runtime, current, hold, operation, error);
    }
    return getWorkItem(runtime, workItemId);
  });

const markInterruptedStage = (runtime: CoordinatorRuntime, run: Run): void => {
  withTransaction(runtime.database, () => {
    updateRun(runtime, run.id, {
      status: "FAILED",
      terminalClassification: "COORDINATOR_INTERRUPTED",
      endedAt: nowIsoDateTime(),
      providerSessionId: null,
    });
  });
};

// Cold recovery never dispatches a provider. A retained session with no
// current entry anchor cannot be resumed from a missing transport capture.
// Preserve draft evidence without treating creation as human disposition.
export const settleAbandonedStageSession = (runtime: CoordinatorRuntime, run: Run): void => {
  if (
    run.role !== "STAGE" ||
    run.status !== "RUNNING" ||
    run.providerSessionId === null ||
    historicalAnchor(runtime, run) !== null ||
    runtime.unprovedProcessSettlement !== null ||
    runtime.operatorMutations.has(run.workItemId) ||
    runtime.stageTurnTasks.has(run.id) ||
    runtime.activeProviders.has(run.id) ||
    runtime.activeProviderDrains.has(run.id) ||
    pendingStageSave(runtime, run.workItemId) !== null
  )
    return;
  const owner = getWorkItem(runtime, run.workItemId);
  if (
    owner.status !== "ACTIVE" ||
    owner.archived ||
    owner.stage !== run.stage ||
    !isPreSignoffStage(owner.stage) ||
    latestCurrentStageRun(owner, listRuns(runtime, owner.id))?.id !== run.id
  )
    return;
  const events = listRunEvents(runtime, run.id);
  const start = events[0]?.event;
  if (start?.tag !== "STAGE_STARTED" || start.contextHash !== run.contextHash) return;
  if ("acceptedDecisionEventId" in start && typeof start.acceptedDecisionEventId === "string") {
    // Cold startup owns physical retirement classification even when readiness
    // does not yet permit a successor. Keep accepted lineage; only a captured
    // productive turn can be marked interrupted, never replayed as uninvoked.
    if (pendingStageEntry(runtime, owner) !== null || stageRunInteraction(run, events).tag !== "PROCESSING") return;
    const trigger = events.findLast((event) => isProviderTurnTrigger(run, event, events));
    if (trigger !== undefined && !stageTurnWasUninvoked(runtime, run, trigger)) markInterruptedStage(runtime, run);
    return;
  }
  if (
    "entryEventId" in start ||
    start.continuedFromRunId !== undefined ||
    stageEntryHistory(runtime, owner.id).head !== null
  )
    return;
  const interaction = stageRunInteraction(run, events);
  if (
    interaction.tag !== "PROCESSING" &&
    !(interaction.tag === "OPEN" && events.at(-1)?.event.tag === "ARTIFACT_PROPOSAL_CREATED")
  )
    return;
  if (events.some(({ event }) => event.tag !== "STAGE_STARTED" && event.tag !== "ARTIFACT_PROPOSAL_CREATED")) return;
  markInterruptedStage(runtime, run);
};

export const recoverStageContinuation = (runtime: CoordinatorRuntime, workItemId: WorkItemId): Promise<Run | null> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const owner = getWorkItem(runtime, workItemId);
    if (
      owner.status !== "ACTIVE" ||
      owner.archived ||
      !isPreSignoffStage(owner.stage) ||
      pendingStageSave(runtime, workItemId) !== null ||
      stageContinuationHold(runtime, owner) !== null
    )
      return null;
    const decisions = loadWorkItemDecisions(runtime.database, workItemId);
    const pending = pendingReassessment(runtime, owner);
    if (pending) {
      if (
        runtime.unprovedProcessSettlement !== null ||
        runtime.stageTurnTasks.has(pending.predecessor.id) ||
        runtime.activeProviders.has(pending.predecessor.id) ||
        runtime.activeProviderDrains.has(pending.predecessor.id)
      )
        return null;
      return startStageRunUnlocked(runtime, workItemId, {
        mode: "INTERACTIVE",
        expectedTerminalRunId: pending.predecessor.id,
      });
    }
    if (decisions.length > 0) {
      const entries = listRuns(runtime, workItemId);
      const history = entries.flatMap((run) => listRunEvents(runtime, run.id));
      const lastDecision = latestHumanStageDecision(workItemId, decisions);
      if (
        lastDecision?.event.tag === "STAGE_DECISION_RECORDED" &&
        lastDecision.event.stageRunEntry === true &&
        ordinaryStageStartIsAdmitted(owner, entries, history, decisions)
      )
        return wakePendingStageEntryUnlocked(runtime, workItemId);
    } else if (pendingStageEntry(runtime, owner) !== null) return null;
    const runs = listRuns(runtime, workItemId);
    const custody = unfinishedAcceptedStageCustody({
      workItemId,
      stage: owner.stage,
      runs,
      events: runs.flatMap((member) => listRunEvents(runtime, member.id)),
    });
    const run = custody?.[1] ?? latestCurrentStageRun(owner, runs);
    if (
      !run ||
      historicalAnchor(runtime, run) !== null ||
      runtime.unprovedProcessSettlement !== null ||
      runtime.stageTurnTasks.has(run.id) ||
      runtime.activeProviders.has(run.id) ||
      runtime.activeProviderDrains.has(run.id) ||
      hasUnresolvedArtifactProposal(runtime, run.id)
    )
      return null;
    const events = listRunEvents(runtime, run.id);
    const decision = events.findLast((event) => event.event.tag === "STAGE_DECISION_RECORDED");
    if (
      decision?.event.tag === "STAGE_DECISION_RECORDED" &&
      decision.event.decision.tag === "ACCEPT" &&
      activeRunStatuses.has(run.status)
    ) {
      return continueAcceptedStageUnlocked(runtime, decision);
    }
    // An operationally retired accepted conformance retains its durable
    // decision. Once physical effects are drained, re-enter that exact lineage.
    const accepted = custody?.[0] ?? null;
    if (
      ["CANCELLED", "FAILED", "BLOCKED"].includes(run.status) &&
      accepted !== null &&
      acceptedIdForRun(runtime, run) === accepted.id
    ) {
      try {
        return await startStageRunUnlocked(
          runtime,
          workItemId,
          linkedContinuationCommand(runtime, run, accepted.id),
          accepted.id,
          null,
          null,
          undefined,
          latestCurrentStageRun(owner, runs)?.id !== run.id,
        );
      } catch (error) {
        const controlling = stageContinuationControlEvent(events);
        if (controlling === null) throw error;
        recordContinuationHold(
          runtime,
          owner,
          controlling,
          { tag: "LINKED", predecessorRunId: run.id, predecessorEventId: controlling.id },
          error,
        );
        return null;
      }
    }
    const resumed = stageContinuationHold(runtime, owner, true);
    if (!activeRunStatuses.has(run.status) && resumed?.event.operation.tag !== "LINKED") return null;
    if (resumed !== null && resumed.runId !== run.id) throw new TypeError("resumed continuation predecessor changed");
    const interaction = stageRunInteraction(run, events);
    const trigger = events.findLast((event) => isProviderTurnTrigger(run, event, events));
    if (!trigger) throw new TypeError("interrupted stage lacks exact productive trigger");
    const uninvoked = interaction.tag === "PROCESSING" && stageTurnWasUninvoked(runtime, run, trigger);
    if (interaction.tag === "PROCESSING" && !uninvoked) {
      markInterruptedStage(runtime, run);
      return null;
    }
    const controlling = stageContinuationControlEvent(events);
    if (
      controlling === null ||
      (resumed?.event.operation.tag === "LINKED" && controlling.id !== resumed.event.operation.predecessorEventId)
    )
      throw new TypeError("linked recovery lacks exact controlling event");
    const acceptedDecisionId = acceptedIdForRun(runtime, run);
    try {
      return await startStageRunUnlocked(
        runtime,
        workItemId,
        linkedContinuationCommand(runtime, run, acceptedDecisionId),
        acceptedDecisionId,
        null,
        uninvoked ? trigger.id : null,
      );
    } catch (error) {
      recordContinuationHold(
        runtime,
        owner,
        controlling,
        { tag: "LINKED", predecessorRunId: run.id, predecessorEventId: controlling.id },
        error,
      );
      return null;
    }
  });

export const startStageRun = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: RunMode | StartWorkItemRun,
): Promise<Run> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const start = StartWorkItemRunSchema.parse(typeof command === "string" ? { mode: command } : command);
    const owner = getWorkItem(runtime, workItemId);
    if (stageContinuationHold(runtime, owner) !== null || stageContinuationHold(runtime, owner, true) !== null)
      throw new TypeError("retained continuation owns admission");
    const runs = listRuns(runtime, workItemId);
    const events = runs.flatMap((member) => listRunEvents(runtime, member.id));
    const decisions = loadWorkItemDecisions(runtime.database, workItemId);
    if (
      !("continueFromRunId" in start) &&
      !("expectedTerminalRunId" in start) &&
      !ordinaryStageStartIsAdmitted(owner, runs, events, decisions)
    )
      throw new TypeError("ordinary Start requires an unconsumed current human phase selection");
    const predecessor =
      "continueFromRunId" in start
        ? getRun(runtime, start.continueFromRunId)
        : "expectedTerminalRunId" in start
          ? getRun(runtime, start.expectedTerminalRunId)
          : null;
    const accepted = decisions.length > 0 ? null : unfinishedAcceptedDecisionForWorkItem(owner, runs, events);
    const inherited = predecessor === null ? null : acceptedIdForRun(runtime, predecessor);
    // Public recovery cannot replace a still-processing accepted conformance
    // operation. Internal replacement uses the existing coordinator owner.
    const acceptedTerminalRecovery =
      "continueFromRunId" in start &&
      predecessor !== null &&
      inherited === accepted?.id &&
      (predecessor.status === "FAILED" || predecessor.status === "BLOCKED" || predecessor.status === "CANCELLED");
    if (accepted !== null && !acceptedTerminalRecovery) {
      throw new TypeError("unfinished accepted conformance permits only the exact terminal linked recovery");
    }
    return startStageRunUnlocked(runtime, workItemId, start, inherited);
  });

const requireRetainedStageMethod = async (runtime: CoordinatorRuntime, workItem: WorkItem, run: Run): Promise<void> => {
  if (run.workItemId !== workItem.id || run.stage !== workItem.stage || !isPreSignoffStage(run.stage))
    throw new TypeError("retained stage method requires its current WorkItem owner");
  const method = resolveBoundInstructionMethod(runtime, run, null, {
    kind: workItemKindForSchema(workItem.schemaId),
    stage: run.stage,
    role: "STAGE",
    qa: false,
  });
  await requireStageMethodAvailable(runtime, workItem, method);
};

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
  if (
    workItem.stage !== run.stage ||
    workItem.status !== "ACTIVE" ||
    runtime.stageTurnTasks.has(run.id) ||
    stageContinuationHold(runtime, workItem) !== null ||
    stageContinuationHold(runtime, workItem, true) !== null
  )
    throw new TypeError("stage input owner is not settled");
  await observeStageAuthorityCurrentness(runtime, workItem.id, run.stage, run.id);
  const contextState = await resolveStageContextState(runtime, workItem, run.stage);
  if (contextState.staleStage !== null)
    throw staleAuthorityFailure(contextState.staleStage, "current upstream authority is stale");
  const context = contextState.context;
  if (!(await stageSessionMaterialIsCurrent(runtime, workItem, run, context)))
    throw stageContinuationFailure("stage input requires a linked continuation");

  await requireRetainedStageMethod(runtime, workItem, run);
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
    if (
      runtime.schedulerStopped ||
      canonicalJson(run) !== canonicalJson(currentRun) ||
      canonicalJson(workItem) !== canonicalJson(currentWorkItem) ||
      currentWorkItem.stage !== currentRun.stage ||
      currentWorkItem.status !== "ACTIVE"
    ) {
      throw new TypeError("WorkItem lifecycle changed before human input commit");
    }
    if (currentRun.status === "RUNNING" && requestEventId !== null) {
      const finding = currentReadinessFinding(currentRun, currentEvents);
      const decisions = loadWorkItemDecisions(runtime.database, workItem.id);
      if (
        !latestHumanStageDecision(workItem.id, decisions) ||
        !stageRunBelongsToHumanDecision(currentRun, currentEvents, decisions) ||
        !finding ||
        !text.trim() ||
        text.includes("\0") ||
        !readinessTargetMaterialIsCurrent(finding.target, workItem.id, context.artifacts)
      )
        throw new TypeError("correction request requires current R3 finding material");
    }
    if (currentRun.status === "WAITING_FOR_INPUT") {
      updateRun(runtime, currentRun.id, { status: nextStageRunStatus(currentRun, { tag: "INPUT_RECEIVED" }) });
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

const continueAcceptedStageUnlocked = async (
  runtime: CoordinatorRuntime,
  decision: RunEvent,
  afterLinkedStart?: (run: Run, started: RunEvent) => void,
): Promise<Run | null> => {
  if (decision.event.tag !== "STAGE_DECISION_RECORDED" || decision.event.decision.tag !== "ACCEPT")
    throw new TypeError("accepted stage continuation requires exact durable consent");
  const predecessor = getRun(runtime, decision.runId);
  const owner = getWorkItem(runtime, predecessor.workItemId);
  if (
    latestCurrentStageRun(owner, listRuns(runtime, owner.id))?.id !== predecessor.id ||
    owner.status !== "ACTIVE" ||
    owner.stage !== decision.event.owningStage
  )
    throw new TypeError("accepted stage continuation owner changed");
  try {
    const target = decision.event.decision.target;
    if (target.tag === "PROPOSAL") {
      const proposal = getRunEvent(runtime, target.proposalEventId);
      if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") throw new TypeError("invalid accepted target");
      if (proposalDisposition(runtime, proposal) === null) {
        if (proposalAdoptionRequest(runtime, proposal) !== null) return null;
        await withRepositoryMutation(runtime, owner.repositoryRoot, publicationPaths(proposal.event, "REVIEW"), () =>
          adoptArtifactProposalUnlocked(runtime, proposal.id, false, decision.id),
        );
      }
    }
    return await startAcceptedConformanceRunUnlocked(
      runtime,
      decision.id,
      afterLinkedStart === undefined
        ? startStageRunUnlocked
        : (owner, workItemId, command, acceptedDecisionEventId) =>
            startStageRunUnlocked(owner, workItemId, command, acceptedDecisionEventId, null, null, afterLinkedStart),
    );
  } catch (error) {
    await stopActiveProvider(runtime, decision.runId);
    recordContinuationHold(runtime, owner, decision, { tag: "ACCEPT", decisionEventId: decision.id }, error);
    return null;
  }
};

/** The orchestration owner composes the exact scheduling wake that lower
 * stage-settlement invokes after a durable ACCEPT/publication. */
export const startAcceptedConformanceRun = (runtime: CoordinatorRuntime, decisionEventId: RunEventId): Promise<Run> => {
  const decision = getRunEvent(runtime, decisionEventId);
  const workItemId = getRun(runtime, decision.runId).workItemId;
  return withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const successor = await startAcceptedConformanceRunUnlocked(runtime, decisionEventId, startStageRunUnlocked);
    if (successor === null) throw new TypeError("accepted conformance not admitted");
    return successor;
  });
};

export const submitStageDecision = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: StageDecisionCommand,
  onCommitted?: (event: WorkItemDecision) => void,
): Promise<WorkItemDecision> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    return submitStageDecisionUnlocked(runtime, workItemId, command, async (owner, receipt) => {
      onCommitted?.(receipt);
      const selected = receipt.event.tag === "STAGE_DECISION_RECORDED" ? receipt.event.decision : null;
      if (selected?.tag === "ACCEPT" && selected.target.tag === "PROPOSAL") {
        const proposal = getRunEvent(owner, selected.target.proposalEventId);
        if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") throw new TypeError("reviewed proposal is missing");
        if (proposalDisposition(owner, proposal) === null)
          await withRepositoryMutation(
            owner,
            getWorkItem(owner, workItemId).repositoryRoot,
            publicationPaths(proposal.event, "REVIEW"),
            () => adoptArtifactProposalUnlocked(owner, proposal.id, false, receipt.id),
            proposal.id,
          );
      }
      const current = getWorkItem(owner, workItemId);
      if (isPreSignoffStage(current.stage)) {
        await wakePendingStageEntryUnlocked(owner, workItemId);
      }
    });
  });
