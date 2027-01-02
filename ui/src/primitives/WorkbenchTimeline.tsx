import { List, ListItem } from "@astryxdesign/core/List";
import { Selector } from "@astryxdesign/core/Selector";
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { WorkbenchAction } from "./WorkbenchAction.tsx";
import { type WorkbenchCommand, WorkbenchCommandAction, type WorkbenchControlledChoice } from "./WorkbenchForm.tsx";
import { WorkbenchIcon, type WorkbenchIconName } from "./WorkbenchIcon.tsx";
import type { WorkbenchStatusTone } from "./WorkbenchStatus.tsx";

export type WorkbenchTimelineIdentity = Readonly<{ id: string; title: string; detail?: string }>;
export type WorkbenchTimelineItem = Readonly<{
  id: string;
  group?: string;
  heading: string;
  icon?: WorkbenchIconName;
  tone?: WorkbenchStatusTone;
  timestamp: Readonly<{ iso: string; label: string; detail: string }>;
  subject?: string;
  summary?: string;
  actions?: readonly WorkbenchCommand[];
}>;

/** Chronology edge that new rows enter. The primitive owns the scroll grammar. */
export type WorkbenchTimelineLiveEdge = "start" | "end";

/** Pinned compact width for the inline view/order selectors in the header row. */
const HEADER_SELECTOR_WIDTH = 148;

type ScrollAnchor = Readonly<{ id: string; offset: number }>;

