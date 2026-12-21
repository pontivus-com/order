import { canonicalJson } from "../core/canonical.ts";
import {
  type ArtifactRefId,
  type ArtifactRef,
  ArtifactRefSchema,
  type ExpectedHashArtifactWrite,
  ExpectedHashArtifactWriteSchema,
  MarkdownTextSchema,
  type ExpectedHashWriteResult,
  ExpectedHashWriteResultSchema,
  type WorkItem,
  type WorkItemId,
  type ReadinessRepairCommand,
  type StageDocumentInitCommand,
  StageDocumentInitCommandSchema,
} from "../core/contracts.ts";
import { artifactDirectEditIsAllowed, artifactReturnOwner, transitionWorkItem } from "../core/lifecycle.ts";
import { artifactRoleForStage, type PreSignoffStage } from "../core/governance.ts";
import { stageTemplateForSchema, workItemDocumentPath } from "../core/work-item-source.ts";
import { createRegularFileExclusive } from "../shell/file-write.ts";
import { readArtifactBytes } from "../shell/authority-bytes.ts";
import {
  ensureInsideRoot,
  isFilePublicationUncertain,
  readWorkingTreeFile,
  readWorkingTreeFileIfPresent,
  replaceWorkingTreeMarkdown,
} from "../shell/repository.ts";
import { newArtifactRefId, sha256 } from "../shell/runtime.ts";
import { loadWorkItemDecisions, storeArtifact, updateWorkItemLifecycle } from "../shell/sqlite.ts";
import { currentFileArtifact, getArtifact, getWorkItem } from "./authority.ts";
import { listRuns, listRunEvents } from "./run.ts";
import {
  settledStageWriteFenceIsAdmitted,
  unsettledHumanStagePublications,
  type StageSaveRequest,
} from "../core/stage-admission.ts";
import { abortStageSave, beginStageSave, commitStageSave, proveStageSaveReadback } from "./stage-save.ts";
import {
  type CoordinatorRuntime,
  requireRuntimeInfrastructureSound,
  withRepositoryMutation,
  withWorkItemOperatorMutation,
} from "./runtime.ts";
import { requireSelectedRepositorySourcePaths } from "./source-observation.ts";
import {
  revalidateWorkItemSource,
  settlePublishedSourceMutation,
  sourceSettlementFailure,
} from "./work-item-source.ts";

export const readArtifactContent = async (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
): Promise<Uint8Array> => {
  const artifact = getArtifact(runtime, artifactRefId);
  const workItem = getWorkItem(runtime, artifact.workItemId);
  return readArtifactBytes(runtime.stateRoot, workItem.repositoryRoot, artifact);
};

/** Caller retains the human mutation guard; initialization never selects a phase. */
export const ensureHumanStageDocument = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedStage: PreSignoffStage,
): Promise<ArtifactRef> => {
  if (!runtime.operatorMutations.has(workItemId))
    throw new TypeError("human document creation requires its mutation owner");
  const item = getWorkItem(runtime, workItemId);
  if (item.stage !== expectedStage) throw new TypeError("selected human phase changed");
  const selected = requireSelectedRepositorySourcePaths(runtime, item.repositoryRoot);
  const path = workItemDocumentPath(selected.manifest.workItems.root, item.id, expectedStage);
  const template = stageTemplateForSchema(item.schemaId, expectedStage);
  if (template === null) throw new TypeError("selected phase has no document template");
  return withRepositoryMutation(runtime, item.repositoryRoot, [path], async () => {
    const validated = await revalidateWorkItemSource(runtime, item.id);
    requireSelectedRepositorySourcePaths(runtime, item.repositoryRoot, selected.sha256);
    if (canonicalJson(validated.workItem) !== canonicalJson(item)) throw new TypeError("human document owner changed");
    if (readWorkingTreeFileIfPresent(item.repositoryRoot, path) === null)
      createRegularFileExclusive(ensureInsideRoot(item.repositoryRoot, path, true), new TextEncoder().encode(template));
    const artifact = await currentFileArtifact(runtime, item, path, artifactRoleForStage(expectedStage), null);
    const readback = await revalidateWorkItemSource(runtime, item.id);
    requireSelectedRepositorySourcePaths(runtime, item.repositoryRoot, selected.sha256);
    if (
      canonicalJson(readback.workItem) !== canonicalJson(item) ||
      sha256(readWorkingTreeFile(item.repositoryRoot, path)) !== artifact.sha256
    )
      throw new TypeError("human document owner changed during readback");
    return artifact;
  });
};

