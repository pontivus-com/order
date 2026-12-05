import {
  constants,
  chmodSync,
  closeSync,
  existsSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";

import {
  GitCommitSchema,
  GitIdentityValueSchema,
  RepositoryGitIdentitySchema,
  admittedGitIdentityValue,
  gitIdentityValueStatus,
  type RepositoryGitIdentity,
  MarkdownTextSchema,
  RepositoryPathSchema,
  Sha256Schema,
  type ExpectedHashWriteResult,
  type GitCommit,
  type RepositoryPath,
  type RunEvent,
  type RunEventId,
  type Sha256,
  type WorkItemDocumentGitPathStatus,
  type WorkItemDocumentationExpectedPath,
} from "../core/contracts.ts";
import { interpretMarkdownProposal } from "../core/markdown-proposal.ts";
import { createRegularFileExclusive, replaceRegularFileExpectedHash, requireProposalTemporaryAbsent, settleProposalFilePublication } from "./file-write.ts";
export { isFilePublicationUncertain } from "./file-write.ts";
import { runProcess } from "./process.ts";
import { byteEqual, sha256 } from "./runtime.ts";

const utf8 = new TextDecoder("utf-8", { fatal: true });
const gitTimeoutSeconds = 600;

const gitEnvironment = (): Record<string, string> => {
  const path = process.env.PATH;
  if (!path) throw new TypeError("PATH is required for Git");
  return {
    PATH: path,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  };
};

const runGit = async (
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
    throw failure;
  }
  return result.stdout;
};

export const isRepositoryUnavailableFailure = (error: unknown): boolean =>
  error instanceof TypeError && "orderCode" in error && error.orderCode === "REPOSITORY_UNAVAILABLE";

const gitText = async (
  cwd: string,
  args: readonly string[],
  extraEnvironment: Readonly<Record<string, string>> = {},
): Promise<string> => utf8.decode(await runGit(cwd, args, undefined, extraEnvironment)).trim();

export const gitVersion = async (): Promise<string> =>
  gitText(".", ["--version"]);

export const proveRepositoryRoot = async (repositoryRoot: string): Promise<string> => {
  const registeredRoot = realpathSync(repositoryRoot);
  const reported = await gitText(registeredRoot, ["rev-parse", "--show-toplevel"]);
  const reportedRoot = realpathSync(reported);
  if (registeredRoot !== reportedRoot) {
    throw new TypeError(
      `registered repository root ${registeredRoot} does not equal Git root ${reportedRoot}`,
    );
  }
  return registeredRoot;
};

export const resolveHeadCommit = async (repositoryRoot: string): Promise<GitCommit> =>
  GitCommitSchema.parse(
    await gitText(repositoryRoot, [
      "rev-parse",
      "--verify",
      "--end-of-options",
      "HEAD^{commit}",
    ]),
  );

export const verifyCommit = async (
  repositoryRoot: string,
  commit: GitCommit,
): Promise<GitCommit> =>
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

  await runGit(parent, [
    "clone",
    "--no-local",
    "--no-checkout",
    "--",
    source,
    workspace,
  ]);
  const resolved = await verifyCommit(workspace, baseline);
  if (resolved !== baseline) {
    throw new TypeError("fresh checkout could not prove the exact approval baseline");
  }
  await runGit(workspace, ["checkout", "--detach", "--force", baseline]);

  const head = await resolveHeadCommit(workspace);
  if (head !== baseline) throw new TypeError("fresh checkout HEAD does not equal approval baseline");
  const status = await runGit(workspace, [
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
    "--no-renames",
  ]);
  if (status.byteLength !== 0) {
    throw new TypeError("fresh execution checkout is not clean");
  }
};

export type CommittedTreeEntry = Readonly<{
  mode: "100644" | "100755" | "120000" | "160000";
  type: "blob" | "commit";
  objectId: string;
  repositoryPath: RepositoryPath;
}>;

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
  const records = utf8.decode(bytes).split("\0").filter((record) => record.length > 0);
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
): Promise<Uint8Array | null> => {
  const canonicalCommit = GitCommitSchema.parse(commit);
  const canonicalPath = RepositoryPathSchema.parse(path);
  await verifyCommit(repositoryRoot, canonicalCommit);
  const entry = await runGit(repositoryRoot, [
    "ls-tree",
    "-z",
    "--full-tree",
    canonicalCommit,
    "--",
    canonicalPath,
  ]);
  if (entry.byteLength === 0) return null;
  const objectId = parseLsTree(entry, canonicalPath);
  return runGit(repositoryRoot, ["cat-file", "blob", objectId]);
};

export const readCommittedFile = async (
  repositoryRoot: string, commit: GitCommit, path: RepositoryPath,
): Promise<Uint8Array> => {
  const bytes = await readCommittedFileIfPresent(repositoryRoot, commit, path);
  if (bytes === null) throw new TypeError("committed path must resolve to exactly one Git tree entry");
  return bytes;
};

/**
 * Enumerate only the immutable leaf entries of an approved commit. The live
 * working tree is deliberately not consulted; callers receive path, Git mode,
 * object type and object id as facts proved by one recursive NUL-delimited
 * `ls-tree` result.
 */
