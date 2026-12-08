import { ArtifactRefSchema, CandidateReviewEventSchema, ExpectedHashMarkdownWriteSchema, ExpectedHashWriteResultSchema, WorkItemSchema, type Approval, type ArtifactRef, type ArtifactRefId, type AuthorityRef, type CandidateReviewEvent, type CandidateReviewEventId, type CandidateReviewEventPayload, type ExecutionTask, type ExecutionTaskAction, type ExecutionTaskId, type ExpectedHashMarkdownWrite, type ExpectedHashWriteResult, type ReconcileWorkItemAuthority, type Run, type RunEvent, type RunEventId, type RunId, type Sha256, type WorkItem, type WorkItemId } from "../core/contracts.ts";
import { canonicalJson } from "../core/canonical.ts";
import { entitledExecutionContinuation, executionAggregateIsBlocked, executionBlockerResolved, executionRecoveryBudgetIsExhausted, executionResumeIsAllowed, executionTaskIsEligible, isPostSignoffRole } from "../core/execution.ts";
import { artifactDirectEditIsAllowed, artifactReturnOwner, routeApprovalStale, transitionWorkItem, type WorkItemTransitionCause } from "../core/lifecycle.ts";
import { candidateFindingActionIsAdmitted, candidateFindingDispositions, candidateMemberActionIsAdmitted, candidateReviewEventIsTerminal, candidateSubmissionEvents, candidateSubmitIsAdmitted, deriveAcceptanceDecision, linkedSubmission } from "../core/candidate-verification.ts";
import { nonExecutionResumeIsAdmitted, stageRunCancellationIsAdmitted } from "../core/stage-admission.ts";
import { readArtifactBytes } from "../shell/authority-bytes.ts";
import { workItemKindForSchema, workItemSchemaCatalog } from "../core/work-item-source.ts";
import { repositoryRootIsAllowed } from "../core/governance.ts";
import { loadConfiguredProjects } from "../shell/project.ts";
import { isFilePublicationUncertain, readWorkingTreeFile, replaceWorkingTreeMarkdown } from "../shell/repository.ts";
import { prepareCandidateTestCopy } from "../shell/candidate-workspace.ts";
import { newArtifactRefId, newCandidateReviewEventId, nowIsoDateTime, sha256 } from "../shell/runtime.ts";
import { blockExecutionTasksForApproval, loadApprovals, loadCandidateReviewEvents, loadRunningExecutionTaskLinks, loadRunningRuns, loadTaskStatesForApproval, loadWorkItems, storeArtifact, storeCandidateReviewEvent, updateWorkItemLifecycle, withTransaction } from "../shell/sqlite.ts";
import { createCoordinatorRuntime, latchRuntimeInfrastructureFault, requireRuntimeInfrastructureSound, rethrowUnprovedInfrastructureFailure, type CoordinatorRuntime, withRepositoryMutation, withWorkItemOperatorMutation } from "./runtime.ts";
import { appendRunEvent, getRun, getRunEvent, listRunEvents, listRuns, stopActiveProvider, updateRun } from "./run.ts";
import { renderRequiredQaEvidence } from "./run-evidence.ts";
import { readInstructionBindingRoot } from "./instruction-binding.ts";
import { approvalContext, approvalFreshness, canonicalTasksForApproval, observeExecutionAuthorityCurrentness, observeSignoffPackageArtifacts, signOffWorkItem as commitSignOffWorkItem, signedPlanBytes, signoffPackageForWorkItem } from "./approval-authority.ts";
import { acceptanceObservationCodeForFailure, candidateReviewObservationBlocksAdmission, observeCurrentCandidateReview, requireCurrentAcceptanceIdentity, requireHeldAcceptanceIdentity } from "./candidate-proof.ts";
import { currentQaRound, repairableQaDefect, verifiedLegacyFindingsForProof } from "../core/candidate-verification.ts";
import { currentApprovalForWorkItem, currentLifecycleArtifacts, getArtifact, getWorkItem, listArtifacts, staleAuthorityFailure, staleAuthorityOwnerForFailure } from "./authority.ts";
import { reconcileWorkItemAuthority } from "./authority-reconciliation.ts";
import { adoptArtifactProposal, readArtifactProposalTarget, reconcilePendingArtifactProposals, rejectArtifactProposal, settleInterruptedStageRun } from "./proposal-publication.ts";
import { startStageRun, submitRunInput } from "./stage.ts";
import { continuationForRunningTask, executePostSignoffRun, startEligibleTask, startExactExecutionTask } from "./execution.ts";
import { commitWorkItemDocumentation, documentationGitStatus } from "./work-item-documentation.ts";
import { createWorkItemFromSource, currentWorkItemSource, reconcileAcceptanceSource, reconcileWorkItemSources, revalidateWorkItemSource, saveWorkItemSource, saveWorkItemSourceBody, setWorkItemArchived, settlePublishedSourceMutation, sourceSettlementFailure, updateWorkItemTitle } from "./work-item-source.ts";
import { requireSelectedRepositorySourcePaths, workItemSourceDiagnostics } from "./source-observation.ts";

