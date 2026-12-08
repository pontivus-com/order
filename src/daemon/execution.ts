import {
  type Approval,
  type ApprovalId,
  type CandidateReviewEvent,
  type CandidateReviewEventId,
  CandidateReviewEventSchema,
  CandidateMembersSchema,
  type EvidenceRef,
  type ExecutionTask,
  type ExecutionTaskId,
  type GateId,
  type InstructionMethod,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  type RunId,
  type RunRole,
  type RepositoryPath,
  RunSchema,
  ProviderSubmissionSchema,
  type Sha256,
  type ValidationStage,
  type WorkItem,
  type WorkItemId,
} from "../core/contracts.ts";
import {
  canonicalJson,
} from "../core/canonical.ts";
import {
  modelSelectionForMethods,
  renderInstructionMethod,
  resolveTaskInstructionMethods,
} from "../core/agent-instructions.ts";
import { workItemKindForSchema } from "../core/work-item-source.ts";
import { readAgentInstructionsState } from "../shell/agent-instructions-config.ts";
import {
  aggregateTaskCompletion,
  entitledExecutionContinuation,
  executionRecoveryBudgetIsExhausted,
  executionAggregateIsBlocked,
  builderCheckpointRequestForTurn,
  decideOperationalRecovery,
  executionCapacityAvailable,
  executionTaskIsEligible,
  isPostSignoffRole,
  providerEventIsAdmitted,
  reviewerProviderTurnIsAdmitted,
  semanticRepairIsAllowed,
} from "../core/execution.ts";
import {
  candidateSubmissionEvents,
  initialCandidateMembers,
  admittedCandidateMember,
  candidateMembershipCanonicalJson,
  reconstructCandidateRounds,
  verifyCandidateRoundHashes,
  candidateFindingDispositions,
  linkedSubmission,
  routeApprovalStale,
  routeValidationFailure,
  executionTaskActionIsAdmitted,
  transitionWorkItem,
} from "../core/lifecycle.ts";
import {
  type CandidateCapture,
  captureCandidate,
  createFreshCheckout,
  replayAndVerifyCandidate,
  resolveHeadCommit,
  proveRepositoryRoot,
} from "../shell/repository.ts";
import {
  admitProductiveOpenCode,
  type ProviderOutputProjection,
  providerOutputProjectionForRole,
  productiveInvocationFailure,
  productiveInvocationFailureClassification,
  runOpenCodeTurn,
  stopOpenCodeServer,
} from "../shell/opencode.ts";
import {
  byteEqual,
  newCandidateReviewEventId,
  newRunId,
  nowIsoDateTime,
  observeRunEvidenceBytes,
  sha256,
  sha256Text,
  workspacePathForRun,
} from "../shell/runtime.ts";
import {
  blockExecutionTasksForApproval,
  loadApprovals,
  loadCandidateReviewEvents,
  loadExecutionTaskOwners,
  loadTaskStatesForApproval,
  loadRunningExecutionTaskLinks,
  loadRunningRunForExecutionTask,
  loadRunsForExecutionTask,
  reconstructExecutionTask,
  setExecutionTaskState,
  storeCandidateReviewEvent,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import { latchRuntimeInfrastructureFault, rethrowUnprovedInfrastructureFailure, type ActiveProvider, type CoordinatorRuntime, withWorkItemOperatorMutation } from "./runtime.ts";
import {
  appendRunEvent,
  createAgentActivityRecorder,
  createInvocationEvidenceSink,
  persistRunFailure,
  runFailurePayload,
  findTaskInstructionBindingRoot,
  legacyReferenceSelection,
  readInstructionBindingRoot,
  getRun,
  getRunEvent,
  hasInstructionBinding,
  insertRun,
  instructionBindingEvidenceForRun,
  latestProviderDiagnosticEvidence,
  listRunEvents,
  listRuns,
  nextAttempt,
  originalInstructionApprovalId,
  persistProviderEvents,
  confirmProviderResultEvidence,
  offeredProviderEvidence,
  readConfirmedProviderTurnEvidence,
  readEvidenceRef,
  readRequiredTextEvidence,
  renderRequiredEventEvidence,
  renderRequiredQaEvidence,
  type RetainedModelSelection,
  recordInstructionBinding,
  recordInstructionBindingReference,
  recordProviderDiagnostics,
  renderArtifacts,
  resolveBoundInstructionMethod,
  resolveRetainedModelForRun,
  stopActiveProvider,
  runAcceptsFinalization,
  updateRun,
  writeRunEvidence,
} from "./run.ts";
import {
  approvalChangedOwners,
  approvalClosure,
  currentMaterialFresh,
  currentApprovalForWorkItem,
  approvalContext,
  approvalContextForRun,
  signedContextUsesV4,
  observeCurrentCandidateReview,
  queuedCandidateReviewMember,
  prepareQueuedCandidateReviewContext,
  requireCurrentAcceptanceIdentity,
  candidateReviewObservationBlocksAdmission,
  canonicalTasksForApproval,
  getApproval,
  getWorkItem,
  signedPlanBytes,
  verifyApprovalClosureBytes,
  staleAuthorityOwnerForFailure,
  signedTaskSpecificationFailure,
  verifyInitialSignedTaskSpecification,
  type ResolvedContext,
} from "./authority.ts";
import {
  validationFailure,
  type PendingValidationFailure,
  appendValidationPassed,
  forecastVariancePaths,
  preflightExecutionRun,
  runCheckpointGate,
  runRequiredGates,
  validateChangedPaths,
  validationStages,
} from "./validation.ts";

export const executionPrompt = async (
  workItem: WorkItem,
  role: Exclude<RunRole, "STAGE">,
  task: ExecutionTask,
  context: ResolvedContext,
  failure?: RunEvent,
  reviewerInputs?: string,
  stateRoot?: string,
  method: InstructionMethod | null = null,
): Promise<string> => {
  const roleInstruction =
    role === "BUILDER"
      ? "Before editing, inspect the signed task against the fresh baseline. If the required outcome is already satisfied, make no edits and emit TASK_ALREADY_SATISFIED with a concise factual summary. Otherwise implement exactly the signed task and do not emit TASK_ALREADY_SATISFIED. Stay within signed scope/exclusions; changeSurface is the reviewed physical forecast, not permission to avoid a minimum same-layer split required by the signed design. Preserve declared module responsibilities. At every P7-defined architecture feedback checkpoint, emit GATE_CHECKPOINT_REQUESTED with the applicable signed gateId as the terminal action of the turn. The coordinator executes the gate; continue only from its GATE_PASSED/GATE_FAILED result in this same Run/session. Do not use shell/execute for checkpoints and do not redesign."
      : role === "REVIEWER"
        ? "Independently review the replayed candidate against the signed task and resolved authority. Compare the exact actual changed paths with the signed changeSurface forecast. Any unforecast production path is acceptable only when it is the minimum same-layer physical decomposition needed to preserve an already-resolved responsibility/effect boundary with no semantic-owner, public-contract, state, dependency, validation-contract or behavior change; otherwise fail. Explicitly check module cohesion/decomposition and minimum change. File length alone is not the criterion. Do not edit. If V4 semantics fail, emit REVIEW_FAILED. If V4 semantics pass, emit REVIEW_PASSED with minimumChange=MINIMUM_SUFFICIENT and minimumChangeSummary=null when no removable surface exists, or minimumChange=CHANGE_BLOAT with a non-empty minimumChangeSummary identifying the removable surface when the candidate is semantically correct but unnecessarily large."
        : "Correct only the proven triggering failure in the replayed candidate. Preserve declared module responsibilities and do not broaden scope.";
  const { state: _mutableState, ...immutableTask } = task;
  const prompt = [
    `Order execution role: ${role}`,
    roleInstruction,
    role === "BUILDER" && task.gateIds.length > 0
      ? `Signed checkpoint gates admitted for this task: ${canonicalJson(task.gateIds)}. Request at most one as the terminal action of a turn.`
      : "",
    "Return only a JSON array of canonical provider-emittable RunEventPayload values for this role.",
    `ExecutionTask: ${canonicalJson(context.qa === undefined && !signedContextUsesV4(context.artifacts) ? task : immutableTask)}`,
    context.qa === undefined ? "" : [
      "Exact QA correction trigger: " + context.qa.triggerEventId,
      "Immutable submitted QA events (original report and any preceding failed retest; historical observations are not automatically current evidence):",
      canonicalJson(context.qa.events),
      role === "REVIEWER"
        ? "Independently assess every submitted finding exactly once in qaAssessments with verdict, rationale and verified evidence. PASS requires all findings SATISFIED or NOT_REPRODUCED and the ordinary V4 review to pass. Route UPSTREAM findings to BLOCKED_FOR_REANALYSIS, FAIL_REPAIRABLE to REVIEW_FAILURE unless upstream is required. Ordinary V4 may fail an independent obligation even if all findings pass. Do not edit or issue human disposition."
        : "Correct only the proven triggering failure and retain exact submitted finding context; do not issue reviewer assessment or human disposition.",
    ].join("\n"),
    failure === undefined ? "" : `Triggering failure: ${canonicalJson(failure)}`,
    reviewerInputs ?? "",
    "Resolved canonical sources:",
    await renderArtifacts(workItem, context.promptArtifacts ?? context.artifacts, stateRoot),
  ].filter((value) => value.length > 0).join("\n\n");
  return method === null
    ? prompt
    : `${prompt}\n\n${renderInstructionMethod(method)}`;
};

/** Read only the retained model selection for an execution Run/turn (D06.2). */
const retainedModelForExecutionTurn = (
  runtime: CoordinatorRuntime,
  run: Run,
  workItem: WorkItem,
  approvalId: ApprovalId | null,
  context: ResolvedContext,
): RetainedModelSelection | null =>
  resolveRetainedModelForRun(runtime, run, approvalId, {
    kind: workItemKindForSchema(workItem.schemaId),
    stage: "EXECUTION",
    role: run.role as Exclude<RunRole, "STAGE">,
    qa: context.qa !== undefined,
  });

/** Resolve the immutable retained method for an execution Run/turn, if governed. */
const boundMethodForExecutionRun = (
  runtime: CoordinatorRuntime,
  run: Run,
  workItem: WorkItem,
  task: ExecutionTask,
  context: ResolvedContext,
): InstructionMethod | null => {
  if (!hasInstructionBinding(runtime, run)) return null;
  return resolveBoundInstructionMethod(runtime, run, task.approvalId, {
    kind: workItemKindForSchema(workItem.schemaId),
    stage: "EXECUTION",
    role: run.role as Exclude<RunRole, "STAGE">,
    qa: context.qa !== undefined,
  });
};

export const workspaceForRun = (
  runtime: CoordinatorRuntime,
  runId: RunId,
): string => workspacePathForRun(runtime.stateRoot, runId);

export const getCandidateEvent = (
  runtime: CoordinatorRuntime,
  eventId: RunEventId,
): RunEvent => {
  const event = getRunEvent(runtime, eventId);
  if (event.event.tag !== "CANDIDATE_STATE_RECORDED") {
    throw new TypeError("Run trigger does not identify a candidate state");
  }
  return event;
};

const assertEarlierExecutionOwner = (
  runtime: CoordinatorRuntime, run: Run, approval: Approval, owner: Run,
): void => {
  if (owner.workItemId !== run.workItemId || owner.executionTaskId !== run.executionTaskId ||
      owner.baselineCommit !== approval.baselineCommit || owner.attempt >= run.attempt ||
      owner.stage !== "EXECUTION" || originalInstructionApprovalId(runtime, owner) !== approval.id) {
    throw new TypeError("execution causal event belongs to another admitted task or Approval");
  }
};

const assertExecutionRunIdentity = (
  run: Run,
  task: ExecutionTask,
  approval: Approval,
): void => {
  if (run.workItemId !== approval.workItemId || run.executionTaskId !== task.id ||
      task.approvalId !== approval.id || run.baselineCommit !== approval.baselineCommit) {
    throw new TypeError("execution Run, task and Approval identities do not match");
  }
};

const assertCandidateStateOwner = (
  runtime: CoordinatorRuntime, run: Run, approval: Approval, event: RunEvent,
): RunEvent => {
  const owner = getRun(runtime, event.runId);
  assertEarlierExecutionOwner(runtime, run, approval, owner);
  const candidates = listRunEvents(runtime, owner.id).filter(value => value.event.tag === "CANDIDATE_STATE_RECORDED");
  if (event.event.tag !== "CANDIDATE_STATE_RECORDED" ||
      (owner.role !== "BUILDER" && owner.role !== "REMEDIATOR") ||
      owner.status !== "COMPLETED" || owner.terminalClassification !== null ||
      candidates.length !== 1 || candidates[0]!.id !== event.id) {
    throw new TypeError("execution candidate state is not the admitted earlier terminal result");
  }
  return event;
};

const reviewerCandidateForRun = (runtime: CoordinatorRuntime, run: Run, approval: Approval): RunEvent => {
  if (run.triggerEventId === null || run.role !== "REVIEWER") throw new TypeError("REVIEWER requires exact trigger");
  const trigger = getRunEvent(runtime, run.triggerEventId);
  if (trigger.event.tag === "CANDIDATE_STATE_RECORDED") return assertCandidateStateOwner(runtime, run, approval, trigger);
  if (trigger.event.tag !== "CANDIDATE_RECORDED") throw new TypeError("Run trigger does not identify a candidate state");
  const history = loadCandidateReviewEvents(runtime.database, approval.id);
  const starts = history.filter(value => value.event.tag === "REVIEW_STARTED" && value.event.runId === run.id);
  const start = starts[0];
  if (starts.length !== 1 || start?.event.tag !== "REVIEW_STARTED") throw new TypeError("candidate replay requires exact QA admission");
  const input = candidateSubmissionEvents(approval.id, history, start.event.submissionId);
  const prior = getRun(runtime, trigger.runId);
  assertEarlierExecutionOwner(runtime, run, approval, prior);
  if (prior.role !== "REVIEWER" || prior.status !== "COMPLETED" || prior.terminalClassification !== "CANDIDATE_DONE" ||
      prior.workItemId !== run.workItemId || prior.executionTaskId !== run.executionTaskId ||
      prior.baselineCommit !== run.baselineCommit || prior.attempt >= run.attempt ||
      input.some(value => value.event.tag === "REPORT" && value.event.taskId !== run.executionTaskId)) {
    throw new TypeError("QA replay trigger has foreign candidate lineage");
  }
  const candidate = getCandidateEvent(runtime, trigger.event.candidateStateEventId);
  return assertCandidateStateOwner(runtime, prior, approval, candidate);
};

export const candidateForRun = (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
): RunEvent | null => {
  if (run.role === "BUILDER") return null;
  if (run.triggerEventId === null) {
    throw new TypeError("post-builder Run requires a triggerEventId");
  }
  if (run.role === "REVIEWER") return reviewerCandidateForRun(runtime, run, approval);

  const failure = getRunEvent(runtime, run.triggerEventId);
  const failureRun = getRun(runtime, failure.runId);
  assertEarlierExecutionOwner(runtime, run, approval, failureRun);
  const failures = listRunEvents(runtime, failureRun.id).filter(event => event.event.tag === "VALIDATION_FAILED");
  if (failureRun.role !== "REVIEWER" || failureRun.triggerEventId === null ||
      (failureRun.status !== "FAILED" && failureRun.status !== "BLOCKED") ||
      failure.event.tag !== "VALIDATION_FAILED" || failures.length !== 1 || failures[0]!.id !== failure.id ||
      failureRun.terminalClassification !== failure.event.classification ||
      !["TEST_FAILURE", "REVIEW_FAILURE", "CHANGE_BLOAT"].includes(failure.event.classification)) {
    throw new TypeError("REMEDIATOR failure lineage does not resolve to the admitted REVIEWER failure");
  }
  return reviewerCandidateForRun(runtime, failureRun, approval);
};

export const loadCandidateCapture = (
  runtime: CoordinatorRuntime,
  event: RunEvent,
): CandidateCapture => {
  if (event.event.tag !== "CANDIDATE_STATE_RECORDED") {
    throw new TypeError("expected candidate-state event");
  }
  return {
    patch: readEvidenceRef(runtime, event.runId, event.event.patch),
    patchSha256: event.event.patch.sha256,
    changedPaths: event.event.changedPaths,
  };
};

type MutatingControlOutcome = Readonly<
  | { tag: "REFUSE"; detail: string }
  | { tag: "NONE" }
  | { tag: "CHECKPOINT"; gateId: GateId }
  | { tag: "BLOCK" }
  | { tag: "NO_OP" }
>;

/**
 * Whole-batch, mutually exclusive controlling-outcome admission for a mutating
 * provider turn. This composes the canonical core role/schema admission with
 * the signed task's gate membership. The decision is made before any provider
 * event persistence, gate launch or terminal/candidate effect: a valid-shaped
 * but contradictory or foreign batch is refused as a whole, never partially
 * settled by later event selection. Provider invocation success is not effect
 * authority. The checkpoint decision delegates to the core shared policy so
 * prompt projection and machine admission use one admitted gate membership.
 */
const admitMutatingControl = (
  role: Exclude<RunRole, "STAGE">,
  payloads: readonly RunEventPayload[],
  task: ExecutionTask,
  context: ProviderOutputProjection["context"],
): MutatingControlOutcome => {
  for (const payload of payloads) {
    if (!providerEventIsAdmitted(role, payload, context)) {
      return { tag: "REFUSE", detail: `provider output ${payload.tag} is not admitted for ${role}` };
    }
  }
  // The core shared policy already refuses duplicate/contradictory controlling
  // actions for the whole batch, including when no checkpoint was requested.
  let checkpoint: ReturnType<typeof builderCheckpointRequestForTurn> = null;
  try {
    checkpoint = builderCheckpointRequestForTurn(role, payloads);
  } catch (error) {
    return { tag: "REFUSE", detail: error instanceof Error ? error.message : String(error) };
  }
  if (checkpoint !== null) {
    if (!task.gateIds.includes(checkpoint.gateId)) {
      return { tag: "REFUSE", detail: `BUILDER requested unsigned checkpoint gate ${checkpoint.gateId}` };
    }
    return { tag: "CHECKPOINT", gateId: checkpoint.gateId };
  }
  const blocks = payloads.filter((payload) => payload.tag === "STAGE_BLOCKED");
  const noOps = payloads.filter((payload) => payload.tag === "TASK_ALREADY_SATISFIED");
  if (blocks.length === 1) return { tag: "BLOCK" };
  if (noOps.length === 1) {
    if (role !== "BUILDER") {
      return { tag: "REFUSE", detail: "TASK_ALREADY_SATISFIED requires a BUILDER turn" };
    }
    return { tag: "NO_OP" };
  }
  return { tag: "NONE" };
};

type ReviewerControlOutcome = Readonly<
  | { tag: "REFUSE"; detail: string }
  | { tag: "FAIL" }
  | { tag: "PASS" }
>;

/**
 * Whole-batch admission for an independent or QA-linked REVIEWER turn: exactly
 * one verdict, the canonical QA assessment membership, and no foreign branch.
 * The shared core whole-batch owner remains the sole verdict/assessment
 * authority; this gate only makes its refusal precede persistence and
 * validation effects.
 */
const admitReviewerControl = (
  payloads: readonly RunEventPayload[],
  submitted: readonly CandidateReviewEventId[] | null,
  context: ProviderOutputProjection["context"],
): ReviewerControlOutcome => {
  for (const payload of payloads) {
    if (!providerEventIsAdmitted("REVIEWER", payload, context)) {
      return { tag: "REFUSE", detail: `provider output ${payload.tag} is not admitted for REVIEWER` };
    }
  }
  if (!reviewerProviderTurnIsAdmitted(payloads, submitted)) {
    return { tag: "REFUSE", detail: "REVIEWER batch is not an admitted verdict set" };
  }
  const verdict = payloads.find(
    (payload) => payload.tag === "REVIEW_PASSED" || payload.tag === "REVIEW_FAILED");
  return verdict?.tag === "REVIEW_FAILED" ? { tag: "FAIL" } : { tag: "PASS" };
};

export const markTaskState = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  state: ExecutionTask["state"],
): void => {
  setExecutionTaskState(runtime.database, taskId, state);
};

