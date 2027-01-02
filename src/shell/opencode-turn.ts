import type { OpenCodeClient, PermissionRule, SessionInfo, SessionMessageInfo } from "@opencode/client";
import { canonicalJson } from "../core/canonical.ts";
import {
  type ExecutionTask,
  type OpenCodeModelRef,
  type ProviderDiagnosticRecord,
  ProviderDiagnosticRecordSchema,
  type ProviderPreparedRequest,
  type ProviderTurnOutcome,
  ProviderTurnOutcomeSchema,
  proposalContentIsExactUtf8,
  type Run,
  type RunEventId,
  type RunEventPayload,
  type ProviderPayload,
  ProviderPayloadSchema,
  type RunEventPayloadTag,
  type RunRole,
} from "../core/contracts.ts";
import { parseLifecycleJson } from "../core/lifecycle-content.ts";
import type { RunEventPayloadJsonSchemaOptions } from "../core/provider-contract";
import {
  assembleReadinessEvents,
  providerEventJsonSchemaTextForRole,
  providerEventSchemaForRole,
  providerTagsForRole,
  readinessDocumentLabels,
} from "../core/provider-contract";

import {
  boundedDiagnosticLine,
  denyAllRule,
  diagnosticLineCharacterLimit,
  type InstructionModelOrigin,
  type OpenCodeServer,
  openCodePermissionRules,
  type ProductiveInvocationClassification,
  postInterruptPollMillis,
  productiveInvocationFailure,
  productiveInvocationFailureClassification,
  productiveTurnTimeoutMillis,
  requireConfiguredModel,
  requireSelectedInstructionModel,
  requireSessionBinding,
  type SelectedInstructionModel,
  sleep,
  startupTimeoutMillis,
  stopOpenCodeServer,
  terminalPollMillis,
} from "./opencode.ts";
import { nowIsoDateTime, sha256TextHex } from "./runtime.ts";

export const openCodePromptId = (run: Pick<Run, "id" | "contextHash">, triggeringRunEventId: RunEventId): string =>
  "msg_" +
  sha256TextHex(
    canonicalJson({
      contextHash: run.contextHash,
      runEventId: triggeringRunEventId,
      runId: run.id,
    }),
  );

type RequestKind = ProviderPreparedRequest["kind"];
const followUpPromptId = (kind: Exclude<RequestKind, "PRODUCTIVE">, productivePromptId: string): string =>
  `msg_${sha256TextHex(canonicalJson({ kind, productivePromptId }))}`;
export const formatRepairPromptId = (productivePromptId: string): string =>
  followUpPromptId("FORMAT_REPAIR", productivePromptId);
export const r3CorrectionPromptId = (productivePromptId: string): string =>
  followUpPromptId("R3_CORRECTION", productivePromptId);

const idleAdvanced = (current: number | undefined, prior: number | undefined): boolean =>
  current !== undefined && (prior === undefined || current > prior);

type ProviderFailurePhase = Exclude<ProviderDiagnosticRecord["failurePhase"], null>;

export type ProviderTurnFailure = TypeError &
  Readonly<{
    providerOutcome: ProviderTurnOutcome;
    providerFailurePhase: ProviderFailurePhase;
    providerCause: unknown;
  }>;

const providerErrorRecords = (error: unknown): readonly Record<string, unknown>[] => {
  if (error === null || typeof error !== "object") return [];
  const records: Record<string, unknown>[] = [];
  const pending: unknown[] = [error];
  const seen = new Set<object>();
  while (pending.length > 0) {
    const value = pending.shift();
    if (value === null || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);
    const record = value as Record<string, unknown>;
    records.push(record);
    for (const key of ["data", "cause", "error", "response"]) {
      const nested = record[key];
      if (nested !== null && typeof nested === "object") pending.push(nested);
    }
    const body = (record.response as Record<string, unknown> | undefined)?.body;
    if (typeof body === "string" && body.length <= diagnosticLineCharacterLimit) {
      try {
        pending.push(JSON.parse(body));
      } catch {
        // Provider response bodies are diagnostic input, not a second protocol.
      }
    }
  }
  return records;
};

const providerBaseMessage = (error: unknown): string =>
  error instanceof Error
    ? error.message
    : error !== null && typeof error === "object" && typeof (error as Record<string, unknown>).message === "string"
      ? ((error as Record<string, unknown>).message as string)
      : String(error);

const providerErrorMessage = (error: unknown): string => {
  const message = providerBaseMessage(error);
  const records = providerErrorRecords(error);
  const details: string[] = [];
  const detailCharacterLimit = 512;
  for (const key of [
    "type",
    "code",
    "status",
    "statusCode",
    "quota",
    "quotaLimit",
    "retryAfter",
    "retry_after",
    "retry-after",
    "retryAfterSeconds",
    "retryAfterMs",
  ]) {
    const value = records.find((record) => record[key] !== undefined)?.[key];
    if ((typeof value === "string" && value.length > 0) || typeof value === "number") {
      const text = String(value);
      details.push(
        `${key}=${text.length <= detailCharacterLimit ? text : `${text.slice(0, detailCharacterLimit)}...[truncated]`}`,
      );
    }
  }
  return details.length === 0 ? message : `${message} [${details.join(", ")}]`;
};

const providerErrorHasStructuredMetadata = (error: unknown): boolean => {
  const records = providerErrorRecords(error);
  return records.some((record) =>
    [
      "code",
      "status",
      "statusCode",
      "quota",
      "quotaLimit",
      "retryAfter",
      "retry_after",
      "retry-after",
      "retryAfterSeconds",
      "retryAfterMs",
    ].some((key) => record[key] !== undefined),
  );
};

/**
 * Bounded, redacted provider cause for one admitted turn (P6 §34). Code,
 * status and retry facts are present only when the pinned protocol actually
 * supplied them; they are never inferred from neighbouring diagnostics.
 */
export type ProviderTurnFailureDetail = Readonly<{
  promptId: string;
  providerSessionId: string;
  message: string;
  code: string | null;
  status: string | null;
  retry: string | null;
}>;

const providerFailureFact = (error: unknown, key: string): string | null => {
  const value = providerErrorRecords(error).find((record) => record[key] !== undefined)?.[key];
  if (typeof value === "string") return value.length > 0 ? value : null;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
};

export const providerFailureDetailText = (detail: ProviderTurnFailureDetail): string => {
  const facts = [
    detail.code === null ? null : `code=${detail.code}`,
    detail.status === null ? null : `status=${detail.status}`,
    detail.retry === null ? null : `retry=${detail.retry}`,
  ].filter((fact): fact is string => fact !== null);
  if (facts.length === 0) {
    return detail.message.length === 0 ? "OpenCode provider turn failed without a supplied diagnostic" : detail.message;
  }
  return `${detail.message} [${facts.join(", ")}]`;
};

