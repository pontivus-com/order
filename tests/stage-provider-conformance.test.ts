import {storeLifecycleRevision, selectLifecycleRevision} from "../src/shell/lifecycle-revisions.ts";
import {sha256Text} from "../src/shell/runtime.ts";
import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunSchema, type Run } from "../src/core/contracts.ts";
import { stageRunInteraction } from "../src/core/stage-admission.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { appendRunEvent } from "../src/daemon/run.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { initializeSchema, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions, storeRun, updateWorkItemLifecycle } from "../src/shell/sqlite.ts";

type Variant = "outcome" | "question" | "old-consent";
const fixtures: { root: string; runtime: CoordinatorRuntime; restore: () => void }[] = [];
afterEach(async () => { for (const { root, runtime, restore } of fixtures.splice(0).reverse()) { try { await stopCoordinatorScheduler(runtime); } finally { restore(); runtime.database.close(); rmSync(root, { recursive: true, force: true }); } } });
const fixture = async (variant: Variant) => {
  const root = mkdtempSync(join(tmpdir(), "order-provider-consent-")), project = join(root, "project"), state = join(root, "state"), sdkTmp = join(root, "sdk-tmp");
  mkdirSync(state, { mode: 0o700 }); mkdirSync(sdkTmp, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(project, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", project, "add", "."]).exitCode !== 0) throw new Error("fixture staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const database = new Database(":memory:"); initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, writeOrderConfig(state, { version: 5, repositoryRoots: [project], projectReferences: [] }));
  const instructions = readAgentInstructionsState(state);
  if (writeAgentInstructionsExpected(state, instructions.sha256, { ...instructions.configuration, projectSettings: [{ projectId: "fixture", repositoryRoot: project, defaultModel: { providerID: "fixture", id: "fixture" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [] }] }) === null) throw new Error("fixture instruction CAS failed");
  const sessions = new Map<string, { permissions: unknown[]; idle: number; promptId: string; text: string }>();
  let artifactId = "";
  const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init), url = new URL(request.url), path = url.pathname, method = request.method;
    if (url.hostname !== "127.0.0.1") throw new Error("Unexpected external fixture host");
    switch (`${method} ${path}`) {
      case "GET /api/info": return Response.json({ version: "2.4.4", pid: 1, urls: [], paths: { tmp: sdkTmp } });
      case "GET /api/integration": return Response.json({ data: [{ id: "opencode", name: "OpenCode" }] });
      case "GET /api/integration/opencode": return Response.json({ data: { id: "opencode", name: "OpenCode", methods: [], connections: [{ type: "credential", id: "fixture-account", label: "Fixture", method: "oauth" }] } });
      case "GET /api/plugin": return Response.json({ data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
      case "GET /api/model": return Response.json({ data: [{ id: "fixture", modelID: "fixture", providerID: "fixture", name: "Fixture", capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 }, cost: [], status: "active", enabled: true, limit: { context: 1024, output: 128 } }] });
      case "GET /api/skill": case "GET /api/mcp": return Response.json({ data: [] });
      case "GET /api/event": return new Response("", { headers: { "content-type": "text/event-stream" } });
      case "POST /api/session": { const id = `fixture-session-${sessions.size + 1}`; sessions.set(id, { permissions: [], idle: 0, promptId: "", text: "" }); return Response.json({ data: { id } }); }
    }
    const match = /^\/api\/session\/([^/]+)(.*)$/.exec(path), id = match?.[1] ?? "", session = sessions.get(id), suffix = match?.[2] ?? "";
    if (session) {
      if (method === "POST" && (suffix === "/model" || suffix === "/interrupt")) return new Response(null, { status: 204 });
      if (method === "PATCH" && suffix === "") { session.permissions = (await request.json()).permissions; return new Response(null, { status: 204 }); }
      if (method === "GET" && suffix === "") return Response.json({ data: { id, model: { providerID: "fixture", id: "fixture" }, permissions: session.permissions, time: { idle: session.idle }, ...(session.idle > 0 ? { outcome: "succeeded" } : {}) } });
      if (method === "POST" && suffix === "/prompt") { const body = await request.json(); session.promptId = body.id; session.text = body.text; session.idle++; return Response.json({ data: { id: body.id } }); }
      if (method === "GET" && suffix === "/context") {
        const payloads = !session.text.includes("Order lifecycle stage: R1") ? [{ tag: "AGENT_MESSAGE_FINAL", text: "Await human direction", evidence: [] }] : [
          variant === "question" ? { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Additional Research evidence required" }
            : variant === "outcome" ? { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } }
            : { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: [artifactId] },
          ...(variant === "question" ? [] : [{ tag: "AGENT_MESSAGE_FINAL", text: "AI assessment is not human phase direction", evidence: [] }]),
        ];
        return Response.json({ data: [{ type: "user", id: session.promptId }, { type: "assistant", id: `reply-${session.idle}`, model: { providerID: "fixture", id: "fixture" }, content: [{ type: "text", text: JSON.stringify(payloads) }] }] });
      }
    }
    throw new Error(`Unexpected external request: ${method} ${path}`);
  }, { preconnect: () => { throw new Error("Unexpected external preconnect"); } }));
  fixtures.push({ root, runtime, restore: () => network.mockRestore() });
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v3", title: "Human control", concernIds: [], body: { outcome: "Human control" } });
  const researchContent = {authorityRefs: [], body: {narrative: "Research"}, formatVersion: 2} as const;
  const artifact = {id: "artifact_00000000-0000-4000-8000-000000000083", workItemId: item.id, role: "R1", sha256: sha256Text(JSON.stringify(researchContent))} as const;
  database.transaction(() => { storeLifecycleRevision(database, artifact, null, researchContent, [item.sourceRevisionId]); selectLifecycleRevision(database, artifact, null); })();
  artifactId=artifact.id;
  if (variant !== "old-consent") await submitStageDecision(runtime, item.id, { expectedStage: "IDEA", expectedApprovalId: null, expectedDecisionSequence: 0, expectedSourceRevisionId: item.sourceRevisionId, expectedRunId: null, expectedRunEventSequence: 0, decision: { tag: "START_RESEARCH" } });
  let run: Run | undefined, beforeAssistance = 0;
  if (variant === "old-consent") {
    const baselineCommit = Bun.spawnSync(["git", "-C", project, "rev-parse", "HEAD"]).stdout.toString().trim(), time = "2026-12-16T00:00:00.000Z", hash = `sha256:${"0".repeat(64)}`;
    const prior = RunSchema.parse({ id: "run_00000000-0000-4000-8000-000000000001", workItemId: item.id, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "COMPLETED", attempt: 1, baselineCommit, contextHash: hash, providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: time }); storeRun(database, prior);
    const rootId = "event_00000000-0000-4000-8000-000000000011"; appendRunEvent(runtime, prior.id, { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: rootId, initialEntry: true }, rootId);
    const outcome = appendRunEvent(runtime, prior.id, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } });
    appendRunEvent(runtime, prior.id, { tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: { tag: "ARTIFACT", artifactRefId: artifactId } } });
    const completed = appendRunEvent(runtime, prior.id, { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: [artifactId] }), passed = appendRunEvent(runtime, prior.id, { tag: "CONFORMANCE_PASSED", stage: "R1", outputArtifactRefIds: [artifactId], contextHash: hash, evidence: [] });
    const entry = appendRunEvent(runtime, prior.id, { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: rootId, from: "R1", to: "R2", cause: { tag: "CONFORMANCE", completionEventId: completed.id, conformanceEventId: passed.id } });
    const requirements = RunSchema.parse({ ...prior, id: "run_00000000-0000-4000-8000-000000000002", stage: "R2", status: "RUNNING", endedAt: null }); storeRun(database, requirements);
    appendRunEvent(runtime, requirements.id, { tag: "STAGE_STARTED", stage: "R2", mode: "INTERACTIVE", contextHash: hash, entryEventId: entry.id, initialEntry: true }); appendRunEvent(runtime, requirements.id, { tag: "AGENT_MESSAGE_FINAL", text: "Human may return to Research", evidence: [] });
    updateWorkItemLifecycle(database, item.id, { stage: "R2", status: "ACTIVE", outcome: null });
    beforeAssistance = loadRunsForWorkItem(database, item.id).length;
    await submitStageDecision(runtime, item.id, { expectedStage: "R2", expectedApprovalId: null, expectedDecisionSequence: 0, expectedSourceRevisionId: item.sourceRevisionId, expectedRunId: requirements.id, expectedRunEventSequence: 2, decision: { tag: "RETURN", returnTo: "R1", reason: "Human requests a new Research review" } });
    expect(artifactId).toBe(artifact.id);
    run = loadRunsForWorkItem(database, item.id).at(-1);
  } else run = loadRunsForWorkItem(database, item.id).at(-1);
  const deadline = Date.now() + 5_000;
  while (run && stageRunInteraction(loadRun(database, run.id), loadRunEvents(database, run.id)).tag === "PROCESSING" && Date.now() < deadline) await Bun.sleep(5);
  return { runtime, item, run, beforeAssistance };
};

