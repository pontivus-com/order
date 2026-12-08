import { type Approval, type AuthorityRef, type CandidateReviewEvent, type CandidateReviewEventPayload, CandidateReviewEventSchema, type CandidateReviewEventId, type ExecutionTaskId, type RunEventId, type Sha256, type WorkItem, type WorkItemId } from "../core/contracts.ts";
import { canonicalJson } from "../core/canonical.ts";
import { candidateFindingActionIsAdmitted, candidateFindingDispositions, candidateMemberActionIsAdmitted, candidateReviewEventIsTerminal, candidateSubmitIsAdmitted, candidateSubmissionEvents, currentQaRound, deriveAcceptanceDecision, repairableQaDefect, verifiedLegacyFindingsForProof } from "../core/candidate-verification.ts";
import { transitionWorkItem } from "../core/lifecycle.ts";
import { prepareCandidateTestCopy } from "../shell/candidate-workspace.ts";
import { newCandidateReviewEventId, nowIsoDateTime } from "../shell/runtime.ts";
import { blockExecutionTasksForApproval, loadCandidateReviewEvents, storeCandidateReviewEvent, updateWorkItemLifecycle, withTransaction } from "../shell/sqlite.ts";
import { rethrowUnprovedInfrastructureFailure, type CoordinatorRuntime, withWorkItemOperatorMutation } from "./runtime.ts";
import { getRunEvent, listRunEvents, listRuns } from "./run.ts";
import { renderRequiredQaEvidence } from "./run-evidence.ts";
import { getWorkItem } from "./authority.ts";
import { acceptanceObservationCodeForFailure, candidateReviewObservationBlocksAdmission, observeCurrentCandidateReview, requireCurrentAcceptanceIdentity, requireHeldAcceptanceIdentity } from "./candidate-proof.ts";
import { loadCandidateCapture } from "./execution-candidate.ts";
import { type WorkItemTransitionCause } from "../core/lifecycle";

// The scheduler wake is supplied by the coordinator at the command/settlement
// entry point; this owner only invokes that same existing function at the
// existing causal point and propagates its result/error unchanged.
type QaRefill = (runtime: CoordinatorRuntime) => boolean;

// Retained-history admission for human QA events. The current HTTP ingress for
// these commands is retired; this owner still decodes/admits their immutable
// lineage for historical inspection and retained correction drainage.
type HumanQaPayload = Extract<CandidateReviewEventPayload, {
  tag: "REPORT" | "SUBMIT" | "RETEST_FAILED" | "DISPOSITION" | "REANALYSIS_REQUESTED" | "ACCEPT";
}>;

