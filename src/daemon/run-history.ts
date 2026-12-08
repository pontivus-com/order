import { type AgentActivityCategory, type AgentInstructionsConfig, type ApprovalId, type CandidateReviewEvent, type ArtifactRef, EvidencePathSchema, evidenceRefsInPayload, type EvidenceRef, type ExecutionTaskId, type InstructionBinding, InstructionBindingSchema, type InstructionBindingReference, InstructionBindingReferenceSchema, type InstructionMethod, type InstructionStage, type InstructionModelOrigin, ModelSelectionOriginSchema, type ModelSelectionOrigin, OpenCodeModelRefSchema, type OpenCodeModelRef, ProviderDiagnosticRecordSchema, type ProviderDiagnosticRecord, ProviderPreparedRequestSchema, ProviderSubmissionSchema, type Sha256, StageProviderBatchAdmissionDiagnosticSchema, type StageProviderBatchRejectionCode, type Run, type RunEvent, type RunEventId, type RunEventPayload, RunEventPayloadSchema, RunEventSchema, type RunId, type RunRole, RunSchema, type WorkItem, type WorkItemId, type WorkItemKind, type WorkStage } from "../core/contracts.ts";
import { canonicalJson, orderedEvents } from "../core/canonical.ts";

import { findBoundInstructionMethod, resolveEffectiveInstructionModel } from "../core/agent-instructions.ts";
import { readArtifactBytes, verifyOrderAuthorityBytes } from "../shell/authority-bytes.ts";
import { productiveInvocationFailure, productiveInvocationFailureClassification, stopOpenCodeServer } from "../shell/opencode.ts";
import { formatRepairPrompt, formatRepairPromptId, openCodePromptId, productiveRequestText, providerFailureDetailText, type ProviderInvocationCapture, type ProviderOutputProjection, type ProviderTurnFailureDetail } from "../shell/opencode-turn.ts";import {
  newRunEventId,
  nowIsoDateTime,
  observeRunEvidenceBytes,
  sha256,
  writeRunEvidenceBytes,
} from "../shell/runtime.ts";
import { loadRun, loadApprovalsForWorkItem, loadCandidateReviewEvents, loadTaskStatesForApproval, loadCurrentApprovalForWorkItem, loadRunningExecutionTaskLinks, loadRunsForExecutionTask, loadRunEvent, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItems, nextRunAttempt, nextRunEventSequence, storeRun, storeRunEvent, updateStoredRun, withTransaction } from "../shell/sqlite.ts";
import { latchRuntimeInfrastructureFault, requireRuntimeInfrastructureSound, type CoordinatorRuntime } from "./runtime.ts";

import { getRun, getRunEvent, listRuns, listRunEvents } from "./run.ts";
import { isDurableDecisionRequest, unresolvedInputRequests } from "../core/stage-admission";
import { linkedSubmission } from "../core/candidate-verification";

