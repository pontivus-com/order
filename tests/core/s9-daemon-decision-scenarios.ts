/**
 * Bun-only scenario child for the §9 stage-decision proof. Every value in the
 * JSON result is a canonical fact or id read back from production storage;
 * no database handle, runtime or provider object crosses this process boundary.
 * The signed WorkItem fixture is produced by the released daemon-fixtures.ts
 * owner, never by a copied seed program.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { z } from "zod";

import {
  AgentInstructionsConfigV3Schema,
  ProviderDiagnosticRecordSchema,
  RunSchema,
  ProjectIdSchema,
  ProjectWorkflowSettingsSchema,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  type StageDecisionCommand,
  type WorkItem,
} from "../../src/core/contracts.ts";
import { stageEntryHead, stageEntryIsConsumed } from "../../src/core/stage-admission.ts";
import { allowedR1CompletionsForSchema, workItemDocumentPath } from "../../src/core/work-item-source.ts";
import { currentFileArtifact } from "../../src/daemon/authority.ts";
import { cancelRun } from "../../src/daemon/run-control.ts";
import {
  createWorkItem,
  getWorkItem,
  recoverInterruptedRuns,
  runCoordinatorTick,
  stopCoordinatorScheduler,
} from "../../src/daemon/coordinator.ts";
import { recordInstructionBinding } from "../../src/daemon/instruction-binding.ts";
import { readReferencedEvidence } from "../../src/daemon/run-evidence.ts";
import { stageCompletionOutcomes } from "../../src/daemon/stage-prompt.ts";
import { adoptArtifactProposalUnlocked } from "../../src/daemon/proposal-publication.ts";
import { submitStageDecisionUnlocked } from "../../src/daemon/stage-settlement.ts";
import {
  acceptedStageConformanceDecision,
  pendingStageEntry,
  recordStageEntry,
} from "../../src/daemon/run-history.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../../src/daemon/runtime.ts";
import {
  appendRunEvent,
  getRun,
  insertRun,
  listRunEvents,
  listRuns,
  nextAttempt,
  stopActiveProvider,
  updateRun,
} from "../../src/daemon/run.ts";
import {
  recoverStageContinuation,
  startAcceptedConformanceRun,
  startStageRun,
  submitStageDecision,
  wakePendingStageEntry,
} from "../../src/daemon/stage.ts";
import {
  readAgentInstructionsState,
  writeAgentInstructionsExpected,
} from "../../src/shell/agent-instructions-config.ts";
import { buildOrderConfig, readOrderConfig, writeOrderConfig } from "../../src/shell/config.ts";
import { resolveHeadCommit } from "../../src/shell/repository.ts";
import { claimStateRootCustody, newRunEventId, newRunId, nowIsoDateTime, sha256Text } from "../../src/shell/runtime.ts";
import {
  closeOrderDatabase,
  loadArtifact,
  openOrderDatabase,
  promoteIdeaToR1,
  updateWorkItemLifecycle,
} from "../../src/shell/sqlite.ts";
import { conformStage, prepareSignoffFixture, signOffFixture } from "../daemon-fixtures.ts";

// Canonical fact projections. They are derived schemas, not hand-written
// success summaries: every field is an id/count/byte fact read from storage.
const RefusalSchema = z.object({ message: z.string(), unchanged: z.boolean() }).nullable();

const DecisionScenarioSchema = z.strictObject({
  recorded: z.object({
    tag: z.string(),
    owningStage: z.string(),
    outcomeEventId: z.string(),
    proposalEventId: z.string(),
  }),
  sequence: z.number().int(),
  expectedSequence: z.number().int(),
  draftQuestionCoexist: z.boolean(),
  questionAnswered: z.boolean(),
  conformance: z.object({
    continuedFromRunId: z.string().nullable(),
    acceptedDecisionEventId: z.string().nullable(),
  }),
  acceptedDecisionId: z.string().nullable(),
  acceptedOutcomeId: z.string().nullable(),
  predecessorRetired: z.boolean(),
  adopted: z.boolean(),
  stage: z.string(),
  bytes: z.string(),
  duplicateConformance: z.boolean(),
  linkedDraftAccepted: z.boolean(),
  recoveryBoundary: z.enum(["DECISION_COMMITTED", "ADOPTED"]).nullable(),
  preRecoveryRunCount: z.number().int().nullable(),
  cancelledBeforeRecoveryNoEffect: z.boolean().nullable(),
  cancelledAfterRecoveryNoEffect: z.boolean().nullable(),
  exactAcceptCount: z.number().int(),
  linkedConformanceCount: z.number().int(),
  refusals: z.object({ stale: RefusalSchema, foreignRun: RefusalSchema, foreignTarget: RefusalSchema }),
});
export type DecisionScenarioOutput = z.infer<typeof DecisionScenarioSchema>;

// The existing ACCEPT fixture also drives a real provider-shutdown boundary.
// These are read-back canonical Run/event facts, not an alternative state.
const ShutdownAcceptedSchema = z.strictObject({
  acceptedDecisionId: z.string(),
  linkedRunId: z.string(),
  beforeStopStatus: z.string(),
  afterStopStatus: z.string(),
  afterStopClassification: z.string().nullable(),
  afterWakeStatus: z.string(),
  afterWakeClassification: z.string().nullable(),
  exactAcceptCount: z.number().int(),
  fabricatedCompletion: z.boolean(),
  providerFailureRecorded: z.boolean(),
  physicalDrainComplete: z.boolean(),
  retry: z.object({
    interruptedStatus: z.string(),
    interruptedClassification: z.string().nullable(),
    predecessorRunId: z.string().nullable(),
    acceptedDecisionId: z.string().nullable(),
    attempt: z.number().int(),
    linkedStartCount: z.number().int(),
    consentCount: z.number().int(),
    rejectedDuplicate: z.boolean(),
    stage: z.string(),
  }).nullable(),
});
export type ShutdownAcceptedOutput = z.infer<typeof ShutdownAcceptedSchema>;

// P0-03: fresh-process cold recovery is observed through the actual daemon,
// SQLite and causal events, not the in-process continuation seam.
const ColdAcceptedSchema = z.strictObject({
  boundary: z.enum(["DECISION_COMMITTED", "ADOPTED"]),
  preRestartRunCount: z.number().int(),
  acceptedDecisionId: z.string(),
  beforeBootLinkedCount: z.number().int(),
  afterTickLinkedCount: z.number().int(),
  afterRepeatLinkedCount: z.number().int(),
  persistedLinkedCount: z.number().int(),
  persistedAcceptCount: z.number().int(),
  adoptedCount: z.number().int(),
  predecessorRetired: z.boolean(),
  linkedPredecessorId: z.string().nullable(),
  linkedDecisionId: z.string().nullable(),
  stage: z.string(),
  fabricatedCompletion: z.boolean(),
  outputBytes: z.string(),
});
export type ColdAcceptedOutput = z.infer<typeof ColdAcceptedSchema>;

const PostLinkedCrashMarkerSchema = z.strictObject({
  workItemId: z.string(),
  predecessorRunId: z.string(),
  linkedRunId: z.string(),
  acceptedDecisionId: z.string(),
  adoptedArtifactRefId: z.string(),
  targetPath: z.string(),
});

const PostLinkedRecoverySchema = z.strictObject({
  beforeLinkedCount: z.number().int(),
  afterLinkedCount: z.number().int(),
  repeatedLinkedCount: z.number().int(),
  acceptedCount: z.number().int(),
  adoptedCount: z.number().int(),
  exactContinuation: z.boolean(),
  held: z.boolean(),
  cancelRefused: z.boolean(),
  independentStartRefused: z.boolean(),
  stage: z.string(),
  falseCompletion: z.boolean(),
});
export type PostLinkedRecoveryOutput = z.infer<typeof PostLinkedRecoverySchema>;

const TerminalPrecommitCrashMarkerSchema = z.strictObject({
  workItemId: z.string(),
  acceptedDecisionId: z.string(),
  predecessorRunId: z.string(),
  linkedRunId: z.string(),
  adoptedArtifactRefId: z.string(),
  targetPath: z.string(),
});

const TerminalPrecommitRecoverySchema = z.strictObject({
  beforeStage: z.string(),
  beforeStatus: z.string(),
  classifiedStatus: z.string(),
  classifiedReason: z.string().nullable(),
  afterStage: z.string(),
  acceptedCount: z.number().int(),
  adoptedCount: z.number().int(),
  linkedCount: z.number().int(),
  completionCount: z.number().int(),
  conformanceCount: z.number().int(),
  entryCount: z.number().int(),
  repeatEntryCount: z.number().int(),
  successorCount: z.number().int(),
  repeatSuccessorCount: z.number().int(),
  entryPending: z.boolean(),
  independentStartRefused: z.boolean(),
});
export type TerminalPrecommitRecoveryOutput = z.infer<typeof TerminalPrecommitRecoverySchema>;

const TerminalSettlementSchema = z.strictObject({
  acceptedDecisionId: z.string(),
  conformanceRunId: z.string(),
  settlementEntryId: z.string(),
  settlementCompletionId: z.string(),
  settlementProofId: z.string(),
  settledRunStatus: z.string(),
  settledStage: z.string(),
  completionCount: z.number().int(),
  conformanceCount: z.number().int(),
  exactAcceptCount: z.number().int(),
  entryBindsCompletion: z.boolean(),
  entryBindsConformance: z.boolean(),
  entryWasPending: z.boolean(),
  beforeRestartSuccessors: z.number().int(),
  afterRestartSuccessors: z.number().int(),
  afterRepeatTickSuccessors: z.number().int(),
  restoredStage: z.string(),
  originalRunStillCompleted: z.boolean(),
  finalAcceptCount: z.number().int(),
  finalCompletionCount: z.number().int(),
  finalConformanceCount: z.number().int(),
  successorEntryConsumed: z.boolean(),
});
export type TerminalSettlementOutput = z.infer<typeof TerminalSettlementSchema>;

const HumanLedR1RefusalSchema = z.strictObject({
  schemaId: z.enum(["change-v1", "change-v2", "defect-v1", "defect-v2"]),
  attemptedOutcome: z.enum(["DISPROVEN", "DUPLICATE", "ALREADY_SATISFIED"]),
  historicAllowed: z.boolean(),
  currentAllowed: z.array(z.string()),
  refusal: z.object({ message: z.string(), unchanged: z.boolean() }),
  stage: z.string(),
  outcome: z.string().nullable(),
  decisionEvents: z.number().int(),
  sourceUnchanged: z.boolean(),
});
export type HumanLedR1Refusal = z.infer<typeof HumanLedR1RefusalSchema>;

const ReturnScenarioSchema = z.strictObject({
  recorded: z.object({
    tag: z.string(),
    owningStage: z.string(),
    decision: z.object({ tag: z.string(), returnTo: z.string(), reason: z.string() }),
  }),
  rejected: z.string().nullable(),
  rejectedProposal: z.boolean(),
  adoptedRef: z.string().nullable(),
  terminalUnchanged: z.boolean(),
  stage: z.string(),
  status: z.string(),
  successorCount: z.number().int(),
  entryBindsDecision: z.boolean(),
  draftUnpublished: z.boolean(),
});
export type ReturnScenarioOutput = z.infer<typeof ReturnScenarioSchema>;

const SuccessorSchema = z.object({
  runId: z.string(),
  startedId: z.string(),
  entryEventId: z.string(),
  initialEntry: z.boolean(),
});
type Successor = z.infer<typeof SuccessorSchema>;

const ReturnFactSchema = z.object({
  decisionId: z.string(),
  entryId: z.string(),
  from: z.string(),
  to: z.string(),
  cause: z.string(),
  causeDecisionId: z.string(),
  previousEntryEventId: z.string().nullable(),
  successors: z.array(SuccessorSchema),
  terminalStatus: z.string(),
  draftRejected: z.boolean(),
});
type ReturnFact = z.infer<typeof ReturnFactSchema>;

const ApiT03ScenarioSchema = z.strictObject({
  returns: z.tuple([ReturnFactSchema, ReturnFactSchema]),
  crash: z.object({
    entryId: z.string(),
    previousEntryEventId: z.string().nullable(),
    pendingBefore: z.string().nullable(),
    wakeRunId: z.string().nullable(),
    successors: z.array(SuccessorSchema),
    repeatRunId: z.string().nullable(),
  }),
  restart: z.object({
    entryId: z.string(),
    successors: z.array(SuccessorSchema),
    runsBefore: z.number().int(),
    runsAfter: z.number().int(),
  }),
  chain: z.object({
    headId: z.string().nullable(),
    consumed: z.array(z.boolean()),
    entryIds: z.array(z.string()),
    previousEntryEventIds: z.array(z.string().nullable()),
    decisionCount: z.number().int(),
    adoptedCount: z.number().int(),
    syntheticInputCount: z.number().int(),
  }),
  bytes: z.tuple([z.string(), z.string()]),
  olderR1Id: z.string(),
});
export type ApiT03ScenarioOutput = z.infer<typeof ApiT03ScenarioSchema>;

type ScenarioArgs = readonly string[];

const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};

const openRuntime = (repositoryRoot: string, stateRoot: string, binary: string) => {
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
  process.env.PONTIVUS_ORDER_OPENCODE_MODEL = "opencode/glm-5.3-flash-free";
  const database = openOrderDatabase(stateRoot);
  // Strict v5 OrderConfig + strict v3 AgentInstructionsConfigV3: the one
  // registered Project "fixture" is fenced to its exact canonical Git root.
  // The strict selector admits no global/default fallback, so every successor
  // binding must resolve against this exact row rather than a stale fixture.
  const projectId = ProjectIdSchema.parse("fixture");
  const config = buildOrderConfig([repositoryRoot], [
    { projectId, repositoryRoot, referenceRoots: [] },
  ]);
  writeOrderConfig(stateRoot, config);
  const current = readAgentInstructionsState(stateRoot);
  const configuration = AgentInstructionsConfigV3Schema.parse({
    ...current.configuration,
    projectSettings: [
      ProjectWorkflowSettingsSchema.parse({
        projectId,
        repositoryRoot,
        defaultModel: { providerID: "opencode", id: "glm-5.3-flash-free" },
        assignmentOverrides: [],
        assignmentModels: [],
        promptOverrides: [],
        skillOverrides: [],
      }),
    ],
  });
  if (writeAgentInstructionsExpected(stateRoot, current.sha256, configuration) === null)
    throw new TypeError("fixture Project settings row could not be adopted");
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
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

/** The signed AWAITING_SIGNOFF WorkItem, previously built by seedSignoffScript,
 * now owned by the released typed fixture module. */
