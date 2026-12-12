/**
 * Bun-only scenario child for daemon task-contract proofs. Every value printed
 * as JSON is a canonical fact or id read back from production storage; no
 * database, runtime, provider or server object crosses this process boundary.
 * The signed fixtures are produced by the released daemon-fixtures.ts owner,
 * never by copied seed programs. Task admission, conformance and sign-off all
 * run through the real production owners.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import { workItemDocumentPath } from "../src/core/work-item-source.ts";
import {
  type ArtifactRef,
  IsoDateTimeSchema,
  type Run,
  type WorkItem,
  ConcernIdSchema,
  ProjectIdSchema,
  RepositoryPathSchema,
  Sha256Schema,
  type StageCompletion,
  type WorkItemId,
  WorkItemIdSchema,
  WorkItemSchema,
} from "../src/core/contracts.ts";
import { canonicalJson } from "../src/core/canonical.ts";
import {
  computeSignoffPackage,
  observeApprovalHistory,
  validateTaskDefinitions,
} from "../src/daemon/approval-authority.ts";
import {
  currentFileArtifact,
  resolveStageContextState,
} from "../src/daemon/authority.ts";
import { recordInstructionBinding } from "../src/daemon/instruction-binding.ts";
import { writeRunEvidence } from "../src/daemon/run-evidence.ts";
import {
  createWorkItem,
  getWorkItem,
  listWorkItems,
  startStageRun,
} from "../src/daemon/coordinator.ts";
import {
  appendRunEvent,
  getRun,
  insertRun,
  listRunEvents,
  nextAttempt,
  updateRun,
} from "../src/daemon/run.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { readAgentInstructionsState } from "../src/shell/agent-instructions-config.ts";
import { openCodePromptId } from "../src/shell/opencode-turn.ts";
import { loadValidatedProjectManifest } from "../src/shell/project.ts";
import { resolveHeadCommit } from "../src/shell/repository.ts";
import { newRunId, nowIsoDateTime, sha256Text } from "../src/shell/runtime.ts";
import {
  openOrderDatabase,
  storeArtifactDependency,
  updateWorkItemLifecycle,
  withTransaction,
} from "../src/shell/sqlite.ts";
import {
  conformStage,
  prepareSignoffFixture,
  signOffFixture,
} from "./daemon-fixtures.ts";
import {
  currentV2R3Template,
  currentV2StageFixture,
  vacuousCurrentV2Plan,
} from "./daemon-support.ts";

type ScenarioArgs = readonly string[];
const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
const asString = (error: unknown): string => String(error);
const refusesAsync = async (
  operation: () => Promise<unknown>,
): Promise<string | null> => {
  try {
    await operation();
    return null;
  } catch (error) {
    return messageOf(error);
  }
};

const MODEL = { providerID: "opencode", id: "glm-5.3-flash-free" } as const;
const TIMESTAMP = IsoDateTimeSchema.parse("2026-11-11T04:00:00.000Z");
// A terminal fabricated Run still needs endedAt, but a past endedAt would
// time-filter its STAGE_STARTED out of stageContinuationChain.
const TERMINATED_AT = IsoDateTimeSchema.parse("2099-01-01T00:00:00.000Z");
const STAGES = ["R1", "R2", "DESIGN", "PLAN", "R3"] as const;
const STAGE_PATHS = {
  R1: "docs/r1.md",
  R2: "docs/r2.md",
  DESIGN: "docs/design.md",
  PLAN: "docs/plan.md",
  R3: "docs/r3.md",
} as const;
const STAGE_LAYERS = {
  R1: "P1",
  R2: "P3",
  DESIGN: "P6",
  PLAN: "P7",
  R3: "P7",
} as const;
const WORK_ITEMS_ROOT = RepositoryPathSchema.parse("docs/order/work-items");

type StageArtifacts = Readonly<Record<(typeof STAGES)[number], ArtifactRef>>;
const conformAllStages = async (
  runtime: ReturnType<typeof createCoordinatorRuntime>,
  workItem: WorkItem,
  schemaId: "change-v1" | "change-v2" = "change-v1",
): Promise<StageArtifacts> => {
  const artifacts = {} as Record<(typeof STAGES)[number], ArtifactRef>;
  const v2 = schemaId.endsWith("-v2");
  for (const stage of STAGES) {
    // A current-v2 producing output is the stage document itself, never a
    // governance-layer artifact: exact current-stage identity requires null.
    const artifact = v2
      ? await currentFileArtifact(
          runtime,
          workItem,
          workItemDocumentPath(WORK_ITEMS_ROOT, workItem.id, stage),
          stage,
          null,
        )
      : await currentFileArtifact(
          runtime,
          workItem,
          STAGE_PATHS[stage],
          stage,
          STAGE_LAYERS[stage],
        );
    await conformStage(runtime, workItem.id, stage, artifact);
    artifacts[stage] = artifact;
  }
  return artifacts;
};

/**
 * An admitted current-v2 conformance: a real COMPLETED STAGE Run whose exact
 * captured productive input, confirmed turn and final-message rationale are
 * written through the canonical evidence owners so readStageConformanceFeedback
 * admits it. The producing output is still the exact current stage document.
 */
