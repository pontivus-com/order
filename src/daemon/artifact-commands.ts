import { LifecycleArtifactRefSchema, UpstreamReturnStageSchema } from "../core/contracts.ts";
import { SaveOutputSchema, SourceContentSchema, parseLifecycleContent } from "../core/lifecycle-content.ts";
import type { SettledStageWriteFence } from "../core/stage-admission.ts";
import {
  readLifecycleRevision,
  selectedLifecycleRevision,
  storeLifecycleRevision,
  selectLifecycleRevision,
} from "../shell/lifecycle-revisions.ts";
import { approvedBytes, readHistoricalArtifactBytes } from "../shell/authority-bytes.ts";
import { sha256Text } from "../shell/runtime.ts";
import { withTransaction } from "../shell/sqlite.ts";
import { prepareOutputContext, storeOutputDependencies } from "./authority.ts";
import { drainSettledSaveProvider, settleLifecycleSave } from "./stage-save.ts";
import { canonicalJson } from "../core/canonical.ts";
import {
  type ArtifactRefId,
  type ArtifactRef,
  type WorkItem,
  type WorkItemId,
  type StageDocumentInitCommand,
  StageDocumentInitCommandSchema,
} from "../core/contracts.ts";
import { artifactDirectEditIsAllowed, transitionWorkItem } from "../core/lifecycle.ts";
import type { PreSignoffStage } from "../core/governance.ts";
import { newArtifactRefId } from "../shell/runtime.ts";
import { loadApprovalsForWorkItem, loadWorkItemDecisions, updateWorkItemLifecycle } from "../shell/sqlite.ts";
import { getArtifact, getWorkItem } from "./authority.ts";
import { verifyDurableApprovalClosure } from "./approval-authority.ts";
import { resolveSourceProject } from "./source-observation.ts";
import { listRuns, listRunEvents } from "./run.ts";
import { unsettledHumanStagePublications } from "../core/stage-admission.ts";
import { type CoordinatorRuntime, requireRuntimeInfrastructureSound, withWorkItemOperatorMutation } from "./runtime.ts";
import { revalidateWorkItemSource } from "./work-item-source.ts";

export const readArtifactContent = async (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
): Promise<Uint8Array> => {
  const artifact = getArtifact(runtime, artifactRefId);
  const workItem = getWorkItem(runtime, artifact.workItemId);
  if (!runtime.config.repositoryRoots.includes(workItem.repositoryRoot))
    throw new TypeError("WorkItem Project is unavailable");
  if (artifact.role === "SOURCE" && artifact.id !== workItem.sourceRevisionId) {
    const source = SourceContentSchema.parse(readLifecycleRevision(runtime.database, artifact.id).content);
    // An IDEA correction may have moved the WorkItem. The original SOURCE
    // still requires access to its own Project, independently of today's root.
    if (source.projectId !== workItem.projectId) await resolveSourceProject(runtime, source);
  }
  if ("repositoryPath" in artifact && !artifact.orderSource) {
    // The content route is keyed by immutable ArtifactRef ID. Only exact
    // membership in a verified closure can supply a signed Project baseline.
    const approvals = loadApprovalsForWorkItem(runtime.database, workItem.id);
    for (const approval of approvals.toReversed()) {
      const closure = verifyDurableApprovalClosure(runtime, approval);
      if (closure.material.some((ref) => ref.id === artifact.id))
        return approvedBytes(runtime, workItem, approval.baselineCommit, artifact, true);
    }
  }
  return readHistoricalArtifactBytes(runtime.stateRoot, workItem, artifact, runtime.database);
};

