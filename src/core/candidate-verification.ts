import { canonicalJson, executionTaskRuns, orderedEvents, validationOrder } from "./canonical.ts";
import {
  type Approval,
  type AuthorityRef,
  type CandidateMembers,
  CandidateMembersSchema,
  type CandidateReviewEvent,
  type CandidateReviewEventId,
  type CandidateReviewEventPayload,
  CandidateReviewEventSchema,
  type ExecutionTask,
  type ExecutionTaskId,
  type OrderHttpError,
  type Run,
  type RunEvent,
  type RunEventId,
  type Sha256,
  type UpstreamReturnStage,
  type WorkItem,
} from "./contracts.ts";
import { qaReviewAssessmentsAreAdmitted } from "./execution.ts";

// P6 §38.1 — exact successful proof and historical candidate reconstruction.
// No shell, provider, clock or digest computation is part of these decisions.
export const requireUnique = <T>(values: readonly T[], reason: string): T => {
  if (values.length !== 1) throw new TypeError(reason);
  return values[0]!;
};

const candidateEventOwner = (
  approval: Approval,
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
  event: RunEvent,
): Readonly<{ task: ExecutionTask; run: Run }> => {
  const run = requireUnique(
    runs.filter((value) => value.id === event.runId),
    "candidate Run missing or ambiguous",
  );
  const task = requireUnique(
    tasks.filter((value) => value.id === run.executionTaskId && value.approvalId === approval.id),
    "candidate must belong to exact signed task",
  );
  if (
    run.workItemId !== approval.workItemId ||
    run.baselineCommit !== approval.baselineCommit ||
    run.stage !== "EXECUTION" ||
    run.status !== "COMPLETED"
  ) {
    throw new TypeError("candidate lacks completed exact signed Run");
  }
  return { task, run };
};

export const admittedCandidateMember = (
  approval: Approval,
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
  events: readonly RunEvent[],
  candidateEventId: RunEventId,
): CandidateMembers[number] => {
  const event = requireUnique(
    events.filter((value) => value.id === candidateEventId),
    "candidate event missing or ambiguous",
  );
  const { task, run } = candidateEventOwner(approval, tasks, runs, event);
  const ownEvents = orderedEvents(
    run,
    events.filter((value) => value.runId === run.id),
  );
  if (event.event.tag === "TASK_ALREADY_SATISFIED") {
    if (
      run.role !== "BUILDER" ||
      run.triggerEventId !== null ||
      run.terminalClassification !== "ALREADY_SATISFIED" ||
      ownEvents.filter((value) => value.event.tag === "TASK_ALREADY_SATISFIED").length !== 1 ||
      ownEvents.some(
        (value) => value.event.tag === "CANDIDATE_STATE_RECORDED" || value.event.tag === "CANDIDATE_RECORDED",
      )
    ) {
      throw new TypeError("no-op member lacks admitted exact builder proof");
    }
    return [task.id, event.id];
  }
  if (
    event.event.tag !== "CANDIDATE_RECORDED" ||
    run.role !== "REVIEWER" ||
    run.terminalClassification !== "CANDIDATE_DONE" ||
    ownEvents.filter((value) => value.event.tag === "CANDIDATE_RECORDED").length !== 1
  ) {
    throw new TypeError("candidate member lacks admitted exact reviewer proof");
  }
  const proof = event.event;
  const state = requireUnique(
    events.filter((value) => value.id === proof.candidateStateEventId),
    "candidate state proof missing",
  );
  const stateOwner = candidateEventOwner(approval, tasks, runs, state);
  if (
    state.event.tag !== "CANDIDATE_STATE_RECORDED" ||
    stateOwner.task.id !== task.id ||
    (stateOwner.run.role !== "BUILDER" && stateOwner.run.role !== "REMEDIATOR") ||
    stateOwner.run.attempt >= run.attempt
  ) {
    throw new TypeError("candidate state has foreign or invalid lineage");
  }
  const trigger = requireUnique(
    events.filter((value) => value.id === run.triggerEventId),
    "candidate reviewer trigger missing",
  );
  if (trigger.id !== state.id) {
    if (
      trigger.event.tag !== "CANDIDATE_RECORDED" ||
      trigger.event.candidateStateEventId !== state.id ||
      candidateEventOwner(approval, tasks, runs, trigger).task.id !== task.id
    ) {
      throw new TypeError("candidate reviewer trigger does not identify replayed state");
    }
    const triggerRun = requireUnique(
      runs.filter((value) => value.id === trigger.runId),
      "candidate trigger Run missing",
    );
    if (triggerRun.attempt >= run.attempt) throw new TypeError("candidate trigger is not an earlier Run");
  }
  const validation = ownEvents.filter(
    (value) => value.event.tag === "VALIDATION_PASSED" || value.event.tag === "VALIDATION_FAILED",
  );
  if (
    validation.length !== validationOrder.length ||
    proof.validationEventIds.length !== validationOrder.length ||
    validation.some(
      (value, index) =>
        value.id !== proof.validationEventIds[index] ||
        value.event.tag !== "VALIDATION_PASSED" ||
        value.event.stage !== validationOrder[index] ||
        value.sequence >= event.sequence,
    )
  ) {
    throw new TypeError("candidate requires exact same-Run ordered V0–V7 proof");
  }
  const reviewPass = requireUnique(
    ownEvents.filter((value) => value.event.tag === "REVIEW_PASSED"),
    "candidate lacks exact independent review",
  );
  if (reviewPass.sequence >= validation[4]?.sequence) throw new TypeError("V4 requires preceding independent review");
  if (reviewPass.event.tag !== "REVIEW_PASSED" || reviewPass.event.minimumChange !== "MINIMUM_SUFFICIENT") {
    throw new TypeError("V6 requires independently reviewed minimum-sufficient change");
  }
  return [task.id, event.id];
};

const orderedCandidateMembers = (members: readonly CandidateMembers[number][]): CandidateMembers =>
  CandidateMembersSchema.parse(
    [...members].sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0)),
  );

export const candidateMembershipCanonicalJson = (approvalId: Approval["id"], members: CandidateMembers): string =>
  canonicalJson([approvalId, CandidateMembersSchema.parse(members)]);

