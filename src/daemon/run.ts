import {
  type AgentActivityCategory,
  type AgentInstructionsConfig,
  type ApprovalId,
  type CandidateReviewEvent,
  type ArtifactRef,
  EvidencePathSchema,
  evidenceRefsInPayload,
  type EvidenceRef,
  type ExecutionTaskId,
  type InstructionBinding,
  InstructionBindingSchema,
  type InstructionBindingReference,
  InstructionBindingReferenceSchema,
  type InstructionMethod,
  type InstructionStage,
  type InstructionModelOrigin,
  ModelSelectionOriginSchema,
  type ModelSelectionOrigin,
  OpenCodeModelRefSchema,
  type OpenCodeModelRef,
  ProviderDiagnosticRecordSchema,
  type ProviderDiagnosticRecord,
  ProviderPreparedRequestSchema,
  ProviderSubmissionSchema,
  type Sha256,
  StageProviderBatchAdmissionDiagnosticSchema,
  type StageProviderBatchRejectionCode,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  RunEventPayloadSchema,
  RunEventSchema,
  type RunId,
  type RunRole,
  RunSchema,
  type WorkItem,
  type WorkItemId,
  type WorkItemKind,
  type WorkStage,
} from "../core/contracts.ts";
import { canonicalJson } from "../core/canonical.ts";
import {
  isDurableDecisionRequest,
  linkedSubmission,
} from "../core/lifecycle.ts";
import {
  findBoundInstructionMethod,
  resolveEffectiveInstructionModel,
} from "../core/agent-instructions.ts";
import {
  readArtifactBytes,
  verifyOrderAuthorityBytes,
} from "../shell/authority-bytes.ts";
import {
  formatRepairPrompt,
  formatRepairPromptId,
  openCodePromptId,
  productiveRequestText,
  productiveInvocationFailure,
  productiveInvocationFailureClassification,
  providerFailureDetailText,
  stopOpenCodeServer,
  type ProviderInvocationCapture,
  type ProviderOutputProjection,
  type ProviderTurnFailureDetail,
} from "../shell/opencode.ts";
import {
  newRunEventId,
  nowIsoDateTime,
  observeRunEvidenceBytes,
  sha256,
  writeRunEvidenceBytes,
} from "../shell/runtime.ts";
import {
  loadRun,
  loadApprovalsForWorkItem,
  loadCandidateReviewEvents,
  loadTaskStatesForApproval,
  loadCurrentApprovalForWorkItem,
  loadRunningExecutionTaskLinks,
  loadRunsForExecutionTask,
  loadRunEvent,
  loadRunEvents,
  loadRunsForWorkItem,
  loadWorkItem,
  loadWorkItems,
  nextRunAttempt,
  nextRunEventSequence,
  storeRun,
  storeRunEvent,
  updateStoredRun,
  withTransaction,
} from "../shell/sqlite.ts";
import {
  latchRuntimeInfrastructureFault,
  requireRuntimeInfrastructureSound,
  type CoordinatorRuntime,
} from "./runtime.ts";

export const activeRunStatuses = new Set(["RUNNING", "WAITING_FOR_INPUT"]);

export const getRun = (runtime: CoordinatorRuntime, runId: RunId): Run =>
  loadRun(runtime.database, runId);

// One post-signoff owner predicate for effect and settlement admission.
// The Approval is the admitted identity, not a replacement selected after await.
export const runAcceptsFinalization = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  approvalId: ApprovalId,
): boolean => {
  if (runtime.infrastructureFault !== null) return false;
  const run = getRun(runtime, runId);
  if (
    run.status !== "RUNNING" ||
    run.executionTaskId === null ||
    run.role === "STAGE"
  )
    return false;
  const workItem = loadWorkItem(runtime.database, run.workItemId);
  if (workItem.stage !== "EXECUTION" || workItem.status !== "ACTIVE")
    return false;
  const approval = loadCurrentApprovalForWorkItem(
    runtime.database,
    run.workItemId,
  );
  if (
    approval?.id !== approvalId ||
    approval.baselineCommit !== run.baselineCommit
  )
    return false;
  return (
    loadRunningExecutionTaskLinks(runtime.database).some(
      ([taskId, ownerApprovalId, workItemId]) =>
        taskId === run.executionTaskId &&
        ownerApprovalId === approvalId &&
        workItemId === run.workItemId,
    ) &&
    loadRunsForExecutionTask(runtime.database, run.executionTaskId).at(-1)
      ?.id === run.id
  );
};

export const listRuns = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): readonly Run[] => loadRunsForWorkItem(runtime.database, workItemId);

export const listRunEvents = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  afterSequence = 0,
): readonly RunEvent[] => loadRunEvents(runtime.database, runId, afterSequence);

export const latestProviderDiagnosticEvidence = (
  runtime: CoordinatorRuntime,
  runId: RunId,
): readonly EvidenceRef[] | null => {
  const diagnostic = listRunEvents(runtime, runId).findLast(
    (
      event,
    ): event is RunEvent & {
      event: Extract<RunEventPayload, { tag: "PROVIDER_DIAGNOSTICS_RECORDED" }>;
    } => {
      if (event.event.tag !== "PROVIDER_DIAGNOSTICS_RECORDED") return false;
      return event.event.evidence.length > 0;
    },
  );
  if (diagnostic === undefined) return null;
  if (diagnostic.event.tag !== "PROVIDER_DIAGNOSTICS_RECORDED") return null;
  return diagnostic.event.evidence;
};

export const getRunEvent = (
  runtime: CoordinatorRuntime,
  eventId: RunEventId,
): RunEvent => loadRunEvent(runtime.database, eventId);

export const appendRunEvent = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  event: RunEventPayload,
  eventId: RunEventId = newRunEventId(),
): RunEvent => {
  requireRuntimeInfrastructureSound(runtime);
  const value = RunEventSchema.parse({
    id: eventId,
    runId,
    sequence: nextRunEventSequence(runtime.database, runId),
    occurredAt: nowIsoDateTime(),
    event,
  });
  storeRunEvent(runtime.database, value);
  return value;
};

export const updateRun = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  update: Readonly<{
    status?: Run["status"];
    providerSessionId?: string | null;
    terminalClassification?: Run["terminalClassification"];
    endedAt?: Run["endedAt"];
    contextHash?: Run["contextHash"];
  }>,
): Run => {
  requireRuntimeInfrastructureSound(runtime);
  const current = getRun(runtime, runId);
  const next = RunSchema.parse({ ...current, ...update });
  updateStoredRun(runtime.database, next);
  return next;
};

export const writeRunEvidence = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  relativePath: string,
  bytes: Uint8Array,
  mediaType: string,
): EvidenceRef => {
  requireRuntimeInfrastructureSound(runtime);
  const path = EvidencePathSchema.parse(relativePath);
  if (mediaType.length === 0)
    throw new TypeError("evidence mediaType must be non-empty");
  const digest = writeRunEvidenceBytes(runtime.stateRoot, runId, path, bytes);
  return { relativePath: path, sha256: digest, mediaType };
};

export const readEvidenceRef = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  ref: EvidenceRef,
): Uint8Array => {
  const path = EvidencePathSchema.parse(ref.relativePath);
  const identity = `${runId}/${JSON.stringify(path.slice(0, 160))} (${ref.sha256})`;
  let bytes: Uint8Array | null;
  try {
    bytes = observeRunEvidenceBytes(runtime.stateRoot, runId, path);
  } catch (error) {
    // Distinguish observed absence from a rejected target or operational
    // read failure, preserving the cause without leaking absolute paths.
    const code = error instanceof Error && "code" in error &&
      typeof error.code === "string" && /^[A-Z][A-Z0-9_]{0,40}$/.test(error.code)
      ? error.code : null;
    const detail = code !== null ? `cannot read evidence (${code})` :
      error instanceof TypeError ? error.message : "cannot read evidence";
    throw productiveInvocationFailure("PRECONDITION_FAILED",
      new TypeError(`Required Run evidence: ${detail}: ${identity}`, { cause: error }));
  }
  if (bytes === null) throw productiveInvocationFailure("PRECONDITION_FAILED",
    new TypeError(`Required Run evidence: referenced evidence does not exist: ${identity}`));
  if (sha256(bytes) !== ref.sha256) {
    throw productiveInvocationFailure("PRECONDITION_FAILED",
      new TypeError(`Required Run evidence: referenced evidence hash does not match persisted bytes: ${identity}`));
  }
  return bytes;
};

// Productive causal inputs require renderable bytes, not just valid references.
export const readRequiredTextEvidence = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  ref: EvidenceRef,
): string => {
  const bytes = readEvidenceRef(runtime, runId, ref);
  const mediaType = ref.mediaType.split(";")[0]!.trim().toLowerCase();
  if (!mediaType.startsWith("text/") && mediaType !== "application/json") {
    throw new TypeError(
      `Required evidence ${runId}/${ref.relativePath} has unsupported media type ${ref.mediaType}`,
    );
  }
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new TypeError(
      `Required evidence ${runId}/${ref.relativePath} is not valid UTF-8`,
    );
  }
};

export const renderRequiredEventEvidence = (
  runtime: CoordinatorRuntime,
  events: readonly RunEvent[],
  seen = new Set<string>(),
): string =>
  events
    .flatMap((event) =>
      evidenceRefsInPayload(event.event).map((ref) => {
        const identity = canonicalJson([
          event.runId,
          ref.relativePath,
          ref.sha256,
        ]);
        const label = `RunEvent ${event.id}, Run ${event.runId}, EvidenceRef: ${canonicalJson(ref)}`;
        const content = readRequiredTextEvidence(runtime, event.runId, ref);
        if (seen.has(identity)) return label + " (bytes supplied above)";
        seen.add(identity);
        return label + "\n" + content;
      }),
    )
    .join("\n\n");

export const renderRequiredQaEvidence = (
  runtime: CoordinatorRuntime,
  entries: readonly CandidateReviewEvent[],
  seen = new Set<string>(),
): string =>
  entries
    .flatMap((entry) => {
      if (entry.event.tag !== "REPORT" && entry.event.tag !== "RETEST_FAILED")
        return [];
      return entry.event.evidence.map((id) => {
        const event = getRunEvent(runtime, id);
        return [
          `Historical QA evidence for ${entry.event.tag} ${entry.id}: ${canonicalJson(event)}`,
          renderRequiredEventEvidence(runtime, [event], seen),
        ]
          .filter(Boolean)
          .join("\n");
      });
    })
    .join("\n\n");

