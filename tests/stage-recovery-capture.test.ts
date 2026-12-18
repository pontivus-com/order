import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { selectProjectEffectiveMethod } from "../src/core/agent-instructions.ts";
import { ProviderPreparedRequestSchema, ProviderSubmissionSchema, RunEventSchema, RunSchema, WorkItemSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { renderWorkItemSourceMarkdown } from "../src/core/work-item-source.ts";
import { recoverInterruptedRuns, stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { appendRunEvent } from "../src/daemon/run.ts";
import { recordInstructionBinding, toProjectMethod } from "../src/daemon/instruction-binding.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { writeRunEvidence } from "../src/daemon/run-evidence.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { recoverStageContinuation } from "../src/daemon/stage.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { openCodePromptId } from "../src/shell/opencode-turn.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions, storeApproval, storeArtifact, storeExecutionTask, storeRun, storeRunEvent, storeWorkItem, storeWorkItemDecision } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001", runId = "run_00000000-0000-4000-8000-000000000001";
const time = "2026-12-16T00:00:00.000Z", hash = `sha256:${"0".repeat(64)}`, humanId = "event_00000000-0000-4000-8000-000000000090";
const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
let restoreFetch = () => {};
afterEach(async () => {
  try {
    for (const { root, runtime } of fixtures.splice(0)) {
      try {
        for (const run of loadRunsForWorkItem(runtime.database, workId)) {
          if (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT") await cancelRun(runtime, run.id);
        }
        await stopCoordinatorScheduler(runtime);
      } finally { runtime.database.close(); rmSync(root, { recursive: true, force: true }); }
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
  const sequence = loadRunEvents(runtime.database, runId).length + 1;
  const value = RunEventSchema.parse({ id: `event_00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`, runId, sequence, occurredAt: time, event });
  storeRunEvent(runtime.database, value); return value;
};
const fixture = (mode: "OPEN" | "QUESTION" | "PROCESSING" | "DELIVERY_RETURN", currentPolicy = true) => {
  const root = mkdtempSync(join(tmpdir(), "order-recovery-capture-")), repositoryRoot = join(root, "project"), state = join(root, "state");
  mkdirSync(state, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", repositoryRoot]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(repositoryRoot, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "add", "pontivus-order.toml"]).exitCode !== 0) throw new Error("fixture manifest staging failed");
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", repositoryRoot, "rev-parse", "HEAD"]).stdout.toString().trim();
  const database = new Database(":memory:"); initializeSchema(database);
  const config = writeOrderConfig(state, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] });
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, config);
  fixtures.push({ root, runtime });
  const shipped = readAgentInstructionsState(state);
  const instructions = writeAgentInstructionsExpected(state, shipped.sha256, { ...shipped.configuration, projectSettings: [{
    projectId: "fixture", repositoryRoot, defaultModel: { providerID: "fixture", id: "fixture" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [],
  }] });
  if (instructions === null) throw new Error("fixture instruction CAS failed");
  const markdown = renderWorkItemSourceMarkdown({ formatVersion: 1, id: workId, projectId: "fixture", concernIds: [], schemaId: "change-v2" }, "Retained dialogue");
  const sourcePath = `docs/order/work-items/${workId}/work-request.md`; mkdirSync(dirname(join(repositoryRoot, sourcePath)), { recursive: true }); writeFileSync(join(repositoryRoot, sourcePath), markdown);
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot, title: "Retained dialogue", origin: "CREATED", schemaId: "change-v2", sourcePath, sourceSha256: sha256Text(markdown), derivedFromWorkItemId: null, stage: "R1", status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: time });
  const run = RunSchema.parse({ id: runId, workItemId: workId, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: mode === "DELIVERY_RETURN" ? "CANCELLED" : mode === "QUESTION" ? "WAITING_FOR_INPUT" : "RUNNING", attempt: 1, baselineCommit, contextHash: hash, providerSessionId: mode === "DELIVERY_RETURN" ? null : "retained-session", terminalClassification: null, startedAt: time, endedAt: mode === "DELIVERY_RETURN" ? time : null });
  storeWorkItem(database, item); storeRun(database, run);
  if (mode !== "PROCESSING") storeWorkItemDecision(database, { id: humanId, workItemId: workId, sequence: 1, occurredAt: time, sourceSha256: item.sourceSha256, event: { tag: "STAGE_DECISION_RECORDED", owningStage: "IDEA", decision: { tag: "START_RESEARCH" } } });
  const trigger = record(runtime, { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, ...(currentPolicy ? mode === "PROCESSING" ? { entryEventId: "event_00000000-0000-4000-8000-000000000001", initialEntry: true } : { entryEventId: null, initialEntry: false, humanDecisionId: humanId } : {}) });
  const selected = selectProjectEffectiveMethod({ config: instructions.configuration, kind: "CHANGE", stage: "R1", role: "STAGE", qa: false, projectId: "fixture", repositoryRoot, concernIds: [], sha256Text });
  const binding = recordInstructionBinding(runtime, run, { workItemId: workId, approvalId: null, executionTaskId: null, baselineCommit, configurationSha256: instructions.sha256, projectId: "fixture", repositoryRoot, origin: "NEW_STAGE", methods: [toProjectMethod(selected.method, item, [])] });
  if (mode !== "PROCESSING" && mode !== "DELIVERY_RETURN") record(runtime, mode === "OPEN" ? { tag: "AGENT_MESSAGE_FINAL", text: "Discuss the retained requirement.", evidence: [] } : { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which requirement applies?" });
  if (mode === "DELIVERY_RETURN") {
    const approvalId = "approval_00000000-0000-4000-8000-000000000001", taskId = "task_00000000-0000-4000-8000-000000000001";
    const planId = "artifact_00000000-0000-4000-8000-000000000001", readinessId = "artifact_00000000-0000-4000-8000-000000000002";
    for (const [id, role, name] of [[planId, "PLAN", "implementation-plan.md"], [readinessId, "R3", "readiness-review.md"]] as const) {
      const repositoryPath = `docs/order/work-items/${workId}/${name}`; writeFileSync(join(repositoryRoot, repositoryPath), "Retained signed material\n");
      storeArtifact(database, { id, workItemId: workId, repositoryPath, role, authorityLayer: null, sha256: sha256Text("Retained signed material\n"), gitCommit: baselineCommit });
    }
    storeApproval(database, { id: approvalId, workItemId: workId, baselineCommit, packageHash: hash, planArtifactRefId: planId, r3ArtifactRefId: readinessId, sourceSha256: hash, approvedBy: "Fixture human", approvedAt: time });
    storeExecutionTask(database, { id: taskId, approvalId, planTaskId: "task", objective: "Retained task", dependsOn: [], scope: ["src/**"], exclusions: [], acceptanceRefs: ["FIXTURE-FR"], changeSurface: ["src/main.ts"], gateIds: ["gate"], authorityRefs: ["FIXTURE-FR"], concernIds: ["fixture"], state: "BLOCKED" });
    const delivery = RunSchema.parse({ ...run, id: "run_00000000-0000-4000-8000-000000000002", stage: "EXECUTION", mode: "UNATTENDED", role: "BUILDER", executionTaskId: taskId }); storeRun(database, delivery);
    const evidence = writeRunEvidence(runtime, delivery.id, "source-return.json", new TextEncoder().encode(JSON.stringify({ priorSourceSha256: hash, sourceSha256: item.sourceSha256 })), "application/json");
    appendRunEvent(runtime, delivery.id, { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null, from: "EXECUTION", to: "R1", cause: { tag: "SIGNED_RETURN", approvalId, reason: "SOURCE_AUTHORITY_CHANGED", controllingRunEventId: null, candidateReviewEventId: null, evidence: [evidence] } });
    storeWorkItemDecision(database, { id: "event_00000000-0000-4000-8000-000000000091", workItemId: workId, sequence: 2, occurredAt: time, sourceSha256: item.sourceSha256, event: { tag: "STAGE_DECISION_RECORDED", owningStage: "EXECUTION", decision: { tag: "RETURN", returnTo: "R1", reason: "Human reanalysis" } } });
  }
  const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(externalFetch, { preconnect: () => { throw new Error("Unexpected external preconnect"); } })); restoreFetch = () => network.mockRestore();
  return { runtime, item, run, trigger, binding };
};

test("LC-R01 restart reuses settled dialogue without replay", async () => {
  for (const mode of ["OPEN", "QUESTION"] as const) {
    const { runtime, item, run, binding } = fixture(mode), before = loadRunEvents(runtime.database, runId), decisions = loadWorkItemDecisions(runtime.database, workId);
    await recoverInterruptedRuns(runtime);
    expect(loadRunEvents(runtime.database, runId)).toEqual(before);
    const successor = await recoverStageContinuation(runtime, workId);
    expect(successor).toMatchObject({ workItemId: workId, stage: "R1", status: "RUNNING", attempt: 2 });
    expect(loadRunEvents(runtime.database, successor!.id).find(({ event }) => event.tag === "STAGE_STARTED")?.event).toMatchObject({ continuedFromRunId: runId, entryEventId: null, initialEntry: false, humanDecisionId: humanId });
    expect(loadRunEvents(runtime.database, runId)).toEqual(before);
    expect(loadRun(runtime.database, runId)).toMatchObject({ ...run, status: "CANCELLED", endedAt: expect.any(String), providerSessionId: null });
    expect(loadRunsForWorkItem(runtime.database, workId)).toHaveLength(2);
    expect(loadWorkItem(runtime.database, workId)).toEqual(item); expect(loadWorkItemDecisions(runtime.database, workId)).toEqual(decisions);
    expect(loadRunsForWorkItem(runtime.database, workId).every(value => value.stage === item.stage)).toBe(true);
    expect(loadRunsForWorkItem(runtime.database, workId).flatMap(value => loadRunEvents(runtime.database, value.id)).filter(({ event }) => event.tag === "STAGE_ENTRY_RECORDED" || event.tag === "STAGE_DECISION_RECORDED")).toEqual([]);
    expect(before.flatMap(({ event }) => event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" ? event.evidence : [])).toContainEqual(binding);
  }
  const f = fixture("DELIVERY_RETURN", false), before = loadRunsForWorkItem(f.runtime.database, workId), events = before.flatMap(value => loadRunEvents(f.runtime.database, value.id)), decisions = loadWorkItemDecisions(f.runtime.database, workId);
  const replacement = await recoverStageContinuation(f.runtime, workId);
  expect(replacement).toBeNull();
  expect(loadRunsForWorkItem(f.runtime.database, workId)).toEqual(before);
  expect(before.flatMap(value => loadRunEvents(f.runtime.database, value.id))).toEqual(events);
  expect(loadWorkItem(f.runtime.database, workId)).toEqual(f.item); expect(loadWorkItemDecisions(f.runtime.database, workId)).toEqual(decisions);
});

test("LC-R02 capture ordering separates uninvoked and interrupted turns", async () => {
  for (const status of ["UNINVOKED", "CONFIRMED", "UNCONFIRMED", "NO_SUBMISSION", "OLD_POLICY"] as const) {
    const { runtime, run, trigger, binding } = fixture("PROCESSING", status !== "OLD_POLICY"), promptId = openCodePromptId(run, trigger.id);
    if (status !== "UNINVOKED" && status !== "OLD_POLICY") {
      const request = writeRunEvidence(runtime, runId, `provider/${promptId}/request.txt`, new TextEncoder().encode("Retained productive prompt"), "text/plain");
      const prepared = ProviderPreparedRequestSchema.parse({ version: 2, kind: "PRODUCTIVE", runId, triggeringRunEventId: trigger.id, providerSessionId: run.providerSessionId, promptId, rootRunId: runId, bindingSha256: binding.sha256, admittedModel: { providerID: "fixture", id: "fixture" }, request });
      const ref = writeRunEvidence(runtime, runId, `provider/${promptId}/prepared.json`, new TextEncoder().encode(JSON.stringify(prepared)), "application/json");
      record(runtime, { tag: "PROVIDER_DIAGNOSTICS_RECORDED", evidence: [request, ref] });
      if (status !== "NO_SUBMISSION") {
        const submission = ProviderSubmissionSchema.parse({ version: 2, runId, promptId, status, preparedSha256: ref.sha256 });
        const submitted = writeRunEvidence(runtime, runId, `provider/${promptId}/${status === "CONFIRMED" ? "submitted" : "submission-unconfirmed"}.json`, new TextEncoder().encode(JSON.stringify(submission)), "application/json");
        record(runtime, { tag: "PROVIDER_DIAGNOSTICS_RECORDED", evidence: [submitted] });
      }
    }
    const before = loadRunEvents(runtime.database, runId), result = await recoverStageContinuation(runtime, workId);
    if (status === "UNINVOKED") {
      expect(result).toMatchObject({ workItemId: workId, stage: "R1", attempt: 2 });
      expect(loadRunEvents(runtime.database, result!.id).find(({ event }) => event.tag === "STAGE_STARTED")?.event).toMatchObject({ continuedFromRunId: runId });
    } else {
      expect(result).toBeNull(); expect(loadRunsForWorkItem(runtime.database, workId)).toHaveLength(1);
      expect(loadRun(runtime.database, runId)).toMatchObject({ status: "FAILED", terminalClassification: "COORDINATOR_INTERRUPTED", providerSessionId: null });
    }
    expect(loadRunEvents(runtime.database, runId)).toEqual(before);
  }
});
