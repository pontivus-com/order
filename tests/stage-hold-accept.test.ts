import {storeLifecycleRevision, selectedLifecycleRevision} from "../src/shell/lifecycle-revisions.ts";
import {prepareOutputContext,storeOutputDependencies} from "../src/daemon/authority.ts";
import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { selectProjectEffectiveMethod } from "../src/core/agent-instructions.ts";
import { RunEventSchema, RunSchema, WorkItemSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { ordinaryStageStartIsAdmitted } from "../src/core/stage-admission.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { reconcilePendingArtifactProposals } from "../src/daemon/proposal-publication.ts";
import { recordInstructionBinding, toProjectMethod } from "../src/daemon/instruction-binding.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { startStageRun, submitRunInput, submitStageDecision } from "../src/daemon/stage.ts";
import { saveWorkItemSource } from "../src/daemon/work-item-source.ts";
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
const fixture = async () => {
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
  const source = join(repositoryRoot,"pontivus-order.toml"), markdown = readFileSync(source, "utf8");
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot, title: "Accepted research", origin: "CREATED", schemaId: "change-v3", sourceRevisionId: "artifact_00000000-0000-4000-8000-000000000081", derivedFromWorkItemId: null, stage: "R1", status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: time });
  const run = RunSchema.parse({ id: runId, workItemId: workId, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "RUNNING", attempt: 1, baselineCommit, contextHash: hash, providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: null }); database.transaction(() => storeWorkItem(database, item, { formatVersion: 2, projectId: "fixture", schemaId: "change-v3", title: "Accepted research", concernIds: [], body: { outcome: "Accepted research" } }))(); storeRun(database, run);
  const startedId = `event_${randomUUID()}`; storeRunEvent(database, RunEventSchema.parse({ id: startedId, runId, sequence: 1, occurredAt: time, event: { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: startedId, initialEntry: true } }));
  const selected = selectProjectEffectiveMethod({ config: instructions.configuration, kind: "CHANGE", stage: "R1", role: "STAGE", qa: false, projectId: "fixture", repositoryRoot, concernIds: [], sha256Text });
  recordInstructionBinding(runtime, run, { workItemId: workId, approvalId: null, executionTaskId: null, baselineCommit, configurationSha256: instructions.sha256, projectId: "fixture", repositoryRoot, origin: "NEW_STAGE", methods: [toProjectMethod(selected.method, item, [])] });
  const targetPath = `docs/order/work-items/${workId}/research.md`;
  const researchContent = {authorityRefs: [], body: {narrative: "Research"}, formatVersion: 2} as const;
  const candidate = {id: "artifact_00000000-0000-4000-8000-000000000083", workItemId: item.id, role: "R1", sha256: sha256Text(JSON.stringify(researchContent))} as const;
  const context = await prepareOutputContext(runtime,item,"R1",candidate,new TextEncoder().encode(JSON.stringify(researchContent)));
  database.transaction(() => storeLifecycleRevision(database,candidate,null,researchContent,storeOutputDependencies(runtime,item,candidate,context)))();
  const proposal = record(runtime, { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, target:{kind:"LIFECYCLE",expectedBaseRevisionId:null,candidateRevisionId:candidate.id}, rationale: "Review Research", supersedesProposalEventId: null });
  const outcome = record(runtime, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } }); record(runtime, { tag: "AGENT_MESSAGE_FINAL", text: "Review the proposed Research document.", evidence: [] });
  unlinkSync(source);
  const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(externalFetch, { preconnect: () => { throw new Error("Unexpected external preconnect"); } })); restoreFetch = () => network.mockRestore();
  return { runtime, item, run, source, markdown, proposal, outcome, targetPath };
};

