import {
  type AgentActivityCategory,
  canonicalEvidenceRefsAreRenderable,
  type EvidenceRef,
  evidenceRefsInPayload,
  type Run,
  type RunEvent,
  type RunRole,
} from "../../src/core/contracts.ts";
import {
  lifecycleArtifactLabel,
  proposalDispositionFor,
  runRoleLabel,
  stageCompletionProductLabel,
  workflowPresentation,
} from "./workbench-presentation.ts";

// One closed, role-aware classification owner. Conversation, ordinary
// chronology and technical-only records are disjoint planes; Issues is an
// overlapping filter predicate, not a second chronology. Filters and subject
// labels are presentation facts derived from canonical payload tags and the
// selected Run.role — never from prose, browser state or a persisted category.
export type ActivityViewFilter = "ALL" | "WORKFLOW" | "AGENT" | "CHECKS" | "ISSUES";
export type ActivityTimelineViewState = Readonly<{
  runId: Run["id"];
  view: ActivityViewFilter;
  order: "newest" | "oldest";
}>;

export type RunEventDisposition = Readonly<{
  plane: "CONVERSATION" | "CHRONOLOGY" | "TECHNICAL";
  filters: readonly ActivityViewFilter[];
  subject: string;
}>;

export const agentActivityCategoryLabel = (category: AgentActivityCategory): string => {
  switch (category) {
    case "PREPARING_CONTEXT":
      return "Preparing context";
    case "READING":
      return "Reading";
    case "SEARCHING":
      return "Searching";
    case "EDITING":
      return "Preparing changes";
    case "RUNNING_CHECKS":
      return "Running checks";
    case "REVIEWING_RESULTS":
      return "Reviewing results";
    case "RETRYING":
      return "Retrying/recovering";
    case "WAITING_EXTERNAL":
      return "Waiting on external operation";
  }
  const exhaustive: never = category;
  return exhaustive;
};

const chronological = (subject: string, ...filters: ActivityViewFilter[]): RunEventDisposition => ({
  plane: "CHRONOLOGY",
  filters: ["ALL", ...filters],
  subject,
});
const conversation = (subject: string): RunEventDisposition => ({ plane: "CONVERSATION", filters: [], subject });
const technicalOnly = (subject: string): RunEventDisposition => ({ plane: "TECHNICAL", filters: [], subject });

