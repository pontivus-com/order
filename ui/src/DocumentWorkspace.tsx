import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ArtifactRef,
  MarkdownTextSchema,
  type Sha256,
  type WorkItem,
  type WorkItemSchemaCatalogEntry,
} from "../../src/core/contracts.ts";
import { admitSignedTaskBlockForSchema, parseSignedTaskBlockFromPlan } from "../../src/core/execution.ts";
import { artifactDirectEditIsAllowed } from "../../src/core/lifecycle.ts";
import type { SettledStageWriteFence } from "../../src/core/stage-admission";
import type { MaterialPresentationState } from "../../src/core/workflow-observation";
import {
  DocumentationGitAction,
  DocumentationGitFeedback,
  DocumentationGitReview,
  documentationGitTone,
  errorText,
  repositoryPathForGit,
  useDocumentationGitProjection,
} from "./documentation-git.tsx";
import * as api from "./http.ts";
import { MarkdownEditor } from "./MarkdownEditor.tsx";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchDocument } from "./primitives/WorkbenchDocument.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus, type WorkbenchStatusTone } from "./primitives/WorkbenchStatus.tsx";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";
import { lifecycleArtifactLabel, materialPresentationStateLabel } from "./workbench-presentation.ts";

// The accepted-save toast is document-local and out of flow: its anchor and
// overlay positions use inline geometry so the source body never shifts when
// the toast appears or disappears. Visual styling reuses existing status/theme
// classes through WorkbenchStatus; no notification framework or theme.css edit.
const SOURCE_SAVE_TOAST_ANCHOR_STYLE = { position: "relative" } as const;
const SOURCE_SAVE_TOAST_STYLE = {
  position: "absolute",
  insetBlockStart: 0,
  insetInlineEnd: 0,
  padding: "var(--spacing-2) var(--spacing-4)",
  pointerEvents: "none",
  zIndex: 1,
} as const;

const materialMaturityTone = (state: MaterialPresentationState): WorkbenchStatusTone => {
  switch (state.tag) {
    case "CURRENT":
      return "success";
    case "STALE":
    case "UPDATED_VALIDATION_REQUIRED":
      return "warning";
    case "DRAFT":
    case "HISTORICAL":
    case "SIGNED_LOCKED":
      return "neutral";
  }
};

const DocumentMaturity = ({ state }: Readonly<{ state: MaterialPresentationState }>) => (
  <span data-testid="document-maturity">
    <WorkbenchStatus tone={materialMaturityTone(state)} label={materialPresentationStateLabel(state)} />
  </span>
);

