// Actual packaged daemon, actual HTTP handlers, actual pinned OpenCode and
// controlled model exchanges. No seeded WorkItems, conformance or Approval.
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, renameSync, rmSync, symlinkSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import {
  ArtifactRefSchema, ApprovalSchema, InstallationReadinessSchema, RunSchema, RunEventSchema,
  WorkItemSchema, WorkItemDocumentationGitStatusSchema, WorkItemDocumentationCommitSchema, ProviderDiagnosticRecordSchema,
  ConnectedRepositoryStateSchema, OrderConfigStateSchema, OpenCodeModelRefSchema, WorkItemSourceSnapshotSchema,
  ExpectedHashWriteResultSchema, WorkItemSchemaCatalogEntrySchema, WorkItemSchemaIdSchema,
  SignoffPackageSchema, ExecutionTaskSchema, CandidateReviewEventSchema, StageCompletionSchema, OpenCodeAccountStateSchema, type WorkItem, type Run, type RunEvent, type StageCompletion,
} from "../src/core/contracts.ts";
import { command, packageCandidate, packageHistoricalCandidate, historicalSourceCommit } from "./packaged-candidate.ts";
import { driveScenarioSchema, type DriveScenario } from "./drive-scenario-contract.ts";
import { OpenCodeAccountLoginAttemptSchema } from "../src/core/contracts.ts";
import { z } from "zod";
import { consoleModel, consoleInstructionMarker, consoleSkillMarker, consoleMcpInstructionMarker, consoleMcpResultMarker, controlledModelSse, isolatedConsoleCommand, prepareConsoleIsolation, startConsoleProtocolFixture, runConsoleTerminal } from "./console-protocol-fixture.ts";

