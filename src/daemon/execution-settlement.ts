import {
  admittedCandidateMember,
  candidateFindingDispositions,
  candidateMembershipCanonicalJson,
  initialCandidateMembers,
  linkedSubmission,
  reconstructCandidateRounds,
  verifyCandidateRoundHashes,
} from "../core/candidate-verification.ts";
import { canonicalJson } from "../core/canonical.ts";
import {
  type Approval,
  CandidateMembersSchema,
  type CandidateReviewEvent,
  CandidateReviewEventSchema,
  type EvidenceRef,
  type ExecutionTask,
  type ExecutionTaskId,
  type OperationResultPayload,
  type Run,
  type RunEvent,
  type RunEventPayload,
  type RunId,
  type RunRole,
  type WorkItemId,
} from "../core/contracts.ts";
import {
  aggregateTaskCompletion,
  decideOperationalRecovery,
  executionAggregateIsBlocked,
  nextSignedRunSettlement,
  nextSignedTaskState,
} from "../core/execution.ts";
import { transitionWorkItem } from "../core/lifecycle";
import { newCandidateReviewEventId, nowIsoDateTime, sha256Text } from "../shell/runtime.ts";
import {
  blockExecutionTasksForApproval,
  loadCandidateReviewEvents,
  loadTaskStatesForApproval,
  reconstructExecutionTask,
  setExecutionTaskState,
  storeCandidateReviewEvent,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import { signedPlanBytes, verifyApprovalClosureBytes } from "./approval-authority.ts";
import { currentApprovalForWorkItem, getWorkItem } from "./authority";
import { assertExecutionRunIdentity, reconcileInterruptedCandidate } from "./execution-candidate";

import { executionAdmissionHasCapacity, runHistoryForTask } from "./execution-history.ts";
import {
  appendRunEvent,
  getRun,
  listRunEvents,
  listRuns,
  runAcceptsFinalization,
  stopActiveProvider,
  updateRun,
} from "./run.ts";
import { persistRunFailure, runFailurePayload } from "./run-failure.ts";
import { type CoordinatorRuntime, rethrowUnprovedInfrastructureFailure } from "./runtime.ts";

export const markTaskState = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  state: ExecutionTask["state"],
): void => {
  setExecutionTaskState(runtime.database, taskId, state);
};

// §40.2/§40.3 operation result custody. A request event owns its effect key
// until its one paired result is admitted; ownership is derived from the
// admitted RunEvent lineage only, never from a persisted claim or a terminal
// Run status.
export const interruptedOperationResultFor = (request: RunEvent): OperationResultPayload => {
  if (request.event.tag !== "OPERATION_REQUESTED")
    throw new TypeError("an INTERRUPTED result requires the exact OPERATION_REQUESTED event");
  return {
    tag: "OPERATION_RESULT",
    requestEventId: request.id,
    operationId: request.event.operationId,
    evidence: [],
    result: "INTERRUPTED",
  };
};

/** Append the single paired result for a request. A second call for the same
 * request is a no-op and returns the admitted result, so no request can ever
 * acquire two results. Call inside the owning transaction. */
export const appendOperationResultOnce = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  payload: OperationResultPayload,
): RunEvent => {
  const prior = listRunEvents(runtime, runId).find(
    (event) => event.event.tag === "OPERATION_RESULT" && event.event.requestEventId === payload.requestEventId,
  );
  if (prior !== undefined) return prior;
  return appendRunEvent(runtime, runId, payload);
};

/** Call inside a transaction. Settle every open request on a Run as
 * INTERRUPTED atomically with the caller's retirement/cancellation, including
 * across restart, and never append a second result. */
export const appendInterruptedResultsForOpenRequests = (runtime: CoordinatorRuntime, runId: RunId): number => {
  const events = listRunEvents(runtime, runId);
  const settled = new Set(
    events.flatMap((event) => (event.event.tag === "OPERATION_RESULT" ? [event.event.requestEventId] : [])),
  );
  let count = 0;
  for (const request of events) {
    if (request.event.tag !== "OPERATION_REQUESTED" || settled.has(request.id)) continue;
    appendOperationResultOnce(runtime, runId, interruptedOperationResultFor(request));
    count += 1;
  }
  return count;
};

