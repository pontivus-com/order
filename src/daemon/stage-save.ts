import { canonicalJson, latestCurrentStageRun } from "../core/canonical.ts";
import {
  type InstructionMethod,
  type Run,
  type RunEventPayload,
  type Sha256,
  type UpstreamReturnStage,
  type WorkItem,
  WorkItemSchema,
  type WorkItemSourceSnapshot,
  WorkItemSourceSnapshotSchema,
} from "../core/contracts.ts";
import { artifactDirectEditIsAllowed, artifactReturnOwner, transitionWorkItem } from "../core/lifecycle.ts";
import {
  currentUnacceptedDraftHead,
  deriveProposalDecision,
  settledStageWriteFenceIsAdmitted,
  currentStageContinuationHold,
  type SettledStageWriteFence,
  type StageSaveRequest,
  unfinishedAcceptedDecisionForWorkItem,
} from "../core/stage-admission.ts";
import { type ResolvedContext, resolvedContext, resolveStageContextState, staleAuthorityFailure } from "./authority.ts";
import { requireProposalTemporaryAbsent, settleStageSaveReadback } from "../shell/file-write.ts";
import { ensureInsideRoot, readWorkingTreeFile, resolveHeadCommit } from "../shell/repository.ts";
import { newRunEventId, newRunId, nowIsoDateTime, sha256 } from "../shell/runtime.ts";
import { loadArtifact, loadWorkItem, withTransaction } from "../shell/sqlite.ts";
import { activeRunStatuses, appendRunEvent, getRun, stopActiveProvider, updateRun } from "./run.ts";
import { recordStageEntry, stageEntryHistory } from "./run-history.ts";
import { type CoordinatorRuntime, pendingStageSave } from "./runtime.ts";
import {
  prepareAnchorlessStageSuccessor,
  requireStageMethodAvailable,
  resolveAnchorlessStageBinding,
} from "./stage.ts";
import type { AnchorlessStageSaveCause } from "./stage.ts";
import { requireSelectedRepositorySourcePaths } from "./source-observation.ts";

type SavePayload = StageSaveRequest["event"];
type SaveCause = Extract<
  Extract<RunEventPayload, { tag: "STAGE_ENTRY_RECORDED" }>["cause"],
  { tag: "SOURCE_CHANGED" | "ARTIFACT_CHANGED" }
>;

export type AnchorlessStageSave = Readonly<{
  tag: "ANCHORLESS";
  to: UpstreamReturnStage;
  context: ResolvedContext;
  baselineCommit: Sha256;
  configurationSha256: Sha256;
  boundMethod: InstructionMethod;
  manifestSha256: Sha256;
  path: string;
}>;

export type StageSaveAdmission = StageSaveRequest | AnchorlessStageSave;

export type AnchorlessStageSettlement = Readonly<{
  to: UpstreamReturnStage;
  cause: AnchorlessStageSaveCause;
  /** Call only inside the caller's publication settlement transaction. */
  commit: () => () => void;
}>;

export const stageSaveTargetPath = (runtime: CoordinatorRuntime, item: WorkItem, target: SavePayload["target"]) => {
  if (target.tag === "SOURCE") return item.sourcePath;
  const artifact = loadArtifact(runtime.database, target.artifactRefId);
  if (artifact.workItemId !== item.id) throw new TypeError("foreign artifact Save target");
  return artifact.repositoryPath;
};

/** P6 §10 anchorless atomic successor admission. Nothing here appends a Save
 * request or invents a Run: publication is only permitted after independent
 * proof of an exact target, lawful new owner and retained history without an
 * actual causal Run anchor. */
