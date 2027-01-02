import { expect, test } from "bun:test";
import { expect as observe } from "@playwright/test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { canonicalJson } from "../src/core/canonical.ts";
import type { ProviderProposal } from "../src/core/contracts.ts";
import { selectedLifecycleRevision } from "../src/shell/lifecycle-revisions.ts";
import { lifecycleSchemas } from "../src/core/lifecycle-content.ts";
import { admitSignedTaskBlockForSchema, parseSignedTaskBlockFromPlan, signedOperationCarrierIsAdmitted } from "../src/core/execution.ts";
import { submitReadinessRepair } from "../src/daemon/stage-settlement.ts";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { loadApprovalsForWorkItem, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";
import { reachReadiness } from "./stage-readiness-repair.test.ts";

const request = "Review the records retention procedure. Do not delete records.";
const report = "Also deliver a readiness report in uat-output.txt containing ready.";
const procedure = "Before disposal verify retention dates. After disposal verify the audit log.";

const review = async (intent: string) => {
  const f = await fixture(false,intent), {runtime,item} = f, db = runtime.database, prompts:string[]=[];
  expect(selectedLifecycleRevision(db,item.id,"SOURCE")?.content.body).toMatchObject({outcome:intent});
  f.installReply((turn,context)=>{
    const [p,...rest] = journeyReply(runtime,item,turn,context) as [ProviderProposal,...unknown[]];
    if (p.role==="PLAN") return [{...p,content:p.content.replace("Create uat-output.txt containing ready","Delete expired records")},...rest];
    if (p.role!=="R3") return [p,...rest];
    const doc=JSON.parse(p.content), check=doc.body.checks[0], only=intent===request;
    if(prompts.push(context.prompt)>1){
      if(only) check.subjects=check.subjects.filter((s:{kind:string})=>s.kind!=="TASK");
      return [{...p,content:canonicalJson(doc)},...rest];
    }
    const prior=selectedLifecycleRevision(db,item.id,"PLAN")!, plan=lifecycleSchemas.PLAN.parse(prior.content);
    const base={owner:"PLAN",artifactRefId:prior.ref.id,baseSha256:prior.ref.sha256};
    const body=only?{taskBlock:{version:1,tasks:[]},coverage:[{kind:"DOCUMENT_ONLY",requirementId:"RQ-01",reason:procedure}]}:
      {...plan.body,taskBlock:{version:1,tasks:[{...plan.body.taskBlock.tasks[0],objective:"Create uat-output.txt containing ready"}]}};
    const edits=[{...base,content:canonicalJson({...plan,body:{...body,narrative:procedure}})}];
    const evidence=only?{kind:"STRUCTURAL",target:{owner:"PLAN",key:"PLAN",field:"taskBlock"}}:{kind:"TEXT",locations:[
      {...base,start:0,end:22,path:[{field:"body"},{field:"taskBlock"},{field:"tasks"},{taskId:"uat-task"},{field:"objective"}]}]};
    check.findingIds=["F1"]; doc.body.findings=[{id:"F1",owner:"PLAN",explanation:"Remove unauthorized deletion.",evidence}];
    const content=canonicalJson(doc), deviations=only?[]:[{owner:"PLAN",passage:"Delete expired records"}];
    return [{...p,content,scopeEvidence:{...p.scopeEvidence!,deviations},assessment:{result:"FINDINGS",edits}},...rest];
  });
  return {...f,db,prompts,run:await reachReadiness(f)};
};

const accept = async ({runtime,item,db,run}: Awaited<ReturnType<typeof review>>) => {
  const events = loadRunEvents(db,run.id);
  const proposal = events.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED");
  if (proposal?.event.tag!=="ARTIFACT_PROPOSAL_CREATED"||!proposal.event.assessment) throw Error("No scope correction offered: "+JSON.stringify(events.at(-1)?.event));
  return submitReadinessRepair(runtime,item.id,{
    expectedStage:"R3",expectedRunId:run.id,expectedSourceRevisionId:item.sourceRevisionId,
    expectedRunEventSequence:events.at(-1)!.sequence,expectedDecisionSequence:loadWorkItemDecisions(db,item.id).length,
    proposalEventId:proposal.id,reviewRevisionId:proposal.event.assessment.reviewRevisionId
  });
};

test("R3-DOCUMENT-REVIEW",async()=>{
  const f=await review(request), {item,db,prompts}=f;
  const receipt=await accept(f);
  const reviews=()=>loadRunsForWorkItem(db,item.id).filter(r=>r.stage==="R3");
  await observe.poll(()=>reviews().length,{timeout:10000}).toBe(2);
  const events=()=>loadRunEvents(db,reviews().at(-1)!.id);
  await observe.poll(()=>events().at(-1)?.event.tag,{timeout:10000}).toBe("AGENT_MESSAGE_FINAL");
  expect(events()[0]?.event).toMatchObject({tag:"STAGE_STARTED",reassessmentReceiptId:receipt.id});
  const clear=events().find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!;
  expect(clear.event).toMatchObject({assessment:{result:"CLEAR"}});
  expect(prompts.map(prompt=>prompt.includes(request))).toEqual([true,true]);
  const text=canonicalJson(selectedLifecycleRevision(db,item.id,"PLAN")!.content);
  expect(text).toContain(procedure); expect(text).not.toContain("Delete expired records");
  expect(parseSignedTaskBlockFromPlan(new TextEncoder().encode(text)).tasks).toEqual([]);
  await f.page.goto(f.origin+"/?workItem="+item.id);
  await observe(f.page.getByText("current Change/Defect PLAN requires at least one signed task",{exact:true})).toBeVisible({timeout:10000});
  await observe(f.page.getByTestId("stage-decision-accept")).toBeDisabled();
  await expect(submitStageDecision(f.runtime,item.id,{
    expectedStage:"R3",expectedApprovalId:null,expectedRunId:clear.runId,expectedSourceRevisionId:item.sourceRevisionId,
    expectedDecisionSequence:loadWorkItemDecisions(db,item.id).length,expectedRunEventSequence:events().at(-1)!.sequence,
    decision:{tag:"ACCEPT",completion:{stage:"R3",outcome:"READY_FOR_SIGNOFF"},target:{tag:"PROPOSAL",proposalEventId:clear.id}}
  })).rejects.toThrow(/at least one signed task/);
  expect(loadWorkItem(db,item.id).stage).toBe("R3"); expect(loadApprovalsForWorkItem(db,item.id)).toEqual([]);
},45000);

test("R3-DELIVERY-BOUNDARY",()=>{
  const task={id:"report",objective:report,scope:["uat-output.txt"],exclusions:[],dependsOn:[],
    changeSurface:["uat-output.txt"],concernIds:["reports"],authorityRefs:["REPORT"],acceptanceRefs:["READY"],
    gateIds:["check-report"],criterionProofs:[{acceptanceRef:"READY",targets:[{kind:"GATE" as const,id:"check-report"}]}]};
  const admit=(tasks:typeof task[])=>admitSignedTaskBlockForSchema("change-v3",{version:1,tasks});
  expect(admit([task]).tasks).toHaveLength(1);
  expect(()=>admit([])).toThrow(/at least one signed task/);
  expect(()=>admit([{...task,gateIds:[]}])).toThrow(/gateIds/);
  expect(()=>signedOperationCarrierIsAdmitted({...task,criterionProofs:[]},new Set(),new Map(),"PLAN")).toThrow(/proof/);
});

test("R3-MIXED-SCOPE",async()=>{
  const intent=request+" "+report;
  const f=await review(intent), {item,db,prompts}=f;
  await accept(f);
  const bytes=Buffer.from(canonicalJson(selectedLifecycleRevision(db,item.id,"PLAN")!.content));
  expect(bytes.toString()).toContain(procedure);
  const {tasks}=parseSignedTaskBlockFromPlan(bytes);
  expect(tasks).toHaveLength(1);
  expect(tasks[0]).toMatchObject({objective:"Create uat-output.txt containing ready",changeSurface:["uat-output.txt"],
    criterionProofs:[{acceptanceRef:"uat-criterion",targets:[{kind:"GATE",id:"uat-gate"}]}]});
  expect(tasks[0]?.operationIds??[]).toEqual([]);
  expect(existsSync(join(item.repositoryRoot,"uat-output.txt"))).toBe(false);
  expect(loadWorkItem(db,item.id).stage).toBe("R3");
  expect(prompts[0]?.includes(intent)).toBe(true);
},45000);
