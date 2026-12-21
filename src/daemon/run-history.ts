import { canonicalJson, isProviderTurnTrigger, latestCurrentStageRun, orderedEvents } from "../core/canonical.ts";
import type {
  ArtifactRefId,
  Run,
  RunEvent,
  RunEventId,
  RunEventPayload,
  RunId,
  WorkItem,
  WorkItemId,
  WorkStage,
} from "../core/contracts.ts";
import {
  admittedStageCompletion,
  repairedStageContextHash,
  currentStageContinuationHold,
  stageEntryHead,
  stageEntryIsConsumed,
  stageEntryPredecessorOwner,
  unfinishedAcceptedDecisionForWorkItem,
  unresolvedInputRequests,
  type AdmittedDraftStage,
} from "../core/stage-admission";
import {
  loadApprovalsForWorkItem,
  loadArtifactsForWorkItem,
  loadCandidateReviewEvents,
  loadWorkItem,
  loadWorkItemDecisions,
} from "../shell/sqlite.ts";
import { newRunEventId } from "../shell/runtime.ts";
import { writeRunEvidence } from "./run-evidence.ts";
import { appendRunEvent, getRun, getRunEvent, listRunEvents, listRuns } from "./run.ts";
import type { CoordinatorRuntime } from "./runtime.ts";

export const stageEntryHistory = (runtime: CoordinatorRuntime, workItemId: WorkItemId) => {
  const runs = listRuns(runtime, workItemId);
  const events = runs.flatMap((run) => listRunEvents(runtime, run.id));
  const approvals = loadApprovalsForWorkItem(runtime.database, workItemId);
  const head = stageEntryHead(
    loadWorkItem(runtime.database, workItemId),
    runs,
    events,
    loadArtifactsForWorkItem(runtime.database, workItemId),
    approvals,
    approvals.flatMap((approval) => loadCandidateReviewEvents(runtime.database, approval.id)),
  );
  return { runs, events, head };
};

export const stageContinuationHold = (runtime: CoordinatorRuntime, workItem: WorkItem, resumed = false) => {
  const { runs, events } = stageEntryHistory(runtime, workItem.id);
  return currentStageContinuationHold(workItem, runs, events, resumed);
};

export const pendingStageEntry = (runtime: CoordinatorRuntime, workItem: WorkItem): RunEvent | null => {
  const { head, events } = stageEntryHistory(runtime, workItem.id);
  return workItem.status === "ACTIVE" &&
    head?.event.tag === "STAGE_ENTRY_RECORDED" &&
    head.event.to === workItem.stage &&
    !stageEntryIsConsumed(events, head.id)
    ? head
    : null;
};

/** Select an actual lifecycle predecessor, never synthesize a historical Run. */
export const stageEntryAnchor = (runtime: CoordinatorRuntime, workItem: WorkItem): Run => {
  const { runs, head, events } = stageEntryHistory(runtime, workItem.id);
  if (head !== null && !stageEntryIsConsumed(events, head.id)) return getRun(runtime, head.runId);
  const predecessor = latestCurrentStageRun(stageEntryPredecessorOwner(workItem), runs);
  if (predecessor !== null) return predecessor;
  if (head !== null) return getRun(runtime, head.runId);
  throw new TypeError("no actual stage entry anchor; atomic successor preparation required");
};

export const writeStageEntryEvidence = (runtime: CoordinatorRuntime, anchor: Run, observation: unknown) =>
  writeRunEvidence(
    runtime,
    anchor.id,
    `stage-entry/${newRunEventId()}.json`,
    new TextEncoder().encode(canonicalJson(observation)),
    "application/json",
  );

/** Transaction-owned annotation for an already admitted lifecycle transition. */
export const recordStageEntry = (
  runtime: CoordinatorRuntime,
  anchor: Run,
  from: WorkStage,
  to: Extract<RunEventPayload, { tag: "STAGE_ENTRY_RECORDED" }>["to"],
  cause: Extract<RunEventPayload, { tag: "STAGE_ENTRY_RECORDED" }>["cause"],
): RunEvent => {
  const { head } = stageEntryHistory(runtime, anchor.workItemId);
  return appendRunEvent(runtime, anchor.id, {
    tag: "STAGE_ENTRY_RECORDED",
    previousEntryEventId: head?.id ?? null,
    from,
    to,
    cause,
  });
};

export { isProviderTurnTrigger } from "../core/canonical.ts";

