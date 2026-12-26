import type { QueryClient } from "@tanstack/react-query";
import { canonicalJson } from "../../src/core/canonical.ts";
import type {
  AbsoluteDirectoryPath,
  Approval,
  ApprovalId,
  ArtifactRefId,
  AuthorityRef,
  CandidateReviewEvent,
  CandidateReviewEventId,
  EvidencePath,
  ExecutionTask,
  ExecutionTaskAction,
  ExecutionTaskId,
  OpenCodeAccountLoginAttemptId,
  ProjectId,
  RunEvent,
  RunEventId,
  RunId,
  Sha256,
  WorkItem,
  WorkItemId,
} from "../../src/core/contracts.ts";

// One Run-local cache meaning for every full read, accepted event and terminal
// catch-up. Conflicting immutable events are not resolved by last-write-wins.
export const mergeRunEvents = (
  current: readonly RunEvent[] | undefined,
  incoming: readonly RunEvent[],
): readonly RunEvent[] => {
  const byId = new Map<RunEvent["id"], RunEvent>();
  const bySequence = new Map<number, RunEvent>();
  const owner = current?.[0]?.runId ?? incoming[0]?.runId ?? null;
  for (const event of [...(current ?? []), ...incoming]) {
    if (event.runId !== owner || !Number.isSafeInteger(event.sequence) || event.sequence < 1)
      throw new TypeError("RunEvent cache contains an invalid Run identity or sequence");
    const byIdentity = byId.get(event.id);
    const byPosition = bySequence.get(event.sequence);
    if (
      (byIdentity !== undefined && canonicalJson(byIdentity) !== canonicalJson(event)) ||
      (byPosition !== undefined && canonicalJson(byPosition) !== canonicalJson(event))
    )
      throw new TypeError("RunEvent cache has conflicting immutable event identity or payload");
    byId.set(event.id, event);
    bySequence.set(event.sequence, event);
  }
  return [...byId.values()].sort((left, right) => left.sequence - right.sequence);
};

export const shareRunEventQueryData = (previous: unknown, next: unknown): unknown =>
  Array.isArray(next)
    ? mergeRunEvents(
        Array.isArray(previous) ? (previous as readonly RunEvent[]) : undefined,
        next as readonly RunEvent[],
      )
    : next;

// A manually accepted event can make a sparse query successful; only the
// exact per-Run contiguous prefix is usable as current workflow proof.
export const runEventHistoryIsContiguous = (events: readonly RunEvent[] | undefined, runId: RunId): boolean => {
  if (events === undefined) return false;
  const ids = new Set<RunEvent["id"]>();
  return [...events]
    .sort((a, b) => a.sequence - b.sequence)
    .every((event, index) => {
      if (event.runId !== runId || event.sequence !== index + 1 || ids.has(event.id)) return false;
      ids.add(event.id);
      return true;
    });
};

