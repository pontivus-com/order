import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import { build, preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AgentInstructionsConfigSchema, AgentInstructionsPutSchema,
  ConnectedRepositoryStateSchema, ProjectManifestSchema, RunEventSchema,
  RunSchema, WorkItemSchema, WorkItemSourceSnapshotSchema,
  type AgentInstructionsConfig,
} from "../src/core/contracts.ts";

// Defect-local rendered tests. No provider, installed daemon, operator state,
// or retired standalone browser fixture/certification inventory is involved.
const sha = "sha256:" + "1".repeat(64);
const configHash = (configuration: AgentInstructionsConfig): string =>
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
    case "/api/settings/readiness": return { ready: true, blockers: [] };
    case "/api/settings/config": return { config: { version: 4, model: null,
      repositoryRoots: ["/tmp/" + project], referenceRoots: [] }, sha256: sha };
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

describe("U2 reported Workbench browser regressions", () => {
  let browser: Browser | undefined;
  let server: Awaited<ReturnType<typeof preview>> | undefined;
  let directory: string | undefined;
  let baseUrl: string;

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), "order-workbench-regression-"));
    await build({ build: { outDir: directory, emptyOutDir: true } });
    server = await preview({ build: { outDir: directory },
      preview: { host: "127.0.0.1", port: 0, strictPort: true } });
    const address = server.httpServer.address();
    if (address === null || typeof address === "string") throw new Error("Preview address unavailable");
    baseUrl = "http://127.0.0.1:" + address.port;
    browser = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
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
  });

  const openPage = async (): Promise<{ page: Page; errors: string[] }> => {
    if (browser === undefined) throw new Error("Browser was not initialized");
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    return { page, errors };
  };

  it("P08/P09 creates a local skill, bounds the editor and preserves exact inactive conditional bindings", async () => {
    const { page, errors } = await openPage();
    const original = AgentInstructionsConfigSchema.parse(JSON.parse(
      readFileSync("resources/agent-instructions.json", "utf8")));
    let config = original;
    let writes = 0;
    let connectOrder = false;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        let body: unknown = commonResponse(path, connectOrder ? "order" : "other");
        if (path === "/api/settings/agent-instructions") {
          if (request.method() === "PUT") {
            const input = AgentInstructionsPutSchema.parse(request.postDataJSON());
            expect(input.expectedSha256).toBe(configHash(config));
            expect(input.configuration.assignments).toEqual(original.assignments);
            expect(input.configuration.prompts).toEqual(original.prompts);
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
      expect(config.version === 2 && config.skills.find(skill => skill.id === created?.id)?.origin.kind).toBe("LOCAL");

      await page.goto(baseUrl + "/settings/workflows");
      const group = page.locator(".order-workbench-form-group").filter({
        has: page.getByRole("heading", { name: "Conditional skills", exact: true }),
      });
      const row = group.locator(".order-workbench-form-row").filter({ hasText: "order / daemon" });
      await row.waitFor();
      await expect.poll(() => row.innerText()).toContain("Inactive");
      expect(await row.locator(".order-workbench-form-field").count()).toBe(0);
      expect(await group.locator(".order-workbench-form-row").filter({ hasText: "order /" }).count()).toBe(8);
      await row.getByRole("button", { name: "Edit", exact: true }).click();
      expect(await row.locator(".order-workbench-form-field").count()).toBe(3);
      await row.getByRole("button", { name: "Cancel edit", exact: true }).click();
      expect(await row.locator(".order-workbench-form-field").count()).toBe(0);
      connectOrder = true;
      await page.reload();
      await row.waitFor();
      await expect.poll(() => group.innerText()).toContain("Apply only to the exact connected project and concern.");
      expect(await row.innerText()).not.toContain("Inactive");
      expect(writes).toBe(1);
      expect(config.assignments).toEqual(original.assignments);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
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
      event: { tag: "STAGE_STARTED", stage: "R1", mode: run.mode, contextHash: run.contextHash },
    });
    const proposal = RunEventSchema.parse({
      id: "event_44444444-4444-4444-8444-444444444444", runId: run.id,
      sequence: 2, occurredAt: stamp,
      event: { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null,
        targetPath: "docs/order/work-items/" + workId + "/research.md", baseSha256: null,
        unifiedDiff: "diff --git a/research.md b/research.md\nnew file mode 100644\n--- /dev/null\n+++ b/docs/order/work-items/" + workId + "/research.md\n@@ -0,0 +1 @@\n+# Research\n",
        rationale: "Proposed Research" },
    });
    const final = RunEventSchema.parse({
      id: "event_55555555-5555-4555-8555-555555555555", runId: run.id,
      sequence: 3, occurredAt: stamp,
      event: { tag: "AGENT_MESSAGE_FINAL", text: "Please review the Research proposal.", evidence: [] },
    });
    let admitted = false, startCount = 0, historyObserved = false, releaseHistory = false;
    let publishProposal = false, proofObserved = false;
    const itemPath = "/api/work-items/" + workId;
    try {
      await page.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        let body: unknown = commonResponse(path, "order");
        if (path === "/api/work-items") body = [admitted ? research : idea];
        else if (path === itemPath) body = admitted ? research : idea;
        else if (path === itemPath + "/source") body = source;
        else if (path === itemPath + "/runs") {
          if (request.method() === "POST") { admitted = true; startCount += 1; body = run; }
          else body = admitted ? [run] : [];
        } else if (path === "/api/runs/" + run.id + "/events") {
          historyObserved = true;
          const after = Number(new URL(request.url()).searchParams.get("afterSequence") ?? 0);
          body = (releaseHistory ? publishProposal ? [started, proposal, final] : [started] : [])
            .filter(event => event.sequence > after);
        } else if (path === "/api/run-events/" + proposal.id + "/proposal-target") {
          const params = new URL(request.url()).searchParams;
          if (params.get("view") !== "adoption-eligibility") {
            await route.fulfill({ body: "", contentType: "application/octet-stream" });
            return;
          }
          expect(params.get("expectedRunEventSequence")).toBe("3");
          proofObserved = true;
          body = proposal;
        } else if (request.method() !== "GET") throw new Error("Unexpected mutation " + path);
        await route.fulfill({ json: body });
      });
      await page.goto(baseUrl + "/?project=order&workItem=" + workId);
      await page.getByRole("button", { name: "Start Research", exact: true }).click();
      await expect.poll(() => historyObserved).toBe(true);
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
      await expect.poll(() => cancel.isEnabled()).toBe(true);
      expect(await page.getByText("Synchronizing workflow activity", { exact: true }).count()).toBe(0);
      publishProposal = true;
      const adopt = page.getByRole("button", { name: "Adopt", exact: true });
      await adopt.waitFor();
      await expect.poll(() => proofObserved).toBe(true);
      await expect.poll(() => adopt.isEnabled()).toBe(true);
      expect(startCount).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});