const persistExecutionProviderEvents = (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  payloads: readonly RunEventPayload[],
  confirmTurn: () => readonly EvidenceRef[],
): readonly RunEvent[] | null =>
  withTransaction(runtime.database, () => {
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return null;
    const current = getRun(runtime, run.id);
    if (current.status !== "RUNNING") {
      throw new TypeError(
        `execution Run cannot accept provider result from status ${current.status}`,
      );
    }
    confirmTurn();
    return persistProviderEvents(runtime, current, payloads);
  });

// Called within the task mutation transaction, after the task's state is
// written. Only immutable signed PLAN bytes may cross the async boundary.
export const applyExecutionBlockDecision = (
  runtime: CoordinatorRuntime,
  approval: Approval,
  plan: Uint8Array,
): boolean => {
  const current = getWorkItem(runtime, approval.workItemId);
  if (current.stage !== "EXECUTION" || current.status !== "ACTIVE" ||
      currentApprovalForWorkItem(runtime, current.id)?.id !== approval.id) return false;
  const tasks = loadTaskStatesForApproval(runtime.database, approval.id)
    .map(([id]) => reconstructExecutionTask(runtime.database, id, plan));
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
  return withTransaction(runtime.database, () =>
    applyExecutionBlockDecision(runtime, approval, plan));
};