export const orderedCandidateReviewEvents = (
  approvalId: Approval["id"],
  history: readonly CandidateReviewEvent[],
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
  workItem: WorkItem,
  approval: Approval | null,
  expectedApprovalId: Approval["id"],
  expectedReviewSequence: number,
  history: readonly CandidateReviewEvent[],
  runs: readonly Run[],
) => {
  const ordered = orderedCandidateReviewEvents(expectedApprovalId, history);
  if (
    workItem.stage !== "AWAITING_ACCEPTANCE" ||
    workItem.status !== "ACTIVE" ||
    approval === null ||
    approval.id !== expectedApprovalId ||
    approval.workItemId !== workItem.id ||
    ordered.length !== expectedReviewSequence ||
    ordered[0]?.event.tag !== "OPENED" ||
    ordered.some((value) => candidateReviewEventIsTerminal(value.event.tag))
  ) {
    throw new TypeError("current Acceptance identity or review sequence changed");
  }
  if (runs.some((value) => value.status === "RUNNING" || value.status === "WAITING_FOR_INPUT")) {
    throw new TypeError("current Acceptance has an active Run");
  }
  return { approval, history: ordered };
};

// The held QA owner is the same WorkItem/Approval/round with the exact unresolved
// VERIFICATION_HELD. Only its exact VERIFICATION_RESUMED may consume it; stale
// authority or a different hold refuses without a lifecycle effect.
export const admitHeldAcceptanceIdentity = (
  workItem: WorkItem,
  approval: Approval | null,
  expectedApprovalId: Approval["id"],
  expectedReviewSequence: number,
  history: readonly CandidateReviewEvent[],
  runs: readonly Run[],
) => {
  const ordered = orderedCandidateReviewEvents(expectedApprovalId, history);
  if (
    workItem.stage !== "AWAITING_ACCEPTANCE" ||
    workItem.status !== "BLOCKED" ||
    approval === null ||
    approval.id !== expectedApprovalId ||
    approval.workItemId !== workItem.id ||
    ordered.length !== expectedReviewSequence ||
    ordered[0]?.event.tag !== "OPENED" ||
    ordered.some((value) => candidateReviewEventIsTerminal(value.event.tag))
  ) {
    throw new TypeError("held Acceptance identity or review sequence changed");
  }
  const hold = ordered.findLast((value) => value.event.tag === "VERIFICATION_HELD");
  const resumed = ordered.findLast((value) => value.event.tag === "VERIFICATION_RESUMED");
  if (
    hold === undefined ||
    hold.event.tag !== "VERIFICATION_HELD" ||
    (resumed !== undefined && resumed.sequence > hold.sequence)
  )
    throw new TypeError("no unresolved QA verification hold");
  if (runs.some((value) => value.status === "RUNNING" || value.status === "WAITING_FOR_INPUT")) {
    throw new TypeError("held Acceptance has an active Run");
  }
  return { approval, history: ordered, hold };
};

// Pure selectors let the daemon compose the same fold result for queueing and
// hold/resume admission without a second status flag or projection.
export const currentQaReviewRequest = (
  approvalId: Approval["id"],
  history: readonly CandidateReviewEvent[],
  rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>,
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
): CandidateReviewEvent | null => {
  const ordered = orderedCandidateReviewEvents(approvalId, history);
  const review = foldCandidateReview(ordered, rounds, tasks, runs, runEvents);
  return review.request;
};

export const currentVerificationHold = (
  approvalId: Approval["id"],
  history: readonly CandidateReviewEvent[],
  rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>,
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
): CandidateReviewEvent | null => {
  const ordered = orderedCandidateReviewEvents(approvalId, history);
  const review = foldCandidateReview(ordered, rounds, tasks, runs, runEvents);
  return review.hold;
};

// The immutable QA submission selects the exact assessment identities. Older
// coordinator requests have their original self-owned identity; current ones
// bind the retained REPORTs, never a fabricated finding or human SUBMIT.
export const candidateSubmissionFindingIds = (submission: CandidateReviewEvent): readonly CandidateReviewEventId[] => {
  if (submission.event.tag === "SUBMIT") return submission.event.findingIds;
  if (submission.event.tag === "QA_REVIEW_REQUESTED") return submission.event.findingIds ?? [submission.id];
  throw new TypeError("invalid QA submission");
};

// The immutable provider input is selected by submission identity and sequence,
// never by the newest report/retest or a mutable task projection.
export const candidateSubmissionEvents = (
  approvalId: Approval["id"],
  history: readonly CandidateReviewEvent[],
  submissionId: CandidateReviewEventId,
): readonly CandidateReviewEvent[] => {
  const ordered = orderedCandidateReviewEvents(approvalId, history);
  const submission = requireUnique(
    ordered.filter(
      (value) =>
        value.id === submissionId && (value.event.tag === "SUBMIT" || value.event.tag === "QA_REVIEW_REQUESTED"),
    ),
    "QA submission missing or ambiguous",
  );
  if (submission.event.tag === "QA_REVIEW_REQUESTED" && submission.event.findingIds === undefined) return [submission];
  const prior = ordered.filter((value) => value.sequence < submission.sequence);
  const taskIds = new Set<ExecutionTaskId>();
  const input = [submission];
  for (const findingId of candidateSubmissionFindingIds(submission)) {
    const report = requireUnique(
      prior.filter((value) => value.id === findingId && value.event.tag === "REPORT"),
      "submission report missing",
    );
    if (report.event.tag !== "REPORT") throw new TypeError("invalid QA report");
    taskIds.add(report.event.taskId);
    input.push(report);
    const retest = prior.findLast(
      (value) =>
        value.sequence > report.sequence && value.event.tag === "RETEST_FAILED" && value.event.findingId === findingId,
    );
    if (retest !== undefined) input.push(retest);
  }
  if (taskIds.size !== 1 || (submission.event.tag === "QA_REVIEW_REQUESTED" && !taskIds.has(submission.event.taskId)))
    throw new TypeError("submission must own one task");
  return input;
};

export const linkedSubmission = (
  run: Run,
  runs: readonly Run[],
  events: readonly RunEvent[],
  history: readonly CandidateReviewEvent[],
): CandidateReviewEventId | null => {
  const visited = new Set<Run["id"]>();
  let cursor = run;
  for (;;) {
    if (visited.has(cursor.id)) throw new TypeError("cyclic QA Run lineage");
    visited.add(cursor.id);
    const direct = history.filter((value) => value.event.tag === "REVIEW_STARTED" && value.event.runId === cursor.id);
    if (direct.length > 0) {
      const entry = requireUnique(direct, "duplicate QA Run admission");
      if (entry.event.tag !== "REVIEW_STARTED") throw new TypeError("invalid QA Run admission");
      return entry.event.submissionId;
    }
    if (cursor.triggerEventId === null) return null;
    const trigger = requireUnique(
      events.filter((value) => value.id === cursor.triggerEventId),
      "QA lineage trigger missing",
    );
    const previous = requireUnique(
      runs.filter((value) => value.id === trigger.runId),
      "QA lineage Run missing",
    );
    if (
      previous.executionTaskId !== run.executionTaskId ||
      previous.workItemId !== run.workItemId ||
      previous.baselineCommit !== run.baselineCommit ||
      previous.attempt >= cursor.attempt
    ) {
      throw new TypeError("QA lineage must follow earlier exact task Run");
    }
    cursor = previous;
  }
};

