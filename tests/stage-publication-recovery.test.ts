import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalJson } from "../src/core/canonical.ts";
import { requireDurableCoordinatorOwnership } from "../src/daemon/approval-authority.ts";
import { recoverInterruptedRuns, pauseCoordinatorScheduler, stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { recoverStageContinuation, submitStageDecision } from "../src/daemon/stage.ts";
import { submitReadinessRepair } from "../src/daemon/stage-settlement.ts";
import { readLifecycleRevision, selectedLifecycleRevision } from "../src/shell/lifecycle-revisions.ts";
import { sha256Text, statePaths } from "../src/shell/runtime.ts";
import { openOrderDatabase, closeOrderDatabase, loadArtifact, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { reachReadiness, repairFixture } from "./stage-readiness-repair.test.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";

const interruptedRegistration=async()=>{
  const f=await fixture(), {runtime,item}=f, {database:db,stateRoot}=runtime, id=item.id;
  const path=join(item.repositoryRoot,"pontivus-order.toml"), source="docs/functional.md";
  const initial=readFileSync(path,"utf8").replace('FR-01 = "docs/functional.md"\n',"");
  writeFileSync(path,initial);
  const sourceSha256=sha256Text(readFileSync(join(item.repositoryRoot,source),"utf8"));
  f.installReply((turn,context)=>{
    const reply=journeyReply(runtime,item,turn,context) as {role?:string}[];
    return reply[0]?.role==="R2"?[{...reply[0],registrationRequest:[{key:"FR-01",source,sourceSha256}]},...reply.slice(1)]:reply;
  });
  db.exec("CREATE TEMP TRIGGER interrupt BEFORE INSERT ON lifecycleHeads WHEN NEW.role='R2' BEGIN SELECT RAISE(ABORT,'lost registration settlement'); END");
  await expect(reachReadiness(f)).rejects.toThrow("lost registration settlement");
  await stopCoordinatorScheduler(runtime);
  const run=loadRunsForWorkItem(db,id).find(r=>r.stage==="R2")!, history=loadRunEvents(db,run.id);
  const proposal=history.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!.event;
  if(proposal.tag!=="ARTIFACT_PROPOSAL_CREATED"||proposal.target.kind!=="LIFECYCLE"||!proposal.registration) throw Error("Missing reviewed registration");
  const post=readFileSync(path,"utf8"), original=selectedLifecycleRevision(db,id,"R1")!;
  expect(post).toBe(proposal.registration.content); expect(post).toContain('"FR-01" = "docs/functional.md"');
  expect(selectedLifecycleRevision(db,id,"R2")).toBeNull();
  const requirements=readLifecycleRevision(db,proposal.target.candidateRevisionId);
  const research=readLifecycleRevision(db,requirements.dependencies.find(ref=>loadArtifact(db,ref).role==="R1")!);
  expect(research.baseArtifactRefId).toBe(original.ref.id); expect(research.content).toEqual(original.content);
  db.query("VACUUM INTO ?1").run(statePaths(stateRoot).database);
  return {id,path,post,original,requirements,research,seed:runtime,run,history,decisions:loadWorkItemDecisions(db,id)};
};

test("R2 interrupted registration recovery",async()=>{
  const {id,path,post,original,research,requirements,seed,run,history,decisions}=await interruptedRegistration();
  const {stateRoot,environment,config}=seed, db=openOrderDatabase(stateRoot), runtime=createCoordinatorRuntime(db,stateRoot,environment,config);
  try{
    requireDurableCoordinatorOwnership(runtime);
    expect(decisions).toHaveLength(3);
    const intents=history.filter(e=>e.event.tag==="ARTIFACT_PROPOSAL_ADOPTION_REQUESTED");
    expect(intents).toHaveLength(1); expect(intents[0]?.event).toMatchObject({stageDecisionEventId:decisions[2]!.id});
    const foreign=post+"\n# Unrelated edit\n"; writeFileSync(path,foreign); await recoverInterruptedRuns(runtime);
    expect(readFileSync(path,"utf8")).toBe(foreign);
    expect(selectedLifecycleRevision(db,id,"R1")).toEqual(original);
    expect(selectedLifecycleRevision(db,id,"R2")).toBeNull();
    expect(loadRunEvents(db,run.id)).toEqual(history);
    writeFileSync(path,post); await recoverInterruptedRuns(runtime); await recoverInterruptedRuns(runtime);
    expect(readFileSync(path,"utf8")).toBe(post);
    expect(readLifecycleRevision(db,original.ref.id)).toEqual(original);
    expect(selectedLifecycleRevision(db,id,"R1")).toEqual(research);
    expect(selectedLifecycleRevision(db,id,"R2")).toEqual(requirements);
    expect(loadWorkItemDecisions(db,id)).toEqual(decisions);
    const after=loadRunEvents(db,run.id);
    expect(after.filter(e=>e.event.tag==="ARTIFACT_PROPOSAL_ADOPTION_REQUESTED")).toEqual(intents);
    expect(after.filter(e=>e.event.tag==="ARTIFACT_PROPOSAL_DISPOSITIONED").map(e=>e.event)).toMatchObject([
      {disposition:"ADOPTED",adoptedArtifactRefId:requirements.ref.id}]);
  }finally{await stopCoordinatorScheduler(runtime); await closeOrderDatabase(stateRoot,db);}
},45000);

test("LC-R03 restart settles publication before conformance and entry", async () => {
  const f=await fixture(), {runtime,item}=f, db=runtime.database;
  f.installReply((turn,context)=>journeyReply(runtime,item,turn,context));
  const base={expectedSourceRevisionId:item.sourceRevisionId,expectedApprovalId:null};
  await submitStageDecision(runtime,item.id,{...base,expectedStage:"IDEA",expectedDecisionSequence:0,expectedRunId:null,
    expectedRunEventSequence:0,decision:{tag:"START_RESEARCH"}});
  const run=loadRunsForWorkItem(db,item.id)[0]!;
  await runtime.stageTurnTasks.get(run.id); while(runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  const events=loadRunEvents(db,run.id), proposal=events.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!;
  if(proposal.event.tag!=="ARTIFACT_PROPOSAL_CREATED"||proposal.event.target.kind!=="LIFECYCLE") throw Error("No R1 revision");
  const candidate=proposal.event.target.candidateRevisionId;
  const command={...base,expectedStage:"R1",expectedRunId:run.id,expectedRunEventSequence:events.at(-1)!.sequence,expectedDecisionSequence:1,
    decision:{tag:"ACCEPT",completion:{stage:"R1",outcome:"CONFIRMED"},target:{tag:"PROPOSAL",proposalEventId:proposal.id}}} as const;
  pauseCoordinatorScheduler(runtime);
  await expect(submitStageDecision(runtime,item.id,command,()=>{throw Error("lost wakeup");})).rejects.toThrow("lost wakeup");
  expect(selectedLifecycleRevision(db,item.id,"R1")?.ref.id).toBe(candidate);
  expect(loadWorkItem(db,item.id).stage).toBe("R2");
  const history=loadRunEvents(db,run.id);
  expect(history.filter(e=>e.event.tag==="ARTIFACT_PROPOSAL_DISPOSITIONED")).toHaveLength(1);
  await recoverInterruptedRuns(runtime);
  expect(await recoverStageContinuation(runtime,item.id)).toMatchObject({stage:"R2",attempt:1});
  expect(await recoverStageContinuation(runtime,item.id)).toBeNull();
  expect(loadRunEvents(db,run.id)).toEqual(history);
  expect(loadWorkItemDecisions(db,item.id)).toHaveLength(2);
},30_000);

test("R3-RP-SETTLEMENT", async () => {
  const f=await repairFixture(), {runtime,item,run}=f, db=runtime.database, command=f.commandFor();
  const source=selectedLifecycleRevision(db,item.id,"SOURCE"), r2=selectedLifecycleRevision(db,item.id,"R2");
  f.replies.count=0; pauseCoordinatorScheduler(runtime);
  const receipt=await submitReadinessRepair(runtime,item.id,command), {event}=receipt;
  if(event.tag!=="READINESS_REPAIR_RECORDED") throw Error("missing receipt");
  expect(event.members.map(member=>member.owner)).toEqual(["DESIGN","PLAN"]);
  for(const member of event.members) {
    const selected=selectedLifecycleRevision(db,item.id,member.owner)!;
    expect(selected.ref.id).toBe(member.artifactRefId);
    expect(selected.content.body).toMatchObject({narrative:"Verify the ready output."});
    const expected=canonicalJson(selected.content);
    expect(member.postimageSha256).toBe(sha256Text(expected));
    const evidence=`readiness-repair/${command.proposalEventId}/${event.consentEventId}/${member.owner}.json`;
    expect(readFileSync(join(runtime.stateRoot,"evidence",run.id,evidence),"utf8")).toBe(expected);
    expect(f.events().map(e=>e.event)).toContainEqual(expect.objectContaining({tag:"CONFORMANCE_PASSED",stage:member.owner,repairReceiptEventId:receipt.id,outputArtifactRefIds:[member.artifactRefId]}));
  }
  const refs=selectedLifecycleRevision(db,item.id,"PLAN")!.dependencies.map(id=>loadArtifact(db,id));
  expect(refs.filter(ref=>ref.role==="DESIGN").map(ref=>ref.id)).toEqual([event.members[0]!.artifactRefId]);
  expect(refs.some(ref=>"repositoryPath" in ref&&ref.repositoryPath==="scripts/check-output.sh")).toBe(true);
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  expect(selectedLifecycleRevision(db,item.id,"SOURCE")).toEqual(source);
  expect(selectedLifecycleRevision(db,item.id,"R2")).toEqual(r2);
  expect(loadRun(db,run.id).status).toBe("CANCELLED");
  expect(loadWorkItem(db,item.id)).toMatchObject({stage:"R3",status:"ACTIVE"});
}, 35_000);

test("R3-RP-RECOVERY", async () => {
  const f=await repairFixture(), {runtime:seed,item,run}=f, {stateRoot,environment,config}=seed, c=f.commandFor(), id=item.id;
  pauseCoordinatorScheduler(seed); f.replies.count=0;
  const heads=()=>(["DESIGN","PLAN"] as const).map(role=>selectedLifecycleRevision(seed.database,id,role)!.ref.id);
  const before=heads(), history=f.events();
  seed.database.exec("CREATE TEMP TRIGGER interrupt BEFORE INSERT ON workItemDecisions BEGIN SELECT RAISE(ABORT,'lost settlement'); END");
  await expect(submitReadinessRepair(seed,id,c)).rejects.toThrow("lost settlement");
  seed.database.exec("DROP TRIGGER interrupt");
  expect(heads()).toEqual(before); expect(f.events()).toEqual(history);
  const receipt=await submitReadinessRepair(seed,id,c);
  await stopCoordinatorScheduler(seed); seed.database.query("VACUUM INTO ?1").run(statePaths(stateRoot).database);
  const db=openOrderDatabase(stateRoot), runtime=createCoordinatorRuntime(db,stateRoot,environment,config);
  try {
    requireDurableCoordinatorOwnership(runtime); await recoverInterruptedRuns(runtime);
    expect(await submitReadinessRepair(runtime,id,c)).toEqual(receipt);
    expect(loadWorkItemDecisions(db,id).filter(e=>e.event.tag==="READINESS_REPAIR_RECORDED")).toEqual([receipt]);
    expect(loadRunEvents(db,run.id).filter(e=>e.event.tag==="READINESS_FINDINGS_ACCEPTED")).toHaveLength(1);
    const next=await recoverStageContinuation(runtime,id);
    expect(next).toMatchObject({stage:"R3",attempt:run.attempt+1});
    await runtime.stageTurnTasks.get(next!.id); while(runtime.operatorMutations.has(id)) await Bun.sleep(1);
    expect(loadRunEvents(db,next!.id)[0]?.event).toMatchObject({tag:"STAGE_STARTED",reassessmentReceiptId:receipt.id});
    expect(loadRunEvents(db,next!.id).some(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED"&&e.event.assessment?.result==="CLEAR")).toBe(true);
    expect(await recoverStageContinuation(runtime,id)).toBeNull();
    expect(loadRunsForWorkItem(db,id).filter(r=>r.stage==="R3")).toHaveLength(2);
  } finally { await stopCoordinatorScheduler(runtime); await closeOrderDatabase(stateRoot,db); }
}, 45_000);