/**
 * Pre-dispatch admission of the exact provider-turn trigger. `isProviderTurnTrigger`
 * classifies historical triggers by tag; this proves that a trigger is the exact,
 * current, accepted admission of this Run before any transport or controlling
 * effect. A stale trigger (superseded by a later turn), a foreign trigger, or a
 * fabricated trigger with no admitted invocation is rejected here.
 *
 * All ordering/identity facts come from A's canonical `orderedEvents` and stage
 * admission; no parallel trigger or input-admission model is introduced.
 */
export const admittedProviderTurnTrigger = (runtime: CoordinatorRuntime, run: Run, trigger: RunEvent): void => {
  if (!isProviderTurnTrigger(run, trigger)) {
    throw new TypeError("provider turn trigger is not canonical for its Run");
  }
  const history = orderedEvents(run, listRunEvents(runtime, run.id));
  const admitted = history.find((event) => event.id === trigger.id);
  if (admitted === undefined) {
    throw new TypeError("provider turn trigger is not a persisted Run event");
  }
  // A later admitted trigger supersedes this one; provider evidence from an
  // older turn cannot be replayed as the current invocation.
  if (history.some((event) => event.sequence > trigger.sequence && isProviderTurnTrigger(run, event))) {
    throw new TypeError("provider turn trigger was superseded by a later turn");
  }
  const prior = history.filter((event) => event.sequence < trigger.sequence);
  if (run.role === "STAGE") {
    if (trigger.event.tag === "STAGE_STARTED") {
      const starts = history.filter((event) => event.event.tag === "STAGE_STARTED");
      if (starts.length !== 1 || starts[0]?.id !== trigger.id) {
        throw new TypeError("provider turn trigger is not the exact STAGE_STARTED");
      }
      // An accepted conformance turn binds its exact predecessor decision and
      // outcome; a stale or foreign acceptedDecisionEventId is rejected.
      if ("acceptedDecisionEventId" in trigger.event && typeof trigger.event.acceptedDecisionEventId === "string") {
        acceptedStageConformanceDecision(runtime, run);
      }
      return;
    }
    if (trigger.event.tag === "HUMAN_INPUT_RECEIVED") {
      const pending = unresolvedInputRequests(prior);
      const requestEventId = trigger.event.requestEventId;
      if (requestEventId === null ? pending.length !== 0 : pending.length !== 1 || pending[0]?.id !== requestEventId) {
        throw new TypeError("provider turn input does not answer the exact current request");
      }
      return;
    }
  }
  // REVIEWER and post-signoff triggers have no accepted stage predecessor;
  // their exact invocation/session/model identity is proved by the caller at
  // the transport boundary from this same trigger id.
};

/** The explicit linked stage lineage, ordered from first admission to current Run. */
export const stageContinuationChain = (
  runtime: CoordinatorRuntime,
  current: Run,
  throughSequence?: number,
): readonly Run[] => {
  const byId = new Map(
    listRuns(runtime, current.workItemId)
      .filter((run) => run.role === "STAGE" && run.stage === current.stage)
      .map((run) => [run.id, run] as const),
  );
  if (current.role !== "STAGE" || current.executionTaskId !== null || !byId.has(current.id)) {
    throw new TypeError("stage continuation requires the exact owning Run");
  }
  const seen = new Set<RunId>();
  const chain: Run[] = [];
  let cursor = current;
  for (;;) {
    if (seen.has(cursor.id)) throw new TypeError("cyclic stage feedback continuation");
    seen.add(cursor.id);
    chain.push(cursor);
    const starts = orderedEvents(cursor, listRunEvents(runtime, cursor.id)).filter(
      (event) =>
        event.event.tag === "STAGE_STARTED" &&
        (cursor.id !== current.id || throughSequence === undefined || event.sequence <= throughSequence) &&
        (cursor.endedAt === null || event.occurredAt <= cursor.endedAt),
    );
    const start = starts[0]?.event;
    if (
      starts.length !== 1 ||
      start?.tag !== "STAGE_STARTED" ||
      start.stage !== cursor.stage ||
      start.mode !== cursor.mode ||
      start.contextHash !== cursor.contextHash
    ) {
      throw new TypeError("stage continuation requires one exact STAGE_STARTED");
    }
    if (start.continuedFromRunId === undefined) return chain.reverse();
    const predecessor = byId.get(start.continuedFromRunId);
    if (
      predecessor === undefined ||
      predecessor.attempt >= cursor.attempt ||
      predecessor.endedAt === null ||
      predecessor.endedAt > cursor.startedAt
    ) {
      throw new TypeError("stage continuation has a foreign or unretired predecessor");
    }
    cursor = predecessor;
  }
};

