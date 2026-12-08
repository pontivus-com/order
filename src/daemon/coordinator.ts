import {
  type Approval,
  type CandidateReviewEvent,
  type CandidateReviewEventPayload,
  type Sha256,
  type RunEventId,
  type CandidateReviewEventId,
  type AuthorityRef,
  CandidateReviewEventSchema,
  type ArtifactRef,
  ArtifactRefSchema,
  ExpectedHashMarkdownWriteSchema,
  ExpectedHashWriteResultSchema,
  type ExpectedHashMarkdownWrite,
  type ExpectedHashWriteResult,
  type ArtifactRefId,
  type ExecutionTaskId,
  type ExecutionTask,
  type ExecutionTaskAction,
  type ReconcileWorkItemAuthority,
  type Run,
  type RunId,
  type RunEvent,
  type WorkItem,
  type WorkItemId,
  WorkItemSchema,
} from "../core/contracts.ts";
import { canonicalJson } from "../core/canonical.ts";
import {
  executionRecoveryBudgetIsExhausted,
  executionBlockerResolved,
  executionAggregateIsBlocked,
  executionResumeIsAllowed,
  executionTaskIsEligible,
  entitledExecutionContinuation,
  isPostSignoffRole,
} from "../core/execution.ts";
import {
  artifactDirectEditIsAllowed,
  candidateFindingDispositions,
  candidateSubmissionEvents,
  candidateMemberActionIsAdmitted,
  candidateFindingActionIsAdmitted,
  candidateSubmitIsAdmitted,
  deriveAcceptanceDecision,
  candidateReviewEventIsTerminal,
  type WorkItemTransitionCause,
  linkedSubmission,
  artifactReturnOwner,
  routeApprovalStale,
  stageRunCancellationIsAdmitted,
  executionTaskActionIsAdmitted,
  nonExecutionResumeIsAdmitted,
  transitionWorkItem,
} from "../core/lifecycle.ts";
import { readArtifactBytes } from "../shell/authority-bytes.ts";
import {
  workItemKindForSchema,
  workItemSchemaCatalog,
} from "../core/work-item-source.ts";
import { repositoryRootIsAllowed } from "../core/governance.ts";
import { loadConfiguredProjects } from "../shell/project.ts";
import {
  isFilePublicationUncertain,
  prepareCandidateTestCopy,
  readWorkingTreeFile,
  replaceWorkingTreeMarkdown,
} from "../shell/repository.ts";
import {
  newArtifactRefId,
  newCandidateReviewEventId,
  nowIsoDateTime,
  sha256,
} from "../shell/runtime.ts";
import {
  loadRunningRuns,
  loadRunningExecutionTaskLinks,
  loadTaskStatesForApproval,
  loadCandidateReviewEvents,
  loadApprovals,
  blockExecutionTasksForApproval,
  storeCandidateReviewEvent,
  loadWorkItems,
  storeArtifact,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import {
  createCoordinatorRuntime,
  latchRuntimeInfrastructureFault,
  rethrowUnprovedInfrastructureFailure,
  requireRuntimeInfrastructureSound,
  type CoordinatorRuntime,
  withRepositoryMutation,
  withWorkItemOperatorMutation,
} from "./runtime.ts";
import {
  appendRunEvent,
  getRun,
  getRunEvent,
  renderRequiredQaEvidence,
  listRunEvents,
  listRuns,
  readReferencedEvidence,
  readInstructionBindingRoot,
  stopActiveProvider,
  updateRun,
} from "./run.ts";
import {
  canonicalTasksForApproval,
  observeCurrentCandidateReview,
  observeExecutionAuthorityCurrentness,
  requireCurrentAcceptanceIdentity,
  candidateReviewObservationBlocksAdmission,
  requireHeldAcceptanceIdentity,
  verifiedLegacyFindingsForProof,
  repairableQaDefect,
  currentQaRound,
  acceptanceObservationCodeForFailure,
  currentApprovalForWorkItem,
  currentLifecycleArtifacts,
  approvalContext,
  approvalFreshness,
  staleAuthorityFailure,
  getArtifact,
  getWorkItem,
  listArtifacts,
  listExecutionTasks,
  reconcileWorkItemAuthority,
  signoffPackageForWorkItem,
  observeSignoffPackageArtifacts,
  signOffWorkItem as commitSignOffWorkItem,
  signedPlanBytes,
  staleAuthorityOwnerForFailure,
} from "./authority.ts";
import {
  adoptArtifactProposal,
  reconcilePendingArtifactProposals,
  settleInterruptedStageRun,
  readArtifactProposalTarget,
  rejectArtifactProposal,
  startStageRun,
  submitRunInput,
} from "./stage.ts";
import {
  activeExecutionRun,
  blockOldApprovalAndReturn,
  createExecutionRun,
  applyExecutionBlockDecision,
  executionAdmissionHasCapacity,
  loadCandidateCapture,
  latestRunForTask,
  continuationForRunningTask,
  executePostSignoffRun,
  markTaskState,
  priorSemanticRepairClassifications,
  recoverInterruptedExecutionRun,
  runHistoryForTask,
  runningTaskById,
  startEligibleTask,
  startExactExecutionTask,
  type RunningExecutionTask,
} from "./execution.ts";
import {
  commitWorkItemDocumentation,
  documentationGitStatus,
} from "./work-item-documentation.ts";
import {
  createWorkItemFromSource,
  currentWorkItemSource,
  reconcileWorkItemSources,
  requireSelectedRepositorySourcePaths,
  reconcileAcceptanceSource,
  revalidateWorkItemSource,
  saveWorkItemSource,
  saveWorkItemSourceBody,
  sourceSettlementFailure,
  settlePublishedSourceMutation,
  sourceDiagnosticForFailure as sourceDiagnosticForSourceFailure,
  setWorkItemArchived,
  updateWorkItemTitle,
  workItemSourceDiagnostics,
} from "./work-item-source.ts";

export const listWorkItems = (
  runtime: CoordinatorRuntime,
  includeArchived = false,
): readonly WorkItem[] =>
  loadWorkItems(runtime.database)
    .filter((workItem) =>
      runtime.config.repositoryRoots.includes(workItem.repositoryRoot),
    )
    .filter(
      (workItem) =>
        !runtime.repositorySourceEffects.has(workItem.repositoryRoot) &&
        !runtime.repositorySourceAttention.has(workItem.repositoryRoot),
    )
    .filter((workItem) => includeArchived || !workItem.archived);

export const createWorkItem = (
  runtime: CoordinatorRuntime,
  input: Parameters<typeof createWorkItemFromSource>[1],
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
) => createWorkItemFromSource(runtime, input, repositoryRoots);

export const sourceDiagnosticForFailure = sourceDiagnosticForSourceFailure;
export { staleAuthorityOwnerForFailure };

export const listWorkItemSchemas = () => workItemSchemaCatalog;

export const listProjects = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
) =>
  (await loadConfiguredProjects(repositoryRoots)).map(
    (project) => project.manifest,
  );

export const listCurrentLifecycleArtifacts = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<readonly ArtifactRef[]> =>
  currentLifecycleArtifacts(runtime, workItemId);

export const getWorkItemSource = currentWorkItemSource;
export const getWorkItemSourceDiagnostics = workItemSourceDiagnostics;
export const reconcileSources = reconcileWorkItemSources;
export { requireSelectedRepositorySourcePaths };
export { reconcileAcceptanceSource };
export const saveSource = saveWorkItemSource;
export const saveSourceBody = saveWorkItemSourceBody;
export const updateTitle = updateWorkItemTitle;
export const setArchived = setWorkItemArchived;
export const getDocumentationGitStatus = documentationGitStatus;
export const commitDocumentation = commitWorkItemDocumentation;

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
    if (event.event.tag === "SUBMIT") requestCoalescedRefill(runtime);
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
  requestCoalescedRefill(runtime);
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
  if (defect !== null) return requestQaReviewUnlocked(runtime, workItemId, approvalId, sequence, proof, defect);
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
    requestCoalescedRefill(runtime);
    return workItem;
  });

