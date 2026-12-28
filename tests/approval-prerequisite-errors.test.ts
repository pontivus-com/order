import { expect, test } from "bun:test";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { recoverInterruptedRuns, getDocumentationGitStatus, commitDocumentation, computeSignoffPackage } from "../src/daemon/coordinator.ts";
import { loadApprovalsForWorkItem, loadWorkItem, storeArtifactDependency, loadArtifactDependencyEdgesForOwners } from "../src/shell/sqlite.ts";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";
import { reachReadiness } from "./stage-readiness-repair.test.ts";

test("AP-SIM-PREREQUISITES", async () => {
  const f = await pendingApproval(), base = f.origin + "/api/work-items/" + f.item.id;
  await recoverInterruptedRuns(f.runtime);
  const status = await getDocumentationGitStatus(f.runtime, f.item.id);
  await commitDocumentation(f.runtime, f.item.id, {
    expectedHeadCommit: status.headCommit,
    expectedPaths: status.paths.map(v => ({ repositoryPath: v.repositoryPath, sha256: v.workingTreeSha256 })),
  });
  const packageResponse = await f.page.request.get(base + "/signoff-package");
  expect(packageResponse.ok()).toBe(true);
  const pkg = await packageResponse.json() as { packageHash: string };
  const sourcePath = join(f.item.repositoryRoot, f.item.sourcePath), before = readFileSync(sourcePath);
  writeFileSync(sourcePath, Buffer.concat([before, Buffer.from("\n\nSource reconciliation is required.\n")]));
  const changed = await f.page.request.get(base + "/signoff-package");
  expect(changed.status()).toBe(409);
  expect(await changed.json()).toMatchObject({ code: "CURRENT_STATE_CONFLICT", sourceDiagnostic: null, staleAuthorityOwner: null });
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
  const status = await getDocumentationGitStatus(f.runtime, f.item.id);
  expect(status.blockers).toEqual([]);
  expect(status.paths.some(v => v.state === "MODIFIED" || v.state === "UNTRACKED")).toBe(true);
  const before = loadApprovalsForWorkItem(f.runtime.database, f.item.id);
  const refused = await f.page.request.get(base + "/signoff-package");
  expect(refused.status()).toBe(409);
  expect(loadApprovalsForWorkItem(f.runtime.database, f.item.id)).toEqual(before);
  expect(await refused.json()).toMatchObject({
    code: "DOCUMENTATION_COMMIT_REQUIRED", sourceDiagnostic: null, staleAuthorityOwner: null,
  });
}, 35_000);

test("AP-SIM-PREREQ-MIXED", async () => {
  const f = await pendingApproval(), base = f.origin + "/api/work-items/" + f.item.id;
  await recoverInterruptedRuns(f.runtime);
  const status = await getDocumentationGitStatus(f.runtime, f.item.id);
  await commitDocumentation(f.runtime, f.item.id, {
    expectedHeadCommit: status.headCommit,
    expectedPaths: status.paths.map(v => ({ repositoryPath: v.repositoryPath, sha256: v.workingTreeSha256 })),
  });
  appendFileSync(join(f.item.repositoryRoot, "pontivus-order.toml"), "\n# Uncommitted required project material.\n");
  const approvals = loadApprovalsForWorkItem(f.runtime.database, f.item.id);
  const result = await f.page.request.get(base + "/signoff-package", { timeout: 8_000 });
  expect(result.status()).toBe(409);
  expect(await result.json()).toMatchObject({ code: "SIGNOFF_BASELINE_CONFLICT", sourceDiagnostic: null, staleAuthorityOwner: null });
  expect(loadApprovalsForWorkItem(f.runtime.database, f.item.id)).toEqual(approvals);
}, 45_000);

test("AP-SIM-PREREQ-INTEGRITY", async () => {
  const f = await pendingApproval(), base = f.origin + "/api/work-items/" + f.item.id;
  await recoverInterruptedRuns(f.runtime);
  const status = await getDocumentationGitStatus(f.runtime, f.item.id);
  await commitDocumentation(f.runtime, f.item.id, {
    expectedHeadCommit: status.headCommit,
    expectedPaths: status.paths.map(v => ({ repositoryPath: v.repositoryPath, sha256: v.workingTreeSha256 })),
  });
  const pkg = await computeSignoffPackage(f.runtime, f.item.id);
  storeArtifactDependency(f.runtime.database, pkg.plan.id, pkg.r3.id);
  expect(loadArtifactDependencyEdgesForOwners(f.runtime.database, [pkg.plan.id])).toContainEqual([pkg.plan.id, pkg.r3.id]);
  const original = loadApprovalsForWorkItem(f.runtime.database, f.item.id);
  const result = await f.page.request.get(base + "/signoff-package", { timeout: 8_000 });
  expect(result.status()).toBe(500);
  expect(await result.json()).toMatchObject({ code: "INTERNAL_ERROR", sourceDiagnostic: null, staleAuthorityOwner: null });
  expect(loadApprovalsForWorkItem(f.runtime.database, f.item.id)).toEqual(original);
}, 45_000);

test("AP-SIM-PREREQ-INVALID", async () => {
  const f = await fixture(), base = f.origin + "/api/work-items/" + f.item.id;
  const task = { id: "uat-task", objective: "Create uat-output.txt containing ready", dependsOn: [],
    scope: ["uat-output.txt"], exclusions: [], acceptanceRefs: ["uat-criterion"],
    criterionProofs: [{ acceptanceRef: "uat-criterion", targets: [{ kind: "GATE", id: "uat-gate" }] }],
    changeSurface: ["uat-output.txt"], gateIds: ["uat-gate"], authorityRefs: ["unregistered-human-reference"], concernIds: ["uat-concern"] };
  f.installReply((turn, context) => journeyReply(f.runtime, f.item, turn, context, [task]));
  const run = await reachReadiness(f, true);
  await pendingApproval({ f, run }); await recoverInterruptedRuns(f.runtime);
  const status = await getDocumentationGitStatus(f.runtime, f.item.id);
  await commitDocumentation(f.runtime, f.item.id, {
    expectedHeadCommit: status.headCommit,
    expectedPaths: status.paths.map(v => ({ repositoryPath: v.repositoryPath, sha256: v.workingTreeSha256 })),
  });
  const before = loadApprovalsForWorkItem(f.runtime.database, f.item.id);
  const response = await f.page.request.get(base + "/signoff-package", { timeout: 10_000 });
  expect(response.status()).toBe(409);
  expect(await response.json()).toMatchObject({ code: "SIGNOFF_PACKAGE_INVALID", sourceDiagnostic: null, staleAuthorityOwner: null });
  expect(loadApprovalsForWorkItem(f.runtime.database, f.item.id)).toEqual(before);
}, 50_000);
