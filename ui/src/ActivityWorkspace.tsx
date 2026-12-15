import { Markdown } from "@astryxdesign/core/Markdown";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { canonicalJson } from "../../src/core/canonical.ts";
import type {
  ArtifactRef,
  Run,
  RunEvent,
  StageDecision,
  StageDecisionCommand,
  WorkItem,
  WorkStage,
} from "../../src/core/contracts.ts";
import {
  currentProposedStageDecision,
  currentUnacceptedDraftHead,
  proposalEligibilityMatchesCreated,
  stageDecisionInputForCurrent,
  type StageRunInteraction,
  stageAcceptanceIsCurrent,
  stageDecisionIsAdmitted,
  stageReturnIsAdmitted,
  stageRunInputIsAdmitted,
  unfinishedAcceptedDecisionForWorkItem,
} from "../../src/core/stage-admission";
import type { CurrentAttentionTag } from "../../src/core/workflow-observation";
import { ActivityComposer } from "./ActivityComposer.tsx";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import {
  WorkbenchDialogue,
  WorkbenchDialogueMessage,
  WorkbenchDialogueMessages,
} from "./primitives/WorkbenchDialogue.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSectionHeader } from "./primitives/WorkbenchSectionHeader.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { RunEventTimeline } from "./RunEventTimeline.tsx";
import { type ActivityTimelineViewState, conversationRunEvents } from "./run-event-presentation.ts";
import {
  type ActivityDraft,
  type ActivityDraftUpdate,
  activityDraftCanRebind,
  type EvidenceSelection,
  type ProposalSelection,
  type RunEventDetailSelection,
  runIsActive,
  runStatusLabel,
  selectedRunObservation,
  stageCompletionProductLabel,
  workflowPresentation,
} from "./workbench-presentation.ts";

export type PreSignoffStage = "R1" | "R2" | "DESIGN" | "PLAN" | "R3";

const latestStageRun = (runs: readonly Run[], stage: PreSignoffStage): Run | null =>
  [...runs]
    .filter((run) => run.role === "STAGE" && run.stage === stage)
    .sort((a, b) => a.attempt - b.attempt || a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id))
    .at(-1) ?? null;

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
    : error instanceof Error
      ? error.message
      : String(error);

const DECISION_STAGES = ["R1", "R2", "DESIGN", "PLAN", "R3", "AWAITING_SIGNOFF"] as const;
const RETURN_TARGETS = ["R1", "R2", "DESIGN", "PLAN", "R3"] as const;