import { settleCandidateVerification } from "./qa-settlement.ts";

import { recoverInterruptedExecutionRun } from "./execution-settlement.ts";
import { activeExecutionRun, executionAdmissionHasCapacity, runHistoryForTask, runningTaskById, type RunningExecutionTask } from "./execution-history.ts";
import { executionTaskActionIsAdmitted } from "../core/execution";
import { readReferencedEvidence } from "./run-evidence";
import { listExecutionTasks } from "./approval-authority";
import { resumeWorkItemUnlocked } from "./execution-actions";

export const listWorkItems = (
  runtime: CoordinatorRuntime,
  includeArchived = false,
): readonly WorkItem[] =>
  loadWorkItems(runtime.database)
    .filter((workItem) =>
      runtime.config.repositoryRoots.includes(workItem.repositoryRoot),
    )
    .filter(
      (workItem) =>
        !runtime.repositorySourceEffects.has(workItem.repositoryRoot) &&
        !runtime.repositorySourceAttention.has(workItem.repositoryRoot),
    )
    .filter((workItem) => includeArchived || !workItem.archived);

export const createWorkItem = (
  runtime: CoordinatorRuntime,
  input: Parameters<typeof createWorkItemFromSource>[1],
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
) => createWorkItemFromSource(runtime, input, repositoryRoots);

export { staleAuthorityOwnerForFailure };

export const listWorkItemSchemas = () => workItemSchemaCatalog;

export const listProjects = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
) =>
  (await loadConfiguredProjects(repositoryRoots)).map(
    (project) => project.manifest,
  );

export const listCurrentLifecycleArtifacts = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<readonly ArtifactRef[]> =>
  currentLifecycleArtifacts(runtime, workItemId);

export const getWorkItemSource = currentWorkItemSource;
export const getWorkItemSourceDiagnostics = workItemSourceDiagnostics;
export const reconcileSources = reconcileWorkItemSources;
export { requireSelectedRepositorySourcePaths };
export { reconcileAcceptanceSource };
export const saveSource = saveWorkItemSource;
export const saveSourceBody = saveWorkItemSourceBody;
export const updateTitle = updateWorkItemTitle;
export const setArchived = setWorkItemArchived;
export const getDocumentationGitStatus = documentationGitStatus;
export const commitDocumentation = commitWorkItemDocumentation;

