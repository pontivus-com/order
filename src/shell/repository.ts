import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";

import { dirname, join, relative, resolve, sep } from "node:path";

import {
  type CommittedTreeEntry,
  type WorkItem,
  type ExpectedHashWriteResult,
  type GitCommit,
  GitCommitSchema,
  MarkdownTextSchema,
  type RepositoryPath,
  RepositoryPathSchema,
  type RunEventId,
  type Sha256,
  Sha256Schema,
} from "../core/contracts.ts";

import { createRegularFileExclusive, replaceRegularFileExpectedHash } from "./file-write.ts";

export { isFilePublicationUncertain } from "./file-write.ts";

import { runProcess } from "./process.ts";
import { sha256TextHex } from "./runtime.ts";

export const utf8 = new TextDecoder("utf-8", { fatal: true });

export const gitTimeoutSeconds = 600;

export const gitEnvironment = (): Record<string, string> => {
  const path = process.env.PATH;
  if (!path) throw new TypeError("PATH is required for Git");
  return {
    PATH: path,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  };
};

export const runGit = async (
  cwd: string,
  args: readonly string[],
  stdin?: Uint8Array,
  extraEnvironment: Readonly<Record<string, string>> = {},
): Promise<Uint8Array> => {
  const result = await runProcess(
    ["git", ...args],
    cwd,
    { ...gitEnvironment(), ...extraEnvironment },
    gitTimeoutSeconds,
    undefined,
    stdin,
  );
  if (result.timedOut || result.cancelled || result.exitCode !== 0) {
    const detail = utf8.decode(result.stderr).trim();
    const failure = new TypeError(
      `git ${args[0] ?? ""} failed with exit ${result.exitCode}${detail ? `: ${detail}` : ""}`,
    );
    if (args[0] === "rev-parse" && result.exitCode === 128 && !existsSync(join(cwd, ".git"))) {
      throw Object.assign(failure, { orderCode: "REPOSITORY_UNAVAILABLE" as const });
    }
    if (args[0] === "ls-tree" || args[0] === "cat-file")
      throw new Error("Git object inspection failed", { cause: failure });
    throw failure;
  }
  return result.stdout;
};

export const isRepositoryUnavailableFailure = (error: unknown): boolean =>
  error instanceof TypeError && "orderCode" in error && error.orderCode === "REPOSITORY_UNAVAILABLE";

export const gitText = async (
  cwd: string,
  args: readonly string[],
  extraEnvironment: Readonly<Record<string, string>> = {},
): Promise<string> => utf8.decode(await runGit(cwd, args, undefined, extraEnvironment)).trim();

export const gitVersion = async (): Promise<string> => gitText(".", ["--version"]);

export const proveRepositoryRoot = async (repositoryRoot: string): Promise<string> => {
  const registeredRoot = realpathSync(repositoryRoot);
  const reported = await gitText(registeredRoot, ["rev-parse", "--show-toplevel"]);
  const reportedRoot = realpathSync(reported);
  if (registeredRoot !== reportedRoot) {
    throw new TypeError(`registered repository root ${registeredRoot} does not equal Git root ${reportedRoot}`);
  }
  return registeredRoot;
};

export const resolveHeadCommit = async (repositoryRoot: string): Promise<GitCommit> =>
  GitCommitSchema.parse(await gitText(repositoryRoot, ["rev-parse", "--verify", "--end-of-options", "HEAD^{commit}"]));

export const verifyCommit = async (repositoryRoot: string, commit: GitCommit): Promise<GitCommit> =>
  GitCommitSchema.parse(
    await gitText(repositoryRoot, [
      "rev-parse",
      "--verify",
      "--end-of-options",
      `${GitCommitSchema.parse(commit)}^{commit}`,
    ]),
  );

