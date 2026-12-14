import { createInterface } from "node:readline";
/**
 * Bun-only scenario fixture module. It is imported inside real Bun scenario
 * children: bun:sqlite, DaemonServer, Response and CoordinatorRuntime values
 * must never cross a process boundary back into the Node-hosted vitest parent.
 * The Node parent runs named typed children and never evaluates injected programs.
 */
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { Database } from "bun:sqlite";
import { z } from "zod";

import {
  type Approval,
  type ArtifactRef,
  type CandidateReviewEventId,
  CandidateReviewEventSchema,
  type EvidenceRef,
  EvidenceRefSchema,
  AgentInstructionsConfigV3Schema,
  type ExecutionTask,
  type ExecutionTaskId,
  type ExecutionTaskState,
  type GitCommit,
  GateIdSchema,
  IsoDateTimeSchema,
  type ProjectId,
  ProjectIdSchema,
  ProviderDiagnosticRecordSchema,
  type RepositoryPath,
  RepositoryPathSchema,
  type Run,
  type RunId,
  RunIdSchema,
  type RunEventId,
  type Sha256,
  type StageCompletion,
  type ValidationStage,
  type WorkItem,
  type WorkItemId,
  WorkItemIdSchema,
  type WorkItemSchemaId,
  WorkItemTitleSchema,
  ConcernIdSchema,
  type OrderConfigV5State,
} from "../src/core/contracts.ts";
import { type PreSignoffStage } from "../src/core/governance.ts";
import {
  renderWorkItemSourceMarkdown,
  stageTemplateForSchema,
  workItemDocumentPath,
} from "../src/core/work-item-source.ts";
import { approvalContext, computeSignoffPackage, listExecutionTasks, signOffWorkItem } from "../src/daemon/approval-authority.ts";
import { currentFileArtifact, getWorkItem, resolveStageContextState } from "../src/daemon/authority.ts";
import { candidateMembershipCanonicalJson } from "../src/core/candidate-verification.ts";
import { createExecutionRun, prepareExecutionBinding } from "../src/daemon/execution.ts";
import { appendRunEvent, insertRun, nextAttempt, updateRun } from "../src/daemon/run.ts";
import { recordProviderDiagnostics, writeRunEvidence } from "../src/daemon/run-evidence.ts";
import { type CoordinatorRuntime, createCoordinatorRuntimeOwner } from "../src/daemon/runtime.ts";
import { resolveDaemonBind, startDaemonServer } from "../src/daemon/server.ts";
import {
  readAgentInstructionsState,
  writeAgentInstructionsExpected,
  type ProjectAgentInstructionsState,
} from "../src/shell/agent-instructions-config.ts";
import { captureCandidate } from "../src/shell/candidate-workspace.ts";
import { readOrderConfigState, writeOrderConfig } from "../src/shell/config.ts";
import { createFreshCheckout, resolveHeadCommit } from "../src/shell/repository.ts";
import {
  newCandidateReviewEventId,
  newRunId,
  sha256,
  sha256Text,
  statePaths,
} from "../src/shell/runtime.ts";
import {
  setExecutionTaskState,
  storeArtifactDependency,
  storeCandidateReviewEvent,
  storeWorkItem,
  updateWorkItemLifecycle,
  withTransaction,
} from "../src/shell/sqlite.ts";
import { createWorkItemSourceFile, readWorkItemSource } from "../src/shell/work-item-source.ts";
import {
  currentV2StageFixture,
  type ProjectScopedFixtures,
  vacuousCurrentV2Plan,
} from "./daemon-support.ts";