const settleAcceptanceOwners = async (runtime: CoordinatorRuntime): Promise<void> => {
  for (const approval of loadApprovals(runtime.database)) {
    if (runtime.schedulerStopped) return;
    const workItem = getWorkItem(runtime, approval.workItemId);
    if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "ACTIVE" ||
        runtime.operatorMutations.has(workItem.id)) continue;
    const history = loadCandidateReviewEvents(runtime.database, approval.id);
    if (history.length === 0 || history.some(value => candidateReviewEventIsTerminal(value.event.tag))) continue;
    try {
      await settleCandidateVerification(runtime, workItem.id, approval.id, history.length, requestCoalescedRefill);
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      if (!candidateReviewObservationBlocksAdmission(error))
        console.error("Order deferred automatic QA settlement", approval.id, error);
    }
  }
};
export type TickResult = Readonly<{
  result: "NO_WORK" | "STARTED";
  executionTaskId: ExecutionTaskId | null;
  runId: RunId | null;
}>;

// A task-local blocker in a sibling can leave this task persisted RUNNING in
// an owner that is no longer ACTIVE. `continuationForRunningTask` must keep its
// strict identity/currentness checks; the caller re-establishes the exact
// current link before deciding whether the failure means "stop this drive" or
// is a genuine, unrelated error that must still surface.
const continuationForLiveRunningTask = async (
  runtime: CoordinatorRuntime,
  running: RunningExecutionTask,
): Promise<Run | null> => {
  try {
    return await continuationForRunningTask(
      runtime,
      running.workItem,
      running.task,
      running.approval,
    );
  } catch (error) {
    const current = await runningTaskById(runtime, running.task.id);
    if (
      current === null ||
      current.workItem.id !== running.workItem.id ||
      current.approval.id !== running.approval.id ||
      current.task.state !== "RUNNING" ||
      current.workItem.status !== "ACTIVE" ||
      activeExecutionRun(runtime, running.task.id) !== null
    ) {
      return null;
    }
    throw error;
  }
};

type CoordinatorWake = {
  readonly tick: CoordinatorTick;
  pending: boolean;
  immediateScheduled: boolean;
  paused: boolean;
  inFlight: Promise<TickResult> | null;
};

const continuationWake = new WeakMap<CoordinatorRuntime, CoordinatorWake>();

const clearCoordinatorTimer = (runtime: CoordinatorRuntime): void => {
  if (runtime.schedulerTimer !== null) {
    clearTimeout(runtime.schedulerTimer);
    runtime.schedulerTimer = null;
  }
};

const scheduleCoordinatorWake = (runtime: CoordinatorRuntime): void => {
  const state = continuationWake.get(runtime);
  if (
    state === undefined ||
    state.paused ||
    runtime.schedulerStopped ||
    runtime.tickActive ||
    state.inFlight !== null
  )
    return;
  if (runtime.schedulerTimer !== null) {
    if (!state.pending || state.immediateScheduled) return;
    clearCoordinatorTimer(runtime);
  }
  const immediate = state.pending;
  state.immediateScheduled = immediate;
  const timer = setTimeout(
    () => {
      if (
        runtime.schedulerTimer !== timer ||
        continuationWake.get(runtime) !== state
      )
        return;
      runtime.schedulerTimer = null;
      state.immediateScheduled = false;
      if (runtime.schedulerStopped || state.paused) return;
      // The exact tick owner schedules after releasing its admission exclusion.
      // Leave a pending refill intact rather than polling a competing tick.
      if (runtime.tickActive || state.inFlight !== null) return;
      state.pending = false;
      const pass = Promise.resolve().then(() => state.tick());
      state.inFlight = pass;
      void pass
        .catch((error) => {
          console.error("Order coordinator decision pass failed", error);
        })
        .finally(() => {
          state.inFlight = null;
          if (continuationWake.get(runtime) === state)
            scheduleCoordinatorWake(runtime);
        });
    },
    immediate ? 0 : schedulerIntervalMillis,
  );
  runtime.schedulerTimer = timer;
};

