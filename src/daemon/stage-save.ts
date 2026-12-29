import { canonicalJson, latestCurrentStageRun } from "../core/canonical.ts";
import type { Run, RunEventPayload, Sha256, UpstreamReturnStage, WorkItem } from "../core/contracts.ts";
import {
  currentUnacceptedDraftHead,
  deriveProposalDecision,
  nextStageRunStatus,
  settledStageWriteFenceIsAdmitted,
  currentStageContinuationHold,
  type SettledStageWriteFence,
  type StageSaveRequest,
  unfinishedAcceptedDecisionForWorkItem,
} from "../core/stage-admission.ts";
import { requireProposalTemporaryAbsent, settleStageSaveReadback } from "../shell/file-write.ts";
import { ensureInsideRoot, readWorkingTreeFile } from "../shell/repository.ts";
import { newRunEventId, nowIsoDateTime, sha256 } from "../shell/runtime.ts";
import { loadWorkItemDecisions, loadArtifact, loadWorkItem, withTransaction } from "../shell/sqlite.ts";
import { activeRunStatuses, appendRunEvent, getRun, stopActiveProvider, updateRun } from "./run.ts";
import { stageEntryHistory } from "./run-history.ts";
import { type CoordinatorRuntime, pendingStageSave } from "./runtime.ts";
import { requireSelectedRepositorySourcePaths } from "./source-observation.ts";

type SavePayload = StageSaveRequest["event"];
type SaveCause = Extract<
  Extract<RunEventPayload, { tag: "STAGE_ENTRY_RECORDED" }>["cause"],
  { tag: "SOURCE_CHANGED" | "ARTIFACT_CHANGED" }
>;

export const stageSaveTargetPath = (runtime: CoordinatorRuntime, item: WorkItem, target: SavePayload["target"]) => {
  if (target.tag === "SOURCE") return item.sourcePath;
  const artifact = loadArtifact(runtime.database, target.artifactRefId);
  if (artifact.workItemId !== item.id) throw new TypeError("foreign artifact Save target");
  return artifact.repositoryPath;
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
  if (
    deriveProposalDecision({
      workItemId: item.id,
      stage,
      runs,
      events,
      decisions: loadWorkItemDecisions(runtime.database, item.id),
    }).tag !== "NONE"
  )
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
): Promise<StageSaveRequest | null> => {
  if (base === postimage || item.stage === "IDEA") return null;
  const stage = item.stage;
  if (stage === "EXECUTION" || stage === "AWAITING_ACCEPTANCE" || stage === "COMPLETE")
    throw new TypeError("stage Save requires pre-signoff owner");
  const anchor = assertSettled(runtime, item, fence);
  if (!anchor) {
    if (fence !== undefined) throw new TypeError("fenced stage Save requires an actual causal Run anchor");
    return null;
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
  _to: UpstreamReturnStage,
  cause: SaveCause,
): void => {
  const anchor = assertStageSave(runtime, item, request);
  if (proveStageSaveReadback(runtime, item, request) !== "POSTIMAGE" || cause.saveRequestEventId !== request.id)
    throw new TypeError("stage Save settlement requires its durable postimage");
  const { runs, events } = stageEntryHistory(runtime, item.id);
  const fence = requestFence(request);
  const draft = fence
    ? currentUnacceptedDraftHead({
        workItemId: item.id,
        stage: fence.expectedStage,
        runs,
        events,
        decisions: loadWorkItemDecisions(runtime.database, item.id),
      })
    : null;
  if ((draft?.proposal.id ?? null) !== request.event.discardProposalEventId)
    throw new TypeError("stage Save discard identity changed");
  appendRunEvent(runtime, anchor.id, { tag: "STAGE_SAVE_COMPLETED", requestEventId: request.id });
  if (draft)
    appendRunEvent(runtime, draft.run.id, {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      proposalEventId: draft.proposal.id,
      disposition: "REJECTED",
      adoptedArtifactRefId: null,
    });
  if (fence && activeRunStatuses.has(anchor.status))
    updateRun(runtime, anchor.id, {
      status: nextStageRunStatus(anchor, { tag: "RETIRE" }),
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
