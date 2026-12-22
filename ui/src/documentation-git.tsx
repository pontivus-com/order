import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type {
  WorkItem,
  WorkItemDocumentationGitStatus,
  WorkItemDocumentGitPathStatus,
} from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";

export const errorText = (value: unknown): string => (value instanceof Error ? value.message : String(value));

export const gitBlockerText = (blocker: string): string => {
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

export const committablePath = (path: WorkItemDocumentGitPathStatus): boolean =>
  path.state === "MODIFIED" || path.state === "UNTRACKED" || path.state === "DELETED";

export const useDocumentationGitProjection = (
  workItem: WorkItem,
  dirty: boolean,
  selectedRepositoryPath: string | null,
) => {
  const queryClient = useQueryClient();
  // The canonical status observed when consent begins owns both the review
  // content and the exact command. A query refresh cannot retarget consent.
  const [reviewedStatus, setReviewedStatus] = useState<WorkItemDocumentationGitStatus | null>(null);
  const reviewStatus = reviewedStatus?.workItemId === workItem.id ? reviewedStatus : null;

  const statusQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemDocumentationGitStatus(workItem.id),
    queryFn: () => api.getWorkItemDocumentationGitStatus(workItem.id),
  });

  const changedPaths = statusQuery.data?.paths.filter((path) => path.state !== "MATCHES_HEAD") ?? [];
  const selectedPath =
    selectedRepositoryPath === null
      ? null
      : (statusQuery.data?.paths.find((path) => path.repositoryPath === selectedRepositoryPath) ?? null);
  const sourcePath = workItem.sourcePath;
  const workItemDirectory = sourcePath.includes("/") ? sourcePath.slice(0, sourcePath.lastIndexOf("/")) : sourcePath;

  const statusLabel = dirty
    ? "Unsaved edits"
    : statusQuery.isPending
      ? "Checking Git…"
      : statusQuery.isError || statusQuery.data === undefined
        ? "Git state unavailable"
        : changedPaths.length === 0
          ? "Saved to Git"
          : "Saved to project, not Git";

  const invalidateDocumentation = (): Promise<void> => invalidateWorkbenchMutation(queryClient, workItem.id);

  const commit = useMutation({
    mutationFn: async (status: WorkItemDocumentationGitStatus) => {
      if (status.workItemId !== workItem.id || status.blockers.length > 0 || !status.paths.some(committablePath)) {
        throw new TypeError("Review the current documentation changes before saving to Git.");
      }
      return api.commitWorkItemDocumentation(workItem.id, {
        expectedHeadCommit: status.headCommit,
        expectedPaths: status.paths.filter(committablePath).map((path) => ({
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
    if (
      dirty ||
      status === undefined ||
      status.workItemId !== workItem.id ||
      status.blockers.length > 0 ||
      !status.paths.some(committablePath) ||
      commit.isPending
    )
      return;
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
    statusLabel,
    statusQuery,
    workItemDirectory,
  };
};

export type DocumentationGitProjection = ReturnType<typeof useDocumentationGitProjection>;

export const documentationGitTone = (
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

export const DocumentationGitAction = ({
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

export const DocumentationGitFeedback = ({ projection }: Readonly<{ projection: DocumentationGitProjection }>) => {
  const blockers = projection.statusQuery.data?.blockers ?? [];
  return projection.statusQuery.isError || blockers.length > 0 || projection.commit.error ? (
    <div className="order-document-git-feedback">
      {projection.statusQuery.isError && !projection.commit.isPending ? (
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
      {projection.reviewStatus === null && !projection.commit.isPending && projection.commit.error ? (
        <WorkbenchNotice
          tone="danger"
          title="Documentation Git save failed"
          description={errorText(projection.commit.error)}
        />
      ) : null}
    </div>
  ) : null;
};

export const DocumentationGitReview = ({ projection }: Readonly<{ projection: DocumentationGitProjection }>) => {
  const reviewed = projection.reviewStatus;
  return (
    <WorkbenchConfirmation
      kind="safety"
      open={reviewed !== null}
      onOpenChange={(open) => {
        if (!open) projection.closeReview();
      }}
      title="Save WorkItem documentation to Git?"
      description={
        <>
          <p>
            Only the reviewed WorkItem documentation changes listed below will be committed. Other repository files
            remain unchanged.
          </p>
          {reviewed?.branch == null ? null : <p>Branch: {reviewed.branch}</p>}
          {reviewed?.authorName == null || reviewed.authorEmail == null ? null : (
            <p>
              Commit author: {reviewed.authorName} ({reviewed.authorEmail})
            </p>
          )}
          <ul className="order-document-reviewed-paths">
            {reviewed?.paths.filter(committablePath).map((path) => (
              <li key={path.repositoryPath}>
                <code>{path.repositoryPath}</code>
                <span>{`[${path.state}]`}</span>
              </li>
            ))}
          </ul>
          {projection.commit.error === null || projection.commit.isPending ? null : (
            <WorkbenchNotice
              tone="danger"
              title="Documentation Git save failed"
              description={
                errorText(projection.commit.error) +
                " Close this review and inspect the current changes before trying again."
              }
            />
          )}
        </>
      }
      confirmLabel="Save documentation to Git"
      pending={projection.commit.isPending}
      onConfirm={() => {
        if (reviewed === null) return;
        // A fresh attempt clears the prior attempt's error; it must not be
        // displayed as a terminal result while this write is pending.
        projection.commit.reset();
        projection.commit.mutate(reviewed);
      }}
    />
  );
};

export const repositoryPathForGit = (workItem: WorkItem, selectedRepositoryPath: string | null): string =>
  selectedRepositoryPath ?? workItem.sourcePath;
