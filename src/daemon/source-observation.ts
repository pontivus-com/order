import {
  type ProjectId,
  type WorkItem,
  type WorkItemId,
  WorkItemSchema,
  type WorkItemSourceDiagnostic,
  WorkItemSourceDiagnosticSchema,
  type WorkItemSourceSnapshot,
  WorkItemSourceSnapshotSchema,
} from "../core/contracts.ts";
import { transitionWorkItem } from "../core/lifecycle.ts";
import {
  classifyExistingWorkItemSource,
  duplicateWorkItemSourceIds,
  isUnsupportedWorkItemSchemaFailure,
  unresolvedConcernIdsForProject,
  type WorkItemSourceDisposition,
  workItemDocumentPath,
} from "../core/work-item-source.ts";
import {
  type ConfiguredProject,
  loadConfiguredProjects,
  readProjectManifestSnapshot,
  resolveConfiguredProject,
} from "../shell/project.ts";
import { readWorkingTreeFile } from "../shell/repository.ts";
import { nowIsoDateTime, sha256 } from "../shell/runtime.ts";
import { loadRunsForWorkItem, loadWorkItem, loadWorkItems } from "../shell/sqlite.ts";
import {
  isWorkItemRootAccessFailure,
  type ParsedWorkItemSource,
  readWorkItemArchived,
  readWorkItemSource,
  scanWorkItemSources,
} from "../shell/work-item-source.ts";
import { type CoordinatorRuntime, requireRepositorySourceAvailable } from "./runtime.ts";

export const SOURCE_BOUNDARY_FAILURE = "WORK_ITEM_SOURCE_BOUNDARY";

export type SourceBoundaryFailure = TypeError &
  Readonly<{
    orderCode: typeof SOURCE_BOUNDARY_FAILURE;
    sourceDiagnostic: WorkItemSourceDiagnostic;
  }>;

export const sourceBoundaryFailure = (sourceDiagnostic: WorkItemSourceDiagnostic): SourceBoundaryFailure =>
  Object.assign(new TypeError(sourceDiagnostic.detail), {
    orderCode: SOURCE_BOUNDARY_FAILURE as typeof SOURCE_BOUNDARY_FAILURE,
    sourceDiagnostic: WorkItemSourceDiagnosticSchema.parse(sourceDiagnostic),
  });

export const operationalSourceReadFailure = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  return typeof error.code === "string" && ["EACCES", "EPERM", "EIO", "EMFILE", "ENFILE"].includes(error.code);
};

export const isSourceBoundaryFailure = (error: unknown): error is SourceBoundaryFailure =>
  error instanceof TypeError &&
  "orderCode" in error &&
  (error as { orderCode?: unknown }).orderCode === SOURCE_BOUNDARY_FAILURE &&
  "sourceDiagnostic" in error;

export const sourceDiagnosticForFailure = (error: unknown): WorkItemSourceDiagnostic | null =>
  isSourceBoundaryFailure(error) ? WorkItemSourceDiagnosticSchema.parse(error.sourceDiagnostic) : null;

export type QueuePlan = Readonly<{
  disposition: "REGISTERED" | WorkItemSourceDisposition;
  source: ParsedWorkItemSource;
  workItem: WorkItem;
}>;

export type NewSourceOrigin = "CREATED" | "DISCOVERED";

export const planNewSource = (
  source: ParsedWorkItemSource,
  project: ConfiguredProject,
  origin: NewSourceOrigin,
  archived: boolean,
): QueuePlan => ({
  disposition: "REGISTERED",
  source,
  workItem: WorkItemSchema.parse({
    id: source.metadata.id,
    projectId: source.metadata.projectId,
    repositoryRoot: project.repositoryRoot,
    title: source.title,
    origin,
    schemaId: source.metadata.schemaId,
    sourcePath: source.path,
    sourceSha256: source.sha256,
    derivedFromWorkItemId: source.metadata.derivedFromWorkItemId ?? null,
    stage: "IDEA",
    status: "ACTIVE",
    outcome: null,
    concernIds: source.metadata.concernIds,
    archived,
    createdAt: nowIsoDateTime(),
  }),
});

export const diagnostic = (
  projectId: ProjectId,
  source: ParsedWorkItemSource | null,
  code: WorkItemSourceDiagnostic["code"],
  detail: string,
  workItemId: WorkItemId | null = source?.metadata.id ?? null,
): WorkItemSourceDiagnostic =>
  WorkItemSourceDiagnosticSchema.parse({
    projectId,
    path: source?.path ?? null,
    workItemId,
    code,
    detail,
  });

