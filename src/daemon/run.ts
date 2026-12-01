import {
  type AgentActivityCategory,
  type ApprovalId,
  type ArtifactRef,
  EvidencePathSchema,
  type EvidenceRef,
  type ExecutionTaskId,
  type InstructionBinding,
  InstructionBindingSchema,
  type InstructionBindingReference,
  InstructionBindingReferenceSchema,
  type InstructionMethod,
  type InstructionStage,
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
import { findBoundInstructionMethod } from "../core/agent-instructions.ts";
import { readArtifactBytes, verifyOrderAuthorityBytes } from "../shell/authority-bytes.ts";
import {
  stopOpenCodeServer,
  type ProviderInvocationCapture,
} from "../shell/opencode.ts";
import {
  newRunEventId,
  nowIsoDateTime,
  readRunEvidenceBytes,
  sha256,
  writeRunEvidenceBytes,
} from "../shell/runtime.ts";
import {
  loadRun,
  loadRunEvent,
  loadRunEvents,
  loadRunsForWorkItem,
  nextRunAttempt,
  nextRunEventSequence,
  storeRun,
  storeRunEvent,
  updateStoredRun,
  withTransaction,
} from "../shell/sqlite.ts";
import { type CoordinatorRuntime } from "./runtime.ts";

export const activeRunStatuses = new Set(["RUNNING", "WAITING_FOR_INPUT"]);

export const getRun = (
  runtime: CoordinatorRuntime,
  runId: RunId,
): Run => loadRun(runtime.database, runId);

export const listRuns = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): readonly Run[] => loadRunsForWorkItem(runtime.database, workItemId);

export const listRunEvents = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  afterSequence = 0,
): readonly RunEvent[] => loadRunEvents(runtime.database, runId, afterSequence);

export const getRunEvent = (
  runtime: CoordinatorRuntime,
  eventId: RunEventId,
): RunEvent => loadRunEvent(runtime.database, eventId);

export const appendRunEvent = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  event: RunEventPayload,
): RunEvent => {
  const value = RunEventSchema.parse({
    id: newRunEventId(),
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
  const path = EvidencePathSchema.parse(relativePath);
  if (mediaType.length === 0) throw new TypeError("evidence mediaType must be non-empty");
  const digest = writeRunEvidenceBytes(runtime.stateRoot, runId, path, bytes);
  return { relativePath: path, sha256: digest, mediaType };
};

export const evidenceRefsInPayload = (event: RunEventPayload): readonly EvidenceRef[] => {
  if (event.tag === "REVIEW_PASSED" || event.tag === "REVIEW_FAILED") {
    return [...event.evidence, ...(event.qaAssessments ?? []).flatMap(assessment => assessment.evidence)];
  }
  if ("evidence" in event && Array.isArray(event.evidence)) return event.evidence;
  if (event.tag === "CANDIDATE_STATE_RECORDED") return [event.patch];
  return [];
};

export const readEvidenceRef = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  ref: EvidenceRef,
): Uint8Array => {
  const bytes = readRunEvidenceBytes(
    runtime.stateRoot,
    runId,
    EvidencePathSchema.parse(ref.relativePath),
  );
  if (sha256(bytes) !== ref.sha256) {
    throw new TypeError("referenced evidence hash does not match persisted bytes");
  }
  return bytes;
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
    throw new TypeError("evidence path is not referenced by a persisted RunEvent");
  }
  return readEvidenceRef(runtime, runId, ref);
};

const INSTRUCTION_BINDING_PATH = "instructions/binding.json";
const INSTRUCTION_BINDING_REFERENCE_PATH = "instructions/binding-reference.json";

const evidenceRefAtPath = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  relativePath: string,
): EvidenceRef | null => {
  for (const event of listRunEvents(runtime, runId)) {
    const payload = event.event;
    if (payload.tag !== "PROVIDER_DIAGNOSTICS_RECORDED") continue;
    const found = payload.evidence.find((ref) => ref.relativePath === relativePath);
    if (found !== undefined) return found;
  }
  return null;
};

const parseStrictJson = <T>(bytes: Uint8Array, schema: { parse(value: unknown): T }): T => {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  return schema.parse(JSON.parse(text));
};

const sameNullable = <T>(left: T | null, right: T | null): boolean => left === right;

