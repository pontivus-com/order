import { Link } from "@astryxdesign/core/Link";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  type ArtifactRef,
  type CreateWorkItemSource,
  ProjectIdSchema,
  type ProjectManifest,
  type Sha256,
  type WorkItem,
  type WorkItemId,
  WorkItemIdSchema,
  type WorkItemSchemaId,
} from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { useOpenCodeAccountControl } from "./OpenCodeAccountControl.tsx";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchAppShell } from "./primitives/WorkbenchAppShell.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchEmptyState, WorkbenchErrorState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchTaskPanel } from "./primitives/WorkbenchTaskPanel.tsx";
import { WorkbenchToolbar } from "./primitives/WorkbenchToolbar.tsx";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";
import {
  installedProjects,
  type ProjectConfigurationSection,
  projectConfigurationPath,
  type SettingsDestinationSelection,
  type SettingsSection,
  settingsDestinationFromLocation,
} from "./settings-queries.ts";
import {
  type ContextDocumentIdentity,
  installationReadinessBlockerText,
  projectReadinessBlockers,
  readinessRecoveryDestination,
  sourceDiagnosticsForWorkItem,
  type WorkflowMaterial,
} from "./workbench-presentation.ts";

const CreateWorkItem = lazy(() =>
  import("./CreateWorkItem.tsx").then((module) => ({ default: module.CreateWorkItem })),
);
const WorkItemContext = lazy(() =>
  import("./WorkItemContext.tsx").then((module) => ({ default: module.WorkItemContext })),
);
const WorkItemWorkspace = lazy(() =>
  import("./WorkItemWorkspace.tsx").then((module) => ({ default: module.WorkItemWorkspace })),
);

const WorkItemQueue = lazy(() => import("./WorkItemQueue.tsx").then((module) => ({ default: module.WorkItemQueue })));
const SettingsWorkspace = lazy(() =>
  import("./SettingsWorkspace.tsx").then((module) => ({ default: module.SettingsWorkspace })),
);
const ProjectConfigurationWorkspace = lazy(() =>
  import("./ProjectConfigurationWorkspace.tsx").then((module) => ({ default: module.ProjectConfigurationWorkspace })),
);

type ThemePreference = "system" | "light" | "dark";
const themeStorageKey = "pontivus-order-theme";

