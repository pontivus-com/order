import {
  type ApprovalId,
  type ExecutionTaskId,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  RunEventSchema,
  type RunId,
  RunSchema,
  type WorkItemId,
  type WorkStage,
} from "../core/contracts.ts";
import { stageSaveSettlementRequestId } from "../core/stage-admission.ts";
import { stopOpenCodeServer } from "../shell/opencode.ts";
import { newRunEventId, nowIsoDateTime } from "../shell/runtime.ts";
import {
  loadCurrentApprovalForWorkItem,
  loadRun,
  loadRunEvent,
  loadRunEvents,
  loadRunningExecutionTaskLinks,
  loadRunsForExecutionTask,
  loadRunsForWorkItem,
  loadWorkItem,
  nextRunAttempt,
  nextRunEventSequence,
  storeRun,
  storeRunEvent,
  updateStoredRun,
} from "../shell/sqlite.ts";
import {
  type CoordinatorRuntime,
  latchRuntimeInfrastructureFault,
  pendingStageSave,
  requireRuntimeInfrastructureSound,
} from "./runtime.ts";

export const activeRunStatuses = new Set(["RUNNING", "WAITING_FOR_INPUT"]);

export const getRun = (runtime: CoordinatorRuntime, runId: RunId): Run => loadRun(runtime.database, runId);

// One post-signoff owner predicate for effect and settlement admission.
// The Approval is the admitted identity, not a replacement selected after await.

export const runAcceptsFinalization = (runtime: CoordinatorRuntime, runId: RunId, approvalId: ApprovalId): boolean => {
  if (runtime.infrastructureFault !== null) return false;
  const run = getRun(runtime, runId);
  if (run.status !== "RUNNING" || run.executionTaskId === null || run.role === "STAGE") return false;
  const workItem = loadWorkItem(runtime.database, run.workItemId);
  if (workItem.stage !== "EXECUTION" || workItem.status !== "ACTIVE") return false;
  const approval = loadCurrentApprovalForWorkItem(runtime.database, run.workItemId);
  if (approval?.id !== approvalId || approval.baselineCommit !== run.baselineCommit) return false;
  return (
    loadRunningExecutionTaskLinks(runtime.database).some(
      ([taskId, ownerApprovalId, workItemId]) =>
        taskId === run.executionTaskId && ownerApprovalId === approvalId && workItemId === run.workItemId,
    ) && loadRunsForExecutionTask(runtime.database, run.executionTaskId).at(-1)?.id === run.id
  );
};

export const listRuns = (runtime: CoordinatorRuntime, workItemId: WorkItemId): readonly Run[] =>
  loadRunsForWorkItem(runtime.database, workItemId);

export const listRunEvents = (runtime: CoordinatorRuntime, runId: RunId, afterSequence = 0): readonly RunEvent[] =>
  loadRunEvents(runtime.database, runId, afterSequence);

export const getRunEvent = (runtime: CoordinatorRuntime, eventId: RunEventId): RunEvent =>
  loadRunEvent(runtime.database, eventId);

export const appendRunEvent = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  event: RunEventPayload,
  eventId: RunEventId = newRunEventId(),
): RunEvent => {
  requireRuntimeInfrastructureSound(runtime);
  const pending = pendingStageSave(runtime, getRun(runtime, runId).workItemId);
  const settles = stageSaveSettlementRequestId(event);
  if (pending !== null && (settles !== pending.id || runId !== pending.runId))
    throw new TypeError("unresolved stage Save forbids Run event append");
  if (settles !== null && pending?.id !== settles)
    throw new TypeError("stage Save settlement requires exact unresolved request");
  const value = RunEventSchema.parse({
    id: eventId,
    runId,
    sequence: nextRunEventSequence(runtime.database, runId),
    occurredAt: nowIsoDateTime(),
    event,
  });
  storeRunEvent(runtime.database, value);
  return value;
};

export const updateRun = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  update: Readonly<{
    status?: Run["status"];
    providerSessionId?: string | null;
    terminalClassification?: Run["terminalClassification"];
    endedAt?: Run["endedAt"];
    contextHash?: Run["contextHash"];
  }>,
): Run => {
  requireRuntimeInfrastructureSound(runtime);
  const current = getRun(runtime, runId);
  if (pendingStageSave(runtime, current.workItemId) !== null)
    throw new TypeError("unresolved stage Save forbids Run mutation");
  const next = RunSchema.parse({ ...current, ...update });
  updateStoredRun(runtime.database, next);
  return next;
};

export const insertRun = (runtime: CoordinatorRuntime, value: Run): Run => {
  requireRuntimeInfrastructureSound(runtime);
  const run = RunSchema.parse(value);
  if (pendingStageSave(runtime, run.workItemId) !== null)
    throw new TypeError("unresolved stage Save forbids Run admission");
  storeRun(runtime.database, run);
  return run;
};

export const nextAttempt = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  stage: WorkStage,
  executionTaskId: ExecutionTaskId | null,
): number => nextRunAttempt(runtime.database, workItemId, stage, executionTaskId);

export const stopActiveProvider = async (runtime: CoordinatorRuntime, runId: RunId): Promise<void> => {
  const draining = runtime.activeProviderDrains.get(runId);
  if (draining !== undefined) return draining;
  const active = runtime.activeProviders.get(runId);
  if (active === undefined) return;
  active.cancellation.abort(new TypeError("provider owner retired"));
  const drain = (async () => {
    await stopOpenCodeServer(active.server);
    if (runtime.activeProviders.get(runId) !== active) throw new TypeError("provider drain ownership changed");
    runtime.activeProviders.delete(runId);
  })();
  runtime.activeProviderDrains.set(runId, drain);
  try {
    await drain;
  } catch (error) {
    throw latchRuntimeInfrastructureFault(runtime, error);
  } finally {
    // Failed drain retains the active provider and its ownership.
    runtime.activeProviderDrains.delete(runId);
  }
};