const seedSignedFixture = async (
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
  await signOffFixture(runtime, work.id, "human");
  return work;
};

const acceptLinkedScenario = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const schemaId = z.enum(["change-v1", "change-v2", "defect-v1", "defect-v2"]).parse(args[3] ?? "change-v1");
  const outcome = z.enum(["CONFIRMED", "DISPROVEN", "DUPLICATE", "ALREADY_SATISFIED"]).parse(args[4] ?? "CONFIRMED");
  const coldRestart = args[5] === "decision-cold" || args[5] === "adopted-cold";
  if (args[5] === "shutdown" || args[5] === "shutdown-retry" ||
    args[5] === "settlement-restart" || coldRestart) claimStateRootCustody(state);
  const { database, runtime } = openRuntime(repository, state, binary);
  let databaseClosed = false;
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId,
      title: "S9 decision",
      concernIds: [],
    });
    promoteIdeaToR1(database, created.id);
    const work = getWorkItem(runtime, created.id);
    const baseline = await resolveHeadCommit(repository);
    const target = workItemDocumentPath("docs/order/work-items", work.id, "R1");
    mkdirSync(dirname(join(repository, target)), { recursive: true });
    const oldText = "# R1 base\n";
    writeFileSync(join(repository, target), oldText);
    const diff = `--- a/${target}\n+++ b/${target}\n@@ -1 +1 @@\n-# R1 base\n+# R1 accepted\n`;
    const model = { providerID: "opencode", id: "glm-5.3-flash-free" };
    let run: Run = insertRun(runtime, {
      id: newRunId(),
      workItemId: work.id,
      executionTaskId: null,
      stage: "R1",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: nextAttempt(runtime, work.id, "R1", null),
      baselineCommit: baseline,
      contextHash: sha256Text("s9 decision"),
      providerSessionId: null,
      terminalClassification: null,
      startedAt: nowIsoDateTime(),
      endedAt: null,
    });
    const instructionMarkdown = "# Fixture instruction\n";
    const bind = (owner: Run, predecessorId: Run["id"] | null = null): void => {
      recordInstructionBinding(runtime, owner, {
        workItemId: work.id,
        approvalId: null,
        executionTaskId: null,
        baselineCommit: baseline,
        configurationSha256: sha256Text(instructionMarkdown),
        projectId: work.projectId,
        repositoryRoot: work.repositoryRoot,
        origin: "NEW_STAGE",
        methods: [
          {
            kind: schemaId.startsWith("defect") ? "DEFECT" : "CHANGE",
            stage: "R1",
            role: "STAGE",
            qa: false,
            projectId: work.projectId,
            repositoryRoot: work.repositoryRoot,
            concerns: work.concernIds,
            model,
            modelOrigin: "PROJECT_ASSIGNMENT",
            prompt: {
              id: "fixture",
              sha256: sha256Text(instructionMarkdown),
              markdown: instructionMarkdown,
            },
            skills: [],
          },
        ],
      });
    };
    bind(run);
    const append = (payload: RunEventPayload): RunEvent => appendRunEvent(runtime, run.id, payload);
    const initialStartId = newRunEventId();
    appendRunEvent(runtime, run.id, {
      tag: "STAGE_STARTED",
      stage: "R1",
      mode: "INTERACTIVE",
      contextHash: run.contextHash,
      entryEventId: initialStartId,
      initialEntry: true,
    }, initialStartId);
    const initialDraft = append({
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: target,
      baseSha256: sha256Text(oldText),
      role: "R1",
      authorityLayer: null,
      unifiedDiff: diff,
      rationale: "first draft",
      supersedesProposalEventId: null,
    });
    if (initialDraft.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
      throw new TypeError("draft encoding changed");
    const draft = append({
      ...initialDraft.event,
      supersedesProposalEventId: initialDraft.id,
      rationale: "reviewed replacement",
    });
    const question = append({
      tag: "HUMAN_INPUT_REQUESTED",
      category: "AUTHORITY_DECISION",
      question: "Which exact authority governs the target?",
    });
    const answer = append({
      tag: "HUMAN_INPUT_RECEIVED",
      requestEventId: question.id,
      text: "Use the exact adopted upstream authority.",
    });
    const prior = run;
    updateRun(runtime, prior.id, { status: "CANCELLED", endedAt: nowIsoDateTime() });
    run = insertRun(runtime, {
      ...prior,
      id: newRunId(),
      status: "RUNNING",
      attempt: prior.attempt + 1,
      startedAt: nowIsoDateTime(),
      endedAt: null,
    });
    bind(run, prior.id);
    append({
      tag: "STAGE_STARTED",
      stage: "R1",
      mode: "INTERACTIVE",
      contextHash: run.contextHash,
      continuedFromRunId: prior.id,
      entryEventId: initialStartId,
      initialEntry: false,
    });
    append({
      tag: "AGENT_MESSAGE_FINAL",
      text: "The reviewed Research proposal and typed outcome are ready for exact human consent.",
      evidence: [],
    });
    const proposed = append({
      tag: "STAGE_OUTCOME_PROPOSED",
      completion: { stage: "R1", outcome },
    });
    const latest = listRunEvents(runtime, run.id).at(-1)?.sequence;
    if (latest === undefined) throw new TypeError("accepted Run has no events");
    const acceptDecision: Extract<StageDecisionCommand["decision"], { tag: "ACCEPT" }> = {
      tag: "ACCEPT",
      outcomeEventId: proposed.id,
      target: { tag: "PROPOSAL", proposalEventId: draft.id },
    };
    const command: StageDecisionCommand = {
      expectedStage: "R1",
      expectedRunId: run.id,
      expectedRunEventSequence: latest,
      decision: acceptDecision,
    };
    const TotalChangesSchema = z.object({ n: z.number().int() });
    const changes = (): number =>
      TotalChangesSchema.parse(database.query("SELECT total_changes() AS n").get()).n;
    const reject = async (value: StageDecisionCommand): Promise<z.infer<typeof RefusalSchema>> => {
      const before = changes();
      try {
        await submitStageDecision(runtime, work.id, value);
        return null;
      } catch (error) {
        return {
          message: error instanceof Error ? error.message : String(error),
          unchanged:
            changes() === before &&
            (listRunEvents(runtime, run.id).at(-1)?.sequence ?? -1) === latest,
        };
      }
    };
    if (outcome !== "CONFIRMED") {
      const refused = await reject(command);
      if (refused === null) throw new TypeError("AI dismissal unexpectedly admitted");
      const after = getWorkItem(runtime, work.id);
      console.log(
        JSON.stringify(
          HumanLedR1RefusalSchema.parse({
            schemaId,
            attemptedOutcome: outcome,
            historicAllowed: allowedR1CompletionsForSchema(schemaId).includes(outcome),
            currentAllowed: [...stageCompletionOutcomes("R1", schemaId)],
            refusal: refused,
            stage: after.stage,
            outcome: after.outcome,
            decisionEvents: listRunEvents(runtime, run.id).filter(
              (event) => event.event.tag === "STAGE_DECISION_RECORDED",
            ).length,
            sourceUnchanged: readFileSync(join(repository, target), "utf8") === oldText,
          }),
        ),
      );
      return;
    }
    const stale = await reject({ ...command, expectedRunEventSequence: latest - 1 });
    const foreignRun = await reject({ ...command, expectedRunId: "run_00000000-0000-4000-8000-000000000000" });
    const foreignTarget = await reject({
      ...command,
      decision: {
        ...acceptDecision,
        target: { tag: "PROPOSAL", proposalEventId: "event_00000000-0000-4000-8000-000000000000" },
      },
    });
    const boundary = z.enum(["DECISION_COMMITTED", "ADOPTED"]).nullable().parse(
      args[5] === "decision-crash" || args[5] === "decision-cold"
        ? "DECISION_COMMITTED"
        : args[5] === "adopted-crash" || args[5] === "adopted-cold"
          ? "ADOPTED"
          : null,
    );
    // This is the actual transactional ACCEPT writer, deliberately stopped at
    // its existing injected continuation seam to model a crash after consent.
    // Recovery must consume its durable event, never fabricate a second ACCEPT.
    let crashDecisionId: RunEventId | null = null;
    const recorded = boundary === null
      ? await submitStageDecision(
          runtime,
          work.id,
          command,
          args[5] === "post-linked-crash" ? (event) => { crashDecisionId = event.id; } : undefined,
          args[5] === "post-linked-crash" ? (linkedRun, started) => {
            try {
              assert.notEqual(crashDecisionId, null);
              const reopened = openOrderDatabase(state);
              try {
                const cold = createCoordinatorRuntime(reopened, state, process.env, runtime.config);
                const runs = listRuns(cold, work.id);
                const history = runs.flatMap((member) => listRunEvents(cold, member.id));
                const decisions = history.filter((event) =>
                  event.event.tag === "STAGE_DECISION_RECORDED" && event.event.decision.tag === "ACCEPT");
                const adopted = history.filter((event) =>
                  event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
                  event.event.proposalEventId === draft.id && event.event.disposition === "ADOPTED");
                const links = history.filter((event) =>
                  event.event.tag === "STAGE_STARTED" &&
                  "acceptedDecisionEventId" in event.event && event.event.acceptedDecisionEventId === crashDecisionId);
                assert.equal(decisions.length, 1);
                assert.equal(decisions[0]?.id, crashDecisionId);
                assert.equal(decisions[0]?.runId, run.id);
                assert.equal(adopted.length, 1);
                const disposition = adopted[0]?.event;
                assert.equal(disposition?.tag, "ARTIFACT_PROPOSAL_DISPOSITIONED");
                if (disposition?.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" || disposition.adoptedArtifactRefId === null)
                  throw new TypeError("accepted proposal has no exact adopted ArtifactRef");
                assert.equal(loadArtifact(reopened, disposition.adoptedArtifactRefId).id, disposition.adoptedArtifactRefId);
                assert.equal(links.length, 1);
                assert.equal(links[0]?.id, started.id);
                assert.equal(links[0]?.runId, linkedRun.id);
                assert.equal(started.event.tag, "STAGE_STARTED");
                if (started.event.tag !== "STAGE_STARTED") throw new TypeError("linked Start event changed");
                assert.equal(started.event.continuedFromRunId, run.id);
                assert.ok("acceptedDecisionEventId" in started.event);
                assert.equal(started.event.acceptedDecisionEventId, crashDecisionId);
                assert.equal(getRun(cold, linkedRun.id).status, "RUNNING");
                assert.deepEqual(listRunEvents(cold, linkedRun.id).map((event) => event.event.tag),
                  ["STAGE_STARTED", "PROVIDER_DIAGNOSTICS_RECORDED"]);
                assert.equal(getRun(cold, linkedRun.id).providerSessionId, null);
                assert.equal(getWorkItem(cold, work.id).stage, "R1");
                assert.equal(readFileSync(join(repository, target), "utf8"), "# R1 accepted\n");
                assert.equal(existsSync(join(dirname(binary), "provider-started")), false);
                writeFileSync(join(state, "post-linked-crash.json"), JSON.stringify(PostLinkedCrashMarkerSchema.parse({
                  workItemId: work.id,
                  predecessorRunId: run.id,
                  linkedRunId: linkedRun.id,
                  acceptedDecisionId: crashDecisionId,
                  adoptedArtifactRefId: disposition.adoptedArtifactRefId,
                  targetPath: target,
                })));
              } finally {
                reopened.close();
              }
              process.kill(process.pid, "SIGKILL");
            } catch (error) {
              console.error(error);
              process.exit(2);
            }
          } : undefined,
        )
      : await submitStageDecisionUnlocked(runtime, work.id, command, async () => null);
    if (args[5] === "settlement-restart" || args[5] === "terminal-precommit-crash") {
      const adopted = listRunEvents(runtime, draft.runId).find(
        (event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
          event.event.proposalEventId === draft.id &&
          event.event.disposition === "ADOPTED",
      );
      if (adopted?.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
        adopted.event.adoptedArtifactRefId === null)
        throw new TypeError("settlement requires the exact committed adopted output");
      if (args[5] === "terminal-precommit-crash") {
        const linked = listRuns(runtime, work.id).find((member) =>
          listRunEvents(runtime, member.id).some((event) => event.event.tag === "STAGE_STARTED" &&
            "acceptedDecisionEventId" in event.event && event.event.acceptedDecisionEventId === recorded.id));
        if (linked === undefined) throw new TypeError("accepted settlement lacks linked conformance Run");
        const marker = TerminalPrecommitCrashMarkerSchema.parse({
          workItemId: work.id,
          acceptedDecisionId: recorded.id,
          predecessorRunId: run.id,
          linkedRunId: linked.id,
          adoptedArtifactRefId: adopted.event.adoptedArtifactRefId,
          targetPath: target,
        });
        const originalQuery = database.query.bind(database);
        let fired = false;
        Error.stackTraceLimit = 50;
        database.query = ((statement: string) => {
          const stack = new Error().stack ?? "";
          if (!fired && stack.includes("at assertOwner") &&
            stack.includes("/src/daemon/stage-settlement.ts:") && !stack.includes("withTransaction")) {
            fired = true;
            try {
              assert.equal(database.inTransaction, false, "terminal interruption entered a SQLite transaction");
              const cold = openOrderDatabase(state);
              try {
                const observer = createCoordinatorRuntime(cold, state, process.env, runtime.config);
                const members = listRuns(observer, work.id);
                const history = members.flatMap((member) => listRunEvents(observer, member.id));
                const accepted = history.filter((event) => event.event.tag === "STAGE_DECISION_RECORDED" &&
                  event.event.decision.tag === "ACCEPT");
                const adoptedEvents = history.filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
                  event.event.disposition === "ADOPTED" &&
                  event.event.adoptedArtifactRefId === marker.adoptedArtifactRefId);
                assert.equal(accepted.length, 1);
                assert.equal(accepted[0]?.id, marker.acceptedDecisionId);
                assert.equal(adoptedEvents.length, 1);
                assert.equal(loadArtifact(cold, marker.adoptedArtifactRefId).id, marker.adoptedArtifactRefId);
                assert.equal(members.length, 3);
                assert.equal(members.filter((member) => member.id === linked.id).length, 1);
                assert.equal(getRun(observer, linked.id).status, "RUNNING");
                assert.equal(getWorkItem(observer, work.id).stage, "R1");
                assert.equal(history.filter((event) => event.event.tag === "STAGE_COMPLETED" ||
                  event.event.tag === "CONFORMANCE_PASSED" ||
                  event.event.tag === "STAGE_ENTRY_RECORDED").length, 0);
                const diagnosticRef = listRunEvents(observer, linked.id).flatMap((event) =>
                  event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" ? event.event.evidence : []).findLast((ref) =>
                    ref.relativePath.endsWith("/diagnostic.json"));
                if (diagnosticRef === undefined) throw new TypeError("terminal provider diagnostic is missing");
                const diagnostic = ProviderDiagnosticRecordSchema.parse(JSON.parse(new TextDecoder().decode(
                  readReferencedEvidence(observer, linked.id, diagnosticRef.relativePath))));
                assert.equal(diagnostic.outcome, "SUCCEEDED");
                assert.equal(existsSync(join(dirname(binary), "provider-started")), true);
                assert.equal(readFileSync(join(repository, target), "utf8"), "# R1 accepted\n");
                writeFileSync(join(state, "terminal-precommit-crash.json"), JSON.stringify(marker));
              } finally {
                cold.close();
              }
              process.kill(process.pid, "SIGKILL");
            } catch (error) {
              console.error(error);
              process.exit(2);
            }
          }
          return originalQuery(statement);
        }) as typeof database.query;
      }
      // The real provider is paused at its productive prompt until the exact
      // adopted ArtifactRef is known. The production settlement and wake
      // paths remain unchanged.
      writeFileSync(join(dirname(binary), "binding-id"), adopted.event.adoptedArtifactRefId);
      writeFileSync(join(dirname(binary), "provider-release"), "admitted");
      await Promise.all([...runtime.stageTurnTasks.values()]);
      for (let i = 0; i < 100 && getWorkItem(runtime, work.id).stage !== "R2"; i++)
        await Bun.sleep(10);
      const completedRun = listRuns(runtime, work.id).find((member) =>
        listRunEvents(runtime, member.id).some((event) =>
          event.event.tag === "STAGE_STARTED" &&
          "acceptedDecisionEventId" in event.event &&
          event.event.acceptedDecisionEventId === recorded.id,
        ),
      );
      if (completedRun === undefined) throw new TypeError("accepted settlement has no conformance Run");
      const settled = getRun(runtime, completedRun.id);
      const settlementHistory = listRunEvents(runtime, settled.id);
      const completion = settlementHistory.find((event) => event.event.tag === "STAGE_COMPLETED");
      const conformance = settlementHistory.find((event) => event.event.tag === "CONFORMANCE_PASSED");
      const entry = settlementHistory.find((event) =>
        event.event.tag === "STAGE_ENTRY_RECORDED" && event.event.cause.tag === "CONFORMANCE",
      );
      if (completion === undefined || conformance === undefined ||
        entry?.event.tag !== "STAGE_ENTRY_RECORDED" || entry.event.cause.tag !== "CONFORMANCE")
        throw new TypeError("productive terminal conformance did not commit its exact causal entry: " +
          JSON.stringify({run: settled, events: settlementHistory.map(e => e.event)}));
      const allBefore = listRuns(runtime, work.id);
      const historyBefore = allBefore.flatMap((member) => listRunEvents(runtime, member.id));
      const successorsFor = (events: readonly RunEvent[]) =>
        events.filter((event) =>
          event.event.tag === "STAGE_STARTED" &&
          "entryEventId" in event.event &&
          event.event.entryEventId === entry.id &&
          event.event.initialEntry === true,
        ).length;
      const beforeRestartSuccessors = successorsFor(historyBefore);
      const entryWasPending = !stageEntryIsConsumed(historyBefore, entry.id);
      const settledStage = getWorkItem(runtime, work.id).stage;
      if (beforeRestartSuccessors > 1)
        throw new TypeError("live terminal settlement admitted duplicate next-stage Runs");
      await stopCoordinatorScheduler(runtime);
      await closeOrderDatabase(state, database);
      databaseClosed = true;
      const output = join(dirname(binary), "terminal-settlement-restart.json");
      const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("probe") });
      const port = probe.port;
      await probe.stop(true);
      const childSource = [
        'const fs=await import("node:fs");',
        'const server=await import("./src/daemon/server.ts");',
        'const coordinator=await import("./src/daemon/coordinator.ts");',
        'const store=await import("./src/daemon/run.ts");',
        'const daemon=await server.startOrderDaemon(process.env);',
        'const item=' + JSON.stringify(work.id) + ';',
        'const entry=' + JSON.stringify(entry.id) + ';',
        'const snapshot=()=>{const runs=store.listRuns(daemon.coordinator,item);',
        'const history=runs.flatMap(run=>store.listRunEvents(daemon.coordinator,run.id));',
        'const owner=coordinator.getWorkItem(daemon.coordinator,item);',
        'const hold=history.findLast(event=>event.event.tag==="STAGE_CONTINUATION_HELD");',
        'return {stage:owner.stage,status:owner.status,hold:hold?.event.tag==="STAGE_CONTINUATION_HELD"?{detail:hold.event.detail,classification:hold.event.classification,operation:hold.event.operation.tag}:null,successors:history.filter(event=>event.event.tag==="STAGE_STARTED"&&"entryEventId" in event.event&&event.event.entryEventId===entry&&event.event.initialEntry===true).length};',
        '};',
        'try{const after=snapshot();await coordinator.runCoordinatorTick(daemon.coordinator);',
        'const repeated=snapshot();fs.writeFileSync(' + JSON.stringify(output) +
          ',JSON.stringify({after,repeated}));',
        '}finally{await daemon.stop();}',
      ].join("\n");
      const child = Bun.spawn(["bun", "--eval", childSource], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PONTIVUS_ORDER_STATE_ROOT: state,
          PONTIVUS_ORDER_OPENCODE_BIN: binary,
          PONTIVUS_ORDER_BIND: "127.0.0.1:" + String(port),
        },
        stdout: "ignore",
        stderr: "pipe",
      });
      const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
      if (code !== 0) throw new TypeError("fresh daemon after terminal conformance failed: " + stderr.slice(-3000));
      const fresh = z.strictObject({
        after: z.object({stage: z.string(), status: z.string(), hold: z.object({detail:z.string(),classification:z.string(),operation:z.string()}).nullable(), successors: z.number().int()}),
        repeated: z.object({stage: z.string(), status: z.string(), hold: z.object({detail:z.string(),classification:z.string(),operation:z.string()}).nullable(), successors: z.number().int()}),
      }).parse(JSON.parse(readFileSync(output, "utf8")));
      if (fresh.repeated.successors !== 1)
        throw new TypeError("committed conformance entry was not admitted after restart: " +
          JSON.stringify({fresh, beforeRestartSuccessors, entryWasPending, stderr: stderr.slice(-3500)}));
      const reopened = openOrderDatabase(state);
      try {
        const cold = createCoordinatorRuntime(reopened, state, process.env, runtime.config);
        const persistedRuns = listRuns(cold, work.id);
        const persisted = persistedRuns.flatMap((member) => listRunEvents(cold, member.id));
        console.log(JSON.stringify(TerminalSettlementSchema.parse({
          acceptedDecisionId: recorded.id,
          conformanceRunId: completedRun.id,
          settlementEntryId: entry.id,
          settlementCompletionId: completion.id,
          settlementProofId: conformance.id,
          settledRunStatus: settled.status,
          settledStage,
          completionCount: settlementHistory.filter(e => e.event.tag === "STAGE_COMPLETED").length,
          conformanceCount: settlementHistory.filter(e => e.event.tag === "CONFORMANCE_PASSED").length,
          exactAcceptCount: historyBefore.filter(e =>
            e.event.tag === "STAGE_DECISION_RECORDED" && e.event.decision.tag === "ACCEPT").length,
          entryBindsCompletion: entry.event.cause.completionEventId === completion.id,
          entryBindsConformance: entry.event.cause.conformanceEventId === conformance.id,
          entryWasPending,
          beforeRestartSuccessors,
          afterRestartSuccessors: fresh.after.successors,
          afterRepeatTickSuccessors: fresh.repeated.successors,
          restoredStage: fresh.repeated.stage,
          originalRunStillCompleted: getRun(cold, completedRun.id).status === "COMPLETED",
          finalAcceptCount: persisted.filter(e =>
            e.event.tag === "STAGE_DECISION_RECORDED" && e.event.decision.tag === "ACCEPT").length,
          finalCompletionCount: persisted.filter(e => e.runId === completedRun.id &&
            e.event.tag === "STAGE_COMPLETED").length,
          finalConformanceCount: persisted.filter(e => e.runId === completedRun.id &&
            e.event.tag === "CONFORMANCE_PASSED").length,
          successorEntryConsumed: stageEntryIsConsumed(persisted, entry.id),
        })));
      } finally {
        reopened.close();
      }
      return;
    }
    let preRecoveryRunCount: number | null = null;
    let cancelledBeforeRecoveryNoEffect: boolean | null = null;
    let cancelledAfterRecoveryNoEffect: boolean | null = null;
    if (coldRestart && boundary !== null) {
      if (boundary === "ADOPTED") await adoptArtifactProposalUnlocked(runtime, draft.id, false, recorded.id);
      const preRestartRunCount = listRuns(runtime, work.id).length;
      if (preRestartRunCount !== 2)
        throw new TypeError("fresh-process recovery began with an unentitled conformance Run");
      await closeOrderDatabase(state, database);
      databaseClosed = true;
      const output = join(dirname(binary), "cold-accepted-" + args[5] + ".json");
      const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("probe") });
      const port = probe.port;
      await probe.stop(true);
      const childSource = [
        'const fs=await import("node:fs");',
        'const server=await import("./src/daemon/server.ts");',
        'const coordinator=await import("./src/daemon/coordinator.ts");',
        'const store=await import("./src/daemon/run.ts");',
        'const daemon=await server.startOrderDaemon(process.env);',
        'const workId=' + JSON.stringify(work.id) + ';',
        'const decisionId=' + JSON.stringify(recorded.id) + ';',
        'const output=' + JSON.stringify(output) + ';',
        'const snapshot=()=>{',
        'const runs=store.listRuns(daemon.coordinator,workId);',
        'const events=runs.flatMap(run=>store.listRunEvents(daemon.coordinator,run.id));',
        'const linked=events.filter(event=>event.event.tag==="STAGE_STARTED"&&"acceptedDecisionEventId" in event.event&&event.event.acceptedDecisionEventId===decisionId);',
        'return {runs,events,linked};',
        '};',
        'try{',
        'const before=snapshot();',
        'if(before.linked.length===0) await coordinator.runCoordinatorTick(daemon.coordinator);',
        'let after=snapshot();',
        'for(let i=0;i<100&&after.linked.length===0;i++){await Bun.sleep(20);after=snapshot();}',
        'await coordinator.runCoordinatorTick(daemon.coordinator);',
        'const repeated=snapshot();',
        'fs.writeFileSync(output,JSON.stringify({beforeBootLinkedCount:before.linked.length,afterTickLinkedCount:after.linked.length,afterRepeatLinkedCount:repeated.linked.length}));',
        '}finally{await daemon.stop();}',
      ].join("\n");
      const child = Bun.spawn(["bun", "--eval", childSource], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PONTIVUS_ORDER_STATE_ROOT: state,
          PONTIVUS_ORDER_OPENCODE_BIN: binary,
          PONTIVUS_ORDER_BIND: "127.0.0.1:" + String(port),
        },
        stdout: "ignore",
        stderr: "pipe",
      });
      const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
      if (exitCode !== 0) throw new TypeError("fresh-process ACCEPT recovery failed: " + stderr.slice(-2500));
      const observation = z.strictObject({
        beforeBootLinkedCount: z.number().int(),
        afterTickLinkedCount: z.number().int(),
        afterRepeatLinkedCount: z.number().int(),
      }).parse(JSON.parse(readFileSync(output, "utf8")));
      const reopened = openOrderDatabase(state);
      try {
        const coldRuntime = createCoordinatorRuntime(reopened, state, process.env, runtime.config);
        const runs = listRuns(coldRuntime, work.id);
        const history = runs.flatMap((member) => listRunEvents(coldRuntime, member.id));
        const linked = history.filter((event) =>
          event.event.tag === "STAGE_STARTED" &&
          "acceptedDecisionEventId" in event.event &&
          event.event.acceptedDecisionEventId === recorded.id,
        );
        const link = linked[0]?.event;
        console.log(JSON.stringify(ColdAcceptedSchema.parse({
          boundary,
          preRestartRunCount,
          acceptedDecisionId: recorded.id,
          ...observation,
          persistedLinkedCount: linked.length,
          persistedAcceptCount: history.filter((event) =>
            event.event.tag === "STAGE_DECISION_RECORDED" && event.event.decision.tag === "ACCEPT").length,
          adoptedCount: history.filter((event) =>
            event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
            event.event.disposition === "ADOPTED" &&
            event.event.proposalEventId === draft.id).length,
          predecessorRetired: getRun(coldRuntime, run.id).status === "CANCELLED",
          linkedPredecessorId: link?.tag === "STAGE_STARTED" ? link.continuedFromRunId ?? null : null,
          linkedDecisionId: link?.tag === "STAGE_STARTED" &&
            "acceptedDecisionEventId" in link ? link.acceptedDecisionEventId ?? null : null,
          stage: getWorkItem(coldRuntime, work.id).stage,
          fabricatedCompletion: history.some((event) =>
            event.event.tag === "STAGE_COMPLETED" || event.event.tag === "CONFORMANCE_PASSED"),
          outputBytes: readFileSync(join(repository, target), "utf8"),
        })));
      } finally {
        reopened.close();
      }
      return;
    }
    if (boundary !== null) {
      if (boundary === "ADOPTED") await adoptArtifactProposalUnlocked(runtime, draft.id, false, recorded.id);
      preRecoveryRunCount = listRuns(runtime, work.id).length;
      if (preRecoveryRunCount !== 2) throw new TypeError("crash boundary acquired an unauthorized conformance Run");
      const beforeCancel = changes();
      try {
        await cancelRun(runtime, run.id);
        cancelledBeforeRecoveryNoEffect = false;
      } catch {
        cancelledBeforeRecoveryNoEffect = changes() === beforeCancel;
      }
      const recovered = await recoverStageContinuation(runtime, work.id);
      if (recovered === null) throw new TypeError("committed ACCEPT was not recovered by its owning coordinator");
      if (listRuns(runtime, work.id).length !== preRecoveryRunCount + 1 ||
          (await recoverStageContinuation(runtime, work.id)) !== null)
        throw new TypeError("recovered ACCEPT admitted a second independent successor");
      const afterCancel = changes();
      try {
        await cancelRun(runtime, recovered.id);
        cancelledAfterRecoveryNoEffect = false;
      } catch {
        cancelledAfterRecoveryNoEffect = changes() === afterCancel;
      }
    }
    if (args[5] === "shutdown" || args[5] === "shutdown-retry") {
      let conformance: Run | undefined;
      for (let attempt = 0; attempt < 500; attempt++) {
        conformance = listRuns(runtime, work.id).find((candidate) =>
          listRunEvents(runtime, candidate.id).some((event) =>
            event.event.tag === "STAGE_STARTED" &&
            "acceptedDecisionEventId" in event.event &&
            event.event.acceptedDecisionEventId === recorded.id,
          ),
        );
        if (
          conformance !== undefined &&
          runtime.activeProviders.has(conformance.id) &&
          existsSync(join(dirname(binary), "provider-started"))
        ) break;
        await Bun.sleep(10);
      }
      if (conformance === undefined || !runtime.activeProviders.has(conformance.id) ||
        !existsSync(join(dirname(binary), "provider-started")))
        throw new TypeError("accepted conformance provider did not reach the real in-flight boundary");
      const beforeStop = getRun(runtime, conformance.id);
      await stopCoordinatorScheduler(runtime);
      const afterStop = getRun(runtime, conformance.id);
      const drained = runtime.activeProviders.size === 0 &&
        runtime.activeProviderDrains.size === 0 && runtime.stageTurnTasks.size === 0;
      // A different Bun process reopens the durable SQLite/WAL and the
      // production daemon, rather than rearming this in-memory runtime.
      await closeOrderDatabase(state, database);
      databaseClosed = true;
      const output = join(dirname(binary), "cold-recovery-run.json");
      const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("probe") });
      const port = probe.port;
      await probe.stop(true);
      const childSource = [
        'const fs=await import("node:fs");',
        'const server=await import("./src/daemon/server.ts");',
        'const store=await import("./src/daemon/run.ts");',
        'const daemon=await server.startOrderDaemon(process.env);',
        'try{fs.writeFileSync(' + JSON.stringify(output) +
          ',JSON.stringify(store.getRun(daemon.coordinator,' + JSON.stringify(conformance.id) +
          ')));}finally{await daemon.stop();}',
      ].join("\n");
      const child = Bun.spawn(["bun", "--eval", childSource], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PONTIVUS_ORDER_STATE_ROOT: state,
          PONTIVUS_ORDER_OPENCODE_BIN: binary,
          PONTIVUS_ORDER_BIND: "127.0.0.1:" + String(port),
        },
        stdout: "ignore",
        stderr: "pipe",
      });
      const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
      if (exitCode !== 0) throw new TypeError("fresh daemon recovery failed: " + stderr.slice(-2000));
      const afterWake = RunSchema.parse(JSON.parse(readFileSync(output, "utf8")));
      const reopened = openOrderDatabase(state);
      let history: readonly RunEvent[];
      try {
        const coldRuntime = createCoordinatorRuntime(reopened, state, process.env, runtime.config);
        history = listRuns(coldRuntime, work.id).flatMap((member) => listRunEvents(coldRuntime, member.id));
      } finally {
        reopened.close();
      }
      let retry: z.infer<typeof ShutdownAcceptedSchema>["retry"] = null;
      if (args[5] === "shutdown-retry") {
        const adoptedEvent = history.find(
          (event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
            event.event.proposalEventId === draft.id &&
            event.event.disposition === "ADOPTED",
        );
        const outputArtifact =
          adoptedEvent?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
            ? adoptedEvent.event.adoptedArtifactRefId
            : null;
        if (outputArtifact === null) throw new TypeError("interrupted ACCEPT lost its adopted artifact");
        const retryOutput = join(dirname(binary), "accepted-retry-run.json");
        const retryProbe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("probe") });
        const retryPort = retryProbe.port;
        await retryProbe.stop(true);
        const retrySource = [
          'const fs=await import("node:fs");',
          'const server=await import("./src/daemon/server.ts");',
          'const stage=await import("./src/daemon/stage.ts");',
          'const coordinator=await import("./src/daemon/coordinator.ts");',
          'const store=await import("./src/daemon/run.ts");',
          'const daemon=await server.startOrderDaemon(process.env);',
          'const workId=' + JSON.stringify(work.id) + ';',
          'const interruptedId=' + JSON.stringify(conformance.id) + ';',
          'const acceptedId=' + JSON.stringify(recorded.id) + ';',
          'const artifactId=' + JSON.stringify(outputArtifact) + ';',
          'const output=' + JSON.stringify(retryOutput) + ';',
          'try{',
          'const old=store.getRun(daemon.coordinator,interruptedId);',
          'const command={mode:"INTERACTIVE",continueFromRunId:interruptedId,expectedAdoptedArtifactRefId:artifactId};',
          'const newRun=await stage.startStageRun(daemon.coordinator,workId,command);',
          'const beforeRepeat=store.listRuns(daemon.coordinator,workId).length;',
          'let duplicateRefused=false;',
          'try{await stage.startStageRun(daemon.coordinator,workId,command);}catch{duplicateRefused=store.listRuns(daemon.coordinator,workId).length===beforeRepeat;}',
          'const runs=store.listRuns(daemon.coordinator,workId);',
          'const events=runs.flatMap(run=>store.listRunEvents(daemon.coordinator,run.id));',
          'const start=store.listRunEvents(daemon.coordinator,newRun.id).find(e=>e.event.tag==="STAGE_STARTED");',
          'const result={interruptedStatus:old.status,interruptedClassification:old.terminalClassification,',
          'predecessorRunId:start?.event.tag==="STAGE_STARTED"?start.event.continuedFromRunId??null:null,',
          'acceptedDecisionId:start?.event.tag==="STAGE_STARTED"&&"acceptedDecisionEventId" in start.event?start.event.acceptedDecisionEventId??null:null,',
          'attempt:newRun.attempt,',
          'linkedStartCount:events.filter(e=>e.event.tag==="STAGE_STARTED"&&"acceptedDecisionEventId" in e.event&&e.event.acceptedDecisionEventId===acceptedId).length,',
          'consentCount:events.filter(e=>e.event.tag==="STAGE_DECISION_RECORDED"&&e.event.decision.tag==="ACCEPT").length,',
          'rejectedDuplicate:duplicateRefused,stage:coordinator.getWorkItem(daemon.coordinator,workId).stage};',
          'fs.writeFileSync(output,JSON.stringify(result));',
          '}finally{await daemon.stop();}',
        ].join("\n");
        const retryChild = Bun.spawn(["bun", "--eval", retrySource], {
          cwd: process.cwd(),
          env: {
            ...process.env,
            PONTIVUS_ORDER_STATE_ROOT: state,
            PONTIVUS_ORDER_OPENCODE_BIN: binary,
            PONTIVUS_ORDER_BIND: "127.0.0.1:" + String(retryPort),
          },
          stdout: "ignore",
          stderr: "pipe",
        });
        const [retryExitCode, retryStderr] = await Promise.all([
          retryChild.exited, new Response(retryChild.stderr).text(),
        ]);
        if (retryExitCode !== 0)
          throw new TypeError("fresh-process accepted terminal recovery failed: " + retryStderr.slice(-2500));
        retry = ShutdownAcceptedSchema.shape.retry.unwrap().parse(JSON.parse(readFileSync(retryOutput, "utf8")));
      }
      console.log(JSON.stringify(ShutdownAcceptedSchema.parse({
        acceptedDecisionId: recorded.id,
        linkedRunId: conformance.id,
        beforeStopStatus: beforeStop.status,
        afterStopStatus: afterStop.status,
        afterStopClassification: afterStop.terminalClassification,
        afterWakeStatus: afterWake.status,
        afterWakeClassification: afterWake.terminalClassification,
        exactAcceptCount: history.filter((event) =>
          event.event.tag === "STAGE_DECISION_RECORDED" && event.event.decision.tag === "ACCEPT",
        ).length,
        fabricatedCompletion: history.some((event) =>
          event.event.tag === "STAGE_COMPLETED" || event.event.tag === "CONFORMANCE_PASSED",
        ),
        providerFailureRecorded: history.some((event) => event.event.tag === "PROVIDER_FAILED"),
        physicalDrainComplete: drained,
        retry,
      })));
      return;
    }
    await Promise.all([...runtime.stageTurnTasks.values()]);
    const payload = recorded.event;
    if (
      payload.tag !== "STAGE_DECISION_RECORDED" ||
      payload.decision.tag !== "ACCEPT" ||
      payload.decision.target.tag !== "PROPOSAL"
    )
      throw new TypeError("decision encoding changed");
    const conformance = listRuns(runtime, work.id).find((value) =>
      listRunEvents(runtime, value.id).some(
        (event) =>
          event.event.tag === "STAGE_STARTED" &&
          "acceptedDecisionEventId" in event.event &&
          event.event.acceptedDecisionEventId === recorded.id,
      ),
    );
    if (conformance === undefined) throw new TypeError("ACCEPT admitted no conformance Run");
    const started = listRunEvents(runtime, conformance.id).find(
      (value) => value.event.tag === "STAGE_STARTED",
    );
    if (started?.event.tag !== "STAGE_STARTED")
      throw new TypeError("conformance Run has no exact STAGE_STARTED");
    const accepted = acceptedStageConformanceDecision(runtime, conformance);
    const duplicate = async (): Promise<boolean> => {
      try {
        await startAcceptedConformanceRun(runtime, recorded.id);
        return false;
      } catch {
        return true;
      }
    };
    const duplicateConformance = await duplicate();
    // Teardown drains physical provider custody; it cannot issue an ordinary
    // Cancel against the already-committed human ACCEPT.
    await stopActiveProvider(runtime, conformance.id);
    const completeHistory = listRuns(runtime, work.id).flatMap((member) => listRunEvents(runtime, member.id));
    const output = DecisionScenarioSchema.parse({
      recorded: {
        tag: payload.tag,
        owningStage: payload.owningStage,
        outcomeEventId: payload.decision.outcomeEventId,
        proposalEventId: payload.decision.target.proposalEventId,
      },
      sequence: recorded.sequence,
      expectedSequence: latest + 1,
      draftQuestionCoexist:
        draft.sequence < question.sequence && question.sequence < answer.sequence,
      questionAnswered:
        answer.event.tag === "HUMAN_INPUT_RECEIVED" && answer.event.requestEventId === question.id,
      conformance: {
        continuedFromRunId: "continuedFromRunId" in started.event ? started.event.continuedFromRunId ?? null : null,
        acceptedDecisionEventId:
          "acceptedDecisionEventId" in started.event ? started.event.acceptedDecisionEventId ?? null : null,
      },
      acceptedDecisionId: accepted.decision.id,
      acceptedOutcomeId: accepted.outcome.id,
      predecessorRetired: getRun(runtime, run.id).status === "CANCELLED",
      adopted: listRunEvents(runtime, draft.runId).some(
        (value) =>
          value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
          value.event.disposition === "ADOPTED",
      ),
      stage: getWorkItem(runtime, work.id).stage,
      bytes: readFileSync(join(repository, target), "utf8"),
      duplicateConformance,
      linkedDraftAccepted: draft.runId !== run.id,
      recoveryBoundary: boundary,
      preRecoveryRunCount,
      cancelledBeforeRecoveryNoEffect,
      cancelledAfterRecoveryNoEffect,
      exactAcceptCount: completeHistory.filter((event) =>
        event.event.tag === "STAGE_DECISION_RECORDED" && event.event.decision.tag === "ACCEPT").length,
      linkedConformanceCount: completeHistory.filter((event) =>
        event.event.tag === "STAGE_STARTED" && "acceptedDecisionEventId" in event.event &&
        event.event.acceptedDecisionEventId === recorded.id).length,
      refusals: { stale, foreignRun, foreignTarget },
    });
    console.log(JSON.stringify(output));
  } finally {
    if (!databaseClosed) database.close();
  }
};