// Exact WorkItem identity and timestamp used by the injected seedSignoffScript
// and seedCandidateScript. No equivalent constant is exported by daemon-support.
const FIXTURE_WORK_ITEM_ID = WorkItemIdSchema.parse("work_11111111-1111-4111-8111-111111111111");
const FIXTURE_PROJECT_ID: ProjectId = ProjectIdSchema.parse("fixture");
const FIXTURE_TIMESTAMP = IsoDateTimeSchema.parse("2026-11-11T04:00:00.000Z");
const FIXTURE_TITLE = WorkItemTitleSchema.parse("fixture");
const FIXTURE_CONCERN_IDS: readonly ReturnType<typeof ConcernIdSchema.parse>[] = [ConcernIdSchema.parse("shell")];
const WORK_ITEMS_ROOT = RepositoryPathSchema.parse("docs/order/work-items");
const PRE_SIGNOFF_STAGES: readonly PreSignoffStage[] = ["R1", "R2", "DESIGN", "PLAN", "R3"];
const LEGACY_STAGE_PATHS: Readonly<Record<PreSignoffStage, RepositoryPath>> = Object.freeze({
  R1: RepositoryPathSchema.parse("docs/r1.md"),
  R2: RepositoryPathSchema.parse("docs/r2.md"),
  DESIGN: RepositoryPathSchema.parse("docs/design.md"),
  PLAN: RepositoryPathSchema.parse("docs/plan.md"),
  R3: RepositoryPathSchema.parse("docs/r3.md"),
});
const VALIDATION_STAGES: readonly ValidationStage[] = ["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7"];
const TEST_GATE_ID = GateIdSchema.parse("test");
const STAGE_AUTHORITY_LAYERS: Readonly<Record<PreSignoffStage, ArtifactRef["authorityLayer"]>> = Object.freeze({
  R1: "P1",
  R2: "P3",
  DESIGN: "P6",
  PLAN: "P7",
  R3: "P7",
});

const stagePathsFor = (schemaId: WorkItemSchemaId): Readonly<Record<PreSignoffStage, RepositoryPath>> =>
  schemaId.endsWith("-v2")
    ? Object.freeze({
        R1: workItemDocumentPath(WORK_ITEMS_ROOT, FIXTURE_WORK_ITEM_ID, "R1"),
        R2: workItemDocumentPath(WORK_ITEMS_ROOT, FIXTURE_WORK_ITEM_ID, "R2"),
        DESIGN: workItemDocumentPath(WORK_ITEMS_ROOT, FIXTURE_WORK_ITEM_ID, "DESIGN"),
        PLAN: workItemDocumentPath(WORK_ITEMS_ROOT, FIXTURE_WORK_ITEM_ID, "PLAN"),
        R3: workItemDocumentPath(WORK_ITEMS_ROOT, FIXTURE_WORK_ITEM_ID, "R3"),
      })
    : LEGACY_STAGE_PATHS;

const stageMarkdownFor = (schemaId: WorkItemSchemaId, stage: PreSignoffStage, planMarkdown: string | null): string => {
  if (stage === "PLAN") {
    if (planMarkdown !== null) return planMarkdown;
    if (schemaId.endsWith("-v2")) return vacuousCurrentV2Plan;
  }
  if (schemaId === "change-v2") return currentV2StageFixture(stage);
  const template = stageTemplateForSchema(schemaId, stage);
  if (template === null) throw new TypeError(`missing stage template for ${schemaId}/${stage}`);
  return template;
};

export const ensureFixtureProjectSettings = (stateRoot: string, repositoryRoot: string): void => {
  const current = readAgentInstructionsState(stateRoot);
  const already = current.configuration.projectSettings.some(
    (row) => row.projectId === FIXTURE_PROJECT_ID && row.repositoryRoot === repositoryRoot,
  );
  if (already) return;
  const next = AgentInstructionsConfigV3Schema.parse({
    ...current.configuration,
    projectSettings: [
      ...current.configuration.projectSettings,
      {
        projectId: FIXTURE_PROJECT_ID,
        repositoryRoot,
        defaultModel: { providerID: "opencode", id: "glm-5.3-flash-free" },
        assignmentOverrides: [],
        assignmentModels: [],
        promptOverrides: [],
        skillOverrides: [],
      },
    ],
  });
  if (writeAgentInstructionsExpected(stateRoot, current.sha256, next) === null) {
    throw new TypeError("fixture Project settings write was stale");
  }
};

/** Reproduce seedSignoffScript's source artifacts, Git baseline and stored
 * AWAITING_SIGNOFF WorkItem. No sign-off is performed here. */
