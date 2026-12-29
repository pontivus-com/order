import { TextInput } from "@astryxdesign/core/TextInput";
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, type ReactNode, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { deriveAcceptanceDecision, reconstructCandidateRounds } from "../../src/core/candidate-verification";
import { executionTaskRuns } from "../../src/core/canonical";
import type {
  ArtifactRef,
  CandidateMembers,
  Run,
  RunEvent,
  SetWorkItemArchived,
  Sha256,
  SignoffPackage,
  StartWorkItemRun,
  WorkItem,
  WorkItemSchemaCatalogEntry,
  WorkItemSourceDiagnostic,
} from "../../src/core/contracts.ts";
import {
  currentHumanStageRun,
  currentLifecycleOutput,
  currentSettledStageWriteFence,
  currentStageContinuationHold,
  admittedReadinessReturnTarget,
  deriveProposalDecision,
  ordinaryStageStartIsAdmitted,
  selectAdmittedAuthorityReconciliation,
  selectAdmittedResumeCommand,
  selectAdmittedSourceReconciliation,
  selectAdmittedStartCommand,
  stageDecisionInputForCurrent,
  stageEntryProjectionReady,
  stageRunCancellationIsAdmitted,
  stageRunInteraction,
  unfinishedAcceptedDecisionForWorkItem,
  unfinishedAcceptedStageCustody,
  unresolvedStageSaveRequest,
  unsettledHumanStagePublications,
} from "../../src/core/stage-admission";
import {
  artifactHasCurrentStageConformance,
  deriveCurrentAttention,
  deriveExecutionOwner,
  deriveMaterialPresentationState,
  deriveObservationCoherence,
  deriveReachedStages,
  deriveRecoveryDisposition,
  deriveValidationBoundary,
  deriveWorkflowRail,
  materialCurrentnessForStage,
  normalizeMaterialCurrentness,
  reachStateForStage,
} from "../../src/core/workflow-observation";
import * as api from "./http.ts";
import {
  DocumentationGitAction,
  DocumentationGitReview,
  repositoryPathForGit,
  useDocumentationGitProjection,
} from "./documentation-git.tsx";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchAttention } from "./primitives/WorkbenchAttention.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchIcon } from "./primitives/WorkbenchIcon.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchEmptyState, WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchSurface } from "./primitives/WorkbenchSurface.tsx";
import { WORK_ITEM_TOOLBAR_SLOT_ID } from "./primitives/WorkbenchToolbar.tsx";
import { WorkbenchWorkItemShell } from "./primitives/WorkbenchWorkItemShell.tsx";
import { mergeRunEvents, runEventHistoryIsContiguous, workbenchQueryKeys } from "./query-keys.ts";
import { type ActivityTimelineViewState, runEventPresentation } from "./run-event-presentation.ts";
import {
  createArchiveMutationConfig,
  createReconcileAuthorityMutationConfig,
  createResumeMutationConfig,
  createStartMutationConfig,
  createTitleMutationConfig,
  createWorkItemMutationReporter,
  createWorkItemRefreshCommand,
  workItemReadinessRecovery,
} from "./useWorkItemCommands.ts";
import {
  useAuthorityCurrentnessObservation,
  useQaProofObservation,
  useWorkItemCoreObservation,
  useWorkItemInspectionObservation,
} from "./useWorkItemObservation.ts";
import { WorkflowRail, type WorkflowRailCommand } from "./WorkflowRail.tsx";
import { WorkItemIdentityRow } from "./WorkItemIdentityRow.tsx";
import {
  type ActivityDraft,
  bindProspectiveApprovalSelection,
  connectivityNoticeRequired,
  type EvidenceSelection,
  lifecycleArtifactLabel,
  type ProposalSelection,
  prospectiveApprovalIsSuperseded,
  type ReadinessRecoveryDestination,
  type RunEventDetailSelection,
  resolveAcceptanceSelection,
  resolveWorkflowMaterial,
  retainedRefreshFailureCount,
  runIsActive,
  sourceDiagnosticsForWorkItem,
  type WorkflowMaterial,
  workflowMaterialIdentity,
  workflowMaterialLabel,
  workflowPresentation,
  workflowStepState,
} from "./workbench-presentation.ts";

const SourceDocumentMaterial = lazy(() =>
  import("./DocumentWorkspace.tsx").then((module) => ({ default: module.SourceDocumentMaterial })),
);
const LifecycleDocumentMaterial = lazy(() =>
  import("./DocumentWorkspace.tsx").then((module) => ({ default: module.LifecycleDocumentMaterial })),
);
const PreSignoffStageWorkspace = lazy(() =>
  import("./PreSignoffStageWorkspace.tsx").then((module) => ({ default: module.PreSignoffStageWorkspace })),
);
const ReadinessWorkspace = lazy(() =>
  import("./ReadinessWorkspace.tsx").then((module) => ({ default: module.ReadinessWorkspace })),
);
const ProposalReview = lazy(() =>
  import("./ProposalReview.tsx").then((module) => ({ default: module.ProposalReview })),
);
const SignoffReview = lazy(() => import("./SignoffReview.tsx").then((module) => ({ default: module.SignoffReview })));
const StageDecisionRegion = lazy(() =>
  import("./ActivityWorkspace.tsx").then((module) => ({ default: module.StageDecisionRegion })),
);
const ExecutionWorkspace = lazy(() =>
  import("./ExecutionWorkspace.tsx").then((module) => ({ default: module.ExecutionWorkspace })),
);
const EvidenceViewer = lazy(() =>
  import("./EvidenceViewer.tsx").then((module) => ({ default: module.EvidenceViewer })),
);
const AcceptanceWorkspace = lazy(() =>
  import("./AcceptanceWorkspace.tsx").then((module) => ({ default: module.AcceptanceWorkspace })),
);
const TerminalResult = lazy(() =>
  import("./TerminalResult.tsx").then((module) => ({ default: module.TerminalResult })),
);

const preSignoff = new Set<WorkItem["stage"]>(["IDEA", "R1", "R2", "DESIGN", "PLAN", "R3"]);

type WorkspaceSelection = Readonly<{
  step: WorkItem["stage"];
  material: WorkflowMaterial | null;
}>;

const startLabelForStage = (stage: WorkItem["stage"]): string =>
  stage === "IDEA"
    ? "Start Research"
    : stage === "PLAN"
      ? "Start Implementation planning"
      : `Start ${workflowPresentation(stage).label}`;