const conformStageWithCapturedFeedback = async (
  runtime: ReturnType<typeof createCoordinatorRuntime>,
  workItemId: WorkItemId,
  stage: (typeof STAGES)[number],
  artifact: ArtifactRef,
  status: "COMPLETED" | "CANCELLED" = "COMPLETED",
  adoptedArtifact: ArtifactRef | null = null,
): Promise<Run> => {
  const workItem = getWorkItem(runtime, workItemId);
  const resolution = await resolveStageContextState(runtime, workItem, stage, true, artifact);
  if (resolution.staleStage !== null)
    throw new TypeError("fixture upstream context is stale: " + resolution.staleStage);
  const context = resolution.context;
  const run = insertRun(runtime, {
    id: newRunId(),
    workItemId,
    executionTaskId: null,
    stage,
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status,
    attempt: nextAttempt(runtime, workItemId, stage, null),
    baselineCommit: await resolveHeadCommit(workItem.repositoryRoot),
    contextHash: context.contextHash,
    providerSessionId: "ses_fixture",
    terminalClassification: null,
    startedAt: TIMESTAMP,
    // Retain the exact STAGE_STARTED in the continuation chain: a past endedAt
    // would time-filter it out of stageContinuationChain.
    endedAt: TERMINATED_AT,
  });
  withTransaction(runtime.database, () => {
    for (const dependency of context.artifacts) {
      if (dependency.id !== artifact.id) {
        storeArtifactDependency(runtime.database, artifact.id, dependency.id);
      }
    }
  });
  const started = appendRunEvent(runtime, run.id, {
    tag: "STAGE_STARTED",
    stage,
    mode: "INTERACTIVE",
    contextHash: context.contextHash,
  });
  const instructions = readAgentInstructionsState(runtime.stateRoot);
  const binding = recordInstructionBinding(runtime, run, {
    workItemId,
    approvalId: null,
    executionTaskId: null,
    baselineCommit: run.baselineCommit,
    configurationSha256: instructions.sha256,
    projectId: workItem.projectId,
    repositoryRoot: workItem.repositoryRoot,
    origin: "NEW_STAGE",
    methods: [
      {
        kind: "CHANGE",
        stage,
        role: "STAGE",
        qa: false,
        projectId: workItem.projectId,
        repositoryRoot: workItem.repositoryRoot,
        concerns: workItem.concernIds,
        model: MODEL,
        modelOrigin: "PROJECT_ASSIGNMENT",
        prompt: {
          id: "fixture-prompt",
          sha256: sha256Text("fixture prompt"),
          markdown: "fixture prompt",
        },
        skills: [],
      },
    ],
  });
  const promptId = openCodePromptId(run, started.id);
  // Historical no-selection capture: the exact selected input was empty, and
  // the admitted final message below is the rationale for the same turn.
  const requestRef = writeRunEvidence(
    runtime,
    run.id,
    `provider/${promptId}/request.txt`,
    new TextEncoder().encode("fixture admitted stage request"),
    "text/plain; charset=utf-8",
  );
  const preparedRef = writeRunEvidence(
    runtime,
    run.id,
    `provider/${promptId}/prepared.json`,
    new TextEncoder().encode(
      `${canonicalJson({
        version: 2,
        runId: run.id,
        triggeringRunEventId: started.id,
        providerSessionId: run.providerSessionId,
        promptId,
        kind: "PRODUCTIVE",
        rootRunId: run.id,
        bindingSha256: binding.sha256,
        model: MODEL,
        modelOrigin: "ASSIGNMENT",
        admittedModel: MODEL,
        request: requestRef,
      })}\n`,
    ),
    "application/json",
  );
  appendRunEvent(runtime, run.id, {
    tag: "PROVIDER_DIAGNOSTICS_RECORDED",
    evidence: [requestRef, preparedRef],
  });
  const submittedRef = writeRunEvidence(
    runtime,
    run.id,
    `provider/${promptId}/submitted.json`,
    new TextEncoder().encode(
      `${canonicalJson({
        version: 2,
        runId: run.id,
        promptId,
        status: "CONFIRMED",
        preparedSha256: preparedRef.sha256,
      })}\n`,
    ),
    "application/json",
  );
  appendRunEvent(runtime, run.id, {
    tag: "PROVIDER_DIAGNOSTICS_RECORDED",
    evidence: [submittedRef],
  });
  const diagnosticRef = writeRunEvidence(
    runtime,
    run.id,
    `provider/${promptId}/diagnostic.json`,
    new TextEncoder().encode(
      `${canonicalJson({
        providerId: MODEL.providerID,
        modelId: MODEL.id,
        providerSessionId: run.providerSessionId,
        promptId,
        startedAt: TIMESTAMP,
        endedAt: TIMESTAMP,
        outcome: "SUCCEEDED",
        formatRepairAttempted: false,
        formatRepairSucceeded: null,
        failurePhase: null,
        exceptionMessage: null,
      })}\n`,
    ),
    "application/json",
  );
  appendRunEvent(runtime, run.id, {
    tag: "PROVIDER_DIAGNOSTICS_RECORDED",
    evidence: [diagnosticRef],
  });
  appendRunEvent(runtime, run.id, {
    tag: "AGENT_MESSAGE_FINAL",
    text: "fixture stage completion rationale for the admitted productive turn",
    evidence: [],
  });
  const completion: StageCompletion =
    stage === "R1"
      ? { stage: "R1", outcome: "CONFIRMED" }
      : stage === "R3"
        ? { stage: "R3", outcome: "READY_FOR_SIGNOFF" }
        : stage === "R2"
          ? { stage: "R2", outcome: "ACCEPTED" }
          : stage === "DESIGN"
            ? { stage: "DESIGN", outcome: "ACCEPTED" }
            : { stage: "PLAN", outcome: "ACCEPTED" };
  appendRunEvent(runtime, run.id, {
    tag: "STAGE_COMPLETED",
    completion,
    artifactRefIds: [artifact.id],
  });
  appendRunEvent(runtime, run.id, {
    tag: "CONFORMANCE_PASSED",
    stage,
    outputArtifactRefIds: [artifact.id],
    contextHash: context.contextHash,
    evidence: [requestRef, preparedRef, submittedRef, diagnosticRef],
  });
  if (adoptedArtifact !== null) {
    const proposal = appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: adoptedArtifact.repositoryPath,
      baseSha256: null,
      role: stage,
      authorityLayer: null,
      unifiedDiff: `--- /dev/null\n+++ b/${adoptedArtifact.repositoryPath}\n@@ -0,0 +1,1 @@\n+fixture stage output\n`,
      rationale: "fixture admitted output for the exact stage path",
      supersedesProposalEventId: null,
    });
    appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
      proposalEventId: proposal.id,
    });
    appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      proposalEventId: proposal.id,
      disposition: "ADOPTED",
      adoptedArtifactRefId: adoptedArtifact.id,
    });
  }
  if (status === "CANCELLED") {
    // Retire the terminal predecessor at a time after its evidence events but
    // before the recovery Run starts, so it is both chain-visible and retired.
    updateRun(runtime, run.id, { endedAt: nowIsoDateTime() });
  }
  return run;
};

