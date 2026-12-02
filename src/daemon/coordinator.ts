import {
  type Approval,
  type CandidateReviewEvent,
  type CandidateReviewEventPayload,
  type Sha256,
  type RunEventId,
  CandidateReviewEventSchema,
  type ArtifactRef,
  ArtifactRefSchema,
  ExpectedHashMarkdownWriteSchema,
  ExpectedHashWriteResultSchema,
  type ExpectedHashMarkdownWrite,
  type ExpectedHashWriteResult,
  type ArtifactRefId,
  type ExecutionTaskId,
  type Run,
  type RunId,
  type RunEvent,
  type WorkItem,
  type WorkItemId,
  WorkItemSchema,
} from "../core/contracts.ts";
import { canonicalJson } from "../core/canonical.ts";
import {
  executionBlockerResolved,
  executionResumeIsAllowed,
} from "../core/execution.ts";
import {
  artifactDirectEditIsAllowed,
  candidateFindingDispositions,
  candidateMemberActionIsAdmitted,
  candidateFindingActionIsAdmitted,
  candidateSubmitIsAdmitted,
  deriveAcceptanceDecision,
  linkedSubmission,
  artifactReturnOwner,
  stageRunCancellationIsAdmitted,
  transitionWorkItem,
} from "../core/lifecycle.ts";
import { readArtifactBytes } from "../shell/authority-bytes.ts";
import { workItemSchemaCatalog } from "../core/work-item-source.ts";
import {
  repositoryRootIsAllowed,
} from "../core/governance.ts";
import {
  loadConfiguredProjects,
} from "../shell/project.ts";
import {
  prepareCandidateTestCopy,
  replaceWorkingTreeMarkdown,
} from "../shell/repository.ts";
import {
  newArtifactRefId,
  newCandidateReviewEventId,
  nowIsoDateTime,
  sha256,
  settleStateRootCustody,
} from "../shell/runtime.ts";
import {
  loadRunningRuns,
  loadCandidateReviewEvents,
  blockExecutionTasksForApproval,
  storeCandidateReviewEvent,
  loadWorkItems,
  storeArtifact,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import {
  createCoordinatorRuntime,
  type CoordinatorRuntime,
  withWorkItemOperatorMutation,
} from "./runtime.ts";
import {
  appendRunEvent,
  getRun,
  getRunEvent,
  validatePayloadEvidence,
  listRunEvents,
  listRuns,
  readReferencedEvidence,
  stopActiveProvider,
  updateRun,
} from "./run.ts";
import {
  canonicalTasksForApproval,
  observeCurrentCandidateReview,
  requireCurrentAcceptanceIdentity,
  acceptanceObservationCodeForFailure,
  currentApprovalForWorkItem,
  currentLifecycleArtifacts,
  currentMaterialFresh,
  getArtifact,
  getWorkItem,
  listArtifacts,
  listExecutionTasks,
  reconcileWorkItemAuthority,
  signoffPackageForWorkItem,
  observeSignoffPackageArtifacts,
  signOffWorkItem,
  staleAuthorityOwnerForFailure,
} from "./authority.ts";
import {
  adoptArtifactProposal,
  hasUnresolvedArtifactProposal,
  reconcilePendingArtifactProposals,
  readArtifactProposalTarget,
  rejectArtifactProposal,
  startStageRun,
  submitRunInput,
} from "./stage.ts";
import {
  blockOldApprovalAndReturn,
  activeExecutionRun,
  applyExecutionBlockDecision,
  executionAdmissionHasCapacity,
  executionAggregateBlockDecision,
  loadCandidateCapture,
  continuationForRunningTask,
  executePostSignoffRun,
  markTaskState,
  reconcileInterruptedCandidate,
  runningExecutionTaskLinks,
  runningTaskById,
  startEligibleTask,
  startExactExecutionTask,
  type RunningExecutionTask,
} from "./execution.ts";
import {
  commitWorkItemDocumentation,
  documentationGitStatus,
} from "./work-item-documentation.ts";
import {
  createWorkItemFromSource,
  currentWorkItemSource,
  reconcileWorkItemSources,
  reconcileAcceptanceSource,
  revalidateWorkItemSource,
  saveWorkItemSource,
  saveWorkItemSourceBody,
  sourceDiagnosticForFailure as sourceDiagnosticForSourceFailure,
  setWorkItemArchived,
  updateWorkItemTitle,
  workItemSourceDiagnostics,
} from "./work-item-source.ts";

export const listWorkItems = (
  runtime: CoordinatorRuntime,
  includeArchived = false,
): readonly WorkItem[] =>
  loadWorkItems(runtime.database)
    .filter((workItem) => runtime.config.repositoryRoots.includes(workItem.repositoryRoot))
    .filter((workItem) => includeArchived || !workItem.archived);

export const createWorkItem = (
  runtime: CoordinatorRuntime,
  input: Parameters<typeof createWorkItemFromSource>[1],
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
) => createWorkItemFromSource(runtime, input, repositoryRoots);

export const sourceDiagnosticForFailure = sourceDiagnosticForSourceFailure;
export { staleAuthorityOwnerForFailure };

export const listWorkItemSchemas = () => workItemSchemaCatalog;

export const listProjects = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
) => (await loadConfiguredProjects(repositoryRoots))
  .map((project) => project.manifest);

