/**
 * Bun-only scenario child for the daemon control-plane proofs. Bun.serve,
 * Response, bun:sqlite handles and CoordinatorRuntime/DaemonServer values stay
 * in this process; only canonical facts and ids are printed as JSON. The
 * Node-hosted parent owns temp setup, case identities and every assertion.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import {
  AbsoluteDirectoryPathSchema,
  GitIdentityValueSchema,
  RepositoryPathSchema,
  type GitCommit,
  type OpenCodeModelRef,
  type OrderConfigV5,
  type RepositoryGitIdentity,
} from "../src/core/contracts.ts";
import { workItemDocumentPath } from "../src/core/work-item-source.ts";
import { reconcileWorkItemSources } from "../src/daemon/work-item-source.ts";
import { currentFileArtifact } from "../src/daemon/authority.ts";
import {
  createWorkItem,
  getWorkItem,
  getWorkItemSource,
  getWorkItemSourceDiagnostics,
  listArtifacts,
  listCurrentLifecycleArtifacts,
  listWorkItems as coordinatorListWorkItems,
  saveSourceBody,
  stopCoordinatorScheduler,
} from "../src/daemon/coordinator.ts";
import { appendRunEvent, insertRun, updateRun } from "../src/daemon/run.ts";
import {
  createCoordinatorRuntime,
  createCoordinatorRuntimeOwner,
  type CoordinatorRuntime,
} from "../src/daemon/runtime.ts";
import {
  connectRepository,
  disconnectRepository,
  migrateWorkItemDocumentRoot,
} from "../src/daemon/settings.ts";
import {
  connectedRepositoryStates,
  inspectRepositoryCandidate,
  installationReadiness,
} from "../src/daemon/settings-readiness.ts";
import { resolveDaemonBind, startDaemonServer, startOrderDaemon } from "../src/daemon/server.ts";
import { openCodeAccountState, removeSavedOpenCodeAccount } from "../src/daemon/opencode-account.ts";
import { buildOrderConfig, readOrderConfig, readOrderConfigState, writeOrderConfig } from "../src/shell/config.ts";
import { readValidatedProjectManifestSnapshot } from "../src/shell/project.ts";
import { resolveHeadCommit } from "../src/shell/repository.ts";
import {
  claimStateRootCustody,
  loadOrCreateDaemonToken,
  newRunId,
  settleStateRootCustody,
  sha256Text,
} from "../src/shell/runtime.ts";
import { openOrderDatabase } from "../src/shell/sqlite.ts";
import {
  readWorkItemSource,
  replaceWorkItemSourceFile,
} from "../src/shell/work-item-source.ts";

const requireArg = (args: readonly string[], index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`scenario argument ${index} is required`);
  return value;
};

const shellModel: OpenCodeModelRef = { providerID: "opencode", id: "glm-5.3-flash-free" };

/** The persisted config is strict v5; the in-memory runtime still carries the
 * v4 projection production reads (no global fallback survives into v5 bytes). */
const runtimeFor = (
  database: Parameters<typeof createCoordinatorRuntimeOwner>[0]["database"],
  stateRoot: string,
  environment: NodeJS.ProcessEnv,
  config: OrderConfigV5,
  model: OpenCodeModelRef | null = shellModel,
): CoordinatorRuntime =>
  createCoordinatorRuntime(database, stateRoot, environment, {
    version: 4,
    model,
    repositoryRoots: config.repositoryRoots,
    referenceRoots: config.projectReferences.flatMap((reference) => reference.referenceRoots),
  });

const freeLoopbackPort = async (): Promise<number> => {
  const probe = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response("probe"),
  });
  const port = probe.port;
  if (port === undefined) throw new TypeError("loopback probe did not bind a port");
  await probe.stop(true);
  return port;
};

const daemonEnvironment = (state: string, binary: string, port: number): NodeJS.ProcessEnv => ({
  ...process.env,
  PONTIVUS_ORDER_STATE_ROOT: state,
  PONTIVUS_ORDER_OPENCODE_BIN: binary,
  PONTIVUS_ORDER_BIND: `127.0.0.1:${port}`,
});

const jsonBody = async (response: Response): Promise<unknown> => (await response.json()) as unknown;
const digestBody = (body: unknown): { sha256: string } => z.object({ sha256: z.string() }).parse(body);
const tokenBody = (body: unknown): { token: string } => z.object({ token: z.string() }).parse(body);

