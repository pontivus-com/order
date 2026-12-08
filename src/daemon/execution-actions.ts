import { type Approval, type ApprovalId, type CandidateReviewEvent, type ExecutionTask, type ExecutionTaskAction, type ExecutionTaskId, type ReconcileWorkItemAuthority, type Run, type RunEvent, type RunId, type Sha256, type WorkItem, type WorkItemId } from "../core/contracts.ts";
import { canonicalJson } from "../core/canonical.ts";
import { executionRecoveryBudgetIsExhausted, executionBlockerResolved, executionAggregateIsBlocked, executionResumeIsAllowed, executionTaskIsEligible, entitledExecutionContinuation, executionTaskActionIsAdmitted, isPostSignoffRole } from "../core/execution.ts";
import { linkedSubmission } from "../core/candidate-verification.ts";
import { nonExecutionResumeIsAdmitted } from "../core/stage-admission.ts";
import { routeApprovalStale, transitionWorkItem } from "../core/lifecycle.ts";
import { workItemKindForSchema } from "../core/work-item-source.ts";
import { newCandidateReviewEventId, nowIsoDateTime } from "../shell/runtime.ts";
import { loadCandidateReviewEvents, loadTaskStatesForApproval, storeCandidateReviewEvent, updateWorkItemLifecycle, withTransaction } from "../shell/sqlite.ts";
import { latchRuntimeInfrastructureFault, type CoordinatorRuntime, withWorkItemOperatorMutation } from "./runtime.ts";
import { listRunEvents, listRuns } from "./run.ts";
import { readInstructionBindingRoot } from "./instruction-binding.ts";
import { approvalContext, approvalFreshness, canonicalTasksForApproval, observeExecutionAuthorityCurrentness, signedPlanBytes } from "./approval-authority.ts";
import { getWorkItem, staleAuthorityFailure, staleAuthorityOwnerForFailure } from "./authority.ts";
import { activeExecutionRun, executionAdmissionHasCapacity, latestRunForTask, priorSemanticRepairClassifications, runHistoryForTask } from "./execution-history.ts";
import { blockOldApprovalAndReturn, markTaskState } from "./execution-settlement.ts";
import { createExecutionRun } from "./execution.ts";
import { revalidateWorkItemSource } from "./work-item-source.ts";
import { currentApprovalForWorkItem } from "./authority";
import { listExecutionTasks } from "./approval-authority";

// trackExecutionDrive is supplied by the coordinator at the resume wrapper's
// causal point; this owner only invokes the same existing guarded effect.
type TrackDrive = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  repositoryRoots: readonly string[],
  run: Run,
) => void;

// The scheduler decision lock and its wake are owned by the coordinator;
// this owner only invokes the same existing release at its causal point.
type ReleaseDecision = (runtime: CoordinatorRuntime) => void;

