import { expect, test } from "bun:test";
import { expect as pwExpect } from "@playwright/test";
import type { ArtifactRef, Run, RunEvent, WorkItem, WorkItemDecision } from "../src/core/contracts.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";

type Fixture = Awaited<ReturnType<typeof fixture>>;
type GitStatus = { headCommit: string; blockers: string[]; paths: { repositoryPath: string; workingTreeSha256: string | null }[] };
const get = async <T>(f: Fixture, path: string): Promise<T> =>
  (await (await f.page.request.get(`${f.origin}${path}`)).json()) as T;

const advance = async (f: Fixture, stages: readonly (readonly [string, string])[]): Promise<void> => {
  if ((await get<WorkItem>(f, `/api/work-items/${f.item.id}`)).stage === "IDEA")
    await f.page.getByRole("button", { name: "Start Research" }).click();
  for (const [stage, next] of stages) {
    await pwExpect.poll(async () => {
      const runs = await get<Run[]>(f, `/api/work-items/${f.item.id}/runs`), run = runs.findLast((value) => value.stage === stage);
      if (run === undefined) return false;
      const events = await get<RunEvent[]>(f, `/api/runs/${run.id}/events`);
      return ["ARTIFACT_PROPOSAL_CREATED", "STAGE_OUTCOME_PROPOSED", "AGENT_MESSAGE_FINAL"].every((tag) => events.some(({ event }) => event.tag === tag));
    }, { timeout: 15_000 }).toBe(true);
    await pwExpect(f.page.getByText("Working draft")).toBeVisible({ timeout: 15_000 }); await pwExpect(f.page.getByTestId("stage-decision-accept")).toBeVisible({ timeout: 15_000 });
    const refs = await get<ArtifactRef[]>(f, `/api/work-items/${f.item.id}/lifecycle-artifacts`), current = refs.find((ref) => ref.role === stage && ref.authorityLayer === null);
    expect((await f.page.request.get(`${f.origin}/api/artifacts/${current?.id}/content`)).ok()).toBe(true);
    await f.page.getByTestId("stage-decision-accept").click();
    await pwExpect.poll(async () => (await get<WorkItem>(f, `/api/work-items/${f.item.id}`)).stage, { timeout: 15_000 }).toBe(next);
    // The daemon materializes the next phase's null-layer document after the
    // ACCEPT commits; observe it before any caller captures its exact identity.
    if (["R1", "R2", "DESIGN", "PLAN", "R3"].includes(next)) {
      await pwExpect.poll(async () => (await get<ArtifactRef[]>(f, `/api/work-items/${f.item.id}/lifecycle-artifacts`)).some((ref) => ref.role === next && ref.authorityLayer === null), { timeout: 15_000 }).toBe(true);
      await pwExpect.poll(async () => (await get<Run[]>(f, `/api/work-items/${f.item.id}/runs`)).some((run) => run.stage === next), { timeout: 15_000 }).toBe(true);
      // Let the browser observe the exact current R3 Run/decision sequence
      // before a human Return binds it; a stale observed sequence is refused.
      if (next === "R3") {
        let prior = "";
        await pwExpect.poll(async () => {
          const run = (await get<Run[]>(f, `/api/work-items/${f.item.id}/runs`)).findLast((value) => value.stage === "R3");
          const events = run === undefined ? [] : await get<RunEvent[]>(f, `/api/runs/${run.id}/events`);
          const observed = JSON.stringify({ runId: run?.id ?? null, sequence: events.at(-1)?.sequence ?? 0, decision: (await get<WorkItemDecision[]>(f, `/api/work-items/${f.item.id}/decisions`)).at(-1)?.sequence ?? 0 });
          const stable = observed === prior;
          prior = observed;
          return stable;
        }, { timeout: 15_000 }).toBe(true);
      }
    }
    if (next === "AWAITING_SIGNOFF") {
      const path = `/api/work-items/${f.item.id}/documentation-git-status`;
      await pwExpect.poll(async () => (await get<GitStatus>(f, path)).blockers, { timeout: 15_000 }).toEqual([]);
      await pwExpect.poll(async () => {
        const status = await get<GitStatus>(f, path);
        const commit = await f.page.request.post(`${f.origin}/api/work-items/${f.item.id}/documentation-commit`, { headers: { Origin: f.origin }, data: { expectedHeadCommit: status.headCommit, expectedPaths: status.paths.map(({ repositoryPath, workingTreeSha256 }) => ({ repositoryPath, sha256: workingTreeSha256 })) } });
        return commit.ok();
      }, { timeout: 15_000 }).toBe(true);
    }
  }
};

