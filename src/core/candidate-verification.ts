import { canonicalJson, executionTaskRuns, orderedEvents, validationOrder } from "./canonical.ts";
import {
  type Approval,
  type AuthorityRef,
  type CandidateMembers,
  CandidateMembersSchema,
  type CandidateReviewEvent,
  type CandidateReviewEventId,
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

// The immutable provider input is selected by SUBMIT identity and sequence,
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
  if (submission.event.tag === "QA_REVIEW_REQUESTED") return [submission];
  if (submission.event.tag !== "SUBMIT") throw new TypeError("invalid QA submission");
  const prior = ordered.filter((value) => value.sequence < submission.sequence);
  const taskIds = new Set<ExecutionTaskId>();
  const input = [submission];
  for (const findingId of submission.event.findingIds) {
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
  if (taskIds.size !== 1) throw new TypeError("submission must own one task");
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
  // One queued correction at a time: a retained SUBMIT owns its REPORT findings,
  // a coordinator QA_REVIEW_REQUESTED owns its own request identity as the
  // sole assessment identity. No REPORT or SUBMIT is synthesized for it.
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
      return { id: request.id, taskId: request.event.taskId, findingIds: [request.id] };
    }
    return null;
  };
  // One canonical current-round lineage derivation, shared with proof settlement.
  const currentReviewerRuns = (): ReadonlySet<Run["id"]> => reviewerRunIdsForRound(history, rounds, runs, runEvents);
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
          throw new TypeError("QA request needs exact signed criteria and independent evidence");
        requireEvidence(event.taskId, event.evidence);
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
        const allowed = currentReviewerRuns();
        for (const binding of bindings) {
          const assessment = requireUnique(
            runEvents.filter((value) => value.id === binding.assessmentEventId),
            "retained finding assessment missing",
          );
          const assessmentEvent = assessment.event;
          if (assessmentEvent.tag !== "REVIEW_PASSED" && assessmentEvent.tag !== "REVIEW_FAILED")
            throw new TypeError("retained finding assessment is not an admitted reviewer result");
          if (!allowed.has(assessment.runId))
            throw new TypeError("retained finding assessment outside exact current reviewer lineage");
          const match = assessmentEvent.qaAssessments?.find((value) => value.findingId === binding.findingId);
          if (match === undefined || match.evidence.length === 0)
            throw new TypeError("retained finding lacks an admitted current assessment with evidence");
          // The positive verdict is mandatory even for a finding whose fold
          // state is DISPOSED: a disposition is not independent proof.
          if (match.verdict !== "SATISFIED" && match.verdict !== "NOT_REPRODUCED")
            throw new TypeError("retained finding lacks independent positive verification");
          const report = reports.get(binding.findingId);
          const member = members.find(([taskId]) => taskId === report?.taskId);
          const witness = runEvents.find((value) => value.id === member?.[1]);
          if (witness === undefined || witness.runId !== assessment.runId || assessment.sequence >= witness.sequence)
            throw new TypeError("retained finding lacks assessment of the exact current member");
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

/** P6 §38: one canonical current reviewer-lineage derivation over the exact
 * current candidate round only. Historical rounds stay inspectable but carry
 * no current authority. RunEvent and CandidateReviewEvent sequences are
 * independent domains and are never compared to one another. */
export const reviewerRunIdsForRound = (
  history: readonly CandidateReviewEvent[],
  rounds: ReadonlyMap<CandidateReviewEventId, CandidateMembers>,
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
): ReadonlySet<Run["id"]> => {
  const current = history.findLast((value) => value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED");
  if (current === undefined) throw new TypeError("current QA round missing");
  const members = rounds.get(current.id);
  if (members === undefined) throw new TypeError("current QA membership missing");
  const allowed = new Set<Run["id"]>();
  for (const [, eventId] of members) {
    const member = runEvents.find((value) => value.id === eventId);
    if (member === undefined) continue;
    for (const runId of candidateEvidenceLineage(member, runs, runEvents)) allowed.add(runId);
  }
  // A newly admitted QA replay descends from the reviewed member rather than
  // appearing in that member's backward ancestry. Bind it by its exact
  // REVIEW_STARTED submission/request, current member and successor trigger —
  // never by all historical reviewer Runs or Run-local event sequences.
  for (const entry of history) {
    if (entry.event.tag !== "REVIEW_STARTED") continue;
    // The payload union is read-only, so discriminated narrowing is syntactic only;
    // the tag check above is the runtime admission and this is its exact shape.
    const started = entry.event as { submissionId: CandidateReviewEventId; runId: Run["id"] };
    const run = runs.find((value) => value.id === started.runId);
    if (run === undefined || run.role !== "REVIEWER" || run.executionTaskId === null) continue;
    const member = members.find(([taskId]) => taskId === run.executionTaskId);
    if (member === undefined) continue;
    const submission = history.find((value) => value.id === started.submissionId && value.sequence < entry.sequence);
    if (
      submission === undefined ||
      (submission.event.tag !== "QA_REVIEW_REQUESTED" && submission.event.tag !== "SUBMIT")
    )
      continue;
    const memberEvent = runEvents.find((value) => value.id === member[1]);
    const memberRun = memberEvent === undefined ? undefined : runs.find((value) => value.id === memberEvent.runId);
    if (
      run.triggerEventId === member[1] ||
      (memberRun !== undefined && runIsCausalSuccessor(run, memberRun, runs, runEvents))
    )
      allowed.add(run.id);
  }
  return allowed;
};

export const currentReviewerRunIds = (proof: CandidateProofFacts): ReadonlySet<Run["id"]> =>
  reviewerRunIdsForRound(proof.history, proof.rounds, proof.runs, proof.runEvents);

// RunEvent.sequence is Run-local: a later event number in a different Run is
// not later in the workflow. The one applicable current assessment is the
// maximal Run in the exact causal trigger chain — never a competing local
// comparison of RunEvent identities or sequences across Runs.
const runIsCausalSuccessor = (
  later: Run,
  earlier: Run,
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
): boolean => {
  let cursor = later;
  const seen = new Set<Run["id"]>();
  while (cursor.triggerEventId !== null) {
    if (seen.has(cursor.id)) return false;
    seen.add(cursor.id);
    const trigger = requireUnique(
      runEvents.filter((event) => event.id === cursor.triggerEventId),
      "QA causal lineage trigger missing",
    );
    const prior = requireUnique(
      runs.filter((value) => value.id === trigger.runId),
      "QA causal lineage Run missing",
    );
    if (
      prior.workItemId !== later.workItemId ||
      prior.executionTaskId !== later.executionTaskId ||
      prior.baselineCommit !== later.baselineCommit ||
      prior.attempt >= cursor.attempt
    )
      return false;
    if (prior.id === earlier.id) return true;
    cursor = prior;
  }
  return false;
};

const maximalCausalAssessment = (
  candidates: readonly RunEvent[],
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
): RunEvent | null => {
  const maximal = candidates.filter((value) => {
    const valueRun = requireUnique(
      runs.filter((run) => run.id === value.runId),
      "assessment Run missing",
    );
    return !candidates.some((other) => {
      if (other.id === value.id) return false;
      const otherRun = requireUnique(
        runs.filter((run) => run.id === other.runId),
        "assessment Run missing",
      );
      return runIsCausalSuccessor(otherRun, valueRun, runs, runEvents);
    });
  });
  return maximal.length === 1 ? maximal[0]! : null;
};

// Bind every retained REPORT to one applicable independent assessment in the
// exact current reviewer lineage. A single canonical determination selects the
// maximal causally applicable assessment: a genuinely later negative prevents
// resolution, an unrelated or historically inapplicable negative cannot
// invalidate current positive proof, and no cross-Run RunEvent sequence is
// compared. An unresolved obligation returns null so settlement cannot fabricate
// a disposition, waive a signed finding or pick an earlier positive and then
// apply a competing local chronology heuristic.
export const verifiedLegacyFindingsForProof = (
  proof: CandidateProofFacts,
): readonly { findingId: CandidateReviewEventId; assessmentEventId: RunEventId }[] | null => {
  const reports = proof.history.filter((value) => value.event.tag === "REPORT");
  if (reports.length === 0) return [];
  const { members } = currentQaRound(proof);
  const allowed = currentReviewerRunIds(proof);
  const bindings: { findingId: CandidateReviewEventId; assessmentEventId: RunEventId }[] = [];
  for (const report of reports) {
    if (report.event.tag !== "REPORT") return null;
    const findingId = report.id;
    const taskId = report.event.taskId;
    const member = members.find(([id]) => id === taskId);
    const witness = proof.runEvents.find((event) => event.id === member?.[1]);
    if (witness === undefined || witness.event.tag !== "CANDIDATE_RECORDED") return null;
    const admitted = proof.runEvents.filter(
      (value) =>
        (value.event.tag === "REVIEW_PASSED" || value.event.tag === "REVIEW_FAILED") &&
        allowed.has(value.runId) &&
        value.event.qaAssessments?.some(
          (assessment) => assessment.findingId === findingId && assessment.evidence.length > 0,
        ),
    );
    if (admitted.length === 0) return null;
    const current = maximalCausalAssessment(admitted, proof.runs, proof.runEvents);
    if (
      current === null ||
      current.event.tag !== "REVIEW_PASSED" ||
      current.runId !== witness.runId ||
      current.sequence >= witness.sequence
    )
      return null;
    const match = current.event.qaAssessments?.find(
      (value) => value.findingId === findingId && value.evidence.length > 0,
    );
    if (match === undefined || (match.verdict !== "SATISFIED" && match.verdict !== "NOT_REPRODUCED")) return null;
    bindings.push({ findingId, assessmentEventId: current.id });
  }
  return bindings;
};

// One pure initiation decision for a coordinator QA_REVIEW_REQUESTED: derive
// repairability only from the exact current Approval round/member and an
// applicable independently evidenced failed assessment. The effect boundary in
// qa-settlement.ts consumes this; no REPORT/SUBMIT/failure/human disposition is
// synthesized and no speculative duplicate initiator is retained.
export const repairableDefectForCurrentRound = (
  proof: CandidateProofFacts,
): Readonly<{
  taskId: ExecutionTaskId;
  candidateEventId: RunEventId;
  acceptanceRefs: readonly AuthorityRef[];
  evidence: readonly RunEventId[];
  rationale: string;
}> | null => {
  const ordered = orderedCandidateReviewEvents(proof.approval.id, proof.history);
  const review = foldCandidateReview(ordered, proof.rounds, proof.tasks, proof.runs, proof.runEvents);
  // One outstanding correction per Approval: a current request, hold or queued
  // submission excludes a second one. A completed request is consumed by the
  // review fold and is not mistaken for an outstanding one.
  if (review.request !== null || review.hold !== null || review.submission !== null) return null;
  const { members } = currentQaRound({ ...proof, history: ordered });
  // Ancestors of the exact current members plus direct QA replay Runs bound by
  // REVIEW_STARTED/submission and the exact member trigger. Never use all
  // historical reviewer Runs or a historical completed request.
  const allowed = reviewerRunIdsForRound(ordered, proof.rounds, proof.runs, proof.runEvents);
  const applicable = proof.runEvents.filter((value) => {
    if (value.event.tag !== "REVIEW_FAILED" || !allowed.has(value.runId)) return false;
    const run = proof.runs.find((candidate) => candidate.id === value.runId);
    if (
      run === undefined ||
      run.role !== "REVIEWER" ||
      run.executionTaskId === null ||
      run.workItemId !== proof.approval.workItemId ||
      run.baselineCommit !== proof.approval.baselineCommit
    )
      return false;
    const submissionId = linkedSubmission(run, proof.runs, proof.runEvents, ordered);
    const submission = ordered.find((entry) => entry.id === submissionId);
    const submitted =
      submission?.event.tag === "QA_REVIEW_REQUESTED"
        ? [submission.id]
        : submission?.event.tag === "SUBMIT"
          ? submission.event.findingIds
          : [];
    if (submitted.length === 0) return false;
    const member = members.find(([taskId]) => taskId === run.executionTaskId);
    if (member === undefined) return false;
    const memberRun = proof.runs.find(
      (candidate) => candidate.id === proof.runEvents.find((event) => event.id === member[1])?.runId,
    );
    const exactRelation =
      run.triggerEventId === member[1] ||
      (memberRun !== undefined && runIsCausalSuccessor(memberRun, run, proof.runs, proof.runEvents));
    return (
      exactRelation &&
      value.event.qaAssessments?.some(
        (assessment) =>
          assessment.verdict === "FAIL_REPAIRABLE" &&
          assessment.evidence.length > 0 &&
          assessment.rationale.trim().length > 0 &&
          submitted.includes(assessment.findingId),
      ) === true
    );
  });
  const failed = maximalCausalAssessment(applicable, proof.runs, proof.runEvents);
  if (failed === null || failed.event.tag !== "REVIEW_FAILED") return null;
  const failedRun = requireUnique(
    proof.runs.filter((value) => value.id === failed.runId),
    "applicable QA assessment Run missing",
  );
  const submissionId = linkedSubmission(failedRun, proof.runs, proof.runEvents, ordered);
  const submission = ordered.find((entry) => entry.id === submissionId);
  const submitted =
    submission?.event.tag === "QA_REVIEW_REQUESTED"
      ? [submission.id]
      : submission?.event.tag === "SUBMIT"
        ? submission.event.findingIds
        : [];
  const assessment = failed.event.qaAssessments?.find(
    (value) =>
      submitted.includes(value.findingId) &&
      value.verdict === "FAIL_REPAIRABLE" &&
      value.evidence.length > 0 &&
      value.rationale.trim().length > 0,
  );
  if (assessment === undefined) return null;
  // Only a genuinely superseding success through its actual admitted causal
  // completion may suppress redundant work. An unrelated or earlier success,
  // or a Run-local sequence comparison, never suppresses this defect.
  const superseded = ordered.some((entry) => {
    if (entry.event.tag !== "REVIEW_COMPLETED" || entry.event.submissionId !== submissionId) return false;
    const candidateEventId = entry.event.candidateEventId;
    const candidate = proof.runEvents.find((value) => value.id === candidateEventId);
    const completedRun = proof.runs.find((value) => value.id === candidate?.runId);
    if (completedRun === undefined || !runIsCausalSuccessor(completedRun, failedRun, proof.runs, proof.runEvents))
      return false;
    return proof.runEvents.some(
      (value) =>
        value.runId === completedRun.id &&
        value.event.tag === "REVIEW_PASSED" &&
        value.event.qaAssessments?.some(
          (result) =>
            result.findingId === assessment.findingId &&
            (result.verdict === "SATISFIED" || result.verdict === "NOT_REPRODUCED") &&
            result.evidence.length > 0,
        ),
    );
  });
  if (superseded) return null;
  const task = proof.tasks.find((value) => value.id === failedRun.executionTaskId);
  const member = members.find(([taskId]) => taskId === failedRun.executionTaskId);
  if (task === undefined || member === undefined || task.acceptanceRefs.length === 0) return null;
  return {
    taskId: task.id,
    candidateEventId: member[1],
    acceptanceRefs: task.acceptanceRefs,
    // Request evidence is the exact existing RunEvent identity; the nested
    // assessment's EvidenceRef[] stays in its own carrier and is never mixed.
    evidence: [failed.id],
    rationale: assessment.rationale,
  };
};
