import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { startStageRun, submitStageDecision } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem } from "../src/shell/sqlite.ts";

const fixtures: { root: string; runtime: CoordinatorRuntime; restore: () => void }[] = [];
let context = { entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
let interrupt = { entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
afterEach(async () => {
  context.release.resolve(); interrupt.release.resolve();
  for (const { root, runtime, restore } of fixtures.splice(0).reverse()) {
    try { await stopCoordinatorScheduler(runtime); }
    finally { restore(); runtime.database.close(); rmSync(root, { recursive: true, force: true }); }
  }
});

const fixture = async () => {
  context = { entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
  interrupt = { entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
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
    defaultModel: { providerID: "fixture", id: "fixture" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [],
  }] }) === null) throw new Error("fixture instruction CAS failed");
  let permissions: unknown[] = [], idle = 0, promptId = "", targetPath = "";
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
      case "GET /api/session/fixture-session/context": {
        context.entered.resolve(); await context.release.promise;
        const template = stageTemplateForSchema("change-v3", "R1")!;
        return Response.json({ data: [{ type: "user", id: promptId }, { type: "assistant", id: `reply-${idle}`, model: { providerID: "fixture", id: "fixture" }, content: [{ type: "text", text: JSON.stringify([
        { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath, baseSha256: sha256Text(template), content: template + "\nLate Research draft.\n", rationale: "Late Research draft", supersedesProposalEventId: null },
        { tag: "AGENT_MESSAGE_FINAL", text: "Late provider result", evidence: [] },
      ]) }] }] });
      }
      case "POST /api/session/fixture-session/interrupt": interrupt.entered.resolve(); await interrupt.release.promise; return new Response(null, { status: 204 });
      default: throw new Error(`Unexpected external request: ${method} ${path}`);
    }
  }, { preconnect: () => { throw new Error("Unexpected external preconnect"); } }));
  fixtures.push({ root, runtime, restore: () => network.mockRestore() });
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v3", title: "Input", concernIds: [] });
  targetPath = `docs/order/work-items/${item.id}/research.md`;
  await submitStageDecision(runtime, item.id, { expectedStage: "IDEA", expectedApprovalId: null, expectedDecisionSequence: 0, expectedSourceSha256: item.sourceSha256, expectedRunId: null, expectedRunEventSequence: 0, decision: { tag: "START_RESEARCH" } });
  const run = loadRunsForWorkItem(database, item.id)[0]!;
  return { runtime, run, item };
};

test("LC-R06 Cancel wins before late provider settlement", async () => {
  const { runtime, run, item } = await fixture(), database = runtime.database;
  await context.entered.promise;
  const cancellation = cancelRun(runtime, run.id);
  await interrupt.entered.promise;
  const cancelled = loadRun(database, run.id), before = loadRunEvents(database, run.id);
  expect(cancelled).toMatchObject({ status: "CANCELLED", providerSessionId: null });
  await expect(startStageRun(runtime, item.id, { mode: "INTERACTIVE", expectedTerminalRunId: run.id })).rejects.toThrow("WORKITEM_MUTATION_IN_PROGRESS");
  context.release.resolve(); interrupt.release.resolve();
  expect(await cancellation).toEqual(cancelled);
  await stopCoordinatorScheduler(runtime);
  expect(loadRun(database, run.id)).toEqual(cancelled);
  expect(loadRunsForWorkItem(database, item.id)).toEqual([cancelled]);
  expect(loadRunEvents(database, run.id).filter(({ event }) => ["ARTIFACT_PROPOSAL_CREATED", "STAGE_COMPLETED", "CONFORMANCE_PASSED"].includes(event.tag))).toEqual([]);
  expect(loadRunEvents(database, run.id).filter(({ event }) => event.tag === "STAGE_STARTED")).toEqual(before.filter(({ event }) => event.tag === "STAGE_STARTED"));
  expect(loadWorkItem(database, item.id)).toMatchObject({ stage: "R1", status: "ACTIVE", outcome: null });
}, 30_000);
