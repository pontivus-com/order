import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Run, RunEventId, RunEventPayload, WorkItem, WorkItemDecision } from "../src/core/contracts.ts";
import { ordinaryStageStartIsAdmitted } from "../src/core/stage-admission.ts";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { startStageRun, submitRunInput, submitStageDecision } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";

const fixtures: { root: string; runtime: CoordinatorRuntime; restore: () => void }[] = [];
afterEach(async () => {
  for (const { root, runtime, restore } of fixtures.splice(0).reverse()) {
    try { await stopCoordinatorScheduler(runtime); }
    finally { restore(); runtime.database.close(); rmSync(root, { recursive: true, force: true }); }
  }
});

type Fixture = { runtime: CoordinatorRuntime; item: WorkItem; decision: WorkItemDecision };
type Batch = readonly RunEventPayload[] | ((item: WorkItem, runtime: CoordinatorRuntime, turn: number) => readonly RunEventPayload[]);
function fixture(mode: "BATCH", batch?: Batch): Promise<Fixture & { run: Run }>;
function fixture(mode: "HOLD" | "LOCAL" | "PROVIDER", batch?: readonly RunEventPayload[]): Promise<Fixture>;
async function fixture(mode: "BATCH" | "HOLD" | "LOCAL" | "PROVIDER", batch: Batch = []) {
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
  let permissions: unknown[] = [], idle = 0, promptId = "", session = 0;
  let item: WorkItem;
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
      case "GET /api/session/:id": return Response.json({ data: { id: path.split("/")[3], model: { providerID: "fixture", id: mode === "LOCAL" ? "wrong-local-binding" : "fixture" }, permissions, time: { idle }, ...(idle > 0 ? { outcome: "succeeded" } : {}) } });
      case "POST /api/session/:id/prompt": promptId = (await request.json()).id; if (mode === "PROVIDER") return Response.json({ error: { type: "rate_limit_error", message: "Provider rate limited (429)" } }, { status: 429 }); idle++; return Response.json({ data: { id: promptId } });
      case "GET /api/session/:id/context": {
        if (mode === "PROVIDER") return Response.json({ data: [] });
        const result = mode === "BATCH" ? typeof batch === "function" ? batch(item, runtime, idle) : batch : [{ tag: "AGENT_MESSAGE_FINAL", text: "Optional assistance", evidence: [] }];
        return Response.json({ data: [{ type: "user", id: promptId }, { type: "assistant", id: `reply-${idle}`, model: { providerID: "fixture", id: "fixture" }, content: [{ type: "text", text: JSON.stringify(result) }] }] });
      }
      case "POST /api/session/:id/interrupt": return new Response(null, { status: 204 });
      default: throw new Error(`Unexpected external request: ${method} ${path}`);
    }
  }, { preconnect: () => { throw new Error("Unexpected external preconnect"); } }));
  fixtures.push({ root, runtime, restore: () => network.mockRestore() });
  item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v2", title: "Input", concernIds: [] });
  const decision = await submitStageDecision(runtime, item.id, { expectedStage: "IDEA", expectedApprovalId: null, expectedDecisionSequence: 0, expectedSourceSha256: item.sourceSha256, expectedRunId: null, expectedRunEventSequence: 0, decision: { tag: "START_RESEARCH" } });
  const run = loadRunsForWorkItem(runtime.database, item.id).at(-1);
  if (mode === "BATCH" && run === undefined) throw new TypeError("human Research entry did not start its Run");
  return mode === "BATCH" ? { runtime, item, decision, run: run! } : { runtime, item, decision };
}