export const listCurrentLifecycleArtifacts = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<readonly ArtifactRef[]> =>
  currentLifecycleArtifacts(runtime, workItemId);

export const getWorkItemSource = currentWorkItemSource;
export const getWorkItemSourceDiagnostics = workItemSourceDiagnostics;
export const reconcileSources = reconcileWorkItemSources;
export { reconcileAcceptanceSource };
export const saveSource = saveWorkItemSource;
export const saveSourceBody = saveWorkItemSourceBody;
export const updateTitle = updateWorkItemTitle;
export const setArchived = setWorkItemArchived;
export const getDocumentationGitStatus = documentationGitStatus;
export const commitDocumentation = commitWorkItemDocumentation;

// Admission consumes the canonical event payload; ACCEPT membership is server-computed.
type HumanQaPayload = Exclude<CandidateReviewEventPayload, {tag:"OPENED" | "REVIEW_STARTED" | "REVIEW_COMPLETED" | "ACCEPT"}> | Readonly<{tag:"ACCEPT"}>;

export const recordCandidateReviewDecision = (
  runtime: CoordinatorRuntime, workItemId: WorkItemId, approvalId: Approval["id"],
  expectedCandidateHash: Sha256 | null, expectedReviewSequence: number, actor: string,
  payload: HumanQaPayload,
): Promise<CandidateReviewEvent> => withWorkItemOperatorMutation(runtime, workItemId, async () => {
  const identity = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, expectedReviewSequence);
  const proofUnavailable = payload.tag === "REANALYSIS_REQUESTED" && payload.reason === "CANDIDATE_PROOF_UNAVAILABLE";
  const commit = (event: CandidateReviewEvent) => withTransaction(runtime.database, () => {
    const current = requireCurrentAcceptanceIdentity(runtime,workItemId,approvalId,expectedReviewSequence);
    if (canonicalJson(current) !== canonicalJson(identity)) throw new TypeError("Acceptance identity changed before command commit");
    storeCandidateReviewEvent(runtime.database,event);
    if (event.event.tag === "ACCEPT") updateWorkItemLifecycle(runtime.database,workItemId,transitionWorkItem(current.workItem,{tag:"CANDIDATE_ACCEPTED"}));
    if (event.event.tag === "REANALYSIS_REQUESTED") {
      blockExecutionTasksForApproval(runtime.database,approvalId);
      updateWorkItemLifecycle(runtime.database,workItemId,transitionWorkItem(current.workItem,{tag:"EXECUTION_RETURN",owner:"PLAN"}));
    }
    return event;
  });
  const makeEvent = (event: CandidateReviewEventPayload) => CandidateReviewEventSchema.parse({
    id:newCandidateReviewEventId(),approvalId,sequence:expectedReviewSequence+1,occurredAt:nowIsoDateTime(),actor,event
  });
  if (proofUnavailable) {
    if (expectedCandidateHash !== null) throw new TypeError("proof-unavailable reanalysis requires null candidate hash");
    for (let i=0;i<2;i++) {
      try { await observeCurrentCandidateReview(runtime,workItemId,approvalId,expectedReviewSequence); }
      catch (error) {
        if (acceptanceObservationCodeForFailure(error)==="CANDIDATE_PROOF_UNAVAILABLE") continue;
        throw error;
      }
      throw new TypeError("candidate proof is available; reanalysis not admitted");
    }
    return commit(makeEvent(payload));
  }
  const proof=await observeCurrentCandidateReview(runtime,workItemId,approvalId,expectedReviewSequence);
  const round=proof.history.findLast(value=>value.event.tag==="OPENED"||value.event.tag==="REVIEW_COMPLETED");
  if (round===undefined || (round.event.tag!=="OPENED"&&round.event.tag!=="REVIEW_COMPLETED") ||
      expectedCandidateHash!==round.event.candidateHash) throw new TypeError("expected candidate hash changed");
  const members=proof.rounds.get(round.id);
  if(members===undefined) throw new TypeError("current candidate membership unavailable");
  const input={...proof,current:true,coherent:true,mutationConflict:false,currentProof:proof.history,diagnostic:null};
  const decision=deriveAcceptanceDecision(input);
  switch(payload.tag) {
    case "REPORT":
      if(!candidateMemberActionIsAdmitted(input,true,"REPORT",payload.taskId,payload.candidateEventId)) throw new TypeError("report is not admitted");
      break;
    case "SUBMIT":
      if(!candidateSubmitIsAdmitted(input,true,payload.findingIds)) throw new TypeError("submission is not admitted");
      break;
    case "RETEST_FAILED":
      if(!candidateFindingActionIsAdmitted(input,true,"RETEST",payload.findingId)) throw new TypeError("retest is not admitted");
      break;
    case "DISPOSITION":
      if(!candidateFindingActionIsAdmitted(input,true,payload.outcome==="RESOLVED"?"RETEST":"WITHDRAW",payload.findingId)) throw new TypeError("disposition is not admitted");
      if(payload.followupWorkItemId!==null && getWorkItem(runtime,payload.followupWorkItemId).projectId!==identity.workItem.projectId) throw new TypeError("follow-up must belong to the same project");
      break;
    case "REANALYSIS_REQUESTED":
      if(payload.reason!=="NO_OP_CHALLENGE"||decision.tag!=="REANALYSE_NO_OP"||
          decision.findingIds.length!==payload.findingIds.length||!decision.findingIds.every(id=>payload.findingIds.includes(id))) throw new TypeError("no-op reanalysis requires exact outstanding challenge set");
      break;
    case "ACCEPT":
      if(decision.tag!=="ACCEPT") throw new TypeError("candidate acceptance is not admitted");
      break;
  }
  const event=makeEvent(payload.tag==="ACCEPT"?{tag:"ACCEPT",candidateHash:round.event.candidateHash,candidateMembers:members}:payload);
  candidateFindingDispositions([...proof.history,event],proof.rounds,proof.tasks,proof.runs,proof.runEvents);
  if(event.event.tag==="REPORT"||event.event.tag==="RETEST_FAILED") {
    for(const id of event.event.evidence) {
      const evidence=getRunEvent(runtime,id);
      validatePayloadEvidence(runtime,evidence.runId,evidence.event);
    }
  }
  return commit(event);
});

