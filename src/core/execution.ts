import {
  authorityDispositionOwnerRefs,
  isDeliverySchema,
  stageDocumentAuthorityRefs,
  validateStageDocumentStructure,
} from "./work-item-source.ts";
import {
  type Approval,
  type ApprovalId,
  type ArtifactRef,
  type AuthorityRef,
  type CandidateReviewEvent,
  type CandidateReviewEventId,
  type EvidenceRef,
  type ExecutionTask,
  type ExecutionTaskAction,
  type ExecutionTaskId,
  type ExecutionTaskState,
  type GitCommit,
  type Operation,
  type OperationClassification,
  type OperationId,
  type OperationRequestedPayload,
  qaAssessmentsAreAdmitted,
  type ReadinessGap,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  type RunId,
  type RunRole,
  type RunStatus,
  type RunTerminalClassification,
  type Sha256,
  type SignedTaskBlock,
  SignedTaskBlockSchema,
  type ValidationClassification,
  type WorkItem,
  type WorkItemId,
  type WorkItemSchemaId,
  type WorkOutcome,
} from "./contracts.ts";

export const successfulTaskStates: ReadonlySet<ExecutionTaskState> = new Set(["CANDIDATE_DONE", "ALREADY_SATISFIED"]);

// A signed post-signoff Approval may execute several independent tasks, but
// admission is bounded. Persisted RUNNING tasks and transient unsettled drives
// share one capacity pool; a task is counted once even when it is in both.
export const maxConcurrentExecutionTasks = 4;

export const executionCapacityAvailable = (
  runningTaskIds: readonly ExecutionTaskId[],
  unsettledDriveTaskIds: readonly ExecutionTaskId[],
): boolean =>
  new Set<ExecutionTaskId>([...runningTaskIds, ...unsettledDriveTaskIds]).size < maxConcurrentExecutionTasks;

export const isPostSignoffRole = (role: RunRole): role is Exclude<RunRole, "STAGE"> => role !== "STAGE";

export const materializeExecutionTasks = (
  approvalId: ApprovalId,
  block: SignedTaskBlock,
  generatedIds: readonly ExecutionTaskId[],
): readonly ExecutionTask[] => {
  if (generatedIds.length !== block.tasks.length || new Set(generatedIds).size !== generatedIds.length) {
    throw new TypeError("generated execution-task ids must map one-to-one to signed tasks");
  }

  const idByPlanTaskId = new Map<string, ExecutionTaskId>();
  for (const [index, task] of block.tasks.entries()) {
    const generatedId = generatedIds[index];
    if (generatedId === undefined) {
      throw new TypeError("generated execution-task id is missing");
    }
    idByPlanTaskId.set(task.id, generatedId);
  }

  return block.tasks.map((task) => {
    const id = idByPlanTaskId.get(task.id);
    if (id === undefined) throw new TypeError(`generated execution-task id is missing for ${task.id}`);
    return {
      id,
      approvalId,
      planTaskId: task.id,
      objective: task.objective,
      dependsOn: task.dependsOn.map((dependency) => {
        const id = idByPlanTaskId.get(dependency);
        if (!id) throw new TypeError(`unknown signed dependency ${dependency}`);
        return id;
      }),
      scope: [...task.scope],
      exclusions: [...task.exclusions],
      acceptanceRefs: [...task.acceptanceRefs],
      changeSurface: [...task.changeSurface],
      gateIds: [...task.gateIds],
      // §40/§13: copy the additive signed carriers unchanged. Absence is kept
      // absent so a historical block gains no operation capability.
      ...(task.operationIds === undefined ? {} : { operationIds: [...task.operationIds] }),
      ...(task.criterionProofs === undefined ? {} : { criterionProofs: [...task.criterionProofs] }),
      authorityRefs: [...task.authorityRefs],
      concernIds: [...task.concernIds],
      state: "TODO",
    };
  });
};

export const dependencyIsSatisfied = (state: ExecutionTaskState): boolean => successfulTaskStates.has(state);

export type SignedTaskTransitionCause =
  | Readonly<{ tag: "ADMIT" | "QA_ADMIT" | "NO_OP" | "CANDIDATE_COMPLETE" | "BLOCK" | "REPAIRABLE_FAILURE" }>
  | Readonly<{ tag: "RESUME"; successorRun: boolean }>;

export const nextSignedTaskState = (
  state: ExecutionTaskState,
  cause: SignedTaskTransitionCause,
): ExecutionTaskState => {
  switch (cause.tag) {
    case "ADMIT":
      if (state === "TODO") return "RUNNING";
      break;
    case "QA_ADMIT":
      if (state === "CANDIDATE_DONE") return "RUNNING";
      break;
    case "NO_OP":
      if (state === "RUNNING") return "ALREADY_SATISFIED";
      break;
    case "CANDIDATE_COMPLETE":
      if (state === "RUNNING") return "CANDIDATE_DONE";
      break;
    case "BLOCK":
      if (!dependencyIsSatisfied(state)) return "BLOCKED";
      break;
    case "REPAIRABLE_FAILURE":
      if (state === "RUNNING") return state;
      break;
    case "RESUME":
      if (state === "BLOCKED") return cause.successorRun ? "RUNNING" : "TODO";
  }
  throw new TypeError(`signed task transition ${state}/${cause.tag} is not admitted`);
};

export type SignedRunTransitionCause =
  | Readonly<{
      tag:
        | "BUILDER_CANDIDATE"
        | "NO_OP"
        | "CANDIDATE_COMPLETE"
        | "PROOF_BLOCK"
        | "INTERRUPTED"
        | "CANCEL"
        | "UPSTREAM_RETURN";
    }>
  | Readonly<{
      tag: "VALIDATION_FAILURE";
      classification: Extract<RunEventPayload, { tag: "VALIDATION_FAILED" }>["classification"];
      repairable: boolean;
    }>
  | Readonly<{ tag: "OPERATIONAL_FAILURE"; classification: RunTerminalClassification }>;

export const nextSignedRunSettlement = (
  run: Pick<Run, "role" | "status">,
  cause: SignedRunTransitionCause,
): Readonly<{ status: RunStatus; terminalClassification: RunTerminalClassification | null }> => {
  if (run.role === "STAGE" || run.status !== "RUNNING")
    throw new TypeError("signed Run transition requires a running post-signoff Run");
  switch (cause.tag) {
    case "BUILDER_CANDIDATE":
      if (run.role !== "BUILDER") throw new TypeError("only BUILDER may settle a captured builder candidate");
      return { status: "COMPLETED", terminalClassification: null };
    case "NO_OP":
      if (run.role !== "BUILDER") throw new TypeError("only BUILDER may settle a signed no-op");
      return { status: "COMPLETED", terminalClassification: "ALREADY_SATISFIED" };
    case "CANDIDATE_COMPLETE":
      if (run.role !== "REVIEWER") throw new TypeError("only REVIEWER may complete a signed candidate");
      return { status: "COMPLETED", terminalClassification: "CANDIDATE_DONE" };
    case "PROOF_BLOCK":
      return { status: "BLOCKED", terminalClassification: "PRECONDITION_FAILED" };
    case "VALIDATION_FAILURE":
      return { status: cause.repairable ? "FAILED" : "BLOCKED", terminalClassification: cause.classification };
    case "OPERATIONAL_FAILURE":
      return { status: "FAILED", terminalClassification: cause.classification };
    case "INTERRUPTED":
      return { status: "FAILED", terminalClassification: "COORDINATOR_INTERRUPTED" };
    case "CANCEL":
    case "UPSTREAM_RETURN":
      return { status: "CANCELLED", terminalClassification: null };
  }
};

