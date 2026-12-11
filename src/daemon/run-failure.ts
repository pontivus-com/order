import {
  type ApprovalId,
  type EvidenceRef,
  type InstructionStage,
  type OpenCodeModelRef,
  ProviderDiagnosticRecordSchema,
  type Run,
  type RunEvent,
  type RunEventPayload,
  type RunId,
  type RunRole,
  type WorkItemKind,
} from "../core/contracts.ts";
import { productiveInvocationFailureClassification } from "../shell/opencode.ts";
import { type ProviderTurnFailureDetail, providerFailureDetailText } from "../shell/opencode-turn.ts";
import { nowIsoDateTime } from "../shell/runtime.ts";
import { withTransaction } from "../shell/sqlite.ts";
import { activeRunStatuses, appendRunEvent, getRun, listRunEvents, updateRun } from "./run.ts";
import { parseStrictJson, readEvidenceRef, validatePayloadEvidence } from "./run-evidence.ts";
import type { CoordinatorRuntime } from "./runtime.ts";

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

/**
 * P6 §35.12 — a retained root Run's Project model may authorize a later Run's
 * admission only with independently persisted, SHA-checked, successful
 * provider proof. A historical/legacy binding never authorizes continuation
 * by itself. This guard is read-only: it writes no binding, model or provider
 * state, and it alters no producer or codec behavior.
 */
export const requireProvedRetainedModelForRun = (
  runtime: CoordinatorRuntime,
  root: Run,
  approvalId: ApprovalId,
  boundModels: readonly OpenCodeModelRef[],
  key: Readonly<{ kind: WorkItemKind; stage: InstructionStage; role: RunRole; qa: boolean }>,
): void => {
  const evidence = latestProviderDiagnosticEvidence(runtime, root.id);
  const diagnosticRefs =
    evidence === null
      ? []
      : evidence.filter(
          (ref) => ref.relativePath.startsWith("provider/") && ref.relativePath.endsWith("/diagnostic.json"),
        );
  for (const ref of diagnosticRefs) {
    // Hash-verified read of the root's own persisted bytes; missing, corrupt
    // or mismatched evidence fails closed before any record is considered.
    const bytes = readEvidenceRef(runtime, root.id, ref);
    const record = parseStrictJson(bytes, ProviderDiagnosticRecordSchema);
    const repairCoherent =
      record.formatRepairSucceeded === null
        ? record.formatRepairAttempted === false
        : record.formatRepairAttempted === true && record.formatRepairSucceeded === true;
    const proved =
      record.outcome === "SUCCEEDED" &&
      record.failurePhase === null &&
      record.exceptionMessage === null &&
      repairCoherent &&
      boundModels.some((model) => record.providerId === model.providerID && record.modelId === model.id) &&
      (root.providerSessionId === null || record.providerSessionId === root.providerSessionId) &&
      ref.relativePath === `provider/${record.promptId}/diagnostic.json`;
    if (proved) return;
  }
  throw new TypeError(
    `HISTORICAL/UNPROVED retained model authorization refused for Approval ${approvalId}, root Run ${root.id}: ` +
      `method ${key.kind}/${key.stage}/${key.role}/${key.qa ? "QA" : "ORDINARY"} root-bound models ` +
      `${boundModels.map((model) => `${model.providerID}/${model.id}`).join(", ")} have no independently ` +
      `persisted, SHA-checked successful provider diagnostic proving that exact retained selection`,
  );
};

export type RunFailurePayload = Extract<RunEventPayload, { tag: "PROVIDER_FAILED" | "PRODUCTIVE_INVOCATION_FAILED" }>;

const runFailureDetailLimit = 16 * 1024;

export const boundedRunFailureDetail = (detail: string): string => {
  if (detail.length <= runFailureDetailLimit) return detail;
  const marker = "...[failure detail truncated]...";
  const available = runFailureDetailLimit - marker.length;
  const head = Math.floor(available / 2);
  return detail.slice(0, head) + marker + detail.slice(-available + head);
};

// Synchronous writer for an existing mutation transaction. Execution alone
// owns the corresponding task/budget/aggregate settlement.

export const persistRunFailure = (runtime: CoordinatorRuntime, runId: RunId, payload: RunFailurePayload): Run => {
  const current = getRun(runtime, runId);
  if (!activeRunStatuses.has(current.status)) return current;
  const diagnosticEvidence =
    payload.tag === "PROVIDER_FAILED" ? latestProviderDiagnosticEvidence(runtime, runId) : null;
  const candidate =
    diagnosticEvidence !== null && payload.evidence.length === 0
      ? { ...payload, evidence: diagnosticEvidence }
      : payload;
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
  const persistedPayload: RunFailurePayload =
    unavailable.length === 0
      ? candidate
      : {
          ...candidate,
          evidence: verified,
          detail: boundedRunFailureDetail([candidate.detail, ...unavailable].join("\n")),
        };
  validatePayloadEvidence(runtime, runId, persistedPayload);
  appendRunEvent(runtime, runId, persistedPayload);
  return updateRun(runtime, runId, {
    status: "FAILED",
    terminalClassification:
      persistedPayload.tag === "PROVIDER_FAILED" ? "PROVIDER_FAILURE" : persistedPayload.classification,
    endedAt: nowIsoDateTime(),
  });
};

export const providerFailureDetailFrom = (error: unknown): ProviderTurnFailureDetail | null => {
  if (error === null || typeof error !== "object") return null;
  const candidate = (error as { providerFailureDetail?: unknown }).providerFailureDetail;
  if (candidate === null || typeof candidate !== "object" || candidate === undefined) return null;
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
    const detail = boundedRunFailureDetail(error instanceof Error ? error.message : String(error));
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
  classification: Extract<NonNullable<Run["terminalClassification"]>, "PRECONDITION_FAILED" | "ENVIRONMENT_BLOCKED">,
  error: unknown,
  evidence: readonly EvidenceRef[] = [],
): Run =>
  withTransaction(runtime.database, () =>
    persistRunFailure(runtime, runId, runFailurePayload(classification, error, evidence)),
  );

export const failRunForProvider = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  error: unknown,
  evidence: readonly EvidenceRef[] = [],
): Run =>
  withTransaction(runtime.database, () => persistRunFailure(runtime, runId, runFailurePayload(null, error, evidence)));

/* ------------------------------------------------------------------------ *
 * D06.4 — read-only affected-work readiness projection
 * ------------------------------------------------------------------------ */
