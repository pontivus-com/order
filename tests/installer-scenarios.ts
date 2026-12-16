import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";

import { convertHistoricalConfigForAdoption, readOrderConfigForUpgrade } from "../src/installer/legacy-conversion.ts";
import { Sha256Schema } from "../src/core/contracts.ts";
import { readAgentInstructionsState } from "../src/shell/agent-instructions-config.ts";
import { readOrderConfig } from "../src/shell/config.ts";
import type { InstallerConfigPublication } from "../src/shell/config.ts";
import type { ServiceContainmentEffects } from "../src/shell/process.ts";
import { statePaths } from "../src/shell/runtime.ts";

type ScenarioArgs = readonly string[];

const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};

const parseJson = <S extends z.ZodType>(schema: S, raw: string): z.infer<S> => {
  const value: unknown = JSON.parse(raw);
  return schema.parse(value);
};

const recordSchema = z.record(z.string(), z.string());
const answersSchema = z.strictObject({
  home: z.string(),
  stateRoot: z.string(),
  binary: z.string(),
  established: z.boolean(),
  answers: recordSchema,
});
const cancelAnswersSchema = answersSchema.extend({ project: z.string() });

const failRenameSchema = z.enum([
  "app-backup", "launcher-backup", "app-activation", "launcher-activation",
  "unit-publication", "unit-restoration", "marker-publication", "predecessor-app",
  "predecessor-state", "predecessor-db", "predecessor-wal", "predecessor-shm",
]);
const manifestFaultSchema = z.enum([
  "open", "partial-write", "file-sync", "observation", "close", "validation-scan",
  "replacement", "mode-drift", "root-drift", "unlink", "unlink-replacement",
]);
const databaseFaultSchema = z.enum([
  "archive", "copy", "partial-copy", "restore", "copy-and-restore", "unlink",
  "archive-drift", "archive-symlink", "candidate-drift", "copy-replaced",
  "candidate-drift-after-health", "pre-start-replaced", "pre-start-content-drift",
  "pre-start-disappearance", "marker-sidecar-replaced", "sidecar-alias",
]);
const configFaultSchema = z.enum([
  "snapshot-sync", "publication", "publication-sync", "restore", "restore-sync",
  "retire", "snapshot-file-sync", "snapshot-changed", "publication-write",
  "publication-file-sync", "publication-target-drift", "publication-temp-replaced",
  "publication-readback-drift", "restore-write", "restore-file-sync",
]);

// The parent test builds this fixture from real temp directories, fake provider
// binaries and predecessor deployments. Validate the serialized boundary before
// the child consumes it; no cross-process value is trusted as a typed object.
const fixtureSchema = z.strictObject({
  home: z.string(),
  stateRoot: z.string(),
  project: z.string(),
  binary: z.string(),
  readiness: z.unknown(),
  establishedHistory: z.string().optional(),
  historyAnswers: z.array(z.string()).optional(),
  cancelHistory: z.boolean().optional(),
  setupAnswers: recordSchema.optional(),
  providerRecordPath: z.string().optional(),
  driftBeforeProvider: z.string().optional(),
  driftAtModelSelection: z.string().optional(),
  failMarker: z.boolean().optional(),
  failRename: failRenameSchema.optional(),
  interruptAtReadiness: z.boolean().optional(),
  interruptAt: z.enum(["app-activation", "service-start", "health"]).optional(),
  failMarkerWrite: z.boolean().optional(),
  manifestDrift: z.enum(["bytes", "identity", "symlink"]).optional(),
  manifestFault: manifestFaultSchema.optional(),
  failRestart: z.boolean().optional(),
  failService: z.enum(["daemon-reload", "enable"]).optional(),
  priorEnablement: z.enum(["enabled", "disabled"]).optional(),
  unitDrift: z.enum(["before-publication", "bytes", "identity", "symlink"]).optional(),
  deploymentDrift: z.enum(["application", "launcher", "application-backup", "launcher-backup"]).optional(),
  readinessDrift: z.enum(["application", "launcher", "unit", "config"]).optional(),
  markerDrift: z.enum(["launcher", "unit", "config"]).optional(),
  markerTemporaryDrift: z.enum(["identity", "bytes", "symlink"]).optional(),
  failRestoreService: z.enum(["disable", "daemon-reload", "enable"]).optional(),
  failPredecessorRetirement: z.boolean().optional(),
  failStaging: z.boolean().optional(),
  stopMode: z.enum(["stuck", "unknown", "failed-inactive"]).optional(),
  custodyFault: z.enum(["foreign-unit", "undrained-group", "unmarked-state"]).optional(),
  readinessStatus: z.number().int().optional(),
  readinessError: z.enum(["timeout", "redirect"]).optional(),
  failFinalization: z.boolean().optional(),
  failCleanup: z.enum(["config", "application", "launcher", "unit"]).optional(),
  readinessToken: z.enum(["missing", "invalid"]).optional(),
  bind: z.string().optional(),
  legacyDatabaseVersion: z.union([
    z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6),
  ]).optional(),
  v3MigrationCorrupt: z.boolean().optional(),
  repositoryNativeV2: z.strictObject({ root: z.string(), activeExecution: z.boolean() }).optional(),
  legacyRootInWal: z.boolean().optional(),
  loseDatabaseArchive: z.boolean().optional(),
  databaseFault: databaseFaultSchema.optional(),
  gracefulCandidateStop: z.boolean().optional(),
  databaseFaultSuffix: z.enum(["", "-wal", "-shm"]).optional(),
  databaseSidecars: z.boolean().optional(),
  versionInWal: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  absentOriginalSidecar: z.enum(["-wal", "-shm"]).optional(),
  candidateSidecars: z.boolean().optional(),
  driftConfig: z.boolean().optional(),
  configFault: configFaultSchema.optional(),
  configOwnerMismatch: z.boolean().optional(),
});
type Fixture = z.infer<typeof fixtureSchema>;

type Row = Readonly<Record<string, unknown>>;
const asRow = (value: unknown): Row => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("fixture query did not return an object row");
  }
  return Object.fromEntries(Object.entries(value));
};
const textOf = (row: Row, key: string): string => {
  const value = row[key];
  if (typeof value !== "string") throw new TypeError(`fixture column ${key} must be text`);
  return value;
};
const integerOf = (row: Row, key: string): number => {
  const value = row[key];
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new TypeError(`fixture column ${key} must be an integer`);
  }
  return value;
};
const readJsonRow = (path: string): Row => {
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  return asRow(value);
};
type TransactionEvent = { command: string[]; marker: boolean; auth?: boolean };
type RestartObservation = { deployment: string; databaseMatchesOriginal: boolean; configMatchesOriginal: boolean };
type CustodyObservation = { deployment: string; state: unknown; root: unknown; released: boolean };
type MigrationObservation = Row | null;
type SpawnOptionsArg = Bun.SpawnOptions.SpawnSyncOptions<"ignore", "pipe", "pipe">;
type ObjectSpawnArg = SpawnOptionsArg & { cmd: string[]; onExit?: never };
type HostResult = { stdout: Buffer; stderr: Buffer; exitCode: number; success: boolean };

const environmentFor = (home: string, stateRoot: string, binary: string): NodeJS.ProcessEnv => ({
  ...process.env,
  HOME: home,
  PONTIVUS_ORDER_STATE_ROOT: stateRoot,
  PONTIVUS_ORDER_OPENCODE_BIN: binary,
});

const guidedSetup = async (args: ScenarioArgs): Promise<void> => {
  const input = parseJson(answersSchema, requireArg(args, 0));
  const setup = await import("../src/shell/setup.ts");
  const cfg = await import("../src/shell/config.ts");
  const stdout: string[] = [];
  const prompts: string[] = [];
  // The installer is the only caller of the stopped-only converter. Historical
  // bytes are admitted exclusively there; the current guided setup receives
  // the converted roots/evidence, never an old-format config to parse itself.
  const publication = {
    snapshot: cfg.captureInstallerConfigSnapshot(input.stateRoot),
    onPublished: () => {},
  };
  // Decode any historical bytes only through the stopped installer converter.
  // Unavailable roots stay evidence: they are never resolved on disk by the
  // ordinary current setup path, preserving "retains unavailable choices".
  const configPath = statePaths(input.stateRoot).config;
  let legacyAdmission: Parameters<typeof setup.runInstallerGuidedSetup>[9] = null;
  if (existsSync(configPath)) {
    const admittedBytes = new Uint8Array(readFileSync(configPath));
    const rawValue: unknown = JSON.parse(new TextDecoder().decode(admittedBytes));
    const isHistorical =
      typeof rawValue === "object" && rawValue !== null &&
      "version" in rawValue && rawValue.version !== 5;
    if (isHistorical) {
      const historical = readOrderConfigForUpgrade(input.stateRoot, admittedBytes);
      // Current saved-or-shipped v3 instructions are the admissible base; no
      // historical instruction grammar is fabricated here.
      const currentInstructions = readAgentInstructionsState(input.stateRoot);
      legacyAdmission = {
        roots: historical.repositoryRoots,
        instructions: {
          configuration: currentInstructions.configuration,
          expectedSha256: currentInstructions.sha256,
        },
      };
    }
  }
  const result = await setup.runInstallerGuidedSetup(
    environmentFor(input.home, input.stateRoot, input.binary),
    (value: string) => stdout.push(value),
    async (prompt: string) => {
      prompts.push(prompt);
      const answer = input.answers[prompt];
      if (answer === undefined) throw new Error("unexpected prompt: " + prompt);
      return answer;
    },
    input.established,
    publication,
    () => {},
    () => {},
    undefined,
    () => {},
    legacyAdmission,
  );
  console.log(JSON.stringify({
    code: result,
    config: cfg.readOrderConfigIfPresent(input.stateRoot),
    stdout: stdout.join(""),
    prompts,
  }));
};

