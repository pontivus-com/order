import {
  ArtifactRefSchema,
  CreateWorkItemSourceSchema,
  ExpectedHashMarkdownWriteSchema,
  ExpectedHashWorkItemBodyWriteSchema,
  ExpectedHashWriteResultSchema,
  SetWorkItemArchivedSchema,
  UpdateWorkItemTitleSchema,
  WorkItemSchema,
  WorkItemSourceDiagnosticSchema,
  WorkItemSourceSnapshotSchema,
  WorkItemSourceReconciliationSchema,
  type CreateWorkItemSource,
  type ApprovalId,
  type ExpectedHashMarkdownWrite,
  type ExpectedHashWorkItemBodyWrite,
  type ExpectedHashWriteResult,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunId,
  type UpstreamReturnStage,
  type ProjectId,
  type SetWorkItemArchived,
  type UpdateWorkItemTitle,
  type WorkItem,
  type WorkItemId,
  type WorkItemSourceDiagnostic,
  type WorkItemSourceReconciliation,
  type WorkItemSourceSnapshot,
} from "../core/contracts.ts";
import {
  classifyExistingWorkItemSource,
  duplicateWorkItemSourceIds,
  isUnsupportedWorkItemSchemaFailure,
  linkedRemediationIsAllowed,
  parseWorkItemSourceMarkdown,
  recomposeWorkItemSourceBody,
  renderWorkItemSourceMarkdown,
  rewriteWorkItemSourceTitle,
  workItemDocumentPath,
  workItemArchiveMarkerPath,
  unresolvedConcernIdsForProject,
  type WorkItemSourceDisposition,
} from "../core/work-item-source.ts";
import {
  admitCurrentAcceptanceIdentity,
  deriveProposalDecision,
  latestCurrentStageRun,
  stageRunInteraction,
  transitionWorkItem,
} from "../core/lifecycle.ts";
import {
  loadConfiguredProjects,
  readProjectManifestSnapshot,
  resolveConfiguredProject,
  type ConfiguredProject,
} from "../shell/project.ts";
import {
  createWorkItemSourceFile,
  isFilePublicationUncertain,
  isWorkItemRootAccessFailure,
  readWorkItemArchived,
  readWorkItemSource,
  replaceWorkItemSourceFile,
  scanWorkItemSources,
  setWorkItemArchivedFile,
  type ParsedWorkItemSource,
} from "../shell/work-item-source.ts";
import { readCommittedFileIfPresent, readWorkingTreeFile, readWorkingTreeFileIfPresent, resolveHeadCommit } from "../shell/repository.ts";
import { newArtifactRefId, newWorkItemId, nowIsoDateTime, sha256 } from "../shell/runtime.ts";
import {
  blockExecutionTasksForApproval,
  findArtifactSnapshot,
  loadCurrentApprovalForWorkItem,
  loadCandidateReviewEvents,
  loadRunEvents,
  loadRunsForWorkItem,
  loadWorkItem,
  loadWorkItems,
  storeArtifact,
  storeWorkItem,
  updateWorkItemArchivedProjection,
  updateWorkItemSourceProjection,
  updateWorkItemLifecycle,
  transactionRollbackProved,
  withTransaction,
} from "../shell/sqlite.ts";
import {
  requireRuntimeInfrastructureSound,
  rethrowUnprovedInfrastructureFailure,
  requireRepositorySourceAvailable,
  requireRepositoryMutationAvailable,
  overlappingDurableAdoption,
  withRepositoryMutation,
  type CoordinatorRuntime,
  withWorkItemOperatorMutation,
  workItemOperatorMutationIsActive,
} from "./runtime.ts";

const SOURCE_BOUNDARY_FAILURE = "WORK_ITEM_SOURCE_BOUNDARY";

type SourceBoundaryFailure = TypeError & Readonly<{
  orderCode: typeof SOURCE_BOUNDARY_FAILURE;
  sourceDiagnostic: WorkItemSourceDiagnostic;
}>;

export const sourceBoundaryFailure = (
  sourceDiagnostic: WorkItemSourceDiagnostic,
): SourceBoundaryFailure =>
  Object.assign(new TypeError(sourceDiagnostic.detail), {
    orderCode: SOURCE_BOUNDARY_FAILURE as typeof SOURCE_BOUNDARY_FAILURE,
    sourceDiagnostic: WorkItemSourceDiagnosticSchema.parse(sourceDiagnostic),
  });

const operationalSourceReadFailure = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  return typeof error.code === "string" &&
    ["EACCES", "EPERM", "EIO", "EMFILE", "ENFILE"].includes(error.code);
};

export const isSourceBoundaryFailure = (
  error: unknown,
): error is SourceBoundaryFailure =>
  error instanceof TypeError &&
  "orderCode" in error &&
  (error as { orderCode?: unknown }).orderCode === SOURCE_BOUNDARY_FAILURE &&
  "sourceDiagnostic" in error;

export const sourceDiagnosticForFailure = (
  error: unknown,
): WorkItemSourceDiagnostic | null =>
  isSourceBoundaryFailure(error)
    ? WorkItemSourceDiagnosticSchema.parse(error.sourceDiagnostic)
    : null;

type QueuePlan = Readonly<{
  disposition: "REGISTERED" | WorkItemSourceDisposition;
  source: ParsedWorkItemSource;
  workItem: WorkItem;
}>;

type NewSourceOrigin = "CREATED" | "DISCOVERED";