export async function prepareSignoffFixture(
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  schemaId: WorkItemSchemaId,
  planMarkdown: string | null,
): Promise<WorkItem> {
  const stagePaths = stagePathsFor(schemaId);
  const isV2 = schemaId.endsWith("-v2");
  const sourceMarkdown = renderWorkItemSourceMarkdown(
    {
      formatVersion: 1,
      id: FIXTURE_WORK_ITEM_ID,
      projectId: FIXTURE_PROJECT_ID,
      concernIds: [...FIXTURE_CONCERN_IDS],
      schemaId,
    },
    FIXTURE_TITLE,
  );
  const createdSource = createWorkItemSourceFile(repositoryRoot, WORK_ITEMS_ROOT, FIXTURE_WORK_ITEM_ID, sourceMarkdown);

  const writeStage = (stage: PreSignoffStage): void => {
    const target = join(repositoryRoot, stagePaths[stage]);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, stageMarkdownFor(schemaId, stage, planMarkdown));
  };
  if (isV2) {
    for (const stage of PRE_SIGNOFF_STAGES) writeStage(stage);
  } else if (planMarkdown !== null) {
    writeStage("PLAN");
  }

  const addedPaths: readonly string[] = [
    createdSource.path,
    ...(isV2
      ? PRE_SIGNOFF_STAGES.map((stage) => stagePaths[stage])
      : planMarkdown !== null
        ? [stagePaths.PLAN]
        : []),
  ];
  for (const args of [
    ["add", "--", ...addedPaths],
    ["commit", "-qm", "seed WorkItem source"],
  ]) {
    const result = Bun.spawnSync(["git", ...args], {
      cwd: repositoryRoot,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (result.exitCode !== 0) {
      throw new TypeError("failed to commit WorkItem source fixture: " + new TextDecoder().decode(result.stderr));
    }
  }
  const baseline: GitCommit = await resolveHeadCommit(repositoryRoot);
  if (baseline.length === 0) throw new TypeError("fixture Git baseline is missing");

  const source = readWorkItemSource(repositoryRoot, createdSource.path);
  storeWorkItem(runtime.database, {
    id: FIXTURE_WORK_ITEM_ID,
    projectId: FIXTURE_PROJECT_ID,
    repositoryRoot,
    title: source.title,
    origin: "DISCOVERED",
    schemaId: source.metadata.schemaId,
    sourcePath: source.path,
    sourceSha256: source.sha256,
    derivedFromWorkItemId: null,
    stage: "AWAITING_SIGNOFF",
    status: "ACTIVE",
    outcome: null,
    concernIds: source.metadata.concernIds,
    archived: false,
    createdAt: FIXTURE_TIMESTAMP,
  });
  const seeded = getWorkItem(runtime, FIXTURE_WORK_ITEM_ID);
  for (const stage of PRE_SIGNOFF_STAGES) {
    await currentFileArtifact(runtime, seeded, stagePaths[stage], stage, STAGE_AUTHORITY_LAYERS[stage]);
  }
  return seeded;
}

/** Seed a conformed stage solely for downstream consumer tests.
 * Directly inserted Run/conformance facts DO NOT certify productive ACCEPT,
 * conformance admission, or lifecycle promotion. */
export async function conformStage(
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  stage: PreSignoffStage,
  artifact: ArtifactRef,
): Promise<void> {
  const workItem = getWorkItem(runtime, workItemId);
  const baseline = await resolveHeadCommit(workItem.repositoryRoot);
  const resolved = await resolveStageContextState(runtime, workItem, stage, true, artifact);
  if (resolved.staleStage !== null) throw new TypeError("fixture upstream context is stale: " + resolved.staleStage);
  const context = resolved.context;

  const run: Run = insertRun(runtime, {
    id: newRunId(),
    workItemId,
    executionTaskId: null,
    stage,
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status: "COMPLETED",
    attempt: nextAttempt(runtime, workItemId, stage, null),
    baselineCommit: baseline,
    contextHash: context.contextHash,
    providerSessionId: null,
    terminalClassification: null,
    startedAt: FIXTURE_TIMESTAMP,
    endedAt: FIXTURE_TIMESTAMP,
  });
  withTransaction(runtime.database, () => {
    for (const dependency of context.artifacts) {
      if (dependency.id !== artifact.id) {
        storeArtifactDependency(runtime.database, artifact.id, dependency.id);
      }
    }
    const completion: StageCompletion =
      stage === "R1"
        ? { stage: "R1", outcome: "CONFIRMED" }
        : stage === "R3"
          ? { stage: "R3", outcome: "READY_FOR_SIGNOFF" }
          : { stage, outcome: "ACCEPTED" };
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
      evidence: [],
    });
  });
}

