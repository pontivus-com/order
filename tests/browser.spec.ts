/**
 * P7 IA26 actual Chromium capture and refusal producer. The Bun fixture process
 * serves the unmodified production Workbench and canonical persisted SQLite
 * history through Order's authenticated HTTP boundary. Static atlas snapshots
 * are comparison material only; they are never runtime success or QA verdicts.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { test, expect, type Page } from "@playwright/test";
import { WorkItemSchema } from "../src/core/contracts.ts";

const phases = [
  "IA27_28", "IA29", "IA31", "IA30", "IA32", "IA38", "IA33", "IA34", "IA39",
] as const;
const phase = process.env.PONTIVUS_ORDER_SIGNED_RENDERED_PHASE ?? null;
if (phase !== null && !phases.some((value) => value === phase)) {
  throw new TypeError("unknown signed IA26 rendered phase: " + phase);
}
if (phase !== null && process.env.PONTIVUS_ORDER_IA26_DIAGNOSTIC === "1") {
  throw new TypeError("signed phase evidence cannot be combined with a diagnostic comparison");
}

const referenceManifest = JSON.parse(
  readFileSync("docs/references/workbench-ui/reference-manifest.json", "utf8"),
) as unknown;
const record = (value: unknown, label: string): Record<string, unknown> => {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(label + " is not a record");
  return value as Record<string, unknown>;
};
const manifest = record(referenceManifest, "reference manifest");
const items = manifest.surfaces;
if (!Array.isArray(items)) throw new TypeError("reference surfaces are missing");
const acceptance = items.map((value: unknown) => record(value, "SURF")).find(
  (value) => value.id === "SURF-STEP-ACCEPTANCE-001",
);
if (acceptance === undefined || !Array.isArray(acceptance.states)) {
  throw new TypeError("canonical QA reference surface missing");
}

let child: ChildProcess | undefined;
let origin: string | undefined;
let fixtureStderr = "";

const startFixture = async (): Promise<string> => {
  child = spawn("bun", ["tests/e2e-server.ts"], {
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, CI: "1" },
  });
  child.stderr?.on("data", (part: Buffer) => { fixtureStderr += part.toString("utf8"); });
  return new Promise<string>((resolvePromise, rejectPromise) => {
    let line = "";
    let settled = false;
    const finish = (error: Error | null, url?: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error !== null) rejectPromise(error);
      else if (url !== undefined) resolvePromise(url);
    };
    const timeout = setTimeout(() => {
      finish(new Error("real IA26 fixture did not become ready: " + fixtureStderr));
    }, 30_000);
    child?.once("exit", (code) =>
      finish(new Error("real IA26 fixture exited (" + code + "): " + fixtureStderr)));
    child?.once("error", (error) => finish(error));
    child?.stdout?.on("data", (part: Buffer) => {
      line += part.toString("utf8");
      const boundary = line.indexOf("\n");
      if (boundary < 0) return;
      const first = line.slice(0, boundary).trim();
      if (!/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(first)) {
        finish(new TypeError("real IA26 fixture emitted an invalid loopback origin"));
      } else {
        finish(null, first);
      }
    });
  });
};

const stopFixture = async (): Promise<void> => {
  const running = child;
  child = undefined;
  if (running === undefined || running.exitCode !== null) return;
  await new Promise<void>((resolvePromise) => {
    const timeout = setTimeout(() => { running.kill("SIGKILL"); resolvePromise(); }, 15_000);
    running.once("exit", () => { clearTimeout(timeout); resolvePromise(); });
    running.kill("SIGTERM");
  });
};

const authenticate = async (page: Page): Promise<string> => {
  if (origin === undefined) throw new TypeError("real daemon fixture is unavailable");
  const response = await page.request.post(origin + "/api/auth/connect-token", {
    headers: { authorization: "Bearer " + "a".repeat(64) },
    data: {},
  });
  expect(response.ok()).toBe(true);
  const body: unknown = await response.json();
  const token = record(body, "connect token").token;
  if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token))
    throw new TypeError("real connect token missing");
  await page.goto(origin + "/connect?token=" + token);
  const workItemsResponse = await page.request.get(origin + "/api/work-items");
  expect(workItemsResponse.ok()).toBe(true);
  const workItems = WorkItemSchema.array().parse(await workItemsResponse.json());
  const work = workItems.find((item) => item.stage === "AWAITING_ACCEPTANCE");
  if (work === undefined) throw new TypeError("persisted automatic QA WorkItem is unavailable");
  await page.goto(origin + "/?workItem=" + work.id);
  await expect(page.getByRole("heading", { name: "Acceptance", exact: true })).toBeVisible();
  await expect(page.getByText("Current settlement", { exact: true })).toBeVisible();
  await expect(page.getByText("Acceptance criteria", { exact: true })).toBeVisible();
  await expect(page.getByText("Candidate and evidence", { exact: true })).toBeVisible();
  await expect(page.getByText("Review history", { exact: true })).toBeVisible();
  return work.id;
};

test.describe("rendered acceptance IA26 captures downstream Workbench", () => {
  test.beforeAll(async () => { origin = await startFixture(); });
  test.afterAll(async () => { await stopFixture(); });

  test("captures current automatic QA from real SQLite and authenticated Chromium", async ({ page }) => {
    test.skip(phase !== null && phase !== "IA38" && phase !== "IA39",
      "this producer is assigned only to IA38/IA39 and cannot stand in for other phases");
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const workItemId = await authenticate(page);
    const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const resultRoot = resolve(process.env.IA26_EVIDENCE_DIR ?? "test-results/ia26");
    mkdirSync(resultRoot, { recursive: true });
    const captures: Array<Record<string, unknown>> = [];

    for (const [view, width, height] of [
      ["wide", 1440, 900], ["medium", 1000, 800], ["narrow", 760, 900],
    ] as const) {
      for (const theme of ["light", "dark", "system"] as const) {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
        await page.evaluate((mode) => {
          if (mode === "system") localStorage.removeItem("pontivus-order-theme");
          else localStorage.setItem("pontivus-order-theme", mode);
        }, theme);
        await page.reload();
        await expect(page.getByRole("heading", { name: "Acceptance", exact: true })).toBeVisible();
        // OPENED without an outstanding QA_REVIEW_REQUESTED is a queued
        // automatic settlement, not a provider REVIEWER request.
        await expect(page.getByRole("region", { name: "Review verdict" })
          .getByText("Review in progress", { exact: true })).toBeVisible();
        await expect(page.getByText(
          "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW", { exact: true }).first()).toBeVisible();
        const overflow = await page.evaluate(() =>
          Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
        expect(overflow, "the actual Workbench must not overflow the page").toBe(0);
        if (view === "wide") {
          const geometry = await page.getByRole("button", {
            name: "Inspect QA / Verification", exact: true,
          }).evaluate((button) => {
            const cell = button.closest("li");
            const label = button.querySelector(".order-workbench-rail-label");
            const status = button.querySelector(".order-workbench-rail-status");
            if (cell === null || label === null || status === null)
              throw new TypeError("canonical QA rail anatomy is missing");
            const parent = cell.getBoundingClientRect();
            const inspected = button.getBoundingClientRect();
            const name = label.getBoundingClientRect();
            const subtitle = status.getBoundingClientRect();
            return {
              contained: inspected.left >= parent.left - 1 && inspected.right <= parent.right + 1 &&
                name.left >= parent.left - 1 && name.right <= parent.right + 1 &&
                subtitle.left >= parent.left - 1 && subtitle.right <= parent.right + 1,
              verticalSeparation: subtitle.top >= name.bottom - 1,
              readable: name.height >= 12 && subtitle.height >= 10,
            };
          });
          expect(geometry, "current QA stage label and status must not overlap peer cells")
            .toEqual({ contained: true, verticalSeparation: true, readable: true });
        }
        for (const absent of ["Report finding", "Submit findings", "Record retest", "Accept candidate"]) {
          await expect(page.getByRole("button", { name: absent, exact: true })).toHaveCount(0);
        }
        const id = "SURF-STEP-ACCEPTANCE-001-verifying-" + view + "-" + theme;
        const actualPath = join(resultRoot, id + "-actual.png");
        const referencePath = join(resultRoot, id + "-reference.png");
        await page.screenshot({ path: actualPath, fullPage: false });
        const reference = await page.context().newPage();
        try {
          await reference.setViewportSize({ width, height });
          await reference.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
          const url = pathToFileURL(resolve("docs/references/workbench-ui/reference-atlas.html"));
          url.searchParams.set("surf", "SURF-STEP-ACCEPTANCE-001");
          url.searchParams.set("state", "verifying");
          url.searchParams.set("theme", theme);
          await reference.goto(url.toString());
          await expect(reference.locator('[data-surf="SURF-STEP-ACCEPTANCE-001"].active')).toBeVisible();
          const activeReference = reference.locator('[data-surf="SURF-STEP-ACCEPTANCE-001"].active');
          await expect(activeReference.locator(".identity")).toHaveCount(0);
          await expect(activeReference.locator(".toolbar .toolbar-workitem")).toHaveCount(1);
          await expect(activeReference.getByRole("button", { name: "Inspect Acceptance", exact: true })).toHaveCount(1);
          await expect(activeReference.locator(".rail-cell.current .process-status")).toHaveText("Processing");
          await reference.screenshot({ path: referencePath, fullPage: false });
        } finally {
          await reference.close();
        }
        expect(existsSync(actualPath) && existsSync(referencePath)).toBe(true);
        captures.push({
          id, candidateSha: head, fixture: "real-sqlite-seeded-qa",
          runtimeRoute: "/?workItem=" + workItemId, workItemKind: "CHANGE",
          workItemStage: "AWAITING_ACCEPTANCE", surface: "SURF-STEP-ACCEPTANCE-001",
          state: "verifying", viewportClass: view, viewport: { width, height },
          theme, effectiveTheme: theme === "dark" ? "dark" : "light",
          captureScope: "full-workbench", referenceManifestStatus: manifest.status,
          actualPath: id + "-actual.png", referencePath: id + "-reference.png",
          schema_information: "UNREVIEWED", ux_interaction: "UNREVIEWED", visual_ui: "UNREVIEWED",
        });
      }
    }
    expect(errors).toEqual([]);
    const output = {
      candidateSha: head, authority: manifest.authority,
      phase: phase ?? "DIAGNOSTIC", referenceStatus: manifest.status,
      evidenceOnly: true, captures,
    };
    writeFileSync(join(resultRoot, "manifest.json"), JSON.stringify(output, null, 2) + "\n");
    writeFileSync(join(resultRoot, "comparison-index.json"),
      JSON.stringify(captures.map((entry) => ({
        id: entry.id, runtime: entry.actualPath, reference: entry.referencePath,
        scope: entry.captureScope, viewport: entry.viewport, effectiveTheme: entry.effectiveTheme,
      })), null, 2) + "\n");
    expect(captures).toHaveLength(9);
  });

  test("refuses superseded human QA commands without changing persisted history", async ({ page }) => {
    test.skip(phase !== null && phase !== "IA38" && phase !== "IA39",
      "the current QA refusal belongs to the IA38/IA39 phase");
    const workItemId = await authenticate(page);
    if (origin === undefined) throw new TypeError("daemon origin missing");
    const approvals = await page.request.get(origin + "/api/work-items/" + workItemId + "/approvals");
    expect(approvals.ok()).toBe(true);
    const approvalList: unknown = await approvals.json();
    if (!Array.isArray(approvalList) || approvalList.length === 0)
      throw new TypeError("no persisted Approval to test");
    const approval = record(approvalList[0], "Approval");
    if (typeof approval.id !== "string") throw new TypeError("Approval id missing");
    const eventsPath = origin + "/api/work-items/" + workItemId +
      "/approvals/" + approval.id + "/qa-events";
    const before = await page.request.get(eventsPath);
    expect(before.ok()).toBe(true);
    const original = await before.text();
    for (const obsolete of ["report", "submit", "retest-failed", "disposition", "accept"]) {
      const refused = await page.request.post(eventsPath.replace(/\/qa-events$/, "/qa/" + obsolete), {
        data: {},
        headers: { origin },
      });
      expect(refused.ok(), obsolete + " must have no current mutation admission").toBe(false);
    }
    const after = await page.request.get(eventsPath);
    expect(after.ok()).toBe(true);
    expect(await after.text()).toBe(original);
  });

  test("refuses final or phase acceptance without the complete declared surface/state corpus", () => {
    // This test deliberately remains red while missing phase producers and
    // reference review exist. A green single-surface screenshot is not IA26.
    if (phase !== null && phase !== "IA38" && phase !== "IA39")
      throw new TypeError("required signed rendered phase producer is not implemented: " + phase);
    expect(manifest.status).toBe("active-derived-comparison-evidence");
    expect(items).toHaveLength(38);
    const allStates = items.flatMap((item: unknown) => {
      const row = record(item, "SURF");
      const states = row.states;
      if (!Array.isArray(states)) throw new TypeError("required SURF states missing");
      return states.map((state: unknown) => String(row.id) + "/" + String(state));
    });
    const captured = existsSync("test-results/ia26/manifest.json")
      ? record(JSON.parse(readFileSync("test-results/ia26/manifest.json", "utf8")) as unknown, "actual evidence")
      : {};
    const rows = Array.isArray(captured.captures) ? captured.captures : [];
    const seen = new Set(rows.map((entry: unknown) => {
      const row = record(entry, "capture");
      return String(row.surface) + "/" + String(row.state);
    }));
    expect(allStates.filter((key) => !seen.has(key))).toEqual([]);
  });
});
