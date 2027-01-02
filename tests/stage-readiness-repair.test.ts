import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalJson, isProviderTurnTrigger } from "../src/core/canonical.ts";
import type { ProviderProposal, ReadinessRepairCommand } from "../src/core/contracts.ts";
import { selectedLifecycleRevision, readLifecycleRevision } from "../src/shell/lifecycle-revisions.ts";
import { lifecycleSchemas } from "../src/core/lifecycle-content.ts";
import { requireReviewCoverage, requireReviewEvidence, reviewPassage } from "../src/core/readiness-evidence.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { submitRunInput, submitStageDecision } from "../src/daemon/stage.ts";
import { submitReadinessRepair } from "../src/daemon/stage-settlement.ts";
import { loadRunEvents, loadRunsForWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";


export const reachReadiness = async (f: Awaited<ReturnType<typeof fixture>>, browser = false, verificationGlob = false) => {
  const {runtime, item, page} = f, db = runtime.database;
  await page.goto("about:blank");
  if (verificationGlob) {
    const path = join(item.repositoryRoot,"pontivus-order.toml");
    writeFileSync(path,readFileSync(path,"utf8").replace('materialRefs = ["scripts/check-output.sh"]','materialRefs = ["scripts/*.sh"]'));
    execFileSync("git",["-C",item.repositoryRoot,"-c","core.hooksPath=/dev/null","commit","-qm","Glob verification materials","--","pontivus-order.toml"]);
  }
  const base = {expectedSourceRevisionId:item.sourceRevisionId,expectedApprovalId:null};
  await submitStageDecision(runtime,item.id,{...base,expectedStage:"IDEA",expectedDecisionSequence:0,
    expectedRunId:null,expectedRunEventSequence:0,decision:{tag:"START_RESEARCH"}});
  for (const stage of ["R1","R2","DESIGN","PLAN"] as const) {
    const run = loadRunsForWorkItem(db,item.id).findLast(r=>r.stage===stage)!;
    await runtime.stageTurnTasks.get(run.id); while (runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
    const events = loadRunEvents(db,run.id), proposal = events.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!;
    if(!proposal) throw Error(stage+" proposal missing "+JSON.stringify(events.at(-1)?.event)); await submitStageDecision(runtime,item.id,{...base,expectedStage:stage,expectedRunId:run.id,
      expectedRunEventSequence:events.at(-1)!.sequence,expectedDecisionSequence:loadWorkItemDecisions(db,item.id).length,
      decision:{tag:"ACCEPT",target:{tag:"PROPOSAL",proposalEventId:proposal.id},
        completion:stage==="R1"?{stage,outcome:"CONFIRMED"}:{stage,outcome:"ACCEPTED"}}});
  }
  const run = loadRunsForWorkItem(db,item.id).findLast(member => member.stage === "R3")!;
  await runtime.stageTurnTasks.get(run.id); while (runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  if (browser) await page.goto(f.origin+"/?workItem="+item.id);
  return run;
};

export const repairFixture = async (count = 4, verificationGlob = false, schema:"change-v3"|"defect-v3"="change-v3", outcome?:string) => {
  const f = await fixture(false,outcome,schema), { runtime, item } = f, replies = { count, explain: false };
  const prompts:string[]=[]; const reply = (turn:number, context:{prompt:string;workspace:string}) => {
    prompts.push(context.prompt); if (!context.prompt.includes("Order lifecycle stage: R3")) return journeyReply(runtime,item,turn,context);
    const final = { tag: "AGENT_MESSAGE_FINAL", text: "**Review** the `draft`.", evidence: [] }; if (replies.explain) return [final];
    const [base] = journeyReply(runtime,item,turn,context) as [ProviderProposal]; if (!replies.count) return [base, final];
    const edits = (["DESIGN","PLAN"] as const).map(owner=>{
      const {ref,content}=selectedLifecycleRevision(runtime.database,item.id,owner)!;
      return {owner,artifactRefId:ref.id,baseSha256:ref.sha256,content:canonicalJson({...content,body:{...content.body,narrative:"Verify the ready output."}})};
    });
    const review=JSON.parse(base.content), findings=Array.from({length:replies.count},(_,i)=>{
      const owner=edits[i%2]!.owner;
      return {id:"F-"+(i+1),owner,explanation:"Description "+(i+1)+".",evidence:{kind:"STRUCTURAL",target:{owner,key:owner,field:"narrative"}}};
    });
    review.body.checks[0].findingIds=findings.map(f=>f.id); review.body.findings=findings;
    return [{ ...base, content:canonicalJson(review), assessment:{result:"FINDINGS", edits} }, final];
  };
  f.installReply(reply); const run = await reachReadiness(f,false,verificationGlob), events = () => loadRunEvents(runtime.database, run.id);
  const commandFor = (proposal=events().findLast(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")):ReadinessRepairCommand => {
    if(proposal?.event.tag!=="ARTIFACT_PROPOSAL_CREATED"||!proposal.event.assessment) throw Error("No assessment "+JSON.stringify(events().at(-1)?.event));
    return { expectedStage:"R3",expectedRunId:run.id,expectedRunEventSequence:events().at(-1)!.sequence,
      expectedDecisionSequence:loadWorkItemDecisions(runtime.database,item.id).length, expectedSourceRevisionId:item.sourceRevisionId, proposalEventId:proposal.id,reviewRevisionId:proposal.event.assessment.reviewRevisionId };
  };
  return { ...f, commandFor, run, events, replies, reply, prompts };
};

test("R3-RP-PROPOSAL", async () => {
  const f=await repairFixture(5), {runtime,item}=f, db=runtime.database;
  const review=lifecycleSchemas.R3.parse(readLifecycleRevision(db,f.commandFor().reviewRevisionId).content).body;
  expect(review.findings.map(v=>v.explanation)).toEqual(["Description 1.","Description 2.","Description 3.","Description 4.","Description 5."]);
  const requirements=lifecycleSchemas.R2.parse(selectedLifecycleRevision(db,item.id,"R2")!.content).body;
  const plan=lifecycleSchemas.PLAN.parse(selectedLifecycleRevision(db,item.id,"PLAN")!.content).body;
  const task=plan.taskBlock.tasks[0]!, next={...task,id:"check-output",dependsOn:[task.id]};
  const expanded={...plan,taskBlock:{...plan.taskBlock,tasks:[task,next]}};
  const check=review.checks[0]!, subjects=[...check.subjects,{kind:"TASK",taskId:next.id} as const,{kind:"EDGE",taskId:next.id,prerequisiteId:task.id} as const];
  requireReviewCoverage({...review,checks:[{...check,subjects}]},requirements,expanded);
  for(const omitted of subjects) expect(()=>requireReviewCoverage({...review,checks:[{...check,subjects:subjects.filter(s=>s!==omitted)}]},requirements,expanded)).toThrow("exactly once");
  const blocked=lifecycleSchemas.R3.parse({formatVersion:2,authorityRefs:[],body:{checks:[{...check,findingIds:["F-1"]}],
    findings:[{id:"F-1",owner:"HUMAN_DECISION",explanation:"Confirm scope.",evidence:{kind:"STRUCTURAL",target:{owner:"HUMAN_DECISION",key:"scope"}}}]}}).body;
  requireReviewEvidence(blocked,new Map());
  expect(()=>requireReviewEvidence(blocked,new Map(),new Map())).toThrow("Independent human");
}, 30_000);

test("R3 exact citation correction", () => {
  const plan=(narrative:string,scope:string[])=>lifecycleSchemas.PLAN.parse({formatVersion:2,authorityRefs:[],body:{narrative,
    taskBlock:{version:1,tasks:[{id:"publish",objective:"Publish",dependsOn:[],scope,exclusions:[],acceptanceRefs:["AC-01"],
      authorityRefs:["FR-01"],changeSurface:scope,gateIds:["report"],concernIds:[]}]},
    coverage:[{requirementId:"RQ-01",kind:"DELEGATED",bindings:[{taskId:"publish",acceptanceRef:"AC-01"}]}]}});
  for(const original of ["First stale and second stale.","First stale. First stale."]){
  const content=plan(original,["old.ts","keep.ts"]);
  const ref={id:"artifact_00000000-0000-4000-8000-000000000001",role:"PLAN",workItemId:"work_00000000-0000-4000-8000-000000000002",
    sha256:sha256Text(canonicalJson(content))} as const;
  const base={owner:ref.role,artifactRefId:ref.id,baseSha256:ref.sha256}, location={...base,path:[{field:"body"},{field:"narrative"}],start:6,end:11};
  const scope={...base,path:[{field:"body"},{field:"taskBlock"},{field:"tasks"},{taskId:"publish"},{field:"scope"},{member:"old.ts"}],start:0,end:6};
  const review=lifecycleSchemas.R3.parse({formatVersion:2,authorityRefs:[],body:{
    checks:[{subjects:[{kind:"AUTHORITY"},{kind:"SCOPE"},{kind:"PACKAGE"}],evidence:"The first assertion is obsolete.",findingIds:["F1"]}],
    findings:[{id:"F1",owner:"PLAN",explanation:"Update the first assertion and scope.",evidence:{kind:"TEXT",locations:[location,scope]}}]}}).body;
  const citation=reviewPassage(review,base,content,"stale"); expect(citation).toEqual({owner:"PLAN",start:6,end:11});
  const validate=(narrative:string,paths=["keep.ts","new.ts"])=>requireReviewEvidence(review,new Map([["PLAN",{ref,content}]]),new Map([["PLAN",plan(narrative,paths)]]),undefined,[citation]);
  expect(()=>validate("First stale and second new.")).toThrow("unchanged cited text");
  expect(()=>validate("Other stale and second new.")).toThrow("unchanged cited text");
  for(const text of [original+" Extra.","Earlier: "+original+" Extra."]) expect(()=>validate(text)).toThrow("unchanged cited text");
  expect(()=>validate("First current and second stale.",["keep.ts"])).toThrow("Missing member");
  expect(()=>validate("First current and second stale.",["keep.ts","old.ts"])).toThrow("unchanged cited text");
  validate(original.replace("stale","current"));
  validate("First current and second stale. History: First stale.");
  }
});

test("R3-RP-CONSENT", async () => {
  const f = await repairFixture(), {runtime,item,run,events}=f, command=f.commandFor(), before=events();
  await expect(submitRunInput(runtime,run.id,"Correct",command.proposalEventId)).rejects.toThrow();
  for (const invalid of [{expectedRunEventSequence:1},{expectedDecisionSequence:0},{reviewRevisionId:item.sourceRevisionId}])
    await expect(submitReadinessRepair(runtime,item.id,{...command,...invalid})).rejects.toThrow();
  const proposal=before.find(e=>e.id===command.proposalEventId)!.event;
  if(proposal.tag!=="ARTIFACT_PROPOSAL_CREATED" || proposal.assessment?.edits.length!==2) throw Error("expected two targets");
  const edits=proposal.assessment.edits, db=runtime.database;
  const bases=new Map(edits.map(edit=>[edit.owner,selectedLifecycleRevision(db,item.id,edit.owner)!]));
  const review=lifecycleSchemas.R3.parse(readLifecycleRevision(db,command.reviewRevisionId).content).body;
  for(const edit of edits) {
    expect(bases.get(edit.owner)!.ref.id).toBe(edit.baseArtifactRefId);
    expect(()=>requireReviewEvidence(review,bases,new Map([[edit.owner,readLifecycleRevision(db,edit.postimageArtifactRefId).content]]))).toThrow("Missing correction");
  }
  expect(events()).toEqual(before); f.replies.count=0;
  const receipt=await submitReadinessRepair(runtime,item.id,command), after=events(), consent=after[before.length]!;
  expect(consent.event).toMatchObject({tag:"READINESS_FINDINGS_ACCEPTED",proposalEventId:command.proposalEventId,
    expectedRunEventSequence:command.expectedRunEventSequence,expectedDecisionSequence:command.expectedDecisionSequence,expectedSourceRevisionId:item.sourceRevisionId});
  expect(after[before.length+1]?.event).toMatchObject({tag:"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",proposalEventId:command.proposalEventId,consentEventId:consent.id,stageDecisionEventId:null});
  expect(receipt.event).toMatchObject({tag:"READINESS_REPAIR_RECORDED",consentEventId:consent.id});
  expect(after.slice(before.length).filter(e=>isProviderTurnTrigger(run,e,after)||e.event.tag==="HUMAN_INPUT_RECEIVED")).toEqual([]);
}, 30_000);
