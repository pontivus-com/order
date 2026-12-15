/**
 * Bun-only scenario child for the daemon lifecycle proof. Every value printed
 * as JSON is a canonical fact or id read back from production storage; no
 * database handle, runtime, provider or server object crosses this boundary.
 * The signed WorkItem fixtures are produced by the released daemon-fixtures.ts
 * owner, never by copied seed programs. Assertion failures exit nonzero.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import * as http from "node:http";
import { dirname, join } from "node:path";
import { z } from "zod";

import {
  AgentInstructionsConfigV3Schema,
  ArtifactRefSchema,
  type OrderConfigV5,
  ProjectIdSchema,
  ProjectWorkflowSettingsSchema,
  RepositoryPathSchema,
  RunSchema,
  type Approval,
  type RunId,
  type WorkItem,
} from "../src/core/contracts.ts";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import {
  readArtifactContent,
  saveArtifactContent,
} from "../src/daemon/artifact-commands.ts";
import {
  approvalContext,
  approvalFreshness,
  computeSignoffPackage,
  listExecutionTasks,
  requireDurableCoordinatorOwnership,
} from "../src/daemon/approval-authority.ts";
import {
  currentFileArtifact,
  currentStageCompletionArtifacts,
  currentStageDraftArtifacts,
  getWorkItem,
  listArtifacts,
  resolveStageContextState,
} from "../src/daemon/authority.ts";
import {
  createWorkItem,
  listCurrentLifecycleArtifacts,
  readArtifactProposalTarget,
  reconcileSources,
  reconcileWorkItemAuthority,
  startStageRun,
} from "../src/daemon/coordinator.ts";
import {
  appendRunEvent,
  getRun,
  insertRun,
  listRunEvents,
  listRuns,
  nextAttempt,
  updateRun,
} from "../src/daemon/run.ts";
import {
  createCoordinatorRuntime,
  type CoordinatorRuntime,
} from "../src/daemon/runtime.ts";
import { classifyHttpFailure, startOrderDaemon } from "../src/daemon/server.ts";
import { stageCompletionOutcomes, stagePrompt } from "../src/daemon/stage-prompt.ts";
import {
  readAgentInstructionsState,
  writeAgentInstructionsExpected,
} from "../src/shell/agent-instructions-config.ts";
import { buildOrderConfig, writeOrderConfig } from "../src/shell/config.ts";
import {
  adoptProposalPatch,
  requireProposalIntentStagingAbsent,
  verifyProposalPatchAdoption,
} from "../src/shell/proposal-patch.ts";
import { resolveHeadCommit } from "../src/shell/repository.ts";
import {
  claimStateRootCustody,
  loadDaemonToken,
  newArtifactRefId,
  newRunEventId,
  newRunId,
  nowIsoDateTime,
  settleStateRootCustody,
  sha256,
  sha256Text,
  statePaths,
} from "../src/shell/runtime.ts";
import {
  closeOrderDatabase,
  loadArtifactsForWorkItem,
  openOrderDatabase,
  promoteIdeaToR1,
  storeArtifact,
  updateWorkItemLifecycle,
} from "../src/shell/sqlite.ts";
import {
  conformStage,
  prepareSignoffFixture,
  signOffFixture,
} from "./daemon-fixtures.ts";

const StartupCustodyScenarioSchema = z.strictObject({
  refusal: z.string(),
  tokenCreated: z.boolean(),
  finalCustody: z.string(),
  itemUnchanged: z.boolean(),
  runsUnchanged: z.boolean(),
});
export type StartupCustodyScenarioOutput = z.infer<typeof StartupCustodyScenarioSchema>;

const ForegroundLossScenarioSchema = z.strictObject({
  competingRefused: z.boolean(),
  refusal: z.string(),
  unchanged: z.boolean(),
  retained: z.string(),
  runCount: z.number().int(),
  custody: z.string(),
});
export type ForegroundLossScenarioOutput = z.infer<typeof ForegroundLossScenarioSchema>;

const ShutdownCustodyScenarioSchema = z.strictObject({
  during: z.strictObject({
    stopped: z.boolean(),
    custody: z.string(),
    databaseOpen: z.boolean(),
  }),
  rejected: z.number().int(),
  admittedStatus: z.number().int(),
  databaseClosed: z.boolean(),
  after: z.string(),
});
export type ShutdownCustodyScenarioOutput = z.infer<typeof ShutdownCustodyScenarioSchema>;

const StageFailureScenarioSchema = z.strictObject({
  runStatus: z.string(),
  stage: z.string(),
  completionCount: z.number().int(),
  failures: z.array(z.string()),
  terminalClassification: z.string().nullable(),
  refusal: z.string().nullable(),
  offeredArtifactCount: z.number().int(),
});
export type StageFailureScenarioOutput = z.infer<typeof StageFailureScenarioSchema>;

const SchemaOutcomeScenarioSchema = z.strictObject({
  runStatus: z.string(),
  stage: z.string(),
  failures: z.array(z.string()),
  terminalClassification: z.string().nullable(),
  refusal: z.string().nullable(),
  allowedOutcomes: z.array(z.string()),
});
export type SchemaOutcomeScenarioOutput = z.infer<typeof SchemaOutcomeScenarioSchema>;

const BoundR1ScenarioSchema = z.strictObject({
  runStatus: z.string(),
  stage: z.string(),
  conformanceOutput: z.array(z.string()),
  expectedArtifact: z.string(),
  terminalClassification: z.string().nullable(),
  providerEffects: z.array(z.string()),
  failure: z.strictObject({ detail: z.string() }).nullable(),
});
export type BoundR1ScenarioOutput = z.infer<typeof BoundR1ScenarioSchema>;

const R3AcceptedArtifactSchema = z.strictObject({
  acceptedArtifactId: z.string(),
  offeredIds: z.array(z.string()),
  staleOfferedIds: z.array(z.string()),
  acceptCount: z.number().int(),
  conformanceRunStatus: z.string(),
  completionCount: z.number().int(),
});
export type R3AcceptedArtifactOutput = z.infer<typeof R3AcceptedArtifactSchema>;

const ClassifiedFailureSchema = z.object({
  status: z.number().int(),
  code: z.string(),
  message: z.string(),
  sourceDiagnostic: z.unknown(),
  staleAuthorityOwner: z.string().nullable(),
});

const SignoffRecoveryScenarioSchema = z.strictObject({
  error: z.string().nullable(),
  classified: ClassifiedFailureSchema.nullable(),
  stage: z.string(),
  status: z.string(),
  projectionUnchanged: z.boolean(),
  artifactCountUnchanged: z.boolean(),
  bytesUnchanged: z.boolean(),
  wrongOwnerError: z.string().nullable(),
  wrongOwnerStateUnchanged: z.boolean(),
  reconciled: z.strictObject({
    stage: z.string(),
    status: z.string(),
    outcome: z.string().nullable(),
  }),
  recoveryArtifactCountUnchanged: z.boolean(),
  recoveryBytesUnchanged: z.boolean(),
});
export type SignoffRecoveryScenarioOutput = z.infer<typeof SignoffRecoveryScenarioSchema>;

const SourcePreconditionScenarioSchema = z.strictObject({
  verdict: z
    .object({ fresh: z.boolean(), changedOwners: z.array(z.string()) })
    .nullable(),
  classification: ClassifiedFailureSchema.nullable(),
  message: z.string(),
  workItemUnchanged: z.boolean(),
  runCount: z.number().int(),
});
export type SourcePreconditionScenarioOutput = z.infer<typeof SourcePreconditionScenarioSchema>;

const CurrentLifecycleScenarioSchema = z.strictObject({
  count: z.number().int(),
  draftCount: z.number().int(),
  oldId: z.string(),
  currentId: z.string().nullable(),
  currentHash: z.string().nullable(),
  text: z.string(),
});
export type CurrentLifecycleScenarioOutput = z.infer<typeof CurrentLifecycleScenarioSchema>;

const DirectEditScenarioSchema = z.strictObject({
  saved: z.strictObject({ tag: z.literal("UPDATED"), sha256: z.string() }),
  stage: z.string(),
  originalPlanId: z.string(),
  currentPlanId: z.string().nullable(),
  currentPlanSha256: z.string().nullable(),
  draftCount: z.number().int(),
  draftSha256: z.string().nullable(),
  promptHasDraft: z.boolean(),
  completionArtifactId: z.string().nullable(),
  promptHasCompletionBinding: z.boolean(),
  conformanceCount: z.number().int(),
  r3Rejected: z.boolean(),
  planPath: z.string(),
  r3Path: z.string(),
});
export type DirectEditScenarioOutput = z.infer<typeof DirectEditScenarioSchema>;

const ProposalReconcileScenarioSchema = z.strictObject({
  startupRecovered: z.boolean(),
  proposalEventId: z.string(),
  intentEventId: z.string(),
  adoptionRequestCount: z.number().int(),
  adoptionRequestEventId: z.string().nullable(),
  adoptionRequestProposalEventId: z.string().nullable(),
  disposition: z
    .object({
      tag: z.string(),
      disposition: z.string(),
      proposalEventId: z.string(),
      adoptedArtifactRefId: z.string(),
    })
    .nullable(),
  exactRefs: z.array(z.string()),
  runStatus: z.string(),
  runClassification: z.string().nullable(),
  content: z.string(),
  stage: z.string(),
  proposalPath: z.string(),
});
export type ProposalReconcileScenarioOutput = z.infer<typeof ProposalReconcileScenarioSchema>;

type ScenarioArgs = readonly string[];

const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};

const requireBinary = (): string => {
  const value = process.env.PONTIVUS_ORDER_OPENCODE_BIN;
  if (value === undefined) throw new TypeError("missing provider binary environment");
  return value;
};

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Strict v5 OrderConfig + strict v3 AgentInstructionsConfigV3: the one
 * registered Project "fixture" is fenced to its exact canonical Git root. The
 * strict selector admits no global/default fallback, so every successor
 * binding resolves against this exact row rather than a stale fixture. The
 * model matches the fake provider's only offered model so the bound method
 * stays productive. No assertion or production path is weakened. */
