import { expect, test } from "bun:test";
import { expect as visible } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { recoverInterruptedRuns, getDocumentationGitStatus, commitDocumentation } from "../src/daemon/coordinator.ts";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";

test("AP-SIM-GIT-TOOLBAR", async () => {
  const f = await pendingApproval();
  await recoverInterruptedRuns(f.runtime);
  const status = await getDocumentationGitStatus(f.runtime, f.item.id);
  expect(status.blockers).toEqual([]);
  expect(status.paths.some(v => v.state === "MODIFIED" || v.state === "UNTRACKED")).toBe(true);
  await f.page.reload();
  writeFileSync(join(f.item.repositoryRoot, "unrelated.txt"), "Independent index entry\n");
  execFileSync("git", ["-C", f.item.repositoryRoot, "add", "--", "unrelated.txt"]);
  const action = f.page.getByTestId("document-git-controls").getByRole("button", { name: "Save documentation to Git" });
  await visible(action).toBeEnabled({ timeout: 10000 });
  await action.click();
  await visible(f.page.getByRole("dialog")).toContainText("Only the reviewed WorkItem documentation");
  await f.page.getByRole("dialog").getByRole("button", { name: "Save documentation to Git" }).click();
  await visible.poll(async () => {
    const status = await getDocumentationGitStatus(f.runtime, f.item.id);
    return status.paths.some(v => v.state === "MODIFIED" || v.state === "UNTRACKED" || v.state === "DELETED");
  }, { timeout: 10000 }).toBe(false);
  expect(execFileSync("git", ["-C", f.item.repositoryRoot, "status", "--porcelain", "--", "unrelated.txt"]).toString()).toContain("A  unrelated.txt");
}, 35_000);

test("AP-SIM-GIT-SETTLEMENT", async () => {
  const f = await pendingApproval();
  await recoverInterruptedRuns(f.runtime);
  const before = await getDocumentationGitStatus(f.runtime, f.item.id);
  writeFileSync(join(f.item.repositoryRoot, "unrelated.txt"), "Independent commit\n");
  execFileSync("git", ["-C", f.item.repositoryRoot, "add", "--", "unrelated.txt"]);
  execFileSync("git", ["-C", f.item.repositoryRoot, "commit", "-qm", "Independent commit"]);
  const expectedPaths = before.paths.map(v => ({ repositoryPath: v.repositoryPath, sha256: v.workingTreeSha256 }));
  await expect(commitDocumentation(f.runtime, f.item.id, {
    expectedHeadCommit: before.headCommit, expectedPaths,
  })).rejects.toThrow("HEAD changed");
  const current = await getDocumentationGitStatus(f.runtime, f.item.id);
  expect(current.headCommit).not.toBe(before.headCommit);
  await commitDocumentation(f.runtime, f.item.id, {
    expectedHeadCommit: current.headCommit,
    expectedPaths: current.paths.map(v => ({ repositoryPath: v.repositoryPath, sha256: v.workingTreeSha256 })),
  });
  expect((await getDocumentationGitStatus(f.runtime, f.item.id)).headCommit).not.toBe(current.headCommit);
}, 35_000);