// Called inside the same transaction that finalizes the task/Run.
const completeExecutionAggregate = (
  runtime: CoordinatorRuntime, approval: Approval, plan: Uint8Array, finalizedRun: Run,
  member?: RunEvent,
): void => {
  const tasks = loadTaskStatesForApproval(runtime.database,approval.id).map(([id])=>reconstructExecutionTask(runtime.database,id,plan));
  const aggregate = aggregateTaskCompletion(tasks);
  if(!aggregate.complete||aggregate.outcome===null) {
    applyExecutionBlockDecision(runtime,approval,plan);
    return;
  }
  const current = getWorkItem(runtime,approval.workItemId);
  if(current.stage!=="EXECUTION"||current.status!=="ACTIVE"||currentApprovalForWorkItem(runtime,current.id)?.id!==approval.id) throw new TypeError("execution aggregate owner changed");
  const history=loadCandidateReviewEvents(runtime.database,approval.id);
  if(aggregate.outcome==="CANDIDATE_DONE") {
    const runs=listRuns(runtime,current.id);
    const events=runs.flatMap(run=>listRunEvents(runtime,run.id));
    let event: CandidateReviewEvent;
    if(history.length===0) {
      const members=initialCandidateMembers(approval,tasks,runs,events,history);
      event=CandidateReviewEventSchema.parse({id:newCandidateReviewEventId(),approvalId:approval.id,sequence:1,occurredAt:nowIsoDateTime(),actor:null,event:{tag:"OPENED",candidateHash:sha256Text(candidateMembershipCanonicalJson(approval.id,members))}});
    } else {
      const submissionId=linkedSubmission(finalizedRun,runs,events,history);
      if(submissionId===null||member===undefined||member.event.tag!=="CANDIDATE_RECORDED") throw new TypeError("Acceptance return requires exact QA candidate");
      const priorRounds=reconstructCandidateRounds(approval,tasks,runs,events,history);
      const prior=Array.from(priorRounds.values()).at(-1);
      if(prior===undefined) throw new TypeError("prior Acceptance round missing");
      const replacement=admittedCandidateMember(approval,tasks,runs,events,member.id);
      const members=CandidateMembersSchema.parse(prior.map(value=>value[0]===replacement[0]?replacement:value));
      event=CandidateReviewEventSchema.parse({id:newCandidateReviewEventId(),approvalId:approval.id,sequence:history.length+1,occurredAt:nowIsoDateTime(),actor:null,event:{tag:"REVIEW_COMPLETED",submissionId,candidateHash:sha256Text(candidateMembershipCanonicalJson(approval.id,members)),candidateEventId:member.id}});
    }
    const next=[...history,event];
    const rounds=reconstructCandidateRounds(approval,tasks,runs,events,next);
    verifyCandidateRoundHashes(next,new Map([...rounds].map(([id,members])=>[id,sha256Text(candidateMembershipCanonicalJson(approval.id,members))])));
    candidateFindingDispositions(next,rounds,tasks,runs,events);
    storeCandidateReviewEvent(runtime.database,event);
  } else if(aggregate.outcome!=="ALREADY_SATISFIED"||history.length!==0) {
    throw new TypeError("invalid execution aggregate outcome");
  }
  updateWorkItemLifecycle(runtime.database,current.id,transitionWorkItem(current,{tag:"EXECUTION_COMPLETED",outcome:aggregate.outcome}));
};

export const blockOldApprovalAndReturn = (
  runtime: CoordinatorRuntime,
  approval: Approval,
  targetStage: "R1" | "R2" | "DESIGN" | "PLAN" | "R3",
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
    if (sibling.executionTaskId !== null && taskIds.has(sibling.executionTaskId) &&
        (sibling.status === "RUNNING" || sibling.status === "WAITING_FOR_INPUT")) {
      updateRun(runtime, sibling.id, {
        status: "CANCELLED", terminalClassification: null,
        providerSessionId: null, endedAt: nowIsoDateTime(),
      });
    }
  }
  blockExecutionTasksForApproval(runtime.database, approval.id);
  updateWorkItemLifecycle(runtime.database, approval.workItemId, transition);
};

export const publishCandidate = (
  runtime: CoordinatorRuntime,
  run: Run,
  capture: CandidateCapture,
): RunEvent => {
  const approval = currentApprovalForWorkItem(runtime, run.workItemId);
  if (approval === null || approval.id !== originalInstructionApprovalId(runtime, run) ||
      !runAcceptsFinalization(runtime, run.id, approval.id) ||
      canonicalJson(getRun(runtime, run.id)) !== canonicalJson(run)) {
    throw new TypeError("execution candidate publication owner changed");
  }
  const patch = writeRunEvidence(
    runtime,
    run.id,
    "candidate/patch.diff",
    capture.patch,
    "text/x-diff",
  );
  return withTransaction(runtime.database, () => {
    if (!runAcceptsFinalization(runtime, run.id, approval.id) ||
        canonicalJson(getRun(runtime, run.id)) !== canonicalJson(run) ||
        canonicalJson(currentApprovalForWorkItem(runtime, run.workItemId)) !== canonicalJson(approval)) {
      throw new TypeError("execution candidate publication owner changed before settlement");
    }
    const event = appendRunEvent(runtime, run.id, {
      tag: "CANDIDATE_STATE_RECORDED",
      patch,
      changedPaths: capture.changedPaths,
    });
    updateRun(runtime, run.id, {
      status: "COMPLETED",
      providerSessionId: null,
      endedAt: nowIsoDateTime(),
    });
    return event;
  });
};

const reconcileInterruptedCandidate = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  assertOwner: () => void,
): Promise<boolean> => {
  if (run.role !== "BUILDER" && run.role !== "REMEDIATOR") return false;
  const orphanPatch = observeRunEvidenceBytes(runtime.stateRoot, run.id, "candidate/patch.diff");
  if (orphanPatch === null) return false;
  const workspace = workspaceForRun(runtime, run.id);
  if (await proveRepositoryRoot(workspace) !== workspace ||
      await resolveHeadCommit(workspace) !== approval.baselineCommit)
    throw new TypeError("orphan candidate workspace baseline is unproved");
  const capture = await captureCandidate(workspace);
  if (await resolveHeadCommit(workspace) !== approval.baselineCommit ||
      !byteEqual(orphanPatch, capture.patch))
    throw new TypeError("retained orphan candidate does not match exact captured workspace");
  assertOwner();
  if (listRunEvents(runtime, run.id).some(value => value.event.tag === "CANDIDATE_STATE_RECORDED"))
    throw new TypeError("interrupted candidate owner or publication identity is unproved");
  publishCandidate(runtime, run, capture);
  return true;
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
    if (run.executionTaskId !== task.id || task.approvalId !== approval.id || run.role === "STAGE" ||
        !executionAdmissionHasCapacity(runtime) || runtime.executionDrives.has(task.id) ||
        runtime.activeProviders.has(run.id) || runtime.activeProviderDrains.has(run.id) ||
        runtime.executionGateAborts.has(run.id) || runtime.operatorMutations.has(owner.id) ||
        runtime.repositorySourceEffects.has(owner.repositoryRoot) ||
        runtime.repositorySourceAttention.has(owner.repositoryRoot) ||
        !runAcceptsFinalization(runtime, run.id, approval.id) ||
        canonicalJson(getWorkItem(runtime, owner.id)) !== canonicalJson(owner) ||
        canonicalJson(currentApprovalForWorkItem(runtime, owner.id)) !== canonicalJson(approval) ||
        canonicalJson(getRun(runtime, run.id)) !== canonicalJson(run) ||
        canonicalJson(listRunEvents(runtime, run.id)) !== events ||
        canonicalJson(runHistoryForTask(runtime, task.id)) !== history)
      throw new TypeError("interrupted execution owner or drain is unproved");
  };
  assertOwner();
  await verifyApprovalClosureBytes(runtime, approval);
  const plan = await signedPlanBytes(runtime, approval);
  assertOwner();
  if (await reconcileInterruptedCandidate(runtime, run, approval, assertOwner)) return;
  withTransaction(runtime.database, () => {
    assertOwner();
    if (listRunEvents(runtime, run.id).some(value => value.event.tag === "CANDIDATE_STATE_RECORDED"))
      throw new TypeError("active interrupted Run already contains a candidate publication");
    updateRun(runtime, run.id, {
      status: "FAILED", terminalClassification: "COORDINATOR_INTERRUPTED",
      endedAt: nowIsoDateTime(), providerSessionId: null,
    });
    if (decideOperationalRecovery(runHistoryForTask(runtime, task.id), {
      executionTaskId: task.id, role: run.role as Exclude<RunRole, "STAGE">,
      triggerEventId: run.triggerEventId,
    }) === "BLOCK") {
      markTaskState(runtime, task.id, "BLOCKED");
      applyExecutionBlockDecision(runtime, approval, plan);
    }
  });
};

