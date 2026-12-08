import { artifactProposalMatchesAdmittedTuple, type AdmittedArtifactProposalTuple, type ArtifactRef, type Run, type RunEvent, type RunId, type RunEventId, type RunEventPayload, type Sha256, type StageCompletion, type StageProviderBatchRejectionCode, type UpstreamReturnStage, type WorkItem } from "./contracts.ts";
import { canonicalJson, latestCurrentStageRun, orderedEvents } from "./canonical.ts";

export type { UpstreamReturnStage } from "./contracts.ts";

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
export type RecoveryDisposition =
  | Readonly<{ tag: "NONE" }>
  | Readonly<{ tag: "RETRY_CURRENT_STAGE" }>
  | Readonly<{ tag: "START_NEW_STAGE_ATTEMPT" }>
  | Readonly<{ tag: "CONTINUE_CURRENT_STAGE" }>
  | Readonly<{ tag: "RESUME_CURRENT_OWNER" }>
  | Readonly<{ tag: "RECONCILE_AUTHORITY" }>;

export const unresolvedInputRequests = (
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
