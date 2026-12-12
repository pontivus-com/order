// The single stopped-only conversion/custody owner. Every historical decode,
// canonicalization, adoption projection and old-format write lives here. The
// module is loaded only by the installer; no ordinary CLI/setup entrypoint has
// a transitive import path to it. It reuses the shell installer's snapshot,
// SQLite, file and manifest owners rather than introducing a second writer.

import { Database } from "bun:sqlite";
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
} from "node:fs";
import { isAbsolute, join, normalize, relative, sep } from "node:path";

import { canonicalJson } from "../core/canonical.ts";
import { canonicalAbsolutePathIsWithinRoot } from "../core/governance.ts";
import { duplicateWorkItemSourceIds, workItemDocumentPath } from "../core/work-item-source.ts";
import {
  type AgentInstructionsConfigV3,
  type OpenCodeModelRef,
  OpenCodeModelRefSchema,
  type OrderConfigV5,
  OrderConfigV5Schema,
  type RepositoryPath,
  type RunId,
  RunIdSchema,
  type Sha256,
  Sha256Schema,
  type WorkItemId,
  type WorkItemSourcePath,
} from "../core/contracts.ts";
import {
  type AgentInstructionsConfig,
  AgentInstructionsConfigV3Schema,
  type HistoricalOrderConfig,
  HistoricalOrderConfigSchema,
  InstructionBindingReferenceSchema,
  type LegacyOrderConfigV2,
  LegacyOrderConfigV2Schema,
  type LegacyOrderConfigV3,
  LegacyOrderConfigV3Schema,
  type LegacyPredecessorConfigV1,
  LegacyPredecessorConfigV1Schema,
  type OrderConfig,
  OrderConfigSchema,
} from "./legacy-codecs.ts";
import { type InstallerConfigPublication, type InstallerConfigSnapshot, readOrderConfig } from "../shell/config.ts";
import {
  type InstallerManifestCustody,
  type InstallerManifestEffects,
  loadConfiguredProjects,
  prepareProjectRootForInstall,
} from "../shell/project.ts";
import { createWorkingTreeFileExclusive, readWorkingTreeFile } from "../shell/repository.ts";
import { ensureSupportedStateRoot, sha256, sha256Text } from "../shell/runtime.ts";
import {
  type InstallerDatabaseCustody,
  type LegacyDatabaseArchive,
  migrateOrderDatabaseV5ToV6,
  readOrderV2MigrationStateForInstall,
} from "../shell/installer-database.ts";
import { recordRow } from "../shell/sqlite.ts";
import { readWorkItemArchived, type ParsedWorkItemSource, readWorkItemSource } from "../shell/work-item-source.ts";

// --- Pure historical config canonicalization (installer-tool-only) ---

const asErrorCode = (error: unknown): string | null =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : null;

const canonicalDirectory = (value: string): string => {
  const canonical = realpathSync(value);
  if (!statSync(canonical).isDirectory()) throw new TypeError(`configured root is not a directory: ${value}`);
  return canonical;
};

const canonicalRoots = (values: readonly string[], requireNonEmpty: boolean): readonly string[] => {
  const roots = [...new Set(values.map(canonicalDirectory))].sort();
  if (requireNonEmpty && roots.length === 0) throw new TypeError("at least one repository root is required");
  return roots;
};

const canonicalStoredPath = (value: string): string => {
  const canonical = normalize(value);
  if (!canonical.startsWith("/") || canonical !== value) {
    throw new TypeError(`configured root must use canonical absolute path syntax: ${value}`);
  }
  return value;
};

const storedRoots = (values: readonly string[]): readonly string[] => {
  const roots = values.map(canonicalStoredPath);
  if (new Set(roots).size !== roots.length) throw new TypeError("configured roots must be unique");
  return roots;
};

const rootsOverlap = (left: string, right: string): boolean =>
  canonicalAbsolutePathIsWithinRoot(left, right) || canonicalAbsolutePathIsWithinRoot(right, left);