const ReadinessSchema = z.object({ ready: z.boolean(), blockers: z.array(z.string()) });
const AccountStateSchema = z.object({
  accounts: z.array(z.unknown()),
  activeAccountId: z.string().nullable(),
});
const RepositoryStateSchema = z.object({
  status: z.string(),
  attention: z.array(z.string()),
});
const TagSchema = z.object({ tag: z.string(), sha256: z.string() });

const EmptyV4OutputSchema = z.object({
  config: z.object({
    version: z.number(),
    model: z.unknown().nullable(),
    repositoryRoots: z.array(z.string()),
  }),
  schedulerStopped: z.boolean(),
  readiness: ReadinessSchema,
});
export type EmptyV4Output = z.infer<typeof EmptyV4OutputSchema>;

/** Empty v4 configuration boots into an incomplete-but-valid readiness state. */
const emptyV4 = async (args: readonly string[]): Promise<void> => {
  const emptyState = requireArg(args, 0);
  const binary = requireArg(args, 1);
  claimStateRootCustody(emptyState);
  writeOrderConfig(emptyState, buildOrderConfig([], []));
  await settleStateRootCustody(emptyState);
  const port = await freeLoopbackPort();
  const daemon = await startOrderDaemon(daemonEnvironment(emptyState, binary, port));
  try {
    const readiness = await installationReadiness(
      createCoordinatorRuntimeOwner(daemon.coordinator),
    );
    console.log(
      JSON.stringify({
        config: daemon.coordinator.config,
        schedulerStopped: daemon.coordinator.schedulerStopped,
        readiness,
      }),
    );
  } finally {
    await daemon.stop();
  }
};

const DriftConfigOutputSchema = z.object({ version: z.number() });
export type DriftConfigOutput = z.infer<typeof DriftConfigOutputSchema>;

/** A drifted configured repository is still a version-4 config. */
const driftConfig = async (args: readonly string[]): Promise<void> => {
  const state = requireArg(args, 0);
  const repository = requireArg(args, 1);
  claimStateRootCustody(state);
  const repositoryRoot = AbsoluteDirectoryPathSchema.parse(repository);
  writeOrderConfig(
    state,
    buildOrderConfig([repositoryRoot], [{ projectId: "fixture", repositoryRoot, referenceRoots: [] }]),
  );
  await settleStateRootCustody(state);
  console.log(JSON.stringify(readOrderConfig(state)));
};

const DriftReconnectOutputSchema = z.object({
  repositories: z.array(RepositoryStateSchema),
  schedulerStopped: z.boolean(),
});
export type DriftReconnectOutput = z.infer<typeof DriftReconnectOutputSchema>;

/** A removed configured repository is reported as unavailable attention. */
const driftReconnect = async (args: readonly string[]): Promise<void> => {
  const state = requireArg(args, 0);
  const binary = requireArg(args, 1);
  const port = await freeLoopbackPort();
  const daemon = await startOrderDaemon(daemonEnvironment(state, binary, port));
  try {
    const repositories = await connectedRepositoryStates(daemon.coordinator.config);
    console.log(
      JSON.stringify({
        repositories,
        schedulerStopped: daemon.coordinator.schedulerStopped,
      }),
    );
  } finally {
    await daemon.stop();
  }
};

const AccountRemovalOutputSchema = z.object({
  blocked: z.string().nullable(),
  afterBlocked: AccountStateSchema,
  removed: AccountStateSchema,
  readiness: ReadinessSchema,
});
export type AccountRemovalOutput = z.infer<typeof AccountRemovalOutputSchema>;

/** Account removal is refused during an active Run and yields account-required
 * readiness after the final removal. */