const postLinkedRecoveryScenario = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const marker = PostLinkedCrashMarkerSchema.parse(
    JSON.parse(readFileSync(join(state, "post-linked-crash.json"), "utf8")),
  );
  process.env.PONTIVUS_ORDER_STATE_ROOT = state;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
  const database = openOrderDatabase(state);
  const runtime = createCoordinatorRuntime(database, state, process.env, readOrderConfig(state));
  try {
    const runs = listRuns(runtime, marker.workItemId);
    const events = runs.flatMap((member) => listRunEvents(runtime, member.id));
    assert.equal(runs.filter((member) => member.id === marker.linkedRunId).length, 1);
    assert.equal(events.filter((event) => event.event.tag === "STAGE_DECISION_RECORDED" &&
      event.event.decision.tag === "ACCEPT").length, 1);
    assert.equal(events.find((event) => event.id === marker.acceptedDecisionId)?.runId, marker.predecessorRunId);
    assert.equal(events.filter((event) => event.event.tag === "STAGE_STARTED" &&
      "acceptedDecisionEventId" in event.event &&
      event.event.acceptedDecisionEventId === marker.acceptedDecisionId).length, 1);
    assert.equal(loadArtifact(database, marker.adoptedArtifactRefId).id, marker.adoptedArtifactRefId);
    assert.equal(existsSync(join(dirname(binary), "provider-started")), false);
    await recoverInterruptedRuns(runtime);
    const snapshot = () => {
      const owner = getWorkItem(runtime, marker.workItemId);
      const runs = listRuns(runtime, marker.workItemId);
      const history = runs.flatMap((member) => listRunEvents(runtime, member.id));
      const links = history.filter((event) => event.event.tag === "STAGE_STARTED" &&
        "acceptedDecisionEventId" in event.event &&
        event.event.acceptedDecisionEventId === marker.acceptedDecisionId);
      return { owner, runs, history, links, bytes: readFileSync(join(repository, marker.targetPath), "utf8") };
    };
    const before = snapshot();
    assert.equal(before.links.length, 1);
    assert.equal(before.links[0]?.runId, marker.linkedRunId);
    const unchanged = (initial: ReturnType<typeof snapshot>) => {
      const current = snapshot();
      assert.deepEqual(current.owner, initial.owner);
      assert.deepEqual(current.runs, initial.runs);
      assert.deepEqual(current.history, initial.history);
      assert.equal(current.bytes, initial.bytes);
    };
    let cancelRefused = false;
    try {
      await cancelRun(runtime, marker.linkedRunId);
    } catch {
      cancelRefused = true;
      unchanged(before);
    }
    assert.equal(cancelRefused, true, "ordinary Cancel bypassed retained ACCEPT");
    let independentStartRefused = false;
    try {
      await startStageRun(runtime, marker.workItemId, "INTERACTIVE");
    } catch {
      independentStartRefused = true;
      unchanged(before);
    }
    assert.equal(independentStartRefused, true, "independent Research Start bypassed retained ACCEPT");
    const tick = await runCoordinatorTick(runtime);
    const after = snapshot();
    const hold = after.history.find((event) => event.event.tag === "STAGE_CONTINUATION_HELD");
    assert.equal(after.runs.length, before.runs.length + after.links.length - before.links.length);
    assert.equal(after.links.length, 2,
      "available fake provider did not admit exact linked continuation: " + JSON.stringify(tick));
    assert.equal(hold, undefined, "available fake provider left accepted continuation held");
    if (after.links.length === 2) {
      const successor = after.links[1];
      assert.equal(successor?.event.tag, "STAGE_STARTED");
      if (successor?.event.tag !== "STAGE_STARTED") throw new TypeError("recovery successor lost Start");
      assert.equal(successor.event.continuedFromRunId, marker.linkedRunId);
      assert.ok("acceptedDecisionEventId" in successor.event);
      assert.equal(successor.event.acceptedDecisionEventId, marker.acceptedDecisionId);
      assert.equal(after.runs.filter((member) => member.id === successor.runId).length, 1);
    }
    await runCoordinatorTick(runtime);
    const repeated = snapshot();
    assert.equal(repeated.links.length, after.links.length);
    assert.equal(repeated.runs.length, after.runs.length);
    assert.equal(repeated.history.filter((event) => event.event.tag === "STAGE_DECISION_RECORDED" &&
      event.event.decision.tag === "ACCEPT").length, 1);
    assert.equal(repeated.history.filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
      event.event.disposition === "ADOPTED" && event.event.adoptedArtifactRefId === marker.adoptedArtifactRefId).length, 1);
    assert.equal(repeated.history.some((event) => event.event.tag === "STAGE_COMPLETED" ||
      event.event.tag === "CONFORMANCE_PASSED"), false);
    assert.equal(repeated.owner.stage, "R1");
    assert.equal(repeated.bytes, "# R1 accepted\n");
    console.log(JSON.stringify(PostLinkedRecoverySchema.parse({
      beforeLinkedCount: before.links.length,
      afterLinkedCount: after.links.length,
      repeatedLinkedCount: repeated.links.length,
      acceptedCount: repeated.history.filter((event) => event.event.tag === "STAGE_DECISION_RECORDED" &&
        event.event.decision.tag === "ACCEPT").length,
      adoptedCount: repeated.history.filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        event.event.disposition === "ADOPTED" && event.event.adoptedArtifactRefId === marker.adoptedArtifactRefId).length,
      exactContinuation: after.links.length === 2,
      held: hold !== undefined,
      cancelRefused,
      independentStartRefused,
      stage: repeated.owner.stage,
      falseCompletion: repeated.history.some((event) => event.event.tag === "STAGE_COMPLETED" ||
        event.event.tag === "CONFORMANCE_PASSED"),
    })));
  } finally {
    await stopCoordinatorScheduler(runtime);
    database.close();
  }
};

