import {
  type ArtifactRefId,
  type ArtifactRef,
  type AuthorityLayer,
  ArtifactRefSchema,
  type EvidenceRef,
  evidenceRefsInPayload,
  type InstructionMethod,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  type RunId,
  type RunMode,
  type AdmittedArtifactProposalTuple,
  artifactProposalMatchesAdmittedTuple,
  type ReconcileWorkItemAuthority,
  type RepositoryPath,
  type RunEventPayloadJsonSchemaOptions,
  type StartWorkItemRun,
  RunSchema,
  type Sha256,
  type StageCompletion,
  type StageDecisionCommand,
  SignedTaskBlockJsonSchemaText,
  type WorkItem,
  type WorkItemId,
} from "../core/contracts.ts";
import {
  canonicalJson,
} from "../core/canonical.ts";
import {
  authorityLayerForManifestLayer,
  artifactRoleForStage,
  authorityLayersForStage,
  evaluateStageConformance,
  isPreSignoffStage,
  permanentAuthorityProposalIsAdmitted,
  permanentAuthorityProposalLayerIsAdmitted,
  type PreSignoffStage,
  type ResolvedProjectAuthority,
  resolvedAuthoritySourcePaths,
} from "../core/governance.ts";
import {
  isDeterministicTaskBlockFailure,
  parseSignedTaskBlockFromPlan,
} from "../core/execution.ts";
import {
  artifactReturnOwner,
  deriveProposalDecision,
  stageRunInputRefusal,
  proposalDecisionMatchesPhase,
  stageProposalDecisionIsCurrent,
  latestCurrentStageRun,
  stageStartOwnerIsAdmitted,
  ordinaryStageStartIsAdmitted,
  authorityReturnIsAdmitted,
  stagePredecessorInteractionIsAdmitted,
  stageProviderBatchRejectionCode,
  stageRunInteraction,
  transitionWorkItem,
  durableDecisionCompletionIsAdmitted,
  validateStageProviderTurn,
  stageAcceptanceIsCurrent,
} from "../core/lifecycle.ts";
import {
  allowedR1CompletionsForSchema,
  authorityDispositionOwnerRefs,
  stageTemplateForSchema,
  validateStageDocumentStructure,
  workItemDocumentPath,
  workItemKindForSchema,
} from "../core/work-item-source.ts";
import {
  renderInstructionMethod,
  resolveEffectiveInstructionModel,
  resolveInstructionMethod,
} from "../core/agent-instructions.ts";
import { readAgentInstructionsState } from "../shell/agent-instructions-config.ts";
import {
  loadValidatedProjectManifest,
  repositoryPatternMatches,
} from "../shell/project.ts";
import {
  adoptProposalPatch,
  captureCandidate,
  materializeStageInspectionWorkspace,
  readWorkingTreeFile,
  readWorkingTreeFileIfPresent,
  readProposalBase,
  requireProposalIntentStagingAbsent,
  requireProposalIntentPostimage,
  verifyProposalPatchAdoption,
  type ProposalPatchVerification,
  resolveHeadCommit,
} from "../shell/repository.ts";
import {
  admitProductiveOpenCode,
  productiveInvocationFailure,
  productiveInvocationFailureClassification,
  providerOutputProjectionForRole,
  type ProviderOutputProjection,
  readAdmittedSessionModel,
  runOpenCodeTurn,
  stopOpenCodeServer,
} from "../shell/opencode.ts";
import {
  newArtifactRefId,
  newRunEventId,
  newRunId,
  nowIsoDateTime,
  sha256,
  sha256Text,
  freshStageWorkspacePath,
} from "../shell/runtime.ts";
import {
  loadWorkItems,
  storeArtifact,
  storeArtifactDependency,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import {
  type CoordinatorRuntime,
  latchRuntimeInfrastructureFault,
  rethrowUnprovedInfrastructureFailure,
  requireRepositoryMutationAvailable,
  withRepositoryMutation,
  overlappingDurableAdoption,
  withWorkItemOperatorMutation,
  withWorkItemOperatorMutationSync,
} from "./runtime.ts";
import {
  activeRunStatuses,
  appendRunEvent,
  createAgentActivityRecorder,
  createInvocationEvidenceSink,
  confirmProviderResultEvidence,
  offeredProviderEvidence,
  failRunForProductiveInvocation,
  failRunForProvider,
  getRun,
  getRunEvent,
  hasInstructionBinding,
  insertRun,
  instructionBindingEvidenceForRun,
  listRunEvents,
  listRuns,
  nextAttempt,
  persistProviderEvents,
  recordInstructionBinding,
  readInstructionBindingRoot,
  recordProviderDiagnostics,
  recordStageProviderBatchAdmissionDiagnostic,
  resolveBoundInstructionMethod,
  resolveRetainedModelForRun,
  stageDecisionEvidence,
  renderStageFeedbackEvidence,
  readConfirmedProviderTurnEvidence,
  renderArtifacts,
  stopActiveProvider,
  updateRun,
} from "./run.ts";
import {
  currentStageCompletionArtifacts,
  currentStageDraftArtifacts,
  getArtifact,
  getWorkItem,
  linkedR3OutputArtifact,
  resolveCurrentStageAuthority,
  resolveStageContextState,
  staleAuthorityFailure,
  validateTaskDefinitions,
  type ResolvedContext,
} from "./authority.ts";

const stageMaterialIdentity = (
  run: Pick<Run, "baselineCommit" | "contextHash">,
  currentProjectDeltaSha256: Sha256,
): Sha256 => sha256Text(canonicalJson({
  baselineCommit: run.baselineCommit,
  currentProjectDeltaSha256,
  contextHash: run.contextHash,
}));

const stageContinuationFailure = (detail: string): TypeError =>
  Object.assign(new TypeError(detail), {orderCode:"STAGE_CONTINUATION_REQUIRED" as const});

const stageSessionMaterialIsCurrent = async (
  runtime: CoordinatorRuntime, workItem: WorkItem, run: Run, context: ResolvedContext,
): Promise<boolean> => {
  const active = runtime.activeProviders.get(run.id);
  if (active === undefined || run.providerSessionId !== active.sessionId ||
      context.contextHash !== run.contextHash || runtime.activeProviderDrains.has(run.id)) return false;
  const head = await resolveHeadCommit(workItem.repositoryRoot);
  const delta = await captureCandidate(workItem.repositoryRoot);
  return head === run.baselineCommit && runtime.activeProviders.get(run.id) === active &&
    active.stageMaterialIdentity === stageMaterialIdentity(run,delta.patchSha256);
};

const stageAuthorityIdentity = (
  runtime: CoordinatorRuntime, workItemId: WorkItemId, stage: PreSignoffStage, expectedRunId: RunId | null,
) => {
  const workItem = getWorkItem(runtime,workItemId);
  if (workItem.stage !== stage || (workItem.status !== "ACTIVE" && workItem.status !== "BLOCKED"))
    throw new TypeError("stage authority owner changed");
  const run = latestCurrentStageRun(workItem, listRuns(runtime, workItemId));
  if ((run?.id ?? null) !== expectedRunId) throw new TypeError("stage authority Run predecessor changed");
  return {workItem,run,events:run === null ? [] : listRunEvents(runtime,run.id)};
};

export const observeStageAuthorityCurrentness = async (
  runtime: CoordinatorRuntime, workItemId: WorkItemId, stage: PreSignoffStage, expectedRunId: RunId | null,
): Promise<WorkItem> => {
  const before = stageAuthorityIdentity(runtime,workItemId,stage,expectedRunId);
  const resolution = await resolveStageContextState(runtime,before.workItem,stage,false);
  const interaction = before.run === null ? null : stageRunInteraction(before.run,before.events);
  const settled = before.run !== null && (interaction?.tag === "OPEN" || interaction?.tag === "REQUIRED_INPUT") &&
    deriveProposalDecision(before.events).tag === "NONE" && !runtime.stageTurnTasks.has(before.run.id);
  const sessionCurrent = resolution.staleStage !== null || !settled || before.run === null ||
    await stageSessionMaterialIsCurrent(runtime,before.workItem,before.run,resolution.context);
  if (canonicalJson(stageAuthorityIdentity(runtime,workItemId,stage,expectedRunId)) !== canonicalJson(before))
    throw new TypeError("stage authority observation changed during proof");
  if (resolution.staleStage !== null)
    throw staleAuthorityFailure(resolution.staleStage,"current upstream stage authority is stale");
  if (!sessionCurrent) throw stageContinuationFailure("current stage requires a linked continuation with fresh material/session");
  return before.workItem;
};

export const reconcileStageAuthority = (
  runtime: CoordinatorRuntime, workItemId: WorkItemId,
  command: Extract<ReconcileWorkItemAuthority,{expectedStage:PreSignoffStage}>,
): Promise<WorkItem> => withWorkItemOperatorMutation(runtime,workItemId,async()=>{
  const {expectedStage,expectedRunId,expectedOwner} = command;
  const before = stageAuthorityIdentity(runtime,workItemId,expectedStage,expectedRunId);
  const assertSettled = (): void => {
    const now = stageAuthorityIdentity(runtime,workItemId,expectedStage,expectedRunId);
    const runs = listRuns(runtime, workItemId);
    if (canonicalJson(now) !== canonicalJson(before) ||
        !authorityReturnIsAdmitted(now.workItem, runs, deriveProposalDecision(now.events),
          now.run === null ? null : stageRunInteraction(now.run, now.events), false) ||
        runs.some(run => activeRunStatuses.has(run.status) && run.id !== now.run?.id) ||
        (now.run !== null && (runtime.stageTurnTasks.has(now.run.id) || runtime.activeProviderDrains.has(now.run.id))))
      throw new TypeError("stage authority return has competing or unresolved work");
  };
  assertSettled();
  for (let i=0;i<2;i++) {
    const state = await resolveStageContextState(runtime,before.workItem,expectedStage,false);
    if (state.staleStage !== expectedOwner) throw new TypeError("earlier stale authority owner changed");
    assertSettled();
  }
  const result = withTransaction(runtime.database,()=>{
    assertSettled();
    if (before.run !== null && activeRunStatuses.has(before.run.status))
      updateRun(runtime,before.run.id,{status:"CANCELLED",terminalClassification:null,providerSessionId:null,endedAt:nowIsoDateTime()});
    updateWorkItemLifecycle(runtime.database,workItemId,transitionWorkItem(before.workItem,{tag:"RECONCILE_AUTHORITY",owner:expectedOwner}));
    return getWorkItem(runtime,workItemId);
  });
  if (before.run !== null) await stopActiveProvider(runtime,before.run.id);
  return result;
});

const cancelledStageRun = (
  runtime: CoordinatorRuntime,
  runId: RunId,
): Run | null => {
  const current = getRun(runtime, runId);
  if (current.status === "CANCELLED") return current;
  if (current.status !== "RUNNING") {
    throw new TypeError(`STAGE Run cannot continue from status ${current.status}`);
  }
  return null;
};

const signedTaskBlockPromptContract = (
  stage: PreSignoffStage,
  schemaId: WorkItem["schemaId"],
): string => {
  const currentV2NonVacuity =
    schemaId === "change-v2" || schemaId === "defect-v2"
      ? [
          "Current v2 Change/Defect task admission also requires at least one task.",
          "Every task id and objective must be trimmed and non-empty.",
          "Every task must have non-empty scope, acceptanceRefs, changeSurface, gateIds, authorityRefs and concernIds; dependsOn and exclusions may be empty.",
        ].join("\n")
      : "";

  return stage === "PLAN"
    ? [
        "PLAN machine-readable contract:",
        "The PLAN artifact must contain exactly one fenced block opened by ```order-tasks.",
        "The fence body must be one JSON object satisfying the canonical SignedTaskBlock JSON Schema below.",
        "Do not rename fields or replace the outer object with a bare task array.",
        currentV2NonVacuity,
        `Canonical SignedTaskBlock JSON Schema: ${SignedTaskBlockJsonSchemaText}`,
      ].filter((value) => value.length > 0).join("\n")
    : stage === "R3"
      ? [
          "R3 task-contract check:",
          "Before READY_FOR_SIGNOFF, verify the PLAN contains exactly one ```order-tasks fenced JSON object satisfying the canonical SignedTaskBlock JSON Schema below.",
          currentV2NonVacuity,
          `Canonical SignedTaskBlock JSON Schema: ${SignedTaskBlockJsonSchemaText}`,
        ].filter((value) => value.length > 0).join("\n")
      : "";
};

export const stageDecisionText: Record<PreSignoffStage, string> = {
  R1: "Establish facts/root cause only. Do not invent product behavior, architecture, or implementation.",
  R2: "Resolve product intent/functional requirements only. Reconcile every material requirement to canonical P3 authority; do not create a shadow specification or decide architecture/implementation.",
  DESIGN: "Resolve technical architecture/decisions/contracts within higher authority. Prove every design decision traces to accepted functional authority; do not change product intent.",
  PLAN: "Define the exact minimum repository transition. Prove every task traces to resolved requirement/design authority; do not invent requirements or architecture.",
  R3: "Independently evaluate readiness, including canonical authority ownership, shadow-specification risk and complete P1-P7 traceability. Do not rewrite requirements, design, or plan.",
};

// Generated, code-owned conformance questions. These are emitted by the
// coordinator into every PLAN/R3 prompt independently of the optional
// editable planning/QC instruction method text appended by stagePrompt.
const generatedConformanceQuestion = (key: string, text: string): string =>
  `[${key}] ${text}`;

const planConcurrencyQuestionKeys = Object.freeze({
  independentBaselineExecution: "PLAN-TASK-INDEPENDENT-EXECUTION",
  taskLocalAuthorityScope: "PLAN-TASK-LOCAL-AUTHORITY-SCOPE",
  orderingOnlyDependencies: "PLAN-TASK-ORDERING-ONLY-DEPENDENCIES",
  physicalForecastOwnerBoundary: "PLAN-TASK-PHYSICAL-FORECAST-OWNER-BOUNDARY",
  independentValidationOverlap: "PLAN-TASK-INDEPENDENT-VALIDATION-OVERLAP",
} as const);

const r3ConcurrencyQuestionKeys = Object.freeze({
  concurrentPairIsolation: "R3-CONCURRENT-PAIR-ISOLATION",
  dependencyPrerequisiteNoByteTransfer: "R3-DEPENDENCY-PREREQUISITE-NO-BYTE-TRANSFER",
  cohesiveNotFragmented: "R3-COHESIVE-NOT-FRAGMENTED",
  returnNotRepair: "R3-RETURN-NOT-REPAIR",
} as const);

const stageCompletionOutcomes = (
  stage: PreSignoffStage,
  schemaId: WorkItem["schemaId"],
): readonly StageCompletion["outcome"][] => {
  switch (stage) {
    case "R1": return allowedR1CompletionsForSchema(schemaId);
    case "R2":
    case "DESIGN":
    case "PLAN": return ["ACCEPTED"];
    case "R3": return [
      "READY_FOR_SIGNOFF",
      "RETURN_TO_RESEARCH",
      "RETURN_TO_REQUIREMENTS",
      "RETURN_TO_DESIGN",
      "RETURN_TO_PLAN",
    ];
  }
};

const stageConformanceQuestions: Record<PreSignoffStage, readonly string[]> = {
  R1: [
    "Are factual claims evidence-backed and are unresolved facts explicit?",
    "Does the output avoid product, architecture and implementation decisions?",
  ],
  R2: [
    "Is supplied P2 intent sufficient, with missing product intent blocked rather than inferred?",
    "Does every material functional requirement identify its relationship to existing canonical P3 authority as REFERENCE, DELTA or LOCAL?",
    "Does any LOCAL requirement duplicate an existing canonical concern or any DELTA silently weaken an existing owner?",
    "Are acceptance, failure/negative behavior, scope/exclusions and open product/authority questions closed?",
  ],
  DESIGN: [
    "Does every material design decision trace to accepted P3 authority?",
    "Are canonical owners/boundaries explicit without weakening product requirements?",
    "Are preservation, downstream and validation obligations closed?",
  ],
  PLAN: [
    "Does every task trace upward to resolved requirement/design authority?",
    "Does every required outcome trace downward to a task or explicit no-code disposition?",
    "Does every task close its objective/dependencies, module ownership/decomposition constraints, required architecture-feedback checkpoints, expected production and test/validation surface, required deletions/replacements, and completion evidence?",
    "Does the PLAN contain the complete minimum-change forecast and logical verification contract required by S9-S10?",
    "Does no task delegate a material P1-P6 decision to implementation?",
    generatedConformanceQuestion(
      planConcurrencyQuestionKeys.independentBaselineExecution,
      "For every proposed planTaskId, answer from the immutable Approval.baselineCommit alone whether that task is independently executable, with no reliance on a sibling task's candidate bytes or a joint correctness claim, and cite the supporting PLAN evidence.",
    ),
    generatedConformanceQuestion(
      planConcurrencyQuestionKeys.taskLocalAuthorityScope,
      "For every proposed planTaskId, give its task-local requirement/design/acceptance refs (acceptanceRefs and authorityRefs), its concernIds and concern scope, and show they close the task without delegating a material P1-P6 decision to implementation.",
    ),
    generatedConformanceQuestion(
      planConcurrencyQuestionKeys.orderingOnlyDependencies,
      "For every proposed planTaskId, list only necessary ordering-only dependsOn edges with a rationale for each, and show that no edge merely serializes independent work or transfers candidate bytes between tasks.",
    ),
    generatedConformanceQuestion(
      planConcurrencyQuestionKeys.physicalForecastOwnerBoundary,
      "For every proposed planTaskId, state the physical changeSurface forecast within scope/exclusions and its semantic owner and effect boundary, and show that no sibling task shares that mutation, contract or effect boundary.",
    ),
    generatedConformanceQuestion(
      planConcurrencyQuestionKeys.independentValidationOverlap,
      "For every proposed planTaskId, identify the required gateIds/validation that can be proven independently of sibling tasks and show how overlap with siblings is safe rather than duplicative or verification-coupled.",
    ),
  ],
  R3: [
    "Is there exactly one canonical owner for every material governed concern and no shadow specification?",
    "Is P1-P7 traceability complete in both directions?",
    "Is the lifecycle document package complete/current and are blocking questions/conflicts zero?",
    "Is READY_FOR_SIGNOFF supported by current evidence rather than earlier completion claims?",
    generatedConformanceQuestion(
      r3ConcurrencyQuestionKeys.concurrentPairIsolation,
      "For every pair of planTaskIds proposed for concurrent execution, independently prove there is no shared mutation, contract, effect boundary or verification coupling; any unproven overlap defeats that concurrency.",
    ),
    generatedConformanceQuestion(
      r3ConcurrencyQuestionKeys.dependencyPrerequisiteNoByteTransfer,
      "For every dependsOn edge in the current signed PLAN task block, prove a real prerequisite exists, that no candidate-byte transfer is assumed, and that the edge is not unused or merely serializing independent work.",
    ),
    generatedConformanceQuestion(
      r3ConcurrencyQuestionKeys.cohesiveNotFragmented,
      "Prove that no task is unsafe or artificially fragmented to simulate concurrency, that change requiring another task's code or joint proof remains one task with ordered internal steps, and that repeated context/verification is not substituted for cohesive ownership.",
    ),
    generatedConformanceQuestion(
      r3ConcurrencyQuestionKeys.returnNotRepair,
      "On any concurrency defect, return to PLAN for decomposition/reasoning defects or DESIGN for unresolved semantic ownership/effect-boundary defects, with the exact defective layer; R3 must never repair the PLAN or DESIGN artifact in place.",
    ),
  ],
};

export const stagePrompt = async (
  workItem: WorkItem,
  stage: PreSignoffStage,
  context: ResolvedContext,
  currentStageDrafts: readonly ArtifactRef[],
  referenceRoots: readonly string[],
  causalFeedback: readonly RunEvent[] = [],
  completionArtifacts: readonly ArtifactRef[] = currentStageDrafts,
  decisionEvidence: readonly RunEvent[] = [],
  adoptedDecisionArtifacts: readonly ArtifactRef[] = [],
  stateRoot?: string,
  method: InstructionMethod | null = null,
  admittedProposals: readonly AdmittedProposalTuple[] = [],
): Promise<string> => {
  const manifest = await loadValidatedProjectManifest(workItem.repositoryRoot);
  const expectedOutputPath = workItemDocumentPath(
    manifest.workItems.root,
    workItem.id,
    stage,
  );
  // Current output material can be unchanged from an earlier adoption.
  // Render exact bound bytes as well as changed drafts; IDs alone cannot
  // support the owning-stage decision-coverage question.
  const reviewArtifacts = [...new Map(
    [...currentStageDrafts, ...completionArtifacts].map((artifact) => [artifact.id, artifact] as const),
  ).values()];
  const completionBindings = completionArtifacts.map((artifact) => ({
    id: artifact.id,
    repositoryPath: artifact.repositoryPath,
    role: artifact.role,
    sha256: artifact.sha256,
  }));
  const prompt = [
    `Order lifecycle stage: ${stage}`,
    stageDecisionText[stage],
    `Canonical output path for this stage: ${expectedOutputPath}. Any ARTIFACT_PROPOSAL_CREATED for role ${stage} must target exactly this path.`,
    admittedProposals.length === 0
      ? "Admitted artifact proposal tuples: none are currently resolvable; do not emit ARTIFACT_PROPOSAL_CREATED."
      : [
          "Admitted artifact proposal tuples (exact role, layer, target and current base hash or absence; a null layer is distinct from an empty-file hash):",
          ...admittedProposals.map((tuple) => "- " + canonicalJson(tuple)),
          "An ARTIFACT_PROPOSAL_CREATED must match one tuple exactly in every field. A valid-shaped but different role, layer, target or base is inadmissible and is not a format-repair opportunity. Every tuple is re-resolved immediately before adoption; late drift refuses.",
        ].join("\n"),
    `WorkItem: ${canonicalJson(workItem)}`,
    [
      "Resolved project authority projection:",
      "Only each precedence list is semantic same-layer precedence; remaining source ordering is deterministic processing order only.",
      canonicalJson(context.authority),
    ].join("\n"),
    stage === "R1" || stage === "R2"
      ? `Canonical WorkItem source Markdown:\n${context.source.markdown}`
      : "",
    `Canonical stage template:\n${stageTemplateForSchema(workItem.schemaId, stage) ?? "(no later stage is authorized for this WorkItem schema)"}`,
    stage === "R1"
      ? `Allowed successful R1 completion outcomes for schema ${workItem.schemaId}: ${allowedR1CompletionsForSchema(workItem.schemaId).join(", ")}`
      : "",
    signedTaskBlockPromptContract(stage, workItem.schemaId),
    [
      "Stage conformance questions:",
      ...stageConformanceQuestions[stage].map((question) => "- " + question),
      "- For every selected input, identify the exact input/request identity and explain its disposition in the final-message rationale accompanying completion. Distinguish nonmaterial explanatory feedback, material intent already represented in the exact current canonical source or adopted authority (cite current path/hash), and explicit supersession using current durable authority. A new attempt, unrelated adoption or prior chat answer alone is not coverage. Do not complete while material coverage is absent; seek governed correction or clarification.",
      ...(workItem.schemaId.endsWith("-v2") ? [
        "- Does the exact pinned first-line authority declaration include every materially governing ref, encoded canonically, plus all required refs? Structured R2/PLAN references are also governing inputs. Never rely on prose mentions.",
        "- If a newly declared governing input was absent from the producing Run's context, do not claim conformance until a fresh productive turn resolves that input.",
      ] : []),
    ].join("\n"),
    reviewArtifacts.length === 0
      ? [
          "Completion is not yet admissible: no current stage output ArtifactRef exists.",
          "Create/propose and have the canonical stage artifact adopted before emitting STAGE_COMPLETED.",
        ].join("\n")
      : [
          "Current stage draft for review (own-stage output, not higher authority):",
          await renderArtifacts(workItem, reviewArtifacts, stateRoot),
          "Coordinator-owned completion bindings: " + canonicalJson(completionBindings),
          completionBindings.length === 0
            ? "Completion is not yet admissible: no exact current completion binding exists."
            : "If and only if the stage is conformant, STAGE_COMPLETED.artifactRefIds must contain exactly one id from the binding above for the canonical output path.",
        ].join("\n"),
    causalFeedback.length === 0 && decisionEvidence.length === 0 ? "" : [
      renderStageFeedbackEvidence(causalFeedback, decisionEvidence),
      "Historical adoption identities do not prove current bytes or semantic coverage.",
      "Exact historical adopted ArtifactRefs:",
      canonicalJson(adoptedDecisionArtifacts),
      "Current canonical material identities for coverage:",
      canonicalJson([...context.artifacts, ...reviewArtifacts]),
      stage === "R1" || stage === "R2" ? "" :
        "Current canonical WorkItem source for decision coverage (evidence only, not additional stage authority):\n" + context.source.markdown,
      "Use the current source and artifact bytes below/above to evaluate coverage, including explicit canonical Save followed by a fresh Run. INFORMATION/EVIDENCE replies are not durable decisions.",
    ].join("\n"),
    stage === "R3" && context.upstreamConformance !== undefined
      ? [
          "Compact admitted upstream conformance/input projection (review evidence, not new authority):",
          canonicalJson(context.upstreamConformance),
          "Review/adopt only the current R3 output. A material upstream deficiency returns to its owning stage; do not rewrite upstream output here.",
        ].join("\n")
      : "",
    referenceRoots.length === 0
      ? ""
      : [
          "Configured external reference roots (read-only, non-authoritative):",
          ...referenceRoots,
          "These locations may be inspected only as evidence. They are not project authority unless adopted through the governed artifact/authority flow.",
        ].join("\n"),
    "Resolved canonical sources:",
    await renderArtifacts(workItem, context.promptArtifacts ?? context.artifacts, stateRoot),
  ].filter((value) => value.length > 0).join("\n\n");
  return method === null
    ? prompt
    : `${prompt}\n\n${renderInstructionMethod(method)}`;
};

// Deterministic task-definition failures are the only readiness failures that
// may select an earlier owner. The canonical core owner marks them; no stage
// message/ZodError heuristic is permitted for operational resolution failures.

type ConformanceOwnerFailure = Readonly<{
  owner: PreSignoffStage;
  defectiveLayer: AuthorityLayer | null;
  summary: string;
}>;

const persistStageCompletionBatch = async (
  runtime: CoordinatorRuntime,
  run: Run,
  payloads: readonly RunEventPayload[],
  completionPayload: Extract<RunEventPayload, { tag: "STAGE_COMPLETED" }>,
  offeredArtifacts: readonly ArtifactRef[],
  assertOwner: () => void,
  confirmTurn: () => readonly EvidenceRef[],
  historicalDecisionEvidence: readonly RunEvent[] = [],
): Promise<Readonly<{ run: Run; persisted: readonly RunEvent[] }>> => {
  const completion = completionPayload.completion;
  if (!isPreSignoffStage(run.stage) || completion.stage !== run.stage) {
    throw new TypeError("stage completion does not match Run stage");
  }

  const workItem = getWorkItem(runtime, run.workItemId);
  const manifest = await loadValidatedProjectManifest(workItem.repositoryRoot);
  const expectedOutputPath = workItemDocumentPath(
    manifest.workItems.root,
    workItem.id,
    run.stage,
  );
  const outputArtifacts = completionPayload.artifactRefIds.map((id) =>
    getArtifact(runtime, id)
  );
  const offeredById = new Map(offeredArtifacts.map((artifact) => [artifact.id, artifact]));
  const outputEvaluation = evaluateStageConformance(
    run.stage,
    workItem.id,
    expectedOutputPath,
    outputArtifacts,
  );
  let outputConformanceFailure =
    outputEvaluation.tag === "FAIL" ? outputEvaluation.summary : null;
  let conformanceOwnerFailure: ConformanceOwnerFailure | null = null;
  if (
    outputConformanceFailure === null &&
    (outputArtifacts.length !== 1 || !outputArtifacts.every((artifact) => {
      const offered = offeredById.get(artifact.id);
      return offered !== undefined && canonicalJson(offered) === canonicalJson(artifact);
    }))
  ) {
    outputConformanceFailure =
      "stage completion must bind exactly one current offered output identity";
  }
  let producingOutput: ArtifactRef | null = null;
  if (outputEvaluation.tag === "PASS") {
    const bytes = readWorkingTreeFile(
      workItem.repositoryRoot,
      outputEvaluation.output.repositoryPath,
    );
    if (sha256(bytes) !== outputEvaluation.output.sha256) {
      outputConformanceFailure = "stage completion references stale output bytes";
    } else {
      try {
        const markdown = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        validateStageDocumentStructure(
          workItem.schemaId,
          run.stage,
          markdown,
        );
        for (const authorityRef of authorityDispositionOwnerRefs(
          workItem.schemaId,
          run.stage,
          markdown,
        )) {
          const ownerPath = manifest.refs[authorityRef];
          if (ownerPath === undefined) {
            throw new TypeError(
              `functional authority disposition references unresolved owner: ${authorityRef}`,
            );
          }
          if (
            !manifest.authority.p3.some((pattern) =>
              repositoryPatternMatches(pattern, ownerPath)
            )
          ) {
            throw new TypeError(
              `functional authority disposition owner is not canonical P3 authority: ${authorityRef}`,
            );
          }
        }
        producingOutput = outputEvaluation.output;
      } catch (error) {
        outputConformanceFailure =
          error instanceof Error ? error.message : String(error);
      }
    }
  }

  let current: Awaited<ReturnType<typeof resolveStageContextState>>;
  try {
    current = await resolveStageContextState(runtime, workItem, run.stage, true, producingOutput);
  } catch (error) {
    if (!workItem.schemaId.endsWith("-v2") || producingOutput === null) throw error;
    outputConformanceFailure = error instanceof Error ? error.message : String(error);
    current = await resolveStageContextState(runtime, workItem, run.stage, true, null);
  }
  // Earliest feasible PLAN proof: prove task-block grammar plus mechanically
  // resolvable signed refs, gates, concerns, changeSurface and dependencies
  // against the exact adopted PLAN and the currently available material. A
  // future R3 artifact is not required here; R3 still re-proves the full closure.
  if (outputConformanceFailure === null && run.stage === "PLAN" && producingOutput !== null) {
    try {
      const planBytes = readWorkingTreeFile(
        workItem.repositoryRoot,
        producingOutput.repositoryPath,
      );
      if (sha256(planBytes) !== producingOutput.sha256) {
        throw new TypeError("PLAN task-definition proof references stale PLAN bytes");
      }
      // Existing canonical parser owner: one grammar/task-block meaning, shared
      // with authority.ts; no stage-local parser or schema policy.
      parseSignedTaskBlockFromPlan(planBytes);
      await validateTaskDefinitions(
        workItem,
        manifest,
        [...current.context.artifacts, ...outputArtifacts],
        planBytes,
      );
    } catch (error) {
      const summary = error instanceof Error ? error.message : String(error);
      if (isDeterministicTaskBlockFailure(error)) {
        conformanceOwnerFailure = Object.freeze({
          owner: "PLAN",
          defectiveLayer: "P7",
          summary: `adopted PLAN has a proved deterministic task-definition defect: ${summary}`,
        });
      } else {
        outputConformanceFailure = summary;
      }
    }
  }
  const staleReturnTo = current.staleStage ??
    (current.context.contextHash !== run.contextHash &&
      (!workItem.schemaId.endsWith("-v2") || outputConformanceFailure === null)
      ? run.stage : null);

  if (outputConformanceFailure === null && run.stage === "R3" &&
      completion.outcome === "READY_FOR_SIGNOFF") {
    try {
      const plans = current.context.artifacts.filter(
        (artifact) =>
          artifact.workItemId === workItem.id &&
          artifact.role === "PLAN",
      );
      if (plans.length !== 1 || plans[0] === undefined) {
        throw new TypeError(
          "R3 READY_FOR_SIGNOFF requires exactly one current PLAN artifact",
        );
      }
      const planBytes = readWorkingTreeFile(
        workItem.repositoryRoot,
        plans[0].repositoryPath,
      );
      if (sha256(planBytes) !== plans[0].sha256) {
        throw new TypeError(
          "R3 READY_FOR_SIGNOFF references stale PLAN bytes",
        );
      }
      // Same authoritative parser as PLAN completion and authority.ts; R3 may
      // only judge the exact adopted task block, never create a second one.
      parseSignedTaskBlockFromPlan(planBytes);
      await validateTaskDefinitions(
        workItem,
        manifest,
        [...current.context.artifacts, ...outputArtifacts],
        planBytes,
      );
    } catch (error) {
      const summary = error instanceof Error ? error.message : String(error);
      if (isDeterministicTaskBlockFailure(error)) {
        // Positive proof of an adopted upstream defect. Return to its owner with
        // the exact failed predicate; never repair the PLAN or invent an R3 verdict.
        conformanceOwnerFailure = Object.freeze({
          owner: "PLAN",
          defectiveLayer: "P7",
          summary: `adopted PLAN has a proved deterministic task-definition defect: ${summary}`,
        });
      } else {
        // Missing/stale PLAN bytes or unresolved context are operational
        // prerequisites, not evidence of an upstream defect or a defective R3
        // output. Fail closed without a synthetic owner return.
        throw productiveInvocationFailure("PRECONDITION_FAILED", error);
      }
    }
  }

  const allowedR1Completions =
    completion.stage === "R1"
      ? allowedR1CompletionsForSchema(workItem.schemaId)
      : null;
  const invalidR1Outcome =
    completion.stage === "R1" &&
    (
      allowedR1Completions === null ||
      !allowedR1Completions.includes(completion.outcome)
    );

  const currentBeforeSettlement = getRun(runtime, run.id);
  if (currentBeforeSettlement.status === "CANCELLED") return {run:currentBeforeSettlement,persisted:[]};
  assertOwner();
  const currentMaterial = await stageSessionMaterialIsCurrent(runtime, workItem, currentBeforeSettlement, current.context);
  if (!currentMaterial && staleReturnTo === null && outputConformanceFailure === null) {
    throw productiveInvocationFailure("PRECONDITION_FAILED", new TypeError("stage material changed before conformance settlement"));
  }
  const sourceCurrentBeforeSettlementBytes = readWorkingTreeFileIfPresent(
    workItem.repositoryRoot,
    workItem.sourcePath,
  );
  const sourceCurrentBeforeSettlement = sha256(sourceCurrentBeforeSettlementBytes ?? new Uint8Array()) ===
    workItem.sourceSha256;
  const sourceReturnTo = sourceCurrentBeforeSettlement ? null : "R1";
  return withTransaction(runtime.database, () => {
    const currentRun = getRun(runtime, run.id);
    if (currentRun.status === "CANCELLED") {
      return { run: currentRun, persisted: [] };
    }
    if (currentRun.status !== "RUNNING") {
      throw new TypeError(
        `STAGE Run cannot accept provider result from status ${currentRun.status}`,
      );
    }
    assertOwner();

    const currentWorkItem = getWorkItem(runtime, run.workItemId);
    if (currentWorkItem.stage !== workItem.stage || currentWorkItem.status !== "ACTIVE" ||
        currentRun.contextHash !== run.contextHash) {
      throw new TypeError("stage completion owner changed during the productive turn");
    }
    const sourceCurrentAtSettlementBytes = readWorkingTreeFileIfPresent(
      currentWorkItem.repositoryRoot,
      currentWorkItem.sourcePath,
    );
    const sourceCurrentAtSettlement = sha256(sourceCurrentAtSettlementBytes ?? new Uint8Array()) ===
      currentWorkItem.sourceSha256;
    const settlementReturnTo = sourceCurrentAtSettlement
      ? (sourceReturnTo ?? staleReturnTo)
      : "R1";
    if (outputConformanceFailure === null && producingOutput !== null) {
      const currentBindings = currentStageCompletionArtifacts(runtime, currentWorkItem, completion.stage);
      const currentBinding = currentBindings.find((artifact) => artifact.id === producingOutput!.id);
      if (currentBinding === undefined ||
          canonicalJson(currentBinding) !== canonicalJson(producingOutput) ||
          sha256(readWorkingTreeFile(currentWorkItem.repositoryRoot, producingOutput.repositoryPath)) !== producingOutput.sha256) {
        outputConformanceFailure = "stage completion binding changed after the productive prompt";
      }
    }
    const completionEvidence = [...new Map(
      [...confirmTurn(), ...payloads.flatMap(evidenceRefsInPayload)]
        .map(ref => [ref.relativePath + "\0" + ref.sha256, ref] as const),
    ).values()];
    assertOwner();
    const persisted = persistProviderEvents(runtime, currentRun, payloads);
    if (!durableDecisionCompletionIsAdmitted(
      currentRun,
      listRunEvents(runtime, currentRun.id),
      historicalDecisionEvidence,
    )) {
      throw new TypeError(
        "STAGE completion lacks rationale for the exact selected decision input",
      );
    }

    if (settlementReturnTo !== null) {
      const transition = transitionWorkItem(currentWorkItem, {
        tag: "LIFECYCLE_ARTIFACT_CHANGED",
        owner: settlementReturnTo,
      });
      appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_FAILED",
        stage: run.stage,
        defectiveLayer: null,
        summary:
          current.staleStage === null
            ? "stage context changed before promotion"
            : `upstream conformance is missing or stale: ${current.staleStage}`,
        evidence: [],
      });
      updateWorkItemLifecycle(runtime.database, run.workItemId, transition);
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    if (conformanceOwnerFailure !== null) {
      const transition = transitionWorkItem(currentWorkItem, {
        tag: "LIFECYCLE_ARTIFACT_CHANGED",
        owner: conformanceOwnerFailure.owner,
      });
      appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_FAILED",
        stage: run.stage,
        defectiveLayer: conformanceOwnerFailure.defectiveLayer,
        summary: conformanceOwnerFailure.summary,
        evidence: completionEvidence,
      });
      updateWorkItemLifecycle(runtime.database, workItem.id, transition);
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    if (outputConformanceFailure !== null) {
      const transition = transitionWorkItem(currentWorkItem, {
        tag: "LIFECYCLE_ARTIFACT_CHANGED",
        owner: completion.stage,
      });
      appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_FAILED",
        stage: run.stage,
        defectiveLayer: null,
        summary: outputConformanceFailure,
        evidence: [],
      });
      updateWorkItemLifecycle(runtime.database, workItem.id, transition);
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    if (invalidR1Outcome) {
      const transition = transitionWorkItem(currentWorkItem, {
        tag: "LIFECYCLE_ARTIFACT_CHANGED",
        owner: "R1",
      });
      appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_FAILED",
        stage: "R1",
        defectiveLayer: null,
        summary:
          `R1 outcome ${completion.outcome} is invalid for schema ${workItem.schemaId}`,
        evidence: [],
      });
      updateWorkItemLifecycle(runtime.database, workItem.id, transition);
      return {
        persisted,
        run: updateRun(runtime, run.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    const transition = transitionWorkItem(
      currentWorkItem,
      { tag: "STAGE_COMPLETED", completion },
      allowedR1Completions,
    );
    for (const output of outputArtifacts) {
      for (const dependency of current.context.artifacts) {
        if (output.id === dependency.id) continue;
        storeArtifactDependency(
          runtime.database,
          output.id,
          dependency.id,
        );
      }
    }
    appendRunEvent(runtime, run.id, {
      tag: "CONFORMANCE_PASSED",
      stage: run.stage,
      outputArtifactRefIds: outputArtifacts.map((artifact) => artifact.id),
      contextHash: current.context.contextHash,
      evidence: completionEvidence,
    });
    updateWorkItemLifecycle(runtime.database, workItem.id, transition);
    return {
      persisted,
      run: updateRun(runtime, run.id, {
        status: "COMPLETED",
        endedAt: nowIsoDateTime(),
      }),
    };
  });
};

