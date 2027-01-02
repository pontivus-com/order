import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type {
  ArtifactRef,
  ReadinessRepairCommand,
  ReadinessReturnTarget,
  Run,
  RunEvent,
  Sha256,
  WorkItem,
  WorkItemDecision,
  WorkStage,
} from "../../src/core/contracts.ts";
import { decodeLifecycleContent } from "../../src/core/lifecycle-content.ts";
import {
  admittedReadinessReturnTarget,
  admittedStageCompletion,
  humanAcceptedStageCompletion,
  type ProposalDecision,
  type StageRunInteraction,
} from "../../src/core/stage-admission";
import type { CurrentAttentionTag, MaterialPresentationState } from "../../src/core/workflow-observation";
import { StageRunMaterial } from "./ActivityWorkspace.tsx";
import { DocumentChangeView, RegistrationChange } from "./DocumentChangeView.tsx";
import { ReadOnlyLifecycleDocumentMaterial, RevisionProse } from "./DocumentWorkspace.tsx";
import { EvidenceViewer } from "./EvidenceViewer.tsx";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchProse } from "./primitives/WorkbenchDialogue.tsx";
import { WorkbenchDisclosure } from "./primitives/WorkbenchDisclosure.tsx";
import { WorkbenchIcon } from "./primitives/WorkbenchIcon.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchResourceList } from "./primitives/WorkbenchResourceList.tsx";
import { WorkbenchReview } from "./primitives/WorkbenchReview.tsx";
import { WorkbenchSectionHeader } from "./primitives/WorkbenchSectionHeader.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { type ActivityTimelineViewState, eventEvidence, runEventPresentation } from "./run-event-presentation.ts";
import { installedProjects } from "./settings-queries.ts";

import { useProposalEligibility, useReadinessRevision } from "./useWorkItemObservation.ts";
import {
  type ActivityDraft,
  type ActivityDraftUpdate,
  type EvidenceSelection,
  exactReadinessPackageDocuments,
  lifecycleArtifactLabel,
  materialPresentationStateLabel,
  type ProjectRecoveryTarget,
  type ProposalSelection,
  projectReadinessBlockers,
  type ReadinessRecoveryDestination,
  type RunEventDetailSelection,
  readinessOutcomeLabel,
  readinessRecoveryDestination,
  runIsActive,
  runStatusLabel,
  type WorkflowMaterial,
} from "./workbench-presentation.ts";

const ReadinessReturnTargetNotice = ({ target }: { target: ReadinessReturnTarget }) => (
  <WorkbenchNotice
    tone="info"
    title="Exact defect owner for human Return"
    description={
      <>
        Finding {target.findingId} names {target.repositoryPath} ({target.role}, {target.artifactRefId}) as the artifact
        to correct in {target.owner}. The Return selector is preset to that owner; the human decision remains required.
      </>
    }
  />
);