const settleAcceptanceOwners = async (runtime: CoordinatorRuntime): Promise<void> => {
  for (const approval of loadApprovals(runtime.database)) {
    if (runtime.schedulerStopped) return;
    const workItem = getWorkItem(runtime, approval.workItemId);
    if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "ACTIVE" ||
        runtime.operatorMutations.has(workItem.id)) continue;
    const history = loadCandidateReviewEvents(runtime.database, approval.id);
    if (history.length === 0 || history.some(value => candidateReviewEventIsTerminal(value.event.tag))) continue;
    try {
      await settleCandidateVerification(runtime, workItem.id, approval.id, history.length);
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      if (!candidateReviewObservationBlocksAdmission(error))
        console.error("Order deferred automatic QA settlement", approval.id, error);
    }
  }
};

export type TickResult = Readonly<{
  result: "NO_WORK" | "STARTED";
  executionTaskId: ExecutionTaskId | null;
  runId: RunId | null;
}>;

// A task-local blocker in a sibling can leave this task persisted RUNNING in
// an owner that is no longer ACTIVE. `continuationForRunningTask` must keep its
// strict identity/currentness checks; the caller re-establishes the exact
// current link before deciding whether the failure means "stop this drive" or
// is a genuine, unrelated error that must still surface.
const continuationForLiveRunningTask = async (
  runtime: CoordinatorRuntime,
  running: RunningExecutionTask,
): Promise<Run | null> => {
  try {
    return await continuationForRunningTask(
      runtime,
      running.workItem,
      running.task,
      running.approval,
    );
  } catch (error) {
    const current = await runningTaskById(runtime, running.task.id);
    if (
      current === null ||
      current.workItem.id !== running.workItem.id ||
      current.approval.id !== running.approval.id ||
      current.task.state !== "RUNNING" ||
      current.workItem.status !== "ACTIVE" ||
      activeExecutionRun(runtime, running.task.id) !== null
    ) {
      return null;
    }
    throw error;
  }
};

type CoordinatorWake = {
  readonly tick: CoordinatorTick;
  pending: boolean;
  immediateScheduled: boolean;
  paused: boolean;
  inFlight: Promise<TickResult> | null;
};

const continuationWake = new WeakMap<CoordinatorRuntime, CoordinatorWake>();

const clearCoordinatorTimer = (runtime: CoordinatorRuntime): void => {
  if (runtime.schedulerTimer !== null) {
    clearTimeout(runtime.schedulerTimer);
    runtime.schedulerTimer = null;
  }
};

const scheduleCoordinatorWake = (runtime: CoordinatorRuntime): void => {
  const state = continuationWake.get(runtime);
  if (
    state === undefined ||
    state.paused ||
    runtime.schedulerStopped ||
    runtime.tickActive ||
    state.inFlight !== null
  )
    return;
  if (runtime.schedulerTimer !== null) {
    if (!state.pending || state.immediateScheduled) return;
    clearCoordinatorTimer(runtime);
  }
  const immediate = state.pending;
  state.immediateScheduled = immediate;
  const timer = setTimeout(
    () => {
      if (
        runtime.schedulerTimer !== timer ||
        continuationWake.get(runtime) !== state
      )
        return;
      runtime.schedulerTimer = null;
      state.immediateScheduled = false;
      if (runtime.schedulerStopped || state.paused) return;
      // The exact tick owner schedules after releasing its admission exclusion.
      // Leave a pending refill intact rather than polling a competing tick.
      if (runtime.tickActive || state.inFlight !== null) return;
      state.pending = false;
      const pass = Promise.resolve().then(() => state.tick());
      state.inFlight = pass;
      void pass
        .catch((error) => {
          console.error("Order coordinator decision pass failed", error);
        })
        .finally(() => {
          state.inFlight = null;
          if (continuationWake.get(runtime) === state)
            scheduleCoordinatorWake(runtime);
        });
    },
    immediate ? 0 : schedulerIntervalMillis,
  );
  runtime.schedulerTimer = timer;
};

export const requestCoalescedRefill = (
  runtime: CoordinatorRuntime,
): boolean => {
  let state = continuationWake.get(runtime);
  if (runtime.schedulerStopped) return false;
  if (state === undefined) {
    // A sign-off or other producer may settle immediately before the first
    // scheduler start. Preserve that already-admitted wake so startup runs
    // the same coalesced refill after its initial observation; do not arm a
    // timer before the scheduler owns the runtime.
    continuationWake.set(runtime, {
      tick: defaultCoordinatorTick(runtime),
      pending: true,
      immediateScheduled: false,
      paused: true,
      inFlight: null,
    });
    return false;
  }
  state.pending = true;
  if (state.paused) return false;
  scheduleCoordinatorWake(runtime);
  return true;
};

const releaseCoordinatorDecision = (runtime: CoordinatorRuntime): void => {
  runtime.tickActive = false;
  scheduleCoordinatorWake(runtime);
};

export const pauseCoordinatorScheduler = (
  runtime: CoordinatorRuntime,
): void => {
  const state = continuationWake.get(runtime);
  if (runtime.tickActive || state?.inFlight != null)
    throw new TypeError("TICK_ALREADY_ACTIVE");
  if (state !== undefined) {
    state.paused = true;
    state.immediateScheduled = false;
  }
  clearCoordinatorTimer(runtime);
};

const driveExecutionTask = async (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  repositoryRoots: readonly string[],
  admittedRun: Run,
): Promise<void> => {
  // The drive owns only the Run admitted by the decision pass and successors
  // it creates itself; an abandoned active row is never relaunched.
  let next: Run | null = admittedRun;
  while (next !== null && !runtime.schedulerStopped) {
    const refreshed = await runningTaskById(runtime, taskId);
    if (
      refreshed === null ||
      !repositoryRoots.includes(refreshed.workItem.repositoryRoot)
    )
      return;
    const active = activeExecutionRun(runtime, taskId);
    if (active?.id !== next.id) {
      if (active !== null)
        throw new TypeError("execution drive does not own the active Run");
      return;
    }
    const settledWorkItemId = refreshed.workItem.id;
    const settledApprovalId = refreshed.approval.id;
    await executePostSignoffRun(
      runtime,
      next,
      refreshed.task,
      refreshed.approval,
    );
    // The final task may have opened QA. Settle that owner before the drive
    // releases it; settlement consumes no task slot and never reexecutes a
    // successful task.
    if (!runtime.schedulerStopped) {
      const owner = getWorkItem(runtime, settledWorkItemId);
      const sequence = loadCandidateReviewEvents(runtime.database, settledApprovalId).length;
      if (owner.stage === "AWAITING_ACCEPTANCE" && owner.status === "ACTIVE" && sequence > 0) {
        try {
          await settleCandidateVerification(runtime, settledWorkItemId, settledApprovalId, sequence);
        } catch (error) {
          rethrowUnprovedInfrastructureFailure(runtime, error);
          if (!candidateReviewObservationBlocksAdmission(error))
            console.error("Order deferred driven QA settlement", settledApprovalId, error);
        }
      }
    }
    if (activeExecutionRun(runtime, taskId) !== null)
      throw new TypeError(
        "execution Run did not settle; defer after exact effect drain",
      );
    if (runtime.schedulerStopped) return;
    const current = await runningTaskById(runtime, taskId);
    next =
      current === null
        ? null
        : await continuationForLiveRunningTask(runtime, current);
  }
};

