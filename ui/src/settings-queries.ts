import type { useQueryClient } from "@tanstack/react-query";
import {
  type AbsoluteDirectoryPath,
  type ConnectedRepositoryState,
  type OrderConfigV5,
  ProjectIdSchema,
  type ProjectId,
  type RepositoryPath,
  type Sha256,
} from "../../src/core/contracts.ts";

import { workbenchQueryKeys } from "./query-keys.ts";

/**
 * GW-DOC-INSTALLATION-READINESS §7/D05.5: the two configuration destinations
 * are distinct owners. Installation Settings addresses the installation;
 * Project configuration always addresses one registered Project by its exact
 * identity and canonical Git root. There is no editor-local Project picker and
 * no second Project registry: every Project id below comes from the validated
 * connected-repository inventory / configured OrderConfig v5 row.
 */
export type InstallationSettingsSection = "repositories" | "opencode" | "skills";
export type ProjectConfigurationSection = "models" | "workflows" | "references";
// The pre-existing section vocabulary is kept intact for its current callers;
// "model" is the retired global-model section and "workflows" is retained here
// only by those callers. S-05/b/c/d move models/workflows/references to the
// exact Project destination typed above.
export type SettingsSection = "repositories" | "opencode" | "model" | "skills" | "workflows";
export type ConfigurationSection = SettingsSection | ProjectConfigurationSection;

export const INSTALLATION_SETTINGS_SECTIONS: readonly InstallationSettingsSection[] = [
  "repositories",
  "opencode",
  "skills",
];
export const PROJECT_CONFIGURATION_SECTIONS: readonly ProjectConfigurationSection[] = [
  "models",
  "workflows",
  "references",
];

export const isInstallationSettingsSection = (section: ConfigurationSection): section is InstallationSettingsSection =>
  INSTALLATION_SETTINGS_SECTIONS.some((candidate) => candidate === section);

export const isProjectConfigurationSection = (section: ConfigurationSection): section is ProjectConfigurationSection =>
  PROJECT_CONFIGURATION_SECTIONS.some((candidate) => candidate === section);

export const installationSettingsPath = (section: InstallationSettingsSection): string => `/settings/${section}`;

/** The exact selected-Project destination; a missing or malformed id never yields a route. */
export const projectConfigurationPath = (section: ProjectConfigurationSection, projectId: ProjectId): string => {
  const exact = ProjectIdSchema.parse(projectId);
  return `/projects/configuration/${section}?project=${encodeURIComponent(exact)}`;
};

export const settingsSectionPath = (section: ConfigurationSection, projectId: ProjectId | null): string => {
  if (isProjectConfigurationSection(section)) {
    if (projectId === null) throw new TypeError("Project configuration requires an exact registered ProjectId");
    return projectConfigurationPath(section, projectId);
  }
  if (section === "model") return "/settings/model";
  return installationSettingsPath(section);
};

export type SettingsDestinationSelection = Readonly<{
  section: ConfigurationSection;
  /** Present only for a valid Project configuration route; never guessed from a default. */
  projectId: ProjectId | null;
}>;

/** Parse the browser location without inventing a Project when it is absent or invalid. */
export const settingsDestinationFromLocation = (
  pathname: string,
  search: string = "",
): SettingsDestinationSelection | null => {
  if (pathname === "/settings/repositories") return { section: "repositories", projectId: null };
  if (pathname === "/settings/opencode") return { section: "opencode", projectId: null };
  if (pathname === "/settings/skills") return { section: "skills", projectId: null };
  if (pathname === "/settings/model") return { section: "model", projectId: null };
  if (pathname === "/settings/workflows") return { section: "workflows", projectId: null };
  const projectConfiguration = /^\/projects\/configuration\/(models|workflows|references)$/.exec(pathname);
  if (projectConfiguration !== null) {
    const parsed = ProjectIdSchema.safeParse(new URLSearchParams(search).get("project"));
    if (!parsed.success) return null;
    return { section: projectConfiguration[1] as ProjectConfigurationSection, projectId: parsed.data };
  }
  return null;
};

export type InstalledProjectStatus = "READY" | "ATTENTION" | "DISCONNECTED";

/**
 * A derived view of the exact installation inventory — not a registry. A row
 * exists only for a ProjectId declared by a validated connected-repository
 * manifest (or a retained OrderConfig v5 grant), and a root configured in the
 * active OrderConfig. No synthetic or first-option Project is introduced.
 */
export type InstalledProject = Readonly<{
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath;
  status: InstalledProjectStatus;
  workItemsRoot: RepositoryPath | null;
  manifestSha256: Sha256 | null;
}>;

export const installedProjects = (
  config: Pick<OrderConfigV5, "repositoryRoots" | "projectReferences">,
  repositories: readonly ConnectedRepositoryState[],
): readonly InstalledProject[] => {
  const configuredRoots = new Set<string>(config.repositoryRoots);
  const connected: InstalledProject[] = repositories
    .filter((row) => row.projectId !== null && configuredRoots.has(row.repositoryRoot) && row.manifestSha256 !== null)
    .map((row) => ({
      projectId: row.projectId!,
      repositoryRoot: row.repositoryRoot,
      status: row.status,
      workItemsRoot: row.workItemsRoot,
      manifestSha256: row.manifestSha256,
    }));
  const connectedIds = new Set<string>(connected.map((row) => row.projectId));
  // A retained grant whose repository has disconnected stays visible for
  // recovery only. Its id/root pair is read from OrderConfig, never guessed.
  const disconnected: InstalledProject[] = config.projectReferences
    .filter((row) => configuredRoots.has(row.repositoryRoot) && !connectedIds.has(row.projectId))
    .map((row) => ({
      projectId: row.projectId,
      repositoryRoot: row.repositoryRoot,
      status: "DISCONNECTED" as const,
      workItemsRoot: null,
      manifestSha256: null,
    }));
  return [...connected, ...disconnected];
};

/** Exact ProjectId + canonical-root fence; a reused id at another root resolves to null. */
export const exactInstalledProject = (
  config: Pick<OrderConfigV5, "repositoryRoots" | "projectReferences">,
  repositories: readonly ConnectedRepositoryState[],
  projectId: ProjectId,
  repositoryRoot: AbsoluteDirectoryPath,
): InstalledProject | null =>
  installedProjects(config, repositories).find(
    (row) => row.projectId === projectId && row.repositoryRoot === repositoryRoot,
  ) ?? null;

export const invalidateSettings = async (queryClient: ReturnType<typeof useQueryClient>): Promise<void> => {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemDocumentationGitStatusRoot }),
    queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemRoot }),
    queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemSourceRoot }),
    queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.lifecycleArtifactsRoot }),
    queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.signoffPackageRoot }),
    queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.currentApprovalRoot }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.settingsConfig,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.settingsAgentInstructions,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.settingsReadiness,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.settingsRepositories,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.settingsModels,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.projects,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.workItems,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.workItemSourceDiagnostics,
    }),
  ]);
};
