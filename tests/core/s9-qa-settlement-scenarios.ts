/**
 * Bun-only scenario child for the standalone §9 QA settlement proofs. Every
 * value printed as JSON is a canonical fact or id read back from production
 * storage; no database handle, runtime, provider or server object crosses the
 * process boundary. The Node-hosted vitest parent keeps the case identities and
 * every assertion, while this module performs the real coordinator, authority
 * and SQLite effects inside one Bun process.
 *
 * All signed candidate fixtures come from the released daemon-fixtures.ts
 * owner (prepareSignoffFixture/conformStage/signOffFixture/seedCandidateFixture
 * and openAuthenticatedDaemon), never from a copied seed or HTTP harness.
 */
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "bun:sqlite";

import { z } from "zod";

import {
  candidateFindingReviewStates,
  candidateMembershipCanonicalJson,
  reconstructCandidateRounds,
} from "../../src/core/candidate-verification.ts";
import {
  type Approval,
  type ApprovalId,
  type ArtifactRef,
  CandidateReviewEventSchema,
  type CandidateReviewEventId,
  type CandidateReviewEventPayload,
  type ExecutionTask,
  type ExecutionTaskId,
  type Run,
  type RunEvent,
  type RunEventId,
  type Sha256,
  type WorkItem,
  type WorkItemId,
} from "../../src/core/contracts.ts";
import { transitionWorkItem } from "../../src/core/lifecycle.ts";
import { approvalContext, listExecutionTasks } from "../../src/daemon/approval-authority.ts";
import { currentFileArtifact } from "../../src/daemon/authority.ts";
import {
  getWorkItem,
  listRuns,
  observeCandidateReviewEvents,
  runCoordinatorTick,
} from "../../src/daemon/coordinator.ts";
import { createExecutionRun, prepareExecutionBinding } from "../../src/daemon/execution.ts";
import {
  settleCandidateVerification,
  type QaVerificationResumeCommand,
  resumeQaVerification,
} from "../../src/daemon/qa-settlement.ts";
import { appendRunEvent, listRunEvents, updateRun } from "../../src/daemon/run.ts";
import { writeRunEvidence } from "../../src/daemon/run-evidence.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../../src/daemon/runtime.ts";
import { newCandidateReviewEventId, sha256Text } from "../../src/shell/runtime.ts";
import {
  loadCandidateReviewEvents,
  loadTaskStatesForApproval,
  openOrderDatabase,
  setExecutionTaskState,
  storeCandidateReviewEvent,
  updateWorkItemLifecycle,
} from "../../src/shell/sqlite.ts";
import {
  conformStage,
  openAuthenticatedDaemon,
  ensureFixtureProjectSettings,
  prepareSignoffFixture,
  seedCandidateFixture,
  signOffFixture,
} from "../daemon-fixtures.ts";
import { fixturePlan } from "../daemon-support.ts";

const TIMESTAMP = "2026-11-11T04:00:00.000Z";
const CRITERION = "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW";
const STAGES = ["R1", "R2", "DESIGN", "PLAN", "R3"] as const;
type PreSigoffStage = (typeof STAGES)[number];
const STAGE_PATHS: Readonly<Record<PreSigoffStage, "docs/r1.md" | "docs/r2.md" | "docs/design.md" | "docs/plan.md" | "docs/r3.md">> = Object.freeze({
  R1: "docs/r1.md",
  R2: "docs/r2.md",
  DESIGN: "docs/design.md",
  PLAN: "docs/plan.md",
  R3: "docs/r3.md",
});
const STAGE_LAYERS: Readonly<Record<PreSigoffStage, ArtifactRef["authorityLayer"]>> = Object.freeze({
  R1: "P1",
  R2: "P3",
  DESIGN: "P6",
  PLAN: "P7",
  R3: "P7",
});

type ScenarioArgs = readonly string[];
const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};
const optionalArg = (args: ScenarioArgs, index: number): string | null => args[index] ?? null;