const registerStrictFixtureState = (
  stateRoot: string,
  repositoryRoot: string,
): OrderConfigV5 => {
  const projectId = ProjectIdSchema.parse("fixture");
  const config = buildOrderConfig([repositoryRoot], [
    { projectId, repositoryRoot, referenceRoots: [] },
  ]);
  writeOrderConfig(stateRoot, config);
  const current = readAgentInstructionsState(stateRoot);
  const configuration = AgentInstructionsConfigV3Schema.parse({
    ...current.configuration,
    projectSettings: [
      ProjectWorkflowSettingsSchema.parse({
        projectId,
        repositoryRoot,
        defaultModel: { providerID: "opencode", id: "glm-5.3-flash-free" },
        assignmentOverrides: [],
        assignmentModels: [],
        promptOverrides: [],
        skillOverrides: [],
      }),
    ],
  });
  if (writeAgentInstructionsExpected(stateRoot, current.sha256, configuration) === null)
    throw new TypeError("fixture Project settings row could not be adopted");
  return config;
};

const openRuntime = (
  repositoryRoot: string,
  stateRoot: string,
): { database: ReturnType<typeof openOrderDatabase>; runtime: CoordinatorRuntime } => {
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  return { database, runtime };
};

const LEGACY_STAGE_PATHS = Object.freeze({
  R1: "docs/r1.md",
  R2: "docs/r2.md",
  DESIGN: "docs/design.md",
  PLAN: "docs/plan.md",
  R3: "docs/r3.md",
} as const);

const LEGACY_AUTHORITY_LAYERS = Object.freeze({
  R1: "P1",
  R2: "P3",
  DESIGN: "P6",
  PLAN: "P7",
  R3: "P7",
} as const);

const PRE_SIGNOFF_STAGES = ["R1", "R2", "DESIGN", "PLAN", "R3"] as const;

/** Conformed AWAITING_SIGNOFF WorkItem, previously built by seedSignoffScript,
 * now owned by the released typed fixture module. Sign-off is deliberately a
 * separate step: the sign-off-inspection case must observe the pre-signoff
 * owner, exactly as the injected program did before its process.exit(0). */
const seedPreparedFixture = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
): Promise<WorkItem> => {
  const work = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
  for (const stage of PRE_SIGNOFF_STAGES) {
    const artifact = await currentFileArtifact(
      runtime,
      work,
      RepositoryPathSchema.parse(LEGACY_STAGE_PATHS[stage]),
      stage,
      LEGACY_AUTHORITY_LAYERS[stage],
    );
    await conformStage(runtime, work.id, stage, artifact);
  }
  return work;
};

const seedSignedFixture = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
): Promise<{ work: WorkItem; approval: Approval }> => {
  const work = await seedPreparedFixture(runtime, repositoryRoot);
  const approval = await signOffFixture(runtime, work.id, "human");
  return { work, approval };
};

const custodyState = (stateRoot: string): string =>
  z
    .object({ state: z.string() })
    .parse(JSON.parse(readFileSync(statePaths(stateRoot).custody, "utf8"))).state;

