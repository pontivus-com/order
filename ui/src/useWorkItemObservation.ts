import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";

import type { Approval, WorkItem, WorkItemDecision } from "../../src/core/contracts.ts";
import { isPreSignoffStage } from "../../src/core/governance.ts";
import * as api from "./http.ts";
import { workbenchQueryKeys } from "./query-keys.ts";
import { resolveAcceptanceSelection, runIsActive, type WorkflowMaterial } from "./workbench-presentation.ts";

// The workspace drives polling. The context panel only subscribes to the
// same observation, including when the panel is opened during a retry.
export const useSignoffPackageObservation = (workItemId: WorkItem["id"], enabled: boolean) =>
  useQuery({
    queryKey: workbenchQueryKeys.signoffPackage(workItemId),
    queryFn: () => api.getSignoffPackage(workItemId),
    enabled,
    retry: false,
    refetchInterval: enabled ? 2000 : false,
  });

export const useWorkItemCoreObservation = (workItem: WorkItem, selectedStep: WorkItem["stage"]) => {
  const runsQuery = useQuery({
    queryKey: workbenchQueryKeys.runs(workItem.id),
    queryFn: () => api.listRuns(workItem.id),
    // An internal accepted transition may briefly have no observed active
    // Run. Continue observing its active pre-signoff owner until the successor
    // appears; a terminal-only snapshot must not freeze the mounted Workbench.
    refetchInterval: (query) =>
      query.state.data?.some(runIsActive) === true ||
      (workItem.status === "ACTIVE" && isPreSignoffStage(workItem.stage))
        ? 1000
        : false,
  });
  const artifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.lifecycleArtifacts(workItem.id),
    queryFn: () => api.listLifecycleArtifacts(workItem.id),
  });
  const historicalPreSignoffSelected =
    selectedStep !== workItem.stage &&
    (selectedStep === "R1" ||
      selectedStep === "R2" ||
      selectedStep === "DESIGN" ||
      selectedStep === "PLAN" ||
      selectedStep === "R3");
  const historicalArtifactsRequired =
    historicalPreSignoffSelected ||
    selectedStep === "R3" ||
    selectedStep === "AWAITING_SIGNOFF" ||
    workItem.stage === "AWAITING_SIGNOFF" ||
    selectedStep === "EXECUTION" ||
    selectedStep === "AWAITING_ACCEPTANCE" ||
    selectedStep === "COMPLETE" ||
    workItem.stage === "EXECUTION" ||
    workItem.stage === "AWAITING_ACCEPTANCE" ||
    workItem.stage === "COMPLETE";
  const allArtifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.artifacts(workItem.id),
    queryFn: () => api.listArtifacts(workItem.id),
    enabled: historicalArtifactsRequired,
  });
  const currentApprovalRequired =
    workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE" || workItem.stage === "COMPLETE";
  const currentApprovalQuery = useQuery({
    queryKey: workbenchQueryKeys.currentApproval(workItem.id),
    queryFn: () => api.getCurrentApproval(workItem.id),
    enabled: currentApprovalRequired,
  });
  const currentApproval =
    currentApprovalRequired && currentApprovalQuery.isSuccess ? currentApprovalQuery.data : undefined;
  const signedArtifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.approvalArtifacts(workItem.id, currentApproval?.id ?? null),
    queryFn: () => {
      if (currentApproval == null) throw new TypeError("current Approval identity required");
      return api.listApprovalArtifacts(workItem.id, currentApproval.id);
    },
    enabled: currentApproval != null,
  });
  // Membership is unresolved only on cold absence or a genuine error, never
  // because the same-key artifact observation is in flight.
  const approvalMembershipUnresolved =
    currentApprovalRequired &&
    ((currentApprovalQuery.data === undefined && (currentApprovalQuery.isPending || currentApprovalQuery.isError)) ||
      (currentApproval != null &&
        signedArtifactsQuery.data === undefined &&
        (signedArtifactsQuery.isPending || signedArtifactsQuery.isError)));
  const tasksQuery = useQuery({
    queryKey: workbenchQueryKeys.approvalTasks(workItem.id, currentApproval?.id ?? null),
    queryFn: () => {
      if (currentApproval == null) throw new TypeError("current Approval identity required");
      return api.listExecutionTasks(workItem.id, currentApproval.id);
    },
    enabled: currentApproval != null,
  });
  const sourceQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemSource(workItem.id),
    queryFn: () => api.getWorkItemSource(workItem.id),
  });
  const diagnosticsQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemSourceDiagnostics,
    queryFn: api.listWorkItemSourceDiagnostics,
  });
  const signoffPackageQuery = useSignoffPackageObservation(workItem.id, workItem.stage === "AWAITING_SIGNOFF");
  // Keep the inspection identity across failed polls. Authorization separately
  // requires a successful package observation and its exact closure.
  const packageHash = workItem.stage === "AWAITING_SIGNOFF" ? (signoffPackageQuery.data?.packageHash ?? null) : null;
  return {
    runsQuery,
    artifactsQuery,
    historicalArtifactsRequired,
    allArtifactsQuery,
    currentApprovalRequired,
    currentApprovalQuery,
    currentApproval,
    signedArtifactsQuery,
    approvalMembershipUnresolved,
    tasksQuery,
    sourceQuery,
    diagnosticsQuery,
    signoffPackageQuery,
    packageHash,
  };
};

