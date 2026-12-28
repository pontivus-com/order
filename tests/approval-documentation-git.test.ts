import { expect, test } from "bun:test";
import { expect as visible } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { chmodSync, unlinkSync, writeFileSync } from "node:fs";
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

test("AP-SIM-GIT-POSTCONDITION", async () => {
  const f = await pendingApproval(); await recoverInterruptedRuns(f.runtime);
  const status = await getDocumentationGitStatus(f.runtime, f.item.id);
  expect(status.blockers).toEqual([]);
  const path = "docs/order/work-items/" + f.item.id + "/readiness-review.md";
  const hook = join(f.item.repositoryRoot, ".git/hooks/pre-commit");
  writeFileSync(hook, "#!/bin/sh\nprintf '\\nHook-altered governed bytes.\\n' >> '" + path + "'\ngit add -- '" + path + "'\n");
  chmodSync(hook, 0o755);
  const head = status.headCommit;
  const expectedPaths = status.paths.map(v => ({ repositoryPath: v.repositoryPath, sha256: v.workingTreeSha256 }));
  await expect(commitDocumentation(f.runtime, f.item.id, {
    expectedHeadCommit: head, expectedPaths,
  })).rejects.toThrow(/COMMIT_VERIFICATION_FAILED|committed documentation bytes|documentation postimage/);
  const committed = execFileSync("git", ["-C", f.item.repositoryRoot, "rev-parse", "HEAD"]).toString().trim();
  expect(committed).not.toBe(head);
  expect(execFileSync("git", ["-C", f.item.repositoryRoot, "show", "HEAD:" + path]).toString()).toContain("Hook-altered governed bytes.");
}, 45_000);

test("AP-SIM-GIT-DELETION", async () => {
  const f = await pendingApproval(); await recoverInterruptedRuns(f.runtime);
  const initial = await getDocumentationGitStatus(f.runtime, f.item.id);
  await commitDocumentation(f.runtime, f.item.id, { expectedHeadCommit: initial.headCommit,
    expectedPaths: initial.paths.map(p => ({ repositoryPath: p.repositoryPath, sha256: p.workingTreeSha256 })) });
  const path = "docs/order/work-items/" + f.item.id + "/.order-archived";
  writeFileSync(join(f.item.repositoryRoot, path), "Previously committed archive marker.\n");
  execFileSync("git", ["-C", f.item.repositoryRoot, "add", "--", path]);
  execFileSync("git", ["-C", f.item.repositoryRoot, "commit", "-qm", "Fixture tracked archive marker"]);
  unlinkSync(join(f.item.repositoryRoot, path));
  const status = await getDocumentationGitStatus(f.runtime, f.item.id);
  expect(status.blockers).toEqual([]);
  expect(status.paths.find(p => p.repositoryPath === path)?.state).toBe("DELETED");
  const commit = await commitDocumentation(f.runtime, f.item.id, { expectedHeadCommit: status.headCommit,
    expectedPaths: status.paths.filter(p => p.state === "DELETED").map(p => ({ repositoryPath: p.repositoryPath, sha256: null })) });
  expect(commit).not.toBe(status.headCommit);
  expect(execFileSync("git", ["-C", f.item.repositoryRoot, "ls-tree", "-r", "--name-only", "HEAD", "--", path]).toString()).toBe("");
}, 55_000);

test("AP-SIM-GIT-READBACK", async () => {
  const f = await pendingApproval(); await recoverInterruptedRuns(f.runtime);
  const status = await getDocumentationGitStatus(f.runtime, f.item.id);
  expect(status.blockers).toEqual([]);
  const path = "docs/order/work-items/" + f.item.id + "/readiness-review.md";
  const hook = join(f.item.repositoryRoot, ".git/hooks/post-commit");
  writeFileSync(hook, "#!/bin/sh\nblob=$(git rev-parse HEAD:" + path + ")\nfirst=$(printf '%s' \"$blob\" | cut -c1-2)\nrest=$(printf '%s' \"$blob\" | cut -c3-)\nrm -f .git/objects/\"$first\"/\"$rest\"\n");
  chmodSync(hook, 0o755);
  const before = status.headCommit, expected = status.paths.map(p => ({ repositoryPath: p.repositoryPath, sha256: p.workingTreeSha256 }));
  await expect(commitDocumentation(f.runtime, f.item.id, { expectedHeadCommit: before, expectedPaths: expected })).rejects.toThrow();
  const head = execFileSync("git", ["-C", f.item.repositoryRoot, "rev-parse", "HEAD"]).toString().trim();
  expect(head).not.toBe(before);
  expect(() => execFileSync("git", ["-C", f.item.repositoryRoot, "cat-file", "-e", "HEAD:" + path], { stdio: "pipe" })).toThrow();
}, 55_000);

test("AP-SIM-GIT-IDENTITY", async () => {
  const f = await pendingApproval(); await recoverInterruptedRuns(f.runtime);
  const initial = await getDocumentationGitStatus(f.runtime, f.item.id);
  expect(initial.blockers).toEqual([]);
  execFileSync("git", ["-C", f.item.repositoryRoot, "config", "--local", "--unset", "user.name"]);
  const observed = await getDocumentationGitStatus(f.runtime, f.item.id);
  expect(observed.blockers).toContain("MISSING_GIT_IDENTITY");
  expect(observed.headCommit).toBe(initial.headCommit);
  const before = execFileSync("git", ["-C", f.item.repositoryRoot, "rev-parse", "HEAD"]).toString().trim();
  await expect(commitDocumentation(f.runtime, f.item.id, { expectedHeadCommit: observed.headCommit,
    expectedPaths: observed.paths.map(p => ({ repositoryPath: p.repositoryPath, sha256: p.workingTreeSha256 })) }))
    .rejects.toThrow(/MISSING_GIT_IDENTITY/);
  expect(execFileSync("git", ["-C", f.item.repositoryRoot, "rev-parse", "HEAD"]).toString().trim()).toBe(before);
}, 45_000);