const decodeCanonicalMarkdown = (bytes: Uint8Array): string | null => {
  try {
    const parsed = MarkdownTextSchema.safeParse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

const humanKindLabel = (kind: WorkItemSchemaCatalogEntry["kind"]): string =>
  kind.charAt(0) + kind.slice(1).toLowerCase();

export const SourceDocumentMaterial = ({
  workItem,
  readOnly = false,
  proposedBodyMarkdown = null,
  settledWriteFence = null,
  mutationsDisabled = false,
  authoringLocked = false,
  authoringBlockedReason,
  onDirtyChange,
  onContextDocumentChange,
  onMutationError,
}: Readonly<{
  workItem: WorkItem;
  readOnly?: boolean;
  // CL-SD05: exact wording proposed in the current dialogue. It is loaded into
  // the one body-only editor for explicit review; the editor still saves with
  // the current complete-file expected hash and its own conflict feedback.
  proposedBodyMarkdown?: string | null;
  settledWriteFence?: SettledStageWriteFence | null;
  mutationsDisabled?: boolean;
  authoringLocked?: boolean;
  authoringBlockedReason?: string;
  onDirtyChange: (dirty: boolean) => void;
  onContextDocumentChange: (path: string | null, sha256: Sha256 | null, artifactId?: ArtifactRef["id"] | null) => void;
  onMutationError?: (error: unknown) => void;
}>) => {
  const queryClient = useQueryClient();
  const [dirty, setDirty] = useState(false);
  const [acceptedSave, setAcceptedSave] = useState(false);
  const acceptedSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAcceptedSaveToast = useCallback((): void => {
    if (acceptedSaveTimer.current !== null) {
      clearTimeout(acceptedSaveTimer.current);
      acceptedSaveTimer.current = null;
    }
    setAcceptedSave(false);
  }, []);

  const showAcceptedSaveToast = useCallback((): void => {
    clearAcceptedSaveToast();
    setAcceptedSave(true);
    acceptedSaveTimer.current = setTimeout(() => {
      acceptedSaveTimer.current = null;
      setAcceptedSave(false);
    }, 4000);
  }, [clearAcceptedSaveToast]);

  // Navigation (different WorkItem) or a newly proposed body clears any prior
  // success feedback so it is never shown against unrelated material.
  useEffect(() => {
    clearAcceptedSaveToast();
  }, [workItem.id, proposedBodyMarkdown, clearAcceptedSaveToast]);

  useEffect(
    () => () => {
      if (acceptedSaveTimer.current !== null) clearTimeout(acceptedSaveTimer.current);
    },
    [],
  );

  const sourceReadOnly =
    readOnly ||
    authoringLocked ||
    workItem.stage === "EXECUTION" ||
    workItem.stage === "AWAITING_ACCEPTANCE" ||
    workItem.stage === "COMPLETE";
  const git = useDocumentationGitProjection(workItem, dirty, repositoryPathForGit(workItem, null));
  const schemasQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemSchemas,
    queryFn: api.listWorkItemSchemas,
  });
  const selectedRepositoryPath = git.sourceQuery.data?.path ?? workItem.sourcePath;
  useEffect(() => {
    onContextDocumentChange(selectedRepositoryPath, git.sourceQuery.data?.sha256 ?? null);
  }, [git.sourceQuery.data?.sha256, onContextDocumentChange, selectedRepositoryPath]);

  if (git.sourceQuery.isPending || schemasQuery.isPending) {
    return (
      <div className="order-document-material" data-testid="source-document-material">
        <WorkbenchState kind="loading" title="Loading work request…" />
      </div>
    );
  }

  if (
    (git.sourceQuery.isError && !dirty) ||
    git.sourceQuery.data === undefined ||
    schemasQuery.isError ||
    schemasQuery.data === undefined
  ) {
    return (
      <div className="order-document-material" data-testid="source-document-material">
        <WorkbenchState
          kind="error"
          title="Work request unavailable"
          description={errorText(git.sourceQuery.error ?? schemasQuery.error)}
        />
      </div>
    );
  }

  const source = git.sourceQuery.data;
  const sourceSchema = schemasQuery.data.find((schema) => schema.schemaId === source.metadata.schemaId);
  if (sourceSchema === undefined) {
    return (
      <div className="order-document-material" data-testid="source-document-material">
        <WorkbenchState
          kind="error"
          title="Work request schema unavailable"
          description="The current Work request schema is not present in the governed schema catalog."
        />
      </div>
    );
  }

  // The merged toolbar owns identity; source Git controls stay beside the
  // Markdown controls instead of creating another persistent header.
  return (
    <div
      className="order-document-material"
      data-testid="source-document-material"
      style={SOURCE_SAVE_TOAST_ANCHOR_STYLE}
    >
      <WorkbenchDocument
        title="Work request"
        omitHeader
        details={{
          label: "Work request context",
          content: (
            <WorkbenchFacts
              label="Work request context"
              items={[
                ...(sourceReadOnly ? [{ id: "access", label: "Access", value: "Read-only" }] : []),
                {
                  id: "work-type",
                  label: "Work type",
                  value: humanKindLabel(sourceSchema.kind),
                },
                {
                  id: "project",
                  label: "Project",
                  value: source.metadata.projectId,
                },
                {
                  id: "concerns",
                  label: "Concerns",
                  value: source.metadata.concernIds.length === 0 ? "—" : source.metadata.concernIds.join(", "),
                },
                {
                  id: "repository-path",
                  label: "Repository path",
                  value: source.path,
                },
                {
                  id: "workitem-documents",
                  label: "WorkItem documents",
                  value: git.workItemDirectory,
                },
              ]}
            />
          ),
        }}
        content={
          <>
            {proposedBodyMarkdown === null ? null : (
              <WorkbenchNotice
                tone="info"
                title="Proposed wording from the current conversation"
                description="Review the document and save explicitly; no authority has changed."
              />
            )}
            <MarkdownEditor
              key={`source-${workItem.id}${proposedBodyMarkdown === null ? "" : "-proposed"}`}
              sourceLabel="WorkItem source"
              sha256={source.sha256}
              markdown={proposedBodyMarkdown ?? source.bodyMarkdown}
              readOnly={sourceReadOnly}
              toolbarAccessory={
                sourceReadOnly ? undefined : (
                  <DocumentationGitAction dirty={dirty} projection={git} mutationsDisabled={mutationsDisabled} />
                )
              }
              saveDisabled={mutationsDisabled || git.sourceQuery.isError}
              currentReadbackUnavailable={git.sourceQuery.isError}
              saveConsequence={
                workItem.stage === "IDEA"
                  ? undefined
                  : "Saving changes preserves your selected phase and invalidates affected material and approval. Prior material remains available for inspection."
              }
              onDirtyChange={(value) => {
                setDirty(value);
                onDirtyChange(value);
              }}
              onSave={async (expectedSha256, value) => {
                // A new save supersedes any prior success feedback immediately;
                // stale/conflict/blocker/error material stays in its own owner.
                clearAcceptedSaveToast();
                try {
                  const result =
                    settledWriteFence === null
                      ? await api.saveWorkItemSourceBody(workItem.id, {
                          expectedSha256,
                          bodyMarkdown: value,
                        })
                      : await api.saveWorkItemSourceBody(workItem.id, {
                          expectedSha256,
                          bodyMarkdown: value,
                          ...settledWriteFence,
                        });
                  if (result.tag === "UPDATED") showAcceptedSaveToast();
                  return result;
                } catch (error) {
                  onMutationError?.(error);
                  throw error;
                } finally {
                  await invalidateWorkbenchMutation(queryClient, workItem.id);
                }
              }}
            />
            {sourceReadOnly ? null : <DocumentationGitFeedback projection={git} />}
            {!readOnly && mutationsDisabled ? (
              <WorkbenchNotice
                tone="info"
                title="Document authoring is unavailable"
                description={
                  authoringBlockedReason ??
                  "Document authoring is unavailable while the current workflow state is reconciled."
                }
              />
            ) : null}
          </>
        }
      />
      {sourceReadOnly ? null : <DocumentationGitReview projection={git} />}
      <div role="status" aria-live="polite" style={SOURCE_SAVE_TOAST_STYLE}>
        {acceptedSave ? <WorkbenchStatus tone="success" label="Work request saved" /> : null}
      </div>
    </div>
  );
};

