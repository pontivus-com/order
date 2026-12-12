import {
  projectModelReadiness,
  runInstructionProvenance,
  selectProjectEffectiveMethod,
} from "../core/agent-instructions.ts";
import { linkedSubmission } from "../core/candidate-verification";
import { canonicalJson } from "../core/canonical.ts";
import {
  type AbsoluteDirectoryPath,
  type AgentInstructionsConfigV3,
  type ApprovalId,
  type EvidenceRef,
  type ExecutionTaskId,
  type InstructionBindingReferenceV3,
  InstructionBindingReferenceV3Schema,
  type InstructionBindingV3,
  InstructionBindingV3Schema,
  type InstructionMethod,
  type InstructionMethodV3,
  type InstructionModelOrigin,
  InstructionModelOriginSchema,
  type InstructionStage,
  type OpenCodeModelRef,
  OpenCodeModelRefSchema,
  type ProjectId,
  type ProjectMethodOrigin,
  type Run,
  type RunId,
  type RunModelSelectionInspection,
  type RunRole,
  type WorkItemId,
  type WorkItemKind,
} from "../core/contracts.ts";
import type { ProviderInvocationCapture } from "../shell/opencode-turn.ts";
import { sha256 } from "../shell/runtime.ts";
import {
  loadApprovalsForWorkItem,
  loadCandidateReviewEvents,
  loadRunsForExecutionTask,
  loadRunsForWorkItem,
  loadTaskStatesForApproval,
  loadWorkItems,
} from "../shell/sqlite.ts";
import { appendRunEvent, getRun, listRunEvents } from "./run.ts";
import {
  evidenceRefAtPath,
  historicalInspectionUnavailable,
  readEvidenceRef,
  readHistoricalRunProvenance,
  writeRunEvidence,
} from "./run-evidence.ts";
import type { CoordinatorRuntime } from "./runtime.ts";

const INSTRUCTION_BINDING_PATH = "instructions/binding.json";

const INSTRUCTION_BINDING_REFERENCE_PATH = "instructions/binding-reference.json";

export const sameNullable = <T>(left: T | null, right: T | null): boolean => left === right;

/** The exact registered Project identity bound once into a v3 Run binding. */
export type BoundProjectIdentity = Readonly<{
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath;
}>;

/**
 * The strict current method shape. A freshly Project-selected method is the
 * selector's current `InstructionMethod`; an already retained immutable method
 * is the Project-qualified `InstructionMethodV3`. No predecessor grammar is
 * admitted in ordinary runtime.
 */
export type BoundInstructionMethod = InstructionMethod | InstructionMethodV3;

/** The one current root binding grammar: Project-qualified v3 bytes only. */
export type BoundInstructionBinding = InstructionBindingV3;

/** The one current non-root reference grammar: Project-qualified v3 bytes only. */
export type BoundInstructionBindingReference = InstructionBindingReferenceV3;

/** The key-based lookup over an immutable method set; it never re-resolves a selection. */
const findBoundMethod = (
  methods: readonly InstructionMethodV3[],
  key: Readonly<{ kind: WorkItemKind; stage: InstructionStage; role: RunRole; qa: boolean }>,
): InstructionMethodV3 => {
  const found = methods.find(
    (method) =>
      method.kind === key.kind && method.stage === key.stage && method.role === key.role && method.qa === key.qa,
  );
  if (found === undefined) {
    throw new TypeError(
      `retained instruction binding has no method for ${key.kind}/${key.stage}/${key.role}/${key.qa ? "QA" : "ORDINARY"}`,
    );
  }
  return found;
};

/** Project origins are retained in v3 bytes; the provider vocabulary projects them losslessly. */
const projectOriginToInstructionOrigin = (origin: ProjectMethodOrigin): InstructionModelOrigin =>
  origin === "PROJECT_ASSIGNMENT" ? "ASSIGNMENT" : "INHERITED";

/** The exact model reference and provider origin retained with a governed method binding. */
export type RetainedModelSelection = Readonly<{
  model: OpenCodeModelRef;
  origin: InstructionModelOrigin;
}>;

/** The exact Project identity of a v3 binding. */
export const bindingProjectIdentity = (binding: BoundInstructionBinding): BoundProjectIdentity => ({
  projectId: binding.projectId,
  repositoryRoot: binding.repositoryRoot,
});

