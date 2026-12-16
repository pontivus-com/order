import { canonicalJson } from "../core/canonical.ts";
import {
  type ArtifactRefId,
  type Run,
  type RunEvent,
  type RunEventPayload,
  type StageDecisionCommand,
  type WorkItemDecision,
  WorkItemDecisionSchema,
  type WorkItemId,
} from "../core/contracts.ts";
import { isPreSignoffStage } from "../core/governance.ts";
import { transitionWorkItem } from "../core/lifecycle.ts";
import {
  currentUnacceptedDraftHead,
  unresolvedStageSaveRequest,
  stageDecisionIsAdmitted,
  stageDecisionInputForCurrent,
  unsettledHumanStagePublications,
} from "../core/stage-admission.ts";
import { deriveReachedStages } from "../core/workflow-observation.ts";
import { prospectiveR1CompletionsForSchema, workItemDocumentPath } from "../core/work-item-source.ts";
import { loadValidatedProjectManifest } from "../shell/project.ts";
import { readWorkingTreeFile, readWorkingTreeFileIfPresent } from "../shell/repository.ts";
import { newRunEventId, nowIsoDateTime, sha256 } from "../shell/runtime.ts";
import {
  blockExecutionTasksForApproval,
  loadCurrentApprovalForWorkItem,
  loadWorkItemDecisions,
  storeWorkItemDecision,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import { assertIdleApprovalEffects } from "./execution-actions.ts";
import { approvalClosure } from "./approval-authority.ts";
import { getArtifact, getWorkItem, listArtifacts, resolveCurrentStageAuthority } from "./authority.ts";
import {
  proposalDisposition,
  hasUnresolvedArtifactProposal,
  admittedProposalTuples,
  verifyStageProposalApplicability,
} from "./proposal-publication.ts";
import {
  activeRunStatuses,
  appendRunEvent,
  getRun,
  getRunEvent,
  listRunEvents,
  listRuns,
  stopActiveProvider,
  updateRun,
} from "./run.ts";
import { type CoordinatorRuntime, requireRepositoryMutationAvailable } from "./runtime.ts";

const stageReturnEffectsDrained = (
  runtime: CoordinatorRuntime,
  runs: readonly Run[],
  events: readonly RunEvent[],
  controllingRunId: Run["id"],
): boolean =>
  !runtime.schedulerStopped &&
  runtime.unprovedProcessSettlement === null &&
  unresolvedStageSaveRequest(events) === null &&
  runs.every(
    (run) =>
      !runtime.stageTurnTasks.has(run.id) &&
      !runtime.activeProviderDrains.has(run.id) &&
      ((run.id === controllingRunId && (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT")) ||
        (!runtime.activeProviders.has(run.id) && run.status !== "RUNNING" && run.status !== "WAITING_FOR_INPUT")) &&
      (run.executionTaskId === null || !runtime.executionDrives.has(run.executionTaskId)),
  );

export const submitStageDecisionUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: StageDecisionCommand,
  settleEffects: (runtime: CoordinatorRuntime, decision: WorkItemDecision) => Promise<void>,
): Promise<WorkItemDecision> => {
  const workItem = getWorkItem(runtime, workItemId);
  const decisions = loadWorkItemDecisions(runtime.database, workItemId);
  if (
    workItem.stage !== command.expectedStage ||
    workItem.sourceSha256 !== command.expectedSourceSha256 ||
    decisions.length !== command.expectedDecisionSequence
  )
    throw new TypeError("human decision owner, source or sequence is stale");
  if (
    command.decision.tag !== "RETURN" &&
    sha256(readWorkingTreeFile(workItem.repositoryRoot, workItem.sourcePath)) !== command.expectedSourceSha256
  )
    throw new TypeError("reviewed source bytes changed before human decision");
  const runs = listRuns(runtime, workItemId);
  const events = runs.flatMap((run) => listRunEvents(runtime, run.id));
  const run = command.expectedRunId === null ? null : getRun(runtime, command.expectedRunId);
  if (run !== null && (run.workItemId !== workItemId || run.role !== "STAGE"))
    throw new TypeError("human decision references a foreign AI attempt");
  if ((run === null ? 0 : (listRunEvents(runtime, run.id).at(-1)?.sequence ?? 0)) !== command.expectedRunEventSequence)
    throw new TypeError("human decision AI attempt sequence is stale");
  const signed = workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE";
  const approval = signed ? loadCurrentApprovalForWorkItem(runtime.database, workItemId) : null;
  if (signed) {
    if (
      workItem.status !== "BLOCKED" ||
      command.decision.tag !== "RETURN" ||
      run !== null ||
      approval === null ||
      approval.id !== command.expectedApprovalId
    )
      throw new TypeError("human signed Return requires the exact paused Approval");
    assertIdleApprovalEffects(runtime, approval);
  } else if (command.expectedApprovalId !== null) throw new TypeError("authoring decision has no Approval owner");
  if (!stageReturnEffectsDrained(runtime, runs, events, run?.id ?? ""))
    throw new TypeError("human decision requires drained effects and settled publication");
  if (runs.some((member) => hasUnresolvedArtifactProposal(runtime, member.id)))
    throw new TypeError("human decision cannot bypass an unresolved publication");
  if (unsettledHumanStagePublications(decisions, events).length !== 0)
    throw new TypeError("human decision cannot bypass its admitted publication receipt");
  const artifacts = listArtifacts(runtime, workItemId);
  const signedClosure = approval === null ? null : approvalClosure(runtime, approval);
  const signedArtifacts =
    signedClosure === null ? [] : [signedClosure.plan, signedClosure.r3, ...signedClosure.material];
  const reached = deriveReachedStages(
    workItem,
    runs,
    events,
    artifacts,
    approval === null ? [] : [approval],
    [],
    decisions,
    signedArtifacts,
  );
  const stage =
    workItem.stage === "IDEA" ? "R1" : workItem.stage === "AWAITING_SIGNOFF" || signed ? "R3" : workItem.stage;
  if (!isPreSignoffStage(stage)) throw new TypeError("human authoring decision requires a preapproval phase");
  let currentArtifactRefId: ArtifactRefId | null = null;
  const accepted = command.decision.tag === "ACCEPT" ? command.decision : null;
  let reviewedProposal: Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }> | null = null;
  if (accepted !== null) {
    const manifest = await loadValidatedProjectManifest(workItem.repositoryRoot);
    if (accepted.target.tag === "ARTIFACT") {
      const artifact = getArtifact(runtime, accepted.target.artifactRefId);
      if (
        artifact.workItemId !== workItemId ||
        artifact.role !== workItem.stage ||
        artifact.authorityLayer !== null ||
        artifact.repositoryPath !== workItemDocumentPath(manifest.workItems.root, workItemId, stage) ||
        sha256(readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath)) !== artifact.sha256
      )
        throw new TypeError("human approval references changed or foreign artifact bytes");
      currentArtifactRefId = artifact.id;
    } else {
      const proposal = getRunEvent(runtime, accepted.target.proposalEventId);
      if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
        throw new TypeError("human approval requires the exact reviewed proposal");
      reviewedProposal = proposal.event;
      const [, authority] = await resolveCurrentStageAuthority(workItem, stage);
      const tuples = await admittedProposalTuples(workItem, stage, authority, manifest);
      await verifyStageProposalApplicability(workItem, stage, authority, manifest, proposal.event, tuples);
    }
  }
  const input = stageDecisionInputForCurrent(
    workItem,
    run,
    runs,
    events,
    artifacts,
    currentArtifactRefId,
    reached,
    decisions,
  );
  if (input === null) throw new TypeError("human phase decision is unavailable");
  const decision = command.decision;
  if (!stageDecisionIsAdmitted(input, decision))
    throw new TypeError("human phase decision does not bind its current reviewed owner");
  if (run !== null) await stopActiveProvider(runtime, run.id);
  const frozen = canonicalJson({ workItem, runs, events, decisions, approval });
  const receipt = withTransaction(runtime.database, () => {
    const currentOwner = getWorkItem(runtime, workItemId);
    const currentRuns = listRuns(runtime, workItemId);
    const currentEvents = currentRuns.flatMap((member) => listRunEvents(runtime, member.id));
    const currentDecisions = loadWorkItemDecisions(runtime.database, workItemId);
    const currentApproval = signed ? loadCurrentApprovalForWorkItem(runtime.database, workItemId) : null;
    if (
      canonicalJson({
        workItem: currentOwner,
        runs: currentRuns,
        events: currentEvents,
        decisions: currentDecisions,
        approval: currentApproval,
      }) !== frozen ||
      !stageReturnEffectsDrained(runtime, currentRuns, currentEvents, run?.id ?? "") ||
      unsettledHumanStagePublications(currentDecisions, currentEvents).length !== 0 ||
      currentRuns.some((member) => runtime.activeProviders.has(member.id))
    )
      throw new TypeError("human decision facts or physical drainage changed before commit");
    if (approval !== null) assertIdleApprovalEffects(runtime, approval);
    if (
      decision.tag !== "RETURN" &&
      sha256(readWorkingTreeFile(workItem.repositoryRoot, workItem.sourcePath)) !== command.expectedSourceSha256
    )
      throw new TypeError("reviewed source bytes changed before human decision commit");
    if (accepted?.target.tag === "ARTIFACT") {
      const artifact = getArtifact(runtime, accepted.target.artifactRefId);
      if (sha256(readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath)) !== artifact.sha256)
        throw new TypeError("reviewed artifact bytes changed before human approval");
    }
    if (reviewedProposal !== null) {
      const base = readWorkingTreeFileIfPresent(workItem.repositoryRoot, reviewedProposal.targetPath);
      if ((base === null ? null : sha256(base)) !== reviewedProposal.baseSha256)
        throw new TypeError("reviewed proposal base changed before human approval");
      requireRepositoryMutationAvailable(
        runtime,
        workItem.repositoryRoot,
        [reviewedProposal.targetPath],
        accepted?.target.tag === "PROPOSAL" ? accepted.target.proposalEventId : undefined,
      );
    }
    const recorded = WorkItemDecisionSchema.parse({
      id: newRunEventId(),
      workItemId,
      sequence: decisions.length + 1,
      occurredAt: nowIsoDateTime(),
      sourceSha256: workItem.sourceSha256,
      event: { tag: "STAGE_DECISION_RECORDED", owningStage: workItem.stage, decision },
    });
    const transition =
      decision.tag === "START_RESEARCH"
        ? transitionWorkItem(workItem, { tag: "START_RESEARCH" })
        : decision.tag === "RETURN"
          ? transitionWorkItem(workItem, { tag: "STAGE_RETURN", owner: decision.returnTo })
          : transitionWorkItem(
              { ...workItem, status: "ACTIVE" },
              { tag: "STAGE_COMPLETED", completion: decision.completion },
              prospectiveR1CompletionsForSchema(workItem.schemaId),
            );
    if (decision.tag === "RETURN") {
      const head = currentUnacceptedDraftHead(input.draftInput);
      if (head !== null && proposalDisposition(runtime, head.proposal) === null)
        appendRunEvent(runtime, head.run.id, {
          tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
          proposalEventId: head.proposal.id,
          disposition: "REJECTED",
          adoptedArtifactRefId: null,
        });
    }
    if (run !== null && activeRunStatuses.has(run.status))
      updateRun(runtime, run.id, {
        status: "CANCELLED",
        terminalClassification: null,
        endedAt: nowIsoDateTime(),
        providerSessionId: null,
      });
    storeWorkItemDecision(runtime.database, recorded);
    if (approval !== null) blockExecutionTasksForApproval(runtime.database, approval.id);
    updateWorkItemLifecycle(runtime.database, workItemId, transition);
    return recorded;
  });
  await settleEffects(runtime, receipt);
  return receipt;
};
