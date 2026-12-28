import { canonicalJson, classifyStageInput, originalRepairFinding } from "../core/canonical.ts";
import {
  ProviderPreparedRequestSchema,
  type ReadinessReturnTarget,
  type Run,
  type RunEvent,
  type RunEventId,
  RunEventSchema,
  type RunId,
} from "../core/contracts.ts";
import { isDurableDecisionRequest, latestStageAuthorityDecision, repairReceiptHistory } from "../core/stage-admission";
import { openCodePromptId } from "../shell/opencode-turn.ts";
import { sha256 } from "../shell/runtime.ts";
import {
  instructionBindingEvidenceForRun,
  readInstructionBindingRoot,
  resolveRetainedModelForRun,
} from "./instruction-binding.ts";
import { readConfirmedProviderTurnEvidence } from "./provider-invocation.ts";
import { getRunEvent, listRunEvents, listRuns } from "./run.ts";
import { loadArtifact, loadWorkItemDecisions } from "../shell/sqlite.ts";
import {
  evidenceRefAtPath,
  parseStrictJson,
  providerCaptureAtPath,
  readEvidenceRef,
  readRequiredTextEvidence,
  validatePayloadEvidence,
} from "./run-evidence.ts";
import {
  acceptedStageConformanceArtifactRefId,
  admittedProviderTurnTrigger,
  isProviderTurnTrigger,
  stageContinuationChain,
  stageChainEventHistory,
} from "./run-history.ts";
import type { CoordinatorRuntime } from "./runtime.ts";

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
    .filter((run) => run.role === "STAGE" && run.stage === current.stage && run.attempt <= current.attempt)
    .sort((left, right) => left.attempt - right.attempt);
  if (new Set(attempts.map((run) => run.attempt)).size !== attempts.length || attempts.at(-1)?.id !== current.id) {
    throw new TypeError("stage feedback has ambiguous or missing current attempt");
  }
  const byId = new Map(attempts.map((run) => [run.id, run] as const));
  const trigger = getRunEvent(runtime, triggeringEventId);
  const histories = new Map(
    attempts.map((run) => {
      if (run.id !== current.id && (run.endedAt === null || run.endedAt > current.startedAt)) {
        throw new TypeError("prior stage feedback attempt is not retired");
      }
      return [
        run.id,
        listRunEvents(runtime, run.id).filter((event) =>
          run.id === current.id ? event.sequence <= trigger.sequence : event.occurredAt <= run.endedAt!,
        ),
      ] as const;
    }),
  );
  const chainFor = (run: Run): readonly RunId[] =>
    stageContinuationChain(runtime, run, run.id === current.id ? trigger.sequence : undefined).map(
      (member) => member.id,
    );
  const chain = new Set(chainFor(current));
  const all = attempts.flatMap((run) => histories.get(run.id)!);
  const causalHistory = all.filter((event) => chain.has(event.runId));
  if (!isProviderTurnTrigger(current, trigger, causalHistory)) {
    throw new TypeError("stage feedback trigger does not identify its exact productive turn");
  }
  const index = new Map(all.map((event, position) => [event.id, position] as const));
  if (index.size !== all.length) throw new TypeError("duplicate stage feedback event identity");
  const causalIds = new Set<RunEventId>();
  const durableIds = new Set<RunEventId>();
  const answered = new Set<RunEventId>();
  for (const event of all) {
    const input = event.event;
    if (input.tag !== "HUMAN_INPUT_RECEIVED") continue;
    const inChain = chain.has(event.runId);
    const kind = classifyStageInput(byId.get(event.runId)!, event, histories.get(event.runId)!);
    if (kind === "REPAIR_CONSENT") continue;
    if (kind === "REPAIR_REQUEST") {
      if (inChain) causalIds.add(event.id);
      continue;
    }
    const position = index.get(event.id)!;
    if (input.requestEventId === null) {
      if (!inChain) continue;
      const anchor = all
        .slice(0, position)
        .findLast((candidate) => candidate.runId === event.runId && candidate.event.tag === "AGENT_MESSAGE_FINAL");
      if (anchor === undefined) throw new TypeError("free stage input lacks its preceding final-message anchor");
      causalIds.add(anchor.id);
      causalIds.add(event.id);
      continue;
    }
    const requestPosition = index.get(input.requestEventId);
    const request = requestPosition === undefined ? undefined : all[requestPosition];
    if (
      request === undefined ||
      request.event.tag !== "HUMAN_INPUT_REQUESTED" ||
      requestPosition! >= position ||
      (request.runId !== event.runId && !chainFor(byId.get(event.runId)!).includes(request.runId))
    ) {
      throw new TypeError("stage input lacks its exact preceding request");
    }
    if (answered.has(request.id)) throw new TypeError("stage input request has multiple committed answers");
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
    if (payload.tag === "HUMAN_INPUT_REQUESTED" && event.runId !== current.id && !answered.has(event.id)) {
      causalIds.add(event.id);
    } else if (payload.tag === "ARTIFACT_PROPOSAL_CREATED") {
      if (
        payload.role !== current.stage &&
        payload.role !== "GOVERNANCE" &&
        !originalRepairFinding(byId.get(event.runId)!, histories.get(event.runId)!, event)
      ) {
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
        throw new TypeError("stage feedback disposition lacks its exact proposal");
      }
      causalIds.add(event.id);
    } else if (payload.tag === "STAGE_OUTCOME_PROPOSED" || payload.tag === "STAGE_DECISION_RECORDED") {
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

export const renderStageFeedbackEvidence = (causal: readonly RunEvent[], durable: readonly RunEvent[]): string =>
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
 * A capture that legitimately rendered neither section returns null and is
 * classified by the current signed no-selection evidence rule instead; no
 * predecessor payload interpretation is performed in ordinary runtime.
 */
const readCapturedStageFeedback = (
  runtime: CoordinatorRuntime,
  run: Run,
  requestText: string,
): readonly [causal: readonly RunEvent[], durable: readonly RunEvent[]] | null => {
  const lines = requestText.split("\n");
  const positions = stageFeedbackSectionHeaders.map((header) =>
    lines.reduce(
      (found, line, index) => (line === header ? (found === null ? index : -1) : found),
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
  const admittedRuns = new Set(stageContinuationChain(runtime, run, undefined).map((member) => member.id));
  // Durable owning-stage decision evidence is deliberately selected across
  // attempts (see stageFeedback), so it may belong to a Run outside the
  // current continuation chain. Validate it against the WorkItem's whole Run
  // history instead; causal feedback still belongs to the admitted chain.
  const workItemRuns = new Set(listRuns(runtime, run.workItemId).map((member) => member.id));
  const readSection = (start: number, end: number, allowedRuns: ReadonlySet<string>): readonly RunEvent[] => {
    const body = lines.slice(start + 1, end === -1 ? undefined : end).find((line) => line.trim().length > 0);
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
        !allowedRuns.has(event.runId)
      ) {
        throw new TypeError("captured stage feedback does not match its persisted admitted event");
      }
      return persisted;
    });
  };
  const causal = readSection(positions[0]!, positions[1]!, admittedRuns);
  const durable = readSection(positions[1]!, -1, workItemRuns);
  return [causal, durable];
};

export const readOriginalRepairBase = (
  runtime: CoordinatorRuntime,
  run: Run,
  proposal: RunEvent,
  target: ReadinessReturnTarget,
): Uint8Array => {
  const history = listRunEvents(runtime, run.id);
  const finding = originalRepairFinding(run, history, proposal);
  if (!finding || canonicalJson(finding.target) !== canonicalJson(target))
    throw new TypeError("repair base requires the exact original finding");
  // Discussion can follow a proposal. Locate its own retained input without
  // treating that historical trigger as a new current invocation.
  const path = `provider/${openCodePromptId(run, finding.trigger.id)}/request.txt`;
  const capture = providerCaptureAtPath(runtime, run, history, path);
  if (capture.event.sequence <= finding.trigger.sequence || capture.event.sequence >= proposal.sequence)
    throw new TypeError("repair proposal lacks its captured productive request");
  // Rendered separators locate candidates only. A Markdown section can contain
  // separators itself, so retain all line endings and prove the original bytes.
  const request = readRequiredTextEvidence(runtime, run.id, capture.ref);
  const header = `\n\n--- ${target.repositoryPath} [${target.role}/none] ---\n`;
  const boundaries = /\n\n(?=--- [^\n]+ ---\n|## Selected workflow method )/g;
  for (let pos = request.indexOf(header); pos >= 0; pos = request.indexOf(header, pos + header.length)) {
    const start = pos + header.length;
    boundaries.lastIndex = start;
    for (let end = boundaries.exec(request); end; end = boundaries.exec(request)) {
      const bytes = new TextEncoder().encode(request.slice(start, end.index));
      if (sha256(bytes) === target.sha256) return bytes;
    }
  }
  throw new TypeError("captured repair base does not match the finding hash");
};

/** Verify compact same-turn proof of an admitted upstream completion without
 * reconstructing its historical authority prompt or inventing legacy proof. */
export const readStageConformanceFeedback = (
  runtime: CoordinatorRuntime,
  run: Run,
  conformance: RunEvent,
): readonly RunEvent[] | null => {
  if (conformance.runId !== run.id || conformance.event.tag !== "CONFORMANCE_PASSED") {
    throw new TypeError("upstream conformance does not identify the admitted Run");
  }
  const admitted = conformance.event;
  if (admitted.repairReceiptEventId != null) {
    // §11.2/§12 v2 substitution: the repair receipt evidence on this event
    // replaces captured provider feedback. No STAGE_COMPLETED, no provider
    // turn and no fabricated human decision is required.
    const owner = admitted.stage;
    if (owner !== "R1" && owner !== "R2" && owner !== "DESIGN" && owner !== "PLAN")
      throw new TypeError("repair conformance requires an upstream stage");
    const receipt = latestStageAuthorityDecision(
      run.workItemId,
      owner,
      loadWorkItemDecisions(runtime.database, run.workItemId),
    );
    if (receipt?.event.tag !== "READINESS_REPAIR_RECORDED" || receipt.id !== admitted.repairReceiptEventId)
      throw new TypeError("repair conformance lacks its exact human receipt");
    const artifact = loadArtifact(runtime.database, receipt.event.artifactRefId);
    const proof = repairReceiptHistory(receipt, artifact, run, listRunEvents(runtime, run.id));
    if (!proof || canonicalJson(proof.conformance) !== canonicalJson(admitted) || !admitted.evidence[0])
      throw new TypeError("repair conformance lacks its exact repair evidence");
    readEvidenceRef(runtime, run.id, admitted.evidence[0]);
    return [conformance];
  }
  const history = listRunEvents(runtime, run.id);
  const completion = history.find((event) => event.event.tag === "STAGE_COMPLETED");
  if (completion === undefined || completion.sequence >= conformance.sequence) {
    throw new TypeError("upstream conformance lacks its exact completion");
  }
  const lineage = history.some(
    (member) => member.event.tag === "STAGE_STARTED" && member.event.continuedFromRunId !== undefined,
  )
    ? stageChainEventHistory(runtime, run)
    : history;
  const trigger = history.findLast(
    (event) => event.sequence < completion.sequence && isProviderTurnTrigger(run, event, lineage),
  );
  // Historical conformance can predate capture or even the retained start event.
  if (trigger === undefined) return null;
  // Bind the selected trigger to its exact accepted predecessor/admitted
  // invocation before using its captured request bytes as feedback.
  admittedProviderTurnTrigger(runtime, run, trigger);
  // For a settled accepted conformance, historical feedback must also bind
  // the exact accepted ArtifactRef, not just matching completion/pass events.
  const acceptedStart = history.find(
    (event) => event.event.tag === "STAGE_STARTED" && "acceptedDecisionEventId" in event.event,
  );
  if (
    acceptedStart !== undefined &&
    (completion.event.tag !== "STAGE_COMPLETED" ||
      completion.event.artifactRefIds[0] !== acceptedStageConformanceArtifactRefId(runtime, run))
  )
    throw new TypeError("historical conformance output does not match its accepted ArtifactRef");
  const promptId = openCodePromptId(run, trigger.id);
  const path = `provider/${promptId}/prepared.json`;
  const preparedRef = evidenceRefAtPath(runtime, run.id, path);
  if (preparedRef === null) return null;
  const prepared = parseStrictJson(readEvidenceRef(runtime, run.id, preparedRef), ProviderPreparedRequestSchema);
  if (prepared.version !== 2) return null;
  const binding = instructionBindingEvidenceForRun(runtime, run);
  if (binding === null) throw new TypeError("current upstream conformance lacks instruction binding");
  const retained = readInstructionBindingRoot(runtime, run, null);
  const method = retained.methods[0];
  if (
    method === undefined ||
    retained.methods.length !== 1 ||
    method.role !== "STAGE" ||
    method.stage !== run.stage ||
    method.qa
  ) {
    throw new TypeError("upstream conformance has no exact retained STAGE method");
  }
  const model = resolveRetainedModelForRun(runtime, run, null, method);
  const proof = readConfirmedProviderTurnEvidence(runtime, run, null, trigger.id, binding, model, null);
  const capture = providerCaptureAtPath(runtime, run, history, `provider/${promptId}/diagnostic.json`);
  if (
    capture.event.sequence >= completion.sequence ||
    proof.some((ref) => !admitted.evidence.some((link) => canonicalJson(link) === canonicalJson(ref)))
  ) {
    throw new TypeError("upstream conformance lacks exact admitted turn evidence");
  }
  const requestText = readRequiredTextEvidence(runtime, run.id, prepared.request);
  const captured = readCapturedStageFeedback(runtime, run, requestText);
  const [causal, durable] =
    captured ??
    (() => {
      // A captured turn legitimately carrying neither section is classified by
      // the current signed no-selection rule: the owning-stage attempts at
      // that exact trigger carry no selected input and no answered durable-
      // decision request. No old-format payload conversion happens here.
      const [originalCausal, originalDurable] = stageDecisionEvidence(runtime, run, trigger.id);
      if (originalCausal.length !== 0 || originalDurable.length !== 0) {
        throw new TypeError("historical conformance lacks captured selection for non-empty feedback");
      }
      return [originalCausal, originalDurable] as const;
    })();
  if (captured !== null && requestText.split(renderStageFeedbackEvidence(causal, durable)).length !== 2) {
    throw new TypeError("upstream conformance request does not prove its captured selected feedback");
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
    throw new TypeError("upstream conformance lacks its exact final-message rationale");
  }
  validatePayloadEvidence(runtime, run.id, rationale[0].event);
  return [...causal, ...durable, rationale[0], completion];
};