const providerTurnFailure = (
  providerOutcome: ProviderTurnOutcome,
  providerFailurePhase: ProviderFailurePhase,
  error: unknown,
): ProviderTurnFailure => {
  const message = providerErrorMessage(error);
  return Object.assign(new TypeError(message.length === 0 ? "OpenCode provider turn failed" : message), {
    providerOutcome,
    providerFailurePhase,
    providerCause: error,
  });
};

const turnDeadlineFailure = (): ProviderTurnFailure =>
  providerTurnFailure(
    "TIMEOUT",
    "COMPLETION",
    new TypeError("OpenCode productive turn exceeded its wall-clock deadline"),
  );

// Bound every provider HTTP await, including admission, reconciliation and context
// readback. The race also settles if a transport ignores its AbortSignal;
// the daemon then owns physical provider drain before any successor.
const withTurnDeadline = async <T>(
  deadline: number,
  cancellationSignal: AbortSignal | undefined,
  request: (signal: AbortSignal) => Promise<T>,
): Promise<T> => {
  if (cancellationSignal?.aborted) throw providerTurnFailure("INTERRUPTED", "ADMISSION", cancellationSignal.reason);
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw turnDeadlineFailure();
  const timeout = AbortSignal.timeout(remaining);
  const signal = cancellationSignal === undefined ? timeout : AbortSignal.any([timeout, cancellationSignal]);
  let removeAbort: () => void = () => undefined;
  const interrupted = new Promise<never>((_, reject) => {
    const onAbort = () =>
      reject(
        cancellationSignal?.aborted
          ? providerTurnFailure("INTERRUPTED", "ADMISSION", cancellationSignal.reason)
          : turnDeadlineFailure(),
      );
    signal.addEventListener("abort", onAbort, { once: true });
    removeAbort = () => signal.removeEventListener("abort", onAbort);
    if (signal.aborted) onAbort();
  });
  try {
    return await Promise.race([request(signal), interrupted]);
  } finally {
    removeAbort();
  }
};

export const isProviderTurnFailure = (error: unknown): error is ProviderTurnFailure =>
  error instanceof TypeError &&
  "providerOutcome" in error &&
  ProviderTurnOutcomeSchema.safeParse(error.providerOutcome).success &&
  "providerFailurePhase" in error &&
  ["ADMISSION", "TRANSPORT", "PROVIDER", "COMPLETION", "PARSE", "FORMAT_REPAIR"].includes(
    typeof error.providerFailurePhase === "string" ? error.providerFailurePhase : "",
  );

const pollForTerminal = async (
  client: OpenCodeClient,
  sessionID: string,
  priorIdle: number | undefined,
  deadline: number,
  cancellationSignal?: AbortSignal,
): Promise<SessionInfo> => {
  while (Date.now() < deadline) {
    try {
      cancellationSignal?.throwIfAborted();
    } catch (error) {
      throw providerTurnFailure("INTERRUPTED", "ADMISSION", error);
    }
    let session: SessionInfo;
    try {
      session = await withTurnDeadline(deadline, cancellationSignal, (signal) =>
        client.session.get({ sessionID }, { signal }),
      );
    } catch (error) {
      if (isProviderTurnFailure(error)) throw error;
      throw providerTurnFailure("TRANSPORT_ERROR", "TRANSPORT", error);
    }
    if (idleAdvanced(session.time.idle, priorIdle) && session.outcome !== undefined) {
      return session;
    }
    await sleep(Math.min(terminalPollMillis, Math.max(1, deadline - Date.now())));
  }
  throw providerTurnFailure(
    "TIMEOUT",
    "COMPLETION",
    new TypeError("OpenCode productive turn did not reach a terminal projection"),
  );
};

const failStructuredProviderPrompt = async (
  error: unknown,
  assertSubmission: () => void,
  onCapture: ProviderInvocationCapture | undefined,
  promptId: string,
  selectedModel: SelectedInstructionModel | undefined,
): Promise<never> => {
  const recordUnconfirmed = async (): Promise<void> => {
    if (onCapture === undefined) return;
    await onCapture({
      phase: "UNCONFIRMED",
      promptId,
      model: selectedModel?.model,
      modelOrigin: selectedModel?.modelOrigin,
    });
  };
  try {
    assertSubmission();
  } catch (assertionError) {
    await recordUnconfirmed();
    if (isProviderTurnFailure(assertionError)) throw assertionError;
    throw providerTurnFailure("TRANSPORT_ERROR", "ADMISSION", assertionError);
  }
  await recordUnconfirmed();
  throw providerTurnFailure("FAILED", "PROVIDER", error);
};

const promptWithReconciliation = async (
  client: OpenCodeClient,
  sessionID: string,
  promptId: string,
  text: string,
  kind: RequestKind,
  admittedModel: OpenCodeModelRef,
  deadline: number,
  onCapture?: ProviderInvocationCapture,
  selectedModel?: SelectedInstructionModel,
  beforeSubmission?: () => void,
  cancellationSignal?: AbortSignal,
): Promise<"confirmed" | "observe"> => {
  const assertSubmission = (): void => {
    beforeSubmission?.();
    if (cancellationSignal?.aborted) {
      throw providerTurnFailure("INTERRUPTED", "ADMISSION", cancellationSignal.reason);
    }
    if (Date.now() >= deadline) throw turnDeadlineFailure();
  };
  // Check before evidence capture and again synchronously before transport.
  assertSubmission();
  if (onCapture !== undefined) {
    await onCapture({
      phase: "PREPARED",
      promptId,
      kind,
      providerSessionId: sessionID,
      text,
      admittedModel,
      model: selectedModel?.model,
      modelOrigin: selectedModel?.modelOrigin,
    });
  }
  assertSubmission();
  try {
    await withTurnDeadline(deadline, cancellationSignal, (signal) =>
      client.session.prompt({ sessionID, id: promptId, text }, { signal }),
    );
  } catch (error) {
    if (
      isProviderTurnFailure(error) &&
      (error.providerOutcome === "TIMEOUT" || error.providerOutcome === "INTERRUPTED")
    ) {
      if (onCapture !== undefined)
        await onCapture({
          phase: "UNCONFIRMED",
          promptId,
          model: selectedModel?.model,
          modelOrigin: selectedModel?.modelOrigin,
        });
      throw error;
    }
    if (providerErrorHasStructuredMetadata(error))
      return failStructuredProviderPrompt(error, assertSubmission, onCapture, promptId, selectedModel);
    // §21: a prepared correction consumes the allowance, even on uncertain admission.
    if (kind === "R3_CORRECTION") return "observe";
    try {
      assertSubmission();
      await withTurnDeadline(deadline, cancellationSignal, (signal) =>
        client.session.prompt({ sessionID, id: promptId, text }, { signal }),
      );
    } catch (error) {
      // The first attempt was sent but its outcome is unproved. Retain that
      // evidence even if retirement now forbids the deterministic resend.
      if (onCapture !== undefined)
        await onCapture({
          phase: "UNCONFIRMED",
          promptId,
          model: selectedModel?.model,
          modelOrigin: selectedModel?.modelOrigin,
        });
      if (isProviderTurnFailure(error)) throw error;
      throw providerTurnFailure("TRANSPORT_ERROR", "ADMISSION", error);
    }
  }
  if (onCapture !== undefined)
    await onCapture({
      phase: "CONFIRMED",
      promptId,
      model: selectedModel?.model,
      modelOrigin: selectedModel?.modelOrigin,
    });
  return "confirmed";
};