export const settleOpenOperationRequestsInterrupted = (runtime: CoordinatorRuntime, runId: RunId): number =>
  withTransaction(runtime.database, () => appendInterruptedResultsForOpenRequests(runtime, runId));

// Called within the task mutation transaction, after the task's state is
// written. Only immutable signed PLAN bytes may cross the async boundary.
export const applyExecutionBlockDecision = (
  runtime: CoordinatorRuntime,
  approval: Approval,
  plan: Uint8Array,
): boolean => {
  const current = getWorkItem(runtime, approval.workItemId);
  if (
    current.stage !== "EXECUTION" ||
    current.status !== "ACTIVE" ||
    currentApprovalForWorkItem(runtime, current.id)?.id !== approval.id
  )
    return false;
  const tasks = loadTaskStatesForApproval(runtime.database, approval.id).map(([id]) =>
    reconstructExecutionTask(runtime.database, id, plan),
  );
  if (tasks.length === 0) throw new TypeError("execution Approval has no materialized tasks");
  if (!executionAggregateIsBlocked(tasks)) return false;
  const transition = transitionWorkItem(current, { tag: "BLOCK_CURRENT_OWNER" });
  updateWorkItemLifecycle(runtime.database, current.id, transition);
  return true;
};

export const setWorkItemExecutionBlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<boolean> => {
  const approval = currentApprovalForWorkItem(runtime, workItemId);
  if (approval === null || approval.workItemId !== workItemId) return false;
  const plan = await signedPlanBytes(runtime, approval);
  return withTransaction(runtime.database, () => applyExecutionBlockDecision(runtime, approval, plan));
};

// Called inside the same transaction that finalizes the task/Run.
export const completeExecutionAggregate = (
  runtime: CoordinatorRuntime,
  approval: Approval,
  plan: Uint8Array,
  finalizedRun: Run,
  member?: RunEvent,
): void => {
  const tasks = loadTaskStatesForApproval(runtime.database, approval.id).map(([id]) =>
    reconstructExecutionTask(runtime.database, id, plan),
  );
  const aggregate = aggregateTaskCompletion(tasks);
  if (!aggregate.complete || aggregate.outcome === null) {
    applyExecutionBlockDecision(runtime, approval, plan);
    return;
  }
  const current = getWorkItem(runtime, approval.workItemId);
  if (
    current.stage !== "EXECUTION" ||
    current.status !== "ACTIVE" ||
    currentApprovalForWorkItem(runtime, current.id)?.id !== approval.id
  )
    throw new TypeError("execution aggregate owner changed");
  const history = loadCandidateReviewEvents(runtime.database, approval.id);
  if (aggregate.outcome === "CANDIDATE_DONE") {
    const runs = listRuns(runtime, current.id);
    const events = runs.flatMap((run) => listRunEvents(runtime, run.id));
    let event: CandidateReviewEvent;
    if (history.length === 0) {
      const members = initialCandidateMembers(approval, tasks, runs, events, history);
      event = CandidateReviewEventSchema.parse({
        id: newCandidateReviewEventId(),
        approvalId: approval.id,
        sequence: 1,
        occurredAt: nowIsoDateTime(),
        actor: null,
        event: { tag: "OPENED", candidateHash: sha256Text(candidateMembershipCanonicalJson(approval.id, members)) },
      });
    } else {
      const submissionId = linkedSubmission(finalizedRun, runs, events, history);
      if (submissionId === null || member === undefined || member.event.tag !== "CANDIDATE_RECORDED")
        throw new TypeError("Acceptance return requires exact QA candidate");
      const priorRounds = reconstructCandidateRounds(approval, tasks, runs, events, history);
      const prior = Array.from(priorRounds.values()).at(-1);
      if (prior === undefined) throw new TypeError("prior Acceptance round missing");
      const replacement = admittedCandidateMember(approval, tasks, runs, events, member.id);
      const members = CandidateMembersSchema.parse(
        prior.map((value) => (value[0] === replacement[0] ? replacement : value)),
      );
      event = CandidateReviewEventSchema.parse({
        id: newCandidateReviewEventId(),
        approvalId: approval.id,
        sequence: history.length + 1,
        occurredAt: nowIsoDateTime(),
        actor: null,
        event: {
          tag: "REVIEW_COMPLETED",
          submissionId,
          candidateHash: sha256Text(candidateMembershipCanonicalJson(approval.id, members)),
          candidateEventId: member.id,
        },
      });
    }
    const next = [...history, event];
    const rounds = reconstructCandidateRounds(approval, tasks, runs, events, next);
    verifyCandidateRoundHashes(
      next,
      new Map(
        [...rounds].map(([id, members]) => [id, sha256Text(candidateMembershipCanonicalJson(approval.id, members))]),
      ),
    );
    candidateFindingDispositions(next, rounds, tasks, runs, events);
    storeCandidateReviewEvent(runtime.database, event);
  } else if (aggregate.outcome !== "ALREADY_SATISFIED" || history.length !== 0) {
    throw new TypeError("invalid execution aggregate outcome");
  }
  updateWorkItemLifecycle(
    runtime.database,
    current.id,
    transitionWorkItem(current, { tag: "EXECUTION_COMPLETED", outcome: aggregate.outcome }),
  );
};

