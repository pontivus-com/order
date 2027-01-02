import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HumanInputCategory } from "../src/core/contracts.ts";
import { stageRunInteraction } from "../src/core/stage-admission.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { submitRunInput, submitStageDecision } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { initializeSchema, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";

const fixtures: { root: string; runtime: CoordinatorRuntime; restore: () => void }[] = [];
afterEach(async () => {
  for (const { root, runtime, restore } of fixtures.splice(0).reverse()) {
    try { await stopCoordinatorScheduler(runtime); }
    finally { restore(); runtime.database.close(); rmSync(root, { recursive: true, force: true }); }
  }
});

const fixture = async (category: HumanInputCategory | null) => {
  const root = mkdtempSync(join(tmpdir(), "order-native-input-")), project = join(root, "project"), state = join(root, "state"), sdkTmp = join(root, "sdk-tmp");
  mkdirSync(state, { mode: 0o700 }); mkdirSync(sdkTmp, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(project, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", project, "add", "."]).exitCode !== 0) throw new Error("fixture staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const database = new Database(":memory:"); initializeSchema(database);
  const config = writeOrderConfig(state, { version: 5, repositoryRoots: [project], projectReferences: [] });
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: process.env.PONTIVUS_ORDER_OPENCODE_BIN ?? "/home/vagrant/.opencode/bin/opencode" }, config);
  const instructions = readAgentInstructionsState(state);
  if (writeAgentInstructionsExpected(state, instructions.sha256, { ...instructions.configuration, projectSettings: [{ projectId: "fixture", repositoryRoot: project,
    defaultModel: { providerID: "fixture", id: "fixture" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [],
  }] }) === null) throw new Error("fixture instruction CAS failed");
  let permissions: unknown[] = [], idle = 0, promptId = "";
  const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init), path = new URL(request.url).pathname, method = request.method;
    switch (`${method} ${path}`) {
      case "GET /api/info": return Response.json({ version: "2.4.4", pid: 1, urls: [], paths: { tmp: sdkTmp } });
      case "GET /api/integration": return Response.json({ data: [{ id: "opencode", name: "OpenCode" }] });
      case "GET /api/integration/opencode": return Response.json({ data: { id: "opencode", name: "OpenCode", methods: [], connections: [{ type: "credential", id: "fixture-account", label: "Fixture", method: "oauth" }] } });
      case "GET /api/plugin": return Response.json({ data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
      case "GET /api/model": return Response.json({ data: [{ id: "fixture", modelID: "fixture", providerID: "fixture", name: "Fixture", capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 }, cost: [], status: "active", enabled: true, limit: { context: 1024, output: 128 } }] });
      case "GET /api/skill": case "GET /api/mcp": return Response.json({ data: [] });
      case "GET /api/event": return new Response("", { headers: { "content-type": "text/event-stream" } });
      case "POST /api/session": return Response.json({ data: { id: "fixture-session" } });
      case "POST /api/session/fixture-session/model": return new Response(null, { status: 204 });
      case "PATCH /api/session/fixture-session": permissions = (await request.json()).permissions; return new Response(null, { status: 204 });
      case "GET /api/session/fixture-session": return Response.json({ data: { id: "fixture-session", model: { providerID: "fixture", id: "fixture" }, permissions, time: { idle }, ...(idle > 0 ? { outcome: "succeeded" } : {}) } });
      case "POST /api/session/fixture-session/prompt": promptId = (await request.json()).id; idle++; return Response.json({ data: { id: promptId } });
      case "GET /api/session/fixture-session/context": return Response.json({ data: [{ type: "user", id: promptId }, { type: "assistant", id: `reply-${idle}`, model: { providerID: "fixture", id: "fixture" }, content: [{ type: "text", text: JSON.stringify([
        ...(idle === 1 && category !== null ? [{ tag: "HUMAN_INPUT_REQUESTED", category, question: "Supply the requested fact" }] : []),
        { tag: "AGENT_MESSAGE_FINAL", text: "Ready for input", evidence: [] },
      ]) }] }] });
      case "POST /api/session/fixture-session/interrupt": return new Response(null, { status: 204 });
      default: throw new Error(`Unexpected external request: ${method} ${path}`);
    }
  }, { preconnect: () => { throw new Error("Unexpected external preconnect"); } }));
  fixtures.push({ root, runtime, restore: () => network.mockRestore() });
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v3", title: "Input", concernIds: [], body: { outcome: "Input" } });
  await submitStageDecision(runtime, item.id, { expectedStage: "IDEA", expectedApprovalId: null, expectedDecisionSequence: 0, expectedSourceRevisionId: item.sourceRevisionId, expectedRunId: null, expectedRunEventSequence: 0, decision: { tag: "START_RESEARCH" } });
  const run = loadRunsForWorkItem(database, item.id).at(-1);
  if (run === undefined) throw new TypeError("human Research selection did not start its stage Run");
  return { runtime, run };
};

