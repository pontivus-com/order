import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { RunEventSchema, RunSchema, WorkItemSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { renderWorkItemSourceMarkdown } from "../src/core/work-item-source.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { resumeStageContinuation, wakePendingStageEntry } from "../src/daemon/stage.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001";
const runId = "run_00000000-0000-4000-8000-000000000001";
const startId = "event_00000000-0000-4000-8000-000000000001";
const entryId = "event_00000000-0000-4000-8000-000000000002";
const time = "2026-12-16T00:00:00.000Z", oldHash = `sha256:${"0".repeat(64)}`;
const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
let restoreFetch = () => {};
afterEach(async () => {
  try {
    for (const { root, runtime } of fixtures.splice(0)) {
      try {
        for (const run of loadRunsForWorkItem(runtime.database, workId)) {
          if (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT") await cancelRun(runtime, run.id);
        }
        await stopCoordinatorScheduler(runtime);
      } finally { runtime.database.close(); rmSync(root, { recursive: true, force: true }); }
    }
  } finally { restoreFetch(); }
});
const externalFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = input instanceof Request ? input.method : (init?.method ?? "GET");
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

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "order-entry-hold-")), repositoryRoot = join(root, "project");
  const database = new Database(":memory:"); initializeSchema(database);
  const init = Bun.spawnSync(["git", "init", "-q", repositoryRoot]);
  if (init.exitCode !== 0) throw new Error("fixture Git initialization failed");
  const commit = Bun.spawnSync(["git", "-C", repositoryRoot, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--allow-empty", "-qm", "fixture"]);
  if (commit.exitCode !== 0) throw new Error("fixture Git baseline failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", repositoryRoot, "rev-parse", "HEAD"]).stdout.toString().trim();
  writeFileSync(join(repositoryRoot, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  const sourcePath = `docs/order/work-items/${workId}/work-request.md`, source = join(repositoryRoot, sourcePath);
  const markdown = renderWorkItemSourceMarkdown({ formatVersion: 1, id: workId, projectId: "fixture", concernIds: [], schemaId: "change-v2" }, "Isolated request");
  mkdirSync(dirname(source), { recursive: true }); writeFileSync(source, markdown);
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot, title: "Isolated request", origin: "CREATED", schemaId: "change-v2", sourcePath, sourceSha256: sha256Text(markdown), derivedFromWorkItemId: null, stage: "R1", status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: time });
  const run = RunSchema.parse({ id: runId, workItemId: workId, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "CANCELLED", attempt: 1, baselineCommit, contextHash: oldHash, providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: time });
  storeWorkItem(database, item); storeRun(database, run);
  const state = join(root, "state"); mkdirSync(state, { mode: 0o700 });
  const config = writeOrderConfig(state, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] });
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, config);
  fixtures.push({ root, runtime });
  const instructions = readAgentInstructionsState(state);
  if (writeAgentInstructionsExpected(state, instructions.sha256, { ...instructions.configuration, projectSettings: [{
    projectId: "fixture", repositoryRoot, defaultModel: { providerID: "fixture", id: "fixture" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [],
  }] }) === null) throw new Error("fixture Project instruction CAS failed");
  unlinkSync(source);
  return { runtime, item, run, source, markdown };
};
const record = (database: Database, id: string, sequence: number, event: RunEventPayload) => storeRunEvent(database, RunEventSchema.parse({ id, runId, sequence, occurredAt: time, event }));

test("LC-H01 entry preparation failure creates a hold without a Run", async () => {
  const { runtime, item, run } = fixture(), database = runtime.database;
  record(database, startId, 1, { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: oldHash, entryEventId: startId, initialEntry: true });
  record(database, entryId, 2, { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: startId, from: "R1", to: "R1", cause: { tag: "SOURCE_CHANGED", priorSourceSha256: oldHash, sourceSha256: item.sourceSha256, saveRequestEventId: null } });
  const before = loadRunEvents(database, runId);
  expect(await wakePendingStageEntry(runtime, workId)).toBeNull();
  expect(loadWorkItem(database, workId)).toEqual({ ...item, status: "BLOCKED" });
  expect(loadRunsForWorkItem(database, workId)).toEqual([run]);
  const after = loadRunEvents(database, runId);
  expect(after.slice(0, before.length)).toEqual([...before]);
  expect(after).toHaveLength(before.length + 1);
  expect(after.at(-1)?.event).toMatchObject({ tag: "STAGE_CONTINUATION_HELD", operation: { tag: "ENTRY", entryEventId: entryId }, classification: "PRECONDITION_FAILED", detail: `source is missing for WorkItem ${workId}` });
  expect(await wakePendingStageEntry(runtime, workId)).toBeNull();
  expect(loadRunEvents(database, runId)).toEqual(after);
  expect(loadRunsForWorkItem(database, workId)).toEqual([run]);
});

test("LC-H02 resolved entry Resume consumes only its hold", async () => {
  const { runtime, item, run, source, markdown } = fixture(), database = runtime.database;
  record(database, startId, 1, { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: oldHash, entryEventId: startId, initialEntry: true });
  record(database, entryId, 2, { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: startId, from: "R1", to: "R1", cause: { tag: "SOURCE_CHANGED", priorSourceSha256: oldHash, sourceSha256: item.sourceSha256, saveRequestEventId: null } });
  await wakePendingStageEntry(runtime, workId);
  const held = loadRunEvents(database, runId), hold = held.at(-1)!;
  await expect(resumeStageContinuation(runtime, workId)).rejects.toThrow(`source is missing for WorkItem ${workId}`);
  expect(loadRunEvents(database, runId)).toEqual(held);
  await expect(resumeStageContinuation(runtime, "work_00000000-0000-4000-8000-000000000002")).rejects.toThrow();
  expect(loadRunEvents(database, runId)).toEqual(held);
  writeFileSync(source, markdown);
  const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(externalFetch, { preconnect: () => { throw new Error("Unexpected external preconnect"); } }));
  restoreFetch = () => network.mockRestore();
  expect(await resumeStageContinuation(runtime, workId)).toMatchObject({ stage: "R1", status: "ACTIVE" });
  const after = loadRunEvents(database, runId), runs = loadRunsForWorkItem(database, workId);
  expect(after.slice(0, held.length)).toEqual([...held]);
  expect(after.slice(held.length).map(({ event }) => event)).toEqual([{ tag: "STAGE_CONTINUATION_RESUMED", holdEventId: hold.id }]);
  expect(runs).toHaveLength(2); expect(runs).toContainEqual(run);
  const successor = runs.find((value) => value.id !== runId)!;
  expect(loadRunEvents(database, successor.id).find(({ event }) => event.tag === "STAGE_STARTED")?.event).toMatchObject({ entryEventId: entryId, initialEntry: true });
  expect(await resumeStageContinuation(runtime, workId)).toBeNull();
  expect(loadRunsForWorkItem(database, workId).map(({ id }) => id)).toEqual(runs.map(({ id }) => id));
});