const completedAssistantText = (
  context: readonly SessionMessageInfo[],
  promptId: string,
  uncertainInput?: string,
): string => {
  const promptIndex = context.findIndex((message) => message.type === "user" && message.id === promptId);
  if (promptIndex === -1) {
    throw new TypeError("OpenCode final context does not contain the admitted prompt");
  }

  const replies = context.slice(promptIndex + 1);
  if (uncertainInput !== undefined) {
    const submitted = context[promptIndex];
    if (
      submitted?.type !== "user" ||
      submitted.text !== uncertainInput ||
      replies.some((message) => message.type === "user")
    )
      throw new TypeError("OpenCode context cannot confirm the exact correction request");
  }
  const assistant = replies.reverse().find((message) => message.type === "assistant");
  if (assistant === undefined) {
    throw new TypeError("OpenCode final context does not contain a completed assistant message");
  }

  const text = assistant.content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
  if (text.length === 0) {
    throw new TypeError("OpenCode completed assistant message has no text content");
  }
  return text;
};

const failedProviderContextError = (
  context: readonly SessionMessageInfo[],
  promptId: string,
  outcome: "failed" | "interrupted",
  expectedModel: OpenCodeModelRef,
): unknown | null => {
  const promptIndex = context.findIndex((message) => message.type === "user" && message.id === promptId);
  if (promptIndex === -1) return null;

  let assistantError: unknown | null = null;
  for (const message of context.slice(promptIndex + 1)) {
    if (message.type === "user") break;
    if (message.type === "idle" && message.outcome === outcome && message.error !== undefined) {
      return message.error;
    }
    if (
      message.type === "assistant" &&
      message.model.providerID === expectedModel.providerID &&
      message.model.id === expectedModel.id &&
      message.error !== undefined
    ) {
      assistantError = message.error;
    }
  }
  return assistantError;
};

const failFromTerminalProviderContext = async (
  client: OpenCodeClient,
  sessionID: string,
  promptId: string,
  outcome: "failed" | "interrupted",
  expectedModel: OpenCodeModelRef,
  deadline: number,
  cancellationSignal?: AbortSignal,
): Promise<never> => {
  let context: readonly SessionMessageInfo[] | null = null;
  try {
    context = await withTurnDeadline(deadline, cancellationSignal, (signal) =>
      client.session.context({ sessionID }, { signal }),
    );
  } catch (error) {
    if (isProviderTurnFailure(error)) throw error;
  }
  const providerError = context === null ? null : failedProviderContextError(context, promptId, outcome, expectedModel);
  throw providerTurnFailure(
    outcome === "interrupted" ? "INTERRUPTED" : "FAILED",
    "PROVIDER",
    providerError ?? new TypeError(`OpenCode productive turn ended with outcome ${outcome}`),
  );
};

// OpenCode can include closing tool delimiters in the final text part. Recognize
// only one complete, same-id suffix. Never search for an embedded JSON value.
const toolClosingFrame = /<\/arg_value:([0-9a-f]{8})><\/tool_call:\1><\/tool_calls:\1>[ \t\r\n]*$/;

const parseProviderJsonArray = (text: string): readonly unknown[] => {
  let parsed: unknown;
  try {
    parsed = parseLifecycleJson(text.replace(toolClosingFrame, ""));
  } catch (error) {
    throw new SyntaxError("OpenCode assistant output is not JSON", {
      cause: error,
    });
  }
  if (!Array.isArray(parsed)) {
    throw new SyntaxError("OpenCode assistant output is not a JSON array");
  }
  return parsed;
};

/**
 * The exact contextual projection owned by the canonical core (Lane A) and
 * consumed unchanged at the shell transport boundary. It carries the role,
 * the admitted tag set, the projected canonical JSON Schema text and the
 * matching runtime parser; the shell never rebuilds a full-union contract or
 * a role-only tag selector of its own.
 */
export type ProviderOutputProjection = Readonly<{
  role: RunRole;
  /** Exact admitted contextual inputs used for both schema text and parser. */
  context: RunEventPayloadJsonSchemaOptions;
  tags: readonly RunEventPayloadTag[];
  schemaText: string;
  /** Role-agnostic canonical payload parse only: the canonical union, with no
   * role projection and no admittedProposalTuples/qaFindingIds. Only a value
   * that fails canonical encoding may take the one deny-all repair turn; a
   * valid-shaped forbidden-role event is left to contextual admission. */
  canonicalParseEvent: (value: unknown) => ProviderPayload;
  /** Contextual admission parse: foreign tuples/findings fail here, after the
   * repair boundary, as a distinct admission refusal with no repair turn. */
  parseEvent: (value: unknown) => ProviderPayload;
}>;

/** Build the shell projection from Lane A's exact contextual core projection.
 * The context carries the admitted proposal tuples for STAGE and the submitted
 * QA finding IDs for REVIEWER; it is supplied by the owning daemon call site. */
export const providerOutputProjectionForRole = (
  role: RunRole,
  context: RunEventPayloadJsonSchemaOptions = {},
): ProviderOutputProjection =>
  Object.freeze({
    role,
    // STAGE carries admittedProposalTuples; REVIEWER carries qaFindingIds.
    // The same context drives the rendered schema and the runtime parser, and
    // is carried here so confirmation readers cannot substitute a different
    // (role-only) contract for the admitted turn.
    context: Object.freeze({ ...context, admittedEvidenceRefs: context.admittedEvidenceRefs ?? [] }),
    tags: providerTagsForRole(role, context),
    schemaText: providerEventJsonSchemaTextForRole(role, context),
    canonicalParseEvent: (value: unknown): ProviderPayload => ProviderPayloadSchema.parse(value),
    parseEvent: (value: unknown): ProviderPayload => providerEventSchemaForRole(role, context).parse(value),
  });

const asProviderOutputProjection = (value: ProviderOutputProjection | RunRole): ProviderOutputProjection =>
  typeof value === "string" ? providerOutputProjectionForRole(value, {}) : value;

/** Deny-all format-repair boundary. Rebuild the canonical role projection with
 * no signed operation ids/classes and no OPERATION_REQUESTED tag, so the repair
 * prompt, parser and admission all have zero operation capability. The
 * productive projection and gate/checkpoint behavior are unchanged. */
