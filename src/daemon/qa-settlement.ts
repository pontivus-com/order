import {
  candidateFindingDispositions,
  currentQaRound,
  currentVerificationHold,
  deriveAcceptanceDecision,
  retainedReviewRequestForCurrentRound,
  verifiedLegacyFindingsForProof,
} from "../core/candidate-verification.ts";
import { canonicalJson } from "../core/canonical.ts";
import {
  type Approval,
  type CandidateReviewEvent,
  type CandidateReviewEventId,
  type CandidateReviewEventPayload,
  CandidateReviewEventSchema,
  type Run,
  type Sha256,
  type WorkItem,
  type WorkItemId,
} from "../core/contracts.ts";
import { transitionWorkItem, type WorkItemTransitionCause } from "../core/lifecycle.ts";
import { newCandidateReviewEventId, nowIsoDateTime } from "../shell/runtime.ts";
import {
  blockExecutionTasksForApproval,
  loadCandidateReviewEvents,
  loadTaskStatesForApproval,
  storeCandidateReviewEvent,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import { getWorkItem } from "./authority.ts";
import {
  acceptanceEffectsDrained,
  acceptanceObservationCodeForFailure,
  observeCurrentCandidateReview,
  requireCurrentAcceptanceIdentity,
  requireCurrentAcceptanceSignedMembership,
  requireHeldAcceptanceIdentity,
} from "./candidate-proof.ts";
import { getRun, listRunEvents } from "./run.ts";
import {
  type CoordinatorRuntime,
  rethrowUnprovedInfrastructureFailure,
  withWorkItemOperatorMutation,
} from "./runtime.ts";

// The scheduler wake is supplied by the coordinator at the command/settlement
// entry point; this owner only invokes that same existing function at the
// existing causal point and propagates its result/error unchanged.
type QaRefill = (runtime: CoordinatorRuntime) => boolean;

type AcceptanceReanalysis = Extract<CandidateReviewEventPayload, { tag: "REANALYSIS_REQUESTED" }>;

export const appendReviewerAdmission = (
  runtime: CoordinatorRuntime,
  approval: Approval,
  history: readonly CandidateReviewEvent[],
  submissionId: CandidateReviewEventId,
  run: Run,
): CandidateReviewEvent => {
  if (
    run.role !== "REVIEWER" ||
    run.workItemId !== approval.workItemId ||
    run.executionTaskId === null ||
    !loadTaskStatesForApproval(runtime.database, approval.id).some(
      ([id, state]) => id === run.executionTaskId && state === "RUNNING",
    ) ||
    canonicalJson(getRun(runtime, run.id)) !== canonicalJson(run) ||
    canonicalJson(loadCandidateReviewEvents(runtime.database, approval.id)) !== canonicalJson(history) ||
    history.some((entry, index) => entry.approvalId !== approval.id || entry.sequence !== index + 1) ||
    !history.some(
      (entry) =>
        entry.id === submissionId && (entry.event.tag === "SUBMIT" || entry.event.tag === "QA_REVIEW_REQUESTED"),
    ) ||
    history.some((entry) => entry.event.tag === "REVIEW_STARTED" && entry.event.runId === run.id)
  )
    throw new TypeError("QA reviewer admission identity changed");
  const event = CandidateReviewEventSchema.parse({
    id: newCandidateReviewEventId(),
    approvalId: approval.id,
    sequence: history.length + 1,
    occurredAt: nowIsoDateTime(),
    actor: null,
    event: { tag: "REVIEW_STARTED", submissionId, runId: run.id },
  });
  storeCandidateReviewEvent(runtime.database, event);
  return event;
};

// The only retained human QA action: an actual unrecoverable proof loss or a
// complete unresolved no-op finding set. No REPORT, SUBMIT, RETEST_FAILED,
// DISPOSITION, ACCEPT or fabricated actor is created here.
export const requestAcceptanceReanalysis = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  expectedCandidateHash: Sha256 | null,
  expectedReviewSequence: number,
  actor: string,
  payload: AcceptanceReanalysis,
): Promise<CandidateReviewEvent> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const status = getWorkItem(runtime, workItemId).status;
    if (status !== "ACTIVE" && status !== "BLOCKED")
      throw new TypeError("Acceptance reanalysis owner is not active or held");
    const identity = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, expectedReviewSequence, status);
    if (runtime.schedulerStopped || !acceptanceEffectsDrained(runtime, identity))
      throw new TypeError("Acceptance reanalysis requires drained effects");
    const beforeEvents = identity.runs.flatMap((run) => listRunEvents(runtime, run.id));
    await requireCurrentAcceptanceSignedMembership(runtime, identity);
    if (payload.reason === "CANDIDATE_PROOF_UNAVAILABLE") {
      if (expectedCandidateHash !== null)
        throw new TypeError("proof-unavailable reanalysis requires null candidate hash");
      let unavailable = false;
      for (let i = 0; i < 2; i++) {
        try {
          await observeCurrentCandidateReview(runtime, workItemId, approvalId, expectedReviewSequence, status);
        } catch (error) {
          if (acceptanceObservationCodeForFailure(error) === "CANDIDATE_PROOF_UNAVAILABLE") {
            unavailable = true;
            break;
          }
          throw error;
        }
      }
      if (!unavailable) throw new TypeError("candidate proof is available; reanalysis not admitted");
    } else {
      const proof = await observeCurrentCandidateReview(
        runtime,
        workItemId,
        approvalId,
        expectedReviewSequence,
        status,
      );
      const decision = deriveAcceptanceDecision({
        ...proof,
        current: true,
        coherent: true,
        mutationConflict: false,
        currentProof: proof.history,
        diagnostic: null,
      });
      const { round } = currentQaRound(proof);
      if (
        expectedCandidateHash !== round.event.candidateHash ||
        decision.tag !== "REANALYSE_NO_OP" ||
        decision.findingIds.length !== payload.findingIds.length ||
        !decision.findingIds.every((id) => payload.findingIds.includes(id))
      )
        throw new TypeError("no-op reanalysis requires the exact outstanding challenge set");
    }
    const event = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(),
      approvalId,
      sequence: expectedReviewSequence + 1,
      occurredAt: nowIsoDateTime(),
      actor,
      event: payload,
    });
    return withTransaction(runtime.database, () => {
      const current = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, expectedReviewSequence, status);
      if (
        canonicalJson(current) !== canonicalJson(identity) ||
        canonicalJson(current.runs.flatMap((run) => listRunEvents(runtime, run.id))) !== canonicalJson(beforeEvents) ||
        runtime.schedulerStopped ||
        !acceptanceEffectsDrained(runtime, current)
      )
        throw new TypeError("Acceptance reanalysis identity or effect drain changed before commit");
      storeCandidateReviewEvent(runtime.database, event);
      blockExecutionTasksForApproval(runtime.database, approvalId);
      updateWorkItemLifecycle(
        runtime.database,
        workItemId,
        transitionWorkItem(current.workItem, { tag: "EXECUTION_RETURN", owner: "PLAN" }),
      );
      return event;
    });
  });

