import { canonicalJson } from "../core/canonical.ts";
// The two codecs below are the single produced v2 grammars. PREPARED and
// SUBMITTED producers and exact trigger/track evidence stay intact; there is
// no alternative v1 acceptance path in ordinary runtime.
import {
  type ApprovalId,
  type EvidenceRef,
  OpenCodeModelRefSchema,
  ProviderDiagnosticRecordSchema,
  type ProviderPreparedRequest,
  ProviderPreparedRequestSchema,
  ProviderSubmissionSchema,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunId,
} from "../core/contracts.ts";
import { providerFollowUpAllowed } from "../core/stage-admission.ts";
import {
  type RepairReason,
  formatRepairPrompt,
  formatRepairPromptId,
  openCodePromptId,
  operationFreeProjection,
  type ProviderInvocationCapture,
  type ProviderOutputProjection,
  productiveRequestText,
  r3CorrectionPromptId,
} from "../shell/opencode-turn.ts";
import { withTransaction } from "../shell/sqlite.ts";
import { assertCapturedModel, assertProviderProjectModel, type RetainedModelSelection } from "./instruction-binding.ts";
import { appendRunEvent, getRun, getRunEvent, listRunEvents } from "./run.ts";
import {
  evidenceRefAtPath,
  parseStrictJson,
  providerCaptureAtPath,
  readEvidenceRef,
  readRequiredTextEvidence,
  writeRunEvidence,
} from "./run-evidence.ts";
import { admittedProviderTurnTrigger } from "./run-history.ts";
import type { CoordinatorRuntime } from "./runtime.ts";

export const r3MaterialRejectionPath = (promptId: string) => `provider/${promptId}/material-rejection.json`;

const currentInvocation = (runtime: CoordinatorRuntime, run: Run, triggerId: RunEventId) => {
  const current = getRun(runtime, run.id);
  const trigger = getRunEvent(runtime, triggerId);
  admittedProviderTurnTrigger(runtime, current, trigger);
  if (
    current.contextHash !== run.contextHash ||
    current.workItemId !== run.workItemId ||
    current.executionTaskId !== run.executionTaskId ||
    current.baselineCommit !== run.baselineCommit ||
    current.role !== run.role ||
    current.stage !== run.stage ||
    current.providerSessionId === null
  )
    throw new TypeError("provider turn has no exact Run, trigger or admitted session");
  return { current, trigger, sessionId: current.providerSessionId };
};

const hasProviderCapture = (history: readonly RunEvent[], ...ids: string[]) =>
  history.some(
    ({ event }) =>
      event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" &&
      event.evidence.some(({ relativePath }) => ids.some((id) => relativePath.startsWith(`provider/${id}/`))),
  );

