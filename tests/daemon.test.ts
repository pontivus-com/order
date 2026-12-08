import { rmSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { orderVersion } from "../src/version.ts";

import {
  bunEval,
  createFakeOpenCode,
  createRepository,
  ensureFixtureDist,
  providerEnvironment,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";

registerDaemonCleanup();

describe("daemon control plane", () => {
  it("boots with valid incomplete v4 configuration and with a drifted configured repository", () => {
    ensureFixtureDist();
    const binary = createFakeOpenCode();

    const emptyState = tempDir("order-daemon-empty-v4-");
    const empty = bunEval(`
      const cfg = await import("./src/shell/config.ts");
      const srv = await import("./src/daemon/server.ts");
      cfg.writeOrderConfig(${JSON.stringify(emptyState)}, cfg.buildOrderConfig(null, [], []));
      const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("x") });
      const port = probe.port;
      probe.stop(true);
      const daemon = await srv.startOrderDaemon({
        ...process.env,
        PONTIVUS_ORDER_STATE_ROOT: ${JSON.stringify(emptyState)},
        PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)},
        PONTIVUS_ORDER_BIND: "127.0.0.1:" + port,
      });
      try {
        const readiness = await (await import("./src/daemon/settings.ts")).installationReadiness(
          (await import("./src/daemon/settings.ts")).createCoordinatorRuntimeOwner(daemon.coordinator),
        );
        console.log(JSON.stringify({
          config: daemon.coordinator.config,
          schedulerStopped: daemon.coordinator.schedulerStopped,
          readiness,
        }));
      } finally {
        await daemon.stop();
      }
    `, providerEnvironment(binary, emptyState)) as {
      config: { version: number; model: unknown; repositoryRoots: string[] };
      schedulerStopped: boolean;
      readiness: { ready: boolean; blockers: string[] };
    };
    expect(empty.config).toMatchObject({ version: 4, model: null, repositoryRoots: [] });
    expect(empty.schedulerStopped).toBe(false);
    expect(empty.readiness.ready).toBe(false);
    expect(empty.readiness.blockers).toContain("REPOSITORY_REQUIRED");
    expect(empty.readiness.blockers).toContain("MODEL_INVALID");

    const repository = createRepository("drifted");
    const driftState = tempDir("order-daemon-drift-v4-");
    const driftConfig = bunEval(`
      const cfg = await import("./src/shell/config.ts");
      cfg.writeOrderConfig(
        ${JSON.stringify(driftState)},
        cfg.buildOrderConfig(
          { providerID: "opencode", id: "glm-5.3-flash-free" },
          [${JSON.stringify(repository)}],
          [],
        ),
      );
      console.log(JSON.stringify(cfg.readOrderConfig(${JSON.stringify(driftState)})));
    `) as { version: number };
    expect(driftConfig.version).toBe(4);
    rmSync(repository, { recursive: true, force: true });

    const drift = bunEval(`var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const srv = await import("./src/daemon/server.ts");
      const settings = await import("./src/daemon/settings.ts");
      const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("x") });
      const port = probe.port;
      probe.stop(true);
      const daemon = await srv.startOrderDaemon({
        ...process.env,
        PONTIVUS_ORDER_STATE_ROOT: ${JSON.stringify(driftState)},
        PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)},
        PONTIVUS_ORDER_BIND: "127.0.0.1:" + port,
      });
      try {
        const repositories = await settingsReadiness.connectedRepositoryStates(daemon.coordinator.config);
        console.log(JSON.stringify({ repositories, schedulerStopped: daemon.coordinator.schedulerStopped }));
      } finally {
        await daemon.stop();
      }
    `, providerEnvironment(binary, driftState)) as {
      repositories: Array<{ status: string; attention: string[] }>;
      schedulerStopped: boolean;
    };
    expect(drift.repositories).toEqual([expect.objectContaining({
      status: "ATTENTION",
      attention: ["REPOSITORY_UNAVAILABLE"],
    })]);
    expect(drift.schedulerStopped).toBe(false);
  });

  it("blocks account removal during active Runs and reports account-required readiness after final removal", () => {
    const repository = createRepository("account-removal");
    const state = tempDir("order-account-removal-");
    const binary = createFakeOpenCode();

    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const cfg = await import("./src/shell/config.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const repo = await import("./src/shell/repository.ts");
      const shellRuntime = await import("./src/shell/runtime.ts");
      const daemonRuntime = await import("./src/daemon/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const runStore = await import("./src/daemon/run.ts");
      const accounts = await import("./src/daemon/opencode-account.ts");
      const settings = await import("./src/daemon/settings.ts");

      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const config = cfg.buildOrderConfig(
        { providerID: "opencode", id: "glm-5.3-flash-free" },
        [${JSON.stringify(repository)}],
        [],
      );
      cfg.writeOrderConfig(${JSON.stringify(state)}, config);
      const runtime = daemonRuntime.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)} },
        config,
      );
      runtime.schedulerStopped = true;
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const created = await coord.createWorkItem(runtime, {
        projectId: "account-removal",
        schemaId: "change-v1",
        title: "Account removal admission",
        concernIds: ["shell"],
      });
      const baseline = await repo.resolveHeadCommit(${JSON.stringify(repository)});
      const active = runStore.insertRun(runtime, {
        id: shellRuntime.newRunId(),
        workItemId: created.id, executionTaskId: null, stage: "R1",
        mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "RUNNING",
        attempt: 1, baselineCommit: baseline, contextHash: "sha256:" + "a".repeat(64),
        providerSessionId: null, terminalClassification: null,
        startedAt: "2026-11-13T09:00:00.000Z", endedAt: null,
      });
      let blocked = null;
      try {
        await accounts.removeSavedOpenCodeAccount(runtime, "credential_fixture", {
          expectedActiveAccountId: "credential_fixture",
        });
      } catch (error) { blocked = error instanceof Error ? error.message : String(error); }
      const afterBlocked = await accounts.openCodeAccountState(runtime);
      runStore.updateRun(runtime, active.id, { status: "CANCELLED", endedAt: "2026-11-13T09:01:00.000Z" });
      const removed = await accounts.removeSavedOpenCodeAccount(runtime, "credential_fixture", {
        expectedActiveAccountId: "credential_fixture",
      });
      const readiness = await settingsReadiness.installationReadiness(owner);
      console.log(JSON.stringify({ blocked, afterBlocked, removed, readiness }));
      database.close();
    `, providerEnvironment(binary, state)) as {
      blocked: string | null;
      afterBlocked: { accounts: unknown[]; activeAccountId: string | null };
      removed: { accounts: unknown[]; activeAccountId: string | null };
      readiness: { ready: boolean; blockers: string[] };
    };
    expect(output.blocked).toContain("ACTIVE_RUN");
    expect(output.afterBlocked.accounts).toHaveLength(1);
    expect(output.afterBlocked.activeAccountId).toBe("credential_fixture");
    expect(output.removed.accounts).toEqual([]);
    expect(output.removed.activeAccountId).toBeNull();
    expect(output.readiness.ready).toBe(false);
    expect(output.readiness.blockers).toContain("OPENCODE_ACCOUNT_REQUIRED");
  });

  it("rediscovers retained WorkItems after reconnecting the same repository", () => {
    const repository = createRepository("settings-reconnect");
    const state = tempDir("order-settings-reconnect-");
    const binary = createFakeOpenCode();

    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const cfg = await import("./src/shell/config.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const settings = await import("./src/daemon/settings.ts");

      cfg.writeOrderConfig(
        ${JSON.stringify(state)},
        cfg.buildOrderConfig(null, [${JSON.stringify(repository)}], []),
      );
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = rt.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)} },
        cfg.readOrderConfig(${JSON.stringify(state)}),
      );
      runtime.schedulerStopped = true;
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const created = await coord.createWorkItem(runtime, {
        projectId: "settings-reconnect",
        schemaId: "change-v1",
        title: "Reconnect retained work",
        concernIds: ["shell"],
      });

      const first = cfg.readOrderConfigState(${JSON.stringify(state)});
      await settings.disconnectRepository(owner, {
        expectedConfigSha256: first.sha256,
        repositoryRoot: ${JSON.stringify(repository)},
      });
      const hidden = coord.listWorkItems(owner.current).map((item) => item.id);

      const second = cfg.readOrderConfigState(${JSON.stringify(state)});
      await settings.connectRepository(owner, {
        expectedConfigSha256: second.sha256,
        repositoryRoot: ${JSON.stringify(repository)},
          expectedManifestSha256:(await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(repository)})).manifestSha256,
          createManifestSha256:null,
          expectedGitIdentity:(await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(repository)})).gitIdentity,
          authorName:"Order Test", authorEmail:"order@example.invalid",
      });
      const visible = coord.listWorkItems(owner.current).map((item) => item.id);
      console.log(JSON.stringify({ createdId: created.id, hidden, visible }));
      await coord.stopCoordinatorScheduler(owner.current);
      database.close();
    `, providerEnvironment(binary, state)) as {
      createdId: string;
      hidden: string[];
      visible: string[];
    };

    expect(output.hidden).toEqual([]);
    expect(output.visible).toEqual([output.createdId]);
  });

  it("serves the replacement runtime immediately after a Settings HTTP mutation", () => {
    const repository = createRepository("settings-http-swap");
    const state = tempDir("order-settings-http-swap-");
    const binary = createFakeOpenCode();
    ensureFixtureDist();

    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const cfg = await import("./src/shell/config.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const shellRuntime = await import("./src/shell/runtime.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const settings = await import("./src/daemon/settings.ts");
      const srv = await import("./src/daemon/server.ts");

      cfg.writeOrderConfig(${JSON.stringify(state)}, cfg.buildOrderConfig(null, [], []));
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const initial = rt.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)} },
        cfg.readOrderConfig(${JSON.stringify(state)}),
      );
      initial.schedulerStopped = true;
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(initial);
      const daemonToken = shellRuntime.loadOrCreateDaemonToken(${JSON.stringify(state)});
      const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("x") });
      const port = probe.port;
      probe.stop(true);
      const bind = srv.resolveDaemonBind("127.0.0.1:" + port);
      const http = srv.startDaemonServer(owner, daemonToken, bind);
      const origin = bind.origin;
      try {
        const minted = await fetch(origin + "/api/auth/connect-token", {
          method: "POST",
          headers: {
            authorization: "Bearer " + daemonToken,
            "content-type": "application/json",
          },
          body: "{}",
        }).then((response) => response.json());
        const connected = await fetch(origin + "/connect?token=" + minted.token, { redirect: "manual" });
        const cookie = connected.headers.get("set-cookie");
        const before = await fetch(origin + "/api/settings/config", { headers: { cookie } }).then(
          (response) => response.json(),
        );
        const candidate = await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(repository)});
        const readinessPath = origin + "/api/settings/readiness";
        const browserReadiness = await fetch(readinessPath, { headers: { cookie } });
        const bearerReadiness = await fetch(readinessPath, { headers: { authorization: "Bearer " + daemonToken } });
        const sameReadiness = JSON.stringify(await browserReadiness.json()) === JSON.stringify(await bearerReadiness.json());
        const unauthenticated = await fetch(readinessPath);
        const wrongBearer = await fetch(readinessPath, { headers: { authorization: "Bearer invalid" } });
        const otherSettings = await fetch(origin + "/api/settings/config", { headers: { authorization: "Bearer " + daemonToken } });
        const wrongMethod = await fetch(readinessPath, { method: "POST", headers: { authorization: "Bearer " + daemonToken } });
        const unchanged = await fetch(origin + "/api/settings/config", { headers: { cookie } }).then((response) => response.json());
        const readinessProof = {
          browser: browserReadiness.status, bearer: bearerReadiness.status, sameReadiness,
          unauthenticated: unauthenticated.status, wrongBearer: wrongBearer.status,
          otherSettings: otherSettings.status, wrongMethod: wrongMethod.status,
          unchanged: unchanged.sha256 === before.sha256 && owner.current === initial,
        };
        const mutation = await fetch(origin + "/api/settings/repositories/connect", {
          method: "POST",
          headers: { cookie, origin, "content-type": "application/json" },
          body: JSON.stringify({
            expectedConfigSha256: before.sha256,
            repositoryRoot: ${JSON.stringify(repository)},
            expectedManifestSha256: candidate.manifestSha256,
            createManifestSha256: null,
            expectedGitIdentity: candidate.gitIdentity,
            authorName: "Order Test",
            authorEmail: "order@example.invalid",
          }),
        });
        const mutationBody = await mutation.json();
        const after = await fetch(origin + "/api/settings/config", { headers: { cookie } }).then(
          (response) => response.json(),
        );
        console.log(JSON.stringify({
          mutationStatus: mutation.status,
          readinessProof,
          mutationBody,
          runtimeReplaced: owner.current !== initial,
          after,
        }));
      } finally {
        http.server.stop(true);
        await (await import("./src/daemon/coordinator.ts")).stopCoordinatorScheduler(owner.current);
        database.close();
      }
    `, providerEnvironment(binary, state)) as {
      mutationStatus: number;
      readinessProof: { browser: number; bearer: number; sameReadiness: boolean; unauthenticated: number; wrongBearer: number; otherSettings: number; wrongMethod: number; unchanged: boolean };
      runtimeReplaced: boolean;
      after: { config: { repositoryRoots: string[] } };
    };

    expect(output.mutationStatus).toBe(200);
    expect(output.runtimeReplaced).toBe(true);
    expect(output.readinessProof).toMatchObject({
      browser: 200, bearer: 200, sameReadiness: true,
      unauthenticated: 401, wrongBearer: 401, otherSettings: 401, unchanged: true,
    });
    expect(output.readinessProof.wrongMethod).toBeGreaterThanOrEqual(400);
    expect(output.after.config.repositoryRoots).toEqual([repository]);
  });

  it("migrates a repository WorkItem document root without rewriting history or bytes", () => {
    const repository = createRepository("document-root");
    const state = tempDir("order-document-root-migration-");
    const targetRoot = "docs/order/migrated-work-items";

    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");

      const fs = await import("node:fs");
      const path = await import("node:path");
      const core = await import("./src/core/work-item-source.ts");
      const project = await import("./src/shell/project.ts");
      const repo = await import("./src/shell/repository.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const shellRuntime = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const authority = await import("./src/daemon/authority.ts");
      const runStore = await import("./src/daemon/run.ts");
      const daemonRuntime = await import("./src/daemon/runtime.ts");
      const settings = await import("./src/daemon/settings.ts");

      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = daemonRuntime.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: null,
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );
      runtime.schedulerStopped = true;
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const created = await coord.createWorkItem(runtime, {
        projectId: "document-root",
        schemaId: "change-v1",
        title: "Migrate document root",
        concernIds: ["shell"],
      });

      const oldRoot = "docs/order/work-items";
      const planPath = core.workItemDocumentPath(oldRoot, created.id, "PLAN");
      fs.mkdirSync(path.dirname(path.join(${JSON.stringify(repository)}, planPath)), { recursive: true });
      const planBytes = "# migration plan\\nexact bytes\\n";
      fs.writeFileSync(path.join(${JSON.stringify(repository)}, planPath), planBytes);
      const historical = await authority.currentFileArtifact(
        runtime,
        created,
        planPath,
        "PLAN",
        "P7",
      );
      const baseline = await repo.resolveHeadCommit(${JSON.stringify(repository)});
      const run = runStore.insertRun(runtime, {
        id: shellRuntime.newRunId(),
        workItemId: created.id,
        executionTaskId: null,
        stage: "PLAN",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "COMPLETED",
        attempt: 1,
        baselineCommit: baseline,
        contextHash: "sha256:" + "c".repeat(64),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: "2026-11-13T08:00:00.000Z",
        endedAt: "2026-11-13T08:00:00.000Z",
      });
      runStore.appendRunEvent(runtime, run.id, {
        tag: "STAGE_COMPLETED", completion: { stage: "PLAN", outcome: "ACCEPTED" },
        artifactRefIds: [historical.id],
      });
      runStore.appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_PASSED",
        stage: "PLAN",
        outputArtifactRefIds: [historical.id],
        contextHash: run.contextHash,
        evidence: [],
      });

      const beforeManifest = await project.readValidatedProjectManifestSnapshot(
        ${JSON.stringify(repository)},
      );
      const beforeManifestBytes = fs.readFileSync(
        path.join(${JSON.stringify(repository)}, "pontivus-order.toml"),
        "utf8",
      );
      const beforeSource = await coord.getWorkItemSource(runtime, created.id);
      const beforeSourceBytes = fs.readFileSync(
        path.join(${JSON.stringify(repository)}, beforeSource.path),
        "utf8",
      );

      const migrated = await settings.migrateWorkItemDocumentRoot(owner, {
        repositoryRoot: ${JSON.stringify(repository)},
        expectedManifestSha256: beforeManifest.sha256,
        targetWorkItemsRoot: ${JSON.stringify(targetRoot)},
      });

      const after = coord.getWorkItem(runtime, created.id);
      const afterSource = await coord.getWorkItemSource(runtime, created.id);
      const afterSourceBytes = fs.readFileSync(
        path.join(${JSON.stringify(repository)}, afterSource.path),
        "utf8",
      );
      const afterPlanPath = core.workItemDocumentPath(
        ${JSON.stringify(targetRoot)},
        created.id,
        "PLAN",
      );
      const afterPlanBytes = fs.readFileSync(
        path.join(${JSON.stringify(repository)}, afterPlanPath),
        "utf8",
      );
      const diagnostics = (await coord.getWorkItemSourceDiagnostics(runtime))
        .filter((diagnostic) => diagnostic.workItemId === created.id);
      const currentLifecycle = await coord.listCurrentLifecycleArtifacts(runtime, created.id);
      const allArtifacts = coord.listArtifacts(runtime, created.id);
      const afterManifest = await project.readValidatedProjectManifestSnapshot(
        ${JSON.stringify(repository)},
      );
      const afterManifestBytes = fs.readFileSync(
        path.join(${JSON.stringify(repository)}, "pontivus-order.toml"),
        "utf8",
      );

      console.log(JSON.stringify({
        migrated,
        createdId: created.id,
        afterSourcePath: after.sourcePath,
        sourceBytesEqual: beforeSourceBytes === afterSourceBytes,
        planBytesEqual: planBytes === afterPlanBytes,
        oldRootExists: fs.existsSync(path.join(${JSON.stringify(repository)}, oldRoot)),
        targetRootExists: fs.existsSync(path.join(${JSON.stringify(repository)}, ${JSON.stringify(targetRoot)})),
        diagnostics,
        historical: { id: historical.id, path: historical.repositoryPath },
        allArtifacts: allArtifacts.map((artifact) => ({ id: artifact.id, path: artifact.repositoryPath, role: artifact.role })),
        currentLifecycle: currentLifecycle.map((artifact) => ({ id: artifact.id, path: artifact.repositoryPath, role: artifact.role })),
        beforeManifestBytes,
        afterManifestBytes,
        afterManifestRoot: afterManifest.manifest.workItems.root,
      }));
      database.close();
    `) as {
      migrated: { status: string; workItemsRoot: string; manifestSha256: string };
      createdId: string;
      afterSourcePath: string;
      sourceBytesEqual: boolean;
      planBytesEqual: boolean;
      oldRootExists: boolean;
      targetRootExists: boolean;
      diagnostics: unknown[];
      historical: { id: string; path: string };
      allArtifacts: Array<{ id: string; path: string; role: string }>;
      currentLifecycle: Array<{ id: string; path: string; role: string }>;
      beforeManifestBytes: string;
      afterManifestBytes: string;
      afterManifestRoot: string;
    };

    expect(output.migrated).toMatchObject({ status: "READY", workItemsRoot: targetRoot });
    expect(output.afterSourcePath).toBe(
      `${targetRoot}/${output.createdId}/work-request.md`,
    );
    expect(output.sourceBytesEqual).toBe(true);
    expect(output.planBytesEqual).toBe(true);
    expect(output.oldRootExists).toBe(false);
    expect(output.targetRootExists).toBe(true);
    expect(output.diagnostics).toEqual([]);
    expect(output.afterManifestRoot).toBe(targetRoot);
    expect(output.beforeManifestBytes).toContain('projectId = "document-root"');
    expect(output.afterManifestBytes).toContain('projectId = "document-root"');
    expect(output.allArtifacts).toContainEqual(expect.objectContaining(output.historical));
    expect(output.currentLifecycle).toEqual([
      expect.objectContaining({
        path: `${targetRoot}/${output.createdId}/implementation-plan.md`,
        role: "PLAN",
      }),
    ]);
    expect(output.allArtifacts).toContainEqual(expect.objectContaining({
      path: `${targetRoot}/${output.createdId}/implementation-plan.md`,
      role: "PLAN",
    }));
    const migratedPlan = output.allArtifacts.find((artifact) =>
      artifact.role === "PLAN" &&
      artifact.path === `${targetRoot}/${output.createdId}/implementation-plan.md`
    );
    expect(migratedPlan?.id).not.toBe(output.historical.id);
  });

  it("rolls back repository bytes when activation fails after manifest mutation", () => {
    const repository = createRepository("document-root-rollback");
    const state = tempDir("order-document-root-rollback-");
    const targetRoot = "docs/order/rollback-target";

    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");

      const fs = await import("node:fs");
      const path = await import("node:path");
      const project = await import("./src/shell/project.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const daemonRuntime = await import("./src/daemon/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const settings = await import("./src/daemon/settings.ts");

      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = daemonRuntime.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: null,
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );
      runtime.schedulerStopped = true;
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const created = await coord.createWorkItem(runtime, {
        projectId: "document-root-rollback",
        schemaId: "change-v1",
        title: "Rollback migration",
        concernIds: ["shell"],
      });
      const beforeManifest = await project.readValidatedProjectManifestSnapshot(
        ${JSON.stringify(repository)},
      );
      const manifestPath = path.join(${JSON.stringify(repository)}, "pontivus-order.toml");
      const beforeManifestBytes = fs.readFileSync(manifestPath, "utf8");
      const beforeSource = coord.getWorkItem(runtime, created.id);
      database.query(
        "UPDATE workItemSources SET sourcePath='docs/order/work-items/wrong/work-request.md' WHERE workItemId=?1",
      ).run(created.id);

      let failure = null;
      try {
        await settings.migrateWorkItemDocumentRoot(owner, {
          repositoryRoot: ${JSON.stringify(repository)},
          expectedManifestSha256: beforeManifest.sha256,
          targetWorkItemsRoot: ${JSON.stringify(targetRoot)},
        });
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
      }

      console.log(JSON.stringify({
        failure,
        manifestRestored: fs.readFileSync(manifestPath, "utf8") === beforeManifestBytes,
        oldRootExists: fs.existsSync(path.join(${JSON.stringify(repository)}, "docs/order/work-items")),
        targetExists: fs.existsSync(path.join(${JSON.stringify(repository)}, ${JSON.stringify(targetRoot)})),
        mutationActive: owner.settingsMutationActive,
        storedPath: database.query("SELECT sourcePath FROM workItemSources WHERE workItemId=?1")
          .get(created.id).sourcePath,
        beforeSourcePath: beforeSource.sourcePath,
      }));
      database.close();
    `) as {
      failure: string | null;
      manifestRestored: boolean;
      oldRootExists: boolean;
      targetExists: boolean;
      mutationActive: boolean;
      storedPath: string;
      beforeSourcePath: string;
    };

    expect(output.failure).toContain("persisted WorkItem source path");
    expect(output.manifestRestored).toBe(true);
    expect(output.oldRootExists).toBe(true);
    expect(output.targetExists).toBe(false);
    expect(output.mutationActive).toBe(false);
    // The injected corrupt projection is intentionally retained; rollback must not invent its prior value.
    expect(output.storedPath).toContain("/wrong/work-request.md");
  });

  it("enforces public-health-only, one-time connect, cookie auth, Origin, and no CORS", () => {
    const state = tempDir("order-daemon-http-");
        ensureFixtureDist();

    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");

      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const settings = await import("./src/daemon/settings.ts");
      const srv = await import("./src/daemon/server.ts");

      const state = ${JSON.stringify(state)};
      const database = sql.openOrderDatabase(state);
      const daemonToken = rt.loadOrCreateDaemonToken(state);
      const runtime = coord.createCoordinatorRuntime(
        database,
        state,
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [state],
          referenceRoots: [],
        },
      );
      const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("x") });
      const port = probe.port;
      probe.stop(true);
      const bind = srv.resolveDaemonBind("127.0.0.1:" + port);
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const http = srv.startDaemonServer(owner, daemonToken, bind);
      const origin = bind.origin;
      try {
        const health = await fetch(origin + "/api/health");
        const unauth = await fetch(origin + "/api/work-items");

        const minted = await fetch(origin + "/api/auth/connect-token", {
          method: "POST",
          headers: {
            "authorization": "Bearer " + daemonToken,
            "content-type": "application/json",
          },
          body: "{}",
        });
        const tokenBody = await minted.json();
        const connect = await fetch(origin + "/connect?token=" + tokenBody.token, { redirect: "manual" });
        const cookie = connect.headers.get("set-cookie");
        const reused = await fetch(origin + "/connect?token=" + tokenBody.token, { redirect: "manual" });

        const listed = await fetch(origin + "/api/work-items", { headers: { cookie } });
        const malformed = await fetch(origin + "/api/work-items", {
          method: "POST",
          headers: { cookie, origin, "content-type": "application/json" },
          body: "{",
        });
        const malformedBody = await malformed.json();
        const absent = await fetch(
          origin + "/api/work-items/work_00000000-0000-4000-8000-000000000000",
          { headers: { cookie } },
        );
        const absentBody = await absent.json();
        const invalidAuthorityReconcile = await fetch(
          origin + "/api/work-items/work_00000000-0000-4000-8000-000000000000/reconcile-authority",
          {
            method: "POST",
            headers: { cookie, origin, "content-type": "application/json" },
            body: JSON.stringify({ expectedOwner: "EXECUTION" }),
          },
        );
        const invalidAuthorityReconcileBody = await invalidAuthorityReconcile.json();
        const absentAuthorityReconcile = await fetch(
          origin + "/api/work-items/work_00000000-0000-4000-8000-000000000000/reconcile-authority",
          {
            method: "POST",
            headers: { cookie, origin, "content-type": "application/json" },
            body: JSON.stringify({ expectedOwner: "PLAN" }),
          },
        );
        const absentAuthorityReconcileBody = await absentAuthorityReconcile.json();
        const missingOrigin = await fetch(origin + "/api/tick", {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: "{}",
        });
        const wrongOrigin = await fetch(origin + "/api/tick", {
          method: "POST",
          headers: { cookie, origin: "http://127.0.0.1:1", "content-type": "application/json" },
          body: "{}",
        });
        const tick = await fetch(origin + "/api/tick", {
          method: "POST",
          headers: { cookie, origin, "content-type": "application/json" },
          body: "{}",
        });
        const cliTick = await fetch(origin + "/api/tick", {
          method: "POST",
          headers: {
            "authorization": "Bearer " + daemonToken,
            "content-type": "application/json",
          },
          body: "{}",
        });

        const expiring = await fetch(origin + "/api/auth/connect-token", {
          method: "POST",
          headers: {
            "authorization": "Bearer " + daemonToken,
            "content-type": "application/json",
          },
          body: "{}",
        }).then((response) => response.json());
        http.sessions.connectTokens.set(expiring.token, Date.now() - 1);
        const expired = await fetch(origin + "/connect?token=" + expiring.token, { redirect: "manual" });

        console.log(JSON.stringify({
          healthStatus: health.status,
          healthBody: await health.json(),
          unauth: unauth.status,
          connectStatus: connect.status,
          location: connect.headers.get("location"),
          cache: connect.headers.get("cache-control"),
          referrer: connect.headers.get("referrer-policy"),
          cookie,
          reused: reused.status,
          listed: listed.status,
          malformedStatus: malformed.status,
          malformedBody,
          absentStatus: absent.status,
          absentBody,
          invalidAuthorityReconcileStatus: invalidAuthorityReconcile.status,
          invalidAuthorityReconcileBody,
          absentAuthorityReconcileStatus: absentAuthorityReconcile.status,
          absentAuthorityReconcileBody,
          missingOrigin: missingOrigin.status,
          wrongOrigin: wrongOrigin.status,
          tickStatus: tick.status,
          tickBody: await tick.json(),
          cliTickStatus: cliTick.status,
          cliTickBody: await cliTick.json(),
          expired: expired.status,
          cors: tick.headers.get("access-control-allow-origin"),
        }));
      } finally {
        http.server.stop(true);
        database.close();
      }
    `) as Record<string, unknown>;

    expect(output.healthStatus).toBe(200);
    expect(output.healthBody).toEqual({ status: "ok", version: orderVersion });
    expect(output.unauth).toBe(401);
    expect(output.connectStatus).toBe(303);
    expect(output.location).toBe("/");
    expect(output.cache).toBe("no-store");
    expect(output.referrer).toBe("no-referrer");
    expect(String(output.cookie)).toMatch(
      /^pontivus_order_session=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Strict$/,
    );
    expect(output.reused).toBe(401);
    expect(output.listed).toBe(200);
    expect(output.malformedStatus).toBe(400);
    expect(output.malformedBody).toEqual({
      code: "INVALID_REQUEST",
      message: "request body must contain valid JSON",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.absentStatus).toBe(404);
    expect(output.absentBody).toEqual({
      code: "NOT_FOUND",
      message: "WorkItem does not exist",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.invalidAuthorityReconcileStatus).toBe(400);
    expect(output.invalidAuthorityReconcileBody).toMatchObject({
      code: "INVALID_REQUEST",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.absentAuthorityReconcileStatus).toBe(404);
    expect(output.absentAuthorityReconcileBody).toEqual({
      code: "NOT_FOUND",
      message: "WorkItem does not exist",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.missingOrigin).toBe(401);
    expect(output.wrongOrigin).toBe(401);
    expect(output.tickStatus).toBe(401);
    expect(output.tickBody).toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(output.cliTickStatus).toBe(409);
    expect(output.cliTickBody).toMatchObject({
      code: "CURRENT_STATE_CONFLICT",
    });
    expect(output.expired).toBe(401);
    expect(output.cors).toBeNull();
  });

  it("saves only WorkItem body Markdown while preserving exact metadata and complete-file concurrency", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-body-save-");

    const output = bunEval(`
      const fs = await import("node:fs");
      const path = await import("node:path");
      const sourceShell = await import("./src/shell/work-item-source.ts");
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
        title: "body-only source",
        concernIds: ["shell"],
      });
      const initial = sourceShell.readWorkItemSource(runtime.config.repositoryRoots[0], created.sourcePath);
      const exactEnvelope = "---\\n" + JSON.stringify(initial.metadata) + "\\n---\\n";
      const externallyFormatted = exactEnvelope + initial.bodyMarkdown;
      const reformatted = sourceShell.replaceWorkItemSourceFile(
        runtime.config.repositoryRoots[0],
        initial.path,
        initial.sha256,
        externallyFormatted,
      );
      if (reformatted.tag !== "UPDATED") throw new Error("fixture metadata reformat failed");
      const current = sourceShell.readWorkItemSource(runtime.config.repositoryRoots[0], initial.path);
      const proposedBody = current.bodyMarkdown.replace(
        "## Current context\\n",
        "## Current context\\nBody-only edit remains human Markdown.\\n",
      );
      const saved = await coord.saveSourceBody(runtime, created.id, {
        expectedSha256: current.sha256,
        bodyMarkdown: proposedBody,
      });
      const savedBytes = fs.readFileSync(
        path.join(runtime.config.repositoryRoots[0], current.path),
        "utf8",
      );

      let invalid = null;
      try {
        await coord.saveSourceBody(runtime, created.id, {
          expectedSha256: saved.tag === "UPDATED" ? saved.sha256 : current.sha256,
          bodyMarkdown: proposedBody.replace("## Evidence/references", "## Removed evidence"),
        });
      } catch (error) {
        invalid = error instanceof Error ? error.message : String(error);
      }
      const afterInvalid = fs.readFileSync(
        path.join(runtime.config.repositoryRoots[0], current.path),
        "utf8",
      );

      const beforeExternal = sourceShell.readWorkItemSource(runtime.config.repositoryRoots[0], current.path);
      const externalBytes = beforeExternal.markdown.replace(
        "# body-only source",
        "# externally changed body-only source",
      );
      const external = sourceShell.replaceWorkItemSourceFile(
        runtime.config.repositoryRoots[0],
        current.path,
        beforeExternal.sha256,
        externalBytes,
      );
      if (external.tag !== "UPDATED") throw new Error("fixture external update failed");
      const stale = await coord.saveSourceBody(runtime, created.id, {
        expectedSha256: beforeExternal.sha256,
        bodyMarkdown: proposedBody,
      });
      const finalBytes = fs.readFileSync(
        path.join(runtime.config.repositoryRoots[0], current.path),
        "utf8",
      );

      console.log(JSON.stringify({
        exactEnvelope,
        currentBody: current.bodyMarkdown,
        saved,
        savedBytes,
        invalid,
        unchangedAfterInvalid: afterInvalid === savedBytes,
        external,
        stale,
        finalBytes,
      }));
      database.close();
    `) as {
      exactEnvelope: string;
      currentBody: string;
      saved: { tag: string; sha256: string };
      savedBytes: string;
      invalid: string | null;
      unchangedAfterInvalid: boolean;
      external: { tag: string; sha256: string };
      stale: { tag: string; currentSha256: string };
      finalBytes: string;
    };

    expect(output.currentBody).toMatch(/^# body-only source/);
    expect(output.currentBody).not.toContain('"formatVersion"');
    expect(output.saved.tag).toBe("UPDATED");
    expect(output.savedBytes.startsWith(output.exactEnvelope)).toBe(true);
    expect(output.savedBytes).toContain("Body-only edit remains human Markdown.");
    expect(output.invalid).toContain("missing ordered section");
    expect(output.unchangedAfterInvalid).toBe(true);
    expect(output.stale).toEqual({
      tag: "STALE",
      currentSha256: output.external.sha256,
    });
    expect(output.finalBytes).toContain("# externally changed body-only source");
    expect(output.finalBytes).not.toContain("Removed evidence");
  });
});