const originalExecutionMembers = (
  approval: Approval,
  signedTasks: readonly ExecutionTask[],
  runs: readonly Run[],
  events: readonly RunEvent[],
  history: readonly CandidateReviewEvent[],
): CandidateMembers => {
  if (
    signedTasks.length === 0 ||
    signedTasks.some((task) => task.approvalId !== approval.id) ||
    new Set(signedTasks.map((task) => task.id)).size !== signedTasks.length
  )
    throw new TypeError("exact signed candidate tasks required");
  const originals = signedTasks.map((task) => {
    const taskRuns = executionTaskRuns(task.id, runs);
    const original = requireUnique(
      events.filter((event) => {
        if (event.event.tag !== "TASK_ALREADY_SATISFIED" && event.event.tag !== "CANDIDATE_RECORDED") return false;
        const run = taskRuns.find((value) => value.id === event.runId);
        return run !== undefined && run.status === "COMPLETED" && linkedSubmission(run, runs, events, history) === null;
      }),
      "original signed candidate member missing or ambiguous",
    );
    return admittedCandidateMember(approval, signedTasks, runs, events, original.id);
  });
  return orderedCandidateMembers(originals);
};

export const initialCandidateMembers = (
  approval: Approval,
  signedTasks: readonly ExecutionTask[],
  runs: readonly Run[],
  events: readonly RunEvent[],
  history: readonly CandidateReviewEvent[],
): CandidateMembers => {
  const originals = originalExecutionMembers(approval, signedTasks, runs, events, history);
  if (
    originals.every(
      ([, eventId]) => events.find((event) => event.id === eventId)?.event.tag === "TASK_ALREADY_SATISFIED",
    )
  ) {
    throw new TypeError("all-no-op execution cannot open Acceptance");
  }
  return originals;
};

// The caller hashes the canonical JSON with the existing shell adapter,
// then supplies those exact round hashes to the separate pure comparison.
export const reconstructCandidateRounds = (
  approval: Approval,
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
  events: readonly RunEvent[],
  history: readonly CandidateReviewEvent[],
): ReadonlyMap<CandidateReviewEventId, CandidateMembers> => {
  const ordered = orderedCandidateReviewEvents(approval.id, history);
  const signedTasks = tasks.filter((task) => task.approvalId === approval.id);
  if (signedTasks.length === 0 || new Set(signedTasks.map((task) => task.id)).size !== signedTasks.length) {
    throw new TypeError("exact signed candidate tasks required");
  }
  const opened = ordered[0];
  if (opened?.event.tag !== "OPENED" || ordered.filter((value) => value.event.tag === "OPENED").length !== 1) {
    throw new TypeError("candidate review requires exactly one initial OPENED event");
  }
  let members = initialCandidateMembers(approval, signedTasks, runs, events, ordered);
  const rounds = new Map<CandidateReviewEventId, CandidateMembers>([[opened.id, members]]);
  for (const entry of ordered) {
    if (entry.event.tag !== "REVIEW_COMPLETED") continue;
    const completion = entry.event;
    const submission = requireUnique(
      ordered.filter(
        (value) =>
          value.id === completion.submissionId &&
          value.sequence < entry.sequence &&
          (value.event.tag === "SUBMIT" || value.event.tag === "QA_REVIEW_REQUESTED"),
      ),
      "QA completion lacks prior exact submission or coordinator request",
    );
    if (submission.event.tag !== "SUBMIT" && submission.event.tag !== "QA_REVIEW_REQUESTED")
      throw new TypeError("invalid QA submission");
    const taskIds =
      submission.event.tag === "SUBMIT"
        ? new Set(
            candidateSubmissionEvents(approval.id, ordered, submission.id).flatMap((value) =>
              value.event.tag === "REPORT" ? [value.event.taskId] : [],
            ),
          )
        : new Set([submission.event.taskId]);
    const replacement = admittedCandidateMember(approval, signedTasks, runs, events, completion.candidateEventId);
    const replacementEvent = requireUnique(
      events.filter((event) => event.id === replacement[1]),
      "replacement candidate missing",
    );
    const replacementRun = requireUnique(
      runs.filter((run) => run.id === replacementEvent.runId),
      "replacement Run missing",
    );
    if (
      !taskIds.has(replacement[0]) ||
      replacementEvent.event.tag !== "CANDIDATE_RECORDED" ||
      linkedSubmission(
        replacementRun,
        runs,
        events,
        ordered.filter((value) => value.sequence < entry.sequence),
      ) !== submission.id ||
      !members.some((member) => member[0] === replacement[0] && member[1] !== replacement[1])
    ) {
      throw new TypeError("replacement is not the exact successful submitted-task candidate");
    }
    members = orderedCandidateMembers(members.map((member) => (member[0] === replacement[0] ? replacement : member)));
    rounds.set(entry.id, members);
  }
  return rounds;
};

