import {
  type CommitWorkItemDocumentation,
  CommitWorkItemDocumentationSchema,
  type RepositoryPath,
  type WorkItemDocumentationCommit,
  WorkItemDocumentationCommitSchema,
  type WorkItemDocumentationExpectedPath,
  type WorkItemDocumentationGitBlocker,
  type WorkItemDocumentationGitStatus,
  WorkItemDocumentationGitStatusSchema,
  type WorkItemId,
} from "../core/contracts.ts";
import { changedApprovalMaterial } from "../core/governance.ts";
import { workItemArchiveMarkerPath } from "../core/work-item-source.ts";
import {
  commitDocumentationPaths,
  inspectDocumentationGit,
  isCommittedDocumentationFailure,
} from "../shell/documentation-git";
import { resolveConfiguredProject } from "../shell/project.ts";
import { loadRunsForWorkItem } from "../shell/sqlite.ts";
import { currentLifecycleArtifacts, getWorkItem, requireSelectedRepositorySourcePaths } from "./authority.ts";
import {
  type CoordinatorRuntime,
  requireRepositorySourceAvailable,
  withRepositoryMutation,
  withWorkItemOperatorMutation,
} from "./runtime.ts";
import { sourceSettlementFailure } from "./work-item-source.ts";

const eligibleStages = new Set(["IDEA", "R1", "R2", "DESIGN", "PLAN", "R3", "AWAITING_SIGNOFF"]);

const uniqueSorted = <T extends string>(values: readonly T[]): readonly T[] =>
  [...new Set(values)].sort() as readonly T[];

export const governedDocumentationPaths = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<
  Readonly<{
    repositoryRoot: string;
    paths: readonly RepositoryPath[];
    archiveMarkerPath: RepositoryPath;
  }>
> => {
  const workItem = getWorkItem(runtime, workItemId);
  requireRepositorySourceAvailable(runtime, workItem.repositoryRoot);
  const selected = requireSelectedRepositorySourcePaths(runtime, workItem.repositoryRoot);
  const project = await resolveConfiguredProject([workItem.repositoryRoot], workItem.projectId);
  if (project.repositoryRoot !== workItem.repositoryRoot) {
    throw new TypeError("WorkItem repositoryRoot no longer matches configured project");
  }
  const lifecycle = await currentLifecycleArtifacts(runtime, workItemId);
  requireRepositorySourceAvailable(runtime, workItem.repositoryRoot);
  requireSelectedRepositorySourcePaths(runtime, workItem.repositoryRoot, selected.sha256);
  const archiveMarkerPath = workItemArchiveMarkerPath(project.manifest.workItems.root, workItem.id);
  return {
    repositoryRoot: project.repositoryRoot,
    paths: uniqueSorted([
      workItem.sourcePath,
      ...lifecycle
        .filter((artifact) => artifact.repositoryPath.endsWith(".md"))
        .map((artifact) => artifact.repositoryPath),
    ]),
    archiveMarkerPath,
  };
};

