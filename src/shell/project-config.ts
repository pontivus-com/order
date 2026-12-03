import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

import {
  ProjectManifestSchema,
  RepositoryPathSchema,
  Sha256Schema,
  type ProjectManifest,
  type RepositoryPath,
  type Sha256,
} from "../core/contracts.ts";
import {
  parseProjectManifestText,
  validateProjectManifestResolution,
} from "./project.ts";
import {
  gitOperationActive,
  proveRepositoryRoot,
  replaceWorkingTreeFile,
} from "./repository.ts";
import { sha256, sha256Text } from "./runtime.ts";

export type PreparedWorkItemsRootMigration = Readonly<{
  repositoryRoot: string;
  manifestPath: string;
  beforeText: string;
  afterText: string;
  beforeManifest: ProjectManifest;
  oldWorkItemsRoot: RepositoryPath;
  targetWorkItemsRoot: RepositoryPath;
  oldRootAbsolute: string;
  targetRootAbsolute: string;
  beforeManifestSha256: Sha256;
  afterManifestSha256: Sha256;
}>;

export type StagedWorkItemsRootMigration = Readonly<
  PreparedWorkItemsRootMigration & { targetCreated: boolean; sourceTree: TreeSnapshot }
>;

const repositoryContainedAbsolute = (
  repositoryRoot: string,
  path: RepositoryPath,
): string => {
  const absolute = resolve(repositoryRoot, RepositoryPathSchema.parse(path));
  if (absolute === repositoryRoot || !absolute.startsWith(repositoryRoot + sep)) {
    throw new TypeError("WorkItem document root must remain inside the repository");
  }
  let current = repositoryRoot;
  for (const segment of relative(repositoryRoot, absolute).split(sep)) {
    current = join(current, segment);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat !== undefined && (stat.isSymbolicLink() || !stat.isDirectory())) {
      throw new TypeError("WorkItem document root may not traverse a non-directory or symlink");
    }
  }
  return absolute;
};

const manifestNewline = (text: string): "\n" | "\r\n" => {
  const crlf = text.includes("\r\n");
  const withoutCrlf = text.replaceAll("\r\n", "");
  if (withoutCrlf.includes("\r")) {
    throw new TypeError("project manifest uses unsupported mixed line endings");
  }
  return crlf ? "\r\n" : "\n";
};

const semanticManifestWithRoot = (
  manifest: ProjectManifest,
  targetWorkItemsRoot: RepositoryPath,
): ProjectManifest =>
  ProjectManifestSchema.parse({
    ...manifest,
    workItems: { root: targetWorkItemsRoot },
  });

const mutateWorkItemsRootText = (
  beforeText: string,
  targetWorkItemsRoot: RepositoryPath,
): string => {
  const newline = manifestNewline(beforeText);
  const lines = beforeText.split(newline);
  const table = lines.findIndex((line) =>
    /^\s*\[workItems\]\s*(?:#.*)?$/.test(line)
  );
  const encoded = JSON.stringify(targetWorkItemsRoot);

  if (table < 0) {
    const separator = beforeText.endsWith(newline) ? "" : newline;
    return beforeText + separator + "[workItems]" + newline + "root = " + encoded + newline;
  }

  let end = lines.length;
  for (let index = table + 1; index < lines.length; index += 1) {
    if (/^\s*\[[^\]]+\]\s*(?:#.*)?$/.test(lines[index]!)) {
      end = index;
      break;
    }
  }

  const rootIndices: number[] = [];
  for (let index = table + 1; index < end; index += 1) {
    if (/^\s*root\s*=/.test(lines[index]!)) rootIndices.push(index);
  }
  if (rootIndices.length > 1) {
    throw new TypeError("workItems.root cannot be minimally mutated because it is duplicated");
  }
  if (rootIndices.length === 0) {
    lines.splice(table + 1, 0, "root = " + encoded);
    return lines.join(newline);
  }

  const index = rootIndices[0]!;
  const match = /^(\s*root\s*=\s*)(?:"(?:[^"\\]|\\.)*"|'[^']*')(\s*(?:#.*)?)$/.exec(
    lines[index]!,
  );
  if (match === null) {
    throw new TypeError(
      "workItems.root cannot be safely minimally mutated from its current TOML representation",
    );
  }
  lines[index] = match[1]! + encoded + match[2]!;
  return lines.join(newline);
};

