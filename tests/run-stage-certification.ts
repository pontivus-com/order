// Actual packaged daemon, actual HTTP handlers, actual pinned OpenCode and
// controlled model exchanges. No seeded WorkItems, conformance or Approval.
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, renameSync, rmSync, symlinkSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import {
  ArtifactRefSchema, ApprovalSchema, InstallationReadinessSchema, RunSchema, RunEventSchema,
  WorkItemSchema, WorkItemDocumentationGitStatusSchema, WorkItemDocumentationCommitSchema, ProviderDiagnosticRecordSchema,
  SignoffPackageSchema, ExecutionTaskSchema, CandidateReviewEventSchema, StageCompletionSchema, OpenCodeAccountStateSchema, type WorkItem, type Run, type RunEvent, type StageCompletion,
} from "../src/core/contracts.ts";
import { command, packageCandidate } from "./packaged-candidate.ts";
import { driveScenarioSchema, type DriveScenario } from "./drive-scenario-contract.ts";

const root=process.argv[2];
if(!root)throw new Error("Private scenario root is required");
const binary=process.env.PONTIVUS_ORDER_OPENCODE_BIN,driveRoot=process.env.PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT;
if(!binary||!driveRoot)throw new Error("Exact OpenCode/Drive tooling is required");
const candidate=await packageCandidate(root,resolve("."));
const installed=(path:string)=>pathToFileURL(join(candidate.app,path)).href;
const cli:typeof import("../src/cli.ts")=await import(installed("src/cli.ts"));
const config:typeof import("../src/shell/config.ts")=await import(installed("src/shell/config.ts"));
const server:typeof import("../src/daemon/server.ts")=await import(installed("src/daemon/server.ts"));
const op:typeof import("../src/shell/opencode.ts")=await import(installed("src/shell/opencode.ts"));
const runtime:typeof import("../src/shell/runtime.ts")=await import(installed("src/shell/runtime.ts"));
const sources:typeof import("../src/core/work-item-source.ts")=await import(installed("src/core/work-item-source.ts"));
const hash=(text:string)=>"sha256:"+createHash("sha256").update(text).digest("hex");
const assert=(condition:unknown,detail:string):void=>{if(!condition)throw new Error(detail);};