const assertDisjointRoots = (
  repositoryRoots: readonly string[],
  referenceRoots: readonly string[],
  stateRoot?: string,
): void => {
  const groups = [
    ...repositoryRoots.map((root) => ["target repository", root] as const),
    ...referenceRoots.map((root) => ["reference root", root] as const),
    ...(stateRoot === undefined ? [] : [["state root", stateRoot] as const]),
  ];
  for (let left = 0; left < groups.length; left += 1) {
    for (let right = left + 1; right < groups.length; right += 1) {
      const a = groups[left]!;
      const b = groups[right]!;
      if (rootsOverlap(a[1], b[1])) {
        throw new TypeError(`${a[0]} and ${b[0]} must be path-disjoint: ${a[1]} / ${b[1]}`);
      }
    }
  }
};

const assertLegacyStateRootDisjoint = (
  config: Readonly<{ repositoryRoots: readonly string[]; referenceRoots: readonly string[] }>,
  stateRoot: string,
): void => assertDisjointRoots(config.repositoryRoots, config.referenceRoots, realpathSync(stateRoot));

export const canonicalLegacyOrderConfig = (value: unknown): LegacyPredecessorConfigV1 => {
  const parsed = LegacyPredecessorConfigV1Schema.parse(value);
  const canonical = LegacyPredecessorConfigV1Schema.parse({
    version: 1,
    model: OpenCodeModelRefSchema.parse(parsed.model),
    repositoryRoots: canonicalRoots(parsed.repositoryRoots, true),
    referenceRoots: canonicalRoots(parsed.referenceRoots, false),
  });
  if (JSON.stringify(canonical) !== JSON.stringify(parsed)) {
    throw new TypeError("legacy config.json roots must remain canonical realpaths");
  }
  return canonical;
};

export const canonicalLegacyOrderConfigV4 = (stateRoot: string, value: unknown): OrderConfig => {
  const parsed = OrderConfigSchema.parse(value);
  const canonical = OrderConfigSchema.parse({
    version: 4,
    model: parsed.model,
    repositoryRoots: storedRoots(parsed.repositoryRoots),
    referenceRoots: storedRoots(parsed.referenceRoots),
  });
  assertLegacyStateRootDisjoint(canonical, stateRoot);
  if (JSON.stringify(canonical) !== JSON.stringify(parsed)) {
    throw new TypeError("config.json must preserve canonical stored path identities");
  }
  return canonical;
};

export const canonicalLegacyOrderConfigV3 = (stateRoot: string, value: unknown): LegacyOrderConfigV3 => {
  const parsed = LegacyOrderConfigV3Schema.parse(value);
  const canonical = LegacyOrderConfigV3Schema.parse({
    version: 3,
    model: OpenCodeModelRefSchema.parse(parsed.model),
    repositoryRoots: storedRoots(parsed.repositoryRoots),
    referenceRoots: storedRoots(parsed.referenceRoots),
  });
  assertLegacyStateRootDisjoint(canonical, stateRoot);
  if (JSON.stringify(canonical) !== JSON.stringify(parsed)) {
    throw new TypeError("legacy v3 config.json must preserve canonical stored path identities");
  }
  return canonical;
};

export const canonicalLegacyOrderConfigV2 = (stateRoot: string, value: unknown): LegacyOrderConfigV2 => {
  const parsed = LegacyOrderConfigV2Schema.parse(value);
  const targets = canonicalRoots(parsed.repositoryRoots, true);
  const references = canonicalRoots(parsed.referenceRoots, false);
  const sourceRoot = canonicalDirectory(parsed.workItemRoot);
  assertDisjointRoots(targets, references);
  const canonicalStateRoot = realpathSync(stateRoot);
  for (const root of [...targets, ...references, sourceRoot]) {
    if (rootsOverlap(root, canonicalStateRoot)) {
      throw new TypeError("legacy config.json roots must remain disjoint from state root");
    }
  }
  const canonical = LegacyOrderConfigV2Schema.parse({
    version: 2,
    model: OpenCodeModelRefSchema.parse(parsed.model),
    repositoryRoots: targets,
    referenceRoots: references,
    workItemRoot: sourceRoot,
  });
  if (JSON.stringify(canonical) !== JSON.stringify(parsed)) {
    throw new TypeError("legacy v2 config.json roots must remain canonical realpaths");
  }
  return canonical;
};

const statePathsConfig = (stateRoot: string): string => join(stateRoot, "config.json");