export const operationFreeProjection = (projection: ProviderOutputProjection): ProviderOutputProjection => {
  const context = { ...projection.context };
  delete context.admittedOperationIds;
  delete context.admittedOperationClassById;
  const rebuilt = providerOutputProjectionForRole(projection.role, context);
  return Object.freeze({
    ...rebuilt,
    tags: rebuilt.tags.filter((tag) => tag !== "OPERATION_REQUESTED"),
  });
};

const isReadiness = (projection: ProviderOutputProjection): boolean =>
  projection.role === "STAGE" && projection.context.stageCompletion?.stage === "R3";

const readinessPrefix = (promptId: string): string => {
  if (!/^msg_[0-9a-f]{64}$/.test(promptId)) throw new TypeError("invalid Readiness prompt ID");
  return `@@${promptId.slice(4, 36)}`;
};

// Scan decoded strings before JSON.parse can overwrite duplicate object keys.
// The native parser remains the sole JSON grammar validator.
const readinessHeader = (line: string): unknown => {
  const objects: Set<string>[] = [];
  try {
    if (line.includes("\r")) throw new SyntaxError();
    for (const token of line.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
      if (token[0] === "{") objects.push(new Set());
      else if (token[0] === "}") objects.pop();
      else {
        const value: string = JSON.parse(token[0]);
        if (!proposalContentIsExactUtf8(value)) throw new SyntaxError();
        const keys = objects.at(-1);
        if (keys && /^[ \t]*:/.test(line.slice(token.index + token[0].length))) {
          if (keys.has(value)) throw new SyntaxError();
          keys.add(value);
        }
      }
    }
    return JSON.parse(line);
  } catch {
    // Parser excerpts can contain rejected material.
    throw new SyntaxError("invalid Readiness JSON header");
  }
};

type ReadinessBody = { owner: string; content: string };
export type RepairReason =
  | "invalid event JSON or duplicate key"
  | "invalid document framing"
  | "missing declared document";
type ReadinessCapture = {
  bodies: ReadinessBody[];
  header: readonly unknown[];
  reason: RepairReason;
  ambiguous: boolean;
};
const newReadinessCapture = (): ReadinessCapture => ({
  bodies: [],
  header: [],
  reason: "invalid document framing",
  ambiguous: false,
});

/** OpenCode §9: only framing LFs belong to the transport. */
export const parseReadinessResponse = (
  text: string,
  context: RunEventPayloadJsonSchemaOptions,
  promptId: string,
  capture: ReadinessCapture = newReadinessCapture(),
): readonly ProviderPayload[] => {
  const prefix = readinessPrefix(promptId);
  let boundary = text.indexOf("\n" + prefix);
  capture.ambiguous = text.includes("\n");
  if (!proposalContentIsExactUtf8(text)) throw new SyntaxError("invalid Readiness encoding");
  // Keep independently decodable lines even when a neighbouring line fails.
  // Invalid JSON cannot represent undefined. Never admit a partial header.
  const header = (boundary < 0 ? text : text.slice(0, boundary)).split("\n").map((line) => {
    try {
      return readinessHeader(line);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return undefined;
    }
  });
  capture.header = header;
  if (boundary < 0) throw new SyntaxError("invalid Readiness encoding");
  const { bodies } = capture;
  for (;;) {
    const start = boundary + 1;
    if (!text.startsWith(prefix + " ", start)) throw new SyntaxError("invalid Readiness delimiter");
    const end = text.indexOf("\n", start);
    const owner = text.slice(start + prefix.length + 1, end < 0 ? undefined : end);
    if (owner === "END" && end < 0) break;
    if (end < 0 || owner === "END" || !/^\S+$/.test(owner)) throw new SyntaxError("invalid Readiness marker");
    boundary = text.indexOf("\n" + prefix, end);
    if (boundary <= end) throw new SyntaxError("missing Readiness framing LF or end marker");
    bodies.push({ owner, content: text.slice(end + 1, boundary) });
  }
  capture.ambiguous = false;
  capture.reason = "invalid event JSON or duplicate key";
  if (header.includes(undefined)) throw new SyntaxError("invalid Readiness JSON header");
  capture.reason = "missing declared document";
  try {
    return assembleReadinessEvents(context, header, bodies);
  } catch (error) {
    if (error && typeof error === "object" && "missingReadinessBody" in error && error.missingReadinessBody === true)
      throw new SyntaxError("missing declared Readiness body");
    throw new TypeError("Readiness response violates the admitted header or document selection");
  }
};

const parseCanonicalProviderEvents = (
  text: string,
  projection: ProviderOutputProjection,
  promptId: string,
  capture?: ReadinessCapture,
): readonly ProviderPayload[] =>
  isReadiness(projection)
    ? parseReadinessResponse(text, projection.context, promptId, capture)
    : parseProviderJsonArray(text).map((value) => projection.canonicalParseEvent(value));

const validateProviderAdmission = (
  projection: ProviderOutputProjection,
  events: readonly ProviderPayload[],
): readonly ProviderPayload[] => {
  for (const event of events) {
    if (!projection.tags.includes(event.tag)) {
      throw new TypeError(`OpenCode emitted an event not admitted for role ${projection.role}: ${event.tag}`);
    }
    try {
      // Contextual constraints (admittedProposalTuples / qaFindingIds) are the
      // decisive core predicates. They are applied only here, after the single
      // deny-all format-repair boundary: a valid-shaped but wrong-identity
      // proposal is an admission refusal, never a coercion or a repair turn.
      projection.parseEvent(event);
    } catch (error) {
      // Carry the core's discriminating rejection reason (which tuple/finding
      // was refused) into providerCause, so it reaches the bounded/redacted
      // INVALID_OUTPUT / ADMISSION detail. No new taxonomy or repair path.
      const reason = error instanceof Error ? error.message : String(error);
      throw new TypeError(
        `contextual admission refusal for ${projection.role} event ${event.tag}: ${
          reason.length === 0 ? "core predicate rejected the event" : reason
        } (no format repair)`,
        { cause: error },
      );
    }
  }
  return events;
};

