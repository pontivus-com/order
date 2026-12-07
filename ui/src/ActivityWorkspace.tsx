import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Markdown } from "@astryxdesign/core/Markdown";
import type { Run, RunEvent } from "../../src/core/contracts.ts";
import type { CurrentAttentionTag, StageRunInteraction } from "../../src/core/lifecycle.ts";
import * as api from "./http.ts";
import { ActivityComposer } from "./ActivityComposer.tsx";
import { RunEventTimeline } from "./RunEventTimeline.tsx";
import {
  activityDraftCanRebind, conversationRunEvents, runIsActive, runStatusLabel,
  selectedRunObservation, workflowPresentation,
  type ActivityDraft, type ActivityDraftUpdate, type EvidenceSelection, type ProposalSelection,
  type ActivityTimelineViewState, type RunEventDetailSelection,
} from "./workbench-presentation.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import {
  WorkbenchDialogue, WorkbenchDialogueMessage, WorkbenchDialogueMessages,
} from "./primitives/WorkbenchDialogue.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSectionHeader } from "./primitives/WorkbenchSectionHeader.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";

export type PreSignoffStage = "R1" | "R2" | "DESIGN" | "PLAN" | "R3";

const statusTone = (status: Run["status"]): "danger" | "warning" | "success" | "info" | "neutral" =>
  status === "FAILED" || status === "BLOCKED" ? "danger" :
  status === "WAITING_FOR_INPUT" ? "warning" :
  status === "COMPLETED" ? "success" :
  status === "RUNNING" ? "info" : "neutral";

const latestStageRun = (runs: readonly Run[], stage: PreSignoffStage): Run | null =>
  [...runs].filter((run) => run.role === "STAGE" && run.stage === stage)
    .sort((a,b) => a.attempt - b.attempt || a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id)).at(-1) ?? null;

const interactionLabel = (
  run: Run,
  interaction: StageRunInteraction | null,
): string | null =>
  interaction?.tag === "PROCESSING" ? "Processing" :
  interaction?.tag === "OPEN" ? null :
  interaction?.tag === "REQUIRED_INPUT" ? "Waiting for you" :
  runStatusLabel(run.status);

const actionFailureTitle = (error: unknown): string => {
  if (!api.isOrderHttpRequestFailure(error)) return "Workflow action failed";
  switch (error.orderError.code) {
    case "SOURCE_AUTHORITY_STALE":
      return "Work request source is stale";
    case "WORK_ITEM_SOURCE_CONFLICT":
      return error.orderError.sourceDiagnostic?.code === "SOURCE_SETTLEMENT_REQUIRED"
        ? "Source publication requires settlement"
        : "Work request source conflicts with the current state";
    case "STALE_AUTHORITY":
      return "Workflow authority is stale";
    case "CURRENT_STATE_CONFLICT":
      return "Workflow state changed during the action";
    default:
      return "Workflow action failed";
  }
};

const actionFailureDescription = (error: unknown): string =>
  api.isOrderHttpRequestFailure(error)
    ? error.orderError.message
    : error instanceof Error ? error.message : String(error);