export const documentationGitStatus = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<WorkItemDocumentationGitStatus> => {
  const workItem = getWorkItem(runtime, workItemId);
  const governed = await governedDocumentationPaths(runtime, workItemId);
  const candidatePaths = uniqueSorted([...governed.paths, governed.archiveMarkerPath]);
  const inspected = await inspectDocumentationGit(governed.repositoryRoot, candidatePaths);
  const paths = inspected.paths.filter(
    (path) => path.repositoryPath !== governed.archiveMarkerPath || path.state !== "MISSING",
  );

  const blockers: WorkItemDocumentationGitBlocker[] = [];
  if (!eligibleStages.has(workItem.stage)) blockers.push("LIFECYCLE_INELIGIBLE");
  if (
    loadRunsForWorkItem(runtime.database, workItem.id).some(
      (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
    )
  ) {
    blockers.push("ACTIVE_RUN");
  }
  if (inspected.branch === null) blockers.push("DETACHED_HEAD");
  if (inspected.operationActive) blockers.push("GIT_OPERATION_ACTIVE");
  if (inspected.authorName === null || inspected.authorEmail === null) {
    blockers.push("MISSING_GIT_IDENTITY");
  }
  if (paths.some((path) => path.state === "MISSING")) blockers.push("MISSING_DOCUMENT");
  if (paths.some((path) => path.state === "IGNORED")) blockers.push("IGNORED_DOCUMENT");
  if (paths.some((path) => path.state === "UNMERGED")) blockers.push("UNMERGED_DOCUMENT");

  return WorkItemDocumentationGitStatusSchema.parse({
    workItemId: workItem.id,
    headCommit: inspected.headCommit,
    branch: inspected.branch,
    authorName: inspected.authorName,
    authorEmail: inspected.authorEmail,
    blockers: uniqueSorted(blockers),
    paths,
  });
};

const reviewedPaths = (status: WorkItemDocumentationGitStatus): readonly WorkItemDocumentationExpectedPath[] =>
  status.paths
    .filter((path) => path.state === "MODIFIED" || path.state === "UNTRACKED" || path.state === "DELETED")
    .map((path) => ({
      repositoryPath: path.repositoryPath,
      sha256: path.state === "DELETED" ? null : path.workingTreeSha256,
    }))
    .sort((left, right) => left.repositoryPath.localeCompare(right.repositoryPath));

const expectedPathsMatch = (
  current: readonly WorkItemDocumentationExpectedPath[],
  expected: readonly WorkItemDocumentationExpectedPath[],
): boolean =>
  current.length === expected.length &&
  current.every((path, index) => {
    const other = expected[index];
    return other !== undefined && other.repositoryPath === path.repositoryPath && other.sha256 === path.sha256;
  });

const readDocumentationAdmission = async (runtime: CoordinatorRuntime, workItemId: WorkItemId) => {
  const workItem = getWorkItem(runtime, workItemId);
  const governed = await governedDocumentationPaths(runtime, workItemId);
  const lifecycle = await currentLifecycleArtifacts(runtime, workItemId);
  return {
    workItem,
    lifecycle,
    identity: JSON.stringify({
      workItem,
      paths: governed.paths,
      archiveMarkerPath: governed.archiveMarkerPath,
    }),
  } as const;
};

const settlePublishedDocumentation = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedHeadCommit: WorkItemDocumentationGitStatus["headCommit"],
  expectedPaths: readonly WorkItemDocumentationExpectedPath[],
  admitted: Awaited<ReturnType<typeof readDocumentationAdmission>>,
  admittedStatus: WorkItemDocumentationGitStatus,
  publishedCommit: WorkItemDocumentationGitStatus["headCommit"] | null,
  cause: unknown,
): Promise<WorkItemDocumentationGitStatus["headCommit"]> => {
  try {
    const current = await readDocumentationAdmission(runtime, workItemId);
    const status = await documentationGitStatus(runtime, workItemId);
    if (
      current.identity !== admitted.identity ||
      // Moving HEAD can select a different snapshot of the same document.
      // Recheck every role, layer, path and digest against the admitted material.
      changedApprovalMaterial(admitted.lifecycle, current.lifecycle).length !== 0 ||
      status.headCommit === expectedHeadCommit ||
      (publishedCommit !== null && status.headCommit !== publishedCommit) ||
      status.blockers.length !== 0 ||
      status.branch !== admittedStatus.branch ||
      status.authorName !== admittedStatus.authorName ||
      status.authorEmail !== admittedStatus.authorEmail ||
      reviewedPaths(status).length !== 0
    ) {
      throw new TypeError("documentation commit postimage identity is not settled");
    }

    const observedByPath = new Map(status.paths.map((path) => [path.repositoryPath, path] as const));
    for (const expected of expectedPaths) {
      const observed = observedByPath.get(expected.repositoryPath);
      if (expected.sha256 === null) {
        if (observed !== undefined) {
          throw new TypeError("documentation deletion postimage is not settled");
        }
      } else if (
        observed === undefined ||
        observed.state !== "MATCHES_HEAD" ||
        observed.workingTreeSha256 !== expected.sha256 ||
        observed.headSha256 !== expected.sha256
      ) {
        throw new TypeError("documentation postimage does not match reviewed bytes");
      }
    }
    return status.headCommit;
  } catch (error) {
    const detail =
      cause instanceof Error && error instanceof Error ? new TypeError(`${cause.message}; ${error.message}`) : error;
    throw sourceSettlementFailure(
      runtime,
      admitted.workItem.projectId,
      admitted.workItem.sourcePath,
      admitted.workItem.id,
      detail,
      "documentation commit",
    );
  }
};

