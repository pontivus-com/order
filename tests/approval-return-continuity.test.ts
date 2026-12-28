import { expect, test } from "bun:test";
import { expect as visible } from "@playwright/test";
import { recoverInterruptedRuns } from "../src/daemon/coordinator.ts";
import { loadWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { pendingApproval } from "./workflow-r3-repair-review.test.ts";

test("AP-SIM-RETURN", async () => {
  const f = await pendingApproval(), base = "/api/work-items/" + f.item.id;
  await recoverInterruptedRuns(f.runtime);
  expect(loadWorkItem(f.runtime.database, f.item.id)).toMatchObject({ stage: "AWAITING_SIGNOFF", status: "ACTIVE" });
  expect(loadWorkItemDecisions(f.runtime.database, f.item.id).at(-1)?.event).toMatchObject({
    owningStage: "R3", decision: { tag: "ACCEPT" } });
  await f.page.goto(f.origin + "/?workItem=" + f.item.id, { waitUntil: "domcontentloaded" });
  await visible(f.page.getByTestId("workflow-step-workspace")).toHaveAttribute("aria-label", /Approval workspace/, { timeout: 12_000 });
  const region = f.page.getByTestId("stage-decision-region");
  await visible(region).toBeVisible({ timeout: 10_000 });
  const action = f.page.getByTestId("stage-decision-return");
  await visible(action).toBeVisible({ timeout: 10_000 });
  console.info("AP-SIM-RETURN current control admitted before unrelated GET failure");
  await f.page.route("**" + base + "/signoff-package", route => route.abort("failed"));
  await f.page.reload({ waitUntil: "domcontentloaded" });
  await visible(action).toBeVisible({ timeout: 10_000 });
  await action.click();
  const target = f.page.getByRole("combobox", { name: "Return to" }); await target.click(); await target.press("End"); await target.press("Enter");
  await f.page.getByRole("textbox", { name: "Reason for return" }).fill("Revisit current readiness authority");
  const confirm = f.page.getByTestId("stage-decision-return-confirm"); await visible(confirm).toBeEnabled({ timeout: 8_000 }); await confirm.click();
  await visible.poll(() => loadWorkItem(f.runtime.database, f.item.id).stage, { timeout: 10_000 }).toBe("R3");
  const decisions = loadWorkItemDecisions(f.runtime.database, f.item.id);
  expect(decisions.at(-1)?.event).toMatchObject({ owningStage: "AWAITING_SIGNOFF",
    decision: { tag: "RETURN", returnTo: "R3", reason: "Revisit current readiness authority" } });
}, 95_000);
