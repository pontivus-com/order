import {
  type ApprovalId,
  type ArtifactRef,
  type AuthorityRef,
  type CandidateReviewEventId,
  type EvidenceRef,
  type ExecutionTask,
  type ExecutionTaskAction,
  type ExecutionTaskId,
  type ExecutionTaskState,
  type GitCommit,
  qaAssessmentsAreAdmitted,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  type RunEventPayloadTag,
  type RunId,
  type RunRole,
  type Sha256,
  type SignedTaskBlock,
  SignedTaskBlockSchema,
  type ValidationClassification,
  type WorkItem,
  type WorkItemId,
  type WorkOutcome,
} from "./contracts.ts";
import {
  type RunEventPayloadJsonSchemaOptions,
  runEventPayloadJsonSchemaTextForTags,
  runEventPayloadSchemaForTags,
} from "./provider-contract.ts";

export const successfulTaskStates = new Set<ExecutionTaskState>(["CANDIDATE_DONE", "ALREADY_SATISFIED"]);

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
      authorityRefs: [...task.authorityRefs],
      concernIds: [...task.concernIds],
      state: "TODO",
    };
  });
};

export const dependencyIsSatisfied = (state: ExecutionTaskState): boolean => successfulTaskStates.has(state);

export const executionTaskIsEligible = (task: ExecutionTask, tasks: readonly ExecutionTask[]): boolean => {
  if (task.state !== "TODO") return false;
  const byId = new Map(tasks.map((candidate) => [candidate.id, candidate] as const));
  return task.dependsOn.every((dependencyId) => {
    const dependency = byId.get(dependencyId);
    return dependency !== undefined && dependencyIsSatisfied(dependency.state);
  });
};

export const aggregateTaskCompletion = (
  tasks: readonly ExecutionTask[],
): Readonly<{ complete: boolean; outcome: WorkOutcome | null }> => {
  if (tasks.length === 0 || !tasks.every((task) => dependencyIsSatisfied(task.state))) {
    return { complete: false, outcome: null };
  }

  return {
    complete: true,
    outcome: tasks.every((task) => task.state === "ALREADY_SATISFIED") ? "ALREADY_SATISFIED" : "CANDIDATE_DONE",
  };
};

const roleProviderTags: Readonly<Record<RunRole, readonly RunEventPayloadTag[]>> = {
  STAGE: [
    "AGENT_MESSAGE_FINAL",
    "HUMAN_INPUT_REQUESTED",
    "ARTIFACT_PROPOSAL_CREATED",
    "STAGE_OUTCOME_PROPOSED",
    "STAGE_COMPLETED",
    "STAGE_BLOCKED",
    "OBSERVATION_RECORDED",
  ],
  BUILDER: [
    "AGENT_MESSAGE_FINAL",
    "TASK_ALREADY_SATISFIED",
    "GATE_CHECKPOINT_REQUESTED",
    "STAGE_BLOCKED",
    "OBSERVATION_RECORDED",
  ],
  REVIEWER: ["REVIEW_PASSED", "REVIEW_FAILED", "OBSERVATION_RECORDED"],
  REMEDIATOR: ["AGENT_MESSAGE_FINAL", "STAGE_BLOCKED", "OBSERVATION_RECORDED"],
};

/** The single role-to-provider-tag policy used by admission and prompt projection. */
export const providerTagsForRole = (role: RunRole): readonly RunEventPayloadTag[] => roleProviderTags[role];

export const stageProviderTags = new Set(roleProviderTags.STAGE);

export const builderProviderTags = new Set(roleProviderTags.BUILDER);

export const remediatorProviderTags = new Set(roleProviderTags.REMEDIATOR);

export const reviewerProviderTags = new Set(roleProviderTags.REVIEWER);

const providerEventSchemaOptionsForRole = (
  role: RunRole,
  context: RunEventPayloadJsonSchemaOptions = {},
): RunEventPayloadJsonSchemaOptions =>
  role === "STAGE"
    ? {
        // The owning stage is admitted from current canonical material, never from
        // the role tag. Dropping this constraint allowed a valid-shaped STAGE_BLOCKED
        // or STAGE_COMPLETED for a foreign stage.
        stageBlockedOwningStage: context.stageBlockedOwningStage,
        stageCompletion: context.stageCompletion,
        admittedProposalTuples: context.admittedProposalTuples,
        admittedEvidenceRefs: context.admittedEvidenceRefs ?? [],
      }
    : role === "REVIEWER"
      ? {
          requireReviewerMinimumChange: true,
          qaFindingIds: context.qaFindingIds,
          forbidQaAssessments: context.qaFindingIds === undefined,
          admittedEvidenceRefs: context.admittedEvidenceRefs ?? [],
        }
      : {
          // BUILDER/REMEDIATOR are execution roles: their only admitted block owner is
          // EXECUTION and their only admitted checkpoint gates are signed task gateIds.
          stageBlockedOwningStage: "EXECUTION" as const,
          admittedGateIds: context.admittedGateIds,
          admittedEvidenceRefs: context.admittedEvidenceRefs ?? [],
        };