const guidedSetupCancel = async (args: ScenarioArgs): Promise<void> => {
  const input = parseJson(cancelAnswersSchema, requireArg(args, 0));
  const setup = await import("../src/shell/setup.ts");
  const cfg = await import("../src/shell/config.ts");
  const result = await setup.runInstallerGuidedSetup(
    environmentFor(input.home, input.stateRoot, input.binary),
    () => {},
    async (prompt: string) => {
      if (prompt === "Target repository root: ") return input.project;
      if (prompt === "Add another target repository root (blank to continue): " ||
          prompt === "STAGE reference root (blank for none): ") return "";
      throw new Error("unexpected prompt: " + prompt);
    },
    false,
    { snapshot: cfg.captureInstallerConfigSnapshot(input.stateRoot), onPublished: () => {} },
    () => {},
  );
  console.log(JSON.stringify({
    code: result,
    config: cfg.readOrderConfigIfPresent(input.stateRoot),
  }));
};

const archiveMissing = async (args: ScenarioArgs): Promise<void> => {
  const stateRoot = requireArg(args, 0);
  const fs = await import("node:fs");
  const { Database } = await import("bun:sqlite");
  const r = await import("../src/shell/runtime.ts");
  const s = await import("../src/shell/sqlite.ts");
  const idb = await import("../src/shell/installer-database.ts");
  const path = r.statePaths(stateRoot).database;
  const legacy = new Database(path, { create: true, strict: true });
  legacy.exec("PRAGMA user_version = 1;");
  legacy.close();
  const archive = idb.prepareOrderDatabaseForInstall(stateRoot);
  if (archive === null) throw new Error("expected legacy archive");
  const candidate = s.openOrderDatabase(stateRoot);
  candidate.close();
  const observed = fs.readFileSync(path);
  fs.renameSync(archive.archiveDatabase, archive.archiveDatabase + ".retained");
  let blocked = false;
  try { idb.restoreOrderDatabaseAfterFailedInstall(archive); } catch { blocked = true; }
  console.log(JSON.stringify({
    blocked,
    candidatePreserved: fs.readFileSync(path).equals(observed),
    originalPreserved: fs.existsSync(archive.archiveDatabase + ".retained"),
  }));
};

const configCustody = async (args: ScenarioArgs): Promise<void> => {
  const stateRoot = requireArg(args, 0);
  const fs = await import("node:fs");
  const cfg = await import("../src/shell/config.ts");
  const target = stateRoot + "/config.json";
  const config = { version: 5 as const, repositoryRoots: [] as string[], projectReferences: [] as [] };
  const absent = cfg.captureInstallerConfigSnapshot(stateRoot);
  let published: Parameters<InstallerConfigPublication["onPublished"]>[0] | null = null;
  cfg.writeOrderConfig(stateRoot, config, { snapshot: absent, onPublished: (value) => { published = value; } });
  cfg.restoreInstallerConfig(absent, published);
  const absentRestored = !fs.existsSync(target);
  const raw = "  " + JSON.stringify(config) + "\n";
  fs.writeFileSync(target, raw, { mode: 0o600 });
  const original = cfg.captureInstallerConfigSnapshot(stateRoot);
  published = null;
  cfg.writeOrderConfig(stateRoot, config, { snapshot: original, onPublished: (value) => { published = value; } });
  cfg.restoreInstallerConfig(original, published);
  const exact = fs.readFileSync(target, "utf8") === raw;
  if (original.recoveryPath === null) throw new Error("expected original config recovery path");
  const released = !fs.existsSync(original.recoveryPath);
  const drift = cfg.captureInstallerConfigSnapshot(stateRoot);
  published = null;
  cfg.writeOrderConfig(stateRoot, config, { snapshot: drift, onPublished: (value) => { published = value; } });
  fs.appendFileSync(target, " ");
  let blocked = false;
  try { cfg.restoreInstallerConfig(drift, published); } catch { blocked = true; }
  if (drift.recoveryPath === null) throw new Error("expected config recovery path");
  const retained = fs.readFileSync(drift.recoveryPath, "utf8") === raw;
  fs.unlinkSync(target);
  fs.symlinkSync(stateRoot + "/missing", target);
  let symlinkBlocked = false;
  try { cfg.captureInstallerConfigSnapshot(stateRoot); } catch { symlinkBlocked = true; }
  console.log(JSON.stringify({ absentRestored, exact, released, blocked, retained, symlinkBlocked }));
};

// Converter-only boundary: a raw strict-v3 config is admitted solely by the
// stopped installer converter. The current strict shell reader must refuse the
// very same bytes. Owns shell.test.ts's former "reads v3 only through the
// upgrade boundary" case after LEG-I02, preserving its negative proposition.
const legacyConfigUpgradeBoundary = async (args: ScenarioArgs): Promise<void> => {
  const stateRoot = requireArg(args, 0);
  const repository = requireArg(args, 1);
  const path = statePaths(stateRoot).config;
  const historical = {
    version: 3 as const,
    model: { providerID: "opencode", id: "glm-5.3-flash-free" },
    repositoryRoots: [repository],
    referenceRoots: [] as string[],
  };
  writeFileSync(path, JSON.stringify(historical) + "\n", { mode: 0o600 });
  chmodSync(path, 0o600);
  const upgraded = readOrderConfigForUpgrade(stateRoot);
  let productiveRefused = false;
  try {
    readOrderConfig(stateRoot);
  } catch {
    productiveRefused = true;
  }
  console.log(JSON.stringify({ upgraded, productiveRefused }));
};

const legacyConfigV4Incomplete = async (args: ScenarioArgs): Promise<void> => {
  const stateRoot = requireArg(args, 0);
  const repository = requireArg(args, 1);
  const cfg = await import("../src/shell/config.ts");
  const path = statePaths(stateRoot).config;
  writeFileSync(path, JSON.stringify({ version: 4, model: null, repositoryRoots: [], referenceRoots: [] }) + "\n", {
    mode: 0o600,
  });
  const originalBytes = readFileSync(path);
  const historical = readOrderConfigForUpgrade(stateRoot);
  let productiveRefused = false;
  try { readOrderConfig(stateRoot); } catch { productiveRefused = true; }
  const adoption = convertHistoricalConfigForAdoption(historical);
  const snapshot = cfg.captureInstallerConfigSnapshot(stateRoot);
  cfg.writeOrderConfig(stateRoot, adoption.config, { snapshot, onPublished: () => {} });
  const historicalPreserved = snapshot.recoveryPath !== null &&
    readFileSync(snapshot.recoveryPath).equals(originalBytes);
  const current = cfg.readOrderConfigState(stateRoot);
  const stale = cfg.writeOrderConfigExpected(
    stateRoot,
    Sha256Schema.parse("sha256:" + "0".repeat(64)),
    adoption.config,
  );
  const unchangedAfterStale = cfg.readOrderConfigState(stateRoot).sha256 === current.sha256;
  const replacement = cfg.buildOrderConfig([repository], []);
  const updated = cfg.writeOrderConfigExpected(stateRoot, current.sha256, replacement);
  console.log(JSON.stringify({
    historical,
    productiveRefused,
    adopted: adoption.config,
    historicalPreserved,
    stale: stale.tag === "STALE",
    unchangedAfterStale,
    updated: updated.tag === "UPDATED",
    replacement: cfg.readOrderConfig(stateRoot),
  }));
};

