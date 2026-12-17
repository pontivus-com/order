import { expect, test } from "bun:test";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect as pwExpect } from "@playwright/test";
import type { ArtifactRef, CandidateReviewEvent, ExecutionTask, Run, RunEvent, WorkItem } from "../src/core/contracts.ts";
import { statePaths } from "../src/shell/runtime.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";

type Fixture = Awaited<ReturnType<typeof fixture>>;
const get = async <T>(f: Fixture, path: string): Promise<T> =>
  (await (await f.page.request.get(`${f.origin}${path}`)).json()) as T;

const reachSignoff = async (f: Fixture): Promise<void> => {
  const { item, page } = f;
  await page.getByRole("button", { name: "Start Research" }).click();
  for (const [stage, next] of [["R1", "R2"], ["R2", "DESIGN"], ["DESIGN", "PLAN"], ["PLAN", "R3"], ["R3", "AWAITING_SIGNOFF"]] as const) {
    await pwExpect.poll(async () => {
      const runs = await get<Run[]>(f, `/api/work-items/${item.id}/runs`), run = runs.findLast((value) => value.stage === stage);
      if (run === undefined) return false;
      const events = await get<RunEvent[]>(f, `/api/runs/${run.id}/events`);
      return ["ARTIFACT_PROPOSAL_CREATED", "STAGE_OUTCOME_PROPOSED", "AGENT_MESSAGE_FINAL"].every((tag) => events.some(({ event }) => event.tag === tag));
    }, { timeout: 15_000 }).toBe(true);
    await pwExpect(page.getByText("Working draft")).toBeVisible({ timeout: 15_000 }); await pwExpect(page.getByTestId("stage-decision-accept")).toBeVisible({ timeout: 15_000 });
    const refs = await get<ArtifactRef[]>(f, `/api/work-items/${item.id}/lifecycle-artifacts`), current = refs.find((ref) => ref.role === stage && ref.authorityLayer === null);
    expect((await page.request.get(`${f.origin}/api/artifacts/${current?.id}/content`)).ok()).toBe(true);
    await page.getByTestId("stage-decision-accept").click();
    await pwExpect.poll(() => get<WorkItem>(f, `/api/work-items/${item.id}`).then((value) => value.stage), { timeout: 15_000 }).toBe(next);
  }
  await pwExpect.poll(async () => {
    const runs = await get<Run[]>(f, `/api/work-items/${item.id}/runs`), run = runs.findLast((value) => value.stage === "R3");
    const events = run === undefined ? [] : await get<RunEvent[]>(f, `/api/runs/${run.id}/events`);
    return events.some(({ event }) => event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && event.disposition === "ADOPTED");
  }, { timeout: 10_000 }).toBe(true);
  const status = await get<{ headCommit: string; blockers: string[]; paths: { repositoryPath: string; workingTreeSha256: string | null }[] }>(f, `/api/work-items/${item.id}/documentation-git-status`);
  expect(status.blockers).toEqual([]);
  const commit = await page.request.post(`${f.origin}/api/work-items/${item.id}/documentation-commit`, { headers: { Origin: f.origin }, data: { expectedHeadCommit: status.headCommit, expectedPaths: status.paths.map(({ repositoryPath, workingTreeSha256 }) => ({ repositoryPath, sha256: workingTreeSha256 })) } });
  if (!commit.ok()) throw new Error(`documentation commit refused ${commit.status()}: ${await commit.text()}`);
  const response = await page.request.get(`${f.origin}/api/work-items/${item.id}/signoff-package`);
  if (!response.ok()) throw new Error(`signoff package refused ${response.status()}: ${await response.text()}`);
  const { packageHash } = await response.json() as { packageHash: string };
  const signoff = await page.request.post(`${f.origin}/api/work-items/${item.id}/signoff`, { headers: { Origin: f.origin }, data: { expectedPackageHash: packageHash, approvedBy: "uat-human" } });
  if (!signoff.ok()) throw new Error(`signoff refused ${signoff.status()}: ${await signoff.text()}`);
};

