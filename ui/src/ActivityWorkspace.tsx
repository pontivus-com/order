import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { canonicalJson } from "../../src/core/canonical.ts";
import type {
  ApprovalId,
  ArtifactRef,
  Run,
  RunEvent,
  StageCompletion,
  StageDecisionCommand,
  WorkItem,
  WorkItemDecision,
  WorkStage,
} from "../../src/core/contracts.ts";
import { isPreSignoffStage } from "../../src/core/governance.ts";
import { admitSignedTaskBlockForSchema, parseSignedTaskBlockFromPlan } from "../../src/core/execution.ts";
import { stageOrder } from "../../src/core/lifecycle.ts";
import {
  currentLifecycleOutput,
  currentProposedStageDecision,
  currentUnacceptedDraftHead,
  humanStageCompletionOptions,
  proposalEligibilityMatchesCreated,
  type StageRunInteraction,
  type StageDecisionInput,
  stageDecisionInputForCurrent,
  stageDecisionIsAdmitted,
  stageReturnIsAdmitted,
  stageRunInputIsAdmitted,
} from "../../src/core/stage-admission";
import type { CurrentAttentionTag } from "../../src/core/workflow-observation";
import { ActivityComposer } from "./ActivityComposer.tsx";
import { RegistrationChange } from "./DocumentChangeView.tsx";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import {
  WorkbenchDialogue,
  WorkbenchDialogueMessage,
  WorkbenchDialogueMessages,
  WorkbenchProse,
} from "./primitives/WorkbenchDialogue.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSectionHeader } from "./primitives/WorkbenchSectionHeader.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { RunEventTimeline } from "./RunEventTimeline.tsx";
import { type ActivityTimelineViewState, conversationRunEvents } from "./run-event-presentation.ts";
import type { SubmittedSaveIdentity } from "./useWorkItemCommands.ts";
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
    case "STAGE_AUTHORITY_PRECONDITION":
      return "Requirements authority prerequisite unresolved";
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

export const useProposalEligibility = (
  created: RunEvent | undefined,
  runId: Run["id"] | null,
  sequence: number,
  enabled: boolean,
) => {
  const proof = useQuery({
    queryKey: workbenchQueryKeys.proposalEligibility(created?.id ?? null, runId, sequence),
    queryFn: () => {
      if (!created || !runId) throw new TypeError("current proposal is unavailable");
      return api.observeProposalAdoptionEligibility(created.id, runId, sequence);
    },
    enabled: enabled && !!created && !!runId,
    retry: false,
    refetchInterval: 1000,
    placeholderData: keepPreviousData,
  });
  return {
    error: proof.error,
    matches:
      enabled &&
      proof.isSuccess &&
      proof.isFetchedAfterMount &&
      !proof.isPlaceholderData &&
      proposalEligibilityMatchesCreated(created, proof.data),
  };
};

