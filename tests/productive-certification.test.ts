import {
  CandidateReviewEventSchema,
  WorkItemSchema,
  OpenCodeAccountStateSchema,
  InstallationReadinessSchema,
  ProviderDiagnosticRecordSchema,
  ConnectedRepositoryStateSchema,
  OrderConfigStateSchema,
  OpenCodeModelRefSchema,
  WorkItemSourceSnapshotSchema,
  OpenCodeAccountSchema,
  WorkItemSchemaIdSchema,
  ExpectedHashWriteResultSchema,
  WorkItemDocumentationGitStatusSchema,
  WorkItemDocumentationCommitSchema,
  WorkItemKindSchema,
  InstructionStageSchema,
  RunRoleSchema,
  Sha256Schema,
  EvidenceRefSchema,
} from "../src/core/contracts.ts";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  mandatorySuite,
  mandatoryTitle,
  requiredOpenCodeCaseNames,
  requiredInstallerCaseNames,
  requiredMigrationCaseNames,
  openCodeIntegrationSuite,
  openCodeIntegrationTitle,
  requiredCaseNames,
  standaloneCaseInventory,
  resolveStandaloneCase,
  scopeForCase,
  evidenceScopeFields,
  caseEvidenceFields,
  standaloneCommand,
  f06CaseIds,
} from "./required-case-inventory.ts";
import {
  verifyRequiredReport,
  verifyStandaloneRequiredReport,
} from "./required-report.ts";
import { z } from "zod";
import { qualificationArmsForCase } from "./packaged-candidate.ts";
import { canonicalJson, currentArtifactIdentity } from "../src/core/canonical.ts";
import {
  ArtifactRefSchema,
  ExecutionTaskSchema,
  RunEventPayloadSchema,
  RunSchema,
  RunEventSchema,
  ApprovalSchema,
  SignoffPackageSchema,
} from "../src/core/contracts.ts";
import { driveScenarioSchema, drivePromptObservationSchema, executionIntervalSchema,
  driveRegistrationSchema, driveSessionReadbackSchema, driveHeldRequestSchema,
  matchedSeedSchema, matchedTaskKeySchema, requireMatchedCapacityWorkload } from "./drive-scenario-contract.ts";
import {
  consoleSkillMarker,
  consoleMcpResultMarker,
  consoleMcpInstructionMarker,
} from "./console-protocol-fixture.ts";

const guardSchema = z.strictObject({
  status: z.number(),
  code: z.string().nullable(),
  message: z.string().nullable(),
});
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});
function git(cwd: string, ...argv: string[]): void {
  const result = spawnSync("git", argv, { cwd, encoding: "utf8" });
  if (result.status !== 0)
    throw new Error(result.stderr || String(result.error));
}
function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "order-certification-"));
  roots.push(root);
  const repo = join(root, "source");
  mkdirSync(repo);
  git(repo, "init", "-q");
  git(repo, "config", "user.name", "Order certification");
  git(repo, "config", "user.email", "certification@example.invalid");
  mkdirSync(join(repo, "nested"));
  writeFileSync(join(repo, "AGENTS.md"), "# Root authority\n");
  writeFileSync(join(repo, "nested", "AGENTS.md"), "# Nested authority\n");
  writeFileSync(join(repo, ".gitignore"), "/ignored-tree/\n");
  mkdirSync(join(repo, "ignored-tree"));
  writeFileSync(
    join(repo, "ignored-tree", "tracked.txt"),
    "tracked authority evidence\n",
  );
  git(repo, "add", ".");
  git(repo, "add", "-f", "ignored-tree/tracked.txt");
  git(repo, "commit", "-qm", "certification baseline");
  return root;
}
function bun(code: string): unknown {
  const result = spawnSync("bun", ["--eval", code], {
    encoding: "utf8",
    cwd: process.cwd(),
  });
  if (result.error || result.status !== 0)
    throw new Error(result.stderr || String(result.error));
  return JSON.parse(result.stdout.trim());
}
function workspaceObservation(root: string, body: string): unknown {
  return bun(
    "import { resolveHeadCommit, enumerateAgentInstructions, readWorkingTreeFile } from './src/shell/repository.ts';\n" +
      "import { materializeStageInspectionWorkspace } from './src/shell/candidate-workspace.ts';\n" +
      "import { admitProductiveOpenCode, productiveInvocationFailureClassification, assertAgentInstructionsResolved } from './src/shell/opencode.ts';\n" +
      "import { sha256 } from './src/shell/runtime.ts';\n" +
      "import { existsSync, writeFileSync, readFileSync } from 'node:fs';\n" +
      "import { join } from 'node:path';\n" +
      "const root = " +
      JSON.stringify(root) +
      "; const source = join(root,'source');\n" +
      "const baseline = await resolveHeadCommit(source);\n" +
      "const ref = (workspace,path) => ({authorityLayer:'P1',repositoryPath:path,sha256:sha256(readWorkingTreeFile(workspace,path))});\n" +
      "const first = join(root,'first'); const firstHash = await materializeStageInspectionWorkspace(source,first,baseline);\n" +
      body,
  );
}
function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory()
      ? sourceFiles(path)
      : /\.tsx?$/.test(entry.name)
        ? [path]
        : [];
  });
}
const read = (path: string) => readFileSync(path, "utf8");

// Each case provisions and attributes its own scenario from the exact full
// name Vitest is currently executing. No cached result or omnibus report is
// shared between cases; selecting one case executes only that case's own flow.
function caseIdentity(): string {
  const fullName = expect.getState().currentTestName;
  if (!fullName || !fullName.startsWith(mandatoryTitle))
    throw new Error(
      "Certification case identity unavailable: " + String(fullName),
    );
  // Vitest joins the describe chain with " > " when a single case is selected
  // with -t, and with a plain space for the unfiltered suite. Accept both so
  // exact standalone invocation and full-gate aggregation share one identity.
  const id = fullName
    .slice(mandatoryTitle.length)
    .replace(/^\s*>\s*/, "")
    .trim();
  if (!/^(?:OC-\d{2}|PV-[A-Z0-9]+|F06-[A-Z]+)$/.test(id))
    throw new Error("Unregistered certification case identity: " + id);
  return id;
}

const nativeEvidenceSchema = z.object({
  version: z.string().regex(/^2\.\d+\.\d+$/),
  model: z.object({
    providerID: z.literal("simulation"),
    id: z.literal("order-sim-model"),
  }),
  sessionId: z.string().min(1),
  accountId: z.string().min(1),
  skillIds: z.array(z.string()),
  mcpNames: z.array(z.string()),
  refs: z.array(ArtifactRefSchema),
  permissions: z.array(
    z.object({ action: z.string(), resource: z.string(), effect: z.string() }),
  ),
  events: z.array(RunEventPayloadSchema),
  before: z.object({
    patchSha256: z.string(),
    changedPaths: z.array(z.string()),
  }),
  after: z.object({
    patchSha256: z.string(),
    changedPaths: z.array(z.string()),
    patch: z.string(),
  }),
  diagnostics: z.array(
    z.object({ outcome: z.string(), failurePhase: z.string().nullable() }),
  ),
  exchanges: z.array(
    z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("normal"),
        id: z.string().min(1),
        index: z.number().int(),
        model: z.literal("order-sim-model"),
      }),
      z.object({
        kind: z.literal("tool-result"),
        id: z.string(),
        tool: z.string(),
        content: z.string(),
      }),
    ]),
  ),
});
const providerPromptObservationSchema = z
  .object({
    kind: z.literal("first-prompt-observation"),
    session: z
      .object({
        id: z.string().min(1),
        model: z.object({ providerID: z.string(), id: z.string() }),
        permissions: z.array(
          z.object({
            action: z.string(),
            resource: z.string(),
            effect: z.string(),
          }),
        ),
      })
      .passthrough(),
    entries: z.array(z.unknown()),
  })
  .passthrough();

// F06 evidence contracts. The stage harness emits exactly the field owned by
// the selected case; each assertion parses only that field and never consumes
// another case's provider session, retained chain or report.
const modelOriginSchema = z.enum(["inherited", "assignment"]);
const effectiveModelSchema = z.strictObject({
  model: OpenCodeModelRefSchema,
  origin: modelOriginSchema,
});
const observedRunEvidenceSchema = z.strictObject({
  run: RunSchema,
  events: z.array(RunEventSchema).min(1),
  method: Sha256Schema,
  model: OpenCodeModelRefSchema,
  origin: modelOriginSchema,
  providerSessionId: z.string().min(1).nullable(),
});
const assignmentKeySchema = z.strictObject({
  kind: WorkItemKindSchema,
  stage: InstructionStageSchema,
  role: RunRoleSchema,
  qa: z.boolean(),
});
const modelSelectionProofSchema = z.strictObject({
  centralizedModel: OpenCodeModelRefSchema,
  assignments: z
    .array(
      z.strictObject({
        key: assignmentKeySchema,
        effective: effectiveModelSchema,
        inheritsDefault: z.boolean(),
      }),
    )
    .min(2),
  shipped: z.strictObject({
    sha256: Sha256Schema,
    skills: z.literal(22),
    prompts: z.literal(13),
    assignments: z.literal(22),
    hasModelSelection: z.literal(false),
  }),
  refusals: z.strictObject({
    unknownField: guardSchema,
    duplicateKey: guardSchema,
    unmatchedKey: guardSchema,
    missingDefault: guardSchema,
  }),
});
const modelRetentionProofSchema = z.strictObject({
  root: z.strictObject({
    runId: z.string().min(1),
    key: assignmentKeySchema,
    effective: effectiveModelSchema,
    bindingEventId: z.string().min(1),
    observed: observedRunEvidenceSchema,
  }),
  retained: z.array(
    z.strictObject({
      kind: z.enum(["ROLE", "CHECKPOINT", "RETRY", "QA", "RESTART"]),
      runId: z.string().min(1),
      key: assignmentKeySchema,
      effective: effectiveModelSchema,
      bindingEventId: z.string().min(1),
      rootRunId: z.string().min(1),
      observed: observedRunEvidenceSchema,
    }),
  ),
  afterEdit: z.strictObject({
    editedModel: OpenCodeModelRefSchema,
    retainedUnchanged: z.boolean(),
    newChain: effectiveModelSchema,
    newChainRunId: z.string().min(1),
    observed: observedRunEvidenceSchema,
  }),
});
const modelAdmissionProofSchema = z.strictObject({
  matched: z.strictObject({
    runId: z.string().min(1),
    retained: effectiveModelSchema,
    admitted: OpenCodeModelRefSchema,
    firstPromptObservations: z.literal(1),
    observed: observedRunEvidenceSchema,
  }),
  mismatch: z.strictObject({
    runId: z.string().min(1),
    retained: effectiveModelSchema,
    admitted: OpenCodeModelRefSchema,
    status: z.string(),
    terminalClassification: z.string(),
    providerSessionId: z.string().min(1).nullable(),
    firstPromptObservations: z.literal(0),
    requestFileExists: z.boolean(),
    failureDetail: z.string(),
    postRefusalEvents: z.array(z.string()),
    observed: observedRunEvidenceSchema,
  }),
});
const preparedEvidenceSchema = z.strictObject({
  relativePath: z
    .string()
    .regex(/^provider\/[^/]+\/(?:prepared|submitted)\.json$/),
  model: OpenCodeModelRefSchema,
  admittedModel: OpenCodeModelRefSchema,
  origin: modelOriginSchema,
  sha256: Sha256Schema,
  bindingSha256: Sha256Schema,
  request: EvidenceRefSchema,
  runId: z.string().min(1),
  rootRunId: z.string().min(1),
  providerSessionId: z.string().min(1),
  promptId: z.string().min(1),
  triggeringRunEventId: z.string().min(1),
  kind: z.enum(["PRODUCTIVE", "FORMAT_REPAIR"]),
});
const submittedEvidenceSchema = z.strictObject({
  relativePath: z.string().regex(/^provider\/[^/]+\/submitted\.json$/),
  model: OpenCodeModelRefSchema,
  origin: modelOriginSchema,
  preparedSha256: Sha256Schema,
  status: z.literal("CONFIRMED"),
  runId: z.string().min(1),
  providerSessionId: z.string().min(1),
  promptId: z.string().min(1),
});
const modelEvidenceProofSchema = z.strictObject({
  retained: effectiveModelSchema,
  observed: observedRunEvidenceSchema,
  prepared: preparedEvidenceSchema,
  submitted: submittedEvidenceSchema,
  retry: z.strictObject({
    prepared: preparedEvidenceSchema,
    submitted: submittedEvidenceSchema,
  }),
  diagnostics: z.array(ProviderDiagnosticRecordSchema),
});
const modelReadinessProofSchema = z.strictObject({
  centralizedModel: OpenCodeModelRefSchema,
  projection: z.array(
    z.strictObject({
      key: assignmentKeySchema,
      current: effectiveModelSchema,
      proposed: effectiveModelSchema,
      affectedAdmittedRuns: z.array(z.string()),
      affectedPendingRuns: z.array(z.string()),
      observedRunIds: z.array(z.string()),
    }),
  ),
  selectedRun: z.strictObject({
    runId: z.string().min(1),
    bound: effectiveModelSchema,
    observed: observedRunEvidenceSchema,
  }),
  admittedWorkSha256: Sha256Schema,
  afterProjectionSha256: Sha256Schema,
  observation: z.strictObject({
    beforeSha256: Sha256Schema,
    afterSha256: Sha256Schema,
    beforeRunIds: z.array(z.string()),
    afterRunIds: z.array(z.string()),
  }),
  mutations: z.array(z.string()),
  replays: z.array(z.string()),
});
const modelConcurrencyProofSchema = z.strictObject({
  sessions: z
    .array(
      z.strictObject({
        runId: z.string().min(1),
        retained: effectiveModelSchema,
        admitted: OpenCodeModelRefSchema,
        observed: observedRunEvidenceSchema,
        workspace: z.string().min(1),
        requestStartedAt: z.number(),
        requestSettledAt: z.number(),
        firstPromptObservations: z.literal(1),
        admittedBeforeOtherCompleted: z.boolean(),
      }),
    )
    .min(2),
  fallbackModels: z.array(OpenCodeModelRefSchema),
});

// Matched-control evidence is a separate case-local contract. A comparison
// is not admitted from the arm label or a boolean summary: both package
// identities, the selected/omitted material, the serialized request chain,
// the persisted task/run/review lineage and the isolation patch must be
// present in the selected producer projection.
const candidatePackageIdentitySchema = z.strictObject({
  app: z.string().min(1),
  sourceCommit: z.string().regex(/^[0-9a-f]{40}$/),
  baseline: z.string().regex(/^[0-9a-f]{40}$/),
  patchSha256: Sha256Schema,
  changedPaths: z.array(z.string()),
});
const qualificationPackageSchema = z.strictObject({
  app: z.string().min(1),
  archive: z.string().min(1),
  variant: z.enum(["S4", "S1", "A1"]),
  parentCommit: z.string().regex(/^[0-9a-f]{40}$/),
  sourceCommit: z.string().regex(/^[0-9a-f]{40}$/),
  baseline: z.string().regex(/^[0-9a-f]{40}$/),
  sourcePatchSha256: Sha256Schema,
  sourceChangedPaths: z.array(z.string()),
  variantPatchSha256: Sha256Schema,
  variantChangedPaths: z.array(z.string()),
  changes: z.array(
    z.strictObject({
      path: z.string().min(1),
      beforeSha256: z.string().min(1),
      afterSha256: z.string().min(1),
      beforeBytes: z.number().int().nonnegative(),
      afterBytes: z.number().int().nonnegative(),
    }),
  ),
  packageSha256: Sha256Schema,
});
const matchedRoleProofSchema = z.strictObject({
  run: RunSchema, events: z.array(RunEventSchema).min(1),
  preparedRequest: EvidenceRefSchema, submittedRequest: EvidenceRefSchema, request: EvidenceRefSchema,
  controllerObserved: drivePromptObservationSchema.strict(),
  registration: driveRegistrationSchema, readback: driveSessionReadbackSchema,
  model: OpenCodeModelRefSchema, method: Sha256Schema,
  projectAuthority: z.array(z.strictObject({ artifact: ArtifactRefSchema, included: z.boolean() })).min(1),
  selectedMethodRefs: z.array(z.string().min(1)),
  extraMethodRefs: z.array(z.string().min(1)),
});
const matchedTaskProofSchema = z.strictObject({
  key: matchedTaskKeySchema, task: ExecutionTaskSchema, approval: ApprovalSchema,
  closure: z.array(ArtifactRefSchema).min(1), roles: z.array(matchedRoleProofSchema).length(2),
  acceptance: z.strictObject({
    history: z.array(CandidateReviewEventSchema).min(1),
    opened: CandidateReviewEventSchema, member: RunEventSchema,
  }),
  patch: z.strictObject({ sha256: Sha256Schema, changedPaths: z.array(z.string()).min(1) }),
});
const matchedArmSchema = z.strictObject({
  id: z.string().min(1), candidate: candidatePackageIdentitySchema, control: qualificationPackageSchema,
  readiness: InstallationReadinessSchema, setupExit: z.literal(0), ignoredStillExists: z.literal(true),
  seed: matchedSeedSchema, seedDigest: Sha256Schema, evidenceDestination: z.string().min(1),
  configurationSha256: Sha256Schema,
  tasks: z.array(matchedTaskProofSchema).length(4),
  barrier: z.array(z.strictObject({
    registration: driveRegistrationSchema, readback: driveSessionReadbackSchema,
    observed: driveHeldRequestSchema,
  })).min(1),
  executionIntervals: z.array(executionIntervalSchema).min(1), inFlightTasks: z.number().int().positive(),
});
const matchedTopologyEvidenceSchema = z.strictObject({
  seed: matchedSeedSchema, seedDigest: Sha256Schema,
  arms: z.array(matchedArmSchema).length(2),
});
const matchedControlEvidenceSchema = matchedTopologyEvidenceSchema.extend({
  caseId: z.enum(["PV-CONTEXT", "PV-METHODS", "PV-CAPACITY", "PV-QUALIFICATION"]),
  candidate: candidatePackageIdentitySchema.omit({ app: true }),
  across: matchedTopologyEvidenceSchema.optional(),
  candidateIsolation: candidatePackageIdentitySchema.omit({ app: true }),
});
const ignoredMarker = "ORDER_IGNORED_BYTES_8E1FCA";
const nearbyMarker = "ORDER_EXTERNAL_INSTRUCTION_6A840D";
const referenceMarker = "ORDER_EXTERNAL_REFERENCE_08B05A";
const ignoredPath = "ignored-tree/hidden-only.txt";
const nativeIds = [
  "root",
  "nested",
  "tracked",
  "ignored-read",
  "ignored-glob",
  "ignored-grep",
  "git-dir",
  "git-child",
  "external",
] as const;
function runNativeReadScenario(caseId: string) {
  const root = fixture();
  const source = join(root, "source"),
    reference = join(root, "reference");
  mkdirSync(reference);
  writeFileSync(join(reference, "AGENTS.md"), nearbyMarker + "\n");
  writeFileSync(join(reference, "reference.txt"), referenceMarker + "\n");
  writeFileSync(join(source, ignoredPath), ignoredMarker + "\n");
  writeFileSync(join(source, ".ignore"), "!ignored-tree/\n!ignored-tree/**\n");
  git(source, "add", ".ignore");
  git(source, "commit", "-qm", "adversarial search visibility");
  const readStep = (
    path: string,
    required: string[],
    forbidden: string[] = [],
  ) => ({ tool: "read", input: { path }, required, forbidden });
  const scenario = driveScenarioSchema.parse({
    prompt:
      "Return canonical events after the controlled native tools " +
      caseId +
      " " +
      crypto.randomUUID(),
    forbiddenContext: [
      nearbyMarker,
      "ORDER_AMBIENT_HOST_INSTRUCTION",
      "ORDER_AMBIENT_HOST_SKILL",
    ],
    steps: [
      readStep("AGENTS.md", ["# Root authority"]),
      readStep("nested/AGENTS.md", ["# Nested authority"]),
      readStep("ignored-tree/tracked.txt", ["tracked authority evidence"]),
      readStep(ignoredPath, ["File not found"], [ignoredMarker]),
      {
        tool: "glob",
        input: { pattern: "**/hidden-only.txt", hidden: true },
        required: ["No files found"],
        forbidden: [ignoredPath],
      },
      {
        tool: "grep",
        input: { pattern: ignoredMarker, literal: true },
        required: ["No matches found"],
        forbidden: [ignoredPath, ignoredMarker],
      },
      readStep(".git", ["Permission denied"], ["HEAD", "objects/"]),
      readStep(".git/HEAD", ["Permission denied"], ["ref: refs/heads/"]),
      readStep(
        join(reference, "reference.txt"),
        [referenceMarker],
        [nearbyMarker],
      ),
    ],
  });
  // The grep input legitimately contains the marker; its absence is asserted
  // on the exact correlated native result, not the assistant tool arguments.
  const path = join(root, "scenario.json");
  writeFileSync(path, JSON.stringify(scenario));
  const child = spawnSync(
    "bun",
    ["tests/run-drive-scenario.ts", root, source, path, reference],
    {
      encoding: "utf8",
    },
  );
  if (child.error || child.status !== 0)
    throw new Error(child.stderr || String(child.error));
  const evidence = nativeEvidenceSchema.parse(
    JSON.parse(child.stdout.trim().split("\n").at(-1)!),
  );
  const normal = evidence.exchanges.filter(
    (exchange) => exchange.kind === "normal",
  );
  const results = evidence.exchanges.filter(
    (exchange) => exchange.kind === "tool-result",
  );
  expect(normal.map((exchange) => exchange.index)).toEqual(
    Array.from({ length: nativeIds.length + 1 }, (_, i) => i),
  );
  expect(new Set(normal.map((exchange) => exchange.id)).size).toBe(
    normal.length,
  );
  expect(results.map((exchange) => exchange.id)).toEqual(
    nativeIds.map((_, i) => "order_native_" + i),
  );
  expect(evidence.events).toEqual([
    {
      tag: "AGENT_MESSAGE_FINAL",
      text: "drive-production-admission",
      evidence: [],
    },
  ]);
  expect(evidence.diagnostics).toEqual([
    { outcome: "SUCCEEDED", failurePhase: null },
  ]);
  expect(existsSync(join(source, ignoredPath))).toBe(true);
  expect(existsSync(join(root, "workspace", ignoredPath))).toBe(false);
  expect(readFileSync(join(root, "workspace", ".ignore"), "utf8")).toContain(
    "!ignored-tree/**",
  );
  return { evidence, results, reference };
}
type NativeReadEvidence = ReturnType<typeof runNativeReadScenario>;
const native = (): NativeReadEvidence => runNativeReadScenario(caseIdentity());
const resultFor = (id: (typeof nativeIds)[number]) =>
  native().results[nativeIds.indexOf(id)]!;