const target=join(root,"adopter"),state=join(root,"state"),harness=join(root,"drive"),home=join(root,"home");
for(const path of [target,state,harness,home,join(target,"docs"),join(target,"src")])mkdirSync(path);
const project="productive-adopter";
const sourceMarker="CERTIFICATION_ADOPTER_ROOT_AUTHORITY";
const productMarker="CERTIFICATION_ADOPTER_PRODUCT_REQUIREMENT";
const dependencyMarker="CERTIFICATION_IGNORED_RECHARTS_INSTRUCTIONS";
const ignored="node_modules/.pnpm/recharts@3.0.0/node_modules/recharts/AGENTS.md";
writeFileSync(join(target,"AGENTS.md"),"# "+sourceMarker+"\n");
writeFileSync(join(target,"src/AGENTS.md"),"# Exact nested project instruction\n");
writeFileSync(join(target,"docs/product.md"),"# "+productMarker+"\n\nThe target must export value 2.\n");
writeFileSync(join(target,"src/value.ts"),"export const value = 1;\n");
writeFileSync(join(target,".gitignore"),"/node_modules/\n");
writeFileSync(join(target,"pontivus-order.toml"),[
  "version = 1",'projectId = "'+project+'"',"","[authority]",
  'p1 = ["AGENTS.md","src/AGENTS.md"]',"p2 = []",'p3 = ["docs/product.md"]',"p4 = []","p5 = []","p6 = []",
  "","[refs]",'GW-FR-CERTIFICATION = "docs/product.md"',
  "","[governance.fitness]",'GW-P1-FCIS = ["architecture"]',
  "","[concerns.shell]",'authority = ["docs/product.md"]','paths = ["src/**"]','gates = ["test"]',
  "","[verification.test]", "argv = "+JSON.stringify(["bash","-c","grep -Fxq 'export const value = 2;' src/value.ts"]),
  'cwd = "."',"timeoutSeconds = 30",'inheritEnv = ["PATH"]','materialRefs = ["docs/product.md"]',
  "","[verification.architecture]", "argv = "+JSON.stringify(["bash","-c","test -f AGENTS.md && test -f src/AGENTS.md && test $(find src -type f | wc -l) -eq 2"]),
  'cwd = "."',"timeoutSeconds = 30",'inheritEnv = ["PATH"]','materialRefs = ["AGENTS.md","src/AGENTS.md"]',"",
].join("\n"));
command(target,["git","init","-q"]);
command(target,["git","config","--local","user.name","Order certification"]);
command(target,["git","config","--local","user.email","certification@example.invalid"]);
command(target,["git","add","."]);command(target,["git","commit","-qm","adopter baseline"]);
mkdirSync(join(target,ignored.slice(0,ignored.lastIndexOf("/"))),{recursive:true});
writeFileSync(join(target,ignored),dependencyMarker+"\n");
const wrapper=join(harness,"opencode");
writeFileSync(wrapper,readFileSync("tests/fixtures/opencode-drive-wrapper.sh"),{mode:0o755});
writeFileSync(join(harness,"real-path"),binary+"\n");
const reserve=()=>Bun.listen({hostname:"127.0.0.1",port:0,socket:{data(){}}});
const port=reserve();const bind="127.0.0.1:"+port.port;port.stop(true);
const env={...process.env,HOME:home,PONTIVUS_ORDER_STATE_ROOT:state,PONTIVUS_ORDER_BIND:bind,PONTIVUS_ORDER_OPENCODE_BIN:wrapper};
const model={providerID:"simulation",id:"order-sim-model"};
// Seed only the isolated provider credential prerequisite through the real
// pinned integration API. This is controlled simulation, not live OAuth.
const control=await op.startOpenCodeAccountControl(state,env);
try{
  assert((await op.listOpenCodeAccounts(control)).length===0,"account store was not fresh");
  await control.client.credential.create({
    integrationID:"opencode",label:"certification",value:{
      type:"oauth",methodID:"device",refresh:"order-test-refresh",access:"order-test-access",
      expires:Date.now()+86_400_000,metadata:{orgName:"Order certification"},
    },activate:true,
  });
  assert((await op.listOpenCodeAccounts(control)).some(account=>account.active&&account.status.status==="READY"),"simulation credential not active");
}finally{await op.stopOpenCodeAccountControl(control);}
config.writeOrderConfig(state,{version:4,model,repositoryRoots:[target],referenceRoots:[]});
let setupOutput="";
const setupExit=await cli.runCli(["setup","--reconfigure"],env,text=>{setupOutput+=text;},text=>{throw new Error(text);},
  async prompt=>{
    if(/^Select model \[/.test(prompt)||/^New first (target|STAGE reference) root/.test(prompt))return "";
    throw new Error("Unexpected setup question: "+prompt);
  });
assert(setupExit===0&&setupOutput.includes("Order configuration complete"),"real setup reconfiguration failed");
let daemon=await server.startOrderDaemon(env);
const base="http://"+bind;
let cookie="";
const children=new Set<ReturnType<typeof Bun.spawn>>();
const observations:unknown[]=[];
const request=async(method:string,path:string,body?:unknown,extra:Record<string,string>={})=>{
  return fetch(base+path,{method,redirect:"manual",headers:{
    ...(cookie?{Cookie:cookie}:{}),...(method==="GET"?{}:{Origin:base,"Content-Type":"application/json"}),
    ...extra,
  },...(body===undefined?{}:{body:JSON.stringify(body)})});
};
const json=async(method:string,path:string,body?:unknown,expected=200):Promise<unknown>=>{
  const result=await request(method,path,body);
  if(result.status!==expected)throw new Error(method+" "+path+" returned "+result.status+": "+await result.text());
  return result.json();
};
const workPath=(id:string)=>"/api/work-items/"+id;
const events=async(run:Run):Promise<readonly RunEvent[]>=>RunEventSchema.array().parse(await json("GET","/api/runs/"+run.id+"/events"));
const runs=async(work:WorkItem):Promise<readonly Run[]>=>RunSchema.array().parse(await json("GET",workPath(work.id)+"/runs"));
const wait=async<T>(label:string,check:()=>Promise<T|null>):Promise<T>=>{
  const deadline=Date.now()+120_000;
  while(Date.now()<deadline){
    const value=await check();if(value!==null)return value;
    await Bun.sleep(100);
  }
  throw new Error("Timed out: "+label);
};
const currentRun=async(work:WorkItem,run:Run)=>(await runs(work)).find(value=>value.id===run.id)!;
const waitRun=async(work:WorkItem,run:Run,status:Run["status"])=>
  wait(status+" for "+run.id,async()=>{
    const value=await currentRun(work,run);
    if(value.status===status)return value;
    if(["FAILED","BLOCKED","CANCELLED","COMPLETED"].includes(value.status))
      throw new Error("Unexpected terminal Run "+JSON.stringify(value)+" events "+JSON.stringify(await events(run)));
    return null;
  });
const waitEvent=async(work:WorkItem,run:Run,tag:RunEvent["event"]["tag"])=>
  wait(tag+" for "+run.id,async()=>{
    const value=(await events(run)).find(event=>event.event.tag===tag);
    if(value)return value;
    const latest=await currentRun(work,run);
    if(["FAILED","BLOCKED","CANCELLED","COMPLETED"].includes(latest.status))
      throw new Error("Run ended before "+tag+": "+JSON.stringify(await events(run)));
    return null;
  });
const launch=(value:unknown,queued=false)=>{
  const scenario=driveScenarioSchema.parse(value);
  const name="case-"+crypto.randomUUID(),dir=join(harness,name);mkdirSync(dir);
  const ui=reserve(),backend=reserve();
  const endpoints={ui:"ws://127.0.0.1:"+ui.port,backend:"ws://127.0.0.1:"+backend.port};
  writeFileSync(join(dir,"certification.json"),JSON.stringify({endpoints}));
  ui.stop(true);backend.stop(true);
  writeFileSync(join(dir,"scenario.json"),JSON.stringify({...scenario,autoSettle:true}));
  if(queued)appendFileSync(join(harness,"case-queue"),name+"\n");
  else writeFileSync(join(harness,"active-case"),name+"\n");
  const child=Bun.spawn(["bun",resolve("tests/opencode-drive-controller.ts")],{
    env:{...process.env,PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT:driveRoot,ORDER_SD20_BACKEND_ENDPOINT:endpoints.backend,ORDER_DRIVE_SCENARIO_ROOT:dir,ORDER_DRIVE_QUEUED:queued?"1":"0"},
    stdout:"ignore",stderr:"inherit",
  });
  children.add(child);
  return {dir,child,scenario};
};
const settle=async(caseRun:ReturnType<typeof launch>)=>{
  const exit=await wait("Drive exact settlement",async()=>caseRun.child.exitCode===null?null:caseRun.child.exitCode);
  children.delete(caseRun.child);
  assert(exit===0&&readFileSync(join(caseRun.dir,"settled"),"utf8")==="settled\n","Drive scenario did not settle");
  const entries=readFileSync(join(caseRun.dir,"requests.jsonl"),"utf8").trim().split("\n").map(line=>JSON.parse(line));
  assert(!entries.some(entry=>entry.kind==="unexpected"),"unexpected provider exchange");
  const count=caseRun.scenario.steps.length+1+caseRun.scenario.continuations.reduce((n,turn)=>n+turn.steps.length+1,0);
  assert(entries.filter(entry=>entry.kind==="normal").length===count,"missing productive exchange");
  return entries;
};
const create=async(title:string)=>WorkItemSchema.parse(await json("POST","/api/work-items",{projectId:project,schemaId:"change-v2",title,concernIds:["shell"]},201));
const begin=async(work:WorkItem)=>RunSchema.parse(await json("POST",workPath(work.id)+"/runs",{mode:"INTERACTIVE"},201));
const input=async(run:Run,text:string,requestEventId:string|null)=>RunEventSchema.parse(await json("POST","/api/runs/"+run.id+"/input",{text,requestEventId}));
const stageMarkdown=(stage:StageCompletion["stage"]):string=>{
  const template=sources.stageTemplateForSchema("change-v2",stage);
  if(template===null)throw new Error("stage template missing");
  let text=template.replace(/^## (.+)$/gm,"## $1\n\nCertified fixture proposition for "+stage+".");
  if(stage==="R2")text=text.replace("|  |  |  |","| Exact export value | REFERENCE | GW-FR-CERTIFICATION |")
    .replace(" -->",", GW-FR-CERTIFICATION -->");
  if(stage==="PLAN")text=text.replace(" -->",", GW-FR-CERTIFICATION -->")+"\n\n```order-tasks\n"+
    JSON.stringify({version:1,tasks:[{id:"T1",objective:"Change exact export value to 2",dependsOn:[],
      scope:["src/value.ts"],exclusions:[],acceptanceRefs:["GW-FR-CERTIFICATION"],changeSurface:["src/value.ts"],
      gateIds:["test"],authorityRefs:["GW-FR-CERTIFICATION"],concernIds:["shell"]}]})+"\n```";
  return text.trimEnd()+"\n";
};
const patchFor=(path:string,text:string)=>"diff --git a/"+path+" b/"+path+"\nnew file mode 100644\n--- /dev/null\n+++ b/"+path+
  "\n@@ -0,0 +1,"+text.slice(0,-1).split("\n").length+" @@\n"+text.slice(0,-1).split("\n").map(line=>"+"+line).join("\n")+"\n";
try{
  const anonymous=await request("GET","/api/work-items");
  assert(anonymous.status===401,"unauthenticated browser request admitted");
  const health=await request("GET","/api/health");
  assert(health.status===200,"health unavailable");
  const token=runtime.loadDaemonToken(state);
  const readiness=InstallationReadinessSchema.parse(await (await request("GET","/api/settings/readiness",undefined,{Authorization:"Bearer "+token})).json());
  assert(readiness.ready,"packaged application is not productively ready: "+JSON.stringify(readiness));
  let openOutput="";
  assert(await cli.runCli(["open"],env,text=>{openOutput+=text;})===0,"CLI open failed");
  const location=openOutput.trim();
  const connected=await fetch(location,{redirect:"manual"});
  assert(connected.status===303,"actual browser bootstrap failed");
  cookie=connected.headers.get("set-cookie")?.split(";")[0]??"";
  assert(cookie.startsWith("pontivus_order_session="),"browser session missing");
  const reused=await fetch(location,{redirect:"manual"});
  assert(reused.status===401,"connect token was reusable");
  const rejectedOrigin=await request("POST","/api/work-items",{}, {Origin:"http://127.0.0.1:1"});
  assert(rejectedOrigin.status===403,"incorrect Origin accepted");
  let work=WorkItemSchema.parse(await json("POST","/api/work-items",{projectId:project,schemaId:"change-v2",title:"Exact export remediation",concernIds:["shell"]},201));
  assert(work.stage==="IDEA"&&existsSync(join(target,work.sourcePath)),"intake did not create canonical source");
  // Run isolated failure-origin probes before the happy chain: a failed
  // downstream stage must not masquerade as successful baseline reproduction.
  const providerFailures: Record<string,{run:Run;events:readonly RunEvent[];diagnostics:unknown[];trace:unknown[]}>={};
  const assertProviderFailure=async(item:WorkItem,run:Run,trace:unknown[]=[])=>{
    const failed=await waitRun(item,run,"FAILED");
    const history=await events(run);
    const detail=history.find(event=>event.event.tag==="PROVIDER_FAILED");
    assert(failed.terminalClassification==="PROVIDER_FAILURE"&&detail?.event.tag==="PROVIDER_FAILED"&&detail.event.detail.length>0,
      "provider-origin failure not durably classified");
    assert(!history.some(event=>event.event.tag==="PRODUCTIVE_INVOCATION_FAILED"||event.event.tag==="ARTIFACT_PROPOSAL_CREATED"||event.event.tag==="STAGE_COMPLETED"),
      "provider failure was misclassified or promoted material");
    const diagnostics=[];
    for(const event of history){
      if(event.event.tag!=="PROVIDER_DIAGNOSTICS_RECORDED")continue;
      for(const evidence of event.event.evidence){
        if(!evidence.relativePath.endsWith("/diagnostic.json"))continue;
        const response=await request("GET","/api/runs/"+run.id+"/evidence?path="+encodeURIComponent(evidence.relativePath));
        if(!response.ok)throw new Error("missing exact diagnostic evidence");
        const bytes=new Uint8Array(await response.arrayBuffer());
        assert("sha256:"+createHash("sha256").update(bytes).digest("hex")===evidence.sha256,"diagnostic evidence hash mismatch");
        diagnostics.push(ProviderDiagnosticRecordSchema.parse(JSON.parse(new TextDecoder().decode(bytes))));
      }
    }
    return {run:failed,events:history,diagnostics,trace};
  };
  {
    const item=await create("Productive process startup failure");
    const name="case-"+crypto.randomUUID(),dir=join(harness,name);mkdirSync(dir);
    writeFileSync(join(dir,"startup-failure"),"fault\n");
    writeFileSync(join(harness,"active-case"),name+"\n");
    const run=await begin(item);
    const failed=await assertProviderFailure(item,run);
    assert(failed.run.providerSessionId===null,"failed startup bound a session");
    assert(!existsSync(join(dir,"requests.jsonl")),"startup fault reached the model");
    providerFailures["OC-41"]=failed;
    rmSync(join(harness,"active-case"));
  }
  {
    const item=await create("Exhausted provider format repair");
    const scenario=launch({prompt:"Order lifecycle stage: R1",requiredContext:[sourceMarker],
      forbiddenContext:[dependencyMarker],steps:[],rawOutput:"not an event array",
      continuations:[{prompt:"Re-encode the immediately preceding answer without changing its meaning.",
        forbiddenContext:[],steps:[],rawOutput:"still not an event array"}]});
    const run=await begin(item);
    const failed=await assertProviderFailure(item,run);
    const trace=await settle(scenario);
    assert(trace.filter(entry=>entry.kind==="normal").length===2,"format repair did not have exactly two model exchanges");
    assert(failed.diagnostics.length===1,"missing canonical failed-turn diagnostic");
    providerFailures["OC-45"]={...failed,trace};
  }
  const stageResults=[];
  for(const stage of ["R1","R2","DESIGN","PLAN","R3"] as const){
    const path=sources.workItemDocumentPath("docs/order/work-items",work.id,stage);
    const markdown=stageMarkdown(stage);
    const layer=stage==="R1"?"P1":stage==="R2"?"P3":stage==="DESIGN"?"P6":"P7";
    const proposal=[{tag:"AGENT_MESSAGE_FINAL",text:"Review the exact proposed "+stage+" artifact",evidence:[]},
      {tag:"ARTIFACT_PROPOSAL_CREATED",targetPath:path,baseSha256:null,role:stage,authorityLayer:layer,unifiedDiff:patchFor(path,markdown),rationale:"Exact stage fixture"}];
    const requiredContext=["Order authority (read-only):","GW-DOC-LIFECYCLE-CONTEXT-V2",sourceMarker,productMarker];
    const firstTurn={
      prompt:"Order lifecycle stage: "+stage,requiredContext,forbiddenContext:[dependencyMarker],
      steps:stage==="R1"?[
        {tool:"read",input:{path:"AGENTS.md"},required:[sourceMarker],forbidden:[]},
        {tool:"read",input:{path:ignored},required:["File not found"],forbidden:[dependencyMarker]},
      ]:[],
      finalEvents:stage==="R1"?[{tag:"HUMAN_INPUT_REQUESTED",category:"INFORMATION",question:"Confirm the intended export."}]:proposal,
      continuations:stage==="R1"?[{prompt:"Human input: Confirm export value 2.",requiredContext,forbiddenContext:[dependencyMarker],steps:[],finalEvents:proposal}]:[],
    };
    const proposalCase=launch(firstTurn);
    const proposing=await begin(work);
    assert(proposing.stage===stage,"wrong owning stage");
    let initialSession:string|null=null;
    if(stage==="R1"){
      const waiting=await waitRun(work,proposing,"WAITING_FOR_INPUT");
      initialSession=waiting.providerSessionId;
      const question=await waitEvent(work,proposing,"HUMAN_INPUT_REQUESTED");
      assert(initialSession!==null,"Research did not bind a provider session");
      const received=await input(proposing,"Confirm export value 2.",question.id);
      assert(received.event.tag==="HUMAN_INPUT_RECEIVED","human input was not persisted");
    }
    const proposed=await waitEvent(work,proposing,"ARTIFACT_PROPOSAL_CREATED");
    const proposalTrace=await settle(proposalCase);
    const current=await currentRun(work,proposing);
    assert(current.providerSessionId!==null&&(initialSession===null||initialSession===current.providerSessionId),"same-context continuation did not retain exact session");
    assert(!existsSync(join(target,path)),"proposal mutated canonical document before adoption");
    const baseResult=await request("GET","/api/run-events/"+proposed.id+"/proposal-target");
    assert(baseResult.status===200&&(await baseResult.text())==="","absent proposal target did not prove absence");
    const adopted=ArtifactRefSchema.parse(await json("POST","/api/run-events/"+proposed.id+"/adopt",{}));
    assert(adopted.sha256===hash(markdown)&&readFileSync(join(target,path),"utf8")===markdown,"adopted bytes differ from controlled proposal");
    const disposition=await waitEvent(work,proposing,"ARTIFACT_PROPOSAL_DISPOSITIONED");
    assert(disposition.event.tag==="ARTIFACT_PROPOSAL_DISPOSITIONED"&&disposition.event.adoptedArtifactRefId===adopted.id,"wrong adoption lineage");
    // Adoption changed project material; the old session must not silently
    // continue. Close it through the actual stale/precondition reaction.
    if(stage==="R1"){
      await input(proposing,"Continue after canonical adoption.",null);
      const failed=await waitRun(work,proposing,"FAILED");
      assert(failed.terminalClassification==="PRECONDITION_FAILED","adoption did not invalidate old STAGE session");
      assert((await events(proposing)).some(event=>event.event.tag==="PRODUCTIVE_INVOCATION_FAILED"),"stale continuation lacks durable cause");
    }else{
      const cancelled=RunSchema.parse(await json("POST","/api/runs/"+proposing.id+"/cancel",{}));
      assert(cancelled.status==="CANCELLED","proposal session was not explicitly closed");
    }
    work=WorkItemSchema.parse(await json("GET",workPath(work.id)));
    const completion=StageCompletionSchema.parse({stage,outcome:stage==="R1"?"CONFIRMED":stage==="R3"?"READY_FOR_SIGNOFF":"ACCEPTED"});
    const completeCase=launch({prompt:"Order lifecycle stage: "+stage,requiredContext,forbiddenContext:[dependencyMarker],steps:[],
      completion:{completion,path,sha256:adopted.sha256}});
    const completing=await begin(work);
    const completed=await waitRun(work,completing,"COMPLETED");
    const completionTrace=await settle(completeCase);
    const history=await events(completing);
    assert(completed.providerSessionId!==null&&completed.providerSessionId!==current.providerSessionId,"new Run did not get a new productive session");
    assert(history.some(event=>event.event.tag==="CONFORMANCE_PASSED"&&event.event.outputArtifactRefIds.includes(adopted.id)),"actual conformance did not bind adopted output");
    assert(history.some(event=>event.event.tag==="STAGE_COMPLETED"&&event.event.completion.stage===stage),"actual completion absent");
    work=WorkItemSchema.parse(await json("GET",workPath(work.id)));
    const next={R1:"R2",R2:"DESIGN",DESIGN:"PLAN",PLAN:"R3",R3:"AWAITING_SIGNOFF"}[stage];
    assert(work.stage===next,"actual lifecycle promotion failed");
    stageResults.push({stage,next,proposing:current,completed,adopted,proposalTrace,completionTrace,history});
  }
  assert(work.stage==="AWAITING_SIGNOFF","productive chain did not reach signoff");
  const documentation=WorkItemDocumentationGitStatusSchema.parse(await json("GET",workPath(work.id)+"/documentation-git-status"));
  assert(documentation.blockers.length===0,"canonical documentation Git admission blocked");
  const recorded=WorkItemDocumentationCommitSchema.parse(await json("POST",workPath(work.id)+"/documentation-commit",{
    expectedHeadCommit:documentation.headCommit,
    expectedPaths:documentation.paths.map(path=>({repositoryPath:path.repositoryPath,sha256:path.workingTreeSha256})),
  }));
  const signoff=SignoffPackageSchema.parse(await json("GET",workPath(work.id)+"/signoff-package"));
  assert(signoff.baselineCommit===recorded.gitCommit,"signoff did not bind actual documentation Git commit");
  const approval=ApprovalSchema.parse(await json("POST",workPath(work.id)+"/signoff",{expectedPackageHash:signoff.packageHash,approvedBy:"certification operator"}));
  const tasks=ExecutionTaskSchema.array().parse(await json("GET",workPath(work.id)+"/tasks"));
  assert(approval.packageHash===signoff.packageHash&&tasks.length===1&&tasks[0]!.planTaskId==="T1","actual signed execution-task materialization differs");
  const task=tasks[0]!;
  const edit=(from:number,to:number)=>({tool:"edit",input:{path:"src/value.ts",oldString:"export const value = "+from+";",newString:"export const value = "+to+";"},required:["Edited"],forbidden:[]});
  const readValue=(value:number)=>({tool:"read",input:{path:"src/value.ts"},required:["export const value = "+value+";"],forbidden:[]});
  const message=(text:string)=>({tag:"AGENT_MESSAGE_FINAL",text,evidence:[]});
  const pass={tag:"REVIEW_PASSED",minimumChange:"MINIMUM_SUFFICIENT",minimumChangeSummary:null,evidence:[]};
  const executionCase=(role:"BUILDER"|"REMEDIATOR"|"REVIEWER",steps:unknown[],finalEvents:unknown[],continuations:unknown[]=[])=>launch({
    role,task,prompt:"Order execution role: "+role,requiredContext:[productMarker],forbiddenContext:[dependencyMarker],steps,finalEvents,continuations,
  },true);
  const builder=executionCase("BUILDER",[readValue(1),edit(1,2)],[{tag:"GATE_CHECKPOINT_REQUESTED",gateId:"test"}],[
    {prompt:"Coordinator checkpoint result:",requiredContext:["GATE_PASSED"],forbiddenContext:[dependencyMarker],steps:[edit(2,3)],finalEvents:[message("Candidate prepared for independent validation.")]},
  ]);
  const remediator=executionCase("REMEDIATOR",[readValue(3),edit(3,2)],[message("Corrected the proven test failure.")]);
  const reviewer=executionCase("REVIEWER",[readValue(2),
    {tool:"edit",input:{path:"src/value.ts",oldString:"export const value = 2;",newString:"export const value = 99;"},required:["Permission denied"],forbidden:[]}],[pass]);
  const tick=async()=>{
    const response=await request("POST","/api/tick",{},{Authorization:"Bearer "+token});
    if(response.status!==200)throw new Error("Actual execution tick failed: "+await response.text());
    return response.json();
  };
  const firstTick=await tick();
  const executionTraces=await Promise.all([builder,remediator,reviewer].map(settle));
  const executionRuns=(await runs(work)).filter(run=>run.executionTaskId===task.id);
  const executionHistory=await Promise.all(executionRuns.map(async run=>({run,events:await events(run)})));
  for(const row of executionHistory){
    for(const event of row.events){
      const payload=event.event;
      if(payload.tag==="CANDIDATE_STATE_RECORDED"){
        const response=await request("GET","/api/runs/"+row.run.id+"/evidence?path="+encodeURIComponent(payload.patch.relativePath));
        if(!response.ok)throw new Error("Actual candidate patch evidence not readable");
        const bytes=await response.arrayBuffer();
        assert("sha256:"+createHash("sha256").update(new Uint8Array(bytes)).digest("hex")===payload.patch.sha256,"Candidate patch evidence hash mismatch");
        assert(JSON.stringify(payload.changedPaths)===JSON.stringify(["src/value.ts"]),"Candidate changed paths exceeded signed scope");
      }
    }
  }
  assert(executionHistory.some(row=>row.run.role==="BUILDER"&&row.events.some(event=>event.event.tag==="GATE_PASSED"&&event.event.gateId==="test")),"real signed checkpoint missing");
  assert(executionHistory.some(row=>row.run.role==="REVIEWER"&&row.events.some(event=>event.event.tag==="VALIDATION_FAILED"&&event.event.stage==="V3"&&event.event.classification==="TEST_FAILURE")),"actual V3 test failure missing");
  const finalReviewer=executionHistory.findLast(row=>row.run.role==="REVIEWER"&&row.run.terminalClassification==="CANDIDATE_DONE");
  if(!finalReviewer)throw new Error("Missing final independent review");
  const member=finalReviewer.events.find(event=>event.event.tag==="CANDIDATE_RECORDED");
  if(member?.event.tag!=="CANDIDATE_RECORDED")throw new Error("Missing final candidate proof");
  const governanceGate=finalReviewer.events.find(event=>event.event.tag==="GATE_PASSED"&&event.event.gateId==="architecture");
  assert(governanceGate!==undefined,"V5 actual governance fitness gate was not executed");
  const minimumChange=finalReviewer.events.find(event=>event.event.tag==="REVIEW_PASSED");
  assert(minimumChange?.event.tag==="REVIEW_PASSED"&&minimumChange.event.minimumChange==="MINIMUM_SUFFICIENT","V6 explicit minimum-change result missing");
  const validationIds=member.event.validationEventIds;
  const stages=validationIds.map(id=>{
    const event=finalReviewer.events.find(value=>value.id===id)?.event;
    if(event?.tag!=="VALIDATION_PASSED")throw new Error("Invalid candidate validation binding");
    return event.stage;
  });
  assert(JSON.stringify(stages)===JSON.stringify(["V0","V1","V2","V3","V4","V5","V6","V7"]),"final V0-V7 proof incomplete");
  const qaBase=workPath(work.id)+"/approvals/"+approval.id;
  const qaHistory=async()=>CandidateReviewEventSchema.array().parse(await json("GET",qaBase+"/qa-events"));
  const opened=(await qaHistory())[0];
  if(opened?.event.tag!=="OPENED")throw new Error("Candidate acceptance round not opened");
  const qaExpected={expectedCandidateHash:opened.event.candidateHash,expectedReviewSequence:opened.sequence};
  const copy=await json("POST",qaBase+"/qa/prepare-test-copy",{...qaExpected,taskId:task.id,candidateEventId:member.id});
  if(typeof copy!=="string")throw new Error("Invalid test copy result");
  assert(copy!==target&&readFileSync(join(copy,"src/value.ts"),"utf8")==="export const value = 2;\n","actual candidate replay failed");
  assert(readFileSync(join(target,"src/value.ts"),"utf8")==="export const value = 1;\n","canonical target was mutated");
  const actor="certification operator";
  const report=CandidateReviewEventSchema.parse(await json("POST",qaBase+"/qa/report",{...qaExpected,actor,taskId:task.id,candidateEventId:member.id,acceptanceRefs:["GW-FR-CERTIFICATION"],expected:"The export is 2",observed:"Operator requests independent reproduction of a suspected incorrect export",reproduction:"Read src/value.ts in the isolated candidate",impact:"Signed export criterion",evidence:[]}));
  const premature=await request("POST",qaBase+"/qa/accept",{...qaExpected,expectedReviewSequence:report.sequence,actor});
  assert(premature.status>=400,"unresolved finding did not block acceptance");
  const staleSubmit=await request("POST",qaBase+"/qa/submit",{...qaExpected,actor,findingIds:[report.id]});
  assert(staleSubmit.status>=400,"stale QA sequence was admitted");
  const submitted=CandidateReviewEventSchema.parse(await json("POST",qaBase+"/qa/submit",{...qaExpected,expectedReviewSequence:report.sequence,actor,findingIds:[report.id]}));
  const qaReviewer=executionCase("REVIEWER",[readValue(2)],[{...pass,qaAssessments:[{findingId:report.id,verdict:"NOT_REPRODUCED",rationale:"Read exact replay: export is 2; signed test passes.",evidence:[]}]}]);
  const qaTick=await tick();
  const qaTrace=await settle(qaReviewer);
  const round=(await qaHistory()).findLast(event=>event.event.tag==="REVIEW_COMPLETED");
  if(round?.event.tag!=="REVIEW_COMPLETED"||round.event.submissionId!==submitted.id)throw new Error("Missing exact completed QA round");
  const resolved=CandidateReviewEventSchema.parse(await json("POST",qaBase+"/qa/disposition",{expectedCandidateHash:round.event.candidateHash,expectedReviewSequence:round.sequence,actor,findingId:report.id,outcome:"RESOLVED",rationale:"Independent reproduction confirmed the signed export",followupWorkItemId:null,withdrawalAttestation:null}));
  const accepted=CandidateReviewEventSchema.parse(await json("POST",qaBase+"/qa/accept",{expectedCandidateHash:round.event.candidateHash,expectedReviewSequence:resolved.sequence,actor}));
  const finalWork=WorkItemSchema.parse(await json("GET",workPath(work.id)));
  assert(finalWork.stage==="COMPLETE"&&accepted.event.tag==="ACCEPT","actual acceptance did not finalize WorkItem");
  const finalQaHistory=await qaHistory();
  const duplicateAccept=await request("POST",qaBase+"/qa/accept",{expectedCandidateHash:round.event.candidateHash,expectedReviewSequence:resolved.sequence,actor});
  assert(duplicateAccept.status>=400&&JSON.stringify(await qaHistory())===JSON.stringify(finalQaHistory),"duplicate acceptance changed history");
  const allExecutionHistory=await Promise.all((await runs(work)).filter(run=>run.executionTaskId===task.id).map(async run=>({run,events:await events(run)})));
  const failureCases:Record<string,{run:Run;events:readonly RunEvent[];responseStatus?:number}>={};
  const failure=(async(item:WorkItem,run:Run,id:string,responseStatus?:number)=>{
    const failed=await waitRun(item,run,"FAILED");
    const history=await events(run);
    assert(failed.terminalClassification==="PRECONDITION_FAILED"&&history.some(event=>event.event.tag==="PRODUCTIVE_INVOCATION_FAILED")&&!history.some(event=>event.event.tag==="PROVIDER_FAILED"),"incorrect local failure origin "+id);
    failureCases[id]={run:failed,events:history,responseStatus};
  });
  // Independent canonical source/workspace failures, after successful end-to-end acceptance.
  const unresolved=await create("Unresolved project instruction");
  mkdirSync(join(target,"unresolved"));
  writeFileSync(join(target,"unresolved/AGENTS.md"),"# Unresolved project instructions\n");
  try{await failure(unresolved,await begin(unresolved),"OC-37");}finally{rmSync(join(target,"unresolved"),{recursive:true,force:true});}
  const occupied=await create("Unavailable materialization root");
  const workspaceRoot=runtime.statePaths(state).workspaces,workspaceBackup=workspaceRoot+"-certification-backup";
  renameSync(workspaceRoot,workspaceBackup);writeFileSync(workspaceRoot,"occupied");
  try{await failure(occupied,await begin(occupied),"OC-38");assert(readFileSync(workspaceRoot,"utf8")==="occupied","materialization overwrote occupied root");}
  finally{rmSync(workspaceRoot);renameSync(workspaceBackup,workspaceRoot);}
  const escape=await create("Escaping instruction symlink");
  mkdirSync(join(target,"escape"));
  const outside=join(root,"outside-AGENTS.md");writeFileSync(outside,"# External instructions\n");
  symlinkSync(outside,join(target,"escape/AGENTS.md"));
  try{await failure(escape,await begin(escape),"OC-39");}finally{rmSync(join(target,"escape"),{recursive:true,force:true});}
  // The queue is reserved for the exact execution roles above; STAGE again
  // selects an isolated single provider case.
  assert(readFileSync(join(harness,"case-queue"),"utf8")==="","unexpected unused execution scenario");
  rmSync(join(harness,"case-queue"));
  const waitingCase=()=>launch({prompt:"Order lifecycle stage: R1",requiredContext:[sourceMarker],forbiddenContext:[dependencyMarker],steps:[],finalEvents:[{tag:"HUMAN_INPUT_REQUESTED",category:"INFORMATION",question:"Confirm current canonical facts."}]});
  const waiting=async(title:string)=>{
    const item=await create(title),scenario=waitingCase(),run=await begin(item);
    const active=await waitRun(item,run,"WAITING_FOR_INPUT");
    const question=await waitEvent(item,run,"HUMAN_INPUT_REQUESTED");
    await settle(scenario);return {item,run:active,question};
  };
  const drift=await waiting("Tracked source changes during interactive Research");
  const valuePath=join(target,"src/value.ts"),valueBefore=readFileSync(valuePath,"utf8");
  writeFileSync(valuePath,"export const value = 44;\n");
  try{const response=await request("POST","/api/runs/"+drift.run.id+"/input",{text:"Continue",requestEventId:drift.question.id});await failure(drift.item,drift.run,"OC-48",response.status);}
  finally{writeFileSync(valuePath,valueBefore);}
  const instructionDrift=await waiting("Project instruction changes during Research");
  const instructionPath=join(target,"AGENTS.md"),instructionBefore=readFileSync(instructionPath,"utf8");
  writeFileSync(instructionPath,instructionBefore+"\nNew canonical project constraint.\n");
  try{const response=await request("POST","/api/runs/"+instructionDrift.run.id+"/input",{text:"Continue",requestEventId:instructionDrift.question.id});await failure(instructionDrift.item,instructionDrift.run,"OC-49",response.status);}
  finally{writeFileSync(instructionPath,instructionBefore);}
  const restart=await waiting("Research interrupted by daemon restart");
  const accountState=async()=>OpenCodeAccountStateSchema.parse(await json("GET","/api/opencode/accounts"));
  const blockedAccounts=await accountState();
  assert(blockedAccounts.activeAccountId!==null&&blockedAccounts.mutationBlockers.includes("ACTIVE_RUN"),"account mutation guard missing");
  const accountId=blockedAccounts.activeAccountId!;
  const accountUrl="/api/opencode/accounts/"+encodeURIComponent(accountId);
  const activeRejections=await Promise.all([
    request("POST",accountUrl+"/activate",{expectedActiveAccountId:accountId}),
    request("DELETE",accountUrl,{expectedActiveAccountId:accountId}),
    request("POST","/api/opencode/accounts/login",{label:"Blocked account"}),
    request("PATCH",accountUrl,{label:"Blocked rename"}),
  ]).then(responses=>responses.map(response=>response.status));
  assert(activeRejections.every(status=>status>=400),"active Run allowed account mutation");
  await daemon.stop();daemon=await server.startOrderDaemon(env);
  const openedAgain=await request("POST","/api/auth/connect-token",{},{Authorization:"Bearer "+token});
  if(openedAgain.status!==200)throw new Error("Restart token admission failed");
  const minted=await openedAgain.json() as {token:string};
  const reconnected=await fetch(base+"/connect?token="+encodeURIComponent(minted.token),{redirect:"manual"});
  assert(reconnected.status===303,"Restart browser bootstrap failed");cookie=reconnected.headers.get("set-cookie")?.split(";")[0]??"";
  const interrupted=await waitRun(restart.item,restart.run,"FAILED");
  const interruptedEvents=await events(restart.run);
  assert(interrupted.terminalClassification==="COORDINATOR_INTERRUPTED"&&!interruptedEvents.some(event=>event.event.tag==="PROVIDER_FAILED"),"restart misclassified interrupted Run");
  const retryCase=waitingCase(),retryRun=await begin(restart.item);
  const retry=await waitRun(restart.item,retryRun,"WAITING_FOR_INPUT");await settle(retryCase);
  assert(retry.id!==restart.run.id&&retry.providerSessionId!==restart.run.providerSessionId,"restart reused lost Run/session");
  await json("POST","/api/runs/"+retry.id+"/cancel",{});
  const renamed=OpenCodeAccountStateSchema.parse(await json("PATCH",accountUrl,{label:"Certification renamed"}));
  assert(renamed.accounts.some(account=>account.id===accountId&&account.label==="Certification renamed"),"actual account rename failed");
  const accountWorkspace=join(state,"opencode","account-control");
  const accountWorkspacePaths=readdirSync(accountWorkspace,{recursive:true}).map(String);
  assert(!accountWorkspacePaths.some(path=>path.endsWith("AGENTS.md")),"account workspace contains project instructions");
  const removed=OpenCodeAccountStateSchema.parse(await json("DELETE",accountUrl,{expectedActiveAccountId:accountId}));
  assert(removed.activeAccountId===null&&removed.accounts.length===0,"actual account removal failed");
  const unready=InstallationReadinessSchema.parse(await json("GET","/api/settings/readiness"));
  assert(!unready.ready&&unready.blockers.includes("OPENCODE_ACCOUNT_REQUIRED"),"missing account readiness not exposed");
  const missingAccount=await create("Research without ready Console account");
  const missingAccountResponse=await request("POST",workPath(missingAccount.id)+"/runs",{mode:"INTERACTIVE"});
  assert(missingAccountResponse.status>=400&&(await runs(missingAccount)).length===0,"missing account admitted productive Run");
  observations.push({candidate,readiness,setupExit,stageResults,work:finalWork,failureCases,providerFailures,
    auth:{anonymous:anonymous.status,health:health.status,connected:connected.status,reused:reused.status,rejectedOrigin:rejectedOrigin.status},
    accountWorkspacePaths,restart:{interrupted,interruptedEvents,retry},account:{blockedAccounts,activeRejections,renamed,removed,unready,missingAccountStatus:missingAccountResponse.status},recorded,signoff,approval,tasks,execution:{firstTick,qaTick,executionTraces,qaTrace,executionHistory:allExecutionHistory,stages,qaHistory:finalQaHistory,accepted,prematureStatus:premature.status,staleSubmitStatus:staleSubmit.status,duplicateAcceptStatus:duplicateAccept.status,copyValue:readFileSync(join(copy,"src/value.ts"),"utf8"),targetValue:readFileSync(join(target,"src/value.ts"),"utf8")},ignoredStillExists:existsSync(join(target,ignored))});
  console.log(JSON.stringify(observations[0]));
}finally{
  try{await daemon.stop();}finally{for(const child of children){child.kill();await child.exited;}}
}
