import { currentHumanStageRun } from "../core/stage-admission";
import { canonicalJson } from "../core/canonical.ts";
import type { ReconcileWorkItemAuthority, Run, RunId, Sha256, WorkItem, WorkItemId } from "../core/contracts.ts";
import type { PreSignoffStage } from "../core/governance.ts";
import { stageRank, transitionWorkItem } from "../core/lifecycle.ts";
import {
  authorityReturnIsAdmitted,
  currentUnacceptedDraftHead,
  deriveProposalDecision,
  nextStageRunStatus,
  type DraftHeadInput,
  stageRunInteraction,
  unfinishedAcceptedDecisionForWorkItem,
  unresolvedStageSaveRequest,
} from "../core/stage-admission";
import { captureCandidate } from "../shell/candidate-workspace.ts";
import { resolveHeadCommit } from "../shell/repository.ts";
import { nowIsoDateTime, sha256Text } from "../shell/runtime.ts";
import { loadWorkItemDecisions, updateWorkItemLifecycle, withTransaction } from "../shell/sqlite.ts";
import { getWorkItem, type ResolvedContext, resolveStageContextState, staleAuthorityFailure } from "./authority.ts";
import { activeRunStatuses, appendRunEvent, listRunEvents, listRuns, stopActiveProvider, updateRun } from "./run.ts";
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
  return {
    workItemId,
    stage,
    runs,
    decisions: loadWorkItemDecisions(runtime.database, workItemId),
    events: runs.flatMap((member) => listRunEvents(runtime, member.id)),
  };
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
  const events = runs.flatMap((run) => listRunEvents(runtime, run.id));
  const run = currentHumanStageRun(workItem, runs, events, loadWorkItemDecisions(runtime.database, workItemId));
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
  // Live activity can arrive during this read. Keep the full history for
  // interaction, reconciliation and every command's sequence check.
  const authoritySnapshot = ({ workItem, run, events }: typeof before) =>
    canonicalJson({ workItem, run, events: events.filter(({ event }) => event.tag !== "AGENT_ACTIVITY_RECORDED") });
  if (
    authoritySnapshot(stageAuthorityIdentity(runtime, workItemId, stage, expectedRunId)) !== authoritySnapshot(before)
  )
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
    const { expectedStage, expectedRunId, expectedOwner } = command;
    const before = stageAuthorityIdentity(runtime, workItemId, expectedStage, expectedRunId);
    if (stageRank(expectedOwner) >= stageRank(before.workItem.stage))
      throw new TypeError("stage authority return requires a genuinely earlier stale owner");
    const priorDraftInput = draftInputForStage(runtime, workItemId, expectedStage, before.run);
    const priorDraftDecision = deriveProposalDecision(priorDraftInput);
    const priorDraftHead = priorDraftDecision.tag === "PENDING" ? currentUnacceptedDraftHead(priorDraftInput) : null;
    const assertSettled = (): void => {
      const now = stageAuthorityIdentity(runtime, workItemId, expectedStage, expectedRunId);
      const runs = listRuns(runtime, workItemId);
      const events = runs.flatMap((run) => listRunEvents(runtime, run.id));
      const draftInput = draftInputForStage(runtime, workItemId, expectedStage, now.run);
      const proposal = deriveProposalDecision(draftInput);
      const head = proposal.tag === "PENDING" ? currentUnacceptedDraftHead(draftInput) : null;
      const unfinishedAcceptedDecision = unfinishedAcceptedDecisionForWorkItem(now.workItem, runs, events) !== null;
      if (
        canonicalJson(now) !== canonicalJson(before) ||
        canonicalJson(draftInput) !== canonicalJson(priorDraftInput) ||
        canonicalJson(head) !== canonicalJson(priorDraftHead) ||
        !authorityReturnIsAdmitted(
          now.workItem,
          runs,
          proposal,
          now.run === null ? null : stageRunInteraction(now.run, now.events),
          false,
          draftInput,
        ) ||
        unresolvedStageSaveRequest(events) !== null ||
        unfinishedAcceptedDecision ||
        runtime.schedulerStopped ||
        runtime.unprovedProcessSettlement !== null ||
        runs.some(
          (run) =>
            (activeRunStatuses.has(run.status) && run.id !== now.run?.id) ||
            runtime.stageTurnTasks.has(run.id) ||
            runtime.activeProviderDrains.has(run.id) ||
            (run.executionTaskId !== null && runtime.executionDrives.has(run.executionTaskId)),
        )
      )
        throw new TypeError("stage authority return has competing or unresolved work");
    };
    assertSettled();
    if (before.run !== null) await stopActiveProvider(runtime, before.run.id);
    assertSettled();
    const observations = [];
    for (let i = 0; i < 2; i++) {
      const state = await resolveStageContextState(runtime, before.workItem, expectedStage, false);
      if (state.staleStage !== expectedOwner) throw new TypeError("earlier stale authority owner changed");
      observations.push({ staleStage: state.staleStage, contextHash: state.context.contextHash });
      assertSettled();
    }
    if (canonicalJson(observations[0]) !== canonicalJson(observations[1]))
      throw new TypeError("stale authority evidence changed");
    const result = withTransaction(runtime.database, () => {
      assertSettled();
      if (priorDraftHead !== null) {
        appendRunEvent(runtime, priorDraftHead.run.id, {
          tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
          proposalEventId: priorDraftHead.proposal.id,
          disposition: "REJECTED",
          adoptedArtifactRefId: null,
        });
      }
      if (before.run !== null && activeRunStatuses.has(before.run.status))
        updateRun(runtime, before.run.id, {
          status: nextStageRunStatus(before.run, { tag: "RETIRE" }),
          terminalClassification: null,
          providerSessionId: null,
          endedAt: nowIsoDateTime(),
        });
      updateWorkItemLifecycle(
        runtime.database,
        workItemId,
        transitionWorkItem(before.workItem, { tag: "RECONCILE_AUTHORITY", owner: expectedOwner }),
      );
      return getWorkItem(runtime, workItemId);
    });
    return result;
  });
