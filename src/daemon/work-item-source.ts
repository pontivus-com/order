import { admitCurrentAcceptanceIdentity, admitHeldAcceptanceIdentity } from "../core/candidate-verification";
import { canonicalJson } from "../core/canonical.ts";
import {
  type ApprovalId,
  ArtifactRefSchema,
  type CreateWorkItemSource,
  CreateWorkItemSourceSchema,
  type ExpectedHashMarkdownWrite,
  ExpectedHashMarkdownWriteSchema,
  type ExpectedHashWorkItemBodyWrite,
  ExpectedHashWorkItemBodyWriteSchema,
  type ExpectedHashWriteResult,
  ExpectedHashWriteResultSchema,
  type ProjectId,
  type SetWorkItemArchived,
  SetWorkItemArchivedSchema,
  type UpdateWorkItemTitle,
  UpdateWorkItemTitleSchema,
  type WorkItem,
  type WorkItemId,
  WorkItemSchema,
  type WorkItemSourceDiagnostic,
  WorkItemSourceDiagnosticSchema,
  type WorkItemSourceReconciliation,
  WorkItemSourceReconciliationSchema,
  type WorkItemSourceSnapshot,
} from "../core/contracts.ts";
import { transitionWorkItem } from "../core/lifecycle.ts";
import { recordStageEntry, stageEntryAnchor, writeStageEntryEvidence } from "./run-history.ts";
import {
  settledStageWriteFenceIsAdmitted,
  type SettledStageWriteFence,
  type StageSaveRequest,
} from "../core/stage-admission";
import {
  abortStageSave,
  beginStageSave,
  commitStageSave,
  type AnchorlessStageSettlement,
  prepareAnchorlessStageSettlement,
  proveStageSaveReadback,
} from "./stage-save.ts";
import {
  classifyExistingWorkItemSource,
  linkedRemediationIsAllowed,
  parseWorkItemSourceMarkdown,
  recomposeWorkItemSourceBody,
  renderWorkItemSourceMarkdown,
  rewriteWorkItemSourceTitle,
  type WorkItemSourceDisposition,
  workItemArchiveMarkerPath,
  workItemDocumentPath,
} from "../core/work-item-source.ts";
import { type ConfiguredProject, readProjectManifestSnapshot, resolveConfiguredProject } from "../shell/project.ts";
import {
  readCommittedFileIfPresent,
  readWorkingTreeFile,
  readWorkingTreeFileIfPresent,
  resolveHeadCommit,
} from "../shell/repository.ts";
import { newArtifactRefId, newWorkItemId, sha256 } from "../shell/runtime.ts";
import {
  blockExecutionTasksForApproval,
  findArtifactSnapshot,
  loadCandidateReviewEvents,
  loadCurrentApprovalForWorkItem,
  loadRunEvents,
  loadRunsForWorkItem,
  loadWorkItem,
  loadWorkItems,
  storeArtifact,
  storeWorkItem,
  transactionRollbackProved,
  updateWorkItemArchivedProjection,
  updateWorkItemLifecycle,
  updateWorkItemSourceProjection,
  withTransaction,
} from "../shell/sqlite.ts";
import {
  createWorkItemSourceFile,
  isFilePublicationUncertain,
  type ParsedWorkItemSource,
  readWorkItemArchived,
  readWorkItemSource,
  replaceWorkItemSourceFile,
  setWorkItemArchivedFile,
} from "../shell/work-item-source.ts";
import {
  type CoordinatorRuntime,
  overlappingDurableAdoption,
  pendingStageSave,
  requireRepositoryMutationAvailable,
  requireRepositorySourceAvailable,
  requireRuntimeInfrastructureSound,
  rethrowUnprovedInfrastructureFailure,
  withRepositoryMutation,
  withWorkItemOperatorMutation,
  workItemOperatorMutationIsActive,
} from "./runtime.ts";
import {
  inspectQueue,
  inspectWorkItemSource,
  isSourceBoundaryFailure,
  planNewSource,
  type QueuePlan,
  requireResolvedConcerns,
  requireSelectedRepositorySourcePaths,
  resolveSourceProject,
  type SourceBoundaryFailure,
  sourceBoundaryFailure,
} from "./source-observation.ts";