// Retained finding replay consumes the canonical core decision; no synthetic
// failure, duplicate admission predicate or new ordinary human QA action.
// All coordinator QA effects share this shape: await the typed proof outside
// the transaction, then recheck exact WorkItem/Approval/round/sequence and
// every DB-decidable condition under the existing WorkItem owner guard.
const appendQaEvent = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  sequence: number,
  event: CandidateReviewEventPayload,
  cause: WorkItemTransitionCause | null,
  recheck?: (current: ReturnType<typeof requireCurrentAcceptanceIdentity>) => void,
): CandidateReviewEvent =>
  withTransaction(runtime.database, () => {
    const held = cause?.tag === "QA_VERIFICATION_RESUMED";
    const current = requireCurrentAcceptanceIdentity(
      runtime,
      workItemId,
      approvalId,
      sequence,
      held ? "BLOCKED" : "ACTIVE",
    );
    if (runtime.schedulerStopped || !acceptanceEffectsDrained(runtime, current))
      throw new TypeError("QA settlement requires drained effects");
    if (current.workItem.status !== (held ? "BLOCKED" : "ACTIVE"))
      throw new TypeError("QA lifecycle status changed before effect");
    recheck?.(current);
    const recorded = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(),
      approvalId,
      sequence: sequence + 1,
      occurredAt: nowIsoDateTime(),
      actor: null,
      event,
    });
    storeCandidateReviewEvent(runtime.database, recorded);
    if (cause !== null) {
      updateWorkItemLifecycle(runtime.database, workItemId, transitionWorkItem(current.workItem, cause));
    }
    return recorded;
  });

