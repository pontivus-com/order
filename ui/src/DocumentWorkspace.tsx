import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  MarkdownTextSchema,
  type ArtifactRef,
  type Sha256,
  type WorkItem,
  type WorkItemDocumentGitPathStatus,
  type WorkItemDocumentationGitStatus,
  type WorkItemSchemaCatalogEntry,
} from "../../src/core/contracts.ts";
import { admitSignedTaskBlockForSchema, parseSignedTaskBlockFromPlan } from "../../src/core/execution.ts";
import {
  artifactDirectEditIsAllowed,
  artifactReturnOwner,
  latestCurrentStageRun,
  type MaterialPresentationState,
} from "../../src/core/lifecycle.ts";
import * as api from "./http.ts";
import {
  invalidateWorkbenchMutation,
  workbenchQueryKeys,
} from "./query-keys.ts";
import { MarkdownEditor } from "./MarkdownEditor.tsx";
import { lifecycleArtifactLabel, materialPresentationStateLabel, workflowPresentation } from "./workbench-presentation.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchDocument } from "./primitives/WorkbenchDocument.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus, type WorkbenchStatusTone } from "./primitives/WorkbenchStatus.tsx";

const materialMaturityTone = (state: MaterialPresentationState): WorkbenchStatusTone => {
  switch (state.tag) {
    case "CURRENT": return "success";
    case "STALE":
    case "UPDATED_VALIDATION_REQUIRED": return "warning";
    case "DRAFT":
    case "HISTORICAL":
    case "SIGNED_LOCKED": return "neutral";
  }
};

const DocumentMaturity = ({ state }: Readonly<{ state: MaterialPresentationState }>) => (
  <span data-testid="document-maturity">
    <WorkbenchStatus tone={materialMaturityTone(state)} label={materialPresentationStateLabel(state)} />
  </span>
);

const errorText = (value: unknown): string =>
  value instanceof Error ? value.message : String(value);

const gitBlockerText = (blocker: string): string => {
  switch (blocker) {
    case "LIFECYCLE_INELIGIBLE":
      return "Documentation can only be saved to Git before Implementation or Complete.";
    case "ACTIVE_RUN":
      return "Finish or cancel the active activity before saving documentation to Git.";
    case "DETACHED_HEAD":
      return "Check out a local branch before saving documentation to Git.";
    case "GIT_OPERATION_ACTIVE":
      return "Finish the in-progress Git operation before saving documentation to Git.";
    case "MISSING_GIT_IDENTITY":
      return "Set repository-local Git user.name and user.email before saving documentation to Git.";
    case "MISSING_DOCUMENT":
      return "A governed WorkItem document is missing.";
    case "IGNORED_DOCUMENT":
      return "A governed WorkItem document is ignored by Git.";
    case "UNMERGED_DOCUMENT":
      return "Resolve the unmerged governed document before saving documentation to Git.";
    default:
      return blocker;
  }
};

