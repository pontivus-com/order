import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Run, WorkItem } from "../../src/core/contracts.ts";

import {
  type DraftHeadInput,
  deriveProposalDecision,
  proposalDecisionMatchesPhase,
  proposalEligibilityMatchesCreated,
  proposalIsCurrentContent,
  type StageRunInteraction,
  stageProposalDecisionIsCurrent,
} from "../../src/core/stage-admission";
import { DocumentChangeView } from "./DocumentChangeView.tsx";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchReview } from "./primitives/WorkbenchReview.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";
import type { SubmittedSaveIdentity } from "./useWorkItemCommands.ts";
import {
  connectivityNoticeRequired,
  lifecycleArtifactLabel,
  type ProposalSelection,
  proposalDispositionFor,
  retainedRefreshFailureCount,
} from "./workbench-presentation.ts";

const failureTitle = (error: unknown): string => {
  if (!api.isOrderHttpRequestFailure(error)) return "Proposal action failed";
  switch (error.orderError.code) {
    case "STALE_AUTHORITY":
      return "Workflow authority is stale";
    case "CURRENT_STATE_CONFLICT":
      return "Workflow state changed during the action";
    case "WORK_ITEM_SOURCE_CONFLICT":
      return "Proposal target requires settlement";
    case "SOURCE_AUTHORITY_STALE":
      return "Work request source is stale";
    default:
      return "Proposal action failed";
  }
};

const decodeBase = (bytes: Uint8Array): string | undefined => {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
};

const failureDescription = (error: unknown): string =>
  api.isOrderHttpRequestFailure(error)
    ? error.orderError.message
    : error instanceof Error
      ? error.message
      : String(error);

const eligibilityRefusal = (error: unknown, unproved: boolean): string => {
  if (api.isOrderHttpRequestFailure(error)) {
    switch (error.orderError.code) {
      case "CURRENT_STATE_CONFLICT":
        return (
          "Adopt is unavailable: the proposal is no longer applicable to the current owner, material or target. " +
          error.orderError.message
        );
      case "NOT_FOUND":
        return "Adopt is unavailable: the exact proposal or Run could not be resolved.";
      case "STALE_AUTHORITY":
        return "Adopt is unavailable: the approved authority is stale and must be reconciled first.";
      case "WORK_ITEM_SOURCE_CONFLICT":
      case "SOURCE_AUTHORITY_STALE":
        return "Adopt is unavailable: the governed source requires settlement or reconciliation first.";
      default:
        return `Adopt is unavailable: authoritative applicability could not be proved. ${error.orderError.message}`;
    }
  }
  return unproved
    ? "Adopt is unavailable until authoritative applicability is observed for this exact proposal and Run sequence."
    : error instanceof Error
      ? error.message
      : String(error);
};

