import {
  candidateFindingDispositions,
  currentQaRound,
  currentReviewerRunIds,
  deriveAcceptanceDecision,
  verifiedLegacyFindingsForProof,
} from "../core/candidate-verification.ts";
import { canonicalJson } from "../core/canonical.ts";
import {
  type Approval,
  type AuthorityRef,
  type CandidateReviewEvent,
  type CandidateReviewEventId,
  type CandidateReviewEventPayload,
  CandidateReviewEventSchema,
  type ExecutionTaskId,
  type RunEventId,
  type Sha256,
  type WorkItem,
  type WorkItemId,
} from "../core/contracts.ts";
import { criterionProofIsAdmitted } from "../core/execution.ts";
import { transitionWorkItem, type WorkItemTransitionCause } from "../core/lifecycle.ts";
import { newCandidateReviewEventId, nowIsoDateTime } from "../shell/runtime.ts";
import {
  blockExecutionTasksForApproval,
  storeCandidateReviewEvent,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import {
  canonicalTasksForApproval,
  signedCriterionResolver,
  verifyApprovalClosureBytes,
} from "./approval-authority.ts";
import { getWorkItem } from "./authority.ts";
import {
  acceptanceObservationCodeForFailure,
  observeCurrentCandidateReview,
  requireCurrentAcceptanceIdentity,
  requireHeldAcceptanceIdentity,
} from "./candidate-proof.ts";
import { listRunEvents, listRuns } from "./run.ts";
import {
  type CoordinatorRuntime,
  rethrowUnprovedInfrastructureFailure,
  withWorkItemOperatorMutation,
} from "./runtime.ts";

// The scheduler wake is supplied by the coordinator at the command/settlement
// entry point; this owner only invokes that same existing function at the
// existing causal point and propagates its result/error unchanged.
type QaRefill = (runtime: CoordinatorRuntime) => boolean;

type CandidateReviewProof = Awaited<ReturnType<typeof observeCurrentCandidateReview>>;

type AcceptanceReanalysis = Extract<CandidateReviewEventPayload, { tag: "REANALYSIS_REQUESTED" }>;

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
    const identity = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, expectedReviewSequence);
    if (payload.reason === "CANDIDATE_PROOF_UNAVAILABLE") {
      if (expectedCandidateHash !== null)
        throw new TypeError("proof-unavailable reanalysis requires null candidate hash");
      let unavailable = false;
      for (let i = 0; i < 2; i++) {
        try {
          await observeCurrentCandidateReview(runtime, workItemId, approvalId, expectedReviewSequence);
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
      const proof = await observeCurrentCandidateReview(runtime, workItemId, approvalId, expectedReviewSequence);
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
      const current = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, expectedReviewSequence);
      if (canonicalJson(current) !== canonicalJson(identity))
        throw new TypeError("Acceptance identity changed before reanalysis");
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

// A retained REPORT is closed only by positive independent resolution in the
// exact current reviewer lineage: SATISFIED or NOT_REPRODUCED with admitted
// evidence. A failed, foreign, historical or superseded assessment proves no
// resolution and must never produce a fabricated disposition or VERIFIED.
const resolvedLegacyFindingBindings = (
  proof: CandidateReviewProof,
): readonly { findingId: CandidateReviewEventId; assessmentEventId: RunEventId }[] | null => {
  const bindings = verifiedLegacyFindingsForProof(proof);
  if (bindings === null) return null;
  if (bindings.length === 0) return bindings;
  const allowed = currentReviewerRunIds(proof);
  for (const { findingId, assessmentEventId } of bindings) {
    const assessment = proof.runEvents.find((value) => value.id === assessmentEventId);
    if (
      assessment === undefined ||
      !allowed.has(assessment.runId) ||
      (assessment.event.tag !== "REVIEW_PASSED" && assessment.event.tag !== "REVIEW_FAILED")
    )
      return null;
    const positive = assessment.event.qaAssessments?.find(
      (value) =>
        value.findingId === findingId &&
        (value.verdict === "SATISFIED" || value.verdict === "NOT_REPRODUCED") &&
        value.evidence.length > 0,
    );
    if (positive === undefined) return null;
    // A later independent assessment of the same finding in that exact lineage
    // with a failure verdict supersedes the earlier positive resolution.
    const superseded = proof.runEvents.some(
      (value) =>
        value.id !== assessmentEventId &&
        value.sequence > assessment.sequence &&
        allowed.has(value.runId) &&
        (value.event.tag === "REVIEW_PASSED" || value.event.tag === "REVIEW_FAILED") &&
        value.event.qaAssessments?.some(
          (candidate) =>
            candidate.findingId === findingId &&
            (candidate.verdict === "FAIL_REPAIRABLE" || candidate.verdict === "UPSTREAM"),
        ),
    );
    if (superseded) return null;
  }
  return bindings;
};

// Admit one coordinator QA_REVIEW_REQUESTED from an independently evidenced
// repairable defect. A's repairableQaDefect now drains an already-admitted
// request, so initiation is a narrow effect-boundary admission over A's
// released exact current-round lineage (reviewerRunIdsForRound/currentQaRound)
// and the current independent REVIEW_FAILED, not a broader historical scan.
// A failed, foreign, stale or already re-proved finding cannot start a repair.
const repairableDefectForRequest = (proof: CandidateReviewProof) => {
  const allowed = currentReviewerRunIds(proof);
  const { members } = currentQaRound(proof);
  const failed = proof.runEvents.findLast(
    (value) =>
      value.event.tag === "REVIEW_FAILED" &&
      allowed.has(value.runId) &&
      value.event.qaAssessments?.some(
        (assessment) => assessment.verdict === "FAIL_REPAIRABLE" && assessment.evidence.length > 0,
      ),
  );
  if (failed === undefined || failed.event.tag !== "REVIEW_FAILED") return null;
  // One outstanding coordinator request per Approval; A's review fold already
  // closes a round on REVIEW_COMPLETED. Never compare a CandidateReviewEvent
  // sequence or identity with a RunEvent one.
  if (proof.history.some((value) => value.event.tag === "QA_REVIEW_REQUESTED")) return null;
  const run = proof.runs.find((value) => value.id === failed.runId);
  if (run === undefined || run.role !== "REVIEWER" || run.executionTaskId === null) return null;
  const task = proof.tasks.find((value) => value.id === run.executionTaskId);
  const member = members.find(([taskId]) => taskId === run.executionTaskId);
  if (task === undefined || member === undefined || task.acceptanceRefs.length === 0) return null;
  const assessment = failed.event.qaAssessments?.find(
    (value) => value.verdict === "FAIL_REPAIRABLE" && value.evidence.length > 0,
  );
  if (assessment === undefined) return null;
  if (
    proof.runEvents.some(
      (value) =>
        value.id !== failed.id &&
        value.event.tag === "REVIEW_PASSED" &&
        allowed.has(value.runId) &&
        value.event.qaAssessments?.some(
          (candidate) =>
            candidate.findingId === assessment.findingId &&
            (candidate.verdict === "SATISFIED" || candidate.verdict === "NOT_REPRODUCED"),
        ),
    )
  )
    return null;
  return {
    taskId: task.id,
    candidateEventId: member[1],
    acceptanceRefs: task.acceptanceRefs,
    evidence: [failed.id],
    rationale: failed.event.summary,
  };
};

// Ordinary human REPORT/SUBMIT/RETEST_FAILED/DISPOSITION/ACCEPT commands and
// their test-copy path are retired: those decisions are now automatic under
// §38.3. The one retained human action is the genuine proof-unavailable or
// no-op reanalysis recovery under §38.2. It re-proves exact unavailable proof
// and binds the current Approval/sequence before the terminal PLAN return.
type QaProposal = Readonly<{
  taskId: ExecutionTaskId;
  candidateEventId: RunEventId;
  acceptanceRefs: readonly AuthorityRef[];
  evidence: readonly RunEventId[];
  rationale: string;
}>;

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
    if (current.workItem.status !== (held ? "BLOCKED" : "ACTIVE"))
      throw new TypeError("QA lifecycle status changed before effect");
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
  proposal: QaProposal,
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

// §38.1/§38.3 consumer-side sufficiency fence. The pure gate-count and
// change-surface-overlap proxies are not proof. At settlement consume the
// authority-bound criterion resolution against the exact current Approval
// closure and the actual admitted V0-V7/reviewer proof carried by the current
// member. If the current carriers cannot establish a signed obligation, refuse
// settlement (the caller holds the genuine missing proof) rather than inferring
// PASS. Exact R3/PLAN/task/criterion/gate identities are already bound by C's
// proof owner; this recheck runs over the same fresh canonical facts before the
// terminal append.
const criterionProofIsSufficient = async (
  runtime: CoordinatorRuntime,
  proof: CandidateReviewProof,
): Promise<boolean> => {
  try {
    const closure = await verifyApprovalClosureBytes(runtime, proof.approval);
    const resolve = await signedCriterionResolver(runtime, proof.approval, closure);
    const tasks = await canonicalTasksForApproval(runtime, proof.approval);
    const { members } = currentQaRound(proof);
    for (const task of tasks) {
      for (const ref of task.acceptanceRefs) resolve(ref);
      if (task.acceptanceRefs.length === 0) continue;
      const member = members.find(([taskId]) => taskId === task.id);
      if (member === undefined) return false;
      const witness = proof.runEvents.find((value) => value.id === member[1]);
      if (witness === undefined || witness.event.tag !== "CANDIDATE_RECORDED") return false;
      // Consume A's authority-bound final-settlement predicate over actual
      // admitted gate and independent reviewer proof on the exact member Run.
      // Gate existence, dependency or path overlap alone establishes nothing.
      const gateEvents = proof.runEvents.filter(
        (value) => value.runId === witness.runId && value.event.tag === "GATE_PASSED",
      );
      const review = proof.runEvents.find(
        (value) => value.runId === witness.runId && value.event.tag === "REVIEW_PASSED",
      );
      if (review === undefined || review.event.tag !== "REVIEW_PASSED") return false;
      const reviewerRun = proof.runs.find((value) => value.id === review.runId);
      if (reviewerRun === undefined || reviewerRun.role !== "REVIEWER") return false;
      const reviewProof = {
        role: reviewerRun.role,
        workItemId: proof.approval.workItemId,
        executionTaskId: task.id,
        evidence: review.event.evidence,
      };
      for (const ref of task.acceptanceRefs) {
        if (
          !gateEvents.some(
            (value) =>
              value.event.tag === "GATE_PASSED" &&
              criterionProofIsAdmitted({
                task,
                acceptanceRef: ref,
                gate: { gateId: value.event.gateId, evidence: value.event.evidence },
                review: reviewProof,
              }),
          )
        )
          return false;
      }
    }
    return true;
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    return false;
  }
};

// §38.3 automatic settlement. A queued request, a hold or an unresolved
// retained finding excludes VERIFIED; an independently evidenced repairable
// defect queues exactly one reviewer replay instead of a redundant QA phase.
export const settleCandidateVerification = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  sequence: number,
  requestRefill: QaRefill,
): Promise<boolean> => {
  const before = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence);
  if (before.workItem.stage !== "AWAITING_ACCEPTANCE" || before.workItem.status !== "ACTIVE") return false;
  let proof: Awaited<ReturnType<typeof observeCurrentCandidateReview>>;
  try {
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
  const defect = repairableDefectForRequest(proof);
  if (defect !== null)
    return requestQaReviewUnlocked(runtime, workItemId, approvalId, sequence, proof, defect, requestRefill);
  const resolvedLegacyFindings = resolvedLegacyFindingBindings(proof);
  // An unresolved, foreign or superseded finding is not a fabricated
  // disposition and not a positive VERIFIED proof. Actual proof unavailability
  // is held above at C's typed observation boundary; a coherent stream that
  // still lacks current resolution remains unsettled for the genuine recovery
  // owner (bounded correction or exact governed reanalysis), never an inferred
  // PASS. All successful task facts and candidate evidence stay intact.
  if (resolvedLegacyFindings === null) return false;
  if (!(await criterionProofIsSufficient(runtime, proof))) return false;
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
  if (
    canonicalJson(before) !== canonicalJson(requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence))
  )
    return false;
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
    const latestRunEventSequence = listRuns(runtime, workItemId)
      .flatMap((run) => listRunEvents(runtime, run.id))
      .reduce((max, event) => Math.max(max, event.sequence), 0);
    if (command.expectedRunEventSequence !== latestRunEventSequence)
      throw new TypeError("QA Resume expected run event sequence changed");
    const { round } = currentQaRound(
      await observeCurrentCandidateReview(
        runtime,
        workItemId,
        command.expectedApprovalId,
        command.expectedReviewSequence,
        "BLOCKED",
      ),
    );
    if (round.id !== command.roundEventId || round.event.candidateHash !== command.expectedCandidateHash)
      throw new TypeError("QA hold round or candidate hash changed during proof");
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
    );
    if (recorded.event.tag !== "VERIFICATION_RESUMED") throw new TypeError("QA Resume event was not admitted");
    return getWorkItem(runtime, workItemId);
  }).then((workItem) => {
    requestRefill(runtime);
    return workItem;
  });
