import {
  type AcceptanceDecision,
  candidateFindingDispositions,
  orderedCandidateReviewEvents,
  reconstructCandidateRounds,
  requireUnique,
} from "./candidate-verification.ts";
import { executionTaskRuns, latestCurrentStageRun, orderedEvents, validationOrder } from "./canonical.ts";
import type {
  Approval,
  ArtifactRef,
  ArtifactRefId,
  CandidateReviewEvent,
  ExecutionTask,
  ExecutionTaskId,
  Operation,
  OperationId,
  Run,
  RunEvent,
  RunEventId,
  RunEventPayload,
  RunId,
  UpstreamReturnStage,
  ValidationStage,
  WorkItem,
  WorkItemDecision,
  WorkStage,
} from "./contracts.ts";
import { executionAggregateIsBlocked, executionTaskIsEligible } from "./execution.ts";
import {
  earliestStage,
  preSignoffResumeOwnerIsAdmitted,
  stageCompletionDestination,
  stageOrder,
  stageRank,
} from "./lifecycle.ts";
import {
  admittedRepairCompletion,
  admittedStageCompletion,
  currentProposedStageDecision,
  currentUnacceptedDraftHead,
  humanAcceptedStageCompletion,
  humanStageCompletionOptions,
  latestStageAuthorityDecision,
  type MaterialCurrentness,
  type ProposalDecision,
  type RecoveryDisposition,
  type StageDecisionInput,
  type StageRunInteraction,
  stageEntryHead,
  stageProposalDecisionIsCurrent,
  unfinishedAcceptedStageCustody,
  unresolvedInputRequests,
} from "./stage-admission.ts";

export type ReachState = "CURRENT" | "REACHED_HISTORICAL" | "UNREACHED";
export type MaterialPresentationState =
  | Readonly<{ tag: "DRAFT" }>
  | Readonly<{ tag: "UPDATED_VALIDATION_REQUIRED" }>
  | Readonly<{ tag: "CURRENT" }>
  | Readonly<{ tag: "STALE"; owner: UpstreamReturnStage }>
  | Readonly<{ tag: "HISTORICAL" }>
  | Readonly<{ tag: "SIGNED_LOCKED" }>;

export type ExecutionOwner =
  | Readonly<{ tag: "NONE" }>
  | Readonly<{ tag: "CURRENT_TASK"; taskId: ExecutionTaskId }>
  | Readonly<{ tag: "BLOCKED_TASK"; taskId: ExecutionTaskId }>;

export type ValidationBoundary =
  | Readonly<{ tag: "NONE" }>
  | Readonly<{ tag: "PASSED_THROUGH"; stage: ValidationStage }>
  | Readonly<{
      tag: "FAILED_AT";
      stage: ValidationStage;
      classification: Extract<RunEventPayload, { readonly tag: "VALIDATION_FAILED" }>["classification"];
    }>
  | Readonly<{ tag: "COMPLETE" }>;
export type ObservationCoherence = "COHERENT" | "CONVERGING";
export type CurrentAttentionTag =
  | "CONVERGING"
  | "MUTATION_CONFLICT"
  | "REQUIRED_INPUT"
  | "PROPOSAL_DECISION"
  | "PROPOSAL_ADOPTION"
  | "BLOCKER"
  | "RECOVERY"
  | "STALE_AUTHORITY"
  | "PROCESSING"
  | "ACTIONABLE"
  | "ORDINARY";

export type RailMarker = "READY" | "PROCESSING" | "ACTION_REQUIRED" | "BLOCKED" | "STALE" | "COMPLETE";
export type WorkflowRailItem = Readonly<{
  stage: WorkStage;
  reach: ReachState;
  selected: boolean;
  marker: RailMarker | null;
}>;
export type ExecutionTaskStateTag =
  | "ELIGIBLE_TODO"
  | "DEPENDENCY_WAITING"
  | "RUNNING_WITH_ACTIVE_RUN"
  | "RUNNING_BETWEEN_ROLES"
  | "BLOCKED"
  | "CANDIDATE_DONE"
  | "ALREADY_SATISFIED";

export type ExecutionTaskStateObservation = Readonly<{
  taskId: ExecutionTaskId;
  tag: ExecutionTaskStateTag;
  activeRunId: RunId | null;
  latestRunId: RunId | null;
}>;

const artifactOwnerStage = (artifact: ArtifactRef): WorkStage | null =>
  artifact.role === "R1" ||
  artifact.role === "R2" ||
  artifact.role === "DESIGN" ||
  artifact.role === "PLAN" ||
  artifact.role === "R3"
    ? artifact.role
    : null;