const persistAndReactStageBatch = async (
  runtime: CoordinatorRuntime,
  run: Run,
  payloads: readonly RunEventPayload[],
  offeredArtifacts: readonly ArtifactRef[],
  assertOwner: () => void,
  confirmTurn: () => readonly EvidenceRef[],
  historicalDecisionEvidence: readonly RunEvent[] = [],
): Promise<Readonly<{ run: Run; persisted: readonly RunEvent[] }>> => {
  const currentRun = getRun(runtime, run.id);
  if (currentRun.status === "CANCELLED") {
    return { run: currentRun, persisted: [] };
  }
  if (!isPreSignoffStage(currentRun.stage)) {
    throw new TypeError("STAGE proposal admission requires a pre-signoff stage");
  }
  const currentStage = currentRun.stage;
  const currentWorkItem = getWorkItem(runtime, currentRun.workItemId);
  const [, currentAuthority] = await resolveCurrentStageAuthority(
    currentWorkItem,
    currentStage,
  );
  const project = await loadValidatedProjectManifest(
    currentWorkItem.repositoryRoot,
  );
  const tuples = await admittedProposalTuples(
    currentWorkItem, currentStage, currentAuthority, project,
  );
  validateStageProviderTurn(
    currentRun,
    listRunEvents(runtime, currentRun.id),
    payloads,
    (proposal) =>
      permanentAuthorityProposalIsAdmitted(
        currentStage,
        proposal,
        currentAuthority,
      ),
    historicalDecisionEvidence,
    tuples,
  );
  const proposals = payloads.filter(
    (
      payload,
    ): payload is Extract<
      RunEventPayload,
      { tag: "ARTIFACT_PROPOSAL_CREATED" }
    > => payload.tag === "ARTIFACT_PROPOSAL_CREATED",
  );
  if (proposals.length > 0) {
    for (const proposal of proposals) {
      await verifyStageProposalApplicability(
        currentWorkItem,
        currentStage,
        currentAuthority,
        project,
        proposal,
        tuples,
      );
    }
  }
  const completion = payloads.find(
    (payload): payload is Extract<
      RunEventPayload,
      { tag: "STAGE_COMPLETED" }
    > => payload.tag === "STAGE_COMPLETED",
  );
  if (completion !== undefined) {
    return persistStageCompletionBatch(
      runtime,
      currentRun,
      payloads,
      completion,
      offeredArtifacts,
      assertOwner,
      confirmTurn,
      historicalDecisionEvidence,
    );
  }

  return withTransaction(runtime.database, () => {
    const recheckedRun = getRun(runtime, currentRun.id);
    if (recheckedRun.status === "CANCELLED") {
      return { run: recheckedRun, persisted: [] };
    }
    if (recheckedRun.status !== "RUNNING") {
      throw new TypeError(
        `STAGE Run cannot accept provider result from status ${recheckedRun.status}`,
      );
    }

    assertOwner();
    confirmTurn();
    const persisted = persistProviderEvents(runtime, recheckedRun, payloads);
    const requested = persisted.findLast(
      (event) => event.event.tag === "HUMAN_INPUT_REQUESTED",
    );
    if (requested !== undefined) {
      return {
        persisted,
        run: updateRun(runtime, recheckedRun.id, {
          status: "WAITING_FOR_INPUT",
        }),
      };
    }

    const blocked = persisted.findLast(
      (event) => event.event.tag === "STAGE_BLOCKED",
    );
    if (blocked !== undefined) {
      const workItem = getWorkItem(runtime, recheckedRun.workItemId);
      const transition = transitionWorkItem(workItem, {
        tag: "BLOCK_CURRENT_OWNER",
      });
      updateWorkItemLifecycle(
        runtime.database,
        recheckedRun.workItemId,
        transition,
      );
      return {
        persisted,
        run: updateRun(runtime, recheckedRun.id, {
          status: "BLOCKED",
          endedAt: nowIsoDateTime(),
        }),
      };
    }

    return { persisted, run: getRun(runtime, recheckedRun.id) };
  });
};

