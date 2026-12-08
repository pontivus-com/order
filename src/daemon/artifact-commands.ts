import { ArtifactRefSchema, type ArtifactRefId, type ExpectedHashMarkdownWrite, type ExpectedHashWriteResult, ExpectedHashMarkdownWriteSchema, ExpectedHashWriteResultSchema, type WorkItem } from "../core/contracts.ts";
import { canonicalJson } from "../core/canonical.ts";
import { artifactDirectEditIsAllowed, artifactReturnOwner, transitionWorkItem } from "../core/lifecycle.ts";
import { readArtifactBytes } from "../shell/authority-bytes.ts";
import { isFilePublicationUncertain, readWorkingTreeFile, replaceWorkingTreeMarkdown } from "../shell/repository.ts";
import { newArtifactRefId, sha256 } from "../shell/runtime.ts";
import { storeArtifact, updateWorkItemLifecycle } from "../shell/sqlite.ts";
import { type CoordinatorRuntime, requireRuntimeInfrastructureSound, withRepositoryMutation, withWorkItemOperatorMutation } from "./runtime.ts";
import { listRuns } from "./run.ts";
import { getArtifact, getWorkItem } from "./authority.ts";
import { revalidateWorkItemSource, settlePublishedSourceMutation, sourceSettlementFailure } from "./work-item-source.ts";
import { requireSelectedRepositorySourcePaths } from "./source-observation.ts";

export const readArtifactContent = async (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
): Promise<Uint8Array> => {
  const artifact = getArtifact(runtime, artifactRefId);
  const workItem = getWorkItem(runtime, artifact.workItemId);
  return readArtifactBytes(
    runtime.stateRoot,
    workItem.repositoryRoot,
    artifact,
  );
};

const saveArtifactContentUnlocked = async (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
  input: ExpectedHashMarkdownWrite,
): Promise<ExpectedHashWriteResult> => {
  const command = ExpectedHashMarkdownWriteSchema.parse(input);
  const artifact = getArtifact(runtime, artifactRefId);
  const validated = await revalidateWorkItemSource(
    runtime,
    artifact.workItemId,
  );
  const workItem = validated.workItem;

  if (
    listRuns(runtime, workItem.id).some(
      (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
    )
  ) {
    throw new TypeError(
      "lifecycle Markdown cannot change while a Run is active",
    );
  }
  if (workItem.stage === "EXECUTION" || workItem.stage === "COMPLETE") {
    throw new TypeError(
      "lifecycle Markdown is read-only in EXECUTION/COMPLETE",
    );
  }
  if (!artifactDirectEditIsAllowed(workItem, artifact)) {
    throw new TypeError(
      "ArtifactRef is not directly editable in the current WorkItem state",
    );
  }
  const owner = artifactReturnOwner(artifact);
  const manifest = requireSelectedRepositorySourcePaths(
    runtime,
    workItem.repositoryRoot,
  );
  const requireOwner = (): WorkItem => {
    requireRuntimeInfrastructureSound(runtime);
    requireSelectedRepositorySourcePaths(
      runtime,
      workItem.repositoryRoot,
      manifest.sha256,
    );
    const current = getWorkItem(runtime, workItem.id);
    if (
      canonicalJson(current) !== canonicalJson(workItem) ||
      canonicalJson(getArtifact(runtime, artifact.id)) !==
        canonicalJson(artifact) ||
      sha256(
        readWorkingTreeFile(workItem.repositoryRoot, workItem.sourcePath),
      ) !== workItem.sourceSha256 ||
      !artifactDirectEditIsAllowed(current, artifact) ||
      listRuns(runtime, current.id).some(
        (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
      )
    )
      throw new TypeError("lifecycle Markdown mutation owner changed");
    return current;
  };
  requireOwner();
  const currentHash = sha256(
    readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath),
  );
  if (
    command.expectedSha256 !== artifact.sha256 ||
    currentHash !== artifact.sha256
  ) {
    return ExpectedHashWriteResultSchema.parse({
      tag: "STALE",
      currentSha256: currentHash,
    });
  }

  let result: ExpectedHashWriteResult;
  const effect = "lifecycle Markdown " + artifact.repositoryPath;
  try {
    result = replaceWorkingTreeMarkdown(
      workItem.repositoryRoot,
      artifact.repositoryPath,
      command.expectedSha256,
      command.markdown,
    );
  } catch (error) {
    if (isFilePublicationUncertain(error))
      throw sourceSettlementFailure(
        runtime,
        workItem.projectId,
        workItem.sourcePath,
        workItem.id,
        error,
        effect,
      );
    throw error;
  }
  if (result.tag === "STALE") return result;

  const nextArtifact = ArtifactRefSchema.parse({
    ...artifact,
    id: newArtifactRefId(),
    sha256: result.sha256,
    gitCommit: null,
  });
  settlePublishedSourceMutation(runtime, workItem, effect, () => {
    const current = requireOwner();
    if (
      sha256(
        readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath),
      ) !== nextArtifact.sha256
    )
      throw new TypeError(
        "lifecycle Markdown publication identity changed before settlement",
      );
    const transition = transitionWorkItem(current, {
      tag: "LIFECYCLE_ARTIFACT_CHANGED",
      owner,
    });
    storeArtifact(runtime.database, nextArtifact);
    updateWorkItemLifecycle(runtime.database, current.id, transition);
  });
  return result;
};

export const saveArtifactContent = (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
  input: ExpectedHashMarkdownWrite,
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