const verifiedMaterialCapture = (
  runtime: CoordinatorRuntime,
  run: Run,
  history: readonly RunEvent[],
  productiveId: string,
  expected?: EvidenceRef,
) => {
  if (run.role !== "STAGE" || run.stage !== "R3") throw new TypeError("correction requires an R3 stage");
  const rejection = providerCaptureAtPath(runtime, run, history, r3MaterialRejectionPath(productiveId), true);
  const original = providerCaptureAtPath(runtime, run, history, `provider/${productiveId}/diagnostic.json`, true);
  if (
    rejection.event.sequence <= original.event.sequence ||
    (expected && canonicalJson(expected) !== canonicalJson(rejection.ref))
  )
    throw new TypeError("correction requires the original material rejection after transport");
  readRequiredTextEvidence(runtime, run.id, rejection.ref);
  return rejection;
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
  correctionEvidence?: EvidenceRef,
): ProviderInvocationCapture => {
  const preparedRefs = new Map<string, EvidenceRef>();
  const submittedPrompts = new Map<string, "CONFIRMED" | "UNCONFIRMED">();
  // The retained Project-qualified selection is the only admissible source;
  // there is no global or foreign-Project fallback at the transport boundary.
  assertProviderProjectModel(runtime, run, approvalId, binding, selectedModel);
  const {
    current,
    trigger,
    sessionId: expectedProviderSessionId,
  } = currentInvocation(runtime, run, triggeringRunEventId);
  const productivePromptId = openCodePromptId(run, triggeringRunEventId);
  const repairPromptId = formatRepairPromptId(productivePromptId);
  const correctionId = r3CorrectionPromptId(productivePromptId);
  const admittedIds: Partial<Record<ProviderPreparedRequest["kind"], string>> = correctionEvidence
    ? { R3_CORRECTION: correctionId }
    : { PRODUCTIVE: productivePromptId, FORMAT_REPAIR: repairPromptId };
  const assertCaptureBinding = (event: Parameters<ProviderInvocationCapture>[0]): void => {
    if (event.phase === "PREPARED" && event.providerSessionId !== expectedProviderSessionId) {
      throw new TypeError("provider evidence session is not owned by the Run");
    }
    if (event.phase === "PREPARED") {
      if (event.promptId !== admittedIds[event.kind]) {
        throw new TypeError("provider evidence prompt does not identify the exact Run turn");
      }
      if (event.kind === "FORMAT_REPAIR" && submittedPrompts.get(productivePromptId) !== "CONFIRMED") {
        throw new TypeError("format repair has no confirmed productive request");
      }
    }
    assertCapturedModel(event, selectedModel);
    if (
      event.phase === "PREPARED" &&
      selectedModel !== null &&
      canonicalJson(event.admittedModel) !== canonicalJson(selectedModel.model)
    ) {
      throw new TypeError("provider readback model does not match retained instruction binding");
    }
  };
  // D06.3: the prepared record separates the retained selection from the
  // observed admission. Submission records link to its exact hash.
  const recordedSelection =
    selectedModel === null ? {} : { model: selectedModel.model, modelOrigin: selectedModel.origin };
  return async (event) => {
    assertCaptureBinding(event);
    if (event.phase === "PREPARED") {
      const requireCurrentPreparation = (): void => {
        const latest = getRun(runtime, run.id);
        if (
          canonicalJson(latest) !== canonicalJson(current) ||
          latest.status !== "RUNNING" ||
          latest.providerSessionId !== expectedProviderSessionId
        )
          throw new TypeError("provider PREPARED owner changed before acknowledgment");
        admittedProviderTurnTrigger(runtime, latest, trigger);
        if (event.kind !== "PRODUCTIVE") {
          const history = listRunEvents(runtime, run.id);
          const prior = hasProviderCapture(history, correctionId)
            ? "R3_CORRECTION"
            : hasProviderCapture(history, repairPromptId)
              ? "FORMAT_REPAIR"
              : "PRODUCTIVE";
          if (!providerFollowUpAllowed(run, prior, event.kind))
            throw new TypeError("invalid follow-up sequence for this trigger");
          if (correctionEvidence) {
            verifiedMaterialCapture(runtime, run, history, productivePromptId, correctionEvidence);
            readConfirmedProviderTurnEvidence(
              runtime,
              run,
              approvalId,
              triggeringRunEventId,
              binding,
              selectedModel,
              null,
            );
          }
        }
      };
      requireCurrentPreparation();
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
        new TextEncoder().encode(`${canonicalJson(prepared)}\n`),
        "application/json",
      );
      readEvidenceRef(runtime, run.id, request);
      const readback = parseStrictJson(readEvidenceRef(runtime, run.id, preparedRef), ProviderPreparedRequestSchema);
      if (canonicalJson(readback) !== canonicalJson(prepared))
        throw new TypeError("provider PREPARED readback differs from admitted request");
      withTransaction(runtime.database, () => {
        requireCurrentPreparation();
        appendRunEvent(runtime, run.id, {
          tag: "PROVIDER_DIAGNOSTICS_RECORDED",
          evidence: [request, preparedRef],
        });
      });
      preparedRefs.set(event.promptId, preparedRef);
      return;
    }
    const preparedRef = preparedRefs.get(event.promptId);
    if (preparedRef === undefined) {
      throw new TypeError(`provider submission has no prepared request evidence: ${event.promptId}`);
    }
    if (submittedPrompts.has(event.promptId)) {
      throw new TypeError("provider request submission was recorded more than once");
    }
    const prepared = parseStrictJson(readEvidenceRef(runtime, run.id, preparedRef), ProviderPreparedRequestSchema);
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
      new TextEncoder().encode(`${canonicalJson(submission)}\n`),
      "application/json",
    );
    appendRunEvent(runtime, run.id, {
      tag: "PROVIDER_DIAGNOSTICS_RECORDED",
      evidence: [ref],
    });
    submittedPrompts.set(event.promptId, event.phase);
  };
};

