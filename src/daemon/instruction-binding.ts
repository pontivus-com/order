import { projectModelReadiness, selectProjectEffectiveMethod } from "../core/agent-instructions.ts";
import { linkedSubmission } from "../core/candidate-verification";
import { canonicalJson } from "../core/canonical.ts";
import {
  type AbsoluteDirectoryPath,
  type AgentInstructionsConfigV3,
  type ApprovalId,
  type EvidenceRef,
  type ExecutionTaskId,
  evidenceRefsInPayload,
  type InstructionBinding,
  type InstructionBindingReference,
  InstructionBindingReferenceSchema,
  type InstructionBindingReferenceV3,
  InstructionBindingReferenceV3Schema,
  InstructionBindingSchema,
  type InstructionBindingV3,
  InstructionBindingV3Schema,
  type InstructionMethod,
  type InstructionMethodV3,
  type InstructionModelOrigin,
  type InstructionStage,
  type ModelSelectionOrigin,
  ModelSelectionOriginSchema,
  type OpenCodeModelRef,
  OpenCodeModelRefSchema,
  type ProjectId,
  type ProjectMethodOrigin,
  ProviderDiagnosticRecordSchema,
  ProviderPreparedRequestSchema,
  ProviderSubmissionSchema,
  type Run,
  type RunId,
  type RunRole,
  type WorkItemId,
  type WorkItemKind,
} from "../core/contracts.ts";
import { formatRepairPromptId, openCodePromptId, type ProviderInvocationCapture } from "../shell/opencode-turn.ts";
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
  parseStrictJson,
  providerCaptureAtPath,
  readEvidenceRef,
  readRequiredTextEvidence,
  writeRunEvidence,
} from "./run-evidence.ts";
import { isProviderTurnTrigger } from "./run-history.ts";
import type { CoordinatorRuntime } from "./runtime.ts";

const INSTRUCTION_BINDING_PATH = "instructions/binding.json";

const INSTRUCTION_BINDING_REFERENCE_PATH = "instructions/binding-reference.json";

export const sameNullable = <T>(left: T | null, right: T | null): boolean => left === right;

/** The exact registered Project identity bound once into a v3 Run binding. */
export type BoundProjectIdentity = Readonly<{
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath;
}>;

/** A retained method: historical v1/v2 bytes or the strict Project-qualified v3 bytes. */
export type BoundInstructionMethod = InstructionMethod | InstructionMethodV3;

/** A retained root binding: historical v1/v2 or the strict v3 Project binding. */
export type BoundInstructionBinding = InstructionBinding | InstructionBindingV3;

/** A retained non-root reference: historical v1/v2 or the strict v3 reference. */
export type BoundInstructionBindingReference = InstructionBindingReference | InstructionBindingReferenceV3;

/**
 * The one key-based lookup over a retained method set. It never re-resolves a
 * selection: it only locates the immutable method already bound in the root.
 */
const findBoundMethod = (
  methods: readonly BoundInstructionMethod[],
  key: Readonly<{ kind: WorkItemKind; stage: InstructionStage; role: RunRole; qa: boolean }>,
): BoundInstructionMethod => {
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

/** The exact model reference and origin retained with a governed method binding. */
export type RetainedModelSelection = Readonly<{
  model: OpenCodeModelRef;
  origin: ModelSelectionOrigin;
}>;

/** Extract the immutable Project identity from a v3 binding, or null for historical v1/v2 bytes. */
export const bindingProjectIdentity = (binding: BoundInstructionBinding): BoundProjectIdentity | null =>
  binding.version === 3
    ? { projectId: binding.projectId, repositoryRoot: binding.repositoryRoot }
    : null;

export const isModelRef = (value: unknown): value is OpenCodeModelRef =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { providerID?: unknown }).providerID === "string" &&
  (value as { providerID: string }).providerID.length > 0 &&
  typeof (value as { id?: unknown }).id === "string" &&
  (value as { id: string }).id.length > 0;

