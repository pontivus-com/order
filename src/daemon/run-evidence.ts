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

import { getRunEvent, listRunEvents, appendRunEvent, getRun } from "./run.ts";
import { isDurableDecisionRequest } from "../core/stage-admission";
import { linkedSubmission } from "../core/candidate-verification";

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

export const evidenceRefAtPath = (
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

export const parseStrictJson = <T>(
  bytes: Uint8Array,
  schema: { parse(value: unknown): T },
): T => {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  return schema.parse(JSON.parse(text));
};

/** The capture event, not a later citation, owns the evidence reference. */
export const providerCaptureAtPath = (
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