const requestQaReviewUnlocked = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  sequence: number,
  proof: Awaited<ReturnType<typeof observeCurrentCandidateReview>>,
  proposal: NonNullable<ReturnType<typeof retainedReviewRequestForCurrentRound>>,
  requestRefill: QaRefill,
): boolean => {
  const { round } = currentQaRound(proof);
  const event: CandidateReviewEventPayload = {
    tag: "QA_REVIEW_REQUESTED",
    roundEventId: round.id,
    candidateHash: round.event.candidateHash,
    ...proposal,
  };
  candidateFindingDispositions(
    [
      ...proof.history,
      CandidateReviewEventSchema.parse({
        id: newCandidateReviewEventId(),
        approvalId,
        sequence: sequence + 1,
        occurredAt: nowIsoDateTime(),
        actor: null,
        event,
      }),
    ],
    proof.rounds,
    proof.tasks,
    proof.runs,
    proof.runEvents,
  );
  appendQaEvent(runtime, workItemId, approvalId, sequence, event, null);
  requestRefill(runtime);
  return true;
};

// §38.3 automatic settlement. A queued request or hold excludes VERIFIED.
// An unresolved retained signed finding can admit one targeted reviewer
// replay; only the subsequent independent verdict can authorize repair.
export const settleCandidateVerification = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  sequence: number,
  requestRefill: QaRefill,
): Promise<boolean> => {
  const before = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence);
  if (before.workItem.stage !== "AWAITING_ACCEPTANCE" || before.workItem.status !== "ACTIVE") return false;
  if (!acceptanceEffectsDrained(runtime, before)) return false;
  let proof: Awaited<ReturnType<typeof observeCurrentCandidateReview>>;
  try {
    // §40.4: extended criterion citations, exact bound targets, lineage and
    // hash-verified evidence are reverified inside observeCurrentCandidateReview
    // by its criterion-sufficiency check at this §38 settlement point; settlement
    // must not repeat that admitted-observation check. The reviewer alone
    // classifies semantics; the coordinator never infers acceptance from an exit
    // code or a green label. An evidence-only no-op member and an operational
    // interruption are not proof losses and never hold here.
    proof = await observeCurrentCandidateReview(runtime, workItemId, approvalId, sequence);
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    if (acceptanceObservationCodeForFailure(error) === "CANDIDATE_PROOF_UNAVAILABLE") {
      await holdCandidateVerification(
        runtime,
        workItemId,
        approvalId,
        sequence,
        "CANDIDATE_PROOF_UNAVAILABLE",
        error instanceof Error ? error.message : String(error),
      );
    }
    return false;
  }
  const decision = deriveAcceptanceDecision({
    ...proof,
    current: true,
    coherent: true,
    mutationConflict: false,
    currentProof: proof.history,
    diagnostic: null,
  });
  // A's current decision carries no synthetic ACCEPT: ordinary human finding
  // commands are retired. NONE means no outstanding request/hold/reanalysis or
  // authority drift blocks automatic settlement; every other tag defers to its
  // exact owner instead of being reinterpreted as success.
  if (decision.tag !== "NONE") return false;
  if (
    canonicalJson(before) !== canonicalJson(requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence))
  )
    return false;
  const request = retainedReviewRequestForCurrentRound(proof);
  if (request !== null)
    return requestQaReviewUnlocked(runtime, workItemId, approvalId, sequence, proof, request, requestRefill);
  const resolvedLegacyFindings = verifiedLegacyFindingsForProof(proof);
  if (resolvedLegacyFindings === null) return false;
  const { round, members } = currentQaRound(proof);
  const event: CandidateReviewEventPayload = {
    tag: "VERIFIED",
    roundEventId: round.id,
    candidateHash: round.event.candidateHash,
    candidateMembers: members,
    resolvedLegacyFindings,
  };
  candidateFindingDispositions(
    [
      ...proof.history,
      CandidateReviewEventSchema.parse({
        id: newCandidateReviewEventId(),
        approvalId,
        sequence: sequence + 1,
        occurredAt: nowIsoDateTime(),
        actor: null,
        event,
      }),
    ],
    proof.rounds,
    proof.tasks,
    proof.runs,
    proof.runEvents,
  );
  appendQaEvent(runtime, workItemId, approvalId, sequence, event, { tag: "CANDIDATE_VERIFIED" });
  return true;
};