const providerOutputContract = (projection: ProviderOutputProjection, promptId: string): string => {
  if (isReadiness(projection)) {
    const prefix = readinessPrefix(promptId);
    const markers = readinessDocumentLabels(projection.context).map((label) => `${prefix} ${label}`);
    return [
      "Output contract: one compact JSON object per event on its own line. No array around events, commas between lines, fences or commentary. For a proposal put the chat reply in its text field. Never emit a separate AGENT_MESSAGE_FINAL with a proposal.",
      projection.context.r3Correction
        ? "Return only one complete replacement FINDINGS proposal with its reply."
        : "At most one proposal or one question, never both. For conversation alone emit a nonblank AGENT_MESSAGE_FINAL.",
      "Required proposal fields are tag, rationale, text (nonblank chat reply), evidence ([] unless citing offered evidence), result, edits, deviations and optional registrationRequest, all at the top level. List distinct edits in marker order, [] for CLEAR or registration alone. Edits or registration require FINDINGS. Use deviations: [] unless citing existing conflicts. Each citation is {owner,passage} with a short exact unique quote from that owner's original text. Never return offsets.",
      "With a proposal, follow the header with the R3 marker and complete JSON review, then one marker and complete JSON replacement per listed edit owner in order. Without a proposal, omit all documents.",
      "Use only these exact marker lines in this order, skipping unselected owners:",
      ...markers,
      "Separate header, markers and bodies by one LF. Preserve all body bytes, adding a framing LF even after a final newline.",
      `Always finish with this exact line, no trailing bytes or newline: ${prefix} END`,
      `Event header schema: ${projection.schemaText}`,
    ].join("\n");
  }
  return [
    "Output contract:",
    "Return only a JSON array. Every array item must satisfy the canonical RunEventPayload JSON Schema below.",
    `For role ${projection.role}, only these event tags are admitted: ${projection.tags.join(", ")}.`,
    "Do not rename fields, add wrapper keys, or substitute synonyms.",
    "Evidence references are immutable same-Run identities supplied by Order. Use only exact offered references in the schema (empty arrays when none are offered), including nested QA assessments. Cite repository files, lines and revisions in narrative or artifact content; never invent Run evidence paths or hashes.",
    projection.role === "STAGE"
      ? [
          "STAGE turn grammar: return a non-empty batch with at most one AGENT_MESSAGE_FINAL, HUMAN_INPUT_REQUESTED, STAGE_OUTCOME_PROPOSED, STAGE_COMPLETED, and lifecycle ARTIFACT_PROPOSAL_CREATED.",
          "HUMAN_INPUT_REQUESTED, STAGE_OUTCOME_PROPOSED, and STAGE_COMPLETED are mutually exclusive controlling events; each occurs at most once.",
          "STAGE_OUTCOME_PROPOSED carries only { completion }, the StageCompletion allowed by the owning stage and pinned schema. It is a nonterminal suggestion and never selects a WorkItem phase.",
          "STAGE_COMPLETED settles only the assistance Run against exact offered output; it never selects or approves a WorkItem phase.",
          "ARTIFACT_PROPOSAL_CREATED is a working draft, not a turn lock: it may accompany HUMAN_INPUT_REQUESTED or STAGE_OUTCOME_PROPOSED, never STAGE_COMPLETED.",
          "ARTIFACT_PROPOSAL_CREATED carries content: the complete desired document text against the pinned base (or against absence when no base exists), plus explicit supersedesProposalEventId = null for the first draft, or the exact current unaccepted head event id for a replacement; state the full resulting document text, never diff, hunk, or patch text, and never a patch chain.",
          "Every AGENT_MESSAGE_FINAL must include text and evidence, even alongside HUMAN_INPUT_REQUESTED. Use evidence: [] when no evidence is cited. A non-controlling turn and a STAGE_OUTCOME_PROPOSED each require exactly one non-blank AGENT_MESSAGE_FINAL stating the rationale. STAGE_COMPLETED with selected operator input also requires a non-blank final-message rationale; otherwise it needs no reply message. HUMAN_INPUT_REQUESTED is itself the conversational anchor.",
          "OBSERVATION_RECORDED is observational and never satisfies the conversational-anchor rule.",
        ].join(" ")
      : "",
    `Canonical role-specific RunEventPayload JSON Schema: ${projection.schemaText}`,
  ]
    .filter((value) => value.length > 0)
    .join("\n");
};

export type AgentActivityEvent = Extract<RunEventPayload, { tag: "AGENT_ACTIVITY_RECORDED" }>;

export type AgentActivitySink = (activity: AgentActivityEvent) => void | Promise<void>;

/**
 * Order-owned capture at the final session.prompt transport boundary (D05.4a).
 * D06.3: PREPARED carries the exact observed session model separately from
 * retained selection. Submission phases identify the prepared request;
 * a retry reuses that request without re-resolution.
 */
export type ProviderInvocationCapture = (
  event:
    | {
        phase: "PREPARED";
        promptId: string;
        kind: RequestKind;
        providerSessionId: string;
        text: string;
        admittedModel: OpenCodeModelRef;
        model?: OpenCodeModelRef;
        modelOrigin?: InstructionModelOrigin;
      }
    | {
        phase: "CONFIRMED" | "UNCONFIRMED";
        promptId: string;
        model?: OpenCodeModelRef;
        modelOrigin?: InstructionModelOrigin;
      },
) => void | Promise<void>;

const activityForToolName = (name: string): AgentActivityEvent | null => {
  const normalized = name.toLowerCase();
  const category =
    normalized === "read" || normalized.includes("read")
      ? "READING"
      : normalized === "grep" || normalized === "glob" || normalized.includes("search") || normalized.includes("find")
        ? "SEARCHING"
        : normalized.includes("edit") || normalized.includes("write") || normalized.includes("patch")
          ? "EDITING"
          : normalized.includes("bash") ||
              normalized.includes("shell") ||
              normalized.includes("execute") ||
              normalized.includes("test")
            ? "RUNNING_CHECKS"
            : null;
  if (category === null) return null;
  const summary =
    category === "READING"
      ? "Reading repository material"
      : category === "SEARCHING"
        ? "Searching repository material"
        : category === "EDITING"
          ? "Editing candidate files"
          : "Running repository checks";
  return {
    tag: "AGENT_ACTIVITY_RECORDED",
    category,
    summary,
    resource: null,
  };
};

const recordTerminalContextActivity = async (
  context: readonly SessionMessageInfo[],
  promptId: string,
  onActivity: AgentActivitySink,
): Promise<void> => {
  const promptIndex = context.findIndex((message) => message.type === "user" && message.id === promptId);
  if (promptIndex === -1) return;
  for (const message of context.slice(promptIndex + 1)) {
    if (message.type !== "assistant") continue;
    for (const part of message.content) {
      if (part.type !== "tool") continue;
      const activity = activityForToolName(part.name);
      if (activity !== null) await onActivity(activity);
      if (activity !== null && (part.state.status === "completed" || part.state.status === "error")) {
        await onActivity({
          tag: "AGENT_ACTIVITY_RECORDED",
          category: "REVIEWING_RESULTS",
          summary: "Reviewing tool result",
          resource: null,
        });
      }
    }
  }
};

const assertTransportOwner = (server: OpenCodeServer, sessionID: string, model: OpenCodeModelRef): void => {
  const binding = server.binding;
  if (
    binding === null ||
    binding.sessionId !== sessionID ||
    canonicalJson(server.model) !== canonicalJson(model) ||
    binding.permissions.length === 0
  ) {
    throw providerTurnFailure("FAILED", "ADMISSION", new TypeError("OpenCode transport owner is no longer admitted"));
  }
};