/** Offer only verified references from same-Run events actually supplied as causal input. */
export const offeredProviderEvidence = (
  runtime: CoordinatorRuntime,
  run: Run,
  events: readonly RunEvent[],
): readonly EvidenceRef[] => {
  const refs = events.filter(event => event.runId === run.id).flatMap(event => evidenceRefsInPayload(event.event));
  const exact = [...new Map(refs.map(ref => [canonicalJson(ref), ref] as const)).values()];
  for (const ref of exact) readEvidenceRef(runtime, run.id, ref);
  return exact;
};

export const validatePayloadEvidence = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  payload: RunEventPayload,
): void => {
  for (const ref of evidenceRefsInPayload(payload)) {
    readEvidenceRef(runtime, runId, ref);
  }
};

/** Before any controlling effect, prove the exact turn and all returned evidence. */
export const confirmProviderResultEvidence = (
  runtime: CoordinatorRuntime,
  run: Run,
  payloads: readonly RunEventPayload[],
  confirmTurn: () => readonly EvidenceRef[],
): readonly EvidenceRef[] => {
  const proof = confirmTurn();
  for (const payload of payloads) validatePayloadEvidence(runtime, run.id, payload);
  return proof;
};

export const readReferencedEvidence = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  relativePath: string,
): Uint8Array => {
  const path = EvidencePathSchema.parse(relativePath);
  const events = listRunEvents(runtime, runId);
  const ref = events
    .flatMap((event) => evidenceRefsInPayload(event.event))
    .find((candidate) => candidate.relativePath === path);
  if (ref === undefined) {
    throw new TypeError(
      "evidence path is not referenced by a persisted RunEvent",
    );
  }
  return readEvidenceRef(runtime, runId, ref);
};

const INSTRUCTION_BINDING_PATH = "instructions/binding.json";
const INSTRUCTION_BINDING_REFERENCE_PATH =
  "instructions/binding-reference.json";

const evidenceRefAtPath = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  relativePath: string,
  currentProof = false,
): EvidenceRef | null => {
  let found: EvidenceRef | null = null;
  for (const event of listRunEvents(runtime, runId)) {
    for (const ref of evidenceRefsInPayload(event.event)) {
      if (ref.relativePath !== relativePath) continue;
      if (found !== null && canonicalJson(found) !== canonicalJson(ref)) {
        const error = new TypeError(
          `ambiguous persisted evidence path for Run ${runId}: ${relativePath}`,
        );
        throw currentProof ? productiveInvocationFailure("PRECONDITION_FAILED", error) : error;
      }
      found = ref;
    }
  }
  return found;
};

const parseStrictJson = <T>(
  bytes: Uint8Array,
  schema: { parse(value: unknown): T },
): T => {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  return schema.parse(JSON.parse(text));
};

const sameNullable = <T>(left: T | null, right: T | null): boolean =>
  left === right;

/** The exact model reference and origin retained with a governed method binding. */
export type RetainedModelSelection = Readonly<{
  model: OpenCodeModelRef;
  origin: ModelSelectionOrigin;
}>;

const isModelRef = (value: unknown): value is OpenCodeModelRef =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { providerID?: unknown }).providerID === "string" &&
  (value as { providerID: string }).providerID.length > 0 &&
  typeof (value as { id?: unknown }).id === "string" &&
  (value as { id: string }).id.length > 0;

const isModelOrigin = (value: unknown): value is ModelSelectionOrigin =>
  ModelSelectionOriginSchema.safeParse(value).success;

/**
 * D06.2 fail-closed guard. Chains bound before model selection (and legacy
 * first admissions) keep their D05.3 binding law and carry no fabricated
 * historical model claim, so a wholly absent selection is admitted. A
 * partially present, malformed or corrupt selection fails closed.
 */
const validateRetainedModels = (binding: InstructionBinding): void => {
  for (const method of binding.methods) {
    if (
      [method.prompt, ...method.skills].some(
        (part) =>
          sha256(new TextEncoder().encode(part.markdown)) !== part.sha256,
      )
    ) {
      throw new TypeError("retained instruction method content hash mismatch");
    }
    const record = method as { model?: unknown; modelOrigin?: unknown };
    if (record.model === undefined && record.modelOrigin === undefined)
      continue;
    if (!isModelRef(record.model) || !isModelOrigin(record.modelOrigin)) {
      throw new TypeError(
        "retained instruction binding has a corrupt model selection",
      );
    }
  }
};

/** Write an immutable root binding and link it in the same Run decision transaction. */
export const recordInstructionBinding = (
  runtime: CoordinatorRuntime,
  run: Run,
  value: Omit<InstructionBinding, "version" | "runId">,
): EvidenceRef => {
  const binding = InstructionBindingSchema.parse({
    version: 2,
    runId: run.id,
    ...value,
  });
  assertRootBindingIdentity(runtime, binding, run, value.approvalId);
  validateRetainedModels(binding);
  const ref = writeRunEvidence(
    runtime,
    run.id,
    INSTRUCTION_BINDING_PATH,
    new TextEncoder().encode(canonicalJson(binding) + "\n"),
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
  value: Omit<
    Extract<InstructionBindingReference, { version: 1 }>,
    "version" | "runId"
  >,
  legacy?: Readonly<{
    model: OpenCodeModelRef;
    modelOrigin: "LEGACY_PROVEN" | "LEGACY_DEFAULT";
  }>,
): EvidenceRef => {
  const reference = InstructionBindingReferenceSchema.parse({
    version: legacy === undefined ? 1 : 2,
    runId: run.id,
    ...value,
    ...legacy,
  });
  if (
    reference.runId !== run.id ||
    reference.workItemId !== run.workItemId ||
    reference.executionTaskId !== run.executionTaskId
  ) {
    throw new TypeError(
      "retained instruction binding reference owner does not match its Run",
    );
  }
  const root = getRun(runtime, reference.rootRunId);
  if (
    root.workItemId !== run.workItemId ||
    root.executionTaskId !== run.executionTaskId ||
    root.baselineCommit !== run.baselineCommit ||
    root.attempt >= run.attempt
  ) {
    throw new TypeError(
      "retained instruction binding reference root belongs to another causal chain",
    );
  }
  const rootRef = evidenceRefAtPath(runtime, root.id, INSTRUCTION_BINDING_PATH);
  if (
    rootRef === null ||
    canonicalJson(rootRef) !== canonicalJson(reference.binding)
  ) {
    throw new TypeError(
      "retained instruction binding reference does not resolve to its root evidence",
    );
  }
  const rootBinding = readInstructionBindingRoot(
    runtime,
    root,
    reference.approvalId,
  );
  const method = findBoundInstructionMethod(rootBinding.methods, reference);
  if (
    reference.role !== run.role ||
    reference.stage !== run.stage ||
    (reference.version === 2) !== (method.model === undefined)
  ) {
    throw new TypeError(
      "retained instruction reference version or method does not match root",
    );
  }
  if (reference.version === 2) {
    validateLegacyReferenceSelection(runtime, run, reference);
    if (
      reference.modelOrigin === "LEGACY_DEFAULT" &&
      canonicalJson(reference.model) !== canonicalJson(runtime.config.model)
    ) {
      throw new TypeError(
        "new legacy role must retain the admitted centralized default",
      );
    }
  }
  const ref = writeRunEvidence(
    runtime,
    run.id,
    INSTRUCTION_BINDING_REFERENCE_PATH,
    new TextEncoder().encode(canonicalJson(reference) + "\n"),
    "application/json",
  );
  appendRunEvent(runtime, run.id, {
    tag: "PROVIDER_DIAGNOSTICS_RECORDED",
    evidence: [ref],
  });
  return ref;
};

/** Resolve original ownership from persisted task membership, never from binding claims or current Approval. */
export const originalInstructionApprovalId = (
  runtime: CoordinatorRuntime,
  run: Run,
): ApprovalId | null => {
  if (run.role === "STAGE" && run.executionTaskId === null) return null;
  if (run.executionTaskId === null || run.role === "STAGE") {
    throw new TypeError("selected Run has no valid execution-task owner");
  }
  const approvals = loadApprovalsForWorkItem(
    runtime.database,
    run.workItemId,
  ).filter((approval) =>
    loadTaskStatesForApproval(runtime.database, approval.id).some(
      ([taskId]) => taskId === run.executionTaskId,
    ),
  );
  if (
    approvals.length !== 1 ||
    approvals[0]!.baselineCommit !== run.baselineCommit
  ) {
    throw new TypeError("selected Run has no unique original Approval");
  }
  return approvals[0]!.id;
};

const assertRootBindingIdentity = (
  runtime: CoordinatorRuntime,
  binding: InstructionBinding,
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
    throw new TypeError(
      "retained instruction binding identity does not match its Run",
    );
  }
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
): InstructionBinding => {
  const direct = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_PATH);
  if (direct !== null) {
    if (
      evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH) !==
      null
    ) {
      throw new TypeError(
        "Run has both a root binding and a binding reference",
      );
    }
    const binding = parseStrictJson(
      readEvidenceRef(runtime, run.id, direct),
      InstructionBindingSchema,
    );
    assertRootBindingIdentity(runtime, binding, run, approvalId);
    validateRetainedModels(binding);
    return binding;
  }
  const referenceRef = evidenceRefAtPath(
    runtime,
    run.id,
    INSTRUCTION_BINDING_REFERENCE_PATH,
  );
  if (referenceRef === null) {
    throw new TypeError(
      "governed instruction binding is missing for Run " + run.id,
    );
  }
  const reference = parseStrictJson(
    readEvidenceRef(runtime, run.id, referenceRef),
    InstructionBindingReferenceSchema,
  );
  if (
    reference.runId !== run.id ||
    reference.rootRunId === run.id ||
    reference.workItemId !== run.workItemId ||
    !sameNullable(reference.approvalId, approvalId) ||
    reference.executionTaskId !== run.executionTaskId
  ) {
    throw new TypeError(
      "retained instruction binding reference identity does not match its Run",
    );
  }
  const root = getRun(runtime, reference.rootRunId);
  if (
    root.workItemId !== run.workItemId ||
    !sameNullable(root.executionTaskId, run.executionTaskId) ||
    root.baselineCommit !== run.baselineCommit ||
    root.attempt >= run.attempt ||
    originalInstructionApprovalId(runtime, run) !== approvalId
  ) {
    throw new TypeError(
      "retained instruction binding root belongs to another causal chain",
    );
  }
  const rootRef = evidenceRefAtPath(runtime, root.id, INSTRUCTION_BINDING_PATH);
  if (
    rootRef === null ||
    canonicalJson(rootRef) !== canonicalJson(reference.binding)
  ) {
    throw new TypeError(
      "retained instruction binding reference does not resolve to its root evidence",
    );
  }
  const binding = parseStrictJson(
    readEvidenceRef(runtime, root.id, rootRef),
    InstructionBindingSchema,
  );
  assertRootBindingIdentity(runtime, binding, root, approvalId);
  validateRetainedModels(binding);
  const method = findBoundInstructionMethod(binding.methods, reference);
  if (
    reference.role !== run.role ||
    reference.stage !== run.stage ||
    (reference.version === 2 && method.model !== undefined)
  ) {
    throw new TypeError(
      "retained reference does not identify the admitted Run method",
    );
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
    const ref = evidenceRefAtPath(
      runtime,
      candidate.id,
      INSTRUCTION_BINDING_PATH,
    );
    if (ref === null) continue;
    if (found !== null) {
      throw new TypeError(
        "multiple retained instruction binding roots exist for one task chain",
      );
    }
    found = { root: candidate, ref };
  }
  return found;
};

