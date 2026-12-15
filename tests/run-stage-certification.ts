// Actual packaged daemon, actual HTTP handlers, actual pinned OpenCode and
// controlled model exchanges. No seeded WorkItems, conformance or Approval.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  readdirSync,
  cpSync,
  lstatSync,
  readlinkSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import {
  ArtifactRefSchema,
  EvidenceRefSchema,
  ApprovalSchema,
  InstallationReadinessSchema,
  ExecutionTaskIdSchema,
  RunIdSchema,
  RunSchema,
  RunEventSchema,
  WorkItemSchema,
  WorkItemDocumentationGitStatusSchema,
  WorkItemDocumentationCommitSchema,
  ProviderDiagnosticRecordSchema,
  ProviderPreparedRequestSchema,
  ProviderSubmissionSchema,
  AgentInstructionsConfigV3Schema,
  AbsoluteDirectoryPathSchema,
  ProjectIdSchema,
  InstructionBindingV3Schema,
  Sha256Schema,
  OrderConfigV5StateSchema,
  type AgentInstructionsConfigV3,
  type ProjectWorkflowSettings,
  type ProjectId,
  type WorkItemKind,
  type InstructionStage,
  type RunRole,
  type ExecutionTask,
  type Approval,
  type ArtifactRef,
  ConnectedRepositoryStateSchema,
  OpenCodeModelRefSchema,
  WorkItemSourceSnapshotSchema,
  ExpectedHashWriteResultSchema,
  WorkItemSchemaCatalogEntrySchema,
  WorkItemSchemaIdSchema,
  SignoffPackageSchema,
  ExecutionTaskSchema,
  CandidateReviewEventSchema,
  StageCompletionSchema,
  OpenCodeAccountStateSchema,
  RunEventPayloadSchema,
  type WorkItem,
  type Run,
  type RunEvent,
  type StageCompletion,
  type OpenCodeModelRef,
} from "../src/core/contracts.ts";
import {
  command,
  packageCandidate,
  packageHistoricalCandidate,
  packageQualificationArm,
  qualificationArmsForCase,
  historicalSourceCommit,
} from "./packaged-candidate.ts";
import {
  driveScenarioSchema,
  driveLineageFromRun,
  driveClaimSchema,
  driveRegistrationSchema,
  driveSessionReadbackSchema,
  driveHeldRequestSchema,
  matchedSeedSchema,
  matchedTaskKeySchema,
  executionIntervalSchema,
  requireMatchedCapacityWorkload,
  selectDrivePromptObservation,
  type DriveScenario,
} from "./drive-scenario-contract.ts";
import { OpenCodeAccountLoginAttemptSchema } from "../src/core/contracts.ts";
import { z } from "zod";
import { captureCandidate } from "../src/shell/candidate-workspace.ts";
import { resolveHeadCommit } from "../src/shell/repository.ts";
import { renderInstructionMethod, selectProjectEffectiveMethod } from "../src/core/agent-instructions.ts";
import {
  readAgentInstructionsState,
  writeAgentInstructionsExpected,
} from "../src/shell/agent-instructions-config.ts";
// Historical preimages are read and converted only through the installer-owned
// one-way converter, never through an ordinary runtime compatibility reader.
import { AgentInstructionsConfigSchema } from "../src/installer/legacy-codecs.ts";
import {
  readOrderConfigForUpgrade,
} from "../src/installer/legacy-conversion.ts";
import { canonicalJson, currentArtifactIdentity } from "../src/core/canonical.ts";
import { chromium } from "@playwright/test";
import {
  consoleModel,
  consoleModelAlt,
  consoleInstructionMarker,
  consoleSkillMarker,
  consoleMcpInstructionMarker,
  consoleMcpResultMarker,
  controlledModelSse,
  isolatedConsoleCommand,
  prepareConsoleIsolation,
  simulationConsoleServer,
  startConsoleProtocolFixture,
  runConsoleTerminal,
} from "./console-protocol-fixture.ts";
import {
  scopeForCase,
  type RequiredCaseScope,
} from "./required-case-inventory.ts";

// A case stops as soon as its declared evidence set is complete. The sentinel
// unwinds through the existing cleanup finally block, so child processes and
// the daemon are stopped before the case-local payload is emitted.
class CaseScopeComplete extends Error {
  constructor(readonly payload: Record<string, unknown>) {
    super("case scope complete");
  }
}

type CertificationTerminalState = {
  failure: unknown;
  success: unknown;
};

const newCertificationTerminalState = (): CertificationTerminalState => ({
  failure: undefined,
  success: undefined,
});

const recordCertificationOutcome = (
  state: CertificationTerminalState,
  error: unknown,
  caseId: string | undefined,
): void => {
  if (error instanceof CaseScopeComplete) {
    state.success = caseId === undefined
      ? error.payload
      : { ...error.payload, case: caseId };
    return;
  }
  // The first execution failure remains authoritative if cleanup later also
  // fails; cleanup evidence is still emitted at the cleanup boundary below.
  state.failure ??= error;
};

const recordCertificationSuccess = (
  state: CertificationTerminalState,
  payload: unknown,
): void => {
  state.success = payload;
};

const recordCertificationCleanupFailure = (
  state: CertificationTerminalState,
  error: unknown,
): void => {
  // A scoped completion is not a failure. Any cleanup failure after it is a
  // real certification failure and must prevent the success payload.
  state.failure ??= error;
};

const certificationTerminalOutcome = (
  state: CertificationTerminalState,
): { kind: "failure"; error: unknown } | { kind: "success"; payload: unknown } | null => {
  if (state.failure !== undefined)
    return { kind: "failure", error: state.failure };
  if (state.success !== undefined)
    return { kind: "success", payload: state.success };
  return null;
};

const root = process.argv[2];
if (!root) throw new Error("Private scenario root is required");
const mode = process.argv[3];
const caseId =
  mode === "--case" || mode === "--matched-arm-child" || mode === "--custody-regression"
    ? process.argv[4]
    : undefined;

if (mode === "--custody-regression") {
  if (caseId !== "PV-RUNNER" || process.argv.length !== 5)
    throw new Error("Exact PV-RUNNER custody regression identity required");
  const failureSummary = (error: unknown) => error instanceof Error
    ? { name: error.name, message: error.message }
    : String(error);
  const run = (
    name: string,
    body: (state: CertificationTerminalState) => void,
    cleanup?: () => void,
  ) => {
    const state = newCertificationTerminalState();
    try {
      body(state);
    } catch (error) {
      recordCertificationOutcome(state, error, caseId);
    }
    try {
      cleanup?.();
    } catch (error) {
      recordCertificationCleanupFailure(state, error);
    }
    const outcome = certificationTerminalOutcome(state);
    if (outcome === null)
      throw new Error("custody regression did not produce a terminal outcome");
    return outcome.kind === "success"
      ? { name, status: outcome.kind, payload: outcome.payload }
      : { name, status: outcome.kind, failure: failureSummary(outcome.error) };
  };
  const executionFailure = new Error("original execution failure");
  const cleanupFailure = new Error("cleanup failure");
  console.log(JSON.stringify({
    case: caseId,
    outcomes: [
      run("scoped-success", () => {
        throw new CaseScopeComplete({ completed: true });
      }),
      run("scoped-cleanup-failure", () => {
        throw new CaseScopeComplete({ completed: true });
      }, () => {
        throw cleanupFailure;
      }),
      run("normal-success", (state) => {
        recordCertificationSuccess(state, { completed: true });
      }),
      run("execution-and-cleanup-failure", () => {
        throw executionFailure;
      }, () => {
        throw cleanupFailure;
      }),
    ],
  }));
  process.exit(0);
}

const binary = process.env.PONTIVUS_ORDER_OPENCODE_BIN,
  driveRoot = process.env.PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT;
if (!binary || !driveRoot)
  throw new Error("Exact OpenCode/Drive tooling is required");
const matchedArmId =
  mode === "--matched-arm-child" ? process.argv[5] : undefined;
const matchedSeedPhase = mode === "--matched-arm-child" && process.argv[7] === "seed";
const matchedExecuting = mode === "--matched-arm-child" && process.argv[7] === "execute";
if (
  mode === "--case" &&
  (!caseId || !/^(?:OC-\d{2}|PV-[A-Z0-9]+|F06-[A-Z]+)$/.test(caseId))
)
  throw new Error("Exact required case identity required");
const candidateSchema = z.strictObject({
  app: z.string().min(1),
  sourceCommit: z.string().regex(/^[0-9a-f]{40}$/),
  baseline: z.string().regex(/^[0-9a-f]{40}$/),
  patchSha256: z.string().min(1),
  changedPaths: z.array(z.string()),
});
if (
  mode === "--console-parent" ||
  mode === "--historical-parent" ||
  mode === "--fresh-setup-parent"
) {
  const packaged =
    mode === "--historical-parent"
      ? await packageHistoricalCandidate(root, resolve("."))
      : await packageCandidate(root, resolve("."));
  const descriptor = join(root, "console-candidate.json");
  writeFileSync(descriptor, JSON.stringify(packaged), { mode: 0o600 });
  const outcomes = [];
  const requested = process.argv.slice(4);
  const consoleScenarios = ["accounts", "foreign-origin"] as const;
  const scenarios =
    mode === "--historical-parent"
      ? ["historical"]
      : mode === "--fresh-setup-parent"
        ? ["fresh-setup"]
        : requested.length === 0
          ? [...consoleScenarios]
          : (() => {
              if (
                !requested.every((value) =>
                  consoleScenarios.includes(
                    value as (typeof consoleScenarios)[number],
                  ),
                ) ||
                new Set(requested).size !== requested.length
              )
                throw new Error("Exact distinct console scenarios required");
              return requested;
            })();
  for (const scenario of scenarios) {
    const scratch = join(root, "console-" + scenario),
      caseRoot = join(root, "scenario-" + scenario);
    mkdirSync(caseRoot, { mode: 0o700 });
    let consoleBinary = binary;
    if (scenario === "historical") {
      // The immutable 7c686470 control enforces its own exact CLI pin.
      const tools = join(root, "historical-tools");
      if (!process.env.ORDER_HISTORICAL_OPENCODE_BIN)
        command(root, ["env", "BUN_INSTALL=" + tools, "bun", "install", "-g", "--trust", "@opencode/cli@2.2.6"]);
      consoleBinary = process.env.ORDER_HISTORICAL_OPENCODE_BIN || join(tools, "bin/opencode");
      if (command(root, [consoleBinary, "--version"]) !== "opencode v2.2.6")
        throw new Error("Historical bootstrap requires OpenCode 2.2.6");
    }
    prepareConsoleIsolation(scratch);
    const child = Bun.spawn(
      [
        ...isolatedConsoleCommand(scratch, [
          "bun",
          resolve("tests/run-stage-certification.ts"),
          caseRoot,
          "--console-child",
          descriptor,
          scratch,
          scenario,
        ]),
      ],
      { stdout: "pipe", stderr: "inherit", env: { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: consoleBinary } },
    );
    const deadline = setTimeout(() => child.kill("SIGKILL"), 480_000);
    try {
      const [output, exit] = await Promise.all([
        new Response(child.stdout).text(),
        child.exited,
      ]);
      if (exit !== 0)
        throw new Error("isolated Console " + scenario + " failed: " + exit);
      outcomes.push(JSON.parse(output.trim().split("\n").at(-1)!));
    } finally {
      clearTimeout(deadline);
      child.kill();
      await child.exited;
      rmSync(scratch, { recursive: true, force: true });
    }
  }
  console.log(JSON.stringify({ candidate: packaged, outcomes }));
  process.exit(0);
}
if (mode === "--stall-parent") {
  const packaged = await packageCandidate(root, resolve("."));
  const descriptor = join(root, "stall-candidate.json"),
    caseRoot = join(root, "stall");
  mkdirSync(caseRoot, { mode: 0o700 });
  writeFileSync(descriptor, JSON.stringify(packaged), { mode: 0o600 });
  const child = Bun.spawn(
    [
      "unshare",
      "--user",
      "--map-root-user",
      "--pid",
      "--fork",
      "--kill-child=SIGKILL",
      "--mount",
      "--mount-proc",
      "bun",
      resolve("tests/run-stage-certification.ts"),
      caseRoot,
      "--stall-child",
      descriptor,
    ],
    { stdout: "pipe", stderr: "inherit" },
  );
  const deadline = setTimeout(() => child.kill("SIGKILL"), 3_840_000);
  try {
    const [output, exit] = await Promise.all([
      new Response(child.stdout).text(),
      child.exited,
    ]);
    if (exit !== 0)
      throw new Error("supervised productive stall failed: " + exit);
    console.log(output.trim());
  } finally {
    clearTimeout(deadline);
    child.kill();
    await child.exited;
  }
  process.exit(0);
}
if (
  mode !== undefined &&
  mode !== "--console-child" &&
  mode !== "--stall-child" &&
  mode !== "--matched-arm-child" &&
  mode !== "--case"
)
  throw new Error("Unknown certification mode");
const stopChild = async (child: ReturnType<typeof Bun.spawn>): Promise<void> => {
  if (child.exitCode === null) {
    child.kill("SIGTERM");
    const exitedGracefully = await Promise.race([
      child.exited.then(() => true),
      Bun.sleep(2_000).then(() => false),
    ]);
    if (!exitedGracefully) {
      child.kill("SIGKILL");
      const exitedAfterKill = await Promise.race([
        child.exited.then(() => true),
        Bun.sleep(2_000).then(() => false),
      ]);
      if (!exitedAfterKill)
        throw new Error("matched child process did not exit after SIGKILL");
      throw new Error("matched child process required SIGKILL during cleanup");
    }
  }
  const exitCode = await child.exited;
  if (exitCode !== 0)
    throw new Error("matched child process exited with code " + exitCode);
};

// Matched arms share one drained, actual pre-signoff seed at the same
// absolute adopter/state paths. Package and arm evidence remain outside it.
const snapshotDigest = (directory: string): string => {
  const digest = createHash("sha256");
  const walk = (path: string, relative: string) => {
    const stat = lstatSync(path);
    digest.update(JSON.stringify([relative, stat.mode]) + "\n");
    if (stat.isDirectory()) {
      for (const name of readdirSync(path).sort())
        walk(join(path, name), relative + "/" + name);
    } else if (stat.isSymbolicLink()) {
      digest.update(JSON.stringify(readlinkSync(path)));
    } else if (stat.isFile()) {
      digest.update(createHash("sha256").update(readFileSync(path)).digest());
    } else throw new Error("Unsettled or unsupported matched seed entry: " + path);
  };
  walk(directory, ".");
  return "sha256:" + digest.digest("hex");
};
// Matched controls are dispatched before ordinary candidate packaging, daemon
// setup or lifecycle execution.
if (caseId !== undefined && scopeForCase(caseId) === "matched-control") {
  const definitions = qualificationArmsForCase(caseId);
  if (mode === "--case") {
    const source = resolve(".");
    const baseline = await resolveHeadCommit(source);
    const before = await captureCandidate(source);
    if (before.changedPaths.length !== 0)
      throw new Error("matched control requires a frozen clean candidate");
    const candidate = {
      sourceCommit: baseline,
      baseline,
      patchSha256: before.patchSha256,
      changedPaths: before.changedPaths,
    };
    const packages: (Awaited<ReturnType<typeof packageQualificationArm>> & {
      descriptor: string; expectedCandidate: z.infer<typeof candidateSchema>;
    })[] = [];
    for (const definition of definitions) {
      console.error("[" + caseId + "] packaging " + definition.id);
      const packaged = await packageQualificationArm(
        join(root, "matched-package-" + definition.id), source, caseId, definition.id,
      );
      const expectedCandidate = {
        app: packaged.package.app,
        sourceCommit: packaged.package.sourceCommit,
        baseline: packaged.package.baseline,
        patchSha256: packaged.package.sourcePatchSha256,
        changedPaths: [...packaged.package.sourceChangedPaths],
      };
      const descriptor = join(root, "matched-candidate-" + definition.id + ".json");
      writeFileSync(descriptor, JSON.stringify(expectedCandidate), { mode: 0o600 });
      packages.push({ ...packaged, descriptor, expectedCandidate });
    }
    const executeTopology = async (topology: "same" | "across") => {
    const workload = join(root, "matched-workload-" + topology);
    const frozenSeed = join(root, "matched-seed-" + topology);
    const runChild = async (entry: typeof packages[number], phase: "seed" | "execute") => {
      const label = "[" + caseId + "/" + topology + "] " + phase + " " + entry.id;
      console.error(label + " started");
      const child = Bun.spawn([
        "bun", resolve("tests/run-stage-certification.ts"), workload,
        "--matched-arm-child", caseId, entry.id, entry.descriptor, phase,
      ], { stdout: "pipe", stderr: "inherit", env: { ...process.env, ORDER_MATCHED_TOPOLOGY: topology } });
      let settled = false;
      const exitResult = child.exited.then(exit => {
        settled = true;
        return exit;
      });
      try {
        const [output, exit] = await Promise.all([
          new Response(child.stdout).text(), exitResult,
        ]);
        if (exit !== 0) throw new Error(label + " failed: " + output.trim());
        const result: unknown = JSON.parse(output.trim().split("\n").at(-1)!);
        console.error(label + " exited successfully");
        return result;
      } finally {
        if (!settled) await stopChild(child);
      }
    };
    mkdirSync(workload, { mode: 0o700 });
    const seed = z.strictObject({ case: z.literal(caseId), matchedSeed: matchedSeedSchema })
      .parse(await runChild(packages[0]!, "seed")).matchedSeed;
    const seedDigest = snapshotDigest(workload);
    cpSync(workload, frozenSeed, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
    if (snapshotDigest(frozenSeed) !== seedDigest) throw new Error("matched seed copy differs");
    const arms = [];
    for (const entry of packages) {
      rmSync(workload, { recursive: true, force: true });
      cpSync(frozenSeed, workload, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
      if (snapshotDigest(workload) !== seedDigest || snapshotDigest(frozenSeed) !== seedDigest)
        throw new Error("matched seed restore differs");
      const result = z.strictObject({
        case: z.literal(caseId),
        matchedArm: z.object({
          id: z.literal(entry.id),
          candidate: candidateSchema,
          seed: matchedSeedSchema,
        }).passthrough(),
      }).parse(await runChild(entry, "execute"));
      if (JSON.stringify(result.matchedArm.candidate) !== JSON.stringify(entry.expectedCandidate) ||
          JSON.stringify(result.matchedArm.seed) !== JSON.stringify(seed))
        throw new Error("matched arm executed foreign package or pre-signoff seed");
      const evidenceDestination = join(root, "matched-arm-" + topology + "-" + entry.id);
      // Retain each arm's actual evidence separately; never reuse its post-signoff state.
      renameSync(workload, evidenceDestination);
      arms.push({ ...result.matchedArm, control: entry.package, evidenceDestination, seedDigest });
    }
    if (snapshotDigest(frozenSeed) !== seedDigest) throw new Error("frozen seed changed during comparison");
    return { seed, seedDigest, arms };
    };
    const same = await executeTopology("same");
    const across = caseId === "PV-CAPACITY" ? await executeTopology("across") : undefined;
    const after = await captureCandidate(source);
    const current = await resolveHeadCommit(source);
    const candidateIsolation = {
      sourceCommit: current,
      baseline,
      patchSha256: after.patchSha256,
      changedPaths: after.changedPaths,
    };
    if (JSON.stringify(candidateIsolation) !== JSON.stringify(candidate))
      throw new Error("frozen candidate changed during matched control execution");
    console.log(JSON.stringify({
      case: caseId,
      matchedControl: { caseId, candidate, ...same, ...(across === undefined ? {} : { across }), candidateIsolation },
    }));
    process.exit(0);
  }
  if (mode !== "--matched-arm-child" || process.argv.length !== 8 ||
      !(matchedSeedPhase || matchedExecuting) ||
      !definitions.some(definition => definition.id === matchedArmId))
    throw new Error("Unknown or incomplete matched arm identity");
} else if (mode === "--matched-arm-child") {
  throw new Error("matched arm child requires a matched-control case");
}
const candidate =
  mode === "--matched-arm-child"
    ? candidateSchema.parse(
        JSON.parse(readFileSync(process.argv[6]!, "utf8")),
      )
    : mode !== undefined && mode !== "--case"
      ? candidateSchema.parse(
          JSON.parse(readFileSync(process.argv[4]!, "utf8")),
        )
    : await packageCandidate(root, resolve("."));
if (
  mode !== undefined &&
  mode !== "--case" &&
  JSON.parse(readFileSync(join(candidate.app, "RELEASE.json"), "utf8"))
    .gitCommit !== candidate.sourceCommit
)
  throw new Error("isolated package identity mismatch");
const installed = (path: string) =>
  pathToFileURL(join(candidate.app, path)).href;
const cli: typeof import("../src/cli.ts") = await import(
  installed("src/cli.ts")
);
const config: typeof import("../src/shell/config.ts") = await import(
  installed("src/shell/config.ts")
);
const server: typeof import("../src/daemon/server.ts") = await import(
  installed("src/daemon/server.ts")
);
const op: typeof import("../src/shell/opencode.ts") = await import(
  installed("src/shell/opencode.ts")
);
const runtime: typeof import("../src/shell/runtime.ts") = await import(
  installed("src/shell/runtime.ts")
);
const sources: typeof import("../src/core/work-item-source.ts") = await import(
  installed("src/core/work-item-source.ts")
);
const hash = (text: string) =>
  "sha256:" + createHash("sha256").update(text).digest("hex");
const assert: (condition: unknown, detail: string) => asserts condition = (
  condition,
  detail,
) => {
  if (!condition) throw new Error(detail);
};
const caseScope: RequiredCaseScope =
  caseId === undefined ? "full" : scopeForCase(caseId);
const stopAt = (
  scope: RequiredCaseScope,
  payload: Record<string, unknown>,
): void => {
  if (caseId !== undefined && caseScope === scope)
    throw new CaseScopeComplete(payload);
};

const target = join(root, "adopter"),
  state = join(root, "state"),
  harness = join(root, "drive"),
  home = join(root, "home");
const restoredSeed = matchedExecuting ? matchedSeedSchema.parse(JSON.parse(readFileSync(join(root, "seed.json"), "utf8"))) : null;
const taskKeys = matchedTaskKeySchema.options;
type MatchedTaskKey = typeof taskKeys[number];
const taskRef = (key: MatchedTaskKey) => "GW-FR-CERTIFICATION-" + key.toUpperCase();
const taskPath = (key: MatchedTaskKey) => "src/" + key + ".ts";
const taskDoc = (key: MatchedTaskKey) => "docs/" + key + ".md";
// Matched cases use exact claim registration; legacy single-scenario callers retain their existing launch boundary.
const project = mode === "--matched-arm-child" ? "order" : "productive-adopter";
// One explicit Registered READY Project identity, always paired with its exact
// canonical Git root. S-02/a's strict v5 builder is the only config writer and
// S-01's strict v3 Project row is the only productive model source; no global
// model, unscoped reference root or implicit `order` Project is synthesized.
const certifiedProjectId: ProjectId = ProjectIdSchema.parse(project);
const projectModelRow = (
  stateRoot: string,
): AgentInstructionsConfigV3["projectSettings"][number] => {
  const row = readAgentInstructionsState(stateRoot).configuration.projectSettings.find(
    (settings) => settings.projectId === certifiedProjectId && settings.repositoryRoot === target,
  );
  assert(row !== undefined, "productive Project model row is absent for the certified identity/root");
  return row;
};
const withProjectRow = (
  configuration: AgentInstructionsConfigV3,
  row: ProjectWorkflowSettings,
): AgentInstructionsConfigV3 =>
  AgentInstructionsConfigV3Schema.parse({
    ...configuration,
    projectSettings: [
      ...configuration.projectSettings.filter((settings) => settings.projectId !== row.projectId),
      row,
    ].sort((left, right) => left.projectId.localeCompare(right.projectId)),
  });
const setProjectDefaultModel = (
  stateRoot: string,
  model: OpenCodeModelRef,
  projectId: ProjectId = certifiedProjectId,
  repositoryRoot: string = target,
): void => {
  const current = readAgentInstructionsState(stateRoot);
  const base = current.configuration.projectSettings.find(
    (settings) => settings.projectId === projectId && settings.repositoryRoot === repositoryRoot,
  );
  const written = writeAgentInstructionsExpected(
    stateRoot,
    current.sha256,
    withProjectRow(current.configuration, {
      projectId,
      repositoryRoot: AbsoluteDirectoryPathSchema.parse(repositoryRoot),
      defaultModel: model,
      ...(base === undefined
        ? {
            assignmentOverrides: [],
            assignmentModels: [],
            promptOverrides: [],
            skillOverrides: [],
          }
        : {
            assignmentOverrides: base.assignmentOverrides,
            assignmentModels: base.assignmentModels,
            promptOverrides: base.promptOverrides,
            skillOverrides: base.skillOverrides,
          }),
    }),
  );
  assert(written !== null, "explicit Project model row was not admitted");
};
const acrossRoots = mode === "--matched-arm-child" && process.env.ORDER_MATCHED_TOPOLOGY === "across";
if (acrossRoots && caseId !== "PV-CAPACITY") throw new Error("foreign matched topology");
const secondTarget = join(root, "adopter-second");
const repositoryRoots = acrossRoots ? [target, secondTarget] : [target];
const secondProject = "order-cross";
const sourceMarker = "CERTIFICATION_ADOPTER_ROOT_AUTHORITY";
const productMarker = "CERTIFICATION_ADOPTER_PRODUCT_REQUIREMENT";
const dependencyMarker = "CERTIFICATION_IGNORED_RECHARTS_INSTRUCTIONS";
const ignored =
  "node_modules/.pnpm/recharts@3.0.0/node_modules/recharts/AGENTS.md";
if (!matchedExecuting) {
for (const path of [
  target,
  state,
  harness,
  home,
  join(target, "docs"),
  join(target, "src"),
])
  mkdirSync(path);
writeFileSync(join(target, "AGENTS.md"), "# " + sourceMarker + "\n");
writeFileSync(
  join(target, "src/AGENTS.md"),
  "# Exact nested project instruction\n",
);
writeFileSync(
  join(target, "docs/product.md"),
  "# " + productMarker + "\n\nThe target must export value 2.\n",
);
if (matchedSeedPhase) {
  for (const key of taskKeys) {
    writeFileSync(join(target, taskPath(key)), "export const value = 1;\n");
    writeFileSync(join(target, taskDoc(key)), "# " + taskRef(key) + "\n\nOnly " + taskPath(key) + " must export value 2.\n");
  }
} else writeFileSync(join(target, "src/value.ts"), "export const value = 1;\n");
writeFileSync(join(target, ".gitignore"), "/node_modules/\n");
writeFileSync(
  join(target, "pontivus-order.toml"),
  [
    "version = 1",
    'projectId = "' + project + '"',
    "",
    "[authority]",
    'p1 = ["AGENTS.md","src/AGENTS.md"]',
    "p2 = []",
    matchedSeedPhase ? 'p3 = ' + JSON.stringify(["docs/product.md", ...taskKeys.map(taskDoc)]) : 'p3 = ["docs/product.md"]',
    "p4 = []",
    "p5 = []",
    "p6 = []",
    "",
    "[refs]",
    'GW-FR-CERTIFICATION = "docs/product.md"',
    ...(matchedSeedPhase ? taskKeys.map(key => taskRef(key) + ' = ' + JSON.stringify(taskDoc(key))) : []),
    "",
    "[governance.fitness]",
    'GW-P1-FCIS = ["architecture"]',
    "",
    "[concerns.shell]",
    'authority = ["docs/product.md"]',
    'paths = ["src/**"]',
    'gates = ["test"]',
    "",
    ...(matchedSeedPhase ? taskKeys.flatMap(key => [
      '[concerns.' + key + ']',
      'authority = ' + JSON.stringify([taskDoc(key)]),
      'paths = ' + JSON.stringify([taskPath(key)]),
      'gates = ' + JSON.stringify(['test-' + key]),
      '',
      '[verification.test-' + key + ']',
      'argv = ' + JSON.stringify(['bash', '-c', "grep -Fxq 'export const value = 2;' " + taskPath(key)]),
      'cwd = "."', 'timeoutSeconds = 30', 'inheritEnv = ["PATH"]',
      'materialRefs = ' + JSON.stringify([taskDoc(key)]), '',
    ]) : []),
    "[verification.test]",
    "argv = " +
      JSON.stringify([
        "bash",
        "-c",
        matchedSeedPhase
          ? "grep -Fxq '# " + sourceMarker + "' AGENTS.md && grep -Fxq '# Exact nested project instruction' src/AGENTS.md && test $(find src -type f | wc -l) -eq 5"
          : "grep -Fxq 'export const value = 2;' src/value.ts",
      ]),
    'cwd = "."',
    "timeoutSeconds = 30",
    'inheritEnv = ["PATH"]',
    'materialRefs = ["docs/product.md"]',
    "",
    "[verification.architecture]",
    "argv = " +
      JSON.stringify([
        "bash",
        "-c",
        "test -f AGENTS.md && test -f src/AGENTS.md && test $(find src -type f | wc -l) -eq " + (matchedSeedPhase ? 5 : 2),
      ]),
    'cwd = "."',
    "timeoutSeconds = 30",
    'inheritEnv = ["PATH"]',
    'materialRefs = ["AGENTS.md","src/AGENTS.md"]',
    "",
  ].join("\n"),
);
command(target, ["git", "init", "-q"]);
command(target, [
  "git",
  "config",
  "--local",
  "user.name",
  "Order certification",
]);
command(target, [
  "git",
  "config",
  "--local",
  "user.email",
  "certification@example.invalid",
]);
command(target, ["git", "add", "."]);
command(target, ["git", "commit", "-qm", "adopter baseline"]);
mkdirSync(join(target, ignored.slice(0, ignored.lastIndexOf("/"))), {
  recursive: true,
});
writeFileSync(join(target, ignored), dependencyMarker + "\n");
if (acrossRoots) {
  cpSync(target, secondTarget, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
  const manifestPath = join(secondTarget, "pontivus-order.toml");
  const manifest = readFileSync(manifestPath, "utf8");
  assert(manifest.split('projectId = "order"').length === 2, "second project identity anchor differs");
  writeFileSync(manifestPath, manifest.replace('projectId = "order"', 'projectId = "' + secondProject + '"'));
  command(secondTarget, ["git", "add", "pontivus-order.toml"]);
  command(secondTarget, ["git", "commit", "-qm", "distinct matched project identity"]);
}
} else {
  assert(restoredSeed !== null && command(target, ["git", "rev-parse", "HEAD"]) === restoredSeed.baseline &&
    new Set(restoredSeed.items.map(item => item.work.repositoryRoot)).size === repositoryRoots.length &&
    restoredSeed.items.every(item => repositoryRoots.includes(item.work.repositoryRoot) &&
      command(item.work.repositoryRoot, ["git", "rev-parse", "HEAD"]) === item.signoff.baselineCommit),
    "restored adopter baseline differs");
  rmSync(harness, { recursive: true, force: true });
  mkdirSync(harness, { mode: 0o700 });
}
const wrapper = join(harness, "opencode");
const driveRegistry = join(harness, "drive-registry");
mkdirSync(driveRegistry, { mode: 0o700 });
writeFileSync(
  wrapper,
  readFileSync("tests/fixtures/opencode-drive-wrapper.sh"),
  { mode: 0o755 },
);
writeFileSync(join(harness, "real-path"), binary + "\n");
const reserve = () =>
  Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const port = reserve();
const bind = "127.0.0.1:" + port.port;
port.stop(true);
const env = {
  ...process.env,
  HOME: home,
  PONTIVUS_ORDER_STATE_ROOT: state,
  PONTIVUS_ORDER_BIND: bind,
  PONTIVUS_ORDER_OPENCODE_BIN: wrapper,
  ORDER_DRIVE_REGISTRY_ROOT: driveRegistry,
};
if (mode === "--console-child") {
  const scratch = process.argv[5],
    scenario = process.argv[6];
  assert(
    scratch &&
      (scenario === "accounts" ||
        scenario === "foreign-origin" ||
        scenario === "historical" ||
        scenario === "fresh-setup"),
    "exact Console scenario required",
  );
  const promptMarker = "Order lifecycle stage: R1";
  // OpenCode 2.4.4 names sessions through a background model exchange that
  // embeds the first user message. It is not a productive turn: answer it as
  // such before applying the productive-context assertions below.
  const titleRequestMarker =
    "You name conversations so the user can find them later";
  const question = "Confirm the controlled account admission.";
  const productiveRequests: string[] = [];
  const nativeResults: { id: string; content: string }[] = [];
  const callSkill = "order-controlled-skill",
    callMcp = "order-controlled-mcp";
  const fixture = startConsoleProtocolFixture(
    scratch,
    (raw) => {
      const message = z
        .object({
          model: z.string(),
          messages: z.array(
            z.object({
              role: z.string(),
              content: z.unknown().optional(),
              tool_call_id: z.string().optional(),
            }),
          ),
          tools: z
            .array(z.object({ function: z.object({ name: z.string() }) }))
            .optional(),
        })
        .parse(raw);
      assert(message.model === consoleModel.id, "unexpected external model");
      const actual = JSON.stringify(message.messages);
      if (!actual.includes(promptMarker))
        return controlledModelSse(crypto.randomUUID(), {
          text: "Controlled account certification",
        });
      if (
        message.messages.some(
          (row) =>
            row.role === "system" &&
            typeof row.content === "string" &&
            row.content.includes(titleRequestMarker),
        )
      )
        return controlledModelSse(crypto.randomUUID(), {
          text: "Controlled account certification",
        });
      assert(
        actual.includes(sourceMarker) && actual.includes(productMarker),
        "actual productive authority not present",
      );
      assert(
        actual.includes(consoleInstructionMarker) &&
          actual.includes(consoleMcpInstructionMarker),
        "actual trusted integration instructions missing",
      );
      productiveRequests.push(actual);
      const step = productiveRequests.length;
      const result = (id: string, marker: string) => {
        const matches = message.messages.filter(
          (row) => row.role === "tool" && row.tool_call_id === id,
        );
        assert(
          matches.length === 1 &&
            JSON.stringify(matches[0]!.content).includes(marker),
          "actual native result missing: " + id,
        );
        nativeResults.push({
          id,
          content: JSON.stringify(matches[0]!.content),
        });
      };
      if (step === 1) {
        assert(
          message.tools?.some((tool) => tool.function.name === "skill"),
          "native skill not advertised",
        );
        return controlledModelSse(crypto.randomUUID(), {
          tool: "skill",
          callId: callSkill,
          args: { id: "order-proof-skill" },
        });
      }
      if (step === 2) {
        result(callSkill, consoleSkillMarker);
        assert(
          message.tools?.some(
            (tool) => tool.function.name === "order-proof_echo",
          ),
          "admitted native MCP tool not advertised",
        );
        return controlledModelSse(crypto.randomUUID(), {
          tool: "order-proof_echo",
          callId: callMcp,
          args: { text: "controlled native proof" },
        });
      }
      assert(step === 3, "unexpected productive model exchange");
      result(callMcp, consoleMcpResultMarker);
      return controlledModelSse(crypto.randomUUID(), {
        text: JSON.stringify([
          { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question },
        ]),
      });
    },
    { foreignAuthorizationOrigin: scenario === "foreign-origin" },
  );
  if (scenario === "accounts")
    writeFileSync(
      join(scratch, "schedule-source"),
      resolve("tests/console-protocol-fixture.ts") + "\n",
    );
  writeFileSync(join(harness, "console-protocol-root"), scratch + "\n");
  try {
    await fixture.preflight();
    if (scenario === "historical" || scenario === "fresh-setup") {
      const terminal = await runConsoleTerminal(
        candidate.app,
        env,
        "setup",
        target,
        fixture,
      );
      if (scenario === "historical") {
        assert(
          candidate.sourceCommit === historicalSourceCommit,
          "historical package identity differs",
        );
        if (terminal.exit !== 0) {
          // Preserve the first divergence, do not represent the diagnostic
          // recovery as successful historical setup. This v4 document remains
          // immutable legacy evidence; it is written as raw historical bytes
          // because the productive v5 writer cannot emit a global model.
          rmSync(runtime.statePaths(state).config, { force: true });
          writeFileSync(
            runtime.statePaths(state).config,
            JSON.stringify({
              version: 4,
              model: consoleModel,
              repositoryRoots: [target],
              referenceRoots: [],
            }),
            { mode: 0o600 },
          );
        }
        const legacy = readOrderConfigForUpgrade(state);
        assert(
          legacy.version === 4 &&
            canonicalJson(legacy.model) === canonicalJson(consoleModel) &&
            legacy.repositoryRoots.length === 1 &&
            legacy.repositoryRoots[0] === target,
          "historical v4 diagnostic recovery did not retain its exact legacy model and root",
        );
      } else {
        assert(
          terminal.exit === 0 &&
            terminal.deviceApproved &&
            terminal.modelSelected &&
            terminal.configurationComplete,
          "fresh actual guided setup failed",
        );
      }
      const saved =
        scenario === "fresh-setup" ? config.readOrderConfig(state) : null;
      if (saved !== null) {
        const selectedRow = projectModelRow(state);
        assert(
          canonicalJson(selectedRow.defaultModel) === canonicalJson(consoleModel) &&
            selectedRow.repositoryRoot === target &&
            saved.repositoryRoots.length === 1 &&
            saved.repositoryRoots[0] === target &&
            saved.projectReferences.every(
              (reference) => reference.repositoryRoot === target,
            ),
          "fresh setup did not persist the exact Project model and root",
        );
      }
      let retainedSetupExit: number | null = null,
        versionOutput = "",
        explicitLogin: null | Awaited<ReturnType<typeof runConsoleTerminal>> =
          null;
      if (scenario === "fresh-setup") {
        let retainedOutput = "";
        retainedSetupExit = await cli.runCli(
          ["setup"],
          env,
          (text) => {
            retainedOutput += text;
          },
          (text) => {
            throw new Error(text);
          },
          async (prompt) => {
            throw new Error("Retained setup unexpectedly prompted: " + prompt);
          },
        );
        assert(
          retainedSetupExit === 0 &&
            retainedOutput.includes("existing choices retained") &&
            JSON.stringify(config.readOrderConfig(state)) ===
              JSON.stringify(saved),
          "retained setup altered persisted choices",
        );
        explicitLogin = await runConsoleTerminal(
          candidate.app,
          env,
          "login",
          target,
          fixture,
        );
        assert(
          explicitLogin.exit === 0 && explicitLogin.deviceApproved,
          "actual standalone login failed",
        );
        assert(
          JSON.stringify(config.readOrderConfig(state)) ===
            JSON.stringify(saved),
          "provider login changed Order configuration",
        );
        assert(
          (await cli.runCli(["--version"], env, (text) => {
            versionOutput += text;
          })) === 0,
          "actual packaged CLI version failed",
        );
        const release = z
          .object({ version: z.string() })
          .parse(
            JSON.parse(
              readFileSync(join(candidate.app, "RELEASE.json"), "utf8"),
            ),
          );
        assert(
          versionOutput.trim() === release.version,
          "CLI version differs from release",
        );
        const workspaces = readFileSync(
          join(harness, "account-control-workspaces"),
          "utf8",
        )
          .trim()
          .split("\n");
        assert(
          workspaces.length > 0 &&
            workspaces.every(
              (path) => path === join(state, "opencode", "account-control"),
            ),
          "standalone or guided account control escaped private workspace",
        );
        const logins = readFileSync(join(harness, "login-argv.jsonl"), "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        assert(
          JSON.stringify(logins) ===
            JSON.stringify([
              ["--standalone", "auth", "login"],
              ["--standalone", "auth", "login", "opencode"],
            ]),
          "actual login argv differs",
        );
      }
      const daemon = await server.startOrderDaemon(env);
      try {
        const base = "http://" + bind;
        let location = "";
        assert(
          (await cli.runCli(["open", "--no-tunnel"], env, (text) => {
            location += text;
          })) === 0,
          "actual setup browser bootstrap failed",
        );
        const connected = await fetch(location.trim(), { redirect: "manual" });
        const cookie = connected.headers.get("set-cookie")?.split(";")[0];
        assert(
          connected.status === 303 && cookie,
          "actual setup browser session absent",
        );
        const request = (method: string, path: string, body?: unknown) =>
          fetch(base + path, {
            method,
            headers: {
              Cookie: cookie!,
              ...(method === "GET"
                ? {}
                : { Origin: base, "Content-Type": "application/json" }),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          });
        const accountResponse = await request("GET", "/api/opencode/accounts");
        assert(
          accountResponse.status === 200,
          "setup account observation failed",
        );
        const accounts = OpenCodeAccountStateSchema.parse(
          await accountResponse.json(),
        );
        const ready = accounts.accounts.some(
          (row) =>
            row.id === accounts.activeAccountId &&
            row.status.status === "READY",
        );
        assert(
          ready,
          "no actual ready account after setup; historical diagnostic cannot establish root cause",
        );
        const modelsResponse = await request("GET", "/api/settings/models");
        assert(modelsResponse.status === 200, "setup model observation failed");
        const models = OpenCodeModelRefSchema.array().parse(
          await modelsResponse.json(),
        );
        assert(
          models.some(
            (row) =>
              row.id === consoleModel.id &&
              row.providerID === consoleModel.providerID,
          ),
          "setup model absent",
        );
        if (scenario === "historical") {
          const created = await request("POST", "/api/work-items", {
            projectId: project,
            schemaId: "change-v2",
            title: "Historical root cause probe",
            concernIds: ["shell"],
          });
          assert(
            created.status === 201,
            "historical WorkItem creation failed before authority probe",
          );
          const item = WorkItemSchema.parse(await created.json());
          const before = fixture.observations.filter(
            (row) => row.kind === "model-request",
          ).length;
          const refused = await request(
            "POST",
            "/api/work-items/" + item.id + "/runs",
            { mode: "INTERACTIVE" },
          );
          const failure = z
            .object({ code: z.string(), message: z.string() })
            .parse(await refused.json());
          assert(
            refused.status === 409 &&
              failure.code === "CURRENT_STATE_CONFLICT" &&
              failure.message.includes(
                "stage template AuthorityRef is not reachable in R1 context: GW-DOC-WORK-LIFECYCLE-V1",
              ),
            "historical failure did not reach expected authority boundary: " +
              JSON.stringify(failure),
          );
          const observed = await request("GET", "/api/work-items/" + item.id),
            runs = await request("GET", "/api/work-items/" + item.id + "/runs");
          assert(
            observed.status === 200 &&
              WorkItemSchema.parse(await observed.json()).stage === "IDEA" &&
              runs.status === 200 &&
              RunSchema.array().parse(await runs.json()).length === 0 &&
              fixture.observations.filter((row) => row.kind === "model-request")
                .length === before &&
              !existsSync(join(harness, "productive-workspaces")),
            "historical refusal changed state or invoked provider",
          );
          console.log(
            JSON.stringify({
              scenario,
              sourceCommit: candidate.sourceCommit,
              terminal,
              diagnosticRecovery: terminal.exit !== 0,
              status: refused.status,
              failure,
              ready,
              runCount: 0,
            }),
          );
        } else {
          const readiness = await request("GET", "/api/settings/readiness");
          assert(
            readiness.status === 200 &&
              InstallationReadinessSchema.parse(await readiness.json()).ready,
            "fresh setup not ready",
          );
          let statusOutput = "";
          assert(
            (await cli.runCli(["status"], env, (text) => {
              statusOutput += text;
            })) === 0,
            "actual CLI status failed",
          );
          const health = await request("GET", "/api/health");
          assert(
            health.status === 200 &&
              JSON.stringify(JSON.parse(statusOutput)) ===
                JSON.stringify(await health.json()),
            "CLI status did not observe actual daemon health",
          );
          console.log(
            JSON.stringify({
              scenario,
              sourceCommit: candidate.sourceCommit,
              terminal,
              ready,
              accountId: accounts.activeAccountId,
              retainedSetupExit,
              explicitLogin,
              versionOutput,
              statusOutput,
            }),
          );
        }
      } finally {
        await daemon.stop();
      }
    } else {
      // This is an existing installation with no saved provider credential;
      // the only credential creation below is the actual daemon login protocol.
      // The productive model is an explicit v3 Project row, never a global
      // config default, and the v5 config binds the exact Project/root pair.
      config.writeOrderConfig(
        state,
        config.buildOrderConfig([target], [
          {
            projectId: certifiedProjectId,
            repositoryRoot: target,
            referenceRoots: [],
          },
        ]),
      );
      setProjectDefaultModel(state, consoleModel);
      const daemon = await server.startOrderDaemon(env);
      try {
        const base = "http://" + bind;
        let location = "";
        assert(
          (await cli.runCli(["open", "--no-tunnel"], env, (text) => {
            location += text;
          })) === 0,
          "Console browser bootstrap failed",
        );
        const connected = await fetch(location.trim(), { redirect: "manual" });
        const cookie = connected.headers.get("set-cookie")?.split(";")[0];
        assert(
          connected.status === 303 &&
            cookie?.startsWith("pontivus_order_session="),
          "actual browser session absent",
        );
        const request = async (method: string, path: string, body?: unknown) =>
          fetch(base + path, {
            method,
            redirect: "manual",
            headers: {
              Cookie: cookie!,
              ...(method === "GET"
                ? {}
                : { Origin: base, "Content-Type": "application/json" }),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          });
        const json = async (
          method: string,
          path: string,
          body?: unknown,
          status = 200,
        ) => {
          const response = await request(method, path, body);
          if (response.status !== status)
            throw new Error(
              method +
                " " +
                path +
                " returned " +
                response.status +
                ": " +
                (await response.text()),
            );
          return response.json();
        };
        const accountsPath = "/api/opencode/accounts",
          loginPath = accountsPath + "/login";
        const accountState = async () =>
          OpenCodeAccountStateSchema.parse(await json("GET", accountsPath));
        const initial = await accountState();
        assert(
          initial.accounts.length === 0 && initial.activeAccountId === null,
          "credential store not empty",
        );
        if (scenario === "foreign-origin") {
          const rejected = await request("POST", loginPath, {
            label: "Foreign origin",
          });
          const error = z
            .object({ code: z.string(), message: z.string() })
            .parse(await rejected.json());
          assert(
            rejected.status === 409 &&
              error.code === "CURRENT_STATE_CONFLICT" &&
              error.message.includes("not the pinned Console origin"),
            "foreign origin not rejected at actual daemon boundary",
          );
          assert(
            (await accountState()).accounts.length === 0,
            "foreign origin created credential",
          );
          assert(
            fixture.observations.some((row) => row.kind === "device-code") &&
              !fixture.observations.some((row) => row.kind === "device-issued"),
            "foreign-origin device protocol evidence missing",
          );
          console.log(
            JSON.stringify({
              scenario,
              status: rejected.status,
              code: error.code,
              observations: fixture.observations,
            }),
          );
        } else {
          const beginLogin = async (label: string) => {
            const attempt = OpenCodeAccountLoginAttemptSchema.parse(
              await json("POST", loginPath, { label }, 201),
            );
            assert(
              attempt.status === "PENDING" &&
                new URL(attempt.authorizationUrl).origin ===
                  "https://opencode.ai",
              "invalid actual login attempt",
            );
            return attempt;
          };
          const poll = async (id: string) =>
            OpenCodeAccountLoginAttemptSchema.parse(
              await json("GET", loginPath + "/" + id),
            );
          const cancelled = await beginLogin("Cancelled account");
          assert(
            (await poll(cancelled.id)).status === "PENDING",
            "pending login observation absent",
          );
          assert(
            (await request("DELETE", loginPath + "/" + cancelled.id)).status ===
              204,
            "login cancellation failed",
          );
          assert(
            (await accountState()).accounts.length === 0 &&
              !fixture.observations.some((row) => row.kind === "device-issued"),
            "cancelled login created credential",
          );
          const complete = async (label: string) => {
            const attempt = await beginLogin(label);
            fixture.approveLatestDevice();
            const deadline = Date.now() + 60_000;
            while (Date.now() < deadline) {
              const state = await poll(attempt.id);
              if (state.status === "COMPLETED") {
                const account = (await accountState()).accounts.find(
                  (row) => row.label === label,
                );
                assert(
                  account && account.status.status === "READY",
                  "completed login did not yield ready saved account",
                );
                return account;
              }
              assert(
                state.status === "PENDING",
                "actual login failed: " + state.status,
              );
              await Bun.sleep(250);
            }
            throw new Error("actual login completion timed out");
          };
          const first = await complete("First account"),
            second = await complete("Second account");
          assert(first.id !== second.id, "login identities collapsed");
          const accountPath = (id: string) =>
            accountsPath + "/" + encodeURIComponent(id);
          const renamed = OpenCodeAccountStateSchema.parse(
            await json("PATCH", accountPath(first.id), {
              label: "Renamed first",
            }),
          );
          assert(
            renamed.accounts.some(
              (row) => row.id === first.id && row.label === "Renamed first",
            ),
            "actual rename lost identity",
          );
          const selected = OpenCodeAccountStateSchema.parse(
            await json("POST", accountPath(first.id) + "/activate", {
              expectedActiveAccountId: renamed.activeAccountId,
            }),
          );
          assert(
            selected.activeAccountId === first.id,
            "actual account activation failed",
          );
          const modelCatalog = OpenCodeModelRefSchema.array().parse(
            await json("GET", "/api/settings/models"),
          );
          assert(
            modelCatalog.some(
              (row) =>
                row.providerID === consoleModel.providerID &&
                row.id === consoleModel.id,
            ),
            "actual controlled model not observed",
          );
          const readiness = InstallationReadinessSchema.parse(
            await json("GET", "/api/settings/readiness"),
          );
          assert(
            readiness.ready,
            "controlled account installation not ready: " +
              JSON.stringify(readiness),
          );
          const item = WorkItemSchema.parse(
            await json(
              "POST",
              "/api/work-items",
              {
                projectId: project,
                schemaId: "change-v2",
                title: "Controlled account admission",
                concernIds: ["shell"],
              },
              201,
            ),
          );
          const path = "/api/work-items/" + item.id + "/runs";
          const run = RunSchema.parse(
            await json("POST", path, { mode: "INTERACTIVE" }, 201),
          );
          const deadline = Date.now() + 120_000;
          let waiting: Run | null = null;
          while (Date.now() < deadline) {
            const observed = RunSchema.array()
              .parse(await json("GET", path))
              .find((row) => row.id === run.id);
            assert(observed, "actual run disappeared");
            if (observed.status === "WAITING_FOR_INPUT") {
              waiting = observed;
              break;
            }
            if (
              ["FAILED", "BLOCKED", "CANCELLED", "COMPLETED"].includes(
                observed.status,
              )
            ) {
              // Include durable provider detail: the terminal Run projection
              // hides the originating admission/turn error because provider
              // stderr is captured, not inherited.
              const history = RunEventSchema.array().parse(
                await json("GET", "/api/runs/" + observed.id + "/events"),
              );
              throw new Error(
                "actual account Run terminated: " +
                  JSON.stringify(observed) +
                  " events=" +
                  JSON.stringify(history),
              );
            }
            await Bun.sleep(100);
          }
          assert(
            waiting?.providerSessionId &&
              productiveRequests.length === 3 &&
              nativeResults.length === 2,
            "actual productive native contribution sequence absent",
          );
          const history = RunEventSchema.array().parse(
            await json("GET", "/api/runs/" + run.id + "/events"),
          );
          assert(
            history.some(
              (row) =>
                row.event.tag === "HUMAN_INPUT_REQUESTED" &&
                row.event.question === question,
            ),
            "actual model response was not persisted",
          );
          const bound = daemon.coordinator.activeProviders.get(
            run.id,
          )?.trustedAccountId;
          assert(
            bound === first.id,
            "session not bound to selected actual identity",
          );
          const artifacts = ArtifactRefSchema.array().parse(
            await json("GET", "/api/work-items/" + item.id + "/artifacts"),
          );
          const authorityContent = [];
          for (const artifact of artifacts.filter(
            (row) =>
              row.role === "GOVERNANCE" || row.role === "PROJECT_MANIFEST",
          )) {
            const response = await request(
              "GET",
              "/api/artifacts/" + artifact.id + "/content",
            );
            assert(
              response.status === 200,
              "exact admitted authority unavailable",
            );
            const text = await response.text();
            assert(
              ![
                consoleInstructionMarker,
                consoleSkillMarker,
                consoleMcpInstructionMarker,
              ].some((marker) => text.includes(marker)),
              "provider context promoted to canonical authority",
            );
            authorityContent.push({ id: artifact.id, sha256: artifact.sha256 });
          }
          assert(
            authorityContent.length > 0,
            "no canonical authority observed",
          );
          const before = await accountState();
          assert(
            before.mutationBlockers.includes("ACTIVE_RUN"),
            "active account mutation blocker absent",
          );
          const rejected = [];
          for (const [method, path, body] of [
            [
              "POST",
              accountPath(second.id) + "/activate",
              { expectedActiveAccountId: first.id },
            ],
            [
              "DELETE",
              accountPath(first.id),
              { expectedActiveAccountId: first.id },
            ],
            ["PATCH", accountPath(first.id), { label: "Forbidden rename" }],
            ["POST", loginPath, { label: "Forbidden login" }],
          ] as const) {
            const response = await request(method, path, body);
            const failure = z
              .object({ code: z.string(), message: z.string() })
              .parse(await response.json());
            assert(
              response.status === 409 &&
                failure.code === "CURRENT_STATE_CONFLICT" &&
                failure.message.includes("ACTIVE_RUN"),
              "active account mutation was not rejected by exact owner: " +
                method +
                " " +
                path,
            );
            rejected.push(response.status);
          }
          const after = await accountState();
          assert(
            JSON.stringify(after) === JSON.stringify(before) &&
              daemon.coordinator.activeProviders.get(run.id)
                ?.trustedAccountId === bound,
            "rejected mutations changed account state or bound session",
          );
          const stopped = RunSchema.parse(
            await json("POST", "/api/runs/" + run.id + "/cancel", {}),
          );
          assert(
            stopped.status === "CANCELLED",
            "actual productive Run not cancelled",
          );
          const removed = OpenCodeAccountStateSchema.parse(
            await json("DELETE", accountPath(second.id), {
              expectedActiveAccountId: first.id,
            }),
          );
          assert(
            removed.activeAccountId === first.id &&
              removed.accounts.length === 1 &&
              removed.accounts[0]?.id === first.id,
            "actual removal affected active identity",
          );
          assert(
            fixture.observations.filter((row) => row.kind === "device-issued")
              .length >= 2,
            "actual device token exchange missing",
          );
          assert(
            fixture.observations.some((row) => row.kind === "console-config") &&
              fixture.observations.some((row) => row.kind === "catalog"),
            "controlled external protocol not exercised",
          );
          assert(
            !fixture.observations.some((row) =>
              row.kind.startsWith("unexpected:"),
            ),
            "unexpected external protocol requests: " +
              JSON.stringify(fixture.observations),
          );
          const providerObservations = z
            .array(z.record(z.string(), z.unknown()))
            .parse(
              readFileSync(join(scratch, "provider-observations.jsonl"), "utf8")
                .trim()
                .split("\n")
                .map((line) => JSON.parse(line)),
            );
          const promptObservation = providerObservations.filter(
            (row) => row.kind === "first-prompt-observation",
          );
          assert(
            promptObservation.length === 1 &&
              JSON.stringify(promptObservation[0]).includes(
                waiting.providerSessionId!,
              ),
            "fresh exact session observation missing",
          );
          assert(
            fixture.observations.filter(
              (row) =>
                row.kind === "native-tool:order-proof" &&
                row.detail === "controlled native proof",
            ).length === 1,
            "native MCP effect absent or duplicated",
          );
          const accountWorkspaces = readFileSync(
            join(harness, "account-control-workspaces"),
            "utf8",
          )
            .trim()
            .split("\n");
          assert(
            accountWorkspaces.length > 0 &&
              accountWorkspaces.every(
                (workspace) =>
                  workspace === join(state, "opencode", "account-control"),
              ),
            "account control escaped private workspace",
          );
          const accountWorkspacePaths = readdirSync(
            join(state, "opencode", "account-control"),
            { recursive: true },
          ).map(String);
          assert(
            !accountWorkspacePaths.some((path) => path.endsWith("AGENTS.md")),
            "control workspace contains repository instruction material",
          );
          assert(
            readFileSync(join(target, "AGENTS.md"), "utf8") ===
              "# " + sourceMarker + "\n",
            "account mutations altered canonical project instructions",
          );
          console.log(
            JSON.stringify({
              scenario,
              initial,
              first,
              second,
              renamed,
              selected,
              readiness,
              waiting,
              bound,
              before,
              after,
              rejected,
              stopped,
              removed,
              accountWorkspaces,
              accountWorkspacePaths,
              providerObservations,
              nativeResults,
              authorityContent,
              observations: fixture.observations,
              productiveRequestCount: productiveRequests.length,
            }),
          );
        }
      } finally {
        await daemon.stop();
      }
    }
  } finally {
    fixture.stop();
  }
  process.exit(0);
}
const model = { providerID: "simulation", id: "order-sim-model" };
const opAccount: typeof import("../src/shell/opencode-account.ts") = await import(
  installed("src/shell/opencode-account.ts")
);
let setupExit: number;
if (!matchedExecuting) {
// Seed only the isolated provider credential prerequisite through the real
// pinned integration API. This is controlled simulation, not live OAuth.
runtime.claimStateRootCustody(state);
const control = await opAccount.startOpenCodeAccountControl(state, env);
try {
  assert(
    (await op.listOpenCodeAccounts(control)).length === 0,
    "account store was not fresh",
  );
  await control.client.credential.create({
    integrationID: "opencode",
    label: "certification",
    value: {
      type: "oauth",
      methodID: "device",
      refresh: "order-test-refresh",
      access: "order-test-access",
      expires: Date.now() + 86_400_000,
      metadata: {
        orgName: "Order certification",
        server: simulationConsoleServer,
      },
    },
    activate: true,
  });
  assert(
    (await op.listOpenCodeAccounts(control)).some(
      (account) => account.active && account.status.status === "READY",
    ),
    "simulation credential not active",
  );
} finally {
  await opAccount.stopOpenCodeAccountControl(control);
}
await runtime.settleStateRootCustody(state);
config.writeOrderConfig(
  state,
  config.buildOrderConfig(repositoryRoots, [
    {
      projectId: certifiedProjectId,
      repositoryRoot: target,
      referenceRoots: [],
    },
  ]),
);
let setupOutput = "";
setupExit = await cli.runCli(
  ["setup", "--reconfigure"],
  env,
  (text) => {
    setupOutput += text;
  },
  (text) => {
    throw new Error(text);
  },
  async (prompt) => {
    if (/^Select model(?: for Project [^:]+)?(?: \[\d+\])?:/.test(prompt)) {
      const exact = setupOutput.split("\n").filter(line =>
        line.trim().endsWith(". " + model.providerID + "/" + model.id));
      assert(exact.length === 1, "fixture model missing or ambiguous in actual setup catalog: " + setupOutput);
      const index = /^\s*(\d+)\. /.exec(exact[0]!);
      assert(index !== null, "fixture model has no exact setup option");
      return index[1]!;
    }
    if (/^New first (target|STAGE reference) root/.test(prompt)) return "";
    if (/^Target repository root:/.test(prompt)) return "";
    if (/^STAGE reference roots for Project /.test(prompt)) return "";
    if (/^Replacement for /.test(prompt)) return "";
    if (/^Configure Project number:/.test(prompt)) return "1";
    if (/^Retain saved OpenCode credentials or login again/.test(prompt)) return "";
    if (/^Use Project .+ at .+\? \[yes\/no\]:/.test(prompt)) return "yes";
    if (/^Confirm repository-local Git identity\?/.test(prompt)) return "yes";
    // Historical preimages are evidence only: never adopt them into a new productive Project.
    if (/^Adopt (historical reference roots|saved instructions) for Project /.test(prompt)) return "no";
    throw new Error("Unexpected setup question: " + prompt);
  },
);
assert(
  setupExit === 0 && setupOutput.includes("Order configuration complete"),
  "real setup reconfiguration failed",
);
if (acrossRoots) {
  assert(setupOutput.includes(". " + secondProject + " (" + secondTarget + ")"),
    "second capacity Project was not listed as READY during setup");
  setProjectDefaultModel(state, model, ProjectIdSchema.parse(secondProject), secondTarget);
}
} else {
  assert(restoredSeed !== null, "matched seed absent");
  setupExit = restoredSeed.setupExit;
}
const configured = config.readOrderConfig(state);
assert(canonicalJson(configured.repositoryRoots) === canonicalJson(repositoryRoots),
  "fixture setup retained foreign repository roots");
const retainedModelRow = projectModelRow(state);
assert(canonicalJson(retainedModelRow.defaultModel) === canonicalJson(model),
  "fixture setup retained a foreign Project model: " + JSON.stringify(retainedModelRow.defaultModel));
if (acrossRoots) {
  const secondRow = readAgentInstructionsState(state).configuration.projectSettings.find(
    row => row.projectId === secondProject && row.repositoryRoot === secondTarget,
  );
  assert(secondRow !== undefined && canonicalJson(secondRow.defaultModel) === canonicalJson(model),
    "capacity comparison lost the second Project model");
}
let daemon = await server.startOrderDaemon(env);
const base = "http://" + bind;
let cookie = "";
const children = new Set<ReturnType<typeof Bun.spawn>>();
const observations: unknown[] = [];
const request = async (
  method: string,
  path: string,
  body?: unknown,
  extra: Record<string, string> = {},
  signal?: AbortSignal,
) => {
  return fetch(base + path, {
    method,
    redirect: "manual",
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(method === "GET"
        ? {}
        : { Origin: base, "Content-Type": "application/json" }),
      ...extra,
    },
    signal,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
};
const json = async (
  method: string,
  path: string,
  body?: unknown,
  expected = 200,
  signal?: AbortSignal,
): Promise<unknown> => {
  const result = await request(method, path, body, {}, signal);
  if (result.status !== expected)
    throw new Error(
      method +
        " " +
        path +
        " returned " +
        result.status +
        ": " +
        (await result.text()),
    );
  return result.json();
};
const workPath = (id: string) => "/api/work-items/" + id;
const events = async (run: Run, signal?: AbortSignal): Promise<readonly RunEvent[]> =>
  RunEventSchema.array().parse(
    await json("GET", "/api/runs/" + run.id + "/events", undefined, 200, signal),
  );
const runs = async (work: WorkItem): Promise<readonly Run[]> =>
  RunSchema.array().parse(await json("GET", workPath(work.id) + "/runs"));
const wait = async <T>(
  label: string,
  check: () => Promise<T | null>,
  budget = 120_000,
): Promise<T> => {
  const deadline = Date.now() + budget;
  while (Date.now() < deadline) {
    const value = await check();
    if (value !== null) return value;
    await Bun.sleep(100);
  }
  throw new Error("Timed out: " + label);
};
const currentRun = async (work: WorkItem, run: Run) =>
  (await runs(work)).find((value) => value.id === run.id)!;
const waitRun = async (
  work: WorkItem,
  run: Run,
  status: Run["status"],
  budget = 120_000,
) =>
  wait(
    status + " for " + run.id,
    async () => {
      const value = await currentRun(work, run);
      if (value.status === status) return value;
      if (
        ["FAILED", "BLOCKED", "CANCELLED", "COMPLETED"].includes(value.status)
      )
        throw new Error(
          "Unexpected terminal Run " +
            JSON.stringify((await runs(work)).map(({ stage, attempt, status, startedAt, endedAt }) =>
              ({ stage, attempt, status, startedAt, endedAt }))) + " " +
            JSON.stringify(value) +
            " events " +
            JSON.stringify(await events(run)),
        );
      return null;
    },
    budget,
  );
const waitForStageRunDrain = (run: Run) =>
  wait("stage Run drained for " + run.id, async () =>
    !daemon.coordinator.stageTurnTasks.has(run.id) &&
    !daemon.coordinator.activeProviders.has(run.id) &&
    !daemon.coordinator.activeProviderDrains.has(run.id) ? true : null);
const waitEvent = async (
  work: WorkItem,
  run: Run,
  tag: RunEvent["event"]["tag"],
) =>
  wait(tag + " for " + run.id, async () => {
    const value = (await events(run)).find((event) => event.event.tag === tag);
    if (value) return value;
    const latest = await currentRun(work, run);
    if (["FAILED", "BLOCKED", "CANCELLED", "COMPLETED"].includes(latest.status))
      throw new Error(
        "Run ended before " + tag + ": " + JSON.stringify(await events(run)),
      );
    return null;
  });
const launch = (value: unknown) => {
  const scenario = driveScenarioSchema.parse(value);
  const name = "case-" + crypto.randomUUID(),
    dir = join(harness, name);
  mkdirSync(dir);
  const ui = reserve(),
    backend = reserve();
  const endpoints = {
    ui: "ws://127.0.0.1:" + ui.port,
    backend: "ws://127.0.0.1:" + backend.port,
  };
  writeFileSync(join(dir, "certification.json"), JSON.stringify({ endpoints }));
  ui.stop(true);
  backend.stop(true);
  writeFileSync(
    join(dir, "scenario.json"),
    JSON.stringify({ ...scenario, autoSettle: scenario.fault === undefined }),
  );
  writeFileSync(join(harness, "active-case"), name + "\n");
  const child = Bun.spawn(
    ["bun", resolve("tests/opencode-drive-controller.ts")],
    {
      env: {
        ...process.env,
        PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT: driveRoot,
        ORDER_SD20_BACKEND_ENDPOINT: endpoints.backend,
        ORDER_DRIVE_SCENARIO_ROOT: dir,
        ORDER_DRIVE_QUEUED: "0",
      },
      stdout: "ignore",
      stderr: "inherit",
    },
  );
  children.add(child);
  return { dir, child, scenario };
};

// V3 finishes before the reviewer provider starts. Cite only the gate
// evidence actually offered to this Run, and require it in the prompt.
const reviewerTurnWithGateEvidence = async (run: Run, scenario: z.infer<typeof driveScenarioSchema>) => {
  const history = await events(run);
  const validation = history.find(row => row.runId === run.id &&
    row.event.tag === "VALIDATION_PASSED" && row.event.stage === "V3");
  assert(validation?.event.tag === "VALIDATION_PASSED" && scenario.task !== null,
    "reviewer has no V3 validation for the signed task");
  const evidence = validation.event.evidence;
  assert(evidence.length > 0 && evidence.length === scenario.task.gateIds.length &&
    scenario.task.gateIds.every((gateId, index) => history.some(row =>
      row.runId === run.id && row.sequence < validation.sequence &&
      row.event.tag === "GATE_PASSED" && row.event.gateId === gateId &&
      canonicalJson(row.event.evidence) === canonicalJson([evidence[index]]))),
    "reviewer V3 evidence does not match the signed gates");
  return driveScenarioSchema.parse({
    ...scenario,
    requiredContext: [...scenario.requiredContext, ...evidence.map(ref => ref.sha256)],
    finalEvents: scenario.finalEvents.map(event =>
      event.tag === "REVIEW_PASSED" ? { ...event, evidence } : event),
  });
};

const launchRegistered = (value: unknown) => {
  const scenario = driveScenarioSchema.parse(value);
  const name = "case-" + crypto.randomUUID(),
    dir = join(harness, name);
  mkdirSync(dir);
  const ui = reserve(),
    backend = reserve();
  const endpoints = {
    ui: "ws://127.0.0.1:" + ui.port,
    backend: "ws://127.0.0.1:" + backend.port,
  };
  writeFileSync(join(dir, "certification.json"), JSON.stringify({ endpoints }));
  ui.stop(true);
  backend.stop(true);
  let child: ReturnType<typeof Bun.spawn> | null = null;
  const register = async (run: Run, approvalId: string | null = null, hold = false) => {
    assert(child === null && scenario.role === run.role &&
      (scenario.task?.id ?? null) === run.executionTaskId &&
      (scenario.task?.approvalId ?? null) === approvalId,
      "registered scenario does not own the persisted Run");
    const expectedRoot = join(runtime.statePaths(state).workspaces, run.id);
    // register() is called only after begin() has parsed the POST response as a
    // Run. Keep that fact explicit in the claim-boundary diagnostic.
    const postReturnedRun = true;
    let claimDiagnosticThrown = false;
    const claimWaitFailure = async (boundary: string, cause?: unknown): Promise<never> => {
      claimDiagnosticThrown = true;
      let persistedRun: Run | undefined;
      let diagnosticEvents: readonly RunEvent[] | undefined;
      let diagnosticReadbackError: unknown;
      try {
        const signal = AbortSignal.timeout(2_000);
        persistedRun = RunSchema.array().parse(
          await json("GET", workPath(run.workItemId) + "/runs", undefined, 200, signal),
        ).find(value => value.id === run.id);
        diagnosticEvents = await events(run, signal);
      } catch (error) {
        diagnosticReadbackError = error instanceof Error ?
          { name: error.name, message: error.message } : String(error);
      }
      const claimsDir = join(driveRegistry, "claims");
      const claimFiles = existsSync(claimsDir) ? readdirSync(claimsDir)
        .filter(name => /^claim-\d+\.json$/.test(name)) : [];
      const claims = claimFiles.map(name => {
        try {
          return { name, claim: driveClaimSchema.parse(JSON.parse(readFileSync(join(claimsDir, name), "utf8"))) };
        } catch (error) {
          return { name, error: error instanceof Error ? error.message : String(error) };
        }
      });
      const coordinator = daemon.coordinator;
      const daemonCustody = {
        activeProviders: [...coordinator.activeProviders.keys()],
        activeProviderDrains: [...coordinator.activeProviderDrains.keys()],
        stageTurnTasks: [...coordinator.stageTurnTasks.keys()],
        executionDrives: [...coordinator.executionDrives.keys()],
        executionGateAborts: [...coordinator.executionGateAborts.keys()],
        activeAccountControls: coordinator.activeAccountControls.size,
        operatorMutations: [...coordinator.operatorMutations],
        repositoryPathMutations: [...coordinator.repositoryPathMutations.entries()].map(([root, paths]) =>
          [root, [...paths]]),
        repositorySourceEffects: [...coordinator.repositorySourceEffects],
        repositorySourceAttention: [...coordinator.repositorySourceAttention],
        pendingAccountControlOperations: coordinator.pendingAccountControlOperations,
      };
      const scheduler = {
        tickActive: coordinator.tickActive,
        schedulerStopped: coordinator.schedulerStopped,
        schedulerTimerArmed: coordinator.schedulerTimer !== null,
        infrastructureFault: coordinator.infrastructureFault === null ? null : {
          name: coordinator.infrastructureFault.name,
          message: coordinator.infrastructureFault.message,
        },
      };
      throw new Error(boundary + ": " + JSON.stringify({
        postReturnedRun,
        runIdentity: {
          id: run.id, workItemId: run.workItemId, executionTaskId: run.executionTaskId,
          stage: run.stage, role: run.role,
        },
        persistedRun: persistedRun ?? null,
        persistedStatus: persistedRun?.status ?? null,
        cause: cause instanceof Error ? { name: cause.name, message: cause.message } :
          cause == null ? null : String(cause),
        events: diagnosticEvents ?? null, diagnosticReadbackError,
        claims, daemonCustody, scheduler,
      }), { cause });
    };
    const claim = await (async () => {
      try {
        return await wait("exact Drive claim for " + run.id, async () => {
          const claimsDir = join(driveRegistry, "claims");
          const candidates = existsSync(claimsDir) ? readdirSync(claimsDir)
            .filter(name => /^claim-\d+\.json$/.test(name))
            .filter(name => !existsSync(join(claimsDir, name.replace(/\.json$/, ".claimed.json"))))
            .map(name => driveClaimSchema.parse(JSON.parse(readFileSync(join(claimsDir, name), "utf8"))))
            .filter(value => value.cwd === expectedRoot || (run.role === "STAGE" &&
              value.cwd.startsWith(expectedRoot + "-stage-") && value.cwd.endsWith("/checkout"))) : [];
          assert(candidates.length <= 1, "ambiguous Drive claims for " + run.id);
          if (candidates.length === 1) return candidates[0]!;
          let current: Run | undefined;
          try {
            const signal = AbortSignal.timeout(2_000);
            current = RunSchema.array().parse(
              await json("GET", workPath(run.workItemId) + "/runs", undefined, 200, signal),
            ).find(value => value.id === run.id);
          } catch (cause) {
            await claimWaitFailure("exact Drive claim status readback failed", cause);
          }
          if (current === undefined || !["PENDING", "RUNNING"].includes(current.status))
            await claimWaitFailure("Run ceased before its exact Drive claim");
          return null;
        }, 150_000);
      } catch (cause) {
        if (claimDiagnosticThrown || !(cause instanceof Error) ||
          cause.message !== "Timed out: exact Drive claim for " + run.id)
          throw cause;
        return await claimWaitFailure("exact Drive claim wait expired", cause);
      }
    })();
    assert(claim.registryRoot === driveRegistry && claim.claimPath ===
      join(driveRegistry, "claims", "claim-" + claim.processId + ".json"),
      "foreign Drive claim");
    const lineage = driveLineageFromRun(run, approvalId, claim.cwd);
    const registration = driveRegistrationSchema.parse({
      version: 1, scenarioRoot: dir, expectedModel: scenario.expectedModel, lineage, claim,
    });
    const turn = run.role === "REVIEWER" && scenario.finalEvents.some(event => event.tag === "REVIEW_PASSED")
      ? await reviewerTurnWithGateEvidence(run, scenario)
      : scenario;
    writeFileSync(join(dir, "scenario.json"),
      JSON.stringify({ ...turn, expectedLineage: lineage, autoSettle: scenario.fault === undefined }), { flag: "wx" });
    child = Bun.spawn(["bun", resolve("tests/opencode-drive-controller.ts")], {
      env: { ...process.env, PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT: driveRoot,
        ORDER_SD20_BACKEND_ENDPOINT: endpoints.backend, ORDER_DRIVE_SCENARIO_ROOT: dir,
        ORDER_DRIVE_REGISTERED: "1", ORDER_DRIVE_QUEUED: "0" },
      stdout: "ignore", stderr: "inherit",
    });
    children.add(child);
    const registrationPath = claim.claimPath.replace(/\.json$/, ".registration.json");
    const temp = registrationPath + ".tmp";
    writeFileSync(temp, JSON.stringify(registration), { flag: "wx" });
    renameSync(temp, registrationPath);
    // Observe the actual claim acknowledgement, controller attachment, and
    // Run state rather than hiding an earlier failure behind a request timeout.
    const observerAbort = new AbortController();
    let observedRetry: string | null = null;
    let observer: Promise<void> | undefined;
    const handshakeFailure = async (boundary: string, cause?: unknown): Promise<never> => {
      const current = RunSchema.array().parse(await json("GET", workPath(run.workItemId) + "/runs"))
        .find(value => value.id === run.id);
      const tracePath = join(dir, "requests.jsonl");
      const trace = existsSync(tracePath) ? readFileSync(tracePath, "utf8").trim().split("\n")
        .filter(Boolean).map(line => JSON.parse(line) as unknown) : [];
      const active = daemon.coordinator.activeProviders.get(run.id);
      const stderr = active?.server.diagnosticStderr.snapshot();
      throw new Error(boundary + ": " + JSON.stringify({
        run: current, events: await events(run), controllerExit: child?.exitCode,
        registered: existsSync(join(dir, "registration.json")),
        providerStarted: existsSync(join(dir, "provider-started")),
        attached: existsSync(join(dir, "drive-compatible")), trace, observedRetry,
        admittedModel: active?.server.model, expectedModel: scenario.expectedModel,
        providerStderr: stderr == null ? null : new TextDecoder().decode(stderr),
      }), { cause });
    };
    const requireLiveHandshake = async () => {
      const current = RunSchema.array().parse(await json("GET", workPath(run.workItemId) + "/runs"))
        .find(value => value.id === run.id);
      if (child?.exitCode !== null || current === undefined || !["PENDING", "RUNNING"].includes(current.status))
        await handshakeFailure("registered provider stopped before first request");
      const active = daemon.coordinator.activeProviders.get(run.id);
      if (active !== undefined && canonicalJson(active.server.model) !== canonicalJson(scenario.expectedModel))
        await handshakeFailure("foreign admitted fixture model");
      if (active !== undefined && observer === undefined) {
        // Independently observe the pinned provider's actual retry error. The
        // ordinary product activity intentionally exposes only a safe summary.
        observer = (async () => {
          for await (const event of active.server.client.event.subscribe({ signal: observerAbort.signal })) {
            if (event.type === "session.retry.scheduled" && event.data.sessionID === active.sessionId) {
              observedRetry = active.server.diagnosticStderr.redact(JSON.stringify(event.data.error));
              return;
            }
          }
        })().catch(error => {
          if (!observerAbort.signal.aborted)
            observedRetry = "retry observation failed: " + active.server.diagnosticStderr.redact(String(error));
        });
      }
      const tracePath = join(dir, "requests.jsonl");
      if (existsSync(tracePath) && readFileSync(tracePath, "utf8").split("\n").some(line =>
        line.includes('"kind":"unexpected"')))
        await handshakeFailure("controller rejected the first request");
      if (observedRetry !== null) await handshakeFailure("provider retried before held request");
    };
    const awaitBoundary = async (label: string, marker: string) => {
      try {
        await wait(label + " for " + run.id, async () => {
          await requireLiveHandshake();
          return existsSync(join(dir, marker)) ? true : null;
        }, 60_000);
      } catch (cause) {
        await handshakeFailure(label, cause);
      }
    };
    try {
      await awaitBoundary("registered provider claim acknowledgement", "provider-started");
      await awaitBoundary("registered controller attachment", "drive-compatible");
      await awaitBoundary("first productive request was not held", "request-held.json");
    } finally {
      observerAbort.abort();
      await observer;
    }
    const active = daemon.coordinator.activeProviders.get(run.id);
    assert(active !== undefined && active.server.workspace === claim.cwd,
      "active provider workspace differs from observed claim");
    const observed = await active.server.client.session.get({ sessionID: active.sessionId });
    // The admitted model is proven against the exact retained session binding
    // and its permission profile, not a legacy session-model reader.
    const admittedBinding = active.server.binding;
    assert(
      admittedBinding !== null && admittedBinding.sessionId === observed.id &&
        observed.id === active.sessionId,
      "no exact admitted session binding for model readback",
    );
    const admitted = op.requireSessionBinding(
      observed, active.server.model, admittedBinding.permissions,
    );
    const persisted = RunSchema.array().parse(await json("GET", workPath(run.workItemId) + "/runs"))
      .find(value => value.id === run.id);
    assert(persisted?.providerSessionId === observed.id && observed.id === active.sessionId &&
      canonicalJson(admitted) === canonicalJson(scenario.expectedModel),
      "provider session/model readback differs from the exact persisted Run");
    const readback = driveSessionReadbackSchema.parse({
      version: 1, sessionId: observed.id, workspacePath: active.server.workspace, lineage,
    });
    writeFileSync(join(dir, "session-readback.json"), JSON.stringify(readback), { flag: "wx" });
    if (!hold) release();
    return { registration, readback, admitted };
  };
  const release = () => writeFileSync(join(dir, "release-first-request"), "release\n", { flag: "wx" });
  return {
    dir,
    get child() {
      if (child === null) throw new Error("Drive controller was not registered");
      return child;
    },
    scenario, register, release,
  };
};
const settle = async (caseRun: ReturnType<typeof launch>) => {
  const trace = join(caseRun.dir, "requests.jsonl");
  let inspected = 0;
  const exit = await wait("Drive exact settlement for " + caseRun.scenario.role, async () => {
    const size = lstatSync(trace, { throwIfNoEntry: false })?.size ?? 0;
    if (size > inspected) {
      const data = readFileSync(trace, "utf8");
      // Inspect only complete records. A rejected exchange can never satisfy
      // the exact trace check below, even if the provider retries it.
      for (const line of data.split("\n").slice(0, -1)) {
        const entry = JSON.parse(line);
        if (entry.kind === "unexpected") {
          throw new Error("Drive rejected " + caseRun.scenario.role + " request " + entry.index + ": " + entry.message);
        }
      }
      if (data.endsWith("\n")) inspected = size;
    }
    return caseRun.child.exitCode ?? (caseRun.child.signalCode == null ? null : 1);
  });
  children.delete(caseRun.child);
  assert(
    exit === 0 &&
      readFileSync(join(caseRun.dir, "settled"), "utf8") === "settled\n",
    "Drive scenario did not settle",
  );
  const entries = readFileSync(join(caseRun.dir, "requests.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert(
    !entries.some((entry) => entry.kind === "unexpected"),
    "unexpected provider exchange",
  );
  const count =
    caseRun.scenario.steps.length +
    1 +
    caseRun.scenario.continuations.reduce(
      (n, turn) => n + turn.steps.length + 1,
      0,
    );
  assert(
    entries.filter((entry) => entry.kind === "normal").length === count,
    "missing productive exchange",
  );
  return entries;
};
const create = async (title: string, concernIds: readonly string[] = ["shell"], projectId = project) =>
  WorkItemSchema.parse(
    await json(
      "POST",
      "/api/work-items",
      {
        projectId,
        schemaId: "change-v2",
        title,
        concernIds,
      },
      201,
    ),
  );
const begin = async (
  work: WorkItem,
  start: Readonly<Record<string, unknown>> = { mode: "INTERACTIVE" },
) =>
  RunSchema.parse(await json("POST", workPath(work.id) + "/runs", start, 201));
const input = async (run: Run, text: string, requestEventId: string | null) =>
  RunEventSchema.parse(
    await json("POST", "/api/runs/" + run.id + "/input", {
      text,
      requestEventId,
    }),
  );
const stageMarkdown = (stage: StageCompletion["stage"], keys?: readonly MatchedTaskKey[]): string => {
  const template = sources.stageTemplateForSchema("change-v2", stage);
  if (template === null) throw new Error("stage template missing");
  let text = template.replace(
    /^## (.+)$/gm,
    "## $1\n\n" + (keys === undefined ? "Certified fixture proposition for " + stage + "." :
      "Each of " + keys.map(taskPath).join(", ") + " independently exports 2 from the committed baseline; no shared mutation or candidate-byte transfer. The common and exact task-local gates prove each isolated result."),
  );
  if (stage === "R2")
    text = text
      .replace(
        "|  |  |  |",
        "| Exact export value | REFERENCE | GW-FR-CERTIFICATION |",
      )
      .replace(" -->", ", GW-FR-CERTIFICATION -->");
  if (stage === "PLAN")
    text =
      text.replace(" -->", ", GW-FR-CERTIFICATION -->") +
      "\n\n```order-tasks\n" +
      JSON.stringify({
        version: 1,
        tasks: keys === undefined ? [
          {
            id: "T1",
            objective: "Change exact export value to 2",
            dependsOn: [],
            scope: ["src/value.ts"],
            exclusions: [],
            acceptanceRefs: ["GW-FR-CERTIFICATION"],
            changeSurface: ["src/value.ts"],
            gateIds: ["test"],
            authorityRefs: ["GW-FR-CERTIFICATION"],
            concernIds: ["shell"],
          },
        ] : keys.map((key, index) => ({
          id: "T" + (index + 1), objective: "Change exact export of " + taskPath(key) + " to 2",
          dependsOn: [], scope: [taskPath(key)], exclusions: [], acceptanceRefs: [taskRef(key)],
          changeSurface: [taskPath(key)], gateIds: ["test", "test-" + key],
          authorityRefs: [taskRef(key)], concernIds: ["shell", key],
        })),
      }) +
      "\n```";
  if (keys !== undefined && stage === "PLAN") text = text.replace("|  |  |  |  |  |  |", keys.map((key, index) =>
    "| T" + (index + 1) + " | yes | " + taskRef(key) + " / shell, " + key + " | none | " + taskPath(key) + " only | test and test-" + key + " independent |").join("\n"));
  if (keys !== undefined && stage === "R3") text = text.replace("|  |  |  |", "| T1 / T2 | none | separate source and exact task gates |").replace("|  |  |  |", "| none | none | no transfer |");
  return text.trimEnd() + "\n";
};
const patchFor = (path: string, text: string) =>
  "diff --git a/" +
  path +
  " b/" +
  path +
  "\nnew file mode 100644\n--- /dev/null\n+++ b/" +
  path +
  "\n@@ -0,0 +1," +
  text.slice(0, -1).split("\n").length +
  " @@\n" +
  text
    .slice(0, -1)
    .split("\n")
    .map((line) => "+" + line)
    .join("\n") +
  "\n";
const authorStages = async (initial: WorkItem, keys?: readonly MatchedTaskKey[]) => {
  let work = initial;
  let nextOwner: Run | null = null;
  const stageResults: Readonly<{
    stage: string;
    next: string;
    proposing: Run;
    completed: Run;
    adopted: z.infer<typeof ArtifactRefSchema>;
    proposalTrace: unknown;
    completionTrace: unknown;
    history: readonly RunEvent[];
  }>[] = [];
  for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"] as const) {
    const path = sources.workItemDocumentPath(
      "docs/order/work-items",
      work.id,
      stage,
    );
    const markdown = stageMarkdown(stage, keys);
    const completion = StageCompletionSchema.parse({
      stage,
      outcome:
        stage === "R1"
          ? "CONFIRMED"
          : stage === "R3"
            ? "READY_FOR_SIGNOFF"
            : "ACCEPTED",
    });
    const proposal = [
      {
        tag: "AGENT_MESSAGE_FINAL",
        text: "Review the exact proposed " + stage + " artifact",
        evidence: [],
      },
      {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: path,
        baseSha256: null,
        role: stage,
        authorityLayer: null,
        unifiedDiff: patchFor(path, markdown),
        rationale: "Exact stage fixture",
        supersedesProposalEventId: null,
      },
      { tag: "STAGE_OUTCOME_PROPOSED", completion },
    ];
    const requiredContext = [
      "Order authority (read-only):",
      "GW-DOC-LIFECYCLE-CONTEXT-V2",
      sourceMarker,
      productMarker,
    ];
    const firstTurn = {
      prompt: "Order lifecycle stage: " + stage,
      requiredContext,
      forbiddenContext: [dependencyMarker],
      steps:
        stage === "R1"
          ? [
              {
                tool: "read",
                input: { path: "AGENTS.md" },
                required: [sourceMarker],
                forbidden: [],
              },
              {
                tool: "read",
                input: { path: ignored },
                required: ["File not found"],
                forbidden: [dependencyMarker],
              },
            ]
          : [],
      finalEvents:
        stage === "R1" && keys === undefined
          ? [
              {
                tag: "HUMAN_INPUT_REQUESTED",
                category: "INFORMATION",
                question: "Confirm the intended export.",
              },
            ]
          : proposal,
      continuations:
        stage === "R1" && keys === undefined
          ? [
              {
                prompt: '"tag":"HUMAN_INPUT_RECEIVED","text":"Confirm export value 2."',
                requiredContext,
                forbiddenContext: [dependencyMarker],
                steps: [],
                finalEvents: proposal,
              },
            ]
          : [],
    };
    const proposalCase = keys === undefined ? launch(firstTurn) : launchRegistered(firstTurn);
    const proposing: Run = nextOwner ?? await begin(work);
    nextOwner = null;
    if ("register" in proposalCase) await proposalCase.register(proposing);
    assert(proposing.stage === stage, "wrong owning stage");
    let initialSession: string | null = null;
    if (stage === "R1" && keys === undefined) {
      const waiting = await waitRun(work, proposing, "WAITING_FOR_INPUT");
      initialSession = waiting.providerSessionId;
      const question = await waitEvent(
        work,
        proposing,
        "HUMAN_INPUT_REQUESTED",
      );
      assert(
        initialSession !== null,
        "Research did not bind a provider session",
      );
      const received = await input(
        proposing,
        "Confirm export value 2.",
        question.id,
      );
      assert(
        received.event.tag === "HUMAN_INPUT_RECEIVED",
        "human input was not persisted",
      );
    }
    const proposed = await waitEvent(
      work,
      proposing,
      "ARTIFACT_PROPOSAL_CREATED",
    );
    const proposalTrace = await settle(proposalCase);
    // An unregistered proposal Drive selects its provider through active-case.
    // Remove only that settled selection before ACCEPT admits the linked
    // conformance Run; otherwise the wrapper reuses the retired selector
    // instead of publishing the new Run's registered process/cwd claim.
    if (!("register" in proposalCase)) {
      const selection = join(harness, "active-case");
      assert(readFileSync(selection, "utf8") === proposalCase.dir.slice(harness.length + 1) + "\n",
        "settled proposal does not own the legacy provider selector");
      rmSync(selection);
    }
    const current = await currentRun(work, proposing);
    assert(
      current.providerSessionId !== null &&
        (initialSession === null ||
          initialSession === current.providerSessionId),
      "same-context continuation did not retain exact session",
    );
    assert(
      !existsSync(join(work.repositoryRoot, path)),
      "proposal mutated canonical document before adoption",
    );
    const baseResult = await request(
      "GET",
      "/api/run-events/" + proposed.id + "/proposal-target",
    );
    assert(
      baseResult.status === 200 && (await baseResult.text()) === "",
      "absent proposal target did not prove absence",
    );
    const outcome = await waitEvent(work, proposing, "STAGE_OUTCOME_PROPOSED");
    assert(outcome.event.tag === "STAGE_OUTCOME_PROPOSED",
      "proposal run has no current outcome");
    // Register the exact successor Drive after ACCEPT custody has been
    // proven, so a fast provider cannot complete before the Cancel-refusal assertion.
    const completionScenario = {
      prompt: "Order lifecycle stage: " + stage,
      requiredContext,
      forbiddenContext: [dependencyMarker],
      steps: [],
      completion: { completion, path, sha256: hash(markdown) },
      finalEvents: [{ tag: "AGENT_MESSAGE_FINAL", text: "Exact adopted output " + path + " at " + hash(markdown) + " resolves the selected stage and prior feedback. " +
        (stage === "R1" && keys === undefined ? "Confirm export value 2. " : "") +
        "Each declared task is independent on the committed baseline.", evidence: [] }],
    };
    const completeCase = launchRegistered(completionScenario);
    const decision = RunEventSchema.parse(
      await json("POST", workPath(work.id) + "/stage-decision", {
        expectedStage: stage,
        expectedRunId: proposing.id,
        expectedRunEventSequence: Math.max(...(await events(proposing)).map((event) => event.sequence)),
        decision: {
          tag: "ACCEPT",
          outcomeEventId: outcome.id,
          target: { tag: "PROPOSAL", proposalEventId: proposed.id },
        },
      }),
    );
    assert(decision.event.tag === "STAGE_DECISION_RECORDED" &&
      decision.event.decision.tag === "ACCEPT" &&
      decision.event.owningStage === stage,
      "stage ACCEPT decision was not recorded");
    const successor = await wait("accepted conformance successor " + stage, async () => {
      for (const candidate of await runs(work)) {
        if (candidate.stage !== stage || candidate.role !== "STAGE") continue;
        const start = (await events(candidate)).find((event) =>
          event.event.tag === "STAGE_STARTED" && "acceptedDecisionEventId" in event.event &&
          event.event.acceptedDecisionEventId === decision.id);
        if (start !== undefined) return candidate;
      }
      return null;
    });
    // All five stages exercise the real HTTP/daemon admission and persistence
    // path. The ACCEPT receipt precedes its asynchronous continuation's
    // operator-mutation release; the custody guard is tested after that
    // transaction, never confused with a lawful concurrent-mutation refusal.
    await wait("accepted decision operation drained " + stage, async () =>
      daemon.coordinator.operatorMutations.has(work.id) ? null : true, 30_000);
    const beforeRefusalWork = WorkItemSchema.parse(await json("GET", workPath(work.id)));
    const beforeRefusalRunIds = (await runs(work)).map((run) => run.id);
    const beforeRefusalOperatorEvents = await events(proposing);
    const beforeRefusalConformanceEvents = await events(successor);
    assert((await currentRun(work, successor)).status === "RUNNING",
      "accepted conformance was not active for actual HTTP custody proof");
    const refusedCancel = await request("POST", "/api/runs/" + successor.id + "/cancel", {});
    const cancelError = z.object({ code: z.string(), message: z.string() }).parse(await refusedCancel.json());
    assert(refusedCancel.status === 409 && cancelError.code === "CURRENT_STATE_CONFLICT" &&
      cancelError.message === "STAGE Run cancellation is not admitted by current lifecycle custody",
      "unfinished ACCEPT did not refuse Cancel through production HTTP: " +
        JSON.stringify({status: refusedCancel.status, ...cancelError}));
    const refusedInput = await request("POST", "/api/runs/" + successor.id + "/input", {
      text: "Unauthorized input during accepted conformance.", requestEventId: null,
    });
    const inputError = z.object({ code: z.string(), message: z.string() }).parse(await refusedInput.json());
    assert(refusedInput.status === 409 && inputError.code === "CURRENT_STATE_CONFLICT" &&
      inputError.message === "accepted stage conformance owns this interaction",
      "unfinished ACCEPT did not refuse unrelated human input through production HTTP");
    const refusedIndependent = await request("POST", workPath(work.id) + "/runs", {
      mode: "INTERACTIVE", expectedTerminalRunId: successor.id,
    });
    const startError = z.object({ code: z.string(), message: z.string() }).parse(await refusedIndependent.json());
    assert(refusedIndependent.status === 409 && startError.code === "CURRENT_STATE_CONFLICT" &&
      startError.message === "unfinished accepted conformance permits only the exact terminal linked recovery",
      "unfinished ACCEPT did not refuse independent Start through production HTTP");
    // The real provider may append activity/diagnostic events during HTTP
    // refusals. These are external-turn observations, not effects of Cancel,
    // Input or Start. Preserve the exact prior history and refuse every new
    // lifecycle/operator event; never freeze legitimate provider telemetry.
    const afterRefusalConformanceEvents = await events(successor);
    const providerStartupEvents = afterRefusalConformanceEvents.slice(beforeRefusalConformanceEvents.length);
    assert(canonicalJson(afterRefusalConformanceEvents.slice(0, beforeRefusalConformanceEvents.length)) ===
      canonicalJson(beforeRefusalConformanceEvents) &&
      providerStartupEvents.every(event =>
        event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" ||
        event.event.tag === "AGENT_ACTIVITY_RECORDED"),
      "refused commands modified conformance history or introduced non-provider events: " +
        JSON.stringify(providerStartupEvents.map(event => event.event.tag)));
    assert(canonicalJson(await json("GET", workPath(work.id))) === canonicalJson(beforeRefusalWork) &&
      canonicalJson((await runs(work)).map((run) => run.id)) === canonicalJson(beforeRefusalRunIds) &&
      canonicalJson(await events(proposing)) === canonicalJson(beforeRefusalOperatorEvents) &&
      (await currentRun(work, successor)).status === "RUNNING",
      "refused commands changed the accepted WorkItem, Run identity or operator history");
    await completeCase.register(successor);
    const completed = await waitRun(work, successor, "COMPLETED");
    const completionTrace = await settle(completeCase);
    await waitForStageRunDrain(successor);
    const history = await events(successor);
    const adopted = await wait("published exact artifact " + stage, async () => {
      const artifacts = ArtifactRefSchema.array().parse(await json("GET", workPath(work.id) + "/artifacts"));
      return artifacts.find((row) => row.role === stage && row.repositoryPath === path &&
        row.sha256 === hash(markdown)) ?? null;
    });
    assert(readFileSync(join(work.repositoryRoot, path), "utf8") === markdown,
      "accepted publication did not write exact governed bytes");
    const disposition = await waitEvent(
      work,
      proposing,
      "ARTIFACT_PROPOSAL_DISPOSITIONED",
    );
    assert(
      disposition.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        disposition.event.disposition === "ADOPTED" &&
        disposition.event.adoptedArtifactRefId === adopted.id,
      "wrong adoption lineage",
    );
    // Adoption changes the session's material, not the stage's authority.
    // Ordinary input must refuse without effect; only exact linked Continue
    // may retire the old session and establish the new context.
    await wait("adopted stage turn settled", async () =>
      !daemon.coordinator.stageTurnTasks.has(proposing.id) &&
      !daemon.coordinator.activeProviderDrains.has(proposing.id) ? true : null);
    if (stage === "R1" && keys === undefined) {
      const before = await currentRun(work, proposing);
      const beforeEvents = await events(proposing);
      const refused = await request("POST", "/api/runs/" + proposing.id + "/input", {
        text: "Continue after canonical adoption.", requestEventId: null,
      });
      const refusal = z.object({code:z.string(),message:z.string()}).parse(await refused.json());
      assert(refused.status === 409 &&
        (refusal.code === "STAGE_CONTINUATION_REQUIRED" ||
          (refusal.code === "CURRENT_STATE_CONFLICT" && refusal.message === "WORKITEM_MUTATION_IN_PROGRESS")) &&
        canonicalJson(await currentRun(work, proposing)) === canonicalJson(before) &&
        canonicalJson(await events(proposing)) === canonicalJson(beforeEvents),
        "post-adoption input did not refuse without effect");
    }
    work = WorkItemSchema.parse(await json("GET", workPath(work.id)));
    const retired = await currentRun(work, proposing);
    assert(retired.status === "CANCELLED" && retired.providerSessionId === null &&
      !daemon.coordinator.activeProviders.has(proposing.id) &&
      !daemon.coordinator.activeProviderDrains.has(proposing.id) &&
      history.some(event => event.event.tag === "STAGE_STARTED" && "acceptedDecisionEventId" in event.event &&
        event.event.acceptedDecisionEventId === decision.id),
      "accepted conformance did not retire the exact predecessor and preserve lineage");
    assert(
      completed.providerSessionId !== null &&
        completed.providerSessionId !== current.providerSessionId,
      "new Run did not get a new productive session",
    );
    assert(
      history.some(
        (event) =>
          event.event.tag === "CONFORMANCE_PASSED" &&
          event.event.outputArtifactRefIds.includes(adopted.id),
      ),
      "actual conformance did not bind adopted output",
    );
    assert(
      history.some(
        (event) =>
          event.event.tag === "STAGE_COMPLETED" &&
          event.event.completion.stage === stage,
      ),
      "actual completion absent",
    );
    work = WorkItemSchema.parse(await json("GET", workPath(work.id)));
    const next = {
      R1: "R2",
      R2: "DESIGN",
      DESIGN: "PLAN",
      PLAN: "R3",
      R3: "AWAITING_SIGNOFF",
    }[stage];
    assert(work.stage === next, "actual lifecycle promotion failed");
    if (next !== "AWAITING_SIGNOFF") {
      nextOwner = await wait("automatic next-stage owner " + next, async () => {
        const candidate = (await runs(work)).find((row) =>
          row.stage === next && row.role === "STAGE" &&
          !stageResults.some((entry) => entry.proposing.id === row.id || entry.completed.id === row.id) &&
          ["RUNNING", "WAITING_FOR_INPUT"].includes(row.status));
        return candidate ?? null;
      });
    }
    stageResults.push({
      stage,
      next,
      proposing: current,
      completed,
      adopted,
      proposalTrace,
      completionTrace,
      history,
    });
  }
  return { work, stageResults };
};
const terminalState = newCertificationTerminalState();
try {
  try {
    const anonymous = await request("GET", "/api/work-items");
    assert(
      anonymous.status === 401,
      "unauthenticated browser request admitted",
    );
    const health = await request("GET", "/api/health");
    assert(health.status === 200, "health unavailable");
    const token = runtime.loadDaemonToken(state);
    const invalidBearer = { Authorization: "Bearer " + "0".repeat(64) };
    const unauthorizedToken = await request(
      "POST",
      "/api/auth/connect-token",
      {},
    );
    const invalidToken = await request(
      "POST",
      "/api/auth/connect-token",
      {},
      invalidBearer,
    );
    const invalidReadiness = await request(
      "GET",
      "/api/settings/readiness",
      undefined,
      invalidBearer,
    );
    const bearerWork = await request("GET", "/api/work-items", undefined, {
      Authorization: "Bearer " + token,
    });
    assert(
      [unauthorizedToken, invalidToken, invalidReadiness, bearerWork].every(
        (response) => response.status === 401,
      ),
      "browser/CLI authorization boundaries leaked",
    );
    const mintedExpiry = await request(
      "POST",
      "/api/auth/connect-token",
      {},
      { Authorization: "Bearer " + token },
    );
    if (mintedExpiry.status !== 200) throw Error("connect token mint failed");
    const expiring = (await mintedExpiry.json()) as {
      token: string;
      expiresAt: string;
    };
    // Scope the deterministic clock advance to the real in-process HTTP token
    // consumer. Do not change production expiry or provider timeout constants.
    const realNow = Date.now;
    let expiredStatus = 0;
    try {
      Date.now = () => Date.parse(expiring.expiresAt) + 1;
      expiredStatus = (
        await fetch(
          base + "/connect?token=" + encodeURIComponent(expiring.token),
          { redirect: "manual" },
        )
      ).status;
    } finally {
      Date.now = realNow;
    }
    assert(expiredStatus === 401, "expired connect token accepted");
    const bearerReadiness = await request(
      "GET",
      "/api/settings/readiness",
      undefined,
      { Authorization: "Bearer " + token },
    );
    assert(
      bearerReadiness.status === 200,
      "authorized readiness not available",
    );
    const readiness = InstallationReadinessSchema.parse(
      await bearerReadiness.json(),
    );
    assert(
      readiness.ready,
      "packaged application is not productively ready: " +
        JSON.stringify(readiness),
    );
    let openOutput = "";
    assert(
      (await cli.runCli(["open", "--no-tunnel"], env, (text) => {
        openOutput += text;
      })) === 0,
      "CLI open failed",
    );
    const location = openOutput.trim();
    const connected = await fetch(location, { redirect: "manual" });
    assert(connected.status === 303, "actual browser bootstrap failed");
    cookie = connected.headers.get("set-cookie")?.split(";")[0] ?? "";
    assert(
      cookie.startsWith("pontivus_order_session="),
      "browser session missing",
    );
    const reused = await fetch(location, { redirect: "manual" });
    assert(reused.status === 401, "connect token was reusable");
    const rejectedOrigin = await request(
      "POST",
      "/api/work-items",
      {},
      { Origin: "http://127.0.0.1:1" },
    );
    assert(rejectedOrigin.status === 403, "incorrect Origin accepted");
    // Installation readiness is a live daemon projection: every read re-probes
    // the provider account and model catalogue. Sample the bearer view adjacent
    // to the browser view instead of comparing against the earlier `readiness`
    // evidence sample, which was taken before CLI open and browser bootstrap.
    // Those intervening steps spawn real provider probes, so a probe transition
    // between the two reads can change blockers without any auth-boundary leak.
    const adjacentBearerReadiness = await fetch(
      base + "/api/settings/readiness",
      {
        method: "GET",
        redirect: "manual",
        headers: { Authorization: "Bearer " + token },
      },
    );
    assert(
      adjacentBearerReadiness.status === 200,
      "authorized readiness re-observation unavailable",
    );
    const bearerReadinessNow = InstallationReadinessSchema.parse(
      await adjacentBearerReadiness.json(),
    );
    const browserReadiness = InstallationReadinessSchema.parse(
      await json("GET", "/api/settings/readiness"),
    );
    const browserOnlyToken = await request(
      "POST",
      "/api/auth/connect-token",
      {},
    );
    assert(
      browserOnlyToken.status === 401 &&
        JSON.stringify(browserReadiness) === JSON.stringify(bearerReadinessNow),
      "browser session crossed bearer boundary",
    );
    stopAt("auth", {
      candidate,
      readiness,
      setupExit,
      ignoredStillExists: existsSync(join(target, ignored)),
      auth: {
        anonymous: anonymous.status,
        health: health.status,
        connected: connected.status,
        reused: reused.status,
        rejectedOrigin: rejectedOrigin.status,
        unauthorizedToken: unauthorizedToken.status,
        invalidToken: invalidToken.status,
        invalidReadiness: invalidReadiness.status,
        bearerWork: bearerWork.status,
        expired: expiredStatus,
        bearerReadiness: bearerReadiness.status,
        browserOnlyToken: browserOnlyToken.status,
        browserReady: browserReadiness.ready,
      },
    });
    if (caseId === "PV-PROPOSAL") {
      // One ordinary WorkItem and one explicit initial Start. Every later stage
      // owner is admitted internally by the exact human ACCEPT; the browser
      // presents the durable decision and its automatic successor, never a
      // routine stage Start, manual Continue or direct lifecycle Adopt.
      let work = await create("Rendered proposal refinement certification");
      const initialSource = WorkItemSourceSnapshotSchema.parse(
        await json("GET", workPath(work.id) + "/source"),
      );
      const browser = await chromium.launch({ headless: true, executablePath: chromium.executablePath() });
      const stageResults = [];
      const mutations: string[] = [];
      let recoveryMutation: string | null = null;
      let providerFault: {run: Run; history: readonly RunEvent[]; trace: readonly Record<string, unknown>[]} | null = null;
      let invalidProposalGuard: {status: number; code: string; message: string} | undefined;
      try {
        // V-UAT-06: reproduce an upgraded Project with no selected model in
        // disposable installed state, then use only productive ingress for repair.
        await daemon.stop();
        const initial = readAgentInstructionsState(state);
        const missing = writeAgentInstructionsExpected(state, initial.sha256, withProjectRow(initial.configuration, {
          ...retainedModelRow, defaultModel: null, assignmentModels: [],
        }));
        assert(missing !== null, "could not prepare missing Project model");
        const restartAndConnect = async () => {
          daemon = await server.startOrderDaemon(env);
          cookie = "";
          const minted = await request("POST", "/api/auth/connect-token", {}, {
            Authorization: "Bearer " + runtime.loadDaemonToken(state),
          });
          assert(minted.status === 200, "Project recovery session unavailable");
          const login = z.object({token: z.string()}).parse(await minted.json());
          const session = await fetch(base + "/connect?token=" + encodeURIComponent(login.token), {redirect: "manual"});
          cookie = session.headers.get("set-cookie")?.split(";")[0] ?? "";
          assert(session.status === 303 && cookie !== "", "Project recovery reconnect failed");
        };
        await restartAndConnect();
        const denied = await request("POST", workPath(work.id) + "/runs", {mode: "INTERACTIVE"});
        const refusal = z.object({code: z.string()}).parse(await denied.json());
        assert(denied.status === 409 && refusal.code === "PROJECT_MODEL_REQUIRED",
          "missing Project model Start returned " + denied.status + " " + refusal.code);
        assert((await runs(work)).length === 0 && readAgentInstructionsState(state).sha256 === missing.sha256 &&
          canonicalJson(await json("GET", workPath(work.id))) === canonicalJson(work),
          "refused Start changed Project instructions, WorkItem or Run history");
        const repair = await browser.newPage({viewport: {width: 1400, height: 1000}});
        try {
          const mint = await request("POST", "/api/auth/connect-token", {}, {
            Authorization: "Bearer " + runtime.loadDaemonToken(state),
          });
          const login = z.object({token: z.string()}).parse(await mint.json());
          await repair.goto(base + "/connect?token=" + encodeURIComponent(login.token));
          await repair.goto(base + "/projects/configuration/models?project=" + encodeURIComponent(project));
          await repair.getByTestId("settings-model").getByRole("combobox").click();
          await repair.getByRole("option", {name: model.providerID + "/" + model.id, exact: true}).click();
          const [save] = await Promise.all([
            repair.waitForResponse(response => response.request().method() === "PUT" &&
              new URL(response.url()).pathname === "/api/settings/agent-instructions"),
            repair.getByRole("button", {name: "Save model", exact: true}).click(),
          ]);
          if (save.status() !== 200) {
            const failure = z.object({code: z.string(), message: z.string()}).parse(await save.json());
            throw new Error("rendered Project model save returned " + save.status() + " " + failure.code + " " + failure.message);
          }
          await repair.reload();
          await repair.getByTestId("settings-model").getByRole("combobox").waitFor({state: "visible"});
          assert(canonicalJson(projectModelRow(state)) === canonicalJson(retainedModelRow),
            "Project model repair altered effective instructions");
        } finally {
          await repair.close();
        }
        const repaired = readAgentInstructionsState(state);
        await daemon.stop();
        await restartAndConnect();
        assert(readAgentInstructionsState(state).sha256 === repaired.sha256 &&
          canonicalJson(projectModelRow(state)) === canonicalJson(retainedModelRow),
          "Project configuration changed across restart");
        console.info("V-UAT-06 Project model refusal, rendered repair and daemon restart passed");
        const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
        const pageErrors: string[] = [];
        page.on("pageerror", error => {
          pageErrors.push(error.message);
          console.error("rendered proposal page error:", error.stack ?? error.message);
        });
        page.on("request", request => {
          const path = new URL(request.url()).pathname;
          if (path.startsWith("/api/") && request.method() !== "GET")
            mutations.push(request.method() + " " + path);
        });
        const connect = await request("POST", "/api/auth/connect-token", {}, {
          Authorization: "Bearer " + runtime.loadDaemonToken(state),
        });
        assert(connect.status === 200, "rendered proposal browser bootstrap refused");
        const connectToken = z.object({token: z.string()}).parse(await connect.json()).token;
        await page.goto(base + "/connect?token=" + encodeURIComponent(connectToken));
        await page.goto(base + "/?workItem=" + work.id);
        await page.getByTestId("work-item-workspace").waitFor({state: "visible"});
        const clickCommand = async (button: import("@playwright/test").Locator, path: string, status: number) => {
          console.info("Rendered proposal command:", path);
          try {
            const [response] = await Promise.all([
              page.waitForResponse(response =>
                response.request().method() === "POST" && new URL(response.url()).pathname === path,
              ),
              button.click(),
            ]);
            assert(response.status() === status, path + " refused: " + await response.text());
            return response.json();
          } catch (error) {
            throw new Error("Rendered command failed: " + JSON.stringify({
              path, mutations, pageErrors,
              workspace: (await page.evaluate(() => document.body.innerText)).slice(0, 6000),
            }), {cause: error});
          }
        };
        const send = async (run: Run, text: string, requestEventId: string | null) => {
          const composer = page.getByTestId("activity-composer");
          await composer.getByLabel("Message input").fill(text);
          const received = RunEventSchema.parse(await clickCommand(
            composer.getByRole("button", {name: "Send", exact: true}),
            "/api/runs/" + run.id + "/input", 200,
          ));
          assert(received.runId === run.id && received.event.tag === "HUMAN_INPUT_RECEIVED" &&
            received.event.text === text && received.event.requestEventId === requestEventId,
            "rendered human input changed exact Run/request/text identity");
          return received;
        };
        const inspectDraft = async () => {
          const preview = page.getByTestId("current-draft-preview");
          try {
            await preview.waitFor({state: "visible"});
            await preview.getByTestId("inspect-current-draft").click();
            const review = page.getByTestId("proposal-review-workspace");
            await review.getByTestId("document-change-region").first().waitFor({state: "visible"});
            return review;
          } catch (error) {
            throw new Error("rendered proposal review absent; " + JSON.stringify({
              mutations, pageErrors,
              workspace: (await page.evaluate(() => document.body.innerText)).slice(0, 6000),
            }), {cause: error});
          }
        };
        const stageLabels = {R1: "Research", R2: "Requirements", DESIGN: "Solution design", PLAN: "Implementation plan", R3: "Readiness review"} as const;
        const nextStages = {R1: "R2", R2: "DESIGN", DESIGN: "PLAN", PLAN: "R3", R3: "AWAITING_SIGNOFF"} as const;
        // The only rendered Start in the whole journey.
        const startPath = workPath(work.id) + "/runs";
        let operator = RunSchema.parse(await clickCommand(
          page.getByRole("button", {name: "Start Research", exact: true}), startPath, 201,
        ));
        assert(operator.workItemId === work.id && operator.stage === "R1" && operator.role === "STAGE",
          "explicit initial Start selected a foreign owner");
        const seenRuns = new Set<string>([operator.id]);
        for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"] as const) {
          const path = sources.workItemDocumentPath("docs/order/work-items", work.id, stage);
          const marker = "Rendered adopted proposition for " + stage + ".";
          const markdown = stageMarkdown(stage).replace(
            "Certified fixture proposition for " + stage + ".", marker,
          );
          const initialMarkdown = stageMarkdown(stage);
          const completion = StageCompletionSchema.parse({
            stage, outcome: stage === "R1" ? "CONFIRMED" : stage === "R3" ? "READY_FOR_SIGNOFF" : "ACCEPTED",
          });
          const proposalEvents = (bytes: string): unknown[] => [
            { tag: "AGENT_MESSAGE_FINAL", text: "Review the exact proposed " + stage + " artifact.", evidence: [] },
            {
              tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: path, baseSha256: null,
              role: stage, authorityLayer: null, unifiedDiff: patchFor(path, bytes),
              rationale: "Exact rendered proposal",
              supersedesProposalEventId: null,
            },
            { tag: "STAGE_OUTCOME_PROPOSED", completion },
          ];
          const requiredContext = ["Order authority (read-only):", "GW-DOC-LIFECYCLE-CONTEXT-V2", sourceMarker, productMarker];
          const turn = (prompt: string, finalEvents: unknown[]) => ({
            prompt, requiredContext, forbiddenContext: [dependencyMarker], steps: [], finalEvents,
          });
          const questionText = "Confirm the intended export.";
          const answer = "Confirm export value 2.";
          const firstFeedback = "Retain the exact export requirement.";
          const secondFeedback = "Record the rendered adopted proposition in the Research document.";
          const firstReply = "The exact export requirement is retained; the revision will record it.";
          const drive = launchRegistered({
            ...turn("Order lifecycle stage: " + stage, stage === "R1"
              ? [{tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: questionText}]
              : proposalEvents(markdown)),
            continuations: stage === "R1" ? [
              turn('"tag":"HUMAN_INPUT_RECEIVED","text":' + JSON.stringify(answer), [
                { tag: "AGENT_MESSAGE_FINAL", text: "Review the exact proposed R1 artifact.", evidence: [] },
                { tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: path, baseSha256: null, role: stage,
                  authorityLayer: null, unifiedDiff: patchFor(path, initialMarkdown), rationale: "Exact rendered proposal", supersedesProposalEventId: null },
              ]),
              turn('"tag":"HUMAN_INPUT_RECEIVED","text":' + JSON.stringify(firstFeedback), [{tag: "AGENT_MESSAGE_FINAL", text: firstReply, evidence: []}]),
              turn('"tag":"HUMAN_INPUT_RECEIVED","text":' + JSON.stringify(secondFeedback), proposalEvents(markdown)),
            ] : [],
          });
          await drive.register(operator);
          const feedback: RunEvent[] = [];
          let rejected: RunEvent | null = null;
          if (stage === "R1") {
            const question = await waitEvent(work, operator, "HUMAN_INPUT_REQUESTED");
            await waitRun(work, operator, "WAITING_FOR_INPUT");
            assert(question.event.tag === "HUMAN_INPUT_REQUESTED" && question.event.question === questionText,
              "durable required input differs from the scripted question: " + JSON.stringify(question.event));
            try {
              await page.getByText(questionText, {exact: true}).first().waitFor({state: "visible"});
            } catch (error) {
              const observed = WorkItemSchema.parse(await json("GET", workPath(work.id)));
              throw new Error("rendered required input absent; " + JSON.stringify({
                stage: observed.stage, run: (await currentRun(work, operator)).status, pageErrors,
                workspace: (await page.evaluate(() => document.body.innerText)).slice(0, 4000),
              }), {cause: error});
            }
            feedback.push(await send(operator, answer, question.id));
            const first = await waitEvent(work, operator, "ARTIFACT_PROPOSAL_CREATED");
            const firstReview = await inspectDraft();
            assert((await firstReview.innerText()).includes("Certified fixture proposition for R1"),
              "rendered first proposal is not the exact initial diff");
            assert(!existsSync(join(work.repositoryRoot, path)), "unaccepted proposal wrote canonical bytes");
            rejected = RunEventSchema.parse(await clickCommand(
              firstReview.getByRole("button", {name: "Reject", exact: true}),
              "/api/run-events/" + first.id + "/reject", 200,
            ));
            assert(rejected.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
              rejected.event.proposalEventId === first.id && rejected.event.disposition === "REJECTED" &&
              rejected.event.adoptedArtifactRefId === null && !existsSync(join(work.repositoryRoot, path)),
              "rendered Reject did not settle exact refusal without a write");
            const invalid = await request("POST", "/api/run-events/" + question.id + "/reject", {});
            invalidProposalGuard = {status: invalid.status, ...z.object({code: z.string(), message: z.string()}).parse(await invalid.json())};
            assert(invalidProposalGuard.status === 409 && invalidProposalGuard.code === "CURRENT_STATE_CONFLICT",
              "non-proposal rejection was not refused");
            feedback.push(await send(operator, firstFeedback, null));
            await page.getByText(firstReply, {exact: true}).first().waitFor({state: "visible"});
            feedback.push(await send(operator, secondFeedback, null));
          }
          const proposed = await wait("current rendered proposal " + stage, async () => {
            const proposals = (await events(operator)).filter(event => event.event.tag === "ARTIFACT_PROPOSAL_CREATED");
            return proposals.length === (stage === "R1" ? 2 : 1) ? proposals.at(-1)! : null;
          });
          const outcome = await waitEvent(work, operator, "STAGE_OUTCOME_PROPOSED");
          assert(outcome.event.tag === "STAGE_OUTCOME_PROPOSED" &&
            canonicalJson(outcome.event.completion) === canonicalJson(completion),
            "rendered proposed outcome differs from the exact stage completion");
          const proposalTrace = await settle(drive);
          const proposing = await currentRun(work, operator);
          assert(proposing.providerSessionId !== null && !existsSync(join(work.repositoryRoot, path)),
            "proposal did not retain the session and unchanged canonical target");
          const review = await inspectDraft();
          assert((await review.innerText()).includes(marker), "rendered current proposal differs from revised bytes");
          await review.getByRole("button", {name: "Back to workflow attempt", exact: true}).click();
          // The conformance turn is launched before consent: ACCEPT admits it in
          // the same durable transaction and the browser never submits it.
          const conformanceScenario = {
            ...turn("Order lifecycle stage: " + stage, [{
              tag: "AGENT_MESSAGE_FINAL",
              text: "Exact adopted output " + path + " at " + hash(markdown) +
                " resolves the selected stage and prior feedback. " + (stage === "R1" ? answer + " " + firstFeedback + " " + secondFeedback : "") +
                " Each declared task is independent on the committed baseline.", evidence: [],
            }]),
            completion: {completion, path, sha256: hash(markdown)},
          };
          // R1 injects a transport disconnect at the external provider,
          // without pausing Order's production scheduler or retiring its owner.
          // Only the recovered Run receives a successful completion response.
          const conformanceDrive = launchRegistered(stage === "R1"
            ? {prompt: "Order lifecycle stage: R1", requiredContext,
                forbiddenContext: [dependencyMarker], steps: [], fault: "disconnect"}
            : conformanceScenario);
          let productiveConformanceDrive = conformanceDrive;
          const accept = page.getByTestId("stage-decision-accept");
          await wait("current stage ACCEPT " + stage, async () => await accept.isEnabled() ? true : null);
          const decision = RunEventSchema.parse(await clickCommand(
            accept, workPath(work.id) + "/stage-decision", 200,
          ));
          assert(decision.event.tag === "STAGE_DECISION_RECORDED" &&
            decision.event.decision.tag === "ACCEPT" &&
            decision.event.decision.outcomeEventId === outcome.id &&
            decision.event.decision.target.tag === "PROPOSAL" &&
            decision.event.decision.target.proposalEventId === proposed.id,
            "rendered ACCEPT did not bind the exact current outcome and draft");
          let conformance = await wait("internal conformance successor " + stage, async () => {
            for (const candidate of await runs(work)) {
              if (seenRuns.has(candidate.id) || candidate.stage !== stage || candidate.role !== "STAGE") continue;
              const start = (await events(candidate)).find(event =>
                event.event.tag === "STAGE_STARTED" && "acceptedDecisionEventId" in event.event &&
                event.event.acceptedDecisionEventId === decision.id);
              if (start !== undefined) return candidate;
            }
            return null;
          });
          seenRuns.add(conformance.id);
          // The ACCEPT receipt precedes the asynchronous continuation's
          // operator-mutation release. Observe that effect boundary before
          // testing the distinct canonical custody refusal; do not synthesize
          // any Run, event, or transition to make the assertion pass.
          await wait("rendered ACCEPT operation drained " + stage, async () =>
            daemon.coordinator.operatorMutations.has(work.id) ? null : true, 30_000);
          const beforeRefusalWork = WorkItemSchema.parse(await json("GET", workPath(work.id)));
          const beforeRefusalRuns = await runs(work);
          const beforeRefusalOperatorEvents = await events(operator);
          const beforeRefusalConformanceEvents = await events(conformance);
          assert((await currentRun(work, conformance)).status === "RUNNING",
            "accepted conformance was not active for HTTP custody refusal proof");
          if (stage === "R1") {
            // The mounted Workbench must observe ACCEPT through normal polling.
            // Reload here would mask a missing query/selection convergence.
            const currentHeader = page.getByTestId("selected-run-header");
            await wait("real Workbench accepted-conformance header", async () =>
              (await currentHeader.count() === 1 &&
                (await currentHeader.innerText()).includes("Accepted conformance")) ? true : null, 10_000);
            assert((await currentHeader.innerText()).includes("Run " + conformance.attempt),
              "current Workbench displayed a different attempt instead of the accepted conformance");
            await page.getByText("Stage accepted · conformance pending", {exact: true}).first().waitFor({state: "visible"});
            assert(await page.getByRole("button", {name: "Cancel current activity", exact: true}).count() === 0 &&
              await page.getByRole("button", {name: "Start Research", exact: true}).count() === 0 &&
              await page.getByRole("button", {name: "Accept and continue", exact: true}).count() === 0,
              "rendered accepted-conformance processing exposed a conflicting human command");
          }
          const refusedCancel = await request("POST", "/api/runs/" + conformance.id + "/cancel", {});
          const cancelRefusal = z.object({code: z.string(), message: z.string()}).parse(await refusedCancel.json());
          assert(refusedCancel.status === 409 && cancelRefusal.code === "CURRENT_STATE_CONFLICT" &&
            cancelRefusal.message === "STAGE Run cancellation is not admitted by current lifecycle custody",
            "unfinished ACCEPT cancellation did not refuse at the canonical custody guard: " +
              JSON.stringify({status: refusedCancel.status, ...cancelRefusal}));
          const refusedIndependent = await request("POST", startPath,
            {mode: "INTERACTIVE", expectedTerminalRunId: conformance.id});
          const independentRefusal = z.object({code: z.string(), message: z.string()}).parse(await refusedIndependent.json());
          assert(refusedIndependent.status === 409 && independentRefusal.code === "CURRENT_STATE_CONFLICT" &&
            independentRefusal.message === "unfinished accepted conformance permits only the exact terminal linked recovery",
            "independent Research Start bypassed unfinished ACCEPT or failed at the wrong guard");
          assert(canonicalJson(await json("GET", workPath(work.id))) === canonicalJson(beforeRefusalWork) &&
            canonicalJson(await runs(work)) === canonicalJson(beforeRefusalRuns) &&
            canonicalJson(await events(operator)) === canonicalJson(beforeRefusalOperatorEvents) &&
            canonicalJson(await events(conformance)) === canonicalJson(beforeRefusalConformanceEvents),
            "refused Cancel or independent Start changed accepted lifecycle, Run or decision history");
          // The provider itself disconnects while the real daemon/scheduler
          // retain ordinary custody. Neither Run status nor lifecycle events
          // are inserted by the test. This differs from shutdown injection.
          if (stage === "R1") {
            const interruptedRun = conformance;
            await conformanceDrive.register(interruptedRun);
            const interrupted = await wait("actual accepted conformance transport failure", async () => {
              const current = await currentRun(work, interruptedRun);
              if (current.status === "FAILED") return current;
              if (current.status !== "RUNNING" && current.status !== "WAITING_FOR_INPUT")
                throw new Error("unexpected terminal status after transport loss: " + current.status);
              return null;
            }, 180_000);
            const faultTrace = await settle(conformanceDrive);
            await waitForStageRunDrain(interruptedRun);
            const terminalHistory = await events(interruptedRun);
            assert(interrupted.terminalClassification === "PROVIDER_FAILURE" &&
              terminalHistory.some(event => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED") &&
              terminalHistory.some(event => event.event.tag === "PROVIDER_FAILED") &&
              !terminalHistory.some(event => event.event.tag === "STAGE_COMPLETED" ||
                event.event.tag === "CONFORMANCE_PASSED") &&
              faultTrace.some(row => row.kind === "fault-request" && row.fault === "disconnect") &&
              daemon.coordinator.schedulerStopped === false,
              "live external disconnect did not produce a durable provider failure under active scheduling");
            providerFault = {run: interrupted, history: terminalHistory, trace: faultTrace};
            // Mandatory defect probe against the actual HTTP admission after
            // the accepted Run is terminal. The original UAT regression admitted
            // independent Research here instead of preserving the same consent.
            const beforeTerminalRuns = await runs(work);
            const beforeTerminalHistory = await Promise.all(beforeTerminalRuns.map(run => events(run)));
            const beforeTerminalWork = WorkItemSchema.parse(await json("GET", workPath(work.id)));
            const competingTerminal = await request("POST", workPath(work.id) + "/runs", {
              mode: "INTERACTIVE", expectedTerminalRunId: interruptedRun.id,
            });
            const terminalRefusal = z.object({code: z.string(), message: z.string()})
              .parse(await competingTerminal.json());
            assert(competingTerminal.status === 409 &&
              terminalRefusal.code === "CURRENT_STATE_CONFLICT" &&
              terminalRefusal.message === "unfinished accepted conformance permits only the exact terminal linked recovery",
              "terminal accepted Research admitted an independent Start");
            assert(canonicalJson(await runs(work)) === canonicalJson(beforeTerminalRuns) &&
              canonicalJson(await Promise.all(beforeTerminalRuns.map(run => events(run)))) ===
                canonicalJson(beforeTerminalHistory) &&
              canonicalJson(await json("GET", workPath(work.id))) === canonicalJson(beforeTerminalWork),
              "competing terminal Research Start changed Run, event or WorkItem persistence");
            await daemon.stop();
            await restartAndConnect();
            const browserReconnect = await request("POST", "/api/auth/connect-token", {}, {
              Authorization: "Bearer " + runtime.loadDaemonToken(state),
            });
            assert(browserReconnect.status === 200, "restart browser token unavailable");
            const browserToken = z.object({token: z.string()}).parse(await browserReconnect.json()).token;
            await page.goto(base + "/connect?token=" + encodeURIComponent(browserToken));
            await page.goto(base + "/?workItem=" + work.id);
            await page.getByTestId("work-item-workspace").waitFor({state: "visible"});
            // Consume the real rendered recovery affordance when the interrupted
            // provider settled terminally. The test never synthesizes a retry
            // command, decides a transition or changes a Run status.
            const eligible = await wait("actual accepted conformance recovery or recovery action", async () => {
              const currentWork = WorkItemSchema.parse(await json("GET", workPath(work.id)));
              if (currentWork.stage !== "R1" ||
                (currentWork.status !== "ACTIVE" && currentWork.status !== "BLOCKED"))
                throw new Error("recovery lost the original accepted Research owner");
              for (const run of await runs(work)) {
                // Observe the persisted linked Run before its external Drive
                // registers. Requiring activeProviders here deadlocks recovery:
                // the test itself has not yet attached that provider.
                if (run.role !== "STAGE" || run.stage !== "R1" || run.status !== "RUNNING") continue;
                const history = await events(run);
                if (history.some(event => event.event.tag === "STAGE_STARTED" &&
                  "acceptedDecisionEventId" in event.event &&
                  event.event.acceptedDecisionEventId === decision.id))
                  return {tag: "ACTIVE" as const, run};
              }
              const retry = page.getByRole("button", {name: "Retry Research", exact: true}).first();
              if (await retry.count() === 1 && await retry.isEnabled()) return {tag: "RETRY" as const};
              const resume = page.getByRole("button", {name: "Resume resolved blocker", exact: true}).first();
              if (await resume.count() === 1 && await resume.isEnabled()) return {tag: "RESUME" as const};
              return null;
            }, 90_000);
            if (eligible.tag === "RETRY") {
              recoveryMutation = "POST " + startPath;
              const retryRun = RunSchema.parse(await clickCommand(
                page.getByRole("button", {name: "Retry Research", exact: true}).first(),
                startPath, 201,
              ));
              assert(retryRun.role === "STAGE" && retryRun.stage === "R1" &&
                retryRun.workItemId === work.id,
                "rendered accepted recovery started an unrelated Run");
            } else if (eligible.tag === "RESUME") {
              recoveryMutation = "POST " + workPath(work.id) + "/resume";
              const resumedOwner = WorkItemSchema.parse(await clickCommand(
                page.getByRole("button", {name: "Resume resolved blocker", exact: true}).first(),
                workPath(work.id) + "/resume", 200,
              ));
              assert(resumedOwner.id === work.id, "rendered Resume changed WorkItem ownership");
            }
            const resumed = eligible.tag === "ACTIVE" ? eligible.run :
              await wait("productive recovered conformance after rendered action", async () => {
                for (const run of await runs(work)) {
                  if (run.role !== "STAGE" || run.stage !== "R1" || run.status !== "RUNNING") continue;
                  const history = await events(run);
                  if (history.some(event => event.event.tag === "STAGE_STARTED" &&
                    "acceptedDecisionEventId" in event.event &&
                    event.event.acceptedDecisionEventId === decision.id)) return run;
                }
                return null;
              }, 90_000);
            const researchRuns = (await runs(work)).filter(run => run.role === "STAGE" && run.stage === "R1");
            const researchHistories = (await Promise.all(researchRuns.map(run => events(run)))).flat();
            const accepts = researchHistories.filter(event => event.event.tag === "STAGE_DECISION_RECORDED" &&
              event.event.decision.tag === "ACCEPT");
            const starts = researchHistories.filter(event => event.event.tag === "STAGE_STARTED");
            assert(researchRuns.length >= 2 && researchRuns.length <= 3 &&
              accepts.length === 1 && accepts[0]?.id === decision.id &&
              starts.length === researchRuns.length &&
              starts.filter(event => event.runId !== operator.id).every(event =>
                event.event.tag === "STAGE_STARTED" &&
                "acceptedDecisionEventId" in event.event &&
                event.event.acceptedDecisionEventId === decision.id) &&
              researchHistories.every(event => event.event.tag !== "STAGE_COMPLETED" &&
                event.event.tag !== "CONFORMANCE_PASSED"),
              "provider retirement lost ACCEPT, created independent Research or fabricated completion");
            assert(resumed.id === interruptedRun.id ||
              (researchRuns.some(run => run.id === interruptedRun.id && run.status !== "RUNNING") &&
                researchRuns.some(run => run.id === resumed.id && run.attempt > interruptedRun.attempt)),
              "provider restart neither retained nor lawfully replaced the exact conformance Run");
            conformance = resumed;
            seenRuns.add(conformance.id);
            // After reconnect the view is already mounted. Its Run identity
            // must converge to the exact linked successor without another reload.
            const recoveredHeader = page.getByTestId("selected-run-header");
            await wait("real Workbench recovered accepted-conformance header", async () =>
              (await recoveredHeader.count() === 1 &&
                (await recoveredHeader.innerText()).includes("Accepted conformance")) ? true : null, 10_000);
            assert((await recoveredHeader.innerText()).includes("Run " + conformance.attempt) &&
              await page.getByRole("button", {name: "Cancel current activity", exact: true}).count() === 0 &&
              await page.getByRole("button", {name: "Start Research", exact: true}).count() === 0 &&
              await page.getByRole("button", {name: "Accept and continue", exact: true}).count() === 0,
              "recovered Workbench lost accepted-lineage presentation or exposed an independent action");
            productiveConformanceDrive = launchRegistered(conformanceScenario);
            // The Drive is a controlled external provider, not a lifecycle
            // producer. Register immediately after observing the actual
            // accepted-decision-linked Run, before further UI/history work.
            await productiveConformanceDrive.register(conformance);
          } else {
            await productiveConformanceDrive.register(conformance);
          }
          const conformanceHistory = await wait("conformance completion " + stage, async () => {
            const history = await events(conformance);
            return history.some(event => event.event.tag === "CONFORMANCE_PASSED") &&
              history.some(event => event.event.tag === "STAGE_COMPLETED") ? history : null;
          });
          const conformanceTrace = await settle(productiveConformanceDrive);
          await waitForStageRunDrain(conformance);
          const adopted = await wait("published exact artifact " + stage, async () => {
            const artifacts = ArtifactRefSchema.array().parse(await json("GET", workPath(work.id) + "/artifacts"));
            return artifacts.find(row => row.role === stage && row.repositoryPath === path &&
              row.sha256 === hash(markdown)) ?? null;
          });
          assert(readFileSync(join(work.repositoryRoot, path), "utf8") === markdown,
            "accepted publication did not write exact governed bytes");
          const adoptionEvent = (await events(operator)).find(event =>
            event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
            event.event.proposalEventId === proposed.id &&
            event.event.disposition === "ADOPTED" &&
            event.event.adoptedArtifactRefId === adopted.id);
          assert(adoptionEvent !== undefined, "accepted draft publication lineage absent");
          const proposalHistory = await events(operator);
          work = WorkItemSchema.parse(await json("GET", workPath(work.id)));
          assert(work.stage === nextStages[stage], "accepted stage did not promote automatically");
          const nextOwner = stage === "R3" ? null : await wait("automatic next-stage owner " + nextStages[stage], async () => {
            const candidate = (await runs(work)).find(row =>
              row.stage === nextStages[stage] && row.role === "STAGE" && !seenRuns.has(row.id));
            return candidate && ["RUNNING", "WAITING_FOR_INPUT"].includes(candidate.status) ? candidate : null;
          });
          if (nextOwner !== null) {
            seenRuns.add(nextOwner.id);
            // The automatic successor changes the stage owner; the mounted
            // Workbench must observe that transition without a page reload.
          }
          const nextLabel = work.stage === "AWAITING_SIGNOFF" ? "Approval" : stageLabels[nextStages[stage] as keyof typeof stageLabels];
          await page.getByTestId("workflow-rail").getByRole("button", {name: "Inspect " + nextLabel, exact: true}).waitFor({state: "visible"});
          await wait("rendered current stage " + nextLabel, async () =>
            (await page.getByTestId("workflow-rail").getByRole("button", {name: "Inspect " + nextLabel, exact: true}).getAttribute("aria-current")) === "step" ? true : null);
          stageResults.push({stage, next: work.stage, operator, decision, outcome, adopted, adoptionEvent,
            conformance, conformanceHistory, proposalTrace, conformanceTrace, history: proposalHistory,
            proposalHistory, feedback, rejected, marker});
          if (nextOwner !== null) operator = nextOwner;
        }
        assert(work.stage === "AWAITING_SIGNOFF", "the singular forward journey did not stop at sign-off");
        assert(mutations.filter(value => value === "POST " + startPath).length ===
          (recoveryMutation === "POST " + startPath ? 2 : 1),
          "productive progression used an unexplained Start rather than exact accepted recovery");
        assert(!mutations.some(value => value.includes("/adopt")), "direct lifecycle Adopt remained in productive progression");
        assert(!mutations.some(value => value.endsWith("/tasks/") || value.includes("/tasks/") && value.endsWith("/start")),
          "routine manual task Start remained in productive progression");
        // This case ends before the explicit documentation Git commit.
        const approval = page.getByTestId("review-workspace");
        await approval.getByText("Approval package unavailable", {exact: true}).first().waitFor({
          state: "visible", timeout: 180_000,
        });
        await approval.getByText("WorkItem source is not committed at the selected sign-off baseline", {
          exact: true,
        }).first().waitFor({state: "visible"});
        assert(await approval.getByRole("button", {name: "Sign off exact package", exact: true}).count() === 0,
          "uncommitted proposal journey incorrectly offers authorization");
        assert(pageErrors.length === 0, "rendered proposal page errors: " + JSON.stringify(pageErrors));
      } finally {
        await browser.close();
      }
      await wait("rendered proposal HTTP operations drained",
        async () => daemon.http.server.pendingRequests === 0 ? true : null, 180_000);
      const currentDocuments = ArtifactRefSchema.array().parse(await json("GET", workPath(work.id) + "/lifecycle-artifacts"));
      const finalSource = WorkItemSourceSnapshotSchema.parse(await json("GET", workPath(work.id) + "/source"));
      assert(finalSource.sha256 === initialSource.sha256 && invalidProposalGuard !== undefined,
        "proposal journey changed intake source or omitted the negative guard");
      stopAt("stage", {
        candidate, readiness, setupExit, ignoredStillExists: existsSync(join(target, ignored)),
        browserProposal: {work, stageResults, currentDocuments, initialSource, finalSource, invalidProposalGuard, mutations, recoveryMutation, providerFault},
      });
    }
    // Matched comparisons change Settings before the first productive chain.
    let matchedSelectedConfig: AgentInstructionsConfigV3 | undefined;
    let matchedEffectiveConfig: AgentInstructionsConfigV3 | undefined;
    let matchedConfigurationSha256: string | undefined;
    if (matchedExecuting) {
      const current = z.object({
        configuration: AgentInstructionsConfigV3Schema,
        sha256: Sha256Schema,
      }).passthrough().parse(await json("GET", "/api/settings/agent-instructions"));
      const resource = "resources/agent-instructions.json";
      // Historical git resources stay immutable v1/v2 preimages; only the
      // explicit v3 Project row carries this arm's model selection.
      const readResource = (revision: string, expectedBlob: string) => {
        assert(command(resolve("."), ["git", "rev-parse", revision + ":" + resource]) === expectedBlob,
          "matched method resource identity changed");
        return AgentInstructionsConfigSchema.parse(JSON.parse(
          command(resolve("."), ["git", "show", revision + ":" + resource])));
      };
      const selected = readResource("217d535ae09bfbc28b1c1d069d60fdefd5f5f44e", "d20310b2ef077f9a6efcde64b515252051200bad");
      const selectedRow = current.configuration.projectSettings.find(
        (settings) => settings.projectId === certifiedProjectId && settings.repositoryRoot === target,
      );
      assert(selectedRow !== undefined, "matched Project model row absent from productive Settings");
      // Explicitly author the matched fixture on the registered Project. Only shell
      // is shared by the historical selectors and the signed fixture manifest.
      const fixtureConfig = (fixture: typeof selected, broad = false) =>
        withProjectRow(current.configuration, {
          ...selectedRow,
          promptOverrides: fixture.prompts.map(({ id, markdown }) => ({ id, markdown })),
          skillOverrides: fixture.skills.map(({ id, markdown }) => ({ id, markdown })),
          assignmentOverrides: fixture.assignments.map(assignment => {
            const declared = assignment.conditional.filter(selector => selector.projectId === project);
            const conditional = declared.filter(selector => selector.concernId === "shell");
            const applicable = new Set([...assignment.required, ...conditional.map(selector => selector.skillId)]);
            const extras = broad && assignment.kind === "CHANGE"
              ? declared.map(selector => selector.skillId).filter(id => !applicable.has(id))
              : [];
            return { ...assignment, conditional, required: [...new Set([...assignment.required, ...extras])] };
          }),
        });
      matchedSelectedConfig = fixtureConfig(selected);
      let desired = matchedSelectedConfig;
      if (matchedArmId === "S1-broad") {
        desired = fixtureConfig(selected, true);
        assert(canonicalJson(desired.projectSettings) !== canonicalJson(matchedSelectedConfig.projectSettings),
          "broad method control did not add any nonapplicable declared skill");
      } else if (matchedArmId === "S4-prior") {
        const prior = readResource("d9e192d559ccf2859e873d040fb1bd91444976c0",
          "4bbbf703e96c540b687341248204d7bef8a19a5e");
        desired = fixtureConfig(prior);
      }
      if (canonicalJson(current.configuration) !== canonicalJson(desired)) {
        const saved = await request("PUT", "/api/settings/agent-instructions", {
          configuration: desired, expectedSha256: current.sha256,
        });
        assert(saved.status === 200, "matched Settings Save failed: " + await saved.text());
      }
      const readback = z.object({ configuration: AgentInstructionsConfigV3Schema, sha256: Sha256Schema })
        .passthrough().parse(await json("GET", "/api/settings/agent-instructions"));
      assert(canonicalJson(readback.configuration) === canonicalJson(desired),
        "matched method configuration was not retained exactly");
      matchedEffectiveConfig = readback.configuration;
      matchedConfigurationSha256 = readback.sha256;
    }
    if (matchedSeedPhase) {
      const authored = [];
      for (const keys of [["a1", "a2"], ["b1", "b2"]] as const) {
        const item = await create("Matched independent " + keys[0][0]!.toUpperCase(), ["shell", ...keys],
          acrossRoots && keys[0] === "b1" ? secondProject : project);
        const result = await authorStages(item, keys);
        const documentation = WorkItemDocumentationGitStatusSchema.parse(
          await json("GET", workPath(item.id) + "/documentation-git-status"));
        assert(documentation.blockers.length === 0, "matched documentation Git admission blocked");
        await json("POST", workPath(item.id) + "/documentation-commit", {
          expectedHeadCommit: documentation.headCommit,
          expectedPaths: documentation.paths.map(path => ({ repositoryPath: path.repositoryPath, sha256: path.workingTreeSha256 })),
        });
        authored.push({ work: result.work, keys });
      }
      const baseline = await resolveHeadCommit(target);
      const items = await Promise.all(authored.map(async ({ work, keys }) => ({
        work: WorkItemSchema.parse(await json("GET", workPath(work.id))),
        signoff: SignoffPackageSchema.parse(await json("GET", workPath(work.id) + "/signoff-package")),
        history: await runs(work), keys,
      })));
      const seed = matchedSeedSchema.parse({ baseline, setupExit, items });
      assert(seed.items.every(item => item.work.stage === "AWAITING_SIGNOFF" &&
        item.signoff.baselineCommit === command(item.work.repositoryRoot, ["git", "rev-parse", "HEAD"]) &&
        item.history.every(run => run.endedAt !== null)) &&
        new Set(seed.items.map(item => item.work.repositoryRoot)).size === repositoryRoots.length &&
        new Set(seed.items.map(item => item.work.projectId)).size === repositoryRoots.length,
        "matched seed lacks terminal pre-signoff conformance");
      assert(daemon.coordinator.executionDrives.size === 0 && daemon.coordinator.activeProviders.size === 0 &&
        daemon.coordinator.activeProviderDrains.size === 0 && daemon.coordinator.stageTurnTasks.size === 0 &&
        children.size === 0, "matched seed still owns an active effect");
      writeFileSync(join(root, "seed.json"), JSON.stringify(seed), { flag: "wx" });
      throw new CaseScopeComplete({ matchedSeed: seed });
    }
    if (matchedExecuting) {
      assert(restoredSeed !== null && matchedSelectedConfig !== undefined && matchedEffectiveConfig !== undefined &&
        matchedConfigurationSha256 !== undefined && matchedArmId !== undefined && caseId !== undefined,
        "matched execution input absent");
      const seed = restoredSeed;
      const selectedConfig = matchedSelectedConfig;
      const effectiveConfig = matchedEffectiveConfig;
      const configurationSha256 = matchedConfigurationSha256;
      const readEvidence = async (run: Run, ref: { relativePath: string; sha256: string }) => {
        const response = await request("GET", "/api/runs/" + run.id + "/evidence?path=" + encodeURIComponent(ref.relativePath));
        assert(response.ok, "matched evidence read failed: " + ref.relativePath);
        const bytes = new Uint8Array(await response.arrayBuffer());
        assert("sha256:" + createHash("sha256").update(bytes).digest("hex") === ref.sha256,
          "matched evidence hash differs: " + ref.relativePath);
        return bytes;
      };
      const readJson = async (run: Run, ref: { relativePath: string; sha256: string }) =>
        JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await readEvidence(run, ref))) as unknown;
      for (const item of seed.items) {
        const current = WorkItemSchema.parse(await json("GET", workPath(item.work.id)));
        const signoff = SignoffPackageSchema.parse(await json("GET", workPath(item.work.id) + "/signoff-package"));
        assert(canonicalJson(current) === canonicalJson(item.work) &&
          canonicalJson(signoff) === canonicalJson(item.signoff) &&
          canonicalJson(await runs(current)) === canonicalJson(item.history) &&
          ApprovalSchema.array().parse(await json("GET", workPath(current.id) + "/approvals")).length === 0,
          "restored pre-signoff authority or history differs");
      }
      assert(daemon.coordinator.activeProviders.size === 0 && daemon.coordinator.executionDrives.size === 0,
        "restored seed has active execution");
      // Inspect each open round before the next scheduler decision can verify it.
      const coordinator: typeof import("../src/daemon/coordinator.ts") =
        await import(installed("src/daemon/coordinator.ts"));
      await wait("idle matched scheduler", async () => {
        try {
          coordinator.pauseCoordinatorScheduler(daemon.coordinator);
          return true;
        } catch (error) {
          if (error instanceof TypeError && error.message === "TICK_ALREADY_ACTIVE") return null;
          throw error;
        }
      });
      const signed: { work: WorkItem; approval: Approval; tasks: readonly ExecutionTask[]; closure: readonly ArtifactRef[] }[] = [];
      for (const item of seed.items) {
        const approval = ApprovalSchema.parse(await json("POST", workPath(item.work.id) + "/signoff", {
          expectedPackageHash: item.signoff.packageHash, approvedBy: "certification operator",
        }));
        const tasks = ExecutionTaskSchema.array().parse(await json("GET", workPath(item.work.id) + "/tasks"));
        const closure = ArtifactRefSchema.array().parse(await json("GET", workPath(item.work.id) + "/approvals/" + approval.id + "/artifacts"));
        assert(approval.baselineCommit === item.signoff.baselineCommit && approval.packageHash === item.signoff.packageHash &&
          tasks.length === 2 && item.keys.every(key => tasks.some(task => task.scope.length === 1 &&
            task.scope[0] === taskPath(key) && canonicalJson(task.changeSurface) === canonicalJson([taskPath(key)]) &&
            task.dependsOn.length === 0 && task.acceptanceRefs.includes(taskRef(key)) &&
            task.gateIds.includes("test-" + key))) &&
          item.keys.every(key => closure.some(artifact => artifact.repositoryPath === taskDoc(key) && artifact.role === "GOVERNANCE")),
          "signed matched workload differs from seed");
        signed.push({ work: item.work, approval, tasks, closure });
      }
      const expectedCapacity = qualificationArmsForCase(caseId).find(arm => arm.id === matchedArmId)?.variant === "S4" ? 4 : 1;
      const observationsByRun = new Map<string, { drive: ReturnType<typeof launchRegistered>; registration: z.infer<typeof driveRegistrationSchema>; readback: z.infer<typeof driveSessionReadbackSchema>; admitted: OpenCodeModelRef }>();
      const actualRuns = async () => (await Promise.all(signed.map(async owner =>
        (await runs(owner.work)).filter(run => run.executionTaskId !== null).map(run => ({ owner, run }))))).flat();
      const registerRun = async ({ owner, run }: Awaited<ReturnType<typeof actualRuns>>[number], hold: boolean) => {
        const task = owner.tasks.find(value => value.id === run.executionTaskId);
        assert(task !== undefined && (run.role === "BUILDER" || run.role === "REVIEWER"),
          "unexpected matched execution owner/role");
        const path = task.scope[0]!;
        const steps = run.role === "BUILDER" ? [
          { tool: "read", input: { path }, required: ["export const value = 1;"], forbidden: [] },
          { tool: "edit", input: { path, oldString: "export const value = 1;", newString: "export const value = 2;" }, required: ["Edited"], forbidden: [] },
        ] : [
          { tool: "read", input: { path }, required: ["export const value = 2;"], forbidden: [] },
        ];
        const drive = launchRegistered({
          role: run.role, task, prompt: "Order execution role: " + run.role,
          requiredContext: [productMarker], forbiddenContext: [dependencyMarker], steps,
          finalEvents: run.role === "BUILDER" ?
            [{ tag: "AGENT_MESSAGE_FINAL", text: "Exact isolated source correction complete.", evidence: [] }] :
            [{ tag: "REVIEW_PASSED", minimumChange: "MINIMUM_SUFFICIENT", minimumChangeSummary: null, evidence: [] }],
        });
        const proof = await drive.register(run, owner.approval.id, hold);
        observationsByRun.set(run.id, { drive, ...proof });
        return { run, drive, ...proof };
      };
      const dispatch = async () => {
        const tick = await request("POST", "/api/tick", {}, { Authorization: "Bearer " + token });
        assert(tick.ok, "matched execution admission failed: " + await tick.text());
      };
      await dispatch();
      const first = await wait("matched initial admitted builders", async () => {
        const active = (await actualRuns()).filter(row => row.run.status === "RUNNING");
        assert(active.length <= expectedCapacity && active.every(row => row.run.role === "BUILDER"),
          "initial execution capacity or role differs");
        return active.length === expectedCapacity ? active : null;
      }, 150_000);
      const held = await Promise.all(first.map(row => registerRun(row, true)));
      const barrier = held.map(row => ({ registration: row.registration, readback: row.readback,
        observed: driveHeldRequestSchema.parse(JSON.parse(readFileSync(join(row.drive.dir, "request-held.json"), "utf8"))) }));
      assert(new Set(held.map(row => row.readback.sessionId)).size === expectedCapacity &&
        new Set(held.map(row => row.readback.workspacePath)).size === expectedCapacity &&
        Number(daemon.coordinator.executionDrives.size) === expectedCapacity &&
        (await actualRuns()).filter(row => row.run.status === "RUNNING").length === expectedCapacity,
        "matched live request barrier did not prove distinct in-flight task owners");
      for (const row of held) row.drive.release();
      await Promise.all(held.map(row => settle(row.drive)));
      const { toProjectMethod }: typeof import("../src/daemon/instruction-binding.ts") =
        await import(installed("src/daemon/instruction-binding.ts"));
      const inspectOwner = async (owner: typeof signed[number], historyRows: Awaited<ReturnType<typeof actualRuns>>) => {
        const taskProofs = [];
        const qaBase = workPath(owner.work.id) + "/approvals/" + owner.approval.id;
        const history = CandidateReviewEventSchema.array().parse(await json("GET", qaBase + "/qa-events"));
        const opened = history.find(event => event.event.tag === "OPENED");
        assert(opened?.event.tag === "OPENED", "matched acceptance membership was not opened");
        for (const task of owner.tasks) {
          const key = taskKeys.find(key => task.scope[0] === taskPath(key));
          assert(key !== undefined, "foreign matched task scope");
          const taskRuns = historyRows.filter(row => row.run.executionTaskId === task.id).map(row => row.run);
          assert(taskRuns.length === 2 && taskRuns.every(run => run.status === "COMPLETED"),
            "matched task must have a completed Builder and independent Reviewer");
          const builder = taskRuns.find(run => run.role === "BUILDER");
          const reviewer = taskRuns.find(run => run.role === "REVIEWER");
          assert(builder !== undefined && reviewer !== undefined, "matched task roles absent");
          const builderEvents = await events(builder), reviewerEvents = await events(reviewer);
          const patchEvent = builderEvents.find(event => event.event.tag === "CANDIDATE_STATE_RECORDED");
          const member = reviewerEvents.find(event => event.event.tag === "CANDIDATE_RECORDED");
          assert(patchEvent?.event.tag === "CANDIDATE_STATE_RECORDED" && member?.event.tag === "CANDIDATE_RECORDED" &&
            reviewer.triggerEventId === patchEvent.id &&
            canonicalJson(patchEvent.event.changedPaths) === canonicalJson([taskPath(key)]),
            "matched candidate/Reviewer lineage or patch scope differs");
          await readEvidence(builder, patchEvent.event.patch);
          const validations = member.event.validationEventIds.map(id =>
            reviewerEvents.find(event => event.id === id)?.event);
          assert(canonicalJson(validations.map(event => event?.tag === "VALIDATION_PASSED" ? event.stage : null)) ===
            canonicalJson(["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7"]),
            "matched independent validation evidence incomplete");
          for (const gate of [...task.gateIds, "architecture"]) assert(reviewerEvents.some(event =>
            event.event.tag === "GATE_PASSED" && event.event.gateId === gate), "matched required gate missing: " + gate);
          const copyCommand = {
            expectedCandidateHash: opened.event.candidateHash,
            expectedReviewSequence: opened.sequence, taskId: task.id, candidateEventId: member.id,
          };
          // A completed execution drive does not imply that the scheduler's
          // independent source-reconciliation mutation has released this owner.
          // Retry only its explicit pre-admission refusal, with unchanged QA
          // identity. Every other conflict or error must fail the proof.
          const copy = await wait("matched exact QA test-copy admission " + task.id, async () => {
            if (daemon.coordinator.operatorMutations.has(owner.work.id)) return null;
            const response = await request("POST", qaBase + "/qa/prepare-test-copy", copyCommand);
            if (response.status === 200) return z.string().parse(await response.json());
            const body = await response.text();
            if (response.status === 409) {
              const conflict = z.object({
                code: z.string(), message: z.string(),
                sourceDiagnostic: z.null(), staleAuthorityOwner: z.null(),
              }).safeParse(JSON.parse(body));
              if (conflict.success && conflict.data.code === "CURRENT_STATE_CONFLICT" &&
                  conflict.data.message === "WORKITEM_MUTATION_IN_PROGRESS") return null;
            }
            throw new Error("matched exact QA test-copy returned " + response.status + ": " + body);
          });
          assert(repositoryRoots.every(root => copy !== root) && taskKeys.every(other =>
            readFileSync(join(copy, taskPath(other)), "utf8") === "export const value = " + (key === other ? 2 : 1) + ";\n" &&
            repositoryRoots.every(root => readFileSync(join(root, taskPath(other)), "utf8") === "export const value = 1;\n")),
            "matched isolated candidate replay differs or canonical baseline mutated");
          const evidenceOf = (rows: readonly RunEvent[]) => rows.flatMap(event =>
            event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" ? event.event.evidence : []);
          const rootBinding = evidenceOf(builderEvents).find(ref => ref.relativePath === "instructions/binding.json");
          assert(rootBinding !== undefined, "matched Builder has no retained instruction binding");
          const binding = InstructionBindingV3Schema.parse(await readJson(builder, rootBinding));
          assert(binding.runId === builder.id && binding.workItemId === owner.work.id &&
            binding.executionTaskId === task.id && binding.approvalId === owner.approval.id &&
            binding.configurationSha256 === configurationSha256, "matched instruction binding custody differs");
          const roleProofs = [];
          for (const [run, runEvents] of [[builder, builderEvents], [reviewer, reviewerEvents]] as const) {
            const evidence = evidenceOf(runEvents);
            const preparedRequest = evidence.find(ref => ref.relativePath.endsWith("/prepared.json"));
            const submittedRequest = evidence.find(ref => ref.relativePath.endsWith("/submitted.json"));
            assert(preparedRequest !== undefined && submittedRequest !== undefined, "matched provider evidence absent");
            const prepared = ProviderPreparedRequestSchema.parse(await readJson(run, preparedRequest));
            const submitted = ProviderSubmissionSchema.parse(await readJson(run, submittedRequest));
            const received = observationsByRun.get(run.id);
            assert(received !== undefined && received.readback.lineage.runId === run.id &&
              (run.providerSessionId === null || run.providerSessionId === received.readback.sessionId),
              "matched independent session readback differs for " + run.id);
            assert(prepared.version === 2 && prepared.kind === "PRODUCTIVE" && prepared.runId === run.id &&
              prepared.rootRunId === builder.id && prepared.bindingSha256 === rootBinding.sha256 &&
              prepared.providerSessionId === received.readback.sessionId &&
              submitted.version === 2 && submitted.runId === run.id &&
              submitted.promptId === prepared.promptId && submitted.status === "CONFIRMED" &&
              submitted.preparedSha256 === preparedRequest.sha256,
              "matched prepared/submitted/binding lineage differs");
            assert(canonicalJson(received.admitted) === canonicalJson(prepared.admittedModel),
              "matched independently admitted model differs");
            const trace = readFileSync(join(received.drive.dir, "request-observations.jsonl"), "utf8").trim().split("\n").filter(Boolean)
              .map(line => JSON.parse(line) as Record<string, unknown>);
            const registered = trace.filter(row => row.kind === "registration");
            const correlated = trace.filter(row => row.kind === "session-correlation");
            assert(registered.length === 1 && canonicalJson(registered[0]!.registration) === canonicalJson(received.registration) &&
              correlated.length === 1 && correlated[0]!.sessionId === received.readback.sessionId &&
              canonicalJson(correlated[0]!.lineage) === canonicalJson(received.readback.lineage) &&
              trace.filter(row => row.kind === "settlement").length === 1, "controller registration/settlement lineage differs");
            const controllerObserved = selectDrivePromptObservation(trace, prepared.request.sha256, prepared.admittedModel);
            const requestText = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await readEvidence(run, prepared.request));
            const method = binding.methods.find(value => value.stage === "EXECUTION" && value.role === run.role && !value.qa);
            assert(method !== undefined && requestText.includes(renderInstructionMethod(method).trimEnd()), "retained method bytes not consumed");
            const resolveMethod = (configuration: AgentInstructionsConfigV3) => toProjectMethod(selectProjectEffectiveMethod({
              config: configuration, kind: method.kind, stage: method.stage, role: method.role, qa: method.qa,
              projectId: ProjectIdSchema.parse(owner.work.projectId),
              repositoryRoot: AbsoluteDirectoryPathSchema.parse(owner.work.repositoryRoot),
              concernIds: task.concernIds ?? [],
              sha256Text: (value: string) => Sha256Schema.parse(hash(value)),
            }).method, owner.work, task.concernIds ?? []);
            assert(canonicalJson(method) === canonicalJson(resolveMethod(effectiveConfig)), "retained method differs from Settings");
            const selected = resolveMethod(selectedConfig);
            const identity = (skill: { id: string; sha256: string }) => skill.id + ":" + skill.sha256;
            const applicable = new Set(selected.skills.map(identity));
            const actual = method.skills.map(identity);
            const selectedMethodRefs = actual.filter(value => applicable.has(value));
            const extraMethodRefs = actual.filter(value => !applicable.has(value));
            if (caseId === "PV-METHODS") assert(selectedMethodRefs.length === applicable.size,
              "matched broad method lost applicable material");
            const projectAuthority = owner.closure.filter(artifact => artifact.role === "GOVERNANCE" && artifact.orderSource === undefined)
              .map(artifact => {
                const bytes = Bun.spawnSync(["git", "show", owner.approval.baselineCommit + ":" + artifact.repositoryPath], { cwd: owner.work.repositoryRoot });
                assert(bytes.exitCode === 0 && "sha256:" + createHash("sha256").update(bytes.stdout).digest("hex") === artifact.sha256,
                  "signed project authority bytes differ");
                const header = "--- " + artifact.repositoryPath + " [" + artifact.role + "/" + (artifact.authorityLayer ?? "none") + "] ---\n";
                const first = requestText.indexOf(header);
                const included = first !== -1;
                assert(!included || (first === requestText.lastIndexOf(header) && requestText.startsWith(header +
                  new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.stdout), first)),
                  "ambiguous or altered rendered project authority");
                return { artifact, included };
              });
            assert(projectAuthority.some(row => row.artifact.repositoryPath === taskDoc(key) && row.included) &&
              projectAuthority.some(row => row.artifact.repositoryPath === "docs/product.md" && row.included) &&
              owner.tasks.filter(other => other.id !== task.id).every(other => {
                const sibling = taskKeys.find(key => other.scope[0] === taskPath(key));
                return sibling !== undefined && projectAuthority.some(row => row.artifact.repositoryPath === taskDoc(sibling) &&
                  row.included === (matchedArmId === "A1"));
              }), "matched own/sibling project authority selection differs");
            roleProofs.push({ run, events: runEvents, preparedRequest, submittedRequest, request: prepared.request,
              controllerObserved, registration: received.registration, readback: received.readback,
              model: prepared.admittedModel, method: hash(renderInstructionMethod(method)),
              projectAuthority, selectedMethodRefs, extraMethodRefs });
          }
          taskProofs.push({ key, task, approval: owner.approval, closure: owner.closure, roles: roleProofs,
            acceptance: { history, opened, member }, patch: { sha256: patchEvent.event.patch.sha256, changedPaths: patchEvent.event.changedPaths } });
        }
        return taskProofs;
      };
      const taskProofs: Awaited<ReturnType<typeof inspectOwner>> = [];
      const inspected = new Set<WorkItem["id"]>();
      await wait("matched task execution and Acceptance readiness", async () => {
        const rows = await actualRuns();
        assert(rows.every(row => !["FAILED", "BLOCKED", "CANCELLED"].includes(row.run.status)),
          "matched execution failed: " + JSON.stringify(rows.map(row => row.run)));
        const pending = rows.filter(row => row.run.status === "RUNNING" && !observationsByRun.has(row.run.id));
        if (pending.length > 0) {
          const registered = await Promise.all(pending.map(row => registerRun(row, false)));
          await Promise.all(registered.map(row => settle(row.drive)));
        }
        if (daemon.coordinator.executionDrives.size !== 0) return null;
        const current = await Promise.all(signed.map(owner => json("GET", workPath(owner.work.id)).then(value => WorkItemSchema.parse(value))));
        for (const owner of signed) {
          const work = current.find(row => row.id === owner.work.id);
          if (work?.stage !== "AWAITING_ACCEPTANCE" || inspected.has(work.id)) continue;
          taskProofs.push(...await inspectOwner(owner, await actualRuns()));
          inspected.add(work.id);
        }
        if (current.every(work => work.stage === "COMPLETE" && work.outcome === "CANDIDATE_DONE")) {
          assert(inspected.size === signed.length, "matched settlement bypassed an inspection");
          return true;
        }
        await dispatch();
        return null;
      }, 480_000);
      const historyRows = await actualRuns();
      // The terminal Run's mutable session pointer can be retired by
      // publication. Use the independently observed live admission, already
      // correlated to the persisted Run in register(), not a terminal pointer.
      const executionIntervals = historyRows.map(({ run }) => {
        const observed = observationsByRun.get(run.id);
        assert(observed !== undefined && observed.readback.lineage.runId === run.id &&
          (run.providerSessionId === null || run.providerSessionId === observed.readback.sessionId),
          "matched interval lacks exact admitted session for " + run.id);
        return executionIntervalSchema.parse({
          runId: run.id, workItemId: run.workItemId, taskId: run.executionTaskId,
          providerSessionId: observed.readback.sessionId, startedAt: run.startedAt, endedAt: run.endedAt,
        });
      });
      const inFlightTasks = requireMatchedCapacityWorkload(executionIntervals);
      assert(inFlightTasks === expectedCapacity && observationsByRun.size === historyRows.length,
        "matched settled workload or observed overlap differs");
      assert(children.size === 0 && daemon.coordinator.activeProviders.size === 0 &&
        daemon.coordinator.activeProviderDrains.size === 0 && daemon.coordinator.executionDrives.size === 0 &&
        seed.items.every(item => command(item.work.repositoryRoot, ["git", "rev-parse", "HEAD"]) === item.signoff.baselineCommit),
        "matched arm did not settle cleanly");
      throw new CaseScopeComplete({ matchedArm: {
        id: matchedArmId, candidate, readiness, setupExit, ignoredStillExists: existsSync(join(target, ignored)),
        seed, configurationSha256, tasks: taskProofs, barrier, executionIntervals, inFlightTasks,
      } });
    }
    // F06 (D06): each identity owns one bounded, case-local Settings/Run/provider
    // journey. The producer reads the exact packaged daemon's persisted evidence;
    // it never manufactures a binding, session, request hash or model tuple.
    if (caseScope === "model") {
      const projectInstructionRead = async () =>
        z
          .object({
            configuration: AgentInstructionsConfigV3Schema,
            sha256: Sha256Schema,
            modelReadiness: z.unknown().optional(),
          })
          .passthrough()
          .parse(
            await json(
              "GET",
              "/api/settings/agent-instructions?projectId=" +
                encodeURIComponent(project) +
                "&repositoryRoot=" +
                encodeURIComponent(target),
            ),
          );
      type ProjectAssignmentModel = AgentInstructionsConfigV3["projectSettings"][number]["assignmentModels"][number];
      const sameAssignmentKey = (
        left: { kind: string; stage: string; role: string; qa: boolean },
        right: { kind: string; stage: string; role: string; qa: boolean },
      ): boolean =>
        left.kind === right.kind &&
        left.stage === right.stage &&
        left.role === right.role &&
        left.qa === right.qa;
      const projectAssignmentModels = (
        configuration: AgentInstructionsConfigV3,
        entries: readonly ProjectAssignmentModel[],
      ): AgentInstructionsConfigV3 => {
        const row = configuration.projectSettings.find(
          (settings) => settings.projectId === certifiedProjectId && settings.repositoryRoot === target,
        );
        assert(row !== undefined, "F06 Project model row is absent from productive Settings");
        return withProjectRow(configuration, {
          ...row,
          assignmentModels: [
            ...row.assignmentModels.filter(
              (existing) => !entries.some((entry) => sameAssignmentKey(existing, entry)),
            ),
            ...entries,
          ],
        });
      };
      if (caseId !== "F06-SELECT") {
        const modelInstructionRead = projectInstructionRead;
        const assignmentKey = {
          kind: "CHANGE",
          stage: "R1",
          role: "STAGE",
          qa: false,
        } as const;
        const defaultModel = OpenCodeModelRefSchema.parse(
          projectModelRow(state).defaultModel,
        );
        const availableModels = OpenCodeModelRefSchema.array().parse(
          await json("GET", "/api/settings/models"),
        );
        // Drive admits only the controlled simulation provider. Prefer that
        // provider's bundled alternate over a real-provider catalog entry,
        // whose network destination the controlled request cannot reach.
        const alternateModel =
          availableModels.find(
            (value) =>
              value.providerID === defaultModel.providerID &&
              value.id !== defaultModel.id,
          ) ??
          availableModels.find(
            (value) =>
              value.providerID !== defaultModel.providerID ||
              value.id !== defaultModel.id,
          ) ?? defaultModel;
        assert(
          availableModels.some(
            (value) =>
              value.providerID === alternateModel.providerID &&
              value.id === alternateModel.id,
          ),
          "F06 alternate model was not observed in the pinned OpenCode catalog",
        );
        const keyMatches = (value: Record<string, unknown>) =>
          value.kind === assignmentKey.kind &&
          value.stage === assignmentKey.stage &&
          value.role === assignmentKey.role &&
          value.qa === assignmentKey.qa;
        const saveAssignment = async (model: OpenCodeModelRef) => {
          const current = await modelInstructionRead();
          const document = current.configuration;
          assert(
            document.assignments.some(keyMatches),
            "F06 selected assignment is absent from packaged configuration",
          );
          const response = await request(
            "PUT",
            "/api/settings/agent-instructions",
            {
              configuration: projectAssignmentModels(document, [{ ...assignmentKey, model }]),
              expectedSha256: current.sha256,
            },
          );
          if (response.status !== 200)
            throw new Error(
              "F06 assignment Save failed: " + (await response.text()),
            );
          return modelInstructionRead();
        };
        const refAt = (history: readonly RunEvent[], path: string) =>
          history
            .flatMap((event) =>
              event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
                ? event.event.evidence
                : [],
            )
            .find((ref) => ref.relativePath === path);
        const evidenceBytes = async (
          run: Run,
          ref: { relativePath: string; sha256: string },
        ) => {
          const response = await request(
            "GET",
            "/api/runs/" +
              run.id +
              "/evidence?path=" +
              encodeURIComponent(ref.relativePath),
          );
          if (!response.ok)
            throw new Error("F06 evidence read failed: " + ref.relativePath);
          const bytes = new Uint8Array(await response.arrayBuffer());
          assert(
            "sha256:" + createHash("sha256").update(bytes).digest("hex") ===
              ref.sha256,
            "F06 evidence hash mismatch: " + ref.relativePath,
          );
          return bytes;
        };
        const readEvidenceJson = async (
          run: Run,
          ref: { relativePath: string; sha256: string },
        ) =>
          JSON.parse(
            new TextDecoder().decode(await evidenceBytes(run, ref)),
          ) as Record<string, unknown>;
        const driveObservations = (drive: { dir: string }) =>
          readFileSync(join(drive.dir, "request-observations.jsonl"), "utf8")
            .trim()
            .split("\n")
            .filter(Boolean)
            .map((line) =>
              z
                .record(z.string(), z.unknown())
                .parse(JSON.parse(line)),
            );
        const bindingFor = async (run: Run) => {
          const history = await events(run);
          const bindingRef = refAt(history, "instructions/binding.json");
          const referenceRef = refAt(
            history,
            "instructions/binding-reference.json",
          );
          const bindingEvent = history.find(
            (event) =>
              event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" &&
              event.event.evidence.some(
                (ref) => ref.relativePath === "instructions/binding.json",
              ),
          );
          if (bindingRef !== undefined) {
            const value = z
              .object({
                version: z.literal(3),
                configurationSha256: Sha256Schema,
                projectId: ProjectIdSchema,
                repositoryRoot: AbsoluteDirectoryPathSchema,
                methods: z.array(
                  z.object({
                    kind: z.string(),
                    stage: z.string(),
                    role: z.string(),
                    qa: z.boolean(),
                    model: OpenCodeModelRefSchema,
                    modelOrigin: z.enum([
                      "ASSIGNMENT",
                      "INHERITED",
                      "PROJECT_ASSIGNMENT",
                      "PROJECT_DEFAULT",
                    ]),
                  }).passthrough(),
                ),
              })
              .passthrough()
              .parse(await readEvidenceJson(run, bindingRef));
            const method =
              value.methods.find(
                (row) =>
                  row.kind === assignmentKey.kind &&
                  row.stage === assignmentKey.stage &&
                  row.role === assignmentKey.role &&
                  row.qa === assignmentKey.qa,
              ) ?? value.methods[0];
            if (method === undefined)
              throw new Error("F06 binding has no selected method");
            return {
              run,
              history,
              key: {
                kind: method.kind,
                stage: method.stage,
                role: method.role,
                qa: method.qa,
              },
              effective: {
                model: method.model,
                origin:
                  method.modelOrigin === "ASSIGNMENT" || method.modelOrigin === "PROJECT_ASSIGNMENT"
                    ? "assignment"
                    : ("inherited" as const),
              },
              method: hash(canonicalJson(method)),
              configurationSha256: value.configurationSha256,
              projectId: value.projectId,
              repositoryRoot: value.repositoryRoot,
              bindingEventId: bindingEvent?.id ?? bindingRef.relativePath,
              bindingRef,
            };
          }
          if (referenceRef === undefined)
            throw new Error(
              "F06 Run has no binding or retained binding reference",
            );
          const reference = z
            .object({
              rootRunId: z.string(),
              model: OpenCodeModelRefSchema,
              modelOrigin: z.string(),
            })
            .passthrough()
            .parse(await readEvidenceJson(run, referenceRef));
          return {
            run,
            history,
            key: assignmentKey,
            effective: {
              model: reference.model,
              origin:
                reference.modelOrigin.includes("ASSIGNMENT") ||
                reference.modelOrigin.includes("PROVEN")
                  ? "assignment"
                  : ("inherited" as const),
            },
            method: hash(
              new TextDecoder().decode(await evidenceBytes(run, referenceRef)),
            ),
            configurationSha256: null,
            projectId: null,
            repositoryRoot: null,
            bindingEventId: reference.rootRunId,
            bindingRef: referenceRef,
          };
        };
        const observedRun = (
          binding: Awaited<ReturnType<typeof bindingFor>>,
        ) => ({
          run: binding.run,
          events: binding.history,
          method: binding.method,
          model: binding.effective.model,
          origin: binding.effective.origin,
          providerSessionId: binding.run.providerSessionId,
        });
        const waitingScenario = (
          expectedModel: OpenCodeModelRef,
          continuations: unknown[] = [],
        ): Record<string, unknown> => ({
          prompt: "Order lifecycle stage: R1",
          requiredContext: [sourceMarker],
          forbiddenContext: [dependencyMarker],
          steps: [],
          finalEvents: [
            {
              tag: "HUMAN_INPUT_REQUESTED",
              category: "INFORMATION",
              question: "Confirm the exact F06 model binding.",
            },
          ],
          continuations,
          expectedModel,
        });
        const runWaiting = async (
          title: string,
          expectedModel: OpenCodeModelRef,
          scenario = waitingScenario(expectedModel),
        ) => {
          const item = await create(title),
            drive = launchRegistered(scenario);
          const run = await begin(item);
          await drive.register(run, null);
          const waiting = await waitRun(item, run, "WAITING_FOR_INPUT");
          await settle(drive);
          return { item, run: waiting, history: await events(waiting), drive };
        };
        const continueWaiting = async (
          item: WorkItem,
          predecessor: Run,
          expectedModel: OpenCodeModelRef,
        ) => {
          const drive = launchRegistered(waitingScenario(expectedModel));
          const run = await begin(item, {
            mode: "INTERACTIVE",
            continueFromRunId: predecessor.id,
            expectedAdoptedArtifactRefId: null,
          });
          await drive.register(run, null);
          const waiting = await waitRun(item, run, "WAITING_FOR_INPUT");
          await settle(drive);
          return { item, run: waiting, history: await events(waiting), drive };
        };
        const cancelWaiting = async (run: Run) => {
          const cancelled = RunSchema.parse(
            await json("POST", "/api/runs/" + run.id + "/cancel", {}),
          );
          assert(
            cancelled.status === "CANCELLED" || cancelled.status === "FAILED",
            "F06 waiting Run did not settle",
          );
        };
        const reconnect = async () => {
          const token = runtime.loadDaemonToken(state);
          const minted = await fetch(base + "/api/auth/connect-token", {
            method: "POST",
            headers: {
              Authorization: "Bearer " + token,
              Origin: base,
              "Content-Type": "application/json",
            },
            body: "{}",
          });
          assert(
            minted.status === 200,
            "F06 daemon restart token admission failed",
          );
          const value = z
            .object({ token: z.string() })
            .parse(await minted.json());
          const connected = await fetch(
            base + "/connect?token=" + encodeURIComponent(value.token),
            { redirect: "manual" },
          );
          assert(
            connected.status === 303,
            "F06 daemon restart browser session failed",
          );
          cookie = connected.headers.get("set-cookie")?.split(";")[0] ?? "";
        };
        if (caseId === "F06-RETAIN") {
          await saveAssignment(alternateModel);
          const rootScenario = waitingScenario(alternateModel, [
            {
              prompt: '"tag":"HUMAN_INPUT_RECEIVED","text":"checkpoint the retained model."',
              requiredContext: [sourceMarker],
              forbiddenContext: [dependencyMarker],
              steps: [],
              finalEvents: [
                {
                  tag: "HUMAN_INPUT_REQUESTED",
                  category: "INFORMATION",
                  question: "Confirm the retained checkpoint.",
                },
              ],
            },
          ]);
          const rootItem = await create("F06 retained root"),
            rootDrive = launchRegistered(rootScenario);
          const rootStarted = await begin(rootItem);
          await rootDrive.register(rootStarted, null);
          const rootWaiting = await waitRun(
            rootItem,
            rootStarted,
            "WAITING_FOR_INPUT",
          );
          const rootQuestion = await waitEvent(
            rootItem,
            rootWaiting,
            "HUMAN_INPUT_REQUESTED",
          );
          await input(
            rootWaiting,
            "checkpoint the retained model.",
            rootQuestion.id,
          );
          await settle(rootDrive);
          const root = {
            item: rootItem,
            run: await currentRun(rootItem, rootWaiting),
            history: await events(rootWaiting),
            drive: rootDrive,
          };
          const rootBinding = await bindingFor(root.run);
          assert(
            rootBinding.configurationSha256 !== null &&
              rootBinding.projectId === rootItem.projectId &&
              rootBinding.repositoryRoot === rootItem.repositoryRoot,
            "new STAGE root has no exact Project-qualified selection",
          );
          const retained = [
            { kind: "ROLE", binding: rootBinding },
            { kind: "CHECKPOINT", binding: rootBinding },
          ];
          // A linked continuation must inherit a settled question from a live predecessor.
          let predecessor = root.run;
          const sourcePath = join(target, "src/value.ts");
          const source = readFileSync(sourcePath, "utf8");
          for (const kind of ["RETRY", "QA", "RESTART"] as const) {
            let next: Run;
            if (kind === "RESTART") {
              await daemon.stop();
              const drive = launchRegistered(waitingScenario(alternateModel));
              daemon = await server.startOrderDaemon(env);
              await reconnect();
              const linked = await wait("F06 restart continuation", async () => {
                const latest = (await runs(rootItem)).at(-1);
                return latest && latest.id !== predecessor.id ? latest : null;
              });
              await drive.register(linked, null);
              next = await waitRun(rootItem, linked, "WAITING_FOR_INPUT");
              await settle(drive);
            } else {
              // Changing tracked material makes the current session stale without cancelling the question.
              writeFileSync(sourcePath, kind === "RETRY" ? source + "// F06 retry\n" : source);
              next = (await continueWaiting(rootItem, predecessor, alternateModel)).run;
            }
            const bound = await bindingFor(next);
            const start = bound.history[0]?.event;
            assert(start?.tag === "STAGE_STARTED" && start.continuedFromRunId === predecessor.id,
              "F06 successor lost its exact predecessor");
            assert(
              bound.run.id !== rootBinding.run.id &&
                bound.bindingRef.sha256 !== rootBinding.bindingRef.sha256 &&
                bound.bindingEventId !== rootBinding.bindingEventId &&
                bound.configurationSha256 === rootBinding.configurationSha256 &&
                bound.projectId === rootBinding.projectId &&
                bound.repositoryRoot === rootBinding.repositoryRoot &&
                bound.method === rootBinding.method &&
                canonicalJson(bound.effective) === canonicalJson(rootBinding.effective),
              "linked STAGE selection or root custody changed across " + kind,
            );
            retained.push({ kind, binding: bound });
            predecessor = next;
          }
          await cancelWaiting(predecessor);
          const rootBytes = await evidenceBytes(
            root.run,
            rootBinding.bindingRef,
          );
          const before = await modelInstructionRead();
          const afterSave = await saveAssignment(defaultModel);
          const afterBytes = await evidenceBytes(
            root.run,
            rootBinding.bindingRef,
          );
          assert(
            JSON.stringify(rootBytes) === JSON.stringify(afterBytes),
            "Settings Save rewrote retained binding evidence",
          );
          const fresh = await runWaiting(
            "F06 retained new chain",
            defaultModel,
          );
          const freshBinding = await bindingFor(fresh.run);
          await cancelWaiting(fresh.run);
          assert(
            afterSave.sha256 !== before.sha256 &&
              freshBinding.effective.origin === "assignment" &&
              JSON.stringify(freshBinding.effective.model) ===
                JSON.stringify(defaultModel),
            "new chain did not bind the post-Save assignment model",
          );
          stopAt("model", {
            candidate,
            readiness,
            setupExit,
            ignoredStillExists: existsSync(join(target, ignored)),
            modelRetentionProof: {
              root: {
                runId: root.run.id,
                key: rootBinding.key,
                effective: rootBinding.effective,
                bindingEventId: rootBinding.bindingEventId,
                bindingSha256: rootBinding.bindingRef.sha256,
                configurationSha256: rootBinding.configurationSha256,
                projectId: rootBinding.projectId,
                repositoryRoot: rootBinding.repositoryRoot,
                methodSha256: rootBinding.method,
                observed: observedRun(rootBinding),
              },
              retained: retained.map((row) => ({
                kind: row.kind,
                runId: row.binding.run.id,
                key: row.binding.key,
                effective: row.binding.effective,
                bindingEventId: row.binding.bindingEventId,
                rootRunId: row.binding.run.id,
                bindingSha256: row.binding.bindingRef.sha256,
                configurationSha256: row.binding.configurationSha256,
                projectId: row.binding.projectId,
                repositoryRoot: row.binding.repositoryRoot,
                methodSha256: row.binding.method,
                observed: observedRun(row.binding),
              })),
              afterEdit: {
                editedModel: defaultModel,
              retainedUnchanged: retained.every(
                (row) =>
                  JSON.stringify(row.binding.effective) ===
                  JSON.stringify(rootBinding.effective),
              ),
                newChain: freshBinding.effective,
                newChainRunId: fresh.run.id,
                observed: observedRun(freshBinding),
              },
            },
          });
        }
        if (caseId === "F06-ADMIT") {
          await saveAssignment(alternateModel);
          const matched = await runWaiting(
            "F06 admitted model",
            alternateModel,
          );
          const bound = await bindingFor(matched.run);
          const observations = driveObservations(matched.drive);
          const matchedRequests = observations.filter(
            (observation) => observation.kind === "request",
          );
          assert(
            matchedRequests.length > 0,
            "F06 admitted model produced no provider request observation",
          );
          const matchedRequest = z
            .object({
              kind: z.literal("request"),
              receivedModel: OpenCodeModelRefSchema,
            })
            .passthrough()
            .parse(matchedRequests[0]);
          assert(
            JSON.stringify(matchedRequest.receivedModel) ===
              JSON.stringify(bound.effective.model),
            "provider readback model differs from the retained binding",
          );
          await cancelWaiting(matched.run);
          const mismatchRetained = bound.effective;
          const mismatchRead = await saveAssignment(defaultModel);
          const mismatchReadiness = z
            .object({
              assignments: z.array(z.record(z.string(), z.unknown())),
            })
            .parse(mismatchRead.modelReadiness);
          const mismatchAssignment = mismatchReadiness.assignments.find(
            keyMatches,
          );
          assert(
            mismatchAssignment !== undefined &&
              mismatchAssignment.selectedModel !== null &&
              mismatchAssignment.origin !== "MISSING",
            "F06 mismatch assignment was not observed after Save",
          );
          const mismatchAdmitted = OpenCodeModelRefSchema.parse(
            mismatchAssignment.selectedModel,
          );
          const mismatchItem = await create("F06 mismatched admission");
          const mismatchName = "case-" + crypto.randomUUID(),
            mismatchDir = join(harness, mismatchName);
          mkdirSync(mismatchDir);
          writeFileSync(join(mismatchDir, "binding-failure"), "fault\n");
          writeFileSync(join(harness, "active-case"), mismatchName + "\n");
          const mismatchRun = await begin(mismatchItem);
          const failed = await waitRun(mismatchItem, mismatchRun, "FAILED");
          const mismatchEvents = await events(mismatchRun);
          const mismatchFailureIndex = mismatchEvents.findIndex(
            (event) => event.event.tag === "PROVIDER_FAILED",
          );
          assert(
            mismatchFailureIndex >= 0,
            "model mismatch lacked provider failure",
          );
          const mismatchFailure = mismatchEvents[mismatchFailureIndex]!;
          const mismatchObservations = existsSync(
            join(mismatchDir, "request-observations.jsonl"),
          )
            ? driveObservations({ dir: mismatchDir })
            : [];
          const mismatchEvidence = mismatchEvents.flatMap((event) =>
            event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
              ? event.event.evidence
              : [],
          );
          assert(
            failed.providerSessionId === null &&
              mismatchObservations.filter(
                (observation) => observation.kind === "request",
              ).length === 0,
            "model mismatch reached transport",
          );
          rmSync(join(harness, "active-case"), { force: true });
          stopAt("model", {
            candidate,
            readiness,
            setupExit,
            ignoredStillExists: existsSync(join(target, ignored)),
            modelAdmissionProof: {
              matched: {
                runId: matched.run.id,
                retained: bound.effective,
                admitted: bound.effective.model,
                firstPromptObservations: matchedRequests.length,
                observed: observedRun(bound),
              },
              mismatch: {
                runId: mismatchRun.id,
                retained: mismatchRetained,
                admitted: mismatchAdmitted,
                status: failed.status,
                terminalClassification: failed.terminalClassification,
                providerSessionId: failed.providerSessionId,
                firstPromptObservations: mismatchObservations.filter(
                  (observation) => observation.kind === "request",
                ).length,
                requestFileExists: mismatchEvidence.some((ref) =>
                  ref.relativePath.endsWith("/request.txt"),
                ),
                failureDetail:
                  mismatchFailure.event.tag === "PROVIDER_FAILED"
                    ? mismatchFailure.event.detail
                    : String(mismatchFailure.event.tag),
                postRefusalEvents: mismatchEvents
                  .slice(mismatchFailureIndex + 1)
                  .map((event) => event.event.tag),
                observed: {
                  run: failed,
                  events: mismatchEvents,
                  method: hash(JSON.stringify(mismatchAssignment)),
                  model: mismatchAdmitted,
                  origin:
                    mismatchAssignment.origin === "ASSIGNMENT"
                      ? "assignment"
                      : "inherited",
                  providerSessionId: failed.providerSessionId,
                },
              },
            },
          });
        }
        if (caseId === "F06-EVIDENCE") {
          await saveAssignment(alternateModel);
          const repair = await runWaiting(
            "F06 persisted evidence",
            alternateModel,
            {
              prompt: "Order lifecycle stage: R1",
              requiredContext: [sourceMarker],
              forbiddenContext: [dependencyMarker],
              steps: [],
              rawOutput: "not a canonical event array",
              expectedModel: alternateModel,
              continuations: [
                {
                  prompt:
                    "Re-encode the immediately preceding answer without changing its meaning.",
                  requiredContext: [],
                  forbiddenContext: [],
                  steps: [],
                  finalEvents: [
                    {
                      tag: "HUMAN_INPUT_REQUESTED",
                      category: "INFORMATION",
                      question: "Confirm persisted evidence.",
                    },
                  ],
                },
              ],
            },
          );
          const bound = await bindingFor(repair.run);
          const history = await events(repair.run);
          const diagnosticRefs = history
            .flatMap((event) =>
              event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
                ? event.event.evidence
                : [],
            )
            .filter((ref) => ref.relativePath.endsWith("/diagnostic.json"));
          const diagnostics = [];
          for (const ref of diagnosticRefs)
            diagnostics.push(
              ProviderDiagnosticRecordSchema.parse(
                await readEvidenceJson(repair.run, ref),
              ),
            );
          const preparedRefs = history
            .flatMap((event) =>
              event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
                ? event.event.evidence
                : [],
            )
            .filter((ref) => ref.relativePath.endsWith("/prepared.json"));
          const submittedRefs = history
            .flatMap((event) =>
              event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
                ? event.event.evidence
                : [],
            )
            .filter((ref) => ref.relativePath.endsWith("/submitted.json"));
          assert(
            preparedRefs.length === 2 && submittedRefs.length === 2,
            "productive and repair require exactly two prepared and confirmed submissions",
          );
          const preparedValue = async (ref: (typeof preparedRefs)[number]) => {
            const value = ProviderPreparedRequestSchema.parse(
              await readEvidenceJson(repair.run, ref),
            );
            assert(
              value.version === 2 &&
                value.model !== undefined &&
                (value.modelOrigin === "ASSIGNMENT" || value.modelOrigin === "INHERITED"),
              "current model certification requires exact v2 retained and admitted model evidence",
            );
            const trigger = history.find((event) => event.id === value.triggeringRunEventId);
            assert(
              value.runId === repair.run.id &&
                value.rootRunId === repair.run.id &&
                value.providerSessionId === repair.run.providerSessionId &&
                value.bindingSha256 === bound.bindingRef.sha256 &&
                trigger !== undefined &&
                trigger.event.tag === "STAGE_STARTED" &&
                JSON.stringify(value.model) === JSON.stringify(bound.effective.model) &&
                JSON.stringify(value.admittedModel) === JSON.stringify(bound.effective.model),
              "prepared request does not belong to the observed retained Run and admission",
            );
            await evidenceBytes(repair.run, value.request);
            return {
              relativePath: ref.relativePath,
              model: value.model,
              admittedModel: value.admittedModel,
              origin: value.modelOrigin === "ASSIGNMENT" ? "assignment" as const : "inherited" as const,
              sha256: ref.sha256,
              bindingSha256: value.bindingSha256,
              request: value.request,
              runId: value.runId,
              rootRunId: value.rootRunId,
              providerSessionId: value.providerSessionId,
              promptId: value.promptId,
              triggeringRunEventId: value.triggeringRunEventId,
              kind: value.kind,
            };
          };
          const preparedRecords = await Promise.all(preparedRefs.map(preparedValue));
          const prepared = preparedRecords.find((value) => value.kind === "PRODUCTIVE");
          const retryPrepared = preparedRecords.find((value) => value.kind === "FORMAT_REPAIR");
          assert(prepared !== undefined && retryPrepared !== undefined,
            "productive and format-repair records must be distinct");
          const submittedValue = async (
            preparedRecord: Awaited<ReturnType<typeof preparedValue>>,
          ) => {
            const expectedPath = "provider/" + preparedRecord.promptId + "/submitted.json";
            const ref = submittedRefs.find((value) => value.relativePath === expectedPath);
            assert(ref !== undefined, "missing exact confirmed submission " + expectedPath);
            const value = ProviderSubmissionSchema.parse(await readEvidenceJson(repair.run, ref));
            assert(
              value.version === 2 &&
                value.status === "CONFIRMED" &&
                value.runId === preparedRecord.runId &&
                value.promptId === preparedRecord.promptId &&
                value.preparedSha256 === preparedRecord.sha256,
              "submitted evidence does not link its exact prepared record",
            );
            return {
              relativePath: ref.relativePath,
              version: value.version,
              model: preparedRecord.model,
              origin: preparedRecord.origin,
              preparedSha256: value.preparedSha256,
              status: value.status,
              runId: value.runId,
              providerSessionId: preparedRecord.providerSessionId,
              promptId: value.promptId,
            };
          };
          const submitted = await submittedValue(prepared);
          const retrySubmitted = await submittedValue(retryPrepared);
          assert(
            retryPrepared.promptId !== prepared.promptId &&
              retryPrepared.request.relativePath !== prepared.request.relativePath &&
              retryPrepared.request.sha256 !== prepared.request.sha256 &&
              retryPrepared.triggeringRunEventId === prepared.triggeringRunEventId,
            "format repair must have distinct request bytes and the same exact triggering event",
          );
          await cancelWaiting(repair.run);
          stopAt("model", {
            candidate,
            readiness,
            setupExit,
            ignoredStillExists: existsSync(join(target, ignored)),
            modelEvidenceProof: {
              retained: bound.effective,
              observed: observedRun(bound),
              prepared,
              submitted,
              retry: { prepared: retryPrepared, submitted: retrySubmitted },
              diagnostics,
            },
          });
        }
        if (caseId === "F06-READONLY") {
          await saveAssignment(defaultModel);
          const pending = await runWaiting(
            "F06 readiness projection",
            defaultModel,
          );
          const bound = await bindingFor(pending.run);
          const beforeEdit = await saveAssignment(alternateModel);
          const readinessSchema = z
            .object({
              configuredDefault: OpenCodeModelRefSchema.nullable(),
              assignments: z.array(
                z.object({
                  kind: z.string(),
                  stage: z.string(),
                  role: z.string(),
                  qa: z.boolean(),
                  selectedModel: OpenCodeModelRefSchema.nullable(),
                  origin: z.enum(["ASSIGNMENT", "INHERITED", "MISSING"]),
                }),
              ),
              retainedChains: z.array(
                z.object({
                  workItemId: z.string(),
                  rootRunId: z.string(),
                  status: z.string(),
                  kind: z.string(),
                  stage: z.string(),
                  role: z.string(),
                  qa: z.boolean(),
                  selectedModel: OpenCodeModelRefSchema.nullable(),
                  origin: z.enum(["ASSIGNMENT", "INHERITED", "NONE"]),
                  wouldUseEditedValue: z.boolean(),
                }),
              ),
            });
          const beforeEvents = await events(pending.run);
          const before = await modelInstructionRead();
          const bindingOwner: typeof import("../src/daemon/instruction-binding.ts") =
            await import(installed("src/daemon/instruction-binding.ts"));
          const inspectReadiness = (snapshot: typeof before) => {
            const current = readinessSchema.parse(snapshot.modelReadiness);
            const inspected = readinessSchema.parse(bindingOwner.projectInstructionModelReadiness(
              daemon.coordinator,
              snapshot.configuration,
              { projectId: pending.item.projectId, repositoryRoot: pending.item.repositoryRoot },
              { inspectRetainedChains: true },
            ));
            assert(current.retainedChains.length === 0 &&
              canonicalJson(current) === canonicalJson({ ...inspected, retainedChains: [] }),
              "F06 current Settings must agree with the inspected assignment values without loading history");
            return inspected;
          };
          const beforeReadiness = inspectReadiness(before);
          const sourceBefore = WorkItemSourceSnapshotSchema.parse(
            await json("GET", workPath(pending.item.id) + "/source"),
          );
          assert(
            beforeReadiness.assignments.length > 0 &&
              beforeReadiness.retainedChains.some(
                (chain) => chain.rootRunId === pending.run.id,
              ),
            "F06 readiness readback omitted the admitted chain",
          );
          const chainForRun = beforeReadiness.retainedChains.filter(
            (chain) => chain.rootRunId === pending.run.id,
          );
          const projection = beforeReadiness.assignments.map((row) => {
            const key = {
              kind: row.kind,
              stage: row.stage,
              role: row.role,
              qa: row.qa,
            };
            const retained = chainForRun.find(
              (chain) =>
                chain.kind === row.kind &&
                chain.stage === row.stage &&
                chain.role === row.role &&
                chain.qa === row.qa,
            );
            const assignment = row.selectedModel === null || row.origin === "MISSING"
              ? null
              : {
                  model: row.selectedModel,
                  origin:
                    row.origin === "ASSIGNMENT" ? "assignment" : "inherited",
                };
            const current = retained?.selectedModel === null || retained === undefined
              ? assignment
              : {
                  model: retained.selectedModel,
                  origin:
                    retained.origin === "ASSIGNMENT"
                      ? "assignment"
                      : "inherited",
                };
            assert(
              current !== null,
              "F06 readiness projection has no current model for an assignment",
            );
            return {
              key,
              current,
              proposed: assignment ?? current,
              affectedAdmittedRuns:
                retained === undefined ? [] : [retained.rootRunId],
              affectedPendingRuns: [],
              observedRunIds:
                retained === undefined ? [] : [retained.rootRunId],
            };
          });
          const after = await modelInstructionRead();
          const afterReadiness = inspectReadiness(after);
          const sourceAfter = WorkItemSourceSnapshotSchema.parse(
            await json("GET", workPath(pending.item.id) + "/source"),
          );
          const afterEvents = await events(pending.run);
          const beforeEventIds = new Set(beforeEvents.map((event) => event.id));
          const mutations = afterEvents
            .filter((event) => !beforeEventIds.has(event.id))
            .map((event) => event.event.tag);
          const replays = afterEvents
            .filter((event) => event.event.tag.includes("REPLAY"))
            .map((event) => event.event.tag);
          assert(
            after.sha256 === before.sha256 &&
              JSON.stringify(afterReadiness) === JSON.stringify(beforeReadiness) &&
              sourceAfter.sha256 === sourceBefore.sha256 &&
              JSON.stringify(afterEvents) === JSON.stringify(beforeEvents),
            "read-only readiness query changed persisted state",
          );
          const beforeRunIds = [
            ...new Set(beforeReadiness.retainedChains.map((chain) => chain.rootRunId)),
          ];
          const afterRunIds = [
            ...new Set(afterReadiness.retainedChains.map((chain) => chain.rootRunId)),
          ];
          await cancelWaiting(pending.run);
          stopAt("model", {
            candidate,
            readiness,
            setupExit,
            ignoredStillExists: existsSync(join(target, ignored)),
            modelReadinessProof: {
              centralizedModel: OpenCodeModelRefSchema.parse(
                beforeReadiness.configuredDefault,
              ),
              projection,
              selectedRun: {
                runId: pending.run.id,
                bound: bound.effective,
                observed: observedRun(bound),
              },
              admittedWorkSha256: sourceBefore.sha256,
              afterProjectionSha256: sourceAfter.sha256,
              mutations,
              replays,
              observation: {
                beforeSha256: sourceBefore.sha256,
                afterSha256: sourceAfter.sha256,
                beforeRunIds,
                afterRunIds,
              },
            },
          });
        }
        if (caseId === "F06-CONCURRENT") {
          const current = await modelInstructionRead();
          const document = current.configuration;
          const assignments = document.assignments;
          const defectKey = {
            kind: "DEFECT",
            stage: "R1",
            role: "STAGE",
            qa: false,
          } as const;
          const selectedAssignments = assignments.filter(
            (row) =>
              keyMatches(row) ||
              (row.kind === defectKey.kind &&
                row.stage === defectKey.stage &&
                row.role === defectKey.role &&
                row.qa === defectKey.qa),
          );
          assert(
            selectedAssignments.length === 2,
            "F06 concurrent matched assignments are absent",
          );
          const saved = await request(
            "PUT",
            "/api/settings/agent-instructions",
            {
              configuration: projectAssignmentModels(document, [
                { ...assignmentKey, model: alternateModel },
              ]),
              expectedSha256: current.sha256,
            },
          );
          assert(
            saved.status === 200,
            "F06 concurrent model assignment was not saved",
          );
          const change = await create("F06 concurrent Change");
          const defect = WorkItemSchema.parse(
            await json(
              "POST",
              "/api/work-items",
              {
                projectId: project,
                schemaId: "defect-v2",
                title: "F06 concurrent Defect",
                concernIds: ["shell"],
              },
              201,
            ),
          );
          const changeDrive = launchRegistered(waitingScenario(alternateModel));
          const defectDrive = launchRegistered(waitingScenario(defaultModel));
          const [changeRun, defectRun] = await Promise.all([
            begin(change),
            begin(defect),
          ]);
          const [changeAdmission, defectAdmission] = await Promise.all([
            changeDrive.register(changeRun, null, true),
            defectDrive.register(defectRun, null, true),
          ]);
          assert(changeAdmission.readback.sessionId !== defectAdmission.readback.sessionId &&
            changeAdmission.readback.workspacePath !== defectAdmission.readback.workspacePath,
            "F06 concurrent session/workspace identity is not distinct");
          changeDrive.release();
          defectDrive.release();
          const [changeWaiting, defectWaiting] = await Promise.all([
            waitRun(change, changeRun, "WAITING_FOR_INPUT"),
            waitRun(defect, defectRun, "WAITING_FOR_INPUT"),
          ]);
          await Promise.all([settle(changeDrive), settle(defectDrive)]);
          const changeBinding = await bindingFor(changeWaiting),
            defectBinding = await bindingFor(defectWaiting);
          const changeRequests = readFileSync(join(changeDrive.dir, "request-observations.jsonl"), "utf8")
            .trim().split("\n").filter(line => JSON.parse(line).kind === "request");
          const defectRequests = readFileSync(join(defectDrive.dir, "request-observations.jsonl"), "utf8")
            .trim().split("\n").filter(line => JSON.parse(line).kind === "request");
          assert(
            changeRequests.length === 1 && defectRequests.length === 1,
            "F06 concurrent prompt observation count differs",
          );
          await Promise.all([
            cancelWaiting(changeWaiting),
            cancelWaiting(defectWaiting),
          ]);
          const changeObservation = JSON.parse(
            changeRequests.find(
              (value) => JSON.parse(value).kind === "request",
            )!,
          );
          const defectObservation = JSON.parse(
            defectRequests.find(
              (value) => JSON.parse(value).kind === "request",
            )!,
          );
          stopAt("model", {
            candidate,
            readiness,
            setupExit,
            ignoredStillExists: existsSync(join(target, ignored)),
            modelConcurrencyProof: {
              sessions: [
                {
                  runId: changeWaiting.id,
                  retained: changeBinding.effective,
                  admitted: changeAdmission.admitted,
                  firstPromptObservations: changeRequests.length,
                  admittedBeforeOtherCompleted: Date.parse(changeObservation.requestStartedAt) < Date.parse(defectObservation.requestSettledAt),
                  observed: observedRun(changeBinding),
                  workspace: changeAdmission.readback.workspacePath,
                  requestStartedAt: Date.parse(
                    changeObservation.requestStartedAt,
                  ),
                  requestSettledAt: Date.parse(
                    changeObservation.requestSettledAt,
                  ),
                },
                {
                  runId: defectWaiting.id,
                  retained: defectBinding.effective,
                  admitted: defectAdmission.admitted,
                  firstPromptObservations: defectRequests.length,
                  admittedBeforeOtherCompleted: Date.parse(defectObservation.requestStartedAt) < Date.parse(changeObservation.requestSettledAt),
                  observed: observedRun(defectBinding),
                  workspace: defectAdmission.readback.workspacePath,
                  requestStartedAt: Date.parse(
                    defectObservation.requestStartedAt,
                  ),
                  requestSettledAt: Date.parse(
                    defectObservation.requestSettledAt,
                  ),
                },
              ],
              fallbackModels: [],
            },
          });
        }
      }
      const shippedBytes = readFileSync(
        resolve("resources/agent-instructions.json"),
      );
      // The shipped D05.7 default is strict v3; parse it with the exact current
      // schema the product admits, not an old-format union reader.
      const shippedDocument: unknown = JSON.parse(shippedBytes.toString("utf8"));
      const shippedRaw = AgentInstructionsConfigV3Schema.parse(shippedDocument);
      assert(
        (shippedDocument as { modelSelection?: unknown }).modelSelection === undefined,
        "shipped instruction inventory carries a model selection",
      );
      const centralizedModel = OpenCodeModelRefSchema.parse(
        projectModelRow(state).defaultModel,
      );
      const availableModels = OpenCodeModelRefSchema.array().parse(
        await json("GET", "/api/settings/models"),
      );
      const alternateModel =
        availableModels.find(
          (value) =>
            value.providerID !== centralizedModel.providerID ||
            value.id !== centralizedModel.id,
        ) ?? centralizedModel;
      assert(
        availableModels.some(
          (value) =>
            value.providerID === alternateModel.providerID &&
            value.id === alternateModel.id,
        ),
        "F06 alternate model was not observed in the pinned OpenCode catalog",
      );
      const shippedSha256 = hash(shippedBytes.toString("utf8"));
      const keyOf = (row: {
        kind: string;
        stage: string;
        role: string;
        qa: boolean;
      }) => ({ kind: row.kind, stage: row.stage, role: row.role, qa: row.qa });
      const typedKeyOf = (row: {
        kind: WorkItemKind;
        stage: InstructionStage;
        role: RunRole;
        qa: boolean;
      }) => ({ kind: row.kind, stage: row.stage, role: row.role, qa: row.qa });
      const originOf = (
        value: "ASSIGNMENT" | "INHERITED",
      ): "inherited" | "assignment" =>
        value === "ASSIGNMENT" ? "assignment" : "inherited";
      const readinessSchema = z.object({
        configuredDefault: OpenCodeModelRefSchema.nullable(),
        assignments: z.array(
          z.object({
            kind: z.string(),
            stage: z.string(),
            role: z.string(),
            qa: z.boolean(),
            selectedModel: OpenCodeModelRefSchema.nullable(),
            origin: z.enum(["ASSIGNMENT", "INHERITED", "MISSING"]),
          }),
        ),
        retainedChains: z.array(z.unknown()),
      });
      const instructionRead = projectInstructionRead;
      const beforeEdit = await instructionRead();
      assert(
        beforeEdit.modelReadiness !== undefined,
        "D06.4 readiness projection absent on Settings read",
      );
      const firstAssignment = shippedRaw.assignments[0]!;
      const assignmentEntry = {
        ...typedKeyOf(firstAssignment),
        model: alternateModel,
      };
      // The A/B model edit is one exact v3 Project row, never a global
      // modelSelection section; the shipped v1/v2 preimage stays immutable.
      const editedConfiguration = projectAssignmentModels(
        beforeEdit.configuration,
        [assignmentEntry],
      );
      const saved = await request("PUT", "/api/settings/agent-instructions", {
        configuration: editedConfiguration,
        expectedSha256: beforeEdit.sha256,
      });
      assert(
        saved.status === 200,
        "model selection edit was not admitted: " + (await saved.text()),
      );
      const afterEdit = await instructionRead();
      const modelReadiness = readinessSchema.parse(afterEdit.modelReadiness);
      assert(
        modelReadiness.assignments.length === shippedRaw.assignments.length,
        "readiness projection lost assignments",
      );
      assert(
        modelReadiness.assignments.some((row) => row.origin === "ASSIGNMENT"),
        "edited assignment did not take effect",
      );
      assert(
        modelReadiness.assignments.some((row) => row.origin === "INHERITED"),
        "centralized default inheritance absent",
      );
      const selectedModel = OpenCodeModelRefSchema.parse(
        modelReadiness.configuredDefault,
      );
      assert(
        JSON.stringify(selectedModel) === JSON.stringify(centralizedModel),
        "observed centralized default changed",
      );
      const effectiveRows = modelReadiness.assignments.map((row) => {
        assert(
          row.origin !== "MISSING" && row.selectedModel !== null,
          "model selection proof contains an unresolved assignment",
        );
        return {
          key: keyOf(row),
          effective: { model: row.selectedModel, origin: originOf(row.origin) },
          inheritsDefault: row.origin === "INHERITED",
        };
      });
      const selectedRow = effectiveRows.find(
        (row) =>
          JSON.stringify(row.key) === JSON.stringify(keyOf(firstAssignment)),
      );
      assert(
        selectedRow !== undefined &&
          selectedRow.effective.origin === "assignment" &&
          JSON.stringify(selectedRow.effective.model) ===
            JSON.stringify(alternateModel),
        "edited assignment is not the actual selected model",
      );
      const refusal = async (configuration: unknown) => {
        const response = await request(
          "PUT",
          "/api/settings/agent-instructions",
          { configuration, expectedSha256: afterEdit.sha256 },
        );
        const body = z
          .object({
            code: z.string().nullable(),
            message: z.string().nullable(),
          })
          .passthrough()
          .parse(await response.json());
        return {
          status: response.status,
          code: body.code,
          message: body.message,
        };
      };
      const withEditedModels = (models: unknown) => ({
        ...editedConfiguration,
        projectSettings: editedConfiguration.projectSettings.map((row) =>
          row.projectId === certifiedProjectId && row.repositoryRoot === target
            ? { ...row, assignmentModels: models }
            : row,
        ),
      });
      const refusals = {
        unknownField: await refusal({
          ...editedConfiguration,
          unexpectedModelField: true,
        }),
        duplicateKey: await refusal(withEditedModels([assignmentEntry, assignmentEntry])),
        unmatchedKey: await refusal(
          withEditedModels([{ ...assignmentEntry, role: "NO_SUCH_ROLE" }]),
        ),
        missingDefault: await refusal(
          withEditedModels([{ ...assignmentEntry, model: null }]),
        ),
      };
      for (const [name, guard] of Object.entries(refusals))
        assert(
          guard.status === 400 && guard.code === "INVALID_REQUEST",
          "model selection guard failed: " + name,
        );
      const selectionProof = {
        centralizedModel: selectedModel,
        assignments: effectiveRows,
        shipped: {
          sha256: shippedSha256,
          hasModelSelection: false as const,
          skills: shippedRaw.skills.length,
          prompts: shippedRaw.prompts.length,
          assignments: shippedRaw.assignments.length,
        },
        refusals,
      };
      const afterRefusals = await instructionRead();
      assert(
        afterRefusals.sha256 === afterEdit.sha256 &&
          JSON.stringify(afterRefusals.configuration) ===
            JSON.stringify(afterEdit.configuration),
        "rejected assignment edit changed the saved instruction configuration",
      );
      const reset = await request("PUT", "/api/settings/agent-instructions", {
        configuration: beforeEdit.configuration,
        expectedSha256: afterEdit.sha256,
      });
      assert(reset.status === 200, "model assignment reset was not admitted");
      const resetRead = await instructionRead();
      const resetReadiness = readinessSchema.parse(resetRead.modelReadiness);
      const resetRow = resetReadiness.assignments.find(
        (row) =>
          JSON.stringify(keyOf(row)) === JSON.stringify(keyOf(firstAssignment)),
      );
      assert(
        resetRow !== undefined &&
          resetRow.origin === "INHERITED" &&
          JSON.stringify(resetRow.selectedModel) ===
            JSON.stringify(centralizedModel),
        "reset did not restore observed default inheritance",
      );
      stopAt("model", {
        candidate,
        readiness,
        setupExit,
        ignoredStillExists: existsSync(join(target, ignored)),
        modelSelectionProof: selectionProof,
      });
    }
    let migrationProof: unknown;
    if (caseScope === "migration" || caseScope === "full") {
      // PV-MIGRATION: genuine frozen v4 predecessor database, real installer
      // custody/migration, and the exact SD-03G post-upgrade law for every
      // enumerated state. The v4 input is built from the predecessor DDL frozen at
      // 7c686470:src/shell/sqlite.ts, never from a downgraded v5 database.
      const migrationSqlite: typeof import("../src/shell/sqlite.ts") =
        await import(installed("src/shell/sqlite.ts"));
      const migrationInstallerDb: typeof import("../src/shell/installer-database.ts") =
        await import(installed("src/shell/installer-database.ts"));
      const migrationOpenCodeTurn: typeof import("../src/shell/opencode-turn.ts") =
        await import(installed("src/shell/opencode-turn.ts"));
      const migrationAuthority: typeof import("../src/daemon/authority.ts") =
        await import(installed("src/daemon/authority.ts"));
      const migrationApprovalAuthority: typeof import("../src/daemon/approval-authority.ts") =
        await import(installed("src/daemon/approval-authority.ts"));
      const migrationStage: typeof import("../src/daemon/stage.ts") =
        await import(installed("src/daemon/stage.ts"));
      const migrationCoordinator: typeof import("../src/daemon/coordinator.ts") =
        await import(installed("src/daemon/coordinator.ts"));
      const migrationRuntimeModule: typeof import("../src/daemon/runtime.ts") =
        await import(installed("src/daemon/runtime.ts"));
      const migrationCanonical: typeof import("../src/core/canonical.ts") =
        await import(installed("src/core/canonical.ts"));
      const { Database } = await import("bun:sqlite");
      const migrationRow = (value: unknown): Record<string, unknown> => {
        if (typeof value !== "object" || value === null || Array.isArray(value))
          throw new Error("predecessor row is not an object");
        return value as Record<string, unknown>;
      };
      const byteHash = (bytes: Uint8Array): string =>
        "sha256:" + createHash("sha256").update(bytes).digest("hex");
      const migrationId = (prefix: string, ordinal: number) =>
        prefix +
        "_00000000-0000-4000-8000-" +
        String(ordinal).padStart(12, "0");
      const predecessorV4Schema = `
CREATE TABLE workItems (
  id TEXT PRIMARY KEY, projectId TEXT NOT NULL, repositoryRoot TEXT NOT NULL,
  title TEXT NOT NULL, origin TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL,
  outcome TEXT, concernIdsJson TEXT NOT NULL CHECK (json_valid(concernIdsJson)),
  archived INTEGER NOT NULL CHECK (archived IN (0, 1)), createdAt TEXT NOT NULL
) STRICT;
CREATE TABLE artifactRefs (
  id TEXT PRIMARY KEY, workItemId TEXT NOT NULL REFERENCES workItems(id),
  repositoryPath TEXT NOT NULL, role TEXT NOT NULL, authorityLayer TEXT,
  sha256 TEXT NOT NULL, gitCommit TEXT
) STRICT;
CREATE INDEX artifactRefs_workItemId ON artifactRefs(workItemId);
CREATE TABLE artifactDependencies (
  artifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  dependsOnArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  PRIMARY KEY (artifactRefId, dependsOnArtifactRefId),
  CHECK (artifactRefId <> dependsOnArtifactRefId)
) STRICT;
CREATE TABLE approvals (
  id TEXT PRIMARY KEY, workItemId TEXT NOT NULL REFERENCES workItems(id),
  baselineCommit TEXT NOT NULL, packageHash TEXT NOT NULL,
  planArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  r3ArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  sourceSha256 TEXT NOT NULL, approvedBy TEXT NOT NULL, approvedAt TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX approvals_packageHash ON approvals(packageHash);
CREATE TABLE workItemSources (
  workItemId TEXT PRIMARY KEY REFERENCES workItems(id), schemaId TEXT NOT NULL,
  sourcePath TEXT NOT NULL, sourceSha256 TEXT NOT NULL, derivedFromWorkItemId TEXT
) STRICT;
CREATE TABLE executionTasks (
  id TEXT PRIMARY KEY, approvalId TEXT NOT NULL REFERENCES approvals(id),
  planTaskId TEXT NOT NULL, state TEXT NOT NULL, UNIQUE (approvalId, planTaskId)
) STRICT;
CREATE INDEX executionTasks_state ON executionTasks(state);
CREATE TABLE runs (
  id TEXT PRIMARY KEY, workItemId TEXT NOT NULL REFERENCES workItems(id),
  executionTaskId TEXT REFERENCES executionTasks(id), stage TEXT NOT NULL,
  mode TEXT NOT NULL, role TEXT NOT NULL, triggerEventId TEXT REFERENCES runEvents(id),
  status TEXT NOT NULL, attempt INTEGER NOT NULL CHECK (attempt >= 1),
  baselineCommit TEXT NOT NULL, contextHash TEXT NOT NULL, providerSessionId TEXT,
  terminalClassification TEXT, startedAt TEXT NOT NULL, endedAt TEXT
) STRICT;
CREATE INDEX runs_workItemId ON runs(workItemId);
CREATE INDEX runs_executionTaskId ON runs(executionTaskId);
CREATE TABLE runEvents (
  id TEXT PRIMARY KEY, runId TEXT NOT NULL REFERENCES runs(id),
  sequence INTEGER NOT NULL CHECK (sequence >= 1), occurredAt TEXT NOT NULL,
  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)), UNIQUE (runId, sequence)
) STRICT;
CREATE TABLE candidateReviewEvents (
  id TEXT PRIMARY KEY, approvalId TEXT NOT NULL REFERENCES approvals(id),
  sequence INTEGER NOT NULL CHECK (sequence >= 1), occurredAt TEXT NOT NULL,
  actor TEXT CHECK (actor IS NULL OR length(trim(actor)) > 0),
  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)), UNIQUE (approvalId, sequence)
) STRICT;
`;
      const migrationState = join(root, "migration-state");
      mkdirSync(migrationState);
      const migrationProject = join(root, "migration-project");
      mkdirSync(migrationProject);
      const migrationProjectId = ProjectIdSchema.parse("migration-fixture");
      writeFileSync(join(migrationProject, "pontivus-order.toml"), `version = 1
projectId = "${migrationProjectId}"
[authority]
p1 = ["docs/predecessor-governance.md"]
p2 = []
p3 = []
p4 = []
p5 = []
p6 = []
`);
      const migrationDbPath = join(migrationState, "order.sqlite3");
      const migrationStartedAt = "2026-11-11T03:30:00.000Z",
        migrationEndedAt = "2026-11-11T03:31:00.000Z";
      const migrationContextHash = "sha256:" + "c".repeat(64);
      const migrationDocuments: readonly (readonly [string, string])[] = [
        ["docs/predecessor-plan.md", "# Predecessor signed plan\n"],
        ["docs/predecessor-r3.md", "# Predecessor signed R3\n"],
        ["docs/predecessor-governance.md", "# Predecessor signed governance\n"],
      ];
      mkdirSync(join(migrationProject, "docs"));
      for (const [path, text] of migrationDocuments)
        writeFileSync(join(migrationProject, path), text);
      command(migrationProject, ["git", "init", "-q"]);
      command(migrationProject, [
        "git",
        "config",
        "--local",
        "user.name",
        "Order predecessor",
      ]);
      command(migrationProject, [
        "git",
        "config",
        "--local",
        "user.email",
        "predecessor@example.invalid",
      ]);
      command(migrationProject, ["git", "add", "."]);
      command(migrationProject, [
        "git",
        "commit",
        "-qm",
        "predecessor signed baseline",
      ]);
      const migrationHead = command(migrationProject, [
        "git",
        "rev-parse",
        "HEAD",
      ]);
      const migrationDocumentHash = (path: string): string => {
        const entry = migrationDocuments.find((row) => row[0] === path);
        if (entry === undefined)
          throw new Error("predecessor document is not declared: " + path);
        return hash(entry[1]);
      };
      type MigrationState = Readonly<{
        key: string;
        id: string;
        stage: string;
        status: string;
        outcome: string | null;
        archived: 0 | 1;
        schemaId: string;
      }>;
      const migrationStates: readonly MigrationState[] = [
        {
          key: "completed",
          id: migrationId("work", 1),
          stage: "COMPLETE",
          status: "COMPLETE",
          outcome: "CANDIDATE_DONE",
          archived: 0,
          schemaId: "change-v2",
        },
        {
          key: "archived",
          id: migrationId("work", 2),
          stage: "COMPLETE",
          status: "COMPLETE",
          outcome: "CANDIDATE_DONE",
          archived: 1,
          schemaId: "change-v2",
        },
        {
          key: "idea",
          id: migrationId("work", 3),
          stage: "IDEA",
          status: "ACTIVE",
          outcome: null,
          archived: 0,
          schemaId: "change-v2",
        },
        {
          key: "presignoff",
          id: migrationId("work", 4),
          stage: "AWAITING_SIGNOFF",
          status: "ACTIVE",
          outcome: null,
          archived: 0,
          schemaId: "change-v2",
        },
        {
          key: "execution",
          id: migrationId("work", 5),
          stage: "EXECUTION",
          status: "ACTIVE",
          outcome: null,
          archived: 0,
          schemaId: "change-v2",
        },
        {
          key: "acceptance",
          id: migrationId("work", 6),
          stage: "AWAITING_ACCEPTANCE",
          status: "ACTIVE",
          outcome: null,
          archived: 0,
          schemaId: "change-v2",
        },
        {
          key: "interrupted",
          id: migrationId("work", 7),
          stage: "R1",
          status: "ACTIVE",
          outcome: null,
          archived: 0,
          schemaId: "change-v1",
        },
        {
          key: "adoption",
          id: migrationId("work", 8),
          stage: "R2",
          status: "ACTIVE",
          outcome: null,
          archived: 0,
          schemaId: "change-v1",
        },
      ];
      const migrationStateFor = (key: string): MigrationState => {
        const value = migrationStates.find((state) => state.key === key);
        if (value === undefined)
          throw new Error("unknown predecessor state: " + key);
        return value;
      };
      type MigrationArtifact = Readonly<{
        id: string;
        workItemId: string;
        repositoryPath: string;
        role: string;
        authorityLayer: string;
        sha256: string;
        gitCommit: string;
      }>;
      type MigrationApproval = Readonly<{
        key: string;
        state: MigrationState;
        plan: MigrationArtifact;
        r3: MigrationArtifact;
        material: readonly MigrationArtifact[];
        sourceSha256: string;
        id: string;
        packageHash: string;
      }>;
      const migrationApprovedKeys = [
        "completed",
        "archived",
        "execution",
        "acceptance",
      ] as const;
      const migrationArtifactRows: MigrationArtifact[] =
        migrationApprovedKeys.flatMap((key, index) => {
          const state = migrationStateFor(key);
          return [
            {
              id: migrationId("artifact", index * 3 + 1),
              workItemId: state.id,
              repositoryPath: "docs/predecessor-plan.md",
              role: "PLAN",
              authorityLayer: "P7",
              sha256: migrationDocumentHash("docs/predecessor-plan.md"),
              gitCommit: migrationHead,
            },
            {
              id: migrationId("artifact", index * 3 + 2),
              workItemId: state.id,
              repositoryPath: "docs/predecessor-r3.md",
              role: "R3",
              authorityLayer: "P7",
              sha256: migrationDocumentHash("docs/predecessor-r3.md"),
              gitCommit: migrationHead,
            },
            ...(key === "execution"
              ? [
                  {
                    id: migrationId("artifact", index * 3 + 3),
                    workItemId: state.id,
                    repositoryPath: "docs/predecessor-governance.md",
                    role: "GOVERNANCE",
                    authorityLayer: "P3",
                    sha256: migrationDocumentHash(
                      "docs/predecessor-governance.md",
                    ),
                    gitCommit: migrationHead,
                  },
                ]
              : []),
          ];
        });
      const migrationApprovals: MigrationApproval[] = migrationApprovedKeys.map(
        (key, index) => {
          const state = migrationStateFor(key);
          const plan = migrationArtifactRows.find(
            (row) => row.workItemId === state.id && row.role === "PLAN",
          );
          const r3 = migrationArtifactRows.find(
            (row) => row.workItemId === state.id && row.role === "R3",
          );
          const material = migrationArtifactRows.filter(
            (row) => row.workItemId === state.id && row.role === "GOVERNANCE",
          );
          if (plan === undefined || r3 === undefined)
            throw new Error("predecessor approval closure is incomplete");
          const sourceSha256 = hash("predecessor source " + key);
          const packageHash = hash(
            migrationCanonical.canonicalApprovalPackageJson({
              workItemId: plan.workItemId,
              baselineCommit: migrationHead,
              sourceSha256,
              plan: ArtifactRefSchema.parse(plan),
              r3: ArtifactRefSchema.parse(r3),
              materialArtifacts: material.map((row) =>
                ArtifactRefSchema.parse(row),
              ),
            }),
          );
          return {
            key,
            state,
            plan,
            r3,
            material,
            sourceSha256,
            id: migrationId("approval", index + 1),
            packageHash,
          };
        },
      );
      const migrationApprovalFor = (key: string): MigrationApproval => {
        const value = migrationApprovals.find(
          (approval) => approval.key === key,
        );
        if (value === undefined)
          throw new Error("predecessor approval is absent: " + key);
        return value;
      };
      const buildPredecessor = (stateRoot: string, version: 4 | 5): void => {
        const database = new Database(join(stateRoot, "order.sqlite3"), {
          create: true,
          strict: true,
        });
        try {
          database.exec(
            "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;",
          );
          database.exec(predecessorV4Schema);
          if (version === 5)
            database.exec(`ALTER TABLE artifactRefs ADD COLUMN ${migrationSqlite.orderSourceColumnSql}`);
          database.exec("PRAGMA user_version = " + version);
          const insertWork = database.query(
            "INSERT INTO workItems(id,projectId,repositoryRoot,title,origin,stage,status,outcome,concernIdsJson,archived,createdAt) VALUES (?1,'migration-fixture',?2,?3,'origin',?4,?5,?6,'[\"shell\"]',?7,?8)",
          );
          const insertSource = database.query(
            "INSERT INTO workItemSources(workItemId,schemaId,sourcePath,sourceSha256,derivedFromWorkItemId) VALUES (?1,?2,?3,?4,NULL)",
          );
          for (const state of migrationStates) {
            insertWork.run(
              state.id,
              migrationProject,
              "Predecessor " + state.key,
              state.stage,
              state.status,
              state.outcome,
              state.archived,
              migrationStartedAt,
            );
            insertSource.run(
              state.id,
              state.schemaId,
              "docs/predecessor-" + state.key + ".md",
              hash("predecessor source " + state.key),
            );
          }
          const insertArtifact = database.query(
            "INSERT INTO artifactRefs(id,workItemId,repositoryPath,role,authorityLayer,sha256,gitCommit) VALUES (?1,?2,?3,?4,?5,?6,?7)",
          );
          for (const artifact of migrationArtifactRows)
            insertArtifact.run(
              artifact.id,
              artifact.workItemId,
              artifact.repositoryPath,
              artifact.role,
              artifact.authorityLayer,
              artifact.sha256,
              artifact.gitCommit,
            );
          const executionApproval = migrationApprovalFor("execution");
          const insertDependency = database.query(
            "INSERT INTO artifactDependencies(artifactRefId,dependsOnArtifactRefId) VALUES (?1,?2)",
          );
          insertDependency.run(
            executionApproval.r3.id,
            executionApproval.plan.id,
          );
          for (const material of executionApproval.material)
            insertDependency.run(executionApproval.r3.id, material.id);
          const insertApproval = database.query(
            "INSERT INTO approvals(id,workItemId,baselineCommit,packageHash,planArtifactRefId,r3ArtifactRefId,sourceSha256,approvedBy,approvedAt) VALUES (?1,?2,?3,?4,?5,?6,?7,'predecessor operator',?8)",
          );
          for (const approval of migrationApprovals)
            insertApproval.run(
              approval.id,
              approval.state.id,
              migrationHead,
              approval.packageHash,
              approval.plan.id,
              approval.r3.id,
              approval.sourceSha256,
              migrationStartedAt,
            );
          const insertTask = database.query(
            "INSERT INTO executionTasks(id,approvalId,planTaskId,state) VALUES (?1,?2,'T1',?3)",
          );
          insertTask.run(
            migrationId("task", 1),
            migrationApprovalFor("completed").id,
            "CANDIDATE_DONE",
          );
          insertTask.run(migrationId("task", 2), executionApproval.id, "TODO");
          insertTask.run(
            migrationId("task", 3),
            migrationApprovalFor("acceptance").id,
            "CANDIDATE_DONE",
          );
          const insertRun = database.query(
            "INSERT INTO runs(id,workItemId,executionTaskId,stage,mode,role,triggerEventId,status,attempt,baselineCommit,contextHash,providerSessionId,terminalClassification,startedAt,endedAt) VALUES (?1,?2,?3,?4,?5,?6,NULL,?7,?8,?9,?10,?11,?12,?13,?14)",
          );
          insertRun.run(
            migrationId("run", 1),
            migrationStateFor("completed").id,
            migrationId("task", 1),
            "EXECUTION",
            "UNATTENDED",
            "BUILDER",
            "COMPLETED",
            1,
            migrationHead,
            migrationContextHash,
            null,
            "CANDIDATE_DONE",
            migrationStartedAt,
            migrationEndedAt,
          );
          insertRun.run(
            migrationId("run", 2),
            migrationStateFor("acceptance").id,
            migrationId("task", 3),
            "EXECUTION",
            "UNATTENDED",
            "BUILDER",
            "COMPLETED",
            1,
            migrationHead,
            migrationContextHash,
            null,
            "CANDIDATE_DONE",
            migrationStartedAt,
            migrationEndedAt,
          );
          insertRun.run(
            migrationId("run", 3),
            migrationStateFor("interrupted").id,
            null,
            "R1",
            "INTERACTIVE",
            "STAGE",
            "RUNNING",
            1,
            migrationHead,
            migrationContextHash,
            "ses_predecessor_interrupted",
            null,
            migrationStartedAt,
            null,
          );
          insertRun.run(
            migrationId("run", 4),
            migrationStateFor("adoption").id,
            null,
            "R2",
            "INTERACTIVE",
            "STAGE",
            "RUNNING",
            1,
            migrationHead,
            migrationContextHash,
            "ses_predecessor_adoption",
            null,
            migrationStartedAt,
            null,
          );
          const insertEvent = database.query(
            "INSERT INTO runEvents(id,runId,sequence,occurredAt,eventJson) VALUES (?1,?2,?3,?4,?5)",
          );
          const observation = RunEventPayloadSchema.parse({
            tag: "OBSERVATION_RECORDED",
            title: "predecessor completion",
            detail: "Predecessor candidate history preserved verbatim",
            evidence: [],
          });
          insertEvent.run(
            migrationId("event", 1),
            migrationId("run", 1),
            1,
            migrationStartedAt,
            migrationCanonical.canonicalJson(observation),
          );
          insertEvent.run(
            migrationId("event", 2),
            migrationId("run", 2),
            1,
            migrationStartedAt,
            migrationCanonical.canonicalJson(observation),
          );
          const stageStarted = (stage: "R1" | "R2") =>
            RunEventPayloadSchema.parse({
              tag: "STAGE_STARTED",
              stage,
              mode: "INTERACTIVE",
              contextHash: migrationContextHash,
            });
          insertEvent.run(
            migrationId("event", 3),
            migrationId("run", 3),
            1,
            migrationStartedAt,
            migrationCanonical.canonicalJson(stageStarted("R1")),
          );
          insertEvent.run(
            migrationId("event", 4),
            migrationId("run", 4),
            1,
            migrationStartedAt,
            migrationCanonical.canonicalJson(stageStarted("R2")),
          );
          const adoptionTarget =
            "docs/order/work-items/" +
            migrationStateFor("adoption").id +
            "/r2.md";
          const pendingProposal = RunEventPayloadSchema.parse({
            tag: "ARTIFACT_PROPOSAL_CREATED",
            targetPath: adoptionTarget,
            baseSha256: null,
            role: "R2",
            authorityLayer: "P1",
            unifiedDiff:
              "diff --git a/" +
              adoptionTarget +
              " b/" +
              adoptionTarget +
              "\n--- a/" +
              adoptionTarget +
              "\n+++ b/" +
              adoptionTarget +
              "\n@@ -0,0 +1 @@\n+# Pending predecessor adoption\n",
            rationale: "Predecessor R2 proposal awaiting adoption",
          });
          insertEvent.run(
            migrationId("event", 5),
            migrationId("run", 4),
            2,
            migrationStartedAt,
            migrationCanonical.canonicalJson(pendingProposal),
          );
          // Only the independent v5 fixture has pre-existing v1 binding evidence.
          // No model claim or provider invocation is inferred for these Runs.
          if (version === 5) {
            for (const [index, key, stage, task] of [
              [1, "completed", "EXECUTION", 1],
              [2, "acceptance", "EXECUTION", 3],
              [3, "interrupted", "R1", null],
              [4, "adoption", "R2", null],
            ] as const) {
              const runId = RunIdSchema.parse(migrationId("run", index));
              const markdown = "# Historical " + stage + " fixture\n";
              const prompt = { id: "fixture", markdown, sha256: hash(markdown) };
              const methods = (task === null ? ["STAGE"] : ["BUILDER", "REVIEWER"]).flatMap(role =>
                (task === null ? [false] : [false, true]).map(qa => ({
                  kind: "CHANGE", stage, role, qa, prompt, skills: [],
                })),
              );
              const bytes = new TextEncoder().encode(canonicalJson({
                version: 1, runId, workItemId: migrationStateFor(key).id,
                approvalId: task === null ? null : migrationApprovalFor(key).id,
                executionTaskId: task === null ? null : migrationId("task", task),
                baselineCommit: migrationHead, configurationSha256: hash(canonicalJson(methods)),
                origin: task === null ? "NEW_STAGE" : "NEW_TASK",
                legacyPredecessorRunId: null, legacyTriggerEventId: null, methods,
              }) + "\n");
              const relativePath = "instructions/binding.json";
              const sha256 = runtime.writeRunEvidenceBytes(stateRoot, runId, relativePath, bytes);
              insertEvent.run(migrationId("event", 5 + index), runId, index === 4 ? 3 : 2,
                migrationStartedAt, canonicalJson(RunEventPayloadSchema.parse({
                  tag: "PROVIDER_DIAGNOSTICS_RECORDED",
                  evidence: [{ relativePath, sha256, mediaType: "application/json" }],
                })));
              if (index === 3) {
                // Real retained v1 submission evidence with a selected model
                // proves CONFIRMED_SESSION even without a diagnostic. The
                // previous converter silently classified this as UNKNOWN.
                const triggerId = migrationId("event", 3);
                const promptId = migrationOpenCodeTurn.openCodePromptId(
                  { id: runId, contextHash: migrationContextHash }, triggerId,
                );
                const base = "provider/" + promptId + "/";
                const text = "# Historical confirmed selection\n";
                const request = {
                  relativePath: base + "request.txt",
                  sha256: runtime.writeRunEvidenceBytes(stateRoot, runId, base + "request.txt", new TextEncoder().encode(text)),
                  mediaType: "text/plain",
                };
                const originalModel = { providerID: "opencode", id: "glm-5.3-flash-free" };
                const preparedBytes = new TextEncoder().encode(canonicalJson({
                  version: 1, runId, triggeringRunEventId: triggerId,
                  providerSessionId: "ses_predecessor_interrupted",
                  promptId, kind: "PRODUCTIVE", rootRunId: runId,
                  bindingSha256: sha256, model: originalModel, modelOrigin: "INHERITED", request,
                }) + "\n");
                const prepared = {
                  relativePath: base + "prepared.json",
                  sha256: runtime.writeRunEvidenceBytes(stateRoot, runId, base + "prepared.json", preparedBytes),
                  mediaType: "application/json",
                };
                insertEvent.run(migrationId("event", 10), runId, 3, migrationStartedAt,
                  canonicalJson(RunEventPayloadSchema.parse({
                    tag: "PROVIDER_DIAGNOSTICS_RECORDED", evidence: [request, prepared],
                  })));
                const confirmedBytes = new TextEncoder().encode(canonicalJson({
                  version: 1, runId, promptId, status: "CONFIRMED",
                  preparedSha256: prepared.sha256, model: originalModel, modelOrigin: "INHERITED",
                }) + "\n");
                const submitted = {
                  relativePath: base + "submitted.json",
                  sha256: runtime.writeRunEvidenceBytes(stateRoot, runId, base + "submitted.json", confirmedBytes),
                  mediaType: "application/json",
                };
                insertEvent.run(migrationId("event", 11), runId, 4, migrationStartedAt,
                  canonicalJson(RunEventPayloadSchema.parse({
                    tag: "PROVIDER_DIAGNOSTICS_RECORDED", evidence: [submitted],
                  })));
              }
            }
          }
          const insertReview = database.query(
            "INSERT INTO candidateReviewEvents(id,approvalId,sequence,occurredAt,actor,eventJson) VALUES (?1,?2,1,?3,NULL,?4)",
          );
          insertReview.run(
            migrationId("review", 1),
            migrationApprovalFor("acceptance").id,
            migrationStartedAt,
            migrationCanonical.canonicalJson({
              tag: "OPENED",
              candidateHash: hash("predecessor candidate acceptance"),
            }),
          );
          database.exec(
            "CREATE TABLE sentinel(value TEXT NOT NULL) STRICT; INSERT INTO sentinel VALUES ('original');",
          );
        } finally {
          database.close();
        }
      };
      const migrationSnapshot = (stateRoot: string): Record<string, string> => {
        const database = new Database(join(stateRoot, "order.sqlite3"), {
          create: false,
          strict: true,
          readonly: true,
        });
        try {
          const tables = [
            "workItems",
            "workItemSources",
            "artifactDependencies",
            "approvals",
            "executionTasks",
            "runs",
            "runEvents",
            "candidateReviewEvents",
            "sentinel",
          ];
          const snapshots = tables.map((table): [string, string] => [
            table,
            migrationCanonical.canonicalJson(
              database
                .query('SELECT * FROM "' + table + '"')
                .all()
                .map((row) =>
                  migrationCanonical.canonicalJson(migrationRow(row)),
                )
                .sort(),
            ),
          ]);
          snapshots.push([
            "artifactRefs",
            migrationCanonical.canonicalJson(
              database
                .query(
                  "SELECT id, workItemId, repositoryPath, role, authorityLayer, sha256, gitCommit FROM artifactRefs",
                )
                .all()
                .map((row) =>
                  migrationCanonical.canonicalJson(migrationRow(row)),
                )
                .sort(),
            ),
          ]);
          return Object.fromEntries(snapshots);
        } finally {
          database.close();
        }
      };
      const migrationCount = (
        database: InstanceType<typeof Database>,
        table: string,
      ): number =>
        Number(
          migrationRow(
            database
              .query('SELECT count(*) AS value FROM "' + table + '"')
              .get(),
          ).value,
        );
      buildPredecessor(migrationState, 4);
      const originalV4 = byteHash(readFileSync(migrationDbPath));
      const versionBefore = Number(
        migrationRow(
          (() => {
            const database = new Database(migrationDbPath, { readonly: true });
            try {
              return database.query("PRAGMA user_version").get();
            } finally {
              database.close();
            }
          })(),
        ).user_version,
      );
      const beforeMigration = migrationSnapshot(migrationState);
      // A predecessor store is refused until the installer migration has run.
      const unopenedRefusal = (() => {
        try {
          migrationSqlite.openOrderDatabase(migrationState).close();
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      })();
      const archive =
        migrationInstallerDb.prepareOrderDatabaseForInstall(migrationState);
      if (archive === null)
        throw new Error("genuine v4 predecessor archive was not created");
      const archiveBytes = () =>
        Object.fromEntries(
          archive.originals.map((original): [string, string | null] => [
            original.path.slice(migrationState.length),
            original.identity === null
              ? null
              : byteHash(readFileSync(original.path + archive.suffix)),
          ]),
        );
      const archiveBefore = archiveBytes();
      migrationInstallerDb.migrateOrderDatabaseV4ToV5(
        archive,
        migrationInstallerDb.observeInstallerDatabaseCandidates(
          archive,
          true,
          undefined,
          true,
        ),
      );
      const archiveAfter = archiveBytes();
      const afterMigration = migrationSnapshot(migrationState);
      const migratedDatabase = new Database(migrationDbPath, {
        readonly: true,
      });
      let versionAfter = 0,
        orderSourceColumns: string[] = [],
        orderSourceNonNull = 0,
        integrity = "";
      let foreignKeyViolations: unknown[] = [];
      try {
        versionAfter = Number(
          migrationRow(migratedDatabase.query("PRAGMA user_version").get())
            .user_version,
        );
        orderSourceColumns = migratedDatabase
          .query("PRAGMA table_info(artifactRefs)")
          .all()
          .map((row) => String(migrationRow(row).name))
          .filter((name) => name === "orderSourceJson");
        orderSourceNonNull = Number(
          migrationRow(
            migratedDatabase
              .query(
                "SELECT count(*) AS value FROM artifactRefs WHERE orderSourceJson IS NOT NULL",
              )
              .get(),
          ).value,
        );
        foreignKeyViolations = migratedDatabase
          .query("PRAGMA foreign_key_check;")
          .all();
        integrity = String(
          migrationRow(migratedDatabase.query("PRAGMA integrity_check;").get())
            .integrity_check,
        );
      } finally {
        migratedDatabase.close();
      }
      // Preserve the v5 checkpoint above, then follow the installed converter
      // through v6 before ordinary runtime access. No runtime compatibility.
      const converter: typeof import("../src/installer/legacy-conversion.ts") =
        await import(installed("src/installer/legacy-conversion.ts"));
      // The converter verifies repository membership before reading Run history.
      const projectConfig = config.buildOrderConfig([migrationProject], [
        { projectId: migrationProjectId, repositoryRoot: migrationProject, referenceRoots: [] },
      ]);
      config.writeOrderConfig(migrationState, projectConfig);
      const unbound = migrationInstallerDb.observeInstallerDatabaseCandidates(archive, true, undefined, true);
      let refusal = "";
      try {
        await converter.migrateDatabaseV5ToV6(archive, unbound, () => {
          throw new Error("unbound history published evidence");
        });
      } catch (error) {
        refusal = error instanceof Error ? error.message : String(error);
      }
      assert(refusal.startsWith("BLOCK_UNPROVABLE:") &&
        refusal.endsWith("expected exactly one binding or reference for " + migrationId("run", 1)), refusal);
      assert(!existsSync(runtime.statePaths(migrationState).evidence) &&
        canonicalJson(archiveBytes()) === canonicalJson(archiveBefore) &&
        canonicalJson(migrationSnapshot(migrationState)) === canonicalJson(beforeMigration),
        "refused conversion changed historical evidence");
      migrationInstallerDb.restoreOrderDatabaseAfterFailedInstall(archive);
      const restoredV4 = byteHash(readFileSync(migrationDbPath));
      assert(restoredV4 === originalV4, "failed v6 conversion lost the original v4 database");

      const boundState = join(root, "bound-v5");
      mkdirSync(boundState);
      buildPredecessor(boundState, 5);
      config.writeOrderConfig(boundState, projectConfig);
      const boundPath = join(boundState, "order.sqlite3");
      const originalV5 = byteHash(readFileSync(boundPath));
      await converter.preflightDatabaseV5(boundState, [migrationProject], () => {
        throw new Error("incomplete v5 preflight restoration");
      });
      const boundArchive = migrationInstallerDb.prepareOrderDatabaseForInstall(boundState);
      assert(boundArchive !== null && boundArchive.suffix.startsWith(".legacy-v5."), "missing v5 archive");
      const v5 = migrationInstallerDb.observeInstallerDatabaseCandidates(boundArchive, true, undefined, true);
      const carriers = new Set<string>();
      await converter.migrateDatabaseV5ToV6(boundArchive, v5, (path, created, expected) => {
        assert(created && Buffer.from(readFileSync(path)).equals(expected), "historical carrier bytes changed");
        carriers.add(path);
      });
      const v6 = migrationInstallerDb.observeInstallerDatabaseCandidates(boundArchive, true, v5, true);
      migrationInstallerDb.requireInstallerDatabaseCandidates(boundArchive, v6, false);
      assert(carriers.size === 4 && byteHash(readFileSync(boundPath + boundArchive.suffix)) === originalV5,
        "v6 conversion lost evidence or changed the v5 archive");
      const storedApprovals = (() => {
        const database = new Database(boundPath, { readonly: true });
        try {
          return database
            .query(
              "SELECT id, workItemId, baselineCommit, packageHash, planArtifactRefId, r3ArtifactRefId, sourceSha256 FROM approvals ORDER BY id",
            )
            .all()
            .map((row) => {
              const value = migrationRow(row);
              return {
                id: String(value.id),
                workItemId: String(value.workItemId),
                baselineCommit: String(value.baselineCommit),
                packageHash: String(value.packageHash),
                planArtifactRefId: String(value.planArtifactRefId),
                r3ArtifactRefId: String(value.r3ArtifactRefId),
                sourceSha256: String(value.sourceSha256),
              };
            });
        } finally {
          database.close();
        }
      })();
      // Post-upgrade law, proven through the installed product owners on the
      // migrated store; migration itself never synthesizes lifecycle state.
      // The post-upgrade productive document is strict v5 with no global model
      // and no unscoped reference root; the selected model is an explicit v3
      // row for the exact migrated Project/root. The predecessor v4 SQLite
      // footprint above stays byte-immutable.
      setProjectDefaultModel(boundState, model, migrationProjectId, migrationProject);
      const migratedConfig = config.readOrderConfig(boundState);
      const migrationDatabase =
        migrationSqlite.openOrderDatabase(boundState);
      assert(migrationRow(migrationDatabase.query("PRAGMA user_version").get()).user_version === 6,
        "packaged migration did not reach v6");
      const migrationRuntime = migrationRuntimeModule.createCoordinatorRuntime(
        migrationDatabase,
        boundState,
        env,
        migratedConfig as unknown as Parameters<
          typeof migrationRuntimeModule.createCoordinatorRuntime
        >[3],
      );
      const evidence: typeof import("../src/daemon/run-evidence.ts") =
        await import(installed("src/daemon/run-evidence.ts"));
      const inspected = migrationSqlite.loadWorkItems(migrationDatabase).flatMap(item =>
        migrationSqlite.loadRunsForWorkItem(migrationDatabase, item.id).map(run => {
          const history = evidence.readHistoricalRunProvenance(migrationRuntime, run);
          assert(history.originalRoot.runId === run.id, "historical root was inferred");
          if (run.id === migrationId("run", 3)) {
            assert(history.modelProof.status === "PROVED" &&
              history.modelProof.source === "CONFIRMED_SESSION" &&
              history.modelProof.model.providerID === "opencode" &&
              history.modelProof.model.id === "glm-5.3-flash-free" &&
              history.modelProof.evidence.length === 1 &&
              history.modelProof.evidence[0]?.kind === "SESSION",
              "confirmed original v1 session did not retain its exact model proof");
          } else {
            assert(history.modelProof.status === "UNKNOWN" &&
              history.modelProof.reason === "NEVER_RECORDED",
              "historical model was inferred without original proof");
          }
          return history.runId;
        }),
      ).sort();
      const migratedWorkItems =
        migrationSqlite.loadWorkItems(migrationDatabase);
      const migratedWorkItemFor = (key: string) => {
        const state = migrationStateFor(key);
        const value = migratedWorkItems.find((item) => item.id === state.id);
        if (value === undefined)
          throw new Error("migrated WorkItem is absent: " + key);
        return value;
      };
      const postUpgradeStart = {
        runs: migrationCount(migrationDatabase, "runs"),
        approvals: migrationCount(migrationDatabase, "approvals"),
        events: migrationCount(migrationDatabase, "runEvents"),
        reviews: migrationCount(migrationDatabase, "candidateReviewEvents"),
        artifacts: migrationCount(migrationDatabase, "artifactRefs"),
      };
      let terminalRefusal: string | null = null;
      try {
        await migrationStage.startStageRun(
          migrationRuntime,
          migratedWorkItemFor("completed").id,
          "INTERACTIVE",
        );
      } catch (error) {
        terminalRefusal =
          error instanceof Error ? error.message : String(error);
      }
      if (
        terminalRefusal !==
        "ordinary Start requires stored IDEA without a prior STAGE Run"
      )
        throw new Error(
          "terminal WorkItem was reopened: " + String(terminalRefusal),
        );
      const presignoffApproval = migrationAuthority.currentApprovalForWorkItem(
        migrationRuntime,
        migratedWorkItemFor("presignoff").id,
      );
      if (presignoffApproval !== null)
        throw new Error(
          "migration promoted a pre-signoff WorkItem to an Approval",
        );
      let presignoffRefusal: string | null = null;
      try {
        migrationApprovalAuthority.latestR3Root(
          migrationRuntime,
          migratedWorkItemFor("presignoff").id,
        );
      } catch (error) {
        presignoffRefusal =
          error instanceof Error ? error.message : String(error);
      }
      if (presignoffRefusal !== "no conformed R3 root exists for sign-off")
        throw new Error(
          "pre-signoff conformance was not recomputed from run evidence",
        );
      const executionApproval = migrationAuthority.currentApprovalForWorkItem(
        migrationRuntime,
        migratedWorkItemFor("execution").id,
      );
      if (executionApproval === null)
        throw new Error("migrated execution Approval is absent");
      const executionClosure =
        await migrationApprovalAuthority.verifyApprovalClosureBytes(
          migrationRuntime,
          executionApproval,
        );
      const closureMembers = [
        executionClosure.plan.id,
        executionClosure.r3.id,
        ...executionClosure.material.map((artifact) => artifact.id),
      ].sort();
      const acceptanceApproval = migrationAuthority.currentApprovalForWorkItem(
        migrationRuntime,
        migratedWorkItemFor("acceptance").id,
      );
      if (acceptanceApproval === null)
        throw new Error("migrated acceptance Approval is absent");
      const acceptanceHistory = migrationSqlite.loadCandidateReviewEvents(
        migrationDatabase,
        acceptanceApproval.id,
      );
      const acceptanceOpened = acceptanceHistory[0];
      if (
        acceptanceHistory.length !== 1 ||
        acceptanceOpened?.event.tag !== "OPENED"
      )
        throw new Error("migrated candidate review history was rewritten");
      const recoveryBefore = migrationSqlite
        .loadRunningRuns(migrationDatabase)
        .map((run) => ({
          id: run.id,
          status: run.status,
          providerSessionId: run.providerSessionId,
        }));
      await migrationCoordinator.recoverInterruptedRuns(migrationRuntime);
      const recoveryAfter = migrationSqlite
        .loadRunningRuns(migrationDatabase)
        .map((run) => ({
          id: run.id,
          status: run.status,
          providerSessionId: run.providerSessionId,
        }));
      const recoveredRuns = [migrationId("run", 3), migrationId("run", 4)].map(
        (id) => {
          const run = migrationSqlite
            .loadRunsForWorkItem(
              migrationDatabase,
              migrationStateFor(
                id === migrationId("run", 3) ? "interrupted" : "adoption",
              ).id,
            )
            .find((value) => value.id === id);
          if (run === undefined)
            throw new Error("recovered predecessor Run is absent");
          return {
            id: run.id,
            status: run.status,
            classification: run.terminalClassification,
            providerSessionId: run.providerSessionId,
            events: migrationSqlite
              .loadRunEvents(migrationDatabase, run.id)
              .map((event) => event.event.tag),
          };
        },
      );
      assert(canonicalJson(recoveryAfter) === canonicalJson(recoveryBefore),
        "startup rewrote a read-only historical Run");
      const adoptionEvents = migrationSqlite
        .loadRunEvents(migrationDatabase, migrationId("run", 4))
        .map((event) => event.event.tag);
      if (
        adoptionEvents.includes("ARTIFACT_PROPOSAL_DISPOSITIONED") ||
        !adoptionEvents.includes("ARTIFACT_PROPOSAL_CREATED")
      )
        throw new Error(
          "pending predecessor adoption was settled or lost by recovery",
        );
      const adoptionArtifacts = migrationSqlite.loadArtifactsForWorkItem(
        migrationDatabase,
        migratedWorkItemFor("adoption").id,
      );
      const postUpgradeEnd = {
        runs: migrationCount(migrationDatabase, "runs"),
        approvals: migrationCount(migrationDatabase, "approvals"),
        events: migrationCount(migrationDatabase, "runEvents"),
        reviews: migrationCount(migrationDatabase, "candidateReviewEvents"),
        artifacts: migrationCount(migrationDatabase, "artifactRefs"),
      };
      const migratedStages = migratedWorkItems.map((item) => ({
        id: item.id,
        stage: item.stage,
        status: item.status,
        outcome: item.outcome,
        archived: item.archived,
        schemaId: item.schemaId,
        sourcePath: item.sourcePath,
        sourceSha256: item.sourceSha256,
        runs: migrationSqlite.loadRunsForWorkItem(migrationDatabase, item.id)
          .length,
      }));
      const executionOutcome = {
        approvalId: executionApproval.id,
        packageHash: executionApproval.packageHash,
        closureMembers,
        planArtifactRefId: executionApproval.planArtifactRefId,
        r3ArtifactRefId: executionApproval.r3ArtifactRefId,
      };
      const acceptanceOutcome = {
        approvalId: acceptanceApproval.id,
        history: acceptanceHistory.map((event) => ({
          sequence: event.sequence,
          event: event.event,
        })),
      };
      migrationDatabase.close();
      // Genuine rollback of the same predecessor bytes on a fresh store.
      const rollbackState = join(root, "migration-rollback");
      mkdirSync(rollbackState);
      buildPredecessor(rollbackState, 4);
      const rollbackPath = join(rollbackState, "order.sqlite3");
      const rollbackNamespace = () =>
        ["", "-wal", "-shm"].map((suffix) =>
          existsSync(rollbackPath + suffix)
            ? byteHash(readFileSync(rollbackPath + suffix))
            : null,
        );
      const rollbackBefore = rollbackNamespace();
      const rollbackArchive =
        migrationInstallerDb.prepareOrderDatabaseForInstall(rollbackState);
      if (rollbackArchive === null)
        throw new Error("rollback predecessor archive missing");
      const rollbackArchiveBytes = byteHash(
        readFileSync(rollbackPath + rollbackArchive.suffix),
      );
      migrationInstallerDb.restoreOrderDatabaseAfterFailedInstall(rollbackArchive);
      const rollbackAfter = rollbackNamespace();
      const rollbackVersion = Number(
        migrationRow(
          (() => {
            const database = new Database(rollbackPath, { readonly: true });
            try {
              return database.query("PRAGMA user_version").get();
            } finally {
              database.close();
            }
          })(),
        ).user_version,
      );
      if (
        JSON.stringify(rollbackBefore) !== JSON.stringify(rollbackAfter) ||
        rollbackVersion !== 4
      )
        throw new Error(
          "rollback did not restore the exact predecessor namespace",
        );
      migrationProof = {
        refusal, originalV4, restoredV4, inspected,
        versionBefore,
        versionAfter,
        unopenedRefusal,
        archiveSuffix: archive.suffix,
        tables: Object.keys(beforeMigration).sort(),
        beforeMigration,
        afterMigration,
        archiveBefore,
        archiveAfter,
        orderSourceColumns,
        orderSourceNonNull,
        foreignKeyViolations,
        integrity,
        artifacts: {
          count: migrationArtifactRows.length,
          rows: migrationArtifactRows,
        },
        approvals: storedApprovals,
        stages: migratedStages,
        execution: executionOutcome,
        acceptance: acceptanceOutcome,
        terminalRefusal,
        presignoffRefusal,
        recovery: {
          before: recoveryBefore,
          after: recoveryAfter,
          runs: recoveredRuns,
          adoptionEvents,
          adoptionArtifacts: adoptionArtifacts.length,
          adoptionStage: migratedWorkItemFor("adoption").stage,
        },
        postUpgrade: { start: postUpgradeStart, end: postUpgradeEnd },
        rollback: {
          version: rollbackVersion,
          archiveBytes: rollbackArchiveBytes,
          before: rollbackBefore,
          after: rollbackAfter,
        },
      };
      stopAt("migration", {
        candidate,
        readiness,
        setupExit,
        ignoredStillExists: existsSync(join(target, ignored)),
        migrationProof,
      });
    }
    // The Settings config readback is strict v5: no global model and no
    // unscoped referenceRoots; exact Project reference rows live in
    // projectReferences and are mutated only by the authenticated Project CAS.
    const configState = async () =>
      OrderConfigV5StateSchema.parse(await json("GET", "/api/settings/config"));
    const repositoryStates = async () =>
      ConnectedRepositoryStateSchema.array().parse(
        await json("GET", "/api/settings/repositories"),
      );
    const inspectCandidate = async (path: string) =>
      ConnectedRepositoryStateSchema.array()
        .length(1)
        .parse(
          await json(
            "GET",
            "/api/settings/repositories?candidateRoot=" +
              encodeURIComponent(path),
          ),
        )[0]!;
    const beforeAdd = await configState();
    const models = OpenCodeModelRefSchema.array().parse(
      await json("GET", "/api/settings/models"),
    );
    assert(
      models.some(
        (value) =>
          value.providerID === model.providerID && value.id === model.id,
      ),
      "configured exact model absent",
    );
    const addition = join(root, "adopter-add");
    mkdirSync(addition);
    command(addition, ["git", "init", "-q"]);
    writeFileSync(
      join(addition, "AGENTS.md"),
      "# Explicit secondary project instructions\n",
    );
    command(addition, ["git", "add", "."]);
    command(addition, [
      "git",
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "-qm",
      "secondary baseline",
    ]);
    const headBeforeAdd = command(addition, ["git", "rev-parse", "HEAD"]);
    const absent = await inspectCandidate(addition);
    assert(
      absent.manifestSha256 === null &&
        absent.bootstrapManifestSha256 !== null &&
        absent.gitIdentity !== null &&
        !existsSync(join(addition, "pontivus-order.toml")),
      "candidate inspection created or misrepresented a manifest",
    );
    const addCommand = {
      repositoryRoot: addition,
      expectedConfigSha256: beforeAdd.sha256,
      expectedManifestSha256: null,
      createManifestSha256: absent.bootstrapManifestSha256,
      expectedGitIdentity: absent.gitIdentity,
      authorName: "Secondary Author",
      authorEmail: "secondary@example.invalid",
    };
    const staleConsent = await request(
      "POST",
      "/api/settings/repositories/connect",
      { ...addCommand, createManifestSha256: hash("wrong") },
    );
    const noConsent = await request(
      "POST",
      "/api/settings/repositories/connect",
      { ...addCommand, createManifestSha256: null },
    );
    const invalidAuthor = await request(
      "POST",
      "/api/settings/repositories/connect",
      { ...addCommand, authorName: "" },
    );
    assert(
      [staleConsent, noConsent, invalidAuthor].every(
        (value) => value.status >= 400,
      ) &&
        !existsSync(join(addition, "pontivus-order.toml")) &&
        (await configState()).sha256 === beforeAdd.sha256,
      "invalid Add mutated repository/config",
    );
    writeFileSync(join(addition, "gateweft.toml"), readFileSync(join(target, "pontivus-order.toml")));
    const legacy = await inspectCandidate(addition);
    assert(
      legacy.bootstrapManifestSha256 === null &&
        legacy.attention.includes("PROJECT_MANIFEST_INVALID"),
      "conflicting governed manifest was bootstrappable",
    );
    rmSync(join(addition, "gateweft.toml"));
    writeFileSync(join(addition, "pontivus-order.toml"), "invalid toml");
    const invalidManifest = await inspectCandidate(addition);
    assert(
      invalidManifest.bootstrapManifestSha256 === null &&
        invalidManifest.status === "ATTENTION",
      "invalid existing manifest was bootstrappable",
    );
    rmSync(join(addition, "pontivus-order.toml"));
    const linkedManifest = join(root, "foreign-manifest.toml");
    writeFileSync(linkedManifest, "foreign bytes");
    symlinkSync(linkedManifest, join(addition, "pontivus-order.toml"));
    const linked = await inspectCandidate(addition);
    assert(
      linked.bootstrapManifestSha256 === null && linked.status === "ATTENTION",
      "symlink manifest was bootstrappable",
    );
    rmSync(join(addition, "pontivus-order.toml"));
    await json("POST", "/api/settings/repositories/connect", addCommand);
    const afterAdd = await configState();
    const added = (await repositoryStates()).find(
      (value) => value.repositoryRoot === addition,
    )!;
    assert(
      added?.status === "READY" &&
        added.projectId === "adopter-add" &&
        added.manifestSha256 === absent.bootstrapManifestSha256 &&
        JSON.stringify(added.gitIdentity) ===
          JSON.stringify({
            authorNameValues: ["Secondary Author"],
            authorEmailValues: ["secondary@example.invalid"],
          }) &&
        command(addition, ["git", "rev-parse", "HEAD"]) === headBeforeAdd &&
        readFileSync(linkedManifest, "utf8") === "foreign bytes",
      "consented Add did not prove exact setup effects or changed Git history",
    );
    const staleDisconnect = await request(
      "POST",
      "/api/settings/repositories/disconnect",
      { repositoryRoot: addition, expectedConfigSha256: beforeAdd.sha256 },
    );
    assert(
      staleDisconnect.status >= 400 &&
        (await configState()).sha256 === afterAdd.sha256,
      "stale Settings command changed config",
    );
    const repairInput = {
      repositoryRoot: addition,
      expectedConfigSha256: afterAdd.sha256,
      expectedGitIdentity: added.gitIdentity,
      authorName: "Repaired Author",
      authorEmail: "repaired@example.invalid",
    };
    const repaired = ConnectedRepositoryStateSchema.parse(
      await json("PUT", "/api/settings/repositories/git-identity", repairInput),
    );
    const staleIdentity = await request(
      "PUT",
      "/api/settings/repositories/git-identity",
      repairInput,
    );
    assert(
      staleIdentity.status >= 400 &&
        JSON.stringify(repaired.gitIdentity) ===
          JSON.stringify({
            authorNameValues: ["Repaired Author"],
            authorEmailValues: ["repaired@example.invalid"],
          }) &&
        command(addition, [
          "git",
          "config",
          "--local",
          "--get",
          "user.name",
        ]) === "Repaired Author",
      "direct identity repair/readback failed",
    );
    const secondary = WorkItemSchema.parse(
      await json(
        "POST",
        "/api/work-items",
        {
          projectId: "adopter-add",
          schemaId: "change-v2",
          title: "Secondary source",
          concernIds: [],
        },
        201,
      ),
    );
    const secondarySource = WorkItemSourceSnapshotSchema.parse(
      await json("GET", workPath(secondary.id) + "/source"),
    );
    await json("PUT", "/api/settings/repositories/document-root", {
      repositoryRoot: addition,
      expectedManifestSha256: added.manifestSha256,
      targetWorkItemsRoot: "docs/moved-work",
    });
    const moved = WorkItemSourceSnapshotSchema.parse(
      await json("GET", workPath(secondary.id) + "/source"),
    );
    assert(
      moved.path.startsWith("docs/moved-work/") &&
        moved.sha256 === secondarySource.sha256 &&
        !existsSync(join(addition, secondarySource.path)),
      "document-root activation lost source identity",
    );
    // Migration and configuration activation legitimately rearm the coordinator.
    // Only retry its exact pre-effect admission refusal, preserving the original
    // expected config hash. Never retry a stale, post-effect or unknown failure.
    const activateSettingsWhenIdle = async (
      method: "PUT" | "POST", path: string,
      body: { expectedConfigSha256: string } & Record<string, unknown>,
    ): Promise<unknown> => wait("Settings admission " + path, async () => {
      const response = await request(method, path, body);
      if (response.status === 200) return { result: await response.json() };
      const errorBody = await response.text();
      if (response.status === 409) {
        const error = z.object({code:z.string(),message:z.string()}).safeParse(JSON.parse(errorBody));
        if (error.success && error.data.code === "CURRENT_STATE_CONFLICT" &&
            error.data.message === "Settings configuration mutation is blocked while coordinator work is being admitted") {
          assert((await configState()).sha256 === body.expectedConfigSha256,
            "busy Settings refusal changed the expected config identity");
          return null;
        }
      }
      throw new Error(method + " " + path + " returned " + response.status + ": " + errorBody);
    }, 10_000);
    const instructionState = async () =>
      z
        .object({ configuration: AgentInstructionsConfigV3Schema, sha256: Sha256Schema })
        .passthrough()
        .parse(await json("GET", "/api/settings/agent-instructions"));
    const activateInstructionsWhenIdle = async (
      configuration: AgentInstructionsConfigV3,
    ): Promise<unknown> => {
      const expectedSha256 = (await instructionState()).sha256;
      return wait("Settings admission /api/settings/agent-instructions", async () => {
        const response = await request("PUT", "/api/settings/agent-instructions", {
          configuration,
          expectedSha256,
        });
        if (response.status === 200) return { result: await response.json() };
        const errorBody = await response.text();
        if (response.status === 409) {
          const error = z.object({ code: z.string(), message: z.string() }).safeParse(JSON.parse(errorBody));
          if (
            error.success &&
            error.data.code === "CURRENT_STATE_CONFLICT" &&
            error.data.message ===
              "Settings configuration mutation is blocked while coordinator work is being admitted"
          ) {
            assert(
              (await instructionState()).sha256 === expectedSha256,
              "busy instruction refusal changed the expected Settings identity",
            );
            return null;
          }
        }
        throw new Error("PUT /api/settings/agent-instructions returned " + response.status + ": " + errorBody);
      }, 10_000);
    };
    const refs = join(root, "explicit-reference");
    mkdirSync(refs);
    writeFileSync(join(refs, "reference.md"), "Independent reference\n");
    const beforeReference = await configState();
    await activateSettingsWhenIdle("PUT", "/api/settings/reference-roots", {
      expectedConfigSha256: beforeReference.sha256,
      projectId: certifiedProjectId,
      repositoryRoot: target,
      referenceRoots: [refs],
    });
    assert(
      (await configState()).config.projectReferences.some(
        (reference) =>
          reference.projectId === certifiedProjectId &&
          reference.repositoryRoot === target &&
          reference.referenceRoots.includes(refs),
      ),
      "exact Project reference root did not activate",
    );
    await activateSettingsWhenIdle("PUT", "/api/settings/reference-roots", {
      expectedConfigSha256: (await configState()).sha256,
      projectId: certifiedProjectId,
      repositoryRoot: target,
      referenceRoots: [],
    });
    const beforeModel = await instructionState();
    const modelRow = beforeModel.configuration.projectSettings.find(
      (settings) => settings.projectId === certifiedProjectId && settings.repositoryRoot === target,
    );
    assert(modelRow !== undefined, "selected Project model row is absent");
    await activateInstructionsWhenIdle(
      withProjectRow(beforeModel.configuration, { ...modelRow, defaultModel: model }),
    );
    const afterModel = await instructionState();
    assert(
      JSON.stringify(
        afterModel.configuration.projectSettings.find(
          (settings) => settings.projectId === certifiedProjectId && settings.repositoryRoot === target,
        )?.defaultModel,
      ) === JSON.stringify(model),
      "selected Project model did not activate",
    );
    // The retired global model endpoint must never mutate productive state.
    const beforeRetired = await configState();
    const retiredModel = await request("PUT", "/api/settings/model", {
      expectedConfigSha256: beforeRetired.sha256,
      model,
    });
    assert(
      retiredModel.status >= 400 &&
        JSON.stringify(await configState()) === JSON.stringify(beforeRetired),
      "retired /api/settings/model mutated state",
    );
    await activateSettingsWhenIdle("POST", "/api/settings/repositories/disconnect", {
      repositoryRoot: addition,
      expectedConfigSha256: (await configState()).sha256,
    });
    assert(
      !(await configState()).config.repositoryRoots.includes(addition) &&
        existsSync(join(addition, moved.path)),
      "disconnect removed historical source or retained active membership",
    );
    const afterDisconnect = await configState();
    const settingsProof = {
      absent,
      legacy,
      invalidManifest,
      linked,
      added,
      repaired,
      moved,
      secondarySource,
      beforeAdd,
      afterAdd,
      afterDisconnect,
      models,
      model,
      staleConsent: staleConsent.status,
      noConsent: noConsent.status,
      invalidAuthor: invalidAuthor.status,
      staleDisconnect: staleDisconnect.status,
      staleIdentity: staleIdentity.status,
    };
    const schemaCatalog = WorkItemSchemaCatalogEntrySchema.array().parse(
      await json("GET", "/api/work-item-schemas"),
    );
    assert(
      JSON.stringify(schemaCatalog.map((row) => row.schemaId).sort()) ===
        JSON.stringify([...WorkItemSchemaIdSchema.options].sort()),
      "schema catalog is incomplete",
    );
    const pinnedIntake = [];
    for (const schemaId of WorkItemSchemaIdSchema.options) {
      const item = WorkItemSchema.parse(
        await json(
          "POST",
          "/api/work-items",
          {
            projectId: project,
            schemaId,
            title: "Intake " + schemaId,
            concernIds: ["shell"],
          },
          201,
        ),
      );
      const source = WorkItemSourceSnapshotSchema.parse(
        await json("GET", workPath(item.id) + "/source"),
      );
      assert(
        source.metadata.id === item.id &&
          source.metadata.schemaId === schemaId &&
          source.sha256 ===
            hash(readFileSync(join(target, source.path), "utf8")),
        "intake pin/source identity mismatch",
      );
      pinnedIntake.push({ item, source });
    }
    const authoring = pinnedIntake.find(
      (row) => row.item.schemaId === "change-v2",
    )!;
    const sourcePath = workPath(authoring.item.id) + "/source",
      originalSource = authoring.source;
    command(target, ["git", "config", "--local", "--unset", "user.email"]);
    const absentIdentity = (await repositoryStates()).find(
      (row) => row.repositoryRoot === target,
    )!;
    const beforeSave = WorkItemSourceSnapshotSchema.parse(
      await json("GET", sourcePath),
    );
    const body = beforeSave.bodyMarkdown + "\nIndependent local Save proof.\n";
    const bodySaved = ExpectedHashWriteResultSchema.parse(
      await json("PUT", sourcePath + "/body", {
        expectedSha256: beforeSave.sha256,
        bodyMarkdown: body,
      }),
    );
    assert(
      bodySaved.tag === "UPDATED",
      "local Save was blocked by missing Git identity",
    );
    const afterBody = WorkItemSourceSnapshotSchema.parse(
      await json("GET", sourcePath),
    );
    assert(
      afterBody.bodyMarkdown === body && afterBody.sha256 === bodySaved.sha256,
      "body Save readback differs",
    );
    const staleSource = ExpectedHashWriteResultSchema.parse(
      await json("PUT", sourcePath, {
        expectedSha256: beforeSave.sha256,
        markdown: beforeSave.markdown,
      }),
    );
    assert(
      staleSource.tag === "STALE" &&
        staleSource.currentSha256 === afterBody.sha256,
      "stale source overwrite admitted",
    );
    const foreignSource = await request("PUT", sourcePath, {
      expectedSha256: afterBody.sha256,
      markdown: afterBody.markdown.replace(
        authoring.item.id,
        pinnedIntake.find((row) => row.item.id !== authoring.item.id)!.item.id,
      ),
    });
    assert(
      foreignSource.status >= 400 &&
        readFileSync(join(target, afterBody.path), "utf8") ===
          afterBody.markdown,
      "foreign source identity mutated",
    );
    const fullSaved = ExpectedHashWriteResultSchema.parse(
      await json("PUT", sourcePath, {
        expectedSha256: afterBody.sha256,
        markdown: afterBody.markdown + "\nFull source Save.\n",
      }),
    );
    assert(fullSaved.tag === "UPDATED", "full source Save failed");
    const fullSource = WorkItemSourceSnapshotSchema.parse(
      await json("GET", sourcePath),
    );
    const titled = await json("PATCH", workPath(authoring.item.id) + "/title", {
      expectedSourceSha256: fullSource.sha256,
      title: "Renamed source",
    });
    const currentSource = WorkItemSourceSnapshotSchema.parse(
      await json("GET", sourcePath),
    );
    assert(
      currentSource.markdown.includes("Renamed source"),
      "title mutation not reflected in canonical source",
    );
    await json("PATCH", workPath(authoring.item.id) + "/archive", {
      expectedArchived: false,
      archived: true,
    });
    const visible = WorkItemSchema.array().parse(
      await json("GET", "/api/work-items"),
    );
    const inclusive = WorkItemSchema.array().parse(
      await json("GET", "/api/work-items?includeArchived=true"),
    );
    assert(
      !visible.some((row) => row.id === authoring.item.id) &&
        inclusive.some((row) => row.id === authoring.item.id && row.archived),
      "archived source was not retained correctly",
    );
    await json("PATCH", workPath(authoring.item.id) + "/archive", {
      expectedArchived: true,
      archived: false,
    });
    const noIdentityGit = WorkItemDocumentationGitStatusSchema.parse(
      await json(
        "GET",
        workPath(authoring.item.id) + "/documentation-git-status",
      ),
    );
    assert(
      noIdentityGit.authorEmail === null && noIdentityGit.blockers.length > 0,
      "missing identity did not block Git recording",
    );
    const headBeforeDenied = command(target, ["git", "rev-parse", "HEAD"]);
    const deniedCommit = await request(
      "POST",
      workPath(authoring.item.id) + "/documentation-commit",
      {
        expectedHeadCommit: noIdentityGit.headCommit,
        expectedPaths: noIdentityGit.paths.map((path) => ({
          repositoryPath: path.repositoryPath,
          sha256: path.workingTreeSha256,
        })),
      },
    );
    assert(
      deniedCommit.status >= 400 &&
        command(target, ["git", "rev-parse", "HEAD"]) === headBeforeDenied,
      "missing identity admitted commit",
    );
    const repairedTarget = ConnectedRepositoryStateSchema.parse(
      await json("PUT", "/api/settings/repositories/git-identity", {
        repositoryRoot: target,
        expectedConfigSha256: (await configState()).sha256,
        expectedGitIdentity: absentIdentity.gitIdentity,
        authorName: "Order certification",
        authorEmail: "certification@example.invalid",
      }),
    );
    const gitReady = WorkItemDocumentationGitStatusSchema.parse(
      await json(
        "GET",
        workPath(authoring.item.id) + "/documentation-git-status",
      ),
    );
    assert(
      gitReady.blockers.length === 0,
      "Git recording did not recover after direct repair",
    );
    const sourceProof = {
      pinnedIntake: pinnedIntake.map((row) => ({
        id: row.item.id,
        schemaId: row.item.schemaId,
        source: row.source,
      })),
      originalSource,
      afterBody,
      fullSource,
      currentSource,
      foreignSourceStatus: foreignSource.status,
      staleSource,
      archiveRetained: true,
      deniedCommitStatus: deniedCommit.status,
      repairedTarget,
      gitReady,
    };
    // Actual stage admission, not a fabricated success from a fixture. Remove
    // declared authority and prove no Run/IDEA transition, then restore exact bytes.
    const blocked = await create("Unavailable declared authority");
    const authorityPath = join(target, "docs/product.md");
    const authorityBytes = readFileSync(authorityPath);
    rmSync(authorityPath);
    let missingAuthorityStatus = 0;
    try {
      missingAuthorityStatus = (
        await request("POST", workPath(blocked.id) + "/runs", {
          mode: "INTERACTIVE",
        })
      ).status;
      assert(
        missingAuthorityStatus >= 400 &&
          (await runs(blocked)).length === 0 &&
          WorkItemSchema.parse(await json("GET", workPath(blocked.id)))
            .stage === "IDEA",
        "missing declared authority admitted lifecycle transition",
      );
      assert(
        (await repositoryStates()).some(
          (row) => row.repositoryRoot === target && row.status === "READY",
        ),
        "productive authority failure hid structural project",
      );
    } finally {
      writeFileSync(authorityPath, authorityBytes);
    }
    let work = WorkItemSchema.parse(
      await json(
        "POST",
        "/api/work-items",
        {
          projectId: project,
          schemaId: "change-v2",
          title: "Exact export remediation",
          concernIds: ["shell"],
        },
        201,
      ),
    );
    assert(
      work.stage === "IDEA" && existsSync(join(target, work.sourcePath)),
      "intake did not create canonical source",
    );
    // Provider failure cases own their own probes. Downstream positive cases
    // must not execute unrelated negative scenarios as setup.
    const providerFailures: Record<
      string,
      {
        run: Run;
        events: readonly RunEvent[];
        diagnostics: unknown[];
        trace: unknown[];
      }
    > = {};
    const assertProviderFailure = async (
      item: WorkItem,
      run: Run,
      trace: unknown[] = [],
      budget = 120_000,
    ) => {
      const failed = await waitRun(item, run, "FAILED", budget);
      const history = await events(run);
      const detail = history.find(
        (event) => event.event.tag === "PROVIDER_FAILED",
      );
      assert(
        failed.terminalClassification === "PROVIDER_FAILURE" &&
          detail?.event.tag === "PROVIDER_FAILED" &&
          detail.event.detail.length > 0,
        "provider-origin failure not durably classified",
      );
      assert(
        !history.some(
          (event) =>
            event.event.tag === "PRODUCTIVE_INVOCATION_FAILED" ||
            event.event.tag === "ARTIFACT_PROPOSAL_CREATED" ||
            event.event.tag === "STAGE_COMPLETED",
        ),
        "provider failure was misclassified or promoted material",
      );
      const diagnostics = [];
      for (const event of history) {
        if (event.event.tag !== "PROVIDER_DIAGNOSTICS_RECORDED") continue;
        for (const evidence of event.event.evidence) {
          if (!evidence.relativePath.endsWith("/diagnostic.json")) continue;
          const response = await request(
            "GET",
            "/api/runs/" +
              run.id +
              "/evidence?path=" +
              encodeURIComponent(evidence.relativePath),
          );
          if (!response.ok)
            throw new Error("missing exact diagnostic evidence");
          const bytes = new Uint8Array(await response.arrayBuffer());
          assert(
            "sha256:" + createHash("sha256").update(bytes).digest("hex") ===
              evidence.sha256,
            "diagnostic evidence hash mismatch",
          );
          diagnostics.push(
            ProviderDiagnosticRecordSchema.parse(
              JSON.parse(new TextDecoder().decode(bytes)),
            ),
          );
        }
      }
      return { run: failed, events: history, diagnostics, trace };
    };
    const exerciseTransportFault = async (fault: "disconnect" | "stall") => {
      const item = await create("Productive " + fault + " certification");
      const source = WorkItemSourceSnapshotSchema.parse(
        await json("GET", workPath(item.id) + "/source"),
      );
      const scenario = launch({
        prompt: "Order lifecycle stage: R1",
        requiredContext: [sourceMarker],
        forbiddenContext: [dependencyMarker],
        steps: [],
        fault,
      });
      const run = await begin(item);
      const tracePath = join(scenario.dir, "requests.jsonl");
      // The Drive controller writes this marker immediately after it attaches to
      // the controlled backend and before it serves any model exchange. Waiting
      // for it keeps the expiry injection strictly after a fully attached drive.
      await wait("Drive attachment before fault", async () =>
        existsSync(join(scenario.dir, "drive-compatible")) ? true : null,
      );
      const requestEvidence = await wait("actual fault request", async () => {
        if (!existsSync(tracePath)) return null;
        const rows = readFileSync(tracePath, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        return rows.find((row) => row.kind === "fault-request") ?? null;
      });
      // Advance only after observing the actual stall. Keep both attempts on
      // one timeline through cancellation. Restoring wall time between them
      // makes the prior Run appear to end an hour after its successor starts.
      // The terminal classification, provider interruption, absence of silent
      // retry and absence of promotion are the behavioral evidence.
      const realNow = Date.now;
      let clockOffset = 0;
      let restoreClock: () => void = () => {};
      try {
        if (fault === "stall") {
          assert(
            requestEvidence.fault === "stall" &&
              typeof requestEvidence.startedAt === "number",
            "stall fault request was not observed before the expiry was injected",
          );
          Date.now = () => realNow() + clockOffset;
          restoreClock = () => {
            Date.now = realNow;
          };
          clockOffset = 3_600_001;
        }
        const failed = await assertProviderFailure(item, run);
        assert(
          failed.diagnostics.length === 1 &&
            failed.run.providerSessionId !== null,
          "fault lacks exact productive session/diagnostic",
        );
        const diagnostic = ProviderDiagnosticRecordSchema.parse(
          failed.diagnostics[0],
        );
        if (fault === "stall") {
          assert(
            diagnostic.outcome === "TIMEOUT" &&
              diagnostic.failurePhase === "COMPLETION",
            "production timeout was not the terminal productive failure: " +
              JSON.stringify(diagnostic),
          );
        } else {
          assert(
            diagnostic.outcome === "TRANSPORT_ERROR" ||
              diagnostic.outcome === "FAILED",
            "disconnect did not cause a productive provider failure",
          );
          assert(
            diagnostic.failurePhase === "TRANSPORT" ||
              diagnostic.failurePhase === "PROVIDER",
            "disconnect failure phase differs",
          );
        }
        await wait("retired productive provider", async () =>
          daemon.coordinator.activeProviders.has(run.id) ? null : true,
        );
        const providerRetired = !daemon.coordinator.activeProviders.has(run.id);
        assert(
          providerRetired,
          "fault did not interrupt and retire its productive provider",
        );
        assert(
          (await runs(item)).length === 1,
          "fault silently retried the stage",
        );
        const after = WorkItemSourceSnapshotSchema.parse(
          await json("GET", workPath(item.id) + "/source"),
        );
        assert(
          after.sha256 === source.sha256,
          "fault changed the canonical source",
        );
        writeFileSync(
          join(scenario.dir, "fault-observed"),
          JSON.stringify({ run: failed.run.id, outcome: diagnostic.outcome }),
        );
        writeFileSync(join(scenario.dir, "settle"), "settle\n");
        const trace = await settle(scenario);
        assert(
          trace.filter((row) => row.kind === "fault-request").length === 1,
          "fault request was not unique",
        );
        const retryCase = launch({
          prompt: "Order lifecycle stage: R1",
          requiredContext: [sourceMarker],
          forbiddenContext: [dependencyMarker],
          steps: [],
          finalEvents: [
            {
              tag: "HUMAN_INPUT_REQUESTED",
              category: "INFORMATION",
              question: "Fresh retry after provider fault.",
            },
          ],
        });
        const retry = await begin(item, {
          mode: "INTERACTIVE",
          expectedTerminalRunId: failed.run.id,
        });
        const recovered = await waitRun(item, retry, "WAITING_FOR_INPUT");
        await settle(retryCase);
        assert(
          recovered.id !== failed.run.id &&
            recovered.providerSessionId !== failed.run.providerSessionId &&
            (await runs(item)).length === 2,
          "recovery did not use one fresh Run/session",
        );
        const cancelled = RunSchema.parse(
          await json("POST", "/api/runs/" + retry.id + "/cancel", {}),
        );
        assert(cancelled.status === "CANCELLED", "retry not retired");
        return {
          ...failed,
          trace,
          recovered,
          cancelled,
          sourceHash: source.sha256,
          afterHash: after.sha256,
          timeoutProof:
            fault === "stall"
              ? {
                  outcome: diagnostic.outcome,
                  failurePhase: diagnostic.failurePhase,
                  providerRetired,
                  sourceUnchanged: after.sha256 === source.sha256,
                  freshRun: recovered.id !== failed.run.id,
                  runCount: (await runs(item)).length,
                }
              : undefined,
        };
      } finally {
        restoreClock();
      }
    };
    if (mode === "--stall-child") {
      const stall = await exerciseTransportFault("stall");
      console.log(JSON.stringify({ candidate, stall }));
    } else {
      if (caseScope === "full" || caseId === "OC-44") {
        const stall = await exerciseTransportFault("stall");
        providerFailures["OC-44"] = stall;
      }
      if ((caseScope === "full" || caseId === "OC-43") && process.env.ORDER_SKIP_DISCONNECT !== "1") {
        const disconnect = await exerciseTransportFault("disconnect");
        providerFailures["OC-43"] = disconnect;
      }
      if (caseScope === "full" || caseId === "OC-41") {
        const item = await create("Productive process startup failure");
        const name = "case-" + crypto.randomUUID(),
          dir = join(harness, name);
        mkdirSync(dir);
        writeFileSync(join(dir, "startup-failure"), "fault\n");
        writeFileSync(join(harness, "active-case"), name + "\n");
        const run = await begin(item);
        const failed = await assertProviderFailure(item, run);
        assert(
          failed.run.providerSessionId === null,
          "failed startup bound a session",
        );
        assert(
          !existsSync(join(dir, "requests.jsonl")),
          "startup fault reached the model",
        );
        providerFailures["OC-41"] = failed;
        rmSync(join(harness, "active-case"));
      }
      if (caseScope === "full" || caseId === "OC-42") {
        // Model-binding fault: the real provider becomes ready but the model Order
        // attempts to bind has been removed from the configured catalogue.
        const item = await create("Productive model binding failure");
        const name = "case-" + crypto.randomUUID(),
          dir = join(harness, name);
        mkdirSync(dir);
        writeFileSync(join(dir, "binding-failure"), "fault\n");
        writeFileSync(join(harness, "active-case"), name + "\n");
        const run = await begin(item);
        const failed = await assertProviderFailure(item, run);
        assert(
          failed.run.providerSessionId === null,
          "failed model binding bound a session",
        );
        assert(
          !existsSync(join(dir, "requests.jsonl")),
          "model binding fault reached the model",
        );
        assert(
          failed.events.some(
            (event) =>
              event.event.tag === "PROVIDER_FAILED" &&
              event.event.detail.includes(`configured OpenCode model is unavailable: ${model.providerID}/${model.id}`),
          ),
          "model binding origin not preserved: " + JSON.stringify(failed.events.filter(event => event.event.tag === "PROVIDER_FAILED")) +
            "\nFixture stderr: " + (existsSync(join(dir, "binding-stderr.log")) ? readFileSync(join(dir, "binding-stderr.log"), "utf8") : "<not captured>"),
        );
        providerFailures["OC-42"] = failed;
        rmSync(join(harness, "active-case"));
      }
      if (caseScope === "full" || caseId === "OC-45") {
        const item = await create("Exhausted provider format repair");
        const scenario = launch({
          prompt: "Order lifecycle stage: R1",
          requiredContext: [sourceMarker],
          forbiddenContext: [dependencyMarker],
          steps: [],
          rawOutput: "not an event array",
          continuations: [
            {
              prompt:
                "Re-encode the immediately preceding answer without changing its meaning.",
              forbiddenContext: [],
              steps: [],
              rawOutput: "still not an event array",
            },
          ],
        });
        const run = await begin(item);
        const failed = await assertProviderFailure(item, run);
        const trace = await settle(scenario);
        assert(
          trace.filter((entry) => entry.kind === "normal").length === 2,
          "format repair did not have exactly two model exchanges",
        );
        assert(
          failed.diagnostics.length === 1,
          "missing canonical failed-turn diagnostic",
        );
        providerFailures["OC-45"] = { ...failed, trace };
      }
      stopAt("provider", {
        candidate,
        readiness,
        setupExit,
        ignoredStillExists: existsSync(join(target, ignored)),
        providerFailures,
      });
      const authored = await authorStages(work);
      work = authored.work;
      const stageResults = authored.stageResults;
      if (caseId === "PV-EXECUTION") {
        // Observe actual persisted events on one WorkItem. Do not call a
        // transition selector or fabricate a successor in the test.
        const actualRuns = (await runs(work)).filter(run => run.role === "STAGE");
        const boundIds = new Set(stageResults.flatMap(row => [row.proposing.id, row.completed.id]));
        assert(actualRuns.length === 10 && boundIds.size === 10 &&
          actualRuns.every(run => run.workItemId === work.id && boundIds.has(run.id)),
          "PV-EXECUTION: actual Stage Run membership is not the single five-step WorkItem journey");
        let predecessorEntryId: RunEvent["id"] | null = null;
        for (const [index, step] of stageResults.entries()) {
          const proposing = actualRuns.find(run => run.id === step.proposing.id);
          const conformed = actualRuns.find(run => run.id === step.completed.id);
          const proposalHistory = await events(step.proposing);
          const conformanceHistory = await events(step.completed);
          const started = proposalHistory.filter(event => event.event.tag === "STAGE_STARTED");
          const outcomes = proposalHistory.filter(event => event.event.tag === "STAGE_OUTCOME_PROPOSED");
          const decisions = proposalHistory.filter(event => event.event.tag === "STAGE_DECISION_RECORDED");
          const conformanceStart = conformanceHistory.filter(event => event.event.tag === "STAGE_STARTED");
          const completions = conformanceHistory.filter(event => event.event.tag === "STAGE_COMPLETED");
          const passes = conformanceHistory.filter(event => event.event.tag === "CONFORMANCE_PASSED");
          const entries = conformanceHistory.filter(event => event.event.tag === "STAGE_ENTRY_RECORDED");
          const start = started[0], outcome = outcomes[0], decision = decisions[0];
          const nextStart = conformanceStart[0], completion = completions[0], pass = passes[0];
          const entryId = predecessorEntryId ?? start?.id;
          assert(proposing?.status === "CANCELLED" && conformed?.status === "COMPLETED" &&
            proposing.stage === step.stage && conformed.stage === step.stage &&
            started.length === 1 && start?.event.tag === "STAGE_STARTED" && "entryEventId" in start.event &&
            start.event.entryEventId === entryId && start.event.initialEntry === true &&
            outcomes.length === 1 && outcome?.event.tag === "STAGE_OUTCOME_PROPOSED" &&
            outcome.event.completion.stage === step.stage &&
            decisions.length === 1 && decision?.event.tag === "STAGE_DECISION_RECORDED" &&
            decision.event.decision.tag === "ACCEPT" &&
            decision.event.decision.outcomeEventId === outcome.id &&
            conformanceStart.length === 1 && nextStart?.event.tag === "STAGE_STARTED" &&
            "acceptedDecisionEventId" in nextStart.event &&
            nextStart.event.acceptedDecisionEventId === decision.id &&
            completions.length === 1 && completion?.event.tag === "STAGE_COMPLETED" &&
            completion.event.completion.stage === step.stage &&
            canonicalJson(completion.event.artifactRefIds) === canonicalJson([step.adopted.id]) &&
            passes.length === 1 && pass?.event.tag === "CONFORMANCE_PASSED" &&
            pass.event.stage === step.stage && pass.event.contextHash === conformed.contextHash &&
            canonicalJson(pass.event.outputArtifactRefIds) === canonicalJson([step.adopted.id]),
            "PV-EXECUTION: actual Start/ACCEPT/conformance handoff invalid at " + step.stage);
          if (index < stageResults.length - 1) {
            const entry = entries[0];
            assert(entries.length === 1 && entry?.event.tag === "STAGE_ENTRY_RECORDED" &&
              entry.event.from === step.stage && entry.event.to === step.next &&
              entry.event.previousEntryEventId === entryId &&
              entry.event.cause.tag === "CONFORMANCE" &&
              entry.event.cause.completionEventId === completion.id &&
              entry.event.cause.conformanceEventId === pass.id &&
              stageResults[index + 1]?.proposing.stage === step.next,
              "PV-EXECUTION: actual causal successor entry invalid at " + step.stage + " to " + step.next);
            predecessorEntryId = entry.id;
          } else {
            assert(entries.length === 0 && step.next === "AWAITING_SIGNOFF",
              "PV-EXECUTION: R3 failed to reach sign-off without a fabricated stage successor");
          }
          console.error("PV-EXECUTION productive handoff proved " + step.stage + " → " + step.next +
            " on WorkItem " + work.id);
        }
      }
      stopAt("stage", {
        candidate,
        readiness,
        setupExit,
        ignoredStillExists: existsSync(join(target, ignored)),
        stageResults,
      });
      assert(
        work.stage === "AWAITING_SIGNOFF",
        "productive chain did not reach signoff",
      );
      const documentation = WorkItemDocumentationGitStatusSchema.parse(
        await json("GET", workPath(work.id) + "/documentation-git-status"),
      );
      assert(
        documentation.blockers.length === 0,
        "canonical documentation Git admission blocked",
      );
      const commitPath = workPath(work.id) + "/documentation-commit";
      const commitInput = {
        expectedHeadCommit: documentation.headCommit,
        expectedPaths: documentation.paths.map((path) => ({
          repositoryPath: path.repositoryPath,
          sha256: path.workingTreeSha256,
        })),
      };
      const unrelatedPath = "docs/unrelated-staged.md";
      writeFileSync(
        join(target, unrelatedPath),
        "Independent staged content\n",
      );
      command(target, ["git", "add", "--", unrelatedPath]);
      const unrelatedIndexBefore = command(target, [
        "git",
        "ls-files",
        "--stage",
        "--",
        unrelatedPath,
      ]);
      const deniedStaleHead = await request("POST", commitPath, {
        ...commitInput,
        expectedHeadCommit: "0".repeat(40),
      });
      assert(
        deniedStaleHead.status >= 400 &&
          command(target, ["git", "rev-parse", "HEAD"]) ===
            documentation.headCommit,
        "stale Git HEAD command admitted",
      );
      const recorded = WorkItemDocumentationCommitSchema.parse(
        await json("POST", commitPath, commitInput),
      );
      const gitAuthor = command(target, [
        "git",
        "show",
        "-s",
        "--format=%an%n%ae",
        recorded.gitCommit,
      ]).split("\n");
      const committedPaths = command(target, [
        "git",
        "show",
        "--format=",
        "--name-only",
        recorded.gitCommit,
      ])
        .split("\n")
        .filter(Boolean)
        .sort();
      const unrelatedIndexAfter = command(target, [
        "git",
        "ls-files",
        "--stage",
        "--",
        unrelatedPath,
      ]);
      assert(
        gitAuthor[0] === "Order certification" &&
          gitAuthor[1] === "certification@example.invalid" &&
          JSON.stringify(committedPaths) ===
            JSON.stringify([...recorded.repositoryPaths].sort()) &&
          unrelatedIndexBefore !== "" &&
          unrelatedIndexAfter === unrelatedIndexBefore &&
          !committedPaths.includes(unrelatedPath),
        "documentation commit attribution or independent staged custody differs",
      );
      const gitProof = {
        documentation,
        recorded,
        gitAuthor,
        committedPaths,
        unrelatedIndexBefore,
        unrelatedIndexAfter,
        deniedStaleHead: deniedStaleHead.status,
      };
      command(target, ["git", "reset", "--", unrelatedPath]);
      rmSync(join(target, unrelatedPath));
      const signoff = SignoffPackageSchema.parse(
        await json("GET", workPath(work.id) + "/signoff-package"),
      );
      assert(
        signoff.baselineCommit === recorded.gitCommit,
        "signoff did not bind actual documentation Git commit",
      );
      const prospectivePath =
        workPath(work.id) + "/signoff-package/artifacts?expectedPackageHash=";
      const prospective = ArtifactRefSchema.array().parse(
        await json(
          "GET",
          prospectivePath + encodeURIComponent(signoff.packageHash),
        ),
      );
      const wrongProspective = await request(
        "GET",
        prospectivePath + encodeURIComponent(hash("wrong")),
      );
      const wrongSignoff = await request(
        "POST",
        workPath(work.id) + "/signoff",
        {
          expectedPackageHash: hash("wrong"),
          approvedBy: "certification operator",
        },
      );
      assert(
        wrongProspective.status >= 400 &&
          wrongSignoff.status >= 400 &&
          ApprovalSchema.array().parse(
            await json("GET", workPath(work.id) + "/approvals"),
          ).length === 0,
        "stale signoff package produced an Approval",
      );
      let renderedSignoff: {path: string; expectedPackageHash: string; approvedBy: string; status: number} | undefined;
      // Sign-off wakes the scheduler immediately. Hold dispatch until the
      // signed task is available and its three real Drive controllers are armed.
      const executionCoordinator: typeof import("../src/daemon/coordinator.ts") =
        await import(installed("src/daemon/coordinator.ts"));
      const pauseAtIdle = (label: string) => wait(label, async () => {
        try {
          executionCoordinator.pauseCoordinatorScheduler(daemon.coordinator);
          return true;
        } catch (error) {
          if (error instanceof TypeError && error.message === "TICK_ALREADY_ACTIVE") return null;
          throw error;
        }
      });
      if (caseScope === "active" || caseScope === "execution" || caseScope === "full")
        await pauseAtIdle("idle scheduler before execution sign-off");
      const approval = caseId === "PV-APPROVAL" ? await (async () => {
        // P05 ends at the signed, idle EXECUTION boundary. Pause the actual
        // fixture scheduler (not the sign-off or mutation guard) so this case
        // does not dispatch P06/P07 work. Other selected cases prove admission.
        await pauseAtIdle("idle Approval fixture scheduler");
        const browser = await chromium.launch({headless: true, executablePath: chromium.executablePath()});
        try {
          const page = await browser.newPage({viewport: {width: 1400, height: 1000}});
          const pageErrors: string[] = [];
          page.on("pageerror", error => pageErrors.push(error.message));
          const connect = await request("POST", "/api/auth/connect-token", {}, {Authorization: "Bearer " + token});
          assert(connect.status === 200, "rendered Approval browser bootstrap refused");
          const connectToken = z.object({token: z.string()}).parse(await connect.json()).token;
          await page.goto(base + "/connect?token=" + encodeURIComponent(connectToken));
          await page.goto(base + "/?workItem=" + work.id);
          const workspace = page.getByTestId("review-workspace");
          const approvedBy = workspace.getByLabel("Approved by", {exact: true});
          const authorize = workspace.getByRole("button", {name: "Sign off exact package", exact: true});
          await approvedBy.fill("certification operator");
          const path = workPath(work.id) + "/signoff";
          const [response] = await Promise.all([
            page.waitForResponse(response => response.request().method() === "POST" &&
              new URL(response.url()).pathname === path),
            authorize.click(),
          ]);
          if (response.status() !== 200) throw new Error("rendered exact sign-off refused: " + await response.text());
          const submitted = z.strictObject({expectedPackageHash: Sha256Schema, approvedBy: z.string()})
            .parse(response.request().postDataJSON());
          assert(submitted.expectedPackageHash === signoff.packageHash && submitted.approvedBy === "certification operator",
            "rendered sign-off submitted foreign package or operator identity");
          const accepted = ApprovalSchema.parse(await response.json());
          assert(accepted.workItemId === work.id && accepted.packageHash === signoff.packageHash &&
            accepted.baselineCommit === signoff.baselineCommit && accepted.approvedBy === submitted.approvedBy,
            "rendered sign-off returned a foreign Approval");
          assert(pageErrors.length === 0, "rendered Approval page errors: " + JSON.stringify(pageErrors));
          renderedSignoff = {path, ...submitted, status: response.status()};
          return accepted;
        } finally {
          await browser.close();
        }
      })() : ApprovalSchema.parse(
        await json("POST", workPath(work.id) + "/signoff", {
          expectedPackageHash: signoff.packageHash,
          approvedBy: "certification operator",
        }),
      );
      if (caseId === "PV-APPROVAL") await wait("rendered Approval HTTP operations drained",
        async () => daemon.http.server.pendingRequests === 0 ? true : null, 180_000);
      const tasks = ExecutionTaskSchema.array().parse(
        await json("GET", workPath(work.id) + "/tasks"),
      );
      assert(
        approval.packageHash === signoff.packageHash &&
          tasks.length === 1 &&
          tasks[0]!.planTaskId === "T1",
        "actual signed execution-task materialization differs",
      );
      const task = tasks[0]!;
      // Sign-off and each completed execution drive arm a coalesced refill.
      // Retry only its in-flight-pass refusal; any other tick failure remains
      // authoritative, and no tick is used to synthesize QA settlement.
      const tick = async () => {
        const deadline = Date.now() + 10_000;
        while (Date.now() < deadline) {
          const response = await request(
            "POST",
            "/api/tick",
            {},
            { Authorization: "Bearer " + token },
          );
          if (response.status === 200) return response.json();
          const body = await response.text();
          if (!body.includes("TICK_ALREADY_ACTIVE"))
            throw new Error("Actual execution tick failed: " + body);
          await Bun.sleep(50);
        }
        throw new Error("Coordinator tick did not become available");
      };
      const admittedTick = async () => z.strictObject({
        result: z.enum(["NO_WORK", "STARTED"]),
        executionTaskId: ExecutionTaskIdSchema.nullable(),
        runId: RunIdSchema.nullable(),
      }).parse(await tick());
      if (caseScope === "active") {
        // Account cases need an idle signed task before restarting. Stop only
        // this fixture's automatic Builder through the real Cancel command.
        const dispatch = await admittedTick();
        assert(dispatch.result === "STARTED" && dispatch.executionTaskId === task.id && dispatch.runId !== null,
          "wrong signed task admitted before account checks: " + JSON.stringify(dispatch));
        const cancelled = RunSchema.parse(await json("POST", "/api/runs/" + dispatch.runId + "/cancel", {}));
        const stopped = ExecutionTaskSchema.array().parse(await json("GET", workPath(work.id) + "/tasks"));
        assert(cancelled.id === dispatch.runId && cancelled.role === "BUILDER" && cancelled.status === "CANCELLED" &&
          stopped.some(row => row.id === task.id && row.state === "BLOCKED") &&
          !daemon.coordinator.executionDrives.has(task.id), "signed task did not drain before account checks");
      }
      const approvalPath =
        workPath(work.id) + "/approvals/" + approval.id + "/artifacts";
      const currentApproval = ApprovalSchema.parse(
        await json("GET", workPath(work.id) + "/current-approval"),
      );
      const approvalHistory = ApprovalSchema.array().parse(
        await json("GET", workPath(work.id) + "/approvals"),
      );
      const closure = ArtifactRefSchema.array().parse(
        await json("GET", approvalPath),
      );
      const criteria = ArtifactRefSchema.array().parse(
        await json(
          "GET",
          approvalPath +
            "?taskId=" +
            task.id +
            "&acceptanceRef=GW-FR-CERTIFICATION",
        ),
      );
      const invalidCriterion = await request(
        "GET",
        approvalPath +
          "?taskId=" +
          task.id +
          "&acceptanceRef=FOREIGN-CRITERION",
      );
      const foreignApproval = await request(
        "GET",
        workPath(blocked.id) + "/approvals/" + approval.id + "/artifacts",
      );
      const incompleteQuery = await request(
        "GET",
        approvalPath + "?taskId=" + task.id,
      );
      // Prospective reads retain conformed snapshots. Sign-off materializes
      // immutable committed snapshots; identical material is not identical IDs.
      const identity = (rows: readonly ArtifactRef[]) => rows.map(row =>
        canonicalJson({workItemId: row.workItemId, ...currentArtifactIdentity(row)})).sort();
      assert(
        currentApproval.id === approval.id &&
          approvalHistory.length === 1 &&
          approvalHistory[0]!.id === approval.id &&
          canonicalJson(identity(closure)) === canonicalJson(identity(prospective)) &&
          closure.every(row => row.orderSource !== undefined ? row.gitCommit !== null : row.gitCommit === approval.baselineCommit) &&
          closure.some(row => row.id === approval.planArtifactRefId && row.role === "PLAN") &&
          closure.some(row => row.id === approval.r3ArtifactRefId && row.role === "R3") &&
          criteria.length === 1 &&
          criteria[0]!.repositoryPath === "docs/product.md" &&
          closure.some((row) => row.id === criteria[0]!.id) &&
          [invalidCriterion, foreignApproval, incompleteQuery].every(
            (response) => response.status >= 400,
          ),
        "signed closure/criterion identity or denial failed: " + JSON.stringify({
          approval, currentApproval, approvalHistory, closure, prospective, criteria,
          invalidCriterion: invalidCriterion.status, foreignApproval: foreignApproval.status, incompleteQuery: incompleteQuery.status,
        }),
      );
      const currentDocuments = ArtifactRefSchema.array().parse(
        await json("GET", workPath(work.id) + "/lifecycle-artifacts"),
      );
      const allDocuments = ArtifactRefSchema.array().parse(
        await json("GET", workPath(work.id) + "/artifacts"),
      );
      for (const { adopted } of stageResults) {
        assert(
          currentDocuments.some((row) => row.workItemId === adopted.workItemId &&
            canonicalJson(currentArtifactIdentity(row)) === canonicalJson(currentArtifactIdentity(adopted)) &&
            allDocuments.some(persisted => canonicalJson(persisted) === canonicalJson(row))) &&
            allDocuments.some((row) => row.id === adopted.id),
          "persisted current lifecycle material or retained adopted history missing: " + JSON.stringify({adopted, currentDocuments}),
        );
        const content = await request(
          "GET",
          "/api/artifacts/" + adopted.id + "/content",
        );
        assert(
          content.status === 200 &&
            hash(await content.text()) === adopted.sha256,
          "exact artifact content differs",
        );
      }
      // The lifecycle-content refusal belongs to the signed Approval owner,
      // not the unrelated completed execution/QA prefix of proposal proof.
      let signedContentGuard: {status: number; code: string; message: string} | undefined;
      if (caseId === "PV-APPROVAL") {
        const signedDocument = closure.find(row => row.id === approval.r3ArtifactRefId)!;
        const before = await runs(work);
        const signedWork = WorkItemSchema.parse(await json("GET", workPath(work.id)));
        assert(signedWork.stage === "EXECUTION" && before.every(run => !["RUNNING", "WAITING_FOR_INPUT"].includes(run.status)) &&
          tasks.every(task => task.state === "TODO") && daemon.coordinator.executionDrives.size === 0,
          "signed lifecycle refusal requires the actual idle EXECUTION boundary");
        const bytes = readFileSync(join(work.repositoryRoot, signedDocument.repositoryPath), "utf8");
        const denied = await request("PUT", "/api/artifacts/" + signedDocument.id + "/content",
          {expectedSha256: signedDocument.sha256, markdown: "Forbidden signed lifecycle edit"});
        signedContentGuard = {status: denied.status, ...z.object({code: z.string(), message: z.string()}).parse(await denied.json())};
        assert(signedContentGuard.status === 409 && signedContentGuard.code === "CURRENT_STATE_CONFLICT" &&
          signedContentGuard.message.includes("read-only in EXECUTION/COMPLETE") &&
          bytes === readFileSync(join(work.repositoryRoot, signedDocument.repositoryPath), "utf8") &&
          JSON.stringify(await runs(work)) === JSON.stringify(before),
          "signed lifecycle content edit was not refused without effects");
      }
      const approvalProof = {
        ...(signedContentGuard === undefined ? {} : {signedContentGuard}),
        ...(renderedSignoff === undefined ? {} : {renderedSignoff}),
        currentApproval,
        approvalHistory,
        prospective,
        closure,
        criteria,
        wrongProspective: wrongProspective.status,
        wrongSignoff: wrongSignoff.status,
        invalidCriterion: invalidCriterion.status,
        foreignApproval: foreignApproval.status,
        incompleteQuery: incompleteQuery.status,
      };
      if (caseId === "PV-APPROVAL") stopAt("git", {
        candidate, readiness, setupExit, ignoredStillExists: existsSync(join(target, ignored)),
        approval, approvalProof,
      });
      stopAt("git", {
        candidate,
        readiness,
        setupExit,
        ignoredStillExists: existsSync(join(target, ignored)),
        stageResults,
        sourceProof,
        gitProof,
        signoff,
        approval,
        approvalProof,
        tasks,
        currentDocuments,
        allDocuments,
      });
      // Only an identity whose proposition declares execution evidence runs this
      // phase. The locals are hoisted so the full lifecycle payload can still read
      // them after the scoped block; case-local scopes unwind before the block.
      let actor: any,
        allExecutionHistory: any,
        copy: any,
        duplicateAccept: any,
        duplicateTick: any;
      let executionPayload: any,
        executionTraces: any,
        finalQaHistory: any,
        finalQaSequence: any,
        finalRunIds: any;
      let finalWork: any,
        firstTick: any,
        manualStart: any,
        member: any;
      let qaBase: any,
        qaExpected: any,
        retiredAccept: any,
        retiredDisposition: any,
        retiredReport: any,
        retiredRetest: any,
        retiredSubmit: any,
        runsBeforeSettlement: any,
        stages: any,
        staleQaObservation: any,
        verified: any;
      let executionEvidence: Record<string, unknown> | undefined;
      if (
        caseScope === "full" ||
        caseScope === "execution"
      ) {
        // The previous single-case selector would shadow exact execution claims.
        rmSync(join(harness, "active-case"), {force: true});
        const edit = (from: number, to: number) => ({
          tool: "edit",
          input: {
            path: "src/value.ts",
            oldString: "export const value = " + from + ";",
            newString: "export const value = " + to + ";",
          },
          required: ["Edited"],
          forbidden: [],
        });
        const readValue = (value: number) => ({
          tool: "read",
          input: { path: "src/value.ts" },
          required: ["export const value = " + value + ";"],
          forbidden: [],
        });
        const message = (text: string) => ({
          tag: "AGENT_MESSAGE_FINAL",
          text,
          evidence: [],
        });
        const pass = {
          tag: "REVIEW_PASSED",
          minimumChange: "MINIMUM_SUFFICIENT",
          minimumChangeSummary: null,
          evidence: [],
        };
        const executionCase = (
          role: "BUILDER" | "REMEDIATOR" | "REVIEWER",
          steps: unknown[],
          finalEvents: unknown[],
          continuations: unknown[] = [],
        ) =>
          launchRegistered(
            {
              role,
              task,
              prompt: "Order execution role: " + role,
              forbiddenTools: role === "REVIEWER" ? ["edit", "write", "patch"] : [],
              requiredContext: [productMarker],
              forbiddenContext: [dependencyMarker],
              steps,
              finalEvents,
              continuations,
            },
          );
        const builder = executionCase(
          "BUILDER",
          [readValue(1), edit(1, 2)],
          [{ tag: "GATE_CHECKPOINT_REQUESTED", gateId: "test" }],
          [
            {
              prompt: "Coordinator checkpoint result:",
              requiredContext: ["GATE_PASSED"],
              forbiddenContext: [dependencyMarker],
              steps: [edit(2, 3)],
              finalEvents: [
                message("Candidate prepared for independent validation."),
              ],
            },
          ],
        );
        const remediator = executionCase(
          "REMEDIATOR",
          [readValue(3), edit(3, 2)],
          [message("Corrected the proven test failure.")],
        );
        // OpenCode excludes denied tools before invocation. Check the actual
        // advertised set on every request and read the remediated value.
        const reviewer = executionCase("REVIEWER", [readValue(2)], [pass]);
        // Every decision still passes through authenticated /api/tick. Preserve
        // automatic coalesced refills and the original first dispatch evidence.
        let firstTick: Awaited<ReturnType<typeof admittedTick>> | undefined;
        await executionCoordinator.startCoordinatorScheduler(daemon.coordinator, admittedTick, async () => {
          firstTick = await admittedTick();
          return firstTick;
        });
        assert(firstTick?.result === "STARTED" && firstTick.executionTaskId === task.id,
          "signed task did not start at the first armed tick: " + JSON.stringify(firstTick));
        const executionTraces = [];
        for (const drive of [builder, remediator, reviewer]) {
          const selected = await wait("signed " + drive.scenario.role + " Run", async () => {
            const owners = (await runs(work)).filter(row =>
              // The first reviewer intentionally fails its V3 gate before a
              // model is invoked. Keep that history for the V3 assertion below.
              row.executionTaskId === task.id && row.role === drive.scenario.role && row.status === "RUNNING");
            assert(owners.length <= 1, "ambiguous signed " + drive.scenario.role + " Run");
            return owners[0] ?? null;
          });
          await drive.register(selected, approval.id);
          executionTraces.push(await settle(drive));
          // Drive has sent the last reply. The coordinator still has to
          // validate it and commit the independent review before readback.
          if (drive === reviewer) {
            const terminal = await waitRun(work, selected, "COMPLETED");
            assert(terminal.terminalClassification === "CANDIDATE_DONE",
              "unexpected final reviewer classification: " + terminal.terminalClassification);
          }
        }
        assert(executionTraces.length === 3 &&
          [builder, remediator, reviewer].every(drive => existsSync(join(drive.dir, "session-readback.json")) &&
            existsSync(join(drive.dir, "settled"))), "unclaimed or unsettled execution scenario");
        const executionRuns = (await runs(work)).filter(
          (run) => run.executionTaskId === task.id,
        );
        const executionHistory = await Promise.all(
          executionRuns.map(async (run) => ({
            run,
            events: await events(run),
          })),
        );
        for (const row of executionHistory) {
          for (const event of row.events) {
            const payload = event.event;
            if (payload.tag === "CANDIDATE_STATE_RECORDED") {
              const response = await request(
                "GET",
                "/api/runs/" +
                  row.run.id +
                  "/evidence?path=" +
                  encodeURIComponent(payload.patch.relativePath),
              );
              if (!response.ok)
                throw new Error("Actual candidate patch evidence not readable");
              const bytes = await response.arrayBuffer();
              assert(
                "sha256:" +
                  createHash("sha256")
                    .update(new Uint8Array(bytes))
                    .digest("hex") ===
                  payload.patch.sha256,
                "Candidate patch evidence hash mismatch",
              );
              assert(
                JSON.stringify(payload.changedPaths) ===
                  JSON.stringify(["src/value.ts"]),
                "Candidate changed paths exceeded signed scope",
              );
            }
          }
        }
        assert(
          executionHistory.some(
            (row) =>
              row.run.role === "BUILDER" &&
              row.events.some(
                (event) =>
                  event.event.tag === "GATE_PASSED" &&
                  event.event.gateId === "test",
              ),
          ),
          "real signed checkpoint missing",
        );
        assert(
          executionHistory.some(
            (row) =>
              row.run.role === "REVIEWER" &&
              row.events.some(
                (event) =>
                  event.event.tag === "VALIDATION_FAILED" &&
                  event.event.stage === "V3" &&
                  event.event.classification === "TEST_FAILURE",
              ),
          ),
          "actual V3 test failure missing",
        );
        const finalReviewer = executionHistory.findLast(
          (row) =>
            row.run.role === "REVIEWER" &&
            row.run.terminalClassification === "CANDIDATE_DONE",
        );
        if (!finalReviewer) throw new Error("Missing final independent review");
        const member = finalReviewer.events.find(
          (event) => event.event.tag === "CANDIDATE_RECORDED",
        );
        if (member?.event.tag !== "CANDIDATE_RECORDED")
          throw new Error("Missing final candidate proof");
        const governanceGate = finalReviewer.events.find(
          (event) =>
            event.event.tag === "GATE_PASSED" &&
            event.event.gateId === "architecture",
        );
        assert(
          governanceGate !== undefined,
          "V5 actual governance fitness gate was not executed",
        );
        const minimumChange = finalReviewer.events.find(
          (event) => event.event.tag === "REVIEW_PASSED",
        );
        assert(
          minimumChange?.event.tag === "REVIEW_PASSED" &&
            minimumChange.event.minimumChange === "MINIMUM_SUFFICIENT",
          "V6 explicit minimum-change result missing",
        );
        const validationIds = member.event.validationEventIds;
        const stages = validationIds.map((id) => {
          const event = finalReviewer.events.find(
            (value) => value.id === id,
          )?.event;
          if (event?.tag !== "VALIDATION_PASSED")
            throw new Error("Invalid candidate validation binding");
          return event.stage;
        });
        assert(
          JSON.stringify(stages) ===
            JSON.stringify(["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7"]),
          "final V0-V7 proof incomplete",
        );
        const qaBase = workPath(work.id) + "/approvals/" + approval.id;
        const qaHistory = async () =>
          CandidateReviewEventSchema.array().parse(
            await json("GET", qaBase + "/qa-events"),
          );
        const opened = (await qaHistory())[0];
        if (opened?.event.tag !== "OPENED")
          throw new Error("Candidate acceptance round not opened");
        const qaExpected = {
          expectedCandidateHash: opened.event.candidateHash,
          expectedReviewSequence: opened.sequence,
        };
        // Isolated inspection is a read-only preparation: it must not settle
        // Acceptance, consume the hold, change the Approval or append an event.
        const inspectionBefore = {
          work: canonicalJson(WorkItemSchema.parse(await json("GET", workPath(work.id)))),
          approval: canonicalJson(
            ApprovalSchema.parse(
              await json("GET", workPath(work.id) + "/current-approval"),
            ),
          ),
          qa: canonicalJson(await qaHistory()),
        };
        // Observe the same active round during isolated inspection. Once
        // VERIFIED commits, only the historical read remains available.
        const [copy, activeHistory] = await Promise.all([
          json("POST", qaBase + "/qa/prepare-test-copy", {
            ...qaExpected,
            taskId: task.id,
            candidateEventId: member.id,
          }),
          json("GET", qaBase + "/qa-events?expectedReviewSequence=" + opened.sequence),
        ]);
        assert(canonicalJson(CandidateReviewEventSchema.array().parse(activeHistory)) === inspectionBefore.qa,
          "active review observation differs from the inspected round");
        const inspectionAfter = {
          work: canonicalJson(WorkItemSchema.parse(await json("GET", workPath(work.id)))),
          approval: canonicalJson(
            ApprovalSchema.parse(
              await json("GET", workPath(work.id) + "/current-approval"),
            ),
          ),
          qa: canonicalJson(await qaHistory()),
        };
        assert(
          canonicalJson(inspectionBefore) === canonicalJson(inspectionAfter),
          "isolated test-copy inspection mutated WorkItem, Approval or QA history",
        );
        if (typeof copy !== "string")
          throw new Error("Invalid test copy result");
        assert(
          copy !== target &&
            readFileSync(join(copy, "src/value.ts"), "utf8") ===
              "export const value = 2;\n",
          "actual candidate replay failed",
        );
        assert(
          readFileSync(join(target, "src/value.ts"), "utf8") ===
            "export const value = 1;\n",
          "canonical target was mutated",
        );
        const actor = "certification operator";
        const qaRefusal = async (path: string, body: unknown) => {
          const response = await request("POST", path, body);
          const parsed = z
            .object({ code: z.string(), message: z.string() })
            .safeParse(await response.json());
          return {
            status: response.status,
            code: parsed.success ? parsed.data.code : null,
            message: parsed.success ? parsed.data.message : null,
          };
        };
        // §9.5 CL-T05: sign-off is the only productive trigger. The coordinator
        // admits the signed task through its BUILDER/checkpoint/REVIEWER roles,
        // then settles Acceptance itself. No human QA mutation and no manual
        // task Start exist in the current flow; historical decoding is not a
        // live gate and is not synthesized here.
        const runsBeforeSettlement = (await runs(work)).filter(
          (run) => run.executionTaskId === task.id,
        );
        assert(
          runsBeforeSettlement.length > 0 &&
            runsBeforeSettlement.every((run) =>
              ["COMPLETED", "FAILED", "BLOCKED", "CANCELLED"].includes(
                run.status,
              ),
            ),
          "signed execution did not settle before automatic QA",
        );
        // Automatic settlement runs on the coordinator's coalesced refill
        // after the final independent review commits; no human QA command is
        // admitted. Observe the resulting terminal state, never synthesize it.
        const finalWork = await wait(
          "automatic QA settlement",
          async () => {
            const current = WorkItemSchema.parse(
              await json("GET", workPath(work.id)),
            );
            return current.stage === "COMPLETE" ? current : null;
          },
          60_000,
        );
        assert(
          finalWork.stage === "COMPLETE" &&
            finalWork.status === "COMPLETE" &&
            finalWork.outcome === "CANDIDATE_DONE",
          "automatic QA settlement did not finalize WorkItem",
        );
        const finalQaHistory = await qaHistory();
        const verified = finalQaHistory.findLast(
          (event) => event.event.tag === "VERIFIED",
        );
        assert(
          verified?.event.tag === "VERIFIED" &&
            verified.actor === null &&
            verified.event.roundEventId === opened.id &&
            verified.event.candidateHash === opened.event.candidateHash &&
            verified.event.resolvedLegacyFindings.length === 0 &&
            canonicalJson(verified.event.candidateMembers) ===
              canonicalJson([[task.id, member.id]]),
          "coordinator VERIFIED was not appended with exact current membership",
        );
        assert(
          finalQaHistory.length === 2 &&
            finalQaHistory.map((event) => event.event.tag).join(",") ===
              "OPENED,VERIFIED",
          "human QA events were admitted into the current certification stream",
        );
        const finalQaSequence = finalQaHistory.at(-1)!.sequence;
        const completedObservation = await request(
          "GET",
          qaBase + "/qa-events?expectedReviewSequence=" + finalQaSequence,
        );
        const staleQaObservation = await request(
          "GET",
          qaBase + "/qa-events?expectedReviewSequence=" + (finalQaSequence - 1),
        );
        assert(
          canonicalJson(await qaHistory()) === canonicalJson(finalQaHistory) &&
            completedObservation.status === 409 && staleQaObservation.status === 409,
          "QA observation identity not enforced",
        );
        // Every superseded human mutation is refused at its actual route with
        // the exact current discriminator; none can change the settled proof.
        const qaCommandBody = { ...qaExpected, actor };
        const retiredReport = await qaRefusal(qaBase + "/qa/report", {
          ...qaCommandBody,
          taskId: task.id,
          candidateEventId: member.id,
          acceptanceRefs: ["GW-FR-CERTIFICATION"],
          expected: "The export is 2",
          observed: "Retired human QA report",
          reproduction: "Read src/value.ts in the isolated candidate",
          impact: "Signed export criterion",
          evidence: [],
        });
        const retiredSubmit = await qaRefusal(qaBase + "/qa/submit", {
          ...qaCommandBody,
          findingIds: [verified.id],
        });
        const retiredRetest = await qaRefusal(qaBase + "/qa/retest-failed", {
          ...qaCommandBody,
          findingId: verified.id,
          observed: "Retired human retest",
          rationale: "Retired command",
          evidence: [],
        });
        const retiredDisposition = await qaRefusal(
          qaBase + "/qa/disposition",
          {
            ...qaCommandBody,
            findingId: verified.id,
            outcome: "RESOLVED",
            rationale: "Retired human disposition",
            followupWorkItemId: null,
            withdrawalAttestation: null,
          },
        );
        const retiredAccept = await qaRefusal(
          qaBase + "/qa/accept",
          qaCommandBody,
        );
        const duplicateAccept = await qaRefusal(
          qaBase + "/qa/accept",
          qaCommandBody,
        );
        const manualStart = await qaRefusal(
          workPath(work.id) + "/tasks/" + task.id + "/start",
          {},
        );
        for (const guard of [
          retiredReport,
          retiredSubmit,
          retiredRetest,
          retiredDisposition,
          retiredAccept,
          duplicateAccept,
        ]) {
          assert(
            guard.status === 404 &&
              guard.code === "NOT_FOUND" &&
              guard.message === "API route not found",
            "retired human QA command was not refused: " +
              JSON.stringify(guard),
          );
        }
        assert(
          manualStart.status === 404 &&
            manualStart.code === "NOT_FOUND" &&
            manualStart.message === "API route not found",
          "retired task Start route was not refused: " +
            JSON.stringify(manualStart),
        );
        // A repeat decision pass and a duplicate retired Accept cannot append a
        // second VERIFIED, dispatch another task or alter WorkItem history.
        const duplicateTick = await tick();
        assert(
          duplicateTick.result === "NO_WORK",
          "repeat tick dispatched a task after completion",
        );
        const finalRunIds = (await runs(work))
          .filter((run) => run.executionTaskId === task.id)
          .map((run) => run.id);
        assert(
          canonicalJson(finalRunIds) ===
            canonicalJson(runsBeforeSettlement.map((run) => run.id)) &&
            JSON.stringify(await qaHistory()) ===
              JSON.stringify(finalQaHistory),
          "automatic settlement replayed a task or duplicated final proof",
        );
        const allExecutionHistory = await Promise.all(
          (await runs(work))
            .filter((run) => run.executionTaskId === task.id)
            .map(async (run) => ({ run, events: await events(run) })),
        );
        const executionPayload = {
          firstTick,
          duplicateTick,
          executionTraces,
          executionHistory: allExecutionHistory,
          stages,
          qaHistory: finalQaHistory,
          verified,
          retiredReport,
          retiredSubmit,
          retiredRetest,
          retiredDisposition,
          retiredAccept,
          duplicateAccept,
          manualStart,
          runsBeforeSettlement: runsBeforeSettlement.map((run) => run.id),
          finalRunIds,
          copyValue: readFileSync(join(copy, "src/value.ts"), "utf8"),
          targetValue: readFileSync(join(target, "src/value.ts"), "utf8"),
        };
        if (caseId === "PV-EXECUTION") {
          // Black-box terminal verification: one real signed WorkItem across
          // public HTTP, persisted Runs, QA, and the unmocked Workbench.
          const observedWork = WorkItemSchema.parse(await json("GET", workPath(work.id)));
          const observedApproval = ApprovalSchema.parse(await json("GET", workPath(work.id) + "/current-approval"));
          const observedTasks = ExecutionTaskSchema.array().parse(await json("GET", workPath(work.id) + "/tasks"));
          const observedQa = await qaHistory();
          const observedRuns = await runs(work);
          assert(observedWork.id === work.id && observedWork.stage === "COMPLETE" &&
            observedWork.status === "COMPLETE" && observedWork.outcome === "CANDIDATE_DONE" &&
            observedApproval.id === approval.id && observedApproval.workItemId === work.id &&
            observedTasks.length === 1 && observedTasks[0]?.id === task.id &&
            observedTasks[0]?.approvalId === approval.id &&
            observedTasks[0]?.state === "CANDIDATE_DONE" &&
            observedQa.length === 2 && observedQa[0]?.event.tag === "OPENED" &&
            observedQa[1]?.event.tag === "VERIFIED" &&
            observedQa.every(event => event.approvalId === approval.id) &&
            allExecutionHistory.every(row => row.run.workItemId === work.id &&
              row.run.executionTaskId === task.id && row.events.every(event => event.runId === row.run.id)),
            "PV-EXECUTION: signed execution/QA did not settle the original WorkItem");
          const deniedStart = await request("POST", workPath(work.id) + "/runs", {mode: "INTERACTIVE"});
          assert(deniedStart.status >= 400 &&
            canonicalJson(await runs(work)) === canonicalJson(observedRuns) &&
            canonicalJson(await qaHistory()) === canonicalJson(observedQa),
            "PV-EXECUTION: terminal WorkItem admitted another Start or duplicated QA evidence");
          const browser = await chromium.launch({headless: true, executablePath: chromium.executablePath()});
          try {
            const page = await browser.newPage({viewport: {width: 1366, height: 768}});
            const pageErrors: string[] = [];
            const browserMutations: string[] = [];
            page.on("pageerror", error => pageErrors.push(error.message));
            page.on("request", request => {
              if (new URL(request.url()).pathname.startsWith("/api/") && request.method() !== "GET")
                browserMutations.push(request.method() + " " + new URL(request.url()).pathname);
            });
            const tokenResponse = await request("POST", "/api/auth/connect-token", {},
              {Authorization: "Bearer " + token});
            assert(tokenResponse.status === 200, "PV-EXECUTION: browser session unavailable");
            const connectToken = z.object({token: z.string()}).parse(await tokenResponse.json()).token;
            await page.goto(base + "/connect?token=" + encodeURIComponent(connectToken));
            await page.goto(base + "/?workItem=" + work.id);
            await page.getByTestId("work-item-workspace").waitFor({state: "visible"});
            const rail = page.getByTestId("workflow-rail");
            const terminal = rail.getByRole("button", {name: "Inspect Complete", exact: true});
            await terminal.waitFor({state: "visible"});
            assert(await terminal.getAttribute("aria-current") === "step",
              "PV-EXECUTION: Workbench did not present the persisted terminal stage");
            await rail.getByRole("button", {name: "Inspect Research", exact: true}).click();
            assert(await terminal.getAttribute("aria-current") === "step",
              "PV-EXECUTION: historical inspection changed the active terminal owner");
            await page.reload();
            await page.getByTestId("work-item-workspace").waitFor({state: "visible"});
            assert(await page.getByTestId("workflow-rail").getByRole("button",
              {name: "Inspect Complete", exact: true}).getAttribute("aria-current") === "step" &&
              pageErrors.length === 0 && browserMutations.length === 0 &&
              canonicalJson(await runs(work)) === canonicalJson(observedRuns) &&
              canonicalJson(await qaHistory()) === canonicalJson(observedQa),
              "PV-EXECUTION: real browser readback/reload mutated or lost final WorkItem evidence");
          } finally {
            await browser.close();
          }
          console.error("PV-EXECUTION productive E2E verified IDEA → R1 → R2 → DESIGN → PLAN → R3 → " +
            "AWAITING_SIGNOFF → EXECUTION → AWAITING_ACCEPTANCE → COMPLETE on WorkItem " + work.id);
        }
        stopAt("execution", {
          candidate,
          readiness,
          setupExit,
          ignoredStillExists: existsSync(join(target, ignored)),
          stageResults,
          sourceProof,
          gitProof,
          signoff,
          approval,
          approvalProof,
          tasks,
          currentDocuments,
          allDocuments,
          execution: executionPayload,
          staleQaObservation: staleQaObservation.status,
        });
        executionEvidence = {
          verified,
          actor,
          allExecutionHistory,
          copy,
          duplicateAccept,
          duplicateTick,
          executionPayload,
          executionTraces,
          finalQaHistory,
          finalQaSequence,
          finalRunIds,
          finalWork,
          firstTick,
          manualStart,
          member,
          qaBase,
          qaExpected,
          retiredAccept,
          retiredDisposition,
          retiredReport,
          retiredRetest,
          retiredSubmit,
          runsBeforeSettlement,
          stages,
          staleQaObservation,
        };
      }
      if (executionEvidence !== undefined) {
        ({
          verified,
          actor,
          allExecutionHistory,
          copy,
          duplicateAccept,
          duplicateTick,
          executionPayload,
          executionTraces,
          finalQaHistory,
          finalQaSequence,
          finalRunIds,
          finalWork,
          firstTick,
          manualStart,
          member,
          qaBase,
          qaExpected,
          retiredAccept,
          retiredDisposition,
          retiredReport,
          retiredRetest,
          retiredSubmit,
          runsBeforeSettlement,
          stages,
          staleQaObservation,
        } = executionEvidence);
      }
      const failureCases: Record<
        string,
        {
          run: Run;
          events: readonly RunEvent[];
          responseStatus?: number;
          refusalCode?: string;
          beforeRun?: Run;
          beforeEvents?: readonly RunEvent[];
          beforeRunIds?: readonly string[];
          afterRunIds?: readonly string[];
        }
      > = {};
      const failure = async (
        item: WorkItem,
        run: Run,
        id: string,
        responseStatus?: number,
      ) => {
        const failed = await waitRun(item, run, "FAILED");
        const history = await events(run);
        assert(
          failed.terminalClassification === "PRECONDITION_FAILED" &&
            history.some(
              (event) => event.event.tag === "PRODUCTIVE_INVOCATION_FAILED",
            ) &&
            !history.some((event) => event.event.tag === "PROVIDER_FAILED"),
          "incorrect local failure origin " + id,
        );
        failureCases[id] = { run: failed, events: history, responseStatus };
      };
      const refusedWithoutEffect = async (
        item: WorkItem,
        run: Run,
        id: string,
        invoke: () => Promise<Response>,
      ) => {
        const beforeRun = await currentRun(item, run);
        const beforeEvents = await events(run);
        const beforeRunIds = (await runs(item)).map((member) => member.id);
        const response = await invoke();
        const refusal = z.object({ code: z.string() }).parse(await response.json());
        const afterRun = await currentRun(item, run);
        const afterEvents = await events(run);
        const afterRunIds = (await runs(item)).map((member) => member.id);
        assert(
          response.status === 409 &&
            refusal.code === "STAGE_CONTINUATION_REQUIRED" &&
            afterRun.status === "WAITING_FOR_INPUT" &&
            canonicalJson(afterRun) === canonicalJson(beforeRun) &&
            canonicalJson(afterEvents) === canonicalJson(beforeEvents) &&
            canonicalJson(afterRunIds) === canonicalJson(beforeRunIds),
          "interactive material drift admitted an effect " + id,
        );
        failureCases[id] = {
          run: afterRun,
          events: afterEvents,
          responseStatus: response.status,
          refusalCode: refusal.code,
          beforeRun,
          beforeEvents,
          beforeRunIds,
          afterRunIds,
        };
      };
      // Independent canonical source/workspace failures, after successful end-to-end acceptance.
      const unresolved = await create("Unresolved project instruction");
      mkdirSync(join(target, "unresolved"));
      writeFileSync(
        join(target, "unresolved/AGENTS.md"),
        "# Unresolved project instructions\n",
      );
      try {
        await failure(unresolved, await begin(unresolved), "OC-37");
      } finally {
        rmSync(join(target, "unresolved"), { recursive: true, force: true });
      }
      const occupied = await create("Unavailable materialization root");
      const workspaceRoot = runtime.statePaths(state).workspaces,
        workspaceBackup = workspaceRoot + "-certification-backup";
      renameSync(workspaceRoot, workspaceBackup);
      writeFileSync(workspaceRoot, "occupied");
      try {
        await failure(occupied, await begin(occupied), "OC-38");
        assert(
          readFileSync(workspaceRoot, "utf8") === "occupied",
          "materialization overwrote occupied root",
        );
      } finally {
        rmSync(workspaceRoot);
        renameSync(workspaceBackup, workspaceRoot);
      }
      const escape = await create("Escaping instruction symlink");
      mkdirSync(join(target, "escape"));
      const outside = join(root, "outside-AGENTS.md");
      writeFileSync(outside, "# External instructions\n");
      symlinkSync(outside, join(target, "escape/AGENTS.md"));
      try {
        await failure(escape, await begin(escape), "OC-39");
      } finally {
        rmSync(join(target, "escape"), { recursive: true, force: true });
      }
      const waitingCase = () =>
        launch({
          prompt: "Order lifecycle stage: R1",
          requiredContext: [sourceMarker],
          forbiddenContext: [dependencyMarker],
          steps: [],
          finalEvents: [
            {
              tag: "HUMAN_INPUT_REQUESTED",
              category: "INFORMATION",
              question: "Confirm current canonical facts.",
            },
          ],
        });
      const waiting = async (title: string) => {
        const item = await create(title),
          scenario = waitingCase(),
          run = await begin(item);
        const active = await waitRun(item, run, "WAITING_FOR_INPUT");
        const question = await waitEvent(item, run, "HUMAN_INPUT_REQUESTED");
        await settle(scenario);
        return { item, run: active, question };
      };
      const drift = await waiting(
        "Tracked source changes during interactive Research",
      );
      const valuePath = join(target, "src/value.ts"),
        valueBefore = readFileSync(valuePath, "utf8");
      writeFileSync(valuePath, "export const value = 44;\n");
      try {
        await refusedWithoutEffect(drift.item, drift.run, "OC-48", () =>
          request(
            "POST",
            "/api/runs/" + drift.run.id + "/input",
            { text: "Continue", requestEventId: drift.question.id },
          ),
        );
      } finally {
        writeFileSync(valuePath, valueBefore);
      }
      const instructionDrift = await waiting(
        "Project instruction changes during Research",
      );
      const instructionPath = join(target, "AGENTS.md"),
        instructionBefore = readFileSync(instructionPath, "utf8");
      writeFileSync(
        instructionPath,
        instructionBefore + "\nNew canonical project constraint.\n",
      );
      try {
        await refusedWithoutEffect(instructionDrift.item, instructionDrift.run, "OC-49", () =>
          request(
            "POST",
            "/api/runs/" + instructionDrift.run.id + "/input",
            { text: "Continue", requestEventId: instructionDrift.question.id },
          ),
        );
      } finally {
        writeFileSync(instructionPath, instructionBefore);
      }
      // Two real saved simulated credentials; only the actual Order command
      // may switch their selected identity during the certification exercise.
      const secondaryControl = await opAccount.startOpenCodeAccountControl(state, env);
      try {
        await secondaryControl.client.credential.create({
          integrationID: "opencode",
          label: "certification secondary",
          value: {
            type: "oauth",
            methodID: "device",
            refresh: "order-secondary-refresh",
            access: "order-secondary-access",
            expires: Date.now() + 86_400_000,
            metadata: {
              orgName: "Secondary certification",
              server: simulationConsoleServer,
            },
          },
          activate: false,
        });
      } finally {
        await opAccount.stopOpenCodeAccountControl(secondaryControl);
      }
      // Leave only the intended dialogue eligible for automatic continuation.
      for (const prior of [drift, instructionDrift])
        await json("POST", "/api/runs/" + prior.run.id + "/cancel", {});
      const restart = await waiting("Research awaiting an answer at restart");
      const sourceBeforeActive = WorkItemSourceSnapshotSchema.parse(
        await json("GET", workPath(restart.item.id) + "/source"),
      );
      const configBeforeActive = await configState();
      const activeSourceDenials = await Promise.all([
        request("PUT", workPath(restart.item.id) + "/source", {
          expectedSha256: sourceBeforeActive.sha256,
          markdown: sourceBeforeActive.markdown + "\nDenied edit.\n",
        }),
        request("PUT", workPath(restart.item.id) + "/source/body", {
          expectedSha256: sourceBeforeActive.sha256,
          bodyMarkdown: sourceBeforeActive.bodyMarkdown + "\nDenied edit.\n",
        }),
        request("PATCH", workPath(restart.item.id) + "/title", {
          expectedSourceSha256: sourceBeforeActive.sha256,
          title: "Denied title",
        }),
        request("PATCH", workPath(restart.item.id) + "/archive", {
          expectedArchived: false,
          archived: true,
        }),
      ]).then((rows) => rows.map((response) => response.status));
      const instructionBeforeActive = await instructionState();
      const activeModelRow = instructionBeforeActive.configuration.projectSettings.find(
        (settings) => settings.projectId === certifiedProjectId && settings.repositoryRoot === target,
      );
      assert(activeModelRow !== undefined, "active-work Project model row is absent");
      const deniedProjectModel = withProjectRow(instructionBeforeActive.configuration, {
        ...activeModelRow,
        defaultModel: { providerID: "simulation", id: "different-model" },
      });
      // Live productive mutations are exact Project rows, not global values.
      const activeSettingsDenials = await Promise.all([
        request("PUT", "/api/settings/agent-instructions", {
          configuration: deniedProjectModel,
          expectedSha256: instructionBeforeActive.sha256,
        }),
        request("PUT", "/api/settings/reference-roots", {
          expectedConfigSha256: configBeforeActive.sha256,
          projectId: certifiedProjectId,
          repositoryRoot: target,
          referenceRoots: [refs],
        }),
        request("POST", "/api/settings/repositories/disconnect", {
          repositoryRoot: target,
          expectedConfigSha256: configBeforeActive.sha256,
        }),
      ]).then((rows) => rows.map((response) => response.status));
      // The retired global endpoint is proved separately: it is not a live
      // productive mutation path and must not appear in the live denial set.
      const retiredModelDenial = await request("PUT", "/api/settings/model", {
        expectedConfigSha256: configBeforeActive.sha256,
        model: { providerID: "simulation", id: "different-model" },
      });
      assert(
        retiredModelDenial.status >= 400,
        "retired /api/settings/model remained mutable during active work",
      );
      assert(
        (await instructionState()).sha256 === instructionBeforeActive.sha256,
        "active Run admitted a Project-scoped model mutation",
      );
      const sourceAfterActive = WorkItemSourceSnapshotSchema.parse(
        await json("GET", workPath(restart.item.id) + "/source"),
      );
      const configAfterActive = await configState();
      assert(
        activeSourceDenials.every((status) => status >= 400) &&
          sourceAfterActive.sha256 === sourceBeforeActive.sha256 &&
          readFileSync(join(target, sourceBeforeActive.path), "utf8") ===
            sourceBeforeActive.markdown,
        "active Run admitted source mutation",
      );
      assert(
        activeSettingsDenials.every((status) => status >= 400) &&
          configAfterActive.sha256 === configBeforeActive.sha256,
        "active Run admitted configuration mutation",
      );
      const activeMutationProof = {
        sourceBeforeActive,
        sourceAfterActive,
        configBeforeActive,
        configAfterActive,
        activeSourceDenials,
        activeSettingsDenials,
      };
      const accountState = async () =>
        OpenCodeAccountStateSchema.parse(
          await json("GET", "/api/opencode/accounts"),
        );
      const blockedAccounts = await accountState();
      assert(
        blockedAccounts.activeAccountId !== null &&
          blockedAccounts.mutationBlockers.includes("ACTIVE_RUN"),
        "account mutation guard missing",
      );
      const accountId = blockedAccounts.activeAccountId!;
      const secondaryAccount = blockedAccounts.accounts.find(
        (account) => account.label === "certification secondary",
      );
      assert(
        secondaryAccount !== undefined && !secondaryAccount.active,
        "secondary credential not inactive",
      );
      const secondaryUrl =
        "/api/opencode/accounts/" + encodeURIComponent(secondaryAccount.id);
      const boundBefore = daemon.coordinator.activeProviders.get(
        restart.run.id,
      )?.trustedAccountId;
      assert(
        boundBefore === accountId,
        "active productive session was not bound to the selected credential",
      );
      const accountUrl =
        "/api/opencode/accounts/" + encodeURIComponent(accountId);
      const activeRejections = await Promise.all([
        request("POST", secondaryUrl + "/activate", {
          expectedActiveAccountId: accountId,
        }),
        request("DELETE", accountUrl, { expectedActiveAccountId: accountId }),
        request("POST", "/api/opencode/accounts/login", {
          label: "Blocked account",
        }),
        request("PATCH", accountUrl, { label: "Blocked rename" }),
      ]).then((responses) =>
        Promise.all(
          responses.map(async (response) => {
            const failure = z
              .object({ code: z.string(), message: z.string() })
              .parse(await response.json());
            assert(
              response.status === 409 &&
                failure.code === "CURRENT_STATE_CONFLICT" &&
                failure.message.includes("ACTIVE_RUN"),
              "active account mutation bypassed its owner",
            );
            return response.status;
          }),
        ),
      );
      assert(
        activeRejections.length === 4,
        "active Run rejection proof incomplete",
      );
      assert(
        (await accountState()).activeAccountId === accountId &&
          daemon.coordinator.activeProviders.get(restart.run.id)
            ?.trustedAccountId === boundBefore,
        "blocked mutation altered active integration",
      );
      const loss = await create("Interrupted live Research turn");
      const pending = launch({
        prompt: "Order lifecycle stage: R1",
        requiredContext: [sourceMarker],
        forbiddenContext: [dependencyMarker],
        steps: [],
        fault: "stall",
      });
      const activeLoss = await begin(loss);
      const trace = join(pending.dir, "requests.jsonl");
      await wait("submitted live Research turn", async () =>
        existsSync(trace) && readFileSync(trace, "utf8").split("\n").slice(0, -1).some(line => {
          const event = JSON.parse(line);
          return event.kind === "fault-request" && event.fault === "stall";
        }) ? true : null);
      const inFlight = await currentRun(loss, activeLoss);
      assert(inFlight.status === "RUNNING" && inFlight.providerSessionId !== null &&
        daemon.coordinator.activeProviders.has(inFlight.id), "no live provider at interruption");
      // Capture the actual submitted turn before clean shutdown writes its
      // disposition. Drain the physical processes before booting that image.
      const paths = runtime.statePaths(state);
      const crashImage = join(root, "submitted.sqlite3");
      const lossEvidence = join(paths.evidence, inFlight.id);
      const capturedEvidence = join(root, "submitted-evidence");
      writeFileSync(crashImage, daemon.coordinator.database.serialize(), { mode: 0o600 });
      cpSync(lossEvidence, capturedEvidence, { recursive: true, verbatimSymlinks: true });
      await daemon.stop();
      await stopChild(pending.child);
      children.delete(pending.child);
      for (const suffix of ["", "-wal", "-shm"]) {
        if (existsSync(paths.database + suffix))
          renameSync(paths.database + suffix, join(root, "drained.sqlite3" + suffix));
      }
      renameSync(lossEvidence, join(root, "drained-evidence"));
      renameSync(capturedEvidence, lossEvidence);
      renameSync(crashImage, paths.database);
      const continuation = waitingCase();
      daemon = await server.startOrderDaemon(env);
      const openedAgain = await request(
        "POST",
        "/api/auth/connect-token",
        {},
        { Authorization: "Bearer " + token },
      );
      if (openedAgain.status !== 200)
        throw new Error("Restart token admission failed");
      const minted = (await openedAgain.json()) as { token: string };
      const reconnected = await fetch(
        base + "/connect?token=" + encodeURIComponent(minted.token),
        { redirect: "manual" },
      );
      assert(reconnected.status === 303, "Restart browser bootstrap failed");
      cookie = reconnected.headers.get("set-cookie")?.split(";")[0] ?? "";
      const linked = await wait("linked Research successor", async () => {
        const history = await runs(restart.item);
        assert(history.length <= 2, "duplicate linked continuation");
        return history.find(row => row.id !== restart.run.id) ?? null;
      });
      const resumed = await waitRun(restart.item, linked, "WAITING_FOR_INPUT");
      await settle(continuation);
      const retired = await currentRun(restart.item, restart.run);
      const originalEvents = await events(restart.run);
      const linkedEvents = await events(resumed);
      const start = linkedEvents[0]?.event;
      assert(retired.status === "CANCELLED" && retired.terminalClassification === null &&
        start?.tag === "STAGE_STARTED" && start.continuedFromRunId === retired.id &&
        resumed.providerSessionId !== null && resumed.providerSessionId !== restart.run.providerSessionId &&
        originalEvents.some(row => canonicalJson(row) === canonicalJson(restart.question)) &&
        ![...originalEvents, ...linkedEvents].some(row =>
          row.event.tag === "HUMAN_INPUT_RECEIVED" || row.event.tag === "PROVIDER_FAILED"),
        "restart lost the settled question, fabricated input or reused the prior session");
      await json("POST", "/api/runs/" + resumed.id + "/cancel", {});
      const interrupted = await waitRun(loss, activeLoss, "FAILED");
      const interruptedEvents = await events(activeLoss);
      assert(
        interrupted.terminalClassification === "COORDINATOR_INTERRUPTED" &&
          !interruptedEvents.some(
            (event) => event.event.tag === "PROVIDER_FAILED",
          ),
        "restart misclassified interrupted Run",
      );
      const retryCase = waitingCase(),
        retryRun = await begin(loss, {
          mode: "INTERACTIVE",
          expectedTerminalRunId: interrupted.id,
        });
      const retry = await waitRun(loss, retryRun, "WAITING_FOR_INPUT");
      await settle(retryCase);
      assert(
        retry.id !== interrupted.id &&
          retry.providerSessionId !== null && retry.providerSessionId !== inFlight.providerSessionId,
        "restart reused lost Run/session",
      );
      await json("POST", "/api/runs/" + retry.id + "/cancel", {});
      // A decision pass can still own the scheduler after tickActive clears.
      // The account route rechecks exclusion itself and rearms after mutation.
      const waitForAccountAdmission = async () => {
        await pauseAtIdle("idle scheduler before account mutation");
        await wait("coordinator and account reads drained", async () => {
          const current = daemon.coordinator;
          return current.operatorMutations.size === 0 && current.activeAccountControls.size === 0 &&
            current.pendingAccountControlOperations === 0 ? true : null;
        });
      };
      await waitForAccountAdmission();
      const switched = OpenCodeAccountStateSchema.parse(
        await json("POST", secondaryUrl + "/activate", {
          expectedActiveAccountId: accountId,
        }),
      );
      assert(
        switched.activeAccountId === secondaryAccount.id,
        "actual saved-account selection failed",
      );
      const switchedRun = await waiting(
        "Research under newly selected Console identity",
      );
      const boundAfter = daemon.coordinator.activeProviders.get(
        switchedRun.run.id,
      )?.trustedAccountId;
      assert(
        boundAfter === secondaryAccount.id &&
          switchedRun.run.providerSessionId !== retry.providerSessionId,
        "later Run did not use newly selected integration",
      );
      await json("POST", "/api/runs/" + switchedRun.run.id + "/cancel", {});
      await waitForAccountAdmission();
      const restoredSelection = OpenCodeAccountStateSchema.parse(
        await json("POST", accountUrl + "/activate", {
          expectedActiveAccountId: secondaryAccount.id,
        }),
      );
      assert(
        restoredSelection.activeAccountId === accountId,
        "original selected credential not restored",
      );
      await waitForAccountAdmission();
      await json("DELETE", secondaryUrl, {
        expectedActiveAccountId: accountId,
      });
      // Actual account-control startup failure must affect the control request,
      // not create a productive Run or classify repository instructions as faulty.
      const runsBeforeControlFailure = JSON.stringify(await runs(restart.item));
      writeFileSync(join(harness, "account-control-failure"), "fault\n");
      let controlFailureStatus: number;
      let controlFailureBody: string;
      let observationFailureReadiness: ReturnType<
        typeof InstallationReadinessSchema.parse
      >;
      try {
        const response = await request("GET", "/api/opencode/accounts");
        controlFailureStatus = response.status;
        controlFailureBody = await response.text();
        const failure = z
          .object({ code: z.string(), message: z.string() })
          .parse(JSON.parse(controlFailureBody));
        assert(
          controlFailureStatus === 409 &&
            failure.code === "CURRENT_STATE_CONFLICT" &&
            /OpenCode (exited|stdout closed|server readiness|startup)/.test(
              failure.message,
            ),
          "account control fault mislabeled as project admission: " + controlFailureStatus + " " + controlFailureBody,
        );
        observationFailureReadiness = InstallationReadinessSchema.parse(
          await json("GET", "/api/settings/readiness"),
        );
        assert(
          !observationFailureReadiness.ready &&
            observationFailureReadiness.blockers.includes(
              "OPENCODE_ACCOUNT_OBSERVATION_FAILED",
            ) &&
            !observationFailureReadiness.blockers.includes(
              "OPENCODE_ACCOUNT_REQUIRED",
            ) &&
            !observationFailureReadiness.blockers.includes("MODEL_INVALID"),
          "account observation failure confused with absent prerequisites",
        );
        assert(
          JSON.stringify(await runs(restart.item)) === runsBeforeControlFailure,
          "account control fault mutated Run history",
        );
      } finally {
        rmSync(join(harness, "account-control-failure"));
      }
      assert(
        (await accountState()).activeAccountId === accountId,
        "account control did not recover exact selected identity",
      );
      await waitForAccountAdmission();
      const renamed = OpenCodeAccountStateSchema.parse(
        await json("PATCH", accountUrl, { label: "Certification renamed" }),
      );
      assert(
        renamed.accounts.some(
          (account) =>
            account.id === accountId &&
            account.label === "Certification renamed",
        ),
        "actual account rename failed",
      );
      const accountWorkspace = join(state, "opencode", "account-control");
      const accountWorkspacePaths = readdirSync(accountWorkspace, {
        recursive: true,
      }).map(String);
      assert(
        !accountWorkspacePaths.some((path) => path.endsWith("AGENTS.md")),
        "account workspace contains project instructions",
      );
      const accountControlWorkspaces = readFileSync(
        join(harness, "account-control-workspaces"),
        "utf8",
      )
        .trim()
        .split("\n");
      assert(
        accountControlWorkspaces.length > 0 &&
          accountControlWorkspaces.every((path) => path === accountWorkspace),
        "account-control process was launched outside its private workspace",
      );
      await waitForAccountAdmission();
      const removed = OpenCodeAccountStateSchema.parse(
        await json("DELETE", accountUrl, {
          expectedActiveAccountId: accountId,
        }),
      );
      assert(
        removed.activeAccountId === null && removed.accounts.length === 0,
        "actual account removal failed",
      );
      const unready = InstallationReadinessSchema.parse(
        await json("GET", "/api/settings/readiness"),
      );
      assert(
        !unready.ready &&
          unready.blockers.includes("OPENCODE_ACCOUNT_REQUIRED"),
        "missing account readiness not exposed",
      );
      const missingAccount = await create(
        "Research without ready Console account",
      );
      const missingAccountResponse = await request(
        "POST",
        workPath(missingAccount.id) + "/runs",
        { mode: "INTERACTIVE" },
      );
      const missingAccountFailure = z
        .object({ code: z.string(), message: z.string() })
        .parse(await missingAccountResponse.json());
      assert(
        missingAccountResponse.status === 409 &&
          missingAccountFailure.code === "OPENCODE_ACCOUNT_REQUIRED" &&
          missingAccountFailure.message.includes("OPENCODE_ACCOUNT_REQUIRED") &&
          (await runs(missingAccount)).length === 0 &&
          WorkItemSchema.parse(await json("GET", workPath(missingAccount.id)))
            .stage === "IDEA",
        "missing account did not reject through exact readiness owner: " + JSON.stringify(missingAccountFailure),
      );
      stopAt("active", {
        candidate,
        readiness,
        setupExit,
        ignoredStillExists: existsSync(join(target, ignored)),
        stageResults,
        sourceProof,
        gitProof,
        signoff,
        approval,
        approvalProof,
        tasks,
        currentDocuments,
        allDocuments,
        settingsProof,
        activeMutationProof,
        failureCases,
        missingAuthorityStatus,
        work,
        accountWorkspacePaths,
        restart: { retired, resumed, originalEvents, linkedEvents, inFlight, interrupted, interruptedEvents, retry },
        account: {
          blockedAccounts,
          activeRejections,
          renamed,
          removed,
          unready,
          missingAccountStatus: missingAccountResponse.status,
          switched,
          switchedRun: switchedRun.run,
          boundBefore,
          boundAfter,
          controlFailureStatus,
          controlFailureBody,
          observationFailureReadiness,
          missingAccountFailure,
          accountControlWorkspaces,
        },
      });

      // Investigation/Audit terminal transitions through the real stage owner.
      const terminalProof: Record<
        string,
        {
          stage: string;
          outcome: string | null;
          artifacts: number;
          runs: number;
        }
      > = {};
      for (const [schemaId, terminalOutcome] of [
        ["investigation-v2", "INVESTIGATION_COMPLETE"],
        ["audit-v2", "AUDIT_COMPLETE"],
      ] as const) {
        const item = WorkItemSchema.parse(
          await json(
            "POST",
            "/api/work-items",
            {
              projectId: project,
              schemaId,
              title: "Terminal " + schemaId,
              concernIds: ["shell"],
            },
            201,
          ),
        );
        const path = sources.workItemDocumentPath(
          "docs/order/work-items",
          item.id,
          "R1",
        );
        const markdown = stageMarkdown("R1");
        const proposalCase = launch({
          prompt: "Order lifecycle stage: R1",
          requiredContext: [sourceMarker],
          forbiddenContext: [dependencyMarker],
          steps: [],
          finalEvents: [
            {
              tag: "ARTIFACT_PROPOSAL_CREATED",
              targetPath: path,
              baseSha256: null,
              role: "R1",
              authorityLayer: "P1",
              unifiedDiff: patchFor(path, markdown),
              rationale: "Terminal stage certification",
            },
          ],
        });
        const proposing = await begin(item);
        const proposalEvent = await waitEvent(
          item,
          proposing,
          "ARTIFACT_PROPOSAL_CREATED",
        );
        await settle(proposalCase);
        await json(
          "POST",
          "/api/run-events/" + proposalEvent.id + "/adopt",
          {},
        );
        const completion = StageCompletionSchema.parse({
          stage: "R1",
          outcome: terminalOutcome,
        });
        const completionCase = launch({
          prompt: "Order lifecycle stage: R1",
          requiredContext: [sourceMarker],
          forbiddenContext: [dependencyMarker],
          steps: [],
          completion: { completion, path, sha256: hash(markdown) },
        });
        const completing = await begin(item);
        const completed = await waitRun(item, completing, "COMPLETED");
        await settle(completionCase);
        assert(
          completed.terminalClassification === null,
          "terminal stage was misclassified as a failed Run",
        );
        const after = WorkItemSchema.parse(
          await json("GET", workPath(item.id)),
        );
        const artifacts = ArtifactRefSchema.array().parse(
          await json("GET", workPath(item.id) + "/artifacts"),
        );
        terminalProof[schemaId] = {
          stage: after.stage,
          outcome: after.outcome,
          artifacts: artifacts.length,
          runs: (await runs(item)).length,
        };
        assert(
          after.stage === "COMPLETE" && after.outcome === terminalOutcome,
          "terminal Investigation/Audit did not complete without delivery",
        );
      }

      // PV-UI: real pinned Chromium against the actual packaged HTTP daemon.
      // No intercepted command responses: only the read-only /api/projects
      // projection of a second real project manifest is supplied, exactly as the
      // permanent T02 browser owner does. All mutations use rendered handlers.
      const browserOther = "other-certification-project";
      const browserMutations: string[] = [];
      const browserObservations: Record<string, unknown> = {};
      // Only a case whose proposition is the rendered UI pays the browser cost.
      const includeBrowser =
        caseId === undefined || caseId === "PV-UI" || caseId === "PV-PROPOSAL";
      if (includeBrowser) {
        const browser = await chromium.launch({
          headless: true,
          executablePath: chromium.executablePath(),
        });
        try {
          const context = await browser.newContext({
            viewport: { width: 1000, height: 800 },
          });
          await context.route("**/api/projects", async (route) => {
            const upstream = await route.fetch();
            const projects = JSON.parse(await upstream.text()) as Array<
              Record<string, unknown>
            >;
            const first = projects.find((row) => row.projectId === project);
            assert(
              first !== undefined,
              "actual productive project missing from browser inventory",
            );
            await route.fulfill({
              status: upstream.status(),
              contentType: "application/json",
              body: JSON.stringify([
                ...projects,
                { ...first, projectId: browserOther },
              ]),
            });
          });
          const connect = await request(
            "POST",
            "/api/auth/connect-token",
            {},
            { Authorization: "Bearer " + token },
          );
          assert(connect.status === 200, "browser connect token mint failed");
          const connectToken = String(
            ((await connect.json()) as { token: string }).token,
          );
          // Settings recovery uses a real repository whose only manifest is the
          // legacy gateweft.toml: inspection must expose repair and admit no connect.
          const browserLegacyRoot = join(root, "browser-legacy-project");
          mkdirSync(browserLegacyRoot);
          writeFileSync(
            join(browserLegacyRoot, "gateweft.toml"),
            'version = 1\nprojectId = "legacy-browser"\n',
          );
          command(browserLegacyRoot, ["git", "init", "-q"]);
          command(browserLegacyRoot, [
            "git",
            "config",
            "--local",
            "user.name",
            "Legacy project",
          ]);
          command(browserLegacyRoot, [
            "git",
            "config",
            "--local",
            "user.email",
            "legacy@example.invalid",
          ]);
          command(browserLegacyRoot, ["git", "add", "."]);
          command(browserLegacyRoot, [
            "git",
            "commit",
            "-qm",
            "legacy manifest baseline",
          ]);
          const page = await context.newPage();
          page.on("request", (req) => {
            const url = new URL(req.url());
            if (url.pathname.startsWith("/api/") && req.method() !== "GET")
              browserMutations.push(req.method() + " " + url.pathname);
          });
          await page.goto(
            base + "/connect?token=" + encodeURIComponent(connectToken),
          );
          const queue = page.getByTestId("work-item-queue");
          await queue.waitFor({ state: "visible" });
          const toolbar = page.getByTestId("workbench-toolbar");
          const projectLink = toolbar.getByTestId("project-queue-link");
          const switcher = toolbar.getByRole("button", {
            name: "Switch project",
            exact: true,
          });
          const settingsLink = toolbar.getByRole("link", {
            name: "Settings",
            exact: true,
          });
          browserObservations.queueLabel = await projectLink.textContent();
          assert(
            browserObservations.queueLabel === project,
            "rendered breadcrumb project differs from configured project",
          );
          const themeRoot = page.locator("html");
          const applicationShell = page.getByTestId("workbench-app-shell");
          const chooseTheme = async (
            label: "Light" | "Dark" | "System",
          ): Promise<void> => {
            const trigger = toolbar.getByRole("button", { name: /^Theme: / });
            if (await trigger.isVisible().catch(() => false)) {
              await trigger.click();
              await page
                .getByRole("menuitem", { name: label, exact: true })
                .click();
            } else
              await toolbar
                .getByRole("radio", { name: label, exact: true })
                .click();
          };
          const settleTheme = async (mode: string | null): Promise<string> => {
            const deadline = Date.now() + 15_000;
            while (Date.now() < deadline) {
              if ((await themeRoot.getAttribute("data-theme")) === mode)
                return applicationShell.evaluate(
                  (node) => getComputedStyle(node).backgroundColor,
                );
              await page.waitForTimeout(100);
            }
            throw new Error(
              "rendered theme mode did not settle: " + String(mode),
            );
          };
          await chooseTheme("Light");
          const lightSurface = await settleTheme("light");
          await chooseTheme("Dark");
          const darkSurface = await settleTheme("dark");
          await chooseTheme("System");
          await settleTheme(null);
          assert(
            lightSurface !== darkSurface,
            "explicit theme modes did not change the applied surface colour",
          );
          // Narrow width collapses the toolbar theme control while the destination
          // and its settings navigation stay reachable.
          const queueUrl = page.url();
          await page.setViewportSize({ width: 700, height: 800 });
          await toolbar
            .getByRole("button", { name: "Theme: System", exact: true })
            .waitFor({ state: "visible" });
          assert(
            await toolbar
              .getByRole("link", { name: "Settings", exact: true })
              .isVisible(),
            "narrow toolbar hid the Settings destination",
          );
          await page.setViewportSize({ width: 1000, height: 800 });
          await toolbar
            .getByRole("radio", { name: "System", exact: true })
            .waitFor({ state: "visible" });
          assert(
            page.url() === queueUrl,
            "viewport changes altered the rendered destination",
          );
          browserObservations.appearance = {
            lightSurface,
            darkSurface,
            narrowThemeControl: "Theme: System",
          };
          await projectLink.focus();
          assert(
            await projectLink.evaluate(
              (node) => document.activeElement === node,
            ),
            "project link did not take keyboard focus",
          );
          await settingsLink.click();
          await page
            .getByTestId("settings-repositories")
            .waitFor({ state: "visible" });
          const responsiveClass = async (
            testId: string,
          ): Promise<string | null> =>
            page
              .getByTestId(testId)
              .first()
              .getAttribute("data-responsive-class");
          const waitResponsive = async (
            testId: string,
            expected: string,
          ): Promise<string> => {
            const deadline = Date.now() + 15_000;
            while (Date.now() < deadline) {
              if ((await responsiveClass(testId)) === expected) return expected;
              await page.waitForTimeout(100);
            }
            throw new Error(
              "rendered responsive class did not settle: " +
                testId +
                " " +
                expected,
            );
          };
          const settingsResponsive = [
            await waitResponsive("workbench-settings-layout", "medium"),
          ];
          await page.setViewportSize({ width: 700, height: 800 });
          settingsResponsive.push(
            await waitResponsive("workbench-settings-layout", "narrow"),
          );
          await page.setViewportSize({ width: 1000, height: 800 });
          settingsResponsive.push(
            await waitResponsive("workbench-settings-layout", "medium"),
          );
          browserObservations.settingsUrl = new URL(page.url()).pathname;
          browserObservations.settingsResponsive = settingsResponsive;
          // Settings recovery: the exact legacy-manifest diagnosis renders and no
          // repository connect can be admitted from it.
          const configuredRepositories = async () =>
            ConnectedRepositoryStateSchema.array().parse(
              await json("GET", "/api/settings/repositories"),
            );
          const repositoriesBefore = await configuredRepositories();
          await page
            .getByRole("button", { name: "Add repository", exact: true })
            .click();
          const exactRootInput = page.getByLabel("Exact Git root");
          await exactRootInput.waitFor({ state: "visible" });
          await exactRootInput.fill(browserLegacyRoot);
          const mutationsBeforeRecovery = browserMutations.length;
          await page
            .getByRole("button", { name: "Inspect repository", exact: true })
            .click();
          await page
            .getByText("Manifest repair required", { exact: true })
            .waitFor({ state: "visible" });
          await page
            .getByText("Project manifest is invalid", { exact: true })
            .waitFor({ state: "visible" });
          const connectRepository = page.getByRole("button", {
            name: "Connect repository",
            exact: true,
          });
          const connectDisabled =
            (await connectRepository.isDisabled()) ||
            (await connectRepository.getAttribute("aria-disabled")) === "true";
          assert(
            connectDisabled,
            "Settings recovery admitted an invalid legacy manifest",
          );
          await page
            .getByRole("button", { name: "Cancel add repository", exact: true })
            .click();
          await page
            .getByRole("button", { name: "Add repository", exact: true })
            .waitFor({ state: "visible" });
          const repositoriesAfter = await configuredRepositories();
          const recoveryMutations = browserMutations.slice(
            mutationsBeforeRecovery,
          );
          assert(
            JSON.stringify(repositoriesAfter) ===
              JSON.stringify(repositoriesBefore),
            "Settings recovery changed the configured repositories",
          );
          assert(
            recoveryMutations.length === 0,
            "Settings recovery issued an HTTP mutation",
          );
          browserObservations.settingsRecovery = {
            diagnosis: "Project manifest is invalid",
            connectDisabled,
            repositories: repositoriesAfter.map(
              (repository) => repository.repositoryRoot,
            ),
          };
          await switcher.click();
          await page
            .getByRole("menuitem", { name: browserOther, exact: true })
            .click();
          await queue.waitFor({ state: "visible" });
          browserObservations.switchedUrl = page.url();
          assert(
            new URL(page.url()).searchParams.get("project") === browserOther,
            "rendered project switch did not commit queue destination",
          );
          await page.goBack();
          browserObservations.backUrl = page.url();
          browserObservations.backProjectLabel =
            await projectLink.textContent();
          assert(
            browserObservations.backProjectLabel === project,
            "browser Back did not restore original project",
          );
          await page.goForward();
          assert(
            new URL(page.url()).searchParams.get("project") === browserOther,
            "browser Forward did not restore switched project",
          );
          await switcher.click();
          await page
            .getByRole("menuitem", { name: project, exact: true })
            .click();
          await queue.waitFor({ state: "visible" });
          // Genuine unsaved Markdown guard through real rendered handlers.
          const row = page
            .locator('[data-testid^="work-item-row-"]')
            .filter({
              has: page
                .locator(".order-queue-primary strong")
                .and(page.getByText(work.title, { exact: true })),
            })
            .first();
          await row.click();
          await page
            .getByTestId("work-item-workspace")
            .waitFor({ state: "visible" });
          const workItemHeading = page.getByTestId("work-item-heading");
          await workItemHeading.waitFor({ state: "visible" });
          assert(
            (await workItemHeading.textContent()) === work.title,
            "rendered WorkItem heading differs from the selected queue row",
          );
          browserObservations.workItemNavigation = {
            workItemId: work.id,
            heading: await workItemHeading.textContent(),
          };
          const workItemResponsive = [
            await waitResponsive("workbench-workitem-shell", "medium"),
          ];
          await page.setViewportSize({ width: 1400, height: 800 });
          workItemResponsive.push(
            await waitResponsive("workbench-workitem-shell", "wide"),
          );
          await page.setViewportSize({ width: 1000, height: 800 });
          workItemResponsive.push(
            await waitResponsive("workbench-workitem-shell", "medium"),
          );
          browserObservations.workItemResponsive = workItemResponsive;
          await page
            .getByTestId("workflow-rail")
            .getByRole("button", { name: "Work request", exact: true })
            .click();
          if (
            !(await page
              .getByRole("button", { name: "Edit", exact: true })
              .isVisible()
              .catch(() => false))
          )
            await page
              .getByRole("button", { name: "Edit", exact: true })
              .click();
          const editor = page.getByLabel("WorkItem source Markdown source");
          await editor.waitFor({ state: "visible" });
          await editor.locator(".cm-line").first().click();
          await editor.press("Control+A");
          await page.keyboard.insertText("PV-UI unsaved navigation fixture\n");
          const editorText = () =>
            editor.evaluate((node) =>
              Array.from(node.querySelectorAll(".cm-line"))
                .map((line) => line.textContent ?? "")
                .join("\n"),
            );
          assert(
            (await editorText()).includes("PV-UI unsaved navigation fixture"),
            "rendered editor did not accept the unsaved fixture",
          );
          const editsUrl = page.url();
          await switcher.click();
          const discard = page.getByRole("alertdialog", {
            name: "Discard unsaved Markdown?",
          });
          await discard.waitFor({ state: "visible" });
          await discard
            .getByRole("button", { name: "Cancel", exact: true })
            .click();
          assert(page.url() === editsUrl, "dirty cancel changed destination");
          assert(
            (await editorText()).includes("PV-UI unsaved navigation fixture"),
            "dirty cancel discarded the unsaved buffer",
          );
          await page.goBack();
          await page
            .getByRole("alertdialog", { name: "Discard unsaved Markdown?" })
            .waitFor({ state: "visible" });
          await page
            .getByRole("alertdialog", { name: "Discard unsaved Markdown?" })
            .getByRole("button", { name: "Cancel", exact: true })
            .click();
          assert(
            page.url() === editsUrl,
            "history Back changed destination while dirty",
          );
          await switcher.click();
          await page
            .getByRole("alertdialog", { name: "Discard unsaved Markdown?" })
            .getByRole("button", { name: "Discard unsaved changes" })
            .click();
          await queue.waitFor({ state: "visible" });
          await page
            .getByTestId("workbench-search")
            .locator("input")
            .waitFor({ state: "visible" });
          const searchFocusRestored = await page
            .getByTestId("workbench-search")
            .locator("input")
            .evaluate((node) => document.activeElement === node);
          assert(
            searchFocusRestored,
            "dirty confirm did not restore queue search focus",
          );
          assert(
            new URL(page.url()).searchParams.get("project") === browserOther,
            "dirty confirm did not complete project switch",
          );
          browserObservations.unsavedGuard = {
            cancelUrl: editsUrl,
            confirmedProject: new URL(page.url()).searchParams.get("project"),
            searchFocusRestored,
          };
          browserObservations.mutationsDuringNavigation = [...browserMutations];
          const mutationsDuringNavigation = browserMutations.slice();
          assert(
            mutationsDuringNavigation.length === 0,
            "unsaved navigation issued an HTTP mutation",
          );
          // Structured proposal review produced by a real productive stage.
          const reviewWork = await create("Browser structured proposal review");
          const reviewSource = WorkItemSourceSnapshotSchema.parse(
            await json("GET", workPath(reviewWork.id) + "/source"),
          );
          const proposalPath = sources.workItemDocumentPath(
            "docs/order/work-items",
            reviewWork.id,
            "R1",
          );
          const reviewMarkdown = stageMarkdown("R1");
          const reviewCase = launch({
            prompt: "Order lifecycle stage: R1",
            requiredContext: [sourceMarker],
            forbiddenContext: [dependencyMarker],
            steps: [],
            finalEvents: [
              {
                tag: "ARTIFACT_PROPOSAL_CREATED",
                targetPath: proposalPath,
                baseSha256: null,
                role: "R1",
                authorityLayer: "P1",
                unifiedDiff: patchFor(proposalPath, reviewMarkdown),
                rationale: "Browser structured review",
              },
            ],
          });
          const reviewRun = await begin(reviewWork);
          const proposalEvent = await waitEvent(
            reviewWork,
            reviewRun,
            "ARTIFACT_PROPOSAL_CREATED",
          );
          await settle(reviewCase);
          await page.goto(base + "/?workItem=" + reviewWork.id);
          await page
            .getByTestId("work-item-workspace")
            .waitFor({ state: "visible" });
          await page
            .getByTestId("workflow-rail")
            .getByRole("button", { name: "Inspect Research", exact: true })
            .click();
          const review = page.getByTestId("proposal-review-workspace");
          await review.waitFor({ state: "visible" });
          const changeView = review.getByTestId("document-change-view");
          const regions = changeView.getByTestId("document-change-region");
          assert(
            (await regions.count()) > 0,
            "structured proposal review rendered no change regions",
          );
          const reviewText = (await changeView.textContent()) ?? "";
          assert(
            reviewText.includes("Certified fixture proposition for R1"),
            "exact proposal addition not rendered",
          );
          assert(
            review
              .getByRole("button", { name: "Reject", exact: true })
              .isVisible(),
            "proposal Reject decision not rendered",
          );
          browserObservations.reviewRegionCount = await regions.count();
          browserObservations.reviewAdditionVisible = true;
          const mutationsBeforeDecision = browserMutations.length;
          assert(
            mutationsBeforeDecision === 0,
            "viewing the structured proposal issued an HTTP mutation",
          );
          await review
            .getByRole("button", { name: "Reject", exact: true })
            .click();
          await page
            .getByTestId("stage-run-material")
            .waitFor({ state: "visible" });
          const reviewHistory = RunEventSchema.array().parse(
            await json("GET", "/api/runs/" + reviewRun.id + "/events"),
          );
          const disposition = reviewHistory.find(
            (row) => row.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED",
          );
          assert(
            disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
              disposition.event.disposition === "REJECTED" &&
              disposition.event.proposalEventId === proposalEvent.id,
            "rendered rejection was not persisted by the real owner",
          );
          assert(
            !existsSync(join(target, proposalPath)),
            "rejected proposal changed canonical bytes",
          );
          browserObservations.rejectionDisposition = "REJECTED";
          const rejectionMutations = browserMutations.filter(
            (value: string): boolean => value.includes("/reject"),
          );
          browserObservations.rejectionMutations = rejectionMutations;
          assert(
            rejectionMutations.some(
              (value) =>
                value ===
                "POST /api/run-events/" + proposalEvent.id + "/reject",
            ),
            "rendered Reject did not invoke the real command handler",
          );
          assert(
            reviewSource.sha256 ===
              WorkItemSourceSnapshotSchema.parse(
                await json("GET", workPath(reviewWork.id) + "/source"),
              ).sha256,
            "browser proposal review mutated canonical source",
          );
          // Exact human ACCEPT through the rendered decision control. The
          // committed consent publishes the draft and admits independent
          // conformance; no direct lifecycle Adopt remains in the browser.
          const adoptWork = await create("Browser exact proposal adoption");
          const adoptPath = sources.workItemDocumentPath(
            "docs/order/work-items",
            adoptWork.id,
            "R1",
          );
          const adoptMarkdown = stageMarkdown("R1");
          const adoptCompletion = StageCompletionSchema.parse({
            stage: "R1", outcome: "CONFIRMED",
          });
          const adoptCase = launch({
            prompt: "Order lifecycle stage: R1",
            requiredContext: [sourceMarker],
            forbiddenContext: [dependencyMarker],
            steps: [],
            finalEvents: [
              { tag: "AGENT_MESSAGE_FINAL", text: "Review the exact proposed R1 artifact.", evidence: [] },
              {
                tag: "ARTIFACT_PROPOSAL_CREATED",
                targetPath: adoptPath,
                baseSha256: null,
                role: "R1",
                authorityLayer: null,
                unifiedDiff: patchFor(adoptPath, adoptMarkdown),
                rationale: "Browser exact adoption",
                supersedesProposalEventId: null,
              },
              { tag: "STAGE_OUTCOME_PROPOSED", completion: adoptCompletion },
            ],
          });
          const adoptConformance = launch({
            prompt: "Order lifecycle stage: R1",
            requiredContext: [sourceMarker],
            forbiddenContext: [dependencyMarker],
            steps: [],
            finalEvents: [{
              tag: "AGENT_MESSAGE_FINAL",
              text: "Exact adopted output is conformant on the committed baseline.",
              evidence: [],
            }],
            completion: { completion: adoptCompletion, path: adoptPath, sha256: hash(adoptMarkdown) },
          });
          const mutationsBeforeAdopt = browserMutations.length;
          await page.goto(base + "/?workItem=" + adoptWork.id);
          await page
            .getByTestId("work-item-workspace")
            .waitFor({ state: "visible" });
          const startButton = page.getByRole("button", { name: "Start Research", exact: true });
          const [startResponse] = await Promise.all([
            page.waitForResponse(response =>
              response.request().method() === "POST" &&
              new URL(response.url()).pathname === workPath(adoptWork.id) + "/runs"),
            startButton.click(),
          ]);
          assert(startResponse.status() === 201, "rendered initial Start refused");
          const adoptRun = RunSchema.parse(await startResponse.json());
          assert(
            adoptRun.workItemId === adoptWork.id &&
              adoptRun.stage === "R1" &&
              adoptRun.role === "STAGE",
            "rendered initial Start selected a foreign owner",
          );
          const adoptProposal = await waitEvent(
            adoptWork,
            adoptRun,
            "ARTIFACT_PROPOSAL_CREATED",
          );
          const adoptOutcome = await waitEvent(adoptWork, adoptRun, "STAGE_OUTCOME_PROPOSED");
          await settle(adoptCase);
          await page
            .getByTestId("workflow-rail")
            .getByRole("button", { name: "Inspect Research", exact: true })
            .click();
          const draftPreview = page.getByTestId("current-draft-preview");
          await draftPreview.waitFor({ state: "visible" });
          await draftPreview.getByTestId("inspect-current-draft").click();
          const adoptReview = page.getByTestId("proposal-review-workspace");
          const adoptChanges = adoptReview.getByTestId("document-change-view");
          await adoptChanges.getByTestId("document-change-region").first().waitFor({ state: "visible" });
          assert(
            ((await adoptChanges.textContent()) ?? "").includes(
              "Certified fixture proposition for R1",
            ),
            "adoption review did not render the exact proposal addition",
          );
          await adoptReview.getByRole("button", {name: "Back to workflow attempt", exact: true}).click();
          assert(
            !existsSync(join(target, adoptPath)),
            "proposal target existed before acceptance",
          );
          const adoptAccept = page.getByTestId("stage-decision-accept");
          await wait("rendered stage ACCEPT enabled", async () =>
            await adoptAccept.isEnabled() ? true : null);
          const [decisionResponse] = await Promise.all([
            page.waitForResponse(response =>
              response.request().method() === "POST" &&
              new URL(response.url()).pathname === workPath(adoptWork.id) + "/stage-decision"),
            adoptAccept.click(),
          ]);
          assert(decisionResponse.status() === 200, "rendered stage ACCEPT refused");
          const decision = RunEventSchema.parse(await decisionResponse.json());
          if (
            decision.event.tag !== "STAGE_DECISION_RECORDED" ||
            decision.event.decision.tag !== "ACCEPT" ||
            decision.event.decision.outcomeEventId !== adoptOutcome.id ||
            decision.event.decision.target.tag !== "PROPOSAL" ||
            decision.event.decision.target.proposalEventId !== adoptProposal.id
          )
            throw new Error("rendered ACCEPT did not bind the exact current outcome and draft");
          const conformanceRun = await wait("rendered accepted conformance", async () => {
            for (const row of await runs(adoptWork)) {
              if (row.id === adoptRun.id || row.stage !== "R1") continue;
              const start = (await events(row)).find(event =>
                event.event.tag === "STAGE_STARTED" &&
                "acceptedDecisionEventId" in event.event &&
                event.event.acceptedDecisionEventId === decision.id);
              if (start !== undefined) return row;
            }
            return null;
          });
          await settle(adoptConformance);
          await waitForStageRunDrain(conformanceRun);
          const adoptedEvent = await wait(
            "browser publication disposition",
            async () => {
              const history = RunEventSchema.array().parse(
                await json("GET", "/api/runs/" + adoptRun.id + "/events"),
              );
              return (
                history.find(
                  (row) => row.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED",
                ) ?? null
              );
            },
          );
          if (
            adoptedEvent.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
            adoptedEvent.event.disposition !== "ADOPTED" ||
            adoptedEvent.event.proposalEventId !== adoptProposal.id ||
            adoptedEvent.event.adoptedArtifactRefId === null
          )
            throw new Error("rendered ACCEPT did not publish the exact accepted draft");
          const adoptedArtifactRefId = adoptedEvent.event.adoptedArtifactRefId;
          const adoptedBytes = readFileSync(join(target, adoptPath), "utf8");
          assert(
            adoptedBytes === adoptMarkdown,
            "rendered ACCEPT did not write the exact proposal bytes",
          );
          const adoptedArtifacts = ArtifactRefSchema.array().parse(
            await json("GET", workPath(adoptWork.id) + "/artifacts"),
          );
          const adoptedArtifact = adoptedArtifacts.find(
            (row) => row.id === adoptedArtifactRefId,
          );
          assert(
            adoptedArtifact !== undefined &&
              adoptedArtifact.repositoryPath === adoptPath &&
              adoptedArtifact.sha256 === hash(adoptMarkdown),
            "adopted artifact identity differs from the written bytes",
          );
          const adoptionMutations = browserMutations.slice(mutationsBeforeAdopt);
          assert(
            adoptionMutations.some(
              (value) =>
                value === "POST /api/work-items/" + adoptWork.id + "/stage-decision",
            ),
            "rendered stage ACCEPT did not invoke the real decision handler",
          );
          assert(
            !adoptionMutations.some((value) => value.includes("/adopt")),
            "obsolete direct Adopt control remained in the rendered adoption",
          );
          await request("POST", "/api/runs/" + adoptRun.id + "/cancel", {});
          browserObservations.adoption = {
            adoptedArtifactRefId,
            repositoryPath: adoptPath,
            sha256: adoptedArtifact.sha256,
            mutations: adoptionMutations,
          };
          await context.close();
        } finally {
          await browser.close();
        }
      }

      // Exact-ingress guards for the remaining PV propositions. Every probe uses
      // valid authenticated ingress and a single deliberately wrong discriminant
      // or stale identity, so a generic malformed request cannot stand in for the
      // specific owner guard. None of these accepted commands changes state.
      const failureBody = async (
        response: Response,
      ): Promise<{
        status: number;
        code: string | null;
        message: string | null;
      }> => {
        const body = z
          .object({ code: z.string(), message: z.string() })
          .safeParse(await response.json());
        return {
          status: response.status,
          code: body.success ? body.data.code : null,
          message: body.success ? body.data.message : null,
        };
      };
      const projects = await json("GET", "/api/projects");
      const diagnostics = await json(
        "GET",
        "/api/work-item-sources/diagnostics",
      );
      const reconcileAcceptanceGuard = await failureBody(
        await request("POST", "/api/work-item-sources/reconcile", {
          workItemId: work.id,
          expectedApprovalId: approval.id,
          expectedReviewSequence: finalQaSequence,
        }),
      );
      const invalidCreate = await failureBody(
        await request("POST", "/api/work-items", {
          projectId: project,
          schemaId: "not-a-schema",
          title: "Invalid intake",
          concernIds: ["shell"],
        }),
      );
      // Retained reanalysis is a genuine recovery decision; its stale-sequence
      // refusal is still proved here. Retired human QA commands and task Start
      // are asserted at their exact routes by the execution phase above.
      const reanalysisGuard = await failureBody(
        await request("POST", qaBase + "/qa/reanalysis", {
          ...qaExpected,
          expectedReviewSequence: finalQaSequence,
          actor,
          reason: "NO_OP_CHALLENGE",
          findingIds: [verified.id],
          owner: "PLAN",
          rationale: "Stale sequence",
        }),
      );
      // The held-QA Resume branch binds exact Approval, round, hold event,
      // hash and latest run sequence. A completed (non-held) owner with an
      // otherwise valid command cannot consume proof or replay a task.
      const qaResumeGuard = await failureBody(
        await request("POST", workPath(work.id) + "/resume", {
          expectedApprovalId: approval.id,
          expectedReviewSequence: finalQaSequence,
          expectedRunEventSequence: Math.max(
            0,
            ...allExecutionHistory.flatMap((row: { events: readonly { sequence: number }[] }) =>
              row.events.map((event: { sequence: number }) => event.sequence),
            ),
          ),
          expectedCandidateHash: verified.event.candidateHash,
          roundEventId: verified.event.roundEventId,
          holdEventId: verified.id,
        }),
      );
      const manualStartGuard = manualStart;
      const resumeGuard = await failureBody(
        await request("POST", workPath(work.id) + "/resume", {}),
      );
      const reconcileAuthorityGuard = await failureBody(
        await request("POST", workPath(work.id) + "/reconcile-authority", {
          expectedOwner: "R3",
        }),
      );
      const proposalRejectGuard = await failureBody(
        await request("POST", "/api/run-events/" + member.id + "/reject", {}),
      );
      const contentGuard = await failureBody(
        await request(
          "PUT",
          "/api/artifacts/" + stageResults.at(-1)!.adopted.id + "/content",
          { expectedSha256: hash("wrong"), markdown: "Stale artifact body" },
        ),
      );
      const ingressProof = {
        projects,
        diagnostics,
        reconcileAcceptanceGuard,
        invalidCreate,
        retestGuard: retiredRetest,
        reanalysisGuard,
        manualStartGuard,
        qaResumeGuard,
        resumeGuard,
        reconcileAuthorityGuard,
        proposalRejectGuard,
        contentGuard,
      };
      observations.push({
        candidate,
        readiness,
        setupExit,
        stageResults,
        work: finalWork,
        failureCases,
        providerFailures,
        migrationProof,
        terminalProof,
        browserProof: {
          observations: browserObservations,
          mutations: browserMutations,
        },
        ingressProof,
        auth: {
          anonymous: anonymous.status,
          health: health.status,
          connected: connected.status,
          reused: reused.status,
          rejectedOrigin: rejectedOrigin.status,
          unauthorizedToken: unauthorizedToken.status,
          invalidToken: invalidToken.status,
          invalidReadiness: invalidReadiness.status,
          bearerWork: bearerWork.status,
          expired: expiredStatus,
          bearerReadiness: bearerReadiness.status,
          browserOnlyToken: browserOnlyToken.status,
          browserReady: browserReadiness.ready,
        },
        settingsProof,
        sourceProof,
        gitProof,
        activeMutationProof,
        currentDocuments,
        allDocuments,
        approvalProof,
        missingAuthorityStatus,
        staleQaObservation: staleQaObservation.status,
        accountWorkspacePaths,
        restart: { retired, resumed, originalEvents, linkedEvents, inFlight, interrupted, interruptedEvents, retry },
        account: {
          blockedAccounts,
          activeRejections,
          renamed,
          removed,
          unready,
          missingAccountStatus: missingAccountResponse.status,
          switched,
          switchedRun: switchedRun.run,
          boundBefore,
          boundAfter,
          controlFailureStatus,
          controlFailureBody,
          observationFailureReadiness,
          missingAccountFailure,
          accountControlWorkspaces,
        },
        recorded,
        signoff,
        approval,
        tasks,
        execution: {
          firstTick,
          duplicateTick,
          executionTraces,
          executionHistory: allExecutionHistory,
          stages,
          qaHistory: finalQaHistory,
          verified,
          retiredReport,
          retiredSubmit,
          retiredRetest,
          retiredDisposition,
          retiredAccept,
          duplicateAccept,
          manualStart,
          runsBeforeSettlement: runsBeforeSettlement.map((run: { id: string }) => run.id),
          finalRunIds,
          copyValue: readFileSync(join(copy, "src/value.ts"), "utf8"),
          targetValue: readFileSync(join(target, "src/value.ts"), "utf8"),
        },
        ignoredStillExists: existsSync(join(target, ignored)),
      });
      recordCertificationSuccess(
        terminalState,
        caseId !== undefined
          ? { ...observations[0]!, case: caseId }
          : observations[0]!,
      );
    }
  } catch (error) {
    recordCertificationOutcome(terminalState, error, caseId);
    if (!(error instanceof CaseScopeComplete))
      console.log(JSON.stringify({
        case: caseId,
        failure: error instanceof Error ? {
          name: error.name,
          message: error.message,
          cause: error.cause instanceof Error ? {
            name: error.cause.name,
            message: error.cause.message,
          } : error.cause == null ? null : String(error.cause),
        } : String(error),
      }));
  } finally {
    for (const child of children) {
      try {
        await stopChild(child);
      } catch (error) {
        recordCertificationCleanupFailure(terminalState, error);
        console.log(JSON.stringify({
          case: caseId,
          cleanup: "child",
          failure: error instanceof Error ? {
            name: error.name,
            message: error.message,
          } : String(error),
        }));
      }
    }
    try {
      await Promise.race([
        daemon.stop(),
        Bun.sleep(5_000).then(() => {
          throw new Error("matched child daemon cleanup timed out");
        }),
      ]);
    } catch (error) {
      recordCertificationCleanupFailure(terminalState, error);
      console.log(JSON.stringify({
        case: caseId,
        cleanup: "daemon",
        failure: error instanceof Error ? {
          name: error.name,
          message: error.message,
        } : String(error),
      }));
    }
  }
} finally {
  const outcome = certificationTerminalOutcome(terminalState);
  if (outcome?.kind === "failure")
    throw outcome.error;
  if (outcome?.kind === "success")
    console.log(JSON.stringify(outcome.payload));
}
