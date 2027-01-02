import { canonicalJson } from "../core/canonical.ts";
import { reviewAuthorityPurpose } from "../core/authority-selection.ts";
import {
  type ArtifactRef,
  type CandidateReviewEvent,
  EvidencePathSchema,
  type EvidenceRef,
  type GitCommit,
  evidenceRefsInPayload,
  HISTORICAL_PROVENANCE_PATH,
  type HistoricalRunProvenanceV1,
  HistoricalRunProvenanceV1Schema,
  type ProviderDiagnosticRecord,
  ProviderDiagnosticRecordSchema,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  type ProviderPayload,
  RunEventPayloadSchema,
  type RunId,
  Sha256Schema,
  StageProviderBatchAdmissionDiagnosticSchema,
  type StageProviderBatchRejectionCode,
  type WorkItem,
} from "../core/contracts.ts";
import { approvedBytes, readArtifactBytes, verifyOrderAuthorityBytes } from "../shell/authority-bytes.ts";
import { productiveInvocationFailure } from "../shell/opencode.ts";
import { observeRunEvidenceBytes, sha256, writeRunEvidenceBytes } from "../shell/runtime.ts";
import {
  loadApprovalsForWorkItem,
  loadRunsForWorkItem,
  loadTaskStatesForApproval,
  loadWorkItems,
} from "../shell/sqlite.ts";
import { appendRunEvent, getRun, getRunEvent, listRunEvents } from "./run.ts";
import { type CoordinatorRuntime, requireRuntimeInfrastructureSound } from "./runtime.ts";

export const writeRunEvidence = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  relativePath: string,
  bytes: Uint8Array,
  mediaType: string,
): EvidenceRef => {
  requireRuntimeInfrastructureSound(runtime);
  const path = EvidencePathSchema.parse(relativePath);
  if (mediaType.length === 0) throw new TypeError("evidence mediaType must be non-empty");
  const digest = writeRunEvidenceBytes(runtime.stateRoot, runId, path, bytes);
  return { relativePath: path, sha256: digest, mediaType };
};

export const readEvidenceRef = (runtime: CoordinatorRuntime, runId: RunId, ref: EvidenceRef): Uint8Array => {
  const path = EvidencePathSchema.parse(ref.relativePath);
  const identity = `${runId}/${JSON.stringify(path.slice(0, 160))} (${ref.sha256})`;
  let bytes: Uint8Array | null;
  try {
    bytes = observeRunEvidenceBytes(runtime.stateRoot, runId, path);
  } catch (error) {
    // Distinguish observed absence from a rejected target or operational
    // read failure, preserving the cause without leaking absolute paths.
    const code =
      error instanceof Error &&
      "code" in error &&
      typeof error.code === "string" &&
      /^[A-Z][A-Z0-9_]{0,40}$/.test(error.code)
        ? error.code
        : null;
    const detail =
      code !== null
        ? `cannot read evidence (${code})`
        : error instanceof TypeError
          ? error.message
          : "cannot read evidence";
    throw productiveInvocationFailure(
      "PRECONDITION_FAILED",
      new TypeError(`Required Run evidence: ${detail}: ${identity}`, { cause: error }),
    );
  }
  if (bytes === null)
    throw productiveInvocationFailure(
      "PRECONDITION_FAILED",
      new TypeError(`Required Run evidence: referenced evidence does not exist: ${identity}`),
    );
  if (sha256(bytes) !== ref.sha256) {
    throw productiveInvocationFailure(
      "PRECONDITION_FAILED",
      new TypeError(`Required Run evidence: referenced evidence hash does not match persisted bytes: ${identity}`),
    );
  }
  return bytes;
};

// Productive causal inputs require renderable bytes, not just valid references.

