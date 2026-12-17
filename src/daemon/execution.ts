import { resolveTaskInstructionMethods } from "../core/agent-instructions.ts";
import { candidateSubmissionEvents, linkedSubmission } from "../core/candidate-verification.ts";
import { canonicalJson } from "../core/canonical.ts";
import {
  type Approval,
  type CandidateReviewEvent,
  type ExecutionTask,
  type ExecutionTaskId,
  ProviderSubmissionSchema,
  type Run,
  type RunEventId,
  type RunRole,
  RunSchema,
  type Sha256,
  type WorkItem,
  type WorkItemId,
} from "../core/contracts.ts";
import { executionTaskActionIsAdmitted } from "../core/execution";
import {
  entitledExecutionContinuation,
  executionBlockerResolved,
  executionRecoveryBudgetIsExhausted,
  executionTaskIsEligible,
  isPostSignoffRole,
} from "../core/execution.ts";
import { transitionWorkItem } from "../core/lifecycle.ts";
import { workItemKindForSchema } from "../core/work-item-source.ts";
import { readAgentInstructionsState } from "../shell/agent-instructions-config.ts";
import { newCandidateReviewEventId, newRunId, nowIsoDateTime, sha256Text } from "../shell/runtime.ts";
import {
  loadApprovals,
  loadCandidateReviewEvents,
  loadExecutionTaskOwners,
  loadTaskStatesForApproval,
  reconstructExecutionTask,
  storeCandidateReviewEvent,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import {
  approvalClosure,
  approvalContext,
  canonicalTasksForApproval,
  currentMaterialFresh,
  signedPlanBytes,
  signedTaskSpecificationFailure,
  verifyApprovalClosureBytes,
  verifyInitialSignedTaskSpecification,
} from "./approval-authority.ts";
import type { ResolvedContext } from "./authority";
import { currentApprovalForWorkItem, getWorkItem, staleAuthorityOwnerForFailure } from "./authority.ts";
import {
  candidateReviewObservationBlocksAdmission,
  observeCurrentCandidateReview,
  prepareQueuedCandidateReviewContext,
  queuedCandidateReviewMember,
  requireCurrentAcceptanceIdentity,
} from "./candidate-proof.ts";
/** Bind immutable methods atomically with an execution Run's admission. */
import {
  activeExecutionRun,
  executionAdmissionHasCapacity,
  priorSemanticRepairClassifications,
  runHistoryForTask,
} from "./execution-history.ts";
import { drainRetiredExecutionEffects, settleExecutionRunFailure } from "./execution-settlement";
import { applyExecutionBlockDecision, blockOldApprovalAndReturn, markTaskState } from "./execution-settlement.ts";
import { executeMutatingRun, executeReviewerRun, reviewFailureReaction } from "./execution-turn.ts";
import {
  toProjectMethod,
  findTaskInstructionBindingRoot,
  readInstructionBindingRoot,
  recordInstructionBinding,
  recordInstructionBindingReference,
} from "./instruction-binding.ts";
import {
  appendRunEvent,
  insertRun,
  listRunEvents,
  listRuns,
  nextAttempt,
  runAcceptsFinalization,
  stopActiveProvider,
} from "./run.ts";
import { historicalAnchor, readEvidenceRef } from "./run-evidence.ts";
import { readinessFailure, requireAvailableProjectModel } from "./settings-readiness.ts";
import {
  type CoordinatorRuntime,
  rethrowUnprovedInfrastructureFailure,
  withWorkItemOperatorMutation,
} from "./runtime.ts";
import { validationFailure } from "./validation.ts";

/** Observe availability before admitting a Run. Publish the exact checked
 * binding under the caller's existing task/Approval transaction. */
export const prepareExecutionBinding = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  task: ExecutionTask,
  approval: Approval,
  role: Exclude<RunRole, "STAGE">,
  qa: boolean,
  admission: "START" | "RESUME" | "SUBMIT" | "REFILL" | "AUTOMATIC" = "AUTOMATIC",
): Promise<(run: Run) => void> => {
  const history = runHistoryForTask(runtime, task.id);
  const root = findTaskInstructionBindingRoot(runtime, history);
  const kind = workItemKindForSchema(workItem.schemaId);
  const key = { kind, stage: "EXECUTION" as const, role, qa };
  const requireOwner = (run: Run) => {
    if (
      runtime.schedulerStopped ||
      run.workItemId !== workItem.id ||
      run.executionTaskId !== task.id ||
      run.baselineCommit !== approval.baselineCommit ||
      run.role !== role ||
      canonicalJson(runHistoryForTask(runtime, task.id).filter((value) => value.id !== run.id)) !==
        canonicalJson(history)
    )
      throw new TypeError("execution binding owner changed during admission");
  };
  if (root !== null) {
    const retained = readInstructionBindingRoot(runtime, root.root, approval.id);
    const method = retained.methods.find(
      (candidate) =>
        candidate.kind === kind && candidate.stage === "EXECUTION" && candidate.role === role && candidate.qa === qa,
    );
    if (!method) throw new TypeError("retained root has no admitted Project-qualified role method");
    await requireAvailableProjectModel(runtime, method.model);
    return (run) => {
      requireOwner(run);
      recordInstructionBindingReference(runtime, run, {
        workItemId: workItem.id,
        approvalId: approval.id,
        executionTaskId: task.id,
        rootRunId: root.root.id,
        binding: root.ref,
        ...key,
      });
    };
  }
  const last = history.at(-1);
  if (last !== undefined) {
    if (admission === "AUTOMATIC" || (admission === "SUBMIT" && (!qa || role !== "REVIEWER")))
      throw new TypeError("historical execution requires independent admission");
    const events = history.flatMap((value) => listRunEvents(runtime, value.id));
    const latest = events.filter((value) => value.runId === last.id);
    if (executionRecoveryBudgetIsExhausted(last, history, latest, priorSemanticRepairClassifications(runtime, task.id)))
      throw new TypeError("historical execution recovery budget exhausted");
    // Ordinary Resume returns a resolved terminal block to TODO. QA and
    // continuation failures require their own explicit successor entitlement.
    if (
      admission === "REFILL" &&
      (task.state !== "TODO" ||
        role !== "BUILDER" ||
        qa ||
        !executionBlockerResolved({ taskId: task.id, history, materialFresh: true }) ||
        latest.some((entry) => entry.event.tag === "EXECUTION_CONTINUATION_FAILED") ||
        linkedSubmission(last, history, events, loadCandidateReviewEvents(runtime.database, approval.id)) !== null)
    )
      throw new TypeError("historical predecessor does not admit ordinary refill");
  }
  const instructions = readAgentInstructionsState(runtime.stateRoot);
  const concernIds = task.concernIds ?? [];
  const methods = resolveTaskInstructionMethods({
    config: instructions.configuration,
    kind,
    projectId: workItem.projectId,
    repositoryRoot: workItem.repositoryRoot,
    concernIds,
    sha256Text,
  }).map((method) => toProjectMethod(method, workItem, concernIds));
  const selected = methods.find((method) => method.role === role && method.qa === qa);
  if (!selected) throw readinessFailure("PROJECT_MODEL_REQUIRED", "Select an execution model for this Project");
  await requireAvailableProjectModel(runtime, selected.model);
  return (run) => {
    requireOwner(run);
    if (last !== undefined && findTaskInstructionBindingRoot(runtime, history) !== null)
      throw new TypeError("task binding changed during admission");
    if (readAgentInstructionsState(runtime.stateRoot).sha256 !== instructions.sha256)
      throw new TypeError("Project instructions changed during task admission");
    recordInstructionBinding(runtime, run, {
      workItemId: workItem.id,
      approvalId: approval.id,
      executionTaskId: task.id,
      baselineCommit: approval.baselineCommit,
      configurationSha256: instructions.sha256,
      projectId: workItem.projectId,
      repositoryRoot: workItem.repositoryRoot,
      origin: "NEW_TASK",
      methods,
    });
  };
};