const settleExecutionRunFailure = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  task: ExecutionTask,
  classification: Extract<NonNullable<Run["terminalClassification"]>, "PRECONDITION_FAILED" | "ENVIRONMENT_BLOCKED"> | null,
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
    if (classification !== null || decideOperationalRecovery(runHistoryForTask(runtime, task.id), {
      executionTaskId: task.id, role: run.role, triggerEventId: run.triggerEventId,
    }) === "BLOCK") {
      markTaskState(runtime, task.id, "BLOCKED");
      applyExecutionBlockDecision(runtime, approval, plan);
    }
  });
};

export const startProviderForExecutionRun = async (
  runtime: CoordinatorRuntime,
  run: Run,
  task: ExecutionTask,
  context: ResolvedContext,
  workspace: string,
  protectedPaths: readonly RepositoryPath[] = [],
): Promise<ActiveProvider> => {
  // D06.2/D06.3: admit the retained model or exact legacy proof, never the live default.
  const workItem = getWorkItem(runtime, run.workItemId);
  const approvalId = task.approvalId;
  if (!runAcceptsFinalization(runtime, run.id, approvalId) || runtime.schedulerStopped ||
      runtime.activeProviders.has(run.id) ||
      run.workItemId !== workItem.id || context.contextHash !== run.contextHash)
    throw productiveInvocationFailure("PRECONDITION_FAILED", new TypeError("execution provider admission owner changed or already owns a session"));
  const retainedModel = resolveRetainedModelForRun(runtime, run, approvalId, {
    kind: workItemKindForSchema(workItem.schemaId),
    stage: "EXECUTION",
    role: run.role as Exclude<RunRole, "STAGE">,
    qa: context.qa !== undefined,
  });
  const configuredModel = retainedModel?.model ?? null;
  if (configuredModel === null) {
    throw productiveInvocationFailure(
      "PRECONDITION_FAILED",
      new TypeError("a proved retained model is required for productive execution work"),
    );
  }
  const admission = await admitProductiveOpenCode(
    runtime.stateRoot,
    workspace,
    configuredModel,
    runtime.environment,
    run.role,
    task,
    context.artifacts,
    runtime.config.referenceRoots,
    protectedPaths,
    retainedModel,
  );
  if (!runAcceptsFinalization(runtime, run.id, approvalId) || runtime.schedulerStopped ||
      runtime.activeProviders.has(run.id) || runtime.activeProviderDrains.has(run.id)) {
    try { await stopOpenCodeServer(admission.server); }
    catch (error) { throw latchRuntimeInfrastructureFault(runtime, error); }
    throw productiveInvocationFailure("PRECONDITION_FAILED", new TypeError("execution provider admission retired before session binding"));
  }
  const active: ActiveProvider = {
    server: admission.server,
    sessionId: admission.sessionId,
    trustedAccountId: admission.trustedAccountId,
    stageMaterialIdentity: null,
    cancellation: new AbortController(),
  };
  runtime.activeProviders.set(run.id, active);
  updateRun(runtime, run.id, { providerSessionId: admission.sessionId });
  return active;
};

const assertExecutionTransportOwner = (
  runtime: CoordinatorRuntime, run: Run, approvalId: ApprovalId, active: ActiveProvider,
): void => {
  if (runtime.schedulerStopped || !runAcceptsFinalization(runtime, run.id, approvalId) ||
      getRun(runtime, run.id).providerSessionId !== active.sessionId ||
      runtime.activeProviders.get(run.id) !== active || runtime.activeProviderDrains.has(run.id)) {
    throw new TypeError("execution transport owner retired");
  }
};