export const runEventDisposition = (event: RunEvent, role: RunRole): RunEventDisposition => {
  const payload = event.event;
  switch (payload.tag) {
    case "AGENT_MESSAGE_FINAL":
      // STAGE final messages are the causal conversation. Execution-role final
      // messages are read-only summaries; REVIEWER output is inadmissible as
      // chat and remains technical inspection only.
      if (role === "STAGE") return conversation("Agent update");
      if (role === "BUILDER" || role === "REMEDIATOR") return chronological("Final summary", "AGENT");
      return technicalOnly("Incompatible execution message");
    case "HUMAN_INPUT_REQUESTED":
    case "HUMAN_INPUT_RECEIVED":
      return role === "STAGE"
        ? conversation(payload.tag === "HUMAN_INPUT_REQUESTED" ? "Question" : "Your response")
        : technicalOnly("Incompatible execution input");
    case "AGENT_ACTIVITY_RECORDED":
      return payload.category === "RETRYING"
        ? chronological(agentActivityCategoryLabel(payload.category), "AGENT", "ISSUES")
        : chronological(agentActivityCategoryLabel(payload.category), "AGENT");
    case "READINESS_FINDINGS_ACCEPTED":
      return chronological("Findings accepted", "WORKFLOW");
    case "HISTORICAL_EVIDENCE":
      return technicalOnly("Historical evidence");
    case "PROVIDER_DIAGNOSTICS_RECORDED":
      return technicalOnly("Provider diagnostics");
    case "STAGE_STARTED":
      return chronological("Workflow step started", "WORKFLOW");
    case "STAGE_ENTRY_RECORDED":
      return chronological("Workflow step entered", "WORKFLOW");
    case "STAGE_CONTINUATION_HELD":
      return chronological("Workflow continuation held", "WORKFLOW", "ISSUES");
    case "STAGE_CONTINUATION_RESUMED":
      return chronological("Workflow continuation resumed", "WORKFLOW");
    case "STAGE_SAVE_REQUESTED":
    case "STAGE_SAVE_ABORTED":
      return technicalOnly("Document Save custody");
    case "STAGE_SAVE_COMPLETED":
      return chronological("Document saved", "WORKFLOW");
    case "STAGE_OUTCOME_PROPOSED":
      // A nonterminal typed outcome awaiting the one human decision. It is
      // authority material, not a conversational substitute.
      return chronological("Outcome proposed for review", "WORKFLOW");
    case "STAGE_DECISION_RECORDED":
      return chronological("Stage decision recorded", "WORKFLOW");
    case "STAGE_COMPLETED":
      return chronological("Assistance assessment", "WORKFLOW");
    case "STAGE_BLOCKED":
      return chronological("Assistance finding", "WORKFLOW", "ISSUES");
    case "ARTIFACT_PROPOSAL_CREATED":
    case "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED":
    case "ARTIFACT_PROPOSAL_DISPOSITIONED":
      return chronological("Document change", "WORKFLOW");
    case "TASK_ALREADY_SATISFIED":
    case "CANDIDATE_STATE_RECORDED":
    case "CANDIDATE_RECORDED":
      return chronological("Execution outcome", "WORKFLOW");
    case "GATE_CHECKPOINT_REQUESTED":
      return chronological("Verification requested", "CHECKS");
    case "CONFORMANCE_PASSED":
    case "GATE_PASSED":
    case "REVIEW_PASSED":
    case "VALIDATION_PASSED":
      return chronological("Check passed", "CHECKS");
    case "CONFORMANCE_FAILED":
    case "GATE_FAILED":
    case "REVIEW_FAILED":
    case "VALIDATION_FAILED":
      return chronological("Check failed", "CHECKS", "ISSUES");
    case "AUTHORITY_CHANGED":
    case "REPOSITORY_DRIFTED":
    case "PRODUCTIVE_INVOCATION_FAILED":
    case "PROVIDER_FAILED":
    case "EXECUTION_CONTINUATION_FAILED":
      return chronological("Failure or reconciliation", "WORKFLOW", "ISSUES");
    case "OPERATION_REQUESTED":
      return chronological("Operation requested", "WORKFLOW");
    case "OPERATION_RESULT":
      return chronological("Operation result", "WORKFLOW");
    case "OBSERVATION_RECORDED":
      return chronological(payload.title, "WORKFLOW");
  }
  const exhaustive: never = payload;
  return exhaustive;
};

// Retained role-defaulting adapters. Callers with a selected Run must supply
// its canonical role; the default only serves inspection without a Run owner.
export type RunEventPlane = RunEventDisposition["plane"];

export const runEventPlane = (event: RunEvent, role: RunRole = "STAGE"): RunEventPlane =>
  runEventDisposition(event, role).plane;

export const conversationRunEvents = (events: readonly RunEvent[], role: RunRole = "STAGE"): readonly RunEvent[] =>
  events.filter((event) => runEventDisposition(event, role).plane === "CONVERSATION");

// The complete ordinary-row collection for the single selected-Run chronology.
// RunEventTimeline consumes this once; no feature keeps a second operational
// list beside it.
export const chronologyRunEvents = (events: readonly RunEvent[], role: RunRole = "STAGE"): readonly RunEvent[] =>
  events.filter((event) => runEventDisposition(event, role).plane === "CHRONOLOGY");

export const agentActivityRunEvents = (events: readonly RunEvent[], role: RunRole = "STAGE"): readonly RunEvent[] =>
  events.filter((event) => {
    const disposition = runEventDisposition(event, role);
    return disposition.plane === "CHRONOLOGY" && disposition.filters.includes("AGENT");
  });

// Name retained for the shared timeline adapter; it now returns every ordinary
// chronology row in canonical identity order, not a workflow-only subset.
export const workflowRunEvents = (events: readonly RunEvent[], role: RunRole = "STAGE"): readonly RunEvent[] =>
  chronologyRunEvents(events, role);

// Exact evidence identity: a reference collection is usable only when every
// member is canonical, unique by relative path and carries one unambiguous
// hash for that path. Ambiguous same-path identity is refused, not guessed.
export const uniqueAdmissibleEvidenceRefs = (refs: readonly EvidenceRef[]): readonly EvidenceRef[] | null =>
  canonicalEvidenceRefsAreRenderable(refs)
    ? [...new Map(refs.map((ref) => [ref.relativePath, ref] as const)).values()]
    : null;

export type RunEventPresentation = Readonly<{
  label: string;
  subject?: string;
  detail: string;
  tone: "neutral" | "success" | "warning" | "error";
}>;

