// Exercise the genuine production build and release packaging path against a
// private exact Git-visible candidate, not the source checkout or a fake app.
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { resolveHeadCommit } from "../src/shell/repository.ts";
import {
  captureCandidate,
  materializeStageInspectionWorkspace,
} from "../src/shell/candidate-workspace.ts";
import { GitCommitSchema } from "../src/core/contracts.ts";
import { canonicalJson } from "../src/core/canonical.ts";

export const qualificationVariants = ["S4", "S1", "A1"] as const;
export type QualificationVariant = (typeof qualificationVariants)[number];
export type QualificationChange = Readonly<{
  path: string;
  beforeSha256: string;
  afterSha256: string;
  beforeBytes: number;
  afterBytes: number;
}>;
export type QualificationPackage = Readonly<{
  app: string;
  archive: string;
  variant: QualificationVariant;
  // Candidate/control identity is carried by the existing fields: baseline is
  // the frozen candidate, parentCommit is the detached control base, and
  // sourceCommit is the resulting control-arm package commit.
  parentCommit: string;
  sourceCommit: string;
  baseline: string;
  sourcePatchSha256: string;
  sourceChangedPaths: readonly string[];
  variantPatchSha256: string;
  variantChangedPaths: readonly string[];
  changes: readonly QualificationChange[];
  packageSha256: string;
}>;

export type MatchedControlCaseId =
  | "PV-CONTEXT"
  | "PV-METHODS"
  | "PV-CAPACITY"
  | "PV-QUALIFICATION";
export type QualificationArmDefinition = Readonly<{
  caseId: MatchedControlCaseId;
  id: string;
  variant: QualificationVariant;
}>;
export type QualificationArmPackage = Readonly<{
  caseId: MatchedControlCaseId;
  id: string;
  variant: QualificationVariant;
  package: QualificationPackage;
}>;

const qualificationArmDefinitions: Readonly<
  Record<MatchedControlCaseId, readonly QualificationArmDefinition[]>
> = {
  "PV-CONTEXT": [
    { caseId: "PV-CONTEXT", id: "A1", variant: "A1" },
    { caseId: "PV-CONTEXT", id: "S1", variant: "S1" },
  ],
  "PV-METHODS": [
    { caseId: "PV-METHODS", id: "S1-broad", variant: "S1" },
    { caseId: "PV-METHODS", id: "S1-selected", variant: "S1" },
  ],
  "PV-CAPACITY": [
    { caseId: "PV-CAPACITY", id: "S1", variant: "S1" },
    { caseId: "PV-CAPACITY", id: "S4", variant: "S4" },
  ],
  "PV-QUALIFICATION": [
    { caseId: "PV-QUALIFICATION", id: "S4-prior", variant: "S4" },
    { caseId: "PV-QUALIFICATION", id: "S4-enriched", variant: "S4" },
  ],
};

export const qualificationArmsForCase = (
  caseId: string,
): readonly QualificationArmDefinition[] => {
  if (!(caseId in qualificationArmDefinitions))
    throw new Error("Unknown matched-control case: " + caseId);
  return qualificationArmDefinitions[caseId as MatchedControlCaseId];
};

const sha256 = (bytes: Uint8Array): string =>
  "sha256:" + createHash("sha256").update(bytes).digest("hex");

const qualificationAnchor = "export const maxConcurrentExecutionTasks = 4;";
const v4ProjectionAnchor = `return deduplicateArtifactsPreservingOrder(
      ordered.filter((value) => value.id !== closure.r3.id && (own.has(value.id) || !siblingOnly.has(value.id))),
    );`;
const v4ProjectionExpansion = `return deduplicateArtifactsPreservingOrder(
      ordered.filter((value) => value.id !== closure.r3.id &&
        (own.has(value.id) || !siblingOnly.has(value.id) ||
          (value.role === "GOVERNANCE" && value.orderSource === undefined))),
    );`;

const assertQualificationVariant = (variant: string): QualificationVariant => {
  if (!qualificationVariants.includes(variant as QualificationVariant)) {
    throw new Error("Unknown qualification variant: " + variant);
  }
  return variant as QualificationVariant;
};

