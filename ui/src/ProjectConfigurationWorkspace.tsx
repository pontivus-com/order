import { Link } from "@astryxdesign/core/Link";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { AbsoluteDirectoryPath, ProjectId } from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { ModelRuntimeSettings } from "./ModelRuntimeSettings.tsx";
import { ProjectReferenceSettings } from "./ProjectReferenceSettings.tsx";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { WorkbenchSectionHeader } from "./primitives/WorkbenchSectionHeader.tsx";
import { WorkbenchSettingsLayout } from "./primitives/WorkbenchSettingsLayout.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchUtilityLink } from "./primitives/WorkbenchUtilityLink.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { SettingsDiagnostics } from "./SettingsDiagnostics.tsx";
import {
  exactInstalledProject,
  installationSettingsPath,
  PROJECT_CONFIGURATION_SECTIONS,
  type ProjectConfigurationSection,
  projectConfigurationPath,
} from "./settings-queries.ts";
import { WorkflowsSettings } from "./WorkflowsSettings.tsx";
import {
  installationReadinessBlockerText,
  type ProjectRecoveryTarget,
  projectReadinessBlockers,
  readinessRecoveryDestination,
} from "./workbench-presentation.ts";

const errorText = (value: unknown): string => (value instanceof Error ? value.message : String(value));

const sectionLabels: Readonly<Record<ProjectConfigurationSection, string>> = {
  models: "Models",
  workflows: "Workflows",
  references: "References",
};

const ProjectConfigurationNavigation = ({
  section,
  onNavigate,
  hrefForSection,
}: Readonly<{
  section: ProjectConfigurationSection;
  onNavigate: (section: ProjectConfigurationSection) => void;
  hrefForSection: (section: ProjectConfigurationSection) => string;
}>) => (
  <nav className="order-settings-nav" aria-label="Project configuration sections">
    {PROJECT_CONFIGURATION_SECTIONS.map((id) => (
      <div key={id} className="order-settings-nav-item" aria-current={section === id ? "page" : undefined}>
        <WorkbenchUtilityLink
          label={sectionLabels[id]}
          href={hrefForSection(id)}
          onNavigate={(event) => {
            event.preventDefault();
            onNavigate(id);
          }}
        />
      </div>
    ))}
  </nav>
);

/**
 * S-05/b: the separate Project configuration destination. The exact ProjectId
 * and canonical Git root are supplied by the route owner (S-05/d); this
 * workspace never renders a Project picker and never guesses a first option.
 * An unknown, ATTENTION, disconnected or reused-id registration is read-only
 * recovery, not an editor capable of Save.
 */
