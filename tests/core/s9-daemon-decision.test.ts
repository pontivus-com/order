// Standalone §9 daemon proof: the real operator stage-decision command at its
// owner, and the exact internal conformance turn that a committed ACCEPT owes.
// Cases are intentionally narrow; they do not repeat the legacy five-stage
// scenario or implement a second admission policy.
import { describe, expect, it } from "vitest";

import {
  bunEval,
  createFakeOpenCode,
  createRepository,
  providerEnvironment,
  registerDaemonCleanup,
  seedSignoffScript,
  tempDir,
} from "../daemon-support.ts";

registerDaemonCleanup();

type Refusal = { message: string; unchanged: boolean } | null;

type DecisionOutput = {
  recorded: {
    tag: string;
    owningStage: string;
    outcomeEventId: string;
    proposalEventId: string;
  };
  sequence: number;
  expectedSequence: number;
  draftQuestionCoexist: boolean;
  questionAnswered: boolean;
  conformance: {
    continuedFromRunId: string;
    acceptedDecisionEventId: string;
  };
  acceptedDecisionId: string;
  acceptedOutcomeId: string;
  predecessorRetired: boolean;
  adopted: boolean;
  stage: string;
  bytes: string;
  duplicateConformance: boolean;
  linkedDraftAccepted: boolean;
  refusals: { stale: Refusal; foreignRun: Refusal; foreignTarget: Refusal };
};

