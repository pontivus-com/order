// Bun-only subprocess: actual pinned provider, actual Order shell admission,
// test-owned model responses. No synthetic implementations of native tools.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ArtifactRefSchema, type ProviderDiagnosticRecord } from "../src/core/contracts.ts";
import { resolveHeadCommit, readWorkingTreeFile } from "../src/shell/repository.ts";
import { captureCandidate, materializeStageInspectionWorkspace } from "../src/shell/candidate-workspace.ts";
import { sha256 } from "../src/shell/runtime.ts";
import { admitProductiveOpenCode, listOpenCodeAccounts, stopOpenCodeServer } from "../src/shell/opencode.ts";
import { startOpenCodeAccountControl, stopOpenCodeAccountControl } from "../src/shell/opencode-account.ts";
import { runOpenCodeTurn } from "../src/shell/opencode-turn.ts";
import { driveScenarioSchema, driveSessionReadbackSchema } from "./drive-scenario-contract.ts";
import { simulationConsoleServer } from "./console-protocol-fixture.ts";

const [root,source,scenarioPath,referenceRoot]=process.argv.slice(2);
if(!root||!source||!scenarioPath)throw new Error("Scenario root, source and specification required");
const binary=process.env.PONTIVUS_ORDER_OPENCODE_BIN;
const driveRoot=process.env.PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT;
if(!binary||!driveRoot)throw new Error("Exact OpenCode/Drive tooling is required");
const scenario=driveScenarioSchema.parse(JSON.parse(readFileSync(scenarioPath,"utf8")));
const workspace=join(root,"workspace"),state=join(root,"state"),harness=join(root,"harness");
mkdirSync(state);mkdirSync(harness);
const baseline=await resolveHeadCommit(source);
await materializeStageInspectionWorkspace(source,workspace,baseline);
const before=await captureCandidate(workspace);
const paths=scenario.instructionPaths;
const refs=paths.map(path=>ArtifactRefSchema.parse({
  id:"artifact_"+crypto.randomUUID(),workItemId:"work_11111111-1111-4111-8111-111111111111",
  repositoryPath:path,role:"GOVERNANCE",authorityLayer:"P1",sha256:sha256(readWorkingTreeFile(workspace,path)),gitCommit:baseline,
}));
const wrapper=join(harness,"opencode");
writeFileSync(wrapper,readFileSync("tests/fixtures/opencode-drive-wrapper.sh"),{mode:0o755});
chmodSync(wrapper,0o755);
writeFileSync(join(harness,"real-path"),binary+"\n");
writeFileSync(join(harness,"scenario.json"),JSON.stringify(scenario));
const reservation=()=>Bun.listen({hostname:"127.0.0.1",port:0,socket:{data(){}}});
const ui=reservation(),backend=reservation();
const endpoints={ui:"ws://127.0.0.1:"+ui.port,backend:"ws://127.0.0.1:"+backend.port};
writeFileSync(join(harness,"certification.json"),JSON.stringify({endpoints}));
ui.stop(true);backend.stop(true);
const controller=Bun.spawn(["bun",resolve("tests/opencode-drive-controller.ts")],{
  env:{...process.env,PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT:driveRoot,
    ORDER_SD20_BACKEND_ENDPOINT:endpoints.backend,ORDER_DRIVE_SCENARIO_ROOT:harness},
  stdout:"ignore",stderr:"inherit",
});
// Deliberately hostile ambient host configuration. The productive owner must
// replace these roots, not merely rely on this fixture having an empty HOME.
const ambientHome=join(root,"ambient-home"),ambientConfig=join(ambientHome,".config","opencode");
mkdirSync(ambientConfig,{recursive:true});
mkdirSync(join(ambientConfig,"skills","ambient"),{recursive:true});
writeFileSync(join(ambientConfig,"AGENTS.md"),"ORDER_AMBIENT_HOST_INSTRUCTION\n");
writeFileSync(join(ambientConfig,"skills","ambient","SKILL.md"),"---\nname: ambient\ndescription: ORDER_AMBIENT_HOST_SKILL\n---\nORDER_AMBIENT_HOST_SKILL\n");
writeFileSync(join(ambientConfig,"opencode.json"),JSON.stringify({instructions:[join(ambientConfig,"AGENTS.md")]}));
const env={...process.env,HOME:ambientHome,XDG_CONFIG_HOME:join(ambientHome,".config"),
  OPENCODE_CONFIG:join(ambientConfig,"opencode.json"),PONTIVUS_ORDER_OPENCODE_BIN:wrapper};