const activityBasename = (path: string): string => path.split("/").at(-1) ?? path;
const activityClassification = (value: string): string => value.toLowerCase().replaceAll("_", " ");

// Bounded, read-only evidence identity for an operation result. Unique by path;
// never reads bytes or infers what the evidence proves.
const operationEvidenceDetail = (refs: readonly EvidenceRef[]): string => {
  const unique = uniqueAdmissibleEvidenceRefs(refs) ?? [];
  if (unique.length === 0) return "No renderable evidence";
  const shown = unique.slice(0, 3).map((ref) => activityBasename(ref.relativePath));
  const remainder = unique.length - shown.length;
  return `Evidence: ${shown.join(", ")}${remainder > 0 ? ` +${remainder} more` : ""}`;
};

export const runEventPresentation = (
  event: RunEvent,
  role: RunRole = "STAGE",
  events: readonly RunEvent[] = [],
  selectedRun?: Run,
): RunEventPresentation => {
  const payload = event.event;
  const selectedAttempt =
    selectedRun?.id === event.runId ? `${runRoleLabel(selectedRun.role)} · Attempt ${selectedRun.attempt}` : undefined;
  const proposalSubject = (id: RunEvent["id"]): string | undefined => {
    const original = events.find((candidate) => candidate.runId === event.runId && candidate.id === id);
    return original?.event.tag === "ARTIFACT_PROPOSAL_CREATED"
      ? `${lifecycleArtifactLabel(original.event.role)} · ${activityBasename(original.event.target.kind === "PROJECT" ? original.event.target.targetPath : original.event.target.candidateRevisionId)}`
      : undefined;
  };
  switch (payload.tag) {
    case "STAGE_ENTRY_RECORDED":
      return {
        label: "Workflow step entered",
        subject: workflowPresentation(payload.to).label,
        detail: payload.cause.tag,
        tone: "neutral",
      };
    case "STAGE_CONTINUATION_HELD":
      return { label: "Workflow continuation held", detail: payload.detail, tone: "warning" };
    case "STAGE_CONTINUATION_RESUMED":
      return { label: "Workflow continuation resumed", detail: "", tone: "neutral" };
    case "STAGE_SAVE_REQUESTED":
      return { label: "Document Save requested", detail: payload.target.tag, tone: "neutral" };
    case "STAGE_SAVE_ABORTED":
      return { label: "Document Save aborted", detail: "", tone: "warning" };
    case "STAGE_SAVE_COMPLETED": {
      const request = events.find(
        (candidate) => candidate.runId === event.runId && candidate.id === payload.requestEventId,
      );
      return {
        label: "Document saved",
        subject:
          request?.event.tag === "STAGE_SAVE_REQUESTED"
            ? request.event.target.tag === "SOURCE"
              ? "Work request"
              : "Lifecycle document"
            : undefined,
        detail: "Changes saved; selected phase preserved.",
        tone: "success",
      };
    }
    case "STAGE_STARTED":
      return {
        label: "Workflow step started",
        subject: workflowPresentation(payload.stage).label,
        detail: payload.continuedFromRunId === undefined ? "" : "Continued attempt",
        tone: "neutral",
      };
    case "AGENT_MESSAGE_FINAL":
      return {
        label: role === "STAGE" ? "Agent update" : "Final summary",
        detail: payload.text,
        tone: "neutral",
      };
    case "HUMAN_INPUT_REQUESTED":
      return { label: "Your input is needed", detail: payload.question, tone: "warning" };
    case "HUMAN_INPUT_RECEIVED":
      return { label: "Your response", detail: payload.text, tone: "neutral" };
    case "AGENT_ACTIVITY_RECORDED":
      return {
        label: agentActivityCategoryLabel(payload.category),
        subject: payload.resource === null ? undefined : activityBasename(payload.resource),
        detail:
          payload.resource === null
            ? payload.summary
            : payload.summary.replaceAll(payload.resource, activityBasename(payload.resource)),
        tone: payload.category === "RETRYING" ? "warning" : "neutral",
      };
    case "HISTORICAL_EVIDENCE":
      return { label: "Historical evidence", detail: "", tone: "neutral" };
    case "READINESS_FINDINGS_ACCEPTED":
      return { label: "Findings accepted", detail: "", tone: "neutral" };
    case "ARTIFACT_PROPOSAL_CREATED":
      if (payload.assessment) return { label: "Readiness assessment", detail: payload.rationale, tone: "neutral" };
      return {
        label: "Document change proposed",
        subject: `${lifecycleArtifactLabel(payload.role)} · ${activityBasename(payload.target.kind === "PROJECT" ? payload.target.targetPath : payload.target.candidateRevisionId)}`,
        detail: [
          payload.rationale.replaceAll(
            payload.target.kind === "PROJECT" ? payload.target.targetPath : payload.target.candidateRevisionId,
            activityBasename(
              payload.target.kind === "PROJECT" ? payload.target.targetPath : payload.target.candidateRevisionId,
            ),
          ),
          (() => {
            const disposition = proposalDispositionFor(
              events.filter((candidate) => candidate.runId === event.runId),
              event.id,
            );
            return disposition === "ADOPTED" ? "Adopted" : disposition === "REJECTED" ? "Rejected" : "Pending review";
          })(),
        ]
          .filter(Boolean)
          .join(" · "),
        tone: "neutral",
      };
    case "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED":
      return {
        label: "members" in payload ? "Applying findings" : "Document adoption requested",
        subject: proposalSubject(payload.proposalEventId),
        detail: "",
        tone: "neutral",
      };
    case "ARTIFACT_PROPOSAL_DISPOSITIONED":
      return {
        label: payload.disposition === "ADOPTED" ? "Document change adopted" : "Document change rejected",
        subject: proposalSubject(payload.proposalEventId),
        detail: "",
        tone: payload.disposition === "ADOPTED" ? "success" : "neutral",
      };
    case "STAGE_OUTCOME_PROPOSED":
      return {
        label: "Outcome proposed for your review",
        subject: workflowPresentation(payload.completion.stage).label,
        detail: stageCompletionProductLabel(payload.completion),
        tone: "neutral",
      };
    case "STAGE_DECISION_RECORDED":
      return {
        label: payload.decision.tag === "ACCEPT" ? "Stage accepted" : "Return recorded",
        subject: workflowPresentation(payload.owningStage).label,
        detail: payload.decision.tag === "RETURN" ? payload.decision.reason : "",
        tone: payload.decision.tag === "ACCEPT" ? "success" : "warning",
      };
    case "STAGE_COMPLETED":
      return {
        label: "Assistance assessment",
        subject: workflowPresentation(payload.completion.stage).label,
        detail: stageCompletionProductLabel(payload.completion),
        tone:
          payload.completion.stage === "R3" && payload.completion.outcome !== "READY_FOR_SIGNOFF"
            ? "warning"
            : payload.completion.stage === "R1" &&
                (payload.completion.outcome === "DISPROVEN" || payload.completion.outcome === "DUPLICATE")
              ? "neutral"
              : "success",
      };
    case "STAGE_BLOCKED":
      return {
        label: "Assistance finding",
        subject: workflowPresentation(payload.owningStage).label,
        detail: payload.reason,
        tone: "error",
      };
    case "TASK_ALREADY_SATISFIED":
      return { label: "No change required", subject: selectedAttempt, detail: payload.summary, tone: "success" };
    case "CONFORMANCE_PASSED":
      return {
        label: "Conformance passed",
        subject: workflowPresentation(payload.stage).label,
        detail: "",
        tone: "success",
      };
    case "CONFORMANCE_FAILED":
      return {
        label: "Conformance failed",
        subject: workflowPresentation(payload.stage).label,
        detail: payload.summary,
        tone: "error",
      };
    case "PROVIDER_DIAGNOSTICS_RECORDED":
      return {
        label: "Technical diagnostics available",
        detail: "Provider diagnostic evidence is available.",
        tone: "neutral",
      };
    case "PRODUCTIVE_INVOCATION_FAILED":
      return {
        label: "Agent setup blocked",
        subject: activityClassification(payload.classification),
        detail: payload.detail,
        tone: "error",
      };
    case "PROVIDER_FAILED":
      return { label: "Agent execution failed", detail: payload.detail, tone: "error" };
    case "GATE_CHECKPOINT_REQUESTED":
      return {
        label: "Verification requested",
        subject: payload.gateId,
        detail: "",
        tone: "neutral",
      };
    case "GATE_PASSED":
      return { label: "Verification passed", subject: payload.gateId, detail: "", tone: "success" };
    case "GATE_FAILED":
      return {
        label: "Verification failed",
        subject: payload.gateId,
        detail: activityClassification(payload.classification),
        tone: "error",
      };
    case "REVIEW_PASSED": {
      const adverse = (payload.qaAssessments ?? []).filter(
        (item) => item.verdict === "FAIL_REPAIRABLE" || item.verdict === "UPSTREAM",
      );
      return {
        label:
          payload.minimumChange === "CHANGE_BLOAT"
            ? "Review requires change reduction"
            : adverse.length > 0
              ? "Review recorded adverse findings"
              : "Independent review passed",
        subject: selectedAttempt,
        detail: [payload.minimumChangeSummary, ...adverse.map((item) => item.rationale)].filter(Boolean).join(" · "),
        tone: payload.minimumChange === "CHANGE_BLOAT" || adverse.length > 0 ? "warning" : "success",
      };
    }
    case "REVIEW_FAILED":
      return {
        label:
          payload.classification === "BLOCKED_FOR_REANALYSIS" ? "Reanalysis required" : "Independent review failed",
        subject:
          payload.classification === "BLOCKED_FOR_REANALYSIS"
            ? workflowPresentation(payload.returnTo).label
            : selectedAttempt,
        detail: payload.summary,
        tone: "error",
      };
    case "VALIDATION_PASSED":
      return {
        label: "Validation passed",
        subject: activityClassification(payload.stage),
        detail: "",
        tone: "success",
      };
    case "VALIDATION_FAILED":
      return {
        label: "Validation failed",
        subject: activityClassification(payload.stage),
        detail: [activityClassification(payload.classification), payload.summary].filter(Boolean).join(" · "),
        tone: "error",
      };
    case "CANDIDATE_STATE_RECORDED":
      return {
        label: "Candidate state recorded",
        subject: selectedAttempt,
        detail: `${payload.changedPaths.length} changed ${payload.changedPaths.length === 1 ? "path" : "paths"}`,
        tone: "neutral",
      };
    case "CANDIDATE_RECORDED":
      return {
        label: "Verified candidate recorded",
        subject: selectedAttempt,
        detail: "Exact validation chain recorded",
        tone: "success",
      };
    case "AUTHORITY_CHANGED":
      return {
        label: "Approved authority changed",
        detail: "The approved authority changed and the current execution must be reconciled.",
        tone: "warning",
      };
    case "REPOSITORY_DRIFTED":
      return {
        label: "Repository changed",
        detail: "The repository baseline changed during execution.",
        tone: "warning",
      };
    case "EXECUTION_CONTINUATION_FAILED":
      return {
        label: "Continuation failed",
        subject: runRoleLabel(payload.nextRole),
        detail: [
          activityClassification(payload.classification),
          payload.returnTo === null ? null : `Return to ${workflowPresentation(payload.returnTo).label}`,
          payload.summary,
        ]
          .filter(Boolean)
          .join(" · "),
        tone: "error",
      };
    case "OPERATION_REQUESTED":
      return {
        label: "Operation requested",
        subject: `${runRoleLabel(role)} · ${payload.operationId}`,
        detail: `Class ${activityClassification(payload.operationClass)}`,
        tone: "neutral",
      };
    case "OPERATION_RESULT": {
      const request = events.find(
        (candidate) => candidate.runId === event.runId && candidate.id === payload.requestEventId,
      );
      const requestClass =
        request?.event.tag === "OPERATION_REQUESTED" ? activityClassification(request.event.operationClass) : undefined;
      const outcome =
        payload.result === "EXECUTED"
          ? `Exit code ${payload.exitCode}`
          : payload.result === "INTERRUPTED"
            ? "Interrupted"
            : payload.reason === "CONFLICT"
              ? `Not executed: conflict with ${payload.competingRequestEventId}`
              : `Not executed: ${activityClassification(payload.reason)}`;
      return {
        label: "Operation result",
        subject: `${runRoleLabel(role)} · ${payload.operationId}`,
        detail: [
          requestClass === undefined ? null : `Class ${requestClass}`,
          outcome,
          operationEvidenceDetail(payload.evidence),
        ]
          .filter(Boolean)
          .join(" · "),
        tone: "neutral",
      };
    }
    case "OBSERVATION_RECORDED":
      return { label: payload.title, detail: payload.detail, tone: "neutral" };
  }
  const exhaustive: never = payload;
  return exhaustive;
};

export const eventEvidence = (event: RunEvent): readonly import("../../src/core/contracts.ts").EvidenceRef[] => {
  return evidenceRefsInPayload(event.event);
};