/**
 * The complete applicable draft history of one STAGE Run: the exact admitted
 * linked attempts and all of their events. This is the single fact set every
 * current-draft consumer folds. A WorkItem-wide Run scan is not a substitute:
 * unrelated attempts and terminal historical Runs do not inherit a draft.
 * Runs without a STAGE_STARTED (retained terminal history) own only themselves.
 */
export const linkedDraftHistoryForRun = (
  runtime: CoordinatorRuntime,
  run: Run,
): Readonly<{ runs: readonly Run[]; events: readonly RunEvent[] }> => {
  if (run.role !== "STAGE" || !["R1", "R2", "DESIGN", "PLAN", "R3"].includes(run.stage)) {
    throw new TypeError("linked draft history requires a pre-signoff STAGE Run");
  }
  const ownEvents = listRunEvents(runtime, run.id);
  if (ownEvents.filter((event) => event.event.tag === "STAGE_STARTED").length !== 1) {
    return Object.freeze({ runs: [run], events: ownEvents });
  }
  const chain = stageContinuationChain(runtime, run);
  return Object.freeze({
    runs: chain,
    events: chain.flatMap((member) => listRunEvents(runtime, member.id)),
  });
};

/** The current draft head input for an operator-interaction STAGE Run. */
export const draftInputForStageRun = (
  runtime: CoordinatorRuntime,
  run: Run,
): Readonly<{
  workItemId: Run["workItemId"];
  stage: AdmittedDraftStage;
  runs: readonly Run[];
  events: readonly RunEvent[];
}> => {
  const { runs, events } = linkedDraftHistoryForRun(runtime, run);
  return { workItemId: run.workItemId, stage: run.stage as AdmittedDraftStage, runs, events };
};

/**
 * Ordered canonical events of the exact linked stage-attempt chain. Only Runs
 * reached through STAGE_STARTED.continuedFromRunId contribute; unrelated
 * attempts and independently admitted terminal attempts cannot inherit a draft,
 * outcome or decision from this chain.
 */
export const stageChainEventHistory = (
  runtime: CoordinatorRuntime,
  current: Run,
  throughSequence?: number,
): readonly RunEvent[] => {
  const seen = new Set<RunEventId>();
  return stageContinuationChain(runtime, current, throughSequence).flatMap((run) => {
    const events = orderedEvents(run, listRunEvents(runtime, run.id)).filter(
      (event) => run.id !== current.id || throughSequence === undefined || event.sequence <= throughSequence,
    );
    for (const event of events) {
      if (seen.has(event.id)) throw new TypeError("stage chain has duplicate event identity");
      seen.add(event.id);
    }
    return events;
  });
};

/**
 * The exact accepted stage decision that entitles an internal conformance
 * turn. The linked STAGE_STARTED trigger is the trigger identity already
 * consumed by isProviderTurnTrigger; this only proves which decision it
 * continues, and never manufactures a HUMAN_INPUT_RECEIVED.
 */