export const prepareAcceptanceTestCopy = (
  runtime: CoordinatorRuntime, workItemId: WorkItemId, approvalId: Approval["id"],
  expectedCandidateHash: Sha256, expectedReviewSequence: number, taskId: ExecutionTaskId, candidateEventId: RunEventId,
): Promise<string> => withWorkItemOperatorMutation(runtime,workItemId,async () => {
  const proof=await observeCurrentCandidateReview(runtime,workItemId,approvalId,expectedReviewSequence);
  const round=proof.history.findLast(value=>value.event.tag==="OPENED"||value.event.tag==="REVIEW_COMPLETED");
  if(round===undefined||(round.event.tag!=="OPENED"&&round.event.tag!=="REVIEW_COMPLETED")||
      round.event.candidateHash!==expectedCandidateHash||
      !candidateMemberActionIsAdmitted({...proof,current:true,coherent:true,mutationConflict:false,currentProof:proof.history,diagnostic:null},true,"PREPARE_TEST_COPY",taskId,candidateEventId)) throw new TypeError("test copy identity or eligibility changed");
  const member=getRunEvent(runtime,candidateEventId);
  if(member.event.tag!=="CANDIDATE_RECORDED") throw new TypeError("test copy requires candidate proof");
  const workItem=requireCurrentAcceptanceIdentity(runtime,workItemId,approvalId,expectedReviewSequence).workItem;
  return prepareCandidateTestCopy(workItem.repositoryRoot,proof.approval.baselineCommit,loadCandidateCapture(runtime,getRunEvent(runtime,member.event.candidateStateEventId)));
});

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
      runtime, running.workItem, running.task, running.approval,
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
    if (await settleContinuationPreparationFailure(runtime, running, error)) return null;
    throw error;
  }
};

