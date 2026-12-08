import { type Approval, type Run, type RunId } from "../core/contracts.ts";
import { stageRunCancellationIsAdmitted } from "../core/stage-admission.ts";
import { executionTaskActionIsAdmitted } from "../core/execution.ts";
import { nowIsoDateTime } from "../shell/runtime.ts";
import { loadTaskStatesForApproval, withTransaction } from "../shell/sqlite.ts";
import { type CoordinatorRuntime, withWorkItemOperatorMutation } from "./runtime.ts";
import { getRun, listRunEvents, stopActiveProvider, updateRun } from "./run.ts";
import { signedPlanBytes } from "./approval-authority.ts";
import { applyExecutionBlockDecision, markTaskState } from "./execution-settlement.ts";
import { latestRunForTask } from "./execution-history.ts";
import { currentApprovalForWorkItem, getWorkItem } from "./authority";

const cancelRunUnlocked = async (
  runtime: CoordinatorRuntime,
  runId: RunId,
): Promise<Run> => {
  const run = getRun(runtime, runId);
  if (run.status !== "RUNNING" && run.status !== "WAITING_FOR_INPUT") {
    throw new TypeError("Run is not cancellable");
  }
  if (
    run.role === "STAGE" &&
    !stageRunCancellationIsAdmitted(run, listRunEvents(runtime, run.id))
  ) {
    throw new TypeError(
      "STAGE Run is not cancellable while a proposal owns attention",
    );
  }
  const approval =
    run.executionTaskId === null
      ? null
      : currentApprovalForWorkItem(runtime, run.workItemId);
  const plan =
    approval === null ? null : await signedPlanBytes(runtime, approval);
  const cancelled = withTransaction(runtime.database, () => {
    const current = getRun(runtime, run.id);
    if (
      current.status !== "RUNNING" &&
      current.status !== "WAITING_FOR_INPUT"
    ) {
      throw new TypeError("Run stopped being cancellable before Cancel commit");
    }
    if (
      current.role === "STAGE" &&
      !stageRunCancellationIsAdmitted(
        current,
        listRunEvents(runtime, current.id),
      )
    ) {
      throw new TypeError(
        "STAGE Run proposal state changed before Cancel commit",
      );
    }
    if (current.executionTaskId !== null) {
      const owner = getWorkItem(runtime, current.workItemId);
      if (
        approval === null ||
        plan === null ||
        currentApprovalForWorkItem(runtime, owner.id)?.id !== approval.id ||
        latestRunForTask(runtime, current.executionTaskId)?.id !== current.id ||
        !runtime.executionDrives.has(current.executionTaskId) ||
        !loadTaskStatesForApproval(runtime.database, approval.id).some(
          ([id, state]) =>
            id === current.executionTaskId && executionTaskActionIsAdmitted(owner, {state}, "CANCEL", current, true),
        )
      ) {
        throw new TypeError(
          "execution cancellation owner changed before Cancel commit",
        );
      }
      markTaskState(runtime, current.executionTaskId, "BLOCKED");
      applyExecutionBlockDecision(runtime, approval, plan);
    }
    return updateRun(runtime, current.id, {
      status: "CANCELLED",
      endedAt: nowIsoDateTime(),
      providerSessionId: null,
    });
  });
  // Cancellation wins the durable race first. Only after the winning Run
  // state is committed may provider/session interruption begin.
  runtime.executionGateAborts.get(run.id)?.abort();
  const active = runtime.activeProviders.get(run.id);
  if (active !== undefined) {
    await active.server.client.session
      .interrupt({ sessionID: active.sessionId, resume: false })
      .catch(() => undefined);
  }
  await stopActiveProvider(runtime, run.id);
  if (run.executionTaskId !== null) {
    await runtime.executionDrives
      .get(run.executionTaskId)
      ?.catch(() => undefined);
  }
  return cancelled;
};

export const cancelRun = (
  runtime: CoordinatorRuntime,
  runId: RunId,
): Promise<Run> => {
  const run = getRun(runtime, runId);
  return withWorkItemOperatorMutation(runtime, run.workItemId, () =>
    cancelRunUnlocked(runtime, runId),
  );
};