/** Whether a Run carries a governed binding (root or reference) at all. */
export const hasInstructionBinding = (
  runtime: CoordinatorRuntime,
  run: Run,
): boolean =>
  evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_PATH) !== null ||
  evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH) !==
    null;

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
): InstructionMethod => {
  const binding = readInstructionBindingRoot(runtime, run, approvalId);
  const referenceRef = evidenceRefAtPath(
    runtime,
    run.id,
    INSTRUCTION_BINDING_REFERENCE_PATH,
  );
  if (referenceRef !== null) {
    const reference = parseStrictJson(
      readEvidenceRef(runtime, run.id, referenceRef),
      InstructionBindingReferenceSchema,
    );
    if (
      reference.kind !== key.kind ||
      reference.stage !== key.stage ||
      reference.role !== key.role ||
      reference.qa !== key.qa
    ) {
      throw new TypeError(
        "retained instruction binding reference has the wrong method key",
      );
    }
  }
  return findBoundInstructionMethod(binding.methods, key);
};

/** The exact root binding EvidenceRef and root Run identity for a bound Run. */
export const instructionBindingEvidenceForRun = (
  runtime: CoordinatorRuntime,
  run: Run,
): { ref: EvidenceRef; rootRunId: RunId } | null => {
  const direct = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_PATH);
  if (direct !== null) return { ref: direct, rootRunId: run.id };
  const referenceRef = evidenceRefAtPath(
    runtime,
    run.id,
    INSTRUCTION_BINDING_REFERENCE_PATH,
  );
  if (referenceRef === null) return null;
  const reference = parseStrictJson(
    readEvidenceRef(runtime, run.id, referenceRef),
    InstructionBindingReferenceSchema,
  );
  return { ref: reference.binding, rootRunId: reference.rootRunId };
};

/** Only canonical productive-turn triggers can identify provider evidence. */
const isProviderTurnTrigger = (run: Run, event: RunEvent): boolean =>
  event.runId === run.id &&
  (run.role === "STAGE"
    ? event.event.tag === "STAGE_STARTED" ||
      event.event.tag === "HUMAN_INPUT_RECEIVED"
    : run.role === "REVIEWER"
      ? event.event.tag === "VALIDATION_PASSED" && event.event.stage === "V3"
      : (event.event.tag === "OBSERVATION_RECORDED" &&
          event.event.title === "EXECUTION_CONTEXT_READY") ||
        event.event.tag === "GATE_PASSED" ||
        event.event.tag === "GATE_FAILED");

/** The explicit linked stage lineage, ordered from first admission to current Run. */
export const stageContinuationChain = (
  runtime: CoordinatorRuntime,
  current: Run,
  throughSequence?: number,
): readonly Run[] => {
  const byId = new Map(
    listRuns(runtime, current.workItemId)
      .filter((run) => run.role === "STAGE" && run.stage === current.stage)
      .map((run) => [run.id, run] as const),
  );
  if (
    current.role !== "STAGE" ||
    current.executionTaskId !== null ||
    !byId.has(current.id)
  ) {
    throw new TypeError("stage continuation requires the exact owning Run");
  }
  const seen = new Set<RunId>();
  const chain: Run[] = [];
  let cursor = current;
  for (;;) {
    if (seen.has(cursor.id))
      throw new TypeError("cyclic stage feedback continuation");
    seen.add(cursor.id);
    chain.push(cursor);
    const starts = listRunEvents(runtime, cursor.id).filter(
      (event) =>
        event.event.tag === "STAGE_STARTED" &&
        (cursor.id !== current.id ||
          throughSequence === undefined ||
          event.sequence <= throughSequence) &&
        (cursor.endedAt === null || event.occurredAt <= cursor.endedAt),
    );
    const start = starts[0]?.event;
    if (
      starts.length !== 1 ||
      start?.tag !== "STAGE_STARTED" ||
      start.stage !== cursor.stage ||
      start.mode !== cursor.mode ||
      start.contextHash !== cursor.contextHash
    ) {
      throw new TypeError(
        "stage continuation requires one exact STAGE_STARTED",
      );
    }
    if (start.continuedFromRunId === undefined) return chain.reverse();
    const predecessor = byId.get(start.continuedFromRunId);
    if (
      predecessor === undefined ||
      predecessor.attempt >= cursor.attempt ||
      predecessor.endedAt === null ||
      predecessor.endedAt > cursor.startedAt
    ) {
      throw new TypeError(
        "stage continuation has a foreign or unretired predecessor",
      );
    }
    cursor = predecessor;
  }
};

/**
 * Ordered canonical events of the exact linked stage-attempt chain. Only Runs
 * reached through STAGE_STARTED.continuedFromRunId contribute; unrelated
 * attempts and independently admitted terminal attempts cannot inherit a draft,
 * outcome or decision from this chain.
 */
export const stageChainEventHistory = (
  runtime: CoordinatorRuntime,
  current: Run,
  throughSequence?: number,
): readonly RunEvent[] => {
  const seen = new Set<RunEventId>();
  return stageContinuationChain(runtime, current, throughSequence).flatMap((run) => {
    const events = listRunEvents(runtime, run.id)
      .filter((event) =>
        run.id !== current.id || throughSequence === undefined ||
        event.sequence <= throughSequence)
      .slice()
      .sort((left, right) => left.sequence - right.sequence);
    for (const event of events) {
      if (seen.has(event.id))
        throw new TypeError("stage chain has duplicate event identity");
      seen.add(event.id);
    }
    return events;
  });
};

/**
 * The exact accepted stage decision that entitles an internal conformance
 * turn. The linked STAGE_STARTED trigger is the trigger identity already
 * consumed by isProviderTurnTrigger; this only proves which decision it
 * continues, and never manufactures a HUMAN_INPUT_RECEIVED.
 */
export const acceptedStageConformanceDecision = (
  runtime: CoordinatorRuntime,
  run: Run,
): Readonly<{ decision: RunEvent; outcome: RunEvent }> => {
  if (run.role !== "STAGE" || run.executionTaskId !== null)
    throw new TypeError("stage conformance requires its exact owning Run");
  const started = listRunEvents(runtime, run.id).filter(
    (event) => event.event.tag === "STAGE_STARTED",
  );
  if (started.length !== 1 || started[0]?.event.tag !== "STAGE_STARTED")
    throw new TypeError("stage conformance requires one exact STAGE_STARTED");
  const payload = started[0].event;
  if (
    !("acceptedDecisionEventId" in payload) ||
    payload.continuedFromRunId === undefined
  )
    throw new TypeError("stage Run is not an accepted conformance turn");
  const predecessor = getRun(runtime, payload.continuedFromRunId);
  if (predecessor.workItemId !== run.workItemId || predecessor.stage !== run.stage ||
      predecessor.endedAt === null || predecessor.endedAt > run.startedAt)
    throw new TypeError("accepted conformance predecessor is foreign or unretired");
  const decision = getRunEvent(runtime, payload.acceptedDecisionEventId);
  if (decision.runId !== predecessor.id || decision.event.tag !== "STAGE_DECISION_RECORDED" ||
      decision.event.decision.tag !== "ACCEPT" ||
      decision.sequence > (listRunEvents(runtime, predecessor.id).at(-1)?.sequence ?? 0))
    throw new TypeError("accepted conformance decision is not the exact current predecessor decision");
  const outcome = getRunEvent(runtime, decision.event.decision.outcomeEventId);
  if (outcome.runId !== predecessor.id || outcome.event.tag !== "STAGE_OUTCOME_PROPOSED" ||
      outcome.sequence >= decision.sequence)
    throw new TypeError("accepted conformance outcome does not bind its decision");
  const laterDecision = listRunEvents(runtime, predecessor.id).find((event) =>
    event.sequence > decision.sequence &&
    (event.event.tag === "STAGE_DECISION_RECORDED" ||
      event.event.tag === "ARTIFACT_PROPOSAL_CREATED" ||
      event.event.tag === "HUMAN_INPUT_RECEIVED"));
  if (laterDecision !== undefined)
    throw new TypeError("accepted conformance decision was superseded");
  return { decision, outcome };
};

