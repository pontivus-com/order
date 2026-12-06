import type { Run, RunEvent } from "../../src/core/contracts.ts";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { useEffect, useState, type ReactNode } from "react";
import {
  chronologyRunEvents, eventEvidence, proposalDispositionFor, runEventDisposition,
  runEventPresentation, runRoleLabel,
  type ActivityViewFilter, type EvidenceSelection, type ProposalSelection,
  type RunEventDetailSelection,
} from "./workbench-presentation.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchIcon } from "./primitives/WorkbenchIcon.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import {
  WorkbenchTimeline, type WorkbenchTimelineItem,
} from "./primitives/WorkbenchTimeline.tsx";

/** Local view state only: never persisted workflow state or RunEvent meaning. */
export type RunEventTimelineView = ActivityViewFilter;
export type RunEventTimelineOrder = "newest" | "oldest";

const VIEWS: readonly (readonly [RunEventTimelineView, string])[] = [
  ["ALL", "All"], ["WORKFLOW", "Workflow"], ["AGENT", "Agent"],
  ["CHECKS", "Checks"], ["ISSUES", "Issues"],
];

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
});
const day = new Intl.DateTimeFormat(undefined, {
  year: "numeric", month: "short", day: "numeric",
});

export const RunEventTimeline = ({
  run, events, onOpenEvidence, onOpenProposalReview, onOpenEventDetail,
}: Readonly<{
  run: Run;
  /** The complete exact selected-Run event collection, in canonical order. */
  events: readonly RunEvent[];
  onOpenEvidence: (selection: EvidenceSelection) => void;
  onOpenProposalReview?: (selection: ProposalSelection) => void;
  /** Existing Context/Evidence inspection of exact event text and evidence. */
  onOpenEventDetail?: (selection: RunEventDetailSelection) => void;
}>) => {
  const [view, setView] = useState<RunEventTimelineView>("ALL");
  const [order, setOrder] = useState<RunEventTimelineOrder>("newest");

  // Filter and sort are local view state for the selected attempt only.
  useEffect(() => {
    setView("ALL");
    setOrder("newest");
  }, [run.id]);

  const setViewFromControl = (value: string): void => {
    if (value === "ALL" || value === "WORKFLOW" || value === "AGENT" ||
        value === "CHECKS" || value === "ISSUES") setView(value);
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
    .sort((left, right) => (order === "newest"
      ? right.sequence - left.sequence || right.id.localeCompare(left.id)
      : left.sequence - right.sequence || left.id.localeCompare(right.id)));

  const header = <>
    <div className="order-workbench-timeline-attempt">
      <strong>Attempt {run.attempt}</strong>
      <span>{runRoleLabel(run.role)}</span>
    </div>
    <div className="order-workbench-timeline-controls">
      <SegmentedControl
        label="Activity view" value={view} onChange={setViewFromControl}
        size="sm"
      >
        {VIEWS.map(([value, label]) => (
          <SegmentedControlItem key={value} value={value} label={label} />
        ))}
      </SegmentedControl>
      <SegmentedControl
        label="Sequence order" value={order} onChange={setOrderFromControl}
        size="sm"
      >
        <SegmentedControlItem value="newest" label="Newest first" />
        <SegmentedControlItem value="oldest" label="Oldest first" />
      </SegmentedControl>
    </div>
  </>;

  const items: readonly WorkbenchTimelineItem[] = visibleEvents.map((event): WorkbenchTimelineItem => {
    const disposition = runEventDisposition(event, run.role);
    const presentation = runEventPresentation(event, run.role);
    const occurred = new Date(event.occurredAt);
    const proposalState = event.event.tag === "ARTIFACT_PROPOSAL_CREATED"
      ? proposalDispositionFor(selectedEvents, event.id) : null;
    const evidence = eventEvidence(event);
    const actions: ReactNode[] = [];
    if (event.event.tag === "ARTIFACT_PROPOSAL_CREATED" && onOpenProposalReview !== undefined) {
      actions.push(<WorkbenchAction
        key="proposal" label="Inspect proposed document change" tone="ghost"
        testId="inspect-proposed-document-change"
        onClick={() => onOpenProposalReview({ runId: run.id, eventId: event.id })}
      />);
    }
    if (onOpenEventDetail !== undefined) {
      actions.push(<WorkbenchAction
        key="detail" label="Inspect event detail" tone="ghost"
        testId="inspect-run-event-detail"
        onClick={() => onOpenEventDetail({ runId: run.id, eventId: event.id })}
      />);
    }
    evidence.forEach((reference, index) => {
      actions.push(<WorkbenchAction
        key={`evidence:${index}`} tone="ghost" iconOnly
        icon={<WorkbenchIcon name="evidence" />}
        label={`Open evidence ${index + 1} of ${evidence.length}`}
        testId="open-run-event-evidence"
        onClick={() => onOpenEvidence({
          kind: "EVIDENCE", runId: run.id, relativePath: reference.relativePath,
        })}
      />);
    });
    return {
      id: event.id,
      group: day.format(occurred),
      heading: <WorkbenchStatus
        tone={presentation.tone === "error" ? "danger" : presentation.tone}
        label={presentation.label}
      />,
      meta: <time dateTime={event.occurredAt} title={occurred.toLocaleString()}>
        {clock.format(occurred)}
      </time>,
      body: <>
        <span className="order-workbench-timeline-subject">{disposition.subject}</span>
        <span data-event-id={event.id} data-event-tag={event.event.tag}>
          {presentation.detail}
        </span>
        {proposalState === null
          ? event.event.tag === "ARTIFACT_PROPOSAL_CREATED"
            ? <span className="order-workbench-timeline-state"> · Pending review</span>
            : null
          : <span className="order-workbench-timeline-state"> · {proposalState}</span>}
      </>,
      action: actions.length === 0 ? undefined : <>{actions}</>,
    };
  });

  return (
    <section className="order-workflow-event-history" data-testid="run-event-timeline">
      <WorkbenchTimeline
        label="Workflow activity"
        header={header}
        items={items}
        empty={<>
          No events in this view.
          <WorkbenchAction label="Show all activity" tone="ghost" onClick={() => setView("ALL")} />
        </>}
        liveEdge={order === "newest" ? "start" : "end"}
      />
    </section>
  );
};
