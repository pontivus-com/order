import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunEventSchema, RunSchema, WorkItemSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { activateSavedOpenCodeAccount } from "../src/daemon/opencode-account.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { initializeSchema, loadRun, loadRunEvents, loadWorkItem, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001";
const runId = "run_00000000-0000-4000-8000-000000000001";
const startId = "event_00000000-0000-4000-8000-000000000001";
const settledId = "event_00000000-0000-4000-8000-000000000002";
const holdId = "event_00000000-0000-4000-8000-000000000003";
const time = "2026-12-16T00:00:00.000Z";
const hash = `sha256:${"a".repeat(64)}`;
const resources: { root: string; database: Database }[] = [];
afterEach(() => {
  for (const { root, database } of resources.splice(0)) {
    database.close();
    rmSync(root, { recursive: true, force: true });
  }
});

const fixture = (status: "RUNNING" | "WAITING_FOR_INPUT", held: boolean) => {
  const root = mkdtempSync(join(tmpdir(), "order-account-exclusion-"));
  const database = new Database(":memory:");
  resources.push({ root, database });
  initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, root, {}, { version: 5, repositoryRoots: [root], projectReferences: [] });
  database.transaction(() => storeWorkItem(database, WorkItemSchema.parse({
    id: workId, projectId: "fixture", repositoryRoot: root, title: "Account exclusion", origin: "CREATED", schemaId: "change-v3",
    sourceRevisionId: "artifact_00000000-0000-4000-8000-000000000081", derivedFromWorkItemId: null,
    stage: "R1", status: held ? "BLOCKED" : "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: time,
  }), { formatVersion: 2, projectId: "fixture", schemaId: "change-v3", title: "Account exclusion", concernIds: [], body: { outcome: "Account exclusion" } }))();
  storeRun(database, RunSchema.parse({
    id: runId, workItemId: workId, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
    status, attempt: 1, baselineCommit: "a".repeat(40), contextHash: hash, providerSessionId: null, terminalClassification: null,
    startedAt: time, endedAt: null,
  }));
  const result: RunEventPayload = status === "WAITING_FOR_INPUT"
    ? { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Confirm the requirement." }
    : { tag: "AGENT_MESSAGE_FINAL", text: "The settled stage remains open.", evidence: [] };
  const events = [
    { id: startId, payload: { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: startId, initialEntry: true } },
    { id: settledId, payload: result },
    ...(held ? [{ id: holdId, payload: { tag: "STAGE_CONTINUATION_HELD", operation: { tag: "LINKED", predecessorRunId: runId, predecessorEventId: settledId }, classification: "PRECONDITION_FAILED", detail: "Successor prerequisite unavailable.", evidence: [] } }] : []),
  ];
  events.forEach(({ id, payload }, index) => storeRunEvent(database, RunEventSchema.parse({ id, runId, sequence: index + 1, occurredAt: time, event: payload })));
  return runtime;
};

const snapshot = (runtime: CoordinatorRuntime) => ({
  workItem: loadWorkItem(runtime.database, workId),
  run: loadRun(runtime.database, runId),
  events: loadRunEvents(runtime.database, runId),
  config: structuredClone(runtime.config),
  files: readdirSync(runtime.stateRoot, { recursive: true }),
});

// This case proves the persisted-Run fence before external account control.
// Saved READY target/current-account readback requires an isolated provider fixture;
// no account store, credential, network or productive configuration is fabricated here.
// In-memory SQLite verifies native persistence admission, not WAL capability checks.
test("LC-A01 account activation refuses every persisted active Run", async () => {
  for (const status of ["RUNNING", "WAITING_FOR_INPUT"] as const) for (const held of [false, true]) {
    const runtime = fixture(status, held);
    const before = snapshot(runtime);
    await expect(activateSavedOpenCodeAccount(runtime, "saved-target", { expectedActiveAccountId: null }))
      .rejects.toThrow("OpenCode account mutation is blocked: ACTIVE_RUN");
    expect(snapshot(runtime)).toEqual(before);
  }
});
