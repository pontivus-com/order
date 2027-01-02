import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import { mkdirSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect as pwExpect, type Browser } from "@playwright/test";
import type { ArtifactRef, ExecutionTask, Run, WorkItem } from "../src/core/contracts.ts";
import { startCoordinatorScheduler, stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime, createCoordinatorRuntimeOwner, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { startDaemonServer, type DaemonServer } from "../src/daemon/server.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { initializeSchema, loadWorkItem, loadRunsForWorkItem, loadRunEvents } from "../src/shell/sqlite.ts";
import { mockExternalOpenCodeApi } from "./external-opencode-api.ts";
import { selectedLifecycleRevision } from "../src/shell/lifecycle-revisions.ts";
const fixtures: { root: string; runtime: CoordinatorRuntime; server: DaemonServer; browser: Browser; restore: () => void }[] = [];
afterEach(async () => { for (const f of fixtures.splice(0)) { try { await f.browser.close(); await f.server.stop(); await stopCoordinatorScheduler(f.runtime); } finally { f.restore(); f.runtime.database.close(); rmSync(f.root, { recursive: true, force: true }); } } });
export const journeyRuntime = (root:string, sibling=false) => {
  const project = join(root, "project"), state = join(root, "state"), sdkTmp = join(root, "sdk-tmp");
  for (const dir of [state,sdkTmp,join(project,"docs"),join(project,"scripts")]) mkdirSync(dir,{mode:0o700,recursive:true});
  for (const args of [["init","-q"],["config","user.name","Fixture"],["config","user.email","fixture@example.invalid"]]) if (Bun.spawnSync(["git","-C",project,...args]).exitCode !== 0) throw Error("fixture Git setup failed: "+args[0]);
  writeFileSync(join(project, "docs/criterion.md"), "# UAT criterion\nThe signed output uat-output.txt contains ready.\n");
  writeFileSync(join(project, "docs/functional.md"), "# FR-01\n<!-- order-requirement:FR-01 -->\nThe functional outcome requires a verified ready output.\n");
  writeFileSync(join(project, "scripts/check-output.sh"), '#!/bin/sh\ntest "$(cat uat-output.txt)" = ready\n');
  if (sibling) { writeFileSync(join(project, "uat-output.txt"), "ready\n"); writeFileSync(join(project, "docs/blocked-criterion.md"), "# Blocked criterion\nThe signed output blocked.txt contains ready.\n"); writeFileSync(join(project, "scripts/check-blocked.sh"), '#!/bin/sh\ntest "$(cat blocked.txt)" = ready\n'); }
  writeFileSync(join(project, "pontivus-order.toml"), `version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = ["docs/criterion.md"${sibling ? ', "docs/blocked-criterion.md"' : ""}]\np3 = ["docs/functional.md"]\np4 = []\np5 = []\np6 = []\n[refs]\nFR-01 = "docs/functional.md"\nuat-criterion = "docs/criterion.md"\n${sibling ? 'blocked-criterion = "docs/blocked-criterion.md"\n' : ""}[concerns.uat-concern]\nauthority = ["docs/criterion.md"]\npaths = ["uat-output.txt"]\ngates = ["uat-gate"]\n[verification.uat-gate]\nargv = ["sh", "scripts/check-output.sh"]\ncwd = "."\ntimeoutSeconds = 5\ninheritEnv = []\nmaterialRefs = ["scripts/check-output.sh"]\n${sibling ? '[concerns.blocked-concern]\nauthority = ["docs/blocked-criterion.md"]\npaths = ["blocked.txt"]\ngates = ["blocked-gate"]\n[verification.blocked-gate]\nargv = ["sh", "scripts/check-blocked.sh"]\ncwd = "."\ntimeoutSeconds = 5\ninheritEnv = []\nmaterialRefs = ["scripts/check-blocked.sh"]\n' : ""}`);
  for (const args of [["add","."],["-c","core.hooksPath=/dev/null","commit","-qm","fixture"]]) if (Bun.spawnSync(["git","-C",project,...args]).exitCode !== 0) throw Error("fixture baseline failed");
  const database = new Database(":memory:"); initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: process.env.PONTIVUS_ORDER_OPENCODE_BIN ?? "/home/vagrant/.opencode/bin/opencode" }, writeOrderConfig(state, { version: 5, repositoryRoots: [project], projectReferences: [] })), config = readAgentInstructionsState(state);
  if (writeAgentInstructionsExpected(state, config.sha256, { ...config.configuration, projectSettings: [{ projectId: "fixture", repositoryRoot: project, defaultModel: { providerID: "fixture", id: "old-model" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [] }] }) === null) throw new Error("Project settings CAS failed");
  return {runtime,sdkTmp}; };