export const blockOldApprovalAndReturn = (
  runtime: CoordinatorRuntime,
  approval: Approval,
  targetStage: "R1" | "R2" | "DESIGN" | "PLAN" | "R3",
  _reason: Extract<
    Extract<RunEventPayload, { tag: "STAGE_ENTRY_RECORDED" }>["cause"],
    { tag: "SIGNED_RETURN" }
  >["reason"],
  controllingEvent: RunEvent | null,
  _observation?: unknown,
): void => {
  const current = getWorkItem(runtime, approval.workItemId);
  const transition = transitionWorkItem(current, {
    tag: "EXECUTION_RETURN",
    owner: targetStage,
  });
  if (currentApprovalForWorkItem(runtime, current.id)?.id !== approval.id)
    throw new TypeError("upstream return Approval identity changed");
  const taskIds = new Set(loadTaskStatesForApproval(runtime.database, approval.id).map(([id]) => id));
  for (const sibling of listRuns(runtime, current.id)) {
    if (
      sibling.executionTaskId !== null &&
      taskIds.has(sibling.executionTaskId) &&
      (sibling.status === "RUNNING" || sibling.status === "WAITING_FOR_INPUT")
    ) {
      updateRun(runtime, sibling.id, {
        ...nextSignedRunSettlement(sibling, { tag: "UPSTREAM_RETURN" }),
        providerSessionId: null,
        endedAt: nowIsoDateTime(),
      });
    }
  }
  if (controllingEvent !== null && getRun(runtime, controllingEvent.runId).workItemId !== current.id)
    throw new TypeError("foreign signed return evidence");
  blockExecutionTasksForApproval(runtime.database, approval.id);
  updateWorkItemLifecycle(runtime.database, approval.workItemId, transition);
};
// Only a cold-custody or previously drained, unowned active Run can reach
// this owner. Missing evidence and failed proof have different consequences.
export const recoverInterruptedExecutionRun = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  task: ExecutionTask,
): Promise<void> => {
  const owner = getWorkItem(runtime, run.workItemId);
  const events = canonicalJson(listRunEvents(runtime, run.id));
  const history = canonicalJson(runHistoryForTask(runtime, task.id));
  const assertOwner = (): void => {
    if (
      run.executionTaskId !== task.id ||
      task.approvalId !== approval.id ||
      run.role === "STAGE" ||
      !executionAdmissionHasCapacity(runtime) ||
      runtime.executionDrives.has(task.id) ||
      runtime.activeProviders.has(run.id) ||
      runtime.activeProviderDrains.has(run.id) ||
      runtime.executionGateAborts.has(run.id) ||
      runtime.operatorMutations.has(owner.id) ||
      runtime.repositorySourceEffects.has(owner.repositoryRoot) ||
      runtime.repositorySourceAttention.has(owner.repositoryRoot) ||
      !runAcceptsFinalization(runtime, run.id, approval.id) ||
      canonicalJson(getWorkItem(runtime, owner.id)) !== canonicalJson(owner) ||
      canonicalJson(currentApprovalForWorkItem(runtime, owner.id)) !== canonicalJson(approval) ||
      canonicalJson(getRun(runtime, run.id)) !== canonicalJson(run) ||
      canonicalJson(listRunEvents(runtime, run.id)) !== events ||
      canonicalJson(runHistoryForTask(runtime, task.id)) !== history
    )
      throw new TypeError("interrupted execution owner or drain is unproved");
  };
  assertOwner();
  await verifyApprovalClosureBytes(runtime, approval);
  const plan = await signedPlanBytes(runtime, approval);
  assertOwner();
  if (await reconcileInterruptedCandidate(runtime, run, approval, assertOwner)) return;
  withTransaction(runtime.database, () => {
    assertOwner();
    // §40.2/§21: derive outstanding shared-effect custody from admitted
    // OPERATION_REQUESTED/OPERATION_RESULT lineage and retire every open
    // request as INTERRUPTED atomically with this retirement, before any
    // competing effect may be admitted by a successor.
    appendInterruptedResultsForOpenRequests(runtime, run.id);
    if (listRunEvents(runtime, run.id).some((value) => value.event.tag === "CANDIDATE_STATE_RECORDED"))
      throw new TypeError("active interrupted Run already contains a candidate publication");
    updateRun(runtime, run.id, {
      ...nextSignedRunSettlement(getRun(runtime, run.id), { tag: "INTERRUPTED" }),
      endedAt: nowIsoDateTime(),
      providerSessionId: null,
    });
    if (
      decideOperationalRecovery(runHistoryForTask(runtime, task.id), {
        executionTaskId: task.id,
        role: run.role as Exclude<RunRole, "STAGE">,
        triggerEventId: run.triggerEventId,
      }) === "BLOCK"
    ) {
      markTaskState(runtime, task.id, nextSignedTaskState(task.state, { tag: "BLOCK" }));
      applyExecutionBlockDecision(runtime, approval, plan);
    } else {
      nextSignedTaskState(task.state, { tag: "REPAIRABLE_FAILURE" });
    }
  });
};

