import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  renameSync,
  readFileSync,
  realpathSync,
  statfsSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";

import {
  ApprovalIdSchema,
  ArtifactRefIdSchema,
  EvidencePathSchema,
  ExecutionTaskIdSchema,
  IsoDateTimeSchema,
  RunEventIdSchema,
  CandidateReviewEventIdSchema,
  RunIdSchema,
  Sha256Schema,
  WorkItemIdSchema,
  type ApprovalId,
  type ArtifactRefId,
  type ExecutionTaskId,
  type EvidencePath,
  type IsoDateTime,
  type RunEventId,
  type CandidateReviewEventId,
  type RunId,
  type Sha256,
  type WorkItemId,
} from "../core/contracts.ts";
import { acquireDescriptorLock } from "./process.ts";

const supportedFilesystemTypes = new Set<number>([
  0x0000ef53,
  0x58465342,
  0x9123683e,
  0xf2f52010,
]);

export const filesystemTypeIsSupported = (type: number): boolean =>
  supportedFilesystemTypes.has(type);

const tokenPattern = /^[0-9a-f]{64}$/;
const utf8 = new TextEncoder();

const asErrorCode = (error: unknown): string | null =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : null;

const generatedId = <T>(
  prefix: string,
  parse: (value: string) => T,
): T => parse(`${prefix}_${crypto.randomUUID()}`);

export const newWorkItemId = (): WorkItemId =>
  generatedId("work", (value) => WorkItemIdSchema.parse(value));

export const newArtifactRefId = (): ArtifactRefId =>
  generatedId("artifact", (value) => ArtifactRefIdSchema.parse(value));

export const newApprovalId = (): ApprovalId =>
  generatedId("approval", (value) => ApprovalIdSchema.parse(value));

export const newExecutionTaskId = (): ExecutionTaskId =>
  generatedId("task", (value) => ExecutionTaskIdSchema.parse(value));

export const newRunId = (): RunId =>
  generatedId("run", (value) => RunIdSchema.parse(value));

export const newRunEventId = (): RunEventId =>
  generatedId("event", (value) => RunEventIdSchema.parse(value));

export const newCandidateReviewEventId = (): CandidateReviewEventId =>
  generatedId("review", (value) => CandidateReviewEventIdSchema.parse(value));

export const secureTokenHex = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
};

export const sha256Hex = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

export const sha256 = (bytes: Uint8Array): Sha256 =>
  Sha256Schema.parse(`sha256:${sha256Hex(bytes)}`);

export const sha256TextHex = (text: string): string =>
  sha256Hex(utf8.encode(text));

export const sha256Text = (text: string): Sha256 =>
  Sha256Schema.parse(`sha256:${sha256TextHex(text)}`);

export const isoDateTimeFromEpochMillis = (epochMillis: number): IsoDateTime => {
  if (!Number.isFinite(epochMillis)) throw new TypeError("epochMillis must be finite");
  return IsoDateTimeSchema.parse(new Date(epochMillis).toISOString());
};

export const nowIsoDateTime = (): IsoDateTime =>
  isoDateTimeFromEpochMillis(Date.now());

export type StateRootEnvironment = Readonly<{
  PONTIVUS_ORDER_STATE_ROOT?: string;
  XDG_STATE_HOME?: string;
  HOME?: string;
}>;

const nonEmpty = (value: string | undefined): value is string =>
  value !== undefined && value.length > 0;

const requireAbsolute = (name: string, value: string): string => {
  if (!isAbsolute(value)) {
    throw new TypeError(`${name} must be absolute`);
  }
  return value;
};

export const resolveStateRoot = (
  environment: StateRootEnvironment | NodeJS.ProcessEnv,
): string => {
  if (nonEmpty(environment.PONTIVUS_ORDER_STATE_ROOT)) {
    return requireAbsolute("PONTIVUS_ORDER_STATE_ROOT", environment.PONTIVUS_ORDER_STATE_ROOT);
  }
  if (nonEmpty(environment.XDG_STATE_HOME)) {
    return join(requireAbsolute("XDG_STATE_HOME", environment.XDG_STATE_HOME), "pontivus-order");
  }
  if (nonEmpty(environment.HOME)) {
    return join(requireAbsolute("HOME", environment.HOME), ".local", "state", "pontivus-order");
  }
  throw new TypeError("an absolute Order state root is required");
};

export const assertLinuxRuntime = (platform: NodeJS.Platform = process.platform): void => {
  if (platform !== "linux") {
    throw new TypeError("Order v1 productive runtime requires Linux");
  }
};

