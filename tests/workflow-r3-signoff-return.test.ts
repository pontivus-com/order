import { expect, spyOn, test } from "bun:test";
import { expect as pwExpect } from "@playwright/test";
import type { ProviderProposal, ArtifactRef, Run, RunEvent, WorkItem, WorkItemDecision } from "../src/core/contracts.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";
import { selectedLifecycleRevision } from "../src/shell/lifecycle-revisions.ts";
import { execFileSync } from "node:child_process";
import { repairFixture } from "./stage-readiness-repair.test.ts";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startCoordinatorScheduler, recoverInterruptedRuns, signoffPackageForWorkItem, computeSignoffPackage, listExecutionTasks } from "../src/daemon/coordinator.ts";
import { dependencyClosure, requireDurableCoordinatorOwnership, signOffWorkItem } from "../src/daemon/approval-authority.ts";
import { startStageRun, submitRunInput } from "../src/daemon/stage.ts";
import { submitReadinessRepair } from "../src/daemon/stage-settlement.ts";
import { loadCandidateReviewEvents, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions, loadArtifact } from "../src/shell/sqlite.ts";
type Fixture = Awaited<ReturnType<typeof fixture>>;
const get = async <T>(f: Fixture, path: string): Promise<T> => (await (await f.page.request.get(`${f.origin}${path}`)).json()) as T;
const advance = async (f: Fixture, stages: readonly (readonly [string, string])[]): Promise<void> => {
  const base = `/api/work-items/${f.item.id}`, options = { timeout: 15_000 }; if ((await get<WorkItem>(f, base)).stage === "IDEA") await f.page.getByRole("button", { name: "Start Research" }).click();
  for (const [stage, next] of stages) {
    await pwExpect.poll(async () => {
      const run = (await get<Run[]>(f, base+"/runs")).findLast(value=>value.stage===stage), events = run ? await get<RunEvent[]>(f, `/api/runs/${run.id}/events`) : [];
      return ["ARTIFACT_PROPOSAL_CREATED", ...(stage === "R3" ? [] : ["STAGE_OUTCOME_PROPOSED"]), "AGENT_MESSAGE_FINAL"].every(tag=>events.some(({event})=>event.tag===tag));
    },options).toBe(true);
    await pwExpect(stage === "R3" ? f.page.getByTestId("readiness-findings") : f.page.getByText("Working draft")).toBeVisible(options); await pwExpect(f.page.getByTestId("stage-decision-accept")).toBeVisible(options);
    await f.page.getByTestId("stage-decision-accept").click(); await pwExpect.poll(async ()=>(await get<WorkItem>(f,base)).stage,options).toBe(next);
    const current = (await get<ArtifactRef[]>(f,base+"/lifecycle-artifacts")).find(ref=>ref.role===stage)!;
    expect((await f.page.request.get(f.origin+"/api/artifacts/"+current.id+"/content")).ok()).toBe(true);
    if(next==="AWAITING_SIGNOFF") {expect((await f.page.request.get(f.origin+base+"/signoff-package")).ok()).toBe(true); continue;}
    let prior = ""; await pwExpect.poll(async () => {
      const run = (await get<Run[]>(f, base+"/runs")).findLast(value=>value.stage===next); if (!run || next!=="R3") return !!run;
      const events = await get<RunEvent[]>(f,`/api/runs/${run.id}/events`), decisions = await get<WorkItemDecision[]>(f,base+"/decisions");
      const observed = JSON.stringify([run.id,events.at(-1)?.sequence,decisions.at(-1)?.sequence]), stable = observed===prior;
      prior = observed; return stable;
    },options).toBe(true); }
};
test("WF-J07 R3 and signoff Return controls use the current owner", async () => {
  const f = await fixture(); f.installReply((turn,context)=>(journeyReply(f.runtime,f.item,turn,context) as ProviderProposal[]).map(e=>
    e.role==="PLAN"&&e.expectedBaseRevisionId?{...e,content:e.content.replace("Create uat-output.txt","After Return create uat-output.txt")}:e));
  await advance(f, [["R1", "R2"], ["R2", "DESIGN"], ["DESIGN", "PLAN"], ["PLAN", "R3"]]);
  const firstR3 = (await get<Run[]>(f, "/api/work-items/"+f.item.id+"/runs")).findLast((run) => run.stage === "R3")!;
  await pwExpect(f.page.getByTestId("readiness-findings")).toBeVisible({timeout:15000});
  const first = (await get<RunEvent[]>(f, "/api/runs/"+firstR3.id+"/events")).find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!.event;
  if(first.tag!=="ARTIFACT_PROPOSAL_CREATED" || first.target.kind!=="LIFECYCLE")throw Error("No proposed review");
  await pwExpect(f.page.getByTestId("review-workspace").getByRole("heading", { name: "Readiness review" })).toBeVisible(); let r3Post: { status: number; body: string } | null = null; f.page.on("response", async (response) => { if (response.request().method() === "POST" && response.url().endsWith(`/api/work-items/${f.item.id}/stage-decision`)) r3Post = { status: response.status(), body: await response.text() }; });
  await pwExpect(f.page.getByTestId("stage-decision-return")).toBeVisible(); await f.page.getByTestId("stage-decision-return").click();
  await f.page.getByRole("combobox", { name: "Return to" }).click(); await f.page.getByRole("combobox", { name: "Return to" }).press("End"); await f.page.getByRole("combobox", { name: "Return to" }).press("Enter");
  await f.page.getByRole("textbox", { name: "Reason for return" }).fill("Revise the implementation plan"); await f.page.getByTestId("stage-decision-return-confirm").click();
  try { await pwExpect.poll(async () => (await get<WorkItem>(f, `/api/work-items/${f.item.id}`)).stage).toBe("PLAN"); } catch { throw new Error(JSON.stringify({ r3Post, region: await f.page.getByTestId("stage-decision-region").textContent(), receipt: (await get<WorkItemDecision[]>(f, `/api/work-items/${f.item.id}/decisions`)).at(-1) })); }
  expect((await get<WorkItemDecision[]>(f, `/api/work-items/${f.item.id}/decisions`)).at(-1)?.event).toMatchObject({ owningStage: "R3", decision: { tag: "RETURN", returnTo: "PLAN" } });
  expect((await f.page.request.get(`${f.origin}/api/artifacts/${first.target.candidateRevisionId}/content`)).ok()).toBe(true);
  expect((await get<RunEvent[]>(f, `/api/runs/${firstR3.id}/events`)).some(({ event }) => event.tag === "AGENT_MESSAGE_FINAL")).toBe(true);
  await advance(f, [["PLAN", "R3"], ["R3", "AWAITING_SIGNOFF"]]); const terminalR3 = (await get<Run[]>(f, `/api/work-items/${f.item.id}/runs`)).findLast((run) => run.stage === "R3")!;
  await pwExpect(f.page.getByTestId("review-workspace").getByRole("heading", { name: "Approval" })).toBeVisible({ timeout: 15_000 }); await pwExpect(f.page.getByTestId("stage-decision-return")).toBeVisible({ timeout: 15_000 }); await f.page.getByTestId("stage-decision-return").click();
  await f.page.getByRole("combobox", { name: "Return to" }).click(); await f.page.getByRole("combobox", { name: "Return to" }).press("End"); await f.page.getByRole("combobox", { name: "Return to" }).press("Enter");
  await f.page.getByRole("textbox", { name: "Reason for return" }).fill("Revisit readiness"); await f.page.getByTestId("stage-decision-return-confirm").click();
  await pwExpect.poll(async () => (await get<WorkItem>(f, `/api/work-items/${f.item.id}`)).stage).toBe("R3");
  expect(terminalR3.status).toBe("COMPLETED"); expect((await get<WorkItemDecision[]>(f, `/api/work-items/${f.item.id}/decisions`)).at(-1)?.event).toMatchObject({ owningStage: "AWAITING_SIGNOFF", decision: { tag: "RETURN", returnTo: "R3" } });
  await pwExpect.poll(async () => { const current = (await get<ArtifactRef[]>(f, `/api/work-items/${f.item.id}/lifecycle-artifacts`)).find((ref) => ref.role === "R3"); return current !== undefined && (await f.page.request.get(`${f.origin}/api/artifacts/${current.id}/content`)).ok(); }, { timeout: 15_000 }).toBe(true);
  expect((await get<RunEvent[]>(f, `/api/runs/${terminalR3.id}/events`)).some(({ event }) => event.tag === "AGENT_MESSAGE_FINAL")).toBe(true);
}, 120_000);
test("WORKBENCH-READINESS retains accepted findings across a same-artifact failed refresh", async () => {
  const f=await repairFixture(), r3={id:f.commandFor().reviewRevisionId};
  await f.page.goto(f.origin+"/?workItem="+f.item.id);
  const content=await f.page.request.get(f.origin+"/api/artifacts/"+r3.id+"/content");
  expect((await content.json()).body.findings[0].explanation).toBe("Description 1.");
  const finding=f.page.getByTestId("readiness-findings").getByText("Description 1.",{exact:true});
  await pwExpect(finding).toBeVisible({timeout:12000});
  let failures = 0;
  const endpoint = `**/api/artifacts/${r3.id}/content`; await f.page.route(endpoint, async route => { failures++; await route.abort("failed"); });
  await f.page.getByRole("button", { name: "Inspect Research" }).click();
  await f.page.getByRole("button", { name: "Inspect Readiness review" }).click();
  await pwExpect.poll(() => failures, { timeout: 8_000 }).toBeGreaterThan(0);
  await pwExpect(finding).toBeVisible(); await f.page.unroute(endpoint);
}, 120_000);
test("R3-RP-REVIEW", async () => {
  const f=await repairFixture(), {runtime,item}=f, db=runtime.database, id=item.id;
  const reviews=()=>loadRunsForWorkItem(db,id).filter(r=>r.stage==="R3"), epoch=loadWorkItemDecisions(db,id).at(-1)!;
  const api = spyOn(globalThis, "fetch"), serve = api.getMockImplementation()!;
  api.mockImplementation(Object.assign(async (input: RequestInfo | URL, init?: RequestInit) =>
    new URL(input instanceof Request ? input.url : input).pathname === "/api/session" ? new Response(null, {status:503}) : serve(input, init), {preconnect:serve.preconnect}));
  const command=f.commandFor(), receipt=await submitReadinessRepair(runtime,id,command);
  await pwExpect.poll(()=>reviews()[1]?.status,{timeout:10_000,intervals:[25]}).toBe("FAILED");
  const failed=reviews()[1]!, first=loadRunEvents(db,failed.id)[0]?.event;
  expect(first).toMatchObject({tag:"STAGE_STARTED",humanDecisionId:epoch.id,reassessmentReceiptId:receipt.id});
  expect(first).not.toHaveProperty("continuedFromRunId");
  api.mockImplementation(serve); f.replies.count=0;
  const run=await startStageRun(runtime,id,{mode:"INTERACTIVE",expectedTerminalRunId:failed.id});
  const events=()=>loadRunEvents(db,run.id); await runtime.stageTurnTasks.get(run.id);
  while(runtime.operatorMutations.has(id)) await Bun.sleep(1);
  expect(events().at(-1)?.event.tag).toBe("AGENT_MESSAGE_FINAL");
  expect(loadWorkItemDecisions(db,id).filter(d=>d.event.tag==="READINESS_REPAIR_RECORDED")).toEqual([receipt]);
  for(const owner of ["DESIGN","PLAN"] as const) expect(selectedLifecycleRevision(db,id,owner)?.content.body).toMatchObject({narrative:"Verify the ready output."});
  expect(events().find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")?.event).toMatchObject({assessment:{result:"CLEAR",edits:[]}});
  expect(await submitReadinessRepair(runtime,id,command)).toEqual(receipt); expect(loadWorkItem(db,id)).toMatchObject({stage:"R3",status:"ACTIVE"});
  f.replies.count=2; await submitRunInput(runtime,run.id,"Add two findings",null); await runtime.stageTurnTasks.get(run.id);
  expect(events().findLast(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")?.event).toMatchObject({assessment:{result:"FINDINGS"}});
  expect(reviews()).toHaveLength(3); expect(loadWorkItem(db,id).stage).toBe("R3");
  expect(f.events().some(e=>e.event.tag==="READINESS_FINDINGS_ACCEPTED")).toBe(true);
},35_000);
test("R3-RP-APPROVAL",async()=>{
  const f=await repairFixture(4,true),{runtime,item}=f,db=runtime.database; f.replies.count=0;
  const {event}=await submitReadinessRepair(runtime,item.id,f.commandFor()); if(event.tag!=="READINESS_REPAIR_RECORDED") throw Error("missing receipt");
  const reviews=()=>loadRunsForWorkItem(db,item.id).filter(r=>r.stage==="R3"); await pwExpect.poll(()=>reviews().length,{timeout:10_000}).toBe(2);
  const run=reviews().at(-1)!; await pwExpect.poll(()=>loadRunEvents(db,run.id).at(-1)?.event.tag).toBe("AGENT_MESSAGE_FINAL");
  expect(loadWorkItem(db,item.id).stage).toBe("R3"); await pendingApproval({f,run}); requireDurableCoordinatorOwnership(runtime);
  const before=loadWorkItemDecisions(db,item.id),initial=await computeSignoffPackage(runtime,item.id);
  expect(initial.r3.id).toBe(selectedLifecycleRevision(db,item.id,"R3")!.ref.id);
  const drift="scripts/additional.sh", git=["-C",item.repositoryRoot,"-c","core.hooksPath=/dev/null"]; writeFileSync(join(item.repositoryRoot,drift),"exit 1\n"); execFileSync("git",[...git,"add",drift]); execFileSync("git",[...git,"commit","-qm","Additional verification","--",drift]);
  await recoverInterruptedRuns(runtime); expect(loadRunEvents(db,run.id).find(e=>e.event.tag==="ARTIFACT_PROPOSAL_DISPOSITIONED")?.event).toMatchObject({tag:"ARTIFACT_PROPOSAL_DISPOSITIONED",disposition:"ADOPTED"});
  await expect(signoffPackageForWorkItem(runtime,item.id)).rejects.toThrow("scripts/additional.sh"); await expect(signOffWorkItem(runtime,item.id,initial.packageHash,"operator")).rejects.toThrow("scripts/additional.sh");
  execFileSync("git",[...git,"rm","-q",drift]); execFileSync("git",[...git,"commit","-qm","Restore reviewed materials"]);
  const pkg=await computeSignoffPackage(runtime,item.id); expect(pkg.material.find(ref=>ref.role==="DESIGN")?.id).toBe(event.members[0]!.artifactRefId);
  for (const ref of ["docs/criterion.md","docs/functional.md","scripts/check-output.sh"]) { const path=join(item.repositoryRoot,ref), bytes=readFileSync(path); writeFileSync(path,Buffer.concat([bytes,Buffer.from("\nchanged")]));
    await expect(signOffWorkItem(runtime,item.id,pkg.packageHash,"operator")).rejects.toThrow(); writeFileSync(path,bytes);
  }
  expect(loadWorkItemDecisions(db,item.id)).toEqual(before); const signed=await signOffWorkItem(runtime,item.id,pkg.packageHash,"operator");
  expect(signed.baselineCommit).toBe(pkg.baselineCommit); expect(dependencyClosure(runtime,signed.r3ArtifactRefId)).toContain(signed.planArtifactRefId);
  expect(loadArtifact(db,signed.planArtifactRefId)).toMatchObject({role:"PLAN",id:event.members[1]!.artifactRefId,sha256:event.members[1]!.postimageSha256});
  expect(dependencyClosure(runtime,signed.r3ArtifactRefId).map(id=>loadArtifact(db,id))).toContainEqual(expect.objectContaining({role:"DESIGN",id:event.members[0]!.artifactRefId,sha256:event.members[0]!.postimageSha256}));
  expect(loadWorkItem(db,item.id).stage).toBe("EXECUTION"); const tasks=await listExecutionTasks(runtime,item.id); expect(tasks).toMatchObject([{approvalId:signed.id,planTaskId:"uat-task",state:"TODO"}]); await expect(signOffWorkItem(runtime,item.id,pkg.packageHash,"operator")).rejects.toThrow();
  await startCoordinatorScheduler(runtime); await pwExpect.poll(()=>loadWorkItem(db,item.id).stage,{timeout:30_000}).toBe("COMPLETE");
  expect(loadCandidateReviewEvents(db,signed.id).map(e=>e.event.tag)).toEqual(expect.arrayContaining(["OPENED","VERIFIED"]));
  expect(await listExecutionTasks(runtime,item.id)).toMatchObject([{id:tasks[0]!.id,approvalId:signed.id,planTaskId:"uat-task",state:"CANDIDATE_DONE"}]);
},120_000);