const DECISION_STAGES = [
  "R1",
  "R2",
  "DESIGN",
  "PLAN",
  "R3",
  "AWAITING_SIGNOFF",
  "EXECUTION",
  "AWAITING_ACCEPTANCE",
] as const;
const RETURN_TARGETS = stageOrder.filter(isPreSignoffStage);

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
  decisions,
  decisionsReady,
  artifacts,
  currentArtifactRefId = null,
  approvalId = null,
  reachedStages,
  currentRunId,
  currentAttention,
  suppliedDecisionInput,
  mutationsDisabled = false,
  returnMutationsDisabled = mutationsDisabled,
  onMutationRefresh,
  onMutationError,
  onRevise,
  footerActions,
  returnOnly = false,
  defaultReturnTo = null,
  defaultReason = null,
}: Readonly<{
  workItem: WorkItem;
  run: Run | null;
  runs: readonly Run[];
  events: readonly RunEvent[];
  allEvents: readonly RunEvent[];
  decisions: readonly WorkItemDecision[];
  decisionsReady: boolean;
  artifacts: readonly ArtifactRef[];
  currentArtifactRefId?: ArtifactRef["id"] | null;
  approvalId?: ApprovalId | null;
  reachedStages: ReadonlySet<WorkStage>;
  currentRunId: Run["id"] | null;
  currentAttention: CurrentAttentionTag;
  suppliedDecisionInput?: StageDecisionInput | null;
  mutationsDisabled?: boolean;
  returnMutationsDisabled?: boolean;
  onMutationRefresh: () => Promise<void>;
  onMutationError?: (error: unknown, settled?: boolean, submission?: SubmittedSaveIdentity) => void;
  onRevise?: () => void;
  /** Already-owned compact sibling controls (Cancel/local state action) shown in the same action row. */
  footerActions?: ReactNode;
  returnOnly?: boolean;
  /** Advisory target only. The operator chooses and confirms the Return decision. */
  defaultReturnTo?: (typeof RETURN_TARGETS)[number] | null;
  defaultReason?: string | null;
}>) => {
  const queryClient = useQueryClient();
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnTo, setReturnTo] = useState<(typeof RETURN_TARGETS)[number] | "">("");
  const [reason, setReason] = useState("");
  // The advisory target is a default only: operator edits win, and no state
  // synchronization effect is needed to let it arrive after mount.
  const effectiveReturnTo: (typeof RETURN_TARGETS)[number] | "" =
    returnTo === "" && workItem.stage !== "AWAITING_SIGNOFF" ? (defaultReturnTo ?? "") : returnTo;
  const effectiveReason = reason === "" ? (defaultReason ?? "") : reason;
  const [regionError, setRegionError] = useState<string | null>(null);
  const [failedDecision, setFailedDecision] = useState<StageDecisionCommand | null>(null);
  // The selected WorkItem owns decisions observation for every composition
  // of this region; dispatch still independently rechecks the daemon fence.
  const decisionSequence = decisions.at(-1)?.sequence ?? 0;

  const expectedStage = DECISION_STAGES.find((candidate) => candidate === workItem.stage) ?? null;
  const latestSequence = events.reduce((maximum, event) => Math.max(maximum, event.sequence), 0);
  const recordedDecision = decisions.at(-1) ?? null;
  const stageDecisionInput =
    suppliedDecisionInput === undefined
      ? stageDecisionInputForCurrent(
          workItem,
          run,
          runs,
          allEvents,
          artifacts,
          currentArtifactRefId,
          reachedStages,
          decisions,
        )
      : suppliedDecisionInput;
  const completionOptions = humanStageCompletionOptions(workItem);
  const completion: StageCompletion | null =
    stageDecisionInput?.completion !== null &&
    stageDecisionInput?.completion !== undefined &&
    completionOptions.some((option) => canonicalJson(option) === canonicalJson(stageDecisionInput.completion))
      ? stageDecisionInput.completion
      : (completionOptions.find((option) => option.stage === "R1" && option.outcome === "CONFIRMED") ??
        completionOptions[0] ??
        null);
  const proposedDecision = (() => {
    try {
      return stageDecisionInput === null || completion === null
        ? null
        : currentProposedStageDecision(stageDecisionInput, completion);
    } catch {
      // Incomplete or incoherent history cannot authorize consent.
      return null;
    }
  })();
  const target = proposedDecision?.target ?? null;
  const currentProposalId = target?.tag === "PROPOSAL" ? target.proposalEventId : null;
  const created = currentProposalId ? allEvents.find((event) => event.id === currentProposalId) : undefined;
  // A linked attempt can review an earlier producer's exact proposal. The
  // proof sequence always belongs to the Run receiving the human decision.
  const proposalRunId = currentProposalId === null ? null : currentRunId;

  // The same pure decision input governs current attention and this
  // consent/Return surface; only the command owner performs effects.
  const isCurrent = (run?.id ?? null) === currentRunId && expectedStage !== null && decisionsReady;
  const canDecide =
    !returnOnly &&
    isCurrent &&
    !mutationsDisabled &&
    currentAttention !== "CONVERGING" &&
    currentAttention !== "MUTATION_CONFLICT";
  const findings =
    created?.event.tag === "ARTIFACT_PROPOSAL_CREATED" &&
    created.event.role === "R3" &&
    created.event.assessment?.result === "FINDINGS";
  // The findings observation proves repair. Advance depends on the current Plan.
  const plan = (() => {
    try {
      return findings ? currentLifecycleOutput(workItem.id, "PLAN", artifacts) : null;
    } catch {
      return null;
    }
  })();
  const delivery = useQuery({
    queryKey: workbenchQueryKeys.artifactContent(plan?.id ?? null),
    queryFn: () => api.readArtifactContent(plan!.id),
    enabled: canDecide && plan !== null,
    select: (bytes) => admitSignedTaskBlockForSchema(workItem.schemaId, parseSignedTaskBlockFromPlan(bytes)),
    retry: false,
  });
  const proposalProof = useProposalEligibility(created, proposalRunId, latestSequence, canDecide && !findings);
  const proofError = findings ? delivery.error : proposalProof.error;
  const canAccept =
    canDecide &&
    proposedDecision !== null &&
    (proposedDecision.target.tag === "ARTIFACT" ||
      (findings ? plan !== null && delivery.isSuccess : proposalProof.matches));
  const returnOptions: readonly WorkStage[] = RETURN_TARGETS.filter((candidate) => {
    if (stageDecisionInput === null) return false;
    try {
      return stageReturnIsAdmitted(stageDecisionInput, { tag: "RETURN", returnTo: candidate, reason: "Return" });
    } catch {
      return false;
    }
  });
  const canReturn =
    isCurrent && !returnMutationsDisabled && currentAttention !== "MUTATION_CONFLICT" && returnOptions.length > 0;

  const currentReceipt =
    recordedDecision?.event.tag === "STAGE_DECISION_RECORDED" && recordedDecision.event.owningStage === workItem.stage
      ? recordedDecision
      : null;
  const failedDecisionPersisted =
    failedDecision !== null &&
    decisions.some(
      (receipt) =>
        receipt.event.tag === "STAGE_DECISION_RECORDED" &&
        receipt.sequence > failedDecision.expectedDecisionSequence &&
        receipt.event.owningStage === failedDecision.expectedStage &&
        canonicalJson(receipt.event.decision) === canonicalJson(failedDecision.decision),
    );

  const dispatch = useMutation({
    mutationFn: async (decision: StageDecisionCommand["decision"]) => {
      if (
        expectedStage === null ||
        stageDecisionInput === null ||
        (decision.tag === "RETURN" ? !canReturn : !canDecide)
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
      let admitted: boolean;
      try {
        admitted = stageDecisionIsAdmitted(stageDecisionInput, decision);
      } catch {
        throw new TypeError("stage decision admission could not be established");
      }
      if (!admitted) throw new TypeError("stage decision is no longer admitted");
      // Re-read the exact Run history at dispatch time. A poll that advanced
      // the sequence invalidates this proof; no stale view may submit a
      // decision that was reviewed against an earlier turn.
      const fresh =
        run === null ? undefined : queryClient.getQueryData<readonly RunEvent[]>(workbenchQueryKeys.runEvents(run.id));
      const freshSequence =
        fresh === undefined ? latestSequence : fresh.reduce((maximum, event) => Math.max(maximum, event.sequence), 0);
      if (freshSequence !== latestSequence) throw new TypeError("stage proof changed before submission");
      const command: StageDecisionCommand = {
        expectedStage,
        expectedApprovalId: approvalId,
        expectedDecisionSequence: decisionSequence,
        expectedSourceSha256: workItem.sourceSha256,
        expectedRunId: run?.id ?? null,
        expectedRunEventSequence: latestSequence,
        decision,
      };
      if (!findings && decision.tag === "ACCEPT" && decision.target.tag === "PROPOSAL") {
        const observed = await api.observeProposalAdoptionEligibility(
          decision.target.proposalEventId,
          proposalRunId ?? "",
          latestSequence,
        );
        if (!proposalEligibilityMatchesCreated(created, observed)) throw new TypeError("reviewed proposal changed");
      }
      return api.submitStageDecision(workItem.id, command);
    },
    onSuccess: async (_receipt, decision) => {
      setRegionError(null);
      setFailedDecision(null);
      if (decision.tag === "RETURN") {
        setReturnOpen(false);
        setReturnTo("");
        setReason("");
      }
      await queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemDecisions(workItem.id) });
      await onMutationRefresh();
    },
    onError: async (error, decision) => {
      setFailedDecision(
        expectedStage === null
          ? null
          : {
              expectedStage,
              expectedApprovalId: approvalId,
              expectedDecisionSequence: decisionSequence,
              expectedSourceSha256: workItem.sourceSha256,
              expectedRunId: run?.id ?? null,
              expectedRunEventSequence: latestSequence,
              decision,
            },
      );
      setRegionError(error instanceof Error ? error.message : String(error));
      await queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemDecisions(workItem.id) });
      await onMutationRefresh();
      onMutationError?.(error, true);
    },
  });

  const proposedLabel =
    stageDecisionInput?.completion === null || stageDecisionInput?.completion === undefined
      ? null
      : stageCompletionProductLabel(stageDecisionInput.completion);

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
    currentReceipt === null || currentReceipt.event.tag !== "STAGE_DECISION_RECORDED" ? null : (
      <WorkbenchStatus
        tone={currentReceipt.event.decision.tag === "RETURN" ? "warning" : "success"}
        label={currentReceipt.event.decision.tag === "RETURN" ? "Return recorded" : "Advance recorded"}
      />
    );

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
            label="Advance"
            testId="stage-decision-accept"
            tone="primary"
            loading={dispatch.isPending}
            disabled={!canAccept || dispatch.isPending || currentReceipt !== null}
            onClick={() => {
              dispatch.mutate(proposedDecision);
            }}
          />
        )}
        {!returnOnly && onRevise !== undefined && proposedDecision !== null && !dispatch.isPending ? (
          <WorkbenchAction
            label="Request revision"
            testId="stage-decision-revise"
            tone="secondary"
            disabled={!canDecide}
            onClick={onRevise}
          />
        ) : null}
        {canReturn && !dispatch.isPending ? (
          <WorkbenchAction
            label="Return to an earlier step"
            testId="stage-decision-return"
            tone="secondary"
            onClick={() => {
              if (
                workItem.stage === "AWAITING_SIGNOFF" &&
                !returnOpen &&
                returnTo === "" &&
                defaultReturnTo != null &&
                returnOptions.includes(defaultReturnTo)
              )
                setReturnTo(defaultReturnTo);
              setReturnOpen((value) => !value);
            }}
          />
        ) : null}
        {footerActions}
      </div>
      {returnOpen ? (
        <form
          className="order-stage-decision-return"
          onSubmit={(event) => {
            event.preventDefault();
            if (effectiveReturnTo === "" || effectiveReason.trim().length === 0) return;
            dispatch.mutate({ tag: "RETURN", returnTo: effectiveReturnTo, reason: effectiveReason.trim() });
          }}
        >
          {workItem.stage === "AWAITING_SIGNOFF" ? (
            <WorkbenchNotice
              tone="warning"
              title="Returning starts a new provider run"
              description="Your existing documents stay in place. The selected step and later steps will need fresh review before approval."
            />
          ) : null}
          <Selector
            label="Return to"
            width="100%"
            isRequired
            value={effectiveReturnTo}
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
            value={effectiveReason}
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
              disabled={
                !canReturn ||
                dispatch.isPending ||
                effectiveReturnTo === "" ||
                !returnOptions.includes(effectiveReturnTo) ||
                effectiveReason.trim().length === 0
              }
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
      {created && (proofError || (findings && !plan)) ? (
        <WorkbenchNotice
          tone="warning"
          title="Advance unavailable"
          description={proofError ? actionFailureDescription(proofError) : "Cannot verify the current Plan."}
        />
      ) : null}
      {regionError === null || failedDecisionPersisted ? null : (
        <WorkbenchNotice tone="danger" title="Stage decision could not be recorded" description={regionError} />
      )}
    </div>
  );
};