/** Caller retains the human mutation guard; initialization never selects a phase. */
export const ensureHumanStageDocument = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedStage: PreSignoffStage,
  content?: unknown,
): Promise<ArtifactRef> => {
  if (!runtime.operatorMutations.has(workItemId))
    throw new TypeError("human document creation requires its mutation owner");
  const item = getWorkItem(runtime, workItemId);
  if (item.stage !== expectedStage) throw new TypeError("selected human phase changed");
  const selected = selectedLifecycleRevision(runtime.database, item.id, expectedStage);
  if (content !== undefined && selected)
    throw new TypeError("A selected revision already exists. Reload before editing.");
  if (selected) return selected.ref;
  const { source } = await revalidateWorkItemSource(runtime, item.id);
  if (expectedStage === "R3") throw new TypeError("Readiness requires an independent assessment");
  if (content !== undefined) return publishDraft(runtime, item, expectedStage, null, content);
  const body = source.content.body;
  const narrative = "outcome" in body ? body.outcome : body.narrative;
  if (expectedStage === "PLAN") throw new TypeError("PLAN requires explicit task and coverage decisions");
  if (expectedStage === "R2") throw new TypeError("R2 requires explicit requirement dispositions");
  const initial = { narrative };
  return publishDraft(runtime, item, expectedStage, null, { formatVersion: 2, authorityRefs: [], body: initial });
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
      item.sourceRevisionId !== command.expectedSourceRevisionId ||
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
    return ensureHumanStageDocument(runtime, item.id, command.expectedStage, command.content);
  });

async function publishDraft(
  runtime: CoordinatorRuntime,
  item: WorkItem,
  role: PreSignoffStage,
  base: ArtifactRefId | null,
  value: unknown,
  fence?: SettledStageWriteFence,
) {
  const content = parseLifecycleContent(role, item.schemaId, value);
  const encoded = canonicalJson(content);
  const ref = LifecycleArtifactRefSchema.parse({
    id: newArtifactRefId(),
    workItemId: item.id,
    role,
    sha256: sha256Text(encoded),
  });
  const epoch = loadWorkItemDecisions(runtime.database, item.id).at(-1)?.id;
  const context = await prepareOutputContext(runtime, item, role, ref, new TextEncoder().encode(encoded));
  if (fence) {
    if (selectedLifecycleRevision(runtime.database, item.id, role)?.ref.id !== base)
      throw new TypeError("Stale lifecycle Save");
    await drainSettledSaveProvider(runtime, item, fence);
  }
  return withTransaction(runtime.database, () => {
    requireRuntimeInfrastructureSound(runtime);
    if (
      canonicalJson(getWorkItem(runtime, item.id)) !== canonicalJson(item) ||
      epoch !== loadWorkItemDecisions(runtime.database, item.id).at(-1)?.id ||
      (selectedLifecycleRevision(runtime.database, item.id, role)?.ref.id ?? null) !== base
    )
      throw new TypeError("Stale lifecycle Save");
    if (base) settleLifecycleSave(runtime, item, { tag: "ARTIFACT", artifactRefId: base }, base, ref.id, fence);
    else if (listRuns(runtime, item.id).some((run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT"))
      throw new TypeError("Draft creation requires settled Runs");
    const dependencies = storeOutputDependencies(runtime, item, ref, context);
    storeLifecycleRevision(runtime.database, ref, base, content, dependencies);
    selectLifecycleRevision(runtime.database, ref, base);
    if (base)
      updateWorkItemLifecycle(
        runtime.database,
        item.id,
        transitionWorkItem(item, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: role }),
      );
    return ref;
  });
}

export const saveArtifactContent = (runtime: CoordinatorRuntime, id: ArtifactRefId, input: unknown) => {
  const command = SaveOutputSchema.parse(input);
  const artifact = getArtifact(runtime, id);
  if (
    "repositoryPath" in artifact ||
    artifact.role === "SOURCE" ||
    artifact.role === "R3" ||
    command.expectedBaseRevisionId !== id
  )
    throw new TypeError("Invalid lifecycle Save target");
  const role = artifact.role;
  return withWorkItemOperatorMutation(runtime, artifact.workItemId, async () => {
    const { workItem: item } = await revalidateWorkItemSource(runtime, artifact.workItemId);
    if (!artifactDirectEditIsAllowed(item, artifact)) throw new TypeError("Read-only lifecycle revision");
    const fence =
      "expectedRunId" in command
        ? {
            expectedStage: UpstreamReturnStageSchema.parse(item.stage),
            expectedRunId: command.expectedRunId,
            expectedRunEventSequence: command.expectedRunEventSequence,
            discardProposalEventId: command.discardProposalEventId ?? null,
          }
        : undefined;
    return publishDraft(runtime, item, role, id, command.content, fence);
  });
};
