import { expect, test } from "bun:test";
import type { Locator } from "@playwright/test";
import { fixture } from "./workflow-browser-journey.test.ts";

const railGeometry = (rail: Locator) => rail.evaluate(nav => {
  const cells = Array.from(nav.querySelectorAll("li"));
  const centres = cells.map(cell => {
    const marker = cell.querySelector(".order-workbench-process-marker")!.getBoundingClientRect();
    const rect = cell.getBoundingClientRect();
    if (Math.abs(marker.x + marker.width / 2 - rect.x - rect.width / 2) > 1) throw Error("Off-centre marker");
    const axis = cell.querySelector(".order-workbench-rail-axis")!;
    const row = axis.getBoundingClientRect();
    for (const side of ["::before", "::after"]) {
      const line = getComputedStyle(axis, side);
      const gap = marker.x - row.x - parseFloat(line.width);
      if (gap < 0 || gap > 5 || line.height !== "1px") throw Error("Disconnected or overlapping connector");
    }
    const y = marker.y + marker.height / 2;
    if (Math.abs(y - row.y - row.height / 2) > 1) throw Error("Marker off connector axis");
    return y;
  });
  return { height: nav.getBoundingClientRect().height, spread: Math.max(...centres) - Math.min(...centres),
    widths: cells.map(cell => cell.getBoundingClientRect().width), width: nav.querySelector("ol")!.getBoundingClientRect().width };
});

test("Rail keeps Start separate from inspection and historical reach neutral", async () => {
  const { page, installReply } = await fixture();
  installReply(() => [{ tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which platform?" }]);
  const rail = page.getByRole("navigation", { name: "Workflow" });
  const start = rail.getByRole("button", { name: "Start Research" });
  await start.waitFor();
  for (const width of [1280, 1440, 1024]) {
    await page.setViewportSize({ width, height: 768 });
    const geometry = await railGeometry(rail);
    expect(geometry.widths).toEqual(Array(10).fill(288));
    expect(geometry.width).toBe(2880);
    expect(geometry.height >= 44 && geometry.height <= 56 && geometry.spread <= 1).toBe(true);
    expect(await start.evaluate(n => n.scrollWidth <= n.clientWidth && getComputedStyle(n).borderTopWidth === "1px")).toBe(true);
  }
  const request = rail.getByRole("button", { name: "Inspect Work request" });
  expect(await request.getAttribute("aria-current")).toBe("step");
  const before = await railGeometry(rail);
  await start.click();
  await page.getByText("Which platform?", { exact: true }).waitFor();
  await request.click();
  expect(await railGeometry(rail)).toEqual(before);
  expect(await request.getAttribute("aria-pressed")).toBe("true");
  expect(await request.innerText()).not.toContain("✓");
  expect(await rail.getByRole("button", { name: "Inspect Research" }).getAttribute("aria-current")).toBe("step");
}, 30000);
