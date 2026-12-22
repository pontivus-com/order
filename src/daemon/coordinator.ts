import { candidateReviewEventIsTerminal } from "../core/candidate-verification.ts";
import type {
  Approval,
  ArtifactRef,
  ArtifactRefId,
  ExecutionTaskId,
  RunEventId,
  Run,
  RunId,
  Sha256,
  WorkItem,
  WorkItemId,
} from "../core/contracts.ts";
import { workItemSchemaCatalog } from "../core/work-item-source.ts";
import { clearOperationCustodyReceipt } from "../shell/operation-receipts.ts";
import { loadConfiguredProjects } from "../shell/project.ts";
import {
  loadCandidateReviewEvents,
  loadRunningExecutionTaskLinks,
  loadRunningRuns,
  loadArtifactDependencyEdgesForOwners,
  loadWorkItems,
  loadWorkItemDecisions,
  withTransaction,
} from "../shell/sqlite.ts";
import { saveArtifactContent as writeArtifactContent, recoverArtifactSaveUnlocked } from "./artifact-commands.ts";
export { createHumanStageDocument } from "./artifact-commands.ts";
import { stageSaveTargetPath } from "./stage-save.ts";
import {
  approvalClosure,
  signedManifestForClosure,
  signOffWorkItem as commitSignOffWorkItem,
} from "./approval-authority.ts";
import {
  currentApprovalForWorkItem,
  currentLifecycleArtifacts,
  getApproval,
  getArtifact,
  getWorkItem,
  humanAcceptedStageArtifact,
  listArtifacts,
  resolveStageConformanceState,
  staleAuthorityOwnerForFailure,
} from "./authority.ts";
import { candidateReviewObservationBlocksAdmission } from "./candidate-proof.ts";
import { continuationForRunningTask, executePostSignoffRun, startEligibleTask } from "./execution.ts";
import { resumeWorkItemUnlocked } from "./execution-actions.ts";
import {
  activeExecutionRun,
  executionAdmissionHasCapacity,
  type RunningExecutionTask,
  runHistoryForTask,
  runningTaskById,
} from "./execution-history.ts";
import {
  appendInterruptedResultsForOpenRequests,
  recoverInterruptedExecutionRun,
  openOperationRequests,
} from "./execution-settlement.ts";
import { originalInstructionApprovalId } from "./instruction-binding.ts";
import { reconcilePendingArtifactProposals } from "./proposal-publication.ts";
import { settleCandidateVerification } from "./qa-settlement.ts";
import { listRunEvents, listRuns, stopActiveProvider } from "./run.ts";
import { admittedRepairCompletion } from "../core/stage-admission.ts";
import { historicalAnchor } from "./run-evidence.ts";
import {
  type CoordinatorRuntime,
  latchRuntimeInfrastructureFault,
  pendingStageSave,
  requireRuntimeInfrastructureSound,
  rethrowUnprovedInfrastructureFailure,
  withWorkItemOperatorMutation,
  withRepositorySaveRecovery,
} from "./runtime.ts";
import { requireSelectedRepositorySourcePaths, workItemSourceDiagnostics } from "./source-observation.ts";
import { recoverStageContinuation, resumeStageContinuation, settleAbandonedStageSession } from "./stage.ts";
import { pendingStageEntry, stageEntryHistory } from "./run-history.ts";
import { commitWorkItemDocumentation, documentationGitStatus } from "./work-item-documentation.ts";
import {
  createWorkItemFromSource,
  currentWorkItemSource,
  reconcileAcceptanceSource as reconcileAcceptanceSourceOwner,
  reconcileWorkItemSources,
  recoverSourceSaveUnlocked,
  sourceSettlementFailure,
  saveWorkItemSource,
  saveWorkItemSourceBody,
  setWorkItemArchived,
  updateWorkItemTitle,
} from "./work-item-source.ts";

export const listWorkItems = (runtime: CoordinatorRuntime, includeArchived = false): readonly WorkItem[] =>
  loadWorkItems(runtime.database)
    .filter((workItem) => runtime.config.repositoryRoots.includes(workItem.repositoryRoot))
    .filter(
      (workItem) =>
        !runtime.repositorySourceEffects.has(workItem.repositoryRoot) &&
        (!runtime.repositorySourceAttention.has(workItem.repositoryRoot) ||
          pendingStageSave(runtime, workItem.id) !== null),
    )
    .filter((workItem) => includeArchived || !workItem.archived);

