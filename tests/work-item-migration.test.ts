import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claimStateRootCustody, settleStateRootCustody, sha256Text } from "../src/shell/runtime.ts";
import { loadWorkItems, openOrderDatabase } from "../src/shell/sqlite.ts";
import { historicalGitRoot } from "../src/shell/repository.ts";
import { selectedLifecycleRevision } from "../src/shell/lifecycle-revisions.ts";
import { runCli } from "../src/cli.ts";
// Git-native v7 fixture, with the original STRICT columns and foreign keys from a6b14b31.
const schema = `PRAGMA user_version=7;
CREATE TABLE workItems(id TEXT PRIMARY KEY, projectId TEXT NOT NULL, repositoryRoot TEXT NOT NULL, title TEXT NOT NULL,
 origin TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL, outcome TEXT, concernIdsJson TEXT NOT NULL, archived INTEGER NOT NULL, createdAt TEXT NOT NULL) STRICT;
CREATE TABLE workItemSources(workItemId TEXT PRIMARY KEY REFERENCES workItems(id), schemaId TEXT NOT NULL, sourcePath TEXT NOT NULL, sourceSha256 TEXT NOT NULL, derivedFromWorkItemId TEXT) STRICT;
CREATE TABLE artifactRefs(id TEXT PRIMARY KEY, workItemId TEXT NOT NULL REFERENCES workItems(id), repositoryPath TEXT NOT NULL,
 role TEXT NOT NULL, authorityLayer TEXT, sha256 TEXT NOT NULL, gitCommit TEXT, orderSourceJson TEXT) STRICT;
CREATE TABLE artifactDependencies(artifactRefId TEXT NOT NULL REFERENCES artifactRefs(id), dependsOnArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id), PRIMARY KEY(artifactRefId,dependsOnArtifactRefId)) STRICT;
CREATE TABLE approvals(id TEXT PRIMARY KEY, workItemId TEXT NOT NULL REFERENCES workItems(id), baselineCommit TEXT NOT NULL, packageHash TEXT NOT NULL UNIQUE,
 planArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id), r3ArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
 sourceSha256 TEXT NOT NULL, approvedBy TEXT NOT NULL, approvedAt TEXT NOT NULL) STRICT;
CREATE TABLE executionTasks(id TEXT PRIMARY KEY, approvalId TEXT NOT NULL REFERENCES approvals(id), planTaskId TEXT NOT NULL, state TEXT NOT NULL) STRICT;
CREATE TABLE runs(id TEXT PRIMARY KEY, workItemId TEXT NOT NULL REFERENCES workItems(id), executionTaskId TEXT REFERENCES executionTasks(id),
 stage TEXT NOT NULL, mode TEXT NOT NULL, role TEXT NOT NULL, triggerEventId TEXT REFERENCES runEvents(id), status TEXT NOT NULL, attempt INTEGER NOT NULL,
 baselineCommit TEXT NOT NULL, historicalProvenanceSha256 TEXT, contextHash TEXT NOT NULL, providerSessionId TEXT, terminalClassification TEXT, startedAt TEXT NOT NULL, endedAt TEXT) STRICT;
CREATE TABLE runEvents(id TEXT PRIMARY KEY, runId TEXT NOT NULL REFERENCES runs(id), sequence INTEGER NOT NULL, occurredAt TEXT NOT NULL, eventJson TEXT NOT NULL) STRICT;
CREATE TABLE workItemDecisions(id TEXT PRIMARY KEY, workItemId TEXT NOT NULL REFERENCES workItems(id), sequence INTEGER NOT NULL, occurredAt TEXT NOT NULL, sourceSha256 TEXT NOT NULL, eventJson TEXT NOT NULL) STRICT;
CREATE TABLE candidateReviewEvents(id TEXT PRIMARY KEY, approvalId TEXT NOT NULL REFERENCES approvals(id), sequence INTEGER NOT NULL, occurredAt TEXT NOT NULL, actor TEXT, eventJson TEXT NOT NULL) STRICT;`;
const date = "2026-12-21T12:00:00.000Z", root = "docs/order/work-items";
const forms = [
  ["change-v3","Requested outcome","Current context","Constraints/non-goals","Evidence/references"],
  ["defect-v3","Observed behavior","Expected behavior","Reproduction/evidence","Behavior that must remain unchanged","Impact/context"],
  ["investigation-v2","Question","Why it matters","Known evidence/context","Investigation boundary"],
  ["audit-v2","Target under audit","Governing authority/criteria","Scope/exclusions","Requested evidence/verdict"],
] as const;