test("WF-J07 R3 and signoff Return controls use the current owner", async () => {
  const f = await fixture(); f.installReply(async (turn, context) => { const events = journeyReply(f.runtime, f.item, turn, context) as { tag: string; role?: ArtifactRef["role"]; targetPath?: string; baseSha256?: string }[]; const artifacts = await get<ArtifactRef[]>(f, `/api/work-items/${f.item.id}/lifecycle-artifacts`); return await Promise.all(events.map(async (event) => { const artifact = event.tag === "ARTIFACT_PROPOSAL_CREATED" ? artifacts.find((ref) => ref.role === event.role && ref.authorityLayer === null) : undefined; if (artifact === undefined || artifact.sha256 === event.baseSha256) return event; const lines = (await (await f.page.request.get(`${f.origin}/api/artifacts/${artifact.id}/content`)).text()).trimEnd().split("\n"); return { ...event, baseSha256: artifact.sha256, unifiedDiff: `--- a/${event.targetPath}\n+++ b/${event.targetPath}\n@@ -${lines.length} +${lines.length},2 @@\n ${lines.at(-1)}\n+Reviewed\n` }; })); });
  await advance(f, [["R1", "R2"], ["R2", "DESIGN"], ["DESIGN", "PLAN"], ["PLAN", "R3"]]);
  const firstR3 = (await get<Run[]>(f, `/api/work-items/${f.item.id}/runs`)).findLast((run) => run.stage === "R3")!;
  const firstDoc = (await get<ArtifactRef[]>(f, `/api/work-items/${f.item.id}/lifecycle-artifacts`)).find((ref) => ref.role === "R3" && ref.authorityLayer === null)!;
  const back = f.page.getByRole("button", { name: "Back to Readiness review" }); await pwExpect(back).toBeVisible({ timeout: 15_000 }); await back.click(); await pwExpect(f.page.getByTestId("review-workspace").getByRole("heading", { name: "Readiness review" })).toBeVisible(); let r3Post: { status: number; body: string } | null = null; f.page.on("response", async (response) => { if (response.request().method() === "POST" && response.url().endsWith(`/api/work-items/${f.item.id}/stage-decision`)) r3Post = { status: response.status(), body: await response.text() }; });
  await pwExpect(f.page.getByTestId("stage-decision-return")).toBeVisible(); await f.page.getByTestId("stage-decision-return").click();
  await f.page.getByRole("combobox", { name: "Return to" }).click(); await f.page.getByRole("combobox", { name: "Return to" }).press("End"); await f.page.getByRole("combobox", { name: "Return to" }).press("Enter");
  await f.page.getByRole("textbox", { name: "Reason for return" }).fill("Revise the implementation plan"); await f.page.getByTestId("stage-decision-return-confirm").click();
  try { await pwExpect.poll(async () => (await get<WorkItem>(f, `/api/work-items/${f.item.id}`)).stage).toBe("PLAN"); } catch { throw new Error(JSON.stringify({ r3Post, region: await f.page.getByTestId("stage-decision-region").textContent(), receipt: (await get<WorkItemDecision[]>(f, `/api/work-items/${f.item.id}/decisions`)).at(-1) })); }
  const firstReceipt = (await get<WorkItemDecision[]>(f, `/api/work-items/${f.item.id}/decisions`)).at(-1)!;
  expect(firstReceipt.event).toMatchObject({ owningStage: "R3", decision: { tag: "RETURN", returnTo: "PLAN" } });
  expect((await f.page.request.get(`${f.origin}/api/artifacts/${firstDoc.id}/content`)).ok()).toBe(true);
  expect((await get<RunEvent[]>(f, `/api/runs/${firstR3.id}/events`)).some(({ event }) => event.tag === "AGENT_MESSAGE_FINAL")).toBe(true);
  await advance(f, [["PLAN", "R3"], ["R3", "AWAITING_SIGNOFF"]]);
  const terminalR3 = (await get<Run[]>(f, `/api/work-items/${f.item.id}/runs`)).findLast((run) => run.stage === "R3")!;
  await pwExpect(f.page.getByTestId("review-workspace").getByRole("heading", { name: "Approval" })).toBeVisible({ timeout: 15_000 }); await pwExpect(f.page.getByTestId("stage-decision-return")).toBeVisible({ timeout: 15_000 }); await f.page.getByTestId("stage-decision-return").click();
  await f.page.getByRole("combobox", { name: "Return to" }).click(); await f.page.getByRole("combobox", { name: "Return to" }).press("End"); await f.page.getByRole("combobox", { name: "Return to" }).press("Enter");
  await f.page.getByRole("textbox", { name: "Reason for return" }).fill("Revisit readiness"); await f.page.getByTestId("stage-decision-return-confirm").click();
  await pwExpect.poll(async () => (await get<WorkItem>(f, `/api/work-items/${f.item.id}`)).stage).toBe("R3");
  const finalReceipt = (await get<WorkItemDecision[]>(f, `/api/work-items/${f.item.id}/decisions`)).at(-1)!;
  expect(terminalR3.status).toBe("COMPLETED"); expect(finalReceipt.event).toMatchObject({ owningStage: "AWAITING_SIGNOFF", decision: { tag: "RETURN", returnTo: "R3" } });
  await pwExpect.poll(async () => { const current = (await get<ArtifactRef[]>(f, `/api/work-items/${f.item.id}/lifecycle-artifacts`)).find((ref) => ref.role === "R3" && ref.authorityLayer === null); return current !== undefined && (await f.page.request.get(`${f.origin}/api/artifacts/${current.id}/content`)).ok(); }, { timeout: 15_000 }).toBe(true);
  expect((await get<RunEvent[]>(f, `/api/runs/${terminalR3.id}/events`)).some(({ event }) => event.tag === "AGENT_MESSAGE_FINAL")).toBe(true);
}, 120_000);


