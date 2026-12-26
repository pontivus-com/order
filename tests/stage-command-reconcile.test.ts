import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { RunEventSchema, RunSchema, WorkItemSchema, type Run, type RunEventPayload } from "../src/core/contracts.ts";
import { renderWorkItemSourceMarkdown, stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { currentFileArtifact, resolveStageContextState } from "../src/daemon/authority.ts";
import { reconcileSources, reconcileStageAuthority, reconcileStageSave } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001";
const fixtures: { root: string; database: Database }[] = [];
afterEach(() => { for (const { root, database } of fixtures.splice(0)) { database.close(); rmSync(root, { recursive: true, force: true }); } });
const fixture = async (missing = true, stage: "R1" | "R2" = "R1", restored = false) => {
  const root = mkdtempSync(join(tmpdir(), "order-missing-source-")), repositoryRoot = join(root, "project");
  mkdirSync(join(root, "state"), { mode: 0o700 });
  const database = new Database(":memory:"); initializeSchema(database); fixtures.push({ root, database });
  const init = Bun.spawnSync(["git", "init", "-q", repositoryRoot]);
  if (init.exitCode !== 0) throw new Error("fixture Git initialization failed");
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--allow-empty", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture Git baseline failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", repositoryRoot, "rev-parse", "HEAD"]).stdout.toString().trim();
  writeFileSync(join(repositoryRoot, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  const sourcePath = `docs/order/work-items/${workId}/work-request.md`, source = join(repositoryRoot, sourcePath);
  const markdown = renderWorkItemSourceMarkdown({ formatVersion: 1, id: workId, projectId: "fixture", concernIds: [], schemaId: "change-v2" }, "Isolated request");
  mkdirSync(dirname(source), { recursive: true }); writeFileSync(source, markdown);
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot, title: "Isolated request", origin: "CREATED", schemaId: "change-v2", sourcePath, sourceSha256: sha256Text(markdown), derivedFromWorkItemId: null, stage, status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: "2026-12-16T00:00:00.000Z" });
  storeWorkItem(database, item);
  const runtime = createCoordinatorRuntime(database, join(root, "state"), { PATH: process.env.PATH }, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] });
  let run = RunSchema.parse({ id: "run_00000000-0000-4000-8000-000000000001", workItemId: workId, executionTaskId: null, stage, mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
    status: stage === "R2" ? "RUNNING" : "CANCELLED", attempt: 1, baselineCommit, contextHash: sha256Text("Fixture context"), providerSessionId: null, terminalClassification: null, startedAt: item.createdAt, endedAt: stage === "R2" ? null : item.createdAt });
  if (restored) {
    const path = `docs/order/work-items/${workId}/research.md`; writeFileSync(join(repositoryRoot, path), stageTemplateForSchema("change-v2", "R1")!);
    const output = await currentFileArtifact(runtime, item, path, "R1", null), context = (await resolveStageContextState(runtime, item, "R1", true, output)).context;
    const research = RunSchema.parse({ ...run, id: "run_00000000-0000-4000-8000-000000000002", stage: "R1", status: "COMPLETED", endedAt: run.startedAt, contextHash: context.contextHash }); storeRun(database, research);
    const payloads: readonly RunEventPayload[] = [
      { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: context.contextHash, entryEventId: "event_00000000-0000-4000-8000-000000000010", initialEntry: true },
      { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: [output.id] },
      { tag: "CONFORMANCE_PASSED", stage: "R1", outputArtifactRefIds: [output.id], contextHash: context.contextHash, evidence: [] },
      { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: "event_00000000-0000-4000-8000-000000000010", from: "R1", to: "R2", cause: { tag: "CONFORMANCE", completionEventId: "event_00000000-0000-4000-8000-000000000011", conformanceEventId: "event_00000000-0000-4000-8000-000000000012" } },
    ];
    payloads.forEach((event, index) => storeRunEvent(database, RunEventSchema.parse({ id: `event_00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}`, runId: research.id, sequence: index + 1, occurredAt: research.startedAt, event })));
    const state = await resolveStageContextState(runtime, item, "R2", true);
    if (state.staleStage !== null) throw new Error(`fixture authority is not restored: ${state.staleStage}`);
    run = RunSchema.parse({ ...run, contextHash: state.context.contextHash });
  }
  if (missing) unlinkSync(source);
  else {
    storeRun(database, run);
    record(database, run, { tag: "STAGE_STARTED", stage, mode: "INTERACTIVE", contextHash: run.contextHash, ...(restored ? { entryEventId: "event_00000000-0000-4000-8000-000000000013", initialEntry: true } : {}) });
    record(database, run, { tag: "AGENT_MESSAGE_FINAL", text: "Review this source", evidence: [] });
  }
  return { runtime, item, source, markdown, run, root };
};
const record = (database: Database, run: Run, event: RunEventPayload) => {
  const sequence = loadRunEvents(database, run.id).length + 1;
  const value = RunEventSchema.parse({ id: `event_00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`, runId: run.id, sequence, occurredAt: run.startedAt, event });
  storeRunEvent(database, value); return value;
};

test("LC-W05 missing source is diagnostic and cannot start a replacement", async () => {
  const { runtime, item, source } = await fixture();
  const result = await reconcileSources(runtime);
  expect(result).toEqual({ registered: [], updated: [], unchanged: [], diagnostics: [{ projectId: "fixture", path: null, workItemId: workId, code: "MISSING_SOURCE", detail: `source is missing for WorkItem ${workId}` }] });
  expect(loadWorkItem(runtime.database, workId)).toEqual(item);
  expect(loadRunsForWorkItem(runtime.database, workId)).toEqual([]);
  expect(existsSync(source)).toBe(false);
});