/** Recover an unbound historical stage only through its exact still-live session or durable evidence. */
const retainedStageModel = async (
  runtime: CoordinatorRuntime,
  run: Run,
  key: Readonly<{kind: ReturnType<typeof workItemKindForSchema>; stage: PreSignoffStage; role: "STAGE"; qa: false}>,
) => {
  if (!hasInstructionBinding(runtime, run)) return null;
  const method = resolveBoundInstructionMethod(runtime, run, null, key);
  const active = runtime.activeProviders.get(run.id);
  if (method.model !== undefined || active === undefined) {
    return resolveRetainedModelForRun(runtime, run, null, key);
  }
  const current = getRun(runtime, run.id);
  if (current.providerSessionId !== active.sessionId || runtime.activeProviderDrains.has(run.id)) {
    throw new TypeError("legacy stage session no longer belongs to the Run");
  }
  const observed = await readAdmittedSessionModel(active.server, active.sessionId, active.cancellation.signal);
  if (runtime.activeProviders.get(run.id) !== active || runtime.activeProviderDrains.has(run.id) ||
      getRun(runtime, run.id).providerSessionId !== active.sessionId) {
    throw new TypeError("legacy stage session retired during readback");
  }
  return resolveRetainedModelForRun(runtime, run, null, key, observed);
};

