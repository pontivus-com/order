import {storeLifecycleRevision, selectLifecycleRevision} from "../src/shell/lifecycle-revisions.ts";
import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { currentFileArtifact } from "../src/daemon/authority.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { readInstructionBindingRoot } from "../src/daemon/instruction-binding.ts";
import { appendRunEvent } from "../src/daemon/run.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { startStageRun } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRun, loadRunEvents, loadWorkItem, updateStoredRun } from "../src/shell/sqlite.ts";

const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
let restoreFetch = () => {};
let providerTemp = "";
afterEach(async () => {
  try {
    for (const { root, runtime } of fixtures.splice(0)) {
      try {
        await stopCoordinatorScheduler(runtime);
      } finally { runtime.database.close(); rmSync(root, { recursive: true, force: true }); }
    }
  } finally { restoreFetch(); }
});

const externalFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = input instanceof Request ? input.method : (init?.method ?? "GET");
  if (method !== "GET") throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  switch (url.pathname) {
    case "/api/info": return Response.json({ version: "2.4.4", pid: 1, urls: [], paths: { tmp: providerTemp } });
    case "/api/integration": return Response.json({ data: [{ id: "opencode", name: "OpenCode" }] });
    case "/api/integration/opencode": return Response.json({ data: { id: "opencode", name: "OpenCode", methods: [],
      connections: [{ type: "credential", id: "fixture-account", label: "Fixture", method: "oauth" }] } });
    case "/api/plugin": return Response.json({ data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
    case "/api/model": return Response.json({ data: ["fixture", "changed"].map(id => ({ id, modelID: id, providerID: "fixture", name: id,
      capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 },
      cost: [], status: "active", enabled: true, limit: { context: 1024, output: 128 } })) });
    default: throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  }
};