let settled=false;
try{
  const control=await startOpenCodeAccountControl(state,env);
  try{
    const accounts=await listOpenCodeAccounts(control);
    if(accounts.length!==0)throw new Error("Fresh certification account store is not empty");
    await control.client.credential.create({
      integrationID:"opencode",label:"order-certification",value:{
        type:"oauth",methodID:"device",refresh:"order-test-refresh",access:"order-test-access",
        expires:Date.now()+86_400_000,metadata:{orgName:"Order certification",server:simulationConsoleServer},
      },activate:true,
    });
    const ready=await listOpenCodeAccounts(control);
    if(!ready.some(account=>account.active&&account.status.status==="READY"))throw new Error("Simulation account not ready");
  }finally{await stopOpenCodeAccountControl(control);}
  const roots=referenceRoot?[referenceRoot]:[];
  const admission=await admitProductiveOpenCode(state,workspace,scenario.expectedModel,
    env,scenario.role,scenario.task,refs,roots,scenario.protectedPaths);
  try{
    const version=(await admission.server.client.server.info()).version;
    const session=await admission.server.client.session.get({sessionID:admission.sessionId});
    if(scenario.expectedLineage!==undefined){
      if(scenario.expectedLineage.workspacePath!==workspace)
        throw new Error("Expected drive lineage workspace does not match the allocated workspace");
      const readback=driveSessionReadbackSchema.parse({version:1,sessionId:admission.sessionId,
        workspacePath:workspace,lineage:scenario.expectedLineage});
      writeFileSync(join(harness,"session-readback.json"),JSON.stringify(readback),{flag:"wx"});
    }
    const skills=(await admission.server.client.skill.list({location:{directory:workspace}})).data;
    const mcps=(await admission.server.client.mcp.list({location:{directory:workspace}})).data;
    if(skills.some(skill=>skill.id==="ambient"||JSON.stringify(skill).includes("ORDER_AMBIENT_HOST_SKILL")))
      throw new Error("ambient host skill entered productive catalog");
    const diagnostics:unknown[]=[];
    const events=await runOpenCodeTurn(admission.server,admission.sessionId,
      {id:"run_33333333-3333-4333-8333-333333333333",contextHash:"sha256:"+"b".repeat(64)},
      "event_44444444-4444-4444-8444-444444444444",scenario.role,scenario.task,roots,scenario.prompt,{model:scenario.expectedModel,modelOrigin:"ASSIGNMENT"},
      (record: ProviderDiagnosticRecord)=>{diagnostics.push(record);});
    const additionalEvents:unknown[]=[];
    for(const turn of scenario.continuations){
      if(turn.prompt.startsWith("Re-encode the immediately preceding answer"))continue;
      additionalEvents.push(await runOpenCodeTurn(admission.server,admission.sessionId,
        {id:"run_33333333-3333-4333-8333-333333333333",contextHash:"sha256:"+"b".repeat(64)},
        "event_"+crypto.randomUUID(),scenario.role,scenario.task,roots,turn.prompt,{model:scenario.expectedModel,modelOrigin:"ASSIGNMENT"},(record: ProviderDiagnosticRecord)=>{diagnostics.push(record);}));
    }
    const rebound=await admission.server.client.session.get({sessionID:admission.sessionId});
    if(JSON.stringify(rebound.permissions)!==JSON.stringify(session.permissions))throw new Error("Final exact session permissions changed");
    writeFileSync(join(harness,"settle"),"settle\n",{flag:"wx"});
    let timer:ReturnType<typeof setTimeout>|undefined;
    const exit=await Promise.race([controller.exited,new Promise<number>(resolve=>{
      timer=setTimeout(()=>resolve(-1),65_000);
    })]).finally(()=>{if(timer!==undefined)clearTimeout(timer);});
    if(exit!==0||readFileSync(join(harness,"settled"),"utf8")!=="settled\n")throw new Error("Drive scenario did not settle");
    settled=true;
    const exchanges=readFileSync(join(harness,"requests.jsonl"),"utf8").trim().split("\n").map(line=>JSON.parse(line));
    const after=await captureCandidate(workspace);
    console.log(JSON.stringify({version,model:session.model,permissions:session.permissions,
      before:{patchSha256:before.patchSha256,changedPaths:before.changedPaths},
      after:{patchSha256:after.patchSha256,changedPaths:after.changedPaths,patch:new TextDecoder().decode(after.patch)},
      sessionId:admission.sessionId,accountId:admission.trustedAccountId,refs,events,additionalEvents,diagnostics,exchanges,
      driveObservations:existsSync(join(harness,"request-observations.jsonl"))
        ? readFileSync(join(harness,"request-observations.jsonl"),"utf8").trim().split("\n").filter(Boolean).map(line=>JSON.parse(line)) : [],
      skillIds:skills.map(skill=>skill.id).sort(),mcpNames:mcps.map(mcp=>mcp.name).sort()}));
  }finally{await stopOpenCodeServer(admission.server);}
}finally{
  if(!settled){controller.kill();await controller.exited;}
}