export const isModelRef = (value: unknown): value is OpenCodeModelRef =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { providerID?: unknown }).providerID === "string" &&
  (value as { providerID: string }).providerID.length > 0 &&
  typeof (value as { id?: unknown }).id === "string" &&
  (value as { id: string }).id.length > 0;

export const isProjectMethodOrigin = (value: unknown): value is ProjectMethodOrigin =>
  value === "PROJECT_ASSIGNMENT" || value === "PROJECT_DEFAULT";

/** Fail closed on any corrupt content hash or non-Project model origin in a v3 binding. */
export const validateRetainedModels = (binding: BoundInstructionBinding): void => {
  for (const method of binding.methods) {
    if (
      [method.prompt, ...method.skills].some((part) => sha256(new TextEncoder().encode(part.markdown)) !== part.sha256)
    ) {
      throw new TypeError("retained instruction method content hash mismatch");
    }
    if (!isModelRef(method.model) || !isProjectMethodOrigin(method.modelOrigin)) {
      throw new TypeError("retained instruction binding has a corrupt Project model selection");
    }
  }
};

/** Write an immutable Project-qualified v3 root binding in the Run decision transaction. */
export const recordInstructionBinding = (
  runtime: CoordinatorRuntime,
  run: Run,
  value: Omit<InstructionBindingV3, "version" | "runId">,
): EvidenceRef => {
  const binding = InstructionBindingV3Schema.parse({
    version: 3,
    runId: run.id,
    ...value,
  });
  assertRootBindingIdentity(runtime, binding, run, value.approvalId);
  validateRetainedModels(binding);
  const ref = writeRunEvidence(
    runtime,
    run.id,
    INSTRUCTION_BINDING_PATH,
    new TextEncoder().encode(`${canonicalJson(binding)}\n`),
    "application/json",
  );
  appendRunEvent(runtime, run.id, {
    tag: "PROVIDER_DIAGNOSTICS_RECORDED",
    evidence: [ref],
  });
  return ref;
};

/** The causal identity a non-root reference must consume from its root binding. */
export type InstructionBindingReferenceInput = Readonly<{
  workItemId: WorkItemId;
  approvalId: ApprovalId;
  executionTaskId: ExecutionTaskId;
  rootRunId: RunId;
  binding: EvidenceRef;
  kind: WorkItemKind;
  stage: InstructionStage;
  role: RunRole;
  qa: boolean;
}>;

/** Write a non-root Run's strict v3 reference to the exact retained root binding. */
export const recordInstructionBindingReference = (
  runtime: CoordinatorRuntime,
  run: Run,
  value: InstructionBindingReferenceInput,
): EvidenceRef => {
  const { workItemId, approvalId, rootRunId, binding, kind, stage, role, qa } = value;
  if (rootRunId === run.id) throw new TypeError("retained instruction binding reference cannot root at itself");
  const root = getRun(runtime, rootRunId);
  if (
    root.workItemId !== run.workItemId ||
    root.executionTaskId !== run.executionTaskId ||
    root.baselineCommit !== run.baselineCommit ||
    root.attempt >= run.attempt
  ) {
    throw new TypeError("retained instruction binding reference root belongs to another causal chain");
  }
  const rootRef = evidenceRefAtPath(runtime, root.id, INSTRUCTION_BINDING_PATH);
  if (rootRef === null || canonicalJson(rootRef) !== canonicalJson(binding)) {
    throw new TypeError("retained instruction binding reference does not resolve to its root evidence");
  }
  const rootBinding = readInstructionBindingRoot(runtime, root, approvalId);
  const method = findBoundMethod(rootBinding.methods, value);
  const project = bindingProjectIdentity(rootBinding);
  if (!isModelRef(method.model) || !isProjectMethodOrigin(method.modelOrigin)) {
    throw new TypeError("v3 root has no Project-qualified retained model for its linked Run");
  }
  // The v3 grammar carries the root through its binding EvidenceRef, not
  // through the v1/v2 root/approval/task fields.
  const reference = InstructionBindingReferenceV3Schema.parse({
    version: 3,
    runId: run.id,
    workItemId,
    binding,
    projectId: project.projectId,
    repositoryRoot: project.repositoryRoot,
    kind,
    stage,
    role,
    qa,
    model: method.model,
    modelOrigin: method.modelOrigin,
  });
  if (
    reference.runId !== run.id ||
    reference.workItemId !== run.workItemId ||
    reference.kind !== kind ||
    reference.role !== run.role ||
    reference.stage !== run.stage ||
    reference.qa !== qa ||
    reference.projectId !== project.projectId ||
    reference.repositoryRoot !== project.repositoryRoot ||
    canonicalJson(reference.model) !== canonicalJson(method.model) ||
    reference.modelOrigin !== method.modelOrigin
  ) {
    throw new TypeError("v3 instruction binding reference does not consume its root Project selection");
  }
  const ref = writeRunEvidence(
    runtime,
    run.id,
    INSTRUCTION_BINDING_REFERENCE_PATH,
    new TextEncoder().encode(`${canonicalJson(reference)}\n`),
    "application/json",
  );
  appendRunEvent(runtime, run.id, {
    tag: "PROVIDER_DIAGNOSTICS_RECORDED",
    evidence: [ref],
  });
  return ref;
};