export const resolveSourceProject = async (
  runtime: CoordinatorRuntime,
  source: ParsedWorkItemSource,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<ConfiguredProject> => {
  const matches: ConfiguredProject[] = [];
  for (const repositoryRoot of repositoryRoots) {
    try {
      matches.push(await resolveConfiguredProject([repositoryRoot], source.metadata.projectId));
    } catch {
      // A source reclassification depends only on the uniquely matching
      // healthy configured project; unrelated unavailable/invalid roots
      // remain Settings attention rather than becoming a hidden blocker.
    }
  }
  if (matches.length !== 1) {
    throw new TypeError(
      matches.length === 0
        ? `unresolved configured projectId: ${source.metadata.projectId}`
        : `configured projectId is not unique: ${source.metadata.projectId}`,
    );
  }
  return matches[0]!;
};

export const requireResolvedConcerns = (
  project: ConfiguredProject,
  concernIds: readonly WorkItem["concernIds"][number][],
): void => {
  const unresolved = unresolvedConcernIdsForProject(concernIds, project.manifest);
  if (unresolved[0] !== undefined) {
    throw new TypeError(`unresolved concern id: ${unresolved[0]}`);
  }
};

export const planExistingSource = (
  runtime: CoordinatorRuntime,
  existing: WorkItem,
  source: ParsedWorkItemSource,
  project: ConfiguredProject,
  archived: boolean,
): Readonly<{ plan: QueuePlan | null; diagnostic: WorkItemSourceDiagnostic | null }> => {
  const classification = classifyExistingWorkItemSource(
    existing,
    source,
    loadRunsForWorkItem(runtime.database, existing.id).some((run) => run.role === "STAGE"),
  );
  if (classification.tag === "REJECT") {
    return {
      plan: null,
      diagnostic: diagnostic(project.manifest.projectId, source, classification.code, classification.detail),
    };
  }

  const disposition = classification.disposition;
  const lifecycle =
    disposition === "UPDATED"
      ? transitionWorkItem(existing, { tag: "SOURCE_AUTHORITY_CHANGED" })
      : { stage: existing.stage, status: existing.status, outcome: existing.outcome };

  return {
    diagnostic: null,
    plan: {
      disposition,
      source,
      workItem: WorkItemSchema.parse({
        ...existing,
        projectId: source.metadata.projectId,
        repositoryRoot: project.repositoryRoot,
        title: source.title,
        schemaId: source.metadata.schemaId,
        sourcePath: source.path,
        sourceSha256: source.sha256,
        derivedFromWorkItemId: source.metadata.derivedFromWorkItemId ?? null,
        concernIds: source.metadata.concernIds,
        archived,
        ...lifecycle,
      }),
    },
  };
};

export const requireSelectedRepositorySourcePaths = (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  expectedManifestSha256?: string,
): ReturnType<typeof readProjectManifestSnapshot> => {
  if (!runtime.config.repositoryRoots.includes(repositoryRoot))
    throw new TypeError("configured repository does not exist");
  const snapshot = readProjectManifestSnapshot(repositoryRoot);
  if (expectedManifestSha256 !== undefined && snapshot.sha256 !== expectedManifestSha256)
    throw new TypeError("selected repository manifest changed");
  for (const item of loadWorkItems(runtime.database)) {
    if (item.repositoryRoot !== repositoryRoot) continue;
    if (
      item.projectId !== snapshot.manifest.projectId ||
      item.sourcePath !== workItemDocumentPath(snapshot.manifest.workItems.root, item.id, "SOURCE")
    ) {
      throw sourceBoundaryFailure(
        WorkItemSourceDiagnosticSchema.parse({
          projectId: item.projectId,
          workItemId: item.id,
          path: item.sourcePath,
          code: "INVALID_SOURCE",
          detail: "selected manifest and persisted WorkItem source paths disagree",
        }),
      );
    }
  }
  return snapshot;
};

export const inspectQueue = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<
  Readonly<{
    plans: readonly QueuePlan[];
    diagnostics: readonly WorkItemSourceDiagnostic[];
    projects: ReadonlyMap<ProjectId, ConfiguredProject>;
  }>
> => {
  const selected = new Map(
    repositoryRoots.map((root) => [root, requireSelectedRepositorySourcePaths(runtime, root).sha256] as const),
  );
  const configuredProjects = await loadConfiguredProjects(repositoryRoots);
  for (const [root, hash] of selected) requireSelectedRepositorySourcePaths(runtime, root, hash);
  const projects = new Map(configuredProjects.map((project) => [project.manifest.projectId, project] as const));
  const scannedEntries: Array<
    Readonly<{
      source: ParsedWorkItemSource;
      project: ConfiguredProject;
    }>
  > = [];
  const diagnostics: WorkItemSourceDiagnostic[] = [];

  for (const project of configuredProjects) {
    const scanned = scanWorkItemSources(
      project.repositoryRoot,
      project.manifest.projectId,
      project.manifest.workItems.root,
    );
    diagnostics.push(...scanned.diagnostics);
    scannedEntries.push(...scanned.sources.map((source) => ({ source, project })));
  }

  const existing = new Map(loadWorkItems(runtime.database).map((item) => [item.id, item] as const));
  const duplicateSources = scannedEntries.map((entry) => entry.source);
  for (const root of runtime.config.repositoryRoots) {
    if (repositoryRoots.includes(root) || runtime.repositorySourceEffects.has(root)) continue;
    try {
      const [project] = await loadConfiguredProjects([root]);
      if (project !== undefined)
        duplicateSources.push(
          ...scanWorkItemSources(root, project.manifest.projectId, project.manifest.workItems.root).sources,
        );
    } catch {
      /* unrelated unavailable roots cannot own target mutation */
    }
  }
  const duplicateIds = new Set(duplicateWorkItemSourceIds(duplicateSources));
  const seen = new Set<WorkItemId>();
  const plans: QueuePlan[] = [];

  for (const { source, project } of scannedEntries) {
    seen.add(source.metadata.id);
    if (duplicateIds.has(source.metadata.id)) {
      diagnostics.push(
        diagnostic(
          project.manifest.projectId,
          source,
          "DUPLICATE_WORK_ITEM_ID",
          `duplicate WorkItem id: ${source.metadata.id}`,
        ),
      );
      continue;
    }
    if (source.metadata.projectId !== project.manifest.projectId) {
      diagnostics.push(
        diagnostic(
          project.manifest.projectId,
          source,
          "UNRESOLVED_PROJECT",
          "WorkItem source projectId does not match the repository project",
        ),
      );
      continue;
    }

    const unresolvedConcerns = unresolvedConcernIdsForProject(source.metadata.concernIds, project.manifest);
    if (unresolvedConcerns[0] !== undefined) {
      diagnostics.push(
        diagnostic(
          project.manifest.projectId,
          source,
          "UNRESOLVED_CONCERN",
          `unresolved concern id: ${unresolvedConcerns[0]}`,
        ),
      );
      continue;
    }

    let archived: boolean;
    try {
      archived = readWorkItemArchived(project.repositoryRoot, project.manifest.workItems.root, source.metadata.id);
    } catch (error) {
      diagnostics.push(
        diagnostic(
          project.manifest.projectId,
          source,
          "INVALID_SOURCE",
          error instanceof Error ? error.message : String(error),
        ),
      );
      continue;
    }

    const prior = existing.get(source.metadata.id);
    if (prior !== undefined && prior.repositoryRoot !== project.repositoryRoot) {
      diagnostics.push(
        diagnostic(
          project.manifest.projectId,
          source,
          "DUPLICATE_WORK_ITEM_ID",
          `WorkItem id belongs to another repository: ${source.metadata.id}`,
        ),
      );
      continue;
    }
    if (prior === undefined) {
      plans.push(planNewSource(source, project, "DISCOVERED", archived));
      continue;
    }

    const planned = planExistingSource(runtime, prior, source, project, archived);
    if (planned.diagnostic !== null) {
      diagnostics.push(
        WorkItemSourceDiagnosticSchema.parse({
          ...planned.diagnostic,
          projectId: project.manifest.projectId,
        }),
      );
    }
    if (planned.plan !== null) plans.push(planned.plan);
  }

  for (const workItem of existing.values()) {
    if (!repositoryRoots.includes(workItem.repositoryRoot) || seen.has(workItem.id)) continue;
    diagnostics.push(
      diagnostic(
        workItem.projectId,
        null,
        workItem.stage === "COMPLETE" ? "COMPLETED_SOURCE_MISSING" : "MISSING_SOURCE",
        `source is missing for WorkItem ${workItem.id}`,
        workItem.id,
      ),
    );
  }

  for (const [root, hash] of selected) requireSelectedRepositorySourcePaths(runtime, root, hash);
  return { plans, diagnostics, projects };
};

export const workItemSourceDiagnostics = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<readonly WorkItemSourceDiagnostic[]> => (await inspectQueue(runtime, repositoryRoots)).diagnostics;

export const inspectWorkItemSource = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<
  Readonly<{
    workItem: WorkItem;
    source: WorkItemSourceSnapshot;
    plan: QueuePlan;
  }>
> => {
  const before = loadWorkItem(runtime.database, workItemId);
  requireRepositorySourceAvailable(runtime, before.repositoryRoot);
  const selected = requireSelectedRepositorySourcePaths(runtime, before.repositoryRoot);
  const projectForPath = await resolveConfiguredProject([before.repositoryRoot], before.projectId);
  requireRepositorySourceAvailable(runtime, before.repositoryRoot);
  requireSelectedRepositorySourcePaths(runtime, before.repositoryRoot, selected.sha256);
  const expectedPath = workItemDocumentPath(projectForPath.manifest.workItems.root, before.id, "SOURCE");
  if (before.sourcePath !== expectedPath) {
    throw sourceBoundaryFailure(
      WorkItemSourceDiagnosticSchema.parse({
        projectId: before.projectId,
        path: before.sourcePath,
        workItemId: before.id,
        code: "INVALID_SOURCE",
        detail: "persisted WorkItem source path is not deterministic",
      }),
    );
  }

  let current: ParsedWorkItemSource;
  try {
    current = readWorkItemSource(projectForPath.repositoryRoot, expectedPath);
  } catch (error) {
    if (isWorkItemRootAccessFailure(error)) throw error;
    const errorCode =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : null;
    if (errorCode === "ENOENT") {
      throw sourceBoundaryFailure(
        diagnostic(
          before.projectId,
          null,
          before.stage === "COMPLETE" ? "COMPLETED_SOURCE_MISSING" : "MISSING_SOURCE",
          `source is missing for WorkItem ${before.id}`,
          before.id,
        ),
      );
    }
    if (operationalSourceReadFailure(error)) throw error;
    throw sourceBoundaryFailure(
      WorkItemSourceDiagnosticSchema.parse({
        projectId: before.projectId,
        path: expectedPath,
        workItemId: before.id,
        code: isUnsupportedWorkItemSchemaFailure(error) ? "UNSUPPORTED_SCHEMA" : "INVALID_SOURCE",
        detail: error instanceof Error ? error.message : String(error),
      }),
    );
  }

  let project: ConfiguredProject;
  try {
    project = await resolveSourceProject(runtime, current);
  } catch (error) {
    throw sourceBoundaryFailure(
      diagnostic(
        before.projectId,
        current,
        "UNRESOLVED_PROJECT",
        error instanceof Error ? error.message : String(error),
        before.id,
      ),
    );
  }

  requireRepositorySourceAvailable(runtime, before.repositoryRoot);
  requireSelectedRepositorySourcePaths(runtime, before.repositoryRoot, selected.sha256);
  if (
    JSON.stringify(loadWorkItem(runtime.database, workItemId)) !== JSON.stringify(before) ||
    sha256(readWorkingTreeFile(before.repositoryRoot, expectedPath)) !== current.sha256
  ) {
    throw new TypeError("WorkItem source changed during current observation");
  }
  const unresolvedConcerns = unresolvedConcernIdsForProject(current.metadata.concernIds, project.manifest);
  if (unresolvedConcerns[0] !== undefined) {
    throw sourceBoundaryFailure(
      diagnostic(
        project.manifest.projectId,
        current,
        "UNRESOLVED_CONCERN",
        `unresolved concern id: ${unresolvedConcerns[0]}`,
        before.id,
      ),
    );
  }

  let archived: boolean;
  try {
    archived = readWorkItemArchived(project.repositoryRoot, project.manifest.workItems.root, before.id);
  } catch (error) {
    throw sourceBoundaryFailure(
      diagnostic(
        project.manifest.projectId,
        current,
        "INVALID_SOURCE",
        error instanceof Error ? error.message : String(error),
        before.id,
      ),
    );
  }

  const planned = planExistingSource(runtime, before, current, project, archived);
  if (planned.diagnostic !== null) {
    throw sourceBoundaryFailure(planned.diagnostic);
  }
  const plan = planned.plan;
  if (plan === null) {
    throw sourceBoundaryFailure(
      diagnostic(
        project.manifest.projectId,
        current,
        "INVALID_SOURCE",
        "WorkItem source inspection produced no valid source plan",
        before.id,
      ),
    );
  }

  return {
    workItem: before,
    source: WorkItemSourceSnapshotSchema.parse({
      path: current.path,
      sha256: current.sha256,
      metadata: current.metadata,
      markdown: current.markdown,
      bodyMarkdown: current.bodyMarkdown,
    }),
    plan,
  };
};