export const WorkbenchTimeline = ({
  label,
  identity,
  selectionControls,
  empty,
  items,
  liveEdge,
}: Readonly<{
  label: string;
  identity?: WorkbenchTimelineIdentity;
  selectionControls?: readonly WorkbenchControlledChoice[];
  empty?: Readonly<{ label: string; action?: WorkbenchCommand }>;
  items: readonly WorkbenchTimelineItem[];
  liveEdge?: WorkbenchTimelineLiveEdge;
}>) => {
  const scrollport = useRef<HTMLElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const visibleTop = (node: HTMLElement): number => {
    const top = node.getBoundingClientRect().top;
    const header = headerRef.current;
    return header !== null && getComputedStyle(header).position === "sticky"
      ? Math.max(top, header.getBoundingClientRect().bottom)
      : top;
  };
  const scrollTop = useRef(0);
  const anchor = useRef<ScrollAnchor | null>(null);
  const atLiveEdge = useRef(true);
  const previousIds = useRef<string | null>(null);
  const previousSelection = useRef<string | null>(null);
  const previousIdentity = useRef<string | undefined>(identity?.id);
  const previousEdge = useRef(liveEdge);
  const [rowsChangedAwayFromEdge, setRowsChangedAwayFromEdge] = useState(false);

  // Remember the first visible event and its offset, so an insertion above the
  // reading position cannot shift what the operator is reading.
  const captureScroll = (node: HTMLElement): void => {
    scrollTop.current = node.scrollTop;
    const portTop = visibleTop(node);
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
    const selection = JSON.stringify(selectionControls?.map((control) => control.value) ?? []);
    if (
      previousIdentity.current !== identity?.id ||
      previousEdge.current !== liveEdge ||
      previousSelection.current !== selection
    ) {
      previousSelection.current = selection;
      previousIdentity.current = identity?.id;
      previousEdge.current = liveEdge;
      previousIds.current = null;
    }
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
        const delta = row.getBoundingClientRect().top - visibleTop(node) - saved.offset;
        node.scrollTop += delta;
        restored = true;
        break;
      }
    }
    if (!restored) node.scrollTop = scrollTop.current;
    scrollTop.current = node.scrollTop;
    setRowsChangedAwayFromEdge(true);
  }, [items, liveEdge, identity?.id, selectionControls]);

  const handleScroll = (): void => {
    const node = scrollport.current;
    if (node === null) return;
    captureScroll(node);
    const atEdge =
      liveEdge === "end" ? node.scrollHeight - node.scrollTop - node.clientHeight <= 8 : node.scrollTop <= 8;
    atLiveEdge.current = atEdge;
    if (atEdge && rowsChangedAwayFromEdge) setRowsChangedAwayFromEdge(false);
  };

  return (
    <section className="order-workbench-timeline" aria-label={label} ref={scrollport} onScroll={handleScroll}>
      <header className="order-workbench-timeline-header" ref={headerRef}>
        <div
          className="order-workbench-timeline-header-row"
          style={{
            display: "flex",
            alignItems: "center",
            flexWrap: "nowrap",
            gap: "var(--spacing-2)",
            minWidth: 0,
            overflowX: "auto",
            scrollbarWidth: "none",
          }}
        >
          <h2 style={{ flexShrink: 0, whiteSpace: "nowrap" }}>{label}</h2>
          {identity === undefined ? null : (
            <div
              className="order-workbench-timeline-attempt"
              style={{ flexShrink: 0, flexWrap: "nowrap", whiteSpace: "nowrap" }}
            >
              <strong>{identity.title}</strong>
              {identity.detail === undefined ? null : <span>{identity.detail}</span>}
            </div>
          )}
          {selectionControls === undefined ? null : (
            <div
              className="order-workbench-timeline-selectors"
              style={{
                display: "flex",
                alignItems: "center",
                flexWrap: "nowrap",
                gap: "var(--spacing-2)",
                minWidth: 0,
                flexShrink: 0,
              }}
            >
              {selectionControls.map((control) => (
                <Selector
                  key={control.label}
                  label={control.label}
                  isLabelHidden
                  value={control.value ?? ""}
                  size="sm"
                  variant="secondary"
                  width={HEADER_SELECTOR_WIDTH}
                  presentation="adaptive"
                  isDisabled={control.disabled}
                  options={control.items.map((item) => ({
                    value: item.id,
                    label: item.label,
                    description: item.detail,
                    disabled: item.disabled,
                  }))}
                  onChange={(id) => {
                    if (!control.disabled && control.items.some((item) => item.id === id && !item.disabled))
                      control.onChange(id);
                  }}
                />
              ))}
            </div>
          )}
          {rowsChangedAwayFromEdge ? (
            <WorkbenchAction
              label="Return to latest activity"
              tone="ghost"
              testId="timeline-return-live-edge"
              onClick={moveToLiveEdge}
            />
          ) : null}
        </div>
      </header>
      <List density="compact" hasDividers edge="flush" className="order-workbench-timeline-list">
        {items.length === 0 && empty !== undefined ? (
          <li className="order-workbench-timeline-empty">
            {empty.label}
            {empty.action === undefined ? null : <WorkbenchCommandAction command={empty.action} />}
          </li>
        ) : (
          items.map((item, index) => (
            <Fragment key={item.id}>
              {item.group !== undefined && items[index - 1]?.group !== item.group ? (
                <li className="order-workbench-timeline-group" role="presentation">
                  {item.group}
                </li>
              ) : null}
              <ListItem
                itemKey={item.id}
                data-timeline-item-id={item.id}
                align="first-line"
                startContent={
                  item.icon === undefined ? undefined : (
                    <span className="order-workbench-timeline-icon" data-tone={item.tone ?? "neutral"}>
                      <WorkbenchIcon name={item.icon} />
                    </span>
                  )
                }
                label={
                  <span className="order-workbench-timeline-label">
                    <span className="order-workbench-timeline-heading" data-tone={item.tone ?? "neutral"}>
                      {item.heading}
                    </span>
                    <time
                      className="order-workbench-timeline-meta"
                      dateTime={item.timestamp.iso}
                      title={item.timestamp.detail}
                    >
                      {item.timestamp.label}
                    </time>
                  </span>
                }
                description={
                  item.subject === undefined && item.summary === undefined && !item.actions?.length ? undefined : (
                    <span className="order-workbench-timeline-description">
                      {item.subject === undefined ? null : (
                        <span className="order-workbench-timeline-subject">{item.subject}</span>
                      )}
                      {item.summary === undefined ? null : (
                        <span className="order-workbench-timeline-body">{item.summary}</span>
                      )}
                      {!item.actions?.length ? null : (
                        <span className="order-workbench-timeline-actions">
                          {item.actions.map((command) => (
                            <WorkbenchCommandAction key={command.id} command={command} />
                          ))}
                        </span>
                      )}
                    </span>
                  )
                }
              />
            </Fragment>
          ))
        )}
      </List>
    </section>
  );
};