const continuationWake = new WeakMap<CoordinatorRuntime, {
  timer: ReturnType<typeof setTimeout> | null;
  pending: boolean;
}>();

const requestCoalescedRefill = (runtime: CoordinatorRuntime): void => {
  if (runtime.schedulerStopped || runtime.schedulerTimer === null) return;
  const state = continuationWake.get(runtime) ?? { timer: null, pending: false };
  state.pending = true;
  continuationWake.set(runtime, state);
  if (state.timer !== null) return;
  const wake = () => {
    state.timer = null;
    if (runtime.schedulerStopped) {
      state.pending = false;
      return;
    }
    if (runtime.tickActive) {
      state.timer = setTimeout(wake, 0);
      return;
    }
    state.pending = false;
    void runCoordinatorTick(runtime).catch((error: unknown) => {
      console.error("Order coalesced execution refill failed", error);
    });
  };
  state.timer = setTimeout(wake, 0);
};

const continuationFailureSuccessor = (
  last: Run,
  events: readonly RunEvent[],
): Readonly<{
  nextRole: "BUILDER" | "REVIEWER" | "REMEDIATOR";
  triggerEventId: RunEventId | null;
}> => {
  const candidate = events.findLast((event) => event.event.tag === "CANDIDATE_STATE_RECORDED");
  if (candidate !== undefined) return { nextRole: "REVIEWER", triggerEventId: candidate.id };
  const failure = events.findLast((event) =>
    event.event.tag === "VALIDATION_FAILED" &&
    (event.event.classification === "TEST_FAILURE" ||
      event.event.classification === "REVIEW_FAILURE" ||
      event.event.classification === "CHANGE_BLOAT"));
  if (failure !== undefined) return { nextRole: "REMEDIATOR", triggerEventId: failure.id };
  if (last.role === "STAGE") throw new TypeError("execution successor cannot follow a STAGE Run");
  return {
    nextRole: last.role,
    triggerEventId: last.role === "BUILDER" ? null : last.triggerEventId,
  };
};

const continuationFailureClassification = (
  error: unknown,
): Readonly<{
  classification: "PRECONDITION_FAILED" | "SPEC_INVALID" | "APPROVAL_STALE";
  returnTo: "R1" | "R2" | "DESIGN" | "PLAN" | "R3" | null;
}> => {
  const staleOwner = staleAuthorityOwnerForFailure(error);
  if (staleOwner !== null) return { classification: "APPROVAL_STALE", returnTo: staleOwner };
  const detail = error instanceof Error ? error.message : String(error);
  if (/signed (?:PLAN|package)|packageHash|not materialized|unknown signed dependency/i.test(detail)) {
    return { classification: "SPEC_INVALID", returnTo: "PLAN" };
  }
  return { classification: "PRECONDITION_FAILED", returnTo: null };
};

const settleContinuationPreparationFailure = async (
  runtime: CoordinatorRuntime,
  running: RunningExecutionTask,
  error: unknown,
): Promise<boolean> => {
  const last = listRuns(runtime, running.workItem.id)
    .filter((run) => run.executionTaskId === running.task.id)
    .sort((left, right) => right.attempt - left.attempt)[0];
  // There is no durable predecessor to carry E44 when a RUNNING link is
  // entirely orphaned. Preserve the existing diagnostic instead of inventing
  // a Run, event, budget charge, or successor.
  if (last === undefined) return false;

  const successor = continuationFailureSuccessor(last, listRunEvents(runtime, last.id));
  const failure = continuationFailureClassification(error);
  const blockDecision = failure.classification === "PRECONDITION_FAILED"
    ? await executionAggregateBlockDecision(runtime, running.approval, {
        [running.task.id]: "BLOCKED",
      })
    : false;

  withTransaction(runtime.database, () => {
    const workItem = getWorkItem(runtime, running.workItem.id);
    const approval = currentApprovalForWorkItem(runtime, workItem.id);
    if (
      approval?.id !== running.approval.id ||
      workItem.stage !== "EXECUTION" ||
      workItem.status !== "ACTIVE"
    ) return;

    const existing = listRunEvents(runtime, last.id).some((event) =>
      event.event.tag === "EXECUTION_CONTINUATION_FAILED" &&
      event.event.nextRole === successor.nextRole &&
      event.event.triggerEventId === successor.triggerEventId &&
      event.event.classification === failure.classification);
    if (!existing) {
      appendRunEvent(runtime, last.id, {
        tag: "EXECUTION_CONTINUATION_FAILED",
        nextRole: successor.nextRole,
        triggerEventId: successor.triggerEventId,
        classification: failure.classification,
        returnTo: failure.returnTo,
        summary: error instanceof Error && error.message.trim().length > 0
          ? error.message
          : "execution successor preparation failed",
        evidence: [],
      });
    }
    if (failure.returnTo !== null) {
      blockOldApprovalAndReturn(runtime, approval, failure.returnTo);
      return;
    }
    markTaskState(runtime, running.task.id, "BLOCKED");
    if (blockDecision) applyExecutionBlockDecision(runtime, workItem.id, approval.id);
  });
  return true;
};

