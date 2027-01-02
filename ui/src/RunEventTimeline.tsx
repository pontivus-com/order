import { useLayoutEffect } from "react";
import type { Run, RunEvent } from "../../src/core/contracts.ts";
import type { WorkbenchCommand, WorkbenchControlledChoice } from "./primitives/WorkbenchForm.tsx";
import { WorkbenchTimeline, type WorkbenchTimelineItem } from "./primitives/WorkbenchTimeline.tsx";
import {
  type ActivityTimelineViewState,
  type ActivityViewFilter,
  chronologyRunEvents,
  eventEvidence,
  runEventDisposition,
  runEventPresentation,
} from "./run-event-presentation.ts";
import {
  type EvidenceSelection,
  type ProposalSelection,
  type RunEventDetailSelection,
  runRoleLabel,
} from "./workbench-presentation.ts";

/** Local view state only: never persisted workflow state or RunEvent meaning. */
export type RunEventTimelineView = ActivityViewFilter;
export type RunEventTimelineOrder = "newest" | "oldest";

const VIEWS: readonly (readonly [RunEventTimelineView, string])[] = [
  ["ALL", "All"],
  ["WORKFLOW", "Workflow"],
  ["AGENT", "Agent"],
  ["CHECKS", "Checks"],
  ["ISSUES", "Issues"],
];

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});
const day = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

export const RunEventTimeline = ({
  run,
  events,
  onOpenEvidence,
  onOpenProposalReview,
  onOpenEventDetail,
  timelineView,
  onTimelineViewChange,
}: Readonly<{
  run: Run;
  /** The complete exact selected-Run event collection, in canonical order. */
  events: readonly RunEvent[];
  onOpenEvidence: (selection: EvidenceSelection) => void;
  onOpenProposalReview?: (selection: ProposalSelection) => void;
  /** Existing Context/Evidence inspection of exact event text and evidence. */
  onOpenEventDetail?: (selection: RunEventDetailSelection) => void;
  timelineView: ActivityTimelineViewState | null;
  onTimelineViewChange: (next: ActivityTimelineViewState) => void;
}>) => {
  // Keep only the selected Run's local view at the existing workspace
  // selection owner, which survives transient proposal/evidence inspection.
  const current: ActivityTimelineViewState =
    timelineView?.runId === run.id ? timelineView : { runId: run.id, view: "ALL", order: "newest" };
  const { view, order } = current;
  useLayoutEffect(() => {
    if (timelineView?.runId !== run.id) onTimelineViewChange({ runId: run.id, view: "ALL", order: "newest" });
  }, [timelineView?.runId, run.id, onTimelineViewChange]);
  const setView = (next: RunEventTimelineView): void => onTimelineViewChange({ ...current, view: next });
  const setOrder = (next: RunEventTimelineOrder): void => onTimelineViewChange({ ...current, order: next });

  const setViewFromControl = (value: string): void => {
    if (value === "ALL" || value === "WORKFLOW" || value === "AGENT" || value === "CHECKS" || value === "ISSUES")
      setView(value);
  };
  const setOrderFromControl = (value: string): void => {
    if (value === "newest" || value === "oldest") setOrder(value);
  };

  const selectedEvents = events.filter((event) => event.runId === run.id);
  const byId = new Map<string, RunEvent>();
  // One role-aware CHRONOLOGY producer; no second operational list or plane.
  for (const event of chronologyRunEvents(selectedEvents, run.role)) byId.set(event.id, event);
  const visibleEvents = [...byId.values()]
    .filter((event) => runEventDisposition(event, run.role).filters.includes(view))
    .sort((left, right) =>
      order === "newest"
        ? right.sequence - left.sequence || right.id.localeCompare(left.id)
        : left.sequence - right.sequence || left.id.localeCompare(right.id),
    );

  const selectionControls: readonly WorkbenchControlledChoice[] = [
    {
      label: "Activity view",
      value: view,
      items: VIEWS.map(([id, label]) => ({ id, label })),
      onChange: setViewFromControl,
    },
    {
      label: "Sequence order",
      value: order,
      items: [
        { id: "newest", label: "Newest first" },
        { id: "oldest", label: "Oldest first" },
      ],
      onChange: setOrderFromControl,
    },
  ];

  const items: readonly WorkbenchTimelineItem[] = visibleEvents.map((event): WorkbenchTimelineItem => {
    const presentation = runEventPresentation(event, run.role, selectedEvents, run);
    const occurred = new Date(event.occurredAt);
    const proposalId =
      event.event.tag === "ARTIFACT_PROPOSAL_CREATED"
        ? event.id
        : event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" ||
            event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
          ? event.event.proposalEventId
          : null;
    const evidence = eventEvidence(event);
    const actions: WorkbenchCommand[] = [];
    if (
      proposalId !== null &&
      onOpenProposalReview !== undefined &&
      selectedEvents.some(
        (candidate) => candidate.id === proposalId && candidate.event.tag === "ARTIFACT_PROPOSAL_CREATED",
      )
    ) {
      actions.push({
        id: "proposal",
        label: "Inspect proposed document change",
        icon: "document",
        iconOnly: true,
        testId: "inspect-proposed-document-change",
        onInvoke: () => onOpenProposalReview({ runId: run.id, eventId: proposalId }),
      });
    }
    if (onOpenEventDetail !== undefined) {
      actions.push({
        id: "detail",
        label: "Inspect event detail",
        icon: "context",
        iconOnly: true,
        testId: "inspect-run-event-detail",
        onInvoke: () => onOpenEventDetail({ runId: run.id, eventId: event.id }),
      });
    }
    evidence.forEach((reference, index) => {
      actions.push({
        id: `evidence:${index}`,
        icon: "evidence",
        iconOnly: true,
        label: `Open evidence ${index + 1} of ${evidence.length}`,
        testId: "open-run-event-evidence",
        onInvoke: () => onOpenEvidence({ kind: "EVIDENCE", runId: run.id, relativePath: reference.relativePath }),
      });
    });
    const tone = presentation.tone === "error" ? "danger" : presentation.tone;
    return {
      id: event.id,
      group: day.format(occurred),
      heading: presentation.label,
      tone,
      icon:
        tone === "danger"
          ? "failure"
          : tone === "warning"
            ? "warning"
            : tone === "success"
              ? "success"
              : proposalId !== null
                ? "document"
                : event.event.tag === "STAGE_STARTED"
                  ? "dialogue"
                  : undefined,
      timestamp: { iso: event.occurredAt, label: clock.format(occurred), detail: occurred.toLocaleString() },
      subject: presentation.subject,
      summary: presentation.detail || undefined,
      actions,
    };
  });

  return (
    <section className="order-workflow-event-history" data-testid="run-event-timeline">
      <WorkbenchTimeline
        label="Activity"
        identity={{ id: run.id, title: `Attempt ${run.attempt}`, detail: runRoleLabel(run.role) }}
        selectionControls={selectionControls}
        items={items}
        empty={{
          label: "No events in this view.",
          action: { id: "all", label: "Show all activity", onInvoke: () => setView("ALL") },
        }}
        liveEdge={order === "newest" ? "start" : "end"}
      />
    </section>
  );
};
