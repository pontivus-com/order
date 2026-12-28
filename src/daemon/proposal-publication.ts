import { latestCurrentStageRun } from "../core/canonical";
import { canonicalJson, classifyStageInput, originalRepairFinding } from "../core/canonical.ts";
import {
  type ArtifactRef,
  ArtifactRefSchema,
  artifactProposalMatchesAdmittedTuple,
  type RepositoryPath,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  type RunId,
  type Sha256,
  type WorkItem,
  WorkItemDecisionSchema,
} from "../core/contracts.ts";
import {
  artifactRoleForStage,
  authorityLayerForManifestLayer,
  authorityLayersForStage,
  isPreSignoffStage,
  type PreSignoffStage,
  permanentAuthorityProposalIsAdmitted,
  permanentAuthorityProposalLayerIsAdmitted,
  type ResolvedProjectAuthority,
  resolvedAuthoritySourcePaths,
} from "../core/governance.ts";
import { artifactReturnOwner, transitionWorkItem } from "../core/lifecycle.ts";
import {
  admittedReadinessRepairRequestTarget,
  currentUnacceptedDraftHead,
  deriveProposalDecision,
  nextStageRunStatus,
  proposalDecisionMatchesPhase,
  readinessTargetMaterialIsCurrent,
  readinessRepairIsAdmitted,
  repairEvidenceForReceipt,
  repairEvidencePath,
  stageAcceptanceIsCurrent,
  stageProposalDecisionIsCurrent,
  stageRunInteraction,
  unsettledHumanStagePublications,
} from "../core/stage-admission";
import { draftInputForStageRun, stageContinuationHold } from "./run-history.ts";
import { workItemDocumentPath } from "../core/work-item-source.ts";
import { productiveInvocationFailure } from "../shell/opencode.ts";
import { loadValidatedProjectManifest } from "../shell/project.ts";
import {
  adoptProposalContent,
  adoptProposalPatch,
  type ProposalPatchVerification,
  readProposalBase,
  requireProposalIntentPostimage,
  requireProposalIntentStagingAbsent,
  verifyProposalContentAdoption,
  verifyProposalPatchAdoption,
} from "../shell/proposal-patch.ts";
import { readWorkingTreeFileIfPresent } from "../shell/repository.ts";
import { newArtifactRefId, newRunEventId, nowIsoDateTime, observeRunEvidenceBytes, sha256 } from "../shell/runtime.ts";
import {
  loadWorkItems,
  loadWorkItemDecisions,
  storeArtifact,
  storeWorkItemDecision,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import {
  getWorkItem,
  getArtifact,
  prepareOutputContext,
  reproveRepairAuthority,
  storeOutputDependencies,
  resolveCurrentStageAuthority,
  resolveStageContextState,
  staleAuthorityFailure,
} from "./authority.ts";
import { historicalAnchor, readEvidenceRef, writeRunEvidence } from "./run-evidence.ts";
import { readOriginalRepairBase } from "./stage-feedback.ts";
import { appendRunEvent, getRun, getRunEvent, listRunEvents, listRuns, stopActiveProvider, updateRun } from "./run.ts";
import {
  type CoordinatorRuntime,
  requireRepositoryMutationAvailable,
  pendingStageSave,
  rethrowUnprovedInfrastructureFailure,
  withRepositoryMutation,
  withWorkItemOperatorMutation,
  withWorkItemOperatorMutationSync,
} from "./runtime.ts";
import type { AdmittedProposalTuple } from "./stage-prompt.ts";

// A current proposal carries exact `content`; a retained historical proposal
// carries only `unifiedDiff`. Content presence is the sole routing discriminator:
// current events take the exact-content proof, retained events the historical
// Git-scratch patch proof. Both share the same verification facts and intent form.
type CurrentArtifactProposal = Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }> & { content: string };
const isCurrentArtifactProposal = (
  proposal: Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>,
): proposal is CurrentArtifactProposal => typeof (proposal as { content?: unknown }).content === "string";