const commitAndSettleDocumentation = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: CommitWorkItemDocumentation,
  expected: readonly WorkItemDocumentationExpectedPath[],
  admitted: Awaited<ReturnType<typeof readDocumentationAdmission>>,
  status: WorkItemDocumentationGitStatus,
): Promise<WorkItemDocumentationGitStatus["headCommit"]> => {
  let publishedCommit: WorkItemDocumentationGitStatus["headCommit"] | null = null;
  try {
    publishedCommit = await commitDocumentationPaths(
      admitted.workItem.repositoryRoot,
      command.expectedHeadCommit,
      expected,
      `docs(order): save ${admitted.workItem.id} documentation`,
    );
  } catch (error) {
    if (!isCommittedDocumentationFailure(error)) throw error;
    return settlePublishedDocumentation(
      runtime,
      workItemId,
      command.expectedHeadCommit,
      expected,
      admitted,
      status,
      error.publishedCommit,
      error,
    );
  }
  return settlePublishedDocumentation(
    runtime,
    workItemId,
    command.expectedHeadCommit,
    expected,
    admitted,
    status,
    publishedCommit,
    new TypeError("documentation commit publication requires exact settlement"),
  );
};

export const commitWorkItemDocumentation = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: CommitWorkItemDocumentation,
): Promise<WorkItemDocumentationCommit> =>
  withWorkItemOperatorMutation(runtime, workItemId, () =>
    withRepositoryMutation(runtime, getWorkItem(runtime, workItemId).repositoryRoot, ["."], async () => {
      const command = CommitWorkItemDocumentationSchema.parse(input);
      const admitted = await readDocumentationAdmission(runtime, workItemId);
      const status = await documentationGitStatus(runtime, workItemId);
      if (status.blockers.length !== 0) {
        throw new TypeError(`documentation commit is blocked: ${status.blockers.join(",")}`);
      }
      if (status.headCommit !== command.expectedHeadCommit) {
        throw new TypeError("documentation commit HEAD changed");
      }

      const current = reviewedPaths(status);
      const expected = [...command.expectedPaths]
        .map((path) => ({ repositoryPath: path.repositoryPath, sha256: path.sha256 }))
        .sort((left, right) => left.repositoryPath.localeCompare(right.repositoryPath));

      if (!expectedPathsMatch(current, expected)) {
        throw new TypeError("documentation commit reviewed path set changed");
      }
      if (current.length === 0) {
        throw new TypeError("no governed documentation path requires a commit");
      }

      const confirmed = await readDocumentationAdmission(runtime, workItemId);
      if (
        confirmed.identity !== admitted.identity ||
        JSON.stringify(confirmed.lifecycle) !== JSON.stringify(admitted.lifecycle)
      ) {
        throw new TypeError("documentation commit owner changed");
      }

      const gitCommit = await commitAndSettleDocumentation(runtime, workItemId, command, expected, admitted, status);
      return WorkItemDocumentationCommitSchema.parse({
        workItemId: admitted.workItem.id,
        gitCommit,
        repositoryPaths: expected.map((path) => path.repositoryPath),
      });
    }),
  );
