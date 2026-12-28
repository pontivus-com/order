import { expect, test } from "bun:test";
import { expect as visible } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { recoverInterruptedRuns, getDocumentationGitStatus, commitDocumentation, listExecutionTasks } from "../src/daemon/coordinator.ts";
import { signOffWorkItem } from "../src/daemon/approval-authority.ts";
import { reconcileExecutionAuthority } from "../src/daemon/execution-actions.ts";
import { loadApprovalsForWorkItem, loadWorkItem, loadWorkItemDecisions, loadRunEvents, loadRunsForWorkItem } from "../src/shell/sqlite.ts";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";
import { reachReadiness } from "./stage-readiness-repair.test.ts";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { sha256Text } from "../src/shell/runtime.ts";

const ready = async () => {
  const f = await pendingApproval();
  await recoverInterruptedRuns(f.runtime);
  const status = await getDocumentationGitStatus(f.runtime, f.item.id);
  await commitDocumentation(f.runtime, f.item.id, {
    expectedHeadCommit: status.headCommit,
    expectedPaths: status.paths.map(v => ({ repositoryPath: v.repositoryPath, sha256: v.workingTreeSha256 })),
  });
  return f;
};
const installRenewedR3Reply = (f: Awaited<ReturnType<typeof fixture>>, state: { active: boolean }) => {
  f.installReply((turn, context) => {
    const output = journeyReply(f.runtime, f.item, turn, context) as { tag: string }[];
    if (!state.active || !context.prompt.includes("Order lifecycle stage: R3")) return output;
    const path = join(f.item.repositoryRoot, "docs/order/work-items", f.item.id, "readiness-review.md"), current = readFileSync(path, "utf8");
    return output.map(event => event.tag === "ARTIFACT_PROPOSAL_CREATED"
      ? { ...event, baseSha256: sha256Text(current), content: current + "\nRe-reviewed readiness for unsigned Approval.\n" } : event);
  });
};

test("AP-SIM-SIGNOFF-RESULT", async () => {
  const f = await ready(), base = f.origin + "/api/work-items/" + f.item.id;
  await f.page.reload();
  const review = f.page.getByTestId("review-workspace"), sign = review.getByRole("button", { name: "Sign off exact package" });
  await review.getByRole("textbox", { name: "Approved by" }).fill("Operator");
  await visible(sign).toBeEnabled({ timeout: 10000 });
  let transmitted = 0;
  await f.page.route("**/api/work-items/" + f.item.id + "/signoff", async route => {
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    transmitted++;
    await route.abort("failed");
  });
  await sign.click();
  await visible.poll(() => loadApprovalsForWorkItem(f.runtime.database, f.item.id).length, { timeout: 10000 }).toBe(1);
  const approvals = loadApprovalsForWorkItem(f.runtime.database, f.item.id);
  const tasks = await listExecutionTasks(f.runtime, f.item.id);
  expect(transmitted).toBe(1);
  expect(approvals[0]?.approvedBy).toBe("Operator");
  expect(tasks).toHaveLength(1);
  expect(tasks[0]?.approvalId).toBe(approvals[0]?.id);
  await f.page.reload();
  expect(loadApprovalsForWorkItem(f.runtime.database, f.item.id)).toEqual(approvals);
}, 40_000);

test("AP-SIM-SIGNED-HISTORY", async () => {
  const f = await ready(), base = f.origin + "/api/work-items/" + f.item.id;
  const pkg = await (await f.page.request.get(base + "/signoff-package")).json() as { packageHash: string };
  const signed = await signOffWorkItem(f.runtime, f.item.id, pkg.packageHash, "Operator");
  const path = join(f.item.repositoryRoot, "docs/order/work-items", f.item.id, "implementation-plan.md");
  writeFileSync(path, Buffer.concat([readFileSync(path), Buffer.from("\nA later uncommitted plan revision.\n")]));
  await reconcileExecutionAuthority(f.runtime, f.item.id, { expectedOwner: "PLAN", expectedApprovalId: signed.id });
  expect(loadWorkItem(f.runtime.database, f.item.id)).toMatchObject({ stage: "EXECUTION", status: "BLOCKED" });
  const retained = await f.page.request.get(base + "/current-approval");
  expect((await retained.json()).id).toBe(signed.id);
  const receipt = await f.page.request.post(base + "/stage-decision", {
    headers: { Origin: f.origin }, data: {
      expectedStage: "EXECUTION", expectedApprovalId: signed.id, expectedSourceSha256: f.item.sourceSha256,
      expectedDecisionSequence: loadWorkItemDecisions(f.runtime.database, f.item.id).length,
      expectedRunId: null, expectedRunEventSequence: 0,
      decision: { tag: "RETURN", returnTo: "PLAN", reason: "Revisit signed Plan" },
    },
  });
  expect(receipt.ok()).toBe(true);
  expect(loadWorkItem(f.runtime.database, f.item.id)).toMatchObject({ stage: "PLAN", status: "ACTIVE" });
  expect((await f.page.request.get(base + "/approvals/" + signed.id + "/artifacts")).ok()).toBe(true);
  expect((await (await f.page.request.get(base + "/approvals")).json()).map((v: { id: string }) => v.id)).toContain(signed.id);
  expect(await (await f.page.request.get(base + "/current-approval")).json()).toBeNull();
}, 45_000);

