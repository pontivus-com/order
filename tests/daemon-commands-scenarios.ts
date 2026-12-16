/**
 * Bun-only scenario child for the daemon control-plane command proofs. Every
 * value printed as JSON is a canonical fact or id read back from production
 * storage; no database handle, runtime, provider or server object crosses this
 * process boundary. The Node-hosted vitest parent keeps the case identities and
 * every assertion, while this module performs the real coordinator commands,
 * concurrency races and effect isolation inside one Bun process.
 *
 * The signed WorkItem fixture is produced by the released daemon-fixtures.ts
 * owner (prepareSignoffFixture/conformStage/signOffFixture), never by a copied
 * seed program.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Database } from "bun:sqlite";
import { z } from "zod";

import type { WorkItem } from "../src/core/contracts.ts";
import {
  adoptArtifactProposal,
  computeSignoffPackage,
  createCoordinatorRuntime,
  createWorkItem,
  getRun,
  getWorkItem,
  getWorkItemSource,
  listArtifacts,
  listCurrentLifecycleArtifacts,
  listExecutionTasks,
  listRunEvents,
  listRuns,
  observeStageAuthorityCurrentness,
  reconcileWorkItemAuthority,
  rejectArtifactProposal,
  resumeWorkItem,
  saveSourceBody,
  signOffWorkItem,
  startStageRun,
  submitRunInput,
} from "../src/daemon/coordinator.ts";
import { currentFileArtifact, resolveStageContext } from "../src/daemon/authority.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import {
  appendRunEvent,
  insertRun,
  nextAttempt,
  stopActiveProvider,
} from "../src/daemon/run.ts";
import type { CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { resolveHeadCommit } from "../src/shell/repository.ts";
import { newRunId, nowIsoDateTime, sha256Text } from "../src/shell/runtime.ts";
import {
  openOrderDatabase,
  promoteIdeaToR1,
  updateWorkItemLifecycle,
} from "../src/shell/sqlite.ts";
import {
  readWorkItemSource,
  replaceWorkItemSourceFile,
} from "../src/shell/work-item-source.ts";
import {
  conformStage,
  ensureFixtureProjectSettings,
  prepareSignoffFixture,
  signOffFixture,
} from "./daemon-fixtures.ts";

// Canonical fact projections. They are derived schemas, not hand-written
// success summaries: every field is a status/count/byte/id read from storage.
const LifecycleSchema = z.object({
  stage: z.string(),
  status: z.string(),
  outcome: z.string().nullable(),
});
const LifecycleHeadSchema = z.object({ stage: z.string(), status: z.string() });
const SettledSchema = z.array(z.enum(["fulfilled", "rejected"]));
const MessageSchema = z.string().nullable();

const StaleContextStartSchema = z.strictObject({
  error: MessageSchema,
  before: LifecycleSchema,
  after: LifecycleSchema,
  runCountUnchanged: z.boolean(),
});
export type StaleContextStartOutput = z.infer<typeof StaleContextStartSchema>;

const StaleContextInputSchema = z.strictObject({
  error: MessageSchema,
  before: LifecycleSchema,
  after: LifecycleSchema,
  runStatus: z.string(),
  classification: MessageSchema,
  failures: z.array(
    z.object({
      tag: z.string(),
      classification: z.string(),
      detail: z.string(),
    }),
  ),
  receivedCount: z.number().int(),
});
export type StaleContextInputOutput = z.infer<typeof StaleContextInputSchema>;

const StartStartSchema = z.strictObject({
  states: SettledSchema,
  rejected: z.array(z.string()),
  runCount: z.number().int(),
});
export type StartStartOutput = z.infer<typeof StartStartSchema>;

const SaveStartSchema = z.strictObject({
  states: SettledSchema,
  current: LifecycleHeadSchema,
  runCount: z.number().int(),
  body: z.string(),
});
export type SaveStartOutput = z.infer<typeof SaveStartSchema>;

const InputInputSchema = z.strictObject({
  observation: z.string(),
  staleAnswer: z.string(),
  independentWhileActive: z.string(),
  priorUnchanged: z.boolean(),
  linked: z.boolean(),
  retired: z.boolean(),
  states: SettledSchema,
  received: z.array(z.string().nullable()),
});
export type InputInputOutput = z.infer<typeof InputInputSchema>;

const InputCancelSchema = z.strictObject({
  states: SettledSchema,
  receivedCount: z.number().int(),
  beforeCleanupStatus: z.string(),
});
export type InputCancelOutput = z.infer<typeof InputCancelSchema>;

const ProposalCancelSchema = z.strictObject({
  pendingError: z.string(),
  beforeDisposition: z.number().int(),
  finalStatus: z.string(),
});
export type ProposalCancelOutput = z.infer<typeof ProposalCancelSchema>;

const CancelTerminalSchema = z.strictObject({
  error: MessageSchema,
  finalStatus: z.string(),
});
export type CancelTerminalOutput = z.infer<typeof CancelTerminalSchema>;

const ProviderCancelSchema = z.strictObject({
  cancelled: z.string(),
  finalRun: z.string(),
  finalWorkItem: LifecycleHeadSchema,
  completions: z.number().int(),
});
export type ProviderCancelOutput = z.infer<typeof ProviderCancelSchema>;

const ProposalRoleOwnerSchema = z.strictObject({
  rejectError: MessageSchema,
  adoptError: MessageSchema,
  dispositions: z.number().int(),
  adoptionRequests: z.number().int(),
  stage: z.string(),
});
export type ProposalRoleOwnerOutput = z.infer<typeof ProposalRoleOwnerSchema>;

const AdoptInputSchema = z.strictObject({
  states: SettledSchema,
  adoptionRequests: z.number().int(),
  dispositions: z.array(z.string().nullable()),
  receivedCount: z.number().int(),
  content: z.string(),
});
export type AdoptInputOutput = z.infer<typeof AdoptInputSchema>;

const SignoffSourceRaceSchema = z.strictObject({
  states: SettledSchema,
  finalWorkItem: LifecycleHeadSchema,
  sourceUnchanged: z.boolean(),
});
export type SignoffSourceRaceOutput = z.infer<typeof SignoffSourceRaceSchema>;

const AuthorityReconcileRaceSchema = z.strictObject({
  states: SettledSchema,
  finalWorkItem: LifecycleSchema,
});
export type AuthorityReconcileRaceOutput = z.infer<typeof AuthorityReconcileRaceSchema>;

const ResumeActiveRunSchema = z.strictObject({
  error: MessageSchema,
  finalWorkItem: LifecycleHeadSchema,
  runStatus: z.string(),
});
export type ResumeActiveRunOutput = z.infer<typeof ResumeActiveRunSchema>;

const ResumeCurrentnessRaceSchema = z.strictObject({
  error: MessageSchema,
  finalWorkItem: LifecycleHeadSchema,
  taskState: z.string(),
});
export type ResumeCurrentnessRaceOutput = z.infer<typeof ResumeCurrentnessRaceSchema>;

const SourceReadPuritySchema = z.strictObject({
  inspectedChanged: z.boolean(),
  projectionUnchanged: z.boolean(),
  bytesUnchanged: z.boolean(),
  canonicalTitle: z.string(),
});
export type SourceReadPurityOutput = z.infer<typeof SourceReadPuritySchema>;

const ArtifactReadPuritySchema = z.strictObject({
  staleArtifactExcluded: z.boolean(),
  projectionUnchanged: z.boolean(),
  artifactCountUnchanged: z.boolean(),
  bytesUnchanged: z.boolean(),
});
export type ArtifactReadPurityOutput = z.infer<typeof ArtifactReadPuritySchema>;

type ScenarioArgs = readonly string[];
type ScenarioName =
  | "stale-context-start"
  | "stale-context-input"
  | "start-start"
  | "save-start"
  | "input-input"
  | "input-cancel"
  | "proposal-cancel"
  | "cancel-terminal"
  | "provider-cancel"
  | "proposal-role-owner"
  | "adopt-input"
  | "signoff-source-race"
  | "authority-reconcile-race"
  | "resume-active-run"
  | "resume-currentness-race"
  | "source-read-purity"
  | "artifact-read-purity";

const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};

const failureMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Preserve the original `error.orderCode ?? error.message` refusal identity. */
const refusalCode = (error: unknown): string => {
  if (typeof error === "object" && error !== null) {
    if ("orderCode" in error && typeof error.orderCode === "string") return error.orderCode;
    if ("message" in error && typeof error.message === "string") return error.message;
  }
  return String(error);
};