const activeRunForTask = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId: ExecutionTaskId,
): boolean =>
  listRuns(runtime, workItemId).some(
    (run) =>
      run.executionTaskId === executionTaskId &&
      (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT"),
  );

const prepareExecutionResume = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  approval: Approval,
  task: ExecutionTask,
  tasks: readonly ExecutionTask[],
  latestRun: Run,
) => {
  const history = runHistoryForTask(runtime, task.id);
  const events = history.flatMap((run) => listRunEvents(runtime, run.id));
  const latestEvents = events.filter((event) => event.runId === latestRun.id);
  const review = loadCandidateReviewEvents(runtime.database, approval.id);
  if (
    !executionTaskActionIsAdmitted(workItem, task, "RESUME", latestRun, false) ||
    latestRun.id !== history.at(-1)?.id ||
    !isPostSignoffRole(latestRun.role) ||
    !["FAILED", "BLOCKED", "COMPLETED", "CANCELLED"].includes(
      latestRun.status,
    ) ||
    runtime.executionDrives.has(task.id) ||
    history.some(
      (run) =>
        runtime.activeProviders.has(run.id) ||
        runtime.activeProviderDrains.has(run.id) ||
        runtime.executionGateAborts.has(run.id) ||
        run.status === "RUNNING" ||
        run.status === "WAITING_FOR_INPUT",
    ) ||
    !executionTaskIsEligible({ ...task, state: "TODO" }, tasks)
  )
    throw new TypeError(
      "execution Resume predecessor or dependencies are not settled",
    );
  const failures = latestEvents.filter(
    (event) => event.event.tag === "EXECUTION_CONTINUATION_FAILED",
  );
  if (failures.length > 1)
    throw new TypeError("ambiguous unresolved continuation failure");
  const failure = failures[0]?.event;
  const submissionId =
    review.length === 0
      ? null
      : linkedSubmission(latestRun, history, events, review);
  const priorRepairs = priorSemanticRepairClassifications(runtime, task.id);
  const exhausted = executionRecoveryBudgetIsExhausted(
    latestRun,
    history,
    latestEvents,
    priorRepairs,
  );
  if (
    exhausted ||
    !executionResumeIsAllowed({
      workItemStatus: workItem.status,
      taskState: task.state,
      approvalCurrent: true,
      blockerResolved:
        failure?.tag === "EXECUTION_CONTINUATION_FAILED"
          ? failure.classification === "PRECONDITION_FAILED" ||
            failure.classification === "ENVIRONMENT_BLOCKED"
          : executionBlockerResolved({
              taskId: task.id,
              history,
              materialFresh: true,
            }),
    })
  )
    throw new TypeError("execution Resume preconditions are not satisfied");
  await observeExecutionAuthorityCurrentness(runtime, workItem.id, approval.id);
  if (
    failure?.tag === "EXECUTION_CONTINUATION_FAILED" ||
    submissionId !== null
  ) {
    if (!executionAdmissionHasCapacity(runtime))
      throw new TypeError("execution Resume capacity unavailable");
    const entitlement =
      failure?.tag === "EXECUTION_CONTINUATION_FAILED"
        ? entitledExecutionContinuation({
            task: { ...task, state: "RUNNING" },
            latestRun,
            runHistory: history,
            runEvents: latestEvents,
            priorRepairClassifications: priorRepairs,
          })
        : {
            executionTaskId: task.id,
            role: latestRun.role,
            triggerEventId: latestRun.triggerEventId,
          };
    if (
      entitlement === null ||
      (failure?.tag === "EXECUTION_CONTINUATION_FAILED" &&
        (entitlement.role !== failure.nextRole ||
          entitlement.triggerEventId !== failure.triggerEventId)) ||
      (submissionId !== null &&
        (entitlement.role === "BUILDER" || entitlement.triggerEventId === null))
    )
      throw new TypeError("execution Resume successor entitlement unavailable");
    const binding = readInstructionBindingRoot(runtime, latestRun, approval.id);
    const methods = binding.methods.filter(
      (method) =>
        method.kind === workItemKindForSchema(workItem.schemaId) &&
        method.stage === "EXECUTION" &&
        method.role === entitlement.role &&
        method.qa === (submissionId !== null),
    );
    if (
      methods.length !== 1 ||
      methods[0]?.model === undefined ||
      methods[0]?.modelOrigin === undefined
    )
      throw new TypeError("execution Resume retained method/model unavailable");
    const context = await approvalContext(
      runtime,
      approval,
      task,
      entitlement.role,
      submissionId === null
        ? undefined
        : { submissionId, triggerEventId: entitlement.triggerEventId! },
    );
    return { entitlement, context, submissionId, history, events, review };
  }
  await approvalContext(runtime, approval, task, "BUILDER");
  return {
    entitlement: null,
    context: null,
    submissionId: null,
    history,
    events,
    review,
  };
};

