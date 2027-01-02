import { Database } from "bun:sqlite";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readSync,
  realpathSync,
  rmSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { statePaths } from "./runtime.ts";
import { requireV8Schema } from "./sqlite.ts";

type InstallerDatabaseFileIdentity = Readonly<{ device: bigint; inode: bigint }>;
type InstallerDatabaseCandidate = InstallerDatabaseFileIdentity & Readonly<{ quiescedDigest?: string }>;

type InstallerDatabaseRootIdentity = InstallerDatabaseFileIdentity & Readonly<{ canonicalPath: string }>;

const installerDatabaseRootIdentity = (stateRoot: string): InstallerDatabaseRootIdentity => {
  const canonicalPath = realpathSync(stateRoot);
  const entry = lstatSync(canonicalPath, { bigint: true });
  if (!entry.isDirectory()) throw new TypeError(`installer database state root is not a directory: ${stateRoot}`);
  return { canonicalPath, device: entry.dev, inode: entry.ino };
};

const requireInstallerDatabaseRoot = (archive: InstallerDatabaseCustody): void => {
  const observed = installerDatabaseRootIdentity(archive.stateRoot);
  if (
    observed.canonicalPath !== archive.rootIdentity.canonicalPath ||
    observed.device !== archive.rootIdentity.device ||
    observed.inode !== archive.rootIdentity.inode
  ) {
    throw new TypeError(`installer database state root identity changed: ${archive.stateRoot}`);
  }
};

export type InstallerDatabaseCustody = Readonly<{
  stateRoot: string;
  rootIdentity: InstallerDatabaseRootIdentity;
  originals: readonly Readonly<{
    path: string;
    identity: InstallerDatabaseFileIdentity | null;
    digest: string | null;
  }>[];
  preparedCandidates: ReadonlyMap<string, InstallerDatabaseFileIdentity>;
}>;

const inspectInstallerDatabaseFile = (path: string): InstallerDatabaseFileIdentity | null => {
  const entry = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (entry === undefined) return null;
  if (!entry.isFile()) throw new TypeError(`installer database path is not a regular file: ${path}`);
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(descriptor, { bigint: true });
    const after = lstatSync(path, { bigint: true });
    if (
      !stat.isFile() ||
      !after.isFile() ||
      stat.dev !== entry.dev ||
      stat.ino !== entry.ino ||
      stat.dev !== after.dev ||
      stat.ino !== after.ino
    ) {
      throw new TypeError(`installer database path changed during inspection: ${path}`);
    }
    return { device: stat.dev, inode: stat.ino };
  } finally {
    closeSync(descriptor);
  }
};

const sameInstallerDatabaseFile = (
  observed: InstallerDatabaseFileIdentity | null,
  expected: InstallerDatabaseFileIdentity | null,
): boolean =>
  observed === null || expected === null
    ? observed === expected
    : observed.device === expected.device && observed.inode === expected.inode;

const requireInstallerDatabaseFile = (path: string, expected: InstallerDatabaseFileIdentity | null): void => {
  if (!sameInstallerDatabaseFile(inspectInstallerDatabaseFile(path), expected)) {
    throw new TypeError(`installer database identity changed or missing: ${path}`);
  }
};

// Hash through the no-follow descriptor, not a pathname reopened after proof.
const installerDatabaseDigest = (path: string, expected: InstallerDatabaseFileIdentity | null): string | null => {
  requireInstallerDatabaseFile(path, expected);
  if (expected === null) return null;
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(descriptor, { bigint: true });
    if (!before.isFile() || before.dev !== expected.device || before.ino !== expected.inode) {
      throw new TypeError(`installer database changed before reading: ${path}`);
    }
    const hash = new Bun.CryptoHasher("sha256");
    const buffer = Buffer.allocUnsafe(64 * 1024);
    for (;;) {
      const count = readSync(descriptor, buffer, 0, buffer.length, null);
      if (count === 0) break;
      hash.update(buffer.subarray(0, count));
    }
    const after = fstatSync(descriptor, { bigint: true });
    if (after.size !== before.size || after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs) {
      throw new TypeError(`installer database changed while reading: ${path}`);
    }
    requireInstallerDatabaseFile(path, expected);
    return hash.digest("hex");
  } finally {
    closeSync(descriptor);
  }
};