const accountRemoval = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const database = openOrderDatabase(state);
  try {
    const repositoryRoot = AbsoluteDirectoryPathSchema.parse(repository);
    const config = buildOrderConfig(
      [repositoryRoot],
      [{ projectId: "account-removal", repositoryRoot, referenceRoots: [] }],
    );
    writeOrderConfig(state, config);
    const runtime = runtimeFor(
      database,
      state,
      { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: binary },
      config,
    );
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const created = await createWorkItem(runtime, {
      projectId: "account-removal",
      schemaId: "change-v1",
      title: "Account removal admission",
      concernIds: ["shell"],
    });
    const baseline: GitCommit = await resolveHeadCommit(repository);
    const active = insertRun(runtime, {
      id: newRunId(),
      workItemId: created.id,
      executionTaskId: null,
      stage: "R1",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: baseline,
      contextHash: sha256Text("a".repeat(64)),
      providerSessionId: null,
      terminalClassification: null,
      startedAt: "2026-11-13T09:00:00.000Z",
      endedAt: null,
    });
    let blocked: string | null = null;
    try {
      await removeSavedOpenCodeAccount(runtime, "credential_fixture", {
        expectedActiveAccountId: "credential_fixture",
      });
    } catch (error) {
      blocked = error instanceof Error ? error.message : String(error);
    }
    const afterBlocked = await openCodeAccountState(runtime);
    updateRun(runtime, active.id, {
      status: "CANCELLED",
      endedAt: "2026-11-13T09:01:00.000Z",
    });
    const removed = await removeSavedOpenCodeAccount(runtime, "credential_fixture", {
      expectedActiveAccountId: "credential_fixture",
    });
    const readiness = await installationReadiness(owner);
    console.log(JSON.stringify({ blocked, afterBlocked, removed, readiness }));
  } finally {
    database.close();
  }
};

const SettingsReconnectOutputSchema = z.object({
  createdId: z.string(),
  hidden: z.array(z.string()),
  visible: z.array(z.string()),
});
export type SettingsReconnectOutput = z.infer<typeof SettingsReconnectOutputSchema>;

/** Retained WorkItems are hidden on disconnect and rediscovered on reconnect. */
const settingsReconnect = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const database = openOrderDatabase(state);
  try {
    const repositoryRoot = AbsoluteDirectoryPathSchema.parse(repository);
    const config = buildOrderConfig(
      [repositoryRoot],
      [{ projectId: "settings-reconnect", repositoryRoot, referenceRoots: [] }],
    );
    writeOrderConfig(state, config);
    const runtime = runtimeFor(
      database,
      state,
      { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: binary },
      readOrderConfig(state),
      null,
    );
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const created = await createWorkItem(runtime, {
      projectId: "settings-reconnect",
      schemaId: "change-v1",
      title: "Reconnect retained work",
      concernIds: ["shell"],
    });
    const first = readOrderConfigState(state);
    await disconnectRepository(owner, {
      expectedConfigSha256: first.sha256,
      repositoryRoot: AbsoluteDirectoryPathSchema.parse(repository),
    });
    const hidden = coordinatorListWorkItems(owner.current).map((item) => item.id);
    const second = readOrderConfigState(state);
    const candidate = await inspectRepositoryCandidate(repository);
    if (candidate.gitIdentity === null) throw new TypeError("fixture repository has no Git identity");
    const gitIdentity: RepositoryGitIdentity = candidate.gitIdentity;
    await connectRepository(owner, {
      expectedConfigSha256: second.sha256,
      repositoryRoot: AbsoluteDirectoryPathSchema.parse(repository),
      expectedManifestSha256: candidate.manifestSha256,
      createManifestSha256: null,
      expectedGitIdentity: gitIdentity,
      authorName: GitIdentityValueSchema.parse("Order Test"),
      authorEmail: GitIdentityValueSchema.parse("order@example.invalid"),
    });
    const visible = coordinatorListWorkItems(owner.current).map((item) => item.id);
    console.log(JSON.stringify({ createdId: created.id, hidden, visible }));
    await stopCoordinatorScheduler(owner.current);
  } finally {
    database.close();
  }
};

const SettingsHttpSwapOutputSchema = z.object({
  mutationStatus: z.number(),
  readinessProof: z.object({
    browser: z.number(),
    bearer: z.number(),
    sameReadiness: z.boolean(),
    unauthenticated: z.number(),
    wrongBearer: z.number(),
    otherSettings: z.number(),
    wrongMethod: z.number(),
    unchanged: z.boolean(),
  }),
  runtimeReplaced: z.boolean(),
  after: z.object({ config: z.object({ repositoryRoots: z.array(z.string()) }) }),
});
export type SettingsHttpSwapOutput = z.infer<typeof SettingsHttpSwapOutputSchema>;

/** Browser cookie and CLI Bearer read the same readiness; only the real HTTP
 * mutation swaps the runtime. All Response objects remain inside this child. */
