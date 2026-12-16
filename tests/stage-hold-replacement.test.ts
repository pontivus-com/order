import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { selectProjectEffectiveMethod } from "../src/core/agent-instructions.ts";
import { RunEventSchema, RunSchema, WorkItemSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { renderWorkItemSourceMarkdown, stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { recordInstructionBinding, toProjectMethod } from "../src/daemon/instruction-binding.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { recoverStageContinuation, resumeStageContinuation, startStageRun, submitStageDecision } from "../src/daemon/stage.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRun, loadRunEvents, loadRunsForWorkItem, storeRun, storeRunEvent, storeWorkItem, updateStoredRun, updateWorkItemLifecycle } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001", runId = "run_00000000-0000-4000-8000-000000000001";
const time = "2026-12-16T00:00:00.000Z", hash = `sha256:${"0".repeat(64)}`;
const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
let restoreFetch = () => {};
afterEach(async () => {
  try {
    for (const { root, runtime } of fixtures.splice(0)) {
      try { await stopCoordinatorScheduler(runtime); }
      finally { runtime.database.close(); rmSync(root, { recursive: true, force: true }); }
    }
  } finally { restoreFetch(); }
});
const externalFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input)), method = input instanceof Request ? input.method : (init?.method ?? "GET");
  if (method !== "GET") throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  switch (url.pathname) {
    case "/api/info": return Response.json({ version: "2.4.4", pid: 1, urls: [], paths: { tmp: tmpdir() } });
    case "/api/integration": return Response.json({ data: [{ id: "opencode", name: "OpenCode" }] });
    case "/api/integration/opencode": return Response.json({ data: { id: "opencode", name: "OpenCode", methods: [], connections: [{ type: "credential", id: "fixture-account", label: "Fixture", method: "oauth" }] } });
    case "/api/plugin": return Response.json({ data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
    case "/api/model": return Response.json({ data: [{ id: "fixture", modelID: "fixture", providerID: "fixture", name: "Fixture", capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 }, cost: [], status: "active", enabled: true, limit: { context: 1024, output: 128 } }] });
    default: throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  }
};
const record = (runtime: CoordinatorRuntime, event: RunEventPayload) => {
  const sequence = loadRunEvents(runtime.database, runId).length + 1;
  const value = RunEventSchema.parse({ id: `event_00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`, runId, sequence, occurredAt: time, event });
  storeRunEvent(runtime.database, value); return value;
};
const fixture = async (mode: "OPEN" | "QUESTION" | "ENTRY" | "ACCEPT") => {
  const root = mkdtempSync(join(tmpdir(), "order-linked-hold-")), repositoryRoot = join(root, "project"), state = join(root, "state");
  mkdirSync(state, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", repositoryRoot]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(repositoryRoot, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "add", "pontivus-order.toml"]).exitCode !== 0) throw new Error("fixture manifest staging failed");
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", repositoryRoot, "rev-parse", "HEAD"]).stdout.toString().trim();
  const database = new Database(":memory:"); initializeSchema(database);
  const config = writeOrderConfig(state, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] });
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, config);
  fixtures.push({ root, runtime });
  const shipped = readAgentInstructionsState(state);
  const instructions = writeAgentInstructionsExpected(state, shipped.sha256, { ...shipped.configuration, projectSettings: [{
    projectId: "fixture", repositoryRoot, defaultModel: { providerID: "fixture", id: "fixture" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [],
  }] });
  if (instructions === null) throw new Error("fixture instruction CAS failed");
  const markdown = renderWorkItemSourceMarkdown({ formatVersion: 1, id: workId, projectId: "fixture", concernIds: [], schemaId: "change-v2" }, "Retained dialogue");
  const sourcePath = `docs/order/work-items/${workId}/work-request.md`; mkdirSync(dirname(join(repositoryRoot, sourcePath)), { recursive: true }); writeFileSync(join(repositoryRoot, sourcePath), markdown);
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot, title: "Retained dialogue", origin: "CREATED", schemaId: "change-v2", sourcePath, sourceSha256: sha256Text(markdown), derivedFromWorkItemId: null, stage: "R1", status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: time });
  const run = RunSchema.parse({ id: runId, workItemId: workId, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: mode === "QUESTION" ? "WAITING_FOR_INPUT" : "RUNNING", attempt: 1, baselineCommit, contextHash: hash, providerSessionId: "retained-session", terminalClassification: null, startedAt: time, endedAt: null });
  storeWorkItem(database, item); storeRun(database, run);
  record(runtime, { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: "event_00000000-0000-4000-8000-000000000001", initialEntry: true });
  const selected = selectProjectEffectiveMethod({ config: instructions.configuration, kind: "CHANGE", stage: "R1", role: "STAGE", qa: false, projectId: "fixture", repositoryRoot, concernIds: [], sha256Text });
  recordInstructionBinding(runtime, run, { workItemId: workId, approvalId: null, executionTaskId: null, baselineCommit, configurationSha256: instructions.sha256, projectId: "fixture", repositoryRoot, origin: "NEW_STAGE", methods: [toProjectMethod(selected.method, item, [])] });
  let consent: Parameters<typeof submitStageDecision>[2] | null = null;
  if (mode === "ENTRY") {
    updateStoredRun(database, { ...run, status: "CANCELLED", endedAt: time, providerSessionId: null });
    record(runtime, { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: "event_00000000-0000-4000-8000-000000000001", from: "R1", to: "R1", cause: { tag: "SOURCE_CHANGED", priorSourceSha256: hash, sourceSha256: item.sourceSha256, saveRequestEventId: null } });
  } else if (mode === "ACCEPT") {
    const targetPath = `docs/order/work-items/${workId}/research.md`, lines = stageTemplateForSchema("change-v2", "R1")!.trimEnd().split("\n");
    const proposal = record(runtime, { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath, baseSha256: null, unifiedDiff: `--- /dev/null\n+++ b/${targetPath}\n@@ -0,0 +1,${lines.length} @@\n${lines.map(line => `+${line}`).join("\n")}\n`, rationale: "Review Research", supersedesProposalEventId: null });
    const outcome = record(runtime, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } }); record(runtime, { tag: "AGENT_MESSAGE_FINAL", text: "Review Research", evidence: [] });
    consent = { expectedStage: "R1", expectedRunId: runId, expectedRunEventSequence: 5, decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: { tag: "PROPOSAL", proposalEventId: proposal.id } } };
  } else record(runtime, mode === "OPEN" ? { tag: "AGENT_MESSAGE_FINAL", text: "Discuss the retained requirement.", evidence: [] } : { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which requirement applies?" });
  const source = join(repositoryRoot, sourcePath); unlinkSync(source);
  restoreFetch(); const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(externalFetch, { preconnect: () => { throw new Error("Unexpected external preconnect"); } })); restoreFetch = () => network.mockRestore();
  if (consent !== null) await submitStageDecision(runtime, workId, consent);
  return { runtime, item, run: mode === "ENTRY" ? loadRun(database, runId)! : run, source, markdown };
};