const readSnapshotOriginalConfigBytes = (stateRoot: string, snapshot: InstallerConfigSnapshot): Uint8Array | null => {
  const target = statePathsConfig(stateRoot);
  if (snapshot.target !== target) throw new TypeError("installer config snapshot belongs to another state root");
  const entry = lstatSync(target, { bigint: true, throwIfNoEntry: false });
  if (snapshot.original === null) {
    if (entry !== undefined) throw new TypeError(`installer config snapshot original is absent: ${target}`);
    return null;
  }
  if (entry === undefined || !entry.isFile()) {
    throw new TypeError(`installer config snapshot original is missing: ${target}`);
  }
  if (entry.dev !== snapshot.original.device || entry.ino !== snapshot.original.inode) {
    throw new TypeError(`installer config snapshot identity changed: ${target}`);
  }
  const descriptor = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(descriptor, { bigint: true });
    if (before.dev !== snapshot.original.device || before.ino !== snapshot.original.inode) {
      throw new TypeError(`installer config snapshot identity changed during read: ${target}`);
    }
    const bytes = new Uint8Array(readFileSync(descriptor));
    if (sha256(bytes) !== snapshot.original.sha256) {
      throw new TypeError(`installer config snapshot bytes changed: ${target}`);
    }
    return bytes;
  } finally {
    closeSync(descriptor);
  }
};

export const readOrderConfigForUpgrade = (stateRoot: string, admittedBytes?: Uint8Array): HistoricalOrderConfig => {
  const value: unknown = JSON.parse(
    new TextDecoder().decode(admittedBytes ?? readSnapshotOriginalConfigBytesUnchecked(stateRoot)),
  );
  const historical = HistoricalOrderConfigSchema.parse(value);
  switch (historical.version) {
    case 1:
      return canonicalLegacyOrderConfig(historical);
    case 2:
      return canonicalLegacyOrderConfigV2(stateRoot, historical);
    case 3:
      return canonicalLegacyOrderConfigV3(stateRoot, historical);
    case 4:
      return canonicalLegacyOrderConfigV4(stateRoot, historical);
  }
};

const readSnapshotOriginalConfigBytesUnchecked = (stateRoot: string): Uint8Array =>
  new Uint8Array(readFileSync(statePathsConfig(stateRoot)));

/** Version-only adoption: model/reference roots are evidence, never a productive default. */
export type HistoricalConfigAdoption = Readonly<{
  config: OrderConfigV5;
  legacyModel: OpenCodeModelRef | null;
  legacyReferenceRoots: readonly string[];
}>;

export const convertHistoricalConfigForAdoption = (historical: HistoricalOrderConfig): HistoricalConfigAdoption => ({
  config: OrderConfigV5Schema.parse({
    version: 5,
    repositoryRoots: historical.repositoryRoots,
    projectReferences: [],
  }),
  legacyModel: historical.model,
  // Historical paths are evidence. Resolve them only on explicit Project adoption.
  legacyReferenceRoots: storedRoots(historical.referenceRoots),
});

export const readLegacyOrderConfigV2ForInstall = (
  stateRoot: string,
  snapshot: InstallerConfigSnapshot,
): LegacyOrderConfigV2 | null => {
  const historical = readHistoricalFromSnapshot(stateRoot, snapshot);
  return historical?.version === 2 ? canonicalLegacyOrderConfigV2(stateRoot, historical) : null;
};

const readHistoricalFromSnapshot = (
  stateRoot: string,
  snapshot: InstallerConfigSnapshot,
): HistoricalOrderConfig | null => {
  const bytes = readSnapshotOriginalConfigBytes(stateRoot, snapshot);
  if (bytes === null) return null;
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
  // A current v5 document is not historical input; it is admitted by the
  // ordinary current reader and needs no conversion.
  if (typeof value === "object" && value !== null && "version" in value && value.version === 5) return null;
  try {
    return readOrderConfigForUpgrade(stateRoot, bytes);
  } catch (error) {
    if (asErrorCode(error) === "ENOENT") return null;
    throw error;
  }
};

// --- Saved instruction adoption (installer-tool-only) ---

const agentInstructionsPath = (stateRoot: string): string => join(stateRoot, "agent-instructions.json");