export const ensureSupportedStateRoot = (stateRoot: string): void => {
  assertLinuxRuntime();
  if (!isAbsolute(stateRoot)) throw new TypeError("state root must be absolute");
  mkdirSync(stateRoot, { recursive: true });

  const type = statfsSync(stateRoot).type;
  if (!filesystemTypeIsSupported(type)) {
    throw new TypeError(`unsupported state-root filesystem type: 0x${type.toString(16)}`);
  }
};

export const statePaths = (stateRoot: string): Readonly<{
  database: string;
  daemonToken: string;
  config: string;
  opencode: string;
  evidence: string;
  workspaces: string;
  lock: string;
  custody: string;
}> => ({
  database: join(stateRoot, "order.sqlite3"),
  daemonToken: join(stateRoot, "daemon-token"),
  config: join(stateRoot, "config.json"),
  opencode: join(stateRoot, "opencode"),
  evidence: join(stateRoot, "evidence"),
  workspaces: join(stateRoot, "workspaces"),
  lock: join(stateRoot, "order.lock"),
  custody: join(stateRoot, "invocation-custody.json"),
});

type InvocationCustodyRecord = Readonly<{
  version: 1;
  state: "DRAINED" | "OWNED";
  stateRoot: string;
  bootId: string;
  mode: "FOREGROUND";
  pid: number;
}>;

type StateRootCustody = Readonly<{
  stateRoot: string;
  descriptor: number;
}>;

const stateRootCustody = new Map<string, StateRootCustody>();
let custodyExitHookInstalled = false;

const installCustodyExitHook = (): void => {
  if (custodyExitHookInstalled) return;
  custodyExitHookInstalled = true;
  process.once("exit", () => {
    // An abrupt owner exit cannot publish DRAINED. Kill only the lock-holder
    // descriptor and leave the durable OWNED record for next-start proof.
    for (const custody of stateRootCustody.values()) {
      try { closeSync(custody.descriptor); } catch { /* already closed */ }
    }
  });
};

const currentBootId = (): string => {
  const bootId = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  if (!/^[0-9a-f-]{36}$/.test(bootId)) throw new TypeError("Linux boot ID is unavailable");
  return bootId;
};

const custodyRecord = (stateRoot: string, state: "DRAINED" | "OWNED"): InvocationCustodyRecord => ({
  version: 1,
  state,
  stateRoot,
  bootId: currentBootId(),
  mode: "FOREGROUND",
  pid: process.pid,
});

const readCustodyRecord = (path: string, stateRoot: string): InvocationCustodyRecord | null => {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat === undefined) return null;
  if (!stat.isFile() || stat.isSymbolicLink()) throw new TypeError("invocation custody is not a regular file");
  let value: unknown;
  try { value = JSON.parse(readFileSync(path, "utf8")); } catch (error) {
    throw new TypeError("invocation custody is malformed", { cause: error });
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("invocation custody is malformed");
  }
  const record = value as Record<string, unknown>;
  if (Object.keys(record).sort().join(",") !== "bootId,mode,pid,state,stateRoot,version" ||
      record.version !== 1 || record.stateRoot !== stateRoot ||
      typeof record.bootId !== "string" || !/^[0-9a-f-]{36}$/.test(record.bootId) ||
      record.mode !== "FOREGROUND" || !Number.isInteger(record.pid) || (record.pid as number) <= 0 ||
      (record.state !== "DRAINED" && record.state !== "OWNED")) {
    throw new TypeError("invocation custody is malformed");
  }
  return { ...record, pid: record.pid as number } as InvocationCustodyRecord;
};