export const fixture = async (sibling = false, outcome = sibling ? "Deliver ready output in uat-output.txt and blocked.txt." : "Create uat-output.txt containing ready", schemaId:"change-v3"|"defect-v3"="change-v3") => {
  const root = mkdtempSync(join(tmpdir(), "order-browser-journey-")), {runtime,sdkTmp}=journeyRuntime(root,sibling), database=runtime.database;
  const port = 40000 + Math.floor(Math.random() * 20000), origin = `http://127.0.0.1:${port}`, daemonToken = randomBytes(32).toString("hex");
  const server = startDaemonServer(createCoordinatorRuntimeOwner(runtime), daemonToken, { hostname: "127.0.0.1", port, origin }), browser = await chromium.launch({ headless: true, executablePath: process.env.ORDER_TEST_CHROMIUM ?? chromium.executablePath() });
  fixtures.push({ root, runtime, server, browser, restore: () => {} }); await startCoordinatorScheduler(runtime);
  const context = await browser.newContext(), auth = await context.request.post(`${origin}/api/auth/connect-token`, { headers: { Authorization: `Bearer ${daemonToken}` }, data: {} }); if (!auth.ok()) throw new Error(`browser connect refused ${auth.status()}`);
  const page = await context.newPage(); await page.goto(`${origin}/connect?token=${(await auth.json()).token}`);
  const created = await page.request.post(`${origin}/api/work-items`, { headers: { Origin: origin }, data: { projectId: "fixture", schemaId, title: "Journey", body:{outcome}, concernIds: sibling ? ["uat-concern", "blocked-concern"] : ["uat-concern"] } }); if (!created.ok()) throw new Error(`WorkItem create refused ${created.status()}: ${await created.text()}`);
  const item = loadWorkItem(database,(await created.json() as WorkItem).id); await page.goto(`${origin}/?workItem=${item.id}`);
  return { runtime, item, page, origin, sdkTmp, stop: async () => { await server.stop(); await stopCoordinatorScheduler(runtime); }, installReply: (reply: Parameters<typeof mockExternalOpenCodeApi>[2]) => { fixtures.at(-1)!.restore = mockExternalOpenCodeApi(sdkTmp, () => "old-model", reply); } };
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
  const stage = loadWorkItem(runtime.database,item.id).stage as "R1"|"R2"|"DESIGN"|"PLAN"|"R3", selected=selectedLifecycleRevision(runtime.database,item.id,stage)?.ref;
  const definitions=(tasks ?? [{ id: "uat-task", objective: "Create uat-output.txt containing ready", dependsOn: [], scope: ["uat-output.txt"], exclusions: [], acceptanceRefs: ["uat-criterion"], criterionProofs: [{ acceptanceRef: "uat-criterion", targets: [{ kind: "GATE", id: "uat-gate" }] }], changeSurface: ["uat-output.txt"], gateIds: ["uat-gate"], authorityRefs: ["uat-criterion", "FR-01"], concernIds: ["uat-concern"] }]) as {id:string,acceptanceRefs:string[],dependsOn:string[]}[];
  const subjects=[{kind:"AUTHORITY"},{kind:"SCOPE"},{kind:"PACKAGE"},{kind:"REQUIREMENT",requirementId:"RQ-01"},...definitions.map(t=>({kind:"TASK",taskId:t.id}))];
  const body=stage==="R2"?{requirements:[{id:"RQ-01",statement:"Produce ready",disposition:{kind:"REFERENCE",authorityRef:"FR-01"}}]}:
    stage==="PLAN"?{taskBlock:{version:1,tasks:definitions},coverage:[{kind:"DELEGATED",requirementId:"RQ-01",bindings:definitions.flatMap(t=>t.acceptanceRefs.map(acceptanceRef=>({taskId:t.id,acceptanceRef})))}]}:
    stage==="R3"?{checks:[{subjects,findingIds:[],evidence:"Checked source, task and coverage."}],findings:[]}:{narrative:"Reviewed the ready output."};
  const scopeEvidence = stage==="R1"?undefined:{sourceRevisionId:item.sourceRevisionId,deviations:[]};
  const proposal = {tag:"ARTIFACT_PROPOSAL_CREATED",role:stage,scopeEvidence,authorityLayer:null,expectedBaseRevisionId:selected?.id??null,baseSha256:selected?.sha256??null,content:JSON.stringify({formatVersion:2,authorityRefs:stage==="DESIGN"?["FR-01"]:[],body}),rationale:"Review output",supersedesProposalEventId:null}, final={tag:"AGENT_MESSAGE_FINAL",text:stage+" ready",evidence:[]};
  if(stage!=="R3") return [proposal,{tag:"STAGE_OUTCOME_PROPOSED",completion:{stage,outcome:stage==="R1"?"CONFIRMED":"ACCEPTED"}},final];
  return [{...proposal,assessment:{result:"CLEAR",edits:[]}},final];
};
test("WF-J01 source-backed browser journey reaches verified completion", async () => {
  const f = await fixture(), { runtime, item, page } = f; f.installReply((turn, context) => journeyReply(runtime, item, turn, context));
  await page.getByRole("button", { name: "Start Research" }).click();
  for (const [stage, next] of [["R1", "R2"], ["R2", "DESIGN"], ["DESIGN", "PLAN"], ["PLAN", "R3"], ["R3", "AWAITING_SIGNOFF"]] as const) {
    await pwExpect.poll(async () => { const runs = await (await page.request.get(`${f.origin}/api/work-items/${item.id}/runs`)).json() as Run[]; const current = runs.findLast(run => run.stage === stage);
      if (!current) return false; const events = await (await page.request.get(`${f.origin}/api/runs/${current.id}/events`)).json() as { event: { tag: string } }[]; if (["FAILED","BLOCKED"].includes(current.status)) throw Error(JSON.stringify(events.at(-1)?.event));
      return ["ARTIFACT_PROPOSAL_CREATED", ...(stage === "R3" ? [] : ["STAGE_OUTCOME_PROPOSED"]), "AGENT_MESSAGE_FINAL"].every(tag => events.some(entry => entry.event.tag === tag)); }, { timeout: 15_000 }).toBe(true);
    await pwExpect(stage === "R3" ? page.getByTestId("readiness-findings") : page.getByText("Working draft")).toBeVisible({ timeout: 15_000 }); await pwExpect(page.getByTestId("stage-decision-accept")).toBeVisible({ timeout: 15_000 });
    expect(loadWorkItem(runtime.database, item.id)).toMatchObject({ stage, status: "ACTIVE" });
    await page.getByTestId("stage-decision-accept").click();
    await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.stage, { timeout: 15_000 }).toBe(next);
    await pwExpect.poll(()=>selectedLifecycleRevision(runtime.database,item.id,stage)?.ref.role).toBe(stage); const ref=selectedLifecycleRevision(runtime.database,item.id,stage)!.ref; expect((await page.request.get(f.origin+"/api/artifacts/"+ref.id+"/content")).ok()).toBe(true);
  }
  await pwExpect.poll(async () => { const runs = await (await page.request.get(`${f.origin}/api/work-items/${item.id}/runs`)).json() as Run[]; const r3 = runs.findLast(run => run.stage === "R3");
    if (!r3 || r3.status !== "COMPLETED") return false; const events = await (await page.request.get(`${f.origin}/api/runs/${r3.id}/events`)).json() as { event: { tag: string; disposition?: string } }[]; return events.some(({ event }) => event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && event.disposition === "ADOPTED"); }, { timeout: 10_000 }).toBe(true);
  expect(selectedLifecycleRevision(runtime.database,item.id,"SOURCE")?.ref.id).toBe(item.sourceRevisionId); expect(existsSync(join(item.repositoryRoot,"docs/order/work-items"))).toBe(false);
  const packageResponse = await page.request.get(`${f.origin}/api/work-items/${item.id}/signoff-package`); if (!packageResponse.ok()) throw new Error(`signoff package refused ${packageResponse.status()}: ${await packageResponse.text()}`);
  const { packageHash } = await packageResponse.json() as { packageHash: string }, signoff = await page.request.post(`${f.origin}/api/work-items/${item.id}/signoff`, { headers: { Origin: f.origin }, data: { expectedPackageHash: packageHash, approvedBy: "uat-human" } }); if (!signoff.ok()) throw new Error(`signoff refused ${signoff.status()}: ${await signoff.text()}`);
  await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.stage).toBe("EXECUTION"); await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.stage, { timeout: 45_000 }).toBe("COMPLETE");
  const approvals = await (await page.request.get(`${f.origin}/api/work-items/${item.id}/approvals`)).json() as { id: string }[]; expect(approvals).toHaveLength(1);
  const qa = await (await page.request.get(`${f.origin}/api/work-items/${item.id}/approvals/${approvals[0]!.id}/qa-events`)).json() as { event: { tag: string } }[]; expect(qa.map(entry => entry.event.tag)).toEqual(expect.arrayContaining(["OPENED", "VERIFIED"]));
  const tasks = await (await page.request.get(`${f.origin}/api/work-items/${item.id}/tasks`)).json() as ExecutionTask[]; expect(tasks.map(task => task.state)).toEqual(["CANDIDATE_DONE"]);
  const runs=loadRunsForWorkItem(runtime.database,item.id).filter(r=>r.executionTaskId===tasks[0]!.id); expect(runs.map(r=>r.role)).toEqual(expect.arrayContaining(["BUILDER","REVIEWER"]));
  const events=loadRunEvents(runtime.database,runs.find(r=>r.role==="REVIEWER"&&r.terminalClassification==="CANDIDATE_DONE")!.id); expect(events.flatMap(({event})=>event.tag==="VALIDATION_PASSED"?[event.stage]:[])).toEqual(["V0","V1","V2","V3","V4","V5","V6","V7"]);
}, 120_000);