const resumeExecutionWorkItemUnlocked = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  executionTaskId: ExecutionTaskId,
  expected: Readonly<{ approvalId: Approval["id"]; runId: RunId }> | undefined,
  trackDrive: TrackDrive,
  releaseDecision: ReleaseDecision,
): Promise<WorkItem> => {
  // Execution recovery never infers a task from ordering: identity must be
  // exact, current and actually blocked. Siblings remain independently owned.
  if (
    activeRunForTask(runtime, workItem.id, executionTaskId) ||
    runtime.executionDrives.has(executionTaskId)
  ) {
    throw new TypeError("selected execution task has an active Run");
  }
  const approval = currentApprovalForWorkItem(runtime, workItem.id);
  if (approval === null)
    throw new TypeError("blocked execution has no Approval");
  const tasks = await canonicalTasksForApproval(runtime, approval);
  const task = tasks.find((candidate) => candidate.id === executionTaskId);
  if (task === undefined) {
    throw new TypeError(
      "execution task does not belong to the current Approval",
    );
  }
  if (task.approvalId !== approval.id || approval.workItemId !== workItem.id) {
    throw new TypeError(
      "execution task identity is unresolved for this Approval",
    );
  }
  if (task.state !== "BLOCKED") {
    throw new TypeError("selected execution task is not blocked");
  }
  const latestRun = latestRunForTask(runtime, task.id);
  if (
    expected !== undefined &&
    (approval.id !== expected.approvalId || latestRun?.id !== expected.runId)
  ) {
    throw new TypeError("execution Resume predecessor is stale");
  }
  if (latestRun === null)
    throw new TypeError("execution Resume predecessor missing");
  if (runtime.tickActive) throw new TypeError("TICK_ALREADY_ACTIVE");
  runtime.tickActive = true;
  try {
    const prepared = await prepareExecutionResume(
      runtime,
      workItem,
      approval,
      task,
      tasks,
      latestRun,
    );
    const before = canonicalJson(
      tasks.map((value) => [value.id, value.state]).sort(),
    );
    const result = withTransaction(runtime.database, () => {
      const current = getWorkItem(runtime, workItem.id);
      const currentHistory = runHistoryForTask(runtime, task.id);
      if (
        canonicalJson(current) !== canonicalJson(workItem) ||
        canonicalJson(currentApprovalForWorkItem(runtime, current.id)) !==
          canonicalJson(approval) ||
        canonicalJson(
          loadTaskStatesForApproval(runtime.database, approval.id)
            .map((value) => [...value])
            .sort(),
        ) !== before ||
        canonicalJson(currentHistory) !== canonicalJson(prepared.history) ||
        canonicalJson(
          currentHistory.flatMap((run) => listRunEvents(runtime, run.id)),
        ) !== canonicalJson(prepared.events) ||
        canonicalJson(
          loadCandidateReviewEvents(runtime.database, approval.id),
        ) !== canonicalJson(prepared.review) ||
        runtime.executionDrives.has(task.id) ||
        currentHistory.some(
          (run) =>
            runtime.activeProviders.has(run.id) ||
            runtime.activeProviderDrains.has(run.id) ||
            runtime.executionGateAborts.has(run.id),
        )
      )
        throw new TypeError("execution Resume owner changed before commit");
      let next: Run | null = null;
      if (prepared.entitlement !== null && prepared.context !== null) {
        if (!executionAdmissionHasCapacity(runtime))
          throw new TypeError("execution Resume capacity unavailable");
        next = createExecutionRun(
          runtime,
          current,
          task,
          approval,
          prepared.entitlement.role,
          prepared.entitlement.triggerEventId,
          prepared.context.contextHash,
          prepared.submissionId !== null,
        );
        if (
          prepared.submissionId !== null &&
          prepared.review.some(
            (entry) =>
              entry.event.tag === "REVIEW_STARTED" &&
              entry.event.runId === latestRun.id &&
              entry.event.submissionId === prepared.submissionId,
          )
        ) {
          storeCandidateReviewEvent(runtime.database, {
            id: newCandidateReviewEventId(),
            approvalId: approval.id,
            sequence: prepared.review.length + 1,
            occurredAt: nowIsoDateTime(),
            actor: null,
            event: {
              tag: "REVIEW_STARTED",
              submissionId: prepared.submissionId,
              runId: next.id,
            },
          });
        }
      }
      markTaskState(runtime, task.id, next === null ? "TODO" : "RUNNING");
      if (current.status === "BLOCKED")
        updateWorkItemLifecycle(
          runtime.database,
          current.id,
          transitionWorkItem(current, { tag: "RESUME_CURRENT_OWNER" }),
        );
      return { item: getWorkItem(runtime, current.id), next };
    });
    if (result.next !== null)
      trackDrive(
        runtime,
        task.id,
        [workItem.repositoryRoot],
        result.next,
      );
    return result.item;
  } finally {
    releaseDecision(runtime);
  }
};

