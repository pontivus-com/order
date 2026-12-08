import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  bunEval,
  createFakeOpenCode,
  createRepository,
  providerEnvironment,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";

registerDaemonCleanup();

describe("daemon control plane", () => {
  it("keeps ready repository work admissible when an unrelated configured repository needs attention", () => {
    const readyRepository = createRepository("settings-ready");
    const driftedRepository = createRepository("settings-drifted-unrelated");
    const state = tempDir("order-settings-affected-readiness-");
    const binary = createFakeOpenCode();

    const output = bunEval(
      `var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const cfg = await import("./src/shell/config.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const settings = await import("./src/daemon/settings.ts");
      const fs = await import("node:fs");

      cfg.writeOrderConfig(
        ${JSON.stringify(state)},
        cfg.buildOrderConfig(
          { providerID: "opencode", id: "glm-5.3-flash-free" },
          [${JSON.stringify(readyRepository)}, ${JSON.stringify(driftedRepository)}],
          [],
        ),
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
      fs.rmSync(${JSON.stringify(driftedRepository)}, { recursive: true, force: true });
      const created = await coord.createWorkItem(
        runtime,
        {
          projectId: "settings-ready",
          schemaId: "change-v1",
          title: "Affected readiness only",
          concernIds: ["shell"],
        },
        [${JSON.stringify(readyRepository)}],
      );
      await coord.reconcileSources(runtime, [${JSON.stringify(readyRepository)}]);

      const global = await settingsReadiness.installationReadiness(owner);
      let stageFailure = null;
      try {
        await settingsReadiness.requireStageRunReadiness(owner, created.id);
      } catch (error) {
        stageFailure = error instanceof Error ? error.message : String(error);
      }
      const executionRoots = await settingsReadiness.executionReadyRepositoryRoots(owner);
      console.log(JSON.stringify({
        global,
        stageFailure,
        executionRoots,
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      global: { ready: boolean; blockers: string[] };
      stageFailure: string | null;
      executionRoots: string[];
    };

    expect(output.global.ready).toBe(false);
    expect(output.global.blockers).toContain(
      "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION",
    );
    expect(output.stageFailure).toBeNull();
    expect(output.executionRoots).toEqual([readyRepository]);
  });

  it("does not globally exclude ready repositories for a configured but unavailable default model", () => {
    const repository = createRepository("settings-independent-model");
    const state = tempDir("order-settings-independent-model-");
    const binary = createFakeOpenCode();
    const output = bunEval(
      `var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const cfg = await import("./src/shell/config.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const settings = await import("./src/daemon/settings.ts");
      const root = ${JSON.stringify(repository)};
      const stateRoot = ${JSON.stringify(state)};
      cfg.writeOrderConfig(stateRoot, cfg.buildOrderConfig(
        { providerID: "opencode", id: "unavailable-default" }, [root], [],
      ));
      const database = sql.openOrderDatabase(stateRoot);
      const runtime = rt.createCoordinatorRuntime(database, stateRoot,
        { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)} },
        cfg.readOrderConfig(stateRoot));
      try {
        const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
        console.log(JSON.stringify({
          installation: await settingsReadiness.installationReadiness(owner),
          roots: await settingsReadiness.executionReadyRepositoryRoots(owner),
        }));
      } finally { database.close(); }
    `,
      providerEnvironment(binary, state),
    ) as {
      installation: { ready: boolean; blockers: string[] };
      roots: string[];
    };
    expect(output.installation.ready).toBe(false);
    expect(output.installation.blockers).toContain("MODEL_INVALID");
    expect(output.roots).toEqual([repository]);
  });

  it("keeps a structurally valid project visible and authorable when declared authority is unavailable", () => {
    const repository = createRepository("structural-recovery");
    const state = tempDir("order-structural-recovery-");
    const binary = createFakeOpenCode();
    const output = bunEval(
      `var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const cfg=await import("./src/shell/config.ts");
      const sql=await import("./src/shell/sqlite.ts");
      const rt=await import("./src/daemon/runtime.ts");
      const coord=await import("./src/daemon/coordinator.ts");
      const settings=await import("./src/daemon/settings.ts");
      const project=await import("./src/shell/project.ts");
      const fs=await import("node:fs");
      const root=${JSON.stringify(repository)},state=${JSON.stringify(state)};
      const config=cfg.buildOrderConfig(null,[root],[]);
      cfg.writeOrderConfig(state,config);
      const database=sql.openOrderDatabase(state),runtime=rt.createCoordinatorRuntime(database,state,process.env,config);
      runtime.schedulerStopped=true;
      const owner=coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      fs.renameSync(root+"/AGENTS.md",root+"/authority-recovery.md");
      const observed=await settingsReadiness.connectedRepositoryStates(config);
      const roots=await settingsReadiness.readyRepositoryRoots(config);
      const projects=await project.loadConfiguredProjects(roots);
      const created=await coord.createWorkItem(runtime,{projectId:"structural-recovery",schemaId:"change-v1",title:"Author recovery",concernIds:["shell"]},roots);
      let authorityFailure="";
      try{await project.loadValidatedProjectManifest(root)}catch(error){authorityFailure=String(error)}
      const global=await settingsReadiness.installationReadiness(owner);
      let startRefused=false;
      try{await coord.startStageRun(runtime,created.id,"INTERACTIVE")}catch{startRefused=true}
      if(!startRefused||coord.listRuns(runtime,created.id).length!==0||
         coord.getWorkItem(runtime,created.id).stage!=="IDEA")throw Error("missing authority admitted a productive Run");
      fs.renameSync(root+"/authority-recovery.md",root+"/AGENTS.md");
      const recovered=await project.loadValidatedProjectManifest(root);
      const outside=state+"/outside-docs";fs.mkdirSync(outside);
      fs.renameSync(root+"/docs",root+"/retained-docs");
      fs.symlinkSync(outside,root+"/docs");
      const unsafe=await settingsReadiness.connectedRepositoryStates(config);
      if(unsafe[0]?.status!=="ATTENTION"||!unsafe[0].attention.includes("WORKITEM_ROOT_INVALID")||
        fs.readdirSync(outside).length!==0)throw Error("unsafe WorkItem root admitted");
      fs.unlinkSync(root+"/docs");fs.renameSync(root+"/retained-docs",root+"/docs");
      console.log(JSON.stringify({observed,roots,projects:projects.map(p=>p.manifest.projectId),created,authorityFailure,global,recovered:recovered.projectId}));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      observed: Array<{ status: string; projectId: string }>;
      roots: string[];
      projects: string[];
      created: { id: string };
      authorityFailure: string;
      global: { blockers: string[] };
      recovered: string;
    };
    expect(output.observed[0]).toMatchObject({
      status: "READY",
      projectId: "structural-recovery",
    });
    expect(output.roots).toEqual([repository]);
    expect(output.projects).toEqual(["structural-recovery"]);
    expect(output.created.id).toMatch(/^work_/);
    expect(output.authorityFailure).toContain("source is not selected");
    expect(output.global.blockers).not.toContain(
      "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION",
    );
    expect(output.recovered).toBe("structural-recovery");
  });

  it("classifies a configured root without Git metadata as unavailable", () => {
    const repository = createRepository("settings-missing-git");
    const output = bunEval(`var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const settings = await import("./src/daemon/settings.ts");
      const fs = await import("node:fs");
      const root = ${JSON.stringify(repository)};
      fs.rmSync(root + "/.git", { recursive: true, force: true });
      console.log(JSON.stringify(await settingsReadiness.inspectRepositoryCandidate(root)));
    `) as { status: string; attention: string[] };

    expect(output).toMatchObject({
      status: "ATTENTION",
      attention: ["REPOSITORY_UNAVAILABLE"],
    });
  });

  it("activates connected repositories through immutable runtime replacement and rejects stale config identity", () => {
    const repository = createRepository("settings-connect");
    const state = tempDir("order-settings-connect-");
    const binary = createFakeOpenCode();

    const output = bunEval(
      `var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const cfg = await import("./src/shell/config.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const settings = await import("./src/daemon/settings.ts");

      cfg.writeOrderConfig(${JSON.stringify(state)}, cfg.buildOrderConfig(null, [], []));
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = rt.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)} },
        cfg.readOrderConfig(${JSON.stringify(state)}),
      );
      runtime.schedulerStopped = true;
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const before = cfg.readOrderConfigState(${JSON.stringify(state)});
      const activated = await settings.connectRepository(owner, {
        expectedConfigSha256: before.sha256,
        repositoryRoot: ${JSON.stringify(repository)},
          expectedManifestSha256:(await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(repository)})).manifestSha256,
          createManifestSha256:null,
          expectedGitIdentity:(await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(repository)})).gitIdentity,
          authorName:"Order Test", authorEmail:"order@example.invalid",
      });
      let stale = null;
      try {
        await settings.disconnectRepository(owner, {
          expectedConfigSha256: before.sha256,
          repositoryRoot: ${JSON.stringify(repository)},
        });
      } catch (error) {
        stale = error instanceof Error ? error.message : String(error);
      }
      const after = cfg.readOrderConfigState(${JSON.stringify(state)});
      console.log(JSON.stringify({
        runtimeReplaced: owner.current !== runtime,
        oldSchedulerStopped: runtime.schedulerStopped,
        oldSchedulerArmed: runtime.schedulerTimer !== null,
        candidateSchedulerStopped: owner.current.schedulerStopped,
        candidateSchedulerArmed: owner.current.schedulerTimer !== null,
        mutationActive: owner.settingsMutationActive,
        activated,
        activeConfig: owner.current.config,
        persisted: after,
        stale,
      }));
      await (await import("./src/daemon/coordinator.ts")).stopCoordinatorScheduler(owner.current);
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      runtimeReplaced: boolean;
      oldSchedulerStopped: boolean;
      oldSchedulerArmed: boolean;
      candidateSchedulerStopped: boolean;
      candidateSchedulerArmed: boolean;
      mutationActive: boolean;
      activeConfig: { repositoryRoots: string[] };
      persisted: { config: { repositoryRoots: string[] } };
      stale: string | null;
    };

    expect(output.runtimeReplaced).toBe(true);
    expect(output.oldSchedulerStopped).toBe(true);
    expect(output.oldSchedulerArmed).toBe(false);
    expect(output.candidateSchedulerStopped).toBe(false);
    expect(output.candidateSchedulerArmed).toBe(true);
    expect(output.mutationActive).toBe(false);
    expect(output.activeConfig.repositoryRoots).toEqual([repository]);
    expect(output.persisted.config.repositoryRoots).toEqual([repository]);
    expect(output.stale).toContain("changed since it was loaded");
  });

  it("U2-C01.02 failed predecessor drain refuses configuration replacement and live rearm", () => {
    const state = tempDir("order-settings-undrained-");
    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");

      const cfg = await import("./src/shell/config.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const settings = await import("./src/daemon/settings.ts");
      const contracts = await import("./src/core/contracts.ts");
      cfg.writeOrderConfig(${JSON.stringify(state)}, cfg.buildOrderConfig(null, [], []));
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = rt.createCoordinatorRuntime(database, ${JSON.stringify(state)}, process.env, cfg.readOrderConfig(${JSON.stringify(state)}));
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const before = cfg.readOrderConfigState(runtime.stateRoot);
      const drain = Promise.reject(new Error("unproved effect"));
      drain.catch(() => undefined);
      runtime.executionDrives.set("retained-test-drive", drain);
      let failure = null;
      try { await settings.updateReferenceRoots(owner, {expectedConfigSha256:before.sha256,referenceRoots:[]}); }
      catch(error) { failure = error.message; }
      let rearm = null;
      try { await coord.startCoordinatorScheduler(runtime); }
      catch(error) { rearm = error.message; }
      console.log(JSON.stringify({failure,rearm,sameOwner:owner.current===runtime,stopped:runtime.schedulerStopped,
        retained:runtime.executionDrives.size,unchanged:cfg.readOrderConfigState(runtime.stateRoot).sha256===before.sha256}));
      database.close();
    `) as {
      failure: string | null;
      rearm: string | null;
      sameOwner: boolean;
      stopped: boolean;
      retained: number;
      unchanged: boolean;
    };
    expect(output.failure).toContain("unproved effect");
    expect(output.rearm).toContain("custody remains unproved");
    expect(output).toMatchObject({
      sameOwner: true,
      stopped: true,
      retained: 1,
      unchanged: true,
    });
  });

  it("retains disconnected repository history while removing it from productive work projection", () => {
    const repository = createRepository("settings-disconnect");
    const state = tempDir("order-settings-disconnect-");
    const binary = createFakeOpenCode();

    const output = bunEval(
      `var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");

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
        projectId: "settings-disconnect",
        schemaId: "change-v1",
        title: "Retain history",
        concernIds: ["shell"],
      });
      const before = cfg.readOrderConfigState(${JSON.stringify(state)});
      await settings.disconnectRepository(owner, {
        expectedConfigSha256: before.sha256,
        repositoryRoot: ${JSON.stringify(repository)},
      });
      console.log(JSON.stringify({
        createdId: created.id,
        visible: coord.listWorkItems(owner.current).map((item) => item.id),
        stored: sql.loadWorkItems(database).map((item) => item.id),
      }));
      await coord.stopCoordinatorScheduler(owner.current);
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      createdId: string;
      visible: string[];
      stored: string[];
    };

    expect(output.visible).toEqual([]);
    expect(output.stored).toEqual([output.createdId]);
  });

  it("blocks Settings activation during coordinator admission and leaves persisted config unchanged", () => {
    const repository = createRepository("settings-blocked");
    const state = tempDir("order-settings-blocked-");
    const binary = createFakeOpenCode();

    const output = bunEval(
      `var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const cfg = await import("./src/shell/config.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const settings = await import("./src/daemon/settings.ts");
      cfg.writeOrderConfig(${JSON.stringify(state)}, cfg.buildOrderConfig(null, [], []));
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = rt.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)} },
        cfg.readOrderConfig(${JSON.stringify(state)}),
      );
      runtime.schedulerStopped = true;
      runtime.tickActive = true;
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const before = cfg.readOrderConfigState(${JSON.stringify(state)});
      let failure = null;
      try {
        await settings.connectRepository(owner, {
          expectedConfigSha256: before.sha256,
          repositoryRoot: ${JSON.stringify(repository)},
          expectedManifestSha256:(await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(repository)})).manifestSha256,
          createManifestSha256:null,
          expectedGitIdentity:(await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(repository)})).gitIdentity,
          authorName:"Order Test", authorEmail:"order@example.invalid",
        });
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
      }
      const after = cfg.readOrderConfigState(${JSON.stringify(state)});
      console.log(JSON.stringify({ failure, same: JSON.stringify(before) === JSON.stringify(after) }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as { failure: string | null; same: boolean };

    expect(output.failure).toContain("coordinator work is being admitted");
    expect(output.same).toBe(true);
  });

  it("keeps a valid connected repository when the provider is unavailable and reports it as readiness", () => {
    const repository = createRepository("settings-provider-unavailable");
    const state = tempDir("order-settings-provider-unavailable-");
    const missingBinary = join(state, "missing-opencode");

    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const cfg = await import("./src/shell/config.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const settings = await import("./src/daemon/settings.ts");

      cfg.writeOrderConfig(${JSON.stringify(state)}, cfg.buildOrderConfig(null, [], []));
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = rt.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(missingBinary)} },
        cfg.readOrderConfig(${JSON.stringify(state)}),
      );
      runtime.schedulerStopped = true;
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const before = cfg.readOrderConfigState(${JSON.stringify(state)});
      const candidate = await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(repository)});
      let failure = null;
      let activated = null;
      try {
        activated = await settings.connectRepository(owner, {
          expectedConfigSha256: before.sha256,
          repositoryRoot: ${JSON.stringify(repository)},
          expectedManifestSha256: candidate.manifestSha256,
          createManifestSha256:null,
          expectedGitIdentity: candidate.gitIdentity,
          authorName:"Order Test", authorEmail:"order@example.invalid",
        });
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
      }
      const after = cfg.readOrderConfigState(${JSON.stringify(state)});
      const connected = await settingsReadiness.connectedRepositoryStates(after.config);
      console.log(JSON.stringify({
        failure,
        readiness: activated === null ? null : activated.readiness,
        sameRuntime: owner.current === runtime,
        configGainedRepository: after.config.repositoryRoots.includes(${JSON.stringify(repository)}),
        runtimeConfigGainedRepository:
          owner.current.config.repositoryRoots.includes(${JSON.stringify(repository)}),
        oldSchedulerStopped: runtime.schedulerStopped,
        candidateSchedulerArmed: owner.current.schedulerTimer !== null,
        mutationActive: owner.settingsMutationActive,
        connected: connected.map((value) => ({
          repositoryRoot: value.repositoryRoot,
          status: value.status,
          attention: value.attention,
        })),
      }));
      await (await import("./src/daemon/coordinator.ts")).stopCoordinatorScheduler(owner.current);
      database.close();
    `) as {
      failure: string | null;
      readiness: { ready: boolean; blockers: string[] } | null;
      sameRuntime: boolean;
      configGainedRepository: boolean;
      runtimeConfigGainedRepository: boolean;
      oldSchedulerStopped: boolean;
      candidateSchedulerArmed: boolean;
      mutationActive: boolean;
      connected: Array<{
        repositoryRoot: string;
        status: string;
        attention: string[];
      }>;
    };

    // SD-04D: a missing provider or future WorkItem-specific authority does not
    // undo valid connected setup; readiness reports the productive blocker.
    expect(output.failure).toBeNull();
    expect(output.readiness?.ready).toBe(false);
    expect(output.readiness?.blockers).toContain(
      "OPENCODE_ACCOUNT_OBSERVATION_FAILED",
    );
    expect(output.readiness?.blockers ?? []).not.toContain(
      "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION",
    );
    expect(output.sameRuntime).toBe(false);
    expect(output.configGainedRepository).toBe(true);
    expect(output.runtimeConfigGainedRepository).toBe(true);
    expect(output.oldSchedulerStopped).toBe(true);
    expect(output.candidateSchedulerArmed).toBe(true);
    expect(output.mutationActive).toBe(false);
    expect(output.connected).toEqual([
      {
        repositoryRoot: repository,
        status: "READY",
        attention: [],
      },
    ]);
  });

  it("rejects unavailable model changes without mutating canonical config", () => {
    const state = tempDir("order-settings-model-preflight-");
    const binary = createFakeOpenCode();

    const output = bunEval(
      `var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");

      const cfg = await import("./src/shell/config.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const settings = await import("./src/daemon/settings.ts");

      cfg.writeOrderConfig(${JSON.stringify(state)}, cfg.buildOrderConfig(null, [], []));
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = rt.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)} },
        cfg.readOrderConfig(${JSON.stringify(state)}),
      );
      runtime.schedulerStopped = true;
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const before = cfg.readOrderConfigState(${JSON.stringify(state)});
      let failure = null;
      try {
        await settings.updateConfiguredModel(owner, {
          expectedConfigSha256: before.sha256,
          model: { providerID: "opencode", id: "not-available" },
        });
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
      }
      const after = cfg.readOrderConfigState(${JSON.stringify(state)});
      console.log(JSON.stringify({
        failure,
        same: JSON.stringify(before) === JSON.stringify(after),
        sameRuntime: owner.current === runtime,
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      failure: string | null;
      same: boolean;
      sameRuntime: boolean;
    };

    expect(output.failure).toContain("not currently available");
    expect(output.same).toBe(true);
    expect(output.sameRuntime).toBe(true);
  });

  it("blocks Settings activation during OpenCode login/account mutation", () => {
    const repository = createRepository("settings-account-blocker");
    const state = tempDir("order-settings-account-blocker-");
    const binary = createFakeOpenCode();

    const output = bunEval(
      `var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const cfg = await import("./src/shell/config.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const settings = await import("./src/daemon/settings.ts");

      cfg.writeOrderConfig(${JSON.stringify(state)}, cfg.buildOrderConfig(null, [], []));
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = rt.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)} },
        cfg.readOrderConfig(${JSON.stringify(state)}),
      );
      runtime.schedulerStopped = true;
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const before = cfg.readOrderConfigState(${JSON.stringify(state)});

      runtime.openCodeAccountMutationActive = true;
      let mutationFailure = null;
      try {
        await settings.connectRepository(owner, {
          expectedConfigSha256: before.sha256,
          repositoryRoot: ${JSON.stringify(repository)},
          expectedManifestSha256:(await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(repository)})).manifestSha256,
          createManifestSha256:null,
          expectedGitIdentity:(await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(repository)})).gitIdentity,
          authorName:"Order Test", authorEmail:"order@example.invalid",
        });
      } catch (error) {
        mutationFailure = error instanceof Error ? error.message : String(error);
      }
      runtime.openCodeAccountMutationActive = false;

      runtime.openCodeAccountLogin = {
        id: "00000000-0000-4000-8000-000000000001",
        providerAttemptId: "provider-attempt",
        process: {},
        label: "fixture@example.com",
        authorizationUrl: "https://opencode.ai/console",
        instructions: "fixture",
        expiresAt: "2026-11-13T08:00:00.000Z",
      };
      let loginFailure = null;
      try {
        await settings.connectRepository(owner, {
          expectedConfigSha256: before.sha256,
          repositoryRoot: ${JSON.stringify(repository)},
          expectedManifestSha256:(await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(repository)})).manifestSha256,
          createManifestSha256:null,
          expectedGitIdentity:(await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(repository)})).gitIdentity,
          authorName:"Order Test", authorEmail:"order@example.invalid",
        });
      } catch (error) {
        loginFailure = error instanceof Error ? error.message : String(error);
      }
      runtime.openCodeAccountLogin = null;

      const after = cfg.readOrderConfigState(${JSON.stringify(state)});
      console.log(JSON.stringify({
        mutationFailure,
        loginFailure,
        same: JSON.stringify(before) === JSON.stringify(after),
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      mutationFailure: string | null;
      loginFailure: string | null;
      same: boolean;
    };

    expect(output.mutationFailure).toContain(
      "OpenCode account control is active",
    );
    expect(output.loginFailure).toContain("OpenCode login is active");
    expect(output.same).toBe(true);
  });

  it("blocks Settings activation while a Run is active", () => {
    const repository = createRepository("settings-active-run");
    const candidateRepository = createRepository(
      "settings-active-run-candidate",
    );
    const state = tempDir("order-settings-active-run-");

    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const cfg = await import("./src/shell/config.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const repo = await import("./src/shell/repository.ts");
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
        process.env,
        cfg.readOrderConfig(${JSON.stringify(state)}),
      );
      runtime.schedulerStopped = true;
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const work = await coord.createWorkItem(runtime, {
        projectId: "settings-active-run",
        schemaId: "change-v1",
        title: "Block Settings while active",
        concernIds: ["shell"],
      });
      sql.storeRun(database, {
        id: "run_77777777-7777-4777-8777-777777777777",
        workItemId: work.id,
        executionTaskId: null,
        stage: "IDEA",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: 1,
        baselineCommit: await repo.resolveHeadCommit(${JSON.stringify(repository)}),
        contextHash: "sha256:" + "7".repeat(64),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: "2026-11-13T08:00:00.000Z",
        endedAt: null,
      });
      const before = cfg.readOrderConfigState(${JSON.stringify(state)});
      let failure = null;
      try {
        await settings.connectRepository(owner, {
          expectedConfigSha256: before.sha256,
          repositoryRoot: ${JSON.stringify(candidateRepository)},
          expectedManifestSha256:(await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(candidateRepository)})).manifestSha256,
          createManifestSha256:null,
          expectedGitIdentity:(await settingsReadiness.inspectRepositoryCandidate(${JSON.stringify(candidateRepository)})).gitIdentity,
          authorName:"Order Test", authorEmail:"order@example.invalid",
        });
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
      }
      const after = cfg.readOrderConfigState(${JSON.stringify(state)});
      console.log(JSON.stringify({
        failure,
        same: JSON.stringify(before) === JSON.stringify(after),
        sameRuntime: owner.current === runtime,
      }));
      database.close();
    `) as { failure: string | null; same: boolean; sameRuntime: boolean };

    expect(output.failure).toContain("Order Run is active");
    expect(output.same).toBe(true);
    expect(output.sameRuntime).toBe(true);
  });

  it("rejects stale/conflicting document-root changes and active repository work without mutation", () => {
    const repository = createRepository("document-root-admission");
    const state = tempDir("order-document-root-admission-");

    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");

      const fs = await import("node:fs");
      const path = await import("node:path");
      const project = await import("./src/shell/project.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const shellRuntime = await import("./src/shell/runtime.ts");
      const daemonRuntime = await import("./src/daemon/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const settings = await import("./src/daemon/settings.ts");
      const repo = await import("./src/shell/repository.ts");
      const config = await import("./src/shell/config.ts");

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
      config.writeOrderConfig(runtime.stateRoot,runtime.config);
      const originalConfig=settings.orderConfigState(owner);
      const created = await coord.createWorkItem(runtime, {
        projectId: "document-root-admission",
        schemaId: "change-v1",
        title: "Migration admission",
        concernIds: ["shell"],
      });
      const manifest = await project.readValidatedProjectManifestSnapshot(
        ${JSON.stringify(repository)},
      );
      const manifestPath = path.join(${JSON.stringify(repository)}, "pontivus-order.toml");
      const originalManifest = fs.readFileSync(manifestPath, "utf8");

      let stale = null;
      try {
        await settings.migrateWorkItemDocumentRoot(owner, {
          repositoryRoot: ${JSON.stringify(repository)},
          expectedManifestSha256: "sha256:" + "0".repeat(64),
          targetWorkItemsRoot: "docs/order/stale-target",
        });
      } catch (error) {
        stale = error instanceof Error ? error.message : String(error);
      }

      const conflictRoot = path.join(${JSON.stringify(repository)}, "docs/order/conflict-target");
      fs.mkdirSync(conflictRoot, { recursive: true });
      fs.writeFileSync(path.join(conflictRoot, "conflict.txt"), "not the governed tree\\n");
      let conflict = null;
      try {
        await settings.migrateWorkItemDocumentRoot(owner, {
          repositoryRoot: ${JSON.stringify(repository)},
          expectedManifestSha256: manifest.sha256,
          targetWorkItemsRoot: "docs/order/conflict-target",
        });
      } catch (error) {
        conflict = error instanceof Error ? error.message : String(error);
      }
      fs.rmSync(conflictRoot, { recursive: true, force: true });

      sql.updateWorkItemLifecycle(database, created.id, {
        stage: "EXECUTION",
        status: "ACTIVE",
        outcome: null,
      });
      let execution = null;
      try {
        await settings.migrateWorkItemDocumentRoot(owner, {
          repositoryRoot: ${JSON.stringify(repository)},
          expectedManifestSha256: manifest.sha256,
          targetWorkItemsRoot: "docs/order/execution-target",
        });
      } catch (error) {
        execution = error instanceof Error ? error.message : String(error);
      }

      sql.updateWorkItemLifecycle(database, created.id, {
        stage: "AWAITING_ACCEPTANCE",
        status: "ACTIVE",
        outcome: null,
      });
      let acceptance = null;
      let acceptanceDisconnect = null;
      try {
        await settings.migrateWorkItemDocumentRoot(owner, {
          repositoryRoot: ${JSON.stringify(repository)},
          expectedManifestSha256: manifest.sha256,
          targetWorkItemsRoot: "docs/order/acceptance-target",
        });
      } catch (error) {
        acceptance = error instanceof Error ? error.message : String(error);
      }
      try {
        await settings.disconnectRepository(owner, {
          repositoryRoot: ${JSON.stringify(repository)},
          expectedConfigSha256: originalConfig.sha256,
        });
      } catch (error) {
        acceptanceDisconnect = error instanceof Error ? error.message : String(error);
      }

      sql.updateWorkItemLifecycle(database, created.id, {
        stage: "PLAN",
        status: "ACTIVE",
        outcome: null,
      });
      const baseline = await repo.resolveHeadCommit(${JSON.stringify(repository)});
      sql.storeRun(database, {
        id: shellRuntime.newRunId(),
        workItemId: created.id,
        executionTaskId: null,
        stage: "PLAN",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "WAITING_FOR_INPUT",
        attempt: 1,
        baselineCommit: baseline,
        contextHash: "sha256:" + "d".repeat(64),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: "2026-11-13T08:00:00.000Z",
        endedAt: null,
      });
      let activeRun = null;
      try {
        await settings.migrateWorkItemDocumentRoot(owner, {
          repositoryRoot: ${JSON.stringify(repository)},
          expectedManifestSha256: manifest.sha256,
          targetWorkItemsRoot: "docs/order/run-target",
        });
      } catch (error) {
        activeRun = error instanceof Error ? error.message : String(error);
      }

      console.log(JSON.stringify({
        stale,
        conflict,
        execution,
        acceptance,
        acceptanceDisconnect,
        configUnchanged: settings.orderConfigState(owner).sha256 === originalConfig.sha256,
        acceptanceTargetExists: fs.existsSync(path.join(${JSON.stringify(repository)}, "docs/order/acceptance-target")),
        activeRun,
        manifestUnchanged: fs.readFileSync(manifestPath, "utf8") === originalManifest,
        oldRootExists: fs.existsSync(path.join(${JSON.stringify(repository)}, "docs/order/work-items")),
        staleTargetExists: fs.existsSync(path.join(${JSON.stringify(repository)}, "docs/order/stale-target")),
        executionTargetExists: fs.existsSync(path.join(${JSON.stringify(repository)}, "docs/order/execution-target")),
        runTargetExists: fs.existsSync(path.join(${JSON.stringify(repository)}, "docs/order/run-target")),
      }));
      database.close();
    `) as Record<string, unknown>;

    expect(String(output.stale)).toContain("manifest changed");
    expect(String(output.conflict)).toContain("conflicting bytes");
    expect(String(output.execution)).toContain(
      "repository signed work is active",
    );
    expect(String(output.acceptance)).toContain(
      "repository signed work is active",
    );
    expect(String(output.acceptanceDisconnect)).toContain(
      "repository disconnect is blocked by signed work",
    );
    expect(output.configUnchanged).toBe(true);
    expect(output.acceptanceTargetExists).toBe(false);
    expect(String(output.activeRun)).toContain("active Run");
    expect(output.manifestUnchanged).toBe(true);
    expect(output.oldRootExists).toBe(true);
    expect(output.staleTargetExists).toBe(false);
    expect(output.executionTargetExists).toBe(false);
    expect(output.runTargetExists).toBe(false);
  });
  it("U2-DEC06-LIBRARY-SAVE-ADOPT", () => {
    const state = tempDir("order-settings-library-adopt-");
    const output = bunEval(
      `
      const cfg = await import("./src/shell/config.ts");
      const store = await import("./src/shell/agent-instructions-config.ts");
      const settings = await import("./src/daemon/settings.ts");
      const stateRoot = ${JSON.stringify(state)};
      cfg.writeOrderConfig(stateRoot, cfg.buildOrderConfig(null, [], []));
      const before = store.readAgentInstructionsState(stateRoot);
      const library = settings.agentSkillLibraryState();
      const curated = before.configuration.skills.filter(
        (skill) => "origin" in skill && skill.origin.kind === "CURATED");
      const saved = store.writeAgentInstructionsExpected(
        stateRoot, before.sha256, before.configuration);
      const after = store.readAgentInstructionsState(stateRoot);
      console.log(JSON.stringify({
        records: library.catalog.records.length,
        sha: library.sha256,
        curated: curated.length,
        saved: saved !== null && saved.sha256 === after.sha256,
        preserved: JSON.stringify(after.configuration) === JSON.stringify(before.configuration),
        catalogUnchanged: settings.agentSkillLibraryState().sha256 === library.sha256,
      }));
    `,
    ) as {
      records: number;
      sha: string;
      curated: number;
      saved: boolean;
      preserved: boolean;
      catalogUnchanged: boolean;
    };
    expect(output.records).toBe(10);
    expect(output.sha).toBe(
      "sha256:cb095c239c6eb53fc783ea6ae769b1290ab8cf381abdb7ab874c0cef7c61d9d6",
    );
    expect(output.curated).toBe(10);
    expect(output.saved).toBe(true);
    expect(output.preserved).toBe(true);
    expect(output.catalogUnchanged).toBe(true);
  });

  it("U2-DEC06-LIBRARY-SAVE-CONFLICT", () => {
    const state = tempDir("order-settings-library-conflict-");
    const output = bunEval(
      `
      const cfg = await import("./src/shell/config.ts");
      const store = await import("./src/shell/agent-instructions-config.ts");
      const core = await import("./src/core/agent-instructions.ts");
      const crypto = await import("node:crypto");
      const stateRoot = ${JSON.stringify(state)};
      cfg.writeOrderConfig(stateRoot, cfg.buildOrderConfig(null, [], []));
      const before = store.readAgentInstructionsState(stateRoot);
      const outcome = (fn) => { try { fn(); return null; } catch (error) {
        return error instanceof Error ? error.message : String(error); } };
      const stale = store.writeAgentInstructionsExpected(
        stateRoot, "sha256:" + "0".repeat(64), before.configuration);
      const unqualified = outcome(() => store.assertInstructionCatalogIntegrity({
        ...before.configuration,
        skills: [...before.configuration.skills, {
          id: "unreviewed-skill", name: "Unreviewed", markdown: "# unreviewed", origin: { kind: "LOCAL" },
        }],
      }));
      const tampered = outcome(() => core.validateSkillSourceRecords(
        {
          ...before.configuration,
          skills: before.configuration.skills.map((skill) =>
            "origin" in skill && skill.origin.kind === "CURATED"
              ? { ...skill, markdown: "# tampered" } : skill),
        },
        store.readAgentSkillLibrary(),
        (text) => "sha256:" + crypto.createHash("sha256").update(text).digest("hex"),
      ));
      const after = store.readAgentInstructionsState(stateRoot);
      const newSkill = { id: "local/12345678-1234-4123-8123-123456789abc", name: "Local authored method",
        markdown: "# Local method", origin: { kind: "LOCAL" } };
      const candidate = { ...after.configuration, skills: [...after.configuration.skills, newSkill] };
      const created = store.writeAgentInstructionsExpected(stateRoot, after.sha256, candidate);
      const current = store.readAgentInstructionsState(stateRoot);
      const invalidOrigin = outcome(() => store.assertInstructionCatalogIntegrity({
        ...current.configuration, skills: current.configuration.skills.map(skill =>
          skill.id === newSkill.id ? { ...skill, origin: { kind: "CURATED", sourceId: "moka/grill-me" } } : skill),
      }, current.configuration));
      const removed = outcome(() => store.assertInstructionCatalogIntegrity(after.configuration, current.configuration));
      console.log(JSON.stringify({
        stale: stale === null,
        unqualified,
        tampered,
        unchanged: after.sha256 === before.sha256,
        skillCount: after.configuration.skills.length,
        localCreated: created !== null && created.sha256 === current.sha256 &&
          JSON.stringify(current.configuration.skills.find(skill => skill.id === newSkill.id)) === JSON.stringify(newSkill),
        unrelatedUnchanged: JSON.stringify(current.configuration.assignments) === JSON.stringify(before.configuration.assignments) &&
          JSON.stringify(current.configuration.prompts) === JSON.stringify(before.configuration.prompts) &&
          JSON.stringify(current.configuration.modelSelection) === JSON.stringify(before.configuration.modelSelection),
        invalidOrigin,
        removed,
      }));
    `,
    ) as {
      stale: boolean;
      unqualified: string | null;
      tampered: string | null;
      unchanged: boolean;
      skillCount: number;
      localCreated: boolean;
      unrelatedUnchanged: boolean;
      invalidOrigin: string | null;
      removed: string | null;
    };
    expect(output.stale).toBe(true);
    expect(output.unqualified).toContain("unqualified skill");
    expect(output.tampered).not.toBeNull();
    expect(output.unchanged).toBe(true);
    expect(output.skillCount).toBe(22);
    expect(output.localCreated).toBe(true);
    expect(output.unrelatedUnchanged).toBe(true);
    expect(output.invalidOrigin).toContain("preserves skill origin");
    expect(output.removed).toContain("preserves the existing skill");
  });
});
describe("settings model-selection persistence (D06.1)", () => {
  it("saves a modelSelection edit with a fresh whole-config SHA and fails closed on a stale hash", () => {
    const state = tempDir("order-settings-model-selection-");
    const binary = createFakeOpenCode();

    const output = bunEval(
      `
      const cfg = await import("./src/shell/config.ts");
      const store = await import("./src/shell/agent-instructions-config.ts");
      const server = await import("./src/daemon/server.ts");
      const stateRoot = ${JSON.stringify(state)};
      cfg.writeOrderConfig(stateRoot, cfg.buildOrderConfig(null, [], []));

      const before = store.readAgentInstructionsState(stateRoot);
      const assignmentModels = [{
        kind: "CHANGE", stage: "EXECUTION", role: "BUILDER", qa: false,
        model: { providerID: "opencode", id: "assignment-only-model" },
      }];
      const proposed = { ...before.configuration, modelSelection: { assignmentModels } };

      const saved = store.writeAgentInstructionsExpected(stateRoot, before.sha256, proposed);
      const afterSave = store.readAgentInstructionsState(stateRoot);
      const stale = store.writeAgentInstructionsExpected(stateRoot, before.sha256, proposed);
      const afterStale = store.readAgentInstructionsState(stateRoot);

      // The daemon maps the stale-write TypeError to HTTP 409 CURRENT_STATE_CONFLICT.
      const conflict = server.classifyHttpFailure(
        new TypeError("Order agent instructions changed since they were loaded"),
      );

      let changedSkillId = null;
      try {
        store.writeAgentInstructionsExpected(stateRoot, afterStale.sha256, {
          ...afterStale.configuration,
          skills: afterStale.configuration.skills.map((skill, index) =>
            index === 0 ? { ...skill, id: "mutated-skill-id" } : skill),
        });
      } catch (error) {
        changedSkillId = error instanceof Error ? error.message : String(error);
      }
      let changedAssignmentKey = null;
      try {
        store.writeAgentInstructionsExpected(stateRoot, afterStale.sha256, {
          ...afterStale.configuration,
          assignments: afterStale.configuration.assignments.map((assignment, index) =>
            index === 0 ? { ...assignment, qa: !assignment.qa } : assignment),
        });
      } catch (error) {
        changedAssignmentKey = error instanceof Error ? error.message : String(error);
      }

      console.log(JSON.stringify({
        beforeSha: before.sha256,
        savedSha: saved === null ? null : saved.sha256,
        savedModel: saved === null ? null : saved.configuration.modelSelection.assignmentModels[0].model,
        afterSaveSha: afterSave.sha256,
        afterSaveHasInventory: afterSave.configuration.skills.length + "/" +
          afterSave.configuration.prompts.length + "/" + afterSave.configuration.assignments.length,
        stale,
        afterStaleSha: afterStale.sha256,
        bufferPreserved: JSON.stringify(afterSave) === JSON.stringify(afterStale),
        conflict,
        changedSkillId,
        changedAssignmentKey,
      }));
    `,
      providerEnvironment(binary, state),
    ) as {
      beforeSha: string;
      savedSha: string | null;
      savedModel: { providerID: string; id: string } | null;
      afterSaveSha: string;
      afterSaveHasInventory: string;
      stale: unknown;
      afterStaleSha: string;
      bufferPreserved: boolean;
      conflict: { status: number; code: string };
      changedSkillId: string | null;
      changedAssignmentKey: string | null;
    };

    expect(output.savedSha).not.toBeNull();
    expect(output.savedSha).not.toBe(output.beforeSha);
    expect(output.savedSha).toBe(output.afterSaveSha);
    expect(output.savedModel).toEqual({
      providerID: "opencode",
      id: "assignment-only-model",
    });
    expect(output.afterSaveHasInventory).toBe("12/13/22");
    expect(output.stale).toBeNull();
    expect(output.afterStaleSha).toBe(output.afterSaveSha);
    expect(output.bufferPreserved).toBe(true);
    expect(output.conflict).toMatchObject({
      status: 409,
      code: "CURRENT_STATE_CONFLICT",
    });
    expect(output.changedSkillId).toContain("fixed");
    expect(output.changedAssignmentKey).toContain("fixed");
  });

});

describe("conditional selector lifecycle under model selection (D06.1/D06.4)", () => {
  it("leaves conditional-selector validation and retention unchanged by model-selection edits", () => {
    const repository = createRepository("order");
    const state = tempDir("order-settings-model-selectors-");
    const binary = createFakeOpenCode();

    const output = bunEval(
      `
      const cfg = await import("./src/shell/config.ts");
      const core = await import("./src/core/agent-instructions.ts");
      const settings = await import("./src/daemon/settings.ts");
      const fs = await import("node:fs");

      const shipped = core.parseAgentInstructionsConfig(
        new Uint8Array(fs.readFileSync("resources/agent-instructions.json")),
      );
      const repository = ${JSON.stringify(repository)};
      const connected = cfg.buildOrderConfig(
        { providerID: "opencode", id: "glm-5.3-flash-free" }, [repository], [],
      );
      const disconnected = cfg.buildOrderConfig(null, [], []);
      const assignmentModels = [{
        kind: "CHANGE", stage: "EXECUTION", role: "BUILDER", qa: false,
        model: { providerID: "opencode", id: "assignment-only-model" },
      }];
      const withSelection = (assignments) => ({
        ...shipped,
        modelSelection: { assignmentModels },
        assignments,
      });
      const withExtraSelector = (selector) => withSelection(shipped.assignments.map((assignment, index) =>
        index === 0
          ? { ...assignment, conditional: [...assignment.conditional, selector] }
          : assignment,
      ));
      const selector = (projectId, concernId) => ({
        skillId: shipped.skills[0].id, projectId, concernId,
      });
      const outcome = (promise) => promise.then(() => null, (error) =>
        error instanceof Error ? error.message : String(error));

      const modelOnlyEdit = await outcome(settings.validateInstructionSelectors(
        connected, shipped, withSelection(shipped.assignments),
      ));
      const unknownProject = await outcome(settings.validateInstructionSelectors(
        connected, shipped, withExtraSelector(selector("unconfigured-project", "shell")),
      ));
      const unknownConcern = await outcome(settings.validateInstructionSelectors(
        connected, shipped, withExtraSelector(selector("order", "no-such-concern")),
      ));
      const retainedAfterDisconnect = await outcome(settings.validateInstructionSelectors(
        disconnected, shipped, withSelection(shipped.assignments),
      ));
      const newSelectorAfterDisconnect = await outcome(settings.validateInstructionSelectors(
        disconnected, shipped, withExtraSelector(selector("order", "shell")),
      ));

      console.log(JSON.stringify({
        modelOnlyEdit, unknownProject, unknownConcern,
        retainedAfterDisconnect, newSelectorAfterDisconnect,
      }));
    `,
      providerEnvironment(binary, state),
    ) as {
      modelOnlyEdit: string | null;
      unknownProject: string | null;
      unknownConcern: string | null;
      retainedAfterDisconnect: string | null;
      newSelectorAfterDisconnect: string | null;
    };

    expect(output.modelOnlyEdit).toBeNull();
    expect(output.unknownProject).toContain(
      "conditional instruction selector requires a configured READY project",
    );
    expect(output.unknownConcern).toContain(
      "conditional instruction selector requires an exact manifest concern",
    );
    expect(output.retainedAfterDisconnect).toBeNull();
    expect(output.newSelectorAfterDisconnect).toContain(
      "conditional instruction selector requires a configured READY project",
    );
  });
});