// The second contiguous observation block begins after the sign-off package
// caching effect and ends before the convergence effects. Every free binding
// is supplied by the composition owner unchanged.
export const useWorkItemInspectionObservation = ({
  workItem,
  selectedStep,
  explicitMaterial,
  returnSelection,
  decisions,
  decisionsReady,
  currentApproval,
  currentApprovalRequired,
  currentApprovalQuery,
  tasksQuery,
  packageHash,
  runsQuery,
}: Readonly<{
  workItem: WorkItem;
  selectedStep: WorkItem["stage"];
  explicitMaterial: WorkflowMaterial | null;
  returnSelection: { step: WorkItem["stage"]; material: WorkflowMaterial | null } | null;
  decisions: readonly WorkItemDecision[];
  decisionsReady: boolean;
  currentApproval: Approval | null | undefined;
  currentApprovalRequired: boolean;
  currentApprovalQuery: ReturnType<typeof useWorkItemCoreObservation>["currentApprovalQuery"];
  tasksQuery: ReturnType<typeof useWorkItemCoreObservation>["tasksQuery"];
  packageHash: string | null;
  runsQuery: ReturnType<typeof useWorkItemCoreObservation>["runsQuery"];
}>) => {
  const prospectiveArtifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.signoffPackageArtifacts(workItem.id, packageHash),
    queryFn: () => {
      if (packageHash === null) throw new TypeError("prospective package hash required");
      return api.listSignoffPackageArtifacts(workItem.id, packageHash);
    },
    enabled: packageHash !== null,
    retry: false,
    // A poll-driven hash change must not blank the exact closure already on
    // screen. Retained data is presentation only; isFetching alone drives the
    // explicit loading indicator, and a real empty state needs confirmed success.
    placeholderData: keepPreviousData,
    refetchInterval: workItem.stage === "AWAITING_SIGNOFF" ? 2000 : false,
  });
  const approvalsQuery = useQuery({
    queryKey: workbenchQueryKeys.approvals(workItem.id),
    queryFn: () => api.listApprovals(workItem.id),
    enabled: true,
    refetchInterval: workItem.stage === "AWAITING_SIGNOFF" ? 2000 : false,
  });
  const qaApprovals = approvalsQuery.data ?? [];
  const qaHistories = useQueries({
    queries: qaApprovals.map((approval) => ({
      queryKey: workbenchQueryKeys.qaHistory(workItem.id, approval.id),
      queryFn: () => api.listCandidateReviewEvents(workItem.id, approval.id),
      retry: false,
      refetchInterval: workItem.stage === "AWAITING_ACCEPTANCE" && approval.id === currentApproval?.id ? 2000 : false,
    })),
  });
  const allReviewEvents = qaHistories.flatMap((query) => query.data ?? []);
  const explicitApproval = explicitMaterial?.kind === "APPROVAL_PACKAGE" ? explicitMaterial : null;
  const latestHumanDecision = decisions.findLast((receipt) => receipt.event.tag === "STAGE_DECISION_RECORDED");
  const unsignedReturn =
    latestHumanDecision?.event.tag === "STAGE_DECISION_RECORDED" &&
    latestHumanDecision.event.owningStage === "AWAITING_SIGNOFF" &&
    latestHumanDecision.event.decision.tag === "RETURN";
  const selectedApproval =
    explicitApproval?.approvalId === undefined
      ? workItem.stage === "AWAITING_SIGNOFF" || explicitApproval?.packageHash !== undefined
        ? null
        : (currentApproval ??
          (currentApprovalRequired || !decisionsReady || unsignedReturn ? null : (approvalsQuery.data?.at(-1) ?? null)))
      : (approvalsQuery.data?.find((approval) => approval.id === explicitApproval.approvalId) ?? null);
  const selectedApprovalUnresolved = explicitApproval?.approvalId !== undefined && selectedApproval === null;
  const selectedApprovalArtifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.approvalArtifacts(workItem.id, selectedApproval?.id ?? null),
    queryFn: () => {
      if (selectedApproval === null) throw new TypeError("Approval identity required");
      return api.listApprovalArtifacts(workItem.id, selectedApproval.id);
    },
    enabled: selectedStep === "AWAITING_SIGNOFF" && selectedApproval !== null,
    retry: false,
    refetchInterval: workItem.stage === "AWAITING_SIGNOFF" ? 2000 : false,
  });

  const runs = runsQuery.data ?? [];
  // A transient inspection retains its original material identity. Only the
  // selected historical Approval is reconstructed; current ownership is separate.
  const originMaterial =
    explicitMaterial?.kind === "EVIDENCE" || explicitMaterial?.kind === "SUPPORTING_DOCUMENT"
      ? (returnSelection?.material ?? explicitMaterial)
      : explicitMaterial;
  const executionApprovalId =
    selectedStep === "EXECUTION"
      ? ((originMaterial?.kind === "EXECUTION_TASK" ? originMaterial.approvalId : undefined) ??
        (currentApprovalRequired && currentApprovalQuery.data != null
          ? currentApprovalQuery.data.id
          : !currentApprovalRequired || currentApprovalQuery.isSuccess
            ? qaApprovals.at(-1)?.id
            : undefined) ??
        null)
      : null;
  const acceptanceApprovalId =
    selectedStep === "AWAITING_ACCEPTANCE"
      ? (resolveAcceptanceSelection(
          originMaterial?.kind === "ACCEPTANCE_REVIEW" ? originMaterial : { kind: "ACCEPTANCE_REVIEW" },
          qaApprovals,
          allReviewEvents,
          currentApproval ?? null,
          workItem.stage === "AWAITING_ACCEPTANCE",
        ).approval?.id ?? null)
      : null;
  const inspectionApprovalId =
    selectedStep === "AWAITING_SIGNOFF"
      ? (selectedApproval?.id ?? null)
      : selectedStep === "EXECUTION"
        ? executionApprovalId
        : acceptanceApprovalId;
  const inspectionTasksQuery = useQuery({
    queryKey: workbenchQueryKeys.approvalTasks(workItem.id, inspectionApprovalId),
    queryFn: () => {
      if (inspectionApprovalId === null) throw new TypeError("selected Approval identity required");
      return api.listExecutionTasks(workItem.id, inspectionApprovalId);
    },
    enabled: inspectionApprovalId !== null && inspectionApprovalId !== currentApproval?.id,
    retry: false,
  });
  const inspectionTasksObservation =
    inspectionApprovalId !== null && inspectionApprovalId === currentApproval?.id ? tasksQuery : inspectionTasksQuery;
  // This exact-key snapshot preserves inspection through a failed refresh.
  // The current Approval and live eligibility remain separate dispatch gates.
  const inspectionTasks = inspectionApprovalId === null ? [] : (inspectionTasksObservation.data ?? []);
  return {
    prospectiveArtifactsQuery,
    approvalsQuery,
    qaApprovals,
    qaHistories,
    allReviewEvents,
    explicitApproval,
    selectedApproval,
    selectedApprovalUnresolved,
    selectedApprovalArtifactsQuery,
    runs,
    executionApprovalId,
    acceptanceApprovalId,
    inspectionApprovalId,
    inspectionTasksQuery,
    inspectionTasksObservation,
    inspectionTasks,
  };
};