export const requestCoalescedRefill = (
  runtime: CoordinatorRuntime,
): boolean => {
  let state = continuationWake.get(runtime);
  if (runtime.schedulerStopped) return false;
  if (state === undefined) {
    // A sign-off or other producer may settle immediately before the first
    // scheduler start. Preserve that already-admitted wake so startup runs
    // the same coalesced refill after its initial observation; do not arm a
    // timer before the scheduler owns the runtime.
    continuationWake.set(runtime, {
      tick: defaultCoordinatorTick(runtime),
      pending: true,
      immediateScheduled: false,
      paused: true,
      inFlight: null,
    });
    return false;
  }
  state.pending = true;
  if (state.paused) return false;
  scheduleCoordinatorWake(runtime);
  return true;
};

const releaseCoordinatorDecision = (runtime: CoordinatorRuntime): void => {
  runtime.tickActive = false;
  scheduleCoordinatorWake(runtime);
};

export const pauseCoordinatorScheduler = (
  runtime: CoordinatorRuntime,
): void => {
  const state = continuationWake.get(runtime);
  if (runtime.tickActive || state?.inFlight != null)
    throw new TypeError("TICK_ALREADY_ACTIVE");
  if (state !== undefined) {
    state.paused = true;
    state.immediateScheduled = false;
  }
  clearCoordinatorTimer(runtime);
};

const driveExecutionTask = async (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  repositoryRoots: readonly string[],
  admittedRun: Run,
): Promise<void> => {
  // The drive owns only the Run admitted by the decision pass and successors
  // it creates itself; an abandoned active row is never relaunched.
  let next: Run | null = admittedRun;
  while (next !== null && !runtime.schedulerStopped) {
    const refreshed = await runningTaskById(runtime, taskId);
    if (
      refreshed === null ||
      !repositoryRoots.includes(refreshed.workItem.repositoryRoot)
    )
      return;
    const active = activeExecutionRun(runtime, taskId);
    if (active?.id !== next.id) {
      if (active !== null)
        throw new TypeError("execution drive does not own the active Run");
      return;
    }
    const settledWorkItemId = refreshed.workItem.id;
    const settledApprovalId = refreshed.approval.id;
    await executePostSignoffRun(
      runtime,
      next,
      refreshed.task,
      refreshed.approval,
    );
    // The final task may have opened QA. Settle that owner before the drive
    // releases it; settlement consumes no task slot and never reexecutes a
    // successful task.
    if (!runtime.schedulerStopped) {
      const owner = getWorkItem(runtime, settledWorkItemId);
      const sequence = loadCandidateReviewEvents(runtime.database, settledApprovalId).length;
      if (owner.stage === "AWAITING_ACCEPTANCE" && owner.status === "ACTIVE" && sequence > 0) {
        try {
          await settleCandidateVerification(runtime, settledWorkItemId, settledApprovalId, sequence, requestCoalescedRefill);
        } catch (error) {
          rethrowUnprovedInfrastructureFailure(runtime, error);
          if (!candidateReviewObservationBlocksAdmission(error))
            console.error("Order deferred driven QA settlement", settledApprovalId, error);
        }
      }
    }
    if (activeExecutionRun(runtime, taskId) !== null)
      throw new TypeError(
        "execution Run did not settle; defer after exact effect drain",
      );
    if (runtime.schedulerStopped) return;
    const current = await runningTaskById(runtime, taskId);
    next =
      current === null
        ? null
        : await continuationForLiveRunningTask(runtime, current);
  }
};

