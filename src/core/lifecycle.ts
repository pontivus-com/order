import {
  CandidateMembersSchema,
  CandidateReviewEventSchema,
  artifactProposalMatchesAdmittedTuple,
  type AdmittedArtifactProposalTuple,
  type Approval,
  type CandidateMembers,
  type CandidateReviewEvent,
  type CandidateReviewEventId,
  type OrderHttpError,
  type Sha256,
  type ArtifactRef,
  type ExecutionTask,
  type ExecutionTaskAction,
  type ExecutionTaskId,
  type Run,
  type RunId,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  type StageCompletion,
  type StageProviderBatchRejectionCode,
  type UpstreamReturnStage,
  type ValidationClassification,
  type ValidationStage,
  type WorkItem,
  type WorkStage,
} from "./contracts.ts";
import { canonicalJson } from "./canonical.ts";
export type { UpstreamReturnStage } from "./contracts.ts";

export const directlyEditableArtifactRoles = [
  "R1",
  "R2",
  "DESIGN",
  "PLAN",
] as const;

export const artifactDirectEditIsAllowed = (
  workItem: Pick<WorkItem, "stage" | "status">,
  artifact: Pick<ArtifactRef, "role" | "authorityLayer" | "orderSource">,
): boolean => {
  if (artifact.orderSource !== undefined) return false;
  if (workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE" || workItem.stage === "COMPLETE") return false;
  if (!directlyEditableArtifactRoles.includes(
    artifact.role as (typeof directlyEditableArtifactRoles)[number],
  )) {
    return false;
  }
  const owner = artifactReturnOwner(artifact);
  return owner !== "R3" && stageRank(owner) <= stageRank(workItem.stage);
};

export const artifactReturnOwner = (
  artifact: Pick<ArtifactRef, "role" | "authorityLayer">,
): UpstreamReturnStage => {
  if (artifact.role === "PROJECT_MANIFEST" || artifact.role === "R1") return "R1";
  if (
    artifact.role === "R2" ||
    artifact.authorityLayer === "P0" ||
    artifact.authorityLayer === "P1" ||
    artifact.authorityLayer === "P2" ||
    artifact.authorityLayer === "P3"
  ) return "R2";
  if (
    artifact.role === "DESIGN" ||
    artifact.authorityLayer === "P4" ||
    artifact.authorityLayer === "P5" ||
    artifact.authorityLayer === "P6"
  ) return "DESIGN";
  if (artifact.role === "R3") return "R3";
  if (
    artifact.role === "PLAN" ||
    artifact.role === "VERIFICATION_MATERIAL" ||
    artifact.authorityLayer === "P7" ||
    artifact.authorityLayer === "P8"
  ) return "PLAN";
  return "DESIGN";
};

export const stageOrder: readonly WorkStage[] = [
  "IDEA",
  "R1",
  "R2",
  "DESIGN",
  "PLAN",
  "R3",
  "AWAITING_SIGNOFF",
  "EXECUTION",
  "AWAITING_ACCEPTANCE",
  "COMPLETE",
];

export const stageRank = (stage: WorkStage): number => stageOrder.indexOf(stage);

export const earliestStage = (stages: readonly WorkStage[]): WorkStage | null => {
  if (stages.length === 0) return null;
  return [...stages].sort((left, right) => stageRank(left) - stageRank(right))[0] ?? null;
};

export const evaluateStageCompletion = (
  workItem: WorkItem,
  completion: StageCompletion,
  allowedR1Completions: readonly StageCompletion["outcome"][] | null,
): Readonly<Pick<WorkItem, "stage" | "status" | "outcome">> => {
  if (workItem.stage !== completion.stage) {
    throw new TypeError(`completion stage ${completion.stage} does not own work item stage ${workItem.stage}`);
  }

  switch (completion.stage) {
    case "R1":
      if (
        allowedR1Completions === null ||
        !allowedR1Completions.includes(completion.outcome)
      ) {
        throw new TypeError(
          `R1 outcome ${completion.outcome} is invalid for schema ${workItem.schemaId}`,
        );
      }
      return completion.outcome === "CONFIRMED"
        ? { stage: "R2", status: "ACTIVE", outcome: null }
        : { stage: "COMPLETE", status: "COMPLETE", outcome: completion.outcome };
    case "R2":
      return { stage: "DESIGN", status: "ACTIVE", outcome: null };
    case "DESIGN":
      return { stage: "PLAN", status: "ACTIVE", outcome: null };
    case "PLAN":
      return { stage: "R3", status: "ACTIVE", outcome: null };
    case "R3":
      switch (completion.outcome) {
        case "READY_FOR_SIGNOFF":
          return { stage: "AWAITING_SIGNOFF", status: "ACTIVE", outcome: null };
        case "RETURN_TO_RESEARCH":
          return { stage: "R1", status: "ACTIVE", outcome: null };
        case "RETURN_TO_REQUIREMENTS":
          return { stage: "R2", status: "ACTIVE", outcome: null };
        case "RETURN_TO_DESIGN":
          return { stage: "DESIGN", status: "ACTIVE", outcome: null };
        case "RETURN_TO_PLAN":
          return { stage: "PLAN", status: "ACTIVE", outcome: null };
      }
  }

  throw new TypeError("unsupported stage completion");
};

const sourceChangeLifecycleState = (
  workItem: WorkItem,
): Readonly<Pick<WorkItem, "stage" | "status" | "outcome">> =>
  workItem.stage === "COMPLETE"
    ? { stage: "COMPLETE", status: "COMPLETE", outcome: workItem.outcome }
    : workItem.stage === "IDEA"
      ? { stage: "IDEA", status: "ACTIVE", outcome: null }
      : { stage: "R1", status: "ACTIVE", outcome: null };

export const routeValidationFailure = (
  classification:
    | ValidationClassification
    | "PRECONDITION_FAILED"
    | "BLOCKED_FOR_REANALYSIS",
  reanalysisReturnTo?: "R1" | "R2" | "DESIGN" | "PLAN",
): UpstreamReturnStage | null => {
  switch (classification) {
    case "SPEC_INVALID":
    case "SCOPE_BREACH":
      return "PLAN";
    case "GOVERNANCE_BREACH":
      return "DESIGN";
    case "APPROVAL_STALE":
      return null;
    case "BLOCKED_FOR_REANALYSIS":
      if (!reanalysisReturnTo) throw new TypeError("reanalysis failure requires returnTo");
      return reanalysisReturnTo;
    default:
      return null;
  }
};

export const routeApprovalStale = (
  changedMaterialOwners: readonly UpstreamReturnStage[],
): UpstreamReturnStage => {
  const earliest = earliestStage(changedMaterialOwners);
  if (
    earliest === "R1" ||
    earliest === "R2" ||
    earliest === "DESIGN" ||
    earliest === "PLAN" ||
    earliest === "R3"
  ) {
    return earliest;
  }
  throw new TypeError("approval-stale routing requires at least one resolved material owner");
};


export type ReachState = "CURRENT" | "REACHED_HISTORICAL" | "UNREACHED";

export type StageRunInteraction =
  | Readonly<{ tag: "PROCESSING" }>
  | Readonly<{ tag: "OPEN" }>
  | Readonly<{ tag: "REQUIRED_INPUT"; requestEventId: RunEventId }>
  | Readonly<{ tag: "CLOSED" }>;

export type ProposalDecision =
  | Readonly<{ tag: "NONE" }>
  | Readonly<{ tag: "PENDING"; proposalEventId: RunEventId }>
  | Readonly<{ tag: "ADOPTION_IN_PROGRESS"; proposalEventId: RunEventId }>;

export type MaterialCurrentness =
  | Readonly<{ tag: "CURRENT" }>
  | Readonly<{ tag: "STALE"; owner: UpstreamReturnStage }>;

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
      classification: Extract<
        RunEventPayload,
        { readonly tag: "VALIDATION_FAILED" }
      >["classification"];
    }>
  | Readonly<{ tag: "COMPLETE" }>;

export type RecoveryDisposition =
  | Readonly<{ tag: "NONE" }>
  | Readonly<{ tag: "RETRY_CURRENT_STAGE" }>
  | Readonly<{ tag: "START_NEW_STAGE_ATTEMPT" }>
  | Readonly<{ tag: "CONTINUE_CURRENT_STAGE" }>
  | Readonly<{ tag: "RESUME_CURRENT_OWNER" }>
  | Readonly<{ tag: "RECONCILE_AUTHORITY" }>;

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

export type RailMarker =
  | "READY"
  | "PROCESSING"
  | "ACTION_REQUIRED"
  | "BLOCKED"
  | "STALE"
  | "COMPLETE";

export type WorkItemTransitionCause =
  | Readonly<{ tag: "START_RESEARCH" }>
  | Readonly<{ tag: "STAGE_COMPLETED"; completion: StageCompletion }>
  | Readonly<{ tag: "SOURCE_AUTHORITY_CHANGED" }>
  | Readonly<{ tag: "LIFECYCLE_ARTIFACT_CHANGED"; owner: UpstreamReturnStage }>
  | Readonly<{ tag: "BLOCK_CURRENT_OWNER" }>
  | Readonly<{ tag: "RESUME_CURRENT_OWNER" }>
  | Readonly<{ tag: "SIGN_OFF" }>
  | Readonly<{ tag: "RECONCILE_AUTHORITY"; owner: UpstreamReturnStage }>
  | Readonly<{ tag: "EXECUTION_RETURN"; owner: UpstreamReturnStage }>
  | Readonly<{
      tag: "EXECUTION_COMPLETED";
      outcome: "CANDIDATE_DONE" | "ALREADY_SATISFIED";
    }>
  | Readonly<{ tag: "QA_REVIEW_STARTED" }>
  // Retained historical human acceptance; never emitted by the current flow.
  | Readonly<{ tag: "CANDIDATE_ACCEPTED" }>
  // P6 §38 current coordinator settlement (actor null).
  | Readonly<{ tag: "CANDIDATE_VERIFIED" }>
  | Readonly<{ tag: "QA_VERIFICATION_HELD" }>
  | Readonly<{ tag: "QA_VERIFICATION_RESUMED" }>;

export type WorkflowRailItem = Readonly<{
  stage: WorkStage;
  reach: ReachState;
  selected: boolean;
  marker: RailMarker | null;
}>;

const lifecycleTuple = (
  stage: WorkStage,
  status: WorkItem["status"],
  outcome: WorkItem["outcome"],
): Readonly<Pick<WorkItem, "stage" | "status" | "outcome">> => ({
  stage,
  status,
  outcome,
});

const requireActiveOwner = (workItem: WorkItem): void => {
  if (workItem.stage === "COMPLETE" || workItem.status === "COMPLETE") {
    throw new TypeError("completed WorkItem has no mutable lifecycle owner");
  }
};

export const transitionWorkItem = (
  workItem: WorkItem,
  cause: WorkItemTransitionCause,
  allowedR1Completions: readonly StageCompletion["outcome"][] | null = null,
): Readonly<Pick<WorkItem, "stage" | "status" | "outcome">> => {
  switch (cause.tag) {
    case "START_RESEARCH":
      if (workItem.stage !== "IDEA" || workItem.status !== "ACTIVE") {
        throw new TypeError("START_RESEARCH requires IDEA / ACTIVE");
      }
      return lifecycleTuple("R1", "ACTIVE", null);
    case "STAGE_COMPLETED":
      return evaluateStageCompletion(
        workItem,
        cause.completion,
        allowedR1Completions,
      );
    case "SOURCE_AUTHORITY_CHANGED":
      return sourceChangeLifecycleState(workItem);
    case "LIFECYCLE_ARTIFACT_CHANGED":
      requireActiveOwner(workItem);
      if (cause.owner === "R3" && stageRank(workItem.stage) < stageRank("R3")) {
        throw new TypeError("lifecycle artifact owner has not been reached");
      }
      return lifecycleTuple(cause.owner, "ACTIVE", null);
    case "BLOCK_CURRENT_OWNER":
      requireActiveOwner(workItem);
      if (workItem.status !== "ACTIVE") {
        throw new TypeError("BLOCK_CURRENT_OWNER requires ACTIVE owner");
      }
      return lifecycleTuple(workItem.stage, "BLOCKED", null);
    case "RESUME_CURRENT_OWNER":
      requireActiveOwner(workItem);
      if (workItem.status !== "BLOCKED") {
        throw new TypeError("RESUME_CURRENT_OWNER requires BLOCKED owner");
      }
      return lifecycleTuple(workItem.stage, "ACTIVE", null);
    case "SIGN_OFF":
      if (!signoffOwnerIsAdmitted(workItem)) {
        throw new TypeError("SIGN_OFF requires AWAITING_SIGNOFF / ACTIVE");
      }
      return lifecycleTuple("EXECUTION", "ACTIVE", null);
    case "RECONCILE_AUTHORITY": {
      const preSignoff = workItem.stage === "R1" || workItem.stage === "R2" ||
        workItem.stage === "DESIGN" || workItem.stage === "PLAN" || workItem.stage === "R3";
      const allowed = preSignoff
        ? (workItem.status === "ACTIVE" || workItem.status === "BLOCKED") && stageRank(cause.owner) < stageRank(workItem.stage)
        : (workItem.stage === "AWAITING_SIGNOFF" || workItem.stage === "AWAITING_ACCEPTANCE") && workItem.status === "ACTIVE";
      if (!allowed) throw new TypeError("RECONCILE_AUTHORITY requires the exact earlier stale owner");
      return lifecycleTuple(cause.owner, "ACTIVE", null);
    }
    case "EXECUTION_RETURN":
      if (workItem.stage !== "EXECUTION" && !(workItem.stage === "AWAITING_ACCEPTANCE" && workItem.status === "ACTIVE" && cause.owner === "PLAN")) {
        throw new TypeError("EXECUTION_RETURN requires EXECUTION owner or active Acceptance PLAN return");
      }
      return lifecycleTuple(cause.owner, "ACTIVE", null);
    case "EXECUTION_COMPLETED":
      if (workItem.stage !== "EXECUTION") {
        throw new TypeError("EXECUTION_COMPLETED requires EXECUTION owner");
      }
      return cause.outcome === "CANDIDATE_DONE" ? lifecycleTuple("AWAITING_ACCEPTANCE", "ACTIVE", null) : lifecycleTuple("COMPLETE", "COMPLETE", cause.outcome);
    case "QA_REVIEW_STARTED":
      if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "ACTIVE") throw new TypeError("QA_REVIEW_STARTED requires active Acceptance");
      return lifecycleTuple("EXECUTION", "ACTIVE", null);
    case "CANDIDATE_ACCEPTED":
      if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "ACTIVE") throw new TypeError("CANDIDATE_ACCEPTED requires active Acceptance");
      return lifecycleTuple("COMPLETE", "COMPLETE", "CANDIDATE_DONE");
    case "CANDIDATE_VERIFIED":
      if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "ACTIVE") throw new TypeError("CANDIDATE_VERIFIED requires active Acceptance");
      return lifecycleTuple("COMPLETE", "COMPLETE", "CANDIDATE_DONE");
    case "QA_VERIFICATION_HELD":
      if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "ACTIVE") throw new TypeError("QA_VERIFICATION_HELD requires active Acceptance");
      return lifecycleTuple("AWAITING_ACCEPTANCE", "BLOCKED", null);
    case "QA_VERIFICATION_RESUMED":
      if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "BLOCKED") throw new TypeError("QA_VERIFICATION_RESUMED requires held Acceptance");
      return lifecycleTuple("AWAITING_ACCEPTANCE", "ACTIVE", null);
  }
};