// One stable current-stage decision region. It stays mounted beside the
// transcript/composer through polling, publication and internal linked-session
// replacement. A draft is material, not an exclusive mutation lock: the region
// merely exposes the genuine alternatives once a typed outcome is proposed.
// Every dispatch carries fresh owner identity and is independently rechecked by
// the command owner, so a stale view can never authorize a progression.
export const StageDecisionRegion = ({
  workItem,
  run,
  runs,
  events,
  allEvents,
  artifacts,
  currentArtifactRefId = null,
  reachedStages,
  currentRunId,
  currentInteraction,
  currentAttention,
  mutationsDisabled = false,
  onMutationRefresh,
  onMutationError,
  onRevise,
  footerActions,
  returnOnly = false,
}: Readonly<{
  workItem: WorkItem;
  run: Run;
  runs: readonly Run[];
  events: readonly RunEvent[];
  allEvents: readonly RunEvent[];
  artifacts: readonly ArtifactRef[];
  currentArtifactRefId?: ArtifactRef["id"] | null;
  reachedStages: ReadonlySet<WorkStage>;
  currentRunId: Run["id"] | null;
  currentInteraction: StageRunInteraction | null;
  currentAttention: CurrentAttentionTag;
  mutationsDisabled?: boolean;
  onMutationRefresh: (acceptedEvent?: RunEvent) => Promise<void>;
  onMutationError?: (error: unknown) => void;
  onRevise?: () => void;
  /** Already-owned compact sibling controls (Cancel/local state action) shown in the same action row. */
  footerActions?: ReactNode;
  returnOnly?: boolean;
}>) => {
  const queryClient = useQueryClient();
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnTo, setReturnTo] = useState<(typeof RETURN_TARGETS)[number] | "">("");
  const [reason, setReason] = useState("");
  const [regionError, setRegionError] = useState<string | null>(null);
  const [failedDecision, setFailedDecision] = useState<StageDecisionCommand | null>(null);

  const expectedStage = DECISION_STAGES.find((candidate) => candidate === workItem.stage) ?? null;
  const latestSequence = events.reduce((maximum, event) => Math.max(maximum, event.sequence), 0);
  const recordedDecision = events.findLast((event) => event.event.tag === "STAGE_DECISION_RECORDED") ?? null;
  const stageDecisionInput = stageDecisionInputForCurrent(
    workItem,
    run,
    runs,
    allEvents,
    artifacts,
    currentArtifactRefId,
    reachedStages,
  );
  // The same canonical proposed decision drives both current attention and
  // the actual consent control; no browser-local outcome/target inference.
  const proposedDecision = (() => {
    try {
      return stageDecisionInput === null ? null : currentProposedStageDecision(stageDecisionInput);
    } catch {
      // Incomplete or incoherent history cannot authorize consent.
      return null;
    }
  })();
  const activeProposed =
    proposedDecision === null ? null : (events.find((event) => event.id === proposedDecision.outcomeEventId) ?? null);
  const target = proposedDecision?.target ?? null;
  const currentProposalId = target?.tag === "PROPOSAL" ? target.proposalEventId : null;

  // The same pure decision input governs current attention and this
  // consent/Return surface; only the command owner performs effects.
  const isCurrent = run.id === currentRunId && expectedStage !== null;
  const settled = currentInteraction?.tag === "OPEN";
  const canDecide =
    !returnOnly &&
    isCurrent &&
    settled &&
    !mutationsDisabled &&
    currentAttention !== "CONVERGING" &&
    currentAttention !== "MUTATION_CONFLICT";
  const proposalProof = useQuery({
    queryKey: workbenchQueryKeys.proposalEligibility(currentProposalId, run.id, latestSequence),
    queryFn: () => {
      if (currentProposalId === null) throw new TypeError("current proposal is unavailable");
      return api.observeProposalAdoptionEligibility(currentProposalId, run.id, latestSequence);
    },
    enabled: canDecide && proposedDecision !== null && target?.tag === "PROPOSAL",
    retry: false,
    refetchInterval: 1000,
  });
  let canAccept = false;
  if (canDecide && proposedDecision !== null) {
    canAccept =
      proposedDecision.target.tag === "ARTIFACT" ||
      (proposalProof.isSuccess &&
        proposalEligibilityMatchesCreated(
          allEvents.find((event) => event.id === currentProposalId),
          proposalProof.data,
        ));
  }
  const returnOptions: readonly WorkStage[] = RETURN_TARGETS.filter((candidate) => {
    if (stageDecisionInput === null) return false;
    try {
      return stageReturnIsAdmitted(stageDecisionInput, { tag: "RETURN", returnTo: candidate, reason: "Return" });
    } catch {
      return false;
    }
  });
  const canReturn =
    isCurrent &&
    !mutationsDisabled &&
    currentAttention !== "CONVERGING" &&
    currentAttention !== "MUTATION_CONFLICT" &&
    returnOptions.length > 0;

  const receiptKey = workbenchQueryKeys.stageDecision(workItem.id, workItem.stage, run.id, latestSequence);
  const receipt = queryClient.getQueryData<RunEvent>(receiptKey);
  const acceptedReceipt =
    receipt?.event.tag === "STAGE_DECISION_RECORDED" && receipt.event.decision.tag === "ACCEPT" ? receipt : null;
  const returnReceipt =
    receipt?.event.tag === "STAGE_DECISION_RECORDED" && receipt.event.decision.tag === "RETURN" ? receipt : null;
  // A response may be lost after SQLite committed ACCEPT/RETURN. Only the
  // exact later RunEvent can discharge the transport error; never retry consent
  // or infer a decision from an aborted request or a different attempt.
  const failedDecisionPersisted =
    failedDecision !== null &&
    events.some(
      (event) =>
        event.runId === failedDecision.expectedRunId &&
        event.sequence > failedDecision.expectedRunEventSequence &&
        event.event.tag === "STAGE_DECISION_RECORDED" &&
        event.event.owningStage === failedDecision.expectedStage &&
        canonicalJson(event.event.decision) === canonicalJson(failedDecision.decision),
    );

  const dispatch = useMutation({
    mutationFn: async (decision: StageDecision) => {
      if (
        expectedStage === null ||
        stageDecisionInput === null ||
        (decision.tag === "ACCEPT" ? !canDecide : !canReturn)
      )
        throw new TypeError("stage decision is not current");
      if (decision.tag === "ACCEPT" && (!canAccept || proposedDecision === null))
        throw new TypeError("no current reviewed outcome and target");
      if (
        decision.tag === "RETURN" &&
        (!canReturn || !returnOptions.includes(decision.returnTo) || decision.reason.trim().length === 0)
      )
        throw new TypeError("return owner or reason is not current");
      // A's pure admission owns the exact owner/run/sequence/outcome/target and
      // reached-owner checks. Fail closed on incoherent observations.
      try {
        const admitted =
          decision.tag === "ACCEPT"
            ? stageDecisionIsAdmitted(stageDecisionInput, decision)
            : stageReturnIsAdmitted(stageDecisionInput, decision);
        if (!admitted) throw new TypeError("stage decision is no longer admitted");
      } catch (error) {
        if (error instanceof TypeError && error.message === "stage decision is no longer admitted") throw error;
        throw new TypeError("stage decision admission could not be established");
      }
      // Re-read the exact Run history at dispatch time. A poll that advanced
      // the sequence invalidates this proof; no stale view may submit a
      // decision that was reviewed against an earlier turn.
      const fresh = queryClient.getQueryData<readonly RunEvent[]>(workbenchQueryKeys.runEvents(run.id));
      const freshSequence =
        fresh === undefined ? latestSequence : fresh.reduce((maximum, event) => Math.max(maximum, event.sequence), 0);
      if (freshSequence !== latestSequence) throw new TypeError("stage proof changed before submission");
      const command: StageDecisionCommand = {
        expectedStage,
        expectedRunId: run.id,
        expectedRunEventSequence: latestSequence,
        decision,
      };
      if (decision.tag === "ACCEPT" && decision.target.tag === "PROPOSAL") {
        const created = allEvents.find((event) => event.id === currentProposalId);
        const observed = await api.observeProposalAdoptionEligibility(
          decision.target.proposalEventId,
          run.id,
          latestSequence,
        );
        if (!proposalEligibilityMatchesCreated(created, observed)) throw new TypeError("reviewed proposal changed");
      }
      return api.submitStageDecision(workItem.id, command);
    },
    onSuccess: async (event, decision) => {
      queryClient.setQueryData(receiptKey, event);
      setRegionError(null);
      setFailedDecision(null);
      if (decision.tag === "RETURN") {
        setReturnOpen(false);
        setReturnTo("");
        setReason("");
      }
      await onMutationRefresh(event);
    },
    onError: async (error, decision) => {
      onMutationError?.(error);
      setFailedDecision(
        expectedStage === null
          ? null
          : {
              expectedStage,
              expectedRunId: run.id,
              expectedRunEventSequence: latestSequence,
              decision,
            },
      );
      setRegionError(error instanceof Error ? error.message : String(error));
      await onMutationRefresh();
    },
  });

  const proposedLabel =
    activeProposed?.event.tag === "STAGE_OUTCOME_PROPOSED"
      ? stageCompletionProductLabel(activeProposed.event.completion)
      : null;
  // A's canonical acceptance-currentness predicate owns whether a recorded
  // ACCEPT still authorizes progression. A later draft, question or competing
  // decision invalidates the earlier consent; the browser only projects it.
  const acceptedOutcomeId =
    recordedDecision?.event.tag === "STAGE_DECISION_RECORDED" && recordedDecision.event.decision.tag === "ACCEPT"
      ? recordedDecision.event.decision.outcomeEventId
      : null;
  const acceptedOutcome =
    acceptedOutcomeId === null ? undefined : events.find((event) => event.id === acceptedOutcomeId);
  const acceptanceCurrent =
    acceptedOutcome?.event.tag === "STAGE_OUTCOME_PROPOSED"
      ? stageAcceptanceIsCurrent(events, acceptedOutcome.event.completion)
      : false;
  let acceptedConformancePending = false;
  try {
    acceptedConformancePending = unfinishedAcceptedDecisionForWorkItem(workItem, runs, allEvents) !== null;
  } catch {
    // An incoherent accepted lineage cannot become a browser-authorized action.
  }
  const recordedLabel = acceptedConformancePending
    ? "Stage accepted · conformance pending"
    : acceptanceCurrent
      ? "Stage accepted · progressing internally"
      : null;

  // One concise state/action row owns the current status, only the decision
  // controls that are admissible now, and the already-owned Cancel / local
  // action. A proposed outcome remains visible while its eligibility settles;
  // with no admitted outcome there is no strip of disabled decision buttons.
  const status =
    returnOnly || proposedLabel === null ? null : (
      <span data-testid="stage-decision-outcome">
        Proposed outcome: <strong>{proposedLabel}</strong>
        {target === null ? " · target resolving" : null}
      </span>
    );
  const receiptStatus =
    acceptedReceipt !== null ? (
      <WorkbenchStatus tone="success" label={recordedLabel ?? "Stage accepted · conformance pending"} />
    ) : returnReceipt !== null ? (
      <WorkbenchStatus tone="warning" label="Return recorded" />
    ) : recordedLabel !== null ? (
      <WorkbenchStatus tone="success" label={recordedLabel} />
    ) : null;

  return (
    <div className="order-stage-decision" data-testid="stage-decision-region">
      <div className="order-inline-actions" data-testid="stage-decision-actions">
        {status === null && receiptStatus === null ? null : (
          <div className="order-stage-decision-status">
            {status}
            {receiptStatus}
          </div>
        )}
        {returnOnly || proposedDecision === null ? null : (
          <WorkbenchAction
            label="Accept and continue"
            testId="stage-decision-accept"
            tone="primary"
            loading={dispatch.isPending}
            disabled={!canAccept || dispatch.isPending || acceptedReceipt !== null}
            onClick={() => {
              dispatch.mutate(proposedDecision);
            }}
          />
        )}
        {!returnOnly && onRevise !== undefined && canDecide && proposedDecision !== null && !dispatch.isPending ? (
          <WorkbenchAction
            label="Request revision"
            testId="stage-decision-revise"
            tone="secondary"
            onClick={onRevise}
          />
        ) : null}
        {canReturn && !dispatch.isPending ? (
          <WorkbenchAction
            label="Return to an earlier step"
            testId="stage-decision-return"
            tone="secondary"
            onClick={() => setReturnOpen((value) => !value)}
          />
        ) : null}
        {footerActions}
      </div>
      {returnOpen ? (
        <form
          className="order-stage-decision-return"
          onSubmit={(event) => {
            event.preventDefault();
            if (returnTo === "" || reason.trim().length === 0) return;
            dispatch.mutate({ tag: "RETURN", returnTo, reason: reason.trim() });
          }}
        >
          <Selector
            label="Return to"
            width="100%"
            isRequired
            value={returnTo}
            onChange={(value) => setReturnTo(RETURN_TARGETS.find((candidate) => candidate === value) ?? "")}
            options={returnOptions.map((candidate) => ({
              value: candidate,
              label: workflowPresentation(candidate).label,
            }))}
          />
          <TextInput
            label="Reason for return"
            width="100%"
            isRequired
            value={reason}
            onChange={setReason}
            isDisabled={dispatch.isPending}
          />
          <div className="order-inline-actions">
            <WorkbenchAction
              label="Confirm return"
              testId="stage-decision-return-confirm"
              type="submit"
              tone="primary"
              loading={dispatch.isPending}
              disabled={dispatch.isPending || returnTo === "" || reason.trim().length === 0}
            />
            <WorkbenchAction
              label="Cancel return"
              tone="secondary"
              disabled={dispatch.isPending}
              onClick={() => {
                setReturnOpen(false);
                setReturnTo("");
                setReason("");
              }}
            />
          </div>
        </form>
      ) : null}
      {regionError === null || failedDecisionPersisted ? null : (
        <WorkbenchNotice tone="danger" title="Stage decision could not be recorded" description={regionError} />
      )}
    </div>
  );
};