const consumeLiveActivity = async (
  client: OpenCodeClient,
  sessionID: string,
  signal: AbortSignal,
  onActivity: AgentActivitySink,
): Promise<void> => {
  const toolNames = new Map<string, string>();
  for await (const event of client.event.subscribe({ signal })) {
    if (signal.aborted) return;
    if (
      "data" in event &&
      event.data !== null &&
      typeof event.data === "object" &&
      "sessionID" in event.data &&
      event.data.sessionID !== sessionID
    ) {
      continue;
    }
    switch (event.type) {
      case "session.step.started":
        if (event.data.sessionID === sessionID) {
          await onActivity({
            tag: "AGENT_ACTIVITY_RECORDED",
            category: "PREPARING_CONTEXT",
            summary: "Preparing agent step",
            resource: null,
          });
        }
        break;
      case "session.tool.input.started":
        if (event.data.sessionID === sessionID) {
          toolNames.set(event.data.id, event.data.name);
          const activity = activityForToolName(event.data.name);
          if (activity !== null) await onActivity(activity);
        }
        break;
      case "session.tool.success":
      case "session.tool.failed":
        if (event.data.sessionID === sessionID) {
          const name = toolNames.get(event.data.id);
          if (name !== undefined && activityForToolName(name) !== null) {
            await onActivity({
              tag: "AGENT_ACTIVITY_RECORDED",
              category: "REVIEWING_RESULTS",
              summary: "Reviewing tool result",
              resource: null,
            });
          }
        }
        break;
      case "session.retry.scheduled":
        if (event.data.sessionID === sessionID) {
          await onActivity({
            tag: "AGENT_ACTIVITY_RECORDED",
            category: "RETRYING",
            summary: "Retrying provider request",
            resource: null,
          });
        }
        break;
      default:
        break;
    }
  }
};

const runPromptToText = async (
  client: OpenCodeClient,
  sessionID: string,
  promptId: string,
  prompt: string,
  deadline: number,
  expectedModel: OpenCodeModelRef,
  expectedPermissions: readonly PermissionRule[],
  onActivity?: AgentActivitySink,
  kind: RequestKind = "PRODUCTIVE",
  onCapture?: ProviderInvocationCapture,
  selectedModel?: SelectedInstructionModel,
  beforeSubmission?: () => void,
  cancellationSignal?: AbortSignal,
): Promise<string> => {
  let before: SessionInfo;
  try {
    before = await withTurnDeadline(deadline, cancellationSignal, (signal) =>
      client.session.get({ sessionID }, { signal }),
    );
  } catch (error) {
    if (isProviderTurnFailure(error)) throw error;
    throw providerTurnFailure("TRANSPORT_ERROR", "TRANSPORT", error);
  }

  let observedModel: OpenCodeModelRef;
  try {
    if (before.id !== sessionID) throw new TypeError("OpenCode readback belongs to another session");
    observedModel = requireSessionBinding(before, expectedModel, expectedPermissions);
  } catch (error) {
    throw providerTurnFailure("FAILED", "ADMISSION", error);
  }

  const activityController = onActivity === undefined ? null : new AbortController();
  let observing = false;
  if (activityController !== null && onActivity !== undefined) {
    void consumeLiveActivity(client, sessionID, activityController.signal, onActivity).catch(() => undefined);
  }
  try {
    let terminal: SessionInfo;
    try {
      observing =
        (await promptWithReconciliation(
          client,
          sessionID,
          promptId,
          prompt,
          kind,
          observedModel,
          deadline,
          onCapture,
          selectedModel,
          beforeSubmission,
          cancellationSignal,
        )) === "observe";
      terminal = await pollForTerminal(client, sessionID, before.time.idle, deadline, cancellationSignal);
    } catch (error) {
      if (!isProviderTurnFailure(error) || error.providerOutcome !== "TIMEOUT") {
        throw error;
      }
      try {
        await withTurnDeadline(Date.now() + postInterruptPollMillis, cancellationSignal, (signal) =>
          client.session.interrupt({ sessionID, resume: false }, { signal }),
        );
      } catch {
        // The timeout remains the governing failure if interruption cannot be confirmed.
      }
      const interruptDeadline = Date.now() + postInterruptPollMillis;
      const afterInterrupt = await pollForTerminal(
        client,
        sessionID,
        before.time.idle,
        interruptDeadline,
        cancellationSignal,
      ).catch(() => undefined);
      if (afterInterrupt?.outcome !== "succeeded") throw error;
      terminal = afterInterrupt;
    }

    try {
      if (terminal.id !== sessionID) throw new TypeError("OpenCode terminal readback belongs to another session");
      requireSessionBinding(terminal, expectedModel, expectedPermissions);
    } catch (error) {
      throw providerTurnFailure("FAILED", "ADMISSION", error);
    }

    const terminalOutcome = terminal.outcome;
    if (terminalOutcome === undefined) {
      throw providerTurnFailure(
        "FAILED",
        "COMPLETION",
        new TypeError("OpenCode terminal readback omitted its outcome"),
      );
    }
    if (terminalOutcome !== "succeeded")
      await failFromTerminalProviderContext(
        client,
        sessionID,
        promptId,
        terminalOutcome,
        expectedModel,
        deadline,
        cancellationSignal,
      );

    let context: readonly SessionMessageInfo[];
    try {
      context = await withTurnDeadline(deadline, cancellationSignal, (signal) =>
        client.session.context({ sessionID }, { signal }),
      );
    } catch (error) {
      if (isProviderTurnFailure(error)) throw error;
      throw providerTurnFailure("TRANSPORT_ERROR", "TRANSPORT", error);
    }
    try {
      if (onActivity !== undefined) {
        await recordTerminalContextActivity(context, promptId, onActivity);
      }
      const result = completedAssistantText(context, promptId, observing ? prompt : undefined);
      if (observing) {
        beforeSubmission?.();
        observing = false;
        await onCapture?.({
          phase: "CONFIRMED",
          promptId,
          model: selectedModel?.model,
          modelOrigin: selectedModel?.modelOrigin,
        });
      }
      return result;
    } catch (error) {
      throw providerTurnFailure("FAILED", "COMPLETION", error);
    }
  } finally {
    activityController?.abort();
    if (observing)
      await onCapture?.({
        phase: "UNCONFIRMED",
        promptId,
        model: selectedModel?.model,
        modelOrigin: selectedModel?.modelOrigin,
      });
  }
};

export const productiveRequestText = (
  projection: ProviderOutputProjection | RunRole,
  prompt: string,
  promptId: string,
): string => [prompt, providerOutputContract(asProviderOutputProjection(projection), promptId)].join("\n\n");