export const listWorkItemDecisions = (runtime: CoordinatorRuntime, workItemId: WorkItemId) => {
  getWorkItem(runtime, workItemId);
  return loadWorkItemDecisions(runtime.database, workItemId);
};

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
) => (await loadConfiguredProjects(repositoryRoots)).map((project) => project.manifest);

export const listCurrentLifecycleArtifacts = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<readonly ArtifactRef[]> => currentLifecycleArtifacts(runtime, workItemId);

export const getWorkItemSource = currentWorkItemSource;
export const getWorkItemSourceDiagnostics = workItemSourceDiagnostics;
export const reconcileSources = async (...args: Parameters<typeof reconcileWorkItemSources>) => {
  const result = await reconcileWorkItemSources(...args);
  if (result.updated.length > 0) requestCoalescedRefill(args[0]);
  return result;
};
export { requireSelectedRepositorySourcePaths };
const wakeAfterStageTransition = async <T>(
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  operation: () => Promise<T>,
): Promise<T> => {
  const before = stageEntryHistory(runtime, workItemId).head?.id ?? null;
  const result = await operation();
  const entry = pendingStageEntry(runtime, getWorkItem(runtime, workItemId));
  if (entry !== null && entry.id !== before) requestCoalescedRefill(runtime);
  return result;
};

export const reconcileAcceptanceSource = (...args: Parameters<typeof reconcileAcceptanceSourceOwner>) =>
  wakeAfterStageTransition(args[0], args[1], () => reconcileAcceptanceSourceOwner(...args));

export const saveSource = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: Parameters<typeof saveWorkItemSource>[2],
) => wakeAfterStageTransition(runtime, workItemId, () => saveWorkItemSource(runtime, workItemId, input));
export const saveSourceBody = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: Parameters<typeof saveWorkItemSourceBody>[2],
) => wakeAfterStageTransition(runtime, workItemId, () => saveWorkItemSourceBody(runtime, workItemId, input));
export const updateTitle = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: Parameters<typeof updateWorkItemTitle>[2],
) => wakeAfterStageTransition(runtime, workItemId, () => updateWorkItemTitle(runtime, workItemId, input));
export const saveArtifactContent = (
  runtime: CoordinatorRuntime,
  artifactId: ArtifactRefId,
  input: Parameters<typeof writeArtifactContent>[2],
) =>
  wakeAfterStageTransition(runtime, getArtifact(runtime, artifactId).workItemId, () =>
    writeArtifactContent(runtime, artifactId, input),
  );

export const reconcileStageSave = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  requestId: RunEventId,
) => {
  const item = getWorkItem(runtime, workItemId);
  const previousEntry = stageEntryHistory(runtime, workItemId).head?.id ?? null;
  const request = pendingStageSave(runtime, workItemId);
  if (!request || request.id !== requestId) throw new TypeError("exact unresolved Save request required");
  try {
    await withWorkItemOperatorMutation(
      runtime,
      workItemId,
      () =>
        withRepositorySaveRecovery(
          runtime,
          item.repositoryRoot,
          stageSaveTargetPath(runtime, item, request.event.target),
          requestId,
          async () => {
            if (request.event.target.tag === "SOURCE") await recoverSourceSaveUnlocked(runtime, item, request);
            else recoverArtifactSaveUnlocked(runtime, item, request);
          },
        ),
      new Set([item.repositoryRoot]),
      requestId,
    );
  } catch (error) {
    throw sourceSettlementFailure(runtime, item.projectId, item.sourcePath, item.id, error, "stage Save recovery");
  }
  const entry = pendingStageEntry(runtime, getWorkItem(runtime, workItemId));
  const changed = entry !== null && entry.id !== previousEntry;
  if (changed) requestCoalescedRefill(runtime);
  return {
    registered: [],
    updated: changed ? [workItemId] : [],
    unchanged: changed ? [] : [workItemId],
    diagnostics: [],
  };
};

