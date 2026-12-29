import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect as pwExpect, type Browser } from "@playwright/test";
import type { ArtifactRef, ExecutionTask, Run, WorkItem } from "../src/core/contracts.ts";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { startCoordinatorScheduler, stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime, createCoordinatorRuntimeOwner, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { startDaemonServer, type DaemonServer } from "../src/daemon/server.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadWorkItem } from "../src/shell/sqlite.ts";
import { mockExternalOpenCodeApi } from "./external-opencode-api.ts";
import { saveWorkItemSource } from "../src/daemon/work-item-source.ts";
const fixtures: { root: string; runtime: CoordinatorRuntime; server: DaemonServer; browser: Browser; restore: () => void }[] = [];
afterEach(async () => { for (const f of fixtures.splice(0)) { try { await f.browser.close(); await f.server.stop(); await stopCoordinatorScheduler(f.runtime); } finally { f.restore(); f.runtime.database.close(); rmSync(f.root, { recursive: true, force: true }); } } });
export const fixture = async (sibling = false, outcome = sibling ? "Deliver ready output in uat-output.txt and blocked.txt." : "Create uat-output.txt containing ready") => {
  const root = mkdtempSync(join(tmpdir(), "order-browser-journey-")), project = join(root, "project"), state = join(root, "state"), sdkTmp = join(root, "sdk-tmp");
  for (const dir of [state,sdkTmp,join(project,"docs"),join(project,"scripts")]) mkdirSync(dir,{mode:0o700,recursive:true});
  for (const args of [["init","-q"],["config","user.name","Fixture"],["config","user.email","fixture@example.invalid"]])
    if (Bun.spawnSync(["git","-C",project,...args]).exitCode !== 0) throw Error("fixture Git setup failed: "+args[0]);
  writeFileSync(join(project, "docs/criterion.md"), "# UAT criterion\nThe signed output uat-output.txt contains ready.\n");
  writeFileSync(join(project, "docs/functional.md"), "# FR-01\nThe functional outcome requires a verified ready output.\n");
  writeFileSync(join(project, "scripts/check-output.sh"), '#!/bin/sh\ntest "$(cat uat-output.txt)" = ready\n');
  if (sibling) { writeFileSync(join(project, "uat-output.txt"), "ready\n"); writeFileSync(join(project, "docs/blocked-criterion.md"), "# Blocked criterion\nThe signed output blocked.txt contains ready.\n"); writeFileSync(join(project, "scripts/check-blocked.sh"), '#!/bin/sh\ntest "$(cat blocked.txt)" = ready\n'); }
  writeFileSync(join(project, "pontivus-order.toml"), `version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = ["docs/criterion.md"${sibling ? ', "docs/blocked-criterion.md"' : ""}]\np3 = ["docs/functional.md"]\np4 = []\np5 = []\np6 = []\n[refs]\nFR-01 = "docs/functional.md"\nuat-criterion = "docs/criterion.md"\n${sibling ? 'blocked-criterion = "docs/blocked-criterion.md"\n' : ""}[concerns.uat-concern]\nauthority = ["docs/criterion.md"]\npaths = ["uat-output.txt"]\ngates = ["uat-gate"]\n[verification.uat-gate]\nargv = ["sh", "scripts/check-output.sh"]\ncwd = "."\ntimeoutSeconds = 5\ninheritEnv = []\nmaterialRefs = ["scripts/check-output.sh"]\n${sibling ? '[concerns.blocked-concern]\nauthority = ["docs/blocked-criterion.md"]\npaths = ["blocked.txt"]\ngates = ["blocked-gate"]\n[verification.blocked-gate]\nargv = ["sh", "scripts/check-blocked.sh"]\ncwd = "."\ntimeoutSeconds = 5\ninheritEnv = []\nmaterialRefs = ["scripts/check-blocked.sh"]\n' : ""}`);
  for (const args of [["add","."],["-c","core.hooksPath=/dev/null","commit","-qm","fixture"]]) if (Bun.spawnSync(["git","-C",project,...args]).exitCode !== 0) throw Error("fixture baseline failed");
  const database = new Database(":memory:"); initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: process.env.PONTIVUS_ORDER_OPENCODE_BIN ?? "/home/vagrant/.opencode/bin/opencode" }, writeOrderConfig(state, { version: 5, repositoryRoots: [project], projectReferences: [] })), config = readAgentInstructionsState(state);
  if (writeAgentInstructionsExpected(state, config.sha256, { ...config.configuration, projectSettings: [{ projectId: "fixture", repositoryRoot: project, defaultModel: { providerID: "fixture", id: "old-model" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [] }] }) === null) throw new Error("Project settings CAS failed");
  const port = 40000 + Math.floor(Math.random() * 20000), origin = `http://127.0.0.1:${port}`, daemonToken = randomBytes(32).toString("hex");
  const server = startDaemonServer(createCoordinatorRuntimeOwner(runtime), daemonToken, { hostname: "127.0.0.1", port, origin }), browser = await chromium.launch({ headless: true, executablePath: process.env.ORDER_TEST_CHROMIUM ?? chromium.executablePath() });
  fixtures.push({ root, runtime, server, browser, restore: () => {} }); await startCoordinatorScheduler(runtime);
  const context = await browser.newContext(), auth = await context.request.post(`${origin}/api/auth/connect-token`, { headers: { Authorization: `Bearer ${daemonToken}` }, data: {} }); if (!auth.ok()) throw new Error(`browser connect refused ${auth.status()}`);
  const page = await context.newPage(); await page.goto(`${origin}/connect?token=${(await auth.json()).token}`);
  const created = await page.request.post(`${origin}/api/work-items`, { headers: { Origin: origin }, data: { projectId: "fixture", schemaId: "change-v3", title: "Journey", concernIds: sibling ? ["uat-concern", "blocked-concern"] : ["uat-concern"] } }); if (!created.ok()) throw new Error(`WorkItem create refused ${created.status()}: ${await created.text()}`);
  const draft = await created.json() as WorkItem, markdown = readFileSync(join(project,draft.sourcePath),"utf8").replace("## Requested outcome","## Requested outcome\n\n"+outcome);
  await saveWorkItemSource(runtime,draft.id,{expectedSha256:draft.sourceSha256,markdown});
  const item = loadWorkItem(database,draft.id); await page.goto(`${origin}/?workItem=${item.id}`);
  return { runtime, item, page, origin, sdkTmp, installReply: (reply: Parameters<typeof mockExternalOpenCodeApi>[2]) => { fixtures.at(-1)!.restore = mockExternalOpenCodeApi(sdkTmp, () => "old-model", reply); } };
};
export const journeyReply = (runtime: CoordinatorRuntime, item: WorkItem, turn: number, context: { workspace: string; prompt: string }, tasks?: object[]): unknown => {
  if (context.prompt.includes("For role BUILDER, only these event tags")) {
    if (turn === 1) { if (!context.workspace) throw new Error("external builder workspace unavailable"); writeFileSync(join(context.workspace, "uat-output.txt"), "ready\n"); return [{ tag: "GATE_CHECKPOINT_REQUESTED", gateId: "uat-gate" }]; }
    if (turn !== 2 || !context.prompt.includes('"tag":"GATE_PASSED"')) throw Error("Builder did not resume from its signed checkpoint");
    return [{ tag: "AGENT_MESSAGE_FINAL", text: "Created the signed output", evidence: [] }];
  }
  if (context.prompt.includes("For role REVIEWER, only these event tags")) {
    const schema = JSON.parse(context.prompt.split("Canonical role-specific RunEventPayload JSON Schema: ")[1]!.split("\n")[0]!) as { anyOf: { properties: { tag: { const: string }; evidence?: { items?: { anyOf?: { properties: Record<string, { const: string }> }[] } } } }[] }, fields = schema.anyOf.find(entry => entry.properties.tag.const === "REVIEW_PASSED")?.properties.evidence?.items?.anyOf?.[0]?.properties;
    if (!fields) throw new Error("external reviewer evidence was not offered");
    const gateProof = context.prompt.split("\n").filter(line => line.includes('"runEventId"') && line.includes('"GATE_PASSED"')).map(line => JSON.parse(line) as { runEventId: string; tag: string }).find(entry => entry.tag === "GATE_PASSED");
    if (!gateProof) throw new Error("external reviewer was not offered the signed gate proof event");
    return [{ tag: "REVIEW_PASSED", minimumChange: "MINIMUM_SUFFICIENT", minimumChangeSummary: null, criterionProofCitations: [gateProof.runEventId], evidence: [{ relativePath: fields.relativePath!.const, sha256: fields.sha256!.const, mediaType: fields.mediaType!.const }] }];
  }
  const stage = loadWorkItem(runtime.database, item.id)!.stage as "R1" | "R2" | "DESIGN" | "PLAN" | "R3", name = { R1: "research", R2: "requirements", DESIGN: "solution-design", PLAN: "implementation-plan", R3: "readiness-review" }[stage], path = `docs/order/work-items/${item.id}/${name}.md`, template = stageTemplateForSchema("change-v3", stage)!, lines = template.trimEnd().split("\n");
  const added = stage === "PLAN" ? ["```order-tasks", JSON.stringify({ version: 1, tasks: tasks ?? [{ id: "uat-task", objective: "Create uat-output.txt containing ready", dependsOn: [], scope: ["uat-output.txt"], exclusions: [], acceptanceRefs: ["uat-criterion"], criterionProofs: [{ acceptanceRef: "uat-criterion", targets: [{ kind: "GATE", id: "uat-gate" }] }], changeSurface: ["uat-output.txt"], gateIds: ["uat-gate"], authorityRefs: ["uat-criterion", "FR-01"], concernIds: ["uat-concern"] }] }), "```"] : ["Reviewed"];
  if (stage === "DESIGN") lines[0] = lines[0]!.replace(" -->", ", FR-01 -->");
  const currentLines = stage === "R2" ? lines.map(line => line === "|  |  |  |" ? "| Verified output requirement | REFERENCE | FR-01 |" : line) : lines;
  const intent = readFileSync(join(item.repositoryRoot,item.sourcePath),"utf8").split("## Requested outcome")[1]!.split("## Current context")[0]!.trim();
  const scopeEvidence = stage==="R1" ? undefined : {sourceSha256:item.sourceSha256,outcomes:[{start:0,end:intent.length,delegated:true}],exclusions:[],deviations:[],tasks:stage==="PLAN"||stage==="R3" ? (tasks??[{id:"uat-task"}]).map(t=>({taskId:(t as {id:string}).id,outcome:0})) : []};
  const proposal = { tag: "ARTIFACT_PROPOSAL_CREATED", role: stage, scopeEvidence, authorityLayer: null, targetPath: path, baseSha256: sha256Text(template), content: [...currentLines, ...added].join("\n") + "\n", rationale: "Review document", supersedesProposalEventId: null }, final = { tag: "AGENT_MESSAGE_FINAL", text: `${stage} ready`, evidence: [] };
  if (stage !== "R3") return [proposal, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage, outcome: stage === "R1" ? "CONFIRMED" : "ACCEPTED" } }, final];
  const content = proposal.content.replace(/^## (.+)$/gm, (line, title) => line + "\n\n" + (title === "Findings" ? "No current findings. You can continue the conversation." : title === "Readiness verdict" ? "Ready for sign-off." : "Verified."));
  return [{ ...proposal, content, assessment: { result: "CLEAR", edits: [] } }, final];
};
test("WF-J01 source-backed browser journey reaches verified completion", async () => {
  const f = await fixture(), { runtime, item, page } = f; f.installReply((turn, context) => journeyReply(runtime, item, turn, context));
  await page.getByRole("button", { name: "Start Research" }).click();
  for (const [stage, next] of [["R1", "R2"], ["R2", "DESIGN"], ["DESIGN", "PLAN"], ["PLAN", "R3"], ["R3", "AWAITING_SIGNOFF"]] as const) {
    await pwExpect.poll(async () => { const runs = await (await page.request.get(`${f.origin}/api/work-items/${item.id}/runs`)).json() as Run[]; const current = runs.findLast(run => run.stage === stage);
      if (!current) return false; const events = await (await page.request.get(`${f.origin}/api/runs/${current.id}/events`)).json() as { event: { tag: string } }[]; if (["FAILED","BLOCKED"].includes(current.status)) throw Error(JSON.stringify(events.at(-1)?.event));
      return ["ARTIFACT_PROPOSAL_CREATED", ...(stage === "R3" ? [] : ["STAGE_OUTCOME_PROPOSED"]), "AGENT_MESSAGE_FINAL"].every(tag => events.some(entry => entry.event.tag === tag)); }, { timeout: 15_000 }).toBe(true);
    await pwExpect(stage === "R3" ? page.getByTestId("readiness-findings") : page.getByText("Working draft")).toBeVisible({ timeout: 15_000 }); await pwExpect(page.getByTestId("stage-decision-accept")).toBeVisible({ timeout: 15_000 });
    const refs = await (await page.request.get(`${f.origin}/api/work-items/${item.id}/lifecycle-artifacts`)).json() as ArtifactRef[], current = refs.find(ref => ref.role === stage && ref.authorityLayer === null); expect((await page.request.get(`${f.origin}/api/artifacts/${current?.id}/content`)).ok()).toBe(true); expect(loadWorkItem(runtime.database, item.id)).toMatchObject({ stage, status: "ACTIVE" });
    await page.getByTestId("stage-decision-accept").click();
    await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.stage, { timeout: 15_000 }).toBe(next);
  }
  await pwExpect.poll(async () => { const runs = await (await page.request.get(`${f.origin}/api/work-items/${item.id}/runs`)).json() as Run[]; const r3 = runs.findLast(run => run.stage === "R3");
    if (!r3 || r3.status !== "COMPLETED") return false; const events = await (await page.request.get(`${f.origin}/api/runs/${r3.id}/events`)).json() as { event: { tag: string; disposition?: string } }[]; return events.some(({ event }) => event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && event.disposition === "ADOPTED"); }, { timeout: 10_000 }).toBe(true);
  const gitStatus = await (await page.request.get(`${f.origin}/api/work-items/${item.id}/documentation-git-status`)).json() as { headCommit: string; blockers: string[]; paths: { repositoryPath: string; workingTreeSha256: string | null }[] };
  expect(gitStatus.blockers).toEqual([]); const documentationCommit = await page.request.post(`${f.origin}/api/work-items/${item.id}/documentation-commit`, { headers: { Origin: f.origin }, data: { expectedHeadCommit: gitStatus.headCommit, expectedPaths: gitStatus.paths.map(({ repositoryPath, workingTreeSha256 }) => ({ repositoryPath, sha256: workingTreeSha256 })) } });
  if (!documentationCommit.ok()) throw new Error(`documentation commit refused ${documentationCommit.status()}: ${await documentationCommit.text()}`);
  const packageResponse = await page.request.get(`${f.origin}/api/work-items/${item.id}/signoff-package`); if (!packageResponse.ok()) throw new Error(`signoff package refused ${packageResponse.status()}: ${await packageResponse.text()}`);
  const { packageHash } = await packageResponse.json() as { packageHash: string }, signoff = await page.request.post(`${f.origin}/api/work-items/${item.id}/signoff`, { headers: { Origin: f.origin }, data: { expectedPackageHash: packageHash, approvedBy: "uat-human" } }); if (!signoff.ok()) throw new Error(`signoff refused ${signoff.status()}: ${await signoff.text()}`);
  await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.stage).toBe("EXECUTION"); await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.stage, { timeout: 45_000 }).toBe("COMPLETE");
  const approvals = await (await page.request.get(`${f.origin}/api/work-items/${item.id}/approvals`)).json() as { id: string }[]; expect(approvals).toHaveLength(1);
  const qa = await (await page.request.get(`${f.origin}/api/work-items/${item.id}/approvals/${approvals[0]!.id}/qa-events`)).json() as { event: { tag: string } }[]; expect(qa.map(entry => entry.event.tag)).toEqual(expect.arrayContaining(["OPENED", "VERIFIED"]));
  const tasks = await (await page.request.get(`${f.origin}/api/work-items/${item.id}/tasks`)).json() as ExecutionTask[]; expect(tasks.map(task => task.state)).toEqual(["CANDIDATE_DONE"]);
}, 120_000);