export const executionTaskIsEligible = (task: ExecutionTask, tasks: readonly ExecutionTask[]): boolean => {
  if (task.state !== "TODO") return false;
  const byId = new Map(tasks.map((candidate) => [candidate.id, candidate] as const));
  return task.dependsOn.every((dependencyId) => {
    const dependency = byId.get(dependencyId);
    return dependency !== undefined && dependencyIsSatisfied(dependency.state);
  });
};

export const aggregateTaskCompletion = (
  tasks: readonly Pick<ExecutionTask, "state">[],
): Readonly<{ complete: boolean; outcome: WorkOutcome | null }> => {
  if (tasks.length === 0 || !tasks.every((task) => dependencyIsSatisfied(task.state))) {
    return { complete: false, outcome: null };
  }

  return {
    complete: true,
    outcome: tasks.every((task) => task.state === "ALREADY_SATISFIED") ? "ALREADY_SATISFIED" : "CANDIDATE_DONE",
  };
};

// QA assessment admission is deliberately separate from ordinary provider tags.
// Exact submitted IDs, once each, and the ordinary V4 verdict must agree.
export const qaReviewAssessmentsAreAdmitted = (
  payload: RunEventPayload,
  submitted: readonly CandidateReviewEventId[] | null,
): boolean => qaAssessmentsAreAdmitted(payload, submitted);

/**
 * Whole-batch REVIEWER admission over canonical payloads. Exactly one verdict
 * controls the turn; ordinary review carries no QA assessments, linked QA
 * review requires the immutable submitted finding IDs once each. The verdict,
 * assessment set and classification must agree under the same pure owner used
 * by the provider schema projection. No verdict is inferred or repaired.
 */
export const reviewerProviderTurnIsAdmitted = (
  payloads: readonly RunEventPayload[],
  submitted: readonly CandidateReviewEventId[] | null,
): boolean => {
  const verdicts = payloads.filter((payload) => payload.tag === "REVIEW_PASSED" || payload.tag === "REVIEW_FAILED");
  if (verdicts.length !== 1) return false;
  const verdict = verdicts[0]!;
  if (
    payloads.some(
      (payload) => payload !== verdict && (payload.tag === "REVIEW_PASSED" || payload.tag === "REVIEW_FAILED"),
    )
  )
    return false;
  if (!qaAssessmentsAreAdmitted(verdict, submitted)) return false;
  if (submitted === null && verdict.qaAssessments !== undefined) return false;
  return payloads.every((payload) => payload.tag === "OBSERVATION_RECORDED" || payload.tag === verdict.tag);
};

type BuilderCheckpointRequest = Extract<RunEventPayload, { tag: "GATE_CHECKPOINT_REQUESTED" }>;

export const builderCheckpointRequestForTurn = (
  role: RunRole,
  payloads: readonly RunEventPayload[],
): BuilderCheckpointRequest | null => {
  const requests = payloads.filter(
    (payload): payload is BuilderCheckpointRequest => payload.tag === "GATE_CHECKPOINT_REQUESTED",
  );
  const blocks = payloads.filter((payload) => payload.tag === "STAGE_BLOCKED");
  const noOps = payloads.filter((payload) => payload.tag === "TASK_ALREADY_SATISFIED");
  // §40.3 OPERATION_REQUESTED is another terminal provider action. It is never
  // a checkpoint and is narrowed by role/classification in the provider
  // projection, but it shares this single-terminal-action exclusivity so a
  // batch cannot combine it with a gate checkpoint, block or no-op.
  const operations = payloads.filter((payload) => payload.tag === "OPERATION_REQUESTED");

  // P6 §§10/25/38.3: mutually exclusive controlling terminal actions. This
  // runs even when no checkpoint was requested, so duplicate or contradictory
  // valid-shaped blocks/no-ops/operations cannot reach settlement or effects.
  if (blocks.length > 1) throw new TypeError("turn may emit at most one STAGE_BLOCKED");
  if (noOps.length > 1) throw new TypeError("turn may emit at most one TASK_ALREADY_SATISFIED");
  if (requests.length > 1) throw new TypeError("turn may emit at most one execution checkpoint");
  if (operations.length > 1) throw new TypeError("turn may emit at most one OPERATION_REQUESTED");
  if (operations.length === 1 && payloads.at(-1)?.tag !== "OPERATION_REQUESTED")
    throw new TypeError("OPERATION_REQUESTED must be the terminal turn action");
  if (
    Number(blocks.length > 0) + Number(noOps.length > 0) + Number(requests.length > 0) + Number(operations.length > 0) >
    1
  ) {
    throw new TypeError("turn emitted contradictory controlling terminal actions that cannot coexist");
  }
  if (role !== "BUILDER") {
    if (requests.length > 0) throw new TypeError("only BUILDER may request an execution checkpoint");
    if (noOps.length > 0) throw new TypeError("only BUILDER may declare TASK_ALREADY_SATISFIED");
    return null;
  }
  if (requests.length === 0) return null;
  if (payloads.at(-1)?.tag !== "GATE_CHECKPOINT_REQUESTED") {
    throw new TypeError("BUILDER checkpoint request must be the terminal turn action");
  }
  return requests[0]!;
};

/** §25/§40.3: pure resolution of the single admitted OPERATION_REQUESTED in a
 * provider turn. The shared single-terminal-action owner above is reused rather
 * than reimplemented: its throws remain programmer-error/contradictory-batch
 * failures, while every admission refusal here is returned as a typed REFUSE.
 * No filesystem, effect, logging or persistence is involved. */
export type AdmittedOperationRequestForTurn =
  | Readonly<{ tag: "NONE" }>
  | Readonly<{ tag: "REFUSE"; detail: string }>
  | Readonly<{
      tag: "OPERATION";
      operationId: OperationId;
      operationClass: OperationClassification;
      request: OperationRequestedPayload;
    }>;

export const admittedOperationRequestForTurn = (
  payloads: readonly RunEventPayload[],
  admittedOperationIds: ReadonlySet<OperationId>,
  signedClassById: ReadonlyMap<OperationId, OperationClassification>,
  role: RunRole,
): AdmittedOperationRequestForTurn => {
  // Reuse the canonical exclusivity invariant. A returned checkpoint is another
  // controlling terminal action; duplicate/contradictory batches throw there.
  if (builderCheckpointRequestForTurn(role, payloads) !== null) {
    return { tag: "REFUSE", detail: "turn already requests a gate checkpoint" };
  }
  const requests = payloads.filter(
    (payload): payload is OperationRequestedPayload => payload.tag === "OPERATION_REQUESTED",
  );
  if (requests.length === 0) return { tag: "NONE" };
  const request = requests[0]!;
  if (role !== "BUILDER" && role !== "REMEDIATOR" && role !== "REVIEWER") {
    return { tag: "REFUSE", detail: `role ${role} has no operation capability` };
  }
  if (!admittedOperationIds.has(request.operationId)) {
    return { tag: "REFUSE", detail: "operation id is not admitted for this task" };
  }
  // §40.3: an admitted id without a signed class is not a capability. Never
  // fall open by skipping the class check when the map lacks the id.
  if (!signedClassById.has(request.operationId)) {
    return { tag: "REFUSE", detail: "operation id lacks a signed classification" };
  }
  const signedClass = signedClassById.get(request.operationId);
  if (signedClass !== request.operationClass) {
    return { tag: "REFUSE", detail: "operation class does not match its signed classification" };
  }
  if (role === "REVIEWER" && request.operationClass === "MUTATING") {
    return { tag: "REFUSE", detail: "REVIEWER may request only READ_ONLY operations" };
  }
  return {
    tag: "OPERATION",
    operationId: request.operationId,
    operationClass: request.operationClass,
    request,
  };
};

