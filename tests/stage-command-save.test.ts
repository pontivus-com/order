import {createHumanStageDocument} from "../src/daemon/artifact-commands.ts";
import {storeWorkItemDecision,updateWorkItemLifecycle} from "../src/shell/sqlite.ts";
import {parseLifecycleContent} from "../src/core/lifecycle-content.ts";
import {canonicalJson} from "../src/core/canonical.ts";
import {storeLifecycleRevision, selectLifecycleRevision, selectedLifecycleRevision, readLifecycleRevision} from "../src/shell/lifecycle-revisions.ts";
import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ArtifactRefSchema, RunEventSchema, RunSchema, WorkItemSchema, type ArtifactRole, type RunEventPayload, type WorkStage } from "../src/core/contracts.ts";
import { saveArtifactContent, saveSource } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadArtifactsForWorkItem, loadRunEvents, loadWorkItem, storeArtifact, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001", runId = "run_00000000-0000-4000-8000-000000000001";
const artifactId = "artifact_00000000-0000-4000-8000-000000000001", time = "2026-12-16T00:00:00.000Z";
const oldHash = `sha256:${"0".repeat(64)}`;
const fixtures: { root: string; database: Database }[] = [];
afterEach(() => { for (const { root, database } of fixtures.splice(0)) { database.close(); rmSync(root, { recursive: true, force: true }); } });
  const bodies = {
    R1:{narrative:"Original material"}, R2:{requirements:[{id:"R", statement:"Reviewed", disposition:{kind:"LOCAL"}}], narrative:"Original material"},
    DESIGN:{narrative:"Original material"}, PLAN:{taskBlock:{version:1,tasks:[]}, coverage:[{kind:"DOCUMENT_ONLY",requirementId:"R",reason:"Analysis"}], narrative:"Original material"},
    R3:{checks:[{subjects:[{kind:"PACKAGE"},{kind:"SCOPE"},{kind:"AUTHORITY"},{kind:"REQUIREMENT",requirementId:"R"}],evidence:"Reviewed",findingIds:[]}],findings:[]}
  } as const;