const orderedEvents = (
  run: Pick<Run, "id">,
  events: readonly RunEvent[],
): readonly RunEvent[] => {
  let prior = 0;
  const ids = new Set<RunEventId>();
  for (const event of events) {
    if (event.runId !== run.id) {
      throw new TypeError("RunEvent belongs to another Run");
    }
    if (event.sequence <= prior || ids.has(event.id)) {
      throw new TypeError("RunEvent history is not strictly ordered");
    }
    prior = event.sequence;
    ids.add(event.id);
  }
  return events;
};

const unresolvedInputRequests = (
  events: readonly RunEvent[],
): readonly RunEvent[] => {
  let pending: RunEvent | null = null;
  for (const event of events) {
    if (event.event.tag === "HUMAN_INPUT_REQUESTED") {
      if (pending !== null) {
        throw new TypeError("STAGE Run has multiple unresolved input requests");
      }
      pending = event;
      continue;
    }
    if (event.event.tag !== "HUMAN_INPUT_RECEIVED") continue;

    if (event.event.requestEventId === null) {
      if (pending !== null) {
        throw new TypeError(
          "free-form human input cannot bypass a required input request",
        );
      }
      continue;
    }
    if (
      pending === null ||
      pending.id !== event.event.requestEventId
    ) {
      throw new TypeError(
        "human input response must bind the exact current required request",
      );
    }
    pending = null;
  }
  return pending === null ? [] : [pending];
};

export const stageRunInteraction = (
  run: Run,
  events: readonly RunEvent[],
): StageRunInteraction => {
  if (run.role !== "STAGE") {
    throw new TypeError("stageRunInteraction requires a STAGE Run");
  }
  const history = orderedEvents(run, events);
  if (
    run.status === "COMPLETED" ||
    run.status === "BLOCKED" ||
    run.status === "FAILED" ||
    run.status === "CANCELLED"
  ) {
    return { tag: "CLOSED" };
  }

  const started = history.filter((event) => event.event.tag === "STAGE_STARTED");
  if (
    started.length !== 1 ||
    started[0]?.event.tag !== "STAGE_STARTED" ||
    started[0].event.stage !== run.stage ||
    started[0].event.mode !== run.mode ||
    started[0].event.continuedFromRunId === run.id
  ) {
    throw new TypeError("active STAGE Run requires exactly one linked STAGE_STARTED");
  }

  const unresolved = unresolvedInputRequests(history);
  if (unresolved.length > 1) {
    throw new TypeError("STAGE Run has multiple unresolved input requests");
  }
  if (run.status === "WAITING_FOR_INPUT") {
    const request = unresolved[0];
    if (request === undefined) {
      throw new TypeError("WAITING_FOR_INPUT requires one unresolved request");
    }
    return { tag: "REQUIRED_INPUT", requestEventId: request.id };
  }
  if (unresolved.length !== 0) {
    throw new TypeError("RUNNING STAGE Run cannot have unresolved required input");
  }

  const triggerIndex = history.findLastIndex(
    (event) =>
      event.event.tag === "STAGE_STARTED" ||
      event.event.tag === "HUMAN_INPUT_RECEIVED",
  );
  if (triggerIndex < 0) {
    throw new TypeError("STAGE Run has no provider-turn trigger");
  }
  const result = history
    .slice(triggerIndex + 1)
    .filter(
      (event) =>
        event.event.tag !== "PROVIDER_DIAGNOSTICS_RECORDED" &&
        event.event.tag !== "AGENT_ACTIVITY_RECORDED",
    );
  if (result.length === 0) return { tag: "PROCESSING" };
  if (
    result.some(
      (event) =>
        event.event.tag === "STAGE_BLOCKED" ||
        event.event.tag === "STAGE_COMPLETED",
    )
  ) {
    throw new TypeError("active STAGE Run contains terminal provider control");
  }
  return { tag: "OPEN" };
};

export const stageInputIsAdmitted = (
  interaction: StageRunInteraction,
  requestEventId: RunEventId | null,
): boolean => {
  switch (interaction.tag) {
    case "OPEN":
      return requestEventId === null;
    case "REQUIRED_INPUT":
      return requestEventId === interaction.requestEventId;
    case "PROCESSING":
    case "CLOSED":
      return false;
  }
};

type ArtifactProposalPayload = Extract<
  RunEventPayload,
  { tag: "ARTIFACT_PROPOSAL_CREATED" }
>;

type PermanentAuthorityProposalAdmission = (
  proposal: ArtifactProposalPayload,
) => boolean;

const artifactProposalPayload = (
  run: Run,
  payload: RunEventPayload,
): payload is ArtifactProposalPayload => {
  if (payload.tag !== "ARTIFACT_PROPOSAL_CREATED") return false;
  if (
    run.stage !== "R1" &&
    run.stage !== "R2" &&
    run.stage !== "DESIGN" &&
    run.stage !== "PLAN" &&
    run.stage !== "R3"
  ) {
    throw new TypeError("artifact proposal requires a lifecycle artifact-owning stage");
  }
  return true;
};