test("LC-H03 accepted preparation hold retains original consent", async () => {
  const f = await fixture(), database = f.runtime.database, before = loadRunEvents(database, runId);
  const target = join(f.item.repositoryRoot, f.targetPath); writeFileSync(f.source, f.markdown);
  await expect(submitStageDecision(f.runtime, workId, { expectedStage: "R1", expectedDecisionSequence: 0,
    expectedSourceRevisionId: f.item.sourceRevisionId, expectedApprovalId: null, expectedRunId: runId, expectedRunEventSequence: before.length,
    decision: { tag: "ACCEPT", completion: { stage: "R1", outcome: "CONFIRMED" }, target: { tag: "PROPOSAL", proposalEventId: f.proposal.id } } },
    () => {throw Error("Lost response after atomic acceptance");})).rejects.toThrow("Lost response after atomic acceptance");
  const receipts = loadWorkItemDecisions(database, workId), retainedRuns = loadRunsForWorkItem(database, workId);
  expect(receipts).toHaveLength(1);
  expect(receipts[0]?.event).toEqual({ tag: "STAGE_DECISION_RECORDED", owningStage: "R1", stageRunEntry: true, decision: { tag: "ACCEPT", completion: { stage: "R1", outcome: "CONFIRMED" }, target: { tag: "PROPOSAL", proposalEventId: f.proposal.id } } });
  expect(loadWorkItem(database, workId)).toMatchObject({ stage: "R2", status: "ACTIVE" });
  expect(existsSync(target)).toBe(false); expect(retainedRuns).toHaveLength(1);
  const committed=loadRunEvents(database,runId);
  await reconcilePendingArtifactProposals(f.runtime); await reconcilePendingArtifactProposals(f.runtime);
  const after = loadRunEvents(database, runId);
  expect(after).toEqual(committed); expect(after.slice(0, before.length)).toEqual([...before]);
  expect(after.filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED")).toHaveLength(1);
  expect(after.filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED")).toHaveLength(1);
  expect(after.at(-1)?.event).toMatchObject({ tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", disposition: "ADOPTED", proposalEventId: f.proposal.id });
  expect(selectedLifecycleRevision(database,workId,"R1")?.content).toEqual({authorityRefs:[],body:{narrative:"Research"},formatVersion:2});
  expect(loadWorkItemDecisions(database, workId)).toEqual(receipts); expect(loadRunsForWorkItem(database, workId)).toEqual(retainedRuns);
  expect(loadWorkItem(database, workId)).toMatchObject({ stage: "R2", status: "ACTIVE" });
  expect(ordinaryStageStartIsAdmitted(loadWorkItem(database, workId)!, retainedRuns, after, receipts)).toBe(true);
});

test("LC-H04 accepted hold rejects competing mutation", async () => {
  const f = await fixture(), database = f.runtime.database;
  writeFileSync(f.source, f.markdown);
  let competing: Promise<unknown> | undefined;
  await submitStageDecision(f.runtime, workId, { expectedStage: "R1", expectedApprovalId: null, expectedDecisionSequence: 0,
    expectedSourceRevisionId: f.item.sourceRevisionId, expectedRunId: runId, expectedRunEventSequence: loadRunEvents(database, runId).length,
    decision: { tag: "ACCEPT", completion: { stage: "R1", outcome: "CONFIRMED" }, target: { tag: "PROPOSAL", proposalEventId: f.proposal.id } } }, () => {
      const content={formatVersion:2,schemaId:"change-v3",projectId:"fixture",title:"Accepted research",concernIds:[],body:{outcome:"Competing source"}} as const;
      competing=saveWorkItemSource(f.runtime,workId,{expectedBaseRevisionId:f.item.sourceRevisionId,content}).catch(error=>error);
    });
  expect(await competing).toEqual(new TypeError("WORKITEM_MUTATION_IN_PROGRESS"));
  const before = { item: loadWorkItem(database, workId), runs: loadRunsForWorkItem(database, workId), events: loadRunEvents(database, runId) };
  await expect(submitRunInput(f.runtime, runId, "Competing input", null)).rejects.toThrow();
  await expect(cancelRun(f.runtime, runId)).rejects.toThrow();
  await expect(startStageRun(f.runtime, workId, { mode: "INTERACTIVE", expectedTerminalRunId: runId })).rejects.toThrow();
  expect(loadWorkItem(database,workId).sourceRevisionId).toBe(f.item.sourceRevisionId);
  expect({ item: loadWorkItem(database, workId), runs: loadRunsForWorkItem(database, workId), events: loadRunEvents(database, runId) }).toEqual(before);
});
