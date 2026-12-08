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

import { getRun, getRunEvent, listRunEvents, appendRunEvent, listRuns } from "./run.ts";
import { readEvidenceRef, evidenceRefAtPath, parseStrictJson, providerCaptureAtPath, readRequiredTextEvidence, validatePayloadEvidence } from "./run-evidence.ts";
import { admittedProviderTurnTrigger, isProviderTurnTrigger, stageContinuationChain, stageChainEventHistory } from "./run-history.ts";
import { readInstructionBindingRoot, instructionBindingEvidenceForRun, resolveRetainedModelForRun } from "./instruction-binding.ts";
import { readConfirmedProviderTurnEvidence, createInvocationEvidenceSink } from "./provider-invocation.ts";
import { isDurableDecisionRequest } from "../core/stage-admission";
import { linkedSubmission } from "../core/candidate-verification";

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
  // Bind the selected trigger to its exact accepted predecessor/admitted
  // invocation before using its captured request bytes as feedback.
  admittedProviderTurnTrigger(runtime, run, trigger);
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
