import type { ReactNode } from "react";
import type {
  ArtifactRef,
  Run,
  RunEvent,
  Sha256,
  WorkItem,
  WorkItemDecision,
  WorkStage,
} from "../../src/core/contracts.ts";
import { priorStagesForStage } from "../../src/core/governance.ts";
import type { StageRunInteraction } from "../../src/core/stage-admission";
import { currentLifecycleOutput } from "../../src/core/stage-admission.ts";
import type { CurrentAttentionTag, MaterialPresentationState } from "../../src/core/workflow-observation";
import { StageRunMaterial } from "./ActivityWorkspace.tsx";
import {
  LifecycleDocumentMaterial,
  ReadOnlyLifecycleDocumentMaterial,
  SourceDocumentMaterial,
} from "./DocumentWorkspace.tsx";
import { EvidenceViewer } from "./EvidenceViewer.tsx";
import { ProposalReview } from "./ProposalReview.tsx";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchIcon } from "./primitives/WorkbenchIcon.tsx";
import { WorkbenchResourceList } from "./primitives/WorkbenchResourceList.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import type { ActivityTimelineViewState } from "./run-event-presentation.ts";
import type { useWorkItemCoreObservation } from "./useWorkItemObservation.ts";
import {
  type ActivityDraft,
  type ActivityDraftUpdate,
  type EvidenceSelection,
  lifecycleArtifactLabel,
  materialPresentationStateLabel,
  type ProposalSelection,
  type RunEventDetailSelection,
  runStatusLabel,
  type WorkflowMaterial,
} from "./workbench-presentation.ts";

export type SharedPreSignoffStage = "R1" | "R2" | "DESIGN" | "PLAN";

type RelatedMaterialItem = Readonly<{
  id: string;
  label: string;
  description?: string;
  statusLabel?: string;
  selected: boolean;
  onSelect: () => void;
}>;

const documentLabel = (stage: SharedPreSignoffStage): string =>
  stage === "R1"
    ? "Research document"
    : stage === "R2"
      ? "Requirements document"
      : stage === "DESIGN"
        ? "Solution design document"
        : "Implementation plan document";
