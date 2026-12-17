import { expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ArtifactRefSchema, RunEventSchema, type RunEventPayload, RunSchema, WorkItemSchema } from "../src/core/contracts.ts";
import { renderWorkItemSourceMarkdown } from "../src/core/work-item-source.ts";
import { activateSavedOpenCodeAccount, cancelSavedOpenCodeAccountLogin, startSavedOpenCodeAccountLogin } from "../src/daemon/opencode-account.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeArtifact, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001", r1Id = "run_00000000-0000-4000-8000-000000000001", r2Id = "run_00000000-0000-4000-8000-000000000002";
const first = "event_00000000-0000-4000-8000-000000000001", completed = "event_00000000-0000-4000-8000-000000000003", passed = "event_00000000-0000-4000-8000-000000000004", entry = "event_00000000-0000-4000-8000-000000000005", final = "event_00000000-0000-4000-8000-000000000007";
const artifactId = "artifact_00000000-0000-4000-8000-000000000001", hash = "sha256:" + "a".repeat(64), time = "2026-12-16T00:00:00.000Z";
const connections = [
  { type: "credential", id: "fixture-a", label: "Fixture A", method: "oauth" },
  { type: "credential", id: "fixture-b", label: "Fixture B", method: "oauth" },
];
let switched = false;
const providerHttp = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input)), method = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (url.hostname !== "127.0.0.1") throw new Error("Unexpected external fixture host");
  if (method === "GET" && url.pathname === "/api/info") return Response.json({ version: "2.4.4", pid: 1, urls: [], paths: { tmp: tmpdir() } });
  if (method === "GET" && url.pathname === "/api/integration") return Response.json({ data: [{ id: "opencode", name: "OpenCode" }] });
  if (method === "GET" && url.pathname === "/api/integration/opencode") return Response.json({ data: { id: "opencode", name: "OpenCode", methods: [], connections: switched ? [connections[1], connections[0]] : connections } });
  if (method === "POST" && url.pathname === "/api/integration/opencode/connect/oauth") return Response.json({ data: { attemptID: "fixture-login", url: "https://opencode.ai/console/fixture", instructions: "Fixture login", mode: "auto", time: { created: Date.now(), expires: Date.now() + 60_000 } } });
  if (method === "GET" && url.pathname === "/api/integration/opencode/connect/oauth/fixture-login") return Response.json({ data: { status: "pending" } });
  if (method === "DELETE" && url.pathname === "/api/integration/opencode/connect/oauth/fixture-login") return new Response(null, { status: 204 });
  if (method === "POST" && url.pathname === "/api/credential/fixture-b/activate") { switched = true; return new Response(null, { status: 204 }); }
  throw new Error(`Unexpected external fixture request ${method} ${url.pathname}`);
};
const fixture = () => {
  switched = false;
  const root = mkdtempSync(join(tmpdir(), "order-account-switch-")), repositoryRoot = join(root, "project");
  const database = new Database(":memory:"); initializeSchema(database);
  try {
  if (Bun.spawnSync(["git", "init", "-q", repositoryRoot]).exitCode !== 0) throw new Error("Fixture Git initialization failed");
  mkdirSync(join(repositoryRoot, "docs/order/work-items", workId), { recursive: true });
  writeFileSync(join(repositoryRoot, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  const source = renderWorkItemSourceMarkdown({ formatVersion: 1, id: workId, projectId: "fixture", concernIds: [], schemaId: "change-v2" }, "Account switch");
  writeFileSync(join(repositoryRoot, `docs/order/work-items/${workId}/work-request.md`), source);
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "add", "pontivus-order.toml"]).exitCode !== 0) throw new Error("Fixture Git staging failed");
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("Fixture Git commit failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", repositoryRoot, "rev-parse", "HEAD"]).stdout.toString().trim();
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot, title: "Account switch", origin: "CREATED", schemaId: "change-v2", sourcePath: `docs/order/work-items/${workId}/work-request.md`, sourceSha256: sha256Text(source), derivedFromWorkItemId: null, stage: "R2", status: "BLOCKED", outcome: null, concernIds: [], archived: false, createdAt: time });
  const r1 = RunSchema.parse({ id: r1Id, workItemId: workId, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "COMPLETED", attempt: 1, baselineCommit, contextHash: hash, providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: time });
  const r2 = RunSchema.parse({ ...r1, id: r2Id, stage: "R2", status: "RUNNING", attempt: 2, endedAt: null });
  storeWorkItem(database, item); storeRun(database, r1); storeRun(database, r2);
  storeArtifact(database, ArtifactRefSchema.parse({ id: artifactId, workItemId: workId, repositoryPath: `docs/order/work-items/${workId}/research.md`, role: "R1", authorityLayer: null, sha256: hash, gitCommit: baselineCommit }));
  const r1Events: readonly RunEventPayload[] = [
    { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: first, initialEntry: true },
    { tag: "AGENT_MESSAGE_FINAL", text: "Confirmed retained research.", evidence: [] },
    { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: [artifactId] },
    { tag: "CONFORMANCE_PASSED", stage: "R1", outputArtifactRefIds: [artifactId], contextHash: hash, evidence: [] },
    { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: first, from: "R1", to: "R2", cause: { tag: "CONFORMANCE", completionEventId: completed, conformanceEventId: passed } },
  ];
  const r2Events: readonly RunEventPayload[] = [
    { tag: "STAGE_STARTED", stage: "R2", mode: "INTERACTIVE", contextHash: hash, entryEventId: entry, initialEntry: true },
    { tag: "AGENT_MESSAGE_FINAL", text: "Requirements remain open.", evidence: [] },
    { tag: "STAGE_CONTINUATION_HELD", operation: { tag: "LINKED", predecessorRunId: r2Id, predecessorEventId: final }, classification: "PRECONDITION_FAILED", detail: `source is missing for WorkItem ${workId}`, evidence: [] },
  ];
  for (const [runId, payloads, offset] of [[r1Id, r1Events, 0], [r2Id, r2Events, 5]] as const) payloads.forEach((payload, index) => storeRunEvent(database, RunEventSchema.parse({ id: "event_00000000-0000-4000-8000-" + String(offset + index + 1).padStart(12, "0"), runId, sequence: index + 1, occurredAt: time, event: payload })));
  const runtime = createCoordinatorRuntime(database, join(root, "state"), { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] });
  return { root, database, runtime, r1, r2 };
  } catch (error) { database.close(); rmSync(root, { recursive: true, force: true }); throw error; }
};