export const deriveReachedStages = (
  workItem: WorkItem,
  runs: readonly Run[],
  events: readonly RunEvent[],
  approvals: readonly Approval[],
  reviewEvents: readonly CandidateReviewEvent[] = [],
  decisions: readonly WorkItemDecision[] = [],
  signedArtifacts: readonly ArtifactRef[] = [],
): ReadonlySet<WorkStage> => {
  // The chain and signed causes must be verified against retained canonical
  // Approval/review identity; current artifact presentation may be a subset
  // and is deliberately not treated as the complete historical artifact set.
  stageEntryHead(workItem, runs, events, undefined, approvals, reviewEvents);
  const reached = new Set<WorkStage>(["IDEA", workItem.stage]);
  for (const receipt of decisions) {
    if (receipt.workItemId !== workItem.id) continue;
    if (receipt.event.tag === "READINESS_REPAIR_RECORDED") {
      for (const m of receipt.event.members) reached.add(m.owner);
      continue;
    }
    if (receipt.event.tag !== "STAGE_DECISION_RECORDED") continue;
    reached.add(receipt.event.owningStage);
    const decision = receipt.event.decision;
    reached.add(
      decision.tag === "START_RESEARCH"
        ? "R1"
        : decision.tag === "RETURN"
          ? decision.returnTo
          : stageCompletionDestination(decision.completion),
    );
  }
  const owned = new Set(runs.filter((run) => run.workItemId === workItem.id).map((run) => run.id));
  for (const entry of events) {
    if (!owned.has(entry.runId) || entry.event.tag !== "STAGE_ENTRY_RECORDED") continue;
    reached.add(entry.event.from);
    reached.add(entry.event.to);
  }
  for (const run of runs) {
    if (run.workItemId !== workItem.id) continue;
    // Current-format active STAGE admission must have its own STAGE_STARTED.
    // Retained terminal Runs without the new event encoding remain historical.
    if (
      run.role === "STAGE" &&
      (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT") &&
      !events.some((event) => event.runId === run.id && event.event.tag === "STAGE_STARTED")
    )
      continue;
    reached.add(run.stage);
    if (run.stage === "EXECUTION") {
      reached.add("AWAITING_SIGNOFF");
      reached.add("EXECUTION");
    }
  }
  for (const run of runs) {
    const completion = admittedStageCompletion(workItem.id, run, events);
    if (completion !== null) reached.add(stageCompletionDestination(completion.completion));
  }
  const admittedApprovals = approvals.filter((approval) => approval.workItemId === workItem.id);
  if (admittedApprovals.length > 0) {
    reached.add("AWAITING_SIGNOFF");
    reached.add("EXECUTION");
    for (const artifact of signedArtifacts) {
      const owner = artifactOwnerStage(artifact);
      if (artifact.workItemId === workItem.id && owner !== null) reached.add(owner);
    }
  }
  const reviewOpened = admittedApprovals.some((approval) => {
    const history = reviewEvents.filter((entry) => entry.approvalId === approval.id);
    const seen = new Set(history.map((entry) => entry.id));
    return (
      history.length > 0 &&
      seen.size === history.length &&
      history.every((entry, index) => entry.sequence === index + 1) &&
      history.some((entry) => entry.event.tag === "OPENED")
    );
  });
  if (reviewOpened) reached.add("AWAITING_ACCEPTANCE");
  if (workItem.stage === "COMPLETE") reached.add("COMPLETE");
  return reached;
};
export const reachStateForStage = (
  workItem: Pick<WorkItem, "stage">,
  reached: ReadonlySet<WorkStage>,
  stage: WorkStage,
): ReachState => (stage === workItem.stage ? "CURRENT" : reached.has(stage) ? "REACHED_HISTORICAL" : "UNREACHED");
export const normalizeMaterialCurrentness = (
  current: boolean,
  changedMaterialOwners: readonly UpstreamReturnStage[],
): MaterialCurrentness => {
  if (current) return { tag: "CURRENT" };
  const owner = earliestStage(changedMaterialOwners);
  if (owner !== "R1" && owner !== "R2" && owner !== "DESIGN" && owner !== "PLAN" && owner !== "R3") {
    throw new TypeError("stale material requires an owning lifecycle stage");
  }
  return { tag: "STALE", owner };
};
export const deriveMaterialPresentationState = (
  isCurrentSemanticSnapshot: boolean,
  reach: ReachState,
  currentness: MaterialCurrentness,
  hasCurrentConformance: boolean,
  signedLocked: boolean,
): MaterialPresentationState => {
  if (signedLocked) {
    if (reach === "UNREACHED") {
      throw new TypeError("signed material must be reached");
    }
    return { tag: "SIGNED_LOCKED" };
  }
  if (!isCurrentSemanticSnapshot) return { tag: "HISTORICAL" };
  if (currentness.tag === "STALE") {
    return { tag: "STALE", owner: currentness.owner };
  }
  if (hasCurrentConformance) {
    if (reach === "UNREACHED") {
      throw new TypeError("unreached material cannot have current conformance");
    }
    return { tag: "CURRENT" };
  }
  return reach === "UNREACHED" ? { tag: "DRAFT" } : { tag: "UPDATED_VALIDATION_REQUIRED" };
};
export const materialCurrentnessForStage = (
  currentness: MaterialCurrentness,
  stage: UpstreamReturnStage,
): MaterialCurrentness =>
  currentness.tag === "STALE" && stageRank(stage) >= stageRank(currentness.owner) ? currentness : { tag: "CURRENT" };
export const artifactHasCurrentStageConformance = (
  artifact: ArtifactRef,
  runs: readonly Run[],
  events: readonly RunEvent[],
  decisions: readonly WorkItemDecision[] = [],
  artifacts: readonly ArtifactRef[] = [],
  workItemSourceRevisionId?: ArtifactRefId,
): boolean => {
  const owner = artifactOwnerStage(artifact);
  if (owner !== "R1" && owner !== "R2" && owner !== "DESIGN" && owner !== "PLAN" && owner !== "R3") {
    return false;
  }
  const selected = latestStageAuthorityDecision(artifact.workItemId, owner, decisions);
  if (selected === undefined)
    return runs.some(
      (run) =>
        run.stage === owner &&
        admittedStageCompletion(artifact.workItemId, run, events)?.artifactRefIds[0] === artifact.id,
    );
  if (selected.sourceRevisionId !== workItemSourceRevisionId) return false;
  if (selected.event.tag === "READINESS_REPAIR_RECORDED") {
    if (
      !selected.event.members.some(
        (m) => m.owner === owner && m.artifactRefId === artifact.id && m.postimageSha256 === artifact.sha256,
      )
    )
      return false;
    const matching = events.filter(
      (member) =>
        member.event.tag === "CONFORMANCE_PASSED" &&
        member.event.repairReceiptEventId === selected.id &&
        member.event.stage === owner,
    );
    const proof = matching[0];
    if (matching.length !== 1 || proof?.event.tag !== "CONFORMANCE_PASSED") return false;
    const producer = runs.find((run) => run.id === proof.runId);
    return (
      producer !== undefined &&
      admittedRepairCompletion(artifact.workItemId, producer, events, decisions, artifacts, proof.event.contextHash)
        ?.artifactRefIds[0] === artifact.id
    );
  }
  const human = humanAcceptedStageCompletion(
    { id: artifact.workItemId, sourceRevisionId: workItemSourceRevisionId },
    owner,
    decisions,
    events,
    artifacts,
  );
  return human !== null && human.artifactRefIds[0] === artifact.id;
};
// Task API projects approvals in canonical approvedAt/id order; the last group
// is the only authority for an active or successfully completed execution.
export const latestApprovalTasks = (tasks: readonly ExecutionTask[]): readonly ExecutionTask[] => {
  const approval = tasks.at(-1)?.approvalId;
  return approval === undefined ? [] : tasks.filter((task) => task.approvalId === approval);
};
export const deriveExecutionOwner = (tasks: readonly ExecutionTask[], runs: readonly Run[]): ExecutionOwner => {
  const running = tasks.find((task) => task.state === "RUNNING");
  if (running !== undefined) return { tag: "CURRENT_TASK", taskId: running.id };

  const activeTaskId =
    [...runs]
      .filter(
        (run) =>
          run.executionTaskId !== null &&
          tasks.some((task) => task.id === run.executionTaskId) &&
          (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT"),
      )
      .sort((left, right) => right.attempt - left.attempt)
      .at(0)?.executionTaskId ?? null;
  if (activeTaskId !== null) {
    return { tag: "CURRENT_TASK", taskId: activeTaskId };
  }

  const eligible = tasks.find((task) => executionTaskIsEligible(task, tasks));
  if (eligible !== undefined) return { tag: "CURRENT_TASK", taskId: eligible.id };
  const blocked = tasks.find((task) => task.state === "BLOCKED");
  return blocked === undefined ? { tag: "NONE" } : { tag: "BLOCKED_TASK", taskId: blocked.id };
};
export const deriveExecutionTaskStates = (
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
): readonly ExecutionTaskStateObservation[] => {
  return tasks.map((task) => {
    const taskRuns = executionTaskRuns(task.id, runs);
    const activeRun = taskRuns.find((run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT") ?? null;
    const observation: Pick<ExecutionTaskStateObservation, "taskId" | "activeRunId" | "latestRunId"> = {
      taskId: task.id,
      activeRunId: activeRun?.id ?? null,
      latestRunId: taskRuns.at(-1)?.id ?? null,
    };
    switch (task.state) {
      case "CANDIDATE_DONE":
        return { ...observation, tag: "CANDIDATE_DONE" } as const;
      case "ALREADY_SATISFIED":
        return { ...observation, tag: "ALREADY_SATISFIED" } as const;
      case "BLOCKED":
        return { ...observation, tag: "BLOCKED" } as const;
      case "RUNNING":
        return activeRun === null
          ? ({ ...observation, tag: "RUNNING_BETWEEN_ROLES" } as const)
          : ({ ...observation, tag: "RUNNING_WITH_ACTIVE_RUN" } as const);
      case "TODO":
        return executionTaskIsEligible(task, tasks)
          ? ({ ...observation, tag: "ELIGIBLE_TODO" } as const)
          : ({ ...observation, tag: "DEPENDENCY_WAITING" } as const);
    }
    throw new TypeError("unsupported execution task state");
  });
};
export const terminalExecutionFailureEvent = (run: Run, events: readonly RunEvent[]): RunEvent | null => {
  const classification = run.terminalClassification;
  if (
    (run.status !== "BLOCKED" && run.status !== "FAILED") ||
    classification === null ||
    run.stage !== "EXECUTION" ||
    run.role === "STAGE"
  )
    return null;
  return (
    events
      .filter((event) => event.runId === run.id)
      .sort((left, right) => left.sequence - right.sequence)
      .findLast(({ event }) => {
        switch (event.tag) {
          case "VALIDATION_FAILED":
            return event.classification === classification;
          case "STAGE_BLOCKED":
            return (
              classification === "PRECONDITION_FAILED" &&
              (run.role === "BUILDER" || run.role === "REMEDIATOR") &&
              event.owningStage === "EXECUTION"
            );
          case "PRODUCTIVE_INVOCATION_FAILED":
            return event.classification === classification;
          case "PROVIDER_FAILED":
            return classification === "PROVIDER_FAILURE";
          default:
            return false;
        }
      }) ?? null
  );
};
const validationBoundaryFromEvents = (validationEvents: readonly RunEvent[]): ValidationBoundary => {
  const failure = [...validationEvents].filter((event) => event.event.tag === "VALIDATION_FAILED").at(-1);
  if (failure?.event.tag === "VALIDATION_FAILED") {
    return {
      tag: "FAILED_AT",
      stage: failure.event.stage,
      classification: failure.event.classification,
    };
  }

  let last: ValidationStage | null = null;
  let expectedIndex = 0;
  for (const { event } of validationEvents) {
    if (event.tag !== "VALIDATION_PASSED") continue;
    if (event.stage !== validationOrder[expectedIndex]) {
      throw new TypeError("validation passes must follow the current Run's ordered V0–V7 boundary");
    }
    last = event.stage;
    expectedIndex += 1;
  }
  return last === null ? { tag: "NONE" } : { tag: "PASSED_THROUGH", stage: last };
};
export const deriveValidationBoundary = (
  owner: ExecutionOwner,
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
  events: readonly RunEvent[],
  approval: Approval | null = null,
  reviewHistory: readonly CandidateReviewEvent[] = [],
): ValidationBoundary => {
  if (owner.tag === "NONE") return { tag: "NONE" };
  const task = tasks.find((candidate) => candidate.id === owner.taskId);
  if (task === undefined) throw new TypeError("execution owner task is missing");
  if (task.state === "CANDIDATE_DONE" || task.state === "ALREADY_SATISFIED") {
    return { tag: "COMPLETE" };
  }

  const taskRuns = executionTaskRuns(task.id, runs);
  if (new Set(taskRuns.map((candidate) => candidate.attempt)).size !== taskRuns.length) {
    throw new TypeError("current ExecutionTask has ambiguous Run ordinals");
  }
  const run = taskRuns.at(-1);
  if (run === undefined) return { tag: "NONE" };
  const runEvents = events
    .filter((event) => event.runId === run.id)
    .sort((left, right) => left.sequence - right.sequence);

  const causalRun = (trigger: RunEvent): Run => {
    const predecessor = taskRuns.find((candidate) => candidate.id === trigger.runId);
    if (
      predecessor === undefined ||
      predecessor.attempt >= run.attempt ||
      predecessor.workItemId !== run.workItemId ||
      predecessor.baselineCommit !== run.baselineCommit
    ) {
      throw new TypeError("trigger must belong to an earlier Run of the current ExecutionTask and baseline");
    }
    return predecessor;
  };

  if (run.role === "REVIEWER") {
    const triggers = events.filter((event) => event.id === run.triggerEventId);
    const candidateEvent = triggers[0];
    if (triggers.length !== 1 || candidateEvent === undefined) {
      throw new TypeError("REVIEWER trigger must identify CANDIDATE_STATE_RECORDED or an admitted QA member");
    }
    const predecessor = causalRun(candidateEvent);
    if (candidateEvent.event.tag === "CANDIDATE_RECORDED") {
      // P6 §38.3: a QA reviewer replays the exact earlier verified member.
      // Reuse the canonical review fold, rather than admitting any reviewer
      // result as a trigger or inheriting its prior validation passes.
      if (
        approval === null ||
        approval.id !== task.approvalId ||
        approval.workItemId !== run.workItemId ||
        approval.baselineCommit !== run.baselineCommit ||
        predecessor.role !== "REVIEWER"
      )
        throw new TypeError("QA reviewer requires exact signed candidate lineage");
      const history = orderedCandidateReviewEvents(approval.id, reviewHistory);
      const start = requireUnique(
        history.filter((entry) => entry.event.tag === "REVIEW_STARTED" && entry.event.runId === run.id),
        "QA reviewer requires exact REVIEW_STARTED admission",
      );
      if (start.event.tag !== "REVIEW_STARTED") throw new TypeError("QA reviewer admission is invalid");
      const priorHistory = history.filter((entry) => entry.sequence <= start.sequence);
      const rounds = reconstructCandidateRounds(approval, tasks, runs, events, priorHistory);
      candidateFindingDispositions(priorHistory, rounds, tasks, runs, events);
    } else if (
      candidateEvent.event.tag !== "CANDIDATE_STATE_RECORDED" ||
      (predecessor.role !== "BUILDER" && predecessor.role !== "REMEDIATOR")
    ) {
      throw new TypeError(
        "REVIEWER trigger must identify CANDIDATE_STATE_RECORDED from the current task builder or remediator",
      );
    }
    // A retry with the same candidate trigger starts its own independent proof.
    return validationBoundaryFromEvents(runEvents);
  }

  const ownFailure = runEvents.findLast((event) => event.event.tag === "VALIDATION_FAILED");
  if (ownFailure?.event.tag === "VALIDATION_FAILED") {
    return validationBoundaryFromEvents(runEvents);
  }

  const candidate = runEvents.findLast((event) => event.event.tag === "CANDIDATE_STATE_RECORDED");
  if (candidate !== undefined) return { tag: "NONE" };

  if (run.role === "REMEDIATOR") {
    const triggers = events.filter((event) => event.id === run.triggerEventId);
    const trigger = triggers[0];
    if (triggers.length !== 1 || trigger?.event.tag !== "VALIDATION_FAILED") {
      throw new TypeError("REMEDIATOR trigger must identify VALIDATION_FAILED");
    }
    causalRun(trigger);
    return {
      tag: "FAILED_AT",
      stage: trigger.event.stage,
      classification: trigger.event.classification,
    };
  }

  return validationBoundaryFromEvents(runEvents);
};
export const deriveRecoveryDisposition = (
  workItem: WorkItem,
  runs: readonly Run[],
  currentness: MaterialCurrentness,
  events: readonly RunEvent[],
): RecoveryDisposition => {
  // An unfinished ACCEPT owns conformance even when upstream material is
  // stale. Staleness cannot authorize a competing authority return.
  let latest = latestCurrentStageRun(workItem, runs);
  let accepted: RunEvent | null;
  try {
    const stage = workItem.stage;
    const custody =
      stage === "R1" || stage === "R2" || stage === "DESIGN" || stage === "PLAN" || stage === "R3"
        ? unfinishedAcceptedStageCustody({ workItemId: workItem.id, stage, runs, events })
        : null;
    accepted = custody?.[0] ?? null;
    latest = custody?.[1] ?? latest;
  } catch {
    // Ambiguous accepted history cannot authorize recovery or reconciliation.
    // The caller observes the exact coherence error separately.
    return { tag: "NONE" };
  }
  if (currentness.tag === "STALE") return accepted === null ? { tag: "RECONCILE_AUTHORITY" } : { tag: "NONE" };
  if (workItem.stage === "AWAITING_ACCEPTANCE") return { tag: "NONE" };
  if (preSignoffResumeOwnerIsAdmitted(workItem) || (workItem.stage === "EXECUTION" && workItem.status === "BLOCKED"))
    return { tag: "RESUME_CURRENT_OWNER" };
  if (
    accepted !== null &&
    latest !== null &&
    workItem.status === "ACTIVE" &&
    (latest.status === "FAILED" || latest.status === "BLOCKED" || latest.status === "CANCELLED")
  ) {
    return { tag: "RETRY_CURRENT_STAGE" };
  }
  if (
    latest !== null &&
    workItem.status === "ACTIVE" &&
    latest.status === "BLOCKED" &&
    events.some((event) => event.runId === latest.id && event.event.tag === "STAGE_BLOCKED")
  ) {
    return { tag: "START_NEW_STAGE_ATTEMPT" };
  }
  if (latest !== null && workItem.status === "ACTIVE" && (latest.status === "FAILED" || latest.status === "BLOCKED")) {
    return { tag: "RETRY_CURRENT_STAGE" };
  }
  if (latest !== null && workItem.status === "ACTIVE" && latest.status === "CANCELLED") {
    return { tag: "START_NEW_STAGE_ATTEMPT" };
  }
  return { tag: "NONE" };
};
export const deriveObservationCoherence = (
  workItem: WorkItem,
  runs: readonly Run[],
  events: readonly RunEvent[],
  tasks: readonly ExecutionTask[],
): ObservationCoherence => {
  const ownedRuns = runs.filter((run) => run.workItemId === workItem.id);
  const active = (run: Run): boolean => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT";

  if (ownedRuns.some((run) => run.role === "STAGE" && active(run) && run.stage !== workItem.stage)) {
    return "CONVERGING";
  }

  const currentStageRun = latestCurrentStageRun(workItem, ownedRuns);
  if (currentStageRun !== null && active(currentStageRun)) {
    const runEvents = events.filter((event) => event.runId === currentStageRun.id);
    const completion = runEvents.findLast((event) => event.event.tag === "STAGE_COMPLETED");
    if (completion?.event.tag === "STAGE_COMPLETED") {
      return "CONVERGING";
    }
    const block = runEvents.findLast((event) => event.event.tag === "STAGE_BLOCKED");
    if (block?.event.tag === "STAGE_BLOCKED") {
      return "CONVERGING";
    }
    const unresolved = unresolvedInputRequests(currentStageRun, orderedEvents(currentStageRun, runEvents));
    if ((currentStageRun.status === "WAITING_FOR_INPUT") !== (unresolved.length === 1)) {
      return "CONVERGING";
    }
  }

  for (const run of ownedRuns) {
    if (run.executionTaskId === null) continue;
    const task = tasks.find((candidate) => candidate.id === run.executionTaskId);
    if (active(run)) {
      if (workItem.stage !== "EXECUTION" || task === undefined || task.state !== "RUNNING") {
        return "CONVERGING";
      }
    }
  }

  const taskStates = deriveExecutionTaskStates(tasks, ownedRuns);
  for (const state of taskStates) {
    if (state.tag === "RUNNING_BETWEEN_ROLES" && state.latestRunId === null) return "CONVERGING";
  }
  if (workItem.stage === "EXECUTION") {
    const blocked = executionAggregateIsBlocked(tasks);
    if ((workItem.status === "BLOCKED" && !blocked) || (workItem.status === "ACTIVE" && blocked)) return "CONVERGING";
  }

  return "COHERENT";
};
export const deriveCurrentAttention = (
  input: Readonly<{
    workItem: WorkItem;
    coherence: ObservationCoherence;
    mutationConflict: boolean;
    stageInteraction: StageRunInteraction | null;
    proposal: ProposalDecision;
    stageDecisionInput?: StageDecisionInput | null;
    recovery: RecoveryDisposition;
    currentness: MaterialCurrentness;
    executionOwner: ExecutionOwner;
    automaticWorkActive: boolean;
    ordinaryActionAvailable: boolean;
    acceptanceDecision?: AcceptanceDecision;
  }>,
): CurrentAttentionTag => {
  if (input.coherence === "CONVERGING") return "CONVERGING";
  if (input.mutationConflict) return "MUTATION_CONFLICT";
  // Actual blocked and stale owners precede draft/decision attention. A
  // required question precedes a pending draft; a processing turn with a
  // retained draft remains PROCESSING until its exact final result settles.
  if (input.workItem.stage === "AWAITING_ACCEPTANCE" && input.currentness.tag === "STALE") return "STALE_AUTHORITY";
  if (input.workItem.status === "BLOCKED") return "BLOCKER";
  if (input.currentness.tag === "STALE") return "STALE_AUTHORITY";
  if (input.workItem.stage !== "AWAITING_ACCEPTANCE") {
    if (input.proposal.tag === "ADOPTION_IN_PROGRESS") return "PROPOSAL_ADOPTION";
    // A durable ACCEPT owns conformance during publication/Run handoff.
    // Its absence from the current provider turn is not an ordinary READY
    // state or permission to offer a second decision.
    if (input.stageInteraction?.tag === "REQUIRED_INPUT" && input.recovery.tag === "NONE") return "REQUIRED_INPUT";
    if (input.stageInteraction?.tag === "PROCESSING" && input.recovery.tag === "NONE") return "PROCESSING";
    if (input.stageDecisionInput !== null && input.stageDecisionInput !== undefined) {
      try {
        if (
          humanStageCompletionOptions(input.stageDecisionInput.workItem).some(
            (completion) => currentProposedStageDecision(input.stageDecisionInput!, completion) !== null,
          )
        )
          return "PROPOSAL_DECISION";
        if (input.proposal.tag === "PENDING") {
          const head = currentUnacceptedDraftHead(input.stageDecisionInput.draftInput);
          if (
            head?.proposal.id === input.proposal.proposalEventId &&
            head.proposal.event.tag === "ARTIFACT_PROPOSAL_CREATED" &&
            head.proposal.event.authorityLayer !== null &&
            stageProposalDecisionIsCurrent(
              input.workItem,
              head.run.id,
              input.stageDecisionInput.run?.id ?? null,
              input.stageInteraction,
              input.proposal,
              head.proposal.id,
            )
          )
            return "PROPOSAL_DECISION";
        }
      } catch {
        // Incoherent or incomplete draft/Run evidence never admits a decision.
      }
    }
  }
  if (input.workItem.stage === "AWAITING_ACCEPTANCE") {
    switch (input.acceptanceDecision?.tag) {
      case "RECONCILE_AUTHORITY":
        return "STALE_AUTHORITY";
      case "REANALYSE_PROOF_UNAVAILABLE":
        return "BLOCKER";
      case "QUEUED":
        return "PROCESSING";
      case "NONE":
      case undefined:
        return "ORDINARY";
      default:
        return "ACTIONABLE";
    }
  }
  if (input.recovery.tag !== "NONE") return "RECOVERY";
  if (input.stageInteraction?.tag === "PROCESSING" || input.automaticWorkActive) return "PROCESSING";
  if (input.ordinaryActionAvailable) return "ACTIONABLE";
  return "ORDINARY";
};
const railMarkerForCurrent = (
  workItem: WorkItem,
  attention: CurrentAttentionTag,
  recovery: RecoveryDisposition,
): RailMarker => {
  if (workItem.stage === "COMPLETE") return "COMPLETE";
  if (attention === "STALE_AUTHORITY") return "STALE";
  if (attention === "BLOCKER") return "BLOCKED";
  if (
    (workItem.stage === "AWAITING_ACCEPTANCE" && attention === "ACTIONABLE") ||
    attention === "REQUIRED_INPUT" ||
    attention === "PROPOSAL_DECISION" ||
    attention === "MUTATION_CONFLICT" ||
    recovery.tag === "RETRY_CURRENT_STAGE" ||
    recovery.tag === "START_NEW_STAGE_ATTEMPT" ||
    recovery.tag === "RESUME_CURRENT_OWNER" ||
    recovery.tag === "RECONCILE_AUTHORITY"
  )
    return "ACTION_REQUIRED";
  if (attention === "PROCESSING" || attention === "PROPOSAL_ADOPTION" || attention === "CONVERGING")
    return "PROCESSING";
  return "READY";
};
export const deriveWorkflowRail = (
  workItem: WorkItem,
  reached: ReadonlySet<WorkStage>,
  attention: CurrentAttentionTag,
  recovery: RecoveryDisposition,
  selectedStage: WorkStage,
): readonly WorkflowRailItem[] =>
  stageOrder.map((stage) => {
    const reach = reachStateForStage(workItem, reached, stage);
    return {
      stage,
      reach,
      selected: stage === selectedStage,
      marker: reach === "CURRENT" ? railMarkerForCurrent(workItem, attention, recovery) : null,
    };
  });

/**
 * §40.4: pure evidence-only no-op observer proof. A V1 `TASK_ALREADY_SATISFIED`
 * is not self-justifying: for every authorized shared mutation the signed
 * READ_ONLY observer must have a current EXECUTED result on this BUILDER Run
 * that proves the desired persistent state (exit 0), carries hash-verified
 * immutable evidence, follows the last mutation attempt, precedes the no-op,
 * and has no later unresolved/refused/interrupted attempt. Mutation and
 * observer identity/class/request binding are checked here; review/rejection
 * semantics stay with the existing core owners and are not re-specified.
 */
export type NoOpObserverProofInput = Readonly<{
  task: Pick<ExecutionTask, "id" | "operationIds">;
  operations: ReadonlyMap<OperationId, Operation>;
  /** The BUILDER Run that emitted TASK_ALREADY_SATISFIED. */
  builderRun: Pick<Run, "id" | "workItemId" | "executionTaskId" | "role">;
  /** Events on this BUILDER Run in canonical order. */
  events: readonly RunEvent[];
  /** RunEventIds whose evidence was read back and hash verified by the caller. */
  verifiedEvidenceEventIds: ReadonlySet<RunEventId>;
}>;

export const noOpObserverProofIsAdmitted = (input: NoOpObserverProofInput): boolean => {
  const { task, operations, builderRun, events, verifiedEvidenceEventIds } = input;
  if (builderRun.role !== "BUILDER" || builderRun.executionTaskId !== task.id) return false;
  const noOp = events.find((event) => event.event.tag === "TASK_ALREADY_SATISFIED");
  if (noOp === undefined || noOp.runId !== builderRun.id) return false;

  const attemptsFor = (operationId: OperationId): readonly RunEvent[] =>
    events.filter(
      (event) =>
        event.runId === builderRun.id &&
        (event.event.tag === "OPERATION_REQUESTED" || event.event.tag === "OPERATION_RESULT") &&
        event.event.operationId === operationId,
    );

  const signedOperationIds = new Set(task.operationIds ?? []);
  for (const operationId of signedOperationIds) {
    const declaration = operations.get(operationId);
    if (declaration === undefined) return false;
    // Only an authorized shared mutation (effectKey + observer pair) owes a
    // desired-state observer proof to an evidence-only no-op.
    if (declaration.effectKey === undefined || declaration.observeOperationId === undefined) continue;
    const observerId = declaration.observeOperationId;
    const observer = operations.get(observerId);
    if (
      observer === undefined ||
      observerId === operationId ||
      observer.classification !== "READ_ONLY" ||
      !signedOperationIds.has(observerId)
    )
      return false;

    const mutations = attemptsFor(operationId);
    const lastMutation = mutations.reduce<RunEvent | null>(
      (latest, event) => (latest === null || event.sequence > latest.sequence ? event : latest),
      null,
    );
    const attempts = attemptsFor(observerId);
    // Select the latest applicable observer attempt first: the last outcome
    // settles the desired state. A subsequent EXECUTED non-zero (or
    // non-executed) result supersedes any earlier exit-0 result.
    const executed = attempts.reduce<RunEvent | null>(
      (latest, event) =>
        event.event.tag === "OPERATION_RESULT" && (latest === null || event.sequence > latest.sequence)
          ? event
          : latest,
      null,
    );
    if (executed === null || executed.event.tag !== "OPERATION_RESULT") return false;
    const result = executed.event;
    if (
      result.result !== "EXECUTED" ||
      result.exitCode !== 0 ||
      result.evidence.length === 0 ||
      !verifiedEvidenceEventIds.has(executed.id)
    )
      return false;
    const request = events.find((event) => event.id === result.requestEventId);
    if (
      request === undefined ||
      request.runId !== builderRun.id ||
      request.sequence >= executed.sequence ||
      request.event.tag !== "OPERATION_REQUESTED" ||
      request.event.operationId !== observerId ||
      request.event.operationClass !== "READ_ONLY"
    )
      return false;
    if (executed.sequence >= noOp.sequence) return false;
    if (lastMutation !== null && executed.sequence <= lastMutation.sequence) return false;
    const settled = new Set(
      attempts.flatMap((event) => (event.event.tag === "OPERATION_RESULT" ? [event.event.requestEventId] : [])),
    );
    if (
      attempts.some(
        (event) =>
          event.id !== executed.id &&
          event.sequence > executed.sequence &&
          event.event.tag === "OPERATION_REQUESTED" &&
          !settled.has(event.id),
      )
    )
      return false;
  }
  return true;
};