export const deriveProposalDecision = (
  events: readonly RunEvent[],
): ProposalDecision => {
  const eventIds = new Set<RunEventId>();
  let priorSequence = 0;
  for (const event of events) {
    if (eventIds.has(event.id) || event.sequence <= priorSequence) {
      throw new TypeError("proposal history must be unique and ordered");
    }
    eventIds.add(event.id);
    priorSequence = event.sequence;
  }
  const created = events.filter(
    (event) => event.event.tag === "ARTIFACT_PROPOSAL_CREATED",
  );
  const dispositions = events.filter(
    (event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED",
  );
  const adoptions = events.filter(
    (event) => event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
  );
  const proposalById = new Map(created.map((proposal) => [proposal.id, proposal] as const));

  for (const control of [...dispositions, ...adoptions]) {
    const proposalEventId =
      control.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
      control.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"
        ? control.event.proposalEventId
        : null;
    const proposal = proposalEventId === null
      ? undefined
      : proposalById.get(proposalEventId);
    if (proposal === undefined) {
      throw new TypeError("proposal control event references unknown proposal");
    }
    if (control.sequence <= proposal.sequence) {
      throw new TypeError("proposal control event precedes its proposal");
    }
  }

  for (const proposal of created) {
    const proposalDispositions = dispositions.filter(
      (event) =>
        event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        event.event.proposalEventId === proposal.id,
    );
    const proposalAdoptions = adoptions.filter(
      (event) =>
        event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
        event.event.proposalEventId === proposal.id,
    );
    if (proposalDispositions.length > 1) {
      throw new TypeError("proposal has duplicate disposition");
    }
    if (proposalAdoptions.length > 1) {
      throw new TypeError("proposal has duplicate adoption intent");
    }

    const disposition = proposalDispositions[0];
    const adoption = proposalAdoptions[0];
    if (
      disposition !== undefined &&
      adoption !== undefined &&
      adoption.sequence >= disposition.sequence
    ) {
      throw new TypeError("proposal adoption intent must precede disposition");
    }
    if (
      disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
      disposition.event.disposition === "ADOPTED" &&
      adoption === undefined
    ) {
      throw new TypeError("adopted proposal requires durable adoption intent");
    }
    if (
      disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
      disposition.event.disposition === "REJECTED" &&
      adoption !== undefined
    ) {
      throw new TypeError("rejected proposal cannot have adoption intent");
    }
  }

  const unresolved = created.filter(
    (proposal) =>
      !dispositions.some(
        (event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
          event.event.proposalEventId === proposal.id,
      ),
  );
  if (unresolved.length === 0) return { tag: "NONE" };
  if (unresolved.length !== 1) {
    throw new TypeError("Run has multiple unresolved lifecycle proposals");
  }
  const proposal = unresolved[0]!;
  const adoption = adoptions.filter(
    (event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
      event.event.proposalEventId === proposal.id,
  );
  return adoption.length === 1
    ? { tag: "ADOPTION_IN_PROGRESS", proposalEventId: proposal.id }
    : { tag: "PENDING", proposalEventId: proposal.id };
};

type WorkingDraft = Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }> & {
  readonly supersedesProposalEventId?: RunEventId | null;
};

/** P6 §10/§11.1: a replacement is a complete diff against the same proved base,
 * naming the exact current unaccepted head it supersedes. Retired encodings
 * (no supersedesProposalEventId) are historical and cannot be current heads. */
export const proposalSupersessionIsAdmitted = (
  run: Run,
  proposal: WorkingDraft,
  currentHead: RunEvent | null,
  currentHeadRun: Run | null,
): boolean => {
  if (proposal.supersedesProposalEventId === undefined) return false;
  if (currentHead === null || currentHeadRun === null) {
    return proposal.supersedesProposalEventId === null;
  }
  if (currentHead.event.tag !== "ARTIFACT_PROPOSAL_CREATED") return false;
  if (proposal.supersedesProposalEventId !== currentHead.id) return false;
  const head = currentHead.event;
  return currentHeadRun.id === run.id &&
    currentHeadRun.workItemId === run.workItemId &&
    currentHeadRun.stage === run.stage &&
    head.role === proposal.role &&
    head.authorityLayer === proposal.authorityLayer &&
    head.targetPath === proposal.targetPath &&
    head.baseSha256 === proposal.baseSha256;
};

/** No promotion without an exact, still-current human ACCEPT of the typed
 * outcome proposal. A later draft, question or competing decision invalidates
 * earlier consent; the entitled conformance turn itself does not. */
export const stageAcceptanceIsCurrent = (
  events: readonly RunEvent[],
  completion: StageCompletion,
): boolean => {
  const accept = events.findLast((event) =>
    event.event.tag === "STAGE_DECISION_RECORDED" &&
    event.event.decision.tag === "ACCEPT");
  if (accept === undefined || accept.event.tag !== "STAGE_DECISION_RECORDED" ||
      accept.event.decision.tag !== "ACCEPT") return false;
  const outcomeEventId = accept.event.decision.outcomeEventId;
  const outcome = events.find((event) => event.id === outcomeEventId);
  if (outcome?.event.tag !== "STAGE_OUTCOME_PROPOSED") return false;
  if (canonicalJson(outcome.event.completion) !== canonicalJson(completion)) return false;
  return !events.some((event) => event.sequence > accept.sequence && (
    event.event.tag === "ARTIFACT_PROPOSAL_CREATED" ||
    event.event.tag === "HUMAN_INPUT_REQUESTED" ||
    event.event.tag === "STAGE_DECISION_RECORDED" ||
    event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"
  ));
};

/** One deterministic STAGE input decision; callers retain their own external proofs. */
export const stageRunInputRefusal = (
  run: Run, events: readonly RunEvent[], requestEventId: RunEventId | null,
): string | null => {
  if (run.role !== "STAGE" || !["R1", "R2", "DESIGN", "PLAN", "R3"].includes(run.stage))
    return "human input is valid only for pre-signoff STAGE Runs";
  const interaction = stageRunInteraction(run, events);
  if (interaction.tag === "CLOSED") return "Run is not accepting human input";
  // CL-SD02: an unaccepted working draft is material, not a turn-owning lock.
  // Questions, answers and revisions remain admitted while it is pending; only
  // a durable publication intent fences new input until it is reconciled.
  if (deriveProposalDecision(events).tag === "ADOPTION_IN_PROGRESS")
    return "human input is unavailable while a publication intent owns the draft";
  const refusal = "human input is not admitted by the current STAGE interaction";
  if (!stageInputIsAdmitted(interaction, requestEventId)) return refusal;
  if (interaction.tag !== "OPEN") return null;
  const trigger = events.findLast(event => event.event.tag === "STAGE_STARTED" ||
    event.event.tag === "HUMAN_INPUT_RECEIVED");
  return trigger !== undefined && events.some(event => event.sequence > trigger.sequence &&
    event.event.tag === "AGENT_MESSAGE_FINAL" && event.event.text.trim().length > 0) ? null : refusal;
};

export const stageRunInputIsAdmitted = (
  run: Run, events: readonly RunEvent[], requestEventId: RunEventId | null,
): boolean => stageRunInputRefusal(run, events, requestEventId) === null;

export const stageProposalDecisionIsCurrent = (
  workItem: Pick<WorkItem, "status">,
  runId: RunId, currentRunId: RunId | null, interaction: StageRunInteraction | null,
  decision: ProposalDecision, proposalEventId: RunEventId,
): boolean => workItem.status === "ACTIVE" && runId === currentRunId &&
  interaction?.tag === "OPEN" && decision.tag !== "NONE" &&
  decision.proposalEventId === proposalEventId;

export const proposalDecisionMatchesPhase = (
  decision: ProposalDecision, proposalEventId: RunEventId,
  phase: "PENDING" | "ADOPTION_IN_PROGRESS",
): boolean => decision.tag === phase && decision.proposalEventId === proposalEventId;

export const proposalEligibilityMatchesCreated = (
  created: RunEvent | undefined, observed: RunEvent | undefined,
): boolean => created?.event.tag === "ARTIFACT_PROPOSAL_CREATED" &&
  observed?.event.tag === "ARTIFACT_PROPOSAL_CREATED" &&
  canonicalJson(created) === canonicalJson(observed);

export const stageRunCancellationIsAdmitted = (
  run: Run,
  events: readonly RunEvent[],
): boolean => {
  if (
    run.role !== "STAGE" ||
    (run.status !== "RUNNING" && run.status !== "WAITING_FOR_INPUT")
  ) {
    return false;
  }
  const interaction = stageRunInteraction(run, events);
  if (interaction.tag === "CLOSED") return false;
  // Cancellation settles/discards the exact unaccepted draft atomically, but
  // must never cancel away a durable accepted publication intent.
  return deriveProposalDecision(orderedEvents(run, events)).tag !== "ADOPTION_IN_PROGRESS";
};

export const stageProviderBatchRejectionCode = (
  run: Run,
  priorEvents: readonly RunEvent[],
  payloads: readonly RunEventPayload[],
  permanentAuthorityProposalIsAdmitted: PermanentAuthorityProposalAdmission =
    () => false,
  admittedProposalTuples?: readonly AdmittedArtifactProposalTuple[],
): StageProviderBatchRejectionCode | null => {
  if (payloads.length === 0) return "EMPTY_BATCH";

  const messages = payloads.filter((payload) => payload.tag === "AGENT_MESSAGE_FINAL");
  const input = payloads.filter((payload) => payload.tag === "HUMAN_INPUT_REQUESTED");
  const blocked = payloads.filter((payload) => payload.tag === "STAGE_BLOCKED");
  const completed = payloads.filter((payload) => payload.tag === "STAGE_COMPLETED");
  const outcomes = payloads.filter((payload) => payload.tag === "STAGE_OUTCOME_PROPOSED");
  const proposals = payloads.filter((payload) => artifactProposalPayload(run, payload));

  if (messages.length > 1) return "MULTIPLE_AGENT_MESSAGES";
  if (input.length > 1) return "MULTIPLE_REQUIRED_INPUT";
  if (blocked.length > 1) return "MULTIPLE_STAGE_BLOCK";
  if (completed.length > 1) return "MULTIPLE_STAGE_COMPLETION";
  if (outcomes.length > 1) return "MULTIPLE_STAGE_OUTCOMES";

  // P6 §10/§11.1: question, block, proposed outcome and completion are mutually
  // exclusive controlling events. A working draft is material, not a control;
  // it may accompany a question or a proposed outcome, but never a terminal
  // block/completion. Supersession replaces an unaccepted head rather than
  // blocking the turn on it.
  const controlling =
    Number(input.length > 0) +
    Number(blocked.length > 0) +
    Number(outcomes.length > 0) +
    Number(completed.length > 0);
  if (controlling > 1) return "MULTIPLE_CONTROLS";
  if (proposals.length > 1) return "MULTIPLE_LIFECYCLE_PROPOSALS";
  if (proposals.length === 1 && (blocked.length > 0 || completed.length > 0)) {
    return "PROPOSAL_WITH_CONTROL";
  }

  const proposal = proposals[0];
  if (proposal?.tag === "ARTIFACT_PROPOSAL_CREATED") {
    const lifecycleProposal = proposal.role === run.stage;
    const permanentAuthorityProposal =
      permanentAuthorityProposalIsAdmitted(proposal);
    if (!lifecycleProposal && !permanentAuthorityProposal) {
      return "PROPOSAL_ROLE_MISMATCH";
    }
    // P6 §10/§11.1: a replacement must name the exact current unaccepted head
    // of the admitted authoring chain. Retired encodings without the field are
    // inspection history and cannot be superseded by a current turn.
    const draft = proposal as WorkingDraft;
    if (draft.supersedesProposalEventId !== undefined) {
      if (deriveProposalDecision(priorEvents).tag === "ADOPTION_IN_PROGRESS") {
        return "STALE_DRAFT_SUPERSESSION";
      }
      const created = priorEvents.filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_CREATED");
      const superseded = new Set(created.map((event) =>
        (event.event as WorkingDraft).supersedesProposalEventId));
      const head = created.findLast((event) => !superseded.has(event.id)) ?? null;
      if (head === null) {
        if (draft.supersedesProposalEventId !== null) return "STALE_DRAFT_SUPERSESSION";
      } else if (draft.supersedesProposalEventId !== head.id) {
        return "STALE_DRAFT_SUPERSESSION";
      }
    }
    // P6 §25: role/layer/path/base are one correlated identity computed from
    // current authority by the owning stage. A valid-shaped proposal with a
    // foreign tuple is an admission failure, never a format-repair opportunity.
    if (
      admittedProposalTuples !== undefined &&
      !artifactProposalMatchesAdmittedTuple(proposal, admittedProposalTuples)
    ) {
      return "PROPOSAL_IDENTITY_MISMATCH";
    }
  }

  const completion = completed[0];
  if (
    completion?.tag === "STAGE_COMPLETED" &&
    completion.completion.stage !== run.stage
  ) {
    return "COMPLETION_STAGE_MISMATCH";
  }
  const outcome = outcomes[0];
  if (
    outcome?.tag === "STAGE_OUTCOME_PROPOSED" &&
    outcome.completion.stage !== run.stage
  ) {
    return "COMPLETION_STAGE_MISMATCH";
  }

  const block = blocked[0];
  if (block?.tag === "STAGE_BLOCKED" && block.owningStage !== run.stage) {
    return "BLOCK_STAGE_MISMATCH";
  }

  if (
    controlling === 0 &&
    (
      messages.length !== 1 ||
      messages[0]?.tag !== "AGENT_MESSAGE_FINAL" ||
      messages[0].text.trim().length === 0
    )
  ) {
    return "OPEN_REQUIRES_AGENT_MESSAGE";
  }

  return null;
};

const stageProviderBatchRejectionMessage = (
  code: StageProviderBatchRejectionCode,
): string => {
  switch (code) {
    case "EMPTY_BATCH": return "STAGE provider result must be non-empty";
    case "MULTIPLE_AGENT_MESSAGES": return "STAGE provider turn contains multiple agent messages";
    case "MULTIPLE_REQUIRED_INPUT":
    case "MULTIPLE_STAGE_BLOCK":
    case "MULTIPLE_STAGE_COMPLETION":
    case "MULTIPLE_STAGE_OUTCOMES":
      return "STAGE provider turn contains duplicate controlling events";
    case "MULTIPLE_CONTROLS": return "STAGE provider turn contains contradictory controlling events";
    case "MULTIPLE_LIFECYCLE_PROPOSALS": return "STAGE provider turn contains multiple lifecycle proposals";
    case "PROPOSAL_WITH_CONTROL": return "lifecycle proposal cannot coexist with a controlling event";
    case "UNRESOLVED_LIFECYCLE_PROPOSAL": return "Run already has an unresolved lifecycle proposal";
    case "PROPOSAL_ROLE_MISMATCH": return "lifecycle proposal role must equal owning Run stage or be an admitted permanent authority target";
    case "STALE_DRAFT_SUPERSESSION": return "draft replacement must supersede the exact current unaccepted head";
    case "PROPOSAL_IDENTITY_MISMATCH": return "proposal role/layer/path/base must match an exact admitted correlated tuple";
    case "COMPLETION_STAGE_MISMATCH": return "STAGE_COMPLETED stage must equal owning Run stage";
    case "BLOCK_STAGE_MISMATCH": return "STAGE_BLOCKED owner must equal owning Run stage";
    case "OPEN_REQUIRES_AGENT_MESSAGE": return "OPEN STAGE provider turn requires exactly one non-blank agent message";
  }
};

export const isDurableDecisionRequest = (
  event: RunEventPayload,
): event is Extract<RunEventPayload, { tag: "HUMAN_INPUT_REQUESTED" }> =>
  event.tag === "HUMAN_INPUT_REQUESTED" &&
  (event.category === "STAGE_CHOICE" ||
    event.category === "AUTHORITY_DECISION" ||
    event.category === "AUTHORITY_CONFLICT");

const linkedStageRunIds = (
  events: readonly RunEvent[],
): ReadonlySet<RunId> => new Set(
  events.flatMap((event) =>
    event.event.tag === "STAGE_STARTED" && event.event.continuedFromRunId !== undefined
      ? [event.event.continuedFromRunId]
      : [],
  ),
);

const durableDecisionRequestsForRuns = (
  events: readonly RunEvent[],
  runIds: ReadonlySet<RunId>,
): ReadonlyMap<RunEventId, RunEvent> => {
  const requests = new Map<RunEventId, RunEvent>();
  for (const event of events) {
    if (isDurableDecisionRequest(event.event) && runIds.has(event.runId)) {
      requests.set(event.id, event);
    }
  }
  return requests;
};

const latestDurableDecisionAnswer = (
  events: readonly RunEvent[],
  requests: ReadonlyMap<RunEventId, RunEvent>,
  currentRunId: RunId,
  linkedRunIds: ReadonlySet<RunId>,
): RunEvent | undefined => events.findLast((event) => {
  if (event.event.tag !== "HUMAN_INPUT_RECEIVED" || event.event.requestEventId === null) {
    return false;
  }
  const request = requests.get(event.event.requestEventId);
  return request !== undefined &&
    (request.runId === event.runId ||
      (event.runId === currentRunId && linkedRunIds.has(request.runId)));
});

export const durableDecisionCompletionIsAdmitted = (
  run: Run,
  events: readonly RunEvent[],
  historicalDecisionEvidence: readonly RunEvent[] = [],
): boolean => {
  const currentHistory = orderedEvents(run, events);
  const linkedRunIds = linkedStageRunIds(currentHistory);
  const relevantRunIds = new Set<RunId>([run.id, ...linkedRunIds]);
  const history = [...historicalDecisionEvidence, ...currentHistory];
  const durableRequests = durableDecisionRequestsForRuns(history, relevantRunIds);
  if (durableRequests.size === 0) return true;

  const currentAnswer = latestDurableDecisionAnswer(
    currentHistory,
    durableRequests,
    run.id,
    linkedRunIds,
  );
  const historicalAnswer = latestDurableDecisionAnswer(
    historicalDecisionEvidence,
    durableRequests,
    run.id,
    linkedRunIds,
  );
  const answeredInput = currentAnswer ?? historicalAnswer;
  if (answeredInput === undefined) return false;

  // P6 §§10/37.3: the rationale must be the final message of the controlling
  // turn that carries the exact selected durable input, not an arbitrary later
  // message. Bind it to the input's own Run or to the exact linked successor
  // through STAGE_STARTED; no adoption chronology or duplicate feedback carrier.
  const rationale = currentHistory.findLast((event) =>
    event.event.tag === "AGENT_MESSAGE_FINAL" &&
    event.event.text.trim().length > 0);
  if (rationale === undefined) return false;
  if (answeredInput.runId === run.id) {
    return rationale.runId === run.id && rationale.sequence > answeredInput.sequence;
  }
  const linkedStart = currentHistory.find((event) =>
    event.event.tag === "STAGE_STARTED" &&
    event.event.continuedFromRunId === answeredInput.runId);
  return linkedStart !== undefined && rationale.sequence > linkedStart.sequence;
};

export const validateStageProviderTurn = (
  run: Run,
  priorEvents: readonly RunEvent[],
  payloads: readonly RunEventPayload[],
  permanentAuthorityProposalIsAdmitted: PermanentAuthorityProposalAdmission =
    () => false,
  historicalDecisionEvidence: readonly RunEvent[] = [],
  admittedProposalTuples?: readonly AdmittedArtifactProposalTuple[],
): void => {
  if (run.role !== "STAGE" || run.status !== "RUNNING") {
    throw new TypeError("provider turn requires RUNNING STAGE Run");
  }
  if (stageRunInteraction(run, priorEvents).tag !== "PROCESSING") {
    throw new TypeError("STAGE provider result requires PROCESSING interaction");
  }

  const rejection = stageProviderBatchRejectionCode(
    run,
    priorEvents,
    payloads,
    permanentAuthorityProposalIsAdmitted,
    admittedProposalTuples,
  );
  if (rejection !== null) {
    throw new TypeError(stageProviderBatchRejectionMessage(rejection));
  }
  if (
    payloads.some((payload) => payload.tag === "STAGE_COMPLETED") &&
    (payloads.filter((payload) => payload.tag === "AGENT_MESSAGE_FINAL").length !== 1 ||
      payloads.find((payload) => payload.tag === "AGENT_MESSAGE_FINAL")?.text.trim().length === 0)
  ) {
    throw new TypeError(
      "STAGE_COMPLETED requires one non-blank final-message rationale",
    );
  }
  // A durable decision is admitted by the exact selected input carried by
  // this provider turn and its non-blank final rationale.  Adoption is a
  // separate publication/intent boundary; chronology alone cannot prove that
  // this turn answered the selected input, so it is deliberately not used as
  // a completion gate here.  Keep the historical evidence argument in the
  // signature for old callers/readers, but do not let it create a second
  // decision carrier or a durable-decision status.
  void historicalDecisionEvidence;
};

const completionDestination = (completion: StageCompletion): WorkStage => {
  switch (completion.stage) {
    case "R1":
      return completion.outcome === "CONFIRMED" ? "R2" : "COMPLETE";
    case "R2":
      return "DESIGN";
    case "DESIGN":
      return "PLAN";
    case "PLAN":
      return "R3";
    case "R3":
      switch (completion.outcome) {
        case "READY_FOR_SIGNOFF": return "AWAITING_SIGNOFF";
        case "RETURN_TO_RESEARCH": return "R1";
        case "RETURN_TO_REQUIREMENTS": return "R2";
        case "RETURN_TO_DESIGN": return "DESIGN";
        case "RETURN_TO_PLAN": return "PLAN";
      }
  }
};

const artifactOwnerStage = (artifact: ArtifactRef): WorkStage | null =>
  artifact.role === "R1" ||
  artifact.role === "R2" ||
  artifact.role === "DESIGN" ||
  artifact.role === "PLAN" ||
  artifact.role === "R3"
    ? artifact.role
    : null;

// Admission is a same-Run fact, independent of later material freshness.
export const admittedStageCompletion = (
  workItemId: WorkItem["id"],
  run: Run,
  events: readonly RunEvent[],
): Extract<RunEventPayload, { tag: "STAGE_COMPLETED" }> | null => {
  if (run.workItemId !== workItemId || run.role !== "STAGE" || run.status !== "COMPLETED") return null;
  const history = events.filter((event) => event.runId === run.id);
  const completions = history.filter((event) => event.event.tag === "STAGE_COMPLETED");
  const conformances = history.filter((event) => event.event.tag === "CONFORMANCE_PASSED");
  const completion = completions[0];
  const conformance = conformances[0];
  if (completions.length !== 1 || conformances.length !== 1 ||
      completion?.event.tag !== "STAGE_COMPLETED" ||
      conformance?.event.tag !== "CONFORMANCE_PASSED" ||
      history.some((event) => event.event.tag === "CONFORMANCE_FAILED" || event.event.tag === "STAGE_BLOCKED") ||
      completion.sequence >= conformance.sequence ||
      completion.event.completion.stage !== run.stage ||
      conformance.event.stage !== run.stage ||
      conformance.event.contextHash !== run.contextHash ||
      completion.event.artifactRefIds.length !== 1 ||
      conformance.event.outputArtifactRefIds.length !== 1 ||
      completion.event.artifactRefIds[0] !== conformance.event.outputArtifactRefIds[0]) return null;
  return completion.event;
};

// Terminal R1 is absorbing. A historical Approval is not evidence against
// a later admitted terminal R1, but two admitted terminal origins are inconsistent.
export const admittedTerminalR1Artifact = (
  workItem: WorkItem,
  runs: readonly Run[],
  events: readonly RunEvent[],
  artifacts: readonly ArtifactRef[],
  allowedR1Completions: readonly StageCompletion["outcome"][],
): ArtifactRef | null => {
  if (workItem.stage !== "COMPLETE") return null;
  const terminal = runs.flatMap((run) => {
    const completion = admittedStageCompletion(workItem.id, run, events);
    return completion?.completion.stage === "R1" && completion.completion.outcome !== "CONFIRMED"
      ? [completion] : [];
  });
  if (terminal.length === 0) return null;
  const completion = terminal[0]!;
  if (terminal.length !== 1 ||
      !allowedR1Completions.includes(completion.completion.outcome) ||
      completion.completion.outcome !== workItem.outcome) {
    throw new TypeError("ambiguous or inconsistent terminal R1 completion evidence");
  }
  const matches = artifacts.filter((artifact) =>
    artifact.id === completion.artifactRefIds[0] &&
    artifact.workItemId === workItem.id && artifact.role === "R1");
  if (matches.length !== 1) {
    throw new TypeError("terminal R1 completion lacks its exact output ArtifactRef");
  }
  return matches[0]!;
};

export const deriveReachedStages = (
  workItem: WorkItem,
  runs: readonly Run[],
  events: readonly RunEvent[],
  _artifacts: readonly ArtifactRef[],
  approvals: readonly Approval[],
  reviewEvents: readonly CandidateReviewEvent[] = [],
): ReadonlySet<WorkStage> => {
  const reached = new Set<WorkStage>(["IDEA", workItem.stage]);
  for (const run of runs) {
    if (run.workItemId !== workItem.id) continue;
    reached.add(run.stage);
    if (run.stage === "EXECUTION") {
      reached.add("AWAITING_SIGNOFF");
      reached.add("EXECUTION");
    }
  }
  for (const run of runs) {
    const completion = admittedStageCompletion(workItem.id, run, events);
    if (completion !== null) reached.add(completionDestination(completion.completion));
  }
  const admittedApprovals = approvals.filter(approval => approval.workItemId === workItem.id);
  if (admittedApprovals.length > 0) {
    reached.add("AWAITING_SIGNOFF");
    reached.add("EXECUTION");
  }
  const reviewOpened = admittedApprovals.some((approval) => {
    const history = reviewEvents.filter(entry => entry.approvalId === approval.id);
    const seen = new Set(history.map(entry => entry.id));
    return history.length > 0 &&
      seen.size === history.length &&
      history.every((entry, index) => entry.sequence === index + 1) &&
      history.some(entry => entry.event.tag === "OPENED");
  });
  if (reviewOpened) reached.add("AWAITING_ACCEPTANCE");
  if (workItem.stage === "COMPLETE") reached.add("COMPLETE");
  return reached;
};

export const reachStateForStage = (
  workItem: Pick<WorkItem, "stage">,
  reached: ReadonlySet<WorkStage>,
  stage: WorkStage,
): ReachState =>
  stage === workItem.stage
    ? "CURRENT"
    : reached.has(stage)
      ? "REACHED_HISTORICAL"
      : "UNREACHED";

export const normalizeMaterialCurrentness = (
  current: boolean,
  changedMaterialOwners: readonly UpstreamReturnStage[],
): MaterialCurrentness => {
  if (current) return { tag: "CURRENT" };
  const owner = earliestStage(changedMaterialOwners);
  if (
    owner !== "R1" &&
    owner !== "R2" &&
    owner !== "DESIGN" &&
    owner !== "PLAN" &&
    owner !== "R3"
  ) {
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
  return reach === "UNREACHED"
    ? { tag: "DRAFT" }
    : { tag: "UPDATED_VALIDATION_REQUIRED" };
};

export const materialCurrentnessForStage = (
  currentness: MaterialCurrentness,
  stage: UpstreamReturnStage,
): MaterialCurrentness =>
  currentness.tag === "STALE" &&
    stageRank(stage) >= stageRank(currentness.owner)
    ? currentness
    : { tag: "CURRENT" };

export const artifactHasCurrentStageConformance = (
  artifact: ArtifactRef,
  runs: readonly Run[],
  events: readonly RunEvent[],
): boolean => {
  const owner = artifactOwnerStage(artifact);
  if (
    owner !== "R1" &&
    owner !== "R2" &&
    owner !== "DESIGN" &&
    owner !== "PLAN" &&
    owner !== "R3"
  ) {
    return false;
  }
  return runs.some((run) => {
    if (run.stage !== owner) return false;
    const completion = admittedStageCompletion(artifact.workItemId, run, events);
    return completion !== null && completion.artifactRefIds[0] === artifact.id;
  });
};

// Task API projects approvals in canonical approvedAt/id order; the last group
// is the only authority for an active or successfully completed execution.
export const latestApprovalTasks = (tasks: readonly ExecutionTask[]): readonly ExecutionTask[] => {
  const approval = tasks.at(-1)?.approvalId;
  return approval === undefined ? [] : tasks.filter((task) => task.approvalId === approval);
};

export const deriveExecutionOwner = (
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
): ExecutionOwner => {
  const blocked = tasks.find((task) => task.state === "BLOCKED");
  if (blocked !== undefined) return { tag: "BLOCKED_TASK", taskId: blocked.id };

  const running = tasks.find((task) => task.state === "RUNNING");
  if (running !== undefined) return { tag: "CURRENT_TASK", taskId: running.id };

  const activeTaskId = [...runs]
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

  const successfulTaskIds = new Set(
    tasks
      .filter(
        (task) =>
          task.state === "CANDIDATE_DONE" ||
          task.state === "ALREADY_SATISFIED",
      )
      .map((task) => task.id),
  );
  const eligible = tasks.find(
    (task) =>
      task.state === "TODO" &&
      task.dependsOn.every((dependencyId) => successfulTaskIds.has(dependencyId)),
  );
  return eligible === undefined
    ? { tag: "NONE" }
    : { tag: "CURRENT_TASK", taskId: eligible.id };
};

// Task ordinals span BUILDER, REVIEWER and REMEDIATOR roles. Selection does
// not establish the execution owner or advance the validation boundary.
export const executionTaskRuns = (
  taskId: ExecutionTaskId,
  runs: readonly Run[],
): readonly Run[] => [...runs]
  .filter((run) => run.executionTaskId === taskId && run.stage === "EXECUTION" && run.role !== "STAGE")
  .sort((left, right) => left.attempt - right.attempt || left.id.localeCompare(right.id));

// Every current task keeps its own observation; deriveExecutionOwner remains the
// single current-attention selector and never substitutes for this list.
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

export const deriveExecutionTaskStates = (
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
): readonly ExecutionTaskStateObservation[] => {
  const satisfied = new Set<ExecutionTaskId>(
    tasks
      .filter((task) => task.state === "CANDIDATE_DONE" || task.state === "ALREADY_SATISFIED")
      .map((task) => task.id),
  );
  return tasks.map((task) => {
    const taskRuns = executionTaskRuns(task.id, runs);
    const activeRun = taskRuns.find(
      (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
    ) ?? null;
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
          ? { ...observation, tag: "RUNNING_BETWEEN_ROLES" } as const
          : { ...observation, tag: "RUNNING_WITH_ACTIVE_RUN" } as const;
      case "TODO":
        return task.dependsOn.every((dependencyId) => satisfied.has(dependencyId))
          ? { ...observation, tag: "ELIGIBLE_TODO" } as const
          : { ...observation, tag: "DEPENDENCY_WAITING" } as const;
    }
    throw new TypeError("unsupported execution task state");
  });
};

export const terminalExecutionFailureEvent = (
  run: Run,
  events: readonly RunEvent[],
): RunEvent | null => {
  const classification = run.terminalClassification;
  if ((run.status !== "BLOCKED" && run.status !== "FAILED") || classification === null ||
      run.stage !== "EXECUTION" || run.role === "STAGE") return null;
  return events.filter((event) => event.runId === run.id)
    .sort((left, right) => left.sequence - right.sequence)
    .findLast(({ event }) => {
      switch (event.tag) {
        case "VALIDATION_FAILED": return event.classification === classification;
        case "STAGE_BLOCKED": return classification === "PRECONDITION_FAILED" &&
          (run.role === "BUILDER" || run.role === "REMEDIATOR") && event.owningStage === "EXECUTION";
        case "PRODUCTIVE_INVOCATION_FAILED": return event.classification === classification;
        case "PROVIDER_FAILED": return classification === "PROVIDER_FAILURE";
        default: return false;
      }
    }) ?? null;
};

const validationOrder: readonly ValidationStage[] = [
  "V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7",
];

const validationBoundaryFromEvents = (
  validationEvents: readonly RunEvent[],
): ValidationBoundary => {
  const failure = [...validationEvents]
    .filter((event) => event.event.tag === "VALIDATION_FAILED")
    .at(-1);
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
    if (predecessor === undefined || predecessor.attempt >= run.attempt ||
        predecessor.workItemId !== run.workItemId || predecessor.baselineCommit !== run.baselineCommit) {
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
      if (approval === null || approval.id !== task.approvalId ||
          approval.workItemId !== run.workItemId || approval.baselineCommit !== run.baselineCommit ||
          predecessor.role !== "REVIEWER") throw new TypeError("QA reviewer requires exact signed candidate lineage");
      const history=orderedCandidateReviewEvents(approval.id,reviewHistory);
      const start=requireUnique(history.filter(entry=>entry.event.tag==="REVIEW_STARTED"&&entry.event.runId===run.id),
        "QA reviewer requires exact REVIEW_STARTED admission");
      if(start.event.tag!=="REVIEW_STARTED")throw new TypeError("QA reviewer admission is invalid");
      const priorHistory=history.filter(entry=>entry.sequence<=start.sequence);
      const rounds=reconstructCandidateRounds(approval,tasks,runs,events,priorHistory);
      candidateFindingDispositions(priorHistory,rounds,tasks,runs,events);
    } else if (candidateEvent.event.tag !== "CANDIDATE_STATE_RECORDED" ||
        (predecessor.role !== "BUILDER" && predecessor.role !== "REMEDIATOR")) {
      throw new TypeError("REVIEWER trigger must identify CANDIDATE_STATE_RECORDED from the current task builder or remediator");
    }
    // A retry with the same candidate trigger starts its own independent proof.
    return validationBoundaryFromEvents(runEvents);
  }

  const ownFailure = runEvents.findLast(
    (event) => event.event.tag === "VALIDATION_FAILED",
  );
  if (ownFailure?.event.tag === "VALIDATION_FAILED") {
    return validationBoundaryFromEvents(runEvents);
  }

  const candidate = runEvents.findLast(
    (event) => event.event.tag === "CANDIDATE_STATE_RECORDED",
  );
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

export const latestCurrentStageRun = (
  workItem: Pick<WorkItem, "id" | "stage">,
  runs: readonly Run[],
): Run | null =>
  [...runs]
    .filter((run) =>
      run.workItemId === workItem.id &&
      run.role === "STAGE" &&
      run.stage === workItem.stage,
    )
    .sort(
      (left, right) =>
        right.attempt - left.attempt ||
        right.startedAt.localeCompare(left.startedAt) ||
        right.id.localeCompare(left.id),
    )
    .at(0) ?? null;

const activeLifecycleRun = (run: Run): boolean =>
  run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT";

export const stageStartOwnerIsAdmitted = (workItem: Pick<WorkItem, "stage" | "status">): boolean =>
  workItem.status === "ACTIVE" && (workItem.stage === "IDEA" || workItem.stage === "R1" ||
    workItem.stage === "R2" || workItem.stage === "DESIGN" || workItem.stage === "PLAN" || workItem.stage === "R3");

export const ordinaryStageStartIsAdmitted = (
  workItem: Pick<WorkItem, "id" | "stage" | "status">, runs: readonly Run[],
): boolean => {
  if (!stageStartOwnerIsAdmitted(workItem) ||
      runs.some(run => run.workItemId === workItem.id && activeLifecycleRun(run))) return false;
  const latest = latestCurrentStageRun({ ...workItem, stage: workItem.stage === "IDEA" ? "R1" : workItem.stage }, runs);
  return latest === null || !["FAILED", "BLOCKED", "CANCELLED"].includes(latest.status);
};

export const stagePredecessorInteractionIsAdmitted = (
  run: Run, interaction: StageRunInteraction, linked: boolean,
): boolean => linked
  ? (interaction.tag === "CLOSED" && (run.status === "FAILED" || run.status === "BLOCKED")) ||
    ((interaction.tag === "OPEN" || interaction.tag === "REQUIRED_INPUT") && activeLifecycleRun(run))
  : interaction.tag === "CLOSED" && ["FAILED", "BLOCKED", "CANCELLED"].includes(run.status);

export const stageRecoveryStartIsAdmitted = (
  workItem: WorkItem, runs: readonly Run[], interaction: StageRunInteraction | null,
  proposal: ProposalDecision, recovery: RecoveryDisposition, currentness: MaterialCurrentness,
): boolean => {
  if (!stageStartOwnerIsAdmitted(workItem) || proposal.tag !== "NONE" ||
      currentness.tag !== "CURRENT" || interaction === null) return false;
  const predecessor = latestCurrentStageRun(workItem, runs);
  if (predecessor === null || runs.some(run => run.workItemId === workItem.id &&
      run.id !== predecessor.id && activeLifecycleRun(run))) return false;
  if (recovery.tag === "START_NEW_STAGE_ATTEMPT")
    return stagePredecessorInteractionIsAdmitted(predecessor, interaction, false);
  if (recovery.tag === "RETRY_CURRENT_STAGE" || recovery.tag === "CONTINUE_CURRENT_STAGE")
    return stagePredecessorInteractionIsAdmitted(predecessor, interaction, true);
  return false;
};

export const nonExecutionResumeIsAdmitted = (
  workItem: Pick<WorkItem, "id" | "stage" | "status">, runs: readonly Run[],
): boolean => workItem.stage !== "EXECUTION" && workItem.status === "BLOCKED" &&
  !runs.some(run => run.workItemId === workItem.id && activeLifecycleRun(run));

export const authorityReturnIsAdmitted = (
  workItem: Pick<WorkItem, "id" | "stage">, runs: readonly Run[],
  proposal: ProposalDecision, interaction: StageRunInteraction | null,
  sourceReconciliation: boolean,
): boolean => proposal.tag === "NONE" &&
  (!runs.some(run => run.workItemId === workItem.id && activeLifecycleRun(run)) ||
    (!sourceReconciliation && ["R1", "R2", "DESIGN", "PLAN", "R3"].includes(workItem.stage) &&
      (interaction?.tag === "OPEN" || interaction?.tag === "REQUIRED_INPUT")));

export const signoffOwnerIsAdmitted = (workItem: Pick<WorkItem, "stage" | "status">): boolean =>
  workItem.stage === "AWAITING_SIGNOFF" && workItem.status === "ACTIVE";

export const signoffPackageIsAdmitted = (
  workItem: Pick<WorkItem, "stage" | "status">,
  expected: Sha256 | null | undefined, observed: Sha256 | null | undefined,
): boolean => signoffOwnerIsAdmitted(workItem) && expected != null && expected === observed;

/** Only shared canonical owner/state conditions; execution entitlement and effects remain separate. */
export const executionTaskActionIsAdmitted = (
  workItem: Pick<WorkItem, "stage" | "status">,
  task: Pick<ExecutionTask, "state">, action: ExecutionTaskAction,
  latestRun: Run | null, active: boolean,
): boolean => {
  if (workItem.stage !== "EXECUTION") return false;
  switch (action) {
    case "START": return workItem.status === "ACTIVE" && task.state === "TODO" && !active;
    case "CONTINUE": return workItem.status === "ACTIVE" && task.state === "RUNNING" && latestRun !== null && !active;
    case "CANCEL": return workItem.status === "ACTIVE" && task.state === "RUNNING" && latestRun !== null && active;
    case "RESUME": return task.state === "BLOCKED" && latestRun !== null && !active;
    case "RETURN_EXHAUSTED": return workItem.status === "BLOCKED" && task.state === "BLOCKED" && latestRun !== null && !active;
  }
};

export const deriveRecoveryDisposition = (
  workItem: WorkItem,
  runs: readonly Run[],
  currentness: MaterialCurrentness,
  continuationRequired = false,
): RecoveryDisposition => {
  if (currentness.tag === "STALE") return { tag: "RECONCILE_AUTHORITY" };
  if (workItem.status === "BLOCKED") return { tag: "RESUME_CURRENT_OWNER" };
  if (continuationRequired) return {tag:"CONTINUE_CURRENT_STAGE"};
  const latest = latestCurrentStageRun(workItem, runs);
  if (
    latest !== null &&
    workItem.status === "ACTIVE" &&
    (latest.status === "FAILED" || latest.status === "BLOCKED")
  ) {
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
  const active = (run: Run): boolean =>
    run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT";

  if (
    ownedRuns.some((run) =>
      run.role === "STAGE" &&
      active(run) &&
      run.stage !== workItem.stage
    )
  ) {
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
    const unresolved = unresolvedInputRequests(orderedEvents(currentStageRun, runEvents));
    if ((currentStageRun.status === "WAITING_FOR_INPUT") !== (unresolved.length === 1)) {
      return "CONVERGING";
    }
  }

  for (const run of ownedRuns) {
    if (run.executionTaskId === null) continue;
    const task = tasks.find((candidate) => candidate.id === run.executionTaskId);
    if (active(run)) {
      if (
        workItem.stage !== "EXECUTION" ||
        task === undefined ||
        task.state !== "RUNNING"
      ) {
        return "CONVERGING";
      }
      continue;
    }
  }

  const taskStates = deriveExecutionTaskStates(tasks, ownedRuns);
  for (const state of taskStates) {
    if (state.tag === "RUNNING_BETWEEN_ROLES" && state.latestRunId === null) return "CONVERGING";
  }
  if (workItem.stage === "EXECUTION") {
    const blocked = taskStates.some(state => state.tag === "BLOCKED");
    const progressing = taskStates.some(state => state.tag === "RUNNING_WITH_ACTIVE_RUN" ||
      state.tag === "RUNNING_BETWEEN_ROLES" || state.tag === "ELIGIBLE_TODO");
    if ((workItem.status === "BLOCKED" && (!blocked || progressing)) ||
        (workItem.status === "ACTIVE" && blocked && !progressing)) return "CONVERGING";
  }

  return "COHERENT";
};

export const deriveCurrentAttention = (input: Readonly<{
  workItem: WorkItem;
  coherence: ObservationCoherence;
  mutationConflict: boolean;
  stageInteraction: StageRunInteraction | null;
  proposal: ProposalDecision;
  recovery: RecoveryDisposition;
  currentness: MaterialCurrentness;
  executionOwner: ExecutionOwner;
  automaticWorkActive: boolean;
  ordinaryActionAvailable: boolean;
  acceptanceDecision?: AcceptanceDecision;
}>): CurrentAttentionTag => {
  if (input.coherence === "CONVERGING") return "CONVERGING";
  if (input.mutationConflict) return "MUTATION_CONFLICT";
  if (input.workItem.stage !== "AWAITING_ACCEPTANCE") {
    if (input.proposal.tag === "PENDING") return "PROPOSAL_DECISION";
    if (input.proposal.tag === "ADOPTION_IN_PROGRESS") return "PROPOSAL_ADOPTION";
    if (input.stageInteraction?.tag === "REQUIRED_INPUT" && input.currentness.tag === "CURRENT" &&
        input.recovery.tag === "NONE") return "REQUIRED_INPUT";
  }
  // Acceptance's explicit stale-authority precedence is over candidate-proof
  // unavailability. Outside Acceptance the ordered current blocker owns attention.
  if (input.workItem.stage === "AWAITING_ACCEPTANCE" && input.currentness.tag === "STALE")
    return "STALE_AUTHORITY";
  if (
    input.workItem.status === "BLOCKED" ||
    input.executionOwner.tag === "BLOCKED_TASK"
  ) return "BLOCKER";
  if (input.currentness.tag === "STALE") return "STALE_AUTHORITY";
  if (input.workItem.stage === "AWAITING_ACCEPTANCE") {
    switch (input.acceptanceDecision?.tag) {
      case "RECONCILE_AUTHORITY": case "RECONCILE_SOURCE": return "STALE_AUTHORITY";
      case "REANALYSE_PROOF_UNAVAILABLE": return "BLOCKER";
      case "QUEUED": return "PROCESSING";
      case "NONE": case undefined: return "ORDINARY";
      default: return "ACTIONABLE";
    }
  }
  if (input.recovery.tag !== "NONE") return "RECOVERY";
  if (
    input.stageInteraction?.tag === "PROCESSING" ||
    input.automaticWorkActive
  ) return "PROCESSING";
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
    recovery.tag === "START_NEW_STAGE_ATTEMPT" || recovery.tag === "CONTINUE_CURRENT_STAGE" ||
    recovery.tag === "RESUME_CURRENT_OWNER" ||
    recovery.tag === "RECONCILE_AUTHORITY"
  ) return "ACTION_REQUIRED";
  if (
    attention === "PROCESSING" ||
    attention === "PROPOSAL_ADOPTION" ||
    attention === "CONVERGING"
  ) return "PROCESSING";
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
      marker: reach === "CURRENT"
        ? railMarkerForCurrent(workItem, attention, recovery)
        : null,
    };
  });


// P6 §38.1 — exact successful proof and historical candidate reconstruction.
// No shell, provider, clock or digest computation is part of these decisions.
const requireUnique = <T>(values: readonly T[], reason: string): T => {
  if (values.length !== 1) throw new TypeError(reason);
  return values[0]!;
};

const candidateEventOwner = (
  approval: Approval, tasks: readonly ExecutionTask[], runs: readonly Run[], event: RunEvent,
): Readonly<{ task: ExecutionTask; run: Run }> => {
  const run = requireUnique(runs.filter(value => value.id === event.runId), "candidate Run missing or ambiguous");
  const task = requireUnique(tasks.filter(value => value.id === run.executionTaskId && value.approvalId === approval.id),
    "candidate must belong to exact signed task");
  if (run.workItemId !== approval.workItemId || run.baselineCommit !== approval.baselineCommit ||
      run.stage !== "EXECUTION" || run.status !== "COMPLETED") {
    throw new TypeError("candidate lacks completed exact signed Run");
  }
  return { task, run };
};

export const admittedCandidateMember = (
  approval: Approval, tasks: readonly ExecutionTask[], runs: readonly Run[], events: readonly RunEvent[],
  candidateEventId: RunEventId,
): CandidateMembers[number] => {
  const event = requireUnique(events.filter(value => value.id === candidateEventId), "candidate event missing or ambiguous");
  const { task, run } = candidateEventOwner(approval, tasks, runs, event);
  const ownEvents = orderedEvents(run, events.filter(value => value.runId === run.id));
  if (event.event.tag === "TASK_ALREADY_SATISFIED") {
    if (run.role !== "BUILDER" || run.triggerEventId !== null || run.terminalClassification !== "ALREADY_SATISFIED" ||
        ownEvents.filter(value => value.event.tag === "TASK_ALREADY_SATISFIED").length !== 1 ||
        ownEvents.some(value => value.event.tag === "CANDIDATE_STATE_RECORDED" || value.event.tag === "CANDIDATE_RECORDED")) {
      throw new TypeError("no-op member lacks admitted exact builder proof");
    }
    return [task.id, event.id];
  }
  if (event.event.tag !== "CANDIDATE_RECORDED" || run.role !== "REVIEWER" ||
      run.terminalClassification !== "CANDIDATE_DONE" ||
      ownEvents.filter(value => value.event.tag === "CANDIDATE_RECORDED").length !== 1) {
    throw new TypeError("candidate member lacks admitted exact reviewer proof");
  }
  const proof = event.event;
  const state = requireUnique(events.filter(value => value.id === proof.candidateStateEventId), "candidate state proof missing");
  const stateOwner = candidateEventOwner(approval, tasks, runs, state);
  if (state.event.tag !== "CANDIDATE_STATE_RECORDED" || stateOwner.task.id !== task.id ||
      (stateOwner.run.role !== "BUILDER" && stateOwner.run.role !== "REMEDIATOR") || stateOwner.run.attempt >= run.attempt) {
    throw new TypeError("candidate state has foreign or invalid lineage");
  }
  const trigger = requireUnique(events.filter(value => value.id === run.triggerEventId), "candidate reviewer trigger missing");
  if (trigger.id !== state.id) {
    if (trigger.event.tag !== "CANDIDATE_RECORDED" || trigger.event.candidateStateEventId !== state.id ||
        candidateEventOwner(approval, tasks, runs, trigger).task.id !== task.id) {
      throw new TypeError("candidate reviewer trigger does not identify replayed state");
    }
    const triggerRun = requireUnique(runs.filter(value => value.id === trigger.runId), "candidate trigger Run missing");
    if (triggerRun.attempt >= run.attempt) throw new TypeError("candidate trigger is not an earlier Run");
  }
  const validation = ownEvents.filter(value => value.event.tag === "VALIDATION_PASSED" || value.event.tag === "VALIDATION_FAILED");
  if (validation.length !== validationOrder.length || proof.validationEventIds.length !== validationOrder.length ||
      validation.some((value, index) => value.id !== proof.validationEventIds[index] ||
        value.event.tag !== "VALIDATION_PASSED" || value.event.stage !== validationOrder[index] || value.sequence >= event.sequence)) {
    throw new TypeError("candidate requires exact same-Run ordered V0–V7 proof");
  }
  const reviewPass = requireUnique(ownEvents.filter(value => value.event.tag === "REVIEW_PASSED"), "candidate lacks exact independent review");
  if (reviewPass.sequence >= validation[4]!.sequence) throw new TypeError("V4 requires preceding independent review");
  if (reviewPass.event.tag !== "REVIEW_PASSED" || reviewPass.event.minimumChange !== "MINIMUM_SUFFICIENT") {
    throw new TypeError("V6 requires independently reviewed minimum-sufficient change");
  }
  return [task.id, event.id];
};

const orderedCandidateMembers = (members: readonly CandidateMembers[number][]): CandidateMembers =>
  CandidateMembersSchema.parse([...members].sort((left, right) => left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));

export const candidateMembershipCanonicalJson = (approvalId: Approval["id"], members: CandidateMembers): string =>
  canonicalJson([approvalId, CandidateMembersSchema.parse(members)]);

export const orderedCandidateReviewEvents = (
  approvalId: Approval["id"], history: readonly CandidateReviewEvent[],
): readonly CandidateReviewEvent[] => {
  const seen = new Set<CandidateReviewEventId>();
  return history.map((value, index) => {
    const event = CandidateReviewEventSchema.parse(value);
    if (event.approvalId !== approvalId || event.sequence !== index + 1 || seen.has(event.id)) {
      throw new TypeError("candidate review stream identity or sequence conflict");
    }
    seen.add(event.id);
    return event;
  });
};

// Shared current Acceptance admission, independent of candidate proof and source
// freshness. The caller owns observation or recovery effects and their specific
// preconditions; repeat admission on the current facts before committing.
export const admitCurrentAcceptanceIdentity = (
  workItem: WorkItem, approval: Approval | null, expectedApprovalId: Approval["id"],
  expectedReviewSequence: number, history: readonly CandidateReviewEvent[], runs: readonly Run[],
) => {
  const ordered = orderedCandidateReviewEvents(expectedApprovalId, history);
  if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "ACTIVE" ||
      approval === null || approval.id !== expectedApprovalId || approval.workItemId !== workItem.id ||
      ordered.length !== expectedReviewSequence || ordered[0]?.event.tag !== "OPENED" ||
      ordered.some(value => candidateReviewEventIsTerminal(value.event.tag))) {
    throw new TypeError("current Acceptance identity or review sequence changed");
  }
  if (runs.some(value => value.status === "RUNNING" || value.status === "WAITING_FOR_INPUT")) {
    throw new TypeError("current Acceptance has an active Run");
  }
  return { approval, history: ordered };
};