export const readRequiredTextEvidence = (runtime: CoordinatorRuntime, runId: RunId, ref: EvidenceRef): string => {
  const bytes = readEvidenceRef(runtime, runId, ref);
  const mediaType = ref.mediaType.split(";")[0]?.trim().toLowerCase();
  if (!mediaType.startsWith("text/") && mediaType !== "application/json") {
    throw new TypeError(`Required evidence ${runId}/${ref.relativePath} has unsupported media type ${ref.mediaType}`);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new TypeError(`Required evidence ${runId}/${ref.relativePath} is not valid UTF-8`);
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
        const identity = canonicalJson([event.runId, ref.relativePath, ref.sha256]);
        const label = `RunEvent ${event.id}, Run ${event.runId}, EvidenceRef: ${canonicalJson(ref)}`;
        const content = readRequiredTextEvidence(runtime, event.runId, ref);
        if (seen.has(identity)) return `${label} (bytes supplied above)`;
        seen.add(identity);
        return `${label}\n${content}`;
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
      if (
        entry.event.tag !== "REPORT" &&
        entry.event.tag !== "RETEST_FAILED" &&
        entry.event.tag !== "QA_REVIEW_REQUESTED"
      )
        return [];
      return entry.event.evidence.map((id) => {
        const event = getRunEvent(runtime, id);
        return [
          `QA evidence for ${entry.event.tag} ${entry.id}: ${canonicalJson(event)}`,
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
  const refs = events.filter((event) => event.runId === run.id).flatMap((event) => evidenceRefsInPayload(event.event));
  const exact = [...new Map(refs.map((ref) => [canonicalJson(ref), ref] as const)).values()];
  for (const ref of exact) readEvidenceRef(runtime, run.id, ref);
  return exact;
};

export const validatePayloadEvidence = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  payload: RunEventPayload | ProviderPayload,
): void => {
  for (const ref of evidenceRefsInPayload(payload)) {
    readEvidenceRef(runtime, runId, ref);
  }
};

/** Before any controlling effect, prove the exact turn and all returned evidence. */
export const confirmProviderResultEvidence = (
  runtime: CoordinatorRuntime,
  run: Run,
  payloads: readonly (RunEventPayload | ProviderPayload)[],
  confirmTurn: () => readonly EvidenceRef[],
): readonly EvidenceRef[] => {
  const proof = confirmTurn();
  for (const payload of payloads) validatePayloadEvidence(runtime, run.id, payload);
  return proof;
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
        const error = new TypeError(`ambiguous persisted evidence path for Run ${runId}: ${relativePath}`);
        throw currentProof ? productiveInvocationFailure("PRECONDITION_FAILED", error) : error;
      }
      found = ref;
    }
  }
  return found;
};

export const parseStrictJson = <T>(bytes: Uint8Array, schema: { parse(value: unknown): T }): T => {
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
      ? event.event.evidence.filter((ref) => ref.relativePath === path).map((ref) => ({ event, ref }))
      : [],
  );
  const linked = evidenceRefAtPath(runtime, run.id, path, currentProof);
  if (matches.length !== 1 || linked === null || canonicalJson(linked) !== canonicalJson(matches[0]?.ref)) {
    const error = new TypeError(`missing or ambiguous causal provider capture: ${path}`);
    throw currentProof ? productiveInvocationFailure("PRECONDITION_FAILED", error) : error;
  }
  return matches[0]!;
};

export const renderArtifacts = async (
  workItem: WorkItem,
  artifacts: readonly ArtifactRef[],
  stateRoot?: string,
  review = false,
  database?: import("bun:sqlite").Database,
  baselineCommit?: GitCommit,
): Promise<string> => {
  const chunks: string[] = [];
  const orderGroups = new Map<string, import("../core/contracts.ts").ExternalArtifactRef[]>();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  for (const artifact of artifacts) {
    if (artifact.workItemId !== workItem.id) throw new TypeError("context artifact belongs to another WorkItem");
    if (!("repositoryPath" in artifact)) {
      const bytes = await readArtifactBytes(stateRoot, workItem.repositoryRoot, artifact, database);
      chunks.push(`--- ${artifact.id} [${artifact.role}] ---\n${decoder.decode(bytes)}`);
      continue;
    }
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
    let bytes: Uint8Array;
    if (baselineCommit === undefined) {
      bytes = await readArtifactBytes(stateRoot, workItem.repositoryRoot, artifact);
    } else {
      if (!database || !stateRoot) throw new TypeError("Missing signed prompt custody");
      bytes = await approvedBytes({ stateRoot, database }, workItem, baselineCommit, artifact);
    }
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
    const bytes = await readArtifactBytes(stateRoot, workItem.repositoryRoot, first);
    for (const artifact of group) verifyOrderAuthorityBytes(artifact, bytes);
    const bindings = group.map((artifact) => artifact.orderSource!);
    const purpose = review ? reviewAuthorityPurpose(bindings[0]!.ownerVersion) : undefined;
    const ranges = bindings.flatMap((source) => source.ranges).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged: [number, number][] = [];
    for (const [start, end] of ranges) {
      const last = merged.at(-1);
      if (last !== undefined && start <= last[1]) last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
    }
    chunks.push(
      (purpose ? `--- ${purpose} — ` : "--- Order authority (read-only): ") +
        first.repositoryPath +
        " ---\n" +
        canonicalJson({
          sourceCommit: first.gitCommit,
          sha256: first.sha256,
          bindings,
        }) +
        "\n" +
        merged.map(([start, end]) => decoder.decode(bytes.subarray(start, end))).join("\n\n"),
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

type AgentActivityEvent = Extract<RunEventPayload, { tag: "AGENT_ACTIVITY_RECORDED" }>;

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
  payloads: readonly (RunEventPayload | ProviderPayload)[],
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
      new TextEncoder().encode(`${canonicalJson(diagnostic)}\n`),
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
      new TextEncoder().encode(`${canonicalJson(diagnostic)}\n`),
      "application/json",
    ),
  ];
  if (stderr !== null && stderr.byteLength > 0) {
    evidence.push(writeRunEvidence(runtime, runId, `${root}/stderr.txt`, stderr, "text/plain; charset=utf-8"));
  }
  appendRunEvent(runtime, runId, {
    tag: "PROVIDER_DIAGNOSTICS_RECORDED",
    evidence,
  });
  return evidence;
};