export const formatRepairPrompt = (
  projection: ProviderOutputProjection | RunRole,
  promptId: string,
  reason?: RepairReason,
): string => {
  const output = asProviderOutputProjection(projection);
  return [
    isReadiness(output)
      ? `Repair ${reason}. Re-encode the preceding answer using the new delimiters below. Preserve every document byte and all decisions. Add no substantive content.`
      : "Re-encode the immediately preceding answer for JSON formatting only: preserve every content string's bytes exactly, including its line endings; do not append or trim text and do not normalize line endings.\n\nReturn only a valid JSON array. Do not add commentary, markdown fences, or new substantive content.",
    providerOutputContract(output, promptId),
  ].join("\n\n");
};

const requireCorrectionDeadline = (
  output: ProviderOutputProjection,
  originalStartedAt: number | undefined,
  capture: ProviderInvocationCapture | undefined,
  owner: (() => void) | undefined,
): number => {
  if (
    output.role !== "STAGE" ||
    output.context.stageCompletion?.stage !== "R3" ||
    !capture ||
    !owner ||
    originalStartedAt === undefined ||
    !Number.isSafeInteger(originalStartedAt) ||
    originalStartedAt > Date.now()
  )
    throw new TypeError("R3 correction requires an admitted stage, trigger deadline and durable capture");
  return originalStartedAt + productiveTurnTimeoutMillis;
};

export const runOpenCodeTurn = async <R extends RunRole>(
  server: OpenCodeServer,
  sessionID: string,
  run: Pick<Run, "id" | "contextHash">,
  triggeringRunEventId: RunEventId,
  role: R,
  task: ExecutionTask | null,
  referenceRoots: readonly string[],
  prompt: string,
  selectedModel: SelectedInstructionModel | null | undefined = undefined,
  onDiagnostics: (
    record: ProviderDiagnosticRecord,
    stderr: Uint8Array | null,
    reason?: RepairReason,
  ) => void | Promise<void>,
  onActivity: AgentActivitySink = () => undefined,
  onCapture?: ProviderInvocationCapture,
  assertAdmittedOwner?: () => void,
  cancellationSignal?: AbortSignal,
  projection?: ProviderOutputProjection | RunRole,
  originalStartedAt?: number,
): Promise<
  readonly (R extends "STAGE" ? ProviderPayload : Exclude<ProviderPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>)[]