export const runStageTurn = async (
  runtime: CoordinatorRuntime,
  run: Run,
  triggeringEventId: RunEventId,
  context: ResolvedContext,
): Promise<Run> => {
  if (!isPreSignoffStage(run.stage)) {
    throw new TypeError("STAGE Run must use a pre-signoff lifecycle stage");
  }
  const runStage = run.stage;
  const initialCancellation = cancelledStageRun(runtime, run.id);
  if (initialCancellation !== null) return initialCancellation;

  let diagnosticEvidence: readonly EvidenceRef[] = [];
  try {
    const workItem = getWorkItem(runtime, run.workItemId);
    let active = runtime.activeProviders.get(run.id);
    const key = {kind:workItemKindForSchema(workItem.schemaId),stage:runStage,role:"STAGE" as const,qa:false as const};
    let retainedModel: Awaited<ReturnType<typeof retainedStageModel>>;
    try { retainedModel = await retainedStageModel(runtime, run, key); }
    catch (error) { throw productiveInvocationFailure("PRECONDITION_FAILED", error); }
    if (retainedModel === null) {
      throw productiveInvocationFailure("PRECONDITION_FAILED", new TypeError("a proved retained model is required for productive stage work"));
    }
    if (active === undefined) {
      const configuredModel = retainedModel.model;
      let workspace: string;
      let currentProjectDeltaSha256: Sha256;
      try {
        workspace = freshStageWorkspacePath(runtime.stateRoot,run.id);
        currentProjectDeltaSha256 = await materializeStageInspectionWorkspace(
          workItem.repositoryRoot,
          workspace,
          run.baselineCommit,
        );
      } catch (error) {
        throw productiveInvocationFailure("PRECONDITION_FAILED", error);
      }
      const beforeAdmissionCancellation = cancelledStageRun(runtime, run.id);
      if (beforeAdmissionCancellation !== null) return beforeAdmissionCancellation;
      const admission = await admitProductiveOpenCode(
        runtime.stateRoot,
        workspace,
        configuredModel,
        runtime.environment,
        "STAGE",
        null,
        context.artifacts,
        runtime.config.referenceRoots,
        [],
        retainedModel,
      );
      const current = getRun(runtime, run.id);
      const owner = getWorkItem(runtime, workItem.id);
      if (runtime.schedulerStopped || current.status !== "RUNNING" || owner.stage !== runStage ||
          owner.status !== "ACTIVE" || runtime.activeProviders.has(run.id) ||
          runtime.activeProviderDrains.has(run.id)) {
        try { await stopOpenCodeServer(admission.server); }
        catch (error) { throw latchRuntimeInfrastructureFault(runtime, error); }
        if (current.status === "CANCELLED") return current;
        throw productiveInvocationFailure("PRECONDITION_FAILED", new TypeError("stage admission retired before session publication"));
      }
      active = {
        server: admission.server,
        sessionId: admission.sessionId,
        trustedAccountId: admission.trustedAccountId,
        stageMaterialIdentity: stageMaterialIdentity(run, currentProjectDeltaSha256),
        cancellation: new AbortController(),
      };
      runtime.activeProviders.set(run.id, active);
      updateRun(runtime, run.id, { providerSessionId: admission.sessionId });
    } else {
      let sourceHead: Run["baselineCommit"];
      let currentProjectDeltaSha256: Sha256;
      try {
        sourceHead=await resolveHeadCommit(workItem.repositoryRoot);
        currentProjectDeltaSha256=(await captureCandidate(workItem.repositoryRoot)).patchSha256;
      } catch(error) {
        throw productiveInvocationFailure("PRECONDITION_FAILED",error);
      }
      if (sourceHead !== run.baselineCommit) {
        await stopActiveProvider(runtime, run.id);
        return failRunForProductiveInvocation(
          runtime,
          run.id,
          "PRECONDITION_FAILED",
          new TypeError(
            "STAGE source HEAD no longer equals the Run baseline; retry after re-resolution",
          ),
        );
      }
      const currentIdentity = stageMaterialIdentity(run, currentProjectDeltaSha256);
      if (active.stageMaterialIdentity !== currentIdentity) {
        await stopActiveProvider(runtime, run.id);
        return failRunForProductiveInvocation(
          runtime,
          run.id,
          "PRECONDITION_FAILED",
          new TypeError(
            "STAGE repository/context material changed during the active session; retry after re-resolution",
          ),
        );
      }
    }

    const latestContext=await resolveStageContextState(runtime,workItem,runStage,false);
    if(latestContext.staleStage!==null||latestContext.context.contextHash!==run.contextHash||
        canonicalJson(latestContext.context.upstreamConformance ?? []) !== canonicalJson(context.upstreamConformance ?? [])){
      await stopActiveProvider(runtime,run.id);
      return failRunForProductiveInvocation(runtime,run.id,"PRECONDITION_FAILED",
        new TypeError("STAGE context changed before the productive prompt; retry after re-resolution"));
    }
    const [causalFeedback, decisionEvidence] = stageDecisionEvidence(runtime, run, triggeringEventId);
    const adoptedDecisionArtifacts = causalFeedback.flatMap((event) => {
      const payload = event.event;
      return payload.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && payload.adoptedArtifactRefId !== null
        ? [getArtifact(runtime, payload.adoptedArtifactRefId)] : [];
    });
    const drafts = await currentStageDraftArtifacts(runtime, workItem, run.stage);
    const offeredArtifacts = currentStageCompletionArtifacts(runtime, workItem, run.stage);
    const promptProject = await loadValidatedProjectManifest(workItem.repositoryRoot);
    const promptTuples = await admittedProposalTuples(
      workItem, runStage, context.authority, promptProject,
      [...drafts, ...offeredArtifacts, ...context.artifacts],
    );
    const stageProjectionOptions: RunEventPayloadJsonSchemaOptions = {
      stageBlockedOwningStage: runStage,
      admittedProposalTuples: promptTuples,
      stageCompletion: {
        stage: runStage,
        outcomes: stageCompletionOutcomes(runStage, workItem.schemaId),
        offeredArtifactRefIds: offeredArtifacts.map((artifact) => artifact.id),
      },
      // A pre-signoff STAGE Run owns no signed ExecutionTask gates; no gate
      // checkpoint branch is admitted in its productive/repair projection.
      admittedGateIds: [],
      admittedEvidenceRefs: offeredProviderEvidence(runtime, run, [...causalFeedback, ...decisionEvidence]),
    };
    // One projection for the prompt contract, the productive/repair parser and
    // the confirmed-byte reconstruction. Lane A owns the canonical projection;
    // the daemon supplies the exact admitted tuples and stage owner.
    const projection: ProviderOutputProjection = providerOutputProjectionForRole(
      "STAGE", stageProjectionOptions,
    );
    const prompt = await stagePrompt(
      workItem, run.stage, context, drafts, runtime.config.referenceRoots,
      causalFeedback, offeredArtifacts, decisionEvidence, adoptedDecisionArtifacts, runtime.stateRoot,
      resolveBoundInstructionMethod(runtime, run, null, key), promptTuples,
    );
    const binding = instructionBindingEvidenceForRun(runtime, run);
    if (binding === null) throw new TypeError("productive stage requires exact instruction binding");
    const activeOwner = active;
    const assertOwner = (): void => {
      const current = getRun(runtime, run.id);
      const owner = getWorkItem(runtime, workItem.id);
      if (runtime.schedulerStopped || current.status !== "RUNNING" ||
          owner.stage !== runStage || owner.status !== "ACTIVE" ||
          current.providerSessionId !== activeOwner.sessionId ||
          runtime.activeProviders.get(run.id) !== activeOwner || runtime.activeProviderDrains.has(run.id)) {
        throw new TypeError("stage transport owner retired");
      }
    };
    const confirmTurn = (): readonly EvidenceRef[] => {
      assertOwner();
      if (canonicalJson(stageDecisionEvidence(runtime, run, triggeringEventId)) !==
          canonicalJson([causalFeedback, decisionEvidence])) {
        throw new TypeError("stage feedback changed after productive prompt assembly");
      }
      return confirmProviderResultEvidence(runtime, run, events, () => readConfirmedProviderTurnEvidence(
        runtime, run, null, triggeringEventId, binding, retainedModel, prompt,
        projection,
      ));
    };
    const events = await runOpenCodeTurn(
      active.server,
      active.sessionId,
      run,
      triggeringEventId,
      "STAGE",
      null,
      runtime.config.referenceRoots,
      prompt,
      retainedModel,
      (record, stderr) => {
        diagnosticEvidence = recordProviderDiagnostics(
          runtime,
          run.id,
          record,
          stderr,
        );
      },
      createAgentActivityRecorder(runtime, run.id),
      createInvocationEvidenceSink(runtime, run, null, triggeringEventId, binding, retainedModel),
      assertOwner,
      active.cancellation.signal,
      projection,
    );
    const cancelled = cancelledStageRun(runtime, run.id);
    if (cancelled !== null) return cancelled;
    assertOwner();
    const [, currentAuthority] = await resolveCurrentStageAuthority(
      workItem,
      runStage,
    );
    const cancelledAfterAuthority = cancelledStageRun(runtime, run.id);
    if (cancelledAfterAuthority !== null) return cancelledAfterAuthority;
    assertOwner();
    const admittedProject = await loadValidatedProjectManifest(
      workItem.repositoryRoot,
    );
    const admittedTuples = await admittedProposalTuples(
      workItem, runStage, currentAuthority, admittedProject,
    );
    const rejection = stageProviderBatchRejectionCode(
      getRun(runtime, run.id),
      listRunEvents(runtime, run.id),
      events,
      (proposal) =>
        permanentAuthorityProposalIsAdmitted(
          runStage, proposal, currentAuthority,
        ),
      admittedTuples,
    );
    if (rejection !== null) {
      const admissionEvidence = recordStageProviderBatchAdmissionDiagnostic(
        runtime,
        run.id,
        triggeringEventId,
        rejection,
        events,
      );
      await stopActiveProvider(runtime, run.id);
      return failRunForProvider(
        runtime,
        run.id,
        new TypeError("Agent result could not be accepted"),
        [...diagnosticEvidence, ...admissionEvidence],
      );
    }
    confirmTurn();
    const reaction = await persistAndReactStageBatch(
      runtime,
      run,
      events,
      offeredArtifacts,
      assertOwner,
      confirmTurn,
      [...causalFeedback, ...decisionEvidence].filter((event) => event.runId !== run.id),
    );
    const reacted = reaction.run;
    if (!activeRunStatuses.has(reacted.status)) {
      await stopActiveProvider(runtime, run.id);
    }
    return reacted;
  } catch (error) {
    await stopActiveProvider(runtime, run.id);
    rethrowUnprovedInfrastructureFailure(runtime, error);
    const classification = productiveInvocationFailureClassification(error);
    return classification === null
      ? failRunForProvider(runtime, run.id, error, diagnosticEvidence)
      : failRunForProductiveInvocation(
          runtime,
          run.id,
          classification,
          error,
          diagnosticEvidence,
        );
  }
};

