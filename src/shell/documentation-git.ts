import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  admittedGitIdentityValue,
  GitIdentityValueSchema,
  gitIdentityValueStatus,
  type RepositoryGitIdentity,
  RepositoryGitIdentitySchema,
} from "../core/contracts.ts";
import { runProcess } from "./process.ts";
import { gitEnvironment, gitText, gitTimeoutSeconds, proveRepositoryRoot, runGit } from "./repository.ts";

const gitProcess = async (
  cwd: string,
  args: readonly string[],
  extraEnvironment: Readonly<Record<string, string>> = {},
) => runProcess(["git", ...args], cwd, { ...gitEnvironment(), ...extraEnvironment }, gitTimeoutSeconds);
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
