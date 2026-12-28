import { expect, test } from "bun:test";
import { expect as visible } from "@playwright/test";
import { recoverInterruptedRuns } from "../src/daemon/coordinator.ts";
import { loadWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";

test("AP-SIM-RETURN", async () => {
  const f = await pendingApproval(), base = "/api/work-items/" + f.item.id;
  await recoverInterruptedRuns(f.runtime);
  expect(loadWorkItem(f.runtime.database, f.item.id)).toMatchObject({ stage: "AWAITING_SIGNOFF", status: "ACTIVE" });
  expect(loadWorkItemDecisions(f.runtime.database, f.item.id).at(-1)?.event).toMatchObject({ owningStage: "R3", decision: { tag: "ACCEPT" } });
  await f.page.reload();
  const action = f.page.getByTestId("stage-decision-return");
  await visible(action).toBeVisible({ timeout: 10000 });
  await f.page.route("**" + base + "/signoff-package", route => route.abort("failed"));
  await f.page.reload();
  await visible(action).toBeVisible({ timeout: 10000 });
  await action.click();
  const target = f.page.getByRole("combobox", { name: "Return to" }); await target.press("End"); await target.press("Enter");
  await f.page.getByRole("textbox", { name: "Reason for return" }).fill("Revisit current readiness authority");
  await f.page.getByTestId("stage-decision-return-confirm").click();
  await visible.poll(() => loadWorkItem(f.runtime.database, f.item.id).stage, { timeout: 10000 }).toBe("R3");
  const decisions = loadWorkItemDecisions(f.runtime.database, f.item.id);
  expect(decisions.at(-1)?.event).toMatchObject({ owningStage: "AWAITING_SIGNOFF",
    decision: { tag: "RETURN", returnTo: "R3", reason: "Revisit current readiness authority" } });
  const replay = await f.page.request.post(f.origin + base + "/stage-decision", {
    headers: { Origin: f.origin }, data: { expectedStage: "AWAITING_SIGNOFF", expectedSourceSha256: f.item.sourceSha256,
      expectedApprovalId: null, expectedRunId: null, expectedRunEventSequence: 0, expectedDecisionSequence: decisions.length - 1,
      decision: { tag: "RETURN", returnTo: "R3", reason: "Revisit current readiness authority" } },
  }); expect(replay.status()).toBe(409);
}, 40_000);
