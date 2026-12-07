import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@astryxdesign/core/Link";
import { Selector } from "@astryxdesign/core/Selector";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";

import {
  type ConnectedRepositoryState,
  type UpdateRepositoryGitIdentity,
  admittedGitIdentityValue,
  gitIdentityValueStatus,
  GitIdentityValueSchema,
  type OpenCodeModelRef,
  type Sha256,
  SkillLibrarySourceCatalogSchema,
} from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import skillSourceCatalog from "../../resources/agent-skill-library.json";
import {
  SkillsSettings,
  WorkflowsSettings,
} from "./AgentInstructionsSettings.tsx";
import { OpenCodeAccountSettings } from "./OpenCodeAccountSettings.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import {
  installationReadinessBlockerText,
  settingsDestinationForReadinessBlocker,
  assignmentModelKeyOf,
  affectedRetainedModelChains,
  modelRefLabel,
} from "./workbench-presentation.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchForm } from "./primitives/WorkbenchForm.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSectionHeader } from "./primitives/WorkbenchSectionHeader.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchSettingsLayout } from "./primitives/WorkbenchSettingsLayout.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { WorkbenchTable } from "./primitives/WorkbenchTable.tsx";
import { WorkbenchUtilityLink } from "./primitives/WorkbenchUtilityLink.tsx";

export type SettingsSection =
  | "repositories"
  | "opencode"
  | "model"
  | "skills"
  | "workflows";

const errorText = (value: unknown): string =>
  value instanceof Error ? value.message : String(value);

const repositoryAttentionLabel = (
  attention: ConnectedRepositoryState["attention"][number],
): string => {
  switch (attention) {
    case "REPOSITORY_UNAVAILABLE":
      return "Repository unavailable";
    case "REPOSITORY_IDENTITY_INVALID":
      return "Repository identity is invalid";
    case "PROJECT_MANIFEST_MISSING":
      return "Project manifest is missing";
    case "PROJECT_MANIFEST_INVALID":
      return "Project manifest is invalid";
    case "WORKITEM_ROOT_INVALID":
      return "WorkItem document root is invalid";
  }
};

const repositoryAttentionText = (
  repository: ConnectedRepositoryState,
): string =>
  repository.attention.length === 0
    ? "Ready"
    : repository.attention.map(repositoryAttentionLabel).join(" · ");

const modelKey = (model: OpenCodeModelRef): string =>
  model.providerID + "/" + model.id;