/** Exact committed feedback, shared by the productive prompt and R3 readback. */
export const stageDecisionEvidence = (
  runtime: CoordinatorRuntime,
  current: Run,
  triggeringEventId: RunEventId,
): readonly [causal: readonly RunEvent[], durable: readonly RunEvent[]] => {
  if (current.role !== "STAGE" || current.executionTaskId !== null) {
    throw new TypeError("stage feedback requires its exact owning Run");
  }
  const attempts = listRuns(runtime, current.workItemId)
    .filter(
      (run) =>
        run.role === "STAGE" &&
        run.stage === current.stage &&
        run.attempt <= current.attempt,
    )
    .sort((left, right) => left.attempt - right.attempt);
  if (
    new Set(attempts.map((run) => run.attempt)).size !== attempts.length ||
    attempts.at(-1)?.id !== current.id
  ) {
    throw new TypeError(
      "stage feedback has ambiguous or missing current attempt",
    );
  }
  const byId = new Map(attempts.map((run) => [run.id, run] as const));
  const trigger = getRunEvent(runtime, triggeringEventId);
  if (!isProviderTurnTrigger(current, trigger)) {
    throw new TypeError(
      "stage feedback trigger does not identify its exact productive turn",
    );
  }
  const histories = new Map(
    attempts.map((run) => {
      if (
        run.id !== current.id &&
        (run.endedAt === null || run.endedAt > current.startedAt)
      ) {
        throw new TypeError("prior stage feedback attempt is not retired");
      }
      return [
        run.id,
        listRunEvents(runtime, run.id).filter((event) =>
          run.id === current.id
            ? event.sequence <= trigger.sequence
            : event.occurredAt <= run.endedAt!,
        ),
      ] as const;
    }),
  );
  const chainFor = (run: Run): readonly RunId[] =>
    stageContinuationChain(
      runtime,
      run,
      run.id === current.id ? trigger.sequence : undefined,
    ).map((member) => member.id);
  const chain = new Set(chainFor(current));
  const all = attempts.flatMap((run) => histories.get(run.id)!);
  const causalHistory = all.filter((event) => chain.has(event.runId));
  const index = new Map(
    all.map((event, position) => [event.id, position] as const),
  );
  if (index.size !== all.length)
    throw new TypeError("duplicate stage feedback event identity");
  const causalIds = new Set<RunEventId>();
  const durableIds = new Set<RunEventId>();
  const answered = new Set<RunEventId>();
  for (const event of all) {
    const input = event.event;
    if (input.tag !== "HUMAN_INPUT_RECEIVED") continue;
    const inChain = chain.has(event.runId);
    const position = index.get(event.id)!;
    if (input.requestEventId === null) {
      if (!inChain) continue;
      const anchor = all
        .slice(0, position)
        .findLast(
          (candidate) =>
            candidate.runId === event.runId &&
            candidate.event.tag === "AGENT_MESSAGE_FINAL",
        );
      if (anchor === undefined)
        throw new TypeError(
          "free stage input lacks its preceding final-message anchor",
        );
      causalIds.add(anchor.id);
      causalIds.add(event.id);
      continue;
    }
    const requestPosition = index.get(input.requestEventId);
    const request =
      requestPosition === undefined ? undefined : all[requestPosition];
    if (
      request === undefined ||
      request.event.tag !== "HUMAN_INPUT_REQUESTED" ||
      requestPosition! >= position ||
      (request.runId !== event.runId &&
        !chainFor(byId.get(event.runId)!).includes(request.runId))
    ) {
      throw new TypeError("stage input lacks its exact preceding request");
    }
    if (answered.has(request.id))
      throw new TypeError("stage input request has multiple committed answers");
    answered.add(request.id);
    if (inChain) {
      causalIds.add(request.id);
      causalIds.add(event.id);
    }
    if (isDurableDecisionRequest(request.event)) {
      durableIds.add(request.id);
      durableIds.add(event.id);
    }
  }
  const proposals = new Map<RunEventId, RunEvent>();
  for (const event of causalHistory) {
    const payload = event.event;
    if (
      payload.tag === "HUMAN_INPUT_REQUESTED" &&
      event.runId !== current.id &&
      !answered.has(event.id)
    ) {
      causalIds.add(event.id);
    } else if (payload.tag === "ARTIFACT_PROPOSAL_CREATED") {
      if (payload.role !== current.stage && payload.role !== "GOVERNANCE") {
        throw new TypeError("stage feedback proposal belongs to another owner");
      }
      proposals.set(event.id, event);
      causalIds.add(event.id);
    } else if (
      payload.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" ||
      payload.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
    ) {
      const proposal = proposals.get(payload.proposalEventId);
      if (proposal === undefined || proposal.runId !== event.runId) {
        throw new TypeError(
          "stage feedback disposition lacks its exact proposal",
        );
      }
      causalIds.add(event.id);
    } else if (
      payload.tag === "STAGE_OUTCOME_PROPOSED" ||
      payload.tag === "STAGE_DECISION_RECORDED"
    ) {
      // Nonterminal typed outcome and the one human decision are canonical
      // feedback for the accepted conformance turn, never consent by themselves.
      causalIds.add(event.id);
    }
  }
  return [
    all.filter((event) => causalIds.has(event.id)),
    all.filter((event) => durableIds.has(event.id) && !causalIds.has(event.id)),
  ];
};

export const renderStageFeedbackEvidence = (
  causal: readonly RunEvent[],
  durable: readonly RunEvent[],
): string =>
  [
    "Causal stage feedback from the current and explicitly linked attempts (evidence only, never authority):",
    canonicalJson(causal),
    "Owning-stage durable decision evidence across attempts (additional answered request/reply pairs, never authority):",
    canonicalJson(durable),
  ].join("\n");

