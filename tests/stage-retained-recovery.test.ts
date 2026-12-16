import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { selectProjectEffectiveMethod } from "../src/core/agent-instructions.ts";
import { ArtifactRefSchema, RunEventSchema, RunSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { unfinishedAcceptedStageCustody } from "../src/core/stage-admission.ts";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { resolveStageContextState } from "../src/daemon/authority.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { readInstructionBindingRoot, recordInstructionBinding, toProjectMethod } from "../src/daemon/instruction-binding.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { appendRunEvent } from "../src/daemon/run.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { recoverStageContinuation } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeArtifact, storeRun, storeRunEvent, updateWorkItemLifecycle } from "../src/shell/sqlite.ts";

const ids = ["run_00000000-0000-4000-8000-000000000001", "run_00000000-0000-4000-8000-000000000002", "run_00000000-0000-4000-8000-000000000003", "run_00000000-0000-4000-8000-000000000004"] as const;
const entry = "event_00000000-0000-4000-8000-000000000011", proposal = "event_00000000-0000-4000-8000-000000000012", outcome = "event_00000000-0000-4000-8000-000000000013", decision = "event_00000000-0000-4000-8000-000000000014";
const aliasOutcome = "event_00000000-0000-4000-8000-000000000032", aliasDecision = "event_00000000-0000-4000-8000-000000000033", artifactId = "artifact_00000000-0000-4000-8000-000000000001", time = "2026-12-16T00:00:00.000Z";
const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
let providerTemp = "", restoreFetch = () => {};
afterEach(async () => { try { for (const { root, runtime } of fixtures.splice(0)) { try { await stopCoordinatorScheduler(runtime); } finally { runtime.database.close(); rmSync(root, { recursive: true, force: true }); } } } finally { restoreFetch(); } });
const externalFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input)), method = input instanceof Request ? input.method : init?.method ?? "GET";
  if (url.hostname !== "127.0.0.1" || method !== "GET") throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  switch (url.pathname) {
    case "/api/info": return Response.json({ version: "2.4.4", pid: 1, urls: [], paths: { tmp: providerTemp } });
    case "/api/integration": return Response.json({ data: [{ id: "opencode", name: "OpenCode" }] });
    case "/api/integration/opencode": return Response.json({ data: { id: "opencode", name: "OpenCode", methods: [], connections: [{ type: "credential", id: "fixture-account", label: "Fixture", method: "oauth" }] } });
    case "/api/plugin": return Response.json({ data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
    case "/api/model": return Response.json({ data: [{ id: "fixture", modelID: "fixture", providerID: "fixture", name: "Fixture", capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 }, cost: [], status: "active", enabled: true, limit: { context: 1024, output: 128 } }] });
    default: throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  }
};
beforeEach(() => { const stub = spyOn(globalThis, "fetch").mockImplementation(Object.assign(externalFetch, { preconnect: () => { throw new Error("Unexpected external preconnect"); } })); restoreFetch = () => stub.mockRestore(); });
const fixture = async (mode: "BASE" | "PROVIDER_FAILURE" | "COMPLETE" = "BASE") => {
  const root = mkdtempSync(join(tmpdir(), "order-native-retained-")), project = join(root, "project"), state = join(root, "state");
  mkdirSync(state, { mode: 0o700 }); providerTemp = join(root, "sdk-tmp"); mkdirSync(providerTemp, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(project, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", project, "add", "pontivus-order.toml"]).exitCode !== 0) throw new Error("fixture manifest staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", project, "rev-parse", "HEAD"]).stdout.toString().trim(), database = new Database(":memory:"); initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, writeOrderConfig(state, { version: 5, repositoryRoots: [project], projectReferences: [] })); fixtures.push({ root, runtime });
  const initial = readAgentInstructionsState(state);
  if (writeAgentInstructionsExpected(state, initial.sha256, { ...initial.configuration, projectSettings: [{ projectId: "fixture", repositoryRoot: project, defaultModel: { providerID: "fixture", id: "fixture" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [] }] }) === null) throw new Error("fixture Project CAS failed");
  const created = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v2", title: "Retained recovery", concernIds: [] }); updateWorkItemLifecycle(database, created.id, { stage: "R1", status: "ACTIVE", outcome: null });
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
    [{ tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash, entryEventId: entry, initialEntry: false }, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } }, { tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: { tag: "ACCEPT", outcomeEventId: aliasOutcome, target: { tag: "ARTIFACT", artifactRefId: artifactId } } }],
    [{ tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash, entryEventId: entry, initialEntry: false, continuedFromRunId: ids[2], acceptedDecisionEventId: aliasDecision }],
  ];
  histories.forEach((history, index) => {
    const run = RunSchema.parse({ id: ids[index], workItemId: item.id, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: index === 1 && mode !== "BASE" ? mode === "COMPLETE" ? "COMPLETED" : "FAILED" : "CANCELLED", attempt: index + 1, baselineCommit, contextHash, providerSessionId: null, terminalClassification: index === 1 && mode === "PROVIDER_FAILURE" ? "PROVIDER_FAILURE" : null, startedAt: time, endedAt: time }); storeRun(database, run);
    history.forEach((payload, offset) => storeRunEvent(database, RunEventSchema.parse({ id: `event_00000000-0000-4000-8000-${String((index + 1) * 10 + offset + 1).padStart(12, "0")}`, runId: run.id, sequence: offset + 1, occurredAt: time, event: payload })));
    recordInstructionBinding(runtime, run, { workItemId: item.id, approvalId: null, executionTaskId: null, baselineCommit, configurationSha256: instructions.sha256, projectId: item.projectId, repositoryRoot: project, origin: "NEW_STAGE", methods: [method] });
    if (index === 1 && mode === "PROVIDER_FAILURE") appendRunEvent(runtime, run.id, { tag: "PROVIDER_FAILED", detail: "HTTP 429 fixture quota", evidence: [] });
  });
  if (mode === "COMPLETE") {
    const completion = appendRunEvent(runtime, ids[1], { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: [artifactId] });
    const pass = appendRunEvent(runtime, ids[1], { tag: "CONFORMANCE_PASSED", stage: "R1", contextHash, outputArtifactRefIds: [artifactId], evidence: [] });
    appendRunEvent(runtime, ids[1], { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: entry, from: "R1", to: "R2", cause: { tag: "CONFORMANCE", completionEventId: completion.id, conformanceEventId: pass.id } }); updateWorkItemLifecycle(database, item.id, { stage: "R2", status: "ACTIVE", outcome: null });
  }
  return { runtime, item: loadWorkItem(database, item.id), method };
};

