import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  bunEval,
  createFakeOpenCode,
  createRepository,
  ensureFixtureDist,
  providerEnvironment,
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
  it("U2-P06-STARTUP-CUSTODY rejects corrupt durable authority before recovery effects", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-durable-startup-");
    const output = bunEval(`var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

      const custody = await import("./src/shell/runtime.ts");
      custody.claimStateRootCustody(${JSON.stringify(state)});
      ${seedSignoffScript(repository, state)}
      const cfg = await import("./src/shell/config.ts");
      const srv = await import("./src/daemon/server.ts");
      const fs = await import("node:fs");
      cfg.writeOrderConfig(runtime.stateRoot, runtime.config);
      approvalAuthority.requireDurableCoordinatorOwnership(runtime);
      // Shared durable validation must not consume unavailable local material.
      const movedRoot = repositoryRoot + ".unavailable";
      fs.renameSync(repositoryRoot, movedRoot);
      try { approvalAuthority.requireDurableCoordinatorOwnership(runtime); }
      finally { fs.renameSync(movedRoot, repositoryRoot); }
      const before = JSON.stringify(coord.getWorkItem(runtime, work));
      const beforeRuns = JSON.stringify(coord.listRuns(runtime, work));
      database.query("UPDATE approvals SET packageHash=?2 WHERE id=?1").run(approval.id, rt.sha256Text("corrupt durable package"));
      await sql.closeOrderDatabase(runtime.stateRoot, database);
      let refusal = "";
      try {
        const daemon = await srv.startOrderDaemon({
          ...process.env, PONTIVUS_ORDER_STATE_ROOT: runtime.stateRoot,
          PONTIVUS_ORDER_BIND: "127.0.0.1:" + (20000 + (process.pid % 20000)),
        });
        await daemon.stop();
      } catch (error) { refusal = error instanceof Error ? error.message : String(error); }
      const tokenCreated = fs.existsSync(rt.statePaths(runtime.stateRoot).daemonToken);
      const finalCustody = JSON.parse(fs.readFileSync(rt.statePaths(runtime.stateRoot).custody, "utf8")).state;
      const reopened = sql.openOrderDatabase(runtime.stateRoot);
      const observed = coord.createCoordinatorRuntime(reopened, runtime.stateRoot, process.env, runtime.config);
      try {
        console.log(JSON.stringify({ refusal, tokenCreated, finalCustody,
          itemUnchanged: JSON.stringify(coord.getWorkItem(observed, work)) === before,
          runsUnchanged: JSON.stringify(coord.listRuns(observed, work)) === beforeRuns }));
      } finally { reopened.close(); }
    `) as {
      refusal: string;
      tokenCreated: boolean;
      finalCustody: string;
      itemUnchanged: boolean;
      runsUnchanged: boolean;
    };
    expect(output.refusal).toContain(
      "approval closure does not match the signed package hash",
    );
    expect(output).toMatchObject({
      tokenCreated: false,
      finalCustody: "DRAINED",
      itemUnchanged: true,
      runsUnchanged: true,
    });
  });

  it("U2-P06-FOREGROUND-LOSS refuses same-boot restart before any recovery effect", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-foreground-loss-");
    ensureFixtureDist();
    const output = bunEval(
      `var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

      const custody = await import("./src/shell/runtime.ts");
      custody.claimStateRootCustody(${JSON.stringify(state)});
      ${seedSignoffScript(repository, state)}
      const cfg = await import("./src/shell/config.ts");
      const fs = await import("node:fs");
      const srv = await import("./src/daemon/server.ts");
      const stateRoot = runtime.stateRoot;
      cfg.writeOrderConfig(stateRoot, {...runtime.config,model:null});
      const task = (await coord.listExecutionTasks(runtime, work))[0];
      const context = await approvalAuthority.approvalContext(runtime, approval, task, "BUILDER");
      const abandoned = {
        id: rt.newRunId(), workItemId: work, executionTaskId: task.id,
        stage: "EXECUTION", mode: "UNATTENDED", role: "BUILDER", triggerEventId: null,
        status: "RUNNING", attempt: 1, baselineCommit: approval.baselineCommit,
        contextHash: context.contextHash, providerSessionId: null, terminalClassification: null,
        startedAt: rt.nowIsoDateTime(), endedAt: null,
      };
      await sql.closeOrderDatabase(stateRoot, database);
      const probe = Bun.serve({hostname:"127.0.0.1",port:0,fetch:()=>new Response("probe")});
      const port = probe.port;
      await probe.stop(true);
      const environment = {...process.env,PONTIVUS_ORDER_STATE_ROOT:stateRoot,PONTIVUS_ORDER_BIND:"127.0.0.1:"+port};
      delete environment.INVOCATION_ID;
      const ready = stateRoot + "/foreground-ready";
      const childScript = [
        'const fs=await import("node:fs");',
        'const srv=await import("./src/daemon/server.ts");',
        'const runStore=await import("./src/daemon/run.ts");',
        'const daemon=await srv.startOrderDaemon(process.env);',
        'const run='+JSON.stringify(abandoned)+';',
        'daemon.database.query("UPDATE executionTasks SET state=\\'RUNNING\\' WHERE id=?1").run(run.executionTaskId);',
        'runStore.insertRun(daemon.coordinator,run);',
        'fs.writeFileSync('+JSON.stringify(ready)+',"ready");',
        'await new Promise(()=>{});',
      ].join("\\n");
      const child = Bun.spawn(["bun","--eval",childScript],{env:environment,stdout:"ignore",stderr:"inherit"});
      try {
        for(let i=0;i<500&&!fs.existsSync(ready);i++){
          if(child.exitCode!==null) throw new Error("foreground daemon exited before admission");
          await Bun.sleep(10);
        }
        if(!fs.existsSync(ready)) throw new Error("foreground daemon did not become ready");
        const paths=rt.statePaths(stateRoot);
        const record=JSON.parse(fs.readFileSync(paths.custody,"utf8"));
        if(record.state!=="OWNED"||record.mode!=="FOREGROUND"||record.pid!==child.pid) throw new Error("wrong live custody");
        let competingRefused=false;
        try { const other=await srv.startOrderDaemon(environment); await other.stop(); }
        catch(error){competingRefused=true;}
        child.kill("SIGKILL");
        await child.exited;
        const snapshot=()=>JSON.stringify(Object.fromEntries(
          [paths.custody,paths.database,paths.database+"-wal",paths.database+"-shm",paths.daemonToken,paths.config].map(
            path=>[path,fs.existsSync(path)?rt.sha256(new Uint8Array(fs.readFileSync(path))):null]
          )
        ));
        const before=snapshot();
        let refusal="";
        try { const restart=await srv.startOrderDaemon(environment); await restart.stop(); }
        catch(error){refusal=error instanceof Error?error.message:String(error);}
        const unchanged=snapshot()===before;
        // Read only after comparing every durable file; no restart was admitted.
        const reopened=sql.openOrderDatabase(stateRoot);
        const observed=coord.createCoordinatorRuntime(reopened,stateRoot,process.env,runtime.config);
        try {
          const retained=runStore.getRun(observed,abandoned.id);
          console.log(JSON.stringify({competingRefused,refusal,unchanged,retained:retained.status,
            runCount:coord.listRuns(observed,work).filter(run=>run.executionTaskId===task.id).length,
            custody:JSON.parse(fs.readFileSync(paths.custody,"utf8")).state}));
        } finally {reopened.close();}
      } finally {
        if(child.exitCode===null&&child.signalCode===null)child.kill("SIGKILL");
        await child.exited;
      }
    `,
      providerEnvironment(createFakeOpenCode("fix"), state),
    ) as {
      competingRefused: boolean;
      refusal: string;
      unchanged: boolean;
      retained: string;
      runCount: number;
      custody: string;
    };
    expect(output.competingRefused).toBe(true);
    expect(output.refusal).toContain("unproved same-boot owner");
    expect(output).toMatchObject({
      unchanged: true,
      retained: "RUNNING",
      runCount: 1,
      custody: "OWNED",
    });
  });

  it("U2-P06-SHUTDOWN-CUSTODY drains admitted HTTP operations before releasing state ownership", () => {
    const state = tempDir("order-daemon-http-drain-");
    ensureFixtureDist();
    const output = bunEval(`
      const fs = await import("node:fs");
      const rt = await import("./src/shell/runtime.ts");
      const cfg = await import("./src/shell/config.ts");
      const srv = await import("./src/daemon/server.ts");
      const http = await import("node:http");
      const stateRoot = ${JSON.stringify(state)};
      rt.claimStateRootCustody(stateRoot);
      cfg.writeOrderConfig(stateRoot, cfg.buildOrderConfig(null, [], []));
      await rt.settleStateRootCustody(stateRoot);
      const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("x") });
      const port = probe.port;
      await probe.stop(true);
      const daemon = await srv.startOrderDaemon({
        ...process.env, PONTIVUS_ORDER_STATE_ROOT: stateRoot,
        PONTIVUS_ORDER_BIND: "127.0.0.1:" + port,
      });
      const token = rt.loadDaemonToken(stateRoot);
      const custodyState = () => JSON.parse(fs.readFileSync(rt.statePaths(stateRoot).custody, "utf8")).state;
      const headers = { authorization: "Bearer " + token, "content-type": "application/json", "content-length": 2 };
      let request;
      const response = new Promise((resolve, reject) => {
        request = http.request(daemon.http.bind.origin + "/api/auth/connect-token",
          { method: "POST", headers }, res => {
            res.resume();
            res.on("end", () => resolve(res.statusCode));
            res.on("error", reject);
          });
        request.on("error", reject);
        request.setTimeout(10000, () => request.destroy(new Error("fixture request did not settle")));
        request.write("{");
      });
      let stopping;
      try {
        for (let attempt = 0; attempt < 100 && daemon.http.server.pendingRequests === 0; attempt++) await Bun.sleep(10);
        if (daemon.http.server.pendingRequests !== 1) throw new Error("request was not admitted");
        let stopped = false;
        stopping = daemon.stop().then(() => { stopped = true; });
        const rejected = await fetch(daemon.http.bind.origin + "/api/health");
        const during = { stopped, custody: custodyState(), databaseOpen: daemon.database.query("SELECT 1 AS value").get().value === 1 };
        request.end("}");
        const admittedStatus = await response;
        await stopping;
        let databaseClosed = false;
        try { daemon.database.query("SELECT 1").get(); } catch { databaseClosed = true; }
        console.log(JSON.stringify({ during, rejected: rejected.status, admittedStatus, databaseClosed, after: custodyState() }));
      } finally {
        if (!request.writableEnded && !request.destroyed) request.end("}");
        await response.catch(() => undefined);
        await (stopping ?? daemon.stop());
      }
    `) as {
      during: { stopped: boolean; custody: string; databaseOpen: boolean };
      rejected: number;
      admittedStatus: number;
      databaseClosed: boolean;
      after: string;
    };
    expect(output).toEqual({
      during: { stopped: false, custody: "OWNED", databaseOpen: true },
      rejected: 503,
      admittedStatus: 200,
      databaseClosed: true,
      after: "DRAINED",
    });
  });

  it("blocks a stage completion that has no lifecycle output artifact", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-empty-stage-output-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-empty-output"),
    );

    const output = bunEval(
      `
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
        title: "empty R1 output",
        concernIds: ["shell"],
      });
      const run = await coord.startStageRun(runtime, created.id, "INTERACTIVE");
      await Promise.all(
        [...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)),
      );
      const settled = coord.getRun(runtime, run.id);
      const after = coord.getWorkItem(runtime, created.id);
      const events = coord.listRunEvents(runtime, run.id);
      console.log(JSON.stringify({
        runStatus: settled.status,
        stage: after.stage,
        completionCount: events.filter((event) =>
          event.event.tag === "STAGE_COMPLETED"
        ).length,
        failures: events
          .filter((event) => event.event.tag === "CONFORMANCE_FAILED")
          .map((event) => event.event.tag === "CONFORMANCE_FAILED"
            ? event.event.summary
            : ""),
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      runStatus: string;
      stage: string;
      completionCount: number;
      failures: string[];
    };

    expect(output).toEqual({
      runStatus: "BLOCKED",
      stage: "R1",
      completionCount: 1,
      failures: [
        "stage completion requires exactly one current output ArtifactRef; received 0",
      ],
    });
  });

  it("preserves schema-outcome conformance after exact output binding passes", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-kind-invalid-r1-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-invalid-r1"),
    );

    const output = bunEval(
      `
      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
      const repo = await import("./src/shell/repository.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const authority = await import("./src/daemon/authority.ts");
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
        schemaId: "audit-v1",
        title: "audit completion mismatch",
        concernIds: ["shell"],
      });
      sql.promoteIdeaToR1(database, created.id);
      const workItem = coord.getWorkItem(runtime, created.id);
      const outputPath =
        "docs/order/work-items/" + workItem.id + "/research.md";
      fs.mkdirSync(path.dirname(path.join(repositoryRoot, outputPath)), {
        recursive: true,
      });
      fs.writeFileSync(path.join(repositoryRoot, outputPath), "# Audit research\\n");
      const artifact = await authority.currentFileArtifact(
        runtime,
        workItem,
        outputPath,
        "R1",
        "P1",
      );
      fs.writeFileSync(
        path.join(path.dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN), "binding-id"),
        artifact.id,
      );
      const priorRun = runStore.insertRun(runtime, {
        id: rt.newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "COMPLETED",
        attempt: 1,
        baselineCommit: await repo.resolveHeadCommit(repositoryRoot),
        contextHash: rt.sha256Text("prior-audit-r1-draft"),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: rt.nowIsoDateTime(),
        endedAt: rt.nowIsoDateTime(),
      });
      runStore.appendRunEvent(runtime, priorRun.id, {
        tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "AUDIT_COMPLETE" },
        artifactRefIds: [artifact.id],
      });
      runStore.appendRunEvent(runtime, priorRun.id, {
        tag: "CONFORMANCE_PASSED",
        stage: "R1",
        outputArtifactRefIds: [artifact.id],
        contextHash: priorRun.contextHash,
        evidence: [],
      });

      const run = await coord.startStageRun(runtime, created.id, "INTERACTIVE");
      await Promise.all(
        [...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)),
      );
      const settled = coord.getRun(runtime, run.id);
      const after = coord.getWorkItem(runtime, created.id);
      const events = coord.listRunEvents(runtime, run.id);
      console.log(JSON.stringify({
        runStatus: settled.status,
        stage: after.stage,
        failures: events
          .filter((event) => event.event.tag === "CONFORMANCE_FAILED")
          .map((event) => event.event.tag === "CONFORMANCE_FAILED"
            ? event.event.summary
            : ""),
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      runStatus: string;
      stage: string;
      failures: string[];
    };

    expect(output).toEqual({
      runStatus: "BLOCKED",
      stage: "R1",
      failures: ["R1 outcome CONFIRMED is invalid for schema audit-v1"],
    });
  });

  it.each([false,true])("EV-T03 promotes exact R1 completion only with admitted evidence (unoffered=%s)", (unoffered) => {
    const repository = createRepository();
    const state = tempDir("order-daemon-bound-r1-");
    const binary = createFakeOpenCode("stage-bound-r1");

    const output = bunEval(
      `
      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
      const repo = await import("./src/shell/repository.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const authority = await import("./src/daemon/authority.ts");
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
        title: "bound R1 output",
        concernIds: ["shell"],
      });
      sql.promoteIdeaToR1(database, created.id);
      const workItem = coord.getWorkItem(runtime, created.id);
      const outputPath =
        "docs/order/work-items/" + workItem.id + "/research.md";
      fs.mkdirSync(path.dirname(path.join(repositoryRoot, outputPath)), {
        recursive: true,
      });
      fs.writeFileSync(path.join(repositoryRoot, outputPath), "# Change research\\n");
      const artifact = await authority.currentFileArtifact(
        runtime,
        workItem,
        outputPath,
        "R1",
        "P1",
      );
      fs.writeFileSync(
        path.join(path.dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN), "binding-id"),
        artifact.id,
      );
      fs.writeFileSync(path.join(path.dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN),"ordered-outputs.json"),
        JSON.stringify([JSON.stringify([
          {tag:"AGENT_MESSAGE_FINAL",text:"stage completion prepared",evidence:${JSON.stringify(unoffered ? [{relativePath:"src/target.ts",sha256:"sha256:"+"a".repeat(64),mediaType:"text/plain"}] : [])}},
          {tag:"STAGE_COMPLETED",completion:{stage:"R1",outcome:"CONFIRMED"},artifactRefIds:[artifact.id]},
        ])]));
      const priorRun = runStore.insertRun(runtime, {
        id: rt.newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "COMPLETED",
        attempt: 1,
        baselineCommit: await repo.resolveHeadCommit(repositoryRoot),
        contextHash: rt.sha256Text("prior-change-r1-draft"),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: rt.nowIsoDateTime(),
        endedAt: rt.nowIsoDateTime(),
      });
      runStore.appendRunEvent(runtime, priorRun.id, {
        tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" },
        artifactRefIds: [artifact.id],
      });
      runStore.appendRunEvent(runtime, priorRun.id, {
        tag: "CONFORMANCE_PASSED",
        stage: "R1",
        outputArtifactRefIds: [artifact.id],
        contextHash: priorRun.contextHash,
        evidence: [],
      });

      const run = await coord.startStageRun(runtime, created.id, "INTERACTIVE");
      await Promise.all(
        [...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)),
      );
      const settled = coord.getRun(runtime, run.id);
      const after = coord.getWorkItem(runtime, created.id);
      const events = coord.listRunEvents(runtime, run.id);
      const conformance = events.findLast((event) =>
        event.event.tag === "CONFORMANCE_PASSED"
      );
      console.log(JSON.stringify({
        runStatus: settled.status,
        stage: after.stage,
        conformanceOutput:
          conformance?.event.tag === "CONFORMANCE_PASSED"
            ? conformance.event.outputArtifactRefIds
            : [],
        expectedArtifact: artifact.id,
        terminalClassification:settled.terminalClassification,
        providerEffects:events.filter(event=>["AGENT_MESSAGE_FINAL","STAGE_COMPLETED","CONFORMANCE_PASSED"].includes(event.event.tag)).map(event=>event.event.tag),
        failure:events.findLast(event=>event.event.tag==="PROVIDER_FAILED")?.event??null,
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      runStatus: string;
      stage: string;
      conformanceOutput: string[];
      expectedArtifact: string;
      terminalClassification:string|null;
      providerEffects:string[];
      failure:{detail:string}|null;
    };

    if (unoffered) {
      expect(output.runStatus).toBe("FAILED");
      expect(output.stage).toBe("R1");
      expect(output.terminalClassification).toBe("PROVIDER_FAILURE");
      expect(output.failure?.detail).toContain("not offered");
      expect(output.providerEffects).toEqual([]);
      expect(output.conformanceOutput).toEqual([]);
    } else {
      expect(output.runStatus).toBe("COMPLETED");
      expect(output.stage).toBe("R2");
      expect(output.conformanceOutput).toEqual([output.expectedArtifact]);
      expect(output.providerEffects).toContain("STAGE_COMPLETED");
    }
  });

  it("keeps sign-off package inspection read-only when current Markdown diverges", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signoff-recovery-");

    const output = bunEval(
      seedSignoffScript(
        repository,
        state,
        `var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

        const fsForRecovery = await import("node:fs");
        fsForRecovery.writeFileSync(
          repositoryRoot + "/docs/plan.md",
          "plan changed after conformance\\n",
        );
        const beforeWorkItem = coord.getWorkItem(runtime, work);
        const beforeArtifactCount = coord.listArtifacts(runtime, work).length;
        const beforeBytes = fsForRecovery.readFileSync(
          repositoryRoot + "/docs/plan.md",
          "utf8",
        );
        const serverForRecovery = await import("./src/daemon/server.ts");
        let error = null;
        let classified = null;
        try {
          await approvalAuthority.computeSignoffPackage(runtime, work);
        } catch (caught) {
          error = caught instanceof Error ? caught.message : String(caught);
          classified = serverForRecovery.classifyHttpFailure(caught);
        }
        const recovered = coord.getWorkItem(runtime, work);
        const afterArtifactCount = coord.listArtifacts(runtime, work).length;
        const afterBytes = fsForRecovery.readFileSync(
          repositoryRoot + "/docs/plan.md",
          "utf8",
        );
        let wrongOwnerError = null;
        try {
          await coord.reconcileWorkItemAuthority(runtime, work, "DESIGN");
        } catch (caught) {
          wrongOwnerError = caught instanceof Error ? caught.message : String(caught);
        }
        const afterWrongOwner = coord.getWorkItem(runtime, work);
        const reconciled = await coord.reconcileWorkItemAuthority(runtime, work, "PLAN");
        const finalArtifactCount = coord.listArtifacts(runtime, work).length;
        const finalBytes = fsForRecovery.readFileSync(
          repositoryRoot + "/docs/plan.md",
          "utf8",
        );
        console.log(JSON.stringify({
          error,
          classified,
          stage: recovered.stage,
          status: recovered.status,
          projectionUnchanged:
            JSON.stringify(recovered) === JSON.stringify(beforeWorkItem),
          artifactCountUnchanged: afterArtifactCount === beforeArtifactCount,
          bytesUnchanged: afterBytes === beforeBytes,
          wrongOwnerError,
          wrongOwnerStateUnchanged:
            JSON.stringify(afterWrongOwner) === JSON.stringify(recovered),
          reconciled: {
            stage: reconciled.stage,
            status: reconciled.status,
            outcome: reconciled.outcome,
          },
          recoveryArtifactCountUnchanged: finalArtifactCount === beforeArtifactCount,
          recoveryBytesUnchanged: finalBytes === beforeBytes,
        }));
        database.close();
        process.exit(0);
      `,
      ),
    ) as {
      error: string | null;
      classified: {
        status: number;
        code: string;
        message: string;
        sourceDiagnostic: null;
        staleAuthorityOwner: string | null;
      } | null;
      stage: string;
      status: string;
      projectionUnchanged: boolean;
      artifactCountUnchanged: boolean;
      bytesUnchanged: boolean;
      wrongOwnerError: string | null;
      wrongOwnerStateUnchanged: boolean;
      reconciled: { stage: string; status: string; outcome: string | null };
      recoveryArtifactCountUnchanged: boolean;
      recoveryBytesUnchanged: boolean;
    };

    expect(output.error).toMatch(/missing or stale: PLAN/);
    expect(output.classified).toMatchObject({
      status: 409,
      code: "STALE_AUTHORITY",
      sourceDiagnostic: null,
      staleAuthorityOwner: "PLAN",
    });
    expect(output).toMatchObject({
      stage: "AWAITING_SIGNOFF",
      status: "ACTIVE",
    });
    expect(output.projectionUnchanged).toBe(true);
    expect(output.artifactCountUnchanged).toBe(true);
    expect(output.bytesUnchanged).toBe(true);
    expect(output.wrongOwnerError).toMatch(/owner changed/);
    expect(output.wrongOwnerStateUnchanged).toBe(true);
    expect(output.reconciled).toEqual({
      stage: "PLAN",
      status: "ACTIVE",
      outcome: null,
    });
    expect(output.recoveryArtifactCountUnchanged).toBe(true);
    expect(output.recoveryBytesUnchanged).toBe(true);
  });

  it("does not misclassify an unavailable WorkItem root as semantic approval staleness", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-precondition-");

    const output = bunEval(
      seedSignoffScript(repository, state) +
        `var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

      const fsForFailure = await import("node:fs");
      const server = await import("./src/daemon/server.ts");
      fsForFailure.rmSync((runtime.config.repositoryRoots[0] + "/docs/order/work-items"), { recursive: true, force: true });
      fsForFailure.writeFileSync((runtime.config.repositoryRoots[0] + "/docs/order/work-items"), "not a directory");
      const before = coord.getWorkItem(runtime, work);
      let verdict = null;
      let classification = null;
      let message = "";
      try {
        verdict = await approvalAuthority.approvalFreshness(runtime, approval);
      } catch (error) {
        classification = server.classifyHttpFailure(error);
        message = error instanceof Error ? error.message : String(error);
      }
      console.log(JSON.stringify({
        verdict,
        classification,
        message,
        workItemUnchanged:
          JSON.stringify(coord.getWorkItem(runtime, work)) === JSON.stringify(before),
        runCount: coord.listRuns(runtime, work).length,
      }));
      database.close();
    `,
    ) as {
      verdict: unknown;
      classification: {
        code: string;
        staleAuthorityOwner: string | null;
        sourceDiagnostic: unknown;
      } | null;
      message: string;
      workItemUnchanged: boolean;
      runCount: number;
    };

    // SD-04B: an unavailable WorkItem root is a repository/structural
    // precondition, never a semantic approval-staleness finding. The freshness
    // observer fails closed and the HTTP classification owner reports a plain
    // current-state conflict with no stale owner and no source diagnostic.
    expect(output.verdict).toBeNull();
    expect(output.classification).toMatchObject({
      code: "CURRENT_STATE_CONFLICT",
      staleAuthorityOwner: null,
      sourceDiagnostic: null,
    });
    expect(output.message).toMatch(/WorkItem root/);
    expect(output.workItemUnchanged).toBe(true);
    expect(output.runCount).toBe(5);
  });

  it("materializes current lifecycle Markdown snapshots from latest STAGE lineage", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-current-lifecycle-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });
    writeFileSync(join(repository, "docs", "plan.md"), "plan original\n");

    const output = bunEval(`var artifactCommands = artifactCommands ?? await import("./src/daemon/artifact-commands.ts");

      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const authority = await import("./src/daemon/authority.ts");
      const run = await import("./src/daemon/run.ts");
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
      const workItem = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "current lifecycle",
        concernIds: ["shell"],
      });
      sql.updateWorkItemLifecycle(database, workItem.id, {
        stage: "R3",
        status: "ACTIVE",
        outcome: null,
      });
      const beforeBytes = new TextEncoder().encode("plan original\\n");
      const plan = {
        id: rt.newArtifactRefId(),
        workItemId: workItem.id,
        repositoryPath: "docs/plan.md",
        role: "PLAN",
        authorityLayer: "P7",
        sha256: rt.sha256(beforeBytes),
        gitCommit: null,
      };
      sql.storeArtifact(database, plan);
      const runRow = run.insertRun(runtime, {
        id: rt.newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "PLAN",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: run.nextAttempt(runtime, workItem.id, "PLAN", null),
        baselineCommit: await (await import("./src/shell/repository.ts")).resolveHeadCommit(${JSON.stringify(repository)}),
        contextHash: rt.sha256(new TextEncoder().encode("context")),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: rt.nowIsoDateTime(),
        endedAt: null,
      });
      run.appendRunEvent(runtime, runRow.id, {
        tag: "STAGE_COMPLETED",
        completion: { stage: "PLAN", outcome: "ACCEPTED" },
        artifactRefIds: [plan.id],
      });
      fs.writeFileSync(${JSON.stringify(repository)} + "/docs/plan.md", "plan externally changed\\n");

      const current = await coord.listCurrentLifecycleArtifacts(runtime, workItem.id);
      const drafts = await authority.currentStageDraftArtifacts(
        runtime,
        coord.getWorkItem(runtime, workItem.id),
        "PLAN",
      );
      const content = await artifactCommands.readArtifactContent(runtime, drafts[0].id);
      console.log(JSON.stringify({
        count: current.length,
        draftCount: drafts.length,
        oldId: plan.id,
        currentId: drafts[0]?.id ?? null,
        currentHash: drafts[0]?.sha256 ?? null,
        text: new TextDecoder().decode(content),
      }));
      database.close();
    `) as {
      count: number;
      draftCount: number;
      oldId: string;
      currentId: string | null;
      currentHash: string | null;
      text: string;
    };

    expect(output.count).toBe(0);
    expect(output.draftCount).toBe(1);
    expect(output.currentId).not.toBe(output.oldId);
    expect(output.currentHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(output.text).toBe("plan externally changed\n");
  });

  it("returns direct PLAN Markdown edits to PLAN and rejects direct R3 mutation", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-direct-edit-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });
    writeFileSync(join(repository, "docs", "plan.md"), "plan before\n");
    writeFileSync(join(repository, "docs", "r3.md"), "r3 before\n");

    const output = bunEval(`var artifactCommands = artifactCommands ?? await import("./src/daemon/artifact-commands.ts");
var stagePromptOwner = stagePromptOwner ?? await import("./src/daemon/stage-prompt.ts");

      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const authority = await import("./src/daemon/authority.ts");
      const stageOwner = await import("./src/daemon/stage.ts");
      const runStore = await import("./src/daemon/run.ts");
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
      const workItem = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "direct edit",
        concernIds: ["shell"],
      });
      sql.updateWorkItemLifecycle(database, workItem.id, {
        stage: "AWAITING_SIGNOFF",
        status: "ACTIVE",
        outcome: null,
      });
      const planBytes = new TextEncoder().encode("plan before\\n");
      const r3Bytes = new TextEncoder().encode("r3 before\\n");
      const plan = {
        id: rt.newArtifactRefId(),
        workItemId: workItem.id,
        repositoryPath: "docs/plan.md",
        role: "PLAN",
        authorityLayer: "P7",
        sha256: rt.sha256(planBytes),
        gitCommit: null,
      };
      const r3 = {
        id: rt.newArtifactRefId(),
        workItemId: workItem.id,
        repositoryPath: "docs/r3.md",
        role: "R3",
        authorityLayer: null,
        sha256: rt.sha256(r3Bytes),
        gitCommit: null,
      };
      sql.storeArtifact(database, plan);
      sql.storeArtifact(database, r3);
      const priorPlanRun = runStore.insertRun(runtime, {
        id: rt.newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "PLAN",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "COMPLETED",
        attempt: 1,
        baselineCommit: "a".repeat(40),
        contextHash: "sha256:" + "a".repeat(64),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: "2026-11-11T04:00:00.000Z",
        endedAt: "2026-11-11T04:00:00.000Z",
      });
      runStore.appendRunEvent(runtime, priorPlanRun.id, {
        tag: "STAGE_COMPLETED", completion: { stage: "PLAN", outcome: "ACCEPTED" },
        artifactRefIds: [plan.id],
      });
      runStore.appendRunEvent(runtime, priorPlanRun.id, {
        tag: "CONFORMANCE_PASSED",
        stage: "PLAN",
        outputArtifactRefIds: [plan.id],
        contextHash: priorPlanRun.contextHash,
        evidence: [],
      });

      const saved = await artifactCommands.saveArtifactContent(runtime, plan.id, {
        expectedSha256: plan.sha256,
        markdown: "plan after\\n",
      });
      const after = coord.getWorkItem(runtime, workItem.id);
      const currentLifecycle = await coord.listCurrentLifecycleArtifacts(runtime, workItem.id);
      const currentPlan = currentLifecycle.find((artifact) => artifact.role === "PLAN") ?? null;
      const drafts = await authority.currentStageDraftArtifacts(runtime, after, "PLAN");
      const completionArtifacts = authority.currentStageCompletionArtifacts(
        runtime,
        after,
        "PLAN",
      );
      const contextState = await authority.resolveStageContextState(runtime, after, "PLAN");
      const prompt = await stagePromptOwner.stagePrompt(
        after,
        "PLAN",
        contextState.context,
        drafts,
        [],
        undefined,
        completionArtifacts,
        [],
        [],
        ${JSON.stringify(state)},
      );
      let r3Rejected = false;
      try {
        await artifactCommands.saveArtifactContent(runtime, r3.id, {
          expectedSha256: r3.sha256,
          markdown: "r3 after\\n",
        });
      } catch {
        r3Rejected = true;
      }
      console.log(JSON.stringify({
        saved,
        stage: after.stage,
        originalPlanId: plan.id,
        currentPlanId: currentPlan?.id ?? null,
        currentPlanSha256: currentPlan?.sha256 ?? null,
        draftCount: drafts.length,
        draftSha256: drafts[0]?.sha256 ?? null,
        promptHasDraft:
          prompt.includes("Current stage draft for review") &&
          prompt.includes("plan after"),
        completionArtifactId: completionArtifacts[0]?.id ?? null,
        promptHasCompletionBinding:
          completionArtifacts.length === 1 &&
          prompt.includes(completionArtifacts[0].id),
        conformanceCount: runStore.listRunEvents(runtime, priorPlanRun.id)
          .filter((event) => event.event.tag === "CONFORMANCE_PASSED").length,
        r3Rejected,
      }));
      database.close();
    `) as {
      saved: { tag: string; sha256: string };
      stage: string;
      originalPlanId: string;
      currentPlanId: string | null;
      currentPlanSha256: string | null;
      draftCount: number;
      draftSha256: string | null;
      promptHasDraft: boolean;
      completionArtifactId: string | null;
      promptHasCompletionBinding: boolean;
      conformanceCount: number;
      r3Rejected: boolean;
    };

    expect(output.saved.tag).toBe("UPDATED");
    expect(output.saved.sha256).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(output.stage).toBe("PLAN");
    expect(output.currentPlanId).not.toBeNull();
    expect(output.currentPlanId).not.toBe(output.originalPlanId);
    expect(output.currentPlanSha256).toBe(output.saved.sha256);
    expect(output.draftCount).toBe(1);
    expect(output.draftSha256).toBe(output.saved.sha256);
    expect(output.promptHasDraft).toBe(true);
    expect(output.completionArtifactId).toBe(output.currentPlanId);
    expect(output.promptHasCompletionBinding).toBe(true);
    expect(output.conformanceCount).toBe(1);
    expect(output.r3Rejected).toBe(true);
    expect(readFileSync(join(repository, "docs", "plan.md"), "utf8")).toBe(
      "plan after\n",
    );
    expect(readFileSync(join(repository, "docs", "r3.md"), "utf8")).toBe(
      "r3 before\n",
    );
  });

  it("reconciles a pending deterministic-path proposal from repository facts on the next coordinator pass", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-proposal-reconcile-");
    ensureFixtureDist();

    const output = bunEval(`var proposalPatch = proposalPatch ?? await import("./src/shell/proposal-patch.ts");

      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const cfg = await import("./src/shell/config.ts");
      const srv = await import("./src/daemon/server.ts");
      const runStore = await import("./src/daemon/run.ts");

      rt.claimStateRootCustody(${JSON.stringify(state)});
      cfg.writeOrderConfig(
        ${JSON.stringify(state)},
        cfg.buildOrderConfig(
          { providerID: "opencode", id: "glm-5.3-flash-free" },
          [${JSON.stringify(repository)}],
          [],
        ),
      );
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
      const workItem = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "proposal",
        concernIds: ["shell"],
      });
      sql.promoteIdeaToR1(database, workItem.id);
      const proposalPath =
        "docs/order/work-items/" + workItem.id + "/research.md";
      const absoluteProposal = path.join(${JSON.stringify(repository)}, proposalPath);
      fs.writeFileSync(absoluteProposal, "accepted\\n");
      const proposalDiff = Bun.spawnSync(
        ["git", "diff", "--no-index", "--binary", "--", "/dev/null", proposalPath],
        {
          cwd: ${JSON.stringify(repository)},
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      if (proposalDiff.exitCode !== 1) {
        throw new TypeError("failed to create proposal diff");
      }
      const diff = new TextDecoder().decode(proposalDiff.stdout);
      fs.rmSync(absoluteProposal);

      const baseline = await repo.resolveHeadCommit(${JSON.stringify(repository)});
      const run = runStore.insertRun(runtime, {
        id: rt.newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: 1,
        baselineCommit: baseline,
        contextHash: "sha256:" + "a".repeat(64),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: "2026-11-11T04:00:00.000Z",
        endedAt: null,
      });
      runStore.appendRunEvent(runtime, run.id, {
        tag: "STAGE_STARTED",
        stage: "R1",
        mode: "INTERACTIVE",
        contextHash: run.contextHash,
      });
      runStore.appendRunEvent(runtime, run.id, {
        tag: "AGENT_MESSAGE_FINAL",
        text: "proposal ready",
        evidence: [],
      });
      const proposal = runStore.appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: proposalPath,
        baseSha256: null,
        role: "R1",
        authorityLayer: "P1",
        unifiedDiff: diff,
        rationale: "test proposal", supersedesProposalEventId: null,
      });
      const absent = coord.readArtifactProposalTarget(runtime, proposal.id);
      if (absent.length !== 0) throw new Error("absent target returned bytes");
      fs.writeFileSync(absoluteProposal, "unexpected existing target\\n");
      let existingRejected = false;
      try { coord.readArtifactProposalTarget(runtime, proposal.id); } catch { existingRejected = true; }
      if (!existingRejected) throw new Error("pending new target existence concealed");
      fs.rmSync(absoluteProposal);
      const proof = await proposalPatch.verifyProposalPatchAdoption(
        ${JSON.stringify(repository)}, proposalPath, null, diff,
      );
      const intentId = rt.newRunEventId();
      proposalPatch.requireProposalIntentStagingAbsent(${JSON.stringify(repository)}, proposalPath, intentId);
      const intent = runStore.appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId: proposal.id,
        baseGitMode: proof.baseGitMode,
        postimageSha256: proof.postimageSha256,
      }, intentId);
      await proposalPatch.adoptProposalPatch(
        ${JSON.stringify(repository)}, proposalPath, null, diff, intent, proof,
      );

      // The actual source reconciliation runs before cold intent recovery.
      // It must not fabricate a settled lifecycle ArtifactRef from bytes
      // published by the unresolved intent.
      await coord.reconcileSources(runtime);
      const preRecoveryRefs = sql.loadArtifactsForWorkItem(database,workItem.id)
        .filter(artifact=>artifact.repositoryPath===proposalPath);
      if (preRecoveryRefs.length!==0) throw new Error("unsettled postimage acquired a second ArtifactRef");
      await sql.closeOrderDatabase(${JSON.stringify(state)},database);
      const daemon = await srv.startOrderDaemon({
        ...process.env,
        PONTIVUS_ORDER_STATE_ROOT: ${JSON.stringify(state)},
        PONTIVUS_ORDER_BIND: "127.0.0.1:" + (20000 + (process.pid % 20000)),
      });
      try {
        const events = coord.listRunEvents(daemon.coordinator, run.id);
        const adoptionRequests = events.filter((event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"
        );
        const disposition = events.find((event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
        );
        const finalRun = coord.getRun(daemon.coordinator,run.id);
        console.log(JSON.stringify({
          startupRecovered: disposition !== undefined,
          proposalEventId: proposal.id,
          intentEventId: intent.id,
          adoptionRequestCount: adoptionRequests.length,
          adoptionRequestEventId: adoptionRequests[0]?.id ?? null,
          adoptionRequestProposalEventId: adoptionRequests[0]?.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"
            ? adoptionRequests[0].event.proposalEventId : null,
          disposition: disposition?.event ?? null,
          exactRefs: sql.loadArtifactsForWorkItem(daemon.database,workItem.id)
            .filter(artifact=>artifact.repositoryPath===proposalPath).map(artifact=>artifact.id),
          runStatus:finalRun.status,
          runClassification:finalRun.terminalClassification,
          content: await Bun.file(absoluteProposal).text(),
          stage: coord.getWorkItem(daemon.coordinator, workItem.id).stage,
          proposalPath,
        }));
      } finally {
        await daemon.stop();
      }
    `) as {
      startupRecovered: boolean;
      proposalEventId: string;
      intentEventId: string;
      adoptionRequestCount: number;
      adoptionRequestEventId: string | null;
      adoptionRequestProposalEventId: string | null;
      disposition: {
        tag: string;
        disposition: string;
        proposalEventId: string;
        adoptedArtifactRefId: string;
      } | null;
      exactRefs: string[];
      runStatus: string;
      runClassification: string | null;
      content: string;
      stage: string;
      proposalPath: string;
    };

    expect(output.startupRecovered).toBe(true);
    expect(output.adoptionRequestCount).toBe(1);
    expect(output.adoptionRequestEventId).toBe(output.intentEventId);
    expect(output.adoptionRequestProposalEventId).toBe(output.proposalEventId);
    expect(output.disposition).toMatchObject({
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      disposition: "ADOPTED",
      proposalEventId: output.proposalEventId,
    });
    expect(output.exactRefs).toEqual([
      output.disposition?.adoptedArtifactRefId,
    ]);
    expect(output.runStatus).toBe("FAILED");
    expect(output.runClassification).toBe("COORDINATOR_INTERRUPTED");
    expect(output.content).toBe("accepted\n");
    expect(output.proposalPath).toMatch(/\/research\.md$/);
    expect(output.stage).toBe("R1");
  });
});
