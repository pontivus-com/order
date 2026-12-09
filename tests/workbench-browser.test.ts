import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import { build, preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AgentInstructionsConfigSchema, AgentInstructionsPutSchema, ArtifactRefSchema,
  ApprovalSchema, ExecutionTaskSchema, SignoffPackageSchema,
  ConnectedRepositoryStateSchema, ProjectManifestSchema, RunEventSchema,
  RunSchema, WorkItemSchema, WorkItemSourceSnapshotSchema,
  type AgentInstructionsConfig, type RunEvent,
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
    const history: RunEvent[] = [started];
    let liveRun = run;
    let currentWorkItem = research;
    // The accepted R1 outcome admits its successor internally. The browser
    // observes that Run; it never renders a routine next-stage Start control.
    const successor = RunSchema.parse({ ...run, id: "run_44444444-4444-4444-8444-444444444444",
      stage: "R2", status: "RUNNING", attempt: 2 });
    const successorStarted = RunEventSchema.parse({ id: "event_bbbbbbbb-bbbb-4bbb-8bbb-" + "0".repeat(12),
      runId: successor.id, sequence: 1, occurredAt: stamp,
      event: { tag: "STAGE_STARTED", stage: "R2", mode: "INTERACTIVE", contextHash: sha,
        continuedFromRunId: run.id } });
    let promoted = false;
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
          else body = admitted ? (promoted ? [successor, liveRun] : [liveRun]) : [];
        } else if (path === "/api/runs/" + successor.id + "/events") {
          const after = Number(new URL(request.url()).searchParams.get("afterSequence") ?? 0);
          body = [successorStarted].filter(event => event.sequence > after);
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
      await accept.click();
      await expect.poll(()=>accepts,{timeout:10000}).toBe(1);
      // The recorded ACCEPT owns publication, conformance and successor entry:
      // the input round did not promote, and the browser offers no routine
      // next-stage Start. Its own observation converges on the admitted Run.
      append({tag:"STAGE_COMPLETED",completion:{stage:"R1",outcome:"CONFIRMED"},artifactRefIds:[]});
      liveRun = RunSchema.parse({...run,status:"COMPLETED",endedAt:stamp});
      currentWorkItem = WorkItemSchema.parse({...research,stage:"R2"});
      promoted = true;
      await page.goto(baseUrl + "/?project=order&workItem=" + workId);
      const next = page.getByRole("button", {name:"Start Requirements",exact:true});
      expect(await next.count()).toBe(0);
      const successorActivity = page.getByText("Requirements · Attempt 2", {exact:false});
      await successorActivity.first().waitFor();
      const rail = page.getByTestId("workflow-rail");
      const current = rail.locator("button[aria-current=step]");
      const currentStatus = await current.getAttribute("aria-describedby");
      const marker = page.locator("#" + currentStatus);
      const ready = await marker.textContent();
      await rail.getByRole("button",{name:"Research",exact:true}).click();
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
    } finally { releaseHistorical(); await page.close(); }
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
    let required: RunEvent | null = null, inputs = 0;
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
          body = accepted;
        } else if (path === "/api/runs/" + run.id + "/input" && request.method() === "POST") {
          inputs += 1;
          const submitted = request.postDataJSON();
          expect(submitted.requestEventId).toBe(required?.id);
          expect(submitted.text).toBe("Continuing after acceptance");
          body = append({ tag: "HUMAN_INPUT_RECEIVED", requestEventId: submitted.requestEventId, text: submitted.text });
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
      // The recorded ACCEPT owns publication; the browser offers no routine
      // next-stage Start or a second disposition for the same draft identity.
      expect(await page.getByRole("button", { name: "Start Requirements", exact: true }).count()).toBe(0);
      expect(await page.getByRole("button", { name: "Adopt", exact: true }).count()).toBe(0);
      // A linked required-input question restores the composer without a
      // separate Continue command; the answer is bound to its exact request.
      required = append({ tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Any final note?" });
      liveRun = RunSchema.parse({ ...run, status: "WAITING_FOR_INPUT" });
      const continued = page.getByPlaceholder("Answer and continue");
      await continued.waitFor();
      await expect.poll(() => continued.isEnabled(), { timeout: 10000 }).toBe(true);
      await continued.fill("Continuing after acceptance");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await expect.poll(() => inputs, { timeout: 10000 }).toBe(1);
      expect(startCount).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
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
        .toBe("Research");
      expect(await page.getByTestId("proposed-source-wording").count()).toBe(0);
      expect(writes).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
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
    } finally { await page.close(); }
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
    } finally {await page.close();}
  });
});