const replaceManifestExpected = (
  repositoryRoot: string,
  expectedSha256: Sha256,
  text: string,
): void => {
  const result = replaceWorkingTreeFile(
    repositoryRoot,
    "pontivus-order.toml",
    expectedSha256,
    new TextEncoder().encode(text),
  );
  if (result.tag === "STALE") {
    throw new TypeError("project manifest changed during WorkItem document-root migration");
  }
};

type TreeSnapshot = Readonly<{
  rootMode: number | null;
  directories: readonly Readonly<{ path: string; mode: number }>[];
  files: readonly Readonly<{ path: string; mode: number; sha256: Sha256 }>[];
}>;

const treeSnapshot = (root: string): TreeSnapshot => {
  const rootStat = lstatSync(root, { throwIfNoEntry: false });
  if (rootStat === undefined) return { rootMode: null, directories: [], files: [] };
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new TypeError("WorkItem document root must be a regular directory");
  }

  const directories: Array<{ path: string; mode: number }> = [];
  const files: Array<{ path: string; mode: number; sha256: Sha256 }> = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      const stat = lstatSync(absolute);
      if (stat.isSymbolicLink()) {
        throw new TypeError("WorkItem document migration does not follow symlinks");
      }
      const relativePath = relative(root, absolute).replaceAll("\\", "/");
      const mode = stat.mode & 0o777;
      if (stat.isDirectory()) {
        directories.push({ path: relativePath, mode });
        visit(absolute);
      } else if (stat.isFile()) {
        files.push({ path: relativePath, mode, sha256: sha256(readFileSync(absolute)) });
      } else {
        throw new TypeError("WorkItem document migration supports regular files/directories only");
      }
    }
  };
  visit(root);
  directories.sort((left, right) => left.path.localeCompare(right.path));
  files.sort((left, right) => left.path.localeCompare(right.path));
  return { rootMode: rootStat.mode & 0o777, directories, files };
};

const treeSnapshotsEqual = (left: TreeSnapshot, right: TreeSnapshot): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

const requireTreeSubset = (observed: TreeSnapshot, expected: TreeSnapshot): void => {
  if (observed.rootMode !== null && observed.rootMode !== expected.rootMode) {
    throw new TypeError("WorkItem document root mode changed");
  }
  for (const entry of observed.directories) {
    if (!expected.directories.some(value => value.path === entry.path && value.mode === entry.mode)) {
      throw new TypeError("WorkItem document directory changed: " + entry.path);
    }
  }
  for (const entry of observed.files) {
    if (!expected.files.some(value => value.path === entry.path && value.mode === entry.mode && value.sha256 === entry.sha256)) {
      throw new TypeError("WorkItem document file changed: " + entry.path);
    }
  }
};

const requireExactTree = (root: string, expected: TreeSnapshot): void => {
  if (!treeSnapshotsEqual(treeSnapshot(root), expected)) {
    throw new TypeError("WorkItem document tree differs from the retained migration snapshot: " + root);
  }
};

// Copy only missing entries from a fully verified source. Surviving entries
// must already match the retained snapshot; never overwrite a foreign change.
const restoreMissingTreeEntries = (source: string, target: string, expected: TreeSnapshot): void => {
  requireExactTree(source, expected);
  requireTreeSubset(treeSnapshot(target), expected);
  if (expected.rootMode === null) return;
  if (lstatSync(target, { throwIfNoEntry: false }) === undefined) {
    mkdirSync(dirname(target), { recursive: true });
    mkdirSync(target, { mode: expected.rootMode });
    chmodSync(target, expected.rootMode);
  }
  const directories = [...expected.directories].sort((left, right) => left.path.split("/").length - right.path.split("/").length);
  for (const entry of directories) {
    const targetPath = join(target, entry.path);
    if (lstatSync(targetPath, { throwIfNoEntry: false }) === undefined) {
      mkdirSync(targetPath, { mode: entry.mode });
      chmodSync(targetPath, entry.mode);
    }
  }
  for (const entry of expected.files) {
    const targetPath = join(target, entry.path);
    if (lstatSync(targetPath, { throwIfNoEntry: false }) === undefined) {
      copyFileSync(join(source, entry.path), targetPath, constants.COPYFILE_EXCL);
      chmodSync(targetPath, entry.mode);
    }
  }
  requireExactTree(target, expected);
  requireExactTree(source, expected);
};