/** The capture event, not a later citation, owns the evidence reference. */
const providerCaptureAtPath = (
  runtime: CoordinatorRuntime,
  run: Run,
  history: readonly RunEvent[],
  path: string,
  currentProof = false,
) => {
  const matches = history.flatMap((event) =>
    event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
      ? event.event.evidence
          .filter((ref) => ref.relativePath === path)
          .map((ref) => ({ event, ref }))
      : [],
  );
  const linked = evidenceRefAtPath(runtime, run.id, path, currentProof);
  if (
    matches.length !== 1 ||
    linked === null ||
    canonicalJson(linked) !== canonicalJson(matches[0]!.ref)
  ) {
    const error = new TypeError("missing or ambiguous causal provider capture: " + path);
    throw currentProof ? productiveInvocationFailure("PRECONDITION_FAILED", error) : error;
  }
  return matches[0]!;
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
    const prepared = parseStrictJson(
      readEvidenceRef(runtime, run.id, capture.ref),
      ProviderPreparedRequestSchema,
    );
    const productiveId = openCodePromptId(run, prepared.triggeringRunEventId);
    const trigger = triggers.get(productiveId);
    if (
      prepared.runId !== run.id ||
      prepared.rootRunId !== binding.rootRunId ||
      prepared.bindingSha256 !== binding.ref.sha256 ||
      trigger === undefined ||
      trigger.id !== prepared.triggeringRunEventId ||
      capture.event.sequence <= trigger.sequence ||
      path !== "provider/" + prepared.promptId + "/prepared.json" ||
      prepared.promptId !==
        (prepared.kind === "PRODUCTIVE"
          ? productiveId
          : formatRepairPromptId(productiveId)) ||
      prepared.request.relativePath !==
        "provider/" + prepared.promptId + "/request.txt"
    ) {
      throw new TypeError(
        "legacy prepared evidence has foreign Run or prompt lineage",
      );
    }
    const request = providerCaptureAtPath(
      runtime,
      run,
      events,
      prepared.request.relativePath,
    );
    if (
      request.event.id !== capture.event.id ||
      canonicalJson(request.ref) !== canonicalJson(prepared.request)
    ) {
      throw new TypeError(
        "legacy prepared request is not linked in its capture event",
      );
    }
    readRequiredTextEvidence(runtime, run.id, request.ref);
    if (prepared.kind === "FORMAT_REPAIR") {
      const productive = preparedTurns.get(productiveId);
      const submission = providerCaptureAtPath(
        runtime,
        run,
        events,
        "provider/" + productiveId + "/submitted.json",
      );
      const productiveCapture = providerCaptureAtPath(
        runtime,
        run,
        events,
        "provider/" + productiveId + "/prepared.json",
      );
      const confirmation = parseStrictJson(
        readEvidenceRef(runtime, run.id, submission.ref),
        ProviderSubmissionSchema,
      );
      if (
        productive === undefined ||
        productive.session !== prepared.providerSessionId ||
        submission.event.sequence <= productive.sequence ||
        submission.event.sequence >= capture.event.sequence ||
        confirmation.runId !== run.id ||
        confirmation.promptId !== productiveId ||
        confirmation.status !== "CONFIRMED" ||
        confirmation.preparedSha256 !== productiveCapture.ref.sha256 ||
        evidenceRefAtPath(
          runtime,
          run.id,
          "provider/" + productiveId + "/submission-unconfirmed.json",
        ) !== null
      ) {
        throw new TypeError(
          "legacy format repair has no confirmed productive predecessor",
        );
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
    const diagnostic = parseStrictJson(
      readEvidenceRef(runtime, run.id, capture.ref),
      ProviderDiagnosticRecordSchema,
    );
    const trigger = triggers.get(diagnostic.promptId);
    if (
      path !== "provider/" + diagnostic.promptId + "/diagnostic.json" ||
      trigger === undefined ||
      capture.event.sequence <= trigger.sequence
    ) {
      throw new TypeError("legacy diagnostic has foreign prompt lineage");
    }
    if (diagnostic.outcome !== "SUCCEEDED" || diagnostic.failurePhase !== null)
      continue;
    const prepared = preparedTurns.get(diagnostic.promptId);
    const session =
      prepared?.session ?? getRun(runtime, run.id).providerSessionId;
    if (
      session === null ||
      diagnostic.providerSessionId !== session ||
      (prepared !== undefined && capture.event.sequence <= prepared.sequence)
    ) {
      throw new TypeError(
        "legacy successful diagnostic has no exact session proof",
      );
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
    ...(observedLegacyModel === undefined
      ? []
      : [OpenCodeModelRefSchema.parse(observedLegacyModel)]),
  ];
  const first = claims[0];
  if (
    first === undefined ||
    claims.some((claim) => canonicalJson(claim) !== canonicalJson(first))
  ) {
    throw new TypeError("legacy Run has no unique proved prior model");
  }
  return first;
};

const assertLegacyReferenceModelEvidence = (
  runtime: CoordinatorRuntime,
  run: Run,
  reference: Extract<InstructionBindingReference, { version: 2 }>,
): void => {
  const claims = legacyRunModelClaims(runtime, run, {
    ref: reference.binding,
    rootRunId: reference.rootRunId,
  });
  if (
    claims.some(
      (claim) => canonicalJson(claim) !== canonicalJson(reference.model),
    )
  ) {
    throw new TypeError(
      "legacy reference model disagrees with actual admission evidence",
    );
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
  const referenceRef = evidenceRefAtPath(
    runtime,
    run.id,
    INSTRUCTION_BINDING_REFERENCE_PATH,
  );
  if (referenceRef !== null) {
    const reference = parseStrictJson(
      readEvidenceRef(runtime, run.id, referenceRef),
      InstructionBindingReferenceSchema,
    );
    if (reference.version === 2) {
      validateLegacyReferenceSelection(runtime, run, reference);
      assertLegacyReferenceModelEvidence(runtime, run, reference);
      return { model: reference.model, origin: reference.modelOrigin };
    }
  }
  if (method.model !== undefined && method.modelOrigin !== undefined) {
    return { model: method.model, origin: method.modelOrigin };
  }
  return {
    model: proveLegacyRunModel(
      runtime,
      run,
      instructionBindingEvidenceForRun(runtime, run)!,
      observedLegacyModel,
    ),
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
    throw new TypeError(
      "legacy model selection has no exact admitted task and role",
    );
  }
  const history = loadRunsForExecutionTask(
    runtime.database,
    run.executionTaskId,
  ).filter((candidate) => candidate.attempt < run.attempt);
  const events = history.flatMap((candidate) =>
    listRunEvents(runtime, candidate.id),
  );
  const qaHistory = loadCandidateReviewEvents(runtime.database, approvalId);
  const prior = history
    .filter(
      (candidate) =>
        candidate.role === key.role &&
        (linkedSubmission(candidate, history, events, qaHistory) !== null) ===
          key.qa,
    )
    .sort((left, right) => left.attempt - right.attempt);
  let model: OpenCodeModelRef | null = null;
  for (const candidate of prior) {
    resolveBoundInstructionMethod(runtime, candidate, approvalId, key);
    const referenceRef = evidenceRefAtPath(
      runtime,
      candidate.id,
      INSTRUCTION_BINDING_REFERENCE_PATH,
    );
    const reference =
      referenceRef === null
        ? null
        : parseStrictJson(
            readEvidenceRef(runtime, candidate.id, referenceRef),
            InstructionBindingReferenceSchema,
          );
    if (reference?.version === 2)
      assertLegacyReferenceModelEvidence(runtime, candidate, reference);
    const next =
      reference?.version === 2
        ? reference.model
        : proveLegacyRunModel(
            runtime,
            candidate,
            instructionBindingEvidenceForRun(runtime, candidate)!,
          );
    if (
      reference?.version === 2 &&
      reference.modelOrigin !==
        (model === null ? "LEGACY_DEFAULT" : "LEGACY_PROVEN")
    ) {
      throw new TypeError(
        "legacy reference origin does not match prior role admission",
      );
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
  reference: Extract<InstructionBindingReference, { version: 2 }>,
): void => {
  const prior = priorLegacyRoleModel(
    runtime,
    run,
    reference.approvalId,
    reference,
  );
  if (
    reference.modelOrigin !==
      (prior === null ? "LEGACY_DEFAULT" : "LEGACY_PROVEN") ||
    (prior !== null && canonicalJson(prior) !== canonicalJson(reference.model))
  ) {
    throw new TypeError(
      "legacy reference selection disagrees with prior role admission",
    );
  }
};

/** New reference to an unbound historical root: reuse exact prior admission, or the default for a new role only. */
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
  modelOrigin: "LEGACY_PROVEN" | "LEGACY_DEFAULT";
}> => {
  const prior = priorLegacyRoleModel(runtime, run, approvalId, key);
  if (prior !== null) return { model: prior, modelOrigin: "LEGACY_PROVEN" };
  if (runtime.config.model === null)
    throw new TypeError("new legacy role requires centralized default");
  return { model: runtime.config.model, modelOrigin: "LEGACY_DEFAULT" };
};

const assertProviderBindingRoot = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId | null,
  binding: Readonly<{ ref: EvidenceRef; rootRunId: RunId }>,
): void => {
  const retained = instructionBindingEvidenceForRun(runtime, run);
  if (retained === null || canonicalJson(retained) !== canonicalJson(binding)) {
    throw new TypeError(
      "provider evidence does not identify the Run's retained binding",
    );
  }
  readInstructionBindingRoot(runtime, run, approvalId);
};

type CapturedModelSelection = Readonly<{
  model: OpenCodeModelRef;
  origin: ModelSelectionOrigin;
}>;

const capturedModelSelection = (
  event: Parameters<ProviderInvocationCapture>[0],
): CapturedModelSelection | null =>
  event.model !== undefined && event.modelOrigin !== undefined
    ? { model: event.model, origin: event.modelOrigin }
    : event.model === undefined && event.modelOrigin === undefined
      ? null
      : (() => {
          throw new TypeError(
            "provider evidence model selection is incomplete",
          );
        })();

const assertCapturedModel = (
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
    throw new TypeError(
      "provider evidence model does not match retained instruction binding",
    );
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
  const referenceRef = evidenceRefAtPath(
    runtime,
    run.id,
    INSTRUCTION_BINDING_REFERENCE_PATH,
  );
  const reference =
    referenceRef === null
      ? null
      : parseStrictJson(
          readEvidenceRef(runtime, run.id, referenceRef),
          InstructionBindingReferenceSchema,
        );
  const qa =
    approvalId === null
      ? false
      : (() => {
          const taskRuns = loadRunsForExecutionTask(
            runtime.database,
            run.executionTaskId!,
          );
          const events = taskRuns.flatMap((candidate) =>
            listRunEvents(runtime, candidate.id),
          );
          return (
            linkedSubmission(
              run,
              taskRuns,
              events,
              loadCandidateReviewEvents(runtime.database, approvalId),
            ) !== null
          );
        })();
  const methods =
    reference === null
      ? binding.methods.filter(
          (method) =>
            method.stage === run.stage &&
            method.role === run.role &&
            method.qa === qa,
        )
      : [findBoundInstructionMethod(binding.methods, reference)];
  if (methods.length !== 1 || methods[0]!.qa !== qa) {
    throw new TypeError(
      "retained method does not identify the exact ordinary or QA Run",
    );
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

/**
 * Capture the exact Order-submitted bytes at the transport boundary and link
 * prepared/confirmed/unconfirmed evidence before any controlling mutation.
 */
export const createInvocationEvidenceSink = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId | null,
  triggeringRunEventId: RunEventId,
  binding: Readonly<{ ref: EvidenceRef; rootRunId: RunId }>,
  selectedModel: RetainedModelSelection | null = null,
): ProviderInvocationCapture => {
  const preparedRefs = new Map<string, EvidenceRef>();
  const submittedPrompts = new Map<string, "CONFIRMED" | "UNCONFIRMED">();
  assertProviderBindingRoot(runtime, run, approvalId, binding);
  const current = getRun(runtime, run.id);
  const trigger = getRunEvent(runtime, triggeringRunEventId);
  if (
    !isProviderTurnTrigger(run, trigger) ||
    current.contextHash !== run.contextHash ||
    current.workItemId !== run.workItemId ||
    current.executionTaskId !== run.executionTaskId ||
    current.baselineCommit !== run.baselineCommit ||
    current.role !== run.role ||
    current.stage !== run.stage
  ) {
    throw new TypeError(
      "provider evidence trigger or context is not owned by the Run",
    );
  }
  const expectedProviderSessionId = current.providerSessionId;
  if (expectedProviderSessionId === null) {
    throw new TypeError("provider evidence requires an admitted Run session");
  }
  const productivePromptId = openCodePromptId(run, triggeringRunEventId);
  const repairPromptId = formatRepairPromptId(productivePromptId);
  const assertCaptureBinding = (
    event: Parameters<ProviderInvocationCapture>[0],
  ): void => {
    if (
      event.phase === "PREPARED" &&
      event.providerSessionId !== expectedProviderSessionId
    ) {
      throw new TypeError("provider evidence session is not owned by the Run");
    }
    if (event.phase === "PREPARED") {
      const expectedPromptId =
        event.kind === "PRODUCTIVE" ? productivePromptId : repairPromptId;
      if (event.promptId !== expectedPromptId) {
        throw new TypeError(
          "provider evidence prompt does not identify the exact Run turn",
        );
      }
      if (
        event.kind === "FORMAT_REPAIR" &&
        submittedPrompts.get(productivePromptId) !== "CONFIRMED"
      ) {
        throw new TypeError(
          "format repair has no confirmed productive request",
        );
      }
    }
    assertCapturedModel(event, selectedModel);
    if (
      event.phase === "PREPARED" &&
      selectedModel !== null &&
      canonicalJson(event.admittedModel) !== canonicalJson(selectedModel.model)
    ) {
      throw new TypeError(
        "provider readback model does not match retained instruction binding",
      );
    }
  };
  // D06.3: the prepared record separates the retained selection from the
  // observed admission. Submission records link to its exact hash.
  const recordedSelection =
    selectedModel === null
      ? {}
      : { model: selectedModel.model, modelOrigin: selectedModel.origin };
  return async (event) => {
    assertCaptureBinding(event);
    if (event.phase === "PREPARED") {
      if (preparedRefs.has(event.promptId)) {
        throw new TypeError("provider request was prepared more than once");
      }
      const root = `provider/${event.promptId}`;
      const request = writeRunEvidence(
        runtime,
        run.id,
        `${root}/request.txt`,
        new TextEncoder().encode(event.text),
        "text/plain; charset=utf-8",
      );
      const prepared = ProviderPreparedRequestSchema.parse({
        version: 2,
        runId: run.id,
        triggeringRunEventId,
        providerSessionId: event.providerSessionId,
        promptId: event.promptId,
        kind: event.kind,
        rootRunId: binding.rootRunId,
        bindingSha256: binding.ref.sha256,
        ...recordedSelection,
        admittedModel: event.admittedModel,
        request,
      });
      const preparedRef = writeRunEvidence(
        runtime,
        run.id,
        `${root}/prepared.json`,
        new TextEncoder().encode(canonicalJson(prepared) + "\n"),
        "application/json",
      );
      preparedRefs.set(event.promptId, preparedRef);
      appendRunEvent(runtime, run.id, {
        tag: "PROVIDER_DIAGNOSTICS_RECORDED",
        evidence: [request, preparedRef],
      });
      return;
    }
    const preparedRef = preparedRefs.get(event.promptId);
    if (preparedRef === undefined) {
      throw new TypeError(
        "provider submission has no prepared request evidence: " +
          event.promptId,
      );
    }
    if (submittedPrompts.has(event.promptId)) {
      throw new TypeError(
        "provider request submission was recorded more than once",
      );
    }
    const prepared = parseStrictJson(
      readEvidenceRef(runtime, run.id, preparedRef),
      ProviderPreparedRequestSchema,
    );
    readEvidenceRef(runtime, run.id, prepared.request);
    const submission = ProviderSubmissionSchema.parse({
      version: 2,
      runId: run.id,
      promptId: event.promptId,
      status: event.phase,
      preparedSha256: preparedRef.sha256,
    });
    const path =
      event.phase === "CONFIRMED"
        ? `provider/${event.promptId}/submitted.json`
        : `provider/${event.promptId}/submission-unconfirmed.json`;
    const ref = writeRunEvidence(
      runtime,
      run.id,
      path,
      new TextEncoder().encode(canonicalJson(submission) + "\n"),
      "application/json",
    );
    appendRunEvent(runtime, run.id, {
      tag: "PROVIDER_DIAGNOSTICS_RECORDED",
      evidence: [ref],
    });
    submittedPrompts.set(event.promptId, event.phase);
  };
};

/** Verify the exact current productive turn and any confirmed format repair.
 * Only capture-owned references linked after the triggering event can prove
 * submission; later controlling events may cite them but cannot create proof.
 */
export const readConfirmedProviderTurnEvidence = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId | null,
  triggeringRunEventId: RunEventId,
  binding: Readonly<{ ref: EvidenceRef; rootRunId: RunId }>,
  selectedModel: RetainedModelSelection | null,
  prompt: string | null,
  projection?: ProviderOutputProjection,
): readonly EvidenceRef[] => {
  // A newly prepared turn must be confirmed against the exact contextual
  // projection that produced its captured request. A role-only contract is
  // never substituted. Historical evidence passes prompt = null and is proved
  // from its original captured bytes, hashes, submission, turn, session and
  // retained model, never by regenerating a request under current rules.
  if (prompt !== null && projection === undefined) {
    throw new TypeError(
      "current provider turn confirmation requires its exact contextual projection",
    );
  }
  const currentProjection = projection ?? null;
  assertProviderBindingRoot(runtime, run, approvalId, binding);
  const current = getRun(runtime, run.id);
  const trigger = getRunEvent(runtime, triggeringRunEventId);
  if (
    !isProviderTurnTrigger(run, trigger) ||
    current.contextHash !== run.contextHash ||
    current.workItemId !== run.workItemId ||
    current.executionTaskId !== run.executionTaskId ||
    current.baselineCommit !== run.baselineCommit ||
    current.role !== run.role ||
    current.stage !== run.stage ||
    current.providerSessionId === null
  ) {
    throw new TypeError(
      "provider turn has no exact Run, trigger or admitted session",
    );
  }
  const sessionId = current.providerSessionId;
  const history = listRunEvents(runtime, run.id);
  const captured = (path: string) => {
    const match = providerCaptureAtPath(runtime, run, history, path, currentProjection !== null);
    if (match.event.sequence <= trigger.sequence) {
      throw new TypeError(
        "provider capture precedes its exact trigger: " + path,
      );
    }
    return match;
  };
  const productiveId = openCodePromptId(run, triggeringRunEventId);
  const repairId = formatRepairPromptId(productiveId);
  const diagnosticCapture = captured(
    "provider/" + productiveId + "/diagnostic.json",
  );
  const diagnostic = parseStrictJson(
    readEvidenceRef(runtime, run.id, diagnosticCapture.ref),
    ProviderDiagnosticRecordSchema,
  );
  if (
    diagnostic.promptId !== productiveId ||
    diagnostic.providerSessionId !== sessionId ||
    diagnostic.outcome !== "SUCCEEDED" ||
    diagnostic.failurePhase !== null ||
    diagnostic.exceptionMessage !== null ||
    diagnostic.formatRepairSucceeded !==
      (diagnostic.formatRepairAttempted ? true : null)
  ) {
    throw new TypeError(
      "provider diagnostic does not prove successful exact turn",
    );
  }
  const admittedModel = OpenCodeModelRefSchema.parse({
    providerID: diagnostic.providerId,
    id: diagnostic.modelId,
  });
  if (
    selectedModel !== null &&
    canonicalJson(selectedModel.model) !== canonicalJson(admittedModel)
  ) {
    throw new TypeError(
      "provider diagnostic model differs from retained selection",
    );
  }
  const confirmed = (
    promptId: string,
    kind: "PRODUCTIVE" | "FORMAT_REPAIR",
    text: string | null,
    afterSequence: number,
  ) => {
    const root = "provider/" + promptId;
    const preparedCapture = captured(root + "/prepared.json");
    const requestCapture = captured(root + "/request.txt");
    const submittedCapture = captured(root + "/submitted.json");
    if (
      evidenceRefAtPath(
        runtime,
        run.id,
        root + "/submission-unconfirmed.json",
      ) !== null ||
      preparedCapture.event.id !== requestCapture.event.id ||
      preparedCapture.event.sequence <= afterSequence ||
      submittedCapture.event.sequence <= preparedCapture.event.sequence ||
      submittedCapture.event.sequence >= diagnosticCapture.event.sequence
    ) {
      throw new TypeError(
        "provider capture has invalid submission order or competing marker",
      );
    }
    const prepared = parseStrictJson(
      readEvidenceRef(runtime, run.id, preparedCapture.ref),
      ProviderPreparedRequestSchema,
    );
    const submission = parseStrictJson(
      readEvidenceRef(runtime, run.id, submittedCapture.ref),
      ProviderSubmissionSchema,
    );
    if (
      prepared.version !== 2 ||
      submission.version !== 2 ||
      prepared.runId !== run.id ||
      prepared.triggeringRunEventId !== triggeringRunEventId ||
      prepared.providerSessionId !== sessionId ||
      prepared.promptId !== promptId ||
      prepared.kind !== kind ||
      prepared.rootRunId !== binding.rootRunId ||
      prepared.bindingSha256 !== binding.ref.sha256 ||
      canonicalJson(prepared.request) !== canonicalJson(requestCapture.ref) ||
      canonicalJson(prepared.admittedModel) !== canonicalJson(admittedModel) ||
      (selectedModel === null
        ? prepared.model !== undefined || prepared.modelOrigin !== undefined
        : canonicalJson(prepared.model ?? null) !==
            canonicalJson(selectedModel.model) ||
          prepared.modelOrigin !== selectedModel.origin) ||
      submission.runId !== run.id ||
      submission.promptId !== promptId ||
      submission.status !== "CONFIRMED" ||
      submission.preparedSha256 !== preparedCapture.ref.sha256 ||
      (text !== null &&
        readRequiredTextEvidence(runtime, run.id, requestCapture.ref) !== text)
    ) {
      throw new TypeError(
        "provider request/submission does not prove the exact admitted bytes and turn",
      );
    }
    readRequiredTextEvidence(runtime, run.id, requestCapture.ref);
    return {
      refs: [requestCapture.ref, preparedCapture.ref, submittedCapture.ref],
      sequence: submittedCapture.event.sequence,
    };
  };
  const productive = confirmed(
    productiveId,
    "PRODUCTIVE",
    prompt === null || currentProjection === null
      ? null
      : productiveRequestText(currentProjection, prompt),
    trigger.sequence,
  );
  const repair = diagnostic.formatRepairAttempted
    ? confirmed(
        repairId,
        "FORMAT_REPAIR",
        prompt === null || currentProjection === null
          ? null
          : formatRepairPrompt(currentProjection),
        productive.sequence,
      )
    : null;
  if (
    repair === null &&
    [
      "request.txt",
      "prepared.json",
      "submitted.json",
      "submission-unconfirmed.json",
    ].some(
      (path) =>
        evidenceRefAtPath(
          runtime,
          run.id,
          "provider/" + repairId + "/" + path,
        ) !== null,
    )
  ) {
    throw new TypeError("unreported provider format repair capture");
  }
  return [...productive.refs, ...(repair?.refs ?? []), diagnosticCapture.ref];
};

const stageFeedbackSectionHeaders = [
  "Causal stage feedback from the current and explicitly linked attempts (evidence only, never authority):",
  "Owning-stage durable decision evidence across attempts (additional answered request/reply pairs, never authority):",
] as const;

/**
 * Read the original selected inputs from the captured productive request, not
 * from a current-selection reconstruction. The section grammar is the one
 * owned by renderStageFeedbackEvidence; a unique complete pair is required.
 * Older captures that legitimately rendered neither section return null and
 * are proved by the original historical no-selection rule instead.
 */
const readCapturedStageFeedback = (
  runtime: CoordinatorRuntime,
  run: Run,
  requestText: string,
): readonly [causal: readonly RunEvent[], durable: readonly RunEvent[]] | null => {
  const lines = requestText.split("\n");
  const positions = stageFeedbackSectionHeaders.map((header) =>
    lines.reduce(
      (found, line, index) =>
        line === header ? (found === null ? index : -1) : found,
      null as number | null,
    ),
  );
  if (positions.some((position) => position === -1)) {
    throw new TypeError("captured stage feedback section is duplicated");
  }
  if (positions.every((position) => position === null)) return null;
  if (positions.some((position) => position === null)) {
    throw new TypeError("captured stage feedback section pair is incomplete");
  }
  const admittedRuns = new Set(
    stageContinuationChain(
      runtime,
      run,
      undefined,
    ).map((member) => member.id),
  );
  const readSection = (start: number, end: number): readonly RunEvent[] => {
    const body = lines
      .slice(start + 1, end === -1 ? undefined : end)
      .find((line) => line.trim().length > 0);
    if (body === undefined) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      throw new TypeError("captured stage feedback section is not canonical JSON");
    }
    if (!Array.isArray(parsed)) {
      throw new TypeError("captured stage feedback section is not an array");
    }
    return parsed.map((value) => {
      const event = RunEventSchema.parse(value);
      const persisted = getRunEvent(runtime, event.id);
      if (
        canonicalJson(persisted.event) !== canonicalJson(event.event) ||
        persisted.runId !== event.runId ||
        !admittedRuns.has(event.runId)
      ) {
        throw new TypeError(
          "captured stage feedback does not match its persisted admitted event",
        );
      }
      return persisted;
    });
  };
  const causal = readSection(positions[0]!, positions[1]!);
  const durable = readSection(positions[1]!, -1);
  return [causal, durable];
};

/** Verify compact same-turn proof of an admitted upstream completion without
 * reconstructing its historical authority prompt or inventing legacy proof. */
export const readStageConformanceFeedback = (
  runtime: CoordinatorRuntime,
  run: Run,
  conformance: RunEvent,
): readonly RunEvent[] | null => {
  if (
    conformance.runId !== run.id ||
    conformance.event.tag !== "CONFORMANCE_PASSED"
  ) {
    throw new TypeError(
      "upstream conformance does not identify the admitted Run",
    );
  }
  const admitted = conformance.event;
  const history = listRunEvents(runtime, run.id);
  const completion = history.find(
    (event) => event.event.tag === "STAGE_COMPLETED",
  );
  if (completion === undefined || completion.sequence >= conformance.sequence) {
    throw new TypeError("upstream conformance lacks its exact completion");
  }
  const trigger = history.findLast(
    (event) =>
      event.sequence < completion.sequence && isProviderTurnTrigger(run, event),
  );
  // Historical conformance can predate capture or even the retained start event.
  if (trigger === undefined) return null;
  const promptId = openCodePromptId(run, trigger.id);
  const path = "provider/" + promptId + "/prepared.json";
  const preparedRef = evidenceRefAtPath(runtime, run.id, path);
  if (preparedRef === null) return null;
  const prepared = parseStrictJson(
    readEvidenceRef(runtime, run.id, preparedRef),
    ProviderPreparedRequestSchema,
  );
  if (prepared.version !== 2) return null;
  const binding = instructionBindingEvidenceForRun(runtime, run);
  if (binding === null)
    throw new TypeError(
      "current upstream conformance lacks instruction binding",
    );
  const retained = readInstructionBindingRoot(runtime, run, null);
  const method = retained.methods[0];
  if (
    method === undefined ||
    retained.methods.length !== 1 ||
    method.role !== "STAGE" ||
    method.stage !== run.stage ||
    method.qa
  ) {
    throw new TypeError(
      "upstream conformance has no exact retained STAGE method",
    );
  }
  const model = resolveRetainedModelForRun(runtime, run, null, method);
  const proof = readConfirmedProviderTurnEvidence(
    runtime,
    run,
    null,
    trigger.id,
    binding,
    model,
    null,
  );
  const capture = providerCaptureAtPath(
    runtime,
    run,
    history,
    "provider/" + promptId + "/diagnostic.json",
  );
  if (
    capture.event.sequence >= completion.sequence ||
    proof.some(
      (ref) =>
        !admitted.evidence.some(
          (link) => canonicalJson(link) === canonicalJson(ref),
        ),
    )
  ) {
    throw new TypeError(
      "upstream conformance lacks exact admitted turn evidence",
    );
  }
  const requestText = readRequiredTextEvidence(
    runtime,
    run.id,
    prepared.request,
  );
  const captured = readCapturedStageFeedback(runtime, run, requestText);
  const [causal, durable] =
    captured ??
    (() => {
      // Older v2 captures omitted both sections. The original no-selection
      // rule applies: the owning-stage attempts at that exact trigger carried
      // no selected input and no answered durable-decision request.
      const [originalCausal, originalDurable] = stageDecisionEvidence(
        runtime,
        run,
        trigger.id,
      );
      if (originalCausal.length !== 0 || originalDurable.length !== 0) {
        throw new TypeError(
          "historical conformance lacks captured selection for non-empty feedback",
        );
      }
      return [originalCausal, originalDurable] as const;
    })();
  if (
    captured !== null &&
    requestText.split(renderStageFeedbackEvidence(causal, durable)).length !== 2
  ) {
    throw new TypeError(
      "upstream conformance request does not prove its captured selected feedback",
    );
  }
  const rationale = history.filter(
    (event) =>
      event.sequence > capture.event.sequence &&
      event.sequence < conformance.sequence &&
      event.event.tag === "AGENT_MESSAGE_FINAL",
  );
  if (
    rationale.length !== 1 ||
    rationale[0]?.event.tag !== "AGENT_MESSAGE_FINAL" ||
    rationale[0].event.text.trim().length === 0
  ) {
    throw new TypeError(
      "upstream conformance lacks its exact final-message rationale",
    );
  }
  validatePayloadEvidence(runtime, run.id, rationale[0].event);
  return [...causal, ...durable, rationale[0], completion];
};

export const renderArtifacts = async (
  workItem: WorkItem,
  artifacts: readonly ArtifactRef[],
  stateRoot?: string,
): Promise<string> => {
  const chunks: string[] = [];
  const orderGroups = new Map<string, ArtifactRef[]>();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  for (const artifact of artifacts) {
    if (artifact.workItemId !== workItem.id)
      throw new TypeError("context artifact belongs to another WorkItem");
    if (artifact.orderSource !== undefined) {
      const key = canonicalJson([
        artifact.repositoryPath,
        artifact.sha256,
        artifact.gitCommit,
        artifact.orderSource.ownerVersion,
      ]);
      const group = orderGroups.get(key) ?? [];
      group.push(artifact);
      orderGroups.set(key, group);
      continue;
    }
    const bytes = await readArtifactBytes(
      stateRoot,
      workItem.repositoryRoot,
      artifact,
    );
    chunks.push(
      "--- " +
        artifact.repositoryPath +
        " [" +
        artifact.role +
        "/" +
        (artifact.authorityLayer ?? "none") +
        "] ---\n" +
        decoder.decode(bytes),
    );
  }
  for (const group of orderGroups.values()) {
    const first = group[0]!;
    const bytes = await readArtifactBytes(
      stateRoot,
      workItem.repositoryRoot,
      first,
    );
    for (const artifact of group) verifyOrderAuthorityBytes(artifact, bytes);
    const bindings = group.map((artifact) => artifact.orderSource!);
    const ranges = bindings
      .flatMap((source) => source.ranges)
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged: [number, number][] = [];
    for (const [start, end] of ranges) {
      const last = merged.at(-1);
      if (last !== undefined && start <= last[1])
        last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
    }
    chunks.push(
      "--- Order authority (read-only): " +
        first.repositoryPath +
        " ---\n" +
        canonicalJson({
          sourceCommit: first.gitCommit,
          sha256: first.sha256,
          bindings,
        }) +
        "\n" +
        merged
          .map(([start, end]) => decoder.decode(bytes.subarray(start, end)))
          .join("\n\n"),
    );
  }
  return chunks.join("\n\n");
};

export const insertRun = (runtime: CoordinatorRuntime, value: Run): Run => {
  requireRuntimeInfrastructureSound(runtime);
  const run = RunSchema.parse(value);
  storeRun(runtime.database, run);
  return run;
};

export const nextAttempt = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  stage: WorkStage,
  executionTaskId: ExecutionTaskId | null,
): number =>
  nextRunAttempt(runtime.database, workItemId, stage, executionTaskId);

export const persistProviderEvents = (
  runtime: CoordinatorRuntime,
  run: Run,
  events: readonly RunEventPayload[],
): readonly RunEvent[] => {
  for (const payload of events) validatePayloadEvidence(runtime, run.id, payload);
  const persisted: RunEvent[] = [];
  for (const payload of events) {
    persisted.push(appendRunEvent(runtime, run.id, payload));
  }
  return persisted;
};

type AgentActivityEvent = Extract<
  RunEventPayload,
  { tag: "AGENT_ACTIVITY_RECORDED" }
>;

export const createAgentActivityRecorder = (
  runtime: CoordinatorRuntime,
  runId: RunId,
): ((activity: AgentActivityEvent) => void) => {
  let count = 0;
  let lastKey: string | null = null;
  return (activity) => {
    if (count >= 32) return;
    const payload = RunEventPayloadSchema.parse(activity);
    if (payload.tag !== "AGENT_ACTIVITY_RECORDED") {
      throw new TypeError(
        "activity recorder accepts only AGENT_ACTIVITY_RECORDED",
      );
    }
    const key = canonicalJson({
      category: payload.category,
      resource: payload.resource,
      summary: payload.summary,
    });
    if (key === lastKey) return;
    appendRunEvent(runtime, runId, payload);
    lastKey = key;
    count += 1;
  };
};

export const recordStageProviderBatchAdmissionDiagnostic = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  triggeringRunEventId: RunEventId,
  code: StageProviderBatchRejectionCode,
  payloads: readonly RunEventPayload[],
): readonly EvidenceRef[] => {
  const tags = payloads.map((payload) => payload.tag);
  const diagnostic = StageProviderBatchAdmissionDiagnosticSchema.parse({
    phase: "ORDER_STAGE_BATCH_ADMISSION",
    code,
    eventTags: tags.slice(0, 32),
    truncated: tags.length > 32,
  });
  const evidence = [
    writeRunEvidence(
      runtime,
      runId,
      `provider/${triggeringRunEventId}/order-stage-batch-admission.json`,
      new TextEncoder().encode(canonicalJson(diagnostic) + "\n"),
      "application/json",
    ),
  ];
  appendRunEvent(runtime, runId, {
    tag: "PROVIDER_DIAGNOSTICS_RECORDED",
    evidence,
  });
  return evidence;
};

