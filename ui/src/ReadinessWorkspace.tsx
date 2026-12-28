import { Markdown } from "@astryxdesign/core/Markdown";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { TextArea } from "@astryxdesign/core/TextArea";
import { currentReadinessFinding } from "../../src/core/canonical.ts";

import {
  type ArtifactRef,
  MarkdownTextSchema,
  type Run,
  type ReadinessRepairCommand,
  type ReadinessReturnTarget,
  type RunEvent,
  type Sha256,
  type WorkItem,
  type WorkItemDecision,
  type WorkStage,
} from "../../src/core/contracts.ts";
import {
  admittedReadinessRepairProposal,
  readinessTargetMaterialIsCurrent,
  stageRunInputIsAdmitted,
  admittedStageCompletion,
  humanAcceptedStageCompletion,
  type StageRunInteraction,
} from "../../src/core/stage-admission";
import type { CurrentAttentionTag, MaterialPresentationState } from "../../src/core/workflow-observation";

import { ActivityComposer } from "./ActivityComposer.tsx";
import { StageRunMaterial } from "./ActivityWorkspace.tsx";
import { ReadOnlyLifecycleDocumentMaterial } from "./DocumentWorkspace.tsx";
import { EvidenceViewer } from "./EvidenceViewer.tsx";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchIcon } from "./primitives/WorkbenchIcon.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchResourceList } from "./primitives/WorkbenchResourceList.tsx";
import { WorkbenchReview } from "./primitives/WorkbenchReview.tsx";
import { WorkbenchSectionHeader } from "./primitives/WorkbenchSectionHeader.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { type ActivityTimelineViewState, eventEvidence, runEventPresentation } from "./run-event-presentation.ts";
import { installedProjects } from "./settings-queries.ts";
import type { SubmittedSaveIdentity } from "./useWorkItemCommands.ts";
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

