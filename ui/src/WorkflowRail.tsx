import type { WorkStage } from "../../src/core/contracts.ts";
import type { WorkflowRailItem } from "../../src/core/workflow-observation";
import { type WorkbenchRailItem as RailPresentationItem, WorkbenchRail } from "./primitives/WorkbenchRail.tsx";
import { workflowPresentation } from "./workbench-presentation.ts";

// Translate the canonical marker without deriving workflow or command policy.
const markerPresentation = (
  marker: WorkflowRailItem["marker"],
): Pick<RailPresentationItem, "statusLabel" | "statusTone" | "markerSymbol"> => {
  switch (marker) {
    case null:
      return {};
    case "READY":
      return { statusLabel: "Ready", statusTone: "neutral" };
    case "PROCESSING":
      return { statusLabel: "Processing", statusTone: "info", markerSymbol: "…" };
    case "ACTION_REQUIRED":
      return { statusLabel: "Action required", statusTone: "warning", markerSymbol: "!" };
    case "BLOCKED":
      return { statusLabel: "Blocked", statusTone: "danger", markerSymbol: "!" };
    case "STALE":
      return { statusLabel: "Stale", statusTone: "warning", markerSymbol: "!" };
    case "COMPLETE":
      return { statusLabel: "Complete", statusTone: "success", markerSymbol: "✓" };
  }
};

export type WorkflowRailCommand = Readonly<{
  stage: WorkStage;
  label: string;
  onInvoke: () => void;
  disabled?: boolean;
  pending?: boolean;
}>;

export const WorkflowRail = ({
  items,
  onInspect,
  command,
}: Readonly<{
  items: readonly WorkflowRailItem[];
  onInspect: (stage: WorkStage) => void;
  command?: WorkflowRailCommand;
}>) => (
  <WorkbenchRail
    items={items.map((item) => ({
      id: item.stage,
      label: workflowPresentation(item.stage).label,
      state: item.reach === "CURRENT" ? "current" : item.reach === "REACHED_HISTORICAL" ? "reached" : "unreached",
      selected: item.selected,
      ...markerPresentation(item.marker),
      onInspect: () => onInspect(item.stage),
      ...(command?.stage === item.stage
        ? {
            command: {
              label: command.label,
              onInvoke: command.onInvoke,
              disabled: command.disabled,
              pending: command.pending,
            },
          }
        : {}),
    }))}
  />
);