export const recordProviderDiagnostics = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  record: ProviderDiagnosticRecord,
  stderr: Uint8Array | null,
): readonly EvidenceRef[] => {
  const diagnostic = ProviderDiagnosticRecordSchema.parse(record);
  const root = `provider/${diagnostic.promptId}`;
  const evidence: EvidenceRef[] = [
    writeRunEvidence(
      runtime,
      runId,
      `${root}/diagnostic.json`,
      new TextEncoder().encode(canonicalJson(diagnostic) + "\n"),
      "application/json",
    ),
  ];
  if (stderr !== null && stderr.byteLength > 0) {
    evidence.push(
      writeRunEvidence(
        runtime,
        runId,
        `${root}/stderr.txt`,
        stderr,
        "text/plain; charset=utf-8",
      ),
    );
  }
  appendRunEvent(runtime, runId, {
    tag: "PROVIDER_DIAGNOSTICS_RECORDED",
    evidence,
  });
  return evidence;
};

export const stopActiveProvider = async (
  runtime: CoordinatorRuntime,
  runId: RunId,
): Promise<void> => {
  const draining = runtime.activeProviderDrains.get(runId);
  if (draining !== undefined) return draining;
  const active = runtime.activeProviders.get(runId);
  if (active === undefined) return;
  active.cancellation.abort(new TypeError("provider owner retired"));
  const drain = (async () => {
    await stopOpenCodeServer(active.server);
    if (runtime.activeProviders.get(runId) !== active)
      throw new TypeError("provider drain ownership changed");
    runtime.activeProviders.delete(runId);
  })();
  runtime.activeProviderDrains.set(runId, drain);
  try {
    await drain;
  } catch (error) {
    throw latchRuntimeInfrastructureFault(runtime, error);
  } finally {
    // Failed drain retains the active provider and its ownership.
    runtime.activeProviderDrains.delete(runId);
  }
};