export const sourceSettlementFailure = (
  runtime: CoordinatorRuntime,
  projectId: ProjectId,
  path: WorkItemSourceSnapshot["path"],
  workItemId: WorkItemId,
  error: unknown,
  effect = "source",
): SourceBoundaryFailure => {
  rethrowUnprovedInfrastructureFailure(runtime, error);
  return sourceBoundaryFailure(
    WorkItemSourceDiagnosticSchema.parse({
      projectId,
      path,
      workItemId,
      code: "SOURCE_SETTLEMENT_REQUIRED",
      detail:
        `${effect} publication or durable WorkItem settlement remains unproved: ` +
        (error instanceof Error ? error.message : String(error)),
    }),
  );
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
    const repositoryPath = workItemDocumentPath(project.manifest.workItems.root, workItem.id, role);
    // Cold/source reconciliation must never publish a second lifecycle
    // snapshot of an unresolved adoption postimage. Only its exact intent
    // owner may dispose it; unrelated draft material remains observable.
    if (overlappingDurableAdoption(runtime, project.repositoryRoot, [repositoryPath], null)) continue;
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
      storeArtifact(
        runtime.database,
        ArtifactRefSchema.parse({
          id: newArtifactRefId(),
          ...candidate,
        }),
      );
    }
    if (findArtifactSnapshot(runtime.database, candidate) === null)
      throw new TypeError("lifecycle draft snapshot was not retained");
  }
  if ((await resolveHeadCommit(project.repositoryRoot)) !== head)
    throw new TypeError("repository HEAD changed during lifecycle draft materialization");
  for (const [path, digest] of observedDrafts) {
    const bytes = readWorkingTreeFileIfPresent(project.repositoryRoot, path);
    if ((bytes === null ? null : sha256(bytes)) !== digest)
      throw new TypeError("lifecycle draft set changed before reconciliation settled");
  }
};

