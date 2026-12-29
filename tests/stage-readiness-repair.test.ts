import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalJson, isProviderTurnTrigger } from "../src/core/canonical.ts";
import type { AdmittedArtifactProposalTuple, ArtifactProposalCreatedContent, ReadinessRepairCommand } from "../src/core/contracts.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { withRepositoryMutation } from "../src/daemon/runtime.ts";
import { submitRunInput, submitStageDecision } from "../src/daemon/stage.ts";
import { submitReadinessRepair } from "../src/daemon/stage-settlement.ts";
import { loadRunEvents, loadRunsForWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";

export const reachReadiness = async (f: Awaited<ReturnType<typeof fixture>>, browser = false, verificationGlob = false) => {
  const {runtime, item, page} = f, db = runtime.database;
  await page.goto("about:blank");
  if (verificationGlob) {
    const path = join(item.repositoryRoot,"pontivus-order.toml");
    writeFileSync(path,readFileSync(path,"utf8").replace('materialRefs = ["scripts/check-output.sh"]','materialRefs = ["scripts/*.sh"]'));
    execFileSync("git",["-C",item.repositoryRoot,"-c","core.hooksPath=/dev/null","commit","-qm","Glob verification materials","--","pontivus-order.toml"]);
  }
  const base = {expectedSourceSha256:item.sourceSha256,expectedApprovalId:null};
  await submitStageDecision(runtime,item.id,{...base,expectedStage:"IDEA",expectedDecisionSequence:0,
    expectedRunId:null,expectedRunEventSequence:0,decision:{tag:"START_RESEARCH"}});
  for (const stage of ["R1","R2","DESIGN","PLAN"] as const) {
    const run = loadRunsForWorkItem(db,item.id).findLast(r=>r.stage===stage)!;
    await runtime.stageTurnTasks.get(run.id); while (runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
    const events = loadRunEvents(db,run.id), proposal = events.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!;
    await submitStageDecision(runtime,item.id,{...base,expectedStage:stage,expectedRunId:run.id,
      expectedRunEventSequence:events.at(-1)!.sequence,expectedDecisionSequence:loadWorkItemDecisions(db,item.id).length,
      decision:{tag:"ACCEPT",target:{tag:"PROPOSAL",proposalEventId:proposal.id},
        completion:stage==="R1"?{stage,outcome:"CONFIRMED"}:{stage,outcome:"ACCEPTED"}}});
  }
  const run = loadRunsForWorkItem(db,item.id).findLast(member => member.stage === "R3")!;
  await runtime.stageTurnTasks.get(run.id); while (runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  if (browser) await page.goto(f.origin+"/?workItem="+item.id);
  return run;
};

export const repairFixture = async (count = 4, verificationGlob = false) => {
  const f = await fixture(), { runtime, item } = f, replies = { count, explain: false };
  f.installReply((turn, context) => {
    if (!context.prompt.includes("Order lifecycle stage: R3")) return journeyReply(runtime,item,turn,context);
    const final = { tag: "AGENT_MESSAGE_FINAL", text: "**Review** the `draft`.", evidence: [] }; if (replies.explain) return [final];
    const [base] = journeyReply(runtime,item,turn,context) as [ArtifactProposalCreatedContent];
    const supersedesProposalEventId = JSON.parse(context.prompt.match(/Current linked draft head event id: (null|"event_[^"]+")/)![1]!);
    if (!replies.count) return [{ ...base, supersedesProposalEventId }, final];
    const { editBases } = JSON.parse(context.prompt.match(/^- (\{.*"editBases":.*\})$/m)![1]!) as AdmittedArtifactProposalTuple;
    const edits = ["DESIGN","PLAN"].map(owner=>editBases!.find(ref=>ref.owner===owner)!).map(edit=>({
      ...edit, content: readFileSync(join(item.repositoryRoot,edit.targetPath),"utf8") + "\nCorrections for " + replies.count + " findings.\n" }));
    const findings = Array.from({length:replies.count}, (_,i) => "### Issue "+(i+1)+"\n\nDescription "+(i+1)+".").join("\n\n");
    const content = base.content.replace("Ready for sign-off.","Corrections required.").replace("No current findings. You can continue the conversation.", findings);
    return [{ ...base, content, assessment:{result:"FINDINGS", edits}, supersedesProposalEventId }, final];
  });
  const run = await reachReadiness(f,false,verificationGlob), events = () => loadRunEvents(runtime.database, run.id);
  const commandFor = (proposal=events().findLast(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!):ReadinessRepairCommand => {
    return { expectedStage:"R3",expectedRunId:run.id,expectedRunEventSequence:events().at(-1)!.sequence,
      expectedDecisionSequence:loadWorkItemDecisions(runtime.database,item.id).length, expectedSourceSha256:item.sourceSha256,
      proposalEventId:proposal.id,revisionSha256:sha256Text(canonicalJson(proposal.event)) };
  };
  const paths = ["solution-design","implementation-plan"].map(name=>join(item.repositoryRoot,"docs/order/work-items",item.id,name+".md"));
  const targets = paths.map(path=>({path,original:readFileSync(path,"utf8")}));
  return { ...f, commandFor, run, targets, events, replies };
};

test("R3-RP-PROPOSAL", async () => {
  const f = await repairFixture(5), { runtime, run, events, item } = f;
  const first = f.commandFor();
  for (const [message,count] of [["Add one",6],["Remove two",4]] as const) {
    const prior = f.commandFor(); f.replies.count=count;
    await submitRunInput(runtime,run.id,message,null); await runtime.stageTurnTasks.get(run.id);
    while(runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
    const revised = events().findLast(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!.event;
    if(revised.tag!=="ARTIFACT_PROPOSAL_CREATED") throw Error("missing revision");
    expect(revised.supersedesProposalEventId).toBe(prior.proposalEventId);
    expect(revised.content.match(/Description \d+\./g)).toHaveLength(count);
    expect(revised.assessment?.edits.map(e=>e.content)).toEqual(f.targets.map(t=>t.original+"\nCorrections for "+count+" findings.\n"));
  }
  const head=f.commandFor(); f.replies.explain=true;
  await submitRunInput(runtime,run.id,"Explain",null); await runtime.stageTurnTasks.get(run.id);
  while(runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  expect(f.commandFor().proposalEventId).toBe(head.proposalEventId);
  await expect(submitReadinessRepair(runtime,item.id,{...f.commandFor(),proposalEventId:first.proposalEventId,revisionSha256:first.revisionSha256})).rejects.toThrow();
  for(const {path,original} of f.targets) expect(readFileSync(path,"utf8")).toBe(original);
}, 35_000);

test("R3-RP-CONSENT", async () => {
  const f = await repairFixture(), {runtime,item,run,events}=f, command=f.commandFor(), before=events();
  await expect(submitRunInput(runtime,run.id,"Correct",command.proposalEventId)).rejects.toThrow();
  for (const invalid of [{expectedRunEventSequence:1},{expectedDecisionSequence:0},{revisionSha256:sha256Text("stale")}])
    await expect(submitReadinessRepair(runtime,item.id,{...command,...invalid})).rejects.toThrow();
  const proposal=before.find(e=>e.id===command.proposalEventId)!.event;
  if(proposal.tag!=="ARTIFACT_PROPOSAL_CREATED" || proposal.assessment?.edits.length!==2) throw Error("expected two targets");
  for(const edit of proposal.assessment.edits) await withRepositoryMutation(runtime,item.repositoryRoot,[edit.targetPath],async()=>
    expect(submitReadinessRepair(runtime,item.id,command)).rejects.toThrow());
  expect(events()).toEqual(before);
  for(const {path,original} of f.targets) expect(readFileSync(path,"utf8")).toBe(original);
  f.replies.count=0;
  const receipt=await submitReadinessRepair(runtime,item.id,command), after=events(), consent=after[before.length]!;
  expect(consent.event).toEqual({tag:"READINESS_FINDINGS_ACCEPTED",proposalEventId:command.proposalEventId,revisionSha256:command.revisionSha256,
    expectedRunEventSequence:command.expectedRunEventSequence,expectedDecisionSequence:command.expectedDecisionSequence,expectedSourceSha256:item.sourceSha256});
  expect(after[before.length+1]?.event).toMatchObject({tag:"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",proposalEventId:command.proposalEventId,consentEventId:consent.id,stageDecisionEventId:null});
  expect(receipt.event).toMatchObject({tag:"READINESS_REPAIR_RECORDED",consentEventId:consent.id,revisionSha256:command.revisionSha256});
  expect(after.slice(before.length).filter(e=>isProviderTurnTrigger(run,e,after)||e.event.tag==="HUMAN_INPUT_RECEIVED")).toEqual([]);
}, 30_000);