type RunFailurePayload = Extract<
  RunEventPayload,
  { tag: "PROVIDER_FAILED" | "PRODUCTIVE_INVOCATION_FAILED" }
>;

const runFailureDetailLimit = 16 * 1024;
const boundedRunFailureDetail = (detail: string): string => {
  if (detail.length <= runFailureDetailLimit) return detail;
  const marker = "...[failure detail truncated]...";
  const available = runFailureDetailLimit - marker.length;
  const head = Math.floor(available / 2);
  return detail.slice(0, head) + marker + detail.slice(-available + head);
};

// Synchronous writer for an existing mutation transaction. Execution alone
// owns the corresponding task/budget/aggregate settlement.
export const persistRunFailure = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  payload: RunFailurePayload,
): Run => {
  const current = getRun(runtime, runId);
  if (!activeRunStatuses.has(current.status)) return current;
  const diagnosticEvidence =
    payload.tag === "PROVIDER_FAILED"
      ? latestProviderDiagnosticEvidence(runtime, runId)
      : null;
  const candidate = diagnosticEvidence !== null && payload.evidence.length === 0
    ? { ...payload, evidence: diagnosticEvidence } : payload;
  const verified: EvidenceRef[] = [];
  const unavailable: string[] = [];
  for (const ref of candidate.evidence) {
    try {
      readEvidenceRef(runtime, runId, ref);
      verified.push(ref);
    } catch (error) {
      if (productiveInvocationFailureClassification(error) !== "PRECONDITION_FAILED") throw error;
      unavailable.push(error instanceof Error ? error.message : String(error));
    }
  }
  // Keep historical diagnostic events immutable. Never attach a known-broken
  // reference to a new failure event or hide the reason it cannot be attached.
  const persistedPayload: RunFailurePayload = unavailable.length === 0 ? candidate : {
    ...candidate, evidence: verified,
    detail: boundedRunFailureDetail([candidate.detail, ...unavailable].join("\n")),
  };
  validatePayloadEvidence(runtime, runId, persistedPayload);
  appendRunEvent(runtime, runId, persistedPayload);
  return updateRun(runtime, runId, {
    status: "FAILED",
    terminalClassification:
      persistedPayload.tag === "PROVIDER_FAILED"
        ? "PROVIDER_FAILURE"
        : persistedPayload.classification,
    endedAt: nowIsoDateTime(),
  });
};