/** Compute the real sign-off package and sign it; no fixture bypass. */
export async function signOffFixture(
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvedBy: string,
): Promise<Approval> {
  const prepared = await computeSignoffPackage(runtime, workItemId);
  return signOffWorkItem(runtime, workItemId, prepared.packageHash, approvedBy);
}

export type SeededCandidateFixture = Readonly<{
  builderRunId: RunId;
  reviewerRunId: RunId;
  candidateStateEventId: RunEventId;
  candidateRecordedEventId: RunEventId;
  candidateHash: Sha256;
  openedEventId: CandidateReviewEventId;
  patchRef: EvidenceRef;
  patchPath: string;
  taskStates: readonly Readonly<{ taskId: ExecutionTaskId; state: ExecutionTaskState }>[];
}>;

/** Seed a completed candidate for downstream QA/settlement tests.
 * Directly inserted Builder/Reviewer, validation and review events DO NOT
 * certify productive execution, review or V0–V7 verification. */
export async function seedCandidateFixture(
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  approval: Approval,
  options: {
    planMarkdown?: string | null;
    criterionRef?: string | null;
    realPatch?: boolean;
    repositoryRoot: string;
  },
): Promise<SeededCandidateFixture> {
  // The supplied Approval already owns the signed plan; options.planMarkdown
  // is intentionally not re-bound here.
  const criterionRef = options.criterionRef ?? null;
  const realPatch = options.realPatch === true;
  const repositoryRoot = options.repositoryRoot;

  const tasks = await listExecutionTasks(runtime, workItem.id);
  const task = tasks[0];
  if (task === undefined) throw new TypeError("fixture plan has no execution task");
  setExecutionTaskState(runtime.database, task.id, "RUNNING");
  const running: ExecutionTask = { ...task, state: "RUNNING" };
  const currentWorkItem = getWorkItem(runtime, workItem.id);
  const taskStates: Array<Readonly<{ taskId: ExecutionTaskId; state: ExecutionTaskState }>> = [
    { taskId: task.id, state: "RUNNING" },
  ];

  const ordinary = await approvalContext(runtime, approval, running, "BUILDER");
  const builder = createExecutionRun(
    runtime, currentWorkItem, running, approval, "BUILDER", null, ordinary.contextHash,
    await prepareExecutionBinding(runtime, currentWorkItem, running, approval, "BUILDER", false),
  );
  // P6 §35.12: a later retained REVIEWER/QA binding needs an independently
  // persisted, SHA-checked successful diagnostic proving the root's model.
  // The previous harness supplied it implicitly; write it explicitly here.
  recordProviderDiagnostics(
    runtime,
    builder.id,
    {
      providerId: "opencode",
      modelId: "glm-5.3-flash-free",
      providerSessionId: "fixture-builder-session",
      promptId: "fixture-builder-execution",
      startedAt: FIXTURE_TIMESTAMP,
      endedAt: FIXTURE_TIMESTAMP,
      outcome: "SUCCEEDED",
      formatRepairAttempted: false,
      formatRepairSucceeded: null,
      failurePhase: null,
      exceptionMessage: null,
    },
    null,
  );

  let patchBytes: Uint8Array = new TextEncoder().encode("patch");
  if (realPatch) {
    const workspace = join(runtime.stateRoot, "fixture-candidate-capture");
    await createFreshCheckout(repositoryRoot, workspace, approval.baselineCommit);
    try {
      writeFileSync(join(workspace, "src", "target.ts"), "fixed\n");
      const capture = await captureCandidate(workspace);
      patchBytes = capture.patch;
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }
  const patch = writeRunEvidence(runtime, builder.id, "candidate/patch.diff", patchBytes, "text/x-diff");
  const candidateState = appendRunEvent(runtime, builder.id, {
    tag: "CANDIDATE_STATE_RECORDED",
    patch,
    changedPaths: [RepositoryPathSchema.parse("src/target.ts")],
  });
  updateRun(runtime, builder.id, { status: "COMPLETED", endedAt: FIXTURE_TIMESTAMP });

  const ordinaryReview = await approvalContext(runtime, approval, running, "REVIEWER");
  const reviewer = createExecutionRun(
    runtime,
    currentWorkItem,
    running,
    approval,
    "REVIEWER",
    candidateState.id,
    ordinaryReview.contextHash,
    await prepareExecutionBinding(runtime, currentWorkItem, running, approval, "REVIEWER", false),
  );

  let criterionEvidence: readonly EvidenceRef[] = [];
  if (criterionRef !== null) {
    const gate = writeRunEvidence(
      runtime,
      reviewer.id,
      "validation/v3-gate-1-test.json",
      new TextEncoder().encode(
        JSON.stringify({
          gateId: "test",
          exitCode: 0,
          timedOut: false,
          cancelled: false,
          stdout: "fixture verification passed",
          stderr: "",
        }),
      ),
      "application/json",
    );
    criterionEvidence = [
      writeRunEvidence(
        runtime,
        reviewer.id,
        "validation/independent-review.txt",
        new TextEncoder().encode(`Independent assessment of ${criterionRef} against the fixture candidate and gate result.`),
        "text/plain",
      ),
    ];
    appendRunEvent(runtime, reviewer.id, {
      tag: "GATE_PASSED",
      gateId: TEST_GATE_ID,
      evidence: [gate],
    });
  }

  const validationIds: RunEventId[] = [];
  for (const validationStage of VALIDATION_STAGES) {
    if (validationStage === "V4") {
      appendRunEvent(runtime, reviewer.id, {
        tag: "REVIEW_PASSED",
        minimumChange: "MINIMUM_SUFFICIENT",
        minimumChangeSummary: null,
        evidence: criterionEvidence,
      });
    }
    const validation = appendRunEvent(runtime, reviewer.id, {
      tag: "VALIDATION_PASSED",
      stage: validationStage,
      evidence: [],
    });
    validationIds.push(validation.id);
  }
  const candidateRecorded = appendRunEvent(runtime, reviewer.id, {
    tag: "CANDIDATE_RECORDED",
    candidateStateEventId: candidateState.id,
    validationEventIds: validationIds,
  });
  updateRun(runtime, reviewer.id, {
    status: "COMPLETED",
    terminalClassification: "CANDIDATE_DONE",
    endedAt: FIXTURE_TIMESTAMP,
  });
  setExecutionTaskState(runtime.database, task.id, "CANDIDATE_DONE");
  taskStates[0] = { taskId: task.id, state: "CANDIDATE_DONE" };

  const members: Array<readonly [ExecutionTaskId, RunEventId]> = [[task.id, candidateRecorded.id]];
  for (const noOpTask of await listExecutionTasks(runtime, workItem.id)) {
    if (noOpTask.id === task.id) continue;
    setExecutionTaskState(runtime.database, noOpTask.id, "RUNNING");
    const noOpRunning: ExecutionTask = { ...noOpTask, state: "RUNNING" };
    const context = await approvalContext(runtime, approval, noOpRunning, "BUILDER");
    const noOpRun = createExecutionRun(
      runtime, currentWorkItem, noOpRunning, approval, "BUILDER", null, context.contextHash,
      await prepareExecutionBinding(runtime, currentWorkItem, noOpRunning, approval, "BUILDER", false),
    );
    const noOp = appendRunEvent(runtime, noOpRun.id, {
      tag: "TASK_ALREADY_SATISFIED",
      summary: "fixture baseline already satisfies the second signed task",
    });
    updateRun(runtime, noOpRun.id, {
      status: "COMPLETED",
      terminalClassification: "ALREADY_SATISFIED",
      endedAt: FIXTURE_TIMESTAMP,
    });
    setExecutionTaskState(runtime.database, noOpTask.id, "ALREADY_SATISFIED");
    taskStates.push({ taskId: noOpTask.id, state: "ALREADY_SATISFIED" });
    members.push([noOpTask.id, noOp.id]);
  }
  members.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));

  const candidateHash = sha256Text(candidateMembershipCanonicalJson(approval.id, members));
  const opened = CandidateReviewEventSchema.parse({
    id: newCandidateReviewEventId(),
    approvalId: approval.id,
    sequence: 1,
    occurredAt: FIXTURE_TIMESTAMP,
    actor: null,
    event: { tag: "OPENED", candidateHash },
  });
  storeCandidateReviewEvent(runtime.database, opened);
  updateWorkItemLifecycle(runtime.database, workItem.id, {
    stage: "AWAITING_ACCEPTANCE",
    status: "ACTIVE",
    outcome: null,
  });

  return {
    builderRunId: builder.id,
    reviewerRunId: reviewer.id,
    candidateStateEventId: candidateState.id,
    candidateRecordedEventId: candidateRecorded.id,
    candidateHash,
    openedEventId: opened.id,
    patchRef: patch,
    patchPath: join(statePaths(runtime.stateRoot).evidence, builder.id, "candidate", "patch.diff"),
    taskStates,
  };
}