export const executeMutatingRun = async (
  runtime: CoordinatorRuntime,
  run: Run,
  task: ExecutionTask,
  approval: Approval,
): Promise<void> => {
  if (run.role !== "BUILDER" && run.role !== "REMEDIATOR") {
    throw new TypeError("mutating execution Run must be BUILDER or REMEDIATOR");
  }
  assertExecutionRunIdentity(run, task, approval);
  if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
  const workItem = getWorkItem(runtime, run.workItemId);
  const context = await approvalContextForRun(runtime, approval, task, run);
  const workspace = workspaceForRun(runtime, run.id);
  const closure = approvalClosure(runtime, approval);
  const protectedPaths = [
    closure.plan,
    closure.r3,
    ...closure.material,
  ].filter(artifact=>artifact.orderSource===undefined).map((artifact) => artifact.repositoryPath);
  const parentCandidate = candidateForRun(runtime, run, approval);
  if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
  try {
    if (parentCandidate === null) {
      await createFreshCheckout(
        workItem.repositoryRoot,
        workspace,
        approval.baselineCommit,
      );
    } else {
      await replayAndVerifyCandidate(
        workItem.repositoryRoot,
        workspace,
        approval.baselineCommit,
        loadCandidateCapture(runtime, parentCandidate),
      );
    }
  } catch (error) {
    await settleExecutionRunFailure(runtime, run, approval, task, "PRECONDITION_FAILED", error);
    return;
  }

  const preflightResult = await preflightExecutionRun(runtime, run, approval, task);
  if (preflightResult === null) return;
  const [, preflightFailure] = preflightResult;
  if (preflightFailure !== null) {
    await reviewFailureReaction(runtime, run, approval, task, preflightFailure);
    return;
  }

  const trigger = appendRunEvent(runtime, run.id, {
    tag: "OBSERVATION_RECORDED",
    title: "EXECUTION_CONTEXT_READY",
    detail: `fresh baseline workspace prepared for ${run.role}`,
    evidence: [],
  });
  let terminalBatch: readonly RunEventPayload[] = [];
  let terminalOutcome: "BLOCK" | "NO_OP" | null = null;
  let confirmTerminalTurn: (() => readonly EvidenceRef[]) | null = null;
  let diagnosticEvidence: readonly EvidenceRef[] = [];
  let providerPhase = false;
  try {
    const failure = run.role === "REMEDIATOR" && run.triggerEventId !== null
      ? getRunEvent(runtime, run.triggerEventId)
      : undefined;
    const review = failure === undefined ? undefined : listRunEvents(runtime, failure.runId)
      .findLast(event => event.sequence < failure.sequence &&
        (event.event.tag === "REVIEW_FAILED" || event.event.tag === "REVIEW_PASSED"));
    const causalEvents = [parentCandidate, review, failure].filter((event): event is RunEvent => event != null);
    const seen = new Set<string>();
    const causalInputs = [
      ...causalEvents.map(event => canonicalJson(event)),
      renderRequiredEventEvidence(runtime, causalEvents, seen),
      renderRequiredQaEvidence(runtime, context.qa?.events ?? [], seen),
    ].filter(Boolean).join("\n\n");
    let triggeringEvent = trigger;
    let prompt = await executionPrompt(workItem, run.role, task, context, failure, causalInputs,
      runtime.stateRoot, boundMethodForExecutionRun(runtime, run, workItem, task, context));
    if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
    providerPhase = true;
    const active = await startProviderForExecutionRun(
      runtime, run, task, context, workspace, protectedPaths,
    );
    providerPhase = false;
    let checkpointOrdinal = 0;
    const binding = instructionBindingEvidenceForRun(runtime, run);
    const selectedModel = retainedModelForExecutionTurn(runtime, run, workItem, approval.id, context);
    if (binding === null || selectedModel === null) throw productiveInvocationFailure(
      "PRECONDITION_FAILED", new TypeError("execution turn requires exact retained binding and model"));
    // Exact admitted signed post-signoff task/gate context, derived from the
    // same task whose gateIds bound the whole-batch checkpoint admission and
    // the checkpoint gate verification. Held constant across the initial turn,
    // every result-triggered checkpoint continuation and repair (REMEDIATOR)
    // turns, so transport and confirmation cannot drift to a role-only
    // contract between turns. The exact signed task.gateIds constrain the
    // GATE_CHECKPOINT_REQUESTED branch in the provider schema/parser as well
    // as in admitMutatingControl and runCheckpointGate before any gate effect.
    const mutatingContext = {
      stageBlockedOwningStage: "EXECUTION" as const,
      admittedGateIds: task.gateIds,
    };
    while (true) {
      if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
      providerPhase = true;
      const triggerId = triggeringEvent.id;
      const turnPrompt = prompt;
      // Signed gate membership stays fixed; only explicitly supplied evidence
      // may be offered for the current productive turn (including checkpoint results).
      const projection: ProviderOutputProjection = providerOutputProjectionForRole(run.role, {
        ...mutatingContext,
        admittedEvidenceRefs: offeredProviderEvidence(runtime, run, triggeringEvent.id === trigger.id ? causalEvents : [triggeringEvent]),
      });
      const confirmTurn = (): readonly EvidenceRef[] => confirmProviderResultEvidence(runtime, run, payloads,
        () => readConfirmedProviderTurnEvidence(
          runtime, run, approval.id, triggerId, binding, selectedModel, turnPrompt, projection));
      const payloads = await runOpenCodeTurn(
        active.server,
        active.sessionId,
        run,
        triggerId,
        run.role,
        task,
        runtime.config.referenceRoots,
        turnPrompt,
        selectedModel,
        (record, stderr) => {
          diagnosticEvidence = recordProviderDiagnostics(
            runtime,
            run.id,
            record,
            stderr,
          );
        },
        createAgentActivityRecorder(runtime, run.id),
        createInvocationEvidenceSink(runtime, run, approval.id, triggerId, binding, selectedModel),
        () => assertExecutionTransportOwner(runtime, run, approval.id, active),
        active.cancellation.signal,
        projection,
      );

      if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
      assertExecutionTransportOwner(runtime, run, approval.id, active);
      confirmTurn();
      assertExecutionTransportOwner(runtime, run, approval.id, active);
      // Admit the whole batch as one mutually exclusive controlling outcome
      // before any provider event persistence, gate launch or terminal effect.
      const outcome = admitMutatingControl(run.role, payloads, task, projection.context);
      providerPhase = false;
      if (outcome.tag === "REFUSE") {
        await settleExecutionRunFailure(runtime, run, approval, task, "PRECONDITION_FAILED",
          new TypeError(outcome.detail), diagnosticEvidence);
        return;
      }
      if (outcome.tag === "CHECKPOINT") {
        if (!(await executionAuthorityIsFreshForSuccess(runtime, run, approval, task))) {
          return;
        }
        const checkpointCapture = await captureCandidate(workspace);
        const scopeError = validateChangedPaths(
          task,
          checkpointCapture.changedPaths,
          protectedPaths,
        );
        if (scopeError !== null) {
          const failure = validationFailure("V2", "SCOPE_BREACH", scopeError);
          await reviewFailureReaction(runtime, run, approval, task, failure);
          return;
        }
      }

      if (outcome.tag === "BLOCK" || outcome.tag === "NO_OP") {
        terminalBatch = payloads;
        terminalOutcome = outcome.tag;
        confirmTerminalTurn = confirmTurn;
        break;
      }
      assertExecutionTransportOwner(runtime, run, approval.id, active);
      const accepted = persistExecutionProviderEvents(runtime, run, approval, payloads, confirmTurn);
      if (accepted === null) return;
      if (outcome.tag === "NONE") break;

      checkpointOrdinal += 1;
      const result = await runCheckpointGate(
        runtime,
        getRun(runtime, run.id),
        approval,
        task,
        outcome.gateId,
        workspace,
        checkpointOrdinal,
      );
      if (result === null) return;
      if (!("event" in result)) {
        await reviewFailureReaction(runtime, run, approval, task, result);
        return;
      }
      triggeringEvent = result;
      prompt = [
        "Coordinator checkpoint result:",
        canonicalJson(result.event),
        renderRequiredEventEvidence(runtime, [result]),
        result.event.tag === "GATE_PASSED"
          ? "The signed checkpoint passed. Continue the signed task in this same Run/session. Request the next signed checkpoint only when the PLAN requires it."
          : "The signed checkpoint failed. Correct only within the signed design and scope, then request the required signed checkpoint again if needed; otherwise emit STAGE_BLOCKED for EXECUTION. Do not redesign or broaden scope.",
      ].join("\n\n");
    }
  } catch (error) {
    await stopActiveProvider(runtime, run.id);
    // A failed gate, database mutation or authority proof is not a provider
    // failure. Let the owning recovery path preserve the unproved settlement.
    const classification = productiveInvocationFailureClassification(error);
    if (!providerPhase && classification === null) throw error;
    await settleExecutionRunFailure(runtime, run, approval, task, classification, error, diagnosticEvidence);
    return;
  } finally {
    await stopActiveProvider(runtime, run.id);
  }

  if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;

  try {
    if (terminalOutcome === "BLOCK") {
      const plan = await signedPlanBytes(runtime, approval);
      withTransaction(runtime.database, () => {
        if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
        if (confirmTerminalTurn === null) throw new TypeError("blocked execution result has no confirmed turn");
        confirmTerminalTurn();
        persistProviderEvents(runtime, getRun(runtime, run.id), terminalBatch);
        updateRun(runtime, run.id, {
          status: "BLOCKED",
          terminalClassification: "PRECONDITION_FAILED",
          endedAt: nowIsoDateTime(),
        });
        markTaskState(runtime, task.id, "BLOCKED");
        applyExecutionBlockDecision(runtime, approval, plan);
      });
      return;
    }

    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
    const capture = await captureCandidate(workspace);
    if (terminalOutcome === "NO_OP") {
      if (run.role !== "BUILDER" || capture.changedPaths.length !== 0) {
        await settleExecutionRunFailure(runtime, run, approval, task, null,
          new TypeError("TASK_ALREADY_SATISFIED requires a zero-diff BUILDER Run"), diagnosticEvidence);
        return;
      }
      if (!(await executionAuthorityIsFreshForSuccess(runtime, run, approval, task))) {
        return;
      }
      const plan = await signedPlanBytes(runtime,approval);
      const finalized = withTransaction(runtime.database, () => {
        if (!runAcceptsFinalization(runtime, run.id, approval.id)) return false;
        if (confirmTerminalTurn === null) throw new TypeError("no-op execution result has no confirmed turn");
        confirmTerminalTurn();
        persistProviderEvents(runtime, getRun(runtime, run.id), terminalBatch);
        updateRun(runtime, run.id, {
          status: "COMPLETED",
          terminalClassification: "ALREADY_SATISFIED",
          endedAt: nowIsoDateTime(),
        });
        markTaskState(runtime, task.id, "ALREADY_SATISFIED");
        completeExecutionAggregate(runtime,approval,plan,getRun(runtime,run.id));
        return true;
      });
      if (!finalized) return;
      return;
    }
    if (run.role === "BUILDER" && capture.changedPaths.length === 0) {
      const failureEvidence = latestProviderDiagnosticEvidence(runtime, run.id) ?? diagnosticEvidence;
      await settleExecutionRunFailure(runtime, run, approval, task, null,
        new TypeError("zero-diff BUILDER Run did not explicitly classify the task as already satisfied"),
        failureEvidence);
      return;
    }
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
    publishCandidate(runtime, getRun(runtime, run.id), capture);
  } catch (error) {
    const classification = productiveInvocationFailureClassification(error);
    if (classification === null) throw error;
    await settleExecutionRunFailure(runtime, run, approval, task, classification, error, diagnosticEvidence);
  }
};
export const reviewFailureReaction = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  task: ExecutionTask,
  failure: PendingValidationFailure,
  preceding: readonly RunEventPayload[] = [],
  confirmTurn?: () => readonly EvidenceRef[],
): Promise<void> => {
  assertExecutionRunIdentity(run, task, approval);
  if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
  if (task.id !== run.executionTaskId || task.approvalId !== approval.id)
    throw new TypeError("validation reaction lacks the admitted task identity");
  const classification = failure.classification;
  const repairable = classification === "TEST_FAILURE" || classification === "REVIEW_FAILURE" ||
    classification === "CHANGE_BLOAT";
  let route: "R1" | "R2" | "DESIGN" | "PLAN" | "R3" | null = null;
  if (classification === "BLOCKED_FOR_REANALYSIS") {
    const review = preceding.find((payload) => payload.tag === "REVIEW_FAILED" &&
      payload.classification === "BLOCKED_FOR_REANALYSIS");
    if (review?.tag !== "REVIEW_FAILED" || review.classification !== "BLOCKED_FOR_REANALYSIS")
      throw new TypeError("BLOCKED_FOR_REANALYSIS requires the owning REVIEW_FAILED payload");
    route = review.returnTo;
  } else if (classification === "APPROVAL_STALE") {
    const owners = await approvalChangedOwners(runtime, approval);
    if (owners.length === 0) throw new TypeError("earlier stale authority owner is unproved");
    route = routeApprovalStale(owners);
  } else if (!repairable) {
    route = routeValidationFailure(classification);
  }
  const plan = route === null ? await signedPlanBytes(runtime, approval) : null;
  const returned = withTransaction(runtime.database, () => {
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return false;
    const canRepair = repairable && semanticRepairIsAllowed(classification,
      priorSemanticRepairClassifications(runtime, task.id));
    confirmTurn?.();
    persistProviderEvents(runtime, getRun(runtime, run.id), [...preceding, failure]);
    updateRun(runtime, run.id, {
      status: canRepair ? "FAILED" : "BLOCKED",
      terminalClassification: classification, endedAt: nowIsoDateTime(),
    });
    if (route !== null) {
      blockOldApprovalAndReturn(runtime, approval, route);
      return true;
    }
    if (!canRepair) {
      if (plan === null) throw new TypeError("missing signed PLAN for execution block");
      markTaskState(runtime, task.id, "BLOCKED");
      applyExecutionBlockDecision(runtime, approval, plan);
    }
    return false;
  });
  if (returned) await drainRetiredExecutionEffects(runtime, approval);
};

const drainRetiredExecutionEffects = async (runtime: CoordinatorRuntime, approval: Approval): Promise<void> => {
  const ids = new Set(loadTaskStatesForApproval(runtime.database, approval.id).map(([id]) => id));
  const retired = listRuns(runtime, approval.workItemId).filter((run) =>
    run.status === "CANCELLED" && run.executionTaskId !== null && ids.has(run.executionTaskId));
  for (const run of retired) runtime.executionGateAborts.get(run.id)?.abort();
  await Promise.all(retired.map((run) => stopActiveProvider(runtime, run.id)));
};

const executionAuthorityIsFreshForSuccess = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  task: ExecutionTask,
): Promise<boolean> => {
  let fresh: boolean;
  try {
    fresh = await currentMaterialFresh(runtime, approval);
  } catch (error) {
    const failure = validationFailure("V1", "PRECONDITION_FAILED",
      error instanceof Error ? error.message : String(error));
    await reviewFailureReaction(runtime, run, approval, task, failure);
    return false;
  }
  if (!runAcceptsFinalization(runtime, run.id, approval.id)) return false;
  if (fresh) return true;

  const failure = validationFailure("V1", "APPROVAL_STALE",
    "current material authority changed before execution success could be committed");
  await reviewFailureReaction(runtime, run, approval, task, failure);
  return false;
};

const reviewerInputs = (
  runtime: CoordinatorRuntime,
  candidateEvent: RunEvent,
  capture: CandidateCapture,
  mechanicalEvents: readonly RunEvent[],
): string => {
  if (candidateEvent.event.tag !== "CANDIDATE_STATE_RECORDED") {
    throw new TypeError("reviewer inputs require the exact candidate-state event");
  }
  // Use the shared run-owned required-text reader so the rendered diff and
  // every cited evidence ref pass identical hash, media-type and fatal UTF-8
  // proof; rendering policy is not duplicated at this consumer.
  const patchText = readRequiredTextEvidence(
    runtime, candidateEvent.runId, candidateEvent.event.patch);
  const evidence = renderRequiredEventEvidence(runtime, mechanicalEvents);
  return [
    "V4 reviewer inputs supplied by the coordinator:",
    `Replayed candidate changed paths: ${canonicalJson(capture.changedPaths)}`,
    "Exact resulting candidate diff:",
    patchText,
    "Mechanical validation events completed before V4:",
    ...mechanicalEvents.map((event) => canonicalJson(event.event)),
    evidence.length === 0 ? "" : "Mechanical validation evidence bytes:",
    evidence,
    "The mechanical gates above are already executed coordinator evidence. Do not rerun them through shell/execute. Use read/glob/grep only if additional repository inspection is materially required.",
  ].filter((value) => value.length > 0).join("\n\n");
};

