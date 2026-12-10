import { useQuery } from "@tanstack/react-query";
import skillSourceCatalog from "../../resources/agent-skill-library.json";
import { SkillLibrarySourceCatalogSchema } from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { affectedRetainedModelChains, assignmentModelKeyOf, modelRefLabel } from "./instruction-presentation.ts";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import {
  type ConfigurationSection,
  installationSettingsPath,
  isProjectConfigurationSection,
  projectConfigurationPath,
} from "./settings-queries.ts";
import {
  installationReadinessBlockerText,
  type ProjectRecoveryTarget,
  type ReadinessRecoveryDestination,
  readinessRecoveryDestination,
} from "./workbench-presentation.ts";

/**
 * The one diagnostics owner. Project configuration sections receive the exact
 * selected Project identity from S-05/b; recovery destinations always come from
 * the sole S-05/a readiness mapping, never a second matcher.
 */
export type SettingsDiagnosticsProps = Readonly<{
  section: ConfigurationSection;
  selectedSubject: string | null;
  projectTarget?: ProjectRecoveryTarget | null;
}>;

const recoveryPath = (destination: ReadinessRecoveryDestination): string =>
  destination.owner === "INSTALLATION"
    ? installationSettingsPath(destination.section)
    : projectConfigurationPath(destination.section, destination.project.projectId);

