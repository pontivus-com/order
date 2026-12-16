import { Selector } from "@astryxdesign/core/Selector";
import { useIsFetching, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { exactProjectSettings } from "../../src/core/agent-instructions.ts";
import {
  type AbsoluteDirectoryPath,
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  type OpenCodeModelRef,
  type ProjectId,
  type ProjectWorkflowSettings,
  type Sha256,
} from "../../src/core/contracts.ts";
import { invalidateInstructions, saveConfiguration } from "./AgentInstructionsSettings.tsx";
import type { ProjectInstructionState } from "./http.ts";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchForm } from "./primitives/WorkbenchForm.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { WorkbenchSectionHeader } from "./primitives/WorkbenchSectionHeader.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { exactInstalledProject } from "./settings-queries.ts";

const errorTextOf = (value: unknown): string => (value instanceof Error ? value.message : String(value));

const modelKey = (model: OpenCodeModelRef): string => `${model.providerID}/${model.id}`;

/**
 * S-05/b: the default model belongs to one exact registered READY Project and
 * is edited through the Project's v3 instruction row with the instruction
 * Settings SHA. The route supplies the identity; there is no Project picker,
 * no global model writer and no OrderConfig mutation here.
 */
export type ModelRuntimeSettingsProps = Readonly<{
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath;
  onDirtyChange?: (dirty: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
}>;

const rowFor = (
  config: AgentInstructionsConfigV3,
  projectId: ProjectId,
  repositoryRoot: AbsoluteDirectoryPath,
): ProjectWorkflowSettings | null => {
  try {
    return exactProjectSettings(config, projectId, repositoryRoot);
  } catch {
    // A reused ProjectId at a different root never resolves to a Project row.
    return null;
  }
};

const emptyRow = (projectId: ProjectId, repositoryRoot: AbsoluteDirectoryPath): ProjectWorkflowSettings => ({
  projectId,
  repositoryRoot,
  defaultModel: null,
  assignmentOverrides: [],
  assignmentModels: [],
  promptOverrides: [],
  skillOverrides: [],
});

export const ModelRuntimeSettings = ({
  projectId,
  repositoryRoot,
  onDirtyChange,
  onPendingChange,
}: ModelRuntimeSettingsProps) => {
  const queryClient = useQueryClient();
  // These read-only observations own provider controls while in flight. The
  // daemon refuses a simultaneous Settings write before it can check the SHA.
  const readinessReads = useIsFetching({ queryKey: workbenchQueryKeys.settingsReadiness });
  const accountReads = useIsFetching({ queryKey: workbenchQueryKeys.openCodeAccountState });
  const stateQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsAgentInstructionsProject(projectId, repositoryRoot),
    queryFn: () => api.getProjectAgentInstructionsState(projectId, repositoryRoot),
  });
  const configQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsConfig,
    queryFn: api.getOrderConfigV5State,
  });
  const repositoriesQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsRepositories,
    queryFn: api.getConnectedRepositories,
  });
  const modelsQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsModels,
    queryFn: api.getAvailableOpenCodeModels,
  });

  const state: ProjectInstructionState | null = stateQuery.data ?? null;
  const config = state?.configuration ?? null;
  const projectRow = config === null ? null : rowFor(config, projectId, repositoryRoot);
  const configured = projectRow?.defaultModel ?? null;
  const availableModels = modelsQuery.data ?? [];
  const configuredKey = configured === null ? "" : modelKey(configured);
  const configuredAvailable = configured === null || availableModels.some((model) => modelKey(model) === configuredKey);
  const modelOptions = [
    { value: "", label: "No Project default configured" },
    ...(configured !== null && !configuredAvailable
      ? [
          {
            value: configuredKey,
            label: `${configured.providerID}/${configured.id}`,
          },
        ]
      : []),
    ...availableModels.map((model) => ({
      value: modelKey(model),
      label: `${model.providerID}/${model.id}`,
    })),
  ];

  // The exact ProjectId + canonical-root fence is checked before editing and
  // again before Save. An ATTENTION, disconnected or reused-id registration is
  // read-only recovery, never a first-option or global fallback. The strict v5
  // client already parsed the daemon state; a failed parse is a query error,
  // not unloaded configuration.
  const installed =
    configQuery.data === undefined || repositoriesQuery.data === undefined
      ? null
      : exactInstalledProject(configQuery.data.config, repositoriesQuery.data, projectId, repositoryRoot);
  const exactProject = installed?.status === "READY" ? installed : null;
  const editable =
    exactProject !== null &&
    config !== null &&
    !stateQuery.isError &&
    !repositoriesQuery.isError &&
    !configQuery.isError;

  const [selection, setSelection] = useState("");
  const [loadedSha, setLoadedSha] = useState<Sha256 | null>(null);
  const [loadedSelection, setLoadedSelection] = useState("");
  const [conflict, setConflict] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reloading, setReloading] = useState(false);

  const updateModel = useMutation({
    mutationFn: async () => {
      if (
        config === null ||
        exactProject === null ||
        loadedSha === null ||
        conflict ||
        uncertain ||
        reloading ||
        state === null ||
        state.sha256 !== loadedSha
      ) {
        throw new TypeError("the exact Project configuration changed; reload before saving");
      }
      const model = availableModels.find((candidate) => modelKey(candidate) === selection);
      if (model === undefined && selection !== "") throw new TypeError("select an available model");
      const next = AgentInstructionsConfigV3Schema.parse({
        ...config,
        projectSettings: [
          ...config.projectSettings.filter(
            (row) => !(row.projectId === projectId && row.repositoryRoot === repositoryRoot),
          ),
          { ...(projectRow ?? emptyRow(projectId, repositoryRoot)), defaultModel: model ?? null },
        ],
      });
      return await saveConfiguration(queryClient, next, loadedSha, () => setUncertain(true));
    },
    onSuccess: async (result) => {
      if (result.tag === "STALE") {
        setConflict(true);
        return;
      }
      // The whole-document PUT response is not the Project-scoped readiness
      // observation. Re-read that exact Project/root before advancing its local
      // edit baseline; otherwise the former SHA can rebase a successful Save.
      const observed = await stateQuery.refetch();
      const row = observed.isSuccess ? rowFor(observed.data.configuration, projectId, repositoryRoot) : null;
      const actual = row?.defaultModel ?? null;
      if (
        !observed.isSuccess ||
        observed.data.sha256 !== result.sha256 ||
        (actual === null ? "" : modelKey(actual)) !== selection
      ) {
        setUncertain(true);
        return;
      }
      setLoadedSelection(selection);
      setSelection(selection);
      setLoadedSha(result.sha256);
      setConflict(false);
      setUncertain(false);
      setSaved(true);
      invalidateInstructions(queryClient);
    },
    onError: (error) => {
      if (api.isCurrentStateConflict(error)) {
        setConflict(true);
        void stateQuery.refetch();
      }
    },
  });

  useEffect(() => {
    // A successful whole-document PUT can precede the Project-specific GET.
    // Do not interpret that in-flight reconciliation as a competing edit.
    if (state === null || updateModel.isPending) return;
    if (loadedSha === null) {
      setLoadedSelection(configuredKey);
      setSelection(configuredKey);
      setLoadedSha(state.sha256);
      return;
    }
    if (state.sha256 === loadedSha) return;
    if (selection !== loadedSelection || conflict) {
      // An observation must never silently rebase a dirty selection.
      setConflict(true);
      return;
    }
    setLoadedSelection(configuredKey);
    setSelection(configuredKey);
    setLoadedSha(state.sha256);
  }, [state, configuredKey, loadedSha, loadedSelection, selection, conflict, updateModel.isPending]);

  const observing = readinessReads > 0 || accountReads > 0 || modelsQuery.isFetching;
  const dirty = editable && (selection !== configuredKey || conflict);
  useEffect(() => {
    onDirtyChange?.(dirty || updateModel.isPending || reloading || uncertain || conflict);
    return () => onDirtyChange?.(false);
  }, [dirty, updateModel.isPending, reloading, uncertain, conflict, onDirtyChange]);
  useEffect(() => {
    onPendingChange?.(updateModel.isPending || reloading);
  }, [updateModel.isPending, reloading, onPendingChange]);

  const reloadCurrentConfiguration = async (): Promise<void> => {
    if (updateModel.isPending || reloading) return;
    setReloading(true);
    try {
      // A conflict or unconfirmed write cannot be cleared from cached data.
      // Reobserve both registration and exact Project/root instructions.
      const [observed, currentConfig, repositories] = await Promise.all([
        stateQuery.refetch(),
        configQuery.refetch(),
        repositoriesQuery.refetch(),
      ]);
      if (
        !observed.isSuccess ||
        !currentConfig.isSuccess ||
        !repositories.isSuccess ||
        exactInstalledProject(currentConfig.data.config, repositories.data, projectId, repositoryRoot)?.status !==
          "READY"
      ) {
        setUncertain(true);
        return;
      }
      const current = rowFor(observed.data.configuration, projectId, repositoryRoot);
      const selectionKey =
        current?.defaultModel === null || current?.defaultModel === undefined ? "" : modelKey(current.defaultModel);
      setLoadedSelection(selectionKey);
      setSelection(selectionKey);
      setLoadedSha(observed.data.sha256);
      setConflict(false);
      setUncertain(false);
      setSaved(false);
      updateModel.reset();
    } finally {
      setReloading(false);
    }
  };

  const missingModels = state?.modelReadiness?.assignments.filter((row) => row.origin === "MISSING") ?? [];

  return (
    <section className="order-settings-pane" data-testid="settings-model">
      <WorkbenchSectionHeader
        title="Model & runtime"
        description={`Default model for Project ${projectId} at its canonical Git root.`}
        action={saved && !dirty ? <WorkbenchStatus tone="success" label="Project default saved" /> : undefined}
      />
      {exactProject === null ? (
        <WorkbenchNotice
          tone="warning"
          title="Project default is read-only"
          description={
            installed === null
              ? "This is not an exact registered Project at the canonical Git root. Recover repository registration in Installation Settings → Repositories; no global or reused-id default is substituted."
              : `Read-only · ${installed.status}. Only an exact registered READY Project can edit its default model.`
          }
        />
      ) : null}
      {configQuery.isError ? (
        <WorkbenchNotice
          tone="danger"
          title="Project configuration unavailable"
          description={errorTextOf(configQuery.error)}
          action={
            <WorkbenchAction
              label="Retry project configuration"
              onClick={() => {
                void configQuery.refetch();
              }}
            />
          }
        />
      ) : null}
      {stateQuery.isError ? (
        <WorkbenchNotice
          tone="danger"
          title="Project instructions unavailable"
          description={errorTextOf(stateQuery.error)}
          action={
            <WorkbenchAction
              label="Retry project instructions"
              onClick={() => {
                void stateQuery.refetch();
              }}
            />
          }
        />
      ) : null}
      {conflict || uncertain ? (
        <WorkbenchNotice
          tone="danger"
          title={uncertain ? "Configuration write not confirmed" : "Project configuration changed while editing"}
          description="Your selection was retained and was not rebased. Reload the current configuration before saving."
          action={
            <WorkbenchAction
              label="Reload project configuration"
              loading={reloading}
              disabled={reloading}
              onClick={() => {
                void reloadCurrentConfiguration();
              }}
            />
          }
        />
      ) : null}
      {stateQuery.isPending ? <WorkbenchState kind="loading" title="Loading Project configuration…" /> : null}
      {modelsQuery.isPending ? <WorkbenchState kind="loading" title="Loading available models…" /> : null}
      {dirty && observing ? <WorkbenchState kind="loading" title="Checking provider before saving…" /> : null}
      {modelsQuery.error ? (
        <WorkbenchNotice
          tone="danger"
          title="Available models could not be loaded"
          description={errorTextOf(modelsQuery.error)}
          action={
            <WorkbenchAction
              label="Retry available models"
              onClick={() => {
                void modelsQuery.refetch();
              }}
            />
          }
        />
      ) : null}
      {editable &&
      configured !== null &&
      !configuredAvailable &&
      !modelsQuery.isPending &&
      modelsQuery.error == null ? (
        <WorkbenchNotice
          tone="warning"
          title="Configured Project default is unavailable"
          description={`${configured.providerID}/${configured.id} is not currently available. Assignments with an explicit Project model keep their own selection and are not substituted.`}
        />
      ) : null}
      {missingModels.length > 0 ? (
        <WorkbenchNotice
          tone="warning"
          title="Project assignments need a model"
          description={`${missingModels.length} assignment${missingModels.length === 1 ? "" : "s"} has no effective model for this Project. Configure the default here or an explicit model in Workflows.`}
        />
      ) : null}
      <WorkbenchSection
        content={
          <div className="order-settings-bounded-task">
            <WorkbenchForm
              content={
                <Selector
                  label="Project default model"
                  options={modelOptions}
                  value={selection}
                  isDisabled={!editable || updateModel.isPending || reloading}
                  onChange={(value) => {
                    if (editable && !updateModel.isPending) setSelection(value);
                  }}
                />
              }
              actions={
                <>
                  <WorkbenchAction
                    label="Discard changes"
                    tone="secondary"
                    disabled={updateModel.isPending || reloading || !dirty}
                    onClick={() => {
                      reloadCurrentConfiguration();
                    }}
                  />
                  <WorkbenchAction
                    label="Save model"
                    tone="primary"
                    loading={updateModel.isPending}
                    disabled={
                      updateModel.isPending ||
                      reloading ||
                      !editable ||
                      observing ||
                      modelsQuery.isError ||
                      (selection !== "" && !availableModels.some((model) => modelKey(model) === selection)) ||
                      selection === configuredKey ||
                      conflict ||
                      uncertain ||
                      state === null ||
                      loadedSha === null ||
                      state.sha256 !== loadedSha
                    }
                    onClick={() => updateModel.mutate()}
                  />
                </>
              }
              feedback={
                updateModel.error ? (
                  <WorkbenchNotice
                    tone="danger"
                    title="Project model update failed"
                    description={errorTextOf(updateModel.error)}
                  />
                ) : undefined
              }
            />
          </div>
        }
      />
    </section>
  );
};