// The held QA owner is the same WorkItem/Approval/round with the exact unresolved
// VERIFICATION_HELD. Only its exact VERIFICATION_RESUMED may consume it; stale
// authority or a different hold refuses without a lifecycle effect.
export const admitHeldAcceptanceIdentity = (
  workItem: WorkItem, approval: Approval | null, expectedApprovalId: Approval["id"],
  expectedReviewSequence: number, history: readonly CandidateReviewEvent[], runs: readonly Run[],
) => {
  const ordered = orderedCandidateReviewEvents(expectedApprovalId, history);
  if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "BLOCKED" ||
      approval === null || approval.id !== expectedApprovalId || approval.workItemId !== workItem.id ||
      ordered.length !== expectedReviewSequence || ordered[0]?.event.tag !== "OPENED" ||
      ordered.some(value => candidateReviewEventIsTerminal(value.event.tag))) {
    throw new TypeError("held Acceptance identity or review sequence changed");
  }
  const hold = ordered.findLast(value => value.event.tag === "VERIFICATION_HELD");
  const resumed = ordered.findLast(value => value.event.tag === "VERIFICATION_RESUMED");
  if (hold === undefined || hold.event.tag !== "VERIFICATION_HELD" ||
      (resumed !== undefined && resumed.sequence > hold.sequence))
    throw new TypeError("no unresolved QA verification hold");
  if (runs.some(value => value.status === "RUNNING" || value.status === "WAITING_FOR_INPUT")) {
    throw new TypeError("held Acceptance has an active Run");
  }
  return { approval, history: ordered, hold };
};