/** Write an immutable root binding and link it in the same Run decision transaction. */
export const recordInstructionBinding = (
  runtime: CoordinatorRuntime,
  run: Run,
  value: Omit<InstructionBinding, "version" | "runId">,
): EvidenceRef => {
  const binding = InstructionBindingSchema.parse({
    version: 1,
    runId: run.id,
    ...value,
  });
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
  value: Omit<InstructionBindingReference, "version" | "runId">,
): EvidenceRef => {
  const reference = InstructionBindingReferenceSchema.parse({
    version: 1,
    runId: run.id,
    ...value,
  });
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

const assertRootBindingIdentity = (
  binding: InstructionBinding,
  run: Run,
  approvalId: ApprovalId | null,
): void => {
  if (
    binding.runId !== run.id ||
    binding.workItemId !== run.workItemId ||
    !sameNullable(binding.approvalId, approvalId) ||
    !sameNullable(binding.executionTaskId, run.executionTaskId) ||
    binding.baselineCommit !== run.baselineCommit
  ) {
    throw new TypeError("retained instruction binding identity does not match its Run");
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
    const binding = parseStrictJson(
      readEvidenceRef(runtime, run.id, direct),
      InstructionBindingSchema,
    );
    assertRootBindingIdentity(binding, run, approvalId);
    return binding;
  }
  const referenceRef = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH);
  if (referenceRef === null) {
    throw new TypeError("governed instruction binding is missing for Run " + run.id);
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
    throw new TypeError("retained instruction binding reference identity does not match its Run");
  }
  const root = getRun(runtime, reference.rootRunId);
  if (
    root.workItemId !== run.workItemId ||
    !sameNullable(root.executionTaskId, run.executionTaskId) ||
    root.baselineCommit !== run.baselineCommit
  ) {
    throw new TypeError("retained instruction binding root belongs to another causal chain");
  }
  const rootRef = evidenceRefAtPath(runtime, root.id, INSTRUCTION_BINDING_PATH);
  if (rootRef === null || canonicalJson(rootRef) !== canonicalJson(reference.binding)) {
    throw new TypeError("retained instruction binding reference does not resolve to its root evidence");
  }
  const binding = parseStrictJson(readEvidenceRef(runtime, root.id, rootRef), InstructionBindingSchema);
  assertRootBindingIdentity(binding, root, approvalId);
  return binding;
};

/** Locate the retained root binding for a task's causal chain, if one exists. */
export const findTaskInstructionBindingRoot = (
  runtime: CoordinatorRuntime,
  history: readonly Run[],
): { root: Run; ref: EvidenceRef } | null => {
  for (const candidate of history) {
    const ref = evidenceRefAtPath(runtime, candidate.id, INSTRUCTION_BINDING_PATH);
    if (ref !== null) return { root: candidate, ref };
  }
  return null;
};

