import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunEventSchema, RunSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { stageRunInteraction } from "../src/core/stage-admission.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { startStageRun, submitStageDecision, wakePendingStageEntry } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { initializeSchema, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeRun, storeRunEvent, updateWorkItemLifecycle } from "../src/shell/sqlite.ts";

const fixtures: { root: string; runtime: CoordinatorRuntime; restore: () => void }[] = [];
afterEach(async () => {
  for (const { root, runtime, restore } of fixtures.splice(0).reverse()) {
    try { await stopCoordinatorScheduler(runtime); }
    finally { restore(); runtime.database.close(); rmSync(root, { recursive: true, force: true }); }
  }
});

const fixture = async (mode: "BATCH" | "HOLD" | "LOCAL" | "PROVIDER", batch: readonly RunEventPayload[] = []) => {
  const root = mkdtempSync(join(tmpdir(), "order-native-input-")), project = join(root, "project"), state = join(root, "state"), sdkTmp = join(root, "sdk-tmp");
  mkdirSync(state, { mode: 0o700 }); mkdirSync(sdkTmp, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(project, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", project, "add", "."]).exitCode !== 0) throw new Error("fixture staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const database = new Database(":memory:"); initializeSchema(database);
  const config = writeOrderConfig(state, { version: 5, repositoryRoots: [project], projectReferences: [] });
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, config);
  const instructions = readAgentInstructionsState(state);
  if (writeAgentInstructionsExpected(state, instructions.sha256, { ...instructions.configuration, projectSettings: [{ projectId: "fixture", repositoryRoot: project,
    defaultModel: mode === "HOLD" ? null : { providerID: "fixture", id: "fixture" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [],
  }] }) === null) throw new Error("fixture instruction CAS failed");
  let permissions: unknown[] = [], idle = 0, promptId = "", session = 0, targetPath = "";
  const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init), path = new URL(request.url).pathname, method = request.method;
    switch (`${method} ${path.replace(/\/api\/session\/[^/]+/, "/api/session/:id")}`) {
      case "GET /api/info": return Response.json({ version: "2.4.4", pid: 1, urls: [], paths: { tmp: sdkTmp } });
      case "GET /api/integration": return Response.json({ data: [{ id: "opencode", name: "OpenCode" }] });
      case "GET /api/integration/opencode": return Response.json({ data: { id: "opencode", name: "OpenCode", methods: [], connections: [{ type: "credential", id: "fixture-account", label: "Fixture", method: "oauth" }] } });
      case "GET /api/plugin": return Response.json({ data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
      case "GET /api/model": return Response.json({ data: [{ id: "fixture", modelID: "fixture", providerID: "fixture", name: "Fixture", capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 }, cost: [], status: "active", enabled: true, limit: { context: 1024, output: 128 } }] });
      case "GET /api/skill": case "GET /api/mcp": return Response.json({ data: [] });
      case "GET /api/event": return new Response("", { headers: { "content-type": "text/event-stream" } });
      case "POST /api/session": session++; idle = 0; return Response.json({ data: { id: `fixture-session-${session}` } });
      case "POST /api/session/:id/model": return new Response(null, { status: 204 });
      case "PATCH /api/session/:id": permissions = (await request.json()).permissions; return new Response(null, { status: 204 });
      case "GET /api/session/:id": return Response.json({ data: { id: path.split("/")[3], model: { providerID: "fixture", id: mode === "LOCAL" && session > 1 ? "wrong-local-binding" : "fixture" }, permissions, time: { idle }, ...(idle > 0 ? { outcome: "succeeded" } : {}) } });
      case "POST /api/session/:id/prompt": promptId = (await request.json()).id; if (mode === "PROVIDER" && session > 1) return Response.json({ error: { type: "rate_limit_error", message: "Provider rate limited (429)" } }, { status: 429 }); idle++; return Response.json({ data: { id: promptId } });
      case "GET /api/session/:id/context": {
        if (mode === "PROVIDER" && session > 1) return Response.json({ data: [] });
        const lines = stageTemplateForSchema("change-v2", "R1")!.trimEnd().split("\n"), result = mode === "BATCH" ? batch : [
          { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath, baseSha256: null, unifiedDiff: `--- /dev/null\n+++ b/${targetPath}\n@@ -0,0 +1,${lines.length} @@\n${lines.map(line => `+${line}`).join("\n")}\n`, rationale: "Research ready", supersedesProposalEventId: null },
          { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } }, { tag: "AGENT_MESSAGE_FINAL", text: "Review Research", evidence: [] },
        ];
        return Response.json({ data: [{ type: "user", id: promptId }, { type: "assistant", id: `reply-${idle}`, model: { providerID: "fixture", id: "fixture" }, content: [{ type: "text", text: JSON.stringify(result) }] }] });
      }
      case "POST /api/session/:id/interrupt": return new Response(null, { status: 204 });
      default: throw new Error(`Unexpected external request: ${method} ${path}`);
    }
  }, { preconnect: () => { throw new Error("Unexpected external preconnect"); } }));
  fixtures.push({ root, runtime, restore: () => network.mockRestore() });
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v2", title: "Input", concernIds: [] });
  targetPath = `docs/order/work-items/${item.id}/research.md`;
  if (mode === "HOLD") {
    updateWorkItemLifecycle(database, item.id, { stage: "R1", status: "ACTIVE", outcome: null });
    const run = RunSchema.parse({ id: "run_00000000-0000-4000-8000-000000000001", workItemId: item.id, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "CANCELLED", attempt: 1, baselineCommit: Bun.spawnSync(["git", "-C", project, "rev-parse", "HEAD"]).stdout.toString().trim(), contextHash: `sha256:${"0".repeat(64)}`, providerSessionId: null, terminalClassification: null, startedAt: item.createdAt, endedAt: item.createdAt }); storeRun(database, run);
    storeRunEvent(database, RunEventSchema.parse({ id: "event_00000000-0000-4000-8000-000000000001", runId: run.id, sequence: 1, occurredAt: item.createdAt, event: { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: run.contextHash, entryEventId: "event_00000000-0000-4000-8000-000000000001", initialEntry: true } }));
    storeRunEvent(database, RunEventSchema.parse({ id: "event_00000000-0000-4000-8000-000000000002", runId: run.id, sequence: 2, occurredAt: item.createdAt, event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: "event_00000000-0000-4000-8000-000000000001", from: "R1", to: "R1", cause: { tag: "SOURCE_CHANGED", priorSourceSha256: run.contextHash, sourceSha256: item.sourceSha256, saveRequestEventId: null } } }));
    return { runtime, run, item, decision: null };
  }
  const run = await startStageRun(runtime, item.id, { mode: "INTERACTIVE" });
  if (mode === "BATCH") return { runtime, run, item, decision: null };
  const deadline = Date.now() + 5_000; while (stageRunInteraction(loadRun(database, run.id)!, loadRunEvents(database, run.id)).tag === "PROCESSING" && Date.now() < deadline) await Bun.sleep(5); await Bun.sleep(5);
  const events = loadRunEvents(database, run.id), proposal = events.find(value => value.event.tag === "ARTIFACT_PROPOSAL_CREATED")!, outcome = events.find(value => value.event.tag === "STAGE_OUTCOME_PROPOSED")!;
  const decision = await submitStageDecision(runtime, item.id, { expectedStage: "R1", expectedRunId: run.id, expectedRunEventSequence: events.length, decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: { tag: "PROPOSAL", proposalEventId: proposal.id } } });
  return { runtime, run: loadRunsForWorkItem(database, item.id).find(value => value.id !== run.id)!, item, decision };
};

