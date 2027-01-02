import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { recoverInterruptedRuns } from "../src/daemon/coordinator.ts";
import { loadRunEvents, loadRunsForWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { selectedLifecycleRevision } from "../src/shell/lifecycle-revisions.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";
import { reachReadiness } from "./stage-readiness-repair.test.ts";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";

const reviewed=async()=>{
  const f=await pendingApproval(), db=f.runtime.database, id=f.item.id;
  const run=loadRunsForWorkItem(db,id).findLast(r=>r.stage==="R3")!;
  const selected=()=>selectedLifecycleRevision(db,id,"R3")!;
  const events=()=>loadRunEvents(db,run.id), decisions=()=>loadWorkItemDecisions(db,id);
  const revision=selected(), history=events(), receipts=decisions();
  expect(revision.content.body).toMatchObject({findings:[]});
  expect(history.filter(e=>e.event.tag==="ARTIFACT_PROPOSAL_DISPOSITIONED").map(e=>e.event))
    .toMatchObject([{disposition:"ADOPTED",adoptedArtifactRefId:revision.ref.id}]);
  return {...f,selected,events,decisions,revision,history,receipts,base:f.origin+"/api/work-items/"+id};
};
const unchanged=(f:Awaited<ReturnType<typeof reviewed>>)=>{
  expect(f.events()).toEqual(f.history);
  expect(f.decisions()).toEqual(f.receipts);
  expect(f.selected()).toEqual(f.revision);
};

test("AP-SIM-PUBLICATION-READ", async () => {
  const f=await reviewed();
  const [current,wrong]=await Promise.all(["","/artifacts?expectedPackageHash=sha256:"+"0".repeat(64)]
    .map(suffix=>f.page.request.get(f.base+"/signoff-package"+suffix)));
  expect(current.ok()).toBe(true);
  expect(wrong.status()).toBe(409);
  expect(await wrong.json()).toMatchObject({code:"CURRENT_STATE_CONFLICT"});
  unchanged(f);
},45000);

test("AP-SIM-PUBLICATION-RECOVERY", async () => {
  const f=await reviewed();
  await recoverInterruptedRuns(f.runtime);
  await recoverInterruptedRuns(f.runtime);
  unchanged(f);
  expect((await f.page.request.get(f.base+"/signoff-package")).ok()).toBe(true);
  expect(existsSync(join(f.item.repositoryRoot,"docs/order/work-items"))).toBe(false);
},45000);

test("AP-SIM-PUBLICATION-CONFLICT", async () => {
  const f=await reviewed(), url=f.origin+"/api/artifacts/"+f.revision.ref.id+"/content";
  const conflict=await f.page.request.put(url,{headers:{Origin:f.origin},data:{
    expectedBaseRevisionId:f.revision.ref.id,content:{...f.revision.content,body:{findings:[],checks:[]}},
  }});
  expect(conflict.status()).toBe(409);
  expect(await (await f.page.request.get(url)).json()).toEqual(f.revision.content);
  unchanged(f);
},45000);

test("AP-SIM-PUBLICATION-STAGING", async () => {
  const f=await fixture(), {runtime,item}=f;
  f.installReply((turn,context)=>journeyReply(runtime,item,turn,context));
  const run=await reachReadiness(f), events=loadRunEvents(runtime.database,run.id);
  const proposal=events.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!.event;
  if(proposal.tag!=="ARTIFACT_PROPOSAL_CREATED"||proposal.target.kind!=="LIFECYCLE") throw Error("Missing proposed revision");
  const selected=()=>selectedLifecycleRevision(runtime.database,item.id,"R3");
  expect(selected()).toBeNull();
  const base=f.origin+"/api/work-items/"+item.id;
  const response=await f.page.request.get(base+"/signoff-package");
  expect(response.status()).toBe(409);
  expect(selected()).toBeNull();
  expect(loadRunEvents(runtime.database,run.id)).toEqual(events);
  await pendingApproval({f,run});
  expect(selected()?.ref.id).toBe(proposal.target.candidateRevisionId);
  expect((await f.page.request.get(base+"/signoff-package")).ok()).toBe(true);
},55000);

test("AP-SIM-PUBLICATION-UNKNOWN", async () => {
  const f=await reviewed(), root=join(f.item.repositoryRoot,"docs/order/work-items",f.item.id);
  const path=join(root,"readiness-review.md");
  mkdirSync(root,{recursive:true});
  writeFileSync(path,"Foreign, incompatible publication custody.\n");
  const response=await f.page.request.get(f.base+"/signoff-package");
  expect(response.ok()).toBe(true);
  expect(readFileSync(path,"utf8")).toBe("Foreign, incompatible publication custody.\n");
  unchanged(f);
},45000);