const terminalPrecommitRecoveryScenario = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const marker = TerminalPrecommitCrashMarkerSchema.parse(
    JSON.parse(readFileSync(join(state, "terminal-precommit-crash.json"), "utf8")),
  );
  process.env.PONTIVUS_ORDER_STATE_ROOT = state;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
  const database = openOrderDatabase(state);
  const runtime = createCoordinatorRuntime(database, state, process.env, readOrderConfig(state));
  try {
    const beforeStage = getWorkItem(runtime, marker.workItemId).stage;
    const beforeStatus = getRun(runtime, marker.linkedRunId).status;
    assert.equal(beforeStage, "R1");
    assert.equal(beforeStatus, "RUNNING");
    await recoverInterruptedRuns(runtime);
    const classified = getRun(runtime, marker.linkedRunId);
    assert.equal(classified.status, "FAILED");
    assert.equal(classified.terminalClassification, "COORDINATOR_INTERRUPTED");
    const snapshot = () => {
      const owner = getWorkItem(runtime, marker.workItemId);
      const runs = listRuns(runtime, marker.workItemId);
      const history = runs.flatMap((member) => listRunEvents(runtime, member.id));
      return { owner, runs, history, bytes: readFileSync(join(repository, marker.targetPath), "utf8") };
    };
    const classifiedSnapshot = snapshot();
    assert.equal(classifiedSnapshot.history.filter((event) => event.event.tag === "STAGE_COMPLETED" ||
      event.event.tag === "CONFORMANCE_PASSED" || event.event.tag === "STAGE_ENTRY_RECORDED").length, 0);
    let independentStartRefused = false;
    try {
      await startStageRun(runtime, marker.workItemId, "INTERACTIVE");
    } catch {
      independentStartRefused = true;
      assert.deepEqual(snapshot(), classifiedSnapshot);
    }
    assert.equal(independentStartRefused, true, "interrupted ACCEPT admitted independent Research Start");
    const retry = await startStageRun(runtime, marker.workItemId, {
      mode: "INTERACTIVE",
      continueFromRunId: marker.linkedRunId,
      expectedAdoptedArtifactRefId: marker.adoptedArtifactRefId,
    });
    const retryStart = listRunEvents(runtime, retry.id).find((event) => event.event.tag === "STAGE_STARTED");
    assert.equal(retryStart?.event.tag, "STAGE_STARTED");
    if (retryStart?.event.tag !== "STAGE_STARTED") throw new TypeError("exact retry has no Start");
    assert.equal(retryStart.event.continuedFromRunId, marker.linkedRunId);
    assert.ok("acceptedDecisionEventId" in retryStart.event);
    assert.equal(retryStart.event.acceptedDecisionEventId, marker.acceptedDecisionId);
    await Promise.all([...runtime.stageTurnTasks.values()]);
    const settled = snapshot();
    const terminal = listRunEvents(runtime, retry.id);
    const completion = terminal.find((event) => event.event.tag === "STAGE_COMPLETED");
    const conformance = terminal.find((event) => event.event.tag === "CONFORMANCE_PASSED");
    const entry = terminal.find((event) => event.event.tag === "STAGE_ENTRY_RECORDED" &&
      event.event.cause.tag === "CONFORMANCE");
    assert.equal(completion?.event.tag, "STAGE_COMPLETED");
    assert.equal(conformance?.event.tag, "CONFORMANCE_PASSED");
    assert.equal(entry?.event.tag, "STAGE_ENTRY_RECORDED");
    if (entry?.event.tag !== "STAGE_ENTRY_RECORDED" || entry.event.cause.tag !== "CONFORMANCE")
      throw new TypeError("successful retry lacks exact conformance entry");
    assert.equal(entry.event.cause.completionEventId, completion?.id);
    assert.equal(entry.event.cause.conformanceEventId, conformance?.id);
    assert.equal(getRun(runtime, retry.id).status, "COMPLETED");
    assert.equal(settled.owner.stage, "R2");
    assert.equal(listRunEvents(runtime, marker.linkedRunId).some((event) =>
      event.event.tag === "STAGE_COMPLETED" || event.event.tag === "CONFORMANCE_PASSED"), false);
    await runCoordinatorTick(runtime);
    const after = snapshot();
    const successors = (history: readonly RunEvent[]) => history.filter((event) =>
      event.event.tag === "STAGE_STARTED" &&
      "entryEventId" in event.event && event.event.entryEventId === entry.id && event.event.initialEntry === true);
    const firstSuccessors = successors(after.history);
    const firstEntries = after.history.filter((event) => event.event.tag === "STAGE_ENTRY_RECORDED" &&
      event.event.cause.tag === "CONFORMANCE");
    assert.equal(firstEntries.length, 1);
    assert.ok(firstSuccessors.length <= 1);
    await runCoordinatorTick(runtime);
    const repeated = snapshot();
    assert.equal(successors(repeated.history).length, firstSuccessors.length);
    assert.equal(repeated.runs.length, 4 + successors(repeated.history).length);
    if (firstSuccessors.length === 0) assert.equal(pendingStageEntry(runtime, repeated.owner)?.id, entry.id);
    const linked = repeated.history.filter((event) => event.event.tag === "STAGE_STARTED" &&
      "acceptedDecisionEventId" in event.event && event.event.acceptedDecisionEventId === marker.acceptedDecisionId);
    assert.equal(linked.length, 2);
    assert.equal(repeated.history.filter((event) => event.event.tag === "STAGE_DECISION_RECORDED" &&
      event.event.decision.tag === "ACCEPT").length, 1);
    assert.equal(repeated.history.filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
      event.event.disposition === "ADOPTED" && event.event.adoptedArtifactRefId === marker.adoptedArtifactRefId).length, 1);
    assert.equal(repeated.history.filter((event) => event.event.tag === "STAGE_COMPLETED").length, 1);
    assert.equal(repeated.history.filter((event) => event.event.tag === "CONFORMANCE_PASSED").length, 1);
    assert.equal(repeated.history.filter((event) => event.event.tag === "STAGE_ENTRY_RECORDED" &&
      event.event.cause.tag === "CONFORMANCE").length, 1);
    assert.equal(repeated.owner.stage, "R2");
    assert.equal(repeated.bytes, "# R1 accepted\n");
    console.log(JSON.stringify(TerminalPrecommitRecoverySchema.parse({
      beforeStage,
      beforeStatus,
      classifiedStatus: classified.status,
      classifiedReason: classified.terminalClassification,
      afterStage: repeated.owner.stage,
      acceptedCount: repeated.history.filter((event) => event.event.tag === "STAGE_DECISION_RECORDED" &&
        event.event.decision.tag === "ACCEPT").length,
      adoptedCount: repeated.history.filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        event.event.disposition === "ADOPTED" && event.event.adoptedArtifactRefId === marker.adoptedArtifactRefId).length,
      linkedCount: linked.length,
      completionCount: repeated.history.filter((event) => event.event.tag === "STAGE_COMPLETED").length,
      conformanceCount: repeated.history.filter((event) => event.event.tag === "CONFORMANCE_PASSED").length,
      entryCount: firstEntries.length,
      repeatEntryCount: repeated.history.filter((event) => event.event.tag === "STAGE_ENTRY_RECORDED" &&
        event.event.cause.tag === "CONFORMANCE").length,
      successorCount: firstSuccessors.length,
      repeatSuccessorCount: successors(repeated.history).length,
      entryPending: pendingStageEntry(runtime, repeated.owner)?.id === entry.id,
      independentStartRefused,
    })));
  } finally {
    await stopCoordinatorScheduler(runtime);
    database.close();
  }
};

