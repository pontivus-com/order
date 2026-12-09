import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { captureCandidate } from "../src/shell/candidate-workspace.ts";
import {
  proveRepositoryRoot,
  resolveHeadCommit,
} from "../src/shell/repository.ts";
import {
  requiredCaseNames,
  requiredOpenCodeCaseNames,
  requiredInstallerCaseNames,
  requiredMigrationCaseNames,
  parseStandaloneCaseArgument,
  type StandaloneCaseSelection,
} from "./required-case-inventory.ts";
import {
  verifyRequiredReport,
  verifyStandaloneRequiredReport,
} from "./required-report.ts";

function requiredEnv(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error("Required environment missing: " + key);
  return value;
}
function commandVersion(command: string): string {
  const result = spawnSync(command, ["--version"], { encoding: "utf8" });
  if (result.error || result.status !== 0)
    throw new Error("Cannot identify " + command);
  return result.stdout.trim();
}
function outside(root: string, path: string): string {
  const actual = realpathSync(path);
  const rel = relative(root, actual);
  // Outside means a parent ("..") or an unrelated path; the candidate root and
  // every descendant are rejected. A parent directory is a valid provisioning
  // location and must not be mistaken for containment.
  const within =
    rel === "" ||
    (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep));
  if (within) {
    throw new Error(
      "Certification dependencies and evidence must be outside candidate: " +
        actual,
    );
  }
  return actual;
}
function requireVersion(actual: unknown, expected: string, name: string): void {
  if (actual !== expected)
    throw new Error(name + " required " + expected + "; got " + String(actual));
}
function requireSupportedOpenCode(actual: unknown): void {
  if (typeof actual !== "string") throw new Error("OpenCode version missing");
  const match = /^opencode v(\d+)\.(\d+)\.(\d+)$/.exec(actual.trim());
  if (match === null)
    throw new Error(
      "OpenCode version must be 'opencode vX.Y.Z'; got " + actual,
    );
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (major !== 2 || minor !== 4 || patch !== 4) {
    throw new Error("OpenCode requires exact version 2.4.4; got " + actual);
  }
}
function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function runFullGate(): Promise<void> {
  const root = await proveRepositoryRoot(process.cwd());
  if (root !== realpathSync(process.cwd()))
    throw new Error("Run certification from repository root");
  const reportDir = mkdtempSync(
    join(outside(root, tmpdir()), "order-required-"),
  );
  const reportPath = join(reportDir, "vitest.json");
  const before = await captureCandidate(root);
  const head = await resolveHeadCommit(root);
  const identity = {
    head,
    patchSha256: before.patchSha256,
    changedPaths: before.changedPaths,
  };
  writeFileSync(
    join(reportDir, "candidate.json"),
    JSON.stringify(identity, null, 2),
  );
  const ci = process.env.GITHUB_ACTIONS === "true";
  if (ci || process.env.ORDER_REQUIRED_CANDIDATE_SHA) {
    if (
      requiredEnv("ORDER_REQUIRED_CANDIDATE_SHA") !== head ||
      before.changedPaths.length !== 0
    ) {
      throw new Error(
        "Certification is not running on the exact clean CI candidate",
      );
    }
  }
  const node = commandVersion("node");
  const bun = process.versions.bun;
  const openCode = outside(root, requiredEnv("PONTIVUS_ORDER_OPENCODE_BIN"));
  const drive = outside(
    root,
    requiredEnv("PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT"),
  );
  const openCodeVersion = commandVersion(openCode);
  requireVersion(node, "v26.13.0", "Node");
  requireVersion(bun, "1.4.4", "Bun");
  requireSupportedOpenCode(openCodeVersion);
  for (const [name, version] of [
    ["opencode-drive", "2.4.1"],
    ["effect", "4.0.1"],
  ] as const) {
    const packagePath = outside(
      root,
      join(drive, "node_modules", name, "package.json"),
    );
    const pkg: unknown = JSON.parse(readFileSync(packagePath, "utf8"));
    if (pkg === null || typeof pkg !== "object" || !("version" in pkg))
      throw new Error("Invalid package manifest: " + name);
    requireVersion(pkg.version, version, name);
  }
  if (!existsSync(chromium.executablePath()))
    throw new Error("Required pinned Chromium is unavailable");
  const expected = [
    ...requiredCaseNames(
      readFileSync(
        join(root, "docs/architecture/opencode-integration.md"),
        "utf8",
      ),
    ),
    ...requiredOpenCodeCaseNames,
    ...requiredInstallerCaseNames,
    ...requiredMigrationCaseNames,
  ];
  writeFileSync(
    join(reportDir, "expected.json"),
    JSON.stringify(expected, null, 2),
  );
  if (existsSync(reportPath)) throw new Error("Report path must not pre-exist");
  const started = Date.now();
  const child = spawnSync(
    "node",
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      "--no-file-parallelism",
      "--maxWorkers=1",
      "--maxConcurrency=1",
      "--reporter=default",
      "--reporter=json",
      "--outputFile.json=" + reportPath,
    ],
    {
      cwd: root,
      stdio: "inherit",
      env: {
        ...process.env,
        PONTIVUS_ORDER_REQUIRE_OPENCODE_DRIVE: "1",
        PONTIVUS_ORDER_OPENCODE_BIN: openCode,
        PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT: drive,
      },
    },
  );
  const after = await captureCandidate(root);
  if (
    (await resolveHeadCommit(root)) !== head ||
    after.patchSha256 !== before.patchSha256 ||
    JSON.stringify(after.changedPaths) !== JSON.stringify(before.changedPaths)
  ) {
    throw new Error("Certification candidate changed during verification");
  }
  if (child.error || child.signal || child.status !== 0) {
    throw new Error(
      "Vitest failed: " + String(child.error ?? child.signal ?? child.status),
    );
  }
  const stat = lstatSync(reportPath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.mtimeMs < started) {
    throw new Error(
      "Certification report missing, stale or not a regular file",
    );
  }
  const bytes = readFileSync(reportPath);
  const actual = verifyRequiredReport(
    JSON.parse(bytes.toString("utf8")),
    root,
    expected,
    started,
  );
  const evidence = {
    ...identity,
    reportSha256: sha256(bytes),
    node,
    bun,
    openCodeVersion,
    driveVersion: "2.4.1",
    effectVersion: "4.0.1",
    expected,
    actual,
  };
  writeFileSync(
    join(reportDir, "certification.json"),
    JSON.stringify(evidence, null, 2),
  );
  console.log(JSON.stringify(evidence));
}

