import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { RunEventSchema, RunSchema, WorkItemSchema, type Run, type RunEventPayload } from "../src/core/contracts.ts";
import {storeLifecycleRevision,selectLifecycleRevision,selectedLifecycleRevision} from "../src/shell/lifecycle-revisions.ts";
import {currentWorkItemSource} from "../src/daemon/work-item-source.ts";
import { resolveStageContextState } from "../src/daemon/authority.ts";
import { saveSource, reconcileStageAuthority } from "../src/daemon/coordinator.ts";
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
  const source=join(repositoryRoot,"pontivus-order.toml");
  const content={formatVersion:2,schemaId:"change-v3",projectId:"fixture",title:"Isolated request",body:{outcome:"Isolated request"},concernIds:[]} as const;
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot, title: "Isolated request", origin: "CREATED", schemaId: "change-v3", sourceRevisionId:"artifact_00000000-0000-4000-8000-000000000081", derivedFromWorkItemId: null, stage, status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: "2026-12-16T00:00:00.000Z" });
  database.transaction(()=>storeWorkItem(database,item,content))();
  const runtime = createCoordinatorRuntime(database, join(root, "state"), { PATH: process.env.PATH }, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] });
  let run = RunSchema.parse({ id: "run_00000000-0000-4000-8000-000000000001", workItemId: workId, executionTaskId: null, stage, mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
    status: stage === "R2" ? "RUNNING" : "CANCELLED", attempt: 1, baselineCommit, contextHash: sha256Text("Fixture context"), providerSessionId: null, terminalClassification: null, startedAt: item.createdAt, endedAt: stage === "R2" ? null : item.createdAt });
  if (restored) {
  const researchContent = {authorityRefs: [], body: {narrative: "Research"}, formatVersion: 2} as const;
  const output = {id: "artifact_00000000-0000-4000-8000-000000000083", workItemId: item.id, role: "R1", sha256: sha256Text(JSON.stringify(researchContent))} as const;
  database.transaction(() => { storeLifecycleRevision(database, output, null, researchContent, [item.sourceRevisionId]); selectLifecycleRevision(database, output, null); })();
    const context = (await resolveStageContextState(runtime, item, "R1", true, output)).context;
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
  return { runtime, item, source, content, run, root };
};
const record = (database: Database, run: Run, event: RunEventPayload) => {
  const sequence = loadRunEvents(database, run.id).length + 1;
  const value = RunEventSchema.parse({ id: `event_00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`, runId: run.id, sequence, occurredAt: run.startedAt, event });
  storeRunEvent(database, value); return value;
};

test("LC-W05 missing source is diagnostic and cannot start a replacement", async () => {
  const { runtime, item, source } = await fixture();
  await expect(currentWorkItemSource(runtime,item.id)).rejects.toThrow("SOURCE must identify one configured Project");
  expect(selectedLifecycleRevision(runtime.database,item.id,"SOURCE")?.ref.id).toBe(item.sourceRevisionId);
  expect(loadWorkItem(runtime.database, workId)).toEqual(item);
  expect(loadRunsForWorkItem(runtime.database, workId)).toEqual([]);
  expect(existsSync(source)).toBe(false);
});

test("LC-W04 Save recovery settles exact base or postimage once", async () => {
  for(const variant of ["base","postimage","conflict","wrong-request","wrong-owner","wrong-sequence","unsafe"] as const) {
    const f=await fixture(false,"R2"), database=f.runtime.database;
    const content={...f.content,body:{outcome:"Recovered request"}}, before=loadRunEvents(database,f.run.id);
    const command={expectedBaseRevisionId:variant==="conflict"?"artifact_00000000-0000-4000-8000-000000000082":f.item.sourceRevisionId,content,
      expectedRunId:variant==="wrong-owner"?"run_00000000-0000-4000-8000-000000000099":f.run.id,expectedRunEventSequence:variant==="wrong-sequence"?1:2,
      discardProposalEventId:variant==="wrong-request"?"event_00000000-0000-4000-8000-000000000099":null};
    if(variant==="base")database.exec("CREATE TEMP TRIGGER interrupt_head BEFORE UPDATE ON lifecycleHeads BEGIN SELECT RAISE(ABORT,'interrupted'); END");
    if(variant==="unsafe"){const outside=join(f.root,"manifest");writeFileSync(outside,readFileSync(f.source));unlinkSync(f.source);symlinkSync(outside,f.source);}
    if(variant==="postimage"){
      const revision=await saveSource(f.runtime,workId,command);
      expect(selectedLifecycleRevision(database,workId,"SOURCE")?.ref).toEqual(revision);
      const settled=loadRunEvents(database,f.run.id);
      expect(settled.slice(before.length).map(e=>e.event.tag)).toEqual(["STAGE_SAVE_REQUESTED","STAGE_SAVE_COMPLETED"]);
      await expect(saveSource(f.runtime,workId,command)).rejects.toThrow("Stale or closed SOURCE revision");
      expect(loadRunEvents(database,f.run.id)).toEqual(settled);
    } else {
      await expect(saveSource(f.runtime,workId,command)).rejects.toThrow();
      expect(loadRunEvents(database,f.run.id)).toEqual(before); expect(loadWorkItem(database,workId)).toEqual(f.item);
      expect(selectedLifecycleRevision(database,workId,"SOURCE")?.content).toEqual(f.content);
      expect(loadRunsForWorkItem(database,workId)).toEqual([f.run]);
    }
  }
});

test("LC-W06 authority reconciliation proves its current earlier owner", async () => {
  for (const variant of ["stale", "restored", "wrong-owner", "accepted", "save"] as const) {
    const f = await fixture(false, "R2", variant === "restored"), database = f.runtime.database;
    const proposal = record(database, f.run, { tag: "ARTIFACT_PROPOSAL_CREATED", target:{kind:"LIFECYCLE",expectedBaseRevisionId:null,candidateRevisionId:"artifact_00000000-0000-4000-8000-000000000082"},role:"R2",authorityLayer:null, rationale: "Review requirements", supersedesProposalEventId: null });
    if (variant === "accepted") {
      const outcome = record(database, f.run, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R2", outcome: "ACCEPTED" } });
      record(database, f.run, { tag: "STAGE_DECISION_RECORDED", owningStage: "R2", decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: { tag: "PROPOSAL", proposalEventId: proposal.id } } });
    }
    if (variant === "save") record(database, f.run, { tag: "STAGE_SAVE_REQUESTED", entryEventId: null, owningStage: "R2", target: { tag: "SOURCE" }, expectedBaseRevisionId:f.item.sourceRevisionId,postimageRevisionId:"artifact_00000000-0000-4000-8000-000000000083", expectedRunId: f.run.id, expectedRunEventSequence: 3, discardProposalEventId: proposal.id });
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
    expect(selectedLifecycleRevision(database,workId,"SOURCE")?.content).toEqual(f.content);
  }
});
