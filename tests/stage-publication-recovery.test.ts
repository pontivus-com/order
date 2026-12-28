import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { selectProjectEffectiveMethod } from "../src/core/agent-instructions.ts";
import { requireDurableCoordinatorOwnership } from "../src/daemon/approval-authority.ts";
import { beginStageSave } from "../src/daemon/stage-save.ts";
import { adoptArtifactProposal } from "../src/daemon/proposal-publication.ts";
import { ArtifactRefSchema, RunEventSchema, RunSchema, WorkItemSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { renderWorkItemSourceMarkdown, stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { reconcileStageSave, recoverInterruptedRuns, stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { repairFixture } from "./stage-readiness-repair.test.ts";
import { submitReadinessRepair } from "../src/daemon/stage-settlement.ts";
import { recordInstructionBinding, toProjectMethod } from "../src/daemon/instruction-binding.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { startStageRun, recoverStageContinuation, submitRunInput, submitStageDecision } from "../src/daemon/stage.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256, sha256Text, statePaths } from "../src/shell/runtime.ts";
import { openOrderDatabase, closeOrderDatabase, initializeSchema, loadArtifact, loadArtifactDependencyEdgesForOwners, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions, storeArtifact, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";
const workId = "work_00000000-0000-4000-8000-000000000001", runId = "run_00000000-0000-4000-8000-000000000001";
const time = "2026-12-16T00:00:00.000Z", hash = `sha256:${"0".repeat(64)}`;
const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
let restoreFetch = () => {};
afterEach(async () => {
  try {
    for (const { root, runtime } of fixtures.splice(0)) {
      try { await stopCoordinatorScheduler(runtime); }
      finally { runtime.database.close(); rmSync(root, { recursive: true, force: true }); }
    }
  } finally { restoreFetch(); }
});
const externalFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input)), method = input instanceof Request ? input.method : (init?.method ?? "GET");
  if (method !== "GET") throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  switch (url.pathname) {
    case "/api/info": return Response.json({ version: "2.4.4", pid: 1, urls: [], paths: { tmp: tmpdir() } });
    case "/api/integration": return Response.json({ data: [{ id: "opencode", name: "OpenCode" }] });
    case "/api/integration/opencode": return Response.json({ data: { id: "opencode", name: "OpenCode", methods: [], connections: [{ type: "credential", id: "fixture-account", label: "Fixture", method: "oauth" }] } });
    case "/api/plugin": return Response.json({ data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
    case "/api/model": return Response.json({ data: [{ id: "fixture", modelID: "fixture", providerID: "fixture", name: "Fixture", capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 }, cost: [], status: "active", enabled: true, limit: { context: 1024, output: 128 } }] });
    default: throw new Error(`Unexpected external request: ${method} ${url.pathname}`);
  }
};
const record = (runtime: CoordinatorRuntime, event: RunEventPayload) => {
  const value = RunEventSchema.parse({ id: `event_${randomUUID()}`, runId, sequence: loadRunEvents(runtime.database, runId).length + 1, occurredAt: time, event });
  storeRunEvent(runtime.database, value); return value;
};
const fixture = (phase: "BEFORE_INTENT" | "INTENT_POSTIMAGE" | "ADOPTED") => {
  const root = mkdtempSync(join(tmpdir(), "order-accepted-hold-")), repositoryRoot = join(root, "project"), state = join(root, "state");
  mkdirSync(state, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", repositoryRoot]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(repositoryRoot, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "add", "pontivus-order.toml"]).exitCode !== 0) throw new Error("fixture manifest staging failed");
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", repositoryRoot, "rev-parse", "HEAD"]).stdout.toString().trim();
  const database = new Database(":memory:"); initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, writeOrderConfig(state, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] })); fixtures.push({ root, runtime });
  const shipped = readAgentInstructionsState(state), instructions = writeAgentInstructionsExpected(state, shipped.sha256, { ...shipped.configuration, projectSettings: [{ projectId: "fixture", repositoryRoot, defaultModel: { providerID: "fixture", id: "fixture" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [] }] });
  if (instructions === null) throw new Error("fixture instruction CAS failed");
  const markdown = renderWorkItemSourceMarkdown({ formatVersion: 1, id: workId, projectId: "fixture", concernIds: [], schemaId: "change-v2" }, "Accepted research");
  const sourcePath = `docs/order/work-items/${workId}/work-request.md`, source = join(repositoryRoot, sourcePath); mkdirSync(dirname(source), { recursive: true }); writeFileSync(source, markdown);
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot, title: "Accepted research", origin: "CREATED", schemaId: "change-v2", sourcePath, sourceSha256: sha256Text(markdown), derivedFromWorkItemId: null, stage: "R1", status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: time });
  const run = RunSchema.parse({ id: runId, workItemId: workId, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "RUNNING", attempt: 1, baselineCommit, contextHash: hash, providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: null }); storeWorkItem(database, item); storeRun(database, run);
  const startedId = `event_${randomUUID()}`; storeRunEvent(database, RunEventSchema.parse({ id: startedId, runId, sequence: 1, occurredAt: time, event: { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: startedId, initialEntry: true } }));
  const selected = selectProjectEffectiveMethod({ config: instructions.configuration, kind: "CHANGE", stage: "R1", role: "STAGE", qa: false, projectId: "fixture", repositoryRoot, concernIds: [], sha256Text });
  recordInstructionBinding(runtime, run, { workItemId: workId, approvalId: null, executionTaskId: null, baselineCommit, configurationSha256: instructions.sha256, projectId: "fixture", repositoryRoot, origin: "NEW_STAGE", methods: [toProjectMethod(selected.method, item, [])] });
  const targetPath = `docs/order/work-items/${workId}/research.md`;
  const lines = stageTemplateForSchema("change-v2", "R1")!.trimEnd().split("\n");
  const proposal = record(runtime, { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath, baseSha256: null, unifiedDiff: `--- /dev/null\n+++ b/${targetPath}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join("\n")}\n`, rationale: "Review Research", supersedesProposalEventId: null });
  const outcome = record(runtime, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } }); record(runtime, { tag: "AGENT_MESSAGE_FINAL", text: "Review the proposed Research document.", evidence: [] });
  const decision = record(runtime, { tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: { tag: "PROPOSAL", proposalEventId: proposal.id } } });
  const postimage = `${lines.join("\n")}\n`, target = join(repositoryRoot, targetPath);
  if (phase !== "BEFORE_INTENT") {
    record(runtime, { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: proposal.id, baseGitMode: null, postimageSha256: sha256Text(postimage), stageDecisionEventId: decision.id });
    writeFileSync(target, postimage);
    if (phase === "ADOPTED") {
      const artifact = ArtifactRefSchema.parse({ id: "artifact_00000000-0000-4000-8000-000000000001", workItemId: workId, repositoryPath: targetPath, role: "R1", authorityLayer: null, sha256: sha256Text(postimage), gitCommit: null }); storeArtifact(database, artifact);
      record(runtime, { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: proposal.id, disposition: "ADOPTED", adoptedArtifactRefId: artifact.id });
    }
  }
  const network = spyOn(globalThis, "fetch").mockImplementation(Object.assign(externalFetch, { preconnect: () => { throw new Error("Unexpected external preconnect"); } })); restoreFetch = () => network.mockRestore();
  return { runtime, item, run, decision, postimage, target };
};
test("LC-R03 restart settles publication before conformance and entry", async () => {
  for (const phase of ["BEFORE_INTENT", "INTENT_POSTIMAGE", "ADOPTED"] as const) {
    const f = fixture(phase), database = f.runtime.database, before = loadRunEvents(database, runId);
    await recoverInterruptedRuns(f.runtime);
    const successor = await recoverStageContinuation(f.runtime, workId);
    expect(successor).toMatchObject({ workItemId: workId, stage: "R1", status: "RUNNING", attempt: 2 });
    const after = loadRunEvents(database, runId);
    expect(after.slice(0, before.length)).toEqual([...before]);
    expect(after.filter(({ event }) => event.tag === "STAGE_DECISION_RECORDED")).toEqual([f.decision]);
    expect(after.filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED")).toHaveLength(1);
    expect(after.filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED")).toHaveLength(1);
    expect(readFileSync(f.target, "utf8")).toBe(f.postimage);
    expect(loadRunsForWorkItem(database, workId)).toHaveLength(2);
    expect(loadRunEvents(database, successor!.id).find(({ event }) => event.tag === "STAGE_STARTED")?.event).toMatchObject({ continuedFromRunId: runId, acceptedDecisionEventId: f.decision.id, initialEntry: false });
    expect(loadWorkItem(database, workId)).toEqual(f.item);
    expect(await recoverStageContinuation(f.runtime, workId)).toBeNull();
    expect(loadRunEvents(database, runId)).toEqual(after);
    await stopCoordinatorScheduler(f.runtime);
  }
}, 30_000);
test("R3-RP-SETTLEMENT", async () => {
  const f=await repairFixture(false,"DESIGN"), {runtime,item}=f, db=runtime.database, id=item.id;
  await submitRunInput(runtime,f.run.id,"Correct",f.finding.id); await runtime.stageTurnTasks.get(f.run.id); while(runtime.operatorMutations.has(id)) await Bun.sleep(1);
  const {event:design}=await submitReadinessRepair(runtime,id,f.commandFor()); if(design.tag!=="READINESS_REPAIR_RECORDED") throw Error("missing DESIGN repair");
  const exact=loadArtifact(db,design.artifactRefId); storeArtifact(db,{...exact,id:"artifact_00000000-0000-4000-8000-000000000001"}); f.replies.role="PLAN";
  const run=await startStageRun(runtime,id,{mode:"INTERACTIVE",expectedTerminalRunId:f.run.id}), events=()=>loadRunEvents(db,run.id); await runtime.stageTurnTasks.get(run.id); while(runtime.operatorMutations.has(id)) await Bun.sleep(1);
  const finding=events().find(e=>e.event.tag==="STAGE_OUTCOME_PROPOSED")!, outcome=finding.event; if(outcome.tag!=="STAGE_OUTCOME_PROPOSED"||outcome.completion.stage!=="R3"||!outcome.completion.returnTarget) throw Error("missing PLAN finding");
  const target=outcome.completion.returnTarget, path=join(item.repositoryRoot,target.repositoryPath), markdown=readFileSync(path,"utf8")+"\nCorrected wording.\n";
  await submitRunInput(runtime,run.id,"Correct",finding.id); await runtime.stageTurnTasks.get(run.id); while(runtime.operatorMutations.has(id)) await Bun.sleep(1);
  const command=f.commandFor({run,events,target,markdown}), receipt=await submitReadinessRepair(runtime,id,command), {event}=receipt; if(event.tag!=="READINESS_REPAIR_RECORDED") throw Error("missing PLAN repair");
  const evidence = `readiness-repair/${command.proposalEventId}/${event.consentEventId}.md`, hash = sha256Text(markdown);
  expect(readFileSync(path,"utf8")).toBe(markdown); expect(readFileSync(join(runtime.stateRoot,"evidence",run.id,evidence),"utf8")).toBe(markdown);
  expect(events().at(-2)?.event).toMatchObject({tag:"ARTIFACT_PROPOSAL_DISPOSITIONED", disposition:"ADOPTED",adoptedArtifactRefId:event.artifactRefId});
  expect(events().at(-1)?.event).toMatchObject({tag:"CONFORMANCE_PASSED",stage:"PLAN",repairReceiptEventId:receipt.id,outputArtifactRefIds:[event.artifactRefId],evidence:[{relativePath:evidence,sha256:hash,mediaType:"text/markdown; charset=utf-8"}]});
  const refs = loadArtifactDependencyEdgesForOwners(db,[event.artifactRefId]).map(([,id])=>loadArtifact(db,id));
  expect(refs.filter(ref=>ref.role==="DESIGN")).toEqual([exact]); const retained=refs.filter(ref=>ref.orderSource); expect(retained.length).toBeGreaterThan(0); for(const ref of retained) expect(sha256(readFileSync(join(runtime.stateRoot,"authority","sha256",ref.sha256.slice(7))))).toBe(ref.sha256);
  expect(refs.some(ref=>ref.repositoryPath==="scripts/check-output.sh")).toBe(true); expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  expect(loadRun(db,run.id).status).toBe("CANCELLED"); expect(loadWorkItem(db,item.id)).toMatchObject({stage:"R3",status:"ACTIVE"});
}, 30_000);
test("R3-RP-RECOVERY", async () => {
  const f=await repairFixture(), {runtime:seed,item,run}=f, {stateRoot,environment,config}=seed, root=item.repositoryRoot, id=item.id;
  await submitRunInput(seed,run.id,"Correct",f.finding.id); await seed.stageTurnTasks.get(run.id); while(seed.operatorMutations.has(id)) await Bun.sleep(1); await stopCoordinatorScheduler(seed);
  seed.database.query("VACUUM INTO ?1").run(statePaths(stateRoot).database); let db=openOrderDatabase(stateRoot), runtime=createCoordinatorRuntime(db,stateRoot,environment,config); const events=()=>loadRunEvents(db,run.id);
  try { const c=f.commandFor(), path=join(root,c.target.repositoryPath); await expect(submitReadinessRepair(runtime,id,{...c,expectedDecisionSequence:0})).rejects.toThrow();
  const interrupt="CREATE TEMP TRIGGER interrupt BEFORE INSERT ON workItemDecisions BEGIN SELECT RAISE(ABORT,'lost settlement'); END"; db.exec(interrupt); await expect(submitReadinessRepair(runtime,id,c)).rejects.toThrow("lost settlement");
  const pair=events().slice(c.expectedRunEventSequence), evidence=join(stateRoot,"evidence",run.id,"readiness-repair",c.proposalEventId,pair[0]!.id+".md"); expect(pair.map(e=>e.event.tag)).toEqual(["HUMAN_INPUT_RECEIVED","ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"]);
  writeFileSync(path,f.original); await recoverInterruptedRuns(runtime); expect(readFileSync(path,"utf8")).toBe(f.original);
  rmSync(evidence); await recoverInterruptedRuns(runtime); expect(readFileSync(path,"utf8")).toBe(f.markdown); db.exec("DROP TRIGGER interrupt");
  for(const file of [item.sourcePath,"scripts/check-output.sh"]){const p=join(root,file), before=readFileSync(p);writeFileSync(p,"drift");await recoverInterruptedRuns(runtime);expect(events().slice(-2)).toEqual(pair);writeFileSync(p,before);}
  rmSync(evidence); chmodSync(path,0o755); await recoverInterruptedRuns(runtime); expect(events().slice(-2)).toEqual(pair); chmodSync(path,0o644);
  const inode=statSync(path).ino; db.exec(interrupt); await recoverInterruptedRuns(runtime); const retained=statSync(evidence); await stopCoordinatorScheduler(runtime); await closeOrderDatabase(stateRoot,db);
  db=openOrderDatabase(stateRoot); runtime=createCoordinatorRuntime(db,stateRoot,environment,config); requireDurableCoordinatorOwnership(runtime); expect(events().slice(-2)).toEqual(pair);
  await recoverInterruptedRuns(runtime); expect(statSync(path).ino).toBe(inode); expect(statSync(evidence).ino).toBe(retained.ino); expect(statSync(evidence).mtimeMs).toBe(retained.mtimeMs);
  const receipt=loadWorkItemDecisions(db,id).at(-1)!, settled=events(); if(receipt.event.tag!=="READINESS_REPAIR_RECORDED") throw Error("repair missing");
  expect(settled.slice(c.expectedRunEventSequence+2).map(e=>e.event.tag)).toEqual(["ARTIFACT_PROPOSAL_DISPOSITIONED","CONFORMANCE_PASSED"]); await recoverInterruptedRuns(runtime);
  expect(receipt.event).toMatchObject({justification:"  Preserve café\n  and its spacing.  \n",consentEventId:pair[0]!.id}); expect(await submitReadinessRepair(runtime,id,c)).toEqual(receipt);
  await expect(submitReadinessRepair(runtime,id,{...c,justification:"changed"})).rejects.toThrow(); expect(events()).toEqual(settled); expect(loadWorkItemDecisions(db,id)).toHaveLength(c.expectedDecisionSequence+1);
  const saved=f.markdown+"\nEdited.\n", pending=await beginStageSave(runtime,loadWorkItem(db,id),{tag:"ARTIFACT",artifactRefId:receipt.event.artifactRefId},sha256Text(f.markdown),sha256Text(saved));
  writeFileSync(path,saved); await reconcileStageSave(runtime,id,pending!.id); expect(events().at(-1)?.event).toEqual({tag:"STAGE_SAVE_COMPLETED",requestEventId:pending!.id});
  const targetPath="docs/criterion.md", base=readFileSync(join(root,targetPath),"utf8"), content=base+"\nRevised criterion.\n"; f.replies.override=()=>[{tag:"ARTIFACT_PROPOSAL_CREATED",role:"GOVERNANCE",authorityLayer:"P2",targetPath,baseSha256:sha256Text(base),content,rationale:"Clarify",supersedesProposalEventId:null},{tag:"AGENT_MESSAGE_FINAL",text:"Review",evidence:[]}];
  await submitStageDecision(runtime,id,{expectedStage:"R3",expectedApprovalId:null,expectedDecisionSequence:receipt.sequence,expectedSourceSha256:item.sourceSha256,expectedRunId:null,expectedRunEventSequence:0,decision:{tag:"RETURN",returnTo:"R2",reason:"Refine criterion"}});
  const r2=loadRunsForWorkItem(db,id).findLast(r=>r.stage==="R2")!; await runtime.stageTurnTasks.get(r2.id); while(runtime.operatorMutations.has(id)) await Bun.sleep(1); await adoptArtifactProposal(runtime,loadRunEvents(db,r2.id).find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!.id); expect(readFileSync(join(root,targetPath),"utf8")).toBe(content);
  } finally { await stopCoordinatorScheduler(runtime); await closeOrderDatabase(stateRoot,db); }
}, 30_000);
