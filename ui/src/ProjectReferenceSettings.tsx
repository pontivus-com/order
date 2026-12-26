import { TextArea } from "@astryxdesign/core/TextArea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { AbsoluteDirectoryPath, ProjectId } from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchForm } from "./primitives/WorkbenchForm.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { exactInstalledProject, invalidateSettings } from "./settings-queries.ts";

const errorText = (value: unknown): string => (value instanceof Error ? value.message : String(value));

/**
 * S-05/c: the STAGE reference editor moved out of the repository-custody page.
 * It is composed by S-05/b only under one exact registered READY Project; the
 * ProjectId and canonical Git root are supplied by that caller, never chosen
 * here. There is no second Project registry and no editor-local Project picker.
 */
export type ProjectReferenceSettingsProps = Readonly<{
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath;
  onDirtyChange?: (dirty: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
}>;

export const ProjectReferenceSettings = ({
  projectId,
  repositoryRoot,
  onDirtyChange,
  onPendingChange,
}: ProjectReferenceSettingsProps) => {
  const queryClient = useQueryClient();
  const [referenceRootsText, setReferenceRootsText] = useState("");
  const [referenceBase, setReferenceBase] = useState<Readonly<{ sha256: string; text: string }> | null>(null);
  const [referenceConflict, setReferenceConflict] = useState(false);
  const [reloading, setReloading] = useState(false);

  const configQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsConfig,
    queryFn: api.getOrderConfigV5State,
  });
  const repositoriesQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsRepositories,
    queryFn: api.getConnectedRepositories,
  });

  // The exact ProjectId + canonical-root fence is the sole S-05/a installed
  // Project view. A reused id at another root, an ATTENTION registration or a
  // disconnected repository resolves to null/unready and stays read-only.
  // The strict v5 client already parsed the daemon state; a failed parse is a
  // query error (shown below), never silently treated as unloaded configuration.
  const config = configQuery.data ?? null;
  const installed =
    config === null || repositoriesQuery.data === undefined
      ? null
      : exactInstalledProject(config.config, repositoriesQuery.data, projectId, repositoryRoot);
  const exactProject = installed !== null && installed.status === "READY" ? installed : null;

  const referenceDirty = referenceBase !== null && referenceRootsText !== referenceBase.text;
  const referenceStale = referenceBase !== null && config !== null && config.sha256 !== referenceBase.sha256;

  useEffect(() => {
    const currentState = configQuery.data;
    if (currentState === undefined || repositoriesQuery.data === undefined) return;
    const exact = exactInstalledProject(currentState.config, repositoriesQuery.data, projectId, repositoryRoot);
    if (exact === null || exact.status !== "READY" || currentState.sha256 === referenceBase?.sha256) return;
    if (referenceDirty || referenceConflict) {
      setReferenceConflict(true);
      return;
    }
    const current = currentState.config.projectReferences.find(
      (row) => row.projectId === projectId && row.repositoryRoot === repositoryRoot,
    );
    const text = (current?.referenceRoots ?? []).join("\n");
    setReferenceBase({ sha256: currentState.sha256, text });
    setReferenceRootsText(text);
  }, [
    configQuery.data,
    repositoriesQuery.data,
    projectId,
    repositoryRoot,
    referenceBase?.sha256,
    referenceDirty,
    referenceConflict,
  ]);

  const editable = exactProject !== null;
  useEffect(() => {
    onDirtyChange?.(referenceConflict || (editable && referenceDirty));
    return () => onDirtyChange?.(false);
  }, [editable, referenceDirty, referenceConflict, onDirtyChange]);

  const saveReferences = useMutation({
    mutationFn: () => {
      if (
        exactProject === null ||
        config === null ||
        referenceBase === null ||
        referenceConflict ||
        config.sha256 !== referenceBase.sha256
      ) {
        throw new TypeError("Project reference grant changed; reload before saving");
      }
      return api.saveProjectReferences({
        projectId: exactProject.projectId,
        repositoryRoot: exactProject.repositoryRoot,
        referenceRoots: referenceRootsText
          .split("\n")
          .map((value) => value.trim())
          .filter((value) => value.length > 0),
        expectedConfigSha256: referenceBase.sha256,
      });
    },
    onMutate: () => onPendingChange?.(true),
    onSettled: () => onPendingChange?.(false),
    onError: (error) => {
      if (api.isCurrentStateConflict(error)) setReferenceConflict(true);
    },
    onSuccess: async (state) => {
      const current = state.config.projectReferences.find(
        (row) => row.projectId === projectId && row.repositoryRoot === repositoryRoot,
      );
      const text = (current?.referenceRoots ?? []).join("\n");
      setReferenceBase({ sha256: state.sha256, text });
      setReferenceRootsText(text);
      setReferenceConflict(false);
      queryClient.setQueryData(workbenchQueryKeys.settingsConfig, state);
      await invalidateSettings(queryClient);
    },
  });

  const reloadReferenceRoots = async (): Promise<void> => {
    if (saveReferences.isPending || reloading) return;
    setReloading(true);
    onPendingChange?.(true);
    try {
      const [observed, repositories] = await Promise.all([configQuery.refetch(), repositoriesQuery.refetch()]);
      if (
        !observed.isSuccess ||
        !repositories.isSuccess ||
        exactInstalledProject(observed.data.config, repositories.data, projectId, repositoryRoot)?.status !== "READY"
      ) {
        // Do not discard an unsaved draft when authoritative readback fails.
        setReferenceConflict(true);
        return;
      }
      const current = observed.data.config.projectReferences.find(
        (row) => row.projectId === projectId && row.repositoryRoot === repositoryRoot,
      );
      const text = (current?.referenceRoots ?? []).join("\n");
      setReferenceBase({ sha256: observed.data.sha256, text });
      setReferenceRootsText(text);
      setReferenceConflict(false);
      saveReferences.reset();
    } finally {
      setReloading(false);
      onPendingChange?.(false);
    }
  };

  if (configQuery.isError || repositoriesQuery.isError) {
    return (
      <WorkbenchSection
        title="STAGE reference roots"
        content={
          <WorkbenchNotice
            tone="danger"
            title="Project configuration unavailable"
            description={errorText(configQuery.error ?? repositoriesQuery.error)}
            action={
              <WorkbenchAction
                label="Retry project configuration"
                onClick={() => {
                  void configQuery.refetch();
                  void repositoriesQuery.refetch();
                }}
              />
            }
          />
        }
      />
    );
  }

  if (configQuery.isPending || repositoriesQuery.isPending) {
    return <WorkbenchState kind="loading" title="Checking Project configuration…" />;
  }

  if (exactProject === null) {
    return (
      <WorkbenchSection
        title="STAGE reference roots"
        description="Read-only recovery: reference grants belong to one exact registered READY Project."
        content={
          <>
            <WorkbenchFacts
              items={[
                { id: "project", label: "Project", value: <code>{projectId}</code> },
                { id: "root", label: "Exact Git root", value: <code>{repositoryRoot}</code> },
                {
                  id: "state",
                  label: "Registration",
                  value:
                    installed === null
                      ? "Not an exact registered Project at this root"
                      : `Read-only · ${installed.status}`,
                },
              ]}
            />
            <WorkbenchNotice
              tone="warning"
              title="Reference grant is read-only"
              description="This Project is not an exact READY registration at the canonical Git root. Recover repository registration in Installation Settings → Repositories; no global or first-option reference root is substituted."
            />
          </>
        }
      />
    );
  }

  return (
    <WorkbenchSection
      title="STAGE reference roots"
      description="Read-only context sources for this Project's productive stages. These never become target repositories."
      content={
        <WorkbenchForm
          content={
            <TextArea
              label="Reference roots"
              description="One absolute read-only reference root per line."
              rows={4}
              value={referenceRootsText}
              onChange={(value) => {
                if (!saveReferences.isPending && !reloading) setReferenceRootsText(value);
              }}
              width="100%"
            />
          }
          actions={
            <WorkbenchAction
              label="Save reference roots"
              tone="primary"
              loading={saveReferences.isPending}
              disabled={
                saveReferences.isPending ||
                reloading ||
                !referenceDirty ||
                referenceConflict ||
                referenceStale ||
                referenceBase === null
              }
              onClick={() => saveReferences.mutate()}
            />
          }
          feedback={
            referenceConflict || (referenceDirty && referenceStale) ? (
              <WorkbenchNotice
                tone="danger"
                title="Reference roots changed while editing"
                description="Your draft was retained. Reload the current configuration before saving."
                action={
                  <WorkbenchAction
                    label="Reload reference roots"
                    loading={reloading}
                    disabled={reloading}
                    onClick={() => {
                      void reloadReferenceRoots();
                    }}
                  />
                }
              />
            ) : saveReferences.error ? (
              <WorkbenchNotice
                tone="danger"
                title="Reference roots could not be saved"
                description={errorText(saveReferences.error)}
              />
            ) : undefined
          }
        />
      }
    />
  );
};
