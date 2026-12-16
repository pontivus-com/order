/**
 * Bun-only scenario child for daemon execution and QA settlement. Every value
 * printed here is a canonical fact or id read back from production storage;
 * no database handle, runtime, provider or Response object crosses this process
 * boundary. The signed fixture is produced by the released daemon-fixtures.ts
 * owner, never by a copied seed program. The Node-hosted vitest parent keeps
 * the case identities and assertions.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { SQLQueryBindings } from "bun:sqlite";
import {
  HistoricalPackageSchema,
  ApprovalMembershipSchema,
  NoopAcceptedSchema,
  NoopRejectedSchema,
  ConcurrentAdmissionSchema,
  RefillWakeSchema,
  CapacityRefillSchema,
  ExactRejectionSchema,
  QaRepairSchema,
  ExecutionV0V7Schema,
  CheckpointSchema,
  MissingEvidenceSchema,
  LateEvidenceSchema,
  UnsignedCheckpointSchema,
  FailedCheckpointSchema,
  CheckpointScopeSchema,
  GovernanceBreachSchema,
  ChangeBloatSchema,
  RepairExhaustionSchema,
  OperationalReplaceSchema,
  OperationalBlockSchema,
  CancelResumeSchema,
  CancelIsolationSchema,
  FailureIsolationSchema,
  RefillOrderSchema,
  SettlementBatchSchema,
  GateFenceSchema,
  GateSettlementSchema,
  RetireSiblingsSchema,
  AggregateAtomicSchema,
  AtomicSettlementSchema,
  ActiveMixedSchema,
  StaleRunningSchema,
  GenuineContinuationSchema,
  ColdReadinessSchema,
  OrphanCandidateSchema,
  UnresolvedResumeSchema,

} from "./daemon-execution-contract.ts";

import type {
  Approval,
  ArtifactRef,
  ExecutionTask,
  ExecutionTaskId,
  GitCommit,
  OpenCodeModelRef,
  Run,
  RunEvent,
  Sha256,
  WorkItem,
  WorkItemId,
} from "../src/core/contracts.ts";
import {
  ApprovalSchema,
  CandidateReviewEventSchema,
  ProjectIdSchema,
  ProviderDiagnosticRecordSchema,
  WorkItemIdSchema,
} from "../src/core/contracts.ts";
import { canonicalApprovalPackageJson } from "../src/core/canonical.ts";
import { linkedSubmission } from "../src/core/candidate-verification.ts";
import { materializeExecutionTasks, parseSignedTaskBlockFromPlan } from "../src/core/execution.ts";
import { transitionWorkItem } from "../src/core/lifecycle.ts";
import {
  approvalContext,
  approvalContextForRun,
  canonicalTasksForApproval,
  computeSignoffPackage,
  rematerializeCommittedApprovalClosure,
  signedManifestForClosure,
  signedPlanBytes,
  signedTaskSpecificationFailure,
  verifyApprovalClosureBytes,
} from "../src/daemon/approval-authority.ts";
import { currentFileArtifact, listArtifacts } from "../src/daemon/authority.ts";
import {
  type CoordinatorTick,
  createWorkItem,
  getRun,
  getWorkItem,
  listExecutionTasks,
  listRunEvents,
  listRuns,
  observeCandidateReviewEvents,
  observeCurrentApproval,
  pauseCoordinatorScheduler,
  recoverInterruptedRuns,
  requestCoalescedRefill,
  resumeWorkItem,
  runCoordinatorTick,
  startCoordinatorScheduler,
  stopCoordinatorScheduler,
  waitForExecutionDrains,
  type TickResult,
} from "../src/daemon/coordinator.ts";
import {
  continuationForRunningTask,
  createExecutionRun,
  prepareExecutionBinding,
  executePostSignoffRun,
  refillApprovalOrder,
  startEligibleTask,
  startExactExecutionTask,
} from "../src/daemon/execution.ts";
import { observeExecutionTaskActionEligibility } from "../src/daemon/execution-actions.ts";
import { workspaceForRun } from "../src/daemon/execution-candidate.ts";
import {
  applyExecutionBlockDecision,
  markTaskState,
  setWorkItemExecutionBlocked,
} from "../src/daemon/execution-settlement.ts";
import { executeMutatingRun, reviewFailureReaction } from "../src/daemon/execution-turn.ts";
import { settleCandidateVerification } from "../src/daemon/qa-settlement.ts";
import { appendRunEvent, insertRun, updateRun } from "../src/daemon/run.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { readEvidenceRef, writeRunEvidence } from "../src/daemon/run-evidence.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { runRequiredGates, validationFailure } from "../src/daemon/validation.ts";
import { readOrderConfig } from "../src/shell/config.ts";
import { runVerificationGate } from "../src/shell/process.ts";
import { createFreshCheckout, readCommittedFile, resolveHeadCommit } from "../src/shell/repository.ts";
import {
  newApprovalId,
  newCandidateReviewEventId,
  newExecutionTaskId,
  newRunId,
  nowIsoDateTime,
  readRunEvidenceBytes,
  sha256,
  sha256Text,
  statePaths,
  writeRunEvidenceBytes,
} from "../src/shell/runtime.ts";
import {
  loadApprovalsForWorkItem,
  loadCandidateReviewEvents,
  loadTaskStatesForApproval,
  openOrderDatabase,
  setExecutionTaskState,
  storeApproval,
  storeArtifact,
  storeArtifactDependency,
  storeCandidateReviewEvent,
  storeExecutionTask,
  updateWorkItemLifecycle,
  withTransaction,
} from "../src/shell/sqlite.ts";
import {
  conformStage,
  installEvidenceConfirmationFault,
  prepareSignoffFixture,
  seedCandidateFixture,
  signOffFixture,
  writeProjectScopedFixtureState,
} from "./daemon-fixtures.ts";
import {
  buildProjectScopedFixtures,
  FIXTURE_METHOD_MARKDOWN_A,
  tempDir,
} from "./daemon-support.ts";

type Row = Readonly<Record<string, unknown>>;
type ScenarioArgs = readonly string[];

const WORK: WorkItemId = WorkItemIdSchema.parse("work_11111111-1111-4111-8111-111111111111");
const getWorkItemId = (_runtime: CoordinatorRuntime): WorkItemId => WORK;

const asRow = (value: unknown): Row => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("SQLite query did not return an object row");
  }
  return Object.fromEntries(Object.entries(value));
};

const asRows = (value: unknown): readonly Row[] => {
  if (!Array.isArray(value)) throw new TypeError("SQLite query did not return rows");
  return value.map(asRow);
};

const text = (row: Row, key: string): string => {
  const value = row[key];
  if (typeof value !== "string") throw new TypeError(`SQLite column ${key} must be text`);
  return value;
};

const nullableText = (row: Row, key: string): string | null => {
  const value = row[key];
  if (value === null || typeof value === "string") return value;
  throw new TypeError(`SQLite column ${key} must be text or null`);
};

const allRows = (runtime: CoordinatorRuntime, statement: string, ...bindings: SQLQueryBindings[]): readonly Row[] =>
  asRows(runtime.database.query(statement).all(...bindings));

const getRow = (runtime: CoordinatorRuntime, statement: string, ...bindings: SQLQueryBindings[]): Row =>
  asRow(runtime.database.query(statement).get(...bindings));

const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const refused = (operation: () => unknown): { refused: boolean; message: string } => {
  try {
    operation();
    return { refused: false, message: "" };
  } catch (error) {
    return { refused: true, message: messageOf(error) };
  }
};

const refusedAsync = async (
  operation: () => Promise<unknown>,
): Promise<{ refused: boolean; message: string; error: unknown }> => {
  try {
    await operation();
    return { refused: false, message: "", error: null };
  } catch (error) {
    return { refused: true, message: messageOf(error), error };
  }
};

/** The WorkItem fixture's canonical ProjectId: the signed manifest and the
 * stored WorkItem agree on it, and the exact v3 row is fenced to its root. */
const EXECUTION_PROJECT_ID = ProjectIdSchema.parse("fixture");

/** The one model the fake provider offers and the case observes. It is bound
 * only through the exact Project's v3 instruction row, never a global config
 * default or an environment fallback. */
const EXECUTION_MODEL: OpenCodeModelRef = { providerID: "opencode", id: "glm-5.3-flash-free" };

const openRuntime = (repositoryRoot: string, stateRoot: string, binary: string) => {
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
  const database = openOrderDatabase(stateRoot);
  // S-06/a's released Project-scoped fixtures supply the strict v5 shape
  // (two exact ProjectId/canonical-root fences, no global model or
  // referenceRoots) and saved v3 instructions (Project A's exact model +
  // method bytes). Bind that exact row to the fixture WorkItem's own
  // Project/root; the second Project stays a disjoint, ungranted evidence row.
  const fixtures = buildProjectScopedFixtures({
    repositoryRootA: repositoryRoot,
    repositoryRootB: tempDir("order-daemon-execution-b-"),
    defaultModelA: EXECUTION_MODEL,
    defaultModelB: EXECUTION_MODEL,
    methodMarkdownA: FIXTURE_METHOD_MARKDOWN_A,
  });
  const [grant] = fixtures.orderConfig.projectReferences;
  const [projectRow] = fixtures.instructions.projectSettings;
  if (grant === undefined || projectRow === undefined) throw new TypeError("S-06/a fixture has no Project row");
  const scopedFixtures = {
    ...fixtures,
    orderConfig: {
      ...fixtures.orderConfig,
      projectReferences: [{ ...grant, projectId: EXECUTION_PROJECT_ID, repositoryRoot }],
    },
    instructions: {
      ...fixtures.instructions,
      projectSettings: [{ ...projectRow, projectId: EXECUTION_PROJECT_ID, repositoryRoot }],
    },
  };
  writeProjectScopedFixtureState(stateRoot, scopedFixtures);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, readOrderConfig(stateRoot));
  return { database, runtime };
};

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
type StageArtifacts = Readonly<Record<(typeof STAGES)[number], ArtifactRef>>;

const conformAllStages = async (
  runtime: CoordinatorRuntime,
  work: WorkItem,
): Promise<StageArtifacts> => {
  const artifacts = {} as Record<(typeof STAGES)[number], ArtifactRef>;
  for (const stage of STAGES) {
    const artifact = await currentFileArtifact(runtime, work, STAGE_PATHS[stage], stage, STAGE_LAYERS[stage]);
    await conformStage(runtime, work.id, stage, artifact);
    artifacts[stage] = artifact;
  }
  return artifacts;
};

type SeedOptions = Readonly<{
  approvedBy?: string;
  planMarkdown?: string | null;
  beforeSignoff?: (runtime: CoordinatorRuntime) => void | Promise<void>;
}>;

/** Signed AWAITING_SIGNOFF fixture, previously produced by seedSignoffScript. */
const seedSignedFixture = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  options: SeedOptions = {},
): Promise<{
  work: WorkItem;
  approval: Approval;
  artifacts: StageArtifacts;
  baseline: GitCommit;
}> => {
  const prepared = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", options.planMarkdown ?? null);
  const artifacts = await conformAllStages(runtime, prepared);
  if (options.beforeSignoff !== undefined) await options.beforeSignoff(runtime);
  const approval = await signOffFixture(runtime, prepared.id, options.approvedBy ?? "human");
  return {
    work: getWorkItem(runtime, prepared.id),
    approval,
    artifacts,
    baseline: await resolveHeadCommit(repositoryRoot),
  };
};

/** Advance real decision passes until the fixture reaches quiescence. */
const driveExecutionFixture = async (runtime: CoordinatorRuntime): Promise<TickResult> => {
  const first = await runCoordinatorTick(runtime);
  await waitForExecutionDrains(runtime);
  let last = first;
  for (let pass = 0; last.result === "STARTED" && pass < 12; pass += 1) {
    last = await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
  }
  if (last.result !== "NO_WORK") throw new Error("Execution fixture did not reach quiescence");
  return first;
};

const waitFor = async (predicate: () => boolean, limit = 1000, delay = 5): Promise<void> => {
  for (let attempt = 0; attempt < limit && !predicate(); attempt += 1) await Bun.sleep(delay);
  if (!predicate()) throw new Error("bounded fixture wait did not converge");
};

const releaseProvider = (binary: string): void => {
  writeFileSync(join(dirname(binary), "provider-release"), "release");
};


// ---------------------------------------------------------------------------
// 1. U2-C07.02: current Sign-off refuses an exact historical signed package.
// ---------------------------------------------------------------------------

const historicalPackageScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const seeded = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
    const artifacts = await conformAllStages(runtime, seeded);
    const baseline = await resolveHeadCommit(repositoryRoot);
    const source = getWorkItem(runtime, seeded.id);
    const beforeSignoff = JSON.stringify(source);
    const signoff = await refusedAsync(async () => {
      await computeSignoffPackage(runtime, seeded.id);
    });
    const rejectedSignoff = signoff.refused && signoff.message.includes("unresolved gate: missing");
    if (!rejectedSignoff || beforeSignoff !== JSON.stringify(getWorkItem(runtime, seeded.id))) {
      throw new Error("current sign-off must reject invalid fixture specification");
    }
    const closure = await rematerializeCommittedApprovalClosure(runtime, seeded, baseline, artifacts.R3);
    const existing = new Set(listArtifacts(runtime, seeded.id).map((artifact) => artifact.id));
    for (const artifact of [closure.plan, closure.r3, ...closure.material]) {
      if (!existing.has(artifact.id)) storeArtifact(database, artifact);
    }
    for (const artifact of [closure.plan, ...closure.material]) {
      storeArtifactDependency(database, closure.r3.id, artifact.id);
    }
    const approval = ApprovalSchema.parse({
      id: newApprovalId(),
      workItemId: seeded.id,
      baselineCommit: baseline,
      sourceSha256: source.sourceSha256,
      packageHash: sha256Text(canonicalApprovalPackageJson({
        workItemId: seeded.id,
        baselineCommit: baseline,
        sourceSha256: source.sourceSha256,
        plan: closure.plan,
        r3: closure.r3,
        materialArtifacts: closure.material,
      })),
      planArtifactRefId: closure.plan.id,
      r3ArtifactRefId: closure.r3.id,
      approvedAt: "2026-11-11T04:00:00.000Z",
      approvedBy: "historical fixture",
    });
    const taskBlock = parseSignedTaskBlockFromPlan(
      await readCommittedFile(repositoryRoot, baseline, closure.plan.repositoryPath),
    );
    const [task] = materializeExecutionTasks(approval.id, taskBlock, [newExecutionTaskId()]);
    if (task === undefined) throw new Error("historical fixture task is missing");
    withTransaction(database, () => {
      storeApproval(database, approval);
      storeExecutionTask(database, task);
      updateWorkItemLifecycle(database, seeded.id, { stage: "EXECUTION", status: "ACTIVE", outcome: null });
    });
    await verifyApprovalClosureBytes(runtime, approval);
    const snapshot = (): string => JSON.stringify({
      owner: getWorkItem(runtime, seeded.id),
      rows: loadTaskStatesForApproval(database, approval.id),
      runs: listRuns(runtime, seeded.id),
      review: loadCandidateReviewEvents(database, approval.id),
    });
    const before = snapshot();
    const observed = await refusedAsync(async () => {
      await startExactExecutionTask(runtime, seeded.id, task.id);
    });
    const readRefused = signedTaskSpecificationFailure(observed.error);
    const readUnchanged = snapshot() === before;
    const sourcePath = join(repositoryRoot, source.sourcePath);
    const bytes = readFileSync(sourcePath);
    writeFileSync(sourcePath, `${new TextDecoder().decode(bytes)}\nExternal source drift.\n`);
    const stale = await startEligibleTask(runtime);
    const staleUnchanged = stale === null && snapshot() === before;
    writeFileSync(sourcePath, bytes);
    const git = join(repositoryRoot, ".git");
    renameSync(git, `${git}.hidden`);
    let missingUnchanged = false;
    try {
      missingUnchanged = (await startEligibleTask(runtime)) === null && snapshot() === before;
    } finally {
      renameSync(`${git}.hidden`, git);
    }
    const result = await startEligibleTask(runtime);
    const after = getWorkItem(runtime, seeded.id);
    const oldRows = loadTaskStatesForApproval(database, approval.id);
    const noRun = listRuns(runtime, seeded.id).every((run) => run.executionTaskId === null);
    const repeated = await startEligibleTask(runtime);
    const output = HistoricalPackageSchema.parse({
      rejectedSignoff,
      readRefused,
      readUnchanged,
      staleUnchanged,
      missingUnchanged,
      returned: result === null && after.stage === "PLAN" && after.status === "ACTIVE",
      oldTaskBlocked: oldRows.length === 1 && oldRows[0]?.[0] === task.id && oldRows[0]?.[1] === "BLOCKED",
      noRun,
      repeated: repeated === null && getWorkItem(runtime, seeded.id).stage === "PLAN",
    });
    console.log(JSON.stringify(output));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 2. U2-C07.01: exact Approval task membership boundaries.
// ---------------------------------------------------------------------------

const approvalMembershipScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const original = await listExecutionTasks(runtime, work.id);
    const first = original[0];
    if (first === undefined) throw new Error("signed fixture has no task");
    const historic = ApprovalSchema.parse({
      ...approval,
      id: newApprovalId(),
      packageHash: sha256Text("historic-package"),
      approvedAt: "2020-01-01T00:00:00.000Z",
    });
    storeApproval(database, historic);
    const empty = await listExecutionTasks(runtime, work.id, historic.id);
    const historicTask: ExecutionTask = {
      ...first,
      id: newExecutionTaskId(),
      approvalId: historic.id,
      state: "BLOCKED",
    };
    storeExecutionTask(database, historicTask);
    const historical = await listExecutionTasks(runtime, work.id, historic.id);
    const unavailable = ApprovalSchema.parse({
      ...historic,
      id: newApprovalId(),
      packageHash: sha256Text("unavailable-package"),
      baselineCommit: "0".repeat(40),
    });
    storeApproval(database, unavailable);
    storeExecutionTask(database, { ...first, id: newExecutionTaskId(), approvalId: unavailable.id });
    const beforeRejectedObservations = JSON.stringify(getWorkItem(runtime, work.id));
    const unavailableRejected = (await refusedAsync(async () => {
      await listExecutionTasks(runtime, work.id, unavailable.id);
    })).refused;
    const other = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "foreign approval owner",
      concernIds: ["shell"],
    });
    const foreign = ApprovalSchema.parse({
      ...historic,
      id: newApprovalId(),
      packageHash: sha256Text("foreign-package"),
      workItemId: other.id,
    });
    storeApproval(database, foreign);
    const foreignRejected = (await refusedAsync(async () => {
      await listExecutionTasks(runtime, work.id, foreign.id);
    })).refused;
    const workItemUnchanged = beforeRejectedObservations === JSON.stringify(getWorkItem(runtime, work.id));
    const current = await listExecutionTasks(runtime, work.id);
    const explicitCurrent = await listExecutionTasks(runtime, work.id, approval.id);
    updateWorkItemLifecycle(database, work.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
    const upstream = await listExecutionTasks(runtime, work.id);
    const retained = await listExecutionTasks(runtime, work.id, approval.id);
    const unavailableTaskCount = getRow(runtime, "SELECT COUNT(*) AS count FROM executionTasks WHERE approvalId = ?1", unavailable.id);
    const output = ApprovalMembershipSchema.parse({
      empty: empty.length,
      historical: historical.map((task) => task.state),
      unavailableRejected,
      unavailableTaskCount: Number(unavailableTaskCount["count"]),
      foreignRejected,
      currentOnly: JSON.stringify(current) === JSON.stringify(original),
      explicitCurrent: JSON.stringify(explicitCurrent) === JSON.stringify(original),
      upstream: upstream.length,
      retained: JSON.stringify(retained) === JSON.stringify(original),
      workItemUnchanged,
    });
    console.log(JSON.stringify(output));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 3/4. Zero-diff BUILDER success requires explicit semantic classification.
// ---------------------------------------------------------------------------

const noopAcceptedScenario = async (args: ScenarioArgs): Promise<void> => {
  const { database, runtime } = openRuntime(requireArg(args, 0), requireArg(args, 1), requireArg(args, 2));
  try {
    await seedSignedFixture(runtime, requireArg(args, 0));
    await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    const tasks = await listExecutionTasks(runtime, getWorkItemId(runtime));
    const runs = listRuns(runtime, getWorkItemId(runtime)).filter((run) => run.executionTaskId !== null);
    const output = NoopAcceptedSchema.parse({
      workItem: getWorkItem(runtime, getWorkItemId(runtime)),
      taskState: tasks[0]?.state ?? null,
      runs: runs.map((run) => ({
        role: run.role,
        status: run.status,
        terminalClassification: run.terminalClassification,
      })),
    });
    console.log(JSON.stringify(output));
  } finally {
    database.close();
  }
};


const noopRejectedScenario = async (args: ScenarioArgs): Promise<void> => {
  const { database, runtime } = openRuntime(requireArg(args, 0), requireArg(args, 1), requireArg(args, 2));
  try {
    await seedSignedFixture(runtime, requireArg(args, 0));
    await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    const work = getWorkItemId(runtime);
    const tasks = await listExecutionTasks(runtime, work);
    const postRuns = listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
    const failures = postRuns.map((run) => {
      const events = listRunEvents(runtime, run.id);
      const diagnostics = events.find((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED");
      const providerFailure = events.find((event) => event.event.tag === "PROVIDER_FAILED");
      return {
        role: run.role,
        status: run.status,
        terminalClassification: run.terminalClassification,
        diagnosticEvidence:
          diagnostics?.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
            ? diagnostics.event.evidence.map((ref) => ref.relativePath)
            : [],
        failureEvidence:
          providerFailure?.event.tag === "PROVIDER_FAILED"
            ? providerFailure.event.evidence.map((ref) => ref.relativePath)
            : [],
      };
    });
    const output = NoopRejectedSchema.parse({
      workItem: getWorkItem(runtime, work),
      taskState: tasks[0]?.state ?? null,
      failures,
    });
    console.log(JSON.stringify(output));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 5. Two independent tasks are admitted without awaiting either provider turn.
// ---------------------------------------------------------------------------

const concurrentAdmissionScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    await seedSignedFixture(runtime, repositoryRoot);
    const tick = await runCoordinatorTick(runtime);
    for (let attempt = 0; attempt < 1500 && runtime.activeProviders.size < 2; attempt += 1) {
      await Bun.sleep(10);
    }
    const work = getWorkItemId(runtime);
    const tasks = await listExecutionTasks(runtime, work);
    const runs = listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
    const beforeRelease = {
      tick,
      taskIds: tasks.map((task) => task.id),
      taskStates: tasks.map((task) => task.state),
      distinctTaskIds: new Set(runs.map((run) => run.executionTaskId)).size,
      roles: runs.map((run) => run.role),
      statuses: runs.map((run) => run.status),
      activeProviders: runtime.activeProviders.size,
      drives: runtime.executionDrives.size,
      tickActive: runtime.tickActive,
    };
    const competing = await runCoordinatorTick(runtime);
    const afterCompeting = {
      executionTaskId: competing.executionTaskId,
      runId: competing.runId,
      result: competing.result,
      runCount: listRuns(runtime, work).filter((run) => run.executionTaskId !== null).length,
      drives: runtime.executionDrives.size,
      taskStates: (await listExecutionTasks(runtime, work)).map((task) => task.state),
    };
    releaseProvider(binary);
    await waitForExecutionDrains(runtime);
    const after = {
      workItem: getWorkItem(runtime, work),
      taskStates: (await listExecutionTasks(runtime, work)).map((task) => task.state),
      runResults: listRuns(runtime, work)
        .filter((run) => run.executionTaskId !== null)
        .map((run) => ({
          taskId: run.executionTaskId,
          status: run.status,
          terminalClassification: run.terminalClassification,
        })),
    };
    console.log(JSON.stringify(ConcurrentAdmissionSchema.parse({ beforeRelease, afterCompeting, after })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 6. U2-P06-RECOVERY-REFILL: coalesced readiness passes after sign-off.
// ---------------------------------------------------------------------------

const refillWakeScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    let calls = 0;
    const { promise: secondGate, resolve: releaseSecond } = Promise.withResolvers<void>();
    const readyTick: CoordinatorTick = async () => {
      calls += 1;
      if (calls === 2) await secondGate;
      return { result: "NO_WORK", executionTaskId: null, runId: null };
    };
    await seedSignedFixture(runtime, repositoryRoot, { beforeSignoff: async () => {
      await startCoordinatorScheduler(runtime, readyTick);
    } });
    await waitFor(() => calls === 2);
    if (runtime.schedulerTimer !== null) throw new Error("second timer during active decision pass");
    requestCoalescedRefill(runtime);
    requestCoalescedRefill(runtime);
    await Bun.sleep(10);
    if (calls !== 2) throw new Error("overlapping readiness-aware decision pass");
    releaseSecond(undefined);
    await waitFor(() => calls === 3 && runtime.schedulerTimer !== null);
    const admittedRuns = listRuns(runtime, getWorkItemId(runtime)).filter((run) => run.executionTaskId !== null).length;
    pauseCoordinatorScheduler(runtime);
    if (runtime.schedulerTimer !== null) throw new Error("paused scheduler retained a timer");
    const paused = requestCoalescedRefill(runtime);
    await startCoordinatorScheduler(runtime, readyTick);
    await stopCoordinatorScheduler(runtime);
    console.log(JSON.stringify(RefillWakeSchema.parse({
      calls,
      admittedRuns,
      paused,
      stopped: runtime.schedulerStopped,
      timerCleared: runtime.schedulerTimer === null,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 7. Four-slot capacity is refilled on a later decision pass.
// ---------------------------------------------------------------------------

const capacityRefillScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    await seedSignedFixture(runtime, repositoryRoot);
    const first = await runCoordinatorTick(runtime);
    for (let attempt = 0; attempt < 1500 && runtime.activeProviders.size < 4; attempt += 1) {
      await Bun.sleep(10);
    }
    const work = getWorkItemId(runtime);
    const afterFirst = {
      result: first.result,
      taskStates: (await listExecutionTasks(runtime, work)).map((task) => task.state),
      runCount: listRuns(runtime, work).filter((run) => run.executionTaskId !== null).length,
      workItem: getWorkItem(runtime, work),
    };
    releaseProvider(binary);
    await waitForExecutionDrains(runtime);
    const second = await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    const afterSecond = {
      result: second.result,
      taskStates: (await listExecutionTasks(runtime, work)).map((task) => task.state),
      runCount: listRuns(runtime, work).filter((run) => run.executionTaskId !== null).length,
      workItem: getWorkItem(runtime, work),
    };
    console.log(JSON.stringify(CapacityRefillSchema.parse({ afterFirst, afterSecond })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 8. Ineligible and stale exact execution refusals are durably read-only.
// ---------------------------------------------------------------------------

const exactRejectionScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    await seedSignedFixture(runtime, repositoryRoot);
    const work = getWorkItemId(runtime);
    const tasks = await listExecutionTasks(runtime, work);
    const ineligible = await refusedAsync(async () => {
      await startExactExecutionTask(runtime, work, tasks[1]?.id ?? tasks[0]!.id);
    });
    if (!ineligible.refused) throw new Error("ineligible task observed as eligible");
    writeFileSync(join(repositoryRoot, "AGENTS.md"), "# changed after signoff\n");
    const stale = await refusedAsync(async () => {
      await startExactExecutionTask(runtime, work, tasks[0]!.id);
    });
    if (!stale.refused) throw new Error("stale task observed as eligible");
    console.log(JSON.stringify(ExactRejectionSchema.parse({
      ineligibleMessage: ineligible.message,
      staleMessage: stale.message,
      taskStates: (await listExecutionTasks(runtime, work)).map((task) => task.state),
      runCount: listRuns(runtime, work).filter((run) => run.executionTaskId !== null).length,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 9. R04: QA repair is bound to the exact failed reviewer assessment.
// ---------------------------------------------------------------------------

const qaRepairScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const plan = requireArg(args, 3);
  const criterion = requireArg(args, 4);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot, { planMarkdown: plan });
    const first = await startEligibleTask(runtime);
    if (first === null || first.run.role !== "BUILDER") throw new Error("initial builder not admitted");
    await executePostSignoffRun(runtime, first.run, first.task, first.approval);
    const currentTask = (await listExecutionTasks(runtime, work.id))[0];
    if (currentTask === undefined) throw new Error("signed task missing");
    const reviewerRun = await continuationForRunningTask(runtime, getWorkItem(runtime, work.id), currentTask, approval);
    if (reviewerRun === null || reviewerRun.role !== "REVIEWER") throw new Error("initial reviewer not admitted");
    await executePostSignoffRun(runtime, reviewerRun, currentTask, approval);
    if (getWorkItem(runtime, work.id).stage !== "AWAITING_ACCEPTANCE") throw new Error("initial candidate did not open QA");
    const history = loadCandidateReviewEvents(database, approval.id);
    const opened = history[0];
    if (opened === undefined || opened.event.tag !== "OPENED") throw new Error("QA opening event missing");
    const originalEvents = listRunEvents(runtime, reviewerRun.id);
    const member = originalEvents.find((value) => value.event.tag === "CANDIDATE_RECORDED");
    const independentEvidence = originalEvents.find((value) => value.event.tag === "REVIEW_PASSED");
    if (
      member === undefined ||
      independentEvidence === undefined ||
      independentEvidence.event.tag !== "REVIEW_PASSED" ||
      independentEvidence.event.evidence.length === 0
    ) throw new Error("initial candidate proof missing");
    const report = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(),
      approvalId: approval.id,
      sequence: 2,
      occurredAt: "2026-11-11T04:00:00.000Z",
      actor: "legacy human",
      event: {
        tag: "REPORT",
        candidateHash: opened.event.candidateHash,
        taskId: currentTask.id,
        candidateEventId: member.id,
        acceptanceRefs: [criterion],
        expected: "fixed behavior",
        observed: "candidate behavior",
        reproduction: "inspect signed target",
        impact: "signed criterion",
        evidence: [independentEvidence.id],
      },
    });
    storeCandidateReviewEvent(database, report);
    const initiated = await settleCandidateVerification(runtime, work.id, approval.id, 2, () => false);
    const request = loadCandidateReviewEvents(database, approval.id).at(-1);
    if (
      !initiated ||
      request === undefined ||
      request.event.tag !== "QA_REVIEW_REQUESTED" ||
      request.event.findingIds?.[0] !== report.id
    ) throw new Error("production QA admission failed");
    await driveExecutionFixture(runtime);
    const runs = listRuns(runtime, work.id).filter((value) => value.executionTaskId === currentTask.id);
    const events = runs.flatMap((value) => listRunEvents(runtime, value.id));
    const qaHistory = loadCandidateReviewEvents(database, approval.id);
    const failed = events.find((value) =>
      value.event.tag === "REVIEW_FAILED" &&
      value.event.qaAssessments?.some(
        (assessment) => assessment.findingId === report.id && assessment.verdict === "FAIL_REPAIRABLE" && assessment.evidence.length > 0,
      ) === true,
    );
    const validation = events.find((value) =>
      value.runId === failed?.runId && value.event.tag === "VALIDATION_FAILED" && value.event.stage === "V4",
    );
    const repair = runs.find((value) => value.role === "REMEDIATOR");
    const finalReview = runs.at(-1);
    const fixed = events.find((value) =>
      value.runId === finalReview?.id &&
      value.event.tag === "REVIEW_PASSED" &&
      value.event.qaAssessments?.some(
        (assessment) => assessment.findingId === report.id && assessment.verdict === "SATISFIED" && assessment.evidence.length > 0,
      ) === true,
    );
    const final = getWorkItem(runtime, work.id);
    console.log(JSON.stringify(QaRepairSchema.parse({
      roles: runs.map((value) => value.role),
      failed: failed !== undefined,
      exactRepair: validation !== undefined && repair?.triggerEventId === validation.id,
      exactRequest: repair !== undefined && linkedSubmission(repair, runs, events, qaHistory) === request.id,
      positive: fixed !== undefined,
      history: qaHistory.map((value) => value.event.tag),
      final: { stage: final.stage, status: final.status, outcome: final.outcome },
    })));
  } finally {
    database.close();
  }
};

const retainedRetestContextScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const plan = requireArg(args, 3);
  const criterion = requireArg(args, 4);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot, { planMarkdown: plan });
    const first = await startEligibleTask(runtime);
    if (first?.run.role !== "BUILDER") throw new Error("initial builder not admitted");
    await executePostSignoffRun(runtime, first.run, first.task, first.approval);
    const task = (await listExecutionTasks(runtime, work.id))[0];
    if (task === undefined) throw new Error("signed task missing");
    const originalReviewer = await continuationForRunningTask(runtime, getWorkItem(runtime, work.id), task, approval);
    if (originalReviewer?.role !== "REVIEWER") throw new Error("initial reviewer not admitted");
    await executePostSignoffRun(runtime, originalReviewer, task, approval);
    const opened = loadCandidateReviewEvents(database, approval.id)[0];
    const reviewerEvents = listRunEvents(runtime, originalReviewer.id);
    const member = reviewerEvents.find((entry) => entry.event.tag === "CANDIDATE_RECORDED");
    const evidence = reviewerEvents.find((entry) => entry.event.tag === "REVIEW_PASSED");
    if (opened?.event.tag !== "OPENED" || member === undefined || evidence === undefined)
      throw new Error(`initial candidate proof missing: ${JSON.stringify({ opened: opened?.event.tag,
        events: reviewerEvents.map((entry) => entry.event.tag), role: originalReviewer.role,
        status: getRun(runtime, originalReviewer.id).status, stage: getWorkItem(runtime, work.id).stage })}`);
    const report = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(), approvalId: approval.id, sequence: 2,
      occurredAt: "2026-11-11T04:00:00.000Z", actor: "legacy human",
      event: { tag: "REPORT", candidateHash: opened.event.candidateHash, taskId: task.id,
        candidateEventId: member.id, acceptanceRefs: [criterion], expected: "fixed behavior",
        observed: "candidate behavior", reproduction: "inspect signed target", impact: "signed criterion",
        evidence: [evidence.id] },
    });
    storeCandidateReviewEvent(database, report);
    const submitted = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(), approvalId: approval.id, sequence: 3,
      occurredAt: "2026-11-11T04:01:00.000Z", actor: "legacy human",
      event: { tag: "SUBMIT", candidateHash: opened.event.candidateHash, findingIds: [report.id] },
    });
    storeCandidateReviewEvent(database, submitted);
    for (let pass = 0; pass < 5; pass += 1) {
      if (loadCandidateReviewEvents(database, approval.id).some((entry) => entry.event.tag === "REVIEW_COMPLETED")) break;
      await runCoordinatorTick(runtime);
      await waitForExecutionDrains(runtime);
    }
    const corrected = loadCandidateReviewEvents(database, approval.id).findLast((entry) => entry.event.tag === "REVIEW_COMPLETED");
    if (corrected?.event.tag !== "REVIEW_COMPLETED") throw new Error("submitted correction did not complete");
    const correctedEventId = corrected.event.candidateEventId;
    const retest = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(), approvalId: approval.id, sequence: corrected.sequence + 1,
      occurredAt: "2026-11-11T04:02:00.000Z", actor: "legacy human",
      event: { tag: "RETEST_FAILED", candidateHash: corrected.event.candidateHash,
        findingId: report.id, observed: "failure remains after correction",
        rationale: "independent retest reproduced the signed criterion failure", evidence: [evidence.id] },
    });
    storeCandidateReviewEvent(database, retest);
    const resubmitted = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(), approvalId: approval.id, sequence: retest.sequence + 1,
      occurredAt: "2026-11-11T04:03:00.000Z", actor: "legacy human",
      event: { tag: "SUBMIT", candidateHash: corrected.event.candidateHash, findingIds: [report.id] },
    });
    storeCandidateReviewEvent(database, resubmitted);
    await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    const linked = listRuns(runtime, work.id).findLast((run) =>
      run.role === "REVIEWER" && run.executionTaskId === task.id && run.triggerEventId === correctedEventId);
    if (linked === undefined) throw new Error("resubmitted reviewer not admitted");
    const currentTask = (await listExecutionTasks(runtime, work.id))[0];
    if (currentTask === undefined) throw new Error("signed task disappeared");
    const context = await approvalContextForRun(runtime, approval, currentTask, linked);
    const repeated = await approvalContextForRun(runtime, approval, currentTask, linked);
    const beforeRefusal = loadCandidateReviewEvents(database, approval.id).map((entry) => entry.id);
    let foreignTriggerRefused = false;
    try {
      await approvalContext(runtime, approval, currentTask, "REVIEWER", {
        submissionId: resubmitted.id, triggerEventId: member.id,
      });
    } catch (error) {
      foreignTriggerRefused = messageOf(error).includes("outside the exact submission lineage");
    }
    const refusalNoEffect = JSON.stringify(beforeRefusal) === JSON.stringify(
      loadCandidateReviewEvents(database, approval.id).map((entry) => entry.id),
    );
    const restarted = openRuntime(repositoryRoot, stateRoot, binary);
    let restartHash: string;
    try {
      const restartedTask = (await listExecutionTasks(restarted.runtime, work.id))[0];
      if (restartedTask === undefined) throw new Error("restarted signed task missing");
      restartHash = (await approvalContextForRun(
        restarted.runtime, approval, restartedTask, getRun(restarted.runtime, linked.id),
      )).contextHash;
    } finally {
      restarted.database.close();
    }
    console.log(JSON.stringify({
      inputTags: context.qa?.events.map((entry) => entry.event.tag) ?? [],
      inputIds: context.qa?.events.map((entry) => entry.id) ?? [],
      expectedIds: [resubmitted.id, report.id, retest.id],
      originalSubmissionExcluded: !context.qa?.events.some((entry) => entry.id === submitted.id),
      exactTrigger: context.qa?.triggerEventId === correctedEventId,
      storedHash: linked.contextHash, reconstructedHash: context.contextHash,
      repeatHash: repeated.contextHash, restartHash, foreignTriggerRefused, refusalNoEffect,
    }));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 10. Full signed execution: BUILDER, one REMEDIATOR, final V0-V7 REVIEWER.
// ---------------------------------------------------------------------------

const executionV0V7Scenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const tick = await driveExecutionFixture(runtime);
    const workItem = getWorkItem(runtime, work.id);
    const tasks = await listExecutionTasks(runtime, work.id);
    const runs = listRuns(runtime, work.id).filter((run) => run.executionTaskId !== null);
    const runEvents = Object.fromEntries(runs.map((run) => [run.id, listRunEvents(runtime, run.id)])) as Record<string, readonly RunEvent[]>;
    const finalReviewer = [...runs].reverse().find((run) => run.role === "REVIEWER");
    const finalEvents = finalReviewer === undefined ? [] : runEvents[finalReviewer.id] ?? [];
    const recorded = finalEvents.find((event) => event.event.tag === "CANDIDATE_RECORDED");
    const passes = recorded?.event.tag === "CANDIDATE_RECORDED"
      ? recorded.event.validationEventIds.map((id) => {
          const payload = finalEvents.find((event) => event.id === id)?.event;
          return payload !== undefined &&
            (payload.tag === "VALIDATION_PASSED" || payload.tag === "VALIDATION_FAILED")
            ? payload.stage
            : "MISSING";
        })
      : [];
    const candidateTrigger = finalReviewer?.triggerEventId ?? null;
    const reviewPassIndex = finalEvents.findIndex((event) => event.event.tag === "REVIEW_PASSED");
    const v4Index = finalEvents.findIndex((event) =>
      event.event.tag === "VALIDATION_PASSED" && event.event.stage === "V4",
    );
    const architectureGatePasses = finalEvents.filter((event) =>
      event.event.tag === "GATE_PASSED" && event.event.gateId === "architecture",
    ).length;
    const providerDiagnostics = runs.flatMap((run) =>
      (runEvents[run.id] ?? [])
        .filter((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED")
        .flatMap((event) =>
          event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
            ? event.event.evidence
                .filter((ref) => ref.relativePath.endsWith("/diagnostic.json"))
                .map((ref) => ProviderDiagnosticRecordSchema.parse(
                  JSON.parse(new TextDecoder().decode(
                    readRunEvidenceBytes(runtime.stateRoot, run.id, ref.relativePath),
                  )) as unknown,
                ))
            : [],
        ),
    );
    const diagnosticsBeforeProviderEvents = runs.every((run) => {
      const events = runEvents[run.id] ?? [];
      const diagnosticIndex = events.findIndex((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED");
      const providerEventIndex = events.findIndex((event) =>
        ["AGENT_MESSAGE_FINAL", "REVIEW_PASSED", "REVIEW_FAILED", "TASK_ALREADY_SATISFIED", "STAGE_BLOCKED"].includes(event.event.tag),
      );
      return diagnosticIndex >= 0 && providerEventIndex >= 0 && diagnosticIndex < providerEventIndex;
    });
    const history = await observeCandidateReviewEvents(runtime, work.id, approval.id);
    const opening = history[0];
    if (opening === undefined || opening.event.tag !== "OPENED") throw new Error("candidate opening missing");
    const hash = opening.event.candidateHash;
    const final = getWorkItem(runtime, work.id);
    const finalApproval = await observeCurrentApproval(runtime, work.id);
    const finalHistory = await observeCandidateReviewEvents(runtime, work.id, approval.id);
    const verification = finalHistory.find((value) => value.event.tag === "VERIFIED");
    const beforeRepeat = listRuns(runtime, work.id).map((run) => run.id);
    await driveExecutionFixture(runtime);
    const afterRepeat = listRuns(runtime, work.id).map((run) => run.id);
    const acceptance = {
      final: final.stage,
      finalOutcome: final.outcome ?? "",
      verifiedActor: verification === undefined ? null : verification.actor,
      verifiedHash: verification?.event.tag === "VERIFIED" ? verification.event.candidateHash : null,
      expectedHash: hash,
      finalApproval: finalApproval?.id === approval.id,
      history: finalHistory.map((value) => value.event.tag),
      noReplay: JSON.stringify(beforeRepeat) === JSON.stringify(afterRepeat),
    };
    console.log(JSON.stringify(ExecutionV0V7Schema.parse({
      acceptance,
      tick,
      workItem,
      taskState: tasks[0]?.state ?? "",
      roles: runs.map((run) => run.role),
      candidateTrigger,
      recordedCandidate: recorded?.event.tag === "CANDIDATE_RECORDED" ? recorded.event.candidateStateEventId : null,
      passes,
      reviewPassBeforeV4: reviewPassIndex >= 0 && reviewPassIndex < v4Index,
      architectureGatePasses,
      providerDiagnostics,
      diagnosticsBeforeProviderEvents,
      remediationCount: runs.filter((run) => run.role === "REMEDIATOR").length,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 11. Signed BUILDER checkpoints continue the same Run/provider session.
// ---------------------------------------------------------------------------

const checkpointScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    // One real admission pass and its execution drain prove the signed
    // BUILDER checkpoint chain and the continued provider session. The released
    // candidate fixture supplies the QA-held AWAITING_ACCEPTANCE owner that the
    // case observes; no later coordinator pass settles Acceptance here.
    await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    await seedCandidateFixture(runtime, work, approval, { repositoryRoot });
    const runs = listRuns(runtime, work.id).filter((run) => run.executionTaskId !== null);
    const builder = runs.find((run) => run.role === "BUILDER");
    if (builder === undefined) throw new Error("missing builder run");
    const events = listRunEvents(runtime, builder.id);
    const diagnostics = events
      .filter((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED")
      .flatMap((event) =>
        event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
          ? event.event.evidence
              .filter((ref) => ref.relativePath.endsWith("/diagnostic.json"))
              .map((ref) => ProviderDiagnosticRecordSchema.parse(
                JSON.parse(new TextDecoder().decode(
                  readRunEvidenceBytes(runtime.stateRoot, builder.id, ref.relativePath),
                )) as unknown,
              ))
          : [],
      );
    console.log(JSON.stringify(CheckpointSchema.parse({
      workItem: getWorkItem(runtime, work.id),
      builder: { id: builder.id, status: builder.status, providerSessionId: builder.providerSessionId },
      eventTags: events.map((event) => event.event.tag),
      checkpointGateIds: events
        .filter((event) => event.event.tag === "GATE_CHECKPOINT_REQUESTED" || event.event.tag === "GATE_PASSED")
        .map((event) => "gateId" in event.event ? event.event.gateId : null),
      diagnosticSessions: diagnostics.map((record) => record.providerSessionId),
      diagnosticPrompts: diagnostics.map((record) => record.promptId),
      returnedEvidence: events.filter((event) => event.event.tag === "AGENT_MESSAGE_FINAL").flatMap((event) =>
        event.event.tag === "AGENT_MESSAGE_FINAL" ? event.event.evidence : [],
      ),
      checkpointEvidence: events.filter((event) => event.event.tag === "GATE_PASSED").flatMap((event) =>
        event.event.tag === "GATE_PASSED" ? event.event.evidence : [],
      ),
      evidenceReadback: events
        .filter((event) => event.event.tag === "AGENT_MESSAGE_FINAL")
        .flatMap((event) => event.event.tag === "AGENT_MESSAGE_FINAL" ? event.event.evidence : [])
        .every((ref) => sha256(readEvidenceRef(runtime, builder.id, ref)) === ref.sha256),
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 12. EV-T03/04/05: missing productive evidence is refused at admission.
// ---------------------------------------------------------------------------

const missingEvidenceScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const scenario = requireArg(args, 3);
  const role = scenario.split("-")[0] ?? scenario;
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    await seedSignedFixture(runtime, repositoryRoot);
    await driveExecutionFixture(runtime);
    const work = getWorkItemId(runtime);
    const allRuns = listRuns(runtime, work);
    const selected = allRuns.filter((run) => run.role === role);
    if (selected.length === 0) {
      throw new Error("Expected execution role was not reached: " + JSON.stringify(
        allRuns.filter((run) => run.executionTaskId !== null).map((run) => ({
          role: run.role,
          status: run.status,
          classification: run.terminalClassification,
          events: listRunEvents(runtime, run.id).map((event) => event.event),
        })),
      ));
    }
    const results = selected.map((run) => {
      const events = listRunEvents(runtime, run.id);
      const failure = events.findLast((value) =>
        value.event.tag === "PROVIDER_FAILED" || value.event.tag === "PRODUCTIVE_INVOCATION_FAILED",
      )?.event;
      const verdict = events.findLast((value) =>
        value.event.tag === "REVIEW_PASSED" || value.event.tag === "REVIEW_FAILED",
      )?.event ?? null;
      const diag = events
        .flatMap((value) => value.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" ? value.event.evidence : [])
        .findLast((ref) => ref.relativePath.endsWith("/diagnostic.json"));
      const diagnostic = diag === undefined
        ? null
        : JSON.parse(new TextDecoder().decode(readEvidenceRef(runtime, run.id, diag))) as unknown;
      return {
        id: run.id,
        status: run.status,
        classification: run.terminalClassification ?? "",
        failure: failure === undefined
          ? { tag: "", detail: "" }
          : failure,
        diagnostic,
        verdict,
        effects: events
          .filter((value) =>
            ["AGENT_MESSAGE_FINAL", "GATE_CHECKPOINT_REQUESTED", "TASK_ALREADY_SATISFIED",
              "REVIEW_PASSED", "REVIEW_FAILED", "CANDIDATE_RECORDED", "CANDIDATE_STATE_RECORDED"].includes(value.event.tag) ||
            (value.event.tag === "OBSERVATION_RECORDED" && value.event.title === "unoffered"),
          )
          .map((value) => value.event.tag),
      };
    });
    if (results.some((result) => result.failure.tag === "")) {
      throw new Error("missing controlling provider failure evidence");
    }
    console.log(JSON.stringify(MissingEvidenceSchema.parse({
      results,
      task: (await listExecutionTasks(runtime, work))[0]?.state ?? "",
      work: getWorkItem(runtime, work),
      active: runtime.activeProviders.size + runtime.activeProviderDrains.size,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 13. EV-T04/06: late evidence faults refuse settlement at confirmation.
// ---------------------------------------------------------------------------

const lateEvidenceScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const role = requireArg(args, 3) as "STAGE" | "BUILDER" | "REVIEWER" | "REMEDIATOR";
  const mode = requireArg(args, 4);
  const kind = requireArg(args, 5) as "sqlite" | "missing" | "corrupt" | "nonregular" | "unreadable";
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const fault = installEvidenceConfirmationFault(runtime, { role, kind, lookup: 5 });
    await driveExecutionFixture(runtime);
    const injected = fault.observed();
    if (injected === null) throw new Error("Late evidence injection never reached final confirmation");
    const failed = getRun(runtime, injected.runId);
    const events = listRunEvents(runtime, failed.id);
    const failure = events.findLast((value) =>
      value.event.tag === "PRODUCTIVE_INVOCATION_FAILED" || value.event.tag === "PROVIDER_FAILED",
    )?.event ?? null;
    const task = (await listExecutionTasks(runtime, work.id))[0];
    if (task === undefined) throw new Error("signed task missing");
    const result = {
      injected,
      run: failed,
      task,
      work: getWorkItem(runtime, work.id),
      failure,
      active: runtime.activeProviders.has(failed.id) || runtime.activeProviderDrains.has(failed.id),
      effects: events
        .filter((value) =>
          ["AGENT_MESSAGE_FINAL", "GATE_CHECKPOINT_REQUESTED", "TASK_ALREADY_SATISFIED", "REVIEW_PASSED",
            "REVIEW_FAILED", "CANDIDATE_STATE_RECORDED", "CANDIDATE_RECORDED", "STAGE_BLOCKED"].includes(value.event.tag),
        )
        .map((value) => value.event.tag),
    };
    let recovery: unknown = null;
    if (mode === "noop") {
      // Restore the exact bytes removed by the fixture, then use the real
      // eligibility and Resume commands; the failed Run is never replayed.
      fault.restore();
      const eligible = await observeExecutionTaskActionEligibility(
        runtime, work.id, task.id, "RESUME", approval.id, failed.id, events.at(-1)?.sequence ?? 0,
      );
      await resumeWorkItem(runtime, work.id, task.id, { approvalId: approval.id, runId: failed.id });
      await driveExecutionFixture(runtime);
      const latest = listRuns(runtime, work.id).filter((run) => run.executionTaskId === task.id).at(-1);
      if (latest === undefined) throw new Error("Resume did not admit a successor Run");
      const later = listRunEvents(runtime, latest.id);
      recovery = {
        eligible: eligible.id === task.id,
        newRun: latest.id !== failed.id,
        classification: latest.terminalClassification,
        task: (await listExecutionTasks(runtime, work.id))[0]?.state ?? "",
        work: getWorkItem(runtime, work.id),
        preserved: JSON.stringify(events) === JSON.stringify(listRunEvents(runtime, failed.id)),
        noops: later.filter((event) => event.event.tag === "TASK_ALREADY_SATISFIED").length,
      };
    }
    console.log(JSON.stringify(LateEvidenceSchema.parse({ ...result, recovery })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 14. Unsigned checkpoint is refused before any gate executes.
// ---------------------------------------------------------------------------

const unsignedCheckpointScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work } = await seedSignedFixture(runtime, repositoryRoot);
    const tasks = await listExecutionTasks(runtime, work.id);
    const started = await startExactExecutionTask(runtime, work.id, tasks[0]!.id);
    await executePostSignoffRun(runtime, started.run, started.task, started.approval);
    const current = listRuns(runtime, work.id).find((run) => run.id === started.run.id);
    if (current === undefined) throw new Error("missing builder run");
    const events = listRunEvents(runtime, current.id);
    console.log(JSON.stringify(UnsignedCheckpointSchema.parse({
      run: { status: current.status, terminalClassification: current.terminalClassification },
      tags: events.map((event) => event.event.tag),
      checkpointResults: events.filter((event) =>
        event.event.tag === "GATE_PASSED" || event.event.tag === "GATE_FAILED",
      ).length,
      providerFailure: events.find((event) => event.event.tag === "PROVIDER_FAILED")?.event ?? null,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 15. A failed signed checkpoint continues only to an explicit block.
// ---------------------------------------------------------------------------

const failedCheckpointScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    await seedSignedFixture(runtime, repositoryRoot);
    await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    const runs = listRuns(runtime, getWorkItemId(runtime)).filter((run) => run.executionTaskId !== null);
    const builder = runs.find((run) => run.role === "BUILDER");
    if (builder === undefined) throw new Error("missing builder run");
    const events = listRunEvents(runtime, builder.id);
    const diagnostics = events
      .filter((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED")
      .flatMap((event) =>
        event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
          ? event.event.evidence
              .filter((ref) => ref.relativePath.endsWith("/diagnostic.json"))
              .map((ref) => ProviderDiagnosticRecordSchema.parse(
                JSON.parse(new TextDecoder().decode(
                  readRunEvidenceBytes(runtime.stateRoot, builder.id, ref.relativePath),
                )) as unknown,
              ))
          : [],
      );
    console.log(JSON.stringify(FailedCheckpointSchema.parse({
      workItem: getWorkItem(runtime, getWorkItemId(runtime)),
      builder: { status: builder.status, terminalClassification: builder.terminalClassification },
      tags: events.map((event) => event.event.tag),
      sessions: diagnostics.map((record) => record.providerSessionId),
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 16. Out-of-scope checkpoint diff is refused before the gate executes.
// ---------------------------------------------------------------------------

const checkpointScopeScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    await seedSignedFixture(runtime, repositoryRoot);
    await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    const work = getWorkItemId(runtime);
    const events = listRuns(runtime, work)
      .filter((run) => run.executionTaskId !== null)
      .flatMap((run) => listRunEvents(runtime, run.id));
    console.log(JSON.stringify(CheckpointScopeSchema.parse({
      workItem: getWorkItem(runtime, work),
      gateResults: events.filter((event) =>
        event.event.tag === "GATE_PASSED" || event.event.tag === "GATE_FAILED",
      ).length,
      v2Failures: events
        .filter((event) => event.event.tag === "VALIDATION_FAILED" && event.event.stage === "V2")
        .map((event) => event.event),
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 17. Failed V5 governance fitness is classified as GOVERNANCE_BREACH.
// ---------------------------------------------------------------------------

const governanceBreachScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    await seedSignedFixture(runtime, repositoryRoot);
    await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    const failures = listRuns(runtime, getWorkItemId(runtime))
      .filter((run) => run.executionTaskId !== null)
      .flatMap((run) => listRunEvents(runtime, run.id))
      .filter((event) => event.event.tag === "VALIDATION_FAILED" && event.event.stage === "V5")
      .map((event) => event.event);
    console.log(JSON.stringify(GovernanceBreachSchema.parse({ failures })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 18. V6 reviewer-proven bloat is classified and reduced exactly once.
// ---------------------------------------------------------------------------

const changeBloatScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    await seedSignedFixture(runtime, repositoryRoot);
    await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    const work = getWorkItemId(runtime);
    const runs = listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
    const events = runs.flatMap((run) => listRunEvents(runtime, run.id));
    console.log(JSON.stringify(ChangeBloatSchema.parse({
      workItem: getWorkItem(runtime, work),
      task: (await listExecutionTasks(runtime, work))[0] ?? { state: "" },
      roles: runs.map((run) => run.role),
      v6Bloat: events
        .filter((event) =>
          event.event.tag === "VALIDATION_FAILED" &&
          event.event.stage === "V6" &&
          event.event.classification === "CHANGE_BLOAT",
        )
        .map((event) => event.event),
      v6Passes: events.filter((event) =>
        event.event.tag === "VALIDATION_PASSED" && event.event.stage === "V6",
      ).length,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 19. A repeated semantic failure blocks instead of launching a 2nd repairer.
// ---------------------------------------------------------------------------

const repairExhaustionScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work } = await seedSignedFixture(runtime, repositoryRoot);
    await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    const runs = listRuns(runtime, work.id).filter((run) => run.executionTaskId !== null);
    console.log(JSON.stringify(RepairExhaustionSchema.parse({
      workItem: getWorkItem(runtime, work.id),
      taskState: (await listExecutionTasks(runtime, work.id))[0]?.state ?? "",
      roles: runs.map((run) => run.role),
      remediators: runs.filter((run) => run.role === "REMEDIATOR").length,
      reviewFailures: runs
        .filter((run) => run.role === "REVIEWER")
        .flatMap((run) => listRunEvents(runtime, run.id))
        .filter((event) =>
          event.event.tag === "VALIDATION_FAILED" &&
          event.event.classification === "REVIEW_FAILURE",
        ).length,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 20/21. Task-local operational loss replaces one Run, then blocks the second.
// ---------------------------------------------------------------------------

const insertOperationalRun = (
  runtime: CoordinatorRuntime,
  work: WorkItemId,
  taskId: ExecutionTaskId,
  approval: Approval,
  id: string,
  attempt: number,
  status: string,
  hash: string,
  stamp: string,
): void => {
  runtime.database.query(
    "INSERT INTO runs VALUES (?1,?2,?3,'EXECUTION','UNATTENDED','BUILDER',NULL,?4,?5,?6,?7,NULL,'PROVIDER_FAILURE',?8,?8)",
  ).run(id, work, taskId, status, attempt, approval.baselineCommit, hash, stamp);
};

const operationalReplaceScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const task = (await listExecutionTasks(runtime, work.id))[0];
    if (task === undefined) throw new Error("signed task missing");
    runtime.database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(task.id);
    insertOperationalRun(
      runtime, work.id, task.id, approval,
      "run_22222222-2222-4222-8222-222222222222", 1, "FAILED",
      `sha256:${"b".repeat(64)}`, "2026-11-11T04:05:00.000Z",
    );
    await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    const runs = listRuns(runtime, work.id).filter((run) => run.executionTaskId === task.id);
    const output = OperationalReplaceSchema.parse({
      sameActionKey: runs[0]?.role === runs[1]?.role && runs[0]?.triggerEventId === runs[1]?.triggerEventId,
      firstTwoRoles: runs.slice(0, 2).map((run) => run.role),
      final: getWorkItem(runtime, work.id),
    });
    console.log(JSON.stringify(output));
  } finally {
    database.close();
  }
};


const operationalBlockScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const task = (await listExecutionTasks(runtime, work.id))[0];
    if (task === undefined) throw new Error("signed task missing");
    runtime.database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(task.id);
    const hash = `sha256:${"c".repeat(64)}`;
    const stamp = "2026-11-11T04:05:00.000Z";
    for (const [index, id] of [
      "run_33333333-3333-4333-8333-333333333333",
      "run_44444444-4444-4444-8444-444444444444",
    ].entries()) {
      insertOperationalRun(runtime, work.id, task.id, approval, id, index + 1, "FAILED", hash, stamp);
    }
    const tick = await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    console.log(JSON.stringify(OperationalBlockSchema.parse({
      tick,
      workItem: getWorkItem(runtime, work.id),
      taskState: (await listExecutionTasks(runtime, work.id))[0]?.state ?? "",
      runCount: listRuns(runtime, work.id).filter((run) => run.executionTaskId === task.id).length,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 22. Cancellation blocks execution; explicit Resume returns only the task.
// ---------------------------------------------------------------------------

const cancelResumeScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const task = (await listExecutionTasks(runtime, work.id))[0];
    if (task === undefined) throw new Error("signed task missing");
    runtime.database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(task.id);
    const run = "run_55555555-5555-4555-8555-555555555555";
    const hash = `sha256:${"d".repeat(64)}`;
    const stamp = "2026-11-11T04:10:00.000Z";
    runtime.database.query(
      "INSERT INTO runs VALUES (?1,?2,?3,'EXECUTION','UNATTENDED','BUILDER',NULL,'RUNNING',1,?4,?5,NULL,NULL,?6,NULL)",
    ).run(run, work.id, task.id, approval.baselineCommit, hash, stamp);
    const unownedRejected = (await refusedAsync(async () => {
      await cancelRun(runtime, run);
    })).refused;
    if (!unownedRejected || getRun(runtime, run).status !== "RUNNING") {
      throw new Error("unowned Run cancellation must fail without a durable change");
    }
    // Model an admitted, physically settled drive for this isolated transition.
    runtime.executionDrives.set(task.id, Promise.resolve());
    const cancelled = await cancelRun(runtime, run);
    runtime.executionDrives.delete(task.id);
    const afterCancel = {
      workItem: getWorkItem(runtime, work.id),
      task: (await listExecutionTasks(runtime, work.id))[0],
    };
    const eligible = await observeExecutionTaskActionEligibility(
      runtime, work.id, task.id, "RESUME", approval.id, run, 0,
    );
    if (eligible.id !== task.id) throw new Error("exact Resume observation did not resolve selected task");
    const resumed = await resumeWorkItem(runtime, work.id, task.id, { approvalId: approval.id, runId: run });
    const afterResume = {
      workItem: resumed,
      task: (await listExecutionTasks(runtime, work.id))[0],
      runs: listRuns(runtime, work.id).filter((value) => value.executionTaskId === task.id),
    };
    console.log(JSON.stringify(CancelResumeSchema.parse({ cancelled, afterCancel, afterResume })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 23. Cancelling one concurrent task leaves its sibling independently intact.
// ---------------------------------------------------------------------------

const cancelIsolationScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    await seedSignedFixture(runtime, repositoryRoot);
    await runCoordinatorTick(runtime);
    for (let attempt = 0; attempt < 1500 && runtime.activeProviders.size < 2; attempt += 1) {
      await Bun.sleep(10);
    }
    const work = getWorkItemId(runtime);
    const tasks = await listExecutionTasks(runtime, work);
    const runs = listRuns(runtime, work).filter((run) => run.executionTaskId !== null);
    const victim = runs.find((run) => run.executionTaskId === tasks[0]?.id);
    const sibling = runs.find((run) => run.executionTaskId === tasks[1]?.id);
    if (victim === undefined || sibling === undefined) throw new Error("both tasks must be admitted before Cancel");
    await cancelRun(runtime, victim.id);
    const afterCancel = {
      cancelled: getRun(runtime, victim.id).status,
      siblingStatus: getRun(runtime, sibling.id).status,
      taskStates: (await listExecutionTasks(runtime, work)).map((task) => task.state),
      siblingDrive: runtime.executionDrives.has(tasks[1]!.id),
    };
    releaseProvider(binary);
    await waitForExecutionDrains(runtime);
    const afterDrain = {
      cancelled: getRun(runtime, victim.id).status,
      sibling: getRun(runtime, sibling.id),
      taskStates: (await listExecutionTasks(runtime, work)).map((task) => task.state),
      workItem: getWorkItem(runtime, work),
    };
    console.log(JSON.stringify(CancelIsolationSchema.parse({ afterCancel, afterDrain })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 24. A task-local operational block does not affect an independent sibling.
// ---------------------------------------------------------------------------

const failureIsolationScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const tasks = await listExecutionTasks(runtime, work.id);
    const blockedTask = tasks[0];
    const siblingTask = tasks[1];
    if (blockedTask === undefined || siblingTask === undefined) throw new Error("two signed tasks required");
    const hash = `sha256:${"e".repeat(64)}`;
    const stamp = "2026-11-11T04:20:00.000Z";
    runtime.database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(blockedTask.id);
    for (const [index, id] of [
      "run_66666666-6666-4666-8666-666666666666",
      "run_77777777-7777-4777-8777-777777777777",
    ].entries()) {
      insertOperationalRun(runtime, work.id, blockedTask.id, approval, id, index + 1, "FAILED", hash, stamp);
    }
    runtime.database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(siblingTask.id);
    const siblingContext = await approvalContext(
      runtime, approval, { ...siblingTask, state: "RUNNING" }, "BUILDER",
    );
    const siblingRun = "run_88888888-8888-4888-8888-888888888888";
    runtime.database.query(
      "INSERT INTO runs VALUES (?1,?2,?3,'EXECUTION','UNATTENDED','BUILDER',NULL,'RUNNING',1,?4,?5,NULL,NULL,?6,NULL)",
    ).run(siblingRun, work.id, siblingTask.id, approval.baselineCommit, siblingContext.contextHash, stamp);
    const tick = await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    console.log(JSON.stringify(FailureIsolationSchema.parse({
      tick,
      siblingRun,
      taskIds: tasks.map((task) => task.id),
      taskStates: (await listExecutionTasks(runtime, work.id)).map((task) => task.state),
      sibling: getRun(runtime, siblingRun),
      siblingRunCount: listRuns(runtime, work.id).filter((run) => run.executionTaskId === siblingTask.id).length,
      blockedRunCount: listRuns(runtime, work.id).filter((run) => run.executionTaskId === blockedTask.id).length,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 25. Refill ordering prefers WorkItems with no admitted task.
// ---------------------------------------------------------------------------

const refillOrderScenario = async (): Promise<void> => {
  // Full canonical Approval rows: the ordering owner reads only identity, but
  // the fixtures must still satisfy the canonical Approval contract.
  const labels = ["approval_a", "approval_b", "approval_c"] as const;
  const idFor = (digit: number, prefix: "approval" | "work" | "artifact"): string =>
    `${prefix}_00000000-0000-4000-8000-${String(digit).padStart(12, "0")}`;
  const approvals = ApprovalSchema.array().parse(labels.map((_label, index) => {
    const digit = index + 1;
    return {
      id: idFor(digit, "approval"),
      workItemId: idFor(digit, "work"),
      baselineCommit: "a".repeat(40),
      packageHash: `sha256:${"b".repeat(64)}`,
      planArtifactRefId: idFor(digit, "artifact"),
      r3ArtifactRefId: idFor(digit, "artifact"),
      sourceSha256: `sha256:${"c".repeat(64)}`,
      approvedBy: "fixture",
      approvedAt: "2026-11-11T04:00:00.000Z",
    };
  }));
  const labelsById = new Map(approvals.map((approval, index) => [approval.id, labels[index]]));
  const labelFor = (approval: Approval): string => labelsById.get(approval.id) ?? approval.id;
  console.log(JSON.stringify(RefillOrderSchema.parse({
    none: refillApprovalOrder(approvals, new Set()).map(labelFor),
    secondAdmitted: refillApprovalOrder(approvals, new Set([approvals[1]!.workItemId])).map(labelFor),
    mixed: refillApprovalOrder(approvals, new Set([approvals[0]!.workItemId, approvals[2]!.workItemId])).map(labelFor),
  })));
};

// ---------------------------------------------------------------------------
// 26. U2-DEC06: an invalid controlling batch fails atomically at the boundary.
// ---------------------------------------------------------------------------

const settlementBatchScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const admission = await startEligibleTask(runtime);
    if (admission === null) throw new Error("no admitted valid predecessor");
    const run = admission.run;
    const task = (await canonicalTasksForApproval(runtime, approval))[0];
    if (task === undefined) throw new Error("signed task missing");
    if (
      run.role !== "BUILDER" || run.executionTaskId !== task.id ||
      run.baselineCommit !== approval.baselineCommit || run.status !== "RUNNING"
    ) throw new Error("valid admitted predecessor identity mismatch");
    const sortedRuns = (): string => JSON.stringify(
      listRuns(runtime, work.id)
        .filter((value) => value.id !== run.id)
        .sort((left, right) => left.id.localeCompare(right.id)),
    );
    const otherRunsBefore = sortedRuns();
    const qaBefore = JSON.stringify(await observeCandidateReviewEvents(runtime, work.id, approval.id));
    await executeMutatingRun(runtime, run, task, approval);
    const events = listRunEvents(runtime, run.id);
    const current = getRun(runtime, run.id);
    const taskAfter = (await canonicalTasksForApproval(runtime, approval))[0];
    const controlling = events
      .map((value) => value.event.tag)
      .filter((tag) => [
        "STAGE_BLOCKED", "TASK_ALREADY_SATISFIED", "GATE_CHECKPOINT_REQUESTED",
        "AGENT_MESSAGE_FINAL", "REVIEW_PASSED", "REVIEW_FAILED",
        "CANDIDATE_STATE_RECORDED", "CANDIDATE_RECORDED",
      ].includes(tag));
    const failures = events.flatMap((value) =>
      value.event.tag === "PRODUCTIVE_INVOCATION_FAILED"
        ? [{
            classification: value.event.classification,
            detail: value.event.detail.slice(0, 120),
          }]
        : [],
    );
    console.log(JSON.stringify(SettlementBatchSchema.parse({
      controlling,
      gates: events.filter((value) => value.event.tag === "GATE_PASSED" || value.event.tag === "GATE_FAILED").length,
      v4ToV7: events.filter((value) =>
        value.event.tag === "VALIDATION_PASSED" && ["V4", "V5", "V6", "V7"].includes(value.event.stage),
      ).length,
      failures,
      status: current.status,
      terminal: current.terminalClassification,
      taskState: taskAfter?.state ?? "",
      attempts: [run.attempt, current.attempt],
      otherRunsUnchanged: otherRunsBefore === sortedRuns(),
      humanDecisionsUnchanged: qaBefore === JSON.stringify(await observeCandidateReviewEvents(runtime, work.id, approval.id)),
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 27. U2-P06-GATE-FENCE: a real signed gate cannot enter before admission.
// ---------------------------------------------------------------------------

const gateFenceScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  const controlling = (value: RunEvent): boolean => [
    "VALIDATION_PASSED", "VALIDATION_FAILED", "GATE_PASSED", "GATE_FAILED",
    "REVIEW_PASSED", "REVIEW_FAILED", "CANDIDATE_RECORDED", "AGENT_MESSAGE_FINAL",
  ].includes(value.event.tag);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const task = (await canonicalTasksForApproval(runtime, approval))[0];
    if (task === undefined) throw new Error("signed task missing");
    const workItem = getWorkItem(runtime, work.id);
    setExecutionTaskState(database, task.id, "RUNNING");
    const running = (await canonicalTasksForApproval(runtime, approval))[0];
    if (running === undefined) throw new Error("running task missing");
    const builderContext = await approvalContext(runtime, approval, running, "BUILDER");
    const builder = createExecutionRun(
      runtime, workItem, running, approval, "BUILDER", null, builderContext.contextHash,
      await prepareExecutionBinding(runtime, workItem, running, approval, "BUILDER", false),
    );
    const patch = writeRunEvidence(
      runtime, builder.id, "candidate/patch.diff", new TextEncoder().encode("fixed\n"), "text/x-diff",
    );
    const candidateState = appendRunEvent(runtime, builder.id, {
      tag: "CANDIDATE_STATE_RECORDED", patch, changedPaths: ["src/target.ts"],
    });
    updateRun(runtime, builder.id, { status: "COMPLETED", endedAt: nowIsoDateTime() });
    const reviewerContext = await approvalContext(runtime, approval, running, "REVIEWER");
    const run = createExecutionRun(
      runtime, workItem, running, approval, "REVIEWER", candidateState.id, reviewerContext.contextHash,
      await prepareExecutionBinding(runtime, workItem, running, approval, "REVIEWER", false),
    );
    const workspace = workspaceForRun(runtime, run.id);
    await createFreshCheckout(repositoryRoot, workspace, approval.baselineCommit);
    const signed = (await signedManifestForClosure(
      runtime, approval, await verifyApprovalClosureBytes(runtime, approval),
    )).manifest;
    const preAbort = new AbortController();
    preAbort.abort();
    const pre = await runVerificationGate(workspace, signed, "test", runtime.environment, preAbort.signal);
    const preAbsent = !existsSync(join(workspace, "gate-entered"));
    const foreign = await refusedAsync(async () => {
      await runRequiredGates(runtime, run, approval, { ...running, gateIds: [] }, workspace, "V3");
    });
    const foreignTaskRefused = foreign.refused && foreign.message.includes("exact signed membership");
    const wrongWorkspace = await runRequiredGates(runtime, run, approval, running, repositoryRoot, "V3");
    const wrongWorkspaceRefused = Array.isArray(wrongWorkspace) &&
      wrongWorkspace[0]?.classification === "PRECONDITION_FAILED";
    const beforeEffects = !listRunEvents(runtime, run.id).some(controlling) &&
      !existsSync(join(workspace, "gate-entered")) && !existsSync(join(repositoryRoot, "gate-entered"));
    const pending = runRequiredGates(runtime, run, approval, running, workspace, "V3");
    const drive: Promise<void> = pending.then(() => undefined).finally(() => {
      runtime.executionDrives.delete(task.id);
    });
    runtime.executionDrives.set(task.id, drive);
    try {
      for (let attempt = 0; attempt < 300 && !existsSync(join(workspace, "gate-entered")); attempt += 1) {
        await Bun.sleep(20);
      }
      if (!existsSync(join(workspace, "gate-entered"))) throw new Error("actual signed gate did not enter");
      const observedCwd = readFileSync(join(workspace, "gate-entered"), "utf8").trim();
      const activeGate = runtime.executionGateAborts.get(run.id);
      if (activeGate === undefined) throw new Error("gate process has no Run cancellation owner");
      const cancelled = await cancelRun(runtime, run.id);
      const late = await pending;
      console.log(JSON.stringify(GateFenceSchema.parse({
        preCancelled: pre.cancelled,
        preAbsent,
        foreignTaskRefused,
        wrongWorkspaceRefused,
        beforeEffects,
        exactCwd: observedCwd === workspace,
        aborted: activeGate.signal.aborted,
        late,
        run: cancelled.status,
        task: (await canonicalTasksForApproval(runtime, approval))[0]?.state ?? "",
        work: getWorkItem(runtime, work.id).status,
        events: listRunEvents(runtime, run.id).filter(controlling).map((event) => event.event.tag),
        drained: !runtime.executionGateAborts.has(run.id),
        finished: existsSync(join(workspace, "gate-finished")),
      })));
    } finally {
      runtime.executionGateAborts.get(run.id)?.abort();
      await drive.catch(() => undefined);
    }
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 28. An actual failed signed gate settles atomically with its validation.
// ---------------------------------------------------------------------------

const gateSettlementScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const task = (await canonicalTasksForApproval(runtime, approval))[0];
    if (task === undefined) throw new Error("signed task missing");
    const run = withTransaction(database, () => {
      markTaskState(runtime, task.id, "RUNNING");
      return insertRun(runtime, {
        id: newRunId(), workItemId: work.id, executionTaskId: task.id,
        stage: "EXECUTION", mode: "UNATTENDED", role: "BUILDER", triggerEventId: null,
        status: "RUNNING", attempt: 1, baselineCommit: approval.baselineCommit,
        contextHash: sha256Text("gate settlement fixture"), providerSessionId: null,
        terminalClassification: null, startedAt: "2026-11-11T04:00:00.000Z", endedAt: null,
      });
    });
    const runningTask = (await canonicalTasksForApproval(runtime, approval))[0];
    if (runningTask === undefined) throw new Error("running task missing");
    const workspace = workspaceForRun(runtime, run.id);
    await createFreshCheckout(repositoryRoot, workspace, approval.baselineCommit);
    unlinkSync(join(workspace, "src", "target.ts"));
    const result = await runRequiredGates(runtime, run, approval, runningTask, workspace, "V3");
    if (result === null || !Array.isArray(result)) throw new Error("actual signed gate must fail");
    const [failure, preceding] = result;
    const before = listRunEvents(runtime, run.id);
    const rollback = (await refusedAsync(async () => {
      await reviewFailureReaction(runtime, run, approval, runningTask, failure, [
        ...preceding,
        {
          tag: "OBSERVATION_RECORDED", title: "rollback", detail: "missing evidence",
          evidence: [{ relativePath: "missing.json", sha256: sha256Text("absent"), mediaType: "application/json" }],
        },
      ]);
    })).refused;
    const afterRollback = listRunEvents(runtime, run.id);
    const rollbackRun = getRun(runtime, run.id).status;
    await reviewFailureReaction(runtime, run, approval, runningTask, failure, preceding);
    const final = getRun(runtime, run.id);
    console.log(JSON.stringify(GateSettlementSchema.parse({
      before: before.length,
      afterRollback: afterRollback.length,
      rollback,
      rollbackRun,
      status: final.status,
      classification: final.terminalClassification,
      task: (await canonicalTasksForApproval(runtime, approval))[0]?.state ?? "",
      events: listRunEvents(runtime, run.id).map((value) => value.event.tag),
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 29. Only the old Approval's active sibling Runs are retired atomically.
// ---------------------------------------------------------------------------

const retireSiblingsScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const tasks = await canonicalTasksForApproval(runtime, approval);
    const runs = withTransaction(database, () => tasks.map((task) => {
      markTaskState(runtime, task.id, "RUNNING");
      return insertRun(runtime, {
        id: newRunId(), workItemId: work.id, executionTaskId: task.id,
        stage: "EXECUTION", mode: "UNATTENDED", role: "BUILDER", triggerEventId: null,
        status: "RUNNING", attempt: 1, baselineCommit: approval.baselineCommit,
        contextHash: sha256Text("retirement fixture"), providerSessionId: null,
        terminalClassification: null, startedAt: "2026-11-11T04:00:00.000Z", endedAt: null,
      });
    }));
    const running = await canonicalTasksForApproval(runtime, approval);
    const first = runs[0];
    const second = runs[1];
    const firstRunning = running[0];
    const secondRunning = running[1];
    if (first === undefined || second === undefined || firstRunning === undefined || secondRunning === undefined) {
      throw new Error("two signed tasks required");
    }
    await reviewFailureReaction(
      runtime, first, approval, firstRunning, validationFailure("V2", "SCOPE_BREACH", "actual scope refusal"),
    );
    const states = runs.map((run) => getRun(runtime, run.id));
    await reviewFailureReaction(
      runtime, second, approval, secondRunning, validationFailure("V2", "SCOPE_BREACH", "late sibling result"),
    );
    console.log(JSON.stringify(RetireSiblingsSchema.parse({
      owner: getWorkItem(runtime, work.id).stage,
      tasks: loadTaskStatesForApproval(database, approval.id).map((row) => row[1] ?? ""),
      runs: states.map((run) => [run.status, run.terminalClassification]),
      events: runs.map((run) => listRunEvents(runtime, run.id).map((value) => value.event.tag)),
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 30. Aggregate block settles from transaction-local task states and rolls back.
// ---------------------------------------------------------------------------

const aggregateAtomicScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const tasks = await listExecutionTasks(runtime, work.id);
    const firstTask = tasks[0];
    const secondTask = tasks[1];
    if (firstTask === undefined || secondTask === undefined) throw new Error("two signed tasks required");
    const plan = await signedPlanBytes(runtime, approval);
    withTransaction(database, () => {
      markTaskState(runtime, firstTask.id, "BLOCKED");
      applyExecutionBlockDecision(runtime, approval, plan);
    });
    const first = getWorkItem(runtime, work.id).status;
    const probe = await refusedAsync(async () => {
      withTransaction(database, () => {
        markTaskState(runtime, secondTask.id, "BLOCKED");
        applyExecutionBlockDecision(runtime, approval, plan);
        throw new Error("rollback probe");
      });
    });
    if (!probe.refused || !probe.message.includes("rollback probe")) throw probe.error;
    const rolledBack = getWorkItem(runtime, work.id).status;
    const rollbackTask = (await listExecutionTasks(runtime, work.id))[1]?.state ?? "";
    withTransaction(database, () => {
      markTaskState(runtime, secondTask.id, "BLOCKED");
      applyExecutionBlockDecision(runtime, approval, plan);
    });
    console.log(JSON.stringify(AggregateAtomicSchema.parse({
      first,
      rolledBack,
      rollbackTask,
      final: getWorkItem(runtime, work.id).status,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 31. U2-P06-ATOMIC-SETTLEMENT: abort at the final lifecycle write.
// ---------------------------------------------------------------------------

const atomicSettlementScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const tasks = await canonicalTasksForApproval(runtime, approval);
    const runs = withTransaction(database, () => tasks.map((task) => {
      markTaskState(runtime, task.id, "RUNNING");
      return insertRun(runtime, {
        id: newRunId(), workItemId: work.id, executionTaskId: task.id, stage: "EXECUTION",
        mode: "UNATTENDED", role: "BUILDER", triggerEventId: null, status: "RUNNING",
        attempt: 1, baselineCommit: approval.baselineCommit,
        contextHash: sha256Text("atomic settlement fixture"), providerSessionId: null,
        terminalClassification: null, startedAt: "2026-11-11T04:00:00.000Z", endedAt: null,
      });
    }));
    const running = await canonicalTasksForApproval(runtime, approval);
    const first = runs[0];
    const second = runs[1];
    const firstRunning = running[0];
    const secondRunning = running[1];
    if (first === undefined || second === undefined || firstRunning === undefined || secondRunning === undefined) {
      throw new Error("two signed tasks required");
    }
    const snapshot = () => ({
      work: { status: getWorkItem(runtime, work.id).status, stage: getWorkItem(runtime, work.id).stage },
      tasks: loadTaskStatesForApproval(database, approval.id).map((row) => row[1] ?? ""),
      runs: runs.map((run) => [getRun(runtime, run.id).status, getRun(runtime, run.id).terminalClassification] as [string, string | null]),
      events: runs.map((run) => listRunEvents(runtime, run.id).map((value) => value.event.tag)),
      activeProviders: runtime.activeProviders.size,
      activeProviderDrains: runtime.activeProviderDrains.size,
    });
    const durableSnapshot = (): string => JSON.stringify({
      work: getWorkItem(runtime, work.id),
      tasks: loadTaskStatesForApproval(database, approval.id),
      runs: listRuns(runtime, work.id),
      events: listRuns(runtime, work.id).map((run) => listRunEvents(runtime, run.id)),
      approvals: loadApprovalsForWorkItem(database, work.id),
    });
    const before = snapshot();
    const durableBefore = durableSnapshot();
    // Abort the real controlling reaction at its final lifecycle write, after
    // the event, Run and sibling/task writes have been attempted.
    database.exec(
      "CREATE TEMP TRIGGER reject_atomic_settlement BEFORE UPDATE OF stage ON workItems WHEN NEW.stage = 'PLAN' BEGIN SELECT RAISE(ABORT, 'atomic settlement fault'); END;",
    );
    const rolledBack = (await refusedAsync(async () => {
      await reviewFailureReaction(
        runtime, first, approval, firstRunning,
        validationFailure("V2", "SCOPE_BREACH", "atomic owner failure"),
      );
    })).message.includes("atomic settlement fault");
    database.exec("DROP TRIGGER reject_atomic_settlement");
    const afterRollback = snapshot();
    const rollbackUnchanged = durableSnapshot() === durableBefore;
    await reviewFailureReaction(
      runtime, first, approval, firstRunning,
      validationFailure("V2", "SCOPE_BREACH", "atomic owner failure"),
    );
    const settled = snapshot();
    const historyBeforeLate = durableSnapshot();
    await reviewFailureReaction(
      runtime, second, approval, secondRunning,
      validationFailure("V2", "SCOPE_BREACH", "retired owner must refuse"),
    );
    const lateUnchanged = historyBeforeLate === durableSnapshot();
    console.log(JSON.stringify(AtomicSettlementSchema.parse({
      before, rolledBack, afterRollback, rollbackUnchanged, settled, lateUnchanged,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 32. An eligible sibling keeps the owner ACTIVE after a task-local block.
// ---------------------------------------------------------------------------

const activeMixedScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const tasks = await listExecutionTasks(runtime, work.id);
    const blockedTask = tasks[0];
    if (blockedTask === undefined) throw new Error("signed task missing");
    const hash = `sha256:${"f".repeat(64)}`;
    const stamp = "2026-11-11T04:40:00.000Z";
    runtime.database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(blockedTask.id);
    for (const [index, id] of [
      "run_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "run_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    ].entries()) {
      insertOperationalRun(runtime, work.id, blockedTask.id, approval, id, index + 1, "FAILED", hash, stamp);
    }
    const tick = await runCoordinatorTick(runtime);
    const afterBlock = {
      workItem: getWorkItem(runtime, work.id),
      taskStates: (await listExecutionTasks(runtime, work.id)).map((task) => `${task.id}:${task.state}`),
    };
    await waitForExecutionDrains(runtime);
    // With no independently progressable task left, the aggregate must block.
    const siblingTask = tasks[1];
    if (siblingTask === undefined) throw new Error("two signed tasks required");
    runtime.database.query("UPDATE executionTasks SET state='BLOCKED' WHERE id=?1").run(siblingTask.id);
    await setWorkItemExecutionBlocked(runtime, work.id);
    console.log(JSON.stringify(ActiveMixedSchema.parse({
      tick,
      afterBlock,
      taskIds: tasks.map((task) => task.id),
      afterDrain: getWorkItem(runtime, work.id),
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 33/34. Stale RUNNING link is tolerated; genuine continuation failures surface.
// ---------------------------------------------------------------------------

const staleRunningScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work } = await seedSignedFixture(runtime, repositoryRoot);
    const task = (await listExecutionTasks(runtime, work.id))[0];
    if (task === undefined) throw new Error("signed task missing");
    runtime.database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(task.id);
    updateWorkItemLifecycle(
      database, work.id,
      transitionWorkItem(getWorkItem(runtime, work.id), { tag: "BLOCK_CURRENT_OWNER" }),
    );
    const tick = await runCoordinatorTick(runtime);
    console.log(JSON.stringify(StaleRunningSchema.parse({
      tick,
      status: getWorkItem(runtime, work.id).status,
    })));
  } finally {
    database.close();
  }
};


const genuineContinuationScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    await seedSignedFixture(runtime, repositoryRoot);
    const task = (await listExecutionTasks(runtime, getWorkItemId(runtime)))[0];
    if (task === undefined) throw new Error("signed task missing");
    runtime.database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(task.id);
    const failure = await refusedAsync(async () => {
      await runCoordinatorTick(runtime);
    });
    console.log(JSON.stringify(GenuineContinuationSchema.parse({
      error: failure.refused ? failure.message : null,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 35. U2-P06-RECOVERY-REFILL-COLD-READINESS: settle without productive roots.
// ---------------------------------------------------------------------------

const coldReadinessScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const task = (await listExecutionTasks(runtime, work.id))[0];
    if (task === undefined) throw new Error("signed task missing");
    const context = await approvalContext(runtime, approval, task, "BUILDER");
    runtime.database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(task.id);
    insertRun(runtime, {
      id: newRunId(), workItemId: work.id, executionTaskId: task.id,
      stage: "EXECUTION", mode: "UNATTENDED", role: "BUILDER", triggerEventId: null,
      status: "RUNNING", attempt: 1, baselineCommit: approval.baselineCommit,
      contextHash: context.contextHash, providerSessionId: null, terminalClassification: null,
      startedAt: nowIsoDateTime(), endedAt: null,
    });
    const snapshot = () => ({
      runs: listRuns(runtime, work.id).filter((run) => run.executionTaskId === task.id),
      task: loadTaskStatesForApproval(database, approval.id),
      drives: runtime.executionDrives.size,
      providers: runtime.activeProviders.size,
    });
    await recoverInterruptedRuns(runtime, [repositoryRoot]);
    const cold = snapshot();
    const unready = await runCoordinatorTick(runtime, [repositoryRoot], async () => []);
    const after = snapshot();
    console.log(JSON.stringify(ColdReadinessSchema.parse({ cold, after, unready })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 36. An unproved orphan candidate is deferred without relaunching its Run.
// ---------------------------------------------------------------------------

const orphanCandidateScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const task = (await listExecutionTasks(runtime, work.id))[0];
    if (task === undefined) throw new Error("signed task missing");
    const context = await approvalContext(runtime, approval, task, "BUILDER");
    runtime.database.query("UPDATE executionTasks SET state='RUNNING' WHERE id=?1").run(task.id);
    const abandoned = {
      id: newRunId(), workItemId: work.id, executionTaskId: task.id,
      stage: "EXECUTION" as const, mode: "UNATTENDED" as const, role: "BUILDER" as const,
      triggerEventId: null, status: "RUNNING" as const, attempt: 1,
      baselineCommit: approval.baselineCommit, contextHash: context.contextHash,
      providerSessionId: null, terminalClassification: null,
      startedAt: nowIsoDateTime(), endedAt: null,
    };
    insertRun(runtime, abandoned);
    writeRunEvidenceBytes(
      runtime.stateRoot, abandoned.id, "candidate/patch.diff", new TextEncoder().encode("unproved"),
    );
    const deferred = await runCoordinatorTick(runtime);
    const preserved = getRun(runtime, abandoned.id);
    const before = listRuns(runtime, work.id).filter((run) => run.executionTaskId === task.id).length;
    unlinkSync(join(statePaths(runtime.stateRoot).evidence, abandoned.id, "candidate", "patch.diff"));
    const resumed = await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    const interrupted = getRun(runtime, abandoned.id);
    console.log(JSON.stringify(OrphanCandidateSchema.parse({
      deferred, preserved, before, resumed, interrupted, original: abandoned.id,
    })));
  } finally {
    database.close();
  }
};

// ---------------------------------------------------------------------------
// 37. Resume refuses a blocker class from an exhausted repair budget.
// ---------------------------------------------------------------------------

const unresolvedResumeScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const task = (await listExecutionTasks(runtime, work.id))[0];
    if (task === undefined) throw new Error("signed task missing");
    runtime.database.query("UPDATE executionTasks SET state='BLOCKED' WHERE id=?1").run(task.id);
    updateWorkItemLifecycle(
      database, work.id,
      transitionWorkItem(getWorkItem(runtime, work.id), { tag: "BLOCK_CURRENT_OWNER" }),
    );
    insertRun(runtime, {
      id: newRunId(), workItemId: work.id, executionTaskId: task.id,
      stage: "EXECUTION", mode: "UNATTENDED", role: "BUILDER", triggerEventId: null,
      status: "FAILED", attempt: 1, baselineCommit: approval.baselineCommit,
      contextHash: `sha256:${"0".repeat(64)}`, providerSessionId: null,
      terminalClassification: "REVIEW_FAILURE",
      startedAt: nowIsoDateTime(), endedAt: nowIsoDateTime(),
    });
    const failure = await refusedAsync(async () => {
      await resumeWorkItem(runtime, work.id, task.id);
    });
    console.log(JSON.stringify(UnresolvedResumeSchema.parse({
      error: failure.refused ? failure.message : null,
      status: getWorkItem(runtime, work.id).status,
      taskState: (await listExecutionTasks(runtime, work.id))[0]?.state ?? "",
    })));
  } finally {
    database.close();
  }
};

// L-10(d): observe the real REVIEWER Drive registration before its effect runs.
// A second process proves that the exact interrupted owner is recovered once.
const reviewerDriveClaimScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot, binary);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repositoryRoot);
    const tasks = await canonicalTasksForApproval(runtime, approval);
    const task = tasks[0];
    if (tasks.length !== 1 || task === undefined) throw new TypeError("signed Reviewer fixture has no exact task");
    const setDrive = runtime.executionDrives.set.bind(runtime.executionDrives);
    Object.defineProperty(runtime.executionDrives, "set", {
      value: (taskId: ExecutionTaskId, drive: Promise<void>): Map<ExecutionTaskId, Promise<void>> => {
        const registered = setDrive(taskId, drive);
        const reviewer = listRuns(runtime, work.id).findLast((run) =>
          run.executionTaskId === taskId && run.role === "REVIEWER" && run.status === "RUNNING");
        if (reviewer === undefined) return registered;
        try {
          if (taskId !== task.id || reviewer.workItemId !== work.id ||
              reviewer.baselineCommit !== approval.baselineCommit ||
              runtime.executionDrives.get(taskId) !== drive)
            throw new TypeError("Reviewer Drive claim lost exact signed task ownership");
          const trigger = listRuns(runtime, work.id).flatMap((run) => listRunEvents(runtime, run.id))
            .find((event) => event.id === reviewer.triggerEventId);
          if (trigger?.event.tag !== "CANDIDATE_STATE_RECORDED" ||
              trigger.runId === reviewer.id ||
              getWorkItem(runtime, work.id).stage !== "EXECUTION")
            throw new TypeError("Reviewer claim lacks exact candidate trigger");
          const cold = openOrderDatabase(stateRoot);
          try {
            const persisted = listRuns(createCoordinatorRuntime(cold, stateRoot, process.env, readOrderConfig(stateRoot)), work.id)
              .find((run) => run.id === reviewer.id);
            if (persisted?.status !== "RUNNING" || persisted.triggerEventId !== trigger.id)
              throw new TypeError("Reviewer claim has no durable exact Run");
          } finally {
            cold.close();
          }
          writeFileSync(join(stateRoot, "reviewer-drive-claim.json"), JSON.stringify({
            workItemId: work.id,
            approvalId: approval.id,
            taskId,
            runId: reviewer.id,
            triggerId: trigger.id,
          }));
          process.kill(process.pid, "SIGKILL");
        } catch (error) {
          console.error(error);
          process.exit(2);
        }
        return registered;
      },
    });
    await driveExecutionFixture(runtime);
    throw new TypeError("fixture never registered a Reviewer Drive");
  } finally {
    database.close();
  }
};

const reviewerDriveRecoveryScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const marker = JSON.parse(readFileSync(join(stateRoot, "reviewer-drive-claim.json"), "utf8")) as {
    workItemId: WorkItemId; approvalId: Approval["id"]; taskId: ExecutionTaskId;
    runId: Run["id"]; triggerId: RunEvent["id"];
  };
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
  const database = openOrderDatabase(stateRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, readOrderConfig(stateRoot));
  try {
    const before = getRun(runtime, marker.runId);
    const task = (await canonicalTasksForApproval(runtime,
      loadApprovalsForWorkItem(database, marker.workItemId).find((row) => row.id === marker.approvalId)!))[0];
    if (before.status !== "RUNNING" || before.role !== "REVIEWER" ||
        before.executionTaskId !== marker.taskId || before.triggerEventId !== marker.triggerId ||
        task?.id !== marker.taskId || runtime.executionDrives.size !== 0)
      throw new TypeError("cold Reviewer owner differs from durable claim");
    await recoverInterruptedRuns(runtime, [repositoryRoot]);
    const interrupted = getRun(runtime, marker.runId);
    if (interrupted.status !== "FAILED" || interrupted.terminalClassification !== "COORDINATOR_INTERRUPTED")
      throw new TypeError("cold Reviewer was not classified as interrupted");
    const originalEvents = listRunEvents(runtime, marker.runId);
    if (originalEvents.some((event) => ["REVIEW_PASSED", "REVIEW_FAILED", "CANDIDATE_RECORDED"].includes(event.event.tag)))
      throw new TypeError("uninvoked Reviewer acquired terminal effects");
    await driveExecutionFixture(runtime);
    const owner = getWorkItem(runtime, marker.workItemId);
    const runs = listRuns(runtime, marker.workItemId).filter((run) => run.executionTaskId === marker.taskId);
    const events = runs.flatMap((run) => listRunEvents(runtime, run.id));
    const history = await observeCandidateReviewEvents(runtime, marker.workItemId, marker.approvalId);
    const currentApproval = await observeCurrentApproval(runtime, marker.workItemId);
    const currentTask = (await listExecutionTasks(runtime, marker.workItemId))
      .find((task) => task.id === marker.taskId);
    const result = {
      stage: owner.stage, status: owner.status, outcome: owner.outcome,
      interrupted: interrupted.terminalClassification,
      approvalExact: currentApproval?.id === marker.approvalId,
      taskState: currentTask?.state ?? null,
      triggerExact: events.some((event) => event.id === marker.triggerId &&
        event.event.tag === "CANDIDATE_STATE_RECORDED"),
      orphanCount: runs.filter((run) => run.status === "RUNNING").length,
      reviewerRuns: runs.filter((run) => run.role === "REVIEWER").length,
      completedReviewers: runs.filter((run) => run.role === "REVIEWER" && run.status === "COMPLETED").length,
      originalTerminal: originalEvents.some((event) => ["REVIEW_PASSED", "REVIEW_FAILED", "CANDIDATE_RECORDED"].includes(event.event.tag)),
      verified: history.filter((entry) => entry.event.tag === "VERIFIED").length,
      candidates: events.filter((event) => event.event.tag === "CANDIDATE_RECORDED").length,
      drives: runtime.executionDrives.size,
      providers: runtime.activeProviders.size,
      drains: runtime.activeProviderDrains.size,
      runIds: runs.map((run) => run.id),
      eventIds: events.map((event) => event.id),
      reviewIds: history.map((entry) => entry.id),
    };
    await runCoordinatorTick(runtime);
    await waitForExecutionDrains(runtime);
    const repeatedRuns = listRuns(runtime, marker.workItemId).filter((run) => run.executionTaskId === marker.taskId);
    const repeatedEvents = repeatedRuns.flatMap((run) => listRunEvents(runtime, run.id));
    const repeatedHistory = await observeCandidateReviewEvents(runtime, marker.workItemId, marker.approvalId);
    console.log(JSON.stringify({ ...result,
      replayStable: JSON.stringify(result.runIds) === JSON.stringify(repeatedRuns.map((run) => run.id)) &&
        JSON.stringify(result.eventIds) === JSON.stringify(repeatedEvents.map((event) => event.id)) &&
        JSON.stringify(result.reviewIds) === JSON.stringify(repeatedHistory.map((entry) => entry.id)),
    }));
  } finally {
    await stopCoordinatorScheduler(runtime);
    database.close();
  }
};

type ScenarioName =
  | "u2-c07-02" | "approval-membership" | "explicit-noop-accepted" | "silent-noop-rejected"
  | "concurrent-admission" | "refill-wake" | "capacity-refill" | "exact-rejection"
  | "qa-repair" | "execution-v0-v7" | "checkpoint" | "missing-evidence" | "late-evidence"
  | "retained-retest-context"
  | "checkpoint-unsigned" | "checkpoint-fail" | "checkpoint-scope" | "governance-breach"
  | "change-bloat" | "repair-exhaustion" | "operational-replace" | "operational-block"
  | "cancel-resume" | "cancel-isolation" | "failure-isolation" | "refill-order"
  | "settlement-batch" | "gate-fence" | "gate-settlement" | "retire-siblings"
  | "aggregate-atomic" | "atomic-settlement" | "active-mixed" | "stale-running"
  | "genuine-continuation" | "cold-readiness" | "orphan-candidate" | "unresolved-resume"
  | "reviewer-drive-claim" | "reviewer-drive-recovery";

const main = async (): Promise<void> => {
  const name = process.argv[2] as ScenarioName | undefined;
  const args = process.argv.slice(3);
  switch (name) {
    case "u2-c07-02":
      return historicalPackageScenario(args);
    case "approval-membership":
      return approvalMembershipScenario(args);
    case "explicit-noop-accepted":
      return noopAcceptedScenario(args);
    case "silent-noop-rejected":
      return noopRejectedScenario(args);
    case "concurrent-admission":
      return concurrentAdmissionScenario(args);
    case "refill-wake":
      return refillWakeScenario(args);
    case "capacity-refill":
      return capacityRefillScenario(args);
    case "exact-rejection":
      return exactRejectionScenario(args);
    case "qa-repair":
      return qaRepairScenario(args);
    case "retained-retest-context":
      return retainedRetestContextScenario(args);
    case "execution-v0-v7":
      return executionV0V7Scenario(args);
    case "checkpoint":
      return checkpointScenario(args);
    case "missing-evidence":
      return missingEvidenceScenario(args);
    case "late-evidence":
      return lateEvidenceScenario(args);
    case "checkpoint-unsigned":
      return unsignedCheckpointScenario(args);
    case "checkpoint-fail":
      return failedCheckpointScenario(args);
    case "checkpoint-scope":
      return checkpointScopeScenario(args);
    case "governance-breach":
      return governanceBreachScenario(args);
    case "change-bloat":
      return changeBloatScenario(args);
    case "repair-exhaustion":
      return repairExhaustionScenario(args);
    case "operational-replace":
      return operationalReplaceScenario(args);
    case "operational-block":
      return operationalBlockScenario(args);
    case "cancel-resume":
      return cancelResumeScenario(args);
    case "cancel-isolation":
      return cancelIsolationScenario(args);
    case "failure-isolation":
      return failureIsolationScenario(args);
    case "refill-order":
      return refillOrderScenario();
    case "settlement-batch":
      return settlementBatchScenario(args);
    case "gate-fence":
      return gateFenceScenario(args);
    case "gate-settlement":
      return gateSettlementScenario(args);
    case "retire-siblings":
      return retireSiblingsScenario(args);
    case "aggregate-atomic":
      return aggregateAtomicScenario(args);
    case "atomic-settlement":
      return atomicSettlementScenario(args);
    case "active-mixed":
      return activeMixedScenario(args);
    case "stale-running":
      return staleRunningScenario(args);
    case "genuine-continuation":
      return genuineContinuationScenario(args);
    case "cold-readiness":
      return coldReadinessScenario(args);
    case "orphan-candidate":
      return orphanCandidateScenario(args);
    case "unresolved-resume":
      return unresolvedResumeScenario(args);
    case "reviewer-drive-claim":
      return reviewerDriveClaimScenario(args);
    case "reviewer-drive-recovery":
      return reviewerDriveRecoveryScenario(args);
    default:
      throw new TypeError("usage: daemon-execution-scenarios.ts <scenario> <repository> <state> <provider> [fixture ...]");
  }
};

await main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