const acceptScript = (repository: string, state: string, linked = false): string => `
const fs = await import("node:fs");
const path = await import("node:path");
const sql = await import("./src/shell/sqlite.ts");
const rt = await import("./src/shell/runtime.ts");
const repo = await import("./src/shell/repository.ts");
const instructionBinding = await import("./src/daemon/instruction-binding.ts");
const coord = await import("./src/daemon/coordinator.ts");
const runControl = await import("./src/daemon/run-control.ts");
const stage = await import("./src/daemon/stage.ts");
const runStore = await import("./src/daemon/run.ts");
const runHistory = await import("./src/daemon/run-history.ts");
const sourceCore = await import("./src/core/work-item-source.ts");
const database = sql.openOrderDatabase(${JSON.stringify(state)});
const runtime = coord.createCoordinatorRuntime(database, ${JSON.stringify(state)}, process.env, {
  version: 4, model: { providerID: "opencode", id: "glm-5.3-flash-free" },
  repositoryRoots: [${JSON.stringify(repository)}], referenceRoots: [],
});
const created = await coord.createWorkItem(runtime, {
  projectId: "fixture", schemaId: "change-v1", title: "S9 decision", concernIds: [],
});
sql.promoteIdeaToR1(database, created.id);
const work = coord.getWorkItem(runtime, created.id);
const baseline = await repo.resolveHeadCommit(${JSON.stringify(repository)});
const target = sourceCore.workItemDocumentPath("docs/order/work-items", work.id, "R1");
fs.mkdirSync(path.join(${JSON.stringify(repository)}, path.dirname(target)), { recursive: true });
const oldText = "# R1 base\\n";
fs.writeFileSync(path.join(${JSON.stringify(repository)}, target), oldText);
const diff = "--- a/" + target + "\\n+++ b/" + target + "\\n@@ -1 +1 @@\\n-# R1 base\\n+# R1 accepted\\n";
const model = { providerID: "opencode", id: "glm-5.3-flash-free" };
let run = runStore.insertRun(runtime, {
  id: rt.newRunId(), workItemId: work.id, executionTaskId: null,
  stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
  status: "RUNNING", attempt: runStore.nextAttempt(runtime, work.id, "R1", null),
  baselineCommit: baseline, contextHash: rt.sha256Text("s9 decision"),
  providerSessionId: null, terminalClassification: null,
  startedAt: rt.nowIsoDateTime(), endedAt: null,
});
const instructionMarkdown = "# Fixture instruction\\n";
const bind = (owner, predecessorId = null) => instructionBinding.recordInstructionBinding(runtime, owner, {
  workItemId: work.id, approvalId: null, executionTaskId: null, baselineCommit: baseline,
  configurationSha256: rt.sha256Text(instructionMarkdown), origin: "NEW_STAGE",
  legacyPredecessorRunId: predecessorId, legacyTriggerEventId: null,
  methods: [{ kind: "CHANGE", stage: "R1", role: "STAGE", qa: false, model,
    modelOrigin: "ASSIGNMENT",
    prompt: { id: "fixture", sha256: rt.sha256Text(instructionMarkdown), markdown: instructionMarkdown },
    skills: [] }],
});
bind(run);
const append = payload => runStore.appendRunEvent(runtime, run.id, payload);
append({ tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: run.contextHash });
const initialDraft = append({ tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: target,
  baseSha256: rt.sha256Text(oldText), role: "R1", authorityLayer: null,
  unifiedDiff: diff, rationale: "first draft", supersedesProposalEventId: null });
const draft = ${linked} ? append({ ...initialDraft.event, supersedesProposalEventId: initialDraft.id, rationale: "reviewed replacement" }) : initialDraft;
const question = append({ tag: "HUMAN_INPUT_REQUESTED", category: "AUTHORITY_DECISION",
  question: "Which exact authority governs the target?" });
const answer = append({ tag: "HUMAN_INPUT_RECEIVED", requestEventId: question.id,
  text: "Use the exact adopted upstream authority." });
if (${linked}) {
  const prior = run;
  runStore.updateRun(runtime, prior.id, { status: "CANCELLED", endedAt: rt.nowIsoDateTime() });
  run = runStore.insertRun(runtime, {
    ...prior, id: rt.newRunId(), status: "RUNNING", attempt: prior.attempt + 1,
    startedAt: rt.nowIsoDateTime(), endedAt: null,
  });
  bind(run, prior.id);
  append({ tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: run.contextHash, continuedFromRunId: prior.id });
}
const proposed = append({ tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } });
const latest = runStore.listRunEvents(runtime, run.id).at(-1).sequence;
const command = {
  expectedStage: "R1", expectedRunId: run.id, expectedRunEventSequence: latest,
  decision: { tag: "ACCEPT", outcomeEventId: proposed.id,
    target: { tag: "PROPOSAL", proposalEventId: draft.id } },
};
const changes = () => database.query("SELECT total_changes() AS n").get().n;
const reject = async value => {
  const before = changes();
  try { await coord.submitStageDecision(runtime, work.id, value); return null; }
  catch (error) { return { message: error.message,
    unchanged: changes() === before && runStore.listRunEvents(runtime, run.id).at(-1).sequence === latest }; }
};
const stale = await reject({ ...command, expectedRunEventSequence: latest - 1 });
const foreignRun = await reject({ ...command,
  expectedRunId: "run_00000000-0000-4000-8000-000000000000" });
const foreignTarget = await reject({ ...command, decision: { ...command.decision,
  target: { tag: "PROPOSAL", proposalEventId: "event_00000000-0000-4000-8000-000000000000" } } });
const recorded = await coord.submitStageDecision(runtime, work.id, command);
await Promise.all([...runtime.stageTurnTasks.values()]);
const payload = recorded.event;
const conformance = runStore.listRuns(runtime, work.id).find(value => runStore.listRunEvents(runtime, value.id).some(e => e.event.tag === "STAGE_STARTED" && e.event.acceptedDecisionEventId === recorded.id));
const started = conformance === undefined ? undefined
  : runStore.listRunEvents(runtime, conformance.id).find(value => value.event.tag === "STAGE_STARTED");
const accepted = conformance === undefined ? null
  : runHistory.acceptedStageConformanceDecision(runtime, conformance);
const duplicate = async () => {
  try { await stage.startAcceptedConformanceRun(runtime, recorded.id); return false; }
  catch { return true; }
};
const duplicateConformance = await duplicate();
await runControl.cancelRun(runtime, conformance.id);
console.log(JSON.stringify({
  recorded: { tag: payload.tag, owningStage: payload.owningStage,
    outcomeEventId: payload.decision.outcomeEventId,
    proposalEventId: payload.decision.target.proposalEventId },
  sequence: recorded.sequence, expectedSequence: latest + 1,
  draftQuestionCoexist: draft.sequence < question.sequence && question.sequence < answer.sequence,
  questionAnswered: answer.event.requestEventId === question.id,
  conformance: { continuedFromRunId: started?.event.continuedFromRunId ?? null,
    acceptedDecisionEventId: started?.event.acceptedDecisionEventId ?? null },
  acceptedDecisionId: accepted?.decision.id ?? null,
  acceptedOutcomeId: accepted?.outcome.id ?? null,
  predecessorRetired: runStore.getRun(runtime, run.id).status === "CANCELLED",
  adopted: runStore.listRunEvents(runtime, draft.runId).some(value =>
    value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && value.event.disposition === "ADOPTED"),
  stage: coord.getWorkItem(runtime, work.id).stage,
  bytes: fs.readFileSync(path.join(${JSON.stringify(repository)}, target), "utf8"),
  duplicateConformance, refusals: { stale, foreignRun, foreignTarget },
  linkedDraftAccepted: draft.runId !== run.id,
}));
database.close();
`;

