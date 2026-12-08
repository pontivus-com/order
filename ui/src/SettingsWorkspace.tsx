import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@astryxdesign/core/Link";

import * as api from "./http.ts";
import { SkillsSettings } from "./SkillsSettings.tsx";
import { WorkflowsSettings } from "./WorkflowsSettings.tsx";
import { OpenCodeAccountSettings } from "./OpenCodeAccountSettings.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { invalidateSettings, type SettingsSection } from "./settings-queries.ts";
import { RepositorySettings } from "./RepositorySettings.tsx";
import { ModelRuntimeSettings } from "./ModelRuntimeSettings.tsx";
import { SettingsDiagnostics } from "./SettingsDiagnostics.tsx";
import { installationReadinessBlockerText, settingsDestinationForReadinessBlocker } from "./workbench-presentation.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { WorkbenchSettingsLayout } from "./primitives/WorkbenchSettingsLayout.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchUtilityLink } from "./primitives/WorkbenchUtilityLink.tsx";

const errorText = (value: unknown): string =>
  value instanceof Error ? value.message : String(value);

const SettingsNavigation = ({
  section,
  onNavigate,
  hrefForSection,
}: Readonly<{
  section: SettingsSection;
  onNavigate: (section: SettingsSection) => void;
  hrefForSection: (section: SettingsSection) => string;
}>) => (
  <nav className="order-settings-nav" aria-label="Settings sections">
    {([
      ["repositories", "Repositories"],
      ["opencode", "OpenCode"],
      ["model", "Model & runtime"],
      ["skills", "Skills"],
      ["workflows", "Workflows"],
    ] as const).map(([id, label]) => (
      <div key={id} className="order-settings-nav-item" aria-current={section === id ? "page" : undefined}>
        <WorkbenchUtilityLink label={label} href={hrefForSection(id)}
          onNavigate={(event) => {
            event.preventDefault();
            onNavigate(id);
          }} />
      </div>
    ))}
  </nav>
);

export const SettingsWorkspace = ({
  section,
  onNavigate,
  hrefForSection,
  onDirtyChange,
  onPendingChange,
}: Readonly<{
  section: SettingsSection;
  onNavigate: (section: SettingsSection) => void;
  hrefForSection: (section: SettingsSection) => string;
  onDirtyChange?: (dirty: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
}>) => {
  const pendingRef = useRef(false);
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const changePending = (pending: boolean): void => { pendingRef.current = pending; onPendingChange?.(pending); };
  const navigate = (destination: SettingsSection): void => { if (!pendingRef.current) onNavigate(destination); };
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const readinessQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsReadiness,
    queryFn: api.getInstallationReadiness,
  });

  useEffect(() => {
    setDiagnosticsOpen(false);
  }, [section]);

  const readiness = readinessQuery.isError ? (
    <WorkbenchNotice
      tone="danger"
      title="Settings readiness unavailable"
      description={errorText(readinessQuery.error)}
    />
  ) : readinessQuery.isPending ? (
    <WorkbenchState
      kind="loading"
      title="Checking installation readiness…"
    />
  ) : readinessQuery.data?.ready === true ? (
    <WorkbenchNotice
      tone="success"
      title="Ready for productive work"
      description="Required repository, account and model configuration is available."
    />
  ) : readinessQuery.data ? (
    <WorkbenchNotice
      tone="warning"
      title="Setup requires attention"
      description={
        <span>
          {readinessQuery.data.blockers.map((blocker, index) => (
            <span key={blocker}>
              {index > 0 ? " · " : ""}
              <Link
                href={hrefForSection(settingsDestinationForReadinessBlocker(blocker))}
                isStandalone
                onClick={(event) => {
                  event.preventDefault();
                  navigate(
                    settingsDestinationForReadinessBlocker(blocker),
                  );
                }}
              >
                {installationReadinessBlockerText(blocker)}
              </Link>
            </span>
          ))}
        </span>
      }
    />
  ) : null;

  const editorDestination = section === "skills" || section === "workflows";
  const content =
    section === "repositories" ? (
      <RepositorySettings onDirtyChange={onDirtyChange} />
    ) : section === "opencode" ? (
      <OpenCodeAccountSettings />
    ) : section === "skills" ? (
      <SkillsSettings onDirtyChange={onDirtyChange} onPendingChange={changePending} onSelectionChange={setSelectedSubject} />
    ) : section === "workflows" ? (
      <WorkflowsSettings onDirtyChange={onDirtyChange} onPendingChange={changePending} onSelectionChange={setSelectedSubject} />
    ) : (
      <ModelRuntimeSettings onDirtyChange={onDirtyChange} />
    );

  return (
    <div data-testid="settings-workspace" className="order-settings-screen">
      <header className="order-settings-heading">
        <h1>Settings</h1>
        {!editorDestination ? <p>Installation configuration and readiness.</p> : null}
      </header>
      <WorkbenchSettingsLayout
        boundedContent={editorDestination}
        navigation={
          <SettingsNavigation
            hrefForSection={hrefForSection}
            section={section}
            onNavigate={navigate}
          />
        }
        content={
          <div className="order-settings-primary">
            {editorDestination && readinessQuery.data?.ready === true ? null : readiness}
            {content}
            <div aria-label="Settings diagnostics">
              <WorkbenchSection
                title="Settings diagnostics"
                description={editorDestination ? undefined : "Inspect exact configuration and integration identity only when needed."}
                action={
                  <WorkbenchAction
                    label={
                      diagnosticsOpen
                        ? "Hide settings diagnostics"
                        : "Inspect settings diagnostics"
                    }
                    ariaExpanded={diagnosticsOpen}
                    onClick={() =>
                      setDiagnosticsOpen((open) => !open)}
                  />
                }
                content={diagnosticsOpen ? (
                  <div data-testid="settings-diagnostics">
                    <SettingsDiagnostics section={section} selectedSubject={selectedSubject} />
                  </div>
                ) : null}
              />
            </div>
          </div>
        }
      />
    </div>
  );
};