const scheduleStageTurn = (
  runtime: CoordinatorRuntime,
  run: Run,
  triggeringEventId: RunEventId,
  context: ResolvedContext,
): void => {
  const task = runStageTurn(runtime, run, triggeringEventId, context);
  runtime.stageTurnTasks.set(run.id, task);
  void task.then(
    () => {
      runtime.stageTurnTasks.delete(run.id);
    },
    (error: unknown) => {
      try {
        rethrowUnprovedInfrastructureFailure(runtime, error);
        if (runtime.activeProviders.has(run.id) || runtime.activeProviderDrains.has(run.id))
          throw latchRuntimeInfrastructureFault(runtime, error);
        const current = getRun(runtime, run.id);
        if (activeRunStatuses.has(current.status)) {
          failRunForProvider(runtime, run.id, error);
        }
        runtime.stageTurnTasks.delete(run.id);
      } catch (cleanupError) {
        latchRuntimeInfrastructureFault(runtime, cleanupError);
        console.error("Order could not finalize an unhandled stage turn failure", cleanupError);
      }
    },
  );
};

type StageStartPredecessorContext = Readonly<{
  runtime: CoordinatorRuntime;
  workItemId: WorkItemId;
  targetStage: PreSignoffStage;
  linked: boolean;
  expectedAdoptedArtifactRefId: ArtifactRefId | null;
}>;

const assertLatestStagePredecessor = (
  context: StageStartPredecessorContext,
  candidate: Run,
): void => {
  const latestStageRun = latestCurrentStageRun({id: context.workItemId, stage: context.targetStage}, listRuns(context.runtime, context.workItemId));
  if (
    candidate.workItemId !== context.workItemId ||
    candidate.role !== "STAGE" ||
    candidate.stage !== context.targetStage ||
    latestStageRun?.id !== candidate.id
  ) {
    throw new TypeError("stage Start predecessor is not the latest exact Run");
  }
};

const assertPredecessorIsSettled = (
  context: StageStartPredecessorContext,
  candidate: Run,
): void => {
  if (
    context.runtime.stageTurnTasks.has(candidate.id) ||
    (context.runtime.activeProviders.has(candidate.id) &&
      !(context.linked && activeRunStatuses.has(candidate.status))) ||
    context.runtime.activeProviderDrains.has(candidate.id)
  ) {
    throw new TypeError("stage Start predecessor still owns active or draining work");
  }
};

const assertPredecessorInteraction = (
  context: StageStartPredecessorContext,
  candidate: Run,
  events: readonly RunEvent[],
): void => {
  if (!stagePredecessorInteractionIsAdmitted(candidate, stageRunInteraction(candidate, events), context.linked))
    throw new TypeError(context.linked ? "stage Continue requires a settled OPEN or REQUIRED_INPUT predecessor"
      : "terminal stage Start requires a settled terminal predecessor");
};

const assertPredecessorHasNoProposalAttention = (events: readonly RunEvent[]): void => {
  if (deriveProposalDecision(events).tag !== "NONE") {
    throw new TypeError("stage Start predecessor retains unresolved proposal attention");
  }
};

const assertExpectedAdoptedArtifact = (
  context: StageStartPredecessorContext,
  events: readonly RunEvent[],
): void => {
  const adopted = [...events].reverse().find((event) =>
    event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
    event.event.disposition === "ADOPTED"
  );
  const adoptedArtifactRefId = adopted?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
    ? adopted.event.adoptedArtifactRefId
    : null;
  if (adoptedArtifactRefId !== context.expectedAdoptedArtifactRefId) {
    throw new TypeError("stage Continue adopted artifact predecessor is stale");
  }
  if (adoptedArtifactRefId === null || adopted === undefined) return;
  if (adopted.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED") {
    throw new TypeError("stage Continue adopted artifact disposition is malformed");
  }
  const artifact = getArtifact(context.runtime, adoptedArtifactRefId);
  if (artifact.workItemId !== context.workItemId || artifact.role !== context.targetStage ||
      artifact.authorityLayer !== null) {
    throw new TypeError("stage Continue adopted artifact has foreign or partial identity");
  }
  const { proposalEventId } = adopted.event;
  const proposal = events.find((event) => event.id === proposalEventId);
  if (proposal === undefined || proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
      proposal.runId !== adopted.runId || proposal.event.role !== context.targetStage ||
      proposal.event.authorityLayer !== null || proposal.event.targetPath !== artifact.repositoryPath) {
    throw new TypeError("stage Continue adopted artifact does not bind its exact proposal");
  }
};

const assertPredecessor = (
  context: StageStartPredecessorContext,
  candidate: Run,
): void => {
  assertLatestStagePredecessor(context, candidate);
  assertPredecessorIsSettled(context, candidate);
  const events = listRunEvents(context.runtime, candidate.id);
  assertPredecessorInteraction(context, candidate, events);
  assertPredecessorHasNoProposalAttention(events);
  if (context.linked) assertExpectedAdoptedArtifact(context, events);
};

const assertNoConflictingActiveRun = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  predecessorId: RunId | null,
): void => {
  const competing = listRuns(runtime, workItemId).some(run =>
    activeRunStatuses.has(run.status) && run.id !== predecessorId);
  if (competing) {
    throw new TypeError("WorkItem already has a conflicting active Run");
  }
};

const assertPlainStageStart = (runtime: CoordinatorRuntime, workItemId: WorkItemId, stage: PreSignoffStage): void => {
  if (!ordinaryStageStartIsAdmitted({ ...getWorkItem(runtime, workItemId), stage }, listRuns(runtime, workItemId)))
    throw new TypeError("terminal stage recovery requires an explicit predecessor");
};

type CreateStageRunInput = Readonly<{
  runtime: CoordinatorRuntime;
  storedWorkItem: WorkItem;
  workItem: WorkItem;
  targetStage: PreSignoffStage;
  mode: RunMode;
  context: ResolvedContext;
  baselineCommit: Sha256;
  configurationSha256: Sha256;
  boundMethod: InstructionMethod;
  predecessor: Run | null;
  linked: boolean;
  expectedAdoptedArtifactRefId: ArtifactRefId | null;
  acceptedDecisionEventId: RunEventId | null;
}>;

const createStageRun = (input: CreateStageRunInput): { value: Run; started: RunEvent } => {
  const {
    runtime,
    storedWorkItem,
    workItem,
    targetStage,
    mode,
    context,
    baselineCommit,
    configurationSha256,
    boundMethod,
    predecessor,
    linked,
    expectedAdoptedArtifactRefId,
    acceptedDecisionEventId,
  } = input;
  const predecessorContext: StageStartPredecessorContext = {
    runtime,
    workItemId: workItem.id,
    targetStage,
    linked,
    expectedAdoptedArtifactRefId,
  };
  return withTransaction(runtime.database, () => {
    const recheckedWorkItem = getWorkItem(runtime, workItem.id);
    assertNoConflictingActiveRun(runtime, workItem.id, predecessor?.id ?? null);
    if (predecessor !== null) {
      const currentPredecessor = getRun(runtime, predecessor.id);
      if (canonicalJson(currentPredecessor) !== canonicalJson(predecessor)) throw new TypeError("stage Start predecessor changed");
      assertPredecessor(predecessorContext, currentPredecessor);
      if (linked && activeRunStatuses.has(currentPredecessor.status)) {
        updateRun(runtime, currentPredecessor.id, {
          status: "CANCELLED", terminalClassification: null,
          endedAt: nowIsoDateTime(), providerSessionId: null,
        });
      }
    } else {
      assertPlainStageStart(runtime, workItem.id, targetStage);
    }
    if (storedWorkItem.stage === "IDEA") {
      const transition = transitionWorkItem(recheckedWorkItem, {
        tag: "START_RESEARCH",
      });
      updateWorkItemLifecycle(runtime.database, workItem.id, transition);
    } else if (
      recheckedWorkItem.stage !== workItem.stage ||
      recheckedWorkItem.status !== "ACTIVE"
    ) {
      throw new TypeError("WorkItem lifecycle changed before Run creation");
    }
    const value = insertRun(runtime, RunSchema.parse({
      id: newRunId(),
      workItemId: workItem.id,
      executionTaskId: null,
      stage: workItem.stage,
      mode,
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: nextAttempt(runtime, workItem.id, workItem.stage, null),
      baselineCommit,
      contextHash: context.contextHash,
      providerSessionId: null,
      terminalClassification: null,
      startedAt: nowIsoDateTime(),
      endedAt: null,
    }));
    const started = appendRunEvent(runtime, value.id, {
      tag: "STAGE_STARTED",
      stage: workItem.stage,
      mode,
      contextHash: context.contextHash,
      ...(linked && predecessor !== null ? { continuedFromRunId: predecessor.id } : {}),
      ...(acceptedDecisionEventId !== null ? { acceptedDecisionEventId } : {}),
    });
    recordInstructionBinding(runtime, value, {
      workItemId: workItem.id,
      approvalId: null,
      executionTaskId: null,
      baselineCommit,
      configurationSha256,
      origin: "NEW_STAGE",
      legacyPredecessorRunId: linked ? predecessor?.id ?? null : null,
      legacyTriggerEventId: null,
      methods: [boundMethod],
    });
    return { value, started };
  });
};

const startStageRunUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: RunMode | StartWorkItemRun,
): Promise<Run> => {
  const start = typeof command === "string" ? { mode: command } : command;
  const mode: RunMode = start.mode;
  const storedWorkItem = getWorkItem(runtime, workItemId);
  const targetStage = storedWorkItem.stage === "IDEA" ? "R1" : storedWorkItem.stage;
  const workItem = storedWorkItem.stage === "IDEA"
    ? { ...storedWorkItem, stage: "R1" as const }
    : storedWorkItem;
  if (!isPreSignoffStage(targetStage) || !stageStartOwnerIsAdmitted(workItem)) {
    throw new TypeError("WorkItem cannot start a lifecycle Run in its current state");
  }
  if (overlappingDurableAdoption(runtime, workItem.repositoryRoot, ["."], null)) {
    throw new TypeError("repository has an unresolved artifact adoption intent");
  }
  const predecessorId = "continueFromRunId" in start
    ? start.continueFromRunId
    : "expectedTerminalRunId" in start
      ? start.expectedTerminalRunId
      : null;
  const linked = "continueFromRunId" in start;
  const predecessor = predecessorId === null ? null : getRun(runtime, predecessorId);
  const predecessorContext: StageStartPredecessorContext = {
    runtime,
    workItemId: workItem.id,
    targetStage,
    linked,
    expectedAdoptedArtifactRefId: linked ? start.expectedAdoptedArtifactRefId : null,
  };
  assertNoConflictingActiveRun(runtime, workItem.id, predecessorId);
  if (predecessor !== null) assertPredecessor(predecessorContext, predecessor);
  else assertPlainStageStart(runtime, workItem.id, targetStage);
  const retainedBinding = linked && predecessor !== null
    ? readInstructionBindingRoot(runtime, predecessor, null)
    : null;

  const producingOutput = targetStage === "R3"
    ? linked && predecessor !== null ? linkedR3OutputArtifact(runtime, workItem, predecessor) : null
    : undefined;
  const observation = await resolveStageContextState(runtime,workItem,targetStage,false,producingOutput);
  if (observation.staleStage !== null)
    throw staleAuthorityFailure(observation.staleStage,"current upstream conformance is missing or stale");
  if (linked && predecessor !== null && activeRunStatuses.has(predecessor.status) &&
      await stageSessionMaterialIsCurrent(runtime,workItem,predecessor,observation.context))
    throw new TypeError("linked Continue requires invalid or unavailable session/material");
  const contextState = await resolveStageContextState(runtime,workItem,targetStage,true,producingOutput);
  if (contextState.staleStage !== null || contextState.context.contextHash !== observation.context.contextHash)
    throw new TypeError("stage authority changed during Start preparation");
  const context = contextState.context;
  const currentWorkItem = getWorkItem(runtime, workItem.id);
  const baselineCommit = await resolveHeadCommit(currentWorkItem.repositoryRoot);
  const stageKey = {
    kind: workItemKindForSchema(workItem.schemaId),
    stage: targetStage,
    role: "STAGE" as const,
    qa: false as const,
  };
  // D06.2: resolve the effective model exactly once at the D05.3 binding
  // point and retain it with the method evidence. resolveEffectiveInstructionModel
  // fails closed on missing/ambiguous selection before any Run is created.
  const binding = retainedBinding !== null && predecessor !== null
    ? await (async () => {
        const method = resolveBoundInstructionMethod(runtime, predecessor, null, stageKey);
        const model = await retainedStageModel(runtime, predecessor, stageKey);
        if (model === null) throw new TypeError("linked stage predecessor has no proved retained model");
        if (model.origin === "LEGACY_DEFAULT") throw new TypeError("linked STAGE cannot inherit a new legacy default");
        return {configurationSha256:retainedBinding.configurationSha256,
          boundMethod:{...method, model:model.model, modelOrigin:model.origin}};
      })()
    : (() => {
        const instructions = readAgentInstructionsState(runtime.stateRoot);
        const selected = resolveEffectiveInstructionModel(instructions.configuration,stageKey,runtime.config.model);
        return {configurationSha256:instructions.sha256, boundMethod:{
          ...resolveInstructionMethod({
            config:instructions.configuration, ...stageKey, projectId:workItem.projectId,
            concernIds:workItem.concernIds, sha256Text, configuredDefault:runtime.config.model,
          }),
          model:selected.model, modelOrigin:selected.origin,
        }};
      })();
  const run = createStageRun({
    runtime,
    storedWorkItem,
    workItem,
    targetStage,
    mode,
    context,
    baselineCommit,
    ...binding,
    predecessor,
    linked,
    expectedAdoptedArtifactRefId: linked ? start.expectedAdoptedArtifactRefId : null,
    acceptedDecisionEventId: "acceptedDecisionEventId" in start
      ? start.acceptedDecisionEventId ?? null : null,
  });

  if (linked && predecessor !== null) {
    try { await stopActiveProvider(runtime,predecessor.id); }
    catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      return failRunForProductiveInvocation(runtime,run.value.id,"PRECONDITION_FAILED",error);
    }
  }
  scheduleStageTurn(runtime, run.value, run.started.id, context);
  return run.value;
};

export const startStageRun = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: RunMode | StartWorkItemRun,
): Promise<Run> =>
  withWorkItemOperatorMutation(
    runtime,
    workItemId,
    () => startStageRunUnlocked(runtime, workItemId, command),
  );

const submitRunInputUnlocked = async (
  runtime: CoordinatorRuntime,
  runId: RunId,
  text: string,
  requestEventId: RunEventId | null,
): Promise<RunEvent> => {
  const run = getRun(runtime, runId);
  const currentEvents = listRunEvents(runtime, run.id);
  const refusal = stageRunInputRefusal(run, currentEvents, requestEventId);
  if (refusal !== null) throw new TypeError(refusal);
  // Narrow the stage for the effectful authority/session APIs below.
  if (!isPreSignoffStage(run.stage)) throw new TypeError("invalid STAGE Run stage");

  const workItem = getWorkItem(runtime, run.workItemId);
  if (workItem.stage !== run.stage || workItem.status !== "ACTIVE" || runtime.stageTurnTasks.has(run.id))
    throw new TypeError("stage input owner is not settled");
  await observeStageAuthorityCurrentness(runtime,workItem.id,run.stage,run.id);
  const contextState = await resolveStageContextState(runtime,workItem,run.stage);
  if (contextState.staleStage !== null)
    throw staleAuthorityFailure(contextState.staleStage,"current upstream authority is stale");
  const context = contextState.context;
  if (!await stageSessionMaterialIsCurrent(runtime,workItem,run,context))
    throw stageContinuationFailure("stage input requires a linked continuation");

  const received = withTransaction(runtime.database, () => {
    const currentRun = getRun(runtime, run.id);
    const currentEvents = listRunEvents(runtime, currentRun.id);
    const refusal = stageRunInputRefusal(currentRun, currentEvents, requestEventId);
    if (refusal !== null) throw new TypeError(refusal);
    const currentWorkItem = getWorkItem(runtime, currentRun.workItemId);
    if (
      currentWorkItem.stage !== currentRun.stage ||
      currentWorkItem.status !== "ACTIVE"
    ) {
      throw new TypeError("WorkItem lifecycle changed before human input commit");
    }
    if (currentRun.status === "WAITING_FOR_INPUT") {
      updateRun(runtime, currentRun.id, { status: "RUNNING" });
    }
    return appendRunEvent(runtime, currentRun.id, {
      tag: "HUMAN_INPUT_RECEIVED",
      requestEventId,
      text,
    });
  });

  scheduleStageTurn(
    runtime,
    getRun(runtime, run.id),
    received.id,
    context,
  );
  return received;
};

export const submitRunInput = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  text: string,
  requestEventId: RunEventId | null,
): Promise<RunEvent> => {
  const run = getRun(runtime, runId);
  return withWorkItemOperatorMutation(
    runtime,
    run.workItemId,
    () => submitRunInputUnlocked(runtime, runId, text, requestEventId),
  );
};

const preSignoffRank: Readonly<Record<"R1" | "R2" | "DESIGN" | "PLAN" | "R3", number>> = {
  R1: 0, R2: 1, DESIGN: 2, PLAN: 3, R3: 4,
};

/**
 * P6 §11.1/§18: the one human progression decision. A chat answer, provider
 * assertion or adoption intent is never stage acceptance. The decision binds
 * the exact current owner, latest event sequence and reviewed outcome/target;
 * it is recorded once before any publication/conformance effect. RETURN is an
 * explicit owner transition, not a fabricated artifact change.
 */
const submitStageDecisionUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: StageDecisionCommand,
): Promise<RunEvent> => {
  const run = getRun(runtime, command.expectedRunId);
  if (run.workItemId !== workItemId || run.role !== "STAGE")
    throw new TypeError("stage decision requires the exact current STAGE Run");
  const workItem = getWorkItem(runtime, workItemId);
  if (workItem.stage !== command.expectedStage || workItem.status !== "ACTIVE")
    throw new TypeError("stage decision requires the exact current active owner");
  const signoffOwner = command.expectedStage === "AWAITING_SIGNOFF";
  if (!signoffOwner && !isPreSignoffStage(workItem.stage))
    throw new TypeError("stage decision requires a pre-signoff owner");
  // P6 §11.1: before first admission and at sign-off the controlling
  // predecessor is the terminal R3 completion Run, never a fabricated Run.
  if (signoffOwner && (run.stage !== "R3" || run.status !== "COMPLETED"))
    throw new TypeError("sign-off return requires the exact terminal R3 Run");

  const owningStage = workItem.stage as "R1" | "R2" | "DESIGN" | "PLAN" | "R3" | "AWAITING_SIGNOFF";
  const events = listRunEvents(runtime, run.id);
  const latest = events.at(-1)?.sequence ?? 0;
  if (command.expectedRunEventSequence !== latest)
    throw new TypeError("stage decision event sequence is stale");
  if (!signoffOwner && stageRunInteraction(run, events).tag !== "OPEN")
    throw new TypeError("stage decision requires a settled OPEN interaction");
  if (runtime.stageTurnTasks.has(run.id))
    throw new TypeError("stage decision cannot precede an owning turn");
  if (deriveProposalDecision(events).tag === "ADOPTION_IN_PROGRESS")
    throw new TypeError("a durable publication intent must be reconciled before a stage decision");
  // A still-open required question must be answered before acceptance.
  if (events.some((event) => event.event.tag === "HUMAN_INPUT_REQUESTED" &&
      !events.some((answer) => answer.sequence > event.sequence &&
        answer.event.tag === "HUMAN_INPUT_RECEIVED" &&
        (answer.event.requestEventId === null || answer.event.requestEventId === event.id))))
    throw new TypeError("stage decision requires the outstanding question to be answered");

  const decision = command.decision;
  const acceptedTarget = decision.tag === "ACCEPT" ? decision.target : null;
  const returnTo = decision.tag === "RETURN" ? decision.returnTo : null;
  if (decision.tag === "ACCEPT" && signoffOwner)
    throw new TypeError("sign-off is the only authorization at AWAITING_SIGNOFF");
  if (decision.tag === "ACCEPT" && acceptedTarget !== null) {
    const outcome = events.find((event) => event.id === decision.outcomeEventId);
    if (outcome?.event.tag !== "STAGE_OUTCOME_PROPOSED" || outcome.runId !== run.id ||
        outcome.event.completion.stage !== workItem.stage)
      throw new TypeError("ACCEPT requires the still-current typed outcome of this stage");
    if (events.some((event) => event.sequence > outcome.sequence && (
        event.event.tag === "ARTIFACT_PROPOSAL_CREATED" ||
        event.event.tag === "HUMAN_INPUT_RECEIVED" ||
        event.event.tag === "STAGE_DECISION_RECORDED")))
      throw new TypeError("the accepted outcome was superseded by later material");
    if (acceptedTarget.tag === "PROPOSAL") {
      const proposalId = acceptedTarget.proposalEventId;
      const proposal = events.find((event) => event.id === proposalId);
      if (proposal?.event.tag !== "ARTIFACT_PROPOSAL_CREATED" || proposal.runId !== run.id)
        throw new TypeError("ACCEPT requires an exact current draft of this Run");
    } else {
      const artifactId = acceptedTarget.artifactRefId;
      const artifact = getArtifact(runtime, artifactId);
      if (artifact.workItemId !== workItemId)
        throw new TypeError("ACCEPT requires an exact ArtifactRef of this WorkItem");
    }
    const recorded = withTransaction(runtime.database, () => {
      const current = listRunEvents(runtime, run.id);
      if ((current.at(-1)?.sequence ?? 0) !== command.expectedRunEventSequence)
        throw new TypeError("stage decision owner changed before commit");
      return appendRunEvent(runtime, run.id, {
        tag: "STAGE_DECISION_RECORDED",
        owningStage,
        decision,
      });
    });
    // CL-R02: accepting the stage and publishing its reviewed draft are one
    // operator decision. The adopted intent and guarded publication use the
    // existing owner; no second Adopt gate is exposed. An already published
    // ArtifactRef target is accepted without a write.
    if (acceptedTarget.tag === "PROPOSAL") {
      const proposalId = acceptedTarget.proposalEventId;
      const proposalEvent = events.find((candidate) => candidate.id === proposalId);
      if (proposalEvent?.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
        throw new TypeError("ACCEPT target is not the current reviewed draft");
      await withRepositoryMutation(
        runtime,
        workItem.repositoryRoot,
        [proposalEvent.event.targetPath],
        () => adoptArtifactProposalUnlocked(runtime, proposalId, false),
      );
    }
    // The decision durably precedes its internal effect. If conformance
    // admission fails, the recorded ACCEPT is recovered by the existing
    // reconciliation owner; it is never re-recorded or faked.
    await startAcceptedConformanceRunUnlocked(runtime, recorded.id);
    return recorded;
  }

  if (returnTo === null)
    throw new TypeError("stage decision requires an ACCEPT or RETURN outcome");
  const target: "R1" | "R2" | "DESIGN" | "PLAN" | "R3" = returnTo;
  if (!signoffOwner &&
      preSignoffRank[target] >= preSignoffRank[workItem.stage as keyof typeof preSignoffRank])
    throw new TypeError("RETURN requires an exact earlier reached owner");
  return withTransaction(runtime.database, () => {
    const current = listRunEvents(runtime, run.id);
    if ((current.at(-1)?.sequence ?? 0) !== command.expectedRunEventSequence)
      throw new TypeError("stage decision owner changed before commit");
    const recorded = appendRunEvent(runtime, run.id, {
      tag: "STAGE_DECISION_RECORDED",
      owningStage,
      decision,
    });
    // Settle the exact unaccepted head; a durable intent was fenced above.
    const draft = current.findLast((event) => event.event.tag === "ARTIFACT_PROPOSAL_CREATED");
    if (draft?.event.tag === "ARTIFACT_PROPOSAL_CREATED" &&
        proposalDisposition(runtime, draft) === null) {
      appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: draft.id,
        disposition: "REJECTED",
        adoptedArtifactRefId: null,
      });
    }
    // A sign-off return uses the already terminal R3 Run; it must not be
    // rewritten or fabricated as an active attempt.
    if (!signoffOwner) updateRun(runtime, run.id, {
      status: "CANCELLED", terminalClassification: null,
      endedAt: nowIsoDateTime(), providerSessionId: null,
    });
    updateWorkItemLifecycle(runtime.database, workItemId,
      transitionWorkItem(workItem, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: target }));
    return recorded;
  });
};