/** Resolve original ownership from persisted task membership, never from binding claims or current Approval. */
export const originalInstructionApprovalId = (runtime: CoordinatorRuntime, run: Run): ApprovalId | null => {
  if (run.role === "STAGE" && run.executionTaskId === null) return null;
  if (run.executionTaskId === null || run.role === "STAGE") {
    throw new TypeError("selected Run has no valid execution-task owner");
  }
  const approvals = loadApprovalsForWorkItem(runtime.database, run.workItemId).filter((approval) =>
    loadTaskStatesForApproval(runtime.database, approval.id).some(([taskId]) => taskId === run.executionTaskId),
  );
  if (approvals.length !== 1 || approvals[0]?.baselineCommit !== run.baselineCommit) {
    throw new TypeError("selected Run has no unique original Approval");
  }
  return approvals[0]?.id;
};

const assertRootBindingIdentity = (
  runtime: CoordinatorRuntime,
  binding: BoundInstructionBinding,
  run: Run,
  approvalId: ApprovalId | null,
): void => {
  if (
    originalInstructionApprovalId(runtime, run) !== approvalId ||
    binding.runId !== run.id ||
    binding.workItemId !== run.workItemId ||
    !sameNullable(binding.approvalId, approvalId) ||
    !sameNullable(binding.executionTaskId, run.executionTaskId) ||
    binding.baselineCommit !== run.baselineCommit
  ) {
    throw new TypeError("retained instruction binding identity does not match its Run");
  }
  const workItem = loadWorkItems(runtime.database).find((candidate) => candidate.id === run.workItemId);
  if (
    workItem === undefined ||
    binding.projectId !== workItem.projectId ||
    binding.repositoryRoot !== workItem.repositoryRoot
  ) {
    throw new TypeError("v3 instruction binding Project identity does not match its WorkItem");
  }
};

/** Resolve the one strict v3 root Run a retained reference points at. */
const referenceRootRun = (runtime: CoordinatorRuntime, run: Run, reference: BoundInstructionBindingReference): Run => {
  const history =
    run.executionTaskId === null
      ? loadRunsForWorkItem(runtime.database, run.workItemId)
      : loadRunsForExecutionTask(runtime.database, run.executionTaskId);
  const roots = history.filter((candidate) => {
    if (candidate.attempt >= run.attempt) return false;
    const ref = evidenceRefAtPath(runtime, candidate.id, INSTRUCTION_BINDING_PATH);
    return ref !== null && canonicalJson(ref) === canonicalJson(reference.binding);
  });
  if (roots.length !== 1) {
    throw new TypeError("v3 reference does not resolve to one retained root Run");
  }
  return roots[0]!;
};

const parseBoundBinding = (bytes: Uint8Array): BoundInstructionBinding =>
  InstructionBindingV3Schema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));

const parseBoundReference = (bytes: Uint8Array): BoundInstructionBindingReference =>
  InstructionBindingReferenceV3Schema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));

/**
 * Resolve the exact retained root binding for a Run. Root Runs carry the
 * binding itself; every other Run carries a validated reference to its root.
 * Missing, ambiguous, corrupt or mismatched evidence fails closed.
 */
