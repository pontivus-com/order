import { TextInput } from "@astryxdesign/core/TextInput";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  candidateFindingReviewStates,
  candidateReviewProofMatchesHistory,
  candidateTestCopyIsAdmitted,
  type deriveAcceptanceDecision,
  reconstructCandidateRounds,
  retainedFindingAssessmentForProof,
} from "../../src/core/candidate-verification";
import type {
  Approval,
  ArtifactRef,
  AuthorityRef,
  CandidateReviewEvent,
  ExecutionTask,
  RunEvent,
  WorkItem,
} from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchResourceList } from "./primitives/WorkbenchResourceList.tsx";
import { WorkbenchReview, type WorkbenchReviewProps } from "./primitives/WorkbenchReview.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";
import { eventEvidence } from "./run-event-presentation.ts";
import type { SubmittedSaveIdentity } from "./useWorkItemCommands.ts";
import {
  acceptanceRoundEntries,
  connectivityNoticeRequired,
  type EvidenceSelection,
  lifecycleArtifactLabel,
  resolveAcceptanceSelection,
  retainedRefreshFailureCount,
  type WorkflowMaterial,
} from "./workbench-presentation.ts";

type Material = Extract<WorkflowMaterial, { kind: "ACCEPTANCE_REVIEW" }>;

/**
 * QA / Verification is automatic after exact sign-off. This surface is one
 * read-only Review of the current candidate, its signed criteria and exact
 * proof. It exposes only genuine hold/recovery: an unresolved VERIFICATION_HELD
 * with exact Approval/round/hold/sequence Resume, classified authority/source
 * return and explicit governed proof reanalysis. There is no ordinary report,
 * submit, retest or human-accept form: those routes have no current productive
 * admission and retained human events remain inspectable with their original
 * provenance.
 */