export const recoverStageSavesForRepository = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
): Promise<void> => {
  for (const item of loadWorkItems(runtime.database)) {
    if (item.repositoryRoot !== repositoryRoot) continue;
    const request = pendingStageSave(runtime, item.id);
    if (request !== null) await reconcileStageSave(runtime, item.id, request.id);
  }
};
export const setArchived = setWorkItemArchived;
export const getDocumentationGitStatus = documentationGitStatus;
export const commitDocumentation = commitWorkItemDocumentation;

const settleAcceptanceOwners = async (runtime: CoordinatorRuntime): Promise<void> => {
  for (const workItem of loadWorkItems(runtime.database)) {
    if (runtime.schedulerStopped) return;
    if (
      workItem.stage !== "AWAITING_ACCEPTANCE" ||
      workItem.status !== "ACTIVE" ||
      runtime.operatorMutations.has(workItem.id)
    )
      continue;
    try {
      const approval = currentApprovalForWorkItem(runtime, workItem.id);
      if (approval === null) continue;
      const history = loadCandidateReviewEvents(runtime.database, approval.id);
      if (history.length === 0 || history.some((value) => candidateReviewEventIsTerminal(value.event.tag))) continue;
      await withWorkItemOperatorMutation(runtime, workItem.id, () =>
        settleCandidateVerification(runtime, workItem.id, approval.id, history.length, requestCoalescedRefill),
      );
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      if (!candidateReviewObservationBlocksAdmission(error))
        console.error("Order deferred automatic QA settlement", workItem.id, error);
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
    return await continuationForRunningTask(runtime, running.workItem, running.task, running.approval);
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
  if (state === undefined || state.paused || runtime.schedulerStopped || runtime.tickActive || state.inFlight !== null)
    return;
  if (runtime.schedulerTimer !== null) {
    if (!state.pending || state.immediateScheduled) return;
    clearCoordinatorTimer(runtime);
  }
  const immediate = state.pending;
  state.immediateScheduled = immediate;
  const timer = setTimeout(
    () => {
      if (runtime.schedulerTimer !== timer || continuationWake.get(runtime) !== state) return;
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
          if (continuationWake.get(runtime) === state) scheduleCoordinatorWake(runtime);
        });
    },
    immediate ? 0 : schedulerIntervalMillis,
  );
  runtime.schedulerTimer = timer;
};