const driveExecutionTask = async (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  repositoryRoots: readonly string[],
): Promise<RunId | null> => {
  let firstRunId: RunId | null = null;
  while (true) {
    // Task-local lookup is the fence: a sibling's Run, failure or cancel can
    // never retarget, complete or interrupt this task's drive.
    const refreshed = await runningTaskById(runtime, taskId);
    if (
      refreshed === null ||
      !repositoryRoots.includes(refreshed.workItem.repositoryRoot)
    ) {
      break;
    }

    const active = activeExecutionRun(runtime, refreshed.task.id);
    if (active !== null) {
      firstRunId ??= active.id;
      await executePostSignoffRun(
        runtime,
        active,
        refreshed.task,
        refreshed.approval,
      );
      continue;
    }

    const continuation = await continuationForLiveRunningTask(runtime, refreshed);
    if (continuation === null) break;
    firstRunId ??= continuation.id;
    await executePostSignoffRun(
      runtime,
      continuation,
      refreshed.task,
      refreshed.approval,
    );
  }
  return firstRunId;
};

const trackExecutionDrive = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  repositoryRoots: readonly string[],
): void => {
  if (runtime.executionDrives.has(taskId)) return;
  const drive = driveExecutionTask(runtime, taskId, repositoryRoots)
    .then(
      () => undefined,
      (error: unknown) => {
        console.error("Order execution task loop failed", error);
        return undefined;
      },
    )
    .finally(() => {
      runtime.executionDrives.delete(taskId);
      requestCoalescedRefill(runtime);
    });
  runtime.executionDrives.set(taskId, drive);
};

export const waitForExecutionDrains = async (
  runtime: CoordinatorRuntime,
): Promise<void> => {
  while (runtime.executionDrives.size > 0) {
    await Promise.all([...runtime.executionDrives.values()]);
  }
};

export const runCoordinatorTick = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<TickResult> => {
  if (runtime.schedulerStopped) throw new TypeError("SCHEDULER_STOPPED");
  if (runtime.tickActive) throw new TypeError("TICK_ALREADY_ACTIVE");
  runtime.tickActive = true;
  try {
    await reconcilePendingArtifactProposals(runtime);
    let dispatched: Readonly<{
      executionTaskId: ExecutionTaskId;
      runId: RunId;
    }> | null = null;

    // Re-admit already RUNNING tasks to a transient drive. The decision pass
    // never awaits a provider turn; it only resolves the exact continuation
    // Run identity for dispatch acknowledgement.
    for (const running of await runningExecutionTaskLinks(runtime)) {
      if (!repositoryRoots.includes(running.workItem.repositoryRoot)) continue;
      const active = activeExecutionRun(runtime, running.task.id);
      const alreadyDriven = runtime.executionDrives.has(running.task.id);
      if (active === null && !alreadyDriven) {
        const continuation = await continuationForLiveRunningTask(runtime, running);
        if (continuation === null) continue;
        if (dispatched === null) {
          dispatched = {
            executionTaskId: running.task.id,
            runId: continuation.id,
          };
        }
      }
      trackExecutionDrive(runtime, running.task.id, repositoryRoots);
    }

    // First traversal admits at most one eligible task per WorkItem, so a
    // single plan cannot monopolise the bounded slots. Only when that fair
    // traversal is exhausted do spare slots fill by repeated traversal.
    const admittedFirstTraversal = new Set<WorkItemId>();
    let firstTraversal = true;
    while (executionAdmissionHasCapacity(runtime)) {
      const started = await startEligibleTask(
        runtime,
        repositoryRoots,
        firstTraversal ? admittedFirstTraversal : new Set<WorkItemId>(),
      );
      if (started === null) {
        if (firstTraversal) {
          firstTraversal = false;
          continue;
        }
        break;
      }
      if (firstTraversal) admittedFirstTraversal.add(started.workItem.id);
      trackExecutionDrive(runtime, started.task.id, repositoryRoots);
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
  } finally {
    runtime.tickActive = false;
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
    );
    return started.run;
  } finally {
    runtime.tickActive = false;
  }
};