export async function predecessor(home: string) {
  const state = join(home,"state"), project = join(home,"project"), destination = join(home,"result");
  const env = {...process.env, HOME: home, XDG_CONFIG_HOME: join(home,".config")};
  const dbPath = join(state,"order.sqlite3"), ids = forms.map(() => "work_" + crypto.randomUUID());
  claimStateRootCustody(state);
  await settleStateRootCustody(state);
  writeFileSync(join(state,"config.json"),JSON.stringify({version:5,repositoryRoots:[project],projectReferences:[]}),{mode:0o600});
  mkdirSync(project);
  writeFileSync(join(project,"pontivus-order.toml"),'version = 1\nprojectId = "fixture"\n');
  using db = new Database(dbPath,{create:true});
  db.exec(schema);
  for (const [i,[schemaId,...headings]] of forms.entries()) {
    const id = ids[i]!, path = join(root,id,"work-request.md");
    const metadata = {formatVersion:1,id,projectId:"fixture",concernIds:[],schemaId};
    const text = ["---",JSON.stringify(metadata),"---","# "+schemaId,...headings.map(h=>"\n## "+h+"\n\nExample "+h),""].join("\n");
    mkdirSync(join(project,root,id),{recursive:true});
    writeFileSync(join(project,path),text);
    db.query("INSERT INTO workItems VALUES(?,'fixture',?,?,'CREATED','IDEA','ACTIVE',NULL,'[]',0,?)").run(id,project,schemaId,date);
    db.query("INSERT INTO workItemSources VALUES(?,?,?,?,NULL)").run(id,schemaId,path,sha256Text(text));
  }
  for (const args of [["init","-q"],["add","."],["-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","-qm","Intake"]])
    execFileSync("git",["-C",project,...args],{env});
  const commit = execFileSync("git",["-C",project,"rev-parse","HEAD"],{env,encoding:"utf8"}).trim();
  return {state,project,destination,dbPath,ids,commit,env,args:["--source-state-root",state,"--project-root",project,"--destination",destination]};
}

async function transfer({state,project,destination,dbPath,ids,env,args}: Awaited<ReturnType<typeof predecessor>>) {
  const original = readFileSync(dbPath), tool = "scripts/migrate-work-items.ts", target = join(env.HOME,"restored");
  const preview = JSON.parse(execFileSync(process.execPath,[tool,"preview",...args],{env,encoding:"utf8"}));
  expect(existsSync(destination)).toBe(false);
  expect(readFileSync(dbPath)).toEqual(original);
  expect(preview).toMatchObject({total:4,converted:4,blockers:[]});
  expect(preview.items.map((r:{item:{id:string}})=>r.item.id)).toEqual([...ids].sort());
  const applied = JSON.parse(execFileSync(process.execPath,[tool,"apply",...args,"--digest",preview.digest],{env,encoding:"utf8"}));
  expect(applied.items).toEqual(preview.items);
  expect(readFileSync(join(destination,"original/state/order.sqlite3"))).toEqual(original);
  for (const path of [state,project]) renameSync(path,path+".offline");
  expect(await runCli(["restore","--bundle",join(destination,"backup"),"--state-root",target],env)).toBe(0);
  execFileSync("chmod",["-R","u+rwX",destination]);
  return openOrderDatabase(target);
}

test("WorkItem transfer retains four kinds, archived terminal R1 and remediation parent", async () => {
  using home = mkdtempDisposableSync(join(tmpdir(),"migration-"));
  const f = await predecessor(home.path), parent = f.ids[2]!, child = f.ids[1]!;
  const path = join(root,parent,"research.md"), research = "<!-- Order template: investigation-r1-v2; authority: FR-01 -->\n\nInvestigation evidence\n";
  const sourcePath = join(f.project,root,child,"work-request.md"), ref = "artifact_"+crypto.randomUUID();
  const source = readFileSync(sourcePath,"utf8").replace('"formatVersion":1', '"formatVersion":1,"derivedFromWorkItemId":"'+parent+'"');
  writeFileSync(sourcePath,source);
  writeFileSync(join(f.project,path),research);
  writeFileSync(join(f.project,root,parent,".order-archived"),"archived\n");
  const old = new Database(f.dbPath);
  old.query("UPDATE workItemSources SET derivedFromWorkItemId=?,sourceSha256=? WHERE workItemId=?").run(parent,sha256Text(source),child);
  old.query("UPDATE workItems SET archived=1,stage='COMPLETE',status='COMPLETE',outcome='INVESTIGATION_COMPLETE' WHERE id=?").run(parent);
  old.query("INSERT INTO artifactRefs VALUES(?,?,?,'R1',NULL,?,NULL,NULL)").run(ref,parent,path,sha256Text(research));
  const decision = {completion:{outcome:"INVESTIGATION_COMPLETE",stage:"R1"},tag:"ACCEPT",target:{artifactRefId:ref,tag:"ARTIFACT"}};
  old.query("INSERT INTO workItemDecisions SELECT ?,workItemId,1,?,sourceSha256,? FROM workItemSources WHERE workItemId=?")
    .run("event_"+crypto.randomUUID(),date,JSON.stringify({decision,owningStage:"R1",tag:"STAGE_DECISION_RECORDED"}),parent);
  old.close();
  using db = await transfer(f);
  const items = loadWorkItems(db);
  expect(items).toHaveLength(4);
  expect(f.ids.map(id=>items.find(w=>w.id===id)?.schemaId)).toEqual(["change-v3","defect-v3","investigation-v2","audit-v2"]);
  expect(items.find(w=>w.id===child)?.derivedFromWorkItemId).toBe(parent);
  expect(items.find(w=>w.id===parent)).toMatchObject({archived:true,stage:"COMPLETE",outcome:"INVESTIGATION_COMPLETE"});
  expect(selectedLifecycleRevision(db,parent,"R1")?.content.body).toEqual({narrative:research});
});

