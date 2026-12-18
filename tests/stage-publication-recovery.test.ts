import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { selectProjectEffectiveMethod } from "../src/core/agent-instructions.ts";
import { ArtifactRefSchema, RunEventSchema, RunSchema, WorkItemSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { renderWorkItemSourceMarkdown, stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { recoverInterruptedRuns, stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { recordInstructionBinding, toProjectMethod } from "../src/daemon/instruction-binding.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { recoverStageContinuation } from "../src/daemon/stage.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeArtifact, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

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
const fixture = (phase: "BEFORE_INTENT" | "INTENT_POSTIMAGE" | "ADOPTED") => {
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
  const decision = record(runtime, { tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: { tag: "PROPOSAL", proposalEventId: proposal.id } } });
  const postimage = `${lines.join("\n")}\n`, target = join(repositoryRoot, targetPath);
  if (phase !== "BEFORE_INTENT") {
    record(runtime, { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: proposal.id, baseGitMode: null, postimageSha256: sha256Text(postimage), stageDecisionEventId: decision.id });
    writeFileSync(target, postimage);
    if (phase === "ADOPTED") {
      const artifact = ArtifactRefSchema.parse({ id: "artifact_00000000-0000-4000-8000-000000000001", workItemId: workId, repositoryPath: targetPath, role: "R1", authorityLayer: null, sha256: sha256Text(postimage), gitCommit: null }); storeArtifact(database, artifact);
      record(runtime, { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: proposal.id, disposition: "ADOPTED", adoptedArtifactRefId: artifact.id });
    }
  }
  const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(externalFetch, { preconnect: () => { throw new Error("Unexpected external preconnect"); } })); restoreFetch = () => network.mockRestore();
  return { runtime, item, run, decision, postimage, target };
};

test("LC-R03 restart settles publication before conformance and entry", async () => {
  for (const phase of ["BEFORE_INTENT", "INTENT_POSTIMAGE", "ADOPTED"] as const) {
    const f = fixture(phase), database = f.runtime.database, before = loadRunEvents(database, runId);
    await recoverInterruptedRuns(f.runtime);
    const successor = await recoverStageContinuation(f.runtime, workId);
    expect(successor).toMatchObject({ workItemId: workId, stage: "R1", status: "RUNNING", attempt: 2 });
    const after = loadRunEvents(database, runId);
    expect(after.slice(0, before.length)).toEqual([...before]);
    expect(after.filter(({ event }) => event.tag === "STAGE_DECISION_RECORDED")).toEqual([f.decision]);
    expect(after.filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED")).toHaveLength(1);
    expect(after.filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED")).toHaveLength(1);
    expect(readFileSync(f.target, "utf8")).toBe(f.postimage);
    expect(loadRunsForWorkItem(database, workId)).toHaveLength(2);
    expect(loadRunEvents(database, successor!.id).find(({ event }) => event.tag === "STAGE_STARTED")?.event).toMatchObject({ continuedFromRunId: runId, acceptedDecisionEventId: f.decision.id, initialEntry: false });
    expect(loadWorkItem(database, workId)).toEqual(f.item);
    expect(await recoverStageContinuation(f.runtime, workId)).toBeNull();
    expect(loadRunEvents(database, runId)).toEqual(after);
    await stopCoordinatorScheduler(f.runtime);
  }
}, 30_000);