// One exact required case, selected by suite path and exact full name. The
// selection is resolved and rejected (missing/unknown/duplicate/ambiguous)
// before any report directory, tooling probe or child process exists.
async function runStandaloneCase(
  selection: StandaloneCaseSelection,
): Promise<void> {
  const root = await proveRepositoryRoot(process.cwd());
  if (root !== realpathSync(process.cwd()))
    throw new Error("Run certification from repository root");
  const head = await resolveHeadCommit(root);
  const before = await captureCandidate(root);
  const identity = {
    head,
    patchSha256: before.patchSha256,
    changedPaths: before.changedPaths,
  };
  if (
    process.env.GITHUB_ACTIONS === "true" ||
    process.env.ORDER_REQUIRED_CANDIDATE_SHA
  ) {
    if (
      requiredEnv("ORDER_REQUIRED_CANDIDATE_SHA") !== head ||
      before.changedPaths.length !== 0
    ) {
      throw new Error(
        "Certification is not running on the exact clean CI candidate",
      );
    }
  }
  // Only the tooling this exact case declares is required. A non-provider case
  // does not need OpenCode/Drive and a non-browser case does not need Chromium.
  let openCode: string | undefined;
  let drive: string | undefined;
  if (
    selection.prerequisites.includes("provider") ||
    selection.prerequisites.includes("drive")
  ) {
    openCode = outside(root, requiredEnv("PONTIVUS_ORDER_OPENCODE_BIN"));
    drive = outside(root, requiredEnv("PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT"));
    requireSupportedOpenCode(commandVersion(openCode));
    for (const [name, version] of [
      ["opencode-drive", "2.4.1"],
      ["effect", "4.0.1"],
    ] as const) {
      const packagePath = outside(
        root,
        join(drive, "node_modules", name, "package.json"),
      );
      const pkg: unknown = JSON.parse(readFileSync(packagePath, "utf8"));
      if (pkg === null || typeof pkg !== "object" || !("version" in pkg))
        throw new Error("Invalid package manifest: " + name);
      requireVersion(pkg.version, version, name);
    }
  }
  if (
    selection.prerequisites.includes("browser") &&
    !existsSync(chromium.executablePath())
  ) {
    throw new Error("Required pinned Chromium is unavailable");
  }
  const scratchParent = outside(root, process.env.TMPDIR || tmpdir());
  // Evidence is retained and attributed; only invocation-local fixture/state
  // is removed on success, failure, cancellation and timeout.
  const reportDir = mkdtempSync(join(scratchParent, "required-case-report-"));
  const stateRoot = mkdtempSync(join(scratchParent, "required-case-state-"));
  const reportPath = join(reportDir, selection.reportDestination);
  try {
    writeFileSync(
      join(reportDir, "candidate.json"),
      JSON.stringify(identity, null, 2),
    );
    writeFileSync(
      join(reportDir, "selection.json"),
      JSON.stringify(selection, null, 2),
    );
    if (existsSync(reportPath))
      throw new Error("Report path must not pre-exist");
    // Anchored, escaped regex: never a substring match that could execute a
    // neighbouring case.
    // Vitest's CLI filter matches the "suite > describe > test" display name,
    // while the inventory records the report's space-separated full name.
    // Anchor on the exact suite and exact words, allowing the one display
    // separator that divides describe from test; never a substring match.
    const escape = (value: string): string =>
      value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const words = selection.fullName.split(" ").map(escape);
    const pattern = "^" + words.join("(?: > | )") + "$";
    const started = Date.now();
    const childEnv: NodeJS.ProcessEnv = { ...process.env, TMPDIR: stateRoot };
    if (openCode !== undefined && drive !== undefined) {
      childEnv.PONTIVUS_ORDER_REQUIRE_OPENCODE_DRIVE = "1";
      childEnv.PONTIVUS_ORDER_OPENCODE_BIN = openCode;
      childEnv.PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT = drive;
    }
    const child = spawnSync(
      "node",
      [
        "node_modules/vitest/vitest.mjs",
        "run",
        selection.suite,
        "-t",
        pattern,
        "--no-file-parallelism",
        "--maxWorkers=1",
        "--maxConcurrency=1",
        "--reporter=default",
        "--reporter=json",
        "--outputFile.json=" + reportPath,
      ],
      { cwd: root, stdio: "inherit", env: childEnv },
    );
    const after = await captureCandidate(root);
    if (
      (await resolveHeadCommit(root)) !== head ||
      after.patchSha256 !== before.patchSha256 ||
      JSON.stringify(after.changedPaths) !== JSON.stringify(before.changedPaths)
    ) {
      throw new Error("Certification candidate changed during verification");
    }
    if (child.error || child.signal || child.status !== 0) {
      throw new Error(
        "Vitest failed: " + String(child.error ?? child.signal ?? child.status),
      );
    }
    const stat = lstatSync(reportPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.mtimeMs < started) {
      throw new Error("Standalone report missing, stale or not a regular file");
    }
    const bytes = readFileSync(reportPath);
    const actual = verifyStandaloneRequiredReport(
      JSON.parse(bytes.toString("utf8")),
      root,
      selection,
      started,
    );
    const evidence = {
      ...identity,
      selection,
      reportSha256: sha256(bytes),
      actual,
    };
    writeFileSync(
      join(reportDir, "standalone.json"),
      JSON.stringify(evidence, null, 2),
    );
    console.log(JSON.stringify({ ...evidence, reportDir }));
  } finally {
    rmSync(stateRoot, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.length === 0) {
    await runFullGate();
    return;
  }
  // Resolve the exact selection from canonical authority before any effect.
  const authority = readFileSync(
    join(process.cwd(), "docs/architecture/opencode-integration.md"),
    "utf8",
  );
  const selection = parseStandaloneCaseArgument(authority, argv);
  if (selection === null)
    throw new Error("Required certification accepts no filters or arguments");
  await runStandaloneCase(selection);
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