export const readInstructionBindingRoot = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId | null,
): BoundInstructionBinding => {
  const direct = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_PATH);
  if (direct !== null) {
    if (evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH) !== null) {
      throw new TypeError("Run has both a root binding and a binding reference");
    }
    const binding = parseBoundBinding(readEvidenceRef(runtime, run.id, direct));
    assertRootBindingIdentity(runtime, binding, run, approvalId);
    validateRetainedModels(binding);
    return binding;
  }
  const referenceRef = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH);
  if (referenceRef === null) {
    throw new TypeError(`governed instruction binding is missing for Run ${run.id}`);
  }
  const reference = parseBoundReference(readEvidenceRef(runtime, run.id, referenceRef));
  if (reference.runId !== run.id || reference.workItemId !== run.workItemId) {
    throw new TypeError("retained v3 instruction binding reference identity does not match its Run");
  }
  const root = referenceRootRun(runtime, run, reference);
  if (
    root.workItemId !== run.workItemId ||
    !sameNullable(root.executionTaskId, run.executionTaskId) ||
    root.baselineCommit !== run.baselineCommit ||
    root.attempt >= run.attempt ||
    originalInstructionApprovalId(runtime, run) !== approvalId
  ) {
    throw new TypeError("retained instruction binding root belongs to another causal chain");
  }
  const rootRef = evidenceRefAtPath(runtime, root.id, INSTRUCTION_BINDING_PATH);
  if (rootRef === null || canonicalJson(rootRef) !== canonicalJson(reference.binding)) {
    throw new TypeError("retained instruction binding reference does not resolve to its root evidence");
  }
  const binding = parseBoundBinding(readEvidenceRef(runtime, root.id, rootRef));
  assertRootBindingIdentity(runtime, binding, root, approvalId);
  validateRetainedModels(binding);
  const method = findBoundMethod(binding.methods, reference);
  const project = bindingProjectIdentity(binding);
  if (
    reference.role !== run.role ||
    reference.stage !== run.stage ||
    reference.projectId !== project.projectId ||
    reference.repositoryRoot !== project.repositoryRoot ||
    canonicalJson(reference.model) !== canonicalJson(method.model) ||
    !isProjectMethodOrigin(reference.modelOrigin) ||
    reference.modelOrigin !== method.modelOrigin
  ) {
    throw new TypeError("v3 reference does not consume the root Project-qualified selection");
  }
  return binding;
};

/** Locate the retained root binding for a task's causal chain, if one exists. */
export const findTaskInstructionBindingRoot = (
  runtime: CoordinatorRuntime,
  history: readonly Run[],
): { root: Run; ref: EvidenceRef } | null => {
  let found: { root: Run; ref: EvidenceRef } | null = null;
  for (const candidate of history) {
    const ref = evidenceRefAtPath(runtime, candidate.id, INSTRUCTION_BINDING_PATH);
    if (ref === null) continue;
    if (found !== null) {
      throw new TypeError("multiple retained instruction binding roots exist for one task chain");
    }
    found = { root: candidate, ref };
  }
  return found;
};

/** Whether a Run carries a governed binding (root or reference) at all. */
export const hasInstructionBinding = (runtime: CoordinatorRuntime, run: Run): boolean =>
  evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_PATH) !== null ||
  evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH) !== null;

/** Resolve the exact retained method for one Run/turn; never reads current config. */
export const resolveBoundInstructionMethod = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId | null,
  key: Readonly<{
    kind: WorkItemKind;
    stage: InstructionStage;
    role: RunRole;
    qa: boolean;
  }>,
): InstructionMethodV3 => {
  const binding = readInstructionBindingRoot(runtime, run, approvalId);
  const referenceRef = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH);
  if (referenceRef !== null) {
    const reference = parseBoundReference(readEvidenceRef(runtime, run.id, referenceRef));
    if (
      reference.kind !== key.kind ||
      reference.stage !== key.stage ||
      reference.role !== key.role ||
      reference.qa !== key.qa
    ) {
      throw new TypeError("retained instruction binding reference has the wrong method key");
    }
  }
  return findBoundMethod(binding.methods, key);
};

/** The exact root binding EvidenceRef and root Run identity for a bound Run. */
export const instructionBindingEvidenceForRun = (
  runtime: CoordinatorRuntime,
  run: Run,
): { ref: EvidenceRef; rootRunId: RunId } | null => {
  const direct = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_PATH);
  if (direct !== null) return { ref: direct, rootRunId: run.id };
  const referenceRef = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH);
  if (referenceRef === null) return null;
  const reference = parseBoundReference(readEvidenceRef(runtime, run.id, referenceRef));
  return { ref: reference.binding, rootRunId: referenceRootRun(runtime, run, reference).id };
};