/** Absence is evidence only under the current mandatory PREPARED law. */
export const stageTurnWasUninvoked = (runtime: CoordinatorRuntime, run: Run, trigger: RunEvent): boolean => {
  admittedProviderTurnTrigger(runtime, run, trigger);
  const history = listRunEvents(runtime, run.id);
  const start = history.find((event) => event.event.tag === "STAGE_STARTED");
  if (start?.event.tag !== "STAGE_STARTED") return false;
  if (
    !("entryEventId" in start.event) &&
    !("acceptedDecisionEventId" in start.event && typeof start.event.acceptedDecisionEventId === "string")
  )
    return false;
  const id = openCodePromptId(run, trigger.id);
  const path = `provider/${id}/prepared.json`;
  const ref = evidenceRefAtPath(runtime, run.id, path);
  if (ref === null) {
    if (hasProviderCapture(history, id, formatRepairPromptId(id), r3CorrectionPromptId(id)))
      throw new TypeError("provider capture without its mandatory PREPARED");
    return true;
  }
  const preparedCapture = providerCaptureAtPath(runtime, run, history, path, true);
  const prepared = parseStrictJson(
    readEvidenceRef(runtime, run.id, preparedCapture.ref),
    ProviderPreparedRequestSchema,
  );
  if (
    prepared.version !== 2 ||
    prepared.kind !== "PRODUCTIVE" ||
    prepared.runId !== run.id ||
    prepared.triggeringRunEventId !== trigger.id ||
    prepared.promptId !== id ||
    preparedCapture.event.sequence <= trigger.sequence
  )
    throw new TypeError("invalid retained PREPARED capture identity");
  const requestCapture = providerCaptureAtPath(runtime, run, history, `provider/${id}/request.txt`, true);
  if (
    requestCapture.event.id !== preparedCapture.event.id ||
    canonicalJson(requestCapture.ref) !== canonicalJson(prepared.request)
  )
    throw new TypeError("invalid retained PREPARED request binding");
  readEvidenceRef(runtime, run.id, prepared.request);
  return false;
};

const successfulDiagnostic = (
  runtime: CoordinatorRuntime,
  run: Run,
  ref: EvidenceRef,
  promptId: string,
  sessionId: string,
) => {
  const diagnostic = parseStrictJson(readEvidenceRef(runtime, run.id, ref), ProviderDiagnosticRecordSchema);
  if (
    diagnostic.promptId !== promptId ||
    diagnostic.providerSessionId !== sessionId ||
    diagnostic.outcome !== "SUCCEEDED" ||
    diagnostic.failurePhase !== null ||
    diagnostic.exceptionMessage !== null ||
    diagnostic.formatRepairSucceeded !== (diagnostic.formatRepairAttempted ? true : null)
  )
    throw new TypeError("provider diagnostic does not prove successful exact turn");
  return diagnostic;
};

