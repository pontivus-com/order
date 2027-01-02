import {
  checkRegistration,
  publishRegistration,
  inspectRegistrationIntent,
  registrationIntent,
} from "./registration.ts";
import { lifecycleSchemas } from "../core/lifecycle-content.ts";
import { requireReviewCoverage, requireReviewEvidence } from "../core/readiness-evidence.ts";
import {
  selectedLifecycleRevision,
  selectLifecycleRevision,
  readLifecycleRevision,
} from "../shell/lifecycle-revisions.ts";
import { readLifecycleBytes } from "../shell/authority-bytes.ts";
import { latestCurrentStageRun } from "../core/canonical";
import { canonicalJson, canonicalUtf8 } from "../core/canonical.ts";
import {
  type ArtifactRef,
  type ExternalArtifactRef,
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
  type ReadinessEdit,
  type WorkItemDecision,
  WorkItemDecisionSchema,
} from "../core/contracts.ts";
import {
  changedApprovalMaterial,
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
  currentUnacceptedDraftHead,
  readinessAssessmentIsCurrent,
  deriveProposalDecision,
  latestStageAuthorityDecision,
  nextStageRunStatus,
  manifestPath,
  publicationPaths,
  publicationRegistration,
  proposalDecisionMatchesPhase,
  repairEvidenceForReceipt,
  repairEvidencePath,
  setReceiptMatchesIntent,
  stageAcceptanceIsCurrent,
  stageProposalDecisionIsCurrent,
  stageRunInteraction,
  unsettledHumanStagePublications,
} from "../core/stage-admission";
import { draftInputForStageRun, stageContinuationHold } from "./run-history.ts";