export const createExecutionRun = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  task: ExecutionTask,
  approval: Approval,
  role: Exclude<RunRole, "STAGE">,
  triggerEventId: RunEventId | null,
  contextHash: Sha256,
  bind: (run: Run) => void,
): Run => {
  if (workItem.id !== approval.workItemId || task.approvalId !== approval.id) {
    throw new TypeError("execution Run admission lacks exact current identity");
  }
  const run = insertRun(
    runtime,
    RunSchema.parse({
      id: newRunId(),
      workItemId: workItem.id,
      executionTaskId: task.id,
      stage: "EXECUTION",
      mode: "UNATTENDED",
      role,
      triggerEventId,
      status: "RUNNING",
      attempt: nextAttempt(runtime, workItem.id, "EXECUTION", task.id),
      baselineCommit: approval.baselineCommit,
      contextHash,
      providerSessionId: null,
      terminalClassification: null,
      startedAt: nowIsoDateTime(),
      endedAt: null,
    }),
  );
  bind(run);
  return run;
};

export const continuationForRunningTask = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  task: ExecutionTask,
  approval: Approval,
): Promise<Run | null> => {
  if (workItem.id !== approval.workItemId || task.approvalId !== approval.id) {
    throw new TypeError("execution continuation lacks exact current identity");
  }
  // A registered drive is the §23 admission exclusion: no second continuation
  // may be dispatched for a task that already owns an in-flight effect.
  if (runtime.schedulerStopped || runtime.executionDrives.has(task.id) || activeExecutionRun(runtime, task.id) !== null)
    return null;
  const history = runHistoryForTask(runtime, task.id);
  const last = history.at(-1);
  if (last === undefined) {
    throw new TypeError("RUNNING ExecutionTask has no Run history");
  }
  if (historicalAnchor(runtime, last) !== null)
    throw new TypeError("historical execution requires an independently authorized new Run");
  if (!isPostSignoffRole(last.role)) {
    throw new TypeError("ExecutionTask Run history contains STAGE role");
  }
  const latestEvents = listRunEvents(runtime, last.id);
  if (latestEvents.some((event) => event.event.tag === "EXECUTION_CONTINUATION_FAILED")) {
    throw new TypeError("execution continuation failure requires explicit Resume");
  }
  const priorRepairs = priorSemanticRepairClassifications(runtime, task.id);
  const qaHistory = loadCandidateReviewEvents(runtime.database, approval.id);
  const submissionId =
    qaHistory.length === 0
      ? null
      : linkedSubmission(
          last,
          history,
          history.flatMap((value) => listRunEvents(runtime, value.id)),
          qaHistory,
        );
  const continuationOwnerIsCurrent = (): boolean => {
    const current = getWorkItem(runtime, workItem.id);
    return (
      !runtime.schedulerStopped &&
      !runtime.executionDrives.has(task.id) &&
      current.stage === "EXECUTION" &&
      current.status === "ACTIVE" &&
      canonicalJson(currentApprovalForWorkItem(runtime, current.id)) === canonicalJson(approval) &&
      loadTaskStatesForApproval(runtime.database, approval.id).some(
        ([id, state]) => id === task.id && state === "RUNNING",
      ) &&
      activeExecutionRun(runtime, task.id) === null &&
      canonicalJson(runHistoryForTask(runtime, task.id)) === canonicalJson(history) &&
      canonicalJson(listRunEvents(runtime, last.id)) === canonicalJson(latestEvents) &&
      canonicalJson(priorSemanticRepairClassifications(runtime, task.id)) === canonicalJson(priorRepairs) &&
      canonicalJson(loadCandidateReviewEvents(runtime.database, approval.id)) === canonicalJson(qaHistory)
    );
  };
  const createContinuation = async (
    role: Exclude<RunRole, "STAGE">,
    triggerEventId: RunEventId | null,
    operationalReplacement = false,
  ): Promise<Run | null> => {
    if (submissionId !== null && triggerEventId === null) throw new TypeError("QA continuation lacks exact trigger");
    let context: ResolvedContext;
    let bind: (run: Run) => void;
    try {
      bind = await prepareExecutionBinding(runtime, workItem, task, approval, role, submissionId !== null);
      context = await approvalContext(
        runtime,
        approval,
        task,
        role,
        submissionId === null ? undefined : { submissionId, triggerEventId: triggerEventId! },
      );
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      const returnTo = staleAuthorityOwnerForFailure(error);
      const plan = returnTo === null ? await signedPlanBytes(runtime, approval) : null;
      const returned = withTransaction(runtime.database, () => {
        if (!continuationOwnerIsCurrent()) return null;
        if (
          listRunEvents(runtime, last.id).some(
            (event) =>
              event.event.tag === "EXECUTION_CONTINUATION_FAILED" &&
              event.event.nextRole === role &&
              event.event.triggerEventId === triggerEventId,
          )
        ) {
          throw new TypeError("execution continuation failure already settled");
        }
        const failureEvent = appendRunEvent(runtime, last.id, {
          tag: "EXECUTION_CONTINUATION_FAILED",
          nextRole: role,
          triggerEventId,
          classification: returnTo === null ? "PRECONDITION_FAILED" : "APPROVAL_STALE",
          returnTo,
          summary:
            error instanceof Error && error.message.trim().length > 0
              ? error.message
              : "execution successor preparation failed",
          evidence: [],
        });
        if (returnTo !== null) {
          blockOldApprovalAndReturn(runtime, approval, returnTo, "APPROVAL_STALE", failureEvent);
          return true;
        }
        if (plan === null) throw new TypeError("missing signed PLAN for continuation block");
        markTaskState(runtime, task.id, "BLOCKED");
        applyExecutionBlockDecision(runtime, approval, plan);
        return false;
      });
      if (returned) await drainRetiredExecutionEffects(runtime, approval);
      return null;
    }
    const replacesDirect =
      operationalReplacement &&
      submissionId !== null &&
      qaHistory.some(
        (value) =>
          value.event.tag === "REVIEW_STARTED" &&
          value.event.runId === last.id &&
          value.event.submissionId === submissionId,
      );
    return withTransaction(runtime.database, () => {
      const current = getWorkItem(runtime, workItem.id);
      if (!continuationOwnerIsCurrent()) {
        throw new TypeError("execution continuation identity changed");
      }
      const currentReview = qaHistory;
      const next = createExecutionRun(
        runtime,
        current,
        task,
        approval,
        role,
        triggerEventId,
        context.contextHash,
        bind,
      );
      if (replacesDirect && submissionId !== null) {
        storeCandidateReviewEvent(runtime.database, {
          id: newCandidateReviewEventId(),
          approvalId: approval.id,
          sequence: currentReview.length + 1,
          occurredAt: nowIsoDateTime(),
          actor: null,
          event: { tag: "REVIEW_STARTED", submissionId, runId: next.id },
        });
      }
      return next;
    });
  };

  const continuation = entitledExecutionContinuation({
    task,
    latestRun: last,
    runHistory: history,
    runEvents: latestEvents,
    priorRepairClassifications: priorRepairs,
  });
  if (continuation !== null) {
    const operationalReplacement =
      last.terminalClassification === "PROVIDER_FAILURE" || last.terminalClassification === "COORDINATOR_INTERRUPTED";
    return createContinuation(continuation.role, continuation.triggerEventId, operationalReplacement);
  }

  if (executionRecoveryBudgetIsExhausted(last, history, latestEvents, priorRepairs)) {
    const plan = await signedPlanBytes(runtime, approval);
    withTransaction(runtime.database, () => {
      if (!continuationOwnerIsCurrent()) return;
      markTaskState(runtime, task.id, "BLOCKED");
      applyExecutionBlockDecision(runtime, approval, plan);
    });
    return null;
  }

  if (task.state === "RUNNING") {
    throw new TypeError("RUNNING ExecutionTask has no deterministic continuation");
  }
  return null;
};