export const submitStageDecision = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  command: StageDecisionCommand,
): Promise<RunEvent> =>
  withWorkItemOperatorMutation(
    runtime,
    workItemId,
    () => submitStageDecisionUnlocked(runtime, workItemId, command),
  );

/**
 * P6 §11.1: the one internally admitted conformance turn after ACCEPT. It is
 * a linked STAGE Run whose trigger identifies the exact human decision and the
 * exact published output; it is never a synthetic HUMAN_INPUT_RECEIVED and it
 * never asks the operator to press Continue.
 */
const startAcceptedConformanceRunUnlocked = async (
  runtime: CoordinatorRuntime,
  decisionEventId: RunEventId,
): Promise<Run> => {
  const decision = getRunEvent(runtime, decisionEventId);
  if (decision.event.tag !== "STAGE_DECISION_RECORDED" ||
      decision.event.decision.tag !== "ACCEPT") {
    throw new TypeError("conformance requires the exact human ACCEPT decision");
  }
  const predecessor = getRun(runtime, decision.runId);
  const workItem = getWorkItem(runtime, predecessor.workItemId);
  if (workItem.stage !== decision.event.owningStage || workItem.status !== "ACTIVE" ||
      !isPreSignoffStage(workItem.stage)) {
    throw new TypeError("conformance requires the current ACTIVE owning stage");
  }
  const target = decision.event.decision.target;
  let artifactRefId: ArtifactRefId;
  if (target.tag === "ARTIFACT") {
    artifactRefId = target.artifactRefId;
    if (getArtifact(runtime, artifactRefId).workItemId !== workItem.id) {
      throw new TypeError("conformance ArtifactRef is foreign to the WorkItem");
    }
  } else {
    const disposition = listRunEvents(runtime, predecessor.id).find((event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
      event.event.proposalEventId === target.proposalEventId &&
      event.event.disposition === "ADOPTED");
    if (disposition?.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
        disposition.event.adoptedArtifactRefId === null) {
      throw new TypeError("conformance requires the exact adopted output of the accepted draft");
    }
    artifactRefId = disposition.event.adoptedArtifactRefId;
  }
  if (runtime.stageTurnTasks.has(predecessor.id)) {
    throw new TypeError("the accepted predecessor still owns a turn");
  }
  return startStageRunUnlocked(runtime, workItem.id, {
    mode: "INTERACTIVE",
    continueFromRunId: predecessor.id,
    expectedAdoptedArtifactRefId: artifactRefId,
    acceptedDecisionEventId: decision.id,
  });
};

export const startAcceptedConformanceRun = (
  runtime: CoordinatorRuntime,
  decisionEventId: RunEventId,
): Promise<Run> => {
  const decision = getRunEvent(runtime, decisionEventId);
  const workItemId = getRun(runtime, decision.runId).workItemId;
  return withWorkItemOperatorMutation(runtime, workItemId, () =>
    startAcceptedConformanceRunUnlocked(runtime, decisionEventId));
};

/**
 * P6 §35.8 / CL-SD05: after a confirmed source write the WorkItem returns to
 * R1. Retire the exact authoring attempt that produced the superseded source
 * and internally admit one fresh R1 turn; no manual Continue is exposed.
 */
export const resumeStageAfterSourceWrite = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedRunId: RunId,
): Promise<Run | null> => {
  const workItem = getWorkItem(runtime, workItemId);
  if (workItem.stage !== "R1" || workItem.status !== "ACTIVE") return null;
  const owning = getRun(runtime, expectedRunId);
  if (owning.workItemId !== workItemId || owning.role !== "STAGE")
    throw new TypeError("source write resume requires the exact authoring Run");
  for (const run of listRuns(runtime, workItemId)) {
    if (run.role !== "STAGE" || !activeRunStatuses.has(run.status)) continue;
    await stopActiveProvider(runtime, run.id);
    updateRun(runtime, run.id, {
      status: "CANCELLED", terminalClassification: null,
      endedAt: nowIsoDateTime(), providerSessionId: null,
    });
  }
  return startStageRunUnlocked(runtime, workItemId, { mode: "INTERACTIVE" });
};