const root=process.argv[2];
if(!root)throw new Error("Private scenario root is required");
const binary=process.env.PONTIVUS_ORDER_OPENCODE_BIN,driveRoot=process.env.PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT;
if(!binary||!driveRoot)throw new Error("Exact OpenCode/Drive tooling is required");
const mode=process.argv[3];
const candidateSchema=z.strictObject({app:z.string().min(1),sourceCommit:z.string().regex(/^[0-9a-f]{40}$/),baseline:z.string().regex(/^[0-9a-f]{40}$/),patchSha256:z.string().min(1),changedPaths:z.array(z.string())});
if(mode==="--console-parent"||mode==="--historical-parent"||mode==="--fresh-setup-parent"){
  const packaged=mode==="--historical-parent"?await packageHistoricalCandidate(root,resolve(".")):await packageCandidate(root,resolve("."));
  const descriptor=join(root,"console-candidate.json");
  writeFileSync(descriptor,JSON.stringify(packaged),{mode:0o600});
  const outcomes=[];
  const scenarios=mode==="--historical-parent"?["historical"]:mode==="--fresh-setup-parent"?["fresh-setup"]:["accounts","foreign-origin"];
  for(const scenario of scenarios){
    const scratch=join(root,"console-"+scenario),caseRoot=join(root,"scenario-"+scenario);
    mkdirSync(caseRoot,{mode:0o700});prepareConsoleIsolation(scratch);
    const child=Bun.spawn([...isolatedConsoleCommand(scratch,["bun",resolve("tests/run-stage-certification.ts"),caseRoot,"--console-child",descriptor,scratch,scenario])],{stdout:"pipe",stderr:"inherit"});
    const deadline=setTimeout(()=>child.kill("SIGKILL"),480_000);
    try{
      const [output,exit]=await Promise.all([new Response(child.stdout).text(),child.exited]);
      if(exit!==0)throw new Error("isolated Console "+scenario+" failed: "+exit);
      outcomes.push(JSON.parse(output.trim().split("\n").at(-1)!));
    }finally{clearTimeout(deadline);child.kill();await child.exited;rmSync(scratch,{recursive:true,force:true});}
  }
  console.log(JSON.stringify({candidate:packaged,outcomes}));
  process.exit(0);
}
if(mode==="--stall-parent"){
  const packaged=await packageCandidate(root,resolve("."));
  const descriptor=join(root,"stall-candidate.json"),caseRoot=join(root,"stall");
  mkdirSync(caseRoot,{mode:0o700});
  writeFileSync(descriptor,JSON.stringify(packaged),{mode:0o600});
  const child=Bun.spawn(["unshare","--user","--map-root-user","--pid","--fork","--kill-child=SIGKILL","--mount","--mount-proc",
    "bun",resolve("tests/run-stage-certification.ts"),caseRoot,"--stall-child",descriptor],{stdout:"pipe",stderr:"inherit"});
  const deadline=setTimeout(()=>child.kill("SIGKILL"),3_840_000);
  try{
    const [output,exit]=await Promise.all([new Response(child.stdout).text(),child.exited]);
    if(exit!==0)throw new Error("supervised productive stall failed: "+exit);
    console.log(output.trim());
  }finally{clearTimeout(deadline);child.kill();await child.exited;}
  process.exit(0);
}
if(mode!==undefined&&mode!=="--console-child"&&mode!=="--stall-child")throw new Error("Unknown certification mode");
const candidate=mode!==undefined?candidateSchema.parse(JSON.parse(readFileSync(process.argv[4]!,"utf8"))):await packageCandidate(root,resolve("."));
if(mode!==undefined&&JSON.parse(readFileSync(join(candidate.app,"RELEASE.json"),"utf8")).gitCommit!==candidate.sourceCommit)throw new Error("isolated package identity mismatch");
const installed=(path:string)=>pathToFileURL(join(candidate.app,path)).href;
const cli:typeof import("../src/cli.ts")=await import(installed("src/cli.ts"));
const config:typeof import("../src/shell/config.ts")=await import(installed("src/shell/config.ts"));
const server:typeof import("../src/daemon/server.ts")=await import(installed("src/daemon/server.ts"));
const op:typeof import("../src/shell/opencode.ts")=await import(installed("src/shell/opencode.ts"));
const runtime:typeof import("../src/shell/runtime.ts")=await import(installed("src/shell/runtime.ts"));
const sources:typeof import("../src/core/work-item-source.ts")=await import(installed("src/core/work-item-source.ts"));
const hash=(text:string)=>"sha256:"+createHash("sha256").update(text).digest("hex");
const assert: (condition:unknown,detail:string)=>asserts condition=(condition,detail)=>{if(!condition)throw new Error(detail);};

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
if(mode==="--console-child"){
  const scratch=process.argv[5],scenario=process.argv[6];
  assert(scratch&&(scenario==="accounts"||scenario==="foreign-origin"||scenario==="historical"||scenario==="fresh-setup"),"exact Console scenario required");
  const promptMarker="Order lifecycle stage: R1";
  const question="Confirm the controlled account admission.";
  const productiveRequests:string[]=[];
  const nativeResults:{id:string;content:string}[]=[];
  const callSkill="order-controlled-skill",callMcp="order-controlled-mcp";
  const fixture=startConsoleProtocolFixture(scratch,raw=>{
    const message=z.object({model:z.string(),messages:z.array(z.object({role:z.string(),content:z.unknown().optional(),tool_call_id:z.string().optional()})),
      tools:z.array(z.object({function:z.object({name:z.string()})})).optional()}).parse(raw);
    assert(message.model===consoleModel.id,"unexpected external model");
    const actual=JSON.stringify(message.messages);
    if(!actual.includes(promptMarker))return controlledModelSse(crypto.randomUUID(),{text:"Controlled account certification"});
    assert(actual.includes(sourceMarker)&&actual.includes(productMarker),"actual productive authority not present");
    assert(actual.includes(consoleInstructionMarker)&&actual.includes(consoleMcpInstructionMarker),"actual trusted integration instructions missing");
    productiveRequests.push(actual);
    const step=productiveRequests.length;
    const result=(id:string,marker:string)=>{
      const matches=message.messages.filter(row=>row.role==="tool"&&row.tool_call_id===id);
      assert(matches.length===1&&JSON.stringify(matches[0]!.content).includes(marker),"actual native result missing: "+id);
      nativeResults.push({id,content:JSON.stringify(matches[0]!.content)});
    };
    if(step===1){
      assert(message.tools?.some(tool=>tool.function.name==="skill"),"native skill not advertised");
      return controlledModelSse(crypto.randomUUID(),{tool:"skill",callId:callSkill,args:{id:"order-proof-skill"}});
    }
    if(step===2){
      result(callSkill,consoleSkillMarker);
      assert(message.tools?.some(tool=>tool.function.name==="order-proof_echo"),"admitted native MCP tool not advertised");
      return controlledModelSse(crypto.randomUUID(),{tool:"order-proof_echo",callId:callMcp,args:{text:"controlled native proof"}});
    }
    assert(step===3,"unexpected productive model exchange");
    result(callMcp,consoleMcpResultMarker);
    return controlledModelSse(crypto.randomUUID(),{text:JSON.stringify([{tag:"HUMAN_INPUT_REQUESTED",category:"INFORMATION",question}])});
  },{foreignAuthorizationOrigin:scenario==="foreign-origin"});
  if(scenario==="accounts")writeFileSync(join(scratch,"schedule-source"),resolve("tests/console-protocol-fixture.ts")+"\n");
  writeFileSync(join(harness,"console-protocol-root"),scratch+"\n");
  try{
    await fixture.preflight();
    if(scenario==="historical"||scenario==="fresh-setup"){
      const terminal=await runConsoleTerminal(candidate.app,env,"setup",target,fixture);
      if(scenario==="historical"){
        assert(candidate.sourceCommit===historicalSourceCommit,"historical package identity differs");
        if(terminal.exit!==0){
          // Preserve the first divergence, do not represent the diagnostic
          // recovery as successful historical setup.
          config.writeOrderConfig(state,{version:4,model:consoleModel,repositoryRoots:[target],referenceRoots:[]});
        }
      }else{
        assert(terminal.exit===0&&terminal.deviceApproved&&terminal.modelSelected&&terminal.configurationComplete,"fresh actual guided setup failed");
      }
      const saved=config.readOrderConfig(state);
      assert(saved.model?.id===consoleModel.id&&saved.model.providerID===consoleModel.providerID&&saved.repositoryRoots.length===1&&saved.repositoryRoots[0]===target,"setup did not persist exact selected model and root");
      let retainedSetupExit:number|null=null,versionOutput="",explicitLogin:null|Awaited<ReturnType<typeof runConsoleTerminal>>=null;
      if(scenario==="fresh-setup"){
        let retainedOutput="";
        retainedSetupExit=await cli.runCli(["setup"],env,text=>{retainedOutput+=text;},text=>{throw new Error(text);},async prompt=>{throw new Error("Retained setup unexpectedly prompted: "+prompt);});
        assert(retainedSetupExit===0&&retainedOutput.includes("existing choices retained")&&JSON.stringify(config.readOrderConfig(state))===JSON.stringify(saved),"retained setup altered persisted choices");
        explicitLogin=await runConsoleTerminal(candidate.app,env,"login",target,fixture);
        assert(explicitLogin.exit===0&&explicitLogin.deviceApproved,"actual standalone login failed");
        assert(JSON.stringify(config.readOrderConfig(state))===JSON.stringify(saved),"provider login changed Order configuration");
        assert(await cli.runCli(["--version"],env,text=>{versionOutput+=text;})===0,"actual packaged CLI version failed");
        const release=z.object({version:z.string()}).parse(JSON.parse(readFileSync(join(candidate.app,"RELEASE.json"),"utf8")));
        assert(versionOutput.trim()===release.version,"CLI version differs from release");
        const workspaces=readFileSync(join(harness,"account-control-workspaces"),"utf8").trim().split("\n");
        assert(workspaces.length>0&&workspaces.every(path=>path===join(state,"opencode","account-control")),"standalone or guided account control escaped private workspace");
        const logins=readFileSync(join(harness,"login-argv.jsonl"),"utf8").trim().split("\n").map(line=>JSON.parse(line));
        assert(JSON.stringify(logins)===JSON.stringify([["--standalone","auth","login"],["--standalone","auth","login","opencode"]]),"actual login argv differs");
      }
      const daemon=await server.startOrderDaemon(env);
      try{
        const base="http://"+bind;let location="";
        assert(await cli.runCli(["open"],env,text=>{location+=text;})===0,"actual setup browser bootstrap failed");
        const connected=await fetch(location.trim(),{redirect:"manual"});
        const cookie=connected.headers.get("set-cookie")?.split(";")[0];
        assert(connected.status===303&&cookie,"actual setup browser session absent");
        const request=(method:string,path:string,body?:unknown)=>fetch(base+path,{method,headers:{Cookie:cookie!,...(method==="GET"?{}:{Origin:base,"Content-Type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)})});
        const accountResponse=await request("GET","/api/opencode/accounts");
        assert(accountResponse.status===200,"setup account observation failed");
        const accounts=OpenCodeAccountStateSchema.parse(await accountResponse.json());
        const ready=accounts.accounts.some(row=>row.id===accounts.activeAccountId&&row.status.status==="READY");
        assert(ready,"no actual ready account after setup; historical diagnostic cannot establish root cause");
        const modelsResponse=await request("GET","/api/settings/models");
        assert(modelsResponse.status===200,"setup model observation failed");
        const models=OpenCodeModelRefSchema.array().parse(await modelsResponse.json());
        assert(models.some(row=>row.id===consoleModel.id&&row.providerID===consoleModel.providerID),"setup model absent");
        if(scenario==="historical"){
          const created=await request("POST","/api/work-items",{projectId:project,schemaId:"change-v2",title:"Historical root cause probe",concernIds:["shell"]});
          assert(created.status===201,"historical WorkItem creation failed before authority probe");
          const item=WorkItemSchema.parse(await created.json());
          const before=fixture.observations.filter(row=>row.kind==="model-request").length;
          const refused=await request("POST","/api/work-items/"+item.id+"/runs",{mode:"INTERACTIVE"});
          const failure=z.object({code:z.string(),message:z.string()}).parse(await refused.json());
          assert(refused.status===409&&failure.code==="CURRENT_STATE_CONFLICT"&&failure.message.includes("stage template AuthorityRef is not reachable in R1 context: GW-DOC-WORK-LIFECYCLE-V1"),"historical failure did not reach expected authority boundary: "+JSON.stringify(failure));
          const observed=await request("GET","/api/work-items/"+item.id),runs=await request("GET","/api/work-items/"+item.id+"/runs");
          assert(observed.status===200&&WorkItemSchema.parse(await observed.json()).stage==="IDEA"&&runs.status===200&&RunSchema.array().parse(await runs.json()).length===0&&fixture.observations.filter(row=>row.kind==="model-request").length===before&&!existsSync(join(harness,"productive-workspaces")),"historical refusal changed state or invoked provider");
          console.log(JSON.stringify({scenario,sourceCommit:candidate.sourceCommit,terminal,diagnosticRecovery:terminal.exit!==0,status:refused.status,failure,ready,runCount:0}));
        }else{
          const readiness=await request("GET","/api/settings/readiness");
          assert(readiness.status===200&&InstallationReadinessSchema.parse(await readiness.json()).ready,"fresh setup not ready");
          let statusOutput="";
          assert(await cli.runCli(["status"],env,text=>{statusOutput+=text;})===0,"actual CLI status failed");
          const health=await request("GET","/api/health");
          assert(health.status===200&&JSON.stringify(JSON.parse(statusOutput))===JSON.stringify(await health.json()),"CLI status did not observe actual daemon health");
          console.log(JSON.stringify({scenario,sourceCommit:candidate.sourceCommit,terminal,ready,accountId:accounts.activeAccountId,retainedSetupExit,explicitLogin,versionOutput,statusOutput}));
        }
      }finally{await daemon.stop();}
    }else{
    // This is an existing installation with no saved provider credential;
    // the only credential creation below is the actual daemon login protocol.
    config.writeOrderConfig(state,{version:4,model:consoleModel,repositoryRoots:[target],referenceRoots:[]});
    const daemon=await server.startOrderDaemon(env);
    try{
      const base="http://"+bind;
      let location="";
      assert(await cli.runCli(["open"],env,text=>{location+=text;})===0,"Console browser bootstrap failed");
      const connected=await fetch(location.trim(),{redirect:"manual"});
      const cookie=connected.headers.get("set-cookie")?.split(";")[0];
      assert(connected.status===303&&cookie?.startsWith("pontivus_order_session="),"actual browser session absent");
      const request=async(method:string,path:string,body?:unknown)=>fetch(base+path,{method,redirect:"manual",headers:{Cookie:cookie!,...(method==="GET"?{}:{Origin:base,"Content-Type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)})});
      const json=async(method:string,path:string,body?:unknown,status=200)=>{
        const response=await request(method,path,body);
        if(response.status!==status)throw new Error(method+" "+path+" returned "+response.status+": "+await response.text());
        return response.json();
      };
      const accountsPath="/api/opencode/accounts",loginPath=accountsPath+"/login";
      const accountState=async()=>OpenCodeAccountStateSchema.parse(await json("GET",accountsPath));
      const initial=await accountState();
      assert(initial.accounts.length===0&&initial.activeAccountId===null,"credential store not empty");
      if(scenario==="foreign-origin"){
        const rejected=await request("POST",loginPath,{label:"Foreign origin"});
        const error=z.object({code:z.string(),message:z.string()}).parse(await rejected.json());
        assert(rejected.status===409&&error.code==="CURRENT_STATE_CONFLICT"&&error.message.includes("not the pinned Console origin"),"foreign origin not rejected at actual daemon boundary");
        assert((await accountState()).accounts.length===0,"foreign origin created credential");
        assert(fixture.observations.some(row=>row.kind==="device-code")&&!fixture.observations.some(row=>row.kind==="device-issued"),"foreign-origin device protocol evidence missing");
        console.log(JSON.stringify({scenario,status:rejected.status,code:error.code,observations:fixture.observations}));
      }else{
        const beginLogin=async(label:string)=>{
          const attempt=OpenCodeAccountLoginAttemptSchema.parse(await json("POST",loginPath,{label},201));
          assert(attempt.status==="PENDING"&&new URL(attempt.authorizationUrl).origin==="https://opencode.ai","invalid actual login attempt");
          return attempt;
        };
        const poll=async(id:string)=>OpenCodeAccountLoginAttemptSchema.parse(await json("GET",loginPath+"/"+id));
        const cancelled=await beginLogin("Cancelled account");
        assert((await poll(cancelled.id)).status==="PENDING","pending login observation absent");
        assert((await request("DELETE",loginPath+"/"+cancelled.id)).status===204,"login cancellation failed");
        assert((await accountState()).accounts.length===0&&!fixture.observations.some(row=>row.kind==="device-issued"),"cancelled login created credential");
        const complete=async(label:string)=>{
          const attempt=await beginLogin(label);
          fixture.approveLatestDevice();
          const deadline=Date.now()+60_000;
          while(Date.now()<deadline){
            const state=await poll(attempt.id);
            if(state.status==="COMPLETED"){
              const account=(await accountState()).accounts.find(row=>row.label===label);
              assert(account&&account.status.status==="READY","completed login did not yield ready saved account");
              return account;
            }
            assert(state.status==="PENDING","actual login failed: "+state.status);
            await Bun.sleep(250);
          }
          throw new Error("actual login completion timed out");
        };
        const first=await complete("First account"),second=await complete("Second account");
        assert(first.id!==second.id,"login identities collapsed");
        const accountPath=(id:string)=>accountsPath+"/"+encodeURIComponent(id);
        const renamed=OpenCodeAccountStateSchema.parse(await json("PATCH",accountPath(first.id),{label:"Renamed first"}));
        assert(renamed.accounts.some(row=>row.id===first.id&&row.label==="Renamed first"),"actual rename lost identity");
        const selected=OpenCodeAccountStateSchema.parse(await json("POST",accountPath(first.id)+"/activate",{expectedActiveAccountId:renamed.activeAccountId}));
        assert(selected.activeAccountId===first.id,"actual account activation failed");
        const modelCatalog=OpenCodeModelRefSchema.array().parse(await json("GET","/api/settings/models"));
        assert(modelCatalog.some(row=>row.providerID===consoleModel.providerID&&row.id===consoleModel.id),"actual controlled model not observed");
        const readiness=InstallationReadinessSchema.parse(await json("GET","/api/settings/readiness"));
        assert(readiness.ready,"controlled account installation not ready: "+JSON.stringify(readiness));
        const item=WorkItemSchema.parse(await json("POST","/api/work-items",{projectId:project,schemaId:"change-v2",title:"Controlled account admission",concernIds:["shell"]},201));
        const path="/api/work-items/"+item.id+"/runs";
        const run=RunSchema.parse(await json("POST",path,{mode:"INTERACTIVE"},201));
        const deadline=Date.now()+120_000;
        let waiting:Run|null=null;
        while(Date.now()<deadline){
          const observed=RunSchema.array().parse(await json("GET",path)).find(row=>row.id===run.id);
          assert(observed,"actual run disappeared");
          if(observed.status==="WAITING_FOR_INPUT"){waiting=observed;break;}
          assert(!["FAILED","BLOCKED","CANCELLED","COMPLETED"].includes(observed.status),"actual account Run terminated: "+JSON.stringify(observed));
          await Bun.sleep(100);
        }
        assert(waiting?.providerSessionId&&productiveRequests.length===3&&nativeResults.length===2,"actual productive native contribution sequence absent");
        const history=RunEventSchema.array().parse(await json("GET","/api/runs/"+run.id+"/events"));
        assert(history.some(row=>row.event.tag==="HUMAN_INPUT_REQUESTED"&&row.event.question===question),"actual model response was not persisted");
        const bound=daemon.coordinator.activeProviders.get(run.id)?.trustedAccountId;
        assert(bound===first.id,"session not bound to selected actual identity");
        const artifacts=ArtifactRefSchema.array().parse(await json("GET","/api/work-items/"+item.id+"/artifacts"));
        const authorityContent=[];
        for(const artifact of artifacts.filter(row=>row.role==="GOVERNANCE"||row.role==="PROJECT_MANIFEST")){
          const response=await request("GET","/api/artifacts/"+artifact.id+"/content");
          assert(response.status===200,"exact admitted authority unavailable");
          const text=await response.text();
          assert(![consoleInstructionMarker,consoleSkillMarker,consoleMcpInstructionMarker].some(marker=>text.includes(marker)),"provider context promoted to canonical authority");
          authorityContent.push({id:artifact.id,sha256:artifact.sha256});
        }
        assert(authorityContent.length>0,"no canonical authority observed");
        const before=await accountState();
        assert(before.mutationBlockers.includes("ACTIVE_RUN"),"active account mutation blocker absent");
        const rejected=[];
        for(const [method,path,body] of [
          ["POST",accountPath(second.id)+"/activate",{expectedActiveAccountId:first.id}],
          ["DELETE",accountPath(first.id),{expectedActiveAccountId:first.id}],
          ["PATCH",accountPath(first.id),{label:"Forbidden rename"}],
          ["POST",loginPath,{label:"Forbidden login"}],
        ] as const){
          const response=await request(method,path,body);
          const failure=z.object({code:z.string(),message:z.string()}).parse(await response.json());
          assert(response.status===409&&failure.code==="CURRENT_STATE_CONFLICT"&&failure.message.includes("ACTIVE_RUN"),"active account mutation was not rejected by exact owner: "+method+" "+path);
          rejected.push(response.status);
        }
        const after=await accountState();
        assert(JSON.stringify(after)===JSON.stringify(before)&&daemon.coordinator.activeProviders.get(run.id)?.trustedAccountId===bound,"rejected mutations changed account state or bound session");
        const stopped=RunSchema.parse(await json("POST","/api/runs/"+run.id+"/cancel",{}));
        assert(stopped.status==="CANCELLED","actual productive Run not cancelled");
        const removed=OpenCodeAccountStateSchema.parse(await json("DELETE",accountPath(second.id),{expectedActiveAccountId:first.id}));
        assert(removed.activeAccountId===first.id&&removed.accounts.length===1&&removed.accounts[0]?.id===first.id,"actual removal affected active identity");
        assert(fixture.observations.filter(row=>row.kind==="device-issued").length>=2,"actual device token exchange missing");
        assert(fixture.observations.some(row=>row.kind==="console-config")&&fixture.observations.some(row=>row.kind==="catalog"),"controlled external protocol not exercised");
        assert(!fixture.observations.some(row=>row.kind.startsWith("unexpected:")),"unexpected external protocol requests: "+JSON.stringify(fixture.observations));
        const providerObservations=z.array(z.record(z.string(),z.unknown())).parse(readFileSync(join(scratch,"provider-observations.jsonl"),"utf8").trim().split("\n").map(line=>JSON.parse(line)));
        const promptObservation=providerObservations.filter(row=>row.kind==="first-prompt-observation");
        assert(promptObservation.length===1&&JSON.stringify(promptObservation[0]).includes(waiting.providerSessionId!),"fresh exact session observation missing");
        assert(fixture.observations.filter(row=>row.kind==="native-tool:order-proof"&&row.detail==="controlled native proof").length===1,"native MCP effect absent or duplicated");
        const accountWorkspaces=readFileSync(join(harness,"account-control-workspaces"),"utf8").trim().split("\n");
        assert(accountWorkspaces.length>0&&accountWorkspaces.every(workspace=>workspace===join(state,"opencode","account-control")),"account control escaped private workspace");
        const accountWorkspacePaths=readdirSync(join(state,"opencode","account-control"),{recursive:true}).map(String);
        assert(!accountWorkspacePaths.some(path=>path.endsWith("AGENTS.md")),"control workspace contains repository instruction material");
        assert(readFileSync(join(target,"AGENTS.md"),"utf8")==="# "+sourceMarker+"\n","account mutations altered canonical project instructions");
        console.log(JSON.stringify({scenario,initial,first,second,renamed,selected,readiness,waiting,bound,before,after,rejected,stopped,removed,accountWorkspaces,accountWorkspacePaths,providerObservations,nativeResults,authorityContent,observations:fixture.observations,productiveRequestCount:productiveRequests.length}));
      }
    }finally{await daemon.stop();}
    }
  }finally{fixture.stop();}
  process.exit(0);
}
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
const wait=async<T>(label:string,check:()=>Promise<T|null>,budget=120_000):Promise<T>=>{
  const deadline=Date.now()+budget;
  while(Date.now()<deadline){
    const value=await check();if(value!==null)return value;
    await Bun.sleep(100);
  }
  throw new Error("Timed out: "+label);
};
const currentRun=async(work:WorkItem,run:Run)=>(await runs(work)).find(value=>value.id===run.id)!;
const waitRun=async(work:WorkItem,run:Run,status:Run["status"],budget=120_000)=>
  wait(status+" for "+run.id,async()=>{
    const value=await currentRun(work,run);
    if(value.status===status)return value;
    if(["FAILED","BLOCKED","CANCELLED","COMPLETED"].includes(value.status))
      throw new Error("Unexpected terminal Run "+JSON.stringify(value)+" events "+JSON.stringify(await events(run)));
    return null;
  },budget);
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
  writeFileSync(join(dir,"scenario.json"),JSON.stringify({...scenario,autoSettle:scenario.fault===undefined}));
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
  const invalidBearer={Authorization:"Bearer "+"0".repeat(64)};
  const unauthorizedToken=await request("POST","/api/auth/connect-token",{});
  const invalidToken=await request("POST","/api/auth/connect-token",{},invalidBearer);
  const invalidReadiness=await request("GET","/api/settings/readiness",undefined,invalidBearer);
  const bearerWork=await request("GET","/api/work-items",undefined,{Authorization:"Bearer "+token});
  assert([unauthorizedToken,invalidToken,invalidReadiness,bearerWork].every(response=>response.status===401),"browser/CLI authorization boundaries leaked");
  const mintedExpiry=await request("POST","/api/auth/connect-token",{},{Authorization:"Bearer "+token});
  if(mintedExpiry.status!==200)throw Error("connect token mint failed");
  const expiring=await mintedExpiry.json() as {token:string;expiresAt:string};
  // Scope the deterministic clock advance to the real in-process HTTP token
  // consumer. Do not change production expiry or provider timeout constants.
  const realNow=Date.now;
  let expiredStatus=0;
  try{
    Date.now=()=>Date.parse(expiring.expiresAt)+1;
    expiredStatus=(await fetch(base+"/connect?token="+encodeURIComponent(expiring.token),{redirect:"manual"})).status;
  }finally{Date.now=realNow;}
  assert(expiredStatus===401,"expired connect token accepted");
  const bearerReadiness=await request("GET","/api/settings/readiness",undefined,{Authorization:"Bearer "+token});
  assert(bearerReadiness.status===200,"authorized readiness not available");
  const readiness=InstallationReadinessSchema.parse(await bearerReadiness.json());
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
  const browserReadiness=InstallationReadinessSchema.parse(await json("GET","/api/settings/readiness"));
  const browserOnlyToken=await request("POST","/api/auth/connect-token",{});
  assert(browserOnlyToken.status===401&&JSON.stringify(browserReadiness)===JSON.stringify(readiness),"browser session crossed bearer boundary");
  const configState=async()=>OrderConfigStateSchema.parse(await json("GET","/api/settings/config"));
  const repositoryStates=async()=>ConnectedRepositoryStateSchema.array().parse(await json("GET","/api/settings/repositories"));
  const inspectCandidate=async(path:string)=>ConnectedRepositoryStateSchema.array().length(1)
    .parse(await json("GET","/api/settings/repositories?candidateRoot="+encodeURIComponent(path)))[0]!;
  const beforeAdd=await configState();
  const models=OpenCodeModelRefSchema.array().parse(await json("GET","/api/settings/models"));
  assert(models.some(value=>value.providerID===model.providerID&&value.id===model.id),"configured exact model absent");
  const addition=join(root,"adopter-add");
  mkdirSync(addition);command(addition,["git","init","-q"]);
  writeFileSync(join(addition,"AGENTS.md"),"# Explicit secondary project instructions\n");
  command(addition,["git","add","."]);
  command(addition,["git","-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","-qm","secondary baseline"]);
  const headBeforeAdd=command(addition,["git","rev-parse","HEAD"]);
  const absent=await inspectCandidate(addition);
  assert(absent.manifestSha256===null&&absent.bootstrapManifestSha256!==null&&absent.gitIdentity!==null&&
    !existsSync(join(addition,"pontivus-order.toml")),"candidate inspection created or misrepresented a manifest");
  const addCommand={repositoryRoot:addition,expectedConfigSha256:beforeAdd.sha256,expectedManifestSha256:null,
    createManifestSha256:absent.bootstrapManifestSha256,expectedGitIdentity:absent.gitIdentity,
    authorName:"Secondary Author",authorEmail:"secondary@example.invalid"};
  const staleConsent=await request("POST","/api/settings/repositories/connect",{...addCommand,createManifestSha256:hash("wrong")});
  const noConsent=await request("POST","/api/settings/repositories/connect",{...addCommand,createManifestSha256:null});
  const invalidAuthor=await request("POST","/api/settings/repositories/connect",{...addCommand,authorName:""});
  assert([staleConsent,noConsent,invalidAuthor].every(value=>value.status>=400)&&
    !existsSync(join(addition,"pontivus-order.toml"))&&(await configState()).sha256===beforeAdd.sha256,"invalid Add mutated repository/config");
  writeFileSync(join(addition,"gateweft.toml"),"legacy\n");
  const legacy=await inspectCandidate(addition);
  assert(legacy.bootstrapManifestSha256===null&&legacy.attention.includes("PROJECT_MANIFEST_INVALID"),"legacy manifest was bootstrappable");
  rmSync(join(addition,"gateweft.toml"));
  writeFileSync(join(addition,"pontivus-order.toml"),"invalid toml");
  const invalidManifest=await inspectCandidate(addition);
  assert(invalidManifest.bootstrapManifestSha256===null&&invalidManifest.status==="ATTENTION","invalid existing manifest was bootstrappable");
  rmSync(join(addition,"pontivus-order.toml"));
  const linkedManifest=join(root,"foreign-manifest.toml");writeFileSync(linkedManifest,"foreign bytes");
  symlinkSync(linkedManifest,join(addition,"pontivus-order.toml"));
  const linked=await inspectCandidate(addition);
  assert(linked.bootstrapManifestSha256===null&&linked.status==="ATTENTION","symlink manifest was bootstrappable");
  rmSync(join(addition,"pontivus-order.toml"));
  await json("POST","/api/settings/repositories/connect",addCommand);
  const afterAdd=await configState();
  const added=(await repositoryStates()).find(value=>value.repositoryRoot===addition)!;
  assert(added?.status==="READY"&&added.projectId==="adopter-add"&&added.manifestSha256===absent.bootstrapManifestSha256&&
    JSON.stringify(added.gitIdentity)===JSON.stringify({authorNameValues:["Secondary Author"],authorEmailValues:["secondary@example.invalid"]})&&
    command(addition,["git","rev-parse","HEAD"])===headBeforeAdd&&readFileSync(linkedManifest,"utf8")==="foreign bytes",
    "consented Add did not prove exact setup effects or changed Git history");
  const staleDisconnect=await request("POST","/api/settings/repositories/disconnect",{repositoryRoot:addition,expectedConfigSha256:beforeAdd.sha256});
  assert(staleDisconnect.status>=400&&(await configState()).sha256===afterAdd.sha256,"stale Settings command changed config");
  const repairInput={repositoryRoot:addition,expectedConfigSha256:afterAdd.sha256,expectedGitIdentity:added.gitIdentity,
    authorName:"Repaired Author",authorEmail:"repaired@example.invalid"};
  const repaired=ConnectedRepositoryStateSchema.parse(await json("PUT","/api/settings/repositories/git-identity",repairInput));
  const staleIdentity=await request("PUT","/api/settings/repositories/git-identity",repairInput);
  assert(staleIdentity.status>=400&&JSON.stringify(repaired.gitIdentity)===JSON.stringify({authorNameValues:["Repaired Author"],authorEmailValues:["repaired@example.invalid"]})&&
    command(addition,["git","config","--local","--get","user.name"])==="Repaired Author","direct identity repair/readback failed");
  const secondary=WorkItemSchema.parse(await json("POST","/api/work-items",{projectId:"adopter-add",schemaId:"change-v2",title:"Secondary source",concernIds:[]},201));
  const secondarySource=WorkItemSourceSnapshotSchema.parse(await json("GET",workPath(secondary.id)+"/source"));
  await json("PUT","/api/settings/repositories/document-root",{repositoryRoot:addition,expectedManifestSha256:added.manifestSha256,targetWorkItemsRoot:"docs/moved-work"});
  const moved=WorkItemSourceSnapshotSchema.parse(await json("GET",workPath(secondary.id)+"/source"));
  assert(moved.path.startsWith("docs/moved-work/")&&moved.sha256===secondarySource.sha256&&!existsSync(join(addition,secondarySource.path)),"document-root activation lost source identity");
  const refs=join(root,"explicit-reference");mkdirSync(refs);writeFileSync(join(refs,"reference.md"),"Independent reference\n");
  await json("PUT","/api/settings/reference-roots",{expectedConfigSha256:(await configState()).sha256,referenceRoots:[refs]});
  assert((await configState()).config.referenceRoots.includes(refs),"reference roots did not activate");
  await json("PUT","/api/settings/reference-roots",{expectedConfigSha256:(await configState()).sha256,referenceRoots:[]});
  await json("PUT","/api/settings/model",{expectedConfigSha256:(await configState()).sha256,model});
  assert(JSON.stringify((await configState()).config.model)===JSON.stringify(model),"model did not activate");
  await json("POST","/api/settings/repositories/disconnect",{repositoryRoot:addition,expectedConfigSha256:(await configState()).sha256});
  assert(!(await configState()).config.repositoryRoots.includes(addition)&&existsSync(join(addition,moved.path)),"disconnect removed historical source or retained active membership");
  const afterDisconnect=await configState();
  const settingsProof={absent,legacy,invalidManifest,linked,added,repaired,moved,secondarySource,beforeAdd,afterAdd,afterDisconnect,models,model,
    staleConsent:staleConsent.status,noConsent:noConsent.status,
    invalidAuthor:invalidAuthor.status,staleDisconnect:staleDisconnect.status,staleIdentity:staleIdentity.status};
  const schemaCatalog=WorkItemSchemaCatalogEntrySchema.array().parse(await json("GET","/api/work-item-schemas"));
  assert(JSON.stringify(schemaCatalog.map(row=>row.schemaId).sort())===JSON.stringify([...WorkItemSchemaIdSchema.options].sort()),"schema catalog is incomplete");
  const pinnedIntake=[];
  for(const schemaId of WorkItemSchemaIdSchema.options){
    const item=WorkItemSchema.parse(await json("POST","/api/work-items",{projectId:project,schemaId,title:"Intake "+schemaId,concernIds:["shell"]},201));
    const source=WorkItemSourceSnapshotSchema.parse(await json("GET",workPath(item.id)+"/source"));
    assert(source.metadata.id===item.id&&source.metadata.schemaId===schemaId&&source.sha256===hash(readFileSync(join(target,source.path),"utf8")),"intake pin/source identity mismatch");
    pinnedIntake.push({item,source});
  }
  const authoring=pinnedIntake.find(row=>row.item.schemaId==="change-v2")!;
  const sourcePath=workPath(authoring.item.id)+"/source",originalSource=authoring.source;
  command(target,["git","config","--local","--unset","user.email"]);
  const absentIdentity=(await repositoryStates()).find(row=>row.repositoryRoot===target)!;
  const beforeSave=WorkItemSourceSnapshotSchema.parse(await json("GET",sourcePath));
  const body=beforeSave.bodyMarkdown+"\nIndependent local Save proof.\n";
  const bodySaved=ExpectedHashWriteResultSchema.parse(await json("PUT",sourcePath+"/body",{expectedSha256:beforeSave.sha256,bodyMarkdown:body}));
  assert(bodySaved.tag==="UPDATED","local Save was blocked by missing Git identity");
  const afterBody=WorkItemSourceSnapshotSchema.parse(await json("GET",sourcePath));
  assert(afterBody.bodyMarkdown===body&&afterBody.sha256===bodySaved.sha256,"body Save readback differs");
  const staleSource=ExpectedHashWriteResultSchema.parse(await json("PUT",sourcePath,{expectedSha256:beforeSave.sha256,markdown:beforeSave.markdown}));
  assert(staleSource.tag==="STALE"&&staleSource.currentSha256===afterBody.sha256,"stale source overwrite admitted");
  const foreignSource=await request("PUT",sourcePath,{expectedSha256:afterBody.sha256,markdown:afterBody.markdown.replace(authoring.item.id,pinnedIntake.find(row=>row.item.id!==authoring.item.id)!.item.id)});
  assert(foreignSource.status>=400&&readFileSync(join(target,afterBody.path),"utf8")===afterBody.markdown,"foreign source identity mutated");
  const fullSaved=ExpectedHashWriteResultSchema.parse(await json("PUT",sourcePath,{expectedSha256:afterBody.sha256,markdown:afterBody.markdown+"\nFull source Save.\n"}));
  assert(fullSaved.tag==="UPDATED","full source Save failed");
  const fullSource=WorkItemSourceSnapshotSchema.parse(await json("GET",sourcePath));
  const titled=await json("PATCH",workPath(authoring.item.id)+"/title",{expectedSourceSha256:fullSource.sha256,title:"Renamed source"});
  const currentSource=WorkItemSourceSnapshotSchema.parse(await json("GET",sourcePath));
  assert(currentSource.markdown.includes("Renamed source"),"title mutation not reflected in canonical source");
  await json("PATCH",workPath(authoring.item.id)+"/archive",{expectedArchived:false,archived:true});
  const visible=WorkItemSchema.array().parse(await json("GET","/api/work-items"));
  const inclusive=WorkItemSchema.array().parse(await json("GET","/api/work-items?includeArchived=true"));
  assert(!visible.some(row=>row.id===authoring.item.id)&&inclusive.some(row=>row.id===authoring.item.id&&row.archived),"archived source was not retained correctly");
  await json("PATCH",workPath(authoring.item.id)+"/archive",{expectedArchived:true,archived:false});
  const noIdentityGit=WorkItemDocumentationGitStatusSchema.parse(await json("GET",workPath(authoring.item.id)+"/documentation-git-status"));
  assert(noIdentityGit.authorEmail===null&&noIdentityGit.blockers.length>0,"missing identity did not block Git recording");
  const headBeforeDenied=command(target,["git","rev-parse","HEAD"]);
  const deniedCommit=await request("POST",workPath(authoring.item.id)+"/documentation-commit",{expectedHeadCommit:noIdentityGit.headCommit,
    expectedPaths:noIdentityGit.paths.map(path=>({repositoryPath:path.repositoryPath,sha256:path.workingTreeSha256}))});
  assert(deniedCommit.status>=400&&command(target,["git","rev-parse","HEAD"])===headBeforeDenied,"missing identity admitted commit");
  const repairedTarget=ConnectedRepositoryStateSchema.parse(await json("PUT","/api/settings/repositories/git-identity",{repositoryRoot:target,
    expectedConfigSha256:(await configState()).sha256,expectedGitIdentity:absentIdentity.gitIdentity,
    authorName:"Order certification",authorEmail:"certification@example.invalid"}));
  const gitReady=WorkItemDocumentationGitStatusSchema.parse(await json("GET",workPath(authoring.item.id)+"/documentation-git-status"));
  assert(gitReady.blockers.length===0,"Git recording did not recover after direct repair");
  const sourceProof={pinnedIntake: pinnedIntake.map(row=>({id:row.item.id,schemaId:row.item.schemaId,source:row.source})),originalSource,afterBody,fullSource,currentSource,
    foreignSourceStatus:foreignSource.status,staleSource,archiveRetained:true,deniedCommitStatus:deniedCommit.status,repairedTarget,gitReady};
  // Actual stage admission, not a fabricated success from a fixture. Remove
  // declared authority and prove no Run/IDEA transition, then restore exact bytes.
  const blocked=await create("Unavailable declared authority");
  const authorityPath=join(target,"docs/product.md");
  const authorityBytes=readFileSync(authorityPath);
  rmSync(authorityPath);
  let missingAuthorityStatus=0;
  try{
    missingAuthorityStatus=(await request("POST",workPath(blocked.id)+"/runs",{mode:"INTERACTIVE"})).status;
    assert(missingAuthorityStatus>=400&&(await runs(blocked)).length===0&&WorkItemSchema.parse(await json("GET",workPath(blocked.id))).stage==="IDEA",
      "missing declared authority admitted lifecycle transition");
    assert((await repositoryStates()).some(row=>row.repositoryRoot===target&&row.status==="READY"),"productive authority failure hid structural project");
  }finally{writeFileSync(authorityPath,authorityBytes);}
  let work=WorkItemSchema.parse(await json("POST","/api/work-items",{projectId:project,schemaId:"change-v2",title:"Exact export remediation",concernIds:["shell"]},201));
  assert(work.stage==="IDEA"&&existsSync(join(target,work.sourcePath)),"intake did not create canonical source");
  // Run isolated failure-origin probes before the happy chain: a failed
  // downstream stage must not masquerade as successful baseline reproduction.
  const providerFailures: Record<string,{run:Run;events:readonly RunEvent[];diagnostics:unknown[];trace:unknown[]}>={};
  const assertProviderFailure=async(item:WorkItem,run:Run,trace:unknown[]=[],budget=120_000)=>{
    const failed=await waitRun(item,run,"FAILED",budget);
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
  const exerciseTransportFault=async(fault:"disconnect"|"stall")=>{
    const item=await create("Productive "+fault+" certification");
    const source=WorkItemSourceSnapshotSchema.parse(await json("GET",workPath(item.id)+"/source"));
    const scenario=launch({prompt:"Order lifecycle stage: R1",requiredContext:[sourceMarker],forbiddenContext:[dependencyMarker],steps:[],fault});
    const run=await begin(item);
    const tracePath=join(scenario.dir,"requests.jsonl");
    const requestEvidence=await wait("actual fault request",async()=>{
      if(!existsSync(tracePath))return null;
      const rows=readFileSync(tracePath,"utf8").trim().split("\n").map(line=>JSON.parse(line));
      return rows.find(row=>row.kind==="fault-request")??null;
    });
    const failed=await assertProviderFailure(item,run,[],fault==="stall"?3_660_000:120_000);
    assert(failed.diagnostics.length===1&&failed.run.providerSessionId!==null,"fault lacks exact productive session/diagnostic");
    const diagnostic=ProviderDiagnosticRecordSchema.parse(failed.diagnostics[0]);
    if(fault==="stall"){
      const elapsed=Date.parse(diagnostic.endedAt)-requestEvidence.startedAt;
      assert(diagnostic.outcome==="TIMEOUT"&&elapsed>=3_590_000&&elapsed<=3_660_000,"production timeout not actually observed: "+JSON.stringify({diagnostic,elapsed}));
    }else{
      assert(diagnostic.outcome==="TRANSPORT_ERROR"||diagnostic.outcome==="FAILED","disconnect did not cause a productive provider failure");
      assert(diagnostic.failurePhase==="TRANSPORT"||diagnostic.failurePhase==="PROVIDER","disconnect failure phase differs");
    }
    await wait("retired productive provider",async()=>daemon.coordinator.activeProviders.has(run.id)?null:true);
    assert((await runs(item)).length===1,"fault silently retried the stage");
    const after=WorkItemSourceSnapshotSchema.parse(await json("GET",workPath(item.id)+"/source"));
    assert(after.sha256===source.sha256,"fault changed the canonical source");
    writeFileSync(join(scenario.dir,"fault-observed"),JSON.stringify({run:failed.run.id,outcome:diagnostic.outcome}));
    writeFileSync(join(scenario.dir,"settle"),"settle\n");
    const trace=await settle(scenario);
    assert(trace.filter(row=>row.kind==="fault-request").length===1,"fault request was not unique");
    const retryCase=launch({prompt:"Order lifecycle stage: R1",requiredContext:[sourceMarker],forbiddenContext:[dependencyMarker],steps:[],finalEvents:[{tag:"HUMAN_INPUT_REQUESTED",category:"INFORMATION",question:"Fresh retry after provider fault."}]});
    const retry=await begin(item);
    const recovered=await waitRun(item,retry,"WAITING_FOR_INPUT");
    await settle(retryCase);
    assert(recovered.id!==failed.run.id&&recovered.providerSessionId!==failed.run.providerSessionId&&(await runs(item)).length===2,"recovery did not use one fresh Run/session");
    const cancelled=RunSchema.parse(await json("POST","/api/runs/"+retry.id+"/cancel",{}));
    assert(cancelled.status==="CANCELLED","retry not retired");
    return {...failed,trace,recovered,cancelled,sourceHash:source.sha256,afterHash:after.sha256};
  };
  if(mode==="--stall-child"){
    const stall=await exerciseTransportFault("stall");
    console.log(JSON.stringify({candidate,stall}));
  }else{
  const disconnect=await exerciseTransportFault("disconnect");
  providerFailures["OC-43"]=disconnect;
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
    // Model-binding fault: the real provider becomes ready but the model Order
    // attempts to bind has been removed from the configured catalogue.
    const item=await create("Productive model binding failure");
    const name="case-"+crypto.randomUUID(),dir=join(harness,name);mkdirSync(dir);
    writeFileSync(join(dir,"binding-failure"),"fault\n");
    writeFileSync(join(harness,"active-case"),name+"\n");
    const run=await begin(item);
    const failed=await assertProviderFailure(item,run);
    assert(failed.run.providerSessionId===null,"failed model binding bound a session");
    assert(!existsSync(join(dir,"requests.jsonl")),"model binding fault reached the model");
    assert(failed.events.some(event=>event.event.tag==="PROVIDER_FAILED"&&
      /model is unavailable|model binding/i.test(event.event.detail)),"model binding origin not preserved");
    providerFailures["OC-42"]=failed;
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
  const commitPath=workPath(work.id)+"/documentation-commit";
  const commitInput={expectedHeadCommit:documentation.headCommit,
    expectedPaths:documentation.paths.map(path=>({repositoryPath:path.repositoryPath,sha256:path.workingTreeSha256}))};
  const unrelatedPath="docs/unrelated-staged.md";
  writeFileSync(join(target,unrelatedPath),"Independent staged content\n");
  command(target,["git","add","--",unrelatedPath]);
  const unrelatedIndexBefore=command(target,["git","ls-files","--stage","--",unrelatedPath]);
  const deniedStaleHead=await request("POST",commitPath,{...commitInput,expectedHeadCommit:"0".repeat(40)});
  assert(deniedStaleHead.status>=400&&command(target,["git","rev-parse","HEAD"])===documentation.headCommit,
    "stale Git HEAD command admitted");
  const recorded=WorkItemDocumentationCommitSchema.parse(await json("POST",commitPath,commitInput));
  const gitAuthor=command(target,["git","show","-s","--format=%an%n%ae",recorded.gitCommit]).split("\n");
  const committedPaths=command(target,["git","show","--format=","--name-only",recorded.gitCommit]).split("\n").filter(Boolean).sort();
  const unrelatedIndexAfter=command(target,["git","ls-files","--stage","--",unrelatedPath]);
  assert(gitAuthor[0]==="Order certification"&&gitAuthor[1]==="certification@example.invalid"&&
    JSON.stringify(committedPaths)===JSON.stringify([...recorded.repositoryPaths].sort())&&
    unrelatedIndexBefore!==""&&unrelatedIndexAfter===unrelatedIndexBefore&&!committedPaths.includes(unrelatedPath),
    "documentation commit attribution or independent staged custody differs");
  const gitProof={documentation,recorded,gitAuthor,committedPaths,unrelatedIndexBefore,unrelatedIndexAfter,deniedStaleHead:deniedStaleHead.status};
  command(target,["git","reset","--",unrelatedPath]);rmSync(join(target,unrelatedPath));
  const signoff=SignoffPackageSchema.parse(await json("GET",workPath(work.id)+"/signoff-package"));
  assert(signoff.baselineCommit===recorded.gitCommit,"signoff did not bind actual documentation Git commit");
  const prospectivePath=workPath(work.id)+"/signoff-package/artifacts?expectedPackageHash=";
  const prospective=ArtifactRefSchema.array().parse(await json("GET",prospectivePath+encodeURIComponent(signoff.packageHash)));
  const wrongProspective=await request("GET",prospectivePath+encodeURIComponent(hash("wrong")));
  const wrongSignoff=await request("POST",workPath(work.id)+"/signoff",{expectedPackageHash:hash("wrong"),approvedBy:"certification operator"});
  assert(wrongProspective.status>=400&&wrongSignoff.status>=400&&ApprovalSchema.array().parse(await json("GET",workPath(work.id)+"/approvals")).length===0,
    "stale signoff package produced an Approval");
  const approval=ApprovalSchema.parse(await json("POST",workPath(work.id)+"/signoff",{expectedPackageHash:signoff.packageHash,approvedBy:"certification operator"}));
  const tasks=ExecutionTaskSchema.array().parse(await json("GET",workPath(work.id)+"/tasks"));
  assert(approval.packageHash===signoff.packageHash&&tasks.length===1&&tasks[0]!.planTaskId==="T1","actual signed execution-task materialization differs");
  const task=tasks[0]!;
  const approvalPath=workPath(work.id)+"/approvals/"+approval.id+"/artifacts";
  const currentApproval=ApprovalSchema.parse(await json("GET",workPath(work.id)+"/current-approval"));
  const approvalHistory=ApprovalSchema.array().parse(await json("GET",workPath(work.id)+"/approvals"));
  const closure=ArtifactRefSchema.array().parse(await json("GET",approvalPath));
  const criteria=ArtifactRefSchema.array().parse(await json("GET",approvalPath+"?taskId="+task.id+"&acceptanceRef=GW-FR-CERTIFICATION"));
  const invalidCriterion=await request("GET",approvalPath+"?taskId="+task.id+"&acceptanceRef=FOREIGN-CRITERION");
  const foreignApproval=await request("GET",workPath(blocked.id)+"/approvals/"+approval.id+"/artifacts");
  const incompleteQuery=await request("GET",approvalPath+"?taskId="+task.id);
  const identity=(rows:readonly {id:string}[])=>rows.map(row=>row.id).sort().join("\n");
  assert(currentApproval.id===approval.id&&approvalHistory.length===1&&approvalHistory[0]!.id===approval.id&&
    identity(closure)===identity(prospective)&&criteria.length===1&&criteria[0]!.repositoryPath==="docs/product.md"&&closure.some(row=>row.id===criteria[0]!.id)&&
    [invalidCriterion,foreignApproval,incompleteQuery].every(response=>response.status>=400),"signed closure/criterion identity or denial failed");
  const currentDocuments=ArtifactRefSchema.array().parse(await json("GET",workPath(work.id)+"/lifecycle-artifacts"));
  const allDocuments=ArtifactRefSchema.array().parse(await json("GET",workPath(work.id)+"/artifacts"));
  for(const {adopted} of stageResults){
    assert(currentDocuments.some(row=>row.id===adopted.id)&&allDocuments.some(row=>row.id===adopted.id),
      "adopted lifecycle document missing from canonical observations");
    const content=await request("GET","/api/artifacts/"+adopted.id+"/content");
    assert(content.status===200&&hash(await content.text())===adopted.sha256,"exact artifact content differs");
  }
  const approvalProof={currentApproval,approvalHistory,prospective,closure,criteria,wrongProspective:wrongProspective.status,wrongSignoff:wrongSignoff.status,
    invalidCriterion:invalidCriterion.status,foreignApproval:foreignApproval.status,incompleteQuery:incompleteQuery.status};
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
  const finalQaSequence=finalQaHistory.at(-1)!.sequence;
  const exactQaHistory=CandidateReviewEventSchema.array().parse(await json("GET",qaBase+"/qa-events?expectedReviewSequence="+finalQaSequence));
  const staleQaObservation=await request("GET",qaBase+"/qa-events?expectedReviewSequence="+(finalQaSequence-1));
  assert(JSON.stringify(exactQaHistory)===JSON.stringify(finalQaHistory)&&staleQaObservation.status>=400,"QA observation identity not enforced");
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
  // Two real saved simulated credentials; only the actual Order command
  // may switch their selected identity during the certification exercise.
  const secondaryControl=await op.startOpenCodeAccountControl(state,env);
  try{
    await secondaryControl.client.credential.create({
      integrationID:"opencode",label:"certification secondary",value:{
        type:"oauth",methodID:"device",refresh:"order-secondary-refresh",access:"order-secondary-access",
        expires:Date.now()+86_400_000,metadata:{orgName:"Secondary certification"},
      },activate:false,
    });
  }finally{await op.stopOpenCodeAccountControl(secondaryControl);}
  const restart=await waiting("Research interrupted by daemon restart");
  const sourceBeforeActive=WorkItemSourceSnapshotSchema.parse(await json("GET",workPath(restart.item.id)+"/source"));
  const configBeforeActive=await configState();
  const activeSourceDenials=await Promise.all([
    request("PUT",workPath(restart.item.id)+"/source",{expectedSha256:sourceBeforeActive.sha256,markdown:sourceBeforeActive.markdown+"\nDenied edit.\n"}),
    request("PUT",workPath(restart.item.id)+"/source/body",{expectedSha256:sourceBeforeActive.sha256,bodyMarkdown:sourceBeforeActive.bodyMarkdown+"\nDenied edit.\n"}),
    request("PATCH",workPath(restart.item.id)+"/title",{expectedSourceSha256:sourceBeforeActive.sha256,title:"Denied title"}),
    request("PATCH",workPath(restart.item.id)+"/archive",{expectedArchived:false,archived:true}),
  ]).then(rows=>rows.map(response=>response.status));
  const activeSettingsDenials=await Promise.all([
    request("PUT","/api/settings/model",{expectedConfigSha256:configBeforeActive.sha256,model:{providerID:"simulation",id:"different-model"}}),
    request("PUT","/api/settings/reference-roots",{expectedConfigSha256:configBeforeActive.sha256,referenceRoots:[refs]}),
    request("POST","/api/settings/repositories/disconnect",{repositoryRoot:target,expectedConfigSha256:configBeforeActive.sha256}),
  ]).then(rows=>rows.map(response=>response.status));
  const sourceAfterActive=WorkItemSourceSnapshotSchema.parse(await json("GET",workPath(restart.item.id)+"/source"));
  const configAfterActive=await configState();
  assert(activeSourceDenials.every(status=>status>=400)&&sourceAfterActive.sha256===sourceBeforeActive.sha256&&
    readFileSync(join(target,sourceBeforeActive.path),"utf8")===sourceBeforeActive.markdown,"active Run admitted source mutation");
  assert(activeSettingsDenials.every(status=>status>=400)&&configAfterActive.sha256===configBeforeActive.sha256,
    "active Run admitted configuration mutation");
  const activeMutationProof={sourceBeforeActive,sourceAfterActive,configBeforeActive,configAfterActive,activeSourceDenials,activeSettingsDenials};
  const accountState=async()=>OpenCodeAccountStateSchema.parse(await json("GET","/api/opencode/accounts"));
  const blockedAccounts=await accountState();
  assert(blockedAccounts.activeAccountId!==null&&blockedAccounts.mutationBlockers.includes("ACTIVE_RUN"),"account mutation guard missing");
  const accountId=blockedAccounts.activeAccountId!;
  const secondaryAccount=blockedAccounts.accounts.find(account=>account.label==="certification secondary");
  assert(secondaryAccount!==undefined&&!secondaryAccount.active,"secondary credential not inactive");
  const secondaryUrl="/api/opencode/accounts/"+encodeURIComponent(secondaryAccount.id);
  const boundBefore=daemon.coordinator.activeProviders.get(restart.run.id)?.trustedAccountId;
  assert(boundBefore===accountId,"active productive session was not bound to the selected credential");
  const accountUrl="/api/opencode/accounts/"+encodeURIComponent(accountId);
  const activeRejections=await Promise.all([
    request("POST",secondaryUrl+"/activate",{expectedActiveAccountId:accountId}),
    request("DELETE",accountUrl,{expectedActiveAccountId:accountId}),
    request("POST","/api/opencode/accounts/login",{label:"Blocked account"}),
    request("PATCH",accountUrl,{label:"Blocked rename"}),
  ]).then(responses=>Promise.all(responses.map(async response=>{
    const failure=z.object({code:z.string(),message:z.string()}).parse(await response.json());
    assert(response.status===409&&failure.code==="CURRENT_STATE_CONFLICT"&&failure.message.includes("ACTIVE_RUN"),"active account mutation bypassed its owner");
    return response.status;
  })));
  assert(activeRejections.length===4,"active Run rejection proof incomplete");
  assert((await accountState()).activeAccountId===accountId&&
    daemon.coordinator.activeProviders.get(restart.run.id)?.trustedAccountId===boundBefore,
    "blocked mutation altered active integration");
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
  const switched=OpenCodeAccountStateSchema.parse(await json("POST",secondaryUrl+"/activate",{expectedActiveAccountId:accountId}));
  assert(switched.activeAccountId===secondaryAccount.id,"actual saved-account selection failed");
  const switchedRun=await waiting("Research under newly selected Console identity");
  const boundAfter=daemon.coordinator.activeProviders.get(switchedRun.run.id)?.trustedAccountId;
  assert(boundAfter===secondaryAccount.id&&switchedRun.run.providerSessionId!==retry.providerSessionId,
    "later Run did not use newly selected integration");
  await json("POST","/api/runs/"+switchedRun.run.id+"/cancel",{});
  const restoredSelection=OpenCodeAccountStateSchema.parse(await json("POST",accountUrl+"/activate",{expectedActiveAccountId:secondaryAccount.id}));
  assert(restoredSelection.activeAccountId===accountId,"original selected credential not restored");
  await json("DELETE",secondaryUrl,{expectedActiveAccountId:accountId});
  // Actual account-control startup failure must affect the control request,
  // not create a productive Run or classify repository instructions as faulty.
  const runsBeforeControlFailure=JSON.stringify(await runs(restart.item));
  writeFileSync(join(harness,"account-control-failure"),"fault\n");
  let controlFailureStatus:number;
  let controlFailureBody:string;
  let observationFailureReadiness:ReturnType<typeof InstallationReadinessSchema.parse>;
  try{
    const response=await request("GET","/api/opencode/accounts");
    controlFailureStatus=response.status;controlFailureBody=await response.text();
    const failure=z.object({code:z.string(),message:z.string()}).parse(JSON.parse(controlFailureBody));
    assert(controlFailureStatus===409&&failure.code==="CURRENT_STATE_CONFLICT"&&/OpenCode (exited|stdout closed|server readiness|startup)/.test(failure.message),"account control fault mislabeled as project admission");
    observationFailureReadiness=InstallationReadinessSchema.parse(await json("GET","/api/settings/readiness"));
    assert(!observationFailureReadiness.ready&&observationFailureReadiness.blockers.includes("OPENCODE_ACCOUNT_OBSERVATION_FAILED")&&!observationFailureReadiness.blockers.includes("OPENCODE_ACCOUNT_REQUIRED")&&!observationFailureReadiness.blockers.includes("MODEL_INVALID"),"account observation failure confused with absent prerequisites");
    assert(JSON.stringify(await runs(restart.item))===runsBeforeControlFailure,"account control fault mutated Run history");
  }finally{rmSync(join(harness,"account-control-failure"));}
  assert((await accountState()).activeAccountId===accountId,"account control did not recover exact selected identity");
  const renamed=OpenCodeAccountStateSchema.parse(await json("PATCH",accountUrl,{label:"Certification renamed"}));
  assert(renamed.accounts.some(account=>account.id===accountId&&account.label==="Certification renamed"),"actual account rename failed");
  const accountWorkspace=join(state,"opencode","account-control");
  const accountWorkspacePaths=readdirSync(accountWorkspace,{recursive:true}).map(String);
  assert(!accountWorkspacePaths.some(path=>path.endsWith("AGENTS.md")),"account workspace contains project instructions");
  const accountControlWorkspaces=readFileSync(join(harness,"account-control-workspaces"),"utf8").trim().split("\n");
  assert(accountControlWorkspaces.length>0&&accountControlWorkspaces.every(path=>path===accountWorkspace),
    "account-control process was launched outside its private workspace");
  const removed=OpenCodeAccountStateSchema.parse(await json("DELETE",accountUrl,{expectedActiveAccountId:accountId}));
  assert(removed.activeAccountId===null&&removed.accounts.length===0,"actual account removal failed");
  const unready=InstallationReadinessSchema.parse(await json("GET","/api/settings/readiness"));
  assert(!unready.ready&&unready.blockers.includes("OPENCODE_ACCOUNT_REQUIRED"),"missing account readiness not exposed");
  const missingAccount=await create("Research without ready Console account");
  const missingAccountResponse=await request("POST",workPath(missingAccount.id)+"/runs",{mode:"INTERACTIVE"});
  const missingAccountFailure=z.object({code:z.string(),message:z.string()}).parse(await missingAccountResponse.json());
  assert(missingAccountResponse.status===409&&missingAccountFailure.code==="CURRENT_STATE_CONFLICT"&&missingAccountFailure.message.includes("OPENCODE_ACCOUNT_REQUIRED")&&(await runs(missingAccount)).length===0&&WorkItemSchema.parse(await json("GET",workPath(missingAccount.id))).stage==="IDEA","missing account did not reject through exact readiness owner");
  // Exact-ingress guards for the remaining PV propositions. Every probe uses
  // valid authenticated ingress and a single deliberately wrong discriminant
  // or stale identity, so a generic malformed request cannot stand in for the
  // specific owner guard. None of these accepted commands changes state.
  const failureBody=async(response:Response):Promise<{status:number;code:string|null;message:string|null}>=>{
    const body=z.object({code:z.string(),message:z.string()}).safeParse(await response.json());
    return {status:response.status,code:body.success?body.data.code:null,message:body.success?body.data.message:null};
  };
  const projects=await json("GET","/api/projects");
  const diagnostics=await json("GET","/api/work-item-sources/diagnostics");
  const reconcileAcceptanceGuard=await failureBody(await request("POST","/api/work-item-sources/reconcile",
    {workItemId:work.id,expectedApprovalId:approval.id,expectedReviewSequence:finalQaSequence}));
  const invalidCreate=await failureBody(await request("POST","/api/work-items",
    {projectId:project,schemaId:"not-a-schema",title:"Invalid intake",concernIds:["shell"]}));
  const retestGuard=await failureBody(await request("POST",qaBase+"/qa/retest-failed",
    {...qaExpected,expectedReviewSequence:finalQaSequence,actor,findingId:report.id,observed:"Stale retest",rationale:"Stale sequence",evidence:[]}));
  const reanalysisGuard=await failureBody(await request("POST",qaBase+"/qa/reanalysis",
    {...qaExpected,expectedReviewSequence:finalQaSequence,actor,reason:"NO_OP_CHALLENGE",findingIds:[report.id],owner:"PLAN",rationale:"Stale sequence"}));
  const manualStartGuard=await failureBody(await request("POST",workPath(work.id)+"/tasks/"+task.id+"/start",{}));
  const resumeGuard=await failureBody(await request("POST",workPath(work.id)+"/resume",{}));
  const reconcileAuthorityGuard=await failureBody(await request("POST",workPath(work.id)+"/reconcile-authority",{expectedOwner:"R3"}));
  const proposalRejectGuard=await failureBody(await request("POST","/api/run-events/"+member.id+"/reject",{}));
  const contentGuard=await failureBody(await request("PUT","/api/artifacts/"+stageResults.at(-1)!.adopted.id+"/content",
    {expectedSha256:hash("wrong"),markdown:"Stale artifact body"}));
  const ingressProof={projects,diagnostics,reconcileAcceptanceGuard,invalidCreate,retestGuard,reanalysisGuard,
    manualStartGuard,resumeGuard,reconcileAuthorityGuard,proposalRejectGuard,contentGuard};
  observations.push({candidate,readiness,setupExit,stageResults,work:finalWork,failureCases,providerFailures,
    ingressProof,
    auth:{anonymous:anonymous.status,health:health.status,connected:connected.status,reused:reused.status,rejectedOrigin:rejectedOrigin.status,
      unauthorizedToken:unauthorizedToken.status,invalidToken:invalidToken.status,invalidReadiness:invalidReadiness.status,bearerWork:bearerWork.status,
      expired:expiredStatus,bearerReadiness:bearerReadiness.status,browserOnlyToken:browserOnlyToken.status,browserReady:browserReadiness.ready},
    settingsProof,sourceProof,gitProof,activeMutationProof,currentDocuments,allDocuments,approvalProof,missingAuthorityStatus,staleQaObservation:staleQaObservation.status,
    accountWorkspacePaths,restart:{interrupted,interruptedEvents,retry},account:{blockedAccounts,activeRejections,renamed,removed,unready,missingAccountStatus:missingAccountResponse.status,
      switched,switchedRun:switchedRun.run,boundBefore,boundAfter,controlFailureStatus,controlFailureBody,observationFailureReadiness,missingAccountFailure,accountControlWorkspaces},recorded,signoff,approval,tasks,execution:{firstTick,qaTick,executionTraces,qaTrace,executionHistory:allExecutionHistory,stages,qaHistory:finalQaHistory,accepted,prematureStatus:premature.status,staleSubmitStatus:staleSubmit.status,duplicateAcceptStatus:duplicateAccept.status,copyValue:readFileSync(join(copy,"src/value.ts"),"utf8"),targetValue:readFileSync(join(target,"src/value.ts"),"utf8")},ignoredStillExists:existsSync(join(target,ignored))});
  console.log(JSON.stringify(observations[0]));
  }
}finally{
  try{await daemon.stop();}finally{for(const child of children){child.kill();await child.exited;}}
}