export const resumeWorkItemUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId: ExecutionTaskId | undefined,
  expected: Readonly<{ approvalId: Approval["id"]; runId: RunId }> | undefined,
  trackDrive: TrackDrive,
  releaseDecision: ReleaseDecision,
): Promise<WorkItem> => {
  const stored = getWorkItem(runtime, workItemId);
  const workItem =
    stored.stage === "EXECUTION"
      ? stored
      : (await revalidateWorkItemSource(runtime, workItemId)).workItem;
  if (workItem.stage !== "EXECUTION") {
    if (workItem.status !== "BLOCKED")
      throw new TypeError("WorkItem is not blocked");
    if (executionTaskId !== undefined) {
      throw new TypeError(
        "non-execution Resume cannot select an execution task",
      );
    }
    if (
      !nonExecutionResumeIsAdmitted(workItem, listRuns(runtime, workItem.id))
    ) {
      throw new TypeError("WorkItem cannot resume while a Run is active");
    }
    return withTransaction(runtime.database, () => {
      const current = getWorkItem(runtime, workItem.id);
      if (
        !nonExecutionResumeIsAdmitted(current, listRuns(runtime, current.id))
      ) {
        throw new TypeError("a Run became active before Resume commit");
      }
      const transition = transitionWorkItem(current, {
        tag: "RESUME_CURRENT_OWNER",
      });
      updateWorkItemLifecycle(runtime.database, current.id, transition);
      return getWorkItem(runtime, current.id);
    });
  }

  if (executionTaskId === undefined) {
    throw new TypeError(
      "execution Resume requires an exact execution task identity",
    );
  }
  return resumeExecutionWorkItemUnlocked(
    runtime,
    workItem,
    executionTaskId,
    expected,
    trackDrive,
    releaseDecision,
  );
};
type ExecutionTaskActionContext = Readonly<{
  runtime: CoordinatorRuntime;
  workItem: WorkItem;
  approval: Approval;
  tasks: readonly ExecutionTask[];
  task: ExecutionTask;
  latestRun: Run | null;
  latestRunEvents: readonly RunEvent[];
  history: readonly Run[];
  continuation: ReturnType<typeof entitledExecutionContinuation>;
  active: boolean;
}>;

const assertIdleApprovalEffects = (
  runtime: CoordinatorRuntime,
  approval: Approval,
): void => {
  const taskIds = new Set(
    loadTaskStatesForApproval(runtime.database, approval.id).map(([id]) => id),
  );
  if (
    [...taskIds].some((id) => runtime.executionDrives.has(id)) ||
    listRuns(runtime, approval.workItemId).some(
      (run) =>
        run.status === "RUNNING" ||
        run.status === "WAITING_FOR_INPUT" ||
        runtime.activeProviders.has(run.id) ||
        runtime.activeProviderDrains.has(run.id) ||
        runtime.executionGateAborts.has(run.id) ||
        runtime.stageTurnTasks.has(run.id),
    )
  )
    throw new TypeError("Approval still owns active or undrained effects");
};

const assertExecutionTaskActionEligibility = async (
  context: ExecutionTaskActionContext,
  action: ExecutionTaskAction,
): Promise<void> => {
  const {
    runtime,
    workItem,
    approval,
    tasks,
    task,
    latestRun,
    latestRunEvents,
    continuation,
    active,
  } = context;
  switch (action) {
    case "START":
      if (
        !executionTaskActionIsAdmitted(workItem, task, action, latestRun, active) ||
        !executionTaskIsEligible(task, tasks) ||
        runtime.executionDrives.has(task.id) ||
        runtime.tickActive ||
        !executionAdmissionHasCapacity(runtime)
      ) {
        throw new TypeError("execution START is not currently admissible");
      }
      await approvalContext(runtime, approval, task, "BUILDER");
      break;
    case "CONTINUE":
      if (
        !executionTaskActionIsAdmitted(workItem, task, action, latestRun, active) ||
        latestRun === null ||
        (continuation === null &&
          !executionRecoveryBudgetIsExhausted(
            latestRun,
            context.history,
            latestRunEvents,
            priorSemanticRepairClassifications(runtime, task.id),
          )) ||
        (!runtime.executionDrives.has(task.id) &&
          !executionAdmissionHasCapacity(runtime))
      ) {
        throw new TypeError("execution CONTINUE is not currently admissible");
      }
      break;
    case "RESUME":
      if (!executionTaskActionIsAdmitted(workItem, task, action, latestRun, active) || latestRun === null || runtime.tickActive)
        throw new TypeError("execution RESUME is not currently admissible");
      await prepareExecutionResume(
        runtime,
        workItem,
        approval,
        task,
        tasks,
        latestRun,
      );
      break;
    case "CANCEL":
      if (
        !executionTaskActionIsAdmitted(workItem, task, action, latestRun, active) ||
        !runtime.executionDrives.has(task.id)
      ) {
        throw new TypeError("execution CANCEL is not currently admissible");
      }
      await signedPlanBytes(runtime, approval);
      break;
    case "RETURN_EXHAUSTED": {
      assertIdleApprovalEffects(runtime, approval);
      if (
        !executionTaskActionIsAdmitted(workItem, task, action, latestRun, active) ||
        latestRun === null ||
        !executionAggregateIsBlocked(tasks) ||
        !executionRecoveryBudgetIsExhausted(
          latestRun,
          context.history,
          latestRunEvents,
          priorSemanticRepairClassifications(runtime, task.id),
        )
      )
        throw new TypeError(
          "execution exhausted-budget return is not currently admissible",
        );
      break;
    }
  }
};