export const proposalDisposition = (
  runtime: CoordinatorRuntime,
  proposal: RunEvent,
): RunEvent | null =>
  listRunEvents(runtime, proposal.runId)
    .find((event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
      event.event.proposalEventId === proposal.id
    ) ?? null;

export const proposalAdoptionRequest = (
  runtime: CoordinatorRuntime,
  proposal: RunEvent,
): RunEvent | null =>
  listRunEvents(runtime, proposal.runId)
    .find((event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
      event.event.proposalEventId === proposal.id
    ) ?? null;

const lifecycleProposalRole = (
  role: ArtifactRef["role"],
): role is PreSignoffStage =>
  role === "R1" ||
  role === "R2" ||
  role === "DESIGN" ||
  role === "PLAN" ||
  role === "R3";

// One immutable correlated identity per admitted proposal: exact role, exact
// layer (null for lifecycle), canonical target and exact current base hash or
// established absence. The same tuples feed the prompt, the productive/format
// repair admission boundary and the read-only eligibility observation; no
// Cartesian product or current-tree substitution is admitted.
export type AdmittedProposalTuple = AdmittedArtifactProposalTuple;

const exactBaseHash = (
  repositoryRoot: string,
  path: RepositoryPath,
): Sha256 | null => {
  const bytes = readWorkingTreeFileIfPresent(repositoryRoot, path);
  return bytes === null ? null : sha256(bytes);
};

export const admittedProposalTuples = async (
  workItem: WorkItem,
  stage: PreSignoffStage,
  authority: ResolvedProjectAuthority,
  project: Awaited<ReturnType<typeof loadValidatedProjectManifest>>,
  material: readonly ArtifactRef[] = [],
): Promise<readonly AdmittedProposalTuple[]> => {
  const tuples: AdmittedProposalTuple[] = [];
  const lifecyclePath = workItemDocumentPath(
    project.workItems.root,
    workItem.id,
    stage,
  );
  const lifecycleRole = artifactRoleForStage(stage);
  const projectArtifactFor = (
    path: RepositoryPath,
    role: ArtifactRef["role"],
    authorityLayer: ArtifactRef["authorityLayer"],
  ): ArtifactRef | undefined => material.find((artifact) =>
    artifact.repositoryPath === path &&
    artifact.role === role &&
    artifact.authorityLayer === authorityLayer &&
    artifact.orderSource === undefined,
  );
  const boundLifecycle = projectArtifactFor(lifecyclePath, lifecycleRole, null);
  tuples.push(Object.freeze({
    role: lifecycleRole,
    authorityLayer: null,
    targetPath: lifecyclePath,
    // When material is supplied, bind to the exact bytes rendered for the
    // provider. Absence is established only when no material and no file exist.
    baseSha256: boundLifecycle !== undefined
      ? boundLifecycle.sha256
      : exactBaseHash(workItem.repositoryRoot, lifecyclePath),
  }));
  for (const layer of authorityLayersForStage(stage)) {
    const authorityLayer = authorityLayerForManifestLayer(layer);
    if (
      permanentAuthorityProposalLayerIsAdmitted(stage, {
        role: "GOVERNANCE",
        authorityLayer,
      }) === false
    ) continue;
    for (const targetPath of resolvedAuthoritySourcePaths(authority, layer)) {
      const bound = projectArtifactFor(targetPath, "GOVERNANCE", authorityLayer);
      // With captured material, only an exact project-origin admitted artifact
      // proves a GOVERNANCE target; Order-source and unproved targets are excluded.
      const baseSha256 = material.length === 0
        ? exactBaseHash(workItem.repositoryRoot, targetPath)
        : bound?.sha256 ?? null;
      if (baseSha256 === null) continue;
      tuples.push(Object.freeze({
        role: "GOVERNANCE" as const,
        authorityLayer,
        targetPath,
        baseSha256,
      }));
    }
  }
  const seen = new Set<string>();
  return Object.freeze(tuples.filter((tuple) => {
    const key = canonicalJson(tuple);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }));
};

export const proposalTupleIsAdmitted = (
  tuples: readonly AdmittedProposalTuple[],
  proposal: Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>,
): boolean => artifactProposalMatchesAdmittedTuple(proposal, tuples);

const proposalCurrentDrift = (error: unknown): boolean =>
  error instanceof Error && (
    error.message === "artifact proposal baseSha256 is stale" ||
    error.message === "new proposal target already exists" ||
    error.message.startsWith("repository path component does not exist:") ||
    error.message === "repository target may not traverse a symlink" ||
    error.message === "repository target must be a regular file" ||
    error.message === "repository target parent must be a directory"
  );

const verifyStageProposalApplicability = async (
  workItem: WorkItem,
  stage: PreSignoffStage,
  authority: Awaited<ReturnType<typeof resolveCurrentStageAuthority>>[1],
  project: Awaited<ReturnType<typeof loadValidatedProjectManifest>>,
  proposal: Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>,
  tuples: readonly AdmittedProposalTuple[],
): Promise<ProposalPatchVerification> => {
  if (!proposalTupleIsAdmitted(tuples, proposal)) {
    throw new TypeError(
      "artifact proposal is not an admitted correlated role/layer/path/base tuple",
    );
  }
  if (lifecycleProposalRole(proposal.role)) {
    if (proposal.authorityLayer !== null) {
      throw new TypeError("lifecycle artifact proposal must not carry an authority layer");
    }
    if (proposal.role !== artifactRoleForStage(stage)) {
      throw new TypeError("lifecycle proposal role must equal owning Run stage");
    }
    const expectedPath = workItemDocumentPath(
      project.workItems.root,
      workItem.id,
      stage,
    );
    if (proposal.targetPath !== expectedPath) {
      throw new TypeError(
        `lifecycle artifact proposal must target deterministic path ${expectedPath}`,
      );
    }
  } else {
    if (
      proposal.role !== "GOVERNANCE" ||
      !permanentAuthorityProposalIsAdmitted(stage, proposal, authority)
    ) {
      throw new TypeError(
        "permanent authority proposal target is not admitted by current resolved authority",
      );
    }
    if (proposal.baseSha256 === null) {
      throw new TypeError(
        "permanent authority proposal requires the current target baseSha256",
      );
    }
  }

  try {
    return await verifyProposalPatchAdoption(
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

const requireCurrentProposalDecision = (
  runtime: CoordinatorRuntime,
  proposal: RunEvent,
  run: Run,
): ReturnType<typeof deriveProposalDecision> => {
  const currentRun = getRun(runtime, run.id);
  if (proposal.runId !== currentRun.id || proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") {
    throw new TypeError("proposal does not belong to the current STAGE Run");
  }
  const workItem = getWorkItem(runtime, currentRun.workItemId);
  if (
    workItem.stage !== currentRun.stage ||
    workItem.status !== "ACTIVE"
  ) {
    throw new TypeError("proposal Run no longer owns the current WorkItem stage");
  }
  const events = listRunEvents(runtime, currentRun.id);
  const decision = deriveProposalDecision(events);
  if (!stageProposalDecisionIsCurrent(workItem, currentRun.id,
      latestCurrentStageRun(workItem, listRuns(runtime, workItem.id))?.id ?? null,
      stageRunInteraction(currentRun, events), decision, proposal.id))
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

/**
 * The single pending-adoption applicability meaning shared by the read-only
 * eligibility observation and Adopt before durable intent: exact proposal /
 * owning Run / current sequence / single PENDING decision, current resolved
 * authority with correlated tuples, and the existing scratch Git proof.
 * Publication availability is checked read-only only for the eligibility
 * observer; Adopt already holds the repository custody guard.
 */
const admitPendingArtifactProposal = async (
  runtime: CoordinatorRuntime,
  proposal: RunEvent,
  run: Run,
  expectedRunEventSequence: number | null,
  checkPublicationAvailability: boolean,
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
    (listRunEvents(runtime, run.id).at(-1)?.sequence ?? 0) !== expectedRunEventSequence
  ) {
    throw new TypeError("proposal Run sequence is stale");
  }
  const decision = requireCurrentProposalDecision(runtime, proposal, run);
  if (!proposalDecisionMatchesPhase(decision, proposal.id, "PENDING")) {
    throw new TypeError("proposal is not the single current PENDING decision");
  }
  const workItem = getWorkItem(runtime, run.workItemId);
  const project = await loadValidatedProjectManifest(workItem.repositoryRoot);
  // Read-only resolution: the same captured material that backs current
  // admission, never a fresh current-tree substitution for admitted identity.
  const state = await resolveStageContextState(
    runtime, workItem, run.stage, false,
  );
  if (state.staleStage !== null) throw staleAuthorityFailure(state.staleStage, "current upstream stage authority is stale");
  const authority = state.context.authority;
  const tuples = await admittedProposalTuples(
    workItem, run.stage, authority, project, state.context.artifacts,
  );
  const verification = await verifyStageProposalApplicability(
    workItem, run.stage, authority, project, proposalPayload, tuples,
  );
  // Re-resolve the same authority and exact tuple after the awaited Git proof.
  const currentWorkItem = getWorkItem(runtime, run.workItemId);
  const currentProject = await loadValidatedProjectManifest(currentWorkItem.repositoryRoot);
  const currentState = await resolveStageContextState(runtime, currentWorkItem, run.stage, false);
  if (currentState.staleStage !== null)
    throw staleAuthorityFailure(currentState.staleStage, "current upstream stage authority is stale");
  const currentTuples = await admittedProposalTuples(currentWorkItem, run.stage,
    currentState.context.authority, currentProject, currentState.context.artifacts);
  if (canonicalJson(currentWorkItem) !== canonicalJson(workItem) ||
      currentState.context.contextHash !== state.context.contextHash ||
      canonicalJson(currentState.context.authority) !== canonicalJson(authority) ||
      !proposalTupleIsAdmitted(currentTuples, proposalPayload) ||
      exactBaseHash(currentWorkItem.repositoryRoot, proposalPayload.targetPath) !== proposalPayload.baseSha256)
    throw new TypeError("proposal authority or material changed during eligibility proof");
  if (checkPublicationAvailability) {
    requireRepositoryMutationAvailable(
      runtime, workItem.repositoryRoot, [proposalPayload.targetPath], proposal.id,
    );
  }
  return { workItem, project, authority, tuples, verification };
};

export const readArtifactProposalTarget = (
  runtime: CoordinatorRuntime,
  proposalEventId: RunEventId,
): Uint8Array => {
  const proposal = getRunEvent(runtime, proposalEventId);
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") {
    throw new TypeError("proposalEventId does not identify an artifact proposal");
  }
  const run = getRun(runtime, proposal.runId);
  const workItem = getWorkItem(runtime, run.workItemId);
  return readProposalBase(workItem.repositoryRoot, proposal.event.targetPath,
    proposal.event.baseSha256) ?? new Uint8Array();
};

/**
 * Read-only authoritative applicability of a retained PENDING proposal. It
 * reuses the pending-admission path (including independent scratch Git proof)
 * without acquiring repository write custody, creating durable intent, calling
 * a provider, mutating state or changing the proposal. Success returns the
 * unchanged persisted CREATED event.
 */
export const observeProposalAdoptionEligibility = async (
  runtime: CoordinatorRuntime,
  proposalEventId: RunEventId,
  expectedRunEventSequence: number,
): Promise<RunEvent> => {
  const proposal = getRunEvent(runtime, proposalEventId);
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") {
    throw new TypeError("proposalEventId does not identify an artifact proposal");
  }
  const targetPath = proposal.event.targetPath;
  const run = getRun(runtime, proposal.runId);
  const admission = await admitPendingArtifactProposal(
    runtime, proposal, run, expectedRunEventSequence, true,
  );
  const currentRun = getRun(runtime, run.id);
  if (
    (listRunEvents(runtime, currentRun.id).at(-1)?.sequence ?? 0) !== expectedRunEventSequence ||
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
  requireRepositoryMutationAvailable(
    runtime, admission.workItem.repositoryRoot, [targetPath], proposal.id,
  );
  return proposal;
};

const adoptArtifactProposalUnlocked = async (
  runtime: CoordinatorRuntime,
  proposalEventId: RunEventId,
  recovering: boolean,
): Promise<ArtifactRef> => {
  const proposal = getRunEvent(runtime, proposalEventId);
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") {
    throw new TypeError("proposalEventId does not identify an artifact proposal");
  }
  if (proposalDisposition(runtime, proposal) !== null) {
    throw new TypeError("artifact proposal is already dispositioned");
  }
  const run = getRun(runtime, proposal.runId);
  const workItem = getWorkItem(runtime, run.workItemId);
  if (!isPreSignoffStage(run.stage)) {
    throw new TypeError("artifact proposals are pre-signoff only");
  }
  const initialDecision = requireCurrentProposalDecision(runtime, proposal, run);
  let adoptionRequest = proposalAdoptionRequest(runtime, proposal);
  const adoptionRequested = adoptionRequest !== null;
  if (
    adoptionRequested !== (initialDecision.tag === "ADOPTION_IN_PROGRESS")
  ) {
    throw new TypeError("proposal adoption intent does not match current proposal decision");
  }
  if (
    workItem.stage === "EXECUTION" ||
    workItem.stage === "COMPLETE"
  ) {
    throw new TypeError("artifact proposal cannot mutate authority after sign-off");
  }

  let verification: ProposalPatchVerification | undefined;
  if (!adoptionRequested) {
    // One pending-adoption applicability meaning, shared with the read-only
    // eligibility observer. Durable intent reconciliation does not repeat it:
    // its authority is the intent, and the original base need not be readable.
    const admitted = (await admitPendingArtifactProposal(
      runtime, proposal, run, null, false,
    )).verification;
    verification = admitted;
    const intentId = newRunEventId();
    requireProposalIntentStagingAbsent(workItem.repositoryRoot, proposal.event.targetPath, intentId);
    adoptionRequest = withTransaction(runtime.database, () => {
      const currentRun = getRun(runtime, run.id);
      const currentDecision = requireCurrentProposalDecision(
        runtime,
        proposal,
        currentRun,
      );
      if (!proposalDecisionMatchesPhase(currentDecision, proposal.id, "PENDING")) {
        throw new TypeError("proposal is no longer pending before adoption intent commit");
      }
      if (proposalDisposition(runtime, proposal) !== null) {
        throw new TypeError("artifact proposal was dispositioned before adoption intent commit");
      }
      if (proposalAdoptionRequest(runtime, proposal) !== null) {
        throw new TypeError("artifact proposal adoption intent was already recorded");
      }
      return appendRunEvent(runtime, currentRun.id, {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId: proposal.id,
        baseGitMode: admitted.baseGitMode,
        postimageSha256: admitted.postimageSha256,
      }, intentId);
    });
  }

  if (adoptionRequest === null) throw new TypeError("proposal adoption lacks durable intent");
  const admittedIntent = adoptionRequest;
  const resultingHash = await adoptProposalPatch(
    workItem.repositoryRoot,
    proposal.event.targetPath,
    proposal.event.baseSha256,
    proposal.event.unifiedDiff,
    admittedIntent,
    verification,
  );
  if (proposal.event.role === "GOVERNANCE") {
    const [, currentAuthority] = await resolveCurrentStageAuthority(
      workItem,
      run.stage,
    );
    if (
      !permanentAuthorityProposalIsAdmitted(
        run.stage,
        proposal.event,
        currentAuthority,
      )
    ) {
      throw new TypeError(
        "permanent authority proposal target stopped being admitted before disposition",
      );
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

  withTransaction(runtime.database, () => {
    if (proposalDisposition(runtime, proposal) !== null) {
      throw new TypeError("artifact proposal was dispositioned during adoption");
    }
    const currentRun = getRun(runtime, run.id);
    const currentDecision = requireCurrentProposalDecision(
      runtime,
      proposal,
      currentRun,
    );
    if (!proposalDecisionMatchesPhase(currentDecision, proposal.id, "ADOPTION_IN_PROGRESS")) {
      throw new TypeError("proposal adoption is no longer the current decision");
    }
    requireProposalIntentPostimage(workItem.repositoryRoot, artifact.repositoryPath, admittedIntent);
    const currentWorkItem = getWorkItem(runtime, workItem.id);
    const transition = transitionWorkItem(currentWorkItem, {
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
    updateWorkItemLifecycle(runtime.database, workItem.id, transition);
    if (recovering) settleInterruptedStageRun(runtime, run.id);
  });
  return artifact;
};

const settleArtifactProposal = (
  runtime: CoordinatorRuntime,
  proposalEventId: RunEventId,
  recovering: boolean,
): Promise<ArtifactRef> => {
  const proposal = getRunEvent(runtime, proposalEventId);
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
    throw new TypeError("proposalEventId does not identify an artifact proposal");
  const run = getRun(runtime, proposal.runId);
  const workItem = getWorkItem(runtime, run.workItemId);
  const target = proposal.event.targetPath;
  return withWorkItemOperatorMutation(
    runtime,
    run.workItemId,
    () => withRepositoryMutation(runtime, workItem.repositoryRoot, [target],
      () => adoptArtifactProposalUnlocked(runtime, proposalEventId, recovering), proposal.id),
  );
};

export const adoptArtifactProposal = (
  runtime: CoordinatorRuntime,
  proposalEventId: RunEventId,
): Promise<ArtifactRef> => settleArtifactProposal(runtime, proposalEventId, false);

export const reconcilePendingArtifactProposals = async (
  runtime: CoordinatorRuntime,
  repositoryRoots: readonly string[] = runtime.config.repositoryRoots,
): Promise<void> => {
  for (const workItem of loadWorkItems(runtime.database)) {
    if (!repositoryRoots.includes(workItem.repositoryRoot) || runtime.repositorySourceEffects.has(workItem.repositoryRoot) ||
        runtime.repositorySourceAttention.has(workItem.repositoryRoot)) continue;
    if (workItem.stage === "EXECUTION" || workItem.stage === "COMPLETE") continue;
    for (const run of listRuns(runtime, workItem.id)) {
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

export const hasUnresolvedArtifactProposal = (
  runtime: CoordinatorRuntime,
  runId: RunId,
): boolean => listRunEvents(runtime, runId).some((event) =>
  event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
  (() => {
    const proposal = getRunEvent(runtime, event.event.proposalEventId);
    return proposalDisposition(runtime, proposal) === null;
  })()
);

// Called within the owning transaction, either cold-start retirement or
// exact recovered-intent settlement. Never retire an invocation-owned turn.
export const settleInterruptedStageRun = (
  runtime: CoordinatorRuntime,
  runId: RunId,
): void => {
  const run = getRun(runtime, runId);
  if (run.role !== "STAGE" || run.status !== "RUNNING" ||
      hasUnresolvedArtifactProposal(runtime, run.id) ||
      runtime.stageTurnTasks.has(run.id) || runtime.activeProviders.has(run.id) ||
      runtime.activeProviderDrains.has(run.id)) return;
  updateRun(runtime, run.id, {
    status: "FAILED",
    terminalClassification: "COORDINATOR_INTERRUPTED",
    endedAt: nowIsoDateTime(),
    providerSessionId: null,
  });
};

const rejectArtifactProposalUnlocked = (
  runtime: CoordinatorRuntime,
  proposalEventId: RunEventId,
): RunEvent => {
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
    const currentDecision = requireCurrentProposalDecision(
      runtime,
      proposal,
      currentRun,
    );
    if (!proposalDecisionMatchesPhase(currentDecision, proposal.id, "PENDING")) {
      throw new TypeError("proposal is no longer pending before rejection commit");
    }
    return appendRunEvent(runtime, proposal.runId, {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      proposalEventId: proposal.id,
      disposition: "REJECTED",
      adoptedArtifactRefId: null,
    });
  });
};

export const rejectArtifactProposal = (
  runtime: CoordinatorRuntime,
  proposalEventId: RunEventId,
): RunEvent => {
  const proposal = getRunEvent(runtime, proposalEventId);
  const run = getRun(runtime, proposal.runId);
  return withWorkItemOperatorMutationSync(
    runtime,
    run.workItemId,
    () => {
      if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
        throw new TypeError("proposalEventId does not identify an artifact proposal");
      // Reject is a decision only: publication identity, Git proof and target
      // availability are deliberately not prerequisites (P6 §11). The shared
      // state-mutation guard and the transaction recheck below still refuse a
      // competing intent, competing state or unsound infrastructure.
      return rejectArtifactProposalUnlocked(runtime, proposalEventId);
    },
  );
};