const decodeCanonicalMarkdown = (bytes: Uint8Array): string | null => {
  try {
    const parsed = MarkdownTextSchema.safeParse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

const committablePath = (
  path: WorkItemDocumentGitPathStatus,
): boolean =>
  path.state === "MODIFIED" ||
  path.state === "UNTRACKED" ||
  path.state === "DELETED";

const useDocumentationGitProjection = (
  workItem: WorkItem,
  dirty: boolean,
  selectedRepositoryPath: string | null,
) => {
  const queryClient = useQueryClient();
  // The canonical status observed when consent begins owns both the review
  // content and the exact command. A query refresh cannot retarget consent.
  const [reviewedStatus, setReviewedStatus] = useState<WorkItemDocumentationGitStatus | null>(null);
  const reviewStatus = reviewedStatus?.workItemId === workItem.id ? reviewedStatus : null;

  const sourceQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemSource(workItem.id),
    queryFn: () => api.getWorkItemSource(workItem.id),
  });
  const statusQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemDocumentationGitStatus(workItem.id),
    queryFn: () => api.getWorkItemDocumentationGitStatus(workItem.id),
  });

  const changedPaths =
    statusQuery.data?.paths.filter((path) => path.state !== "MATCHES_HEAD") ?? [];
  const selectedPath = selectedRepositoryPath === null
    ? null
    : statusQuery.data?.paths.find(
        (path) => path.repositoryPath === selectedRepositoryPath,
      ) ?? null;
  const sourcePath = sourceQuery.data?.path ?? workItem.sourcePath;
  const workItemDirectory = sourcePath.includes("/")
    ? sourcePath.slice(0, sourcePath.lastIndexOf("/"))
    : sourcePath;

  const statusLabel = dirty
    ? "Unsaved edits"
    : statusQuery.isPending
      ? "Checking Git…"
      : statusQuery.isError || statusQuery.data === undefined
        ? "Git state unavailable"
        : changedPaths.length === 0
          ? "Saved to Git"
          : "Saved to project, not Git";

  const invalidateDocumentation = (): Promise<void> =>
    invalidateWorkbenchMutation(queryClient, workItem.id);

  const commit = useMutation({
    mutationFn: async (status: WorkItemDocumentationGitStatus) => {
      if (status.workItemId !== workItem.id || status.blockers.length > 0 ||
          !status.paths.some(committablePath)) {
        throw new TypeError("Review the current documentation changes before saving to Git.");
      }
      return api.commitWorkItemDocumentation(workItem.id, {
        expectedHeadCommit: status.headCommit,
        expectedPaths: status.paths
          .filter(committablePath)
          .map((path) => ({
            repositoryPath: path.repositoryPath,
            sha256: path.state === "DELETED" ? null : path.workingTreeSha256,
          })),
      });
    },
    onSuccess: async () => {
      setReviewedStatus(null);
      await invalidateDocumentation();
    },
    onError: invalidateDocumentation,
  });

  const openReview = (): void => {
    const status = statusQuery.data;
    if (dirty || status === undefined || status.workItemId !== workItem.id ||
        status.blockers.length > 0 || !status.paths.some(committablePath) || commit.isPending) return;
    commit.reset();
    setReviewedStatus(status);
  };
  const closeReview = (): void => {
    if (!commit.isPending) setReviewedStatus(null);
  };

  return {
    changedPaths,
    commit,
    reviewStatus,
    selectedPath,
    openReview,
    closeReview,
    sourceQuery,
    statusLabel,
    statusQuery,
    workItemDirectory,
  };
};

type DocumentationGitProjection = ReturnType<
  typeof useDocumentationGitProjection
>;

const documentationGitTone = (
  dirty: boolean,
  projection: DocumentationGitProjection,
): "warning" | "danger" | "success" | "info" =>
  dirty
    ? "warning"
    : projection.statusQuery.isError
      ? "danger"
      : projection.statusQuery.data === undefined
        ? "info"
        : projection.changedPaths.length === 0
          ? "success"
          : "info";

const DocumentationGitAction = ({
  dirty,
  projection,
  mutationsDisabled = false,
}: Readonly<{
  dirty: boolean;
  projection: DocumentationGitProjection;
  mutationsDisabled?: boolean;
}>) => {
  const blockers = projection.statusQuery.data?.blockers ?? [];
  return (
    <span data-testid="document-git-controls" className="order-document-git-action">
      {projection.changedPaths.length === 0 ? null : (
        <WorkbenchAction
          label="Save documentation to Git"
          tone="primary"
          disabled={
            mutationsDisabled ||
            dirty ||
            projection.statusQuery.data === undefined ||
            blockers.length > 0 ||
            projection.commit.isPending
          }
          loading={projection.commit.isPending}
          onClick={projection.openReview}
        />
      )}
    </span>
  );
};

const DocumentationGitFeedback = ({
  projection,
}: Readonly<{ projection: DocumentationGitProjection }>) => {
  const blockers = projection.statusQuery.data?.blockers ?? [];
  return projection.statusQuery.isError ||
    blockers.length > 0 ||
    projection.commit.error ? (
    <div className="order-document-git-feedback">
      {projection.statusQuery.isError ? (
        <WorkbenchNotice
          tone="danger"
          title="Git state unavailable"
          description={errorText(projection.statusQuery.error)}
        />
      ) : null}
      {blockers.map((blocker) => (
        <WorkbenchNotice
          key={blocker}
          tone="warning"
          title="Documentation cannot be saved to Git"
          description={gitBlockerText(blocker)}
        />
      ))}
      {projection.reviewStatus === null && projection.commit.error ? (
        <WorkbenchNotice
          tone="danger"
          title="Documentation Git save failed"
          description={errorText(projection.commit.error)}
        />
      ) : null}
    </div>
  ) : null;
};