> => {
  const output = asProviderOutputProjection(projection ?? role);
  const correction = output.context.r3Correction === true;
  if (output.role !== role) throw new TypeError("OpenCode projection role differs from admitted Run");
  const turnDeadline = correction
    ? requireCorrectionDeadline(output, originalStartedAt, onCapture, assertAdmittedOwner)
    : isReadiness(output)
      ? (originalStartedAt ?? Date.now()) + productiveTurnTimeoutMillis
      : undefined;
  // Productive admission uses the exact supplied projection; a successful
  // deny-all repair switches admission to the operation-free projection.
  let admissionProjection = output;
  const requiredPermissions = openCodePermissionRules(role, task, referenceRoots);
  const productiveId = openCodePromptId(run, triggeringRunEventId);
  const promptId = correction ? r3CorrectionPromptId(productiveId) : productiveId;
  const startedAt = nowIsoDateTime();
  server.diagnosticStderr.reset();

  // D06.2/D06.3: daemon invocations carry the retained effective selection.
  // The separately admitted direct shell caller uses its exact server binding.
  const retainedModel = requireSelectedInstructionModel(selectedModel);
  const admittedModel = retainedModel === null ? server.model : retainedModel.model;
  const assertOwner = (): void => {
    assertTransportOwner(server, sessionID, admittedModel);
    try {
      assertAdmittedOwner?.();
      cancellationSignal?.throwIfAborted();
    } catch (error) {
      if (cancellationSignal?.aborted) throw providerTurnFailure("INTERRUPTED", "ADMISSION", cancellationSignal.reason);
      throw providerTurnFailure("FAILED", "ADMISSION", error);
    }
  };

  let events: readonly ProviderPayload[] | null = null;
  let failure: ProviderTurnFailure | null = null;
  let localFailure: ProductiveInvocationClassification | null = null;
  const original = newReadinessCapture();
  let formatRepairAttempted = false;
  let formatRepairSucceeded: boolean | null = null;

  try {
    // A daemon-owned STAGE turn cannot use the capture-free direct shell
    // integration path. PREPARED must be acknowledged before either prompt.
    if (role === "STAGE" && assertAdmittedOwner !== undefined && onCapture === undefined) {
      throw productiveInvocationFailure(
        "PRECONDITION_FAILED",
        new TypeError("STAGE requires durable PREPARED capture"),
      );
    }
    // Provider readback must equal the immutable envelope admitted for this
    // session; an unexpectedly broadened live profile is not a restoration source.
    const binding = server.binding;
    if (
      binding === null ||
      binding.sessionId !== sessionID ||
      requiredPermissions.some(
        (rule) => !binding.permissions.some((actual) => canonicalJson(actual) === canonicalJson(rule)),
      )
    ) {
      throw providerTurnFailure(
        "FAILED",
        "ADMISSION",
        new TypeError("OpenCode session has no matching admitted permissions"),
      );
    }
    const productivePermissions = binding.permissions;
    assertOwner();
    try {
      const admissionDeadline = () => Math.min(Date.now() + startupTimeoutMillis, turnDeadline ?? Infinity);
      const observed = await withTurnDeadline(admissionDeadline(), cancellationSignal, (signal) =>
        server.client.mcp.list({ location: { directory: server.workspace } }, { signal }),
      );
      const names = [...new Set(observed.data.map((value) => value.name))].sort();
      if (canonicalJson(names) !== canonicalJson(binding.mcpServerNames)) {
        throw new TypeError("OpenCode MCP server names changed after admission");
      }
      if (retainedModel !== null && !correction) {
        // Prove the retained selection is actually available on the admitted
        // server (no fallback to the configured default), then bind the
        // admitted provider session to that exact reference. Both are existing
        // Order-owned admission APIs; no adapter or alternate transport is used.
        await requireConfiguredModel(server.client, server.workspace, admittedModel, Date.now() + startupTimeoutMillis);
        assertOwner();
        await server.client.session.switchModel(
          { sessionID, model: admittedModel },
          { signal: AbortSignal.timeout(startupTimeoutMillis) },
        );
      }
      requireSessionBinding(
        await withTurnDeadline(admissionDeadline(), cancellationSignal, (signal) =>
          server.client.session.get({ sessionID }, { signal }),
        ),
        admittedModel,
        productivePermissions,
      );
    } catch (error) {
      await stopOpenCodeServer(server).catch(() => undefined);
      if (isProviderTurnFailure(error)) throw error;
      throw providerTurnFailure("FAILED", "ADMISSION", error);
    }
    const setProfile = async (permissions: readonly PermissionRule[], deadline: number) => {
      assertOwner();
      await withTurnDeadline(deadline, cancellationSignal, (signal) =>
        server.client.session.update({ sessionID, permissions: [...permissions] }, { signal }),
      );
      const observed = await withTurnDeadline(deadline, cancellationSignal, (signal) =>
        server.client.session.get({ sessionID }, { signal }),
      );
      requireSessionBinding(observed, admittedModel, permissions);
      assertOwner();
    };
    const submit = async (kind: RequestKind, id: string, text: string) => {
      const restricted = kind !== "PRODUCTIVE";
      const deadline = turnDeadline ?? Date.now() + productiveTurnTimeoutMillis;
      const permissions = restricted ? [denyAllRule()] : productivePermissions;
      if (restricted) await setProfile(permissions, deadline);
      const result = await runPromptToText(
        server.client,
        sessionID,
        id,
        text,
        deadline,
        admittedModel,
        permissions,
        restricted ? undefined : onActivity,
        kind,
        onCapture,
        retainedModel ?? undefined,
        assertOwner,
        cancellationSignal,
      );
      if (restricted) await setProfile(productivePermissions, deadline);
      return result;
    };
    const text = await submit(
      correction ? "R3_CORRECTION" : "PRODUCTIVE",
      promptId,
      productiveRequestText(output, prompt, promptId),
    );

    try {
      events = parseCanonicalProviderEvents(text, output, promptId, original);
    } catch (error) {
      if (isReadiness(output) && !(error instanceof SyntaxError))
        throw providerTurnFailure("INVALID_OUTPUT", "ADMISSION", error);
      if (correction) throw providerTurnFailure("INVALID_OUTPUT", "PARSE", error);
      formatRepairAttempted = true;
      formatRepairSucceeded = false;
      const repairOutput = operationFreeProjection(output);
      const repairId = formatRepairPromptId(promptId);
      const repairedText = await submit(
        "FORMAT_REPAIR",
        repairId,
        formatRepairPrompt(repairOutput, repairId, original.reason),
      ).catch((error: unknown) => {
        if (isProviderTurnFailure(error)) {
          throw providerTurnFailure(error.providerOutcome, "FORMAT_REPAIR", error);
        }
        throw providerTurnFailure("FAILED", "FORMAT_REPAIR", error);
      });

      try {
        const repaired = newReadinessCapture();
        events = parseCanonicalProviderEvents(repairedText, repairOutput, repairId, repaired);
        if (
          original.ambiguous ||
          (original.header.length > 0 &&
            !original.header.includes(undefined) &&
            original.header.length !== repaired.header.length) ||
          original.header.some(
            (line, index) =>
              line !== undefined &&
              (index >= repaired.header.length || canonicalJson(line) !== canonicalJson(repaired.header[index])),
          ) ||
          original.bodies.some((b) => !repaired.bodies.some((r) => r.owner === b.owner && r.content === b.content))
        )
          throw new TypeError("Cannot verify Readiness decision or document preservation");
        if (events.some((event) => event.tag === "OPERATION_REQUESTED")) {
          throw new TypeError("deny-all format repair cannot emit OPERATION_REQUESTED (zero operation capability)");
        }
        admissionProjection = repairOutput;
      } catch (error) {
        throw providerTurnFailure("INVALID_OUTPUT", "FORMAT_REPAIR", error);
      }
    }

    if (events === null) {
      throw providerTurnFailure(
        "INVALID_OUTPUT",
        "PARSE",
        new TypeError("OpenCode provider turn produced no canonical events"),
      );
    }
    assertOwner();
    try {
      events = validateProviderAdmission(admissionProjection, events);
    } catch (error) {
      throw providerTurnFailure(
        "INVALID_OUTPUT",
        "ADMISSION",
        isReadiness(admissionProjection) ? new TypeError("Readiness contextual admission failed") : error,
      );
    }
    if (formatRepairAttempted) formatRepairSucceeded = true;
  } catch (error) {
    localFailure = productiveInvocationFailureClassification(error);
    failure = isProviderTurnFailure(error)
      ? error
      : providerTurnFailure("FAILED", localFailure === null ? "PROVIDER" : "ADMISSION", error);
  }

  const endedAt = nowIsoDateTime();
  // Retain the actual pinned-protocol cause of this exact admitted turn. Facts
  // are read only from the failure's own error graph, bounded and redacted with
  // the same capture rules as stderr. A failure that supplies no code/status/
  // retry stays an honest generic failure rather than a fabricated detail.
  const failureDetail: ProviderTurnFailureDetail | null =
    failure === null
      ? null
      : (() => {
          const cause = failure.providerCause;
          const redactedFact = (key: string): string | null => {
            const value = providerFailureFact(cause, key);
            return value === null ? null : boundedDiagnosticLine(server.diagnosticStderr.redact(value));
          };
          return {
            promptId,
            providerSessionId: sessionID,
            message: boundedDiagnosticLine(server.diagnosticStderr.redact(providerBaseMessage(cause))),
            code: redactedFact("code"),
            status: redactedFact("status") ?? redactedFact("statusCode"),
            retry:
              ["retryAfter", "retry_after", "retry-after", "retryAfterSeconds", "retryAfterMs"]
                .map((key) => redactedFact(key))
                .find((value): value is string => value !== null) ?? null,
          };
        })();
  const safeFailureMessage =
    failureDetail === null ? null : boundedDiagnosticLine(providerFailureDetailText(failureDetail));
  const diagnostic = ProviderDiagnosticRecordSchema.parse({
    providerId: admittedModel.providerID,
    modelId: admittedModel.id,
    providerSessionId: sessionID,
    promptId,
    startedAt,
    endedAt,
    outcome: failure?.providerOutcome ?? "SUCCEEDED",
    formatRepairAttempted,
    formatRepairSucceeded,
    failurePhase: failure?.providerFailurePhase ?? null,
    exceptionMessage: safeFailureMessage,
  });

  await sleep(0);
  await onDiagnostics(
    diagnostic,
    server.diagnosticStderr.snapshot(),
    formatRepairAttempted && isReadiness(output) ? original.reason : undefined,
  );

  if (failureDetail !== null) {
    if (localFailure !== null)
      throw productiveInvocationFailure(
        localFailure,
        new TypeError(safeFailureMessage ?? "required local evidence unavailable", { cause: failure?.providerCause }),
      );
    throw Object.assign(
      new TypeError(
        safeFailureMessage === null || safeFailureMessage.length === 0
          ? "OpenCode provider turn failed"
          : safeFailureMessage,
        { cause: failure?.providerCause },
      ),
      { providerFailureDetail: failureDetail },
    );
  }
  if (events === null) {
    throw new TypeError("OpenCode provider turn completed without canonical events");
  }
  if (role !== "STAGE" && events.some((event) => event.tag === "ARTIFACT_PROPOSAL_CREATED"))
    throw new TypeError("Only STAGE can propose lifecycle material");
  return events as readonly (R extends "STAGE"
    ? ProviderPayload
    : Exclude<ProviderPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>)[];
};
