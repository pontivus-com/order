import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunEventSchema, RunSchema, StageDecisionCommandSchema, WorkItemDecisionSchema, type WorkItem, type WorkItemDecision } from "../src/core/contracts.ts";
import { ordinaryStageStartIsAdmitted } from "../src/core/stage-admission.ts";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { currentFileArtifact } from "../src/daemon/authority.ts";
import { createHumanStageDocument } from "../src/daemon/artifact-commands.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions, storeRun, storeRunEvent, storeWorkItemDecision, updateWorkItemLifecycle } from "../src/shell/sqlite.ts";

const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
afterEach(async () => { for (const { root, runtime } of fixtures.splice(0)) { try { await stopCoordinatorScheduler(runtime); } finally { runtime.database.close(); rmSync(root, { recursive: true, force: true }); } } });
const cases = [
  ["R1", "CONFIRMED", "research.md", "R2"], ["R2", "ACCEPTED", "requirements.md", "DESIGN"],
  ["DESIGN", "ACCEPTED", "solution-design.md", "PLAN"], ["PLAN", "ACCEPTED", "implementation-plan.md", "R3"],
  ["R3", "READY_FOR_SIGNOFF", "readiness-review.md", "AWAITING_SIGNOFF"],
] as const;
const seedAcceptedR3Upstream = async (runtime: CoordinatorRuntime, item: WorkItem) => {
  const stages = [["R1", "research.md", "CONFIRMED"], ["R2", "requirements.md", "ACCEPTED"], ["DESIGN", "solution-design.md", "ACCEPTED"], ["PLAN", "implementation-plan.md", "ACCEPTED"]] as const;
  for (const [stage, name, outcome] of stages) {
    const path = `docs/order/work-items/${item.id}/${name}`, template = stageTemplateForSchema("change-v3", stage)!;
    const content = stage === "R2" ? template.replace("|  |  |  |", "| Reviewed requirement | REFERENCE | FR-01 |") : stage === "PLAN" ? template + "\n```order-tasks\n{\"version\":1,\"tasks\":[]}\n```\n" : template;
    writeFileSync(join(item.repositoryRoot, path), content);
    const artifact = await currentFileArtifact(runtime, item, path, stage, null);
    storeWorkItemDecision(runtime.database, WorkItemDecisionSchema.parse({ id: `event_${randomUUID()}`, workItemId: item.id, sequence: loadWorkItemDecisions(runtime.database, item.id).length + 1, occurredAt: item.createdAt, sourceSha256: item.sourceSha256,
      event: { tag: "STAGE_DECISION_RECORDED", owningStage: stage, stageRunEntry: true, decision: { tag: "ACCEPT", completion: { stage, outcome }, target: { tag: "ARTIFACT", artifactRefId: artifact.id } } } }));
  }
};