// Pure selectors let the daemon compose the same fold result for queueing and
// hold/resume admission without a second status flag or projection.
export const currentQaReviewRequest = (
  approvalId: Approval["id"], history: readonly CandidateReviewEvent[],
  rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>,
  tasks: readonly ExecutionTask[], runs: readonly Run[], runEvents: readonly RunEvent[],
): CandidateReviewEvent | null => {
  const ordered = orderedCandidateReviewEvents(approvalId, history);
  const review = foldCandidateReview(ordered, rounds, tasks, runs, runEvents);
  return review.request;
};

export const currentVerificationHold = (
  approvalId: Approval["id"], history: readonly CandidateReviewEvent[],
  rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>,
  tasks: readonly ExecutionTask[], runs: readonly Run[], runEvents: readonly RunEvent[],
): CandidateReviewEvent | null => {
  const ordered = orderedCandidateReviewEvents(approvalId, history);
  const review = foldCandidateReview(ordered, rounds, tasks, runs, runEvents);
  return review.hold;
};

// The immutable provider input is selected by SUBMIT identity and sequence,
// never by the newest report/retest or a mutable task projection.
export const candidateSubmissionEvents = (
  approvalId: Approval["id"], history: readonly CandidateReviewEvent[], submissionId: CandidateReviewEventId,
): readonly CandidateReviewEvent[] => {
  const ordered = orderedCandidateReviewEvents(approvalId, history);
  const submission = requireUnique(ordered.filter(value => value.id === submissionId && value.event.tag === "SUBMIT"),
    "QA submission missing or ambiguous");
  if (submission.event.tag !== "SUBMIT") throw new TypeError("invalid QA submission");
  const prior = ordered.filter(value => value.sequence < submission.sequence);
  const taskIds = new Set<ExecutionTaskId>();
  const input = [submission];
  for (const findingId of submission.event.findingIds) {
    const report = requireUnique(prior.filter(value => value.id === findingId && value.event.tag === "REPORT"),
      "submission report missing");
    if (report.event.tag !== "REPORT") throw new TypeError("invalid QA report");
    taskIds.add(report.event.taskId);
    input.push(report);
    const retest = prior.findLast(value => value.sequence > report.sequence &&
      value.event.tag === "RETEST_FAILED" && value.event.findingId === findingId);
    if (retest !== undefined) input.push(retest);
  }
  if (taskIds.size !== 1) throw new TypeError("submission must own one task");
  return input;
};

