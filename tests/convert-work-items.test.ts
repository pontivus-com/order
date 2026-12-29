import { Database } from "bun:sqlite";
import {expect, test} from "bun:test";
import {mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {convertWorkItems} from "../scripts/convert-work-items.ts";
import {initializeSchema, loadRunEvents, loadWorkItemDecisions, loadWorkItems} from "../src/shell/sqlite.ts";
import {sha256Text} from "../src/shell/runtime.ts";
import {canonicalJson} from "../src/core/canonical.ts";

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
const predecessor={authorityLayer:null,baseSha256:null,content:review,rationale:"Review",role:"R3",supersedesProposalEventId:null,tag:"ARTIFACT_PROPOSAL_CREATED",targetPath:path+"/readiness-review.md"};
const proposal=JSON.stringify(predecessor);
const linkedRun=run.replace(/2$/,"9"), current=source.replace("change-v2","change-v3"), sourceSha256=sha256Text(current);
const [ask,answer,choice,reply,task,fact,proposalEventId,consentEventId,intent,proof,receipt]=Array.from({length:11},(_,i)=>oldEvent.slice(0,-2)+(10+i));
const scope={sourceSha256,deviations:[]}, prior={...scope,outcomes:[{start:0,end:12,delegated:false}],tasks:[],exclusions:[]};
const request={tag:"HUMAN_INPUT_REQUESTED",category:"INFORMATION",question:"Which source?"};
const response={tag:"HUMAN_INPUT_RECEIVED",requestEventId:ask,text:"The attached one."};
const artifactRefId=id.replace("work","artifact"),owner="PLAN",targetPath=path+"/implementation-plan.md",content="Corrected text",postimageSha256=sha256Text(content);
const edit={owner,artifactRefId,baseSha256:sourceSha256,targetPath,content}, members=[{owner,artifactRefId,postimageSha256}] as const;
const finding={...predecessor,assessment:{result:"FINDINGS",edits:[edit]},scopeEvidence:prior};
const revisionSha256=sha256Text(canonicalJson(finding)), revised=sha256Text(canonicalJson({...finding,scopeEvidence:scope}));
const accepted={tag:"READINESS_FINDINGS_ACCEPTED",proposalEventId,revisionSha256,expectedRunEventSequence:7,expectedDecisionSequence:1,expectedSourceSha256:sourceSha256};
const decision={tag:"READINESS_REPAIR_RECORDED",proposalEventId,consentEventId,revisionSha256,members} as const;
const relativePath="readiness-repair/"+proposalEventId+"/"+consentEventId+"/PLAN.md";
const events=[
  [ask,{...request,scopeEvidence:{...prior,question:"CLARIFICATION"}}],[answer,response],
  [choice,{...request,category:"AUTHORITY_DECISION",scopeEvidence:{...prior,question:"DECISION"}}],[reply,{...response,requestEventId:choice}],
  [task,{...request,scopeEvidence:{...prior,outcomes:[{start:0,end:12,delegated:true}],tasks:[{taskId:"T",outcome:0}],question:{taskId:"T"}}}],[fact,{...response,requestEventId:task}],
  [proposalEventId,finding],[consentEventId,accepted],
  [intent,{tag:"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",proposalEventId,consentEventId,stageDecisionEventId:null,members:[{owner,postimageSha256,baseGitMode:"100644"}]}],
  [proof,{tag:"CONFORMANCE_PASSED",stage:owner,contextHash:sourceSha256,outputArtifactRefIds:[artifactRefId],repairReceiptEventId:receipt,evidence:[{relativePath,sha256:postimageSha256,mediaType:"text/markdown; charset=utf-8"}]}],
] as const;
const expected=[{...request,scopeEvidence:scope},response,{...request,category:"AUTHORITY_DECISION",scopeEvidence:scope},events[3][1],
  {...request,scopeEvidence:{...scope,question:{taskId:"T"}}},events[5][1],{...finding,scopeEvidence:scope},{...accepted,revisionSha256:revised},events[8][1],events[9][1]];
const initialRows=[
  ["INSERT INTO workItemSources VALUES (?,'change-v2',?,?,NULL)",[id,path+"/work-request.md",sha256Text(source)]],
  ["INSERT INTO runs VALUES (?,?,NULL,'R3','INTERACTIVE','STAGE',NULL,'COMPLETED',1,?,NULL,?,NULL,NULL,?,?)",[run,id,"a".repeat(40),sha256Text(source),when,when]],
  ["INSERT INTO runEvents VALUES ('event_00000000-0000-4000-8000-000000000003',?,1,?,?)",[run,when,'{"evidence":[],"tag":"AGENT_MESSAGE_FINAL","text":"Keep **this**."}']],
  ["INSERT INTO runEvents VALUES (?,?,2,?,?)",[oldEvent,run,when,proposal]],
  ["INSERT INTO workItemDecisions VALUES ('event_00000000-0000-4000-8000-000000000004',?,1,?,?,?)",[id,when,sha256Text(source),'{"decision":{"tag":"START_RESEARCH"},"owningStage":"IDEA","tag":"STAGE_DECISION_RECORDED"}']],
] as const;
const historyRows=[
  ["INSERT INTO runs VALUES (?,?,NULL,'R3','INTERACTIVE','STAGE',NULL,'CANCELLED',2,?,NULL,?,NULL,NULL,?,?)",[linkedRun,id,"a".repeat(40),sourceSha256,when,when]],
  ["INSERT INTO artifactRefs VALUES (?,?,?,'PLAN',NULL,?,NULL,NULL)",[artifactRefId,id,targetPath,postimageSha256]],
  ["INSERT INTO workItemDecisions VALUES (?,?,2,?,?,?)",[receipt,id,when,sourceSha256,canonicalJson(decision)]],
  ...events.map(([key,value],i)=>["INSERT INTO runEvents VALUES (?,?,?,?,?)",[key,linkedRun,i+1,when,canonicalJson(value)]] as const),
] as const;
const activeOnly = async(root:string) => {
  const repo=join(root,"active"),stateRoot=join(root,"isolated"),options={stateRoot,repositories:[repo],activeOnly:true};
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

const portable = async(repo:string,stateRoot:string)=>{
  const options={stateRoot,repositories:[repo]},target=join(repo,path,"work-request.md"),reviewPath=join(repo,path,"readiness-review.md");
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
  const db=new Database(join(stateRoot,"order.sqlite3"));
  expect(loadWorkItems(db)).toMatchObject([{id,stage:"COMPLETE",archived:true,schemaId:"change-v3"}]);
  expect(loadRunEvents(db,run)).toMatchObject([{event:{text:"Keep **this**."}},{id:oldEvent,event:{tag:"HISTORICAL_EVIDENCE",evidence:[{sha256:sha256Text(proposal)}]}}]);
  expect(readFileSync(join(stateRoot,"evidence",run,"conversion",oldEvent+".json"),"utf8")).toBe(proposal);
  expect(loadWorkItemDecisions(db,id)).toMatchObject([{sourceSha256:sha256Text(source),event:{decision:{tag:"START_RESEARCH"}}}]);
  const bytes=join(stateRoot,"evidence",linkedRun,relativePath);
  mkdirSync(join(bytes,".."),{recursive:true}); writeFileSync(bytes,content);
  for(const [sql,args] of historyRows) db.run(sql,[...args]);
  db.run("UPDATE runEvents SET eventJson=? WHERE id=?",[canonicalJson({...accepted,revisionSha256:sourceSha256}),consentEventId]); db.close();
  await expect(convertWorkItems(options)).rejects.toThrow("unproved predecessor revision");
};
test("R3-CONVERSION",async()=>{
  const root=mkdtempSync(join(tmpdir(),"order-conversion-")),repo=join(root,"repo"),stateRoot=join(root,"state"),database=join(stateRoot,"order.sqlite3");
  try{
    for(const [repo,stateRoot] of [[join(root,"active"),join(root,"isolated")],[join(root,"repo"),join(root,"state")]]){
      mkdirSync(stateRoot); expect(Bun.spawnSync(["git","init","-q",repo]).exitCode).toBe(0);
      mkdirSync(join(repo,path),{recursive:true}); writeFileSync(join(repo,"pontivus-order.toml"),'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
      for(const [file,text] of [["work-request.md",source],["readiness-review.md",review],[".order-archived","archived\n"]]) writeFileSync(join(repo,path,file),text);
      const db=new Database(join(stateRoot,"order.sqlite3"),{create:true}); db.exec("PRAGMA journal_mode=WAL"); initializeSchema(db);
      db.run("INSERT INTO workItems VALUES (?,'fixture',?,'Preserve','CREATED','COMPLETE','COMPLETE',NULL,'[]',1,?)",[id,repo,when]);
      for(const [sql,args] of initialRows) db.run(sql,[...args]);
      db.close();
    }
    await activeOnly(root);
    await portable(repo,stateRoot);
    const db=new Database(database), options={stateRoot,repositories:[repo],mode:"apply"} as const;
    db.run("UPDATE runEvents SET eventJson=? WHERE id=?",[canonicalJson(accepted),consentEventId]); db.close();
    expect((await convertWorkItems(options)).changes).toEqual([database]);
    expect((await convertWorkItems(options)).changes).toEqual([]);
    const after=new Database(database,{readonly:true});
    expect(canonicalJson(loadRunEvents(after,linkedRun).map(e=>e.event))).toBe(canonicalJson(expected));
    expect(loadWorkItemDecisions(after,id)[1].event).toEqual({...decision,revisionSha256:revised}); after.close();
    expect(readFileSync(join(stateRoot,"evidence",linkedRun,"conversion",proposalEventId+".json"),"utf8")).toBe(canonicalJson(finding));
  }finally{rmSync(root,{recursive:true,force:true})}
});