const startupCustody = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  claimStateRootCustody(state);
  const { database, runtime } = openRuntime(repository, state);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repository);
    writeOrderConfig(runtime.stateRoot, buildOrderConfig(runtime.config.repositoryRoots, []));
    requireDurableCoordinatorOwnership(runtime);
    // Shared durable validation must not consume unavailable local material.
    const movedRoot = repository + ".unavailable";
    renameSync(repository, movedRoot);
    try {
      requireDurableCoordinatorOwnership(runtime);
    } finally {
      renameSync(movedRoot, repository);
    }
    const before = JSON.stringify(getWorkItem(runtime, work.id));
    const beforeRuns = JSON.stringify(listRuns(runtime, work.id));
    database
      .query("UPDATE approvals SET packageHash=?2 WHERE id=?1")
      .run(approval.id, sha256Text("corrupt durable package"));
    await closeOrderDatabase(runtime.stateRoot, database);
    let refusal = "";
    try {
      const daemon = await startOrderDaemon({
        ...process.env,
        PONTIVUS_ORDER_STATE_ROOT: runtime.stateRoot,
        PONTIVUS_ORDER_BIND: "127.0.0.1:" + String(20000 + (process.pid % 20000)),
      });
      await daemon.stop();
    } catch (error) {
      refusal = errorMessage(error);
    }
    const tokenCreated = existsSync(statePaths(runtime.stateRoot).daemonToken);
    const finalCustody = custodyState(runtime.stateRoot);
    const reopened = openOrderDatabase(runtime.stateRoot);
    const observed = createCoordinatorRuntime(
      reopened,
      runtime.stateRoot,
      process.env,
      runtime.config,
    );
    try {
      console.log(
        JSON.stringify(
          StartupCustodyScenarioSchema.parse({
            refusal,
            tokenCreated,
            finalCustody,
            itemUnchanged:
              JSON.stringify(getWorkItem(observed, work.id)) === before,
            runsUnchanged: JSON.stringify(listRuns(observed, work.id)) === beforeRuns,
          }),
        ),
      );
    } finally {
      reopened.close();
    }
  } finally {
    // A failed case must not leak a still-open handle.
    try {
      database.close();
    } catch {
      // already closed by closeOrderDatabase
    }
  }
};

const foregroundLoss = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  claimStateRootCustody(state);
  const { database, runtime } = openRuntime(repository, state);
  let child: ReturnType<typeof Bun.spawn> | undefined;
  try {
    const { work, approval } = await seedSignedFixture(runtime, repository);
    writeOrderConfig(state, buildOrderConfig(runtime.config.repositoryRoots, []));
    const task = (await listExecutionTasks(runtime, work.id))[0];
    if (task === undefined) throw new TypeError("signed fixture has no execution task");
    const context = await approvalContext(runtime, approval, task, "BUILDER");
    const abandoned = RunSchema.parse({
      id: newRunId(),
      workItemId: work.id,
      executionTaskId: task.id,
      stage: "EXECUTION",
      mode: "UNATTENDED",
      role: "BUILDER",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: approval.baselineCommit,
      contextHash: context.contextHash,
      providerSessionId: null,
      terminalClassification: null,
      startedAt: nowIsoDateTime(),
      endedAt: null,
    });
    await closeOrderDatabase(state, database);
    const probe = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () => new Response("probe"),
    });
    const port = probe.port;
    await probe.stop(true);
    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      PONTIVUS_ORDER_STATE_ROOT: state,
      PONTIVUS_ORDER_BIND: "127.0.0.1:" + String(port),
    };
    delete environment.INVOCATION_ID;
    const ready = state + "/foreground-ready";
    const childScript = [
      'const fs=await import("node:fs");',
      'const srv=await import("./src/daemon/server.ts");',
      'const runStore=await import("./src/daemon/run.ts");',
      'const daemon=await srv.startOrderDaemon(process.env);',
      'const run=' + JSON.stringify(abandoned) + ";",
      'daemon.database.query("UPDATE executionTasks SET state=\'RUNNING\' WHERE id=?1").run(run.executionTaskId);',
      "runStore.insertRun(daemon.coordinator,run);",
      'fs.writeFileSync(' + JSON.stringify(ready) + ',"ready");',
      "await new Promise(()=>{});",
    ].join("\n");
    child = Bun.spawn(["bun", "--eval", childScript], {
      env: environment,
      stdout: "ignore",
      stderr: "inherit",
    });
    try {
      for (let i = 0; i < 500 && !existsSync(ready); i++) {
        if (child.exitCode !== null) throw new Error("foreground daemon exited before admission");
        await Bun.sleep(10);
      }
      if (!existsSync(ready)) throw new Error("foreground daemon did not become ready");
      const paths = statePaths(state);
      const record = z
        .object({ state: z.string(), mode: z.string(), pid: z.number() })
        .parse(JSON.parse(readFileSync(paths.custody, "utf8")));
      if (record.state !== "OWNED" || record.mode !== "FOREGROUND" || record.pid !== child.pid)
        throw new Error("wrong live custody");
      let competingRefused = false;
      try {
        const other = await startOrderDaemon(environment);
        await other.stop();
      } catch {
        competingRefused = true;
      }
      child.kill("SIGKILL");
      await child.exited;
      const snapshot = (): string =>
        JSON.stringify(
          Object.fromEntries(
            [
              paths.custody,
              paths.database,
              paths.database + "-wal",
              paths.database + "-shm",
              paths.daemonToken,
              paths.config,
            ].map((path) => [
              path,
              existsSync(path)
                ? sha256(new Uint8Array(readFileSync(path)))
                : null,
            ]),
          ),
        );
      const before = snapshot();
      let refusal = "";
      try {
        const restart = await startOrderDaemon(environment);
        await restart.stop();
      } catch (error) {
        refusal = errorMessage(error);
      }
      const unchanged = snapshot() === before;
      // Read only after comparing every durable file; no restart was admitted.
      const reopened = openOrderDatabase(state);
      const observed = createCoordinatorRuntime(
        reopened,
        state,
        process.env,
        runtime.config,
      );
      try {
        const retained = getRun(observed, abandoned.id);
        console.log(
          JSON.stringify(
            ForegroundLossScenarioSchema.parse({
              competingRefused,
              refusal,
              unchanged,
              retained: retained.status,
              runCount: listRuns(observed, abandoned.workItemId).filter(
                (run) => run.executionTaskId === task.id,
              ).length,
              custody: custodyState(state),
            }),
          ),
        );
      } finally {
        reopened.close();
      }
    } finally {
      if (child !== undefined && child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
      if (child !== undefined) await child.exited;
    }
  } finally {
    try {
      database.close();
    } catch {
      // already closed by closeOrderDatabase
    }
  }
};

