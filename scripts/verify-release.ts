import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { AgentInstructionsConfigV3Schema } from "../src/core/contracts.ts";

type Version = readonly [number, number, number];

const argv = process.argv.slice(2);

const argument = (name: string): string | null => {
  const index = argv.indexOf(name);
  return index === -1 ? null : (argv[index + 1] ?? null);
};

const fail = (message: string): never => {
  throw new TypeError(message);
};

const git = (...args: readonly string[]): string => execFileSync("git", args, { encoding: "utf8" }).trim();

const publishedTagExists = (version: string): boolean => {
  const result = spawnSync("git", ["ls-remote", "--exit-code", "--tags", "origin", `refs/tags/v${version}`], {
    encoding: "utf8",
  });
  if (result.status === 0) return true;
  if (result.status === 2) return false;
  return fail(`could not determine whether v${version} is already published`);
};

const parseVersion = (value: string): Version => {
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.exec(value);
  if (match === null) {
    throw new TypeError(`invalid semantic version: ${value}`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])] as const;
};

const compareVersions = (left: Version, right: Version): number => {
  for (let index = 0; index < 3; index += 1) {
    const delta = left[index]! - right[index]!;
    if (delta !== 0) return delta;
  }
  return 0;
};

const packageVersionFromText = (text: string): string => {
  const value: unknown = JSON.parse(text);
  if (typeof value !== "object" || value === null) {
    throw new TypeError("package.json must contain an object");
  }
  const version = (value as Readonly<Record<string, unknown>>).version;
  if (typeof version !== "string") {
    throw new TypeError("package.json must contain a string version");
  }
  parseVersion(version);
  return version;
};

const escapeRegExp = (value: string): string => value.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");

const packageVersion = packageVersionFromText(readFileSync("package.json", "utf8"));
const changelog = readFileSync("CHANGELOG.md", "utf8");

// Packaged-runtime law: strict shipped v3 and no predecessor decoder in the
// ordinary runtime graph. The converter is a distinct installer-invoked
// entrypoint, never a lazy ordinary application import.
const shippedInstructions: unknown = JSON.parse(readFileSync("resources/agent-instructions.json", "utf8"));
if (
  !AgentInstructionsConfigV3Schema.safeParse(shippedInstructions).success ||
  "modelSelection" in (shippedInstructions as object)
) {
  fail("shipped instruction asset is not strict shipped v3");
}
const legacySpecifier = /(?:from|import\s*\()\s*["'][^"']*(?:legacy-codecs|legacy-conversion|installer-database)["']/;
const installerSubtree = new Set([
  "src/installer.ts",
  "src/installer/legacy-conversion.ts",
  "src/shell/installer-database.ts",
]);
const runtimeSources = git("ls-files", "src")
  .split("\n")
  .filter((path) => path.startsWith("src/") && path.endsWith(".ts"));
for (const path of runtimeSources) {
  if (legacySpecifier.test(readFileSync(path, "utf8")) && !installerSubtree.has(path)) {
    fail("old-format decoder reached by runtime source: " + path);
  }
}
const installerSource = readFileSync("src/installer.ts", "utf8");
if (
  !installerSource.includes("legacy-conversion.ts") ||
  !/import\s*\(\s*converterUrl\s*\)/.test(installerSource) ||
  legacySpecifier.test(readFileSync("src/cli.ts", "utf8"))
) {
  fail("converter is not a distinct installer-invoked entrypoint");
}

if (!/^## \[Unreleased\]$/m.test(changelog)) {
  fail("CHANGELOG.md must contain an [Unreleased] section");
}

const releasedSectionExists = (version: string): boolean =>
  new RegExp(`^## \\[${escapeRegExp(version)}\\] - [0-9]{4}-[0-9]{2}-[0-9]{2}$`, "m").test(changelog);

const sectionBody = (text: string, heading: string): string | null => {
  const marker = `${heading}\n`;
  const start = text.indexOf(marker);
  if (start === -1) return null;
  const bodyStart = start + marker.length;
  const next = text.indexOf("\n## [", bodyStart);
  return text.slice(bodyStart, next === -1 ? text.length : next).trim();
};

const minimumTargetForImpact = (baseVersion: Version, impact: "patch" | "minor" | "major"): Version => {
  if (impact === "patch") return [baseVersion[0], baseVersion[1], baseVersion[2] + 1] as const;
  if (impact === "minor") return [baseVersion[0], baseVersion[1] + 1, 0] as const;
  return [baseVersion[0] + 1, 0, 0] as const;
};

const pullRequestBody = (): string => {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath === undefined || eventPath === "") return "";
  const event: unknown = JSON.parse(readFileSync(eventPath, "utf8"));
  if (
    typeof event === "object" &&
    event !== null &&
    "pull_request" in event &&
    typeof event.pull_request === "object" &&
    event.pull_request !== null &&
    "body" in event.pull_request &&
    typeof event.pull_request.body === "string"
  ) {
    return event.pull_request.body;
  }
  return "";
};

const mode = argument("--mode") ?? fail("--mode is required");
const base = argument("--base") ?? "origin/master";