export type AuthenticatedDaemon = Readonly<{
  origin: string;
  stop: () => Promise<void>;
  send: (
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ) => Promise<Response>;
}>;

const ConnectTokenResponseSchema = z.object({
  token: z.string().regex(/^[0-9a-f]{64}$/),
});

/** Real authenticated loopback daemon inside this Bun process. The caller
 * must await stop() in a finally; DaemonServer and Response never leave it. */
export async function openAuthenticatedDaemon(runtime: CoordinatorRuntime): Promise<AuthenticatedDaemon> {
  const probe = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response("probe"),
  });
  const port = probe.port;
  await probe.stop(true);

  const daemonToken = "a".repeat(64);
  const owner = createCoordinatorRuntimeOwner(runtime);
  const daemon = startDaemonServer(owner, daemonToken, resolveDaemonBind(`127.0.0.1:${port}`));
  try {
    const minted = await fetch(daemon.bind.origin + "/api/auth/connect-token", {
      method: "POST",
      headers: { authorization: `Bearer ${daemonToken}`, "content-type": "application/json" },
      body: "{}",
    });
    if (!minted.ok) throw new TypeError(`connect-token mint failed: ${minted.status}`);
    const connectToken = ConnectTokenResponseSchema.parse(await minted.json()).token;
    const connected = await fetch(daemon.bind.origin + "/connect?token=" + connectToken, {
      redirect: "manual",
    });
    const setCookie = connected.headers.get("set-cookie");
    if (setCookie === null) throw new TypeError("connect did not set a browser session cookie");
    const sessionCookie = setCookie.split(";")[0];
    if (sessionCookie === undefined) throw new TypeError("connect session cookie is malformed");

    const origin = daemon.bind.origin;
    return {
      origin,
      stop: () => daemon.stop(),
      send: (method, path, body, extraHeaders) => {
        const isRead = method === "GET" || method === "HEAD";
        return fetch(origin + path, {
          method,
          headers: {
            cookie: sessionCookie,
            origin,
            ...(isRead ? {} : { "content-type": "application/json" }),
            ...(extraHeaders ?? {}),
          },
          ...(isRead ? {} : { body: typeof body === "string" ? body : JSON.stringify(body ?? {}) }),
        });
      },
    };
  } catch (error) {
    await daemon.stop();
    throw error;
  }
}

