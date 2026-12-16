import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { WorkItemSchema } from "../src/core/contracts.ts";
import { renderWorkItemSourceMarkdown } from "../src/core/work-item-source.ts";
import { reconcileSources } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRunsForWorkItem, loadWorkItem, storeWorkItem } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001";
const fixtures: { root: string; database: Database }[] = [];
afterEach(() => { for (const { root, database } of fixtures.splice(0)) { database.close(); rmSync(root, { recursive: true, force: true }); } });
const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "order-missing-source-")), repositoryRoot = join(root, "project");
  const database = new Database(":memory:"); initializeSchema(database); fixtures.push({ root, database });
  const init = Bun.spawnSync(["git", "init", "-q", repositoryRoot]);
  if (init.exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(repositoryRoot, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  const sourcePath = `docs/order/work-items/${workId}/work-request.md`, source = join(repositoryRoot, sourcePath);
  const markdown = renderWorkItemSourceMarkdown({ formatVersion: 1, id: workId, projectId: "fixture", concernIds: [], schemaId: "change-v2" }, "Isolated request");
  mkdirSync(dirname(source), { recursive: true }); writeFileSync(source, markdown);
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot, title: "Isolated request", origin: "CREATED", schemaId: "change-v2", sourcePath, sourceSha256: sha256Text(markdown), derivedFromWorkItemId: null, stage: "R1", status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: "2026-12-16T00:00:00.000Z" });
  storeWorkItem(database, item);
  const runtime = createCoordinatorRuntime(database, join(root, "state"), { PATH: process.env.PATH }, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] });
  unlinkSync(source);
  return { runtime, item, source };
};

test("LC-W05 missing source is diagnostic and cannot start a replacement", async () => {
  const { runtime, item, source } = fixture();
  const result = await reconcileSources(runtime);
  expect(result).toEqual({ registered: [], updated: [], unchanged: [], diagnostics: [{ projectId: "fixture", path: null, workItemId: workId, code: "MISSING_SOURCE", detail: `source is missing for WorkItem ${workId}` }] });
  expect(loadWorkItem(runtime.database, workId)).toEqual(item);
  expect(loadRunsForWorkItem(runtime.database, workId)).toEqual([]);
  expect(existsSync(source)).toBe(false);
});