export const executeReviewerRun = async (
  runtime: CoordinatorRuntime,
  run: Run,
  task: ExecutionTask,
  approval: Approval,
): Promise<void> => {
  if (run.role !== "REVIEWER") throw new TypeError("review execution Run must be REVIEWER");
  assertExecutionRunIdentity(run, task, approval);
  if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
  const candidateEvent = candidateForRun(runtime, run, approval);
  if (candidateEvent === null) throw new TypeError("REVIEWER requires candidate trigger");
  const capture = loadCandidateCapture(runtime, candidateEvent);
  const workItem = getWorkItem(runtime, run.workItemId);
  const workspace = workspaceForRun(runtime, run.id);

  try {
    await replayAndVerifyCandidate(
      workItem.repositoryRoot,
      workspace,
      approval.baselineCommit,
      capture,
    );
  } catch (error) {
    const failure = validationFailure("V1", "PRECONDITION_FAILED",
      error instanceof Error ? error.message : String(error));
    await reviewFailureReaction(runtime, run, approval, task, failure);
    return;
  }

  const preflightResult = await preflightExecutionRun(runtime, run, approval, task);
  if (preflightResult === null) return;
  const [preflight, preflightFailure] = preflightResult;
  if (preflightFailure !== null) {
    await reviewFailureReaction(runtime, run, approval, task, preflightFailure);
    return;
  }

  const closure = approvalClosure(runtime, approval);
  const protectedPaths = [
    closure.plan,
    closure.r3,
    ...closure.material,
  ].filter(artifact=>artifact.orderSource===undefined).map((artifact) => artifact.repositoryPath);
  const scopeError = validateChangedPaths(task, capture.changedPaths, protectedPaths);
  if (scopeError !== null) {
    const failure = validationFailure("V2", "SCOPE_BREACH", scopeError);
    await reviewFailureReaction(runtime, run, approval, task, failure);
    return;
  }
  const v2 = appendValidationPassed(runtime, run.id, "V2");

  const context = await approvalContextForRun(runtime, approval, task, run);
  const v3 = await runRequiredGates(runtime, run, approval, task, workspace, "V3");
  if (v3 === null) return;
  if (!("event" in v3)) {
    await reviewFailureReaction(runtime, run, approval, task, ...v3);
    return;
  }

  let reviewPayloads: readonly RunEventPayload[];
  let confirmReviewTurn: () => readonly EvidenceRef[];
  let reviewOutcome: "PASS" | "FAIL" | null = null;
  let diagnosticEvidence: readonly EvidenceRef[] = [];
  try {
    const prompt = await executionPrompt(
      workItem, "REVIEWER", task, context, undefined,
      [reviewerInputs(runtime, candidateEvent, capture, [...preflight, v2, v3]),
        renderRequiredQaEvidence(runtime, context.qa?.events ?? [])].filter(Boolean).join("\n\n"),
      runtime.stateRoot, boundMethodForExecutionRun(runtime, run, workItem, task, context),
    );
    if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
    const active = await startProviderForExecutionRun(
      runtime,
      run,
      task,
      context,
      workspace,
    );
    if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) {
      await stopActiveProvider(runtime, run.id);
      return;
    }
    const binding = instructionBindingEvidenceForRun(runtime, run);
    const selectedModel = retainedModelForExecutionTurn(runtime, run, workItem, approval.id, context);
    if (binding === null || selectedModel === null) throw productiveInvocationFailure(
      "PRECONDITION_FAILED", new TypeError("review turn requires exact retained binding and model"));
    const submission = context.qa?.events[0];
    const submitted = submission?.event.tag === "SUBMIT" ? submission.event.findingIds : null;
    // QA-linked REVIEWER binds the exact submitted finding IDs in the one
    // projection used for both transport schema and same-turn confirmation.
    const projection: ProviderOutputProjection = providerOutputProjectionForRole(
      "REVIEWER", {
        ...(submitted === null ? {} : { qaFindingIds: submitted }),
        admittedEvidenceRefs: offeredProviderEvidence(runtime, run, [...preflight, v2, v3]),
      });
    confirmReviewTurn = () => confirmProviderResultEvidence(runtime, run, payloads,
      () => readConfirmedProviderTurnEvidence(runtime, run, approval.id, v3.id, binding, selectedModel, prompt, projection));
    const payloads = await runOpenCodeTurn(
      active.server,
      active.sessionId,
      run,
      v3.id,
      "REVIEWER",
      task,
      runtime.config.referenceRoots,
      prompt,
      selectedModel,
      (record, stderr) => {
        diagnosticEvidence = recordProviderDiagnostics(
          runtime,
          run.id,
          record,
          stderr,
        );
      },
      createAgentActivityRecorder(runtime, run.id),
      createInvocationEvidenceSink(runtime, run, approval.id, v3.id, binding, selectedModel),
      () => assertExecutionTransportOwner(runtime, run, approval.id, active),
      active.cancellation.signal,
      projection,
    );
    if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) {
      await stopActiveProvider(runtime, run.id);
      return;
    }
    assertExecutionTransportOwner(runtime, run, approval.id, active);
    confirmReviewTurn();
    assertExecutionTransportOwner(runtime, run, approval.id, active);
    // Admit the whole verdict batch before any validation/event effect.
    const outcome = admitReviewerControl(payloads, submitted, projection.context);
    if (outcome.tag === "REFUSE") {
      await stopActiveProvider(runtime, run.id);
      await settleExecutionRunFailure(runtime, run, approval, task, "PRECONDITION_FAILED",
        new TypeError(outcome.detail), diagnosticEvidence);
      return;
    }
    reviewOutcome = outcome.tag;
    reviewPayloads = payloads;
  } catch (error) {
    await stopActiveProvider(runtime, run.id);
    const classification = productiveInvocationFailureClassification(error);
    await settleExecutionRunFailure(runtime, run, approval, task, classification, error, diagnosticEvidence);
    return;
  }
  await stopActiveProvider(runtime, run.id);
  if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
  if (reviewOutcome === null) return;
  if (reviewOutcome === "FAIL") {
    const reviewFailure = reviewPayloads.find((event) => event.tag === "REVIEW_FAILED");
    if (reviewFailure?.tag !== "REVIEW_FAILED") {
      throw new TypeError("admitted REVIEW_FAILED payload missing from review batch");
    }
    const failure = validationFailure("V4", reviewFailure.classification, reviewFailure.summary, reviewFailure.evidence);
    try {
      await reviewFailureReaction(runtime, run, approval, task, failure, reviewPayloads, confirmReviewTurn);
    } catch (error) {
      const classification = productiveInvocationFailureClassification(error);
      if (classification === null) throw error;
      await settleExecutionRunFailure(runtime, run, approval, task, classification, error, diagnosticEvidence);
    }
    return;
  }
  const reviewPass = reviewPayloads.find((event) => event.tag === "REVIEW_PASSED");
  if (reviewPass?.tag !== "REVIEW_PASSED" ||
      reviewPass.minimumChange === undefined || reviewPass.minimumChangeSummary === undefined) {
    await settleExecutionRunFailure(runtime, run, approval, task, null,
      new TypeError("REVIEWER did not emit a complete REVIEW_PASSED result"), diagnosticEvidence);
    return;
  }
  const reviewEvidence = reviewPass.evidence;
  let v4: RunEvent | null;
  try {
    v4 = withTransaction(runtime.database, () => {
      if (!runAcceptsFinalization(runtime, run.id, approval.id)) return null;
      confirmReviewTurn();
      persistProviderEvents(runtime, getRun(runtime, run.id), reviewPayloads);
      return appendValidationPassed(runtime, run.id, "V4", reviewEvidence);
    });
  } catch (error) {
    const classification = productiveInvocationFailureClassification(error);
    if (classification === null) throw error;
    await settleExecutionRunFailure(runtime, run, approval, task, classification, error, diagnosticEvidence);
    return;
  }
  if (v4 === null) return;

  const authorityPaths = new Set(protectedPaths);
  const governanceViolation = capture.changedPaths.find((path) => authorityPaths.has(path));
  if (governanceViolation !== undefined) {
    const failure = validationFailure("V5", "GOVERNANCE_BREACH",
      `candidate mutates signed authority: ${governanceViolation}`);
    await reviewFailureReaction(runtime, run, approval, task, failure);
    return;
  }
  const v5 = await runRequiredGates(runtime, run, approval, task, workspace, "V5");
  if (v5 === null) return;
  if (!("event" in v5)) {
    await reviewFailureReaction(runtime, run, approval, task, ...v5);
    return;
  }

  const forecastVariance = forecastVariancePaths(task, capture.changedPaths);
  const varianceEvidence = writeRunEvidence(
    runtime,
    run.id,
    "validation/v6-change-surface.json",
    new TextEncoder().encode(canonicalJson({
      forecast: task.changeSurface,
      actual: capture.changedPaths,
      unforecast: forecastVariance,
    })),
    "application/json",
  );
  const v6Evidence = [...reviewEvidence, varianceEvidence];
  if (reviewPass.minimumChange === "CHANGE_BLOAT") {
    if (reviewPass.minimumChangeSummary === null) {
      throw new TypeError("CHANGE_BLOAT review pass requires a summary");
    }
    const failure = validationFailure("V6", "CHANGE_BLOAT",
      reviewPass.minimumChangeSummary, v6Evidence);
    await reviewFailureReaction(runtime, run, approval, task, failure);
    return;
  }
  const v6 = withTransaction(runtime.database, () =>
    runAcceptsFinalization(runtime, run.id, approval.id)
      ? appendValidationPassed(runtime, run.id, "V6", v6Evidence) : null);
  if (v6 === null) return;

  const v7 = await runRequiredGates(runtime, run, approval, task, workspace, "V7");
  if (v7 === null) return;
  if (!("event" in v7)) {
    await reviewFailureReaction(runtime, run, approval, task, ...v7);
    return;
  }
  if (!(await executionAuthorityIsFreshForSuccess(runtime, run, approval, task))) {
    return;
  }

  const validationEvents = [
    ...preflight.filter((event) => event.event.tag === "VALIDATION_PASSED"),
    v2,
    v3,
    v4,
    v5,
    v6,
    v7,
  ];
  const byStage = new Map<ValidationStage, RunEvent>();
  for (const event of validationEvents) {
    if (event.event.tag === "VALIDATION_PASSED") byStage.set(event.event.stage, event);
  }
  const ordered = validationStages.map((stage) => {
    const event = byStage.get(stage);
    if (event === undefined) throw new TypeError(`missing final REVIEWER validation pass ${stage}`);
    return event.id;
  });

  const plan=await signedPlanBytes(runtime,approval);
  const finalized = withTransaction(runtime.database, () => {
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return false;
    const member=appendRunEvent(runtime, run.id, {
      tag: "CANDIDATE_RECORDED",
      candidateStateEventId: candidateEvent.id,
      validationEventIds: ordered,
    });
    updateRun(runtime, run.id, {
      status: "COMPLETED",
      terminalClassification: "CANDIDATE_DONE",
      endedAt: nowIsoDateTime(),
    });
    markTaskState(runtime, task.id, "CANDIDATE_DONE");
    completeExecutionAggregate(runtime,approval,plan,getRun(runtime,run.id),member);
    return true;
  });
  if (!finalized) return;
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
      await reviewFailureReaction(runtime, run, approval, task,
        validationFailure("V1", "APPROVAL_STALE", error instanceof Error ? error.message : String(error)));
      return;
    }
    // An exception outside the admitted provider action is a local
    // prerequisite, not a fabricated provider loss or mechanical verdict.
    // Do not reinterpret an actual database failure as a task prerequisite.
    if (error instanceof Error && (error.name === "SQLiteError" ||
      ("code" in error && typeof error.code === "string" && error.code.startsWith("SQLITE_")))) throw error;
    await verifyApprovalClosureBytes(runtime, approval);
    const prior = listRunEvents(runtime, run.id);
    const productive = prior.some(value => {
      if (value.event.tag === "GATE_PASSED" || value.event.tag === "GATE_FAILED") return true;
      if (value.event.tag !== "PROVIDER_DIAGNOSTICS_RECORDED") return false;
      return value.event.evidence.some(ref => {
        if (!/^provider\/[^/]+\/(submitted|submission-unconfirmed)\.json$/.test(ref.relativePath)) return false;
        const submission = ProviderSubmissionSchema.parse(JSON.parse(new TextDecoder("utf-8",{fatal:true})
          .decode(readEvidenceRef(runtime, run.id, ref))));
        if (submission.runId !== run.id) throw new TypeError("provider submission belongs to another Run");
        return true;
      });
    });
    if (productive) {
      await reviewFailureReaction(runtime, run, approval, task,
        validationFailure("V1", "PRECONDITION_FAILED", error instanceof Error ? error.message : String(error)));
    } else {
      await settleExecutionRunFailure(runtime, run, approval, task, "PRECONDITION_FAILED", error);
    }
  }
};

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

