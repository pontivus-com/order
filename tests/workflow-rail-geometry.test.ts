import { expect, test } from "bun:test";
import { fixture } from "./workflow-browser-journey.test.ts";

test("Rail keeps Start separate from inspection and historical reach neutral", async () => {
  const { page, installReply } = await fixture();
  installReply(() => [{ tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which platform?" }]);
  const rail = page.getByRole("navigation", { name: "Workflow" }), cells = rail.getByRole("listitem");
  const start = rail.getByRole("button", { name: "Start Research" });
  await start.waitFor();
  await page.setViewportSize({ width: 1280, height: 720 });
  const widths = () => cells.evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().width));
  expect(await widths()).toEqual(Array(10).fill(128));
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await widths()).toEqual(Array(10).fill(144));
  expect(await start.evaluate(node => getComputedStyle(node).borderTopWidth)).toBe("1px");
  const request = rail.getByRole("button", { name: "Inspect Work request" });
  expect(await request.getAttribute("aria-current")).toBe("step");
  await page.setViewportSize({ width: 1024, height: 768 });
  const before = await widths();
  expect(new Set(before).size).toBe(1);
  await start.click();
  await page.getByText("Which platform?", { exact: true }).waitFor();
  await request.click();
  expect(await widths()).toEqual(before);
  expect(await request.getAttribute("aria-pressed")).toBe("true");
  expect(await request.innerText()).not.toContain("✓");
  expect(await rail.getByRole("button", { name: "Inspect Research" }).getAttribute("aria-current")).toBe("step");
}, 30000);