const settingsHttpSwap = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const binary = requireArg(args, 2);
  writeOrderConfig(state, buildOrderConfig([], []));
  const database = openOrderDatabase(state);
  const initial = runtimeFor(
    database,
    state,
    { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: binary },
    readOrderConfig(state),
    null,
  );
  initial.schedulerStopped = true;
  const owner = createCoordinatorRuntimeOwner(initial);
  const daemonToken = loadOrCreateDaemonToken(state);
  const port = await freeLoopbackPort();
  const bind = resolveDaemonBind(`127.0.0.1:${port}`);
  const http = startDaemonServer(owner, daemonToken, bind);
  const origin = bind.origin;
  try {
    const minted = await fetch(`${origin}/api/auth/connect-token`, {
      method: "POST",
      headers: { authorization: `Bearer ${daemonToken}`, "content-type": "application/json" },
      body: "{}",
    });
    const connected = await fetch(`${origin}/connect?token=${tokenBody(await jsonBody(minted)).token}`, {
      redirect: "manual",
    });
    const cookie = connected.headers.get("set-cookie");
    if (cookie === null) throw new TypeError("connect did not set a session cookie");
    const before = digestBody(await jsonBody(await fetch(`${origin}/api/settings/config`, { headers: { cookie } })));
    const candidate = await inspectRepositoryCandidate(repository);
    const readinessPath = `${origin}/api/settings/readiness`;
    const browserReadiness = await fetch(readinessPath, { headers: { cookie } });
    const bearerReadiness = await fetch(readinessPath, {
      headers: { authorization: `Bearer ${daemonToken}` },
    });
    const sameReadiness =
      JSON.stringify(await jsonBody(browserReadiness)) ===
      JSON.stringify(await jsonBody(bearerReadiness));
    const unauthenticated = await fetch(readinessPath);
    const wrongBearer = await fetch(readinessPath, {
      headers: { authorization: "Bearer invalid" },
    });
    const otherSettings = await fetch(`${origin}/api/settings/config`, {
      headers: { authorization: `Bearer ${daemonToken}` },
    });
    const wrongMethod = await fetch(readinessPath, {
      method: "POST",
      headers: { authorization: `Bearer ${daemonToken}` },
    });
    const unchanged = digestBody(
      await jsonBody(await fetch(`${origin}/api/settings/config`, { headers: { cookie } })),
    );
    const readinessProof = {
      browser: browserReadiness.status,
      bearer: bearerReadiness.status,
      sameReadiness,
      unauthenticated: unauthenticated.status,
      wrongBearer: wrongBearer.status,
      otherSettings: otherSettings.status,
      wrongMethod: wrongMethod.status,
      unchanged: unchanged.sha256 === before.sha256 && owner.current === initial,
    };
    const mutation = await fetch(`${origin}/api/settings/repositories/connect`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({
        expectedConfigSha256: before.sha256,
        repositoryRoot: repository,
        expectedManifestSha256: candidate.manifestSha256,
        createManifestSha256: null,
        expectedGitIdentity: candidate.gitIdentity,
        authorName: "Order Test",
        authorEmail: "order@example.invalid",
      }),
    });
    const mutationBody = await jsonBody(mutation);
    const after = await jsonBody(
      await fetch(`${origin}/api/settings/config`, { headers: { cookie } }),
    );
    console.log(
      JSON.stringify({
        mutationStatus: mutation.status,
        readinessProof,
        mutationBody,
        runtimeReplaced: owner.current !== initial,
        after,
      }),
    );
  } finally {
    http.server.stop(true);
    await stopCoordinatorScheduler(owner.current);
    database.close();
  }
};

const ArtifactSummarySchema = z.object({
  id: z.string(),
  path: z.string(),
  role: z.string(),
});
const MigrationOutputSchema = z.object({
  migrated: z.object({ status: z.string(), workItemsRoot: z.string(), manifestSha256: z.string() }),
  createdId: z.string(),
  afterSourcePath: z.string(),
  sourceBytesEqual: z.boolean(),
  planBytesEqual: z.boolean(),
  oldRootExists: z.boolean(),
  targetRootExists: z.boolean(),
  diagnostics: z.array(z.unknown()),
  historical: z.object({ id: z.string(), path: z.string() }),
  allArtifacts: z.array(ArtifactSummarySchema),
  currentLifecycle: z.array(ArtifactSummarySchema),
  beforeManifestBytes: z.string(),
  afterManifestBytes: z.string(),
  afterManifestRoot: z.string(),
});
export type MigrationOutput = z.infer<typeof MigrationOutputSchema>;

