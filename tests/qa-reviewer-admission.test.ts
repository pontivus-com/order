import { expect, test } from "bun:test";
import { expect as waitFor } from "@playwright/test";
import type { Approval, CandidateReviewEvent, ExecutionTask, Run, RunEvent } from "../src/core/contracts.ts";
import { CandidateReviewEventSchema } from "../src/core/contracts.ts";
import { pauseCoordinatorScheduler, startCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { newApprovalId, newCandidateReviewEventId, nowIsoDateTime } from "../src/shell/runtime.ts";
import { loadCandidateReviewEvents, loadWorkItem, storeCandidateReviewEvent } from "../src/shell/sqlite.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";

type Fixture = Awaited<ReturnType<typeof fixture>>;
const signedCandidate = async (f: Fixture): Promise<Approval> => {
  const { page, origin, item } = f;
  await page.getByRole("button", { name: "Start Research" }).click();
  for (const [stage, next] of [["R1", "R2"], ["R2", "DESIGN"], ["DESIGN", "PLAN"], ["PLAN", "R3"], ["R3", "AWAITING_SIGNOFF"]] as const) {
    await waitFor(page.getByTestId("stage-decision-accept")).toBeVisible({ timeout: 15_000 });
    expect(loadWorkItem(f.runtime.database, item.id)?.stage).toBe(stage);
    await page.getByTestId("stage-decision-accept").click();
    await waitFor.poll(() => loadWorkItem(f.runtime.database, item.id)?.stage, { timeout: 15_000 }).toBe(next);
  }
  await waitFor.poll(async () => {
    const runs = await (await page.request.get(`${origin}/api/work-items/${item.id}/runs`)).json() as Run[];
    const r3 = runs.findLast(run => run.stage === "R3");
    if (r3?.status !== "COMPLETED") return false;
    const events = await (await page.request.get(`${origin}/api/runs/${r3.id}/events`)).json() as RunEvent[];
    return events.some(event => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && event.event.disposition === "ADOPTED");
  }, { timeout: 15_000 }).toBe(true);
  const status = await (await page.request.get(`${origin}/api/work-items/${item.id}/documentation-git-status`)).json() as { headCommit: string; paths: { repositoryPath: string; workingTreeSha256: string | null }[] };
  const committed = await page.request.post(`${origin}/api/work-items/${item.id}/documentation-commit`, { headers: { Origin: origin }, data: { expectedHeadCommit: status.headCommit, expectedPaths: status.paths.map(path => ({ repositoryPath: path.repositoryPath, sha256: path.workingTreeSha256 })) } });
  if (!committed.ok()) throw new Error(`documentation commit refused ${committed.status()}: ${await committed.text()}`);
  const packageResponse = await page.request.get(`${origin}/api/work-items/${item.id}/signoff-package`);
  if (!packageResponse.ok()) throw new Error(`signoff package refused ${packageResponse.status()}: ${await packageResponse.text()}`);
  const { packageHash } = await packageResponse.json() as { packageHash: string };
  const signed = await page.request.post(`${origin}/api/work-items/${item.id}/signoff`, { headers: { Origin: origin }, data: { expectedPackageHash: packageHash, approvedBy: "uat-human" } });
  if (!signed.ok()) throw new Error(`signoff refused ${signed.status()}: ${await signed.text()}`);
  return await signed.json() as Approval;
};

const retainedSubmission = async (f: Fixture, approval: Approval) => {
  const { runtime, item, page, origin } = f;
  await waitFor.poll(() => loadCandidateReviewEvents(runtime.database, approval.id).some(entry => entry.event.tag === "OPENED"), { timeout: 45_000 }).toBe(true);
  const opened = loadCandidateReviewEvents(runtime.database, approval.id).find(entry => entry.event.tag === "OPENED")!;
  if (opened.event.tag !== "OPENED") throw new Error("candidate round did not open");
  const task = (await (await page.request.get(`${origin}/api/work-items/${item.id}/tasks`)).json() as ExecutionTask[])[0]!;
  const runs = await (await page.request.get(`${origin}/api/work-items/${item.id}/runs`)).json() as Run[], reviewer = runs.findLast(run => run.role === "REVIEWER")!;
  const events = await (await page.request.get(`${origin}/api/runs/${reviewer.id}/events`)).json() as RunEvent[], member = events.find(event => event.event.tag === "CANDIDATE_RECORDED")!;
  const report = CandidateReviewEventSchema.parse({ id: newCandidateReviewEventId(), approvalId: approval.id, sequence: 2, occurredAt: nowIsoDateTime(), actor: "uat-human", event: { tag: "REPORT", candidateHash: opened.event.candidateHash, taskId: task.id, candidateEventId: member.id, acceptanceRefs: ["uat-criterion"], expected: "Ready output", observed: "Needs independent review", reproduction: "Inspect the signed output", impact: "Acceptance proof", evidence: [member.id] } });
  storeCandidateReviewEvent(runtime.database, report);
  const submit = CandidateReviewEventSchema.parse({ id: newCandidateReviewEventId(), approvalId: approval.id, sequence: 3, occurredAt: nowIsoDateTime(), actor: "uat-human", event: { tag: "SUBMIT", candidateHash: opened.event.candidateHash, findingIds: [report.id] } });
  storeCandidateReviewEvent(runtime.database, submit); await startCoordinatorScheduler(runtime);
  return { task, reviewer, report, submit };
};

test("WF-Q01 QA reviewer admission records one exact REVIEW_STARTED", async () => {
  const f = await fixture(); let paused = false, replacementPrompted = false, reportId: CandidateReviewEvent["id"] | null = null;
  f.installReply(async (turn, context) => {
    if (context.prompt.includes("For role REVIEWER") && reportId === null && !paused) { pauseCoordinatorScheduler(f.runtime); paused = true; }
    if (context.prompt.includes("For role REVIEWER") && reportId !== null) {
      const starts = loadCandidateReviewEvents(f.runtime.database, approval.id).filter(entry => entry.event.tag === "REVIEW_STARTED").length;
      if (starts === 1) return null;
      const passed = journeyReply(f.runtime, f.item, turn, context) as { evidence: { relativePath: string; sha256: string; mediaType: string }[] }[];
      const evidence = passed[0]!.evidence, qaAssessments = [{ findingId: reportId, verdict: "NOT_REPRODUCED", rationale: "Current signed output is ready", evidence }];
      if (starts === 2) { replacementPrompted = true; await new Promise(resolve => setTimeout(resolve, 5000)); }
      return [{ ...passed[0], qaAssessments }];
    }
    return journeyReply(f.runtime, f.item, turn, context);
  });
  const approval = await signedCandidate(f), { runtime, item, page, origin } = f, { task, reviewer, report, submit } = await retainedSubmission(f, approval); reportId = report.id;
  await waitFor.poll(() => loadCandidateReviewEvents(runtime.database, approval.id).filter(entry => entry.event.tag === "REVIEW_STARTED").length, { timeout: 30_000 }).toBe(2);
  const signedRuns = await (await page.request.get(`${origin}/api/work-items/${item.id}/runs`)).json() as Run[], blocked = signedRuns.findLast(run => run.role === "REVIEWER")!; await waitFor.poll(() => replacementPrompted, { timeout: 15_000 }).toBe(true);
  const cancelled = await page.request.post(`${origin}/api/runs/${blocked.id}/cancel`, { headers: { Origin: origin }, data: {} }); if (!cancelled.ok()) throw new Error(`Cancel refused ${cancelled.status()}: ${await cancelled.text()}`); await waitFor.poll(() => loadWorkItem(runtime.database, item.id)?.status, { timeout: 15_000 }).toBe("BLOCKED");
  const prior = loadCandidateReviewEvents(runtime.database, approval.id), resume = { executionTaskId: task.id, expectedApprovalId: approval.id, expectedRunId: blocked.id };
  for (const invalid of [{ ...resume, expectedApprovalId: newApprovalId() }, { ...resume, expectedRunId: reviewer.id }]) { expect((await page.request.post(`${origin}/api/work-items/${item.id}/resume`, { headers: { Origin: origin }, data: invalid })).ok()).toBe(false); expect(loadCandidateReviewEvents(runtime.database, approval.id)).toEqual(prior); }
  const resumed = await page.request.post(`${origin}/api/work-items/${item.id}/resume`, { headers: { Origin: origin }, data: resume }); if (!resumed.ok()) throw new Error(`Resume refused ${resumed.status()}: ${await resumed.text()}`);
  await waitFor.poll(() => loadCandidateReviewEvents(runtime.database, approval.id).filter(entry => entry.event.tag === "REVIEW_STARTED").length, { timeout: 20_000 }).toBe(3); const starts = loadCandidateReviewEvents(runtime.database, approval.id).filter(entry => entry.event.tag === "REVIEW_STARTED");
  expect({ admissions: starts.map(entry => [entry.approvalId, entry.sequence, entry.event.tag === "REVIEW_STARTED" ? entry.event.submissionId : null]), runCount: new Set(starts.map(entry => entry.event.tag === "REVIEW_STARTED" ? entry.event.runId : null)).size }).toEqual({ admissions: [[approval.id, 4, submit.id], [approval.id, 5, submit.id], [approval.id, 6, submit.id]], runCount: 3 });
  expect((await page.request.post(`${origin}/api/work-items/${item.id}/resume`, { headers: { Origin: origin }, data: resume })).ok()).toBe(false);
}, 120_000);