const prepareAnchorlessAdmission = async (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  target: SavePayload["target"],
  base: Sha256,
  postimage: Sha256,
): Promise<AnchorlessStageSave> => {
  const { runs, events, head } = stageEntryHistory(runtime, item.id);
  if (head !== null) throw new TypeError("anchorless Save requires retained history without a stage entry anchor");
  if (pendingStageSave(runtime, item.id) !== null)
    throw new TypeError("anchorless Save cannot bypass an unresolved Save");
  if (
    currentStageContinuationHold(item, runs, events, false) !== null ||
    currentStageContinuationHold(item, runs, events, true) !== null
  )
    throw new TypeError("anchorless Save cannot bypass a continuation hold");
  if (
    runs.some(
      (run) =>
        activeRunStatuses.has(run.status) ||
        runtime.activeProviders.has(run.id) ||
        runtime.stageTurnTasks.has(run.id) ||
        runtime.activeProviderDrains.has(run.id),
    )
  )
    throw new TypeError("anchorless Save requires no active or undrained Run");
  const path = stageSaveTargetPath(runtime, item, target);
  const manifest = requireSelectedRepositorySourcePaths(runtime, item.repositoryRoot);
  if (sha256(readWorkingTreeFile(item.repositoryRoot, path)) !== base)
    throw new TypeError("anchorless Save base changed");
  requireProposalTemporaryAbsent(ensureInsideRoot(item.repositoryRoot, path, false), newRunEventId());
  let to: UpstreamReturnStage;
  if (target.tag === "SOURCE") {
    to = "R1";
  } else {
    const artifact = loadArtifact(runtime.database, target.artifactRefId);
    if (artifact.workItemId !== item.id || artifact.sha256 !== base || !artifactDirectEditIsAllowed(item, artifact))
      throw new TypeError("anchorless artifact Save target is not directly editable");
    to = artifactReturnOwner(artifact);
  }
  if (to === "R3" || latestCurrentStageRun({ ...item, stage: to }, runs) !== null)
    throw new TypeError("anchorless Save requires a target owner without a producing Run");
  if (deriveProposalDecision({ workItemId: item.id, stage: to, runs, events }).tag !== "NONE")
    throw new TypeError("anchorless Save cannot discard unresolved proposal");
  const transition =
    target.tag === "SOURCE"
      ? transitionWorkItem(item, { tag: "SOURCE_AUTHORITY_CHANGED" })
      : transitionWorkItem(item, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: to });
  if (transition.stage !== to || transition.status !== "ACTIVE")
    throw new TypeError("anchorless Save has no lawful new owner transition");
  const next = WorkItemSchema.parse({
    ...item,
    ...transition,
    ...(target.tag === "SOURCE" ? { sourceSha256: postimage } : {}),
  });
  const observation = await resolveStageContextState(runtime, next, to, true);
  if (observation.staleStage !== null)
    throw staleAuthorityFailure(observation.staleStage, "current upstream conformance is missing or stale");
  const binding = resolveAnchorlessStageBinding(runtime, next, to);
  await requireStageMethodAvailable(runtime, next, binding.boundMethod);
  const baselineCommit = await resolveHeadCommit(next.repositoryRoot);
  if ((await resolveHeadCommit(next.repositoryRoot)) !== baselineCommit)
    throw new TypeError("anchorless Save baseline changed during preparation");
  return {
    tag: "ANCHORLESS",
    to,
    context: observation.context,
    baselineCommit,
    configurationSha256: binding.configurationSha256,
    boundMethod: binding.boundMethod,
    manifestSha256: manifest.sha256,
    path,
  };
};

/** Resolve the successor context against published material and preallocate all
 * successor ids. The returned commit is a transaction-local primitive: the
 * caller invokes it after its exact readback and projection writes. */
export const prepareAnchorlessStageSettlement = async (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  admission: AnchorlessStageSave,
  next: WorkItem,
  to: UpstreamReturnStage,
  cause: SaveCause,
  source?: WorkItemSourceSnapshot,
): Promise<AnchorlessStageSettlement> => {
  if (
    admission.tag !== "ANCHORLESS" ||
    to !== admission.to ||
    cause.saveRequestEventId !== null ||
    next.id !== item.id ||
    next.stage !== to ||
    next.status !== "ACTIVE"
  )
    throw new TypeError("anchorless Save settlement identity changed");
  if (canonicalJson(loadWorkItem(runtime.database, item.id)) !== canonicalJson(item))
    throw new TypeError("anchorless Save settlement owner changed");
  const binding = resolveAnchorlessStageBinding(runtime, next, to);
  if (
    binding.configurationSha256 !== admission.configurationSha256 ||
    canonicalJson(binding.boundMethod) !== canonicalJson(admission.boundMethod)
  )
    throw new TypeError("anchorless Save instruction binding changed before settlement");
  if ((await resolveHeadCommit(next.repositoryRoot)) !== admission.baselineCommit)
    throw new TypeError("anchorless Save baseline changed before settlement");
  let context = admission.context;
  if (cause.tag === "SOURCE_CHANGED") {
    if (source === undefined) throw new TypeError("anchorless source Save requires its exact published source");
    const snapshot = WorkItemSourceSnapshotSchema.parse({
      path: source.path,
      sha256: source.sha256,
      metadata: source.metadata,
      markdown: source.markdown,
      bodyMarkdown: source.bodyMarkdown,
    });
    context = resolvedContext(
      next,
      snapshot,
      to,
      admission.context.authority,
      admission.context.artifacts,
      admission.context.upstreamConformance ?? [],
    );
  } else {
    const observation = await resolveStageContextState(runtime, next, to, true);
    if (observation.staleStage !== null)
      throw staleAuthorityFailure(observation.staleStage, "current upstream conformance is missing or stale");
    context = observation.context;
  }
  const entryEventId = newRunEventId();
  const runId = newRunId();
  const startedEventId = newRunEventId();
  return {
    to,
    cause,
    commit: () =>
      prepareAnchorlessStageSuccessor({
        runtime,
        item,
        next,
        from: item.stage,
        to,
        cause,
        entryEventId,
        runId,
        startedEventId,
        context,
        baselineCommit: admission.baselineCommit,
        configurationSha256: admission.configurationSha256,
        boundMethod: admission.boundMethod,
      }).schedule,
  };
};