/** A WorkItem document root migration preserves exact bytes and history. */
const documentRootMigration = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const targetRoot = requireArg(args, 2);
  const database = openOrderDatabase(state);
  try {
    const repositoryRoot = AbsoluteDirectoryPathSchema.parse(repository);
    const runtime = runtimeFor(
      database,
      state,
      process.env,
      buildOrderConfig(
        [repositoryRoot],
        [{ projectId: "document-root", repositoryRoot, referenceRoots: [] }],
      ),
      null,
    );
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const created = await createWorkItem(runtime, {
      projectId: "document-root",
      schemaId: "change-v1",
      title: "Migrate document root",
      concernIds: ["shell"],
    });
    const oldRoot = "docs/order/work-items";
    const planPath = workItemDocumentPath(oldRoot, created.id, "PLAN");
    mkdirSync(dirname(join(repository, planPath)), { recursive: true });
    const planBytes = "# migration plan\nexact bytes\n";
    writeFileSync(join(repository, planPath), planBytes);
    const historical = await currentFileArtifact(runtime, created, planPath, "PLAN", "P7");
    const baseline = await resolveHeadCommit(repository);
    const run = insertRun(runtime, {
      id: newRunId(),
      workItemId: created.id,
      executionTaskId: null,
      stage: "PLAN",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "COMPLETED",
      attempt: 1,
      baselineCommit: baseline,
      contextHash: sha256Text("c".repeat(64)),
      providerSessionId: null,
      terminalClassification: null,
      startedAt: "2026-11-13T08:00:00.000Z",
      endedAt: "2026-11-13T08:00:00.000Z",
    });
    appendRunEvent(runtime, run.id, {
      tag: "STAGE_COMPLETED",
      completion: { stage: "PLAN", outcome: "ACCEPTED" },
      artifactRefIds: [historical.id],
    });
    appendRunEvent(runtime, run.id, {
      tag: "CONFORMANCE_PASSED",
      stage: "PLAN",
      outputArtifactRefIds: [historical.id],
      contextHash: run.contextHash,
      evidence: [],
    });
    const beforeManifest = await readValidatedProjectManifestSnapshot(repository);
    const beforeManifestBytes = readFileSync(join(repository, "pontivus-order.toml"), "utf8");
    const beforeSource = await getWorkItemSource(runtime, created.id);
    const beforeSourceBytes = readFileSync(join(repository, beforeSource.path), "utf8");
    const migrated = await migrateWorkItemDocumentRoot(owner, {
      repositoryRoot: AbsoluteDirectoryPathSchema.parse(repository),
      expectedManifestSha256: beforeManifest.sha256,
      targetWorkItemsRoot: RepositoryPathSchema.parse(targetRoot),
    });
    const after = getWorkItem(runtime, created.id);
    const afterSource = await getWorkItemSource(runtime, created.id);
    const afterSourceBytes = readFileSync(join(repository, afterSource.path), "utf8");
    const afterPlanPath = workItemDocumentPath(targetRoot, created.id, "PLAN");
    const afterPlanBytes = readFileSync(join(repository, afterPlanPath), "utf8");
    const diagnostics = (await getWorkItemSourceDiagnostics(runtime)).filter(
      (diagnostic) => diagnostic.workItemId === created.id,
    );
    const currentLifecycle = await listCurrentLifecycleArtifacts(runtime, created.id);
    const allArtifacts = listArtifacts(runtime, created.id);
    const afterManifest = await readValidatedProjectManifestSnapshot(repository);
    const afterManifestBytes = readFileSync(join(repository, "pontivus-order.toml"), "utf8");
    console.log(
      JSON.stringify({
        migrated,
        createdId: created.id,
        afterSourcePath: after.sourcePath,
        sourceBytesEqual: beforeSourceBytes === afterSourceBytes,
        planBytesEqual: planBytes === afterPlanBytes,
        oldRootExists: existsSync(join(repository, oldRoot)),
        targetRootExists: existsSync(join(repository, targetRoot)),
        diagnostics,
        historical: { id: historical.id, path: historical.repositoryPath },
        allArtifacts: allArtifacts.map((artifact) => ({
          id: artifact.id,
          path: artifact.repositoryPath,
          role: artifact.role,
        })),
        currentLifecycle: currentLifecycle.map((artifact) => ({
          id: artifact.id,
          path: artifact.repositoryPath,
          role: artifact.role,
        })),
        beforeManifestBytes,
        afterManifestBytes,
        afterManifestRoot: afterManifest.manifest.workItems.root,
      }),
    );
  } finally {
    database.close();
  }
};

