import { canonicalJson } from "../core/canonical.ts";
import type { ReconcileWorkItemAuthority, Run, RunId, Sha256, WorkItem, WorkItemId } from "../core/contracts.ts";
import type { PreSignoffStage } from "../core/governance.ts";
import {
  currentHumanStageRun,
  deriveProposalDecision,
  type DraftHeadInput,
  stageRunInteraction,
} from "../core/stage-admission";
import { captureCandidate } from "../shell/candidate-workspace.ts";
import { resolveHeadCommit } from "../shell/repository.ts";
import { sha256Text } from "../shell/runtime.ts";
import { loadWorkItemDecisions } from "../shell/sqlite.ts";
import { getWorkItem, type ResolvedContext, resolveStageContextState, staleAuthorityFailure } from "./authority.ts";
import { listRunEvents, listRuns } from "./run.ts";
import { type CoordinatorRuntime, withWorkItemOperatorMutation } from "./runtime.ts";
import { draftInputForStageRun } from "./run-history.ts";

export const stageMaterialIdentity = (
  run: Pick<Run, "baselineCommit" | "contextHash">,
  currentProjectDeltaSha256: Sha256,
): Sha256 =>
  sha256Text(
    canonicalJson({
      baselineCommit: run.baselineCommit,
      currentProjectDeltaSha256,
      contextHash: run.contextHash,
    }),
  );
export const stageContinuationFailure = (detail: string): TypeError =>
  Object.assign(new TypeError(detail), { orderCode: "STAGE_CONTINUATION_REQUIRED" as const });
const draftInputForStage = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  stage: PreSignoffStage,
  run: Run | null = null,
): DraftHeadInput => {
  if (run !== null) return draftInputForStageRun(runtime, run);
  const runs = listRuns(runtime, workItemId);
  return { workItemId, stage, runs, events: runs.flatMap((member) => listRunEvents(runtime, member.id)) };
};
const draftDecisionForStage = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  stage: PreSignoffStage,
): ReturnType<typeof deriveProposalDecision> => deriveProposalDecision(draftInputForStage(runtime, workItemId, stage));
export const stageSessionMaterialIsCurrent = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  run: Run,
  context: ResolvedContext,
): Promise<boolean> => {
  const active = runtime.activeProviders.get(run.id);
  if (
    active === undefined ||
    run.providerSessionId !== active.sessionId ||
    context.contextHash !== run.contextHash ||
    runtime.activeProviderDrains.has(run.id)
  )
    return false;
  const head = await resolveHeadCommit(workItem.repositoryRoot);
  const delta = await captureCandidate(workItem.repositoryRoot);
  return (
    head === run.baselineCommit &&
    runtime.activeProviders.get(run.id) === active &&
    active.stageMaterialIdentity === stageMaterialIdentity(run, delta.patchSha256)
  );
};
const stageAuthorityIdentity = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  stage: PreSignoffStage,
  expectedRunId: RunId | null,
) => {
  const workItem = getWorkItem(runtime, workItemId);
  if (workItem.stage !== stage || (workItem.status !== "ACTIVE" && workItem.status !== "BLOCKED"))
    throw new TypeError("stage authority owner changed");
  const runs = listRuns(runtime, workItemId);
  const run = currentHumanStageRun(
    workItem,
    runs,
    runs.flatMap((member) => listRunEvents(runtime, member.id)),
    loadWorkItemDecisions(runtime.database, workItemId),
  );
  if ((run?.id ?? null) !== expectedRunId) throw new TypeError("stage authority Run predecessor changed");
  return { workItem, run, events: run === null ? [] : listRunEvents(runtime, run.id) };
};
export const observeStageAuthorityCurrentness = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  stage: PreSignoffStage,
  expectedRunId: RunId | null,
): Promise<WorkItem> => {
  const before = stageAuthorityIdentity(runtime, workItemId, stage, expectedRunId);
  const resolution = await resolveStageContextState(runtime, before.workItem, stage, false);
  const interaction = before.run === null ? null : stageRunInteraction(before.run, before.events);
  const settled =
    before.run !== null &&
    (interaction?.tag === "OPEN" || interaction?.tag === "REQUIRED_INPUT") &&
    draftDecisionForStage(runtime, workItemId, stage).tag === "NONE" &&
    !runtime.stageTurnTasks.has(before.run.id);
  const sessionCurrent =
    resolution.staleStage !== null ||
    !settled ||
    before.run === null ||
    (await stageSessionMaterialIsCurrent(runtime, before.workItem, before.run, resolution.context));
  if (canonicalJson(stageAuthorityIdentity(runtime, workItemId, stage, expectedRunId)) !== canonicalJson(before))
    throw new TypeError("stage authority observation changed during proof");
  if (resolution.staleStage !== null)
    throw staleAuthorityFailure(resolution.staleStage, "current upstream stage authority is stale");
  if (!sessionCurrent)
    throw stageContinuationFailure("current stage requires a linked continuation with fresh material/session");
  return before.workItem;
};
export const reconcileStageAuthority = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: Extract<ReconcileWorkItemAuthority, { expectedStage: PreSignoffStage }>,
): Promise<WorkItem> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    const before = stageAuthorityIdentity(runtime, workItemId, command.expectedStage, command.expectedRunId);
    const observed = await resolveStageContextState(runtime, before.workItem, command.expectedStage, false);
    if (observed.staleStage !== command.expectedOwner) throw new TypeError("earlier stale authority owner changed");
    if (
      canonicalJson(stageAuthorityIdentity(runtime, workItemId, command.expectedStage, command.expectedRunId)) !==
      canonicalJson(before)
    )
      throw new TypeError("authority observation owner changed");
    // Reconciliation reports material invalidation; only the human decision
    // protocol may choose another authoring phase or discard its draft.
    return before.workItem;
  });