export const prepareWorkItemsRootMigration = async (
  repositoryRoot: string,
  expectedManifestSha256: Sha256,
  targetWorkItemsRoot: RepositoryPath,
): Promise<PreparedWorkItemsRootMigration> => {
  const canonicalRepositoryRoot = await proveRepositoryRoot(repositoryRoot);
  if (canonicalRepositoryRoot !== repositoryRoot) {
    throw new TypeError("repository root must be supplied as its exact canonical Git root");
  }
  if (await gitOperationActive(repositoryRoot)) {
    throw new TypeError("WorkItem document-root migration is blocked by an active Git operation");
  }

  const manifestPath = join(repositoryRoot, "pontivus-order.toml");
  const beforeText = readFileSync(manifestPath, "utf8");
  const beforeManifestSha256 = sha256Text(beforeText);
  if (beforeManifestSha256 !== Sha256Schema.parse(expectedManifestSha256)) {
    throw new TypeError("project manifest changed since it was loaded");
  }

  const beforeManifest = parseProjectManifestText(beforeText);
  await validateProjectManifestResolution(repositoryRoot, beforeManifest);
  const target = RepositoryPathSchema.parse(targetWorkItemsRoot);
  const expectedAfterManifest = semanticManifestWithRoot(beforeManifest, target);
  const oldWorkItemsRoot = beforeManifest.workItems.root;
  if (target === oldWorkItemsRoot) {
    throw new TypeError("WorkItem document-root migration must change the root");
  }

  const oldRootAbsolute = repositoryContainedAbsolute(repositoryRoot, oldWorkItemsRoot);
  const targetRootAbsolute = repositoryContainedAbsolute(repositoryRoot, target);
  if (
    targetRootAbsolute.startsWith(oldRootAbsolute + sep) ||
    oldRootAbsolute.startsWith(targetRootAbsolute + sep)
  ) {
    throw new TypeError("current and target WorkItem document roots may not overlap");
  }

  const afterText = mutateWorkItemsRootText(beforeText, target);
  const parsedAfter = parseProjectManifestText(afterText);
  if (JSON.stringify(parsedAfter) !== JSON.stringify(expectedAfterManifest)) {
    throw new TypeError("project manifest mutation changed unrelated semantics");
  }
  await validateProjectManifestResolution(repositoryRoot, parsedAfter);

  if (existsSync(targetRootAbsolute)) {
    const currentTree = treeSnapshot(oldRootAbsolute);
    const targetTree = treeSnapshot(targetRootAbsolute);
    if (!treeSnapshotsEqual(currentTree, targetTree)) {
      throw new TypeError("target WorkItem document root contains conflicting bytes");
    }
  }

  return {
    repositoryRoot,
    manifestPath,
    beforeText,
    afterText,
    beforeManifest,
    oldWorkItemsRoot,
    targetWorkItemsRoot: target,
    oldRootAbsolute,
    targetRootAbsolute,
    beforeManifestSha256,
    afterManifestSha256: sha256Text(afterText),
  };
};

export const stageWorkItemsRootMigration = (
  prepared: PreparedWorkItemsRootMigration,
): StagedWorkItemsRootMigration => {
  const sourceTree = treeSnapshot(prepared.oldRootAbsolute);
  const targetExisted = lstatSync(prepared.targetRootAbsolute, { throwIfNoEntry: false }) !== undefined;
  if (targetExisted) {
    requireExactTree(prepared.targetRootAbsolute, sourceTree);
    return { ...prepared, targetCreated: false, sourceTree };
  }
  if (sourceTree.rootMode === null) return { ...prepared, targetCreated: false, sourceTree };

  mkdirSync(dirname(prepared.targetRootAbsolute), { recursive: true });
  mkdirSync(prepared.targetRootAbsolute, { mode: sourceTree.rootMode });
  const created = lstatSync(prepared.targetRootAbsolute);
  try {
    chmodSync(prepared.targetRootAbsolute, sourceTree.rootMode);
    restoreMissingTreeEntries(prepared.oldRootAbsolute, prepared.targetRootAbsolute, sourceTree);
    return { ...prepared, targetCreated: true, sourceTree };
  } catch (error) {
    try {
      requireExactTree(prepared.oldRootAbsolute, sourceTree);
      const current = lstatSync(prepared.targetRootAbsolute);
      if (current.dev !== created.dev || current.ino !== created.ino) {
        throw new TypeError("staged target ownership changed");
      }
      requireTreeSubset(treeSnapshot(prepared.targetRootAbsolute), sourceTree);
      rmSync(prepared.targetRootAbsolute, { recursive: true, force: false });
    } catch (compensationError) {
      throw new AggregateError([error, compensationError], "partial WorkItem tree copy retained; compensation is unproved");
    }
    throw error;
  }
};