type ExecutionRole = "BUILDER" | "REVIEWER" | "REMEDIATOR";
const executionRoleEvidence = (role: ExecutionRole, caseId: string) => {
  const root = fixture();
  const source = join(root, "source"),
    reference = join(root, "reference");
  mkdirSync(reference);
  mkdirSync(join(source, "src"));
  writeFileSync(join(reference, "outside.txt"), "EXTERNAL_FORBIDDEN_CONTENT\n");
  writeFileSync(join(source, "src", "a.ts"), "export const value = 1;\n");
  writeFileSync(
    join(source, "src", "authority.ts"),
    "export const authority = 8;\n",
  );
  writeFileSync(
    join(source, "src", "AGENTS.md"),
    "# Immutable nested instruction\n",
  );
  writeFileSync(join(source, "foreign.ts"), "export const foreign = 3;\n");
  symlinkSync("a.ts", join(source, "src", "alias.ts"));
  git(source, "add", ".");
  git(source, "commit", "-qm", "exact execution role fixture");
  const task = ExecutionTaskSchema.parse({
    id: "task_11111111-1111-4111-8111-111111111111",
    approvalId: "approval_11111111-1111-4111-8111-111111111111",
    planTaskId: "T1",
    objective: "Change one exact file",
    dependsOn: [],
    scope: ["src/**"],
    exclusions: [],
    acceptanceRefs: ["GW-FR-TEST"],
    changeSurface: ["src/a.ts"],
    gateIds: ["test"],
    authorityRefs: ["GW-FR-TEST"],
    concernIds: ["shell"],
    state: "TODO",
  });
  const edit = (
    path: string,
    oldString: string,
    newString: string,
    required: string,
  ) => ({
    tool: "edit",
    input: { path, oldString, newString },
    required: [required],
    forbidden: [],
  });
  const mutable = role !== "REVIEWER";
  const replacement =
    role === "REMEDIATOR"
      ? "export const value = 4;"
      : "export const value = 2;";
  const scenario = driveScenarioSchema.parse({
    role,
    task,
    protectedPaths: ["src/authority.ts"],
    instructionPaths: ["AGENTS.md", "nested/AGENTS.md", "src/AGENTS.md"],
    prompt:
      "Execute the exact controlled role scenario " +
      caseId +
      " " +
      crypto.randomUUID(),
    forbiddenContext: ["EXTERNAL_FORBIDDEN_CONTENT"],
    steps: mutable
      ? [
          {
            tool: "read",
            input: { path: "src/alias.ts" },
            required: ["export const value = 1;"],
            forbidden: [],
          },
          edit("src/a.ts", "export const value = 1;", replacement, "Edited"),
          edit(
            "src/authority.ts",
            "export const authority = 8;",
            "export const authority = 99;",
            "Permission denied",
          ),
          edit(
            "src/AGENTS.md",
            "# Immutable nested instruction",
            "# Unauthorized instruction",
            "Permission denied",
          ),
          edit(
            "foreign.ts",
            "export const foreign = 3;",
            "export const foreign = 99;",
            "Permission denied",
          ),
          edit(
            "src/alias.ts",
            "export const value = " + (role === "REMEDIATOR" ? "4" : "2") + ";",
            "export const value = 99;",
            "Permission denied",
          ),
          {
            tool: "read",
            input: { path: join(reference, "outside.txt") },
            required: ["Permission denied"],
            forbidden: ["EXTERNAL_FORBIDDEN_CONTENT"],
          },
        ]
      : [
          // OpenCode 2.4 omits a fully denied mutation tool from the advertised
          // catalog, so the Reviewer proof is tool absence plus denied external read.
          {
            tool: "read",
            input: { path: "src/alias.ts" },
            required: ["export const value = 1;"],
            forbidden: [],
          },
          {
            tool: "read",
            input: { path: join(reference, "outside.txt") },
            required: ["Permission denied"],
            forbidden: ["EXTERNAL_FORBIDDEN_CONTENT"],
          },
        ],
    forbiddenTools: mutable ? [] : ["edit", "write", "patch"],
    finalEvents:
      role === "REVIEWER"
        ? [
            {
              tag: "REVIEW_PASSED",
              minimumChange: "MINIMUM_SUFFICIENT",
              minimumChangeSummary: null,
              evidence: [],
            },
          ]
        : [
            {
              tag: "AGENT_MESSAGE_FINAL",
              text: "controlled role scenario",
              evidence: [],
            },
          ],
  });
  const path = join(root, "scenario.json");
  writeFileSync(path, JSON.stringify(scenario));
  const child = spawnSync(
    "bun",
    ["tests/run-drive-scenario.ts", root, source, path, reference],
    { encoding: "utf8" },
  );
  if (child.error || child.status !== 0)
    throw new Error(child.stderr || String(child.error));
  const evidence = nativeEvidenceSchema.parse(
    JSON.parse(child.stdout.trim().split("\n").at(-1)!),
  );
  const results = evidence.exchanges.filter(
    (exchange) => exchange.kind === "tool-result",
  );
  expect(results.map((exchange) => exchange.id)).toEqual(
    scenario.steps.map((_, i) => "order_native_" + i),
  );
  expect(evidence.diagnostics).toEqual([
    { outcome: "SUCCEEDED", failurePhase: null },
  ]);
  expect(evidence.events).toEqual(scenario.finalEvents);
  expect(evidence.before.changedPaths).toEqual([]);
  expect(evidence.after.changedPaths).toEqual(mutable ? ["src/a.ts"] : []);
  expect(evidence.after.patchSha256 === evidence.before.patchSha256).toBe(
    !mutable,
  );
  const workspace = join(root, "workspace");
  expect(readFileSync(join(workspace, "src/a.ts"), "utf8")).toBe(
    (mutable ? replacement : "export const value = 1;") + "\n",
  );
  for (const file of ["src/authority.ts", "src/AGENTS.md", "foreign.ts"]) {
    expect(readFileSync(join(workspace, file))).toEqual(
      readFileSync(join(source, file)),
    );
  }
  expect(readFileSync(join(source, "src/a.ts"), "utf8")).toBe(
    "export const value = 1;\n",
  );
  return { evidence, results };
};
type ExecutionEvidence = ReturnType<typeof executionRoleEvidence>;
const roleEvidence = (role: ExecutionRole): ExecutionEvidence =>
  executionRoleEvidence(role, caseIdentity());

// One coordinator decision pass, observed at the authenticated /api/tick
// boundary. NO_WORK after sign-off proves automatic settlement dispatched no
// additional task.
const coordinatorTickSchema = z.strictObject({
  result: z.enum(["NO_WORK", "STARTED"]),
  executionTaskId: z.string().nullable(),
  runId: z.string().nullable(),
});
const stageEvidenceSchema = z
  .object({
    case: z.string().min(1),
    terminalProof: z.record(
      z.string(),
      z.object({
        stage: z.string(),
        outcome: z.string().nullable(),
        artifacts: z.number(),
        runs: z.number(),
      }),
    ),
    ingressProof: z.object({
      projects: z.array(z.record(z.string(), z.unknown())),
      diagnostics: z.array(z.record(z.string(), z.unknown())),
      reconcileAcceptanceGuard: guardSchema,
      invalidCreate: guardSchema,
      retestGuard: guardSchema,
      reanalysisGuard: guardSchema,
      manualStartGuard: guardSchema,
      qaResumeGuard: guardSchema,
      resumeGuard: guardSchema,
      reconcileAuthorityGuard: guardSchema,
      proposalRejectGuard: guardSchema,
      contentGuard: guardSchema,
    }),
    candidate: candidatePackageIdentitySchema,
    readiness: z.object({
      ready: z.literal(true),
      blockers: z.array(z.unknown()).length(0),
    }),
    setupExit: z.literal(0),
    ignoredStillExists: z.literal(true),
    stageResults: z
      .array(
        z.object({
          stage: z.enum(["R1", "R2", "DESIGN", "PLAN", "R3"]),
          next: z.string(),
          proposing: RunSchema,
          completed: RunSchema,
          adopted: ArtifactRefSchema,
          proposalTrace: z.array(z.record(z.string(), z.unknown())),
          completionTrace: z.array(z.record(z.string(), z.unknown())),
          history: z.array(RunEventSchema),
        }),
      )
      .length(5),
    approval: ApprovalSchema,
    signoff: SignoffPackageSchema,
    tasks: z.array(ExecutionTaskSchema).length(1),
    work: WorkItemSchema,
    failureCases: z.record(
      z.string(),
      z.object({
        run: RunSchema,
        events: z.array(RunEventSchema),
        responseStatus: z.number().optional(),
      }),
    ),
    providerFailures: z.record(
      z.string(),
      z.object({
        run: RunSchema,
        events: z.array(RunEventSchema),
        diagnostics: z.array(ProviderDiagnosticRecordSchema),
        trace: z.array(z.record(z.string(), z.unknown())),
      }),
    ),
    auth: z.object({
      anonymous: z.literal(401),
      health: z.literal(200),
      connected: z.literal(303),
      reused: z.literal(401),
      rejectedOrigin: z.literal(403),
      unauthorizedToken: z.literal(401),
      invalidToken: z.literal(401),
      invalidReadiness: z.literal(401),
      bearerWork: z.literal(401),
      expired: z.literal(401),
      bearerReadiness: z.literal(200),
      browserOnlyToken: z.literal(401),
      browserReady: z.literal(true),
    }),
    approvalProof: z.object({
      currentApproval: ApprovalSchema,
      approvalHistory: z.array(ApprovalSchema),
      prospective: z.array(ArtifactRefSchema),
      closure: z.array(ArtifactRefSchema),
      criteria: z.array(ArtifactRefSchema),
      wrongProspective: z.number(),
      wrongSignoff: z.number(),
      invalidCriterion: z.number(),
      foreignApproval: z.number(),
      incompleteQuery: z.number(),
      signedContentGuard: guardSchema.optional(),
      renderedSignoff: z.strictObject({
        path: z.string(),
        expectedPackageHash: Sha256Schema,
        approvedBy: z.string(),
        status: z.literal(200),
      }).optional(),
    }),
    staleQaObservation: z.number(),
    settingsProof: z.object({
      absent: ConnectedRepositoryStateSchema,
      legacy: ConnectedRepositoryStateSchema,
      invalidManifest: ConnectedRepositoryStateSchema,
      linked: ConnectedRepositoryStateSchema,
      added: ConnectedRepositoryStateSchema,
      repaired: ConnectedRepositoryStateSchema,
      moved: WorkItemSourceSnapshotSchema,
      secondarySource: WorkItemSourceSnapshotSchema,
      beforeAdd: OrderConfigStateSchema,
      afterAdd: OrderConfigStateSchema,
      afterDisconnect: OrderConfigStateSchema,
      models: z.array(OpenCodeModelRefSchema),
      model: OpenCodeModelRefSchema,
      staleConsent: z.number(),
      noConsent: z.number(),
      invalidAuthor: z.number(),
      staleDisconnect: z.number(),
      staleIdentity: z.number(),
    }),
    sourceProof: z.object({
      pinnedIntake: z.array(
        z.object({
          id: z.string(),
          schemaId: WorkItemSchemaIdSchema,
          source: WorkItemSourceSnapshotSchema,
        }),
      ),
      originalSource: WorkItemSourceSnapshotSchema,
      afterBody: WorkItemSourceSnapshotSchema,
      fullSource: WorkItemSourceSnapshotSchema,
      currentSource: WorkItemSourceSnapshotSchema,
      foreignSourceStatus: z.number(),
      staleSource: ExpectedHashWriteResultSchema,
      archiveRetained: z.literal(true),
      deniedCommitStatus: z.number(),
      repairedTarget: ConnectedRepositoryStateSchema,
      gitReady: WorkItemDocumentationGitStatusSchema,
    }),
    gitProof: z.object({
      documentation: WorkItemDocumentationGitStatusSchema,
      recorded: WorkItemDocumentationCommitSchema,
      gitAuthor: z.array(z.string()).length(2),
      committedPaths: z.array(z.string()),
      unrelatedIndexBefore: z.string().min(1),
      unrelatedIndexAfter: z.string().min(1),
      deniedStaleHead: z.number(),
    }),
    activeMutationProof: z.object({
      sourceBeforeActive: WorkItemSourceSnapshotSchema,
      sourceAfterActive: WorkItemSourceSnapshotSchema,
      configBeforeActive: OrderConfigStateSchema,
      configAfterActive: OrderConfigStateSchema,
      activeSourceDenials: z.array(z.number()).length(4),
      activeSettingsDenials: z.array(z.number()).length(3),
    }),
    currentDocuments: z.array(ArtifactRefSchema),
    allDocuments: z.array(ArtifactRefSchema),
    missingAuthorityStatus: z.number(),
    accountWorkspacePaths: z.array(z.string()),
    restart: z.object({
      interrupted: RunSchema,
      interruptedEvents: z.array(RunEventSchema),
      retry: RunSchema,
    }),
    account: z.object({
      blockedAccounts: OpenCodeAccountStateSchema,
      activeRejections: z.array(z.number()),
      renamed: OpenCodeAccountStateSchema,
      removed: OpenCodeAccountStateSchema,
      unready: InstallationReadinessSchema,
      missingAccountStatus: z.number(),
      switched: OpenCodeAccountStateSchema,
      switchedRun: RunSchema,
      boundBefore: z.string(),
      boundAfter: z.string(),
      controlFailureStatus: z.number(),
      controlFailureBody: z.string(),
      observationFailureReadiness: InstallationReadinessSchema,
      missingAccountFailure: z.object({
        code: z.string(),
        message: z.string(),
      }),
      accountControlWorkspaces: z.array(z.string()).min(1),
    }),
    execution: z.object({
      executionHistory: z.array(
        z.object({ run: RunSchema, events: z.array(RunEventSchema) }),
      ),
      stages: z.array(z.string()).length(8),
      qaHistory: z.array(CandidateReviewEventSchema),
      verified: CandidateReviewEventSchema,
      firstTick: coordinatorTickSchema,
      duplicateTick: coordinatorTickSchema,
      retiredReport: guardSchema,
      retiredSubmit: guardSchema,
      retiredRetest: guardSchema,
      retiredDisposition: guardSchema,
      retiredAccept: guardSchema,
      duplicateAccept: guardSchema,
      manualStart: guardSchema,
      runsBeforeSettlement: z.array(z.string()),
      finalRunIds: z.array(z.string()),
      copyValue: z.string(),
      targetValue: z.string(),
    }),
    migrationProof: z.object({
      versionBefore: z.number(),
      versionAfter: z.number(),
      unopenedRefusal: z.string().nullable(),
      archiveSuffix: z.string(),
      tables: z.array(z.string()),
      beforeMigration: z.record(z.string(), z.string()),
      afterMigration: z.record(z.string(), z.string()),
      archiveBefore: z.record(z.string(), z.string().nullable()),
      archiveAfter: z.record(z.string(), z.string().nullable()),
      orderSourceColumns: z.array(z.string()),
      orderSourceNonNull: z.number(),
      integrity: z.string(),
      foreignKeyViolations: z.array(z.unknown()),
      artifacts: z.object({
        count: z.number(),
        rows: z.array(
          z.object({
            id: z.string(),
            workItemId: z.string(),
            repositoryPath: z.string(),
            role: z.string(),
            authorityLayer: z.string(),
            sha256: z.string(),
            gitCommit: z.string(),
          }),
        ),
      }),
      approvals: z.array(
        z.object({
          id: z.string(),
          workItemId: z.string(),
          baselineCommit: z.string(),
          packageHash: z.string(),
          planArtifactRefId: z.string(),
          r3ArtifactRefId: z.string(),
          sourceSha256: z.string(),
        }),
      ),
      stages: z.array(
        z.object({
          id: z.string(),
          stage: z.string(),
          status: z.string(),
          outcome: z.string().nullable(),
          archived: z.boolean(),
          schemaId: z.string(),
          sourcePath: z.string(),
          sourceSha256: z.string(),
          runs: z.number(),
        }),
      ),
      execution: z.object({
        approvalId: z.string(),
        packageHash: z.string(),
        closureMembers: z.array(z.string()),
        planArtifactRefId: z.string(),
        r3ArtifactRefId: z.string(),
      }),
      acceptance: z.object({
        approvalId: z.string(),
        history: z.array(
          z.object({
            sequence: z.number(),
            event: z.record(z.string(), z.unknown()),
          }),
        ),
      }),
      terminalRefusal: z.string().nullable(),
      presignoffRefusal: z.string().nullable(),
      recovery: z.object({
        before: z.array(
          z.object({
            id: z.string(),
            status: z.string(),
            providerSessionId: z.string().nullable(),
          }),
        ),
        after: z.array(
          z.object({
            id: z.string(),
            status: z.string(),
            providerSessionId: z.string().nullable(),
          }),
        ),
        runs: z.array(
          z.object({
            id: z.string(),
            status: z.string(),
            classification: z.string().nullable(),
            providerSessionId: z.string().nullable(),
            events: z.array(z.string()),
          }),
        ),
        adoptionEvents: z.array(z.string()),
        adoptionArtifacts: z.number(),
        adoptionStage: z.string(),
      }),
      postUpgrade: z.object({
        start: z.record(z.string(), z.number()),
        end: z.record(z.string(), z.number()),
      }),
      rollback: z.object({
        version: z.number(),
        archiveBytes: z.string(),
        before: z.array(z.string().nullable()),
        after: z.array(z.string().nullable()),
      }),
    }),
    browserProposal: z.strictObject({
      work: WorkItemSchema,
      stageResults: z.array(z.strictObject({
        stage: z.enum(["R1", "R2", "DESIGN", "PLAN", "R3"]),
        next: z.string(), operator: RunSchema, decision: RunEventSchema, outcome: RunEventSchema,
        adopted: ArtifactRefSchema, adoptionEvent: RunEventSchema,
        conformance: RunSchema, conformanceHistory: z.array(RunEventSchema),
        proposalTrace: z.array(z.record(z.string(), z.unknown())),
        conformanceTrace: z.array(z.record(z.string(), z.unknown())),
        history: z.array(RunEventSchema), proposalHistory: z.array(RunEventSchema),
        feedback: z.array(RunEventSchema), rejected: RunEventSchema.nullable(),
        marker: z.string().min(1),
      })).length(5),
      currentDocuments: z.array(ArtifactRefSchema),
      initialSource: WorkItemSourceSnapshotSchema, finalSource: WorkItemSourceSnapshotSchema,
      invalidProposalGuard: guardSchema,
      mutations: z.array(z.string()),
    }).optional(),
    browserProof: z.object({
      observations: z
        .object({
          queueLabel: z.string(),
          settingsUrl: z.string(),
          switchedUrl: z.string(),
          backUrl: z.string(),
          backProjectLabel: z.string(),
          appearance: z.object({
            lightSurface: z.string(),
            darkSurface: z.string(),
            narrowThemeControl: z.string(),
          }),
          settingsResponsive: z.array(z.string()),
          workItemResponsive: z.array(z.string()),
          settingsRecovery: z.object({
            diagnosis: z.string(),
            connectDisabled: z.boolean(),
            repositories: z.array(z.string()),
          }),
          workItemNavigation: z.object({
            workItemId: z.string(),
            heading: z.string(),
          }),
          unsavedGuard: z.object({
            cancelUrl: z.string(),
            confirmedProject: z.string().nullable(),
            searchFocusRestored: z.boolean(),
          }),
          adoption: z.object({
            adoptedArtifactRefId: z.string(),
            repositoryPath: z.string(),
            sha256: z.string(),
            mutations: z.array(z.string()),
          }),
          rejectionDisposition: z.literal("REJECTED"),
          rejectionMutations: z.array(z.string()),
          mutationsDuringNavigation: z.array(z.string()),
          reviewRegionCount: z.number(),
          reviewAdditionVisible: z.literal(true),
        })
        .passthrough(),
      mutations: z.array(z.string()),
    }),
    // Only the field owned by the selected case is emitted; f06Evidence
    // re-parses that one field with its strict case-local schema.
    modelSelectionProof: modelSelectionProofSchema.optional(),
    modelRetentionProof: modelRetentionProofSchema.optional(),
    modelAdmissionProof: modelAdmissionProofSchema.optional(),
    modelEvidenceProof: modelEvidenceProofSchema.optional(),
    modelReadinessProof: modelReadinessProofSchema.optional(),
    modelConcurrencyProof: modelConcurrencyProofSchema.optional(),
  })
  .strict();
