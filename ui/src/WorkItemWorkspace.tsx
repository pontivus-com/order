import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { TextInput } from "@astryxdesign/core/TextInput";

import type { ArtifactRef, Run, RunEvent, Sha256, SignoffPackage, WorkItem, WorkItemSchemaCatalogEntry, WorkItemSourceDiagnostic, UpdateWorkItemTitle, SetWorkItemArchived } from "../../src/core/contracts.ts";
import {
  artifactHasCurrentStageConformance,
  deriveCurrentAttention,
  deriveAcceptanceDecision,
  reconstructCandidateRounds,
  deriveExecutionOwner,
  executionTaskRuns,
  deriveObservationCoherence,
  deriveValidationBoundary,
  deriveProposalDecision,
  deriveMaterialPresentationState,
  deriveReachedStages,
  deriveRecoveryDisposition,
  deriveWorkflowRail,
  materialCurrentnessForStage,
  normalizeMaterialCurrentness,
  reachStateForStage,
  stageRunInteraction,
  stageRunCancellationIsAdmitted,
  latestCurrentStageRun,
  ordinaryStageStartIsAdmitted,
  stageRecoveryStartIsAdmitted,
  nonExecutionResumeIsAdmitted,
  authorityReturnIsAdmitted,
} from "../../src/core/lifecycle.ts";
import * as api from "./http.ts";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";
import {
  sourceDiagnosticsForWorkItem,
  connectivityNoticeRequired,
  retainedRefreshFailureCount,
  bindProspectiveApprovalSelection,
  prospectiveApprovalIsSuperseded,
  resolveWorkflowMaterial,
  resolveAcceptanceSelection,
  runIsActive,
  workflowStepState,
  workflowMaterialIdentity,
  workflowMaterialLabel,
  lifecycleArtifactLabel,
  runEventPresentation,
  eventEvidence,
  workflowPresentation,
  workflowSteps,
  type ActivityDraft,
  type EvidenceSelection,
  type ProposalSelection,
  type ActivityTimelineViewState, type RunEventDetailSelection,
  type WorkflowMaterial,
} from "./workbench-presentation.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchAttention } from "./primitives/WorkbenchAttention.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchWorkItemShell } from "./primitives/WorkbenchWorkItemShell.tsx";
import { WorkbenchSurface } from "./primitives/WorkbenchSurface.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkItemIdentityRow } from "./WorkItemIdentityRow.tsx";
import { WorkflowRail } from "./WorkflowRail.tsx";
import { WorkbenchIcon } from "./primitives/WorkbenchIcon.tsx";
import {
  WorkbenchEmptyState,
  WorkbenchErrorState,
  WorkbenchState,
} from "./primitives/WorkbenchState.tsx";

const SourceDocumentMaterial = lazy(() =>
  import("./DocumentWorkspace.tsx").then((module) => ({ default: module.SourceDocumentMaterial })));
const LifecycleDocumentMaterial = lazy(() =>
  import("./DocumentWorkspace.tsx").then((module) => ({ default: module.LifecycleDocumentMaterial })));
const PreSignoffStageWorkspace = lazy(() =>
  import("./PreSignoffStageWorkspace.tsx").then((module) => ({ default: module.PreSignoffStageWorkspace })));
const ReadinessWorkspace = lazy(() =>
  import("./ReadinessWorkspace.tsx").then((module) => ({ default: module.ReadinessWorkspace })));
const ProposalReview = lazy(() =>
  import("./ProposalReview.tsx").then((module) => ({ default: module.ProposalReview })));
const SignoffReview = lazy(() =>
  import("./SignoffReview.tsx").then((module) => ({ default: module.SignoffReview })));
const ExecutionWorkspace = lazy(() =>
  import("./ExecutionWorkspace.tsx").then((module) => ({ default: module.ExecutionWorkspace })));
const EvidenceViewer = lazy(() =>
  import("./EvidenceViewer.tsx").then((module) => ({ default: module.EvidenceViewer })));
const AcceptanceWorkspace = lazy(() => import("./AcceptanceWorkspace.tsx").then(module => ({default: module.AcceptanceWorkspace})));
const TerminalResult = lazy(() =>
  import("./TerminalResult.tsx").then((module) => ({ default: module.TerminalResult })));

const preSignoff = new Set<WorkItem["stage"]>([
  "IDEA",
  "R1",
  "R2",
  "DESIGN",
  "PLAN",
  "R3",
]);

type WorkspaceSelection = Readonly<{
  step: WorkItem["stage"];
  material: WorkflowMaterial | null;
}>;

const startLabelForStage = (stage: WorkItem["stage"]): string =>
  stage === "IDEA"
    ? "Start Research"
    : stage === "PLAN"
      ? "Start Implementation planning"
      : "Start " + workflowPresentation(stage).label;

