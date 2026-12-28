import type { WorkbenchStatusTone } from "./WorkbenchStatus.tsx";

// Reveal a newly current stage without moving focus or resetting manual scrolling on polling.
const revealCurrentStage = (cell: HTMLLIElement | null) => {
  cell?.scrollIntoView({ block: "nearest", inline: "center" });
};

export type WorkbenchRailCommand = Readonly<{
  label: string;
  onInvoke: () => void;
  disabled?: boolean;
  pending?: boolean;
}>;

export type WorkbenchRailItem = Readonly<{
  id: string;
  label: string;
  state: "unreached" | "reached" | "current";
  selected: boolean;
  statusLabel?: string;
  statusTone?: WorkbenchStatusTone;
  onInspect: () => void;
  command?: WorkbenchRailCommand;
}>;

export const WorkbenchRail = ({ items }: Readonly<{ items: readonly WorkbenchRailItem[] }>) => (
  <nav className="order-workbench-rail" aria-label="Workflow" data-testid="workflow-rail">
    <ol>
      {items.map((item) => {
        const descriptionId = `workflow-rail-status-${item.id}`;
        const reached = item.state === "reached";
        const description =
          item.statusLabel ?? (reached ? "Previously reached (not a validation verdict)" : "Not yet reached");
        return (
          <li
            key={item.id}
            ref={item.state === "current" ? revealCurrentStage : undefined}
            data-state={item.state}
            data-tone={item.statusTone ?? "neutral"}
            data-selected={item.selected ? "true" : "false"}
          >
            <button
              type="button"
              className="order-workbench-rail-inspect"
              aria-label={`Inspect ${item.label}`}
              aria-describedby={descriptionId}
              aria-current={item.state === "current" ? "step" : undefined}
              aria-pressed={item.selected}
              onClick={item.onInspect}
            >
              <span className="order-workbench-rail-axis" aria-hidden="true">
                <span className="order-workbench-process-marker" title={description} />
              </span>
              <span className="order-workbench-rail-caption">
                <span className="order-workbench-rail-label">{item.label}</span>
                <span id={descriptionId} className="order-workbench-rail-status" hidden={item.state !== "current"}>
                  {description}
                </span>
              </span>
            </button>
            {item.command === undefined ? null : (
              <button
                type="button"
                className="order-workbench-rail-command"
                aria-label={item.command.label}
                aria-busy={item.command.pending === true}
                disabled={item.command.disabled === true || item.command.pending === true}
                onClick={item.command.onInvoke}
              >
                <span className="order-workbench-rail-command-label">{item.command.label}</span>
              </button>
            )}
          </li>
        );
      })}
    </ol>
  </nav>
);