export const createHumanStageDocument = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  input: StageDocumentInitCommand,
): Promise<ArtifactRef> =>
  withWorkItemOperatorMutation(runtime, workItemId, () => {
    const command = StageDocumentInitCommandSchema.parse(input);
    const item = getWorkItem(runtime, workItemId);
    const decisions = loadWorkItemDecisions(runtime.database, item.id);
    const runs = listRuns(runtime, item.id);
    if (
      item.stage !== command.expectedStage ||
      item.sourceSha256 !== command.expectedSourceSha256 ||
      (decisions.at(-1)?.sequence ?? 0) !== command.expectedDecisionSequence
    )
      throw new TypeError("human document command identity changed");
    if (
      runtime.unprovedProcessSettlement !== null ||
      unsettledHumanStagePublications(
        decisions,
        runs.flatMap((run) => listRunEvents(runtime, run.id)),
      ).length > 0 ||
      runs.some(
        (run) =>
          run.status === "RUNNING" ||
          run.status === "WAITING_FOR_INPUT" ||
          runtime.activeProviders.has(run.id) ||
          runtime.activeProviderDrains.has(run.id) ||
          runtime.stageTurnTasks.has(run.id),
      )
    )
      throw new TypeError("human document creation requires settled material effects");
    return ensureHumanStageDocument(runtime, item.id, command.expectedStage);
  });

const saveArtifactContentUnlocked = async (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
  input: ExpectedHashArtifactWrite,
): Promise<ExpectedHashWriteResult> => {
  const command = ExpectedHashArtifactWriteSchema.parse(input);
  const fence = "expectedStage" in command ? command : undefined;
  const admitted = (item: WorkItem): boolean => {
    const runs = listRuns(runtime, item.id);
    return fence
      ? settledStageWriteFenceIsAdmitted(
          item,
          runs,
          runs.flatMap((run) => listRunEvents(runtime, run.id)),
          fence,
        )
      : !runs.some((run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT");
  };
  const artifact = getArtifact(runtime, artifactRefId);
  const validated = await revalidateWorkItemSource(runtime, artifact.workItemId);
  const workItem = validated.workItem;

  if (!admitted(workItem)) {
    throw new TypeError("lifecycle Markdown cannot change while a Run is active");
  }
  if (artifact.role === "R3" || workItem.stage === "EXECUTION" || workItem.stage === "COMPLETE") {
    throw new TypeError("lifecycle Markdown is read-only in readiness or signed delivery");
  }
  if (!artifactDirectEditIsAllowed(workItem, artifact)) {
    throw new TypeError("ArtifactRef is not directly editable in the current WorkItem state");
  }
  const owner = artifactReturnOwner(artifact);
  const manifest = requireSelectedRepositorySourcePaths(runtime, workItem.repositoryRoot);
  const requireOwner = (): WorkItem => {
    requireRuntimeInfrastructureSound(runtime);
    requireSelectedRepositorySourcePaths(runtime, workItem.repositoryRoot, manifest.sha256);
    const current = getWorkItem(runtime, workItem.id);
    if (
      canonicalJson(current) !== canonicalJson(workItem) ||
      canonicalJson(getArtifact(runtime, artifact.id)) !== canonicalJson(artifact) ||
      sha256(readWorkingTreeFile(workItem.repositoryRoot, workItem.sourcePath)) !== workItem.sourceSha256 ||
      !artifactDirectEditIsAllowed(current, artifact) ||
      !admitted(current)
    )
      throw new TypeError("lifecycle Markdown mutation owner changed");
    return current;
  };
  requireOwner();
  const currentHash = sha256(readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath));
  if (command.expectedSha256 !== artifact.sha256 || currentHash !== artifact.sha256) {
    return ExpectedHashWriteResultSchema.parse({
      tag: "STALE",
      currentSha256: currentHash,
    });
  }

  const postimage = sha256(new TextEncoder().encode(command.markdown));
  if (postimage === currentHash) return ExpectedHashWriteResultSchema.parse({ tag: "UPDATED", sha256: postimage });
  const admission = await beginStageSave(
    runtime,
    workItem,
    { tag: "ARTIFACT", artifactRefId: artifact.id },
    currentHash,
    postimage,
    fence,
  );
  const request: StageSaveRequest | null = admission;
  let result: ExpectedHashWriteResult;
  const effect = `lifecycle Markdown ${artifact.repositoryPath}`;
  try {
    result = replaceWorkingTreeMarkdown(
      workItem.repositoryRoot,
      artifact.repositoryPath,
      command.expectedSha256,
      command.markdown,
      request?.id,
    );
  } catch (error) {
    if (request !== null || isFilePublicationUncertain(error))
      throw sourceSettlementFailure(runtime, workItem.projectId, workItem.sourcePath, workItem.id, error, effect);
    throw error;
  }
  if (result.tag === "STALE") {
    if (request !== null) {
      try {
        abortStageSave(runtime, workItem, request);
      } catch (error) {
        throw sourceSettlementFailure(runtime, workItem.projectId, workItem.sourcePath, workItem.id, error, effect);
      }
    }
    return result;
  }

  const nextArtifact = ArtifactRefSchema.parse({
    ...artifact,
    id: newArtifactRefId(),
    sha256: result.sha256,
    gitCommit: null,
  });
  settlePublishedSourceMutation(runtime, workItem, effect, () => {
    const current = request === null ? requireOwner() : getWorkItem(runtime, workItem.id);
    if (sha256(readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath)) !== nextArtifact.sha256)
      throw new TypeError("lifecycle Markdown publication identity changed before settlement");
    const transition = transitionWorkItem(current, {
      tag: "LIFECYCLE_ARTIFACT_CHANGED",
      owner,
    });
    if (request !== null)
      commitStageSave(runtime, workItem, request, owner, {
        tag: "ARTIFACT_CHANGED",
        priorArtifactRefId: artifact.id,
        artifactRefId: nextArtifact.id,
        saveRequestEventId: request.id,
      });
    storeArtifact(runtime.database, nextArtifact);
    updateWorkItemLifecycle(runtime.database, current.id, transition);
  });
  return result;
};

