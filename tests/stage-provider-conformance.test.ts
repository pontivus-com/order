import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stageRunInteraction } from "../src/core/stage-admission.ts";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { startStageRun, submitRunInput, submitStageDecision } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { initializeSchema, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem } from "../src/shell/sqlite.ts";

type Variant = "positive" | "no-accept" | "wrong-output" | "stale-output" | "missing-pass" | "coverage";
const fixtures: { root: string; runtime: CoordinatorRuntime; restore: () => void }[] = [];
afterEach(async () => { for (const { root, runtime, restore } of fixtures.splice(0).reverse()) { try { await stopCoordinatorScheduler(runtime); } finally { restore(); runtime.database.close(); rmSync(root, { recursive: true, force: true }); } } });
const fixture = async (variant: Variant) => {
  const root = mkdtempSync(join(tmpdir(), "order-provider-conformance-")), project = join(root, "project"), state = join(root, "state"), sdkTmp = join(root, "sdk-tmp");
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
  let targetPath = "";
  const research = stageTemplateForSchema("change-v2", "R1")!, lines = research.trimEnd().split("\n");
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
        let payloads: unknown[];
        if (id === "fixture-session-1" && variant === "coverage" && session.idle === 1) payloads = [{ tag: "HUMAN_INPUT_REQUESTED", category: "AUTHORITY_DECISION", question: "Confirm that the current canonical request already owns the intent" }, { tag: "AGENT_MESSAGE_FINAL", text: "Awaiting exact authority confirmation", evidence: [] }];
        else if (id === "fixture-session-1" && variant === "no-accept") payloads = [{ tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: ["artifact_00000000-0000-4000-8000-000000000099"] }, { tag: "AGENT_MESSAGE_FINAL", text: "Provider cannot grant consent", evidence: [] }];
        else if (id === "fixture-session-1") payloads = [
          { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath, baseSha256: null, unifiedDiff: `--- /dev/null\n+++ b/${targetPath}\n@@ -0,0 +1,${lines.length} @@\n${lines.map(line => `+${line}`).join("\n")}\n`, rationale: "Review Research", supersedesProposalEventId: null },
          { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } }, { tag: "AGENT_MESSAGE_FINAL", text: "Review this Research and CONFIRMED outcome", evidence: [] },
        ];
        else if (session.text.includes("Order lifecycle stage: R1")) {
          const bindings = JSON.parse(session.text.match(/Coordinator-owned completion bindings: (\[[^\n]*\])/)?.[1] ?? "[]") as { id: string }[];
          if (bindings.length !== 1) throw new Error("Fixture requires exactly one wire-offered completion identity");
          if (variant === "stale-output") writeFileSync(join(project, targetPath), research + "\nMaterial changed after the prompt\n");
          payloads = [
            ...(variant === "missing-pass" ? [] : [{ tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: [variant === "wrong-output" ? "artifact_00000000-0000-4000-8000-000000000099" : bindings[0]!.id] }]),
            ...(variant === "coverage" ? [] : [{ tag: "AGENT_MESSAGE_FINAL", text: "The exact current source and adopted Research cover the selected input; no new authority is introduced", evidence: [] }]),
          ];
        } else payloads = [{ tag: "AGENT_MESSAGE_FINAL", text: "Next stage remains open", evidence: [] }];
        return Response.json({ data: [{ type: "user", id: session.promptId }, { type: "assistant", id: `reply-${session.idle}`, model: { providerID: "fixture", id: "fixture" }, content: [{ type: "text", text: JSON.stringify(payloads) }] }] });
      }
    }
    throw new Error(`Unexpected external request: ${method} ${path}`);
  }, { preconnect: () => { throw new Error("Unexpected external preconnect"); } }));
  fixtures.push({ root, runtime, restore: () => network.mockRestore() });
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v2", title: "Conformance", concernIds: [] });
  targetPath = `docs/order/work-items/${item.id}/research.md`;
  const run = await startStageRun(runtime, item.id, { mode: "INTERACTIVE" });
  const deadline = Date.now() + 5_000;
  while (stageRunInteraction(loadRun(database, run.id), loadRunEvents(database, run.id)).tag === "PROCESSING" && Date.now() < deadline) await Bun.sleep(5);
  await Bun.sleep(5);
  if (variant === "coverage") {
    const question = loadRunEvents(database, run.id).find(({ event }) => event.tag === "HUMAN_INPUT_REQUESTED");
    if (!question) throw new Error("Fixture requires its actual authority question");
    await submitRunInput(runtime, run.id, "The current canonical request is authoritative; no new intent", question.id);
    const answeredDeadline = Date.now() + 5_000;
    while (stageRunInteraction(loadRun(database, run.id), loadRunEvents(database, run.id)).tag === "PROCESSING" && Date.now() < answeredDeadline) await Bun.sleep(5);
    await Bun.sleep(5);
  }
  return { runtime, item, run };
};

test("LC-B03 conformance settles only the exact accepted output", async () => {
  for (const variant of ["positive", "no-accept", "wrong-output", "stale-output", "missing-pass", "coverage"] as const) {
    const { runtime, item, run } = await fixture(variant), database = runtime.database, before = loadRunEvents(database, run.id);
    if (variant === "no-accept") {
      expect(loadWorkItem(database, item.id)).toMatchObject({ stage: "R1", status: "ACTIVE" });
      expect(before.filter(({ event }) => ["CONFORMANCE_PASSED", "STAGE_DECISION_RECORDED", "STAGE_ENTRY_RECORDED"].includes(event.tag))).toEqual([]);
    } else {
      const outcome = before.find(({ event }) => event.tag === "STAGE_OUTCOME_PROPOSED")!, proposal = before.find(({ event }) => event.tag === "ARTIFACT_PROPOSAL_CREATED")!;
      const accepted = await submitStageDecision(runtime, item.id, { expectedStage: "R1", expectedRunId: run.id, expectedRunEventSequence: before.at(-1)!.sequence, decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: { tag: "PROPOSAL", proposalEventId: proposal.id } } });
      const child = loadRunsForWorkItem(database, item.id).find(value => value.stage === "R1" && value.id !== run.id)!, deadline = Date.now() + 5_000;
      while (stageRunInteraction(loadRun(database, child.id), loadRunEvents(database, child.id)).tag === "PROCESSING" && Date.now() < deadline) await Bun.sleep(5);
      await Bun.sleep(5);
      const prior = loadRunEvents(database, run.id), completed = loadRunEvents(database, child.id), adopted = prior.find(({ event }) => event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED")!;
      expect(prior.filter(({ event }) => event.tag === "STAGE_DECISION_RECORDED")).toEqual([accepted]);
      expect(prior.filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED")).toEqual([adopted]);
      if (variant === "positive") {
        expect(loadWorkItem(database, item.id)).toMatchObject({ stage: "R2", status: "ACTIVE" });
        expect(completed).toContainEqual(expect.objectContaining({ event: expect.objectContaining({ tag: "CONFORMANCE_PASSED", stage: "R1", outputArtifactRefIds: adopted.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ? [adopted.event.adoptedArtifactRefId] : [] }) }));
        expect(completed).toContainEqual(expect.objectContaining({ event: expect.objectContaining({ tag: "STAGE_ENTRY_RECORDED", from: "R1", to: "R2" }) }));
      } else { expect(loadWorkItem(database, item.id)).toMatchObject({ stage: "R1" }); expect(completed.filter(({ event }) => event.tag === "CONFORMANCE_PASSED" || event.tag === "STAGE_ENTRY_RECORDED")).toEqual([]); }
    }
    await stopCoordinatorScheduler(runtime);
  }
}, 60_000);