// The two later observation blocks keep their exact query definitions and
// call positions; they are named here so the composition owner binds them
// without repeating a useQuery declaration in the component body.
export const useAuthorityCurrentnessObservation = ({
  workItem,
  authorityRequired,
  runsQuery,
  currentStageObservationPending,
  authorityIdentity,
  currentApproval,
}: Readonly<{
  workItem: WorkItem;
  authorityRequired: boolean;
  runsQuery: ReturnType<typeof useWorkItemCoreObservation>["runsQuery"];
  currentStageObservationPending: boolean;
  authorityIdentity: string | null;
  // Poll-derived inputs stay as accepted inputs but are intentionally not part
  // of the cache identity: a new sequence/status must not remount the single
  // canonical observation and flash "unavailable" / "retry" or clear a real
  // STALE_AUTHORITY. Bounded refetching below keeps the owner fresh instead.
  stageSequence: number;
  currentStageStatus: string | null;
  currentApproval: Approval | null | undefined;
}>) =>
  useQuery({
    queryKey: workbenchQueryKeys.authorityCurrentness(workItem.id, workItem.stage, authorityIdentity),
    queryFn: () => api.observeWorkItemAuthorityCurrentness(workItem.id, workItem.stage, authorityIdentity),
    enabled:
      authorityRequired &&
      runsQuery.isSuccess &&
      !currentStageObservationPending &&
      (workItem.stage !== "EXECUTION" || currentApproval != null),
    retry: false,
    // Retained data is presentation only. A key change on a genuine owner
    // switch keeps the last observation mounted without authorizing an action;
    // every mutation independently rechecks authority at dispatch/daemon.
    placeholderData: keepPreviousData,
    // Bounded recheck while enabled (the interval timer is not scheduled for a
    // disabled query) keeps the single canonical stale owner fresh without
    // churning on the 1s stage poll.
    refetchInterval: 2000,
  });

export const useQaProofObservation = ({
  workItem,
  currentApproval,
  currentReviewSequence,
}: Readonly<{
  workItem: WorkItem;
  currentApproval: Approval | null | undefined;
  currentReviewSequence: number | null;
}>) =>
  useQuery({
    queryKey: workbenchQueryKeys.qaProof(workItem.id, currentApproval?.id ?? null, currentReviewSequence),
    queryFn: ({ signal }) => {
      if (currentApproval == null || currentReviewSequence === null)
        throw new TypeError("Current review identity required");
      return api.listCandidateReviewEvents(workItem.id, currentApproval.id, currentReviewSequence, signal);
    },
    enabled: workItem.stage === "AWAITING_ACCEPTANCE" && currentApproval != null && currentReviewSequence !== null,
    retry: false,
    // Keep the exact-sequence proof mounted across a poll-driven sequence change
    // so acceptance presentation does not blank. Retained data is presentation
    // only: the core still requires exact canonicalJson equality with the current
    // review history before any AUTHORIZATION (see candidate-verification.ts).
    placeholderData: keepPreviousData,
    refetchInterval: 2000,
  });
