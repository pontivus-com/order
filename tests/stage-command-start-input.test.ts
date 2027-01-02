import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { startStageRun, submitStageDecision } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { initializeSchema, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem } from "../src/shell/sqlite.ts";

const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
let restoreFetch = () => {};
let providerTemp = "";
afterEach(async () => {
  try {
    for (const { root, runtime } of fixtures.splice(0)) {
      try {
        for (const item of runtime.database.query("SELECT id FROM workItems").all() as { id: string }[]) {
          for (const run of loadRunsForWorkItem(runtime.database, item.id)) {
            if (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT") await cancelRun(runtime, run.id);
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
    case "/api/model": return Response.json({ data: [{ id: "fixture", modelID: "fixture", providerID: "fixture", name: "Fixture",
      capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 },
      cost: [], status: "active", enabled: true, limit: { context: 1024, output: 128 } }] });
    default: throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  }
};

const fixture = async () => {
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
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v3", title: "Start once", concernIds: [], body: { outcome: "Start once" } });
  return { runtime, item };
};

test("LC-P01 public Start consumes IDEA entry once", async () => {
  const { runtime, item } = await fixture();
  expect(item.stage).toBe("IDEA");
  const command = { expectedStage: "IDEA", expectedApprovalId: null, expectedDecisionSequence: 0, expectedSourceRevisionId: item.sourceRevisionId, expectedRunId: null, expectedRunEventSequence: 0, decision: { tag: "START_RESEARCH" } } as const;
  const receipt = await submitStageDecision(runtime, item.id, command);
  const admitted = loadRunsForWorkItem(runtime.database, item.id)[0]!;
  expect(admitted).toMatchObject({ workItemId: item.id, stage: "R1", status: "RUNNING", attempt: 1 });
  const before = loadRunEvents(runtime.database, admitted.id);
  const started = before.find(({ event }) => event.tag === "STAGE_STARTED");
  expect(started?.event).toMatchObject({ tag: "STAGE_STARTED", stage: "R1", initialEntry: true, humanDecisionId: receipt.id });
  const retained = loadRun(runtime.database, admitted.id);
  await expect(submitStageDecision(runtime, item.id, command)).rejects.toThrow();
  await expect(startStageRun(runtime, item.id, { mode: "INTERACTIVE" })).rejects.toThrow();
  expect(loadRunsForWorkItem(runtime.database, item.id)).toEqual([retained]);
  expect(loadRunEvents(runtime.database, admitted.id).filter(({ event }) => event.tag === "STAGE_STARTED")).toEqual([expect.objectContaining({ id: started?.id })]);
  expect(loadWorkItem(runtime.database, item.id)).toMatchObject({ stage: "R1", status: "ACTIVE", outcome: null });
}, 30_000);