/**
 * The exact canonical JSON Schema item projection sent to a provider for a
 * role. Contextual proposal tuples and submitted QA finding IDs are supplied by
 * the stage/execution owners from canonical facts; the same options drive the
 * FORMAT_REPAIR projection and the runtime admission below.
 */
export const providerEventJsonSchemaTextForRole = (
  role: RunRole,
  context: RunEventPayloadJsonSchemaOptions = {},
): string =>
  runEventPayloadJsonSchemaTextForTags(providerTagsForRole(role), providerEventSchemaOptionsForRole(role, context));

/** Runtime role projection used to reject valid-shaped but forbidden provider branches. */
export const providerEventSchemaForRole = (role: RunRole, context: RunEventPayloadJsonSchemaOptions = {}) =>
  runEventPayloadSchemaForTags(providerTagsForRole(role), providerEventSchemaOptionsForRole(role, context));

export const providerEventIsAdmitted = (
  role: RunRole,
  payload: RunEventPayload,
  context: RunEventPayloadJsonSchemaOptions = {},
): boolean => providerEventSchemaForRole(role, context).safeParse(payload).success;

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

  // P6 §§10/25/38.3: mutually exclusive controlling terminal actions. This
  // runs even when no checkpoint was requested, so duplicate or contradictory
  // valid-shaped blocks/no-ops cannot reach event settlement or gate effects.
  if (blocks.length > 1) throw new TypeError("turn may emit at most one STAGE_BLOCKED");
  if (noOps.length > 1) throw new TypeError("turn may emit at most one TASK_ALREADY_SATISFIED");
  if (requests.length > 1) throw new TypeError("turn may emit at most one execution checkpoint");
  if (Number(blocks.length > 0) + Number(noOps.length > 0) + Number(requests.length > 0) > 1) {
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

export const decideOperationalRecovery = (history: readonly Run[], key: OperationalActionKey): "REPLACE" | "BLOCK" => {
  const losses = history.filter(
    (run) =>
      sameActionKey(run, key) &&
      (run.terminalClassification === "PROVIDER_FAILURE" || run.terminalClassification === "COORDINATOR_INTERRUPTED"),
  ).length;
  if (losses === 0) {
    throw new TypeError("operational recovery requires a recorded operational loss");
  }
  return losses === 1 ? "REPLACE" : "BLOCK";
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
    const decision = decideOperationalRecovery(input.runHistory, {
      executionTaskId: task.id,
      role: latestRun.role,
      triggerEventId: latestRun.triggerEventId,
    });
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
      decideOperationalRecovery(history, {
        executionTaskId: latestRun.executionTaskId,
        role: latestRun.role,
        triggerEventId: latestRun.triggerEventId,
      }) === "BLOCK"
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
  const satisfied = new Set(tasks.filter((task) => dependencyIsSatisfied(task.state)).map((task) => task.id));
  return !tasks.some((task) => task.state === "TODO" && task.dependsOn.every((id) => satisfied.has(id)));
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

export const admitSignedTaskBlockForSchema = (
  schemaId: WorkItem["schemaId"],
  block: SignedTaskBlock,
): SignedTaskBlock => {
  if (schemaId !== "change-v2" && schemaId !== "defect-v2") return block;

  if (block.tasks.length === 0) {
    throw deterministicTaskBlockFailure("current v2 Change/Defect PLAN requires at least one signed task");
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
    throw deterministicTaskBlockFailure("conformed R3 output or PLAN dependency is outside the conformed closure");
  }
  const conformedIds = new Set(input.conformedClosureArtifactRefIds);
  const committedIds = new Set(input.committedClosureArtifactRefIds);
  if (
    conformedIds.size !== input.conformedClosureArtifactRefIds.length ||
    committedIds.size !== input.committedClosureArtifactRefIds.length ||
    input.rematerializedFrom.size !== conformedIds.size ||
    committedIds.size !== conformedIds.size
  ) {
    throw deterministicTaskBlockFailure("committed closure must correspond one-to-one to the conformed closure");
  }
  const mappedCommitted = new Set<string>();
  for (const conformedId of conformedIds) {
    const committedId = input.rematerializedFrom.get(conformedId);
    if (committedId === undefined || !committedIds.has(committedId) || mappedCommitted.has(committedId)) {
      throw deterministicTaskBlockFailure("conformed material lacks a unique committed rematerialization identity");
    }
    mappedCommitted.add(committedId);
  }
  if (
    input.rematerializedFrom.get(input.conformedR3.id) !== input.committedR3.id ||
    input.rematerializedFrom.get(input.conformedPlan.id) !== input.committedPlan.id
  ) {
    throw deterministicTaskBlockFailure("committed R3/PLAN identities are not the rematerialized conformed roots");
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