const trackExecutionDrive = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  repositoryRoots: readonly string[],
  admittedRun: Run,
): void => {
  if (
    runtime.executionDrives.has(taskId) ||
    admittedRun.executionTaskId !== taskId
  )
    throw new TypeError(
      "execution drive admission identity is already owned or inconsistent",
    );
  // Register synchronously before invoking a productive effect or releasing
  // the admission pass. Rejection retains the slot if drainage is unproved.
  const drive = Promise.resolve().then(async () => {
    let failed = false;
    try {
      await driveExecutionTask(runtime, taskId, repositoryRoots, admittedRun);
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      failed = true;
      console.error("Order execution task loop failed", error);
    }
    const runs = runHistoryForTask(runtime, taskId);
    if (
      runs.some(
        (run) =>
          runtime.activeProviders.has(run.id) ||
          runtime.activeProviderDrains.has(run.id) ||
          runtime.executionGateAborts.has(run.id),
      )
    )
      throw latchRuntimeInfrastructureFault(
        runtime,
        new TypeError("execution drive retains unproved effect custody"),
      );
    requireRuntimeInfrastructureSound(runtime);
    runtime.executionDrives.delete(taskId);
    // An unresolved local proof must not generate an immediate retry loop.
    if (!failed) requestCoalescedRefill(runtime);
  });
  runtime.executionDrives.set(taskId, drive);
  void drive.catch((error) => {
    latchRuntimeInfrastructureFault(runtime, error);
    console.error("Order retained execution drive", error);
  });
};

export const waitForExecutionDrains = async (
  runtime: CoordinatorRuntime,
): Promise<void> => {
  while (runtime.executionDrives.size > 0) {
    await Promise.all([...runtime.executionDrives.values()]);
  }
};

const recoveryOwnerIsAvailable = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  workItemId: WorkItemId,
  roots: readonly string[],
): boolean => {
  const owner = getWorkItem(runtime, workItemId);
  return (
    executionAdmissionHasCapacity(runtime) &&
    !runtime.executionDrives.has(taskId) &&
    roots.includes(owner.repositoryRoot) &&
    !runtime.repositorySourceEffects.has(owner.repositoryRoot) &&
    !runtime.repositorySourceAttention.has(owner.repositoryRoot) &&
    !runtime.operatorMutations.has(workItemId)
  );
};

// Shared by cold recovery and the ordinary bounded decision pass. Signed
// material is reconstructed only after the durable owner/root is admitted.
const recoverExactRunningTask = async (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  workItemId: WorkItemId,
  roots: readonly string[],
): Promise<RunningExecutionTask | null> => {
  if (!recoveryOwnerIsAvailable(runtime, taskId, workItemId, roots))
    return null;
  if (runHistoryForTask(runtime, taskId).length === 0)
    throw new TypeError("RUNNING ExecutionTask has no Run history");
  let running = await runningTaskById(runtime, taskId);
  if (
    running === null ||
    running.workItem.id !== workItemId ||
    !recoveryOwnerIsAvailable(runtime, taskId, workItemId, roots)
  )
    return null;
  const abandoned = activeExecutionRun(runtime, taskId);
  if (abandoned !== null) {
    await recoverInterruptedExecutionRun(
      runtime,
      abandoned,
      running.approval,
      running.task,
    );
    running = await runningTaskById(runtime, taskId);
  }
  return running;
};

// No productive launch here. Already-admitted interrupted work must settle
// even when provider readiness prevents a replacement Run from starting.
const settleInterruptedExecutionOwners = async (
  runtime: CoordinatorRuntime,
  roots: readonly string[],
): Promise<void> => {
  for (const [taskId, , workItemId] of loadRunningExecutionTaskLinks(
    runtime.database,
  )) {
    if (!executionAdmissionHasCapacity(runtime)) break;
    if (
      !recoveryOwnerIsAvailable(runtime, taskId, workItemId, roots) ||
      activeExecutionRun(runtime, taskId) === null
    )
      continue;
    try {
      await recoverExactRunningTask(runtime, taskId, workItemId, roots);
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      console.error("Order deferred exact execution owner", taskId, error);
    }
  }
};

