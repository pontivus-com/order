import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunSchema, StageDecisionCommandSchema } from "../src/core/contracts.ts";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { currentFileArtifact } from "../src/daemon/authority.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { appendRunEvent } from "../src/daemon/run.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeRun, updateWorkItemLifecycle } from "../src/shell/sqlite.ts";

const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
afterEach(async () => { for (const { root, runtime } of fixtures.splice(0)) { try { await stopCoordinatorScheduler(runtime); } finally { runtime.database.close(); rmSync(root, { recursive: true, force: true }); } } });
const cases = [
  ["R1", "CONFIRMED", "research.md", "R2"], ["R2", "ACCEPTED", "requirements.md", "DESIGN"],
  ["DESIGN", "ACCEPTED", "solution-design.md", "PLAN"], ["PLAN", "ACCEPTED", "implementation-plan.md", "R3"],
  ["R3", "READY_FOR_SIGNOFF", "readiness-review.md", "AWAITING_SIGNOFF"],
] as const;
const fixture = async (stage: (typeof cases)[number][0], name: string) => {
  const root = mkdtempSync(join(tmpdir(), "order-human-approval-")), project = join(root, "project"), state = join(root, "state"); mkdirSync(state);
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(project, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", project, "add", "."]).exitCode !== 0) throw new Error("fixture staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const database = new Database(":memory:"); initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH }, { version: 5, repositoryRoots: [project], projectReferences: [] }); fixtures.push({ root, runtime });
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v2", title: "Human-authored package", concernIds: [] });
  updateWorkItemLifecycle(database, item.id, { stage, status: "ACTIVE", outcome: null });
  const targetPath = `docs/order/work-items/${item.id}/${name}`; writeFileSync(join(project, targetPath), stageTemplateForSchema("change-v2", stage)!);
  const artifact = await currentFileArtifact(runtime, item, targetPath, stage, null), baselineCommit = Bun.spawnSync(["git", "-C", project, "rev-parse", "HEAD"]).stdout.toString().trim();
  const run = RunSchema.parse({ id: "run_00000000-0000-4000-8000-000000000001", workItemId: item.id, executionTaskId: null, stage, mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "RUNNING", attempt: 1, baselineCommit, contextHash: `sha256:${"0".repeat(64)}`, providerSessionId: null, terminalClassification: null, startedAt: "2026-12-16T00:00:00.000Z", endedAt: null }); storeRun(database, run);
  appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage, mode: "INTERACTIVE", contextHash: run.contextHash });
  appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL", text: "Draft available; the human controls the phase.", evidence: [] });
  return { runtime, database, item, run, artifact };
};

test("LC-P05 Accept binds exact outcome target and receipt", async () => {
  for (const [stage, outcome, name, next] of cases) {
    const f = await fixture(stage, name), before = loadRunEvents(f.database, f.run.id);
    expect(before.some(({ event }) => event.tag === "STAGE_OUTCOME_PROPOSED")).toBe(false);
    const command = StageDecisionCommandSchema.parse({ expectedStage: stage, expectedRunId: f.run.id, expectedRunEventSequence: before.at(-1)!.sequence,
      decision: { tag: "ACCEPT", completion: { stage, outcome }, target: { tag: "ARTIFACT", artifactRefId: f.artifact.id } } });
    await expect(submitStageDecision(f.runtime, f.item.id, { ...command, expectedRunEventSequence: 0 })).rejects.toThrow();
    expect(loadRunEvents(f.database, f.run.id)).toEqual(before);
    const receipt = await submitStageDecision(f.runtime, f.item.id, command);
    expect(receipt.event).toMatchObject({ tag: "STAGE_DECISION_RECORDED", owningStage: stage });
    expect(loadWorkItem(f.database, f.item.id)).toMatchObject({ stage: next, status: "ACTIVE" });
    expect(loadRunsForWorkItem(f.database, f.item.id)).toHaveLength(1);
    expect(loadRunEvents(f.database, f.run.id).filter(({ event }) => event.tag === "STAGE_DECISION_RECORDED")).toEqual([receipt]);
    const settled = loadRunEvents(f.database, f.run.id);
    await expect(submitStageDecision(f.runtime, f.item.id, command)).rejects.toThrow();
    expect(loadRunEvents(f.database, f.run.id)).toEqual(settled);
  }
});
