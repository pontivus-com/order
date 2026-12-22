import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import {
  type EvidencePath,
  EvidencePathSchema,
  type EvidenceRef,
  EvidenceRefSchema,
  type GitCommit,
  GitCommitSchema,
  type OperationId,
  OperationIdSchema,
  type RepositoryPath,
  RepositoryPathSchema,
  type RunId,
  RunIdSchema,
  type Sha256,
  Sha256Schema,
} from "../core/contracts.ts";
import { processOutputLimitBytes } from "./process.ts";
import { patchPaths } from "./proposal-patch.ts";
import { createFreshCheckout, proveRepositoryRoot, resolveHeadCommit, runGit, utf8 } from "./repository.ts";
import { sha256, writeRunEvidenceBytes } from "./runtime.ts";

export type CandidateCapture = Readonly<{
  patch: Uint8Array;
  patchSha256: Sha256;
  changedPaths: readonly RepositoryPath[];
}>;
export const captureCandidate = async (workspace: string): Promise<CandidateCapture> => {
  const directory = mkdtempSync(join(tmpdir(), "order-index-"));
  const index = join(directory, "index");

  try {
    await runGit(workspace, ["read-tree", "HEAD"], undefined, { GIT_INDEX_FILE: index });
    const opaquePaths = await opaqueRepositoryPaths(workspace, index);
    // Stage the full candidate in the private index before diffing against
    // HEAD. Intent-to-add hides tracked deletions from a working-tree diff,
    // which would silently drop removed material from the proposal patch.
    await runGit(workspace, ["add", "--all", "--", "."], undefined, { GIT_INDEX_FILE: index });
    if (opaquePaths.length > 0) {
      await runGit(workspace, ["--literal-pathspecs", "reset", "--", ...opaquePaths], undefined, {
        GIT_INDEX_FILE: index,
      });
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
    const changedPaths = patch.byteLength === 0 ? [] : await patchPaths(workspace, patch);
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
  if ((await resolveHeadCommit(source)) !== baseline) {
    throw new TypeError("STAGE source HEAD drifted while materializing the inspection workspace");
  }

  return admitted.patchSha256;
};
const pathIsInside = (root: string, target: string): boolean => {
  const delta = relative(root, target);
  return delta === "" || (delta !== ".." && !delta.startsWith(`..${sep}`) && !delta.startsWith("/"));
};
export const workspaceSymlinkPaths = (workspace: string): readonly RepositoryPath[] => {
  const root = realpathSync(workspace);
  const paths: RepositoryPath[] = [];

  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      const stat = lstatSync(absolute);
      if (stat.isSymbolicLink()) {
        paths.push(RepositoryPathSchema.parse(relative(root, absolute).replaceAll("\\", "/")));
        continue;
      }
      if (stat.isDirectory()) visit(absolute);
    }
  };

  visit(root);
  return [...new Set(paths)].sort();
};
export const proveWorkspaceEscapeConstraints = (workspace: string, editPaths: readonly RepositoryPath[] = []): void => {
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
export const prepareCandidateTestCopy = async (
  sourceRepositoryRoot: string,
  baselineCommit: GitCommit,
  expected: Readonly<{ patch: Uint8Array; patchSha256: Sha256; changedPaths: readonly RepositoryPath[] }>,
): Promise<string> => {
  const parent = mkdtempSync(join(tmpdir(), "order-acceptance-"));
  const workspace = join(parent, "candidate");
  try {
    await replayAndVerifyCandidate(sourceRepositoryRoot, workspace, baselineCommit, expected);
    return realpathSync(workspace);
  } catch (error) {
    rmSync(parent, { recursive: true, force: true });
    throw error;
  }
};
/** Only the disposable directory created by prepareCandidateTestCopy is passed here. */
export const discardCandidateTestCopy = (workspace: string): void => {
  const parent = dirname(workspace);
  if (
    dirname(parent) !== realpathSync(tmpdir()) ||
    !parent.slice(dirname(parent).length + 1).startsWith("order-acceptance-") ||
    workspace !== join(parent, "candidate")
  )
    throw new TypeError("invalid disposable candidate checkout");
  rmSync(parent, { recursive: true, force: true });
};

const opaqueRepositoryPaths = async (workspace: string, index: string): Promise<readonly string[]> => {
  const output = await runGit(workspace, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"]);
  const paths = new Set<string>();
  const statusRecords = utf8
    .decode(output)
    .split("\0")
    .filter((record) => record.length > 0);
  for (const record of statusRecords) {
    if (record.length < 4 || record[2] !== " ") {
      throw new TypeError("invalid git status porcelain record");
    }
    const path = record.slice(3);
    if (path.endsWith("/")) paths.add(path.slice(0, -1));
  }

  const indexRecords = utf8
    .decode(await runGit(workspace, ["ls-files", "--stage", "-z"], undefined, { GIT_INDEX_FILE: index }))
    .split("\0")
    .filter((record) => record.length > 0);
  for (const record of indexRecords) {
    const tab = record.indexOf("\t");
    if (tab < 0) throw new TypeError("invalid git ls-files index record");
    const mode = record.slice(0, tab).split(" ")[0];
    if (mode === "160000") paths.add(record.slice(tab + 1));
  }

  return [...paths].sort();
};

// §40.1/§14 signed READ_ONLY operation custody. A disposable copy reproduces
// the exact current Run state; nothing in the copy, its outputs or its state is
// ever promoted into candidate state. REVIEWER replays the verified candidate;
// BUILDER/REMEDIATOR replay the captured live Git-visible delta onto a fresh
// baseline checkout. The copy is reclaimed only after the executing callback
// has drained its process group.
export type ReadOnlyOperationRole = "REVIEWER" | "BUILDER" | "REMEDIATOR";
export type ReadOnlyOperationEvidenceGuard = (bytes: Uint8Array) => void;

export type ReadOnlyOperationWorkspaceInput<T> = Readonly<{
  /** Clean baseline repository used as the fresh-checkout clone source. */
  sourceRepositoryRoot: string;
  /** Live Run workspace holding the BUILDER/REMEDIATOR Git-visible delta. */
  liveRepositoryRoot?: string;
  baselineCommit: GitCommit;
  role: ReadOnlyOperationRole;
  /** Signed candidate capture: the verified candidate for REVIEWER, the live
   * Git-visible capture for BUILDER/REMEDIATOR. */
  expected: CandidateCapture;
  stateRoot: string;
  runId: RunId;
  operationId: OperationId;
  outputPaths: readonly RepositoryPath[];
  mediaType?: string;
  /** Invoked on each declared output before it is written to Run evidence. */
  evidenceGuard?: ReadOnlyOperationEvidenceGuard;
  /** Must run the signed command and drain its process group before resolving. */
  use: (workspace: string) => Promise<T>;
}>;

const operationEvidencePath = (operationId: OperationId, outputPath: RepositoryPath): EvidencePath =>
  EvidencePathSchema.parse(
    `operations/${OperationIdSchema.parse(operationId)}/${RepositoryPathSchema.parse(outputPath)}`,
  );

// The canonical escape helper above checks AGENTS.md and symlinks that leave
// the workspace. This closes the remaining fail-closed cases: any entry that
// is neither a regular file, a directory nor a contained symlink.
const proveWorkspaceEntriesAreWellFormed = (workspace: string): void => {
  const root = realpathSync(workspace);
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      const stat = lstatSync(absolute);
      if (stat.isSymbolicLink()) {
        if (!pathIsInside(root, realpathSync(absolute))) {
          throw new TypeError(`workspace symlink escapes admitted workspace: ${relative(root, absolute)}`);
        }
        continue;
      }
      if (stat.isDirectory()) {
        visit(absolute);
        continue;
      }
      if (!stat.isFile()) {
        throw new TypeError(`workspace contains a non-regular entry: ${relative(root, absolute)}`);
      }
    }
  };
  visit(root);
};