// CL-SD05: the agent may offer exact proposed Work request wording in the
// current dialogue. This is presentation only — never an authority mutation,
// never an auto-write. An explicitly marked fenced body is offered for review
// in the existing body-only source editor, which keeps the current full-file
// hash and dirty/conflict feedback.
const proposedSourceBody = (events: readonly RunEvent[]): string | null => {
  const marker = /proposed\s+work\s+request\s+wording/i;
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event === undefined) continue;
    if (event.event.tag !== "AGENT_MESSAGE_FINAL" && event.event.tag !== "HUMAN_INPUT_REQUESTED") continue;
    const text = event.event.tag === "AGENT_MESSAGE_FINAL" ? event.event.text : event.event.question;
    if (!marker.test(text)) continue;
    const match = /```[ \t]*(?:markdown|workitem-source|source)[ \t]*\n([\s\S]*?)```/i.exec(text);
    if (match?.[1] !== undefined && match[1].trim().length > 0) return match[1];
  }
  return null;
};

export const StageRunMaterial = ({
  workItem,
  reachedStages,
  stage,
  runs,
  runEvents,
  artifacts,
  currentArtifactRefId,
  companion,
  selectedRunId,
  currentRunId,
  currentInteraction,
  currentCancellationAdmitted,
  currentAttention,
  focusedRequiredInputEventId,
  stateNotice,
  stateAction,
  activityDraft,
  onActivityDraftChange,
  mutationsDisabled = false,
  onRequiredInputFocused,
  onSelectedRunChange,
  onOpenEvidence,
  onOpenProposalReview,
  onOpenEventDetail,
  onOpenSourceClarification,
  timelineView,
  onTimelineViewChange,
  onMutationRefresh,
  onMutationError,
}: Readonly<{
  workItem?: WorkItem;
  reachedStages?: ReadonlySet<WorkStage>;
  stage: PreSignoffStage;
  runs: readonly Run[];
  runEvents: readonly RunEvent[];
  artifacts?: readonly ArtifactRef[];
  currentArtifactRefId?: ArtifactRef["id"] | null;
  companion?: ReactNode;
  selectedRunId: Run["id"] | null;
  currentRunId: Run["id"] | null;
  currentInteraction: StageRunInteraction | null;
  currentCancellationAdmitted: boolean;
  currentAttention: CurrentAttentionTag;
  focusedRequiredInputEventId: RunEvent["id"] | null;
  stateNotice?: ReactNode;
  stateAction?: ReactNode;
  mutationsDisabled?: boolean;
  activityDraft: ActivityDraft | null;
  onActivityDraftChange: ActivityDraftUpdate;
  onRequiredInputFocused: (eventId: RunEvent["id"]) => void;
  onSelectedRunChange: (runId: Run["id"]) => void;
  onOpenEvidence: (selection: EvidenceSelection) => void;
  onOpenProposalReview?: (selection: ProposalSelection) => void;
  onOpenEventDetail?: (selection: RunEventDetailSelection) => void;
  onOpenSourceClarification?: (body: string) => void;
  timelineView: ActivityTimelineViewState | null;
  onTimelineViewChange: (next: ActivityTimelineViewState) => void;
  onMutationRefresh: (acceptedEvent?: RunEvent) => Promise<void>;
  onMutationError?: (error: unknown) => void;
}>) => {
  const [inputError, setInputError] = useState<unknown>(null);
  const [composerFocusToken, setComposerFocusToken] = useState(0);
  const stageRuns = runs.filter((run) => run.role === "STAGE" && run.stage === stage);
  const selectedRun =
    selectedRunId === null
      ? latestStageRun(stageRuns, stage)
      : (stageRuns.find((run) => run.id === selectedRunId) ?? null);
  const cancel = useMutation({
    mutationFn: () => {
      if (selectedRun === null || mutationsDisabled || !cancelAdmitted) {
        throw new TypeError("selected workflow Run is not the current cancellable Run");
      }
      return api.cancelRun(selectedRun.id);
    },
    onSuccess: async (run) => {
      onSelectedRunChange(run.id);
      await onMutationRefresh();
    },
    onError: async (error) => {
      onMutationError?.(error);
      await onMutationRefresh();
    },
  });

  if (selectedRun === null)
    return (
      <WorkbenchState
        kind="empty"
        title={`No ${workflowPresentation(stage).label} activity yet`}
        description="Start this workflow step to create its first attempt."
      />
    );

  // Complete selected-Run collection, passed once to the one chronology
  // adapter. Conversation remains a separate causal transcript; operational,
  // workflow, check and failure rows are one interleaved sequence there.
  const events = runEvents.filter((event) => event.runId === selectedRun.id);
  const selectedObservation = selectedRunObservation(selectedRun);
  // Dialogue is a causal transcript: preserve the canonical event order so
  // each reply follows the human turn that caused it. The chronology adapter
  // owns its own sort/filter and inspection of the complete collection.
  const conversationEvents = [...conversationRunEvents(events, selectedRun.role)].sort(
    (left, right) => left.sequence - right.sequence || left.id.localeCompare(right.id),
  );
  const selectedIsCurrent = selectedRun.id === currentRunId;
  const interaction = selectedIsCurrent ? currentInteraction : null;
  const pending =
    interaction?.tag === "REQUIRED_INPUT"
      ? (events.find((event) => event.id === interaction.requestEventId) ?? null)
      : null;

  // A background read in flight is not a semantic transition. Cancel and the
  // composer keep their exact selected identity and slot; only genuine
  // authority uncertainty (mutationsDisabled) disables them in place.
  const cancelAdmitted =
    selectedIsCurrent &&
    currentCancellationAdmitted &&
    currentAttention !== "CONVERGING" &&
    currentAttention !== "MUTATION_CONFLICT";
  // The composer slot stays mounted for the current attempt across polling and
  // internal linked replacement. Input admission itself is owned by the pure
  // turn rule; a draft or a proposed outcome never removes the conversation.
  const canReply =
    selectedIsCurrent &&
    interaction !== null &&
    currentAttention !== "CONVERGING" &&
    currentAttention !== "MUTATION_CONFLICT" &&
    stageRunInputIsAdmitted(selectedRun, events, pending?.id ?? null, {
      workItemId: selectedRun.workItemId,
      stage,
      runs,
      events: runEvents,
    });
  const composerStateLabel =
    interaction?.tag === "PROCESSING"
      ? "Order is working on the current turn. Your unsent text stays here."
      : currentAttention === "CONVERGING"
        ? "The current workflow state is being refreshed. Your unsent text stays here."
        : currentAttention === "MUTATION_CONFLICT"
          ? "An earlier action changed the workflow state. Review and reselect before sending."
          : interaction === null
            ? "Conversation is not available for this attempt."
            : null;
  const proposedBody = selectedIsCurrent ? proposedSourceBody(events) : null;
  // One current working draft is material beside the dialogue, not an
  // exclusive Review screen. Superseded revisions remain inspection history.
  let draftEvent: RunEvent | null = null;
  if (workItem !== undefined && selectedIsCurrent) {
    try {
      const head = currentUnacceptedDraftHead({
        workItemId: workItem.id,
        stage,
        runs,
        events: [...runEvents].sort((left, right) => left.sequence - right.sequence || left.id.localeCompare(right.id)),
      });
      if (head !== null) draftEvent = head.proposal;
    } catch {
      /* an incoherent history has no current draft */
    }
  }
  const draftPreview =
    draftEvent === null ||
    draftEvent.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
    onOpenProposalReview === undefined ? null : (
      <div className="order-draft-preview" data-testid="current-draft-preview">
        <WorkbenchSectionHeader
          title="Working draft"
          description={
            "Proposed for " +
            draftEvent.event.targetPath +
            (draftEvent.event.rationale.trim().length > 0 ? ` · ${draftEvent.event.rationale}` : "")
          }
          action={
            <WorkbenchAction
              label="Inspect exact change"
              testId="inspect-current-draft"
              tone="secondary"
              onClick={() => onOpenProposalReview({ runId: draftEvent.runId, eventId: draftEvent.id })}
            />
          }
        />
        <pre className="order-draft-preview-change">{draftEvent.event.unifiedDiff}</pre>
      </div>
    );

  const transcript =
    conversationEvents.length === 0 ? (
      <WorkbenchState
        kind="empty"
        title={
          selectedIsCurrent && interaction === null && runIsActive(selectedRun)
            ? "Synchronizing workflow activity"
            : runStatusLabel(selectedRun.status)
        }
        description={
          selectedIsCurrent && interaction === null && runIsActive(selectedRun)
            ? "Waiting for the exact Run history before workflow actions are available."
            : runIsActive(selectedRun)
              ? "This workflow attempt is processing. Conversation will appear when the agent has something substantive to say."
              : "No human/agent conversation was recorded for this attempt."
        }
      />
    ) : (
      <WorkbenchDialogueMessages>
        {conversationEvents.map((event) => {
          const timestamp = new Date(event.occurredAt).toLocaleString();
          if (event.event.tag === "HUMAN_INPUT_RECEIVED")
            return (
              <WorkbenchDialogueMessage key={event.id} sender="user" timestamp={timestamp} name="You">
                {event.event.text}
              </WorkbenchDialogueMessage>
            );
          if (event.event.tag === "HUMAN_INPUT_REQUESTED")
            return (
              <WorkbenchDialogueMessage
                key={event.id}
                sender="assistant"
                timestamp={timestamp}
                name={pending?.id === event.id ? "Agent · Waiting for you" : "Agent"}
              >
                <Markdown contentWidth="var(--order-prose-max-width)" contentAlign="start">
                  {event.event.question}
                </Markdown>
              </WorkbenchDialogueMessage>
            );
          if (event.event.tag === "AGENT_MESSAGE_FINAL")
            return (
              <WorkbenchDialogueMessage key={event.id} sender="assistant" timestamp={timestamp} name="Agent">
                <Markdown contentWidth="var(--order-prose-max-width)" contentAlign="start">
                  {event.event.text}
                </Markdown>
              </WorkbenchDialogueMessage>
            );
          return null;
        })}
      </WorkbenchDialogueMessages>
    );

  const chronology = (
    <RunEventTimeline
      key={selectedObservation.identity}
      run={selectedRun}
      events={events}
      onOpenEvidence={onOpenEvidence}
      onOpenProposalReview={onOpenProposalReview}
      onOpenEventDetail={onOpenEventDetail}
      timelineView={timelineView}
      onTimelineViewChange={onTimelineViewChange}
    />
  );

  const actionError = inputError ?? cancel.error;
  // A single compact attempt identity inside the transcript, not a second
  // Conversation heading or a repeated status band above the messages.
  const isAcceptedConformanceRun = events.some(
    (event) => event.event.tag === "STAGE_STARTED" && "acceptedDecisionEventId" in event.event,
  );
  const transcriptIdentity = (
    <p className="order-activity-transcript-identity" data-testid="selected-run-header">
      {workflowPresentation(stage).label} ·{" "}
      {isAcceptedConformanceRun
        ? `Accepted conformance · Run ${selectedRun.attempt}`
        : `Attempt ${selectedRun.attempt}`}{" "}
      · {new Date(selectedRun.startedAt).toLocaleString()}
    </p>
  );

  // Cancel and any local state action are already-owned controls. They share
  // the decision region's single state/action row instead of a second band.
  const cancelAction = cancelAdmitted ? (
    <WorkbenchAction
      label="Cancel current activity"
      tone="secondary"
      loading={cancel.isPending}
      disabled={mutationsDisabled || cancel.isPending}
      onClick={() => cancel.mutate()}
    />
  ) : null;
  const footerActions: ReactNode = (
    <>
      {stateAction}
      {cancelAction}
    </>
  );
  const decisionRegion =
    selectedIsCurrent && workItem !== undefined && workItem.stage === stage ? (
      <StageDecisionRegion
        workItem={workItem}
        run={selectedRun}
        runs={runs}
        events={events}
        allEvents={runEvents}
        artifacts={artifacts ?? []}
        currentArtifactRefId={currentArtifactRefId ?? null}
        reachedStages={reachedStages ?? new Set<WorkStage>()}
        currentRunId={currentRunId}
        currentInteraction={interaction}
        currentAttention={currentAttention}
        mutationsDisabled={mutationsDisabled}
        onMutationRefresh={onMutationRefresh}
        onMutationError={onMutationError}
        onRevise={() => setComposerFocusToken((token) => token + 1)}
        footerActions={stateAction === undefined && cancelAction === null ? undefined : footerActions}
      />
    ) : null;
  const sourceClarification =
    proposedBody === null || onOpenSourceClarification === undefined ? null : (
      <div className="order-source-clarification" data-testid="proposed-source-wording">
        <WorkbenchSectionHeader
          title="Proposed Work request wording"
          description="The conversation proposed exact wording. Review it in the Work request editor and save explicitly; nothing is written by this conversation."
        />
        <pre className="order-source-clarification-body">{proposedBody}</pre>
        <WorkbenchAction
          label="Review proposed wording"
          testId="review-proposed-source"
          tone="secondary"
          onClick={() => onOpenSourceClarification(proposedBody)}
        />
      </div>
    );

  return (
    <section className="order-activity-material" data-testid="stage-run-material">
      <div className="order-activity-detail" data-testid="activity-detail">
        <WorkbenchDialogue
          transcript={
            <>
              {transcriptIdentity}
              {transcript}
              {draftPreview}
              {sourceClarification}
            </>
          }
          activity={chronology}
          relatedMaterial={companion}
          state={
            !selectedIsCurrent ? undefined : (
              <div className="order-activity-workflow-state">
                {actionError ? (
                  <WorkbenchNotice
                    tone="danger"
                    title={actionFailureTitle(actionError)}
                    description={actionFailureDescription(actionError)}
                  />
                ) : null}
                {stateNotice}
                {decisionRegion ??
                  (stateAction === undefined && cancelAction === null ? null : (
                    <div className="order-inline-actions" data-testid="activity-state-actions">
                      {footerActions}
                    </div>
                  ))}
              </div>
            )
          }
          composer={
            selectedIsCurrent && interaction !== null ? (
              <ActivityComposer
                run={selectedRun}
                pending={pending}
                draft={activityDraft}
                onDraftChange={onActivityDraftChange}
                canReply={canReply}
                canRebindDraft={
                  activityDraft !== null && activityDraftCanRebind(activityDraft, selectedRun, runs, runEvents)
                }
                focusedRequiredInputEventId={focusedRequiredInputEventId}
                requiredRequestEventId={interaction?.tag === "REQUIRED_INPUT" ? interaction.requestEventId : null}
                stateLabel={composerStateLabel}
                focusToken={composerFocusToken}
                mutationsDisabled={mutationsDisabled}
                onRequiredInputFocused={onRequiredInputFocused}
                onSubmitted={async (event) => {
                  setInputError(null);
                  await onMutationRefresh(event);
                }}
                onError={async (error) => {
                  setInputError(error);
                  onMutationError?.(error);
                  await onMutationRefresh();
                }}
              />
            ) : undefined
          }
        />
      </div>
    </section>
  );
};