export const semanticRepairIsAllowed = (
  classification: ValidationClassification | "CHANGE_BLOAT",
  priorRepairClassifications: readonly string[],
): boolean => {
  if (classification !== "TEST_FAILURE" && classification !== "REVIEW_FAILURE" && classification !== "CHANGE_BLOAT") {
    return false;
  }
  return !priorRepairClassifications.includes(classification);
};

export type OperationalActionKey = Readonly<{
  executionTaskId: ExecutionTaskId;
  role: Exclude<RunRole, "STAGE">;
  triggerEventId: string | null;
}>;

export const sameActionKey = (run: Run, key: OperationalActionKey): boolean =>
  run.executionTaskId === key.executionTaskId && run.role === key.role && run.triggerEventId === key.triggerEventId;

/* PROVIDER_FAILURE and COORDINATOR_INTERRUPTED are the two admitted
operational-loss classes. §21 keeps them distinct: an involuntary drive loss
is not a provider failure, never spends the provider replacement budget and
always entitles continuation. */
const operationalLossClassifications = ["PROVIDER_FAILURE", "COORDINATOR_INTERRUPTED"] as const;

export const admittedProviderFailureCount = (history: readonly Run[], key: OperationalActionKey): number =>
  history.filter((run) => sameActionKey(run, key) && run.terminalClassification === "PROVIDER_FAILURE").length;

// The controlling loss is the unique latest-attempt matching Run. Deriving it
// from the already-read canonical history keeps the pure owner usable by
// callers that have not been handed an explicit terminal classification.
const controllingOperationalLoss = (
  history: readonly Run[],
  key: OperationalActionKey,
): RunTerminalClassification | null => {
  const matching = history.filter(
    (run) =>
      sameActionKey(run, key) &&
      operationalLossClassifications.some((classification) => run.terminalClassification === classification),
  );
  if (matching.length === 0) return null;
  const latestAttempt = Math.max(...matching.map((run) => run.attempt));
  const latest = matching.filter((run) => run.attempt === latestAttempt);
  return latest.length === 1 ? (latest[0]!.terminalClassification ?? null) : null;
};

export const decideOperationalRecovery = (
  history: readonly Run[],
  key: OperationalActionKey,
  terminalClassification?: RunTerminalClassification | null,
): "REPLACE" | "BLOCK" => {
  const controlling =
    terminalClassification === undefined ? controllingOperationalLoss(history, key) : terminalClassification;
  // Shutdown/restart/involuntary abort: always replace, regardless of any
  // prior provider losses. It neither charges nor is charged to that budget.
  if (controlling === "COORDINATOR_INTERRUPTED") return "REPLACE";
  // Only admitted PROVIDER_FAILURE runs consume the single replacement: the
  // first permits one automatic successor, the second blocks the task.
  const providerLosses = admittedProviderFailureCount(history, key);
  if (providerLosses === 0) {
    throw new TypeError("operational recovery requires a recorded operational loss");
  }
  return providerLosses === 1 ? "REPLACE" : "BLOCK";
};

// The daemon owns context resolution, evidence publication and the guarded
// transaction.  This pure selector owns only the next-role entitlement over
// the already-read canonical facts.  It returns the existing action-key shape
// so callers cannot persist a second continuation/status representation.
export const entitledExecutionContinuation = (
  input: Readonly<{
    task: Pick<ExecutionTask, "id" | "state">;
    latestRun: Run;
    runHistory: readonly Run[];
    runEvents: readonly RunEvent[];
    priorRepairClassifications?: readonly string[];
  }>,
): OperationalActionKey | null => {
  const { task, latestRun } = input;
  if (
    task.state !== "RUNNING" ||
    latestRun.executionTaskId !== task.id ||
    !isPostSignoffRole(latestRun.role) ||
    (latestRun.status !== "FAILED" && latestRun.status !== "COMPLETED")
  )
    return null;

  const taskRuns = input.runHistory.filter((run) => run.executionTaskId === task.id && isPostSignoffRole(run.role));
  const latestAttempt = Math.max(...taskRuns.map((run) => run.attempt), 0);
  const latestTaskRuns = taskRuns.filter((run) => run.attempt === latestAttempt);
  if (latestTaskRuns.length !== 1 || latestTaskRuns[0]?.id !== latestRun.id) return null;

  const events = input.runEvents.filter((event) => event.runId === latestRun.id);
  const eventIds = new Set<RunEventId>();
  let priorSequence = 0;
  for (const event of events) {
    if (eventIds.has(event.id) || event.sequence <= priorSequence) {
      throw new TypeError("execution continuation events must be unique and ordered");
    }
    eventIds.add(event.id);
    priorSequence = event.sequence;
  }

  if (
    latestRun.terminalClassification === "PROVIDER_FAILURE" ||
    latestRun.terminalClassification === "COORDINATOR_INTERRUPTED"
  ) {
    if (latestRun.status !== "FAILED") return null;
    const decision = decideOperationalRecovery(
      input.runHistory,
      {
        executionTaskId: task.id,
        role: latestRun.role,
        triggerEventId: latestRun.triggerEventId,
      },
      latestRun.terminalClassification,
    );
    return decision === "REPLACE"
      ? {
          executionTaskId: task.id,
          role: latestRun.role,
          triggerEventId: latestRun.triggerEventId,
        }
      : null;
  }

  const candidate = events.findLast((event) => event.event.tag === "CANDIDATE_STATE_RECORDED");
  if (candidate !== undefined) {
    if (
      latestRun.status !== "COMPLETED" ||
      latestRun.terminalClassification !== null ||
      (latestRun.role !== "BUILDER" && latestRun.role !== "REMEDIATOR") ||
      events.filter((event) => event.event.tag === "CANDIDATE_STATE_RECORDED").length !== 1
    )
      return null;
    return {
      executionTaskId: task.id,
      role: "REVIEWER",
      triggerEventId: candidate.id,
    };
  }

  const failure = events.findLast((event) => event.event.tag === "VALIDATION_FAILED");
  if (
    latestRun.status === "FAILED" &&
    failure?.event.tag === "VALIDATION_FAILED" &&
    latestRun.terminalClassification === failure.event.classification &&
    (failure.event.classification === "TEST_FAILURE" ||
      failure.event.classification === "REVIEW_FAILURE" ||
      failure.event.classification === "CHANGE_BLOAT") &&
    semanticRepairIsAllowed(failure.event.classification, input.priorRepairClassifications ?? [])
  ) {
    return {
      executionTaskId: task.id,
      role: "REMEDIATOR",
      triggerEventId: failure.id,
    };
  }

  return null;
};