export const runCoordinatorTick = async (
  runtime: CoordinatorRuntime,
  reconciliationRoots: readonly string[] = runtime.config.repositoryRoots,
  productiveRoots?: () => Promise<readonly string[]>,
): Promise<TickResult> => {
  if (runtime.schedulerStopped) throw new TypeError("SCHEDULER_STOPPED");
  if (runtime.tickActive) throw new TypeError("TICK_ALREADY_ACTIVE");
  runtime.tickActive = true;
  try {
    await reconcilePendingArtifactProposals(runtime, reconciliationRoots);
    requireRuntimeInfrastructureSound(runtime);
    const repositoryRoots =
      productiveRoots === undefined
        ? reconciliationRoots
        : await productiveRoots();
    requireRuntimeInfrastructureSound(runtime);
    // Shutdown has fenced new scheduler-owned work. Do not enter the
    // readiness-independent recovery pass for durable RUNNING history; that
    // history is cold-recovery state, not live effect custody of this stop.
    if (runtime.schedulerStopped)
      return { result: "NO_WORK", executionTaskId: null, runId: null };
    await settleInterruptedExecutionOwners(
      runtime,
      reconciliationRoots.filter((root) => !repositoryRoots.includes(root)),
    );
    // §23: settle exact current QA owners even when no task is runnable.
    await settleAcceptanceOwners(runtime);
    if (runtime.schedulerStopped || repositoryRoots.length === 0)
      return { result: "NO_WORK", executionTaskId: null, runId: null };
    let dispatched: Readonly<{
      executionTaskId: ExecutionTaskId;
      runId: RunId;
    }> | null = null;

    // Recovery and continuation consume the same actual drive capacity as
    // ordinary Start. Resolve DB-only ownership/root before signed bytes.
    const refused = new Set<ExecutionTaskId>();
    const links = loadRunningExecutionTaskLinks(runtime.database);
    const admittedFirstTraversal = new Set<WorkItemId>();
    const attempted = new Set<ExecutionTaskId>();
    // First give each WorkItem one recovery admission; only then consider
    // ordinary/queued work, and finally repeat the recovery/ordinary scans.
    const recover = async (firstTraversal: boolean): Promise<void> => {
      for (const [taskId, , workItemId] of links) {
        if (!executionAdmissionHasCapacity(runtime)) break;
        if (
          attempted.has(taskId) ||
          runtime.executionDrives.has(taskId) ||
          refused.has(taskId) ||
          (firstTraversal && admittedFirstTraversal.has(workItemId))
        )
          continue;
        if (
          !recoveryOwnerIsAvailable(
            runtime,
            taskId,
            workItemId,
            repositoryRoots,
          )
        )
          continue;
        attempted.add(taskId);
        try {
          const running = await recoverExactRunningTask(
            runtime,
            taskId,
            workItemId,
            repositoryRoots,
          );
          if (
            running === null ||
            !recoveryOwnerIsAvailable(
              runtime,
              taskId,
              workItemId,
              repositoryRoots,
            )
          )
            continue;
          const continuation = await continuationForLiveRunningTask(
            runtime,
            running,
          );
          if (continuation === null) continue;
          trackExecutionDrive(runtime, taskId, repositoryRoots, continuation);
          admittedFirstTraversal.add(workItemId);
          if (dispatched === null)
            dispatched = { executionTaskId: taskId, runId: continuation.id };
        } catch (error) {
          rethrowUnprovedInfrastructureFailure(runtime, error);
          if (
            error instanceof TypeError &&
            error.message === "RUNNING ExecutionTask has no Run history"
          )
            throw error;
          refused.add(taskId);
          console.error("Order deferred exact execution owner", taskId, error);
        }
      }
    };
    await recover(true);

    let firstTraversal = true;
    while (executionAdmissionHasCapacity(runtime)) {
      const started = await startEligibleTask(
        runtime,
        repositoryRoots,
        firstTraversal ? admittedFirstTraversal : new Set<WorkItemId>(),
        refused,
      );
      if (started === null) {
        if (firstTraversal) {
          firstTraversal = false;
          await recover(false);
          continue;
        }
        break;
      }
      if (firstTraversal) admittedFirstTraversal.add(started.workItem.id);
      trackExecutionDrive(
        runtime,
        started.task.id,
        repositoryRoots,
        started.run,
      );
      if (dispatched === null) {
        dispatched = {
          executionTaskId: started.task.id,
          runId: started.run.id,
        };
      }
    }

    return dispatched === null
      ? { result: "NO_WORK", executionTaskId: null, runId: null }
      : { result: "STARTED", ...dispatched };
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    throw error;
  } finally {
    releaseCoordinatorDecision(runtime);
  }
};

const startCurrentExecutionTaskUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId: ExecutionTaskId,
): Promise<Run> => {
  if (runtime.tickActive) throw new TypeError("TICK_ALREADY_ACTIVE");
  runtime.tickActive = true;
  try {
    const started = await startExactExecutionTask(
      runtime,
      workItemId,
      executionTaskId,
    );
    trackExecutionDrive(
      runtime,
      started.task.id,
      [started.workItem.repositoryRoot],
      started.run,
    );
    return started.run;
  } finally {
    releaseCoordinatorDecision(runtime);
  }
};

export const startCurrentExecutionTask = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId: ExecutionTaskId,
): Promise<Run> =>
  withWorkItemOperatorMutation(runtime, workItemId, () =>
    startCurrentExecutionTaskUnlocked(runtime, workItemId, executionTaskId),
  );

export const recoverInterruptedRuns = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<void> => {
  if (runtime.tickActive) throw new TypeError("TICK_ALREADY_ACTIVE");
  runtime.tickActive = true;
  try {
    await reconcilePendingArtifactProposals(runtime, repositoryRoots);
    for (const run of loadRunningRuns(runtime.database)) {
      if (run.role !== "STAGE") continue;
      withTransaction(runtime.database, () =>
        settleInterruptedStageRun(runtime, run.id),
      );
    }
    await settleInterruptedExecutionOwners(runtime, repositoryRoots);
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    throw error;
  } finally {
    releaseCoordinatorDecision(runtime);
  }
};

export const resumeWorkItem = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId?: ExecutionTaskId,
  expected?: Readonly<{ approvalId: Approval["id"]; runId: RunId }>,
): Promise<WorkItem> =>
  (async () => {
    const resumed = await withWorkItemOperatorMutation(
      runtime,
      workItemId,
      () =>
        resumeWorkItemUnlocked(
          runtime,
          workItemId,
          executionTaskId,
          expected,
          trackExecutionDrive,
          releaseCoordinatorDecision,
        ),
    );
    requestCoalescedRefill(runtime);
    return resumed;
  })();
export const schedulerIntervalMillis = 3_600_000;

export type CoordinatorTick = () => Promise<TickResult>;

const defaultCoordinatorTick =
  (runtime: CoordinatorRuntime): CoordinatorTick =>
  () =>
    runCoordinatorTick(runtime);

export const armScheduler = (
  runtime: CoordinatorRuntime,
  tick: CoordinatorTick = defaultCoordinatorTick(runtime),
): void => {
  if (runtime.schedulerStopped) return;
  if (!continuationWake.has(runtime)) {
    continuationWake.set(runtime, {
      tick,
      pending: false,
      immediateScheduled: false,
      paused: false,
      inFlight: null,
    });
  }
  scheduleCoordinatorWake(runtime);
};

export const startCoordinatorScheduler = async (
  runtime: CoordinatorRuntime,
  tick: CoordinatorTick = defaultCoordinatorTick(runtime),
  initialTick: CoordinatorTick = tick,
): Promise<void> => {
  requireRuntimeInfrastructureSound(runtime);
  const previous = continuationWake.get(runtime);
  if (runtime.tickActive || previous?.inFlight != null)
    throw new TypeError("TICK_ALREADY_ACTIVE");
  clearCoordinatorTimer(runtime);
  runtime.schedulerStopped = false;
  const state: CoordinatorWake = {
    tick,
    pending: previous?.pending ?? false,
    immediateScheduled: false,
    paused: false,
    inFlight: null,
  };
  continuationWake.set(runtime, state);
  const initial = Promise.resolve().then(initialTick);
  state.inFlight = initial;
  try {
    await initial;
  } catch (error) {
    if (continuationWake.get(runtime) === state)
      continuationWake.delete(runtime);
    throw error;
  } finally {
    state.inFlight = null;
  }
  if (continuationWake.get(runtime) === state) armScheduler(runtime, tick);
};

