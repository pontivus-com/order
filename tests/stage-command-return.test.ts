import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ArtifactRefSchema, RunEventSchema, RunSchema, WorkItemSchema, type Run, type RunEventPayload } from "../src/core/contracts.ts";
import { renderWorkItemSourceMarkdown } from "../src/core/work-item-source.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions, storeArtifact, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const time = "2026-12-16T00:00:00.000Z", hash = `sha256:${"a".repeat(64)}`;
const fixtures: { root: string; database: Database }[] = [];
afterEach(() => { for (const { root, database } of fixtures.splice(0)) { database.close(); rmSync(root, { recursive: true, force: true }); } });
const event = (database: Database, run: Run, payload: RunEventPayload) => {
  const value = RunEventSchema.parse({ id: `event_${randomUUID()}`, runId: run.id,
    sequence: loadRunEvents(database, run.id).length + 1, occurredAt: time, event: payload });
  storeRunEvent(database, value);
  return value;
};
const fixture = (historical = false, mode: "SIGNOFF" | "OPEN" | "QUESTION" | "HELD" | "PROCESSING" | "ACCEPTED" = "SIGNOFF") => {
  const root = mkdtempSync(join(tmpdir(), "order-signoff-return-")), repositoryRoot = join(root, "project");
  const database = new Database(":memory:"); initializeSchema(database); fixtures.push({ root, database });
  const init = Bun.spawnSync(["git", "init", "-q", repositoryRoot]);
  if (init.exitCode !== 0) throw new Error("fixture Git initialization failed");
  const commit = Bun.spawnSync(["git", "-C", repositoryRoot, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--allow-empty", "-qm", "fixture"]);
  if (commit.exitCode !== 0) throw new Error("fixture Git baseline failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", repositoryRoot, "rev-parse", "HEAD"]).stdout.toString().trim();
  writeFileSync(join(repositoryRoot, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  const workItemId = `work_${randomUUID()}`;
  const source = renderWorkItemSourceMarkdown({ formatVersion: 1, id: workItemId, projectId: "fixture", concernIds: [], schemaId: "change-v2" }, "Signoff Return");
  mkdirSync(join(repositoryRoot, "docs/order/work-items", workItemId), { recursive: true });
  writeFileSync(join(repositoryRoot, `docs/order/work-items/${workItemId}/work-request.md`), source);
  const item = WorkItemSchema.parse({ id: workItemId, projectId: "fixture", repositoryRoot, title: "Signoff Return", origin: "CREATED",
    schemaId: "change-v2", sourcePath: `docs/order/work-items/${workItemId}/work-request.md`, sourceSha256: sha256Text(source), derivedFromWorkItemId: null,
    stage: mode === "SIGNOFF" ? "AWAITING_SIGNOFF" : "R2", status: mode === "HELD" ? "BLOCKED" : "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: time });
  const run = RunSchema.parse({ id: `run_${randomUUID()}`, workItemId, executionTaskId: null, stage: mode === "SIGNOFF" ? "R3" : "R2", mode: "INTERACTIVE", role: "STAGE",
    triggerEventId: null, status: mode === "SIGNOFF" ? "COMPLETED" : mode === "QUESTION" ? "WAITING_FOR_INPUT" : "RUNNING", attempt: 1, baselineCommit, contextHash: hash, providerSessionId: null,
    terminalClassification: null, startedAt: time, endedAt: mode === "SIGNOFF" ? time : null });
  const plan = RunSchema.parse({ ...run, id: `run_${randomUUID()}`, stage: mode === "SIGNOFF" ? "PLAN" : "R1", status: "COMPLETED", endedAt: time });
  const artifact = ArtifactRefSchema.parse({ id: `artifact_${randomUUID()}`, workItemId,
    repositoryPath: `docs/order/work-items/${workItemId}/readiness-review.md`, role: "R3", authorityLayer: null, sha256: hash, gitCommit: null });
  storeWorkItem(database, item); storeRun(database, plan); storeRun(database, run);
  event(database, run, { tag: "STAGE_STARTED", stage: run.stage, mode: "INTERACTIVE", contextHash: hash });
  if (mode === "SIGNOFF") {
    storeArtifact(database, artifact);
    event(database, run, { tag: "STAGE_COMPLETED", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" }, artifactRefIds: [artifact.id] });
    event(database, run, { tag: "CONFORMANCE_PASSED", stage: "R3", contextHash: hash, outputArtifactRefIds: [artifact.id], evidence: [] });
  } else {
    const proposal = event(database, run, { tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: `docs/order/work-items/${workItemId}/requirements.md`, role: "R2", authorityLayer: null, baseSha256: null, unifiedDiff: `--- /dev/null\n+++ b/docs/order/work-items/${workItemId}/requirements.md\n@@ -0,0 +1 @@\n+Requirements\n`, rationale: "Review requirements", supersedesProposalEventId: null });
    if (mode !== "PROCESSING") {
      const settled = event(database, run, mode === "QUESTION" ? { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which requirement?" } : { tag: "AGENT_MESSAGE_FINAL", text: "Review requirements", evidence: [] });
      if (mode === "HELD") event(database, run, { tag: "STAGE_CONTINUATION_HELD", operation: { tag: "LINKED", predecessorRunId: run.id, predecessorEventId: settled.id }, classification: "PRECONDITION_FAILED", detail: "Retained continuation prerequisite", evidence: [] });
      if (mode === "ACCEPTED") {
        const outcome = event(database, run, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R2", outcome: "ACCEPTED" } });
        event(database, run, { tag: "STAGE_DECISION_RECORDED", owningStage: "R2", decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: { tag: "PROPOSAL", proposalEventId: proposal.id } } });
      }
    }
  }
  if (historical) storeRun(database, RunSchema.parse({ ...run, id: `run_${randomUUID()}`, attempt: 2 }));
  const runtime = createCoordinatorRuntime(database, join(root, "state"), { PATH: process.env.PATH }, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] });
  return { runtime, database, item, run, plan };
};

test("LC-P07 signoff Return uses the terminal R3 owner", async () => {
  for (const variant of ["current", "wrong", "historical"] as const) {
    const { runtime, database, item, run, plan } = fixture(variant === "historical");
    const before = loadRunEvents(database, run.id), runs = loadRunsForWorkItem(database, item.id);
    const command = { expectedStage: "AWAITING_SIGNOFF", expectedApprovalId: null, expectedDecisionSequence: 0,
      expectedSourceSha256: item.sourceSha256, expectedRunId: variant === "wrong" ? plan.id : null,
      expectedRunEventSequence: 0, decision: { tag: "RETURN", returnTo: "PLAN", reason: "Revisit the reached Plan" } } as const;
    if (variant === "wrong") {
      await expect(submitStageDecision(runtime, item.id, command)).rejects.toThrow(/human phase decision does not bind the current reviewed owner/);
      expect(loadWorkItem(database, item.id)).toEqual(item);
      expect(loadRunEvents(database, run.id)).toEqual(before);
    } else {
      const returned = await submitStageDecision(runtime, item.id, command);
      expect(returned.event).toEqual({ tag: "STAGE_DECISION_RECORDED", owningStage: "AWAITING_SIGNOFF", stageRunEntry: true, decision: command.decision });
      expect(loadWorkItem(database, item.id)).toMatchObject({ stage: "PLAN", status: "ACTIVE" });
      const after = loadRunEvents(database, run.id);
      expect(after).toEqual(before);
    }
    expect(loadRunsForWorkItem(database, item.id)).toEqual(runs);
  }
});

test("LC-P06 Return preserves question history and retires only its owner", async () => {
  for (const variant of ["OPEN", "QUESTION", "HELD", "PROCESSING", "ACCEPTED", "STALE", "WRONG_REACH"] as const) {
    const f = fixture(false, variant === "STALE" || variant === "WRONG_REACH" ? "OPEN" : variant);
    const before = loadRunEvents(f.database, f.run.id);
    const command = { expectedStage: "R2", expectedApprovalId: null, expectedDecisionSequence: 0, expectedSourceSha256: f.item.sourceSha256, expectedRunId: f.run.id, expectedRunEventSequence: before.length - (variant === "STALE" ? 1 : 0),
      decision: { tag: "RETURN", returnTo: variant === "WRONG_REACH" ? "DESIGN" : "R1", reason: "Revisit reached Research" } } as const;
    if (variant === "OPEN" || variant === "QUESTION" || variant === "HELD" || variant === "PROCESSING" || variant === "ACCEPTED") {
      const returned = await submitStageDecision(f.runtime, f.item.id, command);
      expect(returned.event).toEqual({ tag: "STAGE_DECISION_RECORDED", owningStage: "R2", stageRunEntry: true, decision: command.decision });
      const after = loadRunEvents(f.database, f.run.id);
      expect(after.slice(0, before.length)).toEqual([...before]);
      expect(after.some(({ event }) => event.tag === "HUMAN_INPUT_RECEIVED")).toBe(false);
      expect(after).toContainEqual(expect.objectContaining({ event: expect.objectContaining({ tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", disposition: "REJECTED" }) }));
      expect(loadRunsForWorkItem(f.database, f.item.id)).toContainEqual(expect.objectContaining({ id: f.run.id, status: "CANCELLED" }));
      expect(loadWorkItem(f.database, f.item.id)).toMatchObject({ stage: "R1", status: "ACTIVE" });
      expect(loadRunsForWorkItem(f.database, f.item.id).filter(value => value.stage === "R1")).toEqual([f.plan]);
      expect(after.filter(({ event }) => event.tag === "STAGE_CONTINUATION_HELD")).toEqual(before.filter(({ event }) => event.tag === "STAGE_CONTINUATION_HELD"));
      expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual([returned]);
    } else {
      await expect(submitStageDecision(f.runtime, f.item.id, command)).rejects.toThrow(/sequence is stale|human phase decision does not bind the current reviewed owner/);
      expect(loadRunEvents(f.database, f.run.id)).toEqual(before);
      expect(loadWorkItem(f.database, f.item.id)).toEqual(f.item);
    }
  }
});

test("LC-H07 held unaccepted Return releases only the retired Run", async () => {
  const f = fixture(false, "HELD"), before = loadRunEvents(f.database, f.run.id);
  await submitStageDecision(f.runtime, f.item.id, { expectedStage: "R2", expectedApprovalId: null, expectedDecisionSequence: 0,
    expectedSourceSha256: f.item.sourceSha256, expectedRunId: f.run.id, expectedRunEventSequence: before.length,
    decision: { tag: "RETURN", returnTo: "R1", reason: "Return held requirements to Research" } });
  const after = loadRunEvents(f.database, f.run.id), runs = loadRunsForWorkItem(f.database, f.item.id);
  expect(after.slice(0, before.length)).toEqual([...before]);
  expect(after).toContainEqual(expect.objectContaining({ event: expect.objectContaining({ tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", disposition: "REJECTED" }) }));
  expect(after.filter(({ event }) => event.tag === "STAGE_CONTINUATION_HELD")).toEqual(before.filter(({ event }) => event.tag === "STAGE_CONTINUATION_HELD"));
  expect(loadWorkItem(f.database, f.item.id)).toMatchObject({ stage: "R1", status: "ACTIVE" });
  expect(runs).toHaveLength(2);
  expect(runs).toContainEqual(f.plan);
  expect(runs).toContainEqual({ ...f.run, status: "CANCELLED", endedAt: expect.any(String) });
});