test("WORKBENCH-READINESS retains accepted findings across a same-artifact failed refresh", async () => {
  const f = await fixture();
  f.installReply((turn, context) => (journeyReply(f.runtime, f.item, turn, context) as { tag: string; content?: string }[]).map(event =>
    event.tag === "ARTIFACT_PROPOSAL_CREATED" && context.prompt.includes("Order lifecycle stage: R3") && event.content?.includes("## Adversarial findings\n")
      ? { ...event, content: event.content.replace("## Adversarial findings\n", "## Adversarial findings\n\n- Retained readiness finding.\n") }
      : event));
  await advance(f, [["R1", "R2"], ["R2", "DESIGN"], ["DESIGN", "PLAN"], ["PLAN", "R3"], ["R3", "AWAITING_SIGNOFF"]]);
  const artifacts = await get<ArtifactRef[]>(f, `/api/work-items/${f.item.id}/lifecycle-artifacts`);
  const r3 = artifacts.findLast(artifact => artifact.role === "R3" && artifact.authorityLayer === null)!;
  const content = await f.page.request.get(`${f.origin}/api/artifacts/${r3.id}/content`);
  expect(await content.text()).toContain("Retained readiness finding.");
  await f.page.getByRole("button", { name: "Inspect Readiness review" }).click();
  const finding = f.page.getByText("Retained readiness finding.");
  await pwExpect(finding).toBeVisible({ timeout: 12_000 }).catch(async () => {
    const [item, decisions, runs] = await Promise.all([get<WorkItem>(f, "/api/work-items/" + f.item.id), get<WorkItemDecision[]>(f, "/api/work-items/" + f.item.id + "/decisions"), get<Run[]>(f, "/api/work-items/" + f.item.id + "/runs")]), active = runs.findLast(run => run.stage === "R3"), events = active ? await get<RunEvent[]>(f, "/api/runs/" + active.id + "/events") : []; throw new Error("R3 finding not shown: " + JSON.stringify({ view: await f.page.getByTestId("review-workspace").innerText(), itemSha: item.sourceSha256, receipt: decisions.at(-1), r3: r3.id, events: events.map(x => ({ id: x.id, seq: x.sequence, event: x.event })) })); });
  let failures = 0;
  const endpoint = `**/api/artifacts/${r3.id}/content`;
  await f.page.route(endpoint, async route => { failures++; await route.abort("failed"); });
  await f.page.getByRole("button", { name: "Inspect Research" }).click();
  await f.page.getByRole("button", { name: "Inspect Readiness review" }).click();
  await pwExpect.poll(() => failures, { timeout: 8_000 }).toBeGreaterThan(0);
  await pwExpect(finding).toBeVisible();
  await f.page.unroute(endpoint);
}, 120_000);