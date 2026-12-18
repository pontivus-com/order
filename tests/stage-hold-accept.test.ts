import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { selectProjectEffectiveMethod } from "../src/core/agent-instructions.ts";
import { RunEventSchema, RunSchema, WorkItemSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { ordinaryStageStartIsAdmitted } from "../src/core/stage-admission.ts";
import { renderWorkItemSourceMarkdown, stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { reconcilePendingArtifactProposals } from "../src/daemon/proposal-publication.ts";
import { recordInstructionBinding, toProjectMethod } from "../src/daemon/instruction-binding.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { startStageRun, submitRunInput, submitStageDecision } from "../src/daemon/stage.ts";
import { saveWorkItemSourceBody } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001", runId = "run_00000000-0000-4000-8000-000000000001";
const time = "2026-12-16T00:00:00.000Z", hash = `sha256:${"0".repeat(64)}`;
const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
let restoreFetch = () => {};
afterEach(async () => {
  try {
    for (const { root, runtime } of fixtures.splice(0)) {
      try { await stopCoordinatorScheduler(runtime); }
      finally { runtime.database.close(); rmSync(root, { recursive: true, force: true }); }
    }
  } finally { restoreFetch(); }
});
const externalFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input)), method = input instanceof Request ? input.method : (init?.method ?? "GET");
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
const record = (runtime: CoordinatorRuntime, event: RunEventPayload) => {
  const value = RunEventSchema.parse({ id: `event_${randomUUID()}`, runId, sequence: loadRunEvents(runtime.database, runId).length + 1, occurredAt: time, event });
  storeRunEvent(runtime.database, value); return value;
};
const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "order-accepted-hold-")), repositoryRoot = join(root, "project"), state = join(root, "state");
  mkdirSync(state, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", repositoryRoot]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(repositoryRoot, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "add", "pontivus-order.toml"]).exitCode !== 0) throw new Error("fixture manifest staging failed");
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", repositoryRoot, "rev-parse", "HEAD"]).stdout.toString().trim();
  const database = new Database(":memory:"); initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, writeOrderConfig(state, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] })); fixtures.push({ root, runtime });
  const shipped = readAgentInstructionsState(state), instructions = writeAgentInstructionsExpected(state, shipped.sha256, { ...shipped.configuration, projectSettings: [{ projectId: "fixture", repositoryRoot, defaultModel: { providerID: "fixture", id: "fixture" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [] }] });
  if (instructions === null) throw new Error("fixture instruction CAS failed");
  const markdown = renderWorkItemSourceMarkdown({ formatVersion: 1, id: workId, projectId: "fixture", concernIds: [], schemaId: "change-v2" }, "Accepted research");
  const sourcePath = `docs/order/work-items/${workId}/work-request.md`, source = join(repositoryRoot, sourcePath); mkdirSync(dirname(source), { recursive: true }); writeFileSync(source, markdown);
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot, title: "Accepted research", origin: "CREATED", schemaId: "change-v2", sourcePath, sourceSha256: sha256Text(markdown), derivedFromWorkItemId: null, stage: "R1", status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: time });
  const run = RunSchema.parse({ id: runId, workItemId: workId, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "RUNNING", attempt: 1, baselineCommit, contextHash: hash, providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: null }); storeWorkItem(database, item); storeRun(database, run);
  const startedId = `event_${randomUUID()}`; storeRunEvent(database, RunEventSchema.parse({ id: startedId, runId, sequence: 1, occurredAt: time, event: { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: startedId, initialEntry: true } }));
  const selected = selectProjectEffectiveMethod({ config: instructions.configuration, kind: "CHANGE", stage: "R1", role: "STAGE", qa: false, projectId: "fixture", repositoryRoot, concernIds: [], sha256Text });
  recordInstructionBinding(runtime, run, { workItemId: workId, approvalId: null, executionTaskId: null, baselineCommit, configurationSha256: instructions.sha256, projectId: "fixture", repositoryRoot, origin: "NEW_STAGE", methods: [toProjectMethod(selected.method, item, [])] });
  const targetPath = `docs/order/work-items/${workId}/research.md`;
  const lines = stageTemplateForSchema("change-v2", "R1")!.trimEnd().split("\n");
  const proposal = record(runtime, { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath, baseSha256: null, unifiedDiff: `--- /dev/null\n+++ b/${targetPath}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join("\n")}\n`, rationale: "Review Research", supersedesProposalEventId: null });
  const outcome = record(runtime, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } }); record(runtime, { tag: "AGENT_MESSAGE_FINAL", text: "Review the proposed Research document.", evidence: [] });
  unlinkSync(source);
  const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(externalFetch, { preconnect: () => { throw new Error("Unexpected external preconnect"); } })); restoreFetch = () => network.mockRestore();
  return { runtime, item, run, source, markdown, proposal, outcome, targetPath };
};

