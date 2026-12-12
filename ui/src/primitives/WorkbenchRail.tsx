import type { WorkbenchStatusTone } from "./WorkbenchStatus.tsx";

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
  markerSymbol?: string;
  onInspect: () => void;
  command?: WorkbenchRailCommand;
}>;

export const WorkbenchRail = ({ items }: Readonly<{ items: readonly WorkbenchRailItem[] }>) => (
  <nav className="order-workbench-rail" aria-label="Workflow" data-testid="workflow-rail">
    <ol>
      {items.map((item, index) => {
        const descriptionId = `workflow-rail-status-${item.id}`;
        const reached = item.state === "reached";
        const description =
          item.statusLabel ?? (reached ? "Previously reached (not a validation verdict)" : "Not yet reached");
        return (
          <li
            key={item.id}
            data-state={item.state}
            data-tone={reached ? "success" : (item.statusTone ?? "neutral")}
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
              <span className="order-workbench-process-marker" aria-hidden="true" title={description}>
                {reached ? "✓" : (item.markerSymbol ?? index + 1)}
              </span>
              <span className="order-workbench-rail-label">{item.label}</span>
              <span id={descriptionId} className="order-workbench-rail-status" hidden={item.state !== "current"}>
                {description}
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