const RollbackOutputSchema = z.object({
  failure: z.string().nullable(),
  manifestRestored: z.boolean(),
  oldRootExists: z.boolean(),
  targetExists: z.boolean(),
  mutationActive: z.boolean(),
  storedPath: z.string(),
  beforeSourcePath: z.string(),
});
export type RollbackOutput = z.infer<typeof RollbackOutputSchema>;

/** Failed migration activation restores exact repository bytes. */
const documentRootRollback = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const targetRoot = requireArg(args, 2);
  const database = openOrderDatabase(state);
  try {
    const repositoryRoot = AbsoluteDirectoryPathSchema.parse(repository);
    const runtime = runtimeFor(
      database,
      state,
      process.env,
      buildOrderConfig(
        [repositoryRoot],
        [{ projectId: "document-root-rollback", repositoryRoot, referenceRoots: [] }],
      ),
      null,
    );
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const created = await createWorkItem(runtime, {
      projectId: "document-root-rollback",
      schemaId: "change-v1",
      title: "Rollback migration",
      concernIds: ["shell"],
    });
    const beforeManifest = await readValidatedProjectManifestSnapshot(repository);
    const manifestPath = join(repository, "pontivus-order.toml");
    const beforeManifestBytes = readFileSync(manifestPath, "utf8");
    const beforeSource = getWorkItem(runtime, created.id);
    database
      .query("UPDATE workItemSources SET sourcePath='docs/order/work-items/wrong/work-request.md' WHERE workItemId=?1")
      .run(created.id);
    let failure: string | null = null;
    try {
      await migrateWorkItemDocumentRoot(owner, {
        repositoryRoot: AbsoluteDirectoryPathSchema.parse(repository),
        expectedManifestSha256: beforeManifest.sha256,
        targetWorkItemsRoot: RepositoryPathSchema.parse(targetRoot),
      });
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
    const stored = database
      .query("SELECT sourcePath FROM workItemSources WHERE workItemId=?1")
      .get(created.id) as { sourcePath: string };
    console.log(
      JSON.stringify({
        failure,
        manifestRestored: readFileSync(manifestPath, "utf8") === beforeManifestBytes,
        oldRootExists: existsSync(join(repository, "docs/order/work-items")),
        targetExists: existsSync(join(repository, targetRoot)),
        mutationActive: owner.settingsMutationActive,
        storedPath: stored.sourcePath,
        beforeSourcePath: beforeSource.sourcePath,
      }),
    );
  } finally {
    database.close();
  }
};

const DaemonHttpOutputSchema = z.object({
  healthStatus: z.number(),
  healthBody: z.unknown(),
  unauth: z.number(),
  connectStatus: z.number(),
  location: z.string().nullable(),
  cache: z.string().nullable(),
  referrer: z.string().nullable(),
  cookie: z.string().nullable(),
  reused: z.number(),
  listed: z.number(),
  malformedStatus: z.number(),
  malformedBody: z.unknown(),
  absentStatus: z.number(),
  absentBody: z.unknown(),
  invalidAuthorityReconcileStatus: z.number(),
  invalidAuthorityReconcileBody: z.unknown(),
  absentAuthorityReconcileStatus: z.number(),
  absentAuthorityReconcileBody: z.unknown(),
  missingOrigin: z.number(),
  wrongOrigin: z.number(),
  tickStatus: z.number(),
  tickBody: z.unknown(),
  cliTickStatus: z.number(),
  cliTickBody: z.unknown(),
  expired: z.number(),
  cors: z.string().nullable(),
});
export type DaemonHttpOutput = z.infer<typeof DaemonHttpOutputSchema>;