export const executionRecoveryBudgetIsExhausted = (
  latestRun: Run,
  history: readonly Run[],
  events: readonly RunEvent[],
  priorRepairClassifications: readonly string[],
): boolean => {
  if (
    latestRun.executionTaskId === null ||
    !isPostSignoffRole(latestRun.role) ||
    (latestRun.status !== "FAILED" && latestRun.status !== "BLOCKED")
  )
    return false;
  const taskRuns = history.filter(
    (run) => run.executionTaskId === latestRun.executionTaskId && isPostSignoffRole(run.role),
  );
  const latestAttempt = Math.max(...taskRuns.map((run) => run.attempt), 0);
  const latestTaskRuns = taskRuns.filter((run) => run.attempt === latestAttempt);
  if (latestTaskRuns.length !== 1 || latestTaskRuns[0]?.id !== latestRun.id) return false;
  if (
    latestRun.terminalClassification === "PROVIDER_FAILURE" ||
    latestRun.terminalClassification === "COORDINATOR_INTERRUPTED"
  )
    return (
      decideOperationalRecovery(
        history,
        {
          executionTaskId: latestRun.executionTaskId,
          role: latestRun.role,
          triggerEventId: latestRun.triggerEventId,
        },
        latestRun.terminalClassification,
      ) === "BLOCK"
    );
  const failure = events
    .filter((event) => event.runId === latestRun.id)
    .findLast((event) => event.event.tag === "VALIDATION_FAILED");
  if (failure?.event.tag !== "VALIDATION_FAILED") return false;
  const classification = failure.event.classification;
  return (
    (classification === "TEST_FAILURE" || classification === "REVIEW_FAILURE" || classification === "CHANGE_BLOAT") &&
    latestRun.terminalClassification === classification &&
    !semanticRepairIsAllowed(classification, priorRepairClassifications)
  );
};

export const executionResumeIsAllowed = (
  input: Readonly<{
    workItemStatus: WorkItem["status"];
    taskState: ExecutionTaskState;
    approvalCurrent: boolean;
    blockerResolved: boolean;
  }>,
): boolean =>
  (input.workItemStatus === "BLOCKED" || input.workItemStatus === "ACTIVE") &&
  input.taskState === "BLOCKED" &&
  input.approvalCurrent &&
  input.blockerResolved;

// Pure aggregate owner policy. An execution owner is BLOCKED only when a task
// is actually blocked and no independent work can still progress. A RUNNING
// sibling (including a between-role continuation) and an eligible TODO whose
// dependencies are satisfied both keep the owner ACTIVE. Waiting for capacity
// is not a blocker, and a TODO behind a blocked prerequisite is not eligible.
// Every caller derives these facts from one current Approval's tasks.
export const executionAggregateIsBlocked = (tasks: readonly ExecutionTask[]): boolean => {
  if (!tasks.some((task) => task.state === "BLOCKED")) return false;
  if (tasks.some((task) => task.state === "RUNNING")) return false;
  return !tasks.some((task) => executionTaskIsEligible(task, tasks));
};

// Resolve the blocker class of the selected task from its own controlling Run
// history, never from a literal or a sibling. Exhausted semantic/operational
// budgets require a new signed Approval, not a Resume of the old one; an
// operator cancellation or an environmental/precondition block may be resumed
// only while the signed material is still fresh. Unknown or absent controlling
// facts fail closed.
export const executionBlockerResolved = (
  input: Readonly<{
    taskId: ExecutionTaskId;
    history: readonly Run[];
    materialFresh: boolean;
  }>,
): boolean => {
  if (!input.materialFresh) return false;
  const runs = input.history
    .filter((run) => run.executionTaskId === input.taskId)
    .sort((left, right) => right.attempt - left.attempt);
  const last = runs[0];
  if (last !== undefined && runs[1] !== undefined && runs[1].attempt === last.attempt) {
    return false;
  }
  if (last === undefined) return false;
  if (last.status === "CANCELLED") return true;
  if (last.status !== "FAILED" && last.status !== "BLOCKED") return false;
  return last.terminalClassification === "PRECONDITION_FAILED" || last.terminalClassification === "ENVIRONMENT_BLOCKED";
};

const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

// A deterministic, proveable PLAN task-block defect is distinct from an
// operational resolution/currentness failure. Only these core owners mark a
// failure; callers classify by the typed predicate, never by "any ZodError".
const deterministicTaskBlockFailureCode = "DETERMINISTIC_PLAN_TASK_BLOCK";

export type DeterministicTaskBlockFailure = TypeError &
  Readonly<{
    readonly deterministicTaskBlockFailure: typeof deterministicTaskBlockFailureCode;
  }>;

export const deterministicTaskBlockFailure = (message: string, cause?: unknown): DeterministicTaskBlockFailure => {
  const marker: Readonly<{
    deterministicTaskBlockFailure: typeof deterministicTaskBlockFailureCode;
  }> = { deterministicTaskBlockFailure: deterministicTaskBlockFailureCode };
  return Object.assign(new TypeError(message, { cause }), marker);
};

export const isDeterministicTaskBlockFailure = (error: unknown): error is DeterministicTaskBlockFailure =>
  error instanceof TypeError &&
  "deterministicTaskBlockFailure" in error &&
  error.deterministicTaskBlockFailure === deterministicTaskBlockFailureCode;

export const parseSignedPlan = (planBytes: Uint8Array) => {
  const planText = utf8Decoder.decode(planBytes);
  const matches = [...planText.matchAll(/^[ \t]*```order-tasks[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```[ \t]*$/gm)];
  if (matches.length !== 1 || matches[0]?.[1] === undefined) {
    throw deterministicTaskBlockFailure("signed PLAN must contain exactly one order-tasks block");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(matches[0][1]);
  } catch (error) {
    throw deterministicTaskBlockFailure("order-tasks block must contain valid JSON", error);
  }
  let taskBlock: SignedTaskBlock;
  try {
    taskBlock = SignedTaskBlockSchema.parse(parsed);
  } catch (error) {
    throw deterministicTaskBlockFailure("signed task block schema is not deterministically valid", error);
  }
  const match = matches[0]!;
  return {
    taskBlock,
    prose: `${planText.slice(0, match.index)}\n${planText.slice(match.index + match[0].length)}`,
  };
};

export const parseSignedTaskBlockFromPlan = (planBytes: Uint8Array) => parseSignedPlan(planBytes).taskBlock;

/** Applicability is reviewed at R2. Only structured downstream references
 * count. The task validator proves each acceptance binding and its targets. */
export const requirementCoverageGaps = (
  schemaId: WorkItemSchemaId,
  requirements: string,
  design?: string,
  plan?: ReturnType<typeof parseSignedPlan>,
  missingRows: readonly string[] = [],
): readonly ReadinessGap[] => {
  if (!isDeliverySchema(schemaId)) return [];
  validateStageDocumentStructure(schemaId, "R2", requirements);
  const keys = new Set([...authorityDispositionOwnerRefs(schemaId, "R2", requirements), ...missingRows]);
  const gaps: ReadinessGap[] = [];
  const compare = (owner: "DESIGN" | "PLAN", refs: readonly AuthorityRef[]) => {
    const declared = new Set(refs);
    for (const key of keys) if (!declared.has(key)) gaps.push({ owner, code: "COVERAGE_REQUIRED", key });
  };
  if (design !== undefined) {
    validateStageDocumentStructure(schemaId, "DESIGN", design);
    compare("DESIGN", stageDocumentAuthorityRefs(schemaId, "DESIGN", design));
  }
  if (plan !== undefined) {
    validateStageDocumentStructure(schemaId, "PLAN", plan.prose);
    const tasks = plan.taskBlock.tasks;
    compare(
      "PLAN",
      tasks.length === 0
        ? stageDocumentAuthorityRefs(schemaId, "PLAN", plan.prose)
        : tasks.flatMap((task) => [...task.authorityRefs, ...task.acceptanceRefs]),
    );
  }
  return gaps;
};