// A real Bun child: commit data while SQLite is open, prove live WAL/SHM
// sidecars, then die by SIGKILL so no graceful close or checkpoint occurs.
const walFixture = async (args: ScenarioArgs): Promise<void> => {
  const databasePath = requireArg(args, 0);
  const statement = requireArg(args, 1);
  const expectedValue = requireArg(args, 2);
  const expectedVersion = Number(requireArg(args, 3));
  if (!Number.isSafeInteger(expectedVersion)) throw new TypeError("invalid WAL fixture schema version");
  const { Database } = await import("bun:sqlite");
  const { statSync, writeSync } = await import("node:fs");
  const db = new Database(databasePath, { create: true, strict: true });
  if (textOf(asRow(db.query("PRAGMA journal_mode=WAL").get()), "journal_mode") !== "wal") {
    throw new Error("fixture WAL mode unavailable");
  }
  db.exec("PRAGMA wal_autocheckpoint=0;");
  db.exec(statement);
  const value = textOf(asRow(db.query("SELECT value FROM sentinel").get()), "value");
  const version = integerOf(asRow(db.query("PRAGMA user_version").get()), "user_version");
  if (value !== expectedValue || version !== expectedVersion) {
    throw new Error("fixture committed data mismatch");
  }
  if (statSync(databasePath + "-wal").size <= 32 || statSync(databasePath + "-shm").size <= 0) {
    throw new Error("fixture sidecars not populated");
  }
  writeSync(1, "WAL_FIXTURE_COMMITTED");
  process.kill(process.pid, "SIGKILL");
  throw new Error("fixture SIGKILL did not terminate");
};

const predecessorV4Schema =
  "\nCREATE TABLE workItems (\n  id TEXT PRIMARY KEY,\n  projectId TEXT NOT NULL,\n  repositoryRoot TEXT NOT NULL,\n  title TEXT NOT NULL,\n  origin TEXT NOT NULL,\n  stage TEXT NOT NULL,\n  status TEXT NOT NULL,\n  outcome TEXT,\n  concernIdsJson TEXT NOT NULL CHECK (json_valid(concernIdsJson)),\n  archived INTEGER NOT NULL CHECK (archived IN (0, 1)),\n  createdAt TEXT NOT NULL\n) STRICT;\n\nCREATE TABLE artifactRefs (\n  id TEXT PRIMARY KEY,\n  workItemId TEXT NOT NULL REFERENCES workItems(id),\n  repositoryPath TEXT NOT NULL,\n  role TEXT NOT NULL,\n  authorityLayer TEXT,\n  sha256 TEXT NOT NULL,\n  gitCommit TEXT\n) STRICT;\n\nCREATE INDEX artifactRefs_workItemId ON artifactRefs(workItemId);\n\nCREATE TABLE artifactDependencies (\n  artifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),\n  dependsOnArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),\n  PRIMARY KEY (artifactRefId, dependsOnArtifactRefId),\n  CHECK (artifactRefId <> dependsOnArtifactRefId)\n) STRICT;\n\nCREATE TABLE approvals (\n  id TEXT PRIMARY KEY,\n  workItemId TEXT NOT NULL REFERENCES workItems(id),\n  baselineCommit TEXT NOT NULL,\n  packageHash TEXT NOT NULL,\n  planArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),\n  r3ArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),\n  sourceSha256 TEXT NOT NULL,\n  approvedBy TEXT NOT NULL,\n  approvedAt TEXT NOT NULL\n) STRICT;\n\nCREATE UNIQUE INDEX approvals_packageHash ON approvals(packageHash);\n\nCREATE TABLE workItemSources (\n  workItemId TEXT PRIMARY KEY REFERENCES workItems(id),\n  schemaId TEXT NOT NULL,\n  sourcePath TEXT NOT NULL,\n  sourceSha256 TEXT NOT NULL,\n  derivedFromWorkItemId TEXT\n) STRICT;\n\nCREATE TABLE executionTasks (\n  id TEXT PRIMARY KEY,\n  approvalId TEXT NOT NULL REFERENCES approvals(id),\n  planTaskId TEXT NOT NULL,\n  state TEXT NOT NULL,\n  UNIQUE (approvalId, planTaskId)\n) STRICT;\n\nCREATE INDEX executionTasks_state ON executionTasks(state);\n\nCREATE TABLE runs (\n  id TEXT PRIMARY KEY,\n  workItemId TEXT NOT NULL REFERENCES workItems(id),\n  executionTaskId TEXT REFERENCES executionTasks(id),\n  stage TEXT NOT NULL,\n  mode TEXT NOT NULL,\n  role TEXT NOT NULL,\n  triggerEventId TEXT REFERENCES runEvents(id),\n  status TEXT NOT NULL,\n  attempt INTEGER NOT NULL CHECK (attempt >= 1),\n  baselineCommit TEXT NOT NULL,\n  contextHash TEXT NOT NULL,\n  providerSessionId TEXT,\n  terminalClassification TEXT,\n  startedAt TEXT NOT NULL,\n  endedAt TEXT\n) STRICT;\n\nCREATE INDEX runs_workItemId ON runs(workItemId);\nCREATE INDEX runs_executionTaskId ON runs(executionTaskId);\n\nCREATE TABLE runEvents (\n  id TEXT PRIMARY KEY,\n  runId TEXT NOT NULL REFERENCES runs(id),\n  sequence INTEGER NOT NULL CHECK (sequence >= 1),\n  occurredAt TEXT NOT NULL,\n  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)),\n  UNIQUE (runId, sequence)\n) STRICT;\n\nCREATE TABLE candidateReviewEvents (\n  id TEXT PRIMARY KEY,\n  approvalId TEXT NOT NULL REFERENCES approvals(id),\n  sequence INTEGER NOT NULL CHECK (sequence >= 1),\n  occurredAt TEXT NOT NULL,\n  actor TEXT CHECK (actor IS NULL OR length(trim(actor)) > 0),\n  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)),\n  UNIQUE (approvalId, sequence)\n) STRICT;\n\n";