/** Public-health-only, one-time connect, cookie auth, Origin and no CORS. */
const daemonHttp = async (args: readonly string[]): Promise<void> => {
  const state = requireArg(args, 0);
  const database = openOrderDatabase(state);
  const daemonToken = loadOrCreateDaemonToken(state);
  const runtime = runtimeFor(
    database,
    state,
    process.env,
    buildOrderConfig(
      [AbsoluteDirectoryPathSchema.parse(state)],
      [{ projectId: "fixture", repositoryRoot: AbsoluteDirectoryPathSchema.parse(state), referenceRoots: [] }],
    ),
  );
  const port = await freeLoopbackPort();
  const bind = resolveDaemonBind(`127.0.0.1:${port}`);
  const owner = createCoordinatorRuntimeOwner(runtime);
  const http = startDaemonServer(owner, daemonToken, bind);
  const origin = bind.origin;
  try {
    const health = await fetch(`${origin}/api/health`);
    const unauth = await fetch(`${origin}/api/work-items`);
    const minted = await fetch(`${origin}/api/auth/connect-token`, {
      method: "POST",
      headers: { authorization: `Bearer ${daemonToken}`, "content-type": "application/json" },
      body: "{}",
    });
    const tokenBodyValue = tokenBody(await jsonBody(minted));
    const connect = await fetch(`${origin}/connect?token=${tokenBodyValue.token}`, {
      redirect: "manual",
    });
    const cookie = connect.headers.get("set-cookie");
    if (cookie === null) throw new TypeError("connect did not set a session cookie");
    const reused = await fetch(`${origin}/connect?token=${tokenBodyValue.token}`, {
      redirect: "manual",
    });
    const listed = await fetch(`${origin}/api/work-items`, { headers: { cookie } });
    const malformed = await fetch(`${origin}/api/work-items`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: "{",
    });
    const malformedBody = await jsonBody(malformed);
    const absent = await fetch(
      `${origin}/api/work-items/work_00000000-0000-4000-8000-000000000000`,
      { headers: { cookie } },
    );
    const absentBody = await jsonBody(absent);
    const invalidAuthorityReconcile = await fetch(
      `${origin}/api/work-items/work_00000000-0000-4000-8000-000000000000/reconcile-authority`,
      {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify({ expectedOwner: "EXECUTION" }),
      },
    );
    const invalidAuthorityReconcileBody = await jsonBody(invalidAuthorityReconcile);
    const absentAuthorityReconcile = await fetch(
      `${origin}/api/work-items/work_00000000-0000-4000-8000-000000000000/reconcile-authority`,
      {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify({ expectedOwner: "PLAN" }),
      },
    );
    const absentAuthorityReconcileBody = await jsonBody(absentAuthorityReconcile);
    const missingOrigin = await fetch(`${origin}/api/tick`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: "{}",
    });
    const wrongOrigin = await fetch(`${origin}/api/tick`, {
      method: "POST",
      headers: { cookie, origin: "http://127.0.0.1:1", "content-type": "application/json" },
      body: "{}",
    });
    const tick = await fetch(`${origin}/api/tick`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: "{}",
    });
    const cliTick = await fetch(`${origin}/api/tick`, {
      method: "POST",
      headers: { authorization: `Bearer ${daemonToken}`, "content-type": "application/json" },
      body: "{}",
    });
    const expiring = await fetch(`${origin}/api/auth/connect-token`, {
      method: "POST",
      headers: { authorization: `Bearer ${daemonToken}`, "content-type": "application/json" },
      body: "{}",
    });
    const expiringToken = tokenBody(await jsonBody(expiring)).token;
    http.sessions.connectTokens.set(expiringToken, Date.now() - 1);
    const expired = await fetch(`${origin}/connect?token=${expiringToken}`, {
      redirect: "manual",
    });
    console.log(
      JSON.stringify({
        healthStatus: health.status,
        healthBody: await jsonBody(health),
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
        tickBody: await jsonBody(tick),
        cliTickStatus: cliTick.status,
        cliTickBody: await jsonBody(cliTick),
        expired: expired.status,
        cors: tick.headers.get("access-control-allow-origin"),
      }),
    );
  } finally {
    http.server.stop(true);
    database.close();
  }
};

const SourceBodyOutputSchema = z.object({
  exactEnvelope: z.string(),
  currentBody: z.string(),
  saved: TagSchema,
  savedBytes: z.string(),
  invalid: z.string().nullable(),
  unchangedAfterInvalid: z.boolean(),
  external: TagSchema,
  stale: z.object({ tag: z.string(), currentSha256: z.string() }),
  finalBytes: z.string(),
});
export type SourceBodyOutput = z.infer<typeof SourceBodyOutputSchema>;