const writeCustodyRecord = (stateRoot: string, state: "DRAINED" | "OWNED"): void => {
  const path = statePaths(stateRoot).custody;
  const existing = lstatSync(path, { throwIfNoEntry: false });
  if (existing !== undefined && (!existing.isFile() || existing.isSymbolicLink())) {
    throw new TypeError("invocation custody target is not a regular file");
  }
  const temporary = `${path}.tmp-${process.pid}-${crypto.randomUUID()}`;
  const bytes = utf8.encode(JSON.stringify(custodyRecord(stateRoot, state)) + "\n");
  const fd = openSync(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
  try {
    writeFileSync(fd, bytes);
    fchmodSync(fd, 0o600);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(temporary, path);
  const directory = openSync(dirname(path), constants.O_RDONLY | constants.O_DIRECTORY);
  try { fsyncSync(directory); } finally { closeSync(directory); }
};

const requireNamedLock = (stateRoot: string, descriptor: number): void => {
  if (realpathSync(stateRoot) !== stateRoot) throw new TypeError("state-root identity changed");
  const retained = fstatSync(descriptor);
  const named = lstatSync(statePaths(stateRoot).lock);
  if (!retained.isFile() || !named.isFile() || retained.nlink !== 1 ||
      (retained.mode & 0o777) !== 0o600 ||
      retained.dev !== named.dev || retained.ino !== named.ino) {
    throw new TypeError("state-root lock must retain its private regular inode");
  }
};

const acquireLock = (stateRoot: string): StateRootCustody => {
  const lockPath = statePaths(stateRoot).lock;
  const fd = openSync(lockPath, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW, 0o600);
  try {
    requireNamedLock(stateRoot, fd);
    acquireDescriptorLock(fd);
    requireNamedLock(stateRoot, fd);
    return { stateRoot, descriptor: fd };
  } catch (error) {
    try { closeSync(fd); } catch { /* already closed */ }
    throw error;
  }
};

export const claimStateRootCustody = (stateRoot: string): void => {
  if (resolve(stateRoot) !== stateRoot) throw new TypeError("state-root must be canonical");
  ensureSupportedStateRoot(stateRoot);
  if (realpathSync(stateRoot) !== stateRoot) throw new TypeError("state-root must not be aliased");
  if (stateRootCustody.has(stateRoot)) throw new TypeError("state-root custody is already owned");
  const paths = statePaths(stateRoot);
  const custody = acquireLock(stateRoot);
  try {
    const prior = readCustodyRecord(paths.custody, stateRoot);
    if (prior?.state === "OWNED" && prior.bootId === currentBootId()) {
      throw new TypeError("state-root custody retains an unproved same-boot owner");
    }
    if (prior === null) {
      const entries = readdirSync(stateRoot).filter((entry) => entry !== "order.lock");
      if (entries.length > 0) throw new TypeError("existing unmarked state-root footprint requires settlement proof");
    }
    installCustodyExitHook();
    writeCustodyRecord(stateRoot, "OWNED");
    stateRootCustody.set(stateRoot, custody);
  } catch (error) {
    try { closeSync(custody.descriptor); } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "state-root custody admission and cleanup failed");
    }
    throw error;
  }
};

export const settleStateRootCustody = async (stateRoot: string): Promise<void> => {
  const custody = stateRootCustody.get(stateRoot);
  if (custody === undefined) return;
  requireNamedLock(stateRoot, custody.descriptor);
  const prior = readCustodyRecord(statePaths(stateRoot).custody, stateRoot);
  if (prior?.state !== "OWNED" || prior.bootId !== currentBootId() || prior.pid !== process.pid) {
    throw new TypeError("state-root settlement ownership changed");
  }
  writeCustodyRecord(stateRoot, "DRAINED");
  try {
    closeSync(custody.descriptor);
    stateRootCustody.delete(stateRoot);
  } catch (error) {
    try { writeCustodyRecord(stateRoot, "OWNED"); }
    catch (recoveryError) {
      throw new AggregateError([error, recoveryError], "state-root custody release and recovery failed");
    }
    throw error;
  }
};


export const byteEqual = (left: Uint8Array, right: Uint8Array): boolean =>
  left.byteLength === right.byteLength &&
  left.every((value, index) => value === right[index]);

const runEvidenceTarget = (
  stateRoot: string,
  runId: RunId,
  relativePath: EvidencePath,
  create: boolean,
): string | null => {
  const evidenceRoot = statePaths(stateRoot).evidence;
  const root = join(evidenceRoot, RunIdSchema.parse(runId));
  EvidencePathSchema.parse(relativePath);
  if (create) mkdirSync(evidenceRoot, { recursive: true, mode: 0o700 });
  const evidenceStat = lstatSync(evidenceRoot, { throwIfNoEntry: false });
  if (evidenceStat === undefined) return null;
  if (!evidenceStat.isDirectory() || evidenceStat.isSymbolicLink())
    throw new TypeError("evidence root must be a real directory");
  if (create) mkdirSync(root, { recursive: true, mode: 0o700 });
  const rootStat = lstatSync(root, { throwIfNoEntry: false });
  if (rootStat === undefined) return null;
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new TypeError("Run evidence root must be a real directory");
  }

  const parts = EvidencePathSchema.parse(relativePath).split("/");
  let current = root;
  for (const part of parts.slice(0, -1)) {
    current = join(current, part);
    if (create && !existsSync(current)) mkdirSync(current, { mode: 0o700 });
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat === undefined) return null;
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new TypeError("evidence parent must be a real directory");
    }
  }

  const target = join(root, relativePath);
  const resolvedRoot = resolve(root);
  const resolvedTarget = resolve(target);
  if (
    resolvedTarget !== resolvedRoot &&
    !resolvedTarget.startsWith(`${resolvedRoot}${sep}`)
  ) {
    throw new TypeError("evidence path escapes its Run root");
  }
  return target;
};

