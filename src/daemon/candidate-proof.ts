import {
  admitCurrentAcceptanceIdentity,
  admitHeldAcceptanceIdentity,
  candidateFindingDispositions,
  candidateMembershipCanonicalJson,
  candidateSubmissionEvents,
  currentQaReviewRequest,
  deriveAcceptanceDecision,
  reconstructCandidateRounds,
  verifyCandidateRoundHashes,
} from "../core/candidate-verification";
import { canonicalJson } from "../core/canonical.ts";
import type { Approval, CandidateReviewEvent, WorkItemId } from "../core/contracts.ts";
import { routeApprovalStale } from "../core/lifecycle.ts";
import { sha256Text } from "../shell/runtime.ts";
import { loadCandidateReviewEvents } from "../shell/sqlite.ts";
import {
  approvalContext,
  approvalFreshness,
  canonicalTasksForApproval,
  observeCandidateReviewHistory,
  signedCriterionResolver,
  taskRowsForApproval,
  verifyApprovalClosureBytes,
  verifyRetainedCandidateEvidence,
} from "./approval-authority.ts";
import {
  currentApprovalForWorkItem,
  getApproval,
  getWorkItem,
  type ResolvedContext,
  staleAuthorityFailure,
  staleAuthorityOwnerForFailure,
} from "./authority.ts";
import { listRunEvents, listRuns } from "./run.ts";
import type { CoordinatorRuntime } from "./runtime.ts";
import { isSourceBoundaryFailure } from "./source-observation";
import { currentWorkItemSource } from "./work-item-source.ts";

type AcceptanceObservationCode = "SOURCE_AUTHORITY_STALE" | "CANDIDATE_PROOF_UNAVAILABLE";
const acceptanceObservationFailure = (orderCode: AcceptanceObservationCode, message: string) =>
  Object.assign(new TypeError(message), { orderCode });
export const acceptanceObservationCodeForFailure = (error: unknown): AcceptanceObservationCode | null => {
  if (!(error instanceof TypeError) || !("orderCode" in error)) return null;
  return error.orderCode === "SOURCE_AUTHORITY_STALE" || error.orderCode === "CANDIDATE_PROOF_UNAVAILABLE"
    ? error.orderCode
    : null;
};
export const candidateReviewObservationBlocksAdmission = (error: unknown): boolean =>
  acceptanceObservationCodeForFailure(error) !== null ||
  staleAuthorityOwnerForFailure(error) !== null ||
  isSourceBoundaryFailure(error);