const trackExecutionDrive = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  repositoryRoots: readonly string[],
  admittedRun: Run,
): void => {
  if (
    runtime.executionDrives.has(taskId) ||
    admittedRun.executionTaskId !== taskId
  )
    throw new TypeError(
      "execution drive admission identity is already owned or inconsistent",
    );
  // Register synchronously before invoking a productive effect or releasing
  // the admission pass. Rejection retains the slot if drainage is unproved.
  const drive = Promise.resolve().then(async () => {
    let failed = false;
    try {
      await driveExecutionTask(runtime, taskId, repositoryRoots, admittedRun);
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      failed = true;
      console.error("Order execution task loop failed", error);
    }
    const runs = runHistoryForTask(runtime, taskId);
    if (
      runs.some(
        (run) =>
          runtime.activeProviders.has(run.id) ||
          runtime.activeProviderDrains.has(run.id) ||
          runtime.executionGateAborts.has(run.id),
      )
    )
      throw latchRuntimeInfrastructureFault(
        runtime,
        new TypeError("execution drive retains unproved effect custody"),
      );
    requireRuntimeInfrastructureSound(runtime);
    runtime.executionDrives.delete(taskId);
    // An unresolved local proof must not generate an immediate retry loop.
    if (!failed) requestCoalescedRefill(runtime);
  });
  runtime.executionDrives.set(taskId, drive);
  void drive.catch((error) => {
    latchRuntimeInfrastructureFault(runtime, error);
    console.error("Order retained execution drive", error);
  });
};

export const waitForExecutionDrains = async (
  runtime: CoordinatorRuntime,
): Promise<void> => {
  while (runtime.executionDrives.size > 0) {
    await Promise.all([...runtime.executionDrives.values()]);
  }
};

const recoveryOwnerIsAvailable = (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  workItemId: WorkItemId,
  roots: readonly string[],
): boolean => {
  const owner = getWorkItem(runtime, workItemId);
  return (
    executionAdmissionHasCapacity(runtime) &&
    !runtime.executionDrives.has(taskId) &&
    roots.includes(owner.repositoryRoot) &&
    !runtime.repositorySourceEffects.has(owner.repositoryRoot) &&
    !runtime.repositorySourceAttention.has(owner.repositoryRoot) &&
    !runtime.operatorMutations.has(workItemId)
  );
};

// Shared by cold recovery and the ordinary bounded decision pass. Signed
// material is reconstructed only after the durable owner/root is admitted.
const recoverExactRunningTask = async (
  runtime: CoordinatorRuntime,
  taskId: ExecutionTaskId,
  workItemId: WorkItemId,
  roots: readonly string[],
): Promise<RunningExecutionTask | null> => {
  if (!recoveryOwnerIsAvailable(runtime, taskId, workItemId, roots))
    return null;
  if (runHistoryForTask(runtime, taskId).length === 0)
    throw new TypeError("RUNNING ExecutionTask has no Run history");
  let running = await runningTaskById(runtime, taskId);
  if (
    running === null ||
    running.workItem.id !== workItemId ||
    !recoveryOwnerIsAvailable(runtime, taskId, workItemId, roots)
  )
    return null;
  const abandoned = activeExecutionRun(runtime, taskId);
  if (abandoned !== null) {
    await recoverInterruptedExecutionRun(
      runtime,
      abandoned,
      running.approval,
      running.task,
    );
    running = await runningTaskById(runtime, taskId);
  }
  return running;
};

// No productive launch here. Already-admitted interrupted work must settle
// even when provider readiness prevents a replacement Run from starting.
const settleInterruptedExecutionOwners = async (
  runtime: CoordinatorRuntime,
  roots: readonly string[],
): Promise<void> => {
  for (const [taskId, , workItemId] of loadRunningExecutionTaskLinks(
    runtime.database,
  )) {
    if (!executionAdmissionHasCapacity(runtime)) break;
    if (
      !recoveryOwnerIsAvailable(runtime, taskId, workItemId, roots) ||
      activeExecutionRun(runtime, taskId) === null
    )
      continue;
    try {
      await recoverExactRunningTask(runtime, taskId, workItemId, roots);
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      console.error("Order deferred exact execution owner", taskId, error);
    }
  }
};

export const runCoordinatorTick = async (
  runtime: CoordinatorRuntime,
  reconciliationRoots: readonly string[] = runtime.config.repositoryRoots,
  productiveRoots?: () => Promise<readonly string[]>,
): Promise<TickResult> => {
  if (runtime.schedulerStopped) throw new TypeError("SCHEDULER_STOPPED");
  if (runtime.tickActive) throw new TypeError("TICK_ALREADY_ACTIVE");
  runtime.tickActive = true;
  try {
    await reconcilePendingArtifactProposals(runtime, reconciliationRoots);
    requireRuntimeInfrastructureSound(runtime);
    const repositoryRoots =
      productiveRoots === undefined
        ? reconciliationRoots
        : await productiveRoots();
    requireRuntimeInfrastructureSound(runtime);
    // Shutdown has fenced new scheduler-owned work. Do not enter the
    // readiness-independent recovery pass for durable RUNNING history; that
    // history is cold-recovery state, not live effect custody of this stop.
    if (runtime.schedulerStopped)
      return { result: "NO_WORK", executionTaskId: null, runId: null };
    await settleInterruptedExecutionOwners(
      runtime,
      reconciliationRoots.filter((root) => !repositoryRoots.includes(root)),
    );
    // §23: settle exact current QA owners even when no task is runnable.
    await settleAcceptanceOwners(runtime);
    if (runtime.schedulerStopped || repositoryRoots.length === 0)
      return { result: "NO_WORK", executionTaskId: null, runId: null };
    let dispatched: Readonly<{
      executionTaskId: ExecutionTaskId;
      runId: RunId;
    }> | null = null;

    // Recovery and continuation consume the same actual drive capacity as
    // ordinary Start. Resolve DB-only ownership/root before signed bytes.
    const refused = new Set<ExecutionTaskId>();
    const links = loadRunningExecutionTaskLinks(runtime.database);
    const admittedFirstTraversal = new Set<WorkItemId>();
    const attempted = new Set<ExecutionTaskId>();
    // First give each WorkItem one recovery admission; only then consider
    // ordinary/queued work, and finally repeat the recovery/ordinary scans.
    const recover = async (firstTraversal: boolean): Promise<void> => {
      for (const [taskId, , workItemId] of links) {
        if (!executionAdmissionHasCapacity(runtime)) break;
        if (
          attempted.has(taskId) ||
          runtime.executionDrives.has(taskId) ||
          refused.has(taskId) ||
          (firstTraversal && admittedFirstTraversal.has(workItemId))
        )
          continue;
        if (
          !recoveryOwnerIsAvailable(
            runtime,
            taskId,
            workItemId,
            repositoryRoots,
          )
        )
          continue;
        attempted.add(taskId);
        try {
          const running = await recoverExactRunningTask(
            runtime,
            taskId,
            workItemId,
            repositoryRoots,
          );
          if (
            running === null ||
            !recoveryOwnerIsAvailable(
              runtime,
              taskId,
              workItemId,
              repositoryRoots,
            )
          )
            continue;
          const continuation = await continuationForLiveRunningTask(
            runtime,
            running,
          );
          if (continuation === null) continue;
          trackExecutionDrive(runtime, taskId, repositoryRoots, continuation);
          admittedFirstTraversal.add(workItemId);
          if (dispatched === null)
            dispatched = { executionTaskId: taskId, runId: continuation.id };
        } catch (error) {
          rethrowUnprovedInfrastructureFailure(runtime, error);
          if (
            error instanceof TypeError &&
            error.message === "RUNNING ExecutionTask has no Run history"
          )
            throw error;
          refused.add(taskId);
          console.error("Order deferred exact execution owner", taskId, error);
        }
      }
    };
    await recover(true);

    let firstTraversal = true;
    while (executionAdmissionHasCapacity(runtime)) {
      const started = await startEligibleTask(
        runtime,
        repositoryRoots,
        firstTraversal ? admittedFirstTraversal : new Set<WorkItemId>(),
        refused,
      );
      if (started === null) {
        if (firstTraversal) {
          firstTraversal = false;
          await recover(false);
          continue;
        }
        break;
      }
      if (firstTraversal) admittedFirstTraversal.add(started.workItem.id);
      trackExecutionDrive(
        runtime,
        started.task.id,
        repositoryRoots,
        started.run,
      );
      if (dispatched === null) {
        dispatched = {
          executionTaskId: started.task.id,
          runId: started.run.id,
        };
      }
    }

    return dispatched === null
      ? { result: "NO_WORK", executionTaskId: null, runId: null }
      : { result: "STARTED", ...dispatched };
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    throw error;
  } finally {
    releaseCoordinatorDecision(runtime);
  }
};

const startCurrentExecutionTaskUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId: ExecutionTaskId,
): Promise<Run> => {
  if (runtime.tickActive) throw new TypeError("TICK_ALREADY_ACTIVE");
  runtime.tickActive = true;
  try {
    const started = await startExactExecutionTask(
      runtime,
      workItemId,
      executionTaskId,
    );
    trackExecutionDrive(
      runtime,
      started.task.id,
      [started.workItem.repositoryRoot],
      started.run,
    );
    return started.run;
  } finally {
    releaseCoordinatorDecision(runtime);
  }
};

export const startCurrentExecutionTask = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId: ExecutionTaskId,
): Promise<Run> =>
  withWorkItemOperatorMutation(runtime, workItemId, () =>
    startCurrentExecutionTaskUnlocked(runtime, workItemId, executionTaskId),
  );

export const recoverInterruptedRuns = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<void> => {
  if (runtime.tickActive) throw new TypeError("TICK_ALREADY_ACTIVE");
  runtime.tickActive = true;
  try {
    await reconcilePendingArtifactProposals(runtime, repositoryRoots);
    for (const run of loadRunningRuns(runtime.database)) {
      if (run.role !== "STAGE") continue;
      withTransaction(runtime.database, () =>
        settleInterruptedStageRun(runtime, run.id),
      );
    }
    await settleInterruptedExecutionOwners(runtime, repositoryRoots);
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    throw error;
  } finally {
    releaseCoordinatorDecision(runtime);
  }
};

const cancelRunUnlocked = async (
  runtime: CoordinatorRuntime,
  runId: RunId,
): Promise<Run> => {
  const run = getRun(runtime, runId);
  if (run.status !== "RUNNING" && run.status !== "WAITING_FOR_INPUT") {
    throw new TypeError("Run is not cancellable");
  }
  if (
    run.role === "STAGE" &&
    !stageRunCancellationIsAdmitted(run, listRunEvents(runtime, run.id))
  ) {
    throw new TypeError(
      "STAGE Run is not cancellable while a proposal owns attention",
    );
  }
  const approval =
    run.executionTaskId === null
      ? null
      : currentApprovalForWorkItem(runtime, run.workItemId);
  const plan =
    approval === null ? null : await signedPlanBytes(runtime, approval);
  const cancelled = withTransaction(runtime.database, () => {
    const current = getRun(runtime, run.id);
    if (
      current.status !== "RUNNING" &&
      current.status !== "WAITING_FOR_INPUT"
    ) {
      throw new TypeError("Run stopped being cancellable before Cancel commit");
    }
    if (
      current.role === "STAGE" &&
      !stageRunCancellationIsAdmitted(
        current,
        listRunEvents(runtime, current.id),
      )
    ) {
      throw new TypeError(
        "STAGE Run proposal state changed before Cancel commit",
      );
    }
    if (current.executionTaskId !== null) {
      const owner = getWorkItem(runtime, current.workItemId);
      if (
        approval === null ||
        plan === null ||
        currentApprovalForWorkItem(runtime, owner.id)?.id !== approval.id ||
        latestRunForTask(runtime, current.executionTaskId)?.id !== current.id ||
        !runtime.executionDrives.has(current.executionTaskId) ||
        !loadTaskStatesForApproval(runtime.database, approval.id).some(
          ([id, state]) =>
            id === current.executionTaskId && executionTaskActionIsAdmitted(owner, {state}, "CANCEL", current, true),
        )
      ) {
        throw new TypeError(
          "execution cancellation owner changed before Cancel commit",
        );
      }
      markTaskState(runtime, current.executionTaskId, "BLOCKED");
      applyExecutionBlockDecision(runtime, approval, plan);
    }
    return updateRun(runtime, current.id, {
      status: "CANCELLED",
      endedAt: nowIsoDateTime(),
      providerSessionId: null,
    });
  });
  // Cancellation wins the durable race first. Only after the winning Run
  // state is committed may provider/session interruption begin.
  runtime.executionGateAborts.get(run.id)?.abort();
  const active = runtime.activeProviders.get(run.id);
  if (active !== undefined) {
    await active.server.client.session
      .interrupt({ sessionID: active.sessionId, resume: false })
      .catch(() => undefined);
  }
  await stopActiveProvider(runtime, run.id);
  if (run.executionTaskId !== null) {
    await runtime.executionDrives
      .get(run.executionTaskId)
      ?.catch(() => undefined);
  }
  return cancelled;
};

export const cancelRun = (
  runtime: CoordinatorRuntime,
  runId: RunId,
): Promise<Run> => {
  const run = getRun(runtime, runId);
  return withWorkItemOperatorMutation(runtime, run.workItemId, () =>
    cancelRunUnlocked(runtime, runId),
  );
};