/** Only canonical productive-turn triggers can identify provider evidence. */
export const isProviderTurnTrigger = (run: Run, event: RunEvent): boolean =>
  event.runId === run.id &&
  (run.role === "STAGE"
    ? event.event.tag === "STAGE_STARTED" ||
      event.event.tag === "HUMAN_INPUT_RECEIVED"
    : run.role === "REVIEWER"
      ? event.event.tag === "VALIDATION_PASSED" && event.event.stage === "V3"
      : (event.event.tag === "OBSERVATION_RECORDED" &&
          event.event.title === "EXECUTION_CONTEXT_READY") ||
        event.event.tag === "GATE_PASSED" ||
        event.event.tag === "GATE_FAILED");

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
export const admittedProviderTurnTrigger = (
  runtime: CoordinatorRuntime,
  run: Run,
  trigger: RunEvent,
): void => {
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
  if (
    history.some(
      (event) => event.sequence > trigger.sequence && isProviderTurnTrigger(run, event),
    )
  ) {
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
      if (
        "acceptedDecisionEventId" in trigger.event &&
        typeof trigger.event.acceptedDecisionEventId === "string"
      ) {
        acceptedStageConformanceDecision(runtime, run);
      }
      return;
    }
    if (trigger.event.tag === "HUMAN_INPUT_RECEIVED") {
      const pending = unresolvedInputRequests(prior);
      const requestEventId = trigger.event.requestEventId;
      if (
        requestEventId === null
          ? pending.length !== 0
          : pending.length !== 1 || pending[0]?.id !== requestEventId
      ) {
        throw new TypeError(
          "provider turn input does not answer the exact current request",
        );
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
  if (
    current.role !== "STAGE" ||
    current.executionTaskId !== null ||
    !byId.has(current.id)
  ) {
    throw new TypeError("stage continuation requires the exact owning Run");
  }
  const seen = new Set<RunId>();
  const chain: Run[] = [];
  let cursor = current;
  for (;;) {
    if (seen.has(cursor.id))
      throw new TypeError("cyclic stage feedback continuation");
    seen.add(cursor.id);
    chain.push(cursor);
    const starts = orderedEvents(cursor, listRunEvents(runtime, cursor.id)).filter(
      (event) =>
        event.event.tag === "STAGE_STARTED" &&
        (cursor.id !== current.id ||
          throughSequence === undefined ||
          event.sequence <= throughSequence) &&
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
      throw new TypeError(
        "stage continuation requires one exact STAGE_STARTED",
      );
    }
    if (start.continuedFromRunId === undefined) return chain.reverse();
    const predecessor = byId.get(start.continuedFromRunId);
    if (
      predecessor === undefined ||
      predecessor.attempt >= cursor.attempt ||
      predecessor.endedAt === null ||
      predecessor.endedAt > cursor.startedAt
    ) {
      throw new TypeError(
        "stage continuation has a foreign or unretired predecessor",
      );
    }
    cursor = predecessor;
  }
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
    const events = orderedEvents(run, listRunEvents(runtime, run.id))
      .filter((event) =>
        run.id !== current.id || throughSequence === undefined ||
        event.sequence <= throughSequence);
    for (const event of events) {
      if (seen.has(event.id))
        throw new TypeError("stage chain has duplicate event identity");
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
  const started = listRunEvents(runtime, run.id).filter(
    (event) => event.event.tag === "STAGE_STARTED",
  );
  if (started.length !== 1 || started[0]?.event.tag !== "STAGE_STARTED")
    throw new TypeError("stage conformance requires one exact STAGE_STARTED");
  const payload = started[0].event;
  if (
    !("acceptedDecisionEventId" in payload) ||
    payload.continuedFromRunId === undefined
  )
    throw new TypeError("stage Run is not an accepted conformance turn");
  const predecessor = getRun(runtime, payload.continuedFromRunId);
  if (predecessor.workItemId !== run.workItemId || predecessor.stage !== run.stage ||
      predecessor.endedAt === null || predecessor.endedAt > run.startedAt)
    throw new TypeError("accepted conformance predecessor is foreign or unretired");
  const decision = getRunEvent(runtime, payload.acceptedDecisionEventId);
  if (decision.runId !== predecessor.id || decision.event.tag !== "STAGE_DECISION_RECORDED" ||
      decision.event.decision.tag !== "ACCEPT" ||
      decision.sequence > (listRunEvents(runtime, predecessor.id).at(-1)?.sequence ?? 0))
    throw new TypeError("accepted conformance decision is not the exact current predecessor decision");
  const outcome = getRunEvent(runtime, decision.event.decision.outcomeEventId);
  if (outcome.runId !== predecessor.id || outcome.event.tag !== "STAGE_OUTCOME_PROPOSED" ||
      outcome.sequence >= decision.sequence)
    throw new TypeError("accepted conformance outcome does not bind its decision");
  const laterDecision = listRunEvents(runtime, predecessor.id).find((event) =>
    event.sequence > decision.sequence &&
    (event.event.tag === "STAGE_DECISION_RECORDED" ||
      event.event.tag === "ARTIFACT_PROPOSAL_CREATED" ||
      event.event.tag === "HUMAN_INPUT_RECEIVED"));
  if (laterDecision !== undefined)
    throw new TypeError("accepted conformance decision was superseded");
  return { decision, outcome };
};