export const enumerateCommittedTree = async (
  repositoryRoot: string,
  commit: GitCommit,
): Promise<readonly CommittedTreeEntry[]> => {
  const canonicalCommit = GitCommitSchema.parse(commit);
  await verifyCommit(repositoryRoot, canonicalCommit);
  const output = await runGit(repositoryRoot, [
    "ls-tree",
    "-r",
    "-z",
    "--full-tree",
    canonicalCommit,
    "--",
  ]);
  const records = utf8.decode(output).split("\0").filter((record) => record.length > 0);
  const entries = records.map(parseLsTreeRecord);
  const paths = new Set<string>();
  for (const entry of entries) {
    if (paths.has(entry.repositoryPath)) throw new TypeError("committed tree contains a duplicate path");
    paths.add(entry.repositoryPath);
  }
  entries.sort((left, right) => left.repositoryPath < right.repositoryPath ? -1 : left.repositoryPath > right.repositoryPath ? 1 : 0);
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

export const readWorkingTreeFile = (
  repositoryRoot: string,
  path: RepositoryPath,
): Uint8Array => {
  const canonicalPath = RepositoryPathSchema.parse(path);
  const target = ensureInsideRoot(repositoryRoot, canonicalPath, false);
  return new Uint8Array(readFileSync(target));
};

export const readWorkingTreeFileIfPresent = (
  repositoryRoot: string, path: RepositoryPath,
): Uint8Array | null => {
  try { return readWorkingTreeFile(repositoryRoot, path); }
  catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      // Absence of the repository itself is not absence of a draft.
      const root = realpathSync(repositoryRoot);
      if (!lstatSync(root).isDirectory()) throw error;
      return null;
    }
    throw error;
  }
};

const ensureInsideRoot = (
  repositoryRoot: string,
  path: RepositoryPath,
  allowMissingLeaf: boolean,
): string => {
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
      throw Object.assign(new TypeError(`repository path component does not exist: ${segments[index]}`), { code: "ENOENT" as const });
    }
    if (stat.isSymbolicLink()) throw new TypeError("repository target may not traverse a symlink");
    if (!isLeaf && !stat.isDirectory()) {
      throw new TypeError("repository target parent must be a directory");
    }
    if (isLeaf && !stat.isFile()) {
      throw new TypeError("repository target must be a regular file");
    }
  }

  const resolvedTarget = resolve(root, canonicalPath);
  if (resolvedTarget !== root && !resolvedTarget.startsWith(`${root}${sep}`)) {
    throw new TypeError("repository target escapes the repository root");
  }
  return resolvedTarget;
};

export const readProposalBase = (
  repositoryRoot: string,
  path: RepositoryPath,
  baseSha256: Sha256 | null,
): Uint8Array | null => {
  const target = ensureInsideRoot(repositoryRoot, path, baseSha256 === null);
  if (baseSha256 === null) {
    if (lstatSync(target, { throwIfNoEntry: false }) !== undefined)
      throw new TypeError("new proposal target already exists");
    return null;
  }
  const bytes = new Uint8Array(readFileSync(target));
  if (sha256(bytes) !== Sha256Schema.parse(baseSha256))
    throw new TypeError("artifact proposal baseSha256 is stale");
  return bytes;
};

const patchPaths = async (
  repositoryRoot: string,
  patch: Uint8Array,
): Promise<readonly RepositoryPath[]> => {
  const output = await runGit(
    repositoryRoot,
    ["apply", "--numstat", "-z", "-"],
    patch,
  );
  const records = utf8.decode(output).split("\0");
  const paths: RepositoryPath[] = [];

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]!;
    if (record.length === 0) continue;
    const firstTab = record.indexOf("\t");
    const secondTab = firstTab < 0 ? -1 : record.indexOf("\t", firstTab + 1);
    if (firstTab < 0 || secondTab < 0) throw new TypeError("invalid git apply --numstat output");
    const path = record.slice(secondTab + 1);
    if (path.length === 0) {
      throw new TypeError("proposal patches may not rename or copy files");
    }
    paths.push(RepositoryPathSchema.parse(path));
  }

  return [...new Set(paths)].sort();
};

const requireProposalPatchTarget = async (
  repositoryRoot: string,
  patch: Uint8Array,
  canonicalTarget: RepositoryPath,
): Promise<void> => {
  const changedPaths = await patchPaths(repositoryRoot, patch);
  if (changedPaths.length !== 1 || changedPaths[0] !== canonicalTarget) {
    throw new TypeError("proposal patch must modify exactly its canonical targetPath");
  }
};

export type ProposalPatchVerification = Readonly<{
  baseGitMode: "100644" | "100755" | null;
  postimage: Uint8Array;
  postimageSha256: Sha256;
}>;