const openRuntime = (
  repositoryRoot: string,
  stateRoot: string,
): { database: Database; runtime: CoordinatorRuntime } => {
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  ensureFixtureProjectSettings(stateRoot, repositoryRoot);
  const database = openOrderDatabase(stateRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, {
    version: 5,
    repositoryRoots: [repositoryRoot],
    projectReferences: [{ projectId: "fixture", repositoryRoot, referenceRoots: [] }],
  });
  return { database, runtime };
};

/** Reproduce seedSignoffScript's exact signed WorkItem/Approval end state. */
const seedSigned = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  planMarkdown: string | null,
): Promise<{ workItem: WorkItem; approval: Approval }> => {
  const workItem = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", planMarkdown);
  for (const stage of STAGES) {
    const artifact = await currentFileArtifact(
      runtime,
      workItem,
      STAGE_PATHS[stage],
      stage,
      STAGE_LAYERS[stage],
    );
    await conformStage(runtime, workItem.id, stage, artifact);
  }
  const approval = await signOffFixture(runtime, workItem.id, "human");
  return { workItem, approval };
};

const signedTask = async (runtime: CoordinatorRuntime, workItemId: WorkItemId): Promise<ExecutionTask> => {
  const task = (await listExecutionTasks(runtime, workItemId))[0];
  if (task === undefined) throw new TypeError("fixture plan has no execution task");
  return task;
};

const runIds = async (runtime: CoordinatorRuntime, workItemId: WorkItemId): Promise<string> =>
  listRuns(runtime, workItemId)
    .map((run) => run.id)
    .join(",");

const lifecycleProjection = (item: WorkItem): { stage: string; status: string; outcome: string | null } => ({
  stage: item.stage,
  status: item.status,
  outcome: item.outcome,
});

const VerifiedSchema = z.strictObject({
  actor: z.string().nullable(),
  roundEventId: z.string(),
  candidateHash: z.string(),
  candidateMembers: z.array(z.array(z.string())),
});
const LifecycleSchema = z.strictObject({ stage: z.string(), status: z.string(), outcome: z.string().nullable() });
const SettlementSchema = z.strictObject({
  settled: z.boolean(),
  history: z.array(z.string()),
  verified: VerifiedSchema.nullable(),
  openedId: z.string(),
  taskId: z.string(),
  memberId: z.string(),
  hash: z.string(),
  final: LifecycleSchema,
  afterRepeat: LifecycleSchema,
  historyAfterRepeat: z.array(z.string()),
  runsStable: z.boolean(),
});
export type SettlementOutput = z.infer<typeof SettlementSchema>;