const validatePrivateQualificationRoot = (
  root: string,
  source: string,
): string => {
  if (!isAbsolute(root) || !isAbsolute(source))
    throw new Error("qualification paths must be absolute");
  const candidate = realpathSync(source);
  if (existsSync(root)) {
    const stat = lstatSync(root);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new Error("qualification root must be a private directory");
  }
  const target = existsSync(root) ? realpathSync(root) : resolve(root);
  const withinCandidate = relative(candidate, target);
  if (
    withinCandidate === "" ||
    (!isAbsolute(withinCandidate) &&
      withinCandidate !== ".." &&
      !withinCandidate.startsWith(".." + sep))
  ) {
    throw new Error("qualification root must be outside the frozen candidate");
  }
  return candidate;
};

const replaceUniqueQualificationAnchor = (
  checkout: string,
  path: string,
  anchor: string,
  replacement: string,
): QualificationChange => {
  const file = join(checkout, path);
  const before = readFileSync(file);
  const text = before.toString("utf8");
  const occurrences = text.split(anchor).length - 1;
  if (occurrences !== 1)
    throw new Error("qualification anchor is absent or ambiguous: " + path);
  const afterText = text.replace(anchor, replacement);
  const after = Buffer.from(afterText, "utf8");
  writeFileSync(file, after);
  return {
    path,
    beforeSha256: sha256(before),
    afterSha256: sha256(after),
    beforeBytes: before.byteLength,
    afterBytes: after.byteLength,
  };
};

const applyQualificationVariant = (
  checkout: string,
  variant: QualificationVariant,
): readonly QualificationChange[] => {
  const changes: QualificationChange[] = [];
  const executionPath = "src/core/execution.ts";
  const execution = readFileSync(join(checkout, executionPath), "utf8");
  if (execution.split(qualificationAnchor).length - 1 !== 1) {
    throw new Error("qualification capacity anchor is absent or ambiguous");
  }
  // Only A1 mutates the V4 projection. The S1/S4 control arms do not
  // depend on the unrelated selector's textual representation.
  const authorityPath = "src/core/authority-selection.ts";
  if (variant === "A1") {
    const authority = readFileSync(join(checkout, authorityPath), "utf8");
    if (authority.split(v4ProjectionAnchor).length - 1 !== 1) {
      throw new Error("qualification V4 projection anchor is absent or ambiguous");
    }
  }
  if (variant !== "S4") {
    changes.push(
      replaceUniqueQualificationAnchor(
        checkout,
        executionPath,
        qualificationAnchor,
        "export const maxConcurrentExecutionTasks = 1;",
      ),
    );
  }
  if (variant === "A1") {
    changes.push(
      replaceUniqueQualificationAnchor(
        checkout,
        authorityPath,
        v4ProjectionAnchor,
        v4ProjectionExpansion,
      ),
    );
  }
  return changes;
};

const expectedVariantPaths = (
  variant: QualificationVariant,
): readonly string[] =>
  variant === "S4"
    ? []
    : variant === "S1"
      ? ["src/core/execution.ts"]
      : ["src/core/execution.ts", "src/core/authority-selection.ts"];

export type CommandOptions = Readonly<{ timeoutMs?: number }>;

export const command = (
  cwd: string,
  argv: readonly string[],
  options: CommandOptions = {},
): string => {
  const timeoutMs = options.timeoutMs ?? 300_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0)
    throw new Error("Child-process timeout must be a positive integer");
  const result = spawnSync(argv[0]!, argv.slice(1), {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    timeout: timeoutMs,
  });
  if (result.error || result.signal || result.status !== 0)
    throw new Error(
      argv[0] +
        " " +
        argv.slice(1).join(" ") +
        " failed: " +
        (result.stderr || String(result.error ?? result.signal ?? result.status)),
    );
  return result.stdout.trim();
};

// H06: the full required gate packages its clean, exact candidate once.
// Each case receives independent writable files; no mutable inodes are shared.
const packagedTemplatePath = (baseline: string, changedPaths: readonly string[]): string | null => {
  const temp = process.env.TMPDIR;
  if (changedPaths.length !== 0 || temp === undefined || !existsSync(temp)) return null;
  // The manifest inherits TMPDIR, but intentionally excludes the outer
  // ORDER_REQUIRED_CANDIDATE_SHA signal. Only the unique full-gate scratch
  // allocated by run-required-gate.ts may retain a package template.
  const scratch = realpathSync(temp);
  return basename(scratch).startsWith("order-required-gate-")
    ? join(scratch, "order-package-template-" + baseline)
    : null;
};