export const requireRequirementCoverage = (
  schemaId: WorkItemSchemaId,
  requirements: string,
  design?: string,
  plan?: ReturnType<typeof parseSignedPlan>,
): void => {
  const gaps = requirementCoverageGaps(schemaId, requirements, design, plan);
  if (!gaps.length) return;
  const owner = gaps[0].owner;
  const omitted = gaps.filter((gap) => gap.owner === owner).map((gap) => gap.key);
  const message = owner + " omits applicable requirement keys: " + omitted.join(", ");
  throw owner === "PLAN" ? deterministicTaskBlockFailure(message) : new TypeError(message);
};

export type TaskValidationPurpose = "REVIEW" | "DELIVERY";

export const admitSignedTaskBlockForSchema = (
  schemaId: WorkItem["schemaId"],
  block: SignedTaskBlock,
  purpose: TaskValidationPurpose = "DELIVERY",
): SignedTaskBlock => {
  if (!isDeliverySchema(schemaId)) return block;

  if (block.tasks.length === 0 && purpose !== "REVIEW") {
    throw deterministicTaskBlockFailure("current Change/Defect PLAN requires at least one signed task");
  }
  for (const task of block.tasks) {
    if (task.id.length === 0 || task.id !== task.id.trim()) {
      throw deterministicTaskBlockFailure("current v2 signed task id must be trimmed and non-empty");
    }
    if (task.objective.length === 0 || task.objective !== task.objective.trim()) {
      throw deterministicTaskBlockFailure("current v2 signed task objective must be trimmed and non-empty");
    }
    for (const [field, count] of [
      ["scope", task.scope.length],
      ["acceptanceRefs", task.acceptanceRefs.length],
      ["changeSurface", task.changeSurface.length],
      ["gateIds", task.gateIds.length],
      ["authorityRefs", task.authorityRefs.length],
      ["concernIds", task.concernIds.length],
    ] as const) {
      if (count === 0) {
        throw deterministicTaskBlockFailure(`current v2 signed task ${task.id} requires non-empty ${field}`);
      }
    }
  }
  return block;
};

/** §40.3 signed operation-carrier admission over already-canonical facts.
 * Only existing signed tasks without either carrier keep §38 semantics.
 * New PLANs always require complete bindings. When present, every
 * operation id must resolve in the signed manifest operations record, unique
 * operation ids are required, and each signed acceptanceRef has exactly one
 * criterion binding whose unique (kind, id) targets resolve per kind in signed
 * gateIds/operationIds, with signed READ_ONLY observers for shared effects.
 * This pure grammar/membership owner makes no filesystem or effect judgment. */
export const signedOperationCarrierIsAdmitted = (
  task: Pick<ExecutionTask, "acceptanceRefs" | "gateIds" | "operationIds" | "criterionProofs">,
  admittedOperationIds: ReadonlySet<OperationId>,
  operations: ReadonlyMap<OperationId, Operation>,
  phase: "PLAN" | "SIGNED" = "SIGNED",
): void => {
  const operationIds = task.operationIds ?? [];
  const proofs = task.criterionProofs ?? [];
  if (phase === "SIGNED" && task.operationIds === undefined && task.criterionProofs === undefined) return;
  if (new Set(operationIds).size !== operationIds.length) {
    throw deterministicTaskBlockFailure("signed task operation ids must be unique");
  }
  const signedOperationIds = new Set<OperationId>(operationIds);
  const signedGateIds = new Set<string>(task.gateIds);
  for (const operationId of operationIds) {
    if (!admittedOperationIds.has(operationId) || !operations.has(operationId)) {
      throw deterministicTaskBlockFailure(`signed task references unresolved manifest operation ${operationId}`);
    }
  }
  const bound = new Set<string>();
  const targets = new Set<string>();
  for (const binding of proofs) {
    if (bound.has(binding.acceptanceRef)) {
      throw deterministicTaskBlockFailure(`more than one criterion proof binds ${binding.acceptanceRef}`);
    }
    bound.add(binding.acceptanceRef);
    if (!task.acceptanceRefs.includes(binding.acceptanceRef)) {
      throw deterministicTaskBlockFailure(`criterion proof binds an unsigned acceptanceRef ${binding.acceptanceRef}`);
    }
    const targetIds = binding.targets.map((target) => `${target.kind}:${target.id}`);
    // (kind, id) uniqueness per binding; the union across all bindings is the
    // cumulative set each §40.4 proof must discharge.
    if (targetIds.length === 0 || new Set(targetIds).size !== targetIds.length) {
      throw deterministicTaskBlockFailure("criterion proof requires nonempty unique targets");
    }
    for (const target of binding.targets) {
      // §40.3/F2: resolve per kind. A merged gate+operation union would let a
      // foreign id pass by colliding with the other registry's id.
      if (target.kind === "GATE") {
        if (!signedGateIds.has(target.id)) {
          throw deterministicTaskBlockFailure(`criterion proof target gate ${target.id} is not a signed gate`);
        }
      } else if (target.kind === "OPERATION") {
        if (!signedOperationIds.has(target.id)) {
          throw deterministicTaskBlockFailure(
            `criterion proof target operation ${target.id} is not a signed operation`,
          );
        }
      } else {
        throw deterministicTaskBlockFailure(`criterion proof target kind ${String(target.kind)} is not admitted`);
      }
      if (signedGateIds.has(target.id) && signedOperationIds.has(target.id)) {
        throw deterministicTaskBlockFailure(
          `criterion proof target ${target.id} is ambiguous between a gate and an operation`,
        );
      }
      targets.add(`${target.kind}:${target.id}`);
    }
  }
  for (const acceptanceRef of task.acceptanceRefs) {
    if (!bound.has(acceptanceRef)) {
      throw deterministicTaskBlockFailure(`signed acceptanceRef ${acceptanceRef} lacks a criterion proof binding`);
    }
  }
  // §40.1/§40.3: an effectKey signs a shared/external mutation, paired with a
  // different signed READ_ONLY observer in the same task. The observer, never
  // the mutation, is the criterion target so independent review survives
  // producer loss. Unresolved, foreign or ambiguous bindings are sign-off
  // defects (SPEC_INVALID), never silently repaired here.
  for (const operationId of operationIds) {
    const declaration = operations.get(operationId);
    if (declaration === undefined) continue; // already rejected above
    const hasEffectKey = declaration.effectKey !== undefined;
    const observerId = declaration.observeOperationId;
    if (hasEffectKey !== (observerId !== undefined)) {
      throw deterministicTaskBlockFailure(`operation ${operationId} has an unresolved effect/observer pair`);
    }
    if (!hasEffectKey || observerId === undefined) continue;
    if (declaration.classification === "READ_ONLY") {
      throw deterministicTaskBlockFailure(`READ_ONLY operation ${operationId} cannot declare a shared effect`);
    }
    if (observerId === operationId) {
      throw deterministicTaskBlockFailure(`operation ${operationId} cannot observe its own shared effect`);
    }
    const observer = operations.get(observerId);
    if (observer === undefined) {
      throw deterministicTaskBlockFailure(`operation ${operationId} references an unresolved observer ${observerId}`);
    }
    if (observer.classification !== "READ_ONLY") {
      throw deterministicTaskBlockFailure(`observer ${observerId} is not a signed READ_ONLY operation`);
    }
    if (!signedOperationIds.has(observerId) || signedGateIds.has(observerId)) {
      throw deterministicTaskBlockFailure(`observer ${observerId} is not an unambiguous signed operation of this task`);
    }
    if (!targets.has(`OPERATION:${observerId}`)) {
      throw deterministicTaskBlockFailure(`observer ${observerId} is not a criterion proof target`);
    }
    if (targets.has(`OPERATION:${operationId}`)) {
      throw deterministicTaskBlockFailure(`shared mutation ${operationId} cannot be a criterion proof target`);
    }
  }
};