const recheckExecutionTaskActionObservation = async (
  input: Readonly<{
    runtime: CoordinatorRuntime;
    workItemId: WorkItemId;
    workItem: WorkItem;
    approval: Approval;
    task: ExecutionTask;
    tasks: readonly ExecutionTask[];
    latestRun: Run | null;
    latestRunEvents: readonly RunEvent[];
    latestSequence: number;
    driveOwners: ReadonlyMap<ExecutionTaskId, Promise<void>>;
    qaHistory: readonly CandidateReviewEvent[];
  }>,
): Promise<ExecutionTask> => {
  const {
    runtime,
    workItemId,
    workItem,
    approval,
    task,
    tasks,
    latestRun,
    latestRunEvents,
    latestSequence,
    driveOwners,
    qaHistory,
  } = input;
  // Keep the observation read-only: freshness and task proof precede the
  // synchronous identity snapshots and final comparison.
  const freshness = await approvalFreshness(runtime, approval);
  if (!freshness.fresh)
    throw staleAuthorityFailure(
      routeApprovalStale(freshness.changedOwners),
      "action eligibility Approval material became stale during observation",
    );
  const finalTasks = await listExecutionTasks(runtime, workItemId);
  const observedWorkItem = getWorkItem(runtime, workItemId);
  const observedApproval = currentApprovalForWorkItem(runtime, workItemId);
  const observedLatestRun = latestRunForTask(runtime, task.id);
  const observedEvents =
    observedLatestRun === null
      ? []
      : listRunEvents(runtime, observedLatestRun.id);
  const finalTask = finalTasks.find((candidate) => candidate.id === task.id);
  if (
    observedWorkItem.stage !== workItem.stage ||
    observedWorkItem.status !== workItem.status ||
    observedApproval === null ||
    canonicalJson(observedApproval) !== canonicalJson(approval) ||
    canonicalJson(observedLatestRun) !== canonicalJson(latestRun) ||
    canonicalJson(finalTasks) !== canonicalJson(tasks) ||
    canonicalJson(loadCandidateReviewEvents(runtime.database, approval.id)) !==
      canonicalJson(qaHistory) ||
    runtime.executionDrives.size !== driveOwners.size ||
    [...driveOwners].some(
      ([id, drive]) => runtime.executionDrives.get(id) !== drive,
    ) ||
    (observedEvents.at(-1)?.sequence ?? 0) !== latestSequence ||
    canonicalJson(observedEvents) !== canonicalJson(latestRunEvents) ||
    finalTask === undefined ||
    canonicalJson(finalTask) !== canonicalJson(task)
  ) {
    throw new TypeError("action eligibility changed during observation");
  }
  return finalTask;
};