const copyPackageTree = (from: string, to: string): void => {
  const copy = spawnSync("cp", ["-a", "--reflink=auto", from, to], { encoding: "utf8", timeout: 120_000 });
  if (copy.status === 0) return;
  if (existsSync(to)) rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
};

const verifyPackageTree = (root: string, commit: string): void => {
  const installed = JSON.parse(readFileSync(join(root, "distribution/order/RELEASE.json"), "utf8"));
  if (installed.gitCommit !== commit) throw new Error("cached package source commit differs");
  const archive = readFileSync(join(root, "release/pontivus-order.tar.gz"));
  const actual = sha256(archive).slice("sha256:".length);
  const expected = readFileSync(join(root, "release/pontivus-order.tar.gz.sha256"), "utf8")
    .trim().split(/\s+/)[0];
  if (actual !== expected) throw new Error("cached package archive digest differs");
};

const retainPackageTemplate = (root: string, template: string, commit: string): void => {
  if (existsSync(template)) {
    if (lstatSync(template).isSymbolicLink()) throw new Error("package template must not be a symlink");
    verifyPackageTree(template, commit);
    return;
  }
  const temp = process.env.TMPDIR;
  if (temp === undefined) throw new Error("required gate scratch is unavailable");
  const staged = mkdtempSync(join(realpathSync(temp), "order-package-staged-"));
  try {
    copyPackageTree(join(root, "release"), join(staged, "release"));
    copyPackageTree(join(root, "distribution"), join(staged, "distribution"));
    verifyPackageTree(staged, commit);
    renameSync(staged, template);
  } finally {
    if (existsSync(staged)) rmSync(staged, { recursive: true, force: true });
  }
};

const restorePackageTemplate = (root: string, template: string, commit: string): string => {
  if (lstatSync(template).isSymbolicLink()) throw new Error("package template must not be a symlink");
  verifyPackageTree(template, commit);
  if (existsSync(join(root, "release")) || existsSync(join(root, "distribution")))
    throw new Error("case root already contains packaging output");
  copyPackageTree(join(template, "release"), join(root, "release"));
  copyPackageTree(join(template, "distribution"), join(root, "distribution"));
  verifyPackageTree(root, commit);
  const app = join(root, "distribution/order");
  command(app, ["bun", "scripts/generate-authority-catalog.ts", "verify", app, commit]);
  return app;
};