export type ProjectConfigurationWorkspaceProps = Readonly<{
  section: ProjectConfigurationSection;
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath;
  onNavigate: (section: ProjectConfigurationSection) => void;
  hrefForSection: (section: ProjectConfigurationSection) => string;
  onDirtyChange?: (dirty: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
}>;

export const ProjectConfigurationWorkspace = ({
  section,
  projectId,
  repositoryRoot,
  onNavigate,
  hrefForSection,
  onDirtyChange,
  onPendingChange,
}: ProjectConfigurationWorkspaceProps) => {
  const pendingRef = useRef(false);
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const changePending = (pending: boolean): void => {
    pendingRef.current = pending;
    onPendingChange?.(pending);
  };
  const navigate = (destination: ProjectConfigurationSection): void => {
    if (!pendingRef.current) onNavigate(destination);
  };

  const configQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsConfig,
    queryFn: api.getOrderConfigV5State,
  });
  const repositoriesQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsRepositories,
    queryFn: api.getConnectedRepositories,
  });
  const readinessQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsReadiness,
    queryFn: api.getInstallationReadiness,
  });
  // One shared instruction read keeps the exact-Project readiness projection in
  // the same cache identity the editors and diagnostics consume.
  const instructionsQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsAgentInstructionsProject(projectId, repositoryRoot),
    queryFn: () => api.getProjectAgentInstructionsState(projectId, repositoryRoot),
  });

  useEffect(() => {
    setDiagnosticsOpen(false);
    setSelectedSubject(null);
  }, [section, projectId, repositoryRoot]);

  const target: ProjectRecoveryTarget = { projectId, repositoryRoot };
  // The strict v5 client already parsed the daemon state; the editor
  // sub-components recheck the same exact registration before every
  // instruction/reference Save. A failed parse is a query error, never an
  // unloaded configuration that silently disables editing.
  const exactProject =
    configQuery.data === undefined || repositoriesQuery.data === undefined
      ? null
      : exactInstalledProject(configQuery.data.config, repositoriesQuery.data, projectId, repositoryRoot);
  const editable = exactProject?.status === "READY";

  const recovery = projectReadinessBlockers(readinessQuery.data, target).map((blocker) => ({
    blocker,
    destination: readinessRecoveryDestination(blocker, target),
  }));
  const readiness = readinessQuery.isError ? (
    <WorkbenchNotice tone="danger" title="Readiness unavailable" description={errorText(readinessQuery.error)} />
  ) : readinessQuery.isPending ? (
    <WorkbenchState kind="loading" title="Checking installation readiness…" />
  ) : recovery.length > 0 ? (
    <WorkbenchNotice
      tone="warning"
      title="Setup requires attention"
      description={
        <span>
          {recovery.map(({ blocker, destination }, index) => {
            const href =
              destination.owner === "PROJECT"
                ? projectConfigurationPath(destination.section, projectId)
                : installationSettingsPath(destination.section);
            return (
              <span key={blocker}>
                {index > 0 ? " · " : ""}
                <Link
                  href={href}
                  isStandalone
                  onClick={
                    destination.owner === "PROJECT"
                      ? (event) => {
                          event.preventDefault();
                          navigate(destination.section);
                        }
                      : undefined
                  }
                >
                  {installationReadinessBlockerText(blocker)}
                </Link>
              </span>
            );
          })}
        </span>
      }
    />
  ) : null;

  const content = !editable ? (
    <WorkbenchNotice
      tone="warning"
      title="Project configuration is read-only"
      description={
        exactProject === null
          ? "This is not an exact registered Project at the canonical Git root. Recover repository registration in Installation Settings → Repositories; a reused ProjectId or a different root never activates former choices."
          : `Read-only · ${exactProject.status}. Only an exact registered READY Project at its canonical root can adopt model, workflow or reference choices.`
      }
    />
  ) : section === "models" ? (
    <ModelRuntimeSettings
      projectId={projectId}
      repositoryRoot={repositoryRoot}
      onDirtyChange={onDirtyChange}
      onPendingChange={changePending}
    />
  ) : section === "workflows" ? (
    <WorkflowsSettings
      projectId={projectId}
      repositoryRoot={repositoryRoot}
      onDirtyChange={onDirtyChange}
      onPendingChange={changePending}
      onSelectionChange={setSelectedSubject}
    />
  ) : (
    <ProjectReferenceSettings
      projectId={projectId}
      repositoryRoot={repositoryRoot}
      onDirtyChange={onDirtyChange}
      onPendingChange={changePending}
    />
  );

  return (
    <div data-testid="project-configuration-workspace" className="order-settings-screen">
      <header className="order-settings-heading">
        <h1>Project configuration</h1>
        <p>
          Exact registered Project <code>{projectId}</code> at canonical Git root <code>{repositoryRoot}</code>.
        </p>
      </header>
      <WorkbenchSettingsLayout
        boundedContent={section === "workflows"}
        navigation={
          <ProjectConfigurationNavigation hrefForSection={hrefForSection} section={section} onNavigate={navigate} />
        }
        content={
          <div className="order-settings-primary">
            {configQuery.isError ? (
              <WorkbenchNotice
                tone="danger"
                title="Project configuration unavailable"
                description={errorText(configQuery.error)}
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
            {instructionsQuery.isError ? (
              <WorkbenchNotice
                tone="danger"
                title="Project instructions unavailable"
                description={errorText(instructionsQuery.error)}
                action={
                  <WorkbenchAction
                    label="Retry project instructions"
                    onClick={() => {
                      void instructionsQuery.refetch();
                    }}
                  />
                }
              />
            ) : null}
            <WorkbenchSectionHeader level={2} title={sectionLabels[section]} />
            {readiness}
            {content}
            <div aria-label="Settings diagnostics">
              <WorkbenchSection
                title="Settings diagnostics"
                description="Inspect exact Project and installation identity only when needed."
                action={
                  <WorkbenchAction
                    label={diagnosticsOpen ? "Hide settings diagnostics" : "Inspect settings diagnostics"}
                    ariaExpanded={diagnosticsOpen}
                    onClick={() => setDiagnosticsOpen((open) => !open)}
                  />
                }
                content={
                  diagnosticsOpen ? (
                    <div data-testid="settings-diagnostics">
                      <SettingsDiagnostics section={section} selectedSubject={selectedSubject} projectTarget={target} />
                    </div>
                  ) : null
                }
              />
            </div>
          </div>
        }
      />
    </div>
  );
};
