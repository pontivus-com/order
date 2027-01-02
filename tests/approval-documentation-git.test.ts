import { expect, test } from "bun:test";
import { expect as visible } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";

const reviewed = async () => {
  const f=await pendingApproval(), root=f.item.repositoryRoot, base=f.origin+"/api/work-items/"+f.item.id;
  const git=(...args:string[])=>execFileSync("git",["-C",root,...args]).toString().trim();
  const response=await f.page.request.get(base+"/signoff-package");
  expect(response.ok(),await response.text()).toBe(true);
  const {baselineCommit,packageHash}=await response.json();
  expect(baselineCommit).toBe(git("rev-parse","HEAD"));
  expect(existsSync(join(root,"docs/order/work-items"))).toBe(false);
  return {...f,root,base,git,packageHash,baselineCommit};
};
const refuseStaleApproval = async ({page,base,origin,packageHash}:Awaited<ReturnType<typeof reviewed>>) => {
  const response=await page.request.post(base+"/signoff",{headers:{Origin:origin},data:{expectedPackageHash:packageHash,approvedBy:"Operator"}});
  expect(response.status()).toBe(409);
  expect(await (await page.request.get(base+"/approvals")).json()).toEqual([]);
};

test("AP-SIM-GIT-TOOLBAR", async () => {
  const {page,root,git,baselineCommit}=await reviewed();
  writeFileSync(join(root,"unrelated.txt"),"Unrelated index entry\n");
  git("add","--","unrelated.txt");
  await page.reload();
  await visible(page.getByTestId("review-workspace")).toBeVisible({timeout:10000});
  await visible(page.getByTestId("document-git-controls")).toHaveCount(0);
  await visible(page.getByRole("button",{name:"Save documentation to Git"})).toHaveCount(0);
  expect(git("status","--porcelain","--","unrelated.txt")).toBe("A  unrelated.txt");
  expect(git("rev-parse","HEAD")).toBe(baselineCommit);
},45000);

test("AP-SIM-GIT-SETTLEMENT", async () => {
  const f=await reviewed();
  writeFileSync(join(f.root,"unrelated.txt"),"Independent commit\n");
  f.git("add","unrelated.txt"); f.git("commit","-qm","Independent commit");
  await refuseStaleApproval(f);
  const current=await (await f.page.request.get(f.base+"/signoff-package")).json();
  expect(current.baselineCommit).toBe(f.git("rev-parse","HEAD"));
  expect(current.baselineCommit).not.toBe(f.baselineCommit);
  expect(current.packageHash).not.toBe(f.packageHash);
},45000);

test("AP-SIM-GIT-POSTCONDITION", async () => {
  const f=await reviewed(), path="docs/criterion.md";
  writeFileSync(join(f.root,path),"Changed permanent criterion.\n");
  f.git("commit","-qm","Change governed authority","--",path);
  await refuseStaleApproval(f);
  expect(f.git("show","HEAD:"+path)).toBe("Changed permanent criterion.");
  expect(f.git("status","--porcelain")).toBe("");
},45000);

test("AP-SIM-GIT-DELETION", async () => {
  const f=await reviewed(), path="docs/criterion.md";
  unlinkSync(join(f.root,path));
  await refuseStaleApproval(f);
  expect(f.git("status","--porcelain","--",path)).toBe("D docs/criterion.md");
  expect(f.git("rev-parse","HEAD")).toBe(f.baselineCommit);
  expect(f.git("show","HEAD:"+path)).toContain("The signed output");
},45000);

test("AP-SIM-GIT-READBACK", async () => {
  const f=await reviewed(), path="scripts/check-output.sh";
  const original=readFileSync(join(f.root,path));
  f.git("rm","--cached",path); f.git("commit","-qm","Omit required verification material");
  await refuseStaleApproval(f);
  expect(f.git("ls-tree","HEAD","--",path)).toBe("");
  expect(readFileSync(join(f.root,path))).toEqual(original);
},45000);

test("AP-SIM-GIT-IDENTITY", async () => {
  const f=await reviewed();
  f.git("config","--unset","user.name"); f.git("config","--unset","user.email");
  const result=await f.page.request.get(f.base+"/signoff-package");
  expect(result.ok()).toBe(true);
  expect(await result.json()).toMatchObject({baselineCommit:f.baselineCommit,packageHash:f.packageHash});
  expect(f.git("rev-parse","HEAD")).toBe(f.baselineCommit);
  expect(f.git("status","--porcelain")).toBe("");
},45000);