/** Copy declared output paths from a disposable copy into Run evidence. Each
 * path must be a regular file inside the workspace with no symlink in its
 * ancestry; bytes are bounded, disclosure-checked before any persistence,
 * written immutably and read back/hash verified by the evidence owner. */
export const captureDeclaredOperationOutputs = (
  workspace: string,
  stateRoot: string,
  runId: RunId,
  input: Readonly<{
    operationId: OperationId;
    outputPaths: readonly RepositoryPath[];
    mediaType?: string;
    evidenceGuard?: ReadOnlyOperationEvidenceGuard;
  }>,
): readonly EvidenceRef[] => {
  const root = realpathSync(workspace);
  const canonicalRunId = RunIdSchema.parse(runId);
  const operationId = OperationIdSchema.parse(input.operationId);
  const mediaType = input.mediaType ?? "application/octet-stream";
  const evidence: EvidenceRef[] = [];

  for (const rawPath of input.outputPaths) {
    const repositoryPath = RepositoryPathSchema.parse(rawPath);
    const absolute = resolve(root, repositoryPath);
    if (!pathIsInside(root, absolute)) {
      throw new TypeError(`operation output path escapes the disposable workspace: ${repositoryPath}`);
    }
    let current = root;
    for (const segment of repositoryPath.split("/")) {
      current = join(current, segment);
      const entry = lstatSync(current, { throwIfNoEntry: false });
      if (entry === undefined) break;
      if (entry.isSymbolicLink()) {
        throw new TypeError(`operation output path traverses a symlink: ${repositoryPath}`);
      }
      if (!entry.isDirectory() && !entry.isFile()) {
        throw new TypeError(`operation output path traverses a non-regular entry: ${repositoryPath}`);
      }
    }
    const descriptor = openSync(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
    let bytes: Uint8Array;
    try {
      const stat = fstatSync(descriptor);
      if (!stat.isFile()) throw new TypeError(`operation output path is not a regular file: ${repositoryPath}`);
      if (stat.size > processOutputLimitBytes) {
        throw new TypeError("operation output exceeded the bounded evidence limit");
      }
      bytes = new Uint8Array(readFileSync(descriptor));
    } finally {
      closeSync(descriptor);
    }
    if (bytes.byteLength > processOutputLimitBytes) {
      throw new TypeError("operation output exceeded the bounded evidence limit");
    }
    input.evidenceGuard?.(bytes);
    const relativePath = operationEvidencePath(operationId, repositoryPath);
    const digest = writeRunEvidenceBytes(stateRoot, canonicalRunId, relativePath, bytes);
    evidence.push(EvidenceRefSchema.parse({ relativePath, sha256: digest, mediaType }));
  }
  return evidence;
};

export const withReadOnlyOperationWorkspace = async <T>(
  input: ReadOnlyOperationWorkspaceInput<T>,
): Promise<{ value: T; evidence: readonly EvidenceRef[] }> => {
  const baseline = GitCommitSchema.parse(input.baselineCommit);
  // The clone source is the clean baseline. The live workspace, when supplied,
  // is where the BUILDER/REMEDIATOR uncommitted Git-visible delta actually lives.
  const source = await proveRepositoryRoot(input.sourceRepositoryRoot);
  const live =
    input.role === "REVIEWER"
      ? source
      : await proveRepositoryRoot(input.liveRepositoryRoot ?? input.sourceRepositoryRoot);
  if ((await resolveHeadCommit(source)) !== baseline) {
    throw new TypeError("signed READ_ONLY source HEAD does not equal the Run baseline");
  }
  if (live !== source && (await resolveHeadCommit(live)) !== baseline) {
    throw new TypeError("signed READ_ONLY live workspace HEAD does not equal the Run baseline");
  }
  proveWorkspaceEscapeConstraints(live);
  proveWorkspaceEntriesAreWellFormed(live);

  if (input.role !== "REVIEWER") {
    const delta = await captureCandidate(live);
    if (!candidateCaptureIdentityMatches(input.expected, delta)) {
      throw new TypeError("signed candidate capture does not equal the live Git-visible delta");
    }
  }

  // prepareCandidateTestCopy replays the exact capture onto a fresh baseline
  // checkout cloned from the clean source and proves the regenerated patch hash
  // and changed-path set before the disposable copy is returned.
  const workspace = await prepareCandidateTestCopy(source, baseline, input.expected);
  try {
    proveWorkspaceEscapeConstraints(workspace);
    proveWorkspaceEntriesAreWellFormed(workspace);

    if (input.role !== "REVIEWER") {
      const after = await captureCandidate(live);
      if (!candidateCaptureIdentityMatches(input.expected, after)) {
        throw new TypeError("live Git-visible delta drifted while materializing the disposable copy");
      }
      if ((await resolveHeadCommit(live)) !== baseline) {
        throw new TypeError("live workspace HEAD drifted while materializing the disposable copy");
      }
    }

    // The callback drains the operation's process group before resolving; only
    // then is output collected and the copy reclaimed in the finally block.
    const value = await input.use(workspace);
    const evidence = captureDeclaredOperationOutputs(workspace, input.stateRoot, input.runId, input);
    return { value, evidence };
  } finally {
    discardCandidateTestCopy(workspace);
  }
};
