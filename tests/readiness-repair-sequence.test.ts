import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { submitRunInput } from "../src/daemon/stage.ts";
import { readinessReply } from "./external-opencode-api.ts";
import { repairFixture } from "./stage-readiness-repair.test.ts";

type Fixture = Awaited<ReturnType<typeof repairFixture>>;

const sequence = async (f: Fixture, mode: "complete" | "missing" | "invalid") => {
  const draft=f.events().findLast(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!.event;
  if(draft.tag!=="ARTIFACT_PROPOSAL_CREATED" || !draft.assessment) throw Error("Missing draft");
  const edits=draft.assessment.edits, transport=globalThis.fetch, ids:string[]=[], profiles:unknown[]=[];
  globalThis.fetch=Object.assign(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const req=new Request(input instanceof Request?input.clone():input,init), path=new URL(req.url).pathname;
    if(req.method==="POST" && path.endsWith("/prompt")){
      ids.push((await req.json()).id);
      profiles.push((await (await transport(req.url.replace("/prompt",""))).json()).data.permissions);
    }
    if(!path.endsWith("/context")) return transport(input,init);
    const id=ids.at(-1)!, selected=ids.length===2 && mode!=="complete" ? edits.slice(0,1) : edits;
    const proposal={...draft,assessment:{result:"FINDINGS",edits:selected},scopeEvidence:{deviations:[{owner:"PLAN",start:0,end:1}]}};
    const text=ids.length===1 || (ids.length===3 && mode==="invalid") ? "[" :
      readinessReply(id,[proposal,{tag:"AGENT_MESSAGE_FINAL",text:"Updated.",evidence:[]}]);
    return Response.json({data:[{type:"user",id},{type:"assistant",id:"reply-"+ids.length,
      model:{providerID:"fixture",id:"old-model"},content:[{type:"text",text}]}]});
  },{preconnect:transport.preconnect});
  try { await submitRunInput(f.runtime,f.run.id,"Review both edits",null); await f.runtime.stageTurnTasks.get(f.run.id); }
  finally { globalThis.fetch=transport; }
  return {ids,profiles};
};

test("R3-REPAIR-SEQUENCE", async () => {
  const f=await repairFixture(), deny=[{action:"*",resource:"*",effect:"deny"}];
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
    for(const {path,original} of f.targets) expect(readFileSync(path,"utf8")).toBe(original);
  }
}, 55_000);