export const acceptedStageConformanceDecision = (
  runtime: CoordinatorRuntime,
  run: Run,
): Readonly<{ decision: RunEvent; outcome: RunEvent }> => {
  if (run.role !== "STAGE" || run.executionTaskId !== null)
    throw new TypeError("stage conformance requires its exact owning Run");
  const started = listRunEvents(runtime, run.id).filter((event) => event.event.tag === "STAGE_STARTED");
  if (started.length !== 1 || started[0]?.event.tag !== "STAGE_STARTED")
    throw new TypeError("stage conformance requires one exact STAGE_STARTED");
  const payload = started[0].event;
  if (
    !("acceptedDecisionEventId" in payload) ||
    payload.acceptedDecisionEventId === undefined ||
    payload.continuedFromRunId === undefined
  )
    throw new TypeError("stage Run is not an accepted conformance turn");
  const predecessor = getRun(runtime, payload.continuedFromRunId);
  if (
    predecessor.workItemId !== run.workItemId ||
    predecessor.stage !== run.stage ||
    predecessor.endedAt === null ||
    predecessor.endedAt > run.startedAt
  )
    throw new TypeError("accepted conformance predecessor is foreign or unretired");
  const decision = getRunEvent(runtime, payload.acceptedDecisionEventId);
  const chain = stageContinuationChain(runtime, run);
  const decisionRun = chain.find((member) => member.id === decision.runId && member.id !== run.id);
  const inherited = listRunEvents(runtime, predecessor.id).find((event) => event.event.tag === "STAGE_STARTED");
  if (
    decisionRun === undefined ||
    (decision.runId !== predecessor.id &&
      !(
        inherited?.event.tag === "STAGE_STARTED" &&
        "acceptedDecisionEventId" in inherited.event &&
        inherited.event.acceptedDecisionEventId === decision.id
      )) ||
    decision.event.tag !== "STAGE_DECISION_RECORDED" ||
    decision.event.decision.tag !== "ACCEPT" ||
    decision.sequence > (listRunEvents(runtime, decision.runId).at(-1)?.sequence ?? 0)
  )
    throw new TypeError("accepted conformance decision is not the exact current predecessor decision");
  const outcome = getRunEvent(runtime, decision.event.decision.outcomeEventId);
  if (
    outcome.runId !== decision.runId ||
    outcome.event.tag !== "STAGE_OUTCOME_PROPOSED" ||
    outcome.sequence >= decision.sequence
  )
    throw new TypeError("accepted conformance outcome does not bind its decision");
  if (run.status === "COMPLETED") {
    // Historical R3 input reads the original completed conformance, not the
    // current WorkItem's unfinished decision. Keep the exact Run/event proof.
    // Thread the canonical decision/artifact closure already owned by this
    // module so an admitted repair completion can be reached without new state.
    const events = listRunEvents(runtime, run.id);
    const completion = admittedStageCompletion(
      run.workItemId,
      run,
      events,
      loadWorkItemDecisions(runtime.database, run.workItemId),
      loadArtifactsForWorkItem(runtime.database, run.workItemId),
      repairedStageContextHash(events),
    );
    if (completion === null || canonicalJson(completion.completion) !== canonicalJson(outcome.event.completion))
      throw new TypeError("settled accepted conformance lacks its exact completed outcome");
  } else {
    // Only an unfinished productive operation requires current accepted custody.
    // A failed/cancelled Run cannot use historical settlement as live authority.
    const currentOwner = loadWorkItem(runtime.database, run.workItemId);
    const currentRuns = listRuns(runtime, run.workItemId);
    if (
      unfinishedAcceptedDecisionForWorkItem(
        currentOwner,
        currentRuns,
        currentRuns.flatMap((member) => listRunEvents(runtime, member.id)),
      )?.id !== decision.id
    )
      throw new TypeError("accepted conformance lost its current canonical custody");
  }
  const laterDecision = listRunEvents(runtime, decision.runId).find(
    (event) =>
      event.sequence > decision.sequence &&
      (event.event.tag === "STAGE_DECISION_RECORDED" ||
        event.event.tag === "ARTIFACT_PROPOSAL_CREATED" ||
        event.event.tag === "HUMAN_INPUT_RECEIVED"),
  );
  if (laterDecision !== undefined) throw new TypeError("accepted conformance decision was superseded");
  return { decision, outcome };
};

/** The exact adopted/current ArtifactRef entitled by an unfinished ACCEPT.
 * Provider projection and transactional conformance settle the same identity. */
export const acceptedStageConformanceArtifactRefId = (runtime: CoordinatorRuntime, run: Run): ArtifactRefId => {
  const { decision } = acceptedStageConformanceDecision(runtime, run);
  if (decision.event.tag !== "STAGE_DECISION_RECORDED" || decision.event.decision.tag !== "ACCEPT")
    throw new TypeError("accepted conformance requires its exact human decision");
  const target = decision.event.decision.target;
  if (target.tag === "ARTIFACT") return target.artifactRefId;
  const proposal = getRunEvent(runtime, target.proposalEventId);
  if (
    proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
    !stageContinuationChain(runtime, run).some((member) => member.id === proposal.runId)
  )
    throw new TypeError("accepted conformance proposal is not in its exact linked stage history");
  const dispositions = listRunEvents(runtime, proposal.runId).filter(
    (event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && event.event.proposalEventId === proposal.id,
  );
  const disposition = dispositions[0];
  if (
    dispositions.length !== 1 ||
    disposition?.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
    disposition.event.disposition !== "ADOPTED" ||
    disposition.event.adoptedArtifactRefId === null
  )
    throw new TypeError("accepted conformance requires its single exact adopted ArtifactRef");
  return disposition.event.adoptedArtifactRefId;
};