test("LC-H05 linked preparation hold preserves dialogue and question", async () => {
  for (const mode of ["OPEN", "QUESTION"] as const) {
    const f = await fixture(mode), database = f.runtime.database, before = loadRunEvents(database, runId);
    expect(await recoverStageContinuation(f.runtime, workId)).toBeNull();
    const held = loadRunEvents(database, runId), hold = held.at(-1)!;
    expect(hold.event).toMatchObject({ tag: "STAGE_CONTINUATION_HELD", operation: { tag: "LINKED", predecessorRunId: runId, predecessorEventId: before.at(-1)!.id } });
    expect(held.slice(0, before.length)).toEqual([...before]);
    expect(loadRunsForWorkItem(database, workId)).toEqual([f.run]);
    writeFileSync(f.source, f.markdown);
    await resumeStageContinuation(f.runtime, workId);
    const after = loadRunEvents(database, runId), runs = loadRunsForWorkItem(database, workId);
    expect(after.slice(0, held.length)).toEqual([...held]);
    expect(after.slice(held.length).map(({ event }) => event)).toEqual([{ tag: "STAGE_CONTINUATION_RESUMED", holdEventId: hold.id }]);
    expect(loadRun(database, runId)).toMatchObject({ ...f.run, status: "CANCELLED", endedAt: expect.any(String), providerSessionId: null });
    expect(runs).toHaveLength(2);
    expect(loadRunEvents(database, runs.find((run) => run.id !== runId)!.id).find(({ event }) => event.tag === "STAGE_STARTED")?.event).toMatchObject({ continuedFromRunId: runId, initialEntry: false });
    await cancelRun(f.runtime, runs.find((run) => run.id !== runId)!.id); await stopCoordinatorScheduler(f.runtime);
  }
});