test("WorkItem transfer archives superseded proposals without selecting drafts or scheduling Runs", async () => {
  using home = mkdtempDisposableSync(join(tmpdir(),"migration-"));
  const f = await predecessor(home.path), id = f.ids[0]!, run = "run_"+crypto.randomUUID(), old = new Database(f.dbPath);
  const [a,b,c] = Array.from({length:3},()=>"event_"+crypto.randomUUID());
  const proposal = {tag:"ARTIFACT_PROPOSAL_CREATED",role:"R1",targetPath:join(root,id,"research.md"),authorityLayer:null,baseSha256:null,rationale:"Draft"};
  const wake = {decision:{tag:"START_RESEARCH"},owningStage:"IDEA",stageRunEntry:true,tag:"STAGE_DECISION_RECORDED"};
  old.query("UPDATE workItems SET stage='R1' WHERE id=?").run(id);
  old.query("INSERT INTO workItemDecisions SELECT ?,workItemId,1,?,sourceSha256,? FROM workItemSources WHERE workItemId=?")
    .run("event_"+crypto.randomUUID(),date,JSON.stringify(wake),id);
  old.query("INSERT INTO runs VALUES(?,?,NULL,'R1','INTERACTIVE','STAGE',NULL,'COMPLETED',1,?,NULL,?,NULL,NULL,?,?)")
    .run(run,id,f.commit,sha256Text("context"),date,date);
  const add = old.query("INSERT INTO runEvents VALUES(?,?,?,?,?)");
  add.run(a,run,1,date,JSON.stringify({...proposal,content:"first",supersedesProposalEventId:null}));
  add.run(b,run,2,date,JSON.stringify({...proposal,content:"replacement",supersedesProposalEventId:a}));
  add.run(c,run,3,date,JSON.stringify({tag:"ARTIFACT_PROPOSAL_DISPOSITIONED",proposalEventId:b,disposition:"REJECTED",adoptedArtifactRefId:null}));
  old.close();
  using db = await transfer(f);
  expect(selectedLifecycleRevision(db,id,"SOURCE")?.content.body).toMatchObject({outcome:"Example Requested outcome"});
  expect(selectedLifecycleRevision(db,id,"R1")).toBeNull();
  expect(db.query("SELECT * FROM runs").all()).toEqual([]);
  expect(db.query("SELECT eventJson FROM workItemDecisions").all()).toEqual([{eventJson:'{"decision":{"tag":"START_RESEARCH"},"owningStage":"IDEA","tag":"STAGE_DECISION_RECORDED"}'}]);
});

test("WorkItem transfer retains signed Git bytes solely for historical inspection", async () => {
  using home = mkdtempDisposableSync(join(tmpdir(),"migration-"));
  const f = await predecessor(home.path), id = f.ids[0]!, old = new Database(f.dbPath);
  const plan = join(root,id,"implementation-plan.md"), review = join(root,id,"readiness-review.md");
  const planId = "artifact_"+crypto.randomUUID(), r3Id = "artifact_"+crypto.randomUUID(), approval = "approval_"+crypto.randomUUID();
  for (const [path,text] of [[plan,"Signed plan\n"],[review,"Signed review\n"]] as const) writeFileSync(join(f.project,path),text);
  execFileSync("git",["-C",f.project,"add","."]);
  execFileSync("git",["-C",f.project,"-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","-qm","Baseline"]);
  const baseline = execFileSync("git",["-C",f.project,"rev-parse","HEAD"],{encoding:"utf8"}).trim();
  const ref = old.query("INSERT INTO artifactRefs VALUES(?,?,?,?,NULL,?,?,NULL)");
  ref.run(planId,id,plan,"PLAN",sha256Text("Signed plan\n"),baseline);
  ref.run(r3Id,id,review,"R3",sha256Text("Signed review\n"),baseline);
  old.query("INSERT INTO approvals SELECT ?,workItemId,?,?,?,?,sourceSha256,'fixture',? FROM workItemSources WHERE workItemId=?")
    .run(approval,baseline,sha256Text("archived package"),planId,r3Id,date,id);
  old.close();
  using db = await transfer(f);
  expect(db.query("SELECT * FROM approvals").all()).toEqual([]);
  expect(selectedLifecycleRevision(db,id,"PLAN")).toBeNull();
  const git = historicalGitRoot(join(f.destination,"original"),{projectId:"fixture",repositoryRoot:f.project});
  expect(execFileSync("git",["-C",git,"show",baseline+":"+plan],{encoding:"utf8"})).toBe("Signed plan\n");
  expect(execFileSync("git",["-C",git,"show",baseline+":"+review],{encoding:"utf8"})).toBe("Signed review\n");
});
