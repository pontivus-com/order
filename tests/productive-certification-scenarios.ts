/**
 * Bun-only scenario child for productive-certification repository/admission
 * facts. Every value printed on stdout is a canonical fact read back from the
 * real production functions; no source text is executed as code and no runtime
 * object crosses the process boundary. The Node-safe git fixture and all
 * canonical assertions stay in productive-certification.test.ts; this module
 * only performs the Bun-only repository inspection and provider admission that
 * used to be injected as an `bun --eval` program.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  ArtifactRefSchema,
  type ArtifactRef,
  type ExecutionTask,
  type RunRole,
} from "../src/core/contracts.ts";
import {
  captureCandidate,
  materializeStageInspectionWorkspace,
} from "../src/shell/candidate-workspace.ts";
import { validateChangedPaths } from "../src/daemon/validation.ts";
import {
  enumerateAgentInstructions,
  readWorkingTreeFile,
  resolveHeadCommit,
} from "../src/shell/repository.ts";
import {
  admitProductiveOpenCode,
  assertAgentInstructionsResolved,
  buildOpenCodeEnvironment,
  productiveInvocationFailureClassification,
  productiveOpenCodeConfig,
} from "../src/shell/opencode.ts";
import { sha256 } from "../src/shell/runtime.ts";

const scenarioNames = [
  "OC-03",
  "OC-04",
  "OC-05",
  "OC-06",
  "OC-09",
  "OC-07",
  "OC-18",
  "OC-08",
  "OC-23",
  "OC-24",
  "OC-25",
  "OC-26",
  "OC-63",
  "OC-64",
  "OC-47",
  "OC-52",
] as const;
type ScenarioName = (typeof scenarioNames)[number];
const isScenarioName = (value: string): value is ScenarioName =>
  (scenarioNames as readonly string[]).includes(value);

// Explicit roots and canonical schemas: the exact source repository, its
// baseline commit and the admitted P1 instruction refs are derived once per
// scenario, never inferred from a copied program string.
const setup = async (root: string) => {
  const source = join(root, "source");
  const baseline = await resolveHeadCommit(source);
  const ref = (workspace: string, path: string): ArtifactRef =>
    ArtifactRefSchema.parse({
      id: "artifact_11111111-1111-4111-8111-111111111111",
      workItemId: "work_11111111-1111-4111-8111-111111111111",
      repositoryPath: path,
      role: "GOVERNANCE",
      authorityLayer: "P1",
      sha256: sha256(readWorkingTreeFile(workspace, path)),
      gitCommit: baseline,
    });
  const first = join(root, "first");
  const firstHash = await materializeStageInspectionWorkspace(source, first, baseline);
  return { source, baseline, ref, first, firstHash };
};

// The guard probes deliberately pass a task whose changeSurface names a signed
// instruction. It is not a valid ExecutionTask (the canonical schema rejects
// that surface), so it is cast rather than parsed: the production guard must
// reject it at its own boundary, exactly as the former injected program did.
const instructionTask = (changeSurface: readonly string[]): ExecutionTask =>
  ({ scope: ["**"], exclusions: [], changeSurface }) as unknown as ExecutionTask;

const admissionFailure = async (stateRoot: string, workspace: string, bin: string, refs: readonly ArtifactRef[]) => {
  let outcome: { classification: string | null; message: string } | null = null;
  try {
    await admitProductiveOpenCode(
      stateRoot,
      workspace,
      { providerID: "simulation", id: "model" },
      { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: bin },
      "STAGE",
      null,
      refs,
      [],
    );
  } catch (error) {
    outcome = {
      classification: productiveInvocationFailureClassification(error),
      message: String(error),
    };
  }
  return outcome;
};

const oc03 = async (root: string) => {
  const { first, ref } = await setup(root);
  const failure = await admissionFailure(
    join(root, "state"),
    first,
    join(root, "provider"),
    [ref(first, "AGENTS.md")],
  );
  return { failure, providerStarted: existsSync(join(root, "provider-started")) };
};

const oc04 = async (root: string) => {
  const { first, ref } = await setup(root);
  const tracked = [ref(first, "AGENTS.md"), ref(first, "nested/AGENTS.md")];
  let refusal: string | null = null;
  try {
    await assertAgentInstructionsResolved(first, tracked, null);
  } catch (error) {
    refusal = String(error);
  }
  const actual = ref(first, "untracked/AGENTS.md");
  await assertAgentInstructionsResolved(first, [...tracked, actual], null);
  return { bytes: readFileSync(join(first, "untracked/AGENTS.md"), "utf8"), refusal };
};

const oc05 = async (root: string) => {
  const { source, baseline, first, ref } = await setup(root);
  const stale = ref(first, "nested/AGENTS.md");
  writeFileSync(join(source, "nested/AGENTS.md"), "# Changed authority\n");
  const second = join(root, "second");
  await materializeStageInspectionWorkspace(source, second, baseline);
  const current = ref(second, "nested/AGENTS.md");
  let refusal: string | null = null;
  try {
    await assertAgentInstructionsResolved(second, [ref(second, "AGENTS.md"), stale], null);
  } catch (error) {
    refusal = String(error);
  }
  await assertAgentInstructionsResolved(second, [ref(second, "AGENTS.md"), current], null);
  return {
    bytes: readFileSync(join(second, "nested/AGENTS.md"), "utf8"),
    changed: stale.sha256 !== current.sha256,
    refusal,
  };
};

const oc06 = async (root: string) => {
  const { source, baseline, first, ref } = await setup(root);
  const refs = [ref(first, "AGENTS.md"), ref(first, "nested/AGENTS.md")];
  unlinkSync(join(source, "nested/AGENTS.md"));
  const second = join(root, "second");
  await materializeStageInspectionWorkspace(source, second, baseline);
  let refusal: string | null = null;
  try {
    await assertAgentInstructionsResolved(second, refs, null);
  } catch (error) {
    refusal = String(error);
  }
  return { absent: !existsSync(join(second, "nested/AGENTS.md")), refusal };
};

const oc09 = async (root: string) => {
  const { source, baseline, first, firstHash, ref } = await setup(root);
  const refs = [ref(first, "AGENTS.md"), ref(first, "nested/AGENTS.md")];
  await assertAgentInstructionsResolved(first, refs, null);
  const instructions = await enumerateAgentInstructions(first);
  writeFileSync(join(source, "ignored-tree/AGENTS.md"), "# Changed ignored authority\n");
  const second = join(root, "second");
  const secondHash = await materializeStageInspectionWorkspace(source, second, baseline);
  await assertAgentInstructionsResolved(second, refs, null);
  return {
    same: firstHash === secondHash,
    instructions,
    after: await enumerateAgentInstructions(second),
    absent: !existsSync(join(second, "ignored-tree/AGENTS.md")),
  };
};

const admissionRefusal = async (root: string) => {
  const { first, ref } = await setup(root);
  return admissionFailure(
    join(root, "state"),
    first,
    join(root, "nonexistent"),
    [ref(first, "AGENTS.md"), ref(first, "nested/AGENTS.md")],
  );
};

const oc08 = async (root: string) => {
  const { first, ref } = await setup(root);
  const refs = [ref(first, "AGENTS.md"), ref(first, "nested/AGENTS.md")];
  const nested = refs[1]!;
  let refusal: string | null = null;
  try {
    await assertAgentInstructionsResolved(
      first,
      [...refs, { ...nested, sha256: "sha256:" + "0".repeat(64) }],
      null,
    );
  } catch (error) {
    refusal = String(error);
  }
  await assertAgentInstructionsResolved(first, refs, null);
  return { refusal };
};

const oc23 = async (root: string) => {
  const { first, ref } = await setup(root);
  const refs = [ref(first, "AGENTS.md"), ref(first, "nested/AGENTS.md")];
  await assertAgentInstructionsResolved(first, refs, null);
  let refusal: string | null = null;
  try {
    await assertAgentInstructionsResolved(first, refs, instructionTask(["nested/AGENTS.md"]));
  } catch (error) {
    refusal = String(error);
  }
  return { refusal };
};

const oc24 = async (root: string) => {
  const { first, ref } = await setup(root);
  const refs = [ref(first, "AGENTS.md"), ref(first, "nested/AGENTS.md")];
  await assertAgentInstructionsResolved(first, refs, null);
  let refusal: string | null = null;
  try {
    await assertAgentInstructionsResolved(first, refs, instructionTask(["future/AGENTS.md"]));
  } catch (error) {
    refusal = String(error);
  }
  return { refusal, absent: !existsSync(join(first, "future/AGENTS.md")) };
};

const oc25 = async (root: string) => {
  const { first } = await setup(root);
  writeFileSync(join(first, "new-AGENTS-placeholder.md"), "ordinary file");
  mkdirSync(join(first, "future"));
  renameSync(join(first, "new-AGENTS-placeholder.md"), join(first, "future/AGENTS.md"));
  const capture = await captureCandidate(first);
  const task = instructionTask([]);
  return {
    paths: capture.changedPaths,
    refusal: validateChangedPaths(task, capture.changedPaths),
  };
};

const oc26 = async (root: string) => {
  const { first } = await setup(root);
  writeFileSync(join(first, "AGENTS.md"), "changed root");
  unlinkSync(join(first, "nested/AGENTS.md"));
  const capture = await captureCandidate(first);
  const task = instructionTask([]);
  return {
    paths: capture.changedPaths,
    refusals: capture.changedPaths.map((path) => validateChangedPaths(task, [path])),
    patch: new TextDecoder().decode(capture.patch),
  };
};

const oc63 = (root: string) =>
  buildOpenCodeEnvironment(
    join(root, "state"),
    {
      PATH: process.env.PATH,
      HOME: join(root, "ambient"),
      XDG_CONFIG_HOME: join(root, "ambient/config"),
      OPENCODE_CONFIG_DIR: join(root, "ambient"),
      OPENCODE_CONFIG_CONTENT: "host",
      OPENAI_API_KEY: "host-secret",
    },
    undefined,
    join(root, "private"),
    "{}",
  );

const oc64 = (roots: readonly string[]) => {
  const roles: readonly RunRole[] = ["STAGE", "BUILDER", "REVIEWER", "REMEDIATOR"];
  return roles.map((role) => JSON.parse(productiveOpenCodeConfig(role, roots)) as unknown);
};

const oc47 = async (root: string) => {
  const { source, baseline, firstHash } = await setup(root);
  writeFileSync(join(source, "ignored-tree/ambient"), "first");
  const second = join(root, "second");
  const secondHash = await materializeStageInspectionWorkspace(source, second, baseline);
  writeFileSync(join(source, "ignored-tree/ambient"), "second");
  const third = join(root, "third");
  const thirdHash = await materializeStageInspectionWorkspace(source, third, baseline);
  return {
    same: firstHash === secondHash && secondHash === thirdHash,
    absent: !existsSync(join(third, "ignored-tree/ambient")),
  };
};

const oc52 = async (root: string) => {
  const { source, baseline, first, firstHash, ref } = await setup(root);
  const before = ref(first, "nested/AGENTS.md");
  writeFileSync(join(source, "nested/AGENTS.md"), "# Updated canonical authority\n");
  const second = join(root, "retry");
  const secondHash = await materializeStageInspectionWorkspace(source, second, baseline);
  let refused = false;
  try {
    await assertAgentInstructionsResolved(second, [ref(second, "AGENTS.md"), before], null);
  } catch {
    refused = true;
  }
  const after = ref(second, "nested/AGENTS.md");
  await assertAgentInstructionsResolved(second, [ref(second, "AGENTS.md"), after], null);
  return {
    refused,
    old: readFileSync(join(first, "nested/AGENTS.md"), "utf8"),
    current: readFileSync(join(second, "nested/AGENTS.md"), "utf8"),
    changed: secondHash !== firstHash,
  };
};

const run = async (name: ScenarioName, args: readonly string[]): Promise<unknown> => {
  const root = args[0] ?? "";
  switch (name) {
    case "OC-03":
      return oc03(root);
    case "OC-04":
      return oc04(root);
    case "OC-05":
      return oc05(root);
    case "OC-06":
      return oc06(root);
    case "OC-09":
      return oc09(root);
    case "OC-07":
    case "OC-18":
      return admissionRefusal(root);
    case "OC-08":
      return oc08(root);
    case "OC-23":
      return oc23(root);
    case "OC-24":
      return oc24(root);
    case "OC-25":
      return oc25(root);
    case "OC-26":
      return oc26(root);
    case "OC-63":
      return oc63(root);
    case "OC-64":
      return oc64(args);
    case "OC-47":
      return oc47(root);
    case "OC-52":
      return oc52(root);
    default:
      throw new TypeError(`unknown productive certification scenario: ${name}`);
  }
};

const main = async (): Promise<void> => {
  const name = process.argv[2];
  if (name === undefined || !isScenarioName(name))
    throw new TypeError("usage: productive-certification-scenarios.ts <scenario> [...args]");
  const output = await run(name, process.argv.slice(3));
  process.stdout.write(JSON.stringify(output) + "\n");
};

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