/** Only WorkItem body Markdown is saved; exact metadata and concurrency hold. */
const sourceBodySave = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(
      database,
      state,
      process.env,
      buildOrderConfig(
        [AbsoluteDirectoryPathSchema.parse(repository)],
        [{ projectId: "fixture", repositoryRoot: AbsoluteDirectoryPathSchema.parse(repository), referenceRoots: [] }],
      ),
    );
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "body-only source",
      concernIds: ["shell"],
    });
    const initial = readWorkItemSource(runtime.config.repositoryRoots[0] ?? "", created.sourcePath);
    const exactEnvelope = `---\n${JSON.stringify(initial.metadata)}\n---\n`;
    const externallyFormatted = exactEnvelope + initial.bodyMarkdown;
    const reformatted = replaceWorkItemSourceFile(
      runtime.config.repositoryRoots[0] ?? "",
      initial.path,
      initial.sha256,
      externallyFormatted,
    );
    if (reformatted.tag !== "UPDATED") throw new TypeError("fixture metadata reformat failed");
    // The raw envelope rewrite changes on-disk bytes without publishing them
    // to the WorkItem projection. Settle that source before a body-only Save.
    const reconciled = await reconcileWorkItemSources(runtime, [runtime.config.repositoryRoots[0] ?? ""]);
    if (!reconciled.updated.includes(created.id)) throw new TypeError("fixture reformatted source did not reconcile");
    const current = readWorkItemSource(runtime.config.repositoryRoots[0] ?? "", initial.path);
    const proposedBody = current.bodyMarkdown.replace(
      "## Current context\n",
      "## Current context\nBody-only edit remains human Markdown.\n",
    );
    const saved = await saveSourceBody(runtime, created.id, {
      expectedSha256: current.sha256,
      bodyMarkdown: proposedBody,
    });
    const savedBytes = readFileSync(
      join(runtime.config.repositoryRoots[0] ?? "", current.path),
      "utf8",
    );
    let invalid: string | null = null;
    try {
      await saveSourceBody(runtime, created.id, {
        expectedSha256: saved.tag === "UPDATED" ? saved.sha256 : current.sha256,
        bodyMarkdown: proposedBody.replace("## Evidence/references", "## Removed evidence"),
      });
    } catch (error) {
      invalid = error instanceof Error ? error.message : String(error);
    }
    const afterInvalid = readFileSync(
      join(runtime.config.repositoryRoots[0] ?? "", current.path),
      "utf8",
    );
    const beforeExternal = readWorkItemSource(runtime.config.repositoryRoots[0] ?? "", current.path);
    const externalBytes = beforeExternal.markdown.replace(
      "# body-only source",
      "# externally changed body-only source",
    );
    const external = replaceWorkItemSourceFile(
      runtime.config.repositoryRoots[0] ?? "",
      current.path,
      beforeExternal.sha256,
      externalBytes,
    );
    if (external.tag !== "UPDATED") throw new TypeError("fixture external update failed");
    const stale = await saveSourceBody(runtime, created.id, {
      expectedSha256: beforeExternal.sha256,
      bodyMarkdown: proposedBody,
    });
    const finalBytes = readFileSync(
      join(runtime.config.repositoryRoots[0] ?? "", current.path),
      "utf8",
    );
    console.log(
      JSON.stringify({
        exactEnvelope,
        currentBody: current.bodyMarkdown,
        saved,
        savedBytes,
        invalid,
        unchangedAfterInvalid: afterInvalid === savedBytes,
        external,
        stale,
        finalBytes,
      }),
    );
  } finally {
    database.close();
  }
};

type ScenarioName =
  | "empty-v4"
  | "drift-config"
  | "drift-reconnect"
  | "account-removal"
  | "settings-reconnect"
  | "settings-http-swap"
  | "document-root-migration"
  | "document-root-rollback"
  | "daemon-http"
  | "source-body-save";

const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "empty-v4":
      return emptyV4(args);
    case "drift-config":
      return driftConfig(args);
    case "drift-reconnect":
      return driftReconnect(args);
    case "account-removal":
      return accountRemoval(args);
    case "settings-reconnect":
      return settingsReconnect(args);
    case "settings-http-swap":
      return settingsHttpSwap(args);
    case "document-root-migration":
      return documentRootMigration(args);
    case "document-root-rollback":
      return documentRootRollback(args);
    case "daemon-http":
      return daemonHttp(args);
    case "source-body-save":
      return sourceBodySave(args);
    default:
      throw new TypeError(`unknown daemon scenario: ${String(name)}`);
  }
};

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