export const isModelOrigin = (value: unknown): value is ModelSelectionOrigin =>
  ModelSelectionOriginSchema.safeParse(value).success;

export const isProjectMethodOrigin = (value: unknown): value is ProjectMethodOrigin =>
  value === "PROJECT_ASSIGNMENT" || value === "PROJECT_DEFAULT";

/**
 * D06.2 fail-closed guard. Chains bound before model selection (and legacy
 * first admissions) keep their D05.3 binding law and carry no fabricated
 * historical model claim, so a wholly absent selection is admitted. A
 * partially present, malformed or corrupt selection fails closed.
 */
export const validateRetainedModels = (binding: BoundInstructionBinding): void => {
  for (const method of binding.methods) {
    if (
      [method.prompt, ...method.skills].some((part) => sha256(new TextEncoder().encode(part.markdown)) !== part.sha256)
    ) {
      throw new TypeError("retained instruction method content hash mismatch");
    }
    const record = method as { model?: unknown; modelOrigin?: unknown };
    if (record.model === undefined && record.modelOrigin === undefined) continue;
    // v3 binds Project-scoped origins; v1/v2 retain the historical provider/legacy vocabulary.
    const originIsValid =
      binding.version === 3 ? isProjectMethodOrigin(record.modelOrigin) : isModelOrigin(record.modelOrigin);
    if (!isModelRef(record.model) || !originIsValid) {
      throw new TypeError("retained instruction binding has a corrupt model selection");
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

/** Write a non-root Run's reference to the exact retained root binding. */
export const recordInstructionBindingReference = (
  runtime: CoordinatorRuntime,
  run: Run,
  value: Omit<InstructionBindingReference, "version" | "runId">,
  legacy?: Readonly<{
    model: OpenCodeModelRef;
    modelOrigin: "LEGACY_PROVEN";
  }>,
): EvidenceRef => {
  const { workItemId, approvalId, executionTaskId, rootRunId, binding, kind, stage, role, qa } = value;
  const base = { runId: run.id, workItemId, approvalId, executionTaskId, rootRunId, binding, kind, stage, role, qa };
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
  let reference: BoundInstructionBindingReference;
  if (legacy !== undefined) {
    if (project !== null || method.model !== undefined) {
      throw new TypeError("legacy model evidence is only admitted for unbound historical roots");
    }
    validateLegacyReferenceSelection(runtime, run, {
      ...base,
      model: legacy.model,
      modelOrigin: legacy.modelOrigin,
    });
    reference = InstructionBindingReferenceSchema.parse({
      ...base,
      version: 2,
      model: legacy.model,
      modelOrigin: legacy.modelOrigin,
    });
  } else if (project !== null) {
    if (method.model === undefined || method.modelOrigin === undefined || !isProjectMethodOrigin(method.modelOrigin)) {
      throw new TypeError("v3 root has no Project-qualified retained model for its linked Run");
    }
    // The v3 grammar carries the root through its binding EvidenceRef, not
    // through the v1/v2 root/approval/task fields.
    const v3Base = {
      runId: base.runId,
      workItemId: base.workItemId,
      binding: base.binding,
      kind: base.kind,
      stage: base.stage,
      role: base.role,
      qa: base.qa,
    };
    reference = InstructionBindingReferenceV3Schema.parse({
      ...v3Base,
      version: 3,
      projectId: project.projectId,
      repositoryRoot: project.repositoryRoot,
      model: method.model,
      modelOrigin: method.modelOrigin,
    });
  } else {
    if (method.model === undefined) {
      throw new TypeError("legacy root has no retained model for a new reference");
    }
    reference = InstructionBindingReferenceSchema.parse({ ...base, version: 1 });
  }
  if (
    reference.runId !== run.id ||
    reference.workItemId !== run.workItemId ||
    (reference.version !== 3 && reference.rootRunId !== root.id) ||
    reference.kind !== kind ||
    reference.role !== run.role ||
    reference.stage !== run.stage ||
    reference.qa !== qa
  ) {
    throw new TypeError("retained instruction binding reference does not match its Run");
  }
  if (reference.version !== 3 && reference.executionTaskId !== run.executionTaskId) {
    throw new TypeError("retained instruction binding reference owner does not match its Run");
  }
  if (reference.version === 3) {
    if (
      reference.projectId !== project!.projectId ||
      reference.repositoryRoot !== project!.repositoryRoot ||
      canonicalJson(reference.model) !== canonicalJson(method.model) ||
      reference.modelOrigin !== method.modelOrigin
    ) {
      throw new TypeError("v3 reference does not consume the root Project-qualified selection");
    }
  } else if (reference.version === 2) {
    if (method.model !== undefined) {
      throw new TypeError("legacy reference requires an unbound historical root method");
    }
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
  if (binding.version === 3) {
    const workItem = loadWorkItems(runtime.database).find((candidate) => candidate.id === run.workItemId);
    if (
      workItem === undefined ||
      binding.projectId !== workItem.projectId ||
      binding.repositoryRoot !== workItem.repositoryRoot
    ) {
      throw new TypeError("v3 instruction binding Project identity does not match its WorkItem");
    }
  }
};

/** Resolve the one root Run a retained reference points at, for v1/v2 or v3 grammar. */
const referenceRootRun = (
  runtime: CoordinatorRuntime,
  run: Run,
  reference: BoundInstructionBindingReference,
): Run => {
  if (reference.version !== 3) {
    const root = getRun(runtime, reference.rootRunId);
    if (root.id === run.id) throw new TypeError("retained instruction binding reference cannot root at itself");
    return root;
  }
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

const parseBoundBinding = (bytes: Uint8Array): BoundInstructionBinding => {
  const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (typeof value === "object" && value !== null && (value as { version?: unknown }).version === 3) {
    return InstructionBindingV3Schema.parse(value);
  }
  return InstructionBindingSchema.parse(value);
};

const parseBoundReference = (bytes: Uint8Array): BoundInstructionBindingReference => {
  const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (typeof value === "object" && value !== null && (value as { version?: unknown }).version === 3) {
    return InstructionBindingReferenceV3Schema.parse(value);
  }
  return InstructionBindingReferenceSchema.parse(value);
};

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
  if (
    reference.runId !== run.id ||
    (reference.version !== 3 && reference.rootRunId === run.id) ||
    reference.workItemId !== run.workItemId ||
    (reference.version !== 3 &&
      (!sameNullable(reference.approvalId, approvalId) || reference.executionTaskId !== run.executionTaskId))
  ) {
    throw new TypeError("retained instruction binding reference identity does not match its Run");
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
  if (reference.role !== run.role || reference.stage !== run.stage) {
    throw new TypeError("retained reference does not identify the admitted Run method");
  }
  if (reference.version === 3) {
    const project = bindingProjectIdentity(binding);
    if (
      project === null ||
      reference.projectId !== project.projectId ||
      reference.repositoryRoot !== project.repositoryRoot ||
      canonicalJson(reference.model) !== canonicalJson(method.model) ||
      !isProjectMethodOrigin(reference.modelOrigin) ||
      reference.modelOrigin !== method.modelOrigin
    ) {
      throw new TypeError("v3 reference does not consume the root Project-qualified selection");
    }
  } else if (reference.version === 2 && method.model !== undefined) {
    throw new TypeError("retained v2 reference requires an unbound historical root method");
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
): BoundInstructionMethod => {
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

/** Collect exact admitted-model observations, independently of a selected model claim. */
const legacyRunModelClaims = (
  runtime: CoordinatorRuntime,
  run: Run,
  binding: Readonly<{ ref: EvidenceRef; rootRunId: RunId }>,
): readonly OpenCodeModelRef[] => {
  const events = listRunEvents(runtime, run.id);
  const triggers = new Map(
    events
      .filter((event) => isProviderTurnTrigger(run, event))
      .map((event) => [openCodePromptId(run, event.id), event] as const),
  );
  const claims: OpenCodeModelRef[] = [];
  const refs = events.flatMap((event) => evidenceRefsInPayload(event.event));
  const preparedTurns = new Map<
    string,
    Readonly<{
      session: string;
      sequence: number;
    }>
  >();
  for (const path of new Set(refs.map((ref) => ref.relativePath))) {
    if (!/^provider\/[^/]+\/prepared\.json$/.test(path)) continue;
    const capture = providerCaptureAtPath(runtime, run, events, path);
    const prepared = parseStrictJson(readEvidenceRef(runtime, run.id, capture.ref), ProviderPreparedRequestSchema);
    const productiveId = openCodePromptId(run, prepared.triggeringRunEventId);
    const trigger = triggers.get(productiveId);
    if (
      prepared.runId !== run.id ||
      prepared.rootRunId !== binding.rootRunId ||
      prepared.bindingSha256 !== binding.ref.sha256 ||
      trigger === undefined ||
      trigger.id !== prepared.triggeringRunEventId ||
      capture.event.sequence <= trigger.sequence ||
      path !== `provider/${prepared.promptId}/prepared.json` ||
      prepared.promptId !== (prepared.kind === "PRODUCTIVE" ? productiveId : formatRepairPromptId(productiveId)) ||
      prepared.request.relativePath !== `provider/${prepared.promptId}/request.txt`
    ) {
      throw new TypeError("legacy prepared evidence has foreign Run or prompt lineage");
    }
    const request = providerCaptureAtPath(runtime, run, events, prepared.request.relativePath);
    if (request.event.id !== capture.event.id || canonicalJson(request.ref) !== canonicalJson(prepared.request)) {
      throw new TypeError("legacy prepared request is not linked in its capture event");
    }
    readRequiredTextEvidence(runtime, run.id, request.ref);
    if (prepared.kind === "FORMAT_REPAIR") {
      const productive = preparedTurns.get(productiveId);
      const submission = providerCaptureAtPath(runtime, run, events, `provider/${productiveId}/submitted.json`);
      const productiveCapture = providerCaptureAtPath(runtime, run, events, `provider/${productiveId}/prepared.json`);
      const confirmation = parseStrictJson(readEvidenceRef(runtime, run.id, submission.ref), ProviderSubmissionSchema);
      if (
        productive === undefined ||
        productive.session !== prepared.providerSessionId ||
        submission.event.sequence <= productive.sequence ||
        submission.event.sequence >= capture.event.sequence ||
        confirmation.runId !== run.id ||
        confirmation.promptId !== productiveId ||
        confirmation.status !== "CONFIRMED" ||
        confirmation.preparedSha256 !== productiveCapture.ref.sha256 ||
        evidenceRefAtPath(runtime, run.id, `provider/${productiveId}/submission-unconfirmed.json`) !== null
      ) {
        throw new TypeError("legacy format repair has no confirmed productive predecessor");
      }
    }
    preparedTurns.set(prepared.promptId, {
      session: prepared.providerSessionId,
      sequence: capture.event.sequence,
    });
    if (prepared.version === 2) claims.push(prepared.admittedModel);
  }
  for (const path of new Set(refs.map((ref) => ref.relativePath))) {
    if (!/^provider\/[^/]+\/diagnostic\.json$/.test(path)) continue;
    const capture = providerCaptureAtPath(runtime, run, events, path);
    const diagnostic = parseStrictJson(readEvidenceRef(runtime, run.id, capture.ref), ProviderDiagnosticRecordSchema);
    const trigger = triggers.get(diagnostic.promptId);
    if (
      path !== `provider/${diagnostic.promptId}/diagnostic.json` ||
      trigger === undefined ||
      capture.event.sequence <= trigger.sequence
    ) {
      throw new TypeError("legacy diagnostic has foreign prompt lineage");
    }
    if (diagnostic.outcome !== "SUCCEEDED" || diagnostic.failurePhase !== null) continue;
    const prepared = preparedTurns.get(diagnostic.promptId);
    const session = prepared?.session ?? getRun(runtime, run.id).providerSessionId;
    if (
      session === null ||
      diagnostic.providerSessionId !== session ||
      (prepared !== undefined && capture.event.sequence <= prepared.sequence)
    ) {
      throw new TypeError("legacy successful diagnostic has no exact session proof");
    }
    claims.push(
      OpenCodeModelRefSchema.parse({
        providerID: diagnostic.providerId,
        id: diagnostic.modelId,
      }),
    );
  }
  return claims;
};

/** Recover actual model evidence from the exact legacy Run, never current settings. */
const proveLegacyRunModel = (
  runtime: CoordinatorRuntime,
  run: Run,
  binding: Readonly<{ ref: EvidenceRef; rootRunId: RunId }>,
  observedLegacyModel?: OpenCodeModelRef,
): OpenCodeModelRef => {
  const claims = [
    ...legacyRunModelClaims(runtime, run, binding),
    ...(observedLegacyModel === undefined ? [] : [OpenCodeModelRefSchema.parse(observedLegacyModel)]),
  ];
  const first = claims[0];
  if (first === undefined || claims.some((claim) => canonicalJson(claim) !== canonicalJson(first))) {
    throw new TypeError("legacy Run has no unique proved prior model");
  }
  return first;
};

const assertLegacyReferenceModelEvidence = (
  runtime: CoordinatorRuntime,
  run: Run,
  reference: Readonly<{
    binding: EvidenceRef;
    rootRunId: RunId;
    model: OpenCodeModelRef;
    modelOrigin: "LEGACY_PROVEN" | "LEGACY_DEFAULT";
  }>,
): void => {
  const claims = legacyRunModelClaims(runtime, run, {
    ref: reference.binding,
    rootRunId: reference.rootRunId,
  });
  if (
    (reference.modelOrigin === "LEGACY_PROVEN" && claims.length === 0) ||
    claims.some((claim) => canonicalJson(claim) !== canonicalJson(reference.model))
  ) {
    throw new TypeError("legacy reference model disagrees with actual admission evidence");
  }
};

/** D06.2/D06.3: resolve retained selection, or recover exact legacy Run proof. */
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
  observedLegacyModel?: OpenCodeModelRef,
): RetainedModelSelection | null => {
  if (!hasInstructionBinding(runtime, run)) return null;
  const method = resolveBoundInstructionMethod(runtime, run, approvalId, key);
  const referenceRef = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH);
  if (referenceRef !== null) {
    const reference = parseBoundReference(readEvidenceRef(runtime, run.id, referenceRef));
    if (reference.version === 3) {
      if (
        method.model === undefined ||
        !isProjectMethodOrigin(method.modelOrigin) ||
        canonicalJson(reference.model) !== canonicalJson(method.model) ||
        reference.modelOrigin !== method.modelOrigin
      ) {
        throw new TypeError("v3 Run reference does not consume its immutable Project model");
      }
      return { model: method.model, origin: projectOriginToInstructionOrigin(method.modelOrigin) };
    }
    if (reference.version === 2) {
      validateLegacyReferenceSelection(runtime, run, reference);
      assertLegacyReferenceModelEvidence(runtime, run, reference);
      return { model: reference.model, origin: reference.modelOrigin };
    }
  }
  if (method.model !== undefined && method.modelOrigin !== undefined) {
    return {
      model: method.model,
      origin: isProjectMethodOrigin(method.modelOrigin)
        ? projectOriginToInstructionOrigin(method.modelOrigin)
        : method.modelOrigin,
    };
  }
  return {
    model: proveLegacyRunModel(runtime, run, instructionBindingEvidenceForRun(runtime, run)!, observedLegacyModel),
    origin: "LEGACY_PROVEN",
  };
};

/** Derive the actual earlier admissions for this task and role/QA method. */
const priorLegacyRoleModel = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId,
  key: Readonly<{
    kind: WorkItemKind;
    stage: InstructionStage;
    role: RunRole;
    qa: boolean;
  }>,
): OpenCodeModelRef | null => {
  if (
    originalInstructionApprovalId(runtime, run) !== approvalId ||
    run.executionTaskId === null ||
    run.role !== key.role ||
    run.stage !== key.stage
  ) {
    throw new TypeError("legacy model selection has no exact admitted task and role");
  }
  const history = loadRunsForExecutionTask(runtime.database, run.executionTaskId).filter(
    (candidate) => candidate.attempt < run.attempt,
  );
  const events = history.flatMap((candidate) => listRunEvents(runtime, candidate.id));
  const qaHistory = loadCandidateReviewEvents(runtime.database, approvalId);
  const prior = history
    .filter(
      (candidate) =>
        candidate.role === key.role && (linkedSubmission(candidate, history, events, qaHistory) !== null) === key.qa,
    )
    .sort((left, right) => left.attempt - right.attempt);
  let model: OpenCodeModelRef | null = null;
  for (const candidate of prior) {
    resolveBoundInstructionMethod(runtime, candidate, approvalId, key);
    const referenceRef = evidenceRefAtPath(runtime, candidate.id, INSTRUCTION_BINDING_REFERENCE_PATH);
    const reference =
      referenceRef === null ? null : parseBoundReference(readEvidenceRef(runtime, candidate.id, referenceRef));
    if (reference?.version === 2) assertLegacyReferenceModelEvidence(runtime, candidate, reference);
    const next =
      reference?.version === 2
        ? reference.model
        : proveLegacyRunModel(runtime, candidate, instructionBindingEvidenceForRun(runtime, candidate)!);
    if (reference?.version === 2 && reference.modelOrigin !== (model === null ? "LEGACY_DEFAULT" : "LEGACY_PROVEN")) {
      throw new TypeError("legacy reference origin does not match prior role admission");
    }
    if (model !== null && canonicalJson(model) !== canonicalJson(next)) {
      throw new TypeError("legacy role has conflicting model evidence");
    }
    model = next;
  }
  return model;
};

const validateLegacyReferenceSelection = (
  runtime: CoordinatorRuntime,
  run: Run,
  reference: Readonly<{
    approvalId: ApprovalId;
    kind: WorkItemKind;
    stage: InstructionStage;
    role: RunRole;
    qa: boolean;
    model: OpenCodeModelRef;
    modelOrigin: "LEGACY_PROVEN" | "LEGACY_DEFAULT";
  }>,
): void => {
  const prior = priorLegacyRoleModel(runtime, run, reference.approvalId, reference);
  if (
    reference.modelOrigin !== (prior === null ? "LEGACY_DEFAULT" : "LEGACY_PROVEN") ||
    (prior !== null && canonicalJson(prior) !== canonicalJson(reference.model))
  ) {
    throw new TypeError("legacy reference selection disagrees with prior role admission");
  }
};

/**
 * New reference to an unbound historical root: reuse the exact prior admission.
 * A new role with no independent retained model evidence fails closed; the
 * global `runtime.config.model` is never a fallback source.
 */
export const legacyReferenceSelection = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId,
  key: Readonly<{
    kind: WorkItemKind;
    stage: InstructionStage;
    role: RunRole;
    qa: boolean;
  }>,
): Readonly<{
  model: OpenCodeModelRef;
  modelOrigin: "LEGACY_PROVEN";
}> => {
  const prior = priorLegacyRoleModel(runtime, run, approvalId, key);
  if (prior === null) throw new TypeError("new legacy role requires independent retained model evidence");
  return { model: prior, modelOrigin: "LEGACY_PROVEN" };
};

export const assertProviderBindingRoot = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId | null,
  binding: Readonly<{ ref: EvidenceRef; rootRunId: RunId }>,
): BoundProjectIdentity | null => {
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
 * model can pass. Historical v1/v2 Runs keep their retained-evidence path.
 */
export const assertProviderProjectModel = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId | null,
  binding: Readonly<{ ref: EvidenceRef; rootRunId: RunId }>,
  selectedModel: RetainedModelSelection | null,
): BoundProjectIdentity | null => {
  const project = assertProviderBindingRoot(runtime, run, approvalId, binding);
  if (project === null) return null;
  if (selectedModel === null) throw new TypeError("v3 Run requires its retained Project model at the provider boundary");
  const root = getRun(runtime, binding.rootRunId);
  const rootBinding = readInstructionBindingRoot(runtime, root, approvalId);
  if (bindingProjectIdentity(rootBinding) === null) {
    throw new TypeError("v3 Run reference does not resolve to a Project-qualified root");
  }
  const admitted = rootBinding.methods.filter(
    (method) => method.stage === run.stage && method.role === run.role,
  );
  if (
    admitted.length === 0 ||
    !admitted.some(
      (method) => method.model !== undefined && canonicalJson(method.model) === canonicalJson(selectedModel.model),
    )
  ) {
    throw new TypeError("provider model is not the Run's retained Project-qualified model");
  }
  return project;
};

export type CapturedModelSelection = Readonly<{
  model: OpenCodeModelRef;
  origin: ModelSelectionOrigin;
}>;

const capturedModelSelection = (event: Parameters<ProviderInvocationCapture>[0]): CapturedModelSelection | null =>
  event.model !== undefined && event.modelOrigin !== undefined
    ? { model: event.model, origin: event.modelOrigin }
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
  origin: ModelSelectionOrigin | "NONE";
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
    let selected: RetainedModelSelection | null = null;
    try {
      selected = resolveRetainedModelForRun(runtime, run, approvalId, method);
    } catch {
      // Inspection is not admission: corrupt or unproved model evidence stays unknown.
    }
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
  origin: ModelSelectionOrigin | "NONE";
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
 * Retained chains are filtered to that same Project and never re-resolved.
 */
export const projectInstructionModelReadiness = (
  runtime: CoordinatorRuntime,
  config: AgentInstructionsConfigV3,
  project: BoundProjectIdentity,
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
        configuredDefault: null,
        sha256Text: (text) => sha256(new TextEncoder().encode(text)),
      });
      if (selected.method.model === undefined) return null;
      return {
        model: selected.method.model,
        origin: isProjectMethodOrigin(selected.modelOrigin)
          ? projectOriginToInstructionOrigin(selected.modelOrigin)
          : selected.modelOrigin,
      };
    } catch {
      return null;
    }
  };

  const retainedChains: InstructionModelReadinessChain[] = [];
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
          const lineageOk =
            memberBinding.version === 3
              ? memberBinding.origin === "NEW_STAGE"
              : memberBinding.legacyPredecessorRunId === (start.event.continuedFromRunId ?? null);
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
                (priorMethod.model === undefined
                  ? method.modelOrigin !== "LEGACY_PROVEN"
                  : canonicalJson(priorMethod.model) !== canonicalJson(method.model ?? null) ||
                    priorMethod.modelOrigin !== method.modelOrigin)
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
        const retained =
          method.model !== undefined && method.modelOrigin !== undefined
            ? {
                model: method.model,
                origin: isProjectMethodOrigin(method.modelOrigin)
                  ? projectOriginToInstructionOrigin(method.modelOrigin)
                  : method.modelOrigin,
              }
            : selected.length === 0
              ? null
              : {
                  model: selected.at(-1)?.selectedModel!,
                  origin: selected.at(-1)?.origin,
                };
        if (
          retained !== null &&
          selected.some((value) => canonicalJson(value.selectedModel) !== canonicalJson(retained.model))
        ) {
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
          selectedModel: retained?.model ?? null,
          origin: retained?.origin ?? "NONE",
          wouldUseEditedValue:
            retained !== null &&
            current !== null &&
            (canonicalJson(retained.model) !== canonicalJson(current.model) || retained.origin !== current.origin),
        });
      }
    }
  }
  return { configuredDefault, assignments, retainedChains };
};