const applyPlan = (runtime: CoordinatorRuntime, plan: QueuePlan): void => {
  if (plan.disposition === "REGISTERED") {
    storeWorkItem(runtime.database, plan.workItem);
    return;
  }
  const prior = loadWorkItem(runtime.database, plan.workItem.id);
  if (plan.disposition === "UPDATED") {
    const approval = loadCurrentApprovalForWorkItem(runtime.database, plan.workItem.id);
    if (prior.stage !== "IDEA" && prior.stage !== "COMPLETE" && prior.sourceSha256 !== plan.workItem.sourceSha256) {
      const anchor = stageEntryAnchor(runtime, prior);
      if ((prior.stage === "EXECUTION" || prior.stage === "AWAITING_ACCEPTANCE") && approval !== null) {
        const evidence = writeStageEntryEvidence(runtime, anchor, {
          approvalId: approval.id,
          priorSourceSha256: prior.sourceSha256,
          sourceSha256: plan.workItem.sourceSha256,
        });
        recordStageEntry(runtime, anchor, prior.stage, "R1", {
          tag: "SIGNED_RETURN",
          approvalId: approval.id,
          reason: "SOURCE_AUTHORITY_CHANGED",
          controllingRunEventId: null,
          candidateReviewEventId: null,
          evidence: [evidence],
        });
      } else {
        recordStageEntry(runtime, anchor, prior.stage, "R1", {
          tag: "SOURCE_CHANGED",
          priorSourceSha256: prior.sourceSha256,
          sourceSha256: plan.workItem.sourceSha256,
          saveRequestEventId: null,
        });
      }
    }
    if (approval !== null) blockExecutionTasksForApproval(runtime.database, approval.id);
  }
  updateWorkItemSourceProjection(runtime.database, plan.workItem);
};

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
    if (
      roots.size !== 1 ||
      !roots.has(heldRoot) ||
      !runtime.repositorySourceEffects.has(heldRoot) ||
      claims === undefined ||
      claims.size !== 1 ||
      ![...claims].some((claim) => claim.length === 1 && claim[0] === ".")
    )
      throw new TypeError("exact repository reconciliation does not own its exclusion");
  }
  for (const root of roots) {
    if (root !== heldRoot) {
      if (runtime.repositorySourceEffects.has(root)) throw new TypeError("repository source operation is active");
      if (
        loadWorkItems(runtime.database).some(
          (item) => item.repositoryRoot === root && pendingStageSave(runtime, item.id) !== null,
        )
      )
        throw new TypeError("repository source reconciliation requires exact Save settlement");
      if (operator || runtime.repositoryPathMutations.has(root))
        requireRepositoryMutationAvailable(runtime, root, ["."]);
    }
    if (
      loadWorkItems(runtime.database).some(
        (item) => item.repositoryRoot === root && runtime.operatorMutations.has(item.id),
      )
    )
      throw new TypeError("repository source reconciliation conflicts with an active mutation");
  }
  for (const root of roots) runtime.repositorySourceEffects.add(root);
  try {
    const manifests = new Map(
      [...roots].map(
        (root) => [root, requireSelectedRepositorySourcePaths(runtime, root, expectedManifestSha256).sha256] as const,
      ),
    );
    const inspected = await inspectQueue(runtime, repositoryRoots);
    const acceptance = new Set(
      loadWorkItems(runtime.database)
        .filter((value) => value.stage === "AWAITING_ACCEPTANCE")
        .map((value) => value.id),
    );
    if (
      operator &&
      inspected.plans.some((plan) => acceptance.has(plan.workItem.id) && plan.disposition !== "UNCHANGED")
    )
      throw new TypeError("changed Acceptance source requires exact targeted reconciliation");
    const plans = inspected.plans.filter((plan) => !acceptance.has(plan.workItem.id));
    const priorById = new Map(loadWorkItems(runtime.database).map((item) => [item.id, item] as const));
    const changedPlans = plans.filter(
      (plan) => JSON.stringify(priorById.get(plan.workItem.id)) !== JSON.stringify(plan.workItem),
    );
    // A settled SOURCE projection does not establish that all applicable draft
    // snapshots exist. Recover missing snapshots without repeating its lifecycle
    // effects; active Runs retain their own artifact custody.
    const draftPlans = plans.filter(
      (plan) =>
        !loadRunsForWorkItem(runtime.database, plan.workItem.id).some(
          (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
        ),
    );
    const affectedIds = [...new Set([...changedPlans, ...draftPlans].map((plan) => plan.workItem.id))].sort();
    const stablePlanProjection = (values: readonly QueuePlan[]) =>
      values.map((plan) => ({
        disposition: plan.disposition,
        source: plan.source,
        // Registration timestamps are invocation-local; every source/marker and
        // persisted identity field remains part of the guarded projection.
        workItem: Object.fromEntries(Object.entries(plan.workItem).filter(([key]) => key !== "createdAt")),
      }));

    for (const workItemId of affectedIds) {
      if (workItemOperatorMutationIsActive(runtime, workItemId)) {
        throw new TypeError("WorkItem source reconciliation conflicts with an active mutation");
      }
      if (
        loadRunsForWorkItem(runtime.database, workItemId).some(
          (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
        )
      ) {
        throw new TypeError("WorkItem source reconciliation is unavailable while a Run is active");
      }
    }

    return await withSourceMutationGuards(
      runtime,
      affectedIds,
      async () => {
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
          if (
            bytes.sha256 !== plan.source.sha256 ||
            readWorkItemArchived(plan.workItem.repositoryRoot, project.manifest.workItems.root, plan.workItem.id) !==
              plan.workItem.archived
          )
            throw new TypeError("WorkItem source or archive marker changed during reconciliation");
        }
        withTransaction(runtime.database, () => {
          for (const plan of changedPlans) applyPlan(runtime, plan);
        });
        for (const plan of draftPlans) {
          const project = inspected.projects.get(plan.workItem.projectId);
          if (project === undefined)
            throw new TypeError("WorkItem source project disappeared during draft materialization");
          await materializeLifecycleDrafts(runtime, plan.workItem, project);
        }
        for (const [root, hash] of manifests) requireSelectedRepositorySourcePaths(runtime, root, hash);
        for (const plan of plans) {
          const project = inspected.projects.get(plan.workItem.projectId);
          if (
            project === undefined ||
            JSON.stringify(loadWorkItem(runtime.database, plan.workItem.id)) !== JSON.stringify(plan.workItem) ||
            readWorkItemSource(plan.workItem.repositoryRoot, plan.workItem.sourcePath).sha256 !== plan.source.sha256 ||
            readWorkItemArchived(plan.workItem.repositoryRoot, project.manifest.workItems.root, plan.workItem.id) !==
              plan.workItem.archived
          )
            throw new TypeError("WorkItem source projection did not converge");
        }
        const byDisposition = (disposition: "REGISTERED" | WorkItemSourceDisposition): readonly WorkItemId[] =>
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
      },
      roots,
    );
  } finally {
    for (const root of roots) if (root !== heldRoot) runtime.repositorySourceEffects.delete(root);
  }
};