const invalidateSettings = async (
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> => {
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

const RepositorySettings = ({ onDirtyChange }: Readonly<{ onDirtyChange?: (dirty: boolean) => void }>) => {
  const queryClient = useQueryClient();
  const [repositoryRoot, setRepositoryRoot] = useState("");
  const [candidate, setCandidate] = useState<ConnectedRepositoryState | null>(null);
  const [candidateConfigHash, setCandidateConfigHash] = useState<string | null>(null);
  const [bootstrapConsent, setBootstrapConsent] = useState(false);
  const [identityEdit, setIdentityEdit] = useState<ConnectedRepositoryState | null>(null);
  const [identityConfigHash, setIdentityConfigHash] = useState<string | null>(null);
  const [authorName, setAuthorName] = useState("");
  const [authorEmail, setAuthorEmail] = useState("");
  const [addRepositoryOpen, setAddRepositoryOpen] = useState(false);
  const [disconnectRepositoryRoot, setDisconnectRepositoryRoot] =
    useState<string | null>(null);
  const [referenceRootsText, setReferenceRootsText] = useState("");
  const [referenceBase, setReferenceBase] = useState<Readonly<{sha256:string;text:string}> | null>(null);
  const [referenceConflict, setReferenceConflict] = useState(false);
  const [migrationRepositoryRoot, setMigrationRepositoryRoot] =
    useState<string | null>(null);
  const [targetWorkItemsRoot, setTargetWorkItemsRoot] = useState("");

  const configQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsConfig,
    queryFn: api.getOrderConfigState,
  });
  const repositoriesQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsRepositories,
    queryFn: api.getConnectedRepositories,
  });

  const referenceDirty = referenceBase !== null && referenceRootsText !== referenceBase.text;
  const referenceStale = referenceBase !== null && configQuery.data !== undefined &&
    configQuery.data.sha256 !== referenceBase.sha256;
  useEffect(() => {
    const config = configQuery.data;
    if (config === undefined || config.sha256 === referenceBase?.sha256) return;
    if (referenceDirty || referenceConflict) { setReferenceConflict(true); return; }
    const text = config.config.referenceRoots.join("\n");
    setReferenceBase({sha256:config.sha256,text});
    setReferenceRootsText(text);
  }, [configQuery.data, referenceBase, referenceDirty, referenceConflict]);
  useEffect(() => {
    onDirtyChange?.(referenceDirty || referenceConflict);
    return () => onDirtyChange?.(false);
  }, [referenceDirty, referenceConflict, onDirtyChange]);

  const inspectCandidate = useMutation({
    mutationFn: (root:string) => api.inspectRepositoryCandidate(root),
    onSuccess: observed => {
      setCandidate(observed);
      setBootstrapConsent(false);
      setAuthorName(admittedGitIdentityValue(observed.gitIdentity?.authorNameValues ?? []) ?? "");
      setAuthorEmail(admittedGitIdentityValue(observed.gitIdentity?.authorEmailValues ?? []) ?? "");
    },
  });
  const candidateAdmitted = candidate !== null && candidate.repositoryRoot === repositoryRoot.trim() &&
    candidateConfigHash !== null && candidate.gitIdentity !== null && candidate.projectId !== null &&
    (candidate.manifestSha256 !== null || (candidate.bootstrapManifestSha256 !== null && bootstrapConsent)) &&
    [candidate.gitIdentity.authorNameValues,candidate.gitIdentity.authorEmailValues].every(values =>
      !["INVALID","AMBIGUOUS"].includes(gitIdentityValueStatus(values))) &&
    GitIdentityValueSchema.safeParse(authorName).success && GitIdentityValueSchema.safeParse(authorEmail).success;

  const connect = useMutation({
    mutationFn: () => {
      if (!candidateAdmitted || candidate?.gitIdentity == null || candidateConfigHash === null)
        throw new TypeError("Exact candidate and explicit setup consent are required");
      return api.connectRepository({
        expectedConfigSha256:candidateConfigHash,
        repositoryRoot:candidate.repositoryRoot,
        expectedManifestSha256:candidate.manifestSha256,
        createManifestSha256:candidate.manifestSha256 === null && bootstrapConsent ? candidate.bootstrapManifestSha256 : null,
        expectedGitIdentity:candidate.gitIdentity,authorName,authorEmail,
      });
    },
    onSuccess: async () => {
      setRepositoryRoot("");
      setCandidate(null);
      setCandidateConfigHash(null);
      setBootstrapConsent(false);
      setAddRepositoryOpen(false);
      await invalidateSettings(queryClient);
    },
  });

  const identityRepair = useMutation({
    mutationFn: (command: UpdateRepositoryGitIdentity) => api.updateRepositoryGitIdentity(command),
    onSuccess: async () => { setIdentityEdit(null); await invalidateSettings(queryClient); },
    onError: async () => { await invalidateSettings(queryClient); },
  });
  const beginIdentityEdit = (repository: ConnectedRepositoryState): void => {
    if (repository.gitIdentity === null || configQuery.data === undefined) return;
    identityRepair.reset();
    setIdentityEdit(repository);
    setIdentityConfigHash(configQuery.data.sha256);
    setAuthorName(admittedGitIdentityValue(repository.gitIdentity.authorNameValues) ?? "");
    setAuthorEmail(admittedGitIdentityValue(repository.gitIdentity.authorEmailValues) ?? "");
  };

  const disconnect = useMutation({
    mutationFn: (root: string) => {
      const config = configQuery.data;
      if (config === undefined) {
        throw new TypeError("Order configuration is unavailable");
      }
      return api.disconnectRepository({
        expectedConfigSha256: config.sha256,
        repositoryRoot: root,
      });
    },
    onSuccess: async () => {
      setDisconnectRepositoryRoot(null);
      await invalidateSettings(queryClient);
    },
  });

  const updateReferences = useMutation({
    mutationFn: () => {
      const config = configQuery.data;
      if (config === undefined || referenceBase === null || referenceConflict || config.sha256 !== referenceBase.sha256) {
        throw new TypeError("Reference roots configuration changed; reload before saving");
      }
      return api.updateReferenceRoots({
        expectedConfigSha256: referenceBase.sha256,
        referenceRoots: referenceRootsText
          .split("\n")
          .map((value) => value.trim())
          .filter((value) => value.length > 0),
      });
    },
    onSuccess: async state => {
      const text = state.config.referenceRoots.join("\n");
      setReferenceBase({sha256:state.sha256,text});
      setReferenceRootsText(text);
      setReferenceConflict(false);
      queryClient.setQueryData(workbenchQueryKeys.settingsConfig,state);
      await invalidateSettings(queryClient);
    },
  });

  const migrate = useMutation({
    mutationFn: (repository: ConnectedRepositoryState) => {
      if (repository.manifestSha256 === null) {
        throw new TypeError("repository manifest identity is unavailable");
      }
      return api.migrateWorkItemDocumentRoot({
        repositoryRoot: repository.repositoryRoot,
        expectedManifestSha256: repository.manifestSha256,
        targetWorkItemsRoot: targetWorkItemsRoot.trim(),
      });
    },
    onSuccess: async () => {
      setMigrationRepositoryRoot(null);
      setTargetWorkItemsRoot("");
      await invalidateSettings(queryClient);
    },
    onError: async () => { await invalidateSettings(queryClient); },
  });

  const reconcileRepository = useMutation({
    mutationFn: (repository: ConnectedRepositoryState) => {
      if (repository.manifestSha256 === null) throw new TypeError("Selected repository manifest identity is unavailable");
      return api.reconcileRepositorySources(repository.repositoryRoot, repository.manifestSha256);
    },
    onSettled: async () => { await invalidateSettings(queryClient); },
  });

  const repositories = repositoriesQuery.data ?? [];
  const migrationTarget =
    repositories.find(
      (repository) =>
        repository.repositoryRoot === migrationRepositoryRoot,
    ) ?? null;
  const disconnectTarget =
    repositories.find(
      (repository) =>
        repository.repositoryRoot === disconnectRepositoryRoot,
    ) ?? null;

  if (migrationTarget !== null) {
    return (
      <section
        className="order-settings-pane"
        data-testid="settings-repositories"
      >
        <div
          className="order-settings-bounded-task"
          data-testid="move-workitem-documents"
        >
          <WorkbenchSectionHeader
            title="Move WorkItem documents"
            description={
              "Move governed documents for " +
              (migrationTarget.projectId ?? "this repository") +
              " without changing WorkItem identity."
            }
          />
          <WorkbenchSection content={
            <WorkbenchFacts label="Migration context" items={[
              { id: "repository", label: "Repository", value: <code>{migrationTarget.repositoryRoot}</code> },
              { id: "root", label: "Current repository-relative root", value: <code>{migrationTarget.workItemsRoot ?? "Unavailable"}</code> },
              { id: "effect", label: "Effect", value: "Migration preserves WorkItem identities and document bytes, updates project configuration atomically, and leaves one productive WorkItem document root." },
            ]} />
          } />
          <WorkbenchForm
            content={
              <TextInput
                label="New repository-relative WorkItem document root"
                value={targetWorkItemsRoot}
                onChange={setTargetWorkItemsRoot}
                placeholder="docs/order/work-items"
                width="100%"
              />
            }
            actions={
              <>
                <WorkbenchAction
                  label="Move documents"
                  tone="primary"
                  loading={migrate.isPending}
                  disabled={
                    migrate.isPending ||
                    targetWorkItemsRoot.trim().length === 0
                  }
                  onClick={() => migrate.mutate(migrationTarget)}
                />
                <WorkbenchAction
                  label="Cancel move"
                  disabled={migrate.isPending}
                  onClick={() => {
                    setMigrationRepositoryRoot(null);
                    setTargetWorkItemsRoot("");
                  }}
                />
              </>
            }
            feedback={
              migrate.error ? (
                <WorkbenchNotice
                  tone="danger"
                  title="Document move failed"
                  description={errorText(migrate.error)}
                />
              ) : undefined
            }
          />
        </div>
      </section>
    );
  }

  if (addRepositoryOpen) {
    return (
      <section className="order-settings-pane" data-testid="settings-repositories">
        <div className="order-settings-bounded-task" data-testid="add-repository-form">
          <WorkbenchSectionHeader title="Add repository"
            description="Connect an existing Git repository. Order does not create or initialize repositories here."/>
          <WorkbenchForm content={<>
            <TextInput label="Exact Git root" value={repositoryRoot}
              onChange={value=>{setRepositoryRoot(value);setCandidate(null);setCandidateConfigHash(null);setBootstrapConsent(false);}}
              placeholder="/absolute/path/to/repository" width="100%" isDisabled={inspectCandidate.isPending || connect.isPending}/>
            {candidate !== null && <>
              <WorkbenchFacts label="Observed repository" items={[
                {id:"root",label:"Exact Git root",value:<code>{candidate.repositoryRoot}</code>},
                {id:"project",label:"Project",value:candidate.projectId??"Unavailable"},
                {id:"manifest",label:"Manifest",value:candidate.manifestSha256??candidate.bootstrapManifestSha256??"Unavailable"},
                {id:"local-name",label:"Current local name",value:JSON.stringify(candidate.gitIdentity?.authorNameValues??[])},
                {id:"local-email",label:"Current local email",value:JSON.stringify(candidate.gitIdentity?.authorEmailValues??[])},
              ]}/>
              {candidate.bootstrapManifestSha256!==null && <WorkbenchNotice tone="warning" title="Project manifest is absent"
                description="Create only the displayed deterministic bootstrap manifest. It records repository facts, not invented project authority. No Git commit is created."
                action={<WorkbenchAction label={bootstrapConsent?"Withdraw manifest creation consent":"Consent to create this manifest"}
                  onClick={()=>setBootstrapConsent(!bootstrapConsent)} disabled={connect.isPending}/>}/>}
              {candidate.manifestSha256===null && candidate.bootstrapManifestSha256===null &&
                <WorkbenchNotice tone="danger" title="Manifest repair required" description={repositoryAttentionText(candidate)}/>}
              {candidate.gitIdentity!==null && <>
                <TextInput label="Repository-local author name" value={authorName} onChange={setAuthorName} width="100%"/>
                <TextInput label="Repository-local author email" value={authorEmail} onChange={setAuthorEmail} width="100%"/>
                <p>Confirming connection authorizes the displayed local Git values for this exact repository.</p>
              </>}
            </>}
          </>} actions={<>
            <WorkbenchAction label="Inspect repository" tone="secondary" loading={inspectCandidate.isPending}
              disabled={connect.isPending||inspectCandidate.isPending||configQuery.data===undefined||repositoryRoot.trim().length===0}
              onClick={()=>{if(configQuery.data===undefined)return;setCandidate(null);setCandidateConfigHash(configQuery.data.sha256);
                inspectCandidate.mutate(repositoryRoot.trim());}}/>
            <WorkbenchAction label="Connect repository" tone="primary" loading={connect.isPending}
              disabled={!candidateAdmitted||connect.isPending||inspectCandidate.isPending}
              onClick={()=>connect.mutate()}/>
            <WorkbenchAction label="Cancel add repository" disabled={connect.isPending||inspectCandidate.isPending}
              onClick={()=>{setRepositoryRoot("");setCandidate(null);setCandidateConfigHash(null);setBootstrapConsent(false);setAddRepositoryOpen(false);}}/>
          </>} feedback={connect.error||inspectCandidate.error?<WorkbenchNotice tone="danger"
            title="Repository setup failed" description={errorText(connect.error??inspectCandidate.error)}/>:undefined}/>
        </div>
      </section>
    );
  }

  return (
    <section
      className="order-settings-pane"
      data-testid="settings-repositories"
    >
      <WorkbenchSectionHeader
        title="Repositories"
        description="Target repositories own WorkItems and their governed Markdown. STAGE reference roots are read-only context."
        action={
          <WorkbenchAction
            label="Add repository"
            tone="primary"
            onClick={() => setAddRepositoryOpen(true)}
          />
        }
      />

      {configQuery.isError ? <WorkbenchNotice tone="danger" title="Configuration unavailable"
        description={errorText(configQuery.error)} action={<WorkbenchAction label="Retry configuration" onClick={() => { void configQuery.refetch(); }} />} /> : null}
      {repositoriesQuery.isPending ? (
        <WorkbenchState kind="loading" title="Checking repositories…" />
      ) : null}
      {repositoriesQuery.error ? (
        <WorkbenchNotice
          tone="danger"
          title="Repositories unavailable"
          description={errorText(repositoriesQuery.error)}
        />
      ) : null}

      {reconcileRepository.error ? <WorkbenchNotice tone="danger" title="Repository reconciliation incomplete" description={errorText(reconcileRepository.error)} /> : null}

      {repositories.length === 0 && !repositoriesQuery.isPending ? (
        <WorkbenchState
          kind="empty"
          title="No target repositories connected"
        />
      ) : repositories.length > 0 ? (
        <WorkbenchTable
          label="Connected repositories"
          columns={[
            { key: "project", label: "Repository" },
            { key: "status", label: "Status" },
            { key: "actions", label: "" },
          ]}
          rows={repositories.map((repository) => ({
            id: repository.repositoryRoot,
            cells: {
              project: (
                <WorkbenchFacts label="Repository identity" items={[
                  { id: "project", label: "Project", value: repository.projectId ?? "Repository needs attention", emphasis: "strong" },
                  { id: "git-root", label: "Git root", value: <code>{repository.repositoryRoot}</code> },
                  { id: "git-identity", label: "Local Git identity", value: repository.gitIdentity === null
                    ? "Observation unavailable"
                    : "Name: " + gitIdentityValueStatus(repository.gitIdentity.authorNameValues) +
                      " · Email: " + gitIdentityValueStatus(repository.gitIdentity.authorEmailValues) },
                  { id: "workitems", label: "WorkItem documents", value: <code>{repository.workItemsRoot ?? "Unavailable until configuration is valid"}</code> },
                ]} />
              ),
              status: (
                <WorkbenchStatus
                  tone={
                    repository.status === "READY" &&
                    repository.attention.length === 0
                      ? "success"
                      : "warning"
                  }
                  label={repositoryAttentionText(repository)}
                />
              ),
              actions: (
                <div className="order-inline-actions">
                  {repository.gitIdentity !== null && <WorkbenchAction
                    label={"Edit Git identity for " + (repository.projectId ?? repository.repositoryRoot)}
                    disabled={identityRepair.isPending || configQuery.data === undefined ||
                      [repository.gitIdentity.authorNameValues, repository.gitIdentity.authorEmailValues].some(values =>
                        ["INVALID", "AMBIGUOUS"].includes(gitIdentityValueStatus(values)))}
                    onClick={() => beginIdentityEdit(repository)} />}
                  {repository.status === "ATTENTION" && repository.manifestSha256 !== null && repository.attention.includes("WORKITEM_ROOT_INVALID") ? (
                    <WorkbenchAction label={"Reconcile WorkItem sources for " + (repository.projectId ?? repository.repositoryRoot)}
                      loading={reconcileRepository.isPending && reconcileRepository.variables?.repositoryRoot === repository.repositoryRoot}
                      disabled={reconcileRepository.isPending || migrate.isPending || disconnect.isPending}
                      onClick={() => reconcileRepository.mutate(repository)} />
                  ) : null}
                  {repository.status === "READY" ? (
                    <WorkbenchAction
                      label={
                        "Move WorkItem documents for " +
                        (repository.projectId ?? repository.repositoryRoot)
                      }
                      onClick={() => {
                        setMigrationRepositoryRoot(
                          repository.repositoryRoot,
                        );
                        setTargetWorkItemsRoot(
                          repository.workItemsRoot ?? "",
                        );
                      }}
                    />
                  ) : null}
                  <WorkbenchAction
                    label={
                      "Disconnect " +
                      (repository.projectId ?? repository.repositoryRoot)
                    }
                    tone="ghost"
                    loading={
                      disconnect.isPending &&
                      disconnect.variables === repository.repositoryRoot
                    }
                    disabled={disconnect.isPending || configQuery.data === undefined}
                    onClick={() =>
                      setDisconnectRepositoryRoot(
                        repository.repositoryRoot,
                      )}
                  />
                </div>
              ),
            },
          }))}
        />
      ) : null}

      <WorkbenchSection
        title="STAGE reference roots"
        description="Read-only context sources for productive stages. These never become target repositories."
        content={<WorkbenchForm
          content={
            <TextArea
              label="Reference roots"
              description="One absolute read-only reference root per line."
              rows={4}
              value={referenceRootsText}
              onChange={value => { if (!updateReferences.isPending) setReferenceRootsText(value); }}
              width="100%"
            />
          }
          actions={
            <WorkbenchAction
              label="Save reference roots"
              tone="primary"
              loading={updateReferences.isPending}
              disabled={
                updateReferences.isPending || !referenceDirty || referenceConflict || referenceStale ||
                referenceBase === null || configQuery.data === undefined
              }
              onClick={() => updateReferences.mutate()}
            />
          }
          feedback={
            referenceConflict || (referenceDirty && referenceStale) ? (
              <WorkbenchNotice tone="danger" title="Reference roots changed while editing"
                description="Your draft was retained. Reload the current configuration before saving."
                action={<WorkbenchAction label="Reload reference roots" onClick={() => {
                  const current = configQuery.data;
                  if (current === undefined) return;
                  const text = current.config.referenceRoots.join("\n");
                  setReferenceBase({sha256:current.sha256,text});
                  setReferenceRootsText(text);
                  setReferenceConflict(false);
                  updateReferences.reset();
                }} />} />
            ) : updateReferences.error ? (
              <WorkbenchNotice
                tone="danger"
                title="Reference roots could not be saved"
                description={errorText(updateReferences.error)}
              />
            ) : undefined
          }
        />} />

      <WorkbenchConfirmation kind="safety" open={identityEdit !== null}
        onOpenChange={open => { if (!open) setIdentityEdit(null); }}
        title="Confirm repository-local Git identity"
        description={identityEdit === null ? null : <>
          <p>Only this repository's direct-local Git values will be changed. No commit will be created.</p>
          <WorkbenchFacts label="Observed identity" items={[
            {id:"root",label:"Git root",value:<code>{identityEdit.repositoryRoot}</code>},
            {id:"name",label:"Current name",value:JSON.stringify(identityEdit.gitIdentity?.authorNameValues ?? [])},
            {id:"email",label:"Current email",value:JSON.stringify(identityEdit.gitIdentity?.authorEmailValues ?? [])},
          ]}/>
          <TextInput label="New author name" value={authorName} onChange={setAuthorName} width="100%"/>
          <TextInput label="New author email" value={authorEmail} onChange={setAuthorEmail} width="100%"/>
          {identityRepair.error && <WorkbenchNotice tone="danger" title="Git identity could not be saved"
            description={errorText(identityRepair.error)} />}
          {(!GitIdentityValueSchema.safeParse(authorName).success || !GitIdentityValueSchema.safeParse(authorEmail).success) &&
            <p>Enter nonempty trimmed values without control characters.</p>}
        </>}
        confirmLabel="Save local Git identity" pending={identityRepair.isPending}
        onConfirm={() => {
          if (identityEdit?.gitIdentity == null || identityConfigHash === null ||
              !GitIdentityValueSchema.safeParse(authorName).success || !GitIdentityValueSchema.safeParse(authorEmail).success) return;
          identityRepair.mutate({repositoryRoot:identityEdit.repositoryRoot,expectedConfigSha256:identityConfigHash,
            expectedGitIdentity:identityEdit.gitIdentity,authorName,authorEmail});
        }}/>
      <WorkbenchConfirmation
        kind="destructive"
        open={disconnectTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDisconnectRepositoryRoot(null);
          }
        }}
        title="Disconnect repository?"
        description={
          disconnectTarget === null
            ? "Disconnect the selected repository."
            : "Disconnect " +
              (disconnectTarget.projectId ?? "this repository") +
              " at " +
              disconnectTarget.repositoryRoot +
              ". This removes only Order's connection. Repository files, WorkItem Markdown, Git history and authority documents are not deleted."
        }
        confirmLabel="Disconnect repository"
        pending={disconnect.isPending}
        onConfirm={() => {
          if (disconnectTarget !== null) {
            disconnect.mutate(disconnectTarget.repositoryRoot);
          }
        }}
      />
      {disconnect.error ? (
        <WorkbenchNotice
          tone="danger"
          title="Repository disconnect failed"
          description={errorText(disconnect.error)}
        />
      ) : null}
    </section>
  );
};

