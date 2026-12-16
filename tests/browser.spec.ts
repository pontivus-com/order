/**
 * P7 IA26 actual Chromium capture and refusal producer. The Bun fixture process
 * serves the unmodified production Workbench and canonical persisted SQLite
 * history through Order's authenticated HTTP boundary. Static atlas snapshots
 * are comparison material only; they are never runtime success or QA verdicts.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { CandidateReviewEventSchema, ExecutionTaskSchema, RunEventSchema, RunSchema, type WorkItem, WorkItemSchema } from "../src/core/contracts.ts";

const phaseSurfaceIds = {
  IA27_28: ["SURF-APP-001", "SURF-QUEUE-001", "SURF-CREATE-001", "SURF-WI-001", "SURF-WI-CONTEXT-001"],
  IA29: ["SURF-STEP-WR-001", "SURF-MAT-SOURCE-001", "SURF-MAT-DOC-001", "SURF-MAT-DOC-RO-001", "SURF-CONF-DIRTY-DEST-001", "SURF-CONF-DIRTY-MATERIAL-001", "SURF-CONF-ARCHIVE-001", "SURF-CONF-DOC-GIT-001"],
  IA30: ["SURF-STEP-R1-001", "SURF-STEP-R2-001", "SURF-STEP-DESIGN-001", "SURF-STEP-PLAN-001", "SURF-MAT-ACTIVITY-001"],
  IA31: ["SURF-STEP-R3-001", "SURF-STEP-APPROVAL-001", "SURF-MAT-PROPOSAL-001", "SURF-MAT-APPROVAL-TASK-001"],
  IA32: ["SURF-STEP-EXEC-001", "SURF-MAT-EXEC-TASK-001"],
  IA38: ["SURF-STEP-ACCEPTANCE-001"],
  IA33: ["SURF-STEP-COMPLETE-001", "SURF-MAT-EVIDENCE-001"],
  IA34: ["SURF-SET-001", "SURF-SET-REPO-001", "SURF-SET-REPO-ADD-001", "SURF-SET-REPO-MOVE-001", "SURF-SET-OC-001", "SURF-SET-OC-RENAME-001", "SURF-SET-OC-ADD-001", "SURF-SET-OC-LOGIN-001", "SURF-SET-MODEL-001", "SURF-CONF-REPO-DISCONNECT-001", "SURF-CONF-OC-REMOVE-001"],
  IA39: null,
} as const;
const phases = Object.keys(phaseSurfaceIds);
const phase = process.env.PONTIVUS_ORDER_SIGNED_RENDERED_PHASE ?? null;
const diagnostic = process.env.PONTIVUS_ORDER_IA26_DIAGNOSTIC === "1";
if (phase !== null && !phases.some((value) => value === phase)) {
  throw new TypeError("unknown signed IA26 rendered phase: " + phase);
}
if (phase !== null && diagnostic) {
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

const certifyCaptureIndex = (
  reference: unknown,
  evidence: unknown,
  comparisons: unknown,
  selectedPhase: string | null,
  candidateSha: string,
  currentAuthorityBlobs: Readonly<Record<string, string>>,
): Readonly<{ requiredStates: number; captures: number }> => {
  const object = (value: unknown, label: string): Record<string, unknown> => {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      throw new TypeError(label + " must be a record");
    return value as Record<string, unknown>;
  };
  const name = (value: unknown, label: string): string => {
    if (typeof value !== "string" || value.length === 0)
      throw new TypeError(label + " must be a nonempty string");
    return value;
  };
  const list = (value: unknown, label: string): unknown[] => {
    if (!Array.isArray(value)) throw new TypeError(label + " must be a list");
    return value;
  };
  if (selectedPhase !== null && !(selectedPhase in phaseSurfaceIds))
    throw new TypeError("unknown signed rendered phase");
  const source = object(reference, "reference manifest");
  if (source.status !== "active-derived-comparison-evidence")
    throw new TypeError("reference authority has not been independently admitted");
  const bindings = object(source.authority, "reference authority");
  for (const key of ["p3", "p4", "theme", "design"]) {
    const binding = object(bindings[key], key + " authority");
    if (name(binding.blob, key + " blob") !== currentAuthorityBlobs[key])
      throw new TypeError("reference authority differs from current " + key);
  }
  const declared = list(source.surfaces, "reference surfaces")
    .map((value) => object(value, "reference SURF"));
  const byId = new Map(declared.map((entry) => [name(entry.id, "SURF id"), entry]));
  if (byId.size !== 38 || declared.length !== 38)
    throw new TypeError("reference surface identity is missing or duplicated");
  const partition = Object.entries(phaseSurfaceIds)
    .filter(([phaseName]) => phaseName !== "IA39")
    .flatMap(([, ids]) => ids ?? []);
  if (partition.length !== 38 || new Set(partition).size !== 38 ||
      partition.some((id) => !byId.has(id)))
    throw new TypeError("signed phase SURF allocation differs from the 38 reference identities");
  const owned = selectedPhase === null || selectedPhase === "IA39"
    ? [...byId.keys()]
    : [...(phaseSurfaceIds[selectedPhase as keyof typeof phaseSurfaceIds] ?? [])];
  const artifact = object(evidence, "capture manifest");
  if (artifact.phase !== (selectedPhase ?? "FINAL"))
    throw new TypeError("capture phase differs from selected signed phase");
  if (artifact.candidateSha !== candidateSha || !/^[0-9a-f]{40}$/.test(candidateSha))
    throw new TypeError("capture candidate differs from checked-out HEAD");
  if (artifact.referenceStatus !== source.status ||
      JSON.stringify(artifact.authority) !== JSON.stringify(source.authority) ||
      artifact.evidenceOnly !== true)
    throw new TypeError("capture reference authority or evidence identity differs");
  const rows = list(artifact.captures, "captures").map((value) => object(value, "capture"));
  const index = list(comparisons, "comparison index").map((value) => object(value, "comparison"));
  const byComparisonId = new Map(index.map((entry) => [name(entry.id, "comparison id"), entry]));
  if (byComparisonId.size !== index.length || index.length !== rows.length)
    throw new TypeError("comparison index is missing or duplicated");
  const seenIds = new Set<string>();
  const seenComparisons = new Set<string>();
  const seenStates = new Set<string>();
  const seenRequiredQueries = new Set<string>();
  const mediumSurfaces = new Set<string>();
  for (const row of rows) {
    const id = name(row.id, "capture id");
    if (seenIds.has(id)) throw new TypeError("duplicate capture id: " + id);
    seenIds.add(id);
    const surface = name(row.surface, "capture SURF");
    if (!owned.includes(surface)) throw new TypeError("capture belongs to wrong signed phase: " + surface);
    const entry = byId.get(surface);
    if (entry === undefined) throw new TypeError("capture SURF is not declared");
    const state = name(row.state, "capture state");
    if (!list(entry.states, "SURF states").includes(state))
      throw new TypeError("capture state is not declared: " + surface + "/" + state);
    const scopes = entry.stateCaptureScopes === undefined ? null :
      object(entry.stateCaptureScopes, "state scopes");
    const scope = scopes?.[state] ?? entry.captureScope;
    if (row.captureScope !== scope || row.referenceCaptureScope !== scope)
      throw new TypeError("capture and reference scopes differ");
    const viewport = object(row.viewport, "capture viewport");
    const referenceViewport = object(row.referenceViewport, "reference viewport");
    const width = viewport.width;
    const height = viewport.height;
    if (typeof width !== "number" || !Number.isFinite(width) || width <= 0 ||
        typeof height !== "number" || !Number.isFinite(height) || height <= 0 ||
        referenceViewport.width !== width || referenceViewport.height !== height)
      throw new TypeError("capture and reference viewport dimensions differ");
    const viewportClass = width >= 1280 ? "wide" : width >= 800 ? "medium" : "narrow";
    if (row.viewportClass !== viewportClass ||
        !list(entry.viewports, "SURF viewports").includes(viewportClass))
      throw new TypeError("capture viewport class differs from P4 or SURF declaration");
    const theme = name(row.theme, "capture theme");
    const effectiveTheme = name(row.effectiveTheme, "effective theme");
    if (!list(entry.themes, "SURF themes").includes(theme) ||
        !["light", "dark"].includes(effectiveTheme) ||
        (theme !== "system" && theme !== effectiveTheme) ||
        row.referenceTheme !== theme || row.referenceEffectiveTheme !== effectiveTheme)
      throw new TypeError("capture and reference themes differ");
    const selection = object(row.selection, "capture selection");
    const referenceSelection = object(row.referenceSelection, "reference selection");
    const current = name(selection.current, "current stage");
    const selected = name(selection.selected, "selected stage");
    const reached = list(selection.reached, "reached stages");
    if (reached.some((stage) => typeof stage !== "string") ||
        JSON.stringify(selection) !== JSON.stringify(referenceSelection) ||
        row.currentness !== row.referenceCurrentness ||
        !["CURRENT", "HISTORICAL", "UNREACHED"].includes(row.currentness as string))
      throw new TypeError("capture currentness or selection differs from reference");
    const stateSelections = entry.stateSelections === undefined ? null :
      object(entry.stateSelections, "state selections");
    if (stateSelections?.[state] !== undefined) {
      const expected = object(stateSelections[state], "state selection");
      if (expected.current !== current || expected.selected !== selected)
        throw new TypeError("capture selection differs from declared state selection");
    }
    const requiredQueries = entry.stateRequiredQueries === undefined ? null :
      object(entry.stateRequiredQueries, "required state queries");
    if (requiredQueries?.[state] !== undefined) {
      const required = object(requiredQueries[state], "required state query");
      const query = object(row.referenceQuery, "reference query");
      for (const [key, allowed] of Object.entries(required))
        if (!list(allowed, key + " allowed values").includes(query[key]))
          throw new TypeError("capture reference query lacks exact " + key);
        else seenRequiredQueries.add([surface, state, key, query[key]].join("/"));
    }
    if (row.candidateSha !== candidateSha || row.referenceManifestStatus !== source.status ||
        !["CHANGE", "DEFECT", "INVESTIGATION", "AUDIT"].includes(row.workItemKind as string))
      throw new TypeError("capture candidate, kind or reference status differs");
    name(row.fixture, "fixture identity");
    name(row.runtimeRoute, "runtime route");
    const actualPath = name(row.actualPath, "actual PNG path");
    const referencePath = name(row.referencePath, "reference PNG path");
    const comparison = byComparisonId.get(id);
    if (comparison === undefined || comparison.runtime !== actualPath ||
        comparison.reference !== referencePath || comparison.scope !== scope ||
        JSON.stringify(comparison.viewport) !== JSON.stringify(viewport) ||
        comparison.effectiveTheme !== effectiveTheme)
      throw new TypeError("comparison index differs from capture: " + id);
    const comparisonKey = JSON.stringify([surface, state, row.referenceQuery ?? null,
      viewport, theme, effectiveTheme, selection, row.currentness, scope]);
    if (seenComparisons.has(comparisonKey)) throw new TypeError("duplicate comparison: " + id);
    seenComparisons.add(comparisonKey);
    seenStates.add(surface + "/" + state);
    if (width === 1000 && height === 800) mediumSurfaces.add(surface);
  }
  for (const surface of owned) {
    const entry = byId.get(surface);
    if (entry === undefined) throw new TypeError("signed phase surface missing from reference");
    for (const state of list(entry.states, "SURF states"))
      if (!seenStates.has(surface + "/" + name(state, "SURF state")))
        throw new TypeError("required signed state missing: " + surface + "/" + state);
    const requiredQueries = entry.stateRequiredQueries === undefined ? null :
      object(entry.stateRequiredQueries, "required state queries");
    if (requiredQueries !== null)
      for (const [state, queryValue] of Object.entries(requiredQueries))
        for (const [key, allowed] of Object.entries(object(queryValue, "required state query")))
          for (const value of list(allowed, key + " allowed values"))
            if (!seenRequiredQueries.has([surface, state, key, name(value, "query value")].join("/")))
              throw new TypeError("required signed query variant missing: " + surface + "/" + state + "/" + key + "/" + value);
    if (!mediumSurfaces.has(surface))
      throw new TypeError("required 1000px medium comparison missing: " + surface);
  }
  return { requiredStates: seenStates.size, captures: rows.length };
};

const certifyPngGeometry = (
  actual: Buffer,
  reference: Buffer,
  captureScope: string,
  viewport: Readonly<{ width: number; height: number }>,
): Readonly<{ width: number; height: number }> => {
  const dimensions = (png: Buffer): Readonly<{ width: number; height: number }> => {
    if (png.length < 24 || !png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
        png.toString("ascii", 12, 16) !== "IHDR")
      throw new TypeError("capture is not a PNG with an IHDR geometry record");
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    if (width === 0 || height === 0) throw new TypeError("capture PNG geometry is empty");
    return { width, height };
  };
  const actualDimensions = dimensions(actual);
  const referenceDimensions = dimensions(reference);
  if (actualDimensions.width !== referenceDimensions.width ||
      actualDimensions.height !== referenceDimensions.height)
    throw new TypeError("actual and reference capture geometry differ");
  if (captureScope === "full-workbench") {
    if (actualDimensions.width !== viewport.width || actualDimensions.height !== viewport.height)
      throw new TypeError("full-workbench capture geometry differs from page viewport");
  } else if (captureScope !== "primary-composition" && captureScope !== "component-reference") {
    throw new TypeError("capture scope is not declared");
  }
  return actualDimensions;
};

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

type ShellCaptureState = Readonly<{ surface: typeof phaseSurfaceIds.IA27_28[number]; state: string }>;
const shellCaptureStates = (): readonly ShellCaptureState[] => {
  const declared = items.map((value: unknown) => record(value, "SURF"));
  return phaseSurfaceIds.IA27_28.flatMap((surface) => {
    const entry = declared.find((item) => item.id === surface);
    if (entry === undefined || !Array.isArray(entry.states))
      throw new TypeError("IA27/28 SURF or states missing: " + surface);
    return entry.states.map((state: unknown) => {
      if (typeof state !== "string") throw new TypeError("IA27/28 state is not a string");
      return { surface, state };
    });
  });
};
const shellStageLabel = (stage: string): string => ({
  IDEA: "Work request", R1: "Research", R2: "Requirements", DESIGN: "Solution design", PLAN: "Implementation plan",
  R3: "Readiness review", AWAITING_SIGNOFF: "Approval", EXECUTION: "Implementation",
  AWAITING_ACCEPTANCE: "Acceptance", COMPLETE: "Complete",
} as Record<string, string>)[stage] ?? stage;
const reachedStageLabels = (stage: WorkItem["stage"]): readonly string[] => {
  const stages = ["IDEA", "R1", "R2", "DESIGN", "PLAN", "R3", "AWAITING_SIGNOFF",
    "EXECUTION", "AWAITING_ACCEPTANCE", "COMPLETE"] as const;
  const index = stages.indexOf(stage);
  if (index < 0) throw new TypeError("capture WorkItem stage is not declared: " + stage);
  return stages.slice(0, index + 1).map(shellStageLabel);
};

const prepareShellState = async (
  page: Page,
  workItemId: string,
  auditId: string,
  blockedId: string,
  requested: ShellCaptureState,
): Promise<Readonly<{ fixture: string; route: string; root: Locator; current: string; selected: string;
  workItemId: string | null }>> => {
  if (origin === undefined) throw new TypeError("real daemon fixture is unavailable");
  const queue = async (project: "fixture" | "empty" = "fixture"): Promise<void> => {
    await page.goto(origin + "/?project=" + project);
    await expect(page.getByTestId("work-item-queue")).toBeVisible();
    await expect(page.getByTestId("work-item-toolbar-identity")).toHaveCount(0);
  };
  const workItem = async (): Promise<void> => {
    await page.goto(origin + "/?workItem=" + workItemId);
    await expect(page.getByTestId("work-item-toolbar-identity")).toBeVisible();
    await expect(page.getByTestId("work-item-heading")).toHaveText("fixture");
  };
  const shell = page.getByTestId("workbench-app-shell");
  const toolbar = page.getByTestId("workbench-toolbar");
  let selected = "NONE";
  switch (requested.surface + "/" + requested.state) {
    case "SURF-APP-001/default":
    case "SURF-APP-001/toolbar-queue":
    case "SURF-QUEUE-001/populated":
    case "SURF-QUEUE-001/source-diagnostic":
    case "SURF-QUEUE-001/acceptance-pending":
      await queue();
      if (requested.state === "source-diagnostic")
        await expect(page.getByTestId("source-diagnostics")).toBeVisible();
      else if (requested.state === "acceptance-pending")
        await expect(page.getByTestId("work-item-row-" + workItemId)).toBeVisible();
      break;
    case "SURF-APP-001/readiness-blocked":
      await queue("empty");
      await expect(page.getByTestId("installation-readiness")).toBeVisible();
      break;
    case "SURF-QUEUE-001/empty":
      await queue("empty");
      await expect(page.getByText("No work items", { exact: true })).toBeVisible();
      break;
    case "SURF-QUEUE-001/no-match":
      await queue();
      await page.getByPlaceholder("Search work items").fill("no-such-workitem-ia27-28");
      await expect(page.getByText("No matching work items", { exact: true })).toBeVisible();
      break;
    case "SURF-APP-001/toolbar-workitem":
    case "SURF-WI-001/default":
    case "SURF-WI-001/current-action":
    case "SURF-WI-001/acceptance-current":
      await workItem();
      await expect(page.getByRole("heading", { name: "Acceptance", exact: true })).toBeVisible();
      selected = "AWAITING_ACCEPTANCE";
      break;
    case "SURF-APP-001/toolbar-settings":
      await page.goto(origin + "/settings/repositories");
      await expect(toolbar.locator(".order-workbench-destination-label")).toHaveText("Settings");
      break;
    case "SURF-CREATE-001/ordinary":
      await queue();
      await page.getByRole("button", { name: "New work item", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Create work item", exact: true })).toBeVisible();
      await expect(page.getByTestId("create-work-item-location")).toBeVisible();
      await expect(page.getByLabel("Linked remediation parent")).toHaveCount(0);
      break;
    case "SURF-CREATE-001/linked-remediation":
      await page.goto(origin + "/?workItem=" + auditId);
      await expect(page.getByTestId("work-item-heading")).toHaveText("Fixture completed audit");
      await page.getByRole("button", { name: "Create linked remediation", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Create linked remediation", exact: true })).toBeVisible();
      await expect(page.getByLabel("Linked remediation parent")).toContainText("Fixture completed audit");
      await expect(page.getByTestId("linked-remediation-project")).toContainText("fixture");
      selected = "COMPLETE";
      break;
    case "SURF-WI-001/blocked":
      await page.goto(origin + "/?workItem=" + blockedId);
      await expect(page.getByTestId("work-item-heading")).toHaveText("Fixture blocked work");
      await expect(page.getByRole("button", { name: "Inspect Research", exact: true }))
        .toHaveAttribute("aria-current", "step");
      selected = "R1";
      break;
    case "SURF-WI-CONTEXT-001/document":
      await workItem();
      await page.getByRole("button", { name: "Inspect Research", exact: true }).click();
      await page.getByTestId("workitem-context-toggle").click();
      await expect(page.getByTestId("selected-view-context"))
        .toContainText("Research ·");
      selected = "R1";
      break;
    case "SURF-WI-CONTEXT-001/run":
      await workItem();
      // The signed execution fixture retains the exact model carrier for its
      // Builder Run; the older seeded Research Run does not.
      await page.getByRole("button", { name: "Inspect Implementation", exact: true }).click();
      // P4 medium uses the existing master drawer. Select the task first so
      // its child attempts are materialized, then reopen the drawer for Run 1.
      await page.getByRole("button", { name: "Approved tasks", exact: true }).click({ timeout: 5000 });
      await page.getByRole("navigation", { name: "Approved tasks" })
        .getByRole("button", { name: /make the target correct/ }).click({ timeout: 5000 });
      await page.getByRole("button", { name: "Approved tasks", exact: true }).click({ timeout: 5000 });
      await page.getByRole("navigation", { name: "Approved tasks" })
        .getByRole("button", { name: /Builder · Attempt 1/ }).click({ timeout: 5000 });
      await page.getByTestId("workitem-context-toggle").click();
      await expect(page.getByTestId("selected-view-context"))
        .toContainText("Implementation ·");
      await expect(page.getByText("Historical Run inspection unavailable", { exact: true })).toHaveCount(0);
      selected = "EXECUTION";
      break;
    case "SURF-WI-CONTEXT-001/proposal":
      await workItem();
      await page.getByRole("button", { name: "Inspect Readiness review", exact: true }).click();
      await page.getByRole("button", { name: /Attempt 1/ }).first().click({ timeout: 5000 });
      await page.getByTestId("inspect-proposed-document-change").first().click({ timeout: 5000 });
      await page.getByTestId("workitem-context-toggle").click();
      await expect(page.getByTestId("selected-view-context"))
        .toContainText("Readiness review ·");
      selected = "R3";
      break;
    case "SURF-WI-CONTEXT-001/approval":
      await workItem();
      await page.getByRole("button", { name: "Inspect Approval", exact: true }).click();
      await page.getByTestId("workitem-context-toggle").click();
      await expect(page.getByTestId("selected-view-context"))
        .toContainText("Approval ·");
      selected = "AWAITING_SIGNOFF";
      break;
    case "SURF-WI-CONTEXT-001/task":
      await workItem();
      await page.getByRole("button", { name: "Inspect Implementation", exact: true }).click();
      await page.getByTestId("workitem-context-toggle").click();
      await expect(page.getByTestId("selected-view-context"))
        .toContainText("Implementation ·");
      selected = "EXECUTION";
      break;
    case "SURF-WI-CONTEXT-001/acceptance":
      await workItem();
      await page.getByTestId("workitem-context-toggle").click();
      await expect(page.getByRole("heading", { name: "Technical context", exact: true })).toBeVisible();
      await expect(page.getByTestId("selected-view-context"))
        .toContainText("Acceptance ·");
      selected = "AWAITING_ACCEPTANCE";
      break;
    default:
      throw new TypeError("IA27/28 state lacks actual runtime dispatch: " + requested.surface + "/" + requested.state);
  }
  const root = requested.surface === "SURF-APP-001" && requested.state.startsWith("toolbar-")
    ? toolbar
    : requested.surface === "SURF-WI-001"
      ? page.getByTestId("work-item-toolbar-identity")
      : shell;
  await expect(root).toBeVisible();
  const selectedWorkItem = selected !== "NONE";
  const current = !selectedWorkItem ? "NONE" : requested.state === "blocked" ? "R1" :
    requested.state === "linked-remediation" ? "COMPLETE" : "AWAITING_ACCEPTANCE";
  return {
    fixture: requested.state === "linked-remediation" ? "terminal-audit-r1-run" :
      requested.state === "blocked" ? "blocked-research-run" :
        selectedWorkItem ? "signed-qa-sqlite-history" : "project-source-git-sqlite",
    route: new URL(page.url()).pathname + new URL(page.url()).search,
    root, current, selected,
    workItemId: !selectedWorkItem ? null : requested.state === "blocked" ? blockedId :
      requested.state === "linked-remediation" ? auditId : workItemId,
  };
};

type DocumentCaptureState = Readonly<{ surface: typeof phaseSurfaceIds.IA29[number]; state: string }>;
const documentCaptureStates = (): readonly DocumentCaptureState[] =>
  phaseSurfaceIds.IA29.flatMap((surface) => {
    const entry = items.map((value: unknown) => record(value, "SURF")).find((row) => row.id === surface);
    if (entry === undefined || !Array.isArray(entry.states))
      throw new TypeError("IA29 surface or states missing: " + surface);
    return entry.states.map((state: unknown) => {
      if (typeof state !== "string") throw new TypeError("IA29 state is not a string");
      return { surface, state };
    });
  });

const prepareDocumentState = async (
  page: Page,
  work: Readonly<Record<"idea" | "document" | "staleSource" | "staleDocument" | "signed" | "audit", string>>,
  requested: DocumentCaptureState,
): Promise<Readonly<{ fixture: string; root: Locator; current: WorkItem["stage"]; selected: string; workItemId: string }>> => {
  if (origin === undefined) throw new TypeError("real daemon fixture is unavailable");
  const key = requested.surface + "/" + requested.state;
  const source = requested.surface === "SURF-STEP-WR-001" ||
    requested.surface === "SURF-MAT-SOURCE-001" ||
    requested.surface === "SURF-CONF-DIRTY-DEST-001" ||
    requested.surface === "SURF-CONF-ARCHIVE-001" ||
    requested.surface === "SURF-CONF-DOC-GIT-001";
  const stale = key === "SURF-STEP-WR-001/stale" || key === "SURF-MAT-DOC-001/stale";
  const historical = requested.surface === "SURF-MAT-DOC-RO-001";
  const readOnlySource = key === "SURF-STEP-WR-001/read-only";
  const id = stale ? (source ? work.staleSource : work.staleDocument) :
    historical || readOnlySource ? work.signed : source ? work.idea : work.document;
  const itemResponse = await page.request.get(origin + "/api/work-items/" + id);
  expect(itemResponse.ok()).toBe(true);
  const item = WorkItemSchema.parse(await itemResponse.json());
  await page.goto(origin + "/?workItem=" + id);
  await expect(page.getByTestId("work-item-toolbar-identity")).toBeVisible();
  const select = async (name: string): Promise<void> => {
    await page.getByRole("button", { name: "Inspect " + name, exact: true }).click();
  };
  if (source) {
    if (readOnlySource) await select("Work request");
    await expect(page.getByTestId("source-document-material")).toBeVisible();
  } else {
    if (historical) await select(requested.state === "signed-acceptance" ? "Readiness review" : "Research");
    await expect(page.getByTestId("lifecycle-document-material")).toBeVisible();
  }
  const document = page.getByTestId(source ? "source-document-material" : "lifecycle-document-material");
  const editable = async (): Promise<void> => {
    await document.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(document.getByTestId("markdown-editor-body")).toBeVisible();
  };
  const dirty = async (): Promise<void> => {
    await editable();
    const label = source ? "Work request Markdown source" : "Research Markdown source";
    await document.getByRole("textbox", { name: label }).press("End");
    await document.getByRole("textbox", { name: label }).pressSequentially(" IA29 unsaved edit");
    await expect(document.getByText("Unsaved", { exact: true })).toBeVisible();
  };
  let root = page.getByTestId("workbench-app-shell");
  switch (key) {
    case "SURF-STEP-WR-001/active":
    case "SURF-MAT-SOURCE-001/read":
      await expect(document.getByTestId("markdown-document-view")).toBeVisible();
      break;
    case "SURF-STEP-WR-001/read-only":
      await expect(document.getByTestId("markdown-document-readonly")).toBeVisible();
      break;
    case "SURF-STEP-WR-001/stale":
      await expect(page.getByText(/Work request source (changed|needs attention)/).first()).toBeVisible();
      break;
    case "SURF-MAT-SOURCE-001/edit":
    case "SURF-MAT-SOURCE-001/preview":
    case "SURF-MAT-SOURCE-001/split":
    case "SURF-MAT-DOC-001/edit":
    case "SURF-MAT-DOC-001/preview":
    case "SURF-MAT-DOC-001/split": {
      await editable();
      const mode = requested.state === "edit" ? "Edit" : requested.state === "preview" ? "Preview" : "Split";
      await document.getByRole("button", { name: mode, exact: true }).click();
      await expect(document.getByTestId("markdown-editor-body"))
        .toHaveClass(new RegExp("order-editor-mode-" + mode.toLowerCase()));
      break;
    }
    case "SURF-MAT-SOURCE-001/dirty":
      await dirty();
      break;
    case "SURF-MAT-SOURCE-001/conflict": {
      await dirty();
      const response = await page.request.get(origin + "/api/work-items/" + id + "/source");
      expect(response.ok()).toBe(true);
      const snapshot = record(await response.json(), "source snapshot");
      if (typeof snapshot.sha256 !== "string" || typeof snapshot.bodyMarkdown !== "string")
        throw new TypeError("current source identity is absent");
      const changed = await page.request.put(origin + "/api/work-items/" + id + "/source/body", {
        headers: { origin }, data: {
          expectedSha256: snapshot.sha256, bodyMarkdown: snapshot.bodyMarkdown + "\nConcurrent source change.\n",
        },
      });
      expect(changed.ok()).toBe(true);
      await document.getByRole("button", { name: "Save", exact: true }).click();
      await expect(document.getByText("Canonical document changed", { exact: true })).toBeVisible();
      break;
    }
    case "SURF-MAT-DOC-001/stale":
      await expect(document.getByTestId("document-maturity")
        .getByText("Stale", { exact: true })).toBeVisible();
      break;
    case "SURF-MAT-DOC-RO-001/current":
    case "SURF-MAT-DOC-RO-001/historical":
    case "SURF-MAT-DOC-RO-001/signed-acceptance":
      await expect(document.getByTestId("markdown-document-readonly")).toBeVisible();
      break;
    case "SURF-CONF-DIRTY-DEST-001/default":
      await dirty();
      await page.getByTestId("project-queue-link").click();
      root = page.getByRole("alertdialog", { name: "Discard unsaved Markdown?" });
      await expect(root).toBeVisible();
      break;
    case "SURF-CONF-DIRTY-MATERIAL-001/default":
      await dirty();
      await select("Work request");
      root = page.getByRole("alertdialog", { name: "Discard unsaved Markdown?" });
      await expect(root).toBeVisible();
      break;
    case "SURF-CONF-ARCHIVE-001/archive":
      await page.getByRole("button", { name: "Archive", exact: true }).click();
      root = page.getByRole("dialog", { name: "Archive work item?" });
      await expect(root).toBeVisible();
      break;
    case "SURF-CONF-ARCHIVE-001/restore": {
      const archived = await page.request.put(origin + "/api/work-items/" + id + "/archive", {
        headers: { origin }, data: { expectedArchived: false, archived: true },
      });
      expect(archived.ok()).toBe(true);
      await page.reload();
      await page.getByRole("button", { name: "Restore", exact: true }).click();
      root = page.getByRole("dialog", { name: "Restore work item?" });
      await expect(root).toBeVisible();
      break;
    }
    case "SURF-CONF-DOC-GIT-001/default":
    case "SURF-CONF-DOC-GIT-001/blocked": {
      await dirty();
      await document.getByRole("button", { name: "Save", exact: true }).click();
      await expect(document.getByTestId("document-git-controls")
        .getByRole("button", { name: "Save documentation to Git" })).toBeEnabled();
      await document.getByRole("button", { name: "Save documentation to Git" }).click();
      root = page.getByRole("dialog", { name: "Save WorkItem documentation to Git?" });
      await expect(root).toBeVisible();
      if (requested.state === "blocked") {
        const before = await page.request.get(origin + "/api/work-items/" + id + "/source");
        expect(before.ok()).toBe(true);
        const snapshot = record(await before.json(), "source snapshot");
        if (typeof snapshot.sha256 !== "string" || typeof snapshot.bodyMarkdown !== "string")
          throw new TypeError("current source identity is absent");
        const changed = await page.request.put(origin + "/api/work-items/" + id + "/source/body", {
          headers: { origin }, data: {
            expectedSha256: snapshot.sha256, bodyMarkdown: snapshot.bodyMarkdown + "\nConcurrent Git review change.\n",
          },
        });
        expect(changed.ok()).toBe(true);
        await root.getByRole("button", { name: "Save documentation to Git" }).click();
        await expect(root.getByText("Documentation Git save failed", { exact: true })).toBeVisible();
      }
      break;
    }
    default:
      throw new TypeError("IA29 state lacks actual runtime dispatch: " + key);
  }
  return {
    fixture: stale ? "persisted-document-with-external-repository-change" :
      historical ? "signed-qa-sqlite-history" : "editable-git-sqlite-document",
    root, current: item.stage,
    selected: readOnlySource ? "IDEA" : historical ? requested.state === "signed-acceptance" ? "R3" : "R1" :
      source ? "IDEA" : "R1",
    workItemId: id,
  };
};

type ProductiveCaptureState = Readonly<{ surface: typeof phaseSurfaceIds.IA30[number]; state: string }>;
const productiveCaptureStates = (): readonly ProductiveCaptureState[] =>
  phaseSurfaceIds.IA30.flatMap((surface) => {
    const entry = items.map((value: unknown) => record(value, "SURF")).find((row) => row.id === surface);
    if (entry === undefined || !Array.isArray(entry.states))
      throw new TypeError("IA30 surface or states missing: " + surface);
    return entry.states.map((state: unknown) => {
      if (typeof state !== "string") throw new TypeError("IA30 state is not a string");
      return { surface, state };
    });
  });

const prepareProductiveState = async (
  page: Page,
  ids: Readonly<Record<string, string>>,
  requested: ProductiveCaptureState,
): Promise<Readonly<{ fixture: string; current: WorkItem["stage"]; selected: string; workItemId: string }>> => {
  if (origin === undefined) throw new TypeError("real daemon fixture is unavailable");
  const activity = requested.surface === "SURF-MAT-ACTIVITY-001";
  const stage = activity ? "R1" :
    requested.surface === "SURF-STEP-R1-001" ? "R1" :
      requested.surface === "SURF-STEP-R2-001" ? "R2" :
        requested.surface === "SURF-STEP-DESIGN-001" ? "DESIGN" : "PLAN";
  const variant = requested.state === "closed" ? "signed-closed" :
    requested.state === "read-only" ? "signed-read-only" :
      requested.state === "document" ? "open" : requested.state;
  const fixture = variant.startsWith("signed-") ? "fixture" :
    stage === "R1" && variant === "blocked" ? "Fixture blocked work" :
      "Fixture IA30 " + stage + " " + variant;
  const id = ids[fixture];
  if (id === undefined) throw new TypeError("IA30 persisted fixture is absent: " + fixture);
  const itemResponse = await page.request.get(origin + "/api/work-items/" + id);
  expect(itemResponse.ok()).toBe(true);
  const item = WorkItemSchema.parse(await itemResponse.json());
  const runResponse = await page.request.get(origin + "/api/work-items/" + id + "/runs");
  expect(runResponse.ok()).toBe(true);
  const runs = RunSchema.array().parse(await runResponse.json());
  const run = runs.find((candidate) => candidate.stage === stage && candidate.role === "STAGE");
  const expectedStatus = variant === "required-input" ? "WAITING_FOR_INPUT" :
    variant === "blocked" ? "BLOCKED" :
      variant === "processing" ? "RUNNING" :
        variant === "open" ? "RUNNING" :
          variant === "signed-closed" ? "COMPLETED" : null;
  if (expectedStatus !== null && run?.status !== expectedStatus)
    throw new TypeError("IA30 persisted Run status differs from selected fixture: " + fixture);
  if (requested.state === "required-input" && run !== undefined) {
    const eventsPath = origin + "/api/runs/" + run.id + "/events?afterSequence=0";
    const before = await page.request.get(eventsPath);
    expect(before.ok()).toBe(true);
    const original = await before.text();
    const refused = await page.request.post(origin + "/api/runs/" + run.id + "/input", {
      headers: { origin }, data: {
        text: "An answer bound to another request must have no effect",
        requestEventId: "event_00000000-0000-4000-8000-000000000000",
      },
    });
    expect(refused.ok(), "a foreign required-input identity must be refused").toBe(false);
    const after = await page.request.get(eventsPath);
    expect(after.ok()).toBe(true);
    expect(await after.text()).toBe(original);
  }
  await page.goto(origin + "/?workItem=" + id);
  await expect(page.getByTestId("work-item-toolbar-identity")).toBeVisible();
  if (item.stage !== stage)
    await page.getByRole("button", { name: "Inspect " + shellStageLabel(stage), exact: true }).click();
  const wantsActivity = activity || ["open", "required-input", "processing", "blocked"].includes(requested.state);
  if (wantsActivity) {
    const material = page.getByTestId("stage-run-material");
    if (!(await material.isVisible()))
      await page.getByRole("button", { name: /View Attempt 1/ }).first().click();
    await expect(material).toBeVisible();
    await expect(material.getByTestId("selected-run-header")).toContainText("Attempt 1");
    if (requested.state === "required-input") {
      await expect(material.getByText("Which exact " + stage + " detail should be used?", { exact: true }))
        .toBeVisible();
      await expect(material.getByRole("textbox")).toBeVisible();
    } else if (requested.state === "open") {
      await expect(material.getByText(fixture + " exact preceding agent turn.", { exact: true }))
        .toBeVisible();
    } else if (requested.state === "blocked") {
      await expect(material.getByText(/Required .* authority is unavailable/).first()).toBeVisible();
    }
  } else {
    const document = page.getByTestId("lifecycle-document-material");
    if (!(await document.isVisible()))
      await page.getByRole("button", { name: "View " + shellStageLabel(stage) + " document", exact: true })
        .click();
    await expect(document).toBeVisible();
    if (requested.state === "stale")
      await expect(document.getByTestId("document-maturity").getByText("Stale", { exact: true })).toBeVisible();
    if (requested.state === "read-only")
      await expect(document.getByTestId("markdown-document-readonly")).toBeVisible();
  }
  return {
    fixture: variant.startsWith("signed-") ? "signed-qa-sqlite-history" :
      "ia30-" + stage.toLowerCase() + "-" + variant + "-git-sqlite-run",
    current: item.stage, selected: stage, workItemId: id,
  };
};

type ReviewCaptureState = Readonly<{ surface: typeof phaseSurfaceIds.IA31[number]; state: string }>;
const reviewCaptureStates = (): readonly ReviewCaptureState[] =>
  phaseSurfaceIds.IA31.flatMap((surface) => {
    const entry = items.map((value: unknown) => record(value, "SURF")).find((row) => row.id === surface);
    if (entry === undefined || !Array.isArray(entry.states))
      throw new TypeError("IA31 surface or states missing: " + surface);
    return entry.states.map((state: unknown) => {
      if (typeof state !== "string") throw new TypeError("IA31 state is not a string");
      return { surface, state };
    });
  });

const prepareReviewState = async (
  page: Page,
  ids: Readonly<Record<string, string>>,
  requested: ReviewCaptureState,
): Promise<Readonly<{ fixture: string; current: WorkItem["stage"]; selected: string;
  reached: readonly string[]; workItemId: string; root: Locator }>> => {
  if (origin === undefined) throw new TypeError("real daemon fixture is unavailable");
  const daemonOrigin = origin;
  const { surface, state } = requested;
  const fixture = surface === "SURF-STEP-R3-001" ?
    state === "ready" ? "Fixture IA31 Approval current" : "Fixture IA31 R3 " + state :
    surface === "SURF-STEP-APPROVAL-001" ?
      state === "signed-acceptance" ? "fixture" :
        "Fixture IA31 Approval " + (state === "signoff" ? "signed" : state) :
      surface === "SURF-MAT-PROPOSAL-001" ? "Fixture IA31 proposal " + state :
        "Fixture IA31 Approval " + (state === "historical" ? "signed" : "current");
  const id = ids[fixture];
  if (id === undefined) throw new TypeError("IA31 persisted fixture is absent: " + fixture);
  const itemResponse = await page.request.get(origin + "/api/work-items/" + id);
  expect(itemResponse.ok()).toBe(true);
  const item = WorkItemSchema.parse(await itemResponse.json());
  const selected = surface === "SURF-STEP-R3-001" || surface === "SURF-MAT-PROPOSAL-001"
    ? "R3" : "AWAITING_SIGNOFF";
  let reached = reachedStageLabels(item.stage);
  if (surface === "SURF-STEP-R3-001" && state === "return") {
    const runsResponse = await page.request.get(origin + "/api/work-items/" + id + "/runs");
    expect(runsResponse.ok()).toBe(true);
    const run = RunSchema.array().parse(await runsResponse.json())
      .find((candidate) => candidate.stage === "R3" && candidate.status === "COMPLETED");
    if (run === undefined) throw new TypeError("IA31 return Run missing");
    const eventsResponse = await page.request.get(origin + "/api/runs/" + run.id + "/events?afterSequence=0");
    expect(eventsResponse.ok()).toBe(true);
    const events = RunEventSchema.array().parse(await eventsResponse.json());
    if (!events.some((event) => event.event.tag === "STAGE_COMPLETED" &&
      event.event.completion.stage === "R3" && event.event.completion.outcome === "RETURN_TO_PLAN") ||
      !events.some((event) => event.event.tag === "CONFORMANCE_PASSED" && event.event.stage === "R3"))
      throw new TypeError("IA31 historical R3 reach lacks paired return/conformance proof");
    reached = reachedStageLabels("R3");
  }
  await page.goto(origin + "/?workItem=" + id);
  await expect(page.getByTestId("work-item-toolbar-identity")).toBeVisible();
  if (item.stage !== selected)
    await page.getByRole("button", { name: "Inspect " + shellStageLabel(selected), exact: true }).click();
  const workspace = page.getByTestId("review-workspace");
  let root = page.getByTestId("workbench-app-shell");
  if (surface === "SURF-STEP-R3-001") {
    await expect(workspace).toBeVisible();
    if (state === "ready")
      await expect(workspace.getByText("Ready for sign-off", { exact: true }).first()).toBeVisible();
    if (state === "return")
      await expect(workspace.getByText("Return to Implementation plan", { exact: true }).first()).toBeVisible();
    if (state === "required-input")
      await expect(workspace.getByText("Which exact readiness authority governs this decision?", { exact: true }))
        .toBeVisible();
  } else if (surface === "SURF-STEP-APPROVAL-001" ||
    surface === "SURF-MAT-APPROVAL-TASK-001") {
    await expect(workspace).toBeVisible();
    if (surface === "SURF-MAT-APPROVAL-TASK-001") {
      await workspace.getByRole("button", { name: "View task 1", exact: true }).click();
      await expect(workspace.getByText("Scope and boundaries", { exact: true })).toBeVisible();
      root = workspace.locator(".order-workbench-review");
    } else if (state === "current") {
      await expect(workspace.getByText("Ready for sign-off", { exact: true }).first()).toBeVisible();
      await expect(workspace.getByRole("button", { name: "Sign off exact package" })).toBeVisible();
    } else if (state === "stale") {
      await expect(workspace.getByText("Package stale", { exact: true }).first()).toBeVisible();
    } else {
      await expect(workspace.getByText("Approved", { exact: true }).first()).toBeVisible();
    }
  } else {
    if (!(await page.getByTestId("inspect-current-draft").first().isVisible())) {
      const attempt = page.getByRole("button", { name: /View Readiness attempt 1/ });
      if (await attempt.isVisible()) await attempt.click();
    }
    const currentDraft = page.getByTestId("inspect-current-draft").first();
    if (await currentDraft.isVisible()) await currentDraft.click();
    else await page.getByTestId("inspect-proposed-document-change").first().click();
    const proposal = page.getByTestId("proposal-review-workspace");
    await expect(proposal).toBeVisible();
    await expect(proposal.getByTestId("document-change-view")).toBeVisible();
    await expect(proposal.getByRole("button", { name: "View exact diff" })).toBeVisible();
    if (state === "failed") {
      const runsResponse = await page.request.get(origin + "/api/work-items/" + id + "/runs");
      expect(runsResponse.ok()).toBe(true);
      const run = RunSchema.array().parse(await runsResponse.json())
        .find((candidate) => candidate.stage === "R3" && candidate.status === "RUNNING");
      if (run === undefined) throw new TypeError("IA31 pending proposal Run missing");
      const eventsPath = origin + "/api/runs/" + run.id + "/events?afterSequence=0";
      const beforeResponse = await page.request.get(eventsPath);
      expect(beforeResponse.ok()).toBe(true);
      const before = RunEventSchema.array().parse(await beforeResponse.json());
      const created = before.filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_CREATED");
      if (created.length !== 1) throw new TypeError("IA31 failed-decision proposal identity is ambiguous");
      const proposalEventId = created[0]!.id;
      const rejectUrl = origin + "/api/run-events/" + proposalEventId + "/reject";
      let competingDispositionId: string | null = null;
      await page.route(rejectUrl, async (route) => {
        // APIRequestContext bypasses page.route and commits one real competing
        // decision before the original browser request reaches the daemon.
        const competing = await page.request.post(rejectUrl, { headers: { origin: daemonOrigin }, data: {} });
        expect(competing.ok()).toBe(true);
        const disposition = RunEventSchema.parse(await competing.json());
        if (disposition.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
          disposition.event.proposalEventId !== proposalEventId ||
          disposition.event.disposition !== "REJECTED")
          throw new TypeError("IA31 competing proposal decision did not persist exact REJECTED");
        competingDispositionId = disposition.id;
        await route.continue();
      });
      const refusedResponse = page.waitForResponse((response) =>
        response.url() === rejectUrl && response.request().method() === "POST");
      await proposal.getByRole("button", { name: "Reject", exact: true }).click();
      const refused = await refusedResponse;
      expect(refused.status()).toBe(409);
      const refusal = record(await refused.json(), "proposal decision refusal");
      expect(refusal.code).toBe("CURRENT_STATE_CONFLICT");
      await expect(proposal.getByText("Decision failed", { exact: true })).toBeVisible();
      await expect(proposal.getByTestId("document-change-view")).toBeVisible();
      const afterResponse = await page.request.get(eventsPath);
      expect(afterResponse.ok()).toBe(true);
      const after = RunEventSchema.array().parse(await afterResponse.json());
      const dispositions = after.filter((event) =>
        event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        event.event.proposalEventId === proposalEventId);
      expect(dispositions).toHaveLength(1);
      expect(dispositions[0]!.id).toBe(competingDispositionId);
      expect(after).toHaveLength(before.length + 1);
      await page.unroute(rejectUrl);
    }
    if (state === "applying")
      await expect(proposal.getByText("Adoption in progress", { exact: true }).first()).toBeVisible();
    if (state === "adopted" || state === "rejected")
      await expect(proposal.getByText(state === "adopted" ? "Adopted" : "Rejected", { exact: true }).first())
        .toBeVisible();
    if (state === "pending")
      await expect(proposal.getByText("Pending review", { exact: true }).first()).toBeVisible();
  }
  await expect(root).toBeVisible();
  return { fixture: "ia31-" + fixture, current: item.stage, selected, reached, workItemId: id, root };
};

type ExecutionCaptureState = Readonly<{ surface: typeof phaseSurfaceIds.IA32[number]; state: string;
  attempt: "builder-1" | "reviewer-2" | null }>;
const executionCaptureStates = (): readonly ExecutionCaptureState[] =>
  phaseSurfaceIds.IA32.flatMap((surface) => {
    const entry = items.map((value: unknown) => record(value, "SURF")).find((row) => row.id === surface);
    if (entry === undefined || !Array.isArray(entry.states))
      throw new TypeError("IA32 surface or states missing: " + surface);
    return entry.states.flatMap((state: unknown): ExecutionCaptureState[] => {
      if (typeof state !== "string") throw new TypeError("IA32 state is not a string");
      return state === "validation-recorded"
        ? (["builder-1", "reviewer-2"] as const).map((attempt) => ({ surface, state, attempt }))
        : [{ surface, state, attempt: null }];
    });
  });

const prepareExecutionState = async (
  page: Page, ids: Readonly<Record<string, string>>, requested: ExecutionCaptureState,
): Promise<Readonly<{ fixture: string; current: WorkItem["stage"]; selected: string;
  reached: readonly string[]; workItemId: string; root: Locator }>> => {
  if (origin === undefined) throw new TypeError("real daemon fixture is unavailable");
  const { state, attempt } = requested;
  const fixture = state === "ready" || state === "current" ? "Fixture IA32 ready" :
    state === "running" ? "Fixture IA32 running" : state === "blocked" ? "Fixture IA32 blocked" :
      state === "qa-blocked" ? "Fixture IA32 QA blocked" : "fixture";
  const id = ids[fixture];
  if (id === undefined) throw new TypeError("IA32 persisted fixture is absent: " + fixture);
  const itemResponse = await page.request.get(origin + "/api/work-items/" + id);
  expect(itemResponse.ok()).toBe(true);
  const item = WorkItemSchema.parse(await itemResponse.json());
  const tasksResponse = await page.request.get(origin + "/api/work-items/" + id + "/tasks");
  expect(tasksResponse.ok()).toBe(true);
  const tasks = ExecutionTaskSchema.array().parse(await tasksResponse.json());
  const task = tasks[0];
  if (task === undefined) throw new TypeError("IA32 signed task is absent: " + fixture);
  const runsResponse = await page.request.get(origin + "/api/work-items/" + id + "/runs");
  expect(runsResponse.ok()).toBe(true);
  const runs = RunSchema.array().parse(await runsResponse.json())
    .filter((run) => run.executionTaskId === task.id);
  if (state === "ready" || state === "current") {
    expect(task.state).toBe("TODO");
    expect(runs).toHaveLength(0);
  } else if (state === "running") {
    expect(task.state).toBe("RUNNING");
    expect(runs.some((run) => run.role === "BUILDER" && run.status === "RUNNING")).toBe(true);
  } else if (state === "blocked") {
    expect(task.state).toBe("BLOCKED");
    const blocked = runs.find((run) => run.status === "BLOCKED");
    if (blocked === undefined) throw new TypeError("IA32 task blocker Run is absent");
    const eventsResponse = await page.request.get(origin + "/api/runs/" + blocked.id + "/events?afterSequence=0");
    expect(eventsResponse.ok()).toBe(true);
    expect(RunEventSchema.array().parse(await eventsResponse.json()).some((entry) =>
      entry.event.tag === "VALIDATION_FAILED" && entry.event.classification === "BLOCKED_FOR_REANALYSIS"))
      .toBe(true);
  } else {
    const builder = runs.find((run) => run.role === "BUILDER" && run.attempt === 1);
    const reviewer = runs.find((run) => run.role === "REVIEWER" && run.attempt === 2);
    if (builder === undefined || reviewer === undefined || builder.status !== "COMPLETED" ||
      reviewer.status !== "COMPLETED")
      throw new TypeError("IA32 exact Builder/Reviewer attempt pair is absent");
    const reviewerEvents = await page.request.get(origin + "/api/runs/" + reviewer.id + "/events?afterSequence=0");
    expect(reviewerEvents.ok()).toBe(true);
    const events = RunEventSchema.array().parse(await reviewerEvents.json());
    if (!events.some((entry) => entry.event.tag === "VALIDATION_PASSED" && entry.event.stage === "V7") ||
      !events.some((entry) => entry.event.tag === "CANDIDATE_RECORDED"))
      throw new TypeError("IA32 selected Reviewer attempt lacks recorded validation");
    if (state === "qa-blocked") {
      expect(item.status).toBe("BLOCKED");
      const response = await page.request.get(origin + "/api/work-items/" + id +
        "/approvals/" + task.approvalId + "/qa-events");
      expect(response.ok()).toBe(true);
      expect(CandidateReviewEventSchema.array().parse(await response.json()).some((entry) =>
        entry.event.tag === "VERIFICATION_HELD")).toBe(true);
    }
  }
  const selected = "EXECUTION";
  await page.goto(origin + "/?workItem=" + id);
  await expect(page.getByTestId("work-item-toolbar-identity")).toBeVisible();
  if (item.stage !== selected)
    await page.getByRole("button", { name: "Inspect Implementation", exact: true }).click();
  const workspace = page.getByTestId("execution-workspace");
  await expect(workspace).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Approved tasks" });
  const openMaster = async () => {
    if (!(await nav.isVisible())) {
      await page.getByRole("button", { name: "Approved tasks", exact: true }).click();
    }
    await expect(nav).toBeVisible();
  };
  await openMaster();
  await nav.getByRole("button").filter({ hasText: task.objective }).first().click();
  const selectedRole = attempt === "builder-1" || state === "historical" || state === "historical-selection"
    ? "Implementation agent" : attempt === "reviewer-2" ? "Independent review" : null;
  if (selectedRole !== null) {
    await openMaster();
    await nav.getByRole("button", { name: new RegExp(selectedRole + " · Attempt " +
      (selectedRole === "Implementation agent" ? "1" : "2")) }).click();
    await expect(workspace.getByTestId("selected-run-header"))
      .toContainText("Attempt " + (selectedRole === "Implementation agent" ? "1" : "2"));
  }
  const detail = workspace.getByTestId("execution-task-detail");
  await expect(detail).toBeVisible();
  await expect(detail.getByText(task.objective, { exact: true }).first()).toBeVisible();
  if (state === "blocked") await expect(workspace.getByText(/Exact signed task needs plan reanalysis/).first())
    .toBeVisible();
  const root = page.getByTestId("workbench-app-shell");
  return { fixture: "ia32-" + fixture, current: item.stage, selected,
    reached: reachedStageLabels(item.stage), workItemId: id, root };
};

test.describe("rendered acceptance IA26 captures downstream Workbench", () => {
  test.beforeAll(async () => { origin = await startFixture(); });
  test.afterAll(async () => { await stopFixture(); });

  test("captures IA27/28 shell Queue Create WorkItem and Context from authenticated persisted state", async ({ page }) => {
    test.skip(phase !== "IA27_28", "this exact producer belongs to signed IA27/28 only");
    test.setTimeout(180_000);
    if (origin === undefined) throw new TypeError("real daemon fixture is unavailable");
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const workItemId = await authenticate(page);
    const workResponse = await page.request.get(origin + "/api/work-items/" + workItemId);
    expect(workResponse.ok()).toBe(true);
    const work = WorkItemSchema.parse(await workResponse.json());
    const allResponse = await page.request.get(origin + "/api/work-items");
    expect(allResponse.ok()).toBe(true);
    const works = WorkItemSchema.array().parse(await allResponse.json());
    const audit = works.find((item) =>
      item.schemaId === "audit-v2" && item.stage === "COMPLETE" && item.outcome === "AUDIT_COMPLETE");
    if (audit === undefined) throw new TypeError("persisted terminal Audit fixture missing");
    const blocked = works.find((item) =>
      item.schemaId === "change-v2" && item.stage === "R1" && item.status === "BLOCKED");
    if (blocked === undefined) throw new TypeError("persisted blocked WorkItem fixture missing");
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const outputRoot = resolve(process.env.IA26_EVIDENCE_DIR ?? "test-results/ia26");
    mkdirSync(outputRoot, { recursive: true });
    const captures: Array<Record<string, unknown>> = [];
    const required = shellCaptureStates();
    expect(required).toHaveLength(22);
    for (const requested of required) {
      // The 1000px P4 medium comparison is required for every owned state.
      // Boundary probes belong to the app shell and do not inflate state coverage.
      const dimensions = requested.surface === "SURF-APP-001" && requested.state === "default"
        ? [[1000, 800], [799, 900], [800, 900], [1279, 900], [1280, 900], [1440, 900], [760, 900]]
        : [[1000, 800]];
      for (const [width, height] of dimensions) {
        const viewportClass = width >= 1280 ? "wide" : width >= 800 ? "medium" : "narrow";
        for (const theme of width === 1000 && requested.state === "default"
          ? ["light", "dark", "system"] as const : ["light"] as const) {
          await page.setViewportSize({ width, height });
          await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
          await page.goto(origin + "/?project=fixture");
          await page.evaluate((mode) => {
            if (mode === "system") localStorage.removeItem("pontivus-order-theme");
            else localStorage.setItem("pontivus-order-theme", mode);
          }, theme);
          const actual = await prepareShellState(page, workItemId, audit.id, blocked.id, requested);
          const surface = items.map((value: unknown) => record(value, "SURF"))
            .find((entry) => entry.id === requested.surface);
          if (surface === undefined) throw new TypeError("IA27/28 surface disappeared from reference manifest");
          const stateScopes = surface.stateCaptureScopes === undefined ? null :
            record(surface.stateCaptureScopes, "state scopes");
          const captureScope = stateScopes?.[requested.state] ?? surface.captureScope;
          if (typeof captureScope !== "string") throw new TypeError("IA27/28 capture scope missing");
          const id = [requested.surface, requested.state, width, height, theme].join("-");
          const actualPath = id + "-actual.png";
          const referencePath = id + "-reference.png";
          const screenshot = captureScope === "full-workbench" ? page : actual.root;
          await screenshot.screenshot({ path: join(outputRoot, actualPath) });
          const reference = await page.context().newPage();
          try {
            await reference.setViewportSize({ width, height });
            await reference.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
            const url = pathToFileURL(resolve("docs/references/workbench-ui/reference-atlas.html"));
            url.searchParams.set("surf", requested.surface);
            url.searchParams.set("state", requested.state);
            url.searchParams.set("theme", theme);
            url.searchParams.set("kind", "CHANGE");
            url.searchParams.set("step", shellStageLabel(actual.selected));
            url.searchParams.set("current", shellStageLabel(actual.current));
            url.searchParams.set("reached", ["Work request", "Research", "Requirements", "Solution design",
              "Implementation plan", "Readiness review", "Approval", "Implementation"].join("|"));
            await reference.goto(url.toString());
            const screen = reference.locator('[data-surf="' + requested.surface + '"].active');
            await expect(screen).toBeVisible();
            await expect(screen).toHaveAttribute("data-state", requested.state);
            const crop = requested.surface === "SURF-WI-001" ? screen.locator(".toolbar-workitem") :
              requested.surface === "SURF-APP-001" && requested.state.startsWith("toolbar-")
                ? screen.locator(".toolbar") : screen;
            if (captureScope === "full-workbench") await reference.screenshot({ path: join(outputRoot, referencePath) });
            else await crop.screenshot({ path: join(outputRoot, referencePath) });
          } finally {
            await reference.close();
          }
          const selection = {
            current: shellStageLabel(actual.current), selected: shellStageLabel(actual.selected),
            reached: actual.current === "NONE" ? [] : ["Work request", "Research", "Requirements",
              "Solution design", "Implementation plan", "Readiness review", "Approval", "Implementation"],
          };
          captures.push({
            id, candidateSha, fixture: actual.fixture, runtimeRoute: actual.route,
            workItemKind: requested.state === "linked-remediation" ? "AUDIT" : "CHANGE",
            workItemId: actual.workItemId,
            workItemStage: actual.current, surface: requested.surface, state: requested.state,
            viewportClass, viewport: { width, height }, referenceViewport: { width, height },
            theme, effectiveTheme: theme === "dark" ? "dark" : "light",
            referenceTheme: theme, referenceEffectiveTheme: theme === "dark" ? "dark" : "light",
            captureScope, referenceCaptureScope: captureScope,
            selection, referenceSelection: selection,
            currentness: actual.selected === actual.current ? "CURRENT" : "HISTORICAL",
            referenceCurrentness: actual.selected === actual.current ? "CURRENT" : "HISTORICAL",
            referenceManifestStatus: manifest.status, actualPath, referencePath,
            schema_information: "UNREVIEWED", ux_interaction: "UNREVIEWED", visual_ui: "UNREVIEWED",
          });
        }
      }
    }
    expect(errors).toEqual([]);
    writeFileSync(join(outputRoot, "manifest.json"), JSON.stringify({
      candidateSha, authority: manifest.authority, phase: "IA27_28",
      referenceStatus: manifest.status, evidenceOnly: true, captures,
    }, null, 2) + "\n");
    writeFileSync(join(outputRoot, "comparison-index.json"), JSON.stringify(captures.map((entry) => ({
      id: entry.id, runtime: entry.actualPath, reference: entry.referencePath,
      scope: entry.captureScope, viewport: entry.viewport, effectiveTheme: entry.effectiveTheme,
    })), null, 2) + "\n");
    expect(new Set(captures.map((row) => row.surface + "/" + row.state)).size).toBe(required.length);
  });

  test("captures IA29 Work request, document and confirmations from authenticated persisted state", async ({ page }) => {
    test.skip(phase !== "IA29", "this exact producer belongs to signed IA29 only");
    test.setTimeout(180_000);
    if (origin === undefined) throw new TypeError("real daemon fixture is unavailable");
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await authenticate(page);
    const response = await page.request.get(origin + "/api/work-items");
    expect(response.ok()).toBe(true);
    const works = WorkItemSchema.array().parse(await response.json());
    const exact = (title: string): string => {
      const matches = works.filter((item) => item.title === title);
      if (matches.length !== 1) throw new TypeError("IA29 fixture identity missing or ambiguous: " + title);
      return matches[0]!.id;
    };
    const work = {
      idea: exact("Fixture editable work request"),
      document: exact("Fixture editable Research document"),
      staleSource: exact("Fixture stale work request"),
      staleDocument: exact("Fixture stale Research document"),
      signed: exact("fixture"),
      audit: exact("Fixture completed audit"),
    };
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const outputRoot = resolve(process.env.IA26_EVIDENCE_DIR ?? "test-results/ia26");
    mkdirSync(outputRoot, { recursive: true });
    const required = documentCaptureStates();
    expect(required).toHaveLength(22);
    const captures: Array<Record<string, unknown>> = [];
    for (const requested of required) {
      const dimensions = requested.surface === "SURF-STEP-WR-001" && requested.state === "active"
        ? [[1000, 800], [799, 900], [800, 900], [1279, 900], [1280, 900], [1440, 900], [760, 900]]
        : [[1000, 800]];
      for (const [width, height] of dimensions) {
        const viewportClass = width >= 1280 ? "wide" : width >= 800 ? "medium" : "narrow";
        for (const theme of width === 1000 && requested.state === "active"
          ? ["light", "dark", "system"] as const : ["light"] as const) {
          await page.setViewportSize({ width, height });
          await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
          await page.goto(origin + "/?project=fixture");
          await page.evaluate((mode) => {
            if (mode === "system") localStorage.removeItem("pontivus-order-theme");
            else localStorage.setItem("pontivus-order-theme", mode);
          }, theme);
          const actual = await prepareDocumentState(page, work, requested);
          const reached = reachedStageLabels(actual.current);
          const surface = items.map((value: unknown) => record(value, "SURF"))
            .find((entry) => entry.id === requested.surface);
          if (surface === undefined) throw new TypeError("IA29 SURF missing at capture");
          const stateScopes = surface.stateCaptureScopes === undefined ? null :
            record(surface.stateCaptureScopes, "state scopes");
          const captureScope = stateScopes?.[requested.state] ?? surface.captureScope;
          if (captureScope !== "full-workbench" && captureScope !== "component-reference")
            throw new TypeError("IA29 capture scope is undeclared");
          const id = [requested.surface, requested.state, width, height, theme].join("-");
          const actualPath = id + "-actual.png";
          const referencePath = id + "-reference.png";
          if (captureScope === "full-workbench")
            await page.screenshot({ path: join(outputRoot, actualPath) });
          else
            await actual.root.screenshot({ path: join(outputRoot, actualPath) });
          const reference = await page.context().newPage();
          try {
            await reference.setViewportSize({ width, height });
            await reference.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
            const url = pathToFileURL(resolve("docs/references/workbench-ui/reference-atlas.html"));
            url.searchParams.set("surf", requested.surface);
            url.searchParams.set("state", requested.state);
            url.searchParams.set("theme", theme);
            url.searchParams.set("kind", "CHANGE");
            url.searchParams.set("step", shellStageLabel(actual.selected));
            url.searchParams.set("current", shellStageLabel(actual.current));
            url.searchParams.set("reached", reached.join("|"));
            await reference.goto(url.toString());
            const screen = reference.locator('[data-surf="' + requested.surface + '"].active');
            await expect(screen).toBeVisible();
            await expect(screen).toHaveAttribute("data-state", requested.state);
            if (captureScope === "full-workbench")
              await reference.screenshot({ path: join(outputRoot, referencePath) });
            else
              await screen.locator(".dialog").screenshot({ path: join(outputRoot, referencePath) });
          } finally {
            await reference.close();
          }
          const selection = {
            current: shellStageLabel(actual.current), selected: shellStageLabel(actual.selected),
            reached,
          };
          const currentness = actual.current === actual.selected ? "CURRENT" : "HISTORICAL";
          captures.push({
            id, candidateSha, fixture: actual.fixture,
            runtimeRoute: new URL(page.url()).pathname + new URL(page.url()).search,
            workItemKind: "CHANGE", workItemId: actual.workItemId, workItemStage: actual.current,
            surface: requested.surface, state: requested.state,
            viewportClass, viewport: { width, height }, referenceViewport: { width, height },
            theme, effectiveTheme: theme === "dark" ? "dark" : "light",
            referenceTheme: theme, referenceEffectiveTheme: theme === "dark" ? "dark" : "light",
            captureScope, referenceCaptureScope: captureScope,
            selection, referenceSelection: selection, currentness, referenceCurrentness: currentness,
            referenceManifestStatus: manifest.status, actualPath, referencePath,
            schema_information: "UNREVIEWED", ux_interaction: "UNREVIEWED", visual_ui: "UNREVIEWED",
          });
        }
      }
    }
    expect(errors).toEqual([]);
    writeFileSync(join(outputRoot, "manifest.json"), JSON.stringify({
      candidateSha, authority: manifest.authority, phase: "IA29",
      referenceStatus: manifest.status, evidenceOnly: true, captures,
    }, null, 2) + "\n");
    writeFileSync(join(outputRoot, "comparison-index.json"), JSON.stringify(captures.map((entry) => ({
      id: entry.id, runtime: entry.actualPath, reference: entry.referencePath,
      scope: entry.captureScope, viewport: entry.viewport, effectiveTheme: entry.effectiveTheme,
    })), null, 2) + "\n");
    expect(new Set(captures.map((row) => row.surface + "/" + row.state)).size).toBe(required.length);
  });

  test("captures IA30 productive stages and Activity from authenticated persisted Runs", async ({ page }) => {
    test.skip(phase !== "IA30", "this exact producer belongs to signed IA30 only");
    test.setTimeout(180_000);
    if (origin === undefined) throw new TypeError("real daemon fixture is unavailable");
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await authenticate(page);
    const response = await page.request.get(origin + "/api/work-items");
    expect(response.ok()).toBe(true);
    const works = WorkItemSchema.array().parse(await response.json());
    const ids = Object.fromEntries(works.map((item) => [item.title, item.id]));
    if (Object.keys(ids).length !== works.length) throw new TypeError("IA30 fixture titles are duplicated");
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const outputRoot = resolve(process.env.IA26_EVIDENCE_DIR ?? "test-results/ia26");
    mkdirSync(outputRoot, { recursive: true });
    const required = productiveCaptureStates();
    expect(required).toHaveLength(20);
    const captures: Array<Record<string, unknown>> = [];
    for (const requested of required) {
      const dimensions = requested.surface === "SURF-STEP-R1-001" && requested.state === "open"
        ? [[1000, 800], [799, 900], [800, 900], [1279, 900], [1280, 900], [1440, 900], [760, 900]]
        : [[1000, 800]];
      for (const [width, height] of dimensions) {
        const viewportClass = width >= 1280 ? "wide" : width >= 800 ? "medium" : "narrow";
        for (const theme of width === 1000 && requested.state === "open"
          ? ["light", "dark", "system"] as const : ["light"] as const) {
          await page.setViewportSize({ width, height });
          await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
          await page.goto(origin + "/?project=fixture");
          await page.evaluate((mode) => {
            if (mode === "system") localStorage.removeItem("pontivus-order-theme");
            else localStorage.setItem("pontivus-order-theme", mode);
          }, theme);
          const actual = await prepareProductiveState(page, ids, requested);
          const reached = reachedStageLabels(actual.current);
          const surface = items.map((value: unknown) => record(value, "SURF"))
            .find((entry) => entry.id === requested.surface);
          if (surface === undefined || surface.captureScope !== "full-workbench")
            throw new TypeError("IA30 full-workbench surface/scope is undeclared");
          const id = [requested.surface, requested.state, width, height, theme].join("-");
          const actualPath = id + "-actual.png";
          const referencePath = id + "-reference.png";
          await page.screenshot({ path: join(outputRoot, actualPath) });
          const reference = await page.context().newPage();
          try {
            await reference.setViewportSize({ width, height });
            await reference.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
            const url = pathToFileURL(resolve("docs/references/workbench-ui/reference-atlas.html"));
            url.searchParams.set("surf", requested.surface);
            url.searchParams.set("state", requested.state);
            url.searchParams.set("theme", theme);
            url.searchParams.set("kind", "CHANGE");
            url.searchParams.set("step", shellStageLabel(actual.selected));
            url.searchParams.set("current", shellStageLabel(actual.current));
            url.searchParams.set("reached", reached.join("|"));
            await reference.goto(url.toString());
            const screen = reference.locator('[data-surf="' + requested.surface + '"].active');
            await expect(screen).toBeVisible();
            await expect(screen).toHaveAttribute("data-state", requested.state);
            await reference.screenshot({ path: join(outputRoot, referencePath) });
          } finally {
            await reference.close();
          }
          const selection = {
            current: shellStageLabel(actual.current), selected: shellStageLabel(actual.selected),
            reached,
          };
          const currentness = actual.current === actual.selected ? "CURRENT" : "HISTORICAL";
          captures.push({
            id, candidateSha, fixture: actual.fixture,
            runtimeRoute: new URL(page.url()).pathname + new URL(page.url()).search,
            workItemKind: "CHANGE", workItemId: actual.workItemId, workItemStage: actual.current,
            surface: requested.surface, state: requested.state,
            viewportClass, viewport: { width, height }, referenceViewport: { width, height },
            theme, effectiveTheme: theme === "dark" ? "dark" : "light",
            referenceTheme: theme, referenceEffectiveTheme: theme === "dark" ? "dark" : "light",
            captureScope: "full-workbench", referenceCaptureScope: "full-workbench",
            selection, referenceSelection: selection, currentness, referenceCurrentness: currentness,
            referenceManifestStatus: manifest.status, actualPath, referencePath,
            schema_information: "UNREVIEWED", ux_interaction: "UNREVIEWED", visual_ui: "UNREVIEWED",
          });
        }
      }
    }
    expect(errors).toEqual([]);
    writeFileSync(join(outputRoot, "manifest.json"), JSON.stringify({
      candidateSha, authority: manifest.authority, phase: "IA30",
      referenceStatus: manifest.status, evidenceOnly: true, captures,
    }, null, 2) + "\n");
    writeFileSync(join(outputRoot, "comparison-index.json"), JSON.stringify(captures.map((entry) => ({
      id: entry.id, runtime: entry.actualPath, reference: entry.referencePath,
      scope: entry.captureScope, viewport: entry.viewport, effectiveTheme: entry.effectiveTheme,
    })), null, 2) + "\n");
    expect(new Set(captures.map((row) => row.surface + "/" + row.state)).size).toBe(required.length);
  });

  test("captures IA31 Readiness Approval Proposal and task Review from persisted authority", async ({ page }) => {
    test.skip(phase !== "IA31", "this exact producer belongs to signed IA31 only");
    test.setTimeout(180_000);
    if (origin === undefined) throw new TypeError("real daemon fixture is unavailable");
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await authenticate(page);
    const response = await page.request.get(origin + "/api/work-items");
    expect(response.ok()).toBe(true);
    const works = WorkItemSchema.array().parse(await response.json());
    const ids = Object.fromEntries(works.map((item) => [item.title, item.id]));
    if (Object.keys(ids).length !== works.length) throw new TypeError("IA31 fixture titles are duplicated");
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const outputRoot = resolve(process.env.IA26_EVIDENCE_DIR ?? "test-results/ia26");
    mkdirSync(outputRoot, { recursive: true });
    const required = reviewCaptureStates();
    expect(required).toHaveLength(14);
    const captures: Array<Record<string, unknown>> = [];
    for (const requested of required) {
      const dimensions = requested.surface === "SURF-STEP-R3-001" && requested.state === "ready"
        ? [[1000, 800], [799, 900], [800, 900], [1279, 900], [1280, 900], [1440, 900], [760, 900]]
        : [[1000, 800]];
      for (const [width, height] of dimensions) {
        const viewportClass = width >= 1280 ? "wide" : width >= 800 ? "medium" : "narrow";
        for (const theme of width === 1000 && requested.state === "ready"
          ? ["light", "dark", "system"] as const : ["light"] as const) {
          await page.setViewportSize({ width, height });
          await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
          await page.goto(origin + "/?project=fixture");
          await page.evaluate((mode) => {
            if (mode === "system") localStorage.removeItem("pontivus-order-theme");
            else localStorage.setItem("pontivus-order-theme", mode);
          }, theme);
          const actual = await prepareReviewState(page, ids, requested);
          const surface = items.map((value: unknown) => record(value, "SURF"))
            .find((entry) => entry.id === requested.surface);
          if (surface === undefined) throw new TypeError("IA31 SURF missing at capture");
          const stateScopes = surface.stateCaptureScopes === undefined ? null :
            record(surface.stateCaptureScopes, "state scopes");
          const captureScope = stateScopes?.[requested.state] ?? surface.captureScope;
          if (captureScope !== "full-workbench" && captureScope !== "component-reference")
            throw new TypeError("IA31 capture scope is undeclared");
          const id = [requested.surface, requested.state, width, height, theme].join("-");
          const actualPath = id + "-actual.png";
          const referencePath = id + "-reference.png";
          if (captureScope === "full-workbench")
            await page.screenshot({ path: join(outputRoot, actualPath) });
          else
            await actual.root.screenshot({ path: join(outputRoot, actualPath) });
          const reference = await page.context().newPage();
          try {
            await reference.setViewportSize({ width, height });
            await reference.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
            const url = pathToFileURL(resolve("docs/references/workbench-ui/reference-atlas.html"));
            url.searchParams.set("surf", requested.surface);
            url.searchParams.set("state", requested.state);
            url.searchParams.set("theme", theme);
            url.searchParams.set("kind", "CHANGE");
            url.searchParams.set("step", shellStageLabel(actual.selected));
            url.searchParams.set("current", shellStageLabel(actual.current));
            url.searchParams.set("reached", actual.reached.join("|"));
            await reference.goto(url.toString());
            const screen = reference.locator('[data-surf="' + requested.surface + '"].active');
            await expect(screen).toBeVisible();
            await expect(screen).toHaveAttribute("data-state", requested.state);
            if (captureScope === "full-workbench")
              await reference.screenshot({ path: join(outputRoot, referencePath) });
            else
              await screen.locator(".review").screenshot({ path: join(outputRoot, referencePath) });
          } finally {
            await reference.close();
          }
          const selection = {
            current: shellStageLabel(actual.current), selected: shellStageLabel(actual.selected),
            reached: actual.reached,
          };
          const currentness = actual.current === actual.selected ? "CURRENT" : "HISTORICAL";
          captures.push({
            id, candidateSha, fixture: actual.fixture,
            runtimeRoute: new URL(page.url()).pathname + new URL(page.url()).search,
            workItemKind: "CHANGE", workItemId: actual.workItemId, workItemStage: actual.current,
            surface: requested.surface, state: requested.state,
            viewportClass, viewport: { width, height }, referenceViewport: { width, height },
            theme, effectiveTheme: theme === "dark" ? "dark" : "light",
            referenceTheme: theme, referenceEffectiveTheme: theme === "dark" ? "dark" : "light",
            captureScope, referenceCaptureScope: captureScope,
            selection, referenceSelection: selection, currentness, referenceCurrentness: currentness,
            referenceManifestStatus: manifest.status, actualPath, referencePath,
            schema_information: "UNREVIEWED", ux_interaction: "UNREVIEWED", visual_ui: "UNREVIEWED",
          });
        }
      }
    }
    expect(errors).toEqual([]);
    writeFileSync(join(outputRoot, "manifest.json"), JSON.stringify({
      candidateSha, authority: manifest.authority, phase: "IA31",
      referenceStatus: manifest.status, evidenceOnly: true, captures,
    }, null, 2) + "\n");
    writeFileSync(join(outputRoot, "comparison-index.json"), JSON.stringify(captures.map((entry) => ({
      id: entry.id, runtime: entry.actualPath, reference: entry.referencePath,
      scope: entry.captureScope, viewport: entry.viewport, effectiveTheme: entry.effectiveTheme,
    })), null, 2) + "\n");
    expect(new Set(captures.map((row) => row.surface + "/" + row.state)).size).toBe(required.length);
  });

  test("captures IA32 signed Implementation task and attempt states from persisted authority", async ({ page }) => {
    test.skip(phase !== "IA32", "this exact producer belongs to signed IA32 only");
    test.setTimeout(180_000);
    if (origin === undefined) throw new TypeError("real daemon fixture is unavailable");
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await authenticate(page);
    const response = await page.request.get(origin + "/api/work-items");
    expect(response.ok()).toBe(true);
    const works = WorkItemSchema.array().parse(await response.json());
    const ids = Object.fromEntries(works.map((item) => [item.title, item.id]));
    if (Object.keys(ids).length !== works.length) throw new TypeError("IA32 fixture titles are duplicated");
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const outputRoot = resolve(process.env.IA26_EVIDENCE_DIR ?? "test-results/ia26");
    mkdirSync(outputRoot, { recursive: true });
    const required = executionCaptureStates();
    expect(required).toHaveLength(15);
    const captures: Array<Record<string, unknown>> = [];
    for (const requested of required) {
      const dimensions = requested.surface === "SURF-STEP-EXEC-001" && requested.state === "ready"
        ? [[1000, 800], [799, 900], [800, 900], [1279, 900], [1280, 900], [1440, 900], [760, 900]]
        : [[1000, 800]];
      for (const [width, height] of dimensions) {
        const viewportClass = width >= 1280 ? "wide" : width >= 800 ? "medium" : "narrow";
        for (const theme of width === 1000 && requested.state === "ready"
          ? ["light", "dark", "system"] as const : ["light"] as const) {
          await page.setViewportSize({ width, height });
          await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
          await page.goto(origin + "/?project=fixture");
          await page.evaluate((mode) => {
            if (mode === "system") localStorage.removeItem("pontivus-order-theme");
            else localStorage.setItem("pontivus-order-theme", mode);
          }, theme);
          const actual = await prepareExecutionState(page, ids, requested);
          const surface = items.map((value: unknown) => record(value, "SURF"))
            .find((entry) => entry.id === requested.surface);
          if (surface === undefined) throw new TypeError("IA32 SURF missing at capture");
          const stateScopes = surface.stateCaptureScopes === undefined ? null :
            record(surface.stateCaptureScopes, "state scopes");
          const captureScope = stateScopes?.[requested.state] ?? surface.captureScope;
          if (captureScope !== "full-workbench" && captureScope !== "component-reference")
            throw new TypeError("IA32 capture scope is undeclared");
          const id = [requested.surface, requested.state, requested.attempt ?? "none", width, height, theme].join("-");
          const actualPath = id + "-actual.png";
          const referencePath = id + "-reference.png";
          if (captureScope === "full-workbench")
            await page.screenshot({ path: join(outputRoot, actualPath) });
          else
            await actual.root.screenshot({ path: join(outputRoot, actualPath) });
          const reference = await page.context().newPage();
          try {
            await reference.setViewportSize({ width, height });
            await reference.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
            const url = pathToFileURL(resolve("docs/references/workbench-ui/reference-atlas.html"));
            url.searchParams.set("surf", requested.surface);
            url.searchParams.set("state", requested.state);
            url.searchParams.set("theme", theme);
            url.searchParams.set("kind", "CHANGE");
            url.searchParams.set("step", shellStageLabel(actual.selected));
            url.searchParams.set("current", shellStageLabel(actual.current));
            url.searchParams.set("reached", actual.reached.join("|"));
            if (requested.attempt !== null) url.searchParams.set("attempt", requested.attempt);
            await reference.goto(url.toString());
            const screen = reference.locator('[data-surf="' + requested.surface + '"].active');
            await expect(screen).toBeVisible();
            await expect(screen).toHaveAttribute("data-state", requested.state);
            if (captureScope === "full-workbench")
              await reference.screenshot({ path: join(outputRoot, referencePath) });
            else
              await screen.locator(".detail").screenshot({ path: join(outputRoot, referencePath) });
          } finally {
            await reference.close();
          }
          const selection = { current: shellStageLabel(actual.current),
            selected: shellStageLabel(actual.selected), reached: actual.reached };
          const currentness = actual.current === actual.selected ? "CURRENT" : "HISTORICAL";
          captures.push({
            id, candidateSha, fixture: actual.fixture,
            runtimeRoute: new URL(page.url()).pathname + new URL(page.url()).search,
            workItemKind: "CHANGE", workItemId: actual.workItemId, workItemStage: actual.current,
            surface: requested.surface, state: requested.state,
            referenceQuery: requested.attempt === null ? {} : { attempt: requested.attempt },
            viewportClass, viewport: { width, height }, referenceViewport: { width, height },
            theme, effectiveTheme: theme === "dark" ? "dark" : "light",
            referenceTheme: theme, referenceEffectiveTheme: theme === "dark" ? "dark" : "light",
            captureScope, referenceCaptureScope: captureScope,
            selection, referenceSelection: selection, currentness, referenceCurrentness: currentness,
            referenceManifestStatus: manifest.status, actualPath, referencePath,
            schema_information: "UNREVIEWED", ux_interaction: "UNREVIEWED", visual_ui: "UNREVIEWED",
          });
        }
      }
    }
    expect(errors).toEqual([]);
    writeFileSync(join(outputRoot, "manifest.json"), JSON.stringify({
      candidateSha, authority: manifest.authority, phase: "IA32",
      referenceStatus: manifest.status, evidenceOnly: true, captures,
    }, null, 2) + "\n");
    writeFileSync(join(outputRoot, "comparison-index.json"), JSON.stringify(captures.map((entry) => ({
      id: entry.id, runtime: entry.actualPath, reference: entry.referencePath,
      scope: entry.captureScope, viewport: entry.viewport, effectiveTheme: entry.effectiveTheme,
    })), null, 2) + "\n");
    expect(new Set(captures.map((row) => row.surface + "/" + row.state)).size).toBe(13);
  });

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
      phase: phase ?? (diagnostic ? "DIAGNOSTIC" : "FINAL"), referenceStatus: manifest.status,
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
    if (diagnostic) throw new TypeError("diagnostic captures cannot certify a signed phase or final candidate");
    const resultRoot = resolve(process.env.IA26_EVIDENCE_DIR ?? "test-results/ia26");
    const evidence: unknown = existsSync(join(resultRoot, "manifest.json"))
      ? JSON.parse(readFileSync(join(resultRoot, "manifest.json"), "utf8")) as unknown
      : null;
    const comparisons: unknown = existsSync(join(resultRoot, "comparison-index.json"))
      ? JSON.parse(readFileSync(join(resultRoot, "comparison-index.json"), "utf8")) as unknown
      : null;
    const authority = record(manifest.authority, "reference authority");
    const currentAuthorityBlobs = Object.fromEntries(
      ["p3", "p4", "theme", "design"].map((key) => {
        const binding = record(authority[key], key + " authority");
        if (typeof binding.path !== "string") throw new TypeError("authority path missing: " + key);
        return [key, execFileSync("git", ["hash-object", "--", binding.path], { encoding: "utf8" }).trim()];
      }),
    );
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    expect(certifyCaptureIndex(manifest, evidence, comparisons, phase, candidateSha, currentAuthorityBlobs)
      .requiredStates).toBeGreaterThan(0);
    const rows = record(evidence, "capture manifest").captures;
    if (!Array.isArray(rows)) throw new TypeError("certified captures are missing");
    for (const value of rows) {
      const row = record(value, "certified capture");
      const viewport = record(row.viewport, "certified viewport");
      const pngs: Buffer[] = [];
      for (const key of ["actualPath", "referencePath"] as const) {
        const filename = row[key];
        if (typeof filename !== "string" || !/^[A-Za-z0-9_.-]+\.png$/.test(filename))
          throw new TypeError("capture PNG path is not a bounded artifact filename");
        const path = join(resultRoot, filename);
        if (!existsSync(path) || statSync(path).size === 0)
          throw new TypeError("capture PNG is missing or empty: " + filename);
        pngs.push(readFileSync(path));
      }
      certifyPngGeometry(pngs[0]!, pngs[1]!, row.captureScope as string, {
        width: viewport.width as number, height: viewport.height as number,
      });
    }
  });
});