export const writeRunEvidenceBytes = (
  stateRoot: string,
  runId: RunId,
  relativePath: EvidencePath,
  bytes: Uint8Array,
): Sha256 => {
  const target = runEvidenceTarget(stateRoot, runId, relativePath, true);
  if (target === null) throw new TypeError("evidence directory disappeared before publication");
  const digest = sha256(bytes);

  if (existsSync(target)) {
    const stat = lstatSync(target);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new TypeError("existing evidence target is not a regular file");
    }
    const existing = new Uint8Array(readFileSync(target));
    if (!byteEqual(existing, bytes)) {
      throw new TypeError("evidence path is immutable and already contains different bytes");
    }
    return digest;
  }

  const descriptor = openSync(
    target,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    writeFileSync(descriptor, bytes);
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }

  const stored = new Uint8Array(readFileSync(target));
  if (!byteEqual(stored, bytes) || sha256(stored) !== digest) {
    throw new TypeError("evidence read-back/hash verification failed");
  }
  return digest;
};

// Null denotes observed absence only. Unreadable or nonregular evidence is
// not absence and must never authorize a replacement productive Run.
export const observeRunEvidenceBytes = (
  stateRoot: string,
  runId: RunId,
  relativePath: EvidencePath,
): Uint8Array | null => {
  const target = runEvidenceTarget(stateRoot, runId, relativePath, false);
  if (target === null) return null;
  const stat = lstatSync(target, { throwIfNoEntry: false });
  if (stat === undefined) return null;
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new TypeError("referenced evidence is not a regular file");
  }
  const descriptor = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return new Uint8Array(readFileSync(descriptor));
  } finally {
    closeSync(descriptor);
  }
};

export const readRunEvidenceBytes = (
  stateRoot: string,
  runId: RunId,
  relativePath: EvidencePath,
): Uint8Array => {
  const bytes = observeRunEvidenceBytes(stateRoot, runId, relativePath);
  if (bytes === null) throw new TypeError("referenced evidence does not exist");
  return bytes;
};

export const workspacePathForRun = (
  stateRoot: string,
  runId: RunId,
): string => {
  const root = statePaths(stateRoot).workspaces;
  mkdirSync(root, { recursive: true, mode: 0o700 });
  return join(root, RunIdSchema.parse(runId));
};

export const freshStageWorkspacePath = (stateRoot: string, runId: RunId): string => {
  const root = workspacePathForRun(stateRoot,runId);
  const previous = lstatSync(root,{throwIfNoEntry:false});
  if(previous===undefined)return root;
  if(!previous.isDirectory()||previous.isSymbolicLink())
    throw new TypeError("prior STAGE workspace is not an owned directory");
  // The old session's checkout is never changed or reused. This allocation
  // is outside that checkout, so it cannot affect its captured Git delta.
  return join(mkdtempSync(root+"-stage-"),"checkout");
};

const validateTokenFileDescriptor = (descriptor: number): string => {
  const stat = fstatSync(descriptor);
  if (!stat.isFile()) throw new TypeError("daemon-token must be a regular file");
  if ((stat.mode & 0o077) !== 0) {
    throw new TypeError("daemon-token must not grant group or other access");
  }
  if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
    throw new TypeError("daemon-token must be owned by the current user");
  }

  const value = readFileSync(descriptor, "utf8");
  if (!tokenPattern.test(value)) {
    throw new TypeError("daemon-token must contain exactly 64 lowercase hexadecimal characters");
  }
  return value;
};

const openExistingToken = (path: string): string => {
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return validateTokenFileDescriptor(descriptor);
  } finally {
    closeSync(descriptor);
  }
};

const createToken = (path: string): string => {
  const token = secureTokenHex();
  const descriptor = openSync(
    path,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
    0o600,
  );
  try {
    fchmodSync(descriptor, 0o600);
    writeFileSync(descriptor, token, "utf8");
    fsyncSync(descriptor);
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || (stat.mode & 0o777) !== 0o600) {
      throw new TypeError("new daemon-token file must be owner read/write only");
    }
  } finally {
    closeSync(descriptor);
  }
  return token;
};

export const loadDaemonToken = (stateRoot: string): string => {
  if (!isAbsolute(stateRoot)) throw new TypeError("state root must be absolute");
  return openExistingToken(statePaths(stateRoot).daemonToken);
};

export const loadOrCreateDaemonToken = (stateRoot: string): string => {
  if (!isAbsolute(stateRoot)) throw new TypeError("state root must be absolute");
  const path = statePaths(stateRoot).daemonToken;

  try {
    return openExistingToken(path);
  } catch (error) {
    if (asErrorCode(error) !== "ENOENT") throw error;
  }

  try {
    return createToken(path);
  } catch (error) {
    if (asErrorCode(error) !== "EEXIST") throw error;
    return openExistingToken(path);
  }
};