export const workbenchQueryKeys = {
  workItems: ["workItems"] as const,
  workItemRoot: ["workItem"] as const,
  projects: ["projects"] as const,
  workItemSchemas: ["workItemSchemas"] as const,
  workItemSourceDiagnostics: ["workItemSourceDiagnostics"] as const,
  settingsConfig: ["settings", "config"] as const,
  settingsAgentInstructions: ["settings", "agentInstructions"] as const,
  /**
   * P6 §35.3/§35.12: a Project-qualified readiness projection is a distinct
   * cache identity from the unscoped shared v3 document. Both exact ProjectId
   * and canonical repositoryRoot fence it, so A→B→A switching, a reused id at a
   * different root, and a returned unscoped PUT body can never be mistaken for
   * another Project's readiness. The shared prefix keeps a successful document
   * mutation invalidating every projection below it.
   */
  settingsAgentInstructionsProject: (projectId: ProjectId, repositoryRoot: AbsoluteDirectoryPath | string) =>
    ["settings", "agentInstructions", "project", projectId, repositoryRoot] as const,
  settingsReadiness: ["settings", "readiness"] as const,
  settingsRepositories: ["settings", "repositories"] as const,
  settingsModels: ["settings", "models"] as const,
  workItemSourceRoot: ["workItemSource"] as const,
  workItemDocumentationGitStatusRoot: ["workItemDocumentationGitStatus"] as const,
  openCodeAccountState: ["openCodeAccountState"] as const,
  lifecycleArtifactsRoot: ["lifecycleArtifacts"] as const,
  signoffPackageRoot: ["signoffPackage"] as const,
  currentApprovalRoot: ["currentApproval"] as const,
  approvalsRoot: ["approvals"] as const,
  runEventsRoot: ["runEvents"] as const,
  proposalEligibilityRoot: ["proposalEligibility"] as const,
  stageDecisionRoot: ["stageDecision"] as const,
  qaHoldRoot: ["qaHold"] as const,

  workItem: (workItemId: WorkItemId) => ["workItem", workItemId] as const,
  workItemDecisions: (workItemId: WorkItemId) => ["workItem", workItemId, "decisions"] as const,
  // Bound the observation to the exact stage and expected owner only. The
  // poll-derived stage sequence/status are deliberately excluded: a new 1s poll
  // must not remount the single canonical authority observation and blank its
  // current stale owner. Freshness comes from the query's bounded refetch.
  authorityCurrentness: (workItemId: WorkItemId, stage: WorkItem["stage"], identity: string | null) =>
    ["workItem", workItemId, "authority-currentness", stage, identity] as const,
  workItemSource: (workItemId: WorkItemId) => ["workItemSource", workItemId] as const,
  workItemDocumentationGitStatus: (workItemId: WorkItemId) => ["workItemDocumentationGitStatus", workItemId] as const,
  workItemsIncludingArchived: ["workItems", "includeArchived"] as const,
  openCodeAccountLogin: (attemptId: OpenCodeAccountLoginAttemptId | null) =>
    ["openCodeAccountLogin", attemptId] as const,
  lifecycleArtifacts: (workItemId: WorkItemId) => ["lifecycleArtifacts", workItemId] as const,
  signoffPackage: (workItemId: WorkItemId) => ["signoffPackage", workItemId] as const,
  observedSignoffPackage: (workItemId: WorkItemId, packageHash: Sha256) =>
    ["observedSignoffPackage", workItemId, packageHash] as const,
  signoffPackageArtifacts: (workItemId: WorkItemId, packageHash: Sha256 | null) =>
    // Exact observed closure is independently keyed: invalidating the current
    // package must not refetch a previously observed hash before its replacement.
    ["signoffPackageArtifacts", workItemId, packageHash] as const,
  currentApproval: (workItemId: WorkItemId) => ["currentApproval", workItemId] as const,
  approvals: (workItemId: WorkItemId) => ["approvals", workItemId] as const,
  approvalArtifacts: (workItemId: WorkItemId, approvalId: ApprovalId | null) =>
    ["approvals", workItemId, approvalId, "artifacts"] as const,
  approvalCriterion: (
    workItemId: WorkItemId,
    approvalId: ApprovalId,
    taskId: ExecutionTaskId,
    acceptanceRef: AuthorityRef,
  ) => ["approvals", workItemId, approvalId, "artifacts", taskId, acceptanceRef] as const,
  qaHistory: (workItemId: WorkItemId, approvalId: ApprovalId | null) =>
    ["approvals", workItemId, approvalId, "qa-events"] as const,
  qaProofRoot: (workItemId: WorkItemId) => ["qaProof", workItemId] as const,
  qaProof: (workItemId: WorkItemId, approvalId: ApprovalId | null, sequence: number | null) =>
    ["qaProof", workItemId, approvalId, sequence] as const,
  tasks: (workItemId: WorkItemId) => ["tasks", workItemId] as const,
  approvalTasks: (workItemId: WorkItemId, approvalId: ApprovalId | null) => ["tasks", workItemId, approvalId] as const,
  taskAction: (
    workItemId: WorkItemId,
    task: ExecutionTask | null,
    action: ExecutionTaskAction | null,
    runId: RunId | null,
    sequence: number,
  ) =>
    [
      "tasks",
      workItemId,
      task?.approvalId ?? null,
      task?.id ?? null,
      task?.state ?? null,
      action,
      runId,
      sequence,
    ] as const,
  runs: (workItemId: WorkItemId) => ["runs", workItemId] as const,
  artifacts: (workItemId: WorkItemId) => ["artifacts", workItemId] as const,
  runEvents: (runId: RunId | null) => ["runEvents", runId] as const,
  proposalTarget: (proposalEventId: RunEventId | null) => ["proposalTarget", proposalEventId] as const,
  // Authoritative pending-adoption proof is independently keyed by the exact
  // proposal and Run sequence. A raw target inspection is not this observation,
  // and a stale sequence can never supply eligibility for a different read.
  proposalEligibility: (
    proposalEventId: RunEventId | null,
    expectedRunId: RunId | null,
    expectedRunEventSequence: number,
  ) => ["proposalEligibility", proposalEventId, expectedRunId, expectedRunEventSequence] as const,
  // A recorded stage decision is bound to the exact owner, Run and sequence
  // that produced it. A later draft, question or sequence invalidates it; a
  // stale proof can never supply acceptance for a different current material.
  stageDecision: (workItemId: WorkItemId, stage: WorkItem["stage"], runId: RunId | null, sequence: number) =>
    ["stageDecision", workItemId, stage, runId, sequence] as const,
  // The exact QA hold identity consumed by a coordinator Resume. A retained
  // accepted observation is keyed by Approval, round, hold and review sequence
  // so an unrelated or superseded hold cannot authorize another Resume.
  qaHold: (
    workItemId: WorkItemId,
    approvalId: ApprovalId | null,
    roundEventId: CandidateReviewEventId | null,
    holdEventId: CandidateReviewEventId | null,
    reviewSequence: number,
  ) => ["qaHold", workItemId, approvalId, roundEventId, holdEventId, reviewSequence] as const,
  artifactContent: (artifactId: ArtifactRefId | null) => ["artifactContent", artifactId] as const,
  runModelSelection: (runId: RunId | null) => ["runModelSelection", runId] as const,
  evidence: (runId: RunId | null, relativePath: EvidencePath | null) => ["evidence", runId, relativePath] as const,
} as const;