export const stopCoordinatorScheduler = async (
  runtime: CoordinatorRuntime,
): Promise<void> => {
  runtime.schedulerStopped = true;
  const state = continuationWake.get(runtime);
  if (state !== undefined) {
    state.paused = true;
    state.pending = false;
  }
  clearCoordinatorTimer(runtime);
  try {
    // Stop live effects before awaiting scheduler bookkeeping. An in-flight
    // decision pass may be settling a cold owner whose stale effect custody
    // must be interrupted before that pass can release its decision lock.
    for (const controller of runtime.executionGateAborts.values())
      controller.abort();
    const stops = await Promise.allSettled(
      [...runtime.activeProviders.keys()].map((runId) =>
        stopActiveProvider(runtime, runId),
      ),
    );
    const failed = stops.filter((result) => result.status === "rejected");
    if (failed.length !== 0)
      throw new AggregateError(
        failed.map((result) => result.reason),
        "provider drainage failed",
      );
    await state?.inFlight?.catch(() => undefined);
    while (runtime.tickActive) await Bun.sleep(10);
    continuationWake.delete(runtime);
    await Promise.all(
      [...runtime.stageTurnTasks.values()].map((task) =>
        task.catch(() => undefined),
      ),
    );
    await waitForExecutionDrains(runtime);
    if (
      runtime.activeProviders.size !== 0 ||
      runtime.activeProviderDrains.size !== 0 ||
      runtime.executionGateAborts.size !== 0 ||
      runtime.stageTurnTasks.size !== 0
    )
      throw new TypeError("coordinator effect drain remains unproved");
  } catch (error) {
    throw latchRuntimeInfrastructureFault(runtime, error);
  }
  // Live Settings rearm is not invocation shutdown. The daemon/DB owner
  // releases the state-root claim only after all effects and DB are closed.
};

export {
  createCoordinatorRuntime,
  type CoordinatorRuntime,
} from "./runtime.ts";
export {
  getRun,
  listRunEvents,
  listRuns,
} from "./run.ts";
export { readReferencedEvidence } from "./run-evidence.ts";
export {
  getWorkItem,
  listArtifacts,
} from "./authority.ts";
export {
  listExecutionTasks,
  computeSignoffPackage,
  observeCurrentApproval,
  observeExecutionAuthorityCurrentness,
  observeApprovalHistory,
  observeApprovalArtifacts,
  signoffPackageForWorkItem,
  observeSignoffPackageArtifacts,
} from "./approval-authority.ts";
export {
  observeCandidateReviewEvents,
  acceptanceObservationCodeForFailure,
} from "./candidate-proof.ts";
export { reconcileWorkItemAuthority } from "./authority-reconciliation.ts";

export const signOffWorkItem = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedPackageHash: Sha256,
  approvedBy: string,
): Promise<Approval> => {
  const approval = await commitSignOffWorkItem(
    runtime,
    workItemId,
    expectedPackageHash,
    approvedBy,
  );
  requestCoalescedRefill(runtime);
  return approval;
};
export {
  adoptArtifactProposal,
  observeProposalAdoptionEligibility,
  readArtifactProposalTarget,
  rejectArtifactProposal,
} from "./proposal-publication.ts";
export { submitStageDecision } from "./stage-settlement.ts";
export {
  observeStageAuthorityCurrentness,
  reconcileStageAuthority,
} from "./stage-currentness.ts";
export {
  startStageRun,
  startAcceptedConformanceRun,
  resumeStageAfterSourceWrite,
  submitRunInput,
} from "./stage.ts";
