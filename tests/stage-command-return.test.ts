import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ArtifactRefSchema, RunEventSchema, RunSchema, WorkItemSchema, type Run, type RunEventPayload } from "../src/core/contracts.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeArtifact, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const time = "2026-12-16T00:00:00.000Z", hash = `sha256:${"a".repeat(64)}`;
const fixtures: { root: string; database: Database }[] = [];
afterEach(() => { for (const { root, database } of fixtures.splice(0)) { database.close(); rmSync(root, { recursive: true, force: true }); } });
const event = (database: Database, run: Run, payload: RunEventPayload) => {
  const value = RunEventSchema.parse({ id: `event_${randomUUID()}`, runId: run.id,
    sequence: loadRunEvents(database, run.id).length + 1, occurredAt: time, event: payload });
  storeRunEvent(database, value);
  return value;
};
const fixture = (historical = false) => {
  const root = mkdtempSync(join(tmpdir(), "order-signoff-return-")), repositoryRoot = join(root, "project");
  const database = new Database(":memory:"); initializeSchema(database); fixtures.push({ root, database });
  const init = Bun.spawnSync(["git", "init", "-q", repositoryRoot]);
  if (init.exitCode !== 0) throw new Error("fixture Git initialization failed");
  const commit = Bun.spawnSync(["git", "-C", repositoryRoot, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--allow-empty", "-qm", "fixture"]);
  if (commit.exitCode !== 0) throw new Error("fixture Git baseline failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", repositoryRoot, "rev-parse", "HEAD"]).stdout.toString().trim();
  writeFileSync(join(repositoryRoot, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  const workItemId = `work_${randomUUID()}`;
  const item = WorkItemSchema.parse({ id: workItemId, projectId: "fixture", repositoryRoot, title: "Signoff Return", origin: "CREATED",
    schemaId: "change-v2", sourcePath: `docs/order/work-items/${workItemId}/work-request.md`, sourceSha256: hash, derivedFromWorkItemId: null,
    stage: "AWAITING_SIGNOFF", status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: time });
  const run = RunSchema.parse({ id: `run_${randomUUID()}`, workItemId, executionTaskId: null, stage: "R3", mode: "INTERACTIVE", role: "STAGE",
    triggerEventId: null, status: "COMPLETED", attempt: 1, baselineCommit, contextHash: hash, providerSessionId: null,
    terminalClassification: null, startedAt: time, endedAt: time });
  const plan = RunSchema.parse({ ...run, id: `run_${randomUUID()}`, stage: "PLAN" });
  const artifact = ArtifactRefSchema.parse({ id: `artifact_${randomUUID()}`, workItemId,
    repositoryPath: `docs/order/work-items/${workItemId}/readiness-review.md`, role: "R3", authorityLayer: null, sha256: hash, gitCommit: null });
  storeWorkItem(database, item); storeRun(database, plan); storeRun(database, run); storeArtifact(database, artifact);
  event(database, run, { tag: "STAGE_STARTED", stage: "R3", mode: "INTERACTIVE", contextHash: hash });
  event(database, run, { tag: "STAGE_COMPLETED", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" }, artifactRefIds: [artifact.id] });
  event(database, run, { tag: "CONFORMANCE_PASSED", stage: "R3", contextHash: hash, outputArtifactRefIds: [artifact.id], evidence: [] });
  if (historical) storeRun(database, RunSchema.parse({ ...run, id: `run_${randomUUID()}`, attempt: 2 }));
  const runtime = createCoordinatorRuntime(database, join(root, "state"), { PATH: process.env.PATH }, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] });
  return { runtime, database, item, run, plan };
};

test("LC-P07 signoff Return uses the terminal R3 owner", async () => {
  for (const variant of ["current", "wrong", "historical"] as const) {
    const { runtime, database, item, run, plan } = fixture(variant === "historical");
    const before = loadRunEvents(database, run.id), runs = loadRunsForWorkItem(database, item.id);
    const command = { expectedStage: "AWAITING_SIGNOFF", expectedRunId: variant === "wrong" ? plan.id : run.id,
      expectedRunEventSequence: variant === "wrong" ? 0 : 3, decision: { tag: "RETURN", returnTo: "PLAN", reason: "Revisit the reached Plan" } } as const;
    if (variant !== "current") {
      await expect(submitStageDecision(runtime, item.id, command)).rejects.toThrow(/exact terminal R3 Run|not admitted by the current owner/);
      expect(loadWorkItem(database, item.id)).toEqual(item);
      expect(loadRunEvents(database, run.id)).toEqual(before);
    } else {
      const returned = await submitStageDecision(runtime, item.id, command);
      expect(returned.event).toEqual({ tag: "STAGE_DECISION_RECORDED", owningStage: "AWAITING_SIGNOFF", decision: command.decision });
      expect(loadWorkItem(database, item.id)).toMatchObject({ stage: "PLAN", status: "BLOCKED" });
      const after = loadRunEvents(database, run.id);
      expect(after.slice(0, before.length)).toEqual([...before]);
      expect(after.at(-1)?.event).toMatchObject({ tag: "STAGE_CONTINUATION_HELD", operation: { tag: "ENTRY", entryEventId: after.at(-2)?.id } });
    }
    expect(loadRunsForWorkItem(database, item.id)).toEqual(runs);
  }
});
