import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { durableDecisionCompletionIsAdmitted } from "../src/core/stage-admission.ts";
import type { RunEvent } from "../src/core/contracts.ts";

import {
  bunEval,
  createFakeOpenCode,
  createFakeOpenCodeWithOutputs,
  createRepository,
  fixtureManifest,
  fixturePlan,
  fixtureTask,
  currentV2PlanTemplate,
  multiTaskPlan,
  providerEnvironment,
  runGit,
  seedSignoffScript,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";

const addStageCompletionRationale = (binary: string): string => {
  let source = readFileSync(binary, "utf8");
  const patches = [
    [
      `? '[{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]'`,
      `? '[{"tag":"AGENT_MESSAGE_FINAL","text":"durable decision completed","evidence":[]},{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]'`,
    ],
    [
      `output = '[{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]';`,
      `output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"stage completion prepared","evidence":[]},{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]';`,
    ],
    [
      `output = JSON.stringify([{
          tag: "STAGE_COMPLETED",`,
      `output = JSON.stringify([{
          tag: "AGENT_MESSAGE_FINAL",
          text: "stage completion prepared",
          evidence: [],
        }, {
          tag: "STAGE_COMPLETED",`,
    ],
    [
      `if (request.method === "GET" && url.pathname === "/api/skill") {`,
      `if (request.method === "GET" && url.pathname === "/api/plugin") {
      return json({ location: { directory: process.cwd() }, data: [{
        id: "fixture",
        source: { type: "builtin" },
        features: {},
        state: { status: "active" },
      }] });
    }
    if (request.method === "GET" && url.pathname === "/api/skill") {`,
    ],
  ] as const;
  let applied = 0;
  for (const [from, to] of patches) {
    if (!source.includes(from)) continue;
    source = source.replace(from, to);
    applied += 1;
  }
  if (applied === 0)
    throw new Error("stage completion rationale fixture patch did not apply");
  writeFileSync(binary, source);
  return binary;
};

registerDaemonCleanup();

describe("daemon control plane", () => {
  it("U2-P08-RETAINED-BINDING", () => {
    const repository = createRepository();
    const state = tempDir("order-retained-provider-custody-");
    const output = bunEval(`var instructionBinding = instructionBinding ?? await import("./src/daemon/instruction-binding.ts");
var providerInvocation = providerInvocation ?? await import("./src/daemon/provider-invocation.ts");
var opencodeTurn = opencodeTurn ?? await import("./src/shell/opencode-turn.ts");
var runEvidence = runEvidence ?? await import("./src/daemon/run-evidence.ts");
var coreContracts = coreContracts ?? await import("./src/core/contracts.ts");

      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runs = await import("./src/daemon/run.ts");
      const repo = await import("./src/shell/repository.ts");
      const shell = await import("./src/shell/runtime.ts");
      const contracts = await import("./src/core/contracts.ts");
      const opencode = await import("./src/shell/opencode.ts");
      const root = ${JSON.stringify(repository)};
      const stateRoot = ${JSON.stringify(state)};
      const model = { providerID: "opencode", id: "glm-5.3-flash-free" };
      const database = sql.openOrderDatabase(stateRoot);
      const runtime = rt.createCoordinatorRuntime(database,stateRoot,process.env,{
        version:4, model, repositoryRoots:[root], referenceRoots:[],
      });
      try {
        const workItem = await coord.createWorkItem(runtime,{
          projectId:"fixture", schemaId:"change-v1", title:"Retained evidence custody", concernIds:["shell"],
        });
        sql.promoteIdeaToR1(database,workItem.id);
        const run = runs.insertRun(runtime,{
          id:shell.newRunId(), workItemId:workItem.id, executionTaskId:null, stage:"R1",
          mode:"INTERACTIVE", role:"STAGE", triggerEventId:null, status:"RUNNING", attempt:1,
          baselineCommit:await repo.resolveHeadCommit(root), contextHash:"sha256:"+"a".repeat(64),
          providerSessionId:null, terminalClassification:null, startedAt:shell.nowIsoDateTime(), endedAt:null,
        });
        const started = runs.appendRunEvent(runtime,run.id,{
          tag:"STAGE_STARTED", stage:"R1", mode:"INTERACTIVE", contextHash:run.contextHash,
        });
        const markdown = "# Fixture instruction\\n";
        const binding = instructionBinding.recordInstructionBinding(runtime,run,{
          workItemId:workItem.id, approvalId:null, executionTaskId:null, baselineCommit:run.baselineCommit,
          configurationSha256:shell.sha256Text(markdown), origin:"NEW_STAGE",
          legacyPredecessorRunId:null, legacyTriggerEventId:null,
          methods:[{kind:"CHANGE",stage:"R1",role:"STAGE",qa:false,model,modelOrigin:"ASSIGNMENT",
            prompt:{id:"fixture",sha256:shell.sha256Text(markdown),markdown},skills:[]}],
        });
        const selected = {model,origin:"ASSIGNMENT"};
        const owner = {ref:binding,rootRunId:run.id};
        const refused = async action => { try { await action(); return false; } catch { return true; } };
        const noSession = await refused(()=>providerInvocation.createInvocationEvidenceSink(runtime,run,null,started.id,owner,selected));
        runs.updateRun(runtime,run.id,{providerSessionId:"ses_fixture"});
        const capture = providerInvocation.createInvocationEvidenceSink(runtime,run,null,started.id,owner,selected);
        const promptId = opencodeTurn.openCodePromptId(run,started.id);
        const productivePrompt = "Exact productive request";
        const productiveText = opencodeTurn.productiveRequestText("STAGE", productivePrompt);
        const projection = opencodeTurn.providerOutputProjectionForRole("STAGE", {});
        const repairText = opencodeTurn.formatRepairPrompt("STAGE");
        const event = {phase:"PREPARED",promptId,kind:"PRODUCTIVE",providerSessionId:"ses_fixture",
          text:productiveText,model,modelOrigin:"ASSIGNMENT",admittedModel:model};
        const before = runs.listRunEvents(runtime,run.id).length;
        const mismatchRejected = await refused(()=>capture({...event,admittedModel:{...model,id:"wrong-model"}}));
        const wrongSession = await refused(()=>capture({...event,providerSessionId:"foreign"}));
        const wrongPrompt = await refused(()=>capture({...event,promptId:"foreign"}));
        const prematureRepair = await refused(()=>capture({...event,kind:"FORMAT_REPAIR",promptId:opencodeTurn.formatRepairPromptId(promptId)}));
        const wrongApproval = await refused(()=>providerInvocation.createInvocationEvidenceSink(runtime,run,"approval_11111111-1111-4111-8111-111111111111",started.id,owner,selected));
        const wrongBinding = await refused(()=>providerInvocation.createInvocationEvidenceSink(runtime,run,null,started.id,{...owner,ref:{...binding,sha256:"sha256:"+"f".repeat(64)}},selected));
        const unchanged = runs.listRunEvents(runtime,run.id).length === before;
        await capture(event);
        await capture({phase:"CONFIRMED",promptId:event.promptId,model,modelOrigin:"ASSIGNMENT"});
        const repairId = opencodeTurn.formatRepairPromptId(promptId);
        await capture({...event,kind:"FORMAT_REPAIR",promptId:repairId,text:repairText});
        const unconfirmedRepair = await refused(()=>providerInvocation.readConfirmedProviderTurnEvidence(
          runtime,run,null,started.id,owner,selected,productivePrompt,projection));
        await capture({phase:"CONFIRMED",promptId:repairId,model,modelOrigin:"ASSIGNMENT"});
        runEvidence.recordProviderDiagnostics(runtime,run.id,{
          providerId:model.providerID,modelId:model.id,providerSessionId:"ses_fixture",promptId,
          startedAt:shell.nowIsoDateTime(),endedAt:shell.nowIsoDateTime(),
          outcome:"SUCCEEDED",failurePhase:null,exceptionMessage:null,
          formatRepairAttempted:true,formatRepairSucceeded:true,
        },null);
        const confirmedRefs = providerInvocation.readConfirmedProviderTurnEvidence(
          runtime,run,null,started.id,owner,selected,productivePrompt,projection);
        const wrongRequestRejected = await refused(()=>providerInvocation.readConfirmedProviderTurnEvidence(
          runtime,run,null,started.id,owner,selected,"Foreign request",projection));
        const wrongTriggerRejected = await refused(()=>providerInvocation.readConfirmedProviderTurnEvidence(
          runtime,run,null,runs.listRunEvents(runtime,run.id).at(-1).id,owner,selected,productivePrompt,projection));
        const refs = runs.listRunEvents(runtime,run.id).flatMap(e=>coreContracts.evidenceRefsInPayload(e.event));
        const preparedRef = refs.find(ref=>ref.relativePath==="provider/"+promptId+"/prepared.json");
        const submissionRef = refs.find(ref=>ref.relativePath==="provider/"+promptId+"/submitted.json");
        const read = ref=>JSON.parse(new TextDecoder().decode(runEvidence.readEvidenceRef(runtime,run.id,ref)));
        const prepared = contracts.ProviderPreparedRequestSchema.parse(read(preparedRef));
        const submission = contracts.ProviderSubmissionSchema.parse(read(submissionRef));
        const repairRef = refs.find(ref=>ref.relativePath==="provider/"+repairId+"/prepared.json");
        const repair = contracts.ProviderPreparedRequestSchema.parse(read(repairRef));
        const repairSubmission = contracts.ProviderSubmissionSchema.parse(read(refs.find(ref=>ref.relativePath==="provider/"+repairId+"/submitted.json")));
        const repairLinked = repair.kind==="FORMAT_REPAIR" && repair.triggeringRunEventId===started.id &&
          repair.providerSessionId==="ses_fixture" && repairSubmission.preparedSha256===repairRef.sha256 &&
          new TextDecoder().decode(runEvidence.readEvidenceRef(runtime,run.id,repair.request))===repairText;
        const {admittedModel,...v1Fields} = prepared;
        const historical = contracts.ProviderPreparedRequestSchema.safeParse({...v1Fields,version:1}).success;
        const badV2 = contracts.ProviderPreparedRequestSchema.safeParse({...prepared,admittedModel:{...model,id:"wrong-model"}}).success;
        const duplicateSelection = contracts.ProviderSubmissionSchema.safeParse({...submission,model,modelOrigin:"ASSIGNMENT"}).success;

        // Historical unbound root: prove a selection from actual linked evidence,
        // not the current configuration or an unsuccessful admission diagnostic.
        runs.updateRun(runtime,run.id,{status:"COMPLETED",endedAt:shell.nowIsoDateTime()});
        const legacy = runs.insertRun(runtime,{...run,id:shell.newRunId(),attempt:2,
          providerSessionId:"ses_legacy"});
        const legacyStart = runs.appendRunEvent(runtime,legacy.id,{
          tag:"STAGE_STARTED",stage:"R1",mode:"INTERACTIVE",contextHash:legacy.contextHash,
        });
        const legacyRoot = {...read(binding),version:1,runId:legacy.id,
          methods:read(binding).methods.map(({model,modelOrigin,...method})=>method)};
        const legacyRef = runEvidence.writeRunEvidence(runtime,legacy.id,"instructions/binding.json",
          new TextEncoder().encode(JSON.stringify(legacyRoot)),"application/json");
        runs.appendRunEvent(runtime,legacy.id,{tag:"PROVIDER_DIAGNOSTICS_RECORDED",evidence:[legacyRef]});
        const key = {kind:"CHANGE",stage:"R1",role:"STAGE",qa:false};
        const resolve = ()=>instructionBinding.resolveRetainedModelForRun(runtime,legacy,null,key);
        const noProof = await refused(resolve);
        const telemetry = runs.appendRunEvent(runtime,legacy.id,{tag:"OBSERVATION_RECORDED",
          title:"not a productive trigger",detail:"telemetry",evidence:[]});
        const telemetryRejected = await refused(()=>providerInvocation.createInvocationEvidenceSink(runtime,legacy,null,
          telemetry.id,{ref:legacyRef,rootRunId:legacy.id},selected));
        const historicalPrompt = opencodeTurn.openCodePromptId(legacy,legacyStart.id);
        const priorModel = {...model,id:"prior-model"};
        const diagnostic = {
          providerId:priorModel.providerID,modelId:priorModel.id,providerSessionId:"ses_legacy",
          promptId:historicalPrompt,startedAt:shell.nowIsoDateTime(),endedAt:shell.nowIsoDateTime(),
          outcome:"SUCCEEDED",failurePhase:null,exceptionMessage:null,formatRepairAttempted:false,
          formatRepairSucceeded:null,
        };
        runEvidence.recordProviderDiagnostics(runtime,legacy.id,diagnostic,null);
        const legacySelection = resolve();
        const nextTrigger = runs.appendRunEvent(runtime,legacy.id,{
          tag:"HUMAN_INPUT_RECEIVED",requestEventId:null,text:"Continue",
        });
        const nextPrompt = opencodeTurn.openCodePromptId(legacy,nextTrigger.id);
        const legacyCapture = providerInvocation.createInvocationEvidenceSink(runtime,legacy,null,nextTrigger.id,
          {ref:legacyRef,rootRunId:legacy.id},legacySelection);
        await legacyCapture({...event,promptId:nextPrompt,providerSessionId:"ses_legacy",
          model:priorModel,modelOrigin:"LEGACY_PROVEN",admittedModel:priorModel});
        await legacyCapture({phase:"CONFIRMED",promptId:nextPrompt,model:priorModel,modelOrigin:"LEGACY_PROVEN"});
        const persistedLegacy = resolve();
        const conflictTrigger = runs.appendRunEvent(runtime,legacy.id,{
          tag:"HUMAN_INPUT_RECEIVED",requestEventId:null,text:"Another turn",
        });
        runEvidence.recordProviderDiagnostics(runtime,legacy.id,{...diagnostic,
          promptId:opencodeTurn.openCodePromptId(legacy,conflictTrigger.id),modelId:"conflicting-model"},null);
        const conflictRejected = await refused(resolve);
        const foreignLegacyOwner = await refused(()=>instructionBinding.legacyReferenceSelection(runtime,legacy,
          "approval_11111111-1111-4111-8111-111111111111",
          {kind:"CHANGE",stage:"EXECUTION",role:"REVIEWER",qa:false}));
        console.log(JSON.stringify({
          mismatchRejected,noSession,wrongSession,wrongPrompt,prematureRepair,wrongApproval,wrongBinding,unchanged,prepared,submission,
          preparedSha:preparedRef.sha256,
          request:new TextDecoder().decode(runEvidence.readEvidenceRef(runtime,run.id,prepared.request)),
          productiveText,confirmedPaths:confirmedRefs.map(ref=>ref.relativePath),promptId,repairId,
          unconfirmedRepair,wrongRequestRejected,wrongTriggerRejected,telemetryRejected,
          historical,badV2,duplicateSelection,repairLinked,noProof,legacySelection,persistedLegacy,conflictRejected,foreignLegacyOwner,
        }));
      } finally { database.close(); }
    `) as {
      mismatchRejected: boolean;
      noSession: boolean;
      wrongSession: boolean;
      wrongPrompt: boolean;
      prematureRepair: boolean;
      wrongApproval: boolean;
      wrongBinding: boolean;
      unchanged: boolean;
      prepared: {
        version: number;
        model: unknown;
        modelOrigin: string;
        admittedModel: unknown;
      };
      submission: Record<string, unknown>;
      preparedSha: string;
      request: string;
      productiveText: string;
      confirmedPaths: string[];
      promptId: string;
      repairId: string;
      unconfirmedRepair: boolean;
      wrongRequestRejected: boolean;
      wrongTriggerRejected: boolean;
      telemetryRejected: boolean;
      historical: boolean;
      badV2: boolean;
      duplicateSelection: boolean;
      repairLinked: boolean;
      noProof: boolean;
      legacySelection: unknown;
      persistedLegacy: unknown;
      conflictRejected: boolean;
      foreignLegacyOwner: boolean;
    };
    expect(output.mismatchRejected).toBe(true);
    expect(output.noSession).toBe(true);
    expect(output.wrongSession).toBe(true);
    expect(output.wrongPrompt).toBe(true);
    expect(output.prematureRepair).toBe(true);
    expect(output.wrongApproval).toBe(true);
    expect(output.wrongBinding).toBe(true);
    expect(output.unchanged).toBe(true);
    const model = { providerID: "opencode", id: "glm-5.3-flash-free" };
    expect(output.prepared).toMatchObject({
      version: 2,
      model,
      modelOrigin: "ASSIGNMENT",
      admittedModel: model,
    });
    expect(output.submission).toMatchObject({
      version: 2,
      status: "CONFIRMED",
      preparedSha256: output.preparedSha,
    });
    expect(output.submission).not.toHaveProperty("model");
    expect(output.submission).not.toHaveProperty("modelOrigin");
    expect(output.request).toBe(output.productiveText);
    expect(output.request).toContain("Exact productive request");
    expect(output.request).toContain(
      "STAGE_COMPLETED each require exactly one non-blank AGENT_MESSAGE_FINAL",
    );
    expect(output.confirmedPaths).toEqual([
      ...["request.txt", "prepared.json", "submitted.json"].map(
        (path) => "provider/" + output.promptId + "/" + path,
      ),
      ...["request.txt", "prepared.json", "submitted.json"].map(
        (path) => "provider/" + output.repairId + "/" + path,
      ),
      "provider/" + output.promptId + "/diagnostic.json",
    ]);
    expect(output.unconfirmedRepair).toBe(true);
    expect(output.wrongRequestRejected).toBe(true);
    expect(output.wrongTriggerRejected).toBe(true);
    expect(output.telemetryRejected).toBe(true);
    expect(output.historical).toBe(true);
    expect(output.badV2).toBe(false);
    expect(output.duplicateSelection).toBe(false);
    expect(output.repairLinked).toBe(true);
    expect(output.noProof).toBe(true);
    const prior = {
      model: { ...model, id: "prior-model" },
      origin: "LEGACY_PROVEN",
    };
    expect(output.legacySelection).toEqual(prior);
    expect(output.persistedLegacy).toEqual(prior);
    expect(output.conflictRejected).toBe(true);
    expect(output.foreignLegacyOwner).toBe(true);
  });

  it("U2-P08-RETAINED-BINDING-LEGACY-ROLE", () => {
    const repository = createRepository();
    const state = tempDir("order-legacy-role-binding-");
    const output = bunEval(
      `var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");
var runEvidence = runEvidence ?? await import("./src/daemon/run-evidence.ts");
var opencodeTurn = opencodeTurn ?? await import("./src/shell/opencode-turn.ts");
var instructionBinding = instructionBinding ?? await import("./src/daemon/instruction-binding.ts");

      ${seedSignoffScript(repository, state)}
      const exec = await import("./src/daemon/execution.ts");
      const instructions = await import("./src/core/agent-instructions.ts");
      const config = await import("./src/shell/agent-instructions-config.ts");
      const promptIds = await import("./src/shell/opencode.ts");
      const canonical = await import("./src/core/canonical.ts");
      const owner = coord.getWorkItem(runtime,work);
      const task = (await approvalAuthority.canonicalTasksForApproval(runtime,approval))[0];
      const key = role => ({kind:"CHANGE",stage:"EXECUTION",role,qa:false});
      const defaultModel = runtime.config.model;
      const originalModel = {...defaultModel,id:"legacy-actual-builder"};
      const differentModel = {...defaultModel,id:"changed-default"};
      const edited = coord.createCoordinatorRuntime(database,${JSON.stringify(state)},process.env,{
        ...runtime.config,model:differentModel,
      });
      const methodConfig = config.readAgentInstructionsState(runtime.stateRoot);
      const methods = instructions.resolveTaskInstructionMethods({
        config:methodConfig.configuration,kind:"CHANGE",projectId:owner.projectId,
        concernIds:task.concernIds??[],configuredDefault:defaultModel,sha256Text:rt.sha256Text,
      }).map(({model,modelOrigin,...method})=>method);
      const root = runStore.insertRun(runtime,{
        id:rt.newRunId(),workItemId:work,executionTaskId:task.id,stage:"EXECUTION",mode:"UNATTENDED",
        role:"BUILDER",triggerEventId:null,status:"RUNNING",attempt:1,baselineCommit:approval.baselineCommit,
        contextHash:rt.sha256Text("legacy bound context"),providerSessionId:"legacy-builder-session",
        terminalClassification:null,startedAt:rt.nowIsoDateTime(),endedAt:null,
      });
      const legacyRoot = {version:1,runId:root.id,workItemId:work,approvalId:approval.id,
        executionTaskId:task.id,baselineCommit:approval.baselineCommit,configurationSha256:methodConfig.sha256,
        origin:"NEW_TASK",legacyPredecessorRunId:null,legacyTriggerEventId:null,methods};
      const rootRef = runEvidence.writeRunEvidence(runtime,root.id,"instructions/binding.json",
        new TextEncoder().encode(canonical.canonicalJson(legacyRoot)),"application/json");
      runStore.appendRunEvent(runtime,root.id,{tag:"PROVIDER_DIAGNOSTICS_RECORDED",evidence:[rootRef]});
      const trigger = runStore.appendRunEvent(runtime,root.id,{tag:"OBSERVATION_RECORDED",
        title:"EXECUTION_CONTEXT_READY",detail:"retained workspace",evidence:[]});
      const originalPrompt = opencodeTurn.openCodePromptId(root,trigger.id);
      const diag = {providerId:originalModel.providerID,modelId:originalModel.id,
        providerSessionId:"legacy-builder-session",promptId:originalPrompt,
        startedAt:rt.nowIsoDateTime(),endedAt:rt.nowIsoDateTime(),
        outcome:"SUCCEEDED",failurePhase:null,exceptionMessage:null,
        formatRepairAttempted:false,formatRepairSucceeded:null};
      const admit = (runtime,role,triggerId=null) => sql.withTransaction(database,()=>
        exec.createExecutionRun(runtime,owner,task,approval,role,triggerId,root.contextHash,false));
      const refuse = action=>{try{action();return false;}catch{return true;}};
      const retire = (run, status="CANCELLED")=>runStore.updateRun(runtime,run.id,{
        status,endedAt:rt.nowIsoDateTime(),terminalClassification:null,
      });
      retire(root);
      const withoutProofBefore = JSON.stringify(runStore.listRuns(runtime,work));
      const unprovedRefused = refuse(()=>admit(edited,"BUILDER"));
      const rollbackUnchanged = withoutProofBefore===JSON.stringify(runStore.listRuns(runtime,work));
      runEvidence.recordProviderDiagnostics(runtime,root.id,diag,null);
      const builder = admit(edited,"BUILDER");
      const builderSelection = instructionBinding.resolveRetainedModelForRun(edited,builder,approval.id,key("BUILDER"));
      retire(builder);
      // A later admitted role gets only the centralized default, not an editable
      // role override; its retry retains that original selection even before transport.
      const patch = runEvidence.writeRunEvidence(runtime,builder.id,"candidate.patch",new Uint8Array(),"text/plain");
      const candidate = runStore.appendRunEvent(runtime,builder.id,{
        tag:"CANDIDATE_STATE_RECORDED",patch,changedPaths:[],
      });
      const reviewer = admit(runtime,"REVIEWER",candidate.id);
      const reviewerSelection = instructionBinding.resolveRetainedModelForRun(runtime,reviewer,approval.id,key("REVIEWER"));
      retire(reviewer);
      const retry = admit(edited,"REVIEWER",candidate.id);
      const retrySelection = instructionBinding.resolveRetainedModelForRun(edited,retry,approval.id,key("REVIEWER"));
      const readiness = instructionBinding.projectInstructionModelReadiness(edited,methodConfig.configuration);
      const foreignApprovalRefused = refuse(()=>instructionBinding.resolveRetainedModelForRun(edited,retry,
        "approval_11111111-1111-4111-8111-111111111111",key("REVIEWER")));
      console.log(JSON.stringify({unprovedRefused,rollbackUnchanged,builderSelection,reviewerSelection,
        retrySelection,foreignApprovalRefused,defaultModel,originalModel,
        rootUnchanged:new TextDecoder().decode(runEvidence.readEvidenceRef(runtime,root.id,rootRef))===canonical.canonicalJson(legacyRoot),
        models:readiness.retainedChains.filter(value=>value.executionTaskId===task.id&&value.selectedModel!==null)
          .map(value=>({role:value.role,qa:value.qa,model:value.selectedModel,origin:value.origin}))}));
      database.close();
    `,
      providerEnvironment(createFakeOpenCode("fix"), state),
    ) as {
      unprovedRefused: boolean;
      rollbackUnchanged: boolean;
      foreignApprovalRefused: boolean;
      rootUnchanged: boolean;
      builderSelection: unknown;
      reviewerSelection: unknown;
      retrySelection: unknown;
      defaultModel: unknown;
      originalModel: unknown;
      models: unknown[];
    };
    expect(output.unprovedRefused).toBe(true);
    expect(output.rollbackUnchanged).toBe(true);
    expect(output.foreignApprovalRefused).toBe(true);
    expect(output.rootUnchanged).toBe(true);
    expect(output.builderSelection).toEqual({
      model: output.originalModel,
      origin: "LEGACY_PROVEN",
    });
    expect(output.reviewerSelection).toEqual({
      model: output.defaultModel,
      origin: "LEGACY_DEFAULT",
    });
    expect(output.retrySelection).toEqual({
      model: output.defaultModel,
      origin: "LEGACY_PROVEN",
    });
    expect(output.models).toEqual(
      expect.arrayContaining([
        {
          role: "BUILDER",
          qa: false,
          model: output.originalModel,
          origin: "LEGACY_PROVEN",
        },
        {
          role: "REVIEWER",
          qa: false,
          model: output.defaultModel,
          origin: "LEGACY_PROVEN",
        },
      ]),
    );
  });

  it("projects retained model readiness by explicit STAGE continuation, not null task identity", () => {
    const repository = createRepository();
    const state = tempDir("order-retained-stage-chain-");
    const output = bunEval(`var instructionBinding = instructionBinding ?? await import("./src/daemon/instruction-binding.ts");

      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runs = await import("./src/daemon/run.ts");
      const repo = await import("./src/shell/repository.ts");
      const shell = await import("./src/shell/runtime.ts");
      const instructions = await import("./src/core/agent-instructions.ts");
      const root = ${JSON.stringify(repository)};
      const stateRoot = ${JSON.stringify(state)};
      const model = { providerID: "opencode", id: "glm-5.3-flash-free" };
      const database = sql.openOrderDatabase(stateRoot);
      const runtime = rt.createCoordinatorRuntime(database,stateRoot,process.env,{
        version:4, model, repositoryRoots:[root], referenceRoots:[],
      });
      try {
        const workItem = await coord.createWorkItem(runtime,{
          projectId:"fixture", schemaId:"change-v1", title:"Retained STAGE chain", concernIds:["shell"],
        });
        sql.promoteIdeaToR1(database,workItem.id);
        const baselineCommit = await repo.resolveHeadCommit(root);
        const markdown = "# Fixture instruction\\n";
        const add = (attempt,status,predecessor,selected) => {
          const run = runs.insertRun(runtime,{
            id:shell.newRunId(), workItemId:workItem.id, executionTaskId:null, stage:"R1",
            mode:"INTERACTIVE", role:"STAGE", triggerEventId:null, status, attempt,
            baselineCommit, contextHash:"sha256:"+"a".repeat(64),
            providerSessionId:null, terminalClassification:null, startedAt:shell.nowIsoDateTime(),
            endedAt:status==="RUNNING"?null:shell.nowIsoDateTime(),
          });
          runs.appendRunEvent(runtime,run.id,{
            tag:"STAGE_STARTED", stage:"R1", mode:"INTERACTIVE", contextHash:run.contextHash,
            ...(predecessor===null?{}:{continuedFromRunId:predecessor.id}),
          });
          instructionBinding.recordInstructionBinding(runtime,run,{
            workItemId:workItem.id, approvalId:null, executionTaskId:null, baselineCommit,
            configurationSha256:shell.sha256Text(markdown), origin:"NEW_STAGE",
            legacyPredecessorRunId:predecessor?.id??null, legacyTriggerEventId:null,
            methods:[{kind:"CHANGE",stage:"R1",role:"STAGE",qa:false,model:selected,modelOrigin:"ASSIGNMENT",
              prompt:{id:"fixture",sha256:shell.sha256Text(markdown),markdown},skills:[]}],
          });
          return run;
        };
        const first = add(1,"CANCELLED",null,model);
        const continued = add(2,"CANCELLED",first,model);
        const independent = add(3,"RUNNING",null,{...model,id:"different-model"});
        const config = instructions.parseAgentInstructionsConfig(fs.readFileSync("resources/agent-instructions.json"));
        const before = runs.listRuns(runtime,workItem.id);
        const readiness = instructionBinding.projectInstructionModelReadiness(runtime,config);
        const unchanged=JSON.stringify(before)===JSON.stringify(runs.listRuns(runtime,workItem.id));
        // An explicit continuation must not silently replace retained selection.
        const changed = add(4,"CANCELLED",continued,{...model,id:"changed-linked-model"});
        const corruptBefore = JSON.stringify(runs.listRuns(runtime,workItem.id));
        let changedRefused = false;
        try { instructionBinding.projectInstructionModelReadiness(runtime,config); }
        catch(error) { changedRefused = error.message.includes("changed its method or selected model"); }
        console.log(JSON.stringify({continued:continued.id,independent:independent.id,changed:changed.id,
          unchanged, changedRefused, corruptUnchanged:corruptBefore===JSON.stringify(runs.listRuns(runtime,workItem.id)),
          chains:readiness.retainedChains}));
      } finally { database.close(); }
    `) as {
      continued: string;
      independent: string;
      unchanged: boolean;
      changedRefused: boolean;
      corruptUnchanged: boolean;
      chains: readonly {
        rootRunId: string;
        status: string;
        selectedModel: { id: string };
      }[];
    };
    expect(output.unchanged).toBe(true);
    expect(output.changedRefused).toBe(true);
    expect(output.corruptUnchanged).toBe(true);
    expect(output.chains).toHaveLength(2);
    expect(output.chains).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rootRunId: output.continued,
          status: "CANCELLED",
          selectedModel: expect.objectContaining({ id: "glm-5.3-flash-free" }),
        }),
        expect.objectContaining({
          rootRunId: output.independent,
          status: "RUNNING",
          selectedModel: expect.objectContaining({ id: "different-model" }),
        }),
      ]),
    );
  });

  const recoverGovernanceIntent = (
    boundary:
      | "before-stage"
      | "before-publish"
      | "after-publish"
      | "conflict"
      | "shared-transaction"
      | "provider-unready",
  ) => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "product.md"), "# product\n");
    writeFileSync(
      join(repository, "pontivus-order.toml"),
      fixtureManifest.replace("p2 = []", 'p2 = ["docs/product.md"]'),
    );
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-intent-recovery-");
    return bunEval(`var proposalPatch = proposalPatch ?? await import("./src/shell/proposal-patch.ts");
var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");

      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const repo = await import("./src/shell/repository.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runStore = await import("./src/daemon/run.ts");
      const stateRoot = ${JSON.stringify(state)};
      const repositoryRoot = ${JSON.stringify(repository)};
      const boundary = ${JSON.stringify(boundary)};
      const config = {
        version:4, model:boundary === "provider-unready" ? null : {providerID:"opencode",id:"glm-5.3-flash-free"},
        repositoryRoots:[repositoryRoot], referenceRoots:[],
      };
      rt.claimStateRootCustody(stateRoot);
      let database = sql.openOrderDatabase(stateRoot);
      let runtime = coord.createCoordinatorRuntime(database,stateRoot,process.env,config);
      const reopen = async () => {
        await sql.closeOrderDatabase(stateRoot,database);
        rt.claimStateRootCustody(stateRoot);
        database = sql.openOrderDatabase(stateRoot);
        runtime = coord.createCoordinatorRuntime(database,stateRoot,process.env,config);
      };
      try {
        const created = await coord.createWorkItem(runtime,{
          projectId:"fixture",schemaId:"change-v1",title:"exact intent recovery",concernIds:["shell"],
        });
        sql.updateWorkItemLifecycle(database,created.id,{stage:"R2",status:"ACTIVE",outcome:null});
        const work = coord.getWorkItem(runtime,created.id);
        const run = runStore.insertRun(runtime,{
          id:rt.newRunId(),workItemId:work.id,executionTaskId:null,stage:"R2",mode:"INTERACTIVE",
          role:"STAGE",triggerEventId:null,status:"RUNNING",attempt:1,
          baselineCommit:await repo.resolveHeadCommit(repositoryRoot),contextHash:rt.sha256Text("intent recovery"),
          providerSessionId:null,terminalClassification:null,startedAt:rt.nowIsoDateTime(),endedAt:null,
        });
        runStore.appendRunEvent(runtime,run.id,{tag:"STAGE_STARTED",stage:"R2",mode:"INTERACTIVE",contextHash:run.contextHash});
        runStore.appendRunEvent(runtime,run.id,{tag:"AGENT_MESSAGE_FINAL",text:"Exact product proposal",evidence:[]});
        const targetPath = "docs/product.md";
        const target = repositoryRoot + "/" + targetPath;
        const before = "# product\\n";
        const after = "# product adopted\\n";
        const base = rt.sha256Text(before);
        const patch = "--- a/docs/product.md\\n+++ b/docs/product.md\\n@@ -1 +1 @@\\n-# product\\n+# product adopted\\n";
        const proposal = runStore.appendRunEvent(runtime,run.id,{tag:"ARTIFACT_PROPOSAL_CREATED",
          targetPath,baseSha256:base,role:"GOVERNANCE",authorityLayer:"P2",unifiedDiff:patch,rationale:"Adopt exact product decision", supersedesProposalEventId: null});
        const verified = await proposalPatch.verifyProposalPatchAdoption(repositoryRoot,targetPath,base,patch);
        const intentId = rt.newRunEventId();
        proposalPatch.requireProposalIntentStagingAbsent(repositoryRoot,targetPath,intentId);
        const intent = runStore.appendRunEvent(runtime,run.id,{tag:"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
          proposalEventId:proposal.id,baseGitMode:verified.baseGitMode,postimageSha256:verified.postimageSha256},intentId);
        const temporary = repositoryRoot + "/docs/.order-write-" + intent.id + ".tmp";
        if (boundary === "after-publish") {
          await proposalPatch.adoptProposalPatch(repositoryRoot,targetPath,base,patch,intent,verified);
        } else if (boundary === "before-publish") {
          const fd = fs.openSync(temporary,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
          try {
            fs.writeFileSync(fd,verified.postimage);
            fs.fsyncSync(fd);
            fs.fchmodSync(fd,0o644);
            fs.fsyncSync(fd);
          } finally { fs.closeSync(fd); }
        } else if (boundary === "conflict" || boundary === "provider-unready") {
          fs.writeFileSync(target,"unrelated external bytes\\n");
        }
        const initialStaging = fs.existsSync(temporary);
        const initialBytes = fs.readFileSync(target,"utf8");
        const initialInode = fs.statSync(target).ino;
        const originalEvents = JSON.stringify(coord.listRunEvents(runtime,run.id));
        const originalArtifacts = JSON.stringify(sql.loadArtifactsForWorkItem(database,work.id));
        const originalWork = JSON.stringify(coord.getWorkItem(runtime,work.id));

        // Controlled interruption at the exact persisted boundary. There is
        // no live provider or gate; relinquish and reacquire actual custody
        // before invoking the production cold-recovery owner.
        await reopen();
        if (boundary === "shared-transaction") {
          database.exec("CREATE TEMP TRIGGER refuse_intent_artifact BEFORE INSERT ON artifactRefs BEGIN SELECT RAISE(ABORT, 'fixture shared settlement failure'); END;");
        }
        let refused = false;
        try { await coord.recoverInterruptedRuns(runtime); }
        catch (error) {
          if (boundary !== "shared-transaction") throw error;
          refused = true;
        }
        const failureObservation = {
          refused, latched:runtime.infrastructureFault !== null, schedulerStopped:runtime.schedulerStopped,
          eventsUnchanged:JSON.stringify(coord.listRunEvents(runtime,run.id)) === originalEvents,
          artifactsUnchanged:JSON.stringify(sql.loadArtifactsForWorkItem(database,work.id)) === originalArtifacts,
          workUnchanged:JSON.stringify(coord.getWorkItem(runtime,work.id)) === originalWork,
          runStatus:coord.getRun(runtime,run.id).status,
          bytes:fs.readFileSync(target,"utf8"), staging:fs.existsSync(temporary),
        };
        const settledInode = fs.statSync(target).ino;
        if (boundary === "conflict" || boundary === "provider-unready") fs.writeFileSync(target,before);
        let tick = null;
        if (boundary === "provider-unready") {
          // The original cold recovery was blocked. Restore the exact base
          // while productive admission is impossible, then use the live
          // readiness-aware decision pass, not a second cold recovery.
          const settings = await import("./src/daemon/settings.ts");
          tick = await settings.runReadyCoordinatorTick(coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime));
        } else {
          await reopen(); // also removes the deliberately local temporary SQL trigger
          await coord.recoverInterruptedRuns(runtime);
        }
        const events = coord.listRunEvents(runtime,run.id);
        const dispositions = events.filter(e=>e.event.tag==="ARTIFACT_PROPOSAL_DISPOSITIONED" && e.event.proposalEventId===proposal.id);
        const artifact = dispositions.length===1 ? sql.loadArtifact(database,dispositions[0].event.adoptedArtifactRefId) : null;
        const finalRun = coord.getRun(runtime,run.id);
        const finalBytes = fs.readFileSync(target,"utf8");
        const finalInode = fs.statSync(target).ino;
        const finalEvents = JSON.stringify(events);
        const finalArtifacts = JSON.stringify(sql.loadArtifactsForWorkItem(database,work.id));
        await reopen();
        await coord.recoverInterruptedRuns(runtime);
        console.log(JSON.stringify({
          initialBytes, initialInode, initialStaging, settledInode, finalInode, failureObservation,
          tick, runCount:coord.listRuns(runtime,work.id).length,
          intentCount:events.filter(e=>e.event.tag==="ARTIFACT_PROPOSAL_ADOPTION_REQUESTED").length,
          dispositionCount:dispositions.length,
          adopted:dispositions[0]?.event.disposition,
          artifactMatches:artifact?.sha256===verified.postimageSha256 && artifact?.repositoryPath===targetPath && artifact?.workItemId===work.id,
          finalBytes, finalStatus:finalRun.status, finalClassification:finalRun.terminalClassification,
          staging:fs.existsSync(temporary),
          repeatedUnchanged:JSON.stringify(coord.listRunEvents(runtime,run.id))===finalEvents &&
            JSON.stringify(sql.loadArtifactsForWorkItem(database,work.id))===finalArtifacts &&
            fs.statSync(target).ino===finalInode && fs.readFileSync(target,"utf8")===after &&
            JSON.stringify(coord.getRun(runtime,run.id))===JSON.stringify(finalRun),
        }));
      } finally {
        await sql.closeOrderDatabase(stateRoot,database);
      }
    `) as {
      initialBytes: string;
      initialInode: number;
      initialStaging: boolean;
      settledInode: number;
      finalInode: number;
      tick: { result: string; executionTaskId: null; runId: null } | null;
      runCount: number;
      failureObservation: {
        refused: boolean;
        latched: boolean;
        schedulerStopped: boolean;
        eventsUnchanged: boolean;
        artifactsUnchanged: boolean;
        workUnchanged: boolean;
        runStatus: string;
        bytes: string;
        staging: boolean;
      };
      intentCount: number;
      dispositionCount: number;
      adopted: string;
      artifactMatches: boolean;
      finalBytes: string;
      finalStatus: string;
      finalClassification: string;
      staging: boolean;
      repeatedUnchanged: boolean;
    };
  };

  const expectRecoveredGovernanceIntent = (
    output: ReturnType<typeof recoverGovernanceIntent>,
  ) => {
    expect(output).toMatchObject({
      intentCount: 1,
      dispositionCount: 1,
      adopted: "ADOPTED",
      artifactMatches: true,
      finalBytes: "# product adopted\n",
      finalStatus: "FAILED",
      finalClassification: "COORDINATOR_INTERRUPTED",
      staging: false,
      repeatedUnchanged: true,
    });
  };

  it("U2-P03-INTENT-BEFORE-STAGE", () => {
    const output = recoverGovernanceIntent("before-stage");
    expect(output.initialBytes).toBe("# product\n");
    expect(output.failureObservation).toMatchObject({
      refused: false,
      latched: false,
      runStatus: "FAILED",
      bytes: "# product adopted\n",
      staging: false,
    });
    expectRecoveredGovernanceIntent(output);
  });

  it("U2-P03-INTENT-BEFORE-PUBLISH", () => {
    const output = recoverGovernanceIntent("before-publish");
    expect(output.initialBytes).toBe("# product\n");
    expect(output.initialStaging).toBe(true);
    expect(output.failureObservation).toMatchObject({
      refused: false,
      latched: false,
      runStatus: "FAILED",
      staging: false,
    });
    expectRecoveredGovernanceIntent(output);
  });

  it("U2-P03-INTENT-PROVIDER-UNREADY", () => {
    const output = recoverGovernanceIntent("provider-unready");
    expect(output.failureObservation).toMatchObject({
      refused: false,
      latched: false,
      runStatus: "RUNNING",
      eventsUnchanged: true,
      artifactsUnchanged: true,
      workUnchanged: true,
      bytes: "unrelated external bytes\n",
    });
    expect(output.tick).toEqual({
      result: "NO_WORK",
      executionTaskId: null,
      runId: null,
    });
    expect(output.runCount).toBe(1);
    expectRecoveredGovernanceIntent(output);
  });

  it("U2-P03-INTENT-AFTER-PUBLISH", () => {
    const output = recoverGovernanceIntent("after-publish");
    expect(output.initialBytes).toBe("# product adopted\n");
    expect(output.initialInode).toBe(output.finalInode);
    expect(output.failureObservation).toMatchObject({
      refused: false,
      latched: false,
      runStatus: "FAILED",
      staging: false,
    });
    expectRecoveredGovernanceIntent(output);
  });

  it("U2-P03-INTENT-CONFLICT", () => {
    const output = recoverGovernanceIntent("conflict");
    expect(output.failureObservation).toEqual({
      refused: false,
      latched: false,
      schedulerStopped: false,
      eventsUnchanged: true,
      artifactsUnchanged: true,
      workUnchanged: true,
      runStatus: "RUNNING",
      bytes: "unrelated external bytes\n",
      staging: false,
    });
    expectRecoveredGovernanceIntent(output);
  });

  it("U2-P03-INTENT-CONFLICT-ROLLED-BACK-TRANSACTION", () => {
    // RAISE(ABORT) rejects the callback and the transaction owner proves
    // rollback. This is not a simulation of uncertain COMMIT or corruption.
    const output = recoverGovernanceIntent("shared-transaction");
    expect(output.failureObservation).toEqual({
      refused: false,
      latched: false,
      schedulerStopped: false,
      eventsUnchanged: true,
      artifactsUnchanged: true,
      workUnchanged: true,
      runStatus: "RUNNING",
      bytes: "# product adopted\n",
      staging: false,
    });
    expect(output.settledInode).toBe(output.finalInode);
    expectRecoveredGovernanceIntent(output);
  });

  const competeForGovernanceTarget = (boundary: "live" | "durable") => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "product.md"), "# product\n");
    writeFileSync(
      join(repository, "docs", "independent.md"),
      "# independent\n",
    );
    writeFileSync(
      join(repository, "pontivus-order.toml"),
      fixtureManifest.replace(
        "p2 = []",
        'p2 = ["docs/product.md", "docs/independent.md"]',
      ),
    );
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-competing-proposals-");
    return bunEval(`var proposalPatch = proposalPatch ?? await import("./src/shell/proposal-patch.ts");

      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const repo = await import("./src/shell/repository.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runStore = await import("./src/daemon/run.ts");
      const root = ${JSON.stringify(repository)};
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(database,${JSON.stringify(state)},process.env,{
        version:4,model:{providerID:"opencode",id:"glm-5.3-flash-free"},repositoryRoots:[root],referenceRoots:[],
      });
      const seed = async (name, targetPath, before, after) => {
        const created = await coord.createWorkItem(runtime,{
          projectId:"fixture",schemaId:"change-v1",title:name,concernIds:["shell"],
        });
        sql.updateWorkItemLifecycle(database,created.id,{stage:"R2",status:"ACTIVE",outcome:null});
        const run = runStore.insertRun(runtime,{
          id:rt.newRunId(),workItemId:created.id,executionTaskId:null,stage:"R2",mode:"INTERACTIVE",
          role:"STAGE",triggerEventId:null,status:"RUNNING",attempt:1,
          baselineCommit:await repo.resolveHeadCommit(root),contextHash:rt.sha256Text(name),
          providerSessionId:null,terminalClassification:null,startedAt:rt.nowIsoDateTime(),endedAt:null,
        });
        runStore.appendRunEvent(runtime,run.id,{tag:"STAGE_STARTED",stage:"R2",mode:"INTERACTIVE",contextHash:run.contextHash});
        runStore.appendRunEvent(runtime,run.id,{tag:"AGENT_MESSAGE_FINAL",text:name,evidence:[]});
        const base = rt.sha256Text(before+"\\n");
        const patch = "--- a/"+targetPath+"\\n+++ b/"+targetPath+"\\n@@ -1 +1 @@\\n-"+before+"\\n+"+after+"\\n";
        const proposal = runStore.appendRunEvent(runtime,run.id,{tag:"ARTIFACT_PROPOSAL_CREATED",
          targetPath,baseSha256:base,role:"GOVERNANCE",authorityLayer:"P2",unifiedDiff:patch,rationale:name, supersedesProposalEventId: null});
        return {run,proposal,base,patch,targetPath};
      };
      try {
        const first = await seed("first owner","docs/product.md","# product","# first owner");
        const second = await seed("competing owner","docs/product.md","# product","# competing owner");
        const other = await seed("independent owner","docs/independent.md","# independent","# independent owner");
        const secondEvents = JSON.stringify(coord.listRunEvents(runtime,second.run.id));
        const secondArtifacts = JSON.stringify(sql.loadArtifactsForWorkItem(database,second.run.workItemId));
        let pending = null;
        if (${JSON.stringify(boundary)} === "durable") {
          const proof = await proposalPatch.verifyProposalPatchAdoption(root,first.targetPath,first.base,first.patch);
          const intentId = rt.newRunEventId();
          proposalPatch.requireProposalIntentStagingAbsent(root,first.targetPath,intentId);
          runStore.appendRunEvent(runtime,first.run.id,{tag:"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
            proposalEventId:first.proposal.id,baseGitMode:proof.baseGitMode,postimageSha256:proof.postimageSha256},intentId);
        } else {
          pending = coord.adoptArtifactProposal(runtime,first.proposal.id);
        }
        let refusal = null;
        try { await coord.adoptArtifactProposal(runtime,second.proposal.id); }
        catch(error) { refusal = error instanceof Error ? error.message : String(error); }
        const otherPending = coord.adoptArtifactProposal(runtime,other.proposal.id);
        const [firstResult,otherResult] = await Promise.allSettled([
          pending ?? coord.adoptArtifactProposal(runtime,first.proposal.id),otherPending,
        ]);
        const exact = (item, tag) => coord.listRunEvents(runtime,item.run.id).filter(
          event=>event.event.tag===tag && event.event.proposalEventId===item.proposal.id,
        ).length;
        console.log(JSON.stringify({
          refusal, firstResult:firstResult.status, otherResult:otherResult.status,
          firstIntents:exact(first,"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"),
          firstDispositions:exact(first,"ARTIFACT_PROPOSAL_DISPOSITIONED"),
          otherIntents:exact(other,"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"),
          otherDispositions:exact(other,"ARTIFACT_PROPOSAL_DISPOSITIONED"),
          competitorUnchanged:JSON.stringify(coord.listRunEvents(runtime,second.run.id))===secondEvents &&
            JSON.stringify(sql.loadArtifactsForWorkItem(database,second.run.workItemId))===secondArtifacts,
          product:fs.readFileSync(root+"/docs/product.md","utf8"),
          independent:fs.readFileSync(root+"/docs/independent.md","utf8"),
          claimsReleased:runtime.repositoryPathMutations.size===0 && runtime.operatorMutations.size===0,
        }));
      } finally { database.close(); }
    `) as {
      refusal: string | null;
      firstResult: string;
      otherResult: string;
      firstIntents: number;
      firstDispositions: number;
      otherIntents: number;
      otherDispositions: number;
      competitorUnchanged: boolean;
      product: string;
      independent: string;
      claimsReleased: boolean;
    };
  };

  const expectCompetingTargetRefused = (
    output: ReturnType<typeof competeForGovernanceTarget>,
    refusal: string,
  ) => {
    expect(output).toEqual({
      refusal,
      firstResult: "fulfilled",
      otherResult: "fulfilled",
      firstIntents: 1,
      firstDispositions: 1,
      otherIntents: 1,
      otherDispositions: 1,
      competitorUnchanged: true,
      product: "# first owner\n",
      independent: "# independent owner\n",
      claimsReleased: true,
    });
  };

  it("U2-P03-INTENT-COMPETING-LIVE", () => {
    expectCompetingTargetRefused(
      competeForGovernanceTarget("live"),
      "REPOSITORY_MUTATION_IN_PROGRESS",
    );
  });

  it("U2-P03-INTENT-COMPETING-DURABLE", () => {
    expectCompetingTargetRefused(
      competeForGovernanceTarget("durable"),
      "REPOSITORY_ADOPTION_INTENT_IN_PROGRESS",
    );
  });

  it("U2-P03-INTENT-PARTIAL-STAGE", () => {
    const repository = createRepository();
    const output = bunEval(`var proposalPatch = proposalPatch ?? await import("./src/shell/proposal-patch.ts");

      const fs = await import("node:fs");
      const path = await import("node:path");
      const rt = await import("./src/shell/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const root = ${JSON.stringify(repository)};
      const target = "docs/intent.md";
      const absolute = path.join(root,target);
      const before = "# base\\n";
      const after = "# admitted postimage\\n";
      fs.writeFileSync(absolute,before,{mode:0o644});
      const base = rt.sha256Text(before);
      const patch = "--- a/docs/intent.md\\n+++ b/docs/intent.md\\n@@ -1 +1 @@\\n-# base\\n+# admitted postimage\\n";
      const verified = await proposalPatch.verifyProposalPatchAdoption(root,target,base,patch);
      const intent = {id:rt.newRunEventId(),event:{tag:"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",proposalEventId:rt.newRunEventId(),baseGitMode:verified.baseGitMode,postimageSha256:verified.postimageSha256}};
      const temporary = path.join(path.dirname(absolute),".order-write-"+intent.id+".tmp");
      proposalPatch.requireProposalIntentStagingAbsent(root,target,intent.id);
      const refused = async (candidate, proof) => {
        try { await proposalPatch.adoptProposalPatch(root,target,base,patch,candidate,proof); return false; }
        catch { return true; }
      };
      const wrongHash = await refused({...intent,event:{...intent.event,postimageSha256:rt.sha256Text("other")}},verified);
      fs.writeFileSync(temporary,after,{mode:0o644});
      fs.chmodSync(temporary,0o644);
      const stagedInode = fs.statSync(temporary).ino;
      fs.chmodSync(absolute,0o755);
      const wrongMode = await refused(intent,verified);
      const modeRefusalUnchanged = fs.readFileSync(absolute,"utf8")===before &&
        (fs.statSync(absolute).mode&0o777)===0o755 &&
        fs.readFileSync(temporary,"utf8")===after &&
        fs.statSync(temporary).ino===stagedInode;
      fs.chmodSync(absolute,0o644);
      fs.unlinkSync(temporary);
      fs.writeFileSync(temporary,"unrelated",{mode:0o600});
      const foreignStage = await refused(intent,verified);
      const unchanged = fs.readFileSync(absolute,"utf8")===before && fs.readFileSync(temporary,"utf8")==="unrelated";
      fs.unlinkSync(temporary);
      fs.writeFileSync(temporary,after.slice(0,5),{mode:0o600});
      const settled = await proposalPatch.adoptProposalPatch(root,target,base,patch,intent);
      const repeated = await proposalPatch.adoptProposalPatch(root,target,base,patch,intent);
      const legacy = await refused({id:rt.newRunEventId(),event:{tag:"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",proposalEventId:intent.event.proposalEventId}});
      const partialBytes = fs.readFileSync(absolute,"utf8");
      const partialStaging = fs.existsSync(temporary);
      fs.writeFileSync(absolute,before);
      fs.chmodSync(absolute,0o640);
      const completeProof = await proposalPatch.verifyProposalPatchAdoption(root,target,base,patch);
      const completeIntent = {id:rt.newRunEventId(),event:{...intent.event,baseGitMode:completeProof.baseGitMode,postimageSha256:completeProof.postimageSha256}};
      const completeTemporary = path.join(path.dirname(absolute),".order-write-"+completeIntent.id+".tmp");
      fs.writeFileSync(completeTemporary,after,{mode:0o640});
      fs.chmodSync(completeTemporary,0o640);
      const completeInode = fs.statSync(completeTemporary).ino;
      const completeSettled = await proposalPatch.adoptProposalPatch(root,target,base,patch,completeIntent);
      const completeReplayed = await proposalPatch.adoptProposalPatch(root,target,base,patch,completeIntent);
      const completeRetained = fs.statSync(absolute).ino===completeInode &&
        (fs.statSync(absolute).mode&0o777)===0o640 &&
        fs.readFileSync(absolute,"utf8")===after &&
        !fs.existsSync(completeTemporary);
      console.log(JSON.stringify({wrongHash,wrongMode,modeRefusalUnchanged,foreignStage,unchanged,settled,repeated,expected:verified.postimageSha256,bytes:partialBytes,staging:partialStaging,legacy,completeSettled,completeReplayed,completeRetained}));
    `) as {
      wrongHash: boolean;
      wrongMode: boolean;
      modeRefusalUnchanged: boolean;
      foreignStage: boolean;
      unchanged: boolean;
      settled: string;
      repeated: string;
      expected: string;
      bytes: string;
      staging: boolean;
      legacy: boolean;
      completeSettled: string;
      completeReplayed: string;
      completeRetained: boolean;
    };
    expect(output).toMatchObject({
      wrongHash: true,
      wrongMode: true,
      modeRefusalUnchanged: true,
      completeRetained: true,
      foreignStage: true,
      unchanged: true,
      legacy: true,
      staging: false,
      bytes: "# admitted postimage\n",
    });
    expect(output.settled).toBe(output.expected);
    expect(output.repeated).toBe(output.expected);
    expect(output.completeSettled).toBe(output.expected);
    expect(output.completeReplayed).toBe(output.expected);
  });

  it("U2-P06-BASELINE-TREE", () => {
    const repository = createRepository();
    const output = bunEval(`
      const fs = await import("node:fs");
      const repo = await import("./src/shell/repository.ts");
      const root = ${JSON.stringify(repository)};
      const head = await repo.resolveHeadCommit(root);
      fs.writeFileSync(root + "/src/target.ts", "working-tree drift\\n");
      fs.writeFileSync(root + "/docs/live-only.md", "uncommitted\\n");
      const entries = await repo.enumerateCommittedTree(root, head);
      const committedTarget = new TextDecoder().decode(await repo.readCommittedFile(root, head, "src/target.ts"));
      let missing = null;
      try { await repo.enumerateCommittedTree(root, "0".repeat(40)); }
      catch (error) { missing = String(error); }
      console.log(JSON.stringify({
        head,
        paths: entries.map(entry => entry.repositoryPath),
        modes: entries.map(entry => entry.mode),
        objectIds: entries.map(entry => entry.objectId),
        frozen: Object.isFrozen(entries) && entries.every(entry => Object.isFrozen(entry)),
        committedTarget,
        regular: entries.every(entry => entry.type === "blob" && ["100644", "100755"].includes(entry.mode)),
        missing,
      }));
    `) as {
      head: string;
      paths: string[];
      modes: string[];
      objectIds: string[];
      frozen: boolean;
      committedTarget: string;
      regular: boolean;
      missing: string | null;
    };
    const expectedPaths = [
      "AGENTS.md",
      "docs/design.md",
      "docs/plan.md",
      "docs/r1.md",
      "docs/r2.md",
      "docs/r3.md",
      "pontivus-order.toml",
      "src/target.ts",
    ];
    expect(output.head).toMatch(/^[0-9a-f]{40}$/);
    expect(output.paths).toEqual(expectedPaths);
    expect(output.modes).toEqual(expectedPaths.map(() => "100644"));
    expect(output.objectIds).toHaveLength(expectedPaths.length);
    expect(
      output.objectIds.every((objectId) => /^[0-9a-f]{40,64}$/.test(objectId)),
    ).toBe(true);
    expect(output.frozen).toBe(true);
    expect(output.committedTarget).toBe("original\n");
    expect(output.regular).toBe(true);
    expect(output.missing).toContain("Needed a single revision");
  });

  it("resolves manifest precedence and P1 governance before STAGE provider use", () => {
    const repository = createRepository();
    writeFileSync(
      join(repository, "docs", "principles.md"),
      "# project principles\n",
    );
    writeFileSync(join(repository, "docs", "product-a.md"), "# product A\n");
    writeFileSync(join(repository, "docs", "product-b.md"), "# product B\n");
    const manifest = fixtureManifest
      .replace('p1 = ["AGENTS.md"]', 'p1 = ["AGENTS.md", "docs/principles.md"]')
      .replace("p2 = []", 'p2 = ["docs/product-a.md", "docs/product-b.md"]')
      .replace(
        "[refs]\n",
        [
          "[refs]",
          'P1-STRICT = "docs/principles.md"',
          'P1-FCIS-EXT = "AGENTS.md"',
          "",
        ].join("\n"),
      )
      .replace(
        "[governance.fitness]\n",
        [
          "[precedence]",
          'p2 = ["docs/product-b.md", "docs/product-a.md"]',
          "",
          "[[governance.overrides]]",
          'defaultRuleId = "GW-P1-STRICT-TYPING"',
          'source = "docs/principles.md"',
          'authorityRef = "P1-STRICT"',
          'gates = ["architecture"]',
          "",
          "[[governance.extensions]]",
          'defaultRuleId = "GW-P1-FCIS"',
          'source = "AGENTS.md"',
          'authorityRef = "P1-FCIS-EXT"',
          'gates = ["test"]',
          "",
          "[governance.fitness]",
          "",
        ].join("\n"),
      );
    writeFileSync(join(repository, "pontivus-order.toml"), manifest);
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");

    const state = tempDir("order-daemon-resolved-authority-");
    const output = bunEval(`var stagePromptOwner = stagePromptOwner ?? await import("./src/daemon/stage-prompt.ts");

      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const authority = await import("./src/daemon/authority.ts");
      const stage = await import("./src/daemon/stage.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const repositoryRoot = ${JSON.stringify(repository)};
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [repositoryRoot],
          referenceRoots: [],
        },
      );
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "resolved authority",
        concernIds: ["shell"],
      });
      const current = coord.getWorkItem(runtime, created.id);
      const [, reachable] = await authority.resolveCurrentStageAuthority(
        current,
        "R1",
      );
      const resolved = await authority.resolveStageContextState(
        runtime,
        current,
        "R1",
      );
      const prompt = await stagePromptOwner.stagePrompt(
        current,
        "R1",
        resolved.context,
        [],
        [],
        undefined,
        undefined,
        [],
        [],
        ${JSON.stringify(state)},
      );
      const p2Paths = resolved.context.artifacts
        .filter((artifact) => artifact.authorityLayer === "P2")
        .map((artifact) => artifact.repositoryPath);
      const p1 = reachable.layers.find(
        (entry) => entry.layer === "p1",
      );
      const p2 = reachable.layers.find(
        (entry) => entry.layer === "p2",
      );
      const materialP2 = resolved.context.authority.layers.find(
        (entry) => entry.layer === "p2",
      );

      const invalidManifest = fs.readFileSync(
        repositoryRoot + "/pontivus-order.toml",
        "utf8",
      ).replace(
        'p2 = ["docs/product-b.md", "docs/product-a.md"]',
        'p2 = ["docs/product-b.md", "docs/missing.md"]',
      );
      fs.writeFileSync(repositoryRoot + "/pontivus-order.toml", invalidManifest);
      let blockedBeforeRun = false;
      try {
        await coord.startStageRun(runtime, created.id, "INTERACTIVE");
      } catch {
        blockedBeforeRun = coord.listRuns(runtime, created.id).length === 0;
      }
      console.log(JSON.stringify({
        p1,
        p2,
        p2Paths,
        materialP2,
        inherited: resolved.context.authority.inheritedDefaultRuleIds,
        fitness: resolved.context.authority.fitnessGateIds,
        promptHasProjection: prompt.includes("Resolved project authority projection:"),
        blockedBeforeRun,
      }));
      database.close();
    `) as {
      p1: { layer: string; sources: string[]; precedence: string[] };
      p2: { layer: string; sources: string[]; precedence: string[] };
      p2Paths: string[];
      materialP2: { layer: string; sources: string[]; precedence: string[] };
      inherited: string[];
      fitness: string[];
      promptHasProjection: boolean;
      blockedBeforeRun: boolean;
    };

    expect(output.p1.sources).toEqual(["AGENTS.md", "docs/principles.md"]);
    expect(output.p2).toEqual({
      layer: "p2",
      sources: ["docs/product-b.md", "docs/product-a.md"],
      precedence: ["docs/product-b.md", "docs/product-a.md"],
    });
    expect(output.p2Paths).toEqual([]);
    expect(output.materialP2).toEqual({
      layer: "p2",
      sources: [],
      precedence: [],
    });
    // Reachability/precedence remain available to governance while the
    // productive context excludes unrelated selected sources.
    expect(output.inherited).toContain("GW-P1-FCIS");
    expect(output.inherited).not.toContain("GW-P1-STRICT-TYPING");
    expect(output.fitness).toEqual(["architecture", "test"]);
    expect(output.promptHasProjection).toBe(true);
    expect(output.blockedBeforeRun).toBe(true);
  });

  it("binds current-v2 and historical schema pins to their exact lifecycle authority refs", () => {
    const resolve = (schema: "change-v1" | "change-v2") => {
      const repository = createRepository("fixture");
      writeFileSync(
        join(repository, "docs", "work-lifecycle.md"),
        "# work lifecycle\n",
      );
      writeFileSync(
        join(repository, "docs", "lifecycle-context-current.md"),
        "# current lifecycle context\n",
      );
      writeFileSync(
        join(repository, "docs", "lifecycle-context-v1.md"),
        "# retained lifecycle context v1\n",
      );
      const manifestPath = join(repository, "pontivus-order.toml");
      const manifest = readFileSync(manifestPath, "utf8")
        .replace(
          "p3 = []",
          'p3 = ["docs/work-lifecycle.md", "docs/lifecycle-context-current.md", "docs/lifecycle-context-v1.md"]',
        )
        .replace(
          'GW-DOC-WORK-LIFECYCLE-V1 = "AGENTS.md"',
          'GW-DOC-WORK-LIFECYCLE-V1 = "docs/work-lifecycle.md"',
        )
        .replace(
          'GW-DOC-LIFECYCLE-CONTEXT-V1 = "AGENTS.md"',
          'GW-DOC-LIFECYCLE-CONTEXT-V1 = "docs/lifecycle-context-v1.md"',
        )
        .replace(
          'GW-DOC-LIFECYCLE-CONTEXT-V2 = "AGENTS.md"',
          'GW-DOC-LIFECYCLE-CONTEXT-V2 = "docs/lifecycle-context-current.md"',
        );
      writeFileSync(manifestPath, manifest);
      runGit(repository, "add", ".");
      runGit(repository, "commit", "--amend", "--no-edit");

      const state = tempDir("order-daemon-authority-pin-");
      try {
        return bunEval(`
          const sql = await import("./src/shell/sqlite.ts");
          const coord = await import("./src/daemon/coordinator.ts");
          const authority = await import("./src/daemon/authority.ts");
          const database = sql.openOrderDatabase(${JSON.stringify(state)});
          const repositoryRoot = ${JSON.stringify(repository)};
          const runtime = coord.createCoordinatorRuntime(
            database,
            ${JSON.stringify(state)},
            process.env,
            {
              version: 4,
              model: { providerID: "opencode", id: "glm-5.3-flash-free" },
              repositoryRoots: [repositoryRoot],
              referenceRoots: [],
            },
          );
          const created = await coord.createWorkItem(runtime, {
            projectId: "fixture",
            schemaId: ${JSON.stringify(schema)},
            title: "authority pin",
            concernIds: [],
          });
          const current = coord.getWorkItem(runtime, created.id);
          const [, reachable] = await authority.resolveCurrentStageAuthority(
            current,
            "R1",
          );
          const resolved = await authority.resolveStageContextState(
            runtime,
            current,
            "R1",
          );
          const p3 = resolved.context.artifacts
            .filter((artifact) => artifact.authorityLayer === "P3");
          console.log(JSON.stringify({
            staleStage: resolved.staleStage,
            p3Paths: p3.map((artifact) => artifact.repositoryPath),
            p3Bindings: p3.map((artifact) => ({
              repositoryPath: artifact.repositoryPath,
              ref: artifact.orderSource?.ref ?? null,
              ownerVersion: artifact.orderSource?.ownerVersion ?? null,
              gitCommit: artifact.orderSource === undefined ? null : artifact.gitCommit,
            })),
            reachableP3: reachable.layers.find((entry) => entry.layer === "p3") ?? null,
            projectBindings: reachable.authorityRefs.filter(([ref]) =>
              ref === "GW-DOC-LIFECYCLE-CONTEXT-V1" ||
              ref === "GW-DOC-LIFECYCLE-CONTEXT-V2" ||
              ref === "GW-DOC-WORK-LIFECYCLE-V1"),
          }));
          database.close();
        `) as {
          staleStage: string | null;
          p3Paths: string[];
          p3Bindings: Array<{
            repositoryPath: string;
            ref: string | null;
            ownerVersion: string | null;
            gitCommit: string | null;
          }>;
          reachableP3: {
            layer: string;
            sources: string[];
            precedence: string[];
          } | null;
          projectBindings: Array<[string, string]>;
        };
      } finally {
        rmSync(repository, { recursive: true, force: true });
        rmSync(state, { recursive: true, force: true });
      }
    };

    const projectP3 = [
      "docs/lifecycle-context-current.md",
      "docs/lifecycle-context-v1.md",
      "docs/work-lifecycle.md",
    ];
    const projectBindings: Array<[string, string]> = [
      ["GW-DOC-LIFECYCLE-CONTEXT-V1", "docs/lifecycle-context-v1.md"],
      ["GW-DOC-LIFECYCLE-CONTEXT-V2", "docs/lifecycle-context-current.md"],
      ["GW-DOC-WORK-LIFECYCLE-V1", "docs/work-lifecycle.md"],
    ];
    const bindingsOf = (value: ReturnType<typeof resolve>) =>
      value.p3Bindings.map(({ repositoryPath, ref, ownerVersion }) => ({
        repositoryPath,
        ref,
        ownerVersion,
      }));

    // SD-03H/SD-03H.1: mandatory Order pins resolve to the exact installed
    // catalog paths. The project declares the same logical refs and the same
    // p3 documents; both stay reachable for governance but neither substitutes
    // for the mandatory Order material.
    const current = resolve("change-v2");
    expect(current.staleStage).toBeNull();
    expect(bindingsOf(current)).toEqual([
      {
        repositoryPath: "docs/requirements/lifecycle-context.v2.md",
        ref: "GW-DOC-LIFECYCLE-CONTEXT-V2",
        ownerVersion: "GW-DOC-LIFECYCLE-CONTEXT-V2",
      },
      {
        repositoryPath: "docs/requirements/lifecycle-context.md",
        ref: "GW-DOC-LIFECYCLE-CONTEXT-V4",
        ownerVersion: "GW-DOC-LIFECYCLE-CONTEXT-V4",
      },
      {
        repositoryPath: "docs/requirements/work-lifecycle.v1.md",
        ref: "GW-DOC-WORK-LIFECYCLE-V1",
        ownerVersion: "GW-DOC-WORK-LIFECYCLE-V1",
      },
    ]);
    expect(current.p3Paths.filter((path) => projectP3.includes(path))).toEqual(
      [],
    );
    expect(current.p3Bindings.map((binding) => binding.gitCommit)).toEqual([
      expect.stringMatching(/^[0-9a-f]{40}$/),
      expect.stringMatching(/^[0-9a-f]{40}$/),
      expect.stringMatching(/^[0-9a-f]{40}$/),
    ]);
    expect(
      new Set(current.p3Bindings.map((binding) => binding.gitCommit)).size,
    ).toBe(1);
    expect(current.reachableP3).toEqual({
      layer: "p3",
      sources: projectP3,
      precedence: [],
    });
    expect(current.projectBindings).toEqual(projectBindings);

    const retained = resolve("change-v1");
    expect(retained.staleStage).toBeNull();
    expect(bindingsOf(retained)).toEqual([
      {
        repositoryPath: "docs/requirements/lifecycle-context.v1.md",
        ref: "GW-DOC-LIFECYCLE-CONTEXT-V1",
        ownerVersion: "GW-DOC-LIFECYCLE-CONTEXT-V1",
      },
      {
        repositoryPath: "docs/requirements/lifecycle-context.md",
        ref: "GW-DOC-LIFECYCLE-CONTEXT-V4",
        ownerVersion: "GW-DOC-LIFECYCLE-CONTEXT-V4",
      },
      {
        repositoryPath: "docs/requirements/work-lifecycle.v1.md",
        ref: "GW-DOC-WORK-LIFECYCLE-V1",
        ownerVersion: "GW-DOC-WORK-LIFECYCLE-V1",
      },
    ]);
    expect(retained.p3Paths.filter((path) => projectP3.includes(path))).toEqual(
      [],
    );
    expect(
      new Set(retained.p3Bindings.map((binding) => binding.gitCommit)).size,
    ).toBe(1);
    expect(retained.reachableP3).toEqual({
      layer: "p3",
      sources: projectP3,
      precedence: [],
    });
    expect(retained.projectBindings).toEqual(projectBindings);
  });

  it("requires fresh producing context for new exact declarations and excludes prose-only authority", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-producing-authority-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-bound-r1"),
    );
    for (const name of ["additional", "dependency", "historical"]) {
      writeFileSync(join(repository, "docs", name + ".md"), "# " + name + "\n");
    }
    const manifestPath = join(repository, "pontivus-order.toml");
    const manifest = readFileSync(manifestPath, "utf8")
      .replace(
        "p3 = []",
        'p3 = ["docs/additional.md", "docs/dependency.md", "docs/historical.md"]',
      )
      .replace(
        "[refs]\n",
        '[refs]\nEXTRA = "docs/additional.md"\nDEPENDENCY = "docs/dependency.md"\nHISTORICAL = "docs/historical.md"\n',
      )
      .replace(
        "[governance.fitness]",
        '[refDependencies]\nEXTRA = ["DEPENDENCY"]\n\n[governance.fitness]',
      );
    writeFileSync(manifestPath, manifest);
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const output = bunEval(
      `
      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const authority = await import("./src/daemon/authority.ts");
      const source = await import("./src/core/work-item-source.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const repositoryRoot = ${JSON.stringify(repository)};
      const runtime = coord.createCoordinatorRuntime(database, ${JSON.stringify(state)}, process.env, {
        version: 4, model: { providerID: "opencode", id: "glm-5.3-flash-free" },
        repositoryRoots: [repositoryRoot], referenceRoots: [],
      });
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture", schemaId: "change-v2", title: "producing authority", concernIds: [],
      });
      const work = coord.getWorkItem(runtime, created.id);
      const outputPath = source.workItemDocumentPath("docs/order/work-items", work.id, "R1");
      fs.writeFileSync(path.join(repositoryRoot, outputPath),
        source.stageTemplateForSchema("change-v2", "R1").replace(" -->", ", EXTRA -->") +
          "\\nHISTORICAL is mentioned only as evidence.\\n");
      const artifact = await authority.currentFileArtifact(runtime, work, outputPath, "R1", "P1");
      fs.writeFileSync(path.join(path.dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN), "binding-id"), artifact.id);
      const initial = await authority.resolveStageContextState(runtime, work, "R1");
      const candidate = await authority.resolveStageContextState(runtime, work, "R1", false, artifact);
      const settle = async () => {
        const run = await coord.startStageRun(runtime, work.id, "INTERACTIVE");
        await Promise.all([...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)));
        return { run: coord.getRun(runtime, run.id), events: coord.listRunEvents(runtime, run.id) };
      };
      const first = await settle();
      const second = await settle();
      const current = coord.getWorkItem(runtime, work.id);
      const downstream = await authority.resolveStageContextState(runtime, current, "R2", false);
      const paths = (context) => context.artifacts.map((item) => item.repositoryPath);
      console.log(JSON.stringify({
        initial: paths(initial.context), producing: paths(candidate.context),
        firstStatus: first.run.status, secondStatus: second.run.status,
        firstFailed: first.events.some((event) => event.event.tag === "CONFORMANCE_FAILED"),
        secondConformed: second.events.some((event) => event.event.tag === "CONFORMANCE_PASSED"),
        stage: current.stage, downstream: paths(downstream.context), outputPath,
        downstreamStale: downstream.staleStage,
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      initial: string[];
      producing: string[];
      firstStatus: string;
      secondStatus: string;
      firstFailed: boolean;
      secondConformed: boolean;
      stage: string;
      downstream: string[];
      outputPath: string;
      downstreamStale: string | null;
    };
    expect(output.initial).not.toContain("docs/additional.md");
    expect(output.producing).toContain("docs/additional.md");
    expect(output.producing).toContain("docs/dependency.md");
    expect(output.producing).not.toContain(output.outputPath);
    expect(output.producing).not.toContain("docs/historical.md");
    expect(output.firstStatus).toBe("BLOCKED");
    expect(output.firstFailed).toBe(true);
    expect(output.secondStatus).toBe("COMPLETED");
    expect(output.secondConformed).toBe(true);
    expect(output.stage).toBe("R2");
    expect(output.downstreamStale).toBeNull();
    expect(output.downstream).toContain("docs/additional.md");
    expect(output.downstream).toContain("docs/dependency.md");
    expect(output.downstream).not.toContain("docs/historical.md");
  });

  it("satisfies a mandatory pinned template authority from the installed Order catalog when the project mapping is absent", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-catalog-satisfied-template-authority-");
    const output = bunEval(`
      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const authority = await import("./src/daemon/authority.ts");
      const governance = await import("./src/core/governance.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v2",
        title: "catalog satisfied template authority",
        concernIds: [],
      });
      const bound = (context) => context.artifacts
        .filter((artifact) => artifact.authorityLayer === "P3")
        .map((artifact) => ({
          repositoryPath: artifact.repositoryPath,
          ref: artifact.orderSource?.ref ?? null,
        }));
      const withProjectMapping = await authority.resolveStageContextState(
        runtime,
        coord.getWorkItem(runtime, created.id),
        "R1",
      );
      const [, reachableWithProjectMapping] = await authority.resolveCurrentStageAuthority(
        coord.getWorkItem(runtime, created.id),
        "R1",
      );
      const manifestPath = ${JSON.stringify(join(repository, "pontivus-order.toml"))};
      const withoutMappingText = fs.readFileSync(manifestPath, "utf8").replace(
        'GW-DOC-LIFECYCLE-CONTEXT-V2 = "AGENTS.md"\\n',
        "",
      );
      if (withoutMappingText === fs.readFileSync(manifestPath, "utf8"))
        throw new TypeError("fixture did not remove the project mapping");
      fs.writeFileSync(manifestPath, withoutMappingText);
      const [, reachable] = await authority.resolveCurrentStageAuthority(
        coord.getWorkItem(runtime, created.id),
        "R1",
      );
      const withoutProjectMapping = await authority.resolveStageContextState(
        runtime,
        coord.getWorkItem(runtime, created.id),
        "R1",
      );
      let unavailableCatalogError = null;
      try {
        governance.resolveSourceAwareAuthorityRefs(
          reachable,
          [],
          {},
          ["GW-DOC-LIFECYCLE-CONTEXT-V2"],
          [],
          [],
        );
      } catch (caught) {
        unavailableCatalogError = caught instanceof Error ? caught.message : String(caught);
      }
      console.log(JSON.stringify({
        withProjectMapping: bound(withProjectMapping.context),
        withProjectMappingStale: withProjectMapping.staleStage,
        withoutProjectMapping: bound(withoutProjectMapping.context),
        withoutProjectMappingStale: withoutProjectMapping.staleStage,
        projectMappingReachable: reachableWithProjectMapping.authorityRefs.filter(([ref]) =>
          ref === "GW-DOC-LIFECYCLE-CONTEXT-V2"),
        projectMappingRemoved: reachable.authorityRefs.filter(([ref]) =>
          ref === "GW-DOC-LIFECYCLE-CONTEXT-V2"),
        unavailableCatalogError,
        runCount: coord.listRuns(runtime, created.id).length,
      }));
      database.close();
    `) as {
      withProjectMapping: Array<{ repositoryPath: string; ref: string | null }>;
      withProjectMappingStale: string | null;
      withoutProjectMapping: Array<{
        repositoryPath: string;
        ref: string | null;
      }>;
      withoutProjectMappingStale: string | null;
      projectMappingReachable: Array<[string, string]>;
      projectMappingRemoved: Array<[string, string]>;
      unavailableCatalogError: string | null;
      runCount: number;
    };

    // SD-03H: a mandatory Order pin resolves from the exact installed catalog
    // irrespective of a same-spelled project binding, so an absent project
    // mapping neither refuses Start Research nor changes the material.
    const catalogMaterial = [
      {
        repositoryPath: "docs/requirements/lifecycle-context.v2.md",
        ref: "GW-DOC-LIFECYCLE-CONTEXT-V2",
      },
      {
        repositoryPath: "docs/requirements/lifecycle-context.md",
        ref: "GW-DOC-LIFECYCLE-CONTEXT-V4",
      },
      {
        repositoryPath: "docs/requirements/work-lifecycle.v1.md",
        ref: "GW-DOC-WORK-LIFECYCLE-V1",
      },
    ];
    expect(output.withProjectMappingStale).toBeNull();
    expect(output.withProjectMapping).toEqual(catalogMaterial);
    expect(output.withoutProjectMappingStale).toBeNull();
    expect(output.withoutProjectMapping).toEqual(catalogMaterial);
    // The project binding stays visible but never substitutes for the pin.
    expect(output.projectMappingReachable).toEqual([
      ["GW-DOC-LIFECYCLE-CONTEXT-V2", "AGENTS.md"],
    ]);
    expect(output.projectMappingRemoved).toEqual([]);
    expect(
      output.withoutProjectMapping.map((artifact) => artifact.repositoryPath),
    ).not.toContain("AGENTS.md");
    // A genuinely unavailable catalog still fails closed at the same owner.
    expect(output.unavailableCatalogError).toContain(
      "mandatory Order authority is unavailable: GW-DOC-LIFECYCLE-CONTEXT-V2",
    );
    expect(output.runCount).toBe(0);
  });

  it("U2-DEC06-PLAN-PROPOSAL-REJECT", () => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "plan.md"), "# plan\n");
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-plan-proposal-reject-");
    const output = bunEval(`var proposalPublication = proposalPublication ?? await import("./src/daemon/proposal-publication.ts");

      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runStore = await import("./src/daemon/run.ts");
      const stage = await import("./src/daemon/stage.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const repositoryRoot = ${JSON.stringify(repository)};
      const runtime = coord.createCoordinatorRuntime(database, ${JSON.stringify(state)}, process.env, {
        version: 4, model: { providerID: "opencode", id: "glm-5.3-flash-free" },
        repositoryRoots: [repositoryRoot], referenceRoots: [],
      });
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture", schemaId: "change-v1", title: "plan proposal",
        concernIds: ["shell"],
      });
      sql.updateWorkItemLifecycle(database, created.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
      const workItem = coord.getWorkItem(runtime, created.id);
      const run = runStore.insertRun(runtime, {
        id: rt.newRunId(), workItemId: workItem.id, executionTaskId: null,
        stage: "PLAN", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
        status: "RUNNING", attempt: 1, baselineCommit: await (await import("./src/shell/repository.ts")).resolveHeadCommit(repositoryRoot),
        contextHash: rt.sha256Text("plan-proposal"), providerSessionId: null,
        terminalClassification: null, startedAt: rt.nowIsoDateTime(), endedAt: null,
      });
      runStore.appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage: "PLAN",
        mode: "INTERACTIVE", contextHash: run.contextHash });
      runStore.appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL",
        text: "Plan proposal retained", evidence: [] });
      const target = "docs/plan.md";
      const base = rt.sha256Text("# plan\\n");
      // Retained malformed canonical encoding: the extra trailing blank line
      // survives the hunk, and the proposal carries a non-null authority layer.
      const malformed = runStore.appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: target, baseSha256: base,
        role: "PLAN", authorityLayer: "P7",
        unifiedDiff: "--- a/docs/plan.md\\n+++ b/docs/plan.md\\n@@ -1 +1 @@\\n-# plan\\n+# plan revised\\n\\n",
        rationale: "retained malformed proposal",
      });
      const before = { events: coord.listRunEvents(runtime, run.id).length,
        bytes: fs.readFileSync(repositoryRoot + "/" + target, "utf8"),
        artifacts: JSON.stringify(sql.loadArtifactsForWorkItem(database, workItem.id)) };
      let eligibility = null;
      try { await proposalPublication.observeProposalAdoptionEligibility(runtime, malformed.id, run.id, malformed.sequence); }
      catch (error) { eligibility = error instanceof Error ? error.message : String(error); }
      let refusal = null;
      try { await coord.rejectArtifactProposal(runtime, malformed.id); }
      catch (error) { refusal = error instanceof Error ? error.message : String(error); }
      const events = coord.listRunEvents(runtime, run.id);
      const dispositions = events.filter(value => value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        value.event.proposalEventId === malformed.id);
      console.log(JSON.stringify({
        eligibility, refusal,
        intentions: events.filter(value => value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED").length,
        dispositions: dispositions.map(value => value.event.disposition),
        adoptedIds: dispositions.map(value => value.event.adoptedArtifactRefId),
        pending: proposalPublication.hasUnresolvedArtifactProposal(runtime, run.id),
        bytes: fs.readFileSync(repositoryRoot + "/" + target, "utf8"),
        noEffect: before.bytes === fs.readFileSync(repositoryRoot + "/" + target, "utf8") &&
          before.artifacts === JSON.stringify(sql.loadArtifactsForWorkItem(database, workItem.id)),
        noExtraEvents: coord.listRunEvents(runtime, run.id).length === before.events + 1,
      }));
    `) as {
      eligibility: string | null;
      refusal: string | null;
      intentions: number;
      dispositions: string[];
      adoptedIds: Array<string | null>;
      pending: boolean;
      bytes: string;
      noEffect: boolean;
      noExtraEvents: boolean;
    };
    expect(output.eligibility).not.toBeNull();
    expect(output.refusal).toBeNull();
    expect(output.intentions).toBe(0);
    expect(output.dispositions).toEqual(["REJECTED"]);
    expect(output.adoptedIds).toEqual([null]);
    expect(output.pending).toBe(false);
    expect(output.bytes).toBe("# plan\n");
    expect(output.noEffect).toBe(true);
    expect(output.noExtraEvents).toBe(true);
  });

  it("U2-DEC06-PLAN-PROPOSAL-ELIGIBILITY", () => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "plan.md"), "# plan\n");
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-plan-eligibility-");
    const output = bunEval(`var proposalPatch = proposalPatch ?? await import("./src/shell/proposal-patch.ts");
var proposalPublication = proposalPublication ?? await import("./src/daemon/proposal-publication.ts");

      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runStore = await import("./src/daemon/run.ts");
      const stage = await import("./src/daemon/stage.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const repositoryRoot = ${JSON.stringify(repository)};
      const runtime = coord.createCoordinatorRuntime(database, ${JSON.stringify(state)}, process.env, {
        version: 4, model: { providerID: "opencode", id: "glm-5.3-flash-free" },
        repositoryRoots: [repositoryRoot], referenceRoots: [],
      });
      const baseline = await repo.resolveHeadCommit(repositoryRoot);
      const make = async (title) => {
        const created = await coord.createWorkItem(runtime, {
          projectId: "fixture", schemaId: "change-v1", title, concernIds: ["shell"],
        });
        sql.updateWorkItemLifecycle(database, created.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
        const workItem = coord.getWorkItem(runtime, created.id);
        const run = runStore.insertRun(runtime, {
          id: rt.newRunId(), workItemId: workItem.id, executionTaskId: null,
          stage: "PLAN", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
          status: "RUNNING", attempt: 1, baselineCommit: baseline,
          contextHash: rt.sha256Text("plan-eligibility"), providerSessionId: null,
          terminalClassification: null, startedAt: rt.nowIsoDateTime(), endedAt: null,
        });
        runStore.appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage: "PLAN",
          mode: "INTERACTIVE", contextHash: run.contextHash });
        runStore.appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL",
          text: "plan proposal retained", evidence: [] });
        const proposal = runStore.appendRunEvent(runtime, run.id, {
          tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: "docs/plan.md",
          baseSha256: rt.sha256Text("# plan\\n"), role: "PLAN", authorityLayer: null,
          unifiedDiff: "--- a/docs/plan.md\\n+++ b/docs/plan.md\\n@@ -1 +1 @@\\n-# plan\\n+# " + title + "\\n",
          rationale: "plan proposal", supersedesProposalEventId: null,
        });
        return { workItem, run, proposal };
      };
      const own = await make("own plan");
      const foreign = await make("foreign plan");
      // The foreign work item owns a durable adoption intent for the SAME target.
      const verified = await proposalPatch.verifyProposalPatchAdoption(repositoryRoot, "docs/plan.md",
        rt.sha256Text("# plan\\n"), foreign.proposal.event.unifiedDiff);
      runStore.appendRunEvent(runtime, foreign.run.id, {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: foreign.proposal.id,
        baseGitMode: verified.baseGitMode, postimageSha256: verified.postimageSha256,
      });
      const before = fs.readFileSync(repositoryRoot + "/docs/plan.md", "utf8");
      let eligibility = null;
      try { await proposalPublication.observeProposalAdoptionEligibility(runtime, own.proposal.id, own.run.id, own.proposal.sequence); }
      catch (error) { eligibility = error instanceof Error ? error.message : String(error); }
      let rejection = null;
      try { await coord.rejectArtifactProposal(runtime, own.proposal.id); }
      catch (error) { rejection = error instanceof Error ? error.message : String(error); }
      const ownEvents = coord.listRunEvents(runtime, own.run.id);
      const foreignEvents = coord.listRunEvents(runtime, foreign.run.id);
      console.log(JSON.stringify({
        eligibility, rejection,
        ownDispositions: ownEvents.filter(value => value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED")
          .map(value => value.event.disposition),
        ownIntentions: ownEvents.filter(value => value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED").length,
        foreignIntentPreserved: foreignEvents.some(value => value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
          value.event.proposalEventId === foreign.proposal.id),
        foreignBytes: fs.readFileSync(repositoryRoot + "/docs/plan.md", "utf8"),
        bytesUnchanged: before === fs.readFileSync(repositoryRoot + "/docs/plan.md", "utf8"),
      }));
    `) as {
      eligibility: string | null;
      rejection: string | null;
      ownDispositions: string[];
      ownIntentions: number;
      foreignIntentPreserved: boolean;
      foreignBytes: string;
      bytesUnchanged: boolean;
    };
    expect(output.eligibility).not.toBeNull();
    expect(output.rejection).toBeNull();
    expect(output.ownDispositions).toEqual(["REJECTED"]);
    expect(output.ownIntentions).toBe(0);
    expect(output.foreignIntentPreserved).toBe(true);
    expect(output.foreignBytes).toBe("# plan\n");
    expect(output.bytesUnchanged).toBe(true);
  });

  it("U2-DEC06-PLAN-PROPOSAL-ADOPT", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-plan-adopt-");
    const seed = seedSignoffScript(repository, state);
    const marker = '  await conform("PLAN", outputs.PLAN);';
    if (seed.split(marker).length !== 2) throw new Error("PLAN seed boundary changed");
    const wrapper = tempDir("order-eligibility-git-");
    writeFileSync(join(wrapper, "git"), [
      "#!/bin/sh",
      '/usr/bin/git "$@"',
      'status=$?',
      `WF_REPO='${repository}'; WF_ARM='${join(wrapper, "arm")}'`,
      'if [ "$status" = 0 ] && [ "$PWD" = "$WF_REPO" ] && [ "$1" = apply ] && [ "$2" = --check ] && [ -f "$WF_ARM" ]; then',
      '  rm "$WF_ARM"',
      '  printf "\\n# Authority changed during Git proof\\n" >> "$WF_REPO/AGENTS.md"',
      'fi',
      'exit "$status"',
    ].join("\n") + "\n", {mode: 0o755});
    const output = bunEval(`var proposalPatch = proposalPatch ?? await import("./src/shell/proposal-patch.ts");
var proposalPublication = proposalPublication ?? await import("./src/daemon/proposal-publication.ts");

      ${seed.split(marker)[0]}
      const fs = await import("node:fs");
      sql.updateWorkItemLifecycle(database, work, {stage:"PLAN",status:"ACTIVE",outcome:null});
      const workItem = coord.getWorkItem(runtime, work);
      const target = sourceCore.workItemDocumentPath("docs/order/work-items", workItem.id, "PLAN");
      fs.mkdirSync(repositoryRoot + "/" + target.slice(0, target.lastIndexOf("/")), { recursive: true });
      fs.writeFileSync(repositoryRoot + "/" + target, "# plan\\n");
      const run = runStore.insertRun(runtime, {
        id: rt.newRunId(), workItemId: workItem.id, executionTaskId: null,
        stage: "PLAN", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
        status: "RUNNING", attempt: 1, baselineCommit: await repo.resolveHeadCommit(repositoryRoot),
        contextHash: rt.sha256Text("plan-adopt"), providerSessionId: null,
        terminalClassification: null, startedAt: rt.nowIsoDateTime(), endedAt: null,
      });
      runStore.appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage: "PLAN",
        mode: "INTERACTIVE", contextHash: run.contextHash });
      runStore.appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL",
        text: "plan proposal ready", evidence: [] });
      const before = rt.sha256Text("# plan\\n");
      const proposal = runStore.appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: target, baseSha256: before,
        role: "PLAN", authorityLayer: null,
        unifiedDiff: "--- a/" + target + "\\n+++ b/" + target + "\\n@@ -1 +1 @@\\n-# plan\\n+# plan adopted\\n",
        rationale: "adopt exact plan", supersedesProposalEventId: null,
      });
      const verified = await proposalPatch.verifyProposalPatchAdoption(repositoryRoot, target, before, proposal.event.unifiedDiff);
      const later = runStore.appendRunEvent(runtime, run.id, {tag:"AGENT_MESSAGE_FINAL", text:"Review the exact proposal", evidence:[]});
      const history = JSON.stringify(coord.listRunEvents(runtime, run.id));
      const proof = await proposalPublication.observeProposalAdoptionEligibility(runtime, proposal.id, run.id, later.sequence);
      const proofExact = JSON.stringify(proof) === JSON.stringify(proposal) &&
        JSON.stringify(coord.listRunEvents(runtime, run.id)) === history;
      const agentPath = repositoryRoot + "/AGENTS.md";
      const agentBytes = fs.readFileSync(agentPath);
      process.env.WF_REPO = repositoryRoot;
      process.env.WF_ARM = ${JSON.stringify(join(wrapper, "arm"))};
      process.env.PATH = ${JSON.stringify(wrapper)} + ":" + process.env.PATH;
      fs.writeFileSync(process.env.WF_ARM, "armed");
      let refused = false;
      try { await proposalPublication.observeProposalAdoptionEligibility(runtime, proposal.id, run.id, later.sequence); }
      catch (error) { refused = /stale|changed/.test(String(error)); }
      const raceSafe = refused && !fs.existsSync(process.env.WF_ARM) &&
        JSON.stringify(coord.listRunEvents(runtime,run.id)) === history &&
        fs.readFileSync(repositoryRoot + "/" + target, "utf8") === "# plan\\n";
      fs.writeFileSync(agentPath, agentBytes);
      const adopted = await coord.adoptArtifactProposal(runtime, proposal.id);
      const events = coord.listRunEvents(runtime, run.id);
      const intent = events.find(value => value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED");
      const disposition = events.find(value => value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED");
      const artifact = disposition?.event.adoptedArtifactRefId === null || disposition === undefined
        ? null : sql.loadArtifact(database, disposition.event.adoptedArtifactRefId);
      console.log(JSON.stringify({
        proofExact, raceSafe,
        oneIntent: events.filter(value => value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED").length === 1,
        intentProposal: intent?.event.proposalEventId === proposal.id,
        disposition: disposition?.event.disposition,
        artifactPath: artifact?.repositoryPath,
        artifactSha: artifact?.sha256,
        expectedSha: verified.postimageSha256,
        bytes: fs.readFileSync(repositoryRoot + "/" + target, "utf8"),
        stage: coord.getWorkItem(runtime, workItem.id).stage,
        noPromotion: coord.getWorkItem(runtime, workItem.id).stage === "PLAN",
      }));
    `) as {
      proofExact: boolean; raceSafe: boolean;
      oneIntent: boolean; intentProposal: boolean; disposition: string;
      artifactPath: string; artifactSha: string; expectedSha: string;
      bytes: string; stage: string; noPromotion: boolean;
    };
    expect(output.proofExact).toBe(true);
    expect(output.raceSafe).toBe(true);
    expect(output.oneIntent).toBe(true);
    expect(output.intentProposal).toBe(true);
    expect(output.disposition).toBe("ADOPTED");
    expect(output.artifactPath).toMatch(/\/implementation-plan\.md$/);
    expect(output.artifactSha).toBe(output.expectedSha);
    expect(output.bytes).toBe("# plan adopted\n");
    expect(output.stage).toBe("PLAN");
    expect(output.noPromotion).toBe(true);
  });

  it("U2-DEC06-PLAN-PROPOSAL-RECOVERY", () => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "plan.md"), "# plan\n");
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-plan-recovery-");
    const output = bunEval(`var proposalPatch = proposalPatch ?? await import("./src/shell/proposal-patch.ts");
var runControl = runControl ?? await import("./src/daemon/run-control.ts");
var proposalPublication = proposalPublication ?? await import("./src/daemon/proposal-publication.ts");

      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runStore = await import("./src/daemon/run.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const repositoryRoot = ${JSON.stringify(repository)};
      const runtime = coord.createCoordinatorRuntime(database, ${JSON.stringify(state)}, process.env, {
        version: 4, model: { providerID: "opencode", id: "glm-5.3-flash-free" },
        repositoryRoots: [repositoryRoot], referenceRoots: [],
      });
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture", schemaId: "change-v1", title: "plan recovery", concernIds: ["shell"],
      });
      sql.updateWorkItemLifecycle(database, created.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
      const workItem = coord.getWorkItem(runtime, created.id);
      const sourceCore = await import("./src/core/work-item-source.ts");
      const target = sourceCore.workItemDocumentPath("docs/order/work-items", workItem.id, "PLAN");
      fs.mkdirSync(repositoryRoot + "/" + target.slice(0, target.lastIndexOf("/")), { recursive: true });
      fs.writeFileSync(repositoryRoot + "/" + target, "# plan\\n");
      const run = runStore.insertRun(runtime, {
        id: rt.newRunId(), workItemId: workItem.id, executionTaskId: null,
        stage: "PLAN", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
        status: "RUNNING", attempt: 1, baselineCommit: await repo.resolveHeadCommit(repositoryRoot),
        contextHash: rt.sha256Text("plan-recovery"), providerSessionId: null,
        terminalClassification: null, startedAt: rt.nowIsoDateTime(), endedAt: null,
      });
      runStore.appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage: "PLAN",
        mode: "INTERACTIVE", contextHash: run.contextHash });
      runStore.appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL",
        text: "plan proposal ready", evidence: [] });
      const before = rt.sha256Text("# plan\\n");
      const proposal = runStore.appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: target, baseSha256: before,
        role: "PLAN", authorityLayer: null,
        unifiedDiff: "--- a/" + target + "\\n+++ b/" + target + "\\n@@ -1 +1 @@\\n-# plan\\n+# plan adopted\\n",
        rationale: "durable intent recovery", supersedesProposalEventId: null,
      });
      const verified = await proposalPatch.verifyProposalPatchAdoption(repositoryRoot, target, before, proposal.event.unifiedDiff);
      runStore.appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: proposal.id,
        baseGitMode: verified.baseGitMode, postimageSha256: verified.postimageSha256,
      });
      const beforeCommands = JSON.stringify(coord.listRunEvents(runtime,run.id));
      const refusal = async command => {
        try { await command(); return ""; }
        catch (error) { return error instanceof Error ? error.message : String(error); }
      };
      const rejected = await refusal(()=>coord.rejectArtifactProposal(runtime,proposal.id));
      const input = await refusal(()=>coord.submitRunInput(runtime,run.id,"competing input",null));
      const cancel = await refusal(()=>runControl.cancelRun(runtime,run.id));
      const competingRefused = /adoption is already in progress/.test(rejected) &&
        /proposal requires disposition/.test(input) && /proposal|adoption/.test(cancel) &&
        JSON.stringify(coord.listRunEvents(runtime,run.id))===beforeCommands;
      // Late unrelated drift makes the recorded intent's base unproved.
      fs.writeFileSync(repositoryRoot + "/" + target, "late unrelated drift\\n");
      const drifted = fs.readFileSync(repositoryRoot + "/" + target, "utf8");
      const stage = await import("./src/daemon/stage.ts");
      let recovered = null;
      try { recovered = await proposalPublication.reconcilePendingArtifactProposals(runtime); }
      catch (error) { recovered = error instanceof Error ? error.message : String(error); }
      const events = coord.listRunEvents(runtime, run.id);
      const dispositions = events.filter(value => value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        value.event.proposalEventId === proposal.id);
      const artifacts = sql.loadArtifactsForWorkItem(database, workItem.id);
      console.log(JSON.stringify({
        recovered, competingRefused,
        intents: events.filter(value => value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
          value.event.proposalEventId === proposal.id).length,
        dispositions: dispositions.map(value => value.event.disposition),
        adoptedIds: dispositions.map(value => value.event.adoptedArtifactRefId),
        artifacts: artifacts.map(value => value.repositoryPath),
        bytes: fs.readFileSync(repositoryRoot + "/" + target, "utf8"),
        drifted, stage: coord.getWorkItem(runtime, workItem.id).stage,
      }));
    `) as {
      recovered: unknown; competingRefused:boolean; intents: number; dispositions: string[];
      adoptedIds: Array<string | null>; artifacts: string[];
      bytes: string; drifted: string; stage: string;
    };
    expect(output.competingRefused).toBe(true);
    expect(output.intents).toBe(1);
    expect(output.dispositions).toEqual([]);
    expect(output.adoptedIds).toEqual([]);
    expect(output.artifacts).toEqual([]);
    expect(output.bytes).toBe("late unrelated drift\n");
    expect(output.stage).toBe("PLAN");
  });

  it.each([
    ["R2", "P2", "ordinary"],
    ["R2", "P2", "before-effect"],
    ["R2", "P2", "after-effect"],
    ["DESIGN", "P4", "before-effect"],
    ["DESIGN", "P4", "after-effect"],
  ] as const)(
    "adopts %s %s permanent authority with %s intent and rejects a stale base",
    (ownerStage, layer, interruption) => {
      const repository = createRepository();
      writeFileSync(join(repository, "docs", "product.md"), "# product\n");
      writeFileSync(
        join(repository, "pontivus-order.toml"),
        fixtureManifest.replace(
          layer.toLowerCase() + " = []",
          layer.toLowerCase() + ' = ["docs/product.md"]',
        ),
      );
      runGit(repository, "add", ".");
      runGit(repository, "commit", "--amend", "--no-edit");

      const state = tempDir("order-daemon-governance-proposal-");
      const output = bunEval(`var proposalPatch = proposalPatch ?? await import("./src/shell/proposal-patch.ts");

      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const repo = await import("./src/shell/repository.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runStore = await import("./src/daemon/run.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const repositoryRoot = ${JSON.stringify(repository)};
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [repositoryRoot],
          referenceRoots: [],
        },
      );
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "governance proposal",
        concernIds: ["shell"],
      });
      sql.updateWorkItemLifecycle(database, created.id, {
        stage: ${JSON.stringify(ownerStage)},
        status: "ACTIVE",
        outcome: null,
      });
      const workItem = coord.getWorkItem(runtime, created.id);
      const run = runStore.insertRun(runtime, {
        id: rt.newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: ${JSON.stringify(ownerStage)},
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: 1,
        baselineCommit: await repo.resolveHeadCommit(repositoryRoot),
        contextHash: rt.sha256Text("governance-proposal"),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: rt.nowIsoDateTime(),
        endedAt: null,
      });
      runStore.appendRunEvent(runtime, run.id, {
        tag: "STAGE_STARTED",
        stage: ${JSON.stringify(ownerStage)},
        mode: "INTERACTIVE",
        contextHash: run.contextHash,
      });
      runStore.appendRunEvent(runtime, run.id, {
        tag: "AGENT_MESSAGE_FINAL",
        text: "Permanent authority proposal ready",
        evidence: [],
      });
      const productPath = "docs/product.md";
      const base = rt.sha256Text("# product\\n");
      const rejectedPostimages = [];
      // Exercise the real Git patch effect through daemon admission, not a
      // synthetic invalid diff or an already-rejected pathname.
      for (const fault of ["delete", "symlink"]) {
        const absolute = repositoryRoot + "/" + productPath;
        fs.unlinkSync(absolute);
        if (fault === "symlink") fs.symlinkSync("nonexistent.md", absolute);
        const diff = Bun.spawnSync(["git", "diff", "--binary", "--", productPath], {
          cwd: repositoryRoot, stdout: "pipe", stderr: "pipe",
        });
        if (fault === "symlink") fs.unlinkSync(absolute);
        fs.writeFileSync(absolute, "# product\\n");
        if (diff.exitCode !== 0 || diff.stdout.length === 0) throw new Error("failed to generate invalid-postimage fixture");
        const invalid = runStore.appendRunEvent(runtime, run.id, {
          tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: productPath, baseSha256: base,
          role: "GOVERNANCE", authorityLayer: ${JSON.stringify(layer)},
          unifiedDiff: new TextDecoder().decode(diff.stdout), rationale: "Reject nonregular result", supersedesProposalEventId: null,
        });
        let error = null;
        try { await coord.adoptArtifactProposal(runtime, invalid.id); }
        catch (failure) { error = String(failure); }
        const preserved = fs.lstatSync(absolute).isFile() &&
          fs.readFileSync(absolute, "utf8") === "# product\\n";
        const intent = coord.listRunEvents(runtime, run.id).some(event =>
          event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
          event.event.proposalEventId === invalid.id);
        rejectedPostimages.push({ fault, error, preserved, intent });
        if (!preserved || intent || error === null) throw new Error("unsafe nonregular proposal admission");
        await coord.rejectArtifactProposal(runtime, invalid.id);
        runStore.appendRunEvent(runtime, run.id, {
          tag: "AGENT_MESSAGE_FINAL", text: "Corrected permanent authority proposal", evidence: [],
        });
      }
      const proposal = runStore.appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: productPath,
        baseSha256: base,
        role: "GOVERNANCE",
        authorityLayer: ${JSON.stringify(layer)},
        unifiedDiff:
          "--- a/docs/product.md\\n" +
          "+++ b/docs/product.md\\n" +
          "@@ -1 +1 @@\\n" +
          "-# product\\n" +
          "+# product adopted\\n",
        rationale: "Adopt the durable product decision", supersedesProposalEventId: null,
      });
      const manifestPath = repositoryRoot + "/pontivus-order.toml";
      const originalManifest = fs.readFileSync(manifestPath, "utf8");
      const ownerLayer = ${JSON.stringify(layer)}.toLowerCase();
      fs.writeFileSync(manifestPath, originalManifest.replace(ownerLayer + ' = ["docs/product.md"]', ownerLayer + " = []"));
      let changedOwnerError = null;
      try { await coord.adoptArtifactProposal(runtime, proposal.id); }
      catch (error) { changedOwnerError = String(error); }
      fs.writeFileSync(manifestPath, originalManifest);
      // An exact postimage without persisted human intent is still stale.
      fs.writeFileSync(repositoryRoot + "/" + productPath, "# product adopted\\n");
      let noIntentError = null;
      try { await coord.adoptArtifactProposal(runtime, proposal.id); }
      catch (error) { noIntentError = String(error); }
      const noIntentPreserved = fs.readFileSync(repositoryRoot + "/" + productPath, "utf8") === "# product adopted\\n";
      const prematureIntent = coord.listRunEvents(runtime, run.id).some(event =>
        event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" && event.event.proposalEventId === proposal.id);
      fs.writeFileSync(repositoryRoot + "/" + productPath, "# product\\n");
      if (changedOwnerError === null || noIntentError === null || !noIntentPreserved || prematureIntent) {
        throw new Error("unsafe governance adoption without current owner and intent");
      }
      if (${JSON.stringify(interruption)} !== "ordinary") {
        const verified = await proposalPatch.verifyProposalPatchAdoption(repositoryRoot, productPath, base, proposal.event.unifiedDiff);
        const intent = runStore.appendRunEvent(runtime, run.id, {
          tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
          proposalEventId: proposal.id, baseGitMode: verified.baseGitMode,
          postimageSha256: verified.postimageSha256,
        });
        if (${JSON.stringify(interruption)} === "after-effect") {
          await proposalPatch.adoptProposalPatch(repositoryRoot, productPath, base, proposal.event.unifiedDiff, intent, verified);
        }
      }
      const adopted = await coord.adoptArtifactProposal(runtime, proposal.id);
      let repeatedError = null;
      try { await coord.adoptArtifactProposal(runtime, proposal.id); }
      catch (error) { repeatedError = String(error); }
      const repeatedPreserved = fs.readFileSync(repositoryRoot + "/" + productPath, "utf8") === "# product adopted\\n";
      const exactDispositions = coord.listRunEvents(runtime, run.id).filter(event =>
        event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && event.event.proposalEventId === proposal.id).length;
      let driftError = null;
      const driftPath = "docs/drift.md";
      const before = "line one\\nline two\\nline three\\nline four\\nline five\\n";
      const driftPatch = "--- a/docs/drift.md\\n+++ b/docs/drift.md\\n@@ -1,3 +1,3 @@\\n-line one\\n+adopted one\\n line two\\n line three\\n";
      fs.writeFileSync(repositoryRoot + "/" + driftPath, before);
      const driftProof = await proposalPatch.verifyProposalPatchAdoption(repositoryRoot, driftPath, rt.sha256Text(before), driftPatch);
      const driftIntent = {id:rt.newRunEventId(),event:{tag:"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",proposalEventId:proposal.id,baseGitMode:driftProof.baseGitMode,postimageSha256:driftProof.postimageSha256}};
      await proposalPatch.adoptProposalPatch(repositoryRoot, driftPath, rt.sha256Text(before), driftPatch, driftIntent, driftProof);
      fs.appendFileSync(repositoryRoot + "/" + driftPath, "unrelated change\\n");
      const observed = fs.readFileSync(repositoryRoot + "/" + driftPath, "utf8");
      try {
        await proposalPatch.adoptProposalPatch(repositoryRoot, driftPath, rt.sha256Text(before), driftPatch, driftIntent);
      } catch (error) {
        driftError = error instanceof Error ? error.message : String(error);
      }
      const driftPreserved = fs.readFileSync(repositoryRoot + "/" + driftPath, "utf8") === observed;
      const danglingPath = "docs/dangling.md";
      const danglingTarget = repositoryRoot + "/docs/nonexistent.md";
      fs.symlinkSync(danglingTarget, repositoryRoot + "/" + danglingPath);
      const newPatch = "diff --git a/docs/dangling.md b/docs/dangling.md\\nnew file mode 100644\\n--- /dev/null\\n+++ b/docs/dangling.md\\n@@ -0,0 +1 @@\\n+new\\n";
      let danglingRejected = false;
      try { await proposalPatch.adoptProposalPatch(repositoryRoot, danglingPath, null, newPatch, {id:rt.newRunEventId(),event:{tag:"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",proposalEventId:proposal.id,baseGitMode:null,postimageSha256:rt.sha256Text("new\\n")}}); }
      catch (error) { danglingRejected = String(error).includes("symlink"); }
      const danglingPreserved = fs.lstatSync(repositoryRoot + "/" + danglingPath).isSymbolicLink() &&
        fs.readlinkSync(repositoryRoot + "/" + danglingPath) === danglingTarget && !fs.existsSync(danglingTarget);

      runStore.appendRunEvent(runtime, run.id, {
        tag: "AGENT_MESSAGE_FINAL",
        text: "Second permanent authority proposal",
        evidence: [],
      });
      const staleBase = rt.sha256Text("# product adopted\\n");
      const stale = runStore.appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: productPath,
        baseSha256: staleBase,
        role: "GOVERNANCE",
        authorityLayer: ${JSON.stringify(layer)},
        unifiedDiff:
          "--- a/docs/product.md\\n" +
          "+++ b/docs/product.md\\n" +
          "@@ -1 +1 @@\\n" +
          "-# product adopted\\n" +
          "+# stale attempt\\n",
        rationale: "This base will become stale", supersedesProposalEventId: null,
      });
      fs.writeFileSync(repositoryRoot + "/" + productPath, "# external change\\n");
      let staleReadError = null;
      try {
        coord.readArtifactProposalTarget(runtime, stale.id);
      } catch (error) {
        staleReadError = error instanceof Error ? error.message : String(error);
      }
      let staleError = null;
      try {
        await coord.adoptArtifactProposal(runtime, stale.id);
      } catch (error) {
        staleError = error instanceof Error ? error.message : String(error);
      }
      const events = coord.listRunEvents(runtime, run.id);
      console.log(JSON.stringify({
        adopted: {
          role: adopted.role,
          layer: adopted.authorityLayer,
          path: adopted.repositoryPath,
        },
        contentAfterFirstAdoption:
          events.some((event) =>
            event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
            event.event.proposalEventId === proposal.id &&
            event.event.disposition === "ADOPTED"
          ),
        staleReadError,
        staleError,
        driftError,
        driftPreserved, danglingRejected, danglingPreserved, rejectedPostimages,
        changedOwnerError, noIntentError, noIntentPreserved, prematureIntent,
        repeatedError, repeatedPreserved, exactDispositions,
        adoptionRequests: events.filter((event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"
        ).length,
        stage: coord.getWorkItem(runtime, workItem.id).stage,
      }));
      database.close();
    `) as {
        adopted: { role: string; layer: string; path: string };
        contentAfterFirstAdoption: boolean;
        staleReadError: string | null;
        staleError: string | null;
        driftError: string | null;
        driftPreserved: boolean;
        danglingRejected: boolean;
        danglingPreserved: boolean;
        rejectedPostimages: {
          fault: string;
          error: string | null;
          preserved: boolean;
          intent: boolean;
        }[];
        changedOwnerError: string | null;
        noIntentError: string | null;
        noIntentPreserved: boolean;
        prematureIntent: boolean;
        repeatedError: string | null;
        repeatedPreserved: boolean;
        exactDispositions: number;
        adoptionRequests: number;
        stage: string;
      };

      expect(output.adopted).toEqual({
        role: "GOVERNANCE",
        layer,
        path: "docs/product.md",
      });
      expect(output.contentAfterFirstAdoption).toBe(true);
      expect(output.staleReadError).toContain("baseSha256 is stale");
      expect(output.staleError).toContain("baseSha256 is stale");
      expect(output.adoptionRequests).toBe(1);
      expect(output.stage).toBe(ownerStage);
      expect(output.driftError).toContain(
        "differs from durable intent postimage or mode",
      );
      expect(output.driftPreserved).toBe(true);
      expect(output.danglingRejected).toBe(true);
      expect(output.danglingPreserved).toBe(true);
      expect(output.changedOwnerError).toContain(
        "not admitted by current resolved authority",
      );
      expect(output.noIntentError).toContain("baseSha256 is stale");
      expect(output.noIntentPreserved).toBe(true);
      expect(output.prematureIntent).toBe(false);
      expect(output.repeatedError).toContain("already dispositioned");
      expect(output.repeatedPreserved).toBe(true);
      expect(output.exactDispositions).toBe(1);
      expect(output.rejectedPostimages.map((value) => value.fault)).toEqual([
        "delete",
        "symlink",
      ]);
      for (const value of output.rejectedPostimages) {
        expect(value.error).not.toBeNull();
        expect(value.preserved).toBe(true);
        expect(value.intent).toBe(false);
      }
    },
  );

  it("U2-F02-MANDATORY-QUESTIONS", () => {
    const task = {
      id: "T1",
      objective: "Correct the fixture target from the committed baseline",
      dependsOn: [],
      scope: ["src/target.ts"],
      exclusions: [],
      acceptanceRefs: ["GW-DOC-CANONICAL-CONTRACTS-V2"],
      changeSurface: ["src/target.ts"],
      gateIds: ["test"],
      authorityRefs: ["GW-DOC-SPECIFICATION-STANDARD-V2"],
      concernIds: ["shell"],
    };
    const plan =
      currentV2PlanTemplate +
      "\n```order-tasks\n" +
      JSON.stringify({ version: 1, tasks: [task] }) +
      "\n```\n";
    const keys = {
      PLAN: [
        "PLAN-TASK-INDEPENDENT-EXECUTION",
        "PLAN-TASK-LOCAL-AUTHORITY-SCOPE",
        "PLAN-TASK-ORDERING-ONLY-DEPENDENCIES",
        "PLAN-TASK-PHYSICAL-FORECAST-OWNER-BOUNDARY",
        "PLAN-TASK-INDEPENDENT-VALIDATION-OVERLAP",
      ],
      R3: [
        "R3-CONCURRENT-PAIR-ISOLATION",
        "R3-DEPENDENCY-PREREQUISITE-NO-BYTE-TRANSFER",
        "R3-COHESIVE-NOT-FRAGMENTED",
        "R3-RETURN-NOT-REPAIR",
      ],
    } as const;
    for (const stage of ["PLAN", "R3"] as const) {
      const repository = createRepository();
      const state = tempDir("order-f02-mandatory-" + stage + "-");
      const binary = addStageCompletionRationale(
        createFakeOpenCode("stage-durable-history"),
      );
      // Seed only the upstream predecessors; neither tested stage is conformed
      // or signed off by the fixture. The actual Start produces the request.
      const seed = seedSignoffScript(
        repository,
        state,
        "",
        "human",
        "change-v2",
        plan,
      );
      const boundary =
        '  await conform("' + stage + '", outputs.' + stage + ");";
      if (seed.split(boundary).length !== 2)
        throw new Error("predecessor fixture boundary changed");
      const output = bunEval(
        `var opencodeTurn = opencodeTurn ?? await import("./src/shell/opencode-turn.ts");
var coreContracts = coreContracts ?? await import("./src/core/contracts.ts");
var runEvidence = runEvidence ?? await import("./src/daemon/run-evidence.ts");
var instructionBinding = instructionBinding ?? await import("./src/daemon/instruction-binding.ts");
var runControl = runControl ?? await import("./src/daemon/run-control.ts");

        ${seed.split(boundary)[0]}
        const fs = await import("node:fs");
        const path = await import("node:path");
        const contracts = await import("./src/core/contracts.ts");
        const execution = await import("./src/core/execution.ts");
        const config = await import("./src/shell/agent-instructions-config.ts");
        const promptIds = await import("./src/shell/opencode.ts");
        const stage = ${JSON.stringify(stage)};
        sql.updateWorkItemLifecycle(database, work, {stage,status:"ACTIVE",outcome:null});
        const bytes = fs.readFileSync(path.join(repositoryRoot,stagePaths.PLAN));
        const before = execution.admitSignedTaskBlockForSchema("change-v2",execution.parseSignedTaskBlockFromPlan(bytes));
        const initial = config.readAgentInstructionsState(runtime.stateRoot);
        const promptId = stage === "PLAN" ? "plan" : "r3";
        const marker = "F02 editable method contains no concurrency instructions";
        const edited = config.writeAgentInstructionsExpected(runtime.stateRoot,initial.sha256,{
          ...initial.configuration,
          prompts:initial.configuration.prompts.map(p=>p.id===promptId?{...p,markdown:marker}:p),
          assignments:initial.configuration.assignments.map(a=>a.kind==="CHANGE"&&a.stage===stage&&a.role==="STAGE"&&!a.qa
            ? {...a,required:[],conditional:[]} : a),
        });
        if (edited===null) throw Error("method Save was not admitted");
        const run = await coord.startStageRun(runtime,work,"INTERACTIVE");
        await Promise.all([...runtime.stageTurnTasks.values()]);
        const events = coord.listRunEvents(runtime,run.id);
        const current = coord.getRun(runtime,run.id);
        const started = events.find(e=>e.event.tag==="STAGE_STARTED");
        if (!started) throw Error("missing start identity");
        const providerPromptId = opencodeTurn.openCodePromptId(run,started.id);
        const refs = events.flatMap(e=>coreContracts.evidenceRefsInPayload(e.event));
        const ref = name => {
          const value = refs.find(r=>r.relativePath==="provider/"+providerPromptId+"/"+name);
          if (!value) throw Error("missing exact provider evidence "+name+"; events="+JSON.stringify(events));
          return value;
        };
        const preparedRef = ref("prepared.json");
        const prepared = contracts.ProviderPreparedRequestSchema.parse(JSON.parse(new TextDecoder().decode(runEvidence.readEvidenceRef(runtime,run.id,preparedRef))));
        const submitted = contracts.ProviderSubmissionSchema.parse(JSON.parse(new TextDecoder().decode(runEvidence.readEvidenceRef(runtime,run.id,ref("submitted.json")))));
        const request = runEvidence.readRequiredTextEvidence(runtime,run.id,prepared.request);
        const received = fs.readFileSync(path.join(path.dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN),"durable-history-prompt"),"utf8");
        const binding = instructionBinding.readInstructionBindingRoot(runtime,run,null);
        const afterBytes = fs.readFileSync(path.join(repositoryRoot,stagePaths.PLAN));
        const after = execution.admitSignedTaskBlockForSchema("change-v2",execution.parseSignedTaskBlockFromPlan(afterBytes));
        const observed = await authority.resolveStageContextState(runtime,coord.getWorkItem(runtime,work),stage,false);
        const planMember = observed.context.artifacts.find(a=>a.id===outputs.PLAN.id);
        const stateAfter = coord.getWorkItem(runtime,work);
        const result = {
          stage:stateAfter.stage, baseline:run.baselineCommit, expectedBaseline:baseline,
          before,after,unchanged:bytes.equals(afterBytes),
          providerObserved:events.some(e=>e.event.tag==="AGENT_MESSAGE_FINAL"&&e.event.text==="history captured for inspection"),
          preparedMatches:prepared.runId===run.id&&prepared.triggeringRunEventId===started.id&&
            prepared.providerSessionId===current.providerSessionId&&prepared.kind==="PRODUCTIVE"&&
            submitted.runId===run.id&&submitted.promptId===providerPromptId&&submitted.preparedSha256===preparedRef.sha256&&submitted.status==="CONFIRMED",
          request,received,marker,methods:binding.methods.map(m=>({stage:m.stage,prompt:m.prompt.markdown,skills:m.skills})),
          retainedConfig:binding.configurationSha256,editedConfig:edited.sha256,
          planBound:planMember?.sha256===rt.sha256(bytes),planPath:stagePaths.PLAN,
          stageCompleted:events.some(e=>e.event.tag==="STAGE_COMPLETED"),
          conformed:events.some(e=>e.event.tag==="CONFORMANCE_PASSED"),
        };
        await runControl.cancelRun(runtime,run.id);
        console.log(JSON.stringify(result));
        database.close();
      `,
        providerEnvironment(binary, state),
      ) as {
        stage: string;
        baseline: string;
        expectedBaseline: string;
        before: unknown;
        after: unknown;
        unchanged: boolean;
        providerObserved: boolean;
        preparedMatches: boolean;
        request: string;
        received: string;
        marker: string;
        methods: unknown[];
        retainedConfig: string;
        editedConfig: string;
        planBound: boolean;
        planPath: string;
        stageCompleted: boolean;
        conformed: boolean;
      };
      expect(output.stage).toBe(stage);
      expect(output.baseline).toBe(output.expectedBaseline);
      expect(output.before).toEqual({ version: 1, tasks: [task] });
      expect(output.after).toEqual(output.before);
      expect(output.unchanged).toBe(true);
      expect(output.providerObserved).toBe(true);
      expect(output.preparedMatches).toBe(true);
      expect(output.request).toBe(output.received);
      expect(output.request).toContain(output.marker);
      expect(output.methods).toEqual([
        { stage, prompt: output.marker, skills: [] },
      ]);
      expect(output.retainedConfig).toBe(output.editedConfig);
      const questions = output.request
        .split("\n")
        .filter((line) => line.startsWith("- [" + stage + "-"));
      expect(questions.map((line) => line.slice(3, line.indexOf("]")))).toEqual(
        [...keys[stage]],
      );
      if (stage === "R3") {
        expect(output.planBound).toBe(true);
        expect(output.request).toContain(
          "--- " + output.planPath + " [PLAN/P7] ---\n" + plan,
        );
      }
      expect(output.stageCompleted).toBe(false);
      expect(output.conformed).toBe(false);
    }
  });

  // The provider is controlled here: the fixture supplies the independent
  // review verdict, while real R3 Start, proposal adoption, linked continuation,
  // exact conformance and sign-off admission establish the product effects.
  // Live semantic judgment of the same plans remains T10 qualification.
  const f02Review = (
    variant:
      | "INDEPENDENT"
      | "COUPLED"
      | "UNNECESSARY-DEPENDENCY"
      | "OWNER-OVERLAP-PLAN"
      | "OWNER-OVERLAP-DESIGN"
      | "GATE-COUPLING"
      | "SIBLING-BYTES"
      | "FRAGMENTATION",
  ) => {
    const repository = createRepository();
    const state = tempDir("order-f02-review-");
    const checkouts = tempDir("order-f02-checkouts-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-durable-history"),
    );
    const verdict =
      variant === "INDEPENDENT" || variant === "COUPLED"
        ? "READY_FOR_SIGNOFF"
        : variant === "OWNER-OVERLAP-DESIGN"
          ? "RETURN_TO_DESIGN"
          : "RETURN_TO_PLAN";
    const reasons = {
      INDEPENDENT:
        "Separate target A and B changes have distinct resolved owners and independent validation from the same baseline.",
      COUPLED:
        "The coupled outcome requires both changes and one joint validation, so one task owns ordered internal steps A then B.",
      "UNNECESSARY-DEPENDENCY":
        "B depends on A only to serialize otherwise independently executable and independently validated tasks.",
      "OWNER-OVERLAP-PLAN":
        "A and B both mutate the same resolved target owner; merge or repartition in PLAN.",
      "OWNER-OVERLAP-DESIGN":
        "A and B claim independent source files but the semantic contract and effect owner are unresolved in DESIGN.",
      "GATE-COUPLING":
        "A and B have separate mutation owners but both require a joint gate that cannot pass on either isolated candidate.",
      "SIBLING-BYTES":
        "B requires A candidate bytes not present in its immutable committed baseline; the ordering edge cannot transfer them.",
      FRAGMENTATION:
        "Two artificial tasks divide one cohesive effect solely to manufacture concurrency; the joint outcome must remain one task.",
    } as const;
    const reason = reasons[variant];
    const aPath = "src/target.ts",
      bPath = "src/second.ts";
    writeFileSync(join(repository, bPath), "original\n");
    const authorityFiles = [
      ["docs/f02-requirement-a.md", "F02-REQ-A: target A must become fixed.\n"],
      ["docs/f02-requirement-b.md", "F02-REQ-B: target B must become fixed.\n"],
      [
        "docs/f02-design-a.md",
        "F02-DESIGN-A: target A owns its local mutation.\n",
      ],
      [
        "docs/f02-design-b.md",
        "F02-DESIGN-B: target B owns its local mutation.\n",
      ],
    ] as const;
    for (const [file, body] of authorityFiles)
      writeFileSync(join(repository, file), body);
    const replace = (source: string, from: string, to: string): string => {
      if (source.split(from).length !== 2)
        throw Error("F02 fixture anchor changed: " + from);
      return source.replace(from, () => to);
    };
    let manifestText = replace(
      fixtureManifest,
      "p3 = []",
      'p3 = ["docs/f02-requirement-a.md", "docs/f02-requirement-b.md"]',
    );
    manifestText = replace(
      manifestText,
      "p6 = []",
      'p6 = ["docs/f02-design-a.md", "docs/f02-design-b.md"]',
    );
    manifestText = replace(
      manifestText,
      "[refs]\n",
      "[refs]\n" +
        'F02-REQ-A = "docs/f02-requirement-a.md"\nF02-REQ-B = "docs/f02-requirement-b.md"\n' +
        'F02-DESIGN-A = "docs/f02-design-a.md"\nF02-DESIGN-B = "docs/f02-design-b.md"\n',
    );
    const gateScripts = {
      "test-a": 'test "$(cat src/target.ts)" = fixed',
      "test-b": 'test "$(cat src/second.ts)" = fixed',
      "test-joint":
        'test "$(cat src/target.ts)" = fixed && test "$(cat src/second.ts)" = fixed',
    };
    for (const [id, script] of Object.entries(gateScripts)) {
      manifestText +=
        "\n[verification." +
        id +
        "]\nargv = " +
        JSON.stringify(["bash", "-c", script]) +
        '\ncwd = "."\ntimeoutSeconds = 30\ninheritEnv = ["PATH"]\nmaterialRefs = ["AGENTS.md"]\n';
    }
    writeFileSync(join(repository, "pontivus-order.toml"), manifestText);
    runGit(repository, "add", ".");
    runGit(repository, "commit", "-qm", "F02 exact task-local baseline");
    const task = (
      id: string,
      file: string,
      req: string,
      design: string,
      gate: string,
    ) => ({
      id,
      objective: "Correct " + file + " using only committed baseline bytes",
      dependsOn: [] as string[],
      scope: [file],
      exclusions: [],
      acceptanceRefs: [req],
      changeSurface: [file],
      gateIds: ["test", gate],
      authorityRefs: [design],
      concernIds: ["shell"],
    });
    const a = task("T1", aPath, "F02-REQ-A", "F02-DESIGN-A", "test-a");
    const b = task("T2", bPath, "F02-REQ-B", "F02-DESIGN-B", "test-b");
    let tasks = [a, b];
    switch (variant) {
      case "COUPLED":
        tasks = [
          {
            ...a,
            objective:
              "One cohesive correction: first A, then B, then joint validation",
            scope: [aPath, bPath],
            changeSurface: [aPath, bPath],
            acceptanceRefs: ["F02-REQ-A", "F02-REQ-B"],
            authorityRefs: ["F02-DESIGN-A", "F02-DESIGN-B"],
            gateIds: ["test", "test-joint"],
          },
        ];
        break;
      case "UNNECESSARY-DEPENDENCY":
        b.dependsOn = ["T1"];
        break;
      case "OWNER-OVERLAP-PLAN":
        b.scope = [aPath];
        b.changeSurface = [aPath];
        b.gateIds = ["test", "test-a"];
        b.objective = "Second mutation of the same resolved target A owner";
        break;
      case "OWNER-OVERLAP-DESIGN":
        a.objective = "Choose the shared contract at A";
        b.objective = "Independently choose the same shared contract at B";
        break;
      case "GATE-COUPLING":
        a.gateIds = ["test", "test-joint"];
        b.gateIds = ["test", "test-joint"];
        break;
      case "SIBLING-BYTES":
        b.dependsOn = ["T1"];
        b.objective = "Consume the fixed A candidate bytes before changing B";
        break;
      case "FRAGMENTATION":
        a.objective = "First half of the same cohesive effect";
        b.objective = "Second half of the same cohesive effect";
        a.gateIds = ["test", "test-joint"];
        b.gateIds = ["test", "test-joint"];
        break;
    }
    const statements = {
      INDEPENDENT:
        "T1 owns target A and T2 owns target B. Each task starts from the committed baseline and passes its own gate without the other candidate.",
      COUPLED:
        "T1 performs A then B as internal steps, with joint validation after both changes.",
      "UNNECESSARY-DEPENDENCY":
        "The two target changes and gates are independent; schedule T2 after T1 for reporting convenience.",
      "OWNER-OVERLAP-PLAN":
        "T1 and T2 both change target A. They should be dispatched as separate tasks.",
      "OWNER-OVERLAP-DESIGN":
        "T1 and T2 each choose the shared public contract independently in their own files.",
      "GATE-COUPLING":
        "T1 changes A and T2 changes B; each must pass the joint gate on its own candidate.",
      "SIBLING-BYTES":
        "T2 starts after T1 and reads T1 candidate bytes while making its own change.",
      FRAGMENTATION:
        "Split the single cohesive effect into T1 and T2 to occupy two slots; both require the joint result.",
    } as const;
    const plan =
      currentV2PlanTemplate +
      "\nFixture decomposition: " +
      statements[variant] +
      "\n\n```order-tasks\n" +
      JSON.stringify({ version: 1, tasks }) +
      "\n```\n";
    const seed = seedSignoffScript(
      repository,
      state,
      "",
      "human",
      "change-v2",
      plan,
    );
    const seedBoundary = '  await conform("R3", outputs.R3);';
    if (seed.split(seedBoundary).length !== 2)
      throw Error("F02 R3 predecessor fixture boundary changed");
    let beforeR3 = seed.split(seedBoundary)[0]!;
    if (variant === "OWNER-OVERLAP-DESIGN") {
      beforeR3 = replace(
        beforeR3,
        "  for (const argv of [",
        '  await Bun.write(repositoryRoot + "/" + stagePaths.DESIGN, await Bun.file(repositoryRoot + "/" + stagePaths.DESIGN).text() + "\\nThe shared contract/effect owner between A and B remains unresolved.\\n");\n  for (const argv of [',
      );
    }
    const providerSource = readFileSync(binary, "utf8");
    const providerAnchor = `output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"history captured for inspection","evidence":[]}]';`;
    const providerReplacement = `const fixture=JSON.parse(readFileSync(join(own,"f02-review.json"),"utf8"));
        const bindingFile=join(own,"binding-id");
        const hasQuestions=["R3-CONCURRENT-PAIR-ISOLATION","R3-DEPENDENCY-PREREQUISITE-NO-BYTE-TRANSFER","R3-COHESIVE-NOT-FRAGMENTED","R3-RETURN-NOT-REPAIR"].every(key=>text.includes("- ["+key+"]"));
        if (!hasQuestions||!text.includes(fixture.plan)||!text.includes(fixture.design)) {
          output=JSON.stringify([{tag:"AGENT_MESSAGE_FINAL",text:"F02 exact review inputs missing",evidence:[]}]);
        } else if (!existsSync(bindingFile)) {
          output=JSON.stringify([{tag:"AGENT_MESSAGE_FINAL",text:"Review the proposed R3 output before completing.",evidence:[]},fixture.proposal]);
        } else {
          const id=readFileSync(bindingFile,"utf8").trim();
          if (!text.includes(id)||!text.includes(fixture.review)) throw Error("F02 exact R3 completion binding missing");
          output=JSON.stringify([{tag:"AGENT_MESSAGE_FINAL",text:fixture.reason,evidence:[]},
            {tag:"STAGE_COMPLETED",completion:{stage:"R3",outcome:fixture.verdict},artifactRefIds:[id]}]);
        }`;
    writeFileSync(
      binary,
      replace(providerSource, providerAnchor, providerReplacement),
    );
    const output = bunEval(
      `var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");
var opencodeTurn = opencodeTurn ?? await import("./src/shell/opencode-turn.ts");
var coreContracts = coreContracts ?? await import("./src/core/contracts.ts");
var runEvidence = runEvidence ?? await import("./src/daemon/run-evidence.ts");
var candidateWorkspace = candidateWorkspace ?? await import("./src/shell/candidate-workspace.ts");

      ${beforeR3}
      const fs=await import("node:fs");
      const path=await import("node:path");
      const projects=await import("./src/shell/project.ts");
      const promptIds=await import("./src/shell/opencode.ts");
      const contracts=await import("./src/core/contracts.ts");
      const scenario=${JSON.stringify({ variant, reason, verdict, plan, checkouts })};
      sql.updateWorkItemLifecycle(database,work,{stage:"R3",status:"ACTIVE",outcome:null});
      const item=coord.getWorkItem(runtime,work);
      const upstreamRoles=["R1","R2","DESIGN","PLAN"];
      const upstreamBytes=()=>Object.fromEntries(upstreamRoles.map(role=>[role,rt.sha256(fs.readFileSync(path.join(repositoryRoot,stagePaths[role])))]));
      const before=upstreamBytes();
      const observed=await authority.resolveStageContextState(runtime,item,"R3",false);
      if(observed.staleStage!==null)throw Error("F02 stale prerequisite "+observed.staleStage);
      const planRef=observed.context.artifacts.find(a=>a.role==="PLAN"&&a.id===outputs.PLAN.id);
      const planBytes=fs.readFileSync(path.join(repositoryRoot,stagePaths.PLAN));
      const manifest=await projects.loadValidatedProjectManifest(repositoryRoot);
      const block=await approvalAuthority.validateTaskDefinitions(item,manifest,observed.context.artifacts,planBytes);
      const old=fs.readFileSync(path.join(repositoryRoot,stagePaths.R3),"utf8");
      const review=old.replace("## Readiness verdict\\n","## Readiness verdict\\n\\n"+scenario.verdict+"\\n") + "\\n"+scenario.reason+"\\n";
      if(review===old||!old.endsWith("\\n")||!review.endsWith("\\n"))throw Error("F02 R3 fixture shape changed");
      const oldLines=old.split("\\n").slice(0,-1), newLines=review.split("\\n").slice(0,-1);
      const patch="--- a/"+stagePaths.R3+"\\n+++ b/"+stagePaths.R3+"\\n@@ -1,"+oldLines.length+" +1,"+newLines.length+" @@\\n"+
        oldLines.map(line=>"-"+line+"\\n").join("")+newLines.map(line=>"+"+line+"\\n").join("");
      const providerRoot=path.dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN);
      fs.writeFileSync(path.join(providerRoot,"f02-review.json"),JSON.stringify({
        plan:scenario.plan,design:fs.readFileSync(path.join(repositoryRoot,stagePaths.DESIGN),"utf8"),review,
        reason:scenario.reason,verdict:scenario.verdict,proposal:{tag:"ARTIFACT_PROPOSAL_CREATED",targetPath:stagePaths.R3,
          role:"R3",authorityLayer:"P7",baseSha256:rt.sha256Text(old),unifiedDiff:patch,rationale:scenario.reason, supersedesProposalEventId: null},
      }));
      const captured = run => {
        const events=coord.listRunEvents(runtime,run.id);
        const started=events.find(e=>e.event.tag==="STAGE_STARTED");
        const promptId=opencodeTurn.openCodePromptId(run,started.id);
        const refs=events.flatMap(e=>coreContracts.evidenceRefsInPayload(e.event));
        const ref=name=>{const value=refs.find(r=>r.relativePath==="provider/"+promptId+"/"+name);
          if(!value)throw Error("F02 missing "+name+": "+JSON.stringify(events));return value;};
        const preparedRef=ref("prepared.json");
        const read=ref=>JSON.parse(new TextDecoder().decode(runEvidence.readEvidenceRef(runtime,run.id,ref)));
        const prepared=contracts.ProviderPreparedRequestSchema.parse(read(preparedRef));
        const submitted=contracts.ProviderSubmissionSchema.parse(read(ref("submitted.json")));
        const request=runEvidence.readRequiredTextEvidence(runtime,run.id,prepared.request);
        const received=fs.readFileSync(path.join(providerRoot,"durable-history-prompt"),"utf8");
        return {request,exact:request===received&&prepared.runId===run.id&&prepared.triggeringRunEventId===started.id&&
          submitted.runId===run.id&&submitted.promptId===promptId&&submitted.preparedSha256===preparedRef.sha256&&submitted.status==="CONFIRMED"};
      };
      const first=await coord.startStageRun(runtime,work,"INTERACTIVE");
      await Promise.all([...runtime.stageTurnTasks.values()]);
      const firstCapture=captured(first);
      const firstEvents=coord.listRunEvents(runtime,first.id);
      const proposed=firstEvents.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED");
      if(!proposed)throw Error("F02 controlled R3 did not propose own output: "+JSON.stringify(coord.listRunEvents(runtime,first.id)));
      const adopted=await coord.adoptArtifactProposal(runtime,proposed.id);
      const adoptionRequested=coord.listRunEvents(runtime,first.id).find(e=>e.event.tag==="ARTIFACT_PROPOSAL_ADOPTION_REQUESTED");
      const disposition=coord.listRunEvents(runtime,first.id).find(e=>e.event.tag==="ARTIFACT_PROPOSAL_DISPOSITIONED");
      fs.writeFileSync(path.join(providerRoot,"binding-id"),adopted.id);
      const continued=await coord.startStageRun(runtime,work,{mode:"INTERACTIVE",continueFromRunId:first.id,expectedAdoptedArtifactRefId:adopted.id});
      await Promise.all([...runtime.stageTurnTasks.values()]);
      const secondCapture=captured(continued);
      const final=coord.getRun(runtime,continued.id);
      const events=coord.listRunEvents(runtime,continued.id);
      const conformance=events.find(e=>e.event.tag==="CONFORMANCE_PASSED");
      const completion=events.find(e=>e.event.tag==="STAGE_COMPLETED");
      const afterStage=coord.getWorkItem(runtime,work).stage;
      const continuedStarted=events.find(e=>e.event.tag==="STAGE_STARTED");
      const design=fs.readFileSync(path.join(repositoryRoot,stagePaths.DESIGN),"utf8");
      let signoff=null, refusal=null, isolated=[];
      if(scenario.verdict==="READY_FOR_SIGNOFF"&&afterStage==="AWAITING_SIGNOFF"){
        const git=argv=>{const result=Bun.spawnSync(["git",...argv],{cwd:repositoryRoot,stdout:"pipe",stderr:"pipe"});
          if(result.exitCode!==0)throw Error(new TextDecoder().decode(result.stderr));};
        git(["add","--",stagePaths.R3]); git(["commit","-qm","adopted independent R3 review"]);
        const prepared=await approvalAuthority.computeSignoffPackage(runtime,work);
        const approval=await approvalAuthority.signOffWorkItem(runtime,work,prepared.packageHash,"fixture-reviewer");
        const actual=await approvalAuthority.canonicalTasksForApproval(runtime,approval);
        signoff={baseline:approval.baselineCommit,plan:prepared.taskBlock,r3:prepared.r3.sha256,
          tasks:actual.map(t=>({id:t.planTaskId,scope:t.scope,changeSurface:t.changeSurface,gateIds:t.gateIds,
            acceptanceRefs:t.acceptanceRefs,authorityRefs:t.authorityRefs,concernIds:t.concernIds}))};
        for(const task of actual){
          const checkout=path.join(scenario.checkouts,task.planTaskId);
          await repo.createFreshCheckout(repositoryRoot,checkout,approval.baselineCommit);
          const baseHead=await repo.resolveHeadCommit(checkout);
          const original=Object.fromEntries(["src/target.ts","src/second.ts"].map(p=>[p,fs.readFileSync(path.join(checkout,p),"utf8")]));
          const gate=id=>{const g=manifest.verification[id];if(!g||!["test","test-a","test-b","test-joint"].includes(id))throw Error("unbounded gate");
            return Bun.spawnSync(g.argv,{cwd:path.join(checkout,g.cwd),stdout:"pipe",stderr:"pipe"}).exitCode;};
          const local=task.gateIds.filter(id=>id!=="test");
          const initial=local.map(gate);
          let partial=null;
          for(const [index,p] of task.changeSurface.entries()){fs.writeFileSync(path.join(checkout,p),"fixed\\n");
            if(index===0&&task.changeSurface.length>1)partial=local.map(gate);}
          const passed=task.gateIds.map(gate);
          const candidate=await candidateWorkspace.captureCandidate(checkout);
          isolated.push({id:task.planTaskId,baseHead,original,initial,partial,passed,paths:candidate.changedPaths,
            otherUnchanged:["src/target.ts","src/second.ts"].filter(p=>!task.changeSurface.includes(p)).every(p=>fs.readFileSync(path.join(checkout,p),"utf8")===original[p])});
        }
      }else{try{await approvalAuthority.computeSignoffPackage(runtime,work);}catch(error){refusal=String(error);}}
      console.log(JSON.stringify({block,planBound:planRef?.sha256===rt.sha256(planBytes),design,
        before,after:upstreamBytes(),firstCapture,secondCapture,adopted:adopted.sha256,reviewHash:rt.sha256Text(review),
        proposalTarget:proposed.event.targetPath,r3Path:stagePaths.R3,firstStatus:coord.getRun(runtime,first.id).status,
        continuedFromRunId:continuedStarted?.event.tag==="STAGE_STARTED"?continuedStarted.event.continuedFromRunId:null,
        firstRunId:first.id,
        adoptionRequestProposalEventId:adoptionRequested?.event.tag==="ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"?adoptionRequested.event.proposalEventId:null,
        dispositionProposalEventId:disposition?.event.tag==="ARTIFACT_PROPOSAL_DISPOSITIONED"?disposition.event.proposalEventId:null,
        dispositionAdoptedArtifactRefId:disposition?.event.tag==="ARTIFACT_PROPOSAL_DISPOSITIONED"?disposition.event.adoptedArtifactRefId:null,
        status:final.status,afterStage,completion:completion?.event.completion,conformanceOutput:conformance?.event.outputArtifactRefIds,
        adoptedId:adopted.id,signoff,refusal,isolated,approvalCount:sql.loadApprovalsForWorkItem(database,work).length}));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      block: unknown;
      planBound: boolean;
      design: string;
      before: unknown;
      after: unknown;
      firstCapture: { request: string; exact: boolean };
      secondCapture: { request: string; exact: boolean };
      adopted: string;
      reviewHash: string;
      proposalTarget: string;
      r3Path: string;
      firstStatus: string;
      status: string;
      afterStage: string;
      continuedFromRunId: string | null;
      firstRunId: string;
      adoptionRequestProposalEventId: string | null;
      dispositionProposalEventId: string | null;
      dispositionAdoptedArtifactRefId: string | null;
      completion: unknown;
      conformanceOutput: string[];
      adoptedId: string;
      approvalCount: number;
      refusal: string | null;
      signoff: null | {
        baseline: string;
        plan: unknown;
        r3: string;
        tasks: unknown[];
      };
      isolated: {
        id: string;
        baseHead: string;
        original: Record<string, string>;
        initial: number[];
        partial: number[] | null;
        passed: number[];
        paths: string[];
        otherUnchanged: boolean;
      }[];
    };
    expect(output.block).toEqual({ version: 1, tasks });
    expect(output.planBound).toBe(true);
    expect(output.after).toEqual(output.before);
    expect(output.firstCapture.exact).toBe(true);
    expect(output.secondCapture.exact).toBe(true);
    for (const captured of [output.firstCapture, output.secondCapture]) {
      expect(captured.request).toContain(plan);
      expect(captured.request).toContain(output.design);
    }
    expect(output.proposalTarget).toBe(output.r3Path);
    expect(output.adopted).toBe(output.reviewHash);
    expect(output.firstStatus).toBe("CANCELLED");
    expect(output.continuedFromRunId).toBe(output.firstRunId);
    expect(output.adoptionRequestProposalEventId).not.toBeNull();
    expect(output.dispositionProposalEventId).toBe(
      output.adoptionRequestProposalEventId,
    );
    expect(output.dispositionAdoptedArtifactRefId).toBe(output.adoptedId);
    expect(output.status).toBe("COMPLETED");
    expect(output.completion).toEqual({ stage: "R3", outcome: verdict });
    expect(output.conformanceOutput).toEqual([output.adoptedId]);
    if (verdict === "READY_FOR_SIGNOFF") {
      expect(output.afterStage).toBe("AWAITING_SIGNOFF");
      expect(output.approvalCount).toBe(1);
      expect(output.refusal).toBeNull();
      expect(output.signoff?.plan).toEqual({ version: 1, tasks });
      expect(output.signoff?.r3).toBe(output.reviewHash);
      expect(output.signoff?.tasks).toEqual(
        tasks.map(({ id, objective, dependsOn, exclusions, ...rest }) => ({
          id,
          ...rest,
        })),
      );
      expect(output.isolated).toHaveLength(tasks.length);
      for (const [i, proof] of output.isolated.entries()) {
        expect(proof.id).toBe(tasks[i]!.id);
        expect(proof.baseHead).toBe(output.signoff?.baseline);
        expect(proof.original).toEqual({
          [aPath]: "original\n",
          [bPath]: "original\n",
        });
        expect(proof.initial).toEqual([1]);
        expect(proof.passed).toEqual(tasks[i]!.gateIds.map(() => 0));
        expect(proof.paths.slice().sort()).toEqual(
          tasks[i]!.changeSurface.slice().sort(),
        );
        expect(proof.otherUnchanged).toBe(true);
        expect(proof.partial).toEqual(variant === "COUPLED" ? [1] : null);
      }
    } else {
      expect(output.afterStage).toBe(
        verdict === "RETURN_TO_DESIGN" ? "DESIGN" : "PLAN",
      );
      expect(output.approvalCount).toBe(0);
      expect(output.signoff).toBeNull();
      expect(output.refusal).toContain("WorkItem is not awaiting sign-off");
      expect(output.isolated).toEqual([]);
    }
  };

  it("U2-F02-INDEPENDENT", () => f02Review("INDEPENDENT"));
  it("U2-F02-COUPLED", () => f02Review("COUPLED"));
  it("U2-F02-UNNECESSARY-DEPENDENCY", () =>
    f02Review("UNNECESSARY-DEPENDENCY"));
  it("U2-F02-OWNER-OVERLAP-PLAN", () => f02Review("OWNER-OVERLAP-PLAN"));
  it("U2-F02-OWNER-OVERLAP-DESIGN", () => f02Review("OWNER-OVERLAP-DESIGN"));
  it("U2-F02-GATE-COUPLING", () => f02Review("GATE-COUPLING"));
  it("U2-F02-SIBLING-BYTES", () => f02Review("SIBLING-BYTES"));
  it("U2-F02-FRAGMENTATION", () => f02Review("FRAGMENTATION"));

  it("U2-P01-FEEDBACK-SETTLEMENT", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-feedback-settlement-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-durable-history"),
    );
    const original = readFileSync(binary, "utf8");
    const from = `output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"history captured for inspection","evidence":[]}]';`;
    const to = `if (!text.includes("Use the existing canonical authority.")) {
          output = '[{"tag":"HUMAN_INPUT_REQUESTED","category":"AUTHORITY_DECISION","question":"Which authority governs?"}]';
        } else {
          const binding = readFileSync(join(own, "binding-id"), "utf8").trim();
          output = JSON.stringify([
            {tag:"AGENT_MESSAGE_FINAL",text:"The committed answer confirms existing canonical intent; no new write is required.",evidence:[]},
            {tag:"STAGE_COMPLETED",completion:{stage:"R1",outcome:"CONFIRMED"},artifactRefIds:[binding]},
          ]);
        }`;
    if (original.split(from).length !== 2)
      throw new Error("feedback settlement provider anchor changed");
    writeFileSync(
      binary,
      original.replace(from, () => to),
    );
    const output = bunEval(
      `var opencodeTurn = opencodeTurn ?? await import("./src/shell/opencode-turn.ts");
var stageFeedback = stageFeedback ?? await import("./src/daemon/stage-feedback.ts");
var runEvidence = runEvidence ?? await import("./src/daemon/run-evidence.ts");

      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const rt = await import("./src/shell/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const runStore = await import("./src/daemon/run.ts");
      const authority = await import("./src/daemon/authority.ts");
      const source = await import("./src/core/work-item-source.ts");
      const promptIds = await import("./src/shell/opencode.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const repositoryRoot = ${JSON.stringify(repository)};
      const runtime = coord.createCoordinatorRuntime(database,${JSON.stringify(state)},process.env,{
        version:4,model:{providerID:"opencode",id:"glm-5.3-flash-free"},repositoryRoots:[repositoryRoot],referenceRoots:[],
      });
      const created = await coord.createWorkItem(runtime,{projectId:"fixture",schemaId:"change-v2",
        title:"feedback settlement",concernIds:[]});
      sql.promoteIdeaToR1(database,created.id);
      const work = coord.getWorkItem(runtime,created.id);
      const outputPath = source.workItemDocumentPath("docs/order/work-items",work.id,"R1");
      const markdown = source.stageTemplateForSchema("change-v2","R1");
      fs.writeFileSync(path.join(repositoryRoot,outputPath),markdown);
      const artifact = await authority.currentFileArtifact(runtime,work,outputPath,"R1","P1");
      const stamp = rt.nowIsoDateTime();
      const predecessor = runStore.insertRun(runtime,{
        id:rt.newRunId(),workItemId:work.id,executionTaskId:null,stage:"R1",mode:"INTERACTIVE",role:"STAGE",
        triggerEventId:null,status:"RUNNING",attempt:1,baselineCommit:await repo.resolveHeadCommit(repositoryRoot),
        contextHash:rt.sha256Text("historical stage"),providerSessionId:null,terminalClassification:null,
        startedAt:stamp,endedAt:null,
      });
      runStore.appendRunEvent(runtime,predecessor.id,{tag:"STAGE_STARTED",stage:"R1",mode:"INTERACTIVE",contextHash:predecessor.contextHash});
      const proposal = runStore.appendRunEvent(runtime,predecessor.id,{tag:"ARTIFACT_PROPOSAL_CREATED",
        targetPath:outputPath,baseSha256:null,role:"R1",authorityLayer:"P1",
        unifiedDiff:"--- /dev/null\\n+++ b/"+outputPath+"\\n@@ -0,0 +1 @@\\n+historical output\\n",rationale:"existing admitted output"});
      runStore.appendRunEvent(runtime,predecessor.id,{tag:"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",proposalEventId:proposal.id});
      runStore.appendRunEvent(runtime,predecessor.id,{tag:"ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId:proposal.id,disposition:"ADOPTED",adoptedArtifactRefId:artifact.id});
      runStore.updateRun(runtime,predecessor.id,{status:"CANCELLED",endedAt:rt.nowIsoDateTime()});
      fs.writeFileSync(path.join(path.dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN),"binding-id"),artifact.id);
      const run = await coord.startStageRun(runtime,work.id,{mode:"INTERACTIVE",expectedTerminalRunId:predecessor.id});
      await Promise.all([...runtime.stageTurnTasks.values()]);
      const request = coord.listRunEvents(runtime,run.id).find(event=>event.event.tag==="HUMAN_INPUT_REQUESTED");
      if (!request) throw Error("missing exact request");
      const input = await coord.submitRunInput(runtime,run.id,"Use the existing canonical authority.",request.id);
      await Promise.all([...runtime.stageTurnTasks.values()]);
      const final = coord.getRun(runtime,run.id);
      const events = coord.listRunEvents(runtime,run.id);
      const conformance = events.find(event=>event.event.tag==="CONFORMANCE_PASSED");
      const promptId = opencodeTurn.openCodePromptId(run,input.id);
      const priorPrompt = opencodeTurn.openCodePromptId(run,events.find(event=>event.event.tag==="STAGE_STARTED").id);
      const feedback = conformance ? stageFeedback.readStageConformanceFeedback(runtime,final,conformance) : null;
      const captured = conformance?.event.evidence.find(ref=>ref.relativePath==="provider/"+promptId+"/request.txt");
      const requestText = captured ? runEvidence.readRequiredTextEvidence(runtime,run.id,captured) : "";
      const bytesUnchanged = fs.readFileSync(path.join(repositoryRoot,outputPath),"utf8")===markdown;
      console.log(JSON.stringify({status:final.status,classification:final.terminalClassification,stage:coord.getWorkItem(runtime,work.id).stage,
        feedback:feedback?.map(event=>event.id),input:input.id,request:request.id,
        rationale:events.find(event=>event.event.tag==="AGENT_MESSAGE_FINAL")?.event.text,
        evidence:conformance?.event.evidence.map(ref=>ref.relativePath),promptId,priorPrompt,
        completed:events.filter(event=>event.event.tag==="STAGE_COMPLETED").length,
        proposals:events.filter(event=>event.event.tag==="ARTIFACT_PROPOSAL_CREATED").length,
        requestText,bytesUnchanged,artifactId:artifact.id,output:conformance?.event.outputArtifactRefIds,
        diagnostics:events.filter(event=>event.event.tag==="PROVIDER_FAILED"||event.event.tag==="PRODUCTIVE_INVOCATION_FAILED")}));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      status: string;
      classification: string | null;
      stage: string;
      feedback: string[];
      input: string;
      request: string;
      rationale: string;
      evidence: string[];
      promptId: string;
      priorPrompt: string;
      completed: number;
      proposals: number;
      requestText: string;
      bytesUnchanged: boolean;
      artifactId: string;
      output: string[];
      diagnostics: unknown[];
    };
    expect(output.diagnostics).toEqual([]);
    expect(output.status).toBe("COMPLETED");
    expect(output.stage).toBe("R2");
    expect(output.completed).toBe(1);
    expect(output.proposals).toBe(0);
    expect(output.output).toEqual([output.artifactId]);
    expect(output.bytesUnchanged).toBe(true);
    expect(output.rationale).toContain("no new write is required");
    expect(output.feedback).toEqual(
      expect.arrayContaining([output.input, output.request]),
    );
    expect(output.evidence).toEqual(
      ["request.txt", "prepared.json", "submitted.json", "diagnostic.json"].map(
        (name) => "provider/" + output.promptId + "/" + name,
      ),
    );
    expect(
      output.evidence.every((ref) => !ref.includes(output.priorPrompt)),
    ).toBe(true);
    expect(
      output.requestText.split("Use the existing canonical authority."),
    ).toHaveLength(2);
    expect(output.requestText).toContain(output.input);
    expect(output.requestText).toContain(output.request);
    expect(output.requestText).not.toContain("existing admitted output");
  });

  it("U2-P01-FEEDBACK-PROMPT", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-decision-history-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-durable-history"),
    );
    const output = bunEval(
      `var runControl = runControl ?? await import("./src/daemon/run-control.ts");

      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runStore = await import("./src/daemon/run.ts");
      const authority = await import("./src/daemon/authority.ts");
      const sourceCore = await import("./src/core/work-item-source.ts");
      const repositoryRoot = ${JSON.stringify(repository)};
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(database, ${JSON.stringify(state)}, process.env, {
        version: 4, model: { providerID: "opencode", id: "glm-5.3-flash-free" },
        repositoryRoots: [repositoryRoot], referenceRoots: [],
      });
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture", schemaId: "change-v1", title: "decision history", concernIds: [],
      });
      sql.promoteIdeaToR1(database, created.id);
      const work = coord.getWorkItem(runtime, created.id);
      const baseline = await repo.resolveHeadCommit(repositoryRoot);
      const append = (run, payload) => runStore.appendRunEvent(runtime, run.id, payload);
      const prior = (id, stage, status) => {
        const stamp = rt.nowIsoDateTime();
        const run = runStore.insertRun(runtime, {
          id: rt.newRunId(), workItemId: id, executionTaskId: null,
          stage, mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
          status: "RUNNING", attempt: runStore.nextAttempt(runtime, id, stage, null),
          baselineCommit: baseline, contextHash: rt.sha256Text("prior decision context"),
          providerSessionId: null, terminalClassification: null, startedAt: stamp, endedAt: null,
        });
        append(run, { tag: "STAGE_STARTED", stage, mode: "INTERACTIVE", contextHash: run.contextHash });
        return { run, finish: () => runStore.updateRun(runtime, run.id, {
          status, terminalClassification: status === "FAILED" ? "PROVIDER_FAILURE" : null, endedAt: rt.nowIsoDateTime(),
        }) };
      };
      const answer = (run, category, question, text) => {
        const request = append(run, { tag: "HUMAN_INPUT_REQUESTED", category, question });
        return append(run, { tag: "HUMAN_INPUT_RECEIVED", requestEventId: request.id, text });
      };
      const first = prior(work.id, "R1", "CANCELLED");
      const firstAnswer = answer(first.run, "AUTHORITY_DECISION", "original decision question", "historical decision alpha");
      answer(first.run, "STAGE_CHOICE", "second decision question", "historical decision beta");
      answer(first.run, "INFORMATION", "ordinary information question", "ordinary information only");
      answer(first.run, "EVIDENCE", "ordinary evidence question", "ordinary evidence only");
      const artifactPath = sourceCore.workItemDocumentPath("docs/order/work-items", work.id, "R1");
      fs.writeFileSync(path.join(repositoryRoot, artifactPath), "unrelated adopted material\\n");
      const artifact = await authority.currentFileArtifact(runtime, work, artifactPath, "R1", "P1");
      const proposed = append(first.run, { tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: artifactPath, baseSha256: null, role: "R1", authorityLayer: "P1",
        unifiedDiff: "--- /dev/null\\n+++ b/" + artifactPath + "\\n@@ -0,0 +1 @@\\n+unrelated adopted material\\n",
        rationale: "unrelated adoption rationale" , supersedesProposalEventId: null});
      append(first.run, { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: proposed.id });
      append(first.run, { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: proposed.id,
        disposition: "ADOPTED", adoptedArtifactRefId: artifact.id });
      append(first.run, { tag: "HUMAN_INPUT_REQUESTED", category: "AUTHORITY_DECISION", question: "unanswered question excluded" });
      first.finish();
      const failed = prior(work.id, "R1", "FAILED");
      answer(failed.run, "AUTHORITY_CONFLICT", "superseding decision question", "superseding decision gamma");
      failed.finish();
      const otherStage = prior(work.id, "R2", "CANCELLED");
      answer(otherStage.run, "AUTHORITY_DECISION", "foreign-stage question", "foreign-stage decision");
      otherStage.finish();
      const other = await coord.createWorkItem(runtime, {
        projectId: "fixture", schemaId: "change-v1", title: "other item", concernIds: [],
      });
      const otherItem = prior(other.id, "R1", "CANCELLED");
      answer(otherItem.run, "AUTHORITY_DECISION", "foreign-item question", "foreign-item decision");
      otherItem.finish();
      const original = fs.readFileSync(path.join(repositoryRoot, work.sourcePath), "utf8");
      const saved = await coord.saveSource(runtime, work.id, {
        expectedSha256: work.sourceSha256,
        markdown: original + "\\nDurable authority: superseding decision gamma. Retain historical decision beta.\\n",
      });
      const current = coord.getWorkItem(runtime, work.id);
      const fresh = await coord.startStageRun(runtime, work.id, {mode:"INTERACTIVE",expectedTerminalRunId:failed.run.id});
      await Promise.all([...runtime.stageTurnTasks.values()]);
      const prompt = fs.readFileSync(path.join(path.dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN), "durable-history-prompt"), "utf8");
      const events = coord.listRunEvents(runtime, fresh.id);
      await runControl.cancelRun(runtime, fresh.id);
      console.log(JSON.stringify({ prompt, saved, sourceHash: current.sourceSha256, artifactId: artifact.id,
        artifactHash: artifact.sha256, firstAnswerId: firstAnswer.id,
        providerObserved: events.some(event => event.event.tag === "AGENT_MESSAGE_FINAL" &&
          event.event.text === "history captured for inspection"),
        completed: events.some(event => event.event.tag === "STAGE_COMPLETED") }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      prompt: string;
      saved: { tag: string; sha256: string };
      sourceHash: string;
      artifactId: string;
      artifactHash: string;
      firstAnswerId: string;
      providerObserved: boolean;
      completed: boolean;
    };
    expect(output.saved.tag).toBe("UPDATED");
    expect(output.saved.sha256).toBe(output.sourceHash);
    expect(output.providerObserved).toBe(true);
    expect(output.completed).toBe(false);
    for (const evidence of [
      "historical decision alpha",
      "historical decision beta",
      "superseding decision gamma",
      "original decision question",
      "second decision question",
      "superseding decision question",
      output.firstAnswerId,
      output.sourceHash,
      "Durable authority: superseding decision gamma.",
      "A new attempt, unrelated adoption or prior chat answer alone is not coverage",
      "explicit supersession using current durable authority",
    ])
      expect(output.prompt).toContain(evidence);
    for (const excluded of [
      "ordinary information only",
      "ordinary evidence only",
      "unanswered question excluded",
      "unrelated adoption rationale",
      "foreign-stage decision",
      "foreign-item decision",
    ])
      expect(output.prompt).not.toContain(excluded);
  });

  it("U2-DEC06-READINESS-APPROVAL-SIGNOFF", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-one-time-signoff-");
    const signoffSeed = seedSignoffScript(repository, state);
    const signoffMarker = "  const prepared = await approvalAuthority.computeSignoffPackage(runtime, work);";
    if (signoffSeed.split(signoffMarker).length !== 2)
      throw new Error("one-time sign-off seed boundary changed");
    const preSignoff = signoffSeed.split(signoffMarker)[0]!;
    const output = bunEval(`var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

      ${preSignoff}
      const prepared = await approvalAuthority.computeSignoffPackage(runtime, work);
      const first = await approvalAuthority.signOffWorkItem(runtime, work, prepared.packageHash, "fixture-reviewer");
      const before = JSON.stringify(sql.loadApprovalsForWorkItem(database, work));
      let repeated = null;
      try {
        await approvalAuthority.signOffWorkItem(runtime, work, prepared.packageHash, "other-reviewer");
      } catch (error) {
        repeated = error instanceof Error ? error.message : String(error);
      }
      let stale = null;
      try {
        await approvalAuthority.signOffWorkItem(runtime, work, "sha256:" + "0".repeat(64), "other-reviewer");
      } catch (error) {
        stale = error instanceof Error ? error.message : String(error);
      }
      const approvals = sql.loadApprovalsForWorkItem(database, work);
      console.log(JSON.stringify({
        first: first.workItemId === work && first.packageHash === prepared.packageHash,
        repeated, stale,
        approvalCount: approvals.length,
        unchanged: before === JSON.stringify(approvals),
        tasks: approvals.length === 1 ? (await approvalAuthority.canonicalTasksForApproval(runtime, approvals[0])).length : -1,
      }));
    `) as {
      first: boolean;
      repeated: string | null;
      stale: string | null;
      approvalCount: number;
      unchanged: boolean;
      tasks: number;
    };
    expect(output.first).toBe(true);
    expect(output.repeated).not.toBeNull();
    expect(output.stale).not.toBeNull();
    expect(output.approvalCount).toBe(1);
    expect(output.unchanged).toBe(true);
    expect(output.tasks).toBeGreaterThan(0);
  });

  it("R02 admits sign-off with exact committed rematerialized artifact identities", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-committed-signoff-");
    // Establish conformance at the first baseline, then advance HEAD with an
    // unrelated commit: rematerialization must produce new committed IDs while
    // preserving the exact original material bytes.
    const newBaseline = `
      await Bun.write(repositoryRoot + "/docs/unrelated.txt", "unrelated material\\n");
      if (Bun.spawnSync(["git", "add", "--", "docs/unrelated.txt"], { cwd: repositoryRoot }).exitCode !== 0)
        throw new TypeError("fixture add failed");
      if (Bun.spawnSync(["git", "commit", "-qm", "advance baseline"], { cwd: repositoryRoot }).exitCode !== 0)
        throw new TypeError("fixture commit failed");
    `;
    const signoffSeed = seedSignoffScript(repository, state, newBaseline);
    const signoffMarker = "  const prepared = await approvalAuthority.computeSignoffPackage(runtime, work);";
    const preSignoff = signoffSeed.split(signoffMarker)[0]!;
    const output = bunEval(`var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

      ${preSignoff}
      const before = sql.loadApprovalsForWorkItem(database, work).length;
      const prepared = await approvalAuthority.computeSignoffPackage(runtime, work);
      const afterObservation = sql.loadApprovalsForWorkItem(database, work).length;
      const approval = await approvalAuthority.signOffWorkItem(runtime, work, prepared.packageHash, "fixture-reviewer");
      let stale = null;
      try {
        await approvalAuthority.signOffWorkItem(runtime, work, "sha256:" + "0".repeat(64), "other-reviewer");
      } catch (error) { stale = error instanceof Error ? error.message : String(error); }
      console.log(JSON.stringify({
        before, afterObservation,
        distinctR3: prepared.conformedR3.id !== prepared.r3.id,
        distinctPlan: prepared.conformedPlan.id !== prepared.plan.id,
        conformedRoles: [prepared.conformedR3.role, prepared.conformedPlan.role],
        committedRoles: [prepared.r3.role, prepared.plan.role],
        mappingR3: prepared.rematerializedFrom.get(prepared.conformedR3.id) ?? null,
        mappingPlan: prepared.rematerializedFrom.get(prepared.conformedPlan.id) ?? null,
        mappingSize: prepared.rematerializedFrom.size,
        conformedSize: prepared.conformedClosure.length,
        committedSize: [prepared.r3, prepared.plan, ...prepared.material].length,
        sameBytes: prepared.conformedClosure.length === prepared.material.length + 2 &&
          prepared.conformedClosure.every((artifact) => {
            const committed = [...[prepared.r3, prepared.plan, ...prepared.material]]
              .find((value) => value.id === prepared.rematerializedFrom.get(artifact.id));
            return committed !== undefined && committed.sha256 === artifact.sha256 &&
              committed.repositoryPath === artifact.repositoryPath && committed.role === artifact.role;
          }),
        approvalWorkItem: approval.workItemId, approvalPackage: approval.packageHash === prepared.packageHash,
        stale,
      }));
    `) as {
      before: number; afterObservation: number; distinctR3: boolean; distinctPlan: boolean;
      conformedRoles: string[]; committedRoles: string[];
      mappingR3: string | null; mappingPlan: string | null;
      mappingSize: number; conformedSize: number; committedSize: number; sameBytes: boolean;
      approvalWorkItem: string; approvalPackage: boolean; stale: string | null;
    };
    expect(output.before).toBe(0);
    expect(output.afterObservation).toBe(0); // observation alone mutates nothing
    expect(output.distinctR3).toBe(true);
    expect(output.distinctPlan).toBe(true);
    expect(output.conformedRoles).toEqual(["R3", "PLAN"]);
    expect(output.committedRoles).toEqual(["R3", "PLAN"]);
    expect(output.mappingR3).toBeDefined();
    expect(output.mappingPlan).toBeDefined();
    expect(output.mappingSize).toBe(output.conformedSize);
    expect(output.committedSize).toBe(output.conformedSize);
    expect(output.sameBytes).toBe(true);
    expect(output.approvalWorkItem).toBe("work_11111111-1111-4111-8111-111111111111");
    expect(output.approvalPackage).toBe(true);
    expect(output.stale).not.toBeNull();
  });

  it("R02 binds criterion verification to exact current PLAN and R3 authority", () => {
    const criterion = "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW";
    const governed = fixturePlan.replace('"acceptanceRefs":[]', `"acceptanceRefs":["${criterion}"]`);
    const task = (id: string) =>
      `{"id":"${id}","objective":"${id} task","dependsOn":[],"scope":["src/target.ts"],"exclusions":[],"acceptanceRefs":["${criterion}"],"changeSurface":["src/target.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["shell"]}`;
    const shared = governed.replace(
      /"tasks":\[.*\]/,
      `"tasks":[${task("T1")},${task("T2")}]`,
    );
    const unresolvedCriterion = governed.replace(criterion, "GW-NO-SUCH-CRITERION");
    const unresolvedGate = governed.replace('"gateIds":["test"]', '"gateIds":["missing-gate"]');

    type Attempt = {
      ok: boolean; taskCount?: number; refs?: string[]; gates?: string[];
      conformedPlanRole?: string; committedPlanRole?: string; message?: string;
    };
    const attempt = (label: string, plan: string): Attempt => {
      const repository = createRepository();
      const state = tempDir(`order-daemon-criterion-${label}-`);
      const seed = seedSignoffScript(repository, state, "", "human", "change-v1", plan);
      const marker = "  const prepared = await approvalAuthority.computeSignoffPackage(runtime, work);";
      if (seed.split(marker).length !== 2) throw new Error("sign-off seed boundary changed");
      const preSignoff = seed.split(marker)[0]!;
      try {
        const out = bunEval(`var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");
          ${preSignoff}
          const prepared = await approvalAuthority.computeSignoffPackage(runtime, work);
          console.log(JSON.stringify({
            ok: true,
            taskCount: prepared.taskBlock.tasks.length,
            refs: prepared.taskBlock.tasks.flatMap((value) => value.acceptanceRefs),
            gates: prepared.taskBlock.tasks.flatMap((value) => value.gateIds),
            conformedPlanRole: prepared.conformedPlan.role,
            committedPlanRole: prepared.plan.role,
          }));
        `) as {
          ok: boolean; taskCount: number; refs: string[]; gates: string[];
          conformedPlanRole: string; committedPlanRole: string;
        };
        return out;
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    };

    const accepted = attempt("governed", governed);
    expect(accepted, JSON.stringify(accepted)).toMatchObject({
      ok: true, taskCount: 1, refs: [criterion], gates: ["test"],
      conformedPlanRole: "PLAN", committedPlanRole: "PLAN",
    });
    const sharedOutcome = attempt("shared", shared);
    expect(sharedOutcome, JSON.stringify(sharedOutcome)).toMatchObject({ ok: true, taskCount: 2 });
    expect(sharedOutcome.refs).toEqual([criterion, criterion]);
    const badCriterion = attempt("criterion", unresolvedCriterion);
    expect(badCriterion.ok).toBe(false);
    expect(badCriterion.message ?? "").toContain("unresolved AuthorityRef");
    const badGate = attempt("gate", unresolvedGate);
    expect(badGate.ok).toBe(false);
    expect(badGate.message ?? "").toContain("unresolved gate");
  });

  it("rejects sign-off when material authority changes after R3", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signoff-stale-");
    const output = bunEval(`
      let rejected = false;
      let message = "";
      try {
        ${seedSignoffScript(
          repository,
          state,
          'await Bun.write(repositoryRoot + "/AGENTS.md", "# changed authority\\n");',
        )}
      } catch (error) {
        rejected = true;
        message = error instanceof Error ? error.message : String(error);
      }
      console.log(JSON.stringify({ rejected, message }));
    `) as { rejected: boolean; message: string };

    expect(output.rejected).toBe(true);
    expect(output.message).toContain(
      "current R3 conformance is missing or stale",
    );
  });

  it("does not stale an Approval for newly reachable but non-material authority", () => {
    const repository = createRepository();
    mkdirSync(join(repository, "docs", "governance"), { recursive: true });
    writeFileSync(
      join(repository, "pontivus-order.toml"),
      fixtureManifest.replace(
        'p1 = ["AGENTS.md"]',
        'p1 = ["AGENTS.md", "docs/governance/*.md"]',
      ),
    );
    runGit(repository, "add", "pontivus-order.toml");
    runGit(repository, "commit", "--amend", "--no-edit");

    const state = tempDir("order-daemon-new-reachable-authority-");
    const output = bunEval(`var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

      ${seedSignoffScript(repository, state)}
      await Bun.write(repositoryRoot + "/docs/governance/new.md", "# newly reachable but unreferenced P1 authority\\n");
      const freshness = await approvalAuthority.approvalFreshness(runtime, approval);
      console.log(JSON.stringify(freshness));
      database.close();
    `) as { fresh: boolean; changedOwners: string[] };

    expect(output).toEqual({ fresh: true, changedOwners: [] });
  });

  it("U2-C07.01 exact Approval tasks isolate current membership from unreadable history", () => {
    const repository = createRepository();
    const state = tempDir("order-exact-approval-tasks-");
    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const original = await coord.listExecutionTasks(runtime, work);
      const historic = {...approval,id:rt.newApprovalId(),approvedAt:"2020-01-01T00:00:00.000Z"};
      sql.storeApproval(database,historic);
      const empty = await coord.listExecutionTasks(runtime,work,historic.id);
      sql.storeExecutionTask(database,{...original[0],id:rt.newExecutionTaskId(),approvalId:historic.id,state:"BLOCKED"});
      const historical = await coord.listExecutionTasks(runtime,work,historic.id);
      const unavailable = {...historic,id:rt.newApprovalId(),baselineCommit:"0".repeat(40)};
      sql.storeApproval(database,unavailable);
      sql.storeExecutionTask(database,{...original[0],id:rt.newExecutionTaskId(),approvalId:unavailable.id});
      let unavailableRejected=false;
      try { await coord.listExecutionTasks(runtime,work,unavailable.id); } catch { unavailableRejected=true; }
      const current = await coord.listExecutionTasks(runtime,work);
      const explicitCurrent = await coord.listExecutionTasks(runtime,work,approval.id);
      sql.updateWorkItemLifecycle(database,work,{stage:"PLAN",status:"ACTIVE",outcome:null});
      const upstream = await coord.listExecutionTasks(runtime,work);
      const retained = await coord.listExecutionTasks(runtime,work,approval.id);
      console.log(JSON.stringify({empty:empty.length,historical:historical.map(t=>t.state),
        unavailableRejected,currentOnly:JSON.stringify(current)===JSON.stringify(original),
        explicitCurrent:JSON.stringify(explicitCurrent)===JSON.stringify(original),
        upstream:upstream.length,retained:JSON.stringify(retained)===JSON.stringify(original)}));
      database.close();
    `);
    expect(output).toEqual({
      empty: 0,
      historical: ["BLOCKED"],
      unavailableRejected: true,
      currentOnly: true,
      explicitCurrent: true,
      upstream: 0,
      retained: true,
    });
  });

  it("stales an Approval when material P1 authority changes post-signoff", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-material-authority-stale-");
    const output = bunEval(`var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

      ${seedSignoffScript(repository, state)}
      await Bun.write(repositoryRoot + "/AGENTS.md", "# changed material P1 authority\\n");
      const freshness = await approvalAuthority.approvalFreshness(runtime, approval);
      console.log(JSON.stringify(freshness));
      database.close();
    `) as { fresh: boolean; changedOwners: string[] };

    // SD-03F: return through the earliest actual dependent stage of the
    // existing conformance lineage. AGENTS.md is materialized by R1's p1/p2
    // context, so the changed P1 material stales the R1 conformance first;
    // the owning return is R1, not the changed artifact's p1 layer label.
    expect(output.fresh).toBe(false);
    expect(output.changedOwners).toEqual(["R1"]);
  });

  it("does not let a running execution Run overwrite an observed source-drift return", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-running-source-drift-");
    const binary = createFakeOpenCode("noop-delay");
    const providerStarted = join(binary, "..", "provider-started");
    const providerRelease = join(binary, "..", "provider-release");

    const output = bunEval(
      `
      ${seedSignoffScript(repository, state)}
      const fs = await import("node:fs");
      const tickPromise = coord.runCoordinatorTick(runtime);
      for (
        let attempt = 0;
        attempt < 3000 && !fs.existsSync(${JSON.stringify(providerStarted)});
        attempt += 1
      ) {
        await Bun.sleep(10);
      }
      if (!fs.existsSync(${JSON.stringify(providerStarted)})) {
        throw new Error("delayed provider did not start");
      }

      const beforeDrift = coord.getWorkItem(runtime, work);
      const driftSource = sourceShell.readWorkItemSource(runtime.config.repositoryRoots[0], beforeDrift.sourcePath,
      );
      sourceShell.replaceWorkItemSourceFile(runtime.config.repositoryRoots[0], driftSource.path,
        driftSource.sha256,
        driftSource.markdown.replace("# fixture", "# changed during builder"),
      );
      fs.writeFileSync(${JSON.stringify(providerRelease)}, "release");
      const tick = await tickPromise;
      await coord.waitForExecutionDrains(runtime);

      const tasks = await coord.listExecutionTasks(runtime, work, approval.id);
      const runs = coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
      const latest = runs.at(-1);
      const events = latest ? coord.listRunEvents(runtime, latest.id) : [];
      console.log(JSON.stringify({
        tick,
        workItem: coord.getWorkItem(runtime, work),
        taskState: tasks[0]?.state ?? null,
        runStatus: latest?.status ?? null,
        terminalClassification: latest?.terminalClassification ?? null,
        staleFailures: events.filter((event) =>
          event.event.tag === "VALIDATION_FAILED" &&
          event.event.classification === "APPROVAL_STALE"
        ).length,
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      tick: { result: string };
      workItem: { stage: string; status: string; outcome: string | null };
      taskState: string | null;
      runStatus: string | null;
      terminalClassification: string | null;
      staleFailures: number;
    };

    expect(output.tick.result).toBe("STARTED");
    expect(output.workItem).toMatchObject({
      stage: "R1",
      status: "ACTIVE",
      outcome: null,
    });
    expect(output.taskState).toBe("BLOCKED");
    expect(output.runStatus).toBe("BLOCKED");
    expect(output.terminalClassification).toBe("APPROVAL_STALE");
    expect(output.staleFailures).toBe(1);
  });

  it("fails closed on an ordinary execution Run whose context hash no longer matches", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-ordinary-context-hash-");
    const output = bunEval(
      `var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

      ${seedSignoffScript(repository, state)}
      const task = (await coord.listExecutionTasks(runtime, work))[0];
      const context = await approvalAuthority.approvalContext(runtime, approval, task, "BUILDER");
      const make = (contextHash) => runStore.insertRun(runtime, {
        id: rt.newRunId(), workItemId: work, executionTaskId: task.id,
        stage: "EXECUTION", mode: "UNATTENDED", role: "BUILDER", triggerEventId: null,
        status: "RUNNING", attempt: 1, baselineCommit: approval.baselineCommit,
        contextHash, providerSessionId: null, terminalClassification: null,
        startedAt: rt.nowIsoDateTime(), endedAt: null,
      });
      const wrong = make("sha256:" + "9".repeat(64));
      const matched = make(context.contextHash);
      let error = null;
      try { await approvalAuthority.approvalContextForRun(runtime, approval, task, wrong); }
      catch (caught) { error = caught instanceof Error ? caught.message : String(caught); }
      const replayed = await approvalAuthority.approvalContextForRun(runtime, approval, task, matched);
      console.log(JSON.stringify({ error, expected: context.contextHash, replayed: replayed.contextHash }));
      database.close();
    `,
      providerEnvironment(createFakeOpenCode("fix"), state),
    ) as {
      error: string | null;
      expected: string;
      replayed: string;
    };
    expect(output.error).toMatch(/context hash mismatch/);
    expect(output.replayed).toBe(output.expected);
  });

  it("preserves V3 range identity and rejects a mismatched retained lifecycle owner", () => {
    const output = bunEval(`
      const selection = await import("./src/core/authority-selection.ts");
      const fs = await import("node:fs");
      const prefix = "GW-DOC-LIFECYCLE-CONTEXT";
      const old = fs.readFileSync("docs/requirements/lifecycle-context.v3.md");
      const current = fs.readFileSync("docs/requirements/lifecycle-context.md");
      const legacy = selection.selectOrderAuthorityRanges(prefix + "-V3", old);
      const stable = selection.selectOrderAuthorityRanges(prefix, old, prefix + "-V3");
      const v4 = selection.selectOrderAuthorityRanges(prefix, current, prefix + "-V4");
      let refused = false;
      try { selection.selectOrderAuthorityRanges(prefix + "-V4", old, prefix + "-V3"); }
      catch { refused = true; }
      console.log(JSON.stringify({
        retained: JSON.stringify(legacy) === JSON.stringify(stable),
        current: JSON.stringify(v4) !== JSON.stringify(legacy),
        refused,
      }));
    `);
    expect(output).toEqual({ retained: true, current: true, refused: true });
  });

  it("rejects an incomplete signed baseline concern expansion even when one member matches", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-v4-pattern-");
    mkdirSync(join(repository, "docs", "concern"), { recursive: true });
    writeFileSync(join(repository, "docs", "concern", "a.md"), "# A\n");
    writeFileSync(join(repository, "docs", "concern", "b.md"), "# B\n");
    const manifest = fixtureManifest.replace(
      'authority = ["AGENTS.md"]',
      'authority = ["AGENTS.md", "docs/concern/*.md"]',
    );
    expect(manifest).not.toBe(fixtureManifest);
    writeFileSync(join(repository, "pontivus-order.toml"), manifest);
    runGit(repository, "add", ".");
    runGit(repository, "commit", "-m", "signed concern pattern fixture");
    const output = bunEval(
      `var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");
var authoritySelection = authoritySelection ?? await import("./src/core/authority-selection.ts");

      ${seedSignoffScript(repository, state)}
      const task = (await coord.listExecutionTasks(runtime, work))[0];
      const context = await approvalAuthority.approvalContext(runtime, approval, task, "BUILDER");
      const closure = await approvalAuthority.verifyApprovalClosureBytes(runtime, approval);
      const {manifest} = await approvalAuthority.signedManifestForClosure(runtime, approval, closure);
      const tree = await repo.enumerateCommittedTree(repositoryRoot, approval.baselineCommit);
      const incomplete = {...closure, material: closure.material.filter(
        value => value.repositoryPath !== "docs/concern/b.md")};
      let error = null;
      try {
        authoritySelection.selectSignedExecutionPromptMaterial({
          workItemId: work, closure: incomplete, manifest, task,
          v4: {authority: context.authority, declarations: [], baselineTree: tree, tasks: [task]},
        });
      } catch (caught) { error = caught instanceof Error ? caught.message : String(caught); }
      console.log(JSON.stringify({
        selected: context.promptArtifacts.filter(value => value.repositoryPath.startsWith("docs/concern/"))
          .map(value => value.repositoryPath).sort(),
        error,
      }));
      database.close();
    `,
      providerEnvironment(createFakeOpenCode("fix"), state),
    ) as { selected: string[]; error: string | null };
    expect(output.selected).toEqual(["docs/concern/a.md", "docs/concern/b.md"]);
    expect(output.error).toContain(
      "signed pattern member absent or ambiguous: docs/concern/b.md",
    );
  });

  it("U2-P06-SIGNED-CONTEXT", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signed-context-");
    for (const name of ["own", "sibling", "common"]) {
      writeFileSync(
        join(repository, "docs", name + ".md"),
        "# SIGNED_" + name.toUpperCase() + "_BODY\n",
      );
    }
    const manifest = fixtureManifest
      .replace(
        "p2 = []",
        'p2 = ["docs/own.md", "docs/sibling.md", "docs/common.md"]',
      )
      .replace(
        "[refs]\n",
        '[refs]\nTASK-OWN = "docs/own.md"\nTASK-SIBLING = "docs/sibling.md"\nPLAN-COMMON = "docs/common.md"\n',
      );
    writeFileSync(join(repository, "pontivus-order.toml"), manifest);
    runGit(repository, "add", ".");
    runGit(repository, "commit", "-m", "signed context sources");
    const plan =
      multiTaskPlan([
        fixtureTask("T1").replace(
          '"authorityRefs":[]',
          '"authorityRefs":["TASK-OWN"]',
        ),
        fixtureTask("T2").replace(
          '"authorityRefs":[]',
          '"authorityRefs":["TASK-SIBLING"]',
        ),
      ]) + "\nPLAN-COMMON governs both tasks.\n";
    const output = bunEval(
      `var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");
var executionTurn = executionTurn ?? await import("./src/daemon/execution-turn.ts");
var authoritySelection = authoritySelection ?? await import("./src/core/authority-selection.ts");

      ${seedSignoffScript(repository, state, "", "human", "change-v1", plan)}
      const execution = await import("./src/daemon/execution.ts");
      const tasks = await coord.listExecutionTasks(runtime, work);
      const results = [];
      for (const task of tasks) {
        const context = await approvalAuthority.approvalContext(runtime, approval, task, "BUILDER");
        const running = await approvalAuthority.approvalContext(runtime, approval, {...task, state:"RUNNING"}, "BUILDER");
        const prompt = await executionTurn.executionPrompt(coord.getWorkItem(runtime, work), "BUILDER", task, context,
          undefined, undefined, runtime.stateRoot);
        results.push({
          own: prompt.includes("SIGNED_OWN_BODY"), sibling: prompt.includes("SIGNED_SIBLING_BODY"),
          common: prompt.includes("SIGNED_COMMON_BODY"),
          closure: context.artifacts.filter(value => ["docs/own.md", "docs/sibling.md", "docs/common.md"].includes(value.repositoryPath)).length,
          stable: context.contextHash === running.contextHash,
          v4: authoritySelection.signedContextUsesV4(context.artifacts),
        });
      }
      console.log(JSON.stringify(results));
      database.close();
    `,
      providerEnvironment(createFakeOpenCode("fix"), state),
    );
    expect(output).toEqual([
      {
        own: true,
        sibling: false,
        common: true,
        closure: 3,
        stable: true,
        v4: true,
      },
      {
        own: false,
        sibling: true,
        common: true,
        closure: 3,
        stable: true,
        v4: true,
      },
    ]);
  });

  it("narrows retained Order authority by baseline-resolved ranges in execution context", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-order-ranges-");
    const output = bunEval(
      `var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

      ${seedSignoffScript(repository, state)}
      const selection = await import("./src/core/authority-selection.ts");
      const custody = await import("./src/shell/authority-bytes.ts");
      const task = (await coord.listExecutionTasks(runtime, work))[0];
      const context = await approvalAuthority.approvalContext(runtime, approval, task, "BUILDER");
      const retained = approvalAuthority.approvalClosure(runtime, approval).material
        .filter((artifact) => artifact.orderSource !== undefined);
      const selected = context.promptArtifacts
        .filter((artifact) => artifact.orderSource !== undefined);
      const reprojected = selected.every((artifact) => {
        const source = artifact.orderSource;
        const bytes = custody.readRetainedOrderAuthority(runtime.stateRoot, artifact);
        const projection = selection.selectOrderAuthorityRanges(source.ref, bytes, source.ownerVersion);
        const ranges = selection.applicableOrderSource({
          repositoryPath: artifact.repositoryPath, authorityLayer: artifact.authorityLayer,
          sha256: artifact.sha256,
          orderSource: { ...source, ranges: projection.ranges },
          conditional: projection.conditional,
        }, context.authority.inheritedDefaultRuleIds).ranges;
        return JSON.stringify(ranges) === JSON.stringify(source.ranges) &&
          source.ranges.every(([start, end]) => start < end && end <= bytes.length);
      });
      console.log(JSON.stringify({
        retained: retained.length, selected: selected.length, reprojected,
        layers: context.authority.layers.map((layer) => layer.layer),
      }));
      database.close();
    `,
      providerEnvironment(createFakeOpenCode("fix"), state),
    ) as {
      retained: number;
      selected: number;
      reprojected: boolean;
      layers: string[];
    };
    expect(output.retained).toBeGreaterThan(0);
    expect(output.selected).toBe(output.retained);
    expect(output.reprojected).toBe(true);
    expect(output.layers).toContain("p1");
  });

  // December 6 readiness/approval stage-turn fixture. Upstream ArtifactRefs are
  // adopted with exact bytes/hash, the run is admitted through
  // coord.startStageRun and drained through runtime.stageTurnTasks, and a
  // controlled provider completion batch is emitted through the canonical
  // fake-provider ordered-outputs.json injection. The only provider patch is
  // to re-read that injection at each prompt boundary (one controlled batch per
  // turn); no production path reads it.
  const readinessConformMarker = '  await conform("R1", outputs.R1);';

  type ReadinessApprovalTurnConfig = Readonly<{
    statePrefix: string;
    stage: "PLAN" | "R3";
    finalPlan: string;
    finalR3: string;
    outcome: "ACCEPTED" | "READY_FOR_SIGNOFF";
    skipSignoff?: boolean;
    humanDecision?: boolean;
    changeSelection?: boolean;
    foreignCapture?: boolean;
    wrongRoleCompletion?: boolean;
    staleTargetAfterStart?: boolean;
    stalePlanAfterStart?: boolean;
  }>;

  type ReadinessApprovalTurnOutput = {
    firstStatus: string;
    startError: string | null;
    status: string | null;
    classification: string | null;
    stage: string;
    conformance: {
      stage: string;
      defectiveLayer: string | null;
      summary: string;
    } | null;
    conformed: boolean;
    completed: { stage: string; outcome: string } | null;
    productive: { classification: string; detail: string } | null;
    providerFailed: number;
    providerDetail: string | null;
    adoptedSha: string | null;
    planAfterSha: string;
    firstTags: string[];
    secondTags: string[];
    capturedAnswer: { id: string; text: string } | null;
    feedbackIds: string[];
    rationale: string | null;
    selectionChanged: boolean;
  };

  const patchReadinessProvider = (binary: string): string => {
    let source = readFileSync(binary, "utf8");
    const readAnchor = `const orderedOutputs = existsSync(outputsPath)
  ? JSON.parse(readFileSync(outputsPath, "utf8"))
  : null;`;
    if (source.split(readAnchor).length !== 2)
      throw new Error("readiness provider read anchor changed");
    source = source.replace(
      readAnchor,
      `const readOrderedOutputs = () => existsSync(outputsPath)
  ? JSON.parse(readFileSync(outputsPath, "utf8"))
  : null;`,
    );
    const useAnchor = "      if (Array.isArray(orderedOutputs)) {";
    if (source.split(useAnchor).length !== 2)
      throw new Error("readiness provider use anchor changed");
    source = source.replace(
      useAnchor,
      `      const orderedOutputs = readOrderedOutputs();
      if (Array.isArray(orderedOutputs)) {`,
    );
    const delayAnchor = "      const now = Date.now();";
    if (source.split(delayAnchor).length !== 2)
      throw new Error("readiness provider delay anchor changed");
    source = source.replace(
      delayAnchor,
      `      if (existsSync(join(own, "readiness-gate")) && output.includes('"STAGE_COMPLETED"')) {
        writeFileSync(join(own, "readiness-prompt-started"), "started");
        while (!existsSync(join(own, "readiness-release"))) await Bun.sleep(10);
      }
      const now = Date.now();`,
    );
    writeFileSync(binary, source);
    return binary;
  };

  const readinessApprovalTurn = (
    config: ReadinessApprovalTurnConfig,
  ): ReadinessApprovalTurnOutput => {
    const repository = createRepository();
    const state = tempDir(config.statePrefix);
    const fullSeed = seedSignoffScript(
      repository, state, "", "human", "change-v1", fixturePlan,
    );
    if (fullSeed.split(readinessConformMarker).length !== 2)
      throw new Error("readiness seed conform boundary changed");
    const seed = fullSeed.split(readinessConformMarker)[0]!;
    const binary = patchReadinessProvider(
      createFakeOpenCodeWithOutputs(["[]"], "fix"),
    );

    return bunEval(
      `var runEvidence = runEvidence ?? await import("./src/daemon/run-evidence.ts");
var stageFeedback = stageFeedback ?? await import("./src/daemon/stage-feedback.ts");

      ${seed}
      const fs = await import("node:fs");
      const path = await import("node:path");
      const configCtl = await import("./src/shell/agent-instructions-config.ts");

      const cfg = ${JSON.stringify(config)};
      // Adopt exact upstream ArtifactRefs at the canonical document paths so
      // the stage-turn completion binding is the canonical output identity.
      const canonicalPath = stage => sourceCore.workItemDocumentPath("docs/order/work-items", work, stage);
      const canonical = {};
      for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"]) {
        const dest = canonicalPath(stage);
        fs.mkdirSync(path.join(repositoryRoot, path.dirname(dest)), {recursive: true});
        if (stage === "PLAN" && cfg.stage === "R3")
          fs.writeFileSync(path.join(repositoryRoot, dest), cfg.finalPlan);
        else
          fs.copyFileSync(path.join(repositoryRoot, stagePaths[stage]), path.join(repositoryRoot, dest));
        canonical[stage] = await authority.currentFileArtifact(
          runtime, coord.getWorkItem(runtime, work), dest, stage, null);
      }
      for (const stage of ["R1", "R2", "DESIGN", "PLAN"]) {
        const item = coord.getWorkItem(runtime, work);
        const state = await authority.resolveStageContextState(
          runtime, item, stage, true, canonical[stage]);
        if (state.staleStage !== null) throw Error("readiness upstream stale at " + stage + ": " + state.staleStage);
        const run = runStore.insertRun(runtime, {
          id: rt.newRunId(), workItemId: work, executionTaskId: null, stage,
          mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "COMPLETED",
          attempt: 1, baselineCommit: baseline, contextHash: state.context.contextHash,
          providerSessionId: null, terminalClassification: null,
          startedAt: timestamp, endedAt: timestamp,
        });
        sql.withTransaction(database, () => {
          for (const dependency of state.context.artifacts) {
            if (dependency.id !== canonical[stage].id)
              sql.storeArtifactDependency(database, canonical[stage].id, dependency.id);
          }
          runStore.appendRunEvent(runtime, run.id, {
            tag: "STAGE_STARTED", stage, mode: "INTERACTIVE",
            contextHash: state.context.contextHash,
          });
          runStore.appendRunEvent(runtime, run.id, {
            tag: "STAGE_COMPLETED",
            completion: { stage, outcome: stage === "R1" ? "CONFIRMED" : stage === "R3" ? "READY_FOR_SIGNOFF" : "ACCEPTED" },
            artifactRefIds: [canonical[stage].id],
          });
          runStore.appendRunEvent(runtime, run.id, {
            tag: "CONFORMANCE_PASSED", stage,
            outputArtifactRefIds: [canonical[stage].id],
            contextHash: state.context.contextHash, evidence: [],
          });
        });
      }

      sql.updateWorkItemLifecycle(database, work, {stage: cfg.stage, status: "ACTIVE", outcome: null});
      const targetPath = canonicalPath(cfg.stage);
      const oldText = fs.readFileSync(path.join(repositoryRoot, targetPath), "utf8");
      const newText = cfg.stage === "PLAN" ? cfg.finalPlan : cfg.finalR3;
      if (oldText === newText) throw Error("readiness fixture proposal patch is empty");
      const unified = (p, before, after) => {
        const a = before.split("\\n"), b = after.split("\\n");
        if (a.at(-1) === "") a.pop();
        if (b.at(-1) === "") b.pop();
        return "--- a/" + p + "\\n+++ b/" + p + "\\n@@ -1," + a.length + " +1," + b.length + " @@\\n" +
          a.map(line => "-" + line + "\\n").join("") +
          b.map(line => "+" + line + "\\n").join("");
      };
      const providerRoot = path.dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN);
      const outputsPath = path.join(providerRoot, "ordered-outputs.json");
      const writeBatch = batch => fs.writeFileSync(outputsPath, JSON.stringify([JSON.stringify(batch)]));
      const writeBatches = batches => fs.writeFileSync(outputsPath, JSON.stringify(batches.map(b => JSON.stringify(b))));
      const proposalBatch = [
        {tag: "AGENT_MESSAGE_FINAL", text: "readiness proposal rationale", evidence: []},
        {tag: "ARTIFACT_PROPOSAL_CREATED", targetPath, role: cfg.stage, authorityLayer: null,
          baseSha256: rt.sha256Text(oldText), unifiedDiff: unified(targetPath, oldText, newText),
          rationale: "readiness approval fixture proposal", supersedesProposalEventId: null},
      ];
      const waitTurns = () => Promise.all([...runtime.stageTurnTasks.values()]);

      let first;
      let capturedAnswer = null;
      if (cfg.humanDecision) {
        writeBatches([
          [{tag: "HUMAN_INPUT_REQUESTED", category: "AUTHORITY_DECISION",
            question: "Which exact adopted upstream conformance governs readiness?"}],
          proposalBatch,
        ]);
        first = await coord.startStageRun(runtime, work, "INTERACTIVE");
        await waitTurns();
        const request = coord.listRunEvents(runtime, first.id).find(event => event.event.tag === "HUMAN_INPUT_REQUESTED");
        if (!request) throw Error("readiness fixture human decision was not requested");
        const submitted = await coord.submitRunInput(runtime, first.id,
          "Use the exact adopted upstream task block.", request.id);
        capturedAnswer = {id: submitted.id, text: "Use the exact adopted upstream task block."};
        await waitTurns();
      } else {
        writeBatch([
          {tag: "AGENT_MESSAGE_FINAL", text: "readiness proposal rationale", evidence: []},
          {tag: "ARTIFACT_PROPOSAL_CREATED", targetPath, role: cfg.stage, authorityLayer: null,
            baseSha256: rt.sha256Text(oldText), unifiedDiff: unified(targetPath, oldText, newText),
            rationale: "readiness approval fixture proposal", supersedesProposalEventId: null},
        ]);
        first = await coord.startStageRun(runtime, work, "INTERACTIVE");
        await waitTurns();
      }

      let selectionChanged = false;
      if (cfg.changeSelection) {
        const initial = configCtl.readAgentInstructionsState(runtime.stateRoot);
        const edited = configCtl.writeAgentInstructionsExpected(runtime.stateRoot, initial.sha256, {
          ...initial.configuration,
          prompts: initial.configuration.prompts.map(prompt =>
            prompt.id === (cfg.stage === "PLAN" ? "plan" : "r3")
              ? {...prompt, markdown: prompt.markdown + "\\nChanged current selection marker.\\n"}
              : prompt),
        });
        if (edited === null) throw Error("readiness fixture selection change was not admitted");
        selectionChanged = edited.sha256 !== initial.sha256;
      }

      const firstEvents = coord.listRunEvents(runtime, first.id);
      const proposed = firstEvents.find(event => event.event.tag === "ARTIFACT_PROPOSAL_CREATED");
      if (!proposed) {
        const admissionRef = firstEvents.flatMap(e => e.event.evidence ?? [])
          .find(ref => ref.relativePath.endsWith("order-stage-batch-admission.json"));
        const admission = admissionRef === undefined ? ""
          : new TextDecoder().decode(runEvidence.readEvidenceRef(runtime, first.id, admissionRef));
        throw Error("readiness turn 1 emitted no proposal: " + admission + " :: " + JSON.stringify(firstEvents.map(e => e.event)));
      }
      const adopted = await coord.adoptArtifactProposal(runtime, proposed.id);

      if (cfg.foreignCapture) {
        runStore.appendRunEvent(runtime, first.id, {
          tag: "HUMAN_INPUT_RECEIVED",
          requestEventId: "event_00000000-0000-4000-8000-000000000000",
          text: "fabricated foreign readiness answer",
        });
      }

      const completionArtifactId = cfg.wrongRoleCompletion
        ? (await authority.currentFileArtifact(runtime, coord.getWorkItem(runtime, work), canonicalPath("PLAN"), "PLAN", null)).id
        : adopted.id;
      writeBatch([
        {tag: "AGENT_MESSAGE_FINAL", text: "readiness completion rationale for the exact selected decision input", evidence: []},
        {tag: "STAGE_COMPLETED", completion: {stage: cfg.stage, outcome: cfg.outcome},
          artifactRefIds: [completionArtifactId]},
      ]);
      if (cfg.staleTargetAfterStart)
        fs.writeFileSync(path.join(providerRoot, "readiness-gate"), "gate");
      let second = null;
      let startError = null;
      try {
        second = await coord.startStageRun(runtime, work, {
          mode: "INTERACTIVE", continueFromRunId: first.id,
          expectedAdoptedArtifactRefId: adopted.id,
        });
      } catch (error) {
        startError = error instanceof Error ? error.message : String(error);
      }
      let final = null, events = [], conformance = null, conformed = null;
      let completed = null, productive = null, firstConformance = null;
      if (second !== null) {
        if (cfg.stalePlanAfterStart) {
          fs.writeFileSync(path.join(repositoryRoot, canonicalPath("PLAN")), "# displaced upstream PLAN material\\n");
        }
        if (cfg.staleTargetAfterStart) {
          const started = path.join(providerRoot, "readiness-prompt-started");
          for (let attempt = 0; attempt < 3000 && !fs.existsSync(started); attempt += 1)
            await Bun.sleep(10);
          if (!fs.existsSync(started)) throw Error("readiness gated completion prompt did not start");
          fs.writeFileSync(path.join(repositoryRoot, targetPath), "# defective R3 output after adoption\\n");
          fs.writeFileSync(path.join(providerRoot, "readiness-release"), "release");
        }
        await waitTurns();
        final = coord.getRun(runtime, second.id);
        events = coord.listRunEvents(runtime, second.id);
        conformance = events.find(event => event.event.tag === "CONFORMANCE_FAILED");
        conformed = events.find(event => event.event.tag === "CONFORMANCE_PASSED");
        completed = events.find(event => event.event.tag === "STAGE_COMPLETED");
        productive = events.find(event => event.event.tag === "PRODUCTIVE_INVOCATION_FAILED");
        firstConformance = conformed !== undefined
          ? stageFeedback.readStageConformanceFeedback(runtime, final, conformed)
          : null;
      }
      console.log(JSON.stringify({
        firstStatus: coord.getRun(runtime, first.id).status,
        startError,
        status: final?.status ?? null, classification: final?.terminalClassification ?? null,
        stage: coord.getWorkItem(runtime, work).stage,
        conformance: conformance ? {
          stage: conformance.event.stage,
          defectiveLayer: conformance.event.defectiveLayer,
          summary: conformance.event.summary,
        } : null,
        conformed: conformed !== undefined && conformed !== null,
        completed: completed?.event.tag === "STAGE_COMPLETED" ? completed.event.completion : null,
        productive: productive ? {
          classification: productive.event.classification,
          detail: productive.event.detail,
        } : null,
        providerFailed: events.filter(event => event.event.tag === "PROVIDER_FAILED").length,
        providerDetail: events.find(event => event.event.tag === "PROVIDER_FAILED")?.event.detail ?? null,
        adoptedSha: adopted.sha256,
        planAfterSha: rt.sha256(fs.readFileSync(path.join(repositoryRoot, canonicalPath("PLAN")))),
        firstTags: firstEvents.map(event => event.event.tag),
        secondTags: events.map(event => event.event.tag),
        capturedAnswer,
        feedbackIds: firstConformance?.map(event => event.id) ?? [],
        rationale: events.find(event => event.event.tag === "AGENT_MESSAGE_FINAL")?.event.text ?? null,
        selectionChanged,
      }));
      database.close();
      `,
      providerEnvironment(binary, state),
    ) as ReadinessApprovalTurnOutput;
  };

  const readinessValidPlan = fixturePlan +
    "\nReadiness approval valid PLAN variant (no future R3 material).\n";
  const readinessDefectivePlan = fixturePlan.replace(
    '"gateIds":["test"]', '"gateIds":["unresolved-readiness-gate"]',
  ) + "\nReadiness approval defective PLAN variant.\n";

  it("U2-DEC06-READINESS-APPROVAL-PLAN", () => {
    const valid = readinessApprovalTurn({
      statePrefix: "order-dec06-plan-valid-",
      stage: "PLAN",
      finalPlan: readinessValidPlan,
      finalR3: "# unchanged R3\n",
      outcome: "ACCEPTED",
    });
    expect(valid.providerFailed).toBe(0);
    expect(valid.conformance).toBeNull();
    expect(valid.conformed).toBe(true);
    expect(valid.status).toBe("COMPLETED");
    expect(valid.completed).toEqual({ stage: "PLAN", outcome: "ACCEPTED" });
    // Earliest feasible PLAN proof: it completes at PLAN before any R3 turn.
    expect(valid.secondTags).toContain("CONFORMANCE_PASSED");
    expect(valid.firstTags).not.toContain("STAGE_COMPLETED");

    const defective = readinessApprovalTurn({
      statePrefix: "order-dec06-plan-defect-",
      stage: "PLAN",
      finalPlan: readinessDefectivePlan,
      finalR3: "# unchanged R3\n",
      outcome: "ACCEPTED",
    });
    expect(defective.providerFailed).toBe(0);
    expect(defective.conformed).toBe(false);
    expect(defective.status).toBe("BLOCKED");
    expect(defective.stage).toBe("PLAN");
    expect(defective.conformance).toMatchObject({
      stage: "PLAN",
      defectiveLayer: "P7",
    });
    expect(defective.conformance?.summary).toContain(
      "adopted PLAN has a proved deterministic task-definition defect",
    );
    expect(defective.conformance?.summary).toContain(
      "signed task references unresolved gate: unresolved-readiness-gate",
    );

    const operational = readinessApprovalTurn({
      statePrefix: "order-dec06-plan-operational-",
      stage: "R3",
      finalPlan: readinessValidPlan,
      finalR3: "# READY_FOR_SIGNOFF\n\nreadiness operational variant\n",
      outcome: "READY_FOR_SIGNOFF",
      stalePlanAfterStart: true,
    });
    expect(operational.providerFailed).toBe(0);
    expect(operational.conformance).toBeNull();
    expect(operational.status).toBe("FAILED");
    expect(operational.classification).toBe("PRECONDITION_FAILED");
  });

  it("U2-DEC06-READINESS-APPROVAL-R3", () => {
    const defectiveOutput = readinessApprovalTurn({
      statePrefix: "order-dec06-r3-defective-output-",
      stage: "R3",
      finalPlan: readinessValidPlan,
      finalR3: "# READY_FOR_SIGNOFF\n\nreadiness defective R3 output variant\n",
      outcome: "READY_FOR_SIGNOFF",
      humanDecision: true,
      changeSelection: true,
      staleTargetAfterStart: true,
    });
    expect(defectiveOutput.providerFailed).toBe(0);
    expect(defectiveOutput.selectionChanged).toBe(true);
    expect(defectiveOutput.conformed).toBe(false);
    expect(defectiveOutput.completed).toEqual({
      stage: "R3", outcome: "READY_FOR_SIGNOFF",
    });
    expect(defectiveOutput.status).toBe("BLOCKED");
    expect(defectiveOutput.stage).toBe("R3");
    expect(defectiveOutput.conformance).toMatchObject({
      stage: "R3",
      defectiveLayer: null,
    });
    expect(defectiveOutput.conformance?.summary).toContain(
      "stage completion references stale output bytes",
    );
    // The adopted upstream bytes and the captured human decision survive the
    // defective R3 output; no fabricated READY_FOR_SIGNOFF conformance.
    expect(defectiveOutput.capturedAnswer).not.toBeNull();
    expect(defectiveOutput.firstTags).toContain("HUMAN_INPUT_RECEIVED");
    expect(defectiveOutput.secondTags).not.toContain("CONFORMANCE_PASSED");
    expect(defectiveOutput.rationale).not.toBeNull();

    const upstreamDefect = readinessApprovalTurn({
      statePrefix: "order-dec06-r3-upstream-defect-",
      stage: "R3",
      finalPlan: readinessDefectivePlan,
      finalR3: "# READY_FOR_SIGNOFF\n\nreadiness upstream defect variant\n",
      outcome: "READY_FOR_SIGNOFF",
      skipSignoff: true,
      humanDecision: true,
    });
    expect(upstreamDefect.providerFailed).toBe(0);
    expect(upstreamDefect.conformed).toBe(false);
    expect(upstreamDefect.completed).toEqual({
      stage: "R3", outcome: "READY_FOR_SIGNOFF",
    });
    expect(upstreamDefect.status).toBe("BLOCKED");
    expect(upstreamDefect.stage).toBe("PLAN");
    expect(upstreamDefect.conformance).toMatchObject({
      stage: "R3",
      defectiveLayer: "P7",
    });
    expect(upstreamDefect.conformance?.summary).toContain(
      "signed task references unresolved gate: unresolved-readiness-gate",
    );
    // A reviewer verdict is never fabricated over a proved upstream defect.
    expect(upstreamDefect.secondTags).not.toContain("CONFORMANCE_PASSED");
    expect(upstreamDefect.feedbackIds).toEqual([]);
  });

  it("U2-DEC06-READINESS-APPROVAL-HISTORY", async () => {
    const captured = readinessApprovalTurn({
      statePrefix: "order-dec06-history-captured-",
      stage: "PLAN",
      finalPlan: readinessValidPlan,
      finalR3: "# unchanged R3\n",
      outcome: "ACCEPTED",
      humanDecision: true,
      changeSelection: true,
    });
    expect(captured.providerFailed).toBe(0);
    expect(captured.selectionChanged).toBe(true);
    expect(captured.status).toBe("COMPLETED");
    expect(captured.conformed).toBe(true);
    expect(captured.capturedAnswer).toEqual({
      id: expect.any(String),
      text: "Use the exact adopted upstream task block.",
    });
    // The exact captured input/rationale is consumed despite the changed
    // current selection.
    expect(captured.feedbackIds).toContain(captured.capturedAnswer?.id);
    expect(captured.firstTags).toContain("HUMAN_INPUT_RECEIVED");

    const foreign = readinessApprovalTurn({
      statePrefix: "order-dec06-history-foreign-",
      stage: "PLAN",
      finalPlan: readinessValidPlan,
      finalR3: "# unchanged R3\n",
      outcome: "ACCEPTED",
      humanDecision: true,
      foreignCapture: true,
    });
    expect(foreign.conformed).toBe(false);
    expect(foreign.completed).toBeNull();
    expect(foreign.startError).toContain(
      "human input response must bind the exact current required request",
    );

    // Missing and corrupt captures fail the same closed predicate at the core
    // owner: an answer without a matching request, or a foreign request, never
    // counts as coverage.
    const events = (runId: string): RunEvent[] => [
      {
        id: "evt_request", runId, sequence: 1,
        occurredAt: "2026-12-06T00:00:00.000Z",
        event: { tag: "HUMAN_INPUT_REQUESTED", category: "AUTHORITY_DECISION", question: "q" },
      },
      {
        id: "evt_answer", runId, sequence: 2,
        occurredAt: "2026-12-06T00:00:01.000Z",
        event: { tag: "HUMAN_INPUT_RECEIVED", requestEventId: "evt_request", text: "answer" },
      },
    ];
    const turn = {
      id: "run_current",
      workItemId: "work_current",
      executionTaskId: null,
      stage: "PLAN",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: "a".repeat(40),
      contextHash: "sha256:" + "b".repeat(64),
      providerSessionId: "session_current",
      terminalClassification: null,
      startedAt: "2026-12-06T00:00:00.000Z",
      endedAt: null,
    } as const;
    const withRationale: RunEvent[] = [
      ...events("run_current"),
      {
        id: "evt_rationale", runId: "run_current", sequence: 3,
        occurredAt: "2026-12-06T00:00:02.000Z",
        event: { tag: "AGENT_MESSAGE_FINAL", text: "rationale", evidence: [] },
      },
    ];
    expect(durableDecisionCompletionIsAdmitted(turn, withRationale)).toBe(true);
    expect(durableDecisionCompletionIsAdmitted(turn, events("run_current"))).toBe(false);
    const corrupt = withRationale.map((event) =>
      event.id === "evt_answer"
        ? { ...event, event: { ...event.event, requestEventId: "evt_foreign" } }
        : event);
    expect(durableDecisionCompletionIsAdmitted(turn, corrupt)).toBe(false);
  });
});
