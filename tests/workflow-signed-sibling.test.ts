import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect as pwExpect } from "@playwright/test";
import type { ExecutionTask, Run, WorkItem } from "../src/core/contracts.ts";
import { loadWorkItem } from "../src/shell/sqlite.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";

test("WF-J04 signed sibling block does not stop eligible work", async () => {
  const f = await fixture(true), { runtime, item, page, origin } = f;
  const tasks = [{ id: "blocked-task", objective: "Create blocked.txt containing ready", dependsOn: [], scope: ["blocked.txt"], exclusions: [], acceptanceRefs: ["blocked-criterion"], changeSurface: ["blocked.txt"], gateIds: ["blocked-gate"], authorityRefs: ["blocked-criterion"], concernIds: ["blocked-concern"] },
    { id: "noop-task", objective: "Preserve ready uat-output.txt", dependsOn: [], scope: ["uat-output.txt"], exclusions: [], acceptanceRefs: ["uat-criterion"], changeSurface: ["uat-output.txt"], gateIds: ["uat-gate"], authorityRefs: ["uat-criterion"], concernIds: ["uat-concern"] }]; let prerequisiteReady = false;
  f.installReply(async (turn, context) => {
    if (!context.prompt.includes("For role BUILDER, only these event tags")) return journeyReply(runtime, item, turn, context, tasks);
    const selected = JSON.parse(context.prompt.match(/^ExecutionTask: (.+)$/m)?.[1] ?? "null") as { planTaskId?: string } | null;
    if (selected?.planTaskId === "noop-task") { await Bun.sleep(1500); return [{ tag: "TASK_ALREADY_SATISFIED", summary: "Committed output already contains ready" }]; } if (!prerequisiteReady) return [{ tag: "STAGE_BLOCKED", reason: "External prerequisite unavailable", owningStage: "EXECUTION" }];
    if (turn === 1) { writeFileSync(join(context.workspace, "blocked.txt"), "ready\n"); return [{ tag: "GATE_CHECKPOINT_REQUESTED", gateId: "blocked-gate" }]; } return [{ tag: "AGENT_MESSAGE_FINAL", text: "Created blocked.txt", evidence: [] }];
  });
  await page.getByRole("button", { name: "Start Research" }).click(); for (const [stage, next] of [["R1", "R2"], ["R2", "DESIGN"], ["DESIGN", "PLAN"], ["PLAN", "R3"], ["R3", "AWAITING_SIGNOFF"]] as const) {
    await pwExpect.poll(async () => { const runs = await (await page.request.get(`${origin}/api/work-items/${item.id}/runs`)).json() as Run[], current = runs.findLast(run => run.stage === stage); if (!current) return false; const events = await (await page.request.get(`${origin}/api/runs/${current.id}/events`)).json() as { event: { tag: string } }[]; return events.some(entry => entry.event.tag === "AGENT_MESSAGE_FINAL"); }, { timeout: 15_000 }).toBe(true);
    await pwExpect(page.getByText("Working draft")).toBeVisible({ timeout: 15_000 }); await pwExpect(page.getByTestId("stage-decision-accept")).toBeVisible({ timeout: 15_000 }); await page.getByTestId("stage-decision-accept").click();
    await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.stage, { timeout: 15_000 }).toBe(next);
  }
  await pwExpect.poll(async () => { const runs = await (await page.request.get(`${origin}/api/work-items/${item.id}/runs`)).json() as Run[], r3 = runs.findLast(run => run.stage === "R3"); if (r3?.status !== "COMPLETED") return false; const events = await (await page.request.get(`${origin}/api/runs/${r3.id}/events`)).json() as { event: { tag: string; disposition?: string } }[]; return events.some(entry => entry.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && entry.event.disposition === "ADOPTED"); }, { timeout: 10_000 }).toBe(true);
  const git = await (await page.request.get(`${origin}/api/work-items/${item.id}/documentation-git-status`)).json() as { headCommit: string; paths: { repositoryPath: string; workingTreeSha256: string | null }[] }; const committed = await page.request.post(`${origin}/api/work-items/${item.id}/documentation-commit`, { headers: { Origin: origin }, data: { expectedHeadCommit: git.headCommit, expectedPaths: git.paths.map(({ repositoryPath, workingTreeSha256 }) => ({ repositoryPath, sha256: workingTreeSha256 })) } }); if (!committed.ok()) throw new Error(`documentation commit ${committed.status()}: ${await committed.text()}`);
  const pkg = await page.request.get(`${origin}/api/work-items/${item.id}/signoff-package`); if (!pkg.ok()) throw new Error(`signoff package ${pkg.status()}: ${await pkg.text()}`); const signed = await page.request.post(`${origin}/api/work-items/${item.id}/signoff`, { headers: { Origin: origin }, data: { expectedPackageHash: (await pkg.json()).packageHash, approvedBy: "uat-human" } }); expect(signed.ok()).toBe(true);
  await pwExpect.poll(async () => { const states = await (await page.request.get(`${origin}/api/work-items/${item.id}/tasks`)).json() as ExecutionTask[]; return states.some(task => task.state === "BLOCKED") && states.some(task => task.state === "RUNNING"); }, { timeout: 15_000 }).toBe(true); expect(loadWorkItem(runtime.database, item.id)).toMatchObject({ stage: "EXECUTION", status: "ACTIVE" });
  await pwExpect.poll(async () => (await (await page.request.get(`${origin}/api/work-items/${item.id}/tasks`)).json() as ExecutionTask[]).find(task => task.planTaskId === "noop-task")?.state, { timeout: 15_000 }).toBe("ALREADY_SATISFIED"); await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.status, { timeout: 15_000 }).toBe("BLOCKED");
  const before = await (await page.request.get(`${origin}/api/work-items/${item.id}/tasks`)).json() as ExecutionTask[], blocked = before.find(task => task.state === "BLOCKED")!, noop = before.find(task => task.state === "ALREADY_SATISFIED")!; const runs = await (await page.request.get(`${origin}/api/work-items/${item.id}/runs`)).json() as Run[], blockedRun = runs.findLast(run => run.executionTaskId === blocked.id)!;
  prerequisiteReady = true; const resumed = await page.request.post(`${origin}/api/work-items/${item.id}/resume`, { headers: { Origin: origin }, data: { executionTaskId: blocked.id, expectedApprovalId: blocked.approvalId, expectedRunId: blockedRun.id } }); expect(resumed.ok()).toBe(true);
  await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.stage, { timeout: 45_000 }).toBe("COMPLETE");
  const after = await (await page.request.get(`${origin}/api/work-items/${item.id}/tasks`)).json() as ExecutionTask[]; expect(after.find(task => task.id === noop.id)?.state).toBe("ALREADY_SATISFIED"); expect(after.find(task => task.id === blocked.id)?.state).toBe("CANDIDATE_DONE");
}, 120_000);