const activeRunForTask = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId: ExecutionTaskId,
): boolean =>
  listRuns(runtime, workItemId).some(
    (run) =>
      run.executionTaskId === executionTaskId &&
      (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT"),
  );

const prepareExecutionResume = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  approval: Approval,
  task: ExecutionTask,
  tasks: readonly ExecutionTask[],
  latestRun: Run,
) => {
  const history = runHistoryForTask(runtime, task.id);
  const events = history.flatMap((run) => listRunEvents(runtime, run.id));
  const latestEvents = events.filter((event) => event.runId === latestRun.id);
  const review = loadCandidateReviewEvents(runtime.database, approval.id);
  if (
    !executionTaskActionIsAdmitted(workItem, task, "RESUME", latestRun, false) ||
    latestRun.id !== history.at(-1)?.id ||
    !isPostSignoffRole(latestRun.role) ||
    !["FAILED", "BLOCKED", "COMPLETED", "CANCELLED"].includes(
      latestRun.status,
    ) ||
    runtime.executionDrives.has(task.id) ||
    history.some(
      (run) =>
        runtime.activeProviders.has(run.id) ||
        runtime.activeProviderDrains.has(run.id) ||
        runtime.executionGateAborts.has(run.id) ||
        run.status === "RUNNING" ||
        run.status === "WAITING_FOR_INPUT",
    ) ||
    !executionTaskIsEligible({ ...task, state: "TODO" }, tasks)
  )
    throw new TypeError(
      "execution Resume predecessor or dependencies are not settled",
    );
  const failures = latestEvents.filter(
    (event) => event.event.tag === "EXECUTION_CONTINUATION_FAILED",
  );
  if (failures.length > 1)
    throw new TypeError("ambiguous unresolved continuation failure");
  const failure = failures[0]?.event;
  const submissionId =
    review.length === 0
      ? null
      : linkedSubmission(latestRun, history, events, review);
  const priorRepairs = priorSemanticRepairClassifications(runtime, task.id);
  const exhausted = executionRecoveryBudgetIsExhausted(
    latestRun,
    history,
    latestEvents,
    priorRepairs,
  );
  if (
    exhausted ||
    !executionResumeIsAllowed({
      workItemStatus: workItem.status,
      taskState: task.state,
      approvalCurrent: true,
      blockerResolved:
        failure?.tag === "EXECUTION_CONTINUATION_FAILED"
          ? failure.classification === "PRECONDITION_FAILED" ||
            failure.classification === "ENVIRONMENT_BLOCKED"
          : executionBlockerResolved({
              taskId: task.id,
              history,
              materialFresh: true,
            }),
    })
  )
    throw new TypeError("execution Resume preconditions are not satisfied");
  await observeExecutionAuthorityCurrentness(runtime, workItem.id, approval.id);
  if (
    failure?.tag === "EXECUTION_CONTINUATION_FAILED" ||
    submissionId !== null
  ) {
    if (!executionAdmissionHasCapacity(runtime))
      throw new TypeError("execution Resume capacity unavailable");
    const entitlement =
      failure?.tag === "EXECUTION_CONTINUATION_FAILED"
        ? entitledExecutionContinuation({
            task: { ...task, state: "RUNNING" },
            latestRun,
            runHistory: history,
            runEvents: latestEvents,
            priorRepairClassifications: priorRepairs,
          })
        : {
            executionTaskId: task.id,
            role: latestRun.role,
            triggerEventId: latestRun.triggerEventId,
          };
    if (
      entitlement === null ||
      (failure?.tag === "EXECUTION_CONTINUATION_FAILED" &&
        (entitlement.role !== failure.nextRole ||
          entitlement.triggerEventId !== failure.triggerEventId)) ||
      (submissionId !== null &&
        (entitlement.role === "BUILDER" || entitlement.triggerEventId === null))
    )
      throw new TypeError("execution Resume successor entitlement unavailable");
    const binding = readInstructionBindingRoot(runtime, latestRun, approval.id);
    const methods = binding.methods.filter(
      (method) =>
        method.kind === workItemKindForSchema(workItem.schemaId) &&
        method.stage === "EXECUTION" &&
        method.role === entitlement.role &&
        method.qa === (submissionId !== null),
    );
    if (
      methods.length !== 1 ||
      methods[0]?.model === undefined ||
      methods[0]?.modelOrigin === undefined
    )
      throw new TypeError("execution Resume retained method/model unavailable");
    const context = await approvalContext(
      runtime,
      approval,
      task,
      entitlement.role,
      submissionId === null
        ? undefined
        : { submissionId, triggerEventId: entitlement.triggerEventId! },
    );
    return { entitlement, context, submissionId, history, events, review };
  }
  await approvalContext(runtime, approval, task, "BUILDER");
  return {
    entitlement: null,
    context: null,
    submissionId: null,
    history,
    events,
    review,
  };
};

const resumeExecutionWorkItemUnlocked = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  executionTaskId: ExecutionTaskId,
  expected?: Readonly<{ approvalId: Approval["id"]; runId: RunId }>,
): Promise<WorkItem> => {
  // Execution recovery never infers a task from ordering: identity must be
  // exact, current and actually blocked. Siblings remain independently owned.
  if (
    activeRunForTask(runtime, workItem.id, executionTaskId) ||
    runtime.executionDrives.has(executionTaskId)
  ) {
    throw new TypeError("selected execution task has an active Run");
  }
  const approval = currentApprovalForWorkItem(runtime, workItem.id);
  if (approval === null)
    throw new TypeError("blocked execution has no Approval");
  const tasks = await canonicalTasksForApproval(runtime, approval);
  const task = tasks.find((candidate) => candidate.id === executionTaskId);
  if (task === undefined) {
    throw new TypeError(
      "execution task does not belong to the current Approval",
    );
  }
  if (task.approvalId !== approval.id || approval.workItemId !== workItem.id) {
    throw new TypeError(
      "execution task identity is unresolved for this Approval",
    );
  }
  if (task.state !== "BLOCKED") {
    throw new TypeError("selected execution task is not blocked");
  }
  const latestRun = latestRunForTask(runtime, task.id);
  if (
    expected !== undefined &&
    (approval.id !== expected.approvalId || latestRun?.id !== expected.runId)
  ) {
    throw new TypeError("execution Resume predecessor is stale");
  }
  if (latestRun === null)
    throw new TypeError("execution Resume predecessor missing");
  if (runtime.tickActive) throw new TypeError("TICK_ALREADY_ACTIVE");
  runtime.tickActive = true;
  try {
    const prepared = await prepareExecutionResume(
      runtime,
      workItem,
      approval,
      task,
      tasks,
      latestRun,
    );
    const before = canonicalJson(
      tasks.map((value) => [value.id, value.state]).sort(),
    );
    const result = withTransaction(runtime.database, () => {
      const current = getWorkItem(runtime, workItem.id);
      const currentHistory = runHistoryForTask(runtime, task.id);
      if (
        canonicalJson(current) !== canonicalJson(workItem) ||
        canonicalJson(currentApprovalForWorkItem(runtime, current.id)) !==
          canonicalJson(approval) ||
        canonicalJson(
          loadTaskStatesForApproval(runtime.database, approval.id)
            .map((value) => [...value])
            .sort(),
        ) !== before ||
        canonicalJson(currentHistory) !== canonicalJson(prepared.history) ||
        canonicalJson(
          currentHistory.flatMap((run) => listRunEvents(runtime, run.id)),
        ) !== canonicalJson(prepared.events) ||
        canonicalJson(
          loadCandidateReviewEvents(runtime.database, approval.id),
        ) !== canonicalJson(prepared.review) ||
        runtime.executionDrives.has(task.id) ||
        currentHistory.some(
          (run) =>
            runtime.activeProviders.has(run.id) ||
            runtime.activeProviderDrains.has(run.id) ||
            runtime.executionGateAborts.has(run.id),
        )
      )
        throw new TypeError("execution Resume owner changed before commit");
      let next: Run | null = null;
      if (prepared.entitlement !== null && prepared.context !== null) {
        if (!executionAdmissionHasCapacity(runtime))
          throw new TypeError("execution Resume capacity unavailable");
        next = createExecutionRun(
          runtime,
          current,
          task,
          approval,
          prepared.entitlement.role,
          prepared.entitlement.triggerEventId,
          prepared.context.contextHash,
          prepared.submissionId !== null,
        );
        if (
          prepared.submissionId !== null &&
          prepared.review.some(
            (entry) =>
              entry.event.tag === "REVIEW_STARTED" &&
              entry.event.runId === latestRun.id &&
              entry.event.submissionId === prepared.submissionId,
          )
        ) {
          storeCandidateReviewEvent(runtime.database, {
            id: newCandidateReviewEventId(),
            approvalId: approval.id,
            sequence: prepared.review.length + 1,
            occurredAt: nowIsoDateTime(),
            actor: null,
            event: {
              tag: "REVIEW_STARTED",
              submissionId: prepared.submissionId,
              runId: next.id,
            },
          });
        }
      }
      markTaskState(runtime, task.id, next === null ? "TODO" : "RUNNING");
      if (current.status === "BLOCKED")
        updateWorkItemLifecycle(
          runtime.database,
          current.id,
          transitionWorkItem(current, { tag: "RESUME_CURRENT_OWNER" }),
        );
      return { item: getWorkItem(runtime, current.id), next };
    });
    if (result.next !== null)
      trackExecutionDrive(
        runtime,
        task.id,
        [workItem.repositoryRoot],
        result.next,
      );
    return result.item;
  } finally {
    releaseCoordinatorDecision(runtime);
  }
};

const resumeWorkItemUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId?: ExecutionTaskId,
  expected?: Readonly<{ approvalId: Approval["id"]; runId: RunId }>,
): Promise<WorkItem> => {
  const stored = getWorkItem(runtime, workItemId);
  const workItem =
    stored.stage === "EXECUTION"
      ? stored
      : (await revalidateWorkItemSource(runtime, workItemId)).workItem;
  if (workItem.stage !== "EXECUTION") {
    if (workItem.status !== "BLOCKED")
      throw new TypeError("WorkItem is not blocked");
    if (executionTaskId !== undefined) {
      throw new TypeError(
        "non-execution Resume cannot select an execution task",
      );
    }
    if (
      !nonExecutionResumeIsAdmitted(workItem, listRuns(runtime, workItem.id))
    ) {
      throw new TypeError("WorkItem cannot resume while a Run is active");
    }
    return withTransaction(runtime.database, () => {
      const current = getWorkItem(runtime, workItem.id);
      if (
        !nonExecutionResumeIsAdmitted(current, listRuns(runtime, current.id))
      ) {
        throw new TypeError("a Run became active before Resume commit");
      }
      const transition = transitionWorkItem(current, {
        tag: "RESUME_CURRENT_OWNER",
      });
      updateWorkItemLifecycle(runtime.database, current.id, transition);
      return getWorkItem(runtime, current.id);
    });
  }

  if (executionTaskId === undefined) {
    throw new TypeError(
      "execution Resume requires an exact execution task identity",
    );
  }
  return resumeExecutionWorkItemUnlocked(
    runtime,
    workItem,
    executionTaskId,
    expected,
  );
};

export const resumeWorkItem = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  executionTaskId?: ExecutionTaskId,
  expected?: Readonly<{ approvalId: Approval["id"]; runId: RunId }>,
): Promise<WorkItem> =>
  (async () => {
    const resumed = await withWorkItemOperatorMutation(
      runtime,
      workItemId,
      () =>
        resumeWorkItemUnlocked(runtime, workItemId, executionTaskId, expected),
    );
    requestCoalescedRefill(runtime);
    return resumed;
  })();

type ExecutionTaskActionContext = Readonly<{
  runtime: CoordinatorRuntime;
  workItem: WorkItem;
  approval: Approval;
  tasks: readonly ExecutionTask[];
  task: ExecutionTask;
  latestRun: Run | null;
  latestRunEvents: readonly RunEvent[];
  history: readonly Run[];
  continuation: ReturnType<typeof entitledExecutionContinuation>;
  active: boolean;
}>;

const assertIdleApprovalEffects = (
  runtime: CoordinatorRuntime,
  approval: Approval,
): void => {
  const taskIds = new Set(
    loadTaskStatesForApproval(runtime.database, approval.id).map(([id]) => id),
  );
  if (
    [...taskIds].some((id) => runtime.executionDrives.has(id)) ||
    listRuns(runtime, approval.workItemId).some(
      (run) =>
        run.status === "RUNNING" ||
        run.status === "WAITING_FOR_INPUT" ||
        runtime.activeProviders.has(run.id) ||
        runtime.activeProviderDrains.has(run.id) ||
        runtime.executionGateAborts.has(run.id) ||
        runtime.stageTurnTasks.has(run.id),
    )
  )
    throw new TypeError("Approval still owns active or undrained effects");
};

const assertExecutionTaskActionEligibility = async (
  context: ExecutionTaskActionContext,
  action: ExecutionTaskAction,
): Promise<void> => {
  const {
    runtime,
    workItem,
    approval,
    tasks,
    task,
    latestRun,
    latestRunEvents,
    continuation,
    active,
  } = context;
  switch (action) {
    case "START":
      if (
        !executionTaskActionIsAdmitted(workItem, task, action, latestRun, active) ||
        !executionTaskIsEligible(task, tasks) ||
        runtime.executionDrives.has(task.id) ||
        runtime.tickActive ||
        !executionAdmissionHasCapacity(runtime)
      ) {
        throw new TypeError("execution START is not currently admissible");
      }
      await approvalContext(runtime, approval, task, "BUILDER");
      break;
    case "CONTINUE":
      if (
        !executionTaskActionIsAdmitted(workItem, task, action, latestRun, active) ||
        latestRun === null ||
        (continuation === null &&
          !executionRecoveryBudgetIsExhausted(
            latestRun,
            context.history,
            latestRunEvents,
            priorSemanticRepairClassifications(runtime, task.id),
          )) ||
        (!runtime.executionDrives.has(task.id) &&
          !executionAdmissionHasCapacity(runtime))
      ) {
        throw new TypeError("execution CONTINUE is not currently admissible");
      }
      break;
    case "RESUME":
      if (!executionTaskActionIsAdmitted(workItem, task, action, latestRun, active) || latestRun === null || runtime.tickActive)
        throw new TypeError("execution RESUME is not currently admissible");
      await prepareExecutionResume(
        runtime,
        workItem,
        approval,
        task,
        tasks,
        latestRun,
      );
      break;
    case "CANCEL":
      if (
        !executionTaskActionIsAdmitted(workItem, task, action, latestRun, active) ||
        !runtime.executionDrives.has(task.id)
      ) {
        throw new TypeError("execution CANCEL is not currently admissible");
      }
      await signedPlanBytes(runtime, approval);
      break;
    case "RETURN_EXHAUSTED": {
      assertIdleApprovalEffects(runtime, approval);
      if (
        !executionTaskActionIsAdmitted(workItem, task, action, latestRun, active) ||
        latestRun === null ||
        !executionAggregateIsBlocked(tasks) ||
        !executionRecoveryBudgetIsExhausted(
          latestRun,
          context.history,
          latestRunEvents,
          priorSemanticRepairClassifications(runtime, task.id),
        )
      )
        throw new TypeError(
          "execution exhausted-budget return is not currently admissible",
        );
      break;
    }
  }
};

const recheckExecutionTaskActionObservation = async (
  input: Readonly<{
    runtime: CoordinatorRuntime;
    workItemId: WorkItemId;
    workItem: WorkItem;
    approval: Approval;
    task: ExecutionTask;
    tasks: readonly ExecutionTask[];
    latestRun: Run | null;
    latestRunEvents: readonly RunEvent[];
    latestSequence: number;
    driveOwners: ReadonlyMap<ExecutionTaskId, Promise<void>>;
    qaHistory: readonly CandidateReviewEvent[];
  }>,
): Promise<ExecutionTask> => {
  const {
    runtime,
    workItemId,
    workItem,
    approval,
    task,
    tasks,
    latestRun,
    latestRunEvents,
    latestSequence,
    driveOwners,
    qaHistory,
  } = input;
  // Keep the observation read-only: freshness and task proof precede the
  // synchronous identity snapshots and final comparison.
  const freshness = await approvalFreshness(runtime, approval);
  if (!freshness.fresh)
    throw staleAuthorityFailure(
      routeApprovalStale(freshness.changedOwners),
      "action eligibility Approval material became stale during observation",
    );
  const finalTasks = await listExecutionTasks(runtime, workItemId);
  const observedWorkItem = getWorkItem(runtime, workItemId);
  const observedApproval = currentApprovalForWorkItem(runtime, workItemId);
  const observedLatestRun = latestRunForTask(runtime, task.id);
  const observedEvents =
    observedLatestRun === null
      ? []
      : listRunEvents(runtime, observedLatestRun.id);
  const finalTask = finalTasks.find((candidate) => candidate.id === task.id);
  if (
    observedWorkItem.stage !== workItem.stage ||
    observedWorkItem.status !== workItem.status ||
    observedApproval === null ||
    canonicalJson(observedApproval) !== canonicalJson(approval) ||
    canonicalJson(observedLatestRun) !== canonicalJson(latestRun) ||
    canonicalJson(finalTasks) !== canonicalJson(tasks) ||
    canonicalJson(loadCandidateReviewEvents(runtime.database, approval.id)) !==
      canonicalJson(qaHistory) ||
    runtime.executionDrives.size !== driveOwners.size ||
    [...driveOwners].some(
      ([id, drive]) => runtime.executionDrives.get(id) !== drive,
    ) ||
    (observedEvents.at(-1)?.sequence ?? 0) !== latestSequence ||
    canonicalJson(observedEvents) !== canonicalJson(latestRunEvents) ||
    finalTask === undefined ||
    canonicalJson(finalTask) !== canonicalJson(task)
  ) {
    throw new TypeError("action eligibility changed during observation");
  }
  return finalTask;
};