export const PreSignoffStageWorkspace = ({
  workItem,
  sourceQuery,
  reachedStages,
  decisions,
  decisionsReady,
  stage,
  runs,
  runEvents,
  artifacts,
  currentArtifacts,
  currentArtifactRefId,
  material,
  materialState,
  materialStateForArtifact,
  documentAttention,
  historicalReturn,
  stateNotice,
  stateAction,
  currentRunId,
  currentInteraction,
  currentCancellationAdmitted,
  currentAttention,
  focusedRequiredInputEventId,
  activityDraft,
  onActivityDraftChange,
  mutationsDisabled = false,
  returnMutationsDisabled = mutationsDisabled,
  authoringMutationsDisabled = false,
  settledWriteFence = null,
  authoringBlockedReason,
  onRequiredInputFocused,
  onSelectMaterial,
  onDirtyChange,
  onOpenArtifactEvidence,
  onOpenEvidence,
  onOpenProposalReview,
  onOpenEventDetail,
  timelineView,
  onTimelineViewChange,
  onOpenSupportingMaterial,
  onReturnFromTransient,
  onProposalDecisionSettled,
  onContextDocumentChange,
  onMutationRefresh,
  onMutationError,
}: Readonly<{
  workItem: WorkItem;
  sourceQuery: ReturnType<typeof useWorkItemCoreObservation>["sourceQuery"];
  reachedStages: ReadonlySet<WorkStage>;
  decisions: readonly WorkItemDecision[];
  decisionsReady: boolean;
  stage: SharedPreSignoffStage;
  runs: readonly Run[];
  runEvents: readonly RunEvent[];
  artifacts: readonly ArtifactRef[];
  currentArtifacts: readonly ArtifactRef[];
  currentArtifactRefId?: ArtifactRef["id"] | null;
  material: WorkflowMaterial;
  materialState: MaterialPresentationState | null;
  materialStateForArtifact: (artifact: ArtifactRef) => MaterialPresentationState | null;
  documentAttention?: ReactNode;
  historicalReturn?: ReactNode;
  stateNotice?: ReactNode;
  stateAction?: ReactNode;
  currentRunId: Run["id"] | null;
  currentInteraction: StageRunInteraction | null;
  currentCancellationAdmitted: boolean;
  currentAttention: CurrentAttentionTag;
  focusedRequiredInputEventId: RunEvent["id"] | null;
  activityDraft: ActivityDraft | null;
  onActivityDraftChange: ActivityDraftUpdate;
  mutationsDisabled?: boolean;
  returnMutationsDisabled?: boolean;
  authoringMutationsDisabled?: boolean;
  settledWriteFence?: import("../../src/core/stage-admission.ts").SettledStageWriteFence | null;
  authoringBlockedReason?: string;
  onRequiredInputFocused: (eventId: RunEvent["id"]) => void;
  onSelectMaterial: (material: WorkflowMaterial) => void;
  onDirtyChange: (dirty: boolean) => void;
  onOpenArtifactEvidence: (artifactId: ArtifactRef["id"]) => void;
  onOpenEvidence: (selection: EvidenceSelection) => void;
  onOpenProposalReview: (selection: ProposalSelection) => void;
  onOpenEventDetail?: (selection: RunEventDetailSelection) => void;
  timelineView: ActivityTimelineViewState | null;
  onTimelineViewChange: (next: ActivityTimelineViewState) => void;
  onOpenSupportingMaterial: (material: WorkflowMaterial) => void;
  onReturnFromTransient: () => void;
  onProposalDecisionSettled: () => void;
  onContextDocumentChange: (path: string | null, sha256: Sha256 | null) => void;
  onMutationRefresh: (acceptedEvent?: RunEvent) => Promise<void>;
  onMutationError?: (error: unknown) => void;
}>) => {
  const stageRuns = [...runs]
    .filter((run) => run.role === "STAGE" && run.stage === stage)
    .sort((a, b) => b.attempt - a.attempt || b.startedAt.localeCompare(a.startedAt) || b.id.localeCompare(a.id));
  const stageArtifact = currentLifecycleOutput(workItem.id, stage, currentArtifacts);
  const upstream = [...priorStagesForStage(stage)].reverse().flatMap((role) => {
    const artifact = currentLifecycleOutput(workItem.id, role, currentArtifacts);
    return artifact === null ? [] : [artifact];
  });

  const items: RelatedMaterialItem[] = [
    ...stageRuns.map((run) => ({
      id: `run-${run.id}`,
      label: runEvents.some(
        (event) =>
          event.runId === run.id && event.event.tag === "STAGE_STARTED" && "acceptedDecisionEventId" in event.event,
      )
        ? `Accepted conformance · Run ${run.attempt}`
        : `Attempt ${run.attempt}`,
      description: new Date(run.startedAt).toLocaleString(),
      statusLabel: runStatusLabel(run.status),
      selected: material.kind === "STAGE_RUN" && material.runId === run.id,
      onSelect: () => onSelectMaterial({ kind: "STAGE_RUN", runId: run.id }),
    })),
    ...(stageArtifact === null
      ? []
      : [
          {
            id: `document-${stageArtifact.id}`,
            label: documentLabel(stage),
            description: "Governed current-stage material",
            statusLabel: materialState === null ? undefined : materialPresentationStateLabel(materialState),
            selected: material.kind === "STAGE_DOCUMENT" && material.artifactId === stageArtifact.id,
            onSelect: () => onSelectMaterial({ kind: "STAGE_DOCUMENT", artifactId: stageArtifact.id }),
          },
        ]),
    {
      id: "source",
      label: "Work request",
      description: workItem.stage === stage ? "Work request source" : "Read-only source context",
      selected: material.kind === "SOURCE_DOCUMENT",
      onSelect: () => onOpenSupportingMaterial({ kind: "SOURCE_DOCUMENT" }),
    },
    ...upstream.map((artifact) => ({
      id: `supporting-${artifact.id}`,
      label: lifecycleArtifactLabel(artifact.role),
      description: "Read-only upstream authority",
      statusLabel: (() => {
        const state = materialStateForArtifact(artifact);
        return state === null ? undefined : materialPresentationStateLabel(state);
      })(),
      selected: material.kind === "SUPPORTING_DOCUMENT" && material.artifactId === artifact.id,
      onSelect: () => onOpenSupportingMaterial({ kind: "SUPPORTING_DOCUMENT", artifactId: artifact.id }),
    })),
  ];
  const supportingResources = items.filter(
    (item) =>
      item.selected !== true &&
      !(
        stage === "R1" &&
        material.kind === "STAGE_RUN" &&
        stageArtifact !== null &&
        item.id === `document-${stageArtifact.id}`
      ),
  );
  const supportingItems = supportingResources.map((item) => ({
    id: item.id,
    label: item.label,
    detail: [item.description, item.statusLabel].filter(Boolean).join(" · ") || undefined,
    action: (
      <WorkbenchAction
        label={`View ${item.label}`}
        icon={<WorkbenchIcon name={item.id.startsWith("run-") ? "dialogue" : "document"} />}
        iconOnly={material.kind === "STAGE_RUN"}
        tone={material.kind === "STAGE_RUN" ? "ghost" : "secondary"}
        onClick={item.onSelect}
      />
    ),
  }));
  const supportingMaterial =
    supportingItems.length === 0 ? undefined : (
      <WorkbenchSection title="Related material" content={<WorkbenchResourceList items={supportingItems} />} />
    );
  const dialogueItems =
    stage === "R1" && stageArtifact !== null
      ? [
          {
            id: `research-${stageArtifact.id}`,
            label: "Research document",
            detail:
              materialState === null
                ? "Current governed Research material"
                : materialPresentationStateLabel(materialState),
            action: (
              <WorkbenchAction
                label="View Research document"
                icon={<WorkbenchIcon name="document" />}
                iconOnly
                tone="ghost"
                onClick={() => onSelectMaterial({ kind: "STAGE_DOCUMENT", artifactId: stageArtifact.id })}
              />
            ),
          },
          ...supportingItems,
        ]
      : supportingItems;
  // One compact bounded resource list owns every related-resource action,
  // including the single-item case; no oversized section-header duplicate.
  const dialogueSupport = dialogueItems.length === 0 ? undefined : <WorkbenchResourceList items={dialogueItems} />;

  const primary = (() => {
    switch (material.kind) {
      case "STAGE_RUN":
        return (
          <StageRunMaterial
            workItem={workItem}
            reachedStages={reachedStages}
            decisions={decisions}
            decisionsReady={decisionsReady}
            stage={stage}
            runs={runs}
            runEvents={runEvents}
            artifacts={artifacts}
            currentArtifactRefId={currentArtifactRefId ?? null}
            companion={dialogueSupport}
            selectedRunId={material.runId}
            currentRunId={workItem.stage === stage ? currentRunId : null}
            currentInteraction={workItem.stage === stage ? currentInteraction : null}
            currentCancellationAdmitted={workItem.stage === stage && currentCancellationAdmitted}
            currentAttention={currentAttention}
            focusedRequiredInputEventId={focusedRequiredInputEventId}
            activityDraft={activityDraft}
            onActivityDraftChange={onActivityDraftChange}
            stateNotice={stateNotice}
            stateAction={stateAction}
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
      case "STAGE_DOCUMENT": {
        const artifact = artifacts.find((candidate) => candidate.id === material.artifactId);
        const state = artifact === undefined ? null : materialStateForArtifact(artifact);
        return artifact === undefined ? (
          <WorkbenchState
            kind="error"
            title="Selected lifecycle document unavailable"
            description={material.artifactId}
          />
        ) : stageArtifact?.id !== artifact.id ? (
          <ReadOnlyLifecycleDocumentMaterial
            workItem={workItem}
            artifact={artifact}
            materialState={state}
            onOpenArtifactEvidence={onOpenArtifactEvidence}
            onContextDocumentChange={onContextDocumentChange}
          />
        ) : (
          <LifecycleDocumentMaterial
            workItem={workItem}
            artifact={artifact}
            materialState={state}
            settledWriteFence={settledWriteFence}
            mutationsDisabled={authoringMutationsDisabled}
            authoringBlockedReason={authoringBlockedReason}
            onDirtyChange={onDirtyChange}
            onOpenArtifactEvidence={onOpenArtifactEvidence}
            onContextDocumentChange={onContextDocumentChange}
            onMutationError={onMutationError}
          />
        );
      }
      case "SOURCE_DOCUMENT":
        return (
          <SourceDocumentMaterial
            workItem={workItem}
            sourceQuery={sourceQuery}
            readOnly={workItem.stage !== stage}
            settledWriteFence={settledWriteFence}
            mutationsDisabled={authoringMutationsDisabled}
            authoringBlockedReason={authoringBlockedReason}
            onDirtyChange={onDirtyChange}
            onContextDocumentChange={onContextDocumentChange}
            onMutationError={onMutationError}
          />
        );
      case "SUPPORTING_DOCUMENT": {
        const artifact = artifacts.find((candidate) => candidate.id === material.artifactId);
        const state = artifact === undefined ? null : materialStateForArtifact(artifact);
        return artifact === undefined ? (
          <WorkbenchState
            kind="error"
            title="Selected supporting document unavailable"
            description={material.artifactId}
          />
        ) : (
          <ReadOnlyLifecycleDocumentMaterial
            workItem={workItem}
            artifact={artifact}
            materialState={state}
            onOpenArtifactEvidence={onOpenArtifactEvidence}
            onContextDocumentChange={onContextDocumentChange}
          />
        );
      }
      case "PROPOSAL":
        return (
          <ProposalReview
            workItem={workItem}
            selection={{ runId: material.runId, eventId: material.eventId }}
            draftInput={{
              workItemId: workItem.id,
              stage,
              runs,
              decisions,
              events: [...runEvents].sort(
                (left, right) => left.sequence - right.sequence || left.id.localeCompare(right.id),
              ),
            }}
            currentRunId={workItem.stage === stage ? currentRunId : null}
            currentInteraction={workItem.stage === stage ? currentInteraction : null}
            mutationsDisabled={mutationsDisabled}
            onBack={onReturnFromTransient}
            onDecisionSettled={onProposalDecisionSettled}
            onMutationError={onMutationError}
          />
        );
      case "EVIDENCE":
        return <EvidenceViewer selection={material.selection} onBack={onReturnFromTransient} />;
      case "STEP_STATE":
        return (
          <>
            {stateNotice}
            <WorkbenchState
              kind="empty"
              title="This workflow step is ready"
              description="Use the current step action to start work."
              action={stateAction}
            />
          </>
        );
      case "UNREACHED":
        return (
          <WorkbenchState
            kind="empty"
            title="This workflow step has not been reached"
            description="Workflow inspection does not create or promote lifecycle state."
          />
        );
      default:
        return <WorkbenchState kind="empty" title="Selected material does not belong to this workflow step" />;
    }
  })();

  if (material.kind === "PROPOSAL")
    return (
      <>
        {historicalReturn === undefined ? null : <div className="order-inline-actions">{historicalReturn}</div>}
        {primary}
      </>
    );

  const inspectingSupportingDocument = material.kind === "SOURCE_DOCUMENT" || material.kind === "SUPPORTING_DOCUMENT";
  return (
    <section className="order-productive-stage" data-stage={stage}>
      {historicalReturn === undefined && !inspectingSupportingDocument ? null : (
        <div className="order-productive-navigation">
          {inspectingSupportingDocument ? (
            <WorkbenchAction
              label="Back to workflow context"
              icon={<WorkbenchIcon name="back" />}
              tone="ghost"
              onClick={onReturnFromTransient}
            />
          ) : null}
          {historicalReturn}
        </div>
      )}
      {material.kind === "STAGE_DOCUMENT" && historicalReturn === undefined ? documentAttention : null}
      <div className="order-productive-primary">
        {primary}
        {material.kind === "STAGE_RUN" ? null : supportingMaterial}
      </div>
    </section>
  );
};
