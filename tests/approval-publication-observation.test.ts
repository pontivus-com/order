import { expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { recoverInterruptedRuns, getDocumentationGitStatus, commitDocumentation } from "../src/daemon/coordinator.ts";
import { loadRunEvents, loadRunsForWorkItem, loadWorkItemDecisions, storeRunEvent } from "../src/shell/sqlite.ts";
import { startStageRun } from "../src/daemon/stage.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";
import { reachReadiness } from "./stage-readiness-repair.test.ts";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";

test("AP-SIM-PUBLICATION-READ", async () => {
  const f = await pendingApproval(), base = f.origin + "/api/work-items/" + f.item.id;
  const run = loadRunsForWorkItem(f.runtime.database, f.item.id).findLast(v => v.stage === "R3")!;
  const events = loadRunEvents(f.runtime.database, run.id), decisions = loadWorkItemDecisions(f.runtime.database, f.item.id);
  const target = join(f.item.repositoryRoot, "docs/order/work-items", f.item.id, "readiness-review.md");
  const before = readFileSync(target);
  const results = await Promise.all(["", "/artifacts?expectedPackageHash=sha256:" + "0".repeat(64)].map(async (suffix) => {
    try {
      const response = await f.page.request.get(base + "/signoff-package" + suffix, { timeout: 5_000 });
      return [response.status(), (await response.json()).code];
    } catch { return [0, "OBSERVATION_UNAVAILABLE"]; }
  }));
  expect(loadRunEvents(f.runtime.database, run.id)).toEqual(events);
  expect(loadWorkItemDecisions(f.runtime.database, f.item.id)).toEqual(decisions);
  expect(readFileSync(target)).toEqual(before);
  expect(results).toEqual([[409, "READINESS_PUBLICATION_PENDING"], [409, "READINESS_PUBLICATION_PENDING"]]);
}, 40_000);

test("AP-SIM-PUBLICATION-RECOVERY", async () => {
  const f = await pendingApproval(), db = f.runtime.database;
  const run = loadRunsForWorkItem(db, f.item.id).findLast(v => v.stage === "R3")!;
  await recoverInterruptedRuns(f.runtime);
  const once = loadRunEvents(db, run.id);
  expect(once.filter(v => v.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED")).toHaveLength(1);
  const target = join(f.item.repositoryRoot, "docs/order/work-items", f.item.id, "readiness-review.md");
  const inode = statSync(target).ino;
  await recoverInterruptedRuns(f.runtime);
  expect(loadRunEvents(db, run.id)).toEqual(once);
  expect(statSync(target).ino).toBe(inode);
  const status = await getDocumentationGitStatus(f.runtime, f.item.id);
  await commitDocumentation(f.runtime, f.item.id, {
    expectedHeadCommit: status.headCommit,
    expectedPaths: status.paths.map(v => ({ repositoryPath: v.repositoryPath, sha256: v.workingTreeSha256 })),
  });
  expect((await f.page.request.get(f.origin + "/api/work-items/" + f.item.id + "/signoff-package")).ok()).toBe(true);
}, 35_000);

test("AP-SIM-PUBLICATION-CONFLICT", async () => {
  const f = await pendingApproval(), db = f.runtime.database, base = f.origin + "/api/work-items/" + f.item.id;
  const run = loadRunsForWorkItem(db, f.item.id).findLast(v => v.stage === "R3")!;
  const history = loadRunEvents(db, run.id), decisions = loadWorkItemDecisions(db, f.item.id);
  const target = join(f.item.repositoryRoot, "docs/order/work-items", f.item.id, "readiness-review.md");
  writeFileSync(target, "Foreign, incompatible publication custody.\n");
  const result = await f.page.request.get(base + "/signoff-package", { timeout: 8_000 });
  expect(loadRunEvents(db, run.id)).toEqual(history);
  expect(loadWorkItemDecisions(db, f.item.id)).toEqual(decisions);
  expect(readFileSync(target, "utf8")).toBe("Foreign, incompatible publication custody.\n");
  expect(result.status()).toBe(409);
  expect(await result.json()).toMatchObject({
    code: "READINESS_PUBLICATION_CONFLICT", sourceDiagnostic: null, staleAuthorityOwner: null,
  });
}, 45_000);

const interruptedNewFile = async () => {
  const f = await fixture(), { item, runtime } = f;
  const target = join(item.repositoryRoot, "docs/order/work-items", item.id, "readiness-review.md");
  f.installReply((turn, context) => {
    const reply = journeyReply(runtime, item, turn, context) as { tag: string }[];
    if (!context.prompt.includes("Order lifecycle stage: R3")) return reply;
    if (existsSync(target)) return [reply.at(-1)!];
    return reply.map(event => event.tag === "ARTIFACT_PROPOSAL_CREATED" ? { ...event, baseSha256: null } : event);
  });
  const prior = await reachReadiness(f);
  unlinkSync(target);
  const run = await startStageRun(runtime, item.id, {
    mode: "INTERACTIVE", continueFromRunId: prior.id, expectedAdoptedArtifactRefId: null,
  });
  await runtime.stageTurnTasks.get(run.id);
  while (runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  await pendingApproval({ f, run });
  const events = loadRunEvents(runtime.database, run.id);
  const proposal = events.find(entry => entry.event.tag === "ARTIFACT_PROPOSAL_CREATED")!;
  if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED" || !("content" in proposal.event)) throw Error("Missing postimage");
  expect(proposal.event.baseSha256).toBeNull();
  return { ...f, run, target, proposal, content: proposal.event.content };
};

const stagePrefix = (f: Awaited<ReturnType<typeof interruptedNewFile>>) => {
  const db = f.runtime.database, events = loadRunEvents(db, f.run.id);
  const receipt = loadWorkItemDecisions(db, f.item.id).at(-1)!;
  const id = "event_" + crypto.randomUUID();
  storeRunEvent(db, { id, runId: f.run.id, sequence: events.at(-1)!.sequence + 1, occurredAt: new Date().toISOString(),
    event: { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: f.proposal.id, stageDecisionEventId: receipt.id,
      baseGitMode: null, postimageSha256: "sha256:" + new Bun.CryptoHasher("sha256").update(f.content).digest("hex") } });
  const sibling = join(dirname(f.target), ".order-write-" + id + ".tmp");
  writeFileSync(sibling, f.content.slice(0, 12), { mode: 0o600, flag: "wx" });
  return sibling;
};

test("AP-SIM-PUBLICATION-STAGING", async () => {
  const f = await pendingApproval(), db = f.runtime.database, base = f.origin + "/api/work-items/" + f.item.id;
  const run = loadRunsForWorkItem(db, f.item.id).findLast(v => v.stage === "R3")!;
  const before = loadRunEvents(db, run.id), decisions = loadWorkItemDecisions(db, f.item.id);
  const target = join(f.item.repositoryRoot, "docs/order/work-items", f.item.id, "readiness-review.md");
  const proposal = before.find(entry => entry.event.tag === "ARTIFACT_PROPOSAL_CREATED")!;
  expect(decisions.at(-1)?.event).toMatchObject({ tag: "STAGE_DECISION_RECORDED", decision: { tag: "ACCEPT", target: { tag: "PROPOSAL", proposalEventId: proposal.id } } });
  expect(proposal.event).toMatchObject({ tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: "docs/order/work-items/" + f.item.id + "/readiness-review.md",
    baseSha256: "sha256:" + new Bun.CryptoHasher("sha256").update(readFileSync(target)).digest("hex") });
  unlinkSync(target);
  expect(existsSync(target)).toBe(false);
  const result = await f.page.request.get(base + "/signoff-package", { timeout: 8_000 });
  expect(loadRunEvents(db, run.id)).toEqual(before);
  expect(loadWorkItemDecisions(db, f.item.id)).toEqual(decisions);
  expect(existsSync(target)).toBe(false);
  expect(result.status()).toBe(409);
  expect(await result.json()).toMatchObject({ code: "READINESS_PUBLICATION_CONFLICT", sourceDiagnostic: null, staleAuthorityOwner: null });
  const fresh = await interruptedNewFile(), sibling = stagePrefix(fresh);
  const pending = await fresh.page.request.get(fresh.origin + "/api/work-items/" + fresh.item.id + "/signoff-package");
  expect([pending.status(), (await pending.json()).code]).toEqual([409, "READINESS_PUBLICATION_PENDING"]);
  expect(existsSync(fresh.target)).toBe(false);
  expect(readFileSync(sibling, "utf8")).toBe(fresh.content.slice(0, 12));
  await recoverInterruptedRuns(fresh.runtime);
  expect([readFileSync(fresh.target, "utf8"), existsSync(sibling)]).toEqual([fresh.content, false]);
}, 45_000);

test("AP-SIM-PUBLICATION-UNKNOWN", async () => {
  const f = await pendingApproval(), db = f.runtime.database, base = f.origin + "/api/work-items/" + f.item.id;
  const run = loadRunsForWorkItem(db, f.item.id).findLast(v => v.stage === "R3")!;
  const before = loadRunEvents(db, run.id), decisions = loadWorkItemDecisions(db, f.item.id);
  const target = join(f.item.repositoryRoot, "docs/order/work-items", f.item.id, "readiness-review.md");
  const bytes = readFileSync(target); chmodSync(target, 0);
  expect(() => readFileSync(target)).toThrow();
  const response = await f.page.request.get(base + "/signoff-package", { timeout: 8_000 });
  chmodSync(target, 0o644);
  expect(readFileSync(target)).toEqual(bytes);
  expect(loadRunEvents(db, run.id)).toEqual(before);
  expect(loadWorkItemDecisions(db, f.item.id)).toEqual(decisions);
  expect(response.status()).toBeGreaterThanOrEqual(400);
  expect(["READINESS_PUBLICATION_PENDING", "READINESS_PUBLICATION_CONFLICT"]).not.toContain((await response.json()).code);
}, 55_000);