// Check the exact proposed postimage away from the live repository. A
// single-target patch can still delete its target or turn it into a symlink.
const previewProposalPatch = async (
  repositoryRoot: string,
  canonicalTarget: RepositoryPath,
  target: string,
  baseSha256: Sha256 | null,
  patch: Uint8Array,
  unifiedDiff: string,
): Promise<ProposalPatchVerification> => {
  const scratch = mkdtempSync(join(tmpdir(), "order-proposal-preview-"));
  try {
    const bytes = readProposalBase(repositoryRoot, canonicalTarget, baseSha256);
    const executable = bytes !== null && (lstatSync(target).mode & 0o111) !== 0;
    const baseGitMode = bytes === null ? null : executable ? "100755" : "100644";
    const interpreted = interpretMarkdownProposal(canonicalTarget, baseSha256, bytes, unifiedDiff);
    if (interpreted.kind === "failure") throw new TypeError(interpreted.reason);
    if (bytes !== null) {
      createWorkingTreeFileExclusive(scratch, canonicalTarget, bytes);
      chmodSync(join(scratch, canonicalTarget), lstatSync(target).mode & 0o777);
    }
    await runGit(scratch, ["apply", "--check", "--binary", "-"], patch);
    await runGit(scratch, ["apply", "--binary", "-"], patch);
    const postimage = lstatSync(join(scratch, canonicalTarget), { throwIfNoEntry: false });
    if (!postimage?.isFile() || ((postimage.mode & 0o111) !== 0) !== executable) {
      throw new TypeError("proposal must produce a regular target file with the admitted Git mode");
    }
    const actual = readWorkingTreeFile(scratch, canonicalTarget);
    if (!byteEqual(actual, interpreted.postimage))
      throw new TypeError("Git postimage differs from exact proposal interpretation");
    const postimageSha256 = sha256(actual);
    if (baseSha256 !== null && postimageSha256 === Sha256Schema.parse(baseSha256)) {
      throw new TypeError("proposal postimage must differ from its existing base");
    }
    return { baseGitMode, postimage: actual, postimageSha256 };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};

export const verifyProposalPatchAdoption = async (
  repositoryRoot: string,
  targetPath: RepositoryPath,
  baseSha256: Sha256 | null,
  unifiedDiff: string,
): Promise<ProposalPatchVerification> => {
  const canonicalTarget = RepositoryPathSchema.parse(targetPath);
  const target = ensureInsideRoot(
    repositoryRoot,
    canonicalTarget,
    baseSha256 === null,
  );
  readProposalBase(repositoryRoot, canonicalTarget, baseSha256);

  const patch = new TextEncoder().encode(unifiedDiff);
  await requireProposalPatchTarget(repositoryRoot, patch, canonicalTarget);
  const verification = await previewProposalPatch(
    repositoryRoot,
    canonicalTarget,
    target,
    baseSha256,
    patch,
    unifiedDiff,
  );
  await runGit(repositoryRoot, ["apply", "--check", "--binary", "-"], patch);
  return verification;
};

export const requireProposalIntentStagingAbsent = (
  repositoryRoot: string, targetPath: RepositoryPath, intentId: RunEventId,
): void => requireProposalTemporaryAbsent(ensureInsideRoot(repositoryRoot, targetPath, true), intentId);

export const requireProposalIntentPostimage = (
  repositoryRoot: string, targetPath: RepositoryPath,
  intent: Pick<RunEvent, "event">,
): Uint8Array => {
  const identity = intent.event;
  if (identity.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" ||
      !("postimageSha256" in identity)) {
    throw new TypeError("proposal adoption intent mode/postimage is unproved");
  }
  const target = ensureInsideRoot(repositoryRoot, targetPath, false);
  const observed = new Uint8Array(readFileSync(target));
  const mode = (lstatSync(target).mode & 0o111) === 0 ? "100644" : "100755";
  if (sha256(observed) !== identity.postimageSha256 ||
      mode !== (identity.baseGitMode ?? "100644")) {
    throw new TypeError("proposal target differs from durable intent postimage or mode");
  }
  return observed;
};

export const adoptProposalPatch = async (
  repositoryRoot: string,
  targetPath: RepositoryPath,
  baseSha256: Sha256 | null,
  unifiedDiff: string,
  intent: Pick<RunEvent, "id" | "event">,
  verified?: ProposalPatchVerification,
): Promise<Sha256> => {
  const identity = intent.event;
  if (identity.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" ||
      !("postimageSha256" in identity) ||
      (baseSha256 === null) !== (identity.baseGitMode === null)) {
    throw new TypeError("proposal adoption intent mode/postimage is unproved");
  }
  const canonicalTarget = RepositoryPathSchema.parse(targetPath);
  const patch = new TextEncoder().encode(unifiedDiff);
  const target = ensureInsideRoot(
    repositoryRoot,
    canonicalTarget,
    baseSha256 === null,
  );
  await requireProposalPatchTarget(repositoryRoot, patch, canonicalTarget);
  const requireIntent = (verification: ProposalPatchVerification): void => {
    if (verification.baseGitMode !== identity.baseGitMode ||
        verification.postimageSha256 !== identity.postimageSha256 ||
        sha256(verification.postimage) !== identity.postimageSha256) {
      throw new TypeError("proposal verification differs from durable intent");
    }
  };
  if (verified !== undefined) requireIntent(verified);
  const reconcileApplied = async (): Promise<Sha256> => {
    const observed = requireProposalIntentPostimage(repositoryRoot, canonicalTarget, intent);
    const observedMode = lstatSync(target).mode & 0o777;
    const scratch = mkdtempSync(join(tmpdir(), "order-proposal-reconcile-"));
    try {
      createWorkingTreeFileExclusive(scratch, canonicalTarget, observed);
      chmodSync(join(scratch, canonicalTarget), observedMode);
      await runGit(scratch, ["apply", "--reverse", "--check", "--binary", "-"], patch);
      await runGit(scratch, ["apply", "--reverse", "--binary", "-"], patch);
      // Reverse application of a new-file patch can remove its empty parent
      // directories as well. Prove absence in the isolated scratch tree.
      if (baseSha256 === null
        ? lstatSync(join(scratch, canonicalTarget), { throwIfNoEntry: false }) !== undefined
        : sha256(readWorkingTreeFile(scratch, canonicalTarget)) !== Sha256Schema.parse(baseSha256)) {
        throw new TypeError("proposal reconstructed base does not match recorded base");
      }
      const recovered = baseSha256 === null ? null : readWorkingTreeFile(scratch, canonicalTarget);
      const interpreted = interpretMarkdownProposal(canonicalTarget, baseSha256, recovered, unifiedDiff);
      if (interpreted.kind === "failure") throw new TypeError(interpreted.reason);
      if (!byteEqual(interpreted.postimage, observed))
        throw new TypeError("observed target differs from exact proposal interpretation");
      await runGit(scratch, ["apply", "--check", "--binary", "-"], patch);
      await runGit(scratch, ["apply", "--binary", "-"], patch);
      const replayMode = lstatSync(join(scratch, canonicalTarget)).mode;
      if (!byteEqual(readWorkingTreeFile(scratch, canonicalTarget), observed) ||
          (replayMode & 0o111) !== (observedMode & 0o111)) {
        throw new TypeError("proposal forward replay does not match observed target bytes and Git mode");
      }
      if (!byteEqual(readWorkingTreeFile(repositoryRoot, canonicalTarget), observed) ||
          (lstatSync(target).mode & 0o777) !== observedMode) {
        throw new TypeError("proposal target changed during adoption reconciliation");
      }
      return settleProposalFilePublication(target, intent.id, baseSha256,
        identity.baseGitMode, identity.postimageSha256, observed, true);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  };

  const reconcileStaged = (): Sha256 | null => {
    const temporary = join(dirname(target), `.order-write-${intent.id}.tmp`);
    const initial = lstatSync(temporary, { throwIfNoEntry: false });
    if (initial === undefined) return null;
    const uid = process.getuid?.();
    const expectedMode = identity.baseGitMode ?? "100644";
    if (uid === undefined || !initial.isFile() || initial.isSymbolicLink() ||
        initial.uid !== uid || initial.nlink !== 1 ||
        (initial.mode & 0o777) !== (expectedMode === "100644" ? 0o644 : 0o755)) {
      throw new TypeError("proposal intent staging custody is unproved");
    }
    const targetStat = lstatSync(target, { throwIfNoEntry: false });
    if (targetStat !== undefined) {
      if (targetStat.isSymbolicLink() || !targetStat.isFile()) {
        throw new TypeError("proposal target must be a regular file");
      }
      const currentHash = sha256(readFileSync(target));
      if (currentHash !== baseSha256) {
        if (currentHash === identity.postimageSha256) return null;
        throw new TypeError("proposal target differs from durable intent base and postimage");
      }
    } else if (baseSha256 !== null) {
      throw new TypeError("proposal intent base is absent");
    }
    const descriptor = openSync(temporary, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const before = fstatSync(descriptor);
      const staged = new Uint8Array(readFileSync(descriptor));
      if (before.dev !== initial.dev || before.ino !== initial.ino ||
          before.uid !== uid || before.nlink !== 1 ||
          (before.mode & 0o777) !== (expectedMode === "100644" ? 0o644 : 0o755) ||
          sha256(staged) !== identity.postimageSha256) {
        throw new TypeError("proposal intent staging is not the complete admitted postimage");
      }
      const after = lstatSync(temporary);
      const held = fstatSync(descriptor);
      if (after.dev !== before.dev || after.ino !== before.ino || after.mode !== before.mode ||
          after.uid !== uid || after.nlink !== before.nlink || after.size !== before.size ||
          held.size !== before.size || held.mtimeMs !== before.mtimeMs ||
          held.ctimeMs !== before.ctimeMs ||
          !byteEqual(new Uint8Array(readFileSync(temporary)), staged)) {
        throw new TypeError("proposal intent staging changed before settlement");
      }
      const current = lstatSync(target, { throwIfNoEntry: false });
      if (baseSha256 === null) {
        if (current !== undefined) throw new TypeError("proposal target changed before publication");
        linkSync(temporary, target);
      } else {
        if (current === undefined || current.isSymbolicLink() || !current.isFile() ||
            sha256(readFileSync(target)) !== baseSha256) {
          throw new TypeError("proposal target changed before publication");
        }
        renameSync(temporary, target);
      }
      fsyncSync(descriptor);
      return settleProposalFilePublication(target, intent.id, baseSha256,
        identity.baseGitMode, identity.postimageSha256, staged, true);
    } finally {
      closeSync(descriptor);
    }
  };

  if (lstatSync(target, { throwIfNoEntry: false }) !== undefined) {
    const currentHash = sha256(readWorkingTreeFile(repositoryRoot, canonicalTarget));
    if (currentHash === identity.postimageSha256 || currentHash !== baseSha256) {
      return reconcileApplied();
    }
  }
  const staged = reconcileStaged();
  if (staged !== null) return staged;
  // A new intent consumes the original scratch-proved bytes. Recovery may
  // reconstruct them only from the exact admitted base and compare against the
  // persisted intent before performing any publication.
  const verification = verified ?? await previewProposalPatch(
    repositoryRoot, canonicalTarget, target, baseSha256, patch, unifiedDiff,
  );
  requireIntent(verification);
  return settleProposalFilePublication(target, intent.id, baseSha256,
    identity.baseGitMode, identity.postimageSha256, verification.postimage, false);
};

export const enumerateAgentInstructions = async (
  repositoryRoot: string,
): Promise<readonly RepositoryPath[]> => {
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

const opaqueRepositoryPaths = async (
  workspace: string,
  index: string,
): Promise<readonly string[]> => {
  const output = await runGit(workspace, [
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
    "--no-renames",
  ]);
  const paths = new Set<string>();
  const statusRecords = utf8.decode(output).split("\0").filter((record) => record.length > 0);
  for (const record of statusRecords) {
    if (record.length < 4 || record[2] !== " ") {
      throw new TypeError("invalid git status porcelain record");
    }
    const path = record.slice(3);
    if (path.endsWith("/")) paths.add(path.slice(0, -1));
  }

  const indexRecords = utf8.decode(await runGit(
    workspace,
    ["ls-files", "--stage", "-z"],
    undefined,
    { GIT_INDEX_FILE: index },
  )).split("\0").filter((record) => record.length > 0);
  for (const record of indexRecords) {
    const tab = record.indexOf("\t");
    if (tab < 0) throw new TypeError("invalid git ls-files index record");
    const mode = record.slice(0, tab).split(" ")[0];
    if (mode === "160000") paths.add(record.slice(tab + 1));
  }

  return [...paths].sort();
};

export type CandidateCapture = Readonly<{
  patch: Uint8Array;
  patchSha256: Sha256;
  changedPaths: readonly RepositoryPath[];
}>;

export const captureCandidate = async (
  workspace: string,
): Promise<CandidateCapture> => {
  const directory = mkdtempSync(join(tmpdir(), "order-index-"));
  const index = join(directory, "index");

  try {
    await runGit(workspace, ["read-tree", "HEAD"], undefined, { GIT_INDEX_FILE: index });
    const opaquePaths = await opaqueRepositoryPaths(workspace, index);
    // Stage the full candidate in the private index before diffing against
    // HEAD. Intent-to-add hides tracked deletions from a working-tree diff,
    // which would silently drop removed material from the proposal patch.
    await runGit(
      workspace,
      ["add", "--all", "--", "."],
      undefined,
      { GIT_INDEX_FILE: index },
    );
    if (opaquePaths.length > 0) {
      await runGit(
        workspace,
        ["--literal-pathspecs", "reset", "--", ...opaquePaths],
        undefined,
        { GIT_INDEX_FILE: index },
      );
    }
    const patch = await runGit(
      workspace,
      [
        "diff",
        "--cached",
        "--binary",
        "--full-index",
        "--no-renames",
        "--no-ext-diff",
        "--ignore-submodules=all",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "HEAD",
        "--",
        ".",
      ],
      undefined,
      { GIT_INDEX_FILE: index },
    );
    const changedPaths = patch.byteLength === 0
      ? []
      : await patchPaths(workspace, patch);
    return {
      patch,
      patchSha256: sha256(patch),
      changedPaths,
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

const candidateCaptureIdentityMatches = (
  left: Pick<CandidateCapture, "patchSha256" | "changedPaths">,
  right: Pick<CandidateCapture, "patchSha256" | "changedPaths">,
): boolean =>
  left.patchSha256 === right.patchSha256 &&
  left.changedPaths.length === right.changedPaths.length &&
  left.changedPaths.every((path, index) => path === right.changedPaths[index]);

export const materializeStageInspectionWorkspace = async (
  sourceRepositoryRoot: string,
  workspace: string,
  baselineCommit: GitCommit,
): Promise<Sha256> => {
  const source = await proveRepositoryRoot(sourceRepositoryRoot);
  const baseline = GitCommitSchema.parse(baselineCommit);
  const sourceHead = await resolveHeadCommit(source);
  if (sourceHead !== baseline) {
    throw new TypeError("STAGE source HEAD does not equal the Run baseline");
  }

  const admitted = await captureCandidate(source);
  await createFreshCheckout(source, workspace, baseline);
  if (admitted.patch.byteLength > 0) {
    await runGit(workspace, ["apply", "--binary", "-"], admitted.patch);
  }

  const regenerated = await captureCandidate(workspace);
  if (!candidateCaptureIdentityMatches(admitted, regenerated)) {
    throw new TypeError("STAGE workspace does not reproduce the exact admitted Git-visible delta");
  }

  const sourceAfterMaterialization = await captureCandidate(source);
  if (!candidateCaptureIdentityMatches(admitted, sourceAfterMaterialization)) {
    throw new TypeError("STAGE source repository drifted while materializing the inspection workspace");
  }
  if (await resolveHeadCommit(source) !== baseline) {
    throw new TypeError("STAGE source HEAD drifted while materializing the inspection workspace");
  }

  return admitted.patchSha256;
};

const pathIsInside = (root: string, target: string): boolean => {
  const delta = relative(root, target);
  return delta === "" || (delta !== ".." && !delta.startsWith(`..${sep}`) && !delta.startsWith("/"));
};

export const workspaceSymlinkPaths = (
  workspace: string,
): readonly RepositoryPath[] => {
  const root = realpathSync(workspace);
  const paths: RepositoryPath[] = [];

  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      const stat = lstatSync(absolute);
      if (stat.isSymbolicLink()) {
        paths.push(
          RepositoryPathSchema.parse(
            relative(root, absolute).replaceAll("\\", "/"),
          ),
        );
        continue;
      }
      if (stat.isDirectory()) visit(absolute);
    }
  };

  visit(root);
  return [...new Set(paths)].sort();
};

export const proveWorkspaceEscapeConstraints = (
  workspace: string,
  editPaths: readonly RepositoryPath[] = [],
): void => {
  const root = realpathSync(workspace);

  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      const stat = lstatSync(absolute);
      if (entry.name === "AGENTS.md" && (!stat.isFile() || stat.isSymbolicLink())) {
        throw new TypeError("AGENTS.md must be a regular non-symlink file in the admitted workspace");
      }
      if (stat.isSymbolicLink()) {
        const target = realpathSync(absolute);
        if (!pathIsInside(root, target)) {
          throw new TypeError(`workspace symlink escapes admitted workspace: ${relative(root, absolute)}`);
        }
        continue;
      }
      if (stat.isDirectory()) visit(absolute);
    }
  };
  visit(root);

  for (const rawPath of editPaths) {
    const repositoryPath = RepositoryPathSchema.parse(rawPath);
    const segments = repositoryPath.split("/");
    let current = root;
    for (const segment of segments) {
      current = join(current, segment);
      if (!existsSync(current)) break;
      const stat = lstatSync(current);
      if (stat.isSymbolicLink()) {
        throw new TypeError(`signed edit path traverses a symlink: ${repositoryPath}`);
      }
    }
    const parent = resolve(root, dirname(repositoryPath));
    if (!pathIsInside(root, parent)) {
      throw new TypeError(`signed edit path escapes admitted workspace: ${repositoryPath}`);
    }
  }
};

export const replayAndVerifyCandidate = async (
  sourceRepositoryRoot: string,
  replayWorkspace: string,
  baselineCommit: GitCommit,
  expected: Readonly<{
    patch: Uint8Array;
    patchSha256: Sha256;
    changedPaths: readonly RepositoryPath[];
  }>,
): Promise<void> => {
  if (sha256(expected.patch) !== Sha256Schema.parse(expected.patchSha256)) {
    throw new TypeError("candidate patch bytes do not match their recorded SHA-256");
  }

  await createFreshCheckout(sourceRepositoryRoot, replayWorkspace, baselineCommit);
  await runGit(replayWorkspace, ["apply", "--binary", "-"], expected.patch);

  const regenerated = await captureCandidate(replayWorkspace);
  if (regenerated.patchSha256 !== expected.patchSha256) {
    throw new TypeError("candidate replay did not regenerate the exact patch hash");
  }
  if (
    regenerated.changedPaths.length !== expected.changedPaths.length ||
    regenerated.changedPaths.some((path, index) => path !== expected.changedPaths[index])
  ) {
    throw new TypeError("candidate replay did not regenerate the exact changed-path set");
  }
};

export const relativeRepositoryPath = (
  repositoryRoot: string,
  absolutePath: string,
): RepositoryPath => {
  const root = realpathSync(repositoryRoot);
  const target = realpathSync(absolutePath);
  const value = relative(root, target).split(sep).join("/");
  return RepositoryPathSchema.parse(value);
};


export const readWorkingTreeMarkdown = (
  repositoryRoot: string,
  path: RepositoryPath,
): string => {
  const canonicalPath = RepositoryPathSchema.parse(path);
  if (!canonicalPath.endsWith(".md")) {
    throw new TypeError("direct lifecycle editing is limited to Markdown files");
  }
  return MarkdownTextSchema.parse(
    utf8.decode(readWorkingTreeFile(repositoryRoot, canonicalPath)),
  );
};

export const replaceWorkingTreeMarkdown = (
  repositoryRoot: string,
  path: RepositoryPath,
  expectedSha256: Sha256,
  markdown: string,
): ExpectedHashWriteResult => {
  const canonicalPath = RepositoryPathSchema.parse(path);
  const canonicalMarkdown = MarkdownTextSchema.parse(markdown);
  readWorkingTreeMarkdown(repositoryRoot, canonicalPath);
  const target = ensureInsideRoot(repositoryRoot, canonicalPath, false);
  return replaceRegularFileExpectedHash(
    target,
    Sha256Schema.parse(expectedSha256),
    new TextEncoder().encode(canonicalMarkdown),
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
  return replaceRegularFileExpectedHash(
    target,
    Sha256Schema.parse(expectedSha256),
    bytes,
  );
};

type RepositoryDocumentationGitStatus = Readonly<{
  headCommit: GitCommit;
  branch: string | null;
  authorName: string | null;
  authorEmail: string | null;
  operationActive: boolean;
  paths: readonly WorkItemDocumentGitPathStatus[];
}>;

const gitProcess = async (
  cwd: string,
  args: readonly string[],
  extraEnvironment: Readonly<Record<string, string>> = {},
) =>
  runProcess(
    ["git", ...args],
    cwd,
    { ...gitEnvironment(), ...extraEnvironment },
    gitTimeoutSeconds,
  );

const optionalGitText = async (
  cwd: string,
  args: readonly string[],
): Promise<string | null> => {
  const result = await gitProcess(cwd, args);
  if (result.timedOut || result.cancelled) {
    throw new TypeError(`git ${args[0] ?? ""} did not complete`);
  }
  if (result.exitCode === 1) return null;
  if (result.exitCode !== 0) {
    const detail = utf8.decode(result.stderr).trim();
    throw new TypeError(
      `git ${args[0] ?? ""} failed with exit ${result.exitCode}${detail ? `: ${detail}` : ""}`,
    );
  }
  const value = utf8.decode(result.stdout).trim();
  return value.length === 0 ? null : value;
};

const directLocalGitValues = async (
  repositoryRoot: string, key: "user.name" | "user.email",
): Promise<readonly string[]> => {
  const result = await gitProcess(repositoryRoot, ["config", "--local", "--no-includes", "--null", "--get-all", key]);
  if (result.timedOut || result.cancelled) throw new TypeError("Git identity observation did not complete");
  if (result.exitCode === 1 && result.stdout.length === 0 && result.stderr.length === 0) return [];
  if (result.exitCode !== 0) throw new TypeError("Git identity observation failed for " + key);
  const output = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(result.stdout);
  if (!output.endsWith("\0")) throw new TypeError("Git identity observation is not NUL terminated");
  return output.slice(0, -1).split("\0");
};

export const repositoryLocalIdentity = async (repositoryRoot: string): Promise<RepositoryGitIdentity> => {
  if (await proveRepositoryRoot(repositoryRoot) !== repositoryRoot)
    throw new TypeError("Git identity requires the exact canonical repository root");
  return RepositoryGitIdentitySchema.parse({
    authorNameValues: await directLocalGitValues(repositoryRoot, "user.name"),
    authorEmailValues: await directLocalGitValues(repositoryRoot, "user.email"),
  });
};

const sameIdentityValues = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((value, index) => value === b[index]);
const sameGitIdentity = (a: RepositoryGitIdentity, b: RepositoryGitIdentity): boolean =>
  sameIdentityValues(a.authorNameValues, b.authorNameValues) &&
  sameIdentityValues(a.authorEmailValues, b.authorEmailValues);

const gitIdentityFields = [
  ["authorNameValues", "user.name"],
  ["authorEmailValues", "user.email"],
] as const;

// Restore only values this invocation can attribute to its own successful
// writes; unrelated or externally changed values are never overwritten.
export const restoreRepositoryLocalIdentity = async (
  repositoryRoot: string,
  before: RepositoryGitIdentity,
  written: RepositoryGitIdentity,
): Promise<void> => {
  let unresolved = false;
  for (const [field,key] of [...gitIdentityFields].reverse()) {
    if (sameIdentityValues(before[field],written[field])) continue;
    try {
      const observed = await repositoryLocalIdentity(repositoryRoot);
      if (!sameIdentityValues(observed[field],written[field]) ||
          written[field].length !== 1 || before[field].length > 1) {
        unresolved = true; continue;
      }
      const prior = before[field];
      if (prior.length === 0)
        await runGit(repositoryRoot,["config","--local","--no-includes","--fixed-value","--unset",key,written[field][0]!]);
      else
        await runGit(repositoryRoot,["config","--local","--no-includes","--fixed-value",key,prior[0]!,written[field][0]!]);
      if (!sameIdentityValues((await repositoryLocalIdentity(repositoryRoot))[field],prior))
        unresolved = true;
    } catch { unresolved = true; }
  }
  if (unresolved) throw new TypeError("Git identity compensation could not safely restore invocation-owned values; inspect repository Settings");
};

export const repairRepositoryLocalIdentity = async (
  repositoryRoot: string,
  expected: RepositoryGitIdentity,
  authorName: string,
  authorEmail: string,
): Promise<RepositoryGitIdentity> => {
  const before = RepositoryGitIdentitySchema.parse(expected);
  const desiredName = GitIdentityValueSchema.parse(authorName);
  const desiredEmail = GitIdentityValueSchema.parse(authorEmail);
  if ([before.authorNameValues, before.authorEmailValues].some(values =>
    ["INVALID", "AMBIGUOUS"].includes(gitIdentityValueStatus(values))))
    throw new TypeError("ambiguous or invalid direct-local Git values require explicit repository repair");
  let anticipated = before;
  const requireExpected = async (): Promise<void> => {
    if (!sameGitIdentity(await repositoryLocalIdentity(repositoryRoot), anticipated))
      throw new TypeError("repository-local Git identity changed since observation");
  };
  const changes = [
    ["authorNameValues", "user.name", desiredName],
    ["authorEmailValues", "user.email", desiredEmail],
  ] as const;
  try {
    await requireExpected();
    for (const [field, key, desired] of changes) {
      await requireExpected();
      if (admittedGitIdentityValue(before[field]) === desired) continue;
      // A missing direct value must be appended, never replace a concurrent value.
      // For a singleton, constrain the write to the exact observed value. Git's
      // fixed-value operation is not compare-and-swap; readback remains mandatory.
      await runGit(repositoryRoot, before[field].length === 0
        ? ["config", "--local", "--no-includes", "--add", key, desired]
        : ["config", "--local", "--no-includes", "--fixed-value", key, desired, before[field][0]!]);
      anticipated = { ...anticipated, [field]: [desired] };
      await requireExpected();
    }
    const observed = await repositoryLocalIdentity(repositoryRoot);
    if (!sameGitIdentity(observed, anticipated)) throw new TypeError("Git identity readback changed");
    return observed;
  } catch (error) {
    try { await restoreRepositoryLocalIdentity(repositoryRoot,before,anticipated); }
    catch (recovery) { throw new AggregateError([error,recovery],"Git identity repair recovery incomplete: "+String(recovery)); }
    throw error;
  }
};

const attachedBranch = async (repositoryRoot: string): Promise<string | null> => {
  const symbolic = await optionalGitText(repositoryRoot, ["symbolic-ref", "-q", "HEAD"]);
  if (symbolic === null) return null;
  if (!symbolic.startsWith("refs/heads/")) {
    throw new TypeError("HEAD symbolic ref is not a local branch");
  }
  return symbolic.slice("refs/heads/".length);
};

export const gitOperationActive = async (repositoryRoot: string): Promise<boolean> => {
  for (const marker of [
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "REBASE_HEAD",
    "rebase-merge",
    "rebase-apply",
    "sequencer",
    "BISECT_LOG",
  ]) {
    const path = await gitText(repositoryRoot, ["rev-parse", "--git-path", marker]);
    const absolute = resolve(repositoryRoot, path);
    if (existsSync(absolute)) return true;
  }
  return false;
};

const pathIsIgnored = async (
  repositoryRoot: string,
  path: RepositoryPath,
): Promise<boolean> => {
  const result = await gitProcess(repositoryRoot, ["check-ignore", "-q", "--", path]);
  if (result.timedOut || result.cancelled) {
    throw new TypeError("git check-ignore did not complete");
  }
  if (result.exitCode === 0) return true;
  if (result.exitCode === 1) return false;
  const detail = utf8.decode(result.stderr).trim();
  throw new TypeError(
    `git check-ignore failed with exit ${result.exitCode}${detail ? `: ${detail}` : ""}`,
  );
};

const currentPathStatus = async (
  repositoryRoot: string,
  headCommit: GitCommit,
  path: RepositoryPath,
): Promise<WorkItemDocumentGitPathStatus> => {
  const canonicalPath = RepositoryPathSchema.parse(path);
  const unmerged = (await runGit(
    repositoryRoot,
    ["ls-files", "-u", "-z", "--", canonicalPath],
  )).byteLength !== 0;

  let workingTreeBytes: Uint8Array | null = null;
  try {
    workingTreeBytes = readWorkingTreeFile(repositoryRoot, canonicalPath);
  } catch {
    workingTreeBytes = null;
  }

  let headBytes: Uint8Array | null = null;
  try {
    headBytes = await readCommittedFile(repositoryRoot, headCommit, canonicalPath);
  } catch {
    headBytes = null;
  }

  const workingTreeSha256 = workingTreeBytes === null ? null : sha256(workingTreeBytes);
  const headSha256 = headBytes === null ? null : sha256(headBytes);
  const ignored = await pathIsIgnored(repositoryRoot, canonicalPath);

  const state = unmerged
    ? "UNMERGED"
    : ignored && headBytes === null
      ? "IGNORED"
      : workingTreeBytes !== null && headBytes !== null
        ? workingTreeSha256 === headSha256 ? "MATCHES_HEAD" : "MODIFIED"
        : workingTreeBytes !== null
          ? "UNTRACKED"
          : headBytes !== null
            ? "DELETED"
            : "MISSING";

  return {
    repositoryPath: canonicalPath,
    workingTreeSha256,
    headSha256,
    state,
  };
};

export const inspectDocumentationGit = async (
  repositoryRoot: string,
  repositoryPaths: readonly RepositoryPath[],
): Promise<RepositoryDocumentationGitStatus> => {
  const paths = [...new Set(
    repositoryPaths.map((path) => RepositoryPathSchema.parse(path)),
  )].sort();
  if (paths.length === 0) {
    throw new TypeError("documentation Git status requires at least one governed path");
  }
  const headCommit = await resolveHeadCommit(repositoryRoot);
  const branch = await attachedBranch(repositoryRoot);
  const identity = await repositoryLocalIdentity(repositoryRoot);
  const authorName = admittedGitIdentityValue(identity.authorNameValues);
  const authorEmail = admittedGitIdentityValue(identity.authorEmailValues);
  const operationActive = await gitOperationActive(repositoryRoot);
  const statuses: WorkItemDocumentGitPathStatus[] = [];
  for (const path of paths) {
    statuses.push(await currentPathStatus(repositoryRoot, headCommit, path));
  }
  return {
    headCommit,
    branch,
    authorName,
    authorEmail,
    operationActive,
    paths: statuses,
  };
};

const localIdentityEnvironment = (
  authorName: string,
  authorEmail: string,
): Readonly<Record<string, string>> => ({
  GIT_AUTHOR_NAME: authorName,
  GIT_AUTHOR_EMAIL: authorEmail,
  GIT_COMMITTER_NAME: authorName,
  GIT_COMMITTER_EMAIL: authorEmail,
});

export const commitDocumentationPaths = async (
  repositoryRoot: string,
  expectedHeadCommit: GitCommit,
  expectedPaths: readonly WorkItemDocumentationExpectedPath[],
  message: string,
): Promise<GitCommit> => {
  const expectedHead = GitCommitSchema.parse(expectedHeadCommit);
  const paths = expectedPaths
    .map((entry) => ({
      repositoryPath: RepositoryPathSchema.parse(entry.repositoryPath),
      sha256: entry.sha256 === null ? null : Sha256Schema.parse(entry.sha256),
    }))
    .sort((left, right) => left.repositoryPath.localeCompare(right.repositoryPath));

  if (
    paths.length === 0 ||
    new Set(paths.map((entry) => entry.repositoryPath)).size !== paths.length
  ) {
    throw new TypeError("documentation commit requires unique expected paths");
  }
  if (message.length === 0 || message.includes("\n") || message.includes("\r")) {
    throw new TypeError("documentation commit message must be one non-empty line");
  }

  const status = await inspectDocumentationGit(
    repositoryRoot,
    paths.map((entry) => entry.repositoryPath),
  );
  if (status.headCommit !== expectedHead) {
    throw new TypeError("documentation commit HEAD changed");
  }
  if (status.branch === null) {
    throw new TypeError("documentation commit requires attached local branch");
  }
  if (status.operationActive) {
    throw new TypeError("documentation commit is blocked by active Git operation");
  }
  if (status.authorName === null || status.authorEmail === null) {
    throw new TypeError("documentation commit requires repository-local Git identity");
  }

  const statusByPath = new Map(
    status.paths.map((entry) => [entry.repositoryPath, entry] as const),
  );
  const untracked: RepositoryPath[] = [];
  for (const expected of paths) {
    const current = statusByPath.get(expected.repositoryPath);
    if (current === undefined) {
      throw new TypeError("documentation commit path status is missing");
    }
    if (expected.sha256 === null) {
      if (
        current.state !== "DELETED" ||
        current.workingTreeSha256 !== null ||
        current.headSha256 === null
      ) {
        throw new TypeError("documentation deletion proof does not match current state");
      }
      continue;
    }
    if (
      current.state !== "MODIFIED" &&
      current.state !== "UNTRACKED"
    ) {
      throw new TypeError("documentation path is not a committable working-tree change");
    }
    if (current.workingTreeSha256 !== expected.sha256) {
      throw new TypeError("documentation path hash changed");
    }
    if (current.state === "UNTRACKED") untracked.push(current.repositoryPath);
  }

  const identity = localIdentityEnvironment(status.authorName, status.authorEmail);
  const introducedIntent: RepositoryPath[] = [];
  try {
    for (const path of untracked) {
      const priorIndex = await runGit(repositoryRoot, ["ls-files", "--stage", "-z", "--", path]);
      if (priorIndex.byteLength !== 0) {
        throw new TypeError("untracked documentation path unexpectedly has an index entry");
      }
      await runGit(repositoryRoot, ["add", "--intent-to-add", "--", path]);
      introducedIntent.push(path);
    }

    const literalPaths = paths.map((entry) => entry.repositoryPath);
    await runGit(
      repositoryRoot,
      ["commit", "--dry-run", "--only", "-m", message, "--", ...literalPaths],
      undefined,
      identity,
    );
    await runGit(
      repositoryRoot,
      ["commit", "--only", "-m", message, "--", ...literalPaths],
      undefined,
      identity,
    );
  } catch (error) {
    for (const path of introducedIntent) {
      await runGit(repositoryRoot, ["update-index", "--force-remove", "--", path])
        .catch(() => undefined);
    }
    throw error;
  }

  const committed = await resolveHeadCommit(repositoryRoot);
  if (committed === expectedHead) {
    throw new TypeError("documentation commit did not advance HEAD");
  }

  for (const expected of paths) {
    if (expected.sha256 === null) {
      try {
        await readCommittedFile(repositoryRoot, committed, expected.repositoryPath);
      } catch {
        continue;
      }
      throw new TypeError(
        "COMMIT_VERIFICATION_FAILED: deleted documentation path remains in commit",
      );
    }
    let bytes: Uint8Array;
    try {
      bytes = await readCommittedFile(repositoryRoot, committed, expected.repositoryPath);
    } catch (error) {
      throw new TypeError(
        "COMMIT_VERIFICATION_FAILED: committed documentation path is missing",
        { cause: error },
      );
    }
    if (sha256(bytes) !== expected.sha256) {
      throw new TypeError(
        "COMMIT_VERIFICATION_FAILED: committed documentation bytes differ from reviewed hash",
      );
    }
  }

  return committed;
};

/** Isolated manual-test checkout; no Run or retained proof mutation. */
export const prepareCandidateTestCopy = async (
  sourceRepositoryRoot: string, baselineCommit: GitCommit,
  expected: Readonly<{patch: Uint8Array; patchSha256: Sha256; changedPaths: readonly RepositoryPath[]}>,
): Promise<string> => {
  const parent = mkdtempSync(join(tmpdir(),"order-acceptance-"));
  const workspace = join(parent,"candidate");
  try {
    await replayAndVerifyCandidate(sourceRepositoryRoot,workspace,baselineCommit,expected);
    return realpathSync(workspace);
  } catch (error) {
    rmSync(parent,{recursive:true,force:true});
    throw error;
  }
};
