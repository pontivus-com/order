import { expect, test } from "bun:test";
import { expect as visible } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { recoverInterruptedRuns, getDocumentationGitStatus, commitDocumentation, listExecutionTasks } from "../src/daemon/coordinator.ts";
import { signOffWorkItem } from "../src/daemon/approval-authority.ts";
import { reconcileExecutionAuthority } from "../src/daemon/execution-actions.ts";
import { loadApprovalsForWorkItem, loadWorkItem } from "../src/shell/sqlite.ts";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";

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
  expect(loadWorkItem(f.runtime.database, f.item.id).stage).toBe("PLAN");
  const old = await f.page.request.get(base + "/approvals/" + signed.id + "/artifacts");
  expect(old.ok()).toBe(true);
  expect((await (await f.page.request.get(base + "/approvals")).json()).map((v: { id: string }) => v.id)).toContain(signed.id);
  expect(await (await f.page.request.get(base + "/current-approval")).json()).toBeNull();
  await f.page.reload();
  await visible(f.page.getByRole("button", { name: "Inspect Approval" })).toBeVisible({ timeout: 10000 });
}, 40_000);