const transaction = async (fixture: Fixture): Promise<void> => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const crypto = await import("node:crypto");
    const installer = await import("../src/installer.ts");
    
    const sourceRoot = fs.realpathSync(process.cwd());
    const installRoot = path.join(fixture.home, ".local/share/pontivus-order");
    const binDir = path.join(fixture.home, ".local/bin");
    const launcher = path.join(binDir, "order");
    const unitPath = path.join(fixture.home, ".config/systemd/user/pontivus-order.service");
    const marker = path.join(installRoot, "SOURCE_COMMIT");
    const configPath = path.join(fixture.stateRoot, "config.json");
    const legacyInstall = path.join(fixture.home, ".local/share/gateweft");
    const legacyState = path.join(fixture.home, ".local/state/gateweft");
    const legacyUnit = path.join(fixture.home, ".config/systemd/user/gateweft.service");
    const archive = new Uint8Array([1, 2, 3, 4]);
    const digest = crypto.createHash("sha256").update(archive).digest("hex");
    const originalSpawn = Bun.spawnSync.bind(Bun);
    const originalFetch = globalThis.fetch;
    const sourceCommit = new TextDecoder().decode(originalSpawn(["git", "rev-parse", "HEAD"], { cwd: sourceRoot }).stdout).trim();
    const events: TransactionEvent[] = [];
    const prompts: string[] = [];
    let activity = fs.existsSync(unitPath) ? "active" : "inactive";
    let legacyActivity = fs.existsSync(legacyUnit) ? "active" : "inactive";
    let enablement = fs.existsSync(unitPath) ? fixture.priorEnablement ?? "enabled" : "";
    let restartFailed = false;
    let serviceFailed = false;
    let candidateStarted = false;
    const readIdentity = (target: string): string | null => {
      const entry = fs.lstatSync(target, { throwIfNoEntry: false, bigint: true });
      return entry === undefined ? null : String(entry.dev) + ":" + String(entry.ino);
    };
    const readBytes = (target: string): string | null => fs.lstatSync(target, { throwIfNoEntry: false })?.isFile()
      ? fs.readFileSync(target).toString("base64") : null;
    const priorApplicationIdentity = readIdentity(installRoot);
    const priorLauncherIdentity = readIdentity(launcher);
    const priorUnitBytes = readBytes(unitPath);
    const expectedUnit = Buffer.from(installer.buildUserServiceUnit(launcher)).toString("base64");
    const expectedLauncher = Buffer.from(installer.buildLauncherScript({
      installRoot, stateRoot: fixture.stateRoot, bind: process.env.PONTIVUS_ORDER_BIND ?? "127.0.0.1:7347",
    })).toString("base64");
    const restartObservations: RestartObservation[] = [];
    const custodyObservations: CustodyObservation[] = [];
    const custodyPath = path.join(fixture.stateRoot, "invocation-custody.json");
    const groupRoot = "/user.slice/user-1000.slice/user@1000.service";
    const groupFor = (unit: string): string => groupRoot + "/app.slice/" + unit;
    const serviceEffects: ServiceContainmentEffects = {
      property: (unit: string, key: string): string => {
        if (unit === "-.slice" && key === "ControlGroup") return groupRoot;
        const legacy = unit === "gateweft.service";
        const active = legacy ? legacyActivity : activity;
        const serviceLauncher = legacy ? path.join(binDir, "gateweft") : launcher;
        const values: Readonly<Record<string, string>> = {
          Id: unit, FragmentPath: fixture.custodyFault === "foreign-unit" ? "/foreign/" + unit : legacy ? legacyUnit : unitPath,
          ExecStart: "{ path=" + serviceLauncher + " ; argv[]=" + serviceLauncher + " daemon ; ignore_errors=no ; }",
          FinalKillSignal: "9", KillMode: "control-group", SendSIGKILL: "yes", ActiveState: active,
          MainPID: active === "active" ? (legacy ? "2001" : "2002") : "0",
          InvocationID: active === "active" ? (legacy ? "a" : "b").repeat(32) : "",
          ControlGroup: active === "active" ? groupFor(unit) : "", Slice: "app.slice",
        };
        if (!(key in values)) throw new Error("unexpected service property " + key);
        return values[key] ?? "";
      },
      processGroup: (pid: number): string => groupFor(pid === 2001 ? "gateweft.service" : "pontivus-order.service"),
      groupMembers: (group: string): readonly number[] => {
        const legacy = group === groupFor("gateweft.service");
        const active = legacy ? legacyActivity : activity;
        return active === "active" || fixture.custodyFault === "undrained-group" ? [legacy ? 2001 : 2002] : [];
      },
    };
    const databasePath = path.join(fixture.stateRoot, "order.sqlite3");
    const { Database } = await import("bun:sqlite");
    const databaseSuffixes = ["", "-wal", "-shm"];
    const faultPath = databasePath + (fixture.databaseFaultSuffix ?? (fixture.databaseFault === "unlink" ? "-wal" : ""));
    const readDatabaseNamespace = (): (string | null)[] => databaseSuffixes.map((suffix: string) => readBytes(databasePath + suffix));
    const { spawnSync: spawnFixtureProcess } = await import("node:child_process");
    let walFixtureFailure: string | null = null;
    const populateWal = (statement: string, expectedValue: string, expectedVersion: number): void => {
      // The fixture process proves the committed data and live sidecars while
      // SQLite is open, then terminates by SIGKILL, bypassing graceful close
      // and its checkpoint. spawnSync joins the process before installer work.
      const child = spawnFixtureProcess("bun", [
        path.join(sourceRoot, "tests", "installer-scenarios.ts"), "wal-fixture",
        databasePath, statement, expectedValue, String(expectedVersion),
      ], {
        encoding: "utf8", killSignal: "SIGKILL",
      });
      if (child.error || child.signal !== "SIGKILL" || child.stdout !== "WAL_FIXTURE_COMMITTED") {
        throw new Error("WAL fixture failed: " + JSON.stringify({
          status: child.status, signal: child.signal, stdout: child.stdout,
          stderr: child.stderr, error: child.error?.message,
        }));
      }
      // The child is gone: inspect the actual retained files, not synthetic
      // sidecars or a database reopened (and potentially checkpointed) here.
      for (const suffix of ["-wal", "-shm"]) {
        if (!fs.existsSync(databasePath + suffix) || fs.statSync(databasePath + suffix).size === 0) {
          throw new Error("WAL fixture missing " + suffix);
        }
      }
      const wal = fs.readFileSync(databasePath + "-wal");
      const magic = wal.readUInt32BE(0);
      if ((magic !== 0x377f0682 && magic !== 0x377f0683) || wal.length <= 32) {
        throw new Error("WAL fixture has no valid WAL header and frames");
      }
    };
    const leaveWal = (...args: readonly [statement: string, expectedValue: string, expectedVersion: number]): void => {
      try { populateWal(...args); }
      catch (error) { walFixtureFailure = String(error); throw error; }
    };
    const migrationWorkItem = "work_11111111-1111-4111-8111-111111111111";
    const migrationTarget = "docs/order/work-items/" + migrationWorkItem + "/work-request.md";
    let migrationObservation: MigrationObservation = null;
    if (fixture.repositoryNativeV2 !== undefined) {

      const { renderWorkItemSourceMarkdown } = await import("../src/core/work-item-source.ts");
      const markdown = renderWorkItemSourceMarkdown({
        formatVersion: 1, id: migrationWorkItem, projectId: "installer-fixture", concernIds: [],
        schemaId: "change-v1",
      }, "Migration fixture");
      fs.writeFileSync(path.join(fixture.repositoryNativeV2.root, "legacy.md"), markdown);
      const sha = "sha256:" + crypto.createHash("sha256").update(markdown).digest("hex");
      const db = new Database(databasePath, { create: true, strict: true });
      try {
        db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;");
        db.exec(predecessorV4Schema);
        db.exec("DROP TABLE candidateReviewEvents; ALTER TABLE workItems DROP COLUMN archived; PRAGMA user_version = 2;");
        if (fixture.versionInWal === 2) db.exec("PRAGMA user_version = 1;");
        db.query("INSERT INTO workItems VALUES (?1,'installer-fixture',?2,'Migration fixture','origin',?3,'ACTIVE',NULL,'[]','2026-11-11T03:30:00.000Z')")
          .run(migrationWorkItem, fixture.project, fixture.repositoryNativeV2.activeExecution ? "EXECUTION" : "PLAN");
        db.query("INSERT INTO workItemSources VALUES (?1,'change-v1','legacy.md',?2,NULL)").run(migrationWorkItem, sha);
        db.exec("CREATE TABLE sentinel(value TEXT NOT NULL) STRICT; INSERT INTO sentinel VALUES ('original');");
      } finally { db.close(); }
      if (fixture.databaseSidecars) leaveWal(
        "UPDATE sentinel SET value='original WAL';" + (fixture.versionInWal === 2 ? " PRAGMA user_version=2;" : ""),
        "original WAL", 2,
      );
    } else if (fixture.legacyDatabaseVersion === 6) {
      const { openOrderDatabase } = await import("../src/shell/sqlite.ts");
      const db = openOrderDatabase(fixture.stateRoot);
      try {
        db.exec("CREATE TABLE sentinel(value TEXT NOT NULL) STRICT; INSERT INTO sentinel VALUES ('original');");
      } finally { db.close(); }
      if (fixture.databaseSidecars) leaveWal("UPDATE sentinel SET value='original WAL';", "original WAL", 6);
    } else if (fixture.legacyDatabaseVersion === 3 || fixture.legacyDatabaseVersion === 4 || fixture.legacyDatabaseVersion === 5) {
      // Build predecessors from frozen DDL so current-only columns cannot leak in.
      const db = new Database(databasePath, { create: true, strict: true });
      try {
        db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;");
        db.exec(predecessorV4Schema);
        if (fixture.legacyDatabaseVersion === 3) db.exec("DROP TABLE candidateReviewEvents;");
        if (fixture.legacyDatabaseVersion === 5) {
          db.exec("ALTER TABLE artifactRefs ADD COLUMN orderSourceJson TEXT CHECK (orderSourceJson IS NULL OR (json_valid(orderSourceJson) AND role='GOVERNANCE' AND authorityLayer IS NOT NULL AND gitCommit IS NOT NULL));");
        }
        db.exec("PRAGMA user_version = " + fixture.legacyDatabaseVersion + ";");
        db.exec("CREATE TABLE sentinel(value TEXT NOT NULL) STRICT; INSERT INTO sentinel VALUES ('original');");
        db.query("INSERT INTO workItems VALUES (?1,'installer-fixture',?2,'Legacy complete','origin','COMPLETE','COMPLETE','CANDIDATE_DONE','[]',0,'2026-11-11T03:30:00.000Z')").run(migrationWorkItem,fixture.project);
        if (fixture.v3MigrationCorrupt) db.exec("DROP TABLE artifactDependencies;");
      } finally { db.close(); }
      if (fixture.databaseSidecars) {
        leaveWal("UPDATE sentinel SET value='original WAL';", "original WAL", fixture.legacyDatabaseVersion);
        if (fixture.absentOriginalSidecar) fs.unlinkSync(databasePath + fixture.absentOriginalSidecar);
      }
    } else if (fixture.legacyDatabaseVersion !== undefined) {
      const db = new Database(databasePath, { create: true, strict: true });
      db.exec("CREATE TABLE sentinel(value TEXT NOT NULL) STRICT; INSERT INTO sentinel VALUES (\'original\'); PRAGMA user_version = " + fixture.legacyDatabaseVersion + ";");
      if (fixture.legacyRootInWal) db.exec("CREATE TABLE workItems(repositoryRoot TEXT NOT NULL) STRICT;");
      db.close();
      if (fixture.databaseSidecars) {
        leaveWal("UPDATE sentinel SET value='original WAL';" +
          (fixture.legacyRootInWal ? "INSERT INTO workItems(repositoryRoot) VALUES ('" +
            fixture.project.replaceAll("'", "''") + "');" : "") +
          (fixture.versionInWal === undefined ? "" : "PRAGMA user_version=" + fixture.versionInWal + ";"),
          "original WAL", fixture.versionInWal ?? fixture.legacyDatabaseVersion);
        if (fixture.absentOriginalSidecar) fs.unlinkSync(databasePath + fixture.absentOriginalSidecar);
      }
    }
    const originalNamespace = readDatabaseNamespace();
    // For state-only history fixtures, explicitly model a previously
    // drained Order invocation rather than granting unmarked-state admission.
    if (!fs.existsSync(unitPath) && !fs.existsSync(legacyUnit) &&
        fixture.custodyFault !== "unmarked-state" && !fs.existsSync(custodyPath) &&
        fs.existsSync(fixture.stateRoot) && fs.readdirSync(fixture.stateRoot).some(name => name !== "order.lock")) {
      fs.writeFileSync(custodyPath, JSON.stringify({
        version: 1, state: "DRAINED", stateRoot: fixture.stateRoot,
        bootId: fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(),
        mode: "FOREGROUND", pid: process.pid,
      }) + "\n", { mode: 0o600 });
    }
    const originalDatabase = readBytes(databasePath);
    const originalConfig = readBytes(configPath);
    const originalConfigIdentity = readIdentity(configPath);
    const originalConfigMode = fs.lstatSync(configPath, { throwIfNoEntry: false })?.mode ?? null;
    let retainedArchive: string | null = null;
    let preStartNamespace: (string | null)[] | null = null;
    const token = "a".repeat(64);
    const result = (stdout = "", exitCode = 0): HostResult => ({
      stdout: Buffer.from(stdout), stderr: Buffer.from(exitCode === 0 ? "" : "injected host failure"),
      exitCode, success: exitCode === 0,
    });
    const spawnOverride = (
      argv: string[] | (SpawnOptionsArg & { cmd: string[] }),
      options: SpawnOptionsArg = {},
    ): HostResult | ReturnType<typeof originalSpawn> => {
      // Node-compatible child_process delegates to Bun's object-form spawn.
      // Fixture processes are real external effects, never host-command stubs.
      if (!Array.isArray(argv)) return originalSpawn(argv as ObjectSpawnArg);
      // Cache immutable Git outputs only. Extraction and catalog verification
      // still run against each transaction's own writable application tree.
      const cache = process.env.ORDER_INSTALLER_TEST_CACHE;
      const archiveCommand = argv[0] === "git" && argv[1] === "-C" && argv[2] === sourceRoot &&
        argv[3] === "archive" && argv[4] === "--format=tar" && argv[5]?.startsWith("--output=") &&
        argv[6] === sourceCommit && argv.length === 7;
      const catalogCommand = argv[0].endsWith("/runtime/bun/bin/bun") &&
        argv[1] === "scripts/generate-authority-catalog.ts" && argv[2] === "generate" &&
        argv[3] === sourceRoot && argv[4] === options.cwd && argv[5] === sourceCommit && argv.length === 6;
      if (cache && (archiveCommand || catalogCommand)) {
        const target = archiveCommand ? argv[5].slice("--output=".length) : path.join(argv[4], "ORDER_AUTHORITY.json");
        const saved = path.join(cache, sourceCommit + (archiveCommand ? ".tar" : ".json"));
        if (fs.existsSync(saved)) {
          fs.copyFileSync(saved, target, fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL);
          return result();
        }
        const built = originalSpawn(argv, options);
        if (built.success) fs.copyFileSync(target, saved, fs.constants.COPYFILE_EXCL);
        return built;
      }
      if (argv[0] === "systemctl") {
        events.push({ command: argv.slice(2), marker: fs.existsSync(marker) });
        const verb = argv[2];
        const legacyService = argv.includes("gateweft.service");
        if (legacyService) {
          if (verb === "show") return result(legacyActivity + "\n");
          if (verb === "stop") { legacyActivity = "inactive"; return result(); }
          if (verb === "restart") { legacyActivity = "active"; return result(); }
          if (verb === "disable") return fixture.failPredecessorRetirement ? result("", 1) : result();
          throw new Error("unexpected predecessor command " + JSON.stringify(argv));
        }
        if (verb === fixture.failService && !serviceFailed) { serviceFailed = true; return result("", 1); }
        if (candidateStarted && verb === fixture.failRestoreService) return result("", 1);
        if (verb === "daemon-reload") {
          if (!fs.existsSync(unitPath)) enablement = "";
          return result();
        }
        if (verb === "show-environment") return result();
        if (verb === "show") {
          if (argv[3] === "--property=ActiveState") return result(activity + "\n");
          if (argv[3] === "--property=UnitFileState") return result(enablement + "\n");
          throw new Error("unexpected systemctl property " + argv[3]);
        }
        if (verb === "stop") {
          if (fixture.stopMode === "stuck") return result("", 1);
          if (fixture.stopMode === "unknown") { activity = "unknown"; return result("", 1); }
          activity = "inactive";
          if (candidateStarted && fixture.deploymentDrift) {
            const app = fixture.deploymentDrift.startsWith("application");
            const target = app ? installRoot : launcher;
            const changed = fixture.deploymentDrift.endsWith("-backup")
              ? path.join(path.dirname(target), fs.readdirSync(path.dirname(target)).find(name =>
                  name.startsWith(path.basename(target) + ".previous."))!)
              : target;
            fs.renameSync(changed, changed + ".external-original");
            if (app) {
              fs.mkdirSync(changed);
              fs.writeFileSync(path.join(changed, "external"), "external application");
            } else fs.writeFileSync(changed, "external launcher", { mode: 0o755 });
          }
          if (candidateStarted && fixture.unitDrift && fixture.unitDrift !== "before-publication") {
            if (fixture.unitDrift === "bytes") fs.appendFileSync(unitPath, "# external edit");
            else {
              const bytes = fs.readFileSync(unitPath);
              fs.renameSync(unitPath, unitPath + ".external");
              if (fixture.unitDrift === "identity") fs.writeFileSync(unitPath, bytes, { mode: 0o644 });
              else fs.symlinkSync(unitPath + ".external", unitPath);
            }
          }
          if (candidateStarted && fixture.gracefulCandidateStop) {
            const db = new Database(databasePath, { create: false, strict: true });
            try { db.exec("PRAGMA wal_checkpoint(TRUNCATE);"); } finally { db.close(); }
          }
          if (candidateStarted && fixture.databaseFault === "candidate-drift") {
            fs.renameSync(faultPath, faultPath + ".retained-candidate");
            fs.writeFileSync(faultPath, "unexpected replacement");
          }
          return fixture.stopMode === "failed-inactive" ? result("", 1) : result();
        }
        if (verb === "enable") { enablement = "enabled"; return result(); }
        if (verb === "disable") { enablement = "disabled"; return result(); }
        if (verb === "restart") {
          // A compensating restart can be the first restart of the invocation.
          // Classify from the actual deployment, not command order or history answers.
          const prior = priorApplicationIdentity !== null && priorLauncherIdentity !== null &&
            priorUnitBytes !== null && readIdentity(installRoot) === priorApplicationIdentity &&
            readIdentity(launcher) === priorLauncherIdentity && readBytes(unitPath) === priorUnitBytes;
          const candidate = readIdentity(installRoot) !== null &&
            readIdentity(installRoot) !== priorApplicationIdentity &&
            readIdentity(launcher) !== null && readIdentity(launcher) !== priorLauncherIdentity &&
            readBytes(unitPath) === expectedUnit && readBytes(launcher) === expectedLauncher &&
            readBytes(path.join(installRoot, "app/src/cli.ts")) === readBytes(path.join(sourceRoot, "src/cli.ts"));
          if (prior === candidate) throw new Error("restart deployment identity is ambiguous");
          if (candidate) {
            const record = readJsonRow(custodyPath);
            const lock = fs.openSync(path.join(fixture.stateRoot, "order.lock"), fs.constants.O_RDWR);
            try {
              const probe = originalSpawn(["flock", "-x", "-n", "-E", "75", "3"], { stdio: ["ignore", "ignore", "ignore", lock] });
              custodyObservations.push({ deployment: "candidate", state: record.state, root: record.stateRoot, released: probe.exitCode === 0 });
              if (record.state !== "DRAINED" || record.stateRoot !== fixture.stateRoot || probe.exitCode !== 0) {
                throw new Error("installer did not settle the state-root handoff before daemon activation");
              }
            } finally { fs.closeSync(lock); }
          }
          restartObservations.push({
            deployment: prior ? "prior" : "candidate",
            databaseMatchesOriginal: readBytes(databasePath) === originalDatabase,
            configMatchesOriginal: readBytes(configPath) === originalConfig,
          });
          activity = "active";
          if (prior) return result();
          if (fixture.readinessToken !== "missing") {
            fs.writeFileSync(path.join(fixture.stateRoot, "daemon-token"),
              fixture.readinessToken === "invalid" ? "invalid-secret-token" : token, { mode: 0o600 });
          }
          if (!candidateStarted) {
            candidateStarted = true;
            if (fixture.repositoryNativeV2 !== undefined) {
              const db = new Database(databasePath, { create: false, readonly: true, strict: true });
              try {
                migrationObservation = {
                  version: integerOf(asRow(db.query("PRAGMA user_version").get()), "user_version"),
                  workItem: db.query("SELECT stage, archived FROM workItems WHERE id=?1").get(migrationWorkItem),
                  source: db.query("SELECT sourcePath, sourceSha256 FROM workItemSources WHERE workItemId=?1").get(migrationWorkItem),
                  document: readBytes(path.join(fixture.project, migrationTarget)),
                };
              } finally { db.close(); }
              if (fixture.candidateSidecars) leaveWal("UPDATE sentinel SET value='candidate';", "candidate", 6);
              if (fixture.loseDatabaseArchive) {
                const name = fs.readdirSync(fixture.stateRoot).find(name => name.startsWith("order.sqlite3.legacy-v2."));
                if (!name) throw new Error("expected actual v2 database archive");
                retainedArchive = path.join(fixture.stateRoot, name + ".retained");
                fs.renameSync(path.join(fixture.stateRoot, name), retainedArchive);
              }
            } else if (fixture.legacyDatabaseVersion === 3 || fixture.legacyDatabaseVersion === 4) {
              const db = new Database(databasePath, { create: false, readonly: true, strict: true });
              try {
                migrationObservation = {
                  version: integerOf(asRow(db.query("PRAGMA user_version").get()), "user_version"),
                  workItem: db.query("SELECT stage,status,outcome,archived FROM workItems WHERE id=?1").get(migrationWorkItem),
                  reviewCount: integerOf(asRow(db.query("SELECT count(*) AS count FROM candidateReviewEvents").get()), "count"),
                  sentinel: textOf(asRow(db.query("SELECT value FROM sentinel").get()), "value"),
                };
              } finally { db.close(); }
            } else if (fixture.legacyDatabaseVersion === 1 || fixture.legacyDatabaseVersion === 2) {
              const statement = "CREATE TABLE IF NOT EXISTS sentinel(value TEXT NOT NULL) STRICT; DELETE FROM sentinel; INSERT INTO sentinel VALUES ('candidate'); PRAGMA user_version = 3;";
              if (fixture.candidateSidecars) leaveWal(statement, "candidate", 3);
              else {
                const db = new Database(databasePath, { create: true, strict: true });
                db.exec(statement);
                db.close();
              }
              if (fixture.databaseFault === "archive-drift" || fixture.databaseFault === "archive-symlink") {
                const name = fs.readdirSync(fixture.stateRoot).find(name => name.startsWith(path.basename(faultPath) + ".legacy-v"));
                if (!name) throw new Error("expected archive for " + faultPath);
                const archived = path.join(fixture.stateRoot, name);
                if (fixture.databaseFault === "archive-drift") fs.appendFileSync(archived, "unexpected archive bytes");
                else {
                  retainedArchive = archived + ".retained";
                  fs.renameSync(archived, retainedArchive);
                  fs.symlinkSync(retainedArchive, archived);
                }
              }
              if (fixture.loseDatabaseArchive) {
                const name = fs.readdirSync(fixture.stateRoot).find(name => /^order\.sqlite3\.legacy-v[12]\./.test(name));
                if (!name) throw new Error("expected actual database archive");
                retainedArchive = path.join(fixture.stateRoot, name + ".retained");
                fs.renameSync(path.join(fixture.stateRoot, name), retainedArchive);
              }
            }
            if (fixture.databaseFault === "sidecar-alias") {
              fs.unlinkSync(databasePath + "-shm");
              fs.linkSync(databasePath + "-wal", databasePath + "-shm");
            }
            if (fixture.databaseFault === "unlink" && !fixture.candidateSidecars) fs.writeFileSync(faultPath, "invocation-created sidecar");
            if (fixture.driftConfig) fs.appendFileSync(configPath, " ");
            if (fixture.manifestDrift) {
              const manifest = path.join(fixture.project, "pontivus-order.toml");
              const bytes = fs.readFileSync(manifest);
              if (fixture.manifestDrift === "bytes") fs.appendFileSync(manifest, "# operator edit");
              else {
                fs.renameSync(manifest, manifest + ".retained");
                if (fixture.manifestDrift === "identity") fs.writeFileSync(manifest, bytes);
                else fs.symlinkSync(manifest + ".retained", manifest);
              }
            }
          }
          if (fixture.interruptAt === "service-start") process.exit(77);
          if (fixture.failRestart && !restartFailed) { restartFailed = true; return result("", 1); }
          return result();
        }
        throw new Error("unexpected systemctl command " + JSON.stringify(argv));
      }
      if (argv[0] === "tar" && argv[1] === "-xJf") {
        const node = path.join(argv[argv.indexOf("-C") + 1], "bin/node");
        fs.mkdirSync(path.dirname(node), { recursive: true });
        fs.writeFileSync(node, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
        return result();
      }
      if (argv[0].endsWith("/runtime/node/bin/node") && argv[1] === "--version") return result("v26.13.0\n");
      if (argv[0].endsWith("/runtime/bun/bin/bun") && argv[1] === "install") {
        const installed = path.join((options.env?.BUN_INSTALL_BIN)!, "opencode");
        fs.copyFileSync(fixture.binary, installed);
        fs.chmodSync(installed, 0o755);
        return result();
      }
      if (argv[0].endsWith("/runtime/opencode/opencode") && argv[1] === "--version") {
        // Prove that the binary used by installed setup retains recording
        // instrumentation even in negative cases with no provider calls.
        if (fixture.providerRecordPath &&
            (!fs.readFileSync(argv[0]).equals(fs.readFileSync(fixture.binary)) ||
             !fs.readFileSync(argv[0], "utf8").includes(JSON.stringify(fixture.providerRecordPath)))) {
          throw new Error("installed provider fixture lost invocation recording");
        }
        return result("opencode v2.4.4\n");
      }
      if (argv[0].endsWith("/runtime/bun/bin/bun") && argv[1] === "ci") {
        fs.symlinkSync(path.join(sourceRoot, "node_modules"), path.join(options.cwd!, "node_modules"), "dir");
        return result();
      }
      if (argv[0].endsWith("/runtime/node/bin/node") && argv[2] === "build") {
        fs.mkdirSync(path.join(options.cwd!, "dist"), { recursive: true });
        fs.writeFileSync(path.join(options.cwd!, "dist/index.html"), "<!doctype html>");
        return result();
      }
      if (argv[0] === launcher && argv[1] === "status") {
        events.push({ command: ["status"], marker: fs.existsSync(marker) });
        if (fixture.interruptAt === "health") process.exit(77);
        return result("", activity === "active" ? 0 : 1);
      }
      return originalSpawn(argv, options);
    };
    Bun.spawnSync = spawnOverride as typeof Bun.spawnSync;
    const replaceDeploymentMember = (member: "application" | "launcher" | "unit" | "config", suffix: string): void => {
      const target = member === "application" ? installRoot :
        member === "launcher" ? launcher : member === "unit" ? unitPath : configPath;
      const bytes = member === "application" ? null : fs.readFileSync(target);
      fs.renameSync(target, target + suffix);
      if (bytes === null) {
        fs.mkdirSync(target);
        fs.writeFileSync(path.join(target, "external"), "unexpected application");
      } else fs.writeFileSync(target, bytes, { mode: member === "config" ? 0o600 :
        member === "launcher" ? 0o755 : 0o644 });
    };
    const fetchOverride = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (url.hostname === "nodejs.org") {
        if (fixture.failStaging) throw new Error("injected staging failure");
        if (url.pathname.endsWith("/SHASUMS256.txt")) {
          const arch = process.arch === "x64" ? "x64" : "arm64";
          return new Response(digest + "  node-v26.13.0-linux-" + arch + ".tar.xz\n");
        }
        return new Response(archive);
      }
      if (url.pathname === "/api/settings/readiness") {
        events.push({ command: ["readiness"], marker: fs.existsSync(marker),
          auth: new Headers(init?.headers).get("Authorization") === "Bearer " + token });
        if (fixture.interruptAtReadiness) process.exit(77);
        if (fixture.readinessDrift) replaceDeploymentMember(fixture.readinessDrift, ".readiness-external");
        if (fixture.failMarker) fs.mkdirSync(marker);
        if (fixture.readinessError) throw new TypeError("injected " + fixture.readinessError);
        // Include the selected Project on normal readiness observations. Keep
        // explicitly malformed bodies and explicit Project rows intact.
        let readiness = fixture.readiness;
        if (readiness && typeof readiness === "object" && "ready" in readiness && !("projects" in readiness)) {
          const selected = prompts.find(prompt => prompt.startsWith("Use Project "));
          const projectId = selected?.match(/^Use Project (\S+) at /)?.[1];
          readiness = { ...readiness, projects: projectId ? [{
            projectId, repositoryRoot: fixture.project, ready: true, blockers: [],
          }] : [] };
        }
        return new Response(JSON.stringify(readiness), { status: fixture.readinessStatus ?? 200, headers: { "content-type": "application/json" } });
      }
      return originalFetch(input, init);
    };
    globalThis.fetch = fetchOverride as typeof fetch;
    if (fixture.failFinalization) fs.mkdirSync(path.join(fixture.home, ".profile"), { recursive: true });
    const historyAnswers = [...(fixture.historyAnswers ?? [])];
    const question = async (prompt: string): Promise<string> => {
      prompts.push(prompt);
      if (prompt.startsWith("Did installation admission previously complete")) {
        if (fixture.cancelHistory) throw new Error("installation history cancelled");
        return historyAnswers.shift() ?? fixture.establishedHistory ?? "";
      }
      if (fixture.providerRecordPath && (prompt.startsWith("Replacement for ") ||
          prompt === "Target repository root: " || prompt === "STAGE reference root (blank for none): ") &&
          fs.existsSync(fixture.providerRecordPath)) {
        throw new Error("provider invoked before root correction");
      }
      // Invalidate the first admitted root while the second is being repaired.
      const driftRoot = prompt === "Replacement for " + path.join(fixture.home, "unavailable-second-root") + " (blank removes): "
        ? fixture.driftBeforeProvider
        : prompt.startsWith("Select model") ? fixture.driftAtModelSelection : undefined;
      if (driftRoot) {
        const moved = path.join(fixture.home, "retained-project-root-drift");
        fs.renameSync(driftRoot, moved);
        fs.symlinkSync(moved, driftRoot);
      }
      const answers = fixture.setupAnswers;
      if (answers !== undefined && Object.hasOwn(answers, prompt)) return answers[prompt];
      if (prompt === "Retain saved OpenCode credentials or login again? [retain/login]: ") return "retain";
      if (prompt === "Select model [1]: ") return "";
      if (prompt === "Target repository root: ") return fixture.project;
      if (prompt === "Add another target repository root (blank to continue): " || prompt === "STAGE reference root (blank for none): ") return "";
      if (prompt === "Select model: ") return "1";
      // Guided Project adoption is part of the current v5/v3 setup; answer it
      // with the same explicit consent fixture used by the setup owner tests.
      if (prompt.startsWith("Use Project ") && prompt.endsWith("? [yes/no]: ")) return "yes";
      if (prompt.startsWith("STAGE reference roots for Project ")) return "";
      if (prompt.startsWith("Select model for Project ")) return "1";
      throw new Error("unexpected transaction prompt: " + prompt);
    };
    let failure: string | null = null;
    try {
      let injected = false;
      const rename: typeof fs.renameSync = (from, to) => {
        const kind = from === legacyInstall && to === installRoot ? "predecessor-app" :
          from === legacyState && to === fixture.stateRoot ? "predecessor-state" :
          from === path.join(fixture.stateRoot, "gateweft.sqlite3") ? "predecessor-db" :
          from === path.join(fixture.stateRoot, "gateweft.sqlite3-wal") ? "predecessor-wal" :
          from === path.join(fixture.stateRoot, "gateweft.sqlite3-shm") ? "predecessor-shm" :
          from === installRoot && String(to).startsWith(installRoot + ".previous.") ? "app-backup" :
          from === launcher && String(to).startsWith(launcher + ".previous.") ? "launcher-backup" :
          String(from).includes("/.pontivus-order-install.") && to === installRoot ? "app-activation" :
          String(from).includes("/.pontivus-order.") && to === launcher ? "launcher-activation" :
          String(from).startsWith(unitPath + ".tmp.") && to === unitPath ? "unit-publication" :
          String(from).startsWith(unitPath + ".restore.") && to === unitPath ? "unit-restoration" :
          String(from).startsWith(marker + ".tmp.") && to === marker ? "marker-publication" : null;
        if (kind === "marker-publication" && fixture.databaseFault === "candidate-drift-after-health") {
          fs.renameSync(faultPath, faultPath + ".retained-candidate");
          fs.writeFileSync(faultPath, "unexpected replacement");
          throw new Error("injected candidate replacement before commit");
        }
        if (!injected && kind !== null && kind === fixture.failRename) {
          injected = true;
          throw new Error("injected rename failure: " + kind);
        }
        fs.renameSync(from, to);
        if (kind === "launcher-activation" && fixture.unitDrift === "before-publication") fs.appendFileSync(unitPath, "# external edit");
        if (kind === "app-activation" && fixture.interruptAt === "app-activation") process.exit(77);
        if (kind === "unit-publication") preStartNamespace = readDatabaseNamespace();
        if (kind === "unit-publication" && fixture.databaseFault === "pre-start-replaced") {
          if (fs.existsSync(faultPath)) fs.renameSync(faultPath, faultPath + ".retained-candidate");
          fs.writeFileSync(faultPath, "unexpected pre-start file");
        }
        if (kind === "unit-publication" && fixture.databaseFault === "pre-start-content-drift") fs.appendFileSync(faultPath, "unexpected same-inode bytes");
        if (kind === "unit-publication" && fixture.databaseFault === "pre-start-disappearance") fs.renameSync(faultPath, faultPath + ".retained-candidate");
        if (kind === "marker-publication" && fixture.failCleanup === "config") {
          const name = fs.readdirSync(fixture.stateRoot).find(name => name.startsWith("config.json.installer-recovery."));
          if (!name) throw new Error("expected configuration recovery copy");
          fs.appendFileSync(path.join(fixture.stateRoot, name), " ");
        }
      };
      const remove: typeof fs.rmSync = (target, options) => {
        if ((fixture.failCleanup === "application" && String(target).startsWith(installRoot + ".previous.")) ||
            (fixture.failCleanup === "launcher" && String(target).startsWith(launcher + ".previous.")) ||
            (fixture.failCleanup === "unit" && String(target).startsWith(unitPath + ".previous."))) {
          throw new Error("injected cleanup failure: " + target);
        }
        fs.rmSync(target, options);
      };
      const databaseEffects: NonNullable<Parameters<typeof installer.runInstaller>[5]> = {
        rename: (from, to) => {
          if (fixture.databaseFault === "archive" && from === faultPath) throw new Error("injected archive rename");
          if ((fixture.databaseFault === "restore" || fixture.databaseFault === "copy-and-restore") &&
              String(from).includes(".legacy-v") && to === faultPath) throw new Error("injected archive restoration");
          fs.renameSync(from, to);
        },
        copy: (source, target, from, to) => {
          if (fixture.databaseFault === "copy" && to === faultPath) throw new Error("injected database copy");
          if (fixture.databaseFault === "copy-replaced" && to === faultPath) {
            fs.renameSync(to, to + ".retained-candidate");
            fs.writeFileSync(to, "unexpected replacement");
          }
          if ((fixture.databaseFault === "partial-copy" || fixture.databaseFault === "copy-and-restore") && to === faultPath) {
            fs.writeFileSync(target, "partial candidate");
            throw new Error("injected partial database copy");
          }
          fs.writeFileSync(target, fs.readFileSync(source));
          fs.fsyncSync(target);
        },
        unlink: target => {
          if (fixture.databaseFault === "unlink" && target === faultPath) throw new Error("injected candidate unlink");
          fs.unlinkSync(target);
        },
      };
      let configPhase = "snapshot";
      let injectedConfigSync = false;
      let configFilePhase = "snapshot";
      const configEffects: NonNullable<Parameters<typeof installer.runInstaller>[6]> = {
        write: (descriptor, bytes) => {
          const target = fs.readlinkSync("/proc/self/fd/" + descriptor);
          configFilePhase = target.includes(".installer-recovery.") ? "snapshot" :
            target.includes(".installer-restore.") ? "restore" : "publication";
          if (fixture.configFault === configFilePhase + "-write") {
            fs.writeFileSync(descriptor, bytes.subarray(0, 8));
            throw new Error("injected configuration " + configFilePhase + " write");
          }
          if (fixture.configFault === "publication-temp-replaced" && configFilePhase === "publication") {
            fs.renameSync(target, target + ".retained-original");
            fs.writeFileSync(target, "unexpected temporary", { mode: 0o600 });
          }
          fs.writeFileSync(descriptor, bytes);
        },
        rename: (from, to) => {
          if (to === configPath && String(from).includes(".installer-restore.")) {
            if (fixture.configFault === "restore") throw new Error("injected configuration restoration");
            fs.renameSync(from, to);
            configPhase = "restore";
          } else {
            if (fixture.configFault === "publication") throw new Error("injected configuration publication");
            fs.renameSync(from, to);
            configPhase = "publication";
          }
        },
        fsync: descriptor => {
          const directory = fs.fstatSync(descriptor).isDirectory();
          const phase = directory ? configPhase : configFilePhase;
          if (!injectedConfigSync && fixture.configFault === phase + (directory ? "-sync" : "-file-sync")) {
            injectedConfigSync = true;
            throw new Error("injected configuration " + phase + " fsync");
          }
          if ((directory && configPhase === "snapshot" && fixture.configFault === "snapshot-changed") ||
              (!directory && configFilePhase === "publication" && fixture.configFault === "publication-target-drift")) {
            fs.renameSync(configPath, configPath + ".retained-original");
            fs.writeFileSync(configPath, Buffer.from(originalConfig!, "base64"), { mode: 0o600 });
          }
          fs.fsyncSync(descriptor);
          if (directory && configPhase === "publication" && fixture.configFault === "publication-readback-drift") {
            const bytes = fs.readFileSync(configPath);
            fs.renameSync(configPath, configPath + ".retained-publication");
            fs.writeFileSync(configPath, bytes, { mode: 0o600 });
          }
        },
        unlink: target => {
          if (fixture.configFault === "retire" && String(target).includes(".installer-recovery.")) {
            throw new Error("injected configuration retirement");
          }
          fs.unlinkSync(target);
        },
      };
      const actualGetuid = process.getuid;
      if (actualGetuid === undefined) throw new Error("process.getuid unavailable");
      if (fixture.configOwnerMismatch) process.getuid = () => actualGetuid() + 1;
      try {
        const writeMarker: Parameters<typeof installer.runInstaller>[7] = (descriptor, bytes) => {
          if (fixture.failMarkerWrite) {
            fs.writeFileSync(descriptor, bytes.slice(0, 8), "utf8");
            throw new Error("injected partial marker temporary write");
          }
          fs.writeFileSync(descriptor, bytes, "utf8");
          if (fixture.markerTemporaryDrift) {
            const target = fs.readlinkSync("/proc/self/fd/" + descriptor);
            if (fixture.markerTemporaryDrift === "bytes") {
              fs.writeFileSync(target, "unexpected marker bytes");
            } else {
              fs.renameSync(target, target + ".retained");
              if (fixture.markerTemporaryDrift === "identity") fs.writeFileSync(target, bytes, { mode: 0o644 });
              else fs.symlinkSync(target + ".retained", target);
            }
          }
          if (fixture.markerDrift) replaceDeploymentMember(fixture.markerDrift, ".marker-external");
          if (fixture.databaseFault === "marker-sidecar-replaced") {
            fs.renameSync(faultPath, faultPath + ".retained-candidate");
            fs.writeFileSync(faultPath, "unexpected replacement");
          }
        };
        const manifestEffects: NonNullable<Parameters<typeof installer.runInstaller>[8]> = {
          open: (target, flags, mode) => {
            if (fixture.manifestFault === "open") throw new Error("injected manifest open");
            return fs.openSync(target, flags, mode);
          },
          read: (descriptor, bytes, offset, length, position) => {
            if (fixture.manifestFault === "observation") throw new Error("injected manifest observation");
            return fs.readSync(descriptor, bytes, offset, length, position);
          },
          close: descriptor => {
            fs.closeSync(descriptor);
            if (fixture.manifestFault === "close") throw new Error("injected manifest close");
            if (fixture.manifestFault === "validation-scan") {
              // Inject a failure at the authority-directory enumeration effect,
              // not at the canonical validation or installer transaction owner.
              const scan = Bun.Glob.prototype.scan;
              Bun.Glob.prototype.scan = function(this: Bun.Glob, options?: string | Bun.GlobScanOptions) {
                if (typeof options !== "string" && options?.cwd === fixture.project) {
                  throw new Error("injected manifest authority scan");
                }
                return scan.call(this, options);
              };
            }
          },
          write: (descriptor, bytes) => {
            if (fixture.manifestFault === "partial-write") {
              fs.writeFileSync(descriptor, bytes.subarray(0, 8));
              throw new Error("injected manifest partial write");
            }
            fs.writeFileSync(descriptor, bytes);
            if (fixture.manifestFault === "mode-drift") fs.fchmodSync(descriptor, 0o600);
            if (fixture.manifestFault === "root-drift") {
              fs.renameSync(fixture.project, fixture.project + ".retained-root");
              fs.mkdirSync(fixture.project);
              fs.writeFileSync(path.join(fixture.project, "pontivus-order.toml"), "unexpected new root");
            }
            if (fixture.manifestFault === "replacement") {
              const manifest = path.join(fixture.project, "pontivus-order.toml");
              fs.renameSync(manifest, manifest + ".retained");
              fs.writeFileSync(manifest, bytes);
            }
          },
          fsync: descriptor => {
            if (fixture.manifestFault === "file-sync") throw new Error("injected manifest fsync");
            fs.fsyncSync(descriptor);
          },
          unlink: target => {
            if (fixture.manifestFault === "unlink") throw new Error("injected manifest unlink");
            fs.unlinkSync(target);
            if (fixture.manifestFault === "unlink-replacement") fs.writeFileSync(target, "unexpected replacement after unlink");
          },
        };
        await installer.runInstaller({ sourceRoot, sourceCommit }, process.env, question, rename, remove, databaseEffects, configEffects, writeMarker, manifestEffects, serviceEffects);
      } finally { process.getuid = actualGetuid; }
    } catch (error) { failure = String(error); }
    if (walFixtureFailure !== null) throw new Error("SQLite fixture infrastructure failure: " + walFixtureFailure);
    console.log("ORDER_TRANSACTION_RESULT " + JSON.stringify({
      failure, prompts, events, restartObservations, custodyObservations, activity, enablement, legacyActivity, sourceCommit,
      custodyRecord: fs.existsSync(custodyPath) ? readJsonRow(custodyPath) : null,
      marker: fs.lstatSync(marker, { throwIfNoEntry: false })?.isFile() ? fs.readFileSync(marker, "utf8") : null,
      config: (() => { try { const bytes = readBytes(configPath); return bytes === null ? null : JSON.parse(Buffer.from(bytes, "base64").toString("utf8")); } catch { return null; } })(),
      app: fs.existsSync(installRoot), launcher: fs.existsSync(launcher), unit: fs.existsSync(unitPath),
      originalDatabase, originalConfig, retainedArchive, originalNamespace, migrationObservation, preStartNamespace,
      databaseNamespace: readDatabaseNamespace(),
      database: fs.existsSync(databasePath) ? fs.readFileSync(databasePath).toString("base64") : null,
      configBytes: readBytes(configPath), originalConfigIdentity, originalConfigMode,
      configIdentity: readIdentity(configPath), configMode: fs.lstatSync(configPath, { throwIfNoEntry: false })?.mode ?? null,
      stateEntries: fs.existsSync(fixture.stateRoot) ? fs.readdirSync(fixture.stateRoot) : [],
      appBackups: fs.existsSync(path.dirname(installRoot)) ? fs.readdirSync(path.dirname(installRoot)).filter(name => name.startsWith("pontivus-order.previous.")) : [],
      launcherBackups: fs.existsSync(binDir) ? fs.readdirSync(binDir).filter(name => name.startsWith("order.previous.")) : [],
    }));};

const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "guided-setup":
      return guidedSetup(args);
    case "guided-setup-cancel":
      return guidedSetupCancel(args);
    case "archive-missing":
      return archiveMissing(args);
    case "config-custody":
      return configCustody(args);
    case "legacy-config-upgrade-boundary":
      return legacyConfigUpgradeBoundary(args);
    case "legacy-config-v4-incomplete":
      return legacyConfigV4Incomplete(args);
    case "wal-fixture":
      return walFixture(args);
    case "transaction": {
      const fixture = parseJson(fixtureSchema, requireArg(args, 0));
      return transaction(fixture);
    }
    default:
      throw new TypeError(`unknown installer scenario: ${String(name)}`);
  }
};

await main();