export const StageRunMaterial = ({
  workItem,
  reachedStages,
  decisions,
  decisionsReady,
  stage,
  runs,
  runEvents,
  artifacts,
  currentArtifactRefId,
  companion,
  inReview = false,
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
  returnMutationsDisabled = mutationsDisabled,
  onRequiredInputFocused,
  onSelectedRunChange,
  onOpenEvidence,
  onOpenProposalReview,
  onOpenEventDetail,
  timelineView,
  onTimelineViewChange,
  onMutationRefresh,
  onMutationError,
}: Readonly<{
  workItem?: WorkItem;
  reachedStages?: ReadonlySet<WorkStage>;
  decisions: readonly WorkItemDecision[];
  decisionsReady: boolean;
  stage: PreSignoffStage;
  runs: readonly Run[];
  runEvents: readonly RunEvent[];
  artifacts?: readonly ArtifactRef[];
  currentArtifactRefId?: ArtifactRef["id"] | null;
  companion?: ReactNode;
  inReview?: boolean;
  selectedRunId: Run["id"] | null;
  currentRunId: Run["id"] | null;
  currentInteraction: StageRunInteraction | null;
  currentCancellationAdmitted: boolean;
  currentAttention: CurrentAttentionTag;
  focusedRequiredInputEventId: RunEvent["id"] | null;
  stateNotice?: ReactNode;
  stateAction?: ReactNode;
  mutationsDisabled?: boolean;
  returnMutationsDisabled?: boolean;
  activityDraft: ActivityDraft | null;
  onActivityDraftChange: ActivityDraftUpdate;
  onRequiredInputFocused: (eventId: RunEvent["id"]) => void;
  onSelectedRunChange: (runId: Run["id"]) => void;
  onOpenEvidence: (selection: EvidenceSelection) => void;
  onOpenProposalReview?: (selection: ProposalSelection) => void;
  onOpenEventDetail?: (selection: RunEventDetailSelection) => void;
  timelineView: ActivityTimelineViewState | null;
  onTimelineViewChange: (next: ActivityTimelineViewState) => void;
  onMutationRefresh: (acceptedEvent?: RunEvent) => Promise<void>;
  onMutationError?: (error: unknown, settled?: boolean, submission?: SubmittedSaveIdentity) => void;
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
      await onMutationRefresh();
      onMutationError?.(error, true);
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
      decisions,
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
  // One current working draft is material beside the dialogue, not an
  // exclusive Review screen. Superseded revisions remain inspection history.
  let draftEvent: RunEvent | null = null;
  if (workItem !== undefined && selectedIsCurrent && stage !== "R3") {
    try {
      const head = currentUnacceptedDraftHead({
        workItemId: workItem.id,
        stage,
        runs,
        decisions,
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
        <WorkbenchProse>{draftEvent.event.content}</WorkbenchProse>
        {draftEvent.event.registration ? (
          <RegistrationChange key={draftEvent.id} eventId={draftEvent.id} proposal={draftEvent.event} />
        ) : null}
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
                {event.event.question}
              </WorkbenchDialogueMessage>
            );
          if (event.event.tag === "AGENT_MESSAGE_FINAL")
            return (
              <WorkbenchDialogueMessage key={event.id} sender="assistant" timestamp={timestamp} name="Agent">
                {event.event.text}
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
  const composer =
    selectedIsCurrent && interaction !== null ? (
      <ActivityComposer
        run={selectedRun}
        pending={pending}
        draft={activityDraft}
        onDraftChange={onActivityDraftChange}
        canReply={canReply}
        canRebindDraft={activityDraft !== null && activityDraftCanRebind(activityDraft, selectedRun, runs, runEvents)}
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
          await onMutationRefresh();
          onMutationError?.(error, true);
        }}
      />
    ) : undefined;
  const feedback = actionError ? (
    <WorkbenchNotice
      tone="danger"
      title={actionFailureTitle(actionError)}
      description={actionFailureDescription(actionError)}
    />
  ) : null;
  if (inReview) {
    return (
      <>
        <div data-testid="workbench-dialogue-transcript">{conversationEvents.length > 0 ? transcript : null}</div>
        {feedback}
        {composer}
        {cancelAction}
      </>
    );
  }
  const decisionRegion =
    selectedIsCurrent && workItem !== undefined && workItem.stage === stage ? (
      <StageDecisionRegion
        returnOnly={stage === "R3"}
        workItem={workItem}
        run={selectedRun}
        runs={runs}
        events={events}
        allEvents={runEvents}
        artifacts={artifacts ?? []}
        currentArtifactRefId={currentArtifactRefId ?? null}
        reachedStages={reachedStages ?? new Set<WorkStage>()}
        decisions={decisions}
        decisionsReady={decisionsReady}
        currentRunId={currentRunId}
        currentAttention={currentAttention}
        mutationsDisabled={mutationsDisabled}
        returnMutationsDisabled={returnMutationsDisabled}
        onMutationRefresh={onMutationRefresh}
        onMutationError={onMutationError}
        onRevise={() => setComposerFocusToken((token) => token + 1)}
        footerActions={stateAction === undefined && cancelAction === null ? undefined : footerActions}
      />
    ) : null;
  return (
    <section className="order-activity-material" data-testid="stage-run-material">
      <div className="order-activity-detail" data-testid="activity-detail">
        <WorkbenchDialogue
          transcript={
            <>
              {transcriptIdentity}
              {transcript}
              {draftPreview}
            </>
          }
          activity={chronology}
          relatedMaterial={companion}
          state={
            !selectedIsCurrent ? undefined : (
              <div className="order-activity-workflow-state">
                {feedback}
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
          composer={composer}
        />
      </div>
    </section>
  );
};
