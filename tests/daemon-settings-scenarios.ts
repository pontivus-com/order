import { openAuthenticatedDaemon, serveScenarios } from "./daemon-fixtures.ts";
/**
 * Bun-only scenario child for daemon Settings proofs. Every value printed as
 * JSON is a canonical fact or id read back from production storage; no
 * database, runtime, provider or server object crosses this process boundary.
 * Configuration activation, readiness, document-root migration and agent
 * instruction persistence all run through the real production owners.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import {
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  type ConnectedRepositoryState,
  ConnectedRepositoryStateSchema,
  type InstallationReadiness,
  InstallationReadinessSchema,
  type OpenCodeModelRef,
  OrderHttpErrorSchema,
  type OrderConfigV5,
  InstructionSkillV2Schema,
  type ProjectWorkflowSettings,
  ProjectWorkflowSettingsSchema,
  type WorkItem,
  WorkItemSchema,
} from "../src/core/contracts.ts";
import { parseProjectAgentInstructionsConfig, validateSkillSourceRecords } from "../src/core/agent-instructions.ts";
import {
  createWorkItem,
  getWorkItem,
  listRuns,
  listWorkItems,
  reconcileSources,
  startCoordinatorScheduler,
  startStageRun,
  stopCoordinatorScheduler,
} from "../src/daemon/coordinator.ts";
import {
  agentSkillLibraryState,
  connectRepository,
  disconnectRepository,
  migrateWorkItemDocumentRoot,
  orderConfigState,
  saveAgentInstructionsExpected,
  setProjectReferenceRoots,
  validateInstructionSelectors,
} from "../src/daemon/settings.ts";
import {
  connectedRepositoryStates,
  executionReadyRepositoryRoots,
  inspectRepositoryCandidate,
  installationReadiness,
  readyRepositoryRoots,
  requireStageRunReadiness,
} from "../src/daemon/settings-readiness.ts";
import {
  createCoordinatorRuntime,
  createCoordinatorRuntimeOwner,
  type OpenCodeAccountLoginControl,
} from "../src/daemon/runtime.ts";
import {
  assertInstructionCatalogIntegrity,
  readAgentInstructionsState,
  readAgentSkillLibrary,
  writeAgentInstructionsExpected,
} from "../src/shell/agent-instructions-config.ts";
import { createRepository } from "./daemon-support.ts";
import {
  buildOrderConfig,
  readOrderConfig,
  readOrderConfigState,
  writeOrderConfig,
} from "../src/shell/config.ts";
import { loadConfiguredProjects, loadValidatedProjectManifest, readValidatedProjectManifestSnapshot } from "../src/shell/project.ts";
import { resolveHeadCommit } from "../src/shell/repository.ts";
import { newRunId, sha256Text } from "../src/shell/runtime.ts";
import {
  loadWorkItems,
  loadRunsForWorkItem,
  openOrderDatabase,
  storeRun,
  updateWorkItemLifecycle,
} from "../src/shell/sqlite.ts";

type ScenarioArgs = readonly string[];
const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
const asString = (error: unknown): string => String(error);
const outcome = async (operation: () => Promise<unknown>): Promise<string | null> => {
  try {
    await operation();
    return null;
  } catch (error) {
    return messageOf(error);
  }
};
const syncOutcome = (operation: () => unknown): string | null => {
  try {
    operation();
    return null;
  } catch (error) {
    return messageOf(error);
  }
};
const openDatabase = (stateRoot: string) => {
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  return openOrderDatabase(stateRoot);
};
/** Historical v4 global-model preimage: retained only as migration evidence,
 *  never used as a productive v5/v3 value. */
const LEGACY_V4_GLOBAL_MODEL = { providerID: "opencode", id: "glm-5.3-flash-free" } as const;
const AVAILABLE_MODEL: OpenCodeModelRef = { providerID: "opencode", id: "glm-5.3-flash-free" };
const shaOf = (digit: string): string => "sha256:" + digit.repeat(64);

/** The shipped document is already strict v3; the canonical current parser is
 *  the only productive reader. Its shape has no global modelSelection and no
 *  implicit Project. Historical global-model evidence is retained separately
 *  as a read-only preimage in the model-selection scenario. */
const shippedBytes = (): Uint8Array =>
  new Uint8Array(readFileSync("resources/agent-instructions.json"));

const shippedV3 = (): AgentInstructionsConfigV3 => parseProjectAgentInstructionsConfig(shippedBytes());

/** One explicit v3 Project workflow row, fenced to an exact ProjectId/root. */
const projectRow = (
  projectId: string,
  repositoryRoot: string,
  defaultModel: OpenCodeModelRef = AVAILABLE_MODEL,
): ProjectWorkflowSettings =>
  ProjectWorkflowSettingsSchema.parse({
    projectId,
    repositoryRoot,
    defaultModel,
    assignmentOverrides: [],
    assignmentModels: [],
    promptOverrides: [],
    skillOverrides: [],
  });

/** settings-readiness still exposes its historical config projection here;
 *  live states are derived only from repositoryRoots of the strict v5 document. */
const connectedFor = (config: OrderConfigV5) =>
  connectedRepositoryStates(config as unknown as Parameters<typeof connectedRepositoryStates>[0]);
const readyRootsFor = (config: OrderConfigV5) =>
  readyRepositoryRoots(config as unknown as Parameters<typeof readyRepositoryRoots>[0]);

/** The runtime owner's public config projection is still typed against the
 *  historical shape; the document stored here is strict v5. Test-only bridge. */
const runtimeFor = (
  database: ReturnType<typeof openOrderDatabase>,
  stateRoot: string,
  environment: NodeJS.ProcessEnv,
  config: OrderConfigV5,
) =>
  createCoordinatorRuntime(
    database,
    stateRoot,
    environment,
    config as unknown as Parameters<typeof createCoordinatorRuntime>[3],
  );

/** Persist one exact Project row through the one expected-SHA instruction writer. */
const saveProjectRow = (
  stateRoot: string,
  row: ProjectWorkflowSettings,
  rows: readonly ProjectWorkflowSettings[] = [],
): AgentInstructionsConfigV3 => {
  const current = readAgentInstructionsState(stateRoot);
  const configuration = AgentInstructionsConfigV3Schema.parse({
    ...current.configuration,
    projectSettings: [...rows, row],
  });
  const written = writeAgentInstructionsExpected(stateRoot, current.sha256, configuration);
  if (written === null) throw new TypeError("fixture Project row could not be adopted");
  return written.configuration;
};
const requireGitIdentity = (
  candidate: ConnectedRepositoryState,
): NonNullable<ConnectedRepositoryState["gitIdentity"]> => {
  if (candidate.gitIdentity === null) {
    throw new TypeError("fixture repository has no Git identity");
  }
  return candidate.gitIdentity;
};

/* ------------------------------------------------------------------------- *
 * Affected readiness: an unrelated configured root needs attention.
 * ------------------------------------------------------------------------- */
const AffectedReadinessSchema = z.strictObject({
  global: InstallationReadinessSchema,
  stageFailure: z.string().nullable(),
  executionRoots: z.array(z.string()),
});
export type AffectedReadinessOutput = z.infer<typeof AffectedReadinessSchema>;