/** Verify the exact current productive turn and any confirmed follow-up.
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
  correction?: Readonly<{ prompt: string; projection: ProviderOutputProjection; evidence: EvidenceRef }>,
  repairReason?: RepairReason,
): readonly EvidenceRef[] => {
  // A newly prepared turn must be confirmed against the exact contextual
  // projection that produced its captured request. A role-only contract is
  // never substituted. Historical evidence passes prompt = null and is proved
  // from its original captured bytes, hashes, submission, turn, session and
  // retained model, never by regenerating a request under current rules.
  if (prompt !== null && projection === undefined) {
    throw new TypeError("current provider turn confirmation requires its exact contextual projection");
  }
  const currentProjection = projection ?? null;
  assertProviderProjectModel(runtime, run, approvalId, binding, selectedModel);
  const { trigger, sessionId } = currentInvocation(runtime, run, triggeringRunEventId);
  const history = listRunEvents(runtime, run.id);
  const captured = (path: string) => {
    const match = providerCaptureAtPath(runtime, run, history, path, currentProjection !== null);
    if (match.event.sequence <= trigger.sequence) {
      throw new TypeError(`provider capture precedes its exact trigger: ${path}`);
    }
    return match;
  };
  const productiveId = openCodePromptId(run, triggeringRunEventId);
  const repairId = formatRepairPromptId(productiveId);
  const diagnosticCapture = captured(`provider/${productiveId}/diagnostic.json`);
  const diagnostic = successfulDiagnostic(runtime, run, diagnosticCapture.ref, productiveId, sessionId);
  const admittedModel = OpenCodeModelRefSchema.parse({
    providerID: diagnostic.providerId,
    id: diagnostic.modelId,
  });
  if (selectedModel !== null && canonicalJson(selectedModel.model) !== canonicalJson(admittedModel)) {
    throw new TypeError("provider diagnostic model differs from retained selection");
  }
  const confirmed = (
    promptId: string,
    kind: ProviderPreparedRequest["kind"],
    text: string | null,
    afterSequence: number,
    beforeSequence = diagnosticCapture.event.sequence,
  ) => {
    const root = `provider/${promptId}`;
    const preparedCapture = captured(`${root}/prepared.json`);
    const requestCapture = captured(`${root}/request.txt`);
    const submittedCapture = captured(`${root}/submitted.json`);
    if (
      evidenceRefAtPath(runtime, run.id, `${root}/submission-unconfirmed.json`) !== null ||
      preparedCapture.event.id !== requestCapture.event.id ||
      preparedCapture.event.sequence <= afterSequence ||
      submittedCapture.event.sequence <= preparedCapture.event.sequence ||
      submittedCapture.event.sequence >= beforeSequence
    ) {
      throw new TypeError("provider capture has invalid submission order or competing marker");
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
        : canonicalJson(prepared.model ?? null) !== canonicalJson(selectedModel.model) ||
          prepared.modelOrigin !== selectedModel.origin) ||
      submission.runId !== run.id ||
      submission.promptId !== promptId ||
      submission.status !== "CONFIRMED" ||
      submission.preparedSha256 !== preparedCapture.ref.sha256 ||
      (text !== null && readRequiredTextEvidence(runtime, run.id, requestCapture.ref) !== text)
    ) {
      throw new TypeError("provider request/submission does not prove the exact admitted bytes and turn");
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
      : productiveRequestText(currentProjection, prompt, productiveId),
    trigger.sequence,
  );
  const repair = diagnostic.formatRepairAttempted
    ? confirmed(
        repairId,
        "FORMAT_REPAIR",
        prompt === null || currentProjection === null
          ? null
          : formatRepairPrompt(operationFreeProjection(currentProjection), repairId, repairReason),
        productive.sequence,
      )
    : null;
  if (
    repair === null &&
    ["request.txt", "prepared.json", "submitted.json", "submission-unconfirmed.json"].some(
      (path) => evidenceRefAtPath(runtime, run.id, `provider/${repairId}/${path}`) !== null,
    )
  ) {
    throw new TypeError("unreported provider format repair capture");
  }
  const refs = [...productive.refs, ...(repair?.refs ?? []), diagnosticCapture.ref];
  const correctionId = r3CorrectionPromptId(productiveId);
  const correctionRoot = `provider/${correctionId}/`;
  if (!correction && !hasProviderCapture(history, correctionId)) return refs;
  if (
    !providerFollowUpAllowed(run, repair ? "FORMAT_REPAIR" : "PRODUCTIVE", "R3_CORRECTION") ||
    (correction ? !correction.projection.context.r3Correction : currentProjection !== null)
  )
    throw new TypeError("unexpected Readiness correction");
  const rejected = verifiedMaterialCapture(runtime, run, history, productiveId, correction?.evidence);
  const outcome = captured(correctionRoot + "diagnostic.json");
  const record = successfulDiagnostic(runtime, run, outcome.ref, correctionId, sessionId);
  if (
    record.modelId !== diagnostic.modelId ||
    record.providerId !== diagnostic.providerId ||
    record.formatRepairAttempted
  )
    throw new TypeError("invalid R3 correction diagnostic");
  const followUp = confirmed(
    correctionId,
    "R3_CORRECTION",
    correction ? productiveRequestText(correction.projection, correction.prompt, correctionId) : null,
    rejected.event.sequence,
    outcome.event.sequence,
  );
  return [...refs, rejected.ref, ...followUp.refs, outcome.ref];
};

/** §25/§40.3: whether the exact confirmed productive turn used its one
 * deny-all format-repair turn. A signed operation request may never originate
 * from that repair turn: the daemon control admission refuses it even if a
 * shell projection would have admitted it. */
export const providerTurnUsedFormatRepair = (
  runtime: CoordinatorRuntime,
  run: Run,
  triggeringRunEventId: RunEventId,
): boolean => {
  const path = `provider/${openCodePromptId(run, triggeringRunEventId)}/diagnostic.json`;
  const ref = evidenceRefAtPath(runtime, run.id, path);
  if (ref === null) return false;
  const diagnostic = parseStrictJson(readEvidenceRef(runtime, run.id, ref), ProviderDiagnosticRecordSchema);
  return diagnostic.formatRepairAttempted;
};