const DocumentationGitReview = ({
  projection,
}: Readonly<{ projection: DocumentationGitProjection }>) => {
  const reviewed = projection.reviewStatus;
  return (
    <WorkbenchConfirmation
      kind="safety"
      open={reviewed !== null}
      onOpenChange={(open) => { if (!open) projection.closeReview(); }}
      title="Save WorkItem documentation to Git?"
      description={<>
        <p>Only the reviewed WorkItem documentation changes listed below will be committed. Other repository files remain unchanged.</p>
        {reviewed?.branch == null ? null : <p>Branch: {reviewed.branch}</p>}
        {reviewed?.authorName == null || reviewed.authorEmail == null ? null : (
          <p>Commit author: {reviewed.authorName} ({reviewed.authorEmail})</p>
        )}
        <ul className="order-document-reviewed-paths">
          {reviewed?.paths.filter(committablePath).map((path) => (
            <li key={path.repositoryPath}><code>{path.repositoryPath}</code><span>{"[" + path.state + "]"}</span></li>
          ))}
        </ul>
        {projection.commit.error === null ? null : (
          <WorkbenchNotice tone="danger" title="Documentation Git save failed"
            description={errorText(projection.commit.error) + " Close this review and inspect the current changes before trying again."} />
        )}
      </>}
      confirmLabel="Save documentation to Git"
      pending={projection.commit.isPending}
      onConfirm={() => {
        if (reviewed !== null) projection.commit.mutate(reviewed);
      }}
    />
  );
};

const repositoryPathForGit = (
  workItem: WorkItem,
  selectedRepositoryPath: string | null,
): string => selectedRepositoryPath ?? workItem.sourcePath;

const humanKindLabel = (
  kind: WorkItemSchemaCatalogEntry["kind"],
): string => kind.charAt(0) + kind.slice(1).toLowerCase();