import { productiveInvocationFailure } from "../shell/opencode.ts";
import { loadValidatedProjectManifest } from "../shell/project.ts";
import {
  adoptProposalContent,
  type ProposalPatchVerification,
  readProposalBase,
  requireProposalIntentPostimage,
  requireProposalIntentStagingAbsent,
  verifyProposalContentAdoption,
} from "../shell/proposal-patch.ts";
import { readWorkingTreeFileIfPresent } from "../shell/repository.ts";
import { newArtifactRefId, newRunEventId, nowIsoDateTime, sha256 } from "../shell/runtime.ts";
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
  registeredResearch,
  repairContexts,
  requireCurrentR2Material,
  resolveCurrentStageAuthority,
  resolveStageContextState,
  staleAuthorityFailure,
} from "./authority.ts";
import { historicalAnchor, readEvidenceRef, writeRunEvidence } from "./run-evidence.ts";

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
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  authority: ResolvedProjectAuthority,
  _project: Awaited<ReturnType<typeof loadValidatedProjectManifest>>,
  material: readonly ArtifactRef[] = [],
  repairContext?: {
    run: Run;
    events: readonly RunEvent[];
    triggeringEventId: RunEventId;
    artifacts: readonly ArtifactRef[];
  },
): Promise<readonly AdmittedProposalTuple[]> => {
  const tuples: AdmittedProposalTuple[] = [];

  const lifecycleRole = artifactRoleForStage(stage);
  const projectArtifactFor = (
    path: RepositoryPath,
    role: ArtifactRef["role"],
    authorityLayer: ExternalArtifactRef["authorityLayer"],
  ): ArtifactRef | undefined =>
    material.find(
      (artifact) =>
        "repositoryPath" in artifact &&
        artifact.repositoryPath === path &&
        artifact.role === role &&
        artifact.authorityLayer === authorityLayer &&
        artifact.orderSource === undefined,
    );
  const boundLifecycle = selectedLifecycleRevision(runtime.database, workItem.id, stage)?.ref;
  tuples.push(
    Object.freeze({
      role: lifecycleRole,
      ...(stage === "R3"
        ? {
            editBases: (repairContext?.artifacts ?? material).flatMap((a) => {
              const owner = a.role;
              if ("repositoryPath" in a || owner === "R3" || owner === "SOURCE" || !lifecycleProposalRole(owner))
                return [];
              return [{ owner, artifactRefId: a.id, baseSha256: a.sha256 }] as const;
            }),
          }
        : {}),
      authorityLayer: null,
      expectedBaseRevisionId: boundLifecycle?.id ?? null,
      baseSha256: boundLifecycle?.sha256 ?? null,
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
export const exactBaseHash = (repositoryRoot: string, path: RepositoryPath): Sha256 | null => {
  const bytes = readWorkingTreeFileIfPresent(repositoryRoot, path);
  return bytes === null ? null : sha256(bytes);
};
const lifecycleProposalRole = (role: ArtifactRef["role"]): role is PreSignoffStage =>
  role === "R1" || role === "R2" || role === "DESIGN" || role === "PLAN" || role === "R3";
export const proposalTupleIsAdmitted = (
  tuples: readonly AdmittedProposalTuple[],
  proposal: Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>,
): boolean => artifactProposalMatchesAdmittedTuple(proposal, tuples);
export const proposalCurrentDrift = (error: unknown): boolean =>
  error instanceof TypeError && "proposalCurrentDrift" in error && error.proposalCurrentDrift === true;
export const verifyStageProposalApplicability = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  authority: Awaited<ReturnType<typeof resolveCurrentStageAuthority>>[1],
  _project: Awaited<ReturnType<typeof loadValidatedProjectManifest>>,
  proposal: Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>,
  tuples: readonly AdmittedProposalTuple[],
): Promise<ProposalPatchVerification> => {
  if (!proposalTupleIsAdmitted(tuples, proposal)) {
    throw new TypeError("artifact proposal is not an admitted correlated role/layer/path/base tuple");
  }
  const target = proposal.target;
  try {
    if (target.kind === "PROJECT") {
      if (!permanentAuthorityProposalIsAdmitted(stage, proposal, authority) || target.baseSha256 === null)
        throw new TypeError("Unselected permanent authority proposal");
      return verifyProposalContentAdoption(
        workItem.repositoryRoot,
        target.targetPath,
        target.baseSha256,
        target.content,
      );
    }
    if (proposal.role !== stage || proposal.authorityLayer !== null) throw new TypeError("Wrong lifecycle role");
    const revision = readLifecycleRevision(runtime.database, target.candidateRevisionId);
    if (
      revision.ref.workItemId !== workItem.id ||
      revision.ref.role !== stage ||
      revision.baseArtifactRefId !== target.expectedBaseRevisionId
    )
      throw new TypeError("Foreign or stale candidate revision");
    const postimage = canonicalUtf8(revision.content);
    if (stage === "R2") {
      const selected = checkRegistration(workItem, proposal, authority);
      requireCurrentR2Material(workItem.schemaId, postimage, authority, proposal.registration?.additions);
      if (proposal.registration)
        requireCurrentR2Material(
          workItem.schemaId,
          postimage,
          (await resolveCurrentStageAuthority(workItem, stage, undefined, selected))[1],
        );
    }
    if (stage === "R3") {
      const review = lifecycleSchemas.R3.parse(revision.content).body;
      if (
        !proposal.assessment ||
        proposal.assessment.reviewRevisionId !== revision.ref.id ||
        (proposal.assessment.result === "CLEAR") !== (review.findings.length === 0)
      )
        throw new TypeError("Assessment identity mismatch");
      const bases = reviewBases(runtime, workItem);
      requireReviewCoverage(
        review,
        lifecycleSchemas.R2.parse(bases.get("R2")?.content).body,
        lifecycleSchemas.PLAN.parse(bases.get("PLAN")?.content).body,
      );
      requireReviewEvidence(review, bases, undefined, undefined, proposal.scopeEvidence?.deviations);
    }
    const context = await prepareOutputContext(
      runtime,
      workItem,
      stage,
      revision.ref,
      postimage,
      false,
      publicationRegistration(proposal, "REVIEW"),
    );
    const sealed = revision.dependencies.map((id) => getArtifact(runtime, id));
    const expected = context.artifacts.map((ref) =>
      stage === "R2" && proposal.registration && ref.role === "R1"
        ? registeredResearch(runtime, ref, revision.ref, proposal.registration)
        : ref,
    );
    if (changedApprovalMaterial(sealed, expected).length)
      throw new TypeError("Reviewed lifecycle dependencies have changed");
    return { postimage, postimageSha256: revision.ref.sha256, baseGitMode: null };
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
export const operatorStageRunFor = (runtime: CoordinatorRuntime, run: Run): Run => {
  const workItem = getWorkItem(runtime, run.workItemId);
  return latestCurrentStageRun(workItem, listRuns(runtime, workItem.id)) ?? run;
};
export const runLatestSequence = (runtime: CoordinatorRuntime, runId: RunId): number =>
  listRunEvents(runtime, runId).reduce((latest, event) => Math.max(latest, event.sequence), 0);

export const requireCurrentProposalDecision = (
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
export const admitPendingArtifactProposal = async (
  runtime: CoordinatorRuntime,
  proposal: RunEvent,
  run: Run,
  expectedRunEventSequence: number | null,
  availability: false | "REVIEW" | "REPAIR",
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
    if (proposalPayload.target.kind === "PROJECT")
      readProposalBase(workItem.repositoryRoot, proposalPayload.target.targetPath, proposalPayload.target.baseSha256);
  } catch (error) {
    if (proposalCurrentDrift(error)) throw productiveInvocationFailure("PRECONDITION_FAILED", error);
    throw error;
  }
  const project = await loadValidatedProjectManifest(workItem.repositoryRoot);
  if (humanProposalAcceptance(runtime, proposal, run) !== null) {
    const [, authority] = await resolveCurrentStageAuthority(workItem, run.stage);
    const tuples = await admittedProposalTuples(
      runtime,
      workItem,
      run.stage,
      authority,
      project,
      run.stage === "R3" ? (await resolveStageContextState(runtime, workItem, "R3", false)).context.artifacts : [],
    );
    const verification = await verifyStageProposalApplicability(
      runtime,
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
    if (availability)
      requireRepositoryMutationAvailable(
        runtime,
        workItem.repositoryRoot,
        publicationPaths(proposalPayload, availability),
        proposal.id,
      );
    return { workItem, project, authority, tuples, verification };
  }
  // Read-only resolution: the same captured material that backs current
  // admission, never a fresh current-tree substitution for admitted identity.
  const state = await resolveStageContextState(runtime, workItem, run.stage, false);
  if (state.staleStage !== null)
    throw staleAuthorityFailure(state.staleStage, "current upstream stage authority is stale");
  const authority = state.context.authority;
  const tuples = await admittedProposalTuples(
    runtime,
    workItem,
    run.stage,
    authority,
    project,
    state.context.artifacts,
  );
  const verification = await verifyStageProposalApplicability(
    runtime,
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
    runtime,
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
    (proposalPayload.target.kind === "PROJECT" &&
      exactBaseHash(currentWorkItem.repositoryRoot, proposalPayload.target.targetPath) !==
        proposalPayload.target.baseSha256)
  )
    throw new TypeError("proposal authority or material changed during eligibility proof");
  if (availability) {
    requireRepositoryMutationAvailable(
      runtime,
      workItem.repositoryRoot,
      publicationPaths(proposalPayload, availability),
      proposal.id,
    );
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
  const target = proposal.event.target;
  if (target.kind === "PROJECT")
    return readProposalBase(workItem.repositoryRoot, target.targetPath, target.baseSha256) ?? new Uint8Array();
  const selected = selectedLifecycleRevision(
    runtime.database,
    workItem.id,
    proposal.event.role === run.stage && isPreSignoffStage(run.stage)
      ? run.stage
      : (() => {
          throw new TypeError("Foreign proposal role");
        })(),
  );
  if ((selected?.ref.id ?? null) !== target.expectedBaseRevisionId) throw new TypeError("Stale proposal base");
  return selected ? canonicalUtf8(selected.content) : new Uint8Array();
};
export const humanProposalAcceptance = (
  runtime: CoordinatorRuntime,
  proposal: RunEvent,
  run: Run,
): RunEventId | null => {
  if (!isPreSignoffStage(run.stage)) return null;
  const receipt = latestStageAuthorityDecision(
    run.workItemId,
    run.stage,
    loadWorkItemDecisions(runtime.database, run.workItemId),
  );
  if (
    receipt?.event.tag !== "STAGE_DECISION_RECORDED" ||
    receipt.event.decision.tag !== "ACCEPT" ||
    receipt.event.decision.target.tag !== "PROPOSAL" ||
    receipt.event.decision.target.proposalEventId !== proposal.id ||
    receipt.sourceRevisionId !== getWorkItem(runtime, run.workItemId).sourceRevisionId ||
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
  await admitPendingArtifactProposal(runtime, proposal, run, null, "REVIEW", holdId);
};

export const reviewBases = (runtime: CoordinatorRuntime, item: WorkItem) =>
  new Map(
    (["R1", "R2", "DESIGN", "PLAN"] as const).map((owner) => {
      const revision = selectedLifecycleRevision(runtime.database, item.id, owner);
      if (!revision) throw new TypeError("Missing review base for " + owner);
      return [owner, revision] as const;
    }),
  );
export const editArtifacts = (runtime: CoordinatorRuntime, item: WorkItem, edits: readonly ReadinessEdit[]) =>
  edits.map((edit) => {
    const candidate = readLifecycleRevision(runtime.database, edit.postimageArtifactRefId);
    if (
      candidate.ref.workItemId !== item.id ||
      candidate.ref.role !== edit.owner ||
      candidate.baseArtifactRefId !== edit.baseArtifactRefId
    )
      throw new TypeError("Foreign repair postimage");
    return candidate.ref;
  });

export const settledFindings = (runtime: CoordinatorRuntime, intent: RunEvent) => {
  const payload = intent.event;
  if (payload.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" || !("members" in payload)) return null;
  const run = getRun(runtime, intent.runId);
  const matches = loadWorkItemDecisions(runtime.database, run.workItemId).filter(
    (d) => d.event.tag === "READINESS_REPAIR_RECORDED" && d.event.proposalEventId === payload.proposalEventId,
  );
  if (!matches.length) return null;
  if (
    matches.length !== 1 ||
    !setReceiptMatchesIntent(matches[0], getRunEvent(runtime, payload.consentEventId), intent)
  )
    throw new TypeError("ambiguous or inconsistent set receipt");
  return matches[0];
};

// Live submission and restart enter with the WorkItem and all member paths held.
export const publishFindingsUnlocked = async (
  runtime: CoordinatorRuntime,
  intent: RunEvent,
): Promise<WorkItemDecision> => {
  const i = intent.event;
  if (i.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" || !("members" in i) || !i.registration)
    throw new TypeError("Only an interrupted registration can require external settlement");
  const run = getRun(runtime, intent.runId),
    item = getWorkItem(runtime, run.workItemId);
  const proposal = getRunEvent(runtime, i.proposalEventId).event;
  if (proposal.tag !== "ARTIFACT_PROPOSAL_CREATED" || !proposal.assessment || !proposal.registration)
    throw new TypeError("Missing reviewed registration");
  inspectRegistrationIntent(item, intent, proposal);
  const edits = proposal.assessment.edits;
  const outputs = editArtifacts(runtime, item, edits);
  const bases = new Map(
    edits.map((e) => [
      e.baseArtifactRefId,
      canonicalUtf8(readLifecycleRevision(runtime.database, e.baseArtifactRefId).content),
    ]),
  );
  const { contexts } = await repairContexts(runtime, item, run, edits, outputs, bases, true, proposal.registration);
  return settlePreparedFindings(runtime, intent, contexts);
};

export const settlePreparedFindings = (
  runtime: CoordinatorRuntime,
  intent: RunEvent,
  contexts: Awaited<ReturnType<typeof repairContexts>>["contexts"],
): WorkItemDecision => {
  const i = intent.event;
  if (i.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" || !("members" in i)) throw new TypeError("set intent required");
  const run = getRun(runtime, intent.runId),
    item = getWorkItem(runtime, run.workItemId);
  const consent = getRunEvent(runtime, i.consentEventId),
    proposal = getRunEvent(runtime, i.proposalEventId);
  const c = consent.event,
    p = proposal.event;
  if (
    c.tag !== "READINESS_FINDINGS_ACCEPTED" ||
    p.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
    p.assessment?.result !== "FINDINGS" ||
    sha256(canonicalUtf8(p)) !== c.revisionSha256 ||
    p.assessment.edits.length !== i.members.length
  )
    throw new TypeError("invalid accepted revision");
  const edits = p.assessment.edits;
  const outputs = editArtifacts(runtime, item, edits);
  const receipt = WorkItemDecisionSchema.parse({
    id: newRunEventId(),
    workItemId: item.id,
    sequence: c.expectedDecisionSequence + 1,
    occurredAt: nowIsoDateTime(),
    sourceRevisionId: item.sourceRevisionId,
    event: {
      tag: "READINESS_REPAIR_RECORDED",
      proposalEventId: proposal.id,
      consentEventId: consent.id,
      revisionSha256: c.revisionSha256,
      members: outputs.map((o, n) => ({
        owner: o.role,
        ...(edits[n].revalidate ? { revalidate: true } : {}),
        artifactRefId: o.id,
        postimageSha256: o.sha256,
      })),
    },
  });
  const recheck = () => {
    const input = draftInputForStageRun(runtime, run);
    const reviewed = {
      ...input,
      events: input.events.filter((e) => e.runId !== run.id || e.sequence <= c.expectedRunEventSequence),
    };
    if (
      !setReceiptMatchesIntent(receipt, consent, intent) ||
      run.stage !== "R3" ||
      run.status !== "RUNNING" ||
      item.stage !== "R3" ||
      item.status !== "ACTIVE" ||
      canonicalJson(getWorkItem(runtime, item.id)) !== canonicalJson(item) ||
      canonicalJson(getRun(runtime, run.id)) !== canonicalJson(run) ||
      runtime.unprovedProcessSettlement !== null ||
      runtime.schedulerStopped ||
      runtime.activeProviders.has(run.id) ||
      runtime.stageTurnTasks.has(run.id) ||
      runtime.activeProviderDrains.has(run.id) ||
      listRunEvents(runtime, run.id).at(-1)?.id !== intent.id ||
      input.decisions.length !== c.expectedDecisionSequence ||
      !readinessAssessmentIsCurrent(reviewed, proposal) ||
      deriveProposalDecision(input).tag !== "ADOPTION_IN_PROGRESS" ||
      item.sourceRevisionId !== c.expectedSourceRevisionId
    )
      throw new TypeError("findings custody changed");
  };
  recheck();
  const members = edits.map((e, n) => {
    const selected = selectedLifecycleRevision(runtime.database, item.id, e.owner);
    if (
      !selected ||
      selected.ref.id !== e.baseArtifactRefId ||
      i.members[n].baseRevisionId !== e.baseArtifactRefId ||
      i.members[n].postimageRevisionId !== e.postimageArtifactRefId
    )
      throw new TypeError("Stale reviewed correction");
    return { e, output: outputs[n] };
  });
  inspectRegistrationIntent(item, intent, p);
  recheck();
  for (const { e, output } of members) {
    const path = repairEvidencePath(proposal.id, consent.id, e.owner);
    const ref = writeRunEvidence(
      runtime,
      proposal.runId,
      path,
      readLifecycleBytes(runtime.database, output),
      "application/json",
    );
    if (canonicalJson(ref) !== canonicalJson(repairEvidenceForReceipt(receipt, output)[0]))
      throw new TypeError("member evidence mismatch");
  }
  publishRegistration(item, intent, p);
  withTransaction(runtime.database, () => {
    recheck();
    for (const { e, output } of members) {
      readEvidenceRef(runtime, proposal.runId, repairEvidenceForReceipt(receipt, output)[0]);
      selectLifecycleRevision(runtime.database, output, e.baseArtifactRefId);
    }
    storeWorkItemDecision(runtime.database, receipt);
    for (const { e, output } of members)
      appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_PASSED",
        stage: e.owner,
        outputArtifactRefIds: [output.id],
        contextHash: contexts.get(output.id)!.contextHash,
        evidence: repairEvidenceForReceipt(receipt, output),
        repairReceiptEventId: receipt.id,
      });
    updateRun(runtime, run.id, {
      status: nextStageRunStatus(run, { tag: "RETIRE" }),
      terminalClassification: null,
      providerSessionId: null,
      endedAt: nowIsoDateTime(),
    });
  });
  return receipt;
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
  const registration = publicationRegistration(createdProposalEvent, "REVIEW");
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
    if (registration) requireProposalIntentStagingAbsent(workItem.repositoryRoot, manifestPath, intentId);
    if (createdProposalEvent.target.kind === "PROJECT")
      requireProposalIntentStagingAbsent(workItem.repositoryRoot, createdProposalEvent.target.targetPath, intentId);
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
          ...(createdProposalEvent.target.kind === "PROJECT"
            ? { baseGitMode: admitted.baseGitMode, postimageSha256: admitted.postimageSha256 }
            : {
                ...registrationIntent(workItem, registration),
                baseArtifactRefId: createdProposalEvent.target.expectedBaseRevisionId,
                adoptedArtifactRefId: createdProposalEvent.target.candidateRevisionId,
              }),
          stageDecisionEventId,
        },
        intentId,
      );
    });
  }

  if (adoptionRequest === null) throw new TypeError("proposal adoption lacks durable intent");
  const admittedIntent = adoptionRequest;
  if (admittedIntent.event.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" || "members" in admittedIntent.event)
    throw new TypeError("ordinary intent required");
  requireProposalPublicationConsent(runtime, proposal, run, admittedIntent.event.stageDecisionEventId);
  inspectRegistrationIntent(workItem, admittedIntent, createdProposalEvent);
  const target = createdProposalEvent.target;
  let artifact: ArtifactRef;
  if (target.kind === "PROJECT") {
    if (!("postimageSha256" in admittedIntent.event)) throw new TypeError("Project mutation intent required");
    const resultingHash = adoptProposalContent(
      workItem.repositoryRoot,
      target.targetPath,
      target.baseSha256,
      target.content,
      admittedIntent,
      verification,
    );
    const [, currentAuthority] = await resolveCurrentStageAuthority(workItem, run.stage);
    if (!permanentAuthorityProposalIsAdmitted(run.stage, createdProposalEvent, currentAuthority))
      throw new TypeError("Lost project authority");
    artifact = ArtifactRefSchema.parse({
      id: newArtifactRefId(),
      workItemId: workItem.id,
      role: createdProposalEvent.role,
      repositoryPath: target.targetPath,
      authorityLayer: createdProposalEvent.authorityLayer,
      sha256: resultingHash,
      gitCommit: null,
    });
  } else {
    if (
      !("adoptedArtifactRefId" in admittedIntent.event) ||
      admittedIntent.event.adoptedArtifactRefId !== target.candidateRevisionId ||
      admittedIntent.event.baseArtifactRefId !== target.expectedBaseRevisionId
    )
      throw new TypeError("Foreign revision intent");
    const candidate = readLifecycleRevision(runtime.database, target.candidateRevisionId);
    if (
      candidate.ref.workItemId !== workItem.id ||
      candidate.ref.role !== run.stage ||
      candidate.baseArtifactRefId !== target.expectedBaseRevisionId
    )
      throw new TypeError("Foreign proposal candidate");
    artifact = candidate.ref;
    publishRegistration(workItem, admittedIntent, createdProposalEvent);
  }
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
      admittedIntent.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
      "stageDecisionEventId" in admittedIntent.event
    )
      requireProposalPublicationConsent(runtime, proposal, currentRun, admittedIntent.event.stageDecisionEventId);
    if (target.kind === "PROJECT")
      requireProposalIntentPostimage(workItem.repositoryRoot, target.targetPath, admittedIntent);
    const currentWorkItem = getWorkItem(runtime, workItem.id);
    const changed = target.kind === "LIFECYCLE" || target.baseSha256 !== artifact.sha256;
    const currentOperator = operatorStageRunFor(runtime, currentRun);
    if (currentOperator.id !== operatorRun.id) throw new TypeError("proposal operator predecessor changed");
    const transition =
      humanProposalAcceptance(runtime, proposal, currentRun) !== null
        ? currentWorkItem
        : createdProposalEvent.role === "GOVERNANCE" && !changed
          ? currentWorkItem
          : transitionWorkItem(currentWorkItem, {
              tag: "LIFECYCLE_ARTIFACT_CHANGED",
              owner: artifactReturnOwner(artifact),
            });
    if ("repositoryPath" in artifact) storeArtifact(runtime.database, artifact);
    else if (target.kind === "LIFECYCLE") {
      if (registration && artifact.role === "R2") {
        const prior = selectedLifecycleRevision(runtime.database, workItem.id, "R1");
        if (!prior) throw new TypeError("Registration lost the reviewed research");
        const next = registeredResearch(runtime, prior.ref, artifact, registration);
        selectLifecycleRevision(runtime.database, next, prior.ref.id);
      }
      selectLifecycleRevision(runtime.database, artifact, target.expectedBaseRevisionId);
    } else throw new TypeError("Proposal origin changed");
    appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      proposalEventId: proposal.id,
      disposition: "ADOPTED",
      adoptedArtifactRefId: artifact.id,
    });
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
  if (target.kind === "PROJECT" && target.baseSha256 !== artifact.sha256)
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
  const paths = publicationPaths(proposal.event, "REVIEW");
  return withWorkItemOperatorMutation(runtime, run.workItemId, () =>
    withRepositoryMutation(
      runtime,
      workItem.repositoryRoot,
      paths,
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
          if ("members" in event.event) {
            if (settledFindings(runtime, event)) continue;
            if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED" || !proposal.event.assessment)
              throw new TypeError("missing assessment");
            const paths = publicationPaths(proposal.event, "REPAIR");
            await withWorkItemOperatorMutation(runtime, workItem.id, () =>
              withRepositoryMutation(
                runtime,
                workItem.repositoryRoot,
                paths,
                () => publishFindingsUnlocked(runtime, event),
                proposal.id,
              ),
            );
          } else await settleArtifactProposal(runtime, proposal.id, true);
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
        return !settledFindings(runtime, event) && proposalDisposition(runtime, proposal) === null;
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