export const recordCandidateReviewDecision = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  expectedCandidateHash: Sha256 | null,
  expectedReviewSequence: number,
  actor: string,
  payload: HumanQaPayload,
  requestRefill: QaRefill,
): Promise<CandidateReviewEvent> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const identity = requireCurrentAcceptanceIdentity(
      runtime,
      workItemId,
      approvalId,
      expectedReviewSequence,
    );
    const proofUnavailable =
      payload.tag === "REANALYSIS_REQUESTED" &&
      payload.reason === "CANDIDATE_PROOF_UNAVAILABLE";
    const commit = (event: CandidateReviewEvent) =>
      withTransaction(runtime.database, () => {
        const current = requireCurrentAcceptanceIdentity(
          runtime,
          workItemId,
          approvalId,
          expectedReviewSequence,
        );
        if (canonicalJson(current) !== canonicalJson(identity))
          throw new TypeError(
            "Acceptance identity changed before command commit",
          );
        storeCandidateReviewEvent(runtime.database, event);
        if (event.event.tag === "ACCEPT")
          updateWorkItemLifecycle(
            runtime.database,
            workItemId,
            transitionWorkItem(current.workItem, { tag: "CANDIDATE_ACCEPTED" }),
          );
        if (event.event.tag === "REANALYSIS_REQUESTED") {
          blockExecutionTasksForApproval(runtime.database, approvalId);
          updateWorkItemLifecycle(
            runtime.database,
            workItemId,
            transitionWorkItem(current.workItem, {
              tag: "EXECUTION_RETURN",
              owner: "PLAN",
            }),
          );
        }
        return event;
      });
    const makeEvent = (event: CandidateReviewEventPayload) =>
      CandidateReviewEventSchema.parse({
        id: newCandidateReviewEventId(),
        approvalId,
        sequence: expectedReviewSequence + 1,
        occurredAt: nowIsoDateTime(),
        actor,
        event,
      });
    if (proofUnavailable) {
      if (expectedCandidateHash !== null)
        throw new TypeError(
          "proof-unavailable reanalysis requires null candidate hash",
        );
      for (let i = 0; i < 2; i++) {
        try {
          await observeCurrentCandidateReview(
            runtime,
            workItemId,
            approvalId,
            expectedReviewSequence,
          );
        } catch (error) {
          if (
            acceptanceObservationCodeForFailure(error) ===
            "CANDIDATE_PROOF_UNAVAILABLE"
          )
            continue;
          throw error;
        }
        throw new TypeError(
          "candidate proof is available; reanalysis not admitted",
        );
      }
      return commit(makeEvent(payload));
    }
    const proof = await observeCurrentCandidateReview(
      runtime,
      workItemId,
      approvalId,
      expectedReviewSequence,
    );
    const round = proof.history.findLast(
      (value) =>
        value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED",
    );
    if (
      round === undefined ||
      (round.event.tag !== "OPENED" &&
        round.event.tag !== "REVIEW_COMPLETED") ||
      expectedCandidateHash !== round.event.candidateHash
    )
      throw new TypeError("expected candidate hash changed");
    const members = proof.rounds.get(round.id);
    if (members === undefined)
      throw new TypeError("current candidate membership unavailable");
    const input = {
      ...proof,
      current: true,
      coherent: true,
      mutationConflict: false,
      currentProof: proof.history,
      diagnostic: null,
    };
    const decision = deriveAcceptanceDecision(input);
    switch (payload.tag) {
      case "REPORT":
        if (
          !candidateMemberActionIsAdmitted(
            input,
            true,
            "REPORT",
            payload.taskId,
            payload.candidateEventId,
          )
        )
          throw new TypeError("report is not admitted");
        break;
      case "SUBMIT":
        if (!candidateSubmitIsAdmitted(input, true, payload.findingIds))
          throw new TypeError("submission is not admitted");
        break;
      case "RETEST_FAILED":
        if (
          !candidateFindingActionIsAdmitted(
            input,
            true,
            "RETEST",
            payload.findingId,
          )
        )
          throw new TypeError("retest is not admitted");
        break;
      case "DISPOSITION":
        if (
          !candidateFindingActionIsAdmitted(
            input,
            true,
            payload.outcome === "RESOLVED" ? "RETEST" : "WITHDRAW",
            payload.findingId,
          )
        )
          throw new TypeError("disposition is not admitted");
        if (
          payload.followupWorkItemId !== null &&
          getWorkItem(runtime, payload.followupWorkItemId).projectId !==
            identity.workItem.projectId
        )
          throw new TypeError("follow-up must belong to the same project");
        break;
      case "REANALYSIS_REQUESTED":
        if (
          payload.reason !== "NO_OP_CHALLENGE" ||
          decision.tag !== "REANALYSE_NO_OP" ||
          decision.findingIds.length !== payload.findingIds.length ||
          !decision.findingIds.every((id) => payload.findingIds.includes(id))
        )
          throw new TypeError(
            "no-op reanalysis requires exact outstanding challenge set",
          );
        break;
      case "ACCEPT":
        if (decision.tag !== "ACCEPT")
          throw new TypeError("candidate acceptance is not admitted");
        break;
    }
    const event = makeEvent(
      payload.tag === "ACCEPT"
        ? {
            tag: "ACCEPT",
            candidateHash: round.event.candidateHash,
            candidateMembers: members,
          }
        : payload,
    );
    candidateFindingDispositions(
      [...proof.history, event],
      proof.rounds,
      proof.tasks,
      proof.runs,
      proof.runEvents,
    );
    if (event.event.tag === "REPORT" || event.event.tag === "RETEST_FAILED") {
      renderRequiredQaEvidence(runtime, [event]);
    } else if (event.event.tag === "SUBMIT") {
      renderRequiredQaEvidence(
        runtime,
        candidateSubmissionEvents(
          approvalId,
          [...proof.history, event],
          event.id,
        ),
      );
    }
    return commit(event);
  }).then((event) => {
    if (event.event.tag === "SUBMIT") requestRefill(runtime);
    return event;
  });

