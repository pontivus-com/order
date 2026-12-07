import {
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  bunEval,
  createFakeOpenCode,
  createFakeOpenCodeWithOutputs,
  createRepository,
  fixtureManifest,
  evidenceConfirmationFault,
  fixturePlan,
  fixtureTask,
  multiTaskPlan,
  providerEnvironment,
  runGit,
  seedSignoffScript,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";

registerDaemonCleanup();

// The runtime excludes a second admission while a drive owns a task. The
// fixture has no scheduler timer, so advance its actual decision passes
// until quiescence rather than assuming a single tick runs every role.
const driveExecutionFixture = `
  const driveExecutionFixture = async () => {
    const first = await coord.runCoordinatorTick(runtime);
    await coord.waitForExecutionDrains(runtime);
    let last = first;
    for (let pass = 0; last.result === "STARTED" && pass < 12; pass++) {
      last = await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
    }
    if (last.result !== "NO_WORK") throw new Error("Execution fixture did not reach quiescence");
    return first;
  };
`;

describe("daemon control plane", () => {
  it("U2-C07.02 scheduler returns only positively proved invalid initial specification", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-initial-specification-");
    const planPath = join(repository, "docs", "plan.md");
    writeFileSync(planPath, fixturePlan.replace('"gateIds":["test"]', '"gateIds":["test","missing"]'));
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    // Materialize an exact historical signed package at the persistence boundary.
    // Current Sign-off must reject it; this is not a successful Sign-off proof.
    const seed = seedSignoffScript(repository, state);
    const signoff = seed.indexOf("  const prepared = await coord.computeSignoffPackage(runtime, work);");
    if (signoff < 0) throw new Error("fixture sign-off boundary missing");
    const output = bunEval(seed.slice(0,signoff) + `
      const fs = await import("node:fs");
      const exec = await import("./src/daemon/execution.ts");
      const core = await import("./src/core/execution.ts");
      const canon = await import("./src/core/canonical.ts");
      const beforeSignoff = JSON.stringify(coord.getWorkItem(runtime,work));
      let rejectedSignoff = false;
      try { await coord.computeSignoffPackage(runtime,work); }
      catch(error) { rejectedSignoff = error.message.includes("unresolved gate: missing"); }
      if (!rejectedSignoff || beforeSignoff !== JSON.stringify(coord.getWorkItem(runtime,work)))
        throw new Error("current sign-off must reject invalid fixture specification");
      const closure = await authority.rematerializeCommittedApprovalClosure(runtime,seedWorkItem,baseline,outputs.R3);
      const existing = new Set(authority.listArtifacts(runtime,work).map(value=>value.id));
      for (const artifact of [closure.plan,closure.r3,...closure.material]) {
        if (!existing.has(artifact.id)) sql.storeArtifact(database,artifact);
      }
      for (const artifact of [closure.plan,...closure.material]) sql.storeArtifactDependency(database,closure.r3.id,artifact.id);
      const approval = {
        id:rt.newApprovalId(),workItemId:work,baselineCommit:baseline,sourceSha256:source.sha256,
        packageHash:rt.sha256Text(canon.canonicalApprovalPackageJson({
          workItemId:work,baselineCommit:baseline,sourceSha256:source.sha256,
          plan:closure.plan,r3:closure.r3,materialArtifacts:closure.material
        })),
        planArtifactRefId:closure.plan.id,r3ArtifactRefId:closure.r3.id,approvedAt:timestamp,approvedBy:"historical fixture"
      };
      const taskBlock = core.parseSignedTaskBlockFromPlan(await repo.readCommittedFile(repositoryRoot,baseline,closure.plan.repositoryPath));
      const [task] = core.materializeExecutionTasks(approval.id,taskBlock,[rt.newExecutionTaskId()]);
      sql.withTransaction(database,()=>{
        sql.storeApproval(database,approval);
        sql.storeExecutionTask(database,task);
        sql.updateWorkItemLifecycle(database,work,{stage:"EXECUTION",status:"ACTIVE",outcome:null});
      });
      await authority.verifyApprovalClosureBytes(runtime,approval);
      const snapshot=()=>JSON.stringify({
        owner:coord.getWorkItem(runtime,work),rows:sql.loadTaskStatesForApproval(database,approval.id),
        runs:coord.listRuns(runtime,work),review:sql.loadCandidateReviewEvents(database,approval.id)
      });
      const before=snapshot();
      const reject=async fn=>{try{await fn();return false;}catch(error){return authority.signedTaskSpecificationFailure(error);}};
      const readRefused=await reject(()=>coord.observeExecutionTaskActionEligibility(runtime,work,task.id,"START",approval.id,null,0));
      const manualRefused=await reject(()=>coord.startCurrentExecutionTask(runtime,work,task.id));
      const manualAndReadUnchanged=snapshot()===before;
      const sourcePath=repositoryRoot+"/"+source.path;
      const bytes=fs.readFileSync(sourcePath);
      fs.appendFileSync(sourcePath,"\\nExternal source drift.\\n");
      const stale=await exec.startEligibleTask(runtime);
      const staleUnchanged=stale===null&&snapshot()===before;
      fs.writeFileSync(sourcePath,bytes);
      const git=repositoryRoot+"/.git";
      fs.renameSync(git,git+".hidden");
      let missingUnchanged=false;
      try { missingUnchanged=(await exec.startEligibleTask(runtime))===null&&snapshot()===before; }
      finally { fs.renameSync(git+".hidden",git); }
      const result=await exec.startEligibleTask(runtime);
      const after=coord.getWorkItem(runtime,work);
      const oldRows=sql.loadTaskStatesForApproval(database,approval.id);
      const noRun=coord.listRuns(runtime,work).every(run=>run.executionTaskId===null);
      const repeated=await exec.startEligibleTask(runtime);
      console.log(JSON.stringify({rejectedSignoff,readRefused,manualRefused,manualAndReadUnchanged,staleUnchanged,missingUnchanged,
        returned:result===null&&after.stage==="PLAN"&&after.status==="ACTIVE",
        oldTaskBlocked:oldRows.length===1&&oldRows[0][0]===task.id&&oldRows[0][1]==="BLOCKED",
        noRun,repeated:repeated===null&&coord.getWorkItem(runtime,work).stage==="PLAN"}));
      database.close();
    `);
    expect(output).toEqual({rejectedSignoff:true,readRefused:true,manualRefused:true,manualAndReadUnchanged:true,
      staleUnchanged:true,missingUnchanged:true,returned:true,oldTaskBlocked:true,noRun:true,repeated:true});
  });

  it("U2-C07.01 exact Approval task membership preserves current and historical boundaries", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-approval-task-membership-");
    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const original = await coord.listExecutionTasks(runtime, work);
      const historic = {
        ...approval,
        id: rt.newApprovalId(),
        packageHash: rt.sha256Text("historic-package"),
        approvedAt: "2020-01-01T00:00:00.000Z",
      };
      sql.storeApproval(database, historic);
      const empty = await coord.listExecutionTasks(runtime, work, historic.id);
      sql.storeExecutionTask(database, {
        ...original[0],
        id: rt.newExecutionTaskId(),
        approvalId: historic.id,
        state: "BLOCKED",
      });
      const historical = await coord.listExecutionTasks(runtime, work, historic.id);
      const unavailable = {
        ...historic,
        id: rt.newApprovalId(),
        packageHash: rt.sha256Text("unavailable-package"),
        baselineCommit: "0".repeat(40),
      };
      sql.storeApproval(database, unavailable);
      sql.storeExecutionTask(database, {
        ...original[0],
        id: rt.newExecutionTaskId(),
        approvalId: unavailable.id,
      });
      const beforeRejectedObservations = JSON.stringify(coord.getWorkItem(runtime, work));
      let unavailableRejected = false;
      try {
        await coord.listExecutionTasks(runtime, work, unavailable.id);
      } catch {
        unavailableRejected = true;
      }
      const other = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "foreign approval owner",
        concernIds: ["shell"],
      });
      const foreign = {
        ...historic,
        id: rt.newApprovalId(),
        packageHash: rt.sha256Text("foreign-package"),
        workItemId: other.id,
      };
      sql.storeApproval(database, foreign);
      let foreignRejected = false;
      try {
        await coord.listExecutionTasks(runtime, work, foreign.id);
      } catch {
        foreignRejected = true;
      }
      const rejectedWorkItemUnchanged = beforeRejectedObservations === JSON.stringify(coord.getWorkItem(runtime, work));
      const current = await coord.listExecutionTasks(runtime, work);
      const explicitCurrent = await coord.listExecutionTasks(runtime, work, approval.id);
      sql.updateWorkItemLifecycle(database, work, { stage: "PLAN", status: "ACTIVE", outcome: null });
      const upstream = await coord.listExecutionTasks(runtime, work);
      const retained = await coord.listExecutionTasks(runtime, work, approval.id);
      const unavailableTaskCount = database
        .query("SELECT COUNT(*) AS count FROM executionTasks WHERE approvalId = ?1")
        .get(unavailable.id) as { count: number };
      console.log(JSON.stringify({
        empty: empty.length,
        historical: historical.map(task => task.state),
        unavailableRejected,
        unavailableTaskCount: unavailableTaskCount.count,
        foreignRejected,
        currentOnly: JSON.stringify(current) === JSON.stringify(original),
        explicitCurrent: JSON.stringify(explicitCurrent) === JSON.stringify(original),
        upstream: upstream.length,
        retained: JSON.stringify(retained) === JSON.stringify(original),
        workItemUnchanged: rejectedWorkItemUnchanged,
      }));
      database.close();
    `);
    expect(output).toEqual({
      empty: 0,
      historical: ["BLOCKED"],
      unavailableRejected: true,
      unavailableTaskCount: 1,
      foreignRejected: true,
      currentOnly: true,
      explicitCurrent: true,
      upstream: 0,
      retained: true,
      workItemUnchanged: true,
    });
  });

  it("requires explicit semantic classification for zero-diff builder success", () => {
    const acceptedRepository = createRepository();
    const acceptedState = tempDir("order-daemon-explicit-noop-");
    const acceptedBinary = createFakeOpenCode("noop");
    const accepted = bunEval(`
      ${seedSignoffScript(acceptedRepository, acceptedState)}
      await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
      const tasks = await coord.listExecutionTasks(runtime, work);
      console.log(JSON.stringify({
        workItem: coord.getWorkItem(runtime, work),
        taskState: tasks[0]?.state ?? null,
        runs: coord.listRuns(runtime, work)
          .filter((run) => run.executionTaskId !== null)
          .map((run) => ({
            role: run.role,
            status: run.status,
            terminalClassification: run.terminalClassification,
          })),
      }));
      database.close();
    `, providerEnvironment(acceptedBinary, acceptedState)) as {
      workItem: { stage: string; status: string; outcome: string | null };
      taskState: string | null;
      runs: Array<{ role: string; status: string; terminalClassification: string | null }>;
    };

    expect(accepted.workItem).toMatchObject({
      stage: "COMPLETE",
      status: "COMPLETE",
      outcome: "ALREADY_SATISFIED",
    });
    expect(accepted.taskState).toBe("ALREADY_SATISFIED");
    expect(accepted.runs).toContainEqual(
      expect.objectContaining({
        role: "BUILDER",
        status: "COMPLETED",
        terminalClassification: "ALREADY_SATISFIED",
      }),
    );

    const rejectedRepository = createRepository();
    const rejectedState = tempDir("order-daemon-silent-noop-");
    const rejectedBinary = createFakeOpenCode("empty");
    const rejected = bunEval(`
      ${seedSignoffScript(rejectedRepository, rejectedState)}
      await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
      const tasks = await coord.listExecutionTasks(runtime, work);
      const postRuns = coord.listRuns(runtime, work)
        .filter((run) => run.executionTaskId !== null);
      console.log(JSON.stringify({
        workItem: coord.getWorkItem(runtime, work),
        taskState: tasks[0]?.state ?? null,
        failures: postRuns.map((run) => {
          const events = coord.listRunEvents(runtime, run.id);
          const diagnostics = events.find(
            (event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED",
          );
          const providerFailure = events.find(
            (event) => event.event.tag === "PROVIDER_FAILED",
          );
          return {
            role: run.role,
            status: run.status,
            terminalClassification: run.terminalClassification,
            diagnosticEvidence:
              diagnostics?.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
                ? diagnostics.event.evidence.map((ref) => ref.relativePath)
                : [],
            failureEvidence:
              providerFailure?.event.tag === "PROVIDER_FAILED"
                ? providerFailure.event.evidence.map((ref) => ref.relativePath)
                : [],
          };
        }),
      }));
      database.close();
    `, providerEnvironment(rejectedBinary, rejectedState)) as {
      workItem: { stage: string; status: string; outcome: string | null };
      taskState: string | null;
      failures: Array<{
        role: string;
        status: string;
        terminalClassification: string | null;
        diagnosticEvidence: string[];
        failureEvidence: string[];
      }>;
    };

    expect(rejected.workItem).toMatchObject({
      stage: "EXECUTION",
      status: "BLOCKED",
      outcome: null,
    });
    expect(rejected.taskState).toBe("BLOCKED");
    const providerFailures = rejected.failures.filter(
      (run) => run.terminalClassification === "PROVIDER_FAILURE",
    );
    expect(providerFailures).toHaveLength(2);
    expect(providerFailures.every((run) =>
      run.diagnosticEvidence.length > 0 &&
      run.failureEvidence.length > 0 &&
      JSON.stringify(run.failureEvidence) === JSON.stringify(run.diagnosticEvidence)
    )).toBe(true);
  });

  it("manual execution start admits the exact requested task without globally retargeting", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-exact-manual-start-");
    const twoTaskPlan = fixturePlan.replace(
      '{"id":"T1","objective":"make the target correct","dependsOn":[],"scope":["src/target.ts"],"exclusions":[],"acceptanceRefs":[],"changeSurface":["src/target.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["shell"]}',
      '{"id":"T1","objective":"first task","dependsOn":[],"scope":["src/target.ts"],"exclusions":[],"acceptanceRefs":[],"changeSurface":["src/target.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["shell"]},{"id":"T2","objective":"second task","dependsOn":[],"scope":["src/target.ts"],"exclusions":[],"acceptanceRefs":[],"changeSurface":["src/target.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["shell"]}',
    );
    writeFileSync(join(repository, "docs", "plan.md"), twoTaskPlan);
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = bunEval(seedSignoffScript(repository, state) + `
      const tasks = await coord.listExecutionTasks(runtime, work);
      const before = await coord.listExecutionTasks(runtime, work);
      const observed = await coord.observeExecutionTaskActionEligibility(runtime, work, tasks[1].id, "START", approval.id, null, 0);
      if (observed.id !== tasks[1].id || observed.state !== "TODO") throw new Error("wrong eligible task");
      const started = await coord.startCurrentExecutionTask(runtime, work, tasks[1].id);
      const after = await coord.listExecutionTasks(runtime, work);
      const ownedDrives = {
        first: runtime.executionDrives.has(tasks[0].id),
        second: runtime.executionDrives.has(tasks[1].id),
      };
      await coord.waitForExecutionDrains(runtime);
      console.log(JSON.stringify({
        before: before.map((task) => ({ id: task.id, state: task.state })),
        started: {
          workItemId: started.workItemId,
          executionTaskId: started.executionTaskId,
          role: started.role,
          status: started.status,
        },
        after: after.map((task) => ({ id: task.id, state: task.state })),
        ownedDrives,
        tickActive: runtime.tickActive,
      }));
      database.close();
    `) as {
      before: Array<{ id: string; state: string }>;
      started: {
        workItemId: string;
        executionTaskId: string | null;
        role: string;
        status: string;
      };
      after: Array<{ id: string; state: string }>;
      ownedDrives: { first: boolean; second: boolean };
      tickActive: boolean;
    };

    expect(output.before.map((task) => task.state)).toEqual(["TODO", "TODO"]);
    expect(output.started).toMatchObject({
      workItemId: "work_11111111-1111-4111-8111-111111111111",
      executionTaskId: output.before[1]?.id,
      role: "BUILDER",
      status: "RUNNING",
    });
    expect(output.after[0]?.state).toBe("TODO");
    expect(output.after[1]?.state).toBe("RUNNING");
    expect(output.ownedDrives).toEqual({ first: false, second: true });
    expect(output.tickActive).toBe(false);
  });

  it("admits two independent tasks concurrently without awaiting either provider turn", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-concurrent-admission-");
    const binary = createFakeOpenCode("noop-delay");
    const providerRelease = join(binary, "..", "provider-release");
    writeFileSync(
      join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const tick = await coord.runCoordinatorTick(runtime);
      for (
        let attempt = 0;
        attempt < 1500 && runtime.activeProviders.size < 2;
        attempt += 1
      ) {
        await Bun.sleep(10);
      }
      const tasks = await coord.listExecutionTasks(runtime, work);
      const runs = coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
      const beforeRelease = {
        tick,
        taskIds: tasks.map((task) => task.id),
        taskStates: tasks.map((task) => task.state),
        distinctTaskIds: new Set(runs.map((run) => run.executionTaskId)).size,
        roles: runs.map((run) => run.role),
        statuses: runs.map((run) => run.status),
        activeProviders: runtime.activeProviders.size,
        drives: runtime.executionDrives.size,
        tickActive: runtime.tickActive,
      };
      const competing = await coord.runCoordinatorTick(runtime);
      const afterCompeting = {
        executionTaskId: competing.executionTaskId,
        runId: competing.runId,
        result: competing.result,
        runCount: coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null).length,
        drives: runtime.executionDrives.size,
        taskStates: (await coord.listExecutionTasks(runtime, work)).map((task) => task.state),
      };
      const fs = await import("node:fs");
      fs.writeFileSync(${JSON.stringify(providerRelease)}, "release");
      await coord.waitForExecutionDrains(runtime);
      const after = {
        workItem: coord.getWorkItem(runtime, work),
        taskStates: (await coord.listExecutionTasks(runtime, work)).map((task) => task.state),
        runResults: coord.listRuns(runtime, work)
          .filter((run) => run.executionTaskId !== null)
          .map((run) => ({
            taskId: run.executionTaskId,
            status: run.status,
            terminalClassification: run.terminalClassification,
          })),
      };
      console.log(JSON.stringify({ beforeRelease, afterCompeting, after }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      beforeRelease: {
        tick: { result: string; executionTaskId: string | null; runId: string | null };
        taskIds: string[];
        taskStates: string[];
        distinctTaskIds: number;
        roles: string[];
        statuses: string[];
        activeProviders: number;
        drives: number;
        tickActive: boolean;
      };
      afterCompeting: {
        executionTaskId: string | null;
        runId: string | null;
        result: string;
        runCount: number;
        drives: number;
        taskStates: string[];
      };
      after: {
        workItem: { stage: string; status: string; outcome: string | null };
        taskStates: string[];
        runResults: Array<{
          taskId: string | null;
          status: string;
          terminalClassification: string | null;
        }>;
      };
    };

    expect(output.beforeRelease.tick.result).toBe("STARTED");
    expect(output.beforeRelease.taskStates).toEqual(["RUNNING", "RUNNING"]);
    expect(output.beforeRelease.distinctTaskIds).toBe(2);
    expect(output.beforeRelease.roles).toEqual(["BUILDER", "BUILDER"]);
    expect(output.beforeRelease.statuses).toEqual(["RUNNING", "RUNNING"]);
    expect(output.beforeRelease.activeProviders).toBe(2);
    expect(output.beforeRelease.drives).toBe(2);
    expect(output.beforeRelease.tickActive).toBe(false);
    expect(output.afterCompeting.runCount).toBe(2);
    expect(output.afterCompeting.drives).toBe(2);
    expect(output.afterCompeting.taskStates).toEqual(["RUNNING", "RUNNING"]);
    expect(output.afterCompeting).toMatchObject({result: "NO_WORK", executionTaskId: null, runId: null});
    expect(output.after.taskStates).toEqual(["ALREADY_SATISFIED", "ALREADY_SATISFIED"]);
    expect(output.after.runResults.every((run) =>
      run.status === "COMPLETED" && run.terminalClassification === "ALREADY_SATISFIED"
    )).toBe(true);
    expect(output.after.workItem).toMatchObject({
      stage: "COMPLETE",
      status: "COMPLETE",
      outcome: "ALREADY_SATISFIED",
    });
  });

  it("U2-P06-RECOVERY-REFILL coalesces ready decision passes after sign-off and in-flight admission", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-refill-wake-");
    const output = bunEval(`
      ${seedSignoffScript(repository, state, `
        let calls = 0;
        let releaseSecond;
        const secondGate = new Promise(resolve => { releaseSecond = resolve; });
        const readyTick = async () => {
          calls += 1;
          if (calls === 2) await secondGate;
          return { result: "NO_WORK", executionTaskId: null, runId: null };
        };
        await coord.startCoordinatorScheduler(runtime, readyTick);
      `)}
      const waitFor = async (predicate) => {
        for (let i = 0; i < 1000 && !predicate(); i++) await Bun.sleep(5);
        if (!predicate()) throw new Error("coalesced scheduler pass did not converge");
      };
      await waitFor(() => calls === 2);
      if (runtime.schedulerTimer !== null) throw new Error("second timer during active decision pass");
      coord.requestCoalescedRefill(runtime);
      coord.requestCoalescedRefill(runtime);
      await Bun.sleep(10);
      if (calls !== 2) throw new Error("overlapping readiness-aware decision pass");
      releaseSecond();
      await waitFor(() => calls === 3 && runtime.schedulerTimer !== null);
      const admittedRuns = coord.listRuns(runtime, work).filter(run => run.executionTaskId !== null).length;
      coord.pauseCoordinatorScheduler(runtime);
      if (runtime.schedulerTimer !== null) throw new Error("paused scheduler retained a timer");
      const paused = coord.requestCoalescedRefill(runtime);
      await coord.startCoordinatorScheduler(runtime, readyTick);
      await coord.stopCoordinatorScheduler(runtime);
      console.log(JSON.stringify({ calls, admittedRuns, paused, stopped: runtime.schedulerStopped,
        timerCleared: runtime.schedulerTimer === null }));
      database.close();
    `) as { calls: number; admittedRuns: number; paused: boolean; stopped: boolean; timerCleared: boolean };
    expect(output).toEqual({ calls: 4, admittedRuns: 0, paused: false, stopped: true, timerCleared: true });
  });

  it("refills the four-slot execution capacity on a later tick", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-capacity-refill-");
    const binary = createFakeOpenCode("noop-delay");
    const providerRelease = join(binary, "..", "provider-release");
    writeFileSync(
      join(repository, "docs", "plan.md"),
      multiTaskPlan([
        fixtureTask("T1"), fixtureTask("T2"), fixtureTask("T3"),
        fixtureTask("T4"), fixtureTask("T5"),
      ]),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const first = await coord.runCoordinatorTick(runtime);
      for (
        let attempt = 0;
        attempt < 1500 && runtime.activeProviders.size < 4;
        attempt += 1
      ) {
        await Bun.sleep(10);
      }
      const afterFirst = {
        result: first.result,
        taskStates: (await coord.listExecutionTasks(runtime, work)).map((task) => task.state),
        runCount: coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null).length,
        workItem: coord.getWorkItem(runtime, work),
      };
      const fs = await import("node:fs");
      fs.writeFileSync(${JSON.stringify(providerRelease)}, "release");
      await coord.waitForExecutionDrains(runtime);
      const second = await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
      const afterSecond = {
        result: second.result,
        taskStates: (await coord.listExecutionTasks(runtime, work)).map((task) => task.state),
        runCount: coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null).length,
        workItem: coord.getWorkItem(runtime, work),
      };
      console.log(JSON.stringify({ afterFirst, afterSecond }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      afterFirst: {
        result: string;
        taskStates: string[];
        runCount: number;
        workItem: { stage: string; status: string };
      };
      afterSecond: {
        result: string;
        taskStates: string[];
        runCount: number;
        workItem: { stage: string; status: string; outcome: string | null };
      };
    };

    expect(output.afterFirst.result).toBe("STARTED");
    expect(output.afterFirst.taskStates.slice(0, 4)).toEqual([
      "RUNNING", "RUNNING", "RUNNING", "RUNNING",
    ]);
    expect(output.afterFirst.taskStates[4]).toBe("TODO");
    expect(output.afterFirst.runCount).toBe(4);
    expect(output.afterFirst.workItem).toMatchObject({ stage: "EXECUTION", status: "ACTIVE" });
    expect(output.afterSecond.result).toBe("STARTED");
    expect(output.afterSecond.taskStates).toEqual([
      "ALREADY_SATISFIED", "ALREADY_SATISFIED", "ALREADY_SATISFIED",
      "ALREADY_SATISFIED", "ALREADY_SATISFIED",
    ]);
    expect(output.afterSecond.runCount).toBe(5);
    expect(output.afterSecond.workItem).toMatchObject({
      stage: "COMPLETE", status: "COMPLETE", outcome: "ALREADY_SATISFIED",
    });
  });

  it("rejects ineligible and stale exact execution starts without mutating tasks", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-exact-rejection-");
    writeFileSync(
      join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2", ["T1"])]),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = bunEval(seedSignoffScript(repository, state) + `
      const tasks = await coord.listExecutionTasks(runtime, work);
      let ineligibleProof = false;
      try { await coord.observeExecutionTaskActionEligibility(runtime, work, tasks[1].id, "START", approval.id, null, 0); }
      catch { ineligibleProof = true; }
      if (!ineligibleProof) throw new Error("ineligible task observed as eligible");
      let ineligibleMessage = "";
      try {
        await coord.startCurrentExecutionTask(runtime, work, tasks[1].id);
      } catch (error) {
        ineligibleMessage = error instanceof Error ? error.message : String(error);
      }
      await Bun.write(repositoryRoot + "/AGENTS.md", "# changed after signoff\\n");
      let staleProof = false;
      try { await coord.observeExecutionTaskActionEligibility(runtime, work, tasks[0].id, "START", approval.id, null, 0); }
      catch { staleProof = true; }
      if (!staleProof) throw new Error("stale task observed as eligible");
      let staleMessage = "";
      try {
        await coord.startCurrentExecutionTask(runtime, work, tasks[0].id);
      } catch (error) {
        staleMessage = error instanceof Error ? error.message : String(error);
      }
      console.log(JSON.stringify({
        ineligibleMessage,
        staleMessage,
        taskStates: (await coord.listExecutionTasks(runtime, work)).map((task) => task.state),
        runCount: coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null).length,
      }));
      database.close();
    `) as {
      ineligibleMessage: string;
      staleMessage: string;
      taskStates: string[];
      runCount: number;
    };

    expect(output.ineligibleMessage).toContain("not currently eligible");
    expect(output.staleMessage).toContain("stale");
    expect(output.taskStates).toEqual(["TODO", "TODO"]);
    expect(output.runCount).toBe(0);
  });

  it("executes sign-off through BUILDER, one REMEDIATOR, final REVIEWER V0-V7, and aggregate completion", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-execution-");
    const binary = createFakeOpenCode("fix");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      ${driveExecutionFixture}
      const tick = await driveExecutionFixture();
      const workItem = coord.getWorkItem(runtime, work);
      const tasks = await coord.listExecutionTasks(runtime, work);
      const runs = coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
      const runEvents = Object.fromEntries(runs.map((run) => [run.id, coord.listRunEvents(runtime, run.id)]));
      const finalReviewer = [...runs].reverse().find((run) => run.role === "REVIEWER");
      const finalEvents = finalReviewer ? runEvents[finalReviewer.id] : [];
      const recorded = finalEvents.find((event) => event.event.tag === "CANDIDATE_RECORDED");
      const passes = recorded?.event.tag === "CANDIDATE_RECORDED"
        ? recorded.event.validationEventIds.map((id) =>
            finalEvents.find((event) => event.id === id)?.event.stage ?? "MISSING"
          )
        : [];
      const candidateTrigger = finalReviewer?.triggerEventId ?? null;
      const reviewPassIndex = finalEvents.findIndex((event) => event.event.tag === "REVIEW_PASSED");
      const v4Index = finalEvents.findIndex((event) =>
        event.event.tag === "VALIDATION_PASSED" && event.event.stage === "V4"
      );
      const architectureGatePasses = finalEvents.filter((event) =>
        event.event.tag === "GATE_PASSED" && event.event.gateId === "architecture"
      ).length;
      const providerDiagnostics = runs.flatMap((run) =>
        runEvents[run.id]
          .filter((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED")
          .flatMap((event) =>
            event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
              ? event.event.evidence
                  .filter((ref) => ref.relativePath.endsWith("/diagnostic.json"))
                  .map((ref) =>
                    JSON.parse(new TextDecoder().decode(
                      rt.readRunEvidenceBytes(runtime.stateRoot, run.id, ref.relativePath),
                    ))
                  )
              : []
          )
      );
      const diagnosticsBeforeProviderEvents = runs.every((run) => {
        const events = runEvents[run.id];
        const diagnosticIndex = events.findIndex(
          (event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED",
        );
        const providerEventIndex = events.findIndex((event) =>
          [
            "AGENT_MESSAGE_FINAL",
            "REVIEW_PASSED",
            "REVIEW_FAILED",
            "TASK_ALREADY_SATISFIED",
            "STAGE_BLOCKED",
          ].includes(event.event.tag)
        );
        return diagnosticIndex >= 0 &&
          providerEventIndex >= 0 &&
          diagnosticIndex < providerEventIndex;
      });
      const history=await coord.observeCandidateReviewEvents(runtime,work,approval.id,1);
      const opening=history[0];
      const hash=opening.event.candidateHash;
      const rejected=async fn=>{try{await fn();return false;}catch{return true;}};
      const testCopy=await coord.prepareAcceptanceTestCopy(runtime,work,approval.id,hash,1,tasks[0].id,recorded.id);
      const fs=await import("node:fs");
      const isolated=fs.readFileSync(testCopy+"/src/target.ts","utf8")==="fixed\\n"&&testCopy!==repositoryRoot;
      fs.rmSync(testCopy.slice(0,testCopy.lastIndexOf("/")),{recursive:true,force:true});
      const report=await coord.recordCandidateReviewDecision(runtime,work,approval.id,hash,1,"human",{tag:"REPORT",candidateHash:hash,taskId:tasks[0].id,candidateEventId:recorded.id,acceptanceRefs:[],expected:"correct",observed:"manual concern",reproduction:"inspect",impact:"functional",evidence:[]});
      const premature=await rejected(()=>coord.recordCandidateReviewDecision(runtime,work,approval.id,hash,2,"human",{tag:"ACCEPT"}));
      const stale=await rejected(()=>coord.recordCandidateReviewDecision(runtime,work,approval.id,hash,1,"human",{tag:"SUBMIT",candidateHash:hash,findingIds:[report.id]}));
      const submitted=await coord.recordCandidateReviewDecision(runtime,work,approval.id,hash,2,"human",{tag:"SUBMIT",candidateHash:hash,findingIds:[report.id]});
      const queued=await coord.observeCandidateReviewEvents(runtime,work,approval.id,3);
      const correction=await driveExecutionFixture();
      const returned=coord.getWorkItem(runtime,work);
      const round=await coord.observeCandidateReviewEvents(runtime,work,approval.id,5);
      const freshHash=round[4].event.candidateHash;
      const retest=await coord.recordCandidateReviewDecision(runtime,work,approval.id,freshHash,5,"human",{tag:"DISPOSITION",candidateHash:freshHash,findingId:report.id,outcome:"RESOLVED",rationale:"manual retest confirmed",followupWorkItemId:null,withdrawalAttestation:null});
      const accepted=await coord.recordCandidateReviewDecision(runtime,work,approval.id,freshHash,6,"human",{tag:"ACCEPT"});
      const final=coord.getWorkItem(runtime,work);
      const finalApproval=await coord.observeCurrentApproval(runtime,work);
      const finalHistory=await coord.observeCandidateReviewEvents(runtime,work,approval.id);
      const duplicate=await rejected(()=>coord.recordCandidateReviewDecision(runtime,work,approval.id,freshHash,6,"human",{tag:"ACCEPT"}));
      const acceptance={isolated,premature,stale,queued:queued.at(-1).id===submitted.id,correction:correction.result,returned:returned.stage,changedHash:freshHash!==hash,retest:retest.event.tag,final:final.stage,finalOutcome:final.outcome,actor:accepted.actor,finalApproval:finalApproval.id===approval.id,history:finalHistory.map(value=>value.event.tag),duplicate};
      console.log(JSON.stringify({
        acceptance,
        tick,
        workItem,
        taskState: tasks[0].state,
        roles: runs.map((run) => run.role),
        runStates: runs.map((run) => ({
          role: run.role,
          status: run.status,
          terminalClassification: run.terminalClassification,
          events: runEvents[run.id].map((event) => event.event),
        })),
        candidateTrigger,
        recordedCandidate:
          recorded?.event.tag === "CANDIDATE_RECORDED"
            ? recorded.event.candidateStateEventId
            : null,
        passes,
        reviewPassBeforeV4: reviewPassIndex >= 0 && reviewPassIndex < v4Index,
        architectureGatePasses,
        providerDiagnostics,
        diagnosticsBeforeProviderEvents,
        remediationCount: runs.filter((run) => run.role === "REMEDIATOR").length,
      }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      tick: { result: string };
      workItem: { stage: string; status: string; outcome: string };
      taskState: string;
      roles: string[];
      candidateTrigger: string;
      recordedCandidate: string;
      passes: string[];
      reviewPassBeforeV4: boolean;
      architectureGatePasses: number;
      providerDiagnostics: Array<{
        providerId: string;
        modelId: string;
        providerSessionId: string;
        promptId: string;
        outcome: string;
        formatRepairAttempted: boolean;
        formatRepairSucceeded: boolean | null;
        failurePhase: string | null;
        exceptionMessage: string | null;
      }>;
      diagnosticsBeforeProviderEvents: boolean;
      remediationCount: number;
    };

    expect(output.tick.result).toBe("STARTED");
    expect(output.workItem, JSON.stringify(output)).toMatchObject({
      stage: "AWAITING_ACCEPTANCE",
      status: "ACTIVE",
      outcome: null,
    });
    expect(output).toMatchObject({acceptance:{isolated:true,premature:true,stale:true,queued:true,correction:"STARTED",returned:"AWAITING_ACCEPTANCE",changedHash:true,retest:"DISPOSITION",final:"COMPLETE",finalOutcome:"CANDIDATE_DONE",actor:"human",finalApproval:true,history:["OPENED","REPORT","SUBMIT","REVIEW_STARTED","REVIEW_COMPLETED","DISPOSITION","ACCEPT"],duplicate:true}});
    expect(output.taskState).toBe("CANDIDATE_DONE");
    expect(output.roles, JSON.stringify(output)).toEqual(["BUILDER", "REVIEWER", "REMEDIATOR", "REVIEWER"]);
    expect(output.remediationCount).toBe(1);
    expect(output.recordedCandidate).toBe(output.candidateTrigger);
    expect(output.passes).toEqual(["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7"]);
    expect(output.reviewPassBeforeV4).toBe(true);
    expect(output.architectureGatePasses).toBe(1);
    expect(output.providerDiagnostics).toHaveLength(4);
    expect(output.providerDiagnostics.every((record) =>
      record.providerId === "opencode" &&
      record.modelId === "glm-5.3-flash-free" &&
      record.outcome === "SUCCEEDED" &&
      record.failurePhase === null &&
      record.exceptionMessage === null
    )).toBe(true);
    expect(output.diagnosticsBeforeProviderEvents).toBe(true);
  });

  it("executes signed BUILDER checkpoints and continues the same Run/provider session", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-checkpoint-");
    const binary = createFakeOpenCode("checkpoint");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      ${driveExecutionFixture}
      await driveExecutionFixture();
      const runs = coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
      const builder = runs.find((run) => run.role === "BUILDER");
      if (!builder) throw new Error("missing builder run");
      const events = coord.listRunEvents(runtime, builder.id);
      const diagnostics = events
        .filter((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED")
        .flatMap((event) =>
          event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
            ? event.event.evidence
                .filter((ref) => ref.relativePath.endsWith("/diagnostic.json"))
                .map((ref) => JSON.parse(new TextDecoder().decode(
                  rt.readRunEvidenceBytes(runtime.stateRoot, builder.id, ref.relativePath),
                )))
            : []
        );
      console.log(JSON.stringify({
        workItem: coord.getWorkItem(runtime, work),
        builder: {
          id: builder.id,
          status: builder.status,
          providerSessionId: builder.providerSessionId,
        },
        eventTags: events.map((event) => event.event.tag),
        checkpointGateIds: events
          .filter((event) => event.event.tag === "GATE_CHECKPOINT_REQUESTED" || event.event.tag === "GATE_PASSED")
          .map((event) => "gateId" in event.event ? event.event.gateId : null),
        diagnosticSessions: diagnostics.map((record) => record.providerSessionId),
        diagnosticPrompts: diagnostics.map((record) => record.promptId),
        returnedEvidence: events.filter(event=>event.event.tag==="AGENT_MESSAGE_FINAL").flatMap(event=>event.event.evidence),
        checkpointEvidence: events.filter(event=>event.event.tag==="GATE_PASSED").flatMap(event=>event.event.evidence),
        evidenceReadback: events.filter(event=>event.event.tag==="AGENT_MESSAGE_FINAL").flatMap(event=>event.event.evidence)
          .every(ref=>rt.sha256(runStore.readEvidenceRef(runtime,builder.id,ref))===ref.sha256),
      }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      workItem: { stage: string; status: string; outcome: string | null };
      builder: { id: string; status: string; providerSessionId: string | null };
      eventTags: string[];
      checkpointGateIds: Array<string | null>;
      diagnosticSessions: string[];
      diagnosticPrompts: string[];
      returnedEvidence: unknown[];
      checkpointEvidence: unknown[];
      evidenceReadback: boolean;
    };

    expect(output.workItem).toMatchObject({
      stage: "AWAITING_ACCEPTANCE",
      status: "ACTIVE",
      outcome: null,
    });
    expect(output.eventTags).toContain("GATE_CHECKPOINT_REQUESTED");
    expect(output.eventTags).toContain("GATE_PASSED");
    expect(output.eventTags.indexOf("GATE_CHECKPOINT_REQUESTED"))
      .toBeLessThan(output.eventTags.indexOf("GATE_PASSED"));
    expect(output.eventTags.indexOf("GATE_PASSED"))
      .toBeLessThan(output.eventTags.indexOf("CANDIDATE_STATE_RECORDED"));
    expect(output.checkpointGateIds).toEqual(["test", "test"]);
    expect(output.diagnosticSessions).toHaveLength(2);
    expect(new Set(output.diagnosticSessions).size).toBe(1);
    expect(new Set(output.diagnosticPrompts).size).toBe(2);
    expect(output.returnedEvidence).toHaveLength(1);
    expect(output.checkpointEvidence).toContainEqual(output.returnedEvidence[0]);
    expect(output.evidenceReadback).toBe(true);
  });

  it.each([
    "BUILDER-checkpoint", "BUILDER-noop", "REVIEWER-pass", "REVIEWER-fail", "REMEDIATOR", "REVIEWER-qa",
    "REVIEWER-qa-valid", "REVIEWER-qa-late",
  ])("EV-T03/04/05: verifies evidence admission and settlement for %s", (scenario) => {
    const repository = createRepository();
    const state = tempDir("order-daemon-execution-evidence-");
    const validQa = scenario === "REVIEWER-qa-valid" || scenario === "REVIEWER-qa-late";
    const binary = createFakeOpenCode(validQa ? "evidence-review-qa" : "missing-evidence-" + scenario);
    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const scenario = ${JSON.stringify(scenario)};
      const role = scenario.split("-")[0];
      ${driveExecutionFixture}
      await driveExecutionFixture();
      let earlier = new Set();
      ${scenario === "REVIEWER-qa-late" ? evidenceConfirmationFault("REVIEWER","corrupt",5,"nested-qa") : ""}
      if (scenario.startsWith("REVIEWER-qa")) {
        const initial = coord.listRuns(runtime, work);
        earlier = new Set(initial.map(run=>run.id));
        const history = await coord.observeCandidateReviewEvents(runtime,work,approval.id,1);
        const hash = history[0].event.candidateHash;
        const tasks = await coord.listExecutionTasks(runtime,work);
        const candidate = initial.flatMap(run=>coord.listRunEvents(runtime,run.id))
          .findLast(event=>event.event.tag==="CANDIDATE_RECORDED");
        const report = await coord.recordCandidateReviewDecision(runtime,work,approval.id,hash,1,"human",{
          tag:"REPORT",candidateHash:hash,taskId:tasks[0].id,candidateEventId:candidate.id,
          acceptanceRefs:[],expected:"correct",observed:"concern",reproduction:"inspect",impact:"functional",evidence:[],
        });
        await coord.recordCandidateReviewDecision(runtime,work,approval.id,hash,2,"human",{
          tag:"SUBMIT",candidateHash:hash,findingIds:[report.id],
        });
        await driveExecutionFixture();
      }
      const allRuns = coord.listRuns(runtime,work);
      const selected = allRuns.filter(run=>run.role===role&&!earlier.has(run.id));
      if (selected.length === 0) throw new Error("Expected execution role was not reached: " + JSON.stringify(
        allRuns.filter(run=>run.executionTaskId!==null).map(run=>({role:run.role,status:run.status,classification:run.terminalClassification,
          events:coord.listRunEvents(runtime,run.id).map(event=>event.event)}))));
      const nested = ${validQa} ? JSON.parse((await import("node:fs")).readFileSync(${JSON.stringify(join(binary,"../qa-evidence-ref.json"))},"utf8")) : null;
      const results = selected.map(run=>{
        const events = coord.listRunEvents(runtime,run.id);
        const failure = events.findLast(e=>e.event.tag==="PROVIDER_FAILED"||e.event.tag==="PRODUCTIVE_INVOCATION_FAILED")?.event;
        const verdict=events.findLast(e=>e.event.tag==="REVIEW_PASSED"||e.event.tag==="REVIEW_FAILED")?.event;
        const diag = events.flatMap(e=>e.event.tag==="PROVIDER_DIAGNOSTICS_RECORDED"?e.event.evidence:[])
          .findLast(ref=>ref.relativePath.endsWith("/diagnostic.json"));
        const diagnostic = diag?JSON.parse(new TextDecoder().decode(runStore.readEvidenceRef(runtime,run.id,diag))):null;
        return {id:run.id,status:run.status,classification:run.terminalClassification,failure,diagnostic,
          verdict:verdict??null,
          nestedReadback:verdict?.qaAssessments?.[0]?.evidence?.map(ref=>rt.sha256(runStore.readEvidenceRef(runtime,run.id,ref)))??[],
          effects:events.filter(e=>["AGENT_MESSAGE_FINAL","GATE_CHECKPOINT_REQUESTED","TASK_ALREADY_SATISFIED",
            "REVIEW_PASSED","REVIEW_FAILED","CANDIDATE_RECORDED","CANDIDATE_STATE_RECORDED"].includes(e.event.tag)
            ||(e.event.tag==="OBSERVATION_RECORDED"&&e.event.title==="unoffered")).map(e=>e.event.tag)};
      });
      console.log(JSON.stringify({results,nested,injected:${scenario==="REVIEWER-qa-late"?"evidenceFaultObserved":"null"},
        task:(await coord.listExecutionTasks(runtime,work))[0].state,
        work:coord.getWorkItem(runtime,work),active:runtime.activeProviders.size+runtime.activeProviderDrains.size}));
      database.close();
    `, providerEnvironment(binary,state)) as {
      results:Array<{id:string;status:string;classification:string;failure:{tag:string;detail:string};diagnostic:unknown;effects:string[];
        verdict:unknown;nestedReadback:string[]}>;
      nested:{ref:{relativePath:string;sha256:string;mediaType:string};findingId:string}|null;
      injected:unknown;task:string;work:{stage:string;status:string};active:number;
    };
    expect(output.results.length).toBeGreaterThan(0);
    expect(output.active).toBe(0);
    if (scenario==="REVIEWER-qa-valid") {
      expect(output.nested).not.toBeNull();
      expect(output.results).toHaveLength(1);
      expect(output.results[0]).toMatchObject({status:"COMPLETED",classification:"CANDIDATE_DONE",
        verdict:{tag:"REVIEW_PASSED",evidence:[],qaAssessments:[{findingId:output.nested!.findingId,evidence:[output.nested!.ref]}]},
        nestedReadback:[output.nested!.ref.sha256]});
      expect(output.task).toBe("CANDIDATE_DONE");
      expect(output.work).toMatchObject({stage:"AWAITING_ACCEPTANCE",status:"ACTIVE"});
      return;
    }
    if (scenario==="REVIEWER-qa-late") {
      expect(output.nested).not.toBeNull();
      expect(output.results).toHaveLength(1);
      const run=output.results[0]!;
      expect(output.injected).toMatchObject({runId:run.id,lookup:5,kind:"corrupt",outcome:"SUCCEEDED",nested:output.nested});
      expect(run).toMatchObject({status:"FAILED",classification:"PRECONDITION_FAILED",verdict:null,effects:[],
        failure:{tag:"PRODUCTIVE_INVOCATION_FAILED",detail:expect.stringContaining(output.nested!.ref.relativePath)},
        diagnostic:{outcome:"SUCCEEDED",formatRepairAttempted:false}});
      expect(run.failure.detail).toContain("hash does not match");
      expect(output.task).toBe("BLOCKED");
      expect(output.work).toMatchObject({stage:"EXECUTION",status:"BLOCKED"});
      return;
    }
    expect(output.task).toBe("BLOCKED");
    expect(output.work).toMatchObject({stage:"EXECUTION",status:"BLOCKED"});
    expect(output.active).toBe(0);
    for (const run of output.results) {
      expect(run.status).toBe("FAILED");
      expect(run.classification).toBe("PROVIDER_FAILURE");
      expect(run.failure.detail).toContain("not offered");
      expect(run.diagnostic).toMatchObject({outcome:"INVALID_OUTPUT",failurePhase:"ADMISSION",formatRepairAttempted:false});
      expect(run.effects).toEqual([]);
    }
  });

  it.each([
    ["BUILDER", "checkpoint", "missing"],
    ["BUILDER", "noop", "corrupt"],
    ["REVIEWER", "fix", "missing"],
    ["REVIEWER", "evidence-review-pass", "nonregular"],
    ["REMEDIATOR", "evidence-remediator-block", "missing"],
  ] as const)("EV-T04/06 proves late %s/%s %s settlement", (role,mode,kind) => {
    const repository=createRepository();
    const state=tempDir("order-daemon-late-evidence-");
    const binary=createFakeOpenCode(mode);
    const output=bunEval(`
      ${seedSignoffScript(repository,state)}
      ${evidenceConfirmationFault(role,kind,5)}
      ${driveExecutionFixture}
      await driveExecutionFixture();
      if (!evidenceFaultObserved) throw new Error("Late evidence injection never reached final confirmation");
      const failed=coord.getRun(runtime,evidenceFaultObserved.runId);
      const events=coord.listRunEvents(runtime,failed.id);
      const failure=events.findLast(e=>e.event.tag==="PRODUCTIVE_INVOCATION_FAILED"||e.event.tag==="PROVIDER_FAILED")?.event;
      const task=(await coord.listExecutionTasks(runtime,work))[0];
      const result={injected:evidenceFaultObserved,run:failed,task,work:coord.getWorkItem(runtime,work),
        failure:failure??null,active:runtime.activeProviders.has(failed.id)||runtime.activeProviderDrains.has(failed.id),
        effects:events.filter(e=>["AGENT_MESSAGE_FINAL","GATE_CHECKPOINT_REQUESTED","TASK_ALREADY_SATISFIED","REVIEW_PASSED",
          "REVIEW_FAILED","CANDIDATE_STATE_RECORDED","CANDIDATE_RECORDED","STAGE_BLOCKED"].includes(e.event.tag)).map(e=>e.event.tag)};
      let recovery=null;
      if (${JSON.stringify(mode)}==="noop") {
        // Restore the exact bytes removed by the fixture, then use the real
        // eligibility and Resume commands; the failed Run is never replayed.
        evidenceFaultFs.writeFileSync(evidenceFaultOriginal.path,evidenceFaultOriginal.bytes);
        const eligible=await coord.observeExecutionTaskActionEligibility(runtime,work,task.id,"RESUME",approval.id,failed.id,events.at(-1)?.sequence ?? 0);
        await coord.resumeWorkItem(runtime,work,task.id,{approvalId:approval.id,runId:failed.id});
        await driveExecutionFixture();
        const latest=coord.listRuns(runtime,work).filter(run=>run.executionTaskId===task.id).at(-1);
        const later=coord.listRunEvents(runtime,latest.id);
        recovery={eligible:eligible.id===task.id,newRun:latest.id!==failed.id,classification:latest.terminalClassification,
          task:(await coord.listExecutionTasks(runtime,work))[0].state,work:coord.getWorkItem(runtime,work),
          preserved:JSON.stringify(events)===JSON.stringify(coord.listRunEvents(runtime,failed.id)),
          noops:later.filter(event=>event.event.tag==="TASK_ALREADY_SATISFIED").length};
      }
      console.log(JSON.stringify({...result,recovery}));
      database.close();
    `,providerEnvironment(binary,state)) as {
      injected:unknown;run:{status:string;terminalClassification:string};task:{state:string};work:{stage:string;status:string};
      failure:{tag:string;detail:string}|null;active:boolean;effects:string[];
      recovery:unknown;
    };
    expect(output.injected).toMatchObject({lookup:5,kind,outcome:"SUCCEEDED"});
    expect(output.run).toMatchObject({status:"FAILED",terminalClassification:"PRECONDITION_FAILED"});
    expect(output.failure).toMatchObject({tag:"PRODUCTIVE_INVOCATION_FAILED",detail:expect.stringContaining("prepared.json")});
    expect(output.task.state).toBe("BLOCKED");
    expect(output.work).toMatchObject({stage:"EXECUTION",status:"BLOCKED"});
    expect(output.active).toBe(false);
    expect(output.effects).toEqual([]);
    if (mode==="noop") expect(output.recovery).toMatchObject({
      eligible:true,newRun:true,classification:"ALREADY_SATISFIED",task:"ALREADY_SATISFIED",
      work:{stage:"COMPLETE"},preserved:true,noops:1,
    });
  });

  it("rejects an unsigned BUILDER checkpoint before executing the gate", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-checkpoint-unsigned-");
    const binary = createFakeOpenCode("checkpoint-unsigned");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const execOwner = await import("./src/daemon/execution.ts");
      const tasks = await coord.listExecutionTasks(runtime, work);
      const started = await execOwner.startExactExecutionTask(
        runtime,
        work,
        tasks[0].id,
      );
      await execOwner.executePostSignoffRun(
        runtime,
        started.run,
        started.task,
        started.approval,
      );
      const current = coord.listRuns(runtime, work)
        .filter((run) => run.executionTaskId !== null)
        .find((run) => run.id === started.run.id);
      if (!current) throw new Error("missing builder run");
      const events = coord.listRunEvents(runtime, current.id);
      console.log(JSON.stringify({
        run: {
          status: current.status,
          terminalClassification: current.terminalClassification,
        },
        tags: events.map((event) => event.event.tag),
        checkpointResults: events.filter((event) =>
          event.event.tag === "GATE_PASSED" ||
          event.event.tag === "GATE_FAILED"
        ).length,
        providerFailure: events.find((event) =>
          event.event.tag === "PROVIDER_FAILED"
        )?.event ?? null,
      }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      run: { status: string; terminalClassification: string | null };
      tags: string[];
      checkpointResults: number;
      providerFailure: { tag: string; detail: string } | null;
    };

    expect(output.run).toMatchObject({
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
    });
    expect(output.checkpointResults).toBe(0);
    expect(output.tags).not.toContain("GATE_CHECKPOINT_REQUESTED");
    expect(output.providerFailure).toMatchObject({
      tag: "PROVIDER_FAILED",
    });
    expect(output.providerFailure?.detail).toContain(
      "checkpoint gateId is not an admitted signed gate",
    );
  });

  it("continues a failed signed checkpoint only to an explicit execution block", () => {
    const repository = createRepository();
    const failingManifest = fixtureManifest.replace(
      'argv = ["bash", "-c", "test -f src/target.ts"]',
      'argv = ["bash", "-c", "exit 1"]',
    );
    writeFileSync(join(repository, "pontivus-order.toml"), failingManifest);
    runGit(repository, "add", "pontivus-order.toml");
    runGit(repository, "commit", "--amend", "--no-edit");

    const state = tempDir("order-daemon-checkpoint-fail-");
    const binary = createFakeOpenCode("checkpoint-fail");
    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
      const runs = coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
      const builder = runs.find((run) => run.role === "BUILDER");
      if (!builder) throw new Error("missing builder run");
      const events = coord.listRunEvents(runtime, builder.id);
      const diagnostics = events
        .filter((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED")
        .flatMap((event) =>
          event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
            ? event.event.evidence
                .filter((ref) => ref.relativePath.endsWith("/diagnostic.json"))
                .map((ref) => JSON.parse(new TextDecoder().decode(
                  rt.readRunEvidenceBytes(runtime.stateRoot, builder.id, ref.relativePath),
                )))
            : []
        );
      console.log(JSON.stringify({
        workItem: coord.getWorkItem(runtime, work),
        builder: { status: builder.status, terminalClassification: builder.terminalClassification },
        tags: events.map((event) => event.event.tag),
        sessions: diagnostics.map((record) => record.providerSessionId),
      }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      workItem: { stage: string; status: string; outcome: string | null };
      builder: { status: string; terminalClassification: string | null };
      tags: string[];
      sessions: string[];
    };

    expect(output.workItem).toMatchObject({ stage: "EXECUTION", status: "BLOCKED" });
    expect(output.builder).toMatchObject({
      status: "BLOCKED",
      terminalClassification: "PRECONDITION_FAILED",
    });
    expect(output.tags).toContain("GATE_CHECKPOINT_REQUESTED");
    expect(output.tags).toContain("GATE_FAILED");
    expect(output.tags).toContain("STAGE_BLOCKED");
    expect(output.sessions).toHaveLength(2);
    expect(new Set(output.sessions).size).toBe(1);
  });

  it("rejects an out-of-scope checkpoint diff before executing the gate", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-checkpoint-scope-");
    const binary = createFakeOpenCode("checkpoint-outside");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
      const runs = coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
      const events = runs.flatMap((run) => coord.listRunEvents(runtime, run.id));
      console.log(JSON.stringify({
        workItem: coord.getWorkItem(runtime, work),
        gateResults: events.filter((event) =>
          event.event.tag === "GATE_PASSED" || event.event.tag === "GATE_FAILED"
        ).length,
        v2Failures: events
          .filter((event) =>
            event.event.tag === "VALIDATION_FAILED" &&
            event.event.stage === "V2"
          )
          .map((event) => event.event),
      }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      workItem: { stage: string; status: string };
      gateResults: number;
      v2Failures: Array<{ tag: string; stage: string; classification: string }>;
    };

    expect(output.gateResults).toBe(0);
    expect(output.v2Failures).toHaveLength(1);
    expect(output.v2Failures[0]).toMatchObject({
      tag: "VALIDATION_FAILED",
      stage: "V2",
      classification: "SCOPE_BREACH",
    });
    expect(output.workItem.stage).toBe("PLAN");
  });

  it("classifies a failed V5 governance fitness gate as GOVERNANCE_BREACH", () => {
    const repository = createRepository();
    const failingManifest = fixtureManifest.replace(
      'argv = ["bash", "-c", "test -f AGENTS.md"]',
      'argv = ["bash", "-c", "exit 1"]',
    );
    writeFileSync(join(repository, "pontivus-order.toml"), failingManifest);
    runGit(repository, "add", "pontivus-order.toml");
    runGit(repository, "commit", "--amend", "--no-edit");

    const state = tempDir("order-daemon-governance-breach-");
    const binary = createFakeOpenCode("fix");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
      const runs = coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
      const failures = runs
        .flatMap((run) => coord.listRunEvents(runtime, run.id))
        .filter((event) =>
          event.event.tag === "VALIDATION_FAILED" &&
          event.event.stage === "V5"
        )
        .map((event) => event.event);
      console.log(JSON.stringify({ failures }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      failures: Array<{ tag: string; stage: string; classification: string }>;
    };

    expect(output.failures).toHaveLength(1);
    expect(output.failures[0]).toMatchObject({
      tag: "VALIDATION_FAILED",
      stage: "V5",
      classification: "GOVERNANCE_BREACH",
    });
  });

  it("classifies reviewer-proven removable surface as V6 CHANGE_BLOAT and permits one reduction", () => {
    const repository = createRepository();
    const planPath = join(repository, "docs", "plan.md");
    writeFileSync(
      planPath,
      readFileSync(planPath, "utf8").replace(
        '"scope":["src/target.ts"]',
        '"scope":["src/**"]',
      ),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const state = tempDir("order-daemon-change-bloat-");
    const binary = createFakeOpenCode("bloat");
    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
      const runs = coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
      const events = runs.flatMap((run) => coord.listRunEvents(runtime, run.id));
      console.log(JSON.stringify({
        workItem: coord.getWorkItem(runtime, work),
        task: (await coord.listExecutionTasks(runtime, work))[0],
        roles: runs.map((run) => run.role),
        v6Bloat: events.filter((event) =>
          event.event.tag === "VALIDATION_FAILED" &&
          event.event.stage === "V6" &&
          event.event.classification === "CHANGE_BLOAT"
        ).map((event) => event.event),
        v6Passes: events.filter((event) =>
          event.event.tag === "VALIDATION_PASSED" &&
          event.event.stage === "V6"
        ).length,
      }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      workItem: { stage: string; status: string; outcome: string | null };
      task: { state: string };
      roles: string[];
      v6Bloat: Array<{ tag: string; stage: string; classification: string; summary: string }>;
      v6Passes: number;
    };

    expect(output.v6Bloat).toHaveLength(1);
    expect(output.v6Bloat[0]).toMatchObject({
      tag: "VALIDATION_FAILED",
      stage: "V6",
      classification: "CHANGE_BLOAT",
      summary: "src/extra.ts is removable",
    });
    expect(output.roles).toEqual(["BUILDER", "REVIEWER", "REMEDIATOR", "REVIEWER"]);
    expect(output.v6Passes).toBe(1);
    expect(output.task.state).toBe("CANDIDATE_DONE");
    expect(output.workItem).toMatchObject({
      stage: "AWAITING_ACCEPTANCE",
      status: "ACTIVE",
      outcome: null,
    });
  });

  it("blocks after the same semantic failure recurs instead of creating a second remediator", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-repair-exhaustion-");
    const binary = createFakeOpenCode("no-fix");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const tick = await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
      const workItem = coord.getWorkItem(runtime, work);
      const tasks = await coord.listExecutionTasks(runtime, work);
      const runs = coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
      console.log(JSON.stringify({
        tick,
        workItem,
        taskState: tasks[0].state,
        roles: runs.map((run) => run.role),
        runStates: runs.map((run) => ({
          role: run.role,
          status: run.status,
          terminalClassification: run.terminalClassification,
          events: coord.listRunEvents(runtime, run.id).map((event) => event.event),
        })),
        remediators: runs.filter((run) => run.role === "REMEDIATOR").length,
        reviewFailures: runs
          .filter((run) => run.role === "REVIEWER")
          .flatMap((run) => coord.listRunEvents(runtime, run.id))
          .filter((event) =>
            event.event.tag === "VALIDATION_FAILED" &&
            event.event.classification === "REVIEW_FAILURE"
          ).length,
      }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      workItem: { stage: string; status: string };
      taskState: string;
      roles: string[];
      remediators: number;
      reviewFailures: number;
    };

    expect(output.workItem).toMatchObject({ stage: "EXECUTION", status: "BLOCKED" });
    expect(output.taskState).toBe("BLOCKED");
    expect(output.roles).toEqual(["BUILDER", "REVIEWER", "REMEDIATOR", "REVIEWER"]);
    expect(output.remediators).toBe(1);
    expect(output.reviewFailures).toBe(2);
  });

  it("replaces the first operational loss with the same action key and blocks the second", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-operational-");
    const binary = createFakeOpenCode("fix");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const tasks = await coord.listExecutionTasks(runtime, work);
      const task = tasks[0];
      database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(task.id);
      const stamp = "2026-11-11T04:05:00.000Z";
      const hash = "sha256:" + "b".repeat(64);
      const first = "run_22222222-2222-4222-8222-222222222222";
      database.query(
        "INSERT INTO runs VALUES (?1,?2,?3,'EXECUTION','UNATTENDED','BUILDER',NULL,'FAILED',1,?4,?5,NULL,'PROVIDER_FAILURE',?6,?6)"
      ).run(first, work, task.id, approval.baselineCommit, hash, stamp);
      const tick = await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
      const runs = coord.listRuns(runtime, work).filter((run) => run.executionTaskId === task.id);
      console.log(JSON.stringify({
        tick,
        sameActionKey:
          runs[0].role === runs[1].role &&
          runs[0].triggerEventId === runs[1].triggerEventId,
        firstTwoRoles: runs.slice(0, 2).map((run) => run.role),
        runStates: runs.map((run) => ({
          role: run.role,
          status: run.status,
          terminalClassification: run.terminalClassification,
          events: coord.listRunEvents(runtime, run.id).map((event) => event.event),
        })),
        final: coord.getWorkItem(runtime, work),
      }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      sameActionKey: boolean;
      firstTwoRoles: string[];
      final: { status: string; stage: string };
    };

    expect(output.sameActionKey).toBe(true);
    expect(output.firstTwoRoles).toEqual(["BUILDER", "BUILDER"]);
    expect(output.final, JSON.stringify(output)).toMatchObject({ status: "ACTIVE", stage: "AWAITING_ACCEPTANCE" });

    const repository2 = createRepository();
    const state2 = tempDir("order-daemon-operational-block-");
    const output2 = bunEval(`
      ${seedSignoffScript(repository2, state2)}
      const tasks = await coord.listExecutionTasks(runtime, work);
      const task = tasks[0];
      database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(task.id);
      const hash = "sha256:" + "c".repeat(64);
      const stamp = "2026-11-11T04:05:00.000Z";
      for (const [index, id] of [
        "run_33333333-3333-4333-8333-333333333333",
        "run_44444444-4444-4444-8444-444444444444",
      ].entries()) {
        database.query(
          "INSERT INTO runs VALUES (?1,?2,?3,'EXECUTION','UNATTENDED','BUILDER',NULL,'FAILED',?4,?5,?6,NULL,'PROVIDER_FAILURE',?7,?7)"
        ).run(id, work, task.id, index + 1, approval.baselineCommit, hash, stamp);
      }
      const tick = await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
      const refreshed = await coord.listExecutionTasks(runtime, work);
      console.log(JSON.stringify({
        tick,
        workItem: coord.getWorkItem(runtime, work),
        taskState: refreshed[0].state,
        runCount: coord.listRuns(runtime, work).filter((run) => run.executionTaskId === task.id).length,
      }));
      database.close();
    `, providerEnvironment(binary, state2)) as {
      tick: { result: string };
      workItem: { status: string; stage: string };
      taskState: string;
      runCount: number;
    };

    expect(output2.tick.result).toBe("NO_WORK");
    expect(output2.workItem).toMatchObject({ status: "BLOCKED", stage: "EXECUTION" });
    expect(output2.taskState).toBe("BLOCKED");
    expect(output2.runCount).toBe(2);
  });

  it("cancellation blocks execution and explicit resume returns only the task to TODO", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-cancel-");
    const binary = createFakeOpenCode("fix");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const task = (await coord.listExecutionTasks(runtime, work))[0];
      database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(task.id);
      const run = "run_55555555-5555-4555-8555-555555555555";
      const hash = "sha256:" + "d".repeat(64);
      const stamp = "2026-11-11T04:10:00.000Z";
      database.query(
        "INSERT INTO runs VALUES (?1,?2,?3,'EXECUTION','UNATTENDED','BUILDER',NULL,'RUNNING',1,?4,?5,NULL,NULL,?6,NULL)"
      ).run(run, work, task.id, approval.baselineCommit, hash, stamp);
      let unownedRejected = false;
      try { await coord.cancelRun(runtime,run); } catch { unownedRejected = true; }
      if (!unownedRejected || coord.getRun(runtime,run).status !== "RUNNING")
        throw new Error("unowned Run cancellation must fail without a durable change");
      // Model an admitted, physically settled drive for this isolated transition test.
      runtime.executionDrives.set(task.id,Promise.resolve());
      const cancelled = await coord.cancelRun(runtime, run);
      runtime.executionDrives.delete(task.id);
      const afterCancel = {
        workItem: coord.getWorkItem(runtime, work),
        task: (await coord.listExecutionTasks(runtime, work))[0],
      };
      const eligible = await coord.observeExecutionTaskActionEligibility(runtime,work,task.id,
        "RESUME",approval.id,run,0);
      if (eligible.id !== task.id) throw new Error("exact Resume observation did not resolve selected task");
      const resumed = await coord.resumeWorkItem(runtime, work, task.id,{approvalId:approval.id,runId:run});
      const afterResume = {
        workItem: resumed,
        task: (await coord.listExecutionTasks(runtime, work))[0],
        runs: coord.listRuns(runtime, work).filter((value) => value.executionTaskId === task.id),
      };
      console.log(JSON.stringify({ cancelled, afterCancel, afterResume }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      cancelled: { status: string };
      afterCancel: { workItem: { status: string }; task: { state: string } };
      afterResume: {
        workItem: { status: string };
        task: { state: string };
        runs: { status: string }[];
      };
    };

    expect(output.cancelled.status).toBe("CANCELLED");
    expect(output.afterCancel.workItem.status).toBe("BLOCKED");
    expect(output.afterCancel.task.state).toBe("BLOCKED");
    expect(output.afterResume.workItem.status).toBe("ACTIVE");
    expect(output.afterResume.task.state).toBe("TODO");
    expect(output.afterResume.runs).toHaveLength(1);
    expect(output.afterResume.runs[0]?.status).toBe("CANCELLED");
  });

  it("keeps an independent sibling task intact when one concurrent task is cancelled", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-cancel-isolation-");
    const binary = createFakeOpenCode("noop-delay");
    const providerRelease = join(binary, "..", "provider-release");
    writeFileSync(
      join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      await coord.runCoordinatorTick(runtime);
      for (
        let attempt = 0;
        attempt < 1500 && runtime.activeProviders.size < 2;
        attempt += 1
      ) {
        await Bun.sleep(10);
      }
      const tasks = await coord.listExecutionTasks(runtime, work);
      const runs = coord.listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
      const victim = runs.find((run) => run.executionTaskId === tasks[0].id);
      const sibling = runs.find((run) => run.executionTaskId === tasks[1].id);
      if (!victim || !sibling) throw new Error("both tasks must be admitted before Cancel");
      await coord.cancelRun(runtime, victim.id);
      const afterCancel = {
        cancelled: coord.getRun(runtime, victim.id).status,
        siblingStatus: coord.getRun(runtime, sibling.id).status,
        taskStates: (await coord.listExecutionTasks(runtime, work)).map((task) => task.state),
        siblingDrive: runtime.executionDrives.has(tasks[1].id),
      };
      const fs = await import("node:fs");
      fs.writeFileSync(${JSON.stringify(providerRelease)}, "release");
      await coord.waitForExecutionDrains(runtime);
      const afterDrain = {
        cancelled: coord.getRun(runtime, victim.id).status,
        sibling: coord.getRun(runtime, sibling.id),
        taskStates: (await coord.listExecutionTasks(runtime, work)).map((task) => task.state),
        workItem: coord.getWorkItem(runtime, work),
      };
      console.log(JSON.stringify({ afterCancel, afterDrain }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      afterCancel: {
        cancelled: string;
        siblingStatus: string;
        taskStates: string[];
        siblingDrive: boolean;
      };
      afterDrain: {
        cancelled: string;
        sibling: {
          status: string;
          terminalClassification: string | null;
        };
        taskStates: string[];
        workItem: { stage: string; status: string };
      };
    };

    expect(output.afterCancel.cancelled).toBe("CANCELLED");
    expect(output.afterCancel.siblingStatus).toBe("RUNNING");
    expect(output.afterCancel.taskStates).toEqual(["BLOCKED", "RUNNING"]);
    expect(output.afterCancel.siblingDrive).toBe(true);
    expect(output.afterDrain.cancelled).toBe("CANCELLED");
    expect(output.afterDrain.sibling).toMatchObject({
      status: "COMPLETED",
      terminalClassification: "ALREADY_SATISFIED",
    });
    expect(output.afterDrain.taskStates).toEqual(["BLOCKED", "ALREADY_SATISFIED"]);
    expect(output.afterDrain.workItem).toMatchObject({ stage: "EXECUTION", status: "BLOCKED" });
  });

  it("isolates a task-local operational block from an independently driven sibling", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-failure-isolation-");
    const binary = createFakeOpenCode("noop");
    writeFileSync(
      join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const tasks = await coord.listExecutionTasks(runtime, work);
      const hash = "sha256:" + "e".repeat(64);
      const stamp = "2026-11-11T04:20:00.000Z";
      database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(tasks[0].id);
      for (const [index, id] of [
        "run_66666666-6666-4666-8666-666666666666",
        "run_77777777-7777-4777-8777-777777777777",
      ].entries()) {
        database.query(
          "INSERT INTO runs VALUES (?1,?2,?3,'EXECUTION','UNATTENDED','BUILDER',NULL,'FAILED',?4,?5,?6,NULL,'PROVIDER_FAILURE',?7,?7)"
        ).run(id, work, tasks[0].id, index + 1, approval.baselineCommit, hash, stamp);
      }
      database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(tasks[1].id);
      const siblingContext = await authority.approvalContext(
        runtime, approval, { ...tasks[1], state: "RUNNING" }, "BUILDER",
      );
      const siblingRun = "run_88888888-8888-4888-8888-888888888888";
      database.query(
        "INSERT INTO runs VALUES (?1,?2,?3,'EXECUTION','UNATTENDED','BUILDER',NULL,'RUNNING',1,?4,?5,NULL,NULL,?6,NULL)"
      ).run(siblingRun, work, tasks[1].id, approval.baselineCommit, siblingContext.contextHash, stamp);
      const tick = await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
      console.log(JSON.stringify({
        tick,
        siblingRun,
        taskIds: tasks.map((task) => task.id),
        taskStates: (await coord.listExecutionTasks(runtime, work)).map((task) => task.state),
        sibling: coord.getRun(runtime, siblingRun),
        siblingRunCount: coord.listRuns(runtime, work).filter((run) => run.executionTaskId === tasks[1].id).length,
        blockedRunCount: coord.listRuns(runtime, work).filter((run) => run.executionTaskId === tasks[0].id).length,
      }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      tick: { result: string; executionTaskId: string | null; runId: string | null };
      siblingRun: string;
      taskIds: string[];
      taskStates: string[];
      sibling: { status: string; terminalClassification: string | null };
      siblingRunCount: number;
      blockedRunCount: number;
    };

    expect(output.tick.result).toBe("STARTED");
    expect(output.tick.executionTaskId).toBe(output.taskIds[1]);
    expect(output.tick.runId).toBe(output.siblingRun);
    expect(output.taskStates).toEqual(["BLOCKED", "ALREADY_SATISFIED"]);
    expect(output.sibling).toMatchObject({
      status: "COMPLETED",
      terminalClassification: "ALREADY_SATISFIED",
    });
    expect(output.siblingRunCount).toBe(1);
    expect(output.blockedRunCount).toBe(2);
  });

  it("refills WorkItems with no admitted task before WorkItems that already own one", () => {
    const output = bunEval(`
      const exec = await import("./src/daemon/execution.ts");
      const first = { id: "approval_a", workItemId: "work_a" };
      const second = { id: "approval_b", workItemId: "work_b" };
      const third = { id: "approval_c", workItemId: "work_c" };
      console.log(JSON.stringify({
        none: exec.refillApprovalOrder([first, second, third], new Set()).map((a) => a.id),
        secondAdmitted: exec.refillApprovalOrder(
          [first, second, third], new Set(["work_b"]),
        ).map((a) => a.id),
        mixed: exec.refillApprovalOrder(
          [first, second, third], new Set(["work_a", "work_c"]),
        ).map((a) => a.id),
      }));
    `) as {
      none: string[];
      secondAdmitted: string[];
      mixed: string[];
    };
    expect(output.none).toEqual(["approval_a", "approval_b", "approval_c"]);
    expect(output.secondAdmitted).toEqual(["approval_a", "approval_c", "approval_b"]);
    expect(output.mixed).toEqual(["approval_b", "approval_a", "approval_c"]);
  });

  it("U2-DEC06-EXECUTION-SETTLEMENT-BATCH", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-settlement-batch-");
    // Invalid complete batch at the real provider boundary: two mutually
    // exclusive controlling actions in one response, with no seeded successor.
    const invalidBatch = JSON.stringify([
      { tag: "STAGE_BLOCKED", reason: "batch has two controls", owningStage: "EXECUTION" },
      { tag: "TASK_ALREADY_SATISFIED", summary: "conflicting no-op" },
    ]);
    const binary = createFakeOpenCodeWithOutputs([invalidBatch], "fix");
    const output = bunEval(
      `
      ${seedSignoffScript(repository, state)}
      const exec = await import("./src/daemon/execution.ts");
      const admission = await exec.startEligibleTask(runtime);
      if (admission === null) throw new Error("no admitted valid predecessor");
      const run = admission.run;
      const task = (await authority.canonicalTasksForApproval(runtime, approval))[0];
      if (run.role !== "BUILDER" || run.executionTaskId !== task.id ||
          run.baselineCommit !== approval.baselineCommit || run.status !== "RUNNING") {
        throw new Error("valid admitted predecessor identity mismatch");
      }
      const otherRunsBefore = JSON.stringify(runStore.listRuns(runtime, work)
        .filter(value => value.id !== run.id)
        .sort((a, b) => String(a.id).localeCompare(String(b.id))));
      const qaBefore = JSON.stringify(coord.observeCandidateReviewEvents(runtime, work, approval.id));
      await exec.executeMutatingRun(runtime, run, task, approval);
      const events = coord.listRunEvents(runtime, run.id);
      const current = coord.getRun(runtime, run.id);
      const taskAfter = (await authority.canonicalTasksForApproval(runtime, approval))[0];
      const controlling = events.map(value => value.event.tag).filter(tag => [
        "STAGE_BLOCKED", "TASK_ALREADY_SATISFIED", "GATE_CHECKPOINT_REQUESTED",
        "AGENT_MESSAGE_FINAL", "REVIEW_PASSED", "REVIEW_FAILED",
        "CANDIDATE_STATE_RECORDED", "CANDIDATE_RECORDED",
      ].includes(tag));
      const failures = events.filter(value => value.event.tag === "PRODUCTIVE_INVOCATION_FAILED")
        .map(value => ({ classification: value.event.classification,
          detail: value.event.detail.slice(0, 120) }));
      console.log(JSON.stringify({
        controlling,
        gates: events.filter(value => value.event.tag === "GATE_PASSED" ||
          value.event.tag === "GATE_FAILED").length,
        v4ToV7: events.filter(value => value.event.tag === "VALIDATION_PASSED" &&
          ["V4", "V5", "V6", "V7"].includes(value.event.stage)).length,
        failures,
        status: current.status,
        terminal: current.terminalClassification,
        taskState: taskAfter.state,
        attempts: [run.attempt, current.attempt],
        otherRunsUnchanged: otherRunsBefore === JSON.stringify(
          runStore.listRuns(runtime, work).filter(value => value.id !== run.id)
            .sort((a, b) => String(a.id).localeCompare(String(b.id)))),
        humanDecisionsUnchanged: qaBefore === JSON.stringify(
          coord.observeCandidateReviewEvents(runtime, work, approval.id)),
      }));
    `,
      providerEnvironment(binary, state),
    ) as {
      controlling: string[];
      gates: number;
      v4ToV7: number;
      failures: Array<{ classification: string; detail: string }>;
      status: string;
      terminal: string | null;
      taskState: string;
      attempts: number[];
      otherRunsUnchanged: boolean;
      humanDecisionsUnchanged: boolean;
    };
    expect(output.controlling).toEqual([]);
    expect(output.gates).toBe(0);
    expect(output.v4ToV7).toBe(0);
    expect(output.failures).toHaveLength(1);
    expect(output.failures[0]!.classification).toBe("PRECONDITION_FAILED");
    expect(output.status).toBe("FAILED");
    expect(output.terminal).toBe("PRECONDITION_FAILED");
    expect(output.taskState).toBe("BLOCKED");
    expect(output.attempts).toEqual([output.attempts[0], output.attempts[0]]);
    expect(output.otherRunsUnchanged).toBe(true);
    expect(output.humanDecisionsUnchanged).toBe(true);
  });

  it("U2-P06-GATE-FENCE", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-gate-fence-");
    const manifestPath = join(repository,"pontivus-order.toml");
    const original = readFileSync(manifestPath,"utf8");
    const before = 'argv = ["bash", "-c", "test -f src/target.ts"]';
    const command = 'argv = ["bash", "-c", "pwd > gate-entered; while test ! -f gate-release; do sleep 0.05; done; touch gate-finished"]';
    if (original.split(before).length !== 2) throw new Error("signed gate fixture anchor changed");
    writeFileSync(manifestPath,original.replace(before,()=>command));
    runGit(repository,"add","pontivus-order.toml");
    runGit(repository,"commit","--amend","--no-edit");
    const output = bunEval(`
      ${seedSignoffScript(repository,state)}
      const fs = await import("node:fs");
      const exec = await import("./src/daemon/execution.ts");
      const validation = await import("./src/daemon/validation.ts");
      const processOwner = await import("./src/shell/process.ts");
      const controlling = value => [
        "VALIDATION_PASSED","VALIDATION_FAILED","GATE_PASSED","GATE_FAILED",
        "REVIEW_PASSED","REVIEW_FAILED","CANDIDATE_RECORDED","AGENT_MESSAGE_FINAL",
      ].includes(value.event.tag);
      const task = (await authority.canonicalTasksForApproval(runtime,approval))[0];
      const workItem = coord.getWorkItem(runtime,work);
      sql.setExecutionTaskState(database,task.id,"RUNNING");
      const running = (await authority.canonicalTasksForApproval(runtime,approval))[0];
      // V0-V7 required gates are REVIEWER-only. Seed a real persisted trigger:
      // a BUILDER candidate-state event from the same signed task.
      const builderContext = await authority.approvalContext(runtime,approval,running,"BUILDER");
      const builder = exec.createExecutionRun(
        runtime,workItem,running,approval,"BUILDER",null,builderContext.contextHash);
      const patch = runStore.writeRunEvidence(
        runtime,builder.id,"candidate/patch.diff",new TextEncoder().encode("fixed\\n"),"text/x-diff");
      const candidateState = runStore.appendRunEvent(runtime,builder.id,{
        tag:"CANDIDATE_STATE_RECORDED",patch,changedPaths:["src/target.ts"]});
      runStore.updateRun(runtime,builder.id,{status:"COMPLETED",endedAt:rt.nowIsoDateTime()});
      const reviewerContext = await authority.approvalContext(runtime,approval,running,"REVIEWER");
      const run = exec.createExecutionRun(
        runtime,workItem,running,approval,"REVIEWER",candidateState.id,reviewerContext.contextHash);
      const workspace = exec.workspaceForRun(runtime,run.id);
      await repo.createFreshCheckout(repositoryRoot,workspace,approval.baselineCommit);
      const signed = (await authority.signedManifestForClosure(runtime,approval,
        await authority.verifyApprovalClosureBytes(runtime,approval))).manifest;
      const preAbort = new AbortController();
      preAbort.abort();
      const pre = await processOwner.runVerificationGate(workspace,signed,"test",runtime.environment,preAbort.signal);
      const preAbsent = !fs.existsSync(workspace+"/gate-entered");
      let foreignTaskRefused = false;
      try { await validation.runRequiredGates(runtime,run,approval,{...running,gateIds:[]},workspace,"V3"); }
      catch(error) { foreignTaskRefused = error.message.includes("exact signed membership"); }
      const wrongWorkspace = await validation.runRequiredGates(runtime,run,approval,running,repositoryRoot,"V3");
      const wrongWorkspaceRefused = Array.isArray(wrongWorkspace) &&
        wrongWorkspace[0].classification==="PRECONDITION_FAILED";
      const beforeEffects = !coord.listRunEvents(runtime,run.id).some(controlling) &&
        !fs.existsSync(workspace+"/gate-entered") && !fs.existsSync(repositoryRoot+"/gate-entered");
      const pending = validation.runRequiredGates(runtime,run,approval,running,workspace,"V3");
      const drive = pending.then(()=>undefined).finally(()=>runtime.executionDrives.delete(task.id));
      runtime.executionDrives.set(task.id,drive);
      try {
        for(let n=0;n<300&&!fs.existsSync(workspace+"/gate-entered");n++) await Bun.sleep(20);
        if(!fs.existsSync(workspace+"/gate-entered")) throw Error("actual signed gate did not enter");
        const observedCwd = fs.readFileSync(workspace+"/gate-entered","utf8").trim();
        const activeGate = runtime.executionGateAborts.get(run.id);
        if(!activeGate) throw Error("gate process has no Run cancellation owner");
        const cancelled = await coord.cancelRun(runtime,run.id);
        const late = await pending;
        console.log(JSON.stringify({
          preCancelled:pre.cancelled,preAbsent,foreignTaskRefused,wrongWorkspaceRefused,beforeEffects,
          exactCwd:observedCwd===workspace,aborted:activeGate.signal.aborted,late,
          run:cancelled.status,task:(await authority.canonicalTasksForApproval(runtime,approval))[0].state,
          work:coord.getWorkItem(runtime,work).status,
          events:coord.listRunEvents(runtime,run.id).filter(controlling),
          drained:!runtime.executionGateAborts.has(run.id),
          finished:fs.existsSync(workspace+"/gate-finished"),
        }));
      } finally {
        runtime.executionGateAborts.get(run.id)?.abort();
        await drive.catch(()=>undefined);
        database.close();
      }
    `,providerEnvironment(createFakeOpenCode("fix"),state));
    expect(output).toEqual({
      preCancelled:true,preAbsent:true,foreignTaskRefused:true,wrongWorkspaceRefused:true,beforeEffects:true,
      exactCwd:true,aborted:true,late:null,run:"CANCELLED",task:"BLOCKED",work:"BLOCKED",events:[],drained:true,finished:false,
    });
  });

  it("settles an actual failed signed gate and its controlling validation result atomically", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-gate-settlement-");
    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const exec = await import("./src/daemon/execution.ts");
      const validation = await import("./src/daemon/validation.ts");
      const fs = await import("node:fs");
      const task = (await authority.canonicalTasksForApproval(runtime, approval))[0];
      const run = sql.withTransaction(database, () => {
        exec.markTaskState(runtime, task.id, "RUNNING");
        return runStore.insertRun(runtime, {
          id: rt.newRunId(), workItemId: work, executionTaskId: task.id,
          stage: "EXECUTION", mode: "UNATTENDED", role: "BUILDER", triggerEventId: null,
          status: "RUNNING", attempt: 1, baselineCommit: approval.baselineCommit,
          contextHash: rt.sha256Text("gate settlement fixture"), providerSessionId: null,
          terminalClassification: null, startedAt: timestamp, endedAt: null
        });
      });
      const runningTask = (await authority.canonicalTasksForApproval(runtime, approval))[0];
      const workspace = exec.workspaceForRun(runtime, run.id);
      await repo.createFreshCheckout(repositoryRoot, workspace, approval.baselineCommit);
      fs.unlinkSync(workspace + "/src/target.ts");
      const result = await validation.runRequiredGates(runtime, run, approval, runningTask, workspace, "V3");
      if (result === null || !Array.isArray(result)) throw new Error("actual signed gate must fail");
      const [failure, preceding] = result;
      const before = coord.listRunEvents(runtime, run.id);
      let rollback = false;
      try {
        await exec.reviewFailureReaction(runtime, run, approval, runningTask, failure, [
          ...preceding,
          {tag:"OBSERVATION_RECORDED",title:"rollback",detail:"missing evidence",
            evidence:[{relativePath:"missing.json",sha256:rt.sha256Text("absent"),mediaType:"application/json"}]}
        ]);
      } catch { rollback = true; }
      const afterRollback = coord.listRunEvents(runtime, run.id);
      const rollbackRun = coord.getRun(runtime, run.id).status;
      await exec.reviewFailureReaction(runtime, run, approval, runningTask, failure, preceding);
      const final = coord.getRun(runtime, run.id);
      console.log(JSON.stringify({before:before.length,afterRollback:afterRollback.length,rollback,rollbackRun,
        status:final.status,classification:final.terminalClassification,
        task:(await authority.canonicalTasksForApproval(runtime, approval))[0].state,
        events:coord.listRunEvents(runtime,run.id).map(value=>value.event.tag)}));
      database.close();
    `, providerEnvironment(createFakeOpenCode("fix"), state));
    expect(output).toEqual({before:0,afterRollback:0,rollback:true,rollbackRun:"RUNNING",
      status:"FAILED",classification:"TEST_FAILURE",task:"RUNNING",events:["GATE_FAILED","VALIDATION_FAILED"]});
  });

  it("retires only the old Approval's active sibling Runs in the upstream return transaction", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-retire-siblings-");
    writeFileSync(join(repository, "docs", "plan.md"), multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]));
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");
    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const exec = await import("./src/daemon/execution.ts");
      const validation = await import("./src/daemon/validation.ts");
      const tasks = await authority.canonicalTasksForApproval(runtime, approval);
      const runs = sql.withTransaction(database, () => tasks.map(task => {
        exec.markTaskState(runtime, task.id, "RUNNING");
        return runStore.insertRun(runtime, {
          id:rt.newRunId(),workItemId:work,executionTaskId:task.id,stage:"EXECUTION",mode:"UNATTENDED",
          role:"BUILDER",triggerEventId:null,status:"RUNNING",attempt:1,baselineCommit:approval.baselineCommit,
          contextHash:rt.sha256Text("retirement fixture"),providerSessionId:null,terminalClassification:null,
          startedAt:timestamp,endedAt:null
        });
      }));
      const running = await authority.canonicalTasksForApproval(runtime, approval);
      await exec.reviewFailureReaction(runtime, runs[0], approval, running[0], validation.validationFailure("V2","SCOPE_BREACH","actual scope refusal"));
      const states = runs.map(run=>coord.getRun(runtime,run.id));
      await exec.reviewFailureReaction(runtime, runs[1], approval, running[1], validation.validationFailure("V2","SCOPE_BREACH","late sibling result"));
      console.log(JSON.stringify({owner:coord.getWorkItem(runtime,work).stage,
        tasks:sql.loadTaskStatesForApproval(database,approval.id).map(row=>row[1]),
        runs:states.map(run=>[run.status,run.terminalClassification]),
        events:runs.map(run=>coord.listRunEvents(runtime,run.id).map(value=>value.event.tag))}));
      database.close();
    `, providerEnvironment(createFakeOpenCode("fix"), state));
    expect(output).toEqual({owner:"PLAN",tasks:["BLOCKED","BLOCKED"],
      runs:[["BLOCKED","SCOPE_BREACH"],["CANCELLED",null]],events:[["VALIDATION_FAILED"],[]]});
  });

  it("settles the aggregate from transaction-local task states and rolls back together", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-aggregate-atomic-");
    const binary = createFakeOpenCode("fix");
    writeFileSync(join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]));
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");
    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const exec = await import("./src/daemon/execution.ts");
      const tasks = await coord.listExecutionTasks(runtime, work);
      const plan = await authority.signedPlanBytes(runtime, approval);
      sql.withTransaction(database, () => {
        exec.markTaskState(runtime, tasks[0].id, "BLOCKED");
        exec.applyExecutionBlockDecision(runtime, approval, plan);
      });
      const first = coord.getWorkItem(runtime, work).status;
      try {
        sql.withTransaction(database, () => {
          exec.markTaskState(runtime, tasks[1].id, "BLOCKED");
          exec.applyExecutionBlockDecision(runtime, approval, plan);
          throw new Error("rollback probe");
        });
      } catch (error) {
        if (!(error instanceof Error) || error.message !== "rollback probe") throw error;
      }
      const rolledBack = coord.getWorkItem(runtime, work).status;
      const rollbackTask = (await coord.listExecutionTasks(runtime, work))[1].state;
      sql.withTransaction(database, () => {
        exec.markTaskState(runtime, tasks[1].id, "BLOCKED");
        exec.applyExecutionBlockDecision(runtime, approval, plan);
      });
      console.log(JSON.stringify({first, rolledBack, rollbackTask, final:coord.getWorkItem(runtime, work).status}));
      database.close();
    `, providerEnvironment(binary, state));
    expect(output).toEqual({first:"ACTIVE",rolledBack:"ACTIVE",rollbackTask:"TODO",final:"BLOCKED"});
  });

  it("U2-P06-ATOMIC-SETTLEMENT", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-atomic-settlement-");
    writeFileSync(join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]));
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");
    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const exec = await import("./src/daemon/execution.ts");
      const validation = await import("./src/daemon/validation.ts");
      const tasks = await authority.canonicalTasksForApproval(runtime, approval);
      const runs = sql.withTransaction(database, () => tasks.map(task => {
        exec.markTaskState(runtime, task.id, "RUNNING");
        return runStore.insertRun(runtime, {
          id:rt.newRunId(),workItemId:work,executionTaskId:task.id,stage:"EXECUTION",mode:"UNATTENDED",
          role:"BUILDER",triggerEventId:null,status:"RUNNING",attempt:1,baselineCommit:approval.baselineCommit,
          contextHash:rt.sha256Text("atomic settlement fixture"),providerSessionId:null,terminalClassification:null,
          startedAt:timestamp,endedAt:null
        });
      }));
      const running = await authority.canonicalTasksForApproval(runtime, approval);
      const snapshot = () => ({
        work:{status:coord.getWorkItem(runtime, work).status,stage:coord.getWorkItem(runtime, work).stage},
        tasks:sql.loadTaskStatesForApproval(database, approval.id).map(row => row[1]),
        runs:runs.map(run => [coord.getRun(runtime, run.id).status, coord.getRun(runtime, run.id).terminalClassification]),
        events:runs.map(run => coord.listRunEvents(runtime, run.id).map(value => value.event.tag)),
        activeProviders:runtime.activeProviders.size,
        activeProviderDrains:runtime.activeProviderDrains.size,
      });
      const durableSnapshot = () => JSON.stringify({
        work:coord.getWorkItem(runtime, work),
        tasks:sql.loadTaskStatesForApproval(database, approval.id),
        runs:coord.listRuns(runtime, work),
        events:coord.listRuns(runtime, work).map(run => coord.listRunEvents(runtime, run.id)),
        approvals:sql.loadApprovalsForWorkItem(database, work),
      });
      const before = snapshot();
      const durableBefore = durableSnapshot();
      // Abort the real controlling reaction at its final lifecycle write, after
      // the event, Run and sibling/task writes have been attempted.
      database.exec("CREATE TEMP TRIGGER reject_atomic_settlement BEFORE UPDATE OF stage ON workItems WHEN NEW.stage = 'PLAN' BEGIN SELECT RAISE(ABORT, 'atomic settlement fault'); END;");
      let rolledBack = false;
      try {
        await exec.reviewFailureReaction(runtime, runs[0], approval, running[0],
          validation.validationFailure("V2", "SCOPE_BREACH", "atomic owner failure"));
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes("atomic settlement fault")) throw error;
        rolledBack = true;
      } finally {
        database.exec("DROP TRIGGER reject_atomic_settlement");
      }
      const afterRollback = snapshot();
      const rollbackUnchanged = durableSnapshot() === durableBefore;
      await exec.reviewFailureReaction(runtime, runs[0], approval, running[0],
        validation.validationFailure("V2", "SCOPE_BREACH", "atomic owner failure"));
      const settled = snapshot();
      const historyBeforeLate = durableSnapshot();
      await exec.reviewFailureReaction(runtime, runs[1], approval, running[1],
        validation.validationFailure("V2", "SCOPE_BREACH", "retired owner must refuse"));
      const lateUnchanged = historyBeforeLate === durableSnapshot();
      console.log(JSON.stringify({before,rolledBack,afterRollback,rollbackUnchanged,settled,lateUnchanged}));
      database.close();
    `, providerEnvironment(createFakeOpenCode("fix"), state)) as {
      before: {work:{status:string; stage:string}; tasks:string[]; runs:(string|null)[][]; events:string[][];
        activeProviders:number; activeProviderDrains:number};
      rolledBack: boolean;
      afterRollback: {work:{status:string; stage:string}; tasks:string[]; runs:(string|null)[][]; events:string[][]; activeProviders:number; activeProviderDrains:number};
      rollbackUnchanged: boolean;
      settled: {work:{status:string; stage:string}; tasks:string[]; runs:(string|null)[][]; events:string[][]; activeProviders:number; activeProviderDrains:number};
      lateUnchanged: boolean;
    };
    expect(output.before).toEqual({work:{status:"ACTIVE",stage:"EXECUTION"},tasks:["RUNNING","RUNNING"],
      runs:[["RUNNING",null],["RUNNING",null]],events:[[],[]],activeProviders:0,activeProviderDrains:0});
    expect(output.rolledBack).toBe(true);
    expect(output.afterRollback).toEqual(output.before);
    expect(output.rollbackUnchanged).toBe(true);
    expect(output.settled.work).toEqual({status:"ACTIVE",stage:"PLAN"});
    expect(output.settled.tasks).toEqual(["BLOCKED","BLOCKED"]);
    expect(output.settled.runs).toEqual([["BLOCKED","SCOPE_BREACH"],["CANCELLED",null]]);
    expect(output.settled.events).toEqual([["VALIDATION_FAILED"],[]]);
    expect(output.settled.activeProviders).toBe(0);
    expect(output.settled.activeProviderDrains).toBe(0);
    expect(output.lateUnchanged).toBe(true);
  });

  it("keeps the owner ACTIVE while an eligible sibling can progress after a task-local block", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-active-mixed-");
    const binary = createFakeOpenCode("fix");
    writeFileSync(
      join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const exec = await import("./src/daemon/execution.ts");
      const tasks = await coord.listExecutionTasks(runtime, work);
      const hash = "sha256:" + "f".repeat(64);
      const stamp = "2026-11-11T04:40:00.000Z";
      database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(tasks[0].id);
      for (const [index, id] of [
        "run_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "run_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      ].entries()) {
        database.query(
          "INSERT INTO runs VALUES (?1,?2,?3,'EXECUTION','UNATTENDED','BUILDER',NULL,'FAILED',?4,?5,?6,NULL,'PROVIDER_FAILURE',?7,?7)"
        ).run(id, work, tasks[0].id, index + 1, approval.baselineCommit, hash, stamp);
      }
      const tick = await coord.runCoordinatorTick(runtime);
      const afterBlock = {
        workItem: coord.getWorkItem(runtime, work),
        taskStates: (await coord.listExecutionTasks(runtime, work)).map((task) => task.id + ":" + task.state),
      };
      await coord.waitForExecutionDrains(runtime);
      // Drive the second proposition deterministically: with no independently
      // progressable task left, the aggregate owner must become BLOCKED. This
      // does not depend on a provider fixture reaching a particular terminal
      // state within an elapsed-time budget.
      database.query("UPDATE executionTasks SET state='BLOCKED' WHERE id=?1").run(tasks[1].id);
      await exec.setWorkItemExecutionBlocked(runtime, work);
      console.log(JSON.stringify({
        tick, afterBlock, taskIds: tasks.map((task) => task.id),
        afterDrain: coord.getWorkItem(runtime, work),
      }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      tick: { result: string; executionTaskId: string | null };
      afterBlock: {
        workItem: { stage: string; status: string };
        taskStates: string[];
      };
      taskIds: string[];
      afterDrain: { stage: string; status: string };
    };

    expect(output.tick).toMatchObject({ result: "STARTED", executionTaskId: output.taskIds[1] });
    expect(output.afterBlock.workItem).toMatchObject({ stage: "EXECUTION", status: "ACTIVE" });
    expect(output.afterBlock.taskStates).toEqual([
      `${output.taskIds[0]}:BLOCKED`, `${output.taskIds[1]}:RUNNING`,
    ]);
    // Once no independent task remains, the aggregate becomes BLOCKED.
    expect(output.afterDrain).toMatchObject({ stage: "EXECUTION", status: "BLOCKED" });
  });

  it("does not throw on a stale RUNNING link but still surfaces genuine continuation failures", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-stale-running-");
    const stale = bunEval(`
      ${seedSignoffScript(repository, state)}
      const lifecycle = await import("./src/core/lifecycle.ts");
      const tasks = await coord.listExecutionTasks(runtime, work);
      database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(tasks[0].id);
      sql.updateWorkItemLifecycle(
        database, work,
        lifecycle.transitionWorkItem(coord.getWorkItem(runtime, work), { tag: "BLOCK_CURRENT_OWNER" }),
      );
      const tick = await coord.runCoordinatorTick(runtime);
      console.log(JSON.stringify({ tick, status: coord.getWorkItem(runtime, work).status }));
      database.close();
    `, providerEnvironment(createFakeOpenCode("fix"), state)) as {
      tick: { result: string };
      status: string;
    };
    expect(stale).toMatchObject({ tick: { result: "NO_WORK" }, status: "BLOCKED" });

    const activeRepository = createRepository();
    const activeState = tempDir("order-daemon-genuine-continuation-");
    const genuine = bunEval(`
      ${seedSignoffScript(activeRepository, activeState)}
      const tasks = await coord.listExecutionTasks(runtime, work);
      database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(tasks[0].id);
      let error = null;
      try { await coord.runCoordinatorTick(runtime); }
      catch (caught) { error = caught instanceof Error ? caught.message : String(caught); }
      console.log(JSON.stringify({ error }));
      database.close();
    `, providerEnvironment(createFakeOpenCode("fix"), activeState)) as { error: string | null };
    expect(genuine.error).toMatch(/no Run history/);
  });

  it("U2-P06-RECOVERY-REFILL-COLD-READINESS settles interrupted work without productive readiness", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-cold-readiness-");
    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const task = (await coord.listExecutionTasks(runtime, work))[0];
      const context = await authority.approvalContext(runtime, approval, task, "BUILDER");
      database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(task.id);
      const abandoned = {
        id: rt.newRunId(), workItemId: work, executionTaskId: task.id,
        stage: "EXECUTION", mode: "UNATTENDED", role: "BUILDER", triggerEventId: null,
        status: "RUNNING", attempt: 1, baselineCommit: approval.baselineCommit,
        contextHash: context.contextHash, providerSessionId: null, terminalClassification: null,
        startedAt: rt.nowIsoDateTime(), endedAt: null,
      };
      runStore.insertRun(runtime, abandoned);
      const snapshot = () => ({
        runs: runStore.listRuns(runtime, work).filter(run => run.executionTaskId === task.id),
        task: sql.loadTaskStatesForApproval(database, approval.id),
        drives: runtime.executionDrives.size,
        providers: runtime.activeProviders.size,
      });
      await coord.recoverInterruptedRuns(runtime, [repositoryRoot]);
      const cold = snapshot();
      const unready = await coord.runCoordinatorTick(runtime, [repositoryRoot], async () => []);
      const after = snapshot();
      console.log(JSON.stringify({ cold, after, unready }));
      database.close();
    `, providerEnvironment(createFakeOpenCode("fix"), state)) as {
      cold: {runs: {status:string;terminalClassification:string}[];task: unknown;drives:number;providers:number};
      after: unknown; unready: {result:string};
    };
    expect(output.cold.runs).toHaveLength(1);
    expect(output.cold.runs[0]).toMatchObject({status:"FAILED",terminalClassification:"COORDINATOR_INTERRUPTED"});
    expect(output.cold.drives).toBe(0);
    expect(output.cold.providers).toBe(0);
    expect(JSON.stringify(output.cold.task)).toContain("RUNNING");
    expect(output.after).toEqual(output.cold);
    expect(output.unready.result).toBe("NO_WORK");
  });

  it("defers an unproved orphan candidate without relaunching its interrupted Run", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-orphan-candidate-");
    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const fs = await import("node:fs");
      const task = (await coord.listExecutionTasks(runtime, work))[0];
      const context = await authority.approvalContext(runtime, approval, task, "BUILDER");
      database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(task.id);
      const abandoned = {
        id: rt.newRunId(), workItemId: work, executionTaskId: task.id,
        stage: "EXECUTION", mode: "UNATTENDED", role: "BUILDER", triggerEventId: null,
        status: "RUNNING", attempt: 1, baselineCommit: approval.baselineCommit,
        contextHash: context.contextHash, providerSessionId: null, terminalClassification: null,
        startedAt: rt.nowIsoDateTime(), endedAt: null,
      };
      runStore.insertRun(runtime, abandoned);
      rt.writeRunEvidenceBytes(runtime.stateRoot, abandoned.id, "candidate/patch.diff", new TextEncoder().encode("unproved"));
      const deferred = await coord.runCoordinatorTick(runtime);
      const preserved = runStore.getRun(runtime, abandoned.id);
      const before = runStore.listRuns(runtime, work).filter(run => run.executionTaskId === task.id).length;
      fs.unlinkSync(rt.statePaths(runtime.stateRoot).evidence + "/" + abandoned.id + "/candidate/patch.diff");
      const resumed = await coord.runCoordinatorTick(runtime);
      await coord.waitForExecutionDrains(runtime);
      const interrupted = runStore.getRun(runtime, abandoned.id);
      console.log(JSON.stringify({deferred, preserved, before, resumed, interrupted, original:abandoned.id}));
      database.close();
    `, providerEnvironment(createFakeOpenCode("fix"), state)) as {
      deferred: {result:string}; preserved: {status:string}; before:number;
      resumed: {result:string;runId:string}; interrupted: {terminalClassification:string}; original:string;
    };
    expect(output.deferred.result).toBe("NO_WORK");
    expect(output.preserved.status).toBe("RUNNING");
    expect(output.before).toBe(1);
    expect(output.resumed.result).toBe("STARTED");
    expect(output.resumed.runId).not.toBe(output.original);
    expect(output.interrupted.terminalClassification).toBe("COORDINATOR_INTERRUPTED");
  });

  it("refuses Resume when the selected task's blocker class is an exhausted repair budget", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-unresolved-resume-");
    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const lifecycle = await import("./src/core/lifecycle.ts");
      const task = (await coord.listExecutionTasks(runtime, work))[0];
      database.query("UPDATE executionTasks SET state='BLOCKED' WHERE id=?1").run(task.id);
      sql.updateWorkItemLifecycle(
        database, work,
        lifecycle.transitionWorkItem(coord.getWorkItem(runtime, work), { tag: "BLOCK_CURRENT_OWNER" }),
      );
      runStore.insertRun(runtime, {
        id: rt.newRunId(), workItemId: work, executionTaskId: task.id,
        stage: "EXECUTION", mode: "UNATTENDED", role: "BUILDER", triggerEventId: null,
        status: "FAILED", attempt: 1, baselineCommit: approval.baselineCommit,
        contextHash: "sha256:" + "0".repeat(64), providerSessionId: null,
        terminalClassification: "REVIEW_FAILURE",
        startedAt: rt.nowIsoDateTime(), endedAt: rt.nowIsoDateTime(),
      });
      let error = null;
      try { await coord.resumeWorkItem(runtime, work, task.id); }
      catch (caught) { error = caught instanceof Error ? caught.message : String(caught); }
      console.log(JSON.stringify({
        error, status: coord.getWorkItem(runtime, work).status,
        taskState: (await coord.listExecutionTasks(runtime, work))[0].state,
      }));
      database.close();
    `, providerEnvironment(createFakeOpenCode("fix"), state)) as {
      error: string | null;
      status: string;
      taskState: string;
    };
    expect(output.error).toMatch(/preconditions are not satisfied/);
    expect(output.status).toBe("BLOCKED");
    expect(output.taskState).toBe("BLOCKED");
  });
});