const RUN_EVENTS_STATEMENT = "SELECT id, runId, sequence, occurredAt, eventJson FROM runEvents WHERE runId";
const RunEventRowSchema = z.object({ eventJson: z.string() });
const EvidenceBearingPayloadSchema = z.object({
  tag: z.string(),
  evidence: z.array(EvidenceRefSchema).optional(),
});
const RunOwnerRowSchema = z.object({ role: z.string() });
const NestedQaEvidenceSchema = z.object({ promptId: z.string(), ref: EvidenceRefSchema });

export type EvidenceConfirmationFaultOptions = Readonly<{
  role: "STAGE" | "BUILDER" | "REVIEWER" | "REMEDIATOR";
  kind: "sqlite" | "missing" | "corrupt" | "nonregular" | "unreadable";
  lookup: 1 | 5;
  target?: "prepared" | "nested-qa";
}>;

export type EvidenceConfirmationObservation = Readonly<{
  runId: RunId;
  lookup: 1 | 5;
  kind: EvidenceConfirmationFaultOptions["kind"];
  outcome: "SUCCEEDED";
  nested: Readonly<{ promptId: string; ref: EvidenceRef }> | null;
}>;

export type InstalledEvidenceConfirmationFault = Readonly<{
  observed: () => EvidenceConfirmationObservation | null;
  restore: () => void;
}>;