const shutdownCustody = async (args: ScenarioArgs): Promise<void> => {
  const state = requireArg(args, 0);
  claimStateRootCustody(state);
  writeOrderConfig(state, buildOrderConfig([], []));
  await settleStateRootCustody(state);
  const probe = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response("x"),
  });
  const port = probe.port;
  await probe.stop(true);
  const daemon = await startOrderDaemon({
    ...process.env,
    PONTIVUS_ORDER_STATE_ROOT: state,
    PONTIVUS_ORDER_BIND: "127.0.0.1:" + String(port),
  });
  const token = loadDaemonToken(state);
  const headers = {
    authorization: "Bearer " + token,
    "content-type": "application/json",
    "content-length": 2,
  };
  let request: http.ClientRequest | undefined;
  const response = new Promise<number | undefined>((resolve, reject) => {
    request = http.request(
      daemon.http.bind.origin + "/api/auth/connect-token",
      { method: "POST", headers },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
        res.on("error", reject);
      },
    );
    request.on("error", reject);
    request.setTimeout(10000, () =>
      request?.destroy(new Error("fixture request did not settle")),
    );
    request.write("{");
  });
  let stopping: Promise<void> | undefined;
  try {
    for (
      let attempt = 0;
      attempt < 100 && daemon.http.server.pendingRequests === 0;
      attempt++
    )
      await Bun.sleep(10);
    if (daemon.http.server.pendingRequests !== 1)
      throw new Error("request was not admitted");
    let stopped = false;
    stopping = daemon.stop().then(() => {
      stopped = true;
    });
    const rejected = await fetch(daemon.http.bind.origin + "/api/health");
    const databaseOpen =
      z
        .object({ value: z.number() })
        .parse(daemon.database.query("SELECT 1 AS value").get()).value === 1;
    const during = { stopped, custody: custodyState(state), databaseOpen };
    request?.end("}");
    const admittedStatus = await response;
    await stopping;
    let databaseClosed = false;
    try {
      daemon.database.query("SELECT 1").get();
    } catch {
      databaseClosed = true;
    }
    console.log(
      JSON.stringify(
        ShutdownCustodyScenarioSchema.parse({
          during,
          rejected: rejected.status,
          admittedStatus,
          databaseClosed,
          after: custodyState(state),
        }),
      ),
    );
  } finally {
    if (request !== undefined && !request.writableEnded && !request.destroyed)
      request.end("}");
    await response.catch(() => undefined);
    await (stopping ?? daemon.stop());
  }
};

const drainStageTurns = async (runtime: CoordinatorRuntime): Promise<void> => {
  await Promise.all(
    [...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)),
  );
};

const conformanceFailures = (
  runtime: CoordinatorRuntime,
  runId: RunId,
): string[] =>
  listRunEvents(runtime, runId)
    .filter((event) => event.event.tag === "CONFORMANCE_FAILED")
    .map((event) =>
      event.event.tag === "CONFORMANCE_FAILED" ? event.event.summary : "",
    );

const emptyStageOutput = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "empty R1 output",
      concernIds: ["shell"],
    });
    const run = await startStageRun(runtime, created.id, "INTERACTIVE");
    await drainStageTurns(runtime);
    const settled = getRun(runtime, run.id);
    const after = getWorkItem(runtime, created.id);
    const providerFailure = listRunEvents(runtime, run.id).findLast((event) => event.event.tag === "PROVIDER_FAILED")?.event;
    console.log(
      JSON.stringify(
        StageFailureScenarioSchema.parse({
          runStatus: settled.status,
          stage: after.stage,
          completionCount: listRunEvents(runtime, run.id).filter(
            (event) => event.event.tag === "STAGE_COMPLETED",
          ).length,
          failures: conformanceFailures(runtime, run.id),
          terminalClassification: settled.terminalClassification,
          refusal: providerFailure?.tag === "PROVIDER_FAILED" ? providerFailure.detail : null,
          offeredArtifactCount: (await currentStageCompletionArtifacts(runtime, after, "R1")).length,
        }),
      ),
    );
  } finally {
    database.close();
  }
};

const acceptedR3Artifact = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "Accepted unchanged Readiness",
      concernIds: ["shell"],
    });
    updateWorkItemLifecycle(database, created.id, { stage: "R3", status: "ACTIVE", outcome: null });
    const workItem = getWorkItem(runtime, created.id);
    const path = RepositoryPathSchema.parse(`docs/order/work-items/${workItem.id}/readiness-review.md`);
    mkdirSync(dirname(join(repository, path)), { recursive: true });
    writeFileSync(join(repository, path), "# Readiness review\n");
    const artifact = await currentFileArtifact(runtime, workItem, path, "R3", null);
    const firstAt = nowIsoDateTime();
    const predecessor = insertRun(runtime, RunSchema.parse({
      id: newRunId(),
      workItemId: workItem.id,
      executionTaskId: null,
      stage: "R3",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: await resolveHeadCommit(repository),
      contextHash: sha256Text("accepted unchanged R3"),
      providerSessionId: null,
      terminalClassification: null,
      startedAt: firstAt,
      endedAt: null,
    }));
    const entryId = newRunEventId();
    appendRunEvent(runtime, predecessor.id, {
      tag: "STAGE_STARTED",
      stage: "R3",
      mode: "INTERACTIVE",
      contextHash: predecessor.contextHash,
      entryEventId: entryId,
      initialEntry: true,
    }, entryId);
    const proposed = appendRunEvent(runtime, predecessor.id, {
      tag: "STAGE_OUTCOME_PROPOSED",
      completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" },
    });
    const accepted = appendRunEvent(runtime, predecessor.id, {
      tag: "STAGE_DECISION_RECORDED",
      owningStage: "R3",
      decision: {
        tag: "ACCEPT",
        outcomeEventId: proposed.id,
        target: { tag: "ARTIFACT", artifactRefId: artifact.id },
      },
    });
    updateRun(runtime, predecessor.id, { status: "CANCELLED", endedAt: nowIsoDateTime() });
    const conformance = insertRun(runtime, RunSchema.parse({
      ...predecessor,
      id: newRunId(),
      attempt: 2,
      status: "RUNNING",
      startedAt: nowIsoDateTime(),
      endedAt: null,
    }));
    appendRunEvent(runtime, conformance.id, {
      tag: "STAGE_STARTED",
      stage: "R3",
      mode: "INTERACTIVE",
      contextHash: conformance.contextHash,
      continuedFromRunId: predecessor.id,
      acceptedDecisionEventId: accepted.id,
      entryEventId: entryId,
      initialEntry: false,
    });
    // No R3 adoption exists in this lineage: only the unchanged ArtifactRef
    // named by ACCEPT is entitled to appear in the conformance prompt.
    const offeredIds = currentStageCompletionArtifacts(runtime, workItem, "R3").map((value) => value.id);
    writeFileSync(join(repository, path), "# Readiness review changed\n");
    const staleOfferedIds = currentStageCompletionArtifacts(runtime, workItem, "R3").map((value) => value.id);
    console.log(JSON.stringify(R3AcceptedArtifactSchema.parse({
      acceptedArtifactId: artifact.id,
      offeredIds,
      staleOfferedIds,
      acceptCount: listRunEvents(runtime, predecessor.id).filter(
        (event) => event.event.tag === "STAGE_DECISION_RECORDED" && event.event.decision.tag === "ACCEPT",
      ).length,
      conformanceRunStatus: getRun(runtime, conformance.id).status,
      completionCount: listRunEvents(runtime, conformance.id).filter(
        (event) => event.event.tag === "STAGE_COMPLETED",
      ).length,
    })));
  } finally {
    database.close();
  }
};