export const settleExecutionRunFailure = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  task: ExecutionTask,
  classification: Extract<
    NonNullable<Run["terminalClassification"]>,
    "PRECONDITION_FAILED" | "ENVIRONMENT_BLOCKED"
  > | null,
  error: unknown,
  evidence: readonly EvidenceRef[] = [],
): Promise<void> => {
  assertExecutionRunIdentity(run, task, approval);
  rethrowUnprovedInfrastructureFailure(runtime, error);
  if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
  const plan = await signedPlanBytes(runtime, approval);
  const payload = runFailurePayload(classification, error, evidence);
  withTransaction(runtime.database, () => {
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
    if (task.id !== run.executionTaskId || task.approvalId !== approval.id || run.role === "STAGE")
      throw new TypeError("execution failure does not identify the admitted task");
    persistRunFailure(runtime, run.id, payload);
    if (
      classification !== null ||
      decideOperationalRecovery(runHistoryForTask(runtime, task.id), {
        executionTaskId: task.id,
        role: run.role,
        triggerEventId: run.triggerEventId,
      }) === "BLOCK"
    ) {
      markTaskState(runtime, task.id, nextSignedTaskState(task.state, { tag: "BLOCK" }));
      applyExecutionBlockDecision(runtime, approval, plan);
    } else {
      nextSignedTaskState(task.state, { tag: "REPAIRABLE_FAILURE" });
    }
  });
};
export const drainRetiredExecutionEffects = async (runtime: CoordinatorRuntime, approval: Approval): Promise<void> => {
  const ids = new Set(loadTaskStatesForApproval(runtime.database, approval.id).map(([id]) => id));
  const retired = listRuns(runtime, approval.workItemId).filter(
    (run) => run.status === "CANCELLED" && run.executionTaskId !== null && ids.has(run.executionTaskId),
  );
  for (const run of retired) runtime.executionGateAborts.get(run.id)?.abort();
  await Promise.all(retired.map((run) => stopActiveProvider(runtime, run.id)));
};