const requireDatabaseOriginal = (path: string, original: InstallerDatabaseCustody["originals"][number]): void => {
  if (installerDatabaseDigest(path, original.identity) !== original.digest) {
    throw new TypeError(`installer database original bytes changed: ${path}`);
  }
};

const orderDatabaseFiles = (path: string): readonly string[] => [path, `${path}-wal`, `${path}-shm`];

type InstallerDatabaseEffects = Readonly<{
  copy: (source: number, target: number, sourcePath: string, targetPath: string) => void;
}>;
const installerDatabaseEffects: InstallerDatabaseEffects = {
  copy: (source, target) => {
    const buffer = Buffer.allocUnsafe(64 * 1024);
    for (;;) {
      const count = readSync(source, buffer, 0, buffer.length, null);
      if (count === 0) break;
      let offset = 0;
      while (offset < count) {
        const written = writeSync(target, buffer, offset, count - offset);
        if (written === 0) throw new Error("installer database copy made no progress");
        offset += written;
      }
    }
    fsyncSync(target);
  },
};

const copyInstallerDatabaseOriginal = (
  original: InstallerDatabaseCustody["originals"][number],
  from: string,
  to: string,
  effects: InstallerDatabaseEffects,
): void => {
  requireDatabaseOriginal(from, original);
  if (original.identity === null) throw new TypeError(`cannot copy absent installer database file: ${from}`);
  const source = openSync(from, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let targetIdentity: InstallerDatabaseFileIdentity;
  try {
    const opened = fstatSync(source, { bigint: true });
    if (!opened.isFile() || opened.dev !== original.identity.device || opened.ino !== original.identity.inode) {
      throw new TypeError(`installer database source changed before copy: ${from}`);
    }
    // Keep the exclusive target descriptor open through the copy.
    const target = openSync(
      to,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
    try {
      const stat = fstatSync(target, { bigint: true });
      targetIdentity = { device: stat.dev, inode: stat.ino };
      effects.copy(source, target, from, to);
    } finally {
      closeSync(target);
    }
  } finally {
    closeSync(source);
  }
  requireDatabaseOriginal(from, original);
  if (installerDatabaseDigest(to, targetIdentity) !== original.digest) {
    throw new TypeError(`installer database copy differs from original: ${to}`);
  }
};

const probeInstallerDatabase = <T>(
  stateRoot: string,
  originals: InstallerDatabaseCustody["originals"],
  read: (database: Database) => T,
  onIncompleteRestore: () => void,
  effects: InstallerDatabaseEffects,
): T => {
  let result: T;
  try {
    result = readIsolatedInstallerDatabase(stateRoot, originals, read, effects);
  } catch (error) {
    const failures: unknown[] = [];
    for (const original of originals) {
      try {
        requireDatabaseOriginal(original.path, original);
      } catch (failure) {
        failures.push(failure);
      }
    }
    if (failures.length > 0) {
      onIncompleteRestore();
      throw new AggregateError(
        [error, ...failures],
        `${String(error)}; original database custody incomplete: ${failures.map(String).join("; ")}`,
      );
    }
    throw error;
  }
  try {
    for (const original of originals) requireDatabaseOriginal(original.path, original);
  } catch (error) {
    onIncompleteRestore();
    throw error;
  }
  return result;
};

const readIsolatedInstallerDatabase = <T>(
  stateRoot: string,
  originals: InstallerDatabaseCustody["originals"],
  read: (database: Database) => T,
  effects: InstallerDatabaseEffects,
): T => {
  // Even a readonly SQLite connection can update its WAL index or create
  // sidecars. Read the schema version from an isolated, invocation-owned copy
  // so the exact admitted original namespace never participates in that open.
  const probe = mkdtempSync(join(stateRoot, ".installer-sqlite-probe."));
  let primary: unknown;
  try {
    const target = join(probe, "order.sqlite3");
    const paths = orderDatabaseFiles(target);
    for (const [index, original] of originals.entries()) {
      if (original.identity !== null) {
        copyInstallerDatabaseOriginal(original, original.path, paths[index]!, effects);
      }
    }
    const database = new Database(target, { readonly: true, create: false, strict: true });
    try {
      return read(database);
    } finally {
      database.close();
    }
  } catch (error) {
    primary = error;
    throw error;
  } finally {
    try {
      rmSync(probe, { recursive: true });
    } catch (failure) {
      const message = `installer database probe cleanup incomplete at ${probe}: ${String(failure)}`;
      if (primary !== undefined) throw new AggregateError([primary, failure], `${String(primary)}; ${message}`);
      throw new Error(message, { cause: failure });
    }
  }
};

const captureInstallerDatabaseOriginals = (
  stateRoot: string,
  onIncompleteRestore: () => void,
): InstallerDatabaseCustody["originals"] => {
  const path = statePaths(stateRoot).database;
  try {
    const originals = orderDatabaseFiles(path).map((candidate) => {
      const identity = inspectInstallerDatabaseFile(candidate);
      return { path: candidate, identity, digest: installerDatabaseDigest(candidate, identity) };
    });
    if (originals[0]?.identity === null && originals.some((original) => original.identity !== null)) {
      throw new TypeError(`installer database sidecars exist without the primary database: ${path}`);
    }
    for (const [index, original] of originals.entries()) {
      if (
        original.identity !== null &&
        originals
          .slice(0, index)
          .some(
            (previous) => previous.identity !== null && sameInstallerDatabaseFile(previous.identity, original.identity),
          )
      ) {
        throw new TypeError(`installer original database paths alias one physical object: ${original.path}`);
      }
    }
    return originals;
  } catch (error) {
    // No mutation was performed here, but the prior namespace cannot be
    // admitted for dependent restart when its exact original is unprovable.
    onIncompleteRestore();
    throw error;
  }
};

/** Verify the stopped original through an isolated copy before publishing configuration. */
export const prepareOrderDatabaseForInstall = (
  stateRoot: string,
  onIncompleteRestore: () => void,
  effects: InstallerDatabaseEffects = installerDatabaseEffects,
): InstallerDatabaseCustody => {
  let rootIdentity: InstallerDatabaseRootIdentity;
  try {
    rootIdentity = installerDatabaseRootIdentity(stateRoot);
  } catch (error) {
    onIncompleteRestore();
    throw error;
  }
  const originals = captureInstallerDatabaseOriginals(stateRoot, onIncompleteRestore);
  if (originals[0]?.identity !== null)
    probeInstallerDatabase(stateRoot, originals, requireV8Schema, onIncompleteRestore, effects);
  try {
    const current = installerDatabaseRootIdentity(stateRoot);
    if (current.canonicalPath !== rootIdentity.canonicalPath || !sameInstallerDatabaseFile(current, rootIdentity)) {
      throw new TypeError(`installer database state root changed during preparation: ${stateRoot}`);
    }
  } catch (error) {
    onIncompleteRestore();
    throw error;
  }
  const preparedCandidates = new Map<string, InstallerDatabaseFileIdentity>();
  for (const original of originals) if (original.identity) preparedCandidates.set(original.path, original.identity);
  const custody = { stateRoot, rootIdentity, originals, preparedCandidates };
  try {
    requireInstallerDatabaseCandidates(custody, observeInstallerDatabaseCandidates(custody, false), true);
  } catch (error) {
    onIncompleteRestore();
    throw error;
  }
  return custody;
};

// Observe the invocation's candidate namespace before stopping its service.
// A missing map entry is intentionally unproven, distinct from proven absence.
export const observeInstallerDatabaseCandidates = (
  archive: InstallerDatabaseCustody,
  candidateEffectsStarted: boolean,
  priorCandidates?: ReadonlyMap<string, InstallerDatabaseCandidate | null>,
  quiesced = false,
): ReadonlyMap<string, InstallerDatabaseCandidate | null> => {
  const observed = new Map<string, InstallerDatabaseCandidate | null>();
  try {
    requireInstallerDatabaseRoot(archive);
  } catch {
    return observed;
  }
  for (const original of archive.originals) {
    const prepared = archive.preparedCandidates.get(original.path) ?? null;
    if (!candidateEffectsStarted) {
      observed.set(
        original.path,
        prepared === null ? null : { ...prepared, quiescedDigest: original.digest ?? undefined },
      );
      continue;
    }
    try {
      // A failed earlier custody observation never grants a later writer
      // permission to adopt an unknown path.
      if (priorCandidates !== undefined && !priorCandidates.has(original.path)) continue;
      const candidate = inspectInstallerDatabaseFile(original.path);
      // Any primary established by a previous admitted
      // writer must remain the same object. Only the initial absent primary
      // and WAL/SHM may evolve under the admitted maintenance writer.
      if (original.path === statePaths(archive.stateRoot).database) {
        const expectedPrimary = priorCandidates === undefined ? prepared : (priorCandidates.get(original.path) ?? null);
        if (expectedPrimary !== null && !sameInstallerDatabaseFile(candidate, expectedPrimary)) continue;
      }
      const digest = quiesced && candidate !== null ? installerDatabaseDigest(original.path, candidate) : null;
      observed.set(
        original.path,
        candidate === null ? null : digest === null ? candidate : { ...candidate, quiescedDigest: digest },
      );
    } catch {
      /* An unprovable pathname must not prevent independent compensation. */
    }
  }
  // One physical object cannot be attributed to two distinct DB/WAL/SHM
  // paths. Do not compensate either member of an ambiguous alias.
  const aliases = new Set<string>();
  for (const [path, candidate] of observed) {
    if (candidate === null) continue;
    for (const [otherPath, other] of observed) {
      if (path !== otherPath && other !== null && sameInstallerDatabaseFile(candidate, other)) {
        aliases.add(path);
        aliases.add(otherPath);
      }
    }
  }
  for (const path of aliases) observed.delete(path);
  return observed;
};

// At each admitted writer boundary, prove the expected namespace before
// permitting startup to acquire it. Unexpected paths never gain
// custody merely because a later service observation finds them.
export const requireInstallerDatabaseCandidates = (
  archive: InstallerDatabaseCustody,
  expected: ReadonlyMap<string, InstallerDatabaseCandidate | null>,
  preparedOnly: boolean,
): void => {
  requireInstallerDatabaseRoot(archive);
  for (const original of archive.originals) {
    const candidate = expected.get(original.path);
    if (candidate === undefined || !expected.has(original.path)) {
      throw new TypeError(`installer database candidate custody unavailable: ${original.path}`);
    }
    requireInstallerDatabaseFile(original.path, candidate);
    const expectedDigest = candidate?.quiescedDigest ?? (preparedOnly ? original.digest : null);
    if (
      candidate !== null &&
      expectedDigest !== null &&
      installerDatabaseDigest(original.path, candidate) !== expectedDigest
    ) {
      throw new TypeError(`installer database candidate changed before admitted effects: ${original.path}`);
    }
  }
};

const requireInstallerDatabaseCompensationCandidate = (
  path: string,
  candidates: ReadonlyMap<string, InstallerDatabaseCandidate | null>,
  allowDisappearance: boolean,
): InstallerDatabaseFileIdentity | null => {
  const candidate = inspectInstallerDatabaseFile(path);
  const observed = candidates.get(path);
  if (
    !candidates.has(path) ||
    (candidate !== null && (observed === undefined || !sameInstallerDatabaseFile(candidate, observed))) ||
    (candidate === null && observed !== null && !allowDisappearance)
  ) {
    throw new TypeError(`ambiguous installer database candidate retained: ${path}`);
  }
  if (
    candidate !== null &&
    observed?.quiescedDigest !== undefined &&
    installerDatabaseDigest(path, candidate) !== observed.quiescedDigest
  ) {
    throw new TypeError(`ambiguous installer database candidate bytes retained: ${path}`);
  }
  return candidate;
};

export const requireUnarchivedInstallerDatabaseForRestart = (
  custody: InstallerDatabaseCustody,
  candidates: ReadonlyMap<string, InstallerDatabaseCandidate | null>,
  serviceStopped: boolean,
): void => {
  requireInstallerDatabaseRoot(custody);
  for (const original of custody.originals) {
    requireInstallerDatabaseCompensationCandidate(
      original.path,
      candidates,
      serviceStopped && original.path !== statePaths(custody.stateRoot).database,
    );
  }
};