// A genuine unavailable proof is a coordinator hold, never a failed task or a
// fabricated Run. Successful task facts and all candidate evidence remain.
export const holdCandidateVerification = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  sequence: number,
  cause: "CANDIDATE_PROOF_UNAVAILABLE" | "PRECONDITION_FAILED" | "ENVIRONMENT_BLOCKED",
  detail: string,
): Promise<boolean> => {
  const before = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence);
  if (before.workItem.stage !== "AWAITING_ACCEPTANCE" || before.workItem.status !== "ACTIVE") return false;
  try {
    await observeCurrentCandidateReview(runtime, workItemId, approvalId, sequence);
    return false; // proof is available; a hold would be fictitious
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    if (acceptanceObservationCodeForFailure(error) !== "CANDIDATE_PROOF_UNAVAILABLE") return false;
  }
  const round = before.history.findLast(
    (value) => value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED",
  );
  const roundEvent = round?.event;
  if (
    round === undefined ||
    roundEvent === undefined ||
    (roundEvent.tag !== "OPENED" && roundEvent.tag !== "REVIEW_COMPLETED")
  )
    throw new TypeError("current QA round missing");
  const event: CandidateReviewEventPayload = {
    tag: "VERIFICATION_HELD",
    roundEventId: round.id,
    candidateHash: roundEvent.candidateHash,
    cause,
    detail,
  };
  if (
    canonicalJson(before) !== canonicalJson(requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence))
  )
    return false;
  appendQaEvent(runtime, workItemId, approvalId, sequence, event, { tag: "QA_VERIFICATION_HELD" });
  return true;
};

export type QaVerificationResumeCommand = Readonly<{
  expectedApprovalId: Approval["id"];
  expectedReviewSequence: number;
  expectedRunEventSequence: number;
  expectedCandidateHash: Sha256;
  roundEventId: CandidateReviewEventId;
  holdEventId: CandidateReviewEventId;
}>;

// Exact held-QA Resume: one unresolved hold, exact Approval/round/hash/latest
// sequence, re-proved prerequisite under the owner guard, then one settlement
// pass. No duplicate hold, stale Resume or fabricated actor.
export const resumeQaVerification = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: QaVerificationResumeCommand,
  requestRefill: QaRefill,
): Promise<WorkItem> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const before = requireHeldAcceptanceIdentity(
      runtime,
      workItemId,
      command.expectedApprovalId,
      command.expectedReviewSequence,
    );
    const hold = before.history.filter((value) => value.event.tag === "VERIFICATION_HELD").at(-1);
    if (
      hold === undefined ||
      hold.event.tag !== "VERIFICATION_HELD" ||
      hold.id !== command.holdEventId ||
      hold.event.roundEventId !== command.roundEventId ||
      hold.event.candidateHash !== command.expectedCandidateHash
    )
      throw new TypeError("QA Resume does not bind the exact unresolved hold and sequence");
    const requireDrained = (identity: typeof before): void => {
      if (!acceptanceEffectsDrained(runtime, identity)) throw new TypeError("QA Resume requires drained effects");
    };
    requireDrained(before);
    const beforeEvents = before.runs.flatMap((run) => listRunEvents(runtime, run.id));
    const latestRunEventSequence = beforeEvents.reduce((max, event) => Math.max(max, event.sequence), 0);
    if (command.expectedRunEventSequence !== latestRunEventSequence)
      throw new TypeError("QA Resume expected run event sequence changed");
    const proof = await observeCurrentCandidateReview(
      runtime,
      workItemId,
      command.expectedApprovalId,
      command.expectedReviewSequence,
      "BLOCKED",
    );
    const { round } = currentQaRound(proof);
    const provedHold = currentVerificationHold(
      proof.approval.id,
      proof.history,
      proof.rounds,
      proof.tasks,
      proof.runs,
      proof.runEvents,
    );
    if (
      round.id !== command.roundEventId ||
      round.event.candidateHash !== command.expectedCandidateHash ||
      canonicalJson(provedHold) !== canonicalJson(hold) ||
      canonicalJson(proof.runEvents) !== canonicalJson(beforeEvents)
    )
      throw new TypeError("QA Resume identity or Run history changed during proof");
    const event: CandidateReviewEventPayload = {
      tag: "VERIFICATION_RESUMED",
      roundEventId: round.id,
      candidateHash: round.event.candidateHash,
      holdEventId: hold.id,
    };
    const recorded = appendQaEvent(
      runtime,
      workItemId,
      command.expectedApprovalId,
      command.expectedReviewSequence,
      event,
      { tag: "QA_VERIFICATION_RESUMED" },
      (current) => {
        requireDrained(current);
        const events = current.runs.flatMap((run) => listRunEvents(runtime, run.id));
        if (
          canonicalJson(current) !== canonicalJson(before) ||
          canonicalJson(events) !== canonicalJson(beforeEvents) ||
          events.reduce((max, value) => Math.max(max, value.sequence), 0) !== command.expectedRunEventSequence
        )
          throw new TypeError("QA Resume identity or Run history changed before commit");
      },
    );
    if (recorded.event.tag !== "VERIFICATION_RESUMED") throw new TypeError("QA Resume event was not admitted");
    return getWorkItem(runtime, workItemId);
  }).then((workItem) => {
    requestRefill(runtime);
    return workItem;
  });