export const SourceDocumentMaterial = ({
  workItem,
  readOnly = false,
  proposedBodyMarkdown = null,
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
  mutationsDisabled?: boolean;
  authoringLocked?: boolean;
  authoringBlockedReason?: string;
  onDirtyChange: (dirty: boolean) => void;
  onContextDocumentChange: (
    path: string | null,
    sha256: Sha256 | null,
    artifactId?: ArtifactRef["id"] | null,
  ) => void;
  onMutationError?: (error: unknown) => void;
}>) => {
  const queryClient = useQueryClient();
  const [dirty, setDirty] = useState(false);
  const sourceReadOnly =
    readOnly ||
    authoringLocked ||
    workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE" ||
    workItem.stage === "COMPLETE";
  const git = useDocumentationGitProjection(
    workItem,
    dirty,
    repositoryPathForGit(workItem, null),
  );
  const schemasQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemSchemas,
    queryFn: api.listWorkItemSchemas,
  });
  const selectedRepositoryPath =
    git.sourceQuery.data?.path ?? workItem.sourcePath;
  // CL-SD05: the settled-owner fence reuses the Workbench's existing Run/event
  // observations (same query keys), never a local lifecycle store.
  const runsQuery = useQuery({
    queryKey: workbenchQueryKeys.runs(workItem.id),
    queryFn: () => api.listRuns(workItem.id),
  });
  const currentRunId = latestCurrentStageRun(workItem, runsQuery.data ?? [])?.id ?? null;
  const runEventsQuery = useQuery({
    queryKey: workbenchQueryKeys.runEvents(currentRunId),
    queryFn: () => currentRunId === null ? [] : api.listRunEvents(currentRunId, 0),
    enabled: currentRunId !== null,
  });

  useEffect(() => {
    onContextDocumentChange(
      selectedRepositoryPath,
      git.sourceQuery.data?.sha256 ?? null,
    );
  }, [
    git.sourceQuery.data?.sha256,
    onContextDocumentChange,
    selectedRepositoryPath,
  ]);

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
  const sourceSchema = schemasQuery.data.find(
    (schema) => schema.schemaId === source.metadata.schemaId,
  );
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

  const gitStatus = sourceReadOnly ? (
    <WorkbenchStatus tone="neutral" label="Read-only" />
  ) : (
    <span data-testid="document-git-state">
      <WorkbenchStatus
        tone={documentationGitTone(dirty, git)}
        label={git.statusLabel}
      />
    </span>
  );

  // Only a confirmed conversational wording change carries the four-field
  // fence; an ordinary Save keeps the historical two-field body shape.
  const settledFence = proposedBodyMarkdown !== null &&
    workItem.status === "ACTIVE" &&
    (workItem.stage === "R1" || workItem.stage === "R2" ||
      workItem.stage === "DESIGN" || workItem.stage === "PLAN") &&
    currentRunId !== null && runsQuery.isSuccess && runEventsQuery.isSuccess
    ? {
        expectedStage: workItem.stage,
        expectedRunId: currentRunId,
        expectedRunEventSequence: (runEventsQuery.data ?? [])
          .reduce((max, event) => Math.max(max, event.sequence), 0),
        discardProposalEventId: (runEventsQuery.data ?? []).findLast((event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
          event.event.disposition === "REJECTED")?.id ?? null,
      }
    : null;

  return (
    <div className="order-document-material" data-testid="source-document-material">
      <WorkbenchDocument
        title="Work request"
        description={
          readOnly
            ? "Read-only supporting Work request context."
            : workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE" || workItem.stage === "COMPLETE"
              ? "Read-only in execution/completed state."
              : mutationsDisabled
                ? authoringBlockedReason ?? "Document authoring is unavailable while the current workflow state is reconciled."
                : "Canonical human-authored work definition."
        }
        status={gitStatus}
        action={
          sourceReadOnly ? undefined : (
            <DocumentationGitAction
              dirty={dirty}
              projection={git}
              mutationsDisabled={mutationsDisabled}
            />
          )
        }
        details={{
          label: "Work request context",
          content: (
            <WorkbenchFacts
              label="Work request context"
              items={[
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
                value:
                  source.metadata.concernIds.length === 0
                    ? "—"
                    : source.metadata.concernIds.join(", "),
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
            {sourceReadOnly ? null : <DocumentationGitFeedback projection={git} />}
            {proposedBodyMarkdown === null ? null : (
              <WorkbenchNotice
                tone="info"
                title="Proposed wording from the current conversation"
                description="Review the exact body below and save it explicitly. Nothing has been written and no authority has changed."
              />
            )}
            <MarkdownEditor
              key={"source-" + workItem.id + (proposedBodyMarkdown === null ? "" : "-proposed")}
              sourceLabel="WorkItem source"
              sha256={source.sha256}
              markdown={proposedBodyMarkdown ?? source.bodyMarkdown}
              readOnly={sourceReadOnly}
              saveDisabled={mutationsDisabled || git.sourceQuery.isError}
              currentReadbackUnavailable={git.sourceQuery.isError}
              saveConsequence={workItem.stage === "IDEA" ? undefined : "Saving a changed Work request returns workflow ownership to Research and invalidates affected downstream conformance. Prior material remains available for inspection."}
              onDirtyChange={(value) => {
                setDirty(value);
                onDirtyChange(value);
              }}
              onSave={async (expectedSha256, value) => {
                try {
                  if (settledFence === null) {
                    return await api.saveWorkItemSourceBody(workItem.id, {
                      expectedSha256,
                      bodyMarkdown: value,
                    });
                  }
                  return await api.saveWorkItemSourceBody(workItem.id, {
                    expectedSha256,
                    bodyMarkdown: value,
                    ...settledFence,
                  });
                } catch (error) {
                  onMutationError?.(error);
                  throw error;
                } finally {
                  await invalidateWorkbenchMutation(queryClient, workItem.id);
                }
              }}
            />
          </>
        }
      />
      {sourceReadOnly ? null : <DocumentationGitReview projection={git} />}
    </div>
  );
};

export const LifecycleDocumentMaterial = ({
  workItem,
  artifactId,
  materialState,
  readOnly = false,
  mutationsDisabled = false,
  authoringBlockedReason,
  onDirtyChange,
  onOpenArtifactEvidence,
  onContextDocumentChange,
  onMutationError,
  embeddedReadOnly = false,
  historicalArtifact,
}: Readonly<{
  workItem: WorkItem;
  artifactId: ArtifactRef["id"];
  materialState: MaterialPresentationState | null;
  readOnly?: boolean;
  mutationsDisabled?: boolean;
  authoringBlockedReason?: string;
  embeddedReadOnly?: boolean;
  historicalArtifact?: ArtifactRef;
  onDirtyChange: (dirty: boolean) => void;
  onOpenArtifactEvidence: (artifactId: ArtifactRef["id"]) => void;
  onContextDocumentChange: (
    path: string | null,
    sha256: Sha256 | null,
    artifactId?: ArtifactRef["id"] | null,
  ) => void;
  onMutationError?: (error: unknown) => void;
}>) => {
  const queryClient = useQueryClient();
  const [dirty, setDirty] = useState(false);

  const artifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.lifecycleArtifacts(workItem.id),
    queryFn: () => api.listLifecycleArtifacts(workItem.id),
    enabled: historicalArtifact === undefined,
  });
  const observedArtifact =
    historicalArtifact ??
    (artifactsQuery.data ?? []).find((artifact) => artifact.id === artifactId) ??
    null;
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
  const sameDocumentOwner = retained === null || (observedArtifact !== null &&
    observedArtifact.workItemId === retained.artifact.workItemId &&
    observedArtifact.repositoryPath === retained.artifact.repositoryPath &&
    observedArtifact.role === retained.artifact.role);
  const currentDocument = observedArtifact !== null && contentQuery.isSuccess &&
      (historicalArtifact !== undefined || artifactsQuery.isSuccess) &&
      (!dirty || sameDocumentOwner)
    ? { artifact: observedArtifact, bytes: contentQuery.data } : null;
  useEffect(() => {
    if (currentDocument !== null) retainedDocument.current = currentDocument;
  }, [observedArtifact, contentQuery.data, contentQuery.isSuccess, artifactsQuery.isSuccess, historicalArtifact, dirty, sameDocumentOwner]);
  const retainingDirtyDocument = dirty && currentDocument === null && retained !== null &&
    retained.artifact.workItemId === workItem.id;
  const document = currentDocument ?? (retainingDirtyDocument ? retained : null);
  const selectedArtifact = document?.artifact ?? observedArtifact;
  const selectedRepositoryPath = selectedArtifact?.repositoryPath ?? null;
  const git = useDocumentationGitProjection(
    workItem,
    dirty,
    repositoryPathForGit(workItem, selectedRepositoryPath),
  );

  useEffect(() => {
    onContextDocumentChange(
      selectedArtifact?.repositoryPath ?? null,
      selectedArtifact?.sha256 ?? null,
      selectedArtifact?.id ?? null,
    );
  }, [
    onContextDocumentChange,
    selectedArtifact?.id,
    selectedArtifact?.repositoryPath,
    selectedArtifact?.sha256,
  ]);

  if (
    document === null && (
      (historicalArtifact === undefined && artifactsQuery.isPending) ||
      (observedArtifact !== null && contentQuery.isPending)
    )
  ) {
    return (
      <div className="order-document-material" data-testid="lifecycle-document-material">
        <WorkbenchState kind="loading" title="Loading lifecycle document…" />
      </div>
    );
  }

  if (
    document === null && (
      (historicalArtifact === undefined && artifactsQuery.isError) ||
      contentQuery.isError
    )
  ) {
    const error = historicalArtifact === undefined
      ? artifactsQuery.error ?? contentQuery.error
      : contentQuery.error;
    return (
      <div className="order-document-material" data-testid="lifecycle-document-material">
        <WorkbenchState
          kind="error"
          title="Lifecycle document unavailable"
          description={errorText(error)}
        />
      </div>
    );
  }

  if (selectedArtifact === null || document === null) {
    return (
      <div className="order-document-material" data-testid="lifecycle-document-material">
        <WorkbenchState
          kind="empty"
          title="Lifecycle document is no longer current"
        />
      </div>
    );
  }

  const contentBytes = document.bytes;
  const markdown = decodeCanonicalMarkdown(contentBytes);
  const planTasks = selectedArtifact.role === "PLAN" ? (() => {
    try {
      return { block: admitSignedTaskBlockForSchema(workItem.schemaId,
        parseSignedTaskBlockFromPlan(contentBytes)), error: null };
    } catch (error) {
      return { block: null, error: errorText(error) };
    }
  })() : null;
  const artifactReadOnly =
    readOnly ||
    historicalArtifact !== undefined ||
    retainingDirtyDocument ||
    materialState === null ||
    materialState?.tag === "DRAFT" ||
    materialState?.tag === "HISTORICAL" ||
    materialState?.tag === "SIGNED_LOCKED" ||
    !artifactDirectEditIsAllowed(workItem, selectedArtifact);
  const title = lifecycleArtifactLabel(selectedArtifact.role) + " document";
  const description = embeddedReadOnly && artifactReadOnly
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
      <WorkbenchStatus
        tone={documentationGitTone(dirty, git)}
        label={git.statusLabel}
      />
    </span>
  );

  const documentContent = markdown === null ? (
    <WorkbenchNotice
      tone="warning"
      title="Lifecycle document is not canonical editable Markdown"
      description={
        <span>
          The exact bytes remain inspection-only and will not be normalized
          or overwritten.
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
      {artifactReadOnly ? null : <DocumentationGitFeedback projection={git} />}
      <MarkdownEditor
        sourceLabel={title}
        sha256={selectedArtifact.sha256}
        markdown={markdown}
        readOnly={artifactReadOnly}
        saveDisabled={mutationsDisabled || retainingDirtyDocument}
        currentReadbackUnavailable={retainingDirtyDocument}
        saveConsequence={"Saving a changed document returns workflow ownership to " + workflowPresentation(artifactReturnOwner(selectedArtifact)).label + " and invalidates affected downstream conformance. Prior material remains available for inspection."}
        onDirtyChange={(value) => {
          setDirty(value);
          onDirtyChange(value);
        }}
        onSave={async (expectedSha256, value) => {
          try {
            return await api.saveArtifactContent(selectedArtifact.id, {
              expectedSha256,
              markdown: value,
            });
          } catch (error) {
            onMutationError?.(error);
            throw error;
          } finally {
            await invalidateWorkbenchMutation(queryClient, workItem.id);
          }
        }}
      />
    </>
  );

  return (
    <div className="order-document-material" data-testid="lifecycle-document-material">
      <WorkbenchDocument
        title={title}
        description={description}
        status={<>
          {materialState === null ? null : <DocumentMaturity state={materialState} />}
          {gitStatus}
        </>}
        action={
          artifactReadOnly ? undefined : (
            <DocumentationGitAction
              dirty={dirty}
              projection={git}
              mutationsDisabled={mutationsDisabled}
            />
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
                label: selectedArtifact.orderSource === undefined ? "Repository path" : "Order source path (read-only)",
                value: selectedArtifact.repositoryPath,
              },
              ...(selectedArtifact.orderSource === undefined ? [{
                id: "workitem-documents",
                label: "WorkItem documents",
                value: git.workItemDirectory,
              }] : [
                {id:"order-ref",label:"Order authority",value:selectedArtifact.orderSource.ref},
                {id:"order-version",label:"Versioned owner",value:selectedArtifact.orderSource.ownerVersion},
                {id:"order-commit",label:"Order source commit",value:selectedArtifact.gitCommit},
              ]),
              ]}
            />
            {planTasks === null ? null : planTasks.block === null ? (
              <WorkbenchState kind="error" title="PLAN task inspection unavailable" description={planTasks.error ?? undefined}/>
            ) : (
              <div data-testid="plan-task-inspection">
                {planTasks.block.tasks.map(task => (
                  <WorkbenchFacts key={task.id} label={"Task " + task.id} items={[
                    {id:"objective",label:"Objective",value:task.objective,emphasis:"strong"},
                    {id:"dependencies",label:"Dependencies",value:task.dependsOn.join(", ")||"None"},
                    {id:"scope",label:"Scope",value:task.scope.join(", ")||"None"},
                    {id:"exclusions",label:"Exclusions",value:task.exclusions.join(", ")||"None"},
                    {id:"forecast",label:"Expected change surface (forecast)",value:task.changeSurface.join(", ")||"None"},
                    {id:"acceptance",label:"Acceptance",value:task.acceptanceRefs.join(", ")||"None"},
                    {id:"gates",label:"Gates",value:task.gateIds.join(", ")||"None"},
                    {id:"authority",label:"Authority",value:task.authorityRefs.join(", ")||"None"},
                    {id:"concerns",label:"Concerns",value:task.concernIds.join(", ")||"None"},
                  ]}/>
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
) => (
  <LifecycleDocumentMaterial
    {...props}
    readOnly
    onDirtyChange={() => {}}
  />
);