/** Read-only, exact action admission used by the daemon transport. */
export const observeExecutionTaskActionEligibility = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  taskId: ExecutionTaskId,
  action: ExecutionTaskAction,
  expectedApprovalId: Approval["id"],
  expectedRunId: RunId | null,
  expectedRunEventSequence: number,
): Promise<ExecutionTask> => {
  const workItem = getWorkItem(runtime, workItemId);
  if (workItem.stage !== "EXECUTION") {
    throw new TypeError("action eligibility requires an EXECUTION WorkItem");
  }
  const approval = currentApprovalForWorkItem(runtime, workItemId);
  if (approval === null || approval.id !== expectedApprovalId) {
    throw new TypeError("action eligibility Approval is stale");
  }
  const tasks = await listExecutionTasks(runtime, workItemId);
  const task = tasks.find((candidate) => candidate.id === taskId);
  if (task === undefined || task.approvalId !== approval.id) {
    throw new TypeError("action eligibility task is not current");
  }
  const latestRun = latestRunForTask(runtime, task.id);
  const latestRunEvents =
    latestRun === null ? [] : listRunEvents(runtime, latestRun.id);
  const latestSequence = latestRunEvents.at(-1)?.sequence ?? 0;
  if (
    (latestRun?.id ?? null) !== expectedRunId ||
    latestSequence !== expectedRunEventSequence
  ) {
    throw new TypeError("action eligibility Run predecessor is stale");
  }
  const driveOwners = new Map(runtime.executionDrives);
  const qaHistory = loadCandidateReviewEvents(runtime.database, approval.id);
  await revalidateWorkItemSource(runtime, workItemId);
  const freshness = await approvalFreshness(runtime, approval);
  if (!freshness.fresh)
    throw staleAuthorityFailure(
      routeApprovalStale(freshness.changedOwners),
      "action eligibility Approval material is stale",
    );

  const history = runHistoryForTask(runtime, task.id);
  const continuation =
    latestRun === null
      ? null
      : entitledExecutionContinuation({
          task,
          latestRun,
          runHistory: history,
          runEvents: latestRunEvents,
          priorRepairClassifications: priorSemanticRepairClassifications(
            runtime,
            task.id,
          ),
        });
  const active =
    latestRun !== null &&
    (latestRun.status === "RUNNING" ||
      latestRun.status === "WAITING_FOR_INPUT");
  await assertExecutionTaskActionEligibility(
    {
      runtime,
      workItem,
      approval,
      tasks,
      task,
      latestRun,
      latestRunEvents,
      history,
      continuation,
      active,
    },
    action,
  );
  return recheckExecutionTaskActionObservation({
    runtime,
    workItemId,
    workItem,
    approval,
    task,
    tasks,
    latestRun,
    latestRunEvents,
    latestSequence,
    driveOwners,
    qaHistory,
  });
};

export const reconcileExecutionAuthority = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: Extract<
    ReconcileWorkItemAuthority,
    { expectedApprovalId: Approval["id"] }
  >,
): Promise<WorkItem> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const item = getWorkItem(runtime, workItemId);
    const approval = currentApprovalForWorkItem(runtime, workItemId);
    if (
      item.stage !== "EXECUTION" ||
      approval === null ||
      approval.id !== command.expectedApprovalId ||
      "expectedReviewSequence" in command
    )
      throw new TypeError("execution reconciliation owner changed");
    assertIdleApprovalEffects(runtime, approval);
    const snapshot = () =>
      canonicalJson({
        item: getWorkItem(runtime, workItemId),
        approval: currentApprovalForWorkItem(runtime, workItemId),
        tasks: loadTaskStatesForApproval(runtime.database, approval.id),
        runs: listRuns(runtime, workItemId).map((run) => ({
          run,
          events: listRunEvents(runtime, run.id),
        })),
        review: loadCandidateReviewEvents(runtime.database, approval.id),
      });
    const before = snapshot();
    if ("reason" in command) {
      await observeExecutionTaskActionEligibility(
        runtime,
        workItemId,
        command.executionTaskId,
        "RETURN_EXHAUSTED",
        approval.id,
        command.expectedRunId,
        listRunEvents(runtime, command.expectedRunId).at(-1)?.sequence ?? 0,
      );
    } else {
      try {
        await observeExecutionAuthorityCurrentness(
          runtime,
          workItemId,
          approval.id,
        );
        throw new TypeError("execution authority is current");
      } catch (error) {
        if (staleAuthorityOwnerForFailure(error) !== command.expectedOwner)
          throw error;
      }
    }
    return withTransaction(runtime.database, () => {
      assertIdleApprovalEffects(runtime, approval);
      if (snapshot() !== before)
        throw new TypeError(
          "execution reconciliation owner changed during proof",
        );
      blockOldApprovalAndReturn(
        runtime,
        approval,
        "reason" in command ? "PLAN" : command.expectedOwner,
      );
      return getWorkItem(runtime, workItemId);
    });
  });

export const schedulerIntervalMillis = 3_600_000;

export type CoordinatorTick = () => Promise<TickResult>;

const defaultCoordinatorTick =
  (runtime: CoordinatorRuntime): CoordinatorTick =>
  () =>
    runCoordinatorTick(runtime);

export const armScheduler = (
  runtime: CoordinatorRuntime,
  tick: CoordinatorTick = defaultCoordinatorTick(runtime),
): void => {
  if (runtime.schedulerStopped) return;
  if (!continuationWake.has(runtime)) {
    continuationWake.set(runtime, {
      tick,
      pending: false,
      immediateScheduled: false,
      paused: false,
      inFlight: null,
    });
  }
  scheduleCoordinatorWake(runtime);
};

export const startCoordinatorScheduler = async (
  runtime: CoordinatorRuntime,
  tick: CoordinatorTick = defaultCoordinatorTick(runtime),
  initialTick: CoordinatorTick = tick,
): Promise<void> => {
  requireRuntimeInfrastructureSound(runtime);
  const previous = continuationWake.get(runtime);
  if (runtime.tickActive || previous?.inFlight != null)
    throw new TypeError("TICK_ALREADY_ACTIVE");
  clearCoordinatorTimer(runtime);
  runtime.schedulerStopped = false;
  const state: CoordinatorWake = {
    tick,
    pending: previous?.pending ?? false,
    immediateScheduled: false,
    paused: false,
    inFlight: null,
  };
  continuationWake.set(runtime, state);
  const initial = Promise.resolve().then(initialTick);
  state.inFlight = initial;
  try {
    await initial;
  } catch (error) {
    if (continuationWake.get(runtime) === state)
      continuationWake.delete(runtime);
    throw error;
  } finally {
    state.inFlight = null;
  }
  if (continuationWake.get(runtime) === state) armScheduler(runtime, tick);
};