/** CL-R06: normal Start/Continue are scheduler-owned, not operator actions.
 * Only genuine interruption/cancellation, resolved-hold Resume and exhausted
 * entitlement recovery remain admitted operator predicates. */
export const executionTaskActionIsAdmitted = (
  workItem: Pick<WorkItem, "stage" | "status">,
  task: Pick<ExecutionTask, "state">,
  action: ExecutionTaskAction,
  latestRun: Run | null,
  active: boolean,
): boolean => {
  if (workItem.stage !== "EXECUTION") return false;
  switch (action) {
    case "START":
    case "CONTINUE":
      return false;
    case "CANCEL":
      return workItem.status === "ACTIVE" && task.state === "RUNNING" && latestRun !== null && active;
    case "RESUME":
      return task.state === "BLOCKED" && latestRun !== null && !active;
    case "RETURN_EXHAUSTED":
      return workItem.status === "BLOCKED" && task.state === "BLOCKED" && latestRun !== null && !active;
  }
};

/** P6 §38.1/§12: readiness and sign-off bind exact canonical identities. The
 * conformed R3 output, its applicable conformed PLAN dependency, the original
 * conformed material closure and the committed rematerialized closure are
 * distinct identity domains. The producer proves the committed bytes and the
 * one-to-one conformed -> committed correspondence; this pure owner admits
 * only those exact proved facts. Semantic criterion adequacy is R3's independent
 * determination, not a gate-count, path-overlap or criterion-registry proxy. */
type ConformedArtifactIdentity = Readonly<{ id: string; role: ArtifactRef["role"]; sha256: Sha256 }>;

export type CriterionVerificationSignoff = Readonly<{
  tasks: readonly Readonly<{
    id: string;
    acceptanceRefs: readonly AuthorityRef[];
    gateIds: readonly string[];
  }>[];
  conformedR3: ConformedArtifactIdentity;
  conformedPlan: ConformedArtifactIdentity;
  conformedClosureArtifactRefIds: readonly string[];
  committedR3: ConformedArtifactIdentity;
  committedPlan: ConformedArtifactIdentity;
  committedClosureArtifactRefIds: readonly string[];
  /** Proved conformed ArtifactRefId -> committed ArtifactRefId correspondence,
   * built from the actual committed-byte rematerialization, never re-derived
   * here from path/hash equality. */
  rematerializedFrom: ReadonlyMap<string, string>;
  baselineCommit: string;
  resolvedAcceptanceRefs: ReadonlySet<AuthorityRef>;
  workItemSourceBound: boolean;
}>;

export const assertCriterionVerificationSufficiency = (input: CriterionVerificationSignoff): void => {
  const conformed = [input.conformedR3, input.conformedPlan];
  const committed = [input.committedR3, input.committedPlan];
  for (const identity of [...conformed, ...committed]) {
    if (identity.id.length === 0 || identity.sha256.length === 0) {
      throw deterministicTaskBlockFailure("criterion verification requires exact conformed and committed identities");
    }
  }
  if (
    input.conformedR3.role !== "R3" ||
    input.conformedPlan.role !== "PLAN" ||
    input.committedR3.role !== "R3" ||
    input.committedPlan.role !== "PLAN" ||
    input.baselineCommit.length === 0 ||
    !input.workItemSourceBound
  ) {
    throw deterministicTaskBlockFailure(
      "criterion verification requires exact current PLAN/R3 roles, baseline and source binding",
    );
  }
  // The exact applicable conformed PLAN dependency and the conformed R3 output
  // are both members of the original conformed closure. The committed domain is
  // checked separately through the proved rematerialization mapping.
  if (
    !input.conformedClosureArtifactRefIds.includes(input.conformedR3.id) ||
    !input.conformedClosureArtifactRefIds.includes(input.conformedPlan.id)
  ) {
    throw Object.assign(new TypeError("conformed R3 output or PLAN dependency is outside the conformed closure"), {
      defect: true as const,
    });
  }
  const conformedIds = new Set(input.conformedClosureArtifactRefIds);
  const committedIds = new Set(input.committedClosureArtifactRefIds);
  if (
    conformedIds.size !== input.conformedClosureArtifactRefIds.length ||
    committedIds.size !== input.committedClosureArtifactRefIds.length ||
    input.rematerializedFrom.size !== conformedIds.size ||
    committedIds.size !== conformedIds.size
  ) {
    throw Object.assign(new TypeError("committed closure cannot correspond one-to-one to the conformed closure"), {
      defect: true as const,
    });
  }
  const mappedCommitted = new Set<string>();
  for (const conformedId of conformedIds) {
    const committedId = input.rematerializedFrom.get(conformedId);
    if (committedId === undefined || !committedIds.has(committedId) || mappedCommitted.has(committedId)) {
      throw Object.assign(new TypeError("conformed material lacks a unique committed rematerialization identity"), {
        defect: true as const,
      });
    }
    mappedCommitted.add(committedId);
  }
  if (
    input.rematerializedFrom.get(input.conformedR3.id) !== input.committedR3.id ||
    input.rematerializedFrom.get(input.conformedPlan.id) !== input.committedPlan.id
  ) {
    throw Object.assign(new TypeError("committed R3/PLAN identities are not the rematerialized conformed roots"), {
      defect: true as const,
    });
  }
  const taskIds = new Set<string>();
  for (const task of input.tasks) {
    if (task.id.length === 0 || taskIds.has(task.id))
      throw deterministicTaskBlockFailure("criterion verification requires unique signed task identities");
    taskIds.add(task.id);
    for (const ref of task.acceptanceRefs) {
      // The canonical signed resolver is the sole admission authority for a
      // criterion; an unresolved or ambiguous carrier cannot establish the
      // proposition and refuses readiness/sign-off.
      if (!input.resolvedAcceptanceRefs.has(ref))
        throw deterministicTaskBlockFailure(`signed criterion ${ref} does not resolve through signed authority`);
    }
    if (task.acceptanceRefs.length > 0 && task.gateIds.length === 0)
      throw deterministicTaskBlockFailure(
        `signed task ${task.id} has acceptance criteria without an executable verification gate`,
      );
  }
};

/** P6 §38.1/38.3: final settlement validates the mechanical authority/evidence
 * boundary over actual current facts. Every signed criterion resolves through
 * the canonical resolver, every signed gate has evidence on the exact candidate
 * run, and the current independent reviewer evidence comes from that same run
 * with its actual identity. Semantic sufficiency is R3's sign-off determination;
 * this predicate never infers coverage from a green gate or a generic reviewer. */
