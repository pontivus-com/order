import { canonicalJson } from "../core/canonical.ts";
import {
  type ArtifactRefId,
  ArtifactRefSchema,
  type ExpectedHashArtifactWrite,
  ExpectedHashArtifactWriteSchema,
  MarkdownTextSchema,
  type ExpectedHashWriteResult,
  ExpectedHashWriteResultSchema,
  type WorkItem,
  WorkItemSchema,
} from "../core/contracts.ts";
import { artifactDirectEditIsAllowed, artifactReturnOwner, transitionWorkItem } from "../core/lifecycle.ts";
import { readArtifactBytes } from "../shell/authority-bytes.ts";
import { isFilePublicationUncertain, readWorkingTreeFile, replaceWorkingTreeMarkdown } from "../shell/repository.ts";
import { newArtifactRefId, sha256 } from "../shell/runtime.ts";
import { storeArtifact, updateWorkItemLifecycle } from "../shell/sqlite.ts";
import { getArtifact, getWorkItem } from "./authority.ts";
import { listRuns, listRunEvents } from "./run.ts";
import { settledStageWriteFenceIsAdmitted, type StageSaveRequest } from "../core/stage-admission.ts";
import {
  abortStageSave,
  beginStageSave,
  commitStageSave,
  type AnchorlessStageSettlement,
  prepareAnchorlessStageSettlement,
  proveStageSaveReadback,
} from "./stage-save.ts";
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
  if (workItem.stage === "EXECUTION" || workItem.stage === "COMPLETE") {
    throw new TypeError("lifecycle Markdown is read-only in EXECUTION/COMPLETE");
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
  const anchorless = admission !== null && "tag" in admission ? admission : null;
  const request: StageSaveRequest | null = admission !== null && !("tag" in admission) ? admission : null;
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
  if (anchorless !== null) {
    const nextWorkItem = WorkItemSchema.parse({
      ...workItem,
      ...transitionWorkItem(workItem, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner }),
    });
    let preparation: AnchorlessStageSettlement;
    try {
      preparation = await prepareAnchorlessStageSettlement(runtime, workItem, anchorless, nextWorkItem, owner, {
        tag: "ARTIFACT_CHANGED",
        priorArtifactRefId: artifact.id,
        artifactRefId: nextArtifact.id,
        saveRequestEventId: null,
      });
    } catch (error) {
      throw sourceSettlementFailure(runtime, workItem.projectId, workItem.sourcePath, workItem.id, error, effect);
    }
    const transition = transitionWorkItem(workItem, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner });
    const schedule = settlePublishedSourceMutation(runtime, workItem, effect, () => {
      const current = getWorkItem(runtime, workItem.id);
      if (canonicalJson(current) !== canonicalJson(workItem))
        throw new TypeError("lifecycle Markdown owner changed before anchorless settlement");
      if (sha256(readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath)) !== nextArtifact.sha256)
        throw new TypeError("lifecycle Markdown publication identity changed before anchorless settlement");
      if (
        canonicalJson(transitionWorkItem(current, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner })) !==
        canonicalJson(transition)
      )
        throw new TypeError("lifecycle Markdown owner transition changed before anchorless settlement");
      storeArtifact(runtime.database, nextArtifact);
      updateWorkItemLifecycle(
        runtime.database,
        current.id,
        transitionWorkItem(current, {
          tag: "LIFECYCLE_ARTIFACT_CHANGED",
          owner,
        }),
      );
      return preparation.commit();
    });
    schedule();
    return result;
  }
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