export const stopCoordinatorScheduler = async (
  runtime: CoordinatorRuntime,
): Promise<void> => {
  runtime.schedulerStopped = true;
  const state = continuationWake.get(runtime);
  if (state !== undefined) {
    state.paused = true;
    state.pending = false;
  }
  clearCoordinatorTimer(runtime);
  try {
    // Stop live effects before awaiting scheduler bookkeeping. An in-flight
    // decision pass may be settling a cold owner whose stale effect custody
    // must be interrupted before that pass can release its decision lock.
    for (const controller of runtime.executionGateAborts.values())
      controller.abort();
    const stops = await Promise.allSettled(
      [...runtime.activeProviders.keys()].map((runId) =>
        stopActiveProvider(runtime, runId),
      ),
    );
    const failed = stops.filter((result) => result.status === "rejected");
    if (failed.length !== 0)
      throw new AggregateError(
        failed.map((result) => result.reason),
        "provider drainage failed",
      );
    await state?.inFlight?.catch(() => undefined);
    while (runtime.tickActive) await Bun.sleep(10);
    continuationWake.delete(runtime);
    await Promise.all(
      [...runtime.stageTurnTasks.values()].map((task) =>
        task.catch(() => undefined),
      ),
    );
    await waitForExecutionDrains(runtime);
    if (
      runtime.activeProviders.size !== 0 ||
      runtime.activeProviderDrains.size !== 0 ||
      runtime.executionGateAborts.size !== 0 ||
      runtime.stageTurnTasks.size !== 0
    )
      throw new TypeError("coordinator effect drain remains unproved");
  } catch (error) {
    throw latchRuntimeInfrastructureFault(runtime, error);
  }
  // Live Settings rearm is not invocation shutdown. The daemon/DB owner
  // releases the state-root claim only after all effects and DB are closed.
};

export const readArtifactContent = async (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
): Promise<Uint8Array> => {
  const artifact = getArtifact(runtime, artifactRefId);
  const workItem = getWorkItem(runtime, artifact.workItemId);
  return readArtifactBytes(
    runtime.stateRoot,
    workItem.repositoryRoot,
    artifact,
  );
};

const saveArtifactContentUnlocked = async (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
  input: ExpectedHashMarkdownWrite,
): Promise<ExpectedHashWriteResult> => {
  const command = ExpectedHashMarkdownWriteSchema.parse(input);
  const artifact = getArtifact(runtime, artifactRefId);
  const validated = await revalidateWorkItemSource(
    runtime,
    artifact.workItemId,
  );
  const workItem = validated.workItem;

  if (
    listRuns(runtime, workItem.id).some(
      (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
    )
  ) {
    throw new TypeError(
      "lifecycle Markdown cannot change while a Run is active",
    );
  }
  if (workItem.stage === "EXECUTION" || workItem.stage === "COMPLETE") {
    throw new TypeError(
      "lifecycle Markdown is read-only in EXECUTION/COMPLETE",
    );
  }
  if (!artifactDirectEditIsAllowed(workItem, artifact)) {
    throw new TypeError(
      "ArtifactRef is not directly editable in the current WorkItem state",
    );
  }
  const owner = artifactReturnOwner(artifact);
  const manifest = requireSelectedRepositorySourcePaths(
    runtime,
    workItem.repositoryRoot,
  );
  const requireOwner = (): WorkItem => {
    requireRuntimeInfrastructureSound(runtime);
    requireSelectedRepositorySourcePaths(
      runtime,
      workItem.repositoryRoot,
      manifest.sha256,
    );
    const current = getWorkItem(runtime, workItem.id);
    if (
      canonicalJson(current) !== canonicalJson(workItem) ||
      canonicalJson(getArtifact(runtime, artifact.id)) !==
        canonicalJson(artifact) ||
      sha256(
        readWorkingTreeFile(workItem.repositoryRoot, workItem.sourcePath),
      ) !== workItem.sourceSha256 ||
      !artifactDirectEditIsAllowed(current, artifact) ||
      listRuns(runtime, current.id).some(
        (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
      )
    )
      throw new TypeError("lifecycle Markdown mutation owner changed");
    return current;
  };
  requireOwner();
  const currentHash = sha256(
    readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath),
  );
  if (
    command.expectedSha256 !== artifact.sha256 ||
    currentHash !== artifact.sha256
  ) {
    return ExpectedHashWriteResultSchema.parse({
      tag: "STALE",
      currentSha256: currentHash,
    });
  }

  let result: ExpectedHashWriteResult;
  const effect = "lifecycle Markdown " + artifact.repositoryPath;
  try {
    result = replaceWorkingTreeMarkdown(
      workItem.repositoryRoot,
      artifact.repositoryPath,
      command.expectedSha256,
      command.markdown,
    );
  } catch (error) {
    if (isFilePublicationUncertain(error))
      throw sourceSettlementFailure(
        runtime,
        workItem.projectId,
        workItem.sourcePath,
        workItem.id,
        error,
        effect,
      );
    throw error;
  }
  if (result.tag === "STALE") return result;

  const nextArtifact = ArtifactRefSchema.parse({
    ...artifact,
    id: newArtifactRefId(),
    sha256: result.sha256,
    gitCommit: null,
  });
  settlePublishedSourceMutation(runtime, workItem, effect, () => {
    const current = requireOwner();
    if (
      sha256(
        readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath),
      ) !== nextArtifact.sha256
    )
      throw new TypeError(
        "lifecycle Markdown publication identity changed before settlement",
      );
    const transition = transitionWorkItem(current, {
      tag: "LIFECYCLE_ARTIFACT_CHANGED",
      owner,
    });
    storeArtifact(runtime.database, nextArtifact);
    updateWorkItemLifecycle(runtime.database, current.id, transition);
  });
  return result;
};

export const saveArtifactContent = (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
  input: ExpectedHashMarkdownWrite,
): Promise<ExpectedHashWriteResult> => {
  const artifact = getArtifact(runtime, artifactRefId);
  return withWorkItemOperatorMutation(runtime, artifact.workItemId, () =>
    withRepositoryMutation(
      runtime,
      getWorkItem(runtime, artifact.workItemId).repositoryRoot,
      [artifact.repositoryPath],
      () => saveArtifactContentUnlocked(runtime, artifactRefId, input),
    ),
  );
};

export {
  createCoordinatorRuntime,
  type CoordinatorRuntime,
} from "./runtime.ts";
export {
  getRun,
  listRunEvents,
  listRuns,
  readReferencedEvidence,
} from "./run.ts";
export {
  computeSignoffPackage,
  getWorkItem,
  listArtifacts,
  listExecutionTasks,
  observeCurrentApproval,
  observeExecutionAuthorityCurrentness,
  observeApprovalHistory,
  observeApprovalArtifacts,
  observeCandidateReviewEvents,
  acceptanceObservationCodeForFailure,
  reconcileWorkItemAuthority,
  signoffPackageForWorkItem,
  observeSignoffPackageArtifacts,
} from "./authority.ts";

export const signOffWorkItem = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedPackageHash: Sha256,
  approvedBy: string,
): Promise<Approval> => {
  const approval = await commitSignOffWorkItem(
    runtime,
    workItemId,
    expectedPackageHash,
    approvedBy,
  );
  requestCoalescedRefill(runtime);
  return approval;
};
export {
  adoptArtifactProposal,
  observeProposalAdoptionEligibility,
  readArtifactProposalTarget,
  rejectArtifactProposal,
  startStageRun,
  startAcceptedConformanceRun,
  resumeStageAfterSourceWrite,
  submitRunInput,
  submitStageDecision,
  observeStageAuthorityCurrentness,
  reconcileStageAuthority,
} from "./stage.ts";
