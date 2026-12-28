import { expect, test } from "bun:test";
import { expect as pwExpect } from "@playwright/test";
import type { ArtifactRef, Run, RunEvent, WorkItem, WorkItemDecision } from "../src/core/contracts.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";
import { execFileSync } from "node:child_process";
import { repairFixture } from "./stage-readiness-repair.test.ts";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startCoordinatorScheduler, getDocumentationGitStatus, commitDocumentation, recoverInterruptedRuns, signoffPackageForWorkItem, computeSignoffPackage, listExecutionTasks } from "../src/daemon/coordinator.ts";
import { dependencyClosure, requireDurableCoordinatorOwnership, signOffWorkItem } from "../src/daemon/approval-authority.ts";
import { startStageRun, submitRunInput, submitStageDecision } from "../src/daemon/stage.ts";
import { submitReadinessRepair } from "../src/daemon/stage-settlement.ts";
import { loadCandidateReviewEvents, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions, loadArtifact } from "../src/shell/sqlite.ts";
import { artifactHasCurrentStageConformance } from "../src/core/workflow-observation.ts";
type Fixture = Awaited<ReturnType<typeof fixture>>;
type GitStatus = { headCommit: string; blockers: string[]; paths: { repositoryPath: string; workingTreeSha256: string | null }[] };
const get = async <T>(f: Fixture, path: string): Promise<T> => (await (await f.page.request.get(`${f.origin}${path}`)).json()) as T;
const advance = async (f: Fixture, stages: readonly (readonly [string, string])[]): Promise<void> => {
  const base = `/api/work-items/${f.item.id}`, options = { timeout: 15_000 }; if ((await get<WorkItem>(f, base)).stage === "IDEA") await f.page.getByRole("button", { name: "Start Research" }).click();
  for (const [stage, next] of stages) {
    await pwExpect.poll(async () => {
      const run = (await get<Run[]>(f, base+"/runs")).findLast(value=>value.stage===stage), events = run ? await get<RunEvent[]>(f, `/api/runs/${run.id}/events`) : [];
      return ["ARTIFACT_PROPOSAL_CREATED","STAGE_OUTCOME_PROPOSED","AGENT_MESSAGE_FINAL"].every(tag=>events.some(({event})=>event.tag===tag));
    },options).toBe(true);
    await pwExpect(f.page.getByText("Working draft")).toBeVisible(options); await pwExpect(f.page.getByTestId("stage-decision-accept")).toBeVisible(options);
    const current = (await get<ArtifactRef[]>(f,base+"/lifecycle-artifacts")).find(ref=>ref.role===stage && ref.authorityLayer===null); expect((await f.page.request.get(`${f.origin}/api/artifacts/${current?.id}/content`)).ok()).toBe(true);
    await f.page.getByTestId("stage-decision-accept").click(); await pwExpect.poll(async ()=>(await get<WorkItem>(f,base)).stage,options).toBe(next);
    if (next==="AWAITING_SIGNOFF") {
      await pwExpect.poll(async () => (await get<GitStatus>(f,base+"/documentation-git-status")).blockers,options).toEqual([]);
      await pwExpect.poll(async () => {
        const status=await get<GitStatus>(f,base+"/documentation-git-status"), expectedPaths=status.paths.map(p=>({repositoryPath:p.repositoryPath,sha256:p.workingTreeSha256}));
        return (await f.page.request.post(f.origin+base+"/documentation-commit",{headers:{Origin:f.origin},data:{expectedHeadCommit:status.headCommit,expectedPaths}})).ok();
      },options).toBe(true); continue;
    }
    let prior = ""; await pwExpect.poll(async () => {
      if (!(await get<ArtifactRef[]>(f,base+"/lifecycle-artifacts")).some(ref=>ref.role===next && ref.authorityLayer===null)) return false;
      const run = (await get<Run[]>(f, base+"/runs")).findLast(value=>value.stage===next); if (!run || next!=="R3") return !!run;
      const events = await get<RunEvent[]>(f,`/api/runs/${run.id}/events`), decisions = await get<WorkItemDecision[]>(f,base+"/decisions");
      const observed = JSON.stringify([run.id,events.at(-1)?.sequence,decisions.at(-1)?.sequence]), stable = observed===prior;
      prior = observed; return stable;
    },options).toBe(true); }
};
test("WF-J07 R3 and signoff Return controls use the current owner", async () => {
  const f = await fixture(); f.installReply(async (turn, context) => { const events = journeyReply(f.runtime, f.item, turn, context) as { tag: string; role?: ArtifactRef["role"]; targetPath?: string; baseSha256?: string }[]; const artifacts = await get<ArtifactRef[]>(f, `/api/work-items/${f.item.id}/lifecycle-artifacts`); return await Promise.all(events.map(async (event) => { const artifact = event.tag === "ARTIFACT_PROPOSAL_CREATED" ? artifacts.find((ref) => ref.role === event.role && ref.authorityLayer === null) : undefined; if (artifact === undefined || artifact.sha256 === event.baseSha256) return event; const lines = (await (await f.page.request.get(`${f.origin}/api/artifacts/${artifact.id}/content`)).text()).trimEnd().split("\n"); return { ...event, baseSha256: artifact.sha256, unifiedDiff: `--- a/${event.targetPath}\n+++ b/${event.targetPath}\n@@ -${lines.length} +${lines.length},2 @@\n ${lines.at(-1)}\n+Reviewed\n` }; })); });
  await advance(f, [["R1", "R2"], ["R2", "DESIGN"], ["DESIGN", "PLAN"], ["PLAN", "R3"]]);
  const firstR3 = (await get<Run[]>(f, `/api/work-items/${f.item.id}/runs`)).findLast((run) => run.stage === "R3")!;
  const firstDoc = (await get<ArtifactRef[]>(f, `/api/work-items/${f.item.id}/lifecycle-artifacts`)).find((ref) => ref.role === "R3" && ref.authorityLayer === null)!;
  const back = f.page.getByRole("button", { name: "Back to Readiness review" }); await pwExpect(back).toBeVisible({ timeout: 15_000 }); await back.click(); await pwExpect(f.page.getByTestId("review-workspace").getByRole("heading", { name: "Readiness review" })).toBeVisible(); let r3Post: { status: number; body: string } | null = null; f.page.on("response", async (response) => { if (response.request().method() === "POST" && response.url().endsWith(`/api/work-items/${f.item.id}/stage-decision`)) r3Post = { status: response.status(), body: await response.text() }; });
  await pwExpect(f.page.getByTestId("stage-decision-return")).toBeVisible(); await f.page.getByTestId("stage-decision-return").click();
  await f.page.getByRole("combobox", { name: "Return to" }).click(); await f.page.getByRole("combobox", { name: "Return to" }).press("End"); await f.page.getByRole("combobox", { name: "Return to" }).press("Enter");
  await f.page.getByRole("textbox", { name: "Reason for return" }).fill("Revise the implementation plan"); await f.page.getByTestId("stage-decision-return-confirm").click();
  try { await pwExpect.poll(async () => (await get<WorkItem>(f, `/api/work-items/${f.item.id}`)).stage).toBe("PLAN"); } catch { throw new Error(JSON.stringify({ r3Post, region: await f.page.getByTestId("stage-decision-region").textContent(), receipt: (await get<WorkItemDecision[]>(f, `/api/work-items/${f.item.id}/decisions`)).at(-1) })); }
  const firstReceipt = (await get<WorkItemDecision[]>(f, `/api/work-items/${f.item.id}/decisions`)).at(-1)!;
  expect(firstReceipt.event).toMatchObject({ owningStage: "R3", decision: { tag: "RETURN", returnTo: "PLAN" } });
  expect((await f.page.request.get(`${f.origin}/api/artifacts/${firstDoc.id}/content`)).ok()).toBe(true);
  expect((await get<RunEvent[]>(f, `/api/runs/${firstR3.id}/events`)).some(({ event }) => event.tag === "AGENT_MESSAGE_FINAL")).toBe(true);
  await advance(f, [["PLAN", "R3"], ["R3", "AWAITING_SIGNOFF"]]);
  const terminalR3 = (await get<Run[]>(f, `/api/work-items/${f.item.id}/runs`)).findLast((run) => run.stage === "R3")!;
  await pwExpect(f.page.getByTestId("review-workspace").getByRole("heading", { name: "Approval" })).toBeVisible({ timeout: 15_000 }); await pwExpect(f.page.getByTestId("stage-decision-return")).toBeVisible({ timeout: 15_000 }); await f.page.getByTestId("stage-decision-return").click();
  await f.page.getByRole("combobox", { name: "Return to" }).click(); await f.page.getByRole("combobox", { name: "Return to" }).press("End"); await f.page.getByRole("combobox", { name: "Return to" }).press("Enter");
  await f.page.getByRole("textbox", { name: "Reason for return" }).fill("Revisit readiness"); await f.page.getByTestId("stage-decision-return-confirm").click();
  await pwExpect.poll(async () => (await get<WorkItem>(f, `/api/work-items/${f.item.id}`)).stage).toBe("R3");
  const finalReceipt = (await get<WorkItemDecision[]>(f, `/api/work-items/${f.item.id}/decisions`)).at(-1)!;
  expect(terminalR3.status).toBe("COMPLETED"); expect(finalReceipt.event).toMatchObject({ owningStage: "AWAITING_SIGNOFF", decision: { tag: "RETURN", returnTo: "R3" } });
  await pwExpect.poll(async () => { const current = (await get<ArtifactRef[]>(f, `/api/work-items/${f.item.id}/lifecycle-artifacts`)).find((ref) => ref.role === "R3" && ref.authorityLayer === null); return current !== undefined && (await f.page.request.get(`${f.origin}/api/artifacts/${current.id}/content`)).ok(); }, { timeout: 15_000 }).toBe(true);
  expect((await get<RunEvent[]>(f, `/api/runs/${terminalR3.id}/events`)).some(({ event }) => event.tag === "AGENT_MESSAGE_FINAL")).toBe(true);
}, 120_000);
test("WORKBENCH-READINESS retains accepted findings across a same-artifact failed refresh", async () => {
  const f = await fixture();
  f.installReply((turn, context) => (journeyReply(f.runtime, f.item, turn, context) as { tag: string; content?: string }[]).map(event =>
    event.tag === "ARTIFACT_PROPOSAL_CREATED" && context.prompt.includes("Order lifecycle stage: R3") && event.content?.includes("## Adversarial findings\n")
      ? { ...event, content: event.content.replace("## Adversarial findings\n", "## Adversarial findings\n\n- Retained readiness finding.\n") }
      : event));
  await advance(f, [["R1", "R2"], ["R2", "DESIGN"], ["DESIGN", "PLAN"], ["PLAN", "R3"], ["R3", "AWAITING_SIGNOFF"]]);
  const artifacts = await get<ArtifactRef[]>(f, `/api/work-items/${f.item.id}/lifecycle-artifacts`);
  const r3 = artifacts.findLast(artifact => artifact.role === "R3" && artifact.authorityLayer === null)!;
  const content = await f.page.request.get(`${f.origin}/api/artifacts/${r3.id}/content`);
  expect(await content.text()).toContain("Retained readiness finding.");
  await f.page.getByRole("button", { name: "Inspect Readiness review" }).click();
  const finding = f.page.getByText("Retained readiness finding.");
  await pwExpect(finding).toBeVisible({ timeout: 12_000 }).catch(async () => {
    const [item, decisions, runs] = await Promise.all([get<WorkItem>(f, "/api/work-items/" + f.item.id), get<WorkItemDecision[]>(f, "/api/work-items/" + f.item.id + "/decisions"), get<Run[]>(f, "/api/work-items/" + f.item.id + "/runs")]), active = runs.findLast(run => run.stage === "R3"), events = active ? await get<RunEvent[]>(f, "/api/runs/" + active.id + "/events") : []; throw new Error("R3 finding not shown: " + JSON.stringify({ view: await f.page.getByTestId("review-workspace").innerText(), itemSha: item.sourceSha256, receipt: decisions.at(-1), r3: r3.id, events: events.map(x => ({ id: x.id, seq: x.sequence, event: x.event })) })); });
  let failures = 0;
  const endpoint = `**/api/artifacts/${r3.id}/content`;
  await f.page.route(endpoint, async route => { failures++; await route.abort("failed"); });
  await f.page.getByRole("button", { name: "Inspect Research" }).click();
  await f.page.getByRole("button", { name: "Inspect Readiness review" }).click();
  await pwExpect.poll(() => failures, { timeout: 8_000 }).toBeGreaterThan(0);
  await pwExpect(finding).toBeVisible();
  await f.page.unroute(endpoint);
}, 120_000);
test("R3-RP-REVIEW", async () => {
  const f=await repairFixture(false,"DESIGN"),{runtime,item}=f,db=runtime.database,id=item.id,epoch=loadWorkItemDecisions(db,id).at(-1)!;
  let run=f.run; const outputs:ArtifactRef[]=[], events=()=>loadRunEvents(db,run.id);
  for(const next of ["PLAN","PLAN","R3"] as const){
    const finding=events().find(e=>e.event.tag==="STAGE_OUTCOME_PROPOSED")!;
    if(finding.event.tag!=="STAGE_OUTCOME_PROPOSED" || finding.event.completion.stage!=="R3" || !finding.event.completion.returnTarget) throw Error("missing typed return");
    const target=finding.event.completion.returnTarget, markdown=readFileSync(join(item.repositoryRoot,target.repositoryPath),"utf8")+"\nCorrected wording.\n";
    await submitRunInput(runtime,run.id,"Correct",finding.id); await runtime.stageTurnTasks.get(run.id); while(runtime.operatorMutations.has(id)) await Bun.sleep(1);
    const {event}=await submitReadinessRepair(runtime,id,f.commandFor({run,events,target,markdown})); if(event.tag!=="READINESS_REPAIR_RECORDED") throw Error("missing receipt");
    outputs.push(loadArtifact(db,event.artifactRefId)); if(next==="R3") f.replies.override=(turn,context)=>(journeyReply(runtime,item,turn,context) as {tag:string}[]).filter(e=>e.tag!=="STAGE_OUTCOME_PROPOSED"); else f.replies.role=next;
    run=await startStageRun(runtime,id,{mode:"INTERACTIVE",expectedTerminalRunId:run.id}); await runtime.stageTurnTasks.get(run.id); while(runtime.operatorMutations.has(id)) await Bun.sleep(1);
    expect(events()[0]?.event).toMatchObject({tag:"STAGE_STARTED",humanDecisionId:epoch.id}); expect(events()[0]?.event).not.toHaveProperty("continuedFromRunId");
  }
  const runs=loadRunsForWorkItem(db,id),history=runs.flatMap(r=>loadRunEvents(db,r.id)),decisions=loadWorkItemDecisions(db,id), latest=outputs[2]!;
  expect(outputs.map(output=>artifactHasCurrentStageConformance(output,runs,history,decisions,outputs,item.sourceSha256))).toEqual([true,false,true]);
  expect(artifactHasCurrentStageConformance(latest,runs,history,decisions,outputs,"sha256:"+"0".repeat(64))).toBe(false);
  expect(runs.filter(r=>r.stage==="PLAN"||r.stage==="DESIGN")).toHaveLength(2); expect(events().some(e=>["STAGE_OUTCOME_PROPOSED","CONFORMANCE_PASSED"].includes(e.event.tag))).toBe(false);
  const base={expectedApprovalId:null,expectedSourceSha256:item.sourceSha256},proposalEventId=events().find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!.id;
  await submitStageDecision(runtime,id,{...base,expectedStage:"R3",expectedDecisionSequence:decisions.length,expectedRunId:run.id,expectedRunEventSequence:events().at(-1)!.sequence,
    decision:{tag:"ACCEPT",completion:{stage:"R3",outcome:"READY_FOR_SIGNOFF"},target:{tag:"PROPOSAL",proposalEventId}}});
  const status=await getDocumentationGitStatus(runtime,id); await commitDocumentation(runtime,id,{expectedHeadCommit:status.headCommit,expectedPaths:status.paths.map(p=>({repositoryPath:p.repositoryPath,sha256:p.workingTreeSha256}))}); expect((await signoffPackageForWorkItem(runtime,id)).taskBlock.tasks[0]?.id).toBe("uat-task");
  const returned=await submitStageDecision(runtime,id,{...base,expectedStage:"AWAITING_SIGNOFF",expectedRunId:null,expectedRunEventSequence:0,expectedDecisionSequence:decisions.length+1,decision:{tag:"RETURN",returnTo:"PLAN",reason:"Clarify rollback steps"}});
  expect(returned.event).toMatchObject({owningStage:"AWAITING_SIGNOFF",decision:{tag:"RETURN",returnTo:"PLAN",reason:"Clarify rollback steps"}});
  expect(artifactHasCurrentStageConformance(latest,runs,history,loadWorkItemDecisions(db,id),outputs,item.sourceSha256)).toBe(false);
},35_000);
test("R3-RP-APPROVAL",async()=>{
  const f=await repairFixture(false,"DESIGN",true),{runtime,item}=f,db=runtime.database; await submitRunInput(runtime,f.run.id,"Correct",f.finding.id); await runtime.stageTurnTasks.get(f.run.id); while(runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  const {event}=await submitReadinessRepair(runtime,item.id,f.commandFor()); if(event.tag!=="READINESS_REPAIR_RECORDED") throw Error("missing DESIGN repair");
  f.replies.override=(turn,context)=>journeyReply(runtime,item,turn,context); const run=await startStageRun(runtime,item.id,{mode:"INTERACTIVE",expectedTerminalRunId:f.run.id});
  await runtime.stageTurnTasks.get(run.id); while(runtime.operatorMutations.has(item.id)) await Bun.sleep(1); await pendingApproval({f,run}); requireDurableCoordinatorOwnership(runtime);
  const before=loadWorkItemDecisions(db,item.id),pending=await f.page.request.get(f.origin+"/api/work-items/"+item.id+"/signoff-package"); expect(pending.status()).toBe(409); expect(await pending.text()).toContain("Accepted Readiness publication is pending");
  await expect(signOffWorkItem(runtime,item.id,item.sourceSha256,"operator")).rejects.toThrow("pending"); expect(loadWorkItem(db,item.id).stage).toBe("AWAITING_SIGNOFF"); expect(loadWorkItemDecisions(db,item.id)).toEqual(before);
  const drift="scripts/additional.sh", git=["-C",item.repositoryRoot,"-c","core.hooksPath=/dev/null"]; writeFileSync(join(item.repositoryRoot,drift),"exit 1\n");
  execFileSync("git",[...git,"add",drift]); execFileSync("git",[...git,"commit","-qm","Additional verification","--",drift]);
  await recoverInterruptedRuns(runtime); expect(loadRunEvents(db,run.id).find(e=>e.event.tag==="ARTIFACT_PROPOSAL_DISPOSITIONED")?.event).toMatchObject({tag:"ARTIFACT_PROPOSAL_DISPOSITIONED",disposition:"ADOPTED"});
  const status=await getDocumentationGitStatus(runtime,item.id); await commitDocumentation(runtime,item.id,{expectedHeadCommit:status.headCommit,expectedPaths:status.paths.map(p=>({repositoryPath:p.repositoryPath,sha256:p.workingTreeSha256}))});
  await expect(signoffPackageForWorkItem(runtime,item.id)).rejects.toThrow("scripts/additional.sh"); await expect(signOffWorkItem(runtime,item.id,item.sourceSha256,"operator")).rejects.toThrow("scripts/additional.sh");
  execFileSync("git",[...git,"rm","-q",drift]); execFileSync("git",[...git,"commit","-qm","Restore reviewed materials"]);
  const pkg=await computeSignoffPackage(runtime,item.id); expect(pkg.conformedClosure.find(ref=>ref.role==="DESIGN")?.id).toBe(event.artifactRefId);
  for (const ref of [pkg.plan.repositoryPath,pkg.r3.repositoryPath,item.sourcePath]) { const path=join(item.repositoryRoot,ref), bytes=readFileSync(path); writeFileSync(path,Buffer.concat([bytes,Buffer.from("\nchanged")]));
    await expect(signOffWorkItem(runtime,item.id,pkg.packageHash,"operator")).rejects.toThrow(); writeFileSync(path,bytes);
  }
  expect(loadWorkItemDecisions(db,item.id)).toEqual(before); const signed=await signOffWorkItem(runtime,item.id,pkg.packageHash,"operator");
  expect(dependencyClosure(runtime,signed.r3ArtifactRefId)).toContain(signed.planArtifactRefId); expect(loadArtifact(db,signed.planArtifactRefId)).toMatchObject({role:"PLAN",sha256:pkg.conformedPlan.sha256,gitCommit:pkg.baselineCommit});
  expect(dependencyClosure(runtime,signed.r3ArtifactRefId).map(id=>loadArtifact(db,id))).toContainEqual(expect.objectContaining({role:"DESIGN",sha256:event.postimageSha256,gitCommit:pkg.baselineCommit}));
  expect(loadWorkItem(db,item.id).stage).toBe("EXECUTION"); const tasks=await listExecutionTasks(runtime,item.id); expect(tasks).toMatchObject([{approvalId:signed.id,planTaskId:"uat-task",state:"TODO"}]); await expect(signOffWorkItem(runtime,item.id,pkg.packageHash,"operator")).rejects.toThrow();
  await startCoordinatorScheduler(runtime); await pwExpect.poll(()=>loadWorkItem(db,item.id).stage,{timeout:30_000}).toBe("COMPLETE");
  expect(loadCandidateReviewEvents(db,signed.id).map(e=>e.event.tag)).toEqual(expect.arrayContaining(["OPENED","VERIFIED"]));
  expect(await listExecutionTasks(runtime,item.id)).toMatchObject([{id:tasks[0]!.id,approvalId:signed.id,planTaskId:"uat-task",state:"CANDIDATE_DONE"}]);
},35_000);