export const prepareAcceptanceTestCopy = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  expectedCandidateHash: Sha256,
  expectedReviewSequence: number,
  taskId: ExecutionTaskId,
  candidateEventId: RunEventId,
): Promise<string> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const proof = await observeCurrentCandidateReview(
      runtime,
      workItemId,
      approvalId,
      expectedReviewSequence,
    );
    const round = proof.history.findLast(
      (value) =>
        value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED",
    );
    if (
      round === undefined ||
      (round.event.tag !== "OPENED" &&
        round.event.tag !== "REVIEW_COMPLETED") ||
      round.event.candidateHash !== expectedCandidateHash ||
      !candidateMemberActionIsAdmitted(
        {
          ...proof,
          current: true,
          coherent: true,
          mutationConflict: false,
          currentProof: proof.history,
          diagnostic: null,
        },
        true,
        "PREPARE_TEST_COPY",
        taskId,
        candidateEventId,
      )
    )
      throw new TypeError("test copy identity or eligibility changed");
    const member = getRunEvent(runtime, candidateEventId);
    if (member.event.tag !== "CANDIDATE_RECORDED")
      throw new TypeError("test copy requires candidate proof");
    const workItem = requireCurrentAcceptanceIdentity(
      runtime,
      workItemId,
      approvalId,
      expectedReviewSequence,
    ).workItem;
    return prepareCandidateTestCopy(
      workItem.repositoryRoot,
      proof.approval.baselineCommit,
      loadCandidateCapture(
        runtime,
        getRunEvent(runtime, member.event.candidateStateEventId),
      ),
    );
  });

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
    const current = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence,
      held ? "BLOCKED" : "ACTIVE");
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
  candidateFindingDispositions([...proof.history, CandidateReviewEventSchema.parse({
    id: newCandidateReviewEventId(), approvalId, sequence: sequence + 1,
    occurredAt: nowIsoDateTime(), actor: null, event,
  })], proof.rounds, proof.tasks, proof.runs, proof.runEvents);
  appendQaEvent(runtime, workItemId, approvalId, sequence, event, null);
  requestRefill(runtime);
  return true;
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
  if (before.workItem.stage !== "AWAITING_ACCEPTANCE" || before.workItem.status !== "ACTIVE")
    return false;
  let proof: Awaited<ReturnType<typeof observeCurrentCandidateReview>>;
  try {
    proof = await observeCurrentCandidateReview(runtime, workItemId, approvalId, sequence);
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    if (acceptanceObservationCodeForFailure(error) === "CANDIDATE_PROOF_UNAVAILABLE") {
      await holdCandidateVerification(runtime, workItemId, approvalId, sequence,
        "CANDIDATE_PROOF_UNAVAILABLE", error instanceof Error ? error.message : String(error));
    }
    return false;
  }
  const decision = deriveAcceptanceDecision({
    ...proof, current: true, coherent: true, mutationConflict: false,
    currentProof: proof.history, diagnostic: null,
  });
  if (decision.tag !== "ACCEPT") return false;
  const defect = repairableQaDefect(proof);
  if (defect !== null) return requestQaReviewUnlocked(runtime, workItemId, approvalId, sequence, proof, defect, requestRefill);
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
  candidateFindingDispositions([...proof.history, CandidateReviewEventSchema.parse({
    id: newCandidateReviewEventId(), approvalId, sequence: sequence + 1,
    occurredAt: nowIsoDateTime(), actor: null, event,
  })], proof.rounds, proof.tasks, proof.runs, proof.runEvents);
  if (canonicalJson(before) !== canonicalJson(requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence)))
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
  if (before.workItem.stage !== "AWAITING_ACCEPTANCE" || before.workItem.status !== "ACTIVE")
    return false;
  try {
    await observeCurrentCandidateReview(runtime, workItemId, approvalId, sequence);
    return false; // proof is available; a hold would be fictitious
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    if (acceptanceObservationCodeForFailure(error) !== "CANDIDATE_PROOF_UNAVAILABLE")
      return false;
  }
  const round = before.history.findLast(value =>
    value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED");
  const roundEvent = round?.event;
  if (round === undefined || roundEvent === undefined ||
      (roundEvent.tag !== "OPENED" && roundEvent.tag !== "REVIEW_COMPLETED"))
    throw new TypeError("current QA round missing");
  const event: CandidateReviewEventPayload = {
    tag: "VERIFICATION_HELD",
    roundEventId: round.id,
    candidateHash: roundEvent.candidateHash,
    cause,
    detail,
  };
  if (canonicalJson(before) !== canonicalJson(requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence)))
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
    const before = requireHeldAcceptanceIdentity(runtime, workItemId, command.expectedApprovalId,
      command.expectedReviewSequence);
    const hold = before.history.filter(value => value.event.tag === "VERIFICATION_HELD").at(-1);
    if (hold === undefined || hold.event.tag !== "VERIFICATION_HELD" ||
        hold.id !== command.holdEventId ||
        hold.event.roundEventId !== command.roundEventId ||
        hold.event.candidateHash !== command.expectedCandidateHash)
      throw new TypeError("QA Resume does not bind the exact unresolved hold and sequence");
    const latestRunEventSequence = listRuns(runtime, workItemId)
      .flatMap(run => listRunEvents(runtime, run.id))
      .reduce((max, event) => Math.max(max, event.sequence), 0);
    if (command.expectedRunEventSequence !== latestRunEventSequence)
      throw new TypeError("QA Resume expected run event sequence changed");
    const { round } = currentQaRound(await observeCurrentCandidateReview(runtime, workItemId,
      command.expectedApprovalId, command.expectedReviewSequence, "BLOCKED"));
    if (round.id !== command.roundEventId || round.event.candidateHash !== command.expectedCandidateHash)
      throw new TypeError("QA hold round or candidate hash changed during proof");
    const event: CandidateReviewEventPayload = {
      tag: "VERIFICATION_RESUMED",
      roundEventId: round.id,
      candidateHash: round.event.candidateHash,
      holdEventId: hold.id,
    };
    const recorded = appendQaEvent(runtime, workItemId, command.expectedApprovalId,
      command.expectedReviewSequence, event, { tag: "QA_VERIFICATION_RESUMED" });
    if (recorded.event.tag !== "VERIFICATION_RESUMED")
      throw new TypeError("QA Resume event was not admitted");
    return getWorkItem(runtime, workItemId);
  }).then((workItem) => {
    requestRefill(runtime);
    return workItem;
  });