export const proposalDisposition = (runtime: CoordinatorRuntime, proposal: RunEvent): RunEvent | null =>
  listRunEvents(runtime, proposal.runId).find(
    (event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && event.event.proposalEventId === proposal.id,
  ) ?? null;
export const proposalAdoptionRequest = (runtime: CoordinatorRuntime, proposal: RunEvent): RunEvent | null =>
  listRunEvents(runtime, proposal.runId).find(
    (event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" && event.event.proposalEventId === proposal.id,
  ) ?? null;
export const admittedProposalTuples = async (
  workItem: WorkItem,
  stage: PreSignoffStage,
  authority: ResolvedProjectAuthority,
  project: Awaited<ReturnType<typeof loadValidatedProjectManifest>>,
  material: readonly ArtifactRef[] = [],
  repairContext?: {
    run: Run;
    events: readonly RunEvent[];
    triggeringEventId: RunEventId;
    artifacts: readonly ArtifactRef[];
  },
): Promise<readonly AdmittedProposalTuple[]> => {
  const tuples: AdmittedProposalTuple[] = [];
  const lifecyclePath = workItemDocumentPath(project.workItems.root, workItem.id, stage);
  const lifecycleRole = artifactRoleForStage(stage);
  const projectArtifactFor = (
    path: RepositoryPath,
    role: ArtifactRef["role"],
    authorityLayer: ArtifactRef["authorityLayer"],
  ): ArtifactRef | undefined =>
    material.find(
      (artifact) =>
        artifact.repositoryPath === path &&
        artifact.role === role &&
        artifact.authorityLayer === authorityLayer &&
        artifact.orderSource === undefined,
    );
  const boundLifecycle = projectArtifactFor(lifecyclePath, lifecycleRole, null);
  tuples.push(
    Object.freeze({
      role: lifecycleRole,
      authorityLayer: null,
      targetPath: lifecyclePath,
      // When material is supplied, bind to the exact bytes rendered for the
      // provider. Absence is established only when no material and no file exist.
      baseSha256:
        boundLifecycle !== undefined ? boundLifecycle.sha256 : exactBaseHash(workItem.repositoryRoot, lifecyclePath),
    }),
  );
  for (const layer of authorityLayersForStage(stage)) {
    const authorityLayer = authorityLayerForManifestLayer(layer);
    if (
      permanentAuthorityProposalLayerIsAdmitted(stage, {
        role: "GOVERNANCE",
        authorityLayer,
      }) === false
    )
      continue;
    for (const targetPath of resolvedAuthoritySourcePaths(authority, layer)) {
      const bound = projectArtifactFor(targetPath, "GOVERNANCE", authorityLayer);
      // With captured material, only an exact project-origin admitted artifact
      // proves a GOVERNANCE target; Order-source and unproved targets are excluded.
      const baseSha256 =
        material.length === 0 ? exactBaseHash(workItem.repositoryRoot, targetPath) : (bound?.sha256 ?? null);
      if (baseSha256 === null) continue;
      tuples.push(
        Object.freeze({
          role: "GOVERNANCE" as const,
          authorityLayer,
          targetPath,
          baseSha256,
        }),
      );
    }
  }
  // One correlated §11.2 repair tuple for the finding-named upstream artifact
  // on the current R3 Run. It flows from this one source into the prompt, the
  // provider schema and shared pure admission; no context means no new tuple.
  if (stage === "R3" && repairContext !== undefined) {
    const { run, events, triggeringEventId, artifacts } = repairContext;
    const target = admittedReadinessRepairRequestTarget(workItem.id, run, events, triggeringEventId);
    if (
      target !== null &&
      target.repositoryPath === workItemDocumentPath(project.workItems.root, workItem.id, target.role) &&
      readinessTargetMaterialIsCurrent(target, workItem.id, artifacts)
    ) {
      tuples.push(
        Object.freeze({
          role: target.role,
          authorityLayer: null,
          targetPath: target.repositoryPath,
          baseSha256: target.sha256,
        }),
      );
    }
  }
  const seen = new Set<string>();
  return Object.freeze(
    tuples.filter((tuple) => {
      const key = canonicalJson(tuple);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  );
};
const exactBaseHash = (repositoryRoot: string, path: RepositoryPath): Sha256 | null => {
  const bytes = readWorkingTreeFileIfPresent(repositoryRoot, path);
  return bytes === null ? null : sha256(bytes);
};
const lifecycleProposalRole = (role: ArtifactRef["role"]): role is PreSignoffStage =>
  role === "R1" || role === "R2" || role === "DESIGN" || role === "PLAN" || role === "R3";
export const proposalTupleIsAdmitted = (
  tuples: readonly AdmittedProposalTuple[],
  proposal: Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>,
): boolean => artifactProposalMatchesAdmittedTuple(proposal, tuples);
const proposalCurrentDrift = (error: unknown): boolean =>
  error instanceof Error &&
  (error.message === "artifact proposal baseSha256 is stale" ||
    error.message === "new proposal target already exists" ||
    error.message.startsWith("repository path component does not exist:") ||
    error.message === "repository target may not traverse a symlink" ||
    error.message === "repository target must be a regular file" ||
    error.message === "repository target parent must be a directory");
export const verifyStageProposalApplicability = async (
  workItem: WorkItem,
  stage: PreSignoffStage,
  authority: Awaited<ReturnType<typeof resolveCurrentStageAuthority>>[1],
  project: Awaited<ReturnType<typeof loadValidatedProjectManifest>>,
  proposal: Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>,
  tuples: readonly AdmittedProposalTuple[],
): Promise<ProposalPatchVerification> => {
  if (!proposalTupleIsAdmitted(tuples, proposal)) {
    throw new TypeError("artifact proposal is not an admitted correlated role/layer/path/base tuple");
  }
  if (lifecycleProposalRole(proposal.role)) {
    if (proposal.authorityLayer !== null) {
      throw new TypeError("lifecycle artifact proposal must not carry an authority layer");
    }
    // Only the finding-bound turn can supply an upstream tuple above.
    if (
      proposal.role !== artifactRoleForStage(stage) &&
      (stage !== "R3" || proposal.baseSha256 === null || !isCurrentArtifactProposal(proposal))
    ) {
      throw new TypeError("lifecycle proposal role must equal owning Run stage");
    }
    const expectedPath = workItemDocumentPath(project.workItems.root, workItem.id, proposal.role);
    if (proposal.targetPath !== expectedPath) {
      throw new TypeError(`lifecycle artifact proposal must target deterministic path ${expectedPath}`);
    }
  } else {
    if (proposal.role !== "GOVERNANCE" || !permanentAuthorityProposalIsAdmitted(stage, proposal, authority)) {
      throw new TypeError("permanent authority proposal target is not admitted by current resolved authority");
    }
    if (proposal.baseSha256 === null) {
      throw new TypeError("permanent authority proposal requires the current target baseSha256");
    }
  }

  try {
    return isCurrentArtifactProposal(proposal)
      ? verifyProposalContentAdoption(
          workItem.repositoryRoot,
          proposal.targetPath,
          proposal.baseSha256,
          proposal.content,
        )
      : await verifyProposalPatchAdoption(
          workItem.repositoryRoot,
          proposal.targetPath,
          proposal.baseSha256,
          proposal.unifiedDiff,
        );
  } catch (error) {
    if (proposalCurrentDrift(error)) {
      throw productiveInvocationFailure("PRECONDITION_FAILED", error);
    }
    throw error;
  }
};
/** The Run that currently owns the operator interaction is distinct from the
 * Run that owns the proposal event and from the Run that carries its durable
 * intent/disposition. Resolve it once from the canonical current-stage owner. */
const operatorStageRunFor = (runtime: CoordinatorRuntime, run: Run): Run => {
  const workItem = getWorkItem(runtime, run.workItemId);
  return latestCurrentStageRun(workItem, listRuns(runtime, workItem.id)) ?? run;
};
const runLatestSequence = (runtime: CoordinatorRuntime, runId: RunId): number =>
  listRunEvents(runtime, runId).reduce((latest, event) => Math.max(latest, event.sequence), 0);

const requireCurrentProposalDecision = (
  runtime: CoordinatorRuntime,
  proposal: RunEvent,
  run: Run,
  resumeHoldId: RunEventId | null = null,
): ReturnType<typeof deriveProposalDecision> => {
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") {
    throw new TypeError("proposalEventId does not identify an artifact proposal");
  }
  const stored = getWorkItem(runtime, run.workItemId);
  if (humanProposalAcceptance(runtime, proposal, run) !== null) {
    if (proposalDisposition(runtime, proposal) !== null) return { tag: "NONE" };
    return {
      tag: proposalAdoptionRequest(runtime, proposal) === null ? "PENDING" : "ADOPTION_IN_PROGRESS",
      proposalEventId: proposal.id,
    };
  }
  const hold = stageContinuationHold(runtime, stored);
  const resuming =
    resumeHoldId !== null &&
    stored.status === "BLOCKED" &&
    hold?.id === resumeHoldId &&
    hold.event.operation.tag === "ACCEPT";
  if (
    stored.stage !== run.stage ||
    (stored.status !== "ACTIVE" && stored.status !== "BLOCKED") ||
    (resumeHoldId !== null && !resuming)
  ) {
    throw new TypeError("proposal Run no longer owns the current WorkItem stage");
  }
  const workItem: WorkItem = stored;
  const operatorRun = operatorStageRunFor(runtime, run);
  const draftInput = draftInputForStageRun(runtime, operatorRun);
  // The proposal may be inherited from an admitted predecessor, but never
  // from an unrelated, superseded or foreign attempt.
  if (!draftInput.runs.some((member) => member.id === run.id)) {
    throw new TypeError("proposal does not belong to the admitted linked draft lineage");
  }
  const head = currentUnacceptedDraftHead(draftInput);
  if (head === null || head.proposal.id !== proposal.id) {
    throw new TypeError("proposal is not the single current draft head");
  }
  const events = listRunEvents(runtime, operatorRun.id);
  const decision = deriveProposalDecision(draftInput);
  if (
    proposal.event.role === run.stage &&
    proposal.event.authorityLayer === null &&
    proposalDecisionMatchesPhase(decision, proposal.id, "PENDING")
  )
    return decision;
  if (
    !stageProposalDecisionIsCurrent(
      workItem,
      operatorRun.id,
      latestCurrentStageRun(workItem, draftInput.runs)?.id ?? null,
      stageRunInteraction(operatorRun, events),
      decision,
      proposal.id,
    )
  )
    throw new TypeError("proposal is not the single current proposal decision");
  // Decision ownership only. Role/layer/path/base applicability, Git proof and
  // publication availability belong to pending-adoption admission, never to
  // Reject: a retained malformed proposal must remain rejectable (P6 §11).
  return decision;
};
type PendingAdmission = Readonly<{
  workItem: WorkItem;
  project: Awaited<ReturnType<typeof loadValidatedProjectManifest>>;
  authority: ResolvedProjectAuthority;
  tuples: readonly AdmittedProposalTuple[];
  verification: ProposalPatchVerification;
}>;
const admitPendingArtifactProposal = async (
  runtime: CoordinatorRuntime,
  proposal: RunEvent,
  run: Run,
  expectedRunEventSequence: number | null,
  checkPublicationAvailability: boolean,
  resumeHoldId: RunEventId | null = null,
): Promise<PendingAdmission> => {
  const proposalPayload = proposal.event;
  if (proposalPayload.tag !== "ARTIFACT_PROPOSAL_CREATED") {
    throw new TypeError("proposalEventId does not identify an artifact proposal");
  }
  if (!isPreSignoffStage(run.stage)) {
    throw new TypeError("artifact proposals are pre-signoff only");
  }
  if (
    expectedRunEventSequence !== null &&
    runLatestSequence(runtime, operatorStageRunFor(runtime, run).id) !== expectedRunEventSequence
  ) {
    throw new TypeError("proposal Run sequence is stale");
  }
  const decision = requireCurrentProposalDecision(runtime, proposal, run, resumeHoldId);
  if (!proposalDecisionMatchesPhase(decision, proposal.id, "PENDING")) {
    throw new TypeError("proposal is not the single current PENDING decision");
  }
  const workItem = getWorkItem(runtime, run.workItemId);
  // Refuse a drifted base before re-resolving material that includes that same
  // file. Otherwise the drift can mask its own cause as stale upstream authority
  // or a mismatched tuple. No publication or intent is admitted by this read.
  try {
    readProposalBase(workItem.repositoryRoot, proposalPayload.targetPath, proposalPayload.baseSha256);
  } catch (error) {
    if (proposalCurrentDrift(error)) throw productiveInvocationFailure("PRECONDITION_FAILED", error);
    throw error;
  }
  const project = await loadValidatedProjectManifest(workItem.repositoryRoot);
  if (humanProposalAcceptance(runtime, proposal, run) !== null) {
    const [, authority] = await resolveCurrentStageAuthority(workItem, run.stage);
    const tuples = await admittedProposalTuples(workItem, run.stage, authority, project);
    const verification = await verifyStageProposalApplicability(
      workItem,
      run.stage,
      authority,
      project,
      proposalPayload,
      tuples,
    );
    if (
      canonicalJson(getWorkItem(runtime, workItem.id)) !== canonicalJson(workItem) ||
      humanProposalAcceptance(runtime, proposal, run) === null
    )
      throw new TypeError("human publication owner changed during applicability proof");
    if (checkPublicationAvailability)
      requireRepositoryMutationAvailable(runtime, workItem.repositoryRoot, [proposalPayload.targetPath], proposal.id);
    return { workItem, project, authority, tuples, verification };
  }
  // Read-only resolution: the same captured material that backs current
  // admission, never a fresh current-tree substitution for admitted identity.
  const state = await resolveStageContextState(runtime, workItem, run.stage, false);
  if (state.staleStage !== null)
    throw staleAuthorityFailure(state.staleStage, "current upstream stage authority is stale");
  const authority = state.context.authority;
  const tuples = await admittedProposalTuples(workItem, run.stage, authority, project, state.context.artifacts);
  const verification = await verifyStageProposalApplicability(
    workItem,
    run.stage,
    authority,
    project,
    proposalPayload,
    tuples,
  );
  // Re-resolve the same authority and exact tuple after the awaited Git proof.
  const currentWorkItem = getWorkItem(runtime, run.workItemId);
  const currentProject = await loadValidatedProjectManifest(currentWorkItem.repositoryRoot);
  const currentState = await resolveStageContextState(runtime, currentWorkItem, run.stage, false);
  if (currentState.staleStage !== null)
    throw staleAuthorityFailure(currentState.staleStage, "current upstream stage authority is stale");
  const currentTuples = await admittedProposalTuples(
    currentWorkItem,
    run.stage,
    currentState.context.authority,
    currentProject,
    currentState.context.artifacts,
  );
  if (
    canonicalJson(currentWorkItem) !== canonicalJson(workItem) ||
    currentState.context.contextHash !== state.context.contextHash ||
    canonicalJson(currentState.context.authority) !== canonicalJson(authority) ||
    !proposalTupleIsAdmitted(currentTuples, proposalPayload) ||
    exactBaseHash(currentWorkItem.repositoryRoot, proposalPayload.targetPath) !== proposalPayload.baseSha256
  )
    throw new TypeError("proposal authority or material changed during eligibility proof");
  if (checkPublicationAvailability) {
    requireRepositoryMutationAvailable(runtime, workItem.repositoryRoot, [proposalPayload.targetPath], proposal.id);
  }
  return { workItem, project, authority, tuples, verification };
};
export const readArtifactProposalTarget = (runtime: CoordinatorRuntime, proposalEventId: RunEventId): Uint8Array => {
  const proposal = getRunEvent(runtime, proposalEventId);
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") {
    throw new TypeError("proposalEventId does not identify an artifact proposal");
  }
  const run = getRun(runtime, proposal.runId);
  const workItem = getWorkItem(runtime, run.workItemId);
  return (
    readProposalBase(workItem.repositoryRoot, proposal.event.targetPath, proposal.event.baseSha256) ?? new Uint8Array()
  );
};
export const observeProposalAdoptionEligibility = async (
  runtime: CoordinatorRuntime,
  proposalEventId: RunEventId,
  expectedRunId: RunId,
  expectedRunEventSequence: number,
): Promise<RunEvent> => {
  const proposal = getRunEvent(runtime, proposalEventId);
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") {
    throw new TypeError("proposalEventId does not identify an artifact proposal");
  }
  const targetPath = proposal.event.targetPath;
  const run = getRun(runtime, proposal.runId);
  if (operatorStageRunFor(runtime, run).id !== expectedRunId)
    throw new TypeError("proposal current Run identity is stale");
  const admission = await admitPendingArtifactProposal(runtime, proposal, run, expectedRunEventSequence, true);
  const currentRun = getRun(runtime, run.id);
  if (
    operatorStageRunFor(runtime, currentRun).id !== expectedRunId ||
    runLatestSequence(runtime, expectedRunId) !== expectedRunEventSequence ||
    proposalAdoptionRequest(runtime, proposal) !== null ||
    proposalDisposition(runtime, proposal) !== null
  ) {
    throw new TypeError("proposal decision changed during eligibility proof");
  }
  const currentDecision = requireCurrentProposalDecision(runtime, proposal, currentRun);
  if (!proposalDecisionMatchesPhase(currentDecision, proposal.id, "PENDING")) {
    throw new TypeError("proposal decision changed during eligibility proof");
  }
  // Recheck read-only publication availability after every await; the observer
  // still never acquires custody, persists intent or changes durable state.
  requireRepositoryMutationAvailable(runtime, admission.workItem.repositoryRoot, [targetPath], proposal.id);
  return proposal;
};
const humanProposalAcceptance = (runtime: CoordinatorRuntime, proposal: RunEvent, run: Run): RunEventId | null => {
  const receipt = loadWorkItemDecisions(runtime.database, run.workItemId).findLast(
    (entry) =>
      entry.event.tag === "STAGE_DECISION_RECORDED" &&
      entry.event.decision.tag === "ACCEPT" &&
      entry.event.decision.target.tag === "PROPOSAL" &&
      entry.event.decision.target.proposalEventId === proposal.id,
  );
  if (
    receipt?.event.tag !== "STAGE_DECISION_RECORDED" ||
    receipt.event.decision.tag !== "ACCEPT" ||
    receipt.event.owningStage !== run.stage ||
    receipt.event.decision.completion.stage !== run.stage ||
    proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
    proposal.event.role !== run.stage ||
    proposal.event.authorityLayer !== null
  )
    return null;
  return receipt.id;
};
const currentProposalAcceptance = (runtime: CoordinatorRuntime, proposal: RunEvent, run: Run): RunEventId | null => {
  const human = humanProposalAcceptance(runtime, proposal, run);
  if (human !== null) return human;
  const operatorRun = operatorStageRunFor(runtime, run);
  const events = draftInputForStageRun(runtime, operatorRun).events;
  const decision = events.findLast(
    (event) => event.event.tag === "STAGE_DECISION_RECORDED" && event.event.decision.tag === "ACCEPT",
  );
  if (
    decision?.event.tag !== "STAGE_DECISION_RECORDED" ||
    decision.event.decision.tag !== "ACCEPT" ||
    decision.runId !== operatorRun.id ||
    decision.event.owningStage !== operatorRun.stage ||
    decision.event.decision.target.tag !== "PROPOSAL" ||
    decision.event.decision.target.proposalEventId !== proposal.id
  )
    return null;
  const outcomeEventId = decision.event.decision.outcomeEventId;
  const outcome = events.find((event) => event.id === outcomeEventId);
  if (
    outcome?.event.tag !== "STAGE_OUTCOME_PROPOSED" ||
    outcome.runId !== operatorRun.id ||
    outcome.event.completion.stage !== operatorRun.stage ||
    !stageAcceptanceIsCurrent(events, outcome.event.completion)
  )
    return null;
  return decision.id;
};

const requireProposalPublicationConsent = (
  runtime: CoordinatorRuntime,
  proposal: RunEvent,
  run: Run,
  stageDecisionEventId: RunEventId | null,
): void => {
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") throw new TypeError("invalid proposal");
  if (proposal.event.role === "GOVERNANCE") {
    if (stageDecisionEventId !== null) throw new TypeError("GOVERNANCE adoption requires its separate decision");
    return;
  }
  if (
    stageDecisionEventId === null ||
    proposal.event.role !== run.stage ||
    proposal.event.authorityLayer !== null ||
    currentProposalAcceptance(runtime, proposal, run) !== stageDecisionEventId
  )
    throw new TypeError("lifecycle publication requires the exact current stage ACCEPT");
};

/** Read-only reproof for the exact held ACCEPT before intent admission. */
export const proveHeldAcceptedProposal = async (
  runtime: CoordinatorRuntime,
  proposalId: RunEventId,
  decisionId: RunEventId,
  holdId: RunEventId,
): Promise<void> => {
  const proposal = getRunEvent(runtime, proposalId);
  const run = getRun(runtime, proposal.runId);
  requireProposalPublicationConsent(runtime, proposal, run, decisionId);
  const hold = stageContinuationHold(runtime, getWorkItem(runtime, run.workItemId));
  if (
    hold?.id !== holdId ||
    hold.event.operation.tag !== "ACCEPT" ||
    hold.event.operation.decisionEventId !== decisionId ||
    proposalAdoptionRequest(runtime, proposal) !== null ||
    proposalDisposition(runtime, proposal) !== null
  )
    throw new TypeError("held ACCEPT publication is no longer pending");
  await admitPendingArtifactProposal(runtime, proposal, run, null, true, holdId);
};

const requireRepairIntent = (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  run: Run,
  proposal: RunEvent,
  intent: RunEvent,
) => {
  const runs = listRuns(runtime, item.id);
  const events = runs.flatMap((member) => listRunEvents(runtime, member.id));
  const decisions = loadWorkItemDecisions(runtime.database, item.id);
  const history = events.filter((member) => member.runId === run.id);
  const consent = history.at(-2);
  const finding = originalRepairFinding(run, history, proposal);
  if (
    !finding ||
    proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
    !isCurrentArtifactProposal(proposal.event) ||
    history.at(-1)?.id !== intent.id ||
    consent?.event.tag !== "HUMAN_INPUT_RECEIVED" ||
    consent.event.requestEventId !== proposal.id ||
    classifyStageInput(run, consent, history) !== "REPAIR_CONSENT" ||
    canonicalJson(getWorkItem(runtime, item.id)) !== canonicalJson(item) ||
    canonicalJson(getRun(runtime, run.id)) !== canonicalJson(run) ||
    runtime.schedulerStopped ||
    runtime.unprovedProcessSettlement !== null ||
    runs.some(
      (member) =>
        runtime.activeProviderDrains.has(member.id) ||
        runtime.activeProviders.has(member.id) ||
        runtime.stageTurnTasks.has(member.id) ||
        (member.executionTaskId !== null && runtime.executionDrives.has(member.executionTaskId)),
    ) ||
    exactBaseHash(item.repositoryRoot, item.sourcePath) !== item.sourceSha256 ||
    !readinessRepairIsAdmitted(
      item,
      finding.target,
      runs,
      events.filter((member) => member.runId !== run.id || member.sequence < consent.sequence),
      decisions,
      [getArtifact(runtime, finding.target.artifactRefId)],
      proposal.id,
      proposal.event.content,
    )
  )
    throw new TypeError("repair requires the exact current proposal, consent, intent and source");
  return {
    target: finding.target,
    consentId: consent.id,
    justification: consent.event.text,
    sequence: decisions.length + 1,
  };
};

export const adoptArtifactProposalUnlocked = async (
  runtime: CoordinatorRuntime,
  proposalEventId: RunEventId,
  recovering: boolean,
  stageDecisionEventId: RunEventId | null = null,
): Promise<ArtifactRef> => {
  const proposal = getRunEvent(runtime, proposalEventId);
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") {
    throw new TypeError("proposalEventId does not identify an artifact proposal");
  }
  // Capture the narrowed payload in the outer scope; property narrowing on
  // `proposal.event` is not preserved inside the withTransaction callback.
  const createdProposalEvent = proposal.event;
  if (proposalDisposition(runtime, proposal) !== null) {
    throw new TypeError("artifact proposal is already dispositioned");
  }
  const run = getRun(runtime, proposal.runId);
  const workItem = getWorkItem(runtime, run.workItemId);
  if (!isPreSignoffStage(run.stage)) {
    throw new TypeError("artifact proposals are pre-signoff only");
  }
  const initialDecision = requireCurrentProposalDecision(runtime, proposal, run);
  const operatorRun = operatorStageRunFor(runtime, run);
  let adoptionRequest = proposalAdoptionRequest(runtime, proposal);
  const adoptionRequested = adoptionRequest !== null;
  if (recovering && !adoptionRequested) throw new TypeError("publication recovery requires its committed intent");
  if (adoptionRequested !== (initialDecision.tag === "ADOPTION_IN_PROGRESS")) {
    throw new TypeError("proposal adoption intent does not match current proposal decision");
  }
  if (
    (workItem.stage === "EXECUTION" || workItem.stage === "COMPLETE") &&
    humanProposalAcceptance(runtime, proposal, run) === null
  ) {
    throw new TypeError("artifact proposal cannot mutate authority after sign-off");
  }

  let verification: ProposalPatchVerification | undefined;
  if (!adoptionRequested) {
    requireProposalPublicationConsent(runtime, proposal, run, stageDecisionEventId);
    // One pending-adoption applicability meaning, shared with the read-only
    // eligibility observer. Durable intent reconciliation does not repeat it:
    // its authority is the intent, and the original base need not be readable.
    const admitted = (await admitPendingArtifactProposal(runtime, proposal, run, null, false)).verification;
    verification = admitted;
    const intentId = newRunEventId();
    requireProposalIntentStagingAbsent(workItem.repositoryRoot, proposal.event.targetPath, intentId);
    adoptionRequest = withTransaction(runtime.database, () => {
      const currentRun = getRun(runtime, run.id);
      const currentDecision = requireCurrentProposalDecision(runtime, proposal, currentRun);
      if (!proposalDecisionMatchesPhase(currentDecision, proposal.id, "PENDING")) {
        throw new TypeError("proposal is no longer pending before adoption intent commit");
      }
      if (proposalDisposition(runtime, proposal) !== null) {
        throw new TypeError("artifact proposal was dispositioned before adoption intent commit");
      }
      if (proposalAdoptionRequest(runtime, proposal) !== null) {
        throw new TypeError("artifact proposal adoption intent was already recorded");
      }
      requireProposalPublicationConsent(runtime, proposal, currentRun, stageDecisionEventId);
      return appendRunEvent(
        runtime,
        currentRun.id,
        {
          tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
          proposalEventId: proposal.id,
          baseGitMode: admitted.baseGitMode,
          postimageSha256: admitted.postimageSha256,
          stageDecisionEventId,
        },
        intentId,
      );
    });
  }

  if (adoptionRequest === null) throw new TypeError("proposal adoption lacks durable intent");
  const admittedIntent = adoptionRequest;
  const repair =
    run.stage === "R3" && lifecycleProposalRole(createdProposalEvent.role) && createdProposalEvent.role !== "R3"
      ? requireRepairIntent(runtime, workItem, run, proposal, admittedIntent)
      : null;
  let repairBase: Uint8Array | null = null;
  if (repair !== null) {
    const path = repair.target.repositoryPath;
    const observed = readWorkingTreeFileIfPresent(workItem.repositoryRoot, path);
    if (observed !== null && sha256(observed) === repair.target.sha256) {
      if (
        observeRunEvidenceBytes(runtime.stateRoot, run.id, repairEvidencePath(proposal.id, repair.consentId)) !== null
      )
        throw new TypeError("repair target reverted after evidence was written");
    } else {
      requireProposalIntentPostimage(workItem.repositoryRoot, path, admittedIntent);
    }
    repairBase = readOriginalRepairBase(runtime, run, proposal, repair.target);
    await reproveRepairAuthority(runtime, workItem, run, repair.target, repairBase);
    if (canonicalJson(requireRepairIntent(runtime, workItem, run, proposal, admittedIntent)) !== canonicalJson(repair))
      throw new TypeError("readiness repair changed during authority proof");
  }
  if (
    repair === null &&
    admittedIntent.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
    "stageDecisionEventId" in admittedIntent.event
  )
    requireProposalPublicationConsent(runtime, proposal, run, admittedIntent.event.stageDecisionEventId);
  const resultingHash = isCurrentArtifactProposal(createdProposalEvent)
    ? adoptProposalContent(
        workItem.repositoryRoot,
        proposal.event.targetPath,
        proposal.event.baseSha256,
        createdProposalEvent.content,
        admittedIntent,
        verification,
      )
    : await adoptProposalPatch(
        workItem.repositoryRoot,
        createdProposalEvent.targetPath,
        createdProposalEvent.baseSha256,
        createdProposalEvent.unifiedDiff,
        admittedIntent,
        verification,
      );
  if (proposal.event.role === "GOVERNANCE") {
    const [, currentAuthority] = await resolveCurrentStageAuthority(workItem, run.stage);
    if (!permanentAuthorityProposalIsAdmitted(run.stage, proposal.event, currentAuthority)) {
      throw new TypeError("permanent authority proposal target stopped being admitted before disposition");
    }
  }

  const artifact = ArtifactRefSchema.parse({
    id: newArtifactRefId(),
    workItemId: workItem.id,
    repositoryPath: proposal.event.targetPath,
    role: proposal.event.role,
    authorityLayer: proposal.event.authorityLayer,
    sha256: resultingHash,
    gitCommit: null,
  });
  const receipt =
    repair === null
      ? null
      : WorkItemDecisionSchema.parse({
          id: newRunEventId(),
          workItemId: workItem.id,
          sequence: repair.sequence,
          occurredAt: nowIsoDateTime(),
          sourceSha256: workItem.sourceSha256,
          event: {
            tag: "READINESS_REPAIR_RECORDED",
            findingId: repair.target.findingId,
            owner: repair.target.role,
            artifactRefId: artifact.id,
            postimageSha256: artifact.sha256,
            proposalEventId: proposal.id,
            consentEventId: repair.consentId,
            justification: repair.justification,
          },
        });
  const evidence = receipt && repairEvidenceForReceipt(receipt, artifact)[0];
  if (repair !== null) {
    if (!evidence || !isCurrentArtifactProposal(createdProposalEvent))
      throw new TypeError("repair evidence requires exact proposal content");
    requireProposalIntentPostimage(workItem.repositoryRoot, artifact.repositoryPath, admittedIntent);
    const written = writeRunEvidence(
      runtime,
      run.id,
      evidence.relativePath,
      new TextEncoder().encode(createdProposalEvent.content),
      evidence.mediaType,
    );
    if (canonicalJson(written) !== canonicalJson(evidence)) throw new TypeError("repair evidence differs from intent");
    readEvidenceRef(runtime, run.id, evidence);
  }
  const context = repair && (await prepareOutputContext(runtime, workItem, repair.target.role, artifact));
  if (repair && repairBase) await reproveRepairAuthority(runtime, workItem, run, repair.target, repairBase);
  withTransaction(runtime.database, () => {
    if (proposalDisposition(runtime, proposal) !== null) {
      throw new TypeError("artifact proposal was dispositioned during adoption");
    }
    const currentRun = getRun(runtime, run.id);
    const currentDecision = requireCurrentProposalDecision(runtime, proposal, currentRun);
    if (!proposalDecisionMatchesPhase(currentDecision, proposal.id, "ADOPTION_IN_PROGRESS")) {
      throw new TypeError("proposal adoption is no longer the current decision");
    }
    if (
      repair === null &&
      admittedIntent.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
      "stageDecisionEventId" in admittedIntent.event
    )
      requireProposalPublicationConsent(runtime, proposal, currentRun, admittedIntent.event.stageDecisionEventId);
    requireProposalIntentPostimage(workItem.repositoryRoot, artifact.repositoryPath, admittedIntent);
    const currentWorkItem = getWorkItem(runtime, workItem.id);
    const changed = createdProposalEvent.baseSha256 !== resultingHash;
    const currentOperator = operatorStageRunFor(runtime, currentRun);
    if (currentOperator.id !== operatorRun.id) throw new TypeError("proposal operator predecessor changed");
    if (repair !== null) {
      if (
        !receipt ||
        !evidence ||
        !context ||
        canonicalJson(requireRepairIntent(runtime, workItem, run, proposal, admittedIntent)) !== canonicalJson(repair)
      )
        throw new TypeError("repair authority changed before settlement");
      requireProposalIntentStagingAbsent(workItem.repositoryRoot, artifact.repositoryPath, admittedIntent.id);
      readEvidenceRef(runtime, run.id, evidence);
    }
    const transition =
      repair !== null || humanProposalAcceptance(runtime, proposal, currentRun) !== null
        ? currentWorkItem
        : createdProposalEvent.role === "GOVERNANCE" && !changed
          ? currentWorkItem
          : transitionWorkItem(currentWorkItem, {
              tag: "LIFECYCLE_ARTIFACT_CHANGED",
              owner: artifactReturnOwner(artifact),
            });
    storeArtifact(runtime.database, artifact);
    appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      proposalEventId: proposal.id,
      disposition: "ADOPTED",
      adoptedArtifactRefId: artifact.id,
    });
    if (repair !== null && receipt && context && evidence) {
      storeOutputDependencies(runtime, workItem, artifact, context);
      storeWorkItemDecision(runtime.database, receipt);
      appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_PASSED",
        stage: repair.target.role,
        outputArtifactRefIds: [artifact.id],
        contextHash: context.contextHash,
        evidence: [evidence],
        repairReceiptEventId: receipt.id,
      });
      updateRun(runtime, run.id, {
        status: nextStageRunStatus(currentRun, { tag: "RETIRE" }),
        terminalClassification: null,
        providerSessionId: null,
        endedAt: nowIsoDateTime(),
      });
      return;
    }
    if (createdProposalEvent.role === "GOVERNANCE" && changed) {
      // Cold recovery settles the interrupted operator as COORDINATOR_INTERRUPTED
      // below; the live authority-change CANCELLED retirement must not pre-empt
      // that classification or settleInterruptedStageRun sees a non-RUNNING Run.
      if (!recovering && (currentOperator.status === "RUNNING" || currentOperator.status === "WAITING_FOR_INPUT")) {
        updateRun(runtime, currentOperator.id, {
          status: nextStageRunStatus(currentOperator, { tag: "RETIRE" }),
          terminalClassification: null,
          providerSessionId: null,
          endedAt: nowIsoDateTime(),
        });
      }
    }
    updateWorkItemLifecycle(runtime.database, workItem.id, transition);
    if (recovering) settleInterruptedStageRun(runtime, run.id);
  });
  if (proposal.event.role === "GOVERNANCE" && proposal.event.baseSha256 !== resultingHash)
    await stopActiveProvider(runtime, operatorRun.id);
  return artifact;
};
const settleArtifactProposal = (
  runtime: CoordinatorRuntime,
  proposalEventId: RunEventId,
  recovering: boolean,
  stageDecisionEventId: RunEventId | null = null,
): Promise<ArtifactRef> => {
  const proposal = getRunEvent(runtime, proposalEventId);
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
    throw new TypeError("proposalEventId does not identify an artifact proposal");
  const run = getRun(runtime, proposal.runId);
  const workItem = getWorkItem(runtime, run.workItemId);
  const target = proposal.event.targetPath;
  return withWorkItemOperatorMutation(runtime, run.workItemId, () =>
    withRepositoryMutation(
      runtime,
      workItem.repositoryRoot,
      [target],
      () => adoptArtifactProposalUnlocked(runtime, proposalEventId, recovering, stageDecisionEventId),
      proposal.id,
    ),
  );
};
export const adoptArtifactProposal = (runtime: CoordinatorRuntime, proposalEventId: RunEventId): Promise<ArtifactRef> =>
  settleArtifactProposal(runtime, proposalEventId, false);
