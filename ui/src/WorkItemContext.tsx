import { useQueries, useQuery } from "@tanstack/react-query";
import { candidateFindingDispositions, reconstructCandidateRounds } from "../../src/core/candidate-verification";
import { isProviderTurnTrigger } from "../../src/core/canonical.ts";
import type { WorkItem } from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { readExactEvidence, validateTurnEvidence } from "./instruction-evidence.ts";
import {
  instructionBindingPath,
  instructionPromptId,
  instructionPromptIds,
  isHistoricalRunProvenance,
  modelOriginLabel,
  modelRefLabel,
  parseCurrentBindingReference,
  parsePreparedRequestEvidence,
  parseProviderSubmissionEvidence,
  providerSubmissionLabel,
  readTurnModelSelection,
  retainedRunPresentation,
  runInstructionEvidence,
} from "./instruction-presentation.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchContextPanel } from "./primitives/WorkbenchContextPanel.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { eventEvidence } from "./run-event-presentation.ts";
import { useSignoffPackageObservation } from "./useWorkItemObservation.ts";
import {
  type ContextDocumentIdentity,
  type EvidenceSelection,
  resolveAcceptanceSelection,
  resolveContextArtifact,
  runRoleLabel,
  runStatusLabel,
  selectedContextArtifactId,
  type WorkflowMaterial,
  workflowMaterialLabel,
  workflowMaterialRunId,
  workflowPresentation,
} from "./workbench-presentation.ts";