const conformAllStagesWithFeedback = async (
  runtime: ReturnType<typeof createCoordinatorRuntime>,
  workItem: WorkItem,
): Promise<StageArtifacts> => {
  const artifacts = {} as Record<(typeof STAGES)[number], ArtifactRef>;
  for (const stage of STAGES) {
    const artifact = await currentFileArtifact(
      runtime,
      workItem,
      workItemDocumentPath(WORK_ITEMS_ROOT, workItem.id, stage),
      stage,
      null,
    );
    await conformStageWithCapturedFeedback(runtime, workItem.id, stage, artifact);
    artifacts[stage] = artifact;
  }
  return artifacts;
};

const openDatabase = (stateRoot: string) => {
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  return openOrderDatabase(stateRoot);
};

const DefectiveR3Schema = z.strictObject({
  error: z.string().nullable(),
  stage: z.string(),
  history: z.number().int().nonnegative(),
});
export type DefectiveR3Output = z.infer<typeof DefectiveR3Schema>;

/** A new R3 Run carrying each defective completion shape cannot admit sign-off. */
const defectiveR3Scenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const fault = requireArg(args, 2);
  const faults = ["bare", "reversed", "wrong-context", "duplicate", "return"] as const;
  if (!faults.some((value) => value === fault)) {
    throw new TypeError(`unknown defective R3 fault: ${fault}`);
  }
  const database = openDatabase(stateRoot);
  try {
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, {
      version: 5,
      repositoryRoots: [repositoryRoot],
      projectReferences: [{ projectId: "fixture", repositoryRoot, referenceRoots: [] }],
    });
    const prepared = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
    const artifacts = await conformAllStages(runtime, prepared);
    const r3 = artifacts.R3;
    const seedWorkItem = getWorkItem(runtime, prepared.id);
    const context = await resolveStageContextState(runtime, seedWorkItem, "R3", true, r3);
    const run: Run = insertRun(runtime, {
      id: newRunId(),
      workItemId: prepared.id,
      executionTaskId: null,
      stage: "R3",
      role: "STAGE",
      mode: "INTERACTIVE",
      triggerEventId: null,
      status: "COMPLETED",
      attempt: nextAttempt(runtime, prepared.id, "R3", null),
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: context.context.contextHash,
      providerSessionId: null,
      terminalClassification: null,
      startedAt: TIMESTAMP,
      endedAt: TIMESTAMP,
    });
    const completion = () =>
      appendRunEvent(runtime, run.id, {
        tag: "STAGE_COMPLETED",
        completion: {
          stage: "R3",
          outcome: fault === "return" ? "RETURN_TO_PLAN" : "READY_FOR_SIGNOFF",
        },
        artifactRefIds: [r3.id],
      });
    if (fault !== "bare" && fault !== "reversed") completion();
    appendRunEvent(runtime, run.id, {
      tag: "CONFORMANCE_PASSED",
      stage: "R3",
      outputArtifactRefIds: [r3.id],
      contextHash:
        fault === "wrong-context" ? sha256Text("wrong context") : run.contextHash,
      evidence: [],
    });
    if (fault === "reversed" || fault === "duplicate") completion();
    let error: string | null = null;
    try {
      await computeSignoffPackage(runtime, prepared.id);
    } catch (failure) {
      error = asString(failure);
    }
    const output = DefectiveR3Schema.parse({
      error,
      stage: getWorkItem(runtime, prepared.id).stage,
      history: observeApprovalHistory(runtime, prepared.id).length,
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

const SignoffErrorSchema = z.strictObject({ error: z.string().nullable() });
export type SignoffErrorOutput = z.infer<typeof SignoffErrorSchema>;

const missingConcernGateScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openDatabase(stateRoot);
  try {
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, {
      version: 5,
      repositoryRoots: [repositoryRoot],
      projectReferences: [{ projectId: "fixture", repositoryRoot, referenceRoots: [] }],
    });
    const error = await refusesAsync(async () => {
      const prepared = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
      await conformAllStages(runtime, prepared);
      await signOffFixture(runtime, prepared.id, "human");
    });
    process.stdout.write(JSON.stringify(SignoffErrorSchema.parse({ error })) + "\n");
  } finally {
    database.close();
  }
};