export const LifecycleDocumentMaterial = ({
  workItem,
  artifactId,
  materialState,
  settledWriteFence = null,
  readOnly = false,
  mutationsDisabled = false,
  authoringBlockedReason,
  onDirtyChange,
  onOpenArtifactEvidence,
  onContextDocumentChange,
  onMutationError,
  onSaved,
  embeddedReadOnly = false,
  historicalArtifact,
}: Readonly<{
  workItem: WorkItem;
  artifactId: ArtifactRef["id"];
  materialState: MaterialPresentationState | null;
  settledWriteFence?: SettledStageWriteFence | null;
  readOnly?: boolean;
  mutationsDisabled?: boolean;
  authoringBlockedReason?: string;
  embeddedReadOnly?: boolean;
  historicalArtifact?: ArtifactRef;
  onDirtyChange: (dirty: boolean) => void;
  onOpenArtifactEvidence: (artifactId: ArtifactRef["id"]) => void;
  onContextDocumentChange: (path: string | null, sha256: Sha256 | null, artifactId?: ArtifactRef["id"] | null) => void;
  onMutationError?: (error: unknown) => void;
  onSaved?: (artifact: ArtifactRef) => void;
}>) => {
  const queryClient = useQueryClient();
  const [dirty, setDirty] = useState(false);

  const artifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.lifecycleArtifacts(workItem.id),
    queryFn: () => api.listLifecycleArtifacts(workItem.id),
    enabled: historicalArtifact === undefined,
  });
  const observedArtifact =
    historicalArtifact ?? (artifactsQuery.data ?? []).find((artifact) => artifact.id === artifactId) ?? null;
  const contentQuery = useQuery({
    queryKey: workbenchQueryKeys.artifactContent(observedArtifact?.id ?? null),
    queryFn: () => {
      if (observedArtifact === null) {
        throw new TypeError("lifecycle artifact selection required");
      }
      return api.readArtifactContent(observedArtifact.id);
    },
    enabled: observedArtifact !== null,
  });
  // Retain only the last successfully observed exact artifact and its bytes,
  // never relabel those bytes with a newly selected ArtifactRef or hash.
  const retainedDocument = useRef<Readonly<{ artifact: ArtifactRef; bytes: Uint8Array }> | null>(null);
  const retained = retainedDocument.current;
  const sameDocumentOwner =
    retained === null ||
    (observedArtifact !== null &&
      observedArtifact.workItemId === retained.artifact.workItemId &&
      observedArtifact.repositoryPath === retained.artifact.repositoryPath &&
      observedArtifact.role === retained.artifact.role);
  const currentDocument =
    observedArtifact !== null &&
    contentQuery.isSuccess &&
    (historicalArtifact !== undefined || artifactsQuery.isSuccess) &&
    (!dirty || sameDocumentOwner)
      ? { artifact: observedArtifact, bytes: contentQuery.data }
      : null;
  useEffect(() => {
    if (currentDocument !== null) retainedDocument.current = currentDocument;
  }, [
    observedArtifact,
    contentQuery.data,
    contentQuery.isSuccess,
    artifactsQuery.isSuccess,
    historicalArtifact,
    dirty,
    sameDocumentOwner,
  ]);
  const retainingDirtyDocument =
    dirty && currentDocument === null && retained !== null && retained.artifact.workItemId === workItem.id;
  const document = currentDocument ?? (retainingDirtyDocument ? retained : null);
  const selectedArtifact = document?.artifact ?? observedArtifact;
  const selectedRepositoryPath = selectedArtifact?.repositoryPath ?? null;
  const git = useDocumentationGitProjection(workItem, dirty, repositoryPathForGit(workItem, selectedRepositoryPath));

  useEffect(() => {
    onContextDocumentChange(
      selectedArtifact?.repositoryPath ?? null,
      selectedArtifact?.sha256 ?? null,
      selectedArtifact?.id ?? null,
    );
  }, [onContextDocumentChange, selectedArtifact?.id, selectedArtifact?.repositoryPath, selectedArtifact?.sha256]);

  if (
    document === null &&
    ((historicalArtifact === undefined && artifactsQuery.isPending) ||
      (observedArtifact !== null && contentQuery.isPending))
  ) {
    return (
      <div className="order-document-material" data-testid="lifecycle-document-material">
        <WorkbenchState kind="loading" title="Loading lifecycle document…" />
      </div>
    );
  }

  if (document === null && ((historicalArtifact === undefined && artifactsQuery.isError) || contentQuery.isError)) {
    const error = historicalArtifact === undefined ? (artifactsQuery.error ?? contentQuery.error) : contentQuery.error;
    return (
      <div className="order-document-material" data-testid="lifecycle-document-material">
        <WorkbenchState kind="error" title="Lifecycle document unavailable" description={errorText(error)} />
      </div>
    );
  }

  if (selectedArtifact === null || document === null) {
    return (
      <div className="order-document-material" data-testid="lifecycle-document-material">
        <WorkbenchState kind="empty" title="Lifecycle document is no longer current" />
      </div>
    );
  }

  const contentBytes = document.bytes;
  const markdown = decodeCanonicalMarkdown(contentBytes);
  const planTasks =
    selectedArtifact.role === "PLAN"
      ? (() => {
          try {
            return {
              block: admitSignedTaskBlockForSchema(workItem.schemaId, parseSignedTaskBlockFromPlan(contentBytes)),
              error: null,
            };
          } catch (error) {
            return { block: null, error: errorText(error) };
          }
        })()
      : null;
  const artifactReadOnly =
    readOnly ||
    historicalArtifact !== undefined ||
    retainingDirtyDocument ||
    materialState === null ||
    materialState?.tag === "HISTORICAL" ||
    materialState?.tag === "SIGNED_LOCKED" ||
    !artifactDirectEditIsAllowed(workItem, selectedArtifact);
  const title = `${lifecycleArtifactLabel(selectedArtifact.role)} document`;
  const description =
    embeddedReadOnly && artifactReadOnly
      ? "Read-only supporting governed document."
      : mutationsDisabled && !readOnly && authoringBlockedReason !== undefined
        ? authoringBlockedReason
        : artifactReadOnly
          ? "Read-only in the current lifecycle state."
          : "Canonical governed lifecycle document.";

  const gitStatus = artifactReadOnly ? (
    <WorkbenchStatus tone="neutral" label="Read-only" />
  ) : (
    <span data-testid="document-git-state">
      <WorkbenchStatus tone={documentationGitTone(dirty, git)} label={git.statusLabel} />
    </span>
  );

  const documentContent =
    markdown === null ? (
      <WorkbenchNotice
        tone="warning"
        title="Lifecycle document is not canonical editable Markdown"
        description={
          <span>
            The exact bytes remain inspection-only and will not be normalized or overwritten.
            <span className="order-inline-actions">
              <WorkbenchAction
                label="Inspect exact bytes"
                onClick={() => onOpenArtifactEvidence(selectedArtifact.id)}
              />
            </span>
          </span>
        }
      />
    ) : (
      <>
        <MarkdownEditor
          sourceLabel={title}
          sha256={selectedArtifact.sha256}
          markdown={markdown}
          readOnly={artifactReadOnly}
          saveDisabled={mutationsDisabled || retainingDirtyDocument}
          currentReadbackUnavailable={retainingDirtyDocument}
          saveConsequence="Saving changes preserves your selected phase and invalidates affected material and approval. Prior material remains available for inspection."
          onDirtyChange={(value) => {
            setDirty(value);
            onDirtyChange(value);
          }}
          onSave={async (expectedSha256, value) => {
            let result: Awaited<ReturnType<typeof api.saveArtifactContent>>;
            try {
              result = await api.saveArtifactContent(selectedArtifact.id, {
                expectedSha256,
                markdown: value,
                ...(settledWriteFence ?? {}),
              });
            } catch (error) {
              onMutationError?.(error);
              throw error;
            } finally {
              await invalidateWorkbenchMutation(queryClient, workItem.id);
            }
            if (result.tag === "UPDATED" && onSaved !== undefined) {
              const savedHash = result.sha256;
              const current =
                queryClient.getQueryData<readonly ArtifactRef[]>(workbenchQueryKeys.lifecycleArtifacts(workItem.id)) ??
                [];
              const matches = current.filter(
                (artifact) =>
                  artifact.workItemId === workItem.id &&
                  artifact.role === selectedArtifact.role &&
                  artifact.repositoryPath === selectedArtifact.repositoryPath &&
                  artifact.authorityLayer === selectedArtifact.authorityLayer &&
                  artifact.sha256 === savedHash,
              );
              if (matches.length !== 1) throw new TypeError("saved document current identity is unavailable");
              onSaved(matches[0]!);
            }
            return result;
          }}
        />
        {artifactReadOnly ? null : <DocumentationGitFeedback projection={git} />}
      </>
    );

  return (
    <div className="order-document-material" data-testid="lifecycle-document-material">
      <WorkbenchDocument
        title={title}
        description={description}
        status={
          <>
            {materialState === null ? null : <DocumentMaturity state={materialState} />}
            {gitStatus}
          </>
        }
        action={
          artifactReadOnly ? undefined : (
            <DocumentationGitAction dirty={dirty} projection={git} mutationsDisabled={mutationsDisabled} />
          )
        }
        details={{
          label: "Document location",
          content: (
            <>
              <WorkbenchFacts
                label="Document location"
                items={[
                  {
                    id: "repository-path",
                    label:
                      selectedArtifact.orderSource === undefined ? "Repository path" : "Order source path (read-only)",
                    value: selectedArtifact.repositoryPath,
                  },
                  ...(selectedArtifact.orderSource === undefined
                    ? [
                        {
                          id: "workitem-documents",
                          label: "WorkItem documents",
                          value: git.workItemDirectory,
                        },
                      ]
                    : [
                        { id: "order-ref", label: "Order authority", value: selectedArtifact.orderSource.ref },
                        {
                          id: "order-version",
                          label: "Versioned owner",
                          value: selectedArtifact.orderSource.ownerVersion,
                        },
                        { id: "order-commit", label: "Order source commit", value: selectedArtifact.gitCommit },
                      ]),
                ]}
              />
              {planTasks === null ? null : planTasks.block === null ? (
                <WorkbenchState
                  kind="error"
                  title="PLAN task inspection unavailable"
                  description={planTasks.error ?? undefined}
                />
              ) : (
                <div data-testid="plan-task-inspection">
                  {planTasks.block.tasks.map((task) => (
                    <WorkbenchFacts
                      key={task.id}
                      label={`Task ${task.id}`}
                      items={[
                        { id: "objective", label: "Objective", value: task.objective, emphasis: "strong" },
                        { id: "dependencies", label: "Dependencies", value: task.dependsOn.join(", ") || "None" },
                        { id: "scope", label: "Scope", value: task.scope.join(", ") || "None" },
                        { id: "exclusions", label: "Exclusions", value: task.exclusions.join(", ") || "None" },
                        {
                          id: "forecast",
                          label: "Expected change surface (forecast)",
                          value: task.changeSurface.join(", ") || "None",
                        },
                        { id: "acceptance", label: "Acceptance", value: task.acceptanceRefs.join(", ") || "None" },
                        { id: "gates", label: "Gates", value: task.gateIds.join(", ") || "None" },
                        { id: "authority", label: "Authority", value: task.authorityRefs.join(", ") || "None" },
                        { id: "concerns", label: "Concerns", value: task.concernIds.join(", ") || "None" },
                      ]}
                    />
                  ))}
                </div>
              )}
            </>
          ),
        }}
        content={documentContent}
      />
      {artifactReadOnly ? null : <DocumentationGitReview projection={git} />}
    </div>
  );
};

export const ReadOnlyLifecycleDocumentMaterial = (
  props: Readonly<{
    workItem: WorkItem;
    artifactId: ArtifactRef["id"];
    materialState: MaterialPresentationState | null;
    onOpenArtifactEvidence: (artifactId: ArtifactRef["id"]) => void;
    onContextDocumentChange: (
      path: string | null,
      sha256: Sha256 | null,
      artifactId?: ArtifactRef["id"] | null,
    ) => void;
    embeddedReadOnly?: boolean;
    historicalArtifact?: ArtifactRef;
  }>,
) => <LifecycleDocumentMaterial {...props} readOnly onDirtyChange={() => {}} />;