const statesOf = (results: readonly PromiseSettledResult<unknown>[]): z.infer<typeof SettledSchema> =>
  results.map((entry) => entry.status);

const rejectionsOf = (results: readonly PromiseSettledResult<unknown>[]): string[] =>
  results.flatMap((entry) => (entry.status === "rejected" ? [String(entry.reason)] : []));

const drainStageTurns = async (runtime: CoordinatorRuntime): Promise<void> => {
  await Promise.all([...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)));
};

const openRuntime = (
  repositoryRoot: string,
  stateRoot: string,
  binary?: string,
): { database: Database; runtime: CoordinatorRuntime } => {
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  if (binary !== undefined) {
    process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
  }
  const database = openOrderDatabase(stateRoot);
  ensureFixtureProjectSettings(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, {
    version: 5,
    repositoryRoots: [repositoryRoot],
    projectReferences: [{ projectId: "fixture", repositoryRoot, referenceRoots: [] }],
  });
  return { database, runtime };
};

const legacyStagePaths = {
  R1: "docs/r1.md",
  R2: "docs/r2.md",
  DESIGN: "docs/design.md",
  PLAN: "docs/plan.md",
  R3: "docs/r3.md",
} as const;

const legacyAuthorityLayers = {
  R1: "P1",
  R2: "P3",
  DESIGN: "P6",
  PLAN: "P7",
  R3: "P7",
} as const;