const assertSettled = (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  fence?: SettledStageWriteFence,
  request?: StageSaveRequest,
): Run | null => {
  if (canonicalJson(loadWorkItem(runtime.database, item.id)) !== canonicalJson(item))
    throw new TypeError("stage Save owner changed");
  const { runs, events, head } = stageEntryHistory(runtime, item.id);
  if (unfinishedAcceptedDecisionForWorkItem(item, runs, events) !== null)
    throw new TypeError("unfinished accepted conformance forbids stage Save");
  if (
    currentStageContinuationHold(item, runs, events) !== null ||
    currentStageContinuationHold(item, runs, events, true) !== null
  )
    throw new TypeError("stage Save cannot bypass a continuation hold");
  if (
    runtime.unprovedProcessSettlement !== null ||
    runs.some(
      (run) =>
        runtime.stageTurnTasks.has(run.id) ||
        runtime.activeProviderDrains.has(run.id) ||
        runtime.executionGateAborts.has(run.id) ||
        (run.executionTaskId !== null && runtime.executionDrives.has(run.executionTaskId)),
    )
  )
    throw new TypeError("stage Save requires drained effects");
  if (
    request &&
    (pendingStageSave(runtime, item.id)?.id !== request.id ||
      request.event.owningStage !== item.stage ||
      request.event.entryEventId !== (head?.id ?? null))
  )
    throw new TypeError("stage Save request owner or entry changed");
  if (fence) {
    const prefix = request ? events.filter((event) => event.id !== request.id) : events;
    if (!settledStageWriteFenceIsAdmitted(item, runs, prefix, fence))
      throw new TypeError("settled stage Save fence is no longer admitted");
    if (request && (request.runId !== fence.expectedRunId || request.sequence !== fence.expectedRunEventSequence + 1))
      throw new TypeError("stage Save lost its pre-request fence");
    return getRun(runtime, fence.expectedRunId);
  }
  if (runs.some((run) => activeRunStatuses.has(run.status) || runtime.activeProviders.has(run.id)))
    throw new TypeError("ordinary Save requires no active Run");
  const stage = item.stage === "AWAITING_SIGNOFF" ? "R3" : item.stage;
  if (stage !== "R1" && stage !== "R2" && stage !== "DESIGN" && stage !== "PLAN" && stage !== "R3") return null;
  if (deriveProposalDecision({ workItemId: item.id, stage, runs, events }).tag !== "NONE")
    throw new TypeError("ordinary Save cannot discard unresolved proposal");
  const anchor = latestCurrentStageRun({ ...item, stage }, runs) ?? (head ? getRun(runtime, head.runId) : null);
  if (request && anchor?.id !== request.runId) throw new TypeError("ordinary Save anchor changed");
  return anchor;
};