export const seedRevisions = (database: Database, item: import("../src/core/contracts.ts").WorkItem, last: "R1"|"R2"|"DESIGN"|"PLAN"|"R3", ids: Partial<Record<"PLAN"|"R3",string>>={}) => {
  const dependencies = [item.sourceRevisionId];

  for(const role of ["R1","R2","DESIGN","PLAN","R3"] as const){
    const current=selectedLifecycleRevision(database,item.id,role);
    if(current){dependencies.push(current.ref.id);continue;}
    const content = {formatVersion:2,authorityRefs:[],body:bodies[role]} as const;
    const ref={id:(role==="PLAN"||role==="R3"?ids[role]:undefined)??(role===last?artifactId:`artifact_${crypto.randomUUID()}`),workItemId:item.id,role,sha256:sha256Text(canonicalJson(content))};
    database.transaction(()=>{storeLifecycleRevision(database,ref,null,parseLifecycleContent(role,item.schemaId,content),dependencies);selectLifecycleRevision(database,ref,null)})();
    if(role===last)return ref;
    dependencies.push(ref.id);
  }
  throw new Error("Unreachable lifecycle role");
};
const fixture = async (stage: WorkStage, role: "R1"|"R2"|"DESIGN"|"PLAN"|"R3"|"GOVERNANCE" = "R1", active = false, extra: readonly RunEventPayload[] = [], waiting = false, held = false, noRun = false) => {
  const root = mkdtempSync(join(tmpdir(), "order-save-")), repositoryRoot = join(root, "project");
  mkdirSync(join(root,"state"),{mode:0o700});
  const database = new Database(":memory:"); initializeSchema(database); fixtures.push({ root, database });
  if (Bun.spawnSync(["git", "init", "-q", repositoryRoot]).exitCode !== 0) throw new Error("fixture Git init failed");
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--allow-empty", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture Git commit failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", repositoryRoot, "rev-parse", "HEAD"]).stdout.toString().trim();
  writeFileSync(join(repositoryRoot, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  const source={formatVersion:2,projectId:"fixture",schemaId:"change-v3",title:"Isolated request",concernIds:[],body:{outcome:"Isolated request"}} as const;
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot, title: "Isolated request", origin: "CREATED", schemaId: "change-v3", sourceRevisionId:"artifact_00000000-0000-4000-8000-000000000081", derivedFromWorkItemId: null, stage, status: stage === "COMPLETE" ? "COMPLETE" : held ? "BLOCKED" : "ACTIVE", outcome: stage === "COMPLETE" ? "CANDIDATE_DONE" : null, concernIds: [], archived: false, createdAt: time });
  database.transaction(()=>storeWorkItem(database,item,source))();
  const runtime = createCoordinatorRuntime(database, join(root, "state"), { PATH: process.env.PATH }, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] });
  let epoch: string|undefined;
  if(stage==="PLAN" && role!=="GOVERNANCE"){
    let sequence=0;
    for(const prior of ["R1","R2","DESIGN"] as const){
      if(prior===role)break;
      updateWorkItemLifecycle(database,workId,{stage:prior,status:"ACTIVE",outcome:null});
      const accepted=await createHumanStageDocument(runtime,workId,{expectedStage:prior,expectedSourceRevisionId:item.sourceRevisionId,expectedDecisionSequence:sequence,
        content:{formatVersion:2,authorityRefs:[],body:bodies[prior]}});
      epoch="event_"+crypto.randomUUID();
      storeWorkItemDecision(database,{id:epoch,workItemId:workId,sequence:++sequence,occurredAt:time,sourceRevisionId:item.sourceRevisionId,
        event:{tag:"STAGE_DECISION_RECORDED",owningStage:prior,stageRunEntry:true,decision:{tag:"ACCEPT",target:{tag:"ARTIFACT",artifactRefId:accepted.id},completion:prior==="R1"?{stage:"R1",outcome:"CONFIRMED"}:{stage:prior,outcome:"ACCEPTED"}}}});
    }
    updateWorkItemLifecycle(database,workId,item);
  }
  const run = RunSchema.parse({ id: runId, workItemId: workId, executionTaskId: null, stage: ["R1", "R2", "DESIGN", "PLAN", "R3"].includes(stage) ? stage : "R1",
    mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: active ? waiting ? "WAITING_FOR_INPUT" : "RUNNING" : "CANCELLED", attempt: 1, baselineCommit, contextHash: oldHash, providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: active ? null : time });
  if (stage !== "IDEA" && !noRun) {
    storeRun(database, run);
    storeRunEvent(database, RunEventSchema.parse({ id: "event_00000000-0000-4000-8000-000000000001", runId, sequence: 1, occurredAt: time, event: { tag: "STAGE_STARTED", stage: run.stage, mode: "INTERACTIVE", contextHash: oldHash, ...(epoch&&role==="PLAN"?{humanDecisionId:epoch,entryEventId:null,initialEntry:true}:{}) } }));
    storeRunEvent(database, RunEventSchema.parse({ id: "event_00000000-0000-4000-8000-000000000002", runId, sequence: 2, occurredAt: time, event: { tag: "AGENT_MESSAGE_FINAL", text: "Review this material", evidence: [] } }));
    extra.forEach((payload, index) => storeRunEvent(database, RunEventSchema.parse({ id: `event_00000000-0000-4000-8000-${String(index + 3).padStart(12, "0")}`, runId, sequence: index + 3, occurredAt: time, event: payload })));
  }
  const artifact=role==="GOVERNANCE"?ArtifactRefSchema.parse({id:artifactId,workItemId:workId,role,repositoryPath:"governance.md",authorityLayer:"P1",gitCommit:null,sha256:sha256Text("Original material\n")}):seedRevisions(database,item,role);
  if(role==="GOVERNANCE"){writeFileSync(join(repositoryRoot,"governance.md"),"Original material\n");storeArtifact(database,artifact);}
  if (stage !== "IDEA" && !noRun && ["R1", "R2", "DESIGN", "PLAN"].includes(role) && role !== run.stage) storeRun(database, RunSchema.parse({ ...run, id: "run_00000000-0000-4000-8000-000000000002", stage: role, status: "CANCELLED", endedAt: time }));
  const fence = { expectedRunId: runId, expectedRunEventSequence: 2, discardProposalEventId: null };
  return { root, runtime, database, item, run, artifact, source, fence };
};
const deniedWrites: readonly { variant: string; extra?: readonly RunEventPayload[]; waiting?: boolean; held?: boolean }[] = [
  { variant: "stale" }, { variant: "fence" },
];

test("LC-W01 source Save distinguishes changed unchanged and stale bytes", async () => {
  for (const [stage, body, stale] of [["IDEA", "Changed request", false], ["R2", "Changed request", false], ["R2", "Isolated request", false], ["R2", "Changed request", true]] as const) {
    const f = await fixture(stage, "R1", stage === "R2"), before = loadRunEvents(f.database, runId);
    const expected = {...f.source,body:{outcome:body}};
    const command = { expectedBaseRevisionId: stale ? "artifact_00000000-0000-4000-8000-000000000082" : f.item.sourceRevisionId, content:expected, ...(stage === "R2" ? f.fence : {}) };
    if(stale) await expect(saveSource(f.runtime,workId,command)).rejects.toThrow("Stale or closed SOURCE revision");
    else expect((await saveSource(f.runtime,workId,command)).sha256).toBe(sha256Text(canonicalJson(expected)));
    expect(selectedLifecycleRevision(f.database,workId,"SOURCE")?.content).toEqual(stale?f.source:expected);
    const changed = !stale && body === "Changed request";
    expect(loadWorkItem(f.database, workId)).toMatchObject({ stage, status: "ACTIVE" });
    if (!changed) expect(loadRunEvents(f.database, runId)).toEqual(before);
    expect(loadRunEvents(f.database, runId).filter(({ event }) => event.tag === "STAGE_ENTRY_RECORDED" || event.tag === "STAGE_CONTINUATION_HELD")).toEqual([]);
  }
});