export const requireCurrentAcceptanceIdentity = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  sequence: number,
  status: "ACTIVE" | "BLOCKED" = "ACTIVE",
) => {
  const workItem = getWorkItem(runtime, workItemId);
  const approval = getApproval(runtime, approvalId);
  if (approval.workItemId !== workItemId) throw new TypeError("Approval does not exist for WorkItem");
  const runs = listRuns(runtime, workItemId);
  const history = loadCandidateReviewEvents(runtime.database, approvalId);
  if (status === "BLOCKED") {
    const { history: held } = admitHeldAcceptanceIdentity(
      workItem,
      currentApprovalForWorkItem(runtime, workItemId),
      approvalId,
      sequence,
      history,
      runs,
    );
    return { workItem, approval, history: held, runs, rows: taskRowsForApproval(runtime, approvalId) };
  }
  const { history: current } = admitCurrentAcceptanceIdentity(
    workItem,
    currentApprovalForWorkItem(runtime, workItemId),
    approvalId,
    sequence,
    history,
    runs,
  );
  const rows = taskRowsForApproval(runtime, approvalId);
  if (
    rows.length === 0 ||
    rows.some((value) => value.state !== "CANDIDATE_DONE" && value.state !== "ALREADY_SATISFIED")
  ) {
    throw new TypeError("current Acceptance task state is incoherent");
  }
  return { workItem, approval, history: current, runs, rows };
};
export const requireHeldAcceptanceIdentity = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  sequence: number,
) => requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence, "BLOCKED");
export const observeCurrentCandidateReview = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  sequence: number,
  status: "ACTIVE" | "BLOCKED" = "ACTIVE",
) => {
  const before = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence, status);
  const { approval, history, runs } = before;
  const recheck = () => {
    const after = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence, status);
    if (canonicalJson(after) !== canonicalJson(before)) throw new TypeError("current Acceptance observation changed");
  };
  try {
    const source = await currentWorkItemSource(runtime, workItemId);
    if (source.sha256 !== approval.sourceSha256) {
      throw acceptanceObservationFailure("SOURCE_AUTHORITY_STALE", "signed WorkItem source changed");
    }
    const freshness = await approvalFreshness(runtime, approval);
    if (!freshness.fresh) {
      // A source change during material inspection must not become material R1.
      const currentSource = await currentWorkItemSource(runtime, workItemId);
      if (currentSource.sha256 !== approval.sourceSha256)
        throw acceptanceObservationFailure("SOURCE_AUTHORITY_STALE", "signed WorkItem source changed");
      throw staleAuthorityFailure(routeApprovalStale(freshness.changedOwners), "signed material authority changed");
    }
    const closure = await verifyApprovalClosureBytes(runtime, approval);
    const tasks = await canonicalTasksForApproval(runtime, approval);
    const events = runs.flatMap((value) => listRunEvents(runtime, value.id));
    let rounds: ReturnType<typeof reconstructCandidateRounds>;
    try {
      const resolve = await signedCriterionResolver(runtime, approval, closure);
      for (const task of tasks) {
        for (const ref of task.acceptanceRefs) resolve(ref);
      }
      rounds = reconstructCandidateRounds(approval, tasks, runs, events, history);
      verifyCandidateRoundHashes(
        history,
        new Map(
          [...rounds].map(([id, members]) => [id, sha256Text(candidateMembershipCanonicalJson(approval.id, members))]),
        ),
      );
    } catch (error) {
      if (!(error instanceof TypeError) && !(error instanceof Error && error.name === "ZodError")) throw error;
      throw acceptanceObservationFailure("CANDIDATE_PROOF_UNAVAILABLE", error.message);
    }
    // Malformed stream semantics are a state conflict, not missing candidate proof.
    candidateFindingDispositions(history, rounds, tasks, runs, events);
    try {
      verifyRetainedCandidateEvidence(runtime, rounds.values(), events, history);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      throw acceptanceObservationFailure("CANDIDATE_PROOF_UNAVAILABLE", error.message);
    }
    recheck();
    return { approval, history, tasks, runs, runEvents: events, rounds };
  } catch (error) {
    recheck();
    throw error;
  }
};
type CandidateReviewProof = Awaited<ReturnType<typeof observeCurrentCandidateReview>>;
export const queuedCandidateReviewMember = (proof: CandidateReviewProof) => {
  const request = currentQaReviewRequest(
    proof.approval.id,
    proof.history,
    proof.rounds,
    proof.tasks,
    proof.runs,
    proof.runEvents,
  );
  if (request !== null && request.event.tag === "QA_REVIEW_REQUESTED") {
    const requestEvent = request.event;
    const task = proof.tasks.find((value) => value.id === requestEvent.taskId);
    const member = [...proof.rounds.values()].at(-1)?.find((value) => value[0] === requestEvent.taskId);
    if (
      task === undefined ||
      task.state !== "CANDIDATE_DONE" ||
      member === undefined ||
      member[1] !== requestEvent.candidateEventId
    )
      throw new TypeError("current QA request member is not eligible");
    return { task, member, submissionId: request.id };
  }
  const decision = deriveAcceptanceDecision({
    ...proof,
    current: true,
    coherent: true,
    mutationConflict: false,
    currentProof: proof.history,
    diagnostic: null,
  });
  if (decision.tag !== "QUEUED") return null;
  const input = candidateSubmissionEvents(proof.approval.id, proof.history, decision.submissionId);
  const report = input.find((value) => value.event.tag === "REPORT");
  if (report?.event.tag !== "REPORT") throw new TypeError("queued QA report missing");
  const taskId = report.event.taskId;
  const task = proof.tasks.find((value) => value.id === taskId);
  const member = Array.from(proof.rounds.values())
    .at(-1)
    ?.find((value) => value[0] === taskId);
  if (task === undefined || task.state !== "CANDIDATE_DONE" || member === undefined)
    throw new TypeError("queued QA member is not eligible");
  return { task, member, submissionId: decision.submissionId };
};
export const prepareQueuedCandidateReviewContext = async (
  runtime: CoordinatorRuntime,
  proof: Awaited<ReturnType<typeof observeCurrentCandidateReview>>,
  queued: NonNullable<ReturnType<typeof queuedCandidateReviewMember>>,
): Promise<ResolvedContext> => {
  try {
    return await approvalContext(runtime, proof.approval, queued.task, "REVIEWER", {
      submissionId: queued.submissionId,
      triggerEventId: queued.member[1],
    });
  } finally {
    const rechecked = await observeCurrentCandidateReview(
      runtime,
      proof.approval.workItemId,
      proof.approval.id,
      proof.history.length,
    );
    if (
      canonicalJson(rechecked.history) !== canonicalJson(proof.history) ||
      canonicalJson(rechecked.tasks) !== canonicalJson(proof.tasks) ||
      canonicalJson(rechecked.approval) !== canonicalJson(proof.approval)
    )
      throw new TypeError("queued QA admission changed");
  }
};
export const observeCandidateReviewEvents = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  sequence?: number,
): Promise<readonly CandidateReviewEvent[]> => {
  if (sequence === undefined) return observeCandidateReviewHistory(runtime, workItemId, approvalId);
  const proof = await observeCurrentCandidateReview(runtime, workItemId, approvalId, sequence);
  const queued = queuedCandidateReviewMember(proof);
  if (queued !== null) await prepareQueuedCandidateReviewContext(runtime, proof, queued);
  return proof.history;
};