export const reconcileAcceptanceSource = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: ApprovalId,
  sequence: number,
): Promise<WorkItemSourceReconciliation> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const status = loadWorkItem(runtime.database, workItemId).status;
    if (status !== "ACTIVE" && status !== "BLOCKED")
      throw new TypeError("Acceptance source return owner is not active or held");
    const requireIdentity = () => {
      const workItem = loadWorkItem(runtime.database, workItemId);
      const admission = status === "BLOCKED" ? admitHeldAcceptanceIdentity : admitCurrentAcceptanceIdentity;
      const { approval, history } = admission(
        workItem,
        loadCurrentApprovalForWorkItem(runtime.database, workItemId),
        approvalId,
        sequence,
        loadCandidateReviewEvents(runtime.database, approvalId),
        loadRunsForWorkItem(runtime.database, workItemId),
      );
      return { workItem, approval, history };
    };
    const before = requireIdentity();
    const inspect = async () => {
      let plan: QueuePlan | null = null;
      let diagnostics: readonly WorkItemSourceDiagnostic[] = [];
      try {
        const source = await inspectWorkItemSource(runtime, workItemId);
        const scanned = await inspectQueue(runtime, [before.workItem.repositoryRoot]);
        diagnostics = scanned.diagnostics.filter((value) => value.workItemId === workItemId);
        if (
          diagnostics.length === 0 &&
          source.source.sha256 !== before.approval.sourceSha256 &&
          source.plan.disposition === "UPDATED"
        )
          plan = source.plan;
      } catch (error) {
        if (!isSourceBoundaryFailure(error)) throw error;
        diagnostics = [error.sourceDiagnostic];
      }
      if (plan === null && diagnostics.length === 0)
        throw new TypeError("Acceptance source is current; reconciliation not admitted");
      return { plan, diagnostics };
    };
    const first = await inspect();
    const second = await inspect();
    if (JSON.stringify(first) !== JSON.stringify(second))
      throw new TypeError("Acceptance source classification changed");
    return withTransaction(runtime.database, () => {
      const current = requireIdentity();
      if (JSON.stringify(current) !== JSON.stringify(before))
        throw new TypeError("Acceptance source return identity changed");
      if (second.plan !== null) applyPlan(runtime, second.plan);
      else {
        const anchor = stageEntryAnchor(runtime, current.workItem);
        const evidence = writeStageEntryEvidence(runtime, anchor, { approvalId, observations: [first, second] });
        recordStageEntry(runtime, anchor, current.workItem.stage, "R1", {
          tag: "SIGNED_RETURN",
          approvalId,
          reason: "SOURCE_AUTHORITY_CHANGED",
          controllingRunEventId: null,
          candidateReviewEventId: null,
          evidence: [evidence],
        });
        blockExecutionTasksForApproval(runtime.database, approvalId);
        updateWorkItemLifecycle(
          runtime.database,
          workItemId,
          transitionWorkItem(current.workItem, { tag: "SOURCE_AUTHORITY_CHANGED" }),
        );
      }
      return WorkItemSourceReconciliationSchema.parse({
        registered: [],
        updated: [workItemId],
        unchanged: [],
        diagnostics: second.diagnostics,
      });
    });
  });

export const revalidateWorkItemSource = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<Readonly<{ workItem: WorkItem; source: WorkItemSourceSnapshot }>> => {
  const inspected = await inspectWorkItemSource(runtime, workItemId);
  if (inspected.plan.disposition !== "UNCHANGED") {
    throw new TypeError("WorkItem source reconciliation is required before this mutation");
  }
  return { workItem: inspected.workItem, source: inspected.source };
};

