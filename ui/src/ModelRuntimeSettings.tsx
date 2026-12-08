import { Selector } from "@astryxdesign/core/Selector";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { OpenCodeModelRef, Sha256 } from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchForm } from "./primitives/WorkbenchForm.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { WorkbenchSectionHeader } from "./primitives/WorkbenchSectionHeader.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { invalidateSettings } from "./settings-queries.ts";

const errorText = (value: unknown): string => (value instanceof Error ? value.message : String(value));

const modelKey = (model: OpenCodeModelRef): string => `${model.providerID}/${model.id}`;

export const ModelRuntimeSettings = ({ onDirtyChange }: Readonly<{ onDirtyChange?: (dirty: boolean) => void }>) => {
  const queryClient = useQueryClient();
  const configQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsConfig,
    queryFn: api.getOrderConfigState,
  });
  const modelsQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsModels,
    queryFn: api.getAvailableOpenCodeModels,
  });
  const configured = configQuery.data?.config.model ?? null;
  const availableModels = modelsQuery.data ?? [];
  const configuredKey = configured === null ? "" : modelKey(configured);
  const configuredAvailable = configured === null || availableModels.some((model) => modelKey(model) === configuredKey);
  const modelOptions = [
    { value: "", label: "No model configured" },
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
  const [selection, setSelection] = useState("");
  const [loadedConfigSha, setLoadedConfigSha] = useState<Sha256 | null>(null);
  const [configurationConflict, setConfigurationConflict] = useState(false);
  const [saved, setSaved] = useState(false);
  const loadedSelection = useRef("");

  useEffect(() => {
    const config = configQuery.data;
    if (config === undefined) return;
    if (loadedConfigSha === null) {
      loadedSelection.current = configuredKey;
      setSelection(configuredKey);
      setLoadedConfigSha(config.sha256);
      return;
    }
    if (config.sha256 === loadedConfigSha) return;
    if (selection !== loadedSelection.current || configurationConflict) {
      // A refresh must never silently rebase a dirty selection. Keep the
      // operator's buffer and require an explicit reload/discard decision.
      setConfigurationConflict(true);
      return;
    }
    loadedSelection.current = configuredKey;
    setSelection(configuredKey);
    setLoadedConfigSha(config.sha256);
  }, [configQuery.data, configuredKey, configurationConflict, loadedConfigSha, selection]);

  const dirty = selection !== configuredKey || configurationConflict;
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  const reloadCurrentConfiguration = (): void => {
    const config = configQuery.data;
    if (config === undefined) return;
    loadedSelection.current = configuredKey;
    setSelection(configuredKey);
    setLoadedConfigSha(config.sha256);
    setConfigurationConflict(false);
    setSaved(false);
    updateModel.reset();
  };

  const discardSelection = (): void => {
    reloadCurrentConfiguration();
  };

  const updateModel = useMutation({
    mutationFn: () => {
      const config = configQuery.data;
      const model = (modelsQuery.data ?? []).find((candidate) => modelKey(candidate) === selection);
      if (
        config === undefined ||
        model === undefined ||
        loadedConfigSha === null ||
        configurationConflict ||
        config.sha256 !== loadedConfigSha
      ) {
        throw new TypeError("select an available model");
      }
      return api.updateConfiguredModel({
        expectedConfigSha256: loadedConfigSha,
        model,
      });
    },
    onSuccess: async (state) => {
      const key = state.config.model === null ? "" : modelKey(state.config.model);
      loadedSelection.current = key;
      setSelection(key);
      setLoadedConfigSha(state.sha256);
      setConfigurationConflict(false);
      setSaved(true);
      queryClient.setQueryData(workbenchQueryKeys.settingsConfig, state);
      await invalidateSettings(queryClient);
    },
    onError: (error) => {
      if (api.isCurrentStateConflict(error)) {
        setConfigurationConflict(true);
        void configQuery.refetch();
      }
    },
  });

  return (
    <section className="order-settings-pane" data-testid="settings-model">
      <WorkbenchSectionHeader
        title="Model & runtime"
        description="Select the OpenCode model Order will use for productive agent work."
        action={saved && !dirty ? <WorkbenchStatus tone="success" label="Model saved" /> : undefined}
      />
      {configQuery.isError ? (
        <WorkbenchNotice
          tone="danger"
          title="Configuration unavailable"
          description={errorText(configQuery.error)}
          action={
            <WorkbenchAction
              label="Retry configuration"
              onClick={() => {
                void configQuery.refetch();
              }}
            />
          }
        />
      ) : null}
      {configurationConflict ? (
        <WorkbenchNotice
          tone="danger"
          title="Configuration changed while editing"
          description="The current default changed after this selection was loaded. Your selection was retained and was not rebased. Reload the current configuration before saving."
          action={<WorkbenchAction label="Reload current configuration" onClick={reloadCurrentConfiguration} />}
        />
      ) : null}
      {modelsQuery.isPending ? <WorkbenchState kind="loading" title="Loading available models…" /> : null}
      {modelsQuery.error ? (
        <WorkbenchNotice
          tone="danger"
          title="Available models could not be loaded"
          description={errorText(modelsQuery.error)}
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
      {!modelsQuery.isPending && modelsQuery.error == null && configured !== null && !configuredAvailable ? (
        <WorkbenchNotice
          tone="warning"
          title="Configured default is unavailable"
          description={
            configured.providerID +
            "/" +
            configured.id +
            " is not currently available. This is a bootstrap/default blocker for work that inherits the default; assignments with an explicit model keep their own selection and are not substituted. Select an available model here only to repair the centralized default."
          }
        />
      ) : null}
      {configured === null ? (
        <WorkbenchNotice
          tone="info"
          title="No centralized default configured"
          description="Assignments with explicit model selections can still be used. Configure a default to enable inherited assignments and installation readiness."
        />
      ) : null}
      <WorkbenchSection
        content={
          <div className="order-settings-bounded-task">
            <WorkbenchForm
              content={
                <Selector
                  label="Configured model"
                  options={modelOptions}
                  value={selection}
                  onChange={(value) => {
                    if (!updateModel.isPending) setSelection(value);
                  }}
                />
              }
              actions={
                <>
                  <WorkbenchAction
                    label="Discard changes"
                    tone="secondary"
                    disabled={updateModel.isPending || !dirty}
                    onClick={discardSelection}
                  />
                  <WorkbenchAction
                    label="Save model"
                    tone="primary"
                    loading={updateModel.isPending}
                    disabled={
                      updateModel.isPending ||
                      configQuery.data === undefined ||
                      modelsQuery.isError ||
                      !availableModels.some((model) => modelKey(model) === selection) ||
                      selection === configuredKey ||
                      configurationConflict ||
                      loadedConfigSha === null ||
                      configQuery.data?.sha256 !== loadedConfigSha
                    }
                    onClick={() => updateModel.mutate()}
                  />
                </>
              }
              feedback={
                updateModel.error ? (
                  <WorkbenchNotice
                    tone="danger"
                    title="Model update failed"
                    description={errorText(updateModel.error)}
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