const writeBindingId = (artifactRefId: string): void => {
  writeFileSync(join(dirname(requireBinary()), "binding-id"), artifactRefId);
};

const schemaOutcome = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const schemaId = args[2] === "change-v1" ? "change-v1" : "audit-v1";
  const { database, runtime } = openRuntime(repository, state);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId,
      title: "R1 completion admission",
      concernIds: ["shell"],
    });
    promoteIdeaToR1(database, created.id);
    const workItem = getWorkItem(runtime, created.id);
    const outputPath = `docs/order/work-items/${workItem.id}/research.md`;
    mkdirSync(dirname(join(repository, outputPath)), { recursive: true });
    writeFileSync(join(repository, outputPath), "# Audit research\n");
    const artifact = await currentFileArtifact(
      runtime,
      workItem,
      RepositoryPathSchema.parse(outputPath),
      "R1",
      "P1",
    );
    writeBindingId(artifact.id);
    const priorRun = insertRun(
      runtime,
      RunSchema.parse({
        id: newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "CANCELLED",
        attempt: 1,
        baselineCommit: await resolveHeadCommit(repository),
        contextHash: sha256Text("prior-audit-r1-draft"),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: nowIsoDateTime(),
        endedAt: nowIsoDateTime(),
      }),
    );
    appendRunEvent(runtime, priorRun.id, {
      tag: "STAGE_STARTED",
      stage: "R1",
      mode: "INTERACTIVE",
      contextHash: priorRun.contextHash,
    });
    appendRunEvent(runtime, priorRun.id, {
      tag: "STAGE_COMPLETED",
      completion: { stage: "R1", outcome: "AUDIT_COMPLETE" },
      artifactRefIds: [artifact.id],
    });
    appendRunEvent(runtime, priorRun.id, {
      tag: "CONFORMANCE_PASSED",
      stage: "R1",
      outputArtifactRefIds: [artifact.id],
      contextHash: priorRun.contextHash,
      evidence: [],
    });
    const run = await startStageRun(runtime, created.id, {
      mode: "INTERACTIVE",
      expectedTerminalRunId: priorRun.id,
    });
    await drainStageTurns(runtime);
    const settled = getRun(runtime, run.id);
    const after = getWorkItem(runtime, created.id);
    const providerFailure = listRunEvents(runtime, run.id).findLast((event) => event.event.tag === "PROVIDER_FAILED")?.event;
    console.log(
      JSON.stringify(
        SchemaOutcomeScenarioSchema.parse({
          runStatus: settled.status,
          stage: after.stage,
          failures: conformanceFailures(runtime, run.id),
          terminalClassification: settled.terminalClassification,
          refusal: providerFailure?.tag === "PROVIDER_FAILED" ? providerFailure.detail : null,
          allowedOutcomes: [...stageCompletionOutcomes("R1", workItem.schemaId)],
        }),
      ),
    );
  } finally {
    database.close();
  }
};

const boundR1 = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const unoffered = requireArg(args, 2) === "true";
  const { database, runtime } = openRuntime(repository, state);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      // change-v2 keeps the prior admitted R1 completion visible as an offered
      // artifact for the successor binding; strict change-v1 scopes offers to
      // the latest run and cannot bind this exact prior completion.
      schemaId: "change-v2",
      title: "bound R1 output",
      concernIds: ["shell"],
    });
    promoteIdeaToR1(database, created.id);
    const workItem = getWorkItem(runtime, created.id);
    const outputPath = `docs/order/work-items/${workItem.id}/research.md`;
    mkdirSync(dirname(join(repository, outputPath)), { recursive: true });
    const producingTemplate = stageTemplateForSchema("change-v2", "R1");
    if (producingTemplate === null) throw new TypeError("missing change-v2 R1 producing template");
    writeFileSync(join(repository, outputPath), producingTemplate);
    const artifact = await currentFileArtifact(
      runtime,
      workItem,
      RepositoryPathSchema.parse(outputPath),
      "R1",
      // A change-v2 current producing output carries no legacy authority layer.
      null,
    );
    writeBindingId(artifact.id);
    const offeredEvidence = unoffered
      ? [
          {
            relativePath: "src/target.ts",
            sha256: `sha256:${"a".repeat(64)}`,
            mediaType: "text/plain",
          },
        ]
      : [];
    writeFileSync(
      join(dirname(requireBinary()), "ordered-outputs.json"),
      JSON.stringify([
        JSON.stringify([
          {
            tag: "AGENT_MESSAGE_FINAL",
            text: "stage completion prepared",
            evidence: offeredEvidence,
          },
          {
            tag: "STAGE_COMPLETED",
            completion: { stage: "R1", outcome: "CONFIRMED" },
            artifactRefIds: [artifact.id],
          },
        ]),
      ]),
    );
    const priorRun = insertRun(
      runtime,
      RunSchema.parse({
        id: newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "CANCELLED",
        attempt: 1,
        baselineCommit: await resolveHeadCommit(repository),
        contextHash: sha256Text("prior-change-r1-draft"),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: nowIsoDateTime(),
        endedAt: nowIsoDateTime(),
      }),
    );
    appendRunEvent(runtime, priorRun.id, {
      tag: "STAGE_STARTED",
      stage: "R1",
      mode: "INTERACTIVE",
      contextHash: priorRun.contextHash,
    });
    appendRunEvent(runtime, priorRun.id, {
      tag: "STAGE_COMPLETED",
      completion: { stage: "R1", outcome: "CONFIRMED" },
      artifactRefIds: [artifact.id],
    });
    appendRunEvent(runtime, priorRun.id, {
      tag: "CONFORMANCE_PASSED",
      stage: "R1",
      outputArtifactRefIds: [artifact.id],
      contextHash: priorRun.contextHash,
      evidence: [],
    });
    const run = await startStageRun(runtime, created.id, {
      mode: "INTERACTIVE",
      expectedTerminalRunId: priorRun.id,
    });
    await drainStageTurns(runtime);
    const settled = getRun(runtime, run.id);
    const after = getWorkItem(runtime, created.id);
    const events = listRunEvents(runtime, run.id);
    const conformance = events.findLast(
      (event) => event.event.tag === "CONFORMANCE_PASSED",
    );
    const failed = events.findLast(
      (event) => event.event.tag === "PROVIDER_FAILED",
    );
    console.log(
      JSON.stringify(
        BoundR1ScenarioSchema.parse({
          runStatus: settled.status,
          stage: after.stage,
          conformanceOutput:
            conformance?.event.tag === "CONFORMANCE_PASSED"
              ? conformance.event.outputArtifactRefIds
              : [],
          expectedArtifact: artifact.id,
          terminalClassification: settled.terminalClassification,
          providerEffects: events
            .filter((event) =>
              ["AGENT_MESSAGE_FINAL", "STAGE_COMPLETED", "CONFORMANCE_PASSED"].includes(
                event.event.tag,
              ),
            )
            .map((event) => event.event.tag),
          failure:
            failed?.event.tag === "PROVIDER_FAILED"
              ? { detail: failed.event.detail }
              : null,
        }),
      ),
    );
  } finally {
    database.close();
  }
};

