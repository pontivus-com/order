import { List, ListItem } from "@astryxdesign/core/List";
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { WorkbenchAction } from "./WorkbenchAction.tsx";

export type WorkbenchTimelineItem = Readonly<{
  id: string;
  heading: ReactNode;
  meta?: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
  evidence?: ReactNode;
  /** In-flow group label (for example a local date); rows keep supplied order. */
  group?: string;
}>;

/** Chronology edge that new rows enter. The primitive owns the scroll grammar. */
export type WorkbenchTimelineLiveEdge = "start" | "end";

type ScrollAnchor = Readonly<{ id: string; offset: number }>;

export const WorkbenchTimeline = ({
  label, header, empty, items, liveEdge,
}: Readonly<{
  label: string;
  header?: ReactNode;
  empty?: ReactNode;
  items: readonly WorkbenchTimelineItem[];
  liveEdge?: WorkbenchTimelineLiveEdge;
}>) => {
  const scrollport = useRef<HTMLElement | null>(null);
  const scrollTop = useRef(0);
  const anchor = useRef<ScrollAnchor | null>(null);
  const atLiveEdge = useRef(true);
  const previousIds = useRef<string | null>(null);
  const [rowsChangedAwayFromEdge, setRowsChangedAwayFromEdge] = useState(false);

  // Remember the first visible event and its offset, so an insertion above the
  // reading position cannot shift what the operator is reading.
  const captureScroll = (node: HTMLElement): void => {
    scrollTop.current = node.scrollTop;
    const portTop = node.getBoundingClientRect().top;
    for (const row of node.querySelectorAll<HTMLElement>("[data-timeline-item-id]")) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom <= portTop + 1) continue;
      anchor.current = { id: row.dataset.timelineItemId ?? "", offset: rect.top - portTop };
      return;
    }
    anchor.current = null;
  };

  const moveToLiveEdge = (): void => {
    const node = scrollport.current;
    if (node === null) return;
    node.scrollTo({ top: liveEdge === "end" ? node.scrollHeight : 0 });
    scrollTop.current = node.scrollTop;
    anchor.current = null;
    atLiveEdge.current = true;
    setRowsChangedAwayFromEdge(false);
  };

  useLayoutEffect(() => {
    const node = scrollport.current;
    if (node === null) return;
    const ids = items.map((item) => item.id).join("\u0000");
    const initialized = previousIds.current !== null;
    const changed = !initialized || previousIds.current !== ids;
    previousIds.current = ids;
    if (!changed) return; // an unchanged retrieval changes no row or attention
    if (!initialized || atLiveEdge.current) {
      moveToLiveEdge();
      return;
    }
    const saved = anchor.current;
    let restored = false;
    if (saved !== null) {
      for (const row of node.querySelectorAll<HTMLElement>("[data-timeline-item-id]")) {
        if (row.dataset.timelineItemId !== saved.id) continue;
        const delta = row.getBoundingClientRect().top
          - node.getBoundingClientRect().top - saved.offset;
        node.scrollTop += delta;
        restored = true;
        break;
      }
    }
    if (!restored) node.scrollTop = scrollTop.current;
    scrollTop.current = node.scrollTop;
    setRowsChangedAwayFromEdge(true);
  }, [items, liveEdge]);

  const handleScroll = (): void => {
    const node = scrollport.current;
    if (node === null) return;
    captureScroll(node);
    const atEdge = liveEdge === "end"
      ? node.scrollHeight - node.scrollTop - node.clientHeight <= 8
      : node.scrollTop <= 8;
    atLiveEdge.current = atEdge;
    if (atEdge && rowsChangedAwayFromEdge) setRowsChangedAwayFromEdge(false);
  };

  return (
    <section
      className="order-workbench-timeline"
      aria-label={label}
      ref={scrollport}
      onScroll={handleScroll}
    >
      {header === undefined && !rowsChangedAwayFromEdge ? null : (
        <div className="order-workbench-timeline-header">
          {header}
          {rowsChangedAwayFromEdge ? (
            <WorkbenchAction
              label="Return to latest activity"
              tone="ghost"
              testId="timeline-return-live-edge"
              onClick={moveToLiveEdge}
            />
          ) : null}
        </div>
      )}
      <List density="compact" hasDividers edge="padded" className="order-workbench-timeline-list">
        {items.length === 0 && empty !== undefined ? (
          <li className="order-workbench-timeline-empty">{empty}</li>
        ) : items.map((item, index) => (
          <Fragment key={item.id}>
            {item.group !== undefined && items[index - 1]?.group !== item.group ? (
              <li className="order-workbench-timeline-group" role="presentation">{item.group}</li>
            ) : null}
            <ListItem
              itemKey={item.id}
              data-timeline-item-id={item.id}
              label={item.heading}
              description={
                <span className="order-workbench-timeline-description">
                  {item.meta === undefined ? null : (
                    <span className="order-workbench-timeline-meta">{item.meta}</span>
                  )}
                  {item.body === undefined ? null : (
                    <span className="order-workbench-timeline-body">{item.body}</span>
                  )}
                  {item.evidence}
                  {item.action === undefined ? null : (
                    <span className="order-workbench-timeline-actions">{item.action}</span>
                  )}
                </span>
              }
            />
          </Fragment>
        ))}
      </List>
    </section>
  );
};