const returnScenario = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repository, state, binary);
  try {
    const work = await seedSignedFixture(runtime, repository);
    updateWorkItemLifecycle(database, work.id, {
      stage: "AWAITING_SIGNOFF",
      status: "ACTIVE",
      outcome: null,
    });
    const terminal = listRuns(runtime, work.id).find(
      (value) => value.stage === "R3" && value.status === "COMPLETED",
    );
    if (terminal === undefined) throw new TypeError("fixture lacks the terminal R3 owner Run");
    const target = workItemDocumentPath("docs/order/work-items", work.id, "R3");
    const draft = appendRunEvent(runtime, terminal.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: target,
      baseSha256: null,
      role: "R3",
      authorityLayer: null,
      unifiedDiff: `--- /dev/null\n+++ b/${target}\n@@ -0,0 +1 @@\n+# R3 draft\n`,
      rationale: "unaccepted draft",
      supersedesProposalEventId: null,
    });
    const recorded = await submitStageDecision(runtime, work.id, {
      expectedStage: "AWAITING_SIGNOFF",
      expectedRunId: terminal.id,
      expectedRunEventSequence: draft.sequence,
      decision: { tag: "RETURN", returnTo: "R2", reason: "reanalyze before sign-off" },
    });
    const events = listRunEvents(runtime, terminal.id);
    const disposition = events.find(
      (value) => value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED",
    );
    const after = getWorkItem(runtime, work.id);
    const entry = events.find(
      (value) => value.event.tag === "STAGE_ENTRY_RECORDED" && value.event.cause.tag === "RETURN",
    );
    const entryId = entry?.event.tag === "STAGE_ENTRY_RECORDED" ? entry.id : null;
    const successors = listRuns(runtime, work.id).filter(
      (value) =>
        value.stage === "R2" &&
        listRunEvents(runtime, value.id).some(
          (event) =>
            event.event.tag === "STAGE_STARTED" &&
            "initialEntry" in event.event &&
            event.event.initialEntry === true &&
            "entryEventId" in event.event &&
            event.event.entryEventId === entryId,
        ),
    );
    await Promise.allSettled([...runtime.stageTurnTasks.values()]);
    for (const successor of successors) await stopActiveProvider(runtime, successor.id);
    const payload = recorded.event;
    if (payload.tag !== "STAGE_DECISION_RECORDED" || payload.decision.tag !== "RETURN")
      throw new TypeError("return decision encoding changed");
    const output = ReturnScenarioSchema.parse({
      recorded: {
        tag: payload.tag,
        owningStage: payload.owningStage,
        decision: {
          tag: payload.decision.tag,
          returnTo: payload.decision.returnTo,
          reason: payload.decision.reason,
        },
      },
      rejected:
        disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
          ? disposition.event.disposition
          : null,
      rejectedProposal:
        disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        disposition.event.proposalEventId === draft.id,
      adoptedRef:
        disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
          ? disposition.event.adoptedArtifactRefId
          : null,
      terminalUnchanged: getRun(runtime, terminal.id).status === "COMPLETED",
      stage: after.stage,
      status: after.status,
      successorCount: successors.length,
      entryBindsDecision:
        entry?.event.tag === "STAGE_ENTRY_RECORDED" &&
        entry.event.cause.tag === "RETURN" &&
        entry.event.cause.decisionEventId === recorded.id,
      draftUnpublished: !existsSync(join(repository, target)),
    });
    console.log(JSON.stringify(output));
  } finally {
    database.close();
  }
};