export const startCurrentExecutionTask = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId: ExecutionTaskId,
): Promise<Run> =>
  withWorkItemOperatorMutation(
    runtime,
    workItemId,
    () => startCurrentExecutionTaskUnlocked(runtime, workItemId, executionTaskId),
  );

export const recoverInterruptedRuns = async (
  runtime: CoordinatorRuntime,
): Promise<void> => {
  await reconcilePendingArtifactProposals(runtime);
  const running = loadRunningRuns(runtime.database);
  for (const run of running) {
    if (hasUnresolvedArtifactProposal(runtime, run.id)) continue;
    if (await reconcileInterruptedCandidate(runtime, run)) continue;
    withTransaction(runtime.database, () => {
      updateRun(runtime, run.id, {
        status: "FAILED",
        terminalClassification: "COORDINATOR_INTERRUPTED",
        endedAt: nowIsoDateTime(),
        providerSessionId: null,
      });
    });
  }
};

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
    throw new TypeError("STAGE Run is not cancellable while a proposal owns attention");
  }
  const approval = currentApprovalForWorkItem(runtime, run.workItemId);
  const cancelled = withTransaction(runtime.database, () => {
    const current = getRun(runtime, run.id);
    if (current.status !== "RUNNING" && current.status !== "WAITING_FOR_INPUT") {
      throw new TypeError("Run stopped being cancellable before Cancel commit");
    }
    if (current.role === "STAGE" && !stageRunCancellationIsAdmitted(current, listRunEvents(runtime, current.id))) {
      throw new TypeError("STAGE Run proposal state changed before Cancel commit");
    }
    return updateRun(runtime, current.id, {
      status: "CANCELLED",
      endedAt: nowIsoDateTime(),
      providerSessionId: null,
    });
  });
  // Cancellation wins the durable race first. Only after the winning Run
  // state is committed may provider/session interruption begin.
  const active = runtime.activeProviders.get(run.id);
  if (active !== undefined) {
    await active.server.client.session
      .interrupt({ sessionID: active.sessionId, resume: false })
      .catch(() => undefined);
  }
  await stopActiveProvider(runtime, run.id);
  if (run.executionTaskId !== null) {
    await runtime.executionDrives.get(run.executionTaskId)?.catch(() => undefined);
    const currentApproval = currentApprovalForWorkItem(runtime, run.workItemId);
    const blockDecision = currentApproval === null
      ? false
      : await executionAggregateBlockDecision(runtime, currentApproval, {
          [run.executionTaskId]: "BLOCKED",
        });
    withTransaction(runtime.database, () => {
      const current = getRun(runtime, run.id);
      if (current.status !== "CANCELLED") return;
      markTaskState(runtime, current.executionTaskId!, "BLOCKED");
      if (blockDecision && currentApproval !== null) {
        applyExecutionBlockDecision(runtime, current.workItemId, currentApproval.id);
      }
    });
  }
  return cancelled;
};

export const cancelRun = (
  runtime: CoordinatorRuntime,
  runId: RunId,
): Promise<Run> => {
  const run = getRun(runtime, runId);
  return withWorkItemOperatorMutation(
    runtime,
    run.workItemId,
    () => cancelRunUnlocked(runtime, runId),
  );
};