export const currentWorkItemSource = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<WorkItemSourceSnapshot> => (await inspectWorkItemSource(runtime, workItemId)).source;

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
  if (
    currentProject.repositoryRoot !== project.repositoryRoot ||
    !runtime.config.repositoryRoots.includes(project.repositoryRoot) ||
    currentManifest.sha256 !== admittedManifest.sha256 ||
    JSON.stringify(currentProject.manifest) !== JSON.stringify(currentManifest.manifest)
  ) {
    throw new TypeError("WorkItem creation project or manifest changed before publication");
  }
  requireResolvedConcerns(currentProject, command.concernIds);
  if (
    parentId !== null &&
    !linkedRemediationIsAllowed(loadWorkItem(runtime.database, parentId), command.projectId, command.schemaId)
  ) {
    throw new TypeError("derived remediation parent changed before publication");
  }
  if (loadWorkItems(runtime.database).some((value) => value.id === id))
    throw new TypeError("WorkItem identity already exists");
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
      if (
        selected.sha256 !== admittedManifest.sha256 ||
        JSON.stringify(selected.manifest) !== JSON.stringify(project.manifest) ||
        currentProject.repositoryRoot !== project.repositoryRoot ||
        JSON.stringify(currentProject.manifest) !== JSON.stringify(project.manifest)
      ) {
        throw new TypeError("WorkItem creation project or manifest changed before publication");
      }
      requireResolvedConcerns(project, command.concernIds);
      if (
        parentId !== null &&
        !linkedRemediationIsAllowed(loadWorkItem(runtime.database, parentId), command.projectId, command.schemaId)
      ) {
        throw new TypeError("derived remediation parent changed before publication");
      }
      if (loadWorkItems(runtime.database).some((value) => value.id === id)) {
        throw new TypeError("WorkItem identity already exists");
      }

      let created: ReturnType<typeof createWorkItemSourceFile>;
      try {
        created = createWorkItemSourceFile(project.repositoryRoot, project.manifest.workItems.root, id, markdown);
      } catch (error) {
        if (isFilePublicationUncertain(error))
          throw sourceSettlementFailure(runtime, command.projectId, sourcePath, id, error);
        throw error;
      }
      let source: ParsedWorkItemSource;
      try {
        source = readWorkItemSource(project.repositoryRoot, created.path);
      } catch (error) {
        throw sourceSettlementFailure(runtime, project.manifest.projectId, created.path, id, error);
      }
      if (
        source.path !== sourcePath ||
        source.metadata.id !== id ||
        source.sha256 !== created.sha256 ||
        source.markdown !== markdown
      ) {
        throw sourceSettlementFailure(
          runtime,
          command.projectId,
          sourcePath,
          id,
          new TypeError("created source readback identity differs"),
        );
      }
      const plan = planNewSource(source, project, "CREATED", false);
      settlePublishedSourceMutation(runtime, plan.workItem, "source creation", () => {
        requireSelectedRepositorySourcePaths(runtime, project.repositoryRoot, admittedManifest.sha256);
        const observed = readWorkItemSource(project.repositoryRoot, sourcePath);
        if (observed.metadata.id !== id || observed.sha256 !== created.sha256 || observed.markdown !== markdown)
          throw new TypeError("created source identity changed before registration");
        if (
          parentId !== null &&
          !linkedRemediationIsAllowed(loadWorkItem(runtime.database, parentId), command.projectId, command.schemaId)
        )
          throw new TypeError("derived remediation parent changed before registration");
        const registered = loadWorkItems(runtime.database).find((item) => item.id === id);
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

const activeRunExists = (runtime: CoordinatorRuntime, workItemId: WorkItemId): boolean =>
  loadRunsForWorkItem(runtime.database, workItemId).some(
    (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
  );

const requirePersistedSourceMutationOwner = (runtime: CoordinatorRuntime, expected: WorkItem): void => {
  requireRuntimeInfrastructureSound(runtime);
  const current = loadWorkItem(runtime.database, expected.id);
  requireRepositorySourceAvailable(runtime, current.repositoryRoot);
  requireSelectedRepositorySourcePaths(runtime, current.repositoryRoot);
  if (JSON.stringify(current) !== JSON.stringify(expected))
    throw new TypeError("WorkItem source mutation owner changed");
  if (activeRunExists(runtime, current.id)) throw new TypeError("WorkItem source cannot change while a Run is active");
  if (current.stage === "EXECUTION" || current.stage === "AWAITING_ACCEPTANCE" || current.stage === "COMPLETE") {
    throw new TypeError("WorkItem source is read-only in EXECUTION/COMPLETE");
  }
};

const requirePersistedSettledSourceMutationOwner = (
  runtime: CoordinatorRuntime,
  expected: WorkItem,
  fence: SettledStageWriteFence,
): void => {
  requireRuntimeInfrastructureSound(runtime);
  const current = loadWorkItem(runtime.database, expected.id);
  requireRepositorySourceAvailable(runtime, current.repositoryRoot);
  requireSelectedRepositorySourcePaths(runtime, current.repositoryRoot);
  if (JSON.stringify(current) !== JSON.stringify(expected))
    throw new TypeError("WorkItem source mutation owner changed");
  if (current.stage === "EXECUTION" || current.stage === "AWAITING_ACCEPTANCE" || current.stage === "COMPLETE") {
    throw new TypeError("WorkItem source is read-only in EXECUTION/COMPLETE");
  }
  const runs = loadRunsForWorkItem(runtime.database, current.id);
  const events = runs.flatMap((run) => loadRunEvents(runtime.database, run.id));
  if (!settledStageWriteFenceIsAdmitted(current, runs, events, fence)) {
    throw new TypeError("settled source write fence is no longer admitted");
  }
};

const saveWorkItemSourceUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: ExpectedHashMarkdownWrite,
  fence?: SettledStageWriteFence,
): Promise<ExpectedHashWriteResult> => {
  const command = ExpectedHashMarkdownWriteSchema.parse(input);
  const inspected = await inspectWorkItemSource(runtime, workItemId);
  const requireOwner = (expected: WorkItem): void =>
    fence === undefined
      ? requirePersistedSourceMutationOwner(runtime, expected)
      : requirePersistedSettledSourceMutationOwner(runtime, expected, fence);

  requireOwner(inspected.workItem);
  if (command.expectedSha256 !== inspected.source.sha256) {
    return ExpectedHashWriteResultSchema.parse({
      tag: "STALE",
      currentSha256: inspected.source.sha256,
    });
  }

  const existing = inspected.workItem;

  const proposedHash = sha256(new TextEncoder().encode(command.markdown));
  if (existing.sourceSha256 !== inspected.source.sha256)
    throw new TypeError("source reconciliation is required before Save");
  if (proposedHash === existing.sourceSha256)
    return ExpectedHashWriteResultSchema.parse({ tag: "UPDATED", sha256: proposedHash });
  const proposed = parseWorkItemSourceMarkdown(existing.sourcePath, proposedHash, command.markdown);
  const project = await resolveSourceProject(runtime, proposed);
  requireResolvedConcerns(project, proposed.metadata.concernIds);
  const classification = classifyExistingWorkItemSource(
    existing,
    proposed,
    loadRunsForWorkItem(runtime.database, existing.id).some((run) => run.role === "STAGE"),
  );
  if (classification.tag === "REJECT") {
    throw new TypeError(classification.detail);
  }

  requireOwner(existing);
  const sourceRepositoryRoot = existing.repositoryRoot;
  const sourcePath = existing.sourcePath;
  if (
    project.repositoryRoot !== sourceRepositoryRoot ||
    workItemDocumentPath(project.manifest.workItems.root, existing.id, "SOURCE") !== sourcePath ||
    JSON.stringify(readProjectManifestSnapshot(sourceRepositoryRoot).manifest) !== JSON.stringify(project.manifest)
  ) {
    throw new TypeError("WorkItem source manifest or target changed before write");
  }
  const admission = await beginStageSave(
    runtime,
    existing,
    { tag: "SOURCE" },
    command.expectedSha256,
    proposedHash,
    fence,
  );
  const anchorless = admission !== null && "tag" in admission ? admission : null;
  const request: StageSaveRequest | null = admission !== null && !("tag" in admission) ? admission : null;
  let result: ExpectedHashWriteResult;
  try {
    result = replaceWorkItemSourceFile(
      sourceRepositoryRoot,
      sourcePath,
      command.expectedSha256,
      command.markdown,
      request?.id,
    );
  } catch (error) {
    if (request !== null || isFilePublicationUncertain(error))
      throw sourceSettlementFailure(runtime, existing.projectId, sourcePath, existing.id, error);
    throw error;
  }
  if (result.tag === "STALE") {
    if (request !== null) {
      try {
        abortStageSave(runtime, existing, request);
      } catch (error) {
        throw sourceSettlementFailure(runtime, existing.projectId, sourcePath, existing.id, error);
      }
    }
    return result;
  }

  let source: ParsedWorkItemSource;
  try {
    source = readWorkItemSource(sourceRepositoryRoot, sourcePath);
  } catch (error) {
    throw sourceSettlementFailure(runtime, existing.projectId, sourcePath, existing.id, error);
  }
  if (source.sha256 !== result.sha256 || source.metadata.id !== existing.id || source.markdown !== command.markdown) {
    throw sourceSettlementFailure(
      runtime,
      existing.projectId,
      sourcePath,
      existing.id,
      new TypeError("source publication readback differs"),
    );
  }
  const lifecycle =
    classification.disposition === "UPDATED"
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
  if (anchorless !== null) {
    let preparation: AnchorlessStageSettlement;
    try {
      preparation = await prepareAnchorlessStageSettlement(
        runtime,
        existing,
        anchorless,
        next,
        "R1",
        {
          tag: "SOURCE_CHANGED",
          priorSourceSha256: existing.sourceSha256,
          sourceSha256: next.sourceSha256,
          saveRequestEventId: null,
        },
        source,
      );
    } catch (error) {
      throw sourceSettlementFailure(runtime, existing.projectId, sourcePath, existing.id, error);
    }
    const schedule = settlePublishedSourceMutation(runtime, existing, "source Save", () => {
      if (canonicalJson(loadWorkItem(runtime.database, existing.id)) !== canonicalJson(existing))
        throw new TypeError("source Save owner changed before anchorless settlement");
      const observed = readWorkItemSource(sourceRepositoryRoot, sourcePath);
      if (
        observed.sha256 !== result.sha256 ||
        observed.markdown !== command.markdown ||
        observed.metadata.id !== existing.id
      )
        throw new TypeError("source publication identity changed before anchorless settlement");
      if (
        JSON.stringify(readProjectManifestSnapshot(sourceRepositoryRoot).manifest) !== JSON.stringify(project.manifest)
      )
        throw new TypeError("source manifest changed before anchorless settlement");
      if (sha256(readWorkingTreeFile(sourceRepositoryRoot, sourcePath)) !== source.sha256)
        throw new TypeError("source publication bytes changed before anchorless settlement");
      updateWorkItemSourceProjection(runtime.database, next);
      if (classification.disposition === "UPDATED") {
        const approval = loadCurrentApprovalForWorkItem(runtime.database, existing.id);
        if (approval !== null) blockExecutionTasksForApproval(runtime.database, approval.id);
      }
      return preparation.commit();
    });
    schedule();
    return result;
  }
  settlePublishedSourceMutation(runtime, existing, "source Save", () => {
    if (request === null) requireOwner(existing);
    const observed = readWorkItemSource(sourceRepositoryRoot, sourcePath);
    if (
      observed.sha256 !== result.sha256 ||
      observed.markdown !== command.markdown ||
      observed.metadata.id !== existing.id
    )
      throw new TypeError("source publication identity changed before settlement");
    if (JSON.stringify(readProjectManifestSnapshot(sourceRepositoryRoot).manifest) !== JSON.stringify(project.manifest))
      throw new TypeError("source manifest changed before settlement");
    if (request !== null)
      commitStageSave(runtime, existing, request, "R1", {
        tag: "SOURCE_CHANGED",
        priorSourceSha256: existing.sourceSha256,
        sourceSha256: next.sourceSha256,
        saveRequestEventId: request.id,
      });
    updateWorkItemSourceProjection(runtime.database, next);
    if (classification.disposition === "UPDATED") {
      const approval = loadCurrentApprovalForWorkItem(runtime.database, existing.id);
      if (approval !== null) blockExecutionTasksForApproval(runtime.database, approval.id);
    }
  });
  return result;
};

export const recoverSourceSaveUnlocked = async (
  runtime: CoordinatorRuntime,
  existing: WorkItem,
  request: StageSaveRequest,
): Promise<void> => {
  if (request.event.target.tag !== "SOURCE" || existing.sourceSha256 !== request.event.baseSha256)
    throw new TypeError("source Save recovery identity changed");
  if (proveStageSaveReadback(runtime, existing, request) === "BASE") {
    abortStageSave(runtime, existing, request);
    return;
  }
  const source = readWorkItemSource(existing.repositoryRoot, existing.sourcePath);
  const project = await resolveSourceProject(runtime, source);
  requireResolvedConcerns(project, source.metadata.concernIds);
  const classification = classifyExistingWorkItemSource(existing, source, true);
  if (
    classification.tag === "REJECT" ||
    classification.disposition !== "UPDATED" ||
    source.sha256 !== request.event.postimageSha256 ||
    project.repositoryRoot !== existing.repositoryRoot ||
    workItemDocumentPath(project.manifest.workItems.root, existing.id, "SOURCE") !== existing.sourcePath
  )
    throw new TypeError("source Save recovery postimage is inadmissible");
  const next = WorkItemSchema.parse({
    ...existing,
    projectId: source.metadata.projectId,
    repositoryRoot: project.repositoryRoot,
    title: source.title,
    schemaId: source.metadata.schemaId,
    sourceSha256: source.sha256,
    derivedFromWorkItemId: source.metadata.derivedFromWorkItemId ?? null,
    concernIds: source.metadata.concernIds,
    ...transitionWorkItem(existing, { tag: "SOURCE_AUTHORITY_CHANGED" }),
  });
  settlePublishedSourceMutation(runtime, existing, "source Save recovery", () => {
    if (
      JSON.stringify(readProjectManifestSnapshot(existing.repositoryRoot).manifest) !== JSON.stringify(project.manifest)
    )
      throw new TypeError("source manifest changed before recovery settlement");
    commitStageSave(runtime, existing, request, "R1", {
      tag: "SOURCE_CHANGED",
      priorSourceSha256: existing.sourceSha256,
      sourceSha256: next.sourceSha256,
      saveRequestEventId: request.id,
    });
    updateWorkItemSourceProjection(runtime.database, next);
    const approval = loadCurrentApprovalForWorkItem(runtime.database, existing.id);
    if (approval !== null) blockExecutionTasksForApproval(runtime.database, approval.id);
  });
};

const withSourcePathMutation = <T>(
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  operation: () => Promise<T>,
  archive = false,
): Promise<T> =>
  withWorkItemOperatorMutation(runtime, workItemId, () => {
    const item = loadWorkItem(runtime.database, workItemId);
    const paths = archive
      ? [
          item.sourcePath,
          workItemArchiveMarkerPath(
            requireSelectedRepositorySourcePaths(runtime, item.repositoryRoot).manifest.workItems.root,
            item.id,
          ),
        ]
      : [item.sourcePath];
    return withRepositoryMutation(runtime, item.repositoryRoot, paths, operation);
  });

export const saveWorkItemSource = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: ExpectedHashMarkdownWrite,
): Promise<ExpectedHashWriteResult> =>
  withSourcePathMutation(runtime, workItemId, () => saveWorkItemSourceUnlocked(runtime, workItemId, input));

const saveWorkItemSourceBodyUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: ExpectedHashWorkItemBodyWrite,
): Promise<ExpectedHashWriteResult> => {
  const command = ExpectedHashWorkItemBodyWriteSchema.parse(input);
  const fence: SettledStageWriteFence | undefined =
    "expectedStage" in command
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
    return ExpectedHashWriteResultSchema.parse({
      tag: "STALE",
      currentSha256: inspected.source.sha256,
    });
  }

  const markdown = recomposeWorkItemSourceBody(inspected.source.markdown, command.bodyMarkdown);
  return saveWorkItemSourceUnlocked(
    runtime,
    workItemId,
    {
      expectedSha256: command.expectedSha256,
      markdown,
    },
    fence,
  );
};