export const verifyCandidateRoundHashes = (
  history: readonly CandidateReviewEvent[],
  verified: ReadonlyMap<CandidateReviewEventId, Sha256>,
): void => {
  const rounds = history.filter((value) => value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED");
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
  | Readonly<{ tag: "REANALYSE_NO_OP"; findingIds: readonly CandidateReviewEventId[] }>;

type FindingDisposition = "OPEN" | "RETEST_REQUIRED" | "RETEST_FAILED" | "DISPOSED";

export const candidateEvidenceLineage = (
  member: RunEvent,
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
): ReadonlySet<Run["id"]> => {
  const seen = new Set<Run["id"]>();
  let cursor = requireUnique(
    runs.filter((run) => run.id === member.runId),
    "member Run missing",
  );
  const taskId = cursor.executionTaskId;
  const workItemId = cursor.workItemId;
  for (;;) {
    if (seen.has(cursor.id)) throw new TypeError("cyclic candidate evidence lineage");
    seen.add(cursor.id);
    if (cursor.triggerEventId === null) return seen;
    const triggerId = cursor.triggerEventId;
    const trigger = requireUnique(
      runEvents.filter((event) => event.id === triggerId),
      "candidate lineage trigger missing",
    );
    const prior = requireUnique(
      runs.filter((run) => run.id === trigger.runId),
      "candidate lineage Run missing",
    );
    if (
      prior.executionTaskId !== taskId ||
      prior.workItemId !== workItemId ||
      prior.baselineCommit !== cursor.baselineCommit ||
      prior.attempt >= cursor.attempt
    )
      throw new TypeError("foreign candidate evidence lineage");
    cursor = prior;
  }
};

// P6 §38.2: the single terminal append classification shared by the pure review
// fold and the SQLite writer. A terminal ACCEPT/VERIFIED/REANALYSIS_REQUESTED
// closes that Approval stream; VERIFICATION_HELD is deliberately not terminal
// because its exact VERIFICATION_RESUMED must still be admitted.
export const candidateReviewEventIsTerminal = (tag: CandidateReviewEvent["event"]["tag"]): boolean =>
  tag === "ACCEPT" || tag === "VERIFIED" || tag === "REANALYSIS_REQUESTED";

const reviewRoundBefore = (history: readonly CandidateReviewEvent[], sequence: number): CandidateReviewEventId | null =>
  history
    .filter(
      (value) => value.sequence < sequence && (value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED"),
    )
    .at(-1)?.id ?? null;

const foldCandidateReview = (
  history: readonly CandidateReviewEvent[],
  rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>,
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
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
    return (
      (state === "OPEN" || state === "RETEST_REQUIRED" || state === "RETEST_FAILED") &&
      (!submitted.has(id) || latestIndependentSupport.get(id) === true)
    );
  };
  const currentMember = (taskId: ExecutionTaskId): RunEvent => {
    const member = members?.find((value) => value[0] === taskId);
    if (member === undefined) throw new TypeError("exact current member missing");
    return requireUnique(
      runEvents.filter((event) => event.id === member[1]),
      "current member proof missing",
    );
  };
  const requireEvidence = (taskId: ExecutionTaskId, ids: readonly RunEventId[]): void => {
    const allowed = candidateEvidenceLineage(currentMember(taskId), runs, runEvents);
    for (const id of ids) {
      const evidence = requireUnique(
        runEvents.filter((event) => event.id === id),
        "reported evidence event missing",
      );
      if (!allowed.has(evidence.runId)) throw new TypeError("reported evidence outside exact candidate lineage");
    }
  };
  // One queued correction at a time, with exact immutable assessment identities.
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
      return { id: request.id, taskId: request.event.taskId, findingIds: candidateSubmissionFindingIds(request) };
    }
    return null;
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
    if (
      "candidateHash" in event &&
      event.tag !== "REVIEW_COMPLETED" &&
      !(event.tag === "REANALYSIS_REQUESTED" && event.reason === "CANDIDATE_PROOF_UNAVAILABLE") &&
      event.candidateHash !== currentHash
    )
      throw new TypeError("review event has stale candidate identity");
    const pending = queued();
    if (
      pending !== null &&
      event.tag !== "REVIEW_STARTED" &&
      event.tag !== "REVIEW_COMPLETED" &&
      !(event.tag === "REANALYSIS_REQUESTED" && event.reason === "CANDIDATE_PROOF_UNAVAILABLE")
    ) {
      throw new TypeError("queued correction excludes ordinary QA decisions");
    }
    switch (event.tag) {
      case "REPORT": {
        const task = requireUnique(
          tasks.filter((value) => value.id === event.taskId && value.approvalId === entry.approvalId),
          "foreign report task",
        );
        if (
          !members.some(([taskId, eventId]) => taskId === event.taskId && eventId === event.candidateEventId) ||
          !event.acceptanceRefs.every((ref) => task.acceptanceRefs.includes(ref))
        )
          throw new TypeError("report lacks current signed member or criteria");
        requireEvidence(event.taskId, event.evidence);
        reports.set(entry.id, event);
        findings.set(entry.id, "OPEN");
        break;
      }
      case "SUBMIT": {
        const selected = event.findingIds.map((id) => {
          const report = reports.get(id);
          if (report === undefined || (findings.get(id) !== "OPEN" && findings.get(id) !== "RETEST_FAILED"))
            throw new TypeError("finding is not submittable");
          return report.taskId;
        });
        if (
          new Set(selected).size !== 1 ||
          selected[0] === undefined ||
          currentMember(selected[0]).event.tag !== "CANDIDATE_RECORDED"
        )
          throw new TypeError("submission requires one candidate-producing task");
        for (const id of event.findingIds) {
          submitted.add(id);
          latestIndependentSupport.delete(id);
        }
        startedRuns.clear();
        submission = entry;
        break;
      }
      case "REVIEW_STARTED": {
        if (
          pending === null ||
          event.submissionId !== pending.id ||
          pending.taskId === undefined ||
          startedRuns.has(event.runId)
        )
          throw new TypeError("QA Run starts without exact queued submission");
        const run = requireUnique(
          runs.filter((value) => value.id === event.runId),
          "QA admitted Run missing",
        );
        const member = currentMember(pending.taskId);
        const priorRun = requireUnique(
          runs.filter((value) => value.id === member.runId),
          "QA member Run missing",
        );
        if (
          run.role !== "REVIEWER" ||
          run.executionTaskId !== pending.taskId ||
          run.triggerEventId !== member.id ||
          run.workItemId !== priorRun.workItemId ||
          run.baselineCommit !== priorRun.baselineCommit ||
          run.attempt <= priorRun.attempt
        ) {
          throw new TypeError("QA admission must replay exact current member");
        }
        startedRuns.add(run.id);
        break;
      }
      case "REVIEW_COMPLETED": {
        const replacement = rounds.get(entry.id);
        if (
          pending === null ||
          event.submissionId !== pending.id ||
          replacement === undefined ||
          startedRuns.size === 0
        )
          throw new TypeError("completion without exact submission and membership");
        const changed = replacement.filter(
          (member) => !members?.some((prior) => prior[0] === member[0] && prior[1] === member[1]),
        );
        if (changed.length !== 1 || changed[0]?.[1] !== event.candidateEventId)
          throw new TypeError("completion must replace exactly one task member");
        const completed = requireUnique(
          runEvents.filter((value) => value.id === event.candidateEventId),
          "completed QA candidate missing",
        );
        const completedRun = requireUnique(
          runs.filter((value) => value.id === completed.runId),
          "completed QA Run missing",
        );
        if (
          linkedSubmission(
            completedRun,
            runs,
            runEvents,
            history.filter((value) => value.sequence < entry.sequence),
          ) !== event.submissionId
        )
          throw new TypeError("completed QA candidate outside exact submission lineage");
        const review = requireUnique(
          runEvents.filter((value) => value.runId === completed.runId && value.event.tag === "REVIEW_PASSED"),
          "successful QA review assessment missing",
        );
        const reviewPayload = review.event;
        if (
          reviewPayload.tag !== "REVIEW_PASSED" ||
          reviewPayload.qaAssessments === undefined ||
          reviewPayload.qaAssessments.length !== pending.findingIds.length ||
          !pending.findingIds.every((id) => reviewPayload.qaAssessments?.some((value) => value.findingId === id)) ||
          reviewPayload.qaAssessments.some(
            (value) => value.verdict !== "SATISFIED" && value.verdict !== "NOT_REPRODUCED",
          )
        )
          throw new TypeError("successful QA review requires exact submitted finding assessments");
        const assessments = reviewPayload.qaAssessments;
        // A coordinator request is an independently evidenced issue: its single
        // assessment must carry evidence; retained SUBMIT assessments keep the
        // original historical rule.
        if (request?.event.tag === "QA_REVIEW_REQUESTED" && assessments.some((value) => value.evidence.length === 0))
          throw new TypeError("coordinator QA request lacks independent assessment evidence");
        for (const assessment of assessments)
          latestIndependentSupport.set(assessment.findingId, assessment.evidence.length > 0);
        for (const [id, report] of reports) {
          if (report.taskId === changed[0]?.[0] && (pending.findingIds.includes(id) || findings.get(id) === "DISPOSED"))
            findings.set(id, "RETEST_REQUIRED");
        }
        members = replacement;
        currentHash = event.candidateHash;
        submission = null;
        request = null;
        break;
      }
      case "RETEST_FAILED": {
        const report = reports.get(event.findingId);
        if (report === undefined || findings.get(event.findingId) !== "RETEST_REQUIRED")
          throw new TypeError("failed retest requires reviewed current member");
        requireEvidence(report.taskId, event.evidence);
        latestIndependentSupport.delete(event.findingId);
        findings.set(event.findingId, "RETEST_FAILED");
        break;
      }
      case "DISPOSITION": {
        const state = findings.get(event.findingId);
        if (
          event.outcome === "RESOLVED"
            ? state !== "RETEST_REQUIRED"
            : state !== "OPEN" && state !== "RETEST_REQUIRED" && state !== "RETEST_FAILED"
        ) {
          throw new TypeError("finding disposition is not admitted");
        }
        if (event.outcome === "WITHDRAWN" && !withdrawalIsAdmitted(event.findingId)) {
          throw new TypeError("post-submission withdrawal requires independent supporting evidence");
        }
        findings.set(event.findingId, "DISPOSED");
        break;
      }
      case "QA_REVIEW_REQUESTED": {
        if (request !== null || submission !== null || hold !== null)
          throw new TypeError("only one current QA correction request is admitted");
        if (
          entry.actor !== null ||
          reviewRoundBefore(history, entry.sequence) !== event.roundEventId ||
          event.candidateHash !== currentHash
        )
          throw new TypeError("QA request does not bind the exact current round and hash");
        const member = members.find((value) => value[0] === event.taskId);
        if (member === undefined || member[1] !== event.candidateEventId)
          throw new TypeError("QA request lacks the exact current member");
        const task = requireUnique(
          tasks.filter((value) => value.id === event.taskId && value.approvalId === entry.approvalId),
          "QA request task is not a signed Approval member",
        );
        if (
          event.acceptanceRefs.length === 0 ||
          new Set(event.acceptanceRefs).size !== event.acceptanceRefs.length ||
          !event.acceptanceRefs.every((ref) => task.acceptanceRefs.includes(ref)) ||
          event.evidence.length === 0 ||
          new Set(event.evidence).size !== event.evidence.length ||
          event.rationale.trim().length === 0
        )
          throw new TypeError("QA request needs exact signed criteria and supporting evidence");
        requireEvidence(event.taskId, event.evidence);
        if (currentMember(event.taskId).event.tag !== "CANDIDATE_RECORDED")
          throw new TypeError("QA replay requires a candidate-producing member");
        if (event.findingIds !== undefined) {
          const prior = history.filter((value) => value.sequence < entry.sequence);
          const expected = retainedReviewInput(task, currentMember(event.taskId), prior, runs, runEvents);
          if (
            expected === null ||
            canonicalJson(event.findingIds) !== canonicalJson(expected.findingIds) ||
            canonicalJson(event.acceptanceRefs) !== canonicalJson(expected.acceptanceRefs) ||
            canonicalJson(event.evidence) !== canonicalJson(expected.evidence)
          )
            throw new TypeError("QA request lacks exact unresolved retained finding input");
          for (const id of event.findingIds) {
            submitted.add(id);
            latestIndependentSupport.delete(id);
          }
        }
        startedRuns.clear();
        request = entry;
        break;
      }
      case "VERIFICATION_HELD": {
        if (entry.actor !== null || hold !== null || request !== null || submission !== null)
          throw new TypeError("QA hold requires no current hold or active correction");
        if (
          reviewRoundBefore(history, entry.sequence) !== event.roundEventId ||
          event.candidateHash !== currentHash ||
          event.detail.trim().length === 0
        )
          throw new TypeError("QA hold does not bind the exact current round, hash and cause detail");
        hold = entry;
        break;
      }
      case "VERIFICATION_RESUMED": {
        const heldEntry = hold;
        const held = heldEntry?.event;
        if (
          entry.actor !== null ||
          heldEntry === null ||
          held === undefined ||
          held.tag !== "VERIFICATION_HELD" ||
          event.holdEventId !== heldEntry.id ||
          request !== null ||
          submission !== null
        )
          throw new TypeError("QA resume does not consume the exact unresolved hold");
        if (
          reviewRoundBefore(history, entry.sequence) !== event.roundEventId ||
          event.candidateHash !== currentHash ||
          held.roundEventId !== event.roundEventId ||
          held.candidateHash !== event.candidateHash
        )
          throw new TypeError("QA resume does not bind the exact held round and hash");
        hold = null;
        break;
      }
      case "VERIFIED": {
        if (entry.actor !== null || hold !== null || request !== null || submission !== null)
          throw new TypeError("verification requires no hold, queued correction or unresolved submission");
        if (
          reviewRoundBefore(history, entry.sequence) !== event.roundEventId ||
          event.candidateHash !== currentHash ||
          canonicalJson(event.candidateMembers) !== canonicalJson(members)
        )
          throw new TypeError("verification lacks the exact current round, hash and full membership");
        const reportIds = [...reports.keys()];
        const bindings = event.resolvedLegacyFindings;
        if (
          bindings.length !== reportIds.length ||
          new Set(bindings.map((value) => value.findingId)).size !== bindings.length ||
          !reportIds.every((id) => bindings.some((value) => value.findingId === id))
        )
          throw new TypeError("verification requires one exact assessment per retained finding");
        for (const binding of bindings) {
          const report = reports.get(binding.findingId);
          const member = members.find(([taskId]) => taskId === report?.taskId);
          const witness = runEvents.find((value) => value.id === member?.[1]);
          const assessment =
            witness === undefined
              ? null
              : retainedAssessment(
                  binding.findingId,
                  witness,
                  history.filter((value) => value.sequence < entry.sequence),
                  runs,
                  runEvents,
                );
          if (assessment?.id !== binding.assessmentEventId)
            throw new TypeError("retained finding lacks independent positive verification of the exact current member");
          findings.set(binding.findingId, "DISPOSED");
        }
        break;
      }
      case "REANALYSIS_REQUESTED":
        if (event.reason === "NO_OP_CHALLENGE") {
          const unresolvedNoOps = [...reports]
            .filter(
              ([id, report]) =>
                findings.get(id) !== "DISPOSED" && currentMember(report.taskId).event.tag === "TASK_ALREADY_SATISFIED",
            )
            .map(([id]) => id);
          if (
            unresolvedNoOps.length !== event.findingIds.length ||
            !unresolvedNoOps.every((id) => event.findingIds.includes(id))
          )
            throw new TypeError("no-op return requires exact unresolved no-op finding set");
        }
        break;
      case "ACCEPT":
        if (
          entry.actor === null ||
          [...findings.values()].some((value) => value !== "DISPOSED") ||
          canonicalJson(event.candidateMembers) !== canonicalJson(members)
        ) {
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
  approval: Approval,
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
  events: readonly RunEvent[],
  history: readonly CandidateReviewEvent[],
): CandidateMembers => {
  const signedTasks = tasks.filter((task) => task.approvalId === approval.id);
  if (
    signedTasks.length === 0 ||
    signedTasks.some((task) => task.state !== "CANDIDATE_DONE" && task.state !== "ALREADY_SATISFIED")
  ) {
    throw new TypeError("terminal execution requires successful signed tasks");
  }
  const allNoOp = signedTasks.every((task) => task.state === "ALREADY_SATISFIED");
  let members: CandidateMembers;
  if (history.length === 0) {
    members = originalExecutionMembers(approval, signedTasks, runs, events, history);
  } else {
    if (allNoOp) throw new TypeError("all-no-op execution cannot have Acceptance history");
    const rounds = reconstructCandidateRounds(approval, signedTasks, runs, events, history);
    const review = foldCandidateReview(history, rounds, signedTasks, runs, events);
    const final = history.at(-1);
    if (
      final === undefined ||
      !review.terminal ||
      review.submission !== null ||
      review.request !== null ||
      review.hold !== null
    )
      throw new TypeError("final candidate verification missing");
    if (final.event.tag === "ACCEPT") {
      // Retained historical human event: original attribution is immutable.
      if (final.actor === null) throw new TypeError("historical acceptance requires a human actor");
    } else if (final.event.tag === "VERIFIED") {
      if (final.actor !== null) throw new TypeError("verification is coordinator-only");
      const lastRound = history
        .filter((value) => value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED")
        .at(-1);
      if (
        lastRound === undefined ||
        (lastRound.event.tag !== "OPENED" && lastRound.event.tag !== "REVIEW_COMPLETED") ||
        lastRound.id !== final.event.roundEventId ||
        lastRound.event.candidateHash !== final.event.candidateHash ||
        canonicalJson(final.event.candidateMembers) !== canonicalJson(rounds.get(lastRound.id))
      )
        throw new TypeError("verification does not bind the exact final round and membership");
    } else {
      throw new TypeError("final candidate verification missing");
    }
    members = final.event.candidateMembers;
  }
  for (const [taskId, id] of members) {
    const task = requireUnique(
      signedTasks.filter((value) => value.id === taskId),
      "terminal signed task missing",
    );
    const member = requireUnique(
      events.filter((value) => value.id === id),
      "terminal member missing",
    );
    if (
      (task.state === "ALREADY_SATISFIED" && member.event.tag !== "TASK_ALREADY_SATISFIED") ||
      (task.state === "CANDIDATE_DONE" && member.event.tag !== "CANDIDATE_RECORDED")
    ) {
      throw new TypeError("terminal member contradicts persisted task state");
    }
  }
  return members;
};

export const candidateFindingDispositions = (
  history: readonly CandidateReviewEvent[],
  rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>,
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
): ReadonlyMap<CandidateReviewEventId, FindingDisposition> =>
  foldCandidateReview(history, rounds, tasks, runs, runEvents).findings;

// Read-only finding meaning from the same admitted review fold. The pending
// submission owns only its exact selected reports; disposed outcomes retain
// their explicit human meaning until the fold reopens them for retest.
export const candidateFindingReviewStates = (
  history: readonly CandidateReviewEvent[],
  rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>,
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
): ReadonlyMap<
  CandidateReviewEventId,
  Exclude<FindingDisposition, "DISPOSED"> | "RESOLVED" | "WITHDRAWN" | "QUEUED" | "CORRECTION_IN_PROGRESS"
> => {
  const review = foldCandidateReview(history, rounds, tasks, runs, runEvents);
  const submission = review.submission;
  const pending = submission?.event.tag === "SUBMIT" ? submission.event.findingIds : [];
  const started =
    submission !== null &&
    history.some((entry) => entry.event.tag === "REVIEW_STARTED" && entry.event.submissionId === submission.id);
  return new Map(
    [...review.findings].map(([id, state]) => {
      if (pending.includes(id)) return [id, started ? "CORRECTION_IN_PROGRESS" : "QUEUED"] as const;
      if (state !== "DISPOSED") return [id, state] as const;
      const terminal = history.at(-1)?.event;
      if (terminal?.tag === "VERIFIED" && terminal.resolvedLegacyFindings.some((binding) => binding.findingId === id))
        return [id, "RESOLVED"] as const;
      const disposition = history.findLast(
        (entry) => entry.event.tag === "DISPOSITION" && entry.event.findingId === id,
      );
      if (disposition?.event.tag !== "DISPOSITION")
        throw new TypeError("disposed finding lacks exact human disposition");
      return [id, disposition.event.outcome] as const;
    }),
  );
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
  if (
    !input.current ||
    !input.coherent ||
    input.mutationConflict ||
    input.approval === null ||
    input.diagnostic !== null
  )
    return null;
  const history = orderedCandidateReviewEvents(input.approval.id, input.history);
  if (!candidateReviewProofMatchesHistory(history, input.currentProof)) return null;
  const review = foldCandidateReview(history, input.rounds, input.tasks, input.runs, input.runEvents);
  return review.terminal ? null : { history, ...review };
};

/** Inspection is subordinate to exact current independently proved membership,
 * never a QA decision or a prerequisite for settlement. */
export const candidateTestCopyIsAdmitted = (
  workItem: Pick<WorkItem, "id" | "stage" | "status">,
  input: AcceptanceDecisionInput,
  taskId: ExecutionTaskId,
  candidateEventId: RunEventId,
): boolean => {
  if (
    workItem.stage !== "AWAITING_ACCEPTANCE" ||
    workItem.status !== "ACTIVE" ||
    input.approval?.workItemId !== workItem.id
  )
    return false;
  const review = currentAcceptanceReview(input);
  if (
    review === null ||
    review.hold !== null ||
    review.request !== null ||
    review.submission !== null ||
    input.runs.some(
      (run) => run.workItemId === workItem.id && (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT"),
    )
  )
    return false;
  return (
    review.members?.some(([id, eventId]) => id === taskId && eventId === candidateEventId) === true &&
    input.tasks.some(
      (task) => task.id === taskId && task.approvalId === input.approval?.id && task.state === "CANDIDATE_DONE",
    ) &&
    input.runEvents.some((event) => event.id === candidateEventId && event.event.tag === "CANDIDATE_RECORDED")
  );
};

// CL-R06: REPORT/SUBMIT/RETEST/WITHDRAW/ACCEPT are retained historical event
// meanings only. They have no current human QA ingress; no ordinary QA/candidate
// acceptance action predicate exists in the current flow.

// The observation is supplied by the existing typed HTTP/authority boundary.
// History alone never grants a current operator action.
export const deriveAcceptanceDecision = (input: AcceptanceDecisionInput): AcceptanceDecision => {
  if (!input.current || !input.coherent || input.mutationConflict || input.approval === null) return { tag: "NONE" };
  const error = input.diagnostic;
  if (error !== null) {
    if (
      error.code === "SOURCE_AUTHORITY_STALE" ||
      (error.code === "WORK_ITEM_SOURCE_CONFLICT" && error.sourceDiagnostic !== null)
    )
      return { tag: "RECONCILE_SOURCE" };
    if (error.code === "STALE_AUTHORITY" && error.staleAuthorityOwner !== null)
      return { tag: "RECONCILE_AUTHORITY", owner: error.staleAuthorityOwner };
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
  const unresolved = history.flatMap((entry) =>
    entry.event.tag === "REPORT" && findings.get(entry.id) !== "DISPOSED" ? [entry] : [],
  );
  const noOps = unresolved.filter((entry) => {
    const event = entry.event;
    if (event.tag !== "REPORT") return false;
    const memberId = review.members?.find((member) => member[0] === event.taskId)?.[1];
    return input.runEvents.some((value) => value.id === memberId && value.event.tag === "TASK_ALREADY_SATISFIED");
  });
  if (noOps.length > 0) return { tag: "REANALYSE_NO_OP", findingIds: noOps.map((entry) => entry.id) };
  // Retained OPEN/RETEST findings are drained under their original human event
  // law, not by a new ordinary QA command. Current settlement is coordinator-
  // owned VERIFIED / VERIFICATION_HELD / QA_REVIEW_REQUESTED only.
  void findings;
  return { tag: "NONE" };
};

// Exact canonical facts supplying the current QA proof. Callers pass the
// already-observed Approval history, rounds, tasks, Runs and RunEvents; no
// daemon proof-object type is imported into the functional core.
export type CandidateProofFacts = Readonly<{
  approval: Approval;
  history: readonly CandidateReviewEvent[];
  rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>;
  tasks: readonly ExecutionTask[];
  runs: readonly Run[];
  runEvents: readonly RunEvent[];
}>;

type QaRoundEvent = Readonly<
  Omit<CandidateReviewEvent, "event"> & {
    event: Extract<CandidateReviewEvent["event"], { tag: "OPENED" | "REVIEW_COMPLETED" }>;
  }
>;

export const currentQaRound = (
  proof: CandidateProofFacts,
): Readonly<{
  round: QaRoundEvent;
  members: CandidateMembers;
}> => {
  const round = proof.history.findLast(
    (value) => value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED",
  );
  const roundEvent = round?.event;
  if (
    round === undefined ||
    roundEvent === undefined ||
    (roundEvent.tag !== "OPENED" && roundEvent.tag !== "REVIEW_COMPLETED")
  )
    throw new TypeError("current QA round missing");
  const members = proof.rounds.get(round.id);
  if (members === undefined) throw new TypeError("current QA membership missing");
  return { round: { ...round, event: roundEvent }, members };
};

type FindingAssessment = NonNullable<Extract<RunEvent["event"], { tag: "REVIEW_PASSED" }>["qaAssessments"]>[number];

const boundFindingAssessment = (
  findingId: CandidateReviewEventId,
  reviewer: Run,
  history: readonly CandidateReviewEvent[],
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
): Readonly<{ event: RunEvent; assessment: FindingAssessment }> | null => {
  if (reviewer.role !== "REVIEWER" || reviewer.status !== "COMPLETED") return null;
  const submissionId = linkedSubmission(reviewer, runs, runEvents, history);
  const submission = history.find((value) => value.id === submissionId);
  if (submission === undefined || !candidateSubmissionFindingIds(submission).includes(findingId)) return null;
  const review = runEvents.filter(
    (value) =>
      value.runId === reviewer.id && (value.event.tag === "REVIEW_PASSED" || value.event.tag === "REVIEW_FAILED"),
  );
  const event = review[0];
  if (
    review.length !== 1 ||
    event === undefined ||
    (event.event.tag !== "REVIEW_PASSED" && event.event.tag !== "REVIEW_FAILED") ||
    !qaReviewAssessmentsAreAdmitted(event.event, candidateSubmissionFindingIds(submission))
  )
    return null;
  const assessment = event.event.qaAssessments?.find((value) => value.findingId === findingId);
  return assessment === undefined ? null : { event, assessment };
};

// A retained finding is resolved only by a positive assessment on the exact
// successful current reviewer, causally admitted for that finding.
const retainedAssessment = (
  findingId: CandidateReviewEventId,
  member: RunEvent,
  history: readonly CandidateReviewEvent[],
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
): RunEvent | null => {
  if (member.event.tag !== "CANDIDATE_RECORDED") return null;
  const reviewer = runs.find((run) => run.id === member.runId);
  if (reviewer === undefined) return null;
  const bound = boundFindingAssessment(findingId, reviewer, history, runs, runEvents);
  return bound !== null &&
    bound.event.event.tag === "REVIEW_PASSED" &&
    bound.event.sequence < member.sequence &&
    bound.assessment.evidence.length > 0 &&
    (bound.assessment.verdict === "SATISFIED" || bound.assessment.verdict === "NOT_REPRODUCED")
    ? bound.event
    : null;
};

/** Read one retained finding's exact current-member QA assessment, including a
 * failed review while its immutable submission is still pending. */
export const retainedFindingAssessmentForProof = (
  proof: CandidateProofFacts,
  findingId: CandidateReviewEventId,
): Readonly<{ assessmentEventId: RunEventId; assessment: FindingAssessment }> | null => {
  const history = orderedCandidateReviewEvents(proof.approval.id, proof.history);
  const report = history.find((entry) => entry.id === findingId && entry.event.tag === "REPORT");
  if (report?.event.tag !== "REPORT") return null;
  const reportTaskId = report.event.taskId;
  const { round, members } = currentQaRound({ ...proof, history });
  const task = proof.tasks.find((entry) => entry.id === reportTaskId && entry.approvalId === proof.approval.id);
  const memberId = members.find(([id]) => id === task?.id)?.[1];
  const member = proof.runEvents.find((entry) => entry.id === memberId);
  if (task === undefined || member?.event.tag !== "CANDIDATE_RECORDED") return null;
  const pending = history.findLast(
    (entry) =>
      entry.sequence > round.sequence && (entry.event.tag === "SUBMIT" || entry.event.tag === "QA_REVIEW_REQUESTED"),
  );
  if (pending !== undefined) {
    if (!candidateSubmissionFindingIds(pending).includes(findingId)) return null;
    const candidates = proof.runs
      .filter(
        (run) =>
          run.role === "REVIEWER" &&
          run.workItemId === proof.approval.workItemId &&
          run.baselineCommit === proof.approval.baselineCommit &&
          run.executionTaskId === task.id &&
          run.triggerEventId === member.id &&
          linkedSubmission(run, proof.runs, proof.runEvents, history) === pending.id,
      )
      .sort((a, b) => b.attempt - a.attempt);
    const selected = candidates[0];
    if (selected === undefined || candidates[1]?.attempt === selected.attempt) return null;
    const bound = boundFindingAssessment(findingId, selected, history, proof.runs, proof.runEvents);
    return bound === null ? null : { assessmentEventId: bound.event.id, assessment: bound.assessment };
  }
  const reviewer = proof.runs.find((run) => run.id === member.runId);
  if (reviewer === undefined) return null;
  const bound = boundFindingAssessment(findingId, reviewer, history, proof.runs, proof.runEvents);
  return bound === null || bound.event.event.tag !== "REVIEW_PASSED" || bound.event.sequence >= member.sequence
    ? null
    : { assessmentEventId: bound.event.id, assessment: bound.assessment };
};

export const verifiedLegacyFindingsForProof = (
  proof: CandidateProofFacts,
): readonly { findingId: CandidateReviewEventId; assessmentEventId: RunEventId }[] | null => {
  const { members } = currentQaRound(proof);
  const bindings: { findingId: CandidateReviewEventId; assessmentEventId: RunEventId }[] = [];
  for (const report of proof.history) {
    if (report.event.tag !== "REPORT") continue;
    const taskId = report.event.taskId;
    const member = members.find(([id]) => id === taskId);
    const witness = proof.runEvents.find((event) => event.id === member?.[1]);
    if (witness === undefined) return null;
    const assessment = retainedAssessment(report.id, witness, proof.history, proof.runs, proof.runEvents);
    if (assessment === null) return null;
    bindings.push({ findingId: report.id, assessmentEventId: assessment.id });
  }
  return bindings;
};

// Replay is justified by an unresolved retained verification obligation, not
// by a synthetic independent failure. Include every retained finding on the
// affected task because replacement invalidates its earlier assessments.
type QaReviewInput = Omit<
  Extract<CandidateReviewEventPayload, { tag: "QA_REVIEW_REQUESTED" }>,
  "tag" | "roundEventId" | "candidateHash"
>;

const retainedReviewInput = (
  task: ExecutionTask,
  member: RunEvent,
  history: readonly CandidateReviewEvent[],
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
): QaReviewInput | null => {
  if (member.event.tag !== "CANDIDATE_RECORDED") return null;
  const findings = history.filter((entry) => entry.event.tag === "REPORT" && entry.event.taskId === task.id);
  if (
    findings.length === 0 ||
    findings.every((entry) => retainedAssessment(entry.id, member, history, runs, runEvents) !== null)
  )
    return null;
  const lineage = candidateEvidenceLineage(member, runs, runEvents);
  const acceptanceRefs = new Set<AuthorityRef>();
  const evidence = new Set<RunEventId>([member.id]);
  for (const entry of findings) {
    if (entry.event.tag !== "REPORT") return null;
    const report = entry.event;
    if (
      report.acceptanceRefs.length === 0 ||
      !report.acceptanceRefs.every((ref) => task.acceptanceRefs.includes(ref)) ||
      report.evidence.length === 0
    )
      return null;
    for (const ref of report.acceptanceRefs) acceptanceRefs.add(ref);
    const retest = history.findLast(
      (value) => value.event.tag === "RETEST_FAILED" && value.event.findingId === entry.id,
    );
    const evidenceIds =
      retest?.event.tag === "RETEST_FAILED" ? [...report.evidence, ...retest.event.evidence] : report.evidence;
    for (const id of evidenceIds) {
      const event = runEvents.find((value) => value.id === id);
      if (event === undefined || !lineage.has(event.runId)) return null;
      evidence.add(id);
    }
  }
  return {
    taskId: task.id,
    candidateEventId: member.id,
    findingIds: findings.map((entry) => entry.id),
    acceptanceRefs: [...acceptanceRefs],
    evidence: [...evidence],
    rationale: "Retained signed findings require independent verification against the exact current candidate",
  };
};

export const retainedReviewRequestForCurrentRound = (proof: CandidateProofFacts): QaReviewInput | null => {
  const history = orderedCandidateReviewEvents(proof.approval.id, proof.history);
  const review = foldCandidateReview(history, proof.rounds, proof.tasks, proof.runs, proof.runEvents);
  // A held round may prove restored replay input, but only the unheld
  // settlement owner may append a request after exact Resume.
  if (review.terminal || review.request !== null || review.submission !== null) return null;
  for (const [taskId, memberId] of currentQaRound(proof).members) {
    const task = proof.tasks.find((value) => value.id === taskId && value.approvalId === proof.approval.id);
    const member = proof.runEvents.find((value) => value.id === memberId);
    if (task === undefined || task.state !== "CANDIDATE_DONE" || member === undefined) continue;
    const request = retainedReviewInput(task, member, history, proof.runs, proof.runEvents);
    if (request !== null) return request;
  }
  return null;
};