export const assertProviderBindingRoot = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId | null,
  binding: Readonly<{ ref: EvidenceRef; rootRunId: RunId }>,
): BoundProjectIdentity => {
  const retained = instructionBindingEvidenceForRun(runtime, run);
  if (retained === null || canonicalJson(retained) !== canonicalJson(binding)) {
    throw new TypeError("provider evidence does not identify the Run's retained binding");
  }
  return bindingProjectIdentity(readInstructionBindingRoot(runtime, run, approvalId));
};

/**
 * Provider boundary guard: a v3 Run's selected model must be the exact model
 * retained in its root binding for that Run's method, and that binding's
 * Project identity must match its WorkItem. No global or foreign-Project
 * model can pass.
 */
export const assertProviderProjectModel = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId | null,
  binding: Readonly<{ ref: EvidenceRef; rootRunId: RunId }>,
  selectedModel: RetainedModelSelection | null,
): BoundProjectIdentity => {
  const project = assertProviderBindingRoot(runtime, run, approvalId, binding);
  if (selectedModel === null)
    throw new TypeError("v3 Run requires its retained Project model at the provider boundary");
  const root = getRun(runtime, binding.rootRunId);
  const rootBinding = readInstructionBindingRoot(runtime, root, approvalId);
  const admitted = rootBinding.methods.filter((method) => method.stage === run.stage && method.role === run.role);
  if (
    admitted.length === 0 ||
    !admitted.some(
      (method) => isModelRef(method.model) && canonicalJson(method.model) === canonicalJson(selectedModel.model),
    )
  ) {
    throw new TypeError("provider model is not the Run's retained Project-qualified model");
  }
  return project;
};

export type CapturedModelSelection = Readonly<{
  model: OpenCodeModelRef;
  origin: InstructionModelOrigin;
}>;

const capturedModelSelection = (event: Parameters<ProviderInvocationCapture>[0]): CapturedModelSelection | null =>
  event.model !== undefined && event.modelOrigin !== undefined
    ? {
        model: OpenCodeModelRefSchema.parse(event.model),
        origin: InstructionModelOriginSchema.parse(event.modelOrigin),
      }
    : event.model === undefined && event.modelOrigin === undefined
      ? null
      : (() => {
          throw new TypeError("provider evidence model selection is incomplete");
        })();

export const assertCapturedModel = (
  event: Parameters<ProviderInvocationCapture>[0],
  selectedModel: RetainedModelSelection | null,
): void => {
  const captured = capturedModelSelection(event);
  if (
    selectedModel === null
      ? captured !== null
      : captured === null ||
        canonicalJson(captured.model) !== canonicalJson(selectedModel.model) ||
        captured.origin !== selectedModel.origin
  ) {
    throw new TypeError("provider evidence model does not match retained instruction binding");
  }
};

/** Read-only retained model selections for every bound method of one Run. */
export const readRunModelSelection = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId | null,
): readonly {
  kind: WorkItemKind;
  stage: InstructionStage;
  role: RunRole;
  qa: boolean;
  selectedModel: OpenCodeModelRef | null;
  origin: InstructionModelOrigin | "NONE";
}[] => {
  if (!hasInstructionBinding(runtime, run)) return [];
  const binding = readInstructionBindingRoot(runtime, run, approvalId);
  const referenceRef = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH);
  const reference = referenceRef === null ? null : parseBoundReference(readEvidenceRef(runtime, run.id, referenceRef));
  const qa =
    approvalId === null
      ? false
      : (() => {
          const taskRuns = loadRunsForExecutionTask(runtime.database, run.executionTaskId!);
          const events = taskRuns.flatMap((candidate) => listRunEvents(runtime, candidate.id));
          return (
            linkedSubmission(run, taskRuns, events, loadCandidateReviewEvents(runtime.database, approvalId)) !== null
          );
        })();
  const methods =
    reference === null
      ? binding.methods.filter((method) => method.stage === run.stage && method.role === run.role && method.qa === qa)
      : [findBoundMethod(binding.methods, reference)];
  if (methods.length !== 1 || methods[0]?.qa !== qa) {
    throw new TypeError("retained method does not identify the exact ordinary or QA Run");
  }
  return methods.map((method) => {
    const selected = resolveRetainedModelForRun(runtime, run, approvalId, method);
    return {
      kind: method.kind,
      stage: method.stage,
      role: method.role,
      qa: method.qa,
      selectedModel: selected?.model ?? null,
      origin: selected?.origin ?? "NONE",
    };
  });
};

