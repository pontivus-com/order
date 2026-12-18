import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { selectProjectEffectiveMethod } from "../src/core/agent-instructions.ts";
import { ArtifactRefSchema, RunEventSchema, RunSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { resolveStageContextState } from "../src/daemon/authority.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { readInstructionBindingRoot, recordInstructionBinding, toProjectMethod } from "../src/daemon/instruction-binding.ts";
import { activateSavedOpenCodeAccount } from "../src/daemon/opencode-account.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { recoverStageContinuation } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeArtifact, storeRun, storeRunEvent, updateWorkItemLifecycle } from "../src/shell/sqlite.ts";

const ids = ["run_00000000-0000-4000-8000-000000000001", "run_00000000-0000-4000-8000-000000000002"] as const;
const entry = "event_00000000-0000-4000-8000-000000000011", proposal = "event_00000000-0000-4000-8000-000000000012", outcome = "event_00000000-0000-4000-8000-000000000013", decision = "event_00000000-0000-4000-8000-000000000014", linked = "event_00000000-0000-4000-8000-000000000021";
const artifactId = "artifact_00000000-0000-4000-8000-000000000001", time = "2026-12-16T00:00:00.000Z";
const accounts = [{ type: "credential", id: "old-account", label: "Old fixture", method: "oauth" }, { type: "credential", id: "new-account", label: "New fixture", method: "oauth" }];
const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
let providerTemp = "", restoreFetch = () => {}, switched = false, currentAvailable = true;
afterEach(async () => { try { for (const { root, runtime } of fixtures.splice(0)) { try { await stopCoordinatorScheduler(runtime); } finally { runtime.database.close(); rmSync(root, { recursive: true, force: true }); } } } finally { restoreFetch(); } });
const externalFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input)), method = input instanceof Request ? input.method : init?.method ?? "GET";
  if (url.hostname !== "127.0.0.1") throw new Error("Unexpected external host");
  if (method === "POST" && url.pathname === "/api/credential/new-account/activate") { switched = true; return new Response(null, { status: 204 }); }
  if (method !== "GET") throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  switch (url.pathname) {
    case "/api/info": return Response.json({ version: "2.4.4", pid: 1, urls: [], paths: { tmp: providerTemp } });
    case "/api/integration": return Response.json({ data: [{ id: "opencode", name: "OpenCode" }] });
    case "/api/integration/opencode": return Response.json({ data: { id: "opencode", name: "OpenCode", methods: [], connections: switched ? [accounts[1], accounts[0]] : accounts } });
    case "/api/plugin": return Response.json({ data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
    case "/api/model": return Response.json({ data: (currentAvailable ? ["new-model"] : ["old-model"]).map(id => ({ id, modelID: id, providerID: "fixture", name: id, capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 }, cost: [], status: "active", enabled: true, limit: { context: 1024, output: 128 } })) });
    default: throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  }
};
beforeEach(() => { const stub = spyOn(globalThis, "fetch").mockImplementation(Object.assign(externalFetch, { preconnect: () => { throw new Error("Unexpected external preconnect"); } })); restoreFetch = () => stub.mockRestore(); });
const fixture = async () => {
  const root = mkdtempSync(join(tmpdir(), "order-retained-model-")), project = join(root, "project"), state = join(root, "state");
  mkdirSync(state, { mode: 0o700 }); providerTemp = join(root, "sdk-tmp"); mkdirSync(providerTemp, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(project, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", project, "add", "pontivus-order.toml"]).exitCode !== 0) throw new Error("fixture manifest staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", project, "rev-parse", "HEAD"]).stdout.toString().trim(), database = new Database(":memory:"); initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, writeOrderConfig(state, { version: 5, repositoryRoots: [project], projectReferences: [] })); fixtures.push({ root, runtime });
  const initial = readAgentInstructionsState(state), projectSettings = [{ projectId: "fixture", repositoryRoot: project, defaultModel: { providerID: "fixture", id: "old-model" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [] }];
  if (writeAgentInstructionsExpected(state, initial.sha256, { ...initial.configuration, projectSettings }) === null) throw new Error("fixture old Project CAS failed");
  const created = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v2", title: "Retained model", concernIds: [] }); updateWorkItemLifecycle(database, created.id, { stage: "R1", status: "ACTIVE", outcome: null });
  const item = loadWorkItem(database, created.id), research = stageTemplateForSchema("change-v2", "R1")!, hash = sha256Text(research), path = `docs/order/work-items/${item.id}/research.md`;
  writeFileSync(join(project, path), research);
  const artifact = ArtifactRefSchema.parse({ id: artifactId, workItemId: item.id, repositoryPath: path, role: "R1", authorityLayer: null, sha256: hash, gitCommit: null }); storeArtifact(database, artifact);
  const contextHash = (await resolveStageContextState(runtime, item, "R1", false, artifact)).context.contextHash, lines = research.replace(/\n$/, "").split("\n"), instructions = readAgentInstructionsState(state);
  const method = toProjectMethod(selectProjectEffectiveMethod({ config: instructions.configuration, projectId: item.projectId, repositoryRoot: project, kind: "CHANGE", stage: "R1", role: "STAGE", qa: false, concernIds: [], sha256Text }).method, item, []);
  const histories: readonly (readonly RunEventPayload[])[] = [
    [{ tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash, entryEventId: entry, initialEntry: true },
      { tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: path, baseSha256: null, role: "R1", authorityLayer: null, unifiedDiff: `--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines.length} @@\n${lines.map(line => `+${line}`).join("\n")}\n`, rationale: "Research", supersedesProposalEventId: null },
      { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } }, { tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: { tag: "ACCEPT", outcomeEventId: outcome, target: { tag: "PROPOSAL", proposalEventId: proposal } } },
      { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: proposal, baseGitMode: null, postimageSha256: hash, stageDecisionEventId: decision }, { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: proposal, disposition: "ADOPTED", adoptedArtifactRefId: artifactId }],
    [{ tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash, entryEventId: entry, initialEntry: false, continuedFromRunId: ids[0], acceptedDecisionEventId: decision }],
  ];
  histories.forEach((history, index) => {
    const run = RunSchema.parse({ id: ids[index], workItemId: item.id, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "CANCELLED", attempt: index + 1, baselineCommit, contextHash, providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: time }); storeRun(database, run);
    history.forEach((payload, offset) => storeRunEvent(database, RunEventSchema.parse({ id: `event_00000000-0000-4000-8000-${String((index + 1) * 10 + offset + 1).padStart(12, "0")}`, runId: run.id, sequence: offset + 1, occurredAt: time, event: payload })));
    recordInstructionBinding(runtime, run, { workItemId: item.id, approvalId: null, executionTaskId: null, baselineCommit, configurationSha256: instructions.sha256, projectId: item.projectId, repositoryRoot: project, origin: "NEW_STAGE", methods: [method] });
  });
  if (writeAgentInstructionsExpected(state, instructions.sha256, { ...instructions.configuration, projectSettings: [{ ...projectSettings[0]!, defaultModel: { providerID: "fixture", id: "new-model" } }] }) === null) throw new Error("fixture new Project CAS failed");
  const account = await activateSavedOpenCodeAccount(runtime, "new-account", { expectedActiveAccountId: "old-account" });
  return { runtime, item, method, account, configurationSha256: readAgentInstructionsState(state).sha256 };
};

test("LC-A03 account and model changes do not rebind accepted recovery", async () => {
  for (const available of [true, false]) {
    currentAvailable = available; switched = false;
    const f = await fixture(), { runtime, item } = f, before = loadRunsForWorkItem(runtime.database, item.id), events = before.flatMap(run => loadRunEvents(runtime.database, run.id));
    expect(f.account.activeAccountId).toBe("new-account");
    const admitted = await recoverStageContinuation(runtime, item.id);
    if (available) {
      expect(admitted).toMatchObject({ attempt: 3, stage: "R1", status: "RUNNING" });
      expect(readInstructionBindingRoot(runtime, admitted!, null)).toMatchObject({ configurationSha256: f.configurationSha256 });
      expect(readInstructionBindingRoot(runtime, admitted!, null).methods[0]?.model).toEqual({ providerID: "fixture", id: "new-model" });
      expect(loadRunEvents(runtime.database, admitted!.id).find(({ event }) => event.tag === "STAGE_STARTED")?.event).toMatchObject({ acceptedDecisionEventId: decision, continuedFromRunId: ids[1], entryEventId: entry, initialEntry: false });
    } else {
      expect(admitted).toBeNull(); expect(loadWorkItem(runtime.database, item.id)).toMatchObject({ stage: "R1", status: "BLOCKED" });
      expect(loadRunsForWorkItem(runtime.database, item.id)).toEqual(before);
    }
    const after = before.flatMap(run => loadRunEvents(runtime.database, run.id)), originalIds = events.map(event => event.id);
    expect(after.filter(event => originalIds.includes(event.id))).toEqual(events);
    expect(after.filter(event => !originalIds.includes(event.id))).toEqual(available ? [] : [expect.objectContaining({ runId: ids[1], event: { tag: "STAGE_CONTINUATION_HELD", operation: { tag: "LINKED", predecessorRunId: ids[1], predecessorEventId: linked }, classification: "PRECONDITION_FAILED", detail: "Select an available model in Project configuration", evidence: [] } })]);
    expect(before.map(run => loadRunsForWorkItem(runtime.database, item.id).find(current => current.id === run.id))).toEqual([...before]);
    expect(loadRunsForWorkItem(runtime.database, item.id)).toHaveLength(available ? 3 : 2);
    expect(readInstructionBindingRoot(runtime, before[1]!, null).methods).toEqual([f.method]);
    expect(readAgentInstructionsState(runtime.stateRoot).configuration.projectSettings[0]?.defaultModel).toEqual({ providerID: "fixture", id: "new-model" });
    await stopCoordinatorScheduler(runtime);
  }
}, 30_000);