export const startExactExecutionTask = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId: ExecutionTaskId,
): Promise<
  Readonly<{
    workItem: WorkItem;
    approval: Approval;
    task: ExecutionTask;
    run: Run;
  }>
> => {
  const workItem = getWorkItem(runtime, workItemId);
  if (workItem.stage !== "EXECUTION" || workItem.status !== "ACTIVE") {
    throw new TypeError("manual execution start requires EXECUTION / ACTIVE WorkItem");
  }

  const approval = currentApprovalForWorkItem(runtime, workItem.id);
  if (approval === null) {
    throw new TypeError("manual execution start requires current Approval");
  }
  const tasks = await canonicalTasksForApproval(runtime, approval);
  const task = tasks.find((candidate) => candidate.id === executionTaskId);
  if (task === undefined) {
    throw new TypeError("execution task does not belong to current Approval");
  }

  if (!executionTaskIsEligible(task, tasks)) {
    throw new TypeError("execution task is not currently eligible");
  }
  if (!executionTaskActionIsAdmitted(workItem, task, "START", null, activeExecutionRun(runtime, task.id) !== null)) {
    throw new TypeError("execution task already has an active Run");
  }
  if (!(await currentMaterialFresh(runtime, approval))) {
    throw new TypeError("current Approval material is stale");
  }

  await verifyInitialSignedTaskSpecification(runtime, approval, task);
  const context = await approvalContext(runtime, approval, task, "BUILDER");
  const bind = await prepareExecutionBinding(runtime, workItem, task, approval, "BUILDER", false, "START");
  const run = withTransaction(runtime.database, () => {
    const currentWorkItem = getWorkItem(runtime, workItem.id);
    if (currentWorkItem.stage !== "EXECUTION" || currentWorkItem.status !== "ACTIVE") {
      throw new TypeError("WorkItem changed before manual execution start");
    }
    const currentApproval = currentApprovalForWorkItem(runtime, workItem.id);
    if (currentApproval?.id !== approval.id) {
      throw new TypeError("Approval changed before manual execution start");
    }
    const currentTaskState = loadTaskStatesForApproval(runtime.database, approval.id).find(
      ([id]) => id === task.id,
    )?.[1];
    if (
      currentTaskState !== task.state ||
      !executionTaskActionIsAdmitted(
        currentWorkItem,
        task,
        "START",
        null,
        activeExecutionRun(runtime, task.id) !== null,
      )
    ) {
      throw new TypeError("execution task changed before manual execution start");
    }
    if (
      !executionAdmissionHasCapacity(runtime) ||
      runtime.executionDrives.has(task.id) ||
      activeExecutionRun(runtime, task.id) !== null
    ) {
      throw new TypeError("execution task lost admission capacity");
    }
    markTaskState(runtime, task.id, "RUNNING");
    return createExecutionRun(
      runtime,
      currentWorkItem,
      { ...task, state: "RUNNING" },
      approval,
      "BUILDER",
      null,
      context.contextHash,
      bind,
    );
  });

  return {
    workItem,
    approval,
    task: { ...task, state: "RUNNING" },
    run,
  };
};