type FaultedStatement = { all: (...bindings: unknown[]) => unknown[] };
type OriginalEvidence = { path: string; bytes: Uint8Array; mode: number };

/** Inject the exact failure at the existing SQLite runEvents read adapter used
 * by providerCaptureAtPath/readConfirmedProviderTurnEvidence. Assertion: only
 * database.query is patched; no classifier, admission, confirmation or
 * persistence function is replaced, so every downstream failure is produced by
 * real production code reading the altered bytes, mode or missing path. */
export function installEvidenceConfirmationFault(
  runtime: CoordinatorRuntime,
  options: EvidenceConfirmationFaultOptions,
): InstalledEvidenceConfirmationFault {
  const target = options.target ?? "prepared";
  const qaEvidencePath = join(dirname(runtime.environment.PONTIVUS_ORDER_OPENCODE_BIN ?? ""), "qa-evidence-ref.json");
  const originalQuery = runtime.database.query;
  const boundQuery = originalQuery.bind(runtime.database);
  const originalStackTraceLimit = Error.stackTraceLimit;
  let reachedLookup = 0;
  let observation: EvidenceConfirmationObservation | null = null;
  let originalEvidence: OriginalEvidence | null = null;
  Error.stackTraceLimit = 40;

  runtime.database.query = ((statement: string) => {
    const compiled = boundQuery(statement) as unknown as FaultedStatement;
    const stack = new Error().stack ?? "";
    if (
      !statement.startsWith(RUN_EVENTS_STATEMENT) ||
      !stack.includes("providerCaptureAtPath") ||
      !stack.includes("readConfirmedProviderTurnEvidence")
    ) {
      return compiled as unknown as ReturnType<Database["query"]>;
    }
    const originalAll = compiled.all.bind(compiled);
    compiled.all = (...bindings: unknown[]): unknown[] => {
      const rows = originalAll(...bindings);
      if (observation !== null) return rows;
      const runId = RunIdSchema.parse(bindings[0]);
      const owner = RunOwnerRowSchema.safeParse(boundQuery("SELECT role FROM runs WHERE id=?1").get(runId));
      if (!owner.success || owner.data.role !== options.role) return rows;
      const events = rows.map((row) =>
        EvidenceBearingPayloadSchema.parse(JSON.parse(RunEventRowSchema.parse(row).eventJson)),
      );
      const evidenceFor = (event: z.infer<typeof EvidenceBearingPayloadSchema>): readonly EvidenceRef[] =>
        event.evidence ?? [];
      const diagnostic = events
        .flatMap((event) =>
          event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" ? evidenceFor(event) : [],
        )
        .findLast((ref) => ref.relativePath.endsWith("/diagnostic.json"));
      if (diagnostic === undefined) return rows;

      reachedLookup += 1;
      if (reachedLookup !== options.lookup) return rows;
      const evidenceRoot = statePaths(runtime.stateRoot).evidence;
      const diagnosticPath = join(evidenceRoot, runId, diagnostic.relativePath);
      const record = ProviderDiagnosticRecordSchema.parse(JSON.parse(readFileSync(diagnosticPath, "utf8")));
      if (record.outcome !== "SUCCEEDED" || record.formatRepairAttempted) {
        throw new TypeError("Fault fixture did not reach a successful un-repaired turn");
      }
      let prepared = diagnosticPath.replace(/diagnostic\.json$/, "prepared.json");
      let nested: EvidenceConfirmationObservation["nested"] = null;
      if (target === "nested-qa") {
        const nestedRecord = NestedQaEvidenceSchema.parse(JSON.parse(readFileSync(qaEvidencePath, "utf8")));
        if (nestedRecord.promptId !== record.promptId || !nestedRecord.ref.relativePath.startsWith("validation/")) {
          throw new TypeError("Nested evidence does not identify the current productive turn");
        }
        const offered = events.flatMap(evidenceFor);
        if (
          !offered.some(
            (ref) =>
              ref.relativePath === nestedRecord.ref.relativePath &&
              ref.sha256 === nestedRecord.ref.sha256 &&
              ref.mediaType === nestedRecord.ref.mediaType,
          )
        ) {
          throw new TypeError("Nested evidence is not a coordinator-produced reference");
        }
        prepared = join(evidenceRoot, runId, nestedRecord.ref.relativePath);
        if (sha256(readFileSync(prepared)) !== nestedRecord.ref.sha256) {
          throw new TypeError("Nested evidence was not intact at the final confirmation boundary");
        }
        nested = nestedRecord;
      }
      const bytes = new Uint8Array(readFileSync(prepared));
      observation = { runId, lookup: options.lookup, kind: options.kind, outcome: record.outcome, nested };
      originalEvidence = { path: prepared, bytes, mode: statSync(prepared).mode & 0o7777 };
      switch (options.kind) {
        case "sqlite":
          throw Object.assign(new Error("injected evidence database read"), {
            name: "SQLiteError",
            code: "SQLITE_IOERR",
          });
        case "missing":
          unlinkSync(prepared);
          break;
        case "corrupt":
          writeFileSync(prepared, "corrupt");
          break;
        case "nonregular":
          unlinkSync(prepared);
          mkdirSync(prepared);
          break;
        case "unreadable":
          chmodSync(prepared, 0);
          break;
      }
      return rows;
    };
    return compiled as unknown as ReturnType<Database["query"]>;
  }) as Database["query"];

  return {
    observed: () => observation,
    restore: () => {
      try {
        if (originalEvidence !== null) {
          rmSync(originalEvidence.path, { recursive: true, force: true });
          writeFileSync(originalEvidence.path, originalEvidence.bytes);
          chmodSync(originalEvidence.path, originalEvidence.mode);
        }
      } finally {
        runtime.database.query = originalQuery;
        Error.stackTraceLimit = originalStackTraceLimit;
      }
    },
  };
}

