import { expect, test } from "bun:test";
import { expect as visible } from "@playwright/test";
import type { ArtifactRef } from "../src/core/contracts.ts";
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { recoverInterruptedRuns, getDocumentationGitStatus, commitDocumentation } from "../src/daemon/coordinator.ts";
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

test("AP-SIM-PACKAGE-MEMBERSHIP", async () => {
  const f = await ready(), base = f.origin + "/api/work-items/" + f.item.id;
  const observed = await f.page.request.get(base + "/signoff-package");
  expect(observed.ok()).toBe(true);
  const pkg = await observed.json() as { packageHash: string };
  const closure = await f.page.request.get(base + "/signoff-package/artifacts?expectedPackageHash=" + pkg.packageHash);
  expect(closure.ok()).toBe(true);
  const artifacts = await closure.json() as ArtifactRef[], ids = artifacts.map(v => v.id);
  expect(ids.length).toBeGreaterThan(1);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toEqual([...ids].sort());
  expect(artifacts.every(v => v.workItemId === f.item.id)).toBe(true);
  const wrong = await f.page.request.get(base + "/signoff-package/artifacts?expectedPackageHash=sha256:" + "0".repeat(64));
  expect(wrong.status()).toBe(409);
  expect((await wrong.json()).code).toBe("CURRENT_STATE_CONFLICT");
}, 35_000);

test("AP-SIM-CURRENT-REVIEW", async () => {
  const f = await ready(), base = "/api/work-items/" + f.item.id;
  await f.page.route("**" + base + "/approvals", route => route.abort("failed"));
  await f.page.reload();
  const review = f.page.getByTestId("review-workspace"), sign = review.getByRole("button", { name: "Sign off exact package" });
  await visible(review.getByTestId("review-verdict")).toContainText("Ready for sign-off", { timeout: 10000 });
  await review.getByRole("textbox", { name: "Approved by" }).fill("Operator");
  await visible(sign).toBeEnabled({ timeout: 10000 });
  await f.page.route("**" + base + "/signoff-package", route => route.abort("failed"));
  await f.page.reload();
  await visible(review.getByTestId("review-verdict")).not.toContainText("Ready for sign-off", { timeout: 10000 });
  if (await sign.count()) await visible(sign).toBeDisabled();
}, 40_000);

test("AP-SIM-CONTROLLING-PROOF", async () => {
  const f = await ready(), base = "/api/work-items/" + f.item.id;
  await f.page.reload();
  const review = f.page.getByTestId("review-workspace");
  await visible(review.getByTestId("review-verdict")).toContainText("Ready for sign-off", { timeout: 10000 });
  await f.page.route("**" + base + "/signoff-package/artifacts?*", route => route.abort("failed"));
  await f.page.reload();
  await visible(review.getByTestId("review-verdict")).not.toContainText("Ready for sign-off", { timeout: 10000 });
  const sign = review.getByRole("button", { name: "Sign off exact package" });
  if (await sign.count()) await visible(sign).toBeDisabled();
}, 40_000);

test("AP-SIM-REVIEW-SUPERSESSION", async () => {
  const f = await ready(), base = f.origin + "/api/work-items/" + f.item.id;
  await f.page.reload();
  const review = f.page.getByTestId("review-workspace");
  await visible(review.getByTestId("review-verdict")).toContainText("Ready for sign-off", { timeout: 10000 });
  const before = await (await f.page.request.get(base + "/signoff-package")).json() as { packageHash: string };
  writeFileSync(join(f.item.repositoryRoot, "unrelated.txt"), "Unrelated reviewed-head advance.\n");
  execFileSync("git", ["-C", f.item.repositoryRoot, "add", "--", "unrelated.txt"]);
  execFileSync("git", ["-C", f.item.repositoryRoot, "commit", "-qm", "Unrelated commit"]);
  const next = await f.page.request.get(base + "/signoff-package", { timeout: 10_000 });
  expect(next.ok()).toBe(true);
  expect((await next.json()).packageHash).not.toBe(before.packageHash);
  await visible(review).toContainText("Inspected package is no longer current", { timeout: 10000 });
  expect(await review.getByRole("button", { name: "Sign off exact package" }).count()).toBe(0);
}, 45_000);