export const historicalAnchor = (runtime: CoordinatorRuntime, run: Run): string | null => {
  const row = runtime.database.query("SELECT historicalProvenanceSha256 FROM runs WHERE id = ?1;").get(run.id);
  if (row === null || typeof row !== "object" || !("historicalProvenanceSha256" in row))
    historicalInspectionUnavailable("missing Run provenance column");
  return row.historicalProvenanceSha256 === null ? null : Sha256Schema.parse(row.historicalProvenanceSha256);
};

/**
 * P6 §34.5: the exact code is carried on `orderCode`, not only in the message,
 * so the HTTP classifier returns 409 / HISTORICAL_INSPECTION_UNAVAILABLE for any
 * requested historical inspection whose strict provenance cannot be proved.
 */
export const historicalInspectionUnavailable: (detail: string) => never = (detail) => {
  throw Object.assign(new TypeError(`HISTORICAL_INSPECTION_UNAVAILABLE: ${detail}`), {
    orderCode: "HISTORICAL_INSPECTION_UNAVAILABLE" as const,
  });
};

/**
 * Verify an original source EvidenceRef as opaque, SHA-checked bytes of its
 * producing Run. No old decoding, reinterpretation or evidence GET bypass is
 * performed here; the existing no-follow, same-Run evidence reader owns bytes.
 */
const verifyOriginalEvidence = (
  runtime: CoordinatorRuntime,
  original: Readonly<HistoricalRunProvenanceV1["originalRoot"]>,
): void => {
  const { ref } = providerCaptureAtPath(
    runtime,
    getRun(runtime, original.runId),
    listRunEvents(runtime, original.runId),
    original.ref.relativePath,
  );
  if (canonicalJson(ref) !== canonicalJson(original.ref)) {
    historicalInspectionUnavailable(`original ${original.kind} EvidenceRef is not persisted by its producing Run`);
  }
  // Hash-verified read without decoding or interpreting the historical bytes.
  readEvidenceRef(runtime, original.runId, original.ref);
};

/**
 * Read the fixed current-format historical provenance carrier for one Run.
 * The independent SHA anchor comes only from that Run's SQLite v6 column;
 * absent, disputed or corrupt data fails closed. Historical inspection never
 * authorizes continuation and never rebinds a pre-v3 Run.
 */
