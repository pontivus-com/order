import { TextInput } from "@astryxdesign/core/TextInput";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";

import type {
  Approval,
  ExecutionTask,
  WorkItem,
  WorkItemId,
  WorkItemSchemaCatalogEntry,
  WorkItemSourceDiagnostic,
} from "../../src/core/contracts.ts";
import { deriveExecutionTaskStates } from "../../src/core/workflow-observation";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchIcon } from "./primitives/WorkbenchIcon.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSectionHeader } from "./primitives/WorkbenchSectionHeader.tsx";
import { WorkbenchEmptyState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { WorkbenchSurface } from "./primitives/WorkbenchSurface.tsx";
import { WorkbenchTable } from "./primitives/WorkbenchTable.tsx";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";
import {
  sourceDiagnosticsForWorkItem,
  workflowPresentation,
  workOutcomeProductLabel,
} from "./workbench-presentation.ts";

const humanKindLabel = (kind: WorkItemSchemaCatalogEntry["kind"] | undefined): string =>
  kind === undefined ? "Work item" : kind.charAt(0) + kind.slice(1).toLowerCase();

const statusLabel = (workItem: WorkItem): string => {
  if (workItem.stage === "COMPLETE") {
    return workOutcomeProductLabel(workItem.outcome);
  }
  return workItem.status === "BLOCKED" ? "Blocked" : "Active";
};

const restoreSettlementRecoveryRequired = (error: unknown): boolean =>
  error !== null &&
  (api.sourceSettlementDiagnostic(error) !== null || !api.isOrderHttpRequestFailure(error) || error.status >= 500);

const restoreDiagnosticMatchesTarget = (diagnostic: WorkItemSourceDiagnostic | null, target: WorkItem): boolean =>
  diagnostic === null ||
  (diagnostic.workItemId === target.id &&
    diagnostic.projectId === target.projectId &&
    diagnostic.path === target.sourcePath);

const restoredTargetMatches = (current: WorkItem | null, target: WorkItem): boolean =>
  current !== null &&
  current.id === target.id &&
  current.projectId === target.projectId &&
  current.sourcePath === target.sourcePath &&
  current.repositoryRoot === target.repositoryRoot &&
  !current.archived;

export const WorkItemQueue = ({
  workItems,
  schemas,
  selectedWorkItemId,
  showArchived,
  emptyTitle,
  search,
  sourceDiagnostics,
  refreshPending,
  loading,
  onShowArchivedChange,
  onSearchChange,
  onRefresh,
  onCreate,
  onSelect,
}: Readonly<{
  workItems: readonly WorkItem[];
  schemas: readonly WorkItemSchemaCatalogEntry[];
  selectedWorkItemId: WorkItemId | null;
  showArchived: boolean;
  emptyTitle: string;
  search: string;
  sourceDiagnostics: readonly WorkItemSourceDiagnostic[];
  refreshPending: boolean;
  loading: boolean;
  onShowArchivedChange: (value: boolean) => void;
  onSearchChange: (value: string) => void;
  onRefresh: () => void;
  onCreate: () => void;
  onSelect: (id: WorkItemId) => void;
}>) => {
  const queryClient = useQueryClient();
  const restore = useMutation({
    mutationFn: (workItem: WorkItem) =>
      api.setWorkItemArchived(workItem.id, {
        expectedArchived: true,
        archived: false,
      }),
    onSuccess: async (updated) => {
      await Promise.all([
        invalidateWorkbenchMutation(queryClient, updated.id),
        queryClient.invalidateQueries({
          queryKey: workbenchQueryKeys.workItemsIncludingArchived,
        }),
      ]);
    },
    onError: async (_error, workItem) => {
      await Promise.all([
        invalidateWorkbenchMutation(queryClient, workItem.id),
        queryClient.invalidateQueries({
          queryKey: workbenchQueryKeys.workItemsIncludingArchived,
        }),
      ]);
    },
  });

  const restoreNeedsRecovery = restoreSettlementRecoveryRequired(restore.error);
  const recoverRestore = useMutation({
    mutationFn: async (target: WorkItem): Promise<WorkItem> => {
      const diagnostic = api.sourceSettlementDiagnostic(restore.error);
      if (!restoreDiagnosticMatchesTarget(diagnostic, target))
        throw new TypeError("Submitted restore identity is not proved");
      const result = await api.reconcileProjectSources(target.projectId, target.repositoryRoot);
      if (sourceDiagnosticsForWorkItem(target, result.diagnostics).length > 0)
        throw new TypeError("Restore settlement remains unresolved");
      const current = await api.readReconciledWorkItem(
        target.projectId,
        target.id,
        target.sourcePath,
        target.repositoryRoot,
      );
      if (current === null || !restoredTargetMatches(current, target))
        throw new TypeError("Submitted WorkItem is absent or still archived after reconciliation");
      return current;
    },
    onSuccess: () => {
      restore.reset();
    },
    onSettled: async (_item, _error, target) => {
      await invalidateWorkbenchMutation(queryClient, target.id);
    },
  });

  // Resolve the current Approval before observing its exact task membership.
  // No per-row Run/event reads or additional polling; counts are durable task
  // states, not proof of a live execution drive.
  const executionItems = workItems.filter((item) => item.stage === "EXECUTION" && !item.archived);
  const observationsEnabled = !loading && workItems.length > 0;
  const approvalObservations = useQueries({
    queries: executionItems.map((item) => ({
      queryKey: workbenchQueryKeys.currentApproval(item.id),
      queryFn: () => api.getCurrentApproval(item.id),
      enabled: observationsEnabled,
    })),
  });
  const taskObservations = useQueries({
    queries: executionItems.map((item, index) => {
      const approvalId = approvalObservations[index]?.data?.id ?? null;
      return {
        queryKey: workbenchQueryKeys.approvalTasks(item.id, approvalId),
        queryFn: () => {
          if (approvalId === null) throw new TypeError("current Approval identity required");
          return api.listExecutionTasks(item.id, approvalId);
        },
        enabled: observationsEnabled && approvalId !== null && approvalObservations[index]?.isSuccess === true,
      };
    }),
  });
  const observationByItem = new Map(
    executionItems.map(
      (item, index) =>
        [
          item.id,
          {
            tasks: taskObservations[index],
            approval: approvalObservations[index],
          },
        ] as const,
    ),
  );

  type TaskActivity = Readonly<{
    testId: string;
    label: string;
    tone: "neutral" | "info" | "danger";
  }>;

  const taskCounts = (testId: string, tasks: readonly ExecutionTask[], approval: Approval | null): TaskActivity => {
    if (approval === null) {
      return {
        testId,
        label: "Task activity unavailable — no current approval",
        tone: "neutral",
      };
    }
    const currentTasks = tasks.filter((task) => task.approvalId === approval.id);
    if (currentTasks.length === 0) {
      return { testId, label: "Task activity unavailable", tone: "neutral" };
    }
    const states = deriveExecutionTaskStates(currentTasks, []);
    const active = states.filter(
      (state) => state.tag === "RUNNING_WITH_ACTIVE_RUN" || state.tag === "RUNNING_BETWEEN_ROLES",
    ).length;
    const blocked = states.filter((state) => state.tag === "BLOCKED").length;
    return {
      testId,
      label: `Tasks: ${active} started · ${blocked} blocked`,
      tone: blocked > 0 ? "danger" : active > 0 ? "info" : "neutral",
    };
  };

  const taskActivity = (item: WorkItem): TaskActivity => {
    const testId = `work-item-tasks-${item.id}`;
    const observation = observationByItem.get(item.id);
    if (observation === undefined) {
      return { testId, label: "Task activity unavailable", tone: "neutral" };
    }
    const { tasks: tasksObservation, approval: approvalObservation } = observation;
    if (tasksObservation?.isError || approvalObservation?.isError) {
      return { testId, label: "Task activity unavailable", tone: "danger" };
    }
    // A background refetch keeps the last successful counts mounted; it does
    // not replace them with an empty or unavailable state on every poll.
    if (tasksObservation?.isSuccess === true && approvalObservation?.isSuccess === true) {
      // Only the task response belonging to the observed Approval is used.
      return taskCounts(testId, tasksObservation.data, approvalObservation.data);
    }
    if (
      tasksObservation === undefined ||
      approvalObservation === undefined ||
      tasksObservation.fetchStatus === "idle" ||
      approvalObservation.fetchStatus === "idle"
    ) {
      return { testId, label: "Task activity unavailable", tone: "neutral" };
    }
    return { testId, label: "Loading task activity…", tone: "neutral" };
  };

  const rows = workItems.map((item) => {
    const kind = humanKindLabel(schemas.find((schema) => schema.schemaId === item.schemaId)?.kind);
    const activity = item.stage === "EXECUTION" ? taskActivity(item) : null;

    return {
      id: item.id,
      testId: `work-item-row-${item.id}`,
      selected: item.id === selectedWorkItemId,
      onSelect: () => onSelect(item.id),
      cells: {
        workItem: (
          <div className="order-queue-primary">
            <strong>{item.title}</strong>
            <div className="order-queue-primary-meta">
              <span>{item.projectId}</span>
              {item.archived ? <WorkbenchStatus tone="neutral" label="Archived" /> : null}
            </div>
          </div>
        ),
        kind,
        progress: (
          <div className="order-queue-progress">
            <span>{workflowPresentation(item.stage).label}</span>
            <WorkbenchStatus
              tone={item.status === "BLOCKED" ? "warning" : item.stage === "COMPLETE" ? "neutral" : "info"}
              label={statusLabel(item)}
            />
            {activity === null ? null : (
              <span className="order-queue-task-activity" data-testid={activity.testId} data-tone={activity.tone}>
                {activity.label}
              </span>
            )}
          </div>
        ),
        concerns: (
          <span className="order-queue-concerns">
            {item.concernIds.length === 0 ? "—" : item.concernIds.join(", ")}
          </span>
        ),
        action: item.archived ? (
          <WorkbenchAction
            label={`Restore ${item.title}`}
            tone="ghost"
            loading={restore.isPending}
            disabled={restore.isPending || restoreNeedsRecovery || recoverRestore.isPending}
            onClick={(event) => {
              event.stopPropagation();
              restore.mutate(item);
            }}
          />
        ) : null,
      },
    };
  });

  const emptyDescription =
    emptyTitle === "No matching work items"
      ? "Adjust the current search or project context."
      : "Create a WorkItem to begin governed progression.";

  return (
    <section className="order-queue-scan" data-testid="work-item-queue">
      <WorkbenchSurface
        material={
          <div className="order-queue-scan-content">
            <WorkbenchSectionHeader
              title="Work items"
              level={1}
              description={
                showArchived
                  ? "Active and archived governed work from repository-backed WorkItem sources."
                  : "Active governed work from repository-backed WorkItem sources."
              }
              action={
                <WorkbenchAction
                  label={showArchived ? "Hide archived" : "Show archived"}
                  onClick={() => onShowArchivedChange(!showArchived)}
                />
              }
            />
            <div className="order-queue-commandbar">
              <span className="order-inline-actions">
                <WorkbenchAction
                  label="New work item"
                  tone="primary"
                  icon={<WorkbenchIcon name="add" />}
                  onClick={onCreate}
                />
                <WorkbenchAction
                  label={refreshPending ? "Refreshing…" : "Refresh sources"}
                  icon={<WorkbenchIcon name="refresh" />}
                  loading={refreshPending}
                  onClick={onRefresh}
                />
              </span>
              <div className="order-queue-search" data-testid="workbench-search">
                <TextInput
                  label="Search work items"
                  isLabelHidden
                  type="search"
                  size="sm"
                  width="100%"
                  value={search}
                  onChange={onSearchChange}
                  placeholder="Search work items"
                  startIcon={<WorkbenchIcon name="search" />}
                />
              </div>
            </div>
            {sourceDiagnostics.length > 0 ? (
              <div className="order-app-notice-stack" data-testid="source-diagnostics">
                <WorkbenchNotice
                  tone="danger"
                  title="Source diagnostics require attention"
                  description={
                    <ul>
                      {sourceDiagnostics.map((item, index) => (
                        <li
                          key={
                            item.projectId +
                            ":" +
                            item.code +
                            ":" +
                            (item.workItemId ?? "project") +
                            ":" +
                            (item.path ?? "project") +
                            ":" +
                            index
                          }
                        >
                          <strong>{`${item.projectId} · ${item.path ?? "project"}`}</strong>
                          {" — "}
                          {item.detail}
                        </li>
                      ))}
                    </ul>
                  }
                />
              </div>
            ) : null}
            {restore.error ? (
              <WorkbenchNotice
                tone="danger"
                title={restoreNeedsRecovery ? "Restore settlement is unresolved" : "Restore failed"}
                description={
                  (recoverRestore.error ?? restore.error) instanceof Error
                    ? (recoverRestore.error ?? restore.error).message
                    : String(recoverRestore.error ?? restore.error)
                }
                action={
                  restoreNeedsRecovery ? (
                    <WorkbenchAction
                      label="Reconcile submitted restore"
                      loading={recoverRestore.isPending}
                      disabled={recoverRestore.isPending || restore.variables === undefined}
                      onClick={() => {
                        if (restore.variables !== undefined) recoverRestore.mutate(restore.variables);
                      }}
                    />
                  ) : undefined
                }
              />
            ) : null}
            {loading ? (
              <WorkbenchEmptyState compact title="Loading work items…" />
            ) : rows.length === 0 ? (
              <WorkbenchEmptyState compact title={emptyTitle} description={emptyDescription} />
            ) : (
              <WorkbenchTable
                label="Work items"
                selection="single"
                columns={[
                  { key: "workItem", label: "Work item" },
                  { key: "kind", label: "Kind" },
                  { key: "progress", label: "Lifecycle" },
                  { key: "concerns", label: "Concerns" },
                  { key: "action", label: "" },
                ]}
                rows={rows}
              />
            )}
          </div>
        }
      />
    </section>
  );
};