export const createFreshCheckout = async (
  sourceRepositoryRoot: string,
  workspace: string,
  baselineCommit: GitCommit,
): Promise<void> => {
  if (existsSync(workspace)) {
    throw new TypeError("execution workspace must not already exist");
  }
  const parent = dirname(workspace);
  const source = await proveRepositoryRoot(sourceRepositoryRoot);
  const baseline = GitCommitSchema.parse(baselineCommit);

  await runGit(parent, ["clone", "--no-local", "--no-checkout", "--", source, workspace]);
  const resolved = await verifyCommit(workspace, baseline);
  if (resolved !== baseline) {
    throw new TypeError("fresh checkout could not prove the exact approval baseline");
  }
  await runGit(workspace, ["checkout", "--detach", "--force", baseline]);

  const head = await resolveHeadCommit(workspace);
  if (head !== baseline) throw new TypeError("fresh checkout HEAD does not equal approval baseline");
  const status = await runGit(workspace, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"]);
  if (status.byteLength !== 0) {
    throw new TypeError("fresh execution checkout is not clean");
  }
};

const parseLsTreeRecord = (record: string): CommittedTreeEntry => {
  const tab = record.indexOf("\t");
  if (tab < 0) throw new TypeError("invalid git ls-tree output");
  const metadata = record.slice(0, tab).split(" ");
  const path = RepositoryPathSchema.parse(record.slice(tab + 1));
  if (metadata.length !== 3) throw new TypeError("invalid git ls-tree metadata");
  const mode = metadata[0];
  const type = metadata[1];
  const objectId = metadata[2];
  if (
    (mode !== "100644" && mode !== "100755" && mode !== "120000" && mode !== "160000") ||
    (type !== "blob" && type !== "commit") ||
    (mode === "160000" ? type !== "commit" : type !== "blob") ||
    !objectId ||
    !/^[0-9a-f]{40,64}$/.test(objectId)
  ) {
    throw new TypeError("invalid Git blob object id");
  }
  return Object.freeze({
    mode,
    type,
    objectId,
    repositoryPath: path,
  });
};

const parseLsTree = (bytes: Uint8Array, expectedPath: RepositoryPath): string => {
  const records = utf8
    .decode(bytes)
    .split("\0")
    .filter((record) => record.length > 0);
  if (records.length !== 1) throw new TypeError("committed path must resolve to exactly one Git tree entry");
  const entry = parseLsTreeRecord(records[0]!);
  if (
    entry.repositoryPath !== expectedPath ||
    entry.type !== "blob" ||
    (entry.mode !== "100644" && entry.mode !== "100755")
  ) {
    throw new TypeError("committed artifact must resolve to one regular Git blob");
  }
  return entry.objectId;
};

export const readCommittedFileIfPresent = async (
  repositoryRoot: string,
  commit: GitCommit,
  path: RepositoryPath,
  observations?: Map<string, Uint8Array | null>,
): Promise<Uint8Array | null> => {
  const canonicalCommit = GitCommitSchema.parse(commit);
  const canonicalPath = RepositoryPathSchema.parse(path);
  // The caller owns one resolution. Only completed immutable observations are reusable.
  const key = JSON.stringify([repositoryRoot, canonicalCommit, canonicalPath]);
  const prior = observations?.get(key);
  if (prior !== undefined) return prior;
  await verifyCommit(repositoryRoot, canonicalCommit);
  const entry = await runGit(repositoryRoot, ["ls-tree", "-z", "--full-tree", canonicalCommit, "--", canonicalPath]);
  const bytes =
    entry.byteLength === 0
      ? null
      : await runGit(repositoryRoot, ["cat-file", "blob", parseLsTree(entry, canonicalPath)]);
  observations?.set(key, bytes);
  return bytes;
};

export const readCommittedFile = async (
  repositoryRoot: string,
  commit: GitCommit,
  path: RepositoryPath,
): Promise<Uint8Array> => {
  const bytes = await readCommittedFileIfPresent(repositoryRoot, commit, path);
  if (bytes === null) throw new TypeError("committed path must resolve to exactly one Git tree entry");
  return bytes;
};

// An evidence store has no branch tips, working tree, configuration, remotes or hooks.
export const historicalGitRoot = (stateRoot: string, item: Pick<WorkItem, "projectId" | "repositoryRoot">): string =>
  join(stateRoot, "historical-git", sha256TextHex(JSON.stringify([item.projectId, item.repositoryRoot])));

export const verifyHistoricalGit = async (root: string, commits: readonly GitCommit[]): Promise<void> => {
  for (const part of [root, join(root, "objects"), join(root, "objects/pack"), join(root, "refs")]) {
    if (realpathSync(part) !== part || !lstatSync(part).isDirectory())
      throw new TypeError("Invalid Git evidence directory");
  }
  if (
    readdirSync(root).sort().join(",") !== "HEAD,objects,refs" ||
    readdirSync(join(root, "objects")).join() !== "pack" ||
    readdirSync(join(root, "refs")).length !== 0 ||
    !lstatSync(join(root, "HEAD")).isFile() ||
    readFileSync(join(root, "HEAD"), "utf8") !== "ref: refs/heads/unborn\n"
  )
    throw new TypeError("Unexpected historical Git metadata");
  for (const file of readdirSync(join(root, "objects/pack"))) {
    if (!/^pack-[0-9a-f]{40}\.(pack|idx)$/.test(file) || !lstatSync(join(root, "objects/pack", file)).isFile())
      throw new TypeError("Invalid Git evidence pack");
  }
  await runGit(root, [
    "fsck",
    "--full",
    "--no-reflogs",
    "--no-dangling",
    ...commits.map((c) => GitCommitSchema.parse(c)),
  ]);
  for (const commit of commits)
    if ((await verifyCommit(root, commit)) !== commit) throw new TypeError("Historical commit mismatch");
};

export const retainHistoricalGit = async (
  stateRoot: string,
  destination: string,
  item: WorkItem,
  commits: readonly GitCommit[],
) => {
  const source = existsSync(item.repositoryRoot)
    ? await proveRepositoryRoot(item.repositoryRoot)
    : historicalGitRoot(stateRoot, item);
  if (source !== item.repositoryRoot) await verifyHistoricalGit(source, commits);
  const root = historicalGitRoot(destination, item);
  const pack = join(root, "objects/pack");
  mkdirSync(pack, { recursive: true, mode: 0o700 });
  mkdirSync(join(root, "refs"), { mode: 0o700 });
  writeFileSync(join(root, "HEAD"), "ref: refs/heads/unborn\n", { flag: "wx", mode: 0o400 });
  const revisions = commits.map((c) => GitCommitSchema.parse(c)).join("\n") + "\n";
  await runGit(source, ["pack-objects", "--revs", join(pack, "pack")], new TextEncoder().encode(revisions), {
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_NO_LAZY_FETCH: "1",
  });
  await verifyHistoricalGit(root, commits);
  for (const file of readdirSync(pack)) chmodSync(join(pack, file), 0o400);
  for (const dir of [pack, dirname(pack), join(root, "refs"), root]) chmodSync(dir, 0o500);
};

export const enumerateCommittedTree = async (
  repositoryRoot: string,
  commit: GitCommit,
): Promise<readonly CommittedTreeEntry[]> => {
  const canonicalCommit = GitCommitSchema.parse(commit);
  await verifyCommit(repositoryRoot, canonicalCommit);
  const output = await runGit(repositoryRoot, ["ls-tree", "-r", "-z", "--full-tree", canonicalCommit, "--"]);
  const records = utf8
    .decode(output)
    .split("\0")
    .filter((record) => record.length > 0);
  const entries = records.map(parseLsTreeRecord);
  const paths = new Set<string>();
  for (const entry of entries) {
    if (paths.has(entry.repositoryPath)) throw new TypeError("committed tree contains a duplicate path");
    paths.add(entry.repositoryPath);
  }
  entries.sort((left, right) =>
    left.repositoryPath < right.repositoryPath ? -1 : left.repositoryPath > right.repositoryPath ? 1 : 0,
  );
  return Object.freeze(entries);
};

export const createWorkingTreeFileExclusive = (
  repositoryRoot: string,
  path: RepositoryPath,
  bytes: Uint8Array,
): Sha256 => {
  const root = realpathSync(repositoryRoot);
  const canonicalPath = RepositoryPathSchema.parse(path);
  if (canonicalPath === ".") throw new TypeError("repository root is not a file target");
  const segments = canonicalPath.split("/");
  let current = root;
  for (const segment of segments.slice(0, -1)) {
    current = join(current, segment);
    if (!existsSync(current)) mkdirSync(current, { mode: 0o755 });
    const stat = lstatSync(current);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new TypeError("repository target parent must be a regular directory");
    }
  }
  const target = join(root, ...segments);
  return createRegularFileExclusive(target, bytes);
};