/** Read-only, exact action admission used by the daemon transport. */
export const observeExecutionTaskActionEligibility = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  taskId: ExecutionTaskId,
  action: ExecutionTaskAction,
  expectedApprovalId: Approval["id"],
  expectedRunId: RunId | null,
  expectedRunEventSequence: number,
): Promise<ExecutionTask> => {
  const workItem = getWorkItem(runtime, workItemId);
  if (workItem.stage !== "EXECUTION") {
    throw new TypeError("action eligibility requires an EXECUTION WorkItem");
  }
  const approval = currentApprovalForWorkItem(runtime, workItemId);
  if (approval === null || approval.id !== expectedApprovalId) {
    throw new TypeError("action eligibility Approval is stale");
  }
  const tasks = await listExecutionTasks(runtime, workItemId);
  const task = tasks.find((candidate) => candidate.id === taskId);
  if (task === undefined || task.approvalId !== approval.id) {
    throw new TypeError("action eligibility task is not current");
  }
  const latestRun = latestRunForTask(runtime, task.id);
  const latestRunEvents =
    latestRun === null ? [] : listRunEvents(runtime, latestRun.id);
  const latestSequence = latestRunEvents.at(-1)?.sequence ?? 0;
  if (
    (latestRun?.id ?? null) !== expectedRunId ||
    latestSequence !== expectedRunEventSequence
  ) {
    throw new TypeError("action eligibility Run predecessor is stale");
  }
  const driveOwners = new Map(runtime.executionDrives);
  const qaHistory = loadCandidateReviewEvents(runtime.database, approval.id);
  await revalidateWorkItemSource(runtime, workItemId);
  const freshness = await approvalFreshness(runtime, approval);
  if (!freshness.fresh)
    throw staleAuthorityFailure(
      routeApprovalStale(freshness.changedOwners),
      "action eligibility Approval material is stale",
    );

  const history = runHistoryForTask(runtime, task.id);
  const continuation =
    latestRun === null
      ? null
      : entitledExecutionContinuation({
          task,
          latestRun,
          runHistory: history,
          runEvents: latestRunEvents,
          priorRepairClassifications: priorSemanticRepairClassifications(
            runtime,
            task.id,
          ),
        });
  const active =
    latestRun !== null &&
    (latestRun.status === "RUNNING" ||
      latestRun.status === "WAITING_FOR_INPUT");
  await assertExecutionTaskActionEligibility(
    {
      runtime,
      workItem,
      approval,
      tasks,
      task,
      latestRun,
      latestRunEvents,
      history,
      continuation,
      active,
    },
    action,
  );
  return recheckExecutionTaskActionObservation({
    runtime,
    workItemId,
    workItem,
    approval,
    task,
    tasks,
    latestRun,
    latestRunEvents,
    latestSequence,
    driveOwners,
    qaHistory,
  });
};

export const reconcileExecutionAuthority = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: Extract<
    ReconcileWorkItemAuthority,
    { expectedApprovalId: Approval["id"] }
  >,
): Promise<WorkItem> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const item = getWorkItem(runtime, workItemId);
    const approval = currentApprovalForWorkItem(runtime, workItemId);
    if (
      item.stage !== "EXECUTION" ||
      approval === null ||
      approval.id !== command.expectedApprovalId ||
      "expectedReviewSequence" in command
    )
      throw new TypeError("execution reconciliation owner changed");
    assertIdleApprovalEffects(runtime, approval);
    const snapshot = () =>
      canonicalJson({
        item: getWorkItem(runtime, workItemId),
        approval: currentApprovalForWorkItem(runtime, workItemId),
        tasks: loadTaskStatesForApproval(runtime.database, approval.id),
        runs: listRuns(runtime, workItemId).map((run) => ({
          run,
          events: listRunEvents(runtime, run.id),
        })),
        review: loadCandidateReviewEvents(runtime.database, approval.id),
      });
    const before = snapshot();
    if ("reason" in command) {
      await observeExecutionTaskActionEligibility(
        runtime,
        workItemId,
        command.executionTaskId,
        "RETURN_EXHAUSTED",
        approval.id,
        command.expectedRunId,
        listRunEvents(runtime, command.expectedRunId).at(-1)?.sequence ?? 0,
      );
    } else {
      try {
        await observeExecutionAuthorityCurrentness(
          runtime,
          workItemId,
          approval.id,
        );
        throw new TypeError("execution authority is current");
      } catch (error) {
        if (staleAuthorityOwnerForFailure(error) !== command.expectedOwner)
          throw error;
      }
    }
    return withTransaction(runtime.database, () => {
      assertIdleApprovalEffects(runtime, approval);
      if (snapshot() !== before)
        throw new TypeError(
          "execution reconciliation owner changed during proof",
        );
      blockOldApprovalAndReturn(
        runtime,
        approval,
        "reason" in command ? "PLAN" : command.expectedOwner,
      );
      return getWorkItem(runtime, workItemId);
    });
  });