export const reconcilePendingArtifactProposals = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<void> => {
  for (const workItem of loadWorkItems(runtime.database)) {
    if (
      !repositoryRoots.includes(workItem.repositoryRoot) ||
      runtime.repositorySourceEffects.has(workItem.repositoryRoot) ||
      runtime.repositorySourceAttention.has(workItem.repositoryRoot)
    )
      continue;
    for (const receipt of unsettledHumanStagePublications(
      loadWorkItemDecisions(runtime.database, workItem.id),
      listRuns(runtime, workItem.id).flatMap((run) => listRunEvents(runtime, run.id)),
    )) {
      const decision = receipt.event.tag === "STAGE_DECISION_RECORDED" ? receipt.event.decision : null;
      if (decision?.tag === "ACCEPT" && decision.target.tag === "PROPOSAL") {
        const proposal = getRunEvent(runtime, decision.target.proposalEventId);
        try {
          await settleArtifactProposal(
            runtime,
            proposal.id,
            proposalAdoptionRequest(runtime, proposal) !== null,
            receipt.id,
          );
        } catch (error) {
          rethrowUnprovedInfrastructureFailure(runtime, error);
          if (runtime.infrastructureFault !== null) throw runtime.infrastructureFault;
        }
      }
    }
    if (workItem.stage === "EXECUTION" || workItem.stage === "COMPLETE") continue;
    for (const run of listRuns(runtime, workItem.id)) {
      if (historicalAnchor(runtime, run) !== null) continue;
      for (const event of listRunEvents(runtime, run.id)) {
        if (event.event.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED") continue;
        const proposal = getRunEvent(runtime, event.event.proposalEventId);
        if (proposalDisposition(runtime, proposal) !== null) continue;
        try {
          await settleArtifactProposal(runtime, proposal.id, true);
        } catch (error) {
          // Shared transaction or physical-settlement uncertainty is not a
          // task-local proposal conflict and must stop productive admission.
          rethrowUnprovedInfrastructureFailure(runtime, error);
          if (runtime.infrastructureFault !== null) throw runtime.infrastructureFault;
          // An unresolved local intent is retained as an actionable conflict.
          // Cold recovery must not retire its owning Run or fabricate a result.
        }
      }
    }
  }
};
export const hasUnresolvedArtifactProposal = (runtime: CoordinatorRuntime, runId: RunId): boolean =>
  listRunEvents(runtime, runId).some(
    (event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
      (() => {
        const proposal = getRunEvent(runtime, event.event.proposalEventId);
        return proposalDisposition(runtime, proposal) === null;
      })(),
  );
export const settleInterruptedStageRun = (runtime: CoordinatorRuntime, runId: RunId): void => {
  const run = getRun(runtime, runId);
  if (
    run.role !== "STAGE" ||
    run.status !== "RUNNING" ||
    historicalAnchor(runtime, run) !== null ||
    hasUnresolvedArtifactProposal(runtime, run.id) ||
    pendingStageSave(runtime, run.workItemId) !== null ||
    runtime.stageTurnTasks.has(run.id) ||
    runtime.activeProviders.has(run.id) ||
    runtime.activeProviderDrains.has(run.id)
  )
    return;
  updateRun(runtime, run.id, {
    status: "FAILED",
    terminalClassification: "COORDINATOR_INTERRUPTED",
    endedAt: nowIsoDateTime(),
    providerSessionId: null,
  });
};
/** One disposition writer for human Reject and lawful Cancel, each admitted by
 * its own existing command policy. The caller's current transaction owns the
 * combined draft/Run settlement; no new proposal state is introduced. */
export const recordPendingProposalRejection = (runtime: CoordinatorRuntime, proposal: RunEvent): RunEvent => {
  if (
    proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
    proposalDisposition(runtime, proposal) !== null ||
    proposalAdoptionRequest(runtime, proposal) !== null
  )
    throw new TypeError("unaccepted proposal is no longer available for rejection");
  return appendRunEvent(runtime, proposal.runId, {
    tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
    proposalEventId: proposal.id,
    disposition: "REJECTED",
    adoptedArtifactRefId: null,
  });
};
const rejectArtifactProposalUnlocked = (runtime: CoordinatorRuntime, proposalEventId: RunEventId): RunEvent => {
  const proposal = getRunEvent(runtime, proposalEventId);
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") {
    throw new TypeError("proposalEventId does not identify an artifact proposal");
  }
  if (proposalDisposition(runtime, proposal) !== null) {
    throw new TypeError("artifact proposal is already dispositioned");
  }
  if (proposalAdoptionRequest(runtime, proposal) !== null) {
    throw new TypeError("artifact proposal adoption is already in progress");
  }
  const run = getRun(runtime, proposal.runId);
  const decision = requireCurrentProposalDecision(runtime, proposal, run);
  if (!proposalDecisionMatchesPhase(decision, proposal.id, "PENDING")) {
    throw new TypeError("proposal is not pending for rejection");
  }
  return withTransaction(runtime.database, () => {
    const currentRun = getRun(runtime, run.id);
    const currentDecision = requireCurrentProposalDecision(runtime, proposal, currentRun);
    if (!proposalDecisionMatchesPhase(currentDecision, proposal.id, "PENDING")) {
      throw new TypeError("proposal is no longer pending before rejection commit");
    }
    if (currentProposalAcceptance(runtime, proposal, currentRun) !== null)
      throw new TypeError("accepted lifecycle draft cannot be rejected");
    return recordPendingProposalRejection(runtime, proposal);
  });
};
export const rejectArtifactProposal = (runtime: CoordinatorRuntime, proposalEventId: RunEventId): RunEvent => {
  const proposal = getRunEvent(runtime, proposalEventId);
  const run = getRun(runtime, proposal.runId);
  return withWorkItemOperatorMutationSync(runtime, run.workItemId, () => {
    if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
      throw new TypeError("proposalEventId does not identify an artifact proposal");
    // Reject is a decision only: publication identity, Git proof and target
    // availability are deliberately not prerequisites (P6 §11). The shared
    // state-mutation guard and the transaction recheck below still refuse a
    // competing intent, competing state or unsound infrastructure.
    return rejectArtifactProposalUnlocked(runtime, proposalEventId);
  });
};