const fixture = async (stage: (typeof cases)[number][0], name: string, r2Row = "| Reviewed requirement | REFERENCE | FR-01 |") => {
  const root = mkdtempSync(join(tmpdir(), "order-human-approval-")), project = join(root, "project"), state = join(root, "state"); mkdirSync(state);
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  if (stage === "R2" || stage === "R3") { mkdirSync(join(project, "docs"), { recursive: true }); writeFileSync(join(project, "docs/functional.md"), "# FR-01\nReviewed R2 functional requirement.\n"); }
  writeFileSync(join(project, "pontivus-order.toml"), `version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = ${stage === "R2" || stage === "R3" ? '["docs/functional.md"]' : "[]"}\np4 = []\np5 = []\np6 = []\n[refs]\n${stage === "R2" || stage === "R3" ? 'FR-01 = "docs/functional.md"\n' : ""}`);
  if (Bun.spawnSync(["git", "-C", project, "add", "."]).exitCode !== 0) throw new Error("fixture staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const database = new Database(":memory:"); initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH }, { version: 5, repositoryRoots: [project], projectReferences: [] }); fixtures.push({ root, runtime });
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v3", title: "Human-authored package", concernIds: [] });
  updateWorkItemLifecycle(database, item.id, { stage, status: "ACTIVE", outcome: null });
  if (stage === "R3") await seedAcceptedR3Upstream(runtime, item);
  const targetPath = `docs/order/work-items/${item.id}/${name}`;
  const template = stageTemplateForSchema("change-v3", stage)!;
  writeFileSync(join(project, targetPath), stage === "R2" ? template.replace("|  |  |  |", r2Row) : stage === "R3" ? template.replace(/^## (.+)$/gm, (line, title) => line + "\n\n" + (title === "Findings" ? "No current findings. You can continue the conversation." : "Verified.")) : template);
  const artifact = await currentFileArtifact(runtime, item, targetPath, stage, null);
  const baselineCommit = Bun.spawnSync(["git", "-C", project, "rev-parse", "HEAD"]).stdout.toString().trim();
  const run = RunSchema.parse({ id: `run_${randomUUID()}`, workItemId: item.id, executionTaskId: null, stage, mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
    status: "RUNNING", attempt: 1, baselineCommit, contextHash: item.sourceSha256, providerSessionId: null, terminalClassification: null, startedAt: item.createdAt, endedAt: null });
  storeRun(database, run);
  storeRunEvent(database, RunEventSchema.parse({ id: `event_${randomUUID()}`, runId: run.id, sequence: 1, occurredAt: item.createdAt,
    event: { tag: "STAGE_STARTED", stage, mode: "INTERACTIVE", contextHash: run.contextHash,
      ...(stage === "R3" ? { humanDecisionId: loadWorkItemDecisions(database, item.id).at(-1)!.id, entryEventId: null, initialEntry: true } : {}) } }));
  return { runtime, database, item, artifact, run };
};

test("LC-P05 Accept binds exact outcome target and receipt", async () => {
  for (const [stage, outcome, name, next] of cases) {
    const f = await fixture(stage, name), previous = loadWorkItemDecisions(f.database, f.item.id);
    expect(loadRunsForWorkItem(f.database, f.item.id)).toEqual([f.run]);
    const command = StageDecisionCommandSchema.parse({ expectedStage: stage, expectedApprovalId: null, expectedDecisionSequence: previous.length,
      expectedSourceSha256: f.item.sourceSha256, expectedRunId: f.run.id, expectedRunEventSequence: 1,
      decision: { tag: "ACCEPT", completion: { stage, outcome }, target: { tag: "ARTIFACT", artifactRefId: f.artifact.id } } });
    await expect(submitStageDecision(f.runtime, f.item.id, { ...command, expectedDecisionSequence: previous.length + 1 })).rejects.toThrow();
    expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual(previous);
    const receipt = await submitStageDecision(f.runtime, f.item.id, command);
    expect(receipt.event).toMatchObject({ tag: "STAGE_DECISION_RECORDED", owningStage: stage });
    expect(loadWorkItem(f.database, f.item.id)).toMatchObject({ stage: next, status: "ACTIVE" });
    expect(loadRunsForWorkItem(f.database, f.item.id)).toContainEqual(expect.objectContaining({ id: f.run.id, status: "COMPLETED" }));
    expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual([...previous, receipt]);
    expect(receipt.event.tag === "STAGE_DECISION_RECORDED" && receipt.event.stageRunEntry === true).toBe(stage !== "R3");
    expect(ordinaryStageStartIsAdmitted(loadWorkItem(f.database, f.item.id)!, loadRunsForWorkItem(f.database, f.item.id), loadRunEvents(f.database, f.run.id), [...previous, receipt])).toBe(stage !== "R3");
    await expect(submitStageDecision(f.runtime, f.item.id, command)).rejects.toThrow();
    expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual([...previous, receipt]);
  }
});


test("R2-ACCEPT-EFFECTS refuses invalid PROPOSAL postimage despite valid ARTIFACT base", async () => {
  const f = await fixture("R2", "requirements.md");
  const targetPath = f.artifact.repositoryPath;
  const original = readFileSync(join(f.item.repositoryRoot, targetPath), "utf8");
  const rejected = original.replace("| Reviewed requirement | REFERENCE | FR-01 |", "| Reviewed requirement | REFERENCE | UNDECLARED |");
  const proposal = RunEventSchema.parse({ id: "event_" + randomUUID(), runId: f.run.id, sequence: 2, occurredAt: f.item.createdAt,
    event: { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R2", authorityLayer: null,
      targetPath, baseSha256: f.artifact.sha256, content: rejected, rationale: "Review updated requirements", supersedesProposalEventId: null } });
  storeRunEvent(f.database, proposal);
  const command = StageDecisionCommandSchema.parse({
    expectedStage: "R2", expectedApprovalId: null, expectedDecisionSequence: 0,
    expectedSourceSha256: f.item.sourceSha256, expectedRunId: f.run.id, expectedRunEventSequence: 2,
    decision: { tag: "ACCEPT", completion: { stage: "R2", outcome: "ACCEPTED" },
      target: { tag: "PROPOSAL", proposalEventId: proposal.id } },
  });
  await expect(submitStageDecision(f.runtime, f.item.id, command)).rejects.toMatchObject({ orderCode: "STAGE_AUTHORITY_PRECONDITION" });
  expect(loadWorkItem(f.database, f.item.id)).toMatchObject({ stage: "R2", status: "ACTIVE" });
  expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual([]);
  expect(readFileSync(join(f.item.repositoryRoot, targetPath), "utf8")).toBe(original);
  expect(loadRunEvents(f.database, f.run.id).map(x => x.event.tag)).toEqual(["STAGE_STARTED", "ARTIFACT_PROPOSAL_CREATED"]);
});

test("R2-ACCEPT-EFFECTS invalid reviewed artifact refuses before human receipt", async () => {
  const f = await fixture("R2", "requirements.md", "| Reviewed requirement | REFERENCE | NOT-P3 |");
  const before = loadWorkItem(f.database, f.item.id), history = loadRunEvents(f.database, f.run.id);
  const command = StageDecisionCommandSchema.parse({
    expectedStage: "R2", expectedApprovalId: null, expectedDecisionSequence: 0,
    expectedSourceSha256: f.item.sourceSha256, expectedRunId: f.run.id, expectedRunEventSequence: 1,
    decision: { tag: "ACCEPT", completion: { stage: "R2", outcome: "ACCEPTED" },
      target: { tag: "ARTIFACT", artifactRefId: f.artifact.id } },
  });
  await expect(submitStageDecision(f.runtime, f.item.id, command)).rejects.toMatchObject({
    orderCode: "STAGE_AUTHORITY_PRECONDITION",
  });
  expect(loadWorkItem(f.database, f.item.id)).toEqual(before);
  expect(loadRunEvents(f.database, f.run.id)).toEqual(history);
  expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual([]);
});


test("R2-ACCEPT-EFFECTS preserves committed receipt and explicit draft recovery after postcommit failure", async () => {
  const f = await fixture("R2", "requirements.md");
  const destination = join(f.item.repositoryRoot, "docs/order/work-items", f.item.id, "solution-design.md");
  mkdirSync(destination);
  const command = StageDecisionCommandSchema.parse({
    expectedStage: "R2", expectedApprovalId: null, expectedDecisionSequence: 0,
    expectedSourceSha256: f.item.sourceSha256, expectedRunId: f.run.id, expectedRunEventSequence: 1,
    decision: { tag: "ACCEPT", completion: { stage: "R2", outcome: "ACCEPTED" },
      target: { tag: "ARTIFACT", artifactRefId: f.artifact.id } },
  });
  let committed: WorkItemDecision | null = null;
  await expect(submitStageDecision(f.runtime, f.item.id, command, receipt => { committed = receipt; })).rejects.toThrow();
  expect(committed).not.toBeNull();
  expect(loadWorkItem(f.database, f.item.id)).toMatchObject({ stage: "DESIGN", status: "ACTIVE" });
  expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual([committed!]);
  expect(loadRunsForWorkItem(f.database, f.item.id).filter(run => run.stage === "DESIGN")).toEqual([]);
  rmSync(destination, { recursive: true, force: true });
  const restored = await createHumanStageDocument(f.runtime, f.item.id, {
    expectedStage: "DESIGN", expectedSourceSha256: f.item.sourceSha256, expectedDecisionSequence: 1,
  });
  expect(restored).toMatchObject({ workItemId: f.item.id, role: "DESIGN" });
  expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual([committed!]);
});