const readSavedAgentInstructionsBytes = (stateRoot: string): Uint8Array | null => {
  const target = agentInstructionsPath(stateRoot);
  const entry = lstatSync(target, { bigint: true, throwIfNoEntry: false });
  if (entry === undefined) return null;
  if (!entry.isFile()) throw new TypeError(`agent-instructions.json must be a regular non-symlink file: ${target}`);
  const descriptor = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile()) throw new TypeError("agent-instructions.json must be a regular file");
    if ((stat.mode & 0o077) !== 0) throw new TypeError("agent-instructions.json must not grant group or other access");
    const opened = fstatSync(descriptor, { bigint: true });
    if (entry.dev !== opened.dev || entry.ino !== opened.ino || entry.mode !== opened.mode) {
      throw new TypeError(`agent-instructions.json changed during inspection: ${target}`);
    }
    return new Uint8Array(readFileSync(descriptor));
  } finally {
    closeSync(descriptor);
  }
};

import { parseAgentInstructionsConfig } from "./legacy-codecs.ts";

export type SavedAgentInstructionsPreimage = Readonly<{
  bytes: Uint8Array;
  sha256: Sha256;
  configuration: AgentInstructionsConfig;
}>;

export const readSavedAgentInstructionsForUpgrade = (stateRoot: string): SavedAgentInstructionsPreimage | null => {
  const bytes = readSavedAgentInstructionsBytes(stateRoot);
  if (bytes === null) return null;
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (typeof value === "object" && value !== null && "version" in value && value.version === 3) return null;
  return {
    bytes,
    sha256: Sha256Schema.parse(sha256(bytes)),
    configuration: parseAgentInstructionsConfig(bytes),
  };
};

export type AgentInstructionsAdoption = Readonly<{
  config: AgentInstructionsConfigV3;
  legacyModelSelection: import("./legacy-codecs.ts").InstructionModelSelection | undefined;
}>;

export const convertAgentInstructionsForAdoption = (
  source: AgentInstructionsConfig | AgentInstructionsConfigV3,
): AgentInstructionsAdoption => {
  if (source.version === 3) {
    return { config: AgentInstructionsConfigV3Schema.parse(source), legacyModelSelection: undefined };
  }
  const config = AgentInstructionsConfigV3Schema.parse({
    version: 3,
    skills: source.skills.map((skill) =>
      "origin" in skill ? skill : { ...skill, origin: { kind: "LOCAL" as const } },
    ),
    prompts: source.prompts,
    assignments: source.assignments,
    projectSettings: [],
  });
  return { config, legacyModelSelection: source.modelSelection };
};

// --- Legacy v2 WorkItem source scanning (installer-tool-only) ---