export const saveWorkItemSourceBody = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: ExpectedHashWorkItemBodyWrite,
): Promise<ExpectedHashWriteResult> =>
  withSourcePathMutation(runtime, workItemId, () => saveWorkItemSourceBodyUnlocked(runtime, workItemId, input));

const updateWorkItemTitleUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: UpdateWorkItemTitle,
): Promise<ExpectedHashWriteResult> => {
  const command = UpdateWorkItemTitleSchema.parse(input);
  const validated = await revalidateWorkItemSource(runtime, workItemId);
  if (
    validated.workItem.stage === "EXECUTION" ||
    validated.workItem.stage === "AWAITING_ACCEPTANCE" ||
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
  const markdown = rewriteWorkItemSourceTitle(validated.source.markdown, command.title);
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
  withSourcePathMutation(runtime, workItemId, () => updateWorkItemTitleUnlocked(runtime, workItemId, input));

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
  const project = await resolveConfiguredProject([workItem.repositoryRoot], workItem.projectId);
  // The diagnostic remains a WorkItem source diagnostic: callers can recover
  // through the source boundary while the detail identifies the marker effect.
  const markerState = readWorkItemArchived(project.repositoryRoot, project.manifest.workItems.root, workItem.id);
  requireRuntimeInfrastructureSound(runtime);
  if (
    JSON.stringify(loadWorkItem(runtime.database, workItem.id)) !== JSON.stringify(workItem) ||
    activeRunExists(runtime, workItem.id) ||
    workItemDocumentPath(project.manifest.workItems.root, workItem.id, "SOURCE") !== workItem.sourcePath ||
    JSON.stringify(readProjectManifestSnapshot(project.repositoryRoot).manifest) !== JSON.stringify(project.manifest) ||
    sha256(readWorkingTreeFile(project.repositoryRoot, workItem.sourcePath)) !== workItem.sourceSha256 ||
    markerState !== command.expectedArchived
  ) {
    throw new TypeError("WorkItem archive owner, source root or marker changed before publication");
  }
  try {
    setWorkItemArchivedFile(project.repositoryRoot, project.manifest.workItems.root, workItem.id, command.archived);
  } catch (error) {
    if (isFilePublicationUncertain(error))
      throw sourceSettlementFailure(
        runtime,
        workItem.projectId,
        workItem.sourcePath,
        workItem.id,
        error,
        "archive marker",
      );
    throw error;
  }
  return settlePublishedSourceMutation(runtime, workItem, "archive marker", () => {
    if (
      JSON.stringify(loadWorkItem(runtime.database, workItem.id)) !== JSON.stringify(workItem) ||
      activeRunExists(runtime, workItem.id) ||
      JSON.stringify(readProjectManifestSnapshot(project.repositoryRoot).manifest) !==
        JSON.stringify(project.manifest) ||
      sha256(readWorkingTreeFile(project.repositoryRoot, workItem.sourcePath)) !== workItem.sourceSha256 ||
      readWorkItemArchived(project.repositoryRoot, project.manifest.workItems.root, workItem.id) !== command.archived
    ) {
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
  withSourcePathMutation(runtime, workItemId, () => setWorkItemArchivedUnlocked(runtime, workItemId, input), true);