const signoffRecovery = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  try {
    const work = await seedPreparedFixture(runtime, repository);
    const planPath = join(repository, "docs", "plan.md");
    writeFileSync(planPath, "plan changed after conformance\n");
    const beforeWorkItem = getWorkItem(runtime, work.id);
    const beforeArtifactCount = listArtifacts(runtime, work.id).length;
    const beforeBytes = readFileSync(planPath, "utf8");
    let error: string | null = null;
    let classified: ReturnType<typeof classifyHttpFailure> | null = null;
    try {
      await computeSignoffPackage(runtime, work.id);
    } catch (caught) {
      error = errorMessage(caught);
      classified = classifyHttpFailure(caught);
    }
    const recovered = getWorkItem(runtime, work.id);
    const afterArtifactCount = listArtifacts(runtime, work.id).length;
    const afterBytes = readFileSync(planPath, "utf8");
    let wrongOwnerError: string | null = null;
    try {
      await reconcileWorkItemAuthority(runtime, work.id, "DESIGN");
    } catch (caught) {
      wrongOwnerError = errorMessage(caught);
    }
    const afterWrongOwner = getWorkItem(runtime, work.id);
    const reconciled = await reconcileWorkItemAuthority(runtime, work.id, "PLAN");
    const finalArtifactCount = listArtifacts(runtime, work.id).length;
    const finalBytes = readFileSync(planPath, "utf8");
    console.log(
      JSON.stringify(
        SignoffRecoveryScenarioSchema.parse({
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
        }),
      ),
    );
  } finally {
    database.close();
  }
};

const sourcePrecondition = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repository);
    const configuredRoot = runtime.config.repositoryRoots[0];
    if (configuredRoot === undefined)
      throw new TypeError("signed fixture has no configured repository root");
    const workItemsRoot = configuredRoot + "/docs/order/work-items";
    rmSync(workItemsRoot, { recursive: true, force: true });
    writeFileSync(workItemsRoot, "not a directory");
    const before = getWorkItem(runtime, work.id);
    let verdict: Awaited<ReturnType<typeof approvalFreshness>> | null = null;
    let classification: ReturnType<typeof classifyHttpFailure> | null = null;
    let message = "";
    try {
      verdict = await approvalFreshness(runtime, approval);
    } catch (error) {
      classification = classifyHttpFailure(error);
      message = errorMessage(error);
    }
    console.log(
      JSON.stringify(
        SourcePreconditionScenarioSchema.parse({
          verdict,
          classification,
          message,
          workItemUnchanged:
            JSON.stringify(getWorkItem(runtime, work.id)) === JSON.stringify(before),
          runCount: listRuns(runtime, work.id).length,
        }),
      ),
    );
  } finally {
    database.close();
  }
};

const currentLifecycle = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  try {
    const workItem = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "current lifecycle",
      concernIds: ["shell"],
    });
    updateWorkItemLifecycle(database, workItem.id, {
      stage: "R3",
      status: "ACTIVE",
      outcome: null,
    });
    const beforeBytes = new TextEncoder().encode("plan original\n");
    const plan = ArtifactRefSchema.parse({
      id: newArtifactRefId(),
      workItemId: workItem.id,
      repositoryPath: "docs/plan.md",
      role: "PLAN",
      authorityLayer: "P7",
      sha256: sha256(beforeBytes),
      gitCommit: null,
    });
    storeArtifact(database, plan);
    const runRow = insertRun(
      runtime,
      RunSchema.parse({
        id: newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "PLAN",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: nextAttempt(runtime, workItem.id, "PLAN", null),
        baselineCommit: await resolveHeadCommit(repository),
        contextHash: sha256(new TextEncoder().encode("context")),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: nowIsoDateTime(),
        endedAt: null,
      }),
    );
    appendRunEvent(runtime, runRow.id, {
      tag: "STAGE_COMPLETED",
      completion: { stage: "PLAN", outcome: "ACCEPTED" },
      artifactRefIds: [plan.id],
    });
    writeFileSync(join(repository, "docs", "plan.md"), "plan externally changed\n");
    const current = await listCurrentLifecycleArtifacts(runtime, workItem.id);
    const drafts = await currentStageDraftArtifacts(
      runtime,
      getWorkItem(runtime, workItem.id),
      "PLAN",
    );
    const draft = drafts[0];
    if (draft === undefined) throw new TypeError("current lifecycle has no PLAN draft");
    const content = await readArtifactContent(runtime, draft.id);
    console.log(
      JSON.stringify(
        CurrentLifecycleScenarioSchema.parse({
          count: current.length,
          draftCount: drafts.length,
          oldId: plan.id,
          currentId: draft.id,
          currentHash: draft.sha256,
          text: new TextDecoder().decode(content),
        }),
      ),
    );
  } finally {
    database.close();
  }
};