export const executePostSignoffRun = async (
  runtime: CoordinatorRuntime,
  run: Run,
  task: ExecutionTask,
  approval: Approval,
): Promise<void> => {
  try {
    if (run.role === "REVIEWER") {
      await executeReviewerRun(runtime, run, task, approval);
    } else {
      await executeMutatingRun(runtime, run, task, approval);
    }
  } catch (error) {
    await stopActiveProvider(runtime, run.id);
    rethrowUnprovedInfrastructureFailure(runtime, error);
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
    if (runtime.executionGateAborts.has(run.id)) throw error;
    const stale = staleAuthorityOwnerForFailure(error);
    if (stale !== null) {
      await reviewFailureReaction(
        runtime,
        run,
        approval,
        task,
        validationFailure("V1", "APPROVAL_STALE", error instanceof Error ? error.message : String(error)),
      );
      return;
    }
    // An exception outside the admitted provider action is a local
    // prerequisite, not a fabricated provider loss or mechanical verdict.
    // Do not reinterpret an actual database failure as a task prerequisite.
    if (
      error instanceof Error &&
      (error.name === "SQLiteError" ||
        ("code" in error && typeof error.code === "string" && error.code.startsWith("SQLITE_")))
    )
      throw error;
    await verifyApprovalClosureBytes(runtime, approval);
    const prior = listRunEvents(runtime, run.id);
    const productive = prior.some((value) => {
      if (value.event.tag === "GATE_PASSED" || value.event.tag === "GATE_FAILED") return true;
      if (value.event.tag !== "PROVIDER_DIAGNOSTICS_RECORDED") return false;
      return value.event.evidence.some((ref) => {
        if (!/^provider\/[^/]+\/(submitted|submission-unconfirmed)\.json$/.test(ref.relativePath)) return false;
        const submission = ProviderSubmissionSchema.parse(
          JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(readEvidenceRef(runtime, run.id, ref))),
        );
        if (submission.runId !== run.id) throw new TypeError("provider submission belongs to another Run");
        return true;
      });
    });
    if (productive) {
      await reviewFailureReaction(
        runtime,
        run,
        approval,
        task,
        validationFailure("V1", "PRECONDITION_FAILED", error instanceof Error ? error.message : String(error)),
      );
    } else {
      await settleExecutionRunFailure(runtime, run, approval, task, "PRECONDITION_FAILED", error);
    }
  }
};

