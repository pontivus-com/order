import { expect, test } from "bun:test";
import { expect as visible, type Request } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Run } from "../src/core/contracts.ts";
import { commitDocumentation, getDocumentationGitStatus, pauseCoordinatorScheduler, recoverInterruptedRuns } from "../src/daemon/coordinator.ts";
import { startStageRun, submitRunInput, submitStageDecision } from "../src/daemon/stage.ts";
import { loadApprovalsForWorkItem, loadRunEvents, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { reachReadiness, repairFixture } from "./stage-readiness-repair.test.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";

type Fixture = Awaited<ReturnType<typeof repairFixture>>;

const discuss = async (f: Fixture) => {
  const { page, replies, events } = f, review = page.getByTestId("review-workspace");
  const request = review.getByRole("button", { name: "Request correction proposal" });
  replies.override = () => [{ tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which wording?" }];
  const send = page.getByRole("button", { name: "Send", exact: true }), answer = page.getByPlaceholder("Answer and continue");
  await submitRunInput(f.runtime,f.run.id,"Please correct the plan",null); await f.runtime.stageTurnTasks.get(f.run.id);
  await page.goto(f.origin+"/?workItem="+f.item.id,{waitUntil:"domcontentloaded"});
  await answer.waitFor({state:"visible"}); await visible(request).toHaveCount(0);
  expect(events().find(e => e.event.tag === "HUMAN_INPUT_RECEIVED")?.event).toMatchObject({requestEventId:null});
  delete replies.override;
  await answer.fill("The last paragraph"); await send.click(); await visible(request).toBeEnabled();
  await visible(review.getByTestId("review-verdict")).toContainText("Finding requires review");
  await visible(review).toContainText(/Finding F-1[\s\S]*Current package documents[\s\S]*Readiness attempts/);
  expect(events().some(e => e.event.tag === "ARTIFACT_PROPOSAL_CREATED")).toBe(false);
  await request.click(); await review.getByText("Exact repair proposal", {exact:true}).waitFor({state:"visible"});
  expect(events().findLast(e => e.event.tag === "HUMAN_INPUT_RECEIVED")?.event).toMatchObject({requestEventId:f.finding.id});
  const path = join(f.item.repositoryRoot,f.target.repositoryPath), drift = f.original+"\nLocal edit\n", before = events();
  const proposal = before.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!;
  writeFileSync(path,drift); await page.reload({waitUntil:"domcontentloaded"}); await review.getByRole("textbox",{name:"Justification"}).fill("Fix wording");
  await visible(review.getByRole("button",{name:"Accept",exact:true})).toBeDisabled();
  await review.getByRole("button",{name:"Reject",exact:true}).click(); await visible(request).toBeDisabled();
  expect(events().slice(before.length).map(e=>e.event)).toMatchObject([{tag:"ARTIFACT_PROPOSAL_DISPOSITIONED",disposition:"REJECTED",proposalEventId:proposal.id}]);
  expect(readFileSync(path,"utf8")).toBe(drift); writeFileSync(path,f.original); await page.reload({waitUntil:"domcontentloaded"}); await request.click();
};

export const pendingApproval = async (ready?:{f:Awaited<ReturnType<typeof fixture>>,run:Run}) => {
  const f=ready?.f??await fixture(), {runtime,item}=f, db=runtime.database;
  if(!ready) f.installReply((turn,context)=>journeyReply(runtime,item,turn,context));
  const run=ready?.run??await reachReadiness(f,true),events=loadRunEvents(db,run.id);
  pauseCoordinatorScheduler(runtime);
  const target={tag:"PROPOSAL" as const,proposalEventId:events.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!.id};
  await expect(submitStageDecision(runtime,item.id,{expectedStage:"R3",expectedApprovalId:null,expectedRunId:run.id,
    expectedRunEventSequence:events.at(-1)!.sequence,expectedSourceSha256:item.sourceSha256,
    expectedDecisionSequence:loadWorkItemDecisions(db,item.id).length,decision:{tag:"ACCEPT",completion:{stage:"R3",outcome:"READY_FOR_SIGNOFF"},target}},
    ()=>{throw Error("interrupted")})).rejects.toThrow("interrupted");
  return f;
};

test("R3-RP-READINESS-UI", async () => {
  const f = await repairFixture(), { page, item, runtime, events } = f; await discuss(f);
  const rationale = "  Correct the scope\n  Keep these spaces.  ";
  await page.getByRole("textbox", {name:"Justification"}).fill(rationale);
  const before = events(), turns = f.prompts.length, posts: Request[] = [], proposal = before.findLast(e => e.event.tag === "ARTIFACT_PROPOSAL_CREATED")!;
  page.on("request", req => { if (req.method() === "POST") posts.push(req); });
  await page.getByRole("button", {name:"Accept", exact:true}).click();
  await visible(page.getByTestId("review-verdict")).toContainText("Correction applied");
  const repairs = posts.filter(req => req.url().endsWith(`/api/work-items/${item.id}/readiness-repair`));
  expect(repairs).toHaveLength(1); expect(posts.filter(req => req.url().endsWith("/input"))).toEqual([]);
  expect(repairs[0]!.postDataJSON()).toMatchObject({proposalEventId:proposal.id, justification:rationale});
  const added = events().slice(before.length);
  expect(added.map(e => e.event.tag)).toEqual(["HUMAN_INPUT_RECEIVED", "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", "ARTIFACT_PROPOSAL_DISPOSITIONED", "CONFORMANCE_PASSED"]);
  expect(added[0]?.event).toMatchObject({requestEventId:proposal.id, text:rationale});
  expect(added[1]?.event).toMatchObject({proposalEventId:proposal.id, stageDecisionEventId:null});
  const receipts = loadWorkItemDecisions(runtime.database,item.id).filter(d=>d.event.tag==="READINESS_REPAIR_RECORDED");
  expect(receipts).toHaveLength(1); expect(f.prompts).toHaveLength(turns);
  expect(receipts[0]!.event).toMatchObject({proposalEventId:proposal.id, consentEventId:added[0]!.id, justification:rationale});
  const message = { tag: "AGENT_MESSAGE_FINAL", text: "Conflicting messages", evidence: [] };
  f.replies.override = () => [message, message]; await page.goto("about:blank");
  const run = await startStageRun(runtime,item.id,{mode:"INTERACTIVE",expectedTerminalRunId:f.run.id});
  await runtime.stageTurnTasks.get(run.id); await page.goto(f.origin+"/?workItem="+item.id,{waitUntil:"domcontentloaded"}); const review = page.getByTestId("review-workspace");
  await visible(review.getByTestId("review-verdict")).toContainText("Review failed"); await visible(review).toContainText("MULTIPLE_AGENT_MESSAGES");
  await visible(page.getByRole("button", {name:"Retry Readiness review"})).toBeEnabled();
}, 30_000);

test("R3-RP-APPROVAL-UI", async () => {
  const f = await pendingApproval(), {page, runtime, item} = f; await page.reload();
  const review = page.getByTestId("review-workspace"), sign = review.getByRole("button", {name:"Sign off exact package"});
  await visible(review).toContainText("Accepted Readiness publication is pending");
  await visible(sign).toHaveCount(0);
  await recoverInterruptedRuns(runtime); const status = await getDocumentationGitStatus(runtime,item.id);
  await commitDocumentation(runtime,item.id,{expectedHeadCommit:status.headCommit,expectedPaths:status.paths.map(p=>({repositoryPath:p.repositoryPath,sha256:p.workingTreeSha256}))});
  await visible(review.getByTestId("review-verdict")).toContainText("Ready for sign-off", {timeout:8000});
  await visible(review).toContainText("Create uat-output.txt containing ready");
  await review.getByRole("button", {name:"View task 1"}).click();
  await visible(review).toContainText("Scope and boundaries");
  await visible(review).toContainText("uat-output.txt");
  await visible(sign).toBeDisabled();
  await review.getByRole("textbox", {name:"Approved by"}).fill("Operator");
  await visible(sign).toBeEnabled();
  const path = join(item.repositoryRoot,"docs/order/work-items",item.id,"implementation-plan.md"), plan = readFileSync(path);
  writeFileSync(path, Buffer.concat([plan,Buffer.from("\nChanged scope")]));
  await visible(sign).not.toBeEnabled({timeout:8000});
  await visible(review).not.toContainText("Ready for sign-off");
  expect(loadApprovalsForWorkItem(runtime.database,item.id)).toEqual([]);
  writeFileSync(path,plan);
  await visible(sign).toBeEnabled({timeout:8000});
  await sign.click();
  await visible.poll(() => loadApprovalsForWorkItem(runtime.database,item.id)).toHaveLength(1);
}, 30_000);
