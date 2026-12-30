import { expect, test } from "bun:test";
import { expect as visible, type Request } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { convertWorkItems } from "../scripts/convert-work-items.ts";
import { reconcileWorkItemSources } from "../src/daemon/work-item-source.ts";
import { review } from "./convert-work-items.test.ts";
import { join } from "node:path";
import type { Run } from "../src/core/contracts.ts";
import { commitDocumentation, getDocumentationGitStatus, pauseCoordinatorScheduler, recoverInterruptedRuns } from "../src/daemon/coordinator.ts";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { loadApprovalsForWorkItem, loadRunEvents, loadWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { reachReadiness, repairFixture } from "./stage-readiness-repair.test.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";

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

const inspectConvertedReview = async () => {
  const {runtime,item,page,origin}=await fixture(), db=runtime.database;
  await page.goto("about:blank"); pauseCoordinatorScheduler(runtime);
  const dir=join(item.repositoryRoot,"docs/order/work-items",item.id),source=join(dir,"work-request.md");
  const stateRoot=join(runtime.stateRoot,"offline"); mkdirSync(stateRoot);
  writeFileSync(source,readFileSync(source,"utf8").replace("change-v3","change-v2"));
  writeFileSync(join(dir,"readiness-review.md"),review);
  await convertWorkItems({stateRoot,repositories:[item.repositoryRoot],mode:"apply"});
  db.run("UPDATE workItems SET stage='AWAITING_SIGNOFF' WHERE id=?",[item.id]);
  db.run("INSERT INTO runs VALUES (?,?,NULL,'R3','INTERACTIVE','STAGE',NULL,'COMPLETED',1,?,NULL,?,NULL,NULL,?,?)",
    ["run_00000000-0000-4000-8000-000000000001",item.id,"a".repeat(40),item.sourceSha256,item.createdAt,item.createdAt]);
  await reconcileWorkItemSources(runtime);
  await page.goto(origin+"/?workItem="+item.id);
  await visible(page.getByRole("button",{name:"Inspect Readiness review"})).toBeEnabled();
  await visible(page.getByRole("button",{name:"Sign off exact package"}).and(page.locator(":enabled"))).toHaveCount(0);
  await page.getByRole("button",{name:"Inspect Readiness review"}).click();
  await visible(page.getByTestId("readiness-findings").getByRole("listitem")).toHaveText(["One","Two","Three","Four","Five","Six"]);
  await visible(page.getByRole("button",{name:"Accept findings",exact:true})).toHaveCount(0);
  expect(loadApprovalsForWorkItem(db,item.id)).toEqual([]);
};

test("R3-RP-READINESS-UI", async () => {
  await inspectConvertedReview(); const f=await repairFixture(6), {page,item,runtime,events}=f; await page.goto(f.origin+"/?workItem="+item.id);
  const findings=page.getByTestId("readiness-findings"), accept=page.getByRole("button",{name:"Accept findings",exact:true});
  await visible(findings.getByRole("heading")).toHaveCount(6);
  for(let i=1;i<=6;i++) await visible(findings.getByText("Description "+i+".",{exact:true})).toHaveCount(1);
  await visible(accept).toBeEnabled(); await visible(page.getByRole("textbox",{name:"Justification"})).toHaveCount(0);
  const chat=page.getByTestId("workbench-dialogue-transcript"), input=page.getByPlaceholder("Send a message");
  await visible(chat.locator("strong").filter({hasText:"Review"}).first()).toBeVisible();
  await visible(chat.locator("code").filter({hasText:"draft"}).first()).toBeVisible();
  f.replies.explain=true; await input.fill("**Explain** this `scope`"); await visible(accept).toBeDisabled();
  await page.getByRole("button",{name:"Send",exact:true}).click();
  await visible(chat.locator("strong").filter({hasText:"Explain"})).toBeVisible();
  await visible(chat.locator("code").filter({hasText:"scope"})).toBeVisible();
  await visible(accept).toBeEnabled(); const command=f.commandFor(), posts:Request[]=[]; page.on("request",req=>{if(req.method()==="POST") posts.push(req)});
  f.replies.explain=false; f.replies.count=0; await accept.click();
  await visible(findings).toContainText("No current findings. You can continue the conversation.",{timeout:10_000});
  expect(posts.filter(r=>r.url().endsWith("/readiness-repair")).map(r=>r.postDataJSON())).toEqual([command]);
  expect(posts.filter(r=>r.url().endsWith("/input"))).toHaveLength(0);
  expect(events().filter(e=>e.event.tag==="READINESS_FINDINGS_ACCEPTED")).toHaveLength(1);
  expect(loadWorkItemDecisions(runtime.database,item.id).filter(d=>d.event.tag==="READINESS_REPAIR_RECORDED")).toHaveLength(1);
  await visible(accept).toHaveCount(0); await visible(input).toBeEnabled();
  const [decision]=await Promise.all([page.waitForResponse(r=>r.url().endsWith("/stage-decision"),{timeout:15000}),page.getByTestId("stage-decision-accept").click({timeout:10000})]);
  expect(decision.ok(),await decision.text()).toBe(true); expect(loadWorkItem(runtime.database,item.id).stage).toBe("AWAITING_SIGNOFF");
  await visible.poll(()=>readFileSync(join(item.repositoryRoot,"docs/order/work-items",item.id,"readiness-review.md"),"utf8")).toContain("No current findings. You can continue the conversation.");
}, 65_000);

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
