import { canonicalJson } from "../core/canonical.ts";
import {
  type SetWorkItemArchived,
  SetWorkItemArchivedSchema,
  type UpdateWorkItemTitle,
  UpdateWorkItemTitleSchema,
  UpstreamReturnStageSchema,
  type WorkItem,
  type WorkItemId,
  WorkItemSchema,
} from "../core/contracts.ts";
import { transitionWorkItem } from "../core/lifecycle.ts";
import {
  type CreateSource,
  CreateSourceSchema,
  type SaveSource,
  SaveSourceSchema,
  type SourceContent,
  SourceContentSchema,
} from "../core/lifecycle-content.ts";
import { classifyExistingWorkItemSource } from "../core/work-item-source.ts";
import { newArtifactRefId, newWorkItemId, nowIsoDateTime, sha256Text } from "../shell/runtime.ts";
import {
  blockExecutionTasksForApproval,
  loadCurrentApprovalForWorkItem,
  loadRunEvents,
  loadRunsForWorkItem,
  loadWorkItem,
  loadWorkItemDecisions,
  storeWorkItem,
  updateWorkItemArchivedProjection,
  updateWorkItemLifecycle,
  updateWorkItemSourceProjection,
  withTransaction,
} from "../shell/sqlite.ts";
import {
  type CoordinatorRuntime,
  requireRuntimeInfrastructureSound,
  rethrowUnprovedInfrastructureFailure,
  withRepositoryMutation,
  withWorkItemOperatorMutation,
} from "./runtime.ts";
import {
  inspectWorkItemSource,
  requireSourceContext,
  resolveSourceProject,
  selectedSource,
} from "./source-observation.ts";
import { drainSettledSaveProvider, settleLifecycleSave } from "./stage-save.ts";

export { inspectWorkItemSource as revalidateWorkItemSource } from "./source-observation.ts";
export const currentWorkItemSource = async (runtime: CoordinatorRuntime, id: WorkItemId) =>
  (await inspectWorkItemSource(runtime, id)).source;

const writeSourceState = <T>(runtime: CoordinatorRuntime, operation: () => T): T => {
  requireRuntimeInfrastructureSound(runtime);
  if (runtime.schedulerStopped) throw new TypeError("SCHEDULER_STOPPED");
  try {
    return withTransaction(runtime.database, operation);
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    throw error;
  }
};

const sourceFields = (content: SourceContent, repositoryRoot: string) => ({
  projectId: content.projectId,
  repositoryRoot,
  title: content.title,
  schemaId: content.schemaId,
  concernIds: content.concernIds,
  derivedFromWorkItemId: content.derivedFromWorkItemId ?? null,
  sourceRevisionId: newArtifactRefId(),
});