export const linkedSubmission = (
  run: Run, runs: readonly Run[], events: readonly RunEvent[], history: readonly CandidateReviewEvent[],
): CandidateReviewEventId | null => {
  const visited = new Set<Run["id"]>();
  let cursor = run;
  for (;;) {
    if (visited.has(cursor.id)) throw new TypeError("cyclic QA Run lineage");
    visited.add(cursor.id);
    const direct = history.filter(value => value.event.tag === "REVIEW_STARTED" && value.event.runId === cursor.id);
    if (direct.length > 0) {
      const entry = requireUnique(direct, "duplicate QA Run admission");
      if (entry.event.tag !== "REVIEW_STARTED") throw new TypeError("invalid QA Run admission");
      return entry.event.submissionId;
    }
    if (cursor.triggerEventId === null) return null;
    const trigger = requireUnique(events.filter(value => value.id === cursor.triggerEventId), "QA lineage trigger missing");
    const previous = requireUnique(runs.filter(value => value.id === trigger.runId), "QA lineage Run missing");
    if (previous.executionTaskId !== run.executionTaskId || previous.workItemId !== run.workItemId ||
        previous.baselineCommit !== run.baselineCommit || previous.attempt >= cursor.attempt) {
      throw new TypeError("QA lineage must follow earlier exact task Run");
    }
    cursor = previous;
  }
};

const originalExecutionMembers = (
  approval: Approval, signedTasks: readonly ExecutionTask[], runs: readonly Run[], events: readonly RunEvent[],
  history: readonly CandidateReviewEvent[],
): CandidateMembers => {
  if(signedTasks.length===0||signedTasks.some(task=>task.approvalId!==approval.id)||new Set(signedTasks.map(task=>task.id)).size!==signedTasks.length) throw new TypeError("exact signed candidate tasks required");
  const originals = signedTasks.map(task => {
    const taskRuns = executionTaskRuns(task.id, runs);
    const original = requireUnique(events.filter(event => {
      if (event.event.tag !== "TASK_ALREADY_SATISFIED" && event.event.tag !== "CANDIDATE_RECORDED") return false;
      const run = taskRuns.find(value => value.id === event.runId);
      return run !== undefined && run.status === "COMPLETED" && linkedSubmission(run, runs, events, history) === null;
    }), "original signed candidate member missing or ambiguous");
    return admittedCandidateMember(approval, signedTasks, runs, events, original.id);
  });
  return orderedCandidateMembers(originals);
};

export const initialCandidateMembers = (
  approval: Approval, signedTasks: readonly ExecutionTask[], runs: readonly Run[], events: readonly RunEvent[],
  history: readonly CandidateReviewEvent[],
): CandidateMembers => {
  const originals = originalExecutionMembers(approval, signedTasks, runs, events, history);
  if (originals.every(([, eventId]) => events.find(event => event.id === eventId)?.event.tag === "TASK_ALREADY_SATISFIED")) {
    throw new TypeError("all-no-op execution cannot open Acceptance");
  }
  return originals;
};

// The caller hashes the canonical JSON with the existing shell adapter,
// then supplies those exact round hashes to the separate pure comparison.
export const reconstructCandidateRounds = (
  approval: Approval, tasks: readonly ExecutionTask[], runs: readonly Run[], events: readonly RunEvent[],
  history: readonly CandidateReviewEvent[],
): ReadonlyMap<CandidateReviewEventId, CandidateMembers> => {
  const ordered = orderedCandidateReviewEvents(approval.id, history);
  const signedTasks = tasks.filter(task => task.approvalId === approval.id);
  if (signedTasks.length === 0 || new Set(signedTasks.map(task => task.id)).size !== signedTasks.length) {
    throw new TypeError("exact signed candidate tasks required");
  }
  const opened = ordered[0];
  if (opened?.event.tag !== "OPENED" || ordered.filter(value => value.event.tag === "OPENED").length !== 1) {
    throw new TypeError("candidate review requires exactly one initial OPENED event");
  }
  let members = initialCandidateMembers(approval, signedTasks, runs, events, ordered);
  const rounds = new Map<CandidateReviewEventId, CandidateMembers>([[opened.id, members]]);
  for (const entry of ordered) {
    if (entry.event.tag !== "REVIEW_COMPLETED") continue;
    const completion = entry.event;
    const submission = requireUnique(ordered.filter(value => value.id === completion.submissionId &&
      value.sequence < entry.sequence &&
      (value.event.tag === "SUBMIT" || value.event.tag === "QA_REVIEW_REQUESTED")),
    "QA completion lacks prior exact submission or coordinator request");
    if (submission.event.tag !== "SUBMIT" && submission.event.tag !== "QA_REVIEW_REQUESTED")
      throw new TypeError("invalid QA submission");
    const taskIds = submission.event.tag === "SUBMIT"
      ? new Set(candidateSubmissionEvents(approval.id, ordered, submission.id).flatMap(value =>
        value.event.tag === "REPORT" ? [value.event.taskId] : []))
      : new Set([submission.event.taskId]);
    const replacement = admittedCandidateMember(approval, signedTasks, runs, events, completion.candidateEventId);
    const replacementEvent = requireUnique(events.filter(event => event.id === replacement[1]), "replacement candidate missing");
    const replacementRun = requireUnique(runs.filter(run => run.id === replacementEvent.runId), "replacement Run missing");
    if (!taskIds.has(replacement[0]) || replacementEvent.event.tag !== "CANDIDATE_RECORDED" ||
        linkedSubmission(replacementRun, runs, events, ordered.filter(value => value.sequence < entry.sequence)) !== submission.id ||
        !members.some(member => member[0] === replacement[0] && member[1] !== replacement[1])) {
      throw new TypeError("replacement is not the exact successful submitted-task candidate");
    }
    members = orderedCandidateMembers(members.map(member => member[0] === replacement[0] ? replacement : member));
    rounds.set(entry.id, members);
  }
  return rounds;
};