const activeRunForTask = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId: ExecutionTaskId,
): boolean =>
  listRuns(runtime, workItemId).some((run) =>
    run.executionTaskId === executionTaskId &&
    (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT"));

const resumeWorkItemUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId?: ExecutionTaskId,
): Promise<WorkItem> => {
  const stored = getWorkItem(runtime, workItemId);
  const workItem = stored.stage === "EXECUTION"
    ? stored
    : (await revalidateWorkItemSource(runtime, workItemId)).workItem;
  if (workItem.status !== "BLOCKED") {
    throw new TypeError("WorkItem is not blocked");
  }

  if (workItem.stage !== "EXECUTION") {
    if (executionTaskId !== undefined) {
      throw new TypeError("non-execution Resume cannot select an execution task");
    }
    if (listRuns(runtime, workItem.id).some((run) =>
      run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT"
    )) {
      throw new TypeError("WorkItem cannot resume while a Run is active");
    }
    return withTransaction(runtime.database, () => {
      const current = getWorkItem(runtime, workItem.id);
      if (listRuns(runtime, current.id).some((run) =>
        run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT"
      )) {
        throw new TypeError("a Run became active before Resume commit");
      }
      const transition = transitionWorkItem(current, {
        tag: "RESUME_CURRENT_OWNER",
      });
      updateWorkItemLifecycle(runtime.database, current.id, transition);
      return getWorkItem(runtime, current.id);
    });
  }

  // EXECUTION / BLOCKED never infers a task from ordering: identity must be
  // exact, current and actually blocked. Siblings remain independently owned.
  if (executionTaskId === undefined) {
    throw new TypeError("execution Resume requires an exact execution task identity");
  }
  if (activeRunForTask(runtime, workItem.id, executionTaskId)) {
    throw new TypeError("selected execution task has an active Run");
  }
  const approval = currentApprovalForWorkItem(runtime, workItem.id);
  if (approval === null) throw new TypeError("blocked execution has no Approval");
  const tasks = await canonicalTasksForApproval(runtime, approval);
  const task = tasks.find((candidate) => candidate.id === executionTaskId);
  if (task === undefined) {
    throw new TypeError("execution task does not belong to the current Approval");
  }
  if (task.approvalId !== approval.id || approval.workItemId !== workItem.id) {
    throw new TypeError("execution task identity is unresolved for this Approval");
  }
  if (task.state !== "BLOCKED") {
    throw new TypeError("selected execution task is not blocked");
  }
  const currentMaterial = await currentMaterialFresh(runtime, approval);
  const blockerResolved = executionBlockerResolved({
    taskId: task.id,
    history: listRuns(runtime, workItem.id),
    materialFresh: currentMaterial,
  });
  if (!executionResumeIsAllowed({
    workItemStatus: workItem.status,
    taskState: task.state,
    approvalCurrent: currentMaterial,
    blockerResolved,
  })) {
    throw new TypeError("execution resume preconditions are not satisfied");
  }

  return withTransaction(runtime.database, () => {
    const current = getWorkItem(runtime, workItem.id);
    if (activeRunForTask(runtime, current.id, task.id)) {
      throw new TypeError("selected execution task became active before Resume commit");
    }
    const transition = transitionWorkItem(current, {
      tag: "RESUME_CURRENT_OWNER",
    });
    const history=loadCandidateReviewEvents(runtime.database,approval.id);
    const runs=listRuns(runtime,current.id);
    const last=runs.filter(run=>run.executionTaskId===task.id).sort((left,right)=>right.attempt-left.attempt)[0];
    const qa=last!==undefined&&history.length>0&&linkedSubmission(last,runs,runs.flatMap(run=>listRunEvents(runtime,run.id)),history)!==null;
    markTaskState(runtime, task.id, qa?"RUNNING":"TODO");
    updateWorkItemLifecycle(runtime.database, current.id, transition);
    return getWorkItem(runtime, current.id);
  });
};

export const resumeWorkItem = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId?: ExecutionTaskId,
): Promise<WorkItem> => (async () => {
  const resumed = await withWorkItemOperatorMutation(
    runtime,
    workItemId,
    () => resumeWorkItemUnlocked(runtime, workItemId, executionTaskId),
  );
  requestCoalescedRefill(runtime);
  return resumed;
})();

export const schedulerIntervalMillis = 3_600_000;

export type CoordinatorTick = () => Promise<TickResult>;

const defaultCoordinatorTick = (
  runtime: CoordinatorRuntime,
): CoordinatorTick => () => runCoordinatorTick(runtime);

export const armScheduler = (
  runtime: CoordinatorRuntime,
  tick: CoordinatorTick = defaultCoordinatorTick(runtime),
): void => {
  if (runtime.schedulerStopped || runtime.schedulerTimer !== null) return;
  runtime.schedulerTimer = setTimeout(() => {
    runtime.schedulerTimer = null;
    if (runtime.schedulerStopped) return;
    const run = runtime.tickActive
      ? Promise.resolve()
      : tick().then(() => undefined, () => undefined);
    void run.finally(() => armScheduler(runtime, tick));
  }, schedulerIntervalMillis);
};