test("LC-H03 accepted preparation hold retains original consent", async () => {
  const f = fixture(), database = f.runtime.database, before = loadRunEvents(database, runId);
  const target = join(f.item.repositoryRoot, f.targetPath); writeFileSync(f.source, f.markdown);
  chmodSync(dirname(f.source), 0o555);
  try { await expect(submitStageDecision(f.runtime, workId, { expectedStage: "R1", expectedDecisionSequence: 0,
    expectedSourceSha256: f.item.sourceSha256, expectedApprovalId: null, expectedRunId: runId, expectedRunEventSequence: before.length,
    decision: { tag: "ACCEPT", completion: { stage: "R1", outcome: "CONFIRMED" }, target: { tag: "PROPOSAL", proposalEventId: f.proposal.id } } })).rejects.toThrow(); }
  finally { chmodSync(dirname(f.source), 0o755); }
  const receipts = loadWorkItemDecisions(database, workId), retainedRuns = loadRunsForWorkItem(database, workId);
  expect(receipts).toHaveLength(1);
  expect(receipts[0]?.event).toEqual({ tag: "STAGE_DECISION_RECORDED", owningStage: "R1", stageRunEntry: true, decision: { tag: "ACCEPT", completion: { stage: "R1", outcome: "CONFIRMED" }, target: { tag: "PROPOSAL", proposalEventId: f.proposal.id } } });
  expect(loadWorkItem(database, workId)).toMatchObject({ stage: "R2", status: "ACTIVE" });
  expect(existsSync(target)).toBe(false); expect(retainedRuns).toHaveLength(1);
  await reconcilePendingArtifactProposals(f.runtime); await reconcilePendingArtifactProposals(f.runtime);
  const after = loadRunEvents(database, runId);
  expect(after.slice(0, before.length)).toEqual([...before]);
  expect(after.filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED")).toHaveLength(1);
  expect(after.filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED")).toHaveLength(1);
  expect(after.at(-1)?.event).toMatchObject({ tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", disposition: "ADOPTED", proposalEventId: f.proposal.id });
  expect(readFileSync(target, "utf8")).toBe(`${stageTemplateForSchema("change-v2", "R1")!.trimEnd()}\n`);
  expect(loadWorkItemDecisions(database, workId)).toEqual(receipts); expect(loadRunsForWorkItem(database, workId)).toEqual(retainedRuns);
  expect(loadWorkItem(database, workId)).toMatchObject({ stage: "R2", status: "ACTIVE" });
  expect(ordinaryStageStartIsAdmitted(loadWorkItem(database, workId)!, retainedRuns, after, receipts)).toBe(true);
});

test("LC-H04 accepted hold rejects competing mutation", async () => {
  const f = fixture(), database = f.runtime.database;
  writeFileSync(f.source, f.markdown);
  await submitStageDecision(f.runtime, workId, { expectedStage: "R1", expectedApprovalId: null, expectedDecisionSequence: 0,
    expectedSourceSha256: f.item.sourceSha256, expectedRunId: runId, expectedRunEventSequence: loadRunEvents(database, runId).length,
    decision: { tag: "ACCEPT", completion: { stage: "R1", outcome: "CONFIRMED" }, target: { tag: "PROPOSAL", proposalEventId: f.proposal.id } } });
  const before = { item: loadWorkItem(database, workId), runs: loadRunsForWorkItem(database, workId), events: loadRunEvents(database, runId) };
  await expect(submitRunInput(f.runtime, runId, "Competing input", null)).rejects.toThrow();
  await expect(cancelRun(f.runtime, runId)).rejects.toThrow();
  await expect(startStageRun(f.runtime, workId, { mode: "INTERACTIVE", expectedTerminalRunId: runId })).rejects.toThrow();
  await expect(saveWorkItemSourceBody(f.runtime, workId, { expectedSha256: f.item.sourceSha256, bodyMarkdown: "Competing source" })).rejects.toThrow();
  expect({ item: loadWorkItem(database, workId), runs: loadRunsForWorkItem(database, workId), events: loadRunEvents(database, runId) }).toEqual(before);
});