export const beginStageSave = async (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  target: SavePayload["target"],
  base: Sha256,
  postimage: Sha256,
  fence?: SettledStageWriteFence,
): Promise<StageSaveAdmission | null> => {
  if (base === postimage || item.stage === "IDEA") return null;
  const stage = item.stage;
  if (stage === "EXECUTION" || stage === "AWAITING_ACCEPTANCE" || stage === "COMPLETE")
    throw new TypeError("stage Save requires pre-signoff owner");
  const anchor = assertSettled(runtime, item, fence);
  if (!anchor) {
    if (fence !== undefined) throw new TypeError("fenced stage Save requires an actual causal Run anchor");
    return prepareAnchorlessAdmission(runtime, item, target, base, postimage);
  }
  const path = stageSaveTargetPath(runtime, item, target);
  const manifest = requireSelectedRepositorySourcePaths(runtime, item.repositoryRoot);
  if (sha256(readWorkingTreeFile(item.repositoryRoot, path)) !== base) throw new TypeError("stage Save base changed");
  if (fence) await stopActiveProvider(runtime, anchor.id);
  const requestId = newRunEventId();
  return withTransaction(runtime.database, () => {
    if (assertSettled(runtime, item, fence)?.id !== anchor.id || runtime.activeProviders.has(anchor.id))
      throw new TypeError("stage Save predecessor changed");
    requireSelectedRepositorySourcePaths(runtime, item.repositoryRoot, manifest.sha256);
    if (sha256(readWorkingTreeFile(item.repositoryRoot, path)) !== base) throw new TypeError("stage Save base changed");
    requireProposalTemporaryAbsent(ensureInsideRoot(item.repositoryRoot, path, false), requestId);
    const { head } = stageEntryHistory(runtime, item.id);
    const value = appendRunEvent(
      runtime,
      anchor.id,
      {
        tag: "STAGE_SAVE_REQUESTED",
        entryEventId: head?.id ?? null,
        owningStage: stage,
        target,
        baseSha256: base,
        postimageSha256: postimage,
        expectedRunId: fence?.expectedRunId ?? null,
        expectedRunEventSequence: fence?.expectedRunEventSequence ?? 0,
        discardProposalEventId: fence?.discardProposalEventId ?? null,
      },
      requestId,
    );
    if (value.event.tag !== "STAGE_SAVE_REQUESTED") throw new TypeError("Save request encoding changed");
    return { ...value, event: value.event };
  });
};

const requestFence = (request: StageSaveRequest): SettledStageWriteFence | undefined => {
  const value = request.event;
  if (value.expectedRunId === null) return undefined;
  if (value.owningStage === "AWAITING_SIGNOFF") throw new TypeError("invalid fenced signoff Save");
  return {
    expectedStage: value.owningStage,
    expectedRunId: value.expectedRunId,
    expectedRunEventSequence: value.expectedRunEventSequence,
    discardProposalEventId: value.discardProposalEventId,
  };
};

export const assertStageSave = (runtime: CoordinatorRuntime, item: WorkItem, request: StageSaveRequest): Run => {
  const anchor = assertSettled(runtime, item, requestFence(request), request);
  if (!anchor || anchor.id !== request.runId || runtime.activeProviders.has(anchor.id))
    throw new TypeError("stage Save predecessor not drained");
  requireSelectedRepositorySourcePaths(runtime, item.repositoryRoot);
  return anchor;
};

export const proveStageSaveReadback = (runtime: CoordinatorRuntime, item: WorkItem, request: StageSaveRequest) => {
  assertStageSave(runtime, item, request);
  return settleStageSaveReadback(
    ensureInsideRoot(item.repositoryRoot, stageSaveTargetPath(runtime, item, request.event.target), false),
    request.id,
    request.event.baseSha256,
    request.event.postimageSha256,
  );
};

/** Called only inside the atomic projection settlement transaction. */
export const commitStageSave = (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  request: StageSaveRequest,
  to: UpstreamReturnStage,
  cause: SaveCause,
): void => {
  const anchor = assertStageSave(runtime, item, request);
  if (proveStageSaveReadback(runtime, item, request) !== "POSTIMAGE" || cause.saveRequestEventId !== request.id)
    throw new TypeError("stage Save settlement requires its durable postimage");
  const { runs, events } = stageEntryHistory(runtime, item.id);
  const fence = requestFence(request);
  const draft = fence
    ? currentUnacceptedDraftHead({ workItemId: item.id, stage: fence.expectedStage, runs, events })
    : null;
  if ((draft?.proposal.id ?? null) !== request.event.discardProposalEventId)
    throw new TypeError("stage Save discard identity changed");
  recordStageEntry(runtime, anchor, item.stage, to, cause);
  if (draft)
    appendRunEvent(runtime, draft.run.id, {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      proposalEventId: draft.proposal.id,
      disposition: "REJECTED",
      adoptedArtifactRefId: null,
    });
  if (fence && activeRunStatuses.has(anchor.status))
    updateRun(runtime, anchor.id, {
      status: "CANCELLED",
      terminalClassification: null,
      endedAt: nowIsoDateTime(),
      providerSessionId: null,
    });
};

export const abortStageSave = (runtime: CoordinatorRuntime, item: WorkItem, request: StageSaveRequest): void => {
  withTransaction(runtime.database, () => {
    if (proveStageSaveReadback(runtime, item, request) !== "BASE")
      throw new TypeError("stage Save abort requires exact durable base");
    appendRunEvent(runtime, request.runId, { tag: "STAGE_SAVE_ABORTED", requestEventId: request.id });
  });
};
