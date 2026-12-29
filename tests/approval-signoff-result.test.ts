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

const ready = async (renew = { active: false }) => {
  const f = await fixture();
  f.installReply((turn, context) => {
    const output = journeyReply(f.runtime, f.item, turn, context) as { tag: string }[];
    if (!renew.active || !context.prompt.includes("Order lifecycle stage: R3")) return output;
    const current = readFileSync(join(f.item.repositoryRoot, "docs/order/work-items", f.item.id, "readiness-review.md"), "utf8");
    return output.map(event => event.tag === "ARTIFACT_PROPOSAL_CREATED"
      ? { ...event, baseSha256: sha256Text(current), content: current + "\nRe-reviewed readiness for unsigned Approval.\n" } : event);
  });
  await pendingApproval({ f, run: await reachReadiness(f, true) });
  await recoverInterruptedRuns(f.runtime);
  const status = await getDocumentationGitStatus(f.runtime, f.item.id);
  await commitDocumentation(f.runtime, f.item.id, { expectedHeadCommit: status.headCommit,
    expectedPaths: status.paths.map(v => ({ repositoryPath: v.repositoryPath, sha256: v.workingTreeSha256 })),
  });
  return f;
};
const returnSigned = async (owner: "PLAN" | "R3", restore = false) => {
  const renew = { active: false }, f = await ready(renew), { item, runtime, page } = f, base = f.origin + "/api/work-items/" + item.id;
  const pkg = await (await page.request.get(base + "/signoff-package")).json();
  const signed = await signOffWorkItem(runtime, item.id, pkg.packageHash, "Operator");
  const path = join(item.repositoryRoot, "docs/order/work-items", item.id, owner === "PLAN" ? "implementation-plan.md" : "readiness-review.md");
  const saved = readFileSync(path);
  writeFileSync(path, saved.toString().replace("Create uat-output.txt containing ready", "Revised task") + "\nLater working revision.\n");
  await reconcileExecutionAuthority(runtime, item.id, { expectedOwner: owner, expectedApprovalId: signed.id });
  expect(loadWorkItem(runtime.database, item.id)).toMatchObject({ stage: "EXECUTION", status: "BLOCKED" });
  expect((await (await page.request.get(base + "/current-approval")).json()).id).toBe(signed.id);
  renew.active = true;
  const receipt = await page.request.post(base + "/stage-decision", { headers: { Origin: f.origin }, data: {
    expectedStage: "EXECUTION", expectedApprovalId: signed.id, expectedSourceSha256: item.sourceSha256,
    expectedDecisionSequence: loadWorkItemDecisions(runtime.database, item.id).length, expectedRunId: null, expectedRunEventSequence: 0,
    decision: { tag: "RETURN", returnTo: owner, reason: "Revisit signed " + owner },
  } });
  expect(receipt.ok()).toBe(true);
  while (runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  expect(loadWorkItem(runtime.database, item.id)).toMatchObject({ stage: owner, status: "ACTIVE" });
  if (restore) writeFileSync(path, saved);
  return { ...f, signed, base, saved, path, db: runtime.database, identity: { expectedApprovalId: null, expectedSourceSha256: item.sourceSha256 } };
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
  const { page, base, signed, saved, path, origin } = await returnSigned("PLAN");
  expect(readFileSync(path, "utf8")).toContain("Revised task");
  const artifacts = await page.request.get(base + "/approvals/" + signed.id + "/artifacts");
  expect(artifacts.ok()).toBe(true);
  expect(await artifacts.json()).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: signed.planArtifactRefId, role: "PLAN", gitCommit: signed.baselineCommit }),
    expect.objectContaining({ id: signed.r3ArtifactRefId, role: "R3", gitCommit: signed.baselineCommit }),
  ]));
  expect(await (await page.request.get(origin + "/api/artifacts/" + signed.planArtifactRefId + "/content")).body()).toEqual(saved);
  expect(await (await page.request.get(base + "/tasks?approvalId=" + signed.id)).json()).toMatchObject([{
    approvalId: signed.id, planTaskId: "uat-task", objective: "Create uat-output.txt containing ready", scope: ["uat-output.txt"],
  }]);
  expect((await (await page.request.get(base + "/approvals")).json()).map((v: { id: string }) => v.id)).toContain(signed.id);
  expect(await (await page.request.get(base + "/current-approval")).json()).toBeNull();
  await page.reload();
  await page.getByRole("button", { name: "Inspect Approval" }).click();
  const review = page.getByTestId("review-workspace");
  await review.getByRole("button", { name: /^View Approval / }).click();
  await review.getByRole("button", { name: "View task 1" }).click();
  await visible(review).toContainText("Create uat-output.txt containing ready");
  await visible(review).not.toContainText("Revised task");
  await visible(review.getByRole("button", { name: "Sign off exact package" })).toHaveCount(0);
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
  for (const owner of ["R3", "PLAN"] as const) {
    const { runtime, db, item, base, page, signed, identity } = await returnSigned(owner, true);
    if (owner === "PLAN") {
      const plan = (await (await page.request.get(base + "/lifecycle-artifacts")).json()).find((ref: { role: string }) => ref.role === "PLAN");
      await submitStageDecision(runtime, item.id, { ...identity, expectedStage: "PLAN", expectedRunId: null, expectedRunEventSequence: 0,
        expectedDecisionSequence: loadWorkItemDecisions(db, item.id).length, decision: { tag: "ACCEPT", completion: { stage: "PLAN", outcome: "ACCEPTED" }, target: { tag: "ARTIFACT", artifactRefId: plan.id } } });
    } else {
      await page.reload();
      const start = page.getByRole("button", { name: /Start.*Readiness review/ });
      await visible(start).toBeEnabled({ timeout: 12_000 }); await start.click();
    }
    const reviews = () => loadRunsForWorkItem(db, item.id).filter(r => r.stage === "R3");
    await visible.poll(() => reviews().length, { timeout: 15_000 }).toBe(2);
    const run = reviews()[1]!, events = () => loadRunEvents(db, run.id);
    await visible.poll(() => events().some(e => e.event.tag === "AGENT_MESSAGE_FINAL"), { timeout: 15_000 }).toBe(true);
    const proposalEventId = events().find(e => e.event.tag === "ARTIFACT_PROPOSAL_CREATED")!.id;
    await submitStageDecision(runtime, item.id, { ...identity, expectedStage: "R3", expectedRunId: run.id, expectedRunEventSequence: events().at(-1)!.sequence,
      expectedDecisionSequence: loadWorkItemDecisions(db, item.id).length, decision: { tag: "ACCEPT", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" }, target: { tag: "PROPOSAL", proposalEventId } } });
    expect(loadWorkItem(db, item.id).stage).toBe("AWAITING_SIGNOFF");
    expect(await (await page.request.get(base + "/current-approval")).json()).toBeNull();
    await visible(await page.request.get(base + "/approvals/" + signed.id + "/artifacts")).toBeOK();
  }
}, 110_000);