export const SettingsDiagnostics = ({ section, selectedSubject, projectTarget = null }: SettingsDiagnosticsProps) => {
  const configQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsConfig,
    queryFn: api.getOrderConfigState,
  });
  const repositoriesQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsRepositories,
    queryFn: api.getConnectedRepositories,
  });
  const accountStateQuery = useQuery({
    queryKey: workbenchQueryKeys.openCodeAccountState,
    queryFn: api.getOpenCodeAccountState,
  });
  const agentInstructionsQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsAgentInstructions,
    queryFn: api.getAgentInstructionsState,
  });
  const readinessQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsReadiness,
    queryFn: api.getInstallationReadiness,
  });

  const recovery =
    projectTarget === null || readinessQuery.data === undefined || readinessQuery.data.ready
      ? []
      : readinessQuery.data.blockers.map((blocker) => ({
          blocker,
          destination: readinessRecoveryDestination(blocker, projectTarget),
        }));
  const projectRecoverySections = recovery
    .map((entry) => entry.destination)
    .filter((destination) => destination.owner === "PROJECT")
    .map((destination) => destination.section);

  const instructionState = agentInstructionsQuery.data;
  const configuration = instructionState?.configuration;
  const selectedSkill =
    section === "skills" && configuration?.version === 2
      ? configuration.skills.find((item) => item.id === selectedSubject)
      : undefined;
  const sourceId = selectedSkill?.origin.kind === "CURATED" ? selectedSkill.origin.sourceId : selectedSubject;
  const selectedSource =
    section === "skills"
      ? SkillLibrarySourceCatalogSchema.parse(skillSourceCatalog).records.find((item) => item.sourceId === sourceId)
      : undefined;
  const selectedAssignment =
    section === "workflows"
      ? instructionState?.configuration.assignments.find((item) => assignmentModelKeyOf(item) === selectedSubject)
      : undefined;
  const retained =
    selectedAssignment === undefined
      ? []
      : affectedRetainedModelChains(instructionState?.modelReadiness?.retainedChains ?? [], selectedAssignment);
  const diagnostics =
    section === "repositories" ? (
      <>
        {configQuery.data ? (
          <WorkbenchFacts
            items={[{ id: "config", label: "Configuration SHA-256", value: <code>{configQuery.data.sha256}</code> }]}
          />
        ) : null}
        {(repositoriesQuery.data ?? []).map((repository) => (
          <WorkbenchSection
            key={repository.repositoryRoot}
            title={repository.projectId ?? "Repository requiring attention"}
            content={
              <WorkbenchFacts
                items={[
                  {
                    id: "manifest",
                    label: "Manifest SHA-256",
                    value: <code>{repository.manifestSha256 ?? "Unavailable"}</code>,
                  },
                  {
                    id: "diagnostic",
                    label: "Diagnostic state",
                    value: <code>{repository.attention.join(", ") || "READY"}</code>,
                  },
                ]}
              />
            }
          />
        ))}
      </>
    ) : section === "opencode" ? (
      <>
        <WorkbenchFacts
          items={[
            {
              id: "active",
              label: "Active account id",
              value: <code>{accountStateQuery.data?.activeAccountId ?? "None"}</code>,
            },
            {
              id: "blockers",
              label: "Mutation blockers",
              value: <code>{accountStateQuery.data?.mutationBlockers.join(", ") || "None"}</code>,
            },
          ]}
        />
        {(accountStateQuery.data?.accounts ?? []).map((account) => (
          <WorkbenchSection
            key={account.id}
            title={account.label}
            content={
              <WorkbenchFacts
                items={[
                  { id: "account", label: "Account id", value: <code>{account.id}</code> },
                  { id: "status", label: "Status", value: <code>{account.status.status}</code> },
                ]}
              />
            }
          />
        ))}
      </>
    ) : section === "skills" || section === "workflows" ? (
      <WorkbenchFacts
        items={[
          ...(agentInstructionsQuery.data
            ? [
                {
                  id: "instructions",
                  label: "Agent instructions SHA-256",
                  value: <code>{agentInstructionsQuery.data.sha256}</code>,
                },
                {
                  id: "counts",
                  label: "Skills / prompts / assignments",
                  value: [
                    agentInstructionsQuery.data.configuration.skills.length,
                    agentInstructionsQuery.data.configuration.prompts.length,
                    agentInstructionsQuery.data.configuration.assignments.length,
                  ].join(" / "),
                },
              ]
            : []),
          ...(selectedSubject === null
            ? []
            : [{ id: "selected", label: "Selected identity", value: <code>{selectedSubject}</code> }]),
          ...(selectedSource === undefined
            ? []
            : [
                {
                  id: "source",
                  label: "Reviewed source",
                  value: <code>{`${selectedSource.repository}@${selectedSource.commit}`}</code>,
                },
                { id: "original", label: "Original", value: <code>{selectedSource.originalPath}</code> },
                { id: "license", label: "License", value: selectedSource.license },
                { id: "notices", label: "Notices", value: selectedSource.notices.join(" · ") },
                { id: "effective", label: "Effective Markdown SHA-256", value: <code>{selectedSource.sha256}</code> },
                {
                  id: "references",
                  label: "Included references",
                  value: selectedSource.includedReferences.map((item) => item.path).join(", ") || "None",
                },
                {
                  id: "omitted",
                  label: "Excluded material",
                  value: selectedSource.omissions.map((item) => item.path).join(", ") || "None",
                },
              ]),
          ...(selectedAssignment === undefined
            ? []
            : [
                { id: "prompt", label: "Selected prompt", value: selectedAssignment.promptId },
                {
                  id: "retained-status",
                  label: "Retained work",
                  value:
                    instructionState?.modelReadiness === undefined
                      ? "Readiness unavailable"
                      : retained.length === 0
                        ? "None for this assignment"
                        : "Existing chains retain their admitted model.",
                },
                ...retained.map((chain) => ({
                  id: chain.rootRunId,
                  label: `${chain.workItemId} · ${chain.status}`,
                  value: `${chain.rootRunId} · ${modelRefLabel(chain.selectedModel)}`,
                })),
              ]),
          { id: "boundary", label: "Write boundary", value: "One atomic hash-checked agent-instructions document." },
        ]}
      />
    ) : (
      <WorkbenchFacts
        items={[
          ...(configQuery.data
            ? [{ id: "config", label: "Configuration SHA-256", value: <code>{configQuery.data.sha256}</code> }]
            : []),
          {
            id: "boundary",
            label: "Model availability",
            value: "Loaded through the configured OpenCode account boundary.",
          },
        ]}
      />
    );

  return (
    <>
      {diagnostics}
      {projectTarget !== null && isProjectConfigurationSection(section) ? (
        <WorkbenchSection
          title="Readiness recovery"
          description="Project-aware recovery destinations from the one readiness mapping."
          content={
            readinessQuery.isError ? (
              <WorkbenchNotice tone="danger" title="Readiness unavailable" description={String(readinessQuery.error)} />
            ) : readinessQuery.data === undefined ? (
              <WorkbenchFacts
                items={[{ id: "readiness-pending", label: "Readiness", value: "Checking installation readiness…" }]}
              />
            ) : (
              <WorkbenchFacts
                items={[
                  {
                    id: "exact-project",
                    label: "Exact Project",
                    value: <code>{`${projectTarget.projectId} · ${projectTarget.repositoryRoot}`}</code>,
                  },
                  ...(projectRecoverySections.length === 0
                    ? []
                    : [
                        {
                          id: "project-recovery-sections",
                          label: "Project configuration recovery",
                          value: <code>{projectRecoverySections.join(", ")}</code>,
                        },
                      ]),
                  ...(recovery.length === 0
                    ? [{ id: "recovered", label: "Recovery", value: "No unresolved readiness concern" }]
                    : recovery.map((entry) => ({
                        id: `${entry.blocker}-${recoveryPath(entry.destination)}`,
                        label: installationReadinessBlockerText(entry.blocker),
                        value: (
                          <code>
                            {entry.destination.owner === "PROJECT"
                              ? `${entry.destination.section} · ${entry.destination.project.projectId} @ ${entry.destination.project.repositoryRoot} · ${recoveryPath(entry.destination)}`
                              : `${entry.destination.section} · ${recoveryPath(entry.destination)}`}
                          </code>
                        ),
                      }))),
                ]}
              />
            )
          }
        />
      ) : null}
    </>
  );
};