export const activateWorkItemsRootManifest = (
  migration: StagedWorkItemsRootMigration,
): void => {
  replaceManifestExpected(
    migration.repositoryRoot,
    migration.beforeManifestSha256,
    migration.afterText,
  );
};

export const verifyWorkItemsRootMigration = async (
  migration: StagedWorkItemsRootMigration,
): Promise<void> => {
  const text = readFileSync(migration.manifestPath, "utf8");
  if (sha256Text(text) !== migration.afterManifestSha256) {
    throw new TypeError("migrated project manifest bytes do not match prepared bytes");
  }
  const manifest = parseProjectManifestText(text);
  await validateProjectManifestResolution(migration.repositoryRoot, manifest);
  if (manifest.workItems.root !== migration.targetWorkItemsRoot) {
    throw new TypeError("migrated project manifest does not select the target WorkItem root");
  }
  requireExactTree(migration.oldRootAbsolute, migration.sourceTree);
  requireExactTree(migration.targetRootAbsolute, migration.sourceTree);
};

export const finalizeWorkItemsRootMigration = (
  migration: StagedWorkItemsRootMigration,
): void => {
  requireExactTree(migration.oldRootAbsolute, migration.sourceTree);
  requireExactTree(migration.targetRootAbsolute, migration.sourceTree);
  if (sha256Text(readFileSync(migration.manifestPath, "utf8")) !== migration.afterManifestSha256) {
    throw new TypeError("manifest changed before WorkItem document-root finalization");
  }
  if (migration.sourceTree.rootMode !== null) {
    rmSync(migration.oldRootAbsolute, { recursive: true, force: false });
  }
  if (lstatSync(migration.oldRootAbsolute, { throwIfNoEntry: false }) !== undefined) {
    throw new TypeError("old WorkItem document root remains after migration finalization");
  }
  requireExactTree(migration.targetRootAbsolute, migration.sourceTree);
};

export const rollbackWorkItemsRootMigration = (
  migration: StagedWorkItemsRootMigration,
  provePersistedRestoration: () => void = () => undefined,
): void => {
  requireExactTree(migration.targetRootAbsolute, migration.sourceTree);
  restoreMissingTreeEntries(migration.targetRootAbsolute, migration.oldRootAbsolute, migration.sourceTree);
  requireExactTree(migration.oldRootAbsolute, migration.sourceTree);
  const currentManifestSha256 = sha256Text(readFileSync(migration.manifestPath, "utf8"));
  if (currentManifestSha256 !== migration.beforeManifestSha256 &&
      currentManifestSha256 !== migration.afterManifestSha256) {
    throw new TypeError("project manifest changed during WorkItem document-root migration rollback");
  }
  if (currentManifestSha256 === migration.afterManifestSha256) {
    replaceManifestExpected(
      migration.repositoryRoot,
      migration.afterManifestSha256,
      migration.beforeText,
    );
  }
  if (sha256Text(readFileSync(migration.manifestPath, "utf8")) !== migration.beforeManifestSha256) {
    throw new TypeError("restored WorkItem document manifest is unproved");
  }
  requireExactTree(migration.oldRootAbsolute, migration.sourceTree);
  requireExactTree(migration.targetRootAbsolute, migration.sourceTree);
  provePersistedRestoration();
  if (migration.targetCreated) {
    rmSync(migration.targetRootAbsolute, { recursive: true, force: false });
    if (lstatSync(migration.targetRootAbsolute, { throwIfNoEntry: false }) !== undefined) {
      throw new TypeError("created WorkItem document root remains after migration rollback");
    }
  }
};