export const readHistoricalRunProvenance = (runtime: CoordinatorRuntime, run: Run): HistoricalRunProvenanceV1 => {
  const anchor = historicalAnchor(runtime, run);
  if (anchor === null) historicalInspectionUnavailable("Run has no historical provenance anchor");
  const path = HISTORICAL_PROVENANCE_PATH;
  const bytes = observeRunEvidenceBytes(runtime.stateRoot, run.id, path);
  if (bytes === null) historicalInspectionUnavailable("historical provenance carrier is absent");
  if (sha256(bytes) !== anchor)
    historicalInspectionUnavailable("historical provenance carrier SHA disagrees with its Run anchor");
  const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  const value = HistoricalRunProvenanceV1Schema.parse(parsed);
  if (canonicalJson(value) + "\n" !== new TextDecoder("utf-8", { fatal: true }).decode(bytes)) {
    historicalInspectionUnavailable("historical provenance carrier is not the canonical serialized document");
  }

  // Run, WorkItem, root, Approval and role/method identity must be exact.
  const workItem = loadWorkItems(runtime.database).find((candidate) => candidate.id === run.workItemId);
  if (workItem === undefined) historicalInspectionUnavailable("historical provenance Run has no WorkItem");
  if (
    value.runId !== run.id ||
    value.workItemId !== run.workItemId ||
    value.projectId !== workItem.projectId ||
    value.repositoryRoot !== workItem.repositoryRoot ||
    value.stage !== run.stage ||
    value.role !== run.role ||
    value.attempt !== run.attempt ||
    value.baselineCommit !== run.baselineCommit ||
    value.executionTaskId !== run.executionTaskId
  ) {
    historicalInspectionUnavailable("historical provenance carrier identity disagrees with its Run");
  }
  const expectedApprovalId = (() => {
    if (run.role === "STAGE" && run.executionTaskId === null) return null;
    if (run.executionTaskId === null || run.role === "STAGE") {
      historicalInspectionUnavailable("historical provenance Run has no valid task owner");
    }
    const approvals = loadApprovalsForWorkItem(runtime.database, run.workItemId).filter((approval) =>
      loadTaskStatesForApproval(runtime.database, approval.id).some(([taskId]) => taskId === run.executionTaskId),
    );
    if (approvals.length !== 1 || approvals[0]?.baselineCommit !== run.baselineCommit) {
      historicalInspectionUnavailable("historical provenance Run has no unique original Approval");
    }
    return approvals[0]!.id;
  })();
  if (value.approvalId !== expectedApprovalId)
    historicalInspectionUnavailable("historical provenance Approval identity disagrees");

  const runs = loadRunsForWorkItem(runtime.database, run.workItemId);
  const root = runs.find((candidate) => candidate.id === value.rootRunId);
  const reference = value.originalReference;
  if (
    !root ||
    root.executionTaskId !== run.executionTaskId ||
    root.stage !== run.stage ||
    root.baselineCommit !== run.baselineCommit ||
    value.originalRoot.runId !== root.id ||
    value.originalRoot.kind !== "ROOT" ||
    value.originalRoot.ref.relativePath !== "instructions/binding.json" ||
    (reference === null
      ? root.id !== run.id
      : root.attempt >= run.attempt ||
        reference.kind !== "REFERENCE" ||
        reference.runId !== run.id ||
        reference.ref.relativePath !== "instructions/binding-reference.json" ||
        historicalAnchor(runtime, root) === null)
  )
    historicalInspectionUnavailable("historical provenance lacks a unique causal root");
  if (reference !== null && root !== undefined) {
    const source = readHistoricalRunProvenance(runtime, root);
    if (source.originalReference !== null || canonicalJson(source.originalRoot) !== canonicalJson(value.originalRoot))
      historicalInspectionUnavailable("historical root anchor disagrees with the selected reference");
  }
  if (value.triggerEventId !== run.triggerEventId)
    historicalInspectionUnavailable("historical trigger identity changed");
  if (value.triggerEventId !== null) {
    const trigger = getRunEvent(runtime, value.triggerEventId);
    if (
      !runs.some(
        (candidate) =>
          candidate.id === trigger.runId &&
          candidate.executionTaskId === run.executionTaskId &&
          candidate.attempt < run.attempt,
      )
    )
      historicalInspectionUnavailable("historical trigger belongs to another task chain");
  }
  if (
    value.providerEvidence.some(
      (original) =>
        original.runId !== run.id ||
        !original.ref.relativePath.startsWith("provider/") ||
        original.kind === "ROOT" ||
        original.kind === "REFERENCE",
    )
  )
    historicalInspectionUnavailable("foreign historical provider evidence");
  if (value.modelProof.status === "PROVED") {
    const witnesses = value.modelProof.evidence;
    const strongest = witnesses.some((item) => item.kind === "DIAGNOSTIC")
      ? "CONFIRMED_DIAGNOSTIC"
      : witnesses.some((item) => item.kind === "SESSION")
        ? "CONFIRMED_SESSION"
        : "PREPARED";
    if (
      strongest !== value.modelProof.source ||
      witnesses.some(
        (witness) =>
          !value.providerEvidence.some((item) => canonicalJson(item) === canonicalJson(witness)) ||
          !(
            witness.kind === "SESSION" ||
            (witness.kind === "DIAGNOSTIC" && witness.ref.relativePath.endsWith("/diagnostic.json")) ||
            ((witness.kind === "PREPARED" || witness.kind === "REPAIR") &&
              witness.ref.relativePath.endsWith("/prepared.json"))
          ),
      )
    )
      historicalInspectionUnavailable("historical model witnesses are inconsistent");
  }

  verifyOriginalEvidence(runtime, value.originalRoot);
  if (value.originalReference !== null) verifyOriginalEvidence(runtime, value.originalReference);
  for (const original of value.providerEvidence) verifyOriginalEvidence(runtime, original);
  return value;
};