test("LC-B03 conformance settles only the exact accepted output", async () => {
  const observed = [];
  for (const variant of ["outcome", "question", "old-consent"] as const) {
    const { runtime, item, run, beforeAssistance } = await fixture(variant); await stopCoordinatorScheduler(runtime);
    const owner = loadWorkItem(runtime.database, item.id), events = run ? loadRunEvents(runtime.database, run.id) : [];
    observed.push({ variant, stage: owner.stage, status: owner.status, interaction: run ? stageRunInteraction(loadRun(runtime.database, run.id), events).tag : "NONE", assessment: events.filter(({ event }) => ["STAGE_COMPLETED", "STAGE_OUTCOME_PROPOSED", "HUMAN_INPUT_REQUESTED"].includes(event.tag)).map(({ event }) => event.tag), humanDecisions: events.filter(({ event }) => event.tag === "STAGE_DECISION_RECORDED").length, receipts: loadWorkItemDecisions(runtime.database, item.id).length, beforeAssistance, entries: events.filter(({ event }) => event.tag === "STAGE_ENTRY_RECORDED").length });
  }
  expect(observed).toEqual([
    { variant: "outcome", stage: "R1", status: "ACTIVE", interaction: "OPEN", assessment: ["STAGE_OUTCOME_PROPOSED"], humanDecisions: 0, receipts: 1, beforeAssistance: 0, entries: 0 },
    { variant: "question", stage: "R1", status: "ACTIVE", interaction: "REQUIRED_INPUT", assessment: ["HUMAN_INPUT_REQUESTED"], humanDecisions: 0, receipts: 1, beforeAssistance: 0, entries: 0 },
    { variant: "old-consent", stage: "R1", status: "ACTIVE", interaction: "CLOSED", assessment: ["STAGE_COMPLETED"], humanDecisions: 0, receipts: 1, beforeAssistance: 2, entries: 0 },
  ]);
}, 30_000);
