import { type AgentActivityCategory, type AgentInstructionsConfig, type ApprovalId, type CandidateReviewEvent, type ArtifactRef, EvidencePathSchema, evidenceRefsInPayload, type EvidenceRef, type ExecutionTaskId, type InstructionBinding, InstructionBindingSchema, type InstructionBindingReference, InstructionBindingReferenceSchema, type InstructionMethod, type InstructionStage, type InstructionModelOrigin, ModelSelectionOriginSchema, type ModelSelectionOrigin, OpenCodeModelRefSchema, type OpenCodeModelRef, ProviderDiagnosticRecordSchema, type ProviderDiagnosticRecord, ProviderPreparedRequestSchema, ProviderSubmissionSchema, type Sha256, StageProviderBatchAdmissionDiagnosticSchema, type StageProviderBatchRejectionCode, type Run, type RunEvent, type RunEventId, type RunEventPayload, RunEventPayloadSchema, RunEventSchema, type RunId, type RunRole, RunSchema, type WorkItem, type WorkItemId, type WorkItemKind, type WorkStage } from "../core/contracts.ts";
import { canonicalJson } from "../core/canonical.ts";

import { findBoundInstructionMethod, resolveEffectiveInstructionModel } from "../core/agent-instructions.ts";
import { readArtifactBytes, verifyOrderAuthorityBytes } from "../shell/authority-bytes.ts";
import { productiveInvocationFailure, productiveInvocationFailureClassification, stopOpenCodeServer } from "../shell/opencode.ts";
import { formatRepairPrompt, formatRepairPromptId, openCodePromptId, productiveRequestText, providerFailureDetailText, type ProviderInvocationCapture, type ProviderOutputProjection, type ProviderTurnFailureDetail } from "../shell/opencode-turn.ts";import {
  newRunEventId,
  nowIsoDateTime,
  observeRunEvidenceBytes,
  sha256,
  writeRunEvidenceBytes,
} from "../shell/runtime.ts";
import { loadRun, loadApprovalsForWorkItem, loadCandidateReviewEvents, loadTaskStatesForApproval, loadCurrentApprovalForWorkItem, loadRunningExecutionTaskLinks, loadRunsForExecutionTask, loadRunEvent, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItems, nextRunAttempt, nextRunEventSequence, storeRun, storeRunEvent, updateStoredRun, withTransaction } from "../shell/sqlite.ts";
import { latchRuntimeInfrastructureFault, requireRuntimeInfrastructureSound, type CoordinatorRuntime } from "./runtime.ts";

import { getRun, appendRunEvent, listRunEvents } from "./run.ts";
import { writeRunEvidence, readEvidenceRef, evidenceRefAtPath, parseStrictJson, readRequiredTextEvidence, providerCaptureAtPath } from "./run-evidence.ts";
import { isProviderTurnTrigger } from "./run-history.ts";
import { isDurableDecisionRequest } from "../core/stage-admission";
import { linkedSubmission } from "../core/candidate-verification";

const INSTRUCTION_BINDING_PATH = "instructions/binding.json";

const INSTRUCTION_BINDING_REFERENCE_PATH =
  "instructions/binding-reference.json";

export const sameNullable = <T>(left: T | null, right: T | null): boolean =>
  left === right;

/** The exact model reference and origin retained with a governed method binding. */
export type RetainedModelSelection = Readonly<{
  model: OpenCodeModelRef;
  origin: ModelSelectionOrigin;
}>;

export const isModelRef = (value: unknown): value is OpenCodeModelRef =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { providerID?: unknown }).providerID === "string" &&
  (value as { providerID: string }).providerID.length > 0 &&
  typeof (value as { id?: unknown }).id === "string" &&
  (value as { id: string }).id.length > 0;

export const isModelOrigin = (value: unknown): value is ModelSelectionOrigin =>
  ModelSelectionOriginSchema.safeParse(value).success;

/**
 * D06.2 fail-closed guard. Chains bound before model selection (and legacy
 * first admissions) keep their D05.3 binding law and carry no fabricated
 * historical model claim, so a wholly absent selection is admitted. A
 * partially present, malformed or corrupt selection fails closed.
 */
export const validateRetainedModels = (binding: InstructionBinding): void => {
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

export const assertProviderBindingRoot = (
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

export type CapturedModelSelection = Readonly<{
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
