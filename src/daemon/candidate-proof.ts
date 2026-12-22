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
  type OperationClassification,
  type OperationId,
  QaPrepareTestCopyCommandSchema,
  type RunEvent,
  type RunEventId,
  type WorkItemId,
} from "../core/contracts.ts";
import { discardCandidateTestCopy, prepareCandidateTestCopy as replayTestCopy } from "../shell/candidate-workspace.ts";
import {
  aggregateTaskCompletion,
  criterionProofEligibility,
  type CriterionProofEligibility,
  criterionProofIsAdmitted,
} from "../core/execution.ts";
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
  signedManifestForClosure,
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

/** RunEventIds whose evidence was read back and hash-verified by this caller.
 * The core decision consumes this set as its immutable-evidence precondition;
 * an event whose evidence cannot be verified is simply never offered, never
 * silently credited. Infrastructure faults keep their own classification. */
const verifiedProofEvidenceEventIds = (
  runtime: CoordinatorRuntime,
  events: readonly RunEvent[],
): ReadonlySet<RunEventId> => {
  const verified = new Set<RunEventId>();
  for (const event of events) {
    if (!("evidence" in event.event) || event.event.evidence.length === 0) continue;
    try {
      validatePayloadEvidence(runtime, event.runId, event.event);
      verified.add(event.id);
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      if (productiveInvocationFailureClassification(error) === null) throw error;
    }
  }
  return verified;
};

/** Signed operation classifications read from the immutable manifest closure:
 * the only admissible source for the class bound by the core decision. */
const signedOperationClassById = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
): Promise<ReadonlyMap<OperationId, OperationClassification>> => {
  const closure = await verifyApprovalClosureBytes(runtime, approval);
  const { manifest } = await signedManifestForClosure(runtime, approval, closure);
  return new Map<OperationId, OperationClassification>(
    Object.entries(manifest.operations ?? {}).map(([id, operation]) => [id as OperationId, operation.classification]),
  );
};

/** Check the one core decision's flat REVIEW_PASSED citation list: exactly one
 * offered event per distinct bound (kind, id), with no omission, duplicate or
 * extra id. Lineage, offering, ordering, supersession and immutable-evidence
 * eligibility were decided by criterionProofEligibility; only target coverage
 * and the citation-time hash-verified evidence read remain here. The reviewer
 * alone classifies semantics. */
const admitCriterionCitations = (
  runtime: CoordinatorRuntime,
  proof: CandidateProofFacts,
  review: RunEvent,
  decision: Extract<CriterionProofEligibility, { tag: "ELIGIBLE" }>,
): void => {
  const citations = review.event.tag === "REVIEW_PASSED" ? review.event.criterionProofCitations : undefined;
  if (citations === undefined) proofUnavailable("REVIEW_PASSED lacks criterion proof citations for an extended task");
  if (new Set(citations).size !== citations.length) proofUnavailable("duplicate criterion proof citation");
  const covered = new Set<string>();
  for (const id of citations) {
    if (!decision.offeredProofEventIds.has(id))
      proofUnavailable(`unoffered, superseded, future or non-immutable criterion proof citation ${id}`);
    const event = proof.runEvents.find((candidate) => candidate.id === id);
    if (event === undefined) proofUnavailable(`criterion proof citation ${id} is missing`);
    let key: string;
    if (event.event.tag === "GATE_PASSED") {
      key = `GATE:${event.event.gateId}`;
    } else if (event.event.tag === "OPERATION_RESULT" && event.event.result === "EXECUTED") {
      key = `OPERATION:${event.event.operationId}`;
    } else {
      proofUnavailable(`criterion proof citation ${id} is not a gate or executed operation result`);
    }
    if (!decision.boundTargets.has(key)) proofUnavailable(`criterion proof citation ${id} is not a bound target`);
    if (covered.has(key)) proofUnavailable(`duplicate criterion proof citation for target ${key}`);
    covered.add(key);
    if (!("evidence" in event.event) || event.event.evidence.length === 0)
      proofUnavailable(`criterion proof citation ${id} has no immutable evidence`);
    validatePayloadEvidence(runtime, event.runId, event.event);
  }
  for (const key of decision.boundTargets)
    if (!covered.has(key)) proofUnavailable(`missing criterion proof citation for target ${key}`);
};

