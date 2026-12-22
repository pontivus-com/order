import { type UseQueryResult, keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { executionTaskRuns } from "../../src/core/canonical";
import type {
  Approval,
  ArtifactRef,
  CandidateReviewEvent,
  ExecutionTask,
  ExecutionTaskAction,
  ExecutionTaskId,
  ReconcileWorkItemAuthority,
  Run,
  RunEvent,
  RunId,
  ValidationStage,
  WorkItem,
} from "../../src/core/contracts.ts";
import { executionTaskActionIsAdmitted } from "../../src/core/execution";
import {
  deriveExecutionTaskStates,
  type ExecutionOwner,
  type ExecutionTaskStateTag,
  terminalExecutionFailureEvent,
  type ValidationBoundary,
} from "../../src/core/workflow-observation";
import { EvidenceViewer } from "./EvidenceViewer.tsx";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchAttention } from "./primitives/WorkbenchAttention.tsx";
import { WorkbenchDisclosure } from "./primitives/WorkbenchDisclosure.tsx";
import { type WorkbenchFact, WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchMasterDetail } from "./primitives/WorkbenchMasterDetail.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchResourceList } from "./primitives/WorkbenchResourceList.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { WorkbenchSectionHeader } from "./primitives/WorkbenchSectionHeader.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { WorkbenchSurface } from "./primitives/WorkbenchSurface.tsx";
import { WorkbenchTable } from "./primitives/WorkbenchTable.tsx";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";
import { RunEventTimeline } from "./RunEventTimeline.tsx";
import { type ActivityTimelineViewState, runEventDisposition, runEventPresentation } from "./run-event-presentation.ts";
import type { SubmittedSaveIdentity } from "./useWorkItemCommands.ts";
import {
  connectivityNoticeRequired,
  type EvidenceSelection,
  executionQaSubmissionEvents,
  executionTaskStateLabel,
  executionTaskStateTone,
  lifecycleArtifactLabel,
  type RunEventDetailSelection,
  retainedRefreshFailureCount,
  runIsActive,
  runRoleLabel,
  runStatusLabel,
  runTerminalClassificationLabel,
  type WorkflowMaterial,
} from "./workbench-presentation.ts";

const validationStages: readonly ValidationStage[] = ["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7"];

const validationBoundaryLabel = (boundary: ValidationBoundary | null, scope: "Current" | "Recorded"): string =>
  boundary === null
    ? `${scope} boundary: updating`
    : boundary.tag === "FAILED_AT"
      ? `${scope} boundary: failed at ${boundary.stage}`
      : boundary.tag === "PASSED_THROUGH"
        ? `${scope} boundary: passed through ${boundary.stage}`
        : boundary.tag === "COMPLETE"
          ? `${scope} boundary: complete`
          : `${scope} boundary: not started`;

const taskIdentityFacts = (task: ExecutionTask, currentApprovalId: string | null, run: Run | null) => [
  {
    id: "approval-identity",
    label: "Approval",
    value: `${task.approvalId} · ${task.approvalId === currentApprovalId ? "current" : "historical"}`,
  },
  { id: "task-identity", label: "Task", value: task.id },
  { id: "run-identity", label: "Run", value: run?.id ?? "No attempt selected" },
];

// Read-only operation facts for the selected attempt. The step-1 presentation
// owner supplies the requesting role, operation id, class/outcome and bounded
// evidence identity; this layer only selects admitted chronology events. It
// makes no admission, retry or success decision and adds no control.
const attemptOperationFacts = (run: Run, events: readonly RunEvent[]): readonly WorkbenchFact[] =>
  events
    .filter(
      (event) =>
        event.runId === run.id &&
        (event.event.tag === "OPERATION_REQUESTED" || event.event.tag === "OPERATION_RESULT") &&
        runEventDisposition(event, run.role).plane === "CHRONOLOGY",
    )
    .map((event) => {
      const presentation = runEventPresentation(event, run.role, events, run);
      return {
        id: event.id,
        label: presentation.label,
        value: [presentation.subject, presentation.detail].filter(Boolean).join(" — "),
      };
    });

const taskStateToneFor = (
  tag: ExecutionTaskStateTag | undefined,
): "neutral" | "info" | "success" | "warning" | "danger" =>
  tag === undefined ? "neutral" : executionTaskStateTone(tag);

const taskStateLabelFor = (tag: ExecutionTaskStateTag | undefined): string =>
  tag === undefined ? "Updating" : executionTaskStateLabel(tag);

const runTone = (run: Run): "danger" | "warning" | "success" | "info" | "neutral" =>
  run.status === "FAILED" || run.status === "BLOCKED"
    ? "danger"
    : run.status === "WAITING_FOR_INPUT"
      ? "warning"
      : run.status === "COMPLETED"
        ? "success"
        : run.status === "RUNNING"
          ? "info"
          : "neutral";