/**
 * The one read-only model-selection inspection producer. It serves exactly one
 * object at the existing evidence endpoint: the current Project-effective
 * RunInstructionProvenance derived only from this Run's retained v3 binding
 * and its own bound method, or the anchored read-only historical carrier for a
 * verified converted Run. No array response, no current-Settings derivation,
 * no fallback and no continuation grant.
 */
export const readRunModelSelectionInspection = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId | null,
): RunModelSelectionInspection => {
  if (hasInstructionBinding(runtime, run)) {
    const binding = readInstructionBindingRoot(runtime, run, approvalId);
    const referenceRef = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH);
    const reference =
      referenceRef === null ? null : parseBoundReference(readEvidenceRef(runtime, run.id, referenceRef));
    const qa =
      approvalId === null
        ? false
        : (() => {
            const taskRuns = loadRunsForExecutionTask(runtime.database, run.executionTaskId!);
            const events = taskRuns.flatMap((candidate) => listRunEvents(runtime, candidate.id));
            return (
              linkedSubmission(run, taskRuns, events, loadCandidateReviewEvents(runtime.database, approvalId)) !== null
            );
          })();
    const methods =
      reference === null
        ? binding.methods.filter((method) => method.stage === run.stage && method.role === run.role && method.qa === qa)
        : [findBoundMethod(binding.methods, reference)];
    if (methods.length !== 1 || methods[0]?.qa !== qa) {
      // A requested historical inspection with unprovable retained provenance is
      // typed unavailable, never an empty successful history or a generic 409.
      historicalInspectionUnavailable("retained method does not identify the exact ordinary or QA Run");
    }
    const method = methods[0]!;
    return runInstructionProvenance({
      runId: run.id,
      configurationSha256: binding.configurationSha256,
      selected: {
        method: {
          kind: method.kind,
          stage: method.stage,
          role: method.role,
          qa: method.qa,
          model: method.model,
          modelOrigin: method.modelOrigin,
          prompt: method.prompt,
          skills: method.skills,
        },
        projectId: binding.projectId,
        repositoryRoot: binding.repositoryRoot,
        concerns: method.concerns,
        modelOrigin: method.modelOrigin,
      },
    });
  }
  // No strict current-v3 binding: only the fail-closed, SHA-anchored historical
  // reader may admit a read-only provenance object. Absent, corrupt or
  // unprovable data throws HISTORICAL_INSPECTION_UNAVAILABLE there.
  return readHistoricalRunProvenance(runtime, run);
};

export type InstructionModelReadinessAssignment = Readonly<{
  kind: WorkItemKind;
  stage: InstructionStage;
  role: RunRole;
  qa: boolean;
  selectedModel: OpenCodeModelRef | null;
  origin: InstructionModelOrigin | "MISSING";
}>;

export type InstructionModelReadinessChain = Readonly<{
  workItemId: WorkItemId;
  executionTaskId: ExecutionTaskId | null;
  rootRunId: RunId;
  status: Run["status"];
  kind: WorkItemKind;
  stage: InstructionStage;
  role: RunRole;
  qa: boolean;
  selectedModel: OpenCodeModelRef | null;
  origin: InstructionModelOrigin | "NONE";
  /** A new chain of this exact key would resolve to the current edited value. */
  wouldUseEditedValue: boolean;
}>;

export type InstructionModelReadiness = Readonly<{
  configuredDefault: OpenCodeModelRef | null;
  assignments: readonly InstructionModelReadinessAssignment[];
  retainedChains: readonly InstructionModelReadinessChain[];
}>;

/**
 * The one Project-qualified readiness projection, released to Settings. The
 * current effective value comes only from the S-01 pure selector for the exact
 * registered ProjectId + canonical root; a missing selection stays local.
 *
 * P6 §35.3/§35.12: current configuration and admission reads must depend only
 * on current admissible configuration and the exact operation's evidence.
 * Traversing retained Run chains is a separate historical inspection; callers
 * that perform that inspection pass `inspectRetainedChains: true`. All other
 * callers (Settings projection, readiness/admission) pass false so a malformed,
 * missing or disputed historical carrier cannot poison current configuration.
 */
export type ProjectInstructionModelReadinessOptions = Readonly<{
  inspectRetainedChains?: boolean;
}>;