const fixture = async () => {
  const root = mkdtempSync(join(tmpdir(), "order-native-recovery-")), project = join(root, "project"), state = join(root, "state");
  mkdirSync(state, { mode: 0o700 }); providerTemp = join(root, "sdk-tmp"); mkdirSync(providerTemp, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(project, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", project, "add", "."]).exitCode !== 0) throw new Error("fixture staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const database = new Database(":memory:"); initializeSchema(database);
  const config = writeOrderConfig(state, { version: 5, repositoryRoots: [project], projectReferences: [] });
  let runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, config);
  const owned = { root, runtime }; fixtures.push(owned);
  const instructions = readAgentInstructionsState(state);
  if (writeAgentInstructionsExpected(state, instructions.sha256, { ...instructions.configuration, projectSettings: [{ projectId: "fixture",
    repositoryRoot: project, defaultModel: { providerID: "fixture", id: "fixture" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [],
  }] }) === null) throw new Error("fixture instruction CAS failed");
  const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(externalFetch, { preconnect: () => { throw new Error("Unexpected external preconnect"); } }));
  restoreFetch = () => network.mockRestore();
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v3", title: "Recovery", concernIds: [], body: { outcome: "Recovery" } });
  const initial = await startStageRun(runtime, item.id, { mode: "INTERACTIVE" });
  await cancelRun(runtime, initial.id); await stopCoordinatorScheduler(runtime);
  const terminal = loadRun(database, initial.id)!;
  runtime = createCoordinatorRuntime(database, state, runtime.environment, config); owned.runtime = runtime;
  return { runtime, item, initial, terminal };
};

test("LC-P02 linked Retry retains exact predecessor and binding", async () => {
  const { runtime, item, initial, terminal } = await fixture();
  const predecessor = { ...terminal, status: "FAILED" as const, terminalClassification: "PROVIDER_FAILURE" as const };
  updateStoredRun(runtime.database, predecessor);
  const database = runtime.database;
  const researchContent = {authorityRefs: [], body: {narrative: "Research"}, formatVersion: 2} as const;
  const artifact = {id: "artifact_00000000-0000-4000-8000-000000000083", workItemId: item.id, role: "R1", sha256: sha256Text(JSON.stringify(researchContent))} as const;
  database.transaction(() => { storeLifecycleRevision(database, artifact, null, researchContent, [item.sourceRevisionId]); selectLifecycleRevision(database, artifact, null); })();
  const proposal = appendRunEvent(runtime, initial.id, { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, target:{kind:"LIFECYCLE",expectedBaseRevisionId:null,candidateRevisionId:artifact.id}, rationale: "Research", supersedesProposalEventId: null });
  appendRunEvent(runtime, initial.id, { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: proposal.id, baseArtifactRefId:null, adoptedArtifactRefId:artifact.id, stageDecisionEventId: null });
  appendRunEvent(runtime, initial.id, { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: proposal.id, disposition: "ADOPTED", adoptedArtifactRefId: artifact.id });
  const binding = readInstructionBindingRoot(runtime, predecessor, null), settings = readAgentInstructionsState(runtime.stateRoot);
  expect(writeAgentInstructionsExpected(runtime.stateRoot, settings.sha256, { ...settings.configuration,
    projectSettings: settings.configuration.projectSettings.map(value => ({ ...value, defaultModel: { providerID: "fixture", id: "changed" } })) })).not.toBeNull();
  const command = { mode: "INTERACTIVE" as const, continueFromRunId: initial.id, expectedAdoptedArtifactRefId: artifact.id };
  await expect(startStageRun(runtime, item.id, { ...command, expectedAdoptedArtifactRefId: null })).rejects.toThrow("adopted artifact predecessor is stale");
  const linked = await startStageRun(runtime, item.id, command);
  expect(readInstructionBindingRoot(runtime, linked, null)).toMatchObject({ configurationSha256: readAgentInstructionsState(runtime.stateRoot).sha256 });
  expect(readInstructionBindingRoot(runtime, linked, null).methods[0]?.model).toEqual({ providerID: "fixture", id: "changed" });
  expect(readInstructionBindingRoot(runtime, predecessor, null)).toEqual(binding);
  expect(loadRunEvents(runtime.database, linked.id).find(value => value.event.tag === "STAGE_STARTED")?.event).toMatchObject({ continuedFromRunId: initial.id, initialEntry: false });
  expect(loadRun(runtime.database, initial.id)).toEqual(predecessor);
  await expect(startStageRun(runtime, item.id, command)).rejects.toThrow();
}, 30_000);

test("LC-P03 independent attempt requires explicit terminal identity", async () => {
  const { runtime, item, initial, terminal } = await fixture();
  const history = loadRunEvents(runtime.database, initial.id);
  const settings = readAgentInstructionsState(runtime.stateRoot);
  expect(writeAgentInstructionsExpected(runtime.stateRoot, settings.sha256, { ...settings.configuration,
    projectSettings: settings.configuration.projectSettings.map(value => ({ ...value, defaultModel: { providerID: "fixture", id: "changed" } })) })).not.toBeNull();
  await expect(startStageRun(runtime, item.id, { mode: "INTERACTIVE" })).rejects.toThrow();
  await expect(startStageRun(runtime, item.id, { mode: "INTERACTIVE", expectedTerminalRunId: "run_00000000-0000-4000-8000-000000000099" })).rejects.toThrow();
  const independent = await startStageRun(runtime, item.id, { mode: "INTERACTIVE", expectedTerminalRunId: initial.id });
  expect(independent).toMatchObject({ stage: "R1", attempt: 2, status: "RUNNING" });
  expect(readInstructionBindingRoot(runtime, independent, null).methods[0]?.model).toEqual({ providerID: "fixture", id: "changed" });
  const started = loadRunEvents(runtime.database, independent.id).find(value => value.event.tag === "STAGE_STARTED")?.event;
  expect(started).toMatchObject({ initialEntry: false });
  expect(started).not.toHaveProperty("continuedFromRunId");
  expect(loadRun(runtime.database, initial.id)).toEqual(terminal);
  expect(loadRunEvents(runtime.database, initial.id)).toEqual(history);
  expect(loadWorkItem(runtime.database, item.id)).toMatchObject({ stage: "R1", status: "ACTIVE", outcome: null });
}, 30_000);