/**
 * The one narrow write for an admitted §11.2 readiness repair. It is a new
 * guarded writer, never a relaxation of the ordinary R3 read-only artifact PUT:
 * it accepts only the exact upstream target named by an admitted R3 advisory,
 * with its exact current-hash CAS, and registers a new ArtifactRef for the
 * owning stage. The caller supplies an async `prepare` (pure context/identity
 * recomputation after the physical write) and a synchronous `settle` that owns
 * every additional durable effect; both run before the single atomic DB
 * settlement, and any mismatch aborts the staged Save and restores base bytes.
 */
export const repairReadinessArtifact = async <T>(
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: ReadinessRepairCommand,
  prepare: (next: ArtifactRef) => Promise<T>,
  settle: (next: ArtifactRef, prepared: T) => void,
): Promise<ArtifactRef> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const item = getWorkItem(runtime, workItemId);
    const target = command.target;
    const artifact = getArtifact(runtime, target.artifactRefId);
    if (
      (item.stage !== "R3" && item.stage !== "AWAITING_SIGNOFF") ||
      target.owner === "R3" ||
      artifactRoleForStage(target.owner) !== target.role ||
      artifact.workItemId !== item.id ||
      artifact.role !== target.role ||
      artifact.repositoryPath !== target.repositoryPath ||
      artifact.sha256 !== target.sha256 ||
      artifact.authorityLayer !== null ||
      artifact.orderSource !== undefined
    )
      throw new TypeError("readiness repair target is not the exact admitted upstream artifact");
    const selected = requireSelectedRepositorySourcePaths(runtime, item.repositoryRoot);
    const validated = await revalidateWorkItemSource(runtime, item.id);
    requireSelectedRepositorySourcePaths(runtime, item.repositoryRoot, selected.sha256);
    if (canonicalJson(validated.workItem) !== canonicalJson(item)) throw new TypeError("repair WorkItem owner changed");
    const runs = listRuns(runtime, item.id);
    if (
      runtime.unprovedProcessSettlement !== null ||
      runs.some(
        (run) =>
          run.status === "RUNNING" ||
          run.status === "WAITING_FOR_INPUT" ||
          runtime.activeProviders.has(run.id) ||
          runtime.activeProviderDrains.has(run.id) ||
          runtime.stageTurnTasks.has(run.id),
      )
    )
      throw new TypeError("readiness repair requires settled material effects");
    requireRuntimeInfrastructureSound(runtime);
    return withRepositoryMutation(runtime, item.repositoryRoot, [target.repositoryPath], async () => {
      const currentHash = sha256(readWorkingTreeFile(item.repositoryRoot, target.repositoryPath));
      if (currentHash !== target.sha256 || currentHash !== artifact.sha256)
        throw new TypeError("readiness repair base bytes changed");
      const postimage = sha256(new TextEncoder().encode(command.markdown));
      if (postimage === currentHash) throw new TypeError("readiness repair requires a distinct postimage");
      MarkdownTextSchema.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(new TextEncoder().encode(command.markdown)),
      );
      const request = await beginStageSave(
        runtime,
        item,
        { tag: "ARTIFACT", artifactRefId: artifact.id },
        currentHash,
        postimage,
      );
      const effect = `readiness repair ${target.repositoryPath}`;
      let result: ExpectedHashWriteResult;
      try {
        result = replaceWorkingTreeMarkdown(
          item.repositoryRoot,
          target.repositoryPath,
          currentHash,
          command.markdown,
          request?.id,
        );
      } catch (error) {
        if (request !== null || isFilePublicationUncertain(error))
          throw sourceSettlementFailure(runtime, item.projectId, item.sourcePath, item.id, error, effect);
        throw error;
      }
      if (result.tag === "STALE") {
        if (request !== null) {
          try {
            abortStageSave(runtime, item, request);
          } catch (error) {
            throw sourceSettlementFailure(runtime, item.projectId, item.sourcePath, item.id, error, effect);
          }
        }
        throw new TypeError("readiness repair postimage CAS was stale");
      }
      const next = ArtifactRefSchema.parse({
        ...artifact,
        id: newArtifactRefId(),
        sha256: result.sha256,
        gitCommit: null,
      });
      let prepared: T;
      try {
        prepared = await prepare(next);
      } catch (error) {
        if (request !== null) {
          try {
            abortStageSave(runtime, item, request);
          } catch (abortError) {
            throw sourceSettlementFailure(runtime, item.projectId, item.sourcePath, item.id, abortError, effect);
          }
        }
        throw error;
      }
      settlePublishedSourceMutation(runtime, item, effect, () => {
        requireRuntimeInfrastructureSound(runtime);
        requireSelectedRepositorySourcePaths(runtime, item.repositoryRoot, selected.sha256);
        const current = getWorkItem(runtime, item.id);
        if (
          canonicalJson(current) !== canonicalJson(item) ||
          canonicalJson(getArtifact(runtime, artifact.id)) !== canonicalJson(artifact) ||
          sha256(readWorkingTreeFile(item.repositoryRoot, item.sourcePath)) !== item.sourceSha256 ||
          sha256(readWorkingTreeFile(item.repositoryRoot, target.repositoryPath)) !== next.sha256
        )
          throw new TypeError("readiness repair owner or postimage changed before settlement");
        if (request !== null)
          commitStageSave(runtime, item, request, target.owner, {
            tag: "ARTIFACT_CHANGED",
            priorArtifactRefId: artifact.id,
            artifactRefId: next.id,
            saveRequestEventId: request.id,
          });
        storeArtifact(runtime.database, next);
        updateWorkItemLifecycle(
          runtime.database,
          item.id,
          transitionWorkItem(current, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: target.owner }),
        );
        settle(next, prepared);
      });
      return next;
    });
  });

