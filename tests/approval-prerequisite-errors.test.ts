import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { recoverInterruptedRuns, computeSignoffPackage } from "../src/daemon/coordinator.ts";
import { loadApprovalsForWorkItem, loadWorkItem, storeArtifactDependency, loadArtifactDependencyEdgesForOwners } from "../src/shell/sqlite.ts";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";
import { reachReadiness } from "./stage-readiness-repair.test.ts";


const reviewedContract = async () => {
  const f = await fixture(), { item, runtime } = f, root = item.repositoryRoot;
  const manifest = join(root, "pontivus-order.toml"), contract = join(root, "docs/contract.md");
  writeFileSync(manifest, readFileSync(manifest, "utf8").replace("p6 = []", 'p6 = ["docs/contract.md"]')
    .replace('authority = ["docs/criterion.md"]', 'authority = ["docs/criterion.md", "docs/contract.md"]'));
  writeFileSync(contract, "Reviewed contract\n");
  execFileSync("git", ["-C", root, "add", "pontivus-order.toml", "docs/contract.md"]);
  execFileSync("git", ["-C", root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "Reviewed P6"]);
  f.installReply((turn, context) => journeyReply(runtime, item, turn, context));
  await pendingApproval({ f, run: await reachReadiness(f, true) });
  await recoverInterruptedRuns(runtime);
  const base = f.origin + "/api/work-items/" + item.id;
  return { f, base, contract };
};

test("AP-SIM-PREREQUISITES", async () => {
  const { f, base, contract } = await reviewedContract();
  const packageResponse = await f.page.request.get(base + "/signoff-package");
  expect(packageResponse.ok()).toBe(true);
  const pkg = await packageResponse.json() as { packageHash: string };
  writeFileSync(contract, "Changed after Readiness\n");
  const stale = await f.page.request.get(base + "/signoff-package");
  expect(stale.status()).toBe(409);
  expect(await stale.json()).toMatchObject({ code: "STALE_AUTHORITY", staleAuthorityOwner: "DESIGN" });
  expect(loadApprovalsForWorkItem(f.runtime.database, f.item.id)).toEqual([]);
  writeFileSync(contract, "Reviewed contract\n");
  const original=await (await f.page.request.get(base+"/source")).json();
  const update=await f.page.request.put(base+"/source",{headers:{Origin:f.origin},data:{expectedBaseRevisionId:f.item.sourceRevisionId,content:{...original.content,body:{outcome:"New reviewed intent"}}}});
  expect(update.ok(),await update.text()).toBe(true);
  const changed = await f.page.request.get(base + "/signoff-package");
  expect(changed.status()).toBe(409);
  expect(await changed.json()).toMatchObject({ code: "CURRENT_STATE_CONFLICT", staleAuthorityOwner: null });
  const refused = await f.page.request.post(base + "/signoff", {
    headers: { Origin: f.origin }, data: { expectedPackageHash: pkg.packageHash, approvedBy: "Operator" },
  });
  expect(refused.status()).toBe(409);
  expect(loadApprovalsForWorkItem(f.runtime.database, f.item.id)).toEqual([]);
  expect(loadWorkItem(f.runtime.database, f.item.id).stage).toBe("AWAITING_SIGNOFF");
}, 35_000);

test("AP-SIM-PREREQ-DOCUMENTATION", async () => {
  const f = await pendingApproval(), base = f.origin + "/api/work-items/" + f.item.id;
  await recoverInterruptedRuns(f.runtime);
  const head=execFileSync("git",["-C",f.item.repositoryRoot,"rev-parse","HEAD"]).toString().trim();
  const pkg=await f.page.request.get(base+"/signoff-package");
  expect(pkg.ok()).toBe(true); expect(await pkg.json()).toMatchObject({baselineCommit:head});
  expect(execFileSync("git",["-C",f.item.repositoryRoot,"status","--porcelain"]).toString()).toBe("");
  expect(loadApprovalsForWorkItem(f.runtime.database,f.item.id)).toEqual([]);
}, 45_000);

test("AP-SIM-PREREQ-INTEGRITY", async () => {
  const f = await pendingApproval(), base = f.origin + "/api/work-items/" + f.item.id;
  const pkg = await computeSignoffPackage(f.runtime, f.item.id), db=f.runtime.database;
  const edges=()=>loadArtifactDependencyEdgesForOwners(db,[pkg.r3.id,pkg.plan.id]), before=edges();
  expect(before).toContainEqual([pkg.r3.id,pkg.plan.id]);
  expect(()=>storeArtifactDependency(db,pkg.plan.id,pkg.r3.id)).toThrow();
  expect(edges()).toEqual(before);
  const result=await f.page.request.get(base+"/signoff-package");
  expect(result.ok()).toBe(true); expect((await result.json()).packageHash).toBe(pkg.packageHash);
  expect(loadApprovalsForWorkItem(db,f.item.id)).toEqual([]);
}, 45_000);

test("AP-SIM-PREREQ-INVALID", async () => {
  const f = await fixture(), db = f.runtime.database, base = f.origin + "/api/work-items/" + f.item.id;
  const task = { id: "uat-task", objective: "Create uat-output.txt containing ready", dependsOn: [],
    scope: ["uat-output.txt"], exclusions: [], acceptanceRefs: ["uat-criterion"], changeSurface: ["uat-output.txt"],
    gateIds: ["uat-gate"], authorityRefs: ["uat-criterion"], concernIds: ["uat-concern"] };
  f.installReply((turn, context) => journeyReply(f.runtime, f.item, turn, context, [task]));
  const run = await reachReadiness(f, true);
  await pendingApproval({ f, run }); await recoverInterruptedRuns(f.runtime);
  expect(loadWorkItem(db, f.item.id).stage).toBe("AWAITING_SIGNOFF");
  const approvals = loadApprovalsForWorkItem(db, f.item.id);
  const response = await f.page.request.get(base + "/signoff-package", { timeout: 10_000 });
  expect(loadApprovalsForWorkItem(db, f.item.id)).toEqual(approvals);
  expect(response.status()).toBe(409);
  expect(await response.json()).toMatchObject({ code: "SIGNOFF_PACKAGE_INVALID", staleAuthorityOwner: null });
}, 55_000);

test("AP-SIM-PREREQ-BASELINE", async () => {
  const f = await pendingApproval(), base = f.origin + "/api/work-items/" + f.item.id, project = f.item.repositoryRoot;
  await recoverInterruptedRuns(f.runtime);
  const required = "scripts/check-output.sh";
  execFileSync("git", ["-C", project, "rm", "--cached", "--", required]);
  execFileSync("git", ["-C", project, "commit", "-qm", "Fixture required project material absent from HEAD"]);
  expect(readFileSync(join(project, required), "utf8")).toContain("uat-output.txt");
  const before = loadApprovalsForWorkItem(f.runtime.database, f.item.id);
  const response = await f.page.request.get(base + "/signoff-package", { timeout: 8_000 });
  expect(loadApprovalsForWorkItem(f.runtime.database, f.item.id)).toEqual(before);
  expect(response.status()).toBe(409);
  expect(await response.json()).toMatchObject({ code: "SIGNOFF_BASELINE_CONFLICT", staleAuthorityOwner: null });
}, 55_000);