test("LC-P04 input binds OPEN or the exact required question", async () => {
  for (const category of [null, "INFORMATION"] as const) {
    const { runtime, run } = await fixture(category), database = runtime.database;
    await expect(submitRunInput(runtime, run.id, "Too soon", null)).rejects.toThrow();
    const deadline = Date.now() + 5_000;
    while (stageRunInteraction(loadRun(database, run.id)!, loadRunEvents(database, run.id)).tag === "PROCESSING" && Date.now() < deadline) await Bun.sleep(5);
    await Bun.sleep(5); const before = loadRunEvents(database, run.id), question = before.find(value => value.event.tag === "HUMAN_INPUT_REQUESTED");
    expect(stageRunInteraction(loadRun(database, run.id)!, before).tag).toBe(category === null ? "OPEN" : "REQUIRED_INPUT");
    await expect(submitRunInput(runtime, run.id, "Wrong question", "event_00000000-0000-4000-8000-000000000099")).rejects.toThrow();
    if (question) await expect(submitRunInput(runtime, run.id, "Missing question", null)).rejects.toThrow();
    expect(loadRunEvents(database, run.id)).toEqual(before);
    const owner = loadWorkItem(database, run.workItemId), decisions = loadWorkItemDecisions(database, run.workItemId), received = await submitRunInput(runtime, run.id, "Approve and go to the next phase", question?.id ?? null);
    expect(received.event).toEqual({ tag: "HUMAN_INPUT_RECEIVED", requestEventId: question?.id ?? null, text: "Approve and go to the next phase" });
    const answerDeadline = Date.now() + 5_000;
    while (stageRunInteraction(loadRun(database, run.id)!, loadRunEvents(database, run.id)).tag === "PROCESSING" && Date.now() < answerDeadline) await Bun.sleep(5);
    await Bun.sleep(5); expect(stageRunInteraction(loadRun(database, run.id)!, loadRunEvents(database, run.id))).toEqual({ tag: "OPEN" });
    expect(loadWorkItem(database, run.workItemId)).toEqual(owner); expect(loadRunsForWorkItem(database, run.workItemId)).toHaveLength(1); expect(loadWorkItemDecisions(database, run.workItemId)).toEqual(decisions);
    expect(loadRunEvents(database, run.id).filter(({ event }) => ["STAGE_DECISION_RECORDED", "STAGE_ENTRY_RECORDED", "STAGE_COMPLETED", "STAGE_BLOCKED"].includes(event.tag))).toEqual([]);
    if (question) await expect(submitRunInput(runtime, run.id, "Duplicate answer", question.id)).rejects.toThrow();
    await cancelRun(runtime, run.id);
    await expect(submitRunInput(runtime, run.id, "Closed", null)).rejects.toThrow();
    await stopCoordinatorScheduler(runtime);
  }
}, 20_000);