test("LC-W04 Save recovery settles exact base or postimage once", async () => {
  for (const variant of ["base", "postimage", "conflict", "wrong-request", "wrong-owner", "wrong-sequence", "unsafe"] as const) {
    const f = await fixture(false, variant === "wrong-sequence" ? "R2" : "R1"), database = f.runtime.database;
    const postimage = renderWorkItemSourceMarkdown({ formatVersion: 1, id: workId, projectId: "fixture", concernIds: [], schemaId: "change-v2" }, "Recovered request");
    const request = record(database, f.run, { tag: "STAGE_SAVE_REQUESTED", entryEventId: null, owningStage: variant === "wrong-owner" ? "R2" : f.item.stage as "R1" | "R2", target: { tag: "SOURCE" },
      baseSha256: f.item.sourceSha256, postimageSha256: sha256Text(postimage), expectedRunId: variant === "wrong-sequence" ? f.run.id : null, expectedRunEventSequence: variant === "wrong-sequence" ? 1 : 0, discardProposalEventId: null });
    if (variant === "postimage") writeFileSync(f.source, postimage);
    if (variant === "conflict") writeFileSync(f.source, "Conflicting source\n");
    if (variant === "unsafe") { unlinkSync(f.source); const outside = join(f.root, "outside.md"); writeFileSync(outside, f.markdown); symlinkSync(outside, f.source); }
    const before = loadRunEvents(database, f.run.id), bytes = readFileSync(f.source, "utf8");
    const requestId = variant === "wrong-request" ? "event_00000000-0000-4000-8000-000000000099" : request.id;
    if (variant === "base" || variant === "postimage") {
      expect(await reconcileStageSave(f.runtime, workId, requestId)).toEqual({ registered: [], updated: variant === "postimage" ? [workId] : [], unchanged: variant === "base" ? [workId] : [], diagnostics: [] });
      const after = loadRunEvents(database, f.run.id); expect(after.slice(0, before.length)).toEqual([...before]);
      expect(after.at(-1)?.event.tag).toBe(variant === "base" ? "STAGE_SAVE_ABORTED" : "STAGE_ENTRY_RECORDED");
      await expect(reconcileStageSave(f.runtime, workId, requestId)).rejects.toThrow("exact unresolved Save request required");
      expect(loadRunEvents(database, f.run.id)).toEqual(after);
    } else {
      await expect(reconcileStageSave(f.runtime, workId, requestId)).rejects.toThrow(/exact unresolved Save request|settlement remains unproved/);
      expect(loadRunEvents(database, f.run.id)).toEqual(before); expect(loadWorkItem(database, workId)).toEqual(f.item);
    }
    expect(readFileSync(f.source, "utf8")).toBe(bytes);
    expect(loadRunsForWorkItem(database, workId)).toEqual([f.run]);
  }
});

test("LC-W06 authority reconciliation proves its current earlier owner", async () => {
  for (const variant of ["stale", "restored", "wrong-owner", "accepted", "save"] as const) {
    const f = await fixture(false, "R2", variant === "restored"), database = f.runtime.database;
    const proposal = record(database, f.run, { tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: `docs/order/work-items/${workId}/requirements.md`, baseSha256: null, role: "R2", authorityLayer: null,
      unifiedDiff: `--- /dev/null\n+++ b/docs/order/work-items/${workId}/requirements.md\n@@ -0,0 +1 @@\n+Requirements\n`, rationale: "Review requirements", supersedesProposalEventId: null });
    if (variant === "accepted") {
      const outcome = record(database, f.run, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R2", outcome: "ACCEPTED" } });
      record(database, f.run, { tag: "STAGE_DECISION_RECORDED", owningStage: "R2", decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: { tag: "PROPOSAL", proposalEventId: proposal.id } } });
    }
    if (variant === "save") record(database, f.run, { tag: "STAGE_SAVE_REQUESTED", entryEventId: null, owningStage: "R2", target: { tag: "SOURCE" }, baseSha256: f.item.sourceSha256, postimageSha256: sha256Text("Different request"), expectedRunId: f.run.id, expectedRunEventSequence: 3, discardProposalEventId: proposal.id });
    const before = loadRunEvents(database, f.run.id), command = { expectedStage: "R2", expectedRunId: f.run.id, expectedOwner: variant === "wrong-owner" ? "R2" : "R1" } as const;
    if (variant === "stale") {
      expect(await reconcileStageAuthority(f.runtime, workId, command)).toMatchObject({ stage: "R1", status: "ACTIVE" });
      const after = loadRunEvents(database, f.run.id); expect(after.slice(0, before.length)).toEqual([...before]);
      expect(after.at(-1)?.event).toMatchObject({ tag: "STAGE_ENTRY_RECORDED", from: "R2", to: "R1", cause: { tag: "AUTHORITY_CHANGED" } });
      expect(after).toContainEqual(expect.objectContaining({ event: { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: proposal.id, disposition: "REJECTED", adoptedArtifactRefId: null } }));
    } else {
      await expect(reconcileStageAuthority(f.runtime, workId, command)).rejects.toThrow(variant === "restored" ? "earlier stale authority owner changed" : /genuinely earlier|competing or unresolved|WORKITEM_SAVE_INTENT_IN_PROGRESS/);
      expect(loadRunEvents(database, f.run.id)).toEqual(before); expect(loadWorkItem(database, workId)).toEqual(f.item);
    }
    expect(readFileSync(f.source, "utf8")).toBe(f.markdown);
  }
});