const RootPolicySchema = z.strictObject({
  rejected: z.boolean(),
  count: z.number().int().nonnegative(),
});
export type RootPolicyOutput = z.infer<typeof RootPolicySchema>;

const rootPolicyScenario = async (args: ScenarioArgs): Promise<void> => {
  const allowedRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openDatabase(stateRoot);
  try {
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, {
      version: 5,
      repositoryRoots: [allowedRoot],
      projectReferences: [{ projectId: "fixture", repositoryRoot: allowedRoot, referenceRoots: [] }],
    });
    let rejected = false;
    try {
      await createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "outside",
        concernIds: ["shell"],
      });
    } catch {
      rejected = true;
    }
    const output = RootPolicySchema.parse({
      rejected,
      count: listWorkItems(runtime).length,
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

const TaskAdmissionSchema = z.strictObject({
  v2Error: z.string().nullable(),
  v1Error: z.string().nullable(),
});
export type TaskAdmissionOutput = z.infer<typeof TaskAdmissionSchema>;

const admissionWorkItem = (
  repositoryRoot: string,
  schemaId: "change-v1" | "change-v2",
): WorkItem =>
  WorkItemSchema.parse({
    id: WorkItemIdSchema.parse("work_22222222-2222-4222-8222-222222222222"),
    projectId: ProjectIdSchema.parse("fixture"),
    repositoryRoot,
    title: "fixture",
    origin: "DISCOVERED",
    schemaId,
    sourcePath: "docs/r1.md",
    sourceSha256: Sha256Schema.parse("sha256:" + "a".repeat(64)),
    derivedFromWorkItemId: null,
    stage: "IDEA",
    status: "ACTIVE",
    outcome: null,
    concernIds: [ConcernIdSchema.parse("shell")],
    createdAt: TIMESTAMP,
  });

const v2TaskAdmissionScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const manifest = await loadValidatedProjectManifest(repositoryRoot);
  const planBytes = new TextEncoder().encode(
    '# plan\n\n```order-tasks\n{"version":1,"tasks":[]}\n```\n',
  );
  const v2Error = await refusesAsync(async () => {
    await validateTaskDefinitions(
      admissionWorkItem(repositoryRoot, "change-v2"),
      manifest,
      [],
      planBytes,
    );
  });
  const v1Error = await refusesAsync(async () => {
    await validateTaskDefinitions(
      admissionWorkItem(repositoryRoot, "change-v1"),
      manifest,
      [],
      planBytes,
    );
  });
  process.stdout.write(
    JSON.stringify(TaskAdmissionSchema.parse({ v2Error, v1Error })) + "\n",
  );
};

const ApprovalIdentitySchema = z.strictObject({ approvedBy: z.string() });
export type ApprovalIdentityOutput = z.infer<typeof ApprovalIdentitySchema>;

const normalizeApprovalIdentityScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const approvedBy = requireArg(args, 2);
  const database = openDatabase(stateRoot);
  try {
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, {
      version: 5,
      repositoryRoots: [repositoryRoot],
      projectReferences: [{ projectId: "fixture", repositoryRoot, referenceRoots: [] }],
    });
    const prepared = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
    await conformAllStages(runtime, prepared);
    const approval = await signOffFixture(runtime, prepared.id, approvedBy);
    process.stdout.write(
      JSON.stringify(ApprovalIdentitySchema.parse({ approvedBy: approval.approvedBy })) + "\n",
    );
  } finally {
    database.close();
  }
};

const blankApprovalIdentityScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const approvedBy = requireArg(args, 2);
  const database = openDatabase(stateRoot);
  try {
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, {
      version: 5,
      repositoryRoots: [repositoryRoot],
      projectReferences: [{ projectId: "fixture", repositoryRoot, referenceRoots: [] }],
    });
    const error = await refusesAsync(async () => {
      const prepared = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
      await conformAllStages(runtime, prepared);
      await signOffFixture(runtime, prepared.id, approvedBy);
    });
    process.stdout.write(JSON.stringify(SignoffErrorSchema.parse({ error })) + "\n");
  } finally {
    database.close();
  }
};

const vacuousV2SignoffScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const approvedBy = requireArg(args, 2);
  const database = openDatabase(stateRoot);
  try {
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, {
      version: 5,
      repositoryRoots: [repositoryRoot],
      projectReferences: [{ projectId: "fixture", repositoryRoot, referenceRoots: [] }],
    });
    const error = await refusesAsync(async () => {
      const prepared = await prepareSignoffFixture(
        runtime,
        repositoryRoot,
        "change-v2",
        vacuousCurrentV2Plan,
      );
      await conformAllStagesWithFeedback(runtime, prepared);
      await signOffFixture(runtime, prepared.id, approvedBy);
    });
    process.stdout.write(JSON.stringify(SignoffErrorSchema.parse({ error })) + "\n");
  } finally {
    database.close();
  }
};

const StageCompletionSchema = z.strictObject({
  runStatus: z.string(),
  stage: z.string(),
  failures: z.array(z.string()),
});
export type StageCompletionOutput = z.infer<typeof StageCompletionSchema>;