test("WF-J05 QA proof hold resumes without fabricated completion", async () => {
  const f = await fixture(); let hidden: { path: string; bytes: Buffer } | null = null;
  f.installReply(async (turn, context) => {
    if (hidden === null && context.prompt.includes("For role REVIEWER, only these event tags")) {
      const histories = await Promise.all((await get<Run[]>(f, `/api/work-items/${f.item.id}/runs`)).map((run) => get<RunEvent[]>(f, `/api/runs/${run.id}/events`)));
      const candidate = histories.flat().find(({ event }) => event.tag === "CANDIDATE_STATE_RECORDED");
      if (candidate?.event.tag !== "CANDIDATE_STATE_RECORDED") throw new Error("candidate patch proof unavailable before reviewer");
      const path = join(statePaths(f.runtime.stateRoot).evidence, candidate.runId, candidate.event.patch.relativePath); hidden = { path, bytes: readFileSync(path) }; unlinkSync(path);
    }
    return journeyReply(f.runtime, f.item, turn, context);
  });
  await reachSignoff(f);
  await pwExpect.poll(async () => (await get<WorkItem>(f, `/api/work-items/${f.item.id}`)).status, { timeout: 45_000 }).toBe("BLOCKED");
  expect((await get<WorkItem>(f, `/api/work-items/${f.item.id}`)).stage).toBe("AWAITING_ACCEPTANCE");
  const [approval] = await get<{ id: string }[]>(f, `/api/work-items/${f.item.id}/approvals`), history = await get<CandidateReviewEvent[]>(f, `/api/work-items/${f.item.id}/approvals/${approval!.id}/qa-events`);
  const hold = history.find(({ event }) => event.tag === "VERIFICATION_HELD"), round = history.find(({ event }) => event.tag === "OPENED"); expect(history.filter(({ event }) => event.tag === "VERIFICATION_HELD")).toHaveLength(1);
  expect(history.some(({ event }) => event.tag === "VERIFIED") || history.some(({ actor }) => actor !== null)).toBe(false); expect((await get<ExecutionTask[]>(f, `/api/work-items/${f.item.id}/tasks`)).map((task) => task.state)).toEqual(["CANDIDATE_DONE"]);
  const stored = hidden as { path: string; bytes: Buffer } | null; if (stored === null || hold?.event.tag !== "VERIFICATION_HELD" || round?.event.tag !== "OPENED") throw new Error("exact held proof missing");
  expect(hold.event.candidateHash).toBe(round.event.candidateHash); writeFileSync(stored.path, stored.bytes);
  const events = (await Promise.all((await get<Run[]>(f, `/api/work-items/${f.item.id}/runs`)).map((run) => get<RunEvent[]>(f, `/api/runs/${run.id}/events`)))).flat();
  const resumed = await f.page.request.post(`${f.origin}/api/work-items/${f.item.id}/resume`, { headers: { Origin: f.origin }, data: { expectedApprovalId: approval!.id, expectedReviewSequence: hold.sequence, expectedRunEventSequence: Math.max(0, ...events.map((event) => event.sequence)), expectedCandidateHash: hold.event.candidateHash, roundEventId: round.id, holdEventId: hold.id } });
  if (!resumed.ok()) throw new Error(`QA Resume refused ${resumed.status()}: ${await resumed.text()}`);
  await pwExpect.poll(async () => (await get<WorkItem>(f, `/api/work-items/${f.item.id}`)).stage, { timeout: 30_000 }).toBe("COMPLETE"); expect((await get<WorkItem>(f, `/api/work-items/${f.item.id}`)).outcome).toBe("CANDIDATE_DONE");
  const after = await get<CandidateReviewEvent[]>(f, `/api/work-items/${f.item.id}/approvals/${approval!.id}/qa-events`); expect(after.filter(({ event }) => event.tag === "VERIFICATION_RESUMED")).toHaveLength(1); expect(after.filter(({ event }) => event.tag === "VERIFIED")).toHaveLength(1);
}, 120_000);
