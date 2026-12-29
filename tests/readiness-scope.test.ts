import { expect, test } from "bun:test";
import { expect as observe } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalJson } from "../src/core/canonical.ts";
import type { AdmittedArtifactProposalTuple, ArtifactProposalCreatedContent } from "../src/core/contracts.ts";
import { admitSignedTaskBlockForSchema, parseSignedTaskBlockFromPlan, signedOperationCarrierIsAdmitted } from "../src/core/execution.ts";
import { submitReadinessRepair } from "../src/daemon/stage-settlement.ts";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { loadApprovalsForWorkItem, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";
import { reachReadiness } from "./stage-readiness-repair.test.ts";

const request = "Review the records retention procedure. Do not delete records.";
const report = "Also deliver a readiness report in uat-output.txt containing ready.";
const procedure = "Before disposal verify retention dates. After disposal verify the audit log.";
const clean = "No current findings. You can continue the conversation.";

const review = async (intent: string) => {
  const f = await fixture(false,intent), {runtime,item} = f, db = runtime.database, prompts:string[]=[];
  expect(readFileSync(join(item.repositoryRoot,item.sourcePath),"utf8").includes(intent)).toBe(true);
  const outcomes = [{start:0,end:request.length,delegated:false}];
  if (intent!==request) outcomes.push({start:request.length+1,end:intent.length,delegated:true});
  const tasks = intent===request ? [] : [{taskId:"uat-task",outcome:1}];
  f.installReply((turn,context)=>{
    const [p,...rest] = journeyReply(runtime,item,turn,context) as [ArtifactProposalCreatedContent,...unknown[]];
    if (p.role==="PLAN") return [{...p,content:p.content.replace("Create uat-output.txt containing ready","Delete expired records")},...rest];
    if (p.role!=="R3") return [p,...rest];
    prompts.push(context.prompt);
    const scopeEvidence = {...p.scopeEvidence!,outcomes,tasks};
    if (prompts.length>1) return [{...p,scopeEvidence},...rest];
    const tuple = JSON.parse(context.prompt.match(/^- (\{.*"editBases":.*\})$/m)![1]!) as AdmittedArtifactProposalTuple;
    const base = tuple.editBases!.find(b=>b.owner==="PLAN")!;
    const prior = readFileSync(join(item.repositoryRoot,base.targetPath),"utf8"), start = prior.indexOf("Delete expired records");
    const draft = prior.replace(" -->",", FR-01 -->");
    const corrected = intent===request ? draft.replace(/^\{"version":1,.*$/m,'{"version":1,"tasks":[]}')
      : draft.replace("Delete expired records","Create uat-output.txt containing ready");
    const content = p.content.replace(clean,"Remove unauthorized deletion and document verification timing.");
    const edits = [{...base,content:corrected+procedure+"\n"}];
    const deviations = [{owner:"PLAN",start,end:start+"Delete expired records".length}];
    return [{...p,content,scopeEvidence:{...scopeEvidence,deviations},assessment:{result:"FINDINGS",edits}},...rest];
  });
  const run = await reachReadiness({...f,item});
  return {runtime,item,db,run,prompts};
};

const accept = async ({runtime,item,db,run}: Awaited<ReturnType<typeof review>>) => {
  const events = loadRunEvents(db,run.id);
  const proposal = events.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED");
  if (!proposal) throw Error("No scope correction offered: "+JSON.stringify(events.at(-1)?.event));
  return submitReadinessRepair(runtime,item.id,{
    expectedStage:"R3",expectedRunId:run.id,expectedSourceSha256:item.sourceSha256,
    expectedRunEventSequence:events.at(-1)!.sequence,expectedDecisionSequence:loadWorkItemDecisions(db,item.id).length,
    proposalEventId:proposal.id,revisionSha256:sha256Text(canonicalJson(proposal.event))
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
  const text=readFileSync(join(item.repositoryRoot,"docs/order/work-items",item.id,"implementation-plan.md"),"utf8");
  expect(text).toContain(procedure);
  expect(text).not.toContain("Delete expired records");
  expect(parseSignedTaskBlockFromPlan(new TextEncoder().encode(text)).tasks).toEqual([]);
  await expect(submitStageDecision(f.runtime,item.id,{
    expectedStage:"R3",expectedApprovalId:null,expectedRunId:clear.runId,expectedSourceSha256:item.sourceSha256,
    expectedDecisionSequence:loadWorkItemDecisions(db,item.id).length,expectedRunEventSequence:events().at(-1)!.sequence,
    decision:{tag:"ACCEPT",completion:{stage:"R3",outcome:"READY_FOR_SIGNOFF"},target:{tag:"PROPOSAL",proposalEventId:clear.id}}
  })).rejects.toThrow(/at least one signed task/);
  expect(loadWorkItem(db,item.id).stage).toBe("R3");
  expect(loadApprovalsForWorkItem(db,item.id)).toEqual([]);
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
  const bytes=readFileSync(join(item.repositoryRoot,"docs/order/work-items",item.id,"implementation-plan.md"));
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