export const verifyCandidateRoundHashes = (
  history: readonly CandidateReviewEvent[], verified: ReadonlyMap<CandidateReviewEventId, Sha256>,
): void => {
  const rounds = history.filter(value => value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED");
  if (rounds.length !== verified.size) throw new TypeError("exact candidate round proof required");
  for (const entry of rounds) {
    if (entry.event.tag !== "OPENED" && entry.event.tag !== "REVIEW_COMPLETED") continue;
    if (verified.get(entry.id) !== entry.event.candidateHash) throw new TypeError("candidate round hash mismatch");
  }
};

export type AcceptanceDecision =
  | Readonly<{ tag: "NONE" }>
  | Readonly<{ tag: "RECONCILE_AUTHORITY"; owner: UpstreamReturnStage }>
  | Readonly<{ tag: "RECONCILE_SOURCE" }>
  | Readonly<{ tag: "REANALYSE_PROOF_UNAVAILABLE" }>
  | Readonly<{ tag: "PROCESSING" }>
  | Readonly<{ tag: "QUEUED"; submissionId: CandidateReviewEventId }>
  | Readonly<{ tag: "HELD"; roundEventId: CandidateReviewEventId; holdEventId: CandidateReviewEventId }>
  | Readonly<{ tag: "REANALYSE_NO_OP" | "SUBMIT_FINDINGS" | "RETEST"; findingIds: readonly CandidateReviewEventId[] }>
  | Readonly<{ tag: "ACCEPT" }>;

type FindingDisposition = "OPEN" | "RETEST_REQUIRED" | "RETEST_FAILED" | "DISPOSED";

export const candidateEvidenceLineage = (
  member: RunEvent, runs: readonly Run[], runEvents: readonly RunEvent[],
): ReadonlySet<Run["id"]> => {
    const seen = new Set<Run["id"]>();
    let cursor = requireUnique(runs.filter(run => run.id === member.runId), "member Run missing");
    const taskId = cursor.executionTaskId;
    const workItemId = cursor.workItemId;
    for (;;) {
      if (seen.has(cursor.id)) throw new TypeError("cyclic candidate evidence lineage");
      seen.add(cursor.id);
      if (cursor.triggerEventId === null) return seen;
      const triggerId = cursor.triggerEventId;
      const trigger = requireUnique(runEvents.filter(event => event.id === triggerId), "candidate lineage trigger missing");
      const prior = requireUnique(runs.filter(run => run.id === trigger.runId), "candidate lineage Run missing");
      if (prior.executionTaskId !== taskId || prior.workItemId !== workItemId || prior.baselineCommit !== cursor.baselineCommit ||
          prior.attempt >= cursor.attempt) throw new TypeError("foreign candidate evidence lineage");
      cursor = prior;
    }
};

// P6 §38.2: the single terminal append classification shared by the pure review
// fold and the SQLite writer. A terminal ACCEPT/VERIFIED/REANALYSIS_REQUESTED
// closes that Approval stream; VERIFICATION_HELD is deliberately not terminal
// because its exact VERIFICATION_RESUMED must still be admitted.
export const candidateReviewEventIsTerminal = (
  tag: CandidateReviewEvent["event"]["tag"],
): boolean =>
  tag === "ACCEPT" || tag === "VERIFIED" || tag === "REANALYSIS_REQUESTED";

const reviewRoundBefore = (
  history: readonly CandidateReviewEvent[], sequence: number,
): CandidateReviewEventId | null =>
  history.filter(value => value.sequence < sequence &&
    (value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED")).at(-1)?.id ?? null;

const foldCandidateReview = (
  history: readonly CandidateReviewEvent[], rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>,
  tasks: readonly ExecutionTask[], runs: readonly Run[], runEvents: readonly RunEvent[],
) => {
  const findings = new Map<CandidateReviewEventId, FindingDisposition>();
  const reports = new Map<CandidateReviewEventId, Extract<CandidateReviewEvent["event"], { tag: "REPORT" }>>();
  let currentHash: Sha256 | null = null;
  let members: CandidateMembers | null = null;
  let submission: CandidateReviewEvent | null = null;
  let request: CandidateReviewEvent | null = null;
  let hold: CandidateReviewEvent | null = null;
  let terminal = false;
  const submitted = new Set<CandidateReviewEventId>();
  const startedRuns = new Set<Run["id"]>();
  const latestIndependentSupport = new Map<CandidateReviewEventId, boolean>();
  const withdrawalIsAdmitted = (id: CandidateReviewEventId): boolean => {
    const state = findings.get(id);
    return (state === "OPEN" || state === "RETEST_REQUIRED" || state === "RETEST_FAILED") &&
      (!submitted.has(id) || latestIndependentSupport.get(id) === true);
  };
  const currentMember = (taskId: ExecutionTaskId): RunEvent => {
    const member = members?.find(value => value[0] === taskId);
    if (member === undefined) throw new TypeError("exact current member missing");
    return requireUnique(runEvents.filter(event => event.id === member[1]), "current member proof missing");
  };
  const requireEvidence = (taskId: ExecutionTaskId, ids: readonly RunEventId[]): void => {
    const allowed = candidateEvidenceLineage(currentMember(taskId), runs, runEvents);
    for (const id of ids) {
      const evidence = requireUnique(runEvents.filter(event => event.id === id), "reported evidence event missing");
      if (!allowed.has(evidence.runId)) throw new TypeError("reported evidence outside exact candidate lineage");
    }
  };
  // One queued correction at a time: a retained SUBMIT owns its REPORT findings,
  // a coordinator QA_REVIEW_REQUESTED owns its own request identity as the
  // sole assessment identity. No REPORT or SUBMIT is synthesized for it.
  const queued = (): Readonly<{
    id: CandidateReviewEventId;
    taskId: ExecutionTaskId | undefined;
    findingIds: readonly CandidateReviewEventId[];
  }> | null => {
    if (submission?.event.tag === "SUBMIT") {
      const first = reports.get(submission.event.findingIds[0]!);
      return {
        id: submission.id,
        taskId: first?.taskId,
        findingIds: submission.event.findingIds,
      };
    }
    if (request?.event.tag === "QA_REVIEW_REQUESTED") {
      return { id: request.id, taskId: request.event.taskId, findingIds: [request.id] };
    }
    return null;
  };
  const currentReviewerRuns = (): ReadonlySet<Run["id"]> => {
    const allowed = new Set<Run["id"]>();
    for (const [, id] of members ?? []) {
      const member = runEvents.find(event => event.id === id);
      if (member === undefined) continue;
      for (const runId of candidateEvidenceLineage(member, runs, runEvents)) allowed.add(runId);
    }
    return allowed;
  };
  for (const entry of history) {
    const event = entry.event;
    if (terminal) throw new TypeError("review history cannot follow a terminal decision");
    if (event.tag === "OPENED") {
      if (members !== null) throw new TypeError("duplicate review opening");
      members = rounds.get(entry.id) ?? null;
      currentHash = event.candidateHash;
      if (members === null) throw new TypeError("missing initial candidate membership");
      continue;
    }
    if (members === null || currentHash === null) throw new TypeError("review event before initial membership");
    if ("candidateHash" in event && event.tag !== "REVIEW_COMPLETED" &&
        !(event.tag === "REANALYSIS_REQUESTED" && event.reason === "CANDIDATE_PROOF_UNAVAILABLE") &&
        event.candidateHash !== currentHash) throw new TypeError("review event has stale candidate identity");
    const pending = queued();
    if (pending !== null && event.tag !== "REVIEW_STARTED" && event.tag !== "REVIEW_COMPLETED" &&
        !(event.tag === "REANALYSIS_REQUESTED" && event.reason === "CANDIDATE_PROOF_UNAVAILABLE")) {
      throw new TypeError("queued correction excludes ordinary QA decisions");
    }
    switch (event.tag) {
      case "REPORT": {
        const task = requireUnique(tasks.filter(value => value.id === event.taskId && value.approvalId === entry.approvalId), "foreign report task");
        if (!members.some(([taskId, eventId]) => taskId === event.taskId && eventId === event.candidateEventId) ||
            !event.acceptanceRefs.every(ref => task.acceptanceRefs.includes(ref))) throw new TypeError("report lacks current signed member or criteria");
        requireEvidence(event.taskId, event.evidence);
        reports.set(entry.id, event); findings.set(entry.id, "OPEN"); break;
      }
      case "SUBMIT": {
        const selected = event.findingIds.map(id => {
          const report = reports.get(id);
          if (report === undefined || (findings.get(id) !== "OPEN" && findings.get(id) !== "RETEST_FAILED")) throw new TypeError("finding is not submittable");
          return report.taskId;
        });
        if (new Set(selected).size !== 1 || selected[0] === undefined ||
            currentMember(selected[0]).event.tag !== "CANDIDATE_RECORDED") throw new TypeError("submission requires one candidate-producing task");
        for (const id of event.findingIds) { submitted.add(id); latestIndependentSupport.delete(id); }
        startedRuns.clear();
        submission = entry; break;
      }
      case "REVIEW_STARTED": {
        if (pending === null || event.submissionId !== pending.id || pending.taskId === undefined ||
            startedRuns.has(event.runId)) throw new TypeError("QA Run starts without exact queued submission");
        const run = requireUnique(runs.filter(value => value.id === event.runId), "QA admitted Run missing");
        const member = currentMember(pending.taskId);
        const priorRun = requireUnique(runs.filter(value => value.id === member.runId), "QA member Run missing");
        if (run.role !== "REVIEWER" || run.executionTaskId !== pending.taskId || run.triggerEventId !== member.id ||
            run.workItemId !== priorRun.workItemId || run.baselineCommit !== priorRun.baselineCommit || run.attempt <= priorRun.attempt) {
          throw new TypeError("QA admission must replay exact current member");
        }
        startedRuns.add(run.id); break;
      }
      case "REVIEW_COMPLETED": {
        const replacement = rounds.get(entry.id);
        if (pending === null || event.submissionId !== pending.id || replacement === undefined || startedRuns.size === 0) throw new TypeError("completion without exact submission and membership");
        const changed = replacement.filter(member => !members!.some(prior => prior[0] === member[0] && prior[1] === member[1]));
        if (changed.length !== 1 || changed[0]![1] !== event.candidateEventId) throw new TypeError("completion must replace exactly one task member");
        const completed = requireUnique(runEvents.filter(value => value.id === event.candidateEventId), "completed QA candidate missing");
        const completedRun = requireUnique(runs.filter(value => value.id === completed.runId), "completed QA Run missing");
        if (linkedSubmission(completedRun, runs, runEvents, history.filter(value => value.sequence < entry.sequence)) !== event.submissionId) throw new TypeError("completed QA candidate outside exact submission lineage");
        const review = requireUnique(runEvents.filter(value => value.runId === completed.runId && value.event.tag === "REVIEW_PASSED"), "successful QA review assessment missing");
        const reviewPayload = review.event;
        if (reviewPayload.tag !== "REVIEW_PASSED" || reviewPayload.qaAssessments === undefined ||
            reviewPayload.qaAssessments.length !== pending.findingIds.length ||
            !pending.findingIds.every(id => reviewPayload.qaAssessments?.some(value => value.findingId === id)) ||
            reviewPayload.qaAssessments.some(value => value.verdict !== "SATISFIED" && value.verdict !== "NOT_REPRODUCED")) throw new TypeError("successful QA review requires exact submitted finding assessments");
        const assessments = reviewPayload.qaAssessments;
        // A coordinator request is an independently evidenced issue: its single
        // assessment must carry evidence; retained SUBMIT assessments keep the
        // original historical rule.
        if (request?.event.tag === "QA_REVIEW_REQUESTED" &&
            assessments.some(value => value.evidence.length === 0))
          throw new TypeError("coordinator QA request lacks independent assessment evidence");
        for (const assessment of assessments) latestIndependentSupport.set(assessment.findingId, assessment.evidence.length > 0);
        for (const [id, report] of reports) {
          if (report.taskId === changed[0]![0] && (pending.findingIds.includes(id) || findings.get(id) === "DISPOSED")) findings.set(id, "RETEST_REQUIRED");
        }
        members = replacement; currentHash = event.candidateHash;
        submission = null; request = null; break;
      }
      case "RETEST_FAILED": {
        const report = reports.get(event.findingId);
        if (report === undefined || findings.get(event.findingId) !== "RETEST_REQUIRED") throw new TypeError("failed retest requires reviewed current member");
        requireEvidence(report.taskId, event.evidence);
        latestIndependentSupport.delete(event.findingId);
        findings.set(event.findingId, "RETEST_FAILED"); break;
      }
      case "DISPOSITION": {
        const state = findings.get(event.findingId);
        if (event.outcome === "RESOLVED" ? state !== "RETEST_REQUIRED" : state !== "OPEN" && state !== "RETEST_REQUIRED" && state !== "RETEST_FAILED") {
          throw new TypeError("finding disposition is not admitted");
        }
        if (event.outcome === "WITHDRAWN" && !withdrawalIsAdmitted(event.findingId)) {
          throw new TypeError("post-submission withdrawal requires independent supporting evidence");
        }
        findings.set(event.findingId, "DISPOSED"); break;
      }
      case "QA_REVIEW_REQUESTED": {
        if (request !== null || submission !== null || hold !== null)
          throw new TypeError("only one current QA correction request is admitted");
        if (entry.actor !== null || reviewRoundBefore(history, entry.sequence) !== event.roundEventId ||
            event.candidateHash !== currentHash)
          throw new TypeError("QA request does not bind the exact current round and hash");
        const member = members.find(value => value[0] === event.taskId);
        if (member === undefined || member[1] !== event.candidateEventId)
          throw new TypeError("QA request lacks the exact current member");
        const task = requireUnique(tasks.filter(value => value.id === event.taskId && value.approvalId === entry.approvalId),
          "QA request task is not a signed Approval member");
        if (event.acceptanceRefs.length === 0 || new Set(event.acceptanceRefs).size !== event.acceptanceRefs.length ||
            !event.acceptanceRefs.every(ref => task.acceptanceRefs.includes(ref)) ||
            event.evidence.length === 0 || new Set(event.evidence).size !== event.evidence.length ||
            event.rationale.trim().length === 0)
          throw new TypeError("QA request needs exact signed criteria and independent evidence");
        requireEvidence(event.taskId, event.evidence);
        request = entry; break;
      }
      case "VERIFICATION_HELD": {
        if (entry.actor !== null || hold !== null || request !== null || submission !== null)
          throw new TypeError("QA hold requires no current hold or active correction");
        if (reviewRoundBefore(history, entry.sequence) !== event.roundEventId ||
            event.candidateHash !== currentHash || event.detail.trim().length === 0)
          throw new TypeError("QA hold does not bind the exact current round, hash and cause detail");
        hold = entry; break;
      }
      case "VERIFICATION_RESUMED": {
        const heldEntry = hold;
        const held = heldEntry?.event;
        if (entry.actor !== null || heldEntry === null || held === undefined ||
            held.tag !== "VERIFICATION_HELD" || event.holdEventId !== heldEntry.id ||
            request !== null || submission !== null)
          throw new TypeError("QA resume does not consume the exact unresolved hold");
        if (reviewRoundBefore(history, entry.sequence) !== event.roundEventId ||
            event.candidateHash !== currentHash || held.roundEventId !== event.roundEventId ||
            held.candidateHash !== event.candidateHash)
          throw new TypeError("QA resume does not bind the exact held round and hash");
        hold = null; break;
      }
      case "VERIFIED": {
        if (entry.actor !== null || hold !== null || request !== null || submission !== null)
          throw new TypeError("verification requires no hold, queued correction or unresolved submission");
        if (reviewRoundBefore(history, entry.sequence) !== event.roundEventId ||
            event.candidateHash !== currentHash ||
            canonicalJson(event.candidateMembers) !== canonicalJson(members))
          throw new TypeError("verification lacks the exact current round, hash and full membership");
        if ([...findings.values()].some(value => value !== "DISPOSED"))
          throw new TypeError("verification requires every retained finding independently resolved");
        const reportIds = [...reports.keys()];
        const bindings = event.resolvedLegacyFindings;
        if (bindings.length !== reportIds.length ||
            new Set(bindings.map(value => value.findingId)).size !== bindings.length ||
            !reportIds.every(id => bindings.some(value => value.findingId === id)))
          throw new TypeError("verification requires one exact assessment per retained finding");
        const allowed = currentReviewerRuns();
        for (const binding of bindings) {
          const assessment = requireUnique(runEvents.filter(value => value.id === binding.assessmentEventId),
            "retained finding assessment missing");
          const assessmentEvent = assessment.event;
          if (assessmentEvent.tag !== "REVIEW_PASSED" && assessmentEvent.tag !== "REVIEW_FAILED")
            throw new TypeError("retained finding assessment is not an admitted reviewer result");
          if (!allowed.has(assessment.runId))
            throw new TypeError("retained finding assessment outside exact current reviewer lineage");
          const match = assessmentEvent.qaAssessments?.find(value => value.findingId === binding.findingId);
          if (match === undefined || match.evidence.length === 0)
            throw new TypeError("retained finding lacks an admitted current assessment with evidence");
          if (findings.get(binding.findingId) !== "DISPOSED" &&
              match.verdict !== "SATISFIED" && match.verdict !== "NOT_REPRODUCED")
            throw new TypeError("unresolved retained finding prevents verification");
        }
        break;
      }
      case "REANALYSIS_REQUESTED":
        if (event.reason === "NO_OP_CHALLENGE") {
          const unresolvedNoOps = [...reports].filter(([id, report]) => findings.get(id) !== "DISPOSED" &&
            currentMember(report.taskId).event.tag === "TASK_ALREADY_SATISFIED").map(([id]) => id);
          if (unresolvedNoOps.length !== event.findingIds.length || !unresolvedNoOps.every(id => event.findingIds.includes(id))) throw new TypeError("no-op return requires exact unresolved no-op finding set");
        }
        break;
      case "ACCEPT":
        if (entry.actor === null || [...findings.values()].some(value => value !== "DISPOSED") ||
            canonicalJson(event.candidateMembers) !== canonicalJson(members)) {
          throw new TypeError("historical acceptance requires human actor, exact members and all findings disposed");
        }
        break;
    }
    if (candidateReviewEventIsTerminal(event.tag)) terminal = true;
  }
  return { findings, members, submission, request, hold, terminal, withdrawalIsAdmitted };
};

// Terminal proof uses the same member admission and review fold as Acceptance,
// but admits the all-no-op outcome without inventing an Acceptance round.
export const terminalExecutionMembers = (
  approval: Approval, tasks: readonly ExecutionTask[], runs: readonly Run[], events: readonly RunEvent[],
  history: readonly CandidateReviewEvent[],
): CandidateMembers => {
  const signedTasks = tasks.filter(task => task.approvalId === approval.id);
  if (signedTasks.length === 0 || signedTasks.some(task =>
      task.state !== "CANDIDATE_DONE" && task.state !== "ALREADY_SATISFIED")) {
    throw new TypeError("terminal execution requires successful signed tasks");
  }
  const allNoOp = signedTasks.every(task => task.state === "ALREADY_SATISFIED");
  let members: CandidateMembers;
  if (history.length === 0) {
    members = originalExecutionMembers(approval, signedTasks, runs, events, history);
  } else {
    if (allNoOp) throw new TypeError("all-no-op execution cannot have Acceptance history");
    const rounds = reconstructCandidateRounds(approval, signedTasks, runs, events, history);
    const review = foldCandidateReview(history, rounds, signedTasks, runs, events);
    const final = history.at(-1);
    if (final === undefined || !review.terminal || review.submission !== null ||
        review.request !== null || review.hold !== null)
      throw new TypeError("final candidate verification missing");
    if (final.event.tag === "ACCEPT") {
      // Retained historical human event: original attribution is immutable.
      if (final.actor === null) throw new TypeError("historical acceptance requires a human actor");
    } else if (final.event.tag === "VERIFIED") {
      if (final.actor !== null) throw new TypeError("verification is coordinator-only");
      const lastRound = history.filter(value => value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED").at(-1);
      if (lastRound === undefined ||
          (lastRound.event.tag !== "OPENED" && lastRound.event.tag !== "REVIEW_COMPLETED") ||
          lastRound.id !== final.event.roundEventId ||
          lastRound.event.candidateHash !== final.event.candidateHash ||
          canonicalJson(final.event.candidateMembers) !== canonicalJson(rounds.get(lastRound.id)))
        throw new TypeError("verification does not bind the exact final round and membership");
    } else {
      throw new TypeError("final candidate verification missing");
    }
    members = final.event.candidateMembers;
  }
  for (const [taskId, id] of members) {
    const task = requireUnique(signedTasks.filter(value => value.id === taskId), "terminal signed task missing");
    const member = requireUnique(events.filter(value => value.id === id), "terminal member missing");
    if ((task.state === "ALREADY_SATISFIED" && member.event.tag !== "TASK_ALREADY_SATISFIED") ||
        (task.state === "CANDIDATE_DONE" && member.event.tag !== "CANDIDATE_RECORDED")) {
      throw new TypeError("terminal member contradicts persisted task state");
    }
  }
  return members;
};

export const candidateFindingDispositions = (
  history: readonly CandidateReviewEvent[], rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>,
  tasks: readonly ExecutionTask[], runs: readonly Run[], runEvents: readonly RunEvent[],
): ReadonlyMap<CandidateReviewEventId, FindingDisposition> =>
  foldCandidateReview(history, rounds, tasks, runs, runEvents).findings;

// Read-only finding meaning from the same admitted review fold. The pending
// submission owns only its exact selected reports; disposed outcomes retain
// their explicit human meaning until the fold reopens them for retest.
export const candidateFindingReviewStates = (
  history: readonly CandidateReviewEvent[], rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>,
  tasks: readonly ExecutionTask[], runs: readonly Run[], runEvents: readonly RunEvent[],
): ReadonlyMap<CandidateReviewEventId, Exclude<FindingDisposition, "DISPOSED"> | "RESOLVED" | "WITHDRAWN" | "QUEUED" | "CORRECTION_IN_PROGRESS"> => {
  const review = foldCandidateReview(history, rounds, tasks, runs, runEvents);
  const submission = review.submission;
  const pending = submission?.event.tag === "SUBMIT" ? submission.event.findingIds : [];
  const started = submission !== null && history.some(entry => entry.event.tag === "REVIEW_STARTED" && entry.event.submissionId === submission.id);
  return new Map([...review.findings].map(([id, state]) => {
    if (pending.includes(id)) return [id, started ? "CORRECTION_IN_PROGRESS" : "QUEUED"] as const;
    if (state !== "DISPOSED") return [id, state] as const;
    const disposition = history.findLast(entry => entry.event.tag === "DISPOSITION" && entry.event.findingId === id);
    if (disposition?.event.tag !== "DISPOSITION") throw new TypeError("disposed finding lacks exact human disposition");
    return [id, disposition.event.outcome] as const;
  }));
};

// Pure local input to decisions, not a persisted or transported state projection.
type AcceptanceDecisionInput = Readonly<{
  current: boolean;
  coherent: boolean;
  mutationConflict: boolean;
  approval: Approval | null;
  history: readonly CandidateReviewEvent[];
  currentProof: readonly CandidateReviewEvent[] | null;
  diagnostic: OrderHttpError | null;
  rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>;
  tasks: readonly ExecutionTask[];
  runs: readonly Run[];
  runEvents: readonly RunEvent[];
}>;

// Exact canonical observation identity is also used for read-only inspection.
// A cached matching observation never grants a mutation during convergence.
export const candidateReviewProofMatchesHistory = (
  history: readonly CandidateReviewEvent[],
  currentProof: readonly CandidateReviewEvent[] | null,
): boolean => currentProof !== null && history.length > 0 && canonicalJson(currentProof) === canonicalJson(history);

const currentAcceptanceReview = (input: AcceptanceDecisionInput) => {
  if (!input.current || !input.coherent || input.mutationConflict || input.approval === null || input.diagnostic !== null) return null;
  const history = orderedCandidateReviewEvents(input.approval.id, input.history);
  if (!candidateReviewProofMatchesHistory(history, input.currentProof)) return null;
  const review = foldCandidateReview(history, input.rounds, input.tasks, input.runs, input.runEvents);
  return review.terminal ? null : { history, ...review };
};

// Per-action admission is independent of the primary decision; a historical
// selection cannot exercise current authority even if the primary action exists.
export const candidateMemberActionIsAdmitted = (
  input: AcceptanceDecisionInput, selectedCurrent: boolean,
  action: "REPORT" | "PREPARE_TEST_COPY", taskId: ExecutionTaskId, candidateEventId: RunEventId,
): boolean => {
  if (!selectedCurrent) return false;
  const review = currentAcceptanceReview(input);
  if (review === null || review.submission !== null ||
      !review.members?.some(([task, event]) => task === taskId && event === candidateEventId)) return false;
  const member = requireUnique(input.runEvents.filter(value => value.id === candidateEventId), "exact current member proof missing");
  return action === "REPORT"
    ? member.event.tag === "CANDIDATE_RECORDED" || member.event.tag === "TASK_ALREADY_SATISFIED"
    : member.event.tag === "CANDIDATE_RECORDED";
};

export const candidateFindingActionIsAdmitted = (
  input: AcceptanceDecisionInput, selectedCurrent: boolean,
  action: "WITHDRAW" | "RETEST", findingId: CandidateReviewEventId,
): boolean => {
  if (!selectedCurrent) return false;
  const review = currentAcceptanceReview(input);
  if (review === null || review.submission !== null) return false;
  return action === "WITHDRAW" ? review.withdrawalIsAdmitted(findingId) : review.findings.get(findingId) === "RETEST_REQUIRED";
};

export const candidateSubmitIsAdmitted = (
  input: AcceptanceDecisionInput, selectedCurrent: boolean, findingIds: readonly CandidateReviewEventId[],
): boolean => {
  if (!selectedCurrent || findingIds.length === 0 || new Set(findingIds).size !== findingIds.length) return false;
  const review = currentAcceptanceReview(input);
  if (review === null || review.submission !== null) return false;
  const reportTasks = new Set<ExecutionTaskId>();
  for (const id of findingIds) {
    const state = review.findings.get(id);
    if (state !== "OPEN" && state !== "RETEST_FAILED") return false;
    const report = review.history.find(value => value.id === id);
    if (report?.event.tag !== "REPORT") return false;
    const taskId = report.event.taskId;
    const member = review.members?.find(([task]) => task === taskId);
    if (member === undefined || !input.runEvents.some(value => value.id === member[1] && value.event.tag === "CANDIDATE_RECORDED")) return false;
    reportTasks.add(taskId);
  }
  // The no-op challenge is the higher primary decision, so the ordinary
  // submission action cannot bypass the exact required PLAN return.
  const decision = deriveAcceptanceDecision(input);
  return decision.tag === "SUBMIT_FINDINGS" && reportTasks.size === 1 && findingIds.every(id => decision.findingIds.includes(id));
};

// The observation is supplied by the existing typed HTTP/authority boundary.
// History alone never grants a current operator action.
export const deriveAcceptanceDecision = (input: AcceptanceDecisionInput): AcceptanceDecision => {
  if (!input.current || !input.coherent || input.mutationConflict || input.approval === null) return { tag: "NONE" };
  const error = input.diagnostic;
  if (error !== null) {
    if (error.code === "SOURCE_AUTHORITY_STALE" || (error.code === "WORK_ITEM_SOURCE_CONFLICT" && error.sourceDiagnostic !== null)) return { tag: "RECONCILE_SOURCE" };
    if (error.code === "STALE_AUTHORITY" && error.staleAuthorityOwner !== null) return { tag: "RECONCILE_AUTHORITY", owner: error.staleAuthorityOwner };
    if (error.code === "CANDIDATE_PROOF_UNAVAILABLE") return { tag: "REANALYSE_PROOF_UNAVAILABLE" };
    return { tag: "NONE" };
  }
  const review = currentAcceptanceReview(input);
  if (review === null) return { tag: "NONE" };
  const { history, findings } = review;
  if (review.request !== null) return { tag: "PROCESSING" };
  if (review.hold !== null) {
    const held = review.hold.event;
    if (held.tag === "VERIFICATION_HELD")
      return { tag: "HELD", roundEventId: held.roundEventId, holdEventId: review.hold.id };
    return { tag: "NONE" };
  }
  if (review.submission !== null) return { tag: "QUEUED", submissionId: review.submission.id };
  const unresolved = history.flatMap(entry => entry.event.tag === "REPORT" && findings.get(entry.id) !== "DISPOSED" ? [entry] : []);
  const noOps = unresolved.filter(entry => {
    const event = entry.event;
    if (event.tag !== "REPORT") return false;
    const memberId = review.members?.find(member => member[0] === event.taskId)?.[1];
    return input.runEvents.some(value => value.id === memberId && value.event.tag === "TASK_ALREADY_SATISFIED");
  });
  if (noOps.length > 0) return { tag: "REANALYSE_NO_OP", findingIds: noOps.map(entry => entry.id) };
  const open = unresolved.filter(entry => findings.get(entry.id) === "OPEN" || findings.get(entry.id) === "RETEST_FAILED");
  if (open.length > 0) return { tag: "SUBMIT_FINDINGS", findingIds: open.map(entry => entry.id) };
  const retest = unresolved.filter(entry => findings.get(entry.id) === "RETEST_REQUIRED");
  if (retest.length > 0) return { tag: "RETEST", findingIds: retest.map(entry => entry.id) };
  return { tag: "ACCEPT" };
};