const expectedStart = {
  OPEN: { continuedFromRunId: runId, entryEventId: "event_00000000-0000-4000-8000-000000000001", initialEntry: false },
  ENTRY: { entryEventId: "event_00000000-0000-4000-8000-000000000003", initialEntry: true },
  ACCEPT: { continuedFromRunId: runId, entryEventId: "event_00000000-0000-4000-8000-000000000001", initialEntry: false },
} as const;
test("LC-H06 resumed crash retains the same entitled operation", async () => {
  for (const mode of ["OPEN", "ENTRY", "ACCEPT"] as const) for (const restored of [false, true]) {
    const f = await fixture(mode), database = f.runtime.database;
    await recoverStageContinuation(f.runtime, workId); const hold = loadRunEvents(database, runId).at(-1)!;
    expect(hold.event).toMatchObject({ tag: "STAGE_CONTINUATION_HELD", operation: { tag: { OPEN: "LINKED", ENTRY: "ENTRY", ACCEPT: "ACCEPT" }[mode] } });
    record(f.runtime, { tag: "STAGE_CONTINUATION_RESUMED", holdEventId: hold.id });
    updateWorkItemLifecycle(database, workId, { stage: "R1", status: "ACTIVE", outcome: null });
    const before = loadRunEvents(database, runId);
    await expect(startStageRun(f.runtime, workId, { mode: "INTERACTIVE" })).rejects.toThrow();
    if (restored) writeFileSync(f.source, f.markdown);
    const successor = await recoverStageContinuation(f.runtime, workId), after = loadRunEvents(database, runId);
    expect(after.slice(0, before.length)).toEqual([...before]); expect(after.filter(({ event }) => event.tag === "STAGE_DECISION_RECORDED")).toEqual(before.filter(({ event }) => event.tag === "STAGE_DECISION_RECORDED"));
    expect(after.filter(({ event }) => event.tag === "STAGE_CONTINUATION_RESUMED")).toHaveLength(1);
    if (restored) {
      expect(successor).toMatchObject({ workItemId: workId, stage: "R1", attempt: 2 });
      expect(loadRunEvents(database, successor!.id).find(({ event }) => event.tag === "STAGE_STARTED")?.event).toMatchObject({ ...expectedStart[mode], ...(hold.event.tag === "STAGE_CONTINUATION_HELD" && hold.event.operation.tag === "ACCEPT" ? { acceptedDecisionEventId: hold.event.operation.decisionEventId } : {}) });
    } else {
      expect(successor).toBeNull(); expect(loadRunsForWorkItem(database, workId)).toEqual([f.run]);
      expect(after.slice(before.length)).toHaveLength(1); expect(after.at(-1)?.event).toMatchObject({ tag: "STAGE_CONTINUATION_HELD", operation: hold.event.tag === "STAGE_CONTINUATION_HELD" ? hold.event.operation : null });
    }
    const stable = loadRunEvents(database, runId);
    expect(await recoverStageContinuation(f.runtime, workId)).toBeNull(); expect(loadRunEvents(database, runId)).toEqual(stable);
    await stopCoordinatorScheduler(f.runtime);
  }
}, 30_000);