if (mode === "pr") {
  const baseVersion = packageVersionFromText(git("show", `${base}:package.json`));
  const headRef = process.env.GITHUB_HEAD_REF ?? argument("--head-ref") ?? "";
  const changedFiles = git("diff", "--name-only", `${base}...HEAD`)
    .split("\n")
    .filter((path) => path !== "");

  const releaseBranch = headRef.startsWith("release/");
  if (releaseBranch && !headRef.startsWith("release/v")) {
    fail("release PR branch must be release/vX.Y.Z");
  }
  // The operator-designated 0.6.0 integration PR contains productive source
  // against the 0.5.x master baseline. It is not the metadata-only release PR.
  const releaseFiles = new Set(["package.json", "CHANGELOG.md", "README.md"]);
  const metadataOnly = changedFiles.length > 0 && changedFiles.every((path) => releaseFiles.has(path));
  const campaignIntegration =
    headRef === "release/v0.6.0" &&
    packageVersion === "0.6.0" &&
    compareVersions(parseVersion(packageVersion), parseVersion(baseVersion)) > 0 &&
    !metadataOnly;
  if (campaignIntegration && publishedTagExists(packageVersion)) {
    fail("published versions cannot be replaced by the 0.6.0 campaign integration");
  }
  const releaseMode = releaseBranch && !campaignIntegration && (packageVersion !== baseVersion || metadataOnly);
  if (releaseMode) {
    const target = headRef.slice("release/v".length);
    parseVersion(target);
    if (packageVersion !== target) {
      fail("release PR package.json version must equal its branch version");
    }
    const versionComparison = compareVersions(parseVersion(packageVersion), parseVersion(baseVersion));
    if (versionComparison < 0) {
      fail("release PR version must not be lower than the base version");
    }
    if (versionComparison === 0) {
      if (publishedTagExists(packageVersion)) {
        fail("published versions cannot be replaced");
      }
      const baseChangelog = `${git("show", `${base}:CHANGELOG.md`)}\n`;
      const baseUnreleased = sectionBody(baseChangelog, "## [Unreleased]");
      const currentUnreleased = sectionBody(changelog, "## [Unreleased]");
      if (baseUnreleased === null || baseUnreleased === "" || currentUnreleased !== "") {
        fail(
          "unpublished same-version release replacement must move non-empty [Unreleased] content into the release section",
        );
      }
    }
    if (!releasedSectionExists(packageVersion)) {
      fail("release PR changelog must contain the matching released version section");
    }
    const allowed = new Set(["package.json", "CHANGELOG.md", "README.md"]);
    const forbidden = changedFiles.filter((path) => !allowed.has(path));
    if (forbidden.length !== 0) {
      fail(`release PR contains non-release files: ${forbidden.join(", ")}`);
    }
  } else {
    if (!campaignIntegration && packageVersion !== baseVersion) {
      fail("ordinary work PRs must not change package.json.version");
    }
    if (!changedFiles.includes("CHANGELOG.md")) {
      fail("ordinary work PRs must update CHANGELOG.md [Unreleased]");
    }
    const baseChangelog = `${git("show", `${base}:CHANGELOG.md`)}\n`;
    const currentUnreleased = sectionBody(changelog, "## [Unreleased]");
    const baseUnreleased = sectionBody(baseChangelog, "## [Unreleased]");
    if (currentUnreleased === null || baseUnreleased === null || currentUnreleased === baseUnreleased) {
      fail("ordinary work PRs must change the CHANGELOG.md [Unreleased] section");
    }

    const body = pullRequestBody();
    const impactValue = /SemVer impact:\s*\*\*(patch|minor|major)\*\*/i.exec(body)?.[1]?.toLowerCase();
    if (impactValue !== "patch" && impactValue !== "minor" && impactValue !== "major") {
      throw new TypeError("PR body must declare SemVer impact: **patch|minor|major**");
    }
    const target = /Target release:\s*\*\*([0-9]+\.[0-9]+\.[0-9]+)\*\*/i.exec(body)?.[1];
    if (target === undefined) {
      throw new TypeError("PR body must declare Target release: **X.Y.Z**");
    }
    const targetVersion = parseVersion(target);
    const minimum = minimumTargetForImpact(parseVersion(baseVersion), impactValue);
    if (compareVersions(targetVersion, minimum) < 0) {
      fail(`target release ${target} is below the minimum ${minimum.join(".")} for ${impactValue} impact`);
    }
  }
} else if (mode === "release-commit") {
  const baseVersion = packageVersionFromText(git("show", `${base}:package.json`));
  const versionComparison = compareVersions(parseVersion(packageVersion), parseVersion(baseVersion));
  if (versionComparison < 0) {
    fail("release commit must not decrease package.json.version");
  }
  if (versionComparison === 0) {
    if (publishedTagExists(packageVersion)) {
      fail("published versions cannot be replaced");
    }
    const baseChangelog = `${git("show", `${base}:CHANGELOG.md`)}\n`;
    const baseUnreleased = sectionBody(baseChangelog, "## [Unreleased]");
    const currentUnreleased = sectionBody(changelog, "## [Unreleased]");
    if (baseUnreleased === null || baseUnreleased === "" || currentUnreleased !== "") {
      fail(
        "unpublished same-version release replacement must move non-empty [Unreleased] content into the release section",
      );
    }
  }
  if (!releasedSectionExists(packageVersion)) {
    fail("release commit changelog must contain the matching released version section");
  }
} else {
  fail(`unsupported release verification mode: ${mode}`);
}

process.stdout.write(`release metadata verified for ${mode}: ${packageVersion}\n`);