test("WF-J03 browser Return retains chat and exact documents", async () => {
  const f = await fixture(), { runtime, item, page, origin } = f;
  f.installReply(() => {
    const stage = loadWorkItem(runtime.database, item.id)!.stage as "R1" | "R2", name = stage === "R1" ? "research" : "requirements";
    const path = `docs/order/work-items/${item.id}/${name}.md`, template = stageTemplateForSchema("change-v3", stage)!, lines = template.trimEnd().split("\n");
    const draft = { tag: "ARTIFACT_PROPOSAL_CREATED", role: stage, authorityLayer: null, targetPath: path, baseSha256: sha256Text(template), content: [...lines.map(line => stage === "R2" && line === "|  |  |  |" ? "| Verified output requirement | REFERENCE | FR-01 |" : line), "Reviewed"].join("\n") + "\n", rationale: "Review document", supersedesProposalEventId: null };
    return stage === "R1" ? [draft, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage, outcome: "CONFIRMED" } }, { tag: "AGENT_MESSAGE_FINAL", text: "Research ready", evidence: [] }] : [draft, { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "R2 question" }];
  });
  await page.getByRole("button", { name: "Start Research" }).click();
  await pwExpect.poll(async () => { const runs = await (await page.request.get(`${origin}/api/work-items/${item.id}/runs`)).json() as Run[], r1 = runs.findLast(run => run.stage === "R1"); if (!r1) return false; const events = await (await page.request.get(`${origin}/api/runs/${r1.id}/events`)).json() as { event: { tag: string } }[]; return events.some(entry => entry.event.tag === "AGENT_MESSAGE_FINAL"); }, { timeout: 15_000 }).toBe(true);
  await pwExpect(page.getByText("Working draft")).toBeVisible({ timeout: 15_000 }); await pwExpect(page.getByTestId("stage-decision-accept")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("stage-decision-accept").click(); await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.stage, { timeout: 15_000 }).toBe("R2");
  await pwExpect(page.getByText("R2 question")).toBeVisible({ timeout: 15_000 });
  const refs = await (await page.request.get(`${origin}/api/work-items/${item.id}/artifacts`)).json() as ArtifactRef[];
  const requirements = refs.find(ref => ref.role === "R2" && ref.authorityLayer === null)!;
  expect((await page.request.get(`${origin}/api/artifacts/${requirements.id}/content`)).ok()).toBe(true);
  const runs = await (await page.request.get(`${origin}/api/work-items/${item.id}/runs`)).json() as Run[], r2 = runs.find(run => run.stage === "R2")!;
  await page.getByTestId("stage-decision-return").click(); await page.getByRole("combobox", { name: "Return to" }).click(); await page.getByRole("option", { name: "Research" }).click();
  await page.getByRole("textbox", { name: "Reason for return" }).fill("Research needs revision"); await page.getByTestId("stage-decision-return-confirm").click();
  await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.stage).toBe("R1");
  const afterReturn = await (await page.request.get(`${origin}/api/work-items/${item.id}/lifecycle-artifacts`)).json() as ArtifactRef[], currentResearch = afterReturn.findLast(ref => ref.role === "R1" && ref.authorityLayer === null)!;
  const historical = await page.request.get(`${origin}/api/artifacts/${requirements.id}/content`), current = await page.request.get(`${origin}/api/artifacts/${currentResearch.id}/content`);
  expect(historical.ok()).toBe(true); expect(current.ok()).toBe(true); expect((await (await page.request.get(`${origin}/api/runs/${r2.id}/events`)).json()).length).toBeGreaterThan(1);
  await pwExpect(page.getByRole("button", { name: "Inspect Requirements" })).toBeVisible();
}, 45_000);