/* ------------------------------------------------------------------------- *
 * S-06/a Bun-only state writer for the shared Project-scoped fixtures. It
 * calls the released S-02/a writers with their exact expected SHA and reads
 * state back through the same owners; no fixture bypass, no second writer and
 * no historical v4/v1/v2 preimage is converted into a productive default.
 * ------------------------------------------------------------------------- */

export type ProjectScopedState = Readonly<{
  configState: OrderConfigV5State;
  instructionState: ProjectAgentInstructionsState;
}>;

/** Write the shared A/B v5/v3 fixtures into a real Bun state root. */
export function writeProjectScopedFixtureState(
  stateRoot: string,
  fixtures: ProjectScopedFixtures,
): ProjectScopedState {
  writeOrderConfig(stateRoot, fixtures.orderConfig);
  const configState = readOrderConfigState(stateRoot);
  const expected = readAgentInstructionsState(stateRoot).sha256;
  const instructionState = writeAgentInstructionsExpected(stateRoot, expected, fixtures.instructions);
  if (instructionState === null) throw new TypeError("fixture instruction write was stale");
  return { configState, instructionState };
}

/** Rollback helper: restore the prior productive v5 config and read its state. */
export function rollbackProjectScopedFixtureState(
  stateRoot: string,
  fixtures: ProjectScopedFixtures,
): OrderConfigV5State {
  writeOrderConfig(stateRoot, fixtures.priorOrderConfig);
  return readOrderConfigState(stateRoot);
}

// Keep the Bun boundary, but amortize module loading over a single suite.
// The host sends one request at a time and reads exactly one JSON fact line.
export const serveScenarios = async (run: () => Promise<void>): Promise<void> => {
  if (process.argv[2] !== "--suite") return run();
  const baseline = { ...process.env };
  const args = process.argv.slice(0, 2);
  const request = z.strictObject({
    name: z.string(),
    args: z.array(z.string()),
    environment: z.record(z.string(), z.string()),
  });
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const input = request.parse(JSON.parse(line));
    Object.assign(process.env, input.environment);
    process.argv = [...args, input.name, ...input.args];
    try {
      await run();
    } finally {
      for (const key of Object.keys(process.env)) {
        if (!(key in baseline)) delete process.env[key];
      }
      Object.assign(process.env, baseline);
      process.argv = args;
    }
    process.stdout.write("ORDER_SCENARIO_DONE\n");
  }
};