export const startCoordinatorScheduler = async (
  runtime: CoordinatorRuntime,
  tick: CoordinatorTick = defaultCoordinatorTick(runtime),
  initialTick: CoordinatorTick = tick,
): Promise<void> => {
  runtime.schedulerStopped = false;
  await recoverInterruptedRuns(runtime);
  await initialTick();
  armScheduler(runtime, tick);
};

export const stopCoordinatorScheduler = async (
  runtime: CoordinatorRuntime,
): Promise<void> => {
  runtime.schedulerStopped = true;
  if (runtime.schedulerTimer !== null) {
    clearTimeout(runtime.schedulerTimer);
    runtime.schedulerTimer = null;
  }
  for (const runId of [...runtime.activeProviders.keys()]) {
    await stopActiveProvider(runtime, runId);
  }
  await Promise.all(
    [...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)),
  );
  await waitForExecutionDrains(runtime);
  await settleStateRootCustody(runtime.stateRoot);
};

export const readArtifactContent = async (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
): Promise<Uint8Array> => {
  const artifact = getArtifact(runtime, artifactRefId);
  const workItem = getWorkItem(runtime, artifact.workItemId);
  return readArtifactBytes(runtime.stateRoot,workItem.repositoryRoot,artifact);
};

const saveArtifactContentUnlocked = async (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
  input: ExpectedHashMarkdownWrite,
): Promise<ExpectedHashWriteResult> => {
  const command = ExpectedHashMarkdownWriteSchema.parse(input);
  const artifact = getArtifact(runtime, artifactRefId);
  const validated = await revalidateWorkItemSource(runtime, artifact.workItemId);
  const workItem = validated.workItem;

  if (
    listRuns(runtime, workItem.id)
      .some((run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT")
  ) {
    throw new TypeError("lifecycle Markdown cannot change while a Run is active");
  }
  if (workItem.stage === "EXECUTION" || workItem.stage === "COMPLETE") {
    throw new TypeError("lifecycle Markdown is read-only in EXECUTION/COMPLETE");
  }
  if (!artifactDirectEditIsAllowed(workItem, artifact)) {
    throw new TypeError("ArtifactRef is not directly editable in the current WorkItem state");
  }
  const owner = artifactReturnOwner(artifact);
  if (command.expectedSha256 !== artifact.sha256) {
    return ExpectedHashWriteResultSchema.parse({
      tag: "STALE",
      currentSha256: artifact.sha256,
    });
  }

  const result = replaceWorkingTreeMarkdown(
    workItem.repositoryRoot,
    artifact.repositoryPath,
    command.expectedSha256,
    command.markdown,
  );
  if (result.tag === "STALE") return result;

  const nextArtifact = ArtifactRefSchema.parse({
    ...artifact,
    id: newArtifactRefId(),
    sha256: result.sha256,
    gitCommit: null,
  });
  withTransaction(runtime.database, () => {
    const current = getWorkItem(runtime, workItem.id);
    if (
      listRuns(runtime, current.id)
        .some((run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT")
    ) {
      throw new TypeError("a Run became active before lifecycle Markdown commit");
    }
    const transition = transitionWorkItem(current, {
      tag: "LIFECYCLE_ARTIFACT_CHANGED",
      owner,
    });
    storeArtifact(runtime.database, nextArtifact);
    updateWorkItemLifecycle(runtime.database, current.id, transition);
  });
  return result;
};

export const saveArtifactContent = (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
  input: ExpectedHashMarkdownWrite,
): Promise<ExpectedHashWriteResult> => {
  const artifact = getArtifact(runtime, artifactRefId);
  return withWorkItemOperatorMutation(
    runtime,
    artifact.workItemId,
    () => saveArtifactContentUnlocked(runtime, artifactRefId, input),
  );
};

export { createCoordinatorRuntime, type CoordinatorRuntime } from "./runtime.ts";
export {
  getRun,
  listRunEvents,
  listRuns,
  readReferencedEvidence,
} from "./run.ts";
export {
  computeSignoffPackage,
  getWorkItem,
  listArtifacts,
  listExecutionTasks,
  observeCurrentApproval,
  observeApprovalHistory,
  observeApprovalArtifacts,
  observeCandidateReviewEvents,
  acceptanceObservationCodeForFailure,
  reconcileWorkItemAuthority,
  signoffPackageForWorkItem,
  observeSignoffPackageArtifacts,
  signOffWorkItem,
} from "./authority.ts";
export {
  adoptArtifactProposal,
  readArtifactProposalTarget,
  rejectArtifactProposal,
  startStageRun,
  submitRunInput,
} from "./stage.ts";