/** A real start of the named stage must be refused by the signed task block. */
const vacuousV2StageScenario = async (
  args: ScenarioArgs,
  title: string,
  targetStage: "PLAN" | "R3",
): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
  const database = openDatabase(stateRoot);
  try {
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, {
      version: 5,
      repositoryRoots: [repositoryRoot],
      projectReferences: [{ projectId: "fixture", repositoryRoot, referenceRoots: [] }],
    });
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v2",
      title,
      concernIds: ["shell"],
    });
    updateWorkItemLifecycle(database, created.id, {
      stage: targetStage,
      status: "ACTIVE",
      outcome: null,
    });
    const workItem = getWorkItem(runtime, created.id);
    const root = join(WORK_ITEMS_ROOT, workItem.id);
    const files = {
      R1: join(root, "research.md"),
      R2: join(root, "requirements.md"),
      DESIGN: join(root, "solution-design.md"),
      PLAN: join(root, "implementation-plan.md"),
      R3: join(root, "readiness-review.md"),
    } as const;
    mkdirSync(join(repositoryRoot, root), { recursive: true });
    for (const stage of ["R1", "R2", "DESIGN"] as const) {
      const path = files[stage];
      writeFileSync(join(repositoryRoot, path), currentV2StageFixture(stage));
    }
    writeFileSync(join(repositoryRoot, files.PLAN), vacuousCurrentV2Plan);
    if (targetStage === "R3") {
      if (currentV2R3Template === null) {
        throw new TypeError("missing current-v2 R3 template");
      }
      writeFileSync(join(repositoryRoot, files.R3), currentV2R3Template);
    }

    const conformedStages =
      targetStage === "R3"
        ? (["R1", "R2", "DESIGN", "PLAN"] as const)
        : (["R1", "R2", "DESIGN"] as const);
    for (const stage of conformedStages) {
      // Real current-v2 conformance binds the stage document itself as the
      // producing output; the governance-layer artifact is not that identity.
      const producing = await currentFileArtifact(
        runtime,
        workItem,
        RepositoryPathSchema.parse(files[stage]),
        stage,
        null,
      );
      await conformStageWithCapturedFeedback(runtime, workItem.id, stage, producing);
    }

    const targetProducing = await currentFileArtifact(
      runtime,
      workItem,
      RepositoryPathSchema.parse(files[targetStage]),
      targetStage,
      null,
    );
    // Ordinary Start is admitted only from IDEA with no prior STAGE Run. A
    // non-IDEA owner enters through the canonical terminal predecessor path.
    const predecessor = await conformStageWithCapturedFeedback(
      runtime,
      workItem.id,
      targetStage,
      targetProducing,
      "CANCELLED",
      // R3 completion binds an offered output from an adopted R3 proposal in
      // its exact continuation chain; the terminal predecessor supplies it.
      targetStage === "R3" ? targetProducing : null,
    );

    // A completing STAGE turn must bind the exact current offered output: the
    // stage document itself (null authority layer), not a governance-layer
    // artifact for the same path.
    const binding = targetProducing;
    if (binding.id === null) {
      throw new TypeError("missing binding artifact id");
    }
    writeFileSync(join(dirname(binary), "binding-id"), binding.id);
    const run = await startStageRun(runtime, workItem.id, {
      mode: "INTERACTIVE",
      expectedTerminalRunId: predecessor.id,
    });
    await Promise.all(
      [...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)),
    );
    const settled = getRun(runtime, run.id);
    const after = getWorkItem(runtime, workItem.id);
    const failures = listRunEvents(runtime, run.id).flatMap((event) =>
      event.event.tag === "CONFORMANCE_FAILED" ? [event.event.summary] : [],
    );
    process.stdout.write(
      JSON.stringify(
        StageCompletionSchema.parse({
          runStatus: settled.status,
          stage: after.stage,
          failures,
        }),
      ) + "\n",
    );
  } finally {
    database.close();
  }
};

const vacuousV2PlanScenario = (args: ScenarioArgs): Promise<void> =>
  vacuousV2StageScenario(args, "PLAN v2 task validation", "PLAN");

const invalidV2R3Scenario = (args: ScenarioArgs): Promise<void> =>
  vacuousV2StageScenario(args, "R3 task validation", "R3");

/* ------------------------------------------------------------------------- *
 * Scenario dispatch. The name is a finite literal set, never free-form code.
 * ------------------------------------------------------------------------- */
const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "defective-r3-signoff":
      return defectiveR3Scenario(args);
    case "missing-concern-gate":
      return missingConcernGateScenario(args);
    case "root-policy":
      return rootPolicyScenario(args);
    case "v2-task-admission":
      return v2TaskAdmissionScenario(args);
    case "normalized-approval-identity":
      return normalizeApprovalIdentityScenario(args);
    case "blank-approval-identity":
      return blankApprovalIdentityScenario(args);
    case "vacuous-v2-signoff":
      return vacuousV2SignoffScenario(args);
    case "vacuous-v2-plan":
      return vacuousV2PlanScenario(args);
    case "invalid-v2-r3":
      return invalidV2R3Scenario(args);
    default:
      throw new TypeError(`unknown daemon task contract scenario: ${String(name)}`);
  }
};

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