export const createWorkItemFromSource = async (
  runtime: CoordinatorRuntime,
  input: CreateSource,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<WorkItem> => {
  const content = SourceContentSchema.parse({ ...CreateSourceSchema.parse(input), formatVersion: 2 });
  const project = await resolveSourceProject(runtime, content);
  if (!repositoryRoots.includes(project.repositoryRoot)) throw new TypeError("Project is unavailable for intake");
  const id = newWorkItemId();
  return withWorkItemOperatorMutation(runtime, id, () =>
    withRepositoryMutation(runtime, project.repositoryRoot, ["pontivus-order.toml"], () =>
      writeSourceState(runtime, () => {
        requireSourceContext(runtime, project, content);
        const item = WorkItemSchema.parse({
          ...sourceFields(content, project.repositoryRoot),
          id,
          origin: "CREATED",
          stage: "IDEA",
          status: "ACTIVE",
          outcome: null,
          archived: false,
          createdAt: nowIsoDateTime(),
        });
        return storeWorkItem(runtime.database, item, content);
      }),
    ),
  );
};

const mutationContext = (runtime: CoordinatorRuntime, id: WorkItemId) => {
  const runs = loadRunsForWorkItem(runtime.database, id);
  return canonicalJson({
    item: loadWorkItem(runtime.database, id),
    decisions: loadWorkItemDecisions(runtime.database, id).length,
    runs: runs.map((run) => [run.id, run.status, loadRunEvents(runtime.database, run.id).length]),
  });
};

const mutateSource = async <T>(
  runtime: CoordinatorRuntime,
  id: WorkItemId,
  content: SourceContent | undefined,
  prepare: (item: WorkItem, root: string) => Promise<() => T> | (() => T),
): Promise<T> =>
  withWorkItemOperatorMutation(runtime, id, async () => {
    const item = loadWorkItem(runtime.database, id);
    const current = selectedSource(runtime, item).content;
    const context = mutationContext(runtime, id);
    const original = await resolveSourceProject(runtime, current);
    if (original.repositoryRoot !== item.repositoryRoot) throw new TypeError("WorkItem Project root changed");
    const target =
      content && content.projectId !== item.projectId ? await resolveSourceProject(runtime, content) : original;
    const operation = await prepare(item, target.repositoryRoot);
    const commit = () =>
      writeSourceState(runtime, () => {
        if (mutationContext(runtime, id) !== context) throw new TypeError("WorkItem source owner changed");
        if (item.stage === "EXECUTION" || item.stage === "AWAITING_ACCEPTANCE")
          throw new TypeError("WorkItem is executing");
        requireSourceContext(runtime, original, current);
        if (content) requireSourceContext(runtime, target, content);
        return operation();
      });
    return withRepositoryMutation(runtime, item.repositoryRoot, ["pontivus-order.toml"], () =>
      target === original
        ? commit()
        : withRepositoryMutation(runtime, target.repositoryRoot, ["pontivus-order.toml"], commit),
    );
  });

export const saveWorkItemSource = async (runtime: CoordinatorRuntime, id: WorkItemId, input: SaveSource) => {
  const command = SaveSourceSchema.parse(input);
  const { content, expectedBaseRevisionId } = command;
  return mutateSource(runtime, id, content, async (item, root) => {
    if (item.sourceRevisionId !== expectedBaseRevisionId || item.stage === "COMPLETE")
      throw new TypeError("Stale or closed SOURCE revision");
    const { artifactRef } = selectedSource(runtime, item);
    const classification = classifyExistingWorkItemSource(
      item,
      artifactRef,
      content,
      sha256Text(canonicalJson(content)),
      loadRunsForWorkItem(runtime.database, id).some((run) => run.role === "STAGE"),
    );
    if (classification.tag === "REJECT") throw new TypeError(`${classification.code}: ${classification.detail}`);
    if (classification.disposition === "UNCHANGED") return () => artifactRef;
    const next = WorkItemSchema.parse({
      ...item,
      ...sourceFields(content, root),
      ...transitionWorkItem(item, { tag: "SOURCE_AUTHORITY_CHANGED" }),
    });
    const fence =
      "expectedRunId" in command
        ? {
            expectedStage: UpstreamReturnStageSchema.parse(item.stage),
            expectedRunId: command.expectedRunId,
            expectedRunEventSequence: command.expectedRunEventSequence,
            discardProposalEventId: command.discardProposalEventId ?? null,
          }
        : undefined;
    if (fence) await drainSettledSaveProvider(runtime, item, fence);
    return () => {
      settleLifecycleSave(runtime, item, { tag: "SOURCE" }, expectedBaseRevisionId, next.sourceRevisionId, fence);
      updateWorkItemLifecycle(runtime.database, id, next);
      const stored = updateWorkItemSourceProjection(runtime.database, next, content, expectedBaseRevisionId);
      const approval = loadCurrentApprovalForWorkItem(runtime.database, id);
      if (approval) blockExecutionTasksForApproval(runtime.database, approval.id);
      return selectedSource(runtime, stored).artifactRef;
    };
  });
};

export const updateWorkItemTitle = async (runtime: CoordinatorRuntime, id: WorkItemId, input: UpdateWorkItemTitle) => {
  const { expectedSourceRevisionId, title } = UpdateWorkItemTitleSchema.parse(input);
  const { content } = selectedSource(runtime, loadWorkItem(runtime.database, id));
  return saveWorkItemSource(runtime, id, {
    expectedBaseRevisionId: expectedSourceRevisionId,
    content: { ...content, title },
  });
};

export const setWorkItemArchived = async (runtime: CoordinatorRuntime, id: WorkItemId, input: SetWorkItemArchived) => {
  const { expectedArchived, archived } = SetWorkItemArchivedSchema.parse(input);
  return mutateSource(runtime, id, undefined, (item) => () => {
    if (item.archived !== expectedArchived || archived === expectedArchived)
      throw new TypeError("WorkItem archive state changed");
    if (
      loadRunsForWorkItem(runtime.database, id).some(
        (run) =>
          run.status === "RUNNING" ||
          run.status === "WAITING_FOR_INPUT" ||
          runtime.activeProviders.has(run.id) ||
          runtime.activeProviderDrains.has(run.id),
      )
    )
      throw new TypeError("Cannot archive or restore while a Run is active");
    return updateWorkItemArchivedProjection(runtime.database, id, archived);
  });
};