test("WF-J03 browser Return retains chat and exact documents", async () => {
  const f = await fixture(), { runtime, item, page, origin } = f;
  f.installReply((turn,context) => {
    const messages=journeyReply(runtime,item,turn,context) as unknown[];
    return loadWorkItem(runtime.database,item.id).stage==="R1"?messages:[messages[0],{ tag:"HUMAN_INPUT_REQUESTED", category:"INFORMATION", question:"R2 question" }];
  });
  await page.getByRole("button", { name: "Start Research" }).click();
  await pwExpect.poll(async () => { const runs = await (await page.request.get(`${origin}/api/work-items/${item.id}/runs`)).json() as Run[], r1 = runs.findLast(run => run.stage === "R1"); if (!r1) return false; const events = await (await page.request.get(`${origin}/api/runs/${r1.id}/events`)).json() as { event: { tag: string } }[]; return events.some(entry => entry.event.tag === "AGENT_MESSAGE_FINAL"); }, { timeout: 15_000 }).toBe(true);
  await pwExpect(page.getByText("Working draft")).toBeVisible({ timeout: 15_000 }); await pwExpect(page.getByTestId("stage-decision-accept")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("stage-decision-accept").click(); await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.stage, { timeout: 15_000 }).toBe("R2");
  await pwExpect(page.getByText("R2 question")).toBeVisible({ timeout: 15_000 });
  const refs = await (await page.request.get(`${origin}/api/work-items/${item.id}/artifacts`)).json() as ArtifactRef[];
  const requirements = refs.find(ref => ref.role === "R2")!;
  expect((await page.request.get(`${origin}/api/artifacts/${requirements.id}/content`)).ok()).toBe(true);
  const runs = await (await page.request.get(`${origin}/api/work-items/${item.id}/runs`)).json() as Run[], r2 = runs.find(run => run.stage === "R2")!;
  await page.getByTestId("stage-decision-return").click(); await page.getByRole("combobox", { name: "Return to" }).click(); await page.getByRole("option", { name: "Research" }).click();
  await page.getByRole("textbox", { name: "Reason for return" }).fill("Research needs revision"); await page.getByTestId("stage-decision-return-confirm").click();
  await pwExpect.poll(() => loadWorkItem(runtime.database, item.id)?.stage).toBe("R1");
  const afterReturn = await (await page.request.get(`${origin}/api/work-items/${item.id}/lifecycle-artifacts`)).json() as ArtifactRef[], currentResearch = afterReturn.findLast(ref => ref.role === "R1")!;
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

test("WORKBENCH-STRUCTURED saves a typed disposition without changing its statement", async () => {
  const f=await fixture(), {page,item,runtime}=f, current=()=>selectedLifecycleRevision(runtime.database,item.id,"R2");
  f.installReply((turn,context)=>loadWorkItem(runtime.database,item.id).stage==="DESIGN"?[{tag:"AGENT_MESSAGE_FINAL",text:"Review design",evidence:[]}]:journeyReply(runtime,item,turn,context));
  await page.getByRole("button",{name:"Start Research"}).click();
  for(const stage of ["R2","DESIGN"]){await page.getByTestId("stage-decision-accept").click({timeout:15000}); await pwExpect.poll(()=>loadWorkItem(runtime.database,item.id).stage,{timeout:15000}).toBe(stage);}
  await pwExpect(page.getByText("Review design",{exact:true}).first()).toBeVisible({timeout:15000}); const before=current()!.ref; await page.getByRole("button",{name:"Inspect Requirements"}).click({timeout:10000});
  await pwExpect(page.getByTestId("markdown-preview")).toContainText("Produce ready"); await page.getByRole("button",{name:"Change requirement",exact:true}).click(); await page.getByText("Change the project requirement",{exact:true}).click(); await page.getByRole("button",{name:"Apply",exact:true}).click();
  const [saved]=await Promise.all([page.waitForResponse(r=>r.request().method()==="PUT"&&r.url().endsWith("/content"),{timeout:15000}),page.getByRole("button",{name:"Save",exact:true}).click({timeout:10000})]); expect(saved.ok(),await saved.text()).toBe(true); expect(current()!.ref.id).not.toBe(before.id);
  const read=async(id:string)=>(await (await page.request.get(f.origin+"/api/artifacts/"+id+"/content")).json()).body.requirements;
  for(const [id,kind] of [[before.id,"REFERENCE"],[current()!.ref.id,"DELTA"]] as const) expect(await read(id)).toEqual([{id:"RQ-01",statement:"Produce ready",disposition:{kind,authorityRef:"FR-01"}}]);
}, 60000);
