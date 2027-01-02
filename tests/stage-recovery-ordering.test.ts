import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { selectProjectEffectiveMethod } from "../src/core/agent-instructions.ts";
import { RunEventSchema, RunSchema, type Run } from "../src/core/contracts.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { recordInstructionBinding, toProjectMethod } from "../src/daemon/instruction-binding.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { recoverStageContinuation, startStageRun } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeRun, storeRunEvent, storeWorkItemDecision, updateWorkItemLifecycle } from "../src/shell/sqlite.ts";

const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
let restoreFetch = () => {};
let providerTemp = "";
let barrier = { entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
let pendingStart: Promise<Run | null> | null = null;
afterEach(async () => {
  barrier.release.resolve();
  await pendingStart?.catch(() => undefined);
  try {
    for (const { root, runtime } of fixtures.splice(0)) {
      try {
        for (const item of runtime.database.query("SELECT id FROM workItems").all() as { id: string }[]) {
          for (const run of loadRunsForWorkItem(runtime.database, item.id)) {
            if ((run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT") && loadWorkItem(runtime.database, item.id).status === "ACTIVE") await cancelRun(runtime, run.id);
          }
        }
        await stopCoordinatorScheduler(runtime);
      } finally {
        runtime.database.close();
        rmSync(root, { recursive: true, force: true });
      }
    }
  } finally { restoreFetch(); }
});

// Mock only the external SDK HTTP boundary; the pinned native process still
// boots and drains in the shell's private HOME/XDG/database environment.
const externalFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = input instanceof Request ? input.method : (init?.method ?? "GET");
  if (method !== "GET") throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  switch (url.pathname) {
    case "/api/info": return Response.json({ version: "2.4.4", pid: 1, urls: [], paths: { tmp: providerTemp } });
    case "/api/integration": return Response.json({ data: [{ id: "opencode", name: "OpenCode" }] });
    case "/api/integration/opencode": return Response.json({ data: { id: "opencode", name: "OpenCode", methods: [],
      connections: [{ type: "credential", id: "fixture-account", label: "Fixture", method: "oauth" }] } });
    case "/api/plugin": return Response.json({ data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
    case "/api/model": barrier.entered.resolve(); await barrier.release.promise; return Response.json({ data: [{ id: "fixture", modelID: "fixture", providerID: "fixture", name: "Fixture",
      capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 },
      cost: [], status: "active", enabled: true, limit: { context: 1024, output: 128 } }] });
    default: throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  }
};

const fixture = async (retained = false) => {
  barrier = { entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() }; pendingStart = null;
  const root = mkdtempSync(join(tmpdir(), "order-native-start-")), project = join(root, "project"), state = join(root, "state");
  mkdirSync(state, { mode: 0o700 });
  providerTemp = join(root, "sdk-tmp"); mkdirSync(providerTemp, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(project, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", project, "add", "pontivus-order.toml"]).exitCode !== 0) throw new Error("fixture manifest staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const database = new Database(":memory:"); initializeSchema(database);
  const config = writeOrderConfig(state, { version: 5, repositoryRoots: [project], projectReferences: [] });
  const runtime = createCoordinatorRuntime(database, state, {
    PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode",
  }, config);
  fixtures.push({ root, runtime });
  const instructions = readAgentInstructionsState(state);
  if (writeAgentInstructionsExpected(state, instructions.sha256, { ...instructions.configuration, projectSettings: [{
    projectId: "fixture", repositoryRoot: project, defaultModel: { providerID: "fixture", id: "fixture" },
    assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [],
  }] }) === null) throw new Error("fixture Project instruction CAS failed");
  const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(externalFetch, { preconnect: () => { throw new Error("Unexpected external preconnect"); } }));
  restoreFetch = () => network.mockRestore();
  const created = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v3", title: "Start once", concernIds: [], body: { outcome: "Start once" } });
  updateWorkItemLifecycle(database, created.id, { stage: "R1", status: "ACTIVE", outcome: null });
  const item = loadWorkItem(database, created.id);
  const decisionId = "event_00000000-0000-4000-8000-000000000004";
  if (!retained) storeWorkItemDecision(database, { id: decisionId, workItemId: item.id, sequence: 1, occurredAt: item.createdAt, sourceRevisionId: item.sourceRevisionId,
    event: { tag: "STAGE_DECISION_RECORDED", owningStage: "IDEA", stageRunEntry: true, decision: { tag: "START_RESEARCH" } } });
  const run = retained ? RunSchema.parse({ id: "run_00000000-0000-4000-8000-000000000001", workItemId: item.id, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "RUNNING", attempt: 1, baselineCommit: Bun.spawnSync(["git", "-C", project, "rev-parse", "HEAD"]).stdout.toString().trim(), contextHash: `sha256:${"0".repeat(64)}`, providerSessionId: null, terminalClassification: null, startedAt: "2026-12-16T00:00:00.000Z", endedAt: null }) : null;
  if (run !== null) {
    storeRun(database, run);
    const startId = "event_00000000-0000-4000-8000-000000000001";
    storeRunEvent(database, RunEventSchema.parse({ id: startId, runId: run.id, sequence: 1, occurredAt: run.startedAt, event: { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: run.contextHash, entryEventId: startId, initialEntry: true } }));
    const current = readAgentInstructionsState(state), method = selectProjectEffectiveMethod({ config: current.configuration, kind: "CHANGE", stage: "R1", role: "STAGE", qa: false, projectId: "fixture", repositoryRoot: project, concernIds: [], sha256Text }).method;
    recordInstructionBinding(runtime, run, { workItemId: item.id, approvalId: null, executionTaskId: null, baselineCommit: run.baselineCommit, configurationSha256: current.sha256, projectId: "fixture", repositoryRoot: project, origin: "NEW_STAGE", methods: [toProjectMethod(method, item, [])] });
    storeRunEvent(database, RunEventSchema.parse({ id: "event_00000000-0000-4000-8000-000000000003", runId: run.id, sequence: 3, occurredAt: run.startedAt, event: { tag: "AGENT_MESSAGE_FINAL", text: "Retained settled dialogue", evidence: [] } }));
  }
  return { runtime, item, run, decisionId };
};

test("LC-R04 concurrent Start commits one entitled Run", async () => {
  const { runtime, item, decisionId } = await fixture();
  pendingStart = startStageRun(runtime, item.id, { mode: "INTERACTIVE" });
  await barrier.entered.promise;
  expect(loadRunsForWorkItem(runtime.database, item.id)).toEqual([]);
  expect(loadWorkItem(runtime.database, item.id)).toEqual(item);
  await expect(startStageRun(runtime, item.id, { mode: "INTERACTIVE" })).rejects.toThrow("WORKITEM_MUTATION_IN_PROGRESS");
  expect(loadRunsForWorkItem(runtime.database, item.id)).toEqual([]);
  barrier.release.resolve();
  const admitted = (await pendingStart)!;
  expect(admitted).toMatchObject({ workItemId: item.id, stage: "R1", status: "RUNNING", attempt: 1 });
  const starts = loadRunEvents(runtime.database, admitted.id).filter(({ event }) => event.tag === "STAGE_STARTED"), started = starts[0];
  expect(starts).toHaveLength(1);
  expect(started?.event).toMatchObject({ tag: "STAGE_STARTED", stage: "R1", initialEntry: true, humanDecisionId: decisionId });
  expect(loadRunsForWorkItem(runtime.database, item.id)).toEqual([loadRun(runtime.database, admitted.id)]);
  expect(loadWorkItem(runtime.database, item.id)).toMatchObject({ stage: "R1", status: "ACTIVE", outcome: null });
}, 30_000);

test("LC-R05 material drift during preparation refuses stale admission", async () => {
  const { runtime, item, run } = await fixture(true), database = runtime.database;
  const before = loadRunEvents(database, run!.id);
  pendingStart = recoverStageContinuation(runtime, item.id);
  await barrier.entered.promise;
  const source = join(item.repositoryRoot, "pontivus-order.toml");
  writeFileSync(source, readFileSync(source,"utf8").replace('projectId = "fixture"', 'projectId = "foreign"'));
  await expect(startStageRun(runtime, item.id, { mode: "INTERACTIVE" })).rejects.toThrow("WORKITEM_MUTATION_IN_PROGRESS");
  expect(loadRunsForWorkItem(database, item.id)).toEqual([run!]);
  barrier.release.resolve();
  expect(await pendingStart).toBeNull();
  expect(loadRunsForWorkItem(database, item.id)).toEqual([run!]);
  const after = loadRunEvents(database, run!.id);
  expect(after.slice(0, before.length)).toEqual([...before]);
  expect(after.slice(before.length)).toHaveLength(1);
  expect(after.at(-1)?.event).toMatchObject({ tag: "STAGE_CONTINUATION_HELD", operation: { tag: "LINKED", predecessorRunId: run!.id, predecessorEventId: before.at(-1)!.id } });
  expect(after.some(({ event }) => event.tag === "STAGE_CONTINUATION_RESUMED")).toBe(false);
  expect(loadWorkItem(database, item.id)).toEqual({ ...item, status: "BLOCKED" });
}, 30_000);