const final: RunEventPayload = { tag: "AGENT_MESSAGE_FINAL", text: "Discuss the output", evidence: [] };
const question: RunEventPayload = { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which requirement?" };
const draft = (item: WorkItem, supersedesProposalEventId?: RunEventId | null): RunEventPayload => {
  const targetPath = `docs/order/work-items/${item.id}/research.md`;
  const template = stageTemplateForSchema("change-v2", "R1")!, lines = template.trimEnd().split("\n");
  return { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath, baseSha256: sha256Text(template),
    unifiedDiff: `--- a/${targetPath}\n+++ b/${targetPath}\n@@ -${lines.length} +${lines.length},2 @@\n ${lines.at(-1)}\n+Reviewed\n`,
    rationale: "Review Research", ...(supersedesProposalEventId === undefined ? {} : { supersedesProposalEventId }) };
};
const invalidBatches: readonly (readonly RunEventPayload[])[] = [
  [question, { tag: "STAGE_BLOCKED", reason: "Cannot continue", owningStage: "R1" }],
  [{ tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } }, { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: [] }],
  [final, final], [question, question],
  [{ tag: "HUMAN_INPUT_RECEIVED", requestEventId: null, text: "Provider cannot author a reply" }, final],
  [{ tag: "STAGE_CONTINUATION_RESUMED", holdEventId: "event_00000000-0000-4000-8000-000000000099" }, final],
  [{ tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R2", outcome: "ACCEPTED" } }, final],
  [{ tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath: "foreign.md", baseSha256: null, unifiedDiff: "--- /dev/null\n+++ b/foreign.md\n@@ -0,0 +1 @@\n+Foreign\n", rationale: "Foreign target", supersedesProposalEventId: null }, final],
];
const rejectBatch = async (batch: Batch) => {
  const { runtime, run, item } = await fixture("BATCH", batch), database = runtime.database, deadline = Date.now() + 5_000;
  while (loadRun(database, run.id).status === "RUNNING" && Date.now() < deadline) await Bun.sleep(5);
  expect(loadRun(database, run.id).status).toBe("FAILED");
  expect(loadRunEvents(database, run.id).filter(({ event }) => ["ARTIFACT_PROPOSAL_CREATED", "STAGE_OUTCOME_PROPOSED", "STAGE_COMPLETED", "STAGE_BLOCKED", "HUMAN_INPUT_REQUESTED", "HUMAN_INPUT_RECEIVED", "AGENT_MESSAGE_FINAL", "STAGE_CONTINUATION_RESUMED"].includes(event.tag))).toEqual([]);
  expect(loadRunsForWorkItem(database, item.id)).toHaveLength(1);
  expect(loadWorkItem(database, item.id)).toEqual({ ...item, stage: "R1" });
  await stopCoordinatorScheduler(runtime);
};

test("LC-B02 stage result arrays reject competing controls atomically", async () => {
  for (const batch of invalidBatches) await rejectBatch(batch);
  await rejectBatch(item => [draft(item), question]);
  const valid = await fixture("BATCH", (item, runtime, turn) => {
    const head = loadRunEvents(runtime.database, loadRunsForWorkItem(runtime.database, item.id).at(-1)!.id).findLast(({ event }) => event.tag === "ARTIFACT_PROPOSAL_CREATED");
    return [draft(item, turn === 1 ? null : head!.id), question];
  });
  const firstDeadline = Date.now() + 5_000;
  while (loadRun(valid.runtime.database, valid.run.id).status === "RUNNING" && Date.now() < firstDeadline) await Bun.sleep(5);
  const firstEvents = loadRunEvents(valid.runtime.database, valid.run.id);
  const first = firstEvents.find(({ event }) => event.tag === "ARTIFACT_PROPOSAL_CREATED"), request = firstEvents.find(({ event }) => event.tag === "HUMAN_INPUT_REQUESTED");
  expect(first?.event).toMatchObject({ supersedesProposalEventId: null });
  expect(loadRun(valid.runtime.database, valid.run.id).status).toBe("WAITING_FOR_INPUT");
  await submitRunInput(valid.runtime, valid.run.id, "Revise the draft", request!.id);
  const secondDeadline = Date.now() + 5_000;
  while (loadRunEvents(valid.runtime.database, valid.run.id).filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_CREATED").length < 2 && Date.now() < secondDeadline) await Bun.sleep(5);
  const proposals = loadRunEvents(valid.runtime.database, valid.run.id).filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_CREATED");
  expect(proposals).toHaveLength(2);
  expect(proposals[1]?.event).toMatchObject({ supersedesProposalEventId: first!.id });
}, 45_000);

test("LC-B04 provider and local admission failure retain their actual boundary", async () => {
  for (const mode of ["HOLD", "LOCAL", "PROVIDER"] as const) {
    const { runtime, item, decision } = await fixture(mode), database = runtime.database;
    if (mode === "HOLD") {
      await expect(startStageRun(runtime, item.id, { mode: "INTERACTIVE" })).rejects.toMatchObject({ orderCode: "PROJECT_MODEL_REQUIRED" });
      expect(loadRunsForWorkItem(database, item.id)).toEqual([]);
      expect(ordinaryStageStartIsAdmitted(loadWorkItem(database, item.id)!, [], [], [decision])).toBe(true);
    } else {
      const run = loadRunsForWorkItem(database, item.id).at(-1);
      if (run === undefined) throw new TypeError("human Research selection did not start its stage Run");
      const deadline = Date.now() + 5_000;
      while (loadRun(database, run.id).status === "RUNNING" && Date.now() < deadline) await Bun.sleep(5);
      const events = loadRunEvents(database, run.id), failed = events.find(({ event }) => event.tag === "PROVIDER_FAILED" || event.tag === "PRODUCTIVE_INVOCATION_FAILED");
      expect(loadRun(database, run.id)).toMatchObject({ status: "FAILED", terminalClassification: mode === "LOCAL" ? "PRECONDITION_FAILED" : "PROVIDER_FAILURE" });
      expect(failed?.event).toMatchObject(mode === "LOCAL" ? { tag: "PRODUCTIVE_INVOCATION_FAILED", classification: "PRECONDITION_FAILED" } : { tag: "PROVIDER_FAILED" });
      expect(events.find(({ event }) => event.tag === "STAGE_STARTED")?.event).toMatchObject({ humanDecisionId: decision.id });
      expect(events.filter(({ event }) => event.tag === "STAGE_DECISION_RECORDED" || event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED")).toEqual([]);
      expect(loadRunsForWorkItem(database, item.id)).toHaveLength(1);
    }
    expect(loadWorkItem(database, item.id)).toEqual({ ...item, stage: "R1" });
    expect(loadWorkItemDecisions(database, item.id)).toEqual([decision]);
    await stopCoordinatorScheduler(runtime);
  }
}, 30_000);
