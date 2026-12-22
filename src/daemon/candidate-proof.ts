import {
  admitCurrentAcceptanceIdentity,
  admitHeldAcceptanceIdentity,
  candidateFindingDispositions,
  candidateMembershipCanonicalJson,
  candidateSubmissionEvents,
  candidateTestCopyIsAdmitted,
  type CandidateProofFacts,
  currentQaReviewRequest,
  currentQaRound,
  deriveAcceptanceDecision,
  reconstructCandidateRounds,
  retainedReviewRequestForCurrentRound,
  verifiedLegacyFindingsForProof,
  verifyCandidateRoundHashes,
} from "../core/candidate-verification";
import { canonicalJson } from "../core/canonical.ts";
import {
  AbsoluteDirectoryPathSchema,
  type Approval,
  type AuthorityRef,
  type CandidateReviewEvent,
  type ExecutionTask,
  QaPrepareTestCopyCommandSchema,
  type Run,
  type RunEvent,
  type RunEventId,
  type WorkItemId,
} from "../core/contracts.ts";
import { discardCandidateTestCopy, prepareCandidateTestCopy as replayTestCopy } from "../shell/candidate-workspace.ts";
import { aggregateTaskCompletion, criterionProofIsAdmitted } from "../core/execution.ts";
import { validatePayloadEvidence } from "./run-evidence.ts";
import { routeApprovalStale } from "../core/lifecycle.ts";
import { productiveInvocationFailureClassification } from "../shell/opencode.ts";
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
import {
  type CoordinatorRuntime,
  rethrowUnprovedInfrastructureFailure,
  withWorkItemOperatorMutation,
} from "./runtime.ts";
import { loadCandidateCapture } from "./execution-candidate.ts";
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
    const rows = taskRowsForApproval(runtime, approvalId);
    if (!aggregateTaskCompletion(rows).complete) throw new TypeError("held Acceptance signed task state is incoherent");
    return { workItem, approval, history: held, runs, rows };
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
  if (!aggregateTaskCompletion(rows).complete) {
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

/** Independently reprove complete signed membership without requiring candidate evidence. */
export const requireCurrentAcceptanceSignedMembership = async (
  runtime: CoordinatorRuntime,
  identity: ReturnType<typeof requireCurrentAcceptanceIdentity>,
): Promise<void> => {
  const tasks = await canonicalTasksForApproval(runtime, identity.approval);
  const byId = new Map(identity.rows.map((row) => [row.id, row.state] as const));
  if (
    tasks.length === 0 ||
    tasks.length !== identity.rows.length ||
    tasks.some((task) => byId.get(task.id) !== task.state)
  ) {
    throw new TypeError("Acceptance materialized tasks do not match the complete signed membership");
  }
  const status = identity.workItem.status;
  if (status !== "ACTIVE" && status !== "BLOCKED") throw new TypeError("Acceptance owner changed");
  const current = requireCurrentAcceptanceIdentity(
    runtime,
    identity.workItem.id,
    identity.approval.id,
    identity.history.length,
    status,
  );
  if (canonicalJson(current) !== canonicalJson(identity))
    throw new TypeError("Acceptance signed task membership changed during proof");
};
// §40.3/§40.4: extended-grammar executable criterion proof. Historical tasks
// omit the additive carriers and keep their original §38 gate/reviewer proof;
// a §21 V1 no-op member stays evidence-only in every round and acquires no
// citation or reanalysis obligation merely because it carries acceptanceRefs.
function proofUnavailable(detail: string): never {
  throw acceptanceObservationFailure("CANDIDATE_PROOF_UNAVAILABLE", detail);
}

const isExtendedCriterionTask = (task: ExecutionTask): boolean =>
  task.criterionProofs !== undefined && task.criterionProofs.length > 0;

/** Reprove the signed binding grammar over the task's own immutable carriers:
 * exactly one binding per signed reference, nonempty unique cumulative (AND)
 * targets, each resolving in the correct signed gate/operation id set. The
 * closure/manifest resolution was already proved at sign-off; this local check
 * only refuses a task whose carried grammar is incoherent. */
const extendedBindingsAreAdmitted = (task: ExecutionTask): boolean => {
  const proofs = task.criterionProofs;
  if (proofs === undefined || proofs.length === 0) return true;
  const bound = new Set<AuthorityRef>();
  for (const binding of proofs) {
    if (bound.has(binding.acceptanceRef) || !task.acceptanceRefs.includes(binding.acceptanceRef)) return false;
    bound.add(binding.acceptanceRef);
    const keys = binding.targets.map((target) => `${target.kind}:${target.id}`);
    if (keys.length === 0 || new Set(keys).size !== keys.length) return false;
    for (const target of binding.targets) {
      if (target.kind === "GATE" ? !task.gateIds.includes(target.id) : !(task.operationIds ?? []).includes(target.id))
        return false;
    }
  }
  return task.acceptanceRefs.every((ref) => bound.has(ref));
};

/** The proof-event identities offered to the reviewer, re-derived from the
 * same immutable member/producer/QA-linked lineage used to render reviewer
 * input. Only these exact ids may appear in criterionProofCitations; a later
 * V5/V7 gate, a checkpoint result or a sibling Run is never offered. */
const offeredProofEventIds = (
  proof: CandidateProofFacts,
  task: ExecutionTask,
  lineage: ReadonlySet<string>,
): ReadonlySet<RunEventId> => {
  const targets = new Set(
    (task.criterionProofs ?? []).flatMap((binding) => binding.targets.map((target) => target.id)),
  );
  const offered = new Set<RunEventId>();
  for (const event of proof.runEvents) {
    if (!lineage.has(event.runId)) continue;
    if (event.event.tag === "GATE_PASSED") {
      if (targets.has(event.event.gateId) && event.event.evidence.length > 0) offered.add(event.id);
    } else if (event.event.tag === "OPERATION_RESULT" && event.event.result === "EXECUTED") {
      if (targets.has(event.event.operationId) && event.event.evidence.length > 0) offered.add(event.id);
    }
  }
  return offered;
};

/** Current member reviewer Run, the exact producer whose CANDIDATE_STATE_RECORDED
 * the member cites, and any earlier QA-linked reviewer replaying that state.
 * A no-op builder, an abandoned producer and a sibling Run never enter it. */
const authorizedProofLineage = (
  proof: CandidateProofFacts,
  task: ExecutionTask,
  reviewerRun: Run,
  candidateState: RunEvent,
): ReadonlySet<string> => {
  const lineage = new Set<string>([reviewerRun.id, candidateState.runId]);
  for (const run of proof.runs) {
    if (
      run.executionTaskId !== task.id ||
      run.role !== "REVIEWER" ||
      run.attempt >= reviewerRun.attempt ||
      run.triggerEventId === null
    )
      continue;
    const trigger = proof.runEvents.find((event) => event.id === run.triggerEventId);
    if (trigger === undefined) continue;
    if (
      (trigger.event.tag === "CANDIDATE_STATE_RECORDED" && trigger.id === candidateState.id) ||
      (trigger.event.tag === "CANDIDATE_RECORDED" && trigger.event.candidateStateEventId === candidateState.id)
    )
      lineage.add(run.id);
  }
  return lineage;
};

/** One bound OPERATION target: the exact latest EXECUTED result for its admitted
 * request/operation/class on the authorized lineage, with immutable evidence.
 * No success is inferred from an exit code; a nonzero observation may still be
 * valid when the reviewer judged it. Refusals, interruptions, no-op builders,
 * abandoned producers, siblings and precheck-only results carry no proof. */
const admitOperationProofTarget = (
  runtime: CoordinatorRuntime,
  proof: CandidateProofFacts,
  task: ExecutionTask,
  result: RunEvent,
  reviewerRun: Run,
  candidateState: RunEvent,
): void => {
  const payload = result.event;
  if (payload.tag !== "OPERATION_RESULT" || payload.result !== "EXECUTED")
    proofUnavailable("operation proof is not an EXECUTED result");
  const request = proof.runEvents.find((event) => event.id === payload.requestEventId);
  if (
    request === undefined ||
    request.event.tag !== "OPERATION_REQUESTED" ||
    request.runId !== result.runId ||
    request.sequence >= result.sequence ||
    request.event.operationId !== payload.operationId
  )
    proofUnavailable("operation result lacks its exact admitted request");
  if (!(task.operationIds ?? []).includes(payload.operationId))
    proofUnavailable("operation result is outside the signed task operation ids");
  const resultRun = proof.runs.find((run) => run.id === result.runId);
  if (resultRun === undefined) proofUnavailable("operation result Run is missing");
  // The signed id/class binding was enforced by the provider projection at
  // admission; a REVIEWER can never hold a MUTATING operation proof, and its
  // result must belong to this member or an earlier QA-linked review Run.
  if (resultRun.role === "REVIEWER" && request.event.operationClass !== "READ_ONLY")
    proofUnavailable("reviewer operation proof is not READ_ONLY");
  if (resultRun.role === "REVIEWER" && result.runId !== reviewerRun.id && resultRun.attempt >= reviewerRun.attempt)
    proofUnavailable("reviewer operation proof is from a later or foreign Run");
  // A producer operation must precede the very candidate state this member
  // cites; a reviewer READ_ONLY operation is bound by the review-order check
  // in admitExtendedMemberProof.
  if (resultRun.role === "BUILDER" || resultRun.role === "REMEDIATOR") {
    if (result.runId !== candidateState.runId || result.sequence >= candidateState.sequence)
      proofUnavailable("producer operation result is not before its cited candidate state");
  }
  const runEvents = proof.runEvents.filter((event) => event.runId === result.runId);
  if (
    runEvents.some(
      (event) =>
        event.event.tag === "OPERATION_RESULT" &&
        event.event.operationId === payload.operationId &&
        event.sequence > result.sequence,
    )
  )
    proofUnavailable("a later unresolved, refused or interrupted attempt exists for this target");
  const latestExecuted = runEvents
    .filter(
      (event) =>
        event.event.tag === "OPERATION_RESULT" &&
        event.event.result === "EXECUTED" &&
        event.event.operationId === payload.operationId,
    )
    .reduce<RunEvent | null>(
      (latest, event) => (latest === null || event.sequence > latest.sequence ? event : latest),
      null,
    );
  if (latestExecuted?.id !== result.id)
    proofUnavailable("operation proof is not the latest EXECUTED result for its target");
  if (payload.evidence.length === 0) proofUnavailable("operation proof has no immutable evidence");
  validatePayloadEvidence(runtime, result.runId, payload);
};

/** Check the flat REVIEW_PASSED citation list for one candidate member: exactly
 * one offered event per distinct bound (kind, id), reusing one id for a shared
 * target, with no omission, duplicate, extra, future or unoffered id. Identity,
 * lineage and hash-verified evidence are reverified here, not inferred from a
 * green label or an exit code. The reviewer alone classifies semantics. */
const admitExtendedMemberProof = (
  runtime: CoordinatorRuntime,
  proof: CandidateProofFacts,
  task: ExecutionTask,
  review: RunEvent,
  reviewerRun: Run,
  candidateState: RunEvent,
): void => {
  if (!extendedBindingsAreAdmitted(task)) proofUnavailable("signed criterion bindings are not admitted");
  const citations = review.event.tag === "REVIEW_PASSED" ? review.event.criterionProofCitations : undefined;
  if (citations === undefined) proofUnavailable("REVIEW_PASSED lacks criterion proof citations for an extended task");
  if (new Set(citations).size !== citations.length) proofUnavailable("duplicate criterion proof citation");
  const boundTargets = new Set(
    (task.criterionProofs ?? []).flatMap((binding) => binding.targets.map((target) => `${target.kind}:${target.id}`)),
  );
  const offered = offeredProofEventIds(proof, task, authorizedProofLineage(proof, task, reviewerRun, candidateState));
  const covered = new Set<string>();
  for (const id of citations) {
    if (!offered.has(id)) proofUnavailable(`unoffered or future criterion proof citation ${id}`);
    const event = proof.runEvents.find((candidate) => candidate.id === id);
    if (event === undefined) proofUnavailable(`criterion proof citation ${id} is missing`);
    if (event.runId === review.runId && event.sequence >= review.sequence)
      proofUnavailable(`future criterion proof citation ${id}`);
    let key: string;
    if (event.event.tag === "GATE_PASSED") {
      if (event.runId !== reviewerRun.id || event.sequence >= review.sequence)
        proofUnavailable(`gate proof citation ${id} is not V3 on the member reviewer Run before review`);
      key = `GATE:${event.event.gateId}`;
    } else if (event.event.tag === "OPERATION_RESULT" && event.event.result === "EXECUTED") {
      admitOperationProofTarget(runtime, proof, task, event, reviewerRun, candidateState);
      key = `OPERATION:${event.event.operationId}`;
    } else {
      proofUnavailable(`criterion proof citation ${id} is not a gate or executed operation result`);
    }
    if (!boundTargets.has(key)) proofUnavailable(`criterion proof citation ${id} is not a bound target`);
    if (covered.has(key)) proofUnavailable(`duplicate criterion proof citation for target ${key}`);
    covered.add(key);
    if (!("evidence" in event.event) || event.event.evidence.length === 0)
      proofUnavailable(`criterion proof citation ${id} has no immutable evidence`);
    validatePayloadEvidence(runtime, event.runId, event.event);
  }
  for (const key of boundTargets)
    if (!covered.has(key)) proofUnavailable(`missing criterion proof citation for target ${key}`);
};

/** §38 settlement / review admission: verify extended proof for every current
 * candidate member. No-op members are skipped as evidence-only; historical
 * tasks are skipped so their original §38 proof is unmodified. */
export const admitExtendedCriterionProof = (runtime: CoordinatorRuntime, proof: CandidateProofFacts): void => {
  const { members } = currentQaRound(proof);
  const byId = new Map(proof.tasks.map((task) => [task.id, task] as const));
  for (const [taskId, memberId] of members) {
    const task = byId.get(taskId);
    if (task === undefined || task.approvalId !== proof.approval.id || !isExtendedCriterionTask(task)) continue;
    const witness = proof.runEvents.find((event) => event.id === memberId);
    if (witness === undefined) proofUnavailable(`current criterion proof member ${memberId} is missing`);
    // §40.4 V1 no-op: zero-diff proof and existing gate/reviewer evidence only.
    // It stays evidence-only even when it carries acceptanceRefs: no binding
    // re-proof, citation, hold or reanalysis is owed for an evidence-only member.
    if (witness.event.tag === "TASK_ALREADY_SATISFIED") continue;
    if (!extendedBindingsAreAdmitted(task))
      proofUnavailable(`signed criterion bindings are not admitted for ${taskId}`);
    if (witness.event.tag !== "CANDIDATE_RECORDED") proofUnavailable("current member is not a candidate");
    const reviewerRun = proof.runs.find((run) => run.id === witness.runId);
    if (
      reviewerRun === undefined ||
      reviewerRun.workItemId !== proof.approval.workItemId ||
      reviewerRun.role !== "REVIEWER"
    )
      proofUnavailable("candidate member lacks its exact reviewer Run");
    const review = proof.runEvents.find(
      (event) =>
        event.runId === witness.runId &&
        event.sequence < witness.sequence &&
        event.event.tag === "REVIEW_PASSED" &&
        event.event.minimumChange === "MINIMUM_SUFFICIENT",
    );
    if (review === undefined) proofUnavailable("candidate member lacks independent review for criterion proof");
    const candidateStateEventId = witness.event.candidateStateEventId;
    const candidateState = proof.runEvents.find((event) => event.id === candidateStateEventId);
    if (candidateState === undefined || candidateState.event.tag !== "CANDIDATE_STATE_RECORDED")
      proofUnavailable("candidate member lacks its exact candidate state");
    admitExtendedMemberProof(runtime, proof, task, review, reviewerRun, candidateState);
  }
};

// §38.1/§38.3: resolve actual signed criteria and verify current member proof
// against the same admitted Approval and Run evidence used for observation,
// settlement and recovery.
const criterionProofIsSufficient = (
  proof: CandidateProofFacts,
  resolve: Awaited<ReturnType<typeof signedCriterionResolver>>,
  runtime: CoordinatorRuntime,
): boolean => {
  const tasks = proof.tasks;
  const { members } = currentQaRound(proof);
  if (tasks.length === 0 || new Set(tasks.map((task) => task.id)).size !== tasks.length) return false;
  if (tasks.length !== members.length) return false;
  const byId = new Map(tasks.map((task) => [task.id, task] as const));
  // Every signed criterion resolves through the canonical resolver against
  // this exact current Approval before any proof object is constructed. An
  // unresolved, ambiguous or foreign criterion is unavailable proof, never
  // an expected value filled in to obtain a green result.
  const resolvedAcceptanceRefs = new Set<AuthorityRef>();
  for (const task of tasks) {
    if (task.approvalId !== proof.approval.id) return false;
    for (const ref of task.acceptanceRefs) {
      if (resolvedAcceptanceRefs.has(ref)) continue;
      if (resolve(ref).workItemId !== proof.approval.workItemId) return false;
      resolvedAcceptanceRefs.add(ref);
    }
  }
  for (const [taskId, memberEventId] of members) {
    const task = byId.get(taskId);
    if (task === undefined || task.approvalId !== proof.approval.id) return false;
    if (task.acceptanceRefs.length === 0) continue;
    const witness = proof.runEvents.find((value) => value.id === memberEventId);
    if (witness === undefined) return false;
    // Membership reconstruction already admitted the exact completed
    // zero-diff BUILDER under §17. A mixed round retains that no-op proof;
    // only candidate-producing members have reviewer/gate obligations.
    if (witness.event.tag === "TASK_ALREADY_SATISFIED") {
      if (task.state !== "ALREADY_SATISFIED") return false;
      continue;
    }
    if (witness.event.tag !== "CANDIDATE_RECORDED") return false;
    const memberRun = proof.runs.find((value) => value.id === witness.runId);
    if (
      memberRun === undefined ||
      memberRun.workItemId !== proof.approval.workItemId ||
      memberRun.executionTaskId !== task.id
    )
      return false;
    const review = proof.runEvents.find(
      (value) =>
        value.runId === witness.runId &&
        value.sequence < witness.sequence &&
        value.event.tag === "REVIEW_PASSED" &&
        value.event.minimumChange === "MINIMUM_SUFFICIENT",
    );
    if (review === undefined || review.event.tag !== "REVIEW_PASSED") return false;
    // The reviewer Run identity is observed from admitted proof, never
    // manufactured from the expected task or Approval identity.
    const reviewerRun = proof.runs.find((value) => value.id === review.runId);
    if (
      reviewerRun === undefined ||
      reviewerRun.role !== "REVIEWER" ||
      reviewerRun.executionTaskId !== task.id ||
      reviewerRun.workItemId !== proof.approval.workItemId
    )
      return false;
    const gates = proof.runEvents.flatMap((value) =>
      value.runId === witness.runId && value.sequence < witness.sequence && value.event.tag === "GATE_PASSED"
        ? [{ runId: value.runId, gateId: value.event.gateId, evidence: value.event.evidence }]
        : [],
    );
    if (
      !criterionProofIsAdmitted({
        task,
        resolvedAcceptanceRefs,
        member: { executionTaskId: task.id, candidateEventId: memberEventId, runId: witness.runId },
        candidate: { runId: witness.runId, eventId: memberEventId },
        gates,
        reviewer: {
          runId: reviewerRun.id,
          eventId: review.id,
          role: reviewerRun.role,
          workItemId: reviewerRun.workItemId,
          executionTaskId: reviewerRun.executionTaskId,
          baselineCommit: reviewerRun.baselineCommit,
          evidence: review.event.evidence,
        },
        workItemId: proof.approval.workItemId,
        baselineCommit: proof.approval.baselineCommit,
      })
    )
      return false;
  }
  // §40.4: extended-grammar proof (gate/operation targets, exact citations and
  // hash-verified evidence) is verified against the same admitted facts. The
  // helper is a no-op for historical tasks and evidence-only no-op members.
  admitExtendedCriterionProof(runtime, proof);
  return true;
};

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
    let resolve: Awaited<ReturnType<typeof signedCriterionResolver>>;
    try {
      resolve = await signedCriterionResolver(runtime, approval, closure);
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
      const facts = { approval, history, tasks, runs, runEvents: events, rounds };
      if (!criterionProofIsSufficient(facts, resolve, runtime))
        throw new TypeError("The current signed criterion verification proof is unavailable");
      const decision = deriveAcceptanceDecision({
        ...facts,
        current: true,
        coherent: true,
        mutationConflict: false,
        currentProof: history,
        diagnostic: null,
      });
      if (
        (decision.tag === "NONE" || decision.tag === "HELD") &&
        retainedReviewRequestForCurrentRound(facts) === null &&
        verifiedLegacyFindingsForProof(facts) === null
      )
        throw new TypeError("Exact current independent resolution of a retained finding is unavailable");
    } catch (error) {
      // Preserve unproved infrastructure and typed operational failures (for
      // example a transient evidence read or precondition failure) with their
      // own classification, exactly as explicit settlement does. Only genuine
      // proof loss over sound infrastructure becomes a QA hold; a temporary
      // inability to read evidence is not fabricated candidate-proof loss.
      rethrowUnprovedInfrastructureFailure(runtime, error);
      if (productiveInvocationFailureClassification(error) !== null) throw error;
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
export const acceptanceEffectsDrained = (
  runtime: CoordinatorRuntime,
  identity: ReturnType<typeof requireCurrentAcceptanceIdentity>,
): boolean =>
  runtime.unprovedProcessSettlement === null &&
  !identity.runs.some(
    (run) =>
      runtime.activeProviders.has(run.id) ||
      runtime.activeProviderDrains.has(run.id) ||
      runtime.stageTurnTasks.has(run.id) ||
      runtime.executionGateAborts.has(run.id) ||
      (run.executionTaskId !== null && runtime.executionDrives.has(run.executionTaskId)),
  );

export const prepareCandidateTestCopy = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  command: ReturnType<typeof QaPrepareTestCopyCommandSchema.parse>,
): Promise<string> => {
  const input = QaPrepareTestCopyCommandSchema.parse(command);
  // Snapshot the current Approval, round and every member Run/event before
  // joining the exact completing drives. After their effects drain, the
  // WorkItem guard reproves every fact before any candidate-copy effect.
  const before = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, input.expectedReviewSequence);
  const events = before.runs.flatMap((run) => listRunEvents(runtime, run.id));
  const drives = new Set<Promise<void>>();
  for (const run of before.runs) {
    if (run.executionTaskId === null) continue;
    const drive = runtime.executionDrives.get(run.executionTaskId);
    if (drive !== undefined) drives.add(drive);
  }
  // Never await a drive while holding the mutation exclusion it may need to
  // finalize. The guarded proof below rejects any intervening owner changes.
  if (drives.size > 0) await Promise.all(drives);
  return withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const assertIdentity = () => {
      const current = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, input.expectedReviewSequence);
      if (
        canonicalJson(current) !== canonicalJson(before) ||
        canonicalJson(current.runs.flatMap((run) => listRunEvents(runtime, run.id))) !== canonicalJson(events)
      )
        throw new TypeError("candidate inspection identity changed");
      if (runtime.schedulerStopped || !acceptanceEffectsDrained(runtime, current))
        throw new TypeError("candidate inspection requires drained effects");
    };
    const prove = async () => {
      assertIdentity();
      const proof = await observeCurrentCandidateReview(runtime, workItemId, approvalId, input.expectedReviewSequence);
      assertIdentity();
      const { round } = currentQaRound(proof);
      if (
        round.event.candidateHash !== input.expectedCandidateHash ||
        !candidateTestCopyIsAdmitted(
          before.workItem,
          {
            ...proof,
            current: true,
            coherent: true,
            mutationConflict: false,
            currentProof: proof.history,
            diagnostic: null,
          },
          input.taskId,
          input.candidateEventId,
        )
      )
        throw new TypeError("candidate inspection requires exact current verified member");
      return proof;
    };
    const proof = await prove();
    const member = proof.runEvents.find((event) => event.id === input.candidateEventId);
    if (member?.event.tag !== "CANDIDATE_RECORDED") throw new TypeError("candidate member missing");
    const stateId = member.event.candidateStateEventId;
    const state = proof.runEvents.find((event) => event.id === stateId);
    if (state?.event.tag !== "CANDIDATE_STATE_RECORDED") throw new TypeError("candidate capture missing");
    const copy = await replayTestCopy(
      before.workItem.repositoryRoot,
      proof.approval.baselineCommit,
      loadCandidateCapture(runtime, state),
    );
    try {
      await prove();
      return AbsoluteDirectoryPathSchema.parse(copy);
    } catch (error) {
      discardCandidateTestCopy(copy);
      throw error;
    }
  });
};

export const observeCandidateReviewEvents = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  sequence?: number,
): Promise<readonly CandidateReviewEvent[]> => {
  if (sequence === undefined) return observeCandidateReviewHistory(runtime, workItemId, approvalId);
  const status = getWorkItem(runtime, workItemId).status === "BLOCKED" ? "BLOCKED" : "ACTIVE";
  const proof = await observeCurrentCandidateReview(runtime, workItemId, approvalId, sequence, status);
  const queued = queuedCandidateReviewMember(proof);
  if (queued !== null) await prepareQueuedCandidateReviewContext(runtime, proof, queued);
  return proof.history;
};
