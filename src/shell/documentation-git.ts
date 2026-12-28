import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  admittedGitIdentityValue,
  type GitCommit,
  GitCommitSchema,
  GitIdentityValueSchema,
  gitIdentityValueStatus,
  type RepositoryGitIdentity,
  RepositoryGitIdentitySchema,
  type RepositoryPath,
  RepositoryPathSchema,
  Sha256Schema,
  type WorkItemDocumentationExpectedPath,
  type WorkItemDocumentGitPathStatus,
} from "../core/contracts.ts";
import { runProcess } from "./process.ts";
import {
  gitEnvironment,
  gitText,
  gitTimeoutSeconds,
  proveRepositoryRoot,
  readCommittedFileIfPresent,
  readWorkingTreeFile,
  resolveHeadCommit,
  runGit,
  utf8,
} from "./repository.ts";
import { sha256 } from "./runtime.ts";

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
) => runProcess(["git", ...args], cwd, { ...gitEnvironment(), ...extraEnvironment }, gitTimeoutSeconds);
const optionalGitText = async (cwd: string, args: readonly string[]): Promise<string | null> => {
  const result = await gitProcess(cwd, args);
  if (result.timedOut || result.cancelled) {
    throw new TypeError(`git ${args[0] ?? ""} did not complete`);
  }
  if (result.exitCode === 1) return null;
  if (result.exitCode !== 0) {
    const detail = utf8.decode(result.stderr).trim();
    throw new TypeError(`git ${args[0] ?? ""} failed with exit ${result.exitCode}${detail ? `: ${detail}` : ""}`);
  }
  const value = utf8.decode(result.stdout).trim();
  return value.length === 0 ? null : value;
};
const directLocalGitValues = async (
  repositoryRoot: string,
  key: "user.name" | "user.email",
): Promise<readonly string[]> => {
  const result = await gitProcess(repositoryRoot, ["config", "--local", "--no-includes", "--null", "--get-all", key]);
  if (result.timedOut || result.cancelled) throw new TypeError("Git identity observation did not complete");
  if (result.exitCode === 1 && result.stdout.length === 0 && result.stderr.length === 0) return [];
  if (result.exitCode !== 0) throw new TypeError(`Git identity observation failed for ${key}`);
  const output = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(result.stdout);
  if (!output.endsWith("\0")) throw new TypeError("Git identity observation is not NUL terminated");
  return output.slice(0, -1).split("\0");
};
export const repositoryLocalIdentity = async (repositoryRoot: string): Promise<RepositoryGitIdentity> => {
  if ((await proveRepositoryRoot(repositoryRoot)) !== repositoryRoot)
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
export const restoreRepositoryLocalIdentity = async (
  repositoryRoot: string,
  before: RepositoryGitIdentity,
  written: RepositoryGitIdentity,
): Promise<void> => {
  let unresolved = false;
  for (const [field, key] of [...gitIdentityFields].reverse()) {
    if (sameIdentityValues(before[field], written[field])) continue;
    try {
      const observed = await repositoryLocalIdentity(repositoryRoot);
      if (
        !sameIdentityValues(observed[field], written[field]) ||
        written[field].length !== 1 ||
        before[field].length > 1
      ) {
        unresolved = true;
        continue;
      }
      const prior = before[field];
      if (prior.length === 0)
        await runGit(repositoryRoot, [
          "config",
          "--local",
          "--no-includes",
          "--fixed-value",
          "--unset",
          key,
          written[field][0]!,
        ]);
      else
        await runGit(repositoryRoot, [
          "config",
          "--local",
          "--no-includes",
          "--fixed-value",
          key,
          prior[0]!,
          written[field][0]!,
        ]);
      if (!sameIdentityValues((await repositoryLocalIdentity(repositoryRoot))[field], prior)) unresolved = true;
    } catch {
      unresolved = true;
    }
  }
  if (unresolved)
    throw new TypeError(
      "Git identity compensation could not safely restore invocation-owned values; inspect repository Settings",
    );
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
  if (
    [before.authorNameValues, before.authorEmailValues].some((values) =>
      ["INVALID", "AMBIGUOUS"].includes(gitIdentityValueStatus(values)),
    )
  )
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
      await runGit(
        repositoryRoot,
        before[field].length === 0
          ? ["config", "--local", "--no-includes", "--add", key, desired]
          : ["config", "--local", "--no-includes", "--fixed-value", key, desired, before[field][0]!],
      );
      anticipated = { ...anticipated, [field]: [desired] };
      await requireExpected();
    }
    const observed = await repositoryLocalIdentity(repositoryRoot);
    if (!sameGitIdentity(observed, anticipated)) throw new TypeError("Git identity readback changed");
    return observed;
  } catch (error) {
    try {
      await restoreRepositoryLocalIdentity(repositoryRoot, before, anticipated);
    } catch (recovery) {
      throw new AggregateError([error, recovery], `Git identity repair recovery incomplete: ${String(recovery)}`);
    }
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
const pathIsIgnored = async (repositoryRoot: string, path: RepositoryPath): Promise<boolean> => {
  const result = await gitProcess(repositoryRoot, ["check-ignore", "-q", "--", path]);
  if (result.timedOut || result.cancelled) {
    throw new TypeError("git check-ignore did not complete");
  }
  if (result.exitCode === 0) return true;
  if (result.exitCode === 1) return false;
  const detail = utf8.decode(result.stderr).trim();
  throw new TypeError(`git check-ignore failed with exit ${result.exitCode}${detail ? `: ${detail}` : ""}`);
};
const currentPathStatus = async (
  repositoryRoot: string,
  headCommit: GitCommit,
  path: RepositoryPath,
): Promise<WorkItemDocumentGitPathStatus> => {
  const canonicalPath = RepositoryPathSchema.parse(path);
  const unmerged = (await runGit(repositoryRoot, ["ls-files", "-u", "-z", "--", canonicalPath])).byteLength !== 0;

  let workingTreeBytes: Uint8Array | null = null;
  try {
    workingTreeBytes = readWorkingTreeFile(repositoryRoot, canonicalPath);
  } catch (error) {
    if (typeof error !== "object" || error === null || !("code" in error) || error.code !== "ENOENT") throw error;
  }
  const headBytes = await readCommittedFileIfPresent(repositoryRoot, headCommit, canonicalPath);

  const workingTreeSha256 = workingTreeBytes === null ? null : sha256(workingTreeBytes);
  const headSha256 = headBytes === null ? null : sha256(headBytes);
  const ignored = await pathIsIgnored(repositoryRoot, canonicalPath);

  const state = unmerged
    ? "UNMERGED"
    : ignored && headBytes === null
      ? "IGNORED"
      : workingTreeBytes !== null && headBytes !== null
        ? workingTreeSha256 === headSha256
          ? "MATCHES_HEAD"
          : "MODIFIED"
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
  const paths = [...new Set(repositoryPaths.map((path) => RepositoryPathSchema.parse(path)))].sort();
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
const localIdentityEnvironment = (authorName: string, authorEmail: string): Readonly<Record<string, string>> => ({
  GIT_AUTHOR_NAME: authorName,
  GIT_AUTHOR_EMAIL: authorEmail,
  GIT_COMMITTER_NAME: authorName,
  GIT_COMMITTER_EMAIL: authorEmail,
});
const committedDocumentationFailure = (publishedCommit: GitCommit, message: string, cause?: unknown) =>
  Object.assign(new TypeError(message, { cause }), { publishedCommit });
export const isCommittedDocumentationFailure = (
  error: unknown,
): error is TypeError & Readonly<{ publishedCommit: GitCommit }> =>
  error instanceof TypeError && "publishedCommit" in error && typeof error.publishedCommit === "string";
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

  if (paths.length === 0 || new Set(paths.map((entry) => entry.repositoryPath)).size !== paths.length) {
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

  const statusByPath = new Map(status.paths.map((entry) => [entry.repositoryPath, entry] as const));
  const untracked: RepositoryPath[] = [];
  for (const expected of paths) {
    const current = statusByPath.get(expected.repositoryPath);
    if (current === undefined) {
      throw new TypeError("documentation commit path status is missing");
    }
    if (expected.sha256 === null) {
      if (current.state !== "DELETED" || current.workingTreeSha256 !== null || current.headSha256 === null) {
        throw new TypeError("documentation deletion proof does not match current state");
      }
      continue;
    }
    if (current.state !== "MODIFIED" && current.state !== "UNTRACKED") {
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
    await runGit(repositoryRoot, ["commit", "--only", "-m", message, "--", ...literalPaths], undefined, identity);
  } catch (error) {
    for (const path of introducedIntent) {
      await runGit(repositoryRoot, ["update-index", "--force-remove", "--", path]).catch(() => undefined);
    }
    throw error;
  }

  const committed = await resolveHeadCommit(repositoryRoot);
  if (committed === expectedHead) {
    throw new TypeError("documentation commit did not advance HEAD");
  }

  for (const expected of paths) {
    let observed: Uint8Array | null;
    try {
      observed = await readCommittedFileIfPresent(repositoryRoot, committed, expected.repositoryPath);
    } catch (error) {
      throw committedDocumentationFailure(
        committed,
        "COMMIT_VERIFICATION_FAILED: committed documentation readback unavailable",
        error,
      );
    }
    if (expected.sha256 === null) {
      if (observed !== null)
        throw committedDocumentationFailure(
          committed,
          "COMMIT_VERIFICATION_FAILED: deleted documentation path remains in commit",
        );
    } else if (observed === null || sha256(observed) !== expected.sha256) {
      throw committedDocumentationFailure(
        committed,
        "COMMIT_VERIFICATION_FAILED: committed documentation bytes differ from reviewed hash",
      );
    }
  }

  return committed;
};
