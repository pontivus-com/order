import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProviderProposal } from "../src/core/contracts.ts";
import { readArtifactContent } from "../src/daemon/artifact-commands.ts";
import { stopCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { readInstructionBindingRoot } from "../src/daemon/instruction-binding.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { startStageRun, submitRunInput, submitStageDecision } from "../src/daemon/stage.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { initializeSchema, loadRun, loadRunEvents, loadRunsForWorkItem, loadWorkItem, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { mockExternalOpenCodeApi } from "./external-opencode-api.ts";

const fixtures: { root: string; runtime: CoordinatorRuntime; restore: () => void }[] = [];
afterEach(async () => { for (const { root, runtime, restore } of fixtures.splice(0)) { try { await stopCoordinatorScheduler(runtime); } finally { restore(); runtime.database.close(); rmSync(root, { recursive: true, force: true }); } } });
const fixture = async (reply:(turn:number,runtime:CoordinatorRuntime,item:Awaited<ReturnType<typeof createWorkItemFromSource>>)=>unknown, model:()=>string) => {
  const root = mkdtempSync(join(tmpdir(), "order-requirements-retry-")), project = join(root, "project"), state = join(root, "state"), sdkTmp = join(root, "sdk-tmp");
  mkdirSync(state, { mode: 0o700 }); mkdirSync(sdkTmp, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(project, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  if (Bun.spawnSync(["git", "-C", project, "add", "."]).exitCode !== 0) throw new Error("fixture staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const database = new Database(":memory:"); initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, state, { PATH: process.env.PATH, PONTIVUS_ORDER_OPENCODE_BIN: "/home/vagrant/.opencode/bin/opencode" }, writeOrderConfig(state, { version: 5, repositoryRoots: [project], projectReferences: [] }));
  const instructions = readAgentInstructionsState(state);
  if (writeAgentInstructionsExpected(state, instructions.sha256, { ...instructions.configuration, projectSettings: [{ projectId: "fixture", repositoryRoot: project, defaultModel: { providerID: "fixture", id: "old-model" }, assignmentOverrides: [], assignmentModels: [], promptOverrides: [], skillOverrides: [] }] }) === null) throw new Error("Project settings CAS failed");
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v3", title: "Requirements retry", body:{outcome:"Review requirements"}, concernIds: [] });
  fixtures.push({ root, runtime, restore: mockExternalOpenCodeApi(sdkTmp,model,turn=>reply(turn,runtime,item)) }); return { state, runtime, item };
};
const until = async (ready: () => boolean) => { const deadline = Date.now() + 5_000; while (!ready() && Date.now() < deadline) await Bun.sleep(5); if (!ready()) throw new Error("boundary result did not arrive"); };

test("WF-J02 Requirements draft retry uses the current head and binding", async () => {
  let model="old-model", first="", second=""; const f=await fixture((turn,runtime,item)=>{
    const stage = loadWorkItem(runtime.database, item.id).stage as "R1" | "R2";
    const body=stage==="R1"?{narrative:"Reviewed"}:{requirements:[{id:"RQ-1",statement:"Review requirements",disposition:{kind:"LOCAL"}}],narrative:"Draft "+model+" "+turn};
    const draft:ProviderProposal={tag:"ARTIFACT_PROPOSAL_CREATED",role:stage,authorityLayer:null,baseSha256:null,expectedBaseRevisionId:null,scopeEvidence:stage==="R2"?{sourceRevisionId:item.sourceRevisionId,deviations:[]}:undefined,
      content:JSON.stringify({formatVersion:2,authorityRefs:[],body}),rationale:"Review document",supersedesProposalEventId:stage==="R1"||turn===1&&model==="old-model"?null:model==="new-model"?second:first};
    return stage === "R1" ? [draft, { tag: "AGENT_MESSAGE_FINAL", text: "Research ready", evidence: [] }] : [draft, { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Refine requirements?" }];
  },()=>model), {runtime,item}=f;
  await submitStageDecision(runtime, item.id, { expectedStage: "IDEA", expectedApprovalId: null, expectedDecisionSequence: 0, expectedSourceRevisionId: item.sourceRevisionId, expectedRunId: null, expectedRunEventSequence: 0, decision: { tag: "START_RESEARCH" } });
  const r1=loadRunsForWorkItem(runtime.database,item.id).at(-1)!; await runtime.stageTurnTasks.get(r1.id); const proposal=loadRunEvents(runtime.database,r1.id).find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!;
  await submitStageDecision(runtime, item.id, { expectedStage: "R1", expectedApprovalId: null, expectedDecisionSequence: loadWorkItemDecisions(runtime.database, item.id).length, expectedSourceRevisionId: item.sourceRevisionId, expectedRunId: r1.id, expectedRunEventSequence: loadRunEvents(runtime.database, r1.id).length, decision: { tag: "ACCEPT", completion: { stage: "R1", outcome: "CONFIRMED" }, target: { tag: "PROPOSAL", proposalEventId: proposal.id } } });
  expect(loadWorkItem(runtime.database, item.id)).toMatchObject({ stage: "R2", status: "ACTIVE" }); await until(() => loadRunsForWorkItem(runtime.database, item.id).length > 1);
  const r2 = loadRunsForWorkItem(runtime.database, item.id).at(-1)!; await runtime.stageTurnTasks.get(r2.id);
  const {event,id}=loadRunEvents(runtime.database,r2.id).find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")!; first=id;
  if(event.tag!=="ARTIFACT_PROPOSAL_CREATED"||event.target.kind!=="LIFECYCLE") throw Error("SQLite draft missing");
  expect(JSON.parse(new TextDecoder().decode(await readArtifactContent(runtime,event.target.candidateRevisionId))).body.narrative).toBe("Draft old-model 1");
  await submitRunInput(runtime, r2.id, "Revise requirements", loadRunEvents(runtime.database, r2.id).findLast(({ event }) => event.tag === "HUMAN_INPUT_REQUESTED")!.id);
  await runtime.stageTurnTasks.get(r2.id); const revised=loadRunEvents(runtime.database,r2.id).filter(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED")[1]!; second=revised.id; expect(revised.event).toMatchObject({supersedesProposalEventId:first});
  await submitRunInput(runtime, r2.id, "Revise once more", loadRunEvents(runtime.database, r2.id).findLast(({ event }) => event.tag === "HUMAN_INPUT_REQUESTED")!.id);
  await until(() => loadRun(runtime.database, r2.id).status === "FAILED"); expect(loadRunEvents(runtime.database, r2.id).filter(({ event }) => event.tag === "ARTIFACT_PROPOSAL_CREATED")).toHaveLength(2); expect(loadRunEvents(runtime.database, r2.id).filter(({ event }) => event.tag === "HUMAN_INPUT_REQUESTED")).toHaveLength(2);
  model = "new-model"; const state = readAgentInstructionsState(f.state); if (writeAgentInstructionsExpected(f.state, state.sha256, { ...state.configuration, projectSettings: [{ ...state.configuration.projectSettings[0]!, defaultModel: { providerID: "fixture", id: model } }] }) === null) throw new Error("model CAS failed");
  const recovered = await startStageRun(runtime, item.id, { mode: "INTERACTIVE", continueFromRunId: r2.id, expectedAdoptedArtifactRefId: null }); await until(() => loadRunEvents(runtime.database, recovered.id).some(({ event }) => event.tag === "ARTIFACT_PROPOSAL_CREATED"));
  expect(loadRunEvents(runtime.database, recovered.id).find(({ event }) => event.tag === "ARTIFACT_PROPOSAL_CREATED")?.event).toMatchObject({ supersedesProposalEventId: second }); expect(readInstructionBindingRoot(runtime, recovered, null).methods[0]?.model).toEqual({ providerID: "fixture", id: model });
  expect(loadWorkItem(runtime.database, item.id)).toMatchObject({ stage: "R2", status: "ACTIVE" });
}, 45_000);
