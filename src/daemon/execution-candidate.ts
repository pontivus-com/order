import { candidateSubmissionEvents } from "../core/candidate-verification.ts";
import { canonicalJson } from "../core/canonical.ts";
import type { Approval, ExecutionTask, Run, RunEvent, RunEventId, RunId } from "../core/contracts.ts";
import { nextSignedRunSettlement } from "../core/execution.ts";
import type { CandidateCapture } from "../shell/candidate-workspace";
import { captureCandidate } from "../shell/candidate-workspace.ts";
import { proveRepositoryRoot, resolveHeadCommit } from "../shell/repository.ts";
import { byteEqual, nowIsoDateTime, observeRunEvidenceBytes, workspacePathForRun } from "../shell/runtime.ts";
import { loadCandidateReviewEvents, withTransaction } from "../shell/sqlite.ts";
import { currentApprovalForWorkItem } from "./authority.ts";
import { originalInstructionApprovalId } from "./instruction-binding";
import { appendRunEvent, getRun, getRunEvent, listRunEvents, runAcceptsFinalization, updateRun } from "./run.ts";
import { readEvidenceRef, writeRunEvidence } from "./run-evidence";
import type { CoordinatorRuntime } from "./runtime.ts";

export const workspaceForRun = (runtime: CoordinatorRuntime, runId: RunId): string =>
  workspacePathForRun(runtime.stateRoot, runId);

export const getCandidateEvent = (runtime: CoordinatorRuntime, eventId: RunEventId): RunEvent => {
  const event = getRunEvent(runtime, eventId);
  if (event.event.tag !== "CANDIDATE_STATE_RECORDED") {
    throw new TypeError("Run trigger does not identify a candidate state");
  }
  return event;
};

const assertEarlierExecutionOwner = (runtime: CoordinatorRuntime, run: Run, approval: Approval, owner: Run): void => {
  if (
    owner.workItemId !== run.workItemId ||
    owner.executionTaskId !== run.executionTaskId ||
    owner.baselineCommit !== approval.baselineCommit ||
    owner.attempt >= run.attempt ||
    owner.stage !== "EXECUTION" ||
    originalInstructionApprovalId(runtime, owner) !== approval.id
  ) {
    throw new TypeError("execution causal event belongs to another admitted task or Approval");
  }
};

export const assertExecutionRunIdentity = (run: Run, task: ExecutionTask, approval: Approval): void => {
  if (
    run.workItemId !== approval.workItemId ||
    run.executionTaskId !== task.id ||
    task.approvalId !== approval.id ||
    run.baselineCommit !== approval.baselineCommit
  ) {
    throw new TypeError("execution Run, task and Approval identities do not match");
  }
};

const assertCandidateStateOwner = (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  event: RunEvent,
): RunEvent => {
  const owner = getRun(runtime, event.runId);
  assertEarlierExecutionOwner(runtime, run, approval, owner);
  const candidates = listRunEvents(runtime, owner.id).filter((value) => value.event.tag === "CANDIDATE_STATE_RECORDED");
  if (
    event.event.tag !== "CANDIDATE_STATE_RECORDED" ||
    (owner.role !== "BUILDER" && owner.role !== "REMEDIATOR") ||
    owner.status !== "COMPLETED" ||
    owner.terminalClassification !== null ||
    candidates.length !== 1 ||
    candidates[0]?.id !== event.id
  ) {
    throw new TypeError("execution candidate state is not the admitted earlier terminal result");
  }
  return event;
};

const reviewerCandidateForRun = (runtime: CoordinatorRuntime, run: Run, approval: Approval): RunEvent => {
  if (run.triggerEventId === null || run.role !== "REVIEWER") throw new TypeError("REVIEWER requires exact trigger");
  const trigger = getRunEvent(runtime, run.triggerEventId);
  if (trigger.event.tag === "CANDIDATE_STATE_RECORDED")
    return assertCandidateStateOwner(runtime, run, approval, trigger);
  if (trigger.event.tag !== "CANDIDATE_RECORDED")
    throw new TypeError("Run trigger does not identify a candidate state");
  const history = loadCandidateReviewEvents(runtime.database, approval.id);
  const starts = history.filter((value) => value.event.tag === "REVIEW_STARTED" && value.event.runId === run.id);
  const start = starts[0];
  if (starts.length !== 1 || start?.event.tag !== "REVIEW_STARTED")
    throw new TypeError("candidate replay requires exact QA admission");
  const input = candidateSubmissionEvents(approval.id, history, start.event.submissionId);
  const prior = getRun(runtime, trigger.runId);
  assertEarlierExecutionOwner(runtime, run, approval, prior);
  if (
    prior.role !== "REVIEWER" ||
    prior.status !== "COMPLETED" ||
    prior.terminalClassification !== "CANDIDATE_DONE" ||
    prior.workItemId !== run.workItemId ||
    prior.executionTaskId !== run.executionTaskId ||
    prior.baselineCommit !== run.baselineCommit ||
    prior.attempt >= run.attempt ||
    input.some(
      (value) =>
        (value.event.tag === "REPORT" || value.event.tag === "QA_REVIEW_REQUESTED") &&
        value.event.taskId !== run.executionTaskId,
    )
  ) {
    throw new TypeError("QA replay trigger has foreign candidate lineage");
  }
  const candidate = getCandidateEvent(runtime, trigger.event.candidateStateEventId);
  return assertCandidateStateOwner(runtime, prior, approval, candidate);
};