export const ProposalReview = ({
  workItem,
  selection,
  currentRunId,
  currentInteraction,
  draftInput,
  mutationsDisabled = false,
  onBack,
  onDecisionSettled,
  onMutationError,
}: Readonly<{
  workItem: WorkItem;
  selection: ProposalSelection;
  currentRunId: Run["id"] | null;
  currentInteraction: StageRunInteraction | null;
  draftInput: DraftHeadInput | null;
  mutationsDisabled?: boolean;
  onBack: () => void;
  onDecisionSettled: () => void;
  onMutationError?: (error: unknown, settled?: boolean, submission?: SubmittedSaveIdentity) => void;
}>) => {
  const queryClient = useQueryClient();
  const eventsQuery = useQuery({
    queryKey: workbenchQueryKeys.runEvents(selection.runId),
    queryFn: () => api.listRunEvents(selection.runId, 0),
    refetchInterval: 1000,
  });
  const events = eventsQuery.data ?? [];
  const proposalEvent = events.find((event) => event.id === selection.eventId);
  const proposal = proposalEvent?.event.tag === "ARTIFACT_PROPOSAL_CREATED" ? proposalEvent.event : null;
  // Only the current content encoding has a primary review projection. A
  // retained patch-encoded event stays immutable history, not a current draft.
  const currentContentProposal = proposal !== null && proposalIsCurrentContent(proposal) ? proposal : null;
  const targetQuery = useQuery({
    queryKey: workbenchQueryKeys.proposalTarget(selection.eventId),
    queryFn: () => api.readProposalTarget(selection.eventId),
    enabled: proposal !== null,
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const disposition = proposal === null ? null : proposalDispositionFor(events, selection.eventId);
  const expectedSequence = (draftInput?.events ?? [])
    .filter((event) => event.runId === currentRunId)
    .reduce((maximum, event) => Math.max(maximum, event.sequence), 0);
  // The draft phase is A's canonical decision over the full admitted linked
  // STAGE lineage, never a bare selected-Run event array.
  let currentDecision: ReturnType<typeof deriveProposalDecision> = { tag: "NONE" };
  if (draftInput !== null) {
    try {
      currentDecision = deriveProposalDecision(draftInput);
    } catch {
      /* an incoherent lineage admits no draft phase */
    }
  }
  const ownsDecision =
    currentRunId !== null &&
    stageProposalDecisionIsCurrent(
      workItem,
      selection.runId,
      currentRunId,
      currentInteraction,
      currentDecision,
      selection.eventId,
    );
  const decisionOpen = ownsDecision && proposalDecisionMatchesPhase(currentDecision, selection.eventId, "PENDING");
  const directAdoptionOpen = decisionOpen && proposal?.role === "GOVERNANCE";
  const adoptionRetryOpen =
    ownsDecision && proposalDecisionMatchesPhase(currentDecision, selection.eventId, "ADOPTION_IN_PROGRESS");
  // Authoritative, read-only pending-adoption proof. Raw target inspection is
  // never publication eligibility; the browser does not interpret the patch to
  // grant authority.
  // The key embeds the 1s-polled Run-event sequence. Keep the last successful
  // observation mounted while the exact next sequence is in flight so the
  // refusal surface and controls do not flash on every poll.
  const eligibilityQuery = useQuery({
    queryKey: workbenchQueryKeys.proposalEligibility(selection.eventId, currentRunId, expectedSequence),
    queryFn: () => {
      if (currentRunId === null) throw new TypeError("proposal owner is unavailable");
      return api.observeProposalAdoptionEligibility(selection.eventId, currentRunId, expectedSequence);
    },
    enabled: proposal !== null && decisionOpen && !mutationsDisabled,
    retry: false,
    refetchInterval: 1000,
    placeholderData: keepPreviousData,
  });
  // Retained matching data stays inspectable, but it can never authorize Adopt:
  // only the response observed for the exact proposal id and Run sequence does.
  // Placeholder data keeps the refusal mounted; cold absence or a genuine
  // error with no retained observation is the only pending state.
  const observedProof = eligibilityQuery.data;
  const proofBound = proposalEligibilityMatchesCreated(proposalEvent, observedProof);
  const eligibilityProof =
    eligibilityQuery.isSuccess && !eligibilityQuery.isPlaceholderData && proofBound && observedProof !== undefined
      ? observedProof
      : null;
  const adoptRefusal =
    !decisionOpen || eligibilityProof !== null || (eligibilityQuery.data === undefined && eligibilityQuery.isPending)
      ? null
      : eligibilityRefusal(eligibilityQuery.error, !eligibilityQuery.isError);
  const refreshFailures = retainedRefreshFailureCount(eventsQuery, targetQuery, eligibilityQuery);
  const refreshDegraded = connectivityNoticeRequired(refreshFailures);
  const invalidate = (): Promise<void> => invalidateWorkbenchMutation(queryClient, workItem.id);
  const decision = useMutation({
    mutationFn: async (action: "ADOPT" | "REJECT" | "RETRY_ADOPTION") => {
      // Reject keeps its own decision/state admission; durable ADOPTION_IN_PROGRESS
      // reconciliation uses its own intent identity, not pending applicability
      // proof. Only a fresh pending Adopt requires the authoritative CREATED
      // proof — no browser interpretation or raw target read can stand in for it.
      if (mutationsDisabled || !ownsDecision || (action === "RETRY_ADOPTION" ? !adoptionRetryOpen : !decisionOpen))
        throw new TypeError("proposal decision is not current");
      if (action === "REJECT") {
        await api.rejectProposal(selection.eventId);
      } else {
        if (action === "ADOPT" && (!directAdoptionOpen || eligibilityProof === null))
          throw new TypeError("separate GOVERNANCE adoption is not admitted");
        await api.adoptProposal(selection.eventId);
      }
    },
    onSuccess: async () => {
      await invalidate();
      onDecisionSettled();
    },
    onError: async (error) => {
      await Promise.all([invalidate(), targetQuery.refetch()]);
      onMutationError?.(error, true);
    },
  });

  // Only cold absence replaces the surface. A failed same-key refresh with a
  // retained coherent observation keeps the review, target and decision slots.
  if (eventsQuery.data === undefined && eventsQuery.isPending)
    return <WorkbenchState kind="loading" title="Loading proposal review…" />;
  if (eventsQuery.data === undefined && eventsQuery.isError)
    return (
      <WorkbenchState
        kind="error"
        title="Proposal review unavailable"
        description={eventsQuery.error instanceof Error ? eventsQuery.error.message : String(eventsQuery.error)}
      />
    );
  if (proposal === null)
    return (
      <WorkbenchState
        kind="empty"
        title="Proposal is no longer available"
        description="Return to the owning workflow step to select a current proposal event."
      />
    );
  // The primary review surface is a projection of the exact proposed `content`
  // against the exact pinned base. No model-authored patch syntax is parsed and
  // no read authority is added; a base that could not be read simply leaves the
  // complete proposed document inspectable without claimed change markers.
  const baseBytes =
    currentContentProposal === null ? undefined : currentContentProposal.baseSha256 === null ? null : targetQuery.data;
  const base = baseBytes === undefined || baseBytes === null ? baseBytes : decodeBase(baseBytes);

  const adoptionRequested = proposalDecisionMatchesPhase(currentDecision, selection.eventId, "ADOPTION_IN_PROGRESS");
  const verdict =
    disposition === "ADOPTED"
      ? { label: "Adopted", tone: "success" as const, currentness: "Proposal history" }
      : disposition === "REJECTED"
        ? { label: "Rejected", tone: "neutral" as const, currentness: "Proposal history" }
        : adoptionRequested
          ? { label: "Adoption in progress", tone: "warning" as const, currentness: "Current proposal" }
          : !decisionOpen
            ? { label: "Proposal no longer current", tone: "neutral" as const, currentness: "Proposal history" }
            : { label: "Pending review", tone: "info" as const, currentness: "Current proposal" };

  return (
    <section data-testid="proposal-review-workspace" className="order-proposal-review">
      <WorkbenchReview
        title="Proposed document change"
        description="Review the proposed change against the governed target."
        verdict={verdict}
        sections={[
          {
            id: "target",
            title: "Target",
            content: <p>{lifecycleArtifactLabel(proposal.role)}</p>,
          },
          {
            id: "rationale",
            title: "Rationale",
            content: <p>{proposal.rationale}</p>,
          },
          {
            id: "proposed-document",
            title: "Document change",
            content: (
              <>
                {targetQuery.isPending ? (
                  <WorkbenchState kind="loading" title="Loading exact proposal target…" />
                ) : null}
                {targetQuery.isError ? (
                  <WorkbenchNotice
                    tone="warning"
                    title="Exact proposal base unavailable"
                    description="The original target cannot be read at its expected identity. Adoption is unavailable; the complete proposed document remains inspectable."
                    action={
                      <WorkbenchAction
                        label="Retry target inspection"
                        onClick={() => {
                          void targetQuery.refetch();
                        }}
                      />
                    }
                  />
                ) : null}
                {currentContentProposal !== null ? (
                  <DocumentChangeView content={currentContentProposal.content} base={base} />
                ) : (
                  <WorkbenchState
                    kind="empty"
                    title="Retained patch proposal"
                    description="This historical proposal remains immutable evidence; it has no current content projection."
                  />
                )}
              </>
            ),
          },
          ...(adoptionRequested && disposition === null
            ? [
                {
                  id: "adoption-state",
                  title: "Status",
                  content: (
                    <WorkbenchNotice
                      tone="warning"
                      title="Adoption in progress"
                      description="The canonical document is being reconciled."
                    />
                  ),
                },
              ]
            : []),
          ...(adoptRefusal === null
            ? []
            : [
                {
                  id: "adopt-refusal",
                  title: "Adopt unavailable",
                  content: (
                    <div data-testid="proposal-eligibility-refusal">
                      <WorkbenchNotice
                        tone="warning"
                        title="Adopt is not currently admissible"
                        description={adoptRefusal}
                      />
                    </div>
                  ),
                },
              ]),
          ...(refreshDegraded || (eventsQuery.isError && eventsQuery.data !== undefined)
            ? [
                {
                  id: "review-connectivity",
                  title: "Review refresh",
                  content: (
                    <div data-testid="proposal-connectivity-notice">
                      <WorkbenchNotice
                        tone="warning"
                        title="Proposal observation is being retried"
                        description="The retained proposal and exact target remain inspectable. Adopt stays disabled until authoritative applicability is proved again."
                      />
                    </div>
                  ),
                },
              ]
            : []),
          ...(decision.error === null
            ? []
            : [
                {
                  id: "decision-error",
                  title: "Decision failed",
                  content: (
                    <WorkbenchNotice
                      tone="danger"
                      title={failureTitle(decision.error)}
                      description={failureDescription(decision.error)}
                    />
                  ),
                },
              ]),
        ]}
        decisions={
          <div className="order-proposal-decisions">
            <WorkbenchAction label="Back to workflow attempt" tone="secondary" onClick={onBack} />
            {decisionOpen ? (
              <>
                <WorkbenchAction
                  label="Reject"
                  tone="destructive"
                  loading={decision.isPending}
                  disabled={mutationsDisabled || decision.isPending}
                  onClick={() => decision.mutate("REJECT")}
                />
                {directAdoptionOpen ? (
                  <WorkbenchAction
                    label="Adopt"
                    tone="primary"
                    loading={decision.isPending}
                    disabled={mutationsDisabled || decision.isPending || eligibilityProof === null}
                    onClick={() => decision.mutate("ADOPT")}
                  />
                ) : null}
              </>
            ) : null}
            {adoptionRetryOpen ? (
              <WorkbenchAction
                label="Retry adoption"
                tone="primary"
                loading={decision.isPending}
                disabled={mutationsDisabled || decision.isPending}
                onClick={() => decision.mutate("RETRY_ADOPTION")}
              />
            ) : null}
          </div>
        }
      />
    </section>
  );
};