export const StageRunMaterial = ({
  stage, runs, runEvents, companion, selectedRunId, currentRunId,
  currentInteraction, currentCancellationAdmitted, currentAttention, focusedRequiredInputEventId,
  stateNotice, stateAction, activityDraft, onActivityDraftChange,
  mutationsDisabled = false, onRequiredInputFocused, onSelectedRunChange,
  onOpenEvidence, onOpenProposalReview, onOpenEventDetail, timelineView, onTimelineViewChange, onMutationRefresh, onMutationError,
}: Readonly<{
  stage: PreSignoffStage; runs: readonly Run[]; runEvents: readonly RunEvent[];
  companion?: ReactNode; selectedRunId: Run["id"] | null; currentRunId: Run["id"] | null;
  currentInteraction: StageRunInteraction | null; currentCancellationAdmitted: boolean; currentAttention: CurrentAttentionTag;
  focusedRequiredInputEventId: RunEvent["id"] | null;
  stateNotice?: ReactNode; stateAction?: ReactNode; mutationsDisabled?: boolean;
  activityDraft: ActivityDraft | null; onActivityDraftChange: ActivityDraftUpdate;
  onRequiredInputFocused: (eventId: RunEvent["id"]) => void;
  onSelectedRunChange: (runId: Run["id"]) => void;
  onOpenEvidence: (selection: EvidenceSelection) => void;
  onOpenProposalReview?: (selection: ProposalSelection) => void;
  onOpenEventDetail?: (selection: RunEventDetailSelection) => void;
  timelineView: ActivityTimelineViewState | null;
  onTimelineViewChange: (next: ActivityTimelineViewState) => void;
  onMutationRefresh: (acceptedEvent?: RunEvent) => Promise<void>;
  onMutationError?: (error: unknown) => void;
}>) => {
  const [inputError, setInputError] = useState<unknown>(null);
  const stageRuns = runs.filter((run) => run.role === "STAGE" && run.stage === stage);
  const selectedRun = selectedRunId === null ? latestStageRun(stageRuns, stage) : stageRuns.find((run) => run.id === selectedRunId) ?? null;
  const cancel = useMutation({
    mutationFn: () => {
      if (selectedRun === null || selectedRun.id !== currentRunId || mutationsDisabled ||
          !currentCancellationAdmitted || currentInteraction === null || currentInteraction.tag === "CLOSED") {
        throw new TypeError("selected workflow Run is not the current cancellable Run");
      }
      return api.cancelRun(selectedRun.id);
    },
    onSuccess: async (run) => { onSelectedRunChange(run.id); await onMutationRefresh(); },
    onError: async (error) => { onMutationError?.(error); await onMutationRefresh(); },
  });

  if (selectedRun === null) return <WorkbenchState kind="empty"
    title={"No " + workflowPresentation(stage).label + " activity yet"}
    description="Start this workflow step to create its first attempt." />;

  // Complete selected-Run collection, passed once to the one chronology
  // adapter. Conversation remains a separate causal transcript; operational,
  // workflow, check and failure rows are one interleaved sequence there.
  const events = runEvents.filter((event) => event.runId === selectedRun.id);
  const selectedObservation = selectedRunObservation(selectedRun);
  // Dialogue is a causal transcript: preserve the canonical event order so
  // each reply follows the human turn that caused it. The chronology adapter
  // owns its own sort/filter and inspection of the complete collection.
  const conversationEvents = [...conversationRunEvents(events, selectedRun.role)].sort((left, right) =>
    left.sequence - right.sequence || left.id.localeCompare(right.id));
  const selectedIsCurrent = selectedRun.id === currentRunId;
  const interaction = selectedIsCurrent ? currentInteraction : null;
  const pending = interaction?.tag === "REQUIRED_INPUT"
    ? events.find((event) => event.id === interaction.requestEventId) ?? null : null;

  // A background read in flight is not a semantic transition. Cancel and the
  // composer keep their exact selected identity and slot; only genuine
  // authority uncertainty (mutationsDisabled) disables them in place.
  const runOwnsAttention = !["PROPOSAL_DECISION","PROPOSAL_ADOPTION","MUTATION_CONFLICT"].includes(currentAttention);
  // Only the workspace's coherent observation may admit lifecycle actions.
  // The Run and its separately fetched history may not have converged yet.
  const cancelAdmitted = selectedIsCurrent && runOwnsAttention &&
    interaction !== null && interaction.tag !== "CLOSED" && currentCancellationAdmitted;
  const latestTurnTrigger = events.findLast((event) =>
    event.event.tag === "STAGE_STARTED" || event.event.tag === "HUMAN_INPUT_RECEIVED");
  const hasAgentAnchor = latestTurnTrigger !== undefined && conversationEvents.some((event) =>
    event.sequence > latestTurnTrigger.sequence &&
    event.event.tag === "AGENT_MESSAGE_FINAL" && event.event.text.trim().length > 0);
  const canReply = selectedIsCurrent && (
    (runOwnsAttention && interaction?.tag === "OPEN" && hasAgentAnchor) ||
    (currentAttention === "REQUIRED_INPUT" && interaction?.tag === "REQUIRED_INPUT" &&
      pending?.event.tag === "HUMAN_INPUT_REQUESTED")
  );

  const transcript = conversationEvents.length === 0
    ? <WorkbenchState kind="empty" title={selectedIsCurrent && interaction === null && runIsActive(selectedRun)
          ? "Synchronizing workflow activity" : runStatusLabel(selectedRun.status)}
        description={selectedIsCurrent && interaction === null && runIsActive(selectedRun)
          ? "Waiting for the exact Run history before workflow actions are available."
          : runIsActive(selectedRun)
          ? "This workflow attempt is processing. Conversation will appear when the agent has something substantive to say."
          : "No human/agent conversation was recorded for this attempt."} />
    : <WorkbenchDialogueMessages>{conversationEvents.map((event) => {
        const timestamp = new Date(event.occurredAt).toLocaleString();
        if (event.event.tag === "HUMAN_INPUT_RECEIVED") return <WorkbenchDialogueMessage
          key={event.id} sender="user" timestamp={timestamp} name="You">{event.event.text}</WorkbenchDialogueMessage>;
        if (event.event.tag === "HUMAN_INPUT_REQUESTED") return <WorkbenchDialogueMessage
          key={event.id} sender="assistant" timestamp={timestamp}
          name={pending?.id === event.id ? "Agent · Waiting for you" : "Agent"}>
          <Markdown contentWidth="var(--order-prose-max-width)" contentAlign="start">
            {event.event.question}
          </Markdown>
        </WorkbenchDialogueMessage>;
        if (event.event.tag === "AGENT_MESSAGE_FINAL") return <WorkbenchDialogueMessage
          key={event.id} sender="assistant" timestamp={timestamp} name="Agent">
          <Markdown contentWidth="var(--order-prose-max-width)" contentAlign="start">
            {event.event.text}
          </Markdown>
        </WorkbenchDialogueMessage>;
        return null;
      })}</WorkbenchDialogueMessages>;

  const chronology = <RunEventTimeline
    key={selectedObservation.identity}
    run={selectedRun}
    events={events}
    onOpenEvidence={onOpenEvidence}
    onOpenProposalReview={onOpenProposalReview}
    onOpenEventDetail={onOpenEventDetail}
    timelineView={timelineView} onTimelineViewChange={onTimelineViewChange}
  />;

  const actionError=inputError ?? cancel.error;
  const interactionStatus = interactionLabel(selectedRun, interaction);
  const header=<div className="order-activity-heading" data-testid="selected-run-header">
    <WorkbenchSectionHeader title="Conversation"
      description={workflowPresentation(stage).label+" · Attempt "+selectedRun.attempt+" · "+new Date(selectedRun.startedAt).toLocaleString()}
    />
    {interactionStatus === null ? null : (
      <WorkbenchStatus tone={statusTone(selectedRun.status)} label={interactionStatus} />
    )}
  </div>;


  return <section className="order-activity-material" data-testid="stage-run-material">
    <div className="order-activity-detail" data-testid="activity-detail">
      <WorkbenchDialogue
        transcript={<>{header}{transcript}</>}
        activity={chronology}
        relatedMaterial={companion}
        state={actionError === null && stateNotice === undefined && stateAction === undefined && !cancelAdmitted
          ? undefined
          : <div className="order-activity-workflow-state">
              {actionError ? <WorkbenchNotice tone="danger" title={actionFailureTitle(actionError)}
                description={actionFailureDescription(actionError)} /> : null}
              {stateNotice}
              {stateAction === undefined && !cancelAdmitted ? null : (
                <div className="order-inline-actions">
                  {stateAction}
                  {cancelAdmitted ? <WorkbenchAction label="Cancel current activity" tone="secondary"
                    loading={cancel.isPending} disabled={mutationsDisabled || cancel.isPending}
                    onClick={() => cancel.mutate()} /> : null}
                </div>
              )}
            </div>}
        composer={selectedIsCurrent && (canReply || activityDraft !== null)
          ? <ActivityComposer key={selectedRun.id} run={selectedRun} pending={pending}
          draft={activityDraft} onDraftChange={onActivityDraftChange} canReply={canReply}
          canRebindDraft={activityDraft !== null && activityDraftCanRebind(activityDraft, selectedRun, runs, runEvents)}
          focusedRequiredInputEventId={focusedRequiredInputEventId}
          mutationsDisabled={mutationsDisabled} onRequiredInputFocused={onRequiredInputFocused}
          onSubmitted={async (event) => { setInputError(null); await onMutationRefresh(event); }}
          onError={async (error) => { setInputError(error); onMutationError?.(error); await onMutationRefresh(); }}
        /> : undefined}
      />
    </div>
  </section>;
};