const directEdit = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  try {
    const workItem = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "direct edit",
      concernIds: ["shell"],
    });
    updateWorkItemLifecycle(database, workItem.id, {
      stage: "AWAITING_SIGNOFF",
      status: "ACTIVE",
      outcome: null,
    });
    const planPath = `docs/order/work-items/${workItem.id}/implementation-plan.md`;
    const r3Path = `docs/order/work-items/${workItem.id}/readiness-review.md`;
    mkdirSync(dirname(join(repository, planPath)), { recursive: true });
    writeFileSync(join(repository, planPath), "plan before\n");
    writeFileSync(join(repository, r3Path), "r3 before\n");
    const planBytes = new TextEncoder().encode("plan before\n");
    const r3Bytes = new TextEncoder().encode("r3 before\n");
    const plan = ArtifactRefSchema.parse({
      id: newArtifactRefId(),
      workItemId: workItem.id,
      repositoryPath: planPath,
      role: "PLAN",
      authorityLayer: "P7",
      sha256: sha256(planBytes),
      gitCommit: null,
    });
    const r3 = ArtifactRefSchema.parse({
      id: newArtifactRefId(),
      workItemId: workItem.id,
      repositoryPath: r3Path,
      role: "R3",
      authorityLayer: null,
      sha256: sha256(r3Bytes),
      gitCommit: null,
    });
    storeArtifact(database, plan);
    storeArtifact(database, r3);
    const priorPlanRun = insertRun(
      runtime,
      RunSchema.parse({
        id: newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "PLAN",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "COMPLETED",
        attempt: 1,
        baselineCommit: "a".repeat(40),
        contextHash: `sha256:${"a".repeat(64)}`,
        providerSessionId: null,
        terminalClassification: null,
        startedAt: "2026-11-11T04:00:00.000Z",
        endedAt: "2026-11-11T04:00:00.000Z",
      }),
    );
    appendRunEvent(runtime, priorPlanRun.id, {
      tag: "STAGE_COMPLETED",
      completion: { stage: "PLAN", outcome: "ACCEPTED" },
      artifactRefIds: [plan.id],
    });
    appendRunEvent(runtime, priorPlanRun.id, {
      tag: "CONFORMANCE_PASSED",
      stage: "PLAN",
      outputArtifactRefIds: [plan.id],
      contextHash: priorPlanRun.contextHash,
      evidence: [],
    });
    // A settled R3 producer is the exact Save anchor for an AWAITING_SIGNOFF
    // WorkItem. It keeps the direct PLAN edit on the canonical settled-request
    // path instead of the anchorless path, which forbids a producing Run for
    // the target owner.
    const settledR3Run = insertRun(
      runtime,
      RunSchema.parse({
        id: newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "R3",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "COMPLETED",
        attempt: 1,
        baselineCommit: "a".repeat(40),
        contextHash: `sha256:${"b".repeat(64)}`,
        providerSessionId: null,
        terminalClassification: null,
        startedAt: "2026-11-12T04:00:00.000Z",
        endedAt: "2026-11-12T04:00:00.000Z",
      }),
    );
    appendRunEvent(runtime, settledR3Run.id, {
      tag: "STAGE_STARTED",
      stage: "R3",
      mode: "INTERACTIVE",
      contextHash: settledR3Run.contextHash,
    });
    appendRunEvent(runtime, settledR3Run.id, {
      tag: "STAGE_COMPLETED",
      completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" },
      artifactRefIds: [r3.id],
    });
    appendRunEvent(runtime, settledR3Run.id, {
      tag: "CONFORMANCE_PASSED",
      stage: "R3",
      outputArtifactRefIds: [r3.id],
      contextHash: settledR3Run.contextHash,
      evidence: [],
    });
    const saved = await saveArtifactContent(runtime, plan.id, {
      expectedSha256: plan.sha256,
      markdown: "plan after\n",
    });
    if (saved.tag !== "UPDATED") throw new TypeError("direct PLAN edit was not admitted");
    const after = getWorkItem(runtime, workItem.id);
    const currentLifecycle = await listCurrentLifecycleArtifacts(runtime, workItem.id);
    const currentPlan = currentLifecycle.find((artifact) => artifact.role === "PLAN") ?? null;
    const drafts = await currentStageDraftArtifacts(runtime, after, "PLAN");
    const completionArtifacts = currentStageCompletionArtifacts(runtime, after, "PLAN");
    const contextState = await resolveStageContextState(runtime, after, "PLAN");
    const prompt = await stagePrompt(
      after,
      "PLAN",
      contextState.context,
      drafts,
      [],
      undefined,
      completionArtifacts,
      [],
      [],
      state,
    );
    let r3Rejected = false;
    try {
      await saveArtifactContent(runtime, r3.id, {
        expectedSha256: r3.sha256,
        markdown: "r3 after\n",
      });
    } catch {
      r3Rejected = true;
    }
    const onlyCompletion =
      completionArtifacts.length === 1 ? completionArtifacts[0] : undefined;
    console.log(
      JSON.stringify(
        DirectEditScenarioSchema.parse({
          saved: { tag: saved.tag, sha256: saved.sha256 },
          stage: after.stage,
          originalPlanId: plan.id,
          currentPlanId: currentPlan?.id ?? null,
          currentPlanSha256: currentPlan?.sha256 ?? null,
          draftCount: drafts.length,
          draftSha256: drafts[0]?.sha256 ?? null,
          promptHasDraft:
            prompt.includes("Current stage draft for review") &&
            prompt.includes("plan after"),
          completionArtifactId: onlyCompletion?.id ?? null,
          promptHasCompletionBinding:
            onlyCompletion !== undefined && prompt.includes(onlyCompletion.id),
          conformanceCount: listRunEvents(runtime, priorPlanRun.id).filter(
            (event) => event.event.tag === "CONFORMANCE_PASSED",
          ).length,
          r3Rejected,
          planPath,
          r3Path,
        }),
      ),
    );
  } finally {
    database.close();
  }
};