/** Bind immutable methods atomically with an execution Run's admission. */
const bindInstructionMethodsForExecutionRun = (
  runtime: CoordinatorRuntime,
  run: Run,
  workItem: WorkItem,
  task: ExecutionTask,
  approval: Approval,
  qa: boolean,
): void => {
  const history = runHistoryForTask(runtime, task.id)
    .filter((candidate) => candidate.id !== run.id);
  const root = findTaskInstructionBindingRoot(runtime, history);
  const kind = workItemKindForSchema(workItem.schemaId);
  const role = run.role as Exclude<RunRole, "STAGE">;
  if (root !== null) {
    const retained = readInstructionBindingRoot(runtime, root.root, approval.id);
    const key = {kind, stage: "EXECUTION" as const, role, qa};
    const method = retained.methods.find(candidate => candidate.kind === kind &&
      candidate.stage === key.stage && candidate.role === role && candidate.qa === qa);
    if (method === undefined) throw new TypeError("retained root has no admitted role method");
    const legacy = method.model === undefined ? legacyReferenceSelection(runtime, run, approval.id, key) : undefined;
    recordInstructionBindingReference(runtime, run, {
      workItemId: workItem.id,
      approvalId: approval.id,
      executionTaskId: task.id,
      rootRunId: root.root.id,
      binding: root.ref,
      kind,
      stage: "EXECUTION",
      role,
      qa,
    }, legacy);
    return;
  }
  const instructions = readAgentInstructionsState(runtime.stateRoot);
  // D06.2: resolve the effective model exactly once for every applicable
  // task assignment key at the D05.3 binding point and retain it with the
  // method evidence. Fail-closed resolution precedes the evidence write.
  const resolvedMethods = resolveTaskInstructionMethods({
    config: instructions.configuration,
    kind,
    projectId: workItem.projectId,
    concernIds: task.concernIds ?? [],
    configuredDefault: runtime.config.model,
    sha256Text,
  });
  const selections = modelSelectionForMethods({
    config: instructions.configuration,
    kind,
    configuredDefault: runtime.config.model,
  });
  const methods = resolvedMethods.map((method, index) => ({
    ...method,
    model: selections[index]!.model,
    modelOrigin: selections[index]!.origin,
  }));
  const predecessor = history.at(-1);
  recordInstructionBinding(runtime, run, {
    workItemId: workItem.id,
    approvalId: approval.id,
    executionTaskId: task.id,
    baselineCommit: approval.baselineCommit,
    configurationSha256: instructions.sha256,
    origin: predecessor === undefined ? "NEW_TASK" : "LEGACY_FIRST_ADMISSION",
    legacyPredecessorRunId: predecessor?.id ?? null,
    legacyTriggerEventId: predecessor?.triggerEventId ?? null,
    methods,
  });
};