const providerFailureDetailFrom = (
  error: unknown,
): ProviderTurnFailureDetail | null => {
  if (error === null || typeof error !== "object") return null;
  const candidate = (error as { providerFailureDetail?: unknown })
    .providerFailureDetail;
  if (candidate === null || typeof candidate !== "object" || candidate === undefined)
    return null;
  const detail = candidate as Record<string, unknown>;
  const { promptId, providerSessionId, message } = detail;
  const { code, status, retry } = detail;
  if (
    typeof promptId !== "string" ||
    typeof providerSessionId !== "string" ||
    typeof message !== "string" ||
    (code !== null && typeof code !== "string") ||
    (status !== null && typeof status !== "string") ||
    (retry !== null && typeof retry !== "string")
  ) {
    return null;
  }
  // Typed construction: every field is narrowed before it is placed into the
  // canonical failure-detail shape; no double assertion or escape hatch.
  return {
    promptId,
    providerSessionId,
    message,
    code: typeof code === "string" ? code : null,
    status: typeof status === "string" ? status : null,
    retry: typeof retry === "string" ? retry : null,
  };
};

export const runFailurePayload = (
  classification: Extract<
    NonNullable<Run["terminalClassification"]>,
    "PRECONDITION_FAILED" | "ENVIRONMENT_BLOCKED"
  > | null,
  error: unknown,
  evidence: readonly EvidenceRef[] = [],
): RunFailurePayload => {
  if (classification !== null) {
    const detail = boundedRunFailureDetail(
      error instanceof Error ? error.message : String(error),
    );
    return {
      tag: "PRODUCTIVE_INVOCATION_FAILED",
      classification,
      detail: detail.length === 0 ? classification : detail,
      evidence,
    };
  }
  // PROVIDER_FAILED.detail is the P6 §34 failure owner: retain the bounded,
  // redacted cause of the exact admitted turn, with code/status/retry facts
  // only when the provider actually supplied them, otherwise an honest
  // generic failure. Never fabricate facts from another turn or diagnostic.
  const providerDetail = providerFailureDetailFrom(error);
  const detail = boundedRunFailureDetail(
    providerDetail === null
      ? error instanceof Error
        ? error.message
        : String(error)
      : providerFailureDetailText(providerDetail),
  );
  return {
    tag: "PROVIDER_FAILED",
    detail: detail.length === 0 ? "provider invocation failed" : detail,
    evidence,
  };
};

export const failRunForProductiveInvocation = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  classification: Extract<
    NonNullable<Run["terminalClassification"]>,
    "PRECONDITION_FAILED" | "ENVIRONMENT_BLOCKED"
  >,
  error: unknown,
  evidence: readonly EvidenceRef[] = [],
): Run =>
  withTransaction(runtime.database, () =>
    persistRunFailure(
      runtime,
      runId,
      runFailurePayload(classification, error, evidence),
    ),
  );

export const failRunForProvider = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  error: unknown,
  evidence: readonly EvidenceRef[] = [],
): Run =>
  withTransaction(runtime.database, () =>
    persistRunFailure(runtime, runId, runFailurePayload(null, error, evidence)),
  );

/* ------------------------------------------------------------------------ *
 * D06.4 — read-only affected-work readiness projection
 * ------------------------------------------------------------------------ */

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
 * Project the currently effective model selection for every existing
 * assignment and the retained selection of every admitted chain. This is a
 * pure read: it never re-resolves a retained selection, mutates admitted work,
 * replays a turn or changes the current configuration.
 */
export const projectInstructionModelReadiness = (
  runtime: CoordinatorRuntime,
  config: AgentInstructionsConfig,
): InstructionModelReadiness => {
  const configuredDefault = runtime.config.model;
  const effectiveFor = (
    key: Readonly<{
      kind: WorkItemKind;
      stage: InstructionStage;
      role: RunRole;
      qa: boolean;
    }>,
  ): Readonly<{
    model: OpenCodeModelRef;
    origin: InstructionModelOrigin;
  }> | null => {
    try {
      return resolveEffectiveInstructionModel(config, key, configuredDefault);
    } catch {
      return null;
    }
  };
  const assignments: InstructionModelReadinessAssignment[] =
    config.assignments.map((assignment) => {
      const selected = effectiveFor(assignment);
      return {
        kind: assignment.kind,
        stage: assignment.stage,
        role: assignment.role,
        qa: assignment.qa,
        selectedModel: selected?.model ?? null,
        origin: selected?.origin ?? "MISSING",
      };
    });

  const retainedChains: InstructionModelReadinessChain[] = [];
  for (const workItem of loadWorkItems(runtime.database)) {
    const runs = [...loadRunsForWorkItem(runtime.database, workItem.id)].sort(
      (a, b) => a.attempt - b.attempt,
    );
    const byId = new Map(runs.map((run) => [run.id, run]));
    const chainKeys = new Map<RunId, RunId | ExecutionTaskId>();
    const chains = new Map<RunId | ExecutionTaskId, Run[]>();
    const continued = new Set<RunId>();
    for (const run of runs) {
      let key: RunId | ExecutionTaskId = run.executionTaskId ?? run.id;
      if (run.role === "STAGE") {
        const starts = listRunEvents(runtime, run.id).filter(
          (event) => event.event.tag === "STAGE_STARTED",
        );
        if (
          starts.length > 1 ||
          (hasInstructionBinding(runtime, run) && starts.length !== 1)
        ) {
          throw new TypeError(
            "ambiguous or missing retained STAGE chain start",
          );
        }
        const start = starts[0]?.event;
        if (
          start?.tag === "STAGE_STARTED" &&
          (start.stage !== run.stage ||
            start.mode !== run.mode ||
            start.contextHash !== run.contextHash)
        ) {
          throw new TypeError("retained STAGE start does not identify its Run");
        }
        if (
          start?.tag === "STAGE_STARTED" &&
          start.continuedFromRunId !== undefined
        ) {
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
            throw new TypeError(
              "retained STAGE continuation does not identify its predecessor chain",
            );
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
      const stageChain = chain[0]!.role === "STAGE";
      const root = stageChain
        ? [...chain]
            .reverse()
            .find(
              (run) =>
                evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_PATH) !==
                null,
            )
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
        const memberBinding = readInstructionBindingRoot(
          runtime,
          member,
          approvalId,
        );
        if (stageChain) {
          const start = listRunEvents(runtime, member.id).find(
            (event) => event.event.tag === "STAGE_STARTED",
          );
          if (
            start?.event.tag !== "STAGE_STARTED" ||
            memberBinding.legacyPredecessorRunId !==
              (start.event.continuedFromRunId ?? null)
          ) {
            throw new TypeError(
              "retained STAGE binding disagrees with its continuation lineage",
            );
          }
          if (start.event.continuedFromRunId !== undefined) {
            const predecessor = byId.get(start.event.continuedFromRunId)!;
            if (hasInstructionBinding(runtime, predecessor)) {
              const prior = readInstructionBindingRoot(
                runtime,
                predecessor,
                null,
              );
              const priorMethod = prior.methods[0];
              const method = memberBinding.methods[0];
              if (
                priorMethod === undefined ||
                method === undefined ||
                prior.methods.length !== 1 ||
                memberBinding.methods.length !== 1 ||
                prior.configurationSha256 !==
                  memberBinding.configurationSha256 ||
                canonicalJson(priorMethod.prompt) !==
                  canonicalJson(method.prompt) ||
                canonicalJson(priorMethod.skills) !==
                  canonicalJson(method.skills) ||
                priorMethod.kind !== method.kind ||
                priorMethod.stage !== method.stage ||
                priorMethod.role !== method.role ||
                priorMethod.qa !== method.qa ||
                (priorMethod.model === undefined
                  ? method.modelOrigin !== "LEGACY_PROVEN"
                  : canonicalJson(priorMethod.model) !==
                      canonicalJson(method.model ?? null) ||
                    priorMethod.modelOrigin !== method.modelOrigin)
              ) {
                throw new TypeError(
                  "retained STAGE continuation changed its method or selected model",
                );
              }
            }
          }
        } else if (memberBinding.runId !== root.id) {
          throw new TypeError(
            "retained task member refers to a different root",
          );
        }
        return readRunModelSelection(runtime, member, approvalId);
      });
      const status = chain[chain.length - 1]!.status;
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
            ? { model: method.model, origin: method.modelOrigin }
            : selected.length === 0
              ? null
              : {
                  model: selected.at(-1)!.selectedModel!,
                  origin: selected.at(-1)!.origin,
                };
        if (
          retained !== null &&
          selected.some(
            (value) =>
              canonicalJson(value.selectedModel) !==
              canonicalJson(retained.model),
          )
        ) {
          throw new TypeError(
            "retained chain contains conflicting selected models",
          );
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
            (canonicalJson(retained.model) !== canonicalJson(current.model) ||
              retained.origin !== current.origin),
        });
      }
    }
  }
  return { configuredDefault, assignments, retainedChains };
};