test("LC-W02 artifact Save returns its reached editable owner", async () => {
  for (const owner of ["R1", "R2", "DESIGN", "PLAN"] as const) for (const noRun of [false, true]) {
    const fenced = owner === "PLAN" && !noRun, f = await fixture("PLAN", owner, fenced, [], false, false, noRun);
    const original=readLifecycleRevision(f.database,artifactId).content;
    const content={...original,body:{...original.body,narrative:"Changed material\n"}};
    const updated=await saveArtifactContent(f.runtime,artifactId,{expectedBaseRevisionId:artifactId,content,...(fenced?f.fence:{})});
    expect<unknown>(selectedLifecycleRevision(f.database,workId,owner)?.content).toEqual(content);
    expect(readLifecycleRevision(f.database,artifactId).content).toEqual(original);
    expect(loadWorkItem(f.database, workId)).toMatchObject({ stage: f.item.stage, status: "ACTIVE" });
    expect(loadRunEvents(f.database, runId).filter(({ event }) => event.tag === "STAGE_ENTRY_RECORDED" || event.tag === "STAGE_CONTINUATION_HELD")).toEqual([]);
    expect(loadArtifactsForWorkItem(f.database, workId)).toContainEqual(f.artifact);
    expect(loadArtifactsForWorkItem(f.database, workId)).toContainEqual(expect.objectContaining({ role: owner, id:updated.id,sha256:sha256Text(canonicalJson(content)) }));
  }
  for (const { variant, extra, waiting, held } of deniedWrites) {
    const f = await fixture(variant === "future" ? "R1" : "PLAN", "PLAN", true, extra, waiting, held), before = loadRunEvents(f.database, runId);
    const original=readLifecycleRevision(f.database,artifactId);
    const command = {expectedBaseRevisionId:variant==="stale"?"artifact_00000000-0000-4000-8000-000000000082":artifactId,content:{...original.content,body:{...original.content.body,narrative:"Rejected"}},...f.fence,expectedRunEventSequence:variant==="fence"?1:2};
    await expect(Promise.resolve().then(()=>saveArtifactContent(f.runtime,artifactId,command))).rejects.toThrow(variant==="stale"?"Invalid lifecycle Save target":"stale stage Save fence");
    expect(selectedLifecycleRevision(f.database,workId,"PLAN")).toEqual(original);
    expect(loadWorkItem(f.database, workId)).toEqual(f.item);
    expect(loadRunEvents(f.database, runId)).toEqual(before);
  }
},60000);

test("LC-W03 signed and read-only material refuses direct Save", async () => {
  for (const [stage, role] of [["R3", "R3"], ["PLAN", "GOVERNANCE"], ["EXECUTION", "R1"], ["AWAITING_ACCEPTANCE", "R1"], ["COMPLETE", "R1"]] as const) {
    const f = await fixture(stage, role), before = loadRunEvents(f.database, runId);
    const content={formatVersion:2,authorityRefs:[],body:{narrative:"Forbidden"}};
    await expect(Promise.resolve().then(()=>saveArtifactContent(f.runtime,artifactId,{expectedBaseRevisionId:artifactId,content}))).rejects.toThrow(/Invalid lifecycle Save target|Read-only lifecycle revision/);
    if(["EXECUTION","AWAITING_ACCEPTANCE","COMPLETE"].includes(stage))await expect(saveSource(f.runtime,workId,{expectedBaseRevisionId:f.item.sourceRevisionId,content:{...f.source,title:"Forbidden"}})).rejects.toThrow(/executing|closed SOURCE/);
    expect(loadArtifactsForWorkItem(f.database,workId)).toContainEqual(f.artifact);
    expect(selectedLifecycleRevision(f.database,workId,"SOURCE")?.content).toEqual(f.source);
    expect(loadWorkItem(f.database, workId)).toEqual(f.item);
    expect(loadRunEvents(f.database, runId)).toEqual(before);
  }
  for (const unsafe of ["directory", "symlink"] as const) {
    const f = await fixture("PLAN"), outside = join(f.root, "outside.md");
    const target=join(f.item.repositoryRoot,"docs/order/work-items",workId,"research.md"); mkdirSync(dirname(target),{recursive:true}); writeFileSync(outside,"Outside material\n");
    if (unsafe === "directory") mkdirSync(target); else symlinkSync(outside, target);
    await expect(Promise.resolve().then(()=>saveArtifactContent(f.runtime,artifactId,{expectedBaseRevisionId:"artifact_00000000-0000-4000-8000-000000000082",content:readLifecycleRevision(f.database,artifactId).content}))).rejects.toThrow("Invalid lifecycle Save target");
    expect(readFileSync(outside, "utf8")).toBe("Outside material\n");
    expect(loadWorkItem(f.database, workId)).toEqual(f.item);
  }
});