/** §38 settlement / review admission: consume the single pure core eligibility
 * decision for every current extended member. Historical tasks keep their
 * §38 proof; §40.4 V1 no-op members stay evidence-only with no citation or
 * reanalysis obligation merely because they carry acceptanceRefs. */
export const admitExtendedCriterionProof = async (
  runtime: CoordinatorRuntime,
  proof: CandidateProofFacts,
): Promise<void> => {
  const { members } = currentQaRound(proof);
  const byId = new Map(proof.tasks.map((task) => [task.id, task] as const));
  const extended = members
    .map(([taskId, memberId]) => ({ task: byId.get(taskId), memberId }))
    .filter(
      (entry): entry is { task: ExecutionTask; memberId: RunEventId } =>
        entry.task !== undefined && entry.task.approvalId === proof.approval.id && isExtendedCriterionTask(entry.task),
    );
  if (extended.length === 0) return;
  const operationClassById = await signedOperationClassById(runtime, proof.approval);
  const verifiedEvidenceEventIds = verifiedProofEvidenceEventIds(runtime, proof.runEvents);
  for (const { task, memberId } of extended) {
    const witness = proof.runEvents.find((event) => event.id === memberId);
    if (witness === undefined) proofUnavailable(`current criterion proof member ${memberId} is missing`);
    const memberRun = proof.runs.find((run) => run.id === witness.runId);
    if (memberRun === undefined) proofUnavailable(`current criterion proof member Run ${witness.runId} is missing`);
    const candidateRecorded = witness.event.tag === "CANDIDATE_RECORDED" ? witness.event : null;
    const review: RunEvent | null =
      candidateRecorded === null
        ? null
        : (proof.runEvents.find(
            (event) =>
              event.runId === witness.runId &&
              event.sequence < witness.sequence &&
              event.event.tag === "REVIEW_PASSED" &&
              event.event.minimumChange === "MINIMUM_SUFFICIENT",
          ) ?? null);
    const candidateState: RunEvent | null =
      candidateRecorded === null
        ? null
        : (proof.runEvents.find((event) => event.id === candidateRecorded.candidateStateEventId) ?? null);
    // One pure core decision owns identity, lineage, operation class, request
    // and outcome binding, latest-attempt ordering, supersession and immutable
    // evidence. No daemon re-derivation supplements or overrides it.
    const decision = criterionProofEligibility({
      phase: "RETROSPECTIVE",
      task,
      approval: proof.approval,
      member: { event: witness, run: memberRun },
      reviewerRun: memberRun,
      review,
      candidateState,
      runs: proof.runs,
      events: proof.runEvents,
      candidateReviewEvents: proof.history,
      verifiedEvidenceEventIds,
      operationClassById,
    });
    if (decision.tag === "INELIGIBLE") proofUnavailable(decision.detail);
    // HISTORICAL (§38-only) and NO_OP (evidence-only) carry no citation duty.
    if (decision.tag !== "ELIGIBLE") continue;
    if (review === null) proofUnavailable("candidate member lacks independent review for criterion proof");
    admitCriterionCitations(runtime, proof, review, decision);
  }
};

// §38.1/§38.3: resolve actual signed criteria and verify current member proof
// against the same admitted Approval and Run evidence used for observation,
// settlement and recovery.
const criterionProofIsSufficient = async (
  proof: CandidateProofFacts,
  resolve: Awaited<ReturnType<typeof signedCriterionResolver>>,
  runtime: CoordinatorRuntime,
): Promise<boolean> => {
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
  await admitExtendedCriterionProof(runtime, proof);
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
      if (!(await criterionProofIsSufficient(facts, resolve, runtime)))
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