// Pure refill ordering: WorkItems that already own an admitted task are
// visited after WorkItems with none, preserving signed approval order inside
// each group. The caller still enforces one task per WorkItem per traversal.
export const refillApprovalOrder = (
  approvals: readonly Approval[],
  admittedWorkItems: ReadonlySet<WorkItemId>,
): readonly Approval[] => [
  ...approvals.filter((approval) => !admittedWorkItems.has(approval.workItemId)),
  ...approvals.filter((approval) => admittedWorkItems.has(approval.workItemId)),
];

// Called only under the scheduler's exact WorkItem mutation guard. A
// specification return requires positive immutable proof and an unchanged
// owner, not a preparation exception or an unavailable evidence object.
const returnInvalidInitialSpecification = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  approval: Approval,
  task: ExecutionTask,
  submission: CandidateReviewEvent | null,
): Promise<boolean> => {
  const snapshot = () =>
    canonicalJson({
      workItem: getWorkItem(runtime, workItem.id),
      approval: currentApprovalForWorkItem(runtime, workItem.id),
      rows: loadTaskStatesForApproval(runtime.database, approval.id),
      closure: approvalClosure(runtime, approval),
      history: loadCandidateReviewEvents(runtime.database, approval.id),
      runs: listRuns(runtime, workItem.id),
    });
  const before = snapshot();
  if (
    canonicalJson(getWorkItem(runtime, workItem.id)) !== canonicalJson(workItem) ||
    canonicalJson(currentApprovalForWorkItem(runtime, workItem.id)) !== canonicalJson(approval) ||
    runtime.schedulerStopped ||
    runtime.executionDrives.has(task.id) ||
    activeExecutionRun(runtime, task.id) !== null
  )
    return false;
  const tasks = await canonicalTasksForApproval(runtime, approval);
  if (!tasks.some((value) => canonicalJson(value) === canonicalJson(task))) return false;
  if (submission === null) {
    if (workItem.stage !== "EXECUTION" || !executionTaskIsEligible(task, tasks)) return false;
  } else {
    const identity = requireCurrentAcceptanceIdentity(runtime, workItem.id, approval.id, submission.sequence);
    if (
      identity.history.at(-1)?.id !== submission.id ||
      submission.event.tag !== "SUBMIT" ||
      task.state !== "CANDIDATE_DONE" ||
      !candidateSubmissionEvents(approval.id, identity.history, submission.id).some(
        (value) => value.event.tag === "REPORT" && value.event.taskId === task.id,
      )
    )
      return false;
  }
  if (!(await currentMaterialFresh(runtime, approval))) return false;
  let invalidSpecification: string;
  try {
    await verifyInitialSignedTaskSpecification(runtime, approval, task);
    return false;
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    if (!signedTaskSpecificationFailure(error)) throw error;
    invalidSpecification = error instanceof Error ? error.message : String(error);
    console.error("Order proved invalid initial signed specification", task.id, error);
  }
  if (!(await currentMaterialFresh(runtime, approval))) return false;
  const returned = withTransaction(runtime.database, () => {
    if (
      runtime.schedulerStopped ||
      snapshot() !== before ||
      runtime.executionDrives.has(task.id) ||
      activeExecutionRun(runtime, task.id) !== null
    )
      return false;
    blockOldApprovalAndReturn(runtime, approval, "PLAN", "SPEC_INVALID", null, {
      approvalId: approval.id,
      task,
      signedSpecificationFailure: invalidSpecification,
    });
    return true;
  });
  if (returned) await drainRetiredExecutionEffects(runtime, approval);
  return returned;
};

