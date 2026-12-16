import { canonicalJson } from "../core/canonical.ts";
import {
  type Approval,
  type UpstreamReturnStage,
  UpstreamReturnStageSchema,
  type WorkItem,
  type WorkItemId,
} from "../core/contracts.ts";
import { transitionWorkItem } from "../core/lifecycle.ts";
import { blockExecutionTasksForApproval, updateWorkItemLifecycle, withTransaction } from "../shell/sqlite.ts";
import { inspectStaleSignoffAuthorityOwner } from "./approval-authority.ts";
import { getWorkItem, staleAuthorityOwnerForFailure } from "./authority.ts";
import {
  acceptanceEffectsDrained,
  observeCurrentCandidateReview,
  requireCurrentAcceptanceIdentity,
  requireCurrentAcceptanceSignedMembership,
} from "./candidate-proof.ts";
import { activeRunStatuses, listRunEvents, listRuns } from "./run.ts";
import { type CoordinatorRuntime, withWorkItemOperatorMutation } from "./runtime.ts";

const reconcileWorkItemAuthorityUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedOwner: UpstreamReturnStage,
): Promise<WorkItem> => {
  const expected = UpstreamReturnStageSchema.parse(expectedOwner);
  const assertDrained = (): void => {
    if (
      runtime.schedulerStopped ||
      runtime.unprovedProcessSettlement !== null ||
      listRuns(runtime, workItemId).some(
        (run) =>
          activeRunStatuses.has(run.status) ||
          runtime.stageTurnTasks.has(run.id) ||
          runtime.activeProviders.has(run.id) ||
          runtime.activeProviderDrains.has(run.id) ||
          runtime.executionGateAborts.has(run.id) ||
          (run.executionTaskId !== null && runtime.executionDrives.has(run.executionTaskId)),
      )
    )
      throw new TypeError("sign-off authority return requires drained effects");
  };
  assertDrained();
  const inspectedOwner = await inspectStaleSignoffAuthorityOwner(runtime, workItemId);
  if (inspectedOwner === null) {
    throw new TypeError("approval authority is current; reconciliation is not required");
  }
  if (inspectedOwner !== expected) {
    throw new TypeError("stale authority owner changed before reconciliation");
  }

  const recheckedOwner = await inspectStaleSignoffAuthorityOwner(runtime, workItemId);
  if (recheckedOwner === null) {
    throw new TypeError("approval authority became current before reconciliation");
  }
  if (recheckedOwner !== expected) {
    throw new TypeError("stale authority owner changed before reconciliation commit");
  }

  return withTransaction(runtime.database, () => {
    assertDrained();
    const current = getWorkItem(runtime, workItemId);
    const transition =
      current.status === "BLOCKED" ? current : transitionWorkItem(current, { tag: "BLOCK_CURRENT_OWNER" });
    updateWorkItemLifecycle(runtime.database, workItemId, transition);
    return getWorkItem(runtime, workItemId);
  });
};
export const reconcileWorkItemAuthority = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedOwner: UpstreamReturnStage,
  acceptance?: Readonly<{ expectedApprovalId: Approval["id"]; expectedReviewSequence: number }>,
): Promise<WorkItem> =>
  withWorkItemOperatorMutation(runtime, workItemId, async () => {
    if (acceptance === undefined) return reconcileWorkItemAuthorityUnlocked(runtime, workItemId, expectedOwner);
    const { expectedApprovalId, expectedReviewSequence } = acceptance;
    const status = getWorkItem(runtime, workItemId).status;
    if (status !== "ACTIVE" && status !== "BLOCKED")
      throw new TypeError("Acceptance authority return owner is not active or held");
    const before = requireCurrentAcceptanceIdentity(
      runtime,
      workItemId,
      expectedApprovalId,
      expectedReviewSequence,
      status,
    );
    if (runtime.schedulerStopped || !acceptanceEffectsDrained(runtime, before))
      throw new TypeError("Acceptance authority return requires drained effects");
    const beforeEvents = before.runs.flatMap((run) => listRunEvents(runtime, run.id));
    await requireCurrentAcceptanceSignedMembership(runtime, before);
    const observations: string[] = [];
    for (let i = 0; i < 2; i++) {
      try {
        await observeCurrentCandidateReview(runtime, workItemId, expectedApprovalId, expectedReviewSequence, status);
      } catch (error) {
        if (staleAuthorityOwnerForFailure(error) === expectedOwner) {
          observations.push(error instanceof Error ? error.message : String(error));
          continue;
        }
        throw error;
      }
      throw new TypeError("signed material authority is current");
    }
    return withTransaction(runtime.database, () => {
      const current = requireCurrentAcceptanceIdentity(
        runtime,
        workItemId,
        expectedApprovalId,
        expectedReviewSequence,
        status,
      );
      if (
        canonicalJson(current) !== canonicalJson(before) ||
        canonicalJson(current.runs.flatMap((run) => listRunEvents(runtime, run.id))) !== canonicalJson(beforeEvents) ||
        runtime.schedulerStopped ||
        !acceptanceEffectsDrained(runtime, current)
      )
        throw new TypeError("Acceptance authority return identity or effect drain changed");
      blockExecutionTasksForApproval(runtime.database, expectedApprovalId);
      updateWorkItemLifecycle(
        runtime.database,
        workItemId,
        current.workItem.status === "BLOCKED"
          ? current.workItem
          : transitionWorkItem(current.workItem, { tag: "BLOCK_CURRENT_OWNER" }),
      );
      return getWorkItem(runtime, workItemId);
    });
  });
