import { Markdown } from "@astryxdesign/core/Markdown";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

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
  admittedReadinessReturnTarget,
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
import { type ActivityTimelineViewState, eventEvidence } from "./run-event-presentation.ts";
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

// The typed Run owns the verdict. Project only the governed findings into the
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
  reachedStages,
  runs,
  runEvents,
  decisions,
  artifacts,
  currentLifecycleArtifacts,
  currentArtifactRefId,
  material,
  materialStateForArtifact,
  reviewNotice,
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
  reachedStages: ReadonlySet<WorkStage>;
  runs: readonly Run[];
  runEvents: readonly RunEvent[];
  decisions: readonly WorkItemDecision[];
  artifacts: readonly ArtifactRef[];
  currentLifecycleArtifacts: readonly ArtifactRef[];
  currentArtifactRefId: ArtifactRef["id"] | null;
  material: WorkflowMaterial;
  materialState: MaterialPresentationState | null;
  materialStateForArtifact: (artifact: ArtifactRef) => MaterialPresentationState | null;
  reviewNotice?: ReactNode;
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
  const completion =
    selectedRun === null
      ? null
      : (admittedStageCompletion(workItem.id, selectedRun, runEvents) ??
        (selectedRun.id === latestRun?.id && workItem.stage !== "R3"
          ? humanAcceptedStageCompletion(workItem, "R3", decisions, runEvents, artifacts)
          : null));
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
  const readinessReturnTarget =
    selectedRun === null ? null : admittedReadinessReturnTarget(workItem.id, selectedRun, runEvents);
  // One pure core selector owns the correlated target/payload match (B9). The
  // browser only locates the RunEvent wrapper carrying that exact payload to
  // obtain its id, then narrows to the current content encoding for the exact
  // postimage bytes; no admission logic is repeated here.
  const admittedRepair =
    selectedRun === null ? null : admittedReadinessRepairProposal(workItem.id, selectedRun, runEvents);
  const repairProposalEvent =
    admittedRepair?.proposal.tag === "ARTIFACT_PROPOSAL_CREATED" && "content" in admittedRepair.proposal
      ? admittedRepair.proposal
      : null;
  const repairProposal =
    repairProposalEvent === null ? null : (runEvents.find((event) => event.event === repairProposalEvent) ?? null);
  const readinessRequiredRequestEventId =
    currentInteraction?.tag === "REQUIRED_INPUT" ? currentInteraction.requestEventId : null;
  const readinessCanReply = selectedRun !== null && currentInteraction !== null && currentInteraction.tag !== "CLOSED";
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

  const verdict =
    outcome !== null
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
  const verdictDescription = readyForSignoff
    ? "The package passed readiness review. Human authorization takes place in Approval."
    : outcome === null
      ? latestRun === null
        ? "Start the independent review of the exact package."
        : latestRun.status === "FAILED" || latestRun.status === "BLOCKED"
          ? "The review has not established readiness. Resolve the current review condition."
          : "The independent review has not yet recorded a verdict."
      : outcome.startsWith("RETURN_TO_")
        ? "Readiness returned ownership to the upstream stage named in the findings."
        : "The review did not establish readiness for sign-off.";

  const prospectivePackageQuery = useQuery({
    queryKey: workbenchQueryKeys.signoffPackage(workItem.id),
    queryFn: () => api.getSignoffPackage(workItem.id),
    enabled: readinessArtifact !== null && workItem.stage === "AWAITING_SIGNOFF",
  });
  // A background refetch must not blank already-observed content: isFetching
  // only drives explicit loading indicators, never whether data is displayed.
  const prospectiveHash =
    workItem.stage === "AWAITING_SIGNOFF" && prospectivePackageQuery.isSuccess
      ? prospectivePackageQuery.data.packageHash
      : null;
  // The closure keys follow the polled package hash / Approval id. Keep the
  // last successful exact closure mounted for presentation while the next one
  // resolves; no action is authorized from this retained membership.
  const prospectiveClosureQuery = useQuery({
    queryKey: workbenchQueryKeys.signoffPackageArtifacts(workItem.id, prospectiveHash),
    queryFn: () => {
      if (prospectiveHash === null) throw new TypeError("prospective package hash required");
      return api.listSignoffPackageArtifacts(workItem.id, prospectiveHash);
    },
    enabled: readinessArtifact !== null && prospectiveHash !== null,
    retry: false,
    placeholderData: keepPreviousData,
  });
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
  const currentProspectiveReview =
    workItem.stage === "AWAITING_SIGNOFF" && selectedRun !== null && selectedRun.id === latestRun?.id;
  // Before any review has established a verdict, current upstream documents
  // are inspection inputs, not a claim about a reviewed dependency closure.
  const beforeReview = workItem.stage === "R3" && latestRun === null;
  const packageArtifacts = beforeReview
    ? currentLifecycleArtifacts.filter(
        (artifact) =>
          artifact.workItemId === workItem.id &&
          (artifact.role === "R1" || artifact.role === "R2" || artifact.role === "DESIGN" || artifact.role === "PLAN"),
      )
    : readinessArtifact === null
      ? null
      : currentProspectiveReview
        ? prospectiveHash !== null && prospectiveClosureQuery.isSuccess
          ? exactReadinessPackageDocuments(readinessArtifact, prospectiveClosureQuery.data)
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
        ? (prospectivePackageQuery.data === undefined && prospectivePackageQuery.isPending) ||
          (prospectiveHash !== null && prospectiveClosureQuery.data === undefined && prospectiveClosureQuery.isPending)
        : matchingApproval !== null && signedClosureQuery.data === undefined && signedClosureQuery.isPending));

  const selectedSupportingArtifact =
    material.kind === "SUPPORTING_DOCUMENT"
      ? (artifacts.find((artifact) => artifact.id === material.artifactId) ?? null)
      : null;

  const selectedSupportingMaterialState =
    selectedSupportingArtifact === null ? null : materialStateForArtifact(selectedSupportingArtifact);

  const reviewMaterial =
    readinessArtifact === null ? (
      <WorkbenchState
        kind="empty"
        title={latestRun === null ? "No review findings yet" : "No recorded review findings"}
        description={
          latestRun === null
            ? "Start Readiness review to obtain the independent findings."
            : "The governed review findings will appear here when available."
        }
      />
    ) : readinessContentQuery.isPending ? (
      <WorkbenchState kind="loading" title="Loading readiness findings…" />
    ) : readinessContentQuery.isError ? (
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

  // The single consent path (design §2.2): build the guard-bound command from
  // the §2.4 source table, record the consent with requestEventId = proposal id,
  // then submit the repair carrying that consent event id. No second chat flow.
  const acceptRepair = async (): Promise<void> => {
    if (
      repairProposal === null ||
      repairProposal === undefined ||
      repairProposalEvent === null ||
      readinessReturnTarget === null ||
      selectedRun === null ||
      (workItem.stage !== "R3" && workItem.stage !== "AWAITING_SIGNOFF")
    ) {
      return;
    }
    try {
      const consentText = `Accept the exact repair proposal ${repairProposal.id}`;
      const approvals = await api.listApprovals(workItem.id);
      const decisions = await api.listWorkItemDecisions(workItem.id);
      const runEventHistory = await api.listRunEvents(selectedRun.id, 0);
      const command: Omit<ReadinessRepairCommand, "consentEventId"> = {
        expectedStage: workItem.stage,
        expectedApprovalId: approvals.at(-1)?.id ?? null,
        expectedDecisionSequence: decisions.at(-1)?.sequence ?? 0,
        expectedSourceSha256: workItem.sourceSha256,
        expectedRunId: selectedRun.id,
        expectedRunEventSequence: runEventHistory.at(-1)?.sequence ?? 0,
        expectedPackageHash:
          workItem.stage === "AWAITING_SIGNOFF" ? (await api.getSignoffPackage(workItem.id)).packageHash : null,
        target: readinessReturnTarget,
        proposalEventId: repairProposal.id,
        markdown: repairProposalEvent.content,
        justification: consentText,
      };
      const consent = await api.submitRunInput(selectedRun.id, consentText, repairProposal.id);
      await api.submitReadinessRepair(workItem.id, { ...command, consentEventId: consent.id });
      await onMutationRefresh();
    } catch (error) {
      // No canonical re-read belongs to this failure path; report it explicitly
      // unsettled rather than relying on the reporter's false default.
      onMutationError?.(error, false);
    }
  };

  // Redo after Reject (design §2.3): dispose the proposal, then ask for a
  // different exact correction on the SAME still-active R3 Run. No new Run and
  // no repair submission.
  const rejectRepair = async (): Promise<void> => {
    if (
      repairProposal === null ||
      repairProposal === undefined ||
      readinessReturnTarget === null ||
      selectedRun === null
    ) {
      return;
    }
    try {
      await api.rejectProposal(repairProposal.id);
      await api.submitRunInput(
        selectedRun.id,
        `Propose a different exact correction for finding ${readinessReturnTarget.findingId}`,
        null,
      );
      await onMutationRefresh();
    } catch (error) {
      // No canonical re-read belongs to this failure path; report it explicitly
      // unsettled rather than relying on the reporter's false default.
      onMutationError?.(error, false);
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
                {repairProposal?.event.tag === "ARTIFACT_PROPOSAL_CREATED" && "content" in repairProposal.event ? (
                  <WorkbenchNotice
                    tone="info"
                    title="Exact repair proposal"
                    description={
                      <>
                        <code>{repairProposal.event.targetPath}</code> · proposal {repairProposal.id}. Confirm it in the
                        reply below to authorize the repair; no other bytes are admitted.
                        <Markdown>{repairProposal.event.content}</Markdown>
                      </>
                    }
                  />
                ) : null}
                {repairProposalEvent !== null && selectedRun !== null && runIsActive(selectedRun) ? (
                  <div className="order-inline-actions">
                    <WorkbenchAction
                      label="Accept"
                      tone="primary"
                      disabled={mutationsDisabled}
                      onClick={() => {
                        void acceptRepair();
                      }}
                    />
                    <WorkbenchAction
                      label="Reject"
                      tone="secondary"
                      disabled={mutationsDisabled}
                      onClick={() => {
                        void rejectRepair();
                      }}
                    />
                  </div>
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
                    onError={(error) => {
                      onMutationError?.(error, false);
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
            title: beforeReview ? "Package documents before review" : "Package documents",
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