export const readWorkingTreeFile = (repositoryRoot: string, path: RepositoryPath): Uint8Array => {
  const canonicalPath = RepositoryPathSchema.parse(path);
  const target = ensureInsideRoot(repositoryRoot, canonicalPath, false);
  return new Uint8Array(readFileSync(target));
};

export const readWorkingTreeFileIfPresent = (repositoryRoot: string, path: RepositoryPath): Uint8Array | null => {
  try {
    return readWorkingTreeFile(repositoryRoot, path);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      // Absence of the repository itself is not absence of a draft.
      const root = realpathSync(repositoryRoot);
      if (!lstatSync(root).isDirectory()) throw error;
      return null;
    }
    throw error;
  }
};

export const ensureInsideRoot = (repositoryRoot: string, path: RepositoryPath, allowMissingLeaf: boolean): string => {
  const root = realpathSync(repositoryRoot);
  const canonicalPath = RepositoryPathSchema.parse(path);
  if (canonicalPath === ".") throw new TypeError("repository root is not a file target");

  const segments = canonicalPath.split("/");
  let current = root;
  for (let index = 0; index < segments.length; index += 1) {
    current = join(current, segments[index]!);
    const isLeaf = index === segments.length - 1;
    // A dangling symlink is an existing object, not an absent leaf.
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat === undefined) {
      if (isLeaf && allowMissingLeaf) break;
      throw Object.assign(new TypeError(`repository path component does not exist: ${segments[index]}`), {
        code: "ENOENT" as const,
        proposalCurrentDrift: true as const,
      });
    }
    if (stat.isSymbolicLink())
      throw Object.assign(new TypeError("repository target may not traverse a symlink"), {
        proposalCurrentDrift: true as const,
      });
    if (!isLeaf && !stat.isDirectory()) {
      throw Object.assign(new TypeError("repository target parent must be a directory"), {
        proposalCurrentDrift: true as const,
      });
    }
    if (isLeaf && !stat.isFile()) {
      throw Object.assign(new TypeError("repository target must be a regular file"), {
        proposalCurrentDrift: true as const,
      });
    }
  }

  const resolvedTarget = resolve(root, canonicalPath);
  if (resolvedTarget !== root && !resolvedTarget.startsWith(`${root}${sep}`)) {
    throw new TypeError("repository target escapes the repository root");
  }
  return resolvedTarget;
};