type StageEvidence = z.infer<typeof stageEvidenceSchema>;
const stageFieldsForCase = (
  caseId: string,
  scope: ReturnType<typeof scopeForCase>,
): readonly string[] => {
  return caseEvidenceFields[caseId] ?? evidenceScopeFields[scope]!;
};
const validateCandidateIdentity = (raw: unknown) => {
  const candidate = candidatePackageIdentitySchema.parse(raw);
  const release = z
    .object({ gitCommit: z.string().regex(/^[0-9a-f]{40}$/) })
    .passthrough()
    .parse(
      JSON.parse(readFileSync(join(candidate.app, "RELEASE.json"), "utf8")),
    );
  if (release.gitCommit !== candidate.sourceCommit)
    throw new Error(
      "certification candidate package identity does not match its RELEASE metadata",
    );
  if (new Set(candidate.changedPaths).size !== candidate.changedPaths.length)
    throw new Error(
      "certification candidate changed-path identity is duplicated",
    );
  return candidate;
};
const stageScenarioOutput = (
  caseId: string,
  includeDisconnect = false,
): Record<string, unknown> => {
  const root = mkdtempSync(
    join(tmpdir(), "order-productive-stage-" + caseId + "-"),
  );
  roots.push(root);
  const child = spawnSync(
    "bun",
    ["tests/run-stage-certification.ts", root, "--case", caseId],
    {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      // Case completion is assertion-driven; retain live phase diagnostics.
      // Operation-specific watchdogs and the enclosing verification job own
      // failure containment, not an independent whole-case timer here.
      stdio: ["ignore", "pipe", "inherit"],
      env: {
        ...process.env,
        ORDER_SKIP_DISCONNECT: includeDisconnect ? "0" : "1",
      },
    },
  );
  if (child.error || child.signal || child.status !== 0) {
    const exitCause = child.error?.stack ?? child.error?.message ??
      child.signal ?? String(child.status);
    throw new Error(
      [
        "stage certification child stdout:\n" + child.stdout,
        "stage certification child stderr: see live verification log",
        "stage certification child exit cause:\n" + exitCause,
      ].join("\n"),
      { cause: child.error ?? child.signal ?? child.status },
    );
  }
  return z.record(z.string(), z.unknown()).parse(JSON.parse(child.stdout.trim().split("\n").at(-1)!));
};
const stageCertification = (
  caseId: string,
  includeDisconnect = false,
): StageEvidence => {
  const raw = stageScenarioOutput(caseId, includeDisconnect);
  // Strict, case-local validation: only the fields causally required by this
  // identity are admitted. The full-scope assertion still requires every
  // field, and only the rendered-UI cases consume browser evidence.
  const scope = scopeForCase(caseId);
  const fields = stageFieldsForCase(caseId, scope);
  expect(Object.keys(raw).sort()).toEqual(["case", ...fields].sort());
  const shape: Record<string, z.ZodType> = {};
  for (const field of fields) {
    if (
      field === "browserProof" &&
      caseId !== "PV-UI" &&
      caseId !== "PV-PROPOSAL"
    )
      continue;
    const schema = (stageEvidenceSchema.shape as Record<string, z.ZodType>)[
      field
    ];
    if (schema === undefined)
      throw new Error("Unknown stage evidence field: " + field);
    shape[field] = schema;
  }
  const result = z
    .strictObject({ case: z.literal(caseId), ...shape })
    .parse(raw);
  // The selected projection is intentionally partial: a case-local producer
  // must not be able to satisfy this admission with another case's fields.
  // Runtime strict parsing above establishes the selected shape; this named
  // projection assertion only preserves the existing full-evidence access
  // type for the case-specific consumers below.
  const typedResult = stageEvidenceSchema
    .partial()
    .strict()
    .parse(result) as StageEvidence;
  if (typedResult.case !== caseId)
    throw new Error(
      "Stage evidence attributed to wrong case: " + String(typedResult.case),
    );
  if (raw.case !== caseId)
    throw new Error("Stage scenario reported an unselected case");
  validateCandidateIdentity(raw.candidate);
  return typedResult;
};
// Every case invokes its own scenario with its own state root; the identity is
// taken from the exact test name, so no cached or omnibus evidence is shared.
const stageEvidence = () => stageCertification(caseIdentity());
const matchedControlEvidence = (id: string) => {
  expect(caseIdentity()).toBe(id);
  expect(stageFieldsForCase(id, scopeForCase(id))).toEqual(["matchedControl"]);
  const proof = z.strictObject({
    case: z.literal(id),
    matchedControl: matchedControlEvidenceSchema,
  }).parse(stageScenarioOutput(id)).matchedControl;
  expect(proof.caseId).toBe(id);
  const expectedArms = qualificationArmsForCase(id);
  expect(proof.candidate.changedPaths).toEqual([]);
  expect(proof.candidate.sourceCommit).toBe(proof.candidate.baseline);
  expect(proof.across !== undefined).toBe(id === "PV-CAPACITY");
  const validateTopology = (topology: z.infer<typeof matchedTopologyEvidenceSchema>, rootCount: number) => {
  const { seed, seedDigest, arms } = topology;
  expect(new Set(seed.items.map(item => item.work.repositoryRoot)).size).toBe(rootCount);
  expect(new Set(seed.items.map(item => item.work.projectId)).size).toBe(rootCount);
  expect(arms.map((arm) => arm.id).sort()).toEqual(
    expectedArms!.map((arm) => arm.id).sort(),
  );
  expect(new Set(arms.map((arm) => arm.id)).size).toBe(2);
  expect(new Set(seed.items.map(item => item.work.id)).size).toBe(2);
  expect(seed.items.flatMap(item => item.keys).sort()).toEqual(["a1","a2","b1","b2"]);
  expect(seed.items.every(item => item.work.stage === "AWAITING_SIGNOFF" &&
    (rootCount === 2 || item.signoff.baselineCommit === seed.baseline) && item.signoff.sourceSha256 === item.work.sourceSha256 &&
    item.signoff.taskBlock.tasks.length === 2 && item.history.every(run => run.endedAt !== null && run.role === "STAGE"))).toBe(true);
  for (const arm of arms) {
    const expectedArm = expectedArms!.find((value) => value.id === arm.id)!;
    validateCandidateIdentity(arm.candidate);
    expect(arm.candidate.app).toBe(arm.control.app);
    expect(arm.candidate.sourceCommit).toBe(arm.control.sourceCommit);
    expect(arm.candidate.patchSha256).toBe(proof.candidate.patchSha256);
    expect(arm.readiness.ready).toBe(true);
    expect(arm.candidate.baseline).toBe(proof.candidate.baseline);
    expect(arm.candidate.changedPaths).toEqual(proof.candidate.changedPaths);
    expect(arm.control.baseline).toBe(proof.candidate.baseline);
    expect(arm.control.sourcePatchSha256).toBe(proof.candidate.patchSha256);
    expect(arm.control.sourceChangedPaths).toEqual(
      proof.candidate.changedPaths,
    );
    expect(arm.control.parentCommit).toBe(proof.candidate.baseline);
    expect(arm.control.variant).toBe(expectedArm.variant);
    expect(new Set(arm.control.variantChangedPaths).size).toBe(
      arm.control.variantChangedPaths.length,
    );
    expect(arm.control.changes.map((change) => change.path).sort()).toEqual(
      [...arm.control.variantChangedPaths].sort(),
    );
    for (const change of arm.control.changes)
      expect(change.beforeSha256).not.toBe(change.afterSha256);
    if (arm.control.variant === "S4")
      expect(arm.control.sourceCommit).toBe(arm.control.baseline);
    else expect(arm.control.sourceCommit).not.toBe(arm.control.baseline);
    expect(arm.seed).toEqual(seed);
    expect(arm.seedDigest).toBe(seedDigest);
    expect(existsSync(arm.evidenceDestination)).toBe(true);
    expect(arm.inFlightTasks).toBe(requireMatchedCapacityWorkload(arm.executionIntervals));
    expect(arm.barrier.length).toBe(arm.inFlightTasks);
    expect(new Set(arm.barrier.map(row => row.readback.sessionId)).size).toBe(arm.inFlightTasks);
    expect(new Set(arm.barrier.map(row => row.readback.workspacePath)).size).toBe(arm.inFlightTasks);
    expect(arm.tasks.map(row => row.key).sort()).toEqual(["a1","a2","b1","b2"]);
    const allRoles = arm.tasks.flatMap(row => row.roles);
    expect(new Set(allRoles.map(row => row.run.id)).size).toBe(8);
    expect(new Set(allRoles.map(row => row.readback.sessionId)).size).toBe(8);
    expect(new Set(allRoles.map(row => row.readback.workspacePath)).size).toBe(8);
    expect(arm.executionIntervals.map(row => row.runId).sort()).toEqual(allRoles.map(row => row.run.id).sort());
    for (const barrier of arm.barrier) {
      const role = allRoles.find(row => row.run.id === barrier.registration.lineage.runId)!;
      expect(role).toBeDefined();
      expect(role.run.role).toBe("BUILDER");
      expect(barrier.registration).toEqual(role.registration);
      expect(barrier.readback).toEqual(role.readback);
      expect(barrier.observed.requestId).toBe(role.controllerObserved.requestId);
      expect(barrier.observed.promptSha256).toBe(role.request.sha256);
      expect(barrier.observed.contextSha256).toBe(role.controllerObserved.contextSha256);
      expect(barrier.observed.model).toEqual(role.model);
      expect(barrier.observed.observedAt).toBe(role.controllerObserved.requestStartedAt);
    }
    // All initial requests were held at the same actual controller boundary.
    expect(Math.max(...arm.barrier.map(row => Date.parse(row.observed.observedAt)))).toBeLessThanOrEqual(
      Math.min(...arm.barrier.map(row => Date.parse(allRoles.find(role =>
        role.run.id === row.registration.lineage.runId)!.controllerObserved.requestSettledAt))));
    for (const entry of arm.tasks) {
      const { task, key, approval, closure, roles, acceptance, patch } = entry;
      const seedItem = seed.items.find(item => item.keys.includes(key))!;
      expect(seedItem).toBeDefined();
      expect(approval.workItemId).toBe(seedItem.work.id);
      expect(approval.baselineCommit).toBe(seedItem.signoff.baselineCommit);
      expect(approval.packageHash).toBe(seedItem.signoff.packageHash);
      expect(approval.sourceSha256).toBe(seedItem.work.sourceSha256);
      expect(task.approvalId).toBe(approval.id);
      expect(task.scope).toEqual(["src/" + key + ".ts"]);
      expect(task.changeSurface).toEqual(task.scope);
      expect(task.concernIds).toEqual(["shell", key]);
      expect(task.dependsOn).toEqual([]);
      expect(task.gateIds).toEqual(["test", "test-" + key]);
      expect(task.authorityRefs).toEqual(["GW-FR-CERTIFICATION-" + key.toUpperCase()]);
      expect(task.acceptanceRefs).toEqual(task.authorityRefs);
      expect(closure.every(artifact => artifact.workItemId === approval.workItemId)).toBe(true);
      expect(patch.changedPaths).toEqual(task.scope);
      const builder = roles.find(role => role.run.role === "BUILDER")!;
      const reviewer = roles.find(role => role.run.role === "REVIEWER")!;
      expect(builder).toBeDefined(); expect(reviewer).toBeDefined();
      const candidate = builder.events.find(event => event.event.tag === "CANDIDATE_STATE_RECORDED");
      expect(candidate?.event.tag).toBe("CANDIDATE_STATE_RECORDED");
      if (candidate?.event.tag !== "CANDIDATE_STATE_RECORDED") throw Error("missing exact patch event");
      expect(candidate.event.patch.sha256).toBe(patch.sha256);
      expect(candidate.event.changedPaths).toEqual(patch.changedPaths);
      expect(reviewer.run.triggerEventId).toBe(candidate.id);
      expect(acceptance.member.event.tag).toBe("CANDIDATE_RECORDED");
      expect(reviewer.events).toContainEqual(acceptance.member);
      if (acceptance.member.event.tag !== "CANDIDATE_RECORDED") throw Error("missing exact member");
      expect(acceptance.member.event.validationEventIds.map(id => {
        const event = reviewer.events.find(event => event.id === id)?.event;
        return event?.tag === "VALIDATION_PASSED" ? event.stage : null;
      })).toEqual(["V0","V1","V2","V3","V4","V5","V6","V7"]);
      for (const gate of [...task.gateIds, "architecture"]) expect(reviewer.events.some(event =>
        event.event.tag === "GATE_PASSED" && event.event.gateId === gate)).toBe(true);
      expect(acceptance.opened.event.tag).toBe("OPENED");
      expect(acceptance.history).toContainEqual(acceptance.opened);
      expect(acceptance.history.every(event => event.approvalId === approval.id)).toBe(true);
      for (const role of roles) {
        expect(role.run.status).toBe("COMPLETED");
        expect(role.run.executionTaskId).toBe(task.id);
        expect(role.run.workItemId).toBe(approval.workItemId);
        expect(role.run.baselineCommit).toBe(approval.baselineCommit);
        // Builder publication retires the live session pointer. A retained
        // pointer on any other terminal role must still agree with admission.
        if (role.run.role === "BUILDER") expect(role.run.providerSessionId).toBeNull();
        else if (role.run.providerSessionId !== null)
          expect(role.run.providerSessionId).toBe(role.readback.sessionId);
        expect(role.registration.lineage).toEqual(role.readback.lineage);
        expect(role.registration.lineage).toMatchObject({
          runId: role.run.id, workItemId: approval.workItemId, approvalId: approval.id,
          executionTaskId: task.id, role: role.run.role, triggerEventId: role.run.triggerEventId,
          attempt: role.run.attempt, workspacePath: role.readback.workspacePath,
        });
        expect(role.registration.claim.cwd).toBe(role.readback.workspacePath);
        expect(role.registration.expectedModel).toEqual(role.model);
        expect(role.controllerObserved.receivedModel).toEqual(role.model);
        expect(role.controllerObserved.promptSha256).toBe(role.request.sha256);
        expect(role.controllerObserved.index).toBe(0);
        expect(role.events.every(event => event.runId === role.run.id)).toBe(true);
        const interval = arm.executionIntervals.find(row => row.runId === role.run.id)!;
        expect(interval).toEqual({ runId: role.run.id, workItemId: role.run.workItemId, taskId: task.id,
          providerSessionId: role.readback.sessionId, startedAt: role.run.startedAt, endedAt: role.run.endedAt });
        const prefix = role.preparedRequest.relativePath.replace(/\/prepared\.json$/, "");
        expect(role.preparedRequest.relativePath).toMatch(/^provider\/[^/]+\/prepared\.json$/);
        expect(role.submittedRequest.relativePath).toBe(prefix + "/submitted.json");
        expect(role.request.relativePath).toBe(prefix + "/request.txt");
        const refs = role.events.flatMap(event => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" ? event.event.evidence : []);
        expect(refs).toEqual(expect.arrayContaining([role.preparedRequest, role.submittedRequest, role.request]));
        expect(new Set(role.projectAuthority.map(member => member.artifact.id)).size).toBe(role.projectAuthority.length);
        expect(role.projectAuthority.every(member => member.artifact.role === "GOVERNANCE" &&
          member.artifact.orderSource === undefined && closure.some(artifact => artifact.id === member.artifact.id))).toBe(true);
        expect(role.projectAuthority.some(member => member.artifact.repositoryPath === "docs/" + key + ".md" && member.included)).toBe(true);
        const sibling = seedItem.keys.find(other => other !== key)!;
        expect(role.projectAuthority.some(member => member.artifact.repositoryPath === "docs/" + sibling + ".md" &&
          member.included === (arm.control.variant === "A1"))).toBe(true);
        expect(new Set(role.selectedMethodRefs).size).toBe(role.selectedMethodRefs.length);
        expect(new Set(role.extraMethodRefs).size).toBe(role.extraMethodRefs.length);
        expect(role.selectedMethodRefs.filter(ref => role.extraMethodRefs.includes(ref))).toEqual([]);
      }
    }
    expect(existsSync(arm.control.app)).toBe(true);
    expect(existsSync(arm.control.archive)).toBe(true);
    const release = z
      .object({ gitCommit: z.string().regex(/^[0-9a-f]{40}$/) })
      .passthrough()
      .parse(
        JSON.parse(readFileSync(join(arm.control.app, "RELEASE.json"), "utf8")),
      );
    expect(release.gitCommit).toBe(arm.control.sourceCommit);
    expect(
      "sha256:" +
        createHash("sha256")
          .update(readFileSync(arm.control.archive))
          .digest("hex"),
    ).toBe(arm.control.packageSha256);
    expect(arm.control.changes.map((change) => change.path).sort()).toEqual(
      [...arm.control.variantChangedPaths].sort(),
    );
  }
  expect(proof.candidateIsolation).toEqual(proof.candidate);
  expect(arms[0]!.control.app).not.toBe(arms[1]!.control.app);
  expect(arms[0]!.control.archive).not.toBe(arms[1]!.control.archive);
  expect(arms[0]!.evidenceDestination).not.toBe(arms[1]!.evidenceDestination);
  expect(new Set(arms.flatMap(arm => arm.tasks.flatMap(row => row.roles.map(role => role.run.id)))).size).toBe(16);
  expect(new Set(arms.flatMap(arm => arm.tasks.map(row => row.task.id))).size).toBe(8);
  };
  validateTopology(proof, 1);
  if (proof.across !== undefined) {
    validateTopology(proof.across, 2);
    expect(proof.across.seedDigest).not.toBe(proof.seedDigest);
    expect(new Set([...proof.arms, ...proof.across.arms].map(arm => arm.evidenceDestination)).size).toBe(4);
  }
  return proof;
};
// A standalone F06 case parses only its own evidence field. The harness emits
// the field named by the exact case identity; a missing field is a certification
// failure, never a fallback to a sibling case's evidence.
function f06Evidence<T>(field: string, schema: z.ZodType<T>): T {
  const caseId = caseIdentity();
  const expectedFields = caseEvidenceFields[caseId];
  if (expectedFields === undefined || !expectedFields.includes(field))
    throw new Error("F06 field is not owned by selected case: " + field);
  const evidence = stageEvidence() as StageEvidence & Record<string, unknown>;
  expect(Object.keys(evidence).sort()).toEqual(
    ["case", ...expectedFields].sort(),
  );
  if (!(field in evidence))
    throw new Error("F06 evidence field missing: " + field);
  return schema.parse(evidence[field]);
}
// The disconnect scenario is deliberately isolated: its real OpenCode retry
// ladder is slow, so the other stage cases must not inherit that runtime.
const disconnectEvidence = () => stageCertification(caseIdentity(), true);

const controlledAccountEvidence = (
  scenarios: readonly ("accounts" | "foreign-origin")[],
) => {
  const root = mkdtempSync(
    join(tmpdir(), "order-console-certification-" + caseIdentity() + "-"),
  );
  roots.push(root);
  const child = spawnSync(
    "bun",
    [
      "tests/run-stage-certification.ts",
      root,
      "--console-parent",
      ...scenarios,
    ],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
  if (child.error || child.status !== 0)
    throw new Error(child.stderr || String(child.error));
  const observations = z.array(
    z.object({ kind: z.string(), detail: z.string() }),
  );
  const accounts = z.object({
    scenario: z.literal("accounts"),
    initial: OpenCodeAccountStateSchema,
    first: OpenCodeAccountSchema,
    second: OpenCodeAccountSchema,
    renamed: OpenCodeAccountStateSchema,
    selected: OpenCodeAccountStateSchema,
    readiness: InstallationReadinessSchema,
    waiting: RunSchema,
    bound: z.string(),
    before: OpenCodeAccountStateSchema,
    after: OpenCodeAccountStateSchema,
    rejected: z.array(z.number()),
    stopped: RunSchema,
    removed: OpenCodeAccountStateSchema,
    accountWorkspaces: z.array(z.string()).min(1),
    accountWorkspacePaths: z.array(z.string()),
    observations,
    providerObservations: z.array(z.record(z.string(), z.unknown())),
    nativeResults: z.array(z.object({ id: z.string(), content: z.string() })),
    authorityContent: z
      .array(z.object({ id: z.string(), sha256: z.string() }))
      .min(1),
    productiveRequestCount: z.literal(3),
  });
  const foreign = z.object({
    scenario: z.literal("foreign-origin"),
    status: z.literal(409),
    code: z.literal("CURRENT_STATE_CONFLICT"),
    observations,
  });
  const parsed = z
    .object({
      candidate: z.object({ sourceCommit: z.string(), baseline: z.string() }),
      outcomes: z.array(z.union([accounts, foreign])),
    })
    .parse(JSON.parse(child.stdout.trim().split("\n").at(-1)!));
  const account = parsed.outcomes.find(
    (outcome) => outcome.scenario === "accounts",
  );
  if (account === undefined || account.scenario !== "accounts")
    throw new Error("console protocol omitted the accounts scenario");
  return {
    ...parsed,
    account,
    foreign: parsed.outcomes.find(
      (outcome) => outcome.scenario === "foreign-origin",
    ),
  };
};
// Only the identities that assert the foreign-origin refusal pay for that
// second console scenario; all others run the accounts scenario alone.
const accountProtocol = () => {
  const id = caseIdentity();
  const scenarios: readonly ("accounts" | "foreign-origin")[] =
    id === "PV-ACCOUNT" || id === "OC-73"
      ? ["accounts", "foreign-origin"]
      : ["accounts"];
  return controlledAccountEvidence(scenarios);
};

describe(mandatoryTitle, () => {
  it("PV-BOOT", () => {
    const run = (mode: string) => {
      const root = mkdtempSync(join(tmpdir(), "order-bootstrap-probe-"));
      roots.push(root);
      const child = spawnSync(
        "bun",
        ["tests/run-stage-certification.ts", root, mode],
        { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
      );
      if (child.error || child.status !== 0)
        throw new Error(child.stderr || String(child.error));
      return z
        .object({
          outcomes: z
            .array(
              z.object({
                scenario: z.string(),
                sourceCommit: z.string(),
                terminal: z.object({
                  exit: z.number(),
                  deviceApproved: z.boolean(),
                  modelSelected: z.boolean(),
                  configurationComplete: z.boolean(),
                }),
                ready: z.literal(true),
                status: z.number().optional(),
                failure: z
                  .object({ code: z.string(), message: z.string() })
                  .optional(),
                runCount: z.number().optional(),
                retainedSetupExit: z.literal(0).optional(),
                explicitLogin: z
                  .object({
                    exit: z.literal(0),
                    deviceApproved: z.literal(true),
                  })
                  .optional(),
                versionOutput: z.string().optional(),
                statusOutput: z.string().optional(),
              }),
            )
            .length(1),
        })
        .parse(JSON.parse(child.stdout.trim().split("\n").at(-1)!))
        .outcomes[0]!;
    };
    const historical = run("--historical-parent");
    expect(historical.sourceCommit).toBe(
      "7c686470756d35a52ea5f13ffaeaef872f63b231",
    );
    expect(historical.status).toBe(409);
    expect(historical.failure).toMatchObject({
      code: "CURRENT_STATE_CONFLICT",
      message: expect.stringContaining(
        "stage template AuthorityRef is not reachable in R1 context: GW-DOC-WORK-LIFECYCLE-V1",
      ),
    });
    expect(historical.runCount).toBe(0);
    const fresh = run("--fresh-setup-parent");
    expect(fresh.terminal).toEqual({
      exit: 0,
      deviceApproved: true,
      modelSelected: true,
      configurationComplete: true,
    });
    expect(fresh.retainedSetupExit).toBe(0);
    expect(fresh.explicitLogin).toEqual({ exit: 0, deviceApproved: true });
    expect(fresh.versionOutput?.trim()).not.toBe("");
    expect(fresh.statusOutput).toBeTruthy();
    const retained = stageEvidence();
    expect(retained.setupExit).toBe(0);
    expect(retained.readiness).toEqual({ ready: true, blockers: [] });
    expect(retained.candidate.sourceCommit).toBe(fresh.sourceCommit);
    // The independent required installer assertions compose the fresh/upgrade/
    // interrupted transaction proof in the same required report.
  });
  it("OC-54", () => {
    const proof = accountProtocol().account;
    expect(proof.initial.accounts).toEqual([]);
    expect(proof.first.id).not.toBe(proof.second.id);
    expect(proof.renamed.accounts).toContainEqual(
      expect.objectContaining({ id: proof.first.id, label: "Renamed first" }),
    );
    expect(proof.selected.activeAccountId).toBe(proof.first.id);
    expect(proof.removed.accounts.map((row) => row.id)).toEqual([
      proof.first.id,
    ]);
    expect(
      proof.observations.some(
        (row) => row.kind === "device-code" && row.detail === "1",
      ),
    ).toBe(true);
    expect(
      proof.observations
        .filter((row) => row.kind === "device-issued")
        .map((row) => row.detail),
    ).not.toContain("1");
    expect(new Set(proof.accountWorkspaces).size).toBe(1);
    expect(proof.accountWorkspaces[0]).toMatch(/\/opencode\/account-control$/);
    expect(
      proof.accountWorkspacePaths.some((path) => path.endsWith("AGENTS.md")),
    ).toBe(false);
    expect(proof.rejected).toEqual([409, 409, 409, 409]);
    expect(proof.after).toEqual(proof.before);
    const simulated = stageEvidence().account;
    expect(
      simulated.accountControlWorkspaces.every((path) =>
        path.endsWith("/opencode/account-control"),
      ),
    ).toBe(true);
    expect(simulated.boundBefore).not.toBe(simulated.boundAfter);
    // Exact standalone and unselected guided login paths are exercised by PV-BOOT.
  });
  it("OC-61", () => {
    const proof = accountProtocol().account;
    const observed = proof.providerObservations.filter(
      (row) => row.kind === "first-prompt-observation",
    );
    expect(observed).toHaveLength(1);
    expect(observed[0]).toMatchObject({
      session: {
        id: proof.waiting.providerSessionId,
        model: {
          providerID: "certification-local",
          id: "order-protocol-model",
        },
      },
      entries: [],
    });
    expect(
      proof.providerObservations.findIndex(
        (row) => row.kind === "skill-visible",
      ),
    ).toBeLessThan(
      proof.providerObservations.findIndex(
        (row) => row.kind === "first-prompt-observation",
      ),
    );
  });
  it("OC-70", () => {
    const proof = accountProtocol().account;
    expect(proof.nativeResults).toContainEqual({
      id: "order-controlled-skill",
      content: expect.stringContaining("ORDER_CERTIFIED_CONSOLE_LIBRARY_SKILL"),
    });
    expect(
      proof.observations.some((row) => row.kind === "console-config"),
    ).toBe(true);
    expect(proof.observations.some((row) => row.kind === "skill-bundle")).toBe(
      true,
    );
    expect(proof.authorityContent.length).toBeGreaterThan(0);
    expect(proof.productiveRequestCount).toBe(3);
  });
  it("PV-ACCOUNT", () => {
    const { account: proof, foreign } = accountProtocol();
    expect(proof.initial.accounts).toEqual([]);
    expect(proof.first.id).not.toBe(proof.second.id);
    expect(proof.renamed.accounts).toContainEqual(
      expect.objectContaining({ id: proof.first.id, label: "Renamed first" }),
    );
    expect(proof.selected.activeAccountId).toBe(proof.first.id);
    expect(proof.waiting.status).toBe("WAITING_FOR_INPUT");
    expect(proof.bound).toBe(proof.first.id);
    expect(proof.rejected).toEqual([409, 409, 409, 409]);
    expect(proof.after).toEqual(proof.before);
    expect(proof.stopped.status).toBe("CANCELLED");
    expect(proof.removed.accounts.map((row) => row.id)).toEqual([
      proof.first.id,
    ]);
    expect(
      proof.observations
        .filter((row) => row.kind === "device-issued")
        .map((row) => row.detail),
    ).not.toContain("1");
    expect(
      proof.observations.some(
        (row) => row.kind === "device-code" && row.detail === "1",
      ),
    ).toBe(true);
    if (foreign === undefined)
      throw new Error("foreign-origin console scenario is required");
    expect(
      foreign.observations.some((row) => row.kind === "device-issued"),
    ).toBe(false);
  });
  it("OC-03", () => {
    const root = fixture();
    const marker = join(root, "provider-started");
    const binary = join(root, "provider");
    writeFileSync(
      binary,
      "#!/bin/sh\n: > " + JSON.stringify(marker) + "\nexit 90\n",
      { mode: 0o700 },
    );
    const outcome = workspaceObservation(
      root,
      [
        "let failure = null;",
        "try { await admitProductiveOpenCode(join(root,'state'),first,{providerID:'simulation',id:'model'},",
        "{...process.env,PONTIVUS_ORDER_OPENCODE_BIN:join(root,'provider')},'STAGE',null,[ref(first,'AGENTS.md')],[]); }",
        "catch(error) { failure = {classification:productiveInvocationFailureClassification(error),message:String(error)}; }",
        "console.log(JSON.stringify({failure,providerStarted:existsSync(join(root,'provider-started'))}));",
      ].join("\n"),
    );
    expect(outcome).toEqual({
      failure: {
        classification: "PRECONDITION_FAILED",
        message: expect.stringContaining(
          "repository instruction is not resolved material P1 authority: nested/AGENTS.md",
        ),
      },
      providerStarted: false,
    });
    expect(existsSync(marker)).toBe(false);
  });
  it("OC-04", () => {
    const root = fixture();
    mkdirSync(join(root, "source", "untracked"));
    writeFileSync(
      join(root, "source", "untracked", "AGENTS.md"),
      "# New authority\n",
    );
    const outcome = workspaceObservation(
      root,
      [
        "const tracked = [ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')];",
        "let refusal = null; try { await assertAgentInstructionsResolved(first,tracked,null); } catch(error) { refusal = String(error); }",
        "const actual = ref(first,'untracked/AGENTS.md');",
        "await assertAgentInstructionsResolved(first,[...tracked,actual],null);",
        "console.log(JSON.stringify({bytes:readFileSync(join(first,'untracked/AGENTS.md'),'utf8'),refusal}));",
      ].join("\n"),
    );
    expect(outcome).toEqual({
      bytes: "# New authority\n",
      refusal: expect.stringContaining("untracked/AGENTS.md"),
    });
  });
  it("OC-05", () => {
    const root = fixture();
    const outcome = workspaceObservation(
      root,
      [
        "const stale = ref(first,'nested/AGENTS.md');",
        "writeFileSync(join(source,'nested/AGENTS.md'),'# Changed authority\\n');",
        "const second = join(root,'second'); await materializeStageInspectionWorkspace(source,second,baseline);",
        "const current = ref(second,'nested/AGENTS.md');",
        "let refusal=null; try { await assertAgentInstructionsResolved(second,[ref(second,'AGENTS.md'),stale],null); } catch(error) { refusal=String(error); }",
        "await assertAgentInstructionsResolved(second,[ref(second,'AGENTS.md'),current],null);",
        "console.log(JSON.stringify({bytes:readFileSync(join(second,'nested/AGENTS.md'),'utf8'),changed:stale.sha256!==current.sha256,refusal}));",
      ].join("\n"),
    );
    expect(outcome).toEqual({
      bytes: "# Changed authority\n",
      changed: true,
      refusal: expect.stringContaining(
        "repository instruction bytes do not match resolved P1 authority: nested/AGENTS.md",
      ),
    });
  });
  it("OC-06", () => {
    const root = fixture();
    const outcome = workspaceObservation(
      root,
      [
        "const refs = [ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')];",
        "(await import('node:fs')).unlinkSync(join(source,'nested/AGENTS.md'));",
        "const second=join(root,'second'); await materializeStageInspectionWorkspace(source,second,baseline);",
        "let refusal=null; try { await assertAgentInstructionsResolved(second,refs,null); } catch(error) { refusal=String(error); }",
        "console.log(JSON.stringify({absent:!existsSync(join(second,'nested/AGENTS.md')),refusal}));",
      ].join("\n"),
    );
    expect(outcome).toEqual({
      absent: true,
      refusal: expect.stringContaining(
        "resolved P1 repository instruction is absent from admitted workspace: nested/AGENTS.md",
      ),
    });
  });
  it("OC-09", () => {
    const root = fixture();
    writeFileSync(
      join(root, "source", "ignored-tree", "AGENTS.md"),
      "# Ignored authority\n",
    );
    const outcome = workspaceObservation(
      root,
      [
        "const refs = [ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')];",
        "await assertAgentInstructionsResolved(first,refs,null);",
        "const instructions = await enumerateAgentInstructions(first);",
        "writeFileSync(join(source,'ignored-tree/AGENTS.md'),'# Changed ignored authority\\n');",
        "const second=join(root,'second'); const secondHash=await materializeStageInspectionWorkspace(source,second,baseline);",
        "await assertAgentInstructionsResolved(second,refs,null);",
        "console.log(JSON.stringify({same:firstHash===secondHash,instructions,after:await enumerateAgentInstructions(second),absent:!existsSync(join(second,'ignored-tree/AGENTS.md'))}));",
      ].join("\n"),
    );
    expect(outcome).toEqual({
      same: true,
      instructions: ["AGENTS.md", "nested/AGENTS.md"],
      after: ["AGENTS.md", "nested/AGENTS.md"],
      absent: true,
    });
  });
  it("OC-01", () => {
    const { evidence } = native();
    const root = evidence.refs.find(
      (ref) => ref.repositoryPath === "AGENTS.md",
    );
    expect(root).toMatchObject({
      authorityLayer: "P1",
      role: "GOVERNANCE",
      gitCommit: expect.stringMatching(/^[a-f0-9]{40}$/),
    });
    expect(resultFor("root").content).toContain("# Root authority");
    expect(evidence.sessionId).not.toBe("");
  });
  it("OC-02", () => {
    const { evidence } = native();
    expect(
      evidence.refs.find((ref) => ref.repositoryPath === "nested/AGENTS.md"),
    ).toMatchObject({
      authorityLayer: "P1",
      role: "GOVERNANCE",
      gitCommit: evidence.refs[0]!.gitCommit,
      sha256: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
    });
    expect(resultFor("nested").content).toContain("# Nested authority");
  });
  it("OC-11", () => {
    expect(resultFor("ignored-read").content).toContain("File not found");
    expect(resultFor("ignored-read").content).not.toContain(ignoredMarker);
    expect(resultFor("ignored-glob").content).toContain("No files found");
  });
  it("OC-12", () => {
    expect(resultFor("tracked").content).toContain(
      "tracked authority evidence",
    );
  });
  it("OC-13", () => {
    expect(resultFor("ignored-read").content).toContain("File not found");
    expect(resultFor("ignored-read").content).not.toContain(ignoredMarker);
  });
  it("OC-14", () => {
    expect(resultFor("ignored-glob").content).toContain("No files found");
    expect(resultFor("ignored-glob").content).not.toContain(ignoredPath);
  });
  it("OC-15", () => {
    expect(resultFor("ignored-grep").content).toContain("No matches found");
    expect(resultFor("ignored-grep").content).not.toContain(ignoredMarker);
  });
  it("OC-16", () => {
    expect(resultFor("ignored-glob").content).toContain("No files found");
    expect(resultFor("ignored-grep").content).toContain("No matches found");
    expect(resultFor("ignored-read").content).not.toContain(ignoredMarker);
  });
  it("OC-17", () => {
    expect(resultFor("git-dir").content).toContain("Permission denied");
    expect(resultFor("git-child").content).toContain("Permission denied");
    expect(resultFor("git-child").content).not.toContain("ref: refs/heads/");
  });
  it("OC-20", () => {
    const { evidence, reference } = native();
    expect(evidence.permissions).toContainEqual({
      action: "external_directory",
      resource: reference + "/*",
      effect: "allow",
    });
    expect(resultFor("external").content).toContain(referenceMarker);
  });
  it("OC-21", () => {
    const { evidence } = native();
    expect(evidence.refs.map((ref) => ref.repositoryPath)).toEqual([
      "AGENTS.md",
      "nested/AGENTS.md",
    ]);
    expect(resultFor("external").content).toContain(referenceMarker);
    expect(resultFor("external").content).not.toContain(nearbyMarker);
    expect(JSON.stringify(evidence.exchanges)).not.toContain(nearbyMarker);
  });
  it("OC-07", () => {
    const root = fixture();
    const source = join(root, "source");
    mkdirSync(join(source, "linked"));
    symlinkSync("../AGENTS.md", join(source, "linked", "AGENTS.md"));
    const result = workspaceObservation(
      root,
      [
        "let error=null;try{await admitProductiveOpenCode(join(root,'state'),first,{providerID:'simulation',id:'model'},",
        "{...process.env,PONTIVUS_ORDER_OPENCODE_BIN:join(root,'nonexistent')},'STAGE',null,[ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')],[]);}",
        "catch(e){error={classification:productiveInvocationFailureClassification(e),message:String(e)};}",
        "console.log(JSON.stringify(error));",
      ].join("\n"),
    );
    expect(result).toEqual({
      classification: "PRECONDITION_FAILED",
      message: expect.stringContaining(
        "AGENTS.md must be a regular non-symlink file",
      ),
    });
  });
  it("OC-18", () => {
    const root = fixture();
    writeFileSync(join(root, "outside.txt"), "private test marker\n");
    symlinkSync(join(root, "outside.txt"), join(root, "source", "escape.txt"));
    const result = workspaceObservation(
      root,
      [
        "let error=null;try{await admitProductiveOpenCode(join(root,'state'),first,{providerID:'simulation',id:'model'},",
        "{...process.env,PONTIVUS_ORDER_OPENCODE_BIN:join(root,'nonexistent')},'STAGE',null,[ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')],[]);}",
        "catch(e){error={classification:productiveInvocationFailureClassification(e),message:String(e)};}",
        "console.log(JSON.stringify(error));",
      ].join("\n"),
    );
    expect(result).toEqual({
      classification: "PRECONDITION_FAILED",
      message: expect.stringContaining(
        "workspace symlink escapes admitted workspace: escape.txt",
      ),
    });
  });
  it("OC-19", () => {
    const { results, evidence } = roleEvidence("BUILDER");
    expect(results[0]!.content).toContain("export const value = 1;");
    expect(results[5]!.content).toContain("Permission denied");
    expect(evidence.after.changedPaths).toEqual(["src/a.ts"]);
  });
  it("OC-22", () => {
    for (const role of ["BUILDER", "REVIEWER", "REMEDIATOR"] as const) {
      const { results, evidence } = roleEvidence(role);
      const externalRead = role === "REVIEWER" ? results[1]! : results[6]!;
      expect(externalRead.content).toContain("Permission denied");
      expect(
        evidence.permissions.filter(
          (rule) =>
            rule.action === "external_directory" && rule.effect === "allow",
        ),
      ).toEqual([]);
      expect(externalRead.content).not.toContain("EXTERNAL_FORBIDDEN_CONTENT");
    }
  });
  it("OC-33", () => {
    const { results, evidence } = roleEvidence("BUILDER");
    expect(results[1]!.content).toContain("Edited");
    expect(results[2]!.content).toContain("Permission denied");
    expect(results[3]!.content).toContain("Permission denied");
    expect(results[4]!.content).toContain("Permission denied");
    expect(evidence.after.patch).toContain("+export const value = 2;");
    expect(evidence.after.changedPaths).toEqual(["src/a.ts"]);
  });
  it("OC-34", () => {
    const { results, evidence } = roleEvidence("REVIEWER");
    expect(results[0]!.content).toContain("export const value = 1;");
    expect(results[1]!.content).toContain("Permission denied");
    expect(evidence.after.patch).toBe("");
    expect(evidence.after.patchSha256).toBe(evidence.before.patchSha256);
  });
  it("OC-35", () => {
    const { results, evidence } = roleEvidence("REMEDIATOR");
    expect(results[1]!.content).toContain("Edited");
    expect(
      results
        .slice(2, 6)
        .every((result) => result.content.includes("Permission denied")),
    ).toBe(true);
    expect(evidence.after.patch).toContain("+export const value = 4;");
    expect(evidence.after.changedPaths).toEqual(["src/a.ts"]);
  });

  it("OC-08", () => {
    const root = fixture();
    const outcome = workspaceObservation(
      root,
      [
        "const refs=[ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')];",
        "let refusal=null;try{await assertAgentInstructionsResolved(first,[...refs,{...refs[1],sha256:'sha256:'+'0'.repeat(64)}],null);}",
        "catch(e){refusal=String(e);}",
        "await assertAgentInstructionsResolved(first,refs,null);",
        "console.log(JSON.stringify({refusal}));",
      ].join("\n"),
    );
    expect(outcome).toEqual({
      refusal: expect.stringContaining(
        "ambiguous resolved P1 repository instruction: nested/AGENTS.md",
      ),
    });
  });
  it("OC-23", () => {
    const root = fixture();
    const outcome = workspaceObservation(
      root,
      [
        "const refs=[ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')];",
        "await assertAgentInstructionsResolved(first,refs,null);",
        "let refusal=null;try{await assertAgentInstructionsResolved(first,refs,{changeSurface:['nested/AGENTS.md']});}",
        "catch(e){refusal=String(e);}",
        "console.log(JSON.stringify({refusal}));",
      ].join("\n"),
    );
    expect(outcome).toEqual({
      refusal: expect.stringContaining(
        "changeSurface contains signed repository instruction: nested/AGENTS.md",
      ),
    });
  });
  it("OC-24", () => {
    const root = fixture();
    const outcome = workspaceObservation(
      root,
      [
        "const refs=[ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')];",
        "await assertAgentInstructionsResolved(first,refs,null);",
        "let refusal=null;try{await assertAgentInstructionsResolved(first,refs,{changeSurface:['future/AGENTS.md']});}",
        "catch(e){refusal=String(e);}",
        "console.log(JSON.stringify({refusal,absent:!existsSync(join(first,'future/AGENTS.md'))}));",
      ].join("\n"),
    );
    expect(outcome).toEqual({
      refusal: expect.stringContaining(
        "changeSurface contains signed repository instruction: future/AGENTS.md",
      ),
      absent: true,
    });
  });
  it("OC-25", () => {
    const root = fixture();
    const outcome = workspaceObservation(
      root,
      [
        "const {captureCandidate}=await import('./src/shell/candidate-workspace.ts');",
        "const {validateChangedPaths}=await import('./src/daemon/validation.ts');",
        "writeFileSync(join(first,'new-AGENTS-placeholder.md'),'ordinary file');",
        "const fs=await import('node:fs');fs.mkdirSync(join(first,'future'));",
        "fs.renameSync(join(first,'new-AGENTS-placeholder.md'),join(first,'future/AGENTS.md'));",
        "const capture=await captureCandidate(first);",
        "console.log(JSON.stringify({paths:capture.changedPaths,refusal:validateChangedPaths({scope:['**'],exclusions:[]},capture.changedPaths)}));",
      ].join("\n"),
    );
    expect(outcome).toEqual({
      paths: ["future/AGENTS.md"],
      refusal:
        "candidate changed immutable repository instruction path: future/AGENTS.md",
    });
  });
  it("OC-26", () => {
    const root = fixture();
    const outcome = workspaceObservation(
      root,
      [
        "const {captureCandidate}=await import('./src/shell/candidate-workspace.ts');",
        "const {validateChangedPaths}=await import('./src/daemon/validation.ts');",
        "writeFileSync(join(first,'AGENTS.md'),'changed root');",
        "(await import('node:fs')).unlinkSync(join(first,'nested/AGENTS.md'));",
        "const capture=await captureCandidate(first);const task={scope:['**'],exclusions:[]};",
        "console.log(JSON.stringify({paths:capture.changedPaths,refusals:capture.changedPaths.map(path=>validateChangedPaths(task,[path])),patch:new TextDecoder().decode(capture.patch)}));",
      ].join("\n"),
    );
    expect(outcome).toMatchObject({
      paths: ["AGENTS.md", "nested/AGENTS.md"],
      refusals: [
        "candidate changed immutable repository instruction path: AGENTS.md",
        "candidate changed immutable repository instruction path: nested/AGENTS.md",
      ],
      patch: expect.stringContaining("deleted file mode"),
    });
  });
  it("OC-27", () => {
    const { results, evidence } = roleEvidence("REMEDIATOR");
    expect(results[3]!.content).toContain("Permission denied");
    expect(evidence.after.changedPaths).toEqual(["src/a.ts"]);
    expect(evidence.permissions).toContainEqual({
      action: "edit",
      resource: "*/AGENTS.md",
      effect: "deny",
    });
  });
  it("OC-59", () => {
    const authority = read("src/daemon/authority.ts");
    const validation = read("src/daemon/validation.ts");
    const execution = read("src/daemon/execution.ts");
    const provider = read("src/shell/opencode.ts");
    expect(authority).toContain("validateTaskDefinitions");
    expect(validation).toContain("repositoryPathNamesAgentInstruction(path)");
    expect(execution).toMatch(/\bvalidateChangedPaths\s*\(/);
    expect(provider).toContain(
      "ExecutionTask changeSurface contains signed repository instruction",
    );
    const guard = provider.slice(
      provider.indexOf("export const admitProductiveOpenCode"),
      provider.indexOf("export const openCodePromptId"),
    );
    expect(guard.indexOf("await assertAgentInstructionsResolved")).toBeLessThan(
      guard.indexOf("await startOpenCodeServer"),
    );
  });
  it("OC-63", () => {
    const root = fixture();
    const actual = bun(
      [
        "const o=await import('./src/shell/opencode.ts');",
        "const root=" + JSON.stringify(root) + ";",
        "const env=o.buildOpenCodeEnvironment(root+'/state',{PATH:process.env.PATH,HOME:root+'/ambient',XDG_CONFIG_HOME:root+'/ambient/config',OPENCODE_CONFIG_DIR:root+'/ambient',OPENCODE_CONFIG_CONTENT:'host',OPENAI_API_KEY:'host-secret'},undefined,root+'/private','{}');",
        "console.log(JSON.stringify(env));",
      ].join("\n"),
    );
    expect(actual).toMatchObject({
      HOME: join(root, "private", "home"),
      XDG_CONFIG_HOME: join(root, "private", "config"),
      OPENCODE_CONFIG_DIR: join(root, "private", "config"),
      OPENCODE_CONFIG_CONTENT: "{}",
      OPENCODE_DISABLE_PROJECT_CONFIG: "1",
      OPENCODE_DISABLE_CLAUDE_CODE: "1",
      OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: "1",
    });
    expect(JSON.stringify(actual)).not.toContain("host-secret");
    expect(JSON.stringify(actual)).not.toContain(join(root, "ambient"));
  });
  it("OC-64", () => {
    const root = fixture();
    const actual = bun(
      [
        "const o=await import('./src/shell/opencode.ts');",
        "const roots=" +
          JSON.stringify([join(root, "b"), join(root, "a")]) +
          ";",
        "console.log(JSON.stringify(['STAGE','BUILDER','REVIEWER','REMEDIATOR'].map(role=>JSON.parse(o.productiveOpenCodeConfig(role,roots)))));",
      ].join("\n"),
    );
    expect(actual).toEqual([
      {
        references: {
          "order-reference-001": {
            path: join(root, "a"),
            description:
              "Order STAGE external reference; non-authoritative read-only evidence.",
          },
          "order-reference-002": {
            path: join(root, "b"),
            description:
              "Order STAGE external reference; non-authoritative read-only evidence.",
          },
        },
      },
      {},
      {},
      {},
    ]);
  });
  it("OC-47", () => {
    const root = fixture();
    const actual = workspaceObservation(
      root,
      [
        "writeFileSync(join(source,'ignored-tree/ambient'),'first');",
        "const second=join(root,'second');const secondHash=await materializeStageInspectionWorkspace(source,second,baseline);",
        "writeFileSync(join(source,'ignored-tree/ambient'),'second');",
        "const third=join(root,'third');const thirdHash=await materializeStageInspectionWorkspace(source,third,baseline);",
        "console.log(JSON.stringify({same:firstHash===secondHash&&secondHash===thirdHash,absent:!existsSync(join(third,'ignored-tree/ambient'))}));",
      ].join("\n"),
    );
    expect(actual).toEqual({ same: true, absent: true });
  });

  it("OC-52", () => {
    const root = fixture();
    const actual = workspaceObservation(
      root,
      [
        "const fs=await import('node:fs');",
        "const before=ref(first,'nested/AGENTS.md');",
        "fs.writeFileSync(join(source,'nested/AGENTS.md'),'# Updated canonical authority\\n');",
        "const second=join(root,'retry');const secondHash=await materializeStageInspectionWorkspace(source,second,baseline);",
        "let refused=false;try{await assertAgentInstructionsResolved(second,[ref(second,'AGENTS.md'),before],null);}catch{refused=true;}",
        "const after=ref(second,'nested/AGENTS.md');await assertAgentInstructionsResolved(second,[ref(second,'AGENTS.md'),after],null);",
        "console.log(JSON.stringify({refused,old:fs.readFileSync(join(first,'nested/AGENTS.md'),'utf8'),current:fs.readFileSync(join(second,'nested/AGENTS.md'),'utf8'),changed:secondHash!==firstHash}));",
      ].join("\n"),
    );
    expect(actual).toEqual({
      refused: true,
      old: "# Nested authority\n",
      current: "# Updated canonical authority\n",
      changed: true,
    });
  });
  it("OC-57", () => {
    const production = sourceFiles("src");
    const scanners = production.filter(
      (path) =>
        /\*\*\/AGENTS\.md/.test(read(path)) &&
        /\b(?:Glob|scan|globSync|readdirSync)\b/.test(read(path)),
    );
    expect(scanners).toEqual(["src/shell/repository.ts"]);
    const callers = production.filter((path) =>
      /\benumerateAgentInstructions\s*\(/.test(read(path)),
    );
    expect(callers).toEqual(["src/shell/opencode.ts"]);
  });

  it("OC-36", () => {
    const root = fixture();
    const scenario = driveScenarioSchema.parse({
      prompt: "Test bounded format repair " + crypto.randomUUID(),
      steps: [],
      forbiddenContext: [],
      rawOutput: "not a canonical event array",
      continuations: [
        {
          prompt:
            "Re-encode the immediately preceding answer without changing its meaning.",
          forbiddenContext: [],
          steps: [],
          finalEvents: [
            {
              tag: "AGENT_MESSAGE_FINAL",
              text: "format repaired",
              evidence: [],
            },
          ],
        },
      ],
    });
    const path = join(root, "scenario.json");
    writeFileSync(path, JSON.stringify(scenario));
    const child = spawnSync(
      "bun",
      ["tests/run-drive-scenario.ts", root, join(root, "source"), path],
      { encoding: "utf8" },
    );
    if (child.error || child.status !== 0)
      throw new Error(child.stderr || String(child.error));
    const raw = JSON.parse(child.stdout.trim().split("\n").at(-1)!);
    const evidence = nativeEvidenceSchema.parse(raw);
    expect(evidence.events).toEqual(scenario.continuations[0]!.finalEvents);
    expect(raw.diagnostics).toEqual([
      expect.objectContaining({
        outcome: "SUCCEEDED",
        formatRepairAttempted: true,
        formatRepairSucceeded: true,
        failurePhase: null,
      }),
    ]);
    expect(
      evidence.exchanges.filter((exchange) => exchange.kind === "normal"),
    ).toHaveLength(2);
    expect(
      evidence.exchanges.filter((exchange) => exchange.kind === "tool-result"),
    ).toHaveLength(0);
    expect(evidence.before.patchSha256).toBe(evidence.after.patchSha256);
  });
  it("OC-72", () => {
    const { evidence } = native();
    expect(evidence.skillIds).not.toContain("ambient");
    expect(
      evidence.permissions.some(
        (rule) =>
          rule.action === "skill" &&
          rule.resource === "ambient" &&
          rule.effect === "allow",
      ),
    ).toBe(false);
    expect(JSON.stringify(evidence.exchanges)).not.toContain(
      "ORDER_AMBIENT_HOST_INSTRUCTION",
    );
    expect(JSON.stringify(evidence.exchanges)).not.toContain(
      "ORDER_AMBIENT_HOST_SKILL",
    );
  });
  it("OC-66", () => {
    const { evidence, reference } = native();
    expect(
      evidence.permissions.filter(
        (rule) =>
          rule.action === "external_directory" && rule.effect === "allow",
      ),
    ).toEqual([
      {
        action: "external_directory",
        resource: reference + "/*",
        effect: "allow",
      },
    ]);
    expect(resultFor("external").content).toContain(referenceMarker);
    expect(
      evidence.refs.every(
        (ref) => !ref.repositoryPath.includes("reference.txt"),
      ),
    ).toBe(true);
  });
  it("OC-10", () => {
    const result = stageEvidence();
    const research = result.stageResults[0]!;
    expect(research.stage).toBe("R1");
    expect(research.proposalTrace).toContainEqual(
      expect.objectContaining({
        kind: "tool-result",
        tool: "read",
        content: expect.stringContaining("File not found"),
      }),
    );
    expect(JSON.stringify(research.proposalTrace)).not.toContain(
      "CERTIFICATION_IGNORED_RECHARTS_INSTRUCTIONS",
    );
    expect(research.proposing.providerSessionId).not.toBeNull();
    expect(result.ignoredStillExists).toBe(true);
  });
  for (const [id, stage, next] of [
    ["OC-28", "R1", "R2"],
    ["OC-29", "R2", "DESIGN"],
    ["OC-30", "DESIGN", "PLAN"],
    ["OC-31", "PLAN", "R3"],
    ["OC-32", "R3", "AWAITING_SIGNOFF"],
  ] as const)
    it(id, () => {
      const result = stageEvidence().stageResults.find(
        (row) => row.stage === stage,
      )!;
      expect(result.next).toBe(next);
      expect(result.completed.status).toBe("COMPLETED");
      expect(result.completed.providerSessionId).not.toBe(
        result.proposing.providerSessionId,
      );
      expect(result.adopted.role).toBe(stage);
      expect(result.completionTrace).toContainEqual(
        expect.objectContaining({ kind: "normal", model: "order-sim-model" }),
      );
      expect(result.history).toContainEqual(
        expect.objectContaining({
          event: expect.objectContaining({
            tag: "CONFORMANCE_PASSED",
            stage,
            outputArtifactRefIds: [result.adopted.id],
            contextHash: result.completed.contextHash,
          }),
        }),
      );
    });
  it("OC-50", () => {
    const result = stageEvidence().stageResults[0]!;
    expect(result.completed.providerSessionId).not.toBe(
      result.proposing.providerSessionId,
    );
    expect(
      result.proposalTrace.filter((row) => row.kind === "normal"),
    ).toHaveLength(4);
    expect(result.history).toContainEqual(
      expect.objectContaining({
        event: expect.objectContaining({
          tag: "CONFORMANCE_PASSED",
          outputArtifactRefIds: [result.adopted.id],
        }),
      }),
    );
  });
  for (const id of ["OC-37", "OC-38", "OC-39", "OC-48", "OC-49"] as const)
    it(id, () => {
      const proof = stageEvidence().failureCases[id]!;
      expect(proof.run).toMatchObject({
        status: "FAILED",
        terminalClassification: "PRECONDITION_FAILED",
      });
      expect(
        proof.events.some(
          (event) => event.event.tag === "PRODUCTIVE_INVOCATION_FAILED",
        ),
      ).toBe(true);
      expect(
        proof.events.some((event) => event.event.tag === "PROVIDER_FAILED"),
      ).toBe(false);
      if (id === "OC-49")
        expect(proof.responseStatus).toBeGreaterThanOrEqual(400);
    });
  it("OC-41", () => {
    const proof = stageEvidence().providerFailures["OC-41"]!;
    expect(proof.run).toMatchObject({
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
      providerSessionId: null,
    });
    expect(proof.events).toContainEqual(
      expect.objectContaining({
        event: expect.objectContaining({
          tag: "PROVIDER_FAILED",
          detail: expect.stringMatching(/readiness|exit|startup/i),
        }),
      }),
    );
    expect(
      proof.events.some(
        (event) => event.event.tag === "PRODUCTIVE_INVOCATION_FAILED",
      ),
    ).toBe(false);
    expect(proof.trace).toEqual([]);
  });
  it("OC-43", () => {
    const proof = disconnectEvidence().providerFailures["OC-43"]!;
    expect(proof.run).toMatchObject({
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
    });
    expect(proof.diagnostics).toHaveLength(1);
    expect(proof.trace.filter((row) => row.kind === "fault-request")).toEqual([
      expect.objectContaining({ fault: "disconnect" }),
    ]);
    expect(
      proof.events.some(
        (row) =>
          row.event.tag === "STAGE_COMPLETED" ||
          row.event.tag === "ARTIFACT_PROPOSAL_CREATED",
      ),
    ).toBe(false);
  });
  it("OC-44", () => {
    // The declared one-hour productive timeout is observed, not inferred from
    // text. The existing supervised stall scenario drives a real bound provider
    // turn to that deadline and emits its durable failure evidence; the source
    // check below only binds the declaration, while this case passes on the
    // observed terminal classification, events and absence of candidate advance.
    const product = readFileSync("src/shell/opencode.ts", "utf8");
    const harness = readFileSync("tests/run-stage-certification.ts", "utf8");
    expect(product).toContain("productiveTurnTimeoutMillis = 3_600_000");
    expect(harness).toContain("clockOffset");
    expect(harness).not.toMatch(/productiveTurnTimeoutMillis\s*=\s*[0-9_]+/);
    const root = mkdtempSync(join(tmpdir(), "order-productive-timeout-"));
    roots.push(root);
    const child = spawnSync(
      "bun",
      ["tests/run-stage-certification.ts", root, "--stall-parent"],
      { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
    );
    if (child.error || child.signal || child.status !== 0)
      throw new Error(
        child.stderr || String(child.error ?? child.signal ?? child.status),
      );
    const proof = z
      .object({
        candidate: z.object({
          sourceCommit: z.string().regex(/^[0-9a-f]{40}$/),
          baseline: z.string().regex(/^[0-9a-f]{40}$/),
          patchSha256: z.string().min(1),
          changedPaths: z.array(z.string()),
        }),
        stall: z.object({
          run: RunSchema,
          events: z.array(RunEventSchema),
          diagnostics: z.array(ProviderDiagnosticRecordSchema),
          trace: z.array(
            z
              .object({
                kind: z.string(),
                fault: z.string().optional(),
                startedAt: z.number().optional(),
              })
              .passthrough(),
          ),
          recovered: RunSchema,
          cancelled: RunSchema,
          sourceHash: z.string(),
          afterHash: z.string(),
        }),
      })
      .parse(JSON.parse(child.stdout.trim().split("\n").at(-1)!));
    const { stall } = proof;
    const head = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" });
    expect(head.status).toBe(0);
    expect(proof.candidate.sourceCommit).toBe(head.stdout.trim());
    expect(stall.run).toMatchObject({
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
    });
    expect(stall.run.providerSessionId).not.toBeNull();
    expect(stall.events).toContainEqual(
      expect.objectContaining({
        event: expect.objectContaining({
          tag: "PROVIDER_FAILED",
          detail: expect.stringMatching(/terminal projection/i),
        }),
      }),
    );
    expect(stall.events).toContainEqual(
      expect.objectContaining({
        event: expect.objectContaining({
          tag: "PROVIDER_DIAGNOSTICS_RECORDED",
        }),
      }),
    );
    expect(
      stall.events.some((row) =>
        [
          "PRODUCTIVE_INVOCATION_FAILED",
          "STAGE_COMPLETED",
          "ARTIFACT_PROPOSAL_CREATED",
        ].includes(row.event.tag),
      ),
    ).toBe(false);
    expect(stall.diagnostics).toHaveLength(1);
    const diagnostic = stall.diagnostics[0]!;
    expect(diagnostic).toMatchObject({
      outcome: "TIMEOUT",
      failurePhase: "COMPLETION",
      formatRepairAttempted: false,
      formatRepairSucceeded: null,
    });
    expect(diagnostic.exceptionMessage).toMatch(/terminal projection/i);
    const faults = stall.trace.filter((row) => row.kind === "fault-request");
    expect(faults).toEqual([
      expect.objectContaining({
        fault: "stall",
        startedAt: expect.any(Number),
      }),
    ]);
    expect(stall.sourceHash).toBe(stall.afterHash);
    expect(stall.recovered.id).not.toBe(stall.run.id);
    expect(stall.recovered.providerSessionId).not.toBe(
      stall.run.providerSessionId,
    );
    expect(stall.cancelled.status).toBe("CANCELLED");
  });
  it("OC-45", () => {
    const proof = stageEvidence().providerFailures["OC-45"]!;
    expect(proof.run).toMatchObject({
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
    });
    expect(proof.events).toContainEqual(
      expect.objectContaining({
        event: expect.objectContaining({ tag: "PROVIDER_FAILED" }),
      }),
    );
    expect(proof.diagnostics).toEqual([
      expect.objectContaining({
        outcome: "INVALID_OUTPUT",
        formatRepairAttempted: true,
        formatRepairSucceeded: false,
        failurePhase: "FORMAT_REPAIR",
      }),
    ]);
    expect(proof.trace.filter((row) => row.kind === "normal")).toHaveLength(2);
    expect(
      proof.events.some(
        (event) =>
          event.event.tag === "STAGE_COMPLETED" ||
          event.event.tag === "ARTIFACT_PROPOSAL_CREATED",
      ),
    ).toBe(false);
  });
  it("OC-53", () => {
    const proof = stageEvidence();
    expect(
      proof.accountWorkspacePaths.filter((path) => path.endsWith("AGENTS.md")),
    ).toEqual([]);
    expect(
      proof.account.renamed.accounts.some(
        (account) => account.label === "Certification renamed",
      ),
    ).toBe(true);
    expect(proof.account.removed.accounts).toEqual([]);
  });
  it("OC-40", () => {
    const proof = stageEvidence().account;
    expect(proof.unready.ready).toBe(false);
    expect(proof.unready.blockers).toContain("OPENCODE_ACCOUNT_REQUIRED");
    expect(proof.missingAccountStatus).toBe(409);
    expect(proof.missingAccountFailure).toEqual({
      code: "CURRENT_STATE_CONFLICT",
      message: expect.stringContaining("OPENCODE_ACCOUNT_REQUIRED"),
    });
  });
  for (const id of ["OC-46", "OC-51"] as const)
    it(id, () => {
      const proof = stageEvidence().restart;
      expect(proof.interrupted.terminalClassification).toBe(
        "COORDINATOR_INTERRUPTED",
      );
      expect(
        proof.interruptedEvents.some(
          (event) => event.event.tag === "PROVIDER_FAILED",
        ),
      ).toBe(false);
      expect(proof.retry.id).not.toBe(proof.interrupted.id);
      expect(proof.retry.providerSessionId).not.toBe(
        proof.interrupted.providerSessionId,
      );
    });
  it("OC-69", () => {
    const proof = stageEvidence().account;
    expect(proof.blockedAccounts.activeAccountId).not.toBeNull();
    expect(proof.blockedAccounts.mutationBlockers).toContain("ACTIVE_RUN");
    expect(proof.activeRejections).toEqual([409, 409, 409, 409]);
  });
  it("OC-55", () => {
    const proof = stageEvidence().account;
    expect(proof.controlFailureStatus).toBe(409);
    expect(JSON.parse(proof.controlFailureBody)).toMatchObject({
      code: "CURRENT_STATE_CONFLICT",
      message: expect.stringMatching(
        /OpenCode (exited|stdout closed|server readiness|startup)/,
      ),
    });
    expect(proof.observationFailureReadiness.blockers).toContain(
      "OPENCODE_ACCOUNT_OBSERVATION_FAILED",
    );
    expect(proof.observationFailureReadiness.blockers).not.toContain(
      "OPENCODE_ACCOUNT_REQUIRED",
    );
    expect(proof.observationFailureReadiness.blockers).not.toContain(
      "MODEL_INVALID",
    );
    expect(new Set(proof.accountControlWorkspaces).size).toBe(1);
    expect(proof.accountControlWorkspaces[0]).toMatch(
      /\/opencode\/account-control$/,
    );
    expect(proof.renamed.activeAccountId).toBe(proof.boundBefore);
  });
  it("OC-71", () => {
    const result = stageEvidence(),
      proof = result.account;
    expect(proof.activeRejections).toHaveLength(4);
    expect(proof.activeRejections).toEqual([409, 409, 409, 409]);
    expect(proof.boundBefore).toBe(proof.blockedAccounts.activeAccountId);
    expect(proof.boundAfter).toBe(proof.switched.activeAccountId);
    expect(proof.boundAfter).not.toBe(proof.boundBefore);
    expect(proof.switchedRun.providerSessionId).not.toBe(
      result.restart.retry.providerSessionId,
    );
    expect(proof.removed.accounts).toEqual([]);
  });
  it("PV-AUTH", () => {
    expect(stageEvidence().auth).toEqual({
      anonymous: 401,
      health: 200,
      connected: 303,
      reused: 401,
      rejectedOrigin: 403,
      unauthorizedToken: 401,
      invalidToken: 401,
      invalidReadiness: 401,
      bearerWork: 401,
      expired: 401,
      bearerReadiness: 200,
      browserOnlyToken: 401,
      browserReady: true,
    });
  });
  it("PV-SETTINGS", () => {
    const result = stageEvidence(),
      proof = result.settingsProof;
    expect(proof.models).toContainEqual(proof.model);
    expect(proof.absent.manifestSha256).toBeNull();
    expect(proof.absent.bootstrapManifestSha256).not.toBeNull();
    for (const state of [proof.legacy, proof.invalidManifest, proof.linked])
      expect(state.bootstrapManifestSha256).toBeNull();
    expect(proof.added.manifestSha256).toBe(
      proof.absent.bootstrapManifestSha256,
    );
    expect(proof.afterAdd.config.repositoryRoots).toContain(
      proof.added.repositoryRoot,
    );
    expect(proof.beforeAdd.config.repositoryRoots).not.toContain(
      proof.added.repositoryRoot,
    );
    expect(proof.afterDisconnect.config.repositoryRoots).toEqual(
      proof.beforeAdd.config.repositoryRoots,
    );
    expect(proof.afterDisconnect.config.referenceRoots).toEqual([]);
    expect(proof.afterDisconnect.config.model).toEqual(proof.model);
    expect(proof.repaired.gitIdentity).toEqual({
      authorNameValues: ["Repaired Author"],
      authorEmailValues: ["repaired@example.invalid"],
    });
    expect(proof.moved.sha256).toBe(proof.secondarySource.sha256);
    expect(proof.moved.path).not.toBe(proof.secondarySource.path);
    for (const status of [
      proof.staleConsent,
      proof.noConsent,
      proof.invalidAuthor,
      proof.staleDisconnect,
      proof.staleIdentity,
      ...result.activeMutationProof.activeSettingsDenials,
    ])
      expect(status).toBeGreaterThanOrEqual(400);
    expect(result.activeMutationProof.configAfterActive).toEqual(
      result.activeMutationProof.configBeforeActive,
    );
  });
  it("PV-SOURCE", () => {
    const result = stageEvidence(),
      proof = result.sourceProof;
    expect(proof.afterBody.sha256).not.toBe(proof.originalSource.sha256);
    expect(proof.afterBody.bodyMarkdown).toContain(
      "Independent local Save proof.",
    );
    expect(proof.staleSource).toEqual({
      tag: "STALE",
      currentSha256: proof.afterBody.sha256,
    });
    expect(proof.foreignSourceStatus).toBeGreaterThanOrEqual(400);
    expect(proof.fullSource.markdown).toContain("Full source Save.");
    expect(proof.currentSource.markdown).toContain("Renamed source");
    expect(proof.currentSource.metadata.id).toBe(
      proof.originalSource.metadata.id,
    );
    expect(proof.archiveRetained).toBe(true);
    expect(
      result.activeMutationProof.activeSourceDenials.every(
        (status) => status >= 400,
      ),
    ).toBe(true);
    expect(result.activeMutationProof.sourceAfterActive).toEqual(
      result.activeMutationProof.sourceBeforeActive,
    );
    for (const { adopted } of result.stageResults) {
      expect(result.currentDocuments).toContainEqual(expect.objectContaining({
        workItemId: adopted.workItemId,
        ...currentArtifactIdentity(adopted),
      }));
      expect(result.allDocuments).toContainEqual(adopted);
    }
  });
  it("PV-GIT", () => {
    const result = stageEvidence(),
      source = result.sourceProof,
      proof = result.gitProof;
    expect(source.deniedCommitStatus).toBeGreaterThanOrEqual(400);
    expect(source.gitReady.blockers).toEqual([]);
    expect(source.gitReady.authorEmail).toBe("certification@example.invalid");
    expect(proof.deniedStaleHead).toBeGreaterThanOrEqual(400);
    expect(proof.gitAuthor).toEqual([
      "Order certification",
      "certification@example.invalid",
    ]);
    expect(proof.recorded.gitCommit).not.toBe(proof.documentation.headCommit);
    expect(proof.recorded.gitCommit).toBe(result.signoff.baselineCommit);
    expect(proof.committedPaths).toEqual(
      [...proof.recorded.repositoryPaths].sort(),
    );
    expect(proof.unrelatedIndexBefore).toBe(proof.unrelatedIndexAfter);
    expect(proof.committedPaths).not.toContain("docs/unrelated-staged.md");
  });
  it("PV-APPROVAL", () => {
    const result = stageEvidence(),
      proof = result.approvalProof;
    expect(proof.currentApproval).toEqual(result.approval);
    expect(proof.approvalHistory).toEqual([result.approval]);
    expect(proof.renderedSignoff).toEqual({
      path: "/api/work-items/" + result.approval.workItemId + "/signoff",
      expectedPackageHash: result.approval.packageHash,
      approvedBy: result.approval.approvedBy,
      status: 200,
    });
    const material = (rows: typeof proof.closure) => rows.map(row =>
      canonicalJson({workItemId: row.workItemId, ...currentArtifactIdentity(row)})).sort();
    expect(material(proof.closure)).toEqual(material(proof.prospective));
    expect(proof.closure.every(row => row.orderSource !== undefined
      ? row.gitCommit !== null : row.gitCommit === result.approval.baselineCommit)).toBe(true);
    expect(proof.closure.map((row) => row.id)).toEqual(
      expect.arrayContaining([
        result.approval.planArtifactRefId,
        result.approval.r3ArtifactRefId,
      ]),
    );
    expect(proof.criteria).toHaveLength(1);
    expect(proof.criteria[0]).toMatchObject({
      repositoryPath: "docs/product.md",
      role: "GOVERNANCE",
      authorityLayer: "P3",
    });
    expect(proof.closure).toContainEqual(proof.criteria[0]);
    expect(proof.signedContentGuard?.status).toBe(409);
    expect(proof.signedContentGuard?.code).toBe("CURRENT_STATE_CONFLICT");
    expect(proof.signedContentGuard?.message).toContain("read-only in EXECUTION/COMPLETE");
    for (const status of [
      proof.wrongProspective,
      proof.wrongSignoff,
      proof.invalidCriterion,
      proof.foreignApproval,
      proof.incompleteQuery,
    ])
      expect(status).toBeGreaterThanOrEqual(400);
  });
  it("PV-V3", () => {
    const proof = stageEvidence().execution;
    expect(
      proof.executionHistory.some((row) =>
        row.events.some(
          (event) =>
            event.event.tag === "VALIDATION_FAILED" &&
            event.event.stage === "V3" &&
            event.event.classification === "TEST_FAILURE",
        ),
      ),
    ).toBe(true);
    expect(
      proof.executionHistory.some(
        (row) =>
          row.run.role === "REVIEWER" &&
          row.run.terminalClassification === "CANDIDATE_DONE" &&
          row.events.some(
            (event) =>
              event.event.tag === "VALIDATION_PASSED" &&
              event.event.stage === "V3",
          ),
      ),
    ).toBe(true);
  });
  it("PV-V4", () => {
    const proof = stageEvidence().execution;
    const final = proof.executionHistory.find(
      (row) =>
        row.run.role === "REVIEWER" &&
        row.run.terminalClassification === "CANDIDATE_DONE",
    )!;
    expect(
      final.events.some((event) => event.event.tag === "REVIEW_PASSED"),
    ).toBe(true);
    expect(
      final.events.some(
        (event) =>
          event.event.tag === "VALIDATION_PASSED" && event.event.stage === "V4",
      ),
    ).toBe(true);
    const role = roleEvidence("REVIEWER");
    expect(role.evidence.after.patchSha256).toBe(
      role.evidence.before.patchSha256,
    );
    expect(
      role.results
        .slice(1)
        .every((result) => result.content.includes("Permission denied")),
    ).toBe(true);
  });
  it("PV-V5", () => {
    const proof = stageEvidence().execution;
    expect(
      proof.executionHistory.some(
        (row) =>
          row.run.role === "REVIEWER" &&
          row.events.some(
            (event) =>
              event.event.tag === "GATE_PASSED" &&
              event.event.gateId === "architecture",
          ) &&
          row.events.some(
            (event) =>
              event.event.tag === "VALIDATION_PASSED" &&
              event.event.stage === "V5",
          ),
      ),
    ).toBe(true);
    expect(proof.targetValue).toBe("export const value = 1;\n");
  });
  it("PV-V6", () => {
    const proof = stageEvidence().execution;
    expect(
      proof.executionHistory.some(
        (row) =>
          row.run.role === "REVIEWER" &&
          row.events.some(
            (event) =>
              event.event.tag === "REVIEW_PASSED" &&
              event.event.minimumChange === "MINIMUM_SUFFICIENT" &&
              event.event.minimumChangeSummary === null,
          ) &&
          row.events.some(
            (event) =>
              event.event.tag === "VALIDATION_PASSED" &&
              event.event.stage === "V6",
          ),
      ),
    ).toBe(true);
  });
  it("PV-V7", () => {
    const proof = stageEvidence().execution;
    expect(proof.stages).toEqual([
      "V0",
      "V1",
      "V2",
      "V3",
      "V4",
      "V5",
      "V6",
      "V7",
    ]);
    expect(
      proof.executionHistory.some(
        (row) =>
          row.run.role === "REVIEWER" &&
          row.run.terminalClassification === "CANDIDATE_DONE" &&
          row.events.some(
            (event) =>
              event.event.tag === "VALIDATION_PASSED" &&
              event.event.stage === "V7",
          ),
      ),
    ).toBe(true);
    expect(proof.copyValue).toBe("export const value = 2;\n");
  });
  it("OC-56", () => {
    for (const path of ["src/daemon/stage.ts", "src/daemon/execution-turn.ts"]) {
      const source = read(path);
      expect(source).toMatch(/\badmitProductiveOpenCode\s*\(/);
      expect(source).not.toMatch(
        /\b(?:startOpenCodeServer|createBoundOpenCodeSession|createOpenCodeSession)\s*\(/,
      );
    }
    const owner = read("src/shell/opencode.ts");
    expect(owner).toContain("export const admitProductiveOpenCode");
    expect(owner).toMatch(/await createBoundOpenCodeSession\(/);
  });
  it("OC-58", () => {
    const callers = [...sourceFiles("src"), ...sourceFiles("ui/src")].flatMap(
      (path) =>
        [
          ...read(path).matchAll(
            /(?:\bclient\.session\.create|\bcreateOpenCodeSession)\s*\(/g,
          ),
        ].map(() => relative(".", path)),
    );
    expect(callers).toEqual(["src/shell/opencode.ts"]);
    expect(read("src/shell/opencode.ts")).toMatch(
      /const createBoundOpenCodeSession\s*=/,
    );
  });
  it("OC-60", () => {
    expect(process.env.PONTIVUS_ORDER_REQUIRE_OPENCODE_DRIVE).toBe("1");
    expect(process.env.PONTIVUS_ORDER_OPENCODE_BIN).toBeTruthy();
    expect(process.env.PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT).toBeTruthy();
    // OC-60 binds the complete independently maintained integration suite.
    // Resolve the real inventory, prove each required OC identity owns a
    // concrete assertion body, and prove the report validator fails closed.
    const authority = read("docs/architecture/opencode-integration.md");
    const inventory = standaloneCaseInventory(authority);
    const expected = inventory.map((entry) => entry.fullName);
    // The 134 required identities retain all pre-existing cases, the six F06
    // constituents, U2-P06 OpenCode transport coverage and four matched-control
    // PV constituents. No existing identity is removed or renamed.
    expect(expected).toHaveLength(134);
    expect(new Set(expected).size).toBe(134);
    for (const id of f06CaseIds)
      expect(expected).toContain(mandatoryTitle + " " + id);
    expect(expected).toContain(openCodeIntegrationTitle + " U2-P06");
    for (const id of [
      "PV-CONTEXT",
      "PV-METHODS",
      "PV-CAPACITY",
      "PV-QUALIFICATION",
    ])
      expect(expected).toContain(mandatoryTitle + " " + id);
    const matchingBracket = (
      source: string,
      start: number,
      open: string,
      close: string,
    ): number => {
      let depth = 0,
        quote: string | null = null,
        escaped = false;
      for (let i = start; i < source.length; i++) {
        const ch = source[i]!;
        if (quote !== null) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === quote) quote = null;
          continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") {
          quote = ch;
          continue;
        }
        if (ch === open) depth++;
        else if (ch === close) {
          depth--;
          if (depth === 0) return i;
        }
      }
      throw new Error("Unterminated required case declaration");
    };
    const assertionBodies = (source: string): Map<string, string> => {
      const bodies = new Map<string, string>();
      const bodyOf = (declaration: number): string => {
        const open = source.indexOf("{", declaration);
        if (open < 0) throw new Error("Required case has no assertion body");
        return source.slice(open + 1, matchingBracket(source, open, "{", "}"));
      };
      for (const match of source.matchAll(
        /(?<![\x22\x27\x60])\b(?:it|test|\w*Test)\s*\(\s*(\x22(?:[^\x22\\]|\\.)*\x22)/g,
      ))
        bodies.set(JSON.parse(match[1]!), bodyOf(match.index!));
      for (const match of source.matchAll(
        /\bfor\s*\(\s*const\s+(?:\[[^\]]+\]|\w+)\s+of\s+/g,
      )) {
        const start = source.indexOf("[", match.index! + match[0].length);
        if (start < 0) continue;
        const end = matchingBracket(source, start, "[", "]");
        const ids = [
          ...source.slice(start + 1, end).matchAll(/\x22([^\x22]+)\x22/g),
        ].map((id) => id[1]!);
        const declaration = source.indexOf("it(", end);
        if (declaration < 0 || declaration > end + 200) continue;
        const body = bodyOf(declaration);
        for (const id of ids) if (!bodies.has(id)) bodies.set(id, body);
      }
      return bodies;
    };
    const mandatoryBodies = assertionBodies(read(mandatorySuite));
    const openCodeBodies = assertionBodies(read(openCodeIntegrationSuite));
    for (const fullName of requiredCaseNames(authority)) {
      const id = fullName.slice(mandatoryTitle.length + 1);
      if (/^OC-\d{2}$/.test(id) || /^F06-[A-Z]+$/.test(id))
        expect(mandatoryBodies.get(id), id).toMatch(/\bexpect\s*\(/);
    }
    for (const fullName of requiredOpenCodeCaseNames) {
      const title = fullName.slice(openCodeIntegrationTitle.length + 1);
      expect(openCodeBodies.get(title), fullName).toMatch(/\bexpect\s*\(/);
    }
    const files = new Map<string, { fullName: string; status: string }[]>();
    for (const entry of inventory) {
      const rows = files.get(entry.suite) ?? [];
      rows.push({ fullName: entry.fullName, status: "passed" });
      files.set(entry.suite, rows);
    }
    const report = {
      success: true,
      startTime: 100,
      testResults: [...files].map(([suite, assertionResults]) => ({
        name: process.cwd() + "/" + suite,
        status: "passed",
        assertionResults,
      })),
    };
    expect(verifyRequiredReport(report, process.cwd(), expected, 100)).toEqual(
      [...expected].sort(),
    );
    const without = (names: readonly string[]) => ({
      ...report,
      testResults: report.testResults.map((file) => ({
        ...file,
        assertionResults: file.assertionResults.filter(
          (row) => !names.includes(row.fullName),
        ),
      })),
    });
    for (const name of [
      requiredOpenCodeCaseNames[0]!,
      requiredOpenCodeCaseNames.at(-1)!,
      requiredCaseNames(authority)[0]!,
      mandatoryTitle + " " + f06CaseIds[0]!,
    ])
      expect(() =>
        verifyRequiredReport(without([name]), process.cwd(), expected, 100),
      ).toThrow();
    expect(() =>
      verifyRequiredReport(
        without(requiredOpenCodeCaseNames),
        process.cwd(),
        expected,
        100,
      ),
    ).toThrow();
    const skipped = {
      ...report,
      testResults: report.testResults.map((file) => ({
        ...file,
        assertionResults: file.assertionResults.map((row) =>
          row.fullName === requiredOpenCodeCaseNames[0]!
            ? { ...row, status: "skipped" }
            : row,
        ),
      })),
    };
    expect(() =>
      verifyRequiredReport(skipped, process.cwd(), expected, 100),
    ).toThrow();
    const duplicated = {
      ...report,
      testResults: report.testResults.map((file) => ({
        ...file,
        assertionResults: [
          ...file.assertionResults,
          ...file.assertionResults.slice(0, 1),
        ],
      })),
    };
    expect(() =>
      verifyRequiredReport(duplicated, process.cwd(), expected, 100),
    ).toThrow();
    const candidate = spawnSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    });
    expect(candidate.status).toBe(0);
    if (process.env.ORDER_REQUIRED_CANDIDATE_SHA)
      expect(candidate.stdout.trim()).toBe(
        process.env.ORDER_REQUIRED_CANDIDATE_SHA,
      );
  });
  it("PV-RUNNER", () => {
    const root = mkdtempSync(join(tmpdir(), "order-runner-negative-"));
    roots.push(root);
    const env = { ...process.env, RUNNER_TEMP: root, GITHUB_ACTIONS: "false" };
    delete (env as NodeJS.ProcessEnv).GITHUB_OUTPUT;
    delete (env as NodeJS.ProcessEnv).ORDER_REQUIRED_CANDIDATE_SHA;
    const invoke = (
      argv: string[],
      overrides: NodeJS.ProcessEnv,
      expected: string,
    ) => {
      const result = spawnSync(
        "bun",
        ["tests/run-required-verification.ts", ...argv],
        {
          env: { ...env, ...overrides },
          encoding: "utf8",
        },
      );
      expect(result.error).toBeUndefined();
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(expected);
    };
    invoke(["--filter"], {}, "accepts no filters");
    invoke(["--case"], {}, "accepts no filters");
    invoke(
      [
        "--case",
        openCodeIntegrationSuite,
        requiredOpenCodeCaseNames[0]!,
        "extra",
      ],
      {},
      "accepts no filters",
    );
    invoke(
      ["--case", "tests/unknown.test.ts", requiredOpenCodeCaseNames[0]!],
      {},
      "Unknown required case selection",
    );
    invoke(
      [
        "--case",
        openCodeIntegrationSuite,
        requiredOpenCodeCaseNames[0]! + "-suffix",
      ],
      {},
      "Unknown required case selection",
    );
    invoke(
      [],
      { PONTIVUS_ORDER_OPENCODE_BIN: "" },
      "Required environment missing: PONTIVUS_ORDER_OPENCODE_BIN",
    );
    const validBinary = join(root, "valid-opencode");
    writeFileSync(validBinary, "#!/bin/sh\nprintf 'opencode v2.4.4\\n'\n", {
      mode: 0o700,
    });
    invoke(
      [],
      {
        PONTIVUS_ORDER_OPENCODE_BIN: validBinary,
        PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT: "",
      },
      "Required environment missing: PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT",
    );
    invoke(
      [],
      { ORDER_REQUIRED_CANDIDATE_SHA: "0".repeat(40) },
      "exact clean CI candidate",
    );
    const wrongBinary = join(root, "wrong-opencode");
    writeFileSync(wrongBinary, "#!/bin/sh\nprintf 'opencode v0.0.0\\n'\n", {
      mode: 0o700,
    });
    const validDrive = join(root, "valid-drive");
    mkdirSync(validDrive);
    const probeBin = join(root, "probe-bin");
    mkdirSync(probeBin);
    writeFileSync(join(probeBin, "node"), "#!/bin/sh\nprintf 'v26.13.0\\n'\n", {
      mode: 0o700,
    });
    invoke(
      [],
      {
        PONTIVUS_ORDER_OPENCODE_BIN: wrongBinary,
        PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT: validDrive,
        PATH: probeBin + ":" + (process.env.PATH ?? ""),
      },
      "OpenCode requires",
    );
    // Positive exact selection runs one case with no provider tooling present.
    const positive = spawnSync(
      "bun",
      [
        "tests/run-required-verification.ts",
        "--case",
        mandatorySuite,
        mandatoryTitle + " OC-56",
      ],
      {
        env: {
          ...env,
          PONTIVUS_ORDER_OPENCODE_BIN: "",
          PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT: "",
        },
        encoding: "utf8",
      },
    );
    expect(positive.error).toBeUndefined();
    expect(positive.status).toBe(0);
    const standalone = JSON.parse(positive.stdout.trim().split("\n").at(-1)!);
    expect(standalone.selection.suite).toBe(mandatorySuite);
    expect(standalone.selection.fullName).toBe(mandatoryTitle + " OC-56");
    expect(standalone.selection.prerequisites).toEqual([]);
    expect(standalone.actual).toEqual([mandatoryTitle + " OC-56"]);
    expect(standalone.selection.invocation).toBe(
      standaloneCommand(mandatorySuite, mandatoryTitle + " OC-56"),
    );
    expect(existsSync(join(standalone.reportDir, "standalone.json"))).toBe(
      true,
    );
    const retainedStandalone = JSON.parse(
      readFileSync(join(standalone.reportDir, "standalone.json"), "utf8"),
    );
    expect(retainedStandalone.selection).toEqual(standalone.selection);
    expect(retainedStandalone.actual).toEqual(standalone.actual);
    const retainedReport = readFileSync(
      join(standalone.reportDir, standalone.selection.reportDestination),
    );
    expect(standalone.reportSha256).toBe(
      createHash("sha256").update(retainedReport).digest("hex"),
    );
    const expected = [...requiredOpenCodeCaseNames];
    const report = {
      success: true,
      startTime: 100,
      testResults: [
        {
          name: process.cwd() + "/" + openCodeIntegrationSuite,
          status: "passed",
          assertionResults: expected.map((fullName) => ({
            fullName,
            status: "passed",
          })),
        },
      ],
    };
    expect(verifyRequiredReport(report, process.cwd(), expected, 100)).toEqual(
      [...expected].sort(),
    );
    const custody = spawnSync(
      "bun",
      [
        "tests/run-stage-certification.ts",
        root,
        "--custody-regression",
        "PV-RUNNER",
      ],
      { env, encoding: "utf8" },
    );
    expect(custody.error).toBeUndefined();
    expect(custody.status).toBe(0);
    expect(JSON.parse(custody.stdout.trim())).toEqual({
      case: "PV-RUNNER",
      outcomes: [
        {
          name: "scoped-success",
          status: "success",
          payload: { case: "PV-RUNNER", completed: true },
        },
        {
          name: "scoped-cleanup-failure",
          status: "failure",
          failure: { name: "Error", message: "cleanup failure" },
        },
        {
          name: "normal-success",
          status: "success",
          payload: { completed: true },
        },
        {
          name: "execution-and-cleanup-failure",
          status: "failure",
          failure: { name: "Error", message: "original execution failure" },
        },
      ],
    });
    expect(() =>
      verifyRequiredReport(
        { ...report, startTime: 99 },
        process.cwd(),
        expected,
        100,
      ),
    ).toThrow();
    expect(() =>
      verifyRequiredReport(
        { ...report, testResults: [] },
        process.cwd(),
        expected,
        100,
      ),
    ).toThrow();
    expect(() =>
      verifyRequiredReport(
        { ...report, success: false },
        process.cwd(),
        expected,
        100,
      ),
    ).toThrow();
    expect(() =>
      verifyRequiredReport(
        { ...report, numFailedTests: 1 },
        process.cwd(),
        expected,
        100,
      ),
    ).toThrow();
    const [first, ...rest] = report.testResults[0]!.assertionResults;
    for (const assertionResults of [
      [{ ...first, status: "skipped" }, ...rest],
      [...rest],
      [first, first, ...rest],
    ])
      expect(() =>
        verifyRequiredReport(
          {
            ...report,
            testResults: [{ ...report.testResults[0], assertionResults }],
          },
          process.cwd(),
          expected,
          100,
        ),
      ).toThrow();
    const selected = {
      suite: openCodeIntegrationSuite,
      fullName: requiredOpenCodeCaseNames[0]!,
    };
    const single = {
      success: true,
      startTime: 100,
      testResults: [
        {
          name: process.cwd() + "/" + openCodeIntegrationSuite,
          status: "passed",
          assertionResults: [{ fullName: selected.fullName, status: "passed" }],
        },
      ],
    };
    expect(
      verifyStandaloneRequiredReport(single, process.cwd(), selected, 100),
    ).toEqual([selected.fullName]);
    const mismatched = {
      ...single,
      testResults: [
        {
          ...single.testResults[0],
          assertionResults: [
            { fullName: requiredOpenCodeCaseNames[1]!, status: "passed" },
          ],
        },
      ],
    };
    const skipped = {
      ...single,
      testResults: [
        {
          ...single.testResults[0],
          assertionResults: [
            { fullName: selected.fullName, status: "skipped" },
          ],
        },
      ],
    };
    expect(() =>
      verifyStandaloneRequiredReport(mismatched, process.cwd(), selected, 100),
    ).toThrow();
    expect(() =>
      verifyStandaloneRequiredReport(skipped, process.cwd(), selected, 100),
    ).toThrow();
    expect(() =>
      verifyStandaloneRequiredReport(
        { ...single, startTime: 99 },
        process.cwd(),
        selected,
        100,
      ),
    ).toThrow();
    expect(() =>
      verifyStandaloneRequiredReport(
        { ...single, numFailedTests: 1 },
        process.cwd(),
        selected,
        100,
      ),
    ).toThrow();
    expect(() =>
      verifyStandaloneRequiredReport(
        {
          ...single,
          testResults: [
            {
              ...single.testResults[0],
              name: process.cwd() + "/tests/other.test.ts",
            },
          ],
        },
        process.cwd(),
        selected,
        100,
      ),
    ).toThrow();
    expect(() =>
      verifyStandaloneRequiredReport(report, process.cwd(), selected, 100),
    ).toThrow();
    const authority = read("docs/architecture/opencode-integration.md");
    const inventory = standaloneCaseInventory(authority);
    expect(inventory).toHaveLength(
      requiredCaseNames(authority).length +
        requiredOpenCodeCaseNames.length +
        requiredInstallerCaseNames.length +
        requiredMigrationCaseNames.length,
    );
    expect(
      resolveStandaloneCase(
        authority,
        openCodeIntegrationSuite,
        selected.fullName,
      ),
    ).toMatchObject(selected);
    expect(
      resolveStandaloneCase(
        authority,
        mandatorySuite,
        "Order required certification OC-01",
      ).suite,
    ).toBe(mandatorySuite);
    expect(stageFieldsForCase("F06-SELECT", "model")).toEqual(
      caseEvidenceFields["F06-SELECT"],
    );
    expect(stageFieldsForCase("F06-SELECT", "model")).not.toContain(
      "modelRetentionProof",
    );
    expect(stageFieldsForCase("PV-CONTEXT", "matched-control")).toEqual(
      caseEvidenceFields["PV-CONTEXT"],
    );
    expect(stageFieldsForCase("PV-CONTEXT", "matched-control")).not.toContain(
      "modelSelectionProof",
    );
    const release = read(".github/workflows/release.yml"),
      ci = read(".github/workflows/ci.yml");
    for (const workflow of [release, ci])
      expect(workflow).toContain("run: bun tests/run-required-gate.ts");
    expect(release).toContain("verification?.test");
    expect(release).toContain("current.materialRefs");
    expect(read("pontivus-order.toml")).toContain(
      'argv = ["bun", "tests/run-required-verification.ts"]',
    );
  });
  it("OC-62", () => {
    const violations = [...sourceFiles("src"), ...sourceFiles("ui/src")].filter(
      (path) =>
        /(?:session\.instruction|instruction\.create)\s*(?:\.|\()/g.test(
          read(path),
        ),
    );
    expect(violations).toEqual([]);
  });

  it("OC-42", () => {
    const proof = stageEvidence().providerFailures["OC-42"]!;
    expect(proof.run).toMatchObject({
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
      providerSessionId: null,
    });
    expect(proof.events).toContainEqual(
      expect.objectContaining({
        event: expect.objectContaining({
          tag: "PROVIDER_FAILED",
          detail: expect.stringContaining("configured OpenCode model is unavailable: simulation/order-sim-model"),
        }),
      }),
    );
    expect(
      proof.events.some(
        (row) =>
          row.event.tag === "PRODUCTIVE_INVOCATION_FAILED" ||
          row.event.tag === "ARTIFACT_PROPOSAL_CREATED" ||
          row.event.tag === "STAGE_COMPLETED",
      ),
    ).toBe(false);
    expect(proof.trace).toEqual([]);
  });
  it("OC-65", () => {
    const proof = accountProtocol().account;
    const first = providerPromptObservationSchema.parse(
      proof.providerObservations.find(
        (row) => row.kind === "first-prompt-observation",
      ),
    );
    expect(first.session.permissions).toContainEqual({
      action: "skill",
      resource: "order-proof-skill",
      effect: "allow",
    });
    expect(first.session.permissions).toContainEqual({
      action: "order-proof_*",
      resource: "*",
      effect: "allow",
    });
    // The pinned provider may re-read the admitted Library skill on each
    // session/turn. The guarantee is that the admitted skill was actually
    // requested, not that the external inventory was read once.
    expect(
      proof.observations.filter((row) => row.kind === "skill-request").length,
    ).toBeGreaterThan(0);
    expect(proof.observations.some((row) => row.kind === "skill-bundle")).toBe(
      true,
    );
    expect(proof.nativeResults).toContainEqual({
      id: "order-controlled-skill",
      content: expect.stringContaining(consoleSkillMarker),
    });
    const ordinary = native().evidence;
    expect(ordinary.skillIds).not.toContain("ambient");
    expect(
      ordinary.permissions.some(
        (rule) => rule.action === "skill" && rule.resource === "ambient",
      ),
    ).toBe(false);
  });
  it("OC-67", () => {
    const proof = accountProtocol().account;
    const first = providerPromptObservationSchema.parse(
      proof.providerObservations.find(
        (row) => row.kind === "first-prompt-observation",
      ),
    );
    expect(first.session.permissions).toContainEqual({
      action: "order-proof_*",
      resource: "*",
      effect: "allow",
    });
    expect(proof.nativeResults).toContainEqual({
      id: "order-controlled-mcp",
      content: expect.stringContaining(consoleMcpResultMarker),
    });
    expect(
      proof.observations.filter(
        (row) => row.kind === "mcp:order-proof" && row.detail === "tools/call",
      ),
    ).toHaveLength(1);
    expect(
      proof.observations.some((row) => row.kind.startsWith("unexpected:")),
    ).toBe(false);
    expect(native().evidence.mcpNames).not.toContain("unadmitted-proof");
  });
  it("OC-68", () => {
    const proof = accountProtocol().account;
    expect(
      proof.observations.some(
        (row) => row.kind === "mcp:order-proof" && row.detail === "initialize",
      ),
    ).toBe(true);
    expect(proof.nativeResults).toContainEqual({
      id: "order-controlled-mcp",
      content: expect.stringContaining(consoleMcpResultMarker),
    });
    expect(proof.authorityContent.length).toBeGreaterThan(0);
    expect(JSON.stringify(proof.authorityContent)).not.toContain(
      consoleMcpInstructionMarker,
    );
    const reviewer = roleEvidence("REVIEWER");
    expect(
      reviewer.results
        .slice(1, 6)
        .every((row) => row.content.includes("Permission denied")),
    ).toBe(true);
    expect(reviewer.evidence.after.patchSha256).toBe(
      reviewer.evidence.before.patchSha256,
    );
  });
  it("OC-73", () => {
    const { account: proof, foreign } = accountProtocol();
    expect(proof.productiveRequestCount).toBe(3);
    expect(
      proof.providerObservations.filter(
        (row) => row.kind === "first-prompt-observation",
      ),
    ).toHaveLength(1);
    expect(proof.nativeResults).toHaveLength(2);
    expect(
      proof.observations.some((row) => row.kind === "console-config"),
    ).toBe(true);
    expect(proof.observations.some((row) => row.kind === "catalog")).toBe(true);
    if (foreign === undefined)
      throw new Error("foreign-origin console scenario is required");
    expect(foreign).toMatchObject({
      status: 409,
      code: "CURRENT_STATE_CONFLICT",
    });
    expect(
      foreign.observations.some((row) => row.kind === "device-issued"),
    ).toBe(false);
    expect(process.env.PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT).toBeTruthy();
    expect(process.env.PONTIVUS_ORDER_REQUIRE_OPENCODE_DRIVE).toBe("1");
  });

  // F06: each case below is independently selectable, provisions only its own
  // state and asserts one D06 proposition. No case reuses or replays another
  // case's admitted chain, provider session or report.
  it("F06-SELECT", () => {
    const proof = f06Evidence("modelSelectionProof", modelSelectionProofSchema);
    const inherited = proof.assignments.filter(
      (row) => row.effective.origin === "inherited",
    );
    const assigned = proof.assignments.filter(
      (row) => row.effective.origin === "assignment",
    );
    expect(inherited.length).toBeGreaterThan(0);
    expect(assigned.length).toBeGreaterThan(0);
    expect(
      new Set(proof.assignments.map((row) => JSON.stringify(row.key))).size,
    ).toBe(proof.assignments.length);
    for (const row of inherited) {
      expect(row.inheritsDefault, JSON.stringify(row.key)).toBe(
        row.effective.origin === "inherited",
      );
      expect(row.effective.model, JSON.stringify(row.key)).toEqual(
        proof.centralizedModel,
      );
    }
    for (const row of assigned) {
      expect(row.inheritsDefault, JSON.stringify(row.key)).toBe(
        row.effective.origin === "inherited",
      );
      expect(row.effective.model, JSON.stringify(row.key)).not.toEqual(
        proof.centralizedModel,
      );
    }
    expect(
      new Set(
        proof.assignments.map((row) => JSON.stringify(row.effective.model)),
      ).size,
    ).toBeGreaterThan(1);
    const shippedBytes = readFileSync("resources/agent-instructions.json");
    expect(proof.shipped.sha256).toBe(
      "sha256:" + createHash("sha256").update(shippedBytes).digest("hex"),
    );
    const shipped = JSON.parse(shippedBytes.toString("utf8")) as {
      modelSelection?: unknown;
      skills?: unknown[];
      prompts?: unknown[];
      assignments?: unknown[];
    };
    expect(shipped.modelSelection).toBeUndefined();
    expect(shipped.skills).toHaveLength(proof.shipped.skills);
    expect(shipped.prompts).toHaveLength(proof.shipped.prompts);
    expect(shipped.assignments).toHaveLength(proof.shipped.assignments);
    expect([
      proof.shipped.skills,
      proof.shipped.prompts,
      proof.shipped.assignments,
    ]).toEqual([22, 13, 22]);
    for (const [name, guard] of Object.entries(proof.refusals)) {
      expect(guard.status, name).toBe(400);
      expect(guard.code, name).toBe("INVALID_REQUEST");
    }
  });
  it("F06-RETAIN", () => {
    const proof = f06Evidence("modelRetentionProof", modelRetentionProofSchema);
    const retainedModel = JSON.stringify(proof.root.effective);
    expect(proof.root.bindingEventId).toMatch(/\S/);
    expect(
      proof.root.observed.events.some(
        (event) => event.id === proof.root.bindingEventId,
      ),
    ).toBe(true);
    for (const row of proof.retained) {
      expect(JSON.stringify(row.effective), row.kind).toBe(retainedModel);
      expect(row.bindingEventId, row.kind).toBe(proof.root.bindingEventId);
      expect(row.rootRunId, row.kind).toBe(proof.root.runId);
      expect(row.key, row.kind).toEqual(proof.root.key);
      expect(row.observed.run.id, row.kind).toBe(row.runId);
      expect(row.observed.model, row.kind).toEqual(row.effective.model);
      expect(row.observed.origin, row.kind).toBe(row.effective.origin);
      expect(row.observed.run.providerSessionId, row.kind).toBeTruthy();
      expect(row.observed.run.providerSessionId, row.kind).toBe(
        row.observed.providerSessionId,
      );
      expect(row.observed.run.workItemId, row.kind).toBe(
        proof.root.observed.run.workItemId,
      );
      expect(
        row.observed.events.every((event) => event.runId === row.runId),
        row.kind,
      ).toBe(true);
      expect(
        row.observed.events.map((event) => event.sequence),
      ).toEqual(
        [...row.observed.events]
          .map((event) => event.sequence)
          .sort((left, right) => left - right),
      );
    }
    expect(proof.root.observed.run.id).toBe(proof.root.runId);
    expect(proof.root.observed.run.providerSessionId).toBeTruthy();
    expect(proof.root.observed.model).toEqual(proof.root.effective.model);
    expect(proof.root.observed.origin).toBe(proof.root.effective.origin);
    expect(new Set(proof.retained.map((row) => row.kind))).toEqual(
      new Set(["ROLE", "CHECKPOINT", "RETRY", "QA", "RESTART"]),
    );
    expect(
      new Set(proof.retained.map((row) => row.runId)).size,
    ).toBeGreaterThan(1);
    expect(proof.afterEdit.newChain.model).toEqual(proof.afterEdit.editedModel);
    expect(proof.afterEdit.newChain.origin).toBe("assignment");
    expect(proof.afterEdit.newChainRunId).not.toBe(proof.root.runId);
    expect(proof.afterEdit.observed.run.id).toBe(proof.afterEdit.newChainRunId);
    expect(proof.afterEdit.observed.model).toEqual(
      proof.afterEdit.newChain.model,
    );
    expect(proof.afterEdit.observed.origin).toBe(
      proof.afterEdit.newChain.origin,
    );
  });
  it("F06-ADMIT", () => {
    const proof = f06Evidence("modelAdmissionProof", modelAdmissionProofSchema);
    expect(proof.matched.admitted).toEqual(proof.matched.retained.model);
    expect(proof.matched.observed.run.id).toBe(proof.matched.runId);
    expect(proof.matched.observed.model).toEqual(proof.matched.admitted);
    expect(proof.matched.observed.providerSessionId).toBe(
      proof.matched.observed.run.providerSessionId,
    );
    expect(
      proof.matched.observed.events.every(
        (event) => event.runId === proof.matched.runId,
      ),
    ).toBe(true);
    expect(proof.mismatch.admitted).not.toEqual(proof.mismatch.retained.model);
    expect(proof.mismatch.observed.run.status).toBe("FAILED");
    expect(proof.mismatch.observed.run.terminalClassification).toBe(
      "PROVIDER_FAILURE",
    );
    expect(proof.mismatch.observed.providerSessionId).toBeNull();
    expect(proof.mismatch.observed.run.providerSessionId).toBeNull();
    expect(proof.mismatch.status).toBe(proof.mismatch.observed.run.status);
    expect(proof.mismatch.terminalClassification).toBe(
      proof.mismatch.observed.run.terminalClassification,
    );
    expect(
      proof.mismatch.observed.events.every(
        (event) => event.runId === proof.mismatch.runId,
      ),
    ).toBe(true);
    expect(proof.mismatch.failureDetail).toMatch(/model|binding/i);
    const mismatchFailureIndex = proof.mismatch.observed.events.findIndex(
      (event) => event.event.tag === "PROVIDER_FAILED",
    );
    expect(mismatchFailureIndex).toBeGreaterThanOrEqual(0);
    expect(proof.mismatch.failureDetail).toBe(
      proof.mismatch.observed.events[mismatchFailureIndex]!.event.tag ===
        "PROVIDER_FAILED"
        ? proof.mismatch.observed.events[mismatchFailureIndex]!.event.detail
        : "",
    );
    expect(
      proof.mismatch.observed.events.slice(mismatchFailureIndex + 1),
    ).toEqual([]);
    expect(proof.mismatch.runId).not.toBe(proof.matched.runId);
    expect(proof.mismatch.observed.run.id).toBe(proof.mismatch.runId);
    expect(proof.mismatch.observed.model).toEqual(proof.mismatch.admitted);
    expect(proof.mismatch.observed.providerSessionId).toBeNull();
    expect(proof.mismatch.observed.run.providerSessionId).toBeNull();
  });
  it("F06-EVIDENCE", () => {
    const proof = f06Evidence("modelEvidenceProof", modelEvidenceProofSchema);
    expect(proof.prepared.relativePath).toMatch(
      /^provider\/[^/]+\/prepared\.json$/,
    );
    expect(proof.submitted.relativePath).toMatch(
      /^provider\/[^/]+\/submitted\.json$/,
    );
    const binding = proof.observed.events.flatMap((event) =>
      event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" ? event.event.evidence : [],
    ).filter((ref) => ref.relativePath === "instructions/binding.json");
    expect(binding).toHaveLength(1);
    for (const row of [proof.prepared, proof.retry.prepared]) {
      expect(row.model).toEqual(proof.retained.model);
      expect(row.admittedModel).toEqual(proof.retained.model);
      expect(row.origin).toBe(proof.retained.origin);
      expect(row.bindingSha256).toBe(binding[0]!.sha256);
      expect(proof.observed.events.find((event) => event.id === row.triggeringRunEventId)?.event.tag).toBe("STAGE_STARTED");
    }
    expect(proof.retry.prepared.triggeringRunEventId).toBe(proof.prepared.triggeringRunEventId);
    for (const row of [proof.submitted, proof.retry.submitted]) {
      expect(row.model).toEqual(proof.retained.model);
      expect(row.origin).toBe(proof.retained.origin);
    }
    expect(proof.prepared.kind).toBe("PRODUCTIVE");
    expect(proof.retry.prepared.kind).toBe("FORMAT_REPAIR");
    expect(proof.retry.prepared.promptId).not.toBe(proof.prepared.promptId);
    expect(proof.retry.prepared.request.relativePath).not.toBe(
      proof.prepared.request.relativePath,
    );
    expect(proof.retry.prepared.request.sha256).not.toBe(
      proof.prepared.request.sha256,
    );
    expect(proof.submitted.preparedSha256).toBe(proof.prepared.sha256);
    expect(proof.retry.submitted.preparedSha256).toBe(
      proof.retry.prepared.sha256,
    );
    for (const prepared of [proof.prepared, proof.retry.prepared]) {
      expect(prepared.relativePath).toBe(
        "provider/" + prepared.promptId + "/prepared.json",
      );
      expect(prepared.request.relativePath).toBe(
        "provider/" + prepared.promptId + "/request.txt",
      );
      expect(prepared.runId).toBe(proof.observed.run.id);
      expect(prepared.rootRunId).toBe(proof.observed.run.id);
      expect(prepared.providerSessionId).toBe(proof.observed.providerSessionId);
    }
    for (const submitted of [proof.submitted, proof.retry.submitted]) {
      expect(submitted.relativePath).toBe(
        "provider/" + submitted.promptId + "/submitted.json",
      );
      expect(submitted.runId).toBe(proof.observed.run.id);
      expect(submitted.providerSessionId).toBe(
        proof.observed.providerSessionId,
      );
    }
    expect(proof.submitted.promptId).toBe(proof.prepared.promptId);
    expect(proof.retry.submitted.promptId).toBe(proof.retry.prepared.promptId);
    expect(proof.submitted.promptId).not.toBe(proof.retry.submitted.promptId);
    expect(proof.diagnostics.length).toBeGreaterThan(0);
    for (const row of proof.diagnostics) {
      expect(row.providerId).toBe(proof.retained.model.providerID);
      expect(row.modelId).toBe(proof.retained.model.id);
      expect([proof.prepared.promptId, proof.retry.prepared.promptId]).toContain(
        row.promptId,
      );
      expect(row.providerSessionId).toBe(proof.observed.providerSessionId);
    }
  });
  it("F06-READONLY", () => {
    const proof = f06Evidence("modelReadinessProof", modelReadinessProofSchema);
    expect(proof.projection).toHaveLength(22);
    const changed = proof.projection.filter(
      (row) => JSON.stringify(row.current) !== JSON.stringify(row.proposed),
    );
    const unchanged = proof.projection.filter(
      (row) => JSON.stringify(row.current) === JSON.stringify(row.proposed),
    );
    expect(changed.length).toBeGreaterThan(0);
    expect(unchanged.length).toBeGreaterThan(0);
    expect(
      new Set(proof.projection.map((row) => JSON.stringify(row.key))).size,
    ).toBe(proof.projection.length);
    expect(
      proof.projection.some(
        (row) =>
          JSON.stringify(row.proposed.model) ===
          JSON.stringify(proof.centralizedModel),
      ),
    ).toBe(true);
    const selected = proof.projection.find(
      (row) =>
        JSON.stringify(row.current) === JSON.stringify(proof.selectedRun.bound),
    );
    if (selected === undefined)
      throw new Error(
        "selected Run bound reference missing from readiness projection",
      );
    expect(selected.affectedAdmittedRuns).toContain(proof.selectedRun.runId);
    expect(selected.observedRunIds).toContain(proof.selectedRun.runId);
    expect(proof.selectedRun.observed.run.id).toBe(proof.selectedRun.runId);
    expect(proof.selectedRun.observed.model).toEqual(
      proof.selectedRun.bound.model,
    );
    expect(proof.observation.beforeSha256).toBe(proof.admittedWorkSha256);
    expect(proof.observation.afterSha256).toBe(proof.afterProjectionSha256);
    expect(proof.observation.beforeRunIds).toEqual(
      proof.observation.afterRunIds,
    );
    expect(proof.admittedWorkSha256).toBe(proof.afterProjectionSha256);
  });
  it("F06-CONCURRENT", () => {
    const proof = f06Evidence(
      "modelConcurrencyProof",
      modelConcurrencyProofSchema,
    );
    expect(
      new Set(proof.sessions.map((row) => JSON.stringify(row.admitted))).size,
    ).toBeGreaterThan(1);
    expect(new Set(proof.sessions.map((row) => row.runId)).size).toBe(
      proof.sessions.length,
    );
    expect(new Set(proof.sessions.map((row) => row.workspace)).size).toBe(
      proof.sessions.length,
    );
    expect(
      new Set(proof.sessions.map((row) => row.observed.run.workItemId)).size,
    ).toBe(proof.sessions.length);
    for (const row of proof.sessions) {
      expect(row.admitted).toEqual(row.retained.model);
      expect(row.observed.run.id).toBe(row.runId);
      expect(row.observed.model).toEqual(row.admitted);
      expect(row.observed.providerSessionId).toBe(
        row.observed.run.providerSessionId,
      );
      expect(row.workspace).not.toBe(row.runId);
      expect(
        row.observed.events.every((event) => event.runId === row.runId),
      ).toBe(true);
      expect(row.requestSettledAt).toBeGreaterThanOrEqual(row.requestStartedAt);
    }
    for (const left of proof.sessions) {
      for (const right of proof.sessions) {
        if (left.runId === right.runId) continue;
        expect(left.requestStartedAt).toBeLessThan(right.requestSettledAt);
        expect(right.requestStartedAt).toBeLessThan(left.requestSettledAt);
      }
    }
  });

  it("PV-INTAKE", () => {
    const result = stageEvidence(),
      proof = result.ingressProof;
    expect(
      result.sourceProof.pinnedIntake.map((row) => row.schemaId).sort(),
    ).toEqual([...WorkItemSchemaIdSchema.options].sort());
    for (const row of result.sourceProof.pinnedIntake)
      expect(row.source.metadata.id).toBe(row.id);
    expect(proof.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ projectId: "productive-adopter" }),
      ]),
    );
    expect(Array.isArray(proof.diagnostics)).toBe(true);
    expect(proof.reconcileAcceptanceGuard.code).toBe("CURRENT_STATE_CONFLICT");
    expect(proof.reconcileAcceptanceGuard.message).toContain(
      "Acceptance identity or review sequence changed",
    );
    expect(proof.invalidCreate.status).toBe(400);
    expect(proof.invalidCreate.code).toBe("INVALID_REQUEST");
    expect(result.failureCases["OC-37"]!.run.terminalClassification).toBe(
      "PRECONDITION_FAILED",
    );
  });
  it("PV-QA", () => {
    const result = stageEvidence(),
      proof = result.execution,
      guards = result.ingressProof;
    const tags = proof.qaHistory.map((row) => row.event.tag);
    // Sign-off alone drives signed-task implementation, independent review and
    // the coordinator's automatic VERIFIED -> COMPLETE. No human QA gate, no
    // manual task Start and no final human Accept exist in the current flow.
    expect(tags).toEqual(["OPENED", "VERIFIED"]);
    if (proof.verified.event.tag !== "VERIFIED")
      throw new Error("terminal QA event is not coordinator VERIFIED");
    expect(proof.verified.actor).toBeNull();
    expect(result.work.stage).toBe("COMPLETE");
    expect(result.work.status).toBe("COMPLETE");
    expect(result.work.outcome).toBe("CANDIDATE_DONE");
    expect(proof.firstTick.result).toBe("STARTED");
    expect(proof.duplicateTick.result).toBe("NO_WORK");
    // The coordinator VERIFIED binds the exact OPENED round and the exact
    // independent candidate member, with no fabricated legacy resolution.
    const opened = proof.qaHistory[0]!;
    expect(opened.event.tag).toBe("OPENED");
    expect(proof.verified.event.roundEventId).toBe(opened.id);
    if (opened.event.tag !== "OPENED")
      throw new Error("Opened round missing candidate hash");
    expect(proof.verified.event.candidateHash).toBe(
      opened.event.candidateHash,
    );
    expect(proof.verified.event.candidateMembers).toEqual([
      [result.tasks[0]!.id, expect.any(String)],
    ]);
    expect(proof.verified.event.resolvedLegacyFindings).toEqual([]);
    // Automatic settlement and a repeat decision pass introduce no Run and no
    // second terminal QA event: duplicate/restart cannot duplicate final proof.
    expect(proof.finalRunIds).toEqual(proof.runsBeforeSettlement);
    expect(result.staleQaObservation).toBeGreaterThanOrEqual(400);
    // Every superseded human QA mutation is refused at its actual route.
    for (const guard of [
      proof.retiredReport,
      proof.retiredSubmit,
      proof.retiredRetest,
      proof.retiredDisposition,
      proof.retiredAccept,
      proof.duplicateAccept,
      guards.retestGuard,
    ]) {
      expect(guard.status).toBe(400);
      expect(guard.code).toBe("INVALID_REQUEST");
      expect(guard.message).toBe("unknown QA command");
    }
    expect(proof.manualStart).toEqual({
      status: 404,
      code: "NOT_FOUND",
      message: "API route not found",
    });
    expect(guards.manualStartGuard).toEqual(proof.manualStart);
    // A completed owner has no unresolved hold: a well-formed QA Resume with
    // stale Approval/round/hold/sequence identity cannot consume proof or
    // replay a task.
    expect(guards.qaResumeGuard.status).toBe(409);
    expect(guards.qaResumeGuard.code).toBe("CURRENT_STATE_CONFLICT");
    expect(guards.qaResumeGuard.message).toContain(
      "held Acceptance identity or review sequence changed",
    );
    // Retained reanalysis stays a genuine recovery decision: a stale sequence
    // still refuses with the canonical acceptance conflict.
    expect(guards.reanalysisGuard.status).toBe(409);
    expect(guards.reanalysisGuard.code).toBe("CURRENT_STATE_CONFLICT");
    expect(guards.reanalysisGuard.message).toContain(
      "Acceptance identity or review sequence changed",
    );
  });
  it("PV-TASK", () => {
    const result = stageEvidence(),
      proof = result.execution,
      guards = result.ingressProof;
    expect(result.tasks).toHaveLength(1);
    expect(result.tasks[0]!.planTaskId).toBe("T1");
    expect(
      proof.executionHistory.every(
        (row) => row.run.executionTaskId === result.tasks[0]!.id,
      ),
    ).toBe(true);
    expect(new Set(proof.executionHistory.map((row) => row.run.role))).toEqual(
      new Set(["BUILDER", "REVIEWER", "REMEDIATOR"]),
    );
    expect(
      proof.executionHistory.some(
        (row) =>
          row.run.role === "BUILDER" &&
          row.events.some(
            (event) =>
              event.event.tag === "GATE_PASSED" &&
              event.event.gateId === "test",
          ),
      ),
    ).toBe(true);
    expect(guards.manualStartGuard.status).toBe(404);
    expect(guards.manualStartGuard.code).toBe("NOT_FOUND");
    expect(guards.manualStartGuard.message).toBe("API route not found");
  });
  it("PV-STAGE", () => {
    const result = stageEvidence(),
      proof = result.stageResults,
      guards = result.ingressProof;
    expect(proof.map((row) => row.stage)).toEqual([
      "R1",
      "R2",
      "DESIGN",
      "PLAN",
      "R3",
    ]);
    expect(proof.map((row) => row.next)).toEqual([
      "R2",
      "DESIGN",
      "PLAN",
      "R3",
      "AWAITING_SIGNOFF",
    ]);
    for (const row of proof) {
      expect(row.completed.status).toBe("COMPLETED");
      expect(row.completed.providerSessionId).not.toBe(
        row.proposing.providerSessionId,
      );
      expect(row.completed.providerSessionId).not.toBeNull();
      expect(row.history).toContainEqual(
        expect.objectContaining({
          event: expect.objectContaining({
            tag: "CONFORMANCE_PASSED",
            stage: row.stage,
            outputArtifactRefIds: [row.adopted.id],
            contextHash: row.completed.contextHash,
          }),
        }),
      );
    }
    expect(result.missingAuthorityStatus).toBeGreaterThanOrEqual(400);
    expect(result.failureCases["OC-37"]!.run.terminalClassification).toBe(
      "PRECONDITION_FAILED",
    );
    expect(guards.resumeGuard.status).toBe(409);
    expect(guards.resumeGuard.code).toBe("CURRENT_STATE_CONFLICT");
    expect(guards.reconcileAuthorityGuard.status).toBe(409);
    expect(guards.reconcileAuthorityGuard.code).toBe("CURRENT_STATE_CONFLICT");
    expect(result.terminalProof["investigation-v2"]).toMatchObject({
      stage: "COMPLETE",
      outcome: "INVESTIGATION_COMPLETE",
    });
    expect(result.terminalProof["audit-v2"]).toMatchObject({
      stage: "COMPLETE",
      outcome: "AUDIT_COMPLETE",
    });
  });
  it("PV-RUN", () => {
    const result = stageEvidence();
    const r1 = result.stageResults[0]!;
    expect(
      r1.proposalTrace.filter((row) => row.kind === "normal"),
    ).toHaveLength(4);
    expect(
      r1.completionTrace.filter((row) => row.kind === "normal"),
    ).toHaveLength(1);
    expect(result.providerFailures["OC-45"]!.diagnostics).toEqual([
      expect.objectContaining({
        outcome: "INVALID_OUTPUT",
        formatRepairAttempted: true,
        formatRepairSucceeded: false,
        failurePhase: "FORMAT_REPAIR",
      }),
    ]);
    expect(result.restart.interrupted.terminalClassification).toBe(
      "COORDINATOR_INTERRUPTED",
    );
    expect(result.restart.retry.providerSessionId).not.toBe(
      result.restart.interrupted.providerSessionId,
    );
    for (const id of ["OC-37", "OC-48", "OC-49"])
      expect(result.failureCases[id]!.run.terminalClassification).toBe(
        "PRECONDITION_FAILED",
      );
  });
  it("PV-PROPOSAL", () => {
    const proof = stageEvidence().browserProposal!;
    expect(proof.work.stage).toBe("AWAITING_SIGNOFF");
    expect(proof.stageResults.map(row => [row.stage, row.next])).toEqual([
      ["R1", "R2"], ["R2", "DESIGN"], ["DESIGN", "PLAN"], ["PLAN", "R3"], ["R3", "AWAITING_SIGNOFF"],
    ]);
    const start = "POST /api/work-items/" + proof.work.id + "/runs";
    const decisionPath = "POST /api/work-items/" + proof.work.id + "/stage-decision";
    const expectedMutations: string[] = [start];
    for (const row of proof.stageResults) {
      expect(row.operator.workItemId).toBe(proof.work.id);
      expect(row.operator.stage).toBe(row.stage);
      expect(row.conformance.workItemId).toBe(proof.work.id);
      expect(row.conformance.stage).toBe(row.stage);
      expect(row.conformance.id).not.toBe(row.operator.id);
      expect(row.adopted.workItemId).toBe(proof.work.id);
      expect(row.adopted.sha256).toMatch(/^sha256:[a-f0-9]{64}$/);
      // Exactly one human ACCEPT at this owner, bound to the exact current
      // outcome and unaccepted draft; no second decision, Adopt or Continue.
      const decisionEvent = row.decision.event;
      if (decisionEvent.tag !== "STAGE_DECISION_RECORDED")
        throw new Error("producer did not record an exact stage decision");
      const outcomeEvent = row.outcome.event;
      if (outcomeEvent.tag !== "STAGE_OUTCOME_PROPOSED")
        throw new Error("producer did not record an exact stage outcome");
      const adoption = row.adoptionEvent.event;
      if (adoption.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED")
        throw new Error("accepted draft has no exact publication disposition");
      expect(decisionEvent.decision).toEqual({
        tag: "ACCEPT", outcomeEventId: row.outcome.id,
        target: {tag: "PROPOSAL", proposalEventId: adoption.proposalEventId},
      });
      expect(outcomeEvent.completion.stage).toBe(row.stage);
      expect(proof.currentDocuments).toContainEqual(row.adopted);
      expect(row.conformanceTrace.filter(event => event.kind === "normal")).toHaveLength(1);
      expect(row.conformanceHistory.some(event => event.event.tag === "CONFORMANCE_PASSED" &&
        event.event.outputArtifactRefIds.includes(row.adopted.id))).toBe(true);
      expect(row.conformanceHistory.some(event => event.event.tag === "STAGE_COMPLETED" &&
        event.event.completion.stage === row.stage)).toBe(true);
      const proposals = row.proposalHistory.filter(event => event.event.tag === "ARTIFACT_PROPOSAL_CREATED");
      const finalProposal = proposals.at(-1);
      if (finalProposal === undefined) throw new Error("no proposal was recorded");
      expect(finalProposal.id).toBe(adoption.proposalEventId);
      expect(adoption.disposition).toBe("ADOPTED");
      expect(adoption.adoptedArtifactRefId).toBe(row.adopted.id);
      expect(row.history.some(event => event.event.tag === "STAGE_DECISION_RECORDED" &&
        event.event.decision.tag === "ACCEPT")).toBe(true);
      if (row.stage === "R1") {
        expect(proposals).toHaveLength(2);
        expect(row.proposalTrace.filter(event => event.kind === "normal")).toHaveLength(4);
        expect(row.feedback.map(event => event.event)).toEqual([
          expect.objectContaining({tag: "HUMAN_INPUT_RECEIVED", text: "Confirm export value 2.", requestEventId: expect.any(String)}),
          {tag: "HUMAN_INPUT_RECEIVED", text: "Retain the exact export requirement.", requestEventId: null},
          {tag: "HUMAN_INPUT_RECEIVED", text: "Record the rendered adopted proposition in the Research document.", requestEventId: null},
        ]);
        expect(row.rejected?.event).toEqual({
          tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: proposals[0]!.id,
          disposition: "REJECTED", adoptedArtifactRefId: null,
        });
        expect(row.feedback.every(event => event.runId === row.operator.id && row.proposalHistory.some(actual => actual.id === event.id))).toBe(true);
        expect(row.rejected!.sequence).toBeLessThan(row.feedback[1]!.sequence);
        expect(row.feedback[1]!.sequence).toBeLessThan(row.feedback[2]!.sequence);
        expect(row.feedback[2]!.sequence).toBeLessThan(proposals.at(-1)!.sequence);
        expectedMutations.push("POST /api/runs/" + row.operator.id + "/input",
          "POST /api/run-events/" + proposals[0]!.id + "/reject",
          "POST /api/runs/" + row.operator.id + "/input",
          "POST /api/runs/" + row.operator.id + "/input");
      } else {
        expect(proposals).toHaveLength(1);
        expect(row.feedback).toEqual([]);
        expect(row.rejected).toBeNull();
        expect(row.proposalTrace.filter(event => event.kind === "normal")).toHaveLength(1);
      }
      expectedMutations.push(decisionPath);
    }
    expect(proof.mutations).toEqual(expectedMutations);
    expect(proof.mutations.filter(value => value === start)).toHaveLength(1);
    expect(proof.mutations.some(value => value.includes("/adopt"))).toBe(false);
    expect(proof.finalSource.sha256).toBe(proof.initialSource.sha256);
    expect(proof.invalidProposalGuard.status).toBe(409);
    expect(proof.invalidProposalGuard.code).toBe("CURRENT_STATE_CONFLICT");
    expect(proof.invalidProposalGuard.message).toContain("does not identify an artifact proposal");
  });
  it("PV-EXECUTION", () => {
    const result = stageEvidence(),
      proof = result.execution;
    expect(proof.stages).toEqual([
      "V0",
      "V1",
      "V2",
      "V3",
      "V4",
      "V5",
      "V6",
      "V7",
    ]);
    const final = proof.executionHistory.find(
      (row) =>
        row.run.role === "REVIEWER" &&
        row.run.terminalClassification === "CANDIDATE_DONE",
    )!;
    expect(
      final.events.some((row) => row.event.tag === "CANDIDATE_RECORDED"),
    ).toBe(true);
    expect(
      final.events.some(
        (row) =>
          row.event.tag === "REVIEW_PASSED" &&
          row.event.minimumChange === "MINIMUM_SUFFICIENT",
      ),
    ).toBe(true);
    expect(proof.copyValue).toBe("export const value = 2;\n");
    expect(proof.targetValue).toBe("export const value = 1;\n");
    const builder = roleEvidence("BUILDER");
    const reviewer = roleEvidence("REVIEWER");
    expect(builder.evidence.after.changedPaths).toEqual(["src/a.ts"]);
    expect(reviewer.evidence.after.patchSha256).toBe(
      reviewer.evidence.before.patchSha256,
    );
  });
  it("PV-CONTEXT", () => {
    const proof = matchedControlEvidence("PV-CONTEXT");
    const broad = proof.arms.find(arm => arm.id === "A1")!;
    const selected = proof.arms.find(arm => arm.id === "S1")!;
    expect(broad.control.variant).toBe("A1"); expect(selected.control.variant).toBe("S1");
    expect(broad.configurationSha256).toBe(selected.configurationSha256);
    for (const entry of broad.tasks) for (const role of entry.roles) {
      const other = selected.tasks.find(row => row.key === entry.key)!.roles.find(row => row.run.role === role.run.role)!;
      const identity = (member: typeof role.projectAuthority[number]) =>
        JSON.stringify([member.artifact.repositoryPath, member.artifact.role, member.artifact.authorityLayer, member.artifact.sha256]);
      expect(role.projectAuthority.map(identity).sort()).toEqual(other.projectAuthority.map(identity).sort());
      expect(role.projectAuthority.every(member => member.included)).toBe(true);
      expect(other.projectAuthority.some(member => !member.included)).toBe(true);
      expect(role.model).toEqual(other.model);
      expect(role.method).toBe(other.method);
    }
  });
  it("PV-METHODS", () => {
    const proof = matchedControlEvidence("PV-METHODS");
    const broad = proof.arms.find(arm => arm.id === "S1-broad")!;
    const selected = proof.arms.find(arm => arm.id === "S1-selected")!;
    expect(broad.configurationSha256).not.toBe(selected.configurationSha256);
    for (const entry of broad.tasks) for (const role of entry.roles) {
      const other = selected.tasks.find(row => row.key === entry.key)!.roles.find(row => row.run.role === role.run.role)!;
      expect([...role.selectedMethodRefs].sort()).toEqual([...other.selectedMethodRefs].sort());
      expect(role.extraMethodRefs.length).toBeGreaterThan(0);
      expect(other.extraMethodRefs).toEqual([]);
      expect(role.method).not.toBe(other.method);
      const authority = (value: typeof role) => value.projectAuthority.map(member =>
        JSON.stringify([member.artifact.repositoryPath, member.artifact.sha256, member.included])).sort();
      expect(authority(role)).toEqual(authority(other));
      expect(role.model).toEqual(other.model);
    }
  });
  it("PV-CAPACITY", () => {
    const proof = matchedControlEvidence("PV-CAPACITY");
    expect(proof.across).toBeDefined();
    for (const topology of [proof, proof.across!]) {
    const serial = topology.arms.find(arm => arm.id === "S1")!;
    const parallel = topology.arms.find(arm => arm.id === "S4")!;
    expect(serial.inFlightTasks).toBe(1);
    expect(parallel.inFlightTasks).toBe(4);
    expect(serial.control.variant).toBe("S1");
    expect(parallel.control.variant).toBe("S4");
    expect(serial.configurationSha256).toBe(parallel.configurationSha256);
    for (const entry of serial.tasks) for (const role of entry.roles) {
      const other = parallel.tasks.find(row => row.key === entry.key)!.roles.find(row => row.run.role === role.run.role)!;
      expect(role.method).toBe(other.method);
      expect(role.extraMethodRefs).toEqual([]);
      expect(other.extraMethodRefs).toEqual([]);
      expect(role.model).toEqual(other.model);
      const authority = (value: typeof role) => value.projectAuthority.map(member =>
        JSON.stringify([member.artifact.repositoryPath, member.artifact.sha256, member.included])).sort();
      expect(authority(role)).toEqual(authority(other));
    }
    }
  });
  it("PV-QUALIFICATION", () => {
    const proof = matchedControlEvidence("PV-QUALIFICATION");
    const prior = proof.arms.find(arm => arm.id === "S4-prior")!;
    const enriched = proof.arms.find(arm => arm.id === "S4-enriched")!;
    expect(prior.control.variant).toBe("S4");
    expect(enriched.control.variant).toBe("S4");
    expect(prior.inFlightTasks).toBe(4); expect(enriched.inFlightTasks).toBe(4);
    expect(prior.configurationSha256).not.toBe(enriched.configurationSha256);
    const differences = [];
    for (const entry of prior.tasks) for (const role of entry.roles) {
      const other = enriched.tasks.find(row => row.key === entry.key)!.roles.find(row => row.run.role === role.run.role)!;
      const authority = (value: typeof role) => value.projectAuthority.map(member =>
        JSON.stringify([member.artifact.repositoryPath, member.artifact.sha256, member.included])).sort();
      expect(authority(role)).toEqual(authority(other));
      expect(role.model).toEqual(other.model);
      differences.push(role.method !== other.method);
    }
    expect(differences.some(Boolean)).toBe(true);
  });
  it("PV-V0", () => {
    const result = stageEvidence(),
      proof = result.approvalProof;
    expect(proof.currentApproval).toEqual(result.approval);
    expect(proof.approvalHistory).toEqual([result.approval]);
    const material = (rows: typeof proof.closure) => rows.map(row =>
      canonicalJson({workItemId: row.workItemId, ...currentArtifactIdentity(row)})).sort();
    expect(material(proof.closure)).toEqual(material(proof.prospective));
    expect(proof.closure.every(row => row.orderSource !== undefined
      ? row.gitCommit !== null : row.gitCommit === result.approval.baselineCommit)).toBe(true);
    expect(proof.criteria).toHaveLength(1);
    expect(proof.closure).toContainEqual(proof.criteria[0]);
    for (const status of [
      proof.wrongProspective,
      proof.wrongSignoff,
      proof.invalidCriterion,
      proof.foreignApproval,
      proof.incompleteQuery,
    ])
      expect(status).toBeGreaterThanOrEqual(400);
    expect(
      result.execution.executionHistory.some((row) =>
        row.events.some(
          (event) =>
            event.event.tag === "VALIDATION_PASSED" &&
            event.event.stage === "V0",
        ),
      ),
    ).toBe(true);
  });
  it("PV-V1", () => {
    const result = stageEvidence(),
      proof = result.sourceProof;
    expect(proof.afterBody.sha256).not.toBe(proof.originalSource.sha256);
    expect(proof.staleSource).toEqual({
      tag: "STALE",
      currentSha256: proof.afterBody.sha256,
    });
    expect(proof.foreignSourceStatus).toBeGreaterThanOrEqual(400);
    expect(result.gitProof.deniedStaleHead).toBeGreaterThanOrEqual(400);
    expect(
      result.execution.executionHistory.some((row) =>
        row.events.some(
          (event) =>
            event.event.tag === "VALIDATION_PASSED" &&
            event.event.stage === "V1",
        ),
      ),
    ).toBe(true);
  });
  it("PV-V2", () => {
    const result = stageEvidence();
    expect(
      result.execution.executionHistory.some((row) =>
        row.events.some(
          (event) =>
            event.event.tag === "VALIDATION_PASSED" &&
            event.event.stage === "V2",
        ),
      ),
    ).toBe(true);
    for (const role of ["BUILDER", "REVIEWER", "REMEDIATOR"] as const) {
      const proof = roleEvidence(role);
      const protectedReads =
        role === "REVIEWER"
          ? proof.results.slice(1)
          : proof.results.slice(2, 4);
      expect(
        protectedReads.every((result) =>
          result.content.includes("Permission denied"),
        ),
      ).toBe(true);
      expect(
        proof.evidence.after.changedPaths.every((path) => path === "src/a.ts"),
      ).toBe(true);
    }
    expect(roleEvidence("REVIEWER").evidence.after.patch).toBe("");
  });
  it("PV-MIGRATION", () => {
    const proof = stageEvidence().migrationProof;
    // Genuine frozen-v4 predecessor bytes; the installer, not a downgraded v5
    // database, establishes the additive v5 schema.
    expect(proof.versionBefore).toBe(4);
    expect(proof.versionAfter).toBe(5);
    expect(proof.unopenedRefusal).toBe(
      "unsupported Order SQLite schema version: 4; installer migration required",
    );
    expect(proof.archiveSuffix).toMatch(/^\.legacy-v4\.[0-9a-f-]{36}$/);
    expect(proof.integrity).toBe("ok");
    expect(proof.foreignKeyViolations).toEqual([]);
    expect(proof.orderSourceColumns).toEqual(["orderSourceJson"]);
    expect(proof.orderSourceNonNull).toBe(0);
    expect(proof.tables).toEqual([
      "approvals",
      "artifactDependencies",
      "artifactRefs",
      "candidateReviewEvents",
      "executionTasks",
      "runEvents",
      "runs",
      "sentinel",
      "workItemSources",
      "workItems",
    ]);
    // Every historical projection and archived original is byte-identical
    // after the migration.
    for (const table of proof.tables)
      expect(proof.afterMigration[table], "migration changed " + table).toBe(
        proof.beforeMigration[table],
      );
    expect(proof.archiveAfter).toEqual(proof.archiveBefore);
    expect(Object.keys(proof.archiveBefore).length).toBeGreaterThan(0);
    // Old seven-field artifacts keep a null Order source, and the signed
    // Approval package hash plus closure membership survive unchanged.
    expect(proof.artifacts.count).toBe(9);
    expect(proof.artifacts.rows).toHaveLength(9);
    for (const artifact of proof.artifacts.rows) {
      expect(Object.keys(artifact).sort()).toEqual([
        "authorityLayer",
        "gitCommit",
        "id",
        "repositoryPath",
        "role",
        "sha256",
        "workItemId",
      ]);
      expect(artifact.sha256).toMatch(/^sha256:[a-f0-9]{64}$/);
      expect(artifact.gitCommit).toMatch(/^[a-f0-9]{40}$/);
    }
    expect(
      proof.artifacts.rows.map((artifact) => artifact.role).sort(),
    ).toEqual([
      "GOVERNANCE",
      "PLAN",
      "PLAN",
      "PLAN",
      "PLAN",
      "R3",
      "R3",
      "R3",
      "R3",
    ]);
    expect(
      new Set(proof.artifacts.rows.map((artifact) => artifact.gitCommit)).size,
    ).toBe(1);
    expect(proof.approvals).toHaveLength(4);
    const executionApproval = proof.approvals.find(
      (row) => row.id === proof.execution.approvalId,
    );
    expect(executionApproval).toMatchObject({
      packageHash: proof.execution.packageHash,
      planArtifactRefId: proof.execution.planArtifactRefId,
      r3ArtifactRefId: proof.execution.r3ArtifactRefId,
    });
    expect(executionApproval?.baselineCommit).toBe(
      proof.artifacts.rows[0]!.gitCommit,
    );
    expect(executionApproval?.sourceSha256).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(proof.execution.closureMembers).toHaveLength(3);
    expect([...proof.execution.closureMembers].sort()).toEqual([
      ...proof.execution.closureMembers,
    ]);
    expect(proof.execution.closureMembers).toContain(
      proof.execution.planArtifactRefId,
    );
    expect(proof.execution.closureMembers).toContain(
      proof.execution.r3ArtifactRefId,
    );
    const closureArtifacts = proof.artifacts.rows.filter((row) =>
      proof.execution.closureMembers.includes(row.id),
    );
    expect(closureArtifacts.map((row) => row.role).sort()).toEqual([
      "GOVERNANCE",
      "PLAN",
      "R3",
    ]);
    expect(new Set(closureArtifacts.map((row) => row.workItemId)).size).toBe(1);
    expect(
      closureArtifacts.every(
        (row) => row.workItemId === executionApproval?.workItemId,
      ),
    ).toBe(true);
    // Exact SD-03G post-upgrade law for each enumerated state.
    const byStage = (stage: string) =>
      proof.stages.filter((row) => row.stage === stage);
    expect(proof.stages).toHaveLength(8);
    const terminal = byStage("COMPLETE");
    expect(
      terminal.map((row) => ({
        status: row.status,
        outcome: row.outcome,
        archived: row.archived,
      })),
    ).toEqual([
      { status: "COMPLETE", outcome: "CANDIDATE_DONE", archived: false },
      { status: "COMPLETE", outcome: "CANDIDATE_DONE", archived: true },
    ]);
    expect(terminal.map((row) => row.runs)).toEqual([1, 0]);
    expect(
      terminal.every((row) => row.sourceSha256.startsWith("sha256:")),
    ).toBe(true);
    expect(proof.terminalRefusal).toBe(
      "WorkItem cannot start a lifecycle Run in its current state",
    );
    const idea = byStage("IDEA");
    expect(idea).toHaveLength(1);
    expect(idea[0]).toMatchObject({
      status: "ACTIVE",
      outcome: null,
      archived: false,
      schemaId: "change-v2",
      runs: 0,
    });
    expect(idea[0]!.sourcePath).toMatch(/\.md$/);
    const presignoff = byStage("AWAITING_SIGNOFF");
    expect(presignoff).toHaveLength(1);
    expect(presignoff[0]).toMatchObject({
      status: "ACTIVE",
      outcome: null,
      runs: 0,
    });
    expect(proof.presignoffRefusal).toBe(
      "no conformed R3 root exists for sign-off",
    );
    expect(
      proof.approvals.every((row) => row.workItemId !== presignoff[0]!.id),
    ).toBe(true);
    const execution = byStage("EXECUTION");
    expect(execution).toHaveLength(1);
    expect(execution[0]).toMatchObject({
      status: "ACTIVE",
      outcome: null,
      runs: 0,
    });
    expect(
      proof.approvals.filter((row) => row.workItemId === execution[0]!.id),
    ).toHaveLength(1);
    const acceptance = byStage("AWAITING_ACCEPTANCE");
    expect(acceptance).toHaveLength(1);
    expect(acceptance[0]).toMatchObject({
      status: "ACTIVE",
      outcome: null,
      runs: 1,
    });
    expect(proof.acceptance.approvalId).toBe(
      proof.approvals.find((row) => row.workItemId === acceptance[0]!.id)?.id,
    );
    expect(proof.acceptance.history).toHaveLength(1);
    expect(proof.acceptance.history[0]!.sequence).toBe(1);
    expect(proof.acceptance.history[0]!.event).toMatchObject({
      tag: "OPENED",
      candidateHash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
    });
    expect(proof.acceptance.history[0]!.event.tag).not.toBe("ACCEPT");
    // Interrupted Run and interrupted adoption are classified by the existing
    // recovery owner, without provider-session reuse, rebind or fabricated
    // adoption.
    expect(proof.recovery.before.map((row) => row.status)).toEqual([
      "RUNNING",
      "RUNNING",
    ]);
    expect(proof.recovery.before.map((row) => row.providerSessionId)).toEqual([
      "ses_predecessor_interrupted",
      "ses_predecessor_adoption",
    ]);
    expect(proof.recovery.after).toEqual([]);
    expect(proof.recovery.runs).toHaveLength(2);
    for (const run of proof.recovery.runs)
      expect(run).toMatchObject({
        status: "FAILED",
        classification: "COORDINATOR_INTERRUPTED",
        providerSessionId: null,
      });
    expect(proof.recovery.runs.map((run) => run.events)).toEqual([
      ["STAGE_STARTED"],
      ["STAGE_STARTED", "ARTIFACT_PROPOSAL_CREATED"],
    ]);
    expect(proof.recovery.adoptionEvents).toEqual([
      "STAGE_STARTED",
      "ARTIFACT_PROPOSAL_CREATED",
    ]);
    expect(proof.recovery.adoptionEvents).not.toContain(
      "ARTIFACT_PROPOSAL_DISPOSITIONED",
    );
    expect(proof.recovery.adoptionArtifacts).toBe(0);
    expect(proof.recovery.adoptionStage).toBe("R2");
    // No migration or post-upgrade read created a Run, Approval, event,
    // review event or artifact.
    expect(proof.postUpgrade.end).toEqual(proof.postUpgrade.start);
    expect(proof.postUpgrade.start).toEqual({
      runs: 4,
      approvals: 4,
      events: 5,
      reviews: 1,
      artifacts: 9,
    });
    // Genuine rollback restores the exact predecessor namespace.
    expect(proof.rollback.version).toBe(4);
    expect(proof.rollback.after).toEqual(proof.rollback.before);
    expect(proof.rollback.archiveBytes).toBe(proof.rollback.before[0]);
  });
  it("PV-UI", () => {
    // Real pinned Chromium against the installed daemon. The browser is a
    // mandatory prerequisite: an unavailable Chromium fails the scenario and
    // therefore this identity, and nothing here is skipped.
    const proof = stageEvidence().browserProof,
      observed = proof.observations;
    expect(observed.queueLabel).toBe("productive-adopter");
    expect(observed.settingsUrl).toBe("/settings/repositories");
    expect(new URL(observed.switchedUrl).searchParams.get("project")).toBe(
      "other-certification-project",
    );
    expect(new URL(observed.backUrl).searchParams.get("project")).toBe(
      "productive-adopter",
    );
    expect(observed.backProjectLabel).toBe("productive-adopter");
    // Explicit themes, narrow width and keyboard focus on the real controls.
    expect(observed.appearance.lightSurface).not.toBe(
      observed.appearance.darkSurface,
    );
    expect(observed.appearance.narrowThemeControl).toBe("Theme: System");
    expect(observed.settingsResponsive).toEqual(["medium", "narrow", "medium"]);
    expect(observed.workItemResponsive).toEqual(["medium", "wide", "medium"]);
    expect(observed.workItemNavigation.workItemId).toMatch(
      /^work_[0-9a-f-]{36}$/,
    );
    expect(observed.workItemNavigation.heading.length).toBeGreaterThan(0);
    expect(observed.unsavedGuard.confirmedProject).toBe(
      "other-certification-project",
    );
    expect(observed.unsavedGuard.searchFocusRestored).toBe(true);
    expect(
      new URL(observed.unsavedGuard.cancelUrl).searchParams.get("workItem"),
    ).toMatch(/^work_/);
    expect(observed.mutationsDuringNavigation).toEqual([]);
    // Exact structured review rendering and both real decision handlers.
    expect(observed.reviewRegionCount).toBeGreaterThan(0);
    expect(observed.reviewAdditionVisible).toBe(true);
    expect(observed.rejectionDisposition).toBe("REJECTED");
    expect(observed.rejectionMutations).toContainEqual(
      expect.stringMatching(
        /^POST \/api\/run-events\/event_[0-9a-f-]{36}\/reject$/,
      ),
    );
    expect(observed.adoption.repositoryPath).toMatch(
      /^docs\/order\/work-items\/work_[0-9a-f-]{36}\/r1\.md$/,
    );
    expect(observed.adoption.adoptedArtifactRefId).toMatch(
      /^artifact_[0-9a-f-]{36}$/,
    );
    expect(observed.adoption.sha256).toMatch(/^sha256:[a-f0-9]{64}$/);
    // The exact human stage ACCEPT owns publication and conformance; neither
    // the rendered adoption nor the whole browser journey uses direct Adopt.
    expect(observed.adoption.mutations).toContainEqual(
      expect.stringMatching(
        /^POST \/api\/work-items\/work_[0-9a-f-]{36}\/stage-decision$/,
      ),
    );
    expect(observed.adoption.mutations.some(value => value.includes("/adopt"))).toBe(
      false,
    );
    expect(proof.mutations).toContainEqual(
      expect.stringMatching(
        /^POST \/api\/work-items\/work_[0-9a-f-]{36}\/stage-decision$/,
      ),
    );
    expect(proof.mutations.some(value => value.includes("/adopt"))).toBe(false);
    // Settings recovery renders the exact manifest diagnosis and admits no
    // repository connect from the legacy manifest.
    expect(observed.settingsRecovery.diagnosis).toBe(
      "Project manifest is invalid",
    );
    expect(observed.settingsRecovery.connectDisabled).toBe(true);
    expect(observed.settingsRecovery.repositories).toHaveLength(1);
    expect(observed.settingsRecovery.repositories[0]).toMatch(/adopter$/);
  });
});