const savedThemePreference = (): ThemePreference => {
  try {
    const value = window.localStorage.getItem(themeStorageKey);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
};

const firstProjectId = (projects: readonly ProjectManifest[] | undefined): string => projects?.[0]?.projectId ?? "";

const errorText = (value: unknown): string => (value instanceof Error ? value.message : String(value));

// One guarded destination owner: the S-05/a typed location parser distinguishes
// Installation Settings (`/settings/*`) from the exact-Project configuration
// routes (`/projects/configuration/*?project=<ProjectId>`). A path with an
// absent or malformed ProjectId never becomes a Project destination.
const settingsSectionFromUrl = (): SettingsSection | null => {
  const url = new URL(window.location.href);
  const selection: SettingsDestinationSelection | null = settingsDestinationFromLocation(url.pathname, url.search);
  return selection !== null && selection.projectId === null ? (selection.section as SettingsSection) : null;
};

const projectConfigurationSectionFromUrl = (): ProjectConfigurationSection | null => {
  const url = new URL(window.location.href);
  const selection: SettingsDestinationSelection | null = settingsDestinationFromLocation(url.pathname, url.search);
  return selection !== null && selection.projectId !== null ? (selection.section as ProjectConfigurationSection) : null;
};

const selectedIdFromUrl = (): WorkItemId | null => {
  if (settingsSectionFromUrl() !== null || projectConfigurationSectionFromUrl() !== null) return null;
  const parsed = WorkItemIdSchema.safeParse(new URL(window.location.href).searchParams.get("workItem"));
  return parsed.success ? parsed.data : null;
};

type ApplicationDestination = Readonly<{
  workItemId: WorkItemId | null;
  settingsSection: SettingsSection | null;
  projectConfigurationSection: ProjectConfigurationSection | null;
  projectId: string;
}>;

type PendingDestination = Readonly<{
  destination: ApplicationDestination;
  historyIndex?: number;
}>;

const destinationFromUrl = (): ApplicationDestination => {
  const url = new URL(window.location.href);
  const selection: SettingsDestinationSelection | null = settingsDestinationFromLocation(url.pathname, url.search);
  return {
    workItemId: selectedIdFromUrl(),
    settingsSection: selection !== null && selection.projectId === null ? (selection.section as SettingsSection) : null,
    projectConfigurationSection:
      selection !== null && selection.projectId !== null ? (selection.section as ProjectConfigurationSection) : null,
    projectId: selection?.projectId ?? url.searchParams.get("project") ?? "",
  };
};

const destinationHref = (destination: ApplicationDestination): string => {
  if (destination.projectConfigurationSection !== null && destination.projectId.length > 0) {
    return projectConfigurationPath(destination.projectConfigurationSection, destination.projectId);
  }
  const params = new URLSearchParams();
  if (destination.settingsSection === null && destination.workItemId !== null) {
    params.set("workItem", destination.workItemId);
  }
  if (destination.projectId.length > 0) params.set("project", destination.projectId);
  const path = destination.settingsSection === null ? "/" : `/settings/${destination.settingsSection}`;
  return params.size === 0 ? path : `${path}?${params.toString()}`;
};

const projectConfigurationLabel = (section: ProjectConfigurationSection): string =>
  section === "models" ? "Models" : section === "workflows" ? "Workflows" : "References";

const readHistoryIndex = (): number | null => {
  const state: unknown = window.history.state;
  if (typeof state !== "object" || state === null || !("orderDestinationIndex" in state)) return null;
  const index = state.orderDestinationIndex;
  return typeof index === "number" && Number.isSafeInteger(index) ? index : null;
};

const updateDestinationUrl = (
  destination: ApplicationDestination,
  mode: "push" | "replace",
  historyIndex: number,
): void => {
  const state = { orderDestinationIndex: historyIndex };
  if (mode === "replace") window.history.replaceState(state, "", destinationHref(destination));
  else window.history.pushState(state, "", destinationHref(destination));
};

export const App = () => {
  const queryClient = useQueryClient();
  const openCodeAccount = useOpenCodeAccountControl();
  const [applicationRoute, setApplicationRoute] = useState<ApplicationDestination>(destinationFromUrl);
  const {
    workItemId: selectedWorkItemId,
    settingsSection,
    projectConfigurationSection,
    projectId: queueProjectId,
  } = applicationRoute;
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [themePreference, setThemePreference] = useState<ThemePreference>(savedThemePreference);
  const [createOpen, setCreateOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [contextStep, setContextStep] = useState<WorkItem["stage"] | null>(null);
  const [contextMaterial, setContextMaterial] = useState<WorkflowMaterial | null>(null);
  const [contextDocument, setContextDocument] = useState<ContextDocumentIdentity | null>(null);
  const [projectId, setProjectId] = useState("");
  const [schemaId, setSchemaId] = useState<WorkItemSchemaId | "">("");
  const [title, setTitle] = useState("");
  const [concernIds, setConcernIds] = useState<readonly string[]>([]);
  const [derivedFromWorkItemId, setDerivedFromWorkItemId] = useState<WorkItemId | null>(null);
  const [workspaceDirty, setWorkspaceDirty] = useState(false);
  const workspacePending = useRef(false);
  const [pendingDestination, setPendingDestination] = useState<PendingDestination | undefined>(undefined);
  const originatingRowId = useRef<WorkItemId | null>(null);
  const historyIndex = useRef(readHistoryIndex() ?? 0);
  const restoringHistory = useRef<PendingDestination | null>(null);
  const approvedHistoryIndex = useRef<number | null>(null);

  const workItemsQuery = useQuery({ queryKey: workbenchQueryKeys.workItems, queryFn: api.listWorkItems });
  const archivedWorkItemsQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemsIncludingArchived,
    queryFn: api.listWorkItemsIncludingArchived,
    enabled: showArchived,
  });
  const selectedWorkItemQuery = useQuery({
    queryKey:
      selectedWorkItemId === null ? (["workItem", null] as const) : workbenchQueryKeys.workItem(selectedWorkItemId),
    queryFn: () => {
      if (selectedWorkItemId === null) {
        throw new TypeError("selected WorkItem query requires a WorkItem id");
      }
      return api.getWorkItem(selectedWorkItemId);
    },
    enabled: selectedWorkItemId !== null && settingsSection === null && projectConfigurationSection === null,
  });
  const projectsQuery = useQuery({ queryKey: workbenchQueryKeys.projects, queryFn: api.listProjects });
  const schemasQuery = useQuery({ queryKey: workbenchQueryKeys.workItemSchemas, queryFn: api.listWorkItemSchemas });
  const diagnosticsQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemSourceDiagnostics,
    queryFn: api.listWorkItemSourceDiagnostics,
  });
  const readinessQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsReadiness,
    queryFn: api.getInstallationReadiness,
  });
  // The exact-Project inventory is read at route entry to resolve the one
  // canonical Git root for the requested ProjectId. Editors recheck the same
  // inventory before every Save (S-05/b); no editor-local or first-option
  // Project is ever introduced here.
  const projectConfigQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsConfig,
    queryFn: api.getOrderConfigV5State,
    enabled: projectConfigurationSection !== null,
    retry: false,
  });
  const savedInstructionsQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsAgentInstructions,
    queryFn: () => api.getProjectAgentInstructionsState(),
    enabled: projectConfigurationSection !== null,
    retry: false,
  });
  const projectRepositoriesQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsRepositories,
    queryFn: api.getConnectedRepositories,
    enabled: projectConfigurationSection !== null,
    retry: false,
  });
  const refresh = useMutation({
    mutationFn: (projectId: string) => api.reconcileProjectSources(projectId),
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItems }),
        queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemsIncludingArchived }),
        queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.projects }),
        queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.settingsRepositories }),
        queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.settingsReadiness }),
        ...(selectedWorkItemId === null
          ? []
          : [
              queryClient.invalidateQueries({
                queryKey: workbenchQueryKeys.workItem(selectedWorkItemId),
              }),
            ]),
        queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemSourceDiagnostics }),
        queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemSourceRoot }),
        queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.lifecycleArtifactsRoot }),
        queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.signoffPackageRoot }),
        queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.currentApprovalRoot }),
        queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.approvalsRoot }),
      ]);
    },
  });

  const workItems = workItemsQuery.data ?? [];
  const selectedWorkItem = selectedWorkItemQuery.data ?? null;
  const derivedFromWorkItem =
    derivedFromWorkItemId === null
      ? null
      : selectedWorkItem?.id === derivedFromWorkItemId
        ? selectedWorkItem
        : (workItems.find((item) => item.id === derivedFromWorkItemId) ?? null);

  const activeProjectId = selectedWorkItemId === null ? queueProjectId : (selectedWorkItem?.projectId ?? "");

  useEffect(() => {
    if (readHistoryIndex() === null) {
      updateDestinationUrl(destinationFromUrl(), "replace", historyIndex.current);
    }
  }, []);

  useEffect(() => {
    // A Project configuration route is already fenced to its exact ProjectId;
    // never substitute a queue first-option or a global fallback there.
    if (projectsQuery.data === undefined || projectConfigurationSection !== null) return;
    const configured = projectsQuery.data.some((project) => project.projectId === queueProjectId);
    const nextProjectId =
      selectedWorkItemId !== null
        ? (selectedWorkItem?.projectId ?? queueProjectId)
        : configured
          ? queueProjectId
          : firstProjectId(projectsQuery.data);
    if (nextProjectId !== queueProjectId) {
      const next = { ...applicationRoute, projectId: nextProjectId };
      setApplicationRoute(next);
      updateDestinationUrl(next, "replace", historyIndex.current);
    }
    if (projectId.length === 0 && nextProjectId.length > 0) setProjectId(nextProjectId);
  }, [
    applicationRoute,
    queueProjectId,
    selectedWorkItemId,
    selectedWorkItem,
    projectId,
    projectsQuery.data,
    projectConfigurationSection,
  ]);

  useEffect(() => {
    if (derivedFromWorkItemId === null && schemaId === "" && schemasQuery.data) {
      const defaultSchema = schemasQuery.data.find((schema) => schema.authoringDefault);
      if (defaultSchema) setSchemaId(defaultSchema.schemaId);
    }
  }, [derivedFromWorkItemId, schemaId, schemasQuery.data]);

  useEffect(() => {
    if (
      selectedWorkItemId !== null &&
      selectedWorkItemQuery.isError &&
      api.isOrderHttpRequestFailure(selectedWorkItemQuery.error) &&
      selectedWorkItemQuery.error.status === 404
    ) {
      const next = {
        workItemId: null,
        settingsSection: null,
        projectConfigurationSection: null,
        projectId: queueProjectId,
      };
      setApplicationRoute(next);
      updateDestinationUrl(next, "replace", historyIndex.current);
    }
  }, [queueProjectId, selectedWorkItemId, selectedWorkItemQuery.error, selectedWorkItemQuery.isError]);

  const selectedProject = (projectsQuery.data ?? []).find((project) => project.projectId === projectId) ?? null;
  const availableConcernIds = Object.keys(selectedProject?.concerns ?? {}).sort();

  useEffect(() => {
    setConcernIds((current) => current.filter((id) => availableConcernIds.includes(id)));
  }, [projectId, availableConcernIds.join("\0")]);

  const commitDestination = useCallback(
    (destination: ApplicationDestination, poppedIndex?: number): void => {
      const returningToQueue =
        destination.workItemId === null &&
        destination.settingsSection === null &&
        destination.projectConfigurationSection === null;
      const sameProject = destination.projectId === activeProjectId;
      const returningFrom = returningToQueue && sameProject ? selectedWorkItemId : null;
      if (!sameProject) originatingRowId.current = null;
      if (destination.workItemId !== null) originatingRowId.current = destination.workItemId;
      setApplicationRoute(destination);
      if (destination.projectId.length > 0) setProjectId(destination.projectId);
      setWorkspaceDirty(false);
      setContextOpen(false);
      setContextStep(null);
      setContextMaterial(null);
      setContextDocument(null);
      if (poppedIndex === undefined) {
        historyIndex.current += 1;
        updateDestinationUrl(destination, "push", historyIndex.current);
      } else {
        historyIndex.current = poppedIndex;
      }
      if (returningToQueue) {
        window.requestAnimationFrame(() => {
          const targetId = returningFrom ?? originatingRowId.current;
          const row =
            targetId === null ? null : document.querySelector<HTMLElement>(`[data-testid="work-item-row-${targetId}"]`);
          (row ?? document.querySelector<HTMLElement>('[data-testid="workbench-search"] input'))?.focus();
        });
      }
    },
    [activeProjectId, selectedWorkItemId],
  );

  useEffect(() => {
    const onPopState = (): void => {
      const next = destinationFromUrl();
      const index = readHistoryIndex();
      if (restoringHistory.current !== null && index === historyIndex.current) {
        const pending = restoringHistory.current;
        restoringHistory.current = null;
        if (!workspacePending.current) setPendingDestination(pending);
        return;
      }
      if (index !== null && index === approvedHistoryIndex.current) {
        approvedHistoryIndex.current = null;
        commitDestination(next, index);
        return;
      }
      if (workspaceDirty || workspacePending.current) {
        if (index !== null && index !== historyIndex.current) {
          restoringHistory.current = { destination: next, historyIndex: index };
          window.history.go(historyIndex.current - index);
        } else {
          // An entry not created by this application has no reliable relative
          // position. Preserve the dirty route and request an ordinary guarded push.
          updateDestinationUrl(applicationRoute, "replace", historyIndex.current);
          if (!workspacePending.current) setPendingDestination({ destination: next });
        }
        return;
      }
      if (index === null) {
        updateDestinationUrl(next, "replace", historyIndex.current);
      }
      commitDestination(next, index ?? historyIndex.current);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [applicationRoute, commitDestination, workspaceDirty]);

  const requestDestination = (destination: ApplicationDestination): void => {
    if (workspacePending.current || destinationHref(destination) === destinationHref(applicationRoute)) return;
    if (workspaceDirty) setPendingDestination({ destination });
    else commitDestination(destination);
  };

  const queueDestination = (nextProjectId = activeProjectId): ApplicationDestination => ({
    workItemId: null,
    settingsSection: null,
    projectConfigurationSection: null,
    projectId: nextProjectId,
  });

  const requestSelection = (id: WorkItemId | null): void => {
    const item =
      id === null
        ? undefined
        : (workItems.find((candidate) => candidate.id === id) ??
          archivedWorkItemsQuery.data?.find((candidate) => candidate.id === id));
    requestDestination({
      workItemId: id,
      settingsSection: null,
      projectConfigurationSection: null,
      projectId: item?.projectId ?? activeProjectId,
    });
  };

  const settingsDestination = (section: SettingsSection): ApplicationDestination => ({
    workItemId: null,
    settingsSection: section,
    projectConfigurationSection: null,
    projectId: activeProjectId,
  });

  const navigateSettings = (section: SettingsSection): void => requestDestination(settingsDestination(section));

  const projectConfigurationDestination = (
    section: ProjectConfigurationSection,
    nextProjectId = activeProjectId,
  ): ApplicationDestination => ({
    workItemId: null,
    settingsSection: null,
    projectConfigurationSection: section,
    projectId: nextProjectId,
  });

  const navigateProjectConfiguration = (section: ProjectConfigurationSection): void =>
    requestDestination(projectConfigurationDestination(section));

  const resetCreate = (): void => {
    setTitle("");
    setConcernIds([]);
    setDerivedFromWorkItemId(null);
  };

  const refreshCreationObservations = async (id?: WorkItemId): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItems }),
      queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemsIncludingArchived }),
      queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemSourceDiagnostics }),
      queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.projects }),
      queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.settingsRepositories }),
      queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.settingsReadiness }),
      ...(id === undefined ? [] : [invalidateWorkbenchMutation(queryClient, id)]),
    ]);
  };
  const [creationRecoveryFeedback, setCreationRecoveryFeedback] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: api.createWorkItem,
    onSuccess: async (created) => {
      await refreshCreationObservations(created.id);
      resetCreate();
      setCreateOpen(false);
      commitDestination({
        workItemId: created.id,
        settingsSection: null,
        projectConfigurationSection: null,
        projectId: created.projectId,
      });
    },
    onError: async (error) => {
      await refreshCreationObservations(api.sourceSettlementDiagnostic(error)?.workItemId ?? undefined);
    },
  });
  const creationNeedsRecovery =
    create.error !== null &&
    (api.sourceSettlementDiagnostic(create.error) !== null ||
      !api.isOrderHttpRequestFailure(create.error) ||
      create.error.status >= 500);
  const recoverCreation = useMutation({
    mutationFn: async (submitted: CreateWorkItemSource): Promise<WorkItem | null> => {
      const diagnostic = api.sourceSettlementDiagnostic(create.error);
      if (diagnostic !== null && diagnostic.projectId !== submitted.projectId)
        throw new TypeError("Submitted project identity changed");
      const result = await api.reconcileProjectSources(submitted.projectId);
      if (diagnostic?.workItemId == null || diagnostic.path === null) {
        if (result.diagnostics.some((item) => item.projectId === submitted.projectId)) {
          throw new TypeError("Submitted project reconciliation remains unresolved");
        }
        return null;
      }
      if (
        sourceDiagnosticsForWorkItem(
          { id: diagnostic.workItemId, projectId: diagnostic.projectId, sourcePath: diagnostic.path },
          result.diagnostics,
        ).length > 0
      ) {
        throw new TypeError("Submitted WorkItem reconciliation remains unresolved");
      }
      return api.readReconciledWorkItem(diagnostic.projectId, diagnostic.workItemId, diagnostic.path);
    },
    onSuccess: (item) => {
      create.reset();
      if (item === null) {
        setCreationRecoveryFeedback(
          "Reconciliation completed. Original creation success is not established. Inspect the queue before deliberately creating another WorkItem.",
        );
        return;
      }
      setCreationRecoveryFeedback(null);
      resetCreate();
      setCreateOpen(false);
      commitDestination({
        workItemId: item.id,
        settingsSection: null,
        projectConfigurationSection: null,
        projectId: item.projectId,
      });
    },
    onSettled: async (item) => {
      await refreshCreationObservations(item?.id ?? undefined);
    },
  });

  const startRemediation = (workItem: WorkItem): void => {
    setProjectId(workItem.projectId);
    setDerivedFromWorkItemId(workItem.id);
    setSchemaId("");
    setConcernIds(workItem.concernIds);
    setTitle("");
    setCreateOpen(true);
  };

  const updateContextSelection = useCallback((step: WorkItem["stage"], material: WorkflowMaterial): void => {
    setContextStep(step);
    setContextMaterial(material);
  }, []);

  const updateContextDocument = useCallback(
    (path: string | null, sha256: Sha256 | null, artifactId: ArtifactRef["id"] | null = null): void => {
      setContextDocument(path === null ? null : { path, sha256, artifactId });
    },
    [],
  );

  const queueDataset = showArchived ? (archivedWorkItemsQuery.data ?? workItems) : workItems;
  const filtered = useMemo(() => {
    const scoped =
      queueProjectId.length === 0 ? queueDataset : queueDataset.filter((item) => item.projectId === queueProjectId);
    const query = search.trim().toLowerCase();
    if (query.length === 0) return scoped;
    return scoped.filter(
      (item) =>
        item.title.toLowerCase().includes(query) ||
        item.projectId.toLowerCase().includes(query) ||
        item.stage.toLowerCase().includes(query) ||
        item.status.toLowerCase().includes(query) ||
        item.concernIds.some((id) => id.toLowerCase().includes(query)),
    );
  }, [search, queueProjectId, queueDataset]);

  const selectTheme = (value: string): void => {
    if (value !== "system" && value !== "light" && value !== "dark") return;
    setThemePreference(value);
    try {
      if (value === "system") window.localStorage.removeItem(themeStorageKey);
      else window.localStorage.setItem(themeStorageKey, value);
    } catch {
      // Theme persistence is a browser convenience; the selected mode remains live.
    }
  };

  const pendingRoute = pendingDestination?.destination;
  const pendingDestinationLabel =
    pendingRoute === undefined
      ? ""
      : pendingRoute.projectConfigurationSection !== null
        ? `Project configuration / ${projectConfigurationLabel(pendingRoute.projectConfigurationSection)} / ${pendingRoute.projectId}`
        : pendingRoute.settingsSection !== null
          ? "Settings / " +
            (
              {
                repositories: "Repositories",
                opencode: "OpenCode",
                skills: "Skills",
              } as const
            )[pendingRoute.settingsSection]
          : pendingRoute.workItemId === null
            ? pendingRoute.projectId.length > 0
              ? `${pendingRoute.projectId} / Work queue`
              : "Work queue"
            : (workItems.find((item) => item.id === pendingRoute.workItemId)?.title ?? "Selected WorkItem");
  const applicationDestination =
    projectConfigurationSection !== null
      ? `Project configuration / ${projectConfigurationLabel(projectConfigurationSection)}`
      : settingsSection !== null
        ? "Settings"
        : (selectedWorkItem?.title ?? (selectedWorkItemId === null ? "Work queue" : "Work item"));

  const projectOptions = (projectsQuery.data ?? []).map((project) => project.projectId);
  const toolbarProjectId = projectOptions.includes(activeProjectId) ? activeProjectId : null;
  const switchProject = (nextProjectId: string): void => {
    if (!projectOptions.includes(nextProjectId)) return;
    // Switching Projects keeps the current configuration sub-area: the same
    // Models/Workflows/References section is re-fenced to the new exact Project.
    if (projectConfigurationSection !== null) {
      requestDestination(projectConfigurationDestination(projectConfigurationSection, nextProjectId));
      return;
    }
    requestDestination(queueDestination(nextProjectId));
  };
  // Mirrors the only branch that mounts WorkItemWorkspace. Project configuration,
  // queue, Settings, loading and error destinations keep the ordinary label.
  const workItemSlotActive =
    selectedWorkItem !== null &&
    settingsSection === null &&
    projectConfigurationSection === null &&
    !workItemsQuery.isError;
  const toolbar = (
    <WorkbenchToolbar
      orientation={{
        productLabel: "Order",
        destinationLabel: applicationDestination,
      }}
      workItemSlotActive={workItemSlotActive}
      configureProject={
        toolbarProjectId === null
          ? undefined
          : {
              href: projectConfigurationPath("models", toolbarProjectId),
              onNavigate: () => requestDestination(projectConfigurationDestination("models", toolbarProjectId)),
            }
      }
      projectContext={
        toolbarProjectId === null
          ? undefined
          : {
              value: toolbarProjectId,
              options: projectOptions,
              href: destinationHref(queueDestination(toolbarProjectId)),
              onNavigate: () => requestDestination(queueDestination(toolbarProjectId)),
              onChange: switchProject,
            }
      }
      account={{
        label: openCodeAccount.label,
        readiness: openCodeAccount.readiness,
        href: destinationHref(settingsDestination("opencode")),
        onNavigate: () => navigateSettings("opencode"),
      }}
      navigation={{
        label: "Settings",
        href: destinationHref(settingsDestination("repositories")),
        onNavigate: () => navigateSettings("repositories"),
      }}
      theme={{
        value: themePreference,
        onChange: selectTheme,
      }}
    />
  );

  const queue = (
    <Suspense fallback={<WorkbenchEmptyState compact title="Loading work queue…" />}>
      <WorkItemQueue
        workItems={filtered}
        schemas={schemasQuery.data ?? []}
        selectedWorkItemId={selectedWorkItemId}
        showArchived={showArchived}
        emptyTitle={search.trim().length > 0 ? "No matching work items" : "No work items"}
        search={search}
        sourceDiagnostics={(diagnosticsQuery.data ?? []).filter(
          (diagnostic) => queueProjectId.length === 0 || diagnostic.projectId === queueProjectId,
        )}
        refreshPending={refresh.isPending}
        loading={workItemsQuery.isPending}
        onShowArchivedChange={setShowArchived}
        onSearchChange={setSearch}
        onRefresh={() => {
          if (activeProjectId.length > 0) refresh.mutate(activeProjectId);
        }}
        onCreate={() => {
          resetCreate();
          setCreateOpen(true);
        }}
        onSelect={requestSelection}
      />
    </Suspense>
  );

  // Route-entry resolution: the requested ProjectId must resolve to exactly one
  // registered installation row so its canonical Git root is unambiguous. A
  // reused ID at a different root, an unknown ID or an unloaded inventory has no
  // exact target; the workspace then renders read-only recovery, and its editors
  // recheck exactInstalledProject again before each Save.
  const projectConfigurationTarget = (() => {
    if (projectConfigurationSection === null) return null;
    const parsed = ProjectIdSchema.safeParse(applicationRoute.projectId);
    if (!parsed.success) return null;
    const state = projectConfigQuery.data;
    const repositories = projectRepositoriesQuery.data;
    if (state === undefined || repositories === undefined) return null;
    const matching = installedProjects(state.config, repositories).filter((row) => row.projectId === parsed.data);
    return matching.length === 1 ? { projectId: parsed.data, repositoryRoot: matching[0]!.repositoryRoot } : null;
  })();
  const savedProject = savedInstructionsQuery.data?.configuration.projectSettings.find(
    (row) => row.projectId === applicationRoute.projectId,
  );
  const queueTarget = readinessQuery.data?.projects.find((row) => row.projectId === queueProjectId) ?? null;
  const queueBlockers =
    queueTarget === null
      ? (readinessQuery.data?.blockers ?? [])
      : projectReadinessBlockers(readinessQuery.data, queueTarget);

  const selectedWorkItemPending =
    settingsSection === null &&
    projectConfigurationSection === null &&
    selectedWorkItemId !== null &&
    selectedWorkItemQuery.isPending;

  const main =
    projectConfigurationSection !== null ? (
      projectConfigQuery.isError && !workspaceDirty ? (
        <WorkbenchErrorState
          title="Project configuration unavailable"
          description={errorText(projectConfigQuery.error)}
          action={<WorkbenchAction label="Retry" onClick={() => void projectConfigQuery.refetch()} />}
        />
      ) : projectConfigQuery.isPending ? (
        <WorkbenchEmptyState title="Loading Project configuration…" />
      ) : projectConfigurationTarget === null || (projectRepositoriesQuery.isError && !workspaceDirty) ? (
        <section className="order-settings-screen">
          <h1>Project configuration · {applicationRoute.projectId}</h1>
          {savedProject ? (
            <p>
              Saved root <code>{savedProject.repositoryRoot}</code> · Default model{" "}
              {savedProject.defaultModel === null
                ? "not selected"
                : `${savedProject.defaultModel.providerID}/${savedProject.defaultModel.id}`}
            </p>
          ) : savedInstructionsQuery.isError ? (
            <WorkbenchNotice
              tone="danger"
              title="Saved instructions unavailable"
              description={errorText(savedInstructionsQuery.error)}
            />
          ) : savedInstructionsQuery.isSuccess ? (
            <p>No saved Project settings.</p>
          ) : null}
          {projectRepositoriesQuery.isPending ? (
            <WorkbenchEmptyState title="Checking repository registration before editing…" />
          ) : (
            <WorkbenchErrorState
              title="Repository registration unavailable"
              description={
                projectRepositoriesQuery.isError
                  ? errorText(projectRepositoriesQuery.error)
                  : "Check this Project’s registration in Settings → Repositories."
              }
              action={
                <WorkbenchAction
                  label="Retry"
                  onClick={() => {
                    void projectRepositoriesQuery.refetch();
                    void savedInstructionsQuery.refetch();
                    void projectConfigQuery.refetch();
                  }}
                />
              }
            />
          )}
        </section>
      ) : (
        <Suspense fallback={<WorkbenchEmptyState title="Loading Project configuration…" />}>
          <ProjectConfigurationWorkspace
            section={projectConfigurationSection}
            key={JSON.stringify([projectConfigurationTarget.projectId, projectConfigurationTarget.repositoryRoot])}
            projectId={projectConfigurationTarget.projectId}
            repositoryRoot={projectConfigurationTarget.repositoryRoot}
            onNavigate={navigateProjectConfiguration}
            hrefForSection={(section) => projectConfigurationPath(section, projectConfigurationTarget.projectId)}
            onDirtyChange={setWorkspaceDirty}
            onPendingChange={(pending) => {
              workspacePending.current = pending;
            }}
          />
        </Suspense>
      )
    ) : settingsSection !== null ? (
      <Suspense fallback={<WorkbenchEmptyState title="Loading Settings…" />}>
        <SettingsWorkspace
          section={settingsSection}
          onNavigate={navigateSettings}
          hrefForSection={(section) => destinationHref(settingsDestination(section))}
          onDirtyChange={setWorkspaceDirty}
          onPendingChange={(pending) => {
            workspacePending.current = pending;
          }}
        />
      </Suspense>
    ) : selectedWorkItem ? (
      <Suspense fallback={<WorkbenchEmptyState title="Loading work item workspace…" />}>
        <WorkItemWorkspace
          key={selectedWorkItem.id}
          workItem={selectedWorkItem}
          onReadinessRecovery={(destination) => {
            if (destination.owner === "INSTALLATION") return navigateSettings(destination.section);
            if (
              destination.project.projectId === selectedWorkItem.projectId &&
              destination.project.repositoryRoot === selectedWorkItem.repositoryRoot
            )
              requestDestination(projectConfigurationDestination(destination.section, destination.project.projectId));
          }}
          schemas={schemasQuery.data ?? []}
          selectedWorkItemFetching={selectedWorkItemQuery.isFetching}
          selectedWorkItemUpdatedAt={selectedWorkItemQuery.dataUpdatedAt}
          selectedWorkItemError={selectedWorkItemQuery.error}
          contextOpen={contextOpen}
          onContextOpenChange={setContextOpen}
          contextContent={
            <Suspense fallback={<WorkbenchEmptyState compact title="Loading context…" />}>
              <WorkItemContext
                workItem={selectedWorkItem}
                selectedStep={contextStep}
                selectedMaterial={contextMaterial}
                selectedDocument={contextDocument}
                onOpenEvidence={(selection) =>
                  updateContextSelection(contextStep ?? selectedWorkItem.stage, {
                    kind: "EVIDENCE",
                    selection,
                  })
                }
                onClose={() => setContextOpen(false)}
              />
            </Suspense>
          }
          onBack={() => requestSelection(null)}
          onContextSelectionChange={updateContextSelection}
          onContextDocumentChange={updateContextDocument}
          onCreateRemediation={startRemediation}
          onOpenWorkItem={requestSelection}
          onDirtyChange={setWorkspaceDirty}
        />
      </Suspense>
    ) : selectedWorkItemPending ? (
      <WorkbenchEmptyState title="Loading selected work item…" />
    ) : selectedWorkItemQuery.isError && selectedWorkItemId !== null ? (
      <WorkbenchErrorState
        title="Selected work item unavailable"
        description={errorText(selectedWorkItemQuery.error)}
        action={<WorkbenchAction label="Retry" onClick={() => void selectedWorkItemQuery.refetch()} />}
      />
    ) : (
      <div className="order-queue-workspace">
        {queueBlockers.length > 0 ? (
          <section className="order-app-readiness" data-testid="installation-readiness">
            <WorkbenchNotice
              tone="warning"
              title="Setup requires attention"
              description="Productive readiness is derived from canonical installation state. Each unresolved concern links directly to its owning Settings area; the queue never appears mysteriously empty."
            />
            <div className="order-app-readiness-list">
              {queueBlockers.map((blocker) => {
                const recovery = readinessRecoveryDestination(blocker, queueTarget);
                if (recovery.owner === "PROJECT") {
                  const target = projectConfigurationDestination(recovery.section, recovery.project.projectId);
                  return (
                    <div className="order-app-readiness-item" key={blocker}>
                      <strong>{installationReadinessBlockerText(blocker)}</strong>
                      <Link
                        href={destinationHref(target)}
                        isStandalone
                        onClick={(event) => {
                          event.preventDefault();
                          requestDestination(target);
                        }}
                      >
                        Open Project {projectConfigurationLabel(recovery.section)}
                      </Link>
                    </div>
                  );
                }
                const section = recovery.section;
                const destination =
                  section === "repositories" ? "Repositories" : section === "opencode" ? "OpenCode accounts" : "Skills";
                return (
                  <div className="order-app-readiness-item" key={blocker}>
                    <div>
                      <strong>{installationReadinessBlockerText(blocker)}</strong>
                      <span>Required before productive work</span>
                    </div>
                    <Link
                      href={destinationHref(settingsDestination(section))}
                      isStandalone
                      onClick={(event) => {
                        event.preventDefault();
                        navigateSettings(section);
                      }}
                    >
                      {`Open ${destination}`}
                    </Link>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
        {queue}
      </div>
    );

  const destination =
    workItemsQuery.isError && projectConfigurationSection === null && settingsSection === null ? (
      <WorkbenchErrorState
        title="Local browser session required"
        description={
          errorText(workItemsQuery.error).includes("browser session required")
            ? "Run order open and open the one-time URL to establish the local session."
            : errorText(workItemsQuery.error)
        }
        action={<WorkbenchAction label="Retry" onClick={() => void workItemsQuery.refetch()} />}
      />
    ) : (
      main
    );

  return (
    <Theme theme={neutralTheme} mode={themePreference}>
      <WorkbenchAppShell toolbar={toolbar} destination={destination} />

      <WorkbenchTaskPanel
        open={createOpen}
        onOpenChange={(open) => {
          if (!open && (creationNeedsRecovery || create.isPending || recoverCreation.isPending)) return;
          setCreateOpen(open);
          if (!open) {
            resetCreate();
            create.reset();
            setCreationRecoveryFeedback(null);
          }
        }}
        title={derivedFromWorkItemId === null ? "Create work item" : "Create linked remediation"}
        onSubmit={(event) => {
          event.preventDefault();
          if (
            projectId.length > 0 &&
            schemaId !== "" &&
            title.trim().length > 0 &&
            !create.isPending &&
            !creationNeedsRecovery &&
            !recoverCreation.isPending
          ) {
            setCreationRecoveryFeedback(null);
            create.mutate({
              projectId,
              schemaId,
              title: title.trim(),
              concernIds,
              ...(derivedFromWorkItemId === null ? {} : { derivedFromWorkItemId }),
            });
          }
        }}
        body={
          <Suspense fallback={<WorkbenchEmptyState compact title="Loading creation controls…" />}>
            <CreateWorkItem
              projects={projectsQuery.data ?? []}
              schemas={schemasQuery.data ?? []}
              projectId={projectId}
              schemaId={schemaId}
              title={title}
              concernIds={concernIds}
              availableConcernIds={availableConcernIds}
              derivedFromWorkItem={derivedFromWorkItem}
              onProjectChange={setProjectId}
              onSchemaChange={setSchemaId}
              onTitleChange={setTitle}
              onConcernIdsChange={setConcernIds}
            />
          </Suspense>
        }
        feedback={
          create.error ? (
            <WorkbenchNotice
              tone="danger"
              title={creationNeedsRecovery ? "Creation settlement is unresolved" : "Work item could not be created"}
              description={errorText(recoverCreation.error ?? create.error)}
              action={
                creationNeedsRecovery ? (
                  <WorkbenchAction
                    label="Reconcile submitted project"
                    loading={recoverCreation.isPending}
                    disabled={recoverCreation.isPending || create.variables === undefined}
                    onClick={() => {
                      if (create.variables !== undefined) recoverCreation.mutate(create.variables);
                    }}
                  />
                ) : undefined
              }
            />
          ) : creationRecoveryFeedback !== null ? (
            <WorkbenchNotice tone="warning" title="Creation reconciliation" description={creationRecoveryFeedback} />
          ) : undefined
        }
        footer={
          <>
            <WorkbenchAction
              label="Cancel"
              disabled={create.isPending || creationNeedsRecovery || recoverCreation.isPending}
              onClick={() => {
                setCreateOpen(false);
                resetCreate();
                create.reset();
                setCreationRecoveryFeedback(null);
              }}
            />
            <WorkbenchAction
              type="submit"
              label={derivedFromWorkItemId === null ? "Create work item" : "Create linked remediation"}
              tone="primary"
              loading={create.isPending}
              disabled={
                projectId.length === 0 ||
                schemaId === "" ||
                title.trim().length === 0 ||
                create.isPending ||
                creationNeedsRecovery ||
                recoverCreation.isPending
              }
            />
          </>
        }
      />

      <WorkbenchConfirmation
        kind="destructive"
        open={pendingDestination !== undefined}
        onOpenChange={(open) => {
          if (!open) setPendingDestination(undefined);
        }}
        title={contextStep === "AWAITING_ACCEPTANCE" ? "Discard unsaved review form?" : "Discard unsaved Markdown?"}
        description={
          "Opening " +
          pendingDestinationLabel +
          " would discard the current unsaved " +
          (contextStep === "AWAITING_ACCEPTANCE" ? "review form." : "Markdown buffer.")
        }
        confirmLabel="Discard unsaved changes"
        pending={false}
        onConfirm={() => {
          if (workspacePending.current) return;
          const next = pendingDestination;
          setPendingDestination(undefined);
          if (next === undefined) return;
          if (next.historyIndex === undefined) commitDestination(next.destination);
          else {
            approvedHistoryIndex.current = next.historyIndex;
            window.history.go(next.historyIndex - historyIndex.current);
          }
        }}
      />
    </Theme>
  );
};
