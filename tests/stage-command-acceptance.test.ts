import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { selectProjectEffectiveMethod } from "../src/core/agent-instructions.ts";
import { RunSchema, type StageDecisionCommand } from "../src/core/contracts.ts";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { currentFileArtifact, resolveStageContextState } from "../src/daemon/authority.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { recordInstructionBinding, toProjectMethod } from "../src/daemon/instruction-binding.ts";
import { appendRunEvent } from "../src/daemon/run.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeRun, updateStoredRun, updateWorkItemLifecycle } from "../src/shell/sqlite.ts";

const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
const research = `${stageTemplateForSchema("change-v2", "R1")!.trimEnd()}\n`;
const patchBody = research.trimEnd().split("\n").map(line => `+${line}`).join("\n");
const restoreFetch: (() => void)[] = [];
let providerTemp = "";
afterEach(async () => {
  try {
    for (const { root, runtime } of fixtures.splice(0)) {
      try {
        await stopCoordinatorScheduler(runtime);
      } finally { runtime.database.close(); rmSync(root, { recursive: true, force: true }); }
    }
  } finally { for (const restore of restoreFetch.splice(0).reverse()) restore(); }
});

const externalFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = input instanceof Request ? input.method : (init?.method ?? "GET");
  if (method !== "GET") throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  switch (url.pathname) {
    case "/api/info": return Response.json({ version: "2.4.4", pid: 1, urls: [], paths: { tmp: providerTemp } });
    case "/api/integration": return Response.json({ data: [{ id: "opencode", name: "OpenCode" }] });
    case "/api/integration/opencode": return Response.json({ data: { id: "opencode", name: "OpenCode", methods: [], connections: [{ type: "credential", id: "fixture-account", label: "Fixture", method: "oauth" }] } });
    case "/api/plugin": return Response.json({ data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
    case "/api/model": return Response.json({ data: [{ id: "fixture", modelID: "fixture", providerID: "fixture", name: "Fixture", capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 }, cost: [], status: "active", enabled: true, limit: { context: 1024, output: 128 } }] });
    default: throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  }
};