const decodeCanonicalMarkdown = (bytes: Uint8Array): string | null => {
  try {
    const parsed = MarkdownTextSchema.safeParse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

// The admitted completion owns the verdict. Project only the governed findings into the
// Findings section; the complete document stays available through its resource.
const readinessFindingsMarkdown = (markdown: string): string | null => {
  const selected: string[] = [];
  let findingsHeadingLevel: number | null = null;
  let fence: string | null = null;
  for (const line of markdown.split("\n")) {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? null;
    if (fenceMatch !== null) {
      if (fence === null) fence = fenceMatch;
      else if (fence[0] === fenceMatch[0] && fenceMatch.length >= fence.length) fence = null;
      if (findingsHeadingLevel !== null) selected.push(line);
      continue;
    }
    const heading = fence === null ? /^(#{1,6})\s+(.+?)\s*$/.exec(line) : null;
    if (heading !== null) {
      const level = heading[1]!.length;
      const label = heading[2]?.trim().toLowerCase();
      if (findingsHeadingLevel !== null && level > findingsHeadingLevel) {
        selected.push(line);
        continue;
      }
      findingsHeadingLevel =
        level >= 2 &&
        (label === "adversarial findings" ||
          label === "adversarial r3 evaluation" ||
          label === "exact defective layer/return stage when not ready" ||
          label === "findings and return owner")
          ? level
          : null;
      if (findingsHeadingLevel !== null && label === "exact defective layer/return stage when not ready") {
        selected.push("**Defective owner and return stage**");
      }
      continue;
    }
    if (findingsHeadingLevel !== null) selected.push(line);
  }
  const value = selected.join("\n").trim();
  return value.length === 0 ? null : value;
};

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
  onMutationError?: (error: unknown, settled?: boolean, submission?: SubmittedSaveIdentity) => void;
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
  const finding =
    selectedRun && selectedRun.workItemId === workItem.id ? currentReadinessFinding(selectedRun, runEvents) : null;
  const readinessReturnTarget = finding?.target ?? null;
  const reviewOpen =
    workItem.stage === "R3" &&
    workItem.status === "ACTIVE" &&
    selectedRun?.id === currentRunId &&
    currentInteraction?.tag === "OPEN" &&
    decisionsReady &&
    finding !== null;
  const admittedRepair =
    reviewOpen && selectedRun ? admittedReadinessRepairProposal(workItem.id, selectedRun, runEvents, runs) : null;
  const canRequest =
    reviewOpen &&
    selectedRun &&
    stageRunInputIsAdmitted(selectedRun, runEvents, finding.id, {
      workItemId: workItem.id,
      stage: "R3",
      runs,
      events: runEvents,
    });
  const [rationale, setRationale] = useState<{ proposalId: RunEvent["id"]; text: string } | null>(null);
  const [repairPending, setRepairPending] = useState(false);
  const justification = rationale && rationale.proposalId === admittedRepair?.proposalEventId ? rationale.text : "";
  const repairDisabled = mutationsDisabled || repairPending;
  const currentTargetActionDisabled =
    repairDisabled ||
    !readinessReturnTarget ||
    !readinessTargetMaterialIsCurrent(readinessReturnTarget, workItem.id, currentLifecycleArtifacts);
  const readinessRequiredRequestEventId =
    currentInteraction?.tag === "REQUIRED_INPUT" ? currentInteraction.requestEventId : null;
  const readinessCanReply =
    selectedRun !== null &&
    selectedRun.id === currentRunId &&
    (currentInteraction?.tag === "OPEN" || currentInteraction?.tag === "REQUIRED_INPUT");
  const readinessContentQuery = useQuery({
    queryKey: workbenchQueryKeys.artifactContent(readinessArtifact?.id ?? null),
    queryFn: () => {
      if (readinessArtifact === null) {
        throw new TypeError("readiness artifact selection required");
      }
      return api.readArtifactContent(readinessArtifact.id);
    },
    enabled: readinessArtifact !== null,
  });
  const readinessMarkdown =
    readinessContentQuery.data === undefined ? null : decodeCanonicalMarkdown(readinessContentQuery.data);
  const findingsMarkdown = readinessMarkdown === null ? null : readinessFindingsMarkdown(readinessMarkdown);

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
  });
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
    readinessMarkdown !== null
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
  const verdict = correctionRecorded
    ? "Correction applied"
    : reviewOpen
      ? "Finding requires review"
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
                : latestRun.status === "COMPLETED"
                  ? "No recorded verdict"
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
  const verdictDescription = correctionRecorded
    ? "The upstream document changed. A fresh independent review can now assess the corrected package."
    : reviewOpen
      ? "Review the finding and decide whether to request a correction or return the work to its owner."
      : readyForSignoff
        ? "The package passed readiness review. Human authorization takes place in Approval."
        : outcome === null
          ? latestRun === null
            ? "Start the independent review of the exact package."
            : latestRun.status === "FAILED" || latestRun.status === "BLOCKED"
              ? failureEvent?.runId === latestRun.id
                ? runEventPresentation(failureEvent).detail
                : latestRun.terminalClassification?.replaceAll("_", " ").toLowerCase()
              : "The independent review has not yet recorded a verdict."
          : outcome.startsWith("RETURN_TO_")
            ? "Readiness returned ownership to the upstream stage named in the findings."
            : "The review did not establish readiness for sign-off.";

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
    readinessArtifact === null && (reviewFailed || finding || correctionRecorded) ? null : readinessArtifact ===
      null ? (
      <WorkbenchState
        kind="empty"
        title={latestRun === null ? "No review findings yet" : "No recorded review findings"}
        description={
          latestRun === null
            ? "Start Readiness review to obtain the independent findings."
            : "The governed review findings will appear here when available."
        }
      />
    ) : readinessContentQuery.data === undefined && readinessContentQuery.isPending ? (
      <WorkbenchState kind="loading" title="Loading readiness findings…" />
    ) : readinessContentQuery.data === undefined && readinessContentQuery.isError ? (
      <WorkbenchState
        kind="error"
        title="Readiness findings unavailable"
        description="Use Governed review to inspect the complete readiness document."
      />
    ) : findingsMarkdown === null ? (
      <WorkbenchState
        kind="empty"
        title="No separate readiness findings were recorded"
        description="Use Governed review to inspect the complete readiness document."
      />
    ) : (
      <div>
        <Markdown contentWidth="var(--order-prose-max-width)" contentAlign="start">
          {findingsMarkdown}
        </Markdown>
      </div>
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
      case "STAGE_RUN":
        return (
          <StageRunMaterial
            workItem={workItem}
            reachedStages={reachedStages}
            decisions={decisions}
            decisionsReady={decisionsReady}
            stage="R3"
            runs={runs}
            runEvents={runEvents}
            artifacts={artifacts}
            selectedRunId={material.runId}
            stateNotice={currentDialogue ? reviewNotice : undefined}
            stateAction={currentDialogue ? reviewAction : undefined}
            companion={
              currentDraft === null ? undefined : (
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
            mutationsDisabled={mutationsDisabled}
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

  const historicalRunSelected = material.kind === "STAGE_RUN" && material.runId !== currentRunId;
  const activeDialogueSelected =
    material.kind === "STAGE_RUN" && currentInteraction !== null && currentInteraction.tag !== "CLOSED";

  if (
    selectedSecondary !== null &&
    (requiredInputOwnsAttention ||
      activeDialogueSelected ||
      historicalRunSelected ||
      material.kind === "SUPPORTING_DOCUMENT" ||
      material.kind === "PROPOSAL")
  ) {
    return (
      <div
        className={material.kind === "SUPPORTING_DOCUMENT" ? "order-document-inspection" : "order-readiness-dialogue"}
        data-testid="review-workspace"
      >
        {requiredInputOwnsAttention ? null : (
          <div className="order-inline-actions">
            {material.kind === "PROPOSAL" ? reviewAction : null}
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
    .sort((left, right) => left.repositoryPath.localeCompare(right.repositoryPath))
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
    const evidence = runEvents.filter((event) => event.runId === run.id).flatMap((event) => eventEvidence(event));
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

  const submitCorrection = async (action: "request" | "accept" | "reject"): Promise<void> => {
    if (!reviewOpen || !selectedRun || !finding) return;
    if (action === "reject" ? repairDisabled : currentTargetActionDisabled) return;
    setRepairPending(true);
    try {
      if (action === "request") {
        const received = await api.submitRunInput(
          selectedRun.id,
          `Propose an exact correction for finding ${finding.target.findingId}`,
          finding.id,
        );
        await onMutationRefresh(received);
        return;
      }
      if (!admittedRepair) return;
      if (action === "reject") {
        await api.rejectProposal(admittedRepair.proposalEventId);
      } else {
        const command: ReadinessRepairCommand = {
          expectedStage: "R3",
          expectedDecisionSequence: decisions.at(-1)?.sequence ?? 0,
          expectedSourceSha256: workItem.sourceSha256,
          expectedRunId: selectedRun.id,
          expectedRunEventSequence: runEvents.findLast((event) => event.runId === selectedRun.id)?.sequence ?? 0,
          target: admittedRepair.target,
          proposalEventId: admittedRepair.proposalEventId,
          markdown: admittedRepair.proposal.content,
          justification,
        };
        await api.submitReadinessRepair(workItem.id, command);
      }
      setRationale(null);
      await onMutationRefresh();
    } catch (error) {
      await onMutationRefresh();
      onMutationError?.(error, true);
    } finally {
      setRepairPending(false);
    }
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
                {canRequest && !admittedRepair ? (
                  <WorkbenchAction
                    label="Request correction proposal"
                    tone="secondary"
                    disabled={currentTargetActionDisabled}
                    onClick={() => void submitCorrection("request")}
                  />
                ) : null}
                {admittedRepair ? (
                  <>
                    <WorkbenchNotice
                      tone="info"
                      title="Exact repair proposal"
                      description={
                        <>
                          <code>{admittedRepair.proposal.targetPath}</code> · proposal {admittedRepair.proposalEventId}
                          <pre>{admittedRepair.proposal.content}</pre>
                        </>
                      }
                    />
                    <TextArea
                      label="Justification"
                      rows={3}
                      width="100%"
                      value={justification}
                      onChange={(text) => setRationale({ proposalId: admittedRepair.proposalEventId, text })}
                    />
                    <div className="order-inline-actions">
                      <WorkbenchAction
                        label="Accept"
                        tone="primary"
                        disabled={currentTargetActionDisabled || !justification.trim() || justification.includes("\0")}
                        onClick={() => void submitCorrection("accept")}
                      />
                      <WorkbenchAction
                        label="Reject"
                        tone="secondary"
                        disabled={repairDisabled}
                        onClick={() => void submitCorrection("reject")}
                      />
                    </div>
                  </>
                ) : null}
                {reviewMaterial}
                {readinessCanReply && selectedRun !== null ? (
                  <ActivityComposer
                    run={selectedRun}
                    pending={null}
                    focusedRequiredInputEventId={focusedRequiredInputEventId}
                    mutationsDisabled={mutationsDisabled}
                    draft={activityDraft}
                    onDraftChange={onActivityDraftChange}
                    canReply={readinessCanReply}
                    canRebindDraft
                    stateLabel="Reply to readiness finding"
                    requiredRequestEventId={readinessRequiredRequestEventId}
                    onRequiredInputFocused={onRequiredInputFocused}
                    onSubmitted={async () => {
                      await onMutationRefresh();
                    }}
                    onError={async (error) => {
                      await onMutationRefresh();
                      onMutationError?.(error, true);
                    }}
                  />
                ) : null}
              </>
            ),
          },
          {
            id: "governed-review",
            title: "Governed review",
            content:
              readinessArtifact === null ? (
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
            content:
              evidenceItems.length === 0 ? (
                <WorkbenchState kind="empty" title="No readiness evidence" />
              ) : (
                <WorkbenchResourceList items={evidenceItems} />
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
            {returnAction}
          </>
        }
      />
    </div>
  );
};
