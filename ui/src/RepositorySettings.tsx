import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import {
  admittedGitIdentityValue,
  type ConnectedRepositoryState,
  GitIdentityValueSchema,
  gitIdentityValueStatus,
  type UpdateRepositoryGitIdentity,
} from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchForm } from "./primitives/WorkbenchForm.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { WorkbenchSectionHeader } from "./primitives/WorkbenchSectionHeader.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { WorkbenchTable } from "./primitives/WorkbenchTable.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { invalidateSettings } from "./settings-queries.ts";

const errorText = (value: unknown): string => (value instanceof Error ? value.message : String(value));

const repositoryAttentionLabel = (attention: ConnectedRepositoryState["attention"][number]): string => {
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

const repositoryAttentionText = (repository: ConnectedRepositoryState): string =>
  repository.attention.length === 0 ? "Ready" : repository.attention.map(repositoryAttentionLabel).join(" · ");

export const RepositorySettings = ({ onDirtyChange }: Readonly<{ onDirtyChange?: (dirty: boolean) => void }>) => {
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
  const [disconnectRepositoryRoot, setDisconnectRepositoryRoot] = useState<string | null>(null);
  const [referenceRootsText, setReferenceRootsText] = useState("");
  const [referenceBase, setReferenceBase] = useState<Readonly<{ sha256: string; text: string }> | null>(null);
  const [referenceConflict, setReferenceConflict] = useState(false);
  const [migrationRepositoryRoot, setMigrationRepositoryRoot] = useState<string | null>(null);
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
  const referenceStale =
    referenceBase !== null && configQuery.data !== undefined && configQuery.data.sha256 !== referenceBase.sha256;
  useEffect(() => {
    const config = configQuery.data;
    if (config === undefined || config.sha256 === referenceBase?.sha256) return;
    if (referenceDirty || referenceConflict) {
      setReferenceConflict(true);
      return;
    }
    const text = config.config.referenceRoots.join("\n");
    setReferenceBase({ sha256: config.sha256, text });
    setReferenceRootsText(text);
  }, [configQuery.data, referenceBase, referenceDirty, referenceConflict]);
  useEffect(() => {
    onDirtyChange?.(referenceDirty || referenceConflict);
    return () => onDirtyChange?.(false);
  }, [referenceDirty, referenceConflict, onDirtyChange]);

  const inspectCandidate = useMutation({
    mutationFn: (root: string) => api.inspectRepositoryCandidate(root),
    onSuccess: (observed) => {
      setCandidate(observed);
      setBootstrapConsent(false);
      setAuthorName(admittedGitIdentityValue(observed.gitIdentity?.authorNameValues ?? []) ?? "");
      setAuthorEmail(admittedGitIdentityValue(observed.gitIdentity?.authorEmailValues ?? []) ?? "");
    },
  });
  const candidateAdmitted =
    candidate !== null &&
    candidate.repositoryRoot === repositoryRoot.trim() &&
    candidateConfigHash !== null &&
    candidate.gitIdentity !== null &&
    candidate.projectId !== null &&
    (candidate.manifestSha256 !== null || (candidate.bootstrapManifestSha256 !== null && bootstrapConsent)) &&
    [candidate.gitIdentity.authorNameValues, candidate.gitIdentity.authorEmailValues].every(
      (values) => !["INVALID", "AMBIGUOUS"].includes(gitIdentityValueStatus(values)),
    ) &&
    GitIdentityValueSchema.safeParse(authorName).success &&
    GitIdentityValueSchema.safeParse(authorEmail).success;

  const connect = useMutation({
    mutationFn: () => {
      if (!candidateAdmitted || candidate?.gitIdentity == null || candidateConfigHash === null)
        throw new TypeError("Exact candidate and explicit setup consent are required");
      return api.connectRepository({
        expectedConfigSha256: candidateConfigHash,
        repositoryRoot: candidate.repositoryRoot,
        expectedManifestSha256: candidate.manifestSha256,
        createManifestSha256:
          candidate.manifestSha256 === null && bootstrapConsent ? candidate.bootstrapManifestSha256 : null,
        expectedGitIdentity: candidate.gitIdentity,
        authorName,
        authorEmail,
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
    onSuccess: async () => {
      setIdentityEdit(null);
      await invalidateSettings(queryClient);
    },
    onError: async () => {
      await invalidateSettings(queryClient);
    },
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
      if (
        config === undefined ||
        referenceBase === null ||
        referenceConflict ||
        config.sha256 !== referenceBase.sha256
      ) {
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
    onSuccess: async (state) => {
      const text = state.config.referenceRoots.join("\n");
      setReferenceBase({ sha256: state.sha256, text });
      setReferenceRootsText(text);
      setReferenceConflict(false);
      queryClient.setQueryData(workbenchQueryKeys.settingsConfig, state);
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
    onError: async () => {
      await invalidateSettings(queryClient);
    },
  });

  const reconcileRepository = useMutation({
    mutationFn: (repository: ConnectedRepositoryState) => {
      if (repository.manifestSha256 === null)
        throw new TypeError("Selected repository manifest identity is unavailable");
      return api.reconcileRepositorySources(repository.repositoryRoot, repository.manifestSha256);
    },
    onSettled: async () => {
      await invalidateSettings(queryClient);
    },
  });

  const repositories = repositoriesQuery.data ?? [];
  const migrationTarget =
    repositories.find((repository) => repository.repositoryRoot === migrationRepositoryRoot) ?? null;
  const disconnectTarget =
    repositories.find((repository) => repository.repositoryRoot === disconnectRepositoryRoot) ?? null;

  if (migrationTarget !== null) {
    return (
      <section className="order-settings-pane" data-testid="settings-repositories">
        <div className="order-settings-bounded-task" data-testid="move-workitem-documents">
          <WorkbenchSectionHeader
            title="Move WorkItem documents"
            description={
              "Move governed documents for " +
              (migrationTarget.projectId ?? "this repository") +
              " without changing WorkItem identity."
            }
          />
          <WorkbenchSection
            content={
              <WorkbenchFacts
                label="Migration context"
                items={[
                  { id: "repository", label: "Repository", value: <code>{migrationTarget.repositoryRoot}</code> },
                  {
                    id: "root",
                    label: "Current repository-relative root",
                    value: <code>{migrationTarget.workItemsRoot ?? "Unavailable"}</code>,
                  },
                  {
                    id: "effect",
                    label: "Effect",
                    value:
                      "Migration preserves WorkItem identities and document bytes, updates project configuration atomically, and leaves one productive WorkItem document root.",
                  },
                ]}
              />
            }
          />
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
                  disabled={migrate.isPending || targetWorkItemsRoot.trim().length === 0}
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
                <WorkbenchNotice tone="danger" title="Document move failed" description={errorText(migrate.error)} />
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
          <WorkbenchSectionHeader
            title="Add repository"
            description="Connect an existing Git repository. Order does not create or initialize repositories here."
          />
          <WorkbenchForm
            content={
              <>
                <TextInput
                  label="Exact Git root"
                  value={repositoryRoot}
                  onChange={(value) => {
                    setRepositoryRoot(value);
                    setCandidate(null);
                    setCandidateConfigHash(null);
                    setBootstrapConsent(false);
                  }}
                  placeholder="/absolute/path/to/repository"
                  width="100%"
                  isDisabled={inspectCandidate.isPending || connect.isPending}
                />
                {candidate !== null && (
                  <>
                    <WorkbenchFacts
                      label="Observed repository"
                      items={[
                        { id: "root", label: "Exact Git root", value: <code>{candidate.repositoryRoot}</code> },
                        { id: "project", label: "Project", value: candidate.projectId ?? "Unavailable" },
                        {
                          id: "manifest",
                          label: "Manifest",
                          value: candidate.manifestSha256 ?? candidate.bootstrapManifestSha256 ?? "Unavailable",
                        },
                        {
                          id: "local-name",
                          label: "Current local name",
                          value: JSON.stringify(candidate.gitIdentity?.authorNameValues ?? []),
                        },
                        {
                          id: "local-email",
                          label: "Current local email",
                          value: JSON.stringify(candidate.gitIdentity?.authorEmailValues ?? []),
                        },
                      ]}
                    />
                    {candidate.bootstrapManifestSha256 !== null && (
                      <WorkbenchNotice
                        tone="warning"
                        title="Project manifest is absent"
                        description="Create only the displayed deterministic bootstrap manifest. It records repository facts, not invented project authority. No Git commit is created."
                        action={
                          <WorkbenchAction
                            label={
                              bootstrapConsent
                                ? "Withdraw manifest creation consent"
                                : "Consent to create this manifest"
                            }
                            onClick={() => setBootstrapConsent(!bootstrapConsent)}
                            disabled={connect.isPending}
                          />
                        }
                      />
                    )}
                    {candidate.manifestSha256 === null && candidate.bootstrapManifestSha256 === null && (
                      <WorkbenchNotice
                        tone="danger"
                        title="Manifest repair required"
                        description={repositoryAttentionText(candidate)}
                      />
                    )}
                    {candidate.gitIdentity !== null && (
                      <>
                        <TextInput
                          label="Repository-local author name"
                          value={authorName}
                          onChange={setAuthorName}
                          width="100%"
                        />
                        <TextInput
                          label="Repository-local author email"
                          value={authorEmail}
                          onChange={setAuthorEmail}
                          width="100%"
                        />
                        <p>
                          Confirming connection authorizes the displayed local Git values for this exact repository.
                        </p>
                      </>
                    )}
                  </>
                )}
              </>
            }
            actions={
              <>
                <WorkbenchAction
                  label="Inspect repository"
                  tone="secondary"
                  loading={inspectCandidate.isPending}
                  disabled={
                    connect.isPending ||
                    inspectCandidate.isPending ||
                    configQuery.data === undefined ||
                    repositoryRoot.trim().length === 0
                  }
                  onClick={() => {
                    if (configQuery.data === undefined) return;
                    setCandidate(null);
                    setCandidateConfigHash(configQuery.data.sha256);
                    inspectCandidate.mutate(repositoryRoot.trim());
                  }}
                />
                <WorkbenchAction
                  label="Connect repository"
                  tone="primary"
                  loading={connect.isPending}
                  disabled={!candidateAdmitted || connect.isPending || inspectCandidate.isPending}
                  onClick={() => connect.mutate()}
                />
                <WorkbenchAction
                  label="Cancel add repository"
                  disabled={connect.isPending || inspectCandidate.isPending}
                  onClick={() => {
                    setRepositoryRoot("");
                    setCandidate(null);
                    setCandidateConfigHash(null);
                    setBootstrapConsent(false);
                    setAddRepositoryOpen(false);
                  }}
                />
              </>
            }
            feedback={
              connect.error || inspectCandidate.error ? (
                <WorkbenchNotice
                  tone="danger"
                  title="Repository setup failed"
                  description={errorText(connect.error ?? inspectCandidate.error)}
                />
              ) : undefined
            }
          />
        </div>
      </section>
    );
  }

  return (
    <section className="order-settings-pane" data-testid="settings-repositories">
      <WorkbenchSectionHeader
        title="Repositories"
        description="Target repositories own WorkItems and their governed Markdown. STAGE reference roots are read-only context."
        action={<WorkbenchAction label="Add repository" tone="primary" onClick={() => setAddRepositoryOpen(true)} />}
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
      {repositoriesQuery.isPending ? <WorkbenchState kind="loading" title="Checking repositories…" /> : null}
      {repositoriesQuery.error ? (
        <WorkbenchNotice
          tone="danger"
          title="Repositories unavailable"
          description={errorText(repositoriesQuery.error)}
        />
      ) : null}

      {reconcileRepository.error ? (
        <WorkbenchNotice
          tone="danger"
          title="Repository reconciliation incomplete"
          description={errorText(reconcileRepository.error)}
        />
      ) : null}

      {repositories.length === 0 && !repositoriesQuery.isPending ? (
        <WorkbenchState kind="empty" title="No target repositories connected" />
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
                <WorkbenchFacts
                  label="Repository identity"
                  items={[
                    {
                      id: "project",
                      label: "Project",
                      value: repository.projectId ?? "Repository needs attention",
                      emphasis: "strong",
                    },
                    { id: "git-root", label: "Git root", value: <code>{repository.repositoryRoot}</code> },
                    {
                      id: "git-identity",
                      label: "Local Git identity",
                      value:
                        repository.gitIdentity === null
                          ? "Observation unavailable"
                          : "Name: " +
                            gitIdentityValueStatus(repository.gitIdentity.authorNameValues) +
                            " · Email: " +
                            gitIdentityValueStatus(repository.gitIdentity.authorEmailValues),
                    },
                    {
                      id: "workitems",
                      label: "WorkItem documents",
                      value: <code>{repository.workItemsRoot ?? "Unavailable until configuration is valid"}</code>,
                    },
                  ]}
                />
              ),
              status: (
                <WorkbenchStatus
                  tone={repository.status === "READY" && repository.attention.length === 0 ? "success" : "warning"}
                  label={repositoryAttentionText(repository)}
                />
              ),
              actions: (
                <div className="order-inline-actions">
                  {repository.gitIdentity !== null && (
                    <WorkbenchAction
                      label={`Edit Git identity for ${repository.projectId ?? repository.repositoryRoot}`}
                      disabled={
                        identityRepair.isPending ||
                        configQuery.data === undefined ||
                        [repository.gitIdentity.authorNameValues, repository.gitIdentity.authorEmailValues].some(
                          (values) => ["INVALID", "AMBIGUOUS"].includes(gitIdentityValueStatus(values)),
                        )
                      }
                      onClick={() => beginIdentityEdit(repository)}
                    />
                  )}
                  {repository.status === "ATTENTION" &&
                  repository.manifestSha256 !== null &&
                  repository.attention.includes("WORKITEM_ROOT_INVALID") ? (
                    <WorkbenchAction
                      label={`Reconcile WorkItem sources for ${repository.projectId ?? repository.repositoryRoot}`}
                      loading={
                        reconcileRepository.isPending &&
                        reconcileRepository.variables?.repositoryRoot === repository.repositoryRoot
                      }
                      disabled={reconcileRepository.isPending || migrate.isPending || disconnect.isPending}
                      onClick={() => reconcileRepository.mutate(repository)}
                    />
                  ) : null}
                  {repository.status === "READY" ? (
                    <WorkbenchAction
                      label={`Move WorkItem documents for ${repository.projectId ?? repository.repositoryRoot}`}
                      onClick={() => {
                        setMigrationRepositoryRoot(repository.repositoryRoot);
                        setTargetWorkItemsRoot(repository.workItemsRoot ?? "");
                      }}
                    />
                  ) : null}
                  <WorkbenchAction
                    label={`Disconnect ${repository.projectId ?? repository.repositoryRoot}`}
                    tone="ghost"
                    loading={disconnect.isPending && disconnect.variables === repository.repositoryRoot}
                    disabled={disconnect.isPending || configQuery.data === undefined}
                    onClick={() => setDisconnectRepositoryRoot(repository.repositoryRoot)}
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
        content={
          <WorkbenchForm
            content={
              <TextArea
                label="Reference roots"
                description="One absolute read-only reference root per line."
                rows={4}
                value={referenceRootsText}
                onChange={(value) => {
                  if (!updateReferences.isPending) setReferenceRootsText(value);
                }}
                width="100%"
              />
            }
            actions={
              <WorkbenchAction
                label="Save reference roots"
                tone="primary"
                loading={updateReferences.isPending}
                disabled={
                  updateReferences.isPending ||
                  !referenceDirty ||
                  referenceConflict ||
                  referenceStale ||
                  referenceBase === null ||
                  configQuery.data === undefined
                }
                onClick={() => updateReferences.mutate()}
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
                      onClick={() => {
                        const current = configQuery.data;
                        if (current === undefined) return;
                        const text = current.config.referenceRoots.join("\n");
                        setReferenceBase({ sha256: current.sha256, text });
                        setReferenceRootsText(text);
                        setReferenceConflict(false);
                        updateReferences.reset();
                      }}
                    />
                  }
                />
              ) : updateReferences.error ? (
                <WorkbenchNotice
                  tone="danger"
                  title="Reference roots could not be saved"
                  description={errorText(updateReferences.error)}
                />
              ) : undefined
            }
          />
        }
      />

      <WorkbenchConfirmation
        kind="safety"
        open={identityEdit !== null}
        onOpenChange={(open) => {
          if (!open) setIdentityEdit(null);
        }}
        title="Confirm repository-local Git identity"
        description={
          identityEdit === null ? null : (
            <>
              <p>Only this repository's direct-local Git values will be changed. No commit will be created.</p>
              <WorkbenchFacts
                label="Observed identity"
                items={[
                  { id: "root", label: "Git root", value: <code>{identityEdit.repositoryRoot}</code> },
                  {
                    id: "name",
                    label: "Current name",
                    value: JSON.stringify(identityEdit.gitIdentity?.authorNameValues ?? []),
                  },
                  {
                    id: "email",
                    label: "Current email",
                    value: JSON.stringify(identityEdit.gitIdentity?.authorEmailValues ?? []),
                  },
                ]}
              />
              <TextInput label="New author name" value={authorName} onChange={setAuthorName} width="100%" />
              <TextInput label="New author email" value={authorEmail} onChange={setAuthorEmail} width="100%" />
              {identityRepair.error && (
                <WorkbenchNotice
                  tone="danger"
                  title="Git identity could not be saved"
                  description={errorText(identityRepair.error)}
                />
              )}
              {(!GitIdentityValueSchema.safeParse(authorName).success ||
                !GitIdentityValueSchema.safeParse(authorEmail).success) && (
                <p>Enter nonempty trimmed values without control characters.</p>
              )}
            </>
          )
        }
        confirmLabel="Save local Git identity"
        pending={identityRepair.isPending}
        onConfirm={() => {
          if (
            identityEdit?.gitIdentity == null ||
            identityConfigHash === null ||
            !GitIdentityValueSchema.safeParse(authorName).success ||
            !GitIdentityValueSchema.safeParse(authorEmail).success
          )
            return;
          identityRepair.mutate({
            repositoryRoot: identityEdit.repositoryRoot,
            expectedConfigSha256: identityConfigHash,
            expectedGitIdentity: identityEdit.gitIdentity,
            authorName,
            authorEmail,
          });
        }}
      />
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
        <WorkbenchNotice tone="danger" title="Repository disconnect failed" description={errorText(disconnect.error)} />
      ) : null}
    </section>
  );
};