const latestValidationEvent = (events: readonly RunEvent[], stage: ValidationStage): RunEvent | null =>
  events.reduce<RunEvent | null>(
    (latest, event) =>
      (event.event.tag === "VALIDATION_PASSED" || event.event.tag === "VALIDATION_FAILED") &&
      event.event.stage === stage &&
      (latest === null || event.sequence > latest.sequence)
        ? event
        : latest,
    null,
  );

const validationRows = (events: readonly RunEvent[], stages: readonly ValidationStage[]) =>
  stages.map((stage) => {
    const event = latestValidationEvent(events, stage);
    const passed = event?.event.tag === "VALIDATION_PASSED";
    const failed = event?.event.tag === "VALIDATION_FAILED";
    return {
      id: stage,
      testId: `validation-stage-${stage}`,
      cells: {
        stage: <code>{stage}</code>,
        state: (
          <WorkbenchStatus
            tone={passed ? "success" : failed ? "danger" : "neutral"}
            label={passed ? "Passed" : failed ? "Failed" : "Not recorded"}
          />
        ),
        result:
          failed && event.event.tag === "VALIDATION_FAILED" ? event.event.summary : passed ? "Validation passed." : "—",
      },
    };
  });

const ValidationSummary = ({
  events,
  active,
  pending,
  failed,
}: Readonly<{
  events: readonly RunEvent[];
  active: boolean;
  pending: boolean;
  failed: boolean;
}>) => {
  const recordedStages = validationStages.filter((stage) => latestValidationEvent(events, stage) !== null);

  return (
    <div data-testid="validation-matrix">
      <WorkbenchSection
        title="Validation for selected attempt"
        description="Results recorded by this attempt."
        content={
          pending ? (
            <WorkbenchState kind="loading" title="Loading validation evidence…" />
          ) : failed ? (
            <WorkbenchState kind="error" title="Validation evidence unavailable" />
          ) : recordedStages.length === 0 ? (
            <WorkbenchState
              kind={active ? "pending" : "empty"}
              title={active ? "Awaiting validation evidence for this attempt" : "No validation results in this attempt"}
              description="Inspect other recorded attempts for their own validation evidence."
            />
          ) : (
            <>
              <WorkbenchTable
                label="Recorded validation"
                columns={[
                  { key: "stage", label: "Stage" },
                  { key: "state", label: "State" },
                  { key: "result", label: "Result" },
                ]}
                rows={validationRows(events, recordedStages)}
              />
              {recordedStages.length < validationStages.length ? (
                <WorkbenchDisclosure
                  label="Complete validation matrix"
                  content={
                    <WorkbenchTable
                      label="Complete validation matrix"
                      columns={[
                        { key: "stage", label: "Stage" },
                        { key: "state", label: "State" },
                        { key: "result", label: "Result" },
                      ]}
                      rows={validationRows(events, validationStages)}
                    />
                  }
                />
              ) : null}
            </>
          )
        }
      />
    </div>
  );
};

const contractResources = (items: readonly string[]) => (
  <WorkbenchResourceList items={items.map((item, index) => ({ id: `${index}-${item}`, label: item }))} empty="None" />
);

const TaskContract = ({ task }: Readonly<{ task: ExecutionTask }>) => (
  <WorkbenchSection
    title="Signed task contract"
    content={
      <>
        <WorkbenchFacts
          label="Authorized scope"
          items={[{ id: "scope", label: "Authorized scope", value: contractResources(task.scope), emphasis: "strong" }]}
        />
        <WorkbenchDisclosure
          label="Signed task details"
          content={
            <WorkbenchFacts
              label="Signed task contract"
              items={[
                { id: "exclusions", label: "Exclusions", value: contractResources(task.exclusions) },
                { id: "acceptance", label: "Acceptance", value: contractResources(task.acceptanceRefs) },
                { id: "authority", label: "Authority", value: contractResources(task.authorityRefs) },
                { id: "concerns", label: "Concerns", value: contractResources(task.concernIds) },
                { id: "gates", label: "Gates", value: contractResources(task.gateIds) },
                { id: "dependencies", label: "Dependencies", value: contractResources(task.dependsOn) },
                { id: "forecast", label: "Change surface forecast", value: contractResources(task.changeSurface) },
              ]}
            />
          }
        />
      </>
    }
  />
);