/** Whether a Run carries a governed binding (root or reference) at all. */
export const hasInstructionBinding = (
  runtime: CoordinatorRuntime,
  run: Run,
): boolean =>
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
): InstructionMethod => {
  const binding = readInstructionBindingRoot(runtime, run, approvalId);
  const referenceRef = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH);
  if (referenceRef !== null) {
    const reference = parseStrictJson(
      readEvidenceRef(runtime, run.id, referenceRef),
      InstructionBindingReferenceSchema,
    );
    if (
      reference.kind !== key.kind || reference.stage !== key.stage ||
      reference.role !== key.role || reference.qa !== key.qa
    ) {
      throw new TypeError("retained instruction binding reference has the wrong method key");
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
  const referenceRef = evidenceRefAtPath(runtime, run.id, INSTRUCTION_BINDING_REFERENCE_PATH);
  if (referenceRef === null) return null;
  const reference = parseStrictJson(
    readEvidenceRef(runtime, run.id, referenceRef),
    InstructionBindingReferenceSchema,
  );
  return { ref: reference.binding, rootRunId: reference.rootRunId };
};

/**
 * Capture the exact Order-submitted bytes at the transport boundary and link
 * prepared/confirmed/unconfirmed evidence before any controlling mutation.
 */
export const createInvocationEvidenceSink = (
  runtime: CoordinatorRuntime,
  run: Run,
  triggeringRunEventId: RunEventId,
  binding: Readonly<{ ref: EvidenceRef; rootRunId: RunId }>,
): ProviderInvocationCapture => {
  const preparedDigests = new Map<string, Sha256>();
  return async (event) => {
    if (event.phase === "PREPARED") {
      const root = `provider/${event.promptId}`;
      const request = writeRunEvidence(
        runtime,
        run.id,
        `${root}/request.txt`,
        new TextEncoder().encode(event.text),
        "text/plain; charset=utf-8",
      );
      const prepared = ProviderPreparedRequestSchema.parse({
        version: 1,
        runId: run.id,
        triggeringRunEventId,
        providerSessionId: event.providerSessionId,
        promptId: event.promptId,
        kind: event.kind,
        rootRunId: binding.rootRunId,
        bindingSha256: binding.ref.sha256,
        request,
      });
      const preparedRef = writeRunEvidence(
        runtime,
        run.id,
        `${root}/prepared.json`,
        new TextEncoder().encode(canonicalJson(prepared) + "\n"),
        "application/json",
      );
      preparedDigests.set(event.promptId, preparedRef.sha256);
      appendRunEvent(runtime, run.id, {
        tag: "PROVIDER_DIAGNOSTICS_RECORDED",
        evidence: [request, preparedRef],
      });
      return;
    }
    const preparedSha256 = preparedDigests.get(event.promptId);
    if (preparedSha256 === undefined) {
      throw new TypeError("provider submission has no prepared request evidence: " + event.promptId);
    }
    const submission = ProviderSubmissionSchema.parse({
      version: 1,
      runId: run.id,
      promptId: event.promptId,
      status: event.phase,
      preparedSha256,
    });
    const path = event.phase === "CONFIRMED"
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
  };
};

export const renderArtifacts = async (
  workItem: WorkItem,
  artifacts: readonly ArtifactRef[],
  stateRoot?: string,
): Promise<string> => {
  const chunks: string[] = [];
  const orderGroups = new Map<string, ArtifactRef[]>();
  const decoder = new TextDecoder("utf-8",{fatal:true,ignoreBOM:true});
  for (const artifact of artifacts) {
    if (artifact.workItemId !== workItem.id) throw new TypeError("context artifact belongs to another WorkItem");
    if (artifact.orderSource !== undefined) {
      const key = canonicalJson([artifact.repositoryPath,artifact.sha256,artifact.gitCommit,artifact.orderSource.ownerVersion]);
      const group = orderGroups.get(key) ?? [];
      group.push(artifact);
      orderGroups.set(key,group);
      continue;
    }
    const bytes = await readArtifactBytes(stateRoot,workItem.repositoryRoot,artifact);
    chunks.push("--- "+artifact.repositoryPath+" ["+artifact.role+"/"+(artifact.authorityLayer??"none")+"] ---\n"+decoder.decode(bytes));
  }
  for (const group of orderGroups.values()) {
    const first = group[0]!;
    const bytes = await readArtifactBytes(stateRoot,workItem.repositoryRoot,first);
    for (const artifact of group) verifyOrderAuthorityBytes(artifact, bytes);
    const bindings = group.map(artifact => artifact.orderSource!);
    const ranges = bindings.flatMap(source => source.ranges).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    const merged: [number,number][] = [];
    for (const [start,end] of ranges) {
      const last = merged.at(-1);
      if (last !== undefined && start <= last[1]) last[1]=Math.max(last[1],end);
      else merged.push([start,end]);
    }
    chunks.push("--- Order authority (read-only): "+first.repositoryPath+" ---\n"+
      canonicalJson({sourceCommit:first.gitCommit,sha256:first.sha256,bindings})+"\n"+
      merged.map(([start,end])=>decoder.decode(bytes.subarray(start,end))).join("\n\n"));
  }
  return chunks.join("\n\n");
};

export const insertRun = (
  runtime: CoordinatorRuntime,
  value: Run,
): Run => {
  const run = RunSchema.parse(value);
  storeRun(runtime.database, run);
  return run;
};

export const nextAttempt = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  stage: WorkStage,
  executionTaskId: ExecutionTaskId | null,
): number => nextRunAttempt(
  runtime.database,
  workItemId,
  stage,
  executionTaskId,
);

export const persistProviderEvents = (
  runtime: CoordinatorRuntime,
  run: Run,
  events: readonly RunEventPayload[],
): readonly RunEvent[] => {
  const persisted: RunEvent[] = [];
  for (const payload of events) {
    validatePayloadEvidence(runtime, run.id, payload);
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
      throw new TypeError("activity recorder accepts only AGENT_ACTIVITY_RECORDED");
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
  const evidence = [writeRunEvidence(
    runtime,
    runId,
    `provider/${triggeringRunEventId}/order-stage-batch-admission.json`,
    new TextEncoder().encode(canonicalJson(diagnostic) + "\n"),
    "application/json",
  )];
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
  const active = runtime.activeProviders.get(runId);
  if (active === undefined) return;
  runtime.activeProviders.delete(runId);
  await stopOpenCodeServer(active.server).catch(() => undefined);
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
): Run => {
  const current = getRun(runtime, runId);
  if (current.status === "CANCELLED") return current;
  const detail = error instanceof Error ? error.message : String(error);
  return withTransaction(runtime.database, () => {
    appendRunEvent(runtime, runId, {
      tag: "PRODUCTIVE_INVOCATION_FAILED",
      classification,
      detail: detail.length === 0 ? classification : detail,
      evidence,
    });
    return updateRun(runtime, runId, {
      status: "FAILED",
      terminalClassification: classification,
      endedAt: nowIsoDateTime(),
    });
  });
};

export const failRunForProvider = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  error: unknown,
  evidence: readonly EvidenceRef[] = [],
): Run => {
  const current = getRun(runtime, runId);
  if (current.status === "CANCELLED") return current;
  return withTransaction(runtime.database, () => {
    appendRunEvent(runtime, runId, {
      tag: "PROVIDER_FAILED",
      detail: error instanceof Error ? error.message : String(error),
      evidence,
    });
    return updateRun(runtime, runId, {
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
      endedAt: nowIsoDateTime(),
    });
  });
};