const planNewSource = (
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

const diagnostic = (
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

export const sourceSettlementFailure = (
  runtime: CoordinatorRuntime,
  projectId: ProjectId,
  path: WorkItemSourceSnapshot["path"],
  workItemId: WorkItemId,
  error: unknown,
  effect = "source",
): SourceBoundaryFailure => {
  rethrowUnprovedInfrastructureFailure(runtime, error);
  return sourceBoundaryFailure(WorkItemSourceDiagnosticSchema.parse({
    projectId,
    path,
    workItemId,
    code: "SOURCE_SETTLEMENT_REQUIRED",
    detail: `${effect} publication or durable WorkItem settlement remains unproved: ` +
      (error instanceof Error ? error.message : String(error)),
  }));
};

// Publication has already occurred. Only a proved rollback allows a single
// retry of the exact durable settlement under the still-held command guard.
// The callback re-proves actual bytes and the original persisted owner.
export const settlePublishedSourceMutation = <T>(
  runtime: CoordinatorRuntime,
  workItem: Pick<WorkItem, "projectId" | "sourcePath" | "id">,
  effect: string,
  operation: () => T,
): T => {
  try {
    return withTransaction(runtime.database, operation);
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    if (!transactionRollbackProved(error))
      throw sourceSettlementFailure(runtime, workItem.projectId, workItem.sourcePath, workItem.id, error, effect);
  }
  try {
    return withTransaction(runtime.database, operation);
  } catch (error) {
    throw sourceSettlementFailure(runtime, workItem.projectId, workItem.sourcePath, workItem.id, error, effect);
  }
};

const resolveSourceProject = async (
  runtime: CoordinatorRuntime,
  source: ParsedWorkItemSource,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<ConfiguredProject> => {
  const matches: ConfiguredProject[] = [];
  for (const repositoryRoot of repositoryRoots) {
    try {
      matches.push(await resolveConfiguredProject(
        [repositoryRoot],
        source.metadata.projectId,
      ));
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

const requireResolvedConcerns = (
  project: ConfiguredProject,
  concernIds: readonly WorkItem["concernIds"][number][],
): void => {
  const unresolved = unresolvedConcernIdsForProject(concernIds, project.manifest);
  if (unresolved[0] !== undefined) {
    throw new TypeError(`unresolved concern id: ${unresolved[0]}`);
  }
};

const planExistingSource = (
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
  const lifecycle = disposition === "UPDATED"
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

const lifecycleDrafts = [
  ["R1", "P1"],
  ["R2", "P3"],
  ["DESIGN", "P6"],
  ["PLAN", "P7"],
  ["R3", "P7"],
] as const;

const materializeLifecycleDrafts = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  project: ConfiguredProject,
): Promise<void> => {
  const head = await resolveHeadCommit(project.repositoryRoot);
  const observedDrafts = new Map<ReturnType<typeof workItemDocumentPath>, ReturnType<typeof sha256> | null>();
  for (const [role, authorityLayer] of lifecycleDrafts) {
    const repositoryPath = workItemDocumentPath(
      project.manifest.workItems.root,
      workItem.id,
      role,
    );
    // Cold/source reconciliation must never publish a second lifecycle
    // snapshot of an unresolved adoption postimage. Only its exact intent
    // owner may dispose it; unrelated draft material remains observable.
    if (overlappingDurableAdoption(runtime, project.repositoryRoot, [repositoryPath], null))
      continue;
    const bytes = readWorkingTreeFileIfPresent(project.repositoryRoot, repositoryPath);
    const digest = bytes === null ? null : sha256(bytes);
    observedDrafts.set(repositoryPath, digest);
    if (digest === null) continue;
    const committed = await readCommittedFileIfPresent(project.repositoryRoot, head, repositoryPath);
    const gitCommit = committed !== null && sha256(committed) === digest ? head : null;
    const observed = readWorkingTreeFileIfPresent(project.repositoryRoot, repositoryPath);
    if (observed === null || sha256(observed) !== digest)
      throw new TypeError("lifecycle draft changed during snapshot observation");
    const candidate = {
      workItemId: workItem.id,
      repositoryPath,
      role,
      authorityLayer,
      sha256: digest,
      gitCommit,
    } as const;
    if (findArtifactSnapshot(runtime.database, candidate) === null) {
      storeArtifact(runtime.database, ArtifactRefSchema.parse({
        id: newArtifactRefId(),
        ...candidate,
      }));
    }
    if (findArtifactSnapshot(runtime.database, candidate) === null)
      throw new TypeError("lifecycle draft snapshot was not retained");
  }
  if (await resolveHeadCommit(project.repositoryRoot) !== head)
    throw new TypeError("repository HEAD changed during lifecycle draft materialization");
  for (const [path, digest] of observedDrafts) {
    const bytes = readWorkingTreeFileIfPresent(project.repositoryRoot, path);
    if ((bytes === null ? null : sha256(bytes)) !== digest)
      throw new TypeError("lifecycle draft set changed before reconciliation settled");
  }
};

export const requireSelectedRepositorySourcePaths = (
  runtime: CoordinatorRuntime, repositoryRoot: string, expectedManifestSha256?: string,
): ReturnType<typeof readProjectManifestSnapshot> => {
  if (!runtime.config.repositoryRoots.includes(repositoryRoot)) throw new TypeError("configured repository does not exist");
  const snapshot = readProjectManifestSnapshot(repositoryRoot);
  if (expectedManifestSha256 !== undefined && snapshot.sha256 !== expectedManifestSha256)
    throw new TypeError("selected repository manifest changed");
  for (const item of loadWorkItems(runtime.database)) {
    if (item.repositoryRoot !== repositoryRoot) continue;
    if (item.projectId !== snapshot.manifest.projectId ||
        item.sourcePath !== workItemDocumentPath(snapshot.manifest.workItems.root, item.id, "SOURCE")) {
      throw sourceBoundaryFailure(WorkItemSourceDiagnosticSchema.parse({
        projectId: item.projectId, workItemId: item.id, path: item.sourcePath,
        code: "INVALID_SOURCE", detail: "selected manifest and persisted WorkItem source paths disagree",
      }));
    }
  }
  return snapshot;
};

const inspectQueue = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<Readonly<{
  plans: readonly QueuePlan[];
  diagnostics: readonly WorkItemSourceDiagnostic[];
  projects: ReadonlyMap<ProjectId, ConfiguredProject>;
}>> => {
  const selected = new Map(repositoryRoots.map(root => [root, requireSelectedRepositorySourcePaths(runtime, root).sha256] as const));
  const configuredProjects = await loadConfiguredProjects(repositoryRoots);
  for (const [root, hash] of selected) requireSelectedRepositorySourcePaths(runtime, root, hash);
  const projects = new Map(
    configuredProjects.map((project) => [project.manifest.projectId, project] as const),
  );
  const scannedEntries: Array<Readonly<{
    source: ParsedWorkItemSource;
    project: ConfiguredProject;
  }>> = [];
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
  const duplicateSources = scannedEntries.map(entry => entry.source);
  for (const root of runtime.config.repositoryRoots) {
    if (repositoryRoots.includes(root) || runtime.repositorySourceEffects.has(root)) continue;
    try {
      const [project] = await loadConfiguredProjects([root]);
      if (project !== undefined) duplicateSources.push(...scanWorkItemSources(root, project.manifest.projectId, project.manifest.workItems.root).sources);
    } catch { /* unrelated unavailable roots cannot own target mutation */ }
  }
  const duplicateIds = new Set(duplicateWorkItemSourceIds(duplicateSources));
  const seen = new Set<WorkItemId>();
  const plans: QueuePlan[] = [];

  for (const { source, project } of scannedEntries) {
    seen.add(source.metadata.id);
    if (duplicateIds.has(source.metadata.id)) {
      diagnostics.push(diagnostic(
        project.manifest.projectId,
        source,
        "DUPLICATE_WORK_ITEM_ID",
        `duplicate WorkItem id: ${source.metadata.id}`,
      ));
      continue;
    }
    if (source.metadata.projectId !== project.manifest.projectId) {
      diagnostics.push(diagnostic(
        project.manifest.projectId,
        source,
        "UNRESOLVED_PROJECT",
        "WorkItem source projectId does not match the repository project",
      ));
      continue;
    }

    const unresolvedConcerns = unresolvedConcernIdsForProject(
      source.metadata.concernIds,
      project.manifest,
    );
    if (unresolvedConcerns[0] !== undefined) {
      diagnostics.push(diagnostic(
        project.manifest.projectId,
        source,
        "UNRESOLVED_CONCERN",
        `unresolved concern id: ${unresolvedConcerns[0]}`,
      ));
      continue;
    }

    let archived: boolean;
    try {
      archived = readWorkItemArchived(
        project.repositoryRoot,
        project.manifest.workItems.root,
        source.metadata.id,
      );
    } catch (error) {
      diagnostics.push(diagnostic(
        project.manifest.projectId,
        source,
        "INVALID_SOURCE",
        error instanceof Error ? error.message : String(error),
      ));
      continue;
    }

    const prior = existing.get(source.metadata.id);
    if (prior !== undefined && prior.repositoryRoot !== project.repositoryRoot) {
      diagnostics.push(diagnostic(project.manifest.projectId, source, "DUPLICATE_WORK_ITEM_ID", `WorkItem id belongs to another repository: ${source.metadata.id}`));
      continue;
    }
    if (prior === undefined) {
      plans.push(planNewSource(source, project, "DISCOVERED", archived));
      continue;
    }

    const planned = planExistingSource(runtime, prior, source, project, archived);
    if (planned.diagnostic !== null) {
      diagnostics.push(WorkItemSourceDiagnosticSchema.parse({
        ...planned.diagnostic,
        projectId: project.manifest.projectId,
      }));
    }
    if (planned.plan !== null) plans.push(planned.plan);
  }

  for (const workItem of existing.values()) {
    if (!repositoryRoots.includes(workItem.repositoryRoot) || seen.has(workItem.id)) continue;
    diagnostics.push(diagnostic(
      workItem.projectId,
      null,
      workItem.stage === "COMPLETE" ? "COMPLETED_SOURCE_MISSING" : "MISSING_SOURCE",
      `source is missing for WorkItem ${workItem.id}`,
      workItem.id,
    ));
  }

  for (const [root, hash] of selected) requireSelectedRepositorySourcePaths(runtime, root, hash);
  return { plans, diagnostics, projects };
};

const applyPlan = (
  runtime: CoordinatorRuntime,
  plan: QueuePlan,
): void => {
  if (plan.disposition === "REGISTERED") {
    storeWorkItem(runtime.database, plan.workItem);
    return;
  }
  updateWorkItemSourceProjection(runtime.database, plan.workItem);
  if (plan.disposition === "UPDATED") {
    const approval = loadCurrentApprovalForWorkItem(runtime.database, plan.workItem.id);
    if (approval !== null) {
      blockExecutionTasksForApproval(runtime.database, approval.id);
    }
  }
};

export const workItemSourceDiagnostics = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<readonly WorkItemSourceDiagnostic[]> =>
  (await inspectQueue(runtime, repositoryRoots)).diagnostics;

const withSourceMutationGuards = async <T>(
  runtime: CoordinatorRuntime,
  workItemIds: readonly WorkItemId[],
  operation: () => Promise<T>,
  ownedRoots: ReadonlySet<string>,
  index = 0,
): Promise<T> => {
  const workItemId = workItemIds[index];
  if (workItemId === undefined) return operation();
  return withWorkItemOperatorMutation(
    runtime,
    workItemId,
    () => withSourceMutationGuards(runtime, workItemIds, operation, ownedRoots, index + 1),
    ownedRoots,
  );
};

export const reconcileWorkItemSources = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
  operator = false,
  heldRoot?: string,
  expectedManifestSha256?: string,
): Promise<WorkItemSourceReconciliation> => {
  requireRuntimeInfrastructureSound(runtime);
  const roots = new Set(repositoryRoots);
  if (heldRoot !== undefined) {
    const claims = runtime.repositoryPathMutations.get(heldRoot);
    if (roots.size !== 1 || !roots.has(heldRoot) || !runtime.repositorySourceEffects.has(heldRoot) ||
        claims === undefined || claims.size !== 1 || ![...claims].some(claim => claim.length === 1 && claim[0] === "."))
      throw new TypeError("exact repository reconciliation does not own its exclusion");
  }
  for (const root of roots) {
    if (root !== heldRoot) {
      if (runtime.repositorySourceEffects.has(root)) throw new TypeError("repository source operation is active");
      if (operator || runtime.repositoryPathMutations.has(root))
        requireRepositoryMutationAvailable(runtime, root, ["."]);
    }
    if (loadWorkItems(runtime.database).some(item => item.repositoryRoot === root && runtime.operatorMutations.has(item.id)))
      throw new TypeError("repository source reconciliation conflicts with an active mutation");
  }
  for (const root of roots) runtime.repositorySourceEffects.add(root);
  try {
    const manifests = new Map([...roots].map(root => [root, requireSelectedRepositorySourcePaths(runtime, root, expectedManifestSha256).sha256] as const));
    const inspected = await inspectQueue(runtime, repositoryRoots);
    const acceptance = new Set(loadWorkItems(runtime.database).filter(value=>value.stage==="AWAITING_ACCEPTANCE").map(value=>value.id));
    if(operator&&inspected.plans.some(plan=>acceptance.has(plan.workItem.id)&&plan.disposition!=="UNCHANGED")) throw new TypeError("changed Acceptance source requires exact targeted reconciliation");
    const plans=inspected.plans.filter(plan=>!acceptance.has(plan.workItem.id));
    const priorById = new Map(loadWorkItems(runtime.database).map(item => [item.id, item] as const));
    const changedPlans = plans.filter(plan => JSON.stringify(priorById.get(plan.workItem.id)) !== JSON.stringify(plan.workItem));
    // A settled SOURCE projection does not establish that all applicable draft
    // snapshots exist. Recover missing snapshots without repeating its lifecycle
    // effects; active Runs retain their own artifact custody.
    const draftPlans = plans.filter(plan => !loadRunsForWorkItem(runtime.database, plan.workItem.id)
      .some(run => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT"));
    const affectedIds = [...new Set([...changedPlans, ...draftPlans].map(plan => plan.workItem.id))].sort();
    const stablePlanProjection = (values: readonly QueuePlan[]) => values.map((plan) => ({
      disposition: plan.disposition,
      source: plan.source,
      // Registration timestamps are invocation-local; every source/marker and
      // persisted identity field remains part of the guarded projection.
      workItem: Object.fromEntries(
        Object.entries(plan.workItem).filter(([key]) => key !== "createdAt"),
      ),
    }));

    for (const workItemId of affectedIds) {
      if (workItemOperatorMutationIsActive(runtime, workItemId)) {
        throw new TypeError("WorkItem source reconciliation conflicts with an active mutation");
      }
      if (
        loadRunsForWorkItem(runtime.database, workItemId)
          .some((run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT")
      ) {
        throw new TypeError("WorkItem source reconciliation is unavailable while a Run is active");
      }
    }

    return await withSourceMutationGuards(runtime, affectedIds, async () => {
      for (const [root, hash] of manifests) requireSelectedRepositorySourcePaths(runtime, root, hash);
      const reinspection = await inspectQueue(runtime, repositoryRoots);
      if (
        JSON.stringify(stablePlanProjection(reinspection.plans)) !==
          JSON.stringify(stablePlanProjection(inspected.plans)) ||
        JSON.stringify(reinspection.diagnostics) !== JSON.stringify(inspected.diagnostics)
      ) {
        throw new TypeError("WorkItem source or marker projection changed during reconciliation");
      }
      for (const plan of plans) {
        const project = inspected.projects.get(plan.workItem.projectId);
        if (project === undefined) throw new TypeError("WorkItem source project disappeared during reconciliation");
        const bytes = readWorkItemSource(plan.workItem.repositoryRoot, plan.workItem.sourcePath);
        if (bytes.sha256 !== plan.source.sha256 ||
            readWorkItemArchived(plan.workItem.repositoryRoot, project.manifest.workItems.root, plan.workItem.id) !== plan.workItem.archived)
          throw new TypeError("WorkItem source or archive marker changed during reconciliation");
      }
      withTransaction(runtime.database, () => {
        for (const plan of changedPlans) applyPlan(runtime, plan);
      });
      for (const plan of draftPlans) {
        const project = inspected.projects.get(plan.workItem.projectId);
        if (project === undefined) throw new TypeError("WorkItem source project disappeared during draft materialization");
        await materializeLifecycleDrafts(runtime, plan.workItem, project);
      }
      for (const [root, hash] of manifests) requireSelectedRepositorySourcePaths(runtime, root, hash);
      for (const plan of plans) {
        const project = inspected.projects.get(plan.workItem.projectId);
        if (project === undefined ||
            JSON.stringify(loadWorkItem(runtime.database, plan.workItem.id)) !== JSON.stringify(plan.workItem) ||
            readWorkItemSource(plan.workItem.repositoryRoot, plan.workItem.sourcePath).sha256 !== plan.source.sha256 ||
            readWorkItemArchived(plan.workItem.repositoryRoot, project.manifest.workItems.root, plan.workItem.id) !== plan.workItem.archived)
          throw new TypeError("WorkItem source projection did not converge");
      }
      const byDisposition = (
        disposition: "REGISTERED" | WorkItemSourceDisposition,
      ): readonly WorkItemId[] =>
        plans
          .filter((plan) => plan.disposition === disposition)
          .map((plan) => plan.workItem.id)
          .sort();
      return WorkItemSourceReconciliationSchema.parse({
        registered: byDisposition("REGISTERED"),
        updated: byDisposition("UPDATED"),
        unchanged: byDisposition("UNCHANGED"),
        diagnostics: inspected.diagnostics,
      });
    }, roots);
  } finally {
    for (const root of roots) if (root !== heldRoot) runtime.repositorySourceEffects.delete(root);
  }
};

const inspectWorkItemSource = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<Readonly<{
  workItem: WorkItem;
  source: WorkItemSourceSnapshot;
  plan: QueuePlan;
}>> => {
  const before = loadWorkItem(runtime.database, workItemId);
  requireRepositorySourceAvailable(runtime, before.repositoryRoot);
  const selected = requireSelectedRepositorySourcePaths(runtime, before.repositoryRoot);
  const projectForPath = await resolveConfiguredProject(
    [before.repositoryRoot],
    before.projectId,
  );
  requireRepositorySourceAvailable(runtime, before.repositoryRoot);
  requireSelectedRepositorySourcePaths(runtime, before.repositoryRoot, selected.sha256);
  const expectedPath = workItemDocumentPath(
    projectForPath.manifest.workItems.root,
    before.id,
    "SOURCE",
  );
  if (before.sourcePath !== expectedPath) {
    throw sourceBoundaryFailure(WorkItemSourceDiagnosticSchema.parse({
      projectId: before.projectId,
      path: before.sourcePath,
      workItemId: before.id,
      code: "INVALID_SOURCE",
      detail: "persisted WorkItem source path is not deterministic",
    }));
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
      throw sourceBoundaryFailure(diagnostic(
        before.projectId,
        null,
        before.stage === "COMPLETE" ? "COMPLETED_SOURCE_MISSING" : "MISSING_SOURCE",
        `source is missing for WorkItem ${before.id}`,
        before.id,
      ));
    }
    if (operationalSourceReadFailure(error)) throw error;
    throw sourceBoundaryFailure(WorkItemSourceDiagnosticSchema.parse({
      projectId: before.projectId,
      path: expectedPath,
      workItemId: before.id,
      code: isUnsupportedWorkItemSchemaFailure(error)
        ? "UNSUPPORTED_SCHEMA"
        : "INVALID_SOURCE",
      detail: error instanceof Error ? error.message : String(error),
    }));
  }

  let project: ConfiguredProject;
  try {
    project = await resolveSourceProject(runtime, current);
  } catch (error) {
    throw sourceBoundaryFailure(diagnostic(
      before.projectId,
      current,
      "UNRESOLVED_PROJECT",
      error instanceof Error ? error.message : String(error),
      before.id,
    ));
  }

  requireRepositorySourceAvailable(runtime, before.repositoryRoot);
  requireSelectedRepositorySourcePaths(runtime, before.repositoryRoot, selected.sha256);
  if (JSON.stringify(loadWorkItem(runtime.database, workItemId)) !== JSON.stringify(before) ||
      sha256(readWorkingTreeFile(before.repositoryRoot, expectedPath)) !== current.sha256) {
    throw new TypeError("WorkItem source changed during current observation");
  }
  const unresolvedConcerns = unresolvedConcernIdsForProject(
    current.metadata.concernIds,
    project.manifest,
  );
  if (unresolvedConcerns[0] !== undefined) {
    throw sourceBoundaryFailure(diagnostic(
      project.manifest.projectId,
      current,
      "UNRESOLVED_CONCERN",
      `unresolved concern id: ${unresolvedConcerns[0]}`,
      before.id,
    ));
  }

  let archived: boolean;
  try {
    archived = readWorkItemArchived(
      project.repositoryRoot,
      project.manifest.workItems.root,
      before.id,
    );
  } catch (error) {
    throw sourceBoundaryFailure(diagnostic(
      project.manifest.projectId,
      current,
      "INVALID_SOURCE",
      error instanceof Error ? error.message : String(error),
      before.id,
    ));
  }

  const planned = planExistingSource(runtime, before, current, project, archived);
  if (planned.diagnostic !== null) {
    throw sourceBoundaryFailure(planned.diagnostic);
  }
  const plan = planned.plan;
  if (plan === null) {
    throw sourceBoundaryFailure(diagnostic(
      project.manifest.projectId,
      current,
      "INVALID_SOURCE",
      "WorkItem source inspection produced no valid source plan",
      before.id,
    ));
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

export const reconcileAcceptanceSource = (
  runtime: CoordinatorRuntime, workItemId: WorkItemId, approvalId: ApprovalId, sequence: number,
): Promise<WorkItemSourceReconciliation> => withWorkItemOperatorMutation(runtime,workItemId,async()=>{
  const requireIdentity=()=>{
    const workItem=loadWorkItem(runtime.database,workItemId);
    const { approval, history } = admitCurrentAcceptanceIdentity(
      workItem, loadCurrentApprovalForWorkItem(runtime.database, workItemId), approvalId, sequence,
      loadCandidateReviewEvents(runtime.database, approvalId), loadRunsForWorkItem(runtime.database, workItemId),
    );
    return {workItem,approval,history};
  };
  const before=requireIdentity();
  const inspect=async()=>{
    let plan:QueuePlan|null=null;
    let diagnostics:readonly WorkItemSourceDiagnostic[]=[];
    try {
      const source=await inspectWorkItemSource(runtime,workItemId);
      const scanned=await inspectQueue(runtime,[before.workItem.repositoryRoot]);
      diagnostics=scanned.diagnostics.filter(value=>value.workItemId===workItemId);
      if(diagnostics.length===0&&source.source.sha256!==before.approval.sourceSha256&&source.plan.disposition==="UPDATED") plan=source.plan;
    } catch(error) {
      if(!isSourceBoundaryFailure(error)) throw error;
      diagnostics=[error.sourceDiagnostic];
    }
    if(plan===null&&diagnostics.length===0) throw new TypeError("Acceptance source is current; reconciliation not admitted");
    return {plan,diagnostics};
  };
  const first=await inspect();
  const second=await inspect();
  if(JSON.stringify(first)!==JSON.stringify(second)) throw new TypeError("Acceptance source classification changed");
  return withTransaction(runtime.database,()=>{
    const current=requireIdentity();
    if(JSON.stringify(current)!==JSON.stringify(before)) throw new TypeError("Acceptance source return identity changed");
    if(second.plan!==null) applyPlan(runtime,second.plan);
    else {
      blockExecutionTasksForApproval(runtime.database,approvalId);
      updateWorkItemLifecycle(runtime.database,workItemId,transitionWorkItem(current.workItem,{tag:"SOURCE_AUTHORITY_CHANGED"}));
    }
    return WorkItemSourceReconciliationSchema.parse({registered:[],updated:[workItemId],unchanged:[],diagnostics:second.diagnostics});
  });
});

export const revalidateWorkItemSource = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<Readonly<{ workItem: WorkItem; source: WorkItemSourceSnapshot }>> => {
  const inspected = await inspectWorkItemSource(runtime, workItemId);
  if (inspected.plan.disposition !== "UNCHANGED") {
    throw new TypeError(
      "WorkItem source reconciliation is required before this mutation",
    );
  }
  return { workItem: inspected.workItem, source: inspected.source };
};

export const currentWorkItemSource = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<WorkItemSourceSnapshot> =>
  (await inspectWorkItemSource(runtime, workItemId)).source;

export const createWorkItemFromSource = async (
  runtime: CoordinatorRuntime,
  input: CreateWorkItemSource,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<WorkItem> => {
  requireRuntimeInfrastructureSound(runtime);
  const command = CreateWorkItemSourceSchema.parse(input);
  const project = await resolveConfiguredProject(repositoryRoots, command.projectId);
  requireRepositorySourceAvailable(runtime, project.repositoryRoot);
  const admittedManifest = requireSelectedRepositorySourcePaths(runtime, project.repositoryRoot);
  if (JSON.stringify(admittedManifest.manifest) !== JSON.stringify(project.manifest)) {
    throw new TypeError("project manifest changed during WorkItem creation admission");
  }
  requireResolvedConcerns(project, command.concernIds);

  const parentId = command.derivedFromWorkItemId ?? null;
  if (parentId !== null) {
    const parent = loadWorkItem(runtime.database, parentId);
    if (!linkedRemediationIsAllowed(parent, command.projectId, command.schemaId)) {
      throw new TypeError(
        "derived remediation requires a completed same-project investigation/audit parent and CHANGE/DEFECT child",
      );
    }
  }

  const id = newWorkItemId();
  const metadata = {
    formatVersion: 1 as const,
    id,
    projectId: command.projectId,
    concernIds: [...command.concernIds].sort(),
    schemaId: command.schemaId,
    ...(parentId === null ? {} : { derivedFromWorkItemId: parentId }),
  };
  const markdown = renderWorkItemSourceMarkdown(metadata, command.title);
  const currentProject = await resolveConfiguredProject(repositoryRoots, command.projectId);
  requireRuntimeInfrastructureSound(runtime);
  requireRepositorySourceAvailable(runtime, project.repositoryRoot);
  const currentManifest = requireSelectedRepositorySourcePaths(runtime, project.repositoryRoot);
  if (currentProject.repositoryRoot !== project.repositoryRoot ||
      !runtime.config.repositoryRoots.includes(project.repositoryRoot) ||
      currentManifest.sha256 !== admittedManifest.sha256 ||
      JSON.stringify(currentProject.manifest) !== JSON.stringify(currentManifest.manifest)) {
    throw new TypeError("WorkItem creation project or manifest changed before publication");
  }
  requireResolvedConcerns(currentProject, command.concernIds);
  if (parentId !== null && !linkedRemediationIsAllowed(loadWorkItem(runtime.database, parentId), command.projectId, command.schemaId)) {
    throw new TypeError("derived remediation parent changed before publication");
  }
  if (loadWorkItems(runtime.database).some(value => value.id === id)) throw new TypeError("WorkItem identity already exists");
  const sourcePath = workItemDocumentPath(project.manifest.workItems.root, id, "SOURCE");
  // The deterministic source path and its containing WorkItem root remain
  // claimed through publication readback and durable registration. A check
  // without this held claim leaves the source parent open to a concurrent
  // create/reconcile between admission and the first filesystem effect.
  return withRepositoryMutation(
    runtime,
    project.repositoryRoot,
    [project.manifest.workItems.root, sourcePath],
    async () => {
      requireRuntimeInfrastructureSound(runtime);
      const selected = requireSelectedRepositorySourcePaths(runtime, project.repositoryRoot);
      if (selected.sha256 !== admittedManifest.sha256 ||
          JSON.stringify(selected.manifest) !== JSON.stringify(project.manifest) ||
          currentProject.repositoryRoot !== project.repositoryRoot ||
          JSON.stringify(currentProject.manifest) !== JSON.stringify(project.manifest)) {
        throw new TypeError("WorkItem creation project or manifest changed before publication");
      }
      requireResolvedConcerns(project, command.concernIds);
      if (parentId !== null && !linkedRemediationIsAllowed(loadWorkItem(runtime.database, parentId), command.projectId, command.schemaId)) {
        throw new TypeError("derived remediation parent changed before publication");
      }
      if (loadWorkItems(runtime.database).some(value => value.id === id)) {
        throw new TypeError("WorkItem identity already exists");
      }

      let created: ReturnType<typeof createWorkItemSourceFile>;
      try {
        created = createWorkItemSourceFile(project.repositoryRoot, project.manifest.workItems.root, id, markdown);
      } catch (error) {
        if (isFilePublicationUncertain(error)) throw sourceSettlementFailure(runtime, command.projectId, sourcePath, id, error);
        throw error;
      }
      let source: ParsedWorkItemSource;
      try {
        source = readWorkItemSource(project.repositoryRoot, created.path);
      } catch (error) {
        throw sourceSettlementFailure(runtime, project.manifest.projectId, created.path, id, error);
      }
      if (source.path !== sourcePath || source.metadata.id !== id || source.sha256 !== created.sha256 ||
          source.markdown !== markdown) {
        throw sourceSettlementFailure(runtime, command.projectId, sourcePath, id, new TypeError("created source readback identity differs"));
      }
      const plan = planNewSource(source, project, "CREATED", false);
      settlePublishedSourceMutation(runtime, plan.workItem, "source creation", () => {
        requireSelectedRepositorySourcePaths(runtime, project.repositoryRoot, admittedManifest.sha256);
        const observed = readWorkItemSource(project.repositoryRoot, sourcePath);
        if (observed.metadata.id !== id || observed.sha256 !== created.sha256 || observed.markdown !== markdown)
          throw new TypeError("created source identity changed before registration");
        if (parentId !== null && !linkedRemediationIsAllowed(loadWorkItem(runtime.database, parentId), command.projectId, command.schemaId))
          throw new TypeError("derived remediation parent changed before registration");
        const registered = loadWorkItems(runtime.database).find(item => item.id === id);
        if (registered !== undefined) {
          if (JSON.stringify(registered) !== JSON.stringify(plan.workItem))
            throw new TypeError("created source registration identity differs");
          return;
        }
        applyPlan(runtime, plan);
      });
      return plan.workItem;
    },
  );
};

const activeRunExists = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): boolean =>
  loadRunsForWorkItem(runtime.database, workItemId)
    .some((run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT");

const requirePersistedSourceMutationOwner = (runtime: CoordinatorRuntime, expected: WorkItem): void => {
  requireRuntimeInfrastructureSound(runtime);
  const current = loadWorkItem(runtime.database, expected.id);
  requireRepositorySourceAvailable(runtime, current.repositoryRoot);
  requireSelectedRepositorySourcePaths(runtime, current.repositoryRoot);
  if (JSON.stringify(current) !== JSON.stringify(expected)) throw new TypeError("WorkItem source mutation owner changed");
  if (activeRunExists(runtime, current.id)) throw new TypeError("WorkItem source cannot change while a Run is active");
  if (current.stage === "EXECUTION" || current.stage === "AWAITING_ACCEPTANCE" || current.stage === "COMPLETE") {
    throw new TypeError("WorkItem source is read-only in EXECUTION/COMPLETE");
  }
};

const applyObservedSourceChange = (
  runtime: CoordinatorRuntime,
  plan: QueuePlan,
): void => {
  if (plan.disposition === "UNCHANGED") return;
  withTransaction(runtime.database, () => applyPlan(runtime, plan));
};

type SettledSourceWriteFence = Readonly<{
  expectedStage: UpstreamReturnStage;
  expectedRunId: RunId;
  expectedRunEventSequence: number;
  discardProposalEventId: RunEventId | null;
}>;

const settledAuthoringStages: readonly UpstreamReturnStage[] = ["R1", "R2", "DESIGN", "PLAN"];

/** P6 §§18/35.8: pure settled-authoring fence. The body write may proceed only
 * while the exact settled turn still owns an ACTIVE pre-signoff WorkItem, with
 * no unresolved question, competing turn, unaccepted draft or durable intent. */
export const settledSourceWriteFenceIsAdmitted = (
  workItem: Pick<WorkItem, "id" | "stage" | "status">,
  runs: readonly Run[],
  events: readonly RunEvent[],
  fence: SettledSourceWriteFence,
): boolean => {
  if (workItem.status !== "ACTIVE" || workItem.stage !== fence.expectedStage) return false;
  if (!settledAuthoringStages.includes(fence.expectedStage)) return false;
  const run = latestCurrentStageRun(workItem, runs);
  if (run === null || run.id !== fence.expectedRunId || run.stage !== workItem.stage) return false;
  if (runs.some((other) => other.id !== run.id &&
      (other.status === "RUNNING" || other.status === "WAITING_FOR_INPUT"))) return false;
  if (events.some((event) => event.runId !== run.id)) return false;
  const latestSequence = events.reduce((max, event) => Math.max(max, event.sequence), 0);
  if (latestSequence !== fence.expectedRunEventSequence) return false;
  if (events.some((event) => !Number.isInteger(event.sequence) || event.sequence <= 0)) return false;
  if (new Set(events.map((event) => event.id)).size !== events.length) return false;
  let previous = 0;
  for (const event of [...events].sort((left, right) => left.sequence - right.sequence)) {
    if (event.sequence <= previous) return false;
    previous = event.sequence;
  }
  try {
    if (stageRunInteraction(run, events).tag !== "OPEN") return false;
    const decision = deriveProposalDecision(events);
    if (decision.tag !== "NONE") return false;
    const trigger = events.findLastIndex((event) =>
      event.event.tag === "STAGE_STARTED" || event.event.tag === "HUMAN_INPUT_RECEIVED");
    const final = trigger < 0 ? undefined : events.findLast((event) =>
      event.sequence > (events[trigger]?.sequence ?? 0) &&
      event.event.tag === "AGENT_MESSAGE_FINAL" && event.event.text.trim().length > 0);
    if (final === undefined) return false;
    if (events.some((event) => event.sequence > final.sequence && (
      event.event.tag === "HUMAN_INPUT_RECEIVED" ||
      event.event.tag === "HUMAN_INPUT_REQUESTED" ||
      event.event.tag === "STAGE_STARTED" ||
      event.event.tag === "STAGE_DECISION_RECORDED" ||
      event.event.tag === "STAGE_OUTCOME_PROPOSED" ||
      event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" ||
      event.event.tag === "STAGE_COMPLETED" ||
      event.event.tag === "STAGE_BLOCKED"
    ))) return false;
    if (fence.discardProposalEventId === null) return true;
    const discard = events.find((event) => event.id === fence.discardProposalEventId);
    if (discard?.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED") return false;
    if (discard.event.disposition !== "REJECTED") return false;
    const proposalEventId = discard.event.proposalEventId;
    const proposal = events.find((event) => event.id === proposalEventId);
    if (proposal?.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
        discard.sequence <= proposal.sequence) return false;
    return !events.some((event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
      event.event.proposalEventId === proposal.id);
  } catch {
    return false;
  }
};

const requirePersistedSettledSourceMutationOwner = (
  runtime: CoordinatorRuntime,
  expected: WorkItem,
  fence: SettledSourceWriteFence,
): void => {
  requireRuntimeInfrastructureSound(runtime);
  const current = loadWorkItem(runtime.database, expected.id);
  requireRepositorySourceAvailable(runtime, current.repositoryRoot);
  requireSelectedRepositorySourcePaths(runtime, current.repositoryRoot);
  if (JSON.stringify(current) !== JSON.stringify(expected)) throw new TypeError("WorkItem source mutation owner changed");
  if (current.stage === "EXECUTION" || current.stage === "AWAITING_ACCEPTANCE" || current.stage === "COMPLETE") {
    throw new TypeError("WorkItem source is read-only in EXECUTION/COMPLETE");
  }
  const runs = loadRunsForWorkItem(runtime.database, current.id);
  const events = loadRunEvents(runtime.database, fence.expectedRunId);
  if (!settledSourceWriteFenceIsAdmitted(current, runs, events, fence)) {
    throw new TypeError("settled source write fence is no longer admitted");
  }
};

const saveWorkItemSourceUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: ExpectedHashMarkdownWrite,
  fence?: SettledSourceWriteFence,
): Promise<ExpectedHashWriteResult> => {
  const command = ExpectedHashMarkdownWriteSchema.parse(input);
  const inspected = await inspectWorkItemSource(runtime, workItemId);
  const requireOwner = (expected: WorkItem): void => fence === undefined
    ? requirePersistedSourceMutationOwner(runtime, expected)
    : requirePersistedSettledSourceMutationOwner(runtime, expected, fence);

  requireOwner(inspected.workItem);
  if (command.expectedSha256 !== inspected.source.sha256) {
    if (fence === undefined) applyObservedSourceChange(runtime, inspected.plan);
    return ExpectedHashWriteResultSchema.parse({
      tag: "STALE",
      currentSha256: inspected.source.sha256,
    });
  }

  const existing = inspected.workItem;

  const proposedHash = sha256(new TextEncoder().encode(command.markdown));
  const proposed = parseWorkItemSourceMarkdown(
    existing.sourcePath,
    proposedHash,
    command.markdown,
  );
  const project = await resolveSourceProject(runtime, proposed);
  requireResolvedConcerns(project, proposed.metadata.concernIds);
  const classification = classifyExistingWorkItemSource(
    existing,
    proposed,
    loadRunsForWorkItem(runtime.database, existing.id)
      .some((run) => run.role === "STAGE"),
  );
  if (classification.tag === "REJECT") {
    throw new TypeError(classification.detail);
  }

  requireOwner(existing);
  const sourceRepositoryRoot = existing.repositoryRoot;
  const sourcePath = existing.sourcePath;
  if (project.repositoryRoot !== sourceRepositoryRoot ||
      workItemDocumentPath(project.manifest.workItems.root, existing.id, "SOURCE") !== sourcePath ||
      JSON.stringify(readProjectManifestSnapshot(sourceRepositoryRoot).manifest) !== JSON.stringify(project.manifest)) {
    throw new TypeError("WorkItem source manifest or target changed before write");
  }
  let result: ExpectedHashWriteResult;
  try {
    result = replaceWorkItemSourceFile(sourceRepositoryRoot, sourcePath, command.expectedSha256, command.markdown);
  } catch (error) {
    if (isFilePublicationUncertain(error)) throw sourceSettlementFailure(runtime, existing.projectId, sourcePath, existing.id, error);
    throw error;
  }
  if (result.tag === "STALE") return result;

  let source: ParsedWorkItemSource;
  try {
    source = readWorkItemSource(sourceRepositoryRoot, sourcePath);
  } catch (error) {
    throw sourceSettlementFailure(runtime, existing.projectId, sourcePath, existing.id, error);
  }
  if (source.sha256 !== result.sha256 || source.metadata.id !== existing.id || source.markdown !== command.markdown) {
    throw sourceSettlementFailure(runtime, existing.projectId, sourcePath, existing.id, new TypeError("source publication readback differs"));
  }
  const lifecycle = classification.disposition === "UPDATED"
    ? transitionWorkItem(existing, { tag: "SOURCE_AUTHORITY_CHANGED" })
    : {
        stage: existing.stage,
        status: existing.status,
        outcome: existing.outcome,
      };
  const next = WorkItemSchema.parse({
    ...existing,
    projectId: source.metadata.projectId,
    repositoryRoot: project.repositoryRoot,
    title: source.title,
    schemaId: source.metadata.schemaId,
    sourceSha256: source.sha256,
    derivedFromWorkItemId: source.metadata.derivedFromWorkItemId ?? null,
    concernIds: source.metadata.concernIds,
    ...lifecycle,
  });
  settlePublishedSourceMutation(runtime, existing, "source Save", () => {
    requireOwner(existing);
    const observed = readWorkItemSource(sourceRepositoryRoot, sourcePath);
    if (observed.sha256 !== result.sha256 || observed.markdown !== command.markdown ||
        observed.metadata.id !== existing.id)
      throw new TypeError("source publication identity changed before settlement");
    if (JSON.stringify(readProjectManifestSnapshot(sourceRepositoryRoot).manifest) !== JSON.stringify(project.manifest))
      throw new TypeError("source manifest changed before settlement");
    updateWorkItemSourceProjection(runtime.database, next);
    if (classification.disposition === "UPDATED") {
      const approval = loadCurrentApprovalForWorkItem(runtime.database, existing.id);
      if (approval !== null) blockExecutionTasksForApproval(runtime.database, approval.id);
    }
  });
  return result;
};

const withSourcePathMutation = <T>(
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  operation: () => Promise<T>,
  archive = false,
): Promise<T> => withWorkItemOperatorMutation(runtime, workItemId, () => {
  const item = loadWorkItem(runtime.database, workItemId);
  const paths = archive
    ? [item.sourcePath, workItemArchiveMarkerPath(
        requireSelectedRepositorySourcePaths(runtime, item.repositoryRoot).manifest.workItems.root, item.id)]
    : [item.sourcePath];
  return withRepositoryMutation(runtime, item.repositoryRoot, paths, operation);
});

export const saveWorkItemSource = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: ExpectedHashMarkdownWrite,
): Promise<ExpectedHashWriteResult> =>
  withSourcePathMutation(
    runtime,
    workItemId,
    () => saveWorkItemSourceUnlocked(runtime, workItemId, input),
  );

const saveWorkItemSourceBodyUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: ExpectedHashWorkItemBodyWrite,
): Promise<ExpectedHashWriteResult> => {
  const command = ExpectedHashWorkItemBodyWriteSchema.parse(input);
  const fence: SettledSourceWriteFence | undefined = "expectedStage" in command
    ? {
        expectedStage: command.expectedStage,
        expectedRunId: command.expectedRunId,
        expectedRunEventSequence: command.expectedRunEventSequence,
        discardProposalEventId: command.discardProposalEventId,
      }
    : undefined;
  const inspected = await inspectWorkItemSource(runtime, workItemId);

  if (fence === undefined) requirePersistedSourceMutationOwner(runtime, inspected.workItem);
  else requirePersistedSettledSourceMutationOwner(runtime, inspected.workItem, fence);
  if (command.expectedSha256 !== inspected.source.sha256) {
    if (fence === undefined) applyObservedSourceChange(runtime, inspected.plan);
    return ExpectedHashWriteResultSchema.parse({
      tag: "STALE",
      currentSha256: inspected.source.sha256,
    });
  }

  const markdown = recomposeWorkItemSourceBody(
    inspected.source.markdown,
    command.bodyMarkdown,
  );
  return saveWorkItemSourceUnlocked(runtime, workItemId, {
    expectedSha256: command.expectedSha256,
    markdown,
  }, fence);
};

export const saveWorkItemSourceBody = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: ExpectedHashWorkItemBodyWrite,
): Promise<ExpectedHashWriteResult> =>
  withSourcePathMutation(
    runtime,
    workItemId,
    () => saveWorkItemSourceBodyUnlocked(runtime, workItemId, input),
  );

const updateWorkItemTitleUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: UpdateWorkItemTitle,
): Promise<ExpectedHashWriteResult> => {
  const command = UpdateWorkItemTitleSchema.parse(input);
  const validated = await revalidateWorkItemSource(runtime, workItemId);
  if (
    validated.workItem.stage === "EXECUTION" || validated.workItem.stage === "AWAITING_ACCEPTANCE" ||
    validated.workItem.stage === "COMPLETE"
  ) {
    throw new TypeError("WorkItem title is read-only in EXECUTION/COMPLETE");
  }
  if (validated.workItem.sourceSha256 !== command.expectedSourceSha256) {
    return ExpectedHashWriteResultSchema.parse({
      tag: "STALE",
      currentSha256: validated.workItem.sourceSha256,
    });
  }
  const markdown = rewriteWorkItemSourceTitle(
    validated.source.markdown,
    command.title,
  );
  return saveWorkItemSourceUnlocked(runtime, workItemId, {
    expectedSha256: command.expectedSourceSha256,
    markdown,
  });
};

export const updateWorkItemTitle = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: UpdateWorkItemTitle,
): Promise<ExpectedHashWriteResult> =>
  withSourcePathMutation(
    runtime,
    workItemId,
    () => updateWorkItemTitleUnlocked(runtime, workItemId, input),
  );

const setWorkItemArchivedUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: SetWorkItemArchived,
): Promise<WorkItem> => {
  const command = SetWorkItemArchivedSchema.parse(input);
  const validated = await revalidateWorkItemSource(runtime, workItemId);
  const workItem = validated.workItem;
  if (workItem.archived !== command.expectedArchived) {
    throw new TypeError("WorkItem archive state changed");
  }
  if (command.archived === command.expectedArchived) {
    throw new TypeError("WorkItem archive command must change archive state");
  }
  if (workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE") {
    throw new TypeError("WorkItem may not be archived or restored during EXECUTION");
  }
  if (activeRunExists(runtime, workItem.id)) {
    throw new TypeError("WorkItem archive state may not change while a Run is active");
  }
  const project = await resolveConfiguredProject(
    [workItem.repositoryRoot],
    workItem.projectId,
  );
  // The diagnostic remains a WorkItem source diagnostic: callers can recover
  // through the source boundary while the detail identifies the marker effect.
  const markerState = readWorkItemArchived(
    project.repositoryRoot,
    project.manifest.workItems.root,
    workItem.id,
  );
  requireRuntimeInfrastructureSound(runtime);
  if (JSON.stringify(loadWorkItem(runtime.database, workItem.id)) !== JSON.stringify(workItem) ||
      activeRunExists(runtime, workItem.id) ||
      workItemDocumentPath(project.manifest.workItems.root, workItem.id, "SOURCE") !== workItem.sourcePath ||
      JSON.stringify(readProjectManifestSnapshot(project.repositoryRoot).manifest) !== JSON.stringify(project.manifest) ||
      sha256(readWorkingTreeFile(project.repositoryRoot, workItem.sourcePath)) !== workItem.sourceSha256 ||
      markerState !== command.expectedArchived) {
    throw new TypeError("WorkItem archive owner, source root or marker changed before publication");
  }
  try {
    setWorkItemArchivedFile(project.repositoryRoot, project.manifest.workItems.root, workItem.id, command.archived);
  } catch (error) {
    if (isFilePublicationUncertain(error)) throw sourceSettlementFailure(runtime, workItem.projectId, workItem.sourcePath, workItem.id, error, "archive marker");
    throw error;
  }
  return settlePublishedSourceMutation(runtime, workItem, "archive marker", () => {
    if (JSON.stringify(loadWorkItem(runtime.database, workItem.id)) !== JSON.stringify(workItem) ||
        activeRunExists(runtime, workItem.id) ||
        JSON.stringify(readProjectManifestSnapshot(project.repositoryRoot).manifest) !== JSON.stringify(project.manifest) ||
        sha256(readWorkingTreeFile(project.repositoryRoot, workItem.sourcePath)) !== workItem.sourceSha256 ||
        readWorkItemArchived(project.repositoryRoot, project.manifest.workItems.root, workItem.id) !== command.archived) {
      throw new TypeError("WorkItem archive settlement identity changed");
    }
    return updateWorkItemArchivedProjection(runtime.database, workItem.id, command.archived);
  });
};

export const setWorkItemArchived = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: SetWorkItemArchived,
): Promise<WorkItem> =>
  withSourcePathMutation(
    runtime,
    workItemId,
    () => setWorkItemArchivedUnlocked(runtime, workItemId, input), true,
  );

