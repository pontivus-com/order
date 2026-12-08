// Test-only outer evidence boundary. The manifest-owned test gate is invoked
// once through the production shell; no recursive/full-suite second run.
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { canonicalJson } from "../src/core/canonical.ts";
import { captureCandidate } from "../src/shell/candidate-workspace.ts";
import {
  proveRepositoryRoot,
  resolveHeadCommit,
} from "../src/shell/repository.ts";
import { loadValidatedProjectManifest } from "../src/shell/project.ts";
import { runVerificationGate } from "../src/shell/process.ts";
import {
  requiredCaseNames,
  requiredOpenCodeCaseNames,
  requiredInstallerCaseNames,
  requiredMigrationCaseNames,
} from "./required-case-inventory.ts";
import { verifyRequiredReport } from "./required-report.ts";

const requireRegularFresh = (path: string, started: number): Buffer => {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.mtimeMs < started)
    throw new Error("missing, nonregular or stale evidence: " + path);
  return readFileSync(path);
};

async function main(): Promise<void> {
  if (process.argv.length !== 2)
    throw new Error("Required gate accepts no arguments");
  const root = await proveRepositoryRoot(process.cwd());
  const trusted = process.env.ORDER_REQUIRED_CANDIDATE_SHA;
  if (
    !trusted ||
    !/^[0-9a-f]{40}$/.test(trusted) ||
    root !== realpathSync(process.cwd())
  )
    throw new Error("exact clean workflow candidate required");
  const head = await resolveHeadCommit(root);
  const before = await captureCandidate(root);
  if (head !== trusted || before.changedPaths.length !== 0)
    throw new Error("exact clean workflow candidate required");
  const identity = {
    head,
    patchSha256: before.patchSha256,
    changedPaths: before.changedPaths,
  };
  const temp = realpathSync(process.env.RUNNER_TEMP || tmpdir());
  const rel = relative(root, temp);
  // A parent directory (or any unrelated path) is a valid scratch location;
  // only the candidate root and its descendants are rejected.
  const within =
    rel === "" ||
    (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep));
  if (within) throw new Error("gate scratch must be outside candidate");
  const scratch = mkdtempSync(join(temp, "order-required-gate-"));
  // Publish the invocation-owned directory before any gate effect, so even
  // a thrown startup error or timeout leaves diagnostic evidence uploadable.
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      "diagnostic_dir=" + scratch + "\n",
    );
  writeFileSync(
    join(scratch, "invocation.json"),
    JSON.stringify(identity, null, 2),
  );
  const manifest = await loadValidatedProjectManifest(root);
  const gate = manifest.verification.test;
  if (
    !gate ||
    canonicalJson(gate.argv) !==
      canonicalJson(["bun", "tests/run-required-verification.ts"]) ||
    gate.cwd !== "." ||
    !gate.inheritEnv.includes("TMPDIR")
  )
    throw new Error("manifest required test gate mismatch");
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
  const started = Date.now();
  const result = await runVerificationGate(root, manifest, "test", {
    ...process.env,
    TMPDIR: scratch,
  });
  writeFileSync(
    join(scratch, "gate-result.json"),
    JSON.stringify(
      {
        head,
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        cancelled: result.cancelled,
      },
      null,
      2,
    ),
  );
  writeFileSync(join(scratch, "gate-stdout.txt"), result.stdout);
  writeFileSync(join(scratch, "gate-stderr.txt"), result.stderr);
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  const after = await captureCandidate(root);
  if (
    (await resolveHeadCommit(root)) !== head ||
    after.patchSha256 !== before.patchSha256 ||
    canonicalJson(after.changedPaths) !== canonicalJson(before.changedPaths)
  )
    throw new Error("candidate changed during manifest gate");
  if (result.exitCode !== 0 || result.timedOut || result.cancelled)
    throw new Error(
      "required manifest gate failed: " +
        JSON.stringify({
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          cancelled: result.cancelled,
        }),
    );
  const dirs = readdirSync(scratch, { withFileTypes: true }).filter((entry) =>
    entry.name.startsWith("order-required-"),
  );
  if (dirs.length !== 1 || !dirs[0]!.isDirectory() || dirs[0]!.isSymbolicLink())
    throw new Error("expected exactly one fresh inner certification directory");
  const reportDir = join(scratch, dirs[0]!.name);
  if (lstatSync(reportDir).mtimeMs < started)
    throw new Error("stale certification directory");
  const candidate: unknown = JSON.parse(
    requireRegularFresh(join(reportDir, "candidate.json"), started).toString(
      "utf8",
    ),
  );
  if (canonicalJson(candidate) !== canonicalJson(identity))
    throw new Error("inner candidate evidence mismatch");
  // A standalone selection is an individual report, never complete-gate proof.
  if (existsSync(join(reportDir, "standalone.json")))
    throw new Error(
      "standalone selection cannot satisfy complete required gate",
    );
  const bytes = requireRegularFresh(join(reportDir, "vitest.json"), started);
  const actual = verifyRequiredReport(
    JSON.parse(bytes.toString("utf8")),
    root,
    expected,
    started,
  );
  if (actual.length !== expected.length)
    throw new Error("incomplete required certification report");
  const certification: unknown = JSON.parse(
    requireRegularFresh(
      join(reportDir, "certification.json"),
      started,
    ).toString("utf8"),
  );
  const openCodeVersion = (certification as { openCodeVersion?: unknown })
    .openCodeVersion;
  if (typeof openCodeVersion !== "string")
    throw new Error("certification OpenCode version missing");
  const versionMatch = /^opencode v(\d+)\.(\d+)\.(\d+)$/.exec(
    openCodeVersion.trim(),
  );
  if (versionMatch === null)
    throw new Error(
      "certification OpenCode version malformed: " + openCodeVersion,
    );
  const versionMajor = Number(versionMatch[1]),
    versionMinor = Number(versionMatch[2]),
    versionPatch = Number(versionMatch[3]);
  if (versionMajor !== 2 || versionMinor !== 4 || versionPatch !== 4)
    throw new Error(
      "certification OpenCode version must be exact 2.4.4: " + openCodeVersion,
    );
  const required = {
    ...identity,
    reportSha256: createHash("sha256").update(bytes).digest("hex"),
    node: "v26.13.0",
    bun: "1.4.4",
    openCodeVersion,
    driveVersion: "2.4.1",
    effectVersion: "4.0.1",
    expected,
    actual,
  };
  if (canonicalJson(certification) !== canonicalJson(required))
    throw new Error("inner certification evidence mismatch");
  // Only a fully verified report is identified as the successful output.
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, "report_dir=" + reportDir + "\n");
  console.log(
    JSON.stringify({
      gate: "test",
      reportDir,
      head,
      exitCode: result.exitCode,
      reportSha256: required.reportSha256,
    }),
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