test("WORKBENCH-REFRESH preserves selected WorkItem through failed exact polling", async () => {
  const f = await fixture(), heading = f.page.getByTestId("work-item-heading");
  f.installReply(() => [{ tag: "AGENT_MESSAGE_FINAL", text: "Research remains open", evidence: [] }]);
  await f.page.getByRole("button", { name: "Start Research" }).click();
  await pwExpect.poll(async () => {
    const runs = await (await f.page.request.get(`${f.origin}/api/work-items/${f.item.id}/runs`)).json() as Run[];
    return runs.some(run => run.stage === "R1" && run.status === "RUNNING");
  }, { timeout: 15_000 }).toBe(true);
  await pwExpect(heading).toHaveText("Journey");
  const endpoint = `**/api/work-items/${f.item.id}`;
  let failures = 0;
  await f.page.route(endpoint, async (route) => {
    if (route.request().method() === "GET") { failures += 1; await route.abort("failed"); }
    else await route.continue();
  });
  await pwExpect.poll(() => failures, { timeout: 7_000 }).toBeGreaterThan(0);
  await pwExpect(heading).toHaveText("Journey");
  await f.page.unroute(endpoint);
  await f.page.reload();
  await pwExpect(f.page.getByTestId("work-item-heading")).toHaveText("Journey");
}, 30_000);
