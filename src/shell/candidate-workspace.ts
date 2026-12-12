import { existsSync, lstatSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import {
  type GitCommit,
  GitCommitSchema,
  type RepositoryPath,
  RepositoryPathSchema,
  type Sha256,
  Sha256Schema,
} from "../core/contracts.ts";
import { patchPaths } from "./proposal-patch.ts";
import { createFreshCheckout, proveRepositoryRoot, resolveHeadCommit, runGit, utf8 } from "./repository.ts";
import { sha256 } from "./runtime.ts";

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