export const ExecutionWorkspace = ({
  workItem,
  material,
  tasks,
  approvals,
  selectedApprovalId,
  currentApprovalId,
  displayedCurrentApprovalId,
  runningActionObservations,
  confirmedRunningTaskIds,
  runs,
  runEvents,
  artifacts,
  statePending,
  stateError,
  executionOwner,
  validationBoundary,
  mutationsDisabled = false,
  onSelectMaterial,
  onOpenEvidence,
  onOpenEventDetail,
  timelineView,
  onTimelineViewChange,
  onReturnFromEvidence,
  onReturnToAcceptance,
  reviewEvents = [],
  onOpenFinding,
  onMutationError,
}: Readonly<{
  workItem: WorkItem;
  material: WorkflowMaterial;
  tasks: readonly ExecutionTask[];
  approvals: readonly Approval[];
  selectedApprovalId: Approval["id"] | null;
  currentApprovalId: Approval["id"] | null;
  displayedCurrentApprovalId: Approval["id"] | null;
  confirmedRunningTaskIds: ReadonlySet<ExecutionTaskId>;
  runningActionObservations: ReadonlyMap<ExecutionTaskId, UseQueryResult<ExecutionTask>>;
  runs: readonly Run[];
  runEvents: readonly RunEvent[];
  artifacts: readonly ArtifactRef[];
  statePending: boolean;
  stateError: unknown;
  executionOwner: ExecutionOwner;
  validationBoundary: ValidationBoundary | null;
  mutationsDisabled?: boolean;
  onSelectMaterial: (material: WorkflowMaterial) => void;
  onOpenEvidence: (selection: EvidenceSelection) => void;
  onOpenEventDetail?: (selection: RunEventDetailSelection) => void;
  timelineView: ActivityTimelineViewState | null;
  onTimelineViewChange: (next: ActivityTimelineViewState) => void;
  onReturnFromEvidence: () => void;
  onReturnToAcceptance?: () => void;
  reviewEvents?: readonly CandidateReviewEvent[];
  onOpenFinding?: (entry: CandidateReviewEvent) => void;
  onMutationError?: (error: unknown, settled?: boolean, submission?: SubmittedSaveIdentity) => void;
}>) => {
  const queryClient = useQueryClient();

  // Current attention and commands follow the canonical execution owner;
  // task and attempt selection only changes the inspected detail.
  const currentOwnerTask =
    executionOwner.tag === "NONE" ? null : (tasks.find((task) => task.id === executionOwner.taskId) ?? null);
  const taskStates = deriveExecutionTaskStates(tasks, runs);
  const stateByTaskId = new Map(taskStates.map((state) => [state.taskId, state] as const));

  const materialTask =
    material.kind === "EXECUTION_TASK" ? (tasks.find((task) => task.id === material.taskId) ?? null) : null;
  const selectedTask =
    material.kind === "EXECUTION_TASK" && material.taskId !== null
      ? materialTask
      : (materialTask ?? currentOwnerTask ?? tasks[0] ?? null);
  const selectedState = selectedTask === null ? null : (stateByTaskId.get(selectedTask.id) ?? null);
  const taskRuns = selectedTask === null ? [] : executionTaskRuns(selectedTask.id, runs);
  const latestSelectedTaskRun = taskRuns.at(-1) ?? null;
  const activeTaskRun = taskRuns.find((run) => runIsActive(run)) ?? null;
  const materialRun =
    material.kind === "EXECUTION_TASK" ? (taskRuns.find((run) => run.id === material.runId) ?? null) : null;
  const selectedRun =
    material.kind === "EXECUTION_TASK" && material.runId !== null
      ? materialRun
      : (materialRun ?? activeTaskRun ?? latestSelectedTaskRun ?? null);
  const attentionTask = currentOwnerTask;
  const attentionState = attentionTask === null ? null : (stateByTaskId.get(attentionTask.id) ?? null);
  const attentionRuns = attentionTask === null ? [] : executionTaskRuns(attentionTask.id, runs);
  const latestAttentionRun = attentionRuns.at(-1) ?? null;
  const activeAttentionRun = attentionRuns.find((run) => runIsActive(run)) ?? null;

  const selectedRunIdRef = useRef<RunId | null>(selectedRun?.id ?? null);
  selectedRunIdRef.current = selectedRun?.id ?? null;

  useEffect(() => {
    if (
      statePending ||
      stateError !== null ||
      selectedTask === null ||
      material.kind === "EVIDENCE" ||
      (material.kind === "EXECUTION_TASK" && material.runId !== null && selectedRun === null)
    )
      return;
    const next: WorkflowMaterial = {
      kind: "EXECUTION_TASK",
      approvalId: selectedTask.approvalId,
      taskId: selectedTask.id,
      runId: selectedRun?.id ?? null,
    };
    if (
      material.kind !== "EXECUTION_TASK" ||
      material.approvalId !== next.approvalId ||
      material.taskId !== next.taskId ||
      material.runId !== next.runId
    ) {
      onSelectMaterial(next);
    }
  }, [material, onSelectMaterial, selectedRun, selectedTask, statePending, stateError]);

  const eventKey = workbenchQueryKeys.runEvents(selectedRun?.id ?? null);
  const eventsQuery = useQuery({
    queryKey: eventKey,
    queryFn: async () => {
      if (selectedRun === null) return [];
      const requestedRunId = selectedRun.id;
      const current = queryClient.getQueryData<readonly RunEvent[]>(eventKey) ?? [];
      const after = current.at(-1)?.sequence ?? 0;
      const next = await api.listRunEvents(requestedRunId, after);
      // Ignore an in-flight poll for a Run that is no longer selected.
      if (selectedRunIdRef.current !== requestedRunId) return current;
      return after === 0 ? next : [...current, ...next];
    },
    enabled: selectedRun !== null,
    refetchInterval: selectedRun !== null && runIsActive(selectedRun) ? 1000 : false,
  });
  const events = eventsQuery.data ?? [];
  const operationFacts = selectedRun === null ? [] : attemptOperationFacts(selectedRun, events);

  const invalidate = (): Promise<void> => invalidateWorkbenchMutation(queryClient, workItem.id);
  // Interpret a classified failure only after this operation's canonical
  // re-read has settled; a premature error is never authority evidence.
  const reportError = async (error: unknown): Promise<void> => {
    await invalidate();
    onMutationError?.(error, true);
  };

  const cancel = useMutation({
    mutationFn: (runId: RunId) => {
      if (!canCancel || activeAttentionRun?.id !== runId) throw new TypeError("current task Cancel is not admitted");
      return api.cancelRun(runId);
    },
    onSuccess: invalidate,
    onError: (error, runId) => {
      if (runs.find((run) => run.id === runId)?.executionTaskId !== attentionTask?.id) return;
      void reportError(error);
    },
  });
  const resume = useMutation({
    mutationFn: (taskId: ExecutionTaskId) => {
      if (
        !canResume ||
        attentionTask?.id !== taskId ||
        currentApprovalId === null ||
        latestAttentionRun === null ||
        latestAttentionRun.executionTaskId !== taskId
      ) {
        throw new TypeError("exact Resume predecessor required");
      }
      return api.resumeExecutionTask(workItem.id, taskId, currentApprovalId, latestAttentionRun.id);
    },
    onSuccess: invalidate,
    onError: (error, taskId) => {
      if (attentionTask?.id !== taskId) return;
      void reportError(error);
    },
  });

  const observationReady =
    workItem.stage === "EXECUTION" &&
    currentApprovalId !== null &&
    selectedApprovalId === currentApprovalId &&
    attentionTask?.approvalId === currentApprovalId &&
    !statePending &&
    stateError === null;
  // Signed tasks are admitted by the scheduler automatically. There is no
  // browser Start action; only genuine blocked-task Resume remains a human
  // recovery route.
  const actionKind: ExecutionTaskAction | null =
    !observationReady || attentionTask === null
      ? null
      : executionTaskActionIsAdmitted(
            workItem,
            attentionTask,
            "RESUME",
            latestAttentionRun,
            activeAttentionRun !== null,
          )
        ? "RESUME"
        : null;
  const sequence = runEvents.reduce(
    (latest, event) => (event.runId === latestAttentionRun?.id ? Math.max(latest, event.sequence) : latest),
    0,
  );
  // The key embeds the 1s-polled Run-event sequence. Retain the last successful
  // admission for presentation while the exact next sequence is observed; the
  // mutationFn recheck and the daemon remain the authority for every command.
  const currentEligibility = useQuery({
    queryKey: workbenchQueryKeys.taskAction(
      workItem.id,
      attentionTask,
      actionKind,
      latestAttentionRun?.id ?? null,
      sequence,
    ),
    queryFn: () => {
      if (attentionTask === null || actionKind === null) throw new TypeError("exact task action required");
      return api.observeExecutionTaskActionEligibility(
        workItem.id,
        attentionTask,
        actionKind,
        latestAttentionRun?.id ?? null,
        sequence,
      );
    },
    enabled: actionKind !== null && !mutationsDisabled,
    retry: false,
    placeholderData: keepPreviousData,
  });
  const exhaustedEligibility = useQuery({
    queryKey: workbenchQueryKeys.taskAction(
      workItem.id,
      attentionTask,
      "RETURN_EXHAUSTED",
      latestAttentionRun?.id ?? null,
      sequence,
    ),
    queryFn: () => {
      if (attentionTask === null || latestAttentionRun === null)
        throw new TypeError("exact exhausted predecessor required");
      return api.observeExecutionTaskActionEligibility(
        workItem.id,
        attentionTask,
        "RETURN_EXHAUSTED",
        latestAttentionRun.id,
        sequence,
      );
    },
    enabled:
      observationReady &&
      !mutationsDisabled &&
      attentionTask !== null &&
      executionTaskActionIsAdmitted(
        workItem,
        attentionTask,
        "RETURN_EXHAUSTED",
        latestAttentionRun,
        activeAttentionRun !== null,
      ),
    retry: false,
    placeholderData: keepPreviousData,
  });
  const returnExhausted = useMutation({
    mutationFn: (command: Extract<ReconcileWorkItemAuthority, { reason: "RECOVERY_BUDGET_EXHAUSTED" }>) => {
      if (!canReturnExhausted) throw new TypeError("current exhausted return is not admitted");
      return api.reconcileWorkItemAuthority(workItem.id, command);
    },
    onSuccess: invalidate,
    onError: reportError,
  });
  const runningEligibility = attentionTask === null ? undefined : runningActionObservations.get(attentionTask.id);
  const refreshDegraded = connectivityNoticeRequired(
    retainedRefreshFailureCount(
      eventsQuery,
      currentEligibility,
      exhaustedEligibility,
      ...[...runningActionObservations.values()],
    ),
  );
  // isFetching only drives loading indicators. Successful observations stay
  // mounted across background refetch so controls and their labels do not
  // appear and disappear on the polling interval.
  // Only a fresh observation of the exact current sequence authorizes a
  // command. Retained (placeholder) eligibility stays inspectable but can
  // never authorize Cancel, Resume or the exhausted return.
  const admitted =
    observationReady && !mutationsDisabled && currentEligibility.isSuccess && !currentEligibility.isPlaceholderData;
  const canResume = admitted && actionKind === "RESUME";
  const canCancel =
    observationReady &&
    !mutationsDisabled &&
    attentionTask !== null &&
    executionTaskActionIsAdmitted(workItem, attentionTask, "CANCEL", latestAttentionRun, activeAttentionRun !== null) &&
    runningEligibility?.isSuccess === true &&
    !runningEligibility?.isPlaceholderData;
  const canReturnExhausted =
    observationReady &&
    !mutationsDisabled &&
    attentionTask !== null &&
    executionTaskActionIsAdmitted(
      workItem,
      attentionTask,
      "RETURN_EXHAUSTED",
      latestAttentionRun,
      activeAttentionRun !== null,
    ) &&
    exhaustedEligibility.isSuccess &&
    !exhaustedEligibility.isPlaceholderData;
  // Retain only the action label for this exact Approval/task/attempt. No
  // cached eligibility enters a command predicate or mutation.
  const labelIdentity =
    attentionTask === null || latestAttentionRun === null
      ? null
      : JSON.stringify([
          selectedApprovalId,
          attentionTask.id,
          attentionTask.state,
          latestAttentionRun.id,
          latestAttentionRun.status,
        ]);
  const lastAction = useRef<{ identity: string; kind: ExecutionTaskAction } | null>(null);
  const authorized = canCancel ? "CANCEL" : canResume ? "RESUME" : canReturnExhausted ? "RETURN_EXHAUSTED" : null;
  if (labelIdentity === null || labelIdentity !== lastAction.current?.identity) lastAction.current = null;
  if (authorized !== null && labelIdentity !== null) lastAction.current = { identity: labelIdentity, kind: authorized };
  const presentCancel = lastAction.current?.kind === "CANCEL";
  const presentResume = lastAction.current?.kind === "RESUME";
  const presentReturnExhausted = lastAction.current?.kind === "RETURN_EXHAUSTED";
  const eligibilityError =
    (observationReady && attentionState?.tag === "RUNNING_WITH_ACTIVE_RUN") ||
    (observationReady && attentionState?.tag === "RUNNING_BETWEEN_ROLES")
      ? (runningEligibility?.error ?? null)
      : actionKind !== null
        ? currentEligibility.error
        : null;
  // Only cold absence or a genuine error resolves as pending. A retained
  // admission keeps its control and label mounted across the sequence poll;
  // isFetching is reserved for explicit loading indicators.
  const eligibilityPending =
    observationReady &&
    (actionKind !== null
      ? currentEligibility.data === undefined && (currentEligibility.isPending || currentEligibility.isError)
      : attentionTask?.state === "RUNNING" &&
        (runningEligibility === undefined ||
          (runningEligibility.data === undefined && (runningEligibility.isPending || runningEligibility.isError))));

  const currentAction =
    presentCancel && activeAttentionRun !== null ? (
      <WorkbenchAction
        label={`Cancel attempt ${activeAttentionRun.attempt}`}
        tone="destructive"
        loading={cancel.isPending && cancel.variables === activeAttentionRun.id}
        disabled={!canCancel || (cancel.isPending && cancel.variables === activeAttentionRun.id)}
        onClick={() => cancel.mutate(activeAttentionRun.id)}
      />
    ) : presentResume && attentionTask !== null ? (
      <WorkbenchAction
        label="Resume resolved blocker for current task"
        tone="primary"
        loading={resume.isPending && resume.variables === attentionTask.id}
        disabled={!canResume || (resume.isPending && resume.variables === attentionTask.id)}
        onClick={() => resume.mutate(attentionTask.id)}
      />
    ) : presentReturnExhausted && attentionTask !== null && latestAttentionRun !== null ? (
      <WorkbenchAction
        label="Return to PLAN — recovery budget exhausted"
        tone="primary"
        loading={returnExhausted.isPending}
        disabled={!canReturnExhausted || returnExhausted.isPending}
        onClick={() =>
          returnExhausted.mutate({
            reason: "RECOVERY_BUDGET_EXHAUSTED",
            expectedApprovalId: attentionTask.approvalId,
            executionTaskId: attentionTask.id,
            expectedRunId: latestAttentionRun.id,
          })
        }
      />
    ) : undefined;

  const mutationError =
    cancel.error !== null && runs.find((run) => run.id === cancel.variables)?.executionTaskId === attentionTask?.id
      ? cancel.error
      : resume.error !== null && resume.variables === attentionTask?.id
        ? resume.error
        : returnExhausted.error !== null && returnExhausted.variables?.executionTaskId === attentionTask?.id
          ? returnExhausted.error
          : null;
  const continuationFailure =
    attentionTask?.state === "BLOCKED" && latestAttentionRun !== null
      ? (runEvents.findLast(
          (event) => event.runId === latestAttentionRun.id && event.event.tag === "EXECUTION_CONTINUATION_FAILED",
        ) ?? null)
      : null;
  const ownerFailure =
    continuationFailure ??
    (latestAttentionRun === null ? null : terminalExecutionFailureEvent(latestAttentionRun, runEvents));
  const blockerReason =
    ownerFailure !== null
      ? runEventPresentation(ownerFailure).detail
      : latestAttentionRun === null
        ? "The current task is blocked."
        : runTerminalClassificationLabel(latestAttentionRun.terminalClassification);
  const attention =
    mutationError !== null ? (
      <WorkbenchAttention
        title="Implementation action failed"
        description={mutationError instanceof Error ? mutationError.message : String(mutationError)}
        action={currentAction}
      />
    ) : attentionState?.tag === "BLOCKED" ? (
      <WorkbenchAttention
        title={attentionTask === null ? "Implementation is blocked" : `${attentionTask.objective} is blocked`}
        description={
          blockerReason +
          (presentReturnExhausted
            ? " Return to PLAN to address the exhausted recovery budget."
            : eligibilityError instanceof Error
              ? ` ${eligibilityError.message}`
              : eligibilityPending
                ? " Checking current recovery prerequisites."
                : " Resolve this blocker before resuming the current task.")
        }
        action={currentAction}
      />
    ) : currentAction === undefined && eligibilityError !== null ? (
      <WorkbenchAttention
        title="Current task action unavailable"
        description={eligibilityError instanceof Error ? eligibilityError.message : String(eligibilityError)}
      />
    ) : currentAction === undefined && eligibilityPending ? (
      <WorkbenchAttention title="Checking current task admission" />
    ) : observationReady &&
      attentionState?.tag === "RUNNING_BETWEEN_ROLES" &&
      runningEligibility?.isSuccess === true ? (
      <WorkbenchAttention
        title="Continuation eligible"
        description="Awaiting coordinator admission of the exact successor."
      />
    ) : currentAction === undefined ? undefined : (
      <WorkbenchAttention
        title={presentCancel ? "Current task attempt is active" : "Current task action available"}
        description={
          attentionTask === null
            ? undefined
            : presentCancel
              ? `${attentionTask.objective} — cancel the exact active attempt.`
              : attentionTask.objective
        }
        action={currentAction}
      />
    );

  const master = {
    label: "Approved tasks",
    items: tasks.flatMap((task) => {
      const selected = task.id === selectedTask?.id;
      const taskItem = {
        id: task.id,
        label: task.objective,
        detail: selected && taskRuns.length === 0 ? "No attempts yet" : undefined,
        state: (
          <WorkbenchStatus
            tone={taskStateToneFor(stateByTaskId.get(task.id)?.tag)}
            label={
              (currentOwnerTask?.id === task.id ? "Current · " : "") +
              (task.state === "RUNNING" &&
              task.approvalId === displayedCurrentApprovalId &&
              !confirmedRunningTaskIds.has(task.id)
                ? "Started · ownership unconfirmed"
                : taskStateLabelFor(stateByTaskId.get(task.id)?.tag))
            }
          />
        ),
        selected: selected && selectedRun === null,
        containsSelection: selected,
        onSelect: () =>
          onSelectMaterial({
            kind: "EXECUTION_TASK",
            approvalId: task.approvalId,
            taskId: task.id,
            runId: executionTaskRuns(task.id, runs).at(-1)?.id ?? null,
          }),
      };
      return [
        taskItem,
        ...(selected
          ? taskRuns.map((run) => ({
              id: run.id,
              parentId: task.id,
              label: `${runRoleLabel(run.role)} · Attempt ${run.attempt}`,
              detail: new Date(run.startedAt).toLocaleString(),
              state: <WorkbenchStatus tone={runTone(run)} label={runStatusLabel(run.status)} />,
              selected: run.id === selectedRun?.id,
              onSelect: () =>
                onSelectMaterial({
                  kind: "EXECUTION_TASK",
                  approvalId: task.approvalId,
                  taskId: task.id,
                  runId: run.id,
                }),
            }))
          : []),
      ];
    }),
  };

  const selectedBoundary: ValidationBoundary | null =
    selectedTask === null
      ? null
      : currentOwnerTask?.id === selectedTask.id
        ? validationBoundary
        : selectedTask.state === "CANDIDATE_DONE" || selectedTask.state === "ALREADY_SATISFIED"
          ? { tag: "COMPLETE" }
          : { tag: "NONE" };

  const detail =
    stateError !== null && selectedTask === null ? (
      <WorkbenchState
        kind="error"
        title="Implementation state unavailable"
        description={stateError instanceof Error ? stateError.message : String(stateError)}
      />
    ) : statePending && selectedTask === null ? (
      <WorkbenchState kind="loading" title="Loading implementation state…" />
    ) : selectedTask === null ? (
      material.kind === "EXECUTION_TASK" && material.taskId !== null ? (
        <WorkbenchState kind="error" title="Exact selected task unavailable" />
      ) : (
        <WorkbenchState kind="empty" title="No implementation tasks materialized" />
      )
    ) : material.kind === "EXECUTION_TASK" && material.runId !== null && selectedRun === null ? (
      <WorkbenchState kind="error" title="Exact selected attempt unavailable" />
    ) : (
      <section className="order-implementation-detail" data-testid="execution-task-detail">
        <WorkbenchSectionHeader
          title="Implementation"
          description="Approved implementation task"
          action={
            <WorkbenchStatus
              tone={taskStateToneFor(selectedState?.tag)}
              label={taskStateLabelFor(selectedState?.tag)}
            />
          }
        />
        <WorkbenchFacts
          label="Task overview"
          items={[
            ...taskIdentityFacts(selectedTask, displayedCurrentApprovalId, selectedRun),
            { id: "objective", label: "Objective", value: selectedTask.objective, emphasis: "strong" },
            {
              id: "attempt",
              label: "Current attempt",
              value:
                activeTaskRun === null
                  ? "No active Run"
                  : runRoleLabel(activeTaskRun.role) +
                    " · Attempt " +
                    activeTaskRun.attempt +
                    " · " +
                    runStatusLabel(activeTaskRun.status),
            },
            {
              id: "boundary",
              label: "Task validation boundary",
              value:
                selectedRun === null &&
                (selectedBoundary?.tag === "NONE" || (selectedBoundary === null && selectedTask.state === "TODO"))
                  ? "Not started"
                  : validationBoundaryLabel(
                      selectedBoundary,
                      currentOwnerTask?.id === selectedTask.id ? "Current" : "Recorded",
                    ),
            },
          ]}
        />

        <TaskContract task={selectedTask} />

        {selectedRun === null ? (
          <WorkbenchSection title="Chronology" description="No attempt events recorded." content={null} />
        ) : null}

        {selectedRun === null ? null : (
          <WorkbenchSection
            title="Attempt detail"
            content={
              <>
                <div data-testid="selected-run-header">
                  <WorkbenchSectionHeader
                    title={`${runRoleLabel(selectedRun.role)} · Attempt ${selectedRun.attempt}`}
                    description={
                      new Date(selectedRun.startedAt).toLocaleString() +
                      (selectedRun.endedAt === null ? "" : ` — ${new Date(selectedRun.endedAt).toLocaleString()}`)
                    }
                    action={<WorkbenchStatus tone={runTone(selectedRun)} label={runStatusLabel(selectedRun.status)} />}
                  />
                </div>

                <ValidationSummary
                  events={events}
                  active={runIsActive(selectedRun)}
                  pending={eventsQuery.data === undefined && eventsQuery.isPending}
                  failed={eventsQuery.data === undefined && eventsQuery.isError}
                />

                {operationFacts.length === 0 ? null : (
                  <WorkbenchFacts label="Recorded operations" items={operationFacts} />
                )}

                {refreshDegraded ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Attempt observation is being retried"
                    description="The last coherent chronology and current action remain available. Commands needing current proof stay disabled."
                  />
                ) : null}
                {eventsQuery.data === undefined && eventsQuery.isPending ? (
                  <WorkbenchState kind="loading" title="Loading attempt chronology…" />
                ) : eventsQuery.data === undefined && eventsQuery.isError ? (
                  <WorkbenchState
                    kind="error"
                    title="Attempt chronology unavailable"
                    description={
                      eventsQuery.error instanceof Error ? eventsQuery.error.message : String(eventsQuery.error)
                    }
                  />
                ) : events.length === 0 ? (
                  <WorkbenchState kind="empty" title="No persisted attempt events" />
                ) : (
                  <RunEventTimeline
                    run={selectedRun}
                    events={events}
                    onOpenEvidence={onOpenEvidence}
                    onOpenEventDetail={onOpenEventDetail}
                    timelineView={timelineView}
                    onTimelineViewChange={onTimelineViewChange}
                  />
                )}
              </>
            }
          />
        )}

        {selectedTask === null || selectedRun === null
          ? null
          : (() => {
              try {
                const submitted = executionQaSubmissionEvents(selectedTask, selectedRun, runs, runEvents, reviewEvents);
                if (submitted === null) return null;
                const review = events.find(
                  (value) => value.event.tag === "REVIEW_PASSED" || value.event.tag === "REVIEW_FAILED",
                );
                const assessments =
                  review?.event.tag === "REVIEW_PASSED" || review?.event.tag === "REVIEW_FAILED"
                    ? (review.event.qaAssessments ?? [])
                    : [];
                return (
                  <WorkbenchSection
                    title="QA findings"
                    content={
                      <WorkbenchResourceList
                        items={submitted.flatMap((entry) => {
                          if (entry.event.tag !== "REPORT") return [];
                          const assessment = assessments.find((value) => value.findingId === entry.id);
                          return [
                            {
                              id: entry.id,
                              label: entry.event.observed,
                              detail: assessment?.rationale ?? "Submitted for independent review",
                              action:
                                onOpenFinding === undefined ? undefined : (
                                  <WorkbenchAction label="Inspect finding" onClick={() => onOpenFinding(entry)} />
                                ),
                            },
                          ];
                        })}
                      />
                    }
                  />
                );
              } catch {
                return (
                  <WorkbenchSection
                    title="QA findings"
                    content={<WorkbenchState kind="error" title="Exact submission history unavailable" />}
                  />
                );
              }
            })()}
        <WorkbenchSection
          title="Evidence and governed material"
          content={
            artifacts.length === 0 ? (
              <WorkbenchState kind="empty" title="No governed implementation material" />
            ) : (
              <WorkbenchResourceList
                items={artifacts.map((artifact) => {
                  const label = lifecycleArtifactLabel(artifact.role);
                  return {
                    id: artifact.id,
                    label,
                    detail: "Read-only governed implementation material",
                    action: (
                      <WorkbenchAction
                        label={`Open ${label}`}
                        tone="secondary"
                        onClick={() =>
                          onOpenEvidence({
                            kind: "ARTIFACT",
                            artifactId: artifact.id,
                            label: `${label}: ${artifact.repositoryPath}`,
                          })
                        }
                      />
                    ),
                  };
                })}
              />
            )
          }
        />
      </section>
    );

  const primary =
    material.kind === "EVIDENCE" ? (
      <EvidenceViewer selection={material.selection} onBack={onReturnFromEvidence} />
    ) : (
      <WorkbenchSurface attention={attention} material={detail} />
    );

  return (
    <div data-testid="execution-workspace">
      {onReturnToAcceptance === undefined ? null : (
        <WorkbenchAction label="Back to Acceptance" onClick={onReturnToAcceptance} />
      )}
      {approvals.length > 1 ? (
        <WorkbenchResourceList
          label="Approval history"
          items={approvals.map((approval) => ({
            id: approval.id,
            label:
              approval.id === displayedCurrentApprovalId
                ? "Current Approval"
                : `Approved ${new Date(approval.approvedAt).toLocaleString()}`,
            detail: approval.id === selectedApprovalId ? "Selected Approval" : undefined,
            action:
              approval.id === selectedApprovalId ? undefined : (
                <WorkbenchAction
                  label="View implementation"
                  onClick={() =>
                    onSelectMaterial({ kind: "EXECUTION_TASK", approvalId: approval.id, taskId: null, runId: null })
                  }
                />
              ),
          }))}
        />
      ) : null}
      <WorkbenchMasterDetail master={master} detail={primary} />
    </div>
  );
};