export const enumerateAgentInstructions = async (repositoryRoot: string): Promise<readonly RepositoryPath[]> => {
  const glob = new Bun.Glob("**/AGENTS.md");
  const paths: RepositoryPath[] = [];
  for await (const raw of glob.scan({
    cwd: repositoryRoot,
    dot: true,
    absolute: false,
    followSymlinks: false,
    throwErrorOnBrokenSymlink: true,
    onlyFiles: true,
  })) {
    const path = RepositoryPathSchema.parse(raw);
    ensureInsideRoot(repositoryRoot, path, false);
    paths.push(path);
  }
  return [...new Set(paths)].sort();
};

export const relativeRepositoryPath = (repositoryRoot: string, absolutePath: string): RepositoryPath => {
  const root = realpathSync(repositoryRoot);
  const target = realpathSync(absolutePath);
  const value = relative(root, target).split(sep).join("/");
  return RepositoryPathSchema.parse(value);
};

export const readWorkingTreeMarkdown = (repositoryRoot: string, path: RepositoryPath): string => {
  const canonicalPath = RepositoryPathSchema.parse(path);
  if (!canonicalPath.endsWith(".md")) {
    throw new TypeError("direct lifecycle editing is limited to Markdown files");
  }
  return MarkdownTextSchema.parse(utf8.decode(readWorkingTreeFile(repositoryRoot, canonicalPath)));
};

export const replaceWorkingTreeMarkdown = (
  repositoryRoot: string,
  path: RepositoryPath,
  expectedSha256: Sha256,
  markdown: string,
  requestId?: RunEventId,
): ExpectedHashWriteResult => {
  const canonicalPath = RepositoryPathSchema.parse(path);
  const canonicalMarkdown = MarkdownTextSchema.parse(markdown);
  readWorkingTreeMarkdown(repositoryRoot, canonicalPath);
  const target = ensureInsideRoot(repositoryRoot, canonicalPath, false);
  return replaceRegularFileExpectedHash(
    target,
    Sha256Schema.parse(expectedSha256),
    new TextEncoder().encode(canonicalMarkdown),
    requestId,
  );
};

export const replaceWorkingTreeFile = (
  repositoryRoot: string,
  path: RepositoryPath,
  expectedSha256: Sha256,
  bytes: Uint8Array,
): ExpectedHashWriteResult => {
  const canonicalPath = RepositoryPathSchema.parse(path);
  const target = ensureInsideRoot(repositoryRoot, canonicalPath, false);
  return replaceRegularFileExpectedHash(target, Sha256Schema.parse(expectedSha256), bytes);
};