describe("§9 operator stage decision at the daemon owner", () => {
  it("records one exact ACCEPT and admits the linked internal conformance turn", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-decision-");
    const binary = createFakeOpenCode();
    const output = bunEval(acceptScript(repository, state, true), providerEnvironment(binary, state)) as DecisionOutput;
    expect(output.linkedDraftAccepted).toBe(true);
    expect(output.recorded.tag).toBe("STAGE_DECISION_RECORDED");
    expect(output.recorded.owningStage).toBe("R1");
    expect(output.recorded.outcomeEventId).toMatch(/^event_/);
    expect(output.recorded.proposalEventId).toMatch(/^event_/);
    expect(output.sequence).toBe(output.expectedSequence);
    expect(output.draftQuestionCoexist).toBe(true);
    expect(output.questionAnswered).toBe(true);
    expect(output.conformance.continuedFromRunId).toMatch(/^run_/);
    expect(output.conformance.acceptedDecisionEventId).toMatch(/^event_/);
    expect(output.acceptedDecisionId).toBe(output.conformance.acceptedDecisionEventId);
    expect(output.acceptedOutcomeId).toBe(output.recorded.outcomeEventId);
    expect(output.predecessorRetired).toBe(true);
    expect(output.adopted).toBe(true);
    expect(output.stage).toBe("R1");
    expect(output.bytes).toBe("# R1 accepted\n");
    expect(output.duplicateConformance).toBe(true);
    for (const refusal of Object.values(output.refusals)) {
      expect(refusal).not.toBeNull();
      expect(refusal).toMatchObject({ unchanged: true });
      expect(refusal?.message).toBeTruthy();
    }
  });
});

const returnScript = (repository: string, state: string): string => `
${seedSignoffScript(repository, state)}
const fs = await import("node:fs");
const path = await import("node:path");
sql.updateWorkItemLifecycle(database, work, { stage: "AWAITING_SIGNOFF", status: "ACTIVE", outcome: null });
const terminal = coord.listRuns(runtime, work).find(value => value.stage === "R3" && value.status === "COMPLETED");
if (terminal === undefined) throw new TypeError("fixture lacks the terminal R3 owner Run");
const target = sourceCore.workItemDocumentPath("docs/order/work-items", work, "R3");
const draft = runStore.appendRunEvent(runtime, terminal.id, {
  tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: target, baseSha256: null, role: "R3",
  authorityLayer: null, unifiedDiff: "--- /dev/null\\n+++ b/" + target + "\\n@@ -0,0 +1 @@\\n+# R3 draft\\n",
  rationale: "unaccepted draft", supersedesProposalEventId: null,
});
const recorded = await coord.submitStageDecision(runtime, work, {
  expectedStage: "AWAITING_SIGNOFF", expectedRunId: terminal.id, expectedRunEventSequence: draft.sequence,
  decision: { tag: "RETURN", returnTo: "R2", reason: "reanalyze before sign-off" },
});
const events = runStore.listRunEvents(runtime, terminal.id);
const disposition = events.find(value => value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED");
const after = coord.getWorkItem(runtime, work);
const entry = events.find(value => value.event.tag === "STAGE_ENTRY_RECORDED" && value.event.cause.tag === "RETURN");
const successors = coord.listRuns(runtime, work).filter(value =>
  value.stage === "R2" && runStore.listRunEvents(runtime, value.id).some(e =>
    e.event.tag === "STAGE_STARTED" && e.event.initialEntry === true && e.event.entryEventId === entry?.id));
await Promise.allSettled([...runtime.stageTurnTasks.values()]);
for (const successor of successors) await runStore.stopActiveProvider(runtime, successor.id);
console.log(JSON.stringify({
  recorded: recorded.event,
  rejected: disposition?.event.disposition ?? null,
  rejectedProposal: disposition?.event.proposalEventId === draft.id,
  adoptedRef: disposition === undefined ? "missing" : disposition.event.adoptedArtifactRefId,
  terminalUnchanged: runStore.getRun(runtime, terminal.id).status === "COMPLETED",
  stage: after.stage, status: after.status,
  successorCount: successors.length,
  entryBindsDecision: entry?.event.cause.decisionEventId === recorded.id,
  draftUnpublished: !fs.existsSync(path.join(repositoryRoot, target)),
}));
database.close();
`;