export const criterionProofIsAdmitted = (
  input: Readonly<{
    task: Pick<ExecutionTask, "id" | "acceptanceRefs" | "gateIds">;
    resolvedAcceptanceRefs: ReadonlySet<AuthorityRef>;
    member: Readonly<{ executionTaskId: ExecutionTaskId; candidateEventId: RunEventId; runId: RunId }>;
    candidate: Readonly<{ runId: RunId; eventId: RunEventId }>;
    gates: readonly Readonly<{ runId: RunId; gateId: string; evidence: readonly EvidenceRef[] }>[];
    reviewer: Readonly<{
      runId: RunId;
      eventId: RunEventId;
      role: RunRole;
      workItemId: WorkItemId;
      executionTaskId: ExecutionTaskId | null;
      baselineCommit: GitCommit;
      evidence: readonly EvidenceRef[];
    }> | null;
    workItemId: WorkItemId;
    baselineCommit: GitCommit;
  }>,
): boolean => {
  const refs = input.task.acceptanceRefs;
  if (refs.length === 0 || new Set(refs).size !== refs.length) return false;
  if (!refs.every((ref) => input.resolvedAcceptanceRefs.has(ref))) return false;
  if (input.member.executionTaskId !== input.task.id) return false;
  if (input.candidate.runId !== input.member.runId || input.candidate.eventId !== input.member.candidateEventId)
    return false;
  if (input.task.gateIds.length === 0 || new Set(input.task.gateIds).size !== input.task.gateIds.length) return false;
  for (const gateId of input.task.gateIds) {
    if (
      !input.gates.some(
        (gate) => gate.runId === input.candidate.runId && gate.gateId === gateId && gate.evidence.length > 0,
      )
    )
      return false;
  }
  const reviewer = input.reviewer;
  if (reviewer === null || reviewer.role !== "REVIEWER") return false;
  if (reviewer.workItemId !== input.workItemId || reviewer.baselineCommit !== input.baselineCommit) return false;
  if (reviewer.executionTaskId !== input.task.id || reviewer.runId !== input.candidate.runId) return false;
  if (reviewer.evidence.length === 0) return false;
  return true;
};

/**
 * §40.3/§40.4: the single pure proof-eligibility decision for an extended task.
 * Two exact phases share one identity/lineage/evidence/ordering decision without
 * fabricating a member commit:
 * - PROSPECTIVE: admitting the live REVIEWER turn over a recorded candidate
 *   state. `member` is that CANDIDATE_STATE_RECORDED event on its producer Run,
 *   `candidateState` is the same event, and no REVIEW_PASSED/candidate commit
 *   exists yet.
 * - RETROSPECTIVE: verifying a committed candidate member. `member` is the
 *   CANDIDATE_RECORDED commit on the reviewer Run citing `candidateState`, and
 *   `review` is the REVIEW_PASSED on that Run.
 * It resolves the exact signed task/Approval, the candidate state, the
 * producer/reviewer/QA-linked reviewer lineage, signed operation class, exact
 * admitted request/outcome, latest-attempt ordering and hash-verified immutable
 * evidence into one offered event-id set and one cumulative bound-target set.
 * The reviewer alone judges semantics; every identity/evidence/ordering check
 * here is mechanical. Callers must pass only RunEventIds whose evidence was read
 * back and hash verified, and must not re-derive this lineage or offer ids
 * outside the returned set. Historical carriers keep §38 semantics;
 * evidence-only no-op members carry no obligation.
 */
export type CriterionProofEligibility =
  | Readonly<{ tag: "HISTORICAL" | "NO_OP" }>
  | Readonly<{ tag: "INELIGIBLE"; detail: string }>
  | Readonly<{
      tag: "ELIGIBLE";
      /** Exact RunEventIds the reviewer may cite for a bound criterion target. */
      offeredProofEventIds: ReadonlySet<RunEventId>;
      /** Cumulative `${kind}:${id}` target keys that citations must cover. */
      boundTargets: ReadonlySet<string>;
    }>;

/** §40.4: both the live verdict and settlement must cite exactly one
 * hash-verified, offered event for each distinct signed proof target. */
export const criterionCitationFailure = (
  decision: Extract<CriterionProofEligibility, { tag: "ELIGIBLE" }>,
  citations: readonly RunEventId[] | undefined,
  events: readonly RunEvent[],
): string | null => {
  if (!citations?.length) return "REVIEW_PASSED lacks criterion proof citations for an extended task";
  const remaining = new Set(decision.boundTargets);
  for (const id of citations) {
    if (!decision.offeredProofEventIds.has(id)) return `unoffered criterion proof citation ${id}`;
    const payload = events.find((event) => event.id === id)?.event;
    let key: string;
    if (payload?.tag === "GATE_PASSED") key = `GATE:${payload.gateId}`;
    else if (payload?.tag === "OPERATION_RESULT" && payload.result === "EXECUTED")
      key = `OPERATION:${payload.operationId}`;
    else return `invalid criterion proof citation ${id}`;
    if (!remaining.delete(key)) return `duplicate or unbound criterion proof citation for target ${key}`;
  }
  return remaining.size === 0 ? null : `missing criterion proof citation for ${[...remaining].join(", ")}`;
};

export type CriterionProofEligibilityInput = Readonly<{
  /** Distinguishes prospective candidate-state review from committed-member verification. */
  phase: "PROSPECTIVE" | "RETROSPECTIVE";
  task: Pick<ExecutionTask, "id" | "approvalId" | "acceptanceRefs" | "gateIds" | "operationIds" | "criterionProofs">;
  approval: Pick<Approval, "id" | "workItemId">;
  /**
   * PROSPECTIVE: CANDIDATE_STATE_RECORDED event and its producer Run.
   * RETROSPECTIVE: CANDIDATE_RECORDED commit event and its owning reviewer Run.
   */
  member: Readonly<{ event: RunEvent; run: Run }>;
  /** The current REVIEWER Run producing/continuing the verdict. */
  reviewerRun: Run;
  /** REVIEW_PASSED verdict when admitting; absent while rendering reviewer input. */
  review: RunEvent | null;
  /** The exact candidate state: the member itself when prospective, its cited state when retrospective. */
  candidateState: RunEvent | null;
  runs: readonly Run[];
  events: readonly RunEvent[];
  /** Admitted QA review history supplying REVIEW_STARTED / QA_REVIEW_REQUESTED linkage. */
  candidateReviewEvents: readonly CandidateReviewEvent[];
  /** RunEventIds whose evidence was read back and hash verified by the caller. */
  verifiedEvidenceEventIds: ReadonlySet<RunEventId>;
  /** Declarations from the exact signed manifest, scoped below to this task. */
  operations: ReadonlyMap<OperationId, Operation>;
}>;