export const ReadinessWorkspace = ({
  workItem,
  prospectiveArtifacts,
  prospectivePending,
  reachedStages,
  runs,
  runEvents,
  decisions,
  decisionsReady,
  proposalDecision,
  assessmentCurrent,
  artifacts,
  currentLifecycleArtifacts,
  currentArtifactRefId,
  material,
  materialStateForArtifact,
  reviewNotice,
  failureEvent,
  reviewAction,
  returnAction,
  currentRunId,
  currentInteraction,
  currentCancellationAdmitted,
  currentAttention,
  focusedRequiredInputEventId,
  activityDraft,
  onActivityDraftChange,
  mutationsDisabled = false,
  returnMutationsDisabled = mutationsDisabled,
  onRequiredInputFocused,
  onSelectMaterial,
  onOpenArtifactEvidence,
  onOpenEvidence,
  onOpenProposalReview,
  onOpenEventDetail,
  timelineView,
  onTimelineViewChange,
  onReturnFromTransient,
  onContextDocumentChange,
  onMutationRefresh,
  onMutationError,
}: Readonly<{
  workItem: WorkItem;
  prospectiveArtifacts: readonly ArtifactRef[] | undefined;
  prospectivePending: boolean;
  reachedStages: ReadonlySet<WorkStage>;
  runs: readonly Run[];
  runEvents: readonly RunEvent[];
  decisions: readonly WorkItemDecision[];
  decisionsReady: boolean;
  proposalDecision: ProposalDecision;
  assessmentCurrent: boolean;
  artifacts: readonly ArtifactRef[];
  currentLifecycleArtifacts: readonly ArtifactRef[];
  currentArtifactRefId: ArtifactRef["id"] | null;
  material: WorkflowMaterial;
  materialState: MaterialPresentationState | null;
  materialStateForArtifact: (artifact: ArtifactRef) => MaterialPresentationState | null;
  reviewNotice?: ReactNode;
  failureEvent: RunEvent | undefined;
  reviewAction?: ReactNode;
  returnAction?: ReactNode;
  currentRunId: Run["id"] | null;
  currentInteraction: StageRunInteraction | null;
  currentCancellationAdmitted: boolean;
  currentAttention: CurrentAttentionTag;
  focusedRequiredInputEventId: RunEvent["id"] | null;
  activityDraft: ActivityDraft | null;
  onActivityDraftChange: ActivityDraftUpdate;
  mutationsDisabled?: boolean;
  returnMutationsDisabled?: boolean;
  onRequiredInputFocused: (eventId: RunEvent["id"]) => void;
  onSelectMaterial: (material: WorkflowMaterial) => void;
  onOpenArtifactEvidence: (artifactId: ArtifactRef["id"]) => void;
  onOpenEvidence: (selection: EvidenceSelection) => void;
  onOpenProposalReview: (selection: ProposalSelection) => void;
  onOpenEventDetail?: (selection: RunEventDetailSelection) => void;
  timelineView: ActivityTimelineViewState | null;
  onTimelineViewChange: (next: ActivityTimelineViewState) => void;
  onReturnFromTransient: () => void;
  onContextDocumentChange: (path: string | null, sha256: Sha256 | null) => void;
  onMutationRefresh: (acceptedEvent?: RunEvent) => Promise<void>;
  onMutationError?: (error: unknown, settled?: boolean) => void;
}>) => {
  const stageRuns = [...runs]
    .filter((run) => run.role === "STAGE" && run.stage === "R3")
    .sort(
      (left, right) =>
        right.attempt - left.attempt ||
        right.startedAt.localeCompare(left.startedAt) ||
        right.id.localeCompare(left.id),
    );
  const latestRun = stageRuns[0] ?? null;
  const selectedRun =
    material.kind === "STAGE_RUN" ? (stageRuns.find((run) => run.id === material.runId) ?? null) : latestRun;
  // Direct human acceptance can establish the reviewed artifact without a Run.
  const latestReviewSelected = material.kind !== "STAGE_RUN" || (selectedRun !== null && selectedRun === latestRun);
  const humanCompletion =
    latestReviewSelected && workItem.stage !== "R3"
      ? humanAcceptedStageCompletion(workItem, "R3", decisions, runEvents, artifacts)
      : null;
  const completion =
    humanCompletion ?? (selectedRun === null ? null : admittedStageCompletion(workItem.id, selectedRun, runEvents));
  const matchingArtifacts =
    completion === null
      ? []
      : artifacts.filter(
          (artifact) =>
            artifact.id === completion.artifactRefIds[0] &&
            artifact.workItemId === workItem.id &&
            artifact.role === "R3",
        );
  const readinessArtifact = matchingArtifacts.length === 1 ? matchingArtifacts[0]! : null;
  const readinessReturnTarget = selectedRun ? admittedReadinessReturnTarget(workItem.id, selectedRun, runEvents) : null;
  const [repairPending, setRepairPending] = useState(false);
  const [repairFailure, setRepairFailure] = useState<{ proposalId: RunEvent["id"]; message: string } | null>(null);
  const revision =
    workItem.stage !== "R3" || proposalDecision.tag === "NONE"
      ? undefined
      : runEvents.find((event) => event.id === proposalDecision.proposalEventId);
  const {
    proposal,
    bases,
    postimages,
    reviewRevisionId,
    error: baseError,
    pending: loadingBases,
  } = useReadinessRevision(workItem.id, revision, currentLifecycleArtifacts);
  const assessment = proposal?.assessment;
  const inspectionDraft =
    latestReviewSelected && !completion && !revision && workItem.stage === "AWAITING_SIGNOFF"
      ? currentLifecycleArtifacts.find((ref) => ref.workItemId === workItem.id && ref.role === "R3")
      : undefined;
  const displayArtifact = readinessArtifact ?? inspectionDraft;
  const selectedReviewId = assessment?.reviewRevisionId ?? displayArtifact?.id ?? null;
  const publishing = assessment?.result === "FINDINGS" && proposalDecision.tag === "ADOPTION_IN_PROGRESS";
  const reviewOpen =
    workItem.stage === "R3" &&
    workItem.status === "ACTIVE" &&
    selectedRun?.id === currentRunId &&
    currentInteraction?.tag === "OPEN" &&
    decisionsReady &&
    assessmentCurrent &&
    proposalDecision.tag === "PENDING";
  const readinessContentQuery = useQuery({
    queryKey: workbenchQueryKeys.artifactContent(selectedReviewId),
    enabled: selectedReviewId !== null,
    queryFn: () => api.readArtifactContent(selectedReviewId!),
    select: (bytes: Uint8Array) =>
      decodeLifecycleContent("R3", workItem.schemaId, new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
  });
  const review = readinessContentQuery.data ?? null;
  // S-05/c: Project-specific recovery destinations are derived only from the
  // sole S-05/a readiness mapping. The WorkItem's Project is admitted only as
  // one exact registered READY root; a reused id, ATTENTION or disconnected
  // repository yields no Project recovery link and no global fallback.
  const configQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsConfig,
    queryFn: api.getOrderConfigV5State,
  });
  const repositoriesQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsRepositories,
    queryFn: api.getConnectedRepositories,
    refetchInterval: proposal?.registration && !publishing ? 2000 : false,
  });
  const manifestCurrent =
    !proposal?.registration ||
    (repositoriesQuery.isSuccess &&
      repositoriesQuery.data.some(
        (repository) =>
          repository.projectId === workItem.projectId &&
          repository.repositoryRoot === workItem.repositoryRoot &&
          repository.manifestSha256 === proposal.registration?.baseSha256,
      ));
  const canRequestProof =
    reviewOpen &&
    !mutationsDisabled &&
    !repairPending &&
    !activityDraft &&
    assessment?.result === "FINDINGS" &&
    reviewRevisionId !== null &&
    review !== null &&
    manifestCurrent;
  const sequence = runEvents.findLast((event) => event.runId === selectedRun?.id)?.sequence ?? 0;
  const repairProof = useProposalEligibility(revision, selectedRun?.id ?? null, sequence, canRequestProof);
  const canAccept = repairProof.matches;
  const installationReadinessQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsReadiness,
    queryFn: api.getInstallationReadiness,
  });
  const projectRecoveryTarget: ProjectRecoveryTarget | null = (() => {
    const state = configQuery.data;
    const repositories = repositoriesQuery.data;
    if (state === undefined || repositories === undefined) return null;
    const exact = installedProjects(state.config, repositories).filter(
      (row) =>
        row.projectId === workItem.projectId &&
        row.repositoryRoot === workItem.repositoryRoot &&
        row.status === "READY",
    );
    return exact.length === 1 ? { projectId: exact[0]!.projectId, repositoryRoot: exact[0]!.repositoryRoot } : null;
  })();
  const projectRecoveryDestinations: readonly ReadinessRecoveryDestination[] = projectReadinessBlockers(
    installationReadinessQuery.data,
    projectRecoveryTarget,
  )
    .map((blocker) => readinessRecoveryDestination(blocker, projectRecoveryTarget))
    .filter((destination) => destination.owner === "PROJECT");

  const outcome =
    completion?.completion.stage === "R3" &&
    readinessArtifact !== null &&
    readinessContentQuery.isSuccess &&
    review !== null
      ? completion.completion.outcome
      : null;

  const reviewFailed = latestRun?.status === "FAILED" || latestRun?.status === "BLOCKED";
  const correctionRecorded =
    latestRun?.status === "CANCELLED" &&
    decisions.some((receipt) => {
      const event = receipt.event;
      return (
        event.tag === "READINESS_REPAIR_RECORDED" &&
        runEvents.some((member) => member.runId === latestRun.id && member.id === event.consentEventId)
      );
    });
  const reassessment = runEvents.some(
    (event) =>
      event.runId === latestRun?.id &&
      event.event.tag === "STAGE_STARTED" &&
      "reassessmentReceiptId" in event.event &&
      event.event.reassessmentReceiptId !== undefined,
  );
  const verdict = publishing
    ? "Applying findings"
    : correctionRecorded || (reassessment && reviewFailed)
      ? "Changes applied. Review incomplete."
      : outcome !== null
        ? readinessOutcomeLabel(outcome)
        : latestRun === null
          ? "Not started"
          : latestRun.status === "BLOCKED"
            ? "Blocked"
            : latestRun.status === "FAILED"
              ? "Review failed"
              : latestRun.status === "CANCELLED"
                ? "Review cancelled"
                : assessment?.result === "FINDINGS"
                  ? "Findings to review"
                  : assessment?.result === "CLEAR"
                    ? "No current findings"
                    : latestRun.status === "COMPLETED"
                      ? "No recorded verdict"
                      : reassessment
                        ? "Reassessing changes"
                        : "Review in progress";
  const readyForSignoff = outcome !== null && verdict === "Ready for sign-off";
  const verdictTone = readyForSignoff
    ? "success"
    : outcome !== null
      ? "warning"
      : latestRun?.status === "BLOCKED" || latestRun?.status === "FAILED"
        ? "danger"
        : latestRun === null || latestRun.status === "CANCELLED"
          ? "neutral"
          : latestRun.status === "COMPLETED"
            ? "warning"
            : "info";
  const verdictDescription = publishing
    ? "Some documents may already have changed. Publication must finish before review resumes."
    : reviewFailed
      ? failureEvent?.runId === latestRun?.id && failureEvent !== undefined
        ? runEventPresentation(failureEvent).detail
        : latestRun?.terminalClassification?.replaceAll("_", " ").toLowerCase()
      : correctionRecorded
        ? "Waiting for an independent review of the updated documents."
        : readyForSignoff
          ? "The package passed readiness review. Human authorization takes place in Approval."
          : outcome !== null
            ? outcome.startsWith("RETURN_TO_")
              ? "The upstream stage owns the next change."
              : "The review did not establish readiness for sign-off."
            : assessment?.result === "FINDINGS"
              ? "Refine the findings in chat or accept the complete set."
              : assessment?.result === "CLEAR"
                ? "No current findings. Advancement requires a valid delivery plan."
                : latestRun === null
                  ? "Start the independent review of the exact package."
                  : "Waiting for an assessment.";

  const approvalHistoryQuery = useQuery({
    queryKey: workbenchQueryKeys.approvals(workItem.id),
    queryFn: () => api.listApprovals(workItem.id),
    enabled: readinessArtifact !== null,
  });
  const matchingApproval =
    readinessArtifact === null
      ? null
      : (approvalHistoryQuery.data?.find(
          (approval) => approval.workItemId === workItem.id && approval.r3ArtifactRefId === readinessArtifact.id,
        ) ?? null);
  const signedClosureQuery = useQuery({
    queryKey: workbenchQueryKeys.approvalArtifacts(workItem.id, matchingApproval?.id ?? null),
    queryFn: () => {
      if (matchingApproval === null) throw new TypeError("exact Approval identity required");
      return api.listApprovalArtifacts(workItem.id, matchingApproval.id);
    },
    enabled: matchingApproval !== null,
    retry: false,
    placeholderData: keepPreviousData,
  });
  // The prospective hash belongs only to the latest R3 attempt at the
  // current sign-off stage. Earlier selected attempts use their exact signed
  // Approval membership, even while a newer package is awaiting sign-off.
  const currentProspectiveReview = workItem.stage === "AWAITING_SIGNOFF" && latestReviewSelected;
  // Before any review has established a verdict, current upstream documents
  // are inspection inputs, not a claim about a reviewed dependency closure.
  const beforeReview = workItem.stage === "R3" && latestRun === null;
  const currentInputs = workItem.stage === "R3" && readinessArtifact === null;
  const packageArtifacts = currentInputs
    ? currentLifecycleArtifacts.filter(
        (artifact) =>
          artifact.workItemId === workItem.id &&
          (artifact.role === "R1" || artifact.role === "R2" || artifact.role === "DESIGN" || artifact.role === "PLAN"),
      )
    : readinessArtifact === null
      ? null
      : currentProspectiveReview
        ? prospectiveArtifacts !== undefined
          ? exactReadinessPackageDocuments(readinessArtifact, prospectiveArtifacts)
          : null
        : matchingApproval !== null && signedClosureQuery.isSuccess
          ? exactReadinessPackageDocuments(readinessArtifact, signedClosureQuery.data)
          : null;
  // Only cold absence shows the settling text. A background refetch keeps the
  // last exact closure mounted, and a settled terminal error leaves the
  // unavailable state rather than a perpetual loading indicator.
  const packagePending =
    readinessArtifact !== null &&
    ((approvalHistoryQuery.data === undefined && approvalHistoryQuery.isPending) ||
      (currentProspectiveReview
        ? prospectivePending
        : matchingApproval !== null && signedClosureQuery.data === undefined && signedClosureQuery.isPending));

  const selectedSupportingArtifact =
    material.kind === "SUPPORTING_DOCUMENT"
      ? (artifacts.find((artifact) => artifact.id === material.artifactId) ?? null)
      : null;

  const selectedSupportingMaterialState =
    selectedSupportingArtifact === null ? null : materialStateForArtifact(selectedSupportingArtifact);

  const reviewMaterial =
    review !== null ? (
      <div data-testid="readiness-findings">
        {review.body.findings.length === 0 ? (
          <p>No current findings. You can continue the conversation.</p>
        ) : (
          review.body.findings.map((finding) => (
            <section key={finding.id}>
              <h3>
                {finding.id} · {finding.owner}
              </h3>
              <WorkbenchProse>{finding.explanation}</WorkbenchProse>
              <details>
                <summary>Finding evidence</summary>
                <pre>{JSON.stringify(finding.evidence, null, 2)}</pre>
              </details>
            </section>
          ))
        )}
      </div>
    ) : selectedReviewId && readinessContentQuery.isPending ? (
      <WorkbenchState kind="loading" title="Loading readiness findings…" />
    ) : review !== null || readinessContentQuery.isError ? (
      <WorkbenchState
        kind="error"
        title="Readiness findings unavailable"
        description="Inspect the full review or ask for a complete revision in chat."
      />
    ) : reviewFailed || correctionRecorded ? null : (
      <WorkbenchState kind="empty" title="No review findings yet" />
    );

  // Required-input attention is the canonical current-attention decision; the
  // browser only combines it with the selected material identity.
  const requiredInputOwnsAttention =
    workItem.stage === "R3" &&
    material.kind === "STAGE_RUN" &&
    material.runId === currentRunId &&
    currentAttention === "REQUIRED_INPUT";

  // An adopted R3 draft is inspectable before conformance. It is not a
  // completed verdict or an exact reviewed package.
  const currentDialogue = workItem.stage === "R3" && material.kind === "STAGE_RUN" && material.runId === currentRunId;
  const adoptedDraftEvent = currentDialogue
    ? runEvents.findLast(
        (event) =>
          event.runId === currentRunId &&
          event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
          event.event.disposition === "ADOPTED",
      )
    : undefined;
  const adoptedDraftId =
    adoptedDraftEvent?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
      ? adoptedDraftEvent.event.adoptedArtifactRefId
      : null;
  const currentDraft =
    adoptedDraftId === null
      ? null
      : (currentLifecycleArtifacts.find(
          (artifact) => artifact.id === adoptedDraftId && artifact.workItemId === workItem.id && artifact.role === "R3",
        ) ?? null);
  const draftMaterialState = currentDraft === null ? null : materialStateForArtifact(currentDraft);

  const selectedSecondary = (() => {
    switch (material.kind) {
      case "READINESS_REVIEW":
      case "STAGE_RUN": {
        const runId = material.kind === "STAGE_RUN" ? material.runId : currentRunId;
        if (runId === null || (material.kind === "READINESS_REVIEW" && workItem.stage !== "R3")) return null;
        return (
          <StageRunMaterial
            inReview={material.kind === "READINESS_REVIEW"}
            workItem={workItem}
            reachedStages={reachedStages}
            decisions={decisions}
            decisionsReady={decisionsReady}
            stage="R3"
            runs={runs}
            runEvents={runEvents}
            artifacts={artifacts}
            selectedRunId={runId}
            stateNotice={currentDialogue ? reviewNotice : undefined}
            stateAction={currentDialogue ? reviewAction : undefined}
            companion={
              requiredInputOwnsAttention && proposal !== null ? (
                <WorkbenchDisclosure
                  label="Current assessment"
                  content={review ? <RevisionProse content={review} /> : null}
                />
              ) : currentDraft === null ? undefined : (
                <WorkbenchSectionHeader
                  title="Governed readiness draft"
                  description={
                    draftMaterialState === null
                      ? "Adopted — conformance required"
                      : materialPresentationStateLabel(draftMaterialState)
                  }
                  action={
                    <WorkbenchAction
                      label="Read readiness review"
                      icon={<WorkbenchIcon name="document" />}
                      iconOnly
                      tone="ghost"
                      onClick={() => onSelectMaterial({ kind: "SUPPORTING_DOCUMENT", artifactId: currentDraft.id })}
                    />
                  }
                />
              )
            }
            currentRunId={workItem.stage === "R3" ? currentRunId : null}
            currentArtifactRefId={currentDialogue ? currentArtifactRefId : null}
            currentInteraction={workItem.stage === "R3" ? currentInteraction : null}
            currentCancellationAdmitted={workItem.stage === "R3" && currentCancellationAdmitted}
            currentAttention={currentAttention}
            focusedRequiredInputEventId={focusedRequiredInputEventId}
            activityDraft={activityDraft}
            onActivityDraftChange={onActivityDraftChange}
            mutationsDisabled={mutationsDisabled || repairPending || publishing}
            returnMutationsDisabled={returnMutationsDisabled}
            onRequiredInputFocused={onRequiredInputFocused}
            onSelectedRunChange={(runId) => onSelectMaterial({ kind: "STAGE_RUN", runId })}
            onOpenEvidence={onOpenEvidence}
            onOpenProposalReview={onOpenProposalReview}
            onOpenEventDetail={onOpenEventDetail}
            timelineView={timelineView}
            onTimelineViewChange={onTimelineViewChange}
            onMutationRefresh={onMutationRefresh}
            onMutationError={onMutationError}
          />
        );
      }
      case "SUPPORTING_DOCUMENT":
        return selectedSupportingArtifact === null ? (
          <WorkbenchState kind="empty" title="Supporting document is no longer current" />
        ) : (
          <ReadOnlyLifecycleDocumentMaterial
            workItem={workItem}
            artifact={selectedSupportingArtifact}
            materialState={selectedSupportingMaterialState}
            onOpenArtifactEvidence={onOpenArtifactEvidence}
            onContextDocumentChange={onContextDocumentChange}
          />
        );

      case "EVIDENCE":
        return <EvidenceViewer selection={material.selection} onBack={onReturnFromTransient} />;

      default:
        return null;
    }
  })();

  if (selectedSecondary !== null && (material.kind === "STAGE_RUN" || material.kind === "SUPPORTING_DOCUMENT")) {
    return (
      <div
        className={material.kind === "SUPPORTING_DOCUMENT" ? "order-document-inspection" : "order-readiness-dialogue"}
        data-testid="review-workspace"
      >
        {requiredInputOwnsAttention ? null : (
          <div className="order-inline-actions">
            <WorkbenchAction label="Back to Readiness review" tone="ghost" onClick={onReturnFromTransient} />
          </div>
        )}
        {selectedSecondary}
      </div>
    );
  }

  if (selectedSecondary !== null && material.kind === "EVIDENCE") {
    return <div data-testid="review-workspace">{selectedSecondary}</div>;
  }

  const exactMaterialState = readinessArtifact === null ? null : materialStateForArtifact(readinessArtifact);
  const materialCurrentness =
    exactMaterialState === null ? undefined : materialPresentationStateLabel(exactMaterialState);
  const currentness = materialCurrentness === verdict ? undefined : materialCurrentness;

  const packageItems = [...(packageArtifacts ?? [])]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((artifact) => ({
      id: `package-${artifact.id}`,
      label: lifecycleArtifactLabel(artifact.role),
      action: (
        <WorkbenchAction
          label={`View ${lifecycleArtifactLabel(artifact.role)}`}
          icon={<WorkbenchIcon name="document" />}
          tone="secondary"
          onClick={() =>
            onSelectMaterial({
              kind: "SUPPORTING_DOCUMENT",
              artifactId: artifact.id,
            })
          }
        />
      ),
    }));

  const evidenceItems = stageRuns.flatMap((run) => {
    const evidence = [
      ...runEvents.filter((event) => event.runId === run.id).flatMap((event) => eventEvidence(event)),
      ...decisions.flatMap(({ event }) =>
        event.tag === "HISTORICAL_EVIDENCE" && event.runId === run.id ? event.evidence : [],
      ),
    ];
    const unique = [...new Map(evidence.map((reference) => [reference.relativePath, reference] as const)).values()];
    return unique.map((reference, index) => ({
      id: `evidence-${run.id}-${index}`,
      label: `Evidence ${index + 1} · Attempt ${run.attempt}`,
      detail: reference.mediaType,
      action: (
        <WorkbenchAction
          label={`Inspect evidence ${index + 1} from Readiness attempt ${run.attempt}`}
          icon={<WorkbenchIcon name="evidence" />}
          tone="secondary"
          onClick={() =>
            onOpenEvidence({
              kind: "EVIDENCE",
              runId: run.id,
              relativePath: reference.relativePath,
            })
          }
        />
      ),
    }));
  });
  const repairReceipts = decisions.flatMap(({ id, event, sequence }) => {
    if (event.tag !== "READINESS_REPAIR_RECORDED") return [];
    const revision = runEvents.find((entry) => entry.id === event.proposalEventId)?.event;
    const registration = revision?.tag === "ARTIFACT_PROPOSAL_CREATED" ? revision.registration : undefined;
    if (!registration && !event.members.some((member) => member.revalidate)) return [];
    return [
      <WorkbenchDisclosure
        key={id}
        label={`Accepted findings · decision ${sequence}`}
        content={
          <>
            {registration ? (
              <p>
                Registered {registration.additions.map((addition) => addition.key).join(", ")} in{" "}
                <code>pontivus-order.toml</code>
              </p>
            ) : null}
            {event.members.map((member) => (
              <p key={member.artifactRefId}>
                {member.revalidate ? "Revalidated without changing the file" : "Updated"} ·{" "}
                {lifecycleArtifactLabel(member.owner)}
              </p>
            ))}
          </>
        }
      />,
    ];
  });

  const attemptItems = stageRuns.map((run) => ({
    id: `attempt-${run.id}`,
    label: `Attempt ${run.attempt}`,
    detail: `${runStatusLabel(run.status)} · ${new Date(run.startedAt).toLocaleString()}`,
    action: (
      <WorkbenchAction
        label={`View Readiness attempt ${run.attempt}`}
        icon={<WorkbenchIcon name="dialogue" />}
        tone="secondary"
        onClick={() => onSelectMaterial({ kind: "STAGE_RUN", runId: run.id })}
      />
    ),
  }));

  const submitCorrection = async (): Promise<void> => {
    if (!canAccept || !selectedRun || !revision || reviewRevisionId === null) return;
    const command: ReadinessRepairCommand = {
      expectedStage: "R3",
      expectedDecisionSequence: decisions.at(-1)?.sequence ?? 0,
      expectedSourceRevisionId: workItem.sourceRevisionId,
      expectedRunId: selectedRun.id,
      expectedRunEventSequence: sequence,
      proposalEventId: revision.id,
      reviewRevisionId,
    };
    setRepairPending(true);
    setRepairFailure(null);
    let failure: unknown;
    try {
      await api.submitReadinessRepair(workItem.id, command);
    } catch (error) {
      failure = error;
      setRepairFailure({
        proposalId: revision.id,
        message: api.isOrderHttpRequestFailure(error)
          ? error.orderError.message
          : error instanceof Error
            ? error.message
            : String(error),
      });
    } finally {
      await onMutationRefresh().finally(() => setRepairPending(false));
    }
    if (failure !== undefined) onMutationError?.(failure, true);
  };

  return (
    <div className="order-review-workspace" data-testid="review-workspace">
      <WorkbenchReview
        title="Readiness review"
        description="Independent package readiness."
        verdict={{
          label: verdict,
          description: verdictDescription,
          tone: verdictTone,
          currentness,
        }}
        sections={[
          {
            id: "findings",
            title: outcome?.startsWith("RETURN_TO_") ? "Findings and return owner" : "Findings",
            content: (
              <>
                {reviewNotice}
                {projectRecoveryDestinations.length > 0 ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Project configuration requires attention"
                    description={
                      <>
                        Installation readiness is unresolved for this WorkItem's exact Project:{" "}
                        {projectRecoveryDestinations
                          .map((destination) =>
                            destination.owner === "PROJECT"
                              ? `${destination.section} · ${destination.project.projectId} @ ${destination.project.repositoryRoot}`
                              : "",
                          )
                          .filter((text) => text.length > 0)
                          .join(" · ")}
                        . No global or first-option Project is substituted.
                      </>
                    }
                  />
                ) : null}
                {outcome?.startsWith("RETURN_TO_") ? <strong>{readinessOutcomeLabel(outcome)}</strong> : null}
                {readinessReturnTarget !== null ? <ReadinessReturnTargetNotice target={readinessReturnTarget} /> : null}
                <div className="order-workbench-review-conversation">
                  {reviewMaterial}
                  {repairFailure !== null && repairFailure.proposalId === revision?.id ? (
                    <WorkbenchNotice
                      tone="danger"
                      title="Publication could not be confirmed"
                      description={repairFailure.message}
                    />
                  ) : null}
                  {assessment?.result === "FINDINGS" ? (
                    <>
                      {revision && proposal?.registration ? (
                        <RegistrationChange key={revision.id} proposal={proposal} />
                      ) : null}
                      {assessment.edits.map((edit, index) => (
                        <WorkbenchDisclosure
                          key={revision?.id + edit.baseArtifactRefId}
                          label={
                            edit.revalidate
                              ? `Revalidate unchanged ${lifecycleArtifactLabel(edit.owner)}`
                              : `Inspect proposed ${lifecycleArtifactLabel(edit.owner)}`
                          }
                          content={
                            <>
                              <code>{edit.postimageArtifactRefId}</code>
                              {edit.revalidate ? (
                                <p>
                                  Order will check the same document against updated inputs and record new evidence as a
                                  new revision.
                                </p>
                              ) : null}
                              {postimages[index]?.data ? (
                                <RevisionProse
                                  content={decodeLifecycleContent(
                                    edit.owner,
                                    workItem.schemaId,
                                    postimages[index]!.data!,
                                  )}
                                />
                              ) : null}
                              <WorkbenchDisclosure
                                label={edit.revalidate ? "View unchanged source" : "View exact proposed source"}
                                content={
                                  <div className="order-document-change-text">{postimages[index]?.data ?? ""}</div>
                                }
                              />
                              {!edit.revalidate && bases[index]?.data !== undefined ? (
                                <WorkbenchDisclosure
                                  label="Inspect changes"
                                  content={
                                    <DocumentChangeView
                                      content={postimages[index]?.data ?? ""}
                                      base={bases[index]?.data}
                                    />
                                  }
                                />
                              ) : null}
                            </>
                          }
                        />
                      ))}
                      {assessment.edits.length === 0 && !proposal?.registration ? (
                        <p>These findings require a separate decision or correction.</p>
                      ) : !publishing ? (
                        <>
                          {!manifestCurrent && !repositoriesQuery.isPending ? (
                            <WorkbenchNotice
                              tone="warning"
                              title="Cannot verify pontivus-order.toml"
                              description="The project manifest is unavailable or has changed. Ask for a fresh assessment in chat."
                            />
                          ) : baseError || (!loadingBases && reviewRevisionId === null) ? (
                            <WorkbenchNotice
                              tone="warning"
                              title="Cannot verify the reviewed documents"
                              description={
                                baseError instanceof Error ? baseError.message : "Ask for a fresh assessment in chat."
                              }
                            />
                          ) : activityDraft !== null ? (
                            <p>Send or discard your unsent message before accepting findings.</p>
                          ) : canRequestProof && repairProof.error ? (
                            <WorkbenchNotice
                              tone="warning"
                              title="Cannot accept findings"
                              description={
                                api.isOrderHttpRequestFailure(repairProof.error)
                                  ? repairProof.error.orderError.message
                                  : repairProof.error.message
                              }
                            />
                          ) : !reviewOpen && !repairPending ? (
                            <p>Acceptance is unavailable until the current review and its documents are confirmed.</p>
                          ) : null}
                          <div className="order-inline-actions">
                            <WorkbenchAction
                              label="Accept findings"
                              tone="primary"
                              loading={repairPending}
                              disabled={!canAccept}
                              onClick={() => void submitCorrection()}
                            />
                          </div>
                        </>
                      ) : null}
                    </>
                  ) : null}
                  {selectedSecondary}
                </div>
              </>
            ),
          },
          {
            id: "governed-review",
            title: "Governed review",
            content:
              review !== null && (proposal !== null || inspectionDraft) ? (
                <WorkbenchDisclosure
                  key={revision?.id ?? inspectionDraft?.id}
                  label={inspectionDraft ? "Read full review document" : "Read full assessment and supporting evidence"}
                  content={<RevisionProse content={review} />}
                />
              ) : readinessArtifact === null ? (
                <WorkbenchState
                  kind="empty"
                  title={
                    latestRun === null
                      ? "No governed review yet"
                      : runIsActive(latestRun)
                        ? "Readiness review is in progress"
                        : "No governed review is available"
                  }
                />
              ) : (
                <WorkbenchResourceList
                  items={[
                    {
                      id: `governed-review-${readinessArtifact.id}`,
                      label: "Readiness review document",
                      detail: "Governed findings and decision basis",
                      action: (
                        <WorkbenchAction
                          label="Read readiness review"
                          icon={<WorkbenchIcon name="document" />}
                          tone="secondary"
                          onClick={() =>
                            onSelectMaterial({
                              kind: "SUPPORTING_DOCUMENT",
                              artifactId: readinessArtifact.id,
                            })
                          }
                        />
                      ),
                    },
                  ]}
                />
              ),
          },
          {
            id: "package",
            title: beforeReview
              ? "Package documents before review"
              : currentInputs
                ? "Current package documents"
                : "Package documents",
            content:
              packageArtifacts === null ? (
                packagePending ? (
                  <WorkbenchState kind="loading" title="Resolving exact reviewed package…" />
                ) : (
                  <WorkbenchState
                    kind="empty"
                    title="Exact reviewed package unavailable"
                    description="Package membership cannot be established for this Readiness result."
                  />
                )
              ) : packageItems.length === 0 ? (
                <WorkbenchState kind="empty" title="No package documents" />
              ) : (
                <WorkbenchResourceList items={packageItems} />
              ),
          },
          {
            id: "evidence",
            title: "Evidence",
            content: (
              <>
                {repairReceipts}
                {evidenceItems.length === 0 && !repairReceipts.length ? (
                  <WorkbenchState kind="empty" title="No readiness evidence" />
                ) : evidenceItems.length ? (
                  <WorkbenchResourceList items={evidenceItems} />
                ) : null}
              </>
            ),
          },
          {
            id: "attempts",
            title: "Readiness attempts",
            content:
              attemptItems.length === 0 ? (
                <WorkbenchState kind="empty" title="No readiness attempts" />
              ) : (
                <WorkbenchResourceList items={attemptItems} />
              ),
          },
        ]}
        decisions={
          <>
            {reviewAction}
            {publishing || repairPending ? null : returnAction}
          </>
        }
      />
    </div>
  );
};