export const startEligibleTask = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
  alreadyAdmittedWorkItems: ReadonlySet<WorkItemId> = new Set<WorkItemId>(),
  refusedTaskIds: Set<ExecutionTaskId> = new Set<ExecutionTaskId>(),
): Promise<Readonly<{
  workItem: WorkItem;
  approval: Approval;
  task: ExecutionTask;
  run: Run;
}> | null> => {
  const approvals = loadApprovals(runtime.database);

  // D01.1 fair refill: a WorkItem that already owns an admitted task (a
  // RUNNING task or a transient drive whose effects have not settled) goes
  // after one with no admitted task. Preserve signed approval order inside
  // each group; the separate first-traversal set below still admits at most
  // one task per WorkItem per pass.
  const owners = new Map(loadExecutionTaskOwners(runtime.database));
  const admittedWorkItems = new Set<WorkItemId>();
  for (const approval of approvals) {
    if (loadTaskStatesForApproval(runtime.database, approval.id).some(([, state]) => state === "RUNNING")) {
      admittedWorkItems.add(approval.workItemId);
    }
  }
  for (const taskId of runtime.executionDrives.keys()) {
    const workItemId = owners.get(taskId);
    if (workItemId !== undefined) admittedWorkItems.add(workItemId);
  }
  for (const approval of refillApprovalOrder(approvals, admittedWorkItems)) {
    const workItem = getWorkItem(runtime, approval.workItemId);
    if (
      !repositoryRoots.includes(workItem.repositoryRoot) ||
      runtime.repositorySourceEffects.has(workItem.repositoryRoot) ||
      runtime.repositorySourceAttention.has(workItem.repositoryRoot) ||
      runtime.operatorMutations.has(workItem.id)
    )
      continue;
    // One task per WorkItem per refill pass: a fresh pass prefers WorkItems
    // that have not yet been admitted.
    if (alreadyAdmittedWorkItems.has(workItem.id)) continue;
    if (workItem.status !== "ACTIVE" || currentApprovalForWorkItem(runtime, workItem.id)?.id !== approval.id) continue;
    if (workItem.stage === "AWAITING_ACCEPTANCE") {
      const history = loadCandidateReviewEvents(runtime.database, approval.id);
      const queuedEntry =
        history.findLast((value) => value.event.tag === "QA_REVIEW_REQUESTED" || value.event.tag === "SUBMIT") ?? null;
      if (
        queuedEntry === null ||
        history.some((value) => value.event.tag === "REVIEW_COMPLETED" && value.event.submissionId === queuedEntry.id)
      )
        continue;
      const queuedId = queuedEntry.id;
      const started = await withWorkItemOperatorMutation(runtime, workItem.id, async () => {
        // Resolve the queued owner independently of candidate proof. A missing
        // patch or stale authority is not evidence of a signed specification defect.
        try {
          const identity = requireCurrentAcceptanceIdentity(runtime, workItem.id, approval.id, history.length);
          const report =
            queuedEntry.event.tag === "SUBMIT"
              ? candidateSubmissionEvents(approval.id, identity.history, queuedId).find(
                  (value) => value.event.tag === "REPORT",
                )
              : undefined;
          const taskId =
            queuedEntry.event.tag === "QA_REVIEW_REQUESTED"
              ? queuedEntry.event.taskId
              : report?.event.tag === "REPORT"
                ? report.event.taskId
                : undefined;
          if (taskId === undefined) throw new TypeError("queued QA task missing");
          const task = (await canonicalTasksForApproval(runtime, approval)).find((value) => value.id === taskId);
          if (task === undefined || task.state !== "CANDIDATE_DONE")
            throw new TypeError("queued QA task membership changed");
          if (refusedTaskIds.has(task.id)) return null;
          // A coordinator request is an independently evidenced repairable
          // defect, not an invalid signed specification; retained SUBMIT drains
          // its original lineage only.
          if (
            queuedEntry.event.tag === "SUBMIT" &&
            (await returnInvalidInitialSpecification(runtime, workItem, approval, task, queuedEntry))
          )
            return null;
        } catch (error) {
          rethrowUnprovedInfrastructureFailure(runtime, error);
          console.error("Order deferred queued specification proof", approval.id, error);
          return null;
        }
        let proof: Awaited<ReturnType<typeof observeCurrentCandidateReview>>;
        try {
          proof = await observeCurrentCandidateReview(runtime, workItem.id, approval.id, history.length);
        } catch (error) {
          rethrowUnprovedInfrastructureFailure(runtime, error);
          if (!candidateReviewObservationBlocksAdmission(error))
            console.error("Order deferred queued QA proof", approval.id, error);
          return null;
        }
        const queued = queuedCandidateReviewMember(proof);
        if (queued === null || queued.submissionId !== queuedId) throw new TypeError("queued QA submission changed");
        const { task, member } = queued;
        if (refusedTaskIds.has(task.id)) return null;
        let context: ResolvedContext;
        let bind: (run: Run) => void;
        try {
          bind = await prepareExecutionBinding(
            runtime,
            workItem,
            task,
            approval,
            "REVIEWER",
            true,
            queuedEntry.event.tag === "SUBMIT" && queuedEntry.actor !== null ? "SUBMIT" : "AUTOMATIC",
          );
          context = await prepareQueuedCandidateReviewContext(runtime, proof, queued);
        } catch (error) {
          rethrowUnprovedInfrastructureFailure(runtime, error);
          refusedTaskIds.add(task.id);
          console.error("Order deferred queued QA preparation", task.id, error);
          return null;
        }
        return withTransaction(runtime.database, () => {
          const current = requireCurrentAcceptanceIdentity(runtime, workItem.id, approval.id, history.length);
          if (
            canonicalJson(current.history) !== canonicalJson(history) ||
            !executionAdmissionHasCapacity(runtime) ||
            runtime.executionDrives.has(task.id) ||
            activeExecutionRun(runtime, task.id) !== null
          )
            throw new TypeError("queued QA identity or execution capacity changed");
          markTaskState(runtime, task.id, "RUNNING");
          const run = createExecutionRun(
            runtime,
            current.workItem,
            { ...task, state: "RUNNING" },
            approval,
            "REVIEWER",
            member[1],
            context.contextHash,
            bind,
          );
          storeCandidateReviewEvent(runtime.database, {
            id: newCandidateReviewEventId(),
            approvalId: approval.id,
            sequence: history.length + 1,
            occurredAt: nowIsoDateTime(),
            actor: null,
            event: { tag: "REVIEW_STARTED", submissionId: queuedId, runId: run.id },
          });
          const updated = transitionWorkItem(current.workItem, { tag: "QA_REVIEW_STARTED" });
          updateWorkItemLifecycle(runtime.database, workItem.id, updated);
          return {
            workItem: { ...current.workItem, ...updated },
            approval,
            task: { ...task, state: "RUNNING" as const },
            run,
          };
        });
      });
      if (started !== null) return started;
      continue;
    }
    if (workItem.stage !== "EXECUTION") continue;
    const started = await withWorkItemOperatorMutation(runtime, workItem.id, async () => {
      let plan: Uint8Array;
      let tasks: readonly ExecutionTask[];
      try {
        plan = await signedPlanBytes(runtime, approval);
        if (!(await currentMaterialFresh(runtime, approval))) return null;
        tasks = await canonicalTasksForApproval(runtime, approval);
      } catch (error) {
        rethrowUnprovedInfrastructureFailure(runtime, error);
        console.error("Order deferred signed material", approval.id, error);
        return null;
      }
      for (const task of tasks) {
        if (refusedTaskIds.has(task.id) || !executionTaskIsEligible(task, tasks)) continue;
        let context: ResolvedContext;
        let bind: (run: Run) => void;
        try {
          context = await approvalContext(runtime, approval, task, "BUILDER");
          bind = await prepareExecutionBinding(runtime, workItem, task, approval, "BUILDER", false, "REFILL");
        } catch (error) {
          rethrowUnprovedInfrastructureFailure(runtime, error);
          refusedTaskIds.add(task.id);
          if (signedTaskSpecificationFailure(error)) {
            try {
              if (await returnInvalidInitialSpecification(runtime, workItem, approval, task, null)) return null;
            } catch (proofError) {
              rethrowUnprovedInfrastructureFailure(runtime, proofError);
              console.error("Order deferred ordinary specification proof", task.id, proofError);
            }
          }
          console.error("Order deferred ordinary task preparation", task.id, error);
          continue;
        }
        const run = withTransaction(runtime.database, () => {
          const current = getWorkItem(runtime, workItem.id);
          const currentTasks = tasks.map((value) => reconstructExecutionTask(runtime.database, value.id, plan));
          if (
            current.stage !== "EXECUTION" ||
            current.status !== "ACTIVE" ||
            currentApprovalForWorkItem(runtime, workItem.id)?.id !== approval.id ||
            currentTasks.find((value) => !refusedTaskIds.has(value.id) && executionTaskIsEligible(value, currentTasks))
              ?.id !== task.id
          ) {
            throw new TypeError("ordinary task admission identity or eligibility changed");
          }
          if (
            !executionAdmissionHasCapacity(runtime) ||
            runtime.executionDrives.has(task.id) ||
            activeExecutionRun(runtime, task.id) !== null
          ) {
            throw new TypeError("execution task lost admission capacity");
          }
          markTaskState(runtime, task.id, "RUNNING");
          return createExecutionRun(
            runtime,
            workItem,
            { ...task, state: "RUNNING" },
            approval,
            "BUILDER",
            null,
            context.contextHash,
            bind,
          );
        });
        return { workItem, approval, task: { ...task, state: "RUNNING" as const }, run };
      }
      return null;
    });
    if (started !== null) return started;
  }
  return null;
};