export const WorkItemWorkspace = ({
  workItem,
  schemas,
  selectedWorkItemUpdatedAt,
  contextOpen,
  onContextOpenChange,
  contextContent,
  onBack,
  onReadinessRecovery,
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
  onReadinessRecovery: (destination: ReadinessRecoveryDestination) => void;
  onContextSelectionChange: (step: WorkItem["stage"], material: WorkflowMaterial) => void;
  onContextDocumentChange: (path: string | null, sha256: Sha256 | null, artifactId?: ArtifactRef["id"] | null) => void;
  onCreateRemediation: (workItem: WorkItem) => void;
  onOpenWorkItem: (id: WorkItem["id"]) => void;
  onDirtyChange: (dirty: boolean) => void;
}>) => {
  const queryClient = useQueryClient();
  const [selectedStep, setSelectedStep] = useState<WorkItem["stage"]>(workItem.stage);
  const [explicitMaterial, setExplicitMaterial] = useState<WorkflowMaterial | null>(null);
  const [dirty, setDirty] = useState(false);
  const [acceptanceDiscardVersion, setAcceptanceDiscardVersion] = useState(0);
  const [pendingSelection, setPendingSelection] = useState<WorkspaceSelection | null>(null);
  const [pendingReturnSelection, setPendingReturnSelection] = useState<WorkspaceSelection | null>(null);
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
  const submittedSignoff = useRef<import("./SignoffReview.tsx").SubmittedSignoff | null>(null);
  const [unsettledSignoffSubmission, setUnsettledSignoffSubmission] = useState(false);
  const [sourceSettlement, setSourceSettlement] = useState<WorkItemSourceDiagnostic | null>(null);
  const [mutationRefreshPending, setMutationRefreshPending] = useState(false);
  const [terminalDrainPending, setTerminalDrainPending] = useState(false);
  const [activityDraft, setActivityDraft] = useState<ActivityDraft | null>(null);
  const [unavailableEventDetail, setUnavailableEventDetail] = useState<RunEventDetailSelection | null>(null);
  const [focusedRequiredInputEventId, setFocusedRequiredInputEventId] = useState<RunEvent["id"] | null>(null);
  // The toolbar owns the single identity mount. Resolve its portal target after
  // commit so a missing target never falls back to a second inline identity row.
  const [toolbarSlotTarget, setToolbarSlotTarget] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setToolbarSlotTarget(document.getElementById(WORK_ITEM_TOOLBAR_SLOT_ID));
    return () => setToolbarSlotTarget(null);
  }, [workItem.id]);
  const priorActiveRunIds = useRef<readonly Run["id"][]>([]);
  const mutationConflictObservation = useRef<string | null>(null);
  const mutationConflictWorkItemUpdatedAt = useRef<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const priorWorkItemStage = useRef<WorkItem["stage"]>(workItem.stage);
  const documentationGit = useDocumentationGitProjection(workItem, dirty, repositoryPathForGit(workItem, null));

  const {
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
  } = useWorkItemCoreObservation(workItem, selectedStep);
  const decisionsQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemDecisions(workItem.id),
    queryFn: () => api.listWorkItemDecisions(workItem.id),
    retry: false,
    refetchInterval: 1000,
  });
  const decisions = decisionsQuery.data ?? [];
  const decisionsReady =
    decisionsQuery.isSuccess && decisionsQuery.data !== undefined && decisionsQuery.isFetchedAfterMount;
  useEffect(() => {
    if (!signoffPackageQuery.isSuccess || signoffPackageQuery.data === undefined) return;
    const observed = signoffPackageQuery.data;
    // Retain the canonical response by exact identity for read-only inspection
    // after the current package changes. This cache never authorizes sign-off.
    queryClient.setQueryData(workbenchQueryKeys.observedSignoffPackage(workItem.id, observed.packageHash), observed);
  }, [queryClient, workItem.id, signoffPackageQuery.data, signoffPackageQuery.isSuccess]);
  const {
    prospectiveArtifactsQuery,
    approvalsQuery,
    qaApprovals,
    qaHistories,
    allReviewEvents,
    selectedApproval,
    selectedApprovalUnresolved,
    selectedApprovalArtifactsQuery,
    runs,
    executionApprovalId,
    acceptanceApprovalId,
    inspectionTasksObservation,
    inspectionTasks,
  } = useWorkItemInspectionObservation({
    workItem,
    selectedStep,
    explicitMaterial,
    returnSelection,
    currentApproval,
    currentApprovalRequired,
    currentApprovalQuery,
    tasksQuery,
    packageHash,
    runsQuery,
  });
  useEffect(() => {
    if (!runs.some(runIsActive)) return;
    const interval = window.setInterval(() => {
      void queryClient.refetchQueries({
        queryKey: workbenchQueryKeys.workItem(workItem.id),
        exact: true,
        type: "active",
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [queryClient, runs, workItem.id]);

  useEffect(() => {
    const activeIds = runs.filter(runIsActive).map((run) => run.id);
    const terminalized = priorActiveRunIds.current.filter((runId) => !activeIds.includes(runId));
    priorActiveRunIds.current = activeIds;
    if (terminalized.length === 0) return;

    setTerminalDrainPending(true);
    void (async () => {
      for (const runId of terminalized) {
        const key = workbenchQueryKeys.runEvents(runId);
        const cached = queryClient.getQueryData<readonly RunEvent[]>(key) ?? [];
        const afterSequence = runEventHistoryIsContiguous(cached, runId) ? (cached.at(-1)?.sequence ?? 0) : 0;
        const finalEvents = await api.listRunEvents(runId, afterSequence);
        if (finalEvents.length > 0)
          queryClient.setQueryData<readonly RunEvent[]>(key, (current) => mergeRunEvents(current, finalEvents));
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
  const signedArtifacts = currentApproval != null && signedArtifactsQuery.isSuccess ? signedArtifactsQuery.data : [];
  const signedArtifactIds = new Set(signedArtifacts.map((artifact) => artifact.id));
  const inspectionArtifacts = historicalArtifactsRequired
    ? [
        ...new Map(
          [
            ...(preSignoff.has(workItem.stage) ? artifacts : signedArtifacts),
            ...(preSignoff.has(workItem.stage) ? signedArtifacts : artifacts),
            ...allArtifacts,
          ].map((artifact) => [artifact.id, artifact] as const),
        ).values(),
      ]
    : artifacts;
  const coherenceTasks =
    currentApproval == null || !tasksQuery.isSuccess
      ? []
      : tasksQuery.data.filter((task) => task.approvalId === currentApproval.id);
  const tasks = [...new Map([...coherenceTasks, ...inspectionTasks].map((task) => [task.id, task] as const)).values()];
  const currentExecutionTasks = workItem.stage === "EXECUTION" ? coherenceTasks : [];
  // A human Advance can terminalize its Run before the exact proposal
  // publication finishes. Keep that Run's history fresh until its receipt
  // is visibly settled; a one-off mutation invalidation can race the effect.
  const observedRunEvents = runs.flatMap(
    (run) => queryClient.getQueryData<readonly RunEvent[]>(workbenchQueryKeys.runEvents(run.id)) ?? [],
  );
  // The R3 Advance that reaches signoff is still a human publication. Its Run
  // may terminalize before the proposal adoption receipt is observed, so keep
  // that history polling until the receipt settles; a cached pre-receipt view
  // otherwise withholds the current signoff Return as an unsettled publication.
  const pendingHumanPublication =
    (preSignoff.has(workItem.stage) || workItem.stage === "AWAITING_SIGNOFF") &&
    decisionsReady &&
    unsettledHumanStagePublications(decisions, observedRunEvents).length > 0;
  // The human receipt is returned before deferred proposal publication. Once
  // its exact adoption is observed, re-read the lifecycle material that an
  // earlier post-mutation fetch may have captured before the adopted bytes.
  const lastHumanReceipt = decisions.at(-1);
  const pendingR3Publication =
    workItem.stage === "AWAITING_SIGNOFF" &&
    pendingHumanPublication &&
    lastHumanReceipt?.event.tag === "STAGE_DECISION_RECORDED" &&
    lastHumanReceipt.event.owningStage === "R3" &&
    lastHumanReceipt.event.decision.tag === "ACCEPT" &&
    lastHumanReceipt.event.decision.target.tag === "PROPOSAL";
  const settledR3PublicationId =
    workItem.stage === "AWAITING_SIGNOFF" &&
    decisionsReady &&
    !pendingHumanPublication &&
    lastHumanReceipt?.event.tag === "STAGE_DECISION_RECORDED" &&
    lastHumanReceipt.event.owningStage === "R3" &&
    lastHumanReceipt.event.decision.tag === "ACCEPT" &&
    lastHumanReceipt.event.decision.target.tag === "PROPOSAL"
      ? lastHumanReceipt.id
      : null;
  useEffect(() => {
    if (settledR3PublicationId === null) return;
    void Promise.all([
      queryClient.refetchQueries({
        queryKey: workbenchQueryKeys.lifecycleArtifacts(workItem.id),
        exact: true,
        type: "active",
      }),
      queryClient.refetchQueries({
        queryKey: workbenchQueryKeys.workItemDocumentationGitStatus(workItem.id),
        exact: true,
        type: "active",
      }),
    ]);
  }, [queryClient, settledR3PublicationId, workItem.id]);
  const runEventQueries = useQueries({
    queries: runs.map((run) => ({
      queryKey: workbenchQueryKeys.runEvents(run.id),
      queryFn: () => api.listRunEvents(run.id, 0),
      refetchInterval: runIsActive(run) || (run.role === "STAGE" && pendingHumanPublication) ? 1000 : false,
    })),
  });
  const runEventProofReady = runs.every((run, index) => {
    const query = runEventQueries[index];
    return (
      query !== undefined &&
      query.isSuccess &&
      query.isFetchedAfterMount &&
      runEventHistoryIsContiguous(query.data, run.id)
    );
  });
  const allRunEvents = runEventQueries.flatMap((query) => query.data ?? []);
  const currentRunningTasks = currentExecutionTasks.filter((task) => task.state === "RUNNING");
  const runningActionQueries = useQueries({
    queries: currentRunningTasks.map((task) => {
      const run = executionTaskRuns(task.id, runs).at(-1) ?? null;
      const history = runEventQueries[runs.findIndex((candidate) => candidate.id === run?.id)];
      const action = run !== null && runIsActive(run) ? ("CANCEL" as const) : ("CONTINUE" as const);
      const sequence = history?.data?.at(-1)?.sequence ?? 0;
      return {
        queryKey: workbenchQueryKeys.taskAction(workItem.id, task, action, run?.id ?? null, sequence),
        queryFn: () => {
          if (run === null) throw new TypeError("current task has no controlling Run");
          return api.observeExecutionTaskActionEligibility(workItem.id, task, action, run.id, sequence);
        },
        enabled:
          run !== null &&
          history?.isSuccess === true &&
          runEventHistoryIsContiguous(history.data, run.id) &&
          tasksQuery.isSuccess,
        retry: false,
        // The run-event sequence polled at 1s changes this key. Retain the last
        // successful observation for presentation while the exact sequence is
        // refetched; dispatch still rechecks admission in the mutationFn/daemon.
        placeholderData: keepPreviousData,
      };
    }),
  });
  // Dispatch consumes only the live exact-sequence observation. Retain task/Run
  // identities separately for presentation across failed background reads.
  const runningActionObservations = new Map(
    currentRunningTasks.map((task, index) => [task.id, runningActionQueries[index]!] as const),
  );
  const confirmedOwners = useRef(new Map<string, Run["id"]>());
  const confirmedRunningTaskIds = new Set(
    tasks.flatMap((task) => {
      if (task.state !== "RUNNING" || task.approvalId !== currentApprovalQuery.data?.id) return [];
      const run = executionTaskRuns(task.id, runs).at(-1);
      const query = runningActionObservations.get(task.id);
      if (run === undefined) return [];
      if (query?.isSuccess && !query.isPlaceholderData && query.data.id === task.id)
        confirmedOwners.current.set(task.id, run.id);
      return confirmedOwners.current.get(task.id) === run.id ? [task.id] : [];
    }),
  );
  const workflow = workflowPresentation(workItem.stage);
  const selectedWorkflow = workflowPresentation(selectedStep);
  const sharedPreSignoffStage =
    selectedStep === "R1" || selectedStep === "R2" || selectedStep === "DESIGN" || selectedStep === "PLAN"
      ? selectedStep
      : null;
  let currentStageRun = decisionsReady ? currentHumanStageRun(workItem, runs, allRunEvents, decisions) : null;
  let currentStageEvents =
    currentStageRun === null ? [] : allRunEvents.filter((event) => event.runId === currentStageRun?.id);
  const currentStageEventsPending =
    currentStageRun !== null &&
    runs.some((run, index) => run.id === currentStageRun?.id && runEventQueries[index]?.data === undefined);
  // A current linked Run cannot be assessed against an incomplete predecessor
  // event history: accepted custody may belong to that earlier Run.
  // A failed unrelated history refresh does not revoke previously read,
  // contiguous evidence. The current Run still requires a successful read.
  const returnHistoryReady = runs.every((candidate, index) => {
    const query = runEventQueries[index];
    return (
      query !== undefined &&
      query.data !== undefined &&
      query.isFetchedAfterMount &&
      runEventHistoryIsContiguous(query.data, candidate.id) &&
      (query.isSuccess || (query.isError && candidate.id !== currentStageRun?.id))
    );
  });
  const currentStageHistoryPending = currentStageRun !== null && !returnHistoryReady;
  const executionEventsPending =
    workItem.stage === "EXECUTION" &&
    runs.some(
      (run, index) =>
        currentExecutionTasks.some((task) => task.id === run.executionTaskId) &&
        runEventQueries[index]?.data === undefined,
    );
  let semanticCoherence: ReturnType<typeof deriveObservationCoherence> | null = null;
  let stageObservationError: Error | null = null;
  let proposalDecision: ReturnType<typeof deriveProposalDecision> = { tag: "NONE" };
  let currentStageInteraction: ReturnType<typeof stageRunInteraction> | null = null;
  let currentCancellationAdmitted = false;
  let settledWriteFence: ReturnType<typeof currentSettledStageWriteFence> = null;
  let pendingSave: ReturnType<typeof unresolvedStageSaveRequest> = null;
  let continuationHold: ReturnType<typeof currentStageContinuationHold> = null;
  let resumedContinuation: ReturnType<typeof currentStageContinuationHold> = null;
  let resumeCommand: ReturnType<typeof selectAdmittedResumeCommand> = null;
  try {
    semanticCoherence = deriveObservationCoherence(workItem, runs, allRunEvents, coherenceTasks);
    // An unresolved submitted Save is derived from retained exact Run history
    // and stays a blocker across a failed same-key poll. Computing it outside
    // the all-success guard keeps the retained request mounted when a polled
    // history briefly fails; no poll failure can release it.
    pendingSave = unresolvedStageSaveRequest(allRunEvents);
    if (returnHistoryReady) {
      // A broken accepted lineage is an explicit observation blocker, not a
      // generic CANCELLED attempt eligible for ungoverned recovery.
      if (
        decisions.length === 0 &&
        (workItem.stage === "R1" ||
          workItem.stage === "R2" ||
          workItem.stage === "DESIGN" ||
          workItem.stage === "PLAN" ||
          workItem.stage === "R3")
      ) {
        const custody = unfinishedAcceptedStageCustody({
          workItemId: workItem.id,
          stage: workItem.stage,
          runs,
          events: allRunEvents,
        });
        if (custody !== null) {
          currentStageRun = custody[1];
          currentStageEvents = allRunEvents.filter((event) => event.runId === custody[1].id);
        }
      }
      continuationHold = currentStageContinuationHold(workItem, runs, allRunEvents);
      resumedContinuation = currentStageContinuationHold(workItem, runs, allRunEvents, true);
      if (semanticCoherence === "COHERENT")
        resumeCommand = selectAdmittedResumeCommand({ workItem, runs, events: allRunEvents });
      settledWriteFence =
        continuationHold === null && resumedContinuation === null && pendingSave === null
          ? currentSettledStageWriteFence(workItem, runs, allRunEvents)
          : null;
    }
    if (
      currentStageRun !== null &&
      !currentStageEventsPending &&
      !currentStageHistoryPending &&
      !mutationRefreshPending &&
      semanticCoherence === "COHERENT"
    ) {
      const interaction = stageRunInteraction(currentStageRun, currentStageEvents);
      const admittedStage =
        workItem.stage === "R1" ||
        workItem.stage === "R2" ||
        workItem.stage === "DESIGN" ||
        workItem.stage === "PLAN" ||
        workItem.stage === "R3"
          ? workItem.stage
          : null;
      const draftInput =
        admittedStage === null
          ? null
          : {
              workItemId: workItem.id,
              stage: admittedStage,
              runs,
              events: [...allRunEvents].sort(
                (left, right) => left.sequence - right.sequence || left.id.localeCompare(right.id),
              ),
            };
      const proposal = draftInput === null ? { tag: "NONE" as const } : deriveProposalDecision(draftInput);
      const cancellationAdmitted = stageRunCancellationIsAdmitted(
        currentStageRun,
        currentStageEvents,
        draftInput ?? undefined,
      );
      proposalDecision = proposal;
      currentStageInteraction = interaction;
      currentCancellationAdmitted = cancellationAdmitted;
    }
  } catch (error) {
    stageObservationError = error instanceof Error ? error : new Error(String(error));
  }
  const currentStageObservationPending =
    currentStageEventsPending ||
    currentStageHistoryPending ||
    mutationRefreshPending ||
    (currentStageRun !== null && semanticCoherence !== "COHERENT") ||
    stageObservationError !== null;
  const selectedTaskId = explicitMaterial?.kind === "EXECUTION_TASK" ? explicitMaterial.taskId : null;
  const selectedRunId =
    explicitMaterial?.kind === "STAGE_RUN"
      ? explicitMaterial.runId
      : explicitMaterial?.kind === "EXECUTION_TASK"
        ? explicitMaterial.runId
        : explicitMaterial?.kind === "PROPOSAL"
          ? explicitMaterial.runId
          : null;

  const signedEntryCauses = allRunEvents.flatMap((event) =>
    event.event.tag === "STAGE_ENTRY_RECORDED" && event.event.cause.tag === "SIGNED_RETURN" ? [event.event.cause] : [],
  );
  const reviewedApprovalIds = new Set(
    signedEntryCauses.filter((cause) => cause.candidateReviewEventId !== null).map((cause) => cause.approvalId),
  );
  const reachedHistoryReady =
    runsQuery.isSuccess &&
    runsQuery.data !== undefined &&
    runsQuery.isFetchedAfterMount &&
    returnHistoryReady &&
    (signedEntryCauses.length === 0 || approvalsQuery.isSuccess) &&
    qaApprovals.every(
      (approval, index) => !reviewedApprovalIds.has(approval.id) || qaHistories[index]?.isSuccess === true,
    ) &&
    stageEntryProjectionReady(runs, allRunEvents, qaApprovals, allReviewEvents);
  const retainedReachedStages = useRef<ReadonlySet<WorkItem["stage"]>>(
    new Set<WorkItem["stage"]>(["IDEA", workItem.stage]),
  );
  const observedReachedStages = reachedHistoryReady
    ? deriveReachedStages(
        workItem,
        runs,
        allRunEvents,
        artifacts,
        qaApprovals,
        allReviewEvents,
        decisions,
        signedArtifacts,
      )
    : retainedReachedStages.current;
  const reachedStages = observedReachedStages;
  // A newly mounted Run/Approval query is pending for one poll. Keep the last
  // coherent reached-stage set mounted so historical steps do not collapse to
  // "has not been reached" while the new history settles.
  useEffect(() => {
    if (reachedHistoryReady) retainedReachedStages.current = observedReachedStages;
  }, [observedReachedStages, reachedHistoryReady]);
  const currentStageMaterialRole = workItem.stage === "AWAITING_SIGNOFF" ? "R3" : workItem.stage;
  const currentStageArtifactRefId =
    currentLifecycleOutput(workItem.id, currentStageMaterialRole, artifacts)?.id ?? null;
  const currentStageDecisionInput =
    !reachedHistoryReady || !decisionsReady
      ? null
      : stageDecisionInputForCurrent(
          workItem,
          currentStageRun,
          runs,
          allRunEvents,
          artifacts,
          currentStageArtifactRefId,
          reachedStages,
          decisions,
        );

  const selectedStepState = workflowStepState(workItem, reachedStages, selectedStep);

  const selectedStageArtifact =
    selectedStep === "R1" ||
    selectedStep === "R2" ||
    selectedStep === "DESIGN" ||
    selectedStep === "PLAN" ||
    selectedStep === "R3"
      ? currentLifecycleOutput(workItem.id, selectedStep, artifacts)
      : null;

  const sourceDiagnostics = sourceDiagnosticsForWorkItem(workItem, diagnosticsQuery.data ?? []);
  const sourceAuthorityChanged = sourceQuery.data !== undefined && sourceQuery.data.sha256 !== workItem.sourceSha256;
  const sourceAuthorityRequiresReconciliation =
    sourceDiagnostics.length > 0 || sourceAuthorityChanged || sourceSettlement !== null || pendingSave !== null;
  const stageAuthorityRequired = preSignoff.has(workItem.stage) && workItem.stage !== "IDEA";
  const authorityRequired = stageAuthorityRequired || workItem.stage === "EXECUTION";
  const authorityIdentity =
    workItem.stage === "EXECUTION" ? (currentApproval?.id ?? null) : (currentStageRun?.id ?? null);
  const authorityCurrentnessQuery = useAuthorityCurrentnessObservation({
    workItem,
    authorityRequired,
    runsQuery,
    currentStageObservationPending,
    authorityIdentity,
    stageSequence: currentStageEvents.at(-1)?.sequence ?? 0,
    currentStageStatus: currentStageRun?.status ?? workItem.status,
    currentApproval,
  });
  const observingPackage = workItem.stage === "AWAITING_SIGNOFF";
  const observationError = observingPackage
    ? (signoffPackageQuery.error ?? prospectiveArtifactsQuery.error)
    : authorityCurrentnessQuery.error;
  const authorityError = api.isOrderHttpRequestFailure(observationError) ? observationError.orderError : null;
  const stageContinuationRequired = stageAuthorityRequired && authorityError?.code === "STAGE_CONTINUATION_REQUIRED";
  const r2PrerequisiteFailure =
    stageAuthorityRequired && authorityError?.code === "STAGE_AUTHORITY_PRECONDITION" ? authorityError : null;
  const staleFailure = authorityError?.code === "STALE_AUTHORITY" ? authorityError : null;
  // Extend that single owner with one presentational latch. A fresh failed
  // same-key poll can clear the live error before the authority is current;
  // retaining the exact observed owner prevents a transient "Ready" verdict.
  // The daemon remains the sole authority owner: this latch never authorizes a
  // command, and it resets only on authoritative recovery or a genuine
  // package/authority identity replacement.
  const staleAuthorityIdentity =
    workItem.stage === "AWAITING_SIGNOFF"
      ? `package:${workItem.id}:${signoffPackageQuery.data?.packageHash ?? "current"}`
      : `authority:${workItem.id}:${authorityIdentity ?? "none"}`;
  const [latchedStaleAuthority, setLatchedStaleAuthority] = useState<{
    identity: string;
    failure: NonNullable<typeof staleFailure>;
  } | null>(null);
  const authorityConfirmed = authorityCurrentnessQuery.isSuccess && !authorityCurrentnessQuery.isPlaceholderData;
  const packageConfirmed =
    decisionsReady &&
    packageHash !== null &&
    signoffPackageQuery.isSuccess &&
    prospectiveArtifactsQuery.isSuccess &&
    !prospectiveArtifactsQuery.isPlaceholderData;
  const authoritativeRecovery = workItem.stage === "AWAITING_SIGNOFF" ? packageConfirmed : authorityConfirmed;
  const effectiveStaleFailure =
    staleFailure ?? (latchedStaleAuthority?.identity === staleAuthorityIdentity ? latchedStaleAuthority.failure : null);
  const effectiveStaleOwner = effectiveStaleFailure?.staleAuthorityOwner ?? null;
  // A retry without data resets the query to pending and clears its error.
  // Only the first observation can be a cold load. The settled stale owner
  // remains visible until the package and its closure prove recovery.
  const initialPackageLoad =
    workItem.stage === "AWAITING_SIGNOFF" &&
    effectiveStaleOwner === null &&
    signoffPackageQuery.isPending &&
    signoffPackageQuery.errorUpdatedAt === 0;
  const initialClosureLoad =
    packageHash !== null &&
    effectiveStaleOwner === null &&
    prospectiveArtifactsQuery.isPending &&
    prospectiveArtifactsQuery.errorUpdatedAt === 0;
  useEffect(() => {
    const identity = staleAuthorityIdentity;
    if (staleFailure !== null) {
      if (latchedStaleAuthority?.identity !== identity || latchedStaleAuthority.failure !== staleFailure)
        setLatchedStaleAuthority({ identity, failure: staleFailure });
    } else if (
      latchedStaleAuthority !== null &&
      (latchedStaleAuthority.identity !== identity || authoritativeRecovery)
    ) {
      setLatchedStaleAuthority(null);
    }
  }, [authoritativeRecovery, staleFailure, latchedStaleAuthority, staleAuthorityIdentity]);
  // A linked session replacement is normal productive handoff, not a current
  // failure. The daemon admits the successor internally; observations only
  // continue to report processing while that converges.
  const authorityReady = !authorityRequired || authorityConfirmed || stageContinuationRequired;
  const authorityRecoveryReady = authorityReady || effectiveStaleOwner !== null;
  const authorityObservationFailed =
    authorityRequired &&
    authorityCurrentnessQuery.data === undefined &&
    authorityCurrentnessQuery.isError &&
    r2PrerequisiteFailure === null &&
    !stageContinuationRequired &&
    effectiveStaleOwner === null;
  const changedAuthorityOwners = sourceAuthorityRequiresReconciliation
    ? (["R1"] as const)
    : effectiveStaleOwner === null
      ? []
      : [effectiveStaleOwner];
  const currentness = normalizeMaterialCurrentness(changedAuthorityOwners.length === 0, changedAuthorityOwners);
  const executionOwner = deriveExecutionOwner(currentExecutionTasks, runs);
  const currentExecutionObservationRequired = workItem.stage === "EXECUTION";
  const currentReviewHistory = allReviewEvents.filter((entry) => entry.approvalId === currentApproval?.id);
  const executionHistoryQuery = qaHistories[qaApprovals.findIndex((approval) => approval.id === currentApproval?.id)];
  const executionObservationPending =
    currentExecutionObservationRequired &&
    (runsQuery.data === undefined ||
      tasksQuery.data === undefined ||
      currentApprovalQuery.data === undefined ||
      (currentApproval != null && executionHistoryQuery?.isPending === true) ||
      executionEventsPending);
  let validationBoundary: ReturnType<typeof deriveValidationBoundary> | null = null;
  let validationObservationError: Error | null = null;
  if (!executionObservationPending) {
    try {
      validationBoundary = deriveValidationBoundary(
        executionOwner,
        currentExecutionTasks,
        runs,
        allRunEvents,
        currentApproval ?? null,
        currentReviewHistory,
      );
    } catch (error) {
      validationObservationError = error instanceof Error ? error : new Error(String(error));
    }
  }
  const recovery = deriveRecoveryDisposition(workItem, runs, currentness, allRunEvents);
  const currentExecutionEventsError =
    workItem.stage !== "EXECUTION"
      ? null
      : (executionHistoryQuery?.error ??
        runs.reduce<unknown>(
          (error, run, index) =>
            error ??
            (currentExecutionTasks.some((task) => task.id === run.executionTaskId)
              ? (runEventQueries[index]?.error ?? null)
              : null),
          null,
        ));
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
    initialPackageLoad;
  const currentReviewSequence = currentReviewHistory.at(-1)?.sequence ?? null;
  const qaProofQuery = useQaProofObservation({ workItem, currentApproval, currentReviewSequence });
  const acceptanceDiagnostic = api.isOrderHttpRequestFailure(qaProofQuery.error) ? qaProofQuery.error.orderError : null;
  // Three completed failed refreshes of the same selected observation produce
  // one stable notice. In-flight reads and isolated failures never do.
  const refreshFailures = retainedRefreshFailureCount(
    runsQuery,
    artifactsQuery,
    currentApprovalQuery,
    tasksQuery,
    sourceQuery,
    diagnosticsQuery,
    signoffPackageQuery,
    approvalsQuery,
    qaProofQuery,
    authorityCurrentnessQuery,
    ...runEventQueries,
    ...qaHistories,
  );
  // Surfaces with their own scoped notice own their identity; the global notice
  // covers the remaining stages so no identity gets two notices.
  const refreshDegraded =
    connectivityNoticeRequired(refreshFailures) &&
    selectedStep !== "AWAITING_SIGNOFF" &&
    selectedStep !== "EXECUTION" &&
    selectedStep !== "AWAITING_ACCEPTANCE" &&
    explicitMaterial?.kind !== "PROPOSAL";
  // Per-surface counts keep one notice per selected identity; each child adds
  // its own retained-data queries before deciding to display it.
  const signoffRefreshFailures = retainedRefreshFailureCount(
    signoffPackageQuery,
    prospectiveArtifactsQuery,
    selectedApprovalArtifactsQuery,
    approvalsQuery,
    currentApprovalQuery,
    inspectionTasksObservation,
  );
  const acceptanceRefreshFailures = retainedRefreshFailureCount(
    approvalsQuery,
    currentApprovalQuery,
    ...qaHistories,
    qaProofQuery,
    inspectionTasksObservation,
  );
  let currentRounds: ReturnType<typeof reconstructCandidateRounds> = new Map();
  let acceptanceCoherent =
    executionHistoryQuery?.isSuccess === true &&
    !transportConverging &&
    semanticCoherence === "COHERENT" &&
    !mutationConflict;
  if (currentApproval != null && currentReviewHistory.length > 0) {
    try {
      currentRounds = reconstructCandidateRounds(
        currentApproval,
        coherenceTasks,
        runs,
        allRunEvents,
        currentReviewHistory,
      );
    } catch {
      if (acceptanceDiagnostic === null) acceptanceCoherent = false;
    }
  }
  // Signoff inspection consumes the same admitted round as Acceptance.
  let inspectedMembers: CandidateMembers = [];
  if (selectedStep === "AWAITING_SIGNOFF" && selectedApproval !== null) {
    const { history, latest } = resolveAcceptanceSelection(
      { kind: "ACCEPTANCE_REVIEW", approvalId: selectedApproval.id },
      [selectedApproval],
      allReviewEvents,
      currentApproval ?? null,
    );
    if (latest !== undefined) {
      try {
        const rounds =
          selectedApproval.id === currentApproval?.id
            ? currentRounds
            : reconstructCandidateRounds(selectedApproval, inspectionTasks, runs, allRunEvents, history);
        inspectedMembers = rounds.get(latest.id) ?? [];
      } catch {
        // Incomplete observations cannot supply a verdict.
      }
    }
  }
  const acceptanceInput = {
    current: workItem.stage === "AWAITING_ACCEPTANCE",
    coherent: acceptanceCoherent,
    mutationConflict,
    approval: currentApproval ?? null,
    history: currentReviewHistory,
    // Keep the last successful exact-key observation for inspection; coherent
    // remains false during fetching, so the core still rejects every mutation.
    currentProof: qaProofQuery.isSuccess ? qaProofQuery.data : null,
    diagnostic: acceptanceDiagnostic,
    rounds: currentRounds,
    tasks: coherenceTasks,
    runs,
    runEvents: allRunEvents,
  };
  let acceptanceDecision: ReturnType<typeof deriveAcceptanceDecision> = { tag: "NONE" };
  try {
    acceptanceDecision = deriveAcceptanceDecision(acceptanceInput);
  } catch {
    /* incoherent proof cannot admit action */
  }
  const currentAttention = deriveCurrentAttention({
    workItem,
    acceptanceDecision,
    coherence: transportConverging || semanticCoherence === null ? "CONVERGING" : semanticCoherence,
    mutationConflict,
    stageInteraction: currentStageInteraction,
    proposal: proposalDecision,
    stageDecisionInput: currentStageDecisionInput,
    recovery,
    currentness,
    executionOwner,
    automaticWorkActive: currentRunningTasks.some(
      (task) => executionTaskRuns(task.id, runs).some(runIsActive) && confirmedRunningTaskIds.has(task.id),
    ),
    ordinaryActionAvailable: preSignoff.has(workItem.stage)
      ? ordinaryStageStartIsAdmitted(workItem, runs, allRunEvents, decisions)
      : workItem.status === "ACTIVE" && !runs.some(runIsActive),
  });
  const railItems = deriveWorkflowRail(workItem, reachedStages, currentAttention, recovery, selectedStep);
  const mutationsDisabled = currentAttention === "CONVERGING";
  const interactionMutationsDisabled = mutationsDisabled || currentAttention === "MUTATION_CONFLICT";
  // A committed human publication remains fenced until its exact effect settles.
  let acceptedConformanceUnsettled = false;
  try {
    acceptedConformanceUnsettled =
      !runEventProofReady ||
      (decisions.length > 0
        ? unsettledHumanStagePublications(decisions, allRunEvents).length !== 0
        : unfinishedAcceptedDecisionForWorkItem(workItem, runs, allRunEvents) !== null);
  } catch {
    acceptedConformanceUnsettled = true;
  }
  const activeRunOwnsAuthoring = runs.some(runIsActive);
  // CL-SD05: a settled current authoring turn may admit an explicitly reviewed
  // source write. Only a turn actually processing owns authoring; polling or
  // an internal linked replacement does not silently lock the editor.
  const activeProcessingOwnsAuthoring = runs.some(
    (run) => runIsActive(run) && (run.id !== currentStageRun?.id || currentStageInteraction?.tag === "PROCESSING"),
  );
  const settledAuthoringDisabled =
    interactionMutationsDisabled ||
    acceptedConformanceUnsettled ||
    (activeRunOwnsAuthoring && settledWriteFence === null) ||
    approvalMembershipUnresolved ||
    sourceSettlement !== null ||
    pendingSave !== null ||
    continuationHold !== null;
  const documentationGitMutationsDisabled =
    interactionMutationsDisabled ||
    acceptedConformanceUnsettled ||
    approvalMembershipUnresolved ||
    sourceSettlement !== null ||
    pendingSave !== null ||
    continuationHold !== null;
  const documentMutationsDisabled = documentationGitMutationsDisabled || activeRunOwnsAuthoring;
  const authoringBlockedReason = settledAuthoringDisabled
    ? "Document authoring is unavailable until the current workflow state is reconciled."
    : undefined;
  const workflowMutationBlocked =
    interactionMutationsDisabled ||
    sourceSettlement !== null ||
    pendingSave !== null ||
    continuationHold !== null ||
    resumedContinuation !== null ||
    (stageAuthorityRequired && !authorityReady && proposalDecision.tag === "NONE") ||
    validationObservationError !== null;
  const workflowMutationsDisabled = workflowMutationBlocked || (currentness.tag === "STALE" && !activeRunOwnsAuthoring);
  // Return is a human stage decision with its own admission. A stale package
  // blocks sign-off, but cannot prevent returning to a reached authoring step.
  const returnDisabled =
    currentAttention === "MUTATION_CONFLICT" ||
    sourceSettlement !== null ||
    pendingSave !== null ||
    continuationHold !== null ||
    resumedContinuation !== null ||
    dirty;

  const dirtyArtifact =
    dirty && explicitMaterial?.kind === "STAGE_DOCUMENT"
      ? inspectionArtifacts.find((artifact) => artifact.id === explicitMaterial.artifactId)
      : undefined;
  const refreshedCurrentArtifact =
    dirtyArtifact === undefined ? null : currentLifecycleOutput(workItem.id, selectedStep, artifacts);
  const refreshedDirtyArtifact =
    refreshedCurrentArtifact !== null && refreshedCurrentArtifact.repositoryPath === dirtyArtifact?.repositoryPath
      ? refreshedCurrentArtifact
      : undefined;
  // This is current observation of the same document, not a new target for
  // the submitted buffer. MarkdownEditor retains the original loaded hash.
  const observedExplicitMaterial: WorkflowMaterial | null =
    refreshedDirtyArtifact === undefined
      ? explicitMaterial
      : { kind: "STAGE_DOCUMENT", artifactId: refreshedDirtyArtifact.id };
  const currentR3ReturnTarget =
    currentStageRun === null ? null : admittedReadinessReturnTarget(workItem.id, currentStageRun, allRunEvents);
  const readinessFocus: WorkflowMaterial | null =
    workItem.stage === "R3" && selectedStep === "R3" && currentStageRun !== null
      ? currentStageInteraction?.tag === "REQUIRED_INPUT"
        ? { kind: "STAGE_RUN", runId: currentStageRun.id }
        : currentR3ReturnTarget || currentStageRun.status === "FAILED" || currentStageRun.status === "BLOCKED"
          ? { kind: "READINESS_REVIEW" }
          : null
      : null;
  const resolvedMaterial = resolveWorkflowMaterial({
    workItem,
    selectedStep,
    reachedStages,
    runs,
    artifacts: inspectionArtifacts,
    currentArtifacts: artifacts,
    currentStageRunId: currentStageRun?.id ?? null,
    currentAttention,
    stageInteraction: currentStageInteraction,
    executionOwner:
      selectedStep === "EXECUTION" && executionApprovalId !== currentApproval?.id ? { tag: "NONE" } : executionOwner,
    approvalPackageAvailable: signoffPackageQuery.data != null,
    tasks: selectedStep === "EXECUTION" ? inspectionTasks : tasks,
    selectedTaskId,
    selectedRunId,
    explicitSelection:
      currentStageInteraction?.tag === "REQUIRED_INPUT" && readinessFocus
        ? readinessFocus
        : (observedExplicitMaterial ?? readinessFocus),
    dirtyDocument: dirty,
  });
  const material: WorkflowMaterial =
    resolvedMaterial.kind === "EXECUTION_TASK" && executionApprovalId !== null
      ? { ...resolvedMaterial, approvalId: executionApprovalId }
      : resolvedMaterial.kind !== "APPROVAL_PACKAGE"
        ? resolvedMaterial
        : selectedApprovalUnresolved
          ? resolvedMaterial
          : selectedApproval !== null
            ? {
                kind: "APPROVAL_PACKAGE",
                approvalId: selectedApproval.id,
                ...(resolvedMaterial.approvalId === selectedApproval.id
                  ? {
                      artifactId: resolvedMaterial.artifactId,
                      taskId: resolvedMaterial.taskId,
                    }
                  : {}),
              }
            : bindProspectiveApprovalSelection(resolvedMaterial, packageHash);
  const supersededProspective =
    material.kind === "APPROVAL_PACKAGE" &&
    (prospectiveApprovalIsSuperseded(material, packageHash) ||
      (material.approvalId === undefined &&
        material.packageHash !== undefined &&
        workItem.stage !== "AWAITING_SIGNOFF"));
  useEffect(() => {
    if (
      selectedStep !== "AWAITING_SIGNOFF" ||
      workItem.stage !== "AWAITING_SIGNOFF" ||
      material.kind !== "APPROVAL_PACKAGE" ||
      material.approvalId !== undefined ||
      material.packageHash === undefined
    )
      return;
    setExplicitMaterial((previous) =>
      previous === null ||
      (previous.kind === "APPROVAL_PACKAGE" && previous.approvalId === undefined && previous.packageHash === undefined)
        ? material
        : previous,
    );
  }, [selectedStep, workItem.stage, material.kind, packageHash, explicitMaterial]);
  const supersededHash =
    supersededProspective && material.kind === "APPROVAL_PACKAGE" ? material.packageHash : undefined;
  const supersededPackage =
    supersededHash === undefined
      ? null
      : (queryClient.getQueryData<SignoffPackage>(
          workbenchQueryKeys.observedSignoffPackage(workItem.id, supersededHash),
        ) ?? null);
  const supersededArtifacts =
    supersededHash === undefined
      ? []
      : (queryClient.getQueryData<readonly ArtifactRef[]>(
          workbenchQueryKeys.signoffPackageArtifacts(workItem.id, supersededHash),
        ) ?? []);
  const resolvedCurrentMaterial = resolveWorkflowMaterial({
    workItem,
    selectedStep: workItem.stage,
    reachedStages,
    runs,
    artifacts,
    currentArtifacts: artifacts,
    currentStageRunId: currentStageRun?.id ?? null,
    currentAttention,
    stageInteraction: currentStageInteraction,
    executionOwner,
    approvalPackageAvailable: signoffPackageQuery.data != null,
    tasks: coherenceTasks,
    selectedTaskId: null,
    selectedRunId: null,
    explicitSelection: readinessFocus,
    dirtyDocument: false,
  });
  const canonicalCurrentMaterial: WorkflowMaterial =
    resolvedCurrentMaterial.kind === "APPROVAL_PACKAGE" && packageHash !== null
      ? { kind: "APPROVAL_PACKAGE", packageHash }
      : resolvedCurrentMaterial.kind === "EXECUTION_TASK" && currentApproval != null
        ? { ...resolvedCurrentMaterial, approvalId: currentApproval.id }
        : resolvedCurrentMaterial;
  const _evidence = material.kind === "EVIDENCE" ? material.selection : null;
  const materialIdentity = workflowMaterialIdentity(material);
  const canonicalCurrentMaterialIdentity = workflowMaterialIdentity(canonicalCurrentMaterial);
  const materialStateForArtifact = (artifact: ArtifactRef) => {
    const owner = artifact.role;
    if (owner !== "R1" && owner !== "R2" && owner !== "DESIGN" && owner !== "PLAN" && owner !== "R3") return null;
    if (
      !reachedHistoryReady ||
      approvalMembershipUnresolved ||
      artifactsQuery.data === undefined ||
      runsQuery.data === undefined ||
      runs.some(
        (run, index) => run.role === "STAGE" && run.stage === owner && runEventQueries[index]?.data === undefined,
      )
    )
      return null;
    const current = currentArtifactIds.has(artifact.id);
    const reach = reachStateForStage(workItem, reachedStages, owner);
    return deriveMaterialPresentationState(
      current,
      reach,
      materialCurrentnessForStage(currentness, owner),
      artifactHasCurrentStageConformance(
        artifact,
        runs,
        allRunEvents,
        decisions,
        inspectionArtifacts,
        workItem.sourceSha256,
      ),
      signedArtifactIds.has(artifact.id) && reach !== "UNREACHED",
    );
  };
  const selectedStageMaterialState =
    selectedStageArtifact === null ? null : materialStateForArtifact(selectedStageArtifact);
  const selectedDocumentArtifact =
    material.kind === "STAGE_DOCUMENT"
      ? (inspectionArtifacts.find((artifact) => artifact.id === material.artifactId) ?? null)
      : null;
  const selectedSupportingArtifact =
    material.kind === "SUPPORTING_DOCUMENT"
      ? (inspectionArtifacts.find((artifact) => artifact.id === material.artifactId) ?? null)
      : null;
  const selectedDocumentMaterialState =
    selectedDocumentArtifact === null ? null : materialStateForArtifact(selectedDocumentArtifact);

  const currentStepSelectedForMaterial = selectedStep === workItem.stage;
  const explicitStageArtifactId = explicitMaterial?.kind === "STAGE_DOCUMENT" ? explicitMaterial.artifactId : null;
  const explicitStageArtifactStillCurrent =
    explicitStageArtifactId !== null && inspectionArtifacts.some((artifact) => artifact.id === explicitStageArtifactId);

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
            run.id === currentStageRun.id ? (runEventQueries[index]?.dataUpdatedAt ?? updatedAt) : updatedAt,
          0,
        );
  const currentTaskUpdatedAt =
    workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE" || workItem.stage === "COMPLETE"
      ? tasksQuery.dataUpdatedAt
      : 0;
  const currentSignoffUpdatedAt = workItem.stage === "AWAITING_SIGNOFF" ? signoffPackageQuery.dataUpdatedAt : 0;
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
    if (toolbarSlotTarget === null) return;
    headingRef.current?.focus();
    return () => {
      returnFocusCleanup.current?.();
    };
  }, [workItem.id, toolbarSlotTarget]);

  // A scoped inspection notice is presentation-local and clears on a real
  // selection change, never persisted workflow state.
  useEffect(() => {
    setUnavailableEventDetail(null);
  }, [workItem.id, selectedStep]);

  // The retained observation's leading fields are the exact submitted request's
  // work-item identity. A post-invalidation refetch timestamp alone must not
  // release a settled Save conflict while that identity is unchanged.
  const retainedConflictIdentity = mutationConflictObservation.current?.split(":").slice(0, 5).join(":") ?? null;
  const currentConflictIdentity = [
    workItem.id,
    workItem.stage,
    workItem.status,
    workItem.outcome ?? "",
    workItem.sourceSha256,
  ].join(":");
  useEffect(() => {
    // The conflict is settled only when the exact retained request observation
    // is superseded by a newer WorkItem readback of a different state, not by a
    // refetch of the same state after the post-invalidation reporter dispatch.
    if (
      mutationConflict &&
      !transportConverging &&
      mutationConflictObservation.current !== null &&
      mutationConflictWorkItemUpdatedAt.current !== null &&
      selectedWorkItemUpdatedAt > mutationConflictWorkItemUpdatedAt.current &&
      mutationConflictObservation.current !== observationVersion &&
      retainedConflictIdentity !== null &&
      retainedConflictIdentity !== currentConflictIdentity
    ) {
      mutationConflictObservation.current = null;
      mutationConflictWorkItemUpdatedAt.current = null;
      setMutationConflict(false);
    }
  }, [
    currentConflictIdentity,
    mutationConflict,
    observationVersion,
    retainedConflictIdentity,
    selectedWorkItemUpdatedAt,
    transportConverging,
  ]);

  useEffect(() => {
    onContextSelectionChange(selectedStep, material);
  }, [materialIdentity, onContextSelectionChange, selectedStep]);

  useEffect(() => {
    if (
      material.kind !== "SOURCE_DOCUMENT" &&
      material.kind !== "STAGE_DOCUMENT" &&
      material.kind !== "SUPPORTING_DOCUMENT" &&
      selectedStep !== "AWAITING_SIGNOFF"
    ) {
      onContextDocumentChange(null, null);
    }
  }, [materialIdentity, onContextDocumentChange, selectedStep]);

  useEffect(() => {
    if (dirty || unsettledSignoffSubmission) return;
    const priorStage = priorWorkItemStage.current;
    if (priorStage === workItem.stage) return;

    priorWorkItemStage.current = workItem.stage;
    if (selectedStep !== priorStage) return;

    returnFocusCleanup.current?.();
    setSelectedStep(workItem.stage);
    setExplicitMaterial(null);
    setReturnSelection(null);
  }, [dirty, unsettledSignoffSubmission, selectedStep, workItem.stage]);

  const { refreshWorkbenchMutation, invalidate } = createWorkItemRefreshCommand({
    queryClient,
    workItemId: workItem.id,
    setMutationRefreshPending,
  });
  const startResearch = useMutation({
    mutationFn: () =>
      api.submitStageDecision(workItem.id, {
        expectedStage: "IDEA",
        expectedApprovalId: null,
        expectedDecisionSequence: decisions.at(-1)?.sequence ?? 0,
        expectedSourceSha256: workItem.sourceSha256,
        expectedRunId: null,
        expectedRunEventSequence: 0,
        decision: { tag: "START_RESEARCH" },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemDecisions(workItem.id) });
      await refreshWorkbenchMutation();
    },
    onError: async (error) => {
      await queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemDecisions(workItem.id) });
      await refreshWorkbenchMutation();
      reportMutationError(error, true);
    },
  });
  const followCurrentMaterial = (): void => {
    returnFocusCleanup.current?.();
    setSelectedStep(workItem.stage);
    setExplicitMaterial(null);
    setReturnSelection(null);
    setReturnFocusName(null);
  };

  const reportMutationError = createWorkItemMutationReporter({
    workItem,
    selectedWorkItemUpdatedAt,
    observationVersion,
    mutationConflictObservation,
    mutationConflictWorkItemUpdatedAt,
    // A failed reconciliation may carry a new diagnostic for the same source.
    // Keep the outstanding submission's exact receipt until recovery succeeds.
    setSourceSettlement: (diagnostic) => setSourceSettlement((pending) => pending ?? diagnostic),
    setMutationConflict,
  });
  const titleMutation = useMutation(
    createTitleMutationConfig({
      workItem,
      documentMutationsDisabled,
      setTitleError,
      setTitleEditing,
      invalidate,
      reportMutationError,
    }),
  );

  const archiveMutation = useMutation(
    createArchiveMutationConfig({
      workItem,
      mutationsDisabled,
      sourceSettlement,
      setConfirmArchive,
      invalidate,
      reportMutationError,
      onBack,
    }),
  );

  const commitSelection = (next: WorkspaceSelection, nextReturnSelection: WorkspaceSelection | null = null): void => {
    returnFocusCleanup.current?.();
    setSelectedStep(next.step);
    setExplicitMaterial(next.material);
    setReturnSelection(nextReturnSelection);
  };

  const requestSelection = (next: WorkspaceSelection, nextReturnSelection: WorkspaceSelection | null = null): void => {
    if (dirty) {
      setPendingSelection(next);
      setPendingReturnSelection(nextReturnSelection);
      return;
    }
    commitSelection(next, nextReturnSelection);
  };

  // Core alone decides domain eligibility. These local checks may only suppress
  // the already-admitted command for dirty/pending/stale/confirmation safety.
  const canResume =
    !interactionMutationsDisabled &&
    sourceSettlement === null &&
    !dirty &&
    authorityReady &&
    pendingSave === null &&
    resumeCommand !== null;
  const authorityCommand = selectAdmittedAuthorityReconciliation({
    workItem,
    recoveryReady: authorityRecoveryReady,
    // Only the live observation can authorize recovery.
    observedStaleOwner: observingPackage ? null : (staleFailure?.staleAuthorityOwner ?? null),
    packageStaleOwner: observingPackage ? (staleFailure?.staleAuthorityOwner ?? null) : null,
    currentApproval,
    currentStageRun,
    runs,
    proposal: proposalDecision,
    interaction: currentStageInteraction,
    sourceReconciliation: sourceAuthorityRequiresReconciliation,
    unresolvedSave: pendingSave !== null,
    draftInput:
      workItem.stage === "R1" ||
      workItem.stage === "R2" ||
      workItem.stage === "DESIGN" ||
      workItem.stage === "PLAN" ||
      workItem.stage === "R3"
        ? { workItemId: workItem.id, stage: workItem.stage, runs, events: allRunEvents }
        : null,
  });
  const sourceCommand = selectAdmittedSourceReconciliation(
    workItem.id,
    pendingSave?.id ?? null,
    sourceAuthorityRequiresReconciliation,
  );
  const canReconcile = !interactionMutationsDisabled && (sourceCommand !== null || authorityCommand !== null);
  // The continuation-required observation admits only the exact successor,
  // not ordinary activity mutations. Render and dispatch use the same command.
  const stageStartReady =
    !interactionMutationsDisabled &&
    sourceSettlement === null &&
    pendingSave === null &&
    continuationHold === null &&
    resumedContinuation === null &&
    authorityRecoveryReady &&
    currentness.tag !== "STALE" &&
    validationObservationError === null;
  const startCommandInput = {
    workItem,
    runs,
    events: allRunEvents,
    recovery,
    interaction: currentStageInteraction,
    proposal: proposalDecision,
    currentness,
    independentPredecessor,
    decisions,
  };
  // A linked Stage Run may become visible before its RunEvent query returns.
  // Do not ask the strict custody selector to classify incomplete evidence:
  // retain CONVERGING until all exact Run histories have been observed.
  const startCommand: StartWorkItemRun | null =
    stageStartReady && !currentStageHistoryPending ? selectAdmittedStartCommand(startCommandInput) : null;
  // The exact core-selected Start, not presentational attention from a
  // previous human epoch, decides admission. Retain all actual safety fences.
  const canStart =
    stageStartReady &&
    authorityReady &&
    startCommand !== null &&
    !("expectedTerminalRunId" in startCommand) &&
    !("continueFromRunId" in startCommand);
  // The typed admitted Start shape, not a recovery tag, selects retry vs new
  // attempt. The same narrowed value labels the rail command and confirmation.
  const retryCommand: StartWorkItemRun | null =
    stageStartReady &&
    startCommand !== null &&
    ("expectedTerminalRunId" in startCommand || "continueFromRunId" in startCommand)
      ? startCommand
      : null;
  // The alternate Start consumes only the canonical linked command's exact
  // Run identity. Type-guard the optional union field once for both consumers.
  const linkedRetryRunId =
    retryCommand !== null && "continueFromRunId" in retryCommand && typeof retryCommand.continueFromRunId === "string"
      ? retryCommand.continueFromRunId
      : null;
  const independentAttemptAdmitted =
    linkedRetryRunId !== null
      ? selectAdmittedStartCommand({
          ...startCommandInput,
          independentPredecessor: linkedRetryRunId,
        }) !== null
      : false;
  const independentReady =
    independentPredecessor !== null &&
    stageStartReady &&
    authorityReady &&
    !dirty &&
    startCommand !== null &&
    "expectedTerminalRunId" in startCommand &&
    startCommand.expectedTerminalRunId === independentPredecessor;
  useEffect(() => {
    if (independentPredecessor !== null && !independentReady) setIndependentPredecessor(null);
  }, [independentPredecessor, independentReady]);

  const start = useMutation(
    createStartMutationConfig({
      queryClient,
      workItem,
      command: startCommand,
      ready: stageStartReady && authorityReady,
      dirty,
      followCurrentMaterial,
      setIndependentPredecessor,
      invalidate,
      reportMutationError,
    }),
  );

  const resumeCurrent = useMutation(
    createResumeMutationConfig({
      workItem,
      canResume,
      command: resumeCommand,
      invalidate,
      reportMutationError,
    }),
  );

  const reconcileAuthority = useMutation(
    createReconcileAuthorityMutationConfig({
      workItem,
      canReconcile,
      sourceCommand,
      sourceSettlement,
      authorityCommand,
      titleMutation,
      archiveMutation,
      setTitleEditing,
      setTitleError,
      setConfirmArchive,
      setSourceSettlement,
      invalidate,
      reportMutationError,
    }),
  );

  const setDirtyState = (value: boolean): void => {
    if (
      value &&
      explicitMaterial === null &&
      (material.kind === "SOURCE_DOCUMENT" ||
        material.kind === "STAGE_DOCUMENT" ||
        material.kind === "SUPPORTING_DOCUMENT")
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
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter(
        (button) =>
          !button.disabled &&
          button.getClientRects().length > 0 &&
          button.closest("[inert], [aria-hidden='true']") === null,
      );
      const target =
        buttons.find((button) => button.getAttribute("data-testid") === name) ??
        buttons.find((button) => button.getAttribute("aria-label") === name) ??
        buttons.find((button) => button.textContent?.trim() === name);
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
          childList: true,
          subtree: true,
          attributes: true,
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
        ? `Evidence: ${selection.relativePath}`
        : selection.label === "Lifecycle document exact bytes"
          ? "Inspect exact bytes"
          : `Open ${selection.label}`,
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
    const event = allRunEvents.find((value) => value.id === selection.eventId && value.runId === selection.runId);
    if (event === undefined) {
      // Missing historical evidence is explicit, never a silent no-op.
      setUnavailableEventDetail(selection);
      return;
    }
    setUnavailableEventDetail(null);
    const run = runs.find((candidate) => candidate.id === selection.runId);
    if (run === undefined) {
      setUnavailableEventDetail(selection);
      return;
    }
    onContextSelectionChange(run.stage, { kind: "STAGE_RUN", runId: run.id, eventId: event.id });
    onContextOpenChange(true);
  };

  const openProposalReview = (selection: ProposalSelection): void => {
    setReturnFocusName("Inspect proposed document change");
    const ownerRun = runs.find((run) => run.id === selection.runId);
    const ownerStep = ownerRun?.stage ?? selectedStep;
    const origin: WorkspaceSelection = {
      step: ownerStep,
      // Returning from a current draft review must follow the canonical Run,
      // including an ACCEPT-linked successor. Historical inspection remains pinned.
      material:
        selectedStep === workItem.stage && ownerStep === workItem.stage && ownerRun?.id === currentStageRun?.id
          ? null
          : { kind: "STAGE_RUN", runId: selection.runId },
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
    requestSelection({ step: selectedStep, material: nextMaterial }, origin);
  };

  const returnFromTransient = (): void => {
    const origin = returnSelection;
    const focusName = returnFocusName ?? (material.kind === "PROPOSAL" ? "Inspect proposed document change" : null);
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
    } else if (material.kind === "STAGE_RUN" && selectedStep === workItem.stage && workItem.stage === "R3") {
      // Clearing the transient R3 Run selection must land on the current
      // Readiness review. With an owner Run observed, the default material
      // resolution falls back to STAGE_RUN (current step + current Run), so
      // select the review explicitly rather than cycling back to the dialogue.
      setExplicitMaterial({ kind: "READINESS_REVIEW" });
    } else {
      setExplicitMaterial(null);
    }
    if (focusName) focusReturnedControl(focusName);
  };

  const currentStepSelected = selectedStep === workItem.stage;
  const currentProviderFailure = currentStageEvents.findLast(
    (event) =>
      event.event.tag === "PROVIDER_FAILED" ||
      event.event.tag === "PRODUCTIVE_INVOCATION_FAILED" ||
      (workItem.stage === "R3" && (event.event.tag === "STAGE_BLOCKED" || event.event.tag === "CONFORMANCE_FAILED")),
  );
  const currentProviderFailurePresentation =
    currentProviderFailure === undefined ? null : runEventPresentation(currentProviderFailure);
  // A failed command is reported only after its observation settles. During a
  // 1s/2s refresh the exact request may still be outstanding, so raw mutation
  // errors and mutationConflict must not replace the mounted summary.
  const mutationCommandsSettled =
    !transportConverging &&
    !mutationRefreshPending &&
    !start.isPending &&
    !resumeCurrent.isPending &&
    !reconcileAuthority.isPending &&
    !startResearch.isPending;
  const settledStartError = mutationCommandsSettled ? start.error : null;
  const settledResumeError = mutationCommandsSettled ? resumeCurrent.error : null;
  const settledReconcileError = mutationCommandsSettled ? reconcileAuthority.error : null;
  const prerequisite = workItemReadinessRecovery(workItem, settledStartError ?? settledResumeError);
  const pendingPublicationNotice =
    pendingR3Publication && (authorityError === null || authorityError.code === "READINESS_PUBLICATION_PENDING");
  const summaryBlocker = pendingPublicationNotice
    ? {
        status: "info" as const,
        title: "Accepted Readiness publication is pending",
        description:
          "Approval stays open while Order publishes the reviewed document. Sign-off requires the settled, committed package.",
      }
    : pendingSave !== null
      ? {
          status: "error" as const,
          title: "Save settlement requires reconciliation",
          description: "Resolve the exact retained Save request before continuing.",
        }
      : continuationHold !== null
        ? {
            status: "error" as const,
            title: "Workflow continuation blocked",
            description: continuationHold.event.detail,
          }
        : resumedContinuation !== null
          ? {
              status: "info" as const,
              title: "Workflow continuation pending",
              description: "The exact resumed workflow operation is awaiting successor admission.",
            }
          : sourceSettlement !== null
            ? {
                status: "error" as const,
                title: "Source settlement requires reconciliation",
                description: sourceSettlement.detail,
              }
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
                    description: "Reconcile the current Work request before continuing this workflow.",
                  }
                : stageObservationError !== null
                  ? {
                      status: "error" as const,
                      title: "Workflow observation unavailable",
                      description: stageObservationError.message,
                    }
                  : r2PrerequisiteFailure !== null || authorityObservationFailed
                    ? {
                        status: "error" as const,
                        title:
                          r2PrerequisiteFailure !== null
                            ? "Requirements authority prerequisite unresolved"
                            : "Workflow authority observation unavailable",
                        description:
                          r2PrerequisiteFailure?.message ??
                          (authorityCurrentnessQuery.error instanceof Error
                            ? authorityCurrentnessQuery.error.message
                            : String(authorityCurrentnessQuery.error)),
                      }
                    : mutationCommandsSettled && currentAttention === "MUTATION_CONFLICT"
                      ? {
                          status: "error" as const,
                          title: "Workflow state changed during the action",
                          description:
                            "Review the refreshed current workflow state before attempting another mutation.",
                        }
                      : settledStartError
                        ? {
                            status: "error" as const,
                            title: "Could not start current workflow step",
                            prerequisite,
                            description:
                              prerequisite?.description ??
                              (settledStartError instanceof Error
                                ? settledStartError.message
                                : String(settledStartError)),
                          }
                        : settledResumeError
                          ? {
                              status: "error" as const,
                              title: "Could not resume current workflow owner",
                              prerequisite,
                              description:
                                prerequisite?.description ??
                                (settledResumeError instanceof Error
                                  ? settledResumeError.message
                                  : String(settledResumeError)),
                            }
                          : settledReconcileError
                            ? {
                                status: "error" as const,
                                title: "Could not reconcile current authority",
                                description:
                                  settledReconcileError instanceof Error
                                    ? settledReconcileError.message
                                    : String(settledReconcileError),
                              }
                            : workItem.stage === "AWAITING_ACCEPTANCE" &&
                                acceptanceDiagnostic !== null &&
                                acceptanceDecision.tag === "NONE"
                              ? {
                                  status: "error" as const,
                                  title: "Review admission blocked",
                                  description: acceptanceDiagnostic.message,
                                }
                              : currentAttention === "BLOCKER"
                                ? {
                                    status: "error" as const,
                                    title: `${workflow.label} is blocked`,
                                    description:
                                      currentProviderFailurePresentation?.detail ??
                                      (currentStageEvents.findLast((event) => event.event.tag === "STAGE_BLOCKED")
                                        ?.event.tag === "STAGE_BLOCKED"
                                        ? (currentStageEvents
                                            .flatMap((event) =>
                                              event.event.tag === "STAGE_BLOCKED" ? [event.event.reason] : [],
                                            )
                                            .at(-1) ?? "Resolve the current canonical blocker before continuing.")
                                        : "Resolve the current canonical blocker before continuing."),
                                  }
                                : currentAttention === "RECOVERY"
                                  ? {
                                      status: "warning" as const,
                                      title:
                                        currentProviderFailurePresentation?.label ??
                                        `${workflow.label} requires recovery`,
                                      description:
                                        currentProviderFailurePresentation?.detail ??
                                        (workItem.stage === "R3" && currentStageRun?.status === "CANCELLED"
                                          ? "Start a new Readiness review to assess the current package."
                                          : "Use the current governed recovery action before continuing."),
                                    }
                                  : currentness.tag === "STALE"
                                    ? {
                                        status: "warning" as const,
                                        title: "Approval authority is stale",
                                        description:
                                          (observingPackage && effectiveStaleFailure !== null
                                            ? effectiveStaleFailure.message + " "
                                            : "") +
                                          "Return workflow ownership to " +
                                          workflowPresentation(currentness.owner).label +
                                          " before continuing.",
                                      }
                                    : workItem.stage === "AWAITING_SIGNOFF" &&
                                        !initialPackageLoad &&
                                        !signoffPackageQuery.isSuccess
                                      ? {
                                          status: "error" as const,
                                          title: "Approval package unavailable",
                                          description:
                                            authorityError?.message ??
                                            (signoffPackageQuery.error instanceof Error
                                              ? signoffPackageQuery.error.message
                                              : "The current package could not be confirmed. Retry inspection."),
                                        }
                                      : null;

  const inspectingCurrentPackage =
    currentStepSelected &&
    material.kind === "APPROVAL_PACKAGE" &&
    material.approvalId === undefined &&
    material.packageHash !== undefined &&
    material.packageHash === packageHash;
  const inspectedHistorical =
    !currentStepSelected || (materialIdentity !== canonicalCurrentMaterialIdentity && !inspectingCurrentPackage);
  const currentR3Review = currentStepSelected && workItem.stage === "R3" && material.kind === "READINESS_REVIEW";
  // Only the current human-decision epoch owns Return, including a proved null Run.
  const currentR3ReviewRun = currentR3Review ? currentStageRun : null;
  const currentR3ReviewEvents =
    currentR3ReviewRun === null ? [] : allRunEvents.filter((event) => event.runId === currentR3ReviewRun.id);

  const recoveryAction =
    summaryBlocker !== null && "prerequisite" in summaryBlocker && prerequisite !== null ? (
      <WorkbenchAction
        label={prerequisite.destination.owner === "PROJECT" ? "Open Project configuration" : "Open Settings"}
        onClick={() => onReadinessRecovery(prerequisite.destination)}
      />
    ) : null;

  const currentR3ReturnReason =
    currentR3ReturnTarget === null
      ? null
      : `Return to ${currentR3ReturnTarget.owner} to incorporate R3 finding ${currentR3ReturnTarget.findingId} for ${currentR3ReturnTarget.repositoryPath}`;

  const returnOnlyRegion =
    currentStepSelected &&
    (!inspectedHistorical || currentR3Review) &&
    !workItem.archived &&
    (currentStageRun === null || currentR3Review) &&
    workItem.stage !== "IDEA" &&
    (preSignoff.has(workItem.stage) ||
      workItem.stage === "AWAITING_SIGNOFF" ||
      workItem.stage === "EXECUTION" ||
      workItem.stage === "AWAITING_ACCEPTANCE") &&
    (workItem.status === "ACTIVE" || workItem.status === "BLOCKED") &&
    decisionsReady &&
    reachedHistoryReady ? (
      <Suspense fallback={null}>
        <StageDecisionRegion
          returnOnly={
            currentR3Review ||
            workItem.stage === "AWAITING_SIGNOFF" ||
            workItem.stage === "EXECUTION" ||
            workItem.stage === "AWAITING_ACCEPTANCE"
          }
          workItem={workItem}
          run={currentR3ReviewRun}
          runs={runs}
          events={currentR3ReviewEvents}
          allEvents={allRunEvents}
          artifacts={artifacts}
          currentArtifactRefId={currentStageArtifactRefId}
          approvalId={
            workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE"
              ? (currentApproval?.id ?? null)
              : null
          }
          reachedStages={reachedStages}
          decisions={decisions}
          decisionsReady={decisionsReady && reachedHistoryReady}
          currentRunId={currentR3ReviewRun?.id ?? null}
          currentAttention={currentAttention}
          suppliedDecisionInput={currentStageDecisionInput}
          mutationsDisabled={returnDisabled}
          onMutationRefresh={refreshWorkbenchMutation}
          onMutationError={reportMutationError}
          defaultReturnTo={
            observingPackage ? (staleFailure?.staleAuthorityOwner ?? null) : (currentR3ReturnTarget?.owner ?? null)
          }
          defaultReason={currentR3ReturnReason}
        />
      </Suspense>
    ) : null;

  const currentOwnerAction =
    authorityObservationFailed && !canReconcile ? (
      <WorkbenchAction
        label="Retry authority observation"
        tone="primary"
        disabled={authorityCurrentnessQuery.isFetching}
        onClick={() => {
          void authorityCurrentnessQuery.refetch();
        }}
      />
    ) : recoveryAction !== null ? (
      recoveryAction
    ) : independentAttemptAdmitted && linkedRetryRunId !== null ? (
      // Explicit confirmation of an alternate admitted Start stays with the
      // material. The rail owns the single direct command; no duplicate dispatch.
      <WorkbenchAction
        label="Start independent attempt"
        disabled={mutationsDisabled || dirty || start.isPending}
        onClick={() => setIndependentPredecessor(linkedRetryRunId)}
      />
    ) : null;

  const currentMaterialAction =
    titleEditing && !sourceAuthorityRequiresReconciliation ? undefined : sourceSettlement !== null &&
      canReconcile &&
      dirty &&
      (material.kind === "SOURCE_DOCUMENT" || material.kind === "STAGE_DOCUMENT") ? (
      (currentOwnerAction ?? undefined)
    ) : inspectedHistorical ? (
      <WorkbenchAction
        label={`Return to ${workflow.label}`}
        tone="primary"
        onClick={() => requestSelection({ step: workItem.stage, material: null })}
      />
    ) : (
      (currentOwnerAction ?? undefined)
    );

  const currentReviewNotice =
    summaryBlocker === null ? undefined : (
      <WorkbenchNotice
        tone={summaryBlocker.status === "error" ? "danger" : summaryBlocker.status}
        title={summaryBlocker.title}
        description={summaryBlocker.description}
        action={recoveryAction}
      />
    );

  const currentRequestId =
    currentStageInteraction?.tag === "REQUIRED_INPUT" ? currentStageInteraction.requestEventId : null;
  const currentRequest =
    currentRequestId === null
      ? undefined
      : allRunEvents.find(
          (event) =>
            event.id === currentRequestId &&
            event.runId === currentStageRun?.id &&
            event.event.tag === "HUMAN_INPUT_REQUESTED",
        );
  const currentInspectionReason =
    currentRequest?.event.tag === "HUMAN_INPUT_REQUESTED"
      ? currentRequest.event.question
      : currentAttention === "PROPOSAL_DECISION"
        ? "A document change requires your decision."
        : currentAttention === "PROPOSAL_ADOPTION"
          ? "The current document change is being applied."
          : currentAttention === "CONVERGING"
            ? "The current workflow state is being refreshed."
            : summaryBlocker?.description;
  const historicalReturn =
    inspectedHistorical && currentMaterialAction !== undefined ? (
      <>
        {currentInspectionReason === undefined ? null : <span>{currentInspectionReason}</span>}
        {currentMaterialAction}
      </>
    ) : undefined;

  // Generic "ready for your action" banners are not a surface: the canonical
  // rail owns admitted direct actions. Only a genuine unresolved blocker is
  // rendered here, attached to its owning material.
  const currentInteractionAttention =
    !inspectedHistorical && summaryBlocker !== null ? (
      <WorkbenchAttention
        title={summaryBlocker.title}
        description={summaryBlocker.description}
        action={currentMaterialAction}
      />
    ) : undefined;

  const semanticWorkItemKind = schemas.find((schema) => schema.schemaId === workItem.schemaId)?.kind;
  const workItemKindLabel =
    semanticWorkItemKind === undefined
      ? "Work item"
      : semanticWorkItemKind.charAt(0) + semanticWorkItemKind.slice(1).toLowerCase();
  const documentMaterialSelected = material.kind === "SOURCE_DOCUMENT" || material.kind === "STAGE_DOCUMENT";

  const identity = (
    <WorkItemIdentityRow
      title={workItem.title}
      kind={workItemKindLabel}
      headingRef={headingRef}
      editing={
        titleEditing ? (
          <div className="order-workitem-title-edit">
            <TextInput
              label="Work item title"
              isLabelHidden
              size="sm"
              width="100%"
              value={titleDraft}
              hasAutoFocus
              isDisabled={titleMutation.isPending || sourceSettlement !== null}
              onChange={setTitleDraft}
            />
            <WorkbenchAction
              label="Save title"
              tone="primary"
              loading={titleMutation.isPending}
              disabled={
                documentMutationsDisabled ||
                titleBaseSha256 !== workItem.sourceSha256 ||
                titleError !== null ||
                titleDraft.trim().length === 0 ||
                titleMutation.isPending
              }
              onClick={() => titleMutation.mutate({ expectedSourceSha256: titleBaseSha256, title: titleDraft.trim() })}
            />
            <WorkbenchAction
              label="Cancel title edit"
              disabled={titleMutation.isPending}
              onClick={() => {
                setTitleDraft(workItem.title);
                setTitleError(null);
                setTitleEditing(false);
                if (sourceSettlement === null) titleMutation.reset();
              }}
            />
          </div>
        ) : undefined
      }
      detail={
        titleError || titleMutation.error || (titleEditing && titleBaseSha256 !== workItem.sourceSha256) ? (
          <span role="alert">
            {titleError ??
              (titleMutation.error !== null
                ? titleMutation.error instanceof Error
                  ? titleMutation.error.message
                  : String(titleMutation.error)
                : "The loaded title source changed. Discard the retained edit before editing again.")}
          </span>
        ) : undefined
      }
      utilities={
        <>
          {documentMaterialSelected ? null : (
            <DocumentationGitAction
              dirty={dirty}
              projection={documentationGit}
              mutationsDisabled={documentationGitMutationsDisabled}
            />
          )}
          {!titleEditing &&
          workItem.stage !== "EXECUTION" &&
          workItem.stage !== "AWAITING_ACCEPTANCE" &&
          workItem.stage !== "COMPLETE" ? (
            <WorkbenchAction
              label="Edit title"
              tone="ghost"
              disabled={documentMutationsDisabled || inspectedHistorical}
              onClick={() => {
                setTitleDraft(workItem.title);
                setTitleBaseSha256(workItem.sourceSha256);
                setTitleError(null);
                titleMutation.reset();
                setTitleEditing(true);
              }}
            />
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
            disabled={
              mutationsDisabled ||
              inspectedHistorical ||
              sourceSettlement !== null ||
              workItem.stage === "EXECUTION" ||
              workItem.stage === "AWAITING_ACCEPTANCE" ||
              runs.some(runIsActive) ||
              archiveMutation.isPending
            }
            onClick={() => setConfirmArchive({ expectedArchived: workItem.archived, archived: !workItem.archived })}
          />
        </>
      }
    />
  );

  const pendingMaterialLabel = ((): string => {
    if (pendingSelection === null) return "";
    const target = pendingSelection.material;
    const step = workflowPresentation(pendingSelection.step).label;
    if (target === null) return step;
    const detail =
      target.kind === "STAGE_DOCUMENT" || target.kind === "SUPPORTING_DOCUMENT"
        ? inspectionArtifacts.find((artifact) => artifact.id === target.artifactId)
        : undefined;
    const task =
      target.kind === "EXECUTION_TASK" || target.kind === "APPROVAL_PACKAGE"
        ? tasks.find((value) => value.id === target.taskId || value.planTaskId === target.taskId)
        : undefined;
    return (
      step +
      " / " +
      (detail === undefined ? (task?.objective ?? workflowMaterialLabel(target)) : lifecycleArtifactLabel(detail.role))
    );
  })();
  // One admitted command reaches exactly one entitled rail cell. The typed
  // shape and local safety gates decide presence; no recovery/Run-status or
  // adopted-event interpretation happens here.
  const directStageCommand = ((): WorkflowRailCommand | null => {
    if (independentPredecessor !== null) return null;
    // Keep the recovery label mounted on a retry. Only a live, admitted
    // command can enable it or reach the mutation.
    if (canReconcile || (workItem.stage === "AWAITING_SIGNOFF" && effectiveStaleOwner !== null)) {
      return {
        stage: workItem.stage,
        label:
          sourceCommand !== null && sourceAuthorityRequiresReconciliation
            ? "Reconcile source authority"
            : observingPackage
              ? "Recheck approval authority"
              : currentness.tag === "STALE"
                ? `Return to ${workflowPresentation(currentness.owner).label}`
                : "Reconcile authority",
        onInvoke: () => {
          reconcileAuthority.reset();
          void reconcileAuthority.mutate();
        },
        disabled: !canReconcile || reconcileAuthority.isPending,
        pending: reconcileAuthority.isPending,
      };
    }
    if (workItem.stage === "IDEA" && workItem.status === "ACTIVE" && !workItem.archived) {
      return {
        stage: "R1",
        label: "Start Research",
        onInvoke: () => {
          startResearch.reset();
          void startResearch.mutate();
        },
        disabled: mutationsDisabled || dirty || !decisionsQuery.isSuccess || startResearch.isPending,
        pending: startResearch.isPending,
      };
    }
    if (canResume) {
      return {
        stage: workItem.stage,
        label: "Resume resolved blocker",
        onInvoke: () => {
          resumeCurrent.reset();
          void resumeCurrent.mutate();
        },
        disabled: mutationsDisabled || resumeCurrent.isPending,
        pending: resumeCurrent.isPending,
      };
    }
    if (retryCommand !== null) {
      return {
        stage: workItem.stage,
        label: "expectedTerminalRunId" in retryCommand ? `Start new ${workflow.label}` : `Retry ${workflow.label}`,
        onInvoke: () => {
          if ("expectedTerminalRunId" in retryCommand) {
            if (typeof retryCommand.expectedTerminalRunId === "string")
              setIndependentPredecessor(retryCommand.expectedTerminalRunId);
            else reportMutationError(new TypeError("fresh stage attempt requires an exact terminal Run"));
          } else {
            start.reset();
            void start.mutate(null);
          }
        },
        disabled: mutationsDisabled || dirty || start.isPending,
        pending: start.isPending,
      };
    }
    // The core-admitted plain Start is mounted from the first render so the
    // rail keeps one stable, measurable and focusable command target across
    // zoom/density changes. Transient observation convergence is expressed as
    // `disabled`, never as absence: every local safety gate still lives in
    // canStart and continues to block dispatch.
    if (startCommand !== null && !("expectedTerminalRunId" in startCommand) && !("continueFromRunId" in startCommand)) {
      return {
        stage: workItem.stage,
        label: startLabelForStage(workItem.stage),
        onInvoke: () => {
          start.reset();
          void start.mutate(null);
        },
        disabled: !canStart || dirty || start.isPending,
        pending: start.isPending,
      };
    }
    return null;
  })();
  const workflowRail = (
    <WorkflowRail items={railItems} onInspect={inspectWorkflowStep} command={directStageCommand ?? undefined} />
  );

  const acceptanceMaterial =
    selectedStep === "AWAITING_ACCEPTANCE"
      ? material.kind === "ACCEPTANCE_REVIEW"
        ? material
        : returnSelection?.step === "AWAITING_ACCEPTANCE" && returnSelection.material?.kind === "ACCEPTANCE_REVIEW"
          ? returnSelection.material
          : null
      : null;
  const acceptanceSelection =
    acceptanceMaterial === null
      ? null
      : resolveAcceptanceSelection(
          acceptanceMaterial,
          qaApprovals,
          allReviewEvents,
          currentApproval ?? null,
          workItem.stage === "AWAITING_ACCEPTANCE",
        );
  const selectedHistoryQuery =
    qaHistories[qaApprovals.findIndex((approval) => approval.id === acceptanceSelection?.approval?.id)];
  const unresolvedAcceptanceSelection = acceptanceMaterial !== null && acceptanceSelection?.approval == null;
  const inspectionEventQueries = runEventQueries.filter((_, index) =>
    inspectionTasks.some((task) => task.id === runs[index]?.executionTaskId),
  );
  const inspectionEventsPending = inspectionEventQueries.some((query) => query.isPending);
  const inspectionEventsError = inspectionEventQueries.find((query) => query.isError)?.error ?? null;
  const selectedHistoryPending =
    approvalsQuery.isPending ||
    selectedHistoryQuery?.isPending === true ||
    inspectionEventsPending ||
    (acceptanceApprovalId !== null && inspectionTasksObservation.isPending) ||
    (unresolvedAcceptanceSelection &&
      (workItem.stage === "AWAITING_ACCEPTANCE"
        ? currentApprovalQuery.isPending
        : qaHistories.some((query) => query.isPending)));
  const selectedHistoryError =
    approvalsQuery.error ??
    selectedHistoryQuery?.error ??
    inspectionEventsError ??
    (acceptanceApprovalId !== null ? inspectionTasksObservation.error : null) ??
    (unresolvedAcceptanceSelection
      ? workItem.stage === "AWAITING_ACCEPTANCE"
        ? currentApprovalQuery.error
        : qaHistories.find((query) => query.isError)?.error
      : null) ??
    null;
  const acceptanceInspection = (nextMaterial: WorkflowMaterial, focusId?: string): void => {
    if (material.kind !== "ACCEPTANCE_REVIEW") return;
    setReturnFocusName(focusId ?? null);
    // Observational inspection keeps this exact Review owner mounted, with no
    // second visible interaction and no discard/rebinding of its local form.
    commitSelection({ step: "AWAITING_ACCEPTANCE", material: nextMaterial }, { step: selectedStep, material });
  };
  const primary = (
    <div className="order-workitem-workspace" data-testid="work-item-workspace">
      <div
        key={selectedStep}
        className="order-mode-canvas"
        role="region"
        aria-label={`${selectedWorkflow.label} workspace`}
        data-testid="workflow-step-workspace"
      >
        {(workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE") &&
        workItem.status === "BLOCKED" &&
        currentStepSelected
          ? returnOnlyRegion
          : null}
        {acceptanceMaterial !== null ? (
          <Suspense fallback={<WorkbenchState kind="loading" title="Loading Acceptance…" />}>
            <AcceptanceWorkspace
              key={acceptanceDiscardVersion}
              workItem={workItem}
              material={acceptanceMaterial}
              active={material.kind === "ACCEPTANCE_REVIEW"}
              onDirtyChange={setDirtyState}
              approvals={qaApprovals}
              histories={allReviewEvents}
              historyPending={selectedHistoryPending}
              historyError={selectedHistoryError}
              refreshFailures={acceptanceRefreshFailures}
              input={{
                ...acceptanceInput,
                tasks: acceptanceApprovalId === currentApproval?.id ? coherenceTasks : inspectionTasks,
              }}
              decision={acceptanceDecision}
              signedArtifacts={signedArtifacts}
              onSelectMaterial={(next, focusId) => {
                requestSelection({ step: "AWAITING_ACCEPTANCE", material: next });
                if (!dirty && focusId !== undefined) focusReturnedControl(focusId);
              }}
              onOpenWorkItem={onOpenWorkItem}
              onReturnCurrent={() => requestSelection({ step: workItem.stage, material: null })}
              onOpenEvidence={(selection, focusId) => acceptanceInspection({ kind: "EVIDENCE", selection }, focusId)}
              onOpenDocument={(artifactId, focusId) =>
                acceptanceInspection({ kind: "SUPPORTING_DOCUMENT", artifactId }, focusId)
              }
              onOpenAttempt={(taskId, runId, focusId) => {
                setReturnFocusName(focusId ?? null);
                if (acceptanceSelection?.approval == null) return;
                requestSelection(
                  {
                    step: "EXECUTION",
                    material: { kind: "EXECUTION_TASK", approvalId: acceptanceSelection.approval.id, taskId, runId },
                  },
                  { step: selectedStep, material },
                );
              }}
              onMutationError={reportMutationError}
            />
          </Suspense>
        ) : null}
        {material.kind === "EVIDENCE" && selectedStep !== "EXECUTION" ? (
          <Suspense fallback={<WorkbenchState kind="loading" title="Loading evidence…" />}>
            {historicalReturn === undefined ? null : <div className="order-inline-actions">{historicalReturn}</div>}
            <EvidenceViewer selection={material.selection} onBack={returnFromTransient} />
          </Suspense>
        ) : material.kind === "UNREACHED" ? (
          <WorkbenchSurface
            material={<WorkbenchState kind="empty" title={`${selectedWorkflow.label} has not been reached`} />}
          />
        ) : material.kind === "PROPOSAL" && selectedStep === "R3" ? (
          <Suspense fallback={<WorkbenchState kind="loading" title="Loading proposal review…" />}>
            <ProposalReview
              workItem={workItem}
              selection={{ runId: material.runId, eventId: material.eventId }}
              draftInput={{
                workItemId: workItem.id,
                stage: "R3",
                runs,
                events: [...allRunEvents].sort(
                  (left, right) => left.sequence - right.sequence || left.id.localeCompare(right.id),
                ),
              }}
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
              sourceQuery={sourceQuery}
              reachedStages={reachedStages}
              decisions={decisions}
              decisionsReady={decisionsReady && reachedHistoryReady}
              stage={sharedPreSignoffStage}
              runs={runs}
              runEvents={allRunEvents}
              artifacts={inspectionArtifacts}
              currentArtifacts={artifacts}
              currentArtifactRefId={currentLifecycleOutput(workItem.id, sharedPreSignoffStage, artifacts)?.id ?? null}
              material={material}
              materialState={selectedStageMaterialState}
              materialStateForArtifact={materialStateForArtifact}
              documentAttention={currentInteractionAttention}
              historicalReturn={historicalReturn}
              stateNotice={inspectedHistorical ? undefined : currentReviewNotice}
              stateAction={
                inspectedHistorical ? undefined : returnOnlyRegion !== null && material.kind === "STEP_STATE" ? (
                  <>
                    {currentOwnerAction}
                    {returnOnlyRegion}
                  </>
                ) : (
                  (currentOwnerAction ?? undefined)
                )
              }
              currentRunId={currentStageRun?.id ?? null}
              currentInteraction={currentStageInteraction}
              currentCancellationAdmitted={currentCancellationAdmitted}
              currentAttention={currentAttention}
              focusedRequiredInputEventId={focusedRequiredInputEventId}
              activityDraft={activityDraft}
              onActivityDraftChange={setActivityDraft}
              mutationsDisabled={workflowMutationsDisabled}
              returnMutationsDisabled={returnDisabled}
              onRequiredInputFocused={setFocusedRequiredInputEventId}
              authoringMutationsDisabled={settledAuthoringDisabled}
              settledWriteFence={settledWriteFence}
              authoringBlockedReason={authoringBlockedReason}
              onSelectMaterial={(nextMaterial) =>
                requestSelection({
                  step: sharedPreSignoffStage,
                  material: nextMaterial,
                })
              }
              onDirtyChange={setDirtyState}
              onOpenArtifactEvidence={openArtifactEvidence}
              onOpenEvidence={openEvidence}
              onOpenProposalReview={openProposalReview}
              onOpenEventDetail={openEventDetail}
              timelineView={timelineView}
              onTimelineViewChange={setTimelineView}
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
              prospectiveArtifacts={
                prospectiveArtifactsQuery.isPlaceholderData ? undefined : prospectiveArtifactsQuery.data
              }
              prospectivePending={initialPackageLoad || initialClosureLoad}
              reachedStages={reachedStages}
              runs={runs}
              runEvents={allRunEvents}
              decisions={decisions}
              decisionsReady={decisionsReady && reachedHistoryReady}
              artifacts={inspectionArtifacts}
              currentLifecycleArtifacts={artifacts}
              currentArtifactRefId={workItem.stage === "R3" ? currentStageArtifactRefId : null}
              material={material}
              materialState={selectedStageMaterialState}
              materialStateForArtifact={materialStateForArtifact}
              reviewNotice={currentReviewNotice}
              failureEvent={currentProviderFailure}
              reviewAction={historicalReturn ?? currentMaterialAction}
              returnAction={returnOnlyRegion}
              currentRunId={currentStageRun?.id ?? null}
              currentInteraction={currentStageInteraction}
              currentCancellationAdmitted={currentCancellationAdmitted}
              currentAttention={currentAttention}
              focusedRequiredInputEventId={focusedRequiredInputEventId}
              activityDraft={activityDraft}
              onActivityDraftChange={setActivityDraft}
              mutationsDisabled={workflowMutationsDisabled}
              returnMutationsDisabled={returnDisabled}
              onRequiredInputFocused={setFocusedRequiredInputEventId}
              onSelectMaterial={(nextMaterial) =>
                requestSelection({
                  step: "R3",
                  material: nextMaterial,
                })
              }
              onOpenArtifactEvidence={openArtifactEvidence}
              onOpenEvidence={openEvidence}
              onOpenProposalReview={openProposalReview}
              onOpenEventDetail={openEventDetail}
              timelineView={timelineView}
              onTimelineViewChange={setTimelineView}
              onReturnFromTransient={returnFromTransient}
              onContextDocumentChange={onContextDocumentChange}
              onMutationRefresh={refreshWorkbenchMutation}
              onMutationError={reportMutationError}
            />
          </Suspense>
        ) : selectedStep === "AWAITING_SIGNOFF" ? (
          // Stable selection identity only: a polled packageHash changed this
          // key every 2s and cleared the operator's "Approved by" input.
          // Supersession/staleness stay in the explicit props below.
          <Suspense fallback={<WorkbenchState kind="loading" title="Loading approval package…" />}>
            <SignoffReview
              key={
                material.kind === "APPROVAL_PACKAGE" && material.approvalId !== undefined
                  ? `approval:${material.approvalId}`
                  : "prospective"
              }
              workItem={workItem}
              packageSuperseded={supersededProspective}
              reviewNotice={
                currentReviewNotice ??
                (initialPackageLoad && selectedApproval === null && !selectedApprovalUnresolved ? (
                  <WorkbenchState kind="loading" title="Resolving approval package…" />
                ) : undefined)
              }
              reviewAction={historicalReturn ?? currentMaterialAction}
              returnAction={returnOnlyRegion}
              packageValue={
                supersededProspective
                  ? supersededPackage
                  : selectedApproval === null && workItem.stage === "AWAITING_SIGNOFF"
                    ? (signoffPackageQuery.data ?? null)
                    : null
              }
              packageConfirmed={packageConfirmed}
              members={inspectedMembers}
              packageStale={selectedApproval === null && !selectedApprovalUnresolved && effectiveStaleOwner !== null}
              selectedApproval={selectedApproval}
              approvals={approvalsQuery.data ?? []}
              approvalsReady={approvalsQuery.isSuccess && approvalsQuery.data !== undefined}
              returnedBeforeSignoff={
                decisionsReady &&
                decisions
                  .map(({ event }) => event)
                  .filter((event) => event.tag === "STAGE_DECISION_RECORDED")
                  .findLast(
                    (event) =>
                      event.decision.tag === "RETURN" &&
                      (event.owningStage === "AWAITING_SIGNOFF" ||
                        event.owningStage === "EXECUTION" ||
                        event.owningStage === "AWAITING_ACCEPTANCE"),
                  )?.owningStage === "AWAITING_SIGNOFF"
              }
              selection={material.kind === "APPROVAL_PACKAGE" ? material : { kind: "APPROVAL_PACKAGE" }}
              onSelectionChange={(next) => requestSelection({ step: "AWAITING_SIGNOFF", material: next })}
              materialStateForArtifact={(artifact) =>
                supersededProspective || (selectedApproval !== null && selectedApproval.id !== currentApproval?.id)
                  ? { tag: "HISTORICAL" }
                  : materialStateForArtifact(artifact)
              }
              artifacts={
                supersededProspective
                  ? supersededArtifacts
                  : selectedApproval !== null
                    ? (selectedApprovalArtifactsQuery.data ?? [])
                    : (prospectiveArtifactsQuery.data ?? [])
              }
              artifactsPending={
                (selectedApproval !== null && approvalsQuery.data === undefined && approvalsQuery.isPending) ||
                (currentApprovalRequired &&
                  currentApprovalQuery.data === undefined &&
                  currentApprovalQuery.isPending) ||
                (selectedApproval !== null
                  ? selectedApprovalArtifactsQuery.data === undefined && selectedApprovalArtifactsQuery.isPending
                  : initialClosureLoad)
              }
              artifactsError={
                (selectedApproval !== null ? approvalsQuery.error : null) ??
                (currentApprovalRequired ? currentApprovalQuery.error : null) ??
                (selectedApprovalUnresolved
                  ? new TypeError("Selected Approval is unavailable")
                  : selectedApproval !== null
                    ? selectedApprovalArtifactsQuery.error
                    : effectiveStaleOwner !== null
                      ? null
                      : prospectiveArtifactsQuery.error)
              }
              tasks={selectedApproval === null ? [] : inspectionTasks}
              tasksPending={selectedApproval !== null && inspectionTasksObservation.isPending}
              tasksError={selectedApproval === null ? null : inspectionTasksObservation.error}
              events={allRunEvents}
              refreshFailures={signoffRefreshFailures}
              mutationsDisabled={
                currentAttention === "MUTATION_CONFLICT" ||
                dirty ||
                sourceSettlement !== null ||
                pendingSave !== null ||
                continuationHold !== null ||
                resumedContinuation !== null ||
                mutationRefreshPending
              }
              onOpenArtifactEvidence={openArtifactEvidence}
              onContextDocumentChange={onContextDocumentChange}
              onMutationError={reportMutationError}
              submittedSignoff={submittedSignoff}
              unsettledSignoffSubmission={unsettledSignoffSubmission}
              onUnsettledSignoffSubmissionChange={setUnsettledSignoffSubmission}
            />
          </Suspense>
        ) : selectedStep === "EXECUTION" ? (
          <Suspense fallback={<WorkbenchState kind="loading" title="Loading implementation…" />}>
            <ExecutionWorkspace
              workItem={workItem}
              material={material}
              tasks={inspectionTasks}
              runningActionObservations={runningActionObservations}
              confirmedRunningTaskIds={confirmedRunningTaskIds}
              approvals={qaApprovals}
              selectedApprovalId={executionApprovalId}
              currentApprovalId={currentApproval?.id ?? null}
              displayedCurrentApprovalId={currentApprovalRequired ? (currentApprovalQuery.data?.id ?? null) : null}
              runs={runs}
              runEvents={allRunEvents}
              artifacts={allArtifacts}
              statePending={
                runsQuery.isPending ||
                approvalsQuery.isPending ||
                (executionApprovalId !== null && inspectionTasksObservation.isPending) ||
                (executionApprovalId === null && currentApprovalRequired && currentApprovalQuery.isPending) ||
                allArtifactsQuery.isPending ||
                inspectionEventsPending ||
                (executionApprovalId === currentApproval?.id && executionObservationPending)
              }
              stateError={
                runsQuery.error ??
                approvalsQuery.error ??
                (currentApprovalRequired ? currentApprovalQuery.error : null) ??
                (executionApprovalId === null ? null : inspectionTasksObservation.error) ??
                (executionApprovalId !== null &&
                !qaApprovals.some((approval) => approval.id === executionApprovalId) &&
                approvalsQuery.isSuccess
                  ? new TypeError("Selected Approval unavailable")
                  : null) ??
                allArtifactsQuery.error ??
                inspectionEventsError ??
                (executionApprovalId === currentApproval?.id
                  ? (currentExecutionEventsError ?? validationObservationError)
                  : null)
              }
              executionOwner={
                executionApprovalId !== null && executionApprovalId === currentApprovalQuery.data?.id
                  ? currentApprovalQuery.isSuccess && tasksQuery.isSuccess
                    ? executionOwner
                    : deriveExecutionOwner(inspectionTasks, runs)
                  : { tag: "NONE" }
              }
              validationBoundary={executionApprovalId === currentApproval?.id ? validationBoundary : null}
              mutationsDisabled={workflowMutationsDisabled}
              onSelectMaterial={(nextMaterial) =>
                requestSelection(
                  {
                    step: "EXECUTION",
                    material: nextMaterial,
                  },
                  returnSelection?.step === "AWAITING_ACCEPTANCE" ? returnSelection : null,
                )
              }
              onOpenEvidence={openEvidence}
              onOpenEventDetail={openEventDetail}
              timelineView={timelineView}
              onTimelineViewChange={setTimelineView}
              onReturnFromEvidence={returnFromTransient}
              onReturnToAcceptance={returnSelection?.step === "AWAITING_ACCEPTANCE" ? returnFromTransient : undefined}
              reviewEvents={allReviewEvents}
              onOpenFinding={(entry) =>
                requestSelection(
                  {
                    step: "AWAITING_ACCEPTANCE",
                    material: { kind: "ACCEPTANCE_REVIEW", approvalId: entry.approvalId, findingId: entry.id },
                  },
                  { step: selectedStep, material },
                )
              }
              onMutationError={reportMutationError}
            />
          </Suspense>
        ) : selectedStep === "AWAITING_ACCEPTANCE" && material.kind === "ACCEPTANCE_REVIEW" ? null : selectedStep ===
            "AWAITING_ACCEPTANCE" && material.kind === "SUPPORTING_DOCUMENT" ? (
          <Suspense fallback={<WorkbenchState kind="loading" title="Loading signed document…" />}>
            <WorkbenchAction label="Back to Acceptance" onClick={returnFromTransient} />
            {selectedSupportingArtifact === null ? (
              <WorkbenchState
                kind="error"
                title="Exact signed document unavailable"
                description={material.artifactId}
              />
            ) : (
              <LifecycleDocumentMaterial
                workItem={workItem}
                artifact={selectedSupportingArtifact}
                materialState={{ tag: "SIGNED_LOCKED" }}
                readOnly
                pendingSave={pendingSave !== null}
                mutationRefreshPending={mutationRefreshPending}
                onDirtyChange={() => {}}
                onOpenArtifactEvidence={openArtifactEvidence}
                onContextDocumentChange={onContextDocumentChange}
              />
            )}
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
            {historicalReturn === undefined ? (
              currentInteractionAttention
            ) : (
              <div className="order-review-navigation">{historicalReturn}</div>
            )}
            <Suspense fallback={<WorkbenchState kind="loading" title="Loading document…" />}>
              {material.kind === "SOURCE_DOCUMENT" ? (
                <SourceDocumentMaterial
                  workItem={workItem}
                  sourceQuery={sourceQuery}
                  readOnly={selectedStep !== "IDEA" && selectedStep !== workItem.stage}
                  settledWriteFence={settledWriteFence}
                  onCustody={setSourceSettlement}
                  reconciled={sourceSettlement === null ? reconcileAuthority.data : null}
                  pendingSave={pendingSave !== null}
                  mutationRefreshPending={mutationRefreshPending}
                  authoringLocked={
                    selectedStep === "IDEA" || selectedStep === workItem.stage
                      ? activeProcessingOwnsAuthoring
                      : activeRunOwnsAuthoring
                  }
                  mutationsDisabled={
                    selectedStep === "IDEA" || selectedStep === workItem.stage
                      ? settledAuthoringDisabled
                      : documentMutationsDisabled
                  }
                  authoringBlockedReason={authoringBlockedReason}
                  onDirtyChange={(value) => {
                    setDirtyState(value);
                  }}
                  onContextDocumentChange={onContextDocumentChange}
                  onMutationError={reportMutationError}
                />
              ) : selectedDocumentArtifact === null ? (
                <WorkbenchState
                  kind="error"
                  title="Selected lifecycle document unavailable"
                  description={material.artifactId}
                />
              ) : (
                <LifecycleDocumentMaterial
                  workItem={workItem}
                  artifact={selectedDocumentArtifact}
                  materialState={selectedDocumentMaterialState}
                  settledWriteFence={settledWriteFence}
                  onCustody={setSourceSettlement}
                  reconciled={sourceSettlement === null ? reconcileAuthority.data : null}
                  pendingSave={pendingSave !== null}
                  mutationRefreshPending={mutationRefreshPending}
                  mutationsDisabled={settledAuthoringDisabled}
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
                {historicalReturn === undefined ? null : <div className="order-inline-actions">{historicalReturn}</div>}
                <Suspense fallback={<WorkbenchState kind="loading" title="Loading workspace…" />}>
                  {material.kind === "STEP_STATE" ? (
                    <WorkbenchEmptyState
                      compact
                      title={
                        selectedStepState === "CURRENT" && canStart
                          ? `${selectedWorkflow.label} is ready to start`
                          : `No current material for ${selectedWorkflow.label}`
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
      {toolbarSlotTarget === null ? null : createPortal(identity, toolbarSlotTarget)}
      <WorkbenchWorkItemShell
        workflowRail={workflowRail}
        primary={primary}
        context={{
          open: contextOpen,
          onOpenChange: onContextOpenChange,
          content: contextContent,
        }}
      />

      {documentMaterialSelected ? null : <DocumentationGitReview projection={documentationGit} />}

      <WorkbenchConfirmation
        kind="safety"
        open={independentPredecessor !== null}
        title="Start an independent attempt?"
        description="The previous attempt remains in history. The new attempt uses current instruction and model selection rather than the previous attempt’s binding."
        confirmLabel="Start independent attempt"
        pending={start.isPending}
        onOpenChange={(open) => {
          if (!open) setIndependentPredecessor(null);
        }}
        onConfirm={() => {
          if (independentReady && independentPredecessor !== null) {
            start.reset();
            start.mutate(independentPredecessor);
          } else setIndependentPredecessor(null);
        }}
      />
      <WorkbenchConfirmation
        kind="safety"
        open={confirmArchive !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmArchive(null);
        }}
        title={confirmArchive?.archived === false ? "Restore work item?" : "Archive work item?"}
        description={
          <>
            <strong>{workItem.title}</strong>
            <p>
              {confirmArchive?.archived === false
                ? "Restore this WorkItem to the active queue. Its lifecycle and history are unchanged."
                : "Archive this WorkItem from the active queue. Its source, lifecycle documents, Runs, evidence, approvals and history remain intact."}
            </p>
          </>
        }
        confirmLabel={confirmArchive?.archived === false ? "Restore work item" : "Archive work item"}
        pending={archiveMutation.isPending}
        onConfirm={() => {
          if (!mutationsDisabled && sourceSettlement === null && confirmArchive !== null)
            archiveMutation.mutate(confirmArchive);
        }}
      />

      {archiveMutation.error ? (
        <WorkbenchNotice
          tone="danger"
          title="Work item update failed"
          description={
            archiveMutation.error instanceof Error ? archiveMutation.error.message : String(archiveMutation.error)
          }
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
        title={acceptanceMaterial !== null ? "Discard unsaved review form?" : "Discard unsaved Markdown?"}
        description={
          "Switching to " +
          pendingMaterialLabel +
          " would discard the current unsaved " +
          (acceptanceMaterial !== null ? "review form." : "Markdown buffer.")
        }
        confirmLabel="Discard unsaved changes"
        pending={false}
        onConfirm={() => {
          const next = pendingSelection;
          const nextReturn = pendingReturnSelection;
          setPendingSelection(null);
          setPendingReturnSelection(null);
          setDirtyState(false);
          if (acceptanceMaterial !== null) setAcceptanceDiscardVersion((value) => value + 1);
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