const affectedReadinessScenario = async (args: ScenarioArgs): Promise<void> => {
  const readyRepository = requireArg(args, 0);
  const driftedRepository = requireArg(args, 1);
  const stateRoot = requireArg(args, 2);
  const database = openDatabase(stateRoot);
  try {
    writeOrderConfig(
      stateRoot,
      buildOrderConfig([readyRepository, driftedRepository], []),
    );
    const runtime = runtimeFor(
      database,
      stateRoot,
      process.env,
      readOrderConfig(stateRoot),
    );
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    rmSync(driftedRepository, { recursive: true, force: true });
    const created = await createWorkItem(
      runtime,
      {
        projectId: "settings-ready",
        schemaId: "change-v1",
        title: "Affected readiness only",
        concernIds: ["shell"],
      },
      [readyRepository],
    );
    await reconcileSources(runtime, [readyRepository]);
    const global = await installationReadiness(owner);
    const stageFailure = await outcome(async () => {
      await requireStageRunReadiness(owner, created.id);
    });
    const output = AffectedReadinessSchema.parse({
      global,
      stageFailure,
      executionRoots: await executionReadyRepositoryRoots(owner),
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * An unavailable configured default model is not a repository blocker.
 * ------------------------------------------------------------------------- */
const IndependentModelSchema = z.strictObject({
  installation: InstallationReadinessSchema,
  roots: z.array(z.string()),
});
export type IndependentModelOutput = z.infer<typeof IndependentModelSchema>;

const independentModelScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openDatabase(stateRoot);
  try {
    const config = buildOrderConfig([repositoryRoot], []);
    writeOrderConfig(stateRoot, config);
    // Productive v3 row for the exact READY Project, with an unavailable model.
    saveProjectRow(stateRoot, projectRow("settings-independent-model", repositoryRoot, {
      providerID: "opencode",
      id: "unavailable-default",
    }));
    const runtime = runtimeFor(database, stateRoot, process.env, config);
    const owner = createCoordinatorRuntimeOwner(runtime);
    const output = IndependentModelSchema.parse({
      installation: await installationReadiness(owner),
      roots: await executionReadyRepositoryRoots(owner),
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * Structural authority and WorkItem-root recovery.
 * ------------------------------------------------------------------------- */
const StructuralRecoverySchema = z.strictObject({
  observed: z.array(ConnectedRepositoryStateSchema),
  roots: z.array(z.string()),
  projects: z.array(z.string()),
  created: WorkItemSchema,
  authorityFailure: z.string(),
  global: InstallationReadinessSchema,
  recovered: z.string(),
});
export type StructuralRecoveryOutput = z.infer<typeof StructuralRecoverySchema>;

const structuralRecoveryScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openDatabase(stateRoot);
  try {
    const config = buildOrderConfig([repositoryRoot], []);
    writeOrderConfig(stateRoot, config);
    const runtime = runtimeFor(database, stateRoot, process.env, config);
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    renameSync(join(repositoryRoot, "AGENTS.md"), join(repositoryRoot, "authority-recovery.md"));
    const observed = await connectedFor(config);
    const roots = await readyRootsFor(config);
    const projects = await loadConfiguredProjects(roots);
    const created = await createWorkItem(
      runtime,
      {
        projectId: "structural-recovery",
        schemaId: "change-v1",
        title: "Author recovery",
        concernIds: ["shell"],
      },
      roots,
    );
    const authorityFailure =
      (await outcome(async () => {
        await loadValidatedProjectManifest(repositoryRoot);
      })) ?? "";
    const global = await installationReadiness(owner);
    const startRefused = await outcome(async () => {
      await startStageRun(runtime, created.id, "INTERACTIVE");
    });
    if (
      startRefused === null ||
      listRuns(runtime, created.id).length !== 0 ||
      getWorkItem(runtime, created.id).stage !== "IDEA"
    ) {
      throw new TypeError("missing authority admitted a productive Run");
    }
    renameSync(join(repositoryRoot, "authority-recovery.md"), join(repositoryRoot, "AGENTS.md"));
    const recovered = await loadValidatedProjectManifest(repositoryRoot);
    const outside = join(stateRoot, "outside-docs");
    mkdirSync(outside);
    renameSync(join(repositoryRoot, "docs"), join(repositoryRoot, "retained-docs"));
    symlinkSync(outside, join(repositoryRoot, "docs"));
    const unsafe = await connectedFor(config);
    if (
      unsafe[0]?.status !== "ATTENTION" ||
      !unsafe[0].attention.includes("WORKITEM_ROOT_INVALID") ||
      readdirSync(outside).length !== 0
    ) {
      throw new TypeError("unsafe WorkItem root admitted");
    }
    unlinkSync(join(repositoryRoot, "docs"));
    renameSync(join(repositoryRoot, "retained-docs"), join(repositoryRoot, "docs"));
    const output = StructuralRecoverySchema.parse({
      observed,
      roots,
      projects: projects.map((project) => project.manifest.projectId),
      created,
      authorityFailure,
      global,
      recovered: recovered.projectId,
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * A configured root without Git metadata is unavailable.
 * ------------------------------------------------------------------------- */
const CandidateSchema = z.strictObject({
  status: z.string(),
  attention: z.array(z.string()),
});
export type CandidateOutput = z.infer<typeof CandidateSchema>;

const missingGitScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  rmSync(join(repositoryRoot, ".git"), { recursive: true, force: true });
  const inspected = await inspectRepositoryCandidate(repositoryRoot);
  process.stdout.write(
    JSON.stringify(
      CandidateSchema.parse({ status: inspected.status, attention: inspected.attention }),
    ) + "\n",
  );
};

/* ------------------------------------------------------------------------- *
 * Connect/disconnect through immutable runtime replacement.
 * ------------------------------------------------------------------------- */
const ConnectRepositorySchema = z.strictObject({
  runtimeReplaced: z.boolean(),
  oldSchedulerStopped: z.boolean(),
  oldSchedulerArmed: z.boolean(),
  candidateSchedulerStopped: z.boolean(),
  candidateSchedulerArmed: z.boolean(),
  mutationActive: z.boolean(),
  activated: z.unknown(),
  activeConfig: z.object({ repositoryRoots: z.array(z.string()) }),
  persisted: z.object({ config: z.object({ repositoryRoots: z.array(z.string()) }) }),
  stale: z.string().nullable(),
});
export type ConnectRepositoryOutput = z.infer<typeof ConnectRepositorySchema>;

const connectRepositoryScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openDatabase(stateRoot);
  try {
    writeOrderConfig(stateRoot, buildOrderConfig([], []));
    const runtime = runtimeFor(
      database,
      stateRoot,
      process.env,
      readOrderConfig(stateRoot),
    );
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const before = readOrderConfigState(stateRoot);
    const candidate = await inspectRepositoryCandidate(repositoryRoot);
    if (candidate.gitIdentity === null) {
      throw new TypeError("fixture repository has no Git identity");
    }
    const activated = await connectRepository(owner, {
      expectedConfigSha256: before.sha256,
      repositoryRoot,
      expectedManifestSha256: candidate.manifestSha256,
      createManifestSha256: null,
      expectedGitIdentity: candidate.gitIdentity,
      authorName: "Order Test",
      authorEmail: "order@example.invalid",
    });
    const stale = await outcome(async () => {
      await disconnectRepository(owner, {
        expectedConfigSha256: before.sha256,
        repositoryRoot,
      });
    });
    const output = ConnectRepositorySchema.parse({
      runtimeReplaced: owner.current !== runtime,
      oldSchedulerStopped: runtime.schedulerStopped,
      oldSchedulerArmed: runtime.schedulerTimer !== null,
      candidateSchedulerStopped: owner.current.schedulerStopped,
      candidateSchedulerArmed: owner.current.schedulerTimer !== null,
      mutationActive: owner.settingsMutationActive,
      activated,
      activeConfig: owner.current.config,
      persisted: readOrderConfigState(stateRoot),
      stale,
    });
    process.stdout.write(JSON.stringify(output) + "\n");
    await stopCoordinatorScheduler(owner.current);
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * A failed predecessor drain refuses replacement and live rearm.
 * ------------------------------------------------------------------------- */
const UndrainedSchema = z.strictObject({
  failure: z.string().nullable(),
  rearm: z.string().nullable(),
  sameOwner: z.boolean(),
  stopped: z.boolean(),
  retained: z.number().int().nonnegative(),
  unchanged: z.boolean(),
});
export type UndrainedOutput = z.infer<typeof UndrainedSchema>;

const undrainedPredecessorScenario = async (args: ScenarioArgs): Promise<void> => {
  const stateRoot = requireArg(args, 0);
  const database = openDatabase(stateRoot);
  try {
    const repositoryRoot = createRepository("undrained-project");
    const config = buildOrderConfig([repositoryRoot], []);
    writeOrderConfig(stateRoot, config);
    const runtime = runtimeFor(database, stateRoot, process.env, config);
    const owner = createCoordinatorRuntimeOwner(runtime);
    const before = readOrderConfigState(runtime.stateRoot);
    const drain = Promise.reject(new Error("unproved effect"));
    drain.catch(() => undefined);
    runtime.executionDrives.set("retained-test-drive", drain);
    const failure = await outcome(async () => {
      await setProjectReferenceRoots(owner, {
        projectId: "undrained-project",
        repositoryRoot,
        expectedConfigSha256: before.sha256,
        referenceRoots: [],
      });
    });
    const rearm = await outcome(async () => {
      await startCoordinatorScheduler(runtime);
    });
    const output = UndrainedSchema.parse({
      failure,
      rearm,
      sameOwner: owner.current === runtime,
      stopped: runtime.schedulerStopped,
      retained: runtime.executionDrives.size,
      unchanged: readOrderConfigState(runtime.stateRoot).sha256 === before.sha256,
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * Disconnect retains stored history but removes the productive projection.
 * ------------------------------------------------------------------------- */
const DisconnectHistorySchema = z.strictObject({
  createdId: z.string(),
  visible: z.array(z.string()),
  stored: z.array(z.string()),
});
export type DisconnectHistoryOutput = z.infer<typeof DisconnectHistorySchema>;

const disconnectHistoryScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openDatabase(stateRoot);
  try {
    writeOrderConfig(stateRoot, buildOrderConfig([repositoryRoot], []));
    const runtime = runtimeFor(
      database,
      stateRoot,
      process.env,
      readOrderConfig(stateRoot),
    );
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const created = await createWorkItem(runtime, {
      projectId: "settings-disconnect",
      schemaId: "change-v1",
      title: "Retain history",
      concernIds: ["shell"],
    });
    const before = readOrderConfigState(stateRoot);
    await disconnectRepository(owner, {
      expectedConfigSha256: before.sha256,
      repositoryRoot,
    });
    const output = DisconnectHistorySchema.parse({
      createdId: created.id,
      visible: listWorkItems(owner.current).map((item) => item.id),
      stored: loadWorkItems(database).map((item) => item.id),
    });
    process.stdout.write(JSON.stringify(output) + "\n");
    await stopCoordinatorScheduler(owner.current);
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * Settings activation exclusions.
 * ------------------------------------------------------------------------- */
const ActivationRefusalSchema = z.strictObject({
  failure: z.string().nullable(),
  same: z.boolean(),
});
export type ActivationRefusalOutput = z.infer<typeof ActivationRefusalSchema>;

const blockedAdmissionScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openDatabase(stateRoot);
  try {
    writeOrderConfig(stateRoot, buildOrderConfig([], []));
    const runtime = runtimeFor(
      database,
      stateRoot,
      process.env,
      readOrderConfig(stateRoot),
    );
    runtime.schedulerStopped = true;
    runtime.tickActive = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const before = readOrderConfigState(stateRoot);
    const candidate = await inspectRepositoryCandidate(repositoryRoot);
    if (candidate.gitIdentity === null) {
      throw new TypeError("fixture repository has no Git identity");
    }
    const failure = await outcome(async () => {
      await connectRepository(owner, {
        expectedConfigSha256: before.sha256,
        repositoryRoot,
        expectedManifestSha256: candidate.manifestSha256,
        createManifestSha256: null,
        expectedGitIdentity: requireGitIdentity(candidate),
        authorName: "Order Test",
        authorEmail: "order@example.invalid",
      });
    });
    const output = ActivationRefusalSchema.parse({
      failure,
      same: JSON.stringify(before) === JSON.stringify(readOrderConfigState(stateRoot)),
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * A missing provider is reported as a productive blocker, not a repository one.
 * ------------------------------------------------------------------------- */
const ProviderUnavailableSchema = z.strictObject({
  failure: z.string().nullable(),
  readiness: InstallationReadinessSchema.nullable(),
  sameRuntime: z.boolean(),
  configGainedRepository: z.boolean(),
  runtimeConfigGainedRepository: z.boolean(),
  oldSchedulerStopped: z.boolean(),
  candidateSchedulerArmed: z.boolean(),
  mutationActive: z.boolean(),
  connected: z.array(
    z.object({
      repositoryRoot: z.string(),
      status: z.string(),
      attention: z.array(z.string()),
    }),
  ),
});
export type ProviderUnavailableOutput = z.infer<typeof ProviderUnavailableSchema>;

const providerUnavailableScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const missingBinary = requireArg(args, 2);
  const database = openDatabase(stateRoot);
  try {
    writeOrderConfig(stateRoot, buildOrderConfig([], []));
    const runtime = runtimeFor(
      database,
      stateRoot,
      { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: missingBinary },
      readOrderConfig(stateRoot),
    );
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const before = readOrderConfigState(stateRoot);
    const candidate = await inspectRepositoryCandidate(repositoryRoot);
    if (candidate.gitIdentity === null) {
      throw new TypeError("fixture repository has no Git identity");
    }
    let failure: string | null = null;
    let activated: Awaited<ReturnType<typeof connectRepository>> | null = null;
    try {
      activated = await connectRepository(owner, {
        expectedConfigSha256: before.sha256,
        repositoryRoot,
        expectedManifestSha256: candidate.manifestSha256,
        createManifestSha256: null,
        expectedGitIdentity: requireGitIdentity(candidate),
        authorName: "Order Test",
        authorEmail: "order@example.invalid",
      });
    } catch (error) {
      failure = messageOf(error);
    }
    const after = readOrderConfigState(stateRoot);
    const connected = await connectedFor(after.config);
    const output = ProviderUnavailableSchema.parse({
      failure,
      readiness: activated === null ? null : activated.readiness,
      sameRuntime: owner.current === runtime,
      configGainedRepository: after.config.repositoryRoots.includes(repositoryRoot),
      runtimeConfigGainedRepository: owner.current.config.repositoryRoots.includes(repositoryRoot),
      oldSchedulerStopped: runtime.schedulerStopped,
      candidateSchedulerArmed: owner.current.schedulerTimer !== null,
      mutationActive: owner.settingsMutationActive,
      connected: connected.map((value) => ({
        repositoryRoot: value.repositoryRoot,
        status: value.status,
        attention: value.attention,
      })),
    });
    process.stdout.write(JSON.stringify(output) + "\n");
    await stopCoordinatorScheduler(owner.current);
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * An unavailable model change fails closed.
 * ------------------------------------------------------------------------- */
const ModelPreflightSchema = z.strictObject({
  failure: z.string().nullable(),
  same: z.boolean(),
  sameRuntime: z.boolean(),
});
export type ModelPreflightOutput = z.infer<typeof ModelPreflightSchema>;

const modelPreflightScenario = async (args: ScenarioArgs): Promise<void> => {
  const stateRoot = requireArg(args, 0);
  const database = openDatabase(stateRoot);
  try {
    const repositoryRoot = createRepository("model-preflight-project");
    const config = buildOrderConfig([repositoryRoot], []);
    writeOrderConfig(stateRoot, config);
    const runtime = runtimeFor(database, stateRoot, process.env, config);
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const before = readOrderConfigState(stateRoot);
    const instructionBefore = readAgentInstructionsState(stateRoot);
    const failure = await outcome(async () => {
      await saveAgentInstructionsExpected(owner, {
        expectedSha256: instructionBefore.sha256,
        configuration: AgentInstructionsConfigV3Schema.parse({
          ...instructionBefore.configuration,
          projectSettings: [
            ...instructionBefore.configuration.projectSettings,
            projectRow("model-preflight-project", repositoryRoot, { providerID: "opencode", id: "not-available" }),
          ],
        }),
      });
    });
    const output = ModelPreflightSchema.parse({
      failure,
      same: JSON.stringify(before) === JSON.stringify(readOrderConfigState(stateRoot)),
      sameRuntime: owner.current === runtime,
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * Account mutation and login exclusions.
 * ------------------------------------------------------------------------- */
const AccountBlockerSchema = z.strictObject({
  mutationFailure: z.string().nullable(),
  loginFailure: z.string().nullable(),
  same: z.boolean(),
});
export type AccountBlockerOutput = z.infer<typeof AccountBlockerSchema>;

const accountBlockerScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openDatabase(stateRoot);
  try {
    writeOrderConfig(stateRoot, buildOrderConfig([], []));
    const runtime = runtimeFor(
      database,
      stateRoot,
      process.env,
      readOrderConfig(stateRoot),
    );
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const before = readOrderConfigState(stateRoot);
    const candidate = await inspectRepositoryCandidate(repositoryRoot);
    if (candidate.gitIdentity === null) {
      throw new TypeError("fixture repository has no Git identity");
    }
    const connect = () =>
      connectRepository(owner, {
        expectedConfigSha256: before.sha256,
        repositoryRoot,
        expectedManifestSha256: candidate.manifestSha256,
        createManifestSha256: null,
        expectedGitIdentity: requireGitIdentity(candidate),
        authorName: "Order Test",
        authorEmail: "order@example.invalid",
      });

    runtime.openCodeAccountMutationActive = true;
    const mutationFailure = await outcome(connect);
    runtime.openCodeAccountMutationActive = false;

    // Test-only control: the login guard reads only non-null identity; the
    // process handle is never dereferenced by Settings admission.
    runtime.openCodeAccountLogin = {
      id: "00000000-0000-4000-8000-000000000001",
      providerAttemptId: "provider-attempt",
      process: {} as OpenCodeAccountLoginControl["process"],
      label: "fixture@example.com",
      authorizationUrl: "https://opencode.ai/console",
      instructions: "fixture",
      expiresAt: "2026-11-13T08:00:00.000Z",
    };
    const loginFailure = await outcome(connect);
    runtime.openCodeAccountLogin = null;

    const output = AccountBlockerSchema.parse({
      mutationFailure,
      loginFailure,
      same: JSON.stringify(before) === JSON.stringify(readOrderConfigState(stateRoot)),
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * An active Run blocks Settings activation.
 * ------------------------------------------------------------------------- */
const ActiveRunSchema = z.strictObject({
  failure: z.string().nullable(),
  same: z.boolean(),
  sameRuntime: z.boolean(),
});
export type ActiveRunOutput = z.infer<typeof ActiveRunSchema>;

const activeRunScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const candidateRepository = requireArg(args, 1);
  const stateRoot = requireArg(args, 2);
  const database = openDatabase(stateRoot);
  try {
    writeOrderConfig(stateRoot, buildOrderConfig([repositoryRoot], []));
    const runtime = runtimeFor(
      database,
      stateRoot,
      process.env,
      readOrderConfig(stateRoot),
    );
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const work = await createWorkItem(runtime, {
      projectId: "settings-active-run",
      schemaId: "change-v1",
      title: "Block Settings while active",
      concernIds: ["shell"],
    });
    storeRun(database, {
      id: "run_77777777-7777-4777-8777-777777777777",
      workItemId: work.id,
      executionTaskId: null,
      stage: "R1",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: shaOf("7"),
      providerSessionId: null,
      terminalClassification: null,
      startedAt: "2026-11-13T08:00:00.000Z",
      endedAt: null,
    });
    const before = readOrderConfigState(stateRoot);
    const candidate = await inspectRepositoryCandidate(candidateRepository);
    if (candidate.gitIdentity === null) {
      throw new TypeError("fixture repository has no Git identity");
    }
    const failure = await outcome(async () => {
      await connectRepository(owner, {
        expectedConfigSha256: before.sha256,
        repositoryRoot: candidateRepository,
        expectedManifestSha256: candidate.manifestSha256,
        createManifestSha256: null,
        expectedGitIdentity: requireGitIdentity(candidate),
        authorName: "Order Test",
        authorEmail: "order@example.invalid",
      });
    });
    const output = ActiveRunSchema.parse({
      failure,
      same: JSON.stringify(before) === JSON.stringify(readOrderConfigState(stateRoot)),
      sameRuntime: owner.current === runtime,
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * Document-root admission refusals leave repository and config untouched.
 * ------------------------------------------------------------------------- */
const DocumentRootSchema = z.strictObject({
  stale: z.string().nullable(),
  conflict: z.string().nullable(),
  execution: z.string().nullable(),
  acceptance: z.string().nullable(),
  acceptanceDisconnect: z.string().nullable(),
  configUnchanged: z.boolean(),
  acceptanceTargetExists: z.boolean(),
  activeRun: z.string().nullable(),
  manifestUnchanged: z.boolean(),
  oldRootExists: z.boolean(),
  staleTargetExists: z.boolean(),
  executionTargetExists: z.boolean(),
  runTargetExists: z.boolean(),
});
export type DocumentRootOutput = z.infer<typeof DocumentRootSchema>;

const documentRootScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openDatabase(stateRoot);
  try {
    const config = buildOrderConfig([repositoryRoot], []);
    const runtime = runtimeFor(database, stateRoot, process.env, config);
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    writeOrderConfig(runtime.stateRoot, config);
    const originalConfig = orderConfigState(owner);
    const created = await createWorkItem(runtime, {
      projectId: "document-root-admission",
      schemaId: "change-v1",
      title: "Migration admission",
      concernIds: ["shell"],
    });
    const manifest = await readValidatedProjectManifestSnapshot(repositoryRoot);
    const manifestPath = join(repositoryRoot, "pontivus-order.toml");
    const originalManifest = readFileSync(manifestPath, "utf8");

    const stale = await outcome(async () => {
      await migrateWorkItemDocumentRoot(owner, {
        repositoryRoot,
        expectedManifestSha256: shaOf("0"),
        targetWorkItemsRoot: "docs/order/stale-target",
      });
    });

    const conflictRoot = join(repositoryRoot, "docs/order/conflict-target");
    mkdirSync(conflictRoot, { recursive: true });
    writeFileSync(join(conflictRoot, "conflict.txt"), "not the governed tree\n");
    const conflict = await outcome(async () => {
      await migrateWorkItemDocumentRoot(owner, {
        repositoryRoot,
        expectedManifestSha256: manifest.sha256,
        targetWorkItemsRoot: "docs/order/conflict-target",
      });
    });
    rmSync(conflictRoot, { recursive: true, force: true });

    updateWorkItemLifecycle(database, created.id, {
      stage: "EXECUTION",
      status: "ACTIVE",
      outcome: null,
    });
    const execution = await outcome(async () => {
      await migrateWorkItemDocumentRoot(owner, {
        repositoryRoot,
        expectedManifestSha256: manifest.sha256,
        targetWorkItemsRoot: "docs/order/execution-target",
      });
    });

    updateWorkItemLifecycle(database, created.id, {
      stage: "AWAITING_ACCEPTANCE",
      status: "ACTIVE",
      outcome: null,
    });
    const acceptance = await outcome(async () => {
      await migrateWorkItemDocumentRoot(owner, {
        repositoryRoot,
        expectedManifestSha256: manifest.sha256,
        targetWorkItemsRoot: "docs/order/acceptance-target",
      });
    });
    const acceptanceDisconnect = await outcome(async () => {
      await disconnectRepository(owner, {
        repositoryRoot,
        expectedConfigSha256: originalConfig.sha256,
      });
    });

    updateWorkItemLifecycle(database, created.id, {
      stage: "PLAN",
      status: "ACTIVE",
      outcome: null,
    });
    const baseline = await resolveHeadCommit(repositoryRoot);
    storeRun(database, {
      id: newRunId(),
      workItemId: created.id,
      executionTaskId: null,
      stage: "PLAN",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "WAITING_FOR_INPUT",
      attempt: 1,
      baselineCommit: baseline,
      contextHash: shaOf("d"),
      providerSessionId: null,
      terminalClassification: null,
      startedAt: "2026-11-13T08:00:00.000Z",
      endedAt: null,
    });
    const activeRun = await outcome(async () => {
      await migrateWorkItemDocumentRoot(owner, {
        repositoryRoot,
        expectedManifestSha256: manifest.sha256,
        targetWorkItemsRoot: "docs/order/run-target",
      });
    });

    const output = DocumentRootSchema.parse({
      stale,
      conflict,
      execution,
      acceptance,
      acceptanceDisconnect,
      configUnchanged: orderConfigState(owner).sha256 === originalConfig.sha256,
      acceptanceTargetExists: existsSync(join(repositoryRoot, "docs/order/acceptance-target")),
      activeRun,
      manifestUnchanged: readFileSync(manifestPath, "utf8") === originalManifest,
      oldRootExists: existsSync(join(repositoryRoot, "docs/order/work-items")),
      staleTargetExists: existsSync(join(repositoryRoot, "docs/order/stale-target")),
      executionTargetExists: existsSync(join(repositoryRoot, "docs/order/execution-target")),
      runTargetExists: existsSync(join(repositoryRoot, "docs/order/run-target")),
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * Agent instruction catalog save and conflict rules.
 * ------------------------------------------------------------------------- */
const LibrarySaveSchema = z.strictObject({
  records: z.number().int().nonnegative(),
  sha: z.string(),
  curated: z.number().int().nonnegative(),
  saved: z.boolean(),
  preserved: z.boolean(),
  catalogUnchanged: z.boolean(),
});
export type LibrarySaveOutput = z.infer<typeof LibrarySaveSchema>;

const librarySaveAdoptScenario = async (args: ScenarioArgs): Promise<void> => {
  const stateRoot = requireArg(args, 0);
  writeOrderConfig(stateRoot, buildOrderConfig([], []));
  const before = readAgentInstructionsState(stateRoot);
  const library = agentSkillLibraryState();
  const curated = before.configuration.skills.filter((skill) => {
    const v2 = InstructionSkillV2Schema.safeParse(skill);
    return v2.success && v2.data.origin.kind === "CURATED";
  });
  const saved = writeAgentInstructionsExpected(
    stateRoot,
    before.sha256,
    before.configuration,
  );
  const after = readAgentInstructionsState(stateRoot);
  const output = LibrarySaveSchema.parse({
    records: library.catalog.records.length,
    sha: library.sha256,
    curated: curated.length,
    saved: saved !== null && saved.sha256 === after.sha256,
    preserved: JSON.stringify(after.configuration) === JSON.stringify(before.configuration),
    catalogUnchanged: agentSkillLibraryState().sha256 === library.sha256,
  });
  process.stdout.write(JSON.stringify(output) + "\n");
};

const LibraryConflictSchema = z.strictObject({
  stale: z.boolean(),
  unqualified: z.string().nullable(),
  tampered: z.string().nullable(),
  unchanged: z.boolean(),
  skillCount: z.number().int().nonnegative(),
  localCreated: z.boolean(),
  unrelatedUnchanged: z.boolean(),
  invalidOrigin: z.string().nullable(),
  removed: z.string().nullable(),
});
export type LibraryConflictOutput = z.infer<typeof LibraryConflictSchema>;

const librarySaveConflictScenario = async (args: ScenarioArgs): Promise<void> => {
  const stateRoot = requireArg(args, 0);
  writeOrderConfig(stateRoot, buildOrderConfig([], []));
  const before = readAgentInstructionsState(stateRoot);
  const stale = writeAgentInstructionsExpected(
    stateRoot,
    shaOf("0"),
    before.configuration,
  );
  const unqualified = syncOutcome(() => {
    assertInstructionCatalogIntegrity(
      AgentInstructionsConfigV3Schema.parse({
        ...before.configuration,
        skills: [
          ...before.configuration.skills,
          {
            id: "unreviewed-skill",
            name: "Unreviewed",
            markdown: "# unreviewed",
            origin: { kind: "LOCAL" },
          },
        ],
      }),
    );
  });
  const tampered = syncOutcome(() => {
    const historical = shippedV3();
    validateSkillSourceRecords(
      {
        ...historical,
        skills: historical.skills.map((skill) =>
          skill.origin.kind === "CURATED"
            ? { ...skill, markdown: "# tampered" }
            : skill,
        ),
      },
      readAgentSkillLibrary(),
      (value: string) => sha256Text(value),
    );
  });
  const after = readAgentInstructionsState(stateRoot);
  const newSkill = {
    id: "local/12345678-1234-4123-8123-123456789abc",
    name: "Local authored method",
    markdown: "# Local method",
    origin: { kind: "LOCAL" },
  };
  const candidate = AgentInstructionsConfigV3Schema.parse({
    ...after.configuration,
    skills: [...after.configuration.skills, newSkill],
  });
  const created = writeAgentInstructionsExpected(stateRoot, after.sha256, candidate);
  const current = readAgentInstructionsState(stateRoot);
  const invalidOrigin = syncOutcome(() => {
    assertInstructionCatalogIntegrity(
      AgentInstructionsConfigV3Schema.parse({
        ...current.configuration,
        skills: current.configuration.skills.map((skill) =>
          skill.id === newSkill.id
            ? { ...skill, origin: { kind: "CURATED", sourceId: "moka/grill-me" } }
            : skill,
        ),
      }),
      current.configuration,
    );
  });
  const removed = syncOutcome(() => {
    assertInstructionCatalogIntegrity(after.configuration, current.configuration);
  });
  const output = LibraryConflictSchema.parse({
    stale: stale === null,
    unqualified,
    tampered,
    unchanged: after.sha256 === before.sha256,
    skillCount: after.configuration.skills.length,
    localCreated:
      created !== null &&
      created.sha256 === current.sha256 &&
      JSON.stringify(
        current.configuration.skills.find((skill) => skill.id === newSkill.id),
      ) === JSON.stringify(newSkill),
    unrelatedUnchanged:
      JSON.stringify(current.configuration.assignments) ===
        JSON.stringify(before.configuration.assignments) &&
      JSON.stringify(current.configuration.prompts) ===
        JSON.stringify(before.configuration.prompts) &&
      JSON.stringify(current.configuration.projectSettings) ===
        JSON.stringify(before.configuration.projectSettings),
    invalidOrigin,
    removed,
  });
  process.stdout.write(JSON.stringify(output) + "\n");
};

/* ------------------------------------------------------------------------- *
 * Model selection persistence and stale-write classification.
 * ------------------------------------------------------------------------- */
const ModelSelectionSchema = z.strictObject({
  beforeSha: z.string(),
  savedSha: z.string().nullable(),
  savedModel: z.object({ providerID: z.string(), id: z.string() }).nullable(),
  afterSaveSha: z.string(),
  afterSaveHasInventory: z.string(),
  stale: z.unknown(),
  afterStaleSha: z.string(),
  bufferPreserved: z.boolean(),
  conflict: z.object({ status: z.number(), code: z.string() }),
  changedSkillId: z.string().nullable(),
  changedAssignmentKey: z.string().nullable(),
});
export type ModelSelectionOutput = z.infer<typeof ModelSelectionSchema>;

const modelSelectionScenario = async (args: ScenarioArgs): Promise<void> => {
  const stateRoot = requireArg(args, 0);
  const repositoryRoot = createRepository("model-selection-project");
  const config = buildOrderConfig([repositoryRoot], []);
  writeOrderConfig(stateRoot, config);
  const database = openDatabase(stateRoot);
  try {
    const runtime = runtimeFor(database, stateRoot, process.env, config);
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const before = readAgentInstructionsState(stateRoot);

    // Historical v1/v2/v4 evidence: a saved global modelSelection/global model
    // was once productive. It is retained as a preimage only; the productive
    // save below is an exact v3 Project row with no global fallback.
    const historicalGlobalModel = LEGACY_V4_GLOBAL_MODEL;

    const assignmentModels = [
      {
        kind: "CHANGE" as const,
        stage: "EXECUTION" as const,
        role: "BUILDER" as const,
        qa: false,
        model: AVAILABLE_MODEL,
      },
    ];
    const saved = await saveAgentInstructionsExpected(owner, {
      expectedSha256: before.sha256,
      configuration: AgentInstructionsConfigV3Schema.parse({
        ...before.configuration,
        projectSettings: [
          ...before.configuration.projectSettings,
          { ...projectRow("model-selection-project", repositoryRoot), defaultModel: null, assignmentModels },
        ],
      }),
    });
    const afterSave = readAgentInstructionsState(stateRoot);
    const stale = writeAgentInstructionsExpected(stateRoot, before.sha256, afterSave.configuration);
    const afterStale = readAgentInstructionsState(stateRoot);
    // S-03/b owns the HTTP owner and will retire the stale global imports;
    // load it lazily so the CAS proof itself is not coupled to that handoff.
    const { classifyHttpFailure } = await import("../src/daemon/server.ts");
    const conflict = classifyHttpFailure(
      new TypeError("Order agent instructions changed since they were loaded"),
    );
    const changedSkillId = syncOutcome(() => {
      AgentInstructionsConfigV3Schema.parse({
        ...afterStale.configuration,
        skills: afterStale.configuration.skills.map((skill, index) =>
          index === 0 ? { ...skill, id: "mutated-skill-id" } : skill,
        ),
      });
    });
    const changedAssignmentKey = syncOutcome(() => {
      writeAgentInstructionsExpected(stateRoot, afterStale.sha256, {
        ...afterStale.configuration,
        assignments: afterStale.configuration.assignments.map((assignment, index) =>
          index === 0 ? { ...assignment, qa: !assignment.qa } : assignment,
        ),
      });
    });
    const savedRow = saved.configuration.projectSettings.find(
      (row) => row.projectId === "model-selection-project",
    );
    const output = ModelSelectionSchema.parse({
      beforeSha: before.sha256,
      savedSha: saved.sha256,
      savedModel: savedRow?.assignmentModels[0]?.model ?? null,
      afterSaveSha: afterSave.sha256,
      afterSaveHasInventory:
        afterSave.configuration.skills.length +
        "/" +
        afterSave.configuration.prompts.length +
        "/" +
        afterSave.configuration.assignments.length,
      stale,
      afterStaleSha: afterStale.sha256,
      bufferPreserved: JSON.stringify(afterSave) === JSON.stringify(afterStale),
      conflict: { status: conflict.status, code: conflict.code },
      changedSkillId,
      changedAssignmentKey,
    });
    if (historicalGlobalModel.id !== AVAILABLE_MODEL.id) {
      throw new TypeError("fixture preimage drifted from its historical global model");
    }
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

const ProjectModelCasHttpSchema = z.strictObject({
  initialSha: z.string(),
  savedSha: z.string(),
  competingSha: z.string(),
  recoveredSha: z.string(),
  staleStatus: z.number(),
  staleCode: z.string(),
  unavailableStatus: z.number(),
  unavailableCode: z.string(),
  foreignStatus: z.number(),
  foreignCode: z.string(),
  missingModelCode: z.string().nullable(),
  staleBytesUnchanged: z.boolean(),
  refusalBytesUnchanged: z.boolean(),
  projectBUnchanged: z.boolean(),
  historicalRunUnchanged: z.boolean(),
  readbackCurrent: z.boolean(),
  recoveredModel: z.boolean(),
});
export type ProjectModelCasHttpOutput = z.infer<typeof ProjectModelCasHttpSchema>;

/** Real authenticated Settings ingress: one exact Project A/B CAS, stale
 * refusal, explicit readback and deliberate resave. No HTTP response is
 * invented from classifyHttpFailure or a test-only mutation handler. */
const projectModelCasHttpScenario = async (args: ScenarioArgs): Promise<void> => {
  const stateRoot = requireArg(args, 0);
  const repositoryA = createRepository("project-a");
  const repositoryB = createRepository("project-b");
  const config = buildOrderConfig([repositoryA, repositoryB], []);
  writeOrderConfig(stateRoot, config);
  const database = openDatabase(stateRoot);
  try {
    const runtime = runtimeFor(database, stateRoot, process.env, config);
    runtime.schedulerStopped = true;
    const initial = readAgentInstructionsState(stateRoot);
    const a = { ...projectRow("project-a", repositoryA), defaultModel: null };
    const b = projectRow("project-b", repositoryB);
    const adopted = writeAgentInstructionsExpected(
      stateRoot,
      initial.sha256,
      AgentInstructionsConfigV3Schema.parse({
        ...initial.configuration,
        projectSettings: [a, b],
      }),
    );
    if (adopted === null) throw new TypeError("initial Project rows were not saved");
    const work = await createWorkItem(runtime, {
      projectId: "project-a",
      schemaId: "change-v1",
      title: "Retain model Save history",
      concernIds: ["shell"],
    });
    storeRun(database, {
      id: newRunId(),
      workItemId: work.id,
      executionTaskId: null,
      stage: "R1",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "CANCELLED",
      attempt: 1,
      baselineCommit: await resolveHeadCommit(repositoryA),
      contextHash: shaOf("a"),
      providerSessionId: null,
      terminalClassification: null,
      startedAt: "2026-11-13T08:00:00.000Z",
      endedAt: "2026-11-13T08:00:01.000Z",
    });
    const retainedRun = JSON.stringify(loadRunsForWorkItem(database, work.id));
    const readinessOwner = createCoordinatorRuntimeOwner(runtime);
    let missingModelCode: string | null = null;
    try {
      await requireStageRunReadiness(readinessOwner, work.id);
    } catch (error) {
      missingModelCode =
        typeof error === "object" && error !== null && "orderCode" in error && typeof error.orderCode === "string"
          ? error.orderCode
          : null;
    }

    const daemon = await openAuthenticatedDaemon(runtime);
    try {
      const read = async () => {
        const response = await daemon.send(
          "GET",
          "/api/settings/agent-instructions?" +
            new URLSearchParams({ projectId: "project-a", repositoryRoot: repositoryA }).toString(),
        );
        if (!response.ok) throw new TypeError("authenticated Project Settings read failed");
        return z.object({
          configuration: AgentInstructionsConfigV3Schema,
          sha256: z.string(),
        }).parse(await response.json());
      };
      const put = (configuration: AgentInstructionsConfigV3, expectedSha256: string) =>
        daemon.send("PUT", "/api/settings/agent-instructions", { configuration, expectedSha256 });
      const first = await read();
      const aWithModel = AgentInstructionsConfigV3Schema.parse({
        ...first.configuration,
        projectSettings: first.configuration.projectSettings.map((row) =>
          row.projectId === "project-a" ? { ...row, defaultModel: AVAILABLE_MODEL } : row,
        ),
      });
      const savedResponse = await put(aWithModel, first.sha256);
      if (!savedResponse.ok) throw new TypeError("authenticated Project A model Save failed");
      const saved = await read();
      const bAfterSave = saved.configuration.projectSettings.find((row) => row.projectId === "project-b");

      // A second writer changes only A's prompt; the first editor still sends
      // the old whole-document SHA. The server must refuse before any effect.
      const competing = writeAgentInstructionsExpected(
        stateRoot,
        saved.sha256,
        AgentInstructionsConfigV3Schema.parse({
          ...saved.configuration,
          projectSettings: saved.configuration.projectSettings.map((row) =>
            row.projectId === "project-a"
              ? { ...row, promptOverrides: [{ id: "change-r1", markdown: "# Competing A edit\n" }] }
              : row,
          ),
        }),
      );
      if (competing === null) throw new TypeError("competing Project A Save failed");
      const staleCandidate = AgentInstructionsConfigV3Schema.parse({
        ...saved.configuration,
        projectSettings: saved.configuration.projectSettings.map((row) =>
          row.projectId === "project-a"
            ? { ...row, assignmentModels: [{
                kind: "CHANGE", stage: "EXECUTION", role: "BUILDER", qa: false, model: AVAILABLE_MODEL,
              }] }
            : row,
        ),
      });
      const beforeStale = readFileSync(join(stateRoot, "agent-instructions.json"));
      const staleResponse = await put(staleCandidate, saved.sha256);
      const staleError = OrderHttpErrorSchema.parse(await staleResponse.json());
      const staleBytesUnchanged =
        beforeStale.equals(readFileSync(join(stateRoot, "agent-instructions.json")));

      const current = await read();
      const recoveredCandidate = AgentInstructionsConfigV3Schema.parse({
        ...current.configuration,
        projectSettings: current.configuration.projectSettings.map((row) =>
          row.projectId === "project-a"
            ? { ...row, assignmentModels: [{
                kind: "CHANGE", stage: "EXECUTION", role: "BUILDER", qa: false, model: AVAILABLE_MODEL,
              }] }
            : row,
        ),
      });
      const recoveredResponse = await put(recoveredCandidate, current.sha256);
      if (!recoveredResponse.ok) throw new TypeError("explicit current-SHA Project A resave failed");
      const recovered = await read();

      const unavailableCandidate = AgentInstructionsConfigV3Schema.parse({
        ...recovered.configuration,
        projectSettings: recovered.configuration.projectSettings.map((row) =>
          row.projectId === "project-a"
            ? { ...row, defaultModel: { providerID: "opencode", id: "fixture-model-unavailable" } }
            : row,
        ),
      });
      const beforeRefusals = readFileSync(join(stateRoot, "agent-instructions.json"));
      const unavailableResponse = await put(unavailableCandidate, recovered.sha256);
      const unavailableError = OrderHttpErrorSchema.parse(await unavailableResponse.json());
      const foreignCandidate = AgentInstructionsConfigV3Schema.parse({
        ...recovered.configuration,
        projectSettings: recovered.configuration.projectSettings.map((row) =>
          row.projectId === "project-a" ? { ...row, repositoryRoot: repositoryB } : row,
        ),
      });
      const foreignResponse = await put(foreignCandidate, recovered.sha256);
      const foreignError = OrderHttpErrorSchema.parse(await foreignResponse.json());
      const after = readAgentInstructionsState(stateRoot);
      const output = ProjectModelCasHttpSchema.parse({
        initialSha: first.sha256,
        savedSha: saved.sha256,
        competingSha: competing.sha256,
        recoveredSha: recovered.sha256,
        staleStatus: staleResponse.status,
        staleCode: staleError.code,
        unavailableStatus: unavailableResponse.status,
        unavailableCode: unavailableError.code,
        foreignStatus: foreignResponse.status,
        foreignCode: foreignError.code,
        missingModelCode,
        staleBytesUnchanged,
        refusalBytesUnchanged: beforeRefusals.equals(readFileSync(join(stateRoot, "agent-instructions.json"))),
        projectBUnchanged: JSON.stringify(bAfterSave) ===
          JSON.stringify(after.configuration.projectSettings.find((row) => row.projectId === "project-b")),
        historicalRunUnchanged: retainedRun === JSON.stringify(loadRunsForWorkItem(database, work.id)),
        readbackCurrent: current.sha256 === competing.sha256,
        recoveredModel: after.configuration.projectSettings.find((row) => row.projectId === "project-a")
          ?.assignmentModels[0]?.model.id === AVAILABLE_MODEL.id,
      });
      process.stdout.write(JSON.stringify(output) + "\n");
    } finally {
      await daemon.stop();
    }
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * Conditional selector validity survives model-selection edits.
 * ------------------------------------------------------------------------- */
const ConditionalSelectorsSchema = z.strictObject({
  modelOnlyEdit: z.string().nullable(),
  unknownProject: z.string().nullable(),
  unknownConcern: z.string().nullable(),
  retainedAfterDisconnect: z.string().nullable(),
  newSelectorAfterDisconnect: z.string().nullable(),
});
export type ConditionalSelectorsOutput = z.infer<typeof ConditionalSelectorsSchema>;

const conditionalSelectorsScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const shipped = shippedV3();
  const connected = buildOrderConfig([repositoryRoot], []);
  const disconnected = buildOrderConfig([], []);
  const firstSkillId = shipped.skills[0]?.id;
  if (firstSkillId === undefined) throw new TypeError("shipped instructions have no skill");
  const base = {
    ...shipped,
    projectSettings: [projectRow("registered-alpha", repositoryRoot)],
  };
  const withSelection = (assignments: typeof shipped.assignments) =>
    AgentInstructionsConfigV3Schema.parse({
      ...base,
      projectSettings: base.projectSettings.map((row) => ({
        ...row,
        projectId: assignments[0]?.conditional.at(-1)?.projectId ?? row.projectId,
        assignmentOverrides: assignments,
      })),
    });
  const selector = (projectId: string, concernId: string) => ({
    skillId: firstSkillId,
    projectId,
    concernId,
  });
  const withExtraSelector = (value: { skillId: string; projectId: string; concernId: string }) =>
    withSelection(
      shipped.assignments.map((assignment, index) =>
        index === 0
          ? {
              ...assignment,
              conditional: [...assignment.conditional, value],
            }
          : assignment,
      ),
    );
  const validate = (
    config: OrderConfigV5,
    proposed: ReturnType<typeof withSelection>,
    prior: ReturnType<typeof withSelection> | typeof base = base,
  ) =>
    outcome(async () => {
      const projects = await loadConfiguredProjects(config.repositoryRoots);
      await validateInstructionSelectors(
        new Map(projects.map(({ manifest, repositoryRoot }) => [manifest.projectId, repositoryRoot])),
        prior, proposed,
      );
    });
  const output = ConditionalSelectorsSchema.parse({
    modelOnlyEdit: await validate(connected, withSelection(shipped.assignments)),
    unknownProject: await validate(
      connected,
      withExtraSelector(selector("unconfigured-project", "shell")),
    ),
    unknownConcern: await validate(
      connected,
      withExtraSelector(selector("registered-alpha", "no-such-concern")),
    ),
    retainedAfterDisconnect: await validate(
      disconnected,
      withExtraSelector(selector("registered-alpha", "shell")),
      withExtraSelector(selector("registered-alpha", "shell")),
    ),
    newSelectorAfterDisconnect: await validate(
      disconnected,
      withExtraSelector(selector("registered-alpha", "shell")),
    ),
  });
  process.stdout.write(JSON.stringify(output) + "\n");
};

/* ------------------------------------------------------------------------- *
 * S-UAT-02: a shared Skill-library Save-as-new leaves both exact Projects'
 * v3 workflow rows byte-identical (no implicit A→B adoption).
 * ------------------------------------------------------------------------- */
const SharedSkillSchema = z.strictObject({
  saved: z.boolean(),
  aUnchanged: z.boolean(),
  bUnchanged: z.boolean(),
  newSkillPresent: z.boolean(),
  configUnchanged: z.boolean(),
  bothRowsPresent: z.boolean(),
});
export type SharedSkillOutput = z.infer<typeof SharedSkillSchema>;

const sharedSkillUnrelatedProjectScenario = async (args: ScenarioArgs): Promise<void> => {
  const stateRoot = requireArg(args, 0);
  const repositoryRootA = createRepository("project-a");
  const repositoryRootB = createRepository("project-b");
  const config = buildOrderConfig([repositoryRootA, repositoryRootB], []);
  writeOrderConfig(stateRoot, config);
  const beforeConfigSha = readOrderConfigState(stateRoot).sha256;
  const database = openDatabase(stateRoot);
  try {
    const runtime = runtimeFor(database, stateRoot, process.env, config);
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const base = readAgentInstructionsState(stateRoot);
    const methodA = "# Project A method\n\nA-only bytes.\n";
    const methodB = "# Project B method\n\nB-only bytes.\n";
    const rowA = ProjectWorkflowSettingsSchema.parse({
      projectId: "project-a",
      repositoryRoot: repositoryRootA,
      defaultModel: AVAILABLE_MODEL,
      assignmentOverrides: [],
      assignmentModels: [],
      promptOverrides: [{ id: "change-r1", markdown: methodA }],
      skillOverrides: [{ id: "research", markdown: "# A skill\n" }],
    });
    const rowB = ProjectWorkflowSettingsSchema.parse({
      projectId: "project-b",
      repositoryRoot: repositoryRootB,
      defaultModel: { providerID: "opencode", id: "project-b-only-model" },
      assignmentOverrides: [],
      assignmentModels: [],
      promptOverrides: [{ id: "change-r1", markdown: methodB }],
      skillOverrides: [{ id: "research", markdown: "# B skill\n" }],
    });
    const withRows = AgentInstructionsConfigV3Schema.parse({
      ...base.configuration,
      projectSettings: [rowA, rowB],
    });
    const adopted = writeAgentInstructionsExpected(stateRoot, base.sha256, withRows);
    if (adopted === null) throw new TypeError("fixture Project rows could not be adopted");

    const newSkill = {
      id: "local/12345678-1234-4123-8123-123456789abc",
      name: "Shared authored skill",
      markdown: "# Shared skill\n",
      origin: { kind: "LOCAL" as const },
    };
    const proposed = AgentInstructionsConfigV3Schema.parse({
      ...adopted.configuration,
      skills: [...adopted.configuration.skills, newSkill],
    });
    const saved = await saveAgentInstructionsExpected(owner, {
      configuration: proposed,
      expectedSha256: adopted.sha256,
    });
    const after = readAgentInstructionsState(stateRoot);
    const rowsBefore = adopted.configuration.projectSettings;
    const rowsAfter = after.configuration.projectSettings;
    const output = SharedSkillSchema.parse({
      saved: saved.sha256 === after.sha256,
      aUnchanged:
        JSON.stringify(rowsBefore.find((row) => row.projectId === "project-a")) ===
        JSON.stringify(rowsAfter.find((row) => row.projectId === "project-a")),
      bUnchanged:
        JSON.stringify(rowsBefore.find((row) => row.projectId === "project-b")) ===
        JSON.stringify(rowsAfter.find((row) => row.projectId === "project-b")),
      newSkillPresent:
        after.configuration.skills.some((skill) => skill.id === newSkill.id) &&
        !rowsAfter.some((row) => JSON.stringify(row).includes(newSkill.id)),
      configUnchanged: readOrderConfigState(stateRoot).sha256 === beforeConfigSha,
      bothRowsPresent: rowsAfter.length === 2,
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * Scenario dispatch. The name is a finite literal set, never free-form code.
 * ------------------------------------------------------------------------- */
const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "affected-readiness":
      return affectedReadinessScenario(args);
    case "independent-model":
      return independentModelScenario(args);
    case "structural-recovery":
      return structuralRecoveryScenario(args);
    case "missing-git":
      return missingGitScenario(args);
    case "connect-repository":
      return connectRepositoryScenario(args);
    case "undrained-predecessor":
      return undrainedPredecessorScenario(args);
    case "disconnect-history":
      return disconnectHistoryScenario(args);
    case "blocked-admission":
      return blockedAdmissionScenario(args);
    case "provider-unavailable":
      return providerUnavailableScenario(args);
    case "model-preflight":
      return modelPreflightScenario(args);
    case "account-blocker":
      return accountBlockerScenario(args);
    case "active-run":
      return activeRunScenario(args);
    case "document-root":
      return documentRootScenario(args);
    case "library-save-adopt":
      return librarySaveAdoptScenario(args);
    case "library-save-conflict":
      return librarySaveConflictScenario(args);
    case "model-selection":
      return modelSelectionScenario(args);
    case "project-model-cas-http":
      return projectModelCasHttpScenario(args);
    case "shared-skill-unrelated-project":
      return sharedSkillUnrelatedProjectScenario(args);
    case "conditional-selectors":
      return conditionalSelectorsScenario(args);
    default:
      throw new TypeError(`unknown daemon settings scenario: ${String(name)}`);
  }
};

void serveScenarios(main).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
