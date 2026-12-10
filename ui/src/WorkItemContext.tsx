import { useQueries, useQuery } from "@tanstack/react-query";
import { candidateFindingDispositions, reconstructCandidateRounds } from "../../src/core/candidate-verification";
import type { WorkItem } from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { readExactEvidence, validateTurnEvidence } from "./instruction-evidence.ts";
import {
  type BoundInstructionMethodKey,
  boundInstructionMethods,
  boundMethodKeyLabel,
  boundSkillSelectionLabel,
  instructionBindingReferencePath,
  instructionPromptId,
  instructionPromptIds,
  modelOriginLabel,
  modelRefLabel,
  parseInstructionBindingReferenceEvidence,
  parsePreparedRequestEvidence,
  parseProviderSubmissionEvidence,
  providerSubmissionLabel,
  readBindingModelSelections,
  retainedRunInspection,
  runInstructionEvidence,
  validInstructionBindingReference,
  validInstructionBindingRoot,
} from "./instruction-presentation.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchContextPanel } from "./primitives/WorkbenchContextPanel.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { eventEvidence } from "./run-event-presentation.ts";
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
  const signoffPackageQuery = useQuery({
    queryKey: workbenchQueryKeys.signoffPackage(workItem.id),
    queryFn: () => api.getSignoffPackage(workItem.id),
    enabled: material.kind === "APPROVAL_PACKAGE" && workItem.stage === "AWAITING_SIGNOFF",
    retry: false,
  });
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
      (acceptanceSelected || material.kind === "APPROVAL_PACKAGE" || material.kind === "EXECUTION_TASK") &&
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
    (material.kind === "EXECUTION_TASK" || (material.kind === "APPROVAL_PACKAGE" && material.packageHash === undefined)
      ? finalApprovalQuery.data?.id
      : undefined) ??
    null;
  const selectedApproval =
    (approvalsQuery.data ?? []).find(
      (approval) => approval.id === selectedApprovalId && approval.workItemId === workItem.id,
    ) ?? null;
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
  const instructionEvidence = runInstructionEvidence(instructionEvents);
  const referencePath = instructionEvidence.bindingReference?.relativePath ?? instructionBindingReferencePath;
  const referenceQuery = useQuery({
    queryKey: workbenchQueryKeys.evidence(instructionRunId, referencePath),
    queryFn: () => {
      if (instructionRunId === null) throw new TypeError("selected Run required");
      const reference = instructionEvidence.bindingReference;
      if (reference === null) throw new TypeError("linked binding reference required");
      return readExactEvidence(instructionRunId, referencePath, reference.sha256);
    },
    enabled: instructionEvidence.bindingReference !== null,
  });
  const parsedReference =
    referenceQuery.data === undefined ? null : parseInstructionBindingReferenceEvidence(referenceQuery.data);
  const reference =
    parsedReference !== null && selectedRun !== null && validInstructionBindingReference(parsedReference, selectedRun)
      ? parsedReference
      : null;
  const rootRunId = instructionEvidence.binding !== null ? instructionRunId : (reference?.rootRunId ?? null);
  const rootEvidencePath = instructionEvidence.binding?.relativePath ?? reference?.binding.relativePath ?? null;
  const rootExpectedSha = instructionEvidence.binding?.sha256 ?? reference?.binding.sha256 ?? null;
  const rootRun = rootRunId === null ? null : ((runsQuery.data ?? []).find((run) => run.id === rootRunId) ?? null);
  const rootBindingQuery = useQuery({
    queryKey: workbenchQueryKeys.evidence(rootRunId, rootEvidencePath),
    queryFn: () => {
      if (rootRunId === null || rootEvidencePath === null) throw new TypeError("root binding identity required");
      if (rootExpectedSha === null) throw new TypeError("root binding SHA required");
      return readExactEvidence(rootRunId, rootEvidencePath, rootExpectedSha);
    },
    enabled: rootRunId !== null && rootEvidencePath !== null,
  });
  // S-05/c: the sole retained-Run inspection helper reads only the exact
  // linked binding bytes. Absent bytes yield no binding; no current default is
  // reconstructed for a historical or unrecorded Run.
  const rootBindingInspection = retainedRunInspection(rootBindingQuery.data ?? null, null);
  const parsedRootBinding = rootBindingInspection.binding;
  const rootBinding =
    parsedRootBinding !== null && rootRun !== null && validInstructionBindingRoot(parsedRootBinding, rootRun)
      ? parsedRootBinding
      : null;
  const methodKey: BoundInstructionMethodKey = {
    kind: reference?.kind ?? null,
    stage: selectedRun?.stage ?? null,
    role: selectedRun?.role ?? null,
    qa: reference?.qa ?? null,
  };
  const boundMethods = rootBinding === null ? [] : boundInstructionMethods(rootBinding.methods, methodKey);
  // D06.2/D06.4: the effective model reference is retained per method in the
  // root binding evidence. Read it from the exact linked bytes; never infer a
  // current default for a historical chain. Indexes align with rootBinding.methods.
  const bindingModelSelections =
    rootBindingQuery.data === undefined ? [] : readBindingModelSelections(rootBindingQuery.data);
  const boundMethodModel = (method: (typeof boundMethods)[number]) => {
    const index = rootBinding?.methods.indexOf(method) ?? -1;
    return index < 0 ? null : (bindingModelSelections[index] ?? null);
  };
  const turnEvidenceRefs = [
    ...instructionEvidence.prepared,
    ...instructionEvidence.submitted,
    ...instructionEvidence.unconfirmed,
    ...instructionEvidence.requests,
  ];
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
  const turnInspections =
    instructionRunId === null
      ? []
      : instructionPromptIds(instructionEvidence).map((promptId) => {
          const preparedRef =
            instructionEvidence.prepared.find((ref) => instructionPromptId(ref.relativePath) === promptId) ?? null;
          const submittedRef =
            instructionEvidence.submitted.find((ref) => instructionPromptId(ref.relativePath) === promptId) ?? null;
          const unconfirmedRef =
            instructionEvidence.unconfirmed.find((ref) => instructionPromptId(ref.relativePath) === promptId) ?? null;
          const submissionRef = submittedRef ?? unconfirmedRef;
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
            rootExpectedSha,
            preparedRef,
            prepared: parsedPrepared,
            submissionRef,
            submission: parsedSubmission,
            requests: instructionEvidence.requests,
            requestBytes,
            providerSessionId: selectedRun?.providerSessionId ?? null,
            triggerEventIds: instructionEvents.map((event) => event.id),
          });
          const { prepared, submission } = validated;
          const linkedRequest = validated.requestRef;
          const retainedTurnInspection = retainedRunInspection(null, preparedBytes ?? null);
          const turnModelSelection =
            prepared === null || preparedBytes === undefined ? null : retainedTurnInspection.turn;
          const selectedModel =
            prepared?.version === 2
              ? prepared.model === undefined || prepared.modelOrigin === undefined
                ? null
                : { model: prepared.model, origin: prepared.modelOrigin }
              : turnModelSelection;
          const admittedModel = prepared?.version === 2 ? turnModelSelection : null;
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
    rootRunId !== null && rootEvidencePath !== null
      ? { kind: "EVIDENCE", runId: rootRunId, relativePath: rootEvidencePath }
      : null;
  const referenceEvidenceSelection: EvidenceSelection | null =
    instructionRunId !== null && instructionEvidence.bindingReference !== null
      ? { kind: "EVIDENCE", runId: instructionRunId, relativePath: instructionEvidence.bindingReference.relativePath }
      : null;
  const instructionPending =
    instructionRunId !== null &&
    [
      instructionRunId === proposalRunId ? proposalEventsQuery : instructionEventsQuery,
      referenceQuery,
      rootBindingQuery,
      ...turnQueries,
    ].some((query) => query.isFetching);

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
                  tone={rootBinding === null ? "neutral" : "info"}
                  label={
                    rootBinding === null
                      ? "Instruction binding unavailable"
                      : instructionEvidence.binding !== null
                        ? "Managed binding · root Run"
                        : "Managed binding · reference to root Run"
                  }
                />
                {instructionPending ? <WorkbenchNotice tone="info" title="Resolving Run instruction evidence" /> : null}
                <WorkbenchFacts
                  label="Retained Run inspection"
                  items={[
                    {
                      id: "retained-binding-record",
                      label: "Retained binding record",
                      value:
                        rootBindingInspection.binding === null ? (
                          "Not recorded"
                        ) : (
                          <code>{rootBindingInspection.binding.origin}</code>
                        ),
                    },
                    {
                      id: "retained-turn-records",
                      label: "Turns with a retained model",
                      value: String(
                        turnInspections.filter((turn) => turn.selectedModel !== null || turn.admittedModel !== null)
                          .length,
                      ),
                    },
                  ]}
                />
                {rootBindingQuery.isError || referenceQuery.isError ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Instruction binding could not be read"
                    description="Retained binding evidence is unavailable for this historical or unrecorded Run."
                  />
                ) : null}
                {turnQueries.some((query) => query.isError) ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Turn evidence could not be read"
                    description="A linked prepared, submitted, or request evidence object failed its exact identity check."
                  />
                ) : null}
                {rootBinding === null && !instructionPending && !rootBindingQuery.isError && !referenceQuery.isError ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Instruction binding unavailable"
                    description="No governed binding is recorded for this Run; no current default method is inferred."
                  />
                ) : null}
                {rootBinding !== null ? (
                  <WorkbenchFacts
                    label="Retained binding identity"
                    items={[
                      {
                        id: "binding-root-run",
                        label: "Root binding Run",
                        value: <code>{rootRunId}</code>,
                        emphasis: "strong" as const,
                      },
                      { id: "binding-origin", label: "Binding origin", value: <code>{rootBinding.origin}</code> },
                      {
                        id: "binding-config",
                        label: "Configuration SHA",
                        value: <code>{rootBinding.configurationSha256}</code>,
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
                {boundMethods.length === 0 && rootBinding !== null ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="No method bound for the selected Run"
                    description="The retained binding has no method for this step/category/role; no current default is substituted."
                  />
                ) : null}
                {boundMethods.map((method, index) => {
                  const selection = boundMethodModel(method);
                  return (
                    <div key={`${boundMethodKeyLabel(method)}:${index}`} data-testid={`bound-method-${index}`}>
                      <WorkbenchFacts
                        label="Bound method identity"
                        items={[
                          {
                            id: `method-key-${index}`,
                            label: "Method key",
                            value: <code>{boundMethodKeyLabel(method)}</code>,
                            emphasis: "strong" as const,
                          },
                          {
                            id: `method-prompt-${index}`,
                            label: "Step prompt id",
                            value: <code>{method.prompt.id}</code>,
                          },
                          {
                            id: `method-prompt-sha-${index}`,
                            label: "Step prompt SHA",
                            value: <code>{method.prompt.sha256}</code>,
                          },
                        ]}
                      />
                      {selection === null || selection.model === null ? (
                        <WorkbenchNotice
                          tone="info"
                          title="No retained model selection"
                          description="This bound method records no effective model reference. No current default is inferred for a historical or legacy Run."
                        />
                      ) : (
                        <div data-testid={`bound-method-model-${index}`}>
                          <WorkbenchFacts
                            label="Retained effective model"
                            items={[
                              {
                                id: `method-model-${index}`,
                                label: "Selected model",
                                value: <code>{modelRefLabel(selection.model)}</code>,
                                emphasis: "strong" as const,
                              },
                              {
                                id: `method-model-origin-${index}`,
                                label: "Selection origin",
                                value: <code>{modelOriginLabel(selection.origin)}</code>,
                              },
                            ]}
                          />
                        </div>
                      )}
                      <WorkbenchFacts
                        label="Selected skills"
                        items={
                          method.skills.length === 0
                            ? [{ id: `skills-none-${index}`, label: "Skills", value: "None selected" }]
                            : method.skills.map((skill, skillIndex) => ({
                                id: `skill-${index}-${skillIndex}`,
                                label: `Skill ${skillIndex + 1} · ${skill.id}`,
                                value: (
                                  <span>
                                    <code>{skill.sha256}</code>
                                    {" · "}
                                    {boundSkillSelectionLabel(skill)}
                                  </span>
                                ),
                              }))
                        }
                      />
                    </div>
                  );
                })}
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
                {turnInspections.length === 0 ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Turn evidence unavailable"
                    description="No prepared or submitted turn is recorded for this Run."
                  />
                ) : (
                  turnInspections.map((turn) => (
                    <WorkbenchFacts
                      key={`turn-${turn.promptId}`}
                      label={`Submitted turn ${turn.promptId}`}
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
    ...((material.kind === "APPROVAL_PACKAGE" || selectedTask !== null) &&
    (selectedApproval !== null || selectedPackage !== null)
      ? [
          <WorkbenchSection
            key="approval-package"
            title="Selected approval package identity"
            content={
              <WorkbenchFacts
                label="Selected approval package identity"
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