test("AP-SIM-SIGNOFF-AMBIGUOUS", async () => {
  const f = await ready(), base = "/api/work-items/" + f.item.id;
  await f.page.reload();
  const review = f.page.getByTestId("review-workspace");
  await review.getByRole("textbox", { name: "Approved by" }).fill("Operator");
  const sign = review.getByRole("button", { name: "Sign off exact package" });
  await visible(sign).toBeEnabled({ timeout: 10_000 });
  let submissions = 0;
  await f.page.route("**" + base + "/approvals*", route => route.abort("failed"));
  await f.page.route("**" + base + "/current-approval*", route => route.abort("failed"));
  await f.page.route("**" + base + "/tasks*", route => route.abort("failed"));
  await f.page.route("**" + base + "/signoff", async route => {
    const response = await route.fetch(); expect(response.ok()).toBe(true);
    submissions++; await route.abort("failed");
  });
  await sign.click();
  await visible.poll(() => submissions, { timeout: 10_000 }).toBe(1);
  expect(loadApprovalsForWorkItem(f.runtime.database, f.item.id)).toHaveLength(1);
  await visible(review.getByRole("textbox", { name: "Approved by" })).toHaveValue("Operator", { timeout: 4_000 });
  expect(await review.getByText("Approved", { exact: true }).count()).toBe(0);
  expect(submissions).toBe(1);
}, 55_000);

test("AP-SIM-UNSIGNED-HISTORY", async () => {
  const f = await fixture(), renew = { active: false }, db = f.runtime.database, base = f.origin + "/api/work-items/" + f.item.id; installRenewedR3Reply(f, renew);
  const initial = await reachReadiness(f, true); await pendingApproval({ f, run: initial }); await recoverInterruptedRuns(f.runtime);
  const status = await getDocumentationGitStatus(f.runtime, f.item.id); await commitDocumentation(f.runtime, f.item.id, {
    expectedHeadCommit: status.headCommit, expectedPaths: status.paths.map(p => ({ repositoryPath: p.repositoryPath, sha256: p.workingTreeSha256 })) });
  const pkg = await (await f.page.request.get(base + "/signoff-package")).json() as { packageHash: string }; const signed = await signOffWorkItem(f.runtime, f.item.id, pkg.packageHash, "Operator");
  const path = join(f.item.repositoryRoot, "docs/order/work-items", f.item.id, "readiness-review.md"), saved = readFileSync(path); writeFileSync(path, Buffer.concat([saved, Buffer.from("\nChanged readiness.\n")]));
  await reconcileExecutionAuthority(f.runtime, f.item.id, { expectedOwner: "R3", expectedApprovalId: signed.id }); writeFileSync(path, saved); renew.active = true;
  const response = await f.page.request.post(base + "/stage-decision", { headers: { Origin: f.origin }, data: {
    expectedStage: "EXECUTION", expectedApprovalId: signed.id, expectedSourceSha256: f.item.sourceSha256,
    expectedDecisionSequence: loadWorkItemDecisions(db, f.item.id).length, expectedRunId: null, expectedRunEventSequence: 0,
    decision: { tag: "RETURN", returnTo: "R3", reason: "Re-review Readiness" } } }); expect(response.ok()).toBe(true);
  expect(loadWorkItem(db, f.item.id)).toMatchObject({ stage: "R3", status: "ACTIVE" });
  await f.page.goto(f.origin + "/?workItem=" + f.item.id, { waitUntil: "domcontentloaded" });
  const start = f.page.getByRole("button", { name: /Start.*Readiness review/ });
  await visible(start).toBeEnabled({ timeout: 12_000 }); await start.click();
  await visible.poll(() => loadRunsForWorkItem(db, f.item.id).filter(r => r.stage === "R3").length, { timeout: 15_000 }).toBe(2);
  const run = loadRunsForWorkItem(db, f.item.id).filter(r => r.stage === "R3").at(-1)!; await visible.poll(() => loadRunEvents(db, run.id).some(e => e.event.tag === "AGENT_MESSAGE_FINAL"), { timeout: 15_000 }).toBe(true);
  const events = loadRunEvents(db, run.id), proposal = events.find(e => e.event.tag === "ARTIFACT_PROPOSAL_CREATED")!;
  await submitStageDecision(f.runtime, f.item.id, { expectedStage: "R3", expectedApprovalId: null, expectedSourceSha256: f.item.sourceSha256,
    expectedDecisionSequence: loadWorkItemDecisions(db, f.item.id).length, expectedRunId: run.id, expectedRunEventSequence: events.at(-1)!.sequence,
    decision: { tag: "ACCEPT", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" }, target: { tag: "PROPOSAL", proposalEventId: proposal.id } } });
  expect(loadWorkItem(db, f.item.id).stage).toBe("AWAITING_SIGNOFF"); expect(await (await f.page.request.get(base + "/current-approval")).json()).toBeNull();
  expect((await f.page.request.get(base + "/approvals/" + signed.id + "/artifacts")).ok()).toBe(true);
}, 110_000);