const ModelRuntimeSettings = ({
  onDirtyChange,
}: Readonly<{ onDirtyChange?: (dirty: boolean) => void }>) => {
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
  const configuredKey =
    configured === null ? "" : modelKey(configured);
  const configuredAvailable =
    configured === null ||
    availableModels.some(
      (model) => modelKey(model) === configuredKey,
    );
  const modelOptions = [
    { value: "", label: "No model configured" },
    ...(
      configured !== null && !configuredAvailable
        ? [{
            value: configuredKey,
            label: configured.providerID + "/" + configured.id,
          }]
        : []
    ),
    ...availableModels.map((model) => ({
      value: modelKey(model),
      label: model.providerID + "/" + model.id,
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
      const model = (modelsQuery.data ?? []).find(
        (candidate) => modelKey(candidate) === selection,
      );
      if (config === undefined || model === undefined || loadedConfigSha === null ||
          configurationConflict || config.sha256 !== loadedConfigSha) {
        throw new TypeError("select an available model");
      }
      return api.updateConfiguredModel({
        expectedConfigSha256: loadedConfigSha,
        model,
      });
    },
    onSuccess: async state => {
      const key = state.config.model === null ? "" : modelKey(state.config.model);
      loadedSelection.current = key;
      setSelection(key);
      setLoadedConfigSha(state.sha256);
      setConfigurationConflict(false);
      setSaved(true);
      queryClient.setQueryData(workbenchQueryKeys.settingsConfig,state);
      await invalidateSettings(queryClient);
    },
    onError: error => {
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
      {configQuery.isError ? <WorkbenchNotice tone="danger" title="Configuration unavailable"
        description={errorText(configQuery.error)} action={<WorkbenchAction label="Retry configuration" onClick={() => { void configQuery.refetch(); }} />} /> : null}
      {configurationConflict ? <WorkbenchNotice tone="danger" title="Configuration changed while editing"
        description="The current default changed after this selection was loaded. Your selection was retained and was not rebased. Reload the current configuration before saving."
        action={<WorkbenchAction label="Reload current configuration" onClick={reloadCurrentConfiguration} />} /> : null}
      {modelsQuery.isPending ? (
        <WorkbenchState
          kind="loading"
          title="Loading available models…"
        />
      ) : null}
      {modelsQuery.error ? (
        <WorkbenchNotice
          tone="danger"
          title="Available models could not be loaded"
          description={errorText(modelsQuery.error)}
          action={<WorkbenchAction label="Retry available models" onClick={() => { void modelsQuery.refetch(); }} />}
        />
      ) : null}
      {!modelsQuery.isPending &&
      modelsQuery.error == null &&
      configured !== null &&
      !configuredAvailable ? (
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
        <WorkbenchNotice tone="info" title="No centralized default configured"
          description="Assignments with explicit model selections can still be used. Configure a default to enable inherited assignments and installation readiness." />
      ) : null}
      <WorkbenchSection content={
        <div className="order-settings-bounded-task">
          <WorkbenchForm
            content={
              <Selector
                label="Configured model"
                options={modelOptions}
                value={selection}
                onChange={value => { if (!updateModel.isPending) setSelection(value); }}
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
                    updateModel.isPending || configQuery.data === undefined || modelsQuery.isError ||
                    !availableModels.some((model) => modelKey(model) === selection) ||
                    selection === configuredKey || configurationConflict || loadedConfigSha === null ||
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
      } />
    </section>
  );
};

const SettingsDiagnostics = ({
  section, selectedSubject,
}: Readonly<{ section: SettingsSection; selectedSubject: string | null }>) => {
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

  const instructionState = agentInstructionsQuery.data;
  const configuration = instructionState?.configuration;
  const selectedSkill = section === "skills" && configuration?.version === 2
    ? configuration.skills.find(item => item.id === selectedSubject) : undefined;
  const sourceId = selectedSkill?.origin.kind === "CURATED" ? selectedSkill.origin.sourceId : selectedSubject;
  const selectedSource = section === "skills" ? SkillLibrarySourceCatalogSchema.parse(skillSourceCatalog).records.find(item => item.sourceId === sourceId) : undefined;
  const selectedAssignment = section === "workflows" ? instructionState?.configuration.assignments.find(item => assignmentModelKeyOf(item) === selectedSubject) : undefined;
  const retained = selectedAssignment === undefined ? [] :
    affectedRetainedModelChains(instructionState?.modelReadiness?.retainedChains ?? [], selectedAssignment);
  return section === "repositories" ? (
    <>
      {configQuery.data ? <WorkbenchFacts items={[
        { id: "config", label: "Configuration SHA-256", value: <code>{configQuery.data.sha256}</code> },
      ]} /> : null}
      {(repositoriesQuery.data ?? []).map((repository) => (
        <WorkbenchSection key={repository.repositoryRoot}
          title={repository.projectId ?? "Repository requiring attention"}
          content={<WorkbenchFacts items={[
            { id: "manifest", label: "Manifest SHA-256", value: <code>{repository.manifestSha256 ?? "Unavailable"}</code> },
            { id: "diagnostic", label: "Diagnostic state", value: <code>{repository.attention.join(", ") || "READY"}</code> },
          ]} />}
        />
      ))}
    </>
  ) : section === "opencode" ? (
    <>
      <WorkbenchFacts items={[
        { id: "active", label: "Active account id", value: <code>{accountStateQuery.data?.activeAccountId ?? "None"}</code> },
        { id: "blockers", label: "Mutation blockers", value: <code>{accountStateQuery.data?.mutationBlockers.join(", ") || "None"}</code> },
      ]} />
      {(accountStateQuery.data?.accounts ?? []).map((account) => (
        <WorkbenchSection key={account.id} title={account.label}
          content={<WorkbenchFacts items={[
            { id: "account", label: "Account id", value: <code>{account.id}</code> },
            { id: "status", label: "Status", value: <code>{account.status.status}</code> },
          ]} />}
        />
      ))}
    </>
  ) : section === "skills" || section === "workflows" ? (
    <WorkbenchFacts items={[
      ...(agentInstructionsQuery.data ? [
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
      ] : []),
      ...(selectedSubject === null ? [] : [{ id: "selected", label: "Selected identity", value: <code>{selectedSubject}</code> }]),
      ...(selectedSource === undefined ? [] : [
        { id: "source", label: "Reviewed source", value: <code>{selectedSource.repository + "@" + selectedSource.commit}</code> },
        { id: "original", label: "Original", value: <code>{selectedSource.originalPath}</code> },
        { id: "license", label: "License", value: selectedSource.license },
        { id: "notices", label: "Notices", value: selectedSource.notices.join(" · ") },
        { id: "effective", label: "Effective Markdown SHA-256", value: <code>{selectedSource.sha256}</code> },
        { id: "references", label: "Included references", value: selectedSource.includedReferences.map(item => item.path).join(", ") || "None" },
        { id: "omitted", label: "Excluded material", value: selectedSource.omissions.map(item => item.path).join(", ") || "None" },
      ]),
      ...(selectedAssignment === undefined ? [] : [
        { id: "prompt", label: "Selected prompt", value: selectedAssignment.promptId },
        { id: "retained-status", label: "Retained work", value: instructionState?.modelReadiness === undefined ? "Readiness unavailable" : retained.length === 0 ? "None for this assignment" : "Existing chains retain their admitted model." },
        ...retained.map(chain => ({ id: chain.rootRunId, label: chain.workItemId + " · " + chain.status, value: chain.rootRunId + " · " + modelRefLabel(chain.selectedModel) })),
      ]),
      { id: "boundary", label: "Write boundary", value: "One atomic hash-checked agent-instructions document." },
    ]} />
  ) : (
    <WorkbenchFacts items={[
      ...(configQuery.data ? [{ id: "config", label: "Configuration SHA-256", value: <code>{configQuery.data.sha256}</code> }] : []),
      { id: "boundary", label: "Model availability", value: "Loaded through the configured OpenCode account boundary." },
    ]} />
  );
};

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