test("LC-E01 retained equivalent consents recover the publication root leaf", async () => {
  const { runtime, item, method } = await fixture(), beforeRuns = loadRunsForWorkItem(runtime.database, item.id), beforeEvents = beforeRuns.flatMap(run => loadRunEvents(runtime.database, run.id));
  expect(unfinishedAcceptedStageCustody({ workItemId: item.id, stage: "R1", runs: beforeRuns, events: beforeEvents })?.map(value => value.id)).toEqual([decision, ids[1]]);
  const admitted = await recoverStageContinuation(runtime, item.id);
  expect(admitted).toMatchObject({ workItemId: item.id, stage: "R1", status: "RUNNING", attempt: 5 });
  expect(beforeRuns.map(run => loadRunsForWorkItem(runtime.database, item.id).find(value => value.id === run.id))).toEqual([...beforeRuns]);
  expect(beforeRuns.flatMap(run => loadRunEvents(runtime.database, run.id))).toEqual(beforeEvents);
  expect(loadRunEvents(runtime.database, admitted!.id).find(({ event }) => event.tag === "STAGE_STARTED")?.event).toMatchObject({ acceptedDecisionEventId: decision, continuedFromRunId: ids[1], entryEventId: entry, initialEntry: false });
  expect(readInstructionBindingRoot(runtime, admitted!, null).methods).toEqual([method]);
  await expect(cancelRun(runtime, admitted!.id)).rejects.toThrow("STAGE Run cancellation is not admitted by current lifecycle custody");
  expect(loadRunsForWorkItem(runtime.database, item.id)).toHaveLength(5);
}, 30_000);

test("LC-E04 completed root and provider failure cannot resurrect aliases", async () => {
  for (const mode of ["PROVIDER_FAILURE", "COMPLETE"] as const) {
    const { runtime, item } = await fixture(mode), before = loadRunsForWorkItem(runtime.database, item.id), events = before.flatMap(run => loadRunEvents(runtime.database, run.id));
    const custody = unfinishedAcceptedStageCustody({ workItemId: item.id, stage: "R1", runs: before, events });
    expect(custody?.map(value => value.id) ?? null).toEqual(mode === "COMPLETE" ? null : [decision, ids[1]]);
    const admitted = await recoverStageContinuation(runtime, item.id);
    expect(admitted).toMatchObject({ stage: mode === "COMPLETE" ? "R2" : "R1", status: "RUNNING", attempt: mode === "COMPLETE" ? 1 : 5 });
    const started = loadRunEvents(runtime.database, admitted!.id).find(({ event }) => event.tag === "STAGE_STARTED");
    if (mode === "COMPLETE") expect(started?.event).toMatchObject({ stage: "R2", initialEntry: true, entryEventId: events.find(({ event }) => event.tag === "STAGE_ENTRY_RECORDED")?.id });
    else expect(started?.event).toMatchObject({ acceptedDecisionEventId: decision, continuedFromRunId: ids[1], entryEventId: entry, initialEntry: false });
    expect(before.map(run => loadRunsForWorkItem(runtime.database, item.id).find(value => value.id === run.id))).toEqual([...before]);
    expect(before.flatMap(run => loadRunEvents(runtime.database, run.id))).toEqual(events);
    await stopCoordinatorScheduler(runtime);
  }
}, 30_000);
