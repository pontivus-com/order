// Actual packaged daemon, actual HTTP handlers, actual pinned OpenCode and
// controlled model exchanges. No seeded WorkItems, conformance or Approval.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import {
  ArtifactRefSchema, ApprovalSchema, InstallationReadinessSchema, RunSchema, RunEventSchema,
  WorkItemSchema, WorkItemDocumentationGitStatusSchema, WorkItemDocumentationCommitSchema,
  SignoffPackageSchema, ExecutionTaskSchema, type WorkItem, type Run, type RunEvent, type StageCompletion,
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
  "","[concerns.shell]",'authority = ["docs/product.md"]','paths = ["src/**"]','gates = ["test"]',
  "","[verification.test]",'argv = ["bash","-c","grep -qx \\"export const value = 2;\\" src/value.ts"]',
  'cwd = "."',"timeoutSeconds = 30",'inheritEnv = ["PATH"]','materialRefs = ["docs/product.md"]',"",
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
const daemon=await server.startOrderDaemon(env);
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
const launch=(value:unknown)=>{
  const scenario=driveScenarioSchema.parse(value);
  const name="case-"+crypto.randomUUID(),dir=join(harness,name);mkdirSync(dir);
  const ui=reserve(),backend=reserve();
  const endpoints={ui:"ws://127.0.0.1:"+ui.port,backend:"ws://127.0.0.1:"+backend.port};
  writeFileSync(join(dir,"certification.json"),JSON.stringify({endpoints}));
  ui.stop(true);backend.stop(true);
  writeFileSync(join(dir,"scenario.json"),JSON.stringify({...scenario,autoSettle:true}));
  writeFileSync(join(harness,"active-case"),name+"\n");
  const child=Bun.spawn(["bun",resolve("tests/opencode-drive-controller.ts")],{
    env:{...process.env,PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT:driveRoot,ORDER_SD20_BACKEND_ENDPOINT:endpoints.backend,ORDER_DRIVE_SCENARIO_ROOT:dir},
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
  assert((await request("GET","/api/health")).status===200,"health unavailable");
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
  assert((await fetch(location,{redirect:"manual"})).status===401,"connect token was reusable");
  const rejectedOrigin=await request("POST","/api/work-items",{}, {Origin:"http://127.0.0.1:1"});
  assert(rejectedOrigin.status===403,"incorrect Origin accepted");
  let work=WorkItemSchema.parse(await json("POST","/api/work-items",{projectId:project,schemaId:"change-v2",title:"Exact export remediation",concernIds:["shell"]},201));
  assert(work.stage==="IDEA"&&existsSync(join(target,work.sourcePath)),"intake did not create canonical source");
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
    const completion:StageCompletion=stage==="R1"?{stage,outcome:"CONFIRMED"}:
      stage==="R3"?{stage,outcome:"READY_FOR_SIGNOFF"}:{stage,outcome:"ACCEPTED"};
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
  observations.push({candidate,readiness,setupExit,stageResults,work,recorded,signoff,approval,tasks,ignoredStillExists:existsSync(join(target,ignored))});
  console.log(JSON.stringify(observations[0]));
}finally{
  await daemon.stop();
  for(const child of children){child.kill();await child.exited;}
}
