import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  bunEval,
  createFakeOpenCode,
  createFakeOpenCodeWithOutputs,
  createRepository,
  providerEnvironment,
  seedSignoffScript,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";

registerDaemonCleanup();

describe("daemon control plane", () => {
  it("rejects stale upstream context Start without changing lifecycle state", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-stale-context-start-");

    const output = bunEval(
      seedSignoffScript(
        repository,
        state,
        `
        const fs = await import("node:fs");
        sql.updateWorkItemLifecycle(database, work, {
          stage: "PLAN",
          status: "ACTIVE",
          outcome: null,
        });
        const before = coord.getWorkItem(runtime, work);
        const runCountBefore = coord.listRuns(runtime, work).length;
        fs.writeFileSync(
          repositoryRoot + "/docs/design.md",
          "design changed after conformance\\n",
        );
        let error = null;
        try {
          await coord.startStageRun(runtime, work, "INTERACTIVE");
        } catch (caught) {
          error = caught instanceof Error ? caught.message : String(caught);
        }
        const after = coord.getWorkItem(runtime, work);
        const runCountAfter = coord.listRuns(runtime, work).length;
        console.log(JSON.stringify({
          error,
          before: {
            stage: before.stage,
            status: before.status,
            outcome: before.outcome,
          },
          after: {
            stage: after.stage,
            status: after.status,
            outcome: after.outcome,
          },
          runCountUnchanged: runCountAfter === runCountBefore,
        }));
        database.close();
        process.exit(0);
      `,
      ),
    ) as {
      error: string | null;
      before: { stage: string; status: string; outcome: string | null };
      after: { stage: string; status: string; outcome: string | null };
      runCountUnchanged: boolean;
    };

    expect(output.error).toMatch(
      /upstream conformance is missing or stale: DESIGN/,
    );
    expect(output.after).toEqual(output.before);
    expect(output.after).toEqual({
      stage: "PLAN",
      status: "ACTIVE",
      outcome: null,
    });
    expect(output.runCountUnchanged).toBe(true);
  });

  it("restarts a waiting STAGE Run on stale upstream context input without changing WorkItem state", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-stale-context-input-");

    const output = bunEval(
      seedSignoffScript(
        repository,
        state,
        `
        const fs = await import("node:fs");
        sql.updateWorkItemLifecycle(database, work, {
          stage: "PLAN",
          status: "ACTIVE",
          outcome: null,
        });
        const before = coord.getWorkItem(runtime, work);
        const run = runStore.insertRun(runtime, {
          id: rt.newRunId(),
          workItemId: work,
          executionTaskId: null,
          stage: "PLAN",
          mode: "INTERACTIVE",
          role: "STAGE",
          triggerEventId: null,
          status: "WAITING_FOR_INPUT",
          attempt: runStore.nextAttempt(runtime, work, "PLAN", null),
          baselineCommit: await repo.resolveHeadCommit(repositoryRoot),
          contextHash: rt.sha256Text("stale-input-context"),
          providerSessionId: null,
          terminalClassification: null,
          startedAt: timestamp,
          endedAt: null,
        });
        runStore.appendRunEvent(runtime, run.id, {
          tag: "STAGE_STARTED",
          stage: "PLAN",
          mode: "INTERACTIVE",
          contextHash: run.contextHash,
        });
        const requested = runStore.appendRunEvent(runtime, run.id, {
          tag: "HUMAN_INPUT_REQUESTED",
          category: "INFORMATION",
          question: "Confirm the current implementation constraint.",
        });
        const beforeEvents = coord.listRunEvents(runtime, run.id);
        if (beforeEvents.at(-1)?.id !== requested.id) throw new TypeError("fixture request is not current");
        fs.writeFileSync(
          repositoryRoot + "/docs/design.md",
          "design changed before human input\\n",
        );
        let error = null;
        try {
          await coord.submitRunInput(
            runtime,
            run.id,
            "Use the current constraint.",
            requested.id,
          );
        } catch (caught) {
          error = caught instanceof Error ? caught.message : String(caught);
        }
        const after = coord.getWorkItem(runtime, work);
        const finalRun = coord.getRun(runtime, run.id);
        const afterEvents = coord.listRunEvents(runtime, run.id);
        console.log(JSON.stringify({
          error,
          before: {
            stage: before.stage,
            status: before.status,
            outcome: before.outcome,
          },
          after: {
            stage: after.stage,
            status: after.status,
            outcome: after.outcome,
          },
          runStatus: finalRun.status,
          classification: finalRun.terminalClassification,
          failures: afterEvents
            .filter((event) => event.event.tag === "PRODUCTIVE_INVOCATION_FAILED")
            .map((event) => event.event),
          receivedCount: afterEvents
            .filter((event) => event.event.tag === "HUMAN_INPUT_RECEIVED").length,
        }));
        database.close();
        process.exit(0);
      `,
      ),
    ) as {
      error: string | null;
      before: { stage: string; status: string; outcome: string | null };
      after: { stage: string; status: string; outcome: string | null };
      runStatus: string;
      classification: string | null;
      failures: Array<{ tag: string; classification: string; detail: string }>;
      receivedCount: number;
    };

    // SD-03F/§37.3: manual authority edits restart the Run through the existing
    // freshness rules. The stale context is a classified precondition failure
    // of the waiting Run, never an accepted answer to a stale question.
    expect(output.error).toMatch(
      /upstream conformance is missing or stale: DESIGN/,
    );
    expect(output.after).toEqual(output.before);
    expect(output.runStatus).toBe("FAILED");
    expect(output.classification).toBe("PRECONDITION_FAILED");
    expect(output.failures).toEqual([
      expect.objectContaining({
        tag: "PRODUCTIVE_INVOCATION_FAILED",
        classification: "PRECONDITION_FAILED",
        detail: expect.stringContaining(
          "upstream conformance is missing or stale: DESIGN",
        ),
      }),
    ]);
    expect(output.receivedCount).toBe(0);
  });

  it("serializes concurrent Start commands to exactly one Run", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-start-start-");
    const binary = createFakeOpenCode("fix");

    const output = bunEval(
      `var runControl = runControl ?? await import("./src/daemon/run-control.ts");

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
        title: "concurrent start",
        concernIds: ["shell"],
      });
      const settled = await Promise.allSettled([
        coord.startStageRun(runtime, created.id, "INTERACTIVE"),
        coord.startStageRun(runtime, created.id, "INTERACTIVE"),
      ]);
      await Promise.all(
        [...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)),
      );
      const runs = coord.listRuns(runtime, created.id);
      const active = runs.find((run) =>
        run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT"
      );
      if (active) await runControl.cancelRun(runtime, active.id);
      console.log(JSON.stringify({
        states: settled.map((entry) => entry.status),
        rejected: settled
          .filter((entry) => entry.status === "rejected")
          .map((entry) => String(entry.reason)),
        runCount: runs.length,
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      states: string[];
      rejected: string[];
      runCount: number;
    };

    expect(output.states.filter((state) => state === "fulfilled")).toHaveLength(
      1,
    );
    expect(output.states.filter((state) => state === "rejected")).toHaveLength(
      1,
    );
    expect(output.rejected).toHaveLength(1);
    expect(output.rejected[0]).toContain("WORKITEM_MUTATION_IN_PROGRESS");
    expect(output.runCount).toBe(1);
  });

  it("serializes source Save against Start without partial lifecycle mutation", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-save-start-");
    const binary = createFakeOpenCode("fix");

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
        title: "save versus start",
        concernIds: ["shell"],
      });
      const source = await coord.getWorkItemSource(runtime, created.id);
      const body = source.bodyMarkdown.replace(
        "## Current context\\n",
        "## Current context\\nSaved before Start wins the mutation guard.\\n",
      );
      const settled = await Promise.allSettled([
        coord.saveSourceBody(runtime, created.id, {
          expectedSha256: source.sha256,
          bodyMarkdown: body,
        }),
        coord.startStageRun(runtime, created.id, "INTERACTIVE"),
      ]);
      const current = coord.getWorkItem(runtime, created.id);
      const saved = await coord.getWorkItemSource(runtime, created.id);
      console.log(JSON.stringify({
        states: settled.map((entry) => entry.status),
        current: { stage: current.stage, status: current.status },
        runCount: coord.listRuns(runtime, created.id).length,
        body: saved.bodyMarkdown,
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      states: string[];
      current: { stage: string; status: string };
      runCount: number;
      body: string;
    };

    expect(output.states).toEqual(["fulfilled", "rejected"]);
    expect(output.current).toEqual({ stage: "IDEA", status: "ACTIVE" });
    expect(output.runCount).toBe(0);
    expect(output.body).toContain(
      "Saved before Start wins the mutation guard.",
    );
  });

  it("serializes duplicate human input to one accepted response", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-input-input-");
    const binary = createFakeOpenCodeWithOutputs([
      JSON.stringify([{tag:"HUMAN_INPUT_REQUESTED",category:"INFORMATION",question:"Choose once"}]),
      JSON.stringify([{tag:"AGENT_MESSAGE_FINAL",text:"Answer received.",evidence:[]}]),
    ]);

    const output = bunEval(
      `var stageCurrentness = stageCurrentness ?? await import("./src/daemon/stage-currentness.ts");
var runControl = runControl ?? await import("./src/daemon/run-control.ts");

      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runStore = await import("./src/daemon/run.ts");
      const stage = await import("./src/daemon/stage.ts");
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
        title: "duplicate input",
        concernIds: ["shell"],
      });
      const predecessor = await coord.startStageRun(runtime, created.id, "INTERACTIVE");
      await Promise.all([...runtime.stageTurnTasks.values()]);
      const priorQuestion = coord.listRunEvents(runtime,predecessor.id).find(event=>event.event.tag==="HUMAN_INPUT_REQUESTED");
      if (!priorQuestion || coord.getRun(runtime,predecessor.id).status!=="WAITING_FOR_INPUT")
        throw Error("fixture missing current required question");
      await runStore.stopActiveProvider(runtime,predecessor.id);
      const priorHistory = JSON.stringify(coord.listRunEvents(runtime,predecessor.id));
      const refusal = async command => {
        try { await command(); return ""; }
        catch (error) { return error.orderCode ?? error.message; }
      };
      const observation = await refusal(()=>stageCurrentness.observeStageAuthorityCurrentness(runtime,created.id,"R1",predecessor.id));
      const staleAnswer = await refusal(()=>coord.submitRunInput(runtime,predecessor.id,"stale answer",priorQuestion.id));
      const independentWhileActive = await refusal(()=>coord.startStageRun(runtime,created.id,{mode:"INTERACTIVE",expectedTerminalRunId:predecessor.id}));
      const priorUnchanged = JSON.stringify(coord.listRunEvents(runtime,predecessor.id))===priorHistory;
      const run = await coord.startStageRun(runtime,created.id,{mode:"INTERACTIVE",continueFromRunId:predecessor.id,expectedAdoptedArtifactRefId:null});
      await Promise.all([...runtime.stageTurnTasks.values()]);
      const linked = coord.listRunEvents(runtime,run.id).some(event=>event.event.tag==="STAGE_STARTED"&&event.event.continuedFromRunId===predecessor.id);
      const retired = coord.getRun(runtime,predecessor.id).status==="CANCELLED";
      const request = coord.listRunEvents(runtime,run.id).find(event => event.event.tag === "HUMAN_INPUT_REQUESTED");
      if (!request || coord.getRun(runtime,run.id).status !== "WAITING_FOR_INPUT")
        throw new Error("fixture failed to reach exact live required input");
      const settled = await Promise.allSettled([
        coord.submitRunInput(runtime, run.id, "first answer", request.id),
        coord.submitRunInput(runtime, run.id, "second answer", request.id),
      ]);
      await Promise.all(
        [...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)),
      );
      const current = coord.getRun(runtime, run.id);
      if (current.status === "RUNNING" || current.status === "WAITING_FOR_INPUT") {
        await runControl.cancelRun(runtime, run.id);
      }
      const received = coord.listRunEvents(runtime, run.id)
        .filter((event) => event.event.tag === "HUMAN_INPUT_RECEIVED");
      console.log(JSON.stringify({
        observation, staleAnswer, independentWhileActive, priorUnchanged, linked, retired,
        states: settled.map((entry) => entry.status),
        received: received.map((event) =>
          event.event.tag === "HUMAN_INPUT_RECEIVED" ? event.event.text : null
        ),
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      observation:string; staleAnswer:string; independentWhileActive:string; priorUnchanged:boolean; linked:boolean; retired:boolean;
      states: string[];
      received: (string | null)[];
    };

    expect(output.observation).toBe("STAGE_CONTINUATION_REQUIRED");
    expect(output.staleAnswer).toBe("STAGE_CONTINUATION_REQUIRED");
    expect(output.independentWhileActive).toMatch(/terminal stage Start/);
    expect(output.priorUnchanged).toBe(true);
    expect(output.linked).toBe(true);
    expect(output.retired).toBe(true);
    expect(output.states.filter((state) => state === "fulfilled")).toHaveLength(
      1,
    );
    expect(output.states.filter((state) => state === "rejected")).toHaveLength(
      1,
    );
    expect(output.received).toEqual(["first answer"]);
  });

  it("serializes human input against Cancel and preserves one command winner", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-input-cancel-");
    const binary = createFakeOpenCode("stage-delay");
    const providerRelease = join(binary, "..", "provider-release");

    const output = bunEval(
      `var runControl = runControl ?? await import("./src/daemon/run-control.ts");

      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const authority = await import("./src/daemon/authority.ts");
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
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "input versus cancel",
        concernIds: ["shell"],
      });
      sql.promoteIdeaToR1(database, created.id);
      const workItem = coord.getWorkItem(runtime, created.id);
      const context = await authority.resolveStageContext(runtime, workItem, "R1");
      const run = runStore.insertRun(runtime, {
        id: rt.newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "WAITING_FOR_INPUT",
        attempt: 1,
        baselineCommit: await repo.resolveHeadCommit(${JSON.stringify(repository)}),
        contextHash: context.contextHash,
        providerSessionId: null,
        terminalClassification: null,
        startedAt: rt.nowIsoDateTime(),
        endedAt: null,
      });
      runStore.appendRunEvent(runtime, run.id, {
        tag: "STAGE_STARTED",
        stage: "R1",
        mode: "INTERACTIVE",
        contextHash: context.contextHash,
      });
      const request = runStore.appendRunEvent(runtime, run.id, {
        tag: "HUMAN_INPUT_REQUESTED",
        category: "INFORMATION",
        question: "Answer before cancel",
      });
      const input = coord.submitRunInput(runtime, run.id, "accepted answer", request.id);
      const cancel = runControl.cancelRun(runtime, run.id);
      const settled = await Promise.allSettled([input, cancel]);
      fs.writeFileSync(${JSON.stringify(providerRelease)}, "release");
      await Promise.all(
        [...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)),
      );
      const beforeCleanup = coord.getRun(runtime, run.id);
      if (beforeCleanup.status === "RUNNING" || beforeCleanup.status === "WAITING_FOR_INPUT") {
        await runControl.cancelRun(runtime, run.id);
      }
      console.log(JSON.stringify({
        states: settled.map((entry) => entry.status),
        receivedCount: coord.listRunEvents(runtime, run.id)
          .filter((event) => event.event.tag === "HUMAN_INPUT_RECEIVED").length,
        beforeCleanupStatus: beforeCleanup.status,
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      states: string[];
      receivedCount: number;
      beforeCleanupStatus: string;
    };

    expect(output.states).toEqual(["fulfilled", "rejected"]);
    expect(output.receivedCount).toBe(1);
    expect(output.beforeCleanupStatus).toBe("RUNNING");
  });

  it("rejects Cancel while a current lifecycle proposal owns STAGE attention", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-proposal-cancel-");
    const output = bunEval(`var runControl = runControl ?? await import("./src/daemon/run-control.ts");

      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const coord = await import("./src/daemon/coordinator.ts");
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
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "proposal cancel",
        concernIds: ["shell"],
      });
      sql.promoteIdeaToR1(database, created.id);
      const run = runStore.insertRun(runtime, {
        id: rt.newRunId(),
        workItemId: created.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: 1,
        baselineCommit: await repo.resolveHeadCommit(${JSON.stringify(repository)}),
        contextHash: rt.sha256Text("proposal-cancel"),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: rt.nowIsoDateTime(),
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
        text: "Review this proposal",
        evidence: [],
      });
      const proposal = runStore.appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: "docs/r1.md",
        baseSha256: null,
        role: "R1",
        authorityLayer: "P1",
        unifiedDiff: "--- a/docs/r1.md\\n+++ b/docs/r1.md\\n@@ -1 +1 @@\\n-old\\n+new\\n",
        rationale: "Update research", supersedesProposalEventId: null,
      });
      let pendingError = "";
      try {
        await runControl.cancelRun(runtime, run.id);
      } catch (error) {
        pendingError = error instanceof Error ? error.message : String(error);
      }
      const beforeDisposition = coord.listRunEvents(runtime, run.id)
        .filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED").length;
      runStore.appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: proposal.id,
        disposition: "REJECTED",
        adoptedArtifactRefId: null,
      });
      const cancelled = await runControl.cancelRun(runtime, run.id);
      console.log(JSON.stringify({ pendingError, beforeDisposition, finalStatus: cancelled.status }));
      database.close();
    `) as {
      pendingError: string;
      beforeDisposition: number;
      finalStatus: string;
    };

    expect(output.pendingError).toContain("proposal owns attention");
    expect(output.beforeDisposition).toBe(0);
    expect(output.finalStatus).toBe("CANCELLED");
  });

  it("rejects Cancel when the Run is already terminal", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-cancel-terminal-");

    const output = bunEval(`var runControl = runControl ?? await import("./src/daemon/run-control.ts");

      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const coord = await import("./src/daemon/coordinator.ts");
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
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "terminal cancel",
        concernIds: ["shell"],
      });
      const run = runStore.insertRun(runtime, {
        id: rt.newRunId(),
        workItemId: created.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "COMPLETED",
        attempt: 1,
        baselineCommit: await repo.resolveHeadCommit(${JSON.stringify(repository)}),
        contextHash: rt.sha256Text("terminal-cancel"),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: rt.nowIsoDateTime(),
        endedAt: rt.nowIsoDateTime(),
      });
      let error = null;
      try {
        await runControl.cancelRun(runtime, run.id);
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
      }
      console.log(JSON.stringify({
        error,
        finalStatus: coord.getRun(runtime, run.id).status,
      }));
      database.close();
    `) as { error: string | null; finalStatus: string };

    expect(output.error).toMatch(/Run is not cancellable/);
    expect(output.finalStatus).toBe("COMPLETED");
  });

  it("makes Cancel win over a delayed provider finalization without lifecycle mutation", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-provider-cancel-");
    const binary = createFakeOpenCode("stage-complete-delay");
    const providerStarted = join(binary, "..", "provider-started");
    const providerRelease = join(binary, "..", "provider-release");

    const output = bunEval(
      `var runControl = runControl ?? await import("./src/daemon/run-control.ts");

      const fs = await import("node:fs");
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
        title: "provider finalization versus cancel",
        concernIds: ["shell"],
      });
      const run = await coord.startStageRun(runtime, created.id, "INTERACTIVE");
      for (
        let attempt = 0;
        attempt < 500 && !fs.existsSync(${JSON.stringify(providerStarted)});
        attempt += 1
      ) {
        await Bun.sleep(10);
      }
      const cancelled = await runControl.cancelRun(runtime, run.id);
      fs.writeFileSync(${JSON.stringify(providerRelease)}, "release");
      await Promise.all(
        [...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)),
      );
      const finalRun = coord.getRun(runtime, run.id);
      const finalWorkItem = coord.getWorkItem(runtime, created.id);
      const completions = coord.listRunEvents(runtime, run.id)
        .filter((event) => event.event.tag === "STAGE_COMPLETED").length;
      console.log(JSON.stringify({
        cancelled: cancelled.status,
        finalRun: finalRun.status,
        finalWorkItem: {
          stage: finalWorkItem.stage,
          status: finalWorkItem.status,
        },
        completions,
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      cancelled: string;
      finalRun: string;
      finalWorkItem: { stage: string; status: string };
      completions: number;
    };

    expect(output.cancelled).toBe("CANCELLED");
    expect(output.finalRun).toBe("CANCELLED");
    expect(output.finalWorkItem).toEqual({ stage: "R1", status: "ACTIVE" });
    expect(output.completions).toBe(0);
  });

  it("rejects lifecycle proposal decisions whose role does not match the owning Run", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-proposal-role-owner-");

    const output = bunEval(`
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const coord = await import("./src/daemon/coordinator.ts");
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
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "proposal role ownership",
        concernIds: ["shell"],
      });
      sql.promoteIdeaToR1(database, created.id);
      const workItem = coord.getWorkItem(runtime, created.id);
      const contextHash = rt.sha256Text("proposal-role-owner");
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
        baselineCommit: await repo.resolveHeadCommit(${JSON.stringify(repository)}),
        contextHash,
        providerSessionId: null,
        terminalClassification: null,
        startedAt: rt.nowIsoDateTime(),
        endedAt: null,
      });
      runStore.appendRunEvent(runtime, run.id, {
        tag: "STAGE_STARTED",
        stage: "R1",
        mode: "INTERACTIVE",
        contextHash,
      });
      runStore.appendRunEvent(runtime, run.id, {
        tag: "AGENT_MESSAGE_FINAL",
        text: "invalid proposal follows",
        evidence: [],
      });
      const proposal = runStore.appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath:
          "docs/order/work-items/" + workItem.id + "/requirements.md",
        baseSha256: null,
        role: "R2",
        authorityLayer: "P3",
        unifiedDiff: "--- /dev/null\\n+++ requirements.md\\n@@ -0,0 +1 @@\\n+invalid\\n",
        rationale: "must be rejected because the R1 Run cannot own R2 authority", supersedesProposalEventId: null,
      });

      let rejectError = null;
      try {
        coord.rejectArtifactProposal(runtime, proposal.id);
      } catch (caught) {
        rejectError = caught instanceof Error ? caught.message : String(caught);
      }
      let adoptError = null;
      try {
        await coord.adoptArtifactProposal(runtime, proposal.id);
      } catch (caught) {
        adoptError = caught instanceof Error ? caught.message : String(caught);
      }
      const events = coord.listRunEvents(runtime, run.id);
      console.log(JSON.stringify({
        rejectError,
        adoptError,
        dispositions: events.filter((event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
        ).length,
        adoptionRequests: events.filter((event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"
        ).length,
        stage: coord.getWorkItem(runtime, workItem.id).stage,
      }));
      database.close();
    `) as {
      rejectError: string | null;
      adoptError: string | null;
      dispositions: number;
      adoptionRequests: number;
      stage: string;
    };

    expect(output.rejectError).toMatch(
      /proposal role must equal owning Run stage/,
    );
    expect(output.adoptError).toMatch(
      /proposal role must equal owning Run stage/,
    );
    expect(output.dispositions).toBe(0);
    expect(output.adoptionRequests).toBe(0);
    expect(output.stage).toBe("R1");
  });

  it("serializes proposal adoption against free-form input", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-adopt-input-");

    const output = bunEval(`
      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const coord = await import("./src/daemon/coordinator.ts");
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
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "adopt versus input",
        concernIds: ["shell"],
      });
      sql.promoteIdeaToR1(database, created.id);
      const workItem = coord.getWorkItem(runtime, created.id);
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

      const contextHash = "sha256:" + "a".repeat(64);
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
        baselineCommit: await repo.resolveHeadCommit(${JSON.stringify(repository)}),
        contextHash,
        providerSessionId: null,
        terminalClassification: null,
        startedAt: rt.nowIsoDateTime(),
        endedAt: null,
      });
      runStore.appendRunEvent(runtime, run.id, {
        tag: "STAGE_STARTED",
        stage: "R1",
        mode: "INTERACTIVE",
        contextHash,
      });
      runStore.appendRunEvent(runtime, run.id, {
        tag: "AGENT_MESSAGE_FINAL",
        text: "proposal follows",
        evidence: [],
      });
      const proposal = runStore.appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: proposalPath,
        baseSha256: null,
        role: "R1",
        authorityLayer: null,
        unifiedDiff: diff,
        rationale: "adopt exactly once", supersedesProposalEventId: null,
      });

      const settled = await Promise.allSettled([
        coord.adoptArtifactProposal(runtime, proposal.id),
        coord.submitRunInput(runtime, run.id, "must not be accepted", null),
      ]);
      const events = coord.listRunEvents(runtime, run.id);
      console.log(JSON.stringify({
        states: settled.map((entry) => entry.status),
        adoptionRequests: events.filter((event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"
        ).length,
        dispositions: events.filter((event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
        ).map((event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
            ? event.event.disposition
            : null
        ),
        receivedCount: events.filter((event) =>
          event.event.tag === "HUMAN_INPUT_RECEIVED"
        ).length,
        content: fs.readFileSync(absoluteProposal, "utf8"),
      }));
      database.close();
    `) as {
      states: string[];
      adoptionRequests: number;
      dispositions: (string | null)[];
      receivedCount: number;
      content: string;
    };

    expect(output.states).toEqual(["fulfilled", "rejected"]);
    expect(output.adoptionRequests).toBe(1);
    expect(output.dispositions).toEqual(["ADOPTED"]);
    expect(output.receivedCount).toBe(0);
    expect(output.content).toBe("accepted\n");
  });

  it("serializes sign-off against an upstream source mutation", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signoff-source-race-");

    const output = bunEval(
      seedSignoffScript(
        repository,
        state,
        `var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

        const currentSource = await coord.getWorkItemSource(runtime, work);
        const proposedBody = currentSource.bodyMarkdown.replace(
          "## Current context\\\\n",
          "## Current context\\\\nThis source change must lose to sign-off.\\\\n",
        );
        const inspected = await approvalAuthority.computeSignoffPackage(runtime, work);
        const settled = await Promise.allSettled([
          approvalAuthority.signOffWorkItem(
            runtime,
            work,
            inspected.packageHash,
            "race operator",
          ),
          coord.saveSourceBody(runtime, work, {
            expectedSha256: currentSource.sha256,
            bodyMarkdown: proposedBody,
          }),
        ]);
        const finalWorkItem = coord.getWorkItem(runtime, work);
        const finalSource = await coord.getWorkItemSource(runtime, work);
        console.log(JSON.stringify({
          states: settled.map((entry) => entry.status),
          finalWorkItem: {
            stage: finalWorkItem.stage,
            status: finalWorkItem.status,
          },
          sourceUnchanged: finalSource.sha256 === currentSource.sha256,
        }));
        database.close();
        process.exit(0);
      `,
      ),
    ) as {
      states: string[];
      finalWorkItem: { stage: string; status: string };
      sourceUnchanged: boolean;
    };

    expect(output.states).toEqual(["fulfilled", "rejected"]);
    expect(output.finalWorkItem).toEqual({
      stage: "EXECUTION",
      status: "ACTIVE",
    });
    expect(output.sourceUnchanged).toBe(true);
  });

  it("serializes duplicate stale-authority reconciliation to one lifecycle return", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-authority-reconcile-race-");

    const output = bunEval(
      seedSignoffScript(
        repository,
        state,
        `
        const fs = await import("node:fs");
        fs.writeFileSync(
          repositoryRoot + "/docs/plan.md",
          "plan changed before authority reconciliation\\n",
        );
        const settled = await Promise.allSettled([
          coord.reconcileWorkItemAuthority(runtime, work, "PLAN"),
          coord.reconcileWorkItemAuthority(runtime, work, "PLAN"),
        ]);
        const finalWorkItem = coord.getWorkItem(runtime, work);
        console.log(JSON.stringify({
          states: settled.map((entry) => entry.status),
          finalWorkItem: {
            stage: finalWorkItem.stage,
            status: finalWorkItem.status,
            outcome: finalWorkItem.outcome,
          },
        }));
        database.close();
        process.exit(0);
      `,
      ),
    ) as {
      states: string[];
      finalWorkItem: {
        stage: string;
        status: string;
        outcome: string | null;
      };
    };

    expect(output.states).toEqual(["fulfilled", "rejected"]);
    expect(output.finalWorkItem).toEqual({
      stage: "PLAN",
      status: "ACTIVE",
      outcome: null,
    });
  });

  it("rejects pre-signoff Resume while a Run remains active", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-resume-active-run-");

    const output = bunEval(
      seedSignoffScript(
        repository,
        state,
        `
        sql.updateWorkItemLifecycle(database, work, {
          stage: "PLAN",
          status: "BLOCKED",
          outcome: null,
        });
        const active = runStore.insertRun(runtime, {
          id: rt.newRunId(),
          workItemId: work,
          executionTaskId: null,
          stage: "PLAN",
          mode: "INTERACTIVE",
          role: "STAGE",
          triggerEventId: null,
          status: "RUNNING",
          attempt: runStore.nextAttempt(runtime, work, "PLAN", null),
          baselineCommit: await repo.resolveHeadCommit(repositoryRoot),
          contextHash: rt.sha256Text("blocked-active-run"),
          providerSessionId: null,
          terminalClassification: null,
          startedAt: timestamp,
          endedAt: null,
        });
        let error = null;
        try {
          await coord.resumeWorkItem(runtime, work);
        } catch (caught) {
          error = caught instanceof Error ? caught.message : String(caught);
        }
        const finalWorkItem = coord.getWorkItem(runtime, work);
        const finalRun = coord.getRun(runtime, active.id);
        console.log(JSON.stringify({
          error,
          finalWorkItem: {
            stage: finalWorkItem.stage,
            status: finalWorkItem.status,
          },
          runStatus: finalRun.status,
        }));
        database.close();
        process.exit(0);
      `,
      ),
    ) as {
      error: string | null;
      finalWorkItem: { stage: string; status: string };
      runStatus: string;
    };

    expect(output.error).toMatch(/cannot resume while a Run is active/);
    expect(output.finalWorkItem).toEqual({
      stage: "PLAN",
      status: "BLOCKED",
    });
    expect(output.runStatus).toBe("RUNNING");
  });

  it("rejects Resume when approval currentness changes during admission", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-resume-currentness-race-");

    const output = bunEval(`
      ${seedSignoffScript(repository, state)}
      const fs = await import("node:fs");
      const task = (await coord.listExecutionTasks(runtime, work))[0];
      database.query(
        "UPDATE executionTasks SET state='BLOCKED' WHERE id=?1",
      ).run(task.id);
      sql.updateWorkItemLifecycle(database, work, {
        stage: "EXECUTION",
        status: "BLOCKED",
        outcome: null,
      });

      const resume = coord.resumeWorkItem(runtime, work, task.id);
      fs.writeFileSync(
        repositoryRoot + "/docs/plan.md",
        "plan changed during resume admission\\n",
      );
      let error = null;
      try {
        await resume;
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
      }
      const finalWorkItem = coord.getWorkItem(runtime, work);
      const finalTask = (await coord.listExecutionTasks(runtime, work))[0];
      console.log(JSON.stringify({
        error,
        finalWorkItem: {
          stage: finalWorkItem.stage,
          status: finalWorkItem.status,
        },
        taskState: finalTask.state,
      }));
      database.close();
    `) as {
      error: string | null;
      finalWorkItem: { stage: string; status: string };
      taskState: string;
    };

    expect(output.error).toMatch(/resume preconditions are not satisfied/);
    expect(output.finalWorkItem).toEqual({
      stage: "EXECUTION",
      status: "BLOCKED",
    });
    expect(output.taskState).toBe("BLOCKED");
  });

  it("keeps source inspection observational across external source drift", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-read-purity-");

    const output = bunEval(`
      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
      const sourceShell = await import("./src/shell/work-item-source.ts");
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
        title: "source read purity",
        concernIds: ["shell"],
      });
      const source = sourceShell.readWorkItemSource(
        created.repositoryRoot,
        created.sourcePath,
      );
      const changed = sourceShell.replaceWorkItemSourceFile(
        created.repositoryRoot,
        source.path,
        source.sha256,
        source.markdown.replace(
          "# source read purity",
          "# externally changed source read purity",
        ),
      );
      if (changed.tag !== "UPDATED") {
        throw new TypeError("external source fixture update failed");
      }
      const absolute = path.join(created.repositoryRoot, created.sourcePath);
      const bytesBefore = fs.readFileSync(absolute, "utf8");
      const projectionBefore = coord.getWorkItem(runtime, created.id);
      const inspected = await coord.getWorkItemSource(runtime, created.id);
      const projectionAfter = coord.getWorkItem(runtime, created.id);
      const bytesAfter = fs.readFileSync(absolute, "utf8");
      console.log(JSON.stringify({
        inspectedChanged: inspected.sha256 !== projectionBefore.sourceSha256,
        projectionUnchanged:
          JSON.stringify(projectionAfter) === JSON.stringify(projectionBefore),
        bytesUnchanged: bytesAfter === bytesBefore,
        canonicalTitle: projectionAfter.title,
      }));
      database.close();
    `) as {
      inspectedChanged: boolean;
      projectionUnchanged: boolean;
      bytesUnchanged: boolean;
      canonicalTitle: string;
    };

    expect(output.inspectedChanged).toBe(true);
    expect(output.projectionUnchanged).toBe(true);
    expect(output.bytesUnchanged).toBe(true);
    expect(output.canonicalTitle).toBe("source read purity");
  });

  it("keeps lifecycle-artifact inspection from materializing changed repository bytes", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-artifact-read-purity-");

    const output = bunEval(`
      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const authority = await import("./src/daemon/authority.ts");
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
        title: "artifact read purity",
        concernIds: ["shell"],
      });
      sql.promoteIdeaToR1(database, created.id);
      const workItem = coord.getWorkItem(runtime, created.id);
      const canonical = await authority.currentFileArtifact(
        runtime,
        workItem,
        "docs/r1.md",
        "R1",
        "P1",
      );
      fs.writeFileSync(
        ${JSON.stringify(repository)} + "/docs/r1.md",
        "externally changed r1\\n",
      );
      const bytesBefore = fs.readFileSync(
        ${JSON.stringify(repository)} + "/docs/r1.md",
        "utf8",
      );
      const projectionBefore = coord.getWorkItem(runtime, created.id);
      const artifactCountBefore = coord.listArtifacts(runtime, created.id).length;
      const current = await coord.listCurrentLifecycleArtifacts(runtime, created.id);
      const projectionAfter = coord.getWorkItem(runtime, created.id);
      const artifactCountAfter = coord.listArtifacts(runtime, created.id).length;
      const bytesAfter = fs.readFileSync(
        ${JSON.stringify(repository)} + "/docs/r1.md",
        "utf8",
      );
      console.log(JSON.stringify({
        staleArtifactExcluded: !current.some((artifact) => artifact.id === canonical.id),
        projectionUnchanged:
          JSON.stringify(projectionAfter) === JSON.stringify(projectionBefore),
        artifactCountUnchanged: artifactCountAfter === artifactCountBefore,
        bytesUnchanged: bytesAfter === bytesBefore,
      }));
      database.close();
    `) as {
      staleArtifactExcluded: boolean;
      projectionUnchanged: boolean;
      artifactCountUnchanged: boolean;
      bytesUnchanged: boolean;
    };

    expect(output).toEqual({
      staleArtifactExcluded: true,
      projectionUnchanged: true,
      artifactCountUnchanged: true,
      bytesUnchanged: true,
    });
  });
});
