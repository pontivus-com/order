import { expect, test } from "bun:test";
import { canonicalJson } from "../src/core/canonical.ts";
import { readLifecycleRevision, selectedLifecycleRevision } from "../src/shell/lifecycle-revisions.ts";
import { submitRunInput } from "../src/daemon/stage.ts";
import { readinessReply } from "./external-opencode-api.ts";
import { repairFixture } from "./stage-readiness-repair.test.ts";

type Fixture = Awaited<ReturnType<typeof repairFixture>>;

type Mode="complete" | "missing" | "invalid" | "drift" | "header";
const response=(f:Fixture,mode:Mode,id:string,turn:number)=>{
  const draft=f.events().findLast(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!.event;
  if(draft.tag!=="ARTIFACT_PROPOSAL_CREATED" || !draft.assessment) throw Error("Missing draft");
  const db=f.runtime.database, prior=readLifecycleRevision(db,draft.assessment.reviewRevisionId);
  const review=JSON.parse(canonicalJson(prior.content)), passage="Create uat-output.txt containing ready";
  const edits=draft.assessment.edits.map(edit=>{
    const original=readLifecycleRevision(db,edit.baseArtifactRefId), post=readLifecycleRevision(db,edit.postimageArtifactRefId);
    const base={owner:edit.owner,artifactRefId:original.ref.id,baseSha256:original.ref.sha256};
    if(edit.owner==="PLAN") review.body.findings[1].evidence={kind:"TEXT",locations:[{...base,start:0,end:passage.length,
      path:[{field:"body"},{field:"taskBlock"},{field:"tasks"},{taskId:"uat-task"},{field:"objective"}]}]};
    return {...base,content:canonicalJson(post.content).replace(passage,"Write the approved output")};
  });
  const selected=turn<3 && (mode==="missing"||mode==="invalid") ? edits.slice(0,1) : edits;
  const proposal={tag:draft.tag,rationale:draft.rationale,content:canonicalJson(review),
    assessment:{result:"FINDINGS",edits:selected},scopeEvidence:{deviations:[{owner:"PLAN",passage}]}};
  const valid=readinessReply(id,[proposal,{tag:"AGENT_MESSAGE_FINAL",text:"Updated.",evidence:[]}]);
  if(turn===1){
    if(mode!=="complete" && mode!=="header")return "["+valid;
    const marker="\n@@"+id.slice(4,36)+" ";
    return valid.slice(0,valid.indexOf(marker+"PLAN\n"))+marker+"END";
  }
  if(turn===3 && mode==="invalid")return "[";
  if(mode==="header")return valid.replace('"passage":"Create ', '"passage":"');
  return mode==="drift"?valid.replace("Description 1.","Changed."):valid;
};

const sequence = async (f: Fixture, mode: Mode) => {
  const omitPlan=mode==="complete" || mode==="header";
  const transport=globalThis.fetch, ids:string[]=[], profiles:unknown[]=[];
  globalThis.fetch=Object.assign(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const req=new Request(input instanceof Request?input.clone():input,init), path=new URL(req.url).pathname;
    if(req.method==="POST" && path.endsWith("/prompt")){
      const request=await req.json(); ids.push(request.id);
      if(ids.length===2)expect(request.text).toContain(omitPlan?"Repair missing declared document":"Repair invalid event JSON or duplicate key");
      profiles.push((await (await transport(req.url.replace("/prompt",""))).json()).data.permissions);
    }
    if(!path.endsWith("/context")) return transport(input,init);
    const id=ids.at(-1)!, text=response(f,mode,id,ids.length);
    return Response.json({data:[{type:"user",id},{type:"assistant",id:"reply-"+ids.length,
      model:{providerID:"fixture",id:"old-model"},content:[{type:"text",text}]}]});
  },{preconnect:transport.preconnect});
  try { await submitRunInput(f.runtime,f.run.id,"Review both edits",null); await f.runtime.stageTurnTasks.get(f.run.id); }
  finally { globalThis.fetch=transport; }
  return {ids,profiles};
};

test("R3-REPAIR-SEQUENCE", async () => {
  for(const mode of ["drift","header"] as const){
  const drift=await repairFixture(), start=drift.events().length;
  expect((await sequence(drift,mode)).ids).toHaveLength(2);
  expect(drift.events().slice(start).map(e=>e.event.tag)).toContain("PROVIDER_FAILED");
  expect(drift.events().slice(start).map(e=>e.event.tag)).not.toContain("ARTIFACT_PROPOSAL_CREATED");
  }
  const f=await repairFixture(), deny=[{action:"*",resource:"*",effect:"deny"}];
  const heads=()=>(["DESIGN","PLAN"] as const).map(role=>selectedLifecycleRevision(f.runtime.database,f.item.id,role)), original=heads();
  for(const mode of ["complete","missing","invalid"] as const){
    const before=f.events().length, {ids,profiles}=await sequence(f,mode);
    expect(ids).toHaveLength(mode==="complete"?2:3);
    expect(new Set(ids).size).toBe(ids.length);
    expect(profiles[0]).not.toEqual(deny);
    for(const profile of profiles.slice(1)) expect(profile).toEqual(deny);
    const events=f.events().slice(before).map(e=>e.event);
    const evidence=events.flatMap(e=>e.tag==="PROVIDER_DIAGNOSTICS_RECORDED"?e.evidence.map(r=>r.relativePath):[]);
    expect(evidence.filter(p=>p.endsWith("/prepared.json"))).toEqual(ids.map(id=>"provider/"+id+"/prepared.json"));
    expect(evidence.includes("provider/"+ids[0]+"/material-rejection.json")).toBe(mode!=="complete");
    const proposals=events.flatMap(e=>e.tag==="ARTIFACT_PROPOSAL_CREATED"?[e.assessment?.edits.map(edit=>edit.owner)]:[]);
    expect(proposals).toEqual(mode==="invalid"?[]:[["DESIGN","PLAN"]]);
    expect(events.some(e=>e.tag==="PROVIDER_FAILED")).toBe(mode==="invalid");
    expect(heads()).toEqual(original);
  }
}, 100_000);
