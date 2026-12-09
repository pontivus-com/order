import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  bunEval,
  createFakeOpenCode,
  createFakeOpenCodeWithOutputs,
  createRepository,
  ensureFixtureDist,
  evidenceConfirmationFault,
  providerEnvironment,
  seedSignoffScript,
  seedCandidateScript,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";

registerDaemonCleanup();

describe("daemon control plane", () => {
  it("U2-P10-SETTLEMENT-HTTP", () => {
    const repository = createRepository();
    const state = tempDir("order-http-exact-settlement-");
    const output = bunEval(`var artifactCommands = artifactCommands ?? await import("./src/daemon/artifact-commands.ts");

      const contracts = await import("./src/core/contracts.ts");
      const server = await import("./src/daemon/server.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const rt = await import("./src/shell/runtime.ts");
      const fs = await import("node:fs");
      const root = ${JSON.stringify(repository)};
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(database,${JSON.stringify(state)},process.env,{
        version:4,model:null,repositoryRoots:[root],referenceRoots:[],
      });
      try {
        const created = await coord.createWorkItem(runtime,{projectId:"fixture",schemaId:"change-v1",title:"Exact save",concernIds:["shell"]});
        const source = await coord.getWorkItemSource(runtime,created.id);
        sql.updateWorkItemLifecycle(database,created.id,{stage:"PLAN",status:"ACTIVE",outcome:null});
        const before = coord.getWorkItem(runtime,created.id);
        const path = "docs/order/work-items/"+created.id+"/implementation-plan.md";
        fs.writeFileSync(root+"/"+path,"# before\\n");
        const artifact = {id:rt.newArtifactRefId(),workItemId:created.id,repositoryPath:path,role:"PLAN",authorityLayer:"P7",sha256:rt.sha256Text("# before\\n"),gitCommit:null};
        sql.storeArtifact(database,artifact);
        const oldArtifacts = JSON.stringify(sql.loadArtifactsForWorkItem(database,created.id));
        const stale = await artifactCommands.saveArtifactContent(runtime,artifact.id,{expectedSha256:rt.sha256Text("wrong"),markdown:"# forbidden\\n"});
        const stalePreserved = fs.readFileSync(root+"/"+path,"utf8")==="# before\\n";
        database.exec("CREATE TEMP TRIGGER refuse_artifact_settlement BEFORE INSERT ON artifactRefs BEGIN SELECT RAISE(ABORT,'fixture artifact rollback'); END;");
        let classified;
        try { await artifactCommands.saveArtifactContent(runtime,artifact.id,{expectedSha256:artifact.sha256,markdown:"# after\\n"}); }
        catch(error) { classified=server.classifyHttpFailure(error); }
        const unsettled = {bytes:fs.readFileSync(root+"/"+path,"utf8"),inode:fs.statSync(root+"/"+path).ino,
          ownerUnchanged:JSON.stringify(coord.getWorkItem(runtime,created.id))===JSON.stringify(before),
          artifactsUnchanged:JSON.stringify(sql.loadArtifactsForWorkItem(database,created.id))===oldArtifacts,
          latched:runtime.infrastructureFault!==null};
        database.exec("DROP TRIGGER refuse_artifact_settlement");
        const retry = await artifactCommands.saveArtifactContent(runtime,artifact.id,{expectedSha256:artifact.sha256,markdown:"# after\\n"});
        const refusedReplayUnchanged = fs.statSync(root+"/"+path).ino===unsettled.inode;
        await coord.reconcileSources(runtime,[root],true);
        const current = (await coord.listCurrentLifecycleArtifacts(runtime,created.id)).find(a=>a.repositoryPath===path);
        const commandDiagnosticRejected = contracts.WorkItemSourceReconciliationSchema.safeParse({
          registered:[],updated:[],unchanged:[],diagnostics:[classified.sourceDiagnostic],
        }).success;
        console.log(JSON.stringify({classified,commandDiagnosticRejected,stale,stalePreserved,
          sourcePath:source.path,workItemId:created.id,unsettled,retry,refusedReplayUnchanged,
          recovered:current?.sha256===rt.sha256Text("# after\\n"),
          reconciledWithoutReplay:fs.statSync(root+"/"+path).ino===unsettled.inode}));
      } finally { database.close(); }
    `) as {
      classified:{status:number;code:string;message:string;sourceDiagnostic:{code:string;path:string;workItemId:string};staleAuthorityOwner:null};
      sourcePath:string;workItemId:string;commandDiagnosticRejected:boolean;stale:{tag:string};
      stalePreserved:boolean;unsettled:{bytes:string;ownerUnchanged:boolean;artifactsUnchanged:boolean;latched:boolean};
      retry:{tag:string};refusedReplayUnchanged:boolean;recovered:boolean;reconciledWithoutReplay:boolean;
    };
    expect(output.classified).toMatchObject({
      status:409,code:"WORK_ITEM_SOURCE_CONFLICT",sourceDiagnostic:{
        code:"SOURCE_SETTLEMENT_REQUIRED",path:output.sourcePath,workItemId:output.workItemId,
      },staleAuthorityOwner:null,
    });
    expect(output.classified.message).toContain("fixture artifact rollback");
    expect(output.commandDiagnosticRejected).toBe(false);
    expect(output.stale.tag).toBe("STALE");
    expect(output.stalePreserved).toBe(true);
    expect(output.unsettled).toMatchObject({bytes:"# after\n",ownerUnchanged:true,artifactsUnchanged:true,latched:false});
    expect(output.retry.tag).toBe("STALE");
    expect(output.refusedReplayUnchanged).toBe(true);
    expect(output.recovered).toBe(true);
    expect(output.reconciledWithoutReplay).toBe(true);
  });

  it("U2-P10-SETTLEMENT-HTTP-COMMIT", () => {
    const repository = createRepository();
    const state = tempDir("order-http-commit-boundary-");
    ensureFixtureDist();
    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var runEvidence = runEvidence ?? await import("./src/daemon/run-evidence.ts");

      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const rt = await import("./src/shell/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const runStore = await import("./src/daemon/run.ts");
      const settings = await import("./src/daemon/settings.ts");
      const server = await import("./src/daemon/server.ts");
      const root = ${JSON.stringify(repository)};
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(database,${JSON.stringify(state)},process.env,{
        version:4,model:null,repositoryRoots:[root],referenceRoots:[],
      });
      const work = await coord.createWorkItem(runtime,{projectId:"fixture",schemaId:"change-v1",title:"Cancel commit",concernIds:["shell"]});
      sql.promoteIdeaToR1(database,work.id);
      const hash = rt.sha256Text("cancel commit fixture");
      const run = runStore.insertRun(runtime,{id:rt.newRunId(),workItemId:work.id,executionTaskId:null,
        stage:"R1",mode:"INTERACTIVE",role:"STAGE",triggerEventId:null,status:"RUNNING",attempt:1,
        baselineCommit:await repo.resolveHeadCommit(root),contextHash:hash,providerSessionId:null,
        terminalClassification:null,startedAt:rt.nowIsoDateTime(),endedAt:null});
      runStore.appendRunEvent(runtime,run.id,{tag:"STAGE_STARTED",stage:"R1",mode:"INTERACTIVE",contextHash:hash});
      const snapshot=()=>JSON.stringify({run:coord.getRun(runtime,run.id),events:coord.listRunEvents(runtime,run.id),work:coord.getWorkItem(runtime,work.id)});
      const before=snapshot();
      // A real deferred foreign-key violation rejects COMMIT after the actual
      // Cancel callback returns. No manufactured exception or daemon bypass.
      database.exec("CREATE TEMP TABLE commit_parent(id TEXT PRIMARY KEY); CREATE TEMP TABLE commit_child(id TEXT REFERENCES commit_parent(id) DEFERRABLE INITIALLY DEFERRED); CREATE TEMP TRIGGER refuse_cancel_commit AFTER UPDATE OF status ON runs WHEN NEW.status='CANCELLED' BEGIN INSERT INTO commit_child VALUES ('missing'); END;");
      const probe=Bun.serve({hostname:"127.0.0.1",port:0,fetch:()=>new Response("probe")});
      const port=probe.port; await probe.stop(true);
      const token="a".repeat(64);
      const http=server.startDaemonServer(coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime),token,server.resolveDaemonBind("127.0.0.1:"+port));
      try {
        const minted=await fetch(http.bind.origin+"/api/auth/connect-token",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:"{}"});
        const {token:connect}=await minted.json();
        const connected=await fetch(http.bind.origin+"/connect?token="+connect,{redirect:"manual"});
        const cookie=connected.headers.get("set-cookie").split(";")[0];
        const cancel=()=>fetch(http.bind.origin+"/api/runs/"+run.id+"/cancel",{method:"POST",headers:{cookie,origin:http.bind.origin,"content-type":"application/json"},body:"{}"});
        const first=await cancel();
        const firstBody=await first.json();
        const afterFailure={unchanged:snapshot()===before,latched:runtime.infrastructureFault!==null,stopped:runtime.schedulerStopped,
          unproved:sql.transactionSettlementUnproved(runtime.infrastructureFault),inTransaction:database.inTransaction,
          mutationReleased:runtime.operatorMutations.size===0};
        database.exec("DROP TRIGGER refuse_cancel_commit");
        // Exercise the existing shared writers after a real fault, simulating
        // a provider callback already admitted before the HTTP transaction.
        const refuses = operation => { try { operation(); return false; } catch(error) { return error.message.includes("infrastructure custody"); } };
        const late = {
          event:refuses(()=>runStore.appendRunEvent(runtime,run.id,{tag:"AGENT_MESSAGE_FINAL",text:"late result",evidence:[]})),
          terminal:refuses(()=>runStore.updateRun(runtime,run.id,{status:"FAILED",terminalClassification:"COORDINATOR_INTERRUPTED",endedAt:rt.nowIsoDateTime()})),
          run:refuses(()=>runStore.insertRun(runtime,{...run,id:rt.newRunId(),attempt:2})),
          evidence:refuses(()=>runEvidence.writeRunEvidence(runtime,run.id,"late.txt",new TextEncoder().encode("late"),"text/plain")),
        };
        const second=await cancel();
        const secondBody=await second.json();
        console.log(JSON.stringify({first:first.status,firstBody,afterFailure,late,second:second.status,secondBody,stillUnchanged:snapshot()===before}));
      } finally { await http.stop(); database.close(); }
    `);
    expect(output).toMatchObject({first:500,firstBody:{code:"INTERNAL_ERROR"},
      afterFailure:{unchanged:true,latched:true,stopped:true,unproved:true,inTransaction:false,mutationReleased:true},
      late:{event:true,terminal:true,run:true,evidence:true},
      second:500,secondBody:{code:"INTERNAL_ERROR"},stillUnchanged:true});
  });

  it("classifies canonical HTTP failures without leaking unexpected daemon detail", () => {
    const output = bunEval(`
      const contracts = await import("./src/core/contracts.ts");
      const server = await import("./src/daemon/server.ts");

      const malformed = server.classifyHttpFailure(
        Object.assign(new TypeError("invalid request"), { orderHttpStatus: 400 }),
      );
      const absent = server.classifyHttpFailure(new TypeError("WorkItem does not exist"));
      const conflict = server.classifyHttpFailure(new TypeError("WorkItem is not awaiting sign-off"));
      const unexpected = server.classifyHttpFailure(new Error("secret internal detail"));
      let unexpectedSchema;
      try {
        contracts.WorkItemSchema.parse({});
      } catch (error) {
        unexpectedSchema = server.classifyHttpFailure(error);
      }
      const staleWithoutOwnerAccepted = contracts.OrderHttpErrorSchema.safeParse({
        code: "STALE_AUTHORITY",
        message: "stale",
        sourceDiagnostic: null,
        staleAuthorityOwner: null,
      }).success;
      const mixedRecoveryOwnersAccepted = contracts.OrderHttpErrorSchema.safeParse({
        code: "STALE_AUTHORITY",
        message: "stale",
        sourceDiagnostic: {
          projectId: "fixture",
          path: null,
          workItemId: null,
          code: "MISSING_SOURCE",
          detail: "missing",
        },
        staleAuthorityOwner: "PLAN",
      }).success;
      console.log(JSON.stringify({
        malformed,
        absent,
        conflict,
        unexpected,
        unexpectedSchema,
        staleWithoutOwnerAccepted,
        mixedRecoveryOwnersAccepted,
      }));
    `) as {
      malformed: { status: number; code: string; message: string; sourceDiagnostic: unknown; staleAuthorityOwner: unknown };
      absent: { status: number; code: string; message: string; sourceDiagnostic: unknown; staleAuthorityOwner: unknown };
      conflict: { status: number; code: string; message: string; sourceDiagnostic: unknown; staleAuthorityOwner: unknown };
      unexpected: { status: number; code: string; message: string; sourceDiagnostic: unknown; staleAuthorityOwner: unknown };
      unexpectedSchema: { status: number; code: string; message: string; sourceDiagnostic: unknown; staleAuthorityOwner: unknown };
      staleWithoutOwnerAccepted: boolean;
      mixedRecoveryOwnersAccepted: boolean;
    };

    expect(output.malformed).toMatchObject({
      status: 400,
      code: "INVALID_REQUEST",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.absent).toEqual({
      status: 404,
      code: "NOT_FOUND",
      message: "WorkItem does not exist",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.conflict).toEqual({
      status: 409,
      code: "CURRENT_STATE_CONFLICT",
      message: "WorkItem is not awaiting sign-off",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.unexpected).toEqual({
      status: 500,
      code: "INTERNAL_ERROR",
      message: "Internal daemon error",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.unexpected.message).not.toContain("secret internal detail");
    expect(output.unexpectedSchema).toEqual({
      status: 500,
      code: "INTERNAL_ERROR",
      message: "Internal daemon error",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.staleWithoutOwnerAccepted).toBe(false);
    expect(output.mixedRecoveryOwnersAccepted).toBe(false);
  });

  it("preserves the exact canonical source diagnostic on HTTP conflict classification", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-http-source-conflict-");

    const output = bunEval(`
      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const server = await import("./src/daemon/server.ts");
      const repository = ${JSON.stringify(repository)};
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
        schemaId: "change-v1",
        title: "source conflict",
        concernIds: ["shell"],
      });
      fs.unlinkSync(path.join(repository, created.sourcePath));
      let classified = null;
      try {
        await coord.getWorkItemSource(runtime, created.id);
      } catch (error) {
        classified = server.classifyHttpFailure(error);
      }
      console.log(JSON.stringify({ created, classified }));
      database.close();
    `) as {
      created: { id: string; projectId: string; sourcePath: string };
      classified: {
        status: number;
        code: string;
        message: string;
        sourceDiagnostic: {
          projectId: string;
          path: string | null;
          workItemId: string;
          code: string;
          detail: string;
        };
        staleAuthorityOwner: null;
      };
    };

    expect(output.classified).toMatchObject({
      status: 409,
      code: "WORK_ITEM_SOURCE_CONFLICT",
      sourceDiagnostic: {
        projectId: output.created.projectId,
        path: null,
        workItemId: output.created.id,
        code: "MISSING_SOURCE",
      },
      staleAuthorityOwner: null,
    });
    expect(output.classified.message).toBe(output.classified.sourceDiagnostic.detail);
  });

  it("reconciles orphan candidate evidence before charging interruption recovery", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-orphan-candidate-");
    const output = bunEval(`var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");
var executionCandidate = executionCandidate ?? await import("./src/daemon/execution-candidate.ts");
var candidateWorkspace = candidateWorkspace ?? await import("./src/shell/candidate-workspace.ts");

      ${seedSignoffScript(repository, state)}
      const execution = await import("./src/daemon/execution.ts");
      const tasks = await coord.listExecutionTasks(runtime, work);
      const task = tasks[0];
      if (!task) throw new Error("missing task");
      sql.setExecutionTaskState(database, task.id, "RUNNING");
      const runningTask = { ...task, state: "RUNNING" };
      const context = await approvalAuthority.approvalContext(runtime, approval, runningTask, "BUILDER");
      const run = execution.createExecutionRun(
        runtime,
        coord.getWorkItem(runtime, work),
        runningTask,
        approval,
        "BUILDER",
        null,
        context.contextHash,
      );
      const workspace = executionCandidate.workspaceForRun(runtime, run.id);
      await repo.createFreshCheckout(repositoryRoot, workspace, approval.baselineCommit);
      await Bun.write(workspace + "/src/target.ts", "recovered candidate\\n");
      const capture = await candidateWorkspace.captureCandidate(workspace);
      rt.writeRunEvidenceBytes(
        ${JSON.stringify(state)},
        run.id,
        "candidate/patch.diff",
        capture.patch,
      );

      await coord.recoverInterruptedRuns(runtime);
      const recovered = coord.getRun(runtime, run.id);
      const events = coord.listRunEvents(runtime, run.id);
      console.log(JSON.stringify({
        status: recovered.status,
        terminalClassification: recovered.terminalClassification,
        candidateEvents: events.filter((event) => event.event.tag === "CANDIDATE_STATE_RECORDED").length,
      }));
    `) as {
      status: string;
      terminalClassification: string | null;
      candidateEvents: number;
    };

    expect(output).toEqual({
      status: "COMPLETED",
      terminalClassification: null,
      candidateEvents: 1,
    });
  });

  it("API-T05 enforces disjoint Resume and isolated candidate inspection over HTTP", () => {
    const repository = createRepository();
    const state = tempDir("order-http-candidate-inspection-");
    ensureFixtureDist();
    const output = bunEval(`
${seedCandidateScript(repository,state,null,null,true)}
const server = await import("./src/daemon/server.ts");
const runtimeOwner = await import("./src/daemon/runtime.ts");
const lifecycle = await import("./src/daemon/qa-settlement.ts");
const snapshot = () => JSON.stringify({
  item:coord.getWorkItem(runtime,work), history:sql.loadCandidateReviewEvents(database,approval.id),
  tasks:sql.loadTaskStatesForApproval(database,approval.id), runs:coord.listRuns(runtime,work),
  events:coord.listRuns(runtime,work).flatMap(run=>runStore.listRunEvents(runtime,run.id)),
  source:fs.readFileSync(repositoryRoot+"/src/target.ts","utf8"),
  patch:fs.readFileSync(patchPath).toString("base64"),
});
const initial=snapshot();
const probe=Bun.serve({hostname:"127.0.0.1",port:0,fetch:()=>new Response("probe")});
const port=probe.port; await probe.stop(true);
const token="a".repeat(64);
const http=server.startDaemonServer(runtimeOwner.createCoordinatorRuntimeOwner(runtime),token,server.resolveDaemonBind("127.0.0.1:"+port));
try {
  const minted=await fetch(http.bind.origin+"/api/auth/connect-token",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:"{}"});
  const {token:connect}=await minted.json();
  const connected=await fetch(http.bind.origin+"/connect?token="+connect,{redirect:"manual"});
  const cookie=connected.headers.get("set-cookie").split(";")[0];
  const post=(path,body)=>fetch(http.bind.origin+"/api/work-items/"+work+path,{method:"POST",headers:{cookie,origin:http.bind.origin,"content-type":"application/json"},body:JSON.stringify(body)});
  const path="/approvals/"+approval.id+"/qa/prepare-test-copy";
  const command={expectedCandidateHash:hash,expectedReviewSequence:1,taskId:task.id,candidateEventId:member.id};
  const refused=[
    (await post(path,{...command,expectedReviewSequence:2})).status,
    (await post(path,{...command,expectedCandidateHash:rt.sha256Text("foreign")})).status,
    (await post(path,{...command,candidateEventId:candidateState.id})).status,
    (await post(path,{...command,unknown:true})).status,
    (await post("/resume",{})).status,
    (await post("/resume",{executionTaskId:task.id,expectedApprovalId:approval.id,expectedRunId:reviewer.id})).status,
  ];
  const refusalUnchanged=snapshot()===initial;
  const prepared=await post(path,command);
  const copy=await prepared.json();
  const copyBytes=prepared.status===200?fs.readFileSync(copy+"/src/target.ts","utf8"):null;
  const isolated=prepared.status===200&&copy!==repositoryRoot&&snapshot()===initial;
  if(prepared.status===200) {
    const workspace=await import("./src/shell/candidate-workspace.ts");
    workspace.discardCandidateTestCopy(copy);
  }
  await lifecycle.settleCandidateVerification(runtime,work,approval.id,1,()=>false);
  const terminal=snapshot();
  const terminalRefused=(await post(path,command)).status;
  console.log(JSON.stringify({refused,refusalUnchanged,status:prepared.status,copyBytes,isolated,terminalRefused,terminalUnchanged:snapshot()===terminal}));
} finally {await http.stop();database.close();}
`);
    expect(output).toEqual({
      refused:[409,409,409,400,409,409], refusalUnchanged:true,
      status:200,copyBytes:"fixed\n",isolated:true,terminalRefused:409,terminalUnchanged:true,
    });
  });

  it("returns a stage Run before the OpenCode turn completes", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-stage-start-visibility-");
    const binary = createFakeOpenCode("stage-delay");
    ensureFixtureDist();
    const providerStarted = join(binary, "..", "provider-started");
    const providerRelease = join(binary, "..", "provider-release");

    const output = bunEval(`var runControl = runControl ?? await import("./src/daemon/run-control.ts");

      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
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
        schemaId: "change-v1",
        title: "stage start visibility",
        concernIds: ["shell"],
      });
      const server = await import("./src/daemon/server.ts");
      const {createCoordinatorRuntimeOwner} = await import("./src/daemon/runtime.ts");
      const probe = Bun.serve({hostname:"127.0.0.1",port:0,fetch:()=>new Response("probe")});
      const port = probe.port; await probe.stop(true);
      const token = "a".repeat(64);
      const http = server.startDaemonServer(createCoordinatorRuntimeOwner(runtime), token, server.resolveDaemonBind("127.0.0.1:"+port));
      const minted = await fetch(http.bind.origin+"/api/auth/connect-token",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:"{}"});
      const {token:connect} = await minted.json();
      const connected = await fetch(http.bind.origin+"/connect?token="+connect,{redirect:"manual"});
      const cookie = connected.headers.get("set-cookie").split(";")[0];
      const postStart = body => fetch(http.bind.origin+"/api/work-items/"+created.id+"/runs",{
        method:"POST",headers:{cookie,origin:http.bind.origin,"content-type":"application/json"},body:JSON.stringify(body)
      });
      const forbidden = await postStart({mode:"AUTOMATIC"});
      const smuggled = await postStart({mode:"INTERACTIVE",acceptedDecisionEventId:"event_22222222-2222-4222-8222-222222222222"});
      const rejectedWithoutRun = coord.listRuns(runtime,created.id).length === 0;
      const startPromise = postStart({mode:"INTERACTIVE"}).then(async response => {
        const body = await response.json();
        if(response.status!==201) throw new Error("Start HTTP "+response.status+" "+JSON.stringify(body));
        return body;
      });
      const result = await Promise.race([
        startPromise.then((run) => ({ returnedBeforeRelease: true, runId: run.id })),
        Bun.sleep(15_000).then(() => ({ returnedBeforeRelease: false, runId: null })),
      ]);
      const fs = await import("node:fs");
      for (let attempt = 0; attempt < 500 && !fs.existsSync(${JSON.stringify(providerStarted)}); attempt += 1) {
        await Bun.sleep(10);
      }
      const visibleRun = result.runId === null ? null : coord.getRun(runtime, result.runId);
      const startedEvent = visibleRun === null
        ? null
        : coord.listRunEvents(runtime, visibleRun.id)[0]?.event.tag ?? null;
      fs.writeFileSync(${JSON.stringify(providerRelease)}, "release");
      const run = result.runId === null
        ? await startPromise
        : visibleRun;
      await Promise.all([...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)));
      const current = coord.getRun(runtime, run.id);
      if (current.status === "RUNNING" || current.status === "WAITING_FOR_INPUT") {
        await runControl.cancelRun(runtime, run.id);
      }
      const duplicate = await postStart({mode:"INTERACTIVE"});
      await http.stop();
      console.log(JSON.stringify({
        rejectedStatuses: [forbidden.status,smuggled.status],
        rejectedWithoutRun,
        duplicateStatus:duplicate.status,
        returnedBeforeRelease: result.returnedBeforeRelease,
        startedEvent: startedEvent ?? coord.listRunEvents(runtime, run.id)[0]?.event.tag ?? null,
      }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      rejectedStatuses: number[];
      rejectedWithoutRun: boolean;
      duplicateStatus: number;
      returnedBeforeRelease: boolean;
      startedEvent: string | null;
    };

    expect(output).toEqual({
      rejectedStatuses: [400, 400],
      rejectedWithoutRun: true,
      duplicateStatus: 409,
      returnedBeforeRelease: true,
      startedEvent: "STAGE_STARTED",
    });
  });

  it.each(["unoffered", "unoffered-question", "unoffered-block", "stage-missing-proof", "stage-corrupt-proof"])(
    "EV-T02/03/04/05/06: settles R1 %s evidence failures and allows a valid retry",
    (mode) => {
      const repository = createRepository();
      const state = tempDir("order-daemon-stage-evidence-");
      const message = { tag: "AGENT_MESSAGE_FINAL", text: "Observed src/target.ts:1", evidence: [] };
      const unoffered=mode.startsWith("unoffered");
      const control=mode==="unoffered-question"?{tag:"HUMAN_INPUT_REQUESTED",category:"INFORMATION",question:"Clarify the research input?"}:
        mode==="unoffered-block"?{tag:"STAGE_BLOCKED",reason:"A research input is unavailable",owningStage:"R1"}:null;
      const batch=[unoffered?{...message,evidence:[{relativePath:"src/target.ts",sha256:"sha256:"+"a".repeat(64),mediaType:"text/plain"}]}:message,
        ...(control===null?[]:[control])];
      const binary=createFakeOpenCodeWithOutputs([JSON.stringify(batch)],mode);
      if (!unoffered) writeFileSync(join(binary, "../evidence-root"), join(state, "evidence"));
      const output = bunEval(`var runEvidence = runEvidence ?? await import("./src/daemon/run-evidence.ts");

        const sql = await import("./src/shell/sqlite.ts");
        const rt = await import("./src/shell/runtime.ts");
        const coord = await import("./src/daemon/coordinator.ts");
        const runStore = await import("./src/daemon/run.ts");
        const source = await import("./src/core/work-item-source.ts");
        const fs = await import("node:fs");
        const repository = ${JSON.stringify(repository)};
        const database = sql.openOrderDatabase(${JSON.stringify(state)});
        const runtime = coord.createCoordinatorRuntime(database, ${JSON.stringify(state)}, process.env, {
          version: 4, model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [repository], referenceRoots: [],
        });
        const created = await coord.createWorkItem(runtime, {
          projectId:"fixture", schemaId:"change-v2", title:"Evidence reference research", concernIds:["shell"],
        });
        const drain = async () => { await Promise.all([...runtime.stageTurnTasks.values()]); };
        const first = await coord.startStageRun(runtime, created.id, "INTERACTIVE");
        await drain();
        const failed = coord.getRun(runtime, first.id);
        const before = coord.listRunEvents(runtime, first.id);
        const failure = before.findLast(e=>e.event.tag==="PROVIDER_FAILED"||e.event.tag==="PRODUCTIVE_INVOCATION_FAILED")?.event;
        const diag = before.flatMap(e=>e.event.tag==="PROVIDER_DIAGNOSTICS_RECORDED"?e.event.evidence:[])
          .findLast(ref=>ref.relativePath.endsWith("/diagnostic.json"));
        const diagnostic = diag ? JSON.parse(new TextDecoder().decode(runEvidence.readEvidenceRef(runtime, first.id, diag))) : null;
        const path = source.workItemDocumentPath("docs/order/work-items", created.id, "R1");
        const old = fs.existsSync(repository+"/"+path) ? fs.readFileSync(repository+"/"+path,"utf8") : null;
        const lines = old === null ? [] : old.replace(/\\n$/, "").split("\\n");
        const patch = old === null
          ? ["diff --git a/"+path+" b/"+path,"new file mode 100644","--- /dev/null","+++ b/"+path,"@@ -0,0 +1,2 @@","+# Research","+Observed src/target.ts:1",""].join("\\n")
          : ["diff --git a/"+path+" b/"+path,"--- a/"+path,"+++ b/"+path,"@@ -1,"+lines.length+" +1,"+(lines.length+1)+" @@",...lines.map(line=>" "+line),"+Observed src/target.ts:1",""].join("\\n");
        const control=${JSON.stringify(control)};
        fs.writeFileSync(${JSON.stringify(join(binary, "../ordered-outputs.json"))}, JSON.stringify([JSON.stringify([
          ${JSON.stringify(message)},
          control??{tag:"ARTIFACT_PROPOSAL_CREATED",role:"R1",authorityLayer:null,targetPath:path,baseSha256:old===null?null:rt.sha256(new TextEncoder().encode(old)),unifiedDiff:patch,rationale:"Record repository research", supersedesProposalEventId: null},
        ])]));
        const retry = await coord.startStageRun(runtime, created.id, {mode:"INTERACTIVE",expectedTerminalRunId:first.id});
        await drain();
        const later = coord.listRunEvents(runtime,retry.id);
        console.log(JSON.stringify({
          status:failed.status, classification:failed.terminalClassification, failure, diagnostic,
          rejectedEffects:before.filter(e=>["AGENT_MESSAGE_FINAL","ARTIFACT_PROPOSAL_CREATED","HUMAN_INPUT_REQUESTED","STAGE_BLOCKED","STAGE_COMPLETED"].includes(e.event.tag)).length,
          preserved:JSON.stringify(before)===JSON.stringify(coord.listRunEvents(runtime,first.id)),
          retryTags:later.map(e=>e.event.tag), retryStatus:coord.getRun(runtime,retry.id).status,
        }));
        await runStore.stopActiveProvider(runtime,retry.id);
        database.close();
      `, providerEnvironment(binary,state)) as {
        status:string; classification:string; failure:{tag:string;detail:string};
        diagnostic:{outcome:string;failurePhase:string;formatRepairAttempted:boolean};
        rejectedEffects:number; preserved:boolean; retryTags:string[]; retryStatus:string;
      };
      expect(output.status).toBe("FAILED");
      expect(output.classification).toBe(unoffered?"PROVIDER_FAILURE":"PRECONDITION_FAILED");
      expect(output.failure.tag).toBe(unoffered?"PROVIDER_FAILED":"PRODUCTIVE_INVOCATION_FAILED");
      expect(output.failure.detail).toContain(unoffered?"not offered":mode==="stage-missing-proof"?"does not exist":"hash does not match");
      expect(output.diagnostic).toMatchObject(unoffered
        ? {outcome:"INVALID_OUTPUT",failurePhase:"ADMISSION",formatRepairAttempted:false}
        : {outcome:"SUCCEEDED",formatRepairAttempted:false});
      expect(output.rejectedEffects).toBe(0);
      expect(output.preserved).toBe(true);
      expect(output.retryTags).toContain("AGENT_MESSAGE_FINAL");
      expect(output.retryTags).toContain(control?.tag??"ARTIFACT_PROPOSAL_CREATED");
      expect(output.retryStatus).not.toBe("FAILED");
      if(control?.tag==="HUMAN_INPUT_REQUESTED") expect(output.retryStatus).toBe("WAITING_FOR_INPUT");
      if(control?.tag==="STAGE_BLOCKED") expect(output.retryStatus).toBe("BLOCKED");
    },
  );

  it.each(["sqlite", "nonregular", "unreadable"] as const)(
    "EV-T05 preserves local R1 %s failure origin at actual confirmation",
    (kind) => {
      const repository = createRepository();
      const state = tempDir("order-daemon-evidence-origin-");
      const binary = createFakeOpenCode("fix");
      const output = bunEval(`
        const sql = await import("./src/shell/sqlite.ts");
        const rt = await import("./src/shell/runtime.ts");
        const coord = await import("./src/daemon/coordinator.ts");
        const database = sql.openOrderDatabase(${JSON.stringify(state)});
        const runtime = coord.createCoordinatorRuntime(database,${JSON.stringify(state)},process.env,{
          version:4,model:{providerID:"opencode",id:"glm-5.3-flash-free"},repositoryRoots:[${JSON.stringify(repository)}],referenceRoots:[],
        });
        const created = await coord.createWorkItem(runtime,{projectId:"fixture",schemaId:"change-v2",title:"Evidence origin",concernIds:["shell"]});
        ${evidenceConfirmationFault("STAGE",kind,1)}
        const run = await coord.startStageRun(runtime,created.id,"INTERACTIVE");
        await Promise.allSettled([...runtime.stageTurnTasks.values()]);
        const events = coord.listRunEvents(runtime,run.id);
        const failure = events.findLast(e=>e.event.tag==="PROVIDER_FAILED"||e.event.tag==="PRODUCTIVE_INVOCATION_FAILED")?.event;
        console.log(JSON.stringify({injected:evidenceFaultObserved,run:coord.getRun(runtime,run.id),
          work:coord.getWorkItem(runtime,created.id),stopped:runtime.schedulerStopped,
          infrastructure:runtime.infrastructureFault?.message??null,failure:failure??null,
          effects:events.filter(e=>["AGENT_MESSAGE_FINAL","ARTIFACT_PROPOSAL_CREATED","STAGE_COMPLETED","CONFORMANCE_PASSED"].includes(e.event.tag)).length}));
        database.close();
      `,providerEnvironment(binary,state)) as {
        injected:unknown;run:{status:string;terminalClassification:string|null};work:{stage:string;status:string};
        stopped:boolean;infrastructure:string|null;failure:{tag:string;detail:string}|null;effects:number;
      };
      expect(output.injected).toMatchObject({lookup:1,kind,outcome:"SUCCEEDED"});
      expect(output.effects).toBe(0);
      expect(output.work).toMatchObject({stage:"R1",status:"ACTIVE"});
      if (kind==="sqlite") {
        expect(output).toMatchObject({stopped:true,infrastructure:expect.stringContaining("injected evidence database read"),
          run:{status:"RUNNING",terminalClassification:null},failure:null});
      } else {
        expect(output.run).toMatchObject({status:"FAILED",terminalClassification:"PRECONDITION_FAILED"});
        expect(output.failure).toMatchObject({tag:"PRODUCTIVE_INVOCATION_FAILED",
          detail:expect.stringContaining(kind==="nonregular"?"not a regular file":"cannot read")});
      }
    },
  );

  it("records causal admission evidence and applies no effects for a provider-success invalid STAGE batch", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-invalid-stage-batch-");
    const binary = createFakeOpenCode("stage-invalid-batch");

    const output = bunEval(`
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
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
        schemaId: "change-v1",
        title: "invalid batch",
        concernIds: ["shell"],
      });
      const run = await coord.startStageRun(runtime, created.id, "INTERACTIVE");
      await Promise.all([...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)));
      const settled = coord.getRun(runtime, run.id);
      const events = coord.listRunEvents(runtime, run.id);
      const diagnosticRefs = events
        .filter((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED")
        .flatMap((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" ? event.event.evidence : []);
      const admissionRef = diagnosticRefs.find((ref) =>
        ref.relativePath.endsWith("/order-stage-batch-admission.json")
      );
      const admission = admissionRef === undefined
        ? null
        : JSON.parse(new TextDecoder().decode(
            rt.readRunEvidenceBytes(runtime.stateRoot, run.id, admissionRef.relativePath),
          ));
      const failure = events.findLast((event) => event.event.tag === "PROVIDER_FAILED");
      console.log(JSON.stringify({
        status: settled.status,
        classification: settled.terminalClassification,
        messages: events.filter((event) => event.event.tag === "AGENT_MESSAGE_FINAL").length,
        admission,
        failure: failure?.event ?? null,
      }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      status: string;
      classification: string | null;
      messages: number;
      admission: {
        phase: string;
        code: string;
        eventTags: string[];
        truncated: boolean;
      } | null;
      failure: { tag: string; detail: string; evidence: Array<{ relativePath: string }> } | null;
    };

    expect(output.status).toBe("FAILED");
    expect(output.classification).toBe("PROVIDER_FAILURE");
    expect(output.messages).toBe(0);
    expect(output.admission).toEqual({
      phase: "ORDER_STAGE_BATCH_ADMISSION",
      code: "MULTIPLE_AGENT_MESSAGES",
      eventTags: ["AGENT_MESSAGE_FINAL", "AGENT_MESSAGE_FINAL"],
      truncated: false,
    });
    expect(output.failure).toMatchObject({
      tag: "PROVIDER_FAILED",
      detail: "Agent result could not be accepted",
    });
    expect(output.failure?.evidence.some((ref) =>
      ref.relativePath.endsWith("/order-stage-batch-admission.json")
    )).toBe(true);
  });
});
