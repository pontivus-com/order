import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

import {
  createRepository,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";

registerDaemonCleanup();

describe("productive invocation failure origin", () => {
  it("persists local admission failure without fabricating PROVIDER_FAILED", () => {
    const state = tempDir("order-daemon-local-admission-");
    const repository = createRepository();

    const output = JSON.parse(execFileSync("bun", ["-e", `var runFailure = runFailure ?? await import("./src/daemon/run-failure.ts");

      const sql = await import("./src/shell/sqlite.ts");
      const repo = await import("./src/shell/repository.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runStore = await import("./src/daemon/run.ts");
      const shellRuntime = await import("./src/shell/runtime.ts");
      const config = await import("./src/shell/config.ts");
      const fixtures = await import("./tests/daemon-fixtures.ts");

      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const repositoryRoot = ${JSON.stringify(repository)};
      fixtures.ensureFixtureProjectSettings(${JSON.stringify(state)}, repositoryRoot);
      const runtime = rt.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        config.buildOrderConfig([repositoryRoot], [{
          projectId: "fixture",
          repositoryRoot,
          referenceRoots: [],
        }]),
      );
      const workItem = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "Local admission failure origin",
        concernIds: ["shell"],
      });
      const run = runStore.insertRun(runtime, {
        id: shellRuntime.newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: 1,
        baselineCommit: await repo.resolveHeadCommit(repositoryRoot),
        contextHash: "sha256:" + "a".repeat(64),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: "2026-11-14T00:00:00.000Z",
        endedAt: null,
      });
      const failed = runFailure.failRunForProductiveInvocation(
        runtime,
        run.id,
        "PRECONDITION_FAILED",
        new TypeError("instruction closure mismatch"),
      );
      const events = runStore.listRunEvents(runtime, run.id).map((event) => event.event);
      console.log(JSON.stringify({
        status: failed.status,
        terminalClassification: failed.terminalClassification,
        productive: events.find((event) => event.tag === "PRODUCTIVE_INVOCATION_FAILED") ?? null,
        provider: events.find((event) => event.tag === "PROVIDER_FAILED") ?? null,
      }));
      database.close();
    `], {
      cwd: process.cwd(),
      encoding: "utf8",
      stdio: "pipe",
    })) as {
      status: string;
      terminalClassification: string | null;
      productive: {
        tag: string;
        classification: string;
        detail: string;
        evidence: unknown[];
      } | null;
      provider: unknown | null;
    };

    expect(output.status).toBe("FAILED");
    expect(output.terminalClassification).toBe("PRECONDITION_FAILED");
    expect(output.productive).toEqual({
      tag: "PRODUCTIVE_INVOCATION_FAILED",
      classification: "PRECONDITION_FAILED",
      detail: "instruction closure mismatch",
      evidence: [],
    });
    expect(output.provider).toBeNull();
  });

  it("U2-P10-PROVIDER-FAILURE-SETTLEMENT", () => {
    const state = tempDir("order-daemon-provider-failure-settlement-");
    const repository = createRepository();

    const output = JSON.parse(execFileSync("bun", ["-e", `var runEvidence = runEvidence ?? await import("./src/daemon/run-evidence.ts");
var runFailure = runFailure ?? await import("./src/daemon/run-failure.ts");

      const sql = await import("./src/shell/sqlite.ts");
      const repo = await import("./src/shell/repository.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runStore = await import("./src/daemon/run.ts");
      const shellRuntime = await import("./src/shell/runtime.ts");
      const config = await import("./src/shell/config.ts");
      const fixtures = await import("./tests/daemon-fixtures.ts");

      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const repositoryRoot = ${JSON.stringify(repository)};
      fixtures.ensureFixtureProjectSettings(${JSON.stringify(state)}, repositoryRoot);
      const runtime = rt.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        config.buildOrderConfig([repositoryRoot], [{
          projectId: "fixture",
          repositoryRoot,
          referenceRoots: [],
        }]),
      );
      const workItem = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "Provider failure settlement",
        concernIds: ["shell"],
      });
      const run = runStore.insertRun(runtime, {
        id: shellRuntime.newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: 1,
        baselineCommit: await repo.resolveHeadCommit(repositoryRoot),
        contextHash: "sha256:" + "c".repeat(64),
        providerSessionId: "ses_current",
        terminalClassification: null,
        startedAt: "2026-11-18T00:00:00.000Z",
        endedAt: null,
      });
      const diagnostic = (promptId, message) => runEvidence.recordProviderDiagnostics(
        runtime,
        run.id,
        {
          providerId: "opencode",
          modelId: "glm-5.3-flash-free",
          providerSessionId: "ses_current",
          promptId,
          startedAt: "2026-11-18T00:00:00.000Z",
          endedAt: "2026-11-18T00:00:01.000Z",
          outcome: "FAILED",
          formatRepairAttempted: false,
          formatRepairSucceeded: null,
          failurePhase: "PROVIDER",
          exceptionMessage: message,
        },
        null,
      );
      const priorEvidence = diagnostic("msg_prior", "previous turn");
      const currentEvidence = diagnostic(
        "msg_current",
        "provider.free-limit [code=provider.free-limit, status=429, quota=0/10, retryAfter=60]",
      );
      const failed = runFailure.failRunForProvider(
        runtime,
        run.id,
        new TypeError(
          "provider.free-limit [code=provider.free-limit, status=429, quota=0/10, retryAfter=60]",
        ),
      );
      const settledAgain = runFailure.failRunForProvider(
        runtime,
        run.id,
        new Error("foreign second settlement must not be appended"),
      );

      const second = runStore.insertRun(runtime, {
        id: shellRuntime.newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: 2,
        baselineCommit: await repo.resolveHeadCommit(repositoryRoot),
        contextHash: "sha256:" + "d".repeat(64),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: "2026-11-18T00:00:02.000Z",
        endedAt: null,
      });
      const unknown = runFailure.failRunForProvider(runtime, second.id, new Error(""));
      const events = runStore.listRunEvents(runtime, run.id).map((event) => event.event);
      console.log(JSON.stringify({
        failed: {
          status: failed.status,
          terminalClassification: failed.terminalClassification,
          detail: events.find((event) => event.tag === "PROVIDER_FAILED")?.detail ?? null,
          evidence: events.find((event) => event.tag === "PROVIDER_FAILED")?.evidence ?? null,
          providerFailures: events.filter((event) => event.tag === "PROVIDER_FAILED").length,
          diagnostics: events.filter((event) => event.tag === "PROVIDER_DIAGNOSTICS_RECORDED").length,
          eventCount: events.length,
        },
        settledAgain: {
          status: settledAgain.status,
          terminalClassification: settledAgain.terminalClassification,
        },
        expected: { priorEvidence, currentEvidence },
        unknown: {
          status: unknown.status,
          terminalClassification: unknown.terminalClassification,
          detail: runStore.listRunEvents(runtime, second.id)
            .find((event) => event.event.tag === "PROVIDER_FAILED")?.event.detail ?? null,
        },
      }));
      database.close();
    `], {
      cwd: process.cwd(),
      encoding: "utf8",
      stdio: "pipe",
    })) as {
      failed: {
        status: string;
        terminalClassification: string | null;
        detail: string | null;
        evidence: unknown[] | null;
        providerFailures: number;
        diagnostics: number;
        eventCount: number;
      };
      settledAgain: { status: string; terminalClassification: string | null };
      expected: { priorEvidence: unknown[]; currentEvidence: unknown[] };
      unknown: {
        status: string;
        terminalClassification: string | null;
        detail: string | null;
      };
    };

    expect(output.failed.status).toBe("FAILED");
    expect(output.failed.terminalClassification).toBe("PROVIDER_FAILURE");
    expect(output.failed.detail).toBe(
      "provider.free-limit [code=provider.free-limit, status=429, quota=0/10, retryAfter=60]",
    );
    expect(output.failed.evidence).toEqual(output.expected.currentEvidence);
    expect(output.failed.evidence).not.toEqual(output.expected.priorEvidence);
    expect(output.failed.providerFailures).toBe(1);
    expect(output.failed.diagnostics).toBe(2);
    expect(output.failed.eventCount).toBe(3);
    expect(output.settledAgain).toEqual({
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
    });
    expect(output.unknown).toEqual({
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
      detail: "provider invocation failed",
    });
  });
});

describe("bounded agent activity persistence", () => {
  it("caps, coalesces, and schema-validates persisted activity", () => {
    const state = tempDir("order-daemon-agent-activity-");
    const repository = createRepository();

    const output = JSON.parse(execFileSync("bun", ["-e", `var runEvidence = runEvidence ?? await import("./src/daemon/run-evidence.ts");

      const sql = await import("./src/shell/sqlite.ts");
      const repo = await import("./src/shell/repository.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runStore = await import("./src/daemon/run.ts");
      const shellRuntime = await import("./src/shell/runtime.ts");
      const config = await import("./src/shell/config.ts");
      const fixtures = await import("./tests/daemon-fixtures.ts");

      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const repositoryRoot = ${JSON.stringify(repository)};
      fixtures.ensureFixtureProjectSettings(${JSON.stringify(state)}, repositoryRoot);
      const runtime = rt.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        config.buildOrderConfig([repositoryRoot], [{
          projectId: "fixture",
          repositoryRoot,
          referenceRoots: [],
        }]),
      );
      const workItem = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "bounded activity",
        concernIds: ["shell"],
      });
      sql.promoteIdeaToR1(database, workItem.id);
      const run = runStore.insertRun(runtime, {
        id: shellRuntime.newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: 1,
        baselineCommit: await repo.resolveHeadCommit(repositoryRoot),
        contextHash: "sha256:" + "b".repeat(64),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: "2026-11-17T00:00:00.000Z",
        endedAt: null,
      });

      const record = runEvidence.createAgentActivityRecorder(runtime, run.id);
      let unsafeResourceRejected = false;
      try {
        record({
          tag: "AGENT_ACTIVITY_RECORDED",
          category: "READING",
          summary: "Unsafe resource",
          resource: "../secret.txt",
        });
      } catch {
        unsafeResourceRejected = true;
      }
      record({
        tag: "AGENT_ACTIVITY_RECORDED",
        category: "READING",
        summary: "Reading repository material",
        resource: "docs/r1.md",
      });
      record({
        tag: "AGENT_ACTIVITY_RECORDED",
        category: "READING",
        summary: "Reading repository material",
        resource: "docs/r1.md",
      });
      for (let index = 0; index < 40; index += 1) {
        record({
          tag: "AGENT_ACTIVITY_RECORDED",
          category: index % 2 === 0 ? "SEARCHING" : "RUNNING_CHECKS",
          summary: "Bounded activity " + index,
          resource: index % 2 === 0 ? "src/core/lifecycle.ts" : null,
        });
      }
      const activities = runStore.listRunEvents(runtime, run.id)
        .filter((event) => event.event.tag === "AGENT_ACTIVITY_RECORDED")
        .map((event) => event.event);
      console.log(JSON.stringify({
        count: activities.length,
        duplicateCount: activities.filter((event) =>
          event.tag === "AGENT_ACTIVITY_RECORDED" &&
          event.summary === "Reading repository material"
        ).length,
        unsafeResourceRejected,
      }));
      database.close();
    `], {
      cwd: process.cwd(),
      encoding: "utf8",
      stdio: "pipe",
    })) as {
      count: number;
      duplicateCount: number;
      unsafeResourceRejected: boolean;
    };

    expect(output.count).toBe(32);
    expect(output.duplicateCount).toBe(1);
    expect(output.unsafeResourceRejected).toBe(true);
  });
});

describe("candidate changed-path instruction immutability", () => {
  it("rejects AGENTS.md through the production validator under the Bun runtime", () => {
    const script = `
      import { ExecutionTaskSchema } from "./src/core/contracts.ts";
      import { forecastVariancePaths, validateChangedPaths } from "./src/daemon/validation.ts";

      const task = ExecutionTaskSchema.parse({
        id: "task_11111111-1111-4111-8111-111111111111",
        approvalId: "approval_22222222-2222-4222-8222-222222222222",
        planTaskId: "T1",
        objective: "fixture",
        dependsOn: [],
        scope: ["**"],
        exclusions: [],
        acceptanceRefs: [],
        changeSurface: ["src/target.ts"],
        gateIds: ["test"],
        authorityRefs: [],
        concernIds: ["shell"],
        state: "RUNNING",
      });

      for (const path of ["AGENTS.md", "nested/AGENTS.md"]) {
        const result = validateChangedPaths(task, [path]);
        if (result === null || !result.includes("immutable repository instruction")) process.exit(1);
      }
      if (validateChangedPaths(task, ["src/target.ts"]) !== null) process.exit(2);
      if (validateChangedPaths(task, ["src/unforecast.ts"]) !== null) process.exit(3);
      if (JSON.stringify(forecastVariancePaths(task, ["src/target.ts", "src/unforecast.ts"])) !== JSON.stringify(["src/unforecast.ts"])) process.exit(4);

      const bounded = ExecutionTaskSchema.parse({
        ...task,
        scope: ["src/**"],
        exclusions: ["src/excluded.ts"],
      });
      if (!validateChangedPaths(bounded, ["docs/outside.md"])?.includes("outside signed scope")) process.exit(5);
      if (!validateChangedPaths(bounded, ["src/excluded.ts"])?.includes("excluded path")) process.exit(6);
      if (!validateChangedPaths(bounded, ["src/target.ts"], ["src/target.ts"])?.includes("signed authority/governance/verification")) process.exit(7);
    `;

    expect(() =>
      execFileSync("bun", ["-e", script], {
        cwd: process.cwd(),
        encoding: "utf8",
        stdio: "pipe",
      })
    ).not.toThrow();
  });
});