export const workbenchMutationInvalidationKeys = (workItemId: WorkItemId) =>
  [
    workbenchQueryKeys.workItem(workItemId),
    workbenchQueryKeys.workItems,
    workbenchQueryKeys.projects,
    workbenchQueryKeys.settingsRepositories,
    workbenchQueryKeys.settingsReadiness,
    workbenchQueryKeys.runs(workItemId),
    workbenchQueryKeys.runEventsRoot,
    workbenchQueryKeys.proposalEligibilityRoot,
    workbenchQueryKeys.stageDecisionRoot,
    workbenchQueryKeys.qaHoldRoot,
    workbenchQueryKeys.tasks(workItemId),
    workbenchQueryKeys.currentApproval(workItemId),
    workbenchQueryKeys.approvals(workItemId),
    workbenchQueryKeys.lifecycleArtifacts(workItemId),
    workbenchQueryKeys.artifacts(workItemId),
    workbenchQueryKeys.workItemSource(workItemId),
    workbenchQueryKeys.workItemSourceDiagnostics,
    workbenchQueryKeys.workItemDocumentationGitStatus(workItemId),
    workbenchQueryKeys.signoffPackage(workItemId),
  ] as const;

export const invalidateWorkbenchMutation = async (queryClient: QueryClient, workItemId: WorkItemId): Promise<void> => {
  // A proof belongs to one exact sequence, not to the history collection.
  // Invalidate without refetching the obsolete sequence concurrently with
  // the history and current WorkItem/Approval observations.
  const proofRoot = workbenchQueryKeys.qaProofRoot(workItemId);
  await queryClient.cancelQueries({ queryKey: proofRoot });
  await queryClient.invalidateQueries({ queryKey: proofRoot, refetchType: "none" });
  // Decision and hold receipts are exact-sequence facts. Drop their retained
  // observations without refetching an obsolete sequence after a mutation.
  for (const root of [workbenchQueryKeys.stageDecisionRoot, workbenchQueryKeys.qaHoldRoot]) {
    await queryClient.cancelQueries({ queryKey: root });
    await queryClient.invalidateQueries({ queryKey: root, refetchType: "none" });
  }
  await Promise.all(
    workbenchMutationInvalidationKeys(workItemId).map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
  const workItem = queryClient.getQueryData<WorkItem>(workbenchQueryKeys.workItem(workItemId));
  const approval = queryClient.getQueryData<Approval | null>(workbenchQueryKeys.currentApproval(workItemId));
  if (workItem?.stage !== "AWAITING_ACCEPTANCE" || approval == null) return;
  const history = queryClient.getQueryData<readonly CandidateReviewEvent[]>(
    workbenchQueryKeys.qaHistory(workItemId, approval.id),
  );
  const sequence = history?.at(-1)?.sequence;
  if (sequence !== undefined)
    await queryClient.refetchQueries({
      queryKey: workbenchQueryKeys.qaProof(workItemId, approval.id, sequence),
      exact: true,
      type: "active",
    });
};
