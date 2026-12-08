import { type Approval, type ExecutionTask, type ExecutionTaskId, type Run, type WorkItem, type WorkItemId } from "../core/contracts.ts";
import { executionCapacityAvailable } from "../core/execution.ts";
import { signedPlanBytes } from "./approval-authority.ts";
import { getRunEvent } from "./run.ts";
import { loadRunningExecutionTaskLinks, loadRunningRunForExecutionTask, reconstructExecutionTask } from "../shell/sqlite.ts";
import { type CoordinatorRuntime } from "./runtime.ts";
import { getApproval, getWorkItem } from "./authority";
import { loadRunsForExecutionTask } from "../shell/sqlite";

export const activeExecutionRun = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
): Run | null => loadRunningRunForExecutionTask(runtime.database, taskId);

export const runHistoryForTask = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
): readonly Run[] => loadRunsForExecutionTask(runtime.database, taskId);

export const latestRunForTask = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
): Run | null => {
  const rows = runHistoryForTask(runtime, taskId);
  return rows.at(-1) ?? null;
};

export const priorSemanticRepairClassifications = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
): readonly string[] =>
  runHistoryForTask(runtime, taskId).flatMap((run) => {
    if (run.role !== "REMEDIATOR" || run.triggerEventId === null) return [];
    const event = getRunEvent(runtime, run.triggerEventId);
    return event.event.tag === "VALIDATION_FAILED"
      ? [event.event.classification]
      : event.event.tag === "REVIEW_FAILED"
        ? [event.event.classification]
        : [];
  });
export type RunningExecutionTask = Readonly<{
  workItem: WorkItem;
  approval: Approval;
  task: ExecutionTask;
}>;

// Plural link lookup: every persisted RUNNING task is independently owned.
// A sibling's state can never be mistaken for the task a drive is servicing.
export const runningExecutionTaskLinks = async (
  runtime: CoordinatorRuntime,
): Promise<readonly RunningExecutionTask[]> => {
  const links: RunningExecutionTask[] = [];
  for (const [taskId, approvalId, workItemId] of loadRunningExecutionTaskLinks(runtime.database)) {
    const approval = getApproval(runtime, approvalId);
    const planBytes = await signedPlanBytes(runtime, approval);
    links.push({
      workItem: getWorkItem(runtime, workItemId),
      approval,
      task: reconstructExecutionTask(runtime.database, taskId, planBytes),
    });
  }
  return links;
};

export const runningTaskById = async (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
): Promise<RunningExecutionTask | null> => {
  const row = loadRunningExecutionTaskLinks(runtime.database)
    .find(([candidateId]) => candidateId === taskId);
  if (row === undefined) return null;
  const [, approvalId, workItemId] = row;
  const approval = getApproval(runtime, approvalId);
  const planBytes = await signedPlanBytes(runtime, approval);
  return {
    workItem: getWorkItem(runtime, workItemId),
    approval,
    task: reconstructExecutionTask(runtime.database, taskId, planBytes),
  };
};

export const runningTaskIds = (
  runtime: CoordinatorRuntime,
): readonly ExecutionTaskId[] =>
  loadRunningExecutionTaskLinks(runtime.database).map(([taskId]) => taskId);

export const executionAdmissionHasCapacity = (
  runtime: CoordinatorRuntime,
): boolean =>
  !runtime.schedulerStopped && executionCapacityAvailable([], [...runtime.executionDrives.keys()]);