export const projectInstructionModelReadiness = (
  runtime: CoordinatorRuntime,
  config: AgentInstructionsConfigV3,
  project: BoundProjectIdentity,
  options: ProjectInstructionModelReadinessOptions = {},
): InstructionModelReadiness => {
  const readiness = projectModelReadiness({
    config,
    projectId: project.projectId,
    repositoryRoot: project.repositoryRoot,
  });
  const configuredDefault = readiness.configuredDefault;
  const assignments: InstructionModelReadinessAssignment[] = readiness.assignments.map((assignment) => ({
    kind: assignment.kind,
    stage: assignment.stage,
    role: assignment.role,
    qa: assignment.qa,
    selectedModel: assignment.selectedModel,
    origin: assignment.origin,
  }));
  const effectiveFor = (
    key: Readonly<{
      kind: WorkItemKind;
      stage: InstructionStage;
      role: RunRole;
      qa: boolean;
    }>,
  ): Readonly<{ model: OpenCodeModelRef; origin: InstructionModelOrigin }> | null => {
    try {
      const selected = selectProjectEffectiveMethod({
        config,
        projectId: project.projectId,
        repositoryRoot: project.repositoryRoot,
        ...key,
        concernIds: null,
        sha256Text: (text) => sha256(new TextEncoder().encode(text)),
      });
      if (selected.method.model === undefined) return null;
      return {
        model: selected.method.model,
        origin: projectOriginToInstructionOrigin(selected.modelOrigin),
      };
    } catch {
      return null;
    }
  };

  const retainedChains: InstructionModelReadinessChain[] = [];
  if (options.inspectRetainedChains !== false) {
    for (const workItem of loadWorkItems(runtime.database)) {
      if (workItem.projectId !== project.projectId || workItem.repositoryRoot !== project.repositoryRoot) continue;
      const runs = [...loadRunsForWorkItem(runtime.database, workItem.id)].sort((a, b) => a.attempt - b.attempt);
      const byId = new Map(runs.map((run) => [run.id, run]));
      const chainKeys = new Map<RunId, RunId | ExecutionTaskId>();
      const chains = new Map<RunId | ExecutionTaskId, Run[]>();
      const continued = new Set<RunId>();
      for (const run of runs) {
        let key: RunId | ExecutionTaskId = run.executionTaskId ?? run.id;
        if (run.role === "STAGE") {
          const starts = listRunEvents(runtime, run.id).filter((event) => event.event.tag === "STAGE_STARTED");
          if (starts.length > 1 || (hasInstructionBinding(runtime, run) && starts.length !== 1)) {
            throw new TypeError("ambiguous or missing retained STAGE chain start");
          }
          const start = starts[0]?.event;
          if (
            start?.tag === "STAGE_STARTED" &&
            (start.stage !== run.stage || start.mode !== run.mode || start.contextHash !== run.contextHash)
          ) {
            throw new TypeError("retained STAGE start does not identify its Run");
          }
          if (start?.tag === "STAGE_STARTED" && start.continuedFromRunId !== undefined) {
            const predecessor = byId.get(start.continuedFromRunId);
            const predecessorKey = chainKeys.get(start.continuedFromRunId);
            if (
              predecessor === undefined ||
              predecessorKey === undefined ||
              predecessor.role !== "STAGE" ||
              predecessor.stage !== run.stage ||
              predecessor.attempt >= run.attempt ||
              predecessor.endedAt === null ||
              predecessor.endedAt > run.startedAt ||
              continued.has(predecessor.id)
            ) {
              throw new TypeError("retained STAGE continuation does not identify its predecessor chain");
            }
            continued.add(predecessor.id);
            key = predecessorKey;
          }
        }
        chainKeys.set(run.id, key);
        const chain = chains.get(key) ?? [];
        chain.push(run);
        chains.set(key, chain);
      }
      for (const chain of chains.values()) {
        const stageChain = chain[0]?.role === "STAGE";
        const root = stageChain
          ? [...chain].reverse().find((run) => evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_PATH) !== null)
          : findTaskInstructionBindingRoot(runtime, chain)?.root;
        if (root === undefined) {
          if (chain.some((run) => hasInstructionBinding(runtime, run))) {
            throw new TypeError("retained chain references a missing root");
          }
          continue; // pre-binding history has no retained model claim
        }
        const approvalId = originalInstructionApprovalId(runtime, root);
        const binding = readInstructionBindingRoot(runtime, root, approvalId);
        const observations = chain.flatMap((member) => {
          if (!hasInstructionBinding(runtime, member)) return [];
          const memberBinding = readInstructionBindingRoot(runtime, member, approvalId);
          if (stageChain) {
            const start = listRunEvents(runtime, member.id).find((event) => event.event.tag === "STAGE_STARTED");
            if (start?.event.tag !== "STAGE_STARTED") {
              throw new TypeError("retained STAGE binding disagrees with its continuation lineage");
            }
            const lineageOk = memberBinding.origin === "NEW_STAGE";
            if (!lineageOk) {
              throw new TypeError("retained STAGE binding disagrees with its continuation lineage");
            }
            if (start.event.continuedFromRunId !== undefined) {
              const predecessor = byId.get(start.event.continuedFromRunId)!;
              if (hasInstructionBinding(runtime, predecessor)) {
                const prior = readInstructionBindingRoot(runtime, predecessor, null);
                const priorMethod = prior.methods[0];
                const method = memberBinding.methods[0];
                if (
                  priorMethod === undefined ||
                  method === undefined ||
                  prior.methods.length !== 1 ||
                  memberBinding.methods.length !== 1 ||
                  prior.configurationSha256 !== memberBinding.configurationSha256 ||
                  canonicalJson(priorMethod.prompt) !== canonicalJson(method.prompt) ||
                  canonicalJson(priorMethod.skills) !== canonicalJson(method.skills) ||
                  priorMethod.kind !== method.kind ||
                  priorMethod.stage !== method.stage ||
                  priorMethod.role !== method.role ||
                  priorMethod.qa !== method.qa ||
                  canonicalJson(priorMethod.model) !== canonicalJson(method.model) ||
                  priorMethod.modelOrigin !== method.modelOrigin
                ) {
                  throw new TypeError("retained STAGE continuation changed its method or selected model");
                }
              }
            }
          } else if (memberBinding.runId !== root.id) {
            throw new TypeError("retained task member refers to a different root");
          }
          return readRunModelSelection(runtime, member, approvalId);
        });
        const status = chain[chain.length - 1]?.status;
        for (const method of binding.methods) {
          const selected = observations.filter(
            (value) =>
              value.kind === method.kind &&
              value.stage === method.stage &&
              value.role === method.role &&
              value.qa === method.qa &&
              value.selectedModel !== null,
          );
          const retained = {
            model: method.model,
            origin: projectOriginToInstructionOrigin(method.modelOrigin),
          };
          if (selected.some((value) => canonicalJson(value.selectedModel) !== canonicalJson(retained.model))) {
            throw new TypeError("retained chain contains conflicting selected models");
          }
          const current = effectiveFor(method);
          retainedChains.push({
            workItemId: workItem.id,
            executionTaskId: root.executionTaskId,
            rootRunId: root.id,
            status,
            kind: method.kind,
            stage: method.stage,
            role: method.role,
            qa: method.qa,
            selectedModel: retained.model,
            origin: retained.origin,
            wouldUseEditedValue:
              current !== null &&
              (canonicalJson(retained.model) !== canonicalJson(current.model) || retained.origin !== current.origin),
          });
        }
      }
    }
  }
  return { configuredDefault, assignments, retainedChains };
};

/** The one strict v3 retained model for a Run/turn; no legacy proof fallback. */
export const resolveRetainedModelForRun = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId | null,
  key: Readonly<{
    kind: WorkItemKind;
    stage: InstructionStage;
    role: RunRole;
    qa: boolean;
  }>,
): RetainedModelSelection | null => {
  if (!hasInstructionBinding(runtime, run)) return null;
  const method = resolveBoundInstructionMethod(runtime, run, approvalId, key);
  const referenceRef = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH);
  if (referenceRef !== null) {
    const reference = parseBoundReference(readEvidenceRef(runtime, run.id, referenceRef));
    if (
      !isModelRef(method.model) ||
      !isProjectMethodOrigin(method.modelOrigin) ||
      canonicalJson(reference.model) !== canonicalJson(method.model) ||
      reference.modelOrigin !== method.modelOrigin
    ) {
      throw new TypeError("v3 Run reference does not consume its immutable Project model");
    }
  }
  if (!isModelRef(method.model) || !isProjectMethodOrigin(method.modelOrigin)) {
    throw new TypeError("retained v3 method has no Project-qualified model");
  }
  return { model: method.model, origin: projectOriginToInstructionOrigin(method.modelOrigin) };
};