export const criterionProofEligibility = (input: CriterionProofEligibilityInput): CriterionProofEligibility => {
  const refuse = (detail: string): CriterionProofEligibility => ({ tag: "INELIGIBLE", detail });
  const { phase, task, approval, member, reviewerRun, review, candidateState, runs, events, candidateReviewEvents } =
    input;
  const bindings = task.criterionProofs;
  // Absent carrier: historical §38 task, no citation obligation. A present
  // empty carrier is rejected at sign-off by signedOperationCarrierIsAdmitted.
  if (bindings === undefined) return { tag: "HISTORICAL" };
  // §40.4 V1 no-op stays evidence-only even when it carries acceptanceRefs.
  if (member.event.event.tag === "TASK_ALREADY_SATISFIED") return { tag: "NO_OP" };

  if (task.approvalId !== approval.id) return refuse("task is not under the exact Approval");
  if (member.run.workItemId !== approval.workItemId || member.run.executionTaskId !== task.id)
    return refuse("member Run is outside the exact signed task/Approval");
  if (member.event.runId !== member.run.id) return refuse("member commit event is outside its Run");
  if (
    reviewerRun.workItemId !== approval.workItemId ||
    reviewerRun.executionTaskId !== task.id ||
    reviewerRun.role !== "REVIEWER"
  )
    return refuse("reviewer Run is not the exact task reviewer");
  if (review !== null && (review.runId !== reviewerRun.id || review.event.tag !== "REVIEW_PASSED"))
    return refuse("verdict is not REVIEW_PASSED on the reviewer Run");
  if (candidateState === null || candidateState.event.tag !== "CANDIDATE_STATE_RECORDED")
    return refuse("member lacks its exact candidate state");
  if (phase === "PROSPECTIVE") {
    if (member.event.event.tag !== "CANDIDATE_STATE_RECORDED")
      return refuse("prospective member is not the recorded candidate state");
    if (candidateState.id !== member.event.id || candidateState.runId !== member.run.id)
      return refuse("prospective member is not the exact candidate state of its Run");
  } else {
    if (member.event.event.tag !== "CANDIDATE_RECORDED") return refuse("member commit is not a candidate record");
    if (member.run.id !== reviewerRun.id || review === null || review.sequence >= member.event.sequence)
      return refuse("member lacks a preceding verdict on its own reviewer Run");
    if (candidateState.id !== member.event.event.candidateStateEventId)
      return refuse("member cites a foreign candidate state");
  }

  const bound = new Set<string>();
  const gateTargets = new Set<string>();
  const operationTargets = new Set<string>();
  const signedOperationIds = new Set(task.operationIds ?? []);
  const observers = new Set<OperationId>();
  for (const id of signedOperationIds) {
    const operation = input.operations.get(id);
    if (operation === undefined) return refuse("signed operation lacks a declaration");
    if (operation.classification === "MUTATING" && operation.effectKey !== undefined) {
      if (operation.observeOperationId === undefined) return refuse("shared operation lacks its observer");
      observers.add(operation.observeOperationId);
    }
  }
  const signedGateIds = new Set(task.gateIds);
  for (const binding of bindings) {
    if (bound.has(binding.acceptanceRef) || !task.acceptanceRefs.includes(binding.acceptanceRef))
      return refuse("criterion binding is duplicate or binds an unsigned acceptanceRef");
    bound.add(binding.acceptanceRef);
    const keys = binding.targets.map((target) => `${target.kind}:${target.id}`);
    if (keys.length === 0 || new Set(keys).size !== keys.length)
      return refuse("criterion binding targets are empty or duplicate");
    for (const target of binding.targets) {
      if (target.kind === "GATE") {
        if (!signedGateIds.has(target.id) || signedOperationIds.has(target.id))
          return refuse("gate target is not an unambiguous signed gate");
        gateTargets.add(target.id);
      } else if (target.kind === "OPERATION") {
        if (!signedOperationIds.has(target.id) || signedGateIds.has(target.id))
          return refuse("operation target is not an unambiguous signed operation");
        operationTargets.add(target.id);
      } else {
        return refuse("criterion target kind is not admitted");
      }
    }
  }
  if (task.acceptanceRefs.some((ref) => !bound.has(ref))) return refuse("signed acceptanceRef lacks a binding");
  const boundTargets = new Set<string>([
    ...[...gateTargets].map((id) => `GATE:${id}`),
    ...[...operationTargets].map((id) => `OPERATION:${id}`),
  ]);

  const producer = runs.find((run) => run.id === candidateState.runId);
  if (
    producer === undefined ||
    (producer.role !== "BUILDER" && producer.role !== "REMEDIATOR") ||
    producer.workItemId !== approval.workItemId ||
    producer.executionTaskId !== task.id ||
    producer.baselineCommit !== reviewerRun.baselineCommit ||
    producer.attempt >= reviewerRun.attempt
  )
    return refuse("candidate state lacks its exact producer");

  // A QA request names the committed member, whose payload cites the state.
  // Operational replacements share that exact trigger and submission. A
  // sibling review of the same bytes under another request confers no proof.
  const reviewers = new Map([[reviewerRun.id, reviewerRun.attempt]]);
  if (reviewerRun.triggerEventId !== candidateState.id) {
    const trigger = events.find((event) => event.id === reviewerRun.triggerEventId);
    if (trigger?.event.tag !== "CANDIDATE_RECORDED" || trigger.event.candidateStateEventId !== candidateState.id)
      return refuse("reviewer trigger does not identify the candidate state");
    const submissionFor = (run: Run) => {
      const starts = candidateReviewEvents.filter(
        (entry) =>
          entry.approvalId === approval.id && entry.event.tag === "REVIEW_STARTED" && entry.event.runId === run.id,
      );
      const start = starts[0];
      if (starts.length !== 1 || start?.event.tag !== "REVIEW_STARTED") return undefined;
      const { submissionId } = start.event;
      return candidateReviewEvents.find(
        (entry) => entry.approvalId === approval.id && entry.id === submissionId && entry.sequence < start.sequence,
      );
    };
    const submission = submissionFor(reviewerRun);
    if (submission?.event.tag !== "QA_REVIEW_REQUESTED" && submission?.event.tag !== "SUBMIT")
      return refuse("candidate replay lacks an exact reviewer admission");
    if (submission.event.tag === "QA_REVIEW_REQUESTED") {
      if (submission.event.taskId !== task.id || submission.event.candidateEventId !== trigger.id)
        return refuse("QA review request references another candidate member");
      for (const run of runs) {
        if (
          run.role === "REVIEWER" &&
          run.workItemId === approval.workItemId &&
          run.executionTaskId === task.id &&
          run.baselineCommit === reviewerRun.baselineCommit &&
          run.triggerEventId === trigger.id &&
          run.attempt < reviewerRun.attempt &&
          submissionFor(run)?.id === submission.id
        )
          reviewers.set(run.id, run.attempt);
      }
    }
  }

  const beforeReview = (event: RunEvent): boolean =>
    review === null || event.runId !== reviewerRun.id || event.sequence < review.sequence;
  const isImmutable = (event: RunEvent): boolean =>
    "evidence" in event.event && event.event.evidence.length > 0 && input.verifiedEvidenceEventIds.has(event.id);
  const offered = new Set<RunEventId>();
  for (const event of events) {
    if (
      beforeReview(event) &&
      isImmutable(event) &&
      event.event.tag === "GATE_PASSED" &&
      gateTargets.has(event.event.gateId) &&
      event.runId === reviewerRun.id
    )
      offered.add(event.id);
  }
  for (const operationId of operationTargets) {
    // §8 orders Runs by task-local attempt. Only compare sequences inside
    // that Run. Select the last attempt before checking outcome and evidence
    // so an unresolved, refused or unverifiable successor defeats stale proof.
    const classification = input.operations.get(operationId)?.classification;
    let latest: RunEvent | undefined;
    let latestAttempt = -1;
    for (const event of events) {
      if (
        (event.event.tag !== "OPERATION_REQUESTED" && event.event.tag !== "OPERATION_RESULT") ||
        event.event.operationId !== operationId ||
        !beforeReview(event)
      )
        continue;
      const attempt =
        classification === "READ_ONLY"
          ? reviewers.get(event.runId)
          : event.runId === producer.id && event.sequence < candidateState.sequence
            ? producer.attempt
            : undefined;
      if (attempt === undefined || attempt < latestAttempt) continue;
      if (latest && latest.runId === event.runId && event.sequence < latest.sequence) continue;
      latest = event;
      latestAttempt = attempt;
    }
    if (latest?.event.tag !== "OPERATION_RESULT" || latest.event.result !== "EXECUTED" || !isImmutable(latest))
      continue;
    const result = latest.event;
    // Only observers bound by this task must positively establish desired state.
    if (observers.has(operationId) && result.exitCode !== 0) continue;
    const request = events.find((event) => event.id === result.requestEventId);
    if (
      request?.event.tag !== "OPERATION_REQUESTED" ||
      request.runId !== latest.runId ||
      request.sequence >= latest.sequence ||
      request.event.operationId !== operationId ||
      request.event.operationClass !== classification
    )
      continue;
    offered.add(latest.id);
  }
  return { tag: "ELIGIBLE", offeredProofEventIds: offered, boundTargets };
};
