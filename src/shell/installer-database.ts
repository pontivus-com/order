import { Database } from "bun:sqlite";
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { canonicalJson } from "../core/canonical.ts";
import {
  type ArtifactRef,
  ArtifactRefSchema,
  type RunId,
  RunIdSchema,
  type Sha256,
  Sha256Schema,
  type WorkItem,
  type WorkItemId,
  WorkItemIdSchema,
  WorkItemSchemaIdSchema,
  WorkItemSchema,
  type WorkItemSourcePath,
  WorkItemSourcePathSchema,
} from "../core/contracts.ts";
import { legacyArtifactSelect } from "../installer/legacy-codecs.ts";
import { statePaths } from "./runtime.ts";
import {
  candidateReviewSchemaSql,
  configureDatabase,
  orderSourceColumnSql,
  parseRunEventRow,
  persistedJson,
  queryIntegerScalar,
  queryTextScalar,
  recordRow,
  requireV4ReviewSchema,
  requireV5ArtifactSchema,
  requireV6ProvenanceSchema,
  requireV7DecisionSchema,
  userVersion,
  verifyCapabilities,
  workItemDecisionsSchemaSql,
} from "./sqlite.ts";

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

// Invocation-local filesystem custody is independent of rollback-archive
// policy. A current v7 or absent database has no archive to restore.
export type InstallerDatabaseCustody = Readonly<{
  stateRoot: string;
  rootIdentity: InstallerDatabaseRootIdentity;
  suffix: string | null;
  originals: readonly Readonly<{
    path: string;
    identity: InstallerDatabaseFileIdentity | null;
    digest: string | null;
  }>[];
  preparedCandidates: ReadonlyMap<string, InstallerDatabaseFileIdentity>;
}>;

export type LegacyDatabaseArchive = InstallerDatabaseCustody &
  Readonly<{
    suffix: string;
    archiveDatabase: string;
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

const requireArchivedDatabaseOriginal = (path: string, original: LegacyDatabaseArchive["originals"][number]): void => {
  if (installerDatabaseDigest(path, original.identity) !== original.digest) {
    throw new TypeError(`installer database archive bytes changed: ${path}`);
  }
};

const orderDatabaseFiles = (path: string): readonly string[] => [path, `${path}-wal`, `${path}-shm`];

export const readLegacyWorkItemRepositoryRootsForInstall = (
  stateRoot: string,
  onIncompleteRestore: () => void = () => {},
): readonly string[] => {
  const originals = captureInstallerDatabaseOriginals(stateRoot, onIncompleteRestore);
  if (originals[0]?.identity === null) return [];

  // This query precedes archive preparation during legacy guided setup.
  // Opening the original directly, even readonly, can mutate its WAL index.
  return probeInstallerDatabase(
    stateRoot,
    originals,
    (database) => {
      const version = userVersion(database);
      if (version === 7 || version === 6 || version === 5 || version === 4 || version === 3 || version === 2) return [];
      if (version !== 1) {
        throw new TypeError(`unsupported Order SQLite schema version during update: ${version}`);
      }
      return database
        .query("SELECT DISTINCT repositoryRoot FROM workItems ORDER BY repositoryRoot;")
        .all()
        .map((row) => {
          const repositoryRoot = recordRow(row).repositoryRoot;
          if (typeof repositoryRoot !== "string" || !repositoryRoot.startsWith("/")) {
            throw new TypeError("legacy WorkItem repositoryRoot must be an absolute path");
          }
          return repositoryRoot;
        });
    },
    onIncompleteRestore,
  );
};

// Invocation-local filesystem boundary shared by prepare and restore.
// Production always uses the same filesystem operations; tests can fail an exact effect.
type InstallerDatabaseEffects = Readonly<{
  rename: typeof renameSync;
  copy: (source: number, target: number, sourcePath: string, targetPath: string) => void;
  unlink: typeof unlinkSync;
}>;
const installerDatabaseEffects: InstallerDatabaseEffects = {
  rename: renameSync,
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
  unlink: unlinkSync,
};

const copyInstallerDatabaseOriginal = (
  original: LegacyDatabaseArchive["originals"][number],
  from: string,
  to: string,
  effects: InstallerDatabaseEffects,
  onCreated: (identity: InstallerDatabaseFileIdentity) => void,
): void => {
  requireArchivedDatabaseOriginal(from, original);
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
      onCreated(targetIdentity);
      effects.copy(source, target, from, to);
    } finally {
      closeSync(target);
    }
  } finally {
    closeSync(source);
  }
  requireArchivedDatabaseOriginal(from, original);
  if (installerDatabaseDigest(to, targetIdentity) !== original.digest) {
    throw new TypeError(`installer database copy differs from original: ${to}`);
  }
};

