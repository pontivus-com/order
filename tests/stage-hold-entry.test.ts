import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { RunEventSchema, RunSchema, WorkItemSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { renderWorkItemSourceMarkdown } from "../src/core/work-item-source.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { wakePendingStageEntry } from "../src/daemon/stage.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001";
const runId = "run_00000000-0000-4000-8000-000000000001";
const startId = "event_00000000-0000-4000-8000-000000000001";
const entryId = "event_00000000-0000-4000-8000-000000000002";
const time = "2026-12-16T00:00:00.000Z", oldHash = `sha256:${"0".repeat(64)}`;
const fixtures: { root: string; database: Database }[] = [];
afterEach(() => { for (const { root, database } of fixtures.splice(0)) { database.close(); rmSync(root, { recursive: true, force: true }); } });

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "order-entry-hold-")), repositoryRoot = join(root, "project");
  const database = new Database(":memory:"); initializeSchema(database); fixtures.push({ root, database });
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
  const runtime = createCoordinatorRuntime(database, join(root, "state"), { PATH: process.env.PATH }, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] });
  unlinkSync(source);
  return { runtime, item, run };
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
