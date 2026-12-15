import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import { build, preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AgentInstructionsConfigV3Schema, ArtifactRefSchema, CandidateReviewEventSchema,
  AgentInstructionsV3PutSchema, ApprovalSchema, ExecutionTaskSchema, SignoffPackageSchema,
  ConnectedRepositoryStateSchema, OrderConfigV5Schema, ProjectManifestSchema, RunEventSchema,
  RunSchema, WorkItemSchema, WorkItemSourceSnapshotSchema,
  type AgentInstructionsConfigV3, type RunEvent,
} from "../src/core/contracts.ts";

type CdpSession = Awaited<ReturnType<ReturnType<Page["context"]>["newCDPSession"]>>;

// Browser presentation/dispatch tests use simulated API routes and history.
// They cannot certify actual lifecycle admission, persistence, conformance or
// promotion; those producer obligations belong to PV-PROPOSAL/PV-EXECUTION.
const sha = "sha256:" + "1".repeat(64);
const configHash = (configuration: AgentInstructionsConfigV3): string =>
  "sha256:" + createHash("sha256").update(JSON.stringify(configuration)).digest("hex");
const manifest = (id: string) => ProjectManifestSchema.parse({
  version: 1, projectId: id, authority: { p1: [], p2: [], p3: [], p4: [], p5: [], p6: [] },
  concerns: Object.fromEntries(["daemon", "shell", "ui", "foundation", "verification"].map(key =>
    [key, { authority: [], paths: [], gates: [] }])),
});
const repository = (id: string) => ConnectedRepositoryStateSchema.parse({
  repositoryRoot: "/tmp/" + id, status: "READY", projectId: id,
  workItemsRoot: "docs/order/work-items", manifestSha256: sha,
  gitIdentity: { authorNameValues: ["Test"], authorEmailValues: ["test@example.com"] },
  bootstrapManifestSha256: null, attention: [],
});
const commonResponse = (path: string, project: string): unknown => {
  switch (path) {
    case "/api/settings/readiness": return { ready: true, blockers: [], projects: [] };
    case "/api/settings/config": return { config: { version: 5,
      repositoryRoots: ["/tmp/" + project], projectReferences: [] }, sha256: sha };
    case "/api/settings/repositories": return [repository(project)];
    case "/api/projects": return [manifest(project)];
    case "/api/opencode/accounts": return { accounts: [], activeAccountId: null, mutationBlockers: [] };
    case "/api/work-item-schemas": return [{ schemaId: "change-v1", kind: "CHANGE", authoringDefault: true }];
    default: return [];
  }
};

const reverseObjectKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(reverseObjectKeys);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).reverse().map(([key, child]) =>
      [key, reverseObjectKeys(child)]));
  }
  return value;
};

// One exact registered READY Project at one canonical Git root: the two
// configuration destinations share this inventory and never guess a Project.
const configurationFixture = () => {
  const shipped = AgentInstructionsConfigV3Schema.parse(JSON.parse(
    readFileSync("resources/agent-instructions.json", "utf8")));
  const config = OrderConfigV5Schema.parse({
    version: 5,
    repositoryRoots: ["/tmp/order"],
    projectReferences: [{ projectId: "order", repositoryRoot: "/tmp/order", referenceRoots: [] }],
  });
  const instructions = AgentInstructionsConfigV3Schema.parse({
    ...shipped,
    version: 3,
    projectSettings: [{
      projectId: "order", repositoryRoot: "/tmp/order", defaultModel: null,
      assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [],
    }],
  } as unknown);
  const instructionSha = "sha256:" + createHash("sha256").update(JSON.stringify(instructions)).digest("hex");
  return { config, instructions, instructionSha };
};

// Real Chromium DOM measurement: computed typography, bounding boxes and
// accessible names are read from the rendered candidate, never from CSS text.
const collectGeometry = async (page: Page) => page.evaluate(() => {
  const describe = (element: Element) => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const className = typeof element.className === "string" ? element.className.trim() : "";
    return {
      selector: element.tagName.toLowerCase() + (className.length === 0 ? "" : "." + className.split(/\s+/).join(".")),
      text: (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 160),
      fontSize: Number.parseFloat(style.fontSize),
      fontWeight: style.fontWeight,
      lineHeight: style.lineHeight,
      top: box.top, bottom: box.bottom, left: box.left, right: box.right,
      width: box.width, height: box.height,
    };
  };
  const one = (selector: string) => {
    const element = document.querySelector(selector);
    return element === null ? null : describe(element);
  };
  const many = (selector: string) => Array.from(document.querySelectorAll(selector)).map(describe);
  const transcript = document.querySelector<HTMLElement>('[data-testid="workbench-dialogue-transcript"]');
  if (transcript !== null) {
    transcript.scrollTop = transcript.scrollHeight;
    for (const candidate of Array.from(transcript.querySelectorAll<HTMLElement>("*"))) {
      if (candidate.scrollHeight > candidate.clientHeight + 1) candidate.scrollTop = candidate.scrollHeight;
    }
  }
  const messages = Array.from(document.querySelectorAll(".order-workbench-dialogue-message"));
  const footers = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="workbench-dialogue-footer"]'));
  const footerTop = footers.length === 0 ? Number.POSITIVE_INFINITY : footers[0]!.getBoundingClientRect().top;
  const lastMessage = messages.length === 0 ? null : describe(messages[messages.length - 1]!);
  const rootStyle = getComputedStyle(document.documentElement);
  const tokens: Record<string, string> = {};
  for (const token of [
    "--font-size-xl", "--font-size-lg", "--font-size-sm", "--order-font-size-section",
    "--order-font-size-technical-xs", "--order-toolbar-height",
  ]) tokens[token] = rootStyle.getPropertyValue(token).trim();
  const command = document.querySelector<HTMLElement>(".order-workbench-rail-command");
  const railSiblingInspect =
    command?.parentElement?.querySelector<HTMLElement>('button[aria-label^="Inspect "]')?.getAttribute("aria-label") ??
    null;
  return {
    theme: document.documentElement.getAttribute("data-theme"),
    devicePixelRatio: window.devicePixelRatio,
    tokens,
    h1: many("h1"),
    headings: many("h1,h2,h3"),
    toolbar: one('[data-testid="workbench-toolbar"]'),
    rail: one('[data-testid="workflow-rail"]'),
    railCells: document.querySelectorAll(".order-workbench-rail ol > li").length,
    railLabels: many(".order-workbench-rail-label"),
    railCommands: many(".order-workbench-rail-command-label"),
    railSiblingInspect,
    identity: many('[data-testid="work-item-toolbar-identity"]'),
    destinationLabel: one(".order-workbench-destination-label"),
    firstWorkRequest: one('[data-testid="source-document-material"]'),
    footer: one('[data-testid="workbench-dialogue-footer"]'),
    transcript: one('[data-testid="workbench-dialogue-transcript"]'),
    activityHeader: one(".order-workbench-timeline-header-row"),
    lastMessage,
    lastMessageAboveFooter: lastMessage === null ? null : lastMessage.bottom <= footerTop + 2,
    configWorkspace: one('[data-testid="project-configuration-workspace"]'),
    settingsWorkspace: one('[data-testid="settings-workspace"]'),
    queue: one('[data-testid="work-item-queue"]'),
    // WorkbenchSectionHeader renders a <header class="order-workbench-section-header">
    // wrapper containing the actual semantic <h2>/<h3> heading. Measure those
    // headings, not the wrapper, so the subordinate-level checks read real tags.
    sectionHeaders: many(".order-workbench-section-header h2, .order-workbench-section-header h3"),
    horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
});

