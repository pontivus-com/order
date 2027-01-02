import {test,expect} from "bun:test";
import {Database} from "bun:sqlite";
import {createHash, randomUUID} from "node:crypto";
import {chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import {runCli} from "../src/cli.ts";
import {journeyRuntime,journeyReply} from "./workflow-browser-journey.test.ts";
import {mockExternalOpenCodeApi} from "./external-opencode-api.ts";
import {createWorkItemFromSource} from "../src/daemon/work-item-source.ts";
import {submitStageDecision} from "../src/daemon/stage.ts";
import {stopCoordinatorScheduler} from "../src/daemon/coordinator.ts";
import {signOffWorkItem,canonicalTasksForApproval,signoffPackageForWorkItem} from "../src/daemon/approval-authority.ts";
import {createCoordinatorRuntime} from "../src/daemon/runtime.ts";
import {readOrderConfig} from "../src/shell/config.ts";
import {loadApprovalsForWorkItem,loadRunEvents,loadRunsForWorkItem,loadWorkItemDecisions} from "../src/shell/sqlite.ts";
import {readHistoricalArtifactBytes} from "../src/shell/authority-bytes.ts";
import {claimStateRootCustody,settleStateRootCustody,statePaths,writeRunEvidenceBytes,readRunEvidenceBytes} from "../src/shell/runtime.ts";
import {loadWorkItem,openOrderDatabase,storeWorkItem,storeArtifact,storeRun,storeRunEvent,withTransaction} from "../src/shell/sqlite.ts";

const date="2026-12-21T12:00:00.000Z";
const runId=`run_${randomUUID()}`;
const source={formatVersion:2,projectId:"order",schemaId:"change-v3",title:"Recover",concernIds:[],body:{outcome:"Retain exact history"}} as const;

async function retained(root:string,repo:string) {
  mkdirSync(repo);
  execFileSync("git",["init","-q",repo]);
  writeFileSync(join(repo,"proof.txt"),"original bytes");
  execFileSync("git",["-C",repo,"add","proof.txt"]);
  execFileSync("git",["-C",repo,"-c","user.name=Fixture","-c","user.email=fixture@example.org","commit","-qm","original"]);
  const gitCommit=execFileSync("git",["-C",repo,"rev-parse","HEAD"],{encoding:"utf8"}).trim();
  const item={id:`work_${randomUUID()}`,projectId:"order",repositoryRoot:repo,origin:"CREATED",stage:"R1",status:"ACTIVE",outcome:null,archived:false,createdAt:date,
    sourceRevisionId:`artifact_${randomUUID()}`,title:"Recover",schemaId:"change-v3",concernIds:[],derivedFromWorkItemId:null} as const;
  const ref={id:`artifact_${randomUUID()}`,workItemId:item.id,repositoryPath:"proof.txt",role:"GOVERNANCE",authorityLayer:"P3",gitCommit,
    sha256:"sha256:"+createHash("sha256").update("original bytes").digest("hex")} as const;
  claimStateRootCustody(root);
  writeFileSync(statePaths(root).config,JSON.stringify({version:5,repositoryRoots:[repo],projectReferences:[]}),{mode:0o600});
  using db=openOrderDatabase(root);
  const sha256=writeRunEvidenceBytes(root,runId,"note.txt",new TextEncoder().encode("retained evidence"));
  withTransaction(db,()=>storeWorkItem(db,item,source));
  storeArtifact(db,ref);
  storeRun(db,{id:runId,workItemId:item.id,executionTaskId:null,stage:"R1",mode:"INTERACTIVE",role:"STAGE",triggerEventId:null,status:"COMPLETED",attempt:1,
    baselineCommit:gitCommit,contextHash:ref.sha256,providerSessionId:null,terminalClassification:null,startedAt:date,endedAt:date});
  storeRunEvent(db,{id:`event_${randomUUID()}`,runId,sequence:1,occurredAt:date,event:{tag:"PROVIDER_DIAGNOSTICS_RECORDED",evidence:[{relativePath:"note.txt",mediaType:"text/plain",sha256}]}});
  await settleStateRootCustody(root);
  return {item,ref};
}

async function signedSnapshot(home:string,root:string) {
  const {runtime,sdkTmp}=journeyRuntime(home), db=runtime.database;
  const item=await createWorkItemFromSource(runtime,{projectId:"fixture",schemaId:"change-v3",title:"Journey",body:{outcome:"Create uat-output.txt containing ready"},concernIds:["uat-concern"]});
  const restore=mockExternalOpenCodeApi(sdkTmp,()=>"old-model",(turn,context)=>journeyReply(runtime,item,turn,context));
  try {
    const base={expectedSourceRevisionId:item.sourceRevisionId,expectedApprovalId:null};
    await submitStageDecision(runtime,item.id,{...base,expectedStage:"IDEA",expectedDecisionSequence:0,expectedRunId:null,expectedRunEventSequence:0,decision:{tag:"START_RESEARCH"}});
    for(const stage of ["R1","R2","DESIGN","PLAN","R3"] as const) {
      const run=loadRunsForWorkItem(db,item.id).findLast(r=>r.stage===stage)!;
      await runtime.stageTurnTasks.get(run.id); while(runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
      const events=loadRunEvents(db,run.id), proposal=events.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!;
      await submitStageDecision(runtime,item.id,{...base,expectedStage:stage,expectedRunId:run.id,expectedRunEventSequence:events.at(-1)!.sequence,
        expectedDecisionSequence:loadWorkItemDecisions(db,item.id).length,decision:{tag:"ACCEPT",target:{tag:"PROPOSAL",proposalEventId:proposal.id},
          completion:stage==="R1"?{stage,outcome:"CONFIRMED"}:stage==="R3"?{stage,outcome:"READY_FOR_SIGNOFF"}:{stage,outcome:"ACCEPTED"}}});
    }
    const signed=await signOffWorkItem(runtime,item.id,(await signoffPackageForWorkItem(runtime,item.id)).packageHash,"Operator");
    await stopCoordinatorScheduler(runtime);
    claimStateRootCustody(root);
    for(const name of readdirSync(runtime.stateRoot)) cpSync(join(runtime.stateRoot,name),join(root,name),{recursive:true,force:false,errorOnExist:true});
    db.query("VACUUM INTO ?1").run(statePaths(root).database);
    chmodSync(statePaths(root).database,0o600);
    await settleStateRootCustody(root);
    return {item,signed};
  } finally { restore(); db.close(); }
}

test("SQLite recovery restores actual evidence and original Git objects without the source checkout and rejects a missing pack", async()=>{
  const home=mkdtempSync(join(tmpdir(),"order-recovery-"));
  const root=join(home,"source"),repo=join(home,"repo"),backup=join(home,"backup"),target=join(home,"target");
  const environment={HOME:home,PONTIVUS_ORDER_STATE_ROOT:root};
  try {
    const {item,ref}=await retained(root,repo);
    expect(await runCli(["backup","--destination",backup],environment)).toBe(0);
    rmSync(repo,{recursive:true});
    expect(await runCli(["restore","--bundle",backup,"--state-root",target],environment)).toBe(0);
    using db=openOrderDatabase(target);
    expect(loadWorkItem(db,item.id)).toEqual(item);
    expect(new TextDecoder().decode(readRunEvidenceBytes(target,runId,"note.txt"))).toBe("retained evidence");
    expect(new TextDecoder().decode(await readHistoricalArtifactBytes(target,item,ref,db))).toBe("original bytes");
    const pack=readdirSync(backup,{recursive:true,withFileTypes:true}).find(e=>e.name.endsWith(".pack"))!;
    chmodSync(pack.parentPath,0o700);
    rmSync(join(pack.parentPath,pack.name));
    const refused=join(home,"refused");
    await expect(runCli(["restore","--bundle",backup,"--state-root",refused],environment)).rejects.toThrow();
    expect(existsSync(refused)).toBe(false);
  } finally { execFileSync("chmod",["-R","u+rwX",home]); rmSync(home,{recursive:true}); }
});

test("SQLite recovery replays the signed task after loss of the project checkout", async()=>{
  const home=mkdtempSync(join(tmpdir(),"order-signed-")),root=join(home,"source");
  const environment={HOME:home,PONTIVUS_ORDER_STATE_ROOT:root}, bundle=join(home,"bundle"),target=join(home,"target");
  try {
    const {item,signed}=await signedSnapshot(home,root);
    expect(await runCli(["backup","--destination",bundle],environment)).toBe(0);
    rmSync(item.repositoryRoot,{recursive:true});
    expect(await runCli(["restore","--bundle",bundle,"--state-root",target],environment)).toBe(0);
    using db=openOrderDatabase(target);
    const [approval]=loadApprovalsForWorkItem(db,item.id);
    expect(approval).toEqual(signed);
    const restored=createCoordinatorRuntime(db,target,{},readOrderConfig(target));
    expect(await canonicalTasksForApproval(restored,approval!)).toMatchObject([
      {approvalId:signed.id,planTaskId:"uat-task",objective:"Create uat-output.txt containing ready",scope:["uat-output.txt"]}]);
  } finally { execFileSync("chmod",["-R","u+rwX",home]); rmSync(home,{recursive:true}); }
},60000);

test("SQLite recovery requires a stopped installed service before taking custody", async()=>{
  const home=mkdtempSync(join(tmpdir(),"order-service-")),root=join(home,"source"),bundle=join(home,"bundle");
  const environment={HOME:home,PATH:home,PONTIVUS_ORDER_STATE_ROOT:root};
  try {
    await retained(root,join(home,"repo"));
    mkdirSync(join(home,".config/systemd/user"),{recursive:true});
    writeFileSync(join(home,".config/systemd/user/pontivus-order.service"),"[Service]\n");
    writeFileSync(join(home,"systemctl"),`#!/bin/sh
[ "$1 $2 $4 $5" = "--user show --value --" ] || exit 1
case "$3" in
--property=Id) echo "$6";; --property=FragmentPath) echo "$HOME/.config/systemd/user/$6";;
--property=ExecStart) echo "{ path=$HOME/order ; argv[]=$HOME/order daemon ; }";;
--property=KillMode) echo control-group;; --property=SendSIGKILL) echo yes;; --property=FinalKillSignal) echo KILL;;
--property=ActiveState) echo "$SERVICE_STATE";; --property=MainPID) echo 0;; --property=InvocationID) echo "";;
--property=ControlGroup) if [ "$6" = "-.slice" ]; then echo "/${home.split("/").at(-1)}"; fi;;
--property=Slice) echo "-.slice";; *) exit 1;; esac\n`,{mode:0o700});
    await expect(runCli(["backup","--destination",bundle],{...environment,SERVICE_STATE:"deactivating"})).rejects.toThrow("unsupported service activity");
    expect(existsSync(bundle)).toBe(false);
    expect(await runCli(["backup","--destination",bundle],{...environment,SERVICE_STATE:"inactive"})).toBe(0);
  } finally { execFileSync("chmod",["-R","u+rwX",home]); rmSync(home,{recursive:true}); }
});
test("SQLite recovery refuses legacy import without changing the predecessor database", async()=>{
  const home=mkdtempSync(join(tmpdir(),"order-legacy-"));
  const state=join(home,"source");
  try {
    claimStateRootCustody(state);
    const path=statePaths(state).database;
    const legacy=new Database(path,{create:true});
    legacy.exec("PRAGMA user_version=7;");
    legacy.close();
    await settleStateRootCustody(state);
    const original=readFileSync(path);
    expect(()=>openOrderDatabase(state)).toThrow();
    expect(readFileSync(path)).toEqual(original);
  } finally { rmSync(home,{recursive:true}); }
});