export const AcceptanceWorkspace = ({
  workItem,
  material,
  approvals,
  histories,
  historyPending,
  historyError,
  refreshFailures = 0,
  input,
  decision,
  signedArtifacts,
  active,
  onDirtyChange,
  onSelectMaterial,
  onReturnCurrent,
  onOpenEvidence,
  onOpenDocument,
  onOpenAttempt,
  onOpenWorkItem,
  onMutationError,
}: Readonly<{
  workItem: WorkItem;
  material: Material;
  approvals: readonly Approval[];
  histories: readonly CandidateReviewEvent[];
  historyPending: boolean;
  historyError: unknown;
  refreshFailures?: number;
  input: Parameters<typeof deriveAcceptanceDecision>[0];
  decision: ReturnType<typeof deriveAcceptanceDecision>;
  signedArtifacts: readonly ArtifactRef[];
  active: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onSelectMaterial: (material: Material, focusId?: string) => void;
  onOpenWorkItem: (id: WorkItem["id"]) => void;
  onReturnCurrent: () => void;
  onOpenEvidence: (selection: EvidenceSelection, focusId?: string) => void;
  onOpenDocument: (artifactId: ArtifactRef["id"], focusId?: string) => void;
  onOpenAttempt: (taskId: string, runId: string, focusId?: string) => void;
  onMutationError: (error: unknown, settled?: boolean, submission?: SubmittedSaveIdentity) => void;
}>) => {
  const queryClient = useQueryClient();
  const { approval, history, round, latest, visibleHistory } = resolveAcceptanceSelection(
    material,
    approvals,
    histories,
    input.approval,
    input.current,
  );
  const current =
    input.current &&
    approval !== null &&
    approval.id === input.approval?.id &&
    round !== undefined &&
    round.id === latest?.id &&
    material.roundId === undefined;
  const selectedFinding = material.findingId ?? null;
  const setSelectedFinding = (id: string | null) =>
    onSelectMaterial(
      { ...material, findingId: id ?? undefined },
      id === null && selectedFinding !== null ? `qa-finding:${selectedFinding}` : undefined,
    );

  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [reanalysisReason, setReanalysisReason] = useState("");
  const [confirmRecovery, setConfirmRecovery] = useState(false);
  const [criterionPending, setCriterionPending] = useState<string | null>(null);
  const [criterionFeedback, setCriterionFeedback] = useState<string | null>(null);
  const requestSerial = useRef(0);
  const dirtyChangeOwner = useRef(onDirtyChange);
  dirtyChangeOwner.current = onDirtyChange;
  useEffect(() => {
    dirtyChangeOwner.current(false);
  }, []);

  // Exact-sequence equality is the authorization gate and is never weakened by
  // retained data: a real error or changed history removes current proof access
  // for actions. Presentation keeps the already-mounted proof from the retained
  // exact facts below while the next sequence resolves.
  const proofMatches =
    !historyPending &&
    historyError == null &&
    (!current || input.diagnostic === null || candidateReviewProofMatchesHistory(history, input.currentProof));

  const artifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.approvalArtifacts(workItem.id, approval?.id ?? null),
    queryFn: () => {
      if (approval === null) throw new TypeError("Approval identity required");
      return api.listApprovalArtifacts(workItem.id, approval.id);
    },
    enabled: approval !== null,
    retry: false,
  });
  const artifacts = approval?.id === input.approval?.id ? signedArtifacts : (artifactsQuery.data ?? []);
  const tasks = input.tasks.filter((task) => task.approvalId === approval?.id);

  let rounds: ReturnType<typeof reconstructCandidateRounds> = new Map();
  let members: readonly (readonly [string, string])[] = [];
  let dispositions: ReturnType<typeof candidateFindingReviewStates> = new Map();
  let observationError = false;
  if (approval !== null && round !== undefined) {
    try {
      rounds = reconstructCandidateRounds(approval, input.tasks, input.runs, input.runEvents, history);
      members = rounds.get(round.id) ?? [];
      dispositions = candidateFindingReviewStates(visibleHistory, rounds, input.tasks, input.runs, input.runEvents);
    } catch {
      members = [];
      observationError = true;
    }
  }
  const memberFor = (id: string) =>
    input.runEvents.find((event) => event.id === members.find((member) => member[0] === id)?.[1]) ?? null;
  const memberProof = (id: string) => {
    const member = memberFor(id);
    if (member === null) return null;
    if (member.event.tag === "TASK_ALREADY_SATISFIED") return { member, state: null, validation: [] };
    if (member.event.tag !== "CANDIDATE_RECORDED") return null;
    const recorded = member.event;
    const state = input.runEvents.find((value) => value.id === recorded.candidateStateEventId) ?? null;
    const validation = recorded.validationEventIds.flatMap((eventId) => {
      const event = input.runEvents.find((value) => value.id === eventId);
      return event === undefined ? [] : [event];
    });
    return { member, state, validation };
  };
  const proofAvailable = (id: string) => proofMatches && memberProof(id) !== null;
  // Presentation only: member proof is reconstructed from retained exact facts,
  // so an in-flight 2s sequence refresh cannot blink already-mounted content.
  // The exact `proofAvailable` gate above still owns every inspection action.
  const proofPresented = (id: string) => memberProof(id) !== null;
  const memberMeaning = (id: string) => {
    const proof = memberProof(id);
    if (proof === null) return "Member proof unavailable";
    if (!proofAvailable(id))
      return proof.member.event.tag === "TASK_ALREADY_SATISFIED" ? "Recorded no-change result" : "Recorded candidate";
    return proof.member.event.tag === "TASK_ALREADY_SATISFIED" ? "No change required" : "Verified candidate";
  };
  const validationResources = (id: string): readonly { runId: string; relativePath: string }[] => {
    const proof = memberProof(id);
    if (proof === null) return [];
    return [
      ...new Map(
        proof.validation.flatMap((event) =>
          eventEvidence(event).map(
            (ref) =>
              [`${event.runId}:${ref.relativePath}`, { runId: event.runId, relativePath: ref.relativePath }] as const,
          ),
        ),
      ).values(),
    ];
  };
  const inspectValidation = (id: string, focusId: string) => {
    const proof = memberProof(id);
    if (proof === null || !proofAvailable(id)) return;
    const resources = validationResources(id);
    if (resources.length === 1 && resources[0] !== undefined) {
      onOpenEvidence({ kind: "EVIDENCE", ...resources[0] }, focusId);
    } else {
      onOpenAttempt(id, proof.member.runId, focusId);
    }
  };

  const openCriterion = async (task: ExecutionTask["id"], ref: AuthorityRef, focusId: string) => {
    if (
      !active ||
      approval === null ||
      criterionPending !== null ||
      !tasks.some((value) => value.id === task && value.acceptanceRefs.includes(ref))
    )
      return;
    const serial = ++requestSerial.current;
    setCriterionPending(focusId);
    setCriterionFeedback(null);
    try {
      const resolved = await queryClient.fetchQuery({
        queryKey: workbenchQueryKeys.approvalCriterion(workItem.id, approval.id, task, ref),
        queryFn: () => api.listApprovalArtifacts(workItem.id, approval.id, { taskId: task, acceptanceRef: ref }),
        staleTime: 0,
        retry: false,
      });
      const artifact = resolved[0];
      if (requestSerial.current !== serial) return;
      if (
        resolved.length !== 1 ||
        artifact === undefined ||
        artifact.workItemId !== workItem.id ||
        artifact.gitCommit !== approval.baselineCommit ||
        artifact.role !== "GOVERNANCE" ||
        !artifacts.some(
          (value) =>
            value.id === artifact.id &&
            value.repositoryPath === artifact.repositoryPath &&
            value.sha256 === artifact.sha256 &&
            value.gitCommit === artifact.gitCommit &&
            value.role === artifact.role,
        )
      ) {
        throw new TypeError("Exact signed criterion document membership is unresolved");
      }
      onOpenDocument(artifact.id, focusId);
    } catch {
      if (requestSerial.current === serial)
        setCriterionFeedback("Exact signed criterion document is unavailable. Reinspect the signed material.");
    } finally {
      if (requestSerial.current === serial) setCriterionPending(null);
    }
  };

  const evidenceActions = (events: readonly RunEvent[], context = "review") =>
    events.flatMap((event) =>
      eventEvidence(event).map((ref) => {
        const id = `qa-evidence:${context}:${event.id}:${ref.relativePath}`;
        return {
          id: `${event.id}:${ref.relativePath}`,
          label: ref.relativePath,
          detail: ref.mediaType,
          action: (
            <WorkbenchAction
              label="View evidence"
              testId={id}
              onClick={() =>
                onOpenEvidence({ kind: "EVIDENCE", runId: event.runId, relativePath: ref.relativePath }, id)
              }
            />
          ),
        };
      }),
    );

  // Exact QA Resume identity: Approval, current round, unresolved hold and the
  // latest expected sequences. It consumes only the recorded hold and never
  // fabricates human acceptance or replays a successful task.
  const held = decision.tag === "HELD" ? decision : null;
  const heldEvent =
    held === null
      ? null
      : (history.find((entry) => entry.id === held.holdEventId && entry.event.tag === "VERIFICATION_HELD") ?? null);
  const roundEvent = held === null ? null : (history.find((entry) => entry.id === held.roundEventId) ?? null);
  const roundCandidateHash =
    roundEvent !== null && "candidateHash" in roundEvent.event && roundEvent.event.candidateHash !== null
      ? roundEvent.event.candidateHash
      : null;
  const currentRoundHash =
    round !== undefined && "candidateHash" in round.event && round.event.candidateHash !== null
      ? round.event.candidateHash
      : null;
  const reviewSequence = history.at(-1)?.sequence ?? 0;
  const currentRunSequence = input.runEvents.reduce((maximum, event) => Math.max(maximum, event.sequence), 0);
  const [copyPending, setCopyPending] = useState<string | null>(null);
  const [copyResult, setCopyResult] = useState<Readonly<{ memberId: string; sequence: number; path: string }> | null>(
    null,
  );
  const canInspectCopy = (task: ExecutionTask) => {
    const member = memberFor(task.id);
    return (
      active &&
      current &&
      approval !== null &&
      currentRoundHash !== null &&
      !historyPending &&
      historyError == null &&
      member !== null &&
      !observationError &&
      candidateTestCopyIsAdmitted(workItem, input, task.id, member.id)
    );
  };
  const inspectCopy = async (task: ExecutionTask) => {
    const member = memberFor(task.id);
    if (
      !canInspectCopy(task) ||
      copyPending !== null ||
      approval === null ||
      currentRoundHash === null ||
      member === null
    )
      return;
    setCopyPending(task.id);
    setCopyResult(null);
    try {
      const path = await api.prepareCandidateTestCopy(workItem.id, approval.id, {
        expectedCandidateHash: currentRoundHash,
        expectedReviewSequence: reviewSequence,
        taskId: task.id,
        candidateEventId: member.id,
      });
      setCopyResult({ memberId: member.id, sequence: reviewSequence, path });
    } catch (error) {
      // No canonical re-read belongs to this read-only copy preparation, so no
      // settlement is asserted; the error is reported explicitly unsettled.
      onMutationError(error, false);
      setFeedback("Isolated inspection could not be prepared against the current proof.");
    } finally {
      setCopyPending(null);
    }
  };
  const canResume =
    current &&
    !historyPending &&
    historyError == null &&
    proofMatches &&
    !pending &&
    approval !== null &&
    held !== null &&
    heldEvent !== null &&
    roundCandidateHash !== null &&
    heldEvent.event.tag === "VERIFICATION_HELD" &&
    !input.mutationConflict &&
    input.coherent;

  const invalidate = (): Promise<void> => invalidateWorkbenchMutation(queryClient, workItem.id);
  const resume = async (): Promise<void> => {
    if (
      !canResume ||
      approval === null ||
      held === null ||
      heldEvent === null ||
      roundCandidateHash === null ||
      heldEvent.event.tag !== "VERIFICATION_HELD"
    )
      return;
    setPending(true);
    setFeedback(null);
    try {
      await api.resumeQaHold(workItem.id, {
        expectedApprovalId: approval.id,
        roundEventId: held.roundEventId,
        holdEventId: held.holdEventId,
        expectedReviewSequence: reviewSequence,
        expectedCandidateHash: roundCandidateHash,
        expectedRunEventSequence: currentRunSequence,
      });
      queryClient.setQueryData(
        workbenchQueryKeys.qaHold(workItem.id, approval.id, held.roundEventId, held.holdEventId, reviewSequence),
        {
          resumed: true,
        },
      );
      await invalidate();
    } catch (error) {
      setFeedback("The hold could not be resumed against the current authority. Reinspect the exact prerequisite.");
      await invalidate();
      onMutationError(error, true);
    } finally {
      setPending(false);
    }
  };

  const recover = async (): Promise<void> => {
    if (!current || approval === null || pending || !confirmRecovery) return;
    setPending(true);
    setFeedback(null);
    try {
      if (decision.tag === "RECONCILE_SOURCE") {
        await api.reconcileAcceptanceSource(workItem.id, approval.id, reviewSequence);
      } else if (decision.tag === "RECONCILE_AUTHORITY") {
        await api.reconcileWorkItemAuthority(workItem.id, {
          expectedApprovalId: approval.id,
          expectedReviewSequence: reviewSequence,
          expectedOwner: decision.owner,
        });
      } else {
        throw new TypeError("No classified recovery is current");
      }
      setConfirmRecovery(false);
      await invalidate();
    } catch (error) {
      setFeedback("Authority reconciliation was rejected. Reinspect current authority.");
      await invalidate();
      onMutationError(error, true);
    } finally {
      setPending(false);
    }
  };

  const reanalyse = async (): Promise<void> => {
    if (!current || approval === null || pending || reanalysisReason.trim().length === 0) return;
    if (decision.tag === "REANALYSE_NO_OP" && currentRoundHash === null) return;
    setPending(true);
    setFeedback(null);
    try {
      if (decision.tag === "REANALYSE_NO_OP") {
        await api.requestCandidateReanalysis(workItem.id, approval.id, {
          actor: "Operator",
          expectedCandidateHash: currentRoundHash ?? "",
          expectedReviewSequence: reviewSequence,
          reason: "NO_OP_CHALLENGE",
          owner: "PLAN",
          findingIds: decision.findingIds,
          rationale: reanalysisReason.trim(),
        });
      } else if (decision.tag === "REANALYSE_PROOF_UNAVAILABLE") {
        await api.requestCandidateReanalysis(workItem.id, approval.id, {
          actor: "Operator",
          expectedCandidateHash: null,
          expectedReviewSequence: reviewSequence,
          reason: "CANDIDATE_PROOF_UNAVAILABLE",
          owner: "PLAN",
          findingIds: [],
          rationale: reanalysisReason.trim(),
        });
      } else {
        throw new TypeError("No governed reanalysis is current");
      }
      setReanalysisReason("");
      await invalidate();
    } catch (error) {
      setFeedback("The return for reanalysis was refused. Reinspect current proof.");
      await invalidate();
      onMutationError(error, true);
    } finally {
      setPending(false);
    }
  };

  const holdCause = heldEvent?.event.tag === "VERIFICATION_HELD" ? heldEvent.event.cause : null;
  const holdDetail = heldEvent?.event.tag === "VERIFICATION_HELD" ? heldEvent.event.detail : null;
  const verdict: WorkbenchReviewProps["verdict"] = (() => {
    if (historyPending) return { label: "Loading current review", tone: "info", description: "Please wait." };
    if (historyError != null || (input.diagnostic !== null && decision.tag === "NONE"))
      return {
        label: "Review could not be updated",
        tone: "danger",
        description: input.diagnostic?.message ?? "Reinspect current evidence.",
      };
    if (!current)
      return {
        label: histories.some((entry) => entry.event.tag === "ACCEPT")
          ? "Accepted candidate"
          : workItem.stage === "EXECUTION"
            ? "Correction in progress"
            : "Historical review",
        tone: "neutral",
        currentness: "Read-only",
      };
    switch (decision.tag) {
      case "HELD":
        return {
          label: "Verification held",
          tone: "danger",
          description: holdDetail ?? "An exact prerequisite must be resolved before settlement.",
        };
      case "PROCESSING":
        return {
          label: "Verifying candidate",
          tone: "info",
          description: "Independent proof is being checked automatically.",
        };
      case "QUEUED":
        return {
          label: "Independent correction queued",
          tone: "info",
          description: "An exact signed defect is being corrected and retested.",
        };
      case "RECONCILE_SOURCE":
      case "RECONCILE_AUTHORITY":
        return {
          label: "Authority changed",
          tone: "warning",
          description: "Return to the exact governing owner before settlement.",
        };
      case "REANALYSE_NO_OP":
        return {
          label: "No-change task challenged",
          tone: "warning",
          description: "Planning must resolve the binding no-change challenge.",
        };
      case "REANALYSE_PROOF_UNAVAILABLE":
        return {
          label: "Candidate proof unavailable",
          tone: "danger",
          description: "Exact proof is irrecoverable; planning must reanalyse.",
        };
      default:
        return {
          label: observationError ? "Candidate proof unavailable" : "Review in progress",
          tone: observationError ? "danger" : "info",
          description: "No human decision is part of automatic QA settlement.",
        };
    }
  })();

  const currentAction = (() => {
    if (!current || historyPending || historyError != null || input.diagnostic !== null) return null;
    if (decision.tag === "HELD")
      return (
        <WorkbenchAction
          label="Resume verification"
          testId="qa-resume"
          tone="primary"
          loading={pending}
          disabled={!canResume || pending}
          onClick={() => {
            void resume();
          }}
        />
      );
    if (decision.tag === "RECONCILE_SOURCE" || decision.tag === "RECONCILE_AUTHORITY")
      return (
        <WorkbenchAction
          label={decision.tag === "RECONCILE_SOURCE" ? "Return to Research" : "Return to governing owner"}
          testId="qa-reconcile"
          tone="primary"
          loading={pending}
          disabled={pending || !input.coherent || input.mutationConflict}
          onClick={() => setConfirmRecovery(true)}
        />
      );
    if (decision.tag === "REANALYSE_NO_OP" || decision.tag === "REANALYSE_PROOF_UNAVAILABLE")
      return (
        <div className="order-qa-reanalysis" data-testid="qa-reanalysis">
          <WorkbenchAction
            label="Enter reason for governed return"
            tone="secondary"
            onClick={() =>
              setReanalysisReason((value) => (value.length === 0 ? "Exact proof requires governed reanalysis." : value))
            }
          />
          <TextInput
            label="Reason for governed return"
            isLabelHidden
            width="100%"
            value={reanalysisReason}
            onChange={setReanalysisReason}
            isDisabled={pending}
          />
          <WorkbenchAction
            label="Return to planning"
            testId="qa-reanalyse"
            tone="primary"
            loading={pending}
            disabled={
              pending ||
              reanalysisReason.trim().length === 0 ||
              (decision.tag === "REANALYSE_NO_OP" && currentRoundHash === null)
            }
            onClick={() => {
              void reanalyse();
            }}
          />
        </div>
      );
    return null;
  })();

  if (!active) return null;
  const acceptanceRefreshFailures = Math.max(refreshFailures, retainedRefreshFailureCount(artifactsQuery));
  const reports = visibleHistory.filter((entry) => entry.event.tag === "REPORT");
  const selectedReport = reports.find((entry) => entry.id === selectedFinding) ?? null;
  // The assessment binds itself from retained exact facts. Keeping it mounted
  // while the 2s sequence settles is presentation only; the exact `proofMatches`
  // gate above still refuses every action without the current sequence proof.
  const selectedAssessment = (() => {
    if (approval === null || selectedReport?.event.tag !== "REPORT" || observationError) return null;
    try {
      const binding = retainedFindingAssessmentForProof(
        {
          approval,
          history: visibleHistory,
          rounds,
          tasks: input.tasks,
          runs: input.runs,
          runEvents: input.runEvents,
        },
        selectedReport.id,
      );
      if (binding === null) return null;
      const assessmentEvent = input.runEvents.find((entry) => entry.id === binding.assessmentEventId);
      return assessmentEvent === undefined ? null : { ...binding.assessment, runId: assessmentEvent.runId };
    } catch {
      return null;
    }
  })();

  return (
    <>
      {criterionFeedback !== null ? <WorkbenchNotice tone="danger" title={criterionFeedback} /> : null}
      {feedback !== null ? (
        <WorkbenchNotice tone="danger" title="Recovery action was refused" description={feedback} />
      ) : null}
      {connectivityNoticeRequired(acceptanceRefreshFailures) ? (
        <div data-testid="acceptance-connectivity-notice">
          <WorkbenchNotice
            tone="warning"
            title="Acceptance observation is being retried"
            description="The last coherent candidate and review history remain visible. Actions needing current proof stay disabled."
          />
        </div>
      ) : null}
      <WorkbenchReview
        title="Acceptance"
        description="Automatic QA verifies the exact signed candidate. Genuine holds require the exact resolved prerequisite."
        verdict={verdict}
        sections={[
          {
            id: "settlement",
            title: "Current settlement",
            content: (
              <>
                {decision.tag === "HELD" ? (
                  <WorkbenchFacts
                    items={[
                      { id: "cause", label: "Hold cause", value: holdCause ?? "Unavailable" },
                      { id: "detail", label: "Resolved prerequisite", value: holdDetail ?? "Unavailable" },
                      { id: "hold", label: "Hold event", value: held?.holdEventId ?? "Unavailable" },
                      { id: "sequence", label: "Review sequence", value: String(reviewSequence) },
                    ]}
                  />
                ) : decision.tag === "PROCESSING" || decision.tag === "QUEUED" ? (
                  <WorkbenchStatus
                    tone="info"
                    label="Verification progresses automatically; no operator submission is needed."
                  />
                ) : null}
                {currentAction}
              </>
            ),
          },
          {
            id: "criteria",
            title: "Acceptance criteria",
            content: tasks.map((task) => (
              <WorkbenchResourceList
                key={task.id}
                label={task.objective}
                items={task.acceptanceRefs.map((ref) => {
                  const id = `criterion:overview:${task.id}:${ref}`;
                  const proofId = `${id}:member-proof`;
                  return {
                    id: ref,
                    label: ref,
                    detail: proofPresented(task.id)
                      ? current
                        ? "Member proof available"
                        : "Historical member proof"
                      : "Member proof unavailable",
                    action: (
                      <>
                        <WorkbenchAction
                          label="Open criterion"
                          testId={id}
                          loading={criterionPending === id}
                          disabled={criterionPending !== null || approval === null}
                          onClick={() => {
                            void openCriterion(task.id, ref, id);
                          }}
                        />
                        {proofPresented(task.id) ? (
                          <WorkbenchAction
                            label="View evidence"
                            testId={proofId}
                            disabled={!proofAvailable(task.id)}
                            onClick={() => inspectValidation(task.id, proofId)}
                          />
                        ) : null}
                      </>
                    ),
                  };
                })}
              />
            )),
          },
          {
            id: "candidate",
            title: "Candidate and evidence",
            content: (
              <>
                {observationError ? <WorkbenchNotice tone="warning" title="Exact member evidence unavailable" /> : null}
                {tasks.map((task) => {
                  const proof = memberProof(task.id);
                  const state = proof?.state;
                  const changesId = `qa-changes:${task.id}`;
                  const validationId = `qa-validation:${task.id}`;
                  return (
                    <WorkbenchResourceList
                      key={task.id}
                      items={[
                        { id: task.id, label: task.objective, detail: memberMeaning(task.id) },
                        ...(state?.event.tag === "CANDIDATE_STATE_RECORDED" && proofPresented(task.id)
                          ? [
                              {
                                id: changesId,
                                label: "Changes",
                                action: (
                                  <WorkbenchAction
                                    label="Inspect changes"
                                    testId={changesId}
                                    disabled={!proofAvailable(task.id)}
                                    onClick={() =>
                                      onOpenEvidence(
                                        {
                                          kind: "EVIDENCE",
                                          runId: state.runId,
                                          relativePath:
                                            state.event.tag === "CANDIDATE_STATE_RECORDED"
                                              ? state.event.patch.relativePath
                                              : "",
                                        },
                                        changesId,
                                      )
                                    }
                                  />
                                ),
                              },
                            ]
                          : []),
                        ...(canInspectCopy(task)
                          ? [
                              {
                                id: `qa-copy:${task.id}`,
                                label: "Isolated inspection",
                                detail:
                                  copyResult?.memberId === proof?.member.id && copyResult?.sequence === reviewSequence
                                    ? copyResult.path
                                    : undefined,
                                action: (
                                  <WorkbenchAction
                                    label="Prepare test copy"
                                    testId={`qa-copy:${task.id}`}
                                    loading={copyPending === task.id}
                                    disabled={copyPending !== null}
                                    onClick={() => {
                                      void inspectCopy(task);
                                    }}
                                  />
                                ),
                              },
                            ]
                          : []),
                        ...(proof !== null && proofPresented(task.id)
                          ? [
                              {
                                id: validationId,
                                label:
                                  proof.member.event.tag === "TASK_ALREADY_SATISFIED"
                                    ? "No-change proof"
                                    : "Independent validation",
                                action: (
                                  <WorkbenchAction
                                    label="View validation"
                                    testId={validationId}
                                    disabled={!proofAvailable(task.id)}
                                    onClick={() => inspectValidation(task.id, validationId)}
                                  />
                                ),
                              },
                            ]
                          : []),
                      ]}
                    />
                  );
                })}
                <WorkbenchResourceList
                  items={artifacts.map((artifact) => ({
                    id: artifact.id,
                    label: lifecycleArtifactLabel(artifact.role),
                    detail: "Read-only signed material",
                    action: (
                      <WorkbenchAction
                        label="Open document"
                        testId={`qa-document:${artifact.id}`}
                        onClick={() => onOpenDocument(artifact.id, `qa-document:${artifact.id}`)}
                      />
                    ),
                  }))}
                />
              </>
            ),
          },
          {
            id: "findings",
            title: "Review findings (read-only history)",
            content: (
              <>
                {reports.length === 0 ? <p>No findings were recorded for this review.</p> : null}
                {reports.map((entry) => {
                  const event = entry.event;
                  if (event.tag !== "REPORT") return null;
                  return (
                    <WorkbenchResourceList
                      key={entry.id}
                      items={[
                        {
                          id: entry.id,
                          label: event.observed,
                          detail: `${tasks.find((task) => task.id === event.taskId)?.objective ?? "Signed task unavailable"} · ${dispositions.get(entry.id) ?? "Recorded finding"}`,
                          meta: (
                            <WorkbenchStatus tone="neutral" label={String(dispositions.get(entry.id) ?? "Recorded")} />
                          ),
                          action:
                            entry.id === selectedFinding ? undefined : (
                              <WorkbenchAction
                                label="Inspect finding"
                                testId={`qa-finding:${entry.id}`}
                                onClick={() => setSelectedFinding(entry.id)}
                              />
                            ),
                        },
                      ]}
                    />
                  );
                })}
                {selectedReport?.event.tag === "REPORT" ? (
                  <>
                    <WorkbenchAction label="Back to findings" onClick={() => setSelectedFinding(null)} />
                    <WorkbenchFacts
                      items={[
                        { id: "expected", label: "Expected behavior", value: selectedReport.event.expected },
                        { id: "observed", label: "Observed behavior", value: selectedReport.event.observed },
                        { id: "reproduction", label: "Reproduction", value: selectedReport.event.reproduction },
                        { id: "impact", label: "Impact", value: selectedReport.event.impact },
                        {
                          id: "criteria",
                          label: "Linked criteria",
                          value: selectedReport.event.acceptanceRefs.join(", ") || "Not classified",
                        },
                      ]}
                    />
                    {selectedAssessment === null ? (
                      <WorkbenchNotice
                        tone="info"
                        title="Independent assessment unavailable"
                        description={
                          proofMatches
                            ? "No QA-linked assessment is proved for this selected candidate member."
                            : "Exact review history is still resolving."
                        }
                      />
                    ) : (
                      <>
                        <WorkbenchFacts
                          label="Independent QA assessment"
                          items={[
                            {
                              id: "assessed-member",
                              label: "Candidate member",
                              value: current ? "Current signed candidate" : "Selected historical round candidate",
                            },
                            {
                              id: "assessment-verdict",
                              label: "Independent QA verdict",
                              value: (
                                <WorkbenchStatus
                                  tone={
                                    selectedAssessment.verdict === "SATISFIED" ||
                                    selectedAssessment.verdict === "NOT_REPRODUCED"
                                      ? "success"
                                      : "warning"
                                  }
                                  label={
                                    selectedAssessment.verdict === "SATISFIED"
                                      ? "Satisfied"
                                      : selectedAssessment.verdict === "NOT_REPRODUCED"
                                        ? "Not reproduced"
                                        : selectedAssessment.verdict === "FAIL_REPAIRABLE"
                                          ? "Correction required"
                                          : "Upstream reanalysis required"
                                  }
                                />
                              ),
                            },
                            {
                              id: "assessment-rationale",
                              label: "Reviewer rationale",
                              value: selectedAssessment.rationale,
                            },
                          ]}
                        />
                        <WorkbenchResourceList
                          label="Independent review evidence"
                          items={selectedAssessment.evidence.map((ref, index) => {
                            const focusId = `qa-assessment-evidence:${selectedReport.id}:${index}`;
                            return {
                              id: focusId,
                              label: `Reviewer evidence ${index + 1}`,
                              detail: ref.mediaType,
                              action: (
                                <WorkbenchAction
                                  label={`Inspect reviewer evidence ${index + 1}`}
                                  testId={focusId}
                                  onClick={() =>
                                    onOpenEvidence(
                                      {
                                        kind: "EVIDENCE",
                                        runId: selectedAssessment.runId,
                                        relativePath: ref.relativePath,
                                      },
                                      focusId,
                                    )
                                  }
                                />
                              ),
                            };
                          })}
                          empty={<p>No independent review evidence was recorded.</p>}
                        />
                      </>
                    )}
                    <WorkbenchResourceList
                      items={evidenceActions(
                        input.runEvents.filter(
                          (event) =>
                            selectedReport.event.tag === "REPORT" && selectedReport.event.evidence.includes(event.id),
                        ),
                        "finding",
                      )}
                    />
                  </>
                ) : null}
              </>
            ),
          },
          {
            id: "history",
            title: "Review history",
            content: (
              <>
                <WorkbenchResourceList
                  items={approvals.flatMap((value) =>
                    acceptanceRoundEntries(histories.filter((entry) => entry.approvalId === value.id)).map(
                      (entry, index) => ({
                        id: entry.id,
                        label: entry.event.tag === "VERIFIED" ? "Verified result" : `Review round ${index + 1}`,
                        detail: new Date(entry.occurredAt).toLocaleString(),
                        action: (
                          <WorkbenchAction
                            label="Inspect round"
                            onClick={() => {
                              onSelectMaterial({ kind: "ACCEPTANCE_REVIEW", approvalId: value.id, roundId: entry.id });
                            }}
                          />
                        ),
                      }),
                    ),
                  )}
                  empty={<p>No correction rounds yet.</p>}
                />
                <WorkbenchResourceList
                  items={visibleHistory.flatMap((entry) => {
                    const event = entry.event;
                    if (event.tag !== "REVIEW_STARTED") return [];
                    const run = input.runs.find((value) => value.id === event.runId);
                    if (run === undefined || run.executionTaskId === null) return [];
                    const taskId = run.executionTaskId;
                    return [
                      {
                        id: entry.id,
                        label: "Independent correction review",
                        detail: new Date(entry.occurredAt).toLocaleString(),
                        action: (
                          <WorkbenchAction
                            label="View correction"
                            testId={`qa-correction:${entry.id}`}
                            onClick={() => onOpenAttempt(taskId, run.id, `qa-correction:${entry.id}`)}
                          />
                        ),
                      },
                    ];
                  })}
                />
              </>
            ),
          },
        ]}
      />
      <WorkbenchConfirmation
        kind="safety"
        open={confirmRecovery}
        title={decision.tag === "RECONCILE_SOURCE" ? "Return to Research" : "Return to governing owner"}
        description="This is a classified governed return. Successful task and QA evidence is retained; the current Approval is retired and fresh sign-off is required."
        confirmLabel="Return to governing owner"
        pending={pending}
        onOpenChange={(open) => {
          if (!open && !pending) setConfirmRecovery(false);
        }}
        onConfirm={() => {
          void recover();
        }}
      />
      <WorkbenchAction label="Back to current step" onClick={onReturnCurrent} />
      {workItem.stage === "COMPLETE" ? <WorkbenchAction label="View final result" onClick={onReturnCurrent} /> : null}
      {!current && histories.some((entry) => entry.event.tag === "ACCEPT") ? (
        <WorkbenchStatus
          tone="neutral"
          label="Historical human acceptance is retained with its original attribution."
        />
      ) : null}
      {(() => {
        const disposition = visibleHistory.findLast((entry) => entry.event.tag === "DISPOSITION");
        const followupId = disposition?.event.tag === "DISPOSITION" ? disposition.event.followupWorkItemId : null;
        if (followupId === null) return null;
        return (
          <WorkbenchResourceList
            items={[
              {
                id: "follow-up-workitem",
                label: "Linked follow-up WorkItem",
                detail: "Retained from historical human disposition",
                action: <WorkbenchAction label="Open follow-up WorkItem" onClick={() => onOpenWorkItem(followupId)} />,
              },
            ]}
          />
        );
      })()}
    </>
  );
};