export const scanLegacyV2WorkItemSourcesForInstall = (legacyRoot: string): readonly ParsedWorkItemSource[] => {
  const canonical = canonicalRoot(legacyRoot);
  const paths: WorkItemSourcePath[] = [];
  const visit = (absolute: string): void => {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      const target = join(absolute, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        visit(target);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
      paths.push(WorkItemSourcePathSchema.parse(relative(canonical, target).split(sep).join("/")));
    }
  };
  visit(canonical);
  return paths.sort().map((path) => {
    try {
      return readWorkItemSource(canonical, path);
    } catch (error) {
      throw new TypeError(
        `legacy v2 WorkItem source is invalid: ${path}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  });
};

import { WorkItemSourcePathSchema } from "../core/contracts.ts";

const canonicalRoot = (root: string): string => {
  const canonical = realpathSync(root);
  if (!statSync(canonical).isDirectory()) throw new TypeError("WorkItem root must be a directory");
  return canonical;
};

// --- Legacy v2 WorkItem/manifest migration (installer-tool-only) ---

const byteEqual = (left: Uint8Array, right: Uint8Array): boolean => {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
};

export const migrateRepositoryNativeV2StateForInstall = async (
  stateRoot: string,
  legacyConfig: LegacyOrderConfigV2,
): Promise<void> => {
  const currentConfig: OrderConfigV5 = readOrderConfig(stateRoot);
  const projects = await loadConfiguredProjects(currentConfig.repositoryRoots);
  const projectById = new Map(projects.map((project) => [project.manifest.projectId, project] as const));

  const legacySources = scanLegacyV2WorkItemSourcesForInstall(legacyConfig.workItemRoot);
  const duplicateIds = duplicateWorkItemSourceIds(legacySources);
  if (duplicateIds.length !== 0) {
    throw new TypeError(`v2→v3 migration found duplicate WorkItem ids: ${duplicateIds.join(", ")}`);
  }
  const sourceById = new Map(legacySources.map((source) => [source.metadata.id, source] as const));
  const migrationState = readOrderV2MigrationStateForInstall(stateRoot);
  const sourcePaths = new Map<string, WorkItemSourcePath>();
  const planned = new Map<
    string,
    Readonly<{ repositoryRoot: string; repositoryPath: RepositoryPath; bytes: Uint8Array }>
  >();

  const planCopy = (repositoryRoot: string, repositoryPath: RepositoryPath, bytes: Uint8Array): void => {
    const key = `${repositoryRoot}\0${repositoryPath}`;
    const prior = planned.get(key);
    if (prior !== undefined) {
      if (!byteEqual(prior.bytes, bytes)) {
        throw new TypeError(`v2→v3 migration maps different bytes to the same repository path: ${repositoryPath}`);
      }
      return;
    }
    const target = join(repositoryRoot, repositoryPath);
    if (existsSync(target)) {
      const stat = lstatSync(target);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        throw new TypeError(`v2→v3 migration destination is not a regular file: ${repositoryPath}`);
      }
      if (!byteEqual(new Uint8Array(readFileSync(target)), bytes)) {
        throw new TypeError(`v2→v3 migration destination already exists with different bytes: ${repositoryPath}`);
      }
    }
    planned.set(key, { repositoryRoot, repositoryPath, bytes });
  };

  for (const source of legacySources) {
    const project = projectById.get(source.metadata.projectId);
    if (project === undefined) {
      throw new TypeError(`v2→v3 migration cannot resolve projectId: ${source.metadata.projectId}`);
    }
    planCopy(
      project.repositoryRoot,
      workItemDocumentPath(project.manifest.workItems.root, source.metadata.id, "SOURCE"),
      new TextEncoder().encode(source.markdown),
    );
  }

  for (const [workItem, lifecycleArtifacts] of migrationState) {
    const source = sourceById.get(workItem.id);
    if (source === undefined) {
      throw new TypeError(`v2→v3 migration is missing persisted WorkItem source: ${workItem.id}`);
    }
    if (
      source.path !== workItem.sourcePath ||
      source.sha256 !== workItem.sourceSha256 ||
      source.metadata.projectId !== workItem.projectId
    ) {
      throw new TypeError(`v2→v3 persisted WorkItem source projection is stale: ${workItem.id}`);
    }
    const project = projectById.get(workItem.projectId);
    if (project === undefined) {
      throw new TypeError(`v2→v3 migration cannot resolve project for WorkItem: ${workItem.id}`);
    }
    if (project.repositoryRoot !== workItem.repositoryRoot) {
      throw new TypeError(`v2→v3 migration repository does not match persisted WorkItem: ${workItem.id}`);
    }
    const sourcePath = workItemDocumentPath(project.manifest.workItems.root, workItem.id, "SOURCE");
    sourcePaths.set(workItem.id, sourcePath as WorkItemSourcePath);
    for (const artifact of lifecycleArtifacts) {
      if (
        artifact.role !== "R1" &&
        artifact.role !== "R2" &&
        artifact.role !== "DESIGN" &&
        artifact.role !== "PLAN" &&
        artifact.role !== "R3"
      ) {
        continue;
      }
      const bytes = readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath);
      if (sha256(bytes) !== artifact.sha256) {
        throw new TypeError(`v2→v3 lifecycle source bytes differ from current ArtifactRef: ${artifact.repositoryPath}`);
      }
      planCopy(
        project.repositoryRoot,
        workItemDocumentPath(project.manifest.workItems.root, workItem.id, artifact.role),
        bytes,
      );
    }
  }

  for (const copy of planned.values()) {
    const target = join(copy.repositoryRoot, copy.repositoryPath);
    if (!existsSync(target)) createWorkingTreeFileExclusive(copy.repositoryRoot, copy.repositoryPath, copy.bytes);
    if (!byteEqual(readWorkingTreeFile(copy.repositoryRoot, copy.repositoryPath), copy.bytes)) {
      throw new TypeError(`v2→v3 repository copy failed read-back verification: ${copy.repositoryPath}`);
    }
  }

  const archivedById = new Map<WorkItemId, boolean>();
  for (const [workItem] of migrationState) {
    const project = projectById.get(workItem.projectId);
    if (project === undefined) {
      throw new TypeError(`v2→v3 migration cannot resolve archive project for WorkItem: ${workItem.id}`);
    }
    archivedById.set(
      workItem.id,
      readWorkItemArchived(project.repositoryRoot, project.manifest.workItems.root, workItem.id),
    );
  }
  void archivedById;
  // The SQLite v2→v3 projection is owned by the shell installer-database tool.
  const { migrateOrderDatabaseV2ToV3 } = await import("../shell/installer-database.ts");
  migrateOrderDatabaseV2ToV3(stateRoot, sourcePaths as ReadonlyMap<WorkItemId, WorkItemSourcePath>, archivedById);
};

// --- Legacy target-root admission (installer-tool-only) ---

const pathIsWithin = (parent: string, candidate: string): boolean => {
  const child = relative(parent, candidate);
  return child === "" || (!isAbsolute(child) && child !== ".." && !child.startsWith(`..${sep}`));
};

const exactProjectRootForUpgrade = async (
  candidate: string,
  writeStdout: (value: string) => void,
  projectManifestCreated: (custody: InstallerManifestCustody) => void,
  manifestEffects?: InstallerManifestEffects,
): Promise<string | null> => {
  const prepared = await prepareProjectRootForInstall(candidate, projectManifestCreated, manifestEffects);
  if (prepared === null) return null;
  const [repositoryRoot, createdManifestPath] = prepared;
  if (createdManifestPath !== null) {
    writeStdout(
      "Order installer — created missing project manifest at " +
        createdManifestPath +
        " from existing repository identity" +
        ((await Bun.file(`${repositoryRoot}/AGENTS.md`).exists()) ? " and root AGENTS.md authority" : "") +
        ".\n",
    );
  }
  return repositoryRoot;
};

export const legacyTargetRootsForUpgrade = async (
  stateRoot: string,
  configuredRoots: readonly string[],
  writeStdout: (value: string) => void,
  projectManifestCreated: (custody: InstallerManifestCustody) => void,
  onIncompleteDatabaseInspection: () => void,
  manifestEffects?: InstallerManifestEffects,
): Promise<readonly string[]> => {
  const { readLegacyWorkItemRepositoryRootsForInstall } = await import("../shell/installer-database.ts");
  const observedRoots = readLegacyWorkItemRepositoryRootsForInstall(stateRoot, onIncompleteDatabaseInspection);
  for (const observed of observedRoots) {
    if (!configuredRoots.some((configured) => pathIsWithin(configured, observed))) {
      throw new TypeError(`legacy WorkItem repository lies outside the persisted v1 target roots: ${observed}`);
    }
  }
  const migrated = new Set<string>();
  for (const configured of configuredRoots) {
    const exact = await exactProjectRootForUpgrade(configured, writeStdout, projectManifestCreated, manifestEffects);
    if (exact !== null) migrated.add(exact);
  }
  for (const observed of observedRoots) {
    const exact = await exactProjectRootForUpgrade(observed, writeStdout, projectManifestCreated, manifestEffects);
    if (exact === null) return [];
    migrated.add(exact);
  }
  const roots = [...migrated].sort();
  if (roots.length > 0) await loadConfiguredProjects(roots);
  return roots;
};

// --- Single stopped-only conversion entry ---

export type LegacyConversionInput = Readonly<{
  stateRoot: string;
  publication: InstallerConfigPublication;
  writeStdout: (value: string) => void;
  onIncompleteDatabaseInspection: () => void;
  manifestEffects?: InstallerManifestEffects;
  projectManifestCreated: (custody: InstallerManifestCustody) => void;
}>;

export type LegacyConversionResult = Readonly<{
  converted: boolean;
  legacyV2Config: LegacyOrderConfigV2 | null;
  roots: readonly string[];
  legacyModel: OpenCodeModelRef | null;
  legacyReferenceRoots: readonly string[];
  instructions: Readonly<{ configuration: AgentInstructionsConfigV3; expectedSha256: Sha256 }> | null;
}>;

/**
 * The one stopped-only conversion entry. It converts historical config and
 * instruction bytes into the strict current formats, materializing immutable
 * SHA readback at every write. The caller then runs ordinary current guided
 * setup. SQLite and WorkItem conversions are exposed as the dedicated owners
 * above and joined to the same installer custody by the sole invoker.
 */
export const convertLegacyStateForInstall = async (input: LegacyConversionInput): Promise<LegacyConversionResult> => {
  ensureSupportedStateRoot(input.stateRoot);

  // P6 §35.12: configuration and saved instructions carry INDEPENDENT versions.
  // A current v5 config must never bypass conversion of persisted v1/v2
  // instructions merely because the config is already current. Convert only the
  // components that actually have a proved, supported predecessor format; an
  // already-current v5/v3 component is left byte-identical.
  const historical = readHistoricalFromSnapshot(input.stateRoot, input.publication.snapshot);
  let legacyV2Config: LegacyOrderConfigV2 | null = null;
  let roots: readonly string[] = [];
  let legacyModel: OpenCodeModelRef | null = null;
  let legacyReferenceRoots: readonly string[] = [];
  let configConverted = false;

  if (historical !== null) {
    configConverted = true;
    legacyV2Config = historical.version === 2 ? canonicalLegacyOrderConfigV2(input.stateRoot, historical) : null;
    const adoption = convertHistoricalConfigForAdoption(historical);
    roots = adoption.config.repositoryRoots;
    if (historical.version === 1) {
      roots = await legacyTargetRootsForUpgrade(
        input.stateRoot,
        historical.repositoryRoots,
        input.writeStdout,
        input.projectManifestCreated,
        input.onIncompleteDatabaseInspection,
        input.manifestEffects,
      );
    }
    legacyModel = adoption.legacyModel;
    legacyReferenceRoots = adoption.legacyReferenceRoots;
  }

  // Read the instruction bytes independently of the config version. A v3
  // document returns null (already current); v1/v2 converts; an unprovable or
  // unsupported document throws here, refusing conversion while the original
  // bytes, SHA and rollback custody remain intact. No historical global model,
  // workflow, prompt, skill or reference grant is adopted into a Project here.
  const preimage = readSavedAgentInstructionsForUpgrade(input.stateRoot);
  const instructions =
    preimage === null
      ? null
      : {
          configuration: convertAgentInstructionsForAdoption(preimage.configuration).config,
          expectedSha256: preimage.sha256,
        };

  const converted = configConverted || instructions !== null;
  if (converted) {
    input.writeStdout("Order installer — historical configuration and instructions converted for current admission.\n");
  }
  return {
    converted,
    legacyV2Config,
    roots,
    legacyModel,
    legacyReferenceRoots,
    instructions,
  };
};

/**
 * Derive the one-way historical SHA anchor for each exact Run that retains a
 * predecessor binding reference. The archive is opened readonly; no original
 * bytes, Run, RunEvent or Approval identity is rewritten.
 */
export const readHistoricalProvenanceForInstall = (archive: LegacyDatabaseArchive): ReadonlyMap<RunId, Sha256> => {
  const anchors = new Map<RunId, Sha256>();
  if (!existsSync(archive.archiveDatabase)) return anchors;
  const database = new Database(archive.archiveDatabase, { readonly: true, create: false, strict: true });
  try {
    const rows = database
      .query("SELECT runId, eventJson FROM runEvents ORDER BY runId, sequence;")
      .all()
      .map(recordRow);
    for (const row of rows) {
      if (typeof row.runId !== "string" || typeof row.eventJson !== "string") continue;
      const event: unknown = JSON.parse(row.eventJson);
      if (typeof event !== "object" || event === null || !("binding" in event)) continue;
      const reference = InstructionBindingReferenceSchema.safeParse(event.binding);
      if (!reference.success || reference.data.version !== 2) continue;
      const runId = RunIdSchema.parse(reference.data.runId);
      if (anchors.has(runId)) continue;
      anchors.set(runId, Sha256Schema.parse(sha256Text(canonicalJson(reference.data))));
    }
  } finally {
    database.close();
  }
  return anchors;
};

// SQLite v5→v6 historical SHA anchor materialization is owned by the shell
// installer-database tool and re-exported here for the sole installer invoker.
export const migrateDatabaseV5ToV6 = (
  archive: LegacyDatabaseArchive,
  candidates: Parameters<typeof migrateOrderDatabaseV5ToV6>[1],
  provenance: ReadonlyMap<RunId, Sha256>,
): void => migrateOrderDatabaseV5ToV6(archive, candidates, provenance);

export type { InstallerDatabaseCustody, LegacyDatabaseArchive };