export const packageCandidate = async (root: string, source: string) => {
  const before = await captureCandidate(source);
  const baseline = await resolveHeadCommit(source);
  const template = packagedTemplatePath(baseline, before.changedPaths);
  const confirmSource = async (): Promise<void> => {
    const after = await captureCandidate(source);
    if (
      (await resolveHeadCommit(source)) !== baseline ||
      before.patchSha256 !== after.patchSha256 ||
      canonicalJson(before.changedPaths) !== canonicalJson(after.changedPaths)
    )
      throw new Error("source candidate changed during packaging");
  };
  if (template !== null && existsSync(template)) {
    const app = restorePackageTemplate(root, template, baseline);
    await confirmSource();
    return { app, sourceCommit: baseline, baseline,
      patchSha256: before.patchSha256, changedPaths: before.changedPaths };
  }
  const checkout = join(root, "candidate-source");
  if (existsSync(checkout))
    throw new Error("candidate root already contains a detached checkout");
  try {
    await materializeStageInspectionWorkspace(source, checkout, baseline);
    const observed = await captureCandidate(checkout);
    if (
      observed.patchSha256 !== before.patchSha256 ||
      canonicalJson(observed.changedPaths) !==
        canonicalJson(before.changedPaths)
    )
      throw new Error("private candidate does not equal admitted source delta");
    // A governed dirty candidate is committed only in the isolated test
    // checkout; its original baseline/delta remain the evidence identity.
    if (observed.changedPaths.length !== 0) {
      command(checkout, ["git", "add", "-A"]);
      command(checkout, [
        "git",
        "-c",
        "user.name=Order certification",
        "-c",
        "user.email=certification@example.invalid",
        "commit",
        "-qm",
        "exact certification candidate",
      ]);
    }
    const sourceCommit = GitCommitSchema.parse(
      command(checkout, ["git", "rev-parse", "HEAD"]),
    );
    const app = buildDistribution(root, checkout, sourceCommit, true);
    await confirmSource();
    if (template !== null) retainPackageTemplate(root, template, sourceCommit);
    return {
      app,
      sourceCommit,
      baseline,
      patchSha256: before.patchSha256,
      changedPaths: before.changedPaths,
    };
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
};

// Package one of the four-case private matched-control arms. The source is the
// frozen clean candidate; only the detached checkout may receive the two
// explicitly authorized test-only deltas.
export const packageQualificationCandidate = async (
  root: string,
  source: string,
  requestedVariant: string,
): Promise<QualificationPackage> => {
  const variant = assertQualificationVariant(requestedVariant);
  const candidate = validatePrivateQualificationRoot(root, source);
  if (!existsSync(root)) mkdirSync(root, { mode: 0o700 });
  validatePrivateQualificationRoot(root, candidate);
  const before = await captureCandidate(candidate);
  const baseline = await resolveHeadCommit(candidate);
  if (before.changedPaths.length !== 0)
    throw new Error("qualification requires a frozen clean candidate");
  const checkout = join(root, "qualification-source");
  if (existsSync(checkout))
    throw new Error("qualification root already contains a detached checkout");
  try {
    await materializeStageInspectionWorkspace(candidate, checkout, baseline);
    const sourceAfterMaterialization = await captureCandidate(candidate);
    if (
      sourceAfterMaterialization.patchSha256 !== before.patchSha256 ||
      canonicalJson(sourceAfterMaterialization.changedPaths) !==
        canonicalJson(before.changedPaths) ||
      (await resolveHeadCommit(candidate)) !== baseline
    )
      throw new Error(
        "frozen candidate changed during private qualification setup",
      );

    const changes = applyQualificationVariant(checkout, variant);
    const variantCapture = await captureCandidate(checkout);
    const expectedPaths = expectedVariantPaths(variant);
    if (
      canonicalJson(variantCapture.changedPaths) !==
      canonicalJson(expectedPaths)
    )
      throw new Error("qualification variant changed an unauthorized path");
    if (
      (variant === "S4") !== (changes.length === 0) ||
      (variant === "S1" && changes.length !== 1) ||
      (variant === "A1" && changes.length !== 2)
    )
      throw new Error("qualification variant change audit is incomplete");
    const parentCommit = await resolveHeadCommit(checkout);
    if (parentCommit !== baseline)
      throw new Error("private qualification checkout baseline drifted");
    if (variantCapture.changedPaths.length > 0) {
      command(checkout, ["git", "add", "--", ...variantCapture.changedPaths]);
      command(checkout, [
        "git",
        "-c",
        "user.name=Order certification",
        "-c",
        "user.email=certification@example.invalid",
        "commit",
        "-qm",
        "private qualification variant",
      ]);
    }
    const sourceCommit = GitCommitSchema.parse(
      command(checkout, ["git", "rev-parse", "HEAD"]),
    );
    if (
      command(checkout, [
        "git",
        "merge-base",
        "--is-ancestor",
        parentCommit,
        sourceCommit,
      ]) !== ""
    )
      throw new Error(
        "qualification package is not based on its frozen control parent",
      );
    if ((variant === "S4") !== (sourceCommit === baseline))
      throw new Error(
        "qualification candidate/control identity is inconsistent",
      );
    const app = buildDistribution(root, checkout, sourceCommit, true);
    const archive = join(root, "release", "pontivus-order.tar.gz");
    const after = await captureCandidate(candidate);
    if (
      (await resolveHeadCommit(candidate)) !== baseline ||
      after.patchSha256 !== before.patchSha256 ||
      canonicalJson(after.changedPaths) !== canonicalJson(before.changedPaths)
    )
      throw new Error(
        "source candidate changed during qualification packaging",
      );
    return {
      app,
      archive,
      variant,
      parentCommit,
      sourceCommit,
      baseline,
      sourcePatchSha256: before.patchSha256,
      sourceChangedPaths: before.changedPaths,
      variantPatchSha256: variantCapture.patchSha256,
      variantChangedPaths: variantCapture.changedPaths,
      changes,
      packageSha256: sha256(readFileSync(archive)),
    };
  } finally {
    // The detached checkout is disposable control material. Keep only the
    // built app/archive needed by the caller and never leave a mutable source
    // tree that could be mistaken for the frozen candidate.
    rmSync(checkout, { recursive: true, force: true });
  }
};

export const packageQualificationArm = async (
  root: string,
  source: string,
  caseId: string,
  armId: string,
): Promise<QualificationArmPackage> => {
  const definition = qualificationArmsForCase(caseId).find(
    (entry) => entry.id === armId,
  );
  if (definition === undefined)
    throw new Error("Unknown matched-control arm: " + caseId + "::" + armId);
  const packaged = await packageQualificationCandidate(
    root,
    source,
    definition.variant,
  );
  if (packaged.variant !== definition.variant)
    throw new Error("Qualification arm variant identity mismatch");
  return {
    caseId: definition.caseId,
    id: definition.id,
    variant: definition.variant,
    package: packaged,
  };
};

const buildDistribution = (
  root: string,
  checkout: string,
  sourceCommit: string,
  verifyCatalog: boolean,
) => {
  const output = join(root, "release");
  const extracted = join(root, "distribution");
  if (existsSync(output) || existsSync(extracted))
    throw new Error("qualification root contains stale packaging output");
  command(checkout, ["bun", "ci"]);
  command(checkout, ["node", "node_modules/vite/bin/vite.js", "build"]);
  command(checkout, ["bun", "scripts/package-release.ts", output]);
  mkdirSync(extracted);
  command(extracted, [
    "tar",
    "-xzf",
    join(output, "pontivus-order.tar.gz"),
    "-C",
    extracted,
  ]);
  const app = join(extracted, "order");
  if (sourceCommit === historicalSourceCommit) {
    // The pinned bootstrap control predates the converter and v3 instruction asset.
    for (const path of ["src/cli.ts", "src/installer.ts"]) {
      if (!readFileSync(join(app, path)).equals(readFileSync(join(checkout, path))))
        throw new Error("historical package differs from pinned source: " + path);
    }
  } else {
    // Converter-only boundary is preserved in the packaged app: the converter is
    // a distinct installer-invoked entrypoint, the shipped instruction asset is
    // strict v3, and no ordinary CLI runtime source reaches a predecessor decoder.
    if (!existsSync(join(app, "src/installer/legacy-conversion.ts")))
      throw new Error("packaged app lacks the distinct converter entrypoint");
    const packagedCli = readFileSync(join(app, "src/cli.ts"), "utf8");
    if (/(?:from|import\s*\()\s*["'][^"']*(?:legacy-codecs|legacy-conversion|installer-database)/.test(packagedCli))
      throw new Error("packaged CLI reaches a predecessor decoder");
    const packagedInstructions: unknown = JSON.parse(
      readFileSync(join(app, "resources/agent-instructions.json"), "utf8"),
    );
    if (
      (packagedInstructions as { version?: unknown }).version !== 3 ||
      "modelSelection" in (packagedInstructions as object)
    )
      throw new Error("packaged instruction asset is not strict shipped v3");
  }
  command(app, ["bun", "ci"]);
  const release = JSON.parse(readFileSync(join(app, "RELEASE.json"), "utf8"));
  if (release.gitCommit !== sourceCommit)
    throw new Error("packaged candidate source identity differs");
  if (verifyCatalog)
    command(app, [
      "bun",
      "scripts/generate-authority-catalog.ts",
      "verify",
      app,
      sourceCommit,
    ]);
  return app;
};

// Historical evidence is a distinct, unmodified package, never the candidate.
export const historicalSourceCommit =
  "7c686470756d35a52ea5f13ffaeaef872f63b231";
export const packageHistoricalCandidate = async (
  root: string,
  source: string,
) => {
  const checkout = join(root, "historical-source");
  try {
    command(root, [
      "git",
      "clone",
      "--no-hardlinks",
      "--no-local",
      source,
      checkout,
    ]);
    command(checkout, [
      "git",
      "checkout",
      "--detach",
      historicalSourceCommit,
    ]);
    if ((await resolveHeadCommit(checkout)) !== historicalSourceCommit)
      throw new Error("Historical source identity differs");
    const captured = await captureCandidate(checkout);
    if (captured.changedPaths.length !== 0)
      throw new Error("Historical checkout not pristine");
    const app = buildDistribution(
      root,
      checkout,
      historicalSourceCommit,
      false,
    );
    return {
      app,
      sourceCommit: historicalSourceCommit,
      baseline: historicalSourceCommit,
      patchSha256: captured.patchSha256,
      changedPaths: captured.changedPaths,
    };
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
};
