import type { Run, RunId } from "../core/contracts.ts";
import { executionTaskActionIsAdmitted, nextSignedRunSettlement, nextSignedTaskState } from "../core/execution.ts";
import {
  currentUnacceptedDraftHead,
  nextStageRunStatus,
  stageRunCancellationIsAdmitted,
} from "../core/stage-admission.ts";
import { nowIsoDateTime } from "../shell/runtime.ts";
import { loadTaskStatesForApproval, withTransaction } from "../shell/sqlite.ts";
import { signedPlanBytes } from "./approval-authority.ts";
import { recordPendingProposalRejection } from "./proposal-publication.ts";
import { currentApprovalForWorkItem, getWorkItem } from "./authority";
import { latestRunForTask } from "./execution-history.ts";
import {
  appendInterruptedResultsForOpenRequests,
  applyExecutionBlockDecision,
  markTaskState,
} from "./execution-settlement.ts";
import { getRun, listRunEvents, stopActiveProvider, updateRun } from "./run.ts";
import { type CoordinatorRuntime, withWorkItemOperatorMutation } from "./runtime.ts";
import { draftInputForStageRun, stageContinuationHold } from "./run-history.ts";

const cancelRunUnlocked = async (runtime: CoordinatorRuntime, runId: RunId): Promise<Run> => {
  const run = getRun(runtime, runId);
  const owner = getWorkItem(runtime, run.workItemId);
  if (
    run.role === "STAGE" &&
    (stageContinuationHold(runtime, owner) !== null || stageContinuationHold(runtime, owner, true) !== null)
  )
    throw new TypeError("retained stage continuation forbids ordinary cancellation");
  if (run.status !== "RUNNING" && run.status !== "WAITING_FOR_INPUT") {
    throw new TypeError("Run is not cancellable");
  }
  if (
    run.role === "STAGE" &&
    !stageRunCancellationIsAdmitted(run, listRunEvents(runtime, run.id), draftInputForStageRun(runtime, run))
  ) {
    throw new TypeError("STAGE Run cancellation is not admitted by current lifecycle custody");
  }
  const approval = run.executionTaskId === null ? null : currentApprovalForWorkItem(runtime, run.workItemId);
  const plan = approval === null ? null : await signedPlanBytes(runtime, approval);
  const cancelled = withTransaction(runtime.database, () => {
    const current = getRun(runtime, run.id);
    if (current.status !== "RUNNING" && current.status !== "WAITING_FOR_INPUT") {
      throw new TypeError("Run stopped being cancellable before Cancel commit");
    }
    if (
      current.role === "STAGE" &&
      !stageRunCancellationIsAdmitted(
        current,
        listRunEvents(runtime, current.id),
        draftInputForStageRun(runtime, current),
      )
    ) {
      throw new TypeError("STAGE Run cancellation custody changed before commit");
    }
    if (current.executionTaskId !== null) {
      const owner = getWorkItem(runtime, current.workItemId);
      const taskState =
        approval === null
          ? undefined
          : loadTaskStatesForApproval(runtime.database, approval.id).find(
              ([id]) => id === current.executionTaskId,
            )?.[1];
      if (
        approval === null ||
        plan === null ||
        currentApprovalForWorkItem(runtime, owner.id)?.id !== approval.id ||
        latestRunForTask(runtime, current.executionTaskId)?.id !== current.id ||
        !runtime.executionDrives.has(current.executionTaskId) ||
        taskState === undefined ||
        !executionTaskActionIsAdmitted(owner, { state: taskState }, "CANCEL", current, true)
      ) {
        throw new TypeError("execution cancellation owner changed before Cancel commit");
      }
      markTaskState(runtime, current.executionTaskId, nextSignedTaskState(taskState, { tag: "BLOCK" }));
      applyExecutionBlockDecision(runtime, approval, plan);
    }
    // A lawful Cancel discards the exact current unaccepted head in the same
    // SQLite transaction as the terminal Run. Publication intent and unfinished
    // accepted conformance have already been refused by the shared core guard.
    if (current.role === "STAGE") {
      const pending = currentUnacceptedDraftHead(draftInputForStageRun(runtime, current));
      if (pending !== null) recordPendingProposalRejection(runtime, pending.proposal);
    }
    // §40.2/§18: an explicit Cancel settles any still-open signed operation
    // request as INTERRUPTED in this same transaction. Exactly one result is
    // appended; physical exclusion is retained by the owning drive through
    // the drain awaited below, including across a restart.
    appendInterruptedResultsForOpenRequests(runtime, current.id);
    return updateRun(runtime, current.id, {
      ...(current.role === "STAGE"
        ? { status: nextStageRunStatus(current, { tag: "RETIRE" }) }
        : nextSignedRunSettlement(current, { tag: "CANCEL" })),
      endedAt: nowIsoDateTime(),
      providerSessionId: null,
    });
  });
  // Cancellation wins the durable race first. Only after the winning Run
  // state is committed may provider/session interruption begin.
  runtime.executionGateAborts.get(run.id)?.abort();
  const active = runtime.activeProviders.get(run.id);
  if (active !== undefined) {
    active.cancellation.abort();
    await active.server.client.session.interrupt({ sessionID: active.sessionId, resume: false }).catch(() => undefined);
  }
  await stopActiveProvider(runtime, run.id);
  if (run.executionTaskId !== null) {
    await runtime.executionDrives.get(run.executionTaskId)?.catch(() => undefined);
  }
  return cancelled;
};

export const cancelRun = (runtime: CoordinatorRuntime, runId: RunId): Promise<Run> => {
  const run = getRun(runtime, runId);
  return withWorkItemOperatorMutation(runtime, run.workItemId, () => cancelRunUnlocked(runtime, runId));
};