describe("U2 reported Workbench browser regressions", () => {
  // One Vite build, one Chromium and one page/CDP session serve the entire
  // file. Cases are isolated sequentially by releasing the previous case's
  // route handlers and restoring the canonical starting device metrics; no
  // browser, context, page, screenshot or DOM dump is retained per case.
  let browser: Browser | undefined;
  let server: Awaited<ReturnType<typeof preview>> | undefined;
  let directory: string | undefined;
  let baseUrl: string;
  let page: Page;
  let cdp: CdpSession;
  let errors: string[] = [];

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), "order-workbench-regression-"));
    await build({ build: { outDir: directory, emptyOutDir: true } });
    server = await preview({ build: { outDir: directory },
      preview: { host: "127.0.0.1", port: 0, strictPort: true } });
    const address = server.httpServer.address();
    if (address === null || typeof address === "string") throw new Error("Preview address unavailable");
    baseUrl = "http://127.0.0.1:" + address.port;
    browser = await chromium.launch({ headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(10000);
    cdp = await page.context().newCDPSession(page);
    page.on("pageerror", error => { errors.push(error.message); });
  });

  afterAll(async () => {
    try { await cdp?.detach(); }
    finally {
      try { await page?.close(); }
      finally {
        try { await browser?.close(); }
        finally {
          try {
            if (server !== undefined) {
              const http = server.httpServer;
              await new Promise<void>((resolve, reject) => {
                http.close(error => error ? reject(error) : resolve());
              });
            }
          } finally {
            if (directory !== undefined) rmSync(directory, { recursive: true, force: true });
          }
        }
      }
    }
  });

  const openPage = async (): Promise<{ page: Page; errors: string[] }> => {
    if (page === undefined || browser === undefined || cdp === undefined) {
      throw new Error("Browser was not initialized");
    }
    // Release the prior case's API fixture closures before the next case
    // installs its own; start each case with a fresh error ledger. Navigating
    // to about:blank ends any in-flight request so its handler can settle.
    await page.goto("about:blank");
    await page.unrouteAll({ behavior: "wait" });
    errors = [];
    // A reused page also reuses the HTTP cache: clear it so a prior case's
    // fulfilled API GET at the same path cannot answer this case's fixture.
    await cdp.send("Network.clearBrowserCache");
    // Restore canonical starting device metrics so DPR/viewport from the
    // previous case cannot leak into this case's first navigation.
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
    });
    return { page, errors };
  };

  it("P08/P09 creates a local skill, bounds the editor and preserves exact inactive conditional bindings", async () => {
    const { page, errors } = await openPage();
    const shipped = AgentInstructionsConfigV3Schema.parse(JSON.parse(
      readFileSync("resources/agent-instructions.json", "utf8")));
    const projectId = "order";
    const repositoryRoot = "/tmp/order";
    const model = { providerID: "opencode", id: "model-a" };
    // Current strict-v3 conditionals live only inside an exact Project's
    // settings row. Admit a Project-only pair and a Project+concern triple
    // against a shipped library skill so a genuine stored (non-adopted)
    // binding exists; no historical v2 catalog bytes are fabricated.
    const baseAssignment = shipped.assignments[0]!;
    const conditionalPair = { skillId: "research", projectId };
    const conditionalTriple = { skillId: "research", projectId, concernId: "daemon" };
    const projectSettings = [{
      projectId, repositoryRoot, defaultModel: null,
      assignmentOverrides: [{ ...baseAssignment, conditional: [conditionalPair, conditionalTriple] }],
      assignmentModels: [], promptOverrides: [], skillOverrides: [],
    }];
    const original = AgentInstructionsConfigV3Schema.parse({ ...shipped, projectSettings });
    const orderConfig = OrderConfigV5Schema.parse({
      version: 5,
      repositoryRoots: [repositoryRoot],
      projectReferences: [{ projectId, repositoryRoot, referenceRoots: [] }],
    });
    let config = original;
    let writes = 0;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        let body: unknown = commonResponse(path, projectId);
        if (path === "/api/settings/config") body = { config: orderConfig, sha256: sha };
        else if (path === "/api/settings/models") body = [model];
        else if (path === "/api/settings/agent-instructions") {
          if (request.method() === "PUT") {
            const input = AgentInstructionsV3PutSchema.parse(request.postDataJSON());
            expect(input.expectedSha256).toBe(configHash(config));
            // The local-skill write changes only the skill library: the exact
            // stored conditional bindings survive byte-for-byte.
            expect(input.configuration.assignments).toEqual(original.assignments);
            expect(input.configuration.prompts).toEqual(original.prompts);
            expect(input.configuration.projectSettings).toEqual(original.projectSettings);
            expect(input.configuration.projectSettings[0]!.assignmentOverrides[0]!.conditional)
              .toEqual([conditionalPair, conditionalTriple]);
            config = input.configuration;
            writes += 1;
          }
          // Wire property order is deliberately different. A parsed accepted
          // state must settle without adding an unauthorized UI/core edge.
          body = { configuration: reverseObjectKeys(config), sha256: configHash(config) };
        }
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/settings/skills");
      const add = page.getByRole("button", { name: "Add skill", exact: true });
      for (const [width, height] of [[1440, 900], [1024, 768]]) {
        await page.setViewportSize({ width, height });
        await add.waitFor({ state: "visible" });
        await page.getByTestId("markdown-editor-body").waitFor({ state: "visible" });
        const geometry = await page.evaluate(() => {
          const screen = document.querySelector(".order-settings-screen");
          const body = document.querySelector(".order-workbench-form-body-bounded");
          const editor = document.querySelector('[data-testid="markdown-editor-body"]');
          const footer = document.querySelector(".order-workbench-form-actions");
          const addButton = [...document.querySelectorAll("button")].find(button => button.textContent.trim() === "Add skill");
          if (!screen || !body || !editor || !footer || !addButton) throw new Error("Missing editor regions");
          return { height: body.clientHeight, scroll: body.scrollHeight, overflow: getComputedStyle(body).overflowY,
            canvas: editor.getBoundingClientRect().height,
            topGap: body.getBoundingClientRect().top - screen.getBoundingClientRect().top,
            footerBottom: footer.getBoundingClientRect().bottom,
            addTop: addButton.getBoundingClientRect().top };
        });
        expect(geometry.overflow).toBe("hidden");
        expect(geometry.scroll).toBeLessThanOrEqual(geometry.height + 2);
        expect(geometry.canvas).toBeGreaterThanOrEqual(150);
        expect(geometry.topGap).toBeLessThan(220);
        expect(geometry.footerBottom).toBeLessThanOrEqual(height + 2);
        expect(geometry.addTop).toBeGreaterThanOrEqual(0);
        expect(geometry.addTop).toBeLessThan(height);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await add.click();
      await page.getByRole("textbox", { name: "Skill name" }).fill("Operator local method");
      await page.getByTestId("markdown-source-content").click();
      await page.keyboard.insertText("# Local method\n\nDo the work.");
      await page.getByRole("button", { name: "Create skill", exact: true }).click();
      await page.getByRole("button", { name: "Save skill", exact: true }).waitFor();
      expect(writes).toBe(1);
      const created = config.skills.find(skill => skill.name === "Operator local method");
      expect(created?.id).toMatch(/^local\//);
      expect(created?.markdown).toBe("# Local method\n\nDo the work.");
      expect(config.version === 3 && config.skills.find(skill => skill.id === created?.id)?.origin.kind).toBe("LOCAL");

      // Productive workflows now belong to the exact Project destination.
      // The stored conditional is observable through the current v3 editor.
      await page.goto(baseUrl + "/projects/configuration/workflows?project=" + projectId);
      await page.getByTestId("settings-workflows").waitFor({ state: "visible" });
      const group = page.locator(".order-workbench-form-group").filter({
        has: page.getByRole("heading", { name: "Conditional skills", exact: true }),
      });
      const row = group.locator(".order-workbench-form-row").filter({ hasText: "order / daemon" });
      await row.waitFor();
      expect(await row.innerText()).toContain("Research");
      expect(await row.locator(".order-workbench-form-field").count()).toBe(0);
      // Both current Project-scoped bindings exist: the Project-only pair and
      // the Project+concern triple ("order / daemon").
      expect(await group.locator(".order-workbench-form-row")
        .filter({ hasText: "order · project-wide" }).count()).toBe(1);
      expect(await group.locator(".order-workbench-form-row").filter({ hasText: "order /" }).count()).toBe(1);
      await row.getByRole("button", { name: "Edit", exact: true }).click();
      expect(await row.locator(".order-workbench-form-field").count()).toBe(2);
      await row.getByRole("button", { name: "Cancel edit", exact: true }).click();
      expect(await row.locator(".order-workbench-form-field").count()).toBe(0);
      // Bounding the editor and observing the binding writes nothing: the
      // exact inactive conditional set remains the stored v3 set.
      expect(writes).toBe(1);
      expect(config.assignments).toEqual(original.assignments);
      expect(config.projectSettings).toEqual(original.projectSettings);
      expect(config.projectSettings[0]!.assignmentOverrides[0]!.conditional)
        .toEqual([conditionalPair, conditionalTriple]);
      expect(errors).toEqual([]);
    } finally { /* shared page released in afterAll */ }
  });

  it("P01 Research Start renders the new Run before its linked start event and restores cancellation after convergence", async () => {
    const { page, errors } = await openPage();
    const workId = "work_11111111-1111-4111-8111-111111111111";
    const stamp = "2026-12-07T00:00:00.000Z";
    const idea = WorkItemSchema.parse({
      id: workId, projectId: "order", repositoryRoot: "/tmp/order", title: "Research observation regression",
      origin: "test", schemaId: "change-v1", sourcePath: "docs/order/work-items/" + workId + ".md",
      sourceSha256: sha, derivedFromWorkItemId: null, stage: "IDEA", status: "ACTIVE",
      outcome: null, concernIds: ["ui"], archived: false, createdAt: stamp,
    });
    const research = WorkItemSchema.parse({ ...idea, stage: "R1" });
    const source = WorkItemSourceSnapshotSchema.parse({
      path: idea.sourcePath, sha256: idea.sourceSha256,
      metadata: { formatVersion: 1, id: idea.id, projectId: idea.projectId,
        concernIds: idea.concernIds, schemaId: idea.schemaId },
      markdown: "# Research observation regression\n", bodyMarkdown: "# Research observation regression\n",
    });
    const run = RunSchema.parse({
      id: "run_22222222-2222-4222-8222-222222222222", workItemId: workId, executionTaskId: null,
      stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
      status: "RUNNING", attempt: 1, baselineCommit: "a".repeat(40), contextHash: sha,
      providerSessionId: null, terminalClassification: null, startedAt: stamp, endedAt: null,
    });
    const started = RunEventSchema.parse({
      id: "event_33333333-3333-4333-8333-333333333333", runId: run.id,
      sequence: 1, occurredAt: stamp,
      event: { tag: "STAGE_STARTED", stage: "R1", mode: run.mode, contextHash: run.contextHash,
        entryEventId: "event_33333333-3333-4333-8333-333333333333", initialEntry: true },
    });
    const history: RunEvent[] = [started];
    let liveRun = run;
    let currentWorkItem = research;
    // The accepted R1 outcome admits its successor internally. The browser
    // observes that Run; it never renders a routine next-stage Start control.
    const conformance = RunSchema.parse({ ...run, id: "run_44444444-4444-4444-8444-444444444444",
      stage: "R1", status: "COMPLETED", attempt: 2, endedAt: stamp });
    const pendingConformance = RunSchema.parse({ ...conformance, status: "RUNNING", endedAt: null });
    const successor = RunSchema.parse({ ...run, id: "run_55555555-5555-4555-8555-555555555555",
      stage: "R2", status: "RUNNING", attempt: 1 });
    const conformanceHistory = (acceptedId: RunEvent["id"]): RunEvent[] => {
      const outputId = "artifact_77777777-7777-4777-8777-777777777777";
      const completionId = "event_66666666-6666-4666-8666-666666666666";
      const passId = "event_77777777-7777-4777-8777-777777777777";
      return [
        RunEventSchema.parse({
          id: "event_55555555-5555-4555-8555-555555555555", runId: conformance.id,
          sequence: 1, occurredAt: stamp,
          event: { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: sha,
            continuedFromRunId: run.id, acceptedDecisionEventId: acceptedId,
            entryEventId: "event_33333333-3333-4333-8333-333333333333", initialEntry: false },
        }),
        RunEventSchema.parse({
          id: completionId, runId: conformance.id, sequence: 2, occurredAt: stamp,
          event: { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" },
            artifactRefIds: [outputId] },
        }),
        RunEventSchema.parse({
          id: passId, runId: conformance.id, sequence: 3, occurredAt: stamp,
          event: { tag: "CONFORMANCE_PASSED", stage: "R1",
            outputArtifactRefIds: [outputId], contextHash: sha, evidence: [] },
        }),
        RunEventSchema.parse({
          id: "event_88888888-8888-4888-8888-888888888888",
          runId: conformance.id, sequence: 4, occurredAt: stamp,
          event: { tag: "STAGE_ENTRY_RECORDED", from: "R1", to: "R2",
            previousEntryEventId: "event_33333333-3333-4333-8333-333333333333",
            cause: { tag: "CONFORMANCE", completionEventId: completionId, conformanceEventId: passId } },
        }),
      ];
    };
    const successorStarted = RunEventSchema.parse({
      id: "event_99999999-9999-4999-8999-999999999999", runId: successor.id,
      sequence: 1, occurredAt: stamp,
      event: { tag: "STAGE_STARTED", stage: "R2", mode: "INTERACTIVE", contextHash: sha,
        entryEventId: "event_88888888-8888-4888-8888-888888888888", initialEntry: true },
    });
    let promoted = false, conformanceVisible = false;
    let holdConformanceHistory = false, conformanceHistoryRequested = false, successorHistoryObserved = false;
    let releaseConformanceHistory: () => void = () => {};
    const conformanceHistoryPending = new Promise<void>(resolve => { releaseConformanceHistory = resolve; });
    const targetPath = "docs/order/work-items/" + workId + "/research.md";
    const proposalPayload = {
      tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null,
      targetPath, baseSha256: null,
      unifiedDiff: "--- /dev/null\n+++ b/" + targetPath + "\n@@ -0,0 +1 @@\n+# Research\n",
      rationale: "Proposed Research", supersedesProposalEventId: null,
    } as const;
    const append = (payload: RunEvent["event"]): RunEvent => {
      const sequence = history.length + 1;
      const event = RunEventSchema.parse({ id: "event_aaaaaaaa-aaaa-4aaa-8aaa-" + String(sequence).padStart(12, "0"),
        runId: run.id, sequence, occurredAt: stamp, event: payload });
      history.push(event);
      return event;
    };
    let required: RunEvent | null = null;
    let admitted = false, startCount = 0, historyObserved = false, releaseHistory = false;
    let authorityFailure = false, continuationRequired = false;
    let historicalObserved = false, historicalFailed = false;
    let releaseHistorical: () => void = () => {};
    const historicalPending = new Promise<void>(resolve => { releaseHistorical = resolve; });
    let sends = 0, accepts = 0;
    let eligibilityAvailable = false;
    let proposal: RunEvent | null = null;
    let outcome: RunEvent | null = null;
    const itemPath = "/api/work-items/" + workId;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        let body: unknown = commonResponse(path, "order");
        if (path === "/api/work-items") body = [admitted ? currentWorkItem : idea];
        else if (path === itemPath) {
          if (new URL(request.url()).searchParams.get("view") === "authority-currentness" && continuationRequired) {
            await route.fulfill({status:409,json:{code:"STAGE_CONTINUATION_REQUIRED",message:"Fixture current session unavailable",sourceDiagnostic:null,staleAuthorityOwner:null}});
            return;
          }
          if (new URL(request.url()).searchParams.get("view") === "authority-currentness" && authorityFailure) {
            await route.fulfill({ status: 503, json: { code: "REPOSITORY_UNAVAILABLE", message: "Fixture authority temporarily unavailable", sourceDiagnostic: null, staleAuthorityOwner: null } });
            return;
          }
          body = admitted ? currentWorkItem : idea;
        }
        else if (path === itemPath + "/source") body = source;
        else if (path === itemPath + "/runs") {
          if (request.method() === "POST") { admitted = true; startCount += 1; body = run; }
          else body = admitted
            ? promoted
              ? [successor, conformance, liveRun]
              : conformanceVisible
                ? [pendingConformance, liveRun]
                : [liveRun]
            : [];
        } else if (path === "/api/runs/" + successor.id + "/events") {
          successorHistoryObserved = true;
          const after = Number(new URL(request.url()).searchParams.get("afterSequence") ?? 0);
          body = [successorStarted].filter(event => event.sequence > after);
        } else if (path === "/api/runs/" + conformance.id + "/events") {
          if (holdConformanceHistory) {
            conformanceHistoryRequested = true;
            await conformanceHistoryPending;
          }
          const after = Number(new URL(request.url()).searchParams.get("afterSequence") ?? 0);
          const decision = history.findLast(event => event.event.tag === "STAGE_DECISION_RECORDED");
          body = decision === undefined ? [] : conformanceHistory(decision.id).filter(event => event.sequence > after);
        } else if (path === "/api/runs/" + run.id + "/events") {
          historyObserved = true;
          const after = Number(new URL(request.url()).searchParams.get("afterSequence") ?? 0);
          body = (releaseHistory ? history : []).filter(event => event.sequence > after);
        } else if (path === itemPath + "/artifacts") {
          historicalObserved = true;
          await historicalPending;
          await route.fulfill({status:503,json:{code:"REPOSITORY_UNAVAILABLE",message:"Historical inspection unavailable",sourceDiagnostic:null,staleAuthorityOwner:null}});
          historicalFailed = true;
          return;
        }
        else if (path === "/api/runs/" + run.id + "/input" && request.method() === "POST") {
          sends++;
          const submitted = request.postDataJSON();
          expect(submitted.requestEventId).toBe(sends === 2 ? required?.id : null);
          expect(submitted.text).toBe(sends === 1 ? "Initial message" : "Exact answer");
          body = append({ tag: "HUMAN_INPUT_RECEIVED", requestEventId: submitted.requestEventId, text: submitted.text });
          if (sends === 1) {
            required = append({ tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which scope?" });
            liveRun = RunSchema.parse({ ...run, status: "WAITING_FOR_INPUT" });
            continuationRequired = true;
          } else {
            liveRun = run;
            proposal = append(proposalPayload);
            append({ tag: "AGENT_MESSAGE_FINAL", text: "Please review the Research proposal.", evidence: [] });
            outcome = append({ tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } });
          }
        } else if (proposal !== null && path === "/api/run-events/" + proposal.id + "/proposal-target") {
          const query = new URL(request.url()).searchParams;
          if (query.get("view") === "adoption-eligibility") {
            if (query.get("expectedRunId") !== run.id ||
                query.get("expectedRunEventSequence") !== String(history.at(-1)?.sequence)) {
              await route.fulfill({status:409,json:{code:"CURRENT_STATE_CONFLICT",message:"Stale proposal observation",sourceDiagnostic:null,staleAuthorityOwner:null}});
              return;
            }
            if (!eligibilityAvailable) {
              await route.fulfill({status:409,json:{code:"CURRENT_STATE_CONFLICT",message:"Current proposal applicability unavailable",sourceDiagnostic:null,staleAuthorityOwner:null}});
              return;
            }
            body = proposal;
          } else {
            await route.fulfill({body:"",contentType:"application/octet-stream"});
            return;
          }
        } else if (path === itemPath + "/stage-decision" && request.method() === "POST") {
          expect(eligibilityAvailable).toBe(true);
          expect(request.postDataJSON()).toEqual({expectedStage:"R1",expectedRunId:run.id,
            expectedRunEventSequence:history.at(-1)?.sequence,decision:{tag:"ACCEPT",outcomeEventId:outcome?.id,
              target:{tag:"PROPOSAL",proposalEventId:proposal?.id}}});
          accepts++;
          body=append({tag:"STAGE_DECISION_RECORDED",owningStage:"R1",decision:request.postDataJSON().decision});
        } else if (request.method() !== "GET") throw new Error("Unexpected mutation " + path);
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/?project=order&workItem=" + workId);
      await page.getByRole("button", { name: "Start Research", exact: true }).click();
      await expect.poll(() => historyObserved, {timeout:10000}).toBe(true);
      await page.getByText("Synchronizing workflow activity", { exact: true }).waitFor();
      expect(startCount).toBe(1);
      expect(await page.getByRole("button", { name: "Cancel current activity", exact: true }).count()).toBe(0);
      expect(await page.getByPlaceholder("Send a message").count()).toBe(0);
      expect(errors).toEqual([]);
      // The existing application's polling, not a forced reload or a
      // synthetic component prop, observes the exact linked event.
      releaseHistory = true;
      const cancel = page.getByRole("button", { name: "Cancel current activity", exact: true });
      await cancel.waitFor();
      await expect.poll(() => cancel.isEnabled(), {timeout:10000}).toBe(true);
      expect(await page.getByText("Synchronizing workflow activity", { exact: true }).count()).toBe(0);
      const send = async (text: string) => {
        const composer = page.getByTestId("activity-composer");
        await expect.poll(() => composer.getByLabel("Message input").isEnabled(), {timeout:10000}).toBe(true);
        await composer.getByLabel("Message input").fill(text);
        await composer.getByRole("button", { name: "Send", exact: true }).click();
      };
      authorityFailure = true;
      append({ tag: "AGENT_MESSAGE_FINAL", text: "Ready for your input", evidence: [] });
      const retry = page.getByRole("button", { name: "Retry authority observation", exact: true });
      await retry.waitFor();
      await page.getByText("Fixture authority temporarily unavailable", { exact: true }).first().waitFor();
      expect(sends).toBe(0);
      // Keep the blocked observation authoritative until the operator's retry
      // is actually dispatched; clearing it first makes the control vanish on
      // the next poll and would not prove genuine blocked recovery.
      await retry.click();
      authorityFailure = false;
      await expect.poll(() => page.getByLabel("Message input").isEnabled(), {timeout:10000}).toBe(true);
      await send("Initial message");
      // A continuation requirement is a normal productive handoff: the exact
      // question remains answerable in the composer without a separate Continue action.
      continuationRequired=false;
      append({tag:"AGENT_ACTIVITY_RECORDED",category:"READING",summary:"Reobserved session",resource:targetPath});
      await page.getByPlaceholder("Answer and continue").waitFor();
      await send("Exact answer");
      expect(currentWorkItem.stage).toBe("R1");
      const accept = page.getByRole("button", {name:"Accept and continue",exact:true});
      await accept.waitFor();
      expect(await accept.isEnabled()).toBe(false);
      expect(accepts).toBe(0);
      eligibilityAvailable = true;
      await expect.poll(()=>accept.isEnabled(),{timeout:10000}).toBe(true);
      await page.getByTestId("stage-decision-revise").waitFor();
      await accept.click();
      await expect.poll(()=>accepts,{timeout:10000}).toBe(1);
      // A receipt is consent, not conformance completion. Keep the accepted
      // obligation visible until its linked successor actually proves success.
      await page.getByText("Stage accepted · conformance pending", {exact:true}).first().waitFor();
      await expect.poll(()=>page.getByTestId("stage-decision-revise").count(),{timeout:10000}).toBe(0);
      // The recorded ACCEPT owns publication, conformance and successor entry:
      // the input round did not promote, and the browser offers no routine
      // next-stage Start. Its own observation converges on the admitted Run.
      liveRun = RunSchema.parse({...run,status:"CANCELLED",endedAt:stamp});
      // Reproduce the real HTTP observation gap: the accepted linked R1 Run
      // arrives while its own STAGE_STARTED read remains pending. The UI must
      // converge, never throw or offer an independent Start.
      holdConformanceHistory = true;
      conformanceVisible = true;
      await expect.poll(() => conformanceHistoryRequested, {timeout:10000}).toBe(true);
      await page.getByText("Synchronizing workflow activity", {exact:true}).waitFor();
      expect(errors).toEqual([]);
      expect(await page.getByRole("button", {name:"Cancel current activity",exact:true}).count()).toBe(0);
      expect(await page.getByRole("button", {name:"Start Research",exact:true}).count()).toBe(0);
      currentWorkItem = WorkItemSchema.parse({...research,stage:"R2"});
      promoted = true;
      // Keep the mounted Workbench throughout automatic R1 -> R2 promotion:
      // a reload would mask a broken live WorkItem/Run observation chain.
      await expect.poll(() => successorHistoryObserved, {timeout:10000}).toBe(true);
      // The current R2 Run has loaded, but the exact R1 accepted predecessor
      // has not. No cancellation/input control may be inferred from this gap.
      expect(await page.getByRole("button", {name:"Cancel current activity",exact:true}).count()).toBe(0);
      expect(await page.getByPlaceholder("Send a message").count()).toBe(0);
      releaseConformanceHistory();
      const next = page.getByRole("button", {name:"Start Requirements",exact:true});
      expect(await next.count()).toBe(0);
      const successorActivity = page.getByText("Requirements · Attempt 1", {exact:false});
      await successorActivity.first().waitFor();
      const rail = page.getByTestId("workflow-rail");
      const current = rail.locator("button[aria-current=step]");
      const currentStatus = await current.getAttribute("aria-describedby");
      const marker = page.locator("#" + currentStatus);
      const ready = await marker.textContent();
      await rail.getByRole("button",{name:"Inspect Research",exact:true}).click();
      await expect.poll(()=>historicalObserved,{timeout:10000}).toBe(true);
      expect(await marker.textContent()).toBe(ready);
      expect(await next.count()).toBe(0);
      releaseHistorical();
      await expect.poll(()=>historicalFailed,{timeout:10000}).toBe(true);
      await expect.poll(()=>marker.textContent(),{timeout:10000}).toBe(ready);
      await rail.locator("button[aria-current=step]").click();
      await successorActivity.first().waitFor();
      expect(await next.count()).toBe(0);
      expect(startCount).toBe(1);
      expect(errors).toEqual([]);
    } finally { releaseHistorical(); releaseConformanceHistory(); }
  });

  it("WF-T03 current settled Return keeps the one typed decision and moves ownership upstream", async () => {
    const { page, errors } = await openPage();
    const workId = "work_11111111-1111-4111-8111-111111111111";
    const stamp = "2026-12-07T00:00:00.000Z";
    const work = WorkItemSchema.parse({
      id: workId, projectId: "order", repositoryRoot: "/tmp/order", title: "Return admission",
      origin: "test", schemaId: "change-v1", sourcePath: "docs/order/work-items/" + workId + ".md",
      sourceSha256: sha, derivedFromWorkItemId: null, stage: "R2", status: "ACTIVE",
      outcome: null, concernIds: ["ui"], archived: false, createdAt: stamp,
    });
    const source = WorkItemSourceSnapshotSchema.parse({
      path: work.sourcePath, sha256: sha,
      metadata: { formatVersion: 1, id: workId, projectId: "order", concernIds: ["ui"], schemaId: "change-v1" },
      markdown: "# Return admission\n", bodyMarkdown: "# Return admission\n",
    });
    const run = RunSchema.parse({
      id: "run_22222222-2222-4222-8222-222222222222", workItemId: workId, executionTaskId: null,
      stage: "R2", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
      status: "RUNNING", attempt: 1, baselineCommit: "a".repeat(40), contextHash: sha,
      providerSessionId: null, terminalClassification: null, startedAt: stamp, endedAt: null,
    });
    const previous = RunSchema.parse({
      ...run, id: "run_33333333-3333-4333-8333-333333333333", stage: "R1",
      status: "COMPLETED", endedAt: stamp,
    });
    let current = work, currentRun = run, returns = 0;
    const previousStart = RunEventSchema.parse({
      id: "event_11111111-1111-4111-8111-111111111111", runId: previous.id,
      sequence: 1, occurredAt: stamp,
      event: { tag: "STAGE_STARTED", stage: "R1", mode: previous.mode, contextHash: sha },
    });
    const history: RunEvent[] = [
      RunEventSchema.parse({
        id: "event_22222222-2222-4222-8222-222222222222", runId: run.id,
        sequence: 1, occurredAt: stamp,
        event: { tag: "STAGE_STARTED", stage: "R2", mode: run.mode, contextHash: sha },
      }),
      RunEventSchema.parse({
        id: "event_33333333-3333-4333-8333-333333333333", runId: run.id,
        sequence: 2, occurredAt: stamp,
        event: { tag: "AGENT_MESSAGE_FINAL", text: "Requirements are ready for review.", evidence: [] },
      }),
    ];
    const itemPath = "/api/work-items/" + workId;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;
        let body: unknown = commonResponse(path, "order");
        if (path === "/api/work-items") body = [current];
        else if (path === itemPath) body = current;
        else if (path === itemPath + "/source") body = source;
        else if (path === itemPath + "/runs") body = [previous, currentRun];
        else if (path === "/api/runs/" + previous.id + "/events") {
          body = [previousStart].filter(e => e.sequence > Number(url.searchParams.get("afterSequence") ?? 0));
        } else if (path === "/api/runs/" + run.id + "/events") {
          body = history.filter(e => e.sequence > Number(url.searchParams.get("afterSequence") ?? 0));
        } else if (path === itemPath + "/stage-decision" && request.method() === "POST") {
          expect(request.postDataJSON()).toEqual({
            expectedStage: "R2", expectedRunId: run.id, expectedRunEventSequence: 2,
            decision: { tag: "RETURN", returnTo: "R1", reason: "Return for Research" },
          });
          returns += 1;
          const recorded = RunEventSchema.parse({
            id: "event_44444444-4444-4444-8444-444444444444", runId: run.id,
            sequence: 3, occurredAt: stamp,
            event: { tag: "STAGE_DECISION_RECORDED", owningStage: "R2", decision: request.postDataJSON().decision },
          });
          history.push(recorded);
          history.push(RunEventSchema.parse({
            id: "event_55555555-5555-4555-8555-555555555555", runId: run.id,
            sequence: 4, occurredAt: stamp,
            event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
              from: "R2", to: "R1", cause: { tag: "RETURN", decisionEventId: recorded.id } },
          }));
          currentRun = RunSchema.parse({ ...run, status: "CANCELLED", endedAt: stamp });
          current = WorkItemSchema.parse({ ...work, stage: "R1" });
          body = recorded;
        } else if (request.method() !== "GET") {
          throw new Error("Unexpected mutation " + path);
        }
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/?project=order&workItem=" + workId);
      const chooseReturn = page.getByTestId("stage-decision-return");
      await chooseReturn.waitFor({ timeout: 10000 });
      await expect.poll(() => chooseReturn.isEnabled(), { timeout: 10000 }).toBe(true);
      await chooseReturn.click();
      await page.getByRole("combobox", { name: "Return to" }).click();
      await page.getByRole("option", { name: "Research", exact: true }).click();
      await page.getByRole("textbox", { name: "Reason for return" }).fill("Return for Research");
      await page.getByTestId("stage-decision-return-confirm").click();
      await expect.poll(() => returns, { timeout: 10000 }).toBe(1);
      expect(await page.getByTestId("stage-decision-accept").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { /* shared page released in afterAll */ }
  });

  it("WF-T03 signoff Return binds exact terminal R3 completion and preserves signoff", async () => {
    const { page, errors } = await openPage();
    const workId = "work_11111111-1111-4111-8111-111111111111";
    const stamp = "2026-12-07T00:00:00.000Z";
    const work = WorkItemSchema.parse({
      id: workId, projectId: "order", repositoryRoot: "/tmp/order", title: "Signoff Return",
      origin: "test", schemaId: "change-v1", sourcePath: "docs/order/work-items/" + workId + ".md",
      sourceSha256: sha, derivedFromWorkItemId: null, stage: "AWAITING_SIGNOFF", status: "ACTIVE",
      outcome: null, concernIds: ["ui"], archived: false, createdAt: stamp,
    });
    const source = WorkItemSourceSnapshotSchema.parse({
      path: work.sourcePath, sha256: sha,
      metadata: { formatVersion: 1, id: workId, projectId: "order", concernIds: ["ui"], schemaId: "change-v1" },
      markdown: "# Signoff Return\n", bodyMarkdown: "# Signoff Return\n",
    });
    const r3 = RunSchema.parse({
      id: "run_22222222-2222-4222-8222-222222222222", workItemId: workId, executionTaskId: null,
      stage: "R3", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
      status: "COMPLETED", attempt: 1, baselineCommit: "a".repeat(40), contextHash: sha,
      providerSessionId: null, terminalClassification: null, startedAt: stamp, endedAt: stamp,
    });
    const plan = RunSchema.parse({
      ...r3, id: "run_33333333-3333-4333-8333-333333333333", stage: "PLAN",
    });
    const artifactId = "artifact_44444444-4444-4444-8444-444444444444";
    let current = work, returns = 0;
    const history: RunEvent[] = [
      RunEventSchema.parse({
        id: "event_11111111-1111-4111-8111-111111111111", runId: r3.id,
        sequence: 1, occurredAt: stamp,
        event: { tag: "STAGE_STARTED", stage: "R3", mode: r3.mode, contextHash: sha },
      }),
      RunEventSchema.parse({
        id: "event_22222222-2222-4222-8222-222222222222", runId: r3.id,
        sequence: 2, occurredAt: stamp,
        event: { tag: "STAGE_COMPLETED", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" },
          artifactRefIds: [artifactId] },
      }),
      RunEventSchema.parse({
        id: "event_33333333-3333-4333-8333-333333333333", runId: r3.id,
        sequence: 3, occurredAt: stamp,
        event: { tag: "CONFORMANCE_PASSED", stage: "R3", contextHash: sha,
          outputArtifactRefIds: [artifactId], evidence: [] },
      }),
    ];
    const itemPath = "/api/work-items/" + workId;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;
        let body: unknown = commonResponse(path, "order");
        if (path === "/api/work-items") body = [current];
        else if (path === itemPath) body = current;
        else if (path === itemPath + "/source") body = source;
        else if (path === itemPath + "/runs") body = [plan, r3];
        else if (path === "/api/runs/" + r3.id + "/events") {
          body = history.filter(e => e.sequence > Number(url.searchParams.get("afterSequence") ?? 0));
        } else if (path === "/api/runs/" + plan.id + "/events") body = [];
        else if (path === itemPath + "/stage-decision" && request.method() === "POST") {
          expect(request.postDataJSON()).toEqual({
            expectedStage: "AWAITING_SIGNOFF", expectedRunId: r3.id, expectedRunEventSequence: 3,
            decision: { tag: "RETURN", returnTo: "PLAN", reason: "Return to implementation planning" },
          });
          returns += 1;
          const receipt = RunEventSchema.parse({
            id: "event_55555555-5555-4555-8555-555555555555", runId: r3.id,
            sequence: 4, occurredAt: stamp,
            event: { tag: "STAGE_DECISION_RECORDED", owningStage: "AWAITING_SIGNOFF", decision: request.postDataJSON().decision },
          });
          history.push(receipt);
          current = WorkItemSchema.parse({ ...work, stage: "PLAN" });
          body = receipt;
        } else if (request.method() !== "GET") throw new Error("Unexpected mutation " + path);
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/?project=order&workItem=" + workId);
      const chooseReturn = page.getByTestId("stage-decision-return");
      await chooseReturn.waitFor({ timeout: 10000 });
      await expect.poll(() => chooseReturn.isEnabled(), { timeout: 10000 }).toBe(true);
      await chooseReturn.click();
      await page.getByRole("combobox", { name: "Return to" }).click();
      await page.getByRole("option", { name: "Implementation plan", exact: true }).click();
      await page.getByRole("textbox", { name: "Reason for return" }).fill("Return to implementation planning");
      await page.getByTestId("stage-decision-return-confirm").click();
      await expect.poll(() => returns, { timeout: 10000 }).toBe(1);
      expect(errors).toEqual([]);
    } finally { /* shared page released in afterAll */ }
  });

  it("WF-T03 pending causal entry Return remains actionable before successor admission", async () => {
    const { page, errors } = await openPage();
    const workId = "work_11111111-1111-4111-8111-111111111111";
    const stamp = "2026-12-07T00:00:00.000Z";
    const work = WorkItemSchema.parse({
      id: workId, projectId: "order", repositoryRoot: "/tmp/order", title: "Pending Return",
      origin: "test", schemaId: "change-v1", sourcePath: "docs/order/work-items/" + workId + ".md",
      sourceSha256: sha, derivedFromWorkItemId: null, stage: "DESIGN", status: "ACTIVE",
      outcome: null, concernIds: ["ui"], archived: false, createdAt: stamp,
    });
    const source = WorkItemSourceSnapshotSchema.parse({
      path: work.sourcePath, sha256: sha,
      metadata: { formatVersion: 1, id: workId, projectId: "order", concernIds: ["ui"], schemaId: "change-v1" },
      markdown: "# Pending Return\n", bodyMarkdown: "# Pending Return\n",
    });
    const predecessor = RunSchema.parse({
      id: "run_22222222-2222-4222-8222-222222222222", workItemId: workId, executionTaskId: null,
      stage: "PLAN", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
      status: "CANCELLED", attempt: 1, baselineCommit: "a".repeat(40), contextHash: sha,
      providerSessionId: null, terminalClassification: null, startedAt: stamp, endedAt: stamp,
    });
    const research = RunSchema.parse({ ...predecessor,
      id: "run_33333333-3333-4333-8333-333333333333", stage: "R1", status: "COMPLETED" });
    const requirements = RunSchema.parse({ ...predecessor,
      id: "run_44444444-4444-4444-8444-444444444444", stage: "R2", status: "COMPLETED" });
    const start = RunEventSchema.parse({
      id: "event_11111111-1111-4111-8111-111111111111", runId: predecessor.id,
      sequence: 1, occurredAt: stamp, event: { tag: "STAGE_STARTED", stage: "PLAN", mode: predecessor.mode, contextHash: sha },
    });
    const priorDecision = RunEventSchema.parse({
      id: "event_22222222-2222-4222-8222-222222222222", runId: predecessor.id,
      sequence: 2, occurredAt: stamp,
      event: { tag: "STAGE_DECISION_RECORDED", owningStage: "PLAN",
        decision: { tag: "RETURN", returnTo: "DESIGN", reason: "Correct design first" } },
    });
    const entry = RunEventSchema.parse({
      id: "event_33333333-3333-4333-8333-333333333333", runId: predecessor.id,
      sequence: 3, occurredAt: stamp,
      event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
        from: "PLAN", to: "DESIGN", cause: { tag: "RETURN", decisionEventId: priorDecision.id } },
    });
    const history: RunEvent[] = [start, priorDecision, entry];
    let current = work, returns = 0;
    const itemPath = "/api/work-items/" + workId;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;
        let body: unknown = commonResponse(path, "order");
        if (path === "/api/work-items") body = [current];
        else if (path === itemPath) body = current;
        else if (path === itemPath + "/source") body = source;
        else if (path === itemPath + "/runs") body = [research, requirements, predecessor];
        else if (path === "/api/runs/" + predecessor.id + "/events") {
          body = history.filter(e => e.sequence > Number(url.searchParams.get("afterSequence") ?? 0));
        } else if (path === "/api/runs/" + research.id + "/events" ||
                   path === "/api/runs/" + requirements.id + "/events") body = [];
        else if (path === itemPath + "/stage-decision" && request.method() === "POST") {
          expect(request.postDataJSON()).toEqual({
            expectedStage: "DESIGN", expectedRunId: predecessor.id, expectedRunEventSequence: 3,
            decision: { tag: "RETURN", returnTo: "R2", reason: "Return to requirements before Design" },
          });
          returns += 1;
          const receipt = RunEventSchema.parse({
            id: "event_55555555-5555-4555-8555-555555555555", runId: predecessor.id,
            sequence: 4, occurredAt: stamp,
            event: { tag: "STAGE_DECISION_RECORDED", owningStage: "DESIGN", decision: request.postDataJSON().decision },
          });
          history.push(receipt);
          current = WorkItemSchema.parse({ ...work, stage: "R2" });
          body = receipt;
        } else if (request.method() !== "GET") throw new Error("Unexpected mutation " + path);
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/?project=order&workItem=" + workId);
      const chooseReturn = page.getByTestId("stage-decision-return");
      await chooseReturn.waitFor({ timeout: 10000 });
      await expect.poll(() => chooseReturn.isEnabled(), { timeout: 10000 }).toBe(true);
      await chooseReturn.click();
      await page.getByRole("combobox", { name: "Return to" }).click();
      await page.getByRole("option", { name: "Requirements", exact: true }).click();
      await page.getByRole("textbox", { name: "Reason for return" }).fill("Return to requirements before Design");
      await page.getByTestId("stage-decision-return-confirm").click();
      await expect.poll(() => returns, { timeout: 10000 }).toBe(1);
      expect(errors).toEqual([]);
    } finally { /* shared page released in afterAll */ }
  });

  it("WF-T03 current proposal consent and continuation refuse stale draft identity", async () => {
    const { page, errors } = await openPage();
    const workId = "work_11111111-1111-4111-8111-111111111111";
    const stamp = "2026-12-07T00:00:00.000Z";
    const work = WorkItemSchema.parse({
      id: workId, projectId: "order", repositoryRoot: "/tmp/order", title: "Proposal consent regression",
      origin: "test", schemaId: "change-v1", sourcePath: "docs/order/work-items/" + workId + ".md",
      sourceSha256: sha, derivedFromWorkItemId: null, stage: "IDEA", status: "ACTIVE",
      outcome: null, concernIds: ["ui"], archived: false, createdAt: stamp,
    });
    const source = WorkItemSourceSnapshotSchema.parse({
      path: work.sourcePath, sha256: sha,
      metadata: { formatVersion: 1, id: workId, projectId: "order", concernIds: ["ui"], schemaId: "change-v1" },
      markdown: "# Proposal consent regression\n", bodyMarkdown: "# Proposal consent regression\n",
    });
    const run = RunSchema.parse({
      id: "run_22222222-2222-4222-8222-222222222222", workItemId: workId, executionTaskId: null,
      stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
      status: "RUNNING", attempt: 1, baselineCommit: "a".repeat(40), contextHash: sha,
      providerSessionId: null, terminalClassification: null, startedAt: stamp, endedAt: null,
    });
    const started = RunEventSchema.parse({
      id: "event_33333333-3333-4333-8333-333333333333", runId: run.id,
      sequence: 1, occurredAt: stamp,
      event: { tag: "STAGE_STARTED", stage: "R1", mode: run.mode, contextHash: run.contextHash },
    });
    const targetPath = "docs/order/work-items/" + workId + "/research.md";
    const proposalBase = {
      tag: "ARTIFACT_PROPOSAL_CREATED" as const, role: "R1" as const, authorityLayer: null,
      targetPath, baseSha256: null,
      unifiedDiff: "--- /dev/null\n+++ b/" + targetPath + "\n@@ -0,0 +1 @@\n+# Research\n",
    };
    let history: RunEvent[] = [started];
    const append = (payload: RunEvent["event"]): RunEvent => {
      const event = RunEventSchema.parse({ id: "event_aaaaaaaa-aaaa-4aaa-8aaa-" + String(history.length + 1).padStart(12, "0"),
        runId: run.id, sequence: history.length + 1, occurredAt: stamp, event: payload });
      history.push(event);
      return event;
    };
    const older = append({ ...proposalBase, rationale: "Older proposal", supersedesProposalEventId: null });
    append({ tag: "AGENT_MESSAGE_FINAL", text: "Here is the first draft.", evidence: [] });
    append({ tag: "AGENT_ACTIVITY_RECORDED", category: "READING", summary: "Reading notes.md", resource: "docs/notes.md" });
    const current = append({ ...proposalBase, rationale: "Current proposal", supersedesProposalEventId: older.id });
    const outcome = append({ tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } });
    const latestSequence = history.at(-1)?.sequence;
    const research = WorkItemSchema.parse({ ...work, stage: "R1" });
    let liveRun = run;
    let admitted = false, startCount = 0, historyObserved = false, releaseHistory = false;
    let eligibilityMode: "failed" | "stale" | "current" = "failed";
    let accepts = 0, accepted: RunEvent | null = null;
    let inputs = 0;
    let loseCommittedReceipt = true;
    const itemPath = "/api/work-items/" + workId;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;
        let body: unknown = commonResponse(path, "order");
        const refused = () => route.fulfill({ status: 409, json: { code: "CURRENT_STATE_CONFLICT",
          message: "Stale proposal proof", sourceDiagnostic: null, staleAuthorityOwner: null } });
        if (path === "/api/work-items") body = [admitted ? research : work];
        else if (path === itemPath) body = admitted ? research : work;
        else if (path === itemPath + "/source") body = source;
        else if (path === itemPath + "/runs") {
          if (request.method() === "POST") { admitted = true; startCount += 1; body = run; }
          else body = admitted ? [liveRun] : [];
        } else if (path === "/api/runs/" + run.id + "/events") {
          historyObserved = true;
          const after = Number(url.searchParams.get("afterSequence") ?? 0);
          body = (releaseHistory ? history : []).filter(event => event.sequence > after);
        } else if (path === "/api/run-events/" + current.id + "/proposal-target") {
          if (url.searchParams.get("view") === "adoption-eligibility") {
            if (url.searchParams.get("expectedRunId") !== run.id ||
                url.searchParams.get("expectedRunEventSequence") !== String(latestSequence)) { await refused(); return; }
            if (eligibilityMode === "failed") { await refused(); return; }
            body = eligibilityMode === "current" ? current : older;
          } else {
            await route.fulfill({ body: "", contentType: "application/octet-stream" });
            return;
          }
        } else if (path === itemPath + "/stage-decision" && request.method() === "POST") {
          expect(eligibilityMode).toBe("current");
          expect(request.postDataJSON()).toEqual({ expectedStage: "R1", expectedRunId: run.id,
            expectedRunEventSequence: latestSequence,
            decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: { tag: "PROPOSAL", proposalEventId: current.id } } });
          accepts += 1;
          accepted = append({ tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: request.postDataJSON().decision });
          if (loseCommittedReceipt) {
            loseCommittedReceipt = false;
            await route.abort();
            return;
          }
          body = accepted;
        } else if (path === "/api/runs/" + run.id + "/input" && request.method() === "POST") {
          inputs += 1;
          await refused();
          return;
        } else if (request.method() !== "GET") throw new Error("Unexpected mutation " + path);
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/?project=order&workItem=" + workId);
      await page.getByRole("button", { name: "Start Research", exact: true }).click();
      await expect.poll(() => historyObserved, { timeout: 10000 }).toBe(true);
      await page.getByText("Synchronizing workflow activity", { exact: true }).waitFor();
      expect(startCount).toBe(1);
      // Before exact history, neither Cancel nor a Send composer may offer a
      // conflicting action that competes with the pending proposal.
      expect(await page.getByRole("button", { name: "Cancel current activity", exact: true }).count()).toBe(0);
      expect(await page.getByLabel("Message input").count()).toBe(0);
      releaseHistory = true;
      await page.getByTestId("current-draft-preview").waitFor();
      await expect.poll(() => page.getByText("Here is the first draft.", { exact: true }).count(), { timeout: 10000 }).toBe(1);
      const accept = page.getByRole("button", { name: "Accept and continue", exact: true });
      await accept.waitFor();
      // Superseded/stale and failed proof never authorize the exact consent.
      eligibilityMode = "stale";
      await expect.poll(() => accept.isEnabled(), { timeout: 10000 }).toBe(false);
      expect(accepts).toBe(0);
      eligibilityMode = "current";
      await expect.poll(() => accept.isEnabled(), { timeout: 10000 }).toBe(true);
      // The proposal review owns a genuinely separate Reject decision; it is
      // not the stage ACCEPT and does not suppress the current draft dialogue.
      await page.getByTestId("inspect-current-draft").click();
      const reject = page.getByRole("button", { name: "Reject", exact: true });
      await reject.waitFor();
      expect(await reject.isEnabled()).toBe(true);
      expect(await page.getByRole("button", { name: "Accept and continue", exact: true }).count()).toBe(0);
      await page.getByRole("button", { name: "Back to workflow attempt", exact: true }).click();
      await expect.poll(() => accept.isEnabled(), { timeout: 10000 }).toBe(true);
      await accept.click();
      await expect.poll(() => accepts, { timeout: 10000 }).toBe(1);
      // The server persisted ACCEPT, but its HTTP response was lost. A fresh
      // canonical RunEvent reconciles the receipt with no second mutation.
      await page.getByText("Stage accepted · conformance pending", { exact: true }).waitFor({ timeout: 10000 });
      await expect.poll(() => page.getByText("Stage decision could not be recorded", { exact: true }).count(), {
        timeout: 10000,
      }).toBe(0);
      expect(loseCommittedReceipt).toBe(false);
      // The recorded ACCEPT owns publication; the browser offers no routine
      // next-stage Start or a second disposition for the same draft identity.
      expect(await page.getByRole("button", { name: "Start Requirements", exact: true }).count()).toBe(0);
      expect(await page.getByRole("button", { name: "Adopt", exact: true }).count()).toBe(0);
      // ACCEPT is an already-consumed human decision, not permission for
      // another ordinary input, Cancel or independent stage Start. The domain
      // test covers the refused same-decision provider question directly.
      await expect.poll(() => page.getByRole("button", { name: "Cancel current activity", exact: true }).count(), {
        timeout: 10000,
      }).toBe(0);
      const send = page.getByRole("button", { name: "Send", exact: true });
      expect((await send.count()) === 0 || !(await send.isEnabled())).toBe(true);
      expect(inputs).toBe(0);
      expect(accepts).toBe(1);
      expect(startCount).toBe(1);
      expect(errors).toEqual([]);
    } finally { /* shared page released in afterAll */ }
  });

  it("L-09 preserves an unsent draft across an exact linked stage Run replacement", async () => {
    const { page, errors } = await openPage();
    const workId = "work_11111111-1111-4111-8111-111111111111";
    const stamp = "2026-12-07T00:00:00.000Z";
    const work = WorkItemSchema.parse({
      id: workId, projectId: "order", repositoryRoot: "/tmp/order", title: "Linked draft continuity",
      origin: "test", schemaId: "change-v1", sourcePath: "docs/order/work-items/" + workId + ".md",
      sourceSha256: sha, derivedFromWorkItemId: null, stage: "R1", status: "ACTIVE",
      outcome: null, concernIds: ["ui"], archived: false, createdAt: stamp,
    });
    const source = WorkItemSourceSnapshotSchema.parse({
      path: work.sourcePath, sha256: sha,
      metadata: { formatVersion: 1, id: workId, projectId: "order", concernIds: ["ui"], schemaId: "change-v1" },
      markdown: "# Linked draft continuity\n", bodyMarkdown: "# Linked draft continuity\n",
    });
    const first = RunSchema.parse({
      id: "run_22222222-2222-4222-8222-222222222222", workItemId: workId,
      executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE",
      triggerEventId: null, status: "RUNNING", attempt: 1, baselineCommit: "a".repeat(40),
      contextHash: sha, providerSessionId: null, terminalClassification: null,
      startedAt: stamp, endedAt: null,
    });
    const firstHistory = [
      RunEventSchema.parse({
        id: "event_33333333-3333-4333-8333-333333333333", runId: first.id,
        sequence: 1, occurredAt: stamp,
        event: { tag: "STAGE_STARTED", stage: "R1", mode: first.mode, contextHash: sha },
      }),
      RunEventSchema.parse({
        id: "event_44444444-4444-4444-8444-444444444444", runId: first.id,
        sequence: 2, occurredAt: stamp,
        event: { tag: "AGENT_MESSAGE_FINAL", text: "Research is ready for feedback.", evidence: [] },
      }),
    ];
    const next = RunSchema.parse({
      ...first, id: "run_55555555-5555-4555-8555-555555555555", attempt: 2,
      startedAt: "2026-12-07T00:01:00.000Z",
    });
    const linkedHistory = [
      RunEventSchema.parse({
        id: "event_66666666-6666-4666-8666-666666666666", runId: next.id,
        sequence: 1, occurredAt: next.startedAt,
        event: { tag: "STAGE_STARTED", stage: "R1", mode: next.mode, contextHash: sha,
          continuedFromRunId: first.id, entryEventId: null, initialEntry: false },
      }),
      RunEventSchema.parse({
        id: "event_77777777-7777-4777-8777-777777777777", runId: next.id,
        sequence: 2, occurredAt: next.startedAt,
        event: { tag: "AGENT_MESSAGE_FINAL", text: "Linked continuation is now ready.", evidence: [] },
      }),
    ];
    let linked = false;
    let submissions = 0;
    const workPath = "/api/work-items/" + workId;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        let body: unknown = commonResponse(path, "order");
        if (path === "/api/work-items") body = [work];
        else if (path === workPath) body = work;
        else if (path === workPath + "/source") body = source;
        else if (path === workPath + "/runs") {
          body = linked ? [{ ...first, status: "CANCELLED", endedAt: next.startedAt }, next] : [first];
        } else if (path === "/api/runs/" + first.id + "/events") body = firstHistory;
        else if (path === "/api/runs/" + next.id + "/events") body = linkedHistory;
        else if (request.method() === "POST" && path.endsWith("/input")) {
          submissions += 1;
          throw new Error("Draft must never be automatically submitted");
        } else if (request.method() !== "GET") throw new Error("Unexpected mutation " + path);
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/?project=order&workItem=" + workId);
      const input = page.getByPlaceholder("Send a message");
      await input.waitFor({ state: "visible", timeout: 10000 });
      await input.fill("Keep this exact unsent draft");
      await expect.poll(() => input.inputValue()).toBe("Keep this exact unsent draft");
      linked = true;
      await page.getByTestId("activity-unsent-draft").waitFor({ timeout: 10000 });
      await expect.poll(() => page.getByTestId("activity-unsent-draft").textContent()).toContain("Keep this exact unsent draft");
      await page.getByRole("button", { name: "Use draft for current input", exact: true }).click();
      await expect.poll(() => page.getByPlaceholder("Send a message").inputValue(), { timeout: 10000 })
        .toBe("Keep this exact unsent draft");
      expect(submissions).toBe(0);
      expect(errors).toEqual([]);
    } finally { /* shared browser page is closed in afterAll */ }
  });

  it("CL-T04 source clarification confirms exact body and retains draft on refusal", async () => {
    const { page, errors } = await openPage();
    const workId = "work_11111111-1111-4111-8111-111111111111";
    const stamp = "2026-12-07T00:00:00.000Z";
    const proposedBody = "# Refined requirement\n\nThe operator confirmed this exact wording.\n";
    const confirmedBody = proposedBody + "Additional clarification.\n";
    const updatedSha = "sha256:" + "b".repeat(64);
    const work = WorkItemSchema.parse({
      id: workId, projectId: "order", repositoryRoot: "/tmp/order", title: "Source clarification regression",
      origin: "test", schemaId: "change-v1", sourcePath: "docs/order/work-items/" + workId + ".md",
      sourceSha256: sha, derivedFromWorkItemId: null, stage: "R2", status: "ACTIVE",
      outcome: null, concernIds: ["ui"], archived: false, createdAt: stamp,
    });
    const source = WorkItemSourceSnapshotSchema.parse({
      path: work.sourcePath, sha256: sha,
      metadata: { formatVersion: 1, id: workId, projectId: "order", concernIds: ["ui"], schemaId: "change-v1" },
      markdown: "# Original requirement\n", bodyMarkdown: "# Original requirement\n",
    });
    const run = RunSchema.parse({
      id: "run_22222222-2222-4222-8222-222222222222", workItemId: workId, executionTaskId: null,
      stage: "R2", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
      status: "RUNNING", attempt: 1, baselineCommit: "a".repeat(40), contextHash: sha,
      providerSessionId: null, terminalClassification: null, startedAt: stamp, endedAt: null,
    });
    const gitStatus = {
      workItemId: workId, headCommit: "a".repeat(40), branch: "main",
      authorName: "Test", authorEmail: "test@example.com", blockers: [],
      paths: [{ repositoryPath: work.sourcePath, workingTreeSha256: sha, headSha256: sha, state: "MATCHES_HEAD" }],
    };
    let history: RunEvent[] = [];
    const append = (payload: RunEvent["event"]): RunEvent => {
      const event = RunEventSchema.parse({ id: "event_aaaaaaaa-aaaa-4aaa-8aaa-" + String(history.length + 1).padStart(12, "0"),
        runId: run.id, sequence: history.length + 1, occurredAt: stamp, event: payload });
      history.push(event);
      return event;
    };
    append({ tag: "STAGE_STARTED", stage: "R2", mode: run.mode, contextHash: run.contextHash });
    append({ tag: "HUMAN_INPUT_RECEIVED", requestEventId: null, text: "Please sharpen the requirement." });
    append({ tag: "AGENT_MESSAGE_FINAL",
      text: "Proposed Work request wording:\n\n```markdown\n" + proposedBody + "```", evidence: [] });
    const expectedSequence = history.length;
    let historyObserved = false, releaseHistory = false;
    let writes = 0, savedBody: string | null = null, returnedToResearch = false;
    let currentWorkItem = work, currentSource = source;
    const itemPath = "/api/work-items/" + workId;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;
        let body: unknown = commonResponse(path, "order");
        if (path === "/api/work-items") body = [currentWorkItem];
        else if (path === itemPath) body = currentWorkItem;
        else if (path === itemPath + "/source") body = currentSource;
        else if (path === itemPath + "/documentation-git-status") body = gitStatus;
        else if (path === itemPath + "/runs") body = [run];
        else if (path === "/api/runs/" + run.id + "/events") {
          historyObserved = true;
          const after = Number(url.searchParams.get("afterSequence") ?? 0);
          body = (releaseHistory ? history : []).filter(event => event.sequence > after);
        } else if (path === itemPath + "/source/body" && request.method() === "PUT") {
          const input = request.postDataJSON();
          expect(input.expectedSha256).toBe(currentSource.sha256);
          expect(input.bodyMarkdown).toBe(confirmedBody);
          expect(input.expectedStage).toBe("R2");
          expect(input.expectedRunId).toBe(run.id);
          expect(input.expectedRunEventSequence).toBe(expectedSequence);
          expect(input.discardProposalEventId).toBeNull();
          writes += 1;
          savedBody = input.bodyMarkdown;
          currentWorkItem = WorkItemSchema.parse({ ...work, stage: "R1" });
          currentSource = WorkItemSourceSnapshotSchema.parse({ ...source, sha256: updatedSha,
            markdown: confirmedBody, bodyMarkdown: confirmedBody });
          returnedToResearch = true;
          body = { tag: "UPDATED", sha256: updatedSha };
        } else if (request.method() !== "GET") throw new Error("Unexpected mutation " + path);
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/?project=order&workItem=" + workId);
      await expect.poll(() => historyObserved, { timeout: 10000 }).toBe(true);
      await page.getByText("Synchronizing workflow activity", { exact: true }).waitFor();
      expect(writes).toBe(0);
      releaseHistory = true;
      await page.getByText("Proposed Work request wording", { exact: true }).waitFor();
      const proposed = page.getByTestId("proposed-source-wording");
      expect((await proposed.locator("pre").innerText()).trim()).toBe(proposedBody.trim());
      // CL-SD05: confirming the wording opens the one body-only source editor
      // with the exact proposed body and the current complete-file hash.
      await page.getByTestId("review-proposed-source").click();
      await page.getByText("Proposed wording from the current conversation", { exact: true }).waitFor();
      // Before the exact body is confirmed nothing is written: the Save control
      // is not offered while the proposed wording is only inspected, and no
      // source dispatch has occurred.
      expect(await page.getByRole("button", { name: "Save", exact: true }).count()).toBe(0);
      expect(writes).toBe(0);
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      const editor = page.getByTestId("markdown-editor-body");
      await editor.waitFor();
      // The one body-only editor is CodeMirror contenteditable (not a textarea):
      // read the exact loaded buffer from its canonical source pane.
      const sourceContent = page.getByTestId("markdown-source-content");
      // CodeMirror renders each blank document line as a contenteditable block,
      // so normalize that presentation artifact before comparing the exact body.
      expect((await sourceContent.innerText()).trim().replace(/\n{3,}/g, "\n\n")).toBe(proposedBody.trim());
      await sourceContent.click();
      await page.keyboard.insertText("Additional clarification.\n");
      await page.getByText("Saving a changed Work request returns workflow ownership to Research", { exact: false }).waitFor();
      const save = page.getByRole("button", { name: "Save", exact: true });
      await expect.poll(() => save.isEnabled(), { timeout: 10000 }).toBe(true);
      await save.click();
      await expect.poll(() => writes, { timeout: 10000 }).toBe(1);
      expect(savedBody).toBe(confirmedBody);
      // The confirmed source write returns ownership to Research; the browser
      // follows the admitted owner and offers no stale R2 action or second Save.
      await expect.poll(() => returnedToResearch, { timeout: 10000 }).toBe(true);
      await page.goto(baseUrl + "/?project=order&workItem=" + workId);
      const rail = page.getByTestId("workflow-rail");
      await expect.poll(() => rail.locator("button[aria-current=step]").getAttribute("aria-label"), { timeout: 10000 })
        .toBe("Inspect Research");
      expect(await page.getByTestId("proposed-source-wording").count()).toBe(0);
      expect(writes).toBe(1);
      expect(errors).toEqual([]);
    } finally { /* shared page released in afterAll */ }
  });

  it("UI-C dispatches the exact pending Save reconciliation, never a project-wide command", async () => {
    const { page, errors } = await openPage();
    const id = "work_11111111-1111-4111-8111-111111111111";
    const stamp = "2026-12-07T00:00:00.000Z";
    const work = WorkItemSchema.parse({
      id, projectId: "order", repositoryRoot: "/tmp/order", title: "Exact retained Save",
      origin: "test", schemaId: "change-v1", sourcePath: "docs/order/work-items/" + id + ".md",
      sourceSha256: sha, derivedFromWorkItemId: null, stage: "R2", status: "ACTIVE",
      outcome: null, concernIds: ["ui"], archived: false, createdAt: stamp,
    });
    const source = WorkItemSourceSnapshotSchema.parse({
      path: work.sourcePath, sha256: sha,
      metadata: { formatVersion: 1, id, projectId: "order", concernIds: ["ui"], schemaId: "change-v1" },
      markdown: "# Exact retained Save\n", bodyMarkdown: "# Exact retained Save\n",
    });
    const run = RunSchema.parse({
      id: "run_22222222-2222-4222-8222-222222222222", workItemId: id,
      executionTaskId: null, stage: "R2", mode: "INTERACTIVE", role: "STAGE",
      triggerEventId: null, status: "RUNNING", attempt: 1, baselineCommit: "a".repeat(40),
      contextHash: sha, providerSessionId: null, terminalClassification: null,
      startedAt: stamp, endedAt: null,
    });
    const mkEvent = (sequence: number, event: RunEvent["event"]): RunEvent =>
      RunEventSchema.parse({
        id: "event_aaaaaaaa-aaaa-4aaa-8aaa-" + String(sequence).padStart(12, "0"),
        runId: run.id, sequence, occurredAt: stamp, event,
      });
    const history: RunEvent[] = [
      mkEvent(1, { tag: "STAGE_STARTED", stage: "R2", mode: "INTERACTIVE", contextHash: sha }),
      mkEvent(2, { tag: "AGENT_MESSAGE_FINAL", text: "Confirmed wording; Save requested.", evidence: [] }),
      mkEvent(3, {
        tag: "STAGE_SAVE_REQUESTED", entryEventId: null, owningStage: "R2",
        target: { tag: "SOURCE" }, baseSha256: sha, postimageSha256: "sha256:" + "2".repeat(64),
        expectedRunId: run.id, expectedRunEventSequence: 2, discardProposalEventId: null,
      }),
    ];
    const requestId = history[2]!.id;
    const itemPath = "/api/work-items/" + id;
    let observed = false, reconciliations = 0, broad = 0;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        let body: unknown = commonResponse(path, "order");
        if (path === "/api/work-items") body = [work];
        else if (path === itemPath) body = work;
        else if (path === itemPath + "/source") body = source;
        else if (path === itemPath + "/runs") body = [run];
        else if (path === "/api/runs/" + run.id + "/events") {
          observed = true;
          const after = Number(new URL(request.url()).searchParams.get("afterSequence") ?? 0);
          body = history.filter(event => event.sequence > after);
        } else if (path === "/api/work-item-sources/reconcile" && request.method() === "POST") {
          const submitted = request.postDataJSON();
          if (Object.keys(submitted).length === 0) broad += 1;
          expect(submitted).toEqual({ workItemId: id, expectedSaveRequestEventId: requestId });
          reconciliations += 1;
          body = { registered: [], updated: [id], unchanged: [], diagnostics: [] };
        } else if (request.method() !== "GET") {
          throw new Error("Unexpected mutation " + path);
        }
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/?project=order&workItem=" + id);
      await expect.poll(() => observed, { timeout: 10000 }).toBe(true);
      const reconcile = page.getByRole("button", { name: "Reconcile source authority", exact: true });
      await expect.poll(() => reconcile.isEnabled(), { timeout: 10000 }).toBe(true);
      await reconcile.click();
      await expect.poll(() => reconciliations, { timeout: 10000 }).toBe(1);
      expect(broad).toBe(0);
      expect(errors).toEqual([]);
    } finally { /* shared page released in afterAll */ }
  });

  it("L-05 waits for signed Approval and QA review during historical reach", async () => {
    const { page, errors } = await openPage();
    const workId = "work_11111111-1111-4111-8111-111111111111";
    const stamp = "2026-12-07T00:00:00.000Z";
    const work = WorkItemSchema.parse({
      id: workId, projectId: "order", repositoryRoot: "/tmp/order",
      title: "Signed historical return", origin: "test", schemaId: "change-v1",
      sourcePath: "docs/order/work-items/" + workId + ".md", sourceSha256: sha,
      derivedFromWorkItemId: null, stage: "PLAN", status: "ACTIVE", outcome: null,
      concernIds: ["ui"], archived: false, createdAt: stamp,
    });
    const source = WorkItemSourceSnapshotSchema.parse({
      path: work.sourcePath, sha256: sha,
      metadata: { formatVersion: 1, id: workId, projectId: "order", concernIds: ["ui"], schemaId: "change-v1" },
      markdown: "# Signed historical return\n", bodyMarkdown: "# Signed historical return\n",
    });
    const run = RunSchema.parse({
      id: "run_22222222-2222-4222-8222-222222222222", workItemId: workId,
      executionTaskId: null, stage: "R3", mode: "INTERACTIVE", role: "STAGE",
      triggerEventId: null, status: "COMPLETED", attempt: 1,
      baselineCommit: "a".repeat(40), contextHash: sha, providerSessionId: null,
      terminalClassification: null, startedAt: stamp, endedAt: stamp,
    });
    const approval = ApprovalSchema.parse({
      id: "approval_55555555-5555-4555-8555-555555555555", workItemId: workId,
      baselineCommit: run.baselineCommit, packageHash: sha, sourceSha256: sha,
      planArtifactRefId: "artifact_33333333-3333-4333-8333-333333333333",
      r3ArtifactRefId: "artifact_44444444-4444-4444-8444-444444444444",
      approvedBy: "operator", approvedAt: stamp,
    });
    const unrelatedApproval = ApprovalSchema.parse({
      ...approval, id: "approval_99999999-9999-4999-8999-999999999999",
    });
    const review = CandidateReviewEventSchema.parse({
      id: "review_77777777-7777-4777-8777-777777777777",
      approvalId: approval.id, sequence: 1, occurredAt: stamp, actor: "operator",
      event: { tag: "REANALYSIS_REQUESTED", reason: "CANDIDATE_PROOF_UNAVAILABLE",
        candidateHash: null, findingIds: [], owner: "PLAN", rationale: "Proof unavailable" },
    });
    const signed = RunEventSchema.parse({
      id: "event_88888888-8888-4888-8888-888888888888", runId: run.id,
      sequence: 1, occurredAt: stamp,
      event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
        from: "AWAITING_ACCEPTANCE", to: "PLAN",
        cause: { tag: "SIGNED_RETURN", approvalId: approval.id,
          reason: "CANDIDATE_PROOF_UNAVAILABLE",
          controllingRunEventId: null, candidateReviewEventId: review.id, evidence: [] } },
    });
    const base = "/api/work-items/" + workId;
    let sawEntry = false, sawApproval = false, sawReview = false, deliveredReview = false;
    let releaseApproval: () => void = () => {};
    let releaseReview: () => void = () => {};
    const approvalGate = new Promise<void>((resolve) => { releaseApproval = resolve; });
    const reviewGate = new Promise<void>((resolve) => { releaseReview = resolve; });
    try {
      await page.route("**/api/**", async route => {
        const path = new URL(route.request().url()).pathname;
        let body: unknown = commonResponse(path, "order");
        if (path === "/api/work-items") body = [work];
        else if (path === base) body = work;
        else if (path === base + "/source") body = source;
        else if (path === base + "/runs") body = [run];
        else if (path === "/api/runs/" + run.id + "/events") { sawEntry = true; body = [signed]; }
        else if (path === base + "/approvals") {
          sawApproval = true;
          await approvalGate;
          body = [approval, unrelatedApproval];
        } else if (path === base + "/approvals/" + unrelatedApproval.id + "/qa-events") {
          // The independent historical review is unavailable. It must not
          // erase reach admitted by the unrelated, exact signed return.
          await route.fulfill({ status: 503, json: { message: "Unrelated QA history unavailable" } });
          return;
        } else if (path === base + "/approvals/" + approval.id + "/qa-events") {
          sawReview = true;
          await reviewGate;
          body = [review];
        } else if (route.request().method() !== "GET") throw new Error("Unexpected mutation " + path);
        await route.fulfill({ json: body });
        if (path === base + "/approvals/" + approval.id + "/qa-events") deliveredReview = true;
      });
      await page.goto(baseUrl + "/?project=order&workItem=" + workId);
      await expect.poll(() => sawEntry && sawApproval, { timeout: 10000 }).toBe(true);
      await page.getByTestId("work-item-workspace").waitFor();
      expect(errors).toEqual([]);
      releaseApproval();
      await expect.poll(() => sawReview, { timeout: 10000 }).toBe(true);
      expect(errors).toEqual([]);
      releaseReview();
      await expect.poll(() => deliveredReview, { timeout: 10000 }).toBe(true);
      const plan = page.getByTestId("workflow-rail").getByRole("button", {
        name: "Inspect Implementation plan", exact: true,
      });
      await expect.poll(() => plan.getAttribute("aria-current"), { timeout: 10000 }).toBe("step");
      const acceptance = page.getByTestId("workflow-rail").getByRole("button", {
        name: "Inspect QA / Verification", exact: true,
      });
      await expect.poll(() => acceptance.locator("..").getAttribute("data-state"), { timeout: 10000 })
        .toBe("reached");
      expect(errors).toEqual([]);
    } finally {
      releaseApproval();
      releaseReview();
    }
  });

  it("WF adjacent sign-off and execution dispatch require current exact observation", async () => {
    const {page,errors} = await openPage();
    const stamp = "2026-12-07T00:00:00.000Z";
    const workId = "work_11111111-1111-4111-8111-111111111111";
    let item = WorkItemSchema.parse({id:workId,projectId:"order",repositoryRoot:"/tmp/order",title:"Exact workflow dispatch",
      origin:"test",schemaId:"change-v1",sourcePath:"docs/order/work-items/"+workId+".md",sourceSha256:sha,
      derivedFromWorkItemId:null,stage:"AWAITING_SIGNOFF",status:"ACTIVE",outcome:null,concernIds:["ui"],archived:false,createdAt:stamp});
    const source = WorkItemSourceSnapshotSchema.parse({path:item.sourcePath,sha256:sha,
      metadata:{formatVersion:1,id:workId,projectId:"order",concernIds:["ui"],schemaId:"change-v1"},
      markdown:"# Exact workflow dispatch\n",bodyMarkdown:"# Exact workflow dispatch\n"});
    const baselineCommit = "a".repeat(40);
    const plan = ArtifactRefSchema.parse({id:"artifact_33333333-3333-4333-8333-333333333333",workItemId:workId,
      repositoryPath:"docs/plan.md",role:"PLAN",authorityLayer:null,sha256:sha,gitCommit:baselineCommit});
    const r3 = ArtifactRefSchema.parse({...plan,id:"artifact_44444444-4444-4444-8444-444444444444",repositoryPath:"docs/r3.md",role:"R3"});
    const signed = {id:"T1",objective:"Exact task",dependsOn:[],scope:["ui/src/**"],exclusions:[],acceptanceRefs:[],
      changeSurface:[],gateIds:[],authorityRefs:[],concernIds:["ui"]};
    const pkg = SignoffPackageSchema.parse({baselineCommit,packageHash:sha,sourceSha256:sha,taskBlock:{version:1,tasks:[signed]}});
    const approval = ApprovalSchema.parse({id:"approval_55555555-5555-4555-8555-555555555555",workItemId:workId,
      baselineCommit,packageHash:pkg.packageHash,planArtifactRefId:plan.id,r3ArtifactRefId:r3.id,sourceSha256:sha,approvedBy:"operator",approvedAt:stamp});
    const task = ExecutionTaskSchema.parse({...signed,id:"task_66666666-6666-4666-8666-666666666666",approvalId:approval.id,planTaskId:signed.id,state:"TODO"});
    const base = "/api/work-items/"+workId;
    let closureAvailable = false, signoffs = 0;
    const unexpectedMutations: string[] = [];
    try {
      await page.route("**/api/**",async route=>{
        const request = route.request(), url = new URL(request.url()), path = url.pathname;
        let body:unknown = commonResponse(path,"order");
        const refused = async (message:string) => route.fulfill({status:409,json:{code:"CURRENT_STATE_CONFLICT",message,sourceDiagnostic:null,staleAuthorityOwner:null}});
        if(path==="/api/work-items") body=[item];
        else if(path===base) body=item;
        else if(path===base+"/source") body=source;
        else if(path===base+"/lifecycle-artifacts"||path===base+"/artifacts") body=[plan,r3];
        else if(path===base+"/signoff-package") body=pkg;
        else if(path===base+"/signoff-package/artifacts") {
          expect(url.searchParams.get("expectedPackageHash")).toBe(pkg.packageHash);
          if(!closureAvailable) {await refused("Exact package closure unavailable");return;}
          body=[plan,r3];
        } else if(path===base+"/signoff" && request.method()==="POST") {
          expect(request.postDataJSON()).toEqual({expectedPackageHash:pkg.packageHash,approvedBy:"operator"});
          expect(closureAvailable).toBe(true);
          signoffs++;item=WorkItemSchema.parse({...item,stage:"EXECUTION"});body=approval;
        } else if(path===base+"/current-approval") body=signoffs ? approval:null;
        else if(path===base+"/approvals") body=signoffs?[approval]:[];
        else if(path===base+"/approvals/"+approval.id+"/artifacts") body=[plan,r3];
        else if(path===base+"/tasks") body=[task];
        else if(request.method()!=="GET") {
          unexpectedMutations.push(path);
          throw Error("Unexpected mutation "+path);
        }
        await route.fulfill({json:body});
      });
      await page.goto(baseUrl+"/?project=order&workItem="+workId);
      const signoff = page.getByRole("button",{name:"Sign off exact package",exact:true});
      await signoff.waitFor();
      await page.getByLabel("Approved by").fill("operator");
      expect(await signoff.isEnabled()).toBe(false);
      expect(signoffs).toBe(0);
      closureAvailable=true;
      await expect.poll(()=>signoff.isEnabled(),{timeout:10000}).toBe(true);
      await signoff.click();
      await expect.poll(()=>signoffs,{timeout:10000}).toBe(1);
      // A signed task is admitted by the scheduler. The browser only observes
      // the exact approved task; it offers no manual execution Start and sends
      // no dispatch mutation. Actual daemon progression is outside this boundary.
      await page.goto(baseUrl+"/?project=order&workItem="+workId);
      await page.getByText("Exact task",{exact:true}).first().waitFor();
      const start = page.getByRole("button",{name:"Start selected task",exact:true});
      expect(await start.count()).toBe(0);
      expect(unexpectedMutations).toEqual([]);
      expect(errors).toEqual([]);
    } finally {/* shared page released in afterAll */}
  });

  it("W-UAT-05 measures shared typography and density across configuration and Workbench services", async () => {
    const { page, errors } = await openPage();
    const { config, instructions, instructionSha } = configurationFixture();
    const workId = "work_11111111-1111-4111-8111-111111111111";
    const stamp = "2026-12-07T00:00:00.000Z";
    const work = WorkItemSchema.parse({
      id: workId, projectId: "order", repositoryRoot: "/tmp/order", title: "Shared typography measurement",
      origin: "test", schemaId: "change-v1", sourcePath: "docs/order/work-items/" + workId + ".md",
      sourceSha256: sha, derivedFromWorkItemId: null, stage: "IDEA", status: "ACTIVE",
      outcome: null, concernIds: ["ui"], archived: false, createdAt: stamp,
    });
    const research = WorkItemSchema.parse({ ...work, stage: "R1" });
    const source = WorkItemSourceSnapshotSchema.parse({
      path: work.sourcePath, sha256: sha,
      metadata: { formatVersion: 1, id: workId, projectId: "order", concernIds: ["ui"], schemaId: "change-v1" },
      markdown: "## Shared typography measurement\n", bodyMarkdown: "## Shared typography measurement\n",
    });
    const run = RunSchema.parse({
      id: "run_22222222-2222-4222-8222-222222222222", workItemId: workId, executionTaskId: null,
      stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
      status: "RUNNING", attempt: 1, baselineCommit: "a".repeat(40), contextHash: sha,
      providerSessionId: null, terminalClassification: null, startedAt: stamp, endedAt: null,
    });
    const event = (sequence: number, payload: RunEvent["event"]): RunEvent => RunEventSchema.parse({
      id: "event_aaaaaaaa-aaaa-4aaa-8aaa-" + String(sequence).padStart(12, "0"),
      runId: run.id, sequence, occurredAt: stamp, event: payload,
    });
    const started = event(1, { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: run.contextHash });
    const finalMessage = event(2, { tag: "AGENT_MESSAGE_FINAL", text: "Final measurable transcript message", evidence: [] });
    const itemPath = "/api/work-items/" + workId;
    const destinations = [
      { name: "Queue", path: "/?project=order", testId: "work-item-queue" },
      { name: "Installation Settings", path: "/settings/skills", testId: "settings-workspace" },
      { name: "Project configuration", path: "/projects/configuration/models?project=order", testId: "project-configuration-workspace" },
      { name: "WorkItem", path: "/?project=order&workItem=" + workId, testId: "work-item-workspace" },
    ] as const;
    const viewports = [[1914, 946], [1366, 768], [1024, 768], [768, 900], [390, 844]] as const;
    const historicalComparator: { footerHeight: number | null; chromeHeight: number | null } =
      { footerHeight: null, chromeHeight: null };
    const records: Array<{
      theme: string; zoom: number; viewport: string; service: string; footerRatio: string | number;
    }> = [];
    let currentWorkItem = work;
    let admitted = false;
    // DPR alone does not exercise zoom reflow: the CSS viewport stays unchanged.
    // Emulate the layout effect of browser zoom by scaling the CSS viewport and
    // DPR together, then observe both before measuring each viewport.
    const applyViewport = async (width: number, height: number, zoom: number): Promise<void> => {
      const cssWidth = Math.round(width / zoom);
      const cssHeight = Math.round(height / zoom);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: cssWidth, height: cssHeight, deviceScaleFactor: zoom, mobile: false,
      });
      await page.waitForFunction(
        ({ cssWidth, cssHeight, zoom }) =>
          window.innerWidth === cssWidth && window.innerHeight === cssHeight && window.devicePixelRatio === zoom,
        { cssWidth, cssHeight, zoom },
      );
    };
    const assertTypography = (
      geometry: Awaited<ReturnType<typeof collectGeometry>>, label: string,
    ): void => {
      expect(geometry.h1, label + " has one h1").toHaveLength(1);
      const title = geometry.h1[0]!;
      expect(title.text.length, label + " h1 has visible text").toBeGreaterThan(0);
      expect(title.fontSize, label + " h1 rendered size").toBeGreaterThan(11);
      expect(title.fontWeight, label + " h1 is not body weight").not.toBe("400");
      expect(title.lineHeight.length, label + " h1 has a line height").toBeGreaterThan(0);
      expect(
        geometry.headings.every((heading) => ["h1", "h2", "h3"].includes(heading.selector.split(".")[0]!)),
        label + " heading hierarchy",
      ).toBe(true);
      expect(geometry.horizontalOverflow, label + " clips no action horizontally").toBeLessThanOrEqual(1);
      expect(Object.values(geometry.tokens).every((value) => value.length > 0), label + " public tokens").toBe(true);
    };
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        let body: unknown = commonResponse(path, "order");
        if (path === "/api/settings/config") body = { config, sha256: sha };
        else if (path === "/api/settings/agent-instructions") body = { configuration: instructions, sha256: instructionSha };
        else if (path === "/api/settings/models") body = [{ providerID: "opencode", id: "model-a" }];
        else if (path === "/api/work-items") body = [currentWorkItem];
        else if (path === itemPath) body = currentWorkItem;
        else if (path === itemPath + "/source") body = source;
        else if (path === itemPath + "/runs") {
          if (request.method() === "POST") {
            admitted = true;
            currentWorkItem = research;
            body = run;
          } else body = admitted ? [run] : [];
        } else if (path === "/api/runs/" + run.id + "/events") {
          const after = Number(new URL(request.url()).searchParams.get("afterSequence") ?? 0);
          body = (admitted ? [started, finalMessage] : []).filter(message => message.sequence > after);
        } else if (request.method() !== "GET") throw new Error("Unexpected mutation " + path);
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/settings/repositories?project=order");
      for (const theme of ["Light", "Dark", "System"] as const) {
        await applyViewport(1914, 946, 1);
        await page.getByRole("radio", { name: theme, exact: true }).click();
        await page.waitForFunction((expected) => {
          const actual = document.documentElement.getAttribute("data-theme");
          return expected === "system" ? actual === null : actual === expected;
        }, theme.toLowerCase());
        for (const zoom of [1, 1.25, 2]) {
          const parity: Array<Awaited<ReturnType<typeof collectGeometry>>> = [];
          for (const destination of destinations) {
            currentWorkItem = work;
            admitted = false;
            await page.goto(baseUrl + destination.path);
            await applyViewport(1914, 946, zoom);
            await page.getByTestId(destination.testId).waitFor({ state: "visible" });
            if (destination.name !== "WorkItem") {
              for (const [width, height] of viewports) {
                await applyViewport(width, height, zoom);
                const geometry = await collectGeometry(page);
                const label = `${theme}/${zoom * 100}%/${width}x${height}/${destination.name}`;
                assertTypography(geometry, label);
                expect(geometry.identity, label + " has no identity band").toHaveLength(0);
                expect(geometry.railCells, label + " has no WorkItem rail").toBe(0);
                if (destination.name === "Project configuration") {
                  expect(
                    geometry.sectionHeaders.some((header) => header.selector.startsWith("h3")),
                    label + " has subordinate SectionHeader levels",
                  ).toBe(true);
                }
                for (const subordinate of geometry.sectionHeaders.filter((header) => !header.selector.startsWith("h1"))) {
                  expect(Number.parseFloat(subordinate.fontWeight), label + " section header is semibold").toBeGreaterThanOrEqual(600);
                  expect(subordinate.fontSize, label + " section header is readable").toBeGreaterThanOrEqual(15);
                  expect(subordinate.fontSize, label + " section header is below the page title").toBeLessThan(geometry.h1[0]!.fontSize);
                }
                expect(geometry.destinationLabel, label + " renders supporting text").not.toBeNull();
                expect(geometry.destinationLabel!.fontSize, label + " supporting text is readable").toBeGreaterThan(11);
                expect(geometry.destinationLabel!.fontSize, label + " supporting text is below the title").toBeLessThan(geometry.h1[0]!.fontSize);
                if (width === 1914) parity.push(geometry);
                records.push({ theme, zoom, viewport: `${width}x${height}`, service: destination.name, footerRatio: "UNAVAILABLE" });
              }
              continue;
            }
            for (const [width, height] of viewports) {
              await applyViewport(width, height, zoom);
              const geometry = await collectGeometry(page);
              const label = `${theme}/${zoom * 100}%/${width}x${height}/${destination.name} rail`;
              assertTypography(geometry, label);
              expect(geometry.h1[0]!.text, label + " title lives in the toolbar").toBe(work.title);
              expect(geometry.identity, label + " has one toolbar identity").toHaveLength(1);
              expect(geometry.identity[0]!.top, label + " identity inside toolbar").toBeGreaterThanOrEqual(geometry.toolbar!.top - 1);
              expect(geometry.identity[0]!.bottom, label + " identity inside toolbar").toBeLessThanOrEqual(geometry.toolbar!.bottom + 1);
              expect(geometry.railCells, label + " has ten rail cells").toBe(10);
              expect(geometry.railLabels, label + " has ten readable rail labels").toHaveLength(10);
              expect(geometry.railLabels.every((cell) => cell.fontSize > 11), label + " rail labels avoid technical-xs").toBe(true);
              expect(geometry.railCommands, label + " has one admitted rail command").toHaveLength(1);
              expect(geometry.railCommands[0]!.text, label + " released direct command").toBe("Start Research");
              expect(geometry.railCommands.every((cell) => cell.fontSize > 11), label + " command avoids technical-xs").toBe(true);
              expect(geometry.railSiblingInspect, label + " sibling Inspect accessible name").toBe("Inspect Research");
              expect(geometry.firstWorkRequest, label + " renders the first Work request").not.toBeNull();
              expect(geometry.firstWorkRequest!.top, label + " first Work request within 160px").toBeLessThanOrEqual(160);
              expect(geometry.footer, label + " has no footer before a Run").toBeNull();
              expect(Number.parseFloat(geometry.h1[0]!.fontWeight), label + " title is semibold").toBeGreaterThanOrEqual(600);
              if (width === 1914 && zoom === 1) {
                expect(geometry.h1[0]!.fontSize, label + " title uses the xl scale").toBeGreaterThan(16);
                expect(geometry.h1[0]!.fontSize, label + " title uses the xl scale").toBeLessThanOrEqual(24);
                expect(geometry.toolbar!.height, label + " toolbar 40-44px at baseline").toBeGreaterThanOrEqual(40);
                expect(geometry.toolbar!.height, label + " toolbar 40-44px at baseline").toBeLessThanOrEqual(44);
                expect(geometry.rail!.height, label + " rail 44-56px").toBeGreaterThanOrEqual(44);
                expect(geometry.rail!.height, label + " rail 44-56px").toBeLessThanOrEqual(56);
              }
              records.push({ theme, zoom, viewport: `${width}x${height}`, service: destination.name + " rail", footerRatio: "UNAVAILABLE" });
            }
            await applyViewport(1914, 946, zoom);
            await page.getByRole("button", { name: "Start Research", exact: true }).click();
            await expect.poll(() => page.getByText("Final measurable transcript message", { exact: true }).count()).toBe(1);
            for (const [width, height] of viewports) {
              await applyViewport(width, height, zoom);
              const geometry = await collectGeometry(page);
              const label = `${theme}/${zoom * 100}%/${width}x${height}/${destination.name} dialogue`;
              assertTypography(geometry, label);
              expect(geometry.h1[0]!.text, label + " still one title").toBe(work.title);
              expect(geometry.footer, label + " has an in-flow footer").not.toBeNull();
              expect(geometry.footer!.height, label + " ordinary footer within 110px").toBeLessThanOrEqual(110);
              expect(geometry.activityHeader, label + " has one Activity header").not.toBeNull();
              expect(geometry.activityHeader!.height, label + " Activity header within 52px").toBeLessThanOrEqual(52);
              expect(geometry.lastMessage, label + " records the last message").not.toBeNull();
              expect(geometry.lastMessage!.text, label + " keeps the last message text").toContain("Final measurable transcript message");
              expect(geometry.lastMessageAboveFooter, label + " last message above footer at scroll end").toBe(true);
              const footerRatio = historicalComparator.footerHeight === null
                ? "UNAVAILABLE"
                : geometry.footer!.height / historicalComparator.footerHeight;
              if (typeof footerRatio === "number") expect(footerRatio).toBeLessThanOrEqual(0.5);
              records.push({ theme, zoom, viewport: `${width}x${height}`, service: destination.name + " dialogue", footerRatio });
            }
          }
          expect(parity, `${theme}/${zoom * 100}% records every page-heading service`).toHaveLength(destinations.length - 1);
          const sizes = parity.map((item) => item.h1[0]!.fontSize);
          expect(Math.max(...sizes) - Math.min(...sizes), `${theme}/${zoom * 100}% shared h1 size`).toBeLessThanOrEqual(0.5);
          expect(new Set(parity.map((item) => item.h1[0]!.fontWeight)).size, `${theme}/${zoom * 100}% shared h1 weight`).toBe(1);
          expect(
            new Set(parity.map((item) => item.h1[0]!.lineHeight)).size,
            `${theme}/${zoom * 100}% shared h1 line height`,
          ).toBe(1);
        }
      }
      expect(records.length).toBeGreaterThan(0);
      expect(errors).toEqual([]);
    } finally {
      // Shared page/CDP session are released once in afterAll.
    }
  });

  it("S-UAT-02 Save as new skill and explicit A-only adoption", async () => {
    const { page, errors } = await openPage();
    const shipped = AgentInstructionsConfigV3Schema.parse(JSON.parse(
      readFileSync("resources/agent-instructions.json", "utf8")));
    const projectA = "project-a";
    const projectB = "project-b";
    const rootA = "/tmp/project-a";
    const rootB = "/tmp/project-b";
    const modelA = { providerID: "opencode", id: "model-a" };
    const modelB = { providerID: "opencode", id: "model-b" };
    // "research" is a shared library skill already referenced by the shipped
    // assignments, so editing it must create a fresh LOCAL identity rather than
    // overwrite the adopted bytes or silently adopt it into either Project.
    const referenced = "research";
    const originalSkill = shipped.skills.find((skill) => skill.id === referenced)!;
    const row = (projectId: string, repositoryRoot: string, defaultModel: typeof modelA) => ({
      projectId, repositoryRoot, defaultModel,
      assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [],
    });
    const rowA = row(projectA, rootA, modelA);
    const rowB = row(projectB, rootB, modelB);
    const instructions = AgentInstructionsConfigV3Schema.parse({
      ...shipped,
      projectSettings: [rowA, rowB],
    });
    const config = OrderConfigV5Schema.parse({
      version: 5,
      repositoryRoots: [rootA, rootB],
      projectReferences: [
        { projectId: projectA, repositoryRoot: rootA, referenceRoots: [] },
        { projectId: projectB, repositoryRoot: rootB, referenceRoots: [] },
      ],
    });
    let current = instructions;
    let currentSha = configHash(current);
    const writes: Array<AgentInstructionsConfigV3> = [];
    const projectRepository = (projectId: string, repositoryRoot: string) =>
      ConnectedRepositoryStateSchema.parse({
        repositoryRoot, status: "READY", projectId,
        workItemsRoot: "docs/order/work-items", manifestSha256: sha,
        gitIdentity: { authorNameValues: ["Test"], authorEmailValues: ["test@example.com"] },
        bootstrapManifestSha256: null, attention: [],
      });
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        let body: unknown = commonResponse(path, projectA);
        if (path === "/api/settings/config") body = { config, sha256: sha };
        else if (path === "/api/settings/repositories") {
          body = [projectRepository(projectA, rootA), projectRepository(projectB, rootB)];
        } else if (path === "/api/projects") {
          body = [manifest(projectA), manifest(projectB)];
        } else if (path === "/api/settings/models") body = [modelA, modelB];
        else if (path === "/api/settings/agent-instructions") {
          if (request.method() === "PUT") {
            const input = AgentInstructionsV3PutSchema.parse(request.postDataJSON());
            expect(input.expectedSha256).toBe(currentSha);
            writes.push(input.configuration);
            current = input.configuration;
            currentSha = configHash(current);
          }
          body = { configuration: reverseObjectKeys(current), sha256: currentSha };
        }
        await route.fulfill({ json: body });
      });

      await page.goto(baseUrl + "/settings/skills?project=" + projectA);
      await page.getByTestId("settings-workspace").waitFor({ state: "visible" });
      // Select the referenced shared skill from the peer list; the editor then
      // offers "Save as new skill" because the original id is referenced.
      await page.getByRole("button", { name: /Research/ }).first().click();
      await page.getByTestId("markdown-editor-body").waitFor({ state: "visible" });
      const saveAsNew = page.getByRole("button", { name: "Save as new skill", exact: true });
      await saveAsNew.waitFor({ state: "visible" });
      await page.getByTestId("markdown-source-content").click();
      await page.keyboard.insertText("\n\nA-only authored suffix.\n");
      await saveAsNew.click();
      // The save-as-new submit is the governed write itself: it creates a fresh
      // LOCAL identity without an adoption confirmation or an implicit adopt.
      await expect.poll(() => writes.length).toBe(1);

      const saved = writes[0]!;
      const fresh = saved.skills.filter((skill) => skill.origin.kind === "LOCAL" &&
        skill.name === originalSkill.name && skill.markdown !== originalSkill.markdown);
      expect(fresh).toHaveLength(1);
      expect(fresh[0]!.id).toMatch(/^local\//);
      expect(fresh[0]!.id).not.toBe(originalSkill.id);
      expect(saved.skills.find((skill) => skill.id === originalSkill.id)!.markdown)
        .toBe(originalSkill.markdown);
      // The Save-as-new write changes only the skill library: both exact
      // Project workflow rows remain byte-identical. No implicit A→B adoption.
      expect(saved.projectSettings).toEqual([rowA, rowB]);
      expect(saved.projectSettings).toHaveLength(2);

      // Explicit A-only adoption happens later and only in Project A's exact
      // workflow row: the shared new skill is bound there, never in Project B.
      await page.goto(baseUrl + "/projects/configuration/workflows?project=" + projectA);
      await page.getByTestId("project-configuration-workspace").waitFor({ state: "visible" });
      // Select the admitted assignment, then bind the new skill as a
      // project-wide conditional on Project A only.
      await page.getByRole("combobox").first().click();
      await page.getByRole("option").first().click();
      // The conditional "Skill to bind" selector lists both the original and
      // the freshly saved skill under the same name; the new LOCAL identity is
      // the last matching option.
      await page.getByRole("combobox").nth(3).click();
      await page.getByRole("option", { name: fresh[0]!.name, exact: true }).last().click();
      await page.getByRole("button", { name: "Add conditional skill", exact: true }).click();
      await page.getByRole("button", { name: "Save workflow", exact: true }).click();
      await expect.poll(() => writes.length).toBe(2);
      const adopted = writes[1]!;
      const adoptedA = adopted.projectSettings.find((row) => row.projectId === projectA)!;
      const adoptedB = adopted.projectSettings.find((row) => row.projectId === projectB)!;
      expect(JSON.stringify(adoptedA)).toContain(fresh[0]!.id);
      expect(adoptedB).toEqual(rowB);
      expect(errors).toEqual([]);
    } finally { /* shared page released in afterAll */ }
  });

  it("S-UAT-02 repeats Project A workflow Save without rebasing a stale Project or modifying B", async () => {
    const { page, errors } = await openPage();
    const shipped = AgentInstructionsConfigV3Schema.parse(JSON.parse(
      readFileSync("resources/agent-instructions.json", "utf8")));
    const projectA = "project-a", projectB = "project-b";
    const rootA = "/tmp/project-a", rootB = "/tmp/project-b";
    const modelA = { providerID: "opencode", id: "model-a" };
    const modelB = { providerID: "opencode", id: "model-b" };
    const rowA = {
      projectId: projectA, repositoryRoot: rootA, defaultModel: modelA,
      assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [],
    };
    const rowB = { ...rowA, projectId: projectB, repositoryRoot: rootB, defaultModel: modelB };
    let current = AgentInstructionsConfigV3Schema.parse({ ...shipped, projectSettings: [rowA, rowB] });
    let currentSha = configHash(current);
    const config = OrderConfigV5Schema.parse({
      version: 5, repositoryRoots: [rootA, rootB],
      projectReferences: [
        { projectId: projectA, repositoryRoot: rootA, referenceRoots: [] },
        { projectId: projectB, repositoryRoot: rootB, referenceRoots: [] },
      ],
    });
    const registrations = [rowA, rowB].map(row => ConnectedRepositoryStateSchema.parse({
      repositoryRoot: row.repositoryRoot, status: "READY", projectId: row.projectId,
      workItemsRoot: "docs/order/work-items", manifestSha256: sha,
      gitIdentity: { authorNameValues: ["Test"], authorEmailValues: ["test@example.com"] },
      bootstrapManifestSha256: null, attention: [],
    }));
    const writes: Array<{ expectedSha256: string; configuration: AgentInstructionsConfigV3 }> = [];
    let attempted = 0, projectReads = 0;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;
        let body: unknown = commonResponse(path, projectA);
        if (path === "/api/settings/config") body = { config, sha256: sha };
        else if (path === "/api/settings/repositories") body = registrations;
        else if (path === "/api/projects") body = [manifest(projectA), manifest(projectB)];
        else if (path === "/api/settings/models") body = [modelA, modelB];
        else if (path === "/api/settings/agent-instructions") {
          if (request.method() === "PUT") {
            attempted++;
            const input = AgentInstructionsV3PutSchema.parse(request.postDataJSON());
            if (input.expectedSha256 !== currentSha) {
              await route.fulfill({ status: 409, json: {
                code: "CURRENT_STATE_CONFLICT", message: "Whole-document SHA changed",
                sourceDiagnostic: null, staleAuthorityOwner: null,
              } });
              return;
            }
            writes.push(input);
            current = input.configuration;
            currentSha = configHash(current);
          } else if (url.searchParams.has("projectId")) {
            expect(url.searchParams.get("projectId")).toBe(projectA);
            expect(url.searchParams.get("repositoryRoot")).toBe(rootA);
            projectReads++;
          }
          body = { configuration: current, sha256: currentSha };
        } else if (request.method() !== "GET") {
          throw new Error("Unexpected mutation " + path);
        }
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/projects/configuration/workflows?project=" + projectA);
      const assignmentModel = page.getByRole("combobox", { name: "Assignment model", exact: true });
      const save = page.getByRole("button", { name: "Save workflow", exact: true });
      await assignmentModel.waitFor({ state: "visible" });
      const choose = async (name: string) => {
        await assignmentModel.click();
        await page.getByRole("option", { name, exact: true }).click();
      };

      await choose("opencode / model-b");
      await expect.poll(() => save.isEnabled()).toBe(true);
      await save.click();
      await page.getByText("Workflow saved", { exact: true }).waitFor();
      expect(writes).toHaveLength(1);
      expect(projectReads).toBeGreaterThanOrEqual(2);
      expect(writes[0]!.expectedSha256).toBe(configHash(
        AgentInstructionsConfigV3Schema.parse({ ...shipped, projectSettings: [rowA, rowB] })));
      expect(current.projectSettings.find(row => row.projectId === projectB)).toEqual(rowB);

      await choose("opencode / model-a");
      await expect.poll(() => save.isEnabled()).toBe(true);
      await save.click();
      await page.getByText("Workflow saved", { exact: true }).waitFor();
      expect(writes).toHaveLength(2);
      expect(writes[1]!.expectedSha256).toBe(configHash(writes[0]!.configuration));
      expect(current.projectSettings.find(row => row.projectId === projectB)).toEqual(rowB);

      // Another Project's independent write cannot be adopted or replayed
      // silently by A's now-stale current authoring buffer.
      current = AgentInstructionsConfigV3Schema.parse({
        ...current,
        projectSettings: current.projectSettings.map(row =>
          row.projectId === projectB ? { ...row, defaultModel: modelA } : row),
      });
      currentSha = configHash(current);
      await choose("opencode / model-b");
      await expect.poll(() => save.isEnabled()).toBe(true);
      await save.click();
      await page.getByText("Project configuration changed elsewhere", { exact: true }).waitFor();
      expect(attempted).toBe(3);
      expect(writes).toHaveLength(2);
      expect(current.projectSettings.find(row => row.projectId === projectB)?.defaultModel).toEqual(modelA);
      expect(errors).toEqual([]);
    } finally { /* shared page released in afterAll */ }
  });

  it("V-UAT-06 reconciles exact Project model Save before the next whole-document CAS", async () => {
    const { page, errors } = await openPage();
    const { config, instructions } = configurationFixture();
    const models = [
      { providerID: "opencode", id: "model-a" },
      { providerID: "opencode", id: "model-b" },
    ];
    let current = instructions;
    let currentSha = configHash(current);
    const writes: Array<{ expectedSha256: string; configuration: AgentInstructionsConfigV3 }> = [];
    let projectReads = 0;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const url = new URL(request.url());
        const endpoint = url.pathname;
        let body: unknown = commonResponse(endpoint, "order");
        if (endpoint === "/api/settings/config") body = { config, sha256: sha };
        else if (endpoint === "/api/settings/models") body = models;
        else if (endpoint === "/api/settings/agent-instructions") {
          if (request.method() === "PUT") {
            const input = AgentInstructionsV3PutSchema.parse(request.postDataJSON());
            expect(input.expectedSha256).toBe(currentSha);
            writes.push(input);
            current = input.configuration;
            currentSha = configHash(current);
          } else if (url.searchParams.has("projectId")) {
            expect(url.searchParams.get("projectId")).toBe("order");
            expect(url.searchParams.get("repositoryRoot")).toBe("/tmp/order");
            projectReads += 1;
          }
          body = { configuration: current, sha256: currentSha };
        } else if (request.method() !== "GET") {
          throw new Error("Unexpected mutation " + endpoint);
        }
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/projects/configuration/models?project=order");
      const model = page.getByTestId("settings-model").getByRole("combobox");
      const save = page.getByRole("button", { name: "Save model", exact: true });
      const choose = async (name: string) => {
        await model.click();
        await page.getByRole("option", { name, exact: true }).click();
      };
      await choose("opencode/model-b");
      await expect.poll(() => save.isEnabled()).toBe(true);
      await save.click();
      await expect.poll(() => writes.length).toBe(1);
      await page.getByText("Project default saved", { exact: true }).waitFor();
      expect(projectReads).toBeGreaterThanOrEqual(2);
      expect(current.projectSettings.find(row => row.projectId === "order")?.defaultModel).toEqual(models[1]);

      await choose("opencode/model-a");
      await expect.poll(() => save.isEnabled()).toBe(true);
      await save.click();
      await expect.poll(() => writes.length).toBe(2);
      await page.getByText("Project default saved", { exact: true }).waitFor();
      expect(writes[1]?.expectedSha256).toBe(configHash(writes[0]!.configuration));
      expect(current.projectSettings.find(row => row.projectId === "order")?.defaultModel).toEqual(models[0]);
      expect(errors).toEqual([]);
    } finally { /* shared page released in afterAll */ }
  });

  it("V-UAT-06 reloads the exact model only after authoritative stale-SHA readback", async () => {
    const { page, errors } = await openPage();
    const { config, instructions } = configurationFixture();
    const modelA = { providerID: "opencode", id: "model-a" };
    const modelB = { providerID: "opencode", id: "model-b" };
    let current = instructions;
    let currentSha = configHash(current);
    let refuseProjectRead = false, attempted = 0, accepted = 0, exactReads = 0;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;
        let body: unknown = commonResponse(path, "order");
        if (path === "/api/settings/config") body = { config, sha256: sha };
        else if (path === "/api/settings/models") body = [modelA, modelB];
        else if (path === "/api/settings/agent-instructions") {
          if (request.method() === "PUT") {
            attempted++;
            const input = AgentInstructionsV3PutSchema.parse(request.postDataJSON());
            if (input.expectedSha256 !== currentSha) {
              await route.fulfill({ status: 409, json: {
                code: "CURRENT_STATE_CONFLICT", message: "Exact whole-document SHA changed",
                sourceDiagnostic: null, staleAuthorityOwner: null,
              } });
              return;
            }
            accepted++;
            current = input.configuration;
            currentSha = configHash(current);
          } else if (url.searchParams.has("projectId")) {
            expect(url.searchParams.get("projectId")).toBe("order");
            expect(url.searchParams.get("repositoryRoot")).toBe("/tmp/order");
            exactReads++;
            if (refuseProjectRead) return route.abort();
          }
          body = { configuration: current, sha256: currentSha };
        } else if (request.method() !== "GET") throw new Error("Unexpected mutation " + path);
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/projects/configuration/models?project=order");
      const model = page.getByTestId("settings-model").getByRole("combobox");
      const save = page.getByRole("button", { name: "Save model", exact: true });
      await model.click();
      await page.getByRole("option", { name: "opencode/model-b", exact: true }).click();
      await expect.poll(() => save.isEnabled()).toBe(true);

      // A concurrent writer commits a new exact Project model before the
      // pending editor's CAS. The stale PUT must not overwrite those bytes.
      current = AgentInstructionsConfigV3Schema.parse({
        ...current,
        projectSettings: current.projectSettings.map(row => ({ ...row, defaultModel: modelB })),
      });
      currentSha = configHash(current);
      await save.click();
      await page.getByText("Project configuration changed while editing", { exact: true }).waitFor();
      expect(attempted).toBe(1);
      expect(accepted).toBe(0);

      refuseProjectRead = true;
      const reload = page.getByRole("button", { name: "Reload project configuration", exact: true });
      await reload.click();
      await page.getByText("Configuration write not confirmed", { exact: true }).waitFor();
      expect(accepted).toBe(0);
      // The attempted selection cannot become authoritative after an
      // unavailable GET. A second explicit readback must recover the editor.
      refuseProjectRead = false;
      await reload.click();
      await expect.poll(() => page.getByText("Configuration write not confirmed", { exact: true }).count()).toBe(0);
      await expect.poll(() => model.isEnabled()).toBe(true);
      expect(exactReads).toBeGreaterThanOrEqual(3);
      await model.click();
      await page.getByRole("option", { name: "opencode/model-a", exact: true }).click();
      await expect.poll(() => save.isEnabled()).toBe(true);
      await save.click();
      await page.getByText("Project default saved", { exact: true }).waitFor();
      expect(attempted).toBe(2);
      expect(accepted).toBe(1);
      expect(current.projectSettings.find(row => row.projectId === "order")?.defaultModel).toEqual(modelA);
      expect(errors).toEqual([]);
    } finally { /* shared page released in afterAll */ }
  });

  it("V-UAT-06 delays model Save while the provider readiness read owns account control", async () => {
    const { page, errors } = await openPage();
    const { config, instructions, instructionSha } = configurationFixture();
    let writes = 0;
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    try {
      await page.route("**/api/**", async route => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() !== "GET") writes++;
        if (path === "/api/settings/readiness") await blocked;
        let body = commonResponse(path, "order");
        if (path === "/api/settings/config") body = { config, sha256: sha };
        if (path === "/api/settings/agent-instructions") body = { configuration: instructions, sha256: instructionSha };
        if (path === "/api/settings/models") body = [{providerID:"opencode",id:"model-a"},{providerID:"opencode",id:"model-b"}];
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/projects/configuration/models?project=order");
      await page.getByTestId("settings-model").getByRole("combobox").click();
      await page.getByRole("option", {name: "opencode/model-b", exact: true}).click();
      const save = page.getByRole("button", {name: "Save model", exact: true});
      await page.getByText("Checking provider before saving…").waitFor();
      expect(await save.isDisabled()).toBe(true);
      release();
      await expect.poll(() => save.isEnabled()).toBe(true);
      expect(writes).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      release();
    }
  });

  it("V-UAT-06 stalled Project inventory and failed config allow explicit retry without writes", async () => {
    const { page, errors } = await openPage();
    const { config, instructions, instructionSha } = configurationFixture();
    let stalled = true;
    let failed = false;
    let writes = 0;
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    try {
      await page.route("**/api/**", async route => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() !== "GET") writes++;
        if (path === "/api/settings/repositories" && stalled) {
          await blocked;
          return route.abort();
        }
        if (path === "/api/settings/config" && failed) return route.abort();
        let body = commonResponse(path, "order");
        if (path === "/api/settings/config") body = { config, sha256: sha };
        if (path === "/api/settings/agent-instructions") body = { configuration: instructions, sha256: instructionSha };
        if (path === "/api/settings/models") body = [{ providerID: "opencode", id: "model-a" }];
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/projects/configuration/models?project=order");
      const retry = page.getByRole("button", { name: "Retry", exact: true });
      await page.getByText("Repository registration unavailable", { exact: true }).waitFor({ timeout: 25000 });
      expect(await page.getByTestId("settings-model").count()).toBe(0);
      stalled = false;
      failed = true;
      release();
      await retry.click();
      await page.getByText("Project configuration unavailable", { exact: true }).waitFor();
      failed = false;
      await retry.click();
      await page.getByTestId("settings-model").waitFor({ state: "visible" });
      expect(writes).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      release();
    }
  });

  it("S-UAT-02 Reload reference roots reobserves exact Project and refuses stale CAS", async () => {
    const { page, errors } = await openPage();
    const projectA = "project-a", projectB = "project-b";
    const rootA = "/tmp/project-a", rootB = "/tmp/project-b";
    const referencesA = { projectId: projectA, repositoryRoot: rootA, referenceRoots: [] as string[] };
    const referencesB = { projectId: projectB, repositoryRoot: rootB, referenceRoots: ["/tmp/reference-b"] };
    let current = OrderConfigV5Schema.parse({
      version: 5,
      repositoryRoots: [rootA, rootB],
      projectReferences: [referencesA, referencesB],
    });
    let currentSha = sha;
    const registrations = [referencesA, referencesB].map(row => ConnectedRepositoryStateSchema.parse({
      repositoryRoot: row.repositoryRoot, status: "READY", projectId: row.projectId,
      workItemsRoot: "docs/order/work-items", manifestSha256: sha,
      gitIdentity: { authorNameValues: ["Test"], authorEmailValues: ["test@example.com"] },
      bootstrapManifestSha256: null, attention: [],
    }));
    let attempted = 0, accepted = 0, configReads = 0;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        let body: unknown = commonResponse(path, projectA);
        if (path === "/api/settings/config") {
          configReads++;
          body = { config: current, sha256: currentSha };
        } else if (path === "/api/settings/repositories") body = registrations;
        else if (path === "/api/projects") body = [manifest(projectA), manifest(projectB)];
        else if (path === "/api/settings/reference-roots" && request.method() === "PUT") {
          const input = request.postDataJSON();
          expect(input.projectId).toBe(projectA);
          expect(input.repositoryRoot).toBe(rootA);
          attempted++;
          if (input.expectedConfigSha256 !== currentSha) {
            await route.fulfill({ status: 409, json: {
              code: "CURRENT_STATE_CONFLICT", message: "Project reference grant changed",
              sourceDiagnostic: null, staleAuthorityOwner: null,
            } });
            return;
          }
          accepted++;
          current = OrderConfigV5Schema.parse({
            ...current,
            projectReferences: current.projectReferences.map(row =>
              row.projectId === projectA ? { ...row, referenceRoots: input.referenceRoots } : row),
          });
          currentSha = "sha256:" + "3".repeat(64);
          body = { config: current, sha256: currentSha };
        } else if (request.method() !== "GET") throw new Error("Unexpected mutation " + path);
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/projects/configuration/references?project=" + projectA);
      const field = page.getByRole("textbox", { name: "Reference roots", exact: true });
      const save = page.getByRole("button", { name: "Save reference roots", exact: true });
      await field.waitFor();
      await field.fill("/tmp/draft-reference-a");
      await expect.poll(() => save.isEnabled()).toBe(true);
      current = OrderConfigV5Schema.parse({
        ...current,
        projectReferences: current.projectReferences.map(row =>
          row.projectId === projectA ? { ...row, referenceRoots: ["/tmp/external-reference-a"] } : row),
      });
      currentSha = "sha256:" + "2".repeat(64);
      await save.click();
      await page.getByText("Reference roots changed while editing", { exact: true }).waitFor();
      expect(attempted).toBe(1);
      expect(accepted).toBe(0);
      const readsBefore = configReads;
      await page.getByRole("button", { name: "Reload reference roots", exact: true }).click();
      await expect.poll(() => field.inputValue()).toBe("/tmp/external-reference-a");
      expect(configReads).toBeGreaterThan(readsBefore);
      await field.fill("/tmp/final-reference-a");
      await expect.poll(() => save.isEnabled()).toBe(true);
      await save.click();
      await expect.poll(() => accepted).toBe(1);
      expect(attempted).toBe(2);
      expect(current.projectReferences.find(row => row.projectId === projectA)?.referenceRoots)
        .toEqual(["/tmp/final-reference-a"]);
      expect(current.projectReferences.find(row => row.projectId === projectB)).toEqual(referencesB);
      expect(errors).toEqual([]);
    } finally { /* shared page released in afterAll */ }
  });

  it("W-UAT-03 configuration destinations stay distinct under direct link, refresh, history and dirty guard", async () => {
    const { page, errors } = await openPage();
    const { config, instructions, instructionSha } = configurationFixture();
    const workId = "work_11111111-1111-4111-8111-111111111111";
    const stamp = "2026-12-07T00:00:00.000Z";
    const work = WorkItemSchema.parse({
      id: workId, projectId: "order", repositoryRoot: "/tmp/order", title: "Configuration destinations",
      origin: "test", schemaId: "change-v1", sourcePath: "docs/order/work-items/" + workId + ".md",
      sourceSha256: sha, derivedFromWorkItemId: null, stage: "IDEA", status: "ACTIVE",
      outcome: null, concernIds: ["ui"], archived: false, createdAt: stamp,
    });
    const itemPath = "/api/work-items/" + workId;
    let writes = 0;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        let body: unknown = commonResponse(path, "order");
        if (path === "/api/settings/config") body = { config, sha256: sha };
        else if (path === "/api/settings/agent-instructions") {
          if (request.method() === "PUT") {
            const input = request.postDataJSON();
            expect(input.expectedSha256).toBe(instructionSha);
            writes += 1;
            body = { configuration: input.configuration, sha256: instructionSha };
          } else body = { configuration: instructions, sha256: instructionSha };
        } else if (path === "/api/settings/models") {
          body = [{ providerID: "opencode", id: "model-a" }, { providerID: "opencode", id: "model-b" }];
        } else if (path === "/api/work-items") body = [work];
        else if (path === itemPath) body = work;
        else if (path === "/api/work-items/" + workId + "/source") body = WorkItemSourceSnapshotSchema.parse({
          path: work.sourcePath, sha256: sha,
          metadata: { formatVersion: 1, id: workId, projectId: "order", concernIds: ["ui"], schemaId: "change-v1" },
          markdown: "# Configuration destinations\n", bodyMarkdown: "# Configuration destinations\n",
        });
        else if (path === itemPath + "/runs") body = [];
        else if (request.method() !== "GET") throw new Error("Unexpected mutation " + path);
        await route.fulfill({ json: body });
      });

      await page.goto(baseUrl + "/settings/skills");
      await page.getByTestId("settings-workspace").waitFor({ state: "visible" });
      expect(await page.getByRole("heading", { name: "Settings", exact: true }).count()).toBe(1);
      expect(await page.getByRole("navigation", { name: "Settings sections" }).count()).toBe(1);
      expect(await page.getByRole("navigation", { name: "Project configuration sections" }).count()).toBe(0);
      await page.getByTestId("settings-workspace").waitFor({ state: "visible" });

      await page.goto(baseUrl + "/projects/configuration/models?project=order");
      await page.getByTestId("project-configuration-workspace").waitFor({ state: "visible" });
      expect(await page.getByRole("heading", { name: "Project configuration", exact: true }).count()).toBe(1);
      expect(await page.getByRole("navigation", { name: "Project configuration sections" }).count()).toBe(1);
      expect(await page.getByRole("navigation", { name: "Settings sections" }).count()).toBe(0);
      await page.getByTestId("settings-model").waitFor({ state: "visible" });
      await page.getByRole("button", { name: "Save model", exact: true }).waitFor({ state: "visible" });
      await page.getByRole("button", { name: "Discard changes", exact: true }).waitFor({ state: "visible" });

      await page.reload();
      await page.getByTestId("project-configuration-workspace").waitFor({ state: "visible" });
      expect(await page.getByRole("heading", { name: "Project configuration", exact: true }).count()).toBe(1);
      await page.getByTestId("settings-model").waitFor({ state: "visible" });

      await page.goto(baseUrl + "/?project=order");
      await page.getByTestId("work-item-queue").waitFor({ state: "visible" });
      expect(await page.getByRole("heading", { name: "Work items", exact: true }).count()).toBe(1);
      await page.getByTestId("configure-project-link").click();
      await page.getByTestId("project-configuration-workspace").waitFor({ state: "visible" });
      expect(await page.getByRole("heading", { name: "Project configuration", exact: true }).count()).toBe(1);
      await expect.poll(() => new URL(page.url()).pathname).toBe("/projects/configuration/models");
      await page.goBack();
      await page.getByTestId("work-item-queue").waitFor({ state: "visible" });
      await page.goForward();
      await page.getByTestId("project-configuration-workspace").waitFor({ state: "visible" });
      expect(await page.getByRole("heading", { name: "Project configuration", exact: true }).count()).toBe(1);

      // The current ProjectConfigurationWorkspace/ModelRuntimeSettings express
      // the Project default model as a combobox inside the settings-model pane,
      // not as a labeled button. Selecting opencode/model-b makes that exact
      // Project-scoped default observable and dirty without writing it.
      await page.getByTestId("settings-model").getByRole("combobox").click();
      await page.getByRole("option", { name: /opencode\/model-b/ }).click();
      await expect.poll(() => page.getByRole("button", { name: "Discard changes", exact: true }).isEnabled()).toBe(true);
      await page.getByRole("link", { name: "Workflows", exact: true }).click();
      // The current dirty guard is a destructive AlertDialog, not a Dialog.
      const confirmation = page.getByRole("alertdialog");
      await confirmation.waitFor({ state: "visible" });
      expect(await confirmation.getByText("Discard unsaved Markdown?", { exact: true }).count()).toBe(1);
      await confirmation.getByRole("button", { name: "Discard unsaved changes", exact: true }).click();
      await page.getByTestId("project-configuration-workspace").waitFor({ state: "visible" });
      await expect.poll(() => new URL(page.url()).pathname).toBe("/projects/configuration/workflows");
      expect(writes).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      // Shared page released in afterAll.
    }
  });
});