const probeInstallerDatabase = <T>(
  stateRoot: string,
  originals: LegacyDatabaseArchive["originals"],
  read: (database: Database) => T,
  onIncompleteRestore: () => void,
): T => {
  let result: T;
  try {
    result = readIsolatedInstallerDatabase(stateRoot, originals, read);
  } catch (error) {
    const failures: unknown[] = [];
    for (const original of originals) {
      try {
        requireArchivedDatabaseOriginal(original.path, original);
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
    for (const original of originals) requireArchivedDatabaseOriginal(original.path, original);
  } catch (error) {
    onIncompleteRestore();
    throw error;
  }
  return result;
};

const readIsolatedInstallerDatabase = <T>(
  stateRoot: string,
  originals: LegacyDatabaseArchive["originals"],
  read: (database: Database) => T,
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
        copyInstallerDatabaseOriginal(original, original.path, paths[index]!, installerDatabaseEffects, () => {});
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

export const readArchivedInstallerDatabase = <T>(
  archive: LegacyDatabaseArchive,
  read: (database: Database) => T,
): T => {
  requireInstallerDatabaseRoot(archive);
  const files = archive.originals.map((file) => ({ ...file, path: file.path + archive.suffix }));
  if (files[0]?.path !== archive.archiveDatabase) throw new TypeError("installer archive primary path differs");
  const value = probeInstallerDatabase(archive.stateRoot, files, read, () => {});
  requireInstallerDatabaseRoot(archive);
  return value;
};

const captureInstallerDatabaseOriginals = (
  stateRoot: string,
  onIncompleteRestore: () => void,
): LegacyDatabaseArchive["originals"] => {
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

/** Preflight the exact isolated copy before guided setup publishes configuration. */
export const inspectDatabaseForInstall = (
  stateRoot: string,
  onIncompleteRestore: () => void,
  inspectV5?: (database: Database) => void,
): number | null => {
  const originals = captureInstallerDatabaseOriginals(stateRoot, onIncompleteRestore);
  if (originals[0]?.identity === null) return null;
  return probeInstallerDatabase(
    stateRoot,
    originals,
    (database) => {
      const version = userVersion(database);
      if (![1, 2, 3, 4, 5, 6, 7].includes(version)) throw new TypeError("unsupported SQLite version " + version);
      if (version >= 2) {
        for (const row of database.query("SELECT workItemId, schemaId FROM workItemSources").all()) {
          const source = recordRow(row);
          if (!WorkItemSchemaIdSchema.safeParse(source.schemaId).success)
            throw new TypeError(
              `WorkItem ${source.workItemId} requires standalone scripts/convert-work-items.ts before installation`,
            );
        }
      }
      if (version === 7) requireV7DecisionSchema(database);
      if (
        version === 1 &&
        database.query("SELECT name FROM sqlite_master WHERE type='table' AND name='runs'").get() &&
        database.query("SELECT 1 FROM runs LIMIT 1").get()
      )
        throw new TypeError("archive-only SQLite v1 contains Runs without a supported conversion");
      if (version === 5 && inspectV5) {
        requireV5ArtifactSchema(database);
        inspectV5(database);
      }
      return version;
    },
    onIncompleteRestore,
  );
};

export const prepareOrderDatabaseForInstall = (
  stateRoot: string,
  onIncompleteRestore: () => void = () => {},
  effects: InstallerDatabaseEffects = installerDatabaseEffects,
  onUnarchived: (custody: InstallerDatabaseCustody) => void = () => {},
): LegacyDatabaseArchive | null => {
  const path = statePaths(stateRoot).database;
  // A missing state root has no database to archive. A dangling or
  // uninspectable root must not be misclassified as proven absence.
  if (lstatSync(stateRoot, { throwIfNoEntry: false }) === undefined) return null;
  let rootIdentity: InstallerDatabaseRootIdentity;
  try {
    rootIdentity = installerDatabaseRootIdentity(stateRoot);
  } catch (error) {
    onIncompleteRestore();
    throw error;
  }
  const originals = captureInstallerDatabaseOriginals(stateRoot, onIncompleteRestore);
  const version =
    originals[0]?.identity === null
      ? null
      : probeInstallerDatabase(stateRoot, originals, userVersion, onIncompleteRestore);
  try {
    const current = installerDatabaseRootIdentity(stateRoot);
    if (current.canonicalPath !== rootIdentity.canonicalPath || !sameInstallerDatabaseFile(current, rootIdentity)) {
      throw new TypeError(`installer database state root changed during preparation: ${stateRoot}`);
    }
  } catch (error) {
    onIncompleteRestore();
    throw error;
  }
  if (version === null || version === 7) {
    const preparedCandidates = new Map<string, InstallerDatabaseFileIdentity>();
    for (const original of originals) {
      if (original.identity !== null) preparedCandidates.set(original.path, original.identity);
    }
    const custody: InstallerDatabaseCustody = {
      stateRoot,
      rootIdentity,
      suffix: null,
      originals,
      preparedCandidates,
    };
    onUnarchived(custody);
    try {
      requireInstallerDatabaseCandidates(custody, observeInstallerDatabaseCandidates(custody, false), true);
    } catch (error) {
      onIncompleteRestore();
      throw error;
    }
    return null;
  }
  if (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5 && version !== 6) {
    throw new TypeError(`unsupported Order SQLite schema version during update: ${version}`);
  }

  const suffix = `.legacy-v${version}.${crypto.randomUUID()}`;
  const moved: LegacyDatabaseArchive["originals"][number][] = [];
  const copies = new Map<string, InstallerDatabaseFileIdentity>();
  const archive: LegacyDatabaseArchive = {
    stateRoot,
    rootIdentity,
    suffix,
    archiveDatabase: path + suffix,
    originals,
    preparedCandidates: copies,
  };
  try {
    for (const original of originals) {
      requireInstallerDatabaseRoot(archive);
      requireArchivedDatabaseOriginal(original.path, original);
      requireInstallerDatabaseFile(original.path + suffix, null);
      if (original.identity === null) continue;
      effects.rename(original.path, original.path + suffix);
      moved.push(original);
    }
    if (version === 2 || version === 3 || version === 4 || version === 5 || version === 6) {
      for (const original of moved) {
        requireInstallerDatabaseRoot(archive);
        copyInstallerDatabaseOriginal(original, original.path + suffix, original.path, effects, (identity) => {
          copies.set(original.path, identity);
        });
      }
    }
    requireInstallerDatabaseCandidates(archive, observeInstallerDatabaseCandidates(archive, false), true);
  } catch (error) {
    const failures: unknown[] = [];
    for (const original of [...moved].reverse()) {
      try {
        // Never destroy a candidate unless the exact archived original survives.
        requireInstallerDatabaseRoot(archive);
        requireArchivedDatabaseOriginal(original.path + suffix, original);
        const candidate = inspectInstallerDatabaseFile(original.path);
        if (candidate !== null) {
          const owned = copies.get(original.path);
          if (owned === undefined || !sameInstallerDatabaseFile(candidate, owned)) {
            throw new TypeError(`ambiguous installer database candidate retained: ${original.path}`);
          }
        }
        effects.rename(original.path + suffix, original.path);
        requireArchivedDatabaseOriginal(original.path, original);
      } catch (failure) {
        failures.push(
          new Error(
            "database compensation incomplete at " +
              original.path +
              "; archive path: " +
              original.path +
              suffix +
              "; " +
              String(failure),
            { cause: failure },
          ),
        );
      }
    }
    // Paths not moved by this invocation must still match their pre-effect
    // original membership; a failed precondition is not proof of restoration.
    for (const original of originals) {
      if (moved.includes(original)) continue;
      try {
        requireInstallerDatabaseRoot(archive);
        requireArchivedDatabaseOriginal(original.path, original);
      } catch (failure) {
        failures.push(
          new Error(`untouched database path cannot be proven: ${original.path}; ${String(failure)}`, {
            cause: failure,
          }),
        );
      }
    }
    if (failures.length > 0) {
      onIncompleteRestore();
      throw new AggregateError(
        [error, ...failures],
        "installer database prepare failed: " +
          String(error) +
          "; incomplete restoration at " +
          failures.map(String).join("; "),
      );
    }
    throw error;
  }
  return archive;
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
      // The v2 copy and any primary established by a previous admitted
      // writer must remain the same object. Only the initial absent primary
      // and WAL/SHM may evolve under the admitted maintenance writer.
      if (original.path === statePaths(archive.stateRoot).database) {
        const expectedPrimary = priorCandidates === undefined ? prepared : (priorCandidates.get(original.path) ?? null);
        if (expectedPrimary !== null && !sameInstallerDatabaseFile(candidate, expectedPrimary)) continue;
      }
      if (
        archive.suffix !== null &&
        candidate !== null &&
        archive.originals.some(
          (entry) => entry.identity !== null && sameInstallerDatabaseFile(candidate, entry.identity),
        )
      )
        continue;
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
// permitting migration or startup to acquire it. Unexpected paths never gain
// custody merely because a later service observation finds them.
export const requireInstallerDatabaseCandidates = (
  archive: InstallerDatabaseCustody,
  expected: ReadonlyMap<string, InstallerDatabaseCandidate | null>,
  preparedOnly: boolean,
): void => {
  requireInstallerDatabaseRoot(archive);
  for (const original of archive.originals) {
    if (archive.suffix !== null) requireArchivedDatabaseOriginal(original.path + archive.suffix, original);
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

// The same post-quiescence custody test protects both destructive legacy
// compensation and non-mutating v4/fresh restart admission.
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
  if (custody.suffix !== null) throw new TypeError("expected unarchived installer database custody");
  requireInstallerDatabaseRoot(custody);
  for (const original of custody.originals) {
    requireInstallerDatabaseCompensationCandidate(
      original.path,
      candidates,
      serviceStopped && original.path !== statePaths(custody.stateRoot).database,
    );
  }
};

export const restoreOrderDatabaseAfterFailedInstall = (
  archive: LegacyDatabaseArchive,
  effects: InstallerDatabaseEffects = installerDatabaseEffects,
  // Existing direct callers own the entire quiesced prepare/use/restore sequence.
  candidates = observeInstallerDatabaseCandidates(archive, true),
  allowSidecarDisappearance = true,
): void => {
  requireInstallerDatabaseRoot(archive);
  const expectedPaths = orderDatabaseFiles(statePaths(archive.stateRoot).database);
  if (
    archive.originals.length !== expectedPaths.length ||
    expectedPaths.some((path, index) => archive.originals[index]?.path !== path)
  ) {
    throw new TypeError("installer database archive membership is inconsistent");
  }
  const failures: unknown[] = [];
  for (const original of [...archive.originals].reverse()) {
    const archived = original.path + archive.suffix;
    try {
      requireInstallerDatabaseRoot(archive);
      requireArchivedDatabaseOriginal(archived, original);
      const candidate = requireInstallerDatabaseCompensationCandidate(
        original.path,
        candidates,
        allowSidecarDisappearance && original.path !== expectedPaths[0],
      );
      // A previously observed WAL/SHM may disappear on verified service stop.
      if (original.identity === null) {
        if (candidate !== null) effects.unlink(original.path);
        requireInstallerDatabaseFile(original.path, null);
      } else {
        // Atomic replacement keeps the archived original available until
        // the restore succeeds; a missing archive never deletes a candidate.
        effects.rename(archived, original.path);
        requireArchivedDatabaseOriginal(original.path, original);
      }
    } catch (error) {
      failures.push(
        new Error(`database restoration incomplete at ${original.path}; archive path: ${archived}; ${String(error)}`, {
          cause: error,
        }),
      );
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, `installer database restoration incomplete: ${failures.map(String).join("; ")}`);
  }
};

export const readOrderV2MigrationStateForInstall = (
  stateRoot: string,
): readonly (readonly [WorkItem, readonly ArtifactRef[]])[] => {
  const path = statePaths(stateRoot).database;
  if (!existsSync(path)) return [];
  const database = new Database(path, { readonly: true, create: false, strict: true });
  try {
    if (userVersion(database) !== 2) return [];
    const executionWorkItems = queryIntegerScalar(
      database,
      "SELECT count(*) AS value FROM workItems WHERE stage='EXECUTION';",
      "value",
    );
    const runningTasks = queryIntegerScalar(
      database,
      "SELECT count(*) AS value FROM executionTasks WHERE state='RUNNING';",
      "value",
    );
    const activePostSignoffRuns = queryIntegerScalar(
      database,
      "SELECT count(*) AS value FROM runs WHERE executionTaskId IS NOT NULL AND status IN ('RUNNING','WAITING_FOR_INPUT');",
      "value",
    );
    if (executionWorkItems !== 0 || runningTasks !== 0 || activePostSignoffRuns !== 0) {
      throw new TypeError("v2→v3 migration is prohibited while post-signoff execution is active");
    }
    const legacyWorkItemSelect = `SELECT w.id, w.projectId, w.repositoryRoot, w.title, w.origin,
              s.schemaId, s.sourcePath, s.sourceSha256, s.derivedFromWorkItemId,
              w.stage, w.status, w.outcome, w.concernIdsJson, w.createdAt
       FROM workItems w
       JOIN workItemSources s ON s.workItemId = w.id`;
    const workItems = database
      .query(`${legacyWorkItemSelect} ORDER BY createdAt, id;`)
      .all()
      .map((row) => {
        const value = recordRow(row);
        const { concernIdsJson, ...fields } = value;
        return WorkItemSchema.parse({
          ...fields,
          concernIds: persistedJson(concernIdsJson),
          archived: false,
        });
      });
    return workItems.map((workItem) => {
      const artifactsById = new Map(
        database
          .query(`${legacyArtifactSelect} WHERE workItemId=?1;`)
          .all(workItem.id)
          .map((row) => ArtifactRefSchema.parse(row))
          .map((artifact) => [artifact.id, artifact] as const),
      );
      const current: ArtifactRef[] = [];
      for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"] as const) {
        const runRow = database
          .query(
            "SELECT id FROM runs WHERE workItemId=?1 AND role='STAGE' AND stage=?2 ORDER BY startedAt DESC, attempt DESC, id DESC LIMIT 1;",
          )
          .get(workItem.id, stage);
        if (runRow === null) continue;
        const runId = RunIdSchema.parse(recordRow(runRow).id);
        const events = database
          .query("SELECT id, runId, sequence, occurredAt, eventJson FROM runEvents WHERE runId=?1 ORDER BY sequence;")
          .all(runId)
          .map(parseRunEventRow);
        const conformance = events.findLast(
          (event) => event.event.tag === "CONFORMANCE_PASSED" && event.event.stage === stage,
        );
        if (conformance?.event.tag !== "CONFORMANCE_PASSED") continue;
        for (const artifactId of conformance.event.outputArtifactRefIds) {
          const artifact = artifactsById.get(artifactId);
          if (artifact !== undefined && artifact.role === stage) current.push(artifact);
        }
      }
      return [workItem, current] as const;
    });
  } finally {
    database.close();
  }
};

export const migrateOrderDatabaseV2ToV3 = (
  stateRoot: string,
  sourcePaths: ReadonlyMap<WorkItemId, WorkItemSourcePath>,
  archivedById: ReadonlyMap<WorkItemId, boolean>,
): void => {
  const path = statePaths(stateRoot).database;
  if (!existsSync(path)) return;
  const database = new Database(path, { create: false, strict: true });
  try {
    configureDatabase(database);
    const version = userVersion(database);
    if (version === 3) return;
    if (version !== 2) {
      throw new TypeError(`v2→v3 migration requires SQLite user_version=2; found ${version}`);
    }

    const executionWorkItems = queryIntegerScalar(
      database,
      "SELECT count(*) AS value FROM workItems WHERE stage='EXECUTION';",
      "value",
    );
    const runningTasks = queryIntegerScalar(
      database,
      "SELECT count(*) AS value FROM executionTasks WHERE state='RUNNING';",
      "value",
    );
    const activePostSignoffRuns = queryIntegerScalar(
      database,
      "SELECT count(*) AS value FROM runs WHERE executionTaskId IS NOT NULL AND status IN ('RUNNING','WAITING_FOR_INPUT');",
      "value",
    );
    if (executionWorkItems !== 0 || runningTasks !== 0 || activePostSignoffRuns !== 0) {
      throw new TypeError("v2→v3 migration is prohibited while post-signoff execution is active");
    }

    const workItemIds = database
      .query("SELECT id FROM workItems ORDER BY id;")
      .all()
      .map((row) => WorkItemIdSchema.parse(recordRow(row).id));
    if (sourcePaths.size !== workItemIds.length || workItemIds.some((id) => !sourcePaths.has(id))) {
      throw new TypeError("v2→v3 migration source-path map must cover every WorkItem exactly");
    }
    if (archivedById.size !== workItemIds.length || workItemIds.some((id) => !archivedById.has(id))) {
      throw new TypeError("v2→v3 migration archive-state map must cover every WorkItem exactly");
    }

    database.transaction(() => {
      database.exec("ALTER TABLE workItems ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1));");
      database.exec(`
        CREATE TABLE workItemSources_v3 (
          workItemId TEXT PRIMARY KEY REFERENCES workItems(id),
          schemaId TEXT NOT NULL,
          sourcePath TEXT NOT NULL,
          sourceSha256 TEXT NOT NULL,
          derivedFromWorkItemId TEXT
        ) STRICT;
        INSERT INTO workItemSources_v3(workItemId, schemaId, sourcePath, sourceSha256, derivedFromWorkItemId)
          SELECT workItemId, schemaId, sourcePath, sourceSha256, derivedFromWorkItemId FROM workItemSources;
        DROP TABLE workItemSources;
        ALTER TABLE workItemSources_v3 RENAME TO workItemSources;
      `);
      for (const id of workItemIds) {
        database
          .query("UPDATE workItemSources SET sourcePath=?2 WHERE workItemId=?1;")
          .run(id, WorkItemSourcePathSchema.parse(sourcePaths.get(id)));
        database.query("UPDATE workItems SET archived=?2 WHERE id=?1;").run(id, archivedById.get(id) === true ? 1 : 0);
      }
      database.exec(`
        UPDATE workItems
        SET stage='R1', status='ACTIVE', outcome=NULL
        WHERE stage NOT IN ('IDEA','COMPLETE');
      `);
      database.exec("PRAGMA user_version = 3;");
    })();

    if (userVersion(database) !== 3) {
      throw new TypeError("Order SQLite v2→v3 migration did not set user_version=3");
    }
  } finally {
    database.close();
  }
};

// Installer-only v3→v4 migration. Existing archive/copy custody remains the
// sole owner of original bytes; never migrate the only original database.
export const migrateOrderDatabaseV3ToV4 = (
  archive: LegacyDatabaseArchive,
  candidates: ReadonlyMap<string, InstallerDatabaseCandidate | null>,
): void => {
  const path = statePaths(archive.stateRoot).database;
  if (
    !archive.preparedCandidates.has(path) ||
    (!archive.suffix.startsWith(".legacy-v2.") && !archive.suffix.startsWith(".legacy-v3."))
  ) {
    throw new TypeError("v3→v4 requires an archived original and verified migration candidate");
  }
  requireInstallerDatabaseCandidates(archive, candidates, false);
  const database = new Database(path, { create: false, strict: true });
  try {
    configureDatabase(database);
    verifyCapabilities(database);
    if (userVersion(database) !== 3) throw new TypeError("v3→v4 requires exact schema version 3");
    const originalTables = database
      .query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;")
      .all()
      .map((row) => recordRow(row).name);
    if (
      originalTables.some((name) => typeof name !== "string") ||
      ![
        "workItems",
        "workItemSources",
        "artifactRefs",
        "artifactDependencies",
        "approvals",
        "executionTasks",
        "runs",
        "runEvents",
      ].every((name) => originalTables.includes(name)) ||
      originalTables.includes("candidateReviewEvents")
    )
      throw new TypeError("v3 schema table membership is inconsistent");
    // All old table rows, not merely counts, must be identical inside the
    // additive schema transaction. No historical completion is synthesized.
    const snapshot = (): string =>
      canonicalJson(
        originalTables.map((name) => {
          if (typeof name !== "string") throw new TypeError("invalid table name");
          const quoted = `"${name.replaceAll('"', '""')}"`;
          const rows = database
            .query(`SELECT * FROM ${quoted}`)
            .all()
            .map((row) => canonicalJson(recordRow(row)))
            .sort();
          return [name, rows];
        }),
      );
    database.transaction(() => {
      const before = snapshot();
      database.exec(candidateReviewSchemaSql);
      requireV4ReviewSchema(database);
      if (snapshot() !== before) throw new TypeError("v3→v4 altered historical rows");
      if (
        database.query("PRAGMA foreign_key_check;").all().length !== 0 ||
        queryTextScalar(database, "PRAGMA integrity_check;", "integrity_check") !== "ok"
      ) {
        throw new TypeError("v3→v4 integrity verification failed");
      }
      database.exec("PRAGMA user_version = 4;");
      if (userVersion(database) !== 4) throw new TypeError("v3→v4 failed to establish schema version");
    })();
  } finally {
    database.close();
  }
};

// Additive migration of a candidate under the existing archive custody.
export const migrateOrderDatabaseV4ToV5 = (
  archive: LegacyDatabaseArchive,
  candidates: ReadonlyMap<string, InstallerDatabaseCandidate | null>,
): void => {
  const path = statePaths(archive.stateRoot).database;
  if (
    !archive.preparedCandidates.has(path) ||
    ![".legacy-v2.", ".legacy-v3.", ".legacy-v4."].some((prefix) => archive.suffix.startsWith(prefix))
  )
    throw new TypeError("v4→v5 requires archived original and verified migration candidate");
  requireInstallerDatabaseCandidates(archive, candidates, false);
  const database = new Database(path, { create: false, strict: true });
  try {
    configureDatabase(database);
    verifyCapabilities(database);
    if (userVersion(database) !== 4) throw new TypeError("v4→v5 requires exact schema version 4");
    requireV4ReviewSchema(database);
    const tables = database
      .query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;")
      .all()
      .map((row) => recordRow(row).name);
    if (
      tables.some((name) => typeof name !== "string") ||
      ![
        "workItems",
        "workItemSources",
        "artifactRefs",
        "artifactDependencies",
        "approvals",
        "executionTasks",
        "runs",
        "runEvents",
        "candidateReviewEvents",
      ].every((name) => tables.includes(name))
    )
      throw new TypeError("v4 schema table membership is inconsistent");
    const snapshot = (): string =>
      canonicalJson(
        tables.map((name) => {
          if (typeof name !== "string") throw new TypeError("invalid table name");
          const statement =
            name === "artifactRefs" ? legacyArtifactSelect : `SELECT * FROM "${name.replaceAll('"', '""')}"`;
          return [
            name,
            database
              .query(statement)
              .all()
              .map((row) => canonicalJson(recordRow(row)))
              .sort(),
          ];
        }),
      );
    database.transaction(() => {
      const before = snapshot();
      database.exec(`ALTER TABLE artifactRefs ADD COLUMN ${orderSourceColumnSql};`);
      requireV5ArtifactSchema(database);
      if (
        snapshot() !== before ||
        database.query("SELECT id FROM artifactRefs WHERE orderSourceJson IS NOT NULL;").all().length !== 0
      )
        throw new TypeError("v4→v5 changed historical row projections");
      if (
        database.query("PRAGMA foreign_key_check;").all().length !== 0 ||
        queryTextScalar(database, "PRAGMA integrity_check;", "integrity_check") !== "ok"
      )
        throw new TypeError("v4→v5 integrity verification failed");
      database.exec("PRAGMA user_version = 5;");
      if (userVersion(database) !== 5) throw new TypeError("v4→v5 failed to establish schema version");
    })();
  } finally {
    database.close();
  }
};

// Stopped-only v5→v6 migration. The historical SHA anchor is written against
// the exact Run row; Run, RunEvent and Approval identity is never rewritten.
// The archive/copy custody remains the sole owner of original bytes.
const legacyRunSelect =
  "SELECT id, workItemId, executionTaskId, stage, mode, role, triggerEventId, status, attempt, baselineCommit, contextHash, providerSessionId, terminalClassification, startedAt, endedAt FROM runs";

export const migrateOrderDatabaseV5ToV6 = (
  archive: LegacyDatabaseArchive,
  candidates: ReadonlyMap<string, InstallerDatabaseCandidate | null>,
  convert: (database: Database) => ReadonlyMap<RunId, Sha256>,
): void => {
  const path = statePaths(archive.stateRoot).database;
  if (
    !archive.preparedCandidates.has(path) ||
    ![".legacy-v2.", ".legacy-v3.", ".legacy-v4.", ".legacy-v5."].some((prefix) => archive.suffix.startsWith(prefix))
  )
    throw new TypeError("v5→v6 requires archived original and verified migration candidate");
  requireInstallerDatabaseCandidates(archive, candidates, false);
  const database = new Database(path, { create: false, strict: true });
  try {
    configureDatabase(database);
    verifyCapabilities(database);
    if (userVersion(database) !== 5) throw new TypeError("v5→v6 requires exact schema version 5");
    requireV5ArtifactSchema(database);
    const tables = database
      .query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;")
      .all()
      .map((row) => recordRow(row).name);
    if (
      tables.some((name) => typeof name !== "string") ||
      ![
        "workItems",
        "workItemSources",
        "artifactRefs",
        "artifactDependencies",
        "approvals",
        "executionTasks",
        "runs",
        "runEvents",
        "candidateReviewEvents",
      ].every((name) => tables.includes(name))
    )
      throw new TypeError("v5 schema table membership is inconsistent");
    const snapshot = (): string =>
      canonicalJson(
        tables.map((name) => {
          if (typeof name !== "string") throw new TypeError("invalid table name");
          const statement =
            name === "artifactRefs"
              ? legacyArtifactSelect
              : name === "runs"
                ? legacyRunSelect
                : `SELECT * FROM "${name.replaceAll('"', '""')}"`;
          return [
            name,
            database
              .query(statement)
              .all()
              .map((row) => canonicalJson(recordRow(row)))
              .sort(),
          ];
        }),
      );
    database.transaction(() => {
      const before = snapshot();
      const provenance = convert(database);
      database.exec("ALTER TABLE runs ADD COLUMN historicalProvenanceSha256 TEXT NULL;");
      requireV6ProvenanceSchema(database);
      // Prepare only after the column exists: a genuine v5 database has no
      // historicalProvenanceSha256 column at the time this statement is bound.
      const update = database.query(
        "UPDATE runs SET historicalProvenanceSha256=?2 WHERE id=?1 AND historicalProvenanceSha256 IS NULL;",
      );
      for (const [runId, provenanceSha] of provenance) {
        const id = RunIdSchema.parse(runId);
        const sha = Sha256Schema.parse(provenanceSha);
        update.run(id, sha);
        const observed = database.query("SELECT historicalProvenanceSha256 FROM runs WHERE id=?1;").get(id);
        if (recordRow(observed ?? {}).historicalProvenanceSha256 !== sha) {
          throw new TypeError(`v5→v6 historical SHA anchor was not materialized for Run ${id}`);
        }
      }
      if (snapshot() !== before) throw new TypeError("v5→v6 changed historical row projections");
      if (
        database.query("PRAGMA foreign_key_check;").all().length !== 0 ||
        queryTextScalar(database, "PRAGMA integrity_check;", "integrity_check") !== "ok"
      )
        throw new TypeError("v5→v6 integrity verification failed");
      database.exec("PRAGMA user_version = 6;");
      if (userVersion(database) !== 6) throw new TypeError("v5→v6 failed to establish schema version");
    })();
  } finally {
    database.close();
  }
};

/** Stopped-only additive migration; old authority and Run evidence remain byte-identical. */
export const migrateOrderDatabaseV6ToV7 = (
  archive: LegacyDatabaseArchive,
  candidates: ReadonlyMap<string, InstallerDatabaseCandidate | null>,
): void => {
  const path = statePaths(archive.stateRoot).database;
  if (!archive.preparedCandidates.has(path))
    throw new TypeError("v6→v7 requires archived original and verified migration candidate");
  requireInstallerDatabaseCandidates(archive, candidates, false);
  const database = new Database(path, { create: false, strict: true });
  try {
    configureDatabase(database);
    verifyCapabilities(database);
    if (userVersion(database) !== 6) throw new TypeError("v6→v7 requires exact schema version 6");
    requireV4ReviewSchema(database);
    requireV5ArtifactSchema(database);
    requireV6ProvenanceSchema(database);
    const tables = database
      .query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;")
      .all()
      .map((row) => recordRow(row).name);
    if (tables.some((name) => typeof name !== "string") || tables.includes("workItemDecisions"))
      throw new TypeError("v6 schema table membership is inconsistent");
    const snapshot = (): string =>
      canonicalJson(
        tables.map((name) => {
          if (typeof name !== "string") throw new TypeError("invalid table name");
          return [
            name,
            database
              .query(`SELECT * FROM "${name.replaceAll('"', '""')}"`)
              .all()
              .map((row) => canonicalJson(recordRow(row)))
              .sort(),
          ];
        }),
      );
    database.transaction(() => {
      const before = snapshot();
      database.exec(workItemDecisionsSchemaSql);
      requireV7DecisionSchema(database);
      if (snapshot() !== before) throw new TypeError("v6→v7 changed historical rows");
      if (
        database.query("PRAGMA foreign_key_check;").all().length !== 0 ||
        queryTextScalar(database, "PRAGMA integrity_check;", "integrity_check") !== "ok"
      )
        throw new TypeError("v6→v7 integrity verification failed");
      database.exec("PRAGMA user_version = 7;");
      if (userVersion(database) !== 7) throw new TypeError("v6→v7 failed to establish schema version");
    })();
  } finally {
    database.close();
  }
};