export const requestCoalescedRefill = (runtime: CoordinatorRuntime): boolean => {
  const state = continuationWake.get(runtime);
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

export const pauseCoordinatorScheduler = (runtime: CoordinatorRuntime): void => {
  const state = continuationWake.get(runtime);
  if (runtime.tickActive || state?.inFlight != null) throw new TypeError("TICK_ALREADY_ACTIVE");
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
  // A drive owns exactly its admitted Run. The decision pass can admit
  // its successor only after release, using the same path as cold recovery.
  if (runtime.schedulerStopped) return;
  const refreshed = await runningTaskById(runtime, taskId);
  if (refreshed === null || !repositoryRoots.includes(refreshed.workItem.repositoryRoot)) return;
  const active = activeExecutionRun(runtime, taskId);
  if (active === null) return;
  if (active.id !== admittedRun.id) throw new TypeError("execution drive does not own the active Run");
  await executePostSignoffRun(runtime, admittedRun, refreshed.task, refreshed.approval);
  if (activeExecutionRun(runtime, taskId) !== null)
    throw new TypeError("execution Run did not settle; defer after exact effect drain");
};

const trackExecutionDrive = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  repositoryRoots: readonly string[],
  admittedRun: Run,
): void => {
  if (runtime.executionDrives.has(taskId) || admittedRun.executionTaskId !== taskId)
    throw new TypeError("execution drive admission identity is already owned or inconsistent");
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
      throw latchRuntimeInfrastructureFault(runtime, new TypeError("execution drive retains unproved effect custody"));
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

export const waitForExecutionDrains = async (runtime: CoordinatorRuntime): Promise<void> => {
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
  if (!recoveryOwnerIsAvailable(runtime, taskId, workItemId, roots)) return null;
  if (runHistoryForTask(runtime, taskId).length === 0) throw new TypeError("RUNNING ExecutionTask has no Run history");
  let running = await runningTaskById(runtime, taskId);
  if (
    running === null ||
    running.workItem.id !== workItemId ||
    !recoveryOwnerIsAvailable(runtime, taskId, workItemId, roots)
  )
    return null;
  const abandoned = activeExecutionRun(runtime, taskId);
  if (abandoned !== null) {
    if (historicalAnchor(runtime, abandoned) !== null) return null;
    await recoverInterruptedExecutionRun(runtime, abandoned, running.approval, running.task);
    await reconcileDeferredOperationCustody(runtime);
    running = await runningTaskById(runtime, taskId);
  }
  return running;
};

// §21 has proved physical settlement before startup. Only release a cold
// receipt once no abandoned request can still own its key. Deferred Runs
// retain their facts until exact recovery commits the result with retirement.
const reconcileDeferredOperationCustody = async (runtime: CoordinatorRuntime): Promise<void> => {
  const releasable = new Set([...runtime.operationCustody].flatMap(([key, owner]) => (owner === null ? [key] : [])));
  if (!runtime.unresolvedOperationCustody && !releasable.size) return;
  // Older upstream returns could terminalize a sibling without its result.
  // Repair only after cold containment, respecting any pending Save fence.
  if (runtime.unresolvedOperationCustody) {
    for (const item of loadWorkItems(runtime.database)) {
      for (const run of listRuns(runtime, item.id)) {
        if (run.executionTaskId === null || run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT") continue;
        if (!openOperationRequests(runtime, run.id).length) continue;
        if (pendingStageSave(runtime, item.id) !== null) return;
        withTransaction(runtime.database, () => appendInterruptedResultsForOpenRequests(runtime, run.id));
      }
    }
  }
  for (const run of loadRunningRuns(runtime.database)) {
    if (run.executionTaskId === null || runtime.executionDrives.has(run.executionTaskId)) continue;
    const operationIds = openOperationRequests(runtime, run.id).flatMap(({ event }) =>
      event.tag === "OPERATION_REQUESTED" && event.operationClass === "MUTATING" ? [event.operationId] : [],
    );
    if (!operationIds.length) continue;
    try {
      const approvalId = originalInstructionApprovalId(runtime, run);
      if (approvalId === null) return;
      const approval = getApproval(runtime, approvalId);
      const { manifest } = await signedManifestForClosure(runtime, approval, approvalClosure(runtime, approval));
      for (const id of operationIds) {
        const declaration = manifest.operations[id];
        if (declaration === undefined) return;
        const key = declaration.effectKey;
        if (key === undefined) continue;
        releasable.delete(key);
        if (!runtime.operationCustody.has(key)) runtime.operationCustody.set(key, null);
      }
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      // Missing signed bytes leave the association unproved. Retry after
      // recovery rather than guessing from a receipt's process group id.
      return;
    }
  }
  for (const key of releasable) {
    clearOperationCustodyReceipt(runtime.stateRoot, key);
    runtime.operationCustody.delete(key);
  }
  runtime.unresolvedOperationCustody = false;
};

// No productive launch here. Already-admitted interrupted work must settle
// even when provider readiness prevents a replacement Run from starting.
const settleInterruptedExecutionOwners = async (
  runtime: CoordinatorRuntime,
  roots: readonly string[],
): Promise<void> => {
  for (const [taskId, , workItemId] of loadRunningExecutionTaskLinks(runtime.database)) {
    if (!executionAdmissionHasCapacity(runtime)) break;
    if (!recoveryOwnerIsAvailable(runtime, taskId, workItemId, roots) || activeExecutionRun(runtime, taskId) === null)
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
    for (const workItem of loadWorkItems(runtime.database)) {
      if (!reconciliationRoots.includes(workItem.repositoryRoot) || runtime.operatorMutations.has(workItem.id))
        continue;
      const decisions = loadWorkItemDecisions(runtime.database, workItem.id);
      const receipt = decisions.at(-1);
      if (receipt?.event.tag === "READINESS_REPAIR_RECORDED") {
        // A repair is a human decision, not a phase ACCEPT. Its conformance and
        // dependency edges were committed atomically with the receipt; only an
        // admitted repair completion may suppress a redundant re-settlement.
        const r3 = listRuns(runtime, workItem.id).find((member) => member.stage === "R3");
        if (r3 !== undefined) {
          const events = listRunEvents(runtime, r3.id);
          const conformance = events.findLast(
            (event) => event.event.tag === "CONFORMANCE_PASSED" && event.event.repairReceiptEventId === receipt.id,
          );
          if (
            conformance?.event.tag === "CONFORMANCE_PASSED" &&
            admittedRepairCompletion(
              workItem.id,
              r3,
              events,
              decisions,
              listArtifacts(runtime, workItem.id),
              conformance.event.contextHash,
            ) !== null
          )
            continue;
        }
        continue;
      }
      if (receipt?.event.tag !== "STAGE_DECISION_RECORDED" || receipt.event.decision.tag !== "ACCEPT") continue;
      const stage = receipt.event.decision.completion.stage;
      const artifact = humanAcceptedStageArtifact(runtime, workItem, stage);
      if (artifact === null || loadArtifactDependencyEdgesForOwners(runtime.database, [artifact.id]).length > 0)
        continue;
      try {
        await withWorkItemOperatorMutation(runtime, workItem.id, async () => {
          await resolveStageConformanceState(runtime, getWorkItem(runtime, workItem.id), stage, true);
        });
      } catch (error) {
        rethrowUnprovedInfrastructureFailure(runtime, error);
        console.error("Order deferred approved stage material settlement", workItem.id, error);
      }
    }
    requireRuntimeInfrastructureSound(runtime);
    await reconcileDeferredOperationCustody(runtime);
    const repositoryRoots = productiveRoots === undefined ? reconciliationRoots : await productiveRoots();
    requireRuntimeInfrastructureSound(runtime);
    // Shutdown has fenced new scheduler-owned work. Do not enter the
    // readiness-independent recovery pass for durable RUNNING history; that
    // history is cold-recovery state, not live effect custody of this stop.
    if (runtime.schedulerStopped) return { result: "NO_WORK", executionTaskId: null, runId: null };
    await settleInterruptedExecutionOwners(
      runtime,
      reconciliationRoots.filter((root) => !repositoryRoots.includes(root)),
    );
    // Consume only committed unconsumed stage entries on ready roots.
    // This is the same wake used by live stage settlement.
    for (const workItem of loadWorkItems(runtime.database)) {
      if (runtime.schedulerStopped) break;
      if (
        !repositoryRoots.includes(workItem.repositoryRoot) ||
        workItem.archived ||
        runtime.operatorMutations.has(workItem.id) ||
        pendingStageSave(runtime, workItem.id) !== null
      )
        continue;
      try {
        await recoverStageContinuation(runtime, workItem.id);
      } catch (error) {
        rethrowUnprovedInfrastructureFailure(runtime, error);
        console.error("Order deferred exact stage entry", workItem.id, error);
      }
    }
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
        if (!recoveryOwnerIsAvailable(runtime, taskId, workItemId, repositoryRoots)) continue;
        attempted.add(taskId);
        try {
          const running = await recoverExactRunningTask(runtime, taskId, workItemId, repositoryRoots);
          if (running === null || !recoveryOwnerIsAvailable(runtime, taskId, workItemId, repositoryRoots)) continue;
          const continuation = await continuationForLiveRunningTask(runtime, running);
          if (continuation === null) continue;
          trackExecutionDrive(runtime, taskId, repositoryRoots, continuation);
          admittedFirstTraversal.add(workItemId);
          if (dispatched === null) dispatched = { executionTaskId: taskId, runId: continuation.id };
        } catch (error) {
          rethrowUnprovedInfrastructureFailure(runtime, error);
          if (error instanceof TypeError && error.message === "RUNNING ExecutionTask has no Run history") throw error;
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
      trackExecutionDrive(runtime, started.task.id, repositoryRoots, started.run);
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

// Manual task START is retired. Signed task admission flows only through the
// automatic scheduler in runCoordinatorTick/startEligibleTask; Resume remains
// the exact task-local recovery path below.
export const recoverInterruptedRuns = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<void> => {
  if (runtime.tickActive) throw new TypeError("TICK_ALREADY_ACTIVE");
  runtime.tickActive = true;
  try {
    requireRuntimeInfrastructureSound(runtime);
    await reconcilePendingArtifactProposals(runtime, repositoryRoots);
    // Settle lost sessions only on reconciled roots. New admissions remain
    // exclusively owned by the readiness-gated coordinator tick.
    requireRuntimeInfrastructureSound(runtime);
    for (const run of loadRunningRuns(runtime.database)) {
      if (run.role !== "STAGE") continue;
      const owner = getWorkItem(runtime, run.workItemId);
      if (repositoryRoots.includes(owner.repositoryRoot)) settleAbandonedStageSession(runtime, run);
    }
    await settleInterruptedExecutionOwners(runtime, repositoryRoots);
    await reconcileDeferredOperationCustody(runtime);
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
    if (executionTaskId === undefined && expected === undefined) {
      const held = await resumeStageContinuation(runtime, workItemId);
      if (held !== null) {
        requestCoalescedRefill(runtime);
        return held;
      }
    }
    const resumed = await withWorkItemOperatorMutation(runtime, workItemId, () =>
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
  if (runtime.tickActive || previous?.inFlight != null) throw new TypeError("TICK_ALREADY_ACTIVE");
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
    if (continuationWake.get(runtime) === state) continuationWake.delete(runtime);
    throw error;
  } finally {
    state.inFlight = null;
  }
  if (continuationWake.get(runtime) === state) armScheduler(runtime, tick);
};

export const stopCoordinatorScheduler = async (runtime: CoordinatorRuntime): Promise<void> => {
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
    for (const controller of runtime.executionGateAborts.values()) controller.abort();
    const stops = await Promise.allSettled(
      [...runtime.activeProviders.keys()].map((runId) => stopActiveProvider(runtime, runId)),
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
    await Promise.all([...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)));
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
  computeSignoffPackage,
  listExecutionTasks,
  observeApprovalArtifacts,
  observeApprovalHistory,
  observeCurrentApproval,
  observeExecutionAuthorityCurrentness,
  observeSignoffPackageArtifacts,
  signoffPackageForWorkItem,
} from "./approval-authority.ts";
export {
  getWorkItem,
  listArtifacts,
} from "./authority.ts";
import { reconcileWorkItemAuthority as reconcileWorkItemAuthorityOwner } from "./authority-reconciliation.ts";
import { reconcileStageAuthority as reconcileStageAuthorityOwner } from "./stage-currentness.ts";
import { reconcileExecutionAuthority as reconcileExecutionAuthorityOwner } from "./execution-actions.ts";
import { requestAcceptanceReanalysis as requestAcceptanceReanalysisOwner } from "./qa-settlement.ts";
export const reconcileWorkItemAuthority = (...args: Parameters<typeof reconcileWorkItemAuthorityOwner>) =>
  wakeAfterStageTransition(args[0], args[1], () => reconcileWorkItemAuthorityOwner(...args));
export const reconcileStageAuthority = (...args: Parameters<typeof reconcileStageAuthorityOwner>) =>
  wakeAfterStageTransition(args[0], args[1], () => reconcileStageAuthorityOwner(...args));
export const reconcileExecutionAuthority = (...args: Parameters<typeof reconcileExecutionAuthorityOwner>) =>
  wakeAfterStageTransition(args[0], args[1], () => reconcileExecutionAuthorityOwner(...args));
export const requestAcceptanceReanalysis = (...args: Parameters<typeof requestAcceptanceReanalysisOwner>) =>
  wakeAfterStageTransition(args[0], args[1], () => requestAcceptanceReanalysisOwner(...args));
export {
  acceptanceObservationCodeForFailure,
  observeCandidateReviewEvents,
} from "./candidate-proof.ts";
export {
  getRun,
  listRunEvents,
  listRuns,
} from "./run.ts";
export { readReferencedEvidence } from "./run-evidence.ts";
export {
  type CoordinatorRuntime,
  createCoordinatorRuntime,
} from "./runtime.ts";

export const signOffWorkItem = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedPackageHash: Sha256,
  approvedBy: string,
): Promise<Approval> => {
  const approval = await commitSignOffWorkItem(runtime, workItemId, expectedPackageHash, approvedBy);
  requestCoalescedRefill(runtime);
  return approval;
};
export {
  adoptArtifactProposal,
  observeProposalAdoptionEligibility,
  readArtifactProposalTarget,
  rejectArtifactProposal,
} from "./proposal-publication.ts";
export {
  startAcceptedConformanceRun,
  startStageRun,
  submitRunInput,
  submitStageDecision,
} from "./stage.ts";
export { observeStageAuthorityCurrentness } from "./stage-currentness.ts";