const apiT03Scenario = async (args: ScenarioArgs): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const { database, runtime } = openRuntime(repository, state, binary);
  try {
    const work = await seedSignedFixture(runtime, repository);
    const all = (): RunEvent[] =>
      listRuns(runtime, work.id).flatMap((run) => listRunEvents(runtime, run.id));
    const entries = (): RunEvent[] => all().filter((event) => event.event.tag === "STAGE_ENTRY_RECORDED");
    const firstAdmissions = (entryEventId: RunEventId): Successor[] =>
      all().flatMap((event) => {
        if (event.event.tag !== "STAGE_STARTED" || !("entryEventId" in event.event)) return [];
        if (event.event.entryEventId !== entryEventId || event.event.initialEntry !== true) return [];
        return [
          {
            runId: event.runId,
            startedId: event.id,
            entryEventId: event.event.entryEventId,
            initialEntry: event.event.initialEntry,
          },
        ];
      });
    const terminal = listRuns(runtime, work.id).find(
      (run) => run.stage === "R3" && run.status === "COMPLETED",
    );
    if (terminal === undefined) throw new TypeError("fixture lacks the terminal R3 owner Run");
    const olderR1 = listRuns(runtime, work.id).find(
      (run) => run.stage === "R1" && run.status === "COMPLETED",
    );
    if (olderR1 === undefined) throw new TypeError("fixture lacks an older completed R1 Run");
    const bytes = (): string => readFileSync(join(repository, legacyStagePaths.R1), "utf8");
    const bytesBefore = bytes();
    const drain = async (): Promise<void> => {
      await Promise.allSettled([...runtime.stageTurnTasks.values()]);
      for (const run of listRuns(runtime, work.id))
        if (runtime.activeProviders.has(run.id) || runtime.activeProviderDrains.has(run.id))
          await stopActiveProvider(runtime, run.id);
    };
    const settle = async (): Promise<void> => {
      await drain();
      for (const run of listRuns(runtime, work.id))
        if (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT")
          updateRun(runtime, run.id, { status: "CANCELLED", endedAt: nowIsoDateTime() });
    };
    const signOffReturn = async (to: "R1" | "R2") => {
      updateWorkItemLifecycle(database, work.id, {
        stage: "AWAITING_SIGNOFF",
        status: "ACTIVE",
        outcome: null,
      });
      const draft = appendRunEvent(runtime, terminal.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: legacyStagePaths.R3,
        baseSha256: null,
        role: "R3",
        authorityLayer: null,
        unifiedDiff: "--- /dev/null\n+++ b/r3\n@@ -0,0 +1 @@\n+# draft\n",
        rationale: "api-t03",
        supersedesProposalEventId: null,
      });
      const decision = await submitStageDecision(runtime, work.id, {
        expectedStage: "AWAITING_SIGNOFF",
        expectedRunId: terminal.id,
        expectedRunEventSequence: draft.sequence,
        decision: { tag: "RETURN", returnTo: to, reason: `api-t03 ${to}` },
      });
      await drain();
      return { decisionId: decision.id, draftId: draft.id };
    };
    const fact = (decisionId: RunEventId, draftId: RunEventId): ReturnFact => {
      const entry = entries().find(
        (event) =>
          event.event.tag === "STAGE_ENTRY_RECORDED" &&
          event.event.cause.tag === "RETURN" &&
          event.event.cause.decisionEventId === decisionId,
      );
      if (
        entry === undefined ||
        entry.event.tag !== "STAGE_ENTRY_RECORDED" ||
        entry.event.cause.tag !== "RETURN"
      )
        throw new TypeError("Return committed no entry");
      return {
        decisionId,
        entryId: entry.id,
        from: entry.event.from,
        to: entry.event.to,
        cause: entry.event.cause.tag,
        causeDecisionId: entry.event.cause.decisionEventId,
        previousEntryEventId: entry.event.previousEntryEventId,
        successors: firstAdmissions(entry.id),
        terminalStatus: getRun(runtime, terminal.id).status,
        draftRejected: all().some(
          (event) =>
            event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
            event.event.disposition === "REJECTED" &&
            event.event.proposalEventId === draftId,
        ),
      };
    };
    const firstReturn = await signOffReturn("R2");
    const first = fact(firstReturn.decisionId, firstReturn.draftId);
    await settle();
    const secondReturn = await signOffReturn("R1");
    const second = fact(secondReturn.decisionId, secondReturn.draftId);
    const bytesAfter = bytes();

    await settle();
    const crashDecision = appendRunEvent(runtime, terminal.id, {
      tag: "STAGE_DECISION_RECORDED",
      owningStage: "AWAITING_SIGNOFF",
      decision: { tag: "RETURN", returnTo: "R1", reason: "crash before admission" },
    });
    const crashEntry = recordStageEntry(
      runtime,
      terminal,
      "AWAITING_SIGNOFF",
      "R1",
      { tag: "RETURN", decisionEventId: crashDecision.id },
    );
    updateWorkItemLifecycle(database, work.id, {
      stage: "R1",
      status: "ACTIVE",
      outcome: null,
    });
    const pendingBefore = pendingStageEntry(runtime, getWorkItem(runtime, work.id))?.id ?? null;
    const woken = await wakePendingStageEntry(runtime, work.id);
    await drain();
    const crash = {
      entryId: crashEntry.id,
      previousEntryEventId:
        crashEntry.event.tag === "STAGE_ENTRY_RECORDED"
          ? crashEntry.event.previousEntryEventId
          : null,
      pendingBefore,
      wakeRunId: woken?.id ?? null,
      successors: firstAdmissions(crashEntry.id),
      repeatRunId: (await wakePendingStageEntry(runtime, work.id))?.id ?? null,
    };

    await settle();
    const restartDecision = appendRunEvent(runtime, terminal.id, {
      tag: "STAGE_DECISION_RECORDED",
      owningStage: "AWAITING_SIGNOFF",
      decision: { tag: "RETURN", returnTo: "R1", reason: "restart before admission" },
    });
    const restartEntry = recordStageEntry(
      runtime,
      terminal,
      "AWAITING_SIGNOFF",
      "R1",
      { tag: "RETURN", decisionEventId: restartDecision.id },
    );
    updateWorkItemLifecycle(database, work.id, {
      stage: "R1",
      status: "ACTIVE",
      outcome: null,
    });
    const runsBefore = listRuns(runtime, work.id).length;
    await runCoordinatorTick(runtime, [repository]);
    await drain();
    const restart = {
      entryId: restartEntry.id,
      successors: firstAdmissions(restartEntry.id),
      runsBefore,
      runsAfter: listRuns(runtime, work.id).length,
    };

    const item = getWorkItem(runtime, work.id);
    const own = listRuns(runtime, work.id);
    const ownEvents = all();
    const chain = {
      headId: stageEntryHead(item, own, ownEvents)?.id ?? null,
      consumed: [first, second, crash, restart].map((value) =>
        stageEntryIsConsumed(ownEvents, value.entryId),
      ),
      entryIds: entries().map((event) => event.id),
      previousEntryEventIds: entries().map((event) =>
        event.event.tag === "STAGE_ENTRY_RECORDED" ? event.event.previousEntryEventId : null,
      ),
      decisionCount: ownEvents.filter((event) => event.event.tag === "STAGE_DECISION_RECORDED").length,
      adoptedCount: ownEvents.filter(
        (event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
          event.event.disposition === "ADOPTED",
      ).length,
      syntheticInputCount: ownEvents.filter((event) => event.event.tag === "HUMAN_INPUT_RECEIVED")
        .length,
    };
    const output = ApiT03ScenarioSchema.parse({
      returns: [first, second],
      crash,
      restart,
      chain,
      bytes: [bytesBefore, bytesAfter],
      olderR1Id: olderR1.id,
    });
    console.log(JSON.stringify(output));
  } finally {
    database.close();
  }
};

type ScenarioName = "accept-linked" | "post-linked-recovery" | "terminal-precommit-recovery" | "reject-negative-r1" | "return" | "api-t03";

const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "accept-linked":
    case "reject-negative-r1":
      await acceptLinkedScenario(args);
      return;
    case "post-linked-recovery":
      await postLinkedRecoveryScenario(args);
      return;
    case "terminal-precommit-recovery":
      await terminalPrecommitRecoveryScenario(args);
      return;
    case "return":
      await returnScenario(args);
      return;
    case "api-t03":
      await apiT03Scenario(args);
      return;
    default:
      throw new TypeError(
        "usage: s9-daemon-decision-scenarios.ts <accept-linked|return|api-t03> <repository> <state> <provider>",
      );
  }
};

await main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