export const recoverArtifactSaveUnlocked = (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  request: StageSaveRequest,
): void => {
  if (request.event.target.tag !== "ARTIFACT") throw new TypeError("invalid artifact Save recovery target");
  const artifact = getArtifact(runtime, request.event.target.artifactRefId);
  if (
    artifact.workItemId !== item.id ||
    artifact.sha256 !== request.event.baseSha256 ||
    !artifactDirectEditIsAllowed(item, artifact) ||
    sha256(readWorkingTreeFile(item.repositoryRoot, item.sourcePath)) !== item.sourceSha256
  )
    throw new TypeError("artifact Save recovery owner changed");
  if (proveStageSaveReadback(runtime, item, request) === "BASE") {
    abortStageSave(runtime, item, request);
    return;
  }
  MarkdownTextSchema.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(readWorkingTreeFile(item.repositoryRoot, artifact.repositoryPath)),
  );
  const owner = artifactReturnOwner(artifact);
  const next = ArtifactRefSchema.parse({
    ...artifact,
    id: newArtifactRefId(),
    sha256: request.event.postimageSha256,
    gitCommit: null,
  });
  settlePublishedSourceMutation(runtime, item, "artifact Save recovery", () => {
    commitStageSave(runtime, item, request, owner, {
      tag: "ARTIFACT_CHANGED",
      priorArtifactRefId: artifact.id,
      artifactRefId: next.id,
      saveRequestEventId: request.id,
    });
    storeArtifact(runtime.database, next);
    updateWorkItemLifecycle(
      runtime.database,
      item.id,
      transitionWorkItem(item, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner }),
    );
  });
};

export const saveArtifactContent = (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
  input: ExpectedHashArtifactWrite,
): Promise<ExpectedHashWriteResult> => {
  const artifact = getArtifact(runtime, artifactRefId);
  return withWorkItemOperatorMutation(runtime, artifact.workItemId, () =>
    withRepositoryMutation(
      runtime,
      getWorkItem(runtime, artifact.workItemId).repositoryRoot,
      [artifact.repositoryPath],
      () => saveArtifactContentUnlocked(runtime, artifactRefId, input),
    ),
  );
};