export const candidateForRun = (runtime: CoordinatorRuntime, run: Run, approval: Approval): RunEvent | null => {
  if (run.role === "BUILDER") return null;
  if (run.triggerEventId === null) {
    throw new TypeError("post-builder Run requires a triggerEventId");
  }
  if (run.role === "REVIEWER") return reviewerCandidateForRun(runtime, run, approval);

  const failure = getRunEvent(runtime, run.triggerEventId);
  const failureRun = getRun(runtime, failure.runId);
  assertEarlierExecutionOwner(runtime, run, approval, failureRun);
  const failures = listRunEvents(runtime, failureRun.id).filter((event) => event.event.tag === "VALIDATION_FAILED");
  if (
    failureRun.role !== "REVIEWER" ||
    failureRun.triggerEventId === null ||
    (failureRun.status !== "FAILED" && failureRun.status !== "BLOCKED") ||
    failure.event.tag !== "VALIDATION_FAILED" ||
    failures.length !== 1 ||
    failures[0]?.id !== failure.id ||
    failureRun.terminalClassification !== failure.event.classification ||
    !["TEST_FAILURE", "REVIEW_FAILURE", "CHANGE_BLOAT"].includes(failure.event.classification)
  ) {
    throw new TypeError("REMEDIATOR failure lineage does not resolve to the admitted REVIEWER failure");
  }
  return reviewerCandidateForRun(runtime, failureRun, approval);
};

export const loadCandidateCapture = (runtime: CoordinatorRuntime, event: RunEvent): CandidateCapture => {
  if (event.event.tag !== "CANDIDATE_STATE_RECORDED") {
    throw new TypeError("expected candidate-state event");
  }
  return {
    patch: readEvidenceRef(runtime, event.runId, event.event.patch),
    patchSha256: event.event.patch.sha256,
    changedPaths: event.event.changedPaths,
  };
};
export const publishCandidate = (runtime: CoordinatorRuntime, run: Run, capture: CandidateCapture): RunEvent => {
  const approval = currentApprovalForWorkItem(runtime, run.workItemId);
  if (
    approval === null ||
    approval.id !== originalInstructionApprovalId(runtime, run) ||
    !runAcceptsFinalization(runtime, run.id, approval.id) ||
    canonicalJson(getRun(runtime, run.id)) !== canonicalJson(run)
  ) {
    throw new TypeError("execution candidate publication owner changed");
  }
  const patch = writeRunEvidence(runtime, run.id, "candidate/patch.diff", capture.patch, "text/x-diff");
  return withTransaction(runtime.database, () => {
    if (
      !runAcceptsFinalization(runtime, run.id, approval.id) ||
      canonicalJson(getRun(runtime, run.id)) !== canonicalJson(run) ||
      canonicalJson(currentApprovalForWorkItem(runtime, run.workItemId)) !== canonicalJson(approval)
    ) {
      throw new TypeError("execution candidate publication owner changed before settlement");
    }
    const event = appendRunEvent(runtime, run.id, {
      tag: "CANDIDATE_STATE_RECORDED",
      patch,
      changedPaths: capture.changedPaths,
    });
    updateRun(runtime, run.id, {
      ...nextSignedRunSettlement(getRun(runtime, run.id), { tag: "BUILDER_CANDIDATE" }),
      providerSessionId: null,
      endedAt: nowIsoDateTime(),
    });
    return event;
  });
};

export const reconcileInterruptedCandidate = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  assertOwner: () => void,
): Promise<boolean> => {
  if (run.role !== "BUILDER" && run.role !== "REMEDIATOR") return false;
  const orphanPatch = observeRunEvidenceBytes(runtime.stateRoot, run.id, "candidate/patch.diff");
  if (orphanPatch === null) return false;
  const workspace = workspaceForRun(runtime, run.id);
  if (
    (await proveRepositoryRoot(workspace)) !== workspace ||
    (await resolveHeadCommit(workspace)) !== approval.baselineCommit
  )
    throw new TypeError("orphan candidate workspace baseline is unproved");
  const capture = await captureCandidate(workspace);
  if ((await resolveHeadCommit(workspace)) !== approval.baselineCommit || !byteEqual(orphanPatch, capture.patch))
    throw new TypeError("retained orphan candidate does not match exact captured workspace");
  assertOwner();
  if (listRunEvents(runtime, run.id).some((value) => value.event.tag === "CANDIDATE_STATE_RECORDED"))
    throw new TypeError("interrupted candidate owner or publication identity is unproved");
  publishCandidate(runtime, run, capture);
  return true;
};
