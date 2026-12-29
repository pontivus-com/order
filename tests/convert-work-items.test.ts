import { Database } from "bun:sqlite";
import {expect, test} from "bun:test";
import {mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {convertWorkItems} from "../scripts/convert-work-items.ts";
import {initializeSchema, loadRunEvents, loadWorkItemDecisions, loadWorkItems} from "../src/shell/sqlite.ts";
import {sha256Text} from "../src/shell/runtime.ts";

const id="work_00000000-0000-4000-8000-000000000001", run="run_00000000-0000-4000-8000-000000000002";
const when="2026-12-01T00:00:00.000Z", path="docs/order/work-items/"+id;
const body="# Preserve\n\n## Requested outcome\n\nLiteral body\n\n## Current context\n\n## Constraints/non-goals\n\n## Evidence/references\n";
const source='---\n{"formatVersion":1,"id":"'+id+'","projectId":"fixture","concernIds":[],"schemaId":"change-v2"}\n---\n'+body;
const list="1. One\n2. Two\n3. Three\n4. Four\n5. Five\n6. Six";
export const review=`<!-- Order template: delivery-r3-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW -->
## Readiness verdict
Needs work.

${list}

## Authority topology review
Checked.
## P1-P7 traceability review
Checked.
## Lifecycle package completeness
Checked.
## Open decision/conflict ledger
None.
## Evidence
~~~md
## Findings
~~~
## Adversarial findings
| task | dependency |
|---|---|
| a | b |
## Exact defective layer/return stage when not ready
PLAN
`;
const oldEvent="event_00000000-0000-4000-8000-000000000005";
const proposal=JSON.stringify({authorityLayer:null,baseSha256:null,content:review,rationale:"Review",role:"R3",supersedesProposalEventId:null,tag:"ARTIFACT_PROPOSAL_CREATED",targetPath:path+"/readiness-review.md"});
const seed = (repo:string,stateRoot:string) => {
  mkdirSync(stateRoot);
  expect(Bun.spawnSync(["git","init","-q",repo]).exitCode).toBe(0);
  mkdirSync(join(repo,path),{recursive:true});
  writeFileSync(join(repo,"pontivus-order.toml"),'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  writeFileSync(join(repo,path,"work-request.md"),source);
  writeFileSync(join(repo,path,"readiness-review.md"),review);
  writeFileSync(join(repo,path,".order-archived"),"archived\n");
  const db=new Database(join(stateRoot,"order.sqlite3"),{create:true});
  db.exec("PRAGMA journal_mode=WAL");
  initializeSchema(db);
  db.run("INSERT INTO workItems VALUES (?,'fixture',?,'Preserve','CREATED','COMPLETE','COMPLETE',NULL,'[]',1,?)",[id,repo,when]);
  db.run("INSERT INTO workItemSources VALUES (?,'change-v2',?,?,NULL)",[id,path+"/work-request.md",sha256Text(source)]);
  db.run("INSERT INTO runs VALUES (?,?,NULL,'R3','INTERACTIVE','STAGE',NULL,'COMPLETED',1,?,NULL,?,NULL,NULL,?,?)",[run,id,"a".repeat(40),sha256Text(source),when,when]);
  db.run("INSERT INTO runEvents VALUES ('event_00000000-0000-4000-8000-000000000003',?,1,?,?)",[run,when,'{"evidence":[],"tag":"AGENT_MESSAGE_FINAL","text":"Keep **this**."}']);
  db.run("INSERT INTO runEvents VALUES (?,?,2,?,?)",[oldEvent,run,when,proposal]);
  db.run("INSERT INTO workItemDecisions VALUES ('event_00000000-0000-4000-8000-000000000004',?,1,?,?,?)",[id,when,sha256Text(source),'{"decision":{"tag":"START_RESEARCH"},"owningStage":"IDEA","tag":"STAGE_DECISION_RECORDED"}']);
  db.close();
};

const activeOnly = async(root:string) => {
  const repo=join(root,"active"),stateRoot=join(root,"isolated"),options={stateRoot,repositories:[repo],activeOnly:true};
  seed(repo,stateRoot);
  const active="work_00000000-0000-4000-8000-000000000006", activePath=path.replace(id,active);
  const archive=join(repo,path,"archived-work-request.md"), original=join(repo,path,"work-request.md");
  const database=join(stateRoot,"order.sqlite3"), db=new Database(database);
  mkdirSync(join(repo,activePath)); writeFileSync(join(repo,activePath,"work-request.md"),source.replace(id,active));
  db.run("INSERT INTO workItems VALUES (?,'fixture',?,'Active','CREATED','IDEA','ACTIVE',NULL,'[]',0,?)",[active,repo,when]);
  db.run("INSERT INTO workItemSources VALUES (?,'change-v2',?,?,NULL)",[active,activePath+"/work-request.md",sha256Text(source.replace(id,active))]);
  db.close();
  const prior=readFileSync(database);
  expect((await convertWorkItems({...options,mode:"prepare"})).archivedRequests).toEqual([archive]);
  renameSync(original,archive);
  const applied=await convertWorkItems({...options,mode:"apply"});
  if(!("archive" in applied)) throw Error("recovery set missing");
  expect(readFileSync(join(applied.archive,new Bun.CryptoHasher("sha256").update(prior).digest("hex")))).toEqual(prior);
  expect(readFileSync(archive,"utf8")).toBe(source);
  expect(readFileSync(join(repo,path,"readiness-review.md"),"utf8")).toBe(review);
  expect((await convertWorkItems({...options,mode:"apply"})).changes).toEqual([]);
  const after=new Database(database,{readonly:true});
  expect(loadWorkItems(after).map(w=>[w.id,w.schemaId,w.stage])).toEqual([[active,"change-v3","IDEA"]]);
  after.close();
};

test("R3-CONVERSION",async()=>{
  const root=mkdtempSync(join(tmpdir(),"order-conversion-")),repo=join(root,"repo"),stateRoot=join(root,"state");
  const options={stateRoot,repositories:[repo]},target=join(repo,path,"work-request.md"),reviewPath=join(repo,path,"readiness-review.md");
  try{
    await activeOnly(root);
    seed(repo,stateRoot);
    expect((await convertWorkItems(options)).changes).toHaveLength(3);
    expect(readFileSync(target,"utf8")).toBe(source);
    await convertWorkItems({...options,mode:"prepare"});
    writeFileSync(target,"foreign");
    await expect(convertWorkItems({...options,mode:"apply"})).rejects.toThrow("Foreign change");
    expect(readFileSync(reviewPath,"utf8")).toBe(review);
    writeFileSync(target,source.replace("change-v2","change-v3"));
    await convertWorkItems({...options,mode:"apply"});
    expect(readFileSync(target,"utf8")).toBe(source.replace("change-v2","change-v3"));
    expect(readFileSync(reviewPath,"utf8")).toContain("## Findings\n\n"+list+"\n\n## Authority topology review");
    expect((await convertWorkItems({...options,mode:"apply"})).changes).toEqual([]);
    const db=new Database(join(stateRoot,"order.sqlite3"),{readonly:true});
    expect(loadWorkItems(db)).toMatchObject([{id,stage:"COMPLETE",archived:true,schemaId:"change-v3"}]);
    expect(loadRunEvents(db,run)).toMatchObject([{event:{text:"Keep **this**."}},{id:oldEvent,event:{tag:"HISTORICAL_EVIDENCE",evidence:[{sha256:sha256Text(proposal)}]}}]);
    expect(readFileSync(join(stateRoot,"evidence",run,"conversion",oldEvent+".json"),"utf8")).toBe(proposal);
    expect(loadWorkItemDecisions(db,id)).toMatchObject([{sourceSha256:sha256Text(source),event:{decision:{tag:"START_RESEARCH"}}}]);
    db.close();
  }finally{rmSync(root,{recursive:true,force:true})}
});
