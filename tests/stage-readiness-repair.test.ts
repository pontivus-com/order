import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isProviderTurnTrigger } from "../src/core/canonical.ts";
import type { ReadinessRepairCommand, ReadinessReturnTarget } from "../src/core/contracts.ts";
import { admittedReadinessRepairProposal } from "../src/core/stage-admission.ts";
import { currentLifecycleArtifacts } from "../src/daemon/authority.ts";
import { rejectArtifactProposal } from "../src/daemon/proposal-publication.ts";
import { withRepositoryMutation } from "../src/daemon/runtime.ts";
import { submitRunInput, submitStageDecision } from "../src/daemon/stage.ts";
import { submitReadinessRepair } from "../src/daemon/stage-settlement.ts";
import { loadRunEvents, loadRunsForWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";

const rationale = "  Preserve café\n  and its spacing.  \n";
const final = { tag: "AGENT_MESSAGE_FINAL", text: "Review the wording.", evidence: [] };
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

type Owner = ReadinessReturnTarget["role"];
const outcomes = { R1: "RETURN_TO_RESEARCH", R2: "RETURN_TO_REQUIREMENTS", DESIGN: "RETURN_TO_DESIGN", PLAN: "RETURN_TO_PLAN" };
export const repairFixture = async (browser = false, owner: Owner = "PLAN", verificationGlob = false) => {
  const f = await fixture(), { runtime, item } = f, prompts: string[] = [];
  const replies: { override?: Parameters<typeof f.installReply>[0]; role: Owner; markdown?: string } = {role:owner};
  let target!: ReadinessReturnTarget, original = "", markdown = "";
  f.installReply(async (turn, context) => {
    if (replies.override) return replies.override(turn, context);
    if (!context.prompt.includes("Order lifecycle stage: R3")) return journeyReply(runtime, item, turn, context);
    prompts.push(context.prompt);
    const role = replies.role, artifact = turn===1 ? (await currentLifecycleArtifacts(runtime, item.id)).find(ref => ref.role === role)! : {...target,id:target.artifactRefId};
    original = readFileSync(join(item.repositoryRoot, artifact.repositoryPath), "utf8");
    markdown = replies.markdown ?? original + "\nCorrected wording.\n";
    target = { role, owner:role, findingId: "F-1", artifactRefId: artifact.id, repositoryPath: artifact.repositoryPath, sha256: artifact.sha256 };
    if (turn === 1) return [{ tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R3", outcome: outcomes[role], returnTarget: target } }, final];
    if (!context.prompt.includes(`- {"authorityLayer":null,"baseSha256":"${artifact.sha256}","role":"${role}","targetPath":"${artifact.repositoryPath}"}`)) return [final];
    const head = context.prompt.match(/Current linked draft head event id: (null|"event_[^"]+")/)![1]!;
    return [{ tag: "ARTIFACT_PROPOSAL_CREATED", role, authorityLayer: null, baseSha256: artifact.sha256,
      targetPath: artifact.repositoryPath, content: markdown, rationale: "Typo", supersedesProposalEventId: JSON.parse(head) }, final];
  });
  const run = await reachReadiness(f,browser,verificationGlob), events = () => loadRunEvents(runtime.database, run.id);
  const commandFor = (input = {run,events,target,markdown}):ReadinessRepairCommand => ({
    expectedStage:"R3",expectedRunId:input.run.id,expectedRunEventSequence:input.events().at(-1)!.sequence,
    expectedDecisionSequence:loadWorkItemDecisions(runtime.database,item.id).length,expectedSourceSha256:item.sourceSha256,
    target:input.target,justification:rationale,markdown:input.markdown,proposalEventId:input.events().findLast(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!.id });
  return { ...f, commandFor, run, target, original, markdown, events, prompts, replies, finding: events().find(e => e.event.tag === "STAGE_OUTCOME_PROPOSED")! };
};

test("R3-RP-PROPOSAL", async () => {
  const f = await repairFixture(false,"R2"), { runtime, run, events, finding, item } = f, text = "Please correct the requirements.";
  await expect(submitRunInput(runtime, run.id, text, "event_00000000-0000-4000-8000-000000000099")).rejects.toThrow();
  await submitRunInput(runtime, run.id, text, null); await runtime.stageTurnTasks.get(run.id); while (runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  expect(events().some(e => e.event.tag === "ARTIFACT_PROPOSAL_CREATED")).toBe(false);
  expect(readFileSync(join(item.repositoryRoot, f.target.repositoryPath), "utf8")).toBe(f.original);
  await submitRunInput(runtime, run.id, text, finding.id); await runtime.stageTurnTasks.get(run.id); while (runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  const first = events().find(e => e.event.tag === "ARTIFACT_PROPOSAL_CREATED")!;
  expect(first.event).toMatchObject({ role: "R2", authorityLayer: null, targetPath: f.target.repositoryPath,
    baseSha256: f.target.sha256, content: f.original + "\nCorrected wording.\n", supersedesProposalEventId: null });
  f.replies.markdown = f.original.replace("| REFERENCE | FR-01 |","| INVALID | FR-01 |");
  await submitRunInput(runtime, run.id, "Revise again", finding.id); await runtime.stageTurnTasks.get(run.id); while (runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  const revised = events().findLast(e => e.event.tag === "ARTIFACT_PROPOSAL_CREATED")!;
  expect(revised.event).toMatchObject({ supersedesProposalEventId: first.id, content:f.replies.markdown });
  expect(() => rejectArtifactProposal(runtime, first.id)).toThrow();
  expect(admittedReadinessRepairProposal(item.id, run, events())?.proposalEventId).toBe(revised.id);
  const before = events(); await expect(submitReadinessRepair(runtime,item.id,f.commandFor())).rejects.toThrow(/disposition/);
  expect(events()).toEqual(before); expect(readFileSync(join(item.repositoryRoot,f.target.repositoryPath),"utf8")).toBe(f.original);
  expect(rejectArtifactProposal(runtime, revised.id).event).toMatchObject({ disposition: "REJECTED", proposalEventId: revised.id });
  expect(admittedReadinessRepairProposal(item.id, run, events())).toBeNull();
  await submitRunInput(runtime, run.id, "Explain", null); await runtime.stageTurnTasks.get(run.id); while (runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  for (const fact of [first.id,revised.id,"REJECTED"]) expect(f.prompts.at(-1)).toContain(fact);
}, 20_000);

test("R3-RP-CONSENT", async () => {
  const f = await repairFixture(), { runtime, item, run, events, finding, target } = f; f.replies.markdown = f.original.split("```order-tasks")[0]!;
  await submitRunInput(runtime, run.id, "Correct", finding.id); await runtime.stageTurnTasks.get(run.id); while (runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  const first = f.commandFor(), previous = events(); expect(first.markdown).toBe(f.replies.markdown);
  await expect(submitReadinessRepair(runtime,item.id,first)).rejects.toThrow(/order-tasks/);
  expect(events()).toEqual(previous); delete f.replies.markdown; rejectArtifactProposal(runtime, first.proposalEventId);
  await submitRunInput(runtime, run.id, "Please revise", finding.id); await runtime.stageTurnTasks.get(run.id); while (runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  const command = f.commandFor(), before = events(), turns = f.prompts.length;
  expect(command.proposalEventId).not.toBe(first.proposalEventId);
  await expect(submitRunInput(runtime, run.id, rationale, command.proposalEventId)).rejects.toThrow();
  for (const invalid of [{ expectedRunEventSequence: first.expectedRunEventSequence }, { proposalEventId: finding.id }, { markdown: "other" }, { target: { ...target, owner: "R3" as const } }])
    await expect(submitReadinessRepair(runtime, item.id, { ...command, ...invalid })).rejects.toThrow();
  await withRepositoryMutation(runtime, item.repositoryRoot, [target.repositoryPath], async () =>
    expect(submitReadinessRepair(runtime, item.id, command)).rejects.toThrow());
  expect(events()).toEqual(before);
  expect(before.filter(e => ["ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", "STAGE_SAVE_REQUESTED"].includes(e.event.tag))).toEqual([]);
  expect(loadWorkItemDecisions(runtime.database, item.id).some(d => d.event.tag === "READINESS_REPAIR_RECORDED")).toBe(false);
  expect(readFileSync(join(item.repositoryRoot, target.repositoryPath), "utf8")).toBe(f.original);
  const receipt = await submitReadinessRepair(runtime, item.id, command), after = events(), consent = after[before.length]!;
  expect(consent.event).toEqual({ tag: "HUMAN_INPUT_RECEIVED", requestEventId: command.proposalEventId, text: rationale });
  expect(after[before.length + 1]?.event).toMatchObject({ tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: command.proposalEventId, stageDecisionEventId: null });
  expect(receipt.event).toMatchObject({ tag: "READINESS_REPAIR_RECORDED", consentEventId: consent.id, justification: rationale });
  expect(after.slice(before.length).filter(e => isProviderTurnTrigger(run, e, after) || e.event.tag === "STAGE_SAVE_REQUESTED")).toEqual([]);
  expect(f.prompts).toHaveLength(turns);
}, 20_000);
