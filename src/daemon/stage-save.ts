import { canonicalJson, latestCurrentStageRun } from "../core/canonical.ts";
import type { Run, ArtifactRefId, WorkItem } from "../core/contracts.ts";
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
import { newRunEventId, nowIsoDateTime } from "../shell/runtime.ts";
import { loadWorkItemDecisions, loadWorkItem } from "../shell/sqlite.ts";
import { activeRunStatuses, appendRunEvent, getRun, stopActiveProvider, updateRun } from "./run.ts";
import { stageEntryHistory } from "./run-history.ts";
import type { CoordinatorRuntime } from "./runtime.ts";

type SavePayload = StageSaveRequest["event"];
const assertSettled = (runtime: CoordinatorRuntime, item: WorkItem, fence?: SettledStageWriteFence): Run | null => {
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
  if (fence) {
    if (!settledStageWriteFenceIsAdmitted(item, runs, events, fence)) throw new TypeError("stale stage Save fence");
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
  return anchor;
};

// A settled OPEN turn can retain its idle provider until the operator
// retires the Run. Validate the exact fence before draining it. Settlement
// repeats admission in the transaction after the asynchronous stop.
export const drainSettledSaveProvider = async (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  fence: SettledStageWriteFence,
) => {
  const anchor = assertSettled(runtime, item, fence);
  if (!anchor || !runtime.operatorMutations.has(item.id))
    throw new TypeError("stage Save requires current operator custody");
  await stopActiveProvider(runtime, anchor.id);
};

export const settleLifecycleSave = (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  target: SavePayload["target"],
  base: ArtifactRefId,
  postimage: ArtifactRefId,
  fence?: SettledStageWriteFence,
): void => {
  if (
    !runtime.database.inTransaction ||
    base === postimage ||
    (target.tag === "SOURCE" ? item.sourceRevisionId : target.artifactRefId) !== base
  )
    throw new TypeError("stage Save requires exact revision and transaction");
  const stage = item.stage;
  if (stage === "IDEA") {
    if (fence || target.tag !== "SOURCE") throw new TypeError("invalid IDEA Save");
    return;
  }
  if (stage === "EXECUTION" || stage === "AWAITING_ACCEPTANCE" || stage === "COMPLETE")
    throw new TypeError("stage Save requires pre-signoff owner");
  const anchor = assertSettled(runtime, item, fence);
  if (!anchor) {
    if (fence !== undefined) throw new TypeError("fenced stage Save requires an actual causal Run anchor");
    return;
  }
  if (runtime.activeProviders.has(anchor.id)) throw new TypeError("stage Save requires provider drain");
  const requestId = newRunEventId();
  const { head } = stageEntryHistory(runtime, item.id);
  const value = appendRunEvent(
    runtime,
    anchor.id,
    {
      tag: "STAGE_SAVE_REQUESTED",
      entryEventId: head?.id ?? null,
      owningStage: stage,
      target,
      expectedBaseRevisionId: base,
      postimageRevisionId: postimage,
      expectedRunId: fence?.expectedRunId ?? null,
      expectedRunEventSequence: fence?.expectedRunEventSequence ?? 0,
      discardProposalEventId: fence?.discardProposalEventId ?? null,
    },
    requestId,
  );
  if (value.event.tag !== "STAGE_SAVE_REQUESTED") throw new TypeError("Save request encoding changed");
  const { runs, events } = stageEntryHistory(runtime, item.id);
  const draft = fence
    ? currentUnacceptedDraftHead({
        workItemId: item.id,
        stage: fence.expectedStage,
        runs,
        events,
        decisions: loadWorkItemDecisions(runtime.database, item.id),
      })
    : null;
  if ((draft?.proposal.id ?? null) !== value.event.discardProposalEventId)
    throw new TypeError("stage Save discard identity changed");
  appendRunEvent(runtime, anchor.id, { tag: "STAGE_SAVE_COMPLETED", requestEventId: requestId });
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