export const createExecutionRun = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  task: ExecutionTask,
  approval: Approval,
  role: Exclude<RunRole, "STAGE">,
  triggerEventId: RunEventId | null,
  contextHash: Sha256,
  qa = false,
): Run => {
  if (workItem.id !== approval.workItemId || task.approvalId !== approval.id) {
    throw new TypeError("execution Run admission lacks exact current identity");
  }
  const run = insertRun(runtime, RunSchema.parse({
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
  }));
  bindInstructionMethodsForExecutionRun(runtime, run, workItem, task, approval, qa);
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
  if (runtime.schedulerStopped || runtime.executionDrives.has(task.id) ||
      activeExecutionRun(runtime, task.id) !== null) return null;
  const history = runHistoryForTask(runtime, task.id);
  const last = history.at(-1);
  if (last === undefined) {
    throw new TypeError("RUNNING ExecutionTask has no Run history");
  }
  if (!isPostSignoffRole(last.role)) {
    throw new TypeError("ExecutionTask Run history contains STAGE role");
  }
  const latestEvents = listRunEvents(runtime, last.id);
  if (latestEvents.some(event => event.event.tag === "EXECUTION_CONTINUATION_FAILED")) {
    throw new TypeError("execution continuation failure requires explicit Resume");
  }
  const priorRepairs = priorSemanticRepairClassifications(runtime, task.id);
  const qaHistory = loadCandidateReviewEvents(runtime.database, approval.id);
  const submissionId = qaHistory.length === 0 ? null : linkedSubmission(last, history,
    history.flatMap(value => listRunEvents(runtime, value.id)), qaHistory);
  const continuationOwnerIsCurrent = (): boolean => {
    const current = getWorkItem(runtime, workItem.id);
    return !runtime.schedulerStopped && !runtime.executionDrives.has(task.id) &&
      current.stage === "EXECUTION" && current.status === "ACTIVE" &&
      canonicalJson(currentApprovalForWorkItem(runtime, current.id)) === canonicalJson(approval) &&
      loadTaskStatesForApproval(runtime.database, approval.id)
        .some(([id, state]) => id === task.id && state === "RUNNING") &&
      activeExecutionRun(runtime, task.id) === null &&
      canonicalJson(runHistoryForTask(runtime, task.id)) === canonicalJson(history) &&
      canonicalJson(listRunEvents(runtime, last.id)) === canonicalJson(latestEvents) &&
      canonicalJson(priorSemanticRepairClassifications(runtime, task.id)) === canonicalJson(priorRepairs) &&
      canonicalJson(loadCandidateReviewEvents(runtime.database, approval.id)) === canonicalJson(qaHistory);
  };
  const createContinuation = async (
    role: Exclude<RunRole, "STAGE">, triggerEventId: RunEventId | null, operationalReplacement = false,
  ): Promise<Run | null> => {
    if (submissionId !== null && triggerEventId === null) throw new TypeError("QA continuation lacks exact trigger");
    let context: ResolvedContext;
    try {
      context = await approvalContext(runtime, approval, task, role, submissionId === null ? undefined :
        { submissionId, triggerEventId: triggerEventId! });
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      const returnTo = staleAuthorityOwnerForFailure(error);
      const plan = returnTo === null ? await signedPlanBytes(runtime, approval) : null;
      const returned = withTransaction(runtime.database, () => {
        if (!continuationOwnerIsCurrent()) return null;
        if (listRunEvents(runtime, last.id).some((event) =>
            event.event.tag === "EXECUTION_CONTINUATION_FAILED" &&
            event.event.nextRole === role && event.event.triggerEventId === triggerEventId)) {
          throw new TypeError("execution continuation failure already settled");
        }
        appendRunEvent(runtime, last.id, {
          tag: "EXECUTION_CONTINUATION_FAILED",
          nextRole: role,
          triggerEventId,
          classification: returnTo === null ? "PRECONDITION_FAILED" : "APPROVAL_STALE",
          returnTo,
          summary: error instanceof Error && error.message.trim().length > 0
            ? error.message : "execution successor preparation failed",
          evidence: [],
        });
        if (returnTo !== null) {
          blockOldApprovalAndReturn(runtime, approval, returnTo);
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
    const replacesDirect = operationalReplacement && submissionId !== null && qaHistory.some(value =>
      value.event.tag === "REVIEW_STARTED" && value.event.runId === last.id && value.event.submissionId === submissionId);
    return withTransaction(runtime.database, () => {
      const current = getWorkItem(runtime, workItem.id);
      if (!continuationOwnerIsCurrent()) {
        throw new TypeError("execution continuation identity changed");
      }
      const currentReview = qaHistory;
      const next = createExecutionRun(runtime, current, task, approval, role, triggerEventId, context.contextHash, submissionId !== null);
      if (replacesDirect && submissionId !== null) {
        storeCandidateReviewEvent(runtime.database, {
          id: newCandidateReviewEventId(), approvalId: approval.id, sequence: currentReview.length + 1,
          occurredAt: nowIsoDateTime(), actor: null,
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
    const operationalReplacement = last.terminalClassification === "PROVIDER_FAILURE" ||
      last.terminalClassification === "COORDINATOR_INTERRUPTED";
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

export const startExactExecutionTask = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId: ExecutionTaskId,
): Promise<Readonly<{
  workItem: WorkItem;
  approval: Approval;
  task: ExecutionTask;
  run: Run;
}>> => {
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
  const run = withTransaction(runtime.database, () => {
    const currentWorkItem = getWorkItem(runtime, workItem.id);
    if (
      currentWorkItem.stage !== "EXECUTION" ||
      currentWorkItem.status !== "ACTIVE"
    ) {
      throw new TypeError("WorkItem changed before manual execution start");
    }
    const currentApproval = currentApprovalForWorkItem(runtime, workItem.id);
    if (currentApproval?.id !== approval.id) {
      throw new TypeError("Approval changed before manual execution start");
    }
    const currentTaskState = loadTaskStatesForApproval(runtime.database, approval.id)
      .find(([id]) => id === task.id)?.[1];
    if (currentTaskState !== task.state || !executionTaskActionIsAdmitted(currentWorkItem, task, "START", null, activeExecutionRun(runtime, task.id) !== null)) {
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
    );
  });

  return {
    workItem,
    approval,
    task: { ...task, state: "RUNNING" },
    run,
  };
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
  runtime: CoordinatorRuntime, workItem: WorkItem, approval: Approval, task: ExecutionTask,
  submission: CandidateReviewEvent | null,
): Promise<boolean> => {
  const snapshot = () => canonicalJson({
    workItem: getWorkItem(runtime, workItem.id),
    approval: currentApprovalForWorkItem(runtime, workItem.id),
    rows: loadTaskStatesForApproval(runtime.database, approval.id),
    closure: approvalClosure(runtime, approval),
    history: loadCandidateReviewEvents(runtime.database, approval.id),
    runs: listRuns(runtime, workItem.id),
  });
  const before = snapshot();
  if (canonicalJson(getWorkItem(runtime, workItem.id)) !== canonicalJson(workItem) ||
      canonicalJson(currentApprovalForWorkItem(runtime, workItem.id)) !== canonicalJson(approval) ||
      runtime.schedulerStopped || runtime.executionDrives.has(task.id) ||
      activeExecutionRun(runtime, task.id) !== null) return false;
  const tasks = await canonicalTasksForApproval(runtime, approval);
  if (!tasks.some(value => canonicalJson(value) === canonicalJson(task))) return false;
  if (submission === null) {
    if (workItem.stage !== "EXECUTION" || !executionTaskIsEligible(task, tasks)) return false;
  } else {
    const identity = requireCurrentAcceptanceIdentity(runtime, workItem.id, approval.id, submission.sequence);
    if (identity.history.at(-1)?.id !== submission.id || submission.event.tag !== "SUBMIT" ||
        task.state !== "CANDIDATE_DONE" || !candidateSubmissionEvents(approval.id, identity.history, submission.id)
          .some(value => value.event.tag === "REPORT" && value.event.taskId === task.id)) return false;
  }
  if (!(await currentMaterialFresh(runtime, approval))) return false;
  try {
    await verifyInitialSignedTaskSpecification(runtime, approval, task);
    return false;
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    if (!signedTaskSpecificationFailure(error)) throw error;
    console.error("Order proved invalid initial signed specification", task.id, error);
  }
  if (!(await currentMaterialFresh(runtime, approval))) return false;
  const returned = withTransaction(runtime.database, () => {
    if (runtime.schedulerStopped || snapshot() !== before ||
        runtime.executionDrives.has(task.id) || activeExecutionRun(runtime, task.id) !== null)
      return false;
    blockOldApprovalAndReturn(runtime, approval, "PLAN");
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
    if (loadTaskStatesForApproval(runtime.database, approval.id)
      .some(([, state]) => state === "RUNNING")) {
      admittedWorkItems.add(approval.workItemId);
    }
  }
  for (const taskId of runtime.executionDrives.keys()) {
    const workItemId = owners.get(taskId);
    if (workItemId !== undefined) admittedWorkItems.add(workItemId);
  }
  for (const approval of refillApprovalOrder(approvals, admittedWorkItems)) {
    const workItem = getWorkItem(runtime, approval.workItemId);
    if (!repositoryRoots.includes(workItem.repositoryRoot) ||
        runtime.repositorySourceEffects.has(workItem.repositoryRoot) ||
        runtime.repositorySourceAttention.has(workItem.repositoryRoot) ||
        runtime.operatorMutations.has(workItem.id)) continue;
    // One task per WorkItem per refill pass: a fresh pass prefers WorkItems
    // that have not yet been admitted.
    if (alreadyAdmittedWorkItems.has(workItem.id)) continue;
    if (workItem.status !== "ACTIVE" || currentApprovalForWorkItem(runtime, workItem.id)?.id !== approval.id) continue;
    if (workItem.stage==="AWAITING_ACCEPTANCE") {
      const history=loadCandidateReviewEvents(runtime.database,approval.id);
      const request=history.findLast(value=>value.event.tag==="QA_REVIEW_REQUESTED");
      const submission=history.findLast(value=>value.event.tag==="SUBMIT");
      const queuedEntry=request?.event.tag==="QA_REVIEW_REQUESTED"?request
        : submission?.event.tag==="SUBMIT"?submission:null;
      if(queuedEntry===null||history.some(value=>value.event.tag==="REVIEW_COMPLETED"&&value.event.submissionId===queuedEntry.id)) continue;
      const queuedId=queuedEntry.id;
      const started=await withWorkItemOperatorMutation(runtime,workItem.id,async()=>{
        // Resolve the queued owner independently of candidate proof. A missing
        // patch or stale authority is not evidence of a signed specification defect.
        try {
          const identity = requireCurrentAcceptanceIdentity(runtime,workItem.id,approval.id,history.length);
          const report=queuedEntry.event.tag==="SUBMIT"
            ? candidateSubmissionEvents(approval.id, identity.history, queuedId)
                .find(value => value.event.tag === "REPORT")
            : undefined;
          const taskId=queuedEntry.event.tag==="QA_REVIEW_REQUESTED"
            ? queuedEntry.event.taskId
            : report?.event.tag==="REPORT" ? report.event.taskId : undefined;
          if (taskId===undefined) throw new TypeError("queued QA task missing");
          const task = (await canonicalTasksForApproval(runtime,approval)).find(value => value.id === taskId);
          if (task === undefined || task.state !== "CANDIDATE_DONE") throw new TypeError("queued QA task membership changed");
          if (refusedTaskIds.has(task.id)) return null;
          // A coordinator request is an independently evidenced repairable
          // defect, not an invalid signed specification; retained SUBMIT drains
          // its original lineage only.
          if (submission?.id===queuedId &&
              await returnInvalidInitialSpecification(runtime,workItem,approval,task,submission)) return null;
        } catch (error) {
          rethrowUnprovedInfrastructureFailure(runtime,error);
          console.error("Order deferred queued specification proof",approval.id,error);
          return null;
        }
        let proof: Awaited<ReturnType<typeof observeCurrentCandidateReview>>;
        try { proof=await observeCurrentCandidateReview(runtime,workItem.id,approval.id,history.length); }
        catch(error) {
          rethrowUnprovedInfrastructureFailure(runtime,error);
          if (!candidateReviewObservationBlocksAdmission(error)) console.error("Order deferred queued QA proof",approval.id,error);
          return null;
        }
        const queued = queuedCandidateReviewMember(proof);
        if (queued === null || queued.submissionId !== queuedId) throw new TypeError("queued QA submission changed");
        const { task, member } = queued;
        if (refusedTaskIds.has(task.id)) return null;
        let context: ResolvedContext;
        try {
          context = await prepareQueuedCandidateReviewContext(runtime, proof, queued);
        } catch (error) {
          rethrowUnprovedInfrastructureFailure(runtime, error);
          refusedTaskIds.add(task.id);
          console.error("Order deferred queued QA preparation", task.id, error);
          return null;
        }
        return withTransaction(runtime.database,()=>{
          const current=requireCurrentAcceptanceIdentity(runtime,workItem.id,approval.id,history.length);
          if(
            canonicalJson(current.history)!==canonicalJson(history)||
            !executionAdmissionHasCapacity(runtime)||
            runtime.executionDrives.has(task.id)||
            activeExecutionRun(runtime,task.id)!==null
          ) throw new TypeError("queued QA identity or execution capacity changed");
          markTaskState(runtime,task.id,"RUNNING");
          const run=createExecutionRun(runtime,current.workItem,{...task,state:"RUNNING"},approval,"REVIEWER",member[1],context.contextHash,true);
          storeCandidateReviewEvent(runtime.database,{id:newCandidateReviewEventId(),approvalId:approval.id,sequence:history.length+1,occurredAt:nowIsoDateTime(),actor:null,event:{tag:"REVIEW_STARTED",submissionId:queuedId,runId:run.id}});
          const updated=transitionWorkItem(current.workItem,{tag:"QA_REVIEW_STARTED"});
          updateWorkItemLifecycle(runtime.database,workItem.id,updated);
          return {workItem:{...current.workItem,...updated},approval,task:{...task,state:"RUNNING" as const},run};
        });
      });
      if(started!==null) return started;
      continue;
    }
    if(workItem.stage!=="EXECUTION") continue;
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
        try {
          context = await approvalContext(runtime, approval, task, "BUILDER");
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
          const currentTasks = tasks.map(value => reconstructExecutionTask(runtime.database, value.id, plan));
          if (current.stage !== "EXECUTION" || current.status !== "ACTIVE" ||
              currentApprovalForWorkItem(runtime, workItem.id)?.id !== approval.id ||
              currentTasks.find(value => !refusedTaskIds.has(value.id) && executionTaskIsEligible(value, currentTasks))?.id !== task.id) {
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