export const WorkItemWorkspace = ({
  workItem,
  schemas,
  selectedWorkItemFetching,
  selectedWorkItemUpdatedAt,
  selectedWorkItemError,
  contextOpen,
  onContextOpenChange,
  contextContent,
  onBack,
  onContextSelectionChange,
  onContextDocumentChange,
  onCreateRemediation,
  onOpenWorkItem,
  onDirtyChange,
}: Readonly<{
  workItem: WorkItem;
  schemas: readonly WorkItemSchemaCatalogEntry[];
  selectedWorkItemFetching: boolean;
  selectedWorkItemUpdatedAt: number;
  selectedWorkItemError: unknown;
  contextOpen: boolean;
  onContextOpenChange: (open: boolean) => void;
  contextContent: ReactNode;
  onBack: () => void;
  onContextSelectionChange: (
    step: WorkItem["stage"],
    material: WorkflowMaterial,
  ) => void;
  onContextDocumentChange: (path: string | null, sha256: Sha256 | null, artifactId?: ArtifactRef["id"] | null) => void;
  onCreateRemediation: (workItem: WorkItem) => void;
  onOpenWorkItem: (id: WorkItem["id"]) => void;
  onDirtyChange: (dirty: boolean) => void;
}>) => {
  const queryClient = useQueryClient();
  const [selectedStep, setSelectedStep] = useState<WorkItem["stage"]>(workItem.stage);
  const [explicitMaterial, setExplicitMaterial] = useState<WorkflowMaterial | null>(null);
  const [dirty, setDirty] = useState(false);
  const [acceptanceDiscardVersion,setAcceptanceDiscardVersion]=useState(0);
  const [pendingSelection, setPendingSelection] = useState<WorkspaceSelection | null>(null);
  const [pendingReturnSelection, setPendingReturnSelection] =
    useState<WorkspaceSelection | null>(null);
  const [returnSelection, setReturnSelection] = useState<WorkspaceSelection | null>(null);
  const [timelineView, setTimelineView] = useState<ActivityTimelineViewState | null>(null);
  const [returnFocusName, setReturnFocusName] = useState<string | null>(null);
  const returnFocusCleanup = useRef<(() => void) | null>(null);
  const priorContext = useRef({ workItemId: workItem.id, open: contextOpen });
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(workItem.title);
  const [titleBaseSha256, setTitleBaseSha256] = useState(workItem.sourceSha256);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState<SetWorkItemArchived | null>(null);
  const [independentPredecessor, setIndependentPredecessor] = useState<Run["id"] | null>(null);
  const [mutationConflict, setMutationConflict] = useState(false);
  const [sourceSettlement, setSourceSettlement] = useState<WorkItemSourceDiagnostic | null>(null);
  const [mutationRefreshPending, setMutationRefreshPending] = useState(false);
  const [terminalDrainPending, setTerminalDrainPending] = useState(false);
  const [activityDraft, setActivityDraft] = useState<ActivityDraft | null>(null);
  const [sourceClarificationDraft, setSourceClarificationDraft] = useState<string | null>(null);
  const [unavailableEventDetail, setUnavailableEventDetail] = useState<RunEventDetailSelection | null>(null);
  const [focusedRequiredInputEventId, setFocusedRequiredInputEventId] =
    useState<RunEvent["id"] | null>(null);
  const priorActiveRunIds = useRef<readonly Run["id"][]>([]);
  const mutationConflictObservation = useRef<string | null>(null);
  const mutationConflictWorkItemUpdatedAt = useRef<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const priorWorkItemStage = useRef<WorkItem["stage"]>(workItem.stage);

  const runsQuery = useQuery({
    queryKey: workbenchQueryKeys.runs(workItem.id),
    queryFn: () => api.listRuns(workItem.id),
    refetchInterval: (query) =>
      query.state.data?.some(runIsActive) === true ? 1000 : false,
  });
  const artifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.lifecycleArtifacts(workItem.id),
    queryFn: () => api.listLifecycleArtifacts(workItem.id),
  });
  const historicalPreSignoffSelected =
    selectedStep !== workItem.stage &&
    (
      selectedStep === "R1" ||
      selectedStep === "R2" ||
      selectedStep === "DESIGN" ||
      selectedStep === "PLAN" ||
      selectedStep === "R3"
    );
  const historicalArtifactsRequired =
    historicalPreSignoffSelected ||
    selectedStep === "R3" ||
    selectedStep === "AWAITING_SIGNOFF" ||
    workItem.stage === "AWAITING_SIGNOFF" ||
    selectedStep === "EXECUTION" || selectedStep === "AWAITING_ACCEPTANCE" ||
    selectedStep === "COMPLETE" ||
    workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE" ||
    workItem.stage === "COMPLETE";
  const allArtifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.artifacts(workItem.id),
    queryFn: () => api.listArtifacts(workItem.id),
    enabled: historicalArtifactsRequired,
  });
  const currentApprovalRequired = workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE" || workItem.stage === "COMPLETE";
  const currentApprovalQuery = useQuery({
    queryKey: workbenchQueryKeys.currentApproval(workItem.id),
    queryFn: () => api.getCurrentApproval(workItem.id),
    enabled: currentApprovalRequired,
  });
  const currentApproval = currentApprovalRequired && currentApprovalQuery.isSuccess ? currentApprovalQuery.data : undefined;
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
  const approvalMembershipUnresolved = currentApprovalRequired &&
    (currentApprovalQuery.data === undefined && (currentApprovalQuery.isPending || currentApprovalQuery.isError) ||
      (currentApproval != null && signedArtifactsQuery.data === undefined &&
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
  const signoffPackageQuery = useQuery({
    queryKey: workbenchQueryKeys.signoffPackage(workItem.id),
    queryFn: () => api.getSignoffPackage(workItem.id),
    enabled: workItem.stage === "AWAITING_SIGNOFF",
    // The sign-off observation must actually refetch at the affected stage so
    // three completed same-key failures can increment failureCount while the
    // last coherent package remains inspectable.
    refetchInterval: workItem.stage === "AWAITING_SIGNOFF" ? 2000 : false,
  });
  // A cached package is inspection evidence, not a fresh current-package observation.
  // Wait for the current identity before binding an unselected package or requesting its closure.
  // The last successful package remains the displayed inspection identity
  // during a same-key refresh. Fetching alone is not a package change.
  const packageHash = workItem.stage === "AWAITING_SIGNOFF" && signoffPackageQuery.isSuccess
    ? signoffPackageQuery.data.packageHash : null;
  useEffect(() => {
    if (!signoffPackageQuery.isSuccess || signoffPackageQuery.data === undefined) return;
    const observed = signoffPackageQuery.data;
    // Retain the canonical response by exact identity for read-only inspection
    // after the current package changes. This cache never authorizes sign-off.
    queryClient.setQueryData(workbenchQueryKeys.observedSignoffPackage(workItem.id, observed.packageHash), observed);
  }, [queryClient, workItem.id, signoffPackageQuery.data, signoffPackageQuery.isSuccess]);
  const prospectiveArtifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.signoffPackageArtifacts(workItem.id, packageHash),
    queryFn: () => {
      if (packageHash === null) throw new TypeError("prospective package hash required");
      return api.listSignoffPackageArtifacts(workItem.id, packageHash);
    },
    enabled: packageHash !== null,
    retry: false,
    refetchInterval: workItem.stage === "AWAITING_SIGNOFF" ? 2000 : false,
  });
  const approvalsQuery = useQuery({
    queryKey: workbenchQueryKeys.approvals(workItem.id),
    queryFn: () => api.listApprovals(workItem.id),
    enabled: true,
    refetchInterval: workItem.stage === "AWAITING_SIGNOFF" ? 2000 : false,
  });
  const qaApprovals = approvalsQuery.data ?? [];
  const qaHistories = useQueries({queries: qaApprovals.map(approval => ({queryKey: workbenchQueryKeys.qaHistory(workItem.id,approval.id), queryFn: () => api.listCandidateReviewEvents(workItem.id,approval.id), retry:false, refetchInterval: workItem.stage === "AWAITING_ACCEPTANCE" && approval.id === currentApproval?.id ? 2000 : false}))});
  const allReviewEvents = qaHistories.flatMap(query => query.data ?? []);
  const explicitApproval = explicitMaterial?.kind === "APPROVAL_PACKAGE" ? explicitMaterial : null;
  const selectedApproval = explicitApproval?.approvalId === undefined
    ? workItem.stage === "AWAITING_SIGNOFF" || explicitApproval?.packageHash !== undefined ? null : currentApproval ??
      (currentApprovalRequired ? null : approvalsQuery.data?.at(-1) ?? null)
    : approvalsQuery.data?.find(approval => approval.id === explicitApproval.approvalId) ?? null;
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
  const originMaterial = explicitMaterial?.kind === "EVIDENCE" || explicitMaterial?.kind === "SUPPORTING_DOCUMENT"
    ? returnSelection?.material ?? explicitMaterial : explicitMaterial;
  const executionApprovalId = selectedStep === "EXECUTION"
    ? (originMaterial?.kind === "EXECUTION_TASK" ? originMaterial.approvalId : undefined) ??
      (currentApprovalRequired && currentApproval != null ? currentApproval.id :
        !currentApprovalRequired || currentApprovalQuery.isSuccess ? qaApprovals.at(-1)?.id : undefined) ?? null
    : null;
  const acceptanceApprovalId = selectedStep === "AWAITING_ACCEPTANCE"
    ? resolveAcceptanceSelection(originMaterial?.kind === "ACCEPTANCE_REVIEW"
        ? originMaterial : {kind:"ACCEPTANCE_REVIEW"},
      qaApprovals, allReviewEvents, currentApproval ?? null, workItem.stage === "AWAITING_ACCEPTANCE").approval?.id ?? null
    : null;
  const inspectionApprovalId = selectedStep === "AWAITING_SIGNOFF" ? selectedApproval?.id ?? null :
    selectedStep === "EXECUTION" ? executionApprovalId : acceptanceApprovalId;
  const inspectionTasksQuery = useQuery({
    queryKey: workbenchQueryKeys.approvalTasks(workItem.id, inspectionApprovalId),
    queryFn: () => {
      if (inspectionApprovalId === null) throw new TypeError("selected Approval identity required");
      return api.listExecutionTasks(workItem.id, inspectionApprovalId);
    },
    enabled: inspectionApprovalId !== null && inspectionApprovalId !== currentApproval?.id,
    retry: false,
  });
  const inspectionTasksObservation = inspectionApprovalId !== null && inspectionApprovalId === currentApproval?.id
    ? tasksQuery : inspectionTasksQuery;
  const inspectionTasks = inspectionApprovalId === null || !inspectionTasksObservation.isSuccess
    ? [] : inspectionTasksObservation.data;

  useEffect(() => {
    if (!runs.some(runIsActive)) return;
    const interval = window.setInterval(() => {
      void queryClient.refetchQueries({
        queryKey: workbenchQueryKeys.workItem(workItem.id),
        type: "active",
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [queryClient, runs, workItem.id]);

  useEffect(() => {
    const activeIds = runs.filter(runIsActive).map((run) => run.id);
    const terminalized = priorActiveRunIds.current.filter(
      (runId) => !activeIds.includes(runId),
    );
    priorActiveRunIds.current = activeIds;
    if (terminalized.length === 0) return;

    setTerminalDrainPending(true);
    void (async () => {
      for (const runId of terminalized) {
        const key = workbenchQueryKeys.runEvents(runId);
        const cached = queryClient.getQueryData<readonly RunEvent[]>(key) ?? [];
        const afterSequence = cached.at(-1)?.sequence ?? 0;
        const finalEvents = await api.listRunEvents(runId, afterSequence);
        if (finalEvents.length > 0) {
          const byId = new Map(
            [...cached, ...finalEvents].map((event) => [event.id, event] as const),
          );
          queryClient.setQueryData(
            key,
            [...byId.values()].sort((left, right) =>
              left.sequence - right.sequence ||
              left.id.localeCompare(right.id)),
          );
        }
      }
      await Promise.all([
        queryClient.refetchQueries({
          queryKey: workbenchQueryKeys.workItem(workItem.id),
          type: "active",
        }),
        queryClient.refetchQueries({
          queryKey: workbenchQueryKeys.runs(workItem.id),
          type: "active",
        }),
        queryClient.refetchQueries({
          queryKey: workbenchQueryKeys.tasks(workItem.id),
          type: "active",
        }),
        queryClient.refetchQueries({
          queryKey: workbenchQueryKeys.currentApproval(workItem.id),
          type: "active",
        }),
        queryClient.refetchQueries({
          queryKey: workbenchQueryKeys.approvals(workItem.id),
          type: "active",
        }),
        queryClient.refetchQueries({
          queryKey: workbenchQueryKeys.lifecycleArtifacts(workItem.id),
          type: "active",
        }),
        queryClient.refetchQueries({
          queryKey: workbenchQueryKeys.artifacts(workItem.id),
          type: "active",
        }),
        queryClient.refetchQueries({
          queryKey: workbenchQueryKeys.workItemSource(workItem.id),
          type: "active",
        }),
        queryClient.refetchQueries({
          queryKey: workbenchQueryKeys.workItemSourceDiagnostics,
          type: "active",
        }),
        queryClient.refetchQueries({
          queryKey: workbenchQueryKeys.signoffPackage(workItem.id),
          type: "active",
        }),
      ]);
    })().finally(() => setTerminalDrainPending(false));
  }, [queryClient, runs, workItem.id]);

  const artifacts = artifactsQuery.data ?? [];
  const allArtifacts = allArtifactsQuery.data ?? [];
  const currentArtifactIds = new Set(artifacts.map((artifact) => artifact.id));
  const signedArtifacts = currentApproval != null && signedArtifactsQuery.isSuccess
    ? signedArtifactsQuery.data : [];
  const signedArtifactIds = new Set(signedArtifacts.map(artifact => artifact.id));
  const inspectionArtifacts = historicalArtifactsRequired
    ? [...new Map([...signedArtifacts, ...artifacts, ...allArtifacts]
        .map(artifact => [artifact.id, artifact] as const)).values()]
    : artifacts;
  const coherenceTasks = currentApproval == null || !tasksQuery.isSuccess
    ? []
    : tasksQuery.data.filter((task) => task.approvalId === currentApproval.id);
  const tasks = [...new Map([...coherenceTasks, ...inspectionTasks].map(task => [task.id, task] as const)).values()];
  const currentExecutionTasks = workItem.stage === "EXECUTION" ? coherenceTasks : [];
  const runEventQueries = useQueries({
    queries: runs.map((run) => ({
      queryKey: workbenchQueryKeys.runEvents(run.id),
      queryFn: () => api.listRunEvents(run.id, 0),
      refetchInterval: runIsActive(run) ? 1000 : false,
    })),
  });
  const allRunEvents = runEventQueries.flatMap((query) => query.data ?? []);
  const currentRunningTasks = currentExecutionTasks.filter(task => task.state === "RUNNING");
  const runningActionQueries = useQueries({
    queries: currentRunningTasks.map(task => {
      const run = executionTaskRuns(task.id,runs).at(-1) ?? null;
      const history = runEventQueries[runs.findIndex(candidate => candidate.id === run?.id)];
      const action = run !== null && runIsActive(run) ? "CANCEL" as const : "CONTINUE" as const;
      const sequence = history?.data?.at(-1)?.sequence ?? 0;
      return {
        queryKey:workbenchQueryKeys.taskAction(workItem.id,task,action,run?.id ?? null,sequence),
        queryFn:() => {
          if (run === null) throw new TypeError("current task has no controlling Run");
          return api.observeExecutionTaskActionEligibility(workItem.id,task,action,run.id,sequence);
        },
        enabled:run !== null && history?.isSuccess === true && tasksQuery.isSuccess,
        retry:false,
      };
    }),
  });
  const runningActionObservations = new Map(currentRunningTasks.map((task,index) =>
    [task.id,runningActionQueries[index]!] as const));
  const workflow = workflowPresentation(workItem.stage);
  const selectedWorkflow = workflowPresentation(selectedStep);
  const sharedPreSignoffStage =
    selectedStep === "R1" ||
    selectedStep === "R2" ||
    selectedStep === "DESIGN" ||
    selectedStep === "PLAN"
      ? selectedStep
      : null;
  const currentStageRun = latestCurrentStageRun(workItem, runs);
  const currentStageEvents = currentStageRun === null
    ? []
    : allRunEvents.filter((event) => event.runId === currentStageRun.id);
  const currentStageEventsPending =
    currentStageRun !== null &&
    runs.some((run, index) =>
      run.id === currentStageRun.id &&
      runEventQueries[index]?.data === undefined
    );
  const executionEventsPending =
    workItem.stage === "EXECUTION" &&
    runs.some((run, index) =>
      currentExecutionTasks.some(task => task.id === run.executionTaskId) &&
      runEventQueries[index]?.data === undefined
    );
  let semanticCoherence: ReturnType<typeof deriveObservationCoherence> | null = null;
  let stageObservationError: Error | null = null;
  let proposalDecision: ReturnType<typeof deriveProposalDecision> = { tag: "NONE" };
  let currentStageInteraction: ReturnType<typeof stageRunInteraction> | null = null;
  let currentCancellationAdmitted = false;
  try {
    semanticCoherence = deriveObservationCoherence(workItem, runs, allRunEvents, coherenceTasks);
    if (currentStageRun !== null && !currentStageEventsPending &&
        !mutationRefreshPending && semanticCoherence === "COHERENT") {
      const interaction = stageRunInteraction(currentStageRun, currentStageEvents);
      const proposal = deriveProposalDecision(currentStageEvents);
      const cancellationAdmitted = stageRunCancellationIsAdmitted(currentStageRun, currentStageEvents);
      proposalDecision = proposal;
      currentStageInteraction = interaction;
      currentCancellationAdmitted = cancellationAdmitted;
    }
  } catch (error) {
    stageObservationError = error instanceof Error ? error : new Error(String(error));
  }
  const currentStageObservationPending =
    currentStageEventsPending || mutationRefreshPending ||
    (currentStageRun !== null && semanticCoherence !== "COHERENT") || stageObservationError !== null;
  const selectedTaskId =
    explicitMaterial?.kind === "EXECUTION_TASK"
      ? explicitMaterial.taskId
      : null;
  const selectedRunId =
    explicitMaterial?.kind === "STAGE_RUN"
      ? explicitMaterial.runId
      : explicitMaterial?.kind === "EXECUTION_TASK"
        ? explicitMaterial.runId
        : explicitMaterial?.kind === "PROPOSAL"
          ? explicitMaterial.runId
          : null;

  const reachedStages = deriveReachedStages(
    workItem,
    runs,
    allRunEvents,
    artifacts,
    qaApprovals,
    allReviewEvents,
  );

  const selectedStepState = workflowStepState(
    workItem,
    reachedStages,
    selectedStep,
  );

  const selectedStageArtifact =
    selectedStep === "R1" ||
    selectedStep === "R2" ||
    selectedStep === "DESIGN" ||
    selectedStep === "PLAN" ||
    selectedStep === "R3"
      ? inspectionArtifacts.find((artifact) => artifact.role === selectedStep) ?? null
      : null;

  const sourceDiagnostics = sourceDiagnosticsForWorkItem(workItem, diagnosticsQuery.data ?? []);
  const sourceAuthorityChanged =
    sourceQuery.data !== undefined &&
    sourceQuery.data.sha256 !== workItem.sourceSha256;
  const sourceAuthorityRequiresReconciliation =
    sourceDiagnostics.length > 0 || sourceAuthorityChanged || sourceSettlement !== null;
  const observedPackageError = signoffPackageQuery.error ?? prospectiveArtifactsQuery.error;
  const packageStaleOwner =
    workItem.stage === "AWAITING_SIGNOFF" &&
    api.isOrderHttpRequestFailure(observedPackageError) &&
    observedPackageError.orderError.code === "STALE_AUTHORITY"
      ? observedPackageError.orderError.staleAuthorityOwner
      : null;
  const stageAuthorityRequired = preSignoff.has(workItem.stage) && workItem.stage !== "IDEA";
  const authorityRequired = stageAuthorityRequired || workItem.stage === "EXECUTION";
  const authorityIdentity = workItem.stage === "EXECUTION" ? currentApproval?.id ?? null : currentStageRun?.id ?? null;
  const authorityCurrentnessQuery = useQuery({
    queryKey: workbenchQueryKeys.authorityCurrentness(workItem.id,workItem.stage,authorityIdentity,
      currentStageEvents.at(-1)?.sequence ?? 0,currentStageRun?.status ?? workItem.status),
    queryFn: () => api.observeWorkItemAuthorityCurrentness(workItem.id,workItem.stage,authorityIdentity),
    enabled: authorityRequired && runsQuery.isSuccess && !currentStageObservationPending &&
      (workItem.stage !== "EXECUTION" || currentApproval != null),
    retry:false,
  });
  const authorityError = api.isOrderHttpRequestFailure(authorityCurrentnessQuery.error)
    ? authorityCurrentnessQuery.error.orderError : null;
  const observedStaleOwner = authorityError?.code === "STALE_AUTHORITY" ? authorityError.staleAuthorityOwner : null;
  const stageContinuationRequired = stageAuthorityRequired && authorityError?.code === "STAGE_CONTINUATION_REQUIRED";
  // A linked session replacement is normal productive handoff, not a current
  // failure. The daemon admits the successor internally; observations only
  // continue to report processing while that converges.
  const authorityReady = !authorityRequired || authorityCurrentnessQuery.isSuccess || stageContinuationRequired;
  const authorityRecoveryReady = authorityReady || observedStaleOwner !== null;
  const authorityObservationFailed = authorityRequired && authorityCurrentnessQuery.isError &&
    !stageContinuationRequired && observedStaleOwner === null;
  const changedAuthorityOwners =
    sourceAuthorityRequiresReconciliation
      ? (["R1"] as const)
      : observedStaleOwner !== null ? [observedStaleOwner]
        : packageStaleOwner === null ? [] : [packageStaleOwner];
  const currentness = normalizeMaterialCurrentness(
    changedAuthorityOwners.length === 0,
    changedAuthorityOwners,
  );
  const executionOwner = deriveExecutionOwner(currentExecutionTasks, runs);
  const currentExecutionObservationRequired = workItem.stage === "EXECUTION";
  const currentReviewHistory = allReviewEvents.filter(entry => entry.approvalId === currentApproval?.id);
  const executionHistoryQuery=qaHistories[qaApprovals.findIndex(approval=>approval.id===currentApproval?.id)];
  const executionObservationPending =
    currentExecutionObservationRequired &&
    (
      runsQuery.data === undefined ||
      tasksQuery.data === undefined ||
      currentApprovalQuery.data === undefined ||
      (currentApproval != null && executionHistoryQuery?.isPending === true) ||
      executionEventsPending
    );
  let validationBoundary: ReturnType<typeof deriveValidationBoundary> | null = null;
  let validationObservationError: Error | null = null;
  if (!executionObservationPending) {
    try {
      validationBoundary = deriveValidationBoundary(executionOwner, currentExecutionTasks, runs, allRunEvents,
        currentApproval??null,currentReviewHistory);
    } catch (error) {
      validationObservationError = error instanceof Error ? error : new Error(String(error));
    }
  }
  const recovery = deriveRecoveryDisposition(workItem, runs, currentness);
  const currentStageEventsError =
    currentStageRun === null
      ? null
      : runs.reduce<unknown>((error, run, index) =>
          error ??
          (
            run.id === currentStageRun.id
              ? runEventQueries[index]?.error ?? null
              : null
          ), null);
  const currentExecutionEventsError =
    workItem.stage !== "EXECUTION"
      ? null
      : (executionHistoryQuery?.error??runs.reduce<unknown>((error, run, index) =>
          error ??
          (
            currentExecutionTasks.some(task => task.id === run.executionTaskId)
              ? runEventQueries[index]?.error ?? null
              : null
          ), null));
  const transportConverging =
    terminalDrainPending ||
    mutationRefreshPending ||
    runsQuery.data === undefined ||
    artifactsQuery.data === undefined ||
    sourceQuery.data === undefined ||
    diagnosticsQuery.data === undefined ||
    (currentApprovalRequired && currentApprovalQuery.isPending) ||
    executionEventsPending ||
    currentStageObservationPending ||
    (
      workItem.stage === "AWAITING_SIGNOFF" &&
      signoffPackageQuery.isPending
    );
  const currentObservationError =
    selectedWorkItemError ??
    runsQuery.error ??
    artifactsQuery.error ??
    sourceQuery.error ??
    diagnosticsQuery.error ??
    currentStageEventsError ??
    stageObservationError ??
    (stageAuthorityRequired && !sourceAuthorityRequiresReconciliation && !stageContinuationRequired && observedStaleOwner === null
      ? authorityCurrentnessQuery.error : null) ??
    currentExecutionEventsError ??
    validationObservationError ??
    (
      workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE" || workItem.stage === "COMPLETE"
        ? tasksQuery.error ?? currentApprovalQuery.error ?? signedArtifactsQuery.error
        : null
    ) ??
    (
      workItem.stage === "AWAITING_SIGNOFF" && packageStaleOwner === null
        ? observedPackageError
        : null
    );
  const currentReviewSequence = currentReviewHistory.at(-1)?.sequence ?? null;
  const qaProofQuery = useQuery({
    queryKey: workbenchQueryKeys.qaProof(workItem.id,currentApproval?.id ?? null,currentReviewSequence),
    queryFn: ({signal}) => {
      if (currentApproval == null || currentReviewSequence === null) throw new TypeError("Current review identity required");
      return api.listCandidateReviewEvents(workItem.id,currentApproval.id,currentReviewSequence,signal);
    },
    enabled: workItem.stage === "AWAITING_ACCEPTANCE" && currentApproval != null && currentReviewSequence !== null,
    retry:false, refetchInterval: 2000,
  });
  const acceptanceDiagnostic = api.isOrderHttpRequestFailure(qaProofQuery.error) ? qaProofQuery.error.orderError : null;
  // Three completed failed refreshes of the same selected observation produce
  // one stable notice. In-flight reads and isolated failures never do.
  const refreshFailures = retainedRefreshFailureCount(
    runsQuery, artifactsQuery, currentApprovalQuery, tasksQuery, sourceQuery,
    diagnosticsQuery, signoffPackageQuery, approvalsQuery, qaProofQuery,
    authorityCurrentnessQuery, ...runEventQueries, ...qaHistories,
  );
  // Surfaces with their own scoped notice own their identity; the global notice
  // covers the remaining stages so no identity gets two notices.
  const refreshDegraded = connectivityNoticeRequired(refreshFailures) &&
    selectedStep !== "AWAITING_SIGNOFF" && selectedStep !== "EXECUTION" &&
    selectedStep !== "AWAITING_ACCEPTANCE" && explicitMaterial?.kind !== "PROPOSAL";
  // Per-surface counts keep one notice per selected identity; each child adds
  // its own retained-data queries before deciding to display it.
  const signoffRefreshFailures = retainedRefreshFailureCount(
    signoffPackageQuery, prospectiveArtifactsQuery, selectedApprovalArtifactsQuery,
    approvalsQuery, currentApprovalQuery, inspectionTasksObservation,
  );
  const acceptanceRefreshFailures = retainedRefreshFailureCount(
    approvalsQuery, currentApprovalQuery, ...qaHistories, qaProofQuery,
    inspectionTasksObservation,
  );
  let currentRounds: ReturnType<typeof reconstructCandidateRounds> = new Map();
  let acceptanceCoherent = executionHistoryQuery?.isSuccess === true && !transportConverging && semanticCoherence === "COHERENT" && !mutationConflict;
  if (currentApproval != null && currentReviewHistory.length > 0) {
    try { currentRounds = reconstructCandidateRounds(currentApproval,coherenceTasks,runs,allRunEvents,currentReviewHistory); }
    catch { if (acceptanceDiagnostic === null) acceptanceCoherent = false; }
  }
  const acceptanceInput = {
    current:workItem.stage === "AWAITING_ACCEPTANCE", coherent:acceptanceCoherent,
    mutationConflict, approval:currentApproval ?? null, history:currentReviewHistory,
    // Keep the last successful exact-key observation for inspection; coherent
    // remains false during fetching, so the core still rejects every mutation.
    currentProof:qaProofQuery.isSuccess ? qaProofQuery.data : null,
    diagnostic:acceptanceDiagnostic, rounds:currentRounds,tasks:coherenceTasks,runs,runEvents:allRunEvents,
  };
  let acceptanceDecision: ReturnType<typeof deriveAcceptanceDecision> = {tag:"NONE"};
  try { acceptanceDecision = deriveAcceptanceDecision(acceptanceInput); } catch { /* incoherent proof cannot admit action */ }
  const currentAttention = deriveCurrentAttention({
    workItem,
    acceptanceDecision,
    coherence: transportConverging || semanticCoherence === null ? "CONVERGING" : semanticCoherence,
    mutationConflict,
    stageInteraction: currentStageInteraction,
    proposal: proposalDecision,
    recovery,
    currentness,
    executionOwner,
    automaticWorkActive: currentRunningTasks.some(task =>
      executionTaskRuns(task.id,runs).some(runIsActive) &&
      runningActionObservations.get(task.id)?.isSuccess === true),
    ordinaryActionAvailable: preSignoff.has(workItem.stage)
      ? ordinaryStageStartIsAdmitted(workItem, runs)
      : workItem.status === "ACTIVE" && !runs.some(runIsActive),
  });
  const railItems = deriveWorkflowRail(
    workItem,
    reachedStages,
    currentAttention,
    recovery,
    selectedStep,
  );
  const mutationsDisabled = currentAttention === "CONVERGING";
  const interactionMutationsDisabled =
    mutationsDisabled || currentAttention === "MUTATION_CONFLICT";
  const activeRunOwnsAuthoring = runs.some(runIsActive);
  // CL-SD05: a settled current authoring turn may admit an explicitly reviewed
  // source write. Only a turn actually processing owns authoring; polling or
  // an internal linked replacement does not silently lock the editor.
  const activeProcessingOwnsAuthoring = runs.some((run) => runIsActive(run) &&
    (run.id !== currentStageRun?.id || currentStageInteraction?.tag === "PROCESSING"));
  const sourceMutationsDisabled =
    interactionMutationsDisabled || approvalMembershipUnresolved || sourceSettlement !== null;
  const documentMutationsDisabled =
    interactionMutationsDisabled || activeRunOwnsAuthoring || approvalMembershipUnresolved || sourceSettlement !== null;
  const authoringBlockedReason = activeRunOwnsAuthoring
    ? "Finish or cancel the active workflow attempt before editing or saving this document."
    : documentMutationsDisabled
      ? "Document authoring is unavailable until the current workflow state is reconciled."
      : undefined;
  const workflowMutationsDisabled =
    interactionMutationsDisabled || sourceSettlement !== null ||
    (stageAuthorityRequired && !authorityReady && proposalDecision.tag === "NONE") ||
    (currentness.tag === "STALE" && !activeRunOwnsAuthoring) ||
    validationObservationError !== null;

  const dirtyArtifact = dirty && explicitMaterial?.kind === "STAGE_DOCUMENT"
    ? inspectionArtifacts.find(artifact => artifact.id === explicitMaterial.artifactId) : undefined;
  const refreshedDirtyArtifact = dirtyArtifact === undefined ? undefined :
    artifacts.find(artifact => artifact.workItemId === dirtyArtifact.workItemId &&
      artifact.repositoryPath === dirtyArtifact.repositoryPath && artifact.role === dirtyArtifact.role);
  // This is current observation of the same document, not a new target for
  // the submitted buffer. MarkdownEditor retains the original loaded hash.
  const observedExplicitMaterial: WorkflowMaterial | null = refreshedDirtyArtifact === undefined
    ? explicitMaterial : {kind:"STAGE_DOCUMENT",artifactId:refreshedDirtyArtifact.id};
  const resolvedMaterial = resolveWorkflowMaterial({
    workItem,
    selectedStep,
    reachedStages,
    runs,
    artifacts: inspectionArtifacts,
    currentStageRunId: currentStageRun?.id ?? null,
    currentStageRunActive: currentStageRun !== null && runIsActive(currentStageRun),
    currentAttention,
    stageInteraction: currentStageInteraction,
    executionOwner: selectedStep === "EXECUTION" && executionApprovalId !== currentApproval?.id ? {tag:"NONE"} : executionOwner,
    // A working draft is material beside the dialogue, never a replacement
    // Review screen. Only deliberate inspection selects the proposal Review.
    pendingProposal: null,
    approvalPackageAvailable: signoffPackageQuery.data != null,
    tasks: selectedStep === "EXECUTION" ? inspectionTasks : tasks,
    selectedTaskId,
    selectedRunId,
    explicitSelection: observedExplicitMaterial,
    dirtyDocument: dirty,
  });
  const material: WorkflowMaterial = resolvedMaterial.kind === "EXECUTION_TASK" && executionApprovalId !== null
    ? {...resolvedMaterial, approvalId: executionApprovalId}
    : resolvedMaterial.kind !== "APPROVAL_PACKAGE" ? resolvedMaterial :
    selectedApprovalUnresolved ? resolvedMaterial :
    selectedApproval !== null ? {
      kind: "APPROVAL_PACKAGE", approvalId: selectedApproval.id,
      ...(resolvedMaterial.approvalId === selectedApproval.id ? {
        artifactId: resolvedMaterial.artifactId, taskId: resolvedMaterial.taskId,
      } : {}),
    } : bindProspectiveApprovalSelection(resolvedMaterial, packageHash);
  const supersededProspective = material.kind === "APPROVAL_PACKAGE" &&
    (prospectiveApprovalIsSuperseded(material, packageHash) ||
      (material.approvalId === undefined && material.packageHash !== undefined &&
        workItem.stage !== "AWAITING_SIGNOFF"));
  useEffect(() => {
    if (selectedStep !== "AWAITING_SIGNOFF" || workItem.stage !== "AWAITING_SIGNOFF" ||
        material.kind !== "APPROVAL_PACKAGE" || material.approvalId !== undefined ||
        material.packageHash === undefined) return;
    setExplicitMaterial(previous => previous === null ||
      (previous.kind === "APPROVAL_PACKAGE" && previous.approvalId === undefined &&
        previous.packageHash === undefined) ? material : previous);
  }, [selectedStep, workItem.stage, material.kind, packageHash, explicitMaterial]);
  const supersededHash = supersededProspective && material.kind === "APPROVAL_PACKAGE"
    ? material.packageHash : undefined;
  const supersededPackage = supersededHash === undefined ? null :
    queryClient.getQueryData<SignoffPackage>(workbenchQueryKeys.observedSignoffPackage(workItem.id, supersededHash)) ?? null;
  const supersededArtifacts = supersededHash === undefined ? [] :
    queryClient.getQueryData<readonly ArtifactRef[]>(workbenchQueryKeys.signoffPackageArtifacts(workItem.id, supersededHash)) ?? [];
  const resolvedCurrentMaterial = resolveWorkflowMaterial({
    workItem,
    selectedStep: workItem.stage,
    reachedStages,
    runs,
    artifacts,
    currentStageRunId: currentStageRun?.id ?? null,
    currentStageRunActive: currentStageRun !== null && runIsActive(currentStageRun),
    currentAttention,
    stageInteraction: currentStageInteraction,
    executionOwner,
    pendingProposal: null,
    approvalPackageAvailable: signoffPackageQuery.data != null,
    tasks: coherenceTasks,
    selectedTaskId: null,
    selectedRunId: null,
    explicitSelection: null,
    dirtyDocument: false,
  });
  const canonicalCurrentMaterial: WorkflowMaterial =
    resolvedCurrentMaterial.kind === "APPROVAL_PACKAGE" && packageHash !== null
      ? {kind:"APPROVAL_PACKAGE",packageHash}
      : resolvedCurrentMaterial.kind === "EXECUTION_TASK" && currentApproval != null
        ? {...resolvedCurrentMaterial, approvalId:currentApproval.id} : resolvedCurrentMaterial;
  const evidence =
    material.kind === "EVIDENCE" ? material.selection : null;
  const materialIdentity = workflowMaterialIdentity(material);
  const canonicalCurrentMaterialIdentity =
    workflowMaterialIdentity(canonicalCurrentMaterial);
  const materialStateForArtifact = (artifact: ArtifactRef) => {
    const owner = artifact.role;
    if (owner !== "R1" && owner !== "R2" && owner !== "DESIGN" && owner !== "PLAN" && owner !== "R3") return null;
    if (approvalMembershipUnresolved || artifactsQuery.data === undefined || runsQuery.data === undefined ||
      runs.some((run, index) => run.role === "STAGE" && run.stage === owner &&
        runEventQueries[index]?.data === undefined)) return null;
    const current = currentArtifactIds.has(artifact.id);
    const reach = reachStateForStage(workItem, reachedStages, owner);
    return deriveMaterialPresentationState(
      current,
      reach,
      materialCurrentnessForStage(currentness, owner),
      artifactHasCurrentStageConformance(artifact, runs, allRunEvents),
      signedArtifactIds.has(artifact.id) && reach !== "UNREACHED",
    );
  };
  const selectedStageMaterialState = selectedStageArtifact === null
    ? null : materialStateForArtifact(selectedStageArtifact);
  const selectedDocumentArtifact = material.kind === "STAGE_DOCUMENT"
    ? inspectionArtifacts.find((artifact) => artifact.id === material.artifactId) ?? null
    : null;
  const selectedDocumentMaterialState = selectedDocumentArtifact === null
    ? null : materialStateForArtifact(selectedDocumentArtifact);

  const currentStepSelectedForMaterial = selectedStep === workItem.stage;
  const explicitStageArtifactId =
    explicitMaterial?.kind === "STAGE_DOCUMENT"
      ? explicitMaterial.artifactId
      : null;
  const explicitStageArtifactStillCurrent =
    explicitStageArtifactId !== null &&
    inspectionArtifacts.some((artifact) => artifact.id === explicitStageArtifactId);

  useEffect(() => {
    if (
      explicitStageArtifactId === null ||
      explicitStageArtifactStillCurrent ||
      !currentStepSelectedForMaterial ||
      selectedStageArtifact === null
    ) {
      return;
    }
    setExplicitMaterial({
      kind: "STAGE_DOCUMENT",
      artifactId: selectedStageArtifact.id,
    });
  }, [
    explicitStageArtifactId,
    explicitStageArtifactStillCurrent,
    currentStepSelectedForMaterial,
    selectedStageArtifact?.id,
  ]);

  const currentStageEventUpdatedAt =
    currentStageRun === null
      ? 0
      : runs.reduce(
          (updatedAt, run, index) =>
            run.id === currentStageRun.id
              ? runEventQueries[index]?.dataUpdatedAt ?? updatedAt
              : updatedAt,
          0,
        );
  const currentTaskUpdatedAt =
    workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE" || workItem.stage === "COMPLETE"
      ? tasksQuery.dataUpdatedAt
      : 0;
  const currentSignoffUpdatedAt =
    workItem.stage === "AWAITING_SIGNOFF"
      ? signoffPackageQuery.dataUpdatedAt
      : 0;
  const observationVersion = [
    workItem.id,
    workItem.stage,
    workItem.status,
    workItem.outcome ?? "",
    workItem.sourceSha256,
    selectedWorkItemUpdatedAt,
    runsQuery.dataUpdatedAt,
    currentStageEventUpdatedAt,
    artifactsQuery.dataUpdatedAt,
    currentTaskUpdatedAt,
    sourceQuery.dataUpdatedAt,
    diagnosticsQuery.dataUpdatedAt,
    currentSignoffUpdatedAt,
  ].join(":");

  useEffect(() => {
    headingRef.current?.focus();
    return () => { returnFocusCleanup.current?.(); };
  }, [workItem.id]);

  // A scoped inspection notice is presentation-local and clears on a real
  // selection change, never persisted workflow state.
  useEffect(() => {
    setUnavailableEventDetail(null);
  }, [workItem.id, selectedStep]);

  useEffect(() => {
    if (
      mutationConflict &&
      !transportConverging &&
      currentObservationError === null &&
      mutationConflictObservation.current !== null &&
      mutationConflictWorkItemUpdatedAt.current !== null &&
      selectedWorkItemUpdatedAt !== mutationConflictWorkItemUpdatedAt.current &&
      mutationConflictObservation.current !== observationVersion
    ) {
      mutationConflictObservation.current = null;
      mutationConflictWorkItemUpdatedAt.current = null;
      setMutationConflict(false);
    }
  }, [
    currentObservationError,
    mutationConflict,
    observationVersion,
    selectedWorkItemUpdatedAt,
    transportConverging,
  ]);

  useEffect(() => {
    onContextSelectionChange(selectedStep, material);
  }, [
    materialIdentity,
    onContextSelectionChange,
    selectedStep,
  ]);

  useEffect(() => {
    if (
      material.kind !== "SOURCE_DOCUMENT" &&
      material.kind !== "STAGE_DOCUMENT" &&
      material.kind !== "SUPPORTING_DOCUMENT" &&
      selectedStep !== "AWAITING_SIGNOFF"
    ) {
      onContextDocumentChange(null, null);
    }
  }, [
    materialIdentity,
    onContextDocumentChange,
    selectedStep,
  ]);

  useEffect(() => {
    if (dirty) return;
    const priorStage = priorWorkItemStage.current;
    if (priorStage === workItem.stage) return;

    priorWorkItemStage.current = workItem.stage;
    if (selectedStep !== priorStage) return;

    returnFocusCleanup.current?.();
    setSelectedStep(workItem.stage);
    setExplicitMaterial(null);
    setReturnSelection(null);
  }, [
    dirty,
    selectedStep,
    workItem.stage,
  ]);

  const refreshWorkbenchMutation = async (acceptedEvent?: RunEvent): Promise<void> => {
    setMutationRefreshPending(true);
    if (acceptedEvent !== undefined) {
      const eventKey = workbenchQueryKeys.runEvents(acceptedEvent.runId);
      queryClient.setQueryData<readonly RunEvent[]>(eventKey, (current = []) => {
        const byId = new Map(
          [...current, acceptedEvent].map((event) => [event.id, event] as const),
        );
        return [...byId.values()].sort(
          (left, right) =>
            left.sequence - right.sequence ||
            left.id.localeCompare(right.id),
        );
      });
    }
    try {
      await invalidateWorkbenchMutation(queryClient, workItem.id);
    } finally {
      setMutationRefreshPending(false);
    }
  };
  const invalidate = async (): Promise<void> => {
    await refreshWorkbenchMutation();
  };

  const followCurrentMaterial = (): void => {
    returnFocusCleanup.current?.();
    setSelectedStep(workItem.stage);
    setExplicitMaterial(null);
    setReturnSelection(null);
    setReturnFocusName(null);
    setSourceClarificationDraft(null);
  };

  // CL-SD05: the proposed wording is opened in the one existing body-only
  // source editor for explicit operator review and confirmation. No write,
  // synthetic proposal or second editor is created by this navigation.
  const openSourceClarification = (body: string): void => {
    setSourceClarificationDraft(body);
    setReturnSelection(null);
    setReturnFocusName(null);
    setExplicitMaterial({ kind: "SOURCE_DOCUMENT" });
  };

  const reportMutationError = (error: unknown): void => {
    const diagnostic = api.sourceSettlementDiagnostic(error);
    if (diagnostic !== null && diagnostic.projectId === workItem.projectId && diagnostic.workItemId === workItem.id && diagnostic.path === workItem.sourcePath) {
      setSourceSettlement(diagnostic);
    }
    if (!api.isCurrentStateConflict(error)) return;
    mutationConflictObservation.current = observationVersion;
    mutationConflictWorkItemUpdatedAt.current = selectedWorkItemUpdatedAt;
    setMutationConflict(true);
  };

  const titleMutation = useMutation({
    mutationFn: (command: UpdateWorkItemTitle) => {
      if (documentMutationsDisabled || command.expectedSourceSha256 !== workItem.sourceSha256)
        throw new TypeError("work item title authoring is not currently admitted against the loaded source");
      return api.updateWorkItemTitle(workItem.id, command);
    },
    onSuccess: async (result) => {
      if (result.tag === "STALE") {
        setTitleError("The WorkItem source changed. Reload the current title before editing again.");
        await invalidate();
        return;
      }
      setTitleEditing(false);
      setTitleError(null);
      await invalidate();
    },
    onError: async (error) => { reportMutationError(error); await invalidate(); },
  });

  const archiveMutation = useMutation({
    mutationFn: (command: SetWorkItemArchived) => {
      if (mutationsDisabled || sourceSettlement !== null || command.expectedArchived !== workItem.archived)
        throw new TypeError("workflow observation, archive identity or source settlement is unresolved");
      return api.setWorkItemArchived(workItem.id, command);
    },
    onSuccess: async () => {
      setConfirmArchive(null);
      await invalidate();
      onBack();
    },
    onError: async (error) => {
      reportMutationError(error);
      if (api.sourceSettlementDiagnostic(error) !== null) setConfirmArchive(null);
      await invalidate();
    },
  });

  const commitSelection = (
    next: WorkspaceSelection,
    nextReturnSelection: WorkspaceSelection | null = null,
  ): void => {
    returnFocusCleanup.current?.();
    setSelectedStep(next.step);
    setExplicitMaterial(next.material);
    setReturnSelection(nextReturnSelection);
  };

  const requestSelection = (
    next: WorkspaceSelection,
    nextReturnSelection: WorkspaceSelection | null = null,
  ): void => {
    if (dirty) {
      setPendingSelection(next);
      setPendingReturnSelection(nextReturnSelection);
      return;
    }
    commitSelection(next, nextReturnSelection);
  };

  // The continuation-required observation admits only the exact successor,
  // not ordinary activity mutations. Render and dispatch use the same gate.
  const stageStartReady =
    !interactionMutationsDisabled && sourceSettlement === null &&
    authorityRecoveryReady && currentness.tag !== "STALE" &&
    validationObservationError === null;
  const canStart =
    stageStartReady && authorityReady && currentAttention === "ACTIONABLE" &&
    ordinaryStageStartIsAdmitted(workItem, runs);
  const canRetry =
    stageStartReady && stageRecoveryStartIsAdmitted(workItem, runs, currentStageInteraction, proposalDecision, recovery, currentness);

  const start = useMutation({
    mutationFn: (independent: Run["id"] | null = null) => {
      if ((!canStart && !canRetry) || dirty)
        throw new TypeError("workflow observation is not ready for Start");
      if (independent !== null && (recovery.tag !== "RETRY_CURRENT_STAGE" || independent !== currentStageRun?.id))
        throw new TypeError("stage predecessor changed");
      if (currentStageRun !== null) {
        if (independent !== null || currentStageRun.status === "CANCELLED")
          return api.startInteractiveRun(workItem.id,{mode:"INTERACTIVE",expectedTerminalRunId:currentStageRun.id});
        if (recovery.tag === "RETRY_CURRENT_STAGE" || runIsActive(currentStageRun)) {
          const adopted = currentStageEvents.findLast(event => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && event.event.disposition === "ADOPTED");
          return api.startInteractiveRun(workItem.id,{mode:"INTERACTIVE",continueFromRunId:currentStageRun.id,
            expectedAdoptedArtifactRefId:adopted?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ? adopted.event.adoptedArtifactRefId : null});
        }
      }
      return api.startInteractiveRun(workItem.id);
    },
    onSuccess: async (run) => {
      setIndependentPredecessor(null);
      // Start is a current-following transition. Do not pin the returned Run
      // through deliberate inspection; otherwise it will hide a later current proposal or
      // required action.
      followCurrentMaterial();
      queryClient.setQueryData<readonly Run[]>(
        workbenchQueryKeys.runs(workItem.id),
        (current) => [...(current ?? []).filter((item) => item.id !== run.id), run],
      );
      await invalidate();
    },
    onError: async (error) => {
      reportMutationError(error);
      await invalidate();
    },
  });

  const resumeCurrent = useMutation({
    mutationFn: () => {
      if (!canResume) {
        throw new TypeError("workflow observation is not ready for Resume");
      }
      return api.resumeWorkItem(workItem.id);
    },
    onSuccess: async () => {
      await invalidate();
    },
    onError: async (error) => {
      reportMutationError(error);
      await invalidate();
    },
  });

  const reconcileAuthority = useMutation({
    mutationFn: async (): Promise<Readonly<{ settledPath: string | null }>> => {
      if (!canReconcile) {
        throw new TypeError("workflow observation is not ready for reconciliation");
      }
      if (sourceAuthorityRequiresReconciliation) {
        const result = await api.reconcileProjectSources(workItem.projectId, workItem.repositoryRoot);
        if (sourceSettlement !== null) {
          const current = await api.readReconciledWorkItem(workItem.projectId, workItem.id, workItem.sourcePath, workItem.repositoryRoot);
          if (current === null || current.sourcePath !== sourceSettlement.path ||
              sourceDiagnosticsForWorkItem(current, result.diagnostics).length > 0) {
            throw new TypeError("Source settlement remains unresolved after exact reconciliation");
          }
          if (api.sourceSettlementDiagnostic(titleMutation.error) !== null && titleMutation.variables !== undefined) {
            if (current.title === titleMutation.variables.title) {
              setTitleEditing(false);
              setTitleError(null);
              titleMutation.reset();
            } else {
              setTitleError("Source reconciled, but the submitted title is not the current title. Discard the retained edit before editing again.");
            }
          }
          if (api.sourceSettlementDiagnostic(archiveMutation.error) !== null && archiveMutation.variables !== undefined &&
              current.archived === archiveMutation.variables.archived) archiveMutation.reset();
          setConfirmArchive(null);
          return { settledPath: sourceSettlement.path };
        }
        return { settledPath: null };
      }
      if (observedStaleOwner !== null && authorityRecoveryReady) {
        if (workItem.stage === "EXECUTION" && currentApproval != null) {
          await api.reconcileWorkItemAuthority(workItem.id,{expectedOwner:observedStaleOwner,expectedApprovalId:currentApproval.id});
          return { settledPath: null };
        }
        if (workItem.stage === "R1" || workItem.stage === "R2" || workItem.stage === "DESIGN" || workItem.stage === "PLAN" || workItem.stage === "R3") {
          await api.reconcileWorkItemAuthority(workItem.id,{expectedOwner:observedStaleOwner,expectedStage:workItem.stage,expectedRunId:currentStageRun?.id ?? null});
          return { settledPath: null };
        }
      }
      if (packageStaleOwner !== null) {
        await api.reconcileWorkItemAuthority(workItem.id, {
          expectedOwner: packageStaleOwner,
        });
        return { settledPath: null };
      }
      throw new TypeError("no stale authority owner is available for reconciliation");
    },
    onSuccess: async (result) => {
      await invalidate();
      if (result.settledPath === null) return;
      // The mutation response is not itself a settled projection. Release the
      // retained diagnostic only after refreshed source identity and the
      // diagnostic register both prove convergence for this exact WorkItem.
      const [current, diagnostics] = await Promise.all([
        api.readReconciledWorkItem(workItem.projectId, workItem.id, workItem.sourcePath, workItem.repositoryRoot),
        api.listWorkItemSourceDiagnostics(),
      ]);
      if (current !== null && current.sourcePath === result.settledPath &&
          sourceDiagnosticsForWorkItem(current, diagnostics).length === 0) {
        setSourceSettlement(null);
      }
    },
    onError: async (error) => {
      reportMutationError(error);
      await invalidate();
    },
  });

  const setDirtyState = (value: boolean): void => {
    if (
      value &&
      explicitMaterial === null &&
      (
        material.kind === "SOURCE_DOCUMENT" ||
        material.kind === "STAGE_DOCUMENT" ||
        material.kind === "SUPPORTING_DOCUMENT"
      )
    ) {
      setExplicitMaterial(material);
    }
    setDirty(value);
    onDirtyChange(value);
  };

  const inspectWorkflowStep = (step: WorkItem["stage"]): void => {
    requestSelection({ step, material: null });
  };

  const focusReturnedControl = (name: string): void => {
    returnFocusCleanup.current?.();
    let frame = 0;
    // A returned selection may still be waiting on React/Suspense or query
    // convergence. Restore once when its actual control is available; never
    // steal focus after a subsequent operator interaction or navigation.
    const cleanup = (): void => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("pointerdown", cleanup, true);
      document.removeEventListener("keydown", cleanup, true);
      if (returnFocusCleanup.current === cleanup) returnFocusCleanup.current = null;
    };
    const restore = (): void => {
      if (returnFocusCleanup.current !== cleanup) return;
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
        .filter(button => !button.disabled && button.getClientRects().length > 0 &&
          button.closest("[inert], [aria-hidden='true']") === null);
      const target = buttons.find(button => button.getAttribute("data-testid") === name) ??
        buttons.find(button => button.getAttribute("aria-label") === name) ??
        buttons.find(button => button.textContent?.trim() === name);
      if (target === undefined) return;
      target.focus();
      if (document.activeElement === target) cleanup();
    };
    const observer = new MutationObserver(restore);
    returnFocusCleanup.current = cleanup;
    document.addEventListener("pointerdown", cleanup, true);
    document.addEventListener("keydown", cleanup, true);
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        observer.observe(document.body, {
          childList: true, subtree: true, attributes: true,
          attributeFilter: ["disabled", "hidden", "inert", "aria-hidden", "class", "style"],
        });
        restore();
      });
    });
  };

  useEffect(() => {
    const prior = priorContext.current;
    priorContext.current = { workItemId: workItem.id, open: contextOpen };
    if (prior.workItemId !== workItem.id) return;
    if (contextOpen) returnFocusCleanup.current?.();
    else if (prior.open) focusReturnedControl("workitem-context-toggle");
  }, [contextOpen, workItem.id]);

  const openEvidence = (selection: EvidenceSelection): void => {
    const origin: WorkspaceSelection = { step: selectedStep, material };
    setReturnFocusName(
      selection.kind === "EVIDENCE"
        ? "Evidence: " + selection.relativePath
        : selection.label === "Lifecycle document exact bytes"
          ? "Inspect exact bytes"
          : "Open " + selection.label,
    );
    requestSelection(
      {
        step: selectedStep,
        material: { kind: "EVIDENCE", selection },
      },
      origin,
    );
  };

  const openArtifactEvidence = (artifactId: ArtifactRef["id"]): void => {
    openEvidence({
      kind: "ARTIFACT",
      artifactId,
      label: "Lifecycle document exact bytes",
    });
  };

  // Exact event inspection routes only to existing owners: Evidence for the
  // event's bounded original refs, Context for the exact selected attempt
  // identity. No second primary surface and no raw event dump is introduced.
  const openEventDetail = (selection: RunEventDetailSelection): void => {
    const event = allRunEvents.find(value =>
      value.id === selection.eventId && value.runId === selection.runId);
    if (event === undefined) {
      // Missing historical evidence is explicit, never a silent no-op.
      setUnavailableEventDetail(selection);
      return;
    }
    setUnavailableEventDetail(null);
    const run = runs.find(candidate => candidate.id === selection.runId);
    if (run === undefined) { setUnavailableEventDetail(selection); return; }
    onContextSelectionChange(run.stage, { kind: "STAGE_RUN", runId: run.id, eventId: event.id });
    onContextOpenChange(true);
  };

  const openProposalReview = (selection: ProposalSelection): void => {
    setReturnFocusName("Inspect proposed document change");
    const ownerRun = runs.find((run) => run.id === selection.runId);
    const ownerStep = ownerRun?.stage ?? selectedStep;
    const origin: WorkspaceSelection = {
      step: ownerStep,
      material: { kind: "STAGE_RUN", runId: selection.runId },
    };
    requestSelection(
      {
        step: ownerStep,
        material: {
          kind: "PROPOSAL",
          runId: selection.runId,
          eventId: selection.eventId,
        },
      },
      origin,
    );
  };

  const openSupportingMaterial = (nextMaterial: WorkflowMaterial): void => {
    const origin: WorkspaceSelection = { step: selectedStep, material };
    requestSelection(
      { step: selectedStep, material: nextMaterial },
      origin,
    );
  };

  const returnFromTransient = (): void => {
    const origin = returnSelection;
    const focusName = returnFocusName ??
      (material.kind === "PROPOSAL" ? "Inspect proposed document change" : null);
    setReturnSelection(null);
    setReturnFocusName(null);
    // Back is deliberate inspection. A successful disposition follows the
    // current material instead, through ProposalReview's settlement callback.
    if (origin) commitSelection(origin);
    else if (material.kind === "PROPOSAL") {
      commitSelection({
        step: selectedStep,
        material: { kind: "STAGE_RUN", runId: material.runId },
      });
    } else {
      setExplicitMaterial(null);
    }
    if (focusName) focusReturnedControl(focusName);
  };

  const currentStepSelected = selectedStep === workItem.stage;
  const canResume =
    !interactionMutationsDisabled && sourceSettlement === null && !dirty && authorityReady &&
    recovery.tag === "RESUME_CURRENT_OWNER" && nonExecutionResumeIsAdmitted(workItem, runs);
  const canReconcile =
    !interactionMutationsDisabled &&
    (recovery.tag === "RECONCILE_AUTHORITY" || sourceSettlement !== null) &&
    (sourceAuthorityRequiresReconciliation || packageStaleOwner !== null || authorityRecoveryReady) &&
    authorityReturnIsAdmitted(workItem, runs, proposalDecision, currentStageInteraction, sourceAuthorityRequiresReconciliation);
  const currentProviderFailure = currentStageEvents.findLast(event =>
    event.event.tag === "PROVIDER_FAILED" || event.event.tag === "PRODUCTIVE_INVOCATION_FAILED");
  const currentProviderFailurePresentation = currentProviderFailure === undefined
    ? null : runEventPresentation(currentProviderFailure);
  const summaryBlocker = sourceSettlement !== null
    ? { status: "error" as const, title: "Source settlement requires reconciliation", description: sourceSettlement.detail }
    : sourceDiagnostics[0]
      ? {
          status: "error" as const,
          title: "Work request source needs attention",
          description: sourceDiagnostics[0].detail,
        }
      : sourceAuthorityChanged
        ? {
            status: "warning" as const,
            title: "Work request source changed",
            description:
              "Reconcile the current Work request before continuing this workflow.",
          }
        : stageObservationError !== null
          ? { status: "error" as const, title: "Workflow observation unavailable", description: stageObservationError.message }
        : authorityObservationFailed
          ? { status: "error" as const, title: "Workflow authority observation unavailable",
              description: authorityCurrentnessQuery.error instanceof Error ? authorityCurrentnessQuery.error.message : String(authorityCurrentnessQuery.error) }
        : currentAttention === "MUTATION_CONFLICT"
          ? {
              status: "error" as const,
              title: "Workflow state changed during the action",
              description:
                "Review the refreshed current workflow state before attempting another mutation.",
            }
          : start.error
        ? {
            status: "error" as const,
            title: "Could not start current workflow step",
            description: start.error instanceof Error
              ? start.error.message
              : String(start.error),
          }
        : resumeCurrent.error
          ? {
              status: "error" as const,
              title: "Could not resume current workflow owner",
              description: resumeCurrent.error instanceof Error
                ? resumeCurrent.error.message
                : String(resumeCurrent.error),
            }
          : reconcileAuthority.error
            ? {
                status: "error" as const,
                title: "Could not reconcile current authority",
                description: reconcileAuthority.error instanceof Error
                  ? reconcileAuthority.error.message
                  : String(reconcileAuthority.error),
              }
            : workItem.stage === "AWAITING_ACCEPTANCE" && acceptanceDiagnostic !== null && acceptanceDecision.tag === "NONE"
              ? { status: "error" as const, title: "Review admission blocked", description: acceptanceDiagnostic.message }
            : currentAttention === "BLOCKER"
            ? {
                status: "error" as const,
                title: workflow.label + " is blocked",
                description: currentProviderFailurePresentation?.detail ??
                  (currentStageEvents.findLast(event => event.event.tag === "STAGE_BLOCKED")?.event.tag === "STAGE_BLOCKED"
                    ? currentStageEvents.flatMap(event => event.event.tag === "STAGE_BLOCKED" ? [event.event.reason] : []).at(-1) ?? "Resolve the current canonical blocker before continuing."
                    : "Resolve the current canonical blocker before continuing."),
              }
            : currentAttention === "RECOVERY"
              ? {
                  status: "warning" as const,
                  title: currentProviderFailurePresentation?.label ?? workflow.label + " requires recovery",
                  description: currentProviderFailurePresentation?.detail ??
                    "Use the current governed recovery action before continuing.",
                }
              : currentness.tag === "STALE"
                ? {
                    status: "warning" as const,
                    title: "Approval authority is stale",
                    description:
                      "Return workflow ownership to " +
                      workflowPresentation(currentness.owner).label +
                      " before continuing.",
                  }
                : workItem.stage === "AWAITING_SIGNOFF" &&
                    signoffPackageQuery.isError
                  ? {
                    status: "error" as const,
                    title: "Approval package unavailable",
                    description: signoffPackageQuery.error instanceof Error
                      ? signoffPackageQuery.error.message
                      : String(signoffPackageQuery.error),
                  }
                : null;

  const inspectingCurrentPackage = currentStepSelected && material.kind === "APPROVAL_PACKAGE" &&
    material.approvalId === undefined && material.packageHash !== undefined &&
    material.packageHash === packageHash;
  const inspectedHistorical =
    !currentStepSelected ||
    (materialIdentity !== canonicalCurrentMaterialIdentity && !inspectingCurrentPackage);

  const currentOwnerAction =
    authorityObservationFailed && !canReconcile ? (
      <WorkbenchAction label="Retry authority observation" tone="primary"
        loading={authorityCurrentnessQuery.isFetching} disabled={authorityCurrentnessQuery.isFetching}
        onClick={() => { void authorityCurrentnessQuery.refetch(); }} />
    ) : canRetry ? (
      <>
        <WorkbenchAction
          label={(recovery.tag === "START_NEW_STAGE_ATTEMPT" ? "Start new " : "Retry ") + workflow.label}
          tone="primary"
          loading={start.isPending}
          disabled={mutationsDisabled || dirty || start.isPending}
          onClick={() => start.mutate(null)}
        />
        {recovery.tag === "RETRY_CURRENT_STAGE" && currentStageRun !== null ? (
          <WorkbenchAction label="Start independent attempt"
            disabled={mutationsDisabled || dirty || start.isPending}
            onClick={() => setIndependentPredecessor(currentStageRun.id)} />
        ) : null}
      </>
    ) : canResume ? (
      <WorkbenchAction
        label="Resume resolved blocker"
        tone="primary"
        loading={resumeCurrent.isPending}
        disabled={mutationsDisabled || resumeCurrent.isPending}
        onClick={() => resumeCurrent.mutate()}
      />
    ) : canReconcile ? (
      <WorkbenchAction
        label={
          sourceAuthorityRequiresReconciliation
            ? "Reconcile source authority"
            : currentness.tag === "STALE"
              ? "Return to " + workflowPresentation(currentness.owner).label
              : "Reconcile authority"
        }
        tone="primary"
        loading={reconcileAuthority.isPending}
        disabled={mutationsDisabled || reconcileAuthority.isPending}
        onClick={() => reconcileAuthority.mutate()}
      />
    ) : canStart ? (
      <WorkbenchAction
        label={startLabelForStage(workItem.stage)}
        tone="primary"
        loading={start.isPending}
        disabled={mutationsDisabled || dirty || start.isPending}
        onClick={() => start.mutate(null)}
      />
    ) : null;

  const currentMaterialAction =
    titleEditing && !sourceAuthorityRequiresReconciliation ? undefined :
    sourceSettlement !== null && canReconcile && dirty &&
      (material.kind === "SOURCE_DOCUMENT" || material.kind === "STAGE_DOCUMENT") ? currentOwnerAction ?? undefined :
    inspectedHistorical ? (
      <WorkbenchAction
        label={"Return to " + workflow.label}
        tone="primary"
        onClick={() => requestSelection({ step: workItem.stage, material: null })}
      />
    ) : currentOwnerAction ?? undefined;

  const currentReviewNotice =
    summaryBlocker === null ? undefined : (
      <WorkbenchNotice
        tone={summaryBlocker.status === "error" ? "danger" : summaryBlocker.status}
        title={summaryBlocker.title}
        description={summaryBlocker.description}
      />
    );

  const currentRequestId = currentStageInteraction?.tag === "REQUIRED_INPUT" ? currentStageInteraction.requestEventId : null;
  const currentRequest = currentRequestId === null ? undefined :
    allRunEvents.find(event => event.id === currentRequestId &&
      event.runId === currentStageRun?.id && event.event.tag === "HUMAN_INPUT_REQUESTED");
  const currentInspectionReason = currentRequest?.event.tag === "HUMAN_INPUT_REQUESTED"
    ? currentRequest.event.question
    : currentAttention === "PROPOSAL_DECISION" ? "A document change requires your decision."
    : currentAttention === "PROPOSAL_ADOPTION" ? "The current document change is being applied."
    : currentAttention === "CONVERGING" ? "The current workflow state is being refreshed."
    : summaryBlocker?.description;
  const historicalReturn =
    inspectedHistorical && currentMaterialAction !== undefined
      ? <>{currentInspectionReason === undefined ? null : <span>{currentInspectionReason}</span>}{currentMaterialAction}</>
      : undefined;

  const currentInteractionAttention =
    !inspectedHistorical && summaryBlocker !== null ? (
      <WorkbenchAttention
        title={summaryBlocker.title}
        description={summaryBlocker.description}
        action={currentMaterialAction}
      />
    ) : !inspectedHistorical && currentMaterialAction != null ? (
      <WorkbenchAttention
        title={workflow.label + " is ready for your action"}
        action={currentMaterialAction}
      />
    ) : undefined;

  const semanticWorkItemKind = schemas.find(
    (schema) => schema.schemaId === workItem.schemaId,
  )?.kind;
  const workItemKindLabel = semanticWorkItemKind === undefined
    ? "Work item"
    : semanticWorkItemKind.charAt(0) + semanticWorkItemKind.slice(1).toLowerCase();

  const identity = (
    <WorkItemIdentityRow
      title={workItem.title}
      kind={workItemKindLabel}
      headingRef={headingRef}
      editing={
        titleEditing ? (
          <div className="order-workitem-title-edit">
            <TextInput label="Work item title" isLabelHidden size="sm" width="100%" value={titleDraft} hasAutoFocus isDisabled={titleMutation.isPending || sourceSettlement !== null} onChange={setTitleDraft} />
            <WorkbenchAction label="Save title" tone="primary" loading={titleMutation.isPending} disabled={documentMutationsDisabled || titleBaseSha256 !== workItem.sourceSha256 || titleError !== null || titleDraft.trim().length === 0 || titleMutation.isPending} onClick={() => titleMutation.mutate({ expectedSourceSha256: titleBaseSha256, title: titleDraft.trim() })} />
            <WorkbenchAction label="Cancel title edit" disabled={titleMutation.isPending} onClick={() => { setTitleDraft(workItem.title); setTitleError(null); setTitleEditing(false); if (sourceSettlement === null) titleMutation.reset(); }} />
          </div>
        ) : undefined
      }
      detail={
        titleError || titleMutation.error || (titleEditing && titleBaseSha256 !== workItem.sourceSha256) ? (
          <span role="alert">
            {titleError ?? (titleMutation.error !== null ? (titleMutation.error instanceof Error ? titleMutation.error.message : String(titleMutation.error)) : "The loaded title source changed. Discard the retained edit before editing again.")}
          </span>
        ) : undefined
      }
      utilities={
        <>
          {!titleEditing && workItem.stage !== "EXECUTION" && workItem.stage !== "AWAITING_ACCEPTANCE" && workItem.stage !== "COMPLETE" ? (
            <WorkbenchAction label="Edit title" tone="ghost" disabled={documentMutationsDisabled || inspectedHistorical} onClick={() => { setTitleDraft(workItem.title); setTitleBaseSha256(workItem.sourceSha256); setTitleError(null); titleMutation.reset(); setTitleEditing(true); }} />
          ) : null}
          <WorkbenchAction
            label="Context"
            testId="workitem-context-toggle"
            tone="ghost"
            icon={<WorkbenchIcon name="context" />}
            ariaExpanded={contextOpen}
            onClick={() => onContextOpenChange(!contextOpen)}
          />
          <WorkbenchAction
            label={workItem.archived ? "Restore" : "Archive"}
            tone="ghost"
            disabled={mutationsDisabled || inspectedHistorical || sourceSettlement !== null || workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE" || runs.some(runIsActive) || archiveMutation.isPending}
            onClick={() => setConfirmArchive({ expectedArchived: workItem.archived, archived: !workItem.archived })}
          />
        </>
      }
    />
  );

  const pendingMaterialLabel=(():string=>{
    if(pendingSelection===null)return "";
    const target=pendingSelection.material;
    const step=workflowPresentation(pendingSelection.step).label;
    if(target===null)return step;
    const detail=target.kind==="STAGE_DOCUMENT"||target.kind==="SUPPORTING_DOCUMENT"
      ? inspectionArtifacts.find(artifact=>artifact.id===target.artifactId)
      : undefined;
    const task=target.kind==="EXECUTION_TASK"||target.kind==="APPROVAL_PACKAGE"
      ? tasks.find(value=>value.id===target.taskId||value.planTaskId===target.taskId)
      : undefined;
    return step+" / "+(detail===undefined?task?.objective??workflowMaterialLabel(target):lifecycleArtifactLabel(detail.role));
  })();
  const workflowRail = (
    <WorkflowRail items={railItems} onSelect={inspectWorkflowStep} />
  );

  const acceptanceMaterial=selectedStep==="AWAITING_ACCEPTANCE"
    ? material.kind==="ACCEPTANCE_REVIEW"?material:
      returnSelection?.step==="AWAITING_ACCEPTANCE"&&returnSelection.material?.kind==="ACCEPTANCE_REVIEW"
        ?returnSelection.material:null
    :null;
  const acceptanceSelection=acceptanceMaterial===null?null:resolveAcceptanceSelection(
    acceptanceMaterial,qaApprovals,allReviewEvents,currentApproval??null,workItem.stage==="AWAITING_ACCEPTANCE");
  const selectedHistoryQuery=qaHistories[qaApprovals.findIndex(approval=>approval.id===acceptanceSelection?.approval?.id)];
  const unresolvedAcceptanceSelection=acceptanceMaterial!==null&&acceptanceSelection?.approval==null;
  const inspectionEventQueries = runEventQueries.filter((_, index) =>
    inspectionTasks.some(task => task.id === runs[index]?.executionTaskId));
  const inspectionEventsPending = inspectionEventQueries.some(query => query.isPending);
  const inspectionEventsError = inspectionEventQueries.find(query => query.isError)?.error ?? null;
  const selectedHistoryPending=approvalsQuery.isPending||selectedHistoryQuery?.isPending===true||
    inspectionEventsPending || (acceptanceApprovalId !== null && inspectionTasksObservation.isPending) ||
    (unresolvedAcceptanceSelection&&(workItem.stage==="AWAITING_ACCEPTANCE"?currentApprovalQuery.isPending:qaHistories.some(query=>query.isPending)));
  const selectedHistoryError=approvalsQuery.error??selectedHistoryQuery?.error??
    inspectionEventsError ?? (acceptanceApprovalId !== null ? inspectionTasksObservation.error : null) ??
    (unresolvedAcceptanceSelection?(workItem.stage==="AWAITING_ACCEPTANCE"?currentApprovalQuery.error:qaHistories.find(query=>query.isError)?.error):null)??null;
  const acceptanceInspection=(nextMaterial:WorkflowMaterial,focusId?:string):void=>{
    if(material.kind!=="ACCEPTANCE_REVIEW")return;
    setReturnFocusName(focusId??null);
    // Observational inspection keeps this exact Review owner mounted, with no
    // second visible interaction and no discard/rebinding of its local form.
    commitSelection({step:"AWAITING_ACCEPTANCE",material:nextMaterial},{step:selectedStep,material});
  };
  const primary = (
    <div className="order-workitem-workspace" data-testid="work-item-workspace">
    <div
      key={selectedStep}
      className="order-mode-canvas"
      role="region"
      aria-label={selectedWorkflow.label + " workspace"}
      data-testid="workflow-step-workspace"
    >
      {acceptanceMaterial!==null?<Suspense fallback={<WorkbenchState kind="loading" title="Loading Acceptance…" />}>
          <AcceptanceWorkspace key={acceptanceDiscardVersion} workItem={workItem} material={acceptanceMaterial}
            active={material.kind==="ACCEPTANCE_REVIEW"} onDirtyChange={setDirtyState} approvals={qaApprovals}
            histories={allReviewEvents} historyPending={selectedHistoryPending}
            historyError={selectedHistoryError} refreshFailures={acceptanceRefreshFailures}
            input={{...acceptanceInput,tasks:acceptanceApprovalId === currentApproval?.id ? coherenceTasks : inspectionTasks}} decision={acceptanceDecision} signedArtifacts={signedArtifacts}
            onSelectMaterial={(next,focusId)=>{
              requestSelection({step:"AWAITING_ACCEPTANCE",material:next});
              if(!dirty&&focusId!==undefined)focusReturnedControl(focusId);
            }}
            onOpenWorkItem={onOpenWorkItem}
            onReturnCurrent={()=>requestSelection({step:workItem.stage,material:null})}
            onOpenEvidence={(selection,focusId)=>acceptanceInspection({kind:"EVIDENCE",selection},focusId)}
            onOpenDocument={(artifactId,focusId)=>acceptanceInspection({kind:"SUPPORTING_DOCUMENT",artifactId},focusId)}
            onOpenAttempt={(taskId,runId,focusId)=>{
              setReturnFocusName(focusId??null);
              if (acceptanceSelection?.approval == null) return;
              requestSelection({step:"EXECUTION",material:{kind:"EXECUTION_TASK",approvalId:acceptanceSelection.approval.id,taskId,runId}},{step:selectedStep,material});
            }}
            onMutationError={reportMutationError} />
        </Suspense>:null}
      {material.kind === "EVIDENCE" && selectedStep !== "EXECUTION" ? (
        <Suspense fallback={<WorkbenchState kind="loading" title="Loading evidence…" />}>
          {historicalReturn === undefined ? null : <div className="order-inline-actions">{historicalReturn}</div>}
          <EvidenceViewer
            selection={material.selection}
            onBack={returnFromTransient}
          />
        </Suspense>
      ) : material.kind === "UNREACHED" ? (
        <WorkbenchSurface material={<WorkbenchState kind="empty" title={selectedWorkflow.label + " has not been reached"} />} />
      ) : material.kind === "PROPOSAL" && selectedStep === "R3" ? (
        <Suspense fallback={<WorkbenchState kind="loading" title="Loading proposal review…" />}>
          <ProposalReview
            workItem={workItem}
            selection={{ runId: material.runId, eventId: material.eventId }}
            currentRunId={currentStageRun?.id ?? null}
            currentInteraction={currentStageInteraction}
            mutationsDisabled={workflowMutationsDisabled}
            onBack={returnFromTransient}
            onDecisionSettled={followCurrentMaterial}
            onMutationError={reportMutationError}
          />
        </Suspense>
      ) : sharedPreSignoffStage ? (
        <Suspense fallback={<WorkbenchState kind="loading" title="Loading workflow step…" />}>
          <PreSignoffStageWorkspace
            workItem={workItem}
            reachedStages={reachedStages}
            onOpenSourceClarification={openSourceClarification}
            stage={sharedPreSignoffStage}
            runs={runs}
            runEvents={allRunEvents}
            artifacts={inspectionArtifacts}
            material={material}
            materialState={selectedStageMaterialState}
            materialStateForArtifact={materialStateForArtifact}
            documentAttention={currentInteractionAttention}
            historicalReturn={historicalReturn}
            stateNotice={inspectedHistorical ? undefined : currentReviewNotice}
            stateAction={inspectedHistorical ? undefined : currentOwnerAction ?? undefined}
            currentRunId={currentStageRun?.id ?? null}
            currentInteraction={currentStageInteraction}
            currentCancellationAdmitted={currentCancellationAdmitted}
            currentAttention={currentAttention}
            focusedRequiredInputEventId={focusedRequiredInputEventId}
            activityDraft={activityDraft} onActivityDraftChange={setActivityDraft}
            mutationsDisabled={workflowMutationsDisabled}
            onRequiredInputFocused={setFocusedRequiredInputEventId}
            authoringMutationsDisabled={documentMutationsDisabled}
            authoringBlockedReason={authoringBlockedReason}
            onSelectMaterial={(nextMaterial) =>
              requestSelection({
                step: sharedPreSignoffStage,
                material: nextMaterial,
              })}
            onDirtyChange={setDirtyState}
            onOpenArtifactEvidence={openArtifactEvidence}
            onOpenEvidence={openEvidence}
            onOpenProposalReview={openProposalReview}
            onOpenEventDetail={openEventDetail}
            timelineView={timelineView} onTimelineViewChange={setTimelineView}
            onOpenSupportingMaterial={openSupportingMaterial}
            onReturnFromTransient={returnFromTransient}
            onProposalDecisionSettled={followCurrentMaterial}
            onContextDocumentChange={onContextDocumentChange}
            onMutationRefresh={refreshWorkbenchMutation}
            onMutationError={reportMutationError}
          />
        </Suspense>
      ) : selectedStep === "R3" ? (
        <Suspense fallback={<WorkbenchState kind="loading" title="Loading readiness review…" />}>
          <ReadinessWorkspace
            workItem={workItem}
            reachedStages={reachedStages}
            onOpenSourceClarification={openSourceClarification}
            runs={runs}
            runEvents={allRunEvents}
            artifacts={inspectionArtifacts}
            currentLifecycleArtifacts={artifacts}
            material={material}
            materialState={selectedStageMaterialState}
            materialStateForArtifact={materialStateForArtifact}
            reviewNotice={currentReviewNotice}
            reviewAction={historicalReturn ?? currentMaterialAction}
            currentRunId={currentStageRun?.id ?? null}
            currentInteraction={currentStageInteraction}
            currentCancellationAdmitted={currentCancellationAdmitted}
            currentAttention={currentAttention}
            focusedRequiredInputEventId={focusedRequiredInputEventId}
            activityDraft={activityDraft} onActivityDraftChange={setActivityDraft}
            mutationsDisabled={workflowMutationsDisabled}
            onRequiredInputFocused={setFocusedRequiredInputEventId}
            onSelectMaterial={(nextMaterial) =>
              requestSelection({
                step: "R3",
                material: nextMaterial,
              })}
            onOpenArtifactEvidence={openArtifactEvidence}
            onOpenEvidence={openEvidence}
            onOpenProposalReview={openProposalReview}
            onOpenEventDetail={openEventDetail}
            timelineView={timelineView} onTimelineViewChange={setTimelineView}
            onReturnFromTransient={returnFromTransient}
            onContextDocumentChange={onContextDocumentChange}
            onMutationRefresh={refreshWorkbenchMutation}
            onMutationError={reportMutationError}
          />
        </Suspense>
      ) : selectedStep === "AWAITING_SIGNOFF" ? (
        <Suspense fallback={<WorkbenchState kind="loading" title="Loading approval package…" />}>
          <SignoffReview
            key={material.kind === "APPROVAL_PACKAGE" ? material.approvalId ?? material.packageHash ?? "unresolved" : "unresolved"}
            workItem={workItem}
            packageSuperseded={supersededProspective}
            reviewNotice={currentReviewNotice}
            reviewAction={historicalReturn ?? currentMaterialAction}
            packageValue={supersededProspective ? supersededPackage : selectedApproval === null && workItem.stage === "AWAITING_SIGNOFF" ? signoffPackageQuery.data ?? null : null}
            packageFetching={selectedApproval === null && signoffPackageQuery.data === undefined && signoffPackageQuery.isPending}
            packageError={selectedApproval === null ? signoffPackageQuery.error : null}
            packageStale={selectedApproval === null && packageStaleOwner !== null}
            selectedApproval={selectedApproval}
            approvals={approvalsQuery.data ?? []}
            selection={material.kind === "APPROVAL_PACKAGE" ? material : {kind:"APPROVAL_PACKAGE"}}
            onSelectionChange={(next) => requestSelection({step:"AWAITING_SIGNOFF",material:next})}
            materialStateForArtifact={(artifact) => supersededProspective || (selectedApproval !== null && selectedApproval.id !== currentApproval?.id)
              ? { tag: "HISTORICAL" } : materialStateForArtifact(artifact)}
            artifacts={supersededProspective ? supersededArtifacts : selectedApproval !== null ? selectedApprovalArtifactsQuery.data ?? [] : prospectiveArtifactsQuery.data ?? []}
            artifactsPending={approvalsQuery.data === undefined && approvalsQuery.isPending ||
              (currentApprovalRequired && currentApprovalQuery.data === undefined && currentApprovalQuery.isPending) ||
              (selectedApproval !== null
                ? selectedApprovalArtifactsQuery.data === undefined && selectedApprovalArtifactsQuery.isPending
                : packageHash !== null && prospectiveArtifactsQuery.data === undefined && prospectiveArtifactsQuery.isPending)}
            artifactsError={approvalsQuery.error ?? (currentApprovalRequired ? currentApprovalQuery.error : null) ?? (selectedApprovalUnresolved
              ? new TypeError("Selected Approval is unavailable")
              : selectedApproval !== null ? selectedApprovalArtifactsQuery.error : packageStaleOwner !== null ? null : prospectiveArtifactsQuery.error)}
            tasks={selectedApproval === null ? [] : inspectionTasks}
            tasksPending={selectedApproval !== null && inspectionTasksObservation.isPending}
            tasksError={selectedApproval === null ? null : inspectionTasksObservation.error}
            refreshFailures={signoffRefreshFailures}
            mutationsDisabled={workflowMutationsDisabled}
            onOpenArtifactEvidence={openArtifactEvidence}
            onContextDocumentChange={onContextDocumentChange}
            onMutationError={reportMutationError}
          />
        </Suspense>
      ) : selectedStep === "EXECUTION" ? (
        <Suspense fallback={<WorkbenchState kind="loading" title="Loading implementation…" />}>
          <ExecutionWorkspace
            workItem={workItem}
            material={material}
            tasks={inspectionTasks}
            runningActionObservations={runningActionObservations}
            approvals={qaApprovals}
            selectedApprovalId={executionApprovalId}
            currentApprovalId={currentApproval?.id ?? null}
            runs={runs}
            runEvents={allRunEvents}
            artifacts={allArtifacts}
            statePending={
              runsQuery.isPending ||
              approvalsQuery.isPending ||
              (executionApprovalId !== null && inspectionTasksObservation.isPending) ||
              (executionApprovalId === null && currentApprovalRequired && currentApprovalQuery.isPending) ||
              allArtifactsQuery.isPending || inspectionEventsPending ||
              (executionApprovalId === currentApproval?.id && executionObservationPending)
            }
            stateError={
              runsQuery.error ??
              approvalsQuery.error ??
              (currentApprovalRequired && (executionApprovalId === null || executionApprovalId === currentApproval?.id) ? currentApprovalQuery.error : null) ??
              (executionApprovalId === null ? null : inspectionTasksObservation.error) ??
              (executionApprovalId !== null && !qaApprovals.some(approval => approval.id === executionApprovalId) && approvalsQuery.isSuccess
                ? new TypeError("Selected Approval unavailable") : null) ??
              allArtifactsQuery.error ?? inspectionEventsError ??
              (executionApprovalId === currentApproval?.id ? currentExecutionEventsError ?? validationObservationError : null)
            }
            executionOwner={executionApprovalId === currentApproval?.id ? executionOwner : {tag:"NONE"}}
            validationBoundary={executionApprovalId === currentApproval?.id ? validationBoundary : null}
            mutationsDisabled={workflowMutationsDisabled}
            onSelectMaterial={(nextMaterial) =>
              requestSelection({
                step: "EXECUTION",
                material: nextMaterial,
              }, returnSelection?.step === "AWAITING_ACCEPTANCE" ? returnSelection : null)}
            onOpenEvidence={openEvidence}
            onOpenEventDetail={openEventDetail}
            timelineView={timelineView} onTimelineViewChange={setTimelineView}
            onReturnFromEvidence={returnFromTransient}
            onReturnToAcceptance={returnSelection?.step==="AWAITING_ACCEPTANCE"?returnFromTransient:undefined}
            reviewEvents={allReviewEvents}
            onOpenFinding={entry=>requestSelection({step:"AWAITING_ACCEPTANCE",material:{kind:"ACCEPTANCE_REVIEW",approvalId:entry.approvalId,findingId:entry.id}},{step:selectedStep,material})}
            onMutationError={reportMutationError}
          />
        </Suspense>
      ) : selectedStep === "AWAITING_ACCEPTANCE" && material.kind === "ACCEPTANCE_REVIEW" ? null
        : selectedStep === "AWAITING_ACCEPTANCE" && material.kind === "SUPPORTING_DOCUMENT" ? (
        <Suspense fallback={<WorkbenchState kind="loading" title="Loading signed document…"/>}>
          <WorkbenchAction label="Back to Acceptance" onClick={returnFromTransient}/>
          {inspectionArtifacts.find(artifact=>artifact.id===material.artifactId)===undefined
            ? <WorkbenchState kind="error" title="Exact signed document unavailable"/>
            : <LifecycleDocumentMaterial workItem={workItem} artifactId={material.artifactId}
                historicalArtifact={inspectionArtifacts.find(artifact=>artifact.id===material.artifactId)}
                materialState={{tag:"SIGNED_LOCKED"}} readOnly onDirtyChange={()=>{}}
                onOpenArtifactEvidence={openArtifactEvidence} onContextDocumentChange={onContextDocumentChange}/>}
        </Suspense>
      ) : selectedStep === "COMPLETE" && material.kind !== "EVIDENCE" ? (
        <Suspense fallback={<WorkbenchState kind="loading" title="Loading final outcome…" />}>
          <TerminalResult
            workItem={workItem}
            schemas={schemas}
            onOpenEvidence={openEvidence}
            onCreateRemediation={onCreateRemediation}
          />
        </Suspense>
      ) : material.kind === "SOURCE_DOCUMENT" || material.kind === "STAGE_DOCUMENT" ? (
        <div className="order-document-inspection">
          {historicalReturn === undefined ? currentInteractionAttention : (
            <div className="order-review-navigation">{historicalReturn}</div>
          )}
          <Suspense fallback={<WorkbenchState kind="loading" title="Loading document…" />}>
            {material.kind === "SOURCE_DOCUMENT" ? (
              <SourceDocumentMaterial
                workItem={workItem}
                readOnly={selectedStep !== "IDEA" && sourceClarificationDraft === null}
                proposedBodyMarkdown={sourceClarificationDraft}
                authoringLocked={selectedStep === "IDEA" || selectedStep === workItem.stage
                  ? activeProcessingOwnsAuthoring : activeRunOwnsAuthoring}
                mutationsDisabled={selectedStep === "IDEA" || selectedStep === workItem.stage
                  ? sourceMutationsDisabled : documentMutationsDisabled}
                authoringBlockedReason={authoringBlockedReason}
                onDirtyChange={(value) => {
                  setDirtyState(value);
                  if (!value) setSourceClarificationDraft(null);
                }}
                onContextDocumentChange={onContextDocumentChange}
                onMutationError={reportMutationError}
              />
            ) : (
              <LifecycleDocumentMaterial
                workItem={workItem}
                artifactId={material.artifactId}
                materialState={selectedDocumentMaterialState}
                historicalArtifact={selectedDocumentMaterialState?.tag === "HISTORICAL" || selectedDocumentMaterialState?.tag === "SIGNED_LOCKED" ? selectedDocumentArtifact ?? undefined : undefined}
                mutationsDisabled={documentMutationsDisabled}
                authoringBlockedReason={authoringBlockedReason}
                onDirtyChange={setDirtyState}
                onOpenArtifactEvidence={openArtifactEvidence}
                onContextDocumentChange={onContextDocumentChange}
                onMutationError={reportMutationError}
              />
            )}
          </Suspense>
        </div>
      ) : (
        <WorkbenchSurface
          attention={currentInteractionAttention}
          material={
            <>
              {historicalReturn === undefined ? null : (
                <div className="order-inline-actions">{historicalReturn}</div>
              )}
              <Suspense fallback={<WorkbenchState kind="loading" title="Loading workspace…" />}>
              {material.kind === "STEP_STATE" ? (
                <WorkbenchEmptyState
                  compact
                  title={
                    selectedStepState === "CURRENT" && canStart
                      ? selectedWorkflow.label + " is ready to start"
                      : "No current material for " + selectedWorkflow.label
                  }
                  description={
                    selectedStepState === "CURRENT" && canStart
                      ? "Use the current workflow action to begin this step."
                      : "This reached workflow step has no current canonical material to inspect."
                  }
                />
              ) : null}
              </Suspense>
            </>
          }
        />
      )}
    </div>
    </div>
  );

  return (
    <>
      <WorkbenchWorkItemShell
        identity={identity}
        workflowRail={workflowRail}
        primary={primary}
        context={{
          open: contextOpen,
          onOpenChange: onContextOpenChange,
          content: contextContent,
        }}
      />

      <WorkbenchConfirmation
        kind="safety"
        open={independentPredecessor !== null}
        title="Start an independent attempt?"
        description="The previous attempt remains in history. The new attempt uses current instruction and model selection rather than the previous attempt’s binding."
        confirmLabel="Start independent attempt"
        pending={start.isPending}
        onOpenChange={open => { if (!open) setIndependentPredecessor(null); }}
        onConfirm={() => { if (independentPredecessor !== null) start.mutate(independentPredecessor); }}
      />
      <WorkbenchConfirmation
        kind="safety"
        open={confirmArchive !== null}
        onOpenChange={(open) => { if (!open) setConfirmArchive(null); }}
        title={confirmArchive?.archived === false ? "Restore work item?" : "Archive work item?"}
        description={<>
          <strong>{workItem.title}</strong>
          <p>{confirmArchive?.archived === false
            ? "Restore this WorkItem to the active queue. Its lifecycle and history are unchanged."
            : "Archive this WorkItem from the active queue. Its source, lifecycle documents, Runs, evidence, approvals and history remain intact."}</p>
        </>}
        confirmLabel={confirmArchive?.archived === false ? "Restore work item" : "Archive work item"}
        pending={archiveMutation.isPending}
        onConfirm={() => {
          if (!mutationsDisabled && sourceSettlement === null && confirmArchive !== null) archiveMutation.mutate(confirmArchive);
        }}
      />

      {archiveMutation.error ? (
        <WorkbenchNotice
          tone="danger"
          title="Work item update failed"
          description={archiveMutation.error instanceof Error ? archiveMutation.error.message : String(archiveMutation.error)}
        />
      ) : null}

      {unavailableEventDetail !== null ? (
        <WorkbenchNotice
          tone="warning"
          title="Event unavailable"
          description={`The exact event ${unavailableEventDetail.eventId} in Run ${unavailableEventDetail.runId} is not present in the coherent observation. Reobserve that Run's history before inspecting it.`}
        />
      ) : null}

      {refreshDegraded ? (
        <WorkbenchNotice
          tone="warning"
          title="Background observation is unavailable"
          description="The last coherent workflow state remains visible. Commands that need current proof stay disabled until a successful observation."
        />
      ) : null}

      <WorkbenchConfirmation
        kind="destructive"
        open={pendingSelection !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingSelection(null);
            setPendingReturnSelection(null);
          }
        }}
        title={acceptanceMaterial!==null?"Discard unsaved review form?":"Discard unsaved Markdown?"}
        description={"Switching to "+pendingMaterialLabel+" would discard the current unsaved "+(acceptanceMaterial!==null?"review form.":"Markdown buffer.")}
        confirmLabel="Discard unsaved changes"
        pending={false}
        onConfirm={() => {
          const next = pendingSelection;
          const nextReturn = pendingReturnSelection;
          setPendingSelection(null);
          setPendingReturnSelection(null);
          setDirtyState(false);
          if(acceptanceMaterial!==null)setAcceptanceDiscardVersion(value=>value+1);
          if (next?.step === workItem.stage && next.material === null) {
            followCurrentMaterial();
          } else if (next) {
            commitSelection(next, nextReturn);
          }
        }}
      />
    </>
  );
};