const fixture = async (variant: "ARTIFACT" | "PROPOSAL" | "WRONG_TARGET" | "QUESTION" | "GOVERNANCE") => {
  const root = mkdtempSync(join(tmpdir(), "order-native-accept-")), project = join(root, "project"), state = join(root, "state");
  mkdirSync(state, { mode: 0o700 }); providerTemp = join(root, "sdk-tmp"); mkdirSync(providerTemp, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(project, "requirements.md"), "# Requirements\nReviewed authority\n");
  writeFileSync(join(project, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = ["requirements.md"]\np3 = []\np4 = []\np5 = []\np6 = []\n[refs]\nFIXTURE-P2 = "requirements.md"\n[stageAuthorityRefs]\nR2 = ["FIXTURE-P2"]\n');
  if (Bun.spawnSync(["git", "-C", project, "add", "."]).exitCode !== 0) throw new Error("fixture staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const database = new Database(":memory:"); initializeSchema(database);
  const config = writeOrderConfig(state, { version: 5, repositoryRoots: [project], projectReferences: [] });
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, config);
  const owned = { root, runtime }; fixtures.push(owned);
  const instructions = readAgentInstructionsState(state);
  if (writeAgentInstructionsExpected(state, instructions.sha256, { ...instructions.configuration, projectSettings: [{ projectId: "fixture", repositoryRoot: project,
    defaultModel: { providerID: "fixture", id: "fixture" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [],
  }] }) === null) throw new Error("fixture instruction CAS failed");
  const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(externalFetch, { preconnect: () => { throw new Error("Unexpected external preconnect"); } }));
  restoreFetch.push(() => network.mockRestore());
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v2", title: "Accept research", concernIds: [] });
  const stage = variant === "GOVERNANCE" ? "R2" : "R1";
  updateWorkItemLifecycle(database, item.id, { stage, status: "ACTIVE", outcome: null });
  const baselineCommit = Bun.spawnSync(["git", "-C", project, "rev-parse", "HEAD"]).stdout.toString().trim(), settings = readAgentInstructionsState(state);
  const targetPath = `docs/order/work-items/${item.id}/research.md`, entryId = "event_00000000-0000-4000-8000-000000000099";
  let run = RunSchema.parse({ id: "run_00000000-0000-4000-8000-000000000001", workItemId: item.id, executionTaskId: null, stage, mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "RUNNING", attempt: 1, baselineCommit, contextHash: `sha256:${"0".repeat(64)}`, providerSessionId: null, terminalClassification: null, startedAt: "2026-12-16T00:00:00.000Z", endedAt: null });
  if (stage === "R2") {
    writeFileSync(join(project, targetPath), research);
    const output = await currentFileArtifact(runtime, item, targetPath, "R1", null), context = (await resolveStageContextState(runtime, item, "R1", true, output)).context;
    const prior = RunSchema.parse({ ...run, id: "run_00000000-0000-4000-8000-000000000002", stage: "R1", status: "COMPLETED", contextHash: context.contextHash, endedAt: run.startedAt }); storeRun(database, prior);
    const rootId = "event_00000000-0000-4000-8000-000000000098";
    appendRunEvent(runtime, prior.id, { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: prior.contextHash, entryEventId: rootId, initialEntry: true }, rootId);
    const completed = appendRunEvent(runtime, prior.id, { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: [output.id] });
    const passed = appendRunEvent(runtime, prior.id, { tag: "CONFORMANCE_PASSED", stage: "R1", outputArtifactRefIds: [output.id], contextHash: prior.contextHash, evidence: [] });
    appendRunEvent(runtime, prior.id, { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: rootId, from: "R1", to: "R2", cause: { tag: "CONFORMANCE", completionEventId: completed.id, conformanceEventId: passed.id } }, entryId);
    updateStoredRun(database, { ...prior, endedAt: new Date().toISOString() });
    const state = await resolveStageContextState(runtime, item, "R2", true);
    if (state.staleStage !== null) throw new Error(`fixture upstream authority is stale: ${state.staleStage}`);
    run = RunSchema.parse({ ...run, startedAt: new Date().toISOString(), contextHash: state.context.contextHash });
  }
  storeRun(database, run);
  appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage, mode: "INTERACTIVE", contextHash: run.contextHash, ...(stage === "R2" ? { entryEventId: entryId, initialEntry: true } : {}) });
  const method = selectProjectEffectiveMethod({ config: settings.configuration, projectId: item.projectId, repositoryRoot: project, kind: "CHANGE", stage, role: "STAGE", qa: false, concernIds: [], sha256Text }).method;
  recordInstructionBinding(runtime, run, { workItemId: item.id, approvalId: null, executionTaskId: null, baselineCommit, configurationSha256: settings.sha256, projectId: item.projectId, repositoryRoot: project, origin: "NEW_STAGE", methods: [toProjectMethod(method, item, [])] });
  let target: Extract<StageDecisionCommand["decision"], { tag: "ACCEPT" }>["target"];
  if (variant === "ARTIFACT") {
    writeFileSync(join(item.repositoryRoot, targetPath), research);
    target = { tag: "ARTIFACT", artifactRefId: (await currentFileArtifact(runtime, item, targetPath, "R1", null)).id };
    const prior = appendRunEvent(runtime, run.id, { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath, baseSha256: null, unifiedDiff: `--- /dev/null\n+++ b/${targetPath}\n@@ -0,0 +1,${research.trimEnd().split("\n").length} @@\n${patchBody}\n`, rationale: "Retained Research", supersedesProposalEventId: null });
    appendRunEvent(runtime, run.id, { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: prior.id, baseGitMode: null, postimageSha256: sha256Text(research) }); appendRunEvent(runtime, run.id, { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: prior.id, disposition: "ADOPTED", adoptedArtifactRefId: target.artifactRefId });
  } else if (variant === "GOVERNANCE") {
    target = { tag: "PROPOSAL", proposalEventId: appendRunEvent(runtime, run.id, { tag: "ARTIFACT_PROPOSAL_CREATED", role: "GOVERNANCE", authorityLayer: "P2", targetPath: "requirements.md", baseSha256: sha256Text("# Requirements\nReviewed authority\n"), unifiedDiff: "--- a/requirements.md\n+++ b/requirements.md\n@@ -1,2 +1,2 @@\n # Requirements\n-Reviewed authority\n+Changed authority\n", rationale: "Review separately", supersedesProposalEventId: null }).id };
  } else target = { tag: "PROPOSAL", proposalEventId: appendRunEvent(runtime, run.id, { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath,
    baseSha256: null, unifiedDiff: `--- /dev/null\n+++ b/${targetPath}\n@@ -0,0 +1,${research.trimEnd().split("\n").length} @@\n${patchBody}\n`, rationale: "Research", supersedesProposalEventId: null }).id };
  const outcome = appendRunEvent(runtime, run.id, { tag: "STAGE_OUTCOME_PROPOSED", completion: stage === "R1" ? { stage: "R1", outcome: "CONFIRMED" } : { stage: "R2", outcome: "ACCEPTED" } });
  appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL", text: "Review research", evidence: [] });
  if (variant === "QUESTION") {
    appendRunEvent(runtime, run.id, { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which requirement applies?" });
    run = { ...run, status: "WAITING_FOR_INPUT" }; updateStoredRun(database, run);
  }
  return { runtime, item, run, target, targetPath, outcome };
};

test("LC-P05 Accept binds exact outcome target and receipt", async () => {
  for (const variant of ["ARTIFACT", "PROPOSAL", "WRONG_TARGET", "QUESTION", "GOVERNANCE"] as const) {
    const { runtime, item, run, target, targetPath, outcome } = await fixture(variant);
    const before = loadRunEvents(runtime.database, run.id), bytes = existsSync(join(item.repositoryRoot, targetPath)) ? readFileSync(join(item.repositoryRoot, targetPath), "utf8") : null, owner = loadWorkItem(runtime.database, item.id), runs = loadRunsForWorkItem(runtime.database, item.id);
    const command: StageDecisionCommand = { expectedStage: run.stage as "R1" | "R2", expectedRunId: run.id, expectedRunEventSequence: before.length, decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: variant === "WRONG_TARGET" ? { tag: "PROPOSAL", proposalEventId: before[0]!.id } : target } };
    await expect(submitStageDecision(runtime, item.id, { ...command, expectedRunEventSequence: before.length - 1 })).rejects.toThrow();
    await expect(submitStageDecision(runtime, item.id, { ...command, decision: { ...command.decision as Extract<StageDecisionCommand["decision"], { tag: "ACCEPT" }>, outcomeEventId: before[0]!.id } })).rejects.toThrow();
    expect(loadRunEvents(runtime.database, run.id)).toEqual(before);
    if (variant === "WRONG_TARGET" || variant === "QUESTION" || variant === "GOVERNANCE") {
      await expect(submitStageDecision(runtime, item.id, command)).rejects.toThrow();
      expect(loadRunEvents(runtime.database, run.id)).toEqual(before); expect(loadWorkItem(runtime.database, item.id)).toEqual(owner); expect(loadRunsForWorkItem(runtime.database, item.id)).toEqual(runs);
      expect(existsSync(join(item.repositoryRoot, targetPath)) ? readFileSync(join(item.repositoryRoot, targetPath), "utf8") : null).toBe(bytes); expect(readFileSync(join(item.repositoryRoot, "requirements.md"), "utf8")).toBe("# Requirements\nReviewed authority\n");
      continue;
    }
    const receipt = await submitStageDecision(runtime, item.id, command);
    expect(receipt.event).toEqual({ tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: command.decision });
    expect(loadRunEvents(runtime.database, run.id).filter(value => value.event.tag === "STAGE_DECISION_RECORDED")).toEqual([receipt]);
    expect(readFileSync(join(item.repositoryRoot, targetPath), "utf8")).toBe(research);
    const linked = loadRunsForWorkItem(runtime.database, item.id).find(value => value.id !== run.id)!;
    expect(loadRunEvents(runtime.database, linked.id).find(value => value.event.tag === "STAGE_STARTED")?.event).toMatchObject({ continuedFromRunId: run.id, acceptedDecisionEventId: receipt.id });
    expect(loadWorkItem(runtime.database, item.id)).toMatchObject({ stage: "R1", status: "ACTIVE", outcome: null });
  }
}, 30_000);