/** Signed AWAITING_SIGNOFF fixture prepared and conformed but not yet signed. */
const seedPrepared = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
): Promise<WorkItem> => {
  const work = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
  for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"] as const) {
    const artifact = await currentFileArtifact(
      runtime,
      work,
      legacyStagePaths[stage],
      stage,
      legacyAuthorityLayers[stage],
    );
    await conformStage(runtime, work.id, stage, artifact);
  }
  return work;
};

/** Fully signed fixture (the old seedSignoffScript end state). */
const seedSigned = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
): Promise<WorkItem> => {
  const work = await seedPrepared(runtime, repositoryRoot);
  await signOffFixture(runtime, work.id, "human");
  return work;
};

const staleContextStart = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const work = await seedPrepared(runtime, repository);
  updateWorkItemLifecycle(database, work.id, {
    stage: "PLAN",
    status: "ACTIVE",
    outcome: null,
  });
  const before = getWorkItem(runtime, work.id);
  const runCountBefore = listRuns(runtime, work.id).length;
  writeFileSync(join(repository, "docs", "design.md"), "design changed after conformance\n");
  let error: string | null = null;
  try {
    await startStageRun(runtime, work.id, "INTERACTIVE");
  } catch (caught) {
    error = failureMessage(caught);
  }
  const after = getWorkItem(runtime, work.id);
  const runCountAfter = listRuns(runtime, work.id).length;
  const output = StaleContextStartSchema.parse({
    error,
    before: { stage: before.stage, status: before.status, outcome: before.outcome },
    after: { stage: after.stage, status: after.status, outcome: after.outcome },
    runCountUnchanged: runCountAfter === runCountBefore,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const staleContextInput = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const work = await seedPrepared(runtime, repository);
  updateWorkItemLifecycle(database, work.id, {
    stage: "PLAN",
    status: "ACTIVE",
    outcome: null,
  });
  const before = getWorkItem(runtime, work.id);
  const run = insertRun(runtime, {
    id: newRunId(),
    workItemId: work.id,
    executionTaskId: null,
    stage: "PLAN",
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status: "WAITING_FOR_INPUT",
    attempt: nextAttempt(runtime, work.id, "PLAN", null),
    baselineCommit: await resolveHeadCommit(repository),
    contextHash: sha256Text("stale-input-context"),
    providerSessionId: null,
    terminalClassification: null,
    startedAt: nowIsoDateTime(),
    endedAt: null,
  });
  appendRunEvent(runtime, run.id, {
    tag: "STAGE_STARTED",
    stage: "PLAN",
    mode: "INTERACTIVE",
    contextHash: run.contextHash,
  });
  const requested = appendRunEvent(runtime, run.id, {
    tag: "HUMAN_INPUT_REQUESTED",
    category: "INFORMATION",
    question: "Confirm the current implementation constraint.",
  });
  if (listRunEvents(runtime, run.id).at(-1)?.id !== requested.id)
    throw new TypeError("fixture request is not current");
  writeFileSync(join(repository, "docs", "design.md"), "design changed before human input\n");
  let error: string | null = null;
  try {
    await submitRunInput(runtime, run.id, "Use the current constraint.", requested.id);
  } catch (caught) {
    error = failureMessage(caught);
  }
  const after = getWorkItem(runtime, work.id);
  const finalRun = getRun(runtime, run.id);
  const afterEvents = listRunEvents(runtime, run.id);
  const failures = afterEvents.flatMap((event) => {
    const payload = event.event;
    if (payload.tag !== "PRODUCTIVE_INVOCATION_FAILED") return [];
    return [
      {
        tag: payload.tag,
        classification: payload.classification,
        detail: payload.detail,
      },
    ];
  });
  const output = StaleContextInputSchema.parse({
    error,
    before: { stage: before.stage, status: before.status, outcome: before.outcome },
    after: { stage: after.stage, status: after.status, outcome: after.outcome },
    runStatus: finalRun.status,
    classification: finalRun.terminalClassification,
    failures,
    receivedCount: afterEvents.filter((event) => event.event.tag === "HUMAN_INPUT_RECEIVED")
      .length,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const startStart = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const created = await createWorkItem(runtime, {
    projectId: "fixture",
    schemaId: "change-v1",
    title: "concurrent start",
    concernIds: ["shell"],
  });
  const settled = await Promise.allSettled([
    startStageRun(runtime, created.id, "INTERACTIVE"),
    startStageRun(runtime, created.id, "INTERACTIVE"),
  ]);
  await drainStageTurns(runtime);
  const runs = listRuns(runtime, created.id);
  const active = runs.find(
    (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
  );
  if (active !== undefined) await cancelRun(runtime, active.id);
  const output = StartStartSchema.parse({
    states: statesOf(settled),
    rejected: rejectionsOf(settled),
    runCount: runs.length,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const saveStart = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const created = await createWorkItem(runtime, {
    projectId: "fixture",
    schemaId: "change-v1",
    title: "save versus start",
    concernIds: ["shell"],
  });
  const source = await getWorkItemSource(runtime, created.id);
  const body = source.bodyMarkdown.replace(
    "## Current context\n",
    "## Current context\nSaved before Start wins the mutation guard.\n",
  );
  const settled = await Promise.allSettled([
    saveSourceBody(runtime, created.id, {
      expectedSha256: source.sha256,
      bodyMarkdown: body,
    }),
    startStageRun(runtime, created.id, "INTERACTIVE"),
  ]);
  const current = getWorkItem(runtime, created.id);
  const saved = await getWorkItemSource(runtime, created.id);
  const output = SaveStartSchema.parse({
    states: statesOf(settled),
    current: { stage: current.stage, status: current.status },
    runCount: listRuns(runtime, created.id).length,
    body: saved.bodyMarkdown,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const inputInput = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const created = await createWorkItem(runtime, {
    projectId: "fixture",
    schemaId: "change-v1",
    title: "duplicate input",
    concernIds: ["shell"],
  });
  const predecessor = await startStageRun(runtime, created.id, "INTERACTIVE");
  await Promise.all([...runtime.stageTurnTasks.values()]);
  const priorQuestion = listRunEvents(runtime, predecessor.id).find(
    (event) => event.event.tag === "HUMAN_INPUT_REQUESTED",
  );
  if (
    priorQuestion === undefined ||
    getRun(runtime, predecessor.id).status !== "WAITING_FOR_INPUT"
  )
    throw new Error("fixture missing current required question");
  await stopActiveProvider(runtime, predecessor.id);
  const priorHistory = JSON.stringify(listRunEvents(runtime, predecessor.id));
  const refusal = async (command: () => Promise<unknown>): Promise<string> => {
    try {
      await command();
      return "";
    } catch (error) {
      return refusalCode(error);
    }
  };
  const observation = await refusal(() =>
    observeStageAuthorityCurrentness(runtime, created.id, "R1", predecessor.id),
  );
  const staleAnswer = await refusal(() =>
    submitRunInput(runtime, predecessor.id, "stale answer", priorQuestion.id),
  );
  const independentWhileActive = await refusal(() =>
    startStageRun(runtime, created.id, {
      mode: "INTERACTIVE",
      expectedTerminalRunId: predecessor.id,
    }),
  );
  const priorUnchanged =
    JSON.stringify(listRunEvents(runtime, predecessor.id)) === priorHistory;
  const run = await startStageRun(runtime, created.id, {
    mode: "INTERACTIVE",
    continueFromRunId: predecessor.id,
    expectedAdoptedArtifactRefId: null,
  });
  await Promise.all([...runtime.stageTurnTasks.values()]);
  const linked = listRunEvents(runtime, run.id).some(
    (event) =>
      event.event.tag === "STAGE_STARTED" &&
      "continuedFromRunId" in event.event &&
      event.event.continuedFromRunId === predecessor.id,
  );
  const retired = getRun(runtime, predecessor.id).status === "CANCELLED";
  const request = listRunEvents(runtime, run.id).find(
    (event) => event.event.tag === "HUMAN_INPUT_REQUESTED",
  );
  if (request === undefined || getRun(runtime, run.id).status !== "WAITING_FOR_INPUT")
    throw new Error("fixture failed to reach exact live required input");
  const settled = await Promise.allSettled([
    submitRunInput(runtime, run.id, "first answer", request.id),
    submitRunInput(runtime, run.id, "second answer", request.id),
  ]);
  await drainStageTurns(runtime);
  const current = getRun(runtime, run.id);
  if (current.status === "RUNNING" || current.status === "WAITING_FOR_INPUT")
    await cancelRun(runtime, run.id);
  const received = listRunEvents(runtime, run.id).flatMap((event) =>
    event.event.tag === "HUMAN_INPUT_RECEIVED" ? [event.event.text] : [],
  );
  const output = InputInputSchema.parse({
    observation,
    staleAnswer,
    independentWhileActive,
    priorUnchanged,
    linked,
    retired,
    states: statesOf(settled),
    received,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const inputCancel = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repository, state, binary);
  const providerRelease = join(dirname(binary), "provider-release");
  const created = await createWorkItem(runtime, {
    projectId: "fixture",
    schemaId: "change-v1",
    title: "input versus cancel",
    concernIds: ["shell"],
  });
  promoteIdeaToR1(database, created.id);
  const workItem = getWorkItem(runtime, created.id);
  const context = await resolveStageContext(runtime, workItem, "R1");
  const run = insertRun(runtime, {
    id: newRunId(),
    workItemId: workItem.id,
    executionTaskId: null,
    stage: "R1",
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status: "WAITING_FOR_INPUT",
    attempt: 1,
    baselineCommit: await resolveHeadCommit(repository),
    contextHash: context.contextHash,
    providerSessionId: null,
    terminalClassification: null,
    startedAt: nowIsoDateTime(),
    endedAt: null,
  });
  appendRunEvent(runtime, run.id, {
    tag: "STAGE_STARTED",
    stage: "R1",
    mode: "INTERACTIVE",
    contextHash: context.contextHash,
  });
  const request = appendRunEvent(runtime, run.id, {
    tag: "HUMAN_INPUT_REQUESTED",
    category: "INFORMATION",
    question: "Answer before cancel",
  });
  const input = submitRunInput(runtime, run.id, "accepted answer", request.id);
  const cancel = cancelRun(runtime, run.id);
  const settled = await Promise.allSettled([input, cancel]);
  writeFileSync(providerRelease, "release");
  await drainStageTurns(runtime);
  const beforeCleanup = getRun(runtime, run.id);
  if (
    beforeCleanup.status === "RUNNING" ||
    beforeCleanup.status === "WAITING_FOR_INPUT"
  )
    await cancelRun(runtime, run.id);
  const output = InputCancelSchema.parse({
    states: statesOf(settled),
    receivedCount: listRunEvents(runtime, run.id).filter(
      (event) => event.event.tag === "HUMAN_INPUT_RECEIVED",
    ).length,
    beforeCleanupStatus: beforeCleanup.status,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const proposalCancel = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const created = await createWorkItem(runtime, {
    projectId: "fixture",
    schemaId: "change-v1",
    title: "proposal cancel",
    concernIds: ["shell"],
  });
  promoteIdeaToR1(database, created.id);
  const run = insertRun(runtime, {
    id: newRunId(),
    workItemId: created.id,
    executionTaskId: null,
    stage: "R1",
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status: "RUNNING",
    attempt: 1,
    baselineCommit: await resolveHeadCommit(repository),
    contextHash: sha256Text("proposal-cancel"),
    providerSessionId: null,
    terminalClassification: null,
    startedAt: nowIsoDateTime(),
    endedAt: null,
  });
  appendRunEvent(runtime, run.id, {
    tag: "STAGE_STARTED",
    stage: "R1",
    mode: "INTERACTIVE",
    contextHash: run.contextHash,
  });
  appendRunEvent(runtime, run.id, {
    tag: "AGENT_MESSAGE_FINAL",
    text: "Review this proposal",
    evidence: [],
  });
  const proposal = appendRunEvent(runtime, run.id, {
    tag: "ARTIFACT_PROPOSAL_CREATED",
    targetPath: "docs/r1.md",
    baseSha256: null,
    role: "R1",
    authorityLayer: "P1",
    unifiedDiff: "--- a/docs/r1.md\n+++ b/docs/r1.md\n@@ -1 +1 @@\n-old\n+new\n",
    rationale: "Update research",
    supersedesProposalEventId: null,
  });
  let pendingError = "";
  try {
    await cancelRun(runtime, run.id);
  } catch (error) {
    pendingError = failureMessage(error);
  }
  const beforeDisposition = listRunEvents(runtime, run.id).filter(
    (event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED",
  ).length;
  appendRunEvent(runtime, run.id, {
    tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
    proposalEventId: proposal.id,
    disposition: "REJECTED",
    adoptedArtifactRefId: null,
  });
  const cancelled = await cancelRun(runtime, run.id);
  const output = ProposalCancelSchema.parse({
    pendingError,
    beforeDisposition,
    finalStatus: cancelled.status,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const cancelTerminal = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const created = await createWorkItem(runtime, {
    projectId: "fixture",
    schemaId: "change-v1",
    title: "terminal cancel",
    concernIds: ["shell"],
  });
  const run = insertRun(runtime, {
    id: newRunId(),
    workItemId: created.id,
    executionTaskId: null,
    stage: "R1",
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status: "COMPLETED",
    attempt: 1,
    baselineCommit: await resolveHeadCommit(repository),
    contextHash: sha256Text("terminal-cancel"),
    providerSessionId: null,
    terminalClassification: null,
    startedAt: nowIsoDateTime(),
    endedAt: nowIsoDateTime(),
  });
  let error: string | null = null;
  try {
    await cancelRun(runtime, run.id);
  } catch (caught) {
    error = failureMessage(caught);
  }
  const output = CancelTerminalSchema.parse({
    error,
    finalStatus: getRun(runtime, run.id).status,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const providerCancel = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repository, state, binary);
  const providerStarted = join(dirname(binary), "provider-started");
  const providerRelease = join(dirname(binary), "provider-release");
  const created = await createWorkItem(runtime, {
    projectId: "fixture",
    schemaId: "change-v1",
    title: "provider finalization versus cancel",
    concernIds: ["shell"],
  });
  const run = await startStageRun(runtime, created.id, "INTERACTIVE");
  for (
    let attempt = 0;
    attempt < 500 && !existsSync(providerStarted);
    attempt += 1
  ) {
    await Bun.sleep(10);
  }
  const cancelled = await cancelRun(runtime, run.id);
  writeFileSync(providerRelease, "release");
  await drainStageTurns(runtime);
  const finalRun = getRun(runtime, run.id);
  const finalWorkItem = getWorkItem(runtime, created.id);
  const output = ProviderCancelSchema.parse({
    cancelled: cancelled.status,
    finalRun: finalRun.status,
    finalWorkItem: { stage: finalWorkItem.stage, status: finalWorkItem.status },
    completions: listRunEvents(runtime, run.id).filter(
      (event) => event.event.tag === "STAGE_COMPLETED",
    ).length,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const proposalRoleOwner = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const created = await createWorkItem(runtime, {
    projectId: "fixture",
    schemaId: "change-v1",
    title: "proposal role ownership",
    concernIds: ["shell"],
  });
  promoteIdeaToR1(database, created.id);
  const workItem = getWorkItem(runtime, created.id);
  const contextHash = sha256Text("proposal-role-owner");
  const run = insertRun(runtime, {
    id: newRunId(),
    workItemId: workItem.id,
    executionTaskId: null,
    stage: "R1",
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status: "RUNNING",
    attempt: 1,
    baselineCommit: await resolveHeadCommit(repository),
    contextHash,
    providerSessionId: null,
    terminalClassification: null,
    startedAt: nowIsoDateTime(),
    endedAt: null,
  });
  appendRunEvent(runtime, run.id, {
    tag: "STAGE_STARTED",
    stage: "R1",
    mode: "INTERACTIVE",
    contextHash,
  });
  appendRunEvent(runtime, run.id, {
    tag: "AGENT_MESSAGE_FINAL",
    text: "invalid proposal follows",
    evidence: [],
  });
  const proposal = appendRunEvent(runtime, run.id, {
    tag: "ARTIFACT_PROPOSAL_CREATED",
    targetPath: `docs/order/work-items/${workItem.id}/requirements.md`,
    baseSha256: null,
    role: "R2",
    authorityLayer: "P3",
    unifiedDiff: "--- /dev/null\n+++ requirements.md\n@@ -0,0 +1 @@\n+invalid\n",
    rationale: "must be rejected because the R1 Run cannot own R2 authority",
    supersedesProposalEventId: null,
  });
  let rejectError: string | null = null;
  try {
    rejectArtifactProposal(runtime, proposal.id);
  } catch (caught) {
    rejectError = failureMessage(caught);
  }
  let adoptError: string | null = null;
  try {
    await adoptArtifactProposal(runtime, proposal.id);
  } catch (caught) {
    adoptError = failureMessage(caught);
  }
  const events = listRunEvents(runtime, run.id);
  const output = ProposalRoleOwnerSchema.parse({
    rejectError,
    adoptError,
    dispositions: events.filter(
      (event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED",
    ).length,
    adoptionRequests: events.filter(
      (event) => event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
    ).length,
    stage: getWorkItem(runtime, workItem.id).stage,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const adoptInput = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const created = await createWorkItem(runtime, {
    projectId: "fixture",
    schemaId: "change-v1",
    title: "adopt versus input",
    concernIds: ["shell"],
  });
  promoteIdeaToR1(database, created.id);
  const workItem = getWorkItem(runtime, created.id);
  const proposalPath = `docs/order/work-items/${workItem.id}/research.md`;
  const absoluteProposal = join(repository, proposalPath);
  writeFileSync(absoluteProposal, "accepted\n");
  const proposalDiff = Bun.spawnSync(
    ["git", "diff", "--no-index", "--binary", "--", "/dev/null", proposalPath],
    { cwd: repository, stdout: "pipe", stderr: "pipe" },
  );
  if (proposalDiff.exitCode !== 1) throw new TypeError("failed to create proposal diff");
  const diff = new TextDecoder().decode(proposalDiff.stdout);
  rmSync(absoluteProposal);
  const contextHash = `sha256:${"a".repeat(64)}`;
  const run = insertRun(runtime, {
    id: newRunId(),
    workItemId: workItem.id,
    executionTaskId: null,
    stage: "R1",
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status: "RUNNING",
    attempt: 1,
    baselineCommit: await resolveHeadCommit(repository),
    contextHash,
    providerSessionId: null,
    terminalClassification: null,
    startedAt: nowIsoDateTime(),
    endedAt: null,
  });
  appendRunEvent(runtime, run.id, {
    tag: "STAGE_STARTED",
    stage: "R1",
    mode: "INTERACTIVE",
    contextHash,
  });
  appendRunEvent(runtime, run.id, {
    tag: "AGENT_MESSAGE_FINAL",
    text: "proposal follows",
    evidence: [],
  });
  const proposal = appendRunEvent(runtime, run.id, {
    tag: "ARTIFACT_PROPOSAL_CREATED",
    targetPath: proposalPath,
    baseSha256: null,
    role: "R1",
    authorityLayer: null,
    unifiedDiff: diff,
    rationale: "adopt exactly once",
    supersedesProposalEventId: null,
  });
  const settled = await Promise.allSettled([
    adoptArtifactProposal(runtime, proposal.id),
    submitRunInput(runtime, run.id, "must not be accepted", null),
  ]);
  const events = listRunEvents(runtime, run.id);
  const output = AdoptInputSchema.parse({
    states: statesOf(settled),
    adoptionRequests: events.filter(
      (event) => event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
    ).length,
    dispositions: events.flatMap((event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
        ? [event.event.disposition]
        : [],
    ),
    receivedCount: events.filter((event) => event.event.tag === "HUMAN_INPUT_RECEIVED")
      .length,
    content: readFileSync(absoluteProposal, "utf8"),
  });
  console.log(JSON.stringify(output));
  database.close();
};

const signoffSourceRace = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const work = await seedPrepared(runtime, repository);
  const currentSource = await getWorkItemSource(runtime, work.id);
  const proposedBody = currentSource.bodyMarkdown.replace(
    "## Current context\\n",
    "## Current context\\nThis source change must lose to sign-off.\\n",
  );
  const inspected = await computeSignoffPackage(runtime, work.id);
  const settled = await Promise.allSettled([
    signOffWorkItem(runtime, work.id, inspected.packageHash, "race operator"),
    saveSourceBody(runtime, work.id, {
      expectedSha256: currentSource.sha256,
      bodyMarkdown: proposedBody,
    }),
  ]);
  const finalWorkItem = getWorkItem(runtime, work.id);
  const finalSource = await getWorkItemSource(runtime, work.id);
  const output = SignoffSourceRaceSchema.parse({
    states: statesOf(settled),
    finalWorkItem: { stage: finalWorkItem.stage, status: finalWorkItem.status },
    sourceUnchanged: finalSource.sha256 === currentSource.sha256,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const authorityReconcileRace = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const work = await seedPrepared(runtime, repository);
  writeFileSync(
    join(repository, "docs", "plan.md"),
    "plan changed before authority reconciliation\n",
  );
  const settled = await Promise.allSettled([
    reconcileWorkItemAuthority(runtime, work.id, "PLAN"),
    reconcileWorkItemAuthority(runtime, work.id, "PLAN"),
  ]);
  const finalWorkItem = getWorkItem(runtime, work.id);
  const output = AuthorityReconcileRaceSchema.parse({
    states: statesOf(settled),
    finalWorkItem: {
      stage: finalWorkItem.stage,
      status: finalWorkItem.status,
      outcome: finalWorkItem.outcome,
    },
  });
  console.log(JSON.stringify(output));
  database.close();
};

const resumeActiveRun = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const work = await seedPrepared(runtime, repository);
  updateWorkItemLifecycle(database, work.id, {
    stage: "PLAN",
    status: "BLOCKED",
    outcome: null,
  });
  const active = insertRun(runtime, {
    id: newRunId(),
    workItemId: work.id,
    executionTaskId: null,
    stage: "PLAN",
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status: "RUNNING",
    attempt: nextAttempt(runtime, work.id, "PLAN", null),
    baselineCommit: await resolveHeadCommit(repository),
    contextHash: sha256Text("blocked-active-run"),
    providerSessionId: null,
    terminalClassification: null,
    startedAt: nowIsoDateTime(),
    endedAt: null,
  });
  let error: string | null = null;
  try {
    await resumeWorkItem(runtime, work.id);
  } catch (caught) {
    error = failureMessage(caught);
  }
  const finalWorkItem = getWorkItem(runtime, work.id);
  const output = ResumeActiveRunSchema.parse({
    error,
    finalWorkItem: { stage: finalWorkItem.stage, status: finalWorkItem.status },
    runStatus: getRun(runtime, active.id).status,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const resumeCurrentnessRace = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const work = await seedSigned(runtime, repository);
  const task = (await listExecutionTasks(runtime, work.id))[0];
  if (task === undefined) throw new TypeError("fixture lacks an execution task");
  database
    .query("UPDATE executionTasks SET state='BLOCKED' WHERE id=?1")
    .run(task.id);
  updateWorkItemLifecycle(database, work.id, {
    stage: "EXECUTION",
    status: "BLOCKED",
    outcome: null,
  });
  const resume = resumeWorkItem(runtime, work.id, task.id);
  writeFileSync(
    join(repository, "docs", "plan.md"),
    "plan changed during resume admission\n",
  );
  let error: string | null = null;
  try {
    await resume;
  } catch (caught) {
    error = failureMessage(caught);
  }
  const finalWorkItem = getWorkItem(runtime, work.id);
  const finalTask = (await listExecutionTasks(runtime, work.id))[0];
  if (finalTask === undefined) throw new TypeError("fixture lost its execution task");
  const output = ResumeCurrentnessRaceSchema.parse({
    error,
    finalWorkItem: { stage: finalWorkItem.stage, status: finalWorkItem.status },
    taskState: finalTask.state,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const sourceReadPurity = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const created = await createWorkItem(runtime, {
    projectId: "fixture",
    schemaId: "change-v1",
    title: "source read purity",
    concernIds: ["shell"],
  });
  const source = readWorkItemSource(created.repositoryRoot, created.sourcePath);
  const changed = replaceWorkItemSourceFile(
    created.repositoryRoot,
    source.path,
    source.sha256,
    source.markdown.replace(
      "# source read purity",
      "# externally changed source read purity",
    ),
  );
  if (changed.tag !== "UPDATED")
    throw new TypeError("external source fixture update failed");
  const absolute = join(created.repositoryRoot, created.sourcePath);
  const bytesBefore = readFileSync(absolute, "utf8");
  const projectionBefore = getWorkItem(runtime, created.id);
  const inspected = await getWorkItemSource(runtime, created.id);
  const projectionAfter = getWorkItem(runtime, created.id);
  const bytesAfter = readFileSync(absolute, "utf8");
  const output = SourceReadPuritySchema.parse({
    inspectedChanged: inspected.sha256 !== projectionBefore.sourceSha256,
    projectionUnchanged:
      JSON.stringify(projectionAfter) === JSON.stringify(projectionBefore),
    bytesUnchanged: bytesAfter === bytesBefore,
    canonicalTitle: projectionAfter.title,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const artifactReadPurity = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const { database, runtime } = openRuntime(repository, state);
  const created = await createWorkItem(runtime, {
    projectId: "fixture",
    schemaId: "change-v1",
    title: "artifact read purity",
    concernIds: ["shell"],
  });
  promoteIdeaToR1(database, created.id);
  const workItem = getWorkItem(runtime, created.id);
  const canonical = await currentFileArtifact(
    runtime,
    workItem,
    "docs/r1.md",
    "R1",
    "P1",
  );
  writeFileSync(join(repository, "docs", "r1.md"), "externally changed r1\n");
  const bytesBefore = readFileSync(join(repository, "docs", "r1.md"), "utf8");
  const projectionBefore = getWorkItem(runtime, created.id);
  const artifactCountBefore = listArtifacts(runtime, created.id).length;
  const current = await listCurrentLifecycleArtifacts(runtime, created.id);
  const projectionAfter = getWorkItem(runtime, created.id);
  const artifactCountAfter = listArtifacts(runtime, created.id).length;
  const bytesAfter = readFileSync(join(repository, "docs", "r1.md"), "utf8");
  const output = ArtifactReadPuritySchema.parse({
    staleArtifactExcluded: !current.some((artifact) => artifact.id === canonical.id),
    projectionUnchanged:
      JSON.stringify(projectionAfter) === JSON.stringify(projectionBefore),
    artifactCountUnchanged: artifactCountAfter === artifactCountBefore,
    bytesUnchanged: bytesAfter === bytesBefore,
  });
  console.log(JSON.stringify(output));
  database.close();
};

const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "stale-context-start":
      return staleContextStart(args);
    case "stale-context-input":
      return staleContextInput(args);
    case "start-start":
      return startStart(args);
    case "save-start":
      return saveStart(args);
    case "input-input":
      return inputInput(args);
    case "input-cancel":
      return inputCancel(args);
    case "proposal-cancel":
      return proposalCancel(args);
    case "cancel-terminal":
      return cancelTerminal(args);
    case "provider-cancel":
      return providerCancel(args);
    case "proposal-role-owner":
      return proposalRoleOwner(args);
    case "adopt-input":
      return adoptInput(args);
    case "signoff-source-race":
      return signoffSourceRace(args);
    case "authority-reconcile-race":
      return authorityReconcileRace(args);
    case "resume-active-run":
      return resumeActiveRun(args);
    case "resume-currentness-race":
      return resumeCurrentnessRace(args);
    case "source-read-purity":
      return sourceReadPurity(args);
    case "artifact-read-purity":
      return artifactReadPurity(args);
    default:
      throw new TypeError(`unknown daemon command scenario: ${String(name)}`);
  }
};

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
