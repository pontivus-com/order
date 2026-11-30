import {
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  bunEval,
  createFakeOpenCode,
  createRepository,
  currentV2R3Template,
  currentV2StageFixture,
  fixturePlan,
  providerEnvironment,
  runGit,
  seedSignoffScript,
  tempDir,
  vacuousCurrentV2Plan,
  registerDaemonCleanup,
} from "./daemon-support.ts";

registerDaemonCleanup();

describe("daemon control plane", () => {
  it.each(["bare", "reversed", "wrong-context", "duplicate", "return"] as const)(
    "does not admit sign-off from defective R3 completion evidence: %s", fault => {
      const repository = createRepository();
      const state = tempDir("order-daemon-exact-r3-");
      const output = bunEval(seedSignoffScript(repository, state, `
        const r3 = outputs.R3;
        const context = await authority.resolveStageContextState(runtime, seedWorkItem, "R3", true, r3);
        const run = runStore.insertRun(runtime, {
          id: rt.newRunId(), workItemId: work, executionTaskId: null,
          stage: "R3", role: "STAGE", mode: "INTERACTIVE", triggerEventId: null,
          status: "COMPLETED", attempt: runStore.nextAttempt(runtime, work, "R3", null),
          baselineCommit: baseline, contextHash: context.context.contextHash,
          providerSessionId: null, terminalClassification: null, startedAt: timestamp, endedAt: timestamp,
        });
        const fault = ${JSON.stringify(fault)};
        const completion = () => runStore.appendRunEvent(runtime, run.id, {
          tag: "STAGE_COMPLETED", completion: { stage: "R3", outcome: fault === "return" ? "RETURN_TO_PLAN" : "READY_FOR_SIGNOFF" },
          artifactRefIds: [r3.id],
        });
        if (fault !== "bare" && fault !== "reversed") completion();
        runStore.appendRunEvent(runtime, run.id, {
          tag: "CONFORMANCE_PASSED", stage: "R3", outputArtifactRefIds: [r3.id],
          contextHash: fault === "wrong-context" ? rt.sha256Text("wrong context") : run.contextHash, evidence: [],
        });
        if (fault === "reversed" || fault === "duplicate") completion();
        let error = null;
        try { await coord.computeSignoffPackage(runtime, work); } catch (failure) { error = String(failure); }
        console.log(JSON.stringify({ error, stage: coord.getWorkItem(runtime, work).stage,
          history: coord.observeApprovalHistory(runtime, work).length }));
        database.close();
        process.exit(0);
      `)) as { error: string | null; stage: string; history: number };
      expect(output.error).toMatch(/conformance is missing or stale|no conformed R3 root/);
      expect(output.stage).toBe("AWAITING_SIGNOFF");
      expect(output.history).toBe(0);
    }, 180_000);

  it("rejects sign-off when a signed task omits a concern-required gate", () => {
    const repository = createRepository();
    writeFileSync(
      join(repository, "docs", "plan.md"),
      fixturePlan.replace('"gateIds":["test"]', '"gateIds":[]'),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const state = tempDir("order-daemon-missing-concern-gate-");
    const output = bunEval(`
      try {
        ${seedSignoffScript(repository, state)}
        console.log(JSON.stringify({ error: null }));
      } catch (error) {
        console.log(JSON.stringify({
          error: error instanceof Error ? error.message : String(error),
        }));
      }
    `) as { error: string | null };

    expect(output.error).toBe("signed task omits concern-required gate: test");
  }, 180_000);

  it("rejects WorkItems whose project is not one of the exact configured targets", () => {
    const repository = createRepository();
    const allowed = createRepository("allowed");
    const state = tempDir("order-daemon-root-policy-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = bunEval(`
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
          repositoryRoots: [${JSON.stringify(allowed)}],
          referenceRoots: [],
        },
      );
      let rejected = false;
      try {
        await coord.createWorkItem(runtime, {
          projectId: "fixture",
          schemaId: "change-v1",
          title: "outside",
          concernIds: ["shell"],
        });
      } catch {
        rejected = true;
      }
      console.log(JSON.stringify({ rejected, count: coord.listWorkItems(runtime).length }));
      database.close();
    `) as { rejected: boolean; count: number };

    expect(output).toEqual({ rejected: true, count: 0 });
    expect(repository).not.toBe(allowed);
  });

  it("applies current-v2 task admission in the daemon task-validation owner without changing v1", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-v2-task-admission-");
    const output = bunEval(`
      const authority = await import("./src/daemon/authority.ts");
      const project = await import("./src/shell/project.ts");
      const repositoryRoot = ${JSON.stringify(repository)};
      const manifest = await project.loadValidatedProjectManifest(repositoryRoot);
      const planBytes = new TextEncoder().encode(
        "# plan\\n\\n\`\`\`order-tasks\\n{\\\"version\\\":1,\\\"tasks\\\":[]}\\n\`\`\`\\n",
      );
      const workItem = { repositoryRoot, schemaId: "change-v2" };
      let v2Error = null;
      try {
        await authority.validateTaskDefinitions(workItem, manifest, [], planBytes);
      } catch (error) {
        v2Error = error instanceof Error ? error.message : String(error);
      }
      let v1Error = null;
      try {
        await authority.validateTaskDefinitions(
          { repositoryRoot, schemaId: "change-v1" },
          manifest,
          [],
          planBytes,
        );
      } catch (error) {
        v1Error = error instanceof Error ? error.message : String(error);
      }
      console.log(JSON.stringify({ v2Error, v1Error }));
    `) as { v2Error: string | null; v1Error: string | null };

    expect(output.v2Error).toMatch(/at least one signed task/);
    expect(output.v1Error).toBeNull();
  }, 180_000);

  it("normalizes approval identity before daemon persistence", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-approval-identity-");
    const output = bunEval(
      seedSignoffScript(repository, state, "", "  Human Operator  ") +
        `
          console.log(JSON.stringify({ approvedBy: approval.approvedBy }));
          database.close();
        `,
    ) as { approvedBy: string };

    expect(output.approvedBy).toBe("Human Operator");
  }, 180_000);

  it("rejects whitespace-only approval identity at daemon ingress before persistence", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-approval-identity-blank-");
    const output = bunEval(`
      let error = null;
      try {
        ${seedSignoffScript(repository, state, "", "   ")}
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause);
      }
      console.log(JSON.stringify({ error }));
    `) as { error: string | null };

    expect(output.error).toMatch(/approvedBy must be non-empty/);
  }, 180_000);

  it("rejects a vacuous current-v2 task block at sign-off package ingress", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-v2-signoff-task-admission-");
    const output = bunEval(`
      let error = null;
      try {
        ${seedSignoffScript(
          repository,
          state,
          "",
          "human",
          "change-v2",
          vacuousCurrentV2Plan,
        )}
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause);
      }
      console.log(JSON.stringify({ error }));
    `) as { error: string | null };

    expect(output.error).toMatch(/at least one signed task/);
  }, 180_000);

  it("blocks current-v2 PLAN completion when the signed task block is vacuous", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-plan-v2-task-validation-");
    const binary = createFakeOpenCode("stage-plan-complete");

    const output = bunEval(`
      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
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
        schemaId: "change-v2",
        title: "PLAN v2 task validation",
        concernIds: ["shell"],
      });
      sql.updateWorkItemLifecycle(database, created.id, {
        stage: "PLAN",
        status: "ACTIVE",
        outcome: null,
      });
      const workItem = coord.getWorkItem(runtime, created.id);
      const root = "docs/order/work-items/" + workItem.id;
      const files = {
        R1: root + "/research.md",
        R2: root + "/requirements.md",
        DESIGN: root + "/solution-design.md",
        PLAN: root + "/implementation-plan.md",
      };
      fs.mkdirSync(path.join(repositoryRoot, root), { recursive: true });
      fs.writeFileSync(path.join(repositoryRoot, files.R1), ${JSON.stringify(currentV2StageFixture("R1"))});
      fs.writeFileSync(path.join(repositoryRoot, files.R2), ${JSON.stringify(currentV2StageFixture("R2"))});
      fs.writeFileSync(path.join(repositoryRoot, files.DESIGN), ${JSON.stringify(currentV2StageFixture("DESIGN"))});
      fs.writeFileSync(
        path.join(repositoryRoot, files.PLAN),
        ${JSON.stringify(vacuousCurrentV2Plan)},
      );

      const outputs = {
        R1: await authority.currentFileArtifact(runtime, workItem, files.R1, "R1", "P1"),
        R2: await authority.currentFileArtifact(runtime, workItem, files.R2, "R2", "P3"),
        DESIGN: await authority.currentFileArtifact(runtime, workItem, files.DESIGN, "DESIGN", "P6"),
        PLAN: await authority.currentFileArtifact(runtime, workItem, files.PLAN, "PLAN", "P7"),
      };
      const repo = await import("./src/shell/repository.ts");
      const baseline = await repo.resolveHeadCommit(repositoryRoot);
      const conform = async (stage, artifact) => {
        const state = await authority.resolveStageContextState(runtime, workItem, stage, true, artifact);
        if (state.staleStage !== null) throw new TypeError("fixture upstream context is stale: " + state.staleStage);
        const context = state.context;
        const row = runStore.insertRun(runtime, {
          id: rt.newRunId(),
          workItemId: workItem.id,
          executionTaskId: null,
          stage,
          mode: "INTERACTIVE",
          role: "STAGE",
          triggerEventId: null,
          status: "COMPLETED",
          attempt: runStore.nextAttempt(runtime, workItem.id, stage, null),
          baselineCommit: baseline,
          contextHash: context.contextHash,
          providerSessionId: null,
          terminalClassification: null,
          startedAt: rt.nowIsoDateTime(),
          endedAt: rt.nowIsoDateTime(),
        });
        sql.withTransaction(database, () => {
          for (const dependency of context.artifacts) {
            if (dependency.id !== artifact.id) {
              sql.storeArtifactDependency(database, artifact.id, dependency.id);
            }
          }
          runStore.appendRunEvent(runtime, row.id, {
            tag: "STAGE_COMPLETED",
            completion: { stage, outcome: stage === "R1" ? "CONFIRMED" : stage === "R3" ? "READY_FOR_SIGNOFF" : "ACCEPTED" },
            artifactRefIds: [artifact.id],
          });
          runStore.appendRunEvent(runtime, row.id, {
            tag: "CONFORMANCE_PASSED",
            stage,
            outputArtifactRefIds: [artifact.id],
            contextHash: context.contextHash,
            evidence: [],
          });
        });
      };
      await conform("R1", outputs.R1);
      await conform("R2", outputs.R2);
      await conform("DESIGN", outputs.DESIGN);

      fs.writeFileSync(
        path.join(path.dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN), "binding-id"),
        outputs.PLAN.id,
      );
      const run = await coord.startStageRun(runtime, workItem.id, "INTERACTIVE");
      await Promise.all(
        [...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)),
      );
      const settled = coord.getRun(runtime, run.id);
      const after = coord.getWorkItem(runtime, workItem.id);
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
    `, providerEnvironment(binary, state), 180_000) as {
      runStatus: string;
      stage: string;
      failures: string[];
    };

    expect(output.runStatus).toBe("BLOCKED");
    expect(output.stage).toBe("PLAN");
    expect(output.failures.some((failure) =>
      /at least one signed task/.test(failure)
    )).toBe(true);
  }, 180_000);

  it("blocks R3 READY_FOR_SIGNOFF when signed task definitions are mechanically invalid", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-r3-task-validation-");
    const binary = createFakeOpenCode("stage-r3-ready");

    const output = bunEval(`
      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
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
        schemaId: "change-v2",
        title: "R3 task validation",
        concernIds: ["shell"],
      });
      sql.updateWorkItemLifecycle(database, created.id, {
        stage: "R3",
        status: "ACTIVE",
        outcome: null,
      });
      const workItem = coord.getWorkItem(runtime, created.id);
      const root = "docs/order/work-items/" + workItem.id;
      const files = {
        R1: root + "/research.md",
        R2: root + "/requirements.md",
        DESIGN: root + "/solution-design.md",
        PLAN: root + "/implementation-plan.md",
        R3: root + "/readiness-review.md",
      };
      fs.mkdirSync(path.join(repositoryRoot, root), { recursive: true });
      fs.writeFileSync(path.join(repositoryRoot, files.R1), ${JSON.stringify(currentV2StageFixture("R1"))});
      fs.writeFileSync(path.join(repositoryRoot, files.R2), ${JSON.stringify(currentV2StageFixture("R2"))});
      fs.writeFileSync(path.join(repositoryRoot, files.DESIGN), ${JSON.stringify(currentV2StageFixture("DESIGN"))});
      fs.writeFileSync(
        path.join(repositoryRoot, files.PLAN),
        ${JSON.stringify(vacuousCurrentV2Plan)},
      );
      fs.writeFileSync(
        path.join(repositoryRoot, files.R3),
        ${JSON.stringify(currentV2R3Template)},
      );

      const outputs = {
        R1: await authority.currentFileArtifact(runtime, workItem, files.R1, "R1", "P1"),
        R2: await authority.currentFileArtifact(runtime, workItem, files.R2, "R2", "P3"),
        DESIGN: await authority.currentFileArtifact(runtime, workItem, files.DESIGN, "DESIGN", "P6"),
        PLAN: await authority.currentFileArtifact(runtime, workItem, files.PLAN, "PLAN", "P7"),
        R3: await authority.currentFileArtifact(runtime, workItem, files.R3, "R3", "P7"),
      };
      const repo = await import("./src/shell/repository.ts");
      const baseline = await repo.resolveHeadCommit(repositoryRoot);
      const conform = async (stage, artifact) => {
        const state = await authority.resolveStageContextState(runtime, workItem, stage, true, artifact);
        if (state.staleStage !== null) throw new TypeError("fixture upstream context is stale: " + state.staleStage);
        const context = state.context;
        const row = runStore.insertRun(runtime, {
          id: rt.newRunId(),
          workItemId: workItem.id,
          executionTaskId: null,
          stage,
          mode: "INTERACTIVE",
          role: "STAGE",
          triggerEventId: null,
          status: "COMPLETED",
          attempt: runStore.nextAttempt(runtime, workItem.id, stage, null),
          baselineCommit: baseline,
          contextHash: context.contextHash,
          providerSessionId: null,
          terminalClassification: null,
          startedAt: rt.nowIsoDateTime(),
          endedAt: rt.nowIsoDateTime(),
        });
        sql.withTransaction(database, () => {
          for (const dependency of context.artifacts) {
            if (dependency.id !== artifact.id) {
              sql.storeArtifactDependency(database, artifact.id, dependency.id);
            }
          }
          runStore.appendRunEvent(runtime, row.id, {
            tag: "STAGE_COMPLETED",
            completion: { stage, outcome: stage === "R1" ? "CONFIRMED" : stage === "R3" ? "READY_FOR_SIGNOFF" : "ACCEPTED" },
            artifactRefIds: [artifact.id],
          });
          runStore.appendRunEvent(runtime, row.id, {
            tag: "CONFORMANCE_PASSED",
            stage,
            outputArtifactRefIds: [artifact.id],
            contextHash: context.contextHash,
            evidence: [],
          });
        });
      };
      await conform("R1", outputs.R1);
      await conform("R2", outputs.R2);
      await conform("DESIGN", outputs.DESIGN);
      await conform("PLAN", outputs.PLAN);

      fs.writeFileSync(
        path.join(path.dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN), "binding-id"),
        outputs.R3.id,
      );
      const run = await coord.startStageRun(runtime, workItem.id, "INTERACTIVE");
      await Promise.all(
        [...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)),
      );
      const settled = coord.getRun(runtime, run.id);
      const after = coord.getWorkItem(runtime, workItem.id);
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
    `, providerEnvironment(binary, state), 180_000) as {
      runStatus: string;
      stage: string;
      failures: string[];
    };

    expect(output.runStatus).toBe("BLOCKED");
    expect(output.stage).toBe("R3");
    expect(output.failures.some((failure) =>
      /at least one signed task/.test(failure)
    )).toBe(true);
  }, 180_000);
});