const final: RunEventPayload = { tag: "AGENT_MESSAGE_FINAL", text: "Discuss the output", evidence: [] };
const question: RunEventPayload = { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which requirement?" };
const invalidBatches: readonly (readonly RunEventPayload[])[] = [
  [question, { tag: "STAGE_BLOCKED", reason: "Cannot continue", owningStage: "R1" }],
  [{ tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } }, { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: [] }],
  [final, final], [question, question],
  [{ tag: "HUMAN_INPUT_RECEIVED", requestEventId: null, text: "Provider cannot author a reply" }, final],
  [{ tag: "STAGE_CONTINUATION_RESUMED", holdEventId: "event_00000000-0000-4000-8000-000000000099" }, final],
  [{ tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R2", outcome: "ACCEPTED" } }, final],
  [{ tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath: "foreign.md", baseSha256: null, unifiedDiff: "--- /dev/null\n+++ b/foreign.md\n@@ -0,0 +1 @@\n+Foreign\n", rationale: "Foreign target", supersedesProposalEventId: null }, final],
];

test("LC-B02 stage result arrays reject competing controls atomically", async () => {
  for (const batch of invalidBatches) {
    const { runtime, run, item } = await fixture("BATCH", batch), database = runtime.database, deadline = Date.now() + 5_000;
    while (loadRun(database, run.id).status === "RUNNING" && Date.now() < deadline) await Bun.sleep(5);
    expect(loadRun(database, run.id).status).toBe("FAILED");
    expect(loadRunEvents(database, run.id).filter(({ event }) => ["ARTIFACT_PROPOSAL_CREATED", "STAGE_OUTCOME_PROPOSED", "STAGE_COMPLETED", "STAGE_BLOCKED", "HUMAN_INPUT_REQUESTED", "HUMAN_INPUT_RECEIVED", "AGENT_MESSAGE_FINAL", "STAGE_CONTINUATION_RESUMED"].includes(event.tag))).toEqual([]);
    expect(loadRunsForWorkItem(database, item.id)).toHaveLength(1);
    expect(loadWorkItem(database, item.id)).toEqual({ ...item, stage: "R1" });
    await stopCoordinatorScheduler(runtime);
  }
}, 45_000);

test("LC-B04 provider and local admission failure retain their actual boundary", async () => {
  for (const mode of ["HOLD", "LOCAL", "PROVIDER"] as const) {
    const { runtime, run, item, decision } = await fixture(mode), database = runtime.database;
    if (mode === "HOLD") {
      expect(await wakePendingStageEntry(runtime, item.id)).toBeNull();
      expect(loadRunsForWorkItem(database, item.id)).toEqual([run]);
      expect(loadRunEvents(database, run.id).at(-1)?.event).toMatchObject({ tag: "STAGE_CONTINUATION_HELD", operation: { tag: "ENTRY", entryEventId: "event_00000000-0000-4000-8000-000000000002" } });
    } else {
      const deadline = Date.now() + 5_000;
      while (loadRun(database, run.id).status === "RUNNING" && Date.now() < deadline) await Bun.sleep(5);
      const events = loadRunEvents(database, run.id), failed = events.find(({ event }) => event.tag === "PROVIDER_FAILED" || event.tag === "PRODUCTIVE_INVOCATION_FAILED");
      expect(loadRun(database, run.id)).toMatchObject({ status: "FAILED", terminalClassification: mode === "LOCAL" ? "PRECONDITION_FAILED" : "PROVIDER_FAILURE" });
      expect(failed?.event).toMatchObject(mode === "LOCAL" ? { tag: "PRODUCTIVE_INVOCATION_FAILED", classification: "PRECONDITION_FAILED" } : { tag: "PROVIDER_FAILED" });
      expect(events.find(({ event }) => event.tag === "STAGE_STARTED")?.event).toMatchObject({ acceptedDecisionEventId: decision!.id });
      const original = loadRunsForWorkItem(database, item.id).find(value => value.id !== run.id)!;
      expect(loadRunEvents(database, original.id).filter(({ event }) => event.tag === "STAGE_DECISION_RECORDED")).toEqual([decision!]);
      expect(loadRunEvents(database, original.id).filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED")).toHaveLength(1);
      expect(loadWorkItem(database, item.id)).toEqual({ ...item, stage: "R1" });
    }
    await stopCoordinatorScheduler(runtime);
  }
}, 30_000);