const proposalReconcile = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  claimStateRootCustody(state);
  const database = openOrderDatabase(state);
  const config = registerStrictFixtureState(state, repository);
  try {
    const runtime = createCoordinatorRuntime(database, state, process.env, config);
    const workItem = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "proposal",
      concernIds: ["shell"],
    });
    promoteIdeaToR1(database, workItem.id);
    const proposalPath = `docs/order/work-items/${workItem.id}/research.md`;
    const absoluteProposal = join(repository, proposalPath);
    writeFileSync(absoluteProposal, "accepted\n");
    const proposalDiff = Bun.spawnSync(
      ["git", "diff", "--no-index", "--binary", "--", "/dev/null", proposalPath],
      { cwd: repository, stdout: "pipe", stderr: "pipe" },
    );
    if (proposalDiff.exitCode !== 1)
      throw new TypeError("failed to create proposal diff");
    const diff = new TextDecoder().decode(proposalDiff.stdout);
    rmSync(absoluteProposal);

    const baseline = await resolveHeadCommit(repository);
    const run = insertRun(
      runtime,
      RunSchema.parse({
        id: newRunId(),
        workItemId: workItem.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: 1,
        baselineCommit: baseline,
        contextHash: `sha256:${"a".repeat(64)}`,
        providerSessionId: null,
        terminalClassification: null,
        startedAt: "2026-11-11T04:00:00.000Z",
        endedAt: null,
      }),
    );
    appendRunEvent(runtime, run.id, {
      tag: "STAGE_STARTED",
      stage: "R1",
      mode: "INTERACTIVE",
      contextHash: run.contextHash,
    });
    appendRunEvent(runtime, run.id, {
      tag: "AGENT_MESSAGE_FINAL",
      text: "proposal ready",
      evidence: [],
    });
    const proposal = appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: RepositoryPathSchema.parse(proposalPath),
      baseSha256: null,
      role: "R1",
      authorityLayer: "P1",
      unifiedDiff: diff,
      rationale: "test proposal",
      supersedesProposalEventId: null,
    });
    const absent = readArtifactProposalTarget(runtime, proposal.id);
    if (absent.length !== 0) throw new Error("absent target returned bytes");
    writeFileSync(absoluteProposal, "unexpected existing target\n");
    let existingRejected = false;
    try {
      readArtifactProposalTarget(runtime, proposal.id);
    } catch {
      existingRejected = true;
    }
    if (!existingRejected)
      throw new Error("pending new target existence concealed");
    rmSync(absoluteProposal);
    const proof = await verifyProposalPatchAdoption(
      repository,
      RepositoryPathSchema.parse(proposalPath),
      null,
      diff,
    );
    const intentId = newRunEventId();
    requireProposalIntentStagingAbsent(
      repository,
      RepositoryPathSchema.parse(proposalPath),
      intentId,
    );
    const intent = appendRunEvent(
      runtime,
      run.id,
      {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId: proposal.id,
        baseGitMode: proof.baseGitMode,
        postimageSha256: proof.postimageSha256,
      },
      intentId,
    );
    await adoptProposalPatch(
      repository,
      RepositoryPathSchema.parse(proposalPath),
      null,
      diff,
      intent,
      proof,
    );

    // The actual source reconciliation runs before cold intent recovery.
    // It must not fabricate a settled lifecycle ArtifactRef from bytes
    // published by the unresolved intent.
    await reconcileSources(runtime);
    const preRecoveryRefs = loadArtifactsForWorkItem(database, workItem.id).filter(
      (artifact) => artifact.repositoryPath === proposalPath,
    );
    if (preRecoveryRefs.length !== 0)
      throw new Error("unsettled postimage acquired a second ArtifactRef");
    await closeOrderDatabase(state, database);
    const daemon = await startOrderDaemon({
      ...process.env,
      PONTIVUS_ORDER_STATE_ROOT: state,
      PONTIVUS_ORDER_BIND: "127.0.0.1:" + String(20000 + (process.pid % 20000)),
    });
    try {
      const events = listRunEvents(daemon.coordinator, run.id);
      const adoptionRequests = events.filter(
        (event) => event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
      );
      const disposition = events.find(
        (event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED",
      );
      const finalRun = getRun(daemon.coordinator, run.id);
      const adopted =
        disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
          ? disposition.event
          : null;
      if (adopted !== null && adopted.adoptedArtifactRefId === null)
        throw new TypeError("adopted proposal lacks its ArtifactRef id");
      console.log(
        JSON.stringify(
          ProposalReconcileScenarioSchema.parse({
            startupRecovered: disposition !== undefined,
            proposalEventId: proposal.id,
            intentEventId: intent.id,
            adoptionRequestCount: adoptionRequests.length,
            adoptionRequestEventId: adoptionRequests[0]?.id ?? null,
            adoptionRequestProposalEventId:
              adoptionRequests[0]?.event.tag ===
              "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"
                ? adoptionRequests[0].event.proposalEventId
                : null,
            disposition:
              adopted === null
                ? null
                : {
                    tag: adopted.tag,
                    disposition: adopted.disposition,
                    proposalEventId: adopted.proposalEventId,
                    adoptedArtifactRefId: adopted.adoptedArtifactRefId,
                  },
            exactRefs: loadArtifactsForWorkItem(daemon.database, workItem.id)
              .filter((artifact) => artifact.repositoryPath === proposalPath)
              .map((artifact) => artifact.id),
            runStatus: finalRun.status,
            runClassification: finalRun.terminalClassification,
            content: await Bun.file(absoluteProposal).text(),
            stage: getWorkItem(daemon.coordinator, workItem.id).stage,
            proposalPath,
          }),
        ),
      );
    } finally {
      await daemon.stop();
    }
  } finally {
    try {
      database.close();
    } catch {
      // already closed by closeOrderDatabase
    }
  }
};

type ScenarioName =
  | "startup-custody"
  | "foreground-loss"
  | "shutdown-custody"
  | "empty-stage-output"
  | "schema-outcome-conformance"
  | "bound-r1"
  | "accepted-r3-artifact"
  | "signoff-recovery"
  | "source-precondition"
  | "current-lifecycle-snapshots"
  | "direct-edit"
  | "proposal-reconcile";

const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "startup-custody":
      return startupCustody(args);
    case "foreground-loss":
      return foregroundLoss(args);
    case "shutdown-custody":
      return shutdownCustody(args);
    case "empty-stage-output":
      return emptyStageOutput(args);
    case "schema-outcome-conformance":
      return schemaOutcome(args);
    case "bound-r1":
      return boundR1(args);
    case "accepted-r3-artifact":
      return acceptedR3Artifact(args);
    case "signoff-recovery":
      return signoffRecovery(args);
    case "source-precondition":
      return sourcePrecondition(args);
    case "current-lifecycle-snapshots":
      return currentLifecycle(args);
    case "direct-edit":
      return directEdit(args);
    case "proposal-reconcile":
      return proposalReconcile(args);
    default:
      throw new TypeError(
        "usage: daemon-lifecycle-scenarios.ts <scenario> <args...>",
      );
  }
};

await main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
