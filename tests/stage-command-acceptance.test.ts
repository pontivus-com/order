import {parseLifecycleContent} from "../src/core/lifecycle-content.ts";
import {prepareOutputContext,storeOutputDependencies} from "../src/daemon/authority.ts";
import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunEventSchema, RunSchema, StageDecisionCommandSchema, WorkItemDecisionSchema, type WorkItem, type WorkItemDecision } from "../src/core/contracts.ts";
import { ordinaryStageStartIsAdmitted } from "../src/core/stage-admission.ts";
import { canonicalJson } from "../src/core/canonical.ts";
import {sha256Text} from "../src/shell/runtime.ts";
import {storeLifecycleRevision,selectLifecycleRevision,selectedLifecycleRevision} from "../src/shell/lifecycle-revisions.ts";
import {fixture as browserFixture,journeyReply} from "./workflow-browser-journey.test.ts";
import {reachReadiness} from "./stage-readiness-repair.test.ts";
import { createHumanStageDocument } from "../src/daemon/artifact-commands.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions, storeRun, storeRunEvent, storeWorkItemDecision, updateWorkItemLifecycle } from "../src/shell/sqlite.ts";
const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
afterEach(async () => { for (const { root, runtime } of fixtures.splice(0)) { try { await stopCoordinatorScheduler(runtime); } finally { runtime.database.close(); rmSync(root, { recursive: true, force: true }); } } });
const cases = [["R1","CONFIRMED","R2"],["R2","ACCEPTED","DESIGN"],["DESIGN","ACCEPTED","PLAN"],["PLAN","ACCEPTED","R3"]] as const;
const seed = async (runtime:CoordinatorRuntime,item:WorkItem,stage:(typeof cases)[number][0],authorityRef:string,base:string|null=null) => {
  const database=runtime.database;
  for(const [role] of cases) {
    if (base && role!=="R2") continue;
    const body=role==="R2"?{requirements:[{id:"R",statement:"Reviewed requirement",disposition:{kind:"REFERENCE",authorityRef}}]} as const:
      role==="PLAN"?{taskBlock:{version:1,tasks:[]},coverage:[{kind:"DOCUMENT_ONLY",requirementId:"R",reason:"Document only"}]} as const:{narrative:"Reviewed"};
    const content={formatVersion:2,authorityRefs:role==="DESIGN"?["FR-01"]:[],body} as const;
    if(role!==stage){
      updateWorkItemLifecycle(database,item.id,{stage:role,status:"ACTIVE",outcome:null});
      const sequence=loadWorkItemDecisions(database,item.id).length;
      const accepted=await createHumanStageDocument(runtime,item.id,{expectedStage:role,expectedSourceRevisionId:item.sourceRevisionId,expectedDecisionSequence:sequence,content});
      storeWorkItemDecision(database,WorkItemDecisionSchema.parse({id:"event_"+randomUUID(),workItemId:item.id,sequence:sequence+1,occurredAt:item.createdAt,sourceRevisionId:item.sourceRevisionId,
        event:{tag:"STAGE_DECISION_RECORDED",owningStage:role,stageRunEntry:true,decision:{tag:"ACCEPT",completion:{stage:role,outcome:role==="R1"?"CONFIRMED":"ACCEPTED"},target:{tag:"ARTIFACT",artifactRefId:accepted.id}}}}));
      continue;
    }
    const ref={id:"artifact_"+randomUUID(),workItemId:item.id,role,sha256:sha256Text(canonicalJson(content))};
    const context=await prepareOutputContext(runtime,item,role,ref,new TextEncoder().encode(canonicalJson(content)));
    database.transaction(()=>{storeLifecycleRevision(database,ref,base,parseLifecycleContent(role,item.schemaId,content),storeOutputDependencies(runtime,item,ref,context));if(!base)selectLifecycleRevision(database,ref,null)})();
    return ref;
  }
  throw new Error("Missing stage");
};
const fixture = async (stage: (typeof cases)[number][0], authorityRef="FR-01") => {
  const root = mkdtempSync(join(tmpdir(), "order-human-approval-")), project = join(root, "project"), state = join(root, "state"); mkdirSync(state);
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  if (stage !== "R1") { mkdirSync(join(project, "docs"), { recursive: true }); writeFileSync(join(project, "docs/functional.md"), "# FR-01\n<!-- order-requirement:FR-01 -->\nReviewed R2 functional requirement.\n# FR-02\n<!-- order-requirement:FR-02 -->\nSecond requirement.\n"); }
  writeFileSync(join(project, "pontivus-order.toml"), `version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = ${stage !== "R1" ? '["docs/functional.md"]' : "[]"}\np4 = []\np5 = []\np6 = []\n[refs]\n${stage !== "R1" ? 'FR-01 = "docs/functional.md"\nFR-02 = "docs/functional.md"\n' : ""}`);
  if (Bun.spawnSync(["git", "-C", project, "add", "."]).exitCode !== 0) throw new Error("fixture staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const database = new Database(":memory:"); initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH }, { version: 5, repositoryRoots: [project], projectReferences: [] }); fixtures.push({ root, runtime });
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v3", title: "Human-authored package", concernIds: [], body: { outcome: "Human-authored package" } });
  const artifact=await seed(runtime,item,stage,authorityRef);
  updateWorkItemLifecycle(database, item.id, { stage, status: "ACTIVE", outcome: null });
  const baselineCommit = Bun.spawnSync(["git", "-C", project, "rev-parse", "HEAD"]).stdout.toString().trim();
  const run = RunSchema.parse({ id: `run_${randomUUID()}`, workItemId: item.id, executionTaskId: null, stage, mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
    status: "RUNNING", attempt: 1, baselineCommit, contextHash: artifact.sha256, providerSessionId: null, terminalClassification: null, startedAt: item.createdAt, endedAt: null });
  storeRun(database, run);
  storeRunEvent(database, RunEventSchema.parse({ id: `event_${randomUUID()}`, runId: run.id, sequence: 1, occurredAt: item.createdAt,
    event: { tag: "STAGE_STARTED", stage, mode: "INTERACTIVE", contextHash: run.contextHash, ...(stage==="R1"?{}:{humanDecisionId:loadWorkItemDecisions(database,item.id).at(-1)!.id,entryEventId:null,initialEntry:true}) } }));
  return { runtime, database, item, artifact, run };
};
test("LC-P05 Accept binds exact outcome target and receipt", async () => {
  for (const [stage, outcome, next] of cases) {
    const f = await fixture(stage), previous = loadWorkItemDecisions(f.database, f.item.id);
    expect(loadRunsForWorkItem(f.database, f.item.id)).toEqual([f.run]);
    const command = StageDecisionCommandSchema.parse({ expectedStage: stage, expectedApprovalId: null, expectedDecisionSequence: previous.length,
      expectedSourceRevisionId: f.item.sourceRevisionId, expectedRunId: f.run.id, expectedRunEventSequence: 1,
      decision: { tag: "ACCEPT", completion: { stage, outcome }, target: { tag: "ARTIFACT", artifactRefId: f.artifact.id } } });
    await expect(submitStageDecision(f.runtime, f.item.id, { ...command, expectedDecisionSequence: previous.length + 1 })).rejects.toThrow();
    expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual(previous);
    const receipt = await submitStageDecision(f.runtime, f.item.id, command);
    expect(receipt.event).toMatchObject({ tag: "STAGE_DECISION_RECORDED", owningStage: stage,stageRunEntry:true,decision:command.decision });
    expect(loadWorkItem(f.database, f.item.id)).toMatchObject({ stage: next, status: "ACTIVE" });
    expect(loadRunsForWorkItem(f.database, f.item.id)).toContainEqual(expect.objectContaining({ id: f.run.id, status: "COMPLETED" }));
    expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual([...previous, receipt]);
    expect(ordinaryStageStartIsAdmitted(loadWorkItem(f.database, f.item.id)!, loadRunsForWorkItem(f.database, f.item.id), loadRunEvents(f.database, f.run.id), [...previous, receipt])).toBe(true);
    await expect(submitStageDecision(f.runtime, f.item.id, command)).rejects.toThrow();
    expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual([...previous, receipt]);
  }
  const f=await browserFixture(); f.installReply((turn,ctx)=>journeyReply(f.runtime,f.item,turn,ctx));
  const run=await reachReadiness(f,true), db=f.runtime.database, events=loadRunEvents(db,run.id), previous=loadWorkItemDecisions(db,f.item.id);
  const proposal=events.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!;
  const command=StageDecisionCommandSchema.parse({expectedStage:"R3",expectedApprovalId:null,expectedDecisionSequence:previous.length,expectedSourceRevisionId:f.item.sourceRevisionId,
    expectedRunId:run.id,expectedRunEventSequence:events.length,decision:{tag:"ACCEPT",target:{tag:"PROPOSAL",proposalEventId:proposal.id},completion:{stage:"R3",outcome:"READY_FOR_SIGNOFF"}}});
  await expect(submitStageDecision(f.runtime,f.item.id,{...command,expectedDecisionSequence:previous.length+1})).rejects.toThrow();
  const receipt=await submitStageDecision(f.runtime,f.item.id,command);
  expect(receipt.event).toMatchObject({tag:"STAGE_DECISION_RECORDED",owningStage:"R3",decision:command.decision});
  expect(loadWorkItem(db,f.item.id)).toMatchObject({stage:"AWAITING_SIGNOFF",status:"ACTIVE"});
  expect(loadRunsForWorkItem(db,f.item.id)).toContainEqual(expect.objectContaining({id:run.id,status:"COMPLETED"}));
  await expect(submitStageDecision(f.runtime,f.item.id,command)).rejects.toThrow();
  expect(loadWorkItemDecisions(db,f.item.id)).toEqual([...previous,receipt]);
},60000);
test("R2-ACCEPT-EFFECTS refuses invalid PROPOSAL postimage despite valid ARTIFACT base", async () => {
  const f = await fixture("R2"), prior=loadWorkItemDecisions(f.database,f.item.id);
  const original=selectedLifecycleRevision(f.database,f.item.id,"R2");
  const rejected=await seed(f.runtime,f.item,"R2","FR-02",f.artifact.id);
  writeFileSync(join(f.item.repositoryRoot,"docs/functional.md"),"# FR-01\n<!-- order-requirement:FR-01 -->\nReviewed R2 functional requirement.\n");
  const proposal = RunEventSchema.parse({ id: "event_" + randomUUID(), runId: f.run.id, sequence: 2, occurredAt: f.item.createdAt,
    event: { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R2", authorityLayer: null,
      target:{kind:"LIFECYCLE",expectedBaseRevisionId:f.artifact.id,candidateRevisionId:rejected.id},scopeEvidence:{sourceRevisionId:f.item.sourceRevisionId,deviations:[]}, rationale: "Review updated requirements", supersedesProposalEventId: null } });
  storeRunEvent(f.database, proposal);
  const command = StageDecisionCommandSchema.parse({
    expectedStage: "R2", expectedApprovalId: null, expectedDecisionSequence: 1,
    expectedSourceRevisionId: f.item.sourceRevisionId, expectedRunId: f.run.id, expectedRunEventSequence: 2,
    decision: { tag: "ACCEPT", completion: { stage: "R2", outcome: "ACCEPTED" },
      target: { tag: "PROPOSAL", proposalEventId: proposal.id } },
  }); await expect(submitStageDecision(f.runtime, f.item.id, command)).rejects.toMatchObject({ orderCode: "STAGE_AUTHORITY_PRECONDITION" });
  expect(loadWorkItem(f.database, f.item.id)).toMatchObject({ stage: "R2", status: "ACTIVE" });
  expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual(prior);
  expect(selectedLifecycleRevision(f.database,f.item.id,"R2")).toEqual(original);
  expect(loadRunEvents(f.database, f.run.id).map(x => x.event.tag)).toEqual(["STAGE_STARTED", "ARTIFACT_PROPOSAL_CREATED"]);
});
test("R2-ACCEPT-EFFECTS invalid reviewed artifact refuses before human receipt", async () => {
  const f = await fixture("R2","FR-02"), prior=loadWorkItemDecisions(f.database,f.item.id);
  writeFileSync(join(f.item.repositoryRoot,"docs/functional.md"),"# FR-01\n<!-- order-requirement:FR-01 -->\nReviewed R2 functional requirement.\n");
  const before = loadWorkItem(f.database, f.item.id), history = loadRunEvents(f.database, f.run.id);
  const command = StageDecisionCommandSchema.parse({
    expectedStage: "R2", expectedApprovalId: null, expectedDecisionSequence: 1,
    expectedSourceRevisionId: f.item.sourceRevisionId, expectedRunId: f.run.id, expectedRunEventSequence: 1,
    decision: { tag: "ACCEPT", completion: { stage: "R2", outcome: "ACCEPTED" },
      target: { tag: "ARTIFACT", artifactRefId: f.artifact.id } },
  }); await expect(submitStageDecision(f.runtime, f.item.id, command)).rejects.toMatchObject({orderCode:"STAGE_AUTHORITY_PRECONDITION"});
  expect(loadWorkItem(f.database, f.item.id)).toEqual(before);
  expect(loadRunEvents(f.database, f.run.id)).toEqual(history);
  expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual(prior);
});
test("R2-ACCEPT-EFFECTS preserves committed receipt and explicit draft recovery after postcommit failure", async () => {
  const f = await fixture("R2"), prior=loadWorkItemDecisions(f.database,f.item.id);
  const command = StageDecisionCommandSchema.parse({
    expectedStage: "R2", expectedApprovalId: null, expectedDecisionSequence: 1,
    expectedSourceRevisionId: f.item.sourceRevisionId, expectedRunId: f.run.id, expectedRunEventSequence: 1,
    decision: { tag: "ACCEPT", completion: { stage: "R2", outcome: "ACCEPTED" },
      target: { tag: "ARTIFACT", artifactRefId: f.artifact.id } },
  });
  let committed: WorkItemDecision | null = null; await expect(submitStageDecision(f.runtime, f.item.id, command, receipt => { committed = receipt; throw Error("Lost response after commit"); })).rejects.toThrow();
  expect(committed).not.toBeNull();
  expect(loadWorkItem(f.database, f.item.id)).toMatchObject({ stage: "DESIGN", status: "ACTIVE" });
  expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual([...prior,committed!]);
  expect(loadRunsForWorkItem(f.database, f.item.id).filter(run => run.stage === "DESIGN")).toEqual([]);
  expect(selectedLifecycleRevision(f.database,f.item.id,"DESIGN")).toBeNull();
  const restored = await createHumanStageDocument(f.runtime, f.item.id, { expectedStage: "DESIGN", expectedSourceRevisionId: f.item.sourceRevisionId, expectedDecisionSequence: 2 });
  expect(restored).toMatchObject({ workItemId: f.item.id, role: "DESIGN" });
  expect(loadWorkItemDecisions(f.database, f.item.id)).toEqual([...prior,committed!]);
});
