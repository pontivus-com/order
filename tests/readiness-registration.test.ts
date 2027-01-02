import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { observeProposalAdoptionEligibility } from "../src/daemon/stage-settlement.ts";
import { loadRunsForWorkItem, loadRunEvents, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";
import { execFileSync } from "node:child_process";
import { reachReadiness } from "./stage-readiness-repair.test.ts";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";
import { signOffWorkItem } from "../src/daemon/approval-authority.ts";
import { selectedLifecycleRevision } from "../src/shell/lifecycle-revisions.ts";
import { requirementGaps, resolveProjectAuthority } from "../src/core/governance.ts";
import { publicationRegistration, publicationPaths } from "../src/core/stage-admission.ts";
import { type ReadinessGap, type Registration } from "../src/core/contracts.ts";
import { p3Material, requireCurrentR2Material } from "../src/daemon/authority.ts";
import { parseProjectManifestText } from "../src/shell/project.ts";
import { prepareRegistration } from "../src/shell/registration.ts";
import { sha256Text } from "../src/shell/runtime.ts";

const source="docs/functional.md", text="# Reports\n<!-- order-requirement:REPORT-7 -->\nInclude totals.\n";
const manifest='version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = ["docs/functional.md"]\np4 = []\np5 = []\np6 = []\n[refs]\n';
const encoded=new TextEncoder(), sources=new Map([[source,p3Material(encoded.encode(text))]]);
const request=[{source,key:"REPORT-7",sourceSha256:sha256Text(text)}];
const authority=(content=manifest)=>resolveProjectAuthority(parseProjectManifestText(content),
  {p1:[],p2:[],p3:[source],p4:[],p5:[],p6:[]},[],sources);
const document=(authorityRef:string)=>JSON.stringify({formatVersion:2,authorityRefs:[],body:{
  requirements:[{id:"RQ-1",statement:"Report totals.",disposition:{kind:"REFERENCE",authorityRef}}]}});

test("R3-REGISTRATION", () => {
  const material=document("REPORT-7");
  expect(requirementGaps("change-v3","R2",material,sources,{})).toMatchObject({
    gaps:[{source,candidates:[{key:"REPORT-7",missingRow:false,missingBinding:true}]}]});
  const gaps:ReadinessGap[]=[];
  requireCurrentR2Material("change-v3",material,authority(),[],gaps);
  expect(gaps).toEqual([{owner:"R2",code:"BINDING_REQUIRED",key:"REPORT-7"}]);
  expect(()=>requireCurrentR2Material("change-v3",material,authority())).toThrow("BINDING_REQUIRED");
  expect(requireCurrentR2Material("change-v3",material,authority(),request)).toEqual(["REPORT-7"]);
  for(const additions of [[],request] as Registration["additions"][]) {
    for(const preview of [[],undefined]) {
      expect(()=>requireCurrentR2Material("change-v3",document("FR-99"),authority(),additions,preview)).toThrow("FR-99");
      expect(()=>requireCurrentR2Material("change-v3",document(""),authority(),additions,preview)).toThrow();
    }
  }
  const wrong=[{...request[0]!,sourceSha256:sha256Text("earlier edition")}];
  expect(()=>requireCurrentR2Material("change-v3",material,authority(),wrong)).toThrow("source changed");
  expect(()=>requireCurrentR2Material("change-v3",material,authority(),[...request,...request])).toThrow("duplicate");
});

test("R3-REGISTRATION-RECOVERY", () => {
  const registration=prepareRegistration(encoded.encode(manifest),request);
  const expected=manifest+'"REPORT-7" = "docs/functional.md"\n';
  expect(registration.baseContent).toBe(manifest);
  expect(registration.content).toBe(expected);
  const proposal={tag:"ARTIFACT_PROPOSAL_CREATED",role:"R2",authorityLayer:null,rationale:"Include totals.",
    target:{kind:"LIFECYCLE",candidateRevisionId:"artifact_00000000-0000-4000-8000-000000000001",expectedBaseRevisionId:null},
    supersedesProposalEventId:null,registration} as const;
  expect(publicationPaths({...proposal,registration:undefined},"REVIEW")).toEqual([]);
  expect(publicationPaths(proposal,"REVIEW")).toEqual([source,"pontivus-order.toml"]);
  expect(publicationRegistration(proposal,"REPAIR")).toBeUndefined();
  expect(publicationRegistration({...proposal,role:"R3"},"REVIEW")).toBeUndefined();
  expect(publicationRegistration({...proposal,role:"R3"},"REPAIR")).toEqual(registration);
  expect(()=>requireCurrentR2Material("change-v3",document("REPORT-7"),authority())).toThrow("BINDING_REQUIRED");
  expect(requireCurrentR2Material("change-v3",document("REPORT-7"),authority(expected))).toEqual(["REPORT-7"]);
  expect(prepareRegistration(encoded.encode(expected),request).content).toBe(expected);
  expect(()=>prepareRegistration(encoded.encode(expected),[{...request[0]!,source:"other.md"}])).toThrow("remap");
});

test("R2 registration through signoff",async()=>{
  const f=await fixture(), {runtime,item,page}=f, root=item.repositoryRoot, manifestPath=join(root,"pontivus-order.toml");
  const initial=readFileSync(manifestPath,"utf8").replace('FR-01 = "docs/functional.md"\n',"");
  writeFileSync(manifestPath,initial);
  const commit=()=>execFileSync("git",["-C",root,"-c","core.hooksPath=/dev/null","commit","-qm","Fixture authority","--","pontivus-order.toml"]);
  commit();
  const digest=sha256Text(readFileSync(join(root,source),"utf8"));
  let originalResearch="";
  f.installReply((turn,context)=>{
    const reply=journeyReply(runtime,item,turn,context) as {role?:string}[];
    if(reply[0]?.role!=="R2") return reply;
    expect(readFileSync(manifestPath,"utf8")).toBe(initial);
    originalResearch=selectedLifecycleRevision(runtime.database,item.id,"R1")!.ref.id;
    return [{...reply[0],registrationRequest:[{key:"FR-01",source,sourceSha256:digest}]},...reply.slice(1)];
  });
  const run=await reachReadiness(f);
  expect(readFileSync(manifestPath,"utf8")).toContain('"FR-01" = "docs/functional.md"');
  expect(selectedLifecycleRevision(runtime.database,item.id,"R1")?.baseArtifactRefId).toBe(originalResearch);
  commit(); await pendingApproval({f,run});
  const pkg=await (await page.request.get(f.origin+"/api/work-items/"+item.id+"/signoff-package")).json();
  const approval=await signOffWorkItem(runtime,item.id,pkg.packageHash,"Operator");
  expect(approval).toMatchObject({workItemId:item.id,approvedBy:"Operator",packageHash:pkg.packageHash,
    baselineCommit:execFileSync("git",["-C",root,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),
    planArtifactRefId:selectedLifecycleRevision(runtime.database,item.id,"PLAN")!.ref.id});
},60000);

for(const register of [false,true]) test("R2 stale DELTA refusal "+(register?"with":"without")+" registration",async()=>{
  const f=await fixture(), {runtime,item,page}=f, db=runtime.database, path=join(item.repositoryRoot,source);
  await page.goto("about:blank"); const manifestPath=join(item.repositoryRoot,"pontivus-order.toml");
  const original=readFileSync(manifestPath,"utf8"), p3=readFileSync(path,"utf8")+(register?"\n"+text:""); writeFileSync(path,p3);
  f.installReply((turn,context)=>{
    const reply=journeyReply(runtime,item,turn,context) as {role?:string}[];
    if(reply[0]?.role!=="R2") return reply;
    const content=document(register?"REPORT-7":"FR-01").replace("REFERENCE","DELTA");
    return [{...reply[0],content,registrationRequest:register?[{...request[0],sourceSha256:sha256Text(p3)}]:undefined},...reply.slice(1)];
  });
  const base={expectedSourceRevisionId:item.sourceRevisionId,expectedApprovalId:null};
  await submitStageDecision(runtime,item.id,{...base,expectedStage:"IDEA",expectedDecisionSequence:0,expectedRunId:null,expectedRunEventSequence:0,decision:{tag:"START_RESEARCH"}});
  for(const stage of ["R1","R2"] as const){
    const run=loadRunsForWorkItem(db,item.id).findLast(r=>r.stage===stage)!;
    await runtime.stageTurnTasks.get(run.id); while(runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
    const events=loadRunEvents(db,run.id), proposal=events.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!, sequence=events.at(-1)!.sequence;
    const accept=()=>submitStageDecision(runtime,item.id,{...base,expectedStage:stage,expectedDecisionSequence:stage==="R1"?1:2,expectedRunId:run.id,expectedRunEventSequence:sequence,
      decision:{tag:"ACCEPT",target:{tag:"PROPOSAL",proposalEventId:proposal.id},completion:stage==="R1"?{stage,outcome:"CONFIRMED"}:{stage,outcome:"ACCEPTED"}}});
    if(!proposal) throw Error(JSON.stringify(events.at(-1)?.event)); if(stage==="R1"){await accept();continue;}
    expect(await observeProposalAdoptionEligibility(runtime,proposal.id,run.id,sequence)).toEqual(proposal);
    writeFileSync(path,p3+"\nAn unapproved change.\n");
    await expect(observeProposalAdoptionEligibility(runtime,proposal.id,run.id,sequence)).rejects.toThrow(); await expect(accept()).rejects.toThrow();
    expect(loadWorkItemDecisions(db,item.id)).toHaveLength(2); expect(readFileSync(manifestPath,"utf8")).toBe(original);
  }
},30000);