const settlement = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const planMarkdown = optionalArg(args, 2);
  const criterionRef = optionalArg(args, 3);
  const { database, runtime } = openRuntime(repository, state);
  const { workItem, approval } = await seedSigned(runtime, repository, planMarkdown);
  const seeded = await seedCandidateFixture(runtime, workItem, approval, {
    criterionRef,
    repositoryRoot: repository,
  });
  const taskId = seeded.taskStates[0]?.taskId;
  if (taskId === undefined) throw new TypeError("seeded candidate has no task");

  const settled = await settleCandidateVerification(runtime, workItem.id, approval.id, 1, () => false);
  const history = await observeCandidateReviewEvents(runtime, workItem.id, approval.id);
  const final = getWorkItem(runtime, workItem.id);
  const verifiedRecord = history.find((value) => value.event.tag === "VERIFIED");
  const before = await runIds(runtime, workItem.id);
  await runCoordinatorTick(runtime);
  await runCoordinatorTick(runtime);
  const afterRepeat = getWorkItem(runtime, workItem.id);
  const historyAfterRepeat = await observeCandidateReviewEvents(runtime, workItem.id, approval.id);
  const after = await runIds(runtime, workItem.id);
  const verified = verifiedRecord === undefined || verifiedRecord.event.tag !== "VERIFIED"
    ? null
    : {
        actor: verifiedRecord.actor,
        roundEventId: verifiedRecord.event.roundEventId,
        candidateHash: verifiedRecord.event.candidateHash,
        candidateMembers: verifiedRecord.event.candidateMembers,
      };
  const output = SettlementSchema.parse({
    settled,
    history: history.map((value) => value.event.tag),
    verified,
    openedId: seeded.openedEventId,
    taskId,
    memberId: seeded.candidateRecordedEventId,
    hash: seeded.candidateHash,
    final: lifecycleProjection(final),
    afterRepeat: lifecycleProjection(afterRepeat),
    historyAfterRepeat: historyAfterRepeat.map((value) => value.event.tag),
    runsStable: before === after,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const QaAdmissionSchema = z.strictObject({
  settled: z.boolean(),
  duplicate: z.boolean(),
  reportId: z.string(),
  memberId: z.string(),
  taskId: z.string(),
  hash: z.string(),
  request: z.unknown().nullable(),
  actor: z.string().nullable(),
  history: z.array(z.string()),
  afterDuplicate: z.array(z.string()),
  status: z.string(),
});
export type QaAdmissionOutput = z.infer<typeof QaAdmissionSchema>;

/** Current QA initiation is derived from an exact retained signed finding. */
const qaAdmission = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const eligible = requireArg(args, 2) === "true";
  const plan = fixturePlan.replace('"acceptanceRefs":[]', `"acceptanceRefs":["${CRITERION}"]`);
  const { database, runtime } = openRuntime(repository, state);
  const { workItem, approval } = await seedSigned(runtime, repository, plan);
  const seeded = await seedCandidateFixture(runtime, workItem, approval, {
    criterionRef: CRITERION,
    repositoryRoot: repository,
  });
  const task = await signedTask(runtime, workItem.id);
  const report = CandidateReviewEventSchema.parse({
    id: newCandidateReviewEventId(),
    approvalId: approval.id,
    sequence: 2,
    occurredAt: TIMESTAMP,
    actor: "legacy human",
    event: {
      tag: "REPORT",
      candidateHash: seeded.candidateHash,
      taskId: task.id,
      candidateEventId: seeded.candidateRecordedEventId,
      acceptanceRefs: eligible ? task.acceptanceRefs : [],
      expected: "x",
      observed: "y",
      reproduction: "z",
      impact: "w",
      evidence: [seeded.candidateRecordedEventId],
    },
  });
  storeCandidateReviewEvent(database, report);
  const settled = await settleCandidateVerification(runtime, workItem.id, approval.id, 2, () => false);
  const history = loadCandidateReviewEvents(database, approval.id);
  const request = history.find((value) => value.event.tag === "QA_REVIEW_REQUESTED");
  let duplicate = false;
  try {
    duplicate = await settleCandidateVerification(runtime, workItem.id, approval.id, history.length, () => false);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
  }
  const output = QaAdmissionSchema.parse({
    settled,
    duplicate,
    reportId: report.id,
    memberId: seeded.candidateRecordedEventId,
    taskId: task.id,
    hash: seeded.candidateHash,
    request: request === undefined ? null : request.event,
    actor: request?.actor ?? null,
    history: history.map((value) => value.event.tag),
    afterDuplicate: loadCandidateReviewEvents(database, approval.id).map((value) => value.event.tag),
    status: getWorkItem(runtime, workItem.id).status,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const LegacySettlementSchema = z.strictObject({
  settled: z.boolean(),
  history: z.array(z.string()),
  state: z.string().nullable(),
});
export type LegacySettlementOutput = z.infer<typeof LegacySettlementSchema>;

/** Retained legacy input is materialized only at the persistence boundary. */
const legacySettlement = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const { workItem, approval } = await seedSigned(runtime, repository, null);
  const seeded = await seedCandidateFixture(runtime, workItem, approval, { repositoryRoot: repository });
  const task = await signedTask(runtime, workItem.id);

  const legacy = (
    sequence: number,
    event: CandidateReviewEventPayload,
    actor: string | null,
  ) => {
    const entry = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(),
      approvalId: approval.id,
      sequence,
      occurredAt: TIMESTAMP,
      actor,
      event,
    });
    storeCandidateReviewEvent(database, entry);
    return entry;
  };
  const report = legacy(
    2,
    {
      tag: "REPORT",
      candidateHash: seeded.candidateHash,
      taskId: task.id,
      candidateEventId: seeded.candidateRecordedEventId,
      acceptanceRefs: task.acceptanceRefs,
      expected: "x",
      observed: "y",
      reproduction: "z",
      impact: "w",
      evidence: [seeded.candidateStateEventId],
    },
    "legacy human",
  );
  const submission = legacy(3, { tag: "SUBMIT", candidateHash: seeded.candidateHash, findingIds: [report.id] }, "legacy human");
  setExecutionTaskState(database, task.id, "RUNNING");
  const running: ExecutionTask = { ...task, state: "RUNNING" };
  const context = await approvalContext(runtime, approval, running, "REVIEWER", {
    submissionId: submission.id,
    triggerEventId: seeded.candidateRecordedEventId,
  });
  const replay = createExecutionRun(
    runtime,
    workItem,
    running,
    approval,
    "REVIEWER",
    seeded.candidateRecordedEventId,
    context.contextHash,
    await prepareExecutionBinding(runtime, workItem, running, approval, "REVIEWER", true),
  );
  legacy(4, { tag: "REVIEW_STARTED", submissionId: submission.id, runId: replay.id }, null);
  const evidence = writeRunEvidence(
    runtime,
    replay.id,
    "validation/independent-retest.txt",
    new TextEncoder().encode("Independently reproduced and satisfied"),
    "text/plain",
  );
  const replayValidations: RunEventId[] = [];
  for (const stage of ["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7"] as const) {
    if (stage === "V4") {
      appendRunEvent(runtime, replay.id, {
        tag: "REVIEW_PASSED",
        minimumChange: "MINIMUM_SUFFICIENT",
        minimumChangeSummary: null,
        evidence: [evidence],
        qaAssessments: [{ findingId: report.id, verdict: "SATISFIED", rationale: "independent retest", evidence: [evidence] }],
      });
    }
    const validation = appendRunEvent(runtime, replay.id, { tag: "VALIDATION_PASSED", stage, evidence: [] });
    replayValidations.push(validation.id);
  }
  const replacement = appendRunEvent(runtime, replay.id, {
    tag: "CANDIDATE_RECORDED",
    candidateStateEventId: seeded.candidateStateEventId,
    validationEventIds: replayValidations,
  });
  updateRun(runtime, replay.id, { status: "COMPLETED", terminalClassification: "CANDIDATE_DONE", endedAt: TIMESTAMP });
  setExecutionTaskState(database, task.id, "CANDIDATE_DONE");
  const replacementHash = sha256ForMembers(approval.id, [[task.id, replacement.id]]);
  legacy(
    5,
    {
      tag: "REVIEW_COMPLETED",
      submissionId: submission.id,
      candidateHash: replacementHash,
      candidateEventId: replacement.id,
    },
    null,
  );
  const settled = await settleCandidateVerification(runtime, workItem.id, approval.id, 5, () => false);
  const history = loadCandidateReviewEvents(database, approval.id);
  const runs: readonly Run[] = listRuns(runtime, workItem.id);
  const runEvents: readonly RunEvent[] = runs.flatMap((run) => listRunEvents(runtime, run.id));
  const tasks = await listExecutionTasks(runtime, workItem.id);
  const rounds = reconstructCandidateRounds(approval, tasks, runs, runEvents, history);
  const states = candidateFindingReviewStates(history, rounds, tasks, runs, runEvents);
  const output = LegacySettlementSchema.parse({
    settled,
    history: history.map((value) => value.event.tag),
    state: states.get(report.id) ?? null,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const sha256ForMembers = (
  approvalId: ApprovalId,
  members: readonly (readonly [ExecutionTaskId, RunEventId])[],
): Sha256 => {
  return sha256Text(candidateMembershipCanonicalJson(approvalId, members));
};

const HoldResumeSchema = z.strictObject({
  held: z.boolean(),
  hold: z.strictObject({
    actor: z.string().nullable(),
    cause: z.string(),
    roundEventId: z.string(),
    candidateHash: z.string(),
    holdEventId: z.string(),
  }).nullable(),
  heldHistory: z.array(z.string()),
  heldItem: z.strictObject({ stage: z.string(), status: z.string() }),
  taskState: z.string(),
  runsBefore: z.string(),
  staleResume: z.boolean(),
  wrongResumeBranches: z.array(z.number().int()),
  wrongResumeUnchanged: z.boolean(),
  genericTransitionRefused: z.boolean(),
  raceRefused: z.boolean(),
  raceMaxUnchanged: z.boolean(),
  raceHoldUnchanged: z.boolean(),
  resume: z.strictObject({ stage: z.string(), status: z.string() }),
  resumeEvent: z.strictObject({
    actor: z.string().nullable(),
    roundEventId: z.string(),
    candidateHash: z.string(),
    holdEventId: z.string(),
  }).nullable(),
  duplicateResume: z.boolean(),
  settled: z.boolean(),
  finalHistory: z.array(z.string()),
  final: LifecycleSchema,
  runsAfter: z.string(),
});
export type HoldResumeOutput = z.infer<typeof HoldResumeSchema>;

const holdResume = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const { workItem, approval } = await seedSigned(runtime, repository, null);
  const seeded = await seedCandidateFixture(runtime, workItem, approval, { repositoryRoot: repository });
  const taskId = seeded.taskStates[0]?.taskId;
  if (taskId === undefined) throw new TypeError("seeded candidate has no task");

  unlinkSync(seeded.patchPath);
  const held = await settleCandidateVerification(runtime, workItem.id, approval.id, 1, () => false);
  const heldHistory = await observeCandidateReviewEvents(runtime, workItem.id, approval.id);
  const heldItem = getWorkItem(runtime, workItem.id);
  const hold = heldHistory.find((value) => value.event.tag === "VERIFICATION_HELD");
  if (hold === undefined || hold.event.tag !== "VERIFICATION_HELD") {
    throw new TypeError("expected an exact verification hold");
  }
  const taskState = loadTaskStatesForApproval(database, approval.id)[0]?.[1];
  if (taskState === undefined) throw new TypeError("signed task state is missing");
  const runsBefore = await runIds(runtime, workItem.id);
  writeFileSync(seeded.patchPath, new TextEncoder().encode("patch"));
  const heldCurrent = await observeCandidateReviewEvents(runtime, workItem.id, approval.id, 2);
  if (heldCurrent.at(-1)?.id !== hold.id) throw new Error("restored proof must expose the exact held review");

  const expectedRunEventSequence = listRuns(runtime, workItem.id)
    .flatMap((run) => listRunEvents(runtime, run.id))
    .reduce((max, event) => Math.max(max, event.sequence), 0);
  const command: QaVerificationResumeCommand = {
    expectedApprovalId: approval.id,
    expectedReviewSequence: 2,
    expectedRunEventSequence,
    expectedCandidateHash: seeded.candidateHash,
    roundEventId: seeded.openedEventId,
    holdEventId: hold.id,
  };
  const stale = async (value: QaVerificationResumeCommand): Promise<boolean> => {
    try {
      await resumeQaVerification(runtime, workItem.id, value, () => false);
      return false;
    } catch {
      return true;
    }
  };
  const staleResume = await stale({ ...command, holdEventId: newCandidateReviewEventId() });

  const snapshot = (): string =>
    JSON.stringify({
      item: getWorkItem(runtime, workItem.id),
      history: loadCandidateReviewEvents(database, approval.id),
      tasks: loadTaskStatesForApproval(database, approval.id),
      runs: listRuns(runtime, workItem.id),
      events: listRuns(runtime, workItem.id).flatMap((run) => listRunEvents(runtime, run.id)),
      source: readFileSyncSource(repository, heldItem.sourcePath),
    });
  const beforeWrongResume = snapshot();
  let genericTransitionRefused = false;
  try {
    transitionWorkItem(heldItem, { tag: "RESUME_CURRENT_OWNER" });
  } catch {
    genericTransitionRefused = true;
  }

  let wrongResumeBranches: readonly number[];
  const http = await openAuthenticatedDaemon(runtime);
  try {
    const empty = await http.send("POST", `/api/work-items/${workItem.id}/resume`, {});
    const partial = await http.send("POST", `/api/work-items/${workItem.id}/resume`, {
      executionTaskId: taskId,
      expectedApprovalId: approval.id,
      expectedRunId: seeded.reviewerRunId,
    });
    wrongResumeBranches = [empty.status, partial.status];
  } finally {
    await http.stop();
  }
  const wrongResumeUnchanged = snapshot() === beforeWrongResume;

  const beforeRace = JSON.stringify(loadCandidateReviewEvents(database, approval.id));
  const racing = stale(command);
  appendRunEvent(runtime, seeded.builderRunId, {
    tag: "OBSERVATION_RECORDED",
    title: "Concurrent retained evidence",
    detail: "Changed lower sequence during proof",
    evidence: [],
  });
  const raceRefused = await racing;
  const raceMaxUnchanged =
    listRuns(runtime, workItem.id)
      .flatMap((run) => listRunEvents(runtime, run.id))
      .reduce((max, event) => Math.max(max, event.sequence), 0) === expectedRunEventSequence;
  const raceHoldUnchanged =
    JSON.stringify(loadCandidateReviewEvents(database, approval.id)) === beforeRace &&
    getWorkItem(runtime, workItem.id).status === "BLOCKED";

  const resumed = await resumeQaVerification(runtime, workItem.id, command, () => false);
  const duplicateResume = await stale(command);
  const resumeHistory = await observeCandidateReviewEvents(runtime, workItem.id, approval.id);
  const resumeRecord = resumeHistory.find((value) => value.event.tag === "VERIFICATION_RESUMED");
  if (resumeRecord === undefined || resumeRecord.event.tag !== "VERIFICATION_RESUMED") {
    throw new TypeError("expected an exact verification resume");
  }
  const settled = await settleCandidateVerification(runtime, workItem.id, approval.id, 3, () => false);
  const finalHistory = await observeCandidateReviewEvents(runtime, workItem.id, approval.id);
  const final = getWorkItem(runtime, workItem.id);
  const runsAfter = await runIds(runtime, workItem.id);
  const output = HoldResumeSchema.parse({
    held,
    hold: {
      actor: hold.actor,
      cause: hold.event.cause,
      roundEventId: hold.event.roundEventId,
      candidateHash: hold.event.candidateHash,
      holdEventId: hold.id,
    },
    heldHistory: heldHistory.map((value) => value.event.tag),
    heldItem: { stage: heldItem.stage, status: heldItem.status },
    taskState,
    runsBefore,
    staleResume,
    wrongResumeBranches,
    wrongResumeUnchanged,
    genericTransitionRefused,
    raceRefused,
    raceMaxUnchanged,
    raceHoldUnchanged,
    resume: { stage: resumed.stage, status: resumed.status },
    resumeEvent: {
      actor: resumeRecord.actor,
      roundEventId: resumeRecord.event.roundEventId,
      candidateHash: resumeRecord.event.candidateHash,
      holdEventId: resumeRecord.event.holdEventId,
    },
    duplicateResume,
    settled,
    finalHistory: finalHistory.map((value) => value.event.tag),
    final: lifecycleProjection(final),
    runsAfter,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const readFileSyncSource = (repository: string, sourcePath: string): string => {
  return readFileSync(join(repository, sourcePath), "utf8");
};

const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "qa-admission":
      return qaAdmission(args);
    case "settlement":
      return settlement(args);
    case "legacy-settlement":
      return legacySettlement(args);
    case "hold-resume":
      return holdResume(args);
    default:
      throw new TypeError(`unknown §9 QA settlement scenario: ${String(name)}`);
  }
};

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