export const WorkItemContext = ({
  workItem,
  selectedStep,
  selectedMaterial,
  selectedDocument,
  onClose,
  onOpenEvidence,
}: Readonly<{
  workItem: WorkItem;
  selectedStep: WorkItem["stage"] | null;
  selectedMaterial: WorkflowMaterial | null;
  selectedDocument: ContextDocumentIdentity | null;
  onClose: () => void;
  // Supplied by the owning app shell so exact bytes open in the existing,
  // generic EvidenceViewer. Context itself never edits or duplicates a viewer.
  onOpenEvidence?: (selection: EvidenceSelection) => void;
}>) => {
  const step = selectedStep ?? workItem.stage;
  const material: WorkflowMaterial = selectedMaterial ?? { kind: "STEP_STATE" };
  const historicalStep = step !== workItem.stage;
  const acceptanceSelected = material.kind === "ACCEPTANCE_REVIEW";
  const terminalResultSelected = material.kind === "TERMINAL_RESULT" && workItem.stage === "COMPLETE";
  const selectedRunId = workflowMaterialRunId(material);
  const artifactId = selectedContextArtifactId(material, selectedDocument);
  const schemasQuery = useQuery({ queryKey: workbenchQueryKeys.workItemSchemas, queryFn: api.listWorkItemSchemas });
  const runsQuery = useQuery({
    queryKey: workbenchQueryKeys.runs(workItem.id),
    queryFn: () => api.listRuns(workItem.id),
    enabled: selectedRunId !== null || acceptanceSelected,
  });
  const artifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.artifacts(workItem.id),
    queryFn: () => api.listArtifacts(workItem.id),
    enabled: artifactId !== null,
  });
  const proposalRunId = material.kind === "PROPOSAL" ? material.runId : null;
  const proposalEventsQuery = useQuery({
    queryKey: workbenchQueryKeys.runEvents(proposalRunId),
    queryFn: () => (proposalRunId === null ? Promise.resolve([]) : api.listRunEvents(proposalRunId, 0)),
    enabled: proposalRunId !== null,
  });
  const signoffPackageQuery = useSignoffPackageObservation(workItem.id, false);
  const diagnosticsQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemSourceDiagnostics,
    queryFn: api.listWorkItemSourceDiagnostics,
  });
  const diagnostics = (diagnosticsQuery.data ?? []).filter(
    (item) =>
      item.projectId === workItem.projectId && (item.workItemId === workItem.id || item.path === workItem.sourcePath),
  );
  const kind = schemasQuery.data?.find((schema) => schema.schemaId === workItem.schemaId)?.kind ?? workItem.schemaId;
  const selectedRun =
    (runsQuery.data ?? []).find(
      (run) =>
        run.id === selectedRunId &&
        run.workItemId === workItem.id &&
        (material.kind !== "EXECUTION_TASK" || run.executionTaskId === material.taskId),
    ) ?? null;
  const selectedDocumentArtifact = resolveContextArtifact(workItem.id, artifactId, artifactsQuery.data ?? []);
  const sourceSelected = material.kind === "SOURCE_DOCUMENT";
  const selectedDocumentPath = sourceSelected
    ? workItem.sourcePath
    : (selectedDocumentArtifact?.repositoryPath ?? null);
  const selectedDocumentSha256 = sourceSelected
    ? selectedDocument?.artifactId === null && selectedDocument.path === workItem.sourcePath
      ? selectedDocument.sha256
      : workItem.sourceSha256
    : (selectedDocumentArtifact?.sha256 ?? null);
  const selectedProposalEvent =
    material.kind === "PROPOSAL"
      ? ((proposalEventsQuery.data ?? []).find(
          (event) =>
            event.id === material.eventId &&
            event.runId === material.runId &&
            event.event.tag === "ARTIFACT_PROPOSAL_CREATED",
        ) ?? null)
      : null;
  const selectedProposalDisposition =
    material.kind === "PROPOSAL"
      ? ((proposalEventsQuery.data ?? []).find(
          (event) =>
            event.runId === material.runId &&
            event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
            event.event.proposalEventId === material.eventId,
        ) ?? null)
      : null;
  const selectedPackage =
    material.kind === "APPROVAL_PACKAGE" && material.approvalId === undefined && workItem.stage === "AWAITING_SIGNOFF"
      ? signoffPackageQuery.data?.packageHash === material.packageHash
        ? (signoffPackageQuery.data ?? null)
        : null
      : null;
  const approvalsQuery = useQuery({
    queryKey: workbenchQueryKeys.approvals(workItem.id),
    queryFn: () => api.listApprovals(workItem.id),
    enabled: acceptanceSelected || material.kind === "EXECUTION_TASK" || material.kind === "APPROVAL_PACKAGE",
  });
  const finalApprovalQuery = useQuery({
    queryKey: workbenchQueryKeys.currentApproval(workItem.id),
    queryFn: () => api.getCurrentApproval(workItem.id),
    enabled:
      (acceptanceSelected ||
        material.kind === "APPROVAL_PACKAGE" ||
        material.kind === "EXECUTION_TASK" ||
        terminalResultSelected) &&
      (workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE" || workItem.stage === "COMPLETE"),
    retry: false,
  });
  const selectedDocumentIsRelevant = sourceSelected || artifactId !== null;
  const reviewApprovals = acceptanceSelected ? (approvalsQuery.data ?? []) : [];
  const histories = useQueries({
    queries: reviewApprovals.map((approval) => ({
      queryKey: workbenchQueryKeys.qaHistory(workItem.id, approval.id),
      queryFn: () => api.listCandidateReviewEvents(workItem.id, approval.id),
      retry: false,
    })),
  });
  const reviewSelection =
    material.kind === "ACCEPTANCE_REVIEW"
      ? resolveAcceptanceSelection(
          material,
          reviewApprovals,
          histories.flatMap((query) => query.data ?? []),
          finalApprovalQuery.data ?? null,
          workItem.stage === "AWAITING_ACCEPTANCE",
        )
      : null;
  const explicitApprovalId =
    material.kind === "EXECUTION_TASK" || material.kind === "APPROVAL_PACKAGE" ? material.approvalId : undefined;
  const selectedApprovalId =
    reviewSelection?.approval?.id ??
    explicitApprovalId ??
    (terminalResultSelected && finalApprovalQuery.isSuccess ? finalApprovalQuery.data?.id : undefined) ??
    (material.kind === "EXECUTION_TASK" || (material.kind === "APPROVAL_PACKAGE" && material.packageHash === undefined)
      ? finalApprovalQuery.data?.id
      : undefined) ??
    null;
  const selectedApproval = terminalResultSelected
    ? finalApprovalQuery.isSuccess && finalApprovalQuery.data?.workItemId === workItem.id
      ? finalApprovalQuery.data
      : null
    : ((approvalsQuery.data ?? []).find(
        (approval) => approval.id === selectedApprovalId && approval.workItemId === workItem.id,
      ) ?? null);
  const tasksQuery = useQuery({
    queryKey: workbenchQueryKeys.approvalTasks(workItem.id, selectedApprovalId),
    queryFn: () => {
      if (selectedApprovalId === null) throw new TypeError("selected Approval identity required");
      return api.listExecutionTasks(workItem.id, selectedApprovalId);
    },
    enabled:
      selectedApprovalId !== null &&
      (acceptanceSelected ||
        material.kind === "EXECUTION_TASK" ||
        (material.kind === "APPROVAL_PACKAGE" && material.taskId !== undefined)),
  });
  const selectedTask =
    material.kind === "EXECUTION_TASK" || (material.kind === "APPROVAL_PACKAGE" && material.taskId !== undefined)
      ? ((tasksQuery.data ?? []).find(
          (task) => task.id === material.taskId && task.approvalId === selectedApprovalId,
        ) ?? null)
      : null;
  const reviewRuns = acceptanceSelected
    ? (runsQuery.data ?? []).filter((run) => tasksQuery.data?.some((task) => task.id === run.executionTaskId) === true)
    : [];
  const reviewEvents = useQueries({
    queries: reviewRuns.map((run) => ({
      queryKey: workbenchQueryKeys.runEvents(run.id),
      queryFn: () => api.listRunEvents(run.id, 0),
    })),
  });
  const selectedHistory =
    histories[reviewApprovals.findIndex((approval) => approval.id === reviewSelection?.approval?.id)];
  const unresolvedReview = acceptanceSelected && reviewSelection?.approval == null;
  const reviewPending =
    acceptanceSelected &&
    (approvalsQuery.isPending ||
      runsQuery.isPending ||
      (selectedApprovalId !== null && tasksQuery.isPending) ||
      selectedHistory?.isPending === true ||
      (unresolvedReview &&
        (workItem.stage === "AWAITING_ACCEPTANCE"
          ? finalApprovalQuery.isPending
          : histories.some((query) => query.isPending))) ||
      reviewEvents.some((query) => query.isPending));
  const reviewError =
    acceptanceSelected &&
    (approvalsQuery.isError ||
      runsQuery.isError ||
      tasksQuery.isError ||
      selectedHistory?.isError === true ||
      (unresolvedReview &&
        (workItem.stage === "AWAITING_ACCEPTANCE"
          ? finalApprovalQuery.isError
          : histories.some((query) => query.isError))) ||
      reviewEvents.some((query) => query.isError));
  const selectedReviewFacts = (() => {
    if (
      material.kind !== "ACCEPTANCE_REVIEW" ||
      reviewPending ||
      reviewError ||
      reviewSelection?.approval == null ||
      reviewSelection.round === undefined
    )
      return null;
    const { approval, round, history, visibleHistory } = reviewSelection;
    const events = reviewEvents.flatMap((query) => query.data ?? []);
    try {
      const rounds = reconstructCandidateRounds(approval, tasksQuery.data ?? [], reviewRuns, events, history);
      candidateFindingDispositions(history, rounds, tasksQuery.data ?? [], reviewRuns, events);
      const members = rounds.get(round.id);
      if (members === undefined) return null;
      const report =
        material.findingId === undefined
          ? undefined
          : visibleHistory.find((entry) => entry.id === material.findingId && entry.event.tag === "REPORT");
      if (material.findingId !== undefined && report === undefined) return null;
      const selected =
        report === undefined
          ? visibleHistory.at(-1)
          : visibleHistory.findLast(
              (entry) =>
                entry.id === report.id ||
                ("findingId" in entry.event && entry.event.findingId === report.id) ||
                (entry.event.tag === "SUBMIT" && entry.event.findingIds.includes(report.id)),
            );
      return { approval, round, members, selected, report };
    } catch {
      return null;
    }
  })();

  // D05.5: inspect the exact retained instruction binding and submitted turn
  // evidence of the selected Run. Every path comes from a linked
  // PROVIDER_DIAGNOSTICS_RECORDED reference; no path is guessed and a non-root
  // Run resolves its root binding through its validated reference evidence.
  const instructionRunId = selectedRun?.id ?? null;
  const instructionEventsQuery = useQuery({
    queryKey: workbenchQueryKeys.runEvents(instructionRunId),
    queryFn: () => (instructionRunId === null ? Promise.resolve([]) : api.listRunEvents(instructionRunId, 0)),
    enabled: instructionRunId !== null && instructionRunId !== proposalRunId,
  });
  const instructionEvents =
    instructionRunId === null
      ? []
      : instructionRunId === proposalRunId
        ? (proposalEventsQuery.data ?? [])
        : (instructionEventsQuery.data ?? []);
  const selectedEventId = material.kind === "STAGE_RUN" ? material.eventId : undefined;
  const selectedEvent =
    selectedEventId === undefined
      ? undefined
      : instructionEvents.find((event) => event.id === selectedEventId && event.runId === selectedRunId);
  const linkedHistory = useQueries({
    queries:
      selectedRun?.role === "STAGE" &&
      instructionEvents.some(
        ({ event }) =>
          event.tag === "HUMAN_INPUT_RECEIVED" &&
          event.requestEventId !== null &&
          !instructionEvents.some((member) => member.id === event.requestEventId),
      )
        ? (runsQuery.data ?? [])
            .filter(
              (run) => run.role === "STAGE" && run.stage === selectedRun.stage && run.attempt < selectedRun.attempt,
            )
            .map((run) => ({
              queryKey: workbenchQueryKeys.runEvents(run.id),
              queryFn: () => api.listRunEvents(run.id, 0),
            }))
        : [],
  });
  const triggerHistory = [...linkedHistory.flatMap((query) => query.data ?? []), ...instructionEvents];
  const instructionEvidence = runInstructionEvidence(instructionEvents);
  // LEG-I04/S-05: the one authenticated retained-model observation. It is a
  // single strict object (current v3 provenance or the anchored historical
  // carrier), never an array and never predecessor binding bytes. Historical
  // original EvidenceRefs are consumed as exact locators, not decoded JSON.
  const modelSelectionQuery = useQuery({
    queryKey: workbenchQueryKeys.runModelSelection(instructionRunId),
    queryFn: () => {
      if (instructionRunId === null) throw new TypeError("selected Run required");
      return api.getRunModelSelection(instructionRunId);
    },
    enabled: instructionRunId !== null,
  });
  const historicalInspectionUnavailable =
    api.isOrderHttpRequestFailure(modelSelectionQuery.error) &&
    modelSelectionQuery.error.orderError.code === "HISTORICAL_INSPECTION_UNAVAILABLE";
  const selection =
    !modelSelectionQuery.isError &&
    modelSelectionQuery.data?.runId === instructionRunId &&
    modelSelectionQuery.data?.projectId === workItem.projectId &&
    modelSelectionQuery.data.repositoryRoot === workItem.repositoryRoot
      ? modelSelectionQuery.data
      : null;
  const retained = selection === null ? null : retainedRunPresentation(selection);
  const historical = selection !== null && isHistoricalRunProvenance(selection);
  const originalRootEvidence = historical ? selection.originalRoot : null;
  const originalReferenceEvidence = historical ? selection.originalReference : null;
  const originalRoot = originalRootEvidence?.ref ?? null;
  const originalReference = originalReferenceEvidence?.ref ?? null;
  const currentReference = retained?.current ? instructionEvidence.bindingReference : null;
  const turnEvidenceRefs = retained?.current
    ? [
        ...(currentReference === null ? [] : [currentReference]),
        ...instructionEvidence.prepared,
        ...instructionEvidence.submitted,
        ...instructionEvidence.unconfirmed,
        ...instructionEvidence.requests,
      ]
    : [];
  const turnPaths = [...new Set(turnEvidenceRefs.map((ref) => ref.relativePath))];
  const turnExpectedSha = new Map(turnEvidenceRefs.map((ref) => [ref.relativePath, ref.sha256] as const));
  const turnQueries = useQueries({
    queries: turnPaths.map((path) => ({
      queryKey: workbenchQueryKeys.evidence(instructionRunId, path),
      queryFn: async () => {
        if (instructionRunId === null) throw new TypeError("selected Run required");
        const expectedSha = turnExpectedSha.get(path);
        if (expectedSha === undefined) throw new TypeError("linked turn evidence identity required");
        return readExactEvidence(instructionRunId, path, expectedSha);
      },
      enabled: instructionRunId !== null,
    })),
  });
  const turnBytes = new Map(turnPaths.map((path, index) => [path, turnQueries[index]?.data] as const));
  const firstPreparedRef = instructionEvidence.prepared[0] ?? null;
  const firstPreparedBytes = firstPreparedRef === null ? undefined : turnBytes.get(firstPreparedRef.relativePath);
  const firstPrepared = firstPreparedBytes === undefined ? null : parsePreparedRequestEvidence(firstPreparedBytes);
  const referenceBytes = currentReference === null ? undefined : turnBytes.get(currentReference.relativePath);
  const reference = referenceBytes === undefined ? null : parseCurrentBindingReference(referenceBytes);
  const direct = retained?.current ? instructionEvidence.binding : null;
  const linkedRoot =
    reference !== null &&
    reference.runId === instructionRunId &&
    reference.workItemId === workItem.id &&
    reference.projectId === workItem.projectId &&
    reference.repositoryRoot === workItem.repositoryRoot &&
    reference.binding.relativePath === instructionBindingPath &&
    firstPrepared !== null &&
    firstPrepared.runId === instructionRunId &&
    firstPrepared.bindingSha256 === reference.binding.sha256 &&
    firstPrepared.rootRunId !== instructionRunId
      ? firstPrepared.rootRunId
      : null;
  const rootRunId = historical ? selection.rootRunId : direct !== null ? instructionRunId : linkedRoot;
  const rootRef = originalRoot ?? direct ?? (linkedRoot === null ? null : reference?.binding);
  const rootEvidencePath = rootRef?.relativePath ?? null;
  const rootExpectedSha = rootRef?.sha256 ?? null;
  const rootBindingQuery = useQuery({
    queryKey: workbenchQueryKeys.evidence(rootRunId, rootEvidencePath),
    queryFn: () => {
      if (rootRunId === null || rootEvidencePath === null) throw new TypeError("root binding identity required");
      if (rootExpectedSha === null) throw new TypeError("root binding SHA required");
      return readExactEvidence(rootRunId, rootEvidencePath, rootExpectedSha);
    },
    enabled: rootRunId !== null && rootEvidencePath !== null && rootExpectedSha !== null,
  });
  const turnInspections =
    instructionRunId === null || !retained?.current || selectedRun === null
      ? []
      : instructionPromptIds(instructionEvidence).map((promptId) => {
          const preparedRef =
            instructionEvidence.prepared.find((ref) => instructionPromptId(ref.relativePath) === promptId) ?? null;
          const submittedRef =
            instructionEvidence.submitted.find((ref) => instructionPromptId(ref.relativePath) === promptId) ?? null;
          const unconfirmedRef =
            instructionEvidence.unconfirmed.find((ref) => instructionPromptId(ref.relativePath) === promptId) ?? null;
          const submissionRef = submittedRef && unconfirmedRef ? null : (submittedRef ?? unconfirmedRef);
          const preparedBytes = preparedRef === null ? undefined : turnBytes.get(preparedRef.relativePath);
          const submissionBytes = submissionRef === null ? undefined : turnBytes.get(submissionRef.relativePath);
          const parsedPrepared = preparedBytes === undefined ? null : parsePreparedRequestEvidence(preparedBytes);
          const parsedSubmission =
            submissionBytes === undefined ? null : parseProviderSubmissionEvidence(submissionBytes);
          const requestBytes =
            preparedRef === null || parsedPrepared?.request === undefined
              ? undefined
              : turnBytes.get(parsedPrepared.request.relativePath);
          const validated = validateTurnEvidence({
            promptId,
            runId: instructionRunId,
            rootRunId,
            rootExpectedSha: rootBindingQuery.isSuccess ? rootExpectedSha : null,
            preparedRef,
            prepared: parsedPrepared,
            submissionRef,
            submission: parsedSubmission,
            requests: instructionEvidence.requests,
            requestBytes,
            providerSessionId: selectedRun?.providerSessionId ?? null,
            triggerEventIds: instructionEvents
              .filter((event) => isProviderTurnTrigger(selectedRun, event, triggerHistory))
              .map((event) => event.id),
          });
          const prepared = validated.requestRef === null ? null : validated.prepared;
          const submission =
            prepared !== null && validated.submission?.status === (submittedRef !== null ? "CONFIRMED" : "UNCONFIRMED")
              ? validated.submission
              : null;
          const linkedRequest = validated.requestRef;
          // Current produced v2 prepared/submission presentation only. The
          // retained selection and the admitted model both come from the same
          // strict v2 prepared object; no predecessor version branch exists.
          const selectedModel =
            prepared === null || prepared.model === undefined || prepared.modelOrigin === undefined
              ? null
              : { model: prepared.model, origin: prepared.modelOrigin };
          const admittedModel =
            prepared === null || preparedBytes === undefined ? null : readTurnModelSelection(preparedBytes);
          return {
            promptId,
            runId: instructionRunId,
            preparedRef,
            prepared,
            submissionRef,
            submission,
            requestRef: linkedRequest,
            selectedModel,
            admittedModel,
            requestSelection:
              linkedRequest !== null
                ? { kind: "EVIDENCE" as const, runId: instructionRunId, relativePath: linkedRequest.relativePath }
                : null,
            stateLabel:
              submission?.status !== undefined
                ? providerSubmissionLabel(submission.status)
                : prepared !== null
                  ? "Prepared · submission unrecorded"
                  : "Evidence identity unavailable",
            status: submission?.status ?? null,
          };
        });
  const nativeSelections: readonly EvidenceSelection[] =
    instructionRunId === null
      ? []
      : instructionEvidence.native.map((ref) => ({
          kind: "EVIDENCE",
          runId: instructionRunId,
          relativePath: ref.relativePath,
        }));
  const bindingEvidenceSelection: EvidenceSelection | null =
    rootRef != null && rootRunId !== null && rootBindingQuery.isSuccess
      ? { kind: "EVIDENCE", runId: rootRunId, relativePath: rootRef.relativePath }
      : instructionEvidence.binding !== null && instructionRunId !== null
        ? { kind: "EVIDENCE", runId: instructionRunId, relativePath: instructionEvidence.binding.relativePath }
        : null;
  const referenceEvidenceSelection: EvidenceSelection | null =
    originalReference !== null && rootRunId !== null
      ? {
          kind: "EVIDENCE",
          runId: originalReferenceEvidence?.runId ?? rootRunId,
          relativePath: originalReference.relativePath,
        }
      : instructionEvidence.bindingReference !== null && instructionRunId !== null
        ? { kind: "EVIDENCE", runId: instructionRunId, relativePath: instructionEvidence.bindingReference.relativePath }
        : null;
  // Only cold absence or a genuine error is unresolved. A 1s-polled Run-event
  // refetch keeps its retained evidence mounted; isFetching is reserved for
  // explicit loading indicators and must not blink the provenance state.
  const instructionPending =
    instructionRunId !== null &&
    [
      instructionRunId === proposalRunId ? proposalEventsQuery : instructionEventsQuery,
      modelSelectionQuery,
      rootBindingQuery,
      ...turnQueries,
    ].some((query) => query.data === undefined && (query.isPending || query.isError));

  const sections = [
    <WorkbenchSection
      key="selected-view"
      title="Selected view"
      content={
        <div
          data-testid="selected-view-context"
          className="order-workbench-context-selected"
          data-context-currentness={historicalStep ? "historical" : "current"}
        >
          <WorkbenchStatus
            tone={historicalStep ? "warning" : "info"}
            label={historicalStep ? "Historical inspection" : "Current workflow"}
          />
          <WorkbenchStatus
            tone="info"
            label={`${workflowPresentation(step).label} · ${workflowMaterialLabel(material)}`}
          />
          {artifactId !== null && selectedDocumentArtifact === null ? (
            <WorkbenchNotice
              tone={artifactsQuery.isPending ? "info" : "warning"}
              title={
                artifactsQuery.isPending ? "Resolving selected document" : "Selected document identity unavailable"
              }
            />
          ) : null}
          {material.kind === "APPROVAL_PACKAGE" &&
          material.approvalId === undefined &&
          material.packageHash !== undefined &&
          selectedPackage === null ? (
            <WorkbenchFacts
              label="Inspected package identity"
              items={[
                {
                  id: "inspected-package-hash",
                  label: "Inspected package hash",
                  value: <code data-testid="context-signoff-package-hash">{material.packageHash}</code>,
                },
              ]}
            />
          ) : null}
          {selectedDocumentIsRelevant && selectedDocumentPath ? (
            <WorkbenchFacts
              label="Selected document identity"
              items={[
                {
                  id: "selected-document",
                  label: "Selected document",
                  value: <code>{selectedDocumentPath}</code>,
                  emphasis: "strong",
                },
                {
                  id: "selected-document-sha",
                  label: "Exact SHA",
                  value: <code>{selectedDocumentSha256 ?? "Resolving…"}</code>,
                },
                ...(selectedDocumentArtifact === null
                  ? []
                  : [
                      { id: "artifact-id", label: "Artifact id", value: <code>{selectedDocumentArtifact.id}</code> },
                      {
                        id: "artifact-authority",
                        label: "Authority layer",
                        value: <code>{selectedDocumentArtifact.authorityLayer ?? "—"}</code>,
                      },
                      {
                        id: "artifact-commit",
                        label: "Git commit",
                        value: <code>{selectedDocumentArtifact.gitCommit ?? "—"}</code>,
                      },
                    ]),
              ]}
            />
          ) : null}
          {selectedRunId !== null && selectedRun === null ? (
            <WorkbenchNotice
              tone={runsQuery.isPending ? "info" : "warning"}
              title={runsQuery.isPending ? "Resolving selected Run" : "Selected Run identity unavailable"}
            />
          ) : null}
          {selectedRun ? (
            <WorkbenchFacts
              label="Selected Run identity"
              items={[
                { id: "run-id", label: "Selected Run", value: <code>{selectedRun.id}</code>, emphasis: "strong" },
                { id: "run-role", label: "Role", value: runRoleLabel(selectedRun.role) },
                {
                  id: "run-status",
                  label: "Status",
                  value: (
                    <WorkbenchStatus
                      tone={
                        selectedRun.status === "FAILED" || selectedRun.status === "BLOCKED"
                          ? "danger"
                          : selectedRun.status === "WAITING_FOR_INPUT"
                            ? "warning"
                            : selectedRun.status === "COMPLETED"
                              ? "success"
                              : "info"
                      }
                      label={runStatusLabel(selectedRun.status)}
                    />
                  ),
                },
                { id: "run-attempt", label: "Attempt", value: selectedRun.attempt },
                { id: "run-started", label: "Started", value: new Date(selectedRun.startedAt).toLocaleString() },
                {
                  id: "run-ended",
                  label: "Ended",
                  value: selectedRun.endedAt === null ? "—" : new Date(selectedRun.endedAt).toLocaleString(),
                },
                { id: "run-baseline", label: "Baseline", value: <code>{selectedRun.baselineCommit}</code> },
                { id: "run-context", label: "Context hash", value: <code>{selectedRun.contextHash}</code> },
                {
                  id: "run-provider",
                  label: "Provider session",
                  value: <code>{selectedRun.providerSessionId ?? "—"}</code>,
                },
                {
                  id: "run-terminal",
                  label: "Terminal classification",
                  value: <code>{selectedRun.terminalClassification ?? "—"}</code>,
                },
              ]}
            />
          ) : null}
          {material.kind === "EXECUTION_TASK" && material.taskId !== null && selectedTask === null ? (
            <WorkbenchNotice
              tone={tasksQuery.isPending ? "info" : "warning"}
              title={tasksQuery.isPending ? "Resolving selected task" : "Selected task identity unavailable"}
            />
          ) : null}
          {(selectedTask !== null && selectedApproval === null) ||
          (material.kind === "APPROVAL_PACKAGE" &&
            material.approvalId === undefined &&
            workItem.stage === "AWAITING_SIGNOFF" &&
            selectedPackage === null) ||
          (material.kind === "APPROVAL_PACKAGE" && finalApprovalQuery.isError) ? (
            <WorkbenchNotice tone="warning" title="Selected approval identity unavailable" />
          ) : null}
          {terminalResultSelected && finalApprovalQuery.isPending ? (
            <WorkbenchNotice tone="info" title="Resolving final Approval identity" />
          ) : terminalResultSelected &&
            (finalApprovalQuery.isError ||
              (workItem.outcome === "CANDIDATE_DONE" && finalApprovalQuery.isSuccess && selectedApproval === null)) ? (
            <WorkbenchNotice tone="warning" title="Final Approval identity unavailable" />
          ) : null}
          {diagnostics.length > 0 ? (
            <WorkbenchNotice
              tone="warning"
              title="Source requires attention"
              description={`${diagnostics.length} source issue${diagnostics.length === 1 ? "" : "s"} require attention`}
            />
          ) : null}
        </div>
      }
    />,
    ...(selectedEventId === undefined
      ? []
      : [
          <WorkbenchSection
            key="selected-run-event"
            title="Selected event"
            content={
              selectedEvent === undefined ? (
                <WorkbenchNotice
                  tone={instructionEventsQuery.isPending && selectedRun !== null ? "info" : "warning"}
                  title={
                    instructionEventsQuery.isPending && selectedRun !== null
                      ? "Resolving exact event"
                      : "Selected event unavailable"
                  }
                  description={selectedEventId}
                />
              ) : (
                <div className="order-workflow-event-technical">
                  <WorkbenchFacts
                    items={[
                      { id: "event", label: "Event", value: <code>{selectedEvent.id}</code> },
                      { id: "sequence", label: "Sequence", value: selectedEvent.sequence },
                      { id: "occurred", label: "Occurred", value: new Date(selectedEvent.occurredAt).toLocaleString() },
                      ...eventEvidence(selectedEvent).map((reference, index) => ({
                        id: `event-evidence-${index}`,
                        label: `Evidence ${index + 1}`,
                        value:
                          onOpenEvidence === undefined ? (
                            <code>{reference.relativePath}</code>
                          ) : (
                            <WorkbenchAction
                              label={`Open ${reference.relativePath}`}
                              onClick={() =>
                                onOpenEvidence({
                                  kind: "EVIDENCE",
                                  runId: selectedEvent.runId,
                                  relativePath: reference.relativePath,
                                })
                              }
                            />
                          ),
                      })),
                    ]}
                  />
                  <pre>{JSON.stringify(selectedEvent.event, null, 2)}</pre>
                </div>
              )
            }
          />,
        ]),
    ...(selectedRun !== null
      ? [
          <WorkbenchSection
            key="run-instruction-binding"
            title="Run instruction binding"
            content={
              <div data-testid="run-instruction-binding" className="order-workbench-context-selected">
                <WorkbenchStatus
                  tone={retained === null ? "neutral" : historical ? "warning" : "info"}
                  label={
                    retained === null
                      ? "Run provenance unavailable"
                      : retained.current
                        ? "Current v3 Project-effective provenance"
                        : "Historical Run provenance"
                  }
                />
                {instructionPending ? <WorkbenchNotice tone="info" title="Resolving Run instruction evidence" /> : null}
                <WorkbenchFacts
                  label="Retained Run inspection"
                  items={[
                    {
                      id: "retained-status",
                      label: "Retained status",
                      value: retained === null ? "Not recorded" : <code>{retained.statusLabel}</code>,
                    },
                    {
                      id: "retained-turn-records",
                      label: historical ? "Original provider records" : "Turns with a retained model",
                      value: historical
                        ? String(selection.providerEvidence.length)
                        : String(
                            turnInspections.filter((turn) => turn.selectedModel !== null || turn.admittedModel !== null)
                              .length,
                          ),
                    },
                  ]}
                />
                {historicalInspectionUnavailable ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Historical Run inspection unavailable"
                    description="The daemon could not verify the immutable historical carrier or its original evidence. This Run remains read-only; no current method is inferred."
                  />
                ) : modelSelectionQuery.isError ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Run provenance could not be read"
                    description="The one authenticated model-selection response is unavailable for this Run; no current method is inferred."
                  />
                ) : null}
                {rootBindingQuery.isError ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Root binding evidence unavailable"
                    description="The retained provenance remains selected, but its original binding bytes could not be read from the exact evidence path."
                  />
                ) : null}
                {turnQueries.some((query) => query.isError) ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Turn evidence could not be read"
                    description="A linked prepared, submitted, or request evidence object failed its exact identity check."
                  />
                ) : null}
                {retained === null && !instructionPending && !modelSelectionQuery.isError ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Run provenance unavailable"
                    description="No governed current-v3 or historical provenance is recorded for this Run; no current default method is inferred."
                  />
                ) : null}
                {retained !== null ? (
                  <WorkbenchFacts
                    label="Retained provenance identity"
                    items={[
                      {
                        id: "binding-root-run",
                        label: "Root binding Run",
                        value: <code>{rootBindingQuery.isSuccess ? rootRunId : "Unavailable"}</code>,
                        emphasis: "strong" as const,
                      },
                      { id: "provenance-run", label: "Provenance Run", value: <code>{retained.runId}</code> },
                      { id: "binding-origin", label: "Selection origin", value: <code>{retained.originLabel}</code> },
                      {
                        id: "binding-config",
                        label: "Configuration SHA",
                        value: <code>{retained.configurationSha256 ?? "—"}</code>,
                      },
                      { id: "provenance-project", label: "Project", value: <code>{retained.projectId}</code> },
                      {
                        id: "provenance-root",
                        label: "Canonical Git root",
                        value: <code>{retained.repositoryRoot}</code>,
                      },
                      { id: "provenance-prompt", label: "Prompt id", value: <code>{retained.promptId ?? "—"}</code> },
                      {
                        id: "provenance-skills",
                        label: "Skill ids",
                        value: <code>{retained.skillIds.join(", ") || "—"}</code>,
                      },
                      {
                        id: "binding-evidence-sha",
                        label: "Root evidence SHA",
                        value: <code>{rootExpectedSha ?? "—"}</code>,
                      },
                      ...(bindingEvidenceSelection !== null && onOpenEvidence !== undefined
                        ? [
                            {
                              id: "binding-evidence",
                              label: "Binding bytes",
                              value: (
                                <WorkbenchAction
                                  label="View binding evidence"
                                  testId="view-instruction-binding"
                                  onClick={() => onOpenEvidence(bindingEvidenceSelection)}
                                />
                              ),
                            },
                          ]
                        : []),
                      ...(referenceEvidenceSelection !== null && onOpenEvidence !== undefined
                        ? [
                            {
                              id: "binding-reference-evidence",
                              label: "Reference bytes",
                              value: (
                                <WorkbenchAction
                                  label="View binding reference"
                                  testId="view-instruction-binding-reference"
                                  onClick={() => onOpenEvidence(referenceEvidenceSelection)}
                                />
                              ),
                            },
                          ]
                        : []),
                    ]}
                  />
                ) : null}
                {retained !== null ? (
                  <div data-testid="bound-method-0">
                    <WorkbenchFacts
                      label="Retained effective model"
                      items={[
                        {
                          id: "method-model-0",
                          label: "Selected model",
                          value: <code>{modelRefLabel(retained.model)}</code>,
                          emphasis: "strong" as const,
                        },
                        {
                          id: "method-model-origin-0",
                          label: "Selection origin",
                          value: <code>{retained.originLabel}</code>,
                        },
                      ]}
                    />
                  </div>
                ) : null}
                {retained !== null && retained.model === null ? (
                  <WorkbenchNotice
                    tone="info"
                    title="No retained model selection"
                    description="The admitted provenance records no effective model reference. No current default is inferred for a historical or unrecorded Run."
                  />
                ) : null}
                <WorkbenchNotice
                  tone="info"
                  title="Selected model and managed methods are not native capabilities"
                  description="The retained model reference and origin are the Order selection bound for this Run. Bound methods are Order-authored Markdown; native provider capabilities and their observed IDs are separate and are never presented to imply they are the selected model or assigned managed methods."
                />
                <WorkbenchFacts
                  label="Observed native capability"
                  items={
                    instructionEvidence.native.length === 0
                      ? [
                          {
                            id: "native-unavailable",
                            label: "Observed native capabilities",
                            value: "Unavailable — no recorded observation",
                          },
                        ]
                      : instructionEvidence.native.map((ref, index) => ({
                          id: `native-${index}`,
                          label: `Observed native capability ${index + 1}`,
                          value: (
                            <span>
                              <code>{ref.relativePath}</code>
                              {nativeSelections[index] !== undefined && onOpenEvidence !== undefined ? (
                                <WorkbenchAction
                                  label="View observed capability"
                                  testId={`view-native-capability-${index}`}
                                  onClick={() => onOpenEvidence(nativeSelections[index]!)}
                                />
                              ) : null}
                            </span>
                          ),
                        }))
                  }
                />
                {historical ? (
                  <WorkbenchFacts
                    label="Original provider evidence"
                    items={selection.providerEvidence.map(({ kind, runId, ref }) => ({
                      id: ref.relativePath,
                      label: kind,
                      value:
                        onOpenEvidence === undefined ? (
                          <code>{ref.relativePath}</code>
                        ) : (
                          <WorkbenchAction
                            label={ref.relativePath}
                            onClick={() => onOpenEvidence({ kind: "EVIDENCE", runId, relativePath: ref.relativePath })}
                          />
                        ),
                    }))}
                  />
                ) : turnInspections.length === 0 ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Turn evidence unavailable"
                    description="No prepared or submitted turn is recorded for this Run."
                  />
                ) : (
                  turnInspections.map((turn) => (
                    <WorkbenchFacts
                      key={`turn-${turn.promptId}`}
                      label={`Provider turn ${turn.promptId}`}
                      items={[
                        {
                          id: `turn-prompt-${turn.promptId}`,
                          label: "Prompt id",
                          value: <code>{turn.promptId}</code>,
                          emphasis: "strong",
                        },
                        {
                          id: `turn-session-${turn.promptId}`,
                          label: "Provider session",
                          value: <code>{turn.prepared?.providerSessionId ?? "Unknown — no retained session"}</code>,
                        },
                        {
                          id: `turn-trigger-${turn.promptId}`,
                          label: "Trigger event",
                          value: <code>{turn.prepared?.triggeringRunEventId ?? "Unknown — no retained trigger"}</code>,
                        },
                        {
                          id: `turn-kind-${turn.promptId}`,
                          label: "Request kind",
                          value: <code>{turn.prepared?.kind ?? "—"}</code>,
                        },
                        {
                          id: `turn-state-${turn.promptId}`,
                          label: "Submission state",
                          value: (
                            <WorkbenchStatus
                              tone={
                                turn.status === "CONFIRMED"
                                  ? "success"
                                  : turn.status === "UNCONFIRMED"
                                    ? "danger"
                                    : "neutral"
                              }
                              label={turn.stateLabel}
                            />
                          ),
                        },
                        {
                          id: `turn-prepared-path-${turn.promptId}`,
                          label: "Prepared evidence",
                          value: <code>{turn.preparedRef?.relativePath ?? "Unknown — no retained evidence"}</code>,
                        },
                        {
                          id: `turn-prepared-sha-${turn.promptId}`,
                          label: "Prepared evidence SHA",
                          value: <code>{turn.preparedRef?.sha256 ?? "—"}</code>,
                        },
                        {
                          id: `turn-submission-path-${turn.promptId}`,
                          label: "Submission evidence",
                          value: <code>{turn.submissionRef?.relativePath ?? "Unknown — no retained evidence"}</code>,
                        },
                        {
                          id: `turn-binding-sha-${turn.promptId}`,
                          label: "Bound method SHA",
                          value: <code>{turn.prepared?.bindingSha256 ?? "—"}</code>,
                        },
                        {
                          id: `turn-model-${turn.promptId}`,
                          label: "Selected model (turn evidence)",
                          value: (
                            <code>
                              {turn.selectedModel === null
                                ? "Unknown — no retained selection"
                                : modelRefLabel(turn.selectedModel.model)}
                            </code>
                          ),
                        },
                        {
                          id: `turn-model-origin-${turn.promptId}`,
                          label: "Selection origin (turn evidence)",
                          value: (
                            <code>
                              {turn.selectedModel === null
                                ? "Unknown — no retained selection"
                                : modelOriginLabel(turn.selectedModel.origin)}
                            </code>
                          ),
                        },
                        {
                          id: `turn-admitted-model-${turn.promptId}`,
                          label: "Observed admitted model",
                          value: (
                            <code>
                              {turn.admittedModel === null
                                ? "Unknown — no recorded admission"
                                : modelRefLabel(turn.admittedModel.model)}
                            </code>
                          ),
                        },
                        {
                          id: `turn-admitted-model-origin-${turn.promptId}`,
                          label: "Admitted model origin",
                          value: (
                            <code>
                              {turn.admittedModel === null
                                ? "Unknown — no recorded admission"
                                : modelOriginLabel(turn.admittedModel.origin)}
                            </code>
                          ),
                        },
                        ...(turn.requestSelection !== null && onOpenEvidence !== undefined
                          ? [
                              {
                                id: `turn-request-${turn.promptId}`,
                                label: "Exact request bytes",
                                value: (
                                  <WorkbenchAction
                                    label="View prepared request"
                                    testId={`view-prepared-request-${turn.promptId}`}
                                    onClick={() => onOpenEvidence(turn.requestSelection!)}
                                  />
                                ),
                              },
                            ]
                          : []),
                      ]}
                    />
                  ))
                )}
              </div>
            }
          />,
        ]
      : []),
    <WorkbenchSection
      key="workitem-identity"
      title="WorkItem identity"
      content={
        <WorkbenchFacts
          label="WorkItem identity"
          items={[
            { id: "workitem-id", label: "WorkItem id", value: <code>{workItem.id}</code>, emphasis: "strong" },
            { id: "workitem-stage", label: "Canonical stage", value: <code>{workItem.stage}</code> },
            { id: "workitem-status", label: "Status", value: <code>{workItem.status}</code> },
            { id: "workitem-outcome", label: "Outcome", value: <code>{workItem.outcome ?? "—"}</code> },
            { id: "workitem-project", label: "Project", value: workItem.projectId },
            { id: "workitem-kind", label: "Kind", value: kind },
            { id: "workitem-schema", label: "Schema", value: <code>{workItem.schemaId}</code> },
            { id: "workitem-concerns", label: "Concerns", value: workItem.concernIds.join(", ") || "—" },
          ]}
        />
      }
    />,
    ...(acceptanceSelected
      ? [
          <WorkbenchSection
            key="acceptance-identity"
            title="Selected Acceptance identity"
            content={
              selectedReviewFacts === null ? (
                <WorkbenchNotice
                  tone={reviewPending ? "info" : "warning"}
                  title={reviewPending ? "Resolving selected Acceptance" : "Selected Acceptance identity unavailable"}
                />
              ) : (
                <WorkbenchFacts
                  label="Selected Acceptance identity"
                  items={[
                    {
                      id: "acceptance-approval",
                      label: "Approval id",
                      value: <code>{selectedReviewFacts.approval.id}</code>,
                    },
                    {
                      id: "acceptance-round",
                      label: "Review round id",
                      value: <code>{selectedReviewFacts.round.id}</code>,
                    },
                    {
                      id: "acceptance-hash",
                      label: "Candidate hash",
                      value: <code>{selectedReviewFacts.round.event.candidateHash}</code>,
                    },
                    ...selectedReviewFacts.members.map(([taskId, eventId]) => ({
                      id: taskId,
                      label: "Candidate member",
                      value: (
                        <code>
                          {taskId} · {eventId}
                        </code>
                      ),
                    })),
                    ...(selectedReviewFacts.report === undefined
                      ? []
                      : [
                          {
                            id: "acceptance-finding",
                            label: "Finding id",
                            value: <code>{selectedReviewFacts.report.id}</code>,
                          },
                        ]),
                    ...(selectedReviewFacts.selected === undefined
                      ? []
                      : [
                          {
                            id: "acceptance-event",
                            label: "Selected event id",
                            value: <code>{selectedReviewFacts.selected.id}</code>,
                          },
                          {
                            id: "acceptance-sequence",
                            label: "Sequence",
                            value: selectedReviewFacts.selected.sequence,
                          },
                          { id: "acceptance-actor", label: "Actor", value: selectedReviewFacts.selected.actor ?? "—" },
                          {
                            id: "acceptance-time",
                            label: "Recorded at",
                            value: new Date(selectedReviewFacts.selected.occurredAt).toLocaleString(),
                          },
                        ]),
                  ]}
                />
              )
            }
          />,
        ]
      : []),
    ...(material.kind === "PROPOSAL"
      ? [
          <WorkbenchSection
            key="proposal-identity"
            title="Selected proposal identity"
            content={
              <WorkbenchFacts
                label="Selected proposal identity"
                items={[
                  { id: "proposal-run", label: "Run id", value: <code>{material.runId}</code> },
                  { id: "proposal-event", label: "Proposal event id", value: <code>{material.eventId}</code> },
                  ...(selectedProposalEvent?.event.tag === "ARTIFACT_PROPOSAL_CREATED"
                    ? [
                        {
                          id: "proposal-target",
                          label: "Target path",
                          value: <code>{selectedProposalEvent.event.targetPath}</code>,
                          emphasis: "strong" as const,
                        },
                        {
                          id: "proposal-base",
                          label: "Base SHA",
                          value: <code>{selectedProposalEvent.event.baseSha256 ?? "—"}</code>,
                        },
                        {
                          id: "proposal-authority",
                          label: "Authority layer",
                          value: <code>{selectedProposalEvent.event.authorityLayer}</code>,
                        },
                        ...(selectedProposalEvent.event.assessment?.edits ?? []).map((edit) => ({
                          id: `proposal-edit-${edit.artifactRefId}`,
                          label: `${edit.owner} reviewed base`,
                          value: (
                            <>
                              <code>{edit.targetPath}</code> · <code>{edit.artifactRefId}</code> ·{" "}
                              <code>{edit.baseSha256}</code>
                            </>
                          ),
                        })),
                      ]
                    : []),
                  ...(selectedProposalDisposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
                    ? [
                        {
                          id: "proposal-disposition",
                          label: "Disposition",
                          value: <code>{selectedProposalDisposition.event.disposition}</code>,
                        },
                        {
                          id: "proposal-disposition-event",
                          label: "Disposition event",
                          value: <code>{selectedProposalDisposition.id}</code>,
                        },
                      ]
                    : []),
                ]}
              />
            }
          />,
        ]
      : []),
    ...((material.kind === "APPROVAL_PACKAGE" || selectedTask !== null || terminalResultSelected) &&
    (selectedApproval !== null || selectedPackage !== null)
      ? [
          <WorkbenchSection
            key="approval-package"
            title={terminalResultSelected ? "Final signed approval identity" : "Selected approval package identity"}
            content={
              <WorkbenchFacts
                label={terminalResultSelected ? "Final signed approval identity" : "Selected approval package identity"}
                items={[
                  {
                    id: "package-hash",
                    label: "Package hash",
                    value: (
                      <code data-testid="context-signoff-package-hash">
                        {(selectedApproval ?? selectedPackage)?.packageHash}
                      </code>
                    ),
                    emphasis: "strong",
                  },
                  {
                    id: "package-source",
                    label: "Source SHA",
                    value: <code>{(selectedApproval ?? selectedPackage)?.sourceSha256}</code>,
                  },
                  {
                    id: "package-baseline",
                    label: "Baseline",
                    value: <code>{(selectedApproval ?? selectedPackage)?.baselineCommit}</code>,
                  },
                  ...(material.kind === "APPROVAL_PACKAGE" &&
                  material.taskId !== undefined &&
                  selectedPackage?.taskBlock.tasks.some((task) => task.id === material.taskId)
                    ? [{ id: "prospective-task", label: "Plan task id", value: <code>{material.taskId}</code> }]
                    : []),
                  ...(selectedApproval === null
                    ? []
                    : [
                        { id: "signed-approval-id", label: "Approval id", value: <code>{selectedApproval.id}</code> },
                        {
                          id: "signed-plan-id",
                          label: "Signed PLAN ArtifactRef",
                          value: <code>{selectedApproval.planArtifactRefId}</code>,
                        },
                        {
                          id: "signed-r3-id",
                          label: "Signed R3 ArtifactRef",
                          value: <code>{selectedApproval.r3ArtifactRefId}</code>,
                        },
                      ]),
                ]}
              />
            }
          />,
        ]
      : []),
    ...(material.kind === "EXECUTION_TASK"
      ? [
          <WorkbenchSection
            key="execution-identity"
            title="Selected execution identity"
            content={
              <WorkbenchFacts
                label="Selected execution identity"
                items={[
                  {
                    id: "execution-task",
                    label: "Execution task id",
                    value: <code>{material.taskId}</code>,
                    emphasis: "strong",
                  },
                  ...(selectedTask === null
                    ? []
                    : [
                        { id: "plan-task", label: "Plan task id", value: <code>{selectedTask.planTaskId}</code> },
                        { id: "approval-id", label: "Approval id", value: <code>{selectedTask.approvalId}</code> },
                        {
                          id: "task-state",
                          label: "Task state",
                          value: (
                            <WorkbenchStatus
                              tone={
                                selectedTask.state === "BLOCKED"
                                  ? "danger"
                                  : selectedTask.state === "RUNNING"
                                    ? "info"
                                    : selectedTask.state === "CANDIDATE_DONE" ||
                                        selectedTask.state === "ALREADY_SATISFIED"
                                      ? "success"
                                      : "neutral"
                              }
                              label={selectedTask.state.replaceAll("_", " ")}
                            />
                          ),
                        },
                        { id: "task-objective", label: "Objective", value: selectedTask.objective },
                      ]),
                  ...(material.runId === null
                    ? []
                    : [{ id: "selected-run", label: "Selected Run id", value: <code>{material.runId}</code> }]),
                ]}
              />
            }
          />,
        ]
      : []),
    ...(material.kind === "EVIDENCE"
      ? [
          <WorkbenchSection
            key="evidence-identity"
            title="Selected evidence identity"
            content={
              <WorkbenchFacts
                label="Selected evidence identity"
                items={
                  material.selection.kind === "ARTIFACT"
                    ? [
                        {
                          id: "evidence-artifact",
                          label: "Artifact id",
                          value: <code>{material.selection.artifactId}</code>,
                          emphasis: "strong",
                        },
                      ]
                    : [
                        { id: "evidence-run", label: "Run id", value: <code>{material.selection.runId}</code> },
                        {
                          id: "evidence-path",
                          label: "Evidence path",
                          value: <code>{material.selection.relativePath}</code>,
                          emphasis: "strong",
                        },
                      ]
                }
              />
            }
          />,
        ]
      : []),
  ];

  return <WorkbenchContextPanel title="Technical context" onClose={onClose} sections={sections} />;
};