type ReturnOutput = {
  recorded: { tag: string; owningStage: string; decision: { tag: string; returnTo: string; reason: string } };
  rejected: string;
  rejectedProposal: boolean;
  adoptedRef: string;
  terminalUnchanged: boolean;
  stage: string;
  status: string;
  successorCount: number;
  entryBindsDecision: boolean;
  draftUnpublished: boolean;
};

describe("§9 explicit reached-owner return", () => {
  it("settles the unaccepted draft and returns from sign-off to an earlier reached owner", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-return-");
    const binary = createFakeOpenCode();
    const output = bunEval(returnScript(repository, state), providerEnvironment(binary, state)) as ReturnOutput;
    expect(output.recorded.tag).toBe("STAGE_DECISION_RECORDED");
    expect(output.recorded.owningStage).toBe("AWAITING_SIGNOFF");
    expect(output.recorded.decision).toEqual({
      tag: "RETURN", returnTo: "R2", reason: "reanalyze before sign-off",
    });
    expect(output.rejected).toBe("REJECTED");
    expect(output.rejectedProposal).toBe(true);
    expect(output.adoptedRef).toBe(null);
    expect(output.terminalUnchanged).toBe(true);
    expect({ stage: output.stage, status: output.status }).toEqual({ stage: "R2", status: "ACTIVE" });
    expect(output.successorCount).toBe(1);
    expect(output.entryBindsDecision).toBe(true);
    expect(output.draftUnpublished).toBe(true);
  });


  // API-T03 reuses the two committed fixtures above. One small script drives
  // two real sign-off Returns (R2 then R1 with identical bytes), a crash with
  // a committed-but-unadmitted entry, and its restart tick; it reports only
  // canonical persisted ids/bindings for the thin assertions below.
  type Successor = { runId: string; startedId: string; entryEventId: string; initialEntry: boolean };
  type ReturnFact = {
    decisionId: string; entryId: string; from: string; to: string; cause: string;
    causeDecisionId: string; previousEntryEventId: string | null;
    successors: Successor[]; terminalStatus: string; draftRejected: boolean;
  };
  type ApiT03Output = {
    returns: [ReturnFact, ReturnFact];
    crash: { entryId: string; previousEntryEventId: string | null; pendingBefore: string | null;
      wakeRunId: string | null; successors: Successor[]; repeatRunId: string | null };
    restart: { entryId: string; successors: Successor[]; runsBefore: number; runsAfter: number };
    chain: { headId: string | null; consumed: boolean[]; entryIds: string[];
      previousEntryEventIds: (string | null)[]; decisionCount: number; adoptedCount: number;
      syntheticInputCount: number };
    bytes: [string, string]; olderR1Id: string;
  };

  const apiT03Script = (repository: string, state: string): string => `
${seedSignoffScript(repository, state)}
const fs = await import("node:fs");
const path = await import("node:path");
const runHistory = await import("./src/daemon/run-history.ts");
const stage = await import("./src/daemon/stage.ts");
const stageAdmission = await import("./src/core/stage-admission.ts");
const all = () => runStore.listRuns(runtime, work).flatMap(r => runStore.listRunEvents(runtime, r.id));
const entries = () => all().filter(e => e.event.tag === "STAGE_ENTRY_RECORDED");
const firstAdmissions = id => all().filter(e => e.event.tag === "STAGE_STARTED" &&
  "entryEventId" in e.event && e.event.entryEventId === id && e.event.initialEntry === true)
  .map(e => ({ runId: e.runId, startedId: e.id, entryEventId: e.event.entryEventId, initialEntry: e.event.initialEntry }));
const terminal = runStore.listRuns(runtime, work).find(r => r.stage === "R3" && r.status === "COMPLETED");
const olderR1 = runStore.listRuns(runtime, work).find(r => r.stage === "R1" && r.status === "COMPLETED");
const bytes = () => fs.readFileSync(path.join(repositoryRoot, stagePaths.R1), "utf8");
const bytesBefore = bytes();
const drain = async () => {
  await Promise.allSettled([...runtime.stageTurnTasks.values()]);
  for (const r of runStore.listRuns(runtime, work))
    if (runtime.activeProviders.has(r.id) || runtime.activeProviderDrains.has(r.id))
      await runStore.stopActiveProvider(runtime, r.id);
};
const settle = async () => {
  await drain();
  for (const r of runStore.listRuns(runtime, work))
    if (r.status === "RUNNING" || r.status === "WAITING_FOR_INPUT")
      runStore.updateRun(runtime, r.id, { status: "CANCELLED", endedAt: rt.nowIsoDateTime() });
};
const signOffReturn = async to => {
  sql.updateWorkItemLifecycle(database, work, { stage: "AWAITING_SIGNOFF", status: "ACTIVE", outcome: null });
  const draft = runStore.appendRunEvent(runtime, terminal.id, {
    tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: stagePaths.R3, baseSha256: null, role: "R3",
    authorityLayer: null, unifiedDiff: "--- /dev/null\\n+++ b/r3\\n@@ -0,0 +1 @@\\n+# draft\\n",
    rationale: "api-t03", supersedesProposalEventId: null,
  });
  const decision = await coord.submitStageDecision(runtime, work, {
    expectedStage: "AWAITING_SIGNOFF", expectedRunId: terminal.id, expectedRunEventSequence: draft.sequence,
    decision: { tag: "RETURN", returnTo: to, reason: "api-t03 " + to },
  });
  await drain();
  return { decisionId: decision.id, draftId: draft.id };
};
const fact = (decisionId, draftId) => {
  const entry = entries().find(e => e.event.tag === "STAGE_ENTRY_RECORDED" &&
    e.event.cause.tag === "RETURN" && e.event.cause.decisionEventId === decisionId);
  if (entry === undefined) throw new TypeError("Return committed no entry");
  return { decisionId, entryId: entry.id, from: entry.event.from, to: entry.event.to,
    cause: entry.event.cause.tag, causeDecisionId: entry.event.cause.decisionEventId,
    previousEntryEventId: entry.event.previousEntryEventId, successors: firstAdmissions(entry.id),
    terminalStatus: runStore.getRun(runtime, terminal.id).status,
    draftRejected: all().some(e => e.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
      e.event.disposition === "REJECTED" && e.event.proposalEventId === draftId) };
};
const d1 = await signOffReturn("R2");
const first = fact(d1.decisionId, d1.draftId);
await settle();
const d2 = await signOffReturn("R1");
const second = fact(d2.decisionId, d2.draftId);
const bytesAfter = bytes();

await settle();
const crashDecision = runStore.appendRunEvent(runtime, terminal.id, {
  tag: "STAGE_DECISION_RECORDED", owningStage: "AWAITING_SIGNOFF",
  decision: { tag: "RETURN", returnTo: "R1", reason: "crash before admission" },
});
const crashEntry = runHistory.recordStageEntry(runtime, terminal, "AWAITING_SIGNOFF", "R1",
  { tag: "RETURN", decisionEventId: crashDecision.id });
sql.updateWorkItemLifecycle(database, work, { stage: "R1", status: "ACTIVE", outcome: null });
const pendingBefore = runHistory.pendingStageEntry(runtime, coord.getWorkItem(runtime, work))?.id ?? null;
const woken = await stage.wakePendingStageEntry(runtime, work);
await drain();
const crash = { entryId: crashEntry.id, previousEntryEventId: crashEntry.event.previousEntryEventId,
  pendingBefore, wakeRunId: woken?.id ?? null, successors: firstAdmissions(crashEntry.id),
  repeatRunId: (await stage.wakePendingStageEntry(runtime, work))?.id ?? null };

await settle();
const restartDecision = runStore.appendRunEvent(runtime, terminal.id, {
  tag: "STAGE_DECISION_RECORDED", owningStage: "AWAITING_SIGNOFF",
  decision: { tag: "RETURN", returnTo: "R1", reason: "restart before admission" },
});
const restartEntry = runHistory.recordStageEntry(runtime, terminal, "AWAITING_SIGNOFF", "R1",
  { tag: "RETURN", decisionEventId: restartDecision.id });
sql.updateWorkItemLifecycle(database, work, { stage: "R1", status: "ACTIVE", outcome: null });
const runsBefore = runStore.listRuns(runtime, work).length;
await coord.runCoordinatorTick(runtime, [repositoryRoot]);
await drain();
const restart = { entryId: restartEntry.id, successors: firstAdmissions(restartEntry.id),
  runsBefore, runsAfter: runStore.listRuns(runtime, work).length };

const item = coord.getWorkItem(runtime, work);
const own = runStore.listRuns(runtime, work);
const ownEvents = all();
const chain = { headId: stageAdmission.stageEntryHead(item, own, ownEvents)?.id ?? null,
  consumed: [first, second, crash, restart].map(v => stageAdmission.stageEntryIsConsumed(ownEvents, v.entryId)),
  entryIds: entries().map(e => e.id), previousEntryEventIds: entries().map(e => e.event.previousEntryEventId),
  decisionCount: ownEvents.filter(e => e.event.tag === "STAGE_DECISION_RECORDED").length,
  adoptedCount: ownEvents.filter(e => e.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && e.event.disposition === "ADOPTED").length,
  syntheticInputCount: ownEvents.filter(e => e.event.tag === "HUMAN_INPUT_RECEIVED").length };
console.log(JSON.stringify({ returns: [first, second], crash, restart, chain,
  bytes: [bytesBefore, bytesAfter], olderR1Id: olderR1.id }));
database.close();
`;

  it("API-T03 derives exactly one successor across promotion return and restart", () => {
    const repository = createRepository();
    const state = tempDir("order-api-t03-");
    const binary = createFakeOpenCode();
    const output = bunEval(apiT03Script(repository, state), providerEnvironment(binary, state)) as ApiT03Output;
    const variations = [
      { label: "return to R2", to: "R2", fact: output.returns[0] },
      { label: "return to older R1 with identical bytes", to: "R1", fact: output.returns[1] },
    ];
    for (const { label, to, fact } of variations) {
      expect(fact.cause, label).toBe("RETURN");
      expect(fact.from, label).toBe("AWAITING_SIGNOFF");
      expect(fact.to, label).toBe(to);
      expect(fact.causeDecisionId, label).toBe(fact.decisionId);
      expect(fact.successors.length, label).toBe(1);
      expect(fact.successors[0].entryEventId, label).toBe(fact.entryId);
      expect(fact.successors[0].initialEntry, label).toBe(true);
      expect(fact.terminalStatus, label).toBe("COMPLETED");
      expect(fact.draftRejected, label).toBe(true);
    }
    const [first, second] = output.returns;
    expect(second.previousEntryEventId).toBe(first.entryId);
    expect(second.entryId).not.toBe(first.entryId);
    expect(second.successors[0].runId).not.toBe(first.successors[0].runId);
    expect(second.successors[0].runId).not.toBe(output.olderR1Id);
    expect(output.bytes[0]).toBe(output.bytes[1]);

    expect(output.crash.previousEntryEventId).toBe(second.entryId);
    expect(output.crash.pendingBefore).toBe(output.crash.entryId);
    expect(output.crash.wakeRunId).toBe(output.crash.successors[0].runId);
    expect(output.crash.successors.length).toBe(1);
    expect(output.crash.successors[0].initialEntry).toBe(true);
    expect(output.crash.repeatRunId).toBeNull();
    expect(output.restart.entryId).not.toBe(output.crash.entryId);
    expect(output.restart.successors.length).toBe(1);
    expect(output.restart.runsAfter).toBe(output.restart.runsBefore + 1);

    expect(output.chain.headId).toBe(output.restart.entryId);
    expect(output.chain.consumed).toEqual([true, true, true, true]);
    expect(new Set(output.chain.entryIds).size).toBe(output.chain.entryIds.length);
    expect(output.chain.previousEntryEventIds.slice(1)).toEqual(output.chain.entryIds.slice(0, -1));
    expect(output.chain.previousEntryEventIds[0]).toBeNull();
    expect(output.chain.decisionCount).toBe(4);
    expect(output.chain.adoptedCount).toBe(0);
    expect(output.chain.syntheticInputCount).toBe(0);
  });
});