// Real pinned process lifecycle; only its SDK HTTP control responses are external fixture data.
// Login and concurrent-mutation exclusions are established through native commands.
test("LC-A02 settled ownership permits only exact account CAS", async () => {
  const { root, database, runtime, r1, r2 } = fixture(), fetchStub = spyOn(globalThis, "fetch").mockImplementation(Object.assign(providerHttp, { preconnect: () => { throw new Error("Unexpected external preconnect"); } }));
  try {
    await expect(activateSavedOpenCodeAccount(runtime, "fixture-b", { expectedActiveAccountId: "fixture-a" })).rejects.toThrow("ACTIVE_RUN");
    await submitStageDecision(runtime, workId, { expectedStage: "R2", expectedApprovalId: null, expectedDecisionSequence: 0,
      expectedSourceSha256: loadWorkItem(database, workId)!.sourceSha256, expectedRunId: r2Id, expectedRunEventSequence: 3,
      decision: { tag: "RETURN", returnTo: "R1", reason: "Revisit research" } });
    expect(loadRun(database, r1Id)).toEqual(r1);
    expect(loadRun(database, r2Id)).toMatchObject({ ...r2, status: "CANCELLED", providerSessionId: null, endedAt: expect.any(String) });
    expect(loadRunsForWorkItem(database, workId).map(run => run.id)).toEqual([r1Id, r2Id]);
    expect(loadWorkItem(database, workId)).toMatchObject({ stage: "R1", status: "ACTIVE" });
    expect(loadRunEvents(database, r2Id).at(-1)?.event).toMatchObject({ tag: "STAGE_CONTINUATION_HELD", operation: { tag: "LINKED" } });
    const settled = { runs: loadRunsForWorkItem(database, workId), events: [...loadRunEvents(database, r1Id), ...loadRunEvents(database, r2Id)], item: loadWorkItem(database, workId), config: structuredClone(runtime.config) };
    const login = await startSavedOpenCodeAccountLogin(runtime, { label: "Fixture login" });
    await expect(activateSavedOpenCodeAccount(runtime, "fixture-b", { expectedActiveAccountId: "fixture-a" })).rejects.toThrow("LOGIN_ATTEMPT_ACTIVE");
    await cancelSavedOpenCodeAccountLogin(runtime, login.id);
    await expect(activateSavedOpenCodeAccount(runtime, "fixture-b", { expectedActiveAccountId: "fixture-b" })).rejects.toThrow("active account changed");
    const activation = activateSavedOpenCodeAccount(runtime, "fixture-b", { expectedActiveAccountId: "fixture-a" });
    await expect(activateSavedOpenCodeAccount(runtime, "fixture-b", { expectedActiveAccountId: "fixture-a" })).rejects.toThrow("ACCOUNT_MUTATION_ACTIVE");
    const result = await activation;
    expect(result).toEqual({ activeAccountId: "fixture-b", accounts: [{ id: "fixture-b", label: "Fixture B", active: true, status: { status: "READY" } }, { id: "fixture-a", label: "Fixture A", active: false, status: { status: "READY" } }], mutationBlockers: [] });
    expect({ runs: loadRunsForWorkItem(database, workId), events: [...loadRunEvents(database, r1Id), ...loadRunEvents(database, r2Id)], item: loadWorkItem(database, workId), config: runtime.config }).toEqual(settled);
  } finally {
    try { for (const control of runtime.activeAccountControls) await control.process.terminate(); }
    finally { fetchStub.mockRestore(); database.close(); rmSync(root, { recursive: true, force: true }); }
  }
}, 180_000);
