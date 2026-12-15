import { serveScenarios } from "./daemon-fixtures.ts";
/**
 * Bun-only scenario child for daemon authority proofs. Every value printed as
 * JSON is a canonical fact or id read back from production storage; no database
 * handle, runtime, provider or server object crosses this process boundary.
 * The signed/candidate fixtures are produced by the released daemon-fixtures.ts
 * owner, never by copied seed programs. Assertions that used to beimplicit in
 * injected programs are explicit here and fail the child with a nonzero exit.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  closeSync,
  constants,
  cpSync,
  existsSync,
  fchmodSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  readlinkSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import {
  AbsoluteDirectoryPathSchema,
  type Approval,
  AgentInstructionsConfigV3Schema,
  type EvidenceRef,
  EvidenceRefSchema,
  type ExecutionTask,
  InstructionBindingV3Schema,
  type HumanInputCategory,
  type OrderConfigV5,
  OrderConfigV5Schema,
  ProjectIdSchema,
  ProjectWorkflowSettingsSchema,
  ProviderPreparedRequestSchema,
  ProviderSubmissionSchema,
  type Run,
  type RunEvent,
  type RunEventPayload,
  RunEventSchema,
  RunStatusSchema,
  Sha256Schema,
  StageCompletionSchema,
  type WorkItem,
} from "../src/core/contracts.ts";
import {
  applicableOrderSource,
  selectOrderAuthorityRanges,
  selectSignedExecutionPromptMaterial,
  signedContextUsesV4,
} from "../src/core/authority-selection.ts";
import {
  exactProjectSettings,
  parseProjectAgentInstructionsConfig,
  selectProjectEffectiveMethod,
} from "../src/core/agent-instructions.ts";
import { candidateMembershipCanonicalJson } from "../src/core/candidate-verification.ts";
import { canonicalJson, latestCurrentStageRun } from "../src/core/canonical.ts";
import {
  admitSignedTaskBlockForSchema,
  parseSignedTaskBlockFromPlan,
} from "../src/core/execution.ts";
import { type PreSignoffStage, resolveSourceAwareAuthorityRefs } from "../src/core/governance.ts";
import {
  renderWorkItemSourceMarkdown,
  stageTemplateForSchema,
  workItemDocumentPath,
} from "../src/core/work-item-source.ts";
import {
  approvalClosure,
  approvalContext,
  approvalContextForRun,
  approvalFreshness,
  canonicalTasksForApproval,
  computeSignoffPackage,
  signedManifestForClosure,
  signOffWorkItem,
  verifyApprovalClosureBytes,
} from "../src/daemon/approval-authority.ts";
import {
  currentFileArtifact,
  resolveCurrentStageAuthority,
  resolveStageContextState,
} from "../src/daemon/authority.ts";
import {
  createWorkItem,
  getRun,
  getWorkItem,
  getWorkItemSource,
  listExecutionTasks,
  startStageRun,
  stopCoordinatorScheduler,
  waitForExecutionDrains,
  listRuns,
  pauseCoordinatorScheduler,
  readArtifactProposalTarget,
  recoverInterruptedRuns,
  runCoordinatorTick,
  saveSource,
  saveSourceBody,
  submitRunInput,
} from "../src/daemon/coordinator.ts";
import { pendingStageEntry, stageEntryHistory } from "../src/daemon/run-history.ts";
import { startAcceptedConformanceRun } from "../src/daemon/stage.ts";
import { createExecutionRun, prepareExecutionBinding } from "../src/daemon/execution.ts";
import { executionPrompt } from "../src/daemon/execution-turn.ts";
import {
  projectInstructionModelReadiness,
  readInstructionBindingRoot,
  recordInstructionBinding,
  resolveRetainedModelForRun,
} from "../src/daemon/instruction-binding.ts";
import {
  admittedProposalTuples,
  adoptArtifactProposal,
  adoptArtifactProposalUnlocked,
  hasUnresolvedArtifactProposal,
  rejectArtifactProposal,
  observeProposalAdoptionEligibility,
  proposalTupleIsAdmitted,
  reconcilePendingArtifactProposals,
} from "../src/daemon/proposal-publication.ts";
import {
  adoptProposalPatch,
  requireProposalIntentStagingAbsent,
  verifyProposalPatchAdoption,
} from "../src/shell/proposal-patch.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import {
  appendRunEvent,
  insertRun,
  listRunEvents,
  nextAttempt,
  updateRun,
} from "../src/daemon/run.ts";
import {
  readEvidenceRef,
  readRequiredTextEvidence,
  recordProviderDiagnostics,
  writeRunEvidence,
} from "../src/daemon/run-evidence.ts";
import {
  createCoordinatorRuntime,
  createCoordinatorRuntimeOwner,
  type CoordinatorRuntime,
} from "../src/daemon/runtime.ts";
import { runReadyCoordinatorTick } from "../src/daemon/settings.ts";
import { stagePrompt } from "../src/daemon/stage-prompt.ts";
import { readStageConformanceFeedback } from "../src/daemon/stage-feedback.ts";
import {
  readAgentInstructionsState,
  writeAgentInstructionsExpected,
} from "../src/shell/agent-instructions-config.ts";
import { readRetainedOrderAuthority } from "../src/shell/authority-bytes.ts";
import { buildOrderConfig, readOrderConfig, writeOrderConfig } from "../src/shell/config.ts";
import { captureCandidate } from "../src/shell/candidate-workspace.ts";
import { openCodePromptId, providerOutputProjectionForRole } from "../src/shell/opencode-turn.ts";
import { loadValidatedProjectManifest, repositoryPatternMatches } from "../src/shell/project.ts";
import {
  createFreshCheckout,
  enumerateCommittedTree,
  readCommittedFile,
  resolveHeadCommit,
} from "../src/shell/repository.ts";
import {
  claimStateRootCustody,
  newApprovalId,
  newExecutionTaskId,
  newRunEventId,
  newRunId,
  nowIsoDateTime,
  sha256,
  sha256Text,
} from "../src/shell/runtime.ts";
import {
  closeOrderDatabase,
  loadApprovalsForWorkItem,
  loadArtifact,
  loadArtifactsForWorkItem,
  openOrderDatabase,
  promoteIdeaToR1,
  storeApproval,
  storeArtifactDependency,
  storeExecutionTask,
  updateWorkItemLifecycle,
  withTransaction,
} from "../src/shell/sqlite.ts";
import {
  readWorkItemSource,
  replaceWorkItemSourceFile,
} from "../src/shell/work-item-source.ts";
import {
  conformStage,
  installEvidenceConfirmationFault,
  prepareSignoffFixture,
  seedCandidateFixture,
  signOffFixture,
} from "./daemon-fixtures.ts";
import {
  currentV2PlanTemplate,
  currentV2StageFixture,
  fixtureManifest,
  vacuousCurrentV2Plan,
} from "./daemon-support.ts";

const model = { providerID: "opencode", id: "glm-5.3-flash-free" } as const;
type Model = { providerID: string; id: string };
const MODEL: Model = { providerID: "opencode", id: "glm-5.3-flash-free" };

type ScenarioArgs = readonly string[];
const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};
const optionalArg = (args: ScenarioArgs, index: number): string | null => args[index] ?? null;
const parseJson = <T>(value: string): T => JSON.parse(value) as T;
const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const bytes = (value: string): Uint8Array => new TextEncoder().encode(value);
const json = (value: unknown): void => {
  process.stdout.write(JSON.stringify(value) + "\n");
};
const refuses = (action: () => unknown): boolean => {
  try {
    action();
    return false;
  } catch {
    return true;
  }
};
const refusesAsync = async (action: () => Promise<unknown>): Promise<boolean> => {
  try {
    await action();
    return false;
  } catch {
    return true;
  }
};
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const proposalUnifiedDiff = (event: RunEventPayload): string => {
  if (event.tag !== "ARTIFACT_PROPOSAL_CREATED")
    throw new TypeError("event is not an artifact proposal");
  return event.unifiedDiff;
};

/** Strict v5 OrderConfig + strict v3 AgentInstructionsConfigV3: the one
 * registered Project "fixture" is fenced to its exact canonical Git root. The
 * strict selector admits no global/default fallback, so every successor
 * binding resolves against this exact row rather than a stale fixture. The
 * model matches the fake provider's only offered model so the bound method
 * stays productive. No assertion or production path is weakened. */
const registerStrictFixtureState = (
  stateRoot: string,
  repositoryRoot: string,
): OrderConfigV5 => {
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
  return config;
};

type Opened = Readonly<{ database: ReturnType<typeof openOrderDatabase>; runtime: CoordinatorRuntime }>;
const openRuntime = (repositoryRoot: string, stateRoot: string): Opened => {
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  return { database, runtime };
};

const stagePathsV1 = {
  R1: "docs/r1.md",
  R2: "docs/r2.md",
  DESIGN: "docs/design.md",
  PLAN: "docs/plan.md",
  R3: "docs/r3.md",
} as const;
const stageLayersV1 = {
  R1: "P1",
  R2: "P3",
  DESIGN: "P6",
  PLAN: "P7",
  R3: "P7",
} as const;

/** Register the exact project refs by which a prior-stage output admits its
 * downstream GOVERNANCE authority paths. Every ref target is already selected
 * by that authority layer in the fixture manifest. */
const declareAuthorityRefs = (
  manifest: string,
  refs: Readonly<Record<string, string>>,
): string =>
  manifest.replace(
    "[refs]\n",
    `[refs]\n${Object.entries(refs)
      .map(([ref, path]) => `${ref} = "${path}"`)
      .join("\n")}\n`,
  );

/** Bind a forced-stage fixture to its exact current upstream authority. Each
 * prior stage's canonical document is admitted as that stage's producing output
 * and settled through the same conformance owner the downstream context reads;
 * jumping straight to R2/DESIGN otherwise leaves R1/R2 stale after strict
 * cutover. Declared refs make the targeted authority paths current material.
 * Identity, refusal and assertion propositions stay unchanged. */
const seedCurrentUpstreamAuthority = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItem["id"],
  through: "R1" | "R2",
  declaredRefs: readonly string[] = [],
): Promise<void> => {
  const stages = through === "R1" ? (["R1"] as const) : (["R1", "R2"] as const);
  for (const stage of stages) {
    const work = getWorkItem(runtime, workItemId);
    const path = stagePathsV1[stage];
    if (declaredRefs.length > 0) {
      const absolute = join(work.repositoryRoot, path);
      writeFileSync(
        absolute,
        `${readFileSync(absolute, "utf8")}\n${declaredRefs.join(" ")} declared\n`,
      );
    }
    const artifact = await currentFileArtifact(runtime, work, path, stage, stageLayersV1[stage]);
    await conformStage(runtime, workItemId, stage, artifact);
  }
};

const prepareConformedFixture = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  schemaId: "change-v1" | "change-v2" = "change-v1",
  planMarkdown: string | null = null,
): Promise<Awaited<ReturnType<typeof prepareSignoffFixture>>> => {
  const work = await prepareSignoffFixture(runtime, repositoryRoot, schemaId, planMarkdown);
  const paths = schemaId.endsWith("-v2")
    ? Object.fromEntries(
        ["R1", "R2", "DESIGN", "PLAN", "R3"].map((stage) => [
          stage,
          workItemDocumentPath("docs/order/work-items", work.id, stage as "R1"),
        ]),
      )
    : stagePathsV1;
  for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"] as const) {
    // A current-v2 producing lifecycle output carries the exact canonical
    // WorkItem identity and no authority layer; a legacy v1 stage output keeps
    // its stage layer. Signing the wrong identity here makes every downstream
    // resolving context reject the output as not the exact current stage.
    const authorityLayer = schemaId.endsWith("-v2") ? null : stageLayersV1[stage];
    const artifact = await currentFileArtifact(runtime, work, paths[stage] as never, stage, authorityLayer as never);
    await conformStage(runtime, work.id, stage, artifact);
  }
  return work;
};

/** Start a pre-signoff stage through the admitted terminal-predecessor recovery
 * path. The settled predecessor's exact STAGE_STARTED evidence is fixture setup
 * only; admission, the recovery Run and all provider effects belong to the
 * production owner. Non-IDEA ordinary Start is no longer an admitted command. */
const startRecoveredStageRun = async (
  runtime: CoordinatorRuntime,
  work: WorkItem,
  stage: PreSignoffStage,
): Promise<Run> => {
  const predecessor = insertRun(runtime, {
    id: newRunId(),
    workItemId: work.id,
    executionTaskId: null,
    stage,
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status: "RUNNING",
    attempt: nextAttempt(runtime, work.id, stage, null),
    baselineCommit: await resolveHeadCommit(work.repositoryRoot),
    contextHash: sha256Text(`admitted terminal predecessor ${stage}`),
    providerSessionId: null,
    terminalClassification: null,
    startedAt: nowIsoDateTime(),
    endedAt: null,
  });
  appendRunEvent(runtime, predecessor.id, {
    tag: "STAGE_STARTED",
    stage,
    mode: "INTERACTIVE",
    contextHash: predecessor.contextHash,
  });
  updateRun(runtime, predecessor.id, {
    status: "CANCELLED",
    terminalClassification: null,
    endedAt: nowIsoDateTime(),
    providerSessionId: null,
  });
  return startStageRun(runtime, work.id, {
    mode: "INTERACTIVE",
    expectedTerminalRunId: predecessor.id,
  });
};

/** Start the exact current stage through its committed unconsumed entry when
 * one exists, otherwise through the admitted terminal-predecessor recovery.
 * No public manual Start or consumed-entry replay is used. */
const startFixtureStageRun = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  work: WorkItem,
  stage: PreSignoffStage,
): Promise<Run> => {
  if (pendingStageEntry(runtime, work) !== null) {
    // All fixture-owned turns are drained and settled; drop any stale in-memory
    // claim from the seeded predecessor so the coordinator can consume the
    // committed entry through its own wake owner.
    runtime.operatorMutations.delete(work.id);
    await runCoordinatorTick(runtime, [repositoryRoot]);
    const started = latestCurrentStageRun(getWorkItem(runtime, work.id), listRuns(runtime, work.id));
    if (started === null || started.stage !== stage || started.status !== "RUNNING")
      throw new TypeError(`F02 fixture stage entry did not wake ${stage}`);
    return started;
  }
  return startRecoveredStageRun(runtime, work, stage);
};

/** Seed upstream prerequisites for isolated F02 consumer behavior.
 * Outcome and human ACCEPT are inserted before actual publication and
 * linked conformance. Their productive admission is NOT certified here;
 * that belongs to PV-PROPOSAL/PV-EXECUTION. */
const conformUpstreamStagesForV2 = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  work: WorkItem,
  stages: readonly PreSignoffStage[],
  providerRoot: string,
): Promise<void> => {
  // The fixture drives each admitted stage entry explicitly; suppress the
  // background coalesced refill so no competing Run can claim the same entry.
  pauseCoordinatorScheduler(runtime);
  const first = stages[0];
  if (first === undefined) return;
  updateWorkItemLifecycle(runtime.database, work.id, { stage: first, status: "ACTIVE", outcome: null });
  for (const stage of stages) {
    const current = getWorkItem(runtime, work.id);
    if (current.stage !== stage || current.status !== "ACTIVE")
      throw new TypeError(`F02 fixture upstream owner drift at ${stage}: ${current.stage}/${current.status}`);
    const path = workItemDocumentPath("docs/order/work-items", work.id, stage);
    const before = readFileSync(join(repositoryRoot, path), "utf8");
    const after = before + `\nFixture admitted ${stage} output.\n`;
    const a = before.split("\n");
    const b = after.split("\n");
    if (a.at(-1) === "") a.pop();
    if (b.at(-1) === "") b.pop();
    const unifiedDiff = `--- a/${path}\n+++ b/${path}\n@@ -1,${a.length} +1,${b.length} @@\n` +
      a.map((line) => `-${line}\n`).join("") + b.map((line) => `+${line}\n`).join("");
    writeFileSync(join(providerRoot, "ordered-outputs.json"), JSON.stringify([
      JSON.stringify([
        { tag: "AGENT_MESSAGE_FINAL", text: `${stage} fixture proposal rationale`, evidence: [] },
        {
          tag: "ARTIFACT_PROPOSAL_CREATED",
          targetPath: path,
          role: stage,
          authorityLayer: null,
          baseSha256: sha256Text(before),
          unifiedDiff,
          rationale: `fixture admitted ${stage} proposal`,
          supersedesProposalEventId: null,
        },
      ]),
    ]));
    const first = await startFixtureStageRun(runtime, repositoryRoot, current, stage);
    await Promise.all([...runtime.stageTurnTasks.values()]);
    const proposed = listRunEvents(runtime, first.id).find(
      (event) => event.event.tag === "ARTIFACT_PROPOSAL_CREATED",
    );
    if (proposed === undefined) throw new TypeError(`F02 fixture ${stage} proposed no output`);
    const outcome = appendRunEvent(runtime, first.id, {
      tag: "STAGE_OUTCOME_PROPOSED",
      completion: StageCompletionSchema.parse({
        stage,
        outcome: stage === "R1" ? "CONFIRMED" : "ACCEPTED",
      }),
    });
    const decision = appendRunEvent(runtime, first.id, {
      tag: "STAGE_DECISION_RECORDED",
      owningStage: stage,
      decision: {
        tag: "ACCEPT",
        outcomeEventId: outcome.id,
        target: { tag: "PROPOSAL", proposalEventId: proposed.id },
      },
    });
    const adopted = await adoptArtifactProposalUnlocked(runtime, proposed.id, false, decision.id);
    writeFileSync(join(providerRoot, "ordered-outputs.json"), JSON.stringify([
      JSON.stringify([
        { tag: "AGENT_MESSAGE_FINAL", text: `${stage} fixture completion rationale`, evidence: [] },
        {
          tag: "STAGE_COMPLETED",
          completion: StageCompletionSchema.parse({
            stage,
            outcome: stage === "R1" ? "CONFIRMED" : "ACCEPTED",
          }),
          artifactRefIds: [adopted.id],
        },
      ]),
    ]));
    // The fixture has recorded one ACCEPT and its exact adoption. The internal
    // continuation owner, not public recovery Start, consumes that obligation.
    const second = await startAcceptedConformanceRun(runtime, decision.id);
    await Promise.all([...runtime.stageTurnTasks.values()]);
    await waitForExecutionDrains(runtime);
    const conformance = listRunEvents(runtime, second.id).find(
      (event) => event.event.tag === "CONFORMANCE_PASSED",
    );
    if (conformance === undefined) throw new TypeError(`F02 fixture ${stage} conformance refused`);
  }
};

const signoffFixture = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  schemaId: "change-v1" | "change-v2" = "change-v1",
  planMarkdown: string | null = null,
): Promise<{ work: Awaited<ReturnType<typeof prepareSignoffFixture>>; approval: Approval }> => {
  const work = await prepareConformedFixture(runtime, repositoryRoot, schemaId, planMarkdown);
  const approval = await signOffFixture(runtime, work.id, "human");
  return { work, approval };
};

/* ------------------------------------------------------------------------- *
 * R02 sign-off with exact committed rematerialized artifact identities.
 * ------------------------------------------------------------------------- */
const committedSignoffScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot);
  try {
    const work = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
    for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"] as const) {
      const artifact = await currentFileArtifact(
        runtime,
        work,
        stagePathsV1[stage],
        stage,
        stageLayersV1[stage],
      );
      await conformStage(runtime, work.id, stage, artifact);
    }
    // Advance HEAD with an unrelated commit after conformance. Rematerialization
    // must produce new committed ids while preserving the exact original bytes.
    writeFileSync(join(repositoryRoot, "docs", "unrelated.txt"), "unrelated material\n");
    if (
      spawnSync("git", ["add", "--", "docs/unrelated.txt"], { cwd: repositoryRoot }).status !== 0
    )
      throw new TypeError("fixture add failed");
    if (
      spawnSync("git", ["commit", "-qm", "advance baseline"], { cwd: repositoryRoot }).status !== 0
    )
      throw new TypeError("fixture commit failed");

    const before = loadApprovalsForWorkItem(database, work.id).length;
    const prepared = await computeSignoffPackage(runtime, work.id);
    const afterObservation = loadApprovalsForWorkItem(database, work.id).length;
    const approval = await signOffWorkItem(runtime, work.id, prepared.packageHash, "fixture-reviewer");
    let stale: string | null = null;
    try {
      await signOffWorkItem(runtime, work.id, `sha256:${"0".repeat(64)}`, "other-reviewer");
    } catch (error) {
      stale = message(error);
    }
    const committed = [prepared.r3, prepared.plan, ...prepared.material];
    json({
      before,
      afterObservation,
      distinctR3: prepared.conformedR3.id !== prepared.r3.id,
      distinctPlan: prepared.conformedPlan.id !== prepared.plan.id,
      conformedRoles: [prepared.conformedR3.role, prepared.conformedPlan.role],
      committedRoles: [prepared.r3.role, prepared.plan.role],
      mappingR3: prepared.rematerializedFrom.get(prepared.conformedR3.id) ?? null,
      mappingPlan: prepared.rematerializedFrom.get(prepared.conformedPlan.id) ?? null,
      mappingSize: prepared.rematerializedFrom.size,
      conformedSize: prepared.conformedClosure.length,
      committedSize: committed.length,
      sameBytes:
        prepared.conformedClosure.length === prepared.material.length + 2 &&
        prepared.conformedClosure.every((artifact) => {
          const found = committed.find(
            (value) => value.id === prepared.rematerializedFrom.get(artifact.id),
          );
          return (
            found !== undefined &&
            found.sha256 === artifact.sha256 &&
            found.repositoryPath === artifact.repositoryPath &&
            found.role === artifact.role
          );
        }),
      approvalWorkItem: approval.workItemId,
      approvalPackage: approval.packageHash === prepared.packageHash,
      stale,
    });
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * U2-DEC06-PLAN-PROPOSAL-ADOPT. The staged PLAN proposal is published through
 * the real current-stage ACCEPT consent and Git proof; no manual command.
 * ------------------------------------------------------------------------- */
const planProposalAdoptScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const wrapper = requireArg(args, 2);
  const arm = requireArg(args, 3);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot);
  try {
    const work = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
    for (const stage of ["R1", "R2", "DESIGN"] as const) {
      const artifact = await currentFileArtifact(
        runtime,
        work,
        stagePathsV1[stage],
        stage,
        stageLayersV1[stage],
      );
      await conformStage(runtime, work.id, stage, artifact);
    }
    updateWorkItemLifecycle(database, work.id, {
      stage: "PLAN",
      status: "ACTIVE",
      outcome: null,
    });
    const workItem = getWorkItem(runtime, work.id);
    const target = workItemDocumentPath("docs/order/work-items", workItem.id, "PLAN");
    mkdirSync(dirname(join(repositoryRoot, target)), { recursive: true });
    writeFileSync(join(repositoryRoot, target), "# plan\n");
    const baseline = await resolveHeadCommit(repositoryRoot);
    const run = insertRun(runtime, {
      id: newRunId(),
      workItemId: workItem.id,
      executionTaskId: null,
      stage: "PLAN",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: nextAttempt(runtime, workItem.id, "PLAN", null),
      baselineCommit: baseline,
      contextHash: sha256Text("plan-adopt"),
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
    const base = sha256Text("# plan\n");
    const proposal = appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: target,
      baseSha256: base,
      role: "PLAN",
      authorityLayer: null,
      unifiedDiff: `--- a/${target}\n+++ b/${target}\n@@ -1 +1 @@\n-# plan\n+# plan adopted\n`,
      rationale: "adopt exact plan",
      supersedesProposalEventId: null,
    });
    if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
      throw new TypeError("proposal encoding changed");
    const verified = await verifyProposalPatchAdoption(
      repositoryRoot,
      target,
      base,
      proposal.event.unifiedDiff,
    );
    const later = appendRunEvent(runtime, run.id, {
      tag: "AGENT_MESSAGE_FINAL",
      text: "Review the exact proposal",
      evidence: [],
    });
    const history = JSON.stringify(listRunEvents(runtime, run.id));
    const proof = await observeProposalAdoptionEligibility(runtime, proposal.id, run.id, later.sequence);
    const proofExact =
      JSON.stringify(proof) === JSON.stringify(proposal) &&
      JSON.stringify(listRunEvents(runtime, run.id)) === history;

    // A controlled Git wrapper mutates material authority during the Git proof.
    // The read-only eligibility observer must refuse without any durable effect.
    const agentPath = join(repositoryRoot, "AGENTS.md");
    const agentBytes = readFileSync(agentPath);
    process.env.WF_REPO = repositoryRoot;
    process.env.WF_ARM = arm;
    process.env.PATH = `${wrapper}:${process.env.PATH ?? ""}`;
    writeFileSync(arm, "armed");
    const refused = await refusesAsync(async () => {
      await observeProposalAdoptionEligibility(runtime, proposal.id, run.id, later.sequence);
    });
    const raceSafe =
      refused &&
      !existsSync(arm) &&
      JSON.stringify(listRunEvents(runtime, run.id)) === history &&
      readFileSync(join(repositoryRoot, target), "utf8") === "# plan\n";
    writeFileSync(agentPath, agentBytes);

    // Record the exact current-stage ACCEPT, then publish through the real
    // production adoption owner that consumes that consent.
    const completion: RunEventPayload = {
      tag: "STAGE_OUTCOME_PROPOSED",
      completion: { stage: "PLAN", outcome: "ACCEPTED" },
    };
    const outcome = appendRunEvent(runtime, run.id, completion);
    const decision = appendRunEvent(runtime, run.id, {
      tag: "STAGE_DECISION_RECORDED",
      owningStage: "PLAN",
      decision: {
        tag: "ACCEPT",
        outcomeEventId: outcome.id,
        target: { tag: "PROPOSAL", proposalEventId: proposal.id },
      },
    });
    await adoptArtifactProposalUnlocked(runtime, proposal.id, false, decision.id);
    const events = listRunEvents(runtime, run.id);
    const intent = events.find(
      (value) => value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
    );
    const disposition = events.find(
      (value) => value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED",
    );
    if (disposition?.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED")
      throw new TypeError("proposal was not dispositioned");
    const artifact =
      disposition.event.adoptedArtifactRefId === null
        ? null
        : loadArtifact(database, disposition.event.adoptedArtifactRefId);
    const current = getWorkItem(runtime, work.id);
    json({
      proofExact,
      raceSafe,
      oneIntent:
        events.filter((value) => value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED")
          .length === 1,
      intentProposal:
        intent?.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
        intent.event.proposalEventId === proposal.id,
      disposition: disposition.event.disposition,
      artifactPath: artifact?.repositoryPath,
      artifactSha: artifact?.sha256,
      expectedSha: verified.postimageSha256,
      bytes: readFileSync(join(repositoryRoot, target), "utf8"),
      stage: current.stage,
      noPromotion: current.stage === "PLAN",
    });
  } finally {
    database.close();
  }
};


/* ------------------------------------------------------------------------- *
 * Sign-off, approval freshness, criterion sufficiency and execution consent.
 * ------------------------------------------------------------------------- */
const signoffOnceScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot);
  try {
    const work = await prepareConformedFixture(runtime, repositoryRoot);
    const prepared = await computeSignoffPackage(runtime, work.id);
    const first = await signOffWorkItem(runtime, work.id, prepared.packageHash, "fixture-reviewer");
    const before = JSON.stringify(loadApprovalsForWorkItem(database, work.id));
    let repeated: string | null = null;
    try {
      await signOffWorkItem(runtime, work.id, prepared.packageHash, "other-reviewer");
    } catch (error) {
      repeated = message(error);
    }
    let stale: string | null = null;
    try {
      await signOffWorkItem(runtime, work.id, `sha256:${"0".repeat(64)}`, "other-reviewer");
    } catch (error) {
      stale = message(error);
    }
    const approvals = loadApprovalsForWorkItem(database, work.id);
    json({
      first: first.workItemId === work.id && first.packageHash === prepared.packageHash,
      repeated,
      stale,
      approvalCount: approvals.length,
      unchanged: before === JSON.stringify(approvals),
      tasks: approvals.length === 1 ? (await canonicalTasksForApproval(runtime, approvals[0]!)).length : -1,
    });
  } finally {
    database.close();
  }
};

const criterionScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const plan = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot);
  try {
    const work = await prepareConformedFixture(runtime, repositoryRoot, "change-v1", plan);
    const prepared = await computeSignoffPackage(runtime, work.id);
    json({
      ok: true,
      taskCount: prepared.taskBlock.tasks.length,
      refs: prepared.taskBlock.tasks.flatMap((value) => value.acceptanceRefs),
      gates: prepared.taskBlock.tasks.flatMap((value) => value.gateIds),
      conformedPlanRole: prepared.conformedPlan.role,
      committedPlanRole: prepared.plan.role,
    });
  } finally {
    database.close();
  }
};

const staleSignoffScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const mutation = requireArg(args, 2);
  let rejected = false;
  let detail = "";
  try {
    const { database, runtime } = openRuntime(repositoryRoot, stateRoot);
    try {
      const work = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
      for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"] as const) {
        const artifact = await currentFileArtifact(
          runtime,
          work,
          stagePathsV1[stage],
          stage,
          stageLayersV1[stage],
        );
        await conformStage(runtime, work.id, stage, artifact);
      }
      // The mutation is a fixed canonical fixture path, never caller code.
      if (mutation === "material") {
        writeFileSync(join(repositoryRoot, "AGENTS.md"), "# changed material P1 authority\n");
      } else {
        writeFileSync(join(repositoryRoot, "docs", "unrelated-authority-change.txt"), "unrelated\n");
      }
      await computeSignoffPackage(runtime, work.id);
    } finally {
      database.close();
    }
  } catch (error) {
    rejected = true;
    detail = message(error);
  }
  json({ rejected, message: detail });
};

const approvalFreshnessScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const kind = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot);
  try {
    const { work, approval } = await signoffFixture(runtime, repositoryRoot);
    if (kind === "new-reachable") {
      writeFileSync(
        join(repositoryRoot, "docs", "governance", "new.md"),
        "# newly reachable but unreferenced P1 authority\n",
      );
    } else {
      writeFileSync(join(repositoryRoot, "AGENTS.md"), "# changed material P1 authority\n");
    }
    json(await approvalFreshness(runtime, approval));
  } finally {
    database.close();
  }
};

const exactApprovalTasksScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot);
  try {
    const { work, approval } = await signoffFixture(runtime, repositoryRoot);
    const original = await listExecutionTasksFor(runtime, work.id);
    // Distinct packages keep the UNIQUE packageHash identity lawful; only the
    // historical read position changes, never the current membership proof.
    const historic = {
      ...approval,
      id: newApprovalId(),
      approvedAt: "2020-01-01T00:00:00.000Z",
      packageHash: sha256Text("historic approval package"),
    } as Approval;
    storeApproval(database, historic);
    const empty = await listExecutionTasksFor(runtime, work.id, historic.id);
    const firstOriginal = original[0];
    if (firstOriginal === undefined) throw new TypeError("fixture approval has no task");
    storeExecutionTask(database, { ...firstOriginal, id: newExecutionTaskId(), approvalId: historic.id, state: "BLOCKED" });
    const historical = await listExecutionTasksFor(runtime, work.id, historic.id);
    const unavailable = {
      ...historic,
      id: newApprovalId(),
      baselineCommit: "0".repeat(40),
      packageHash: sha256Text("unavailable approval package"),
    } as Approval;
    storeApproval(database, unavailable);
    storeExecutionTask(database, { ...firstOriginal, id: newExecutionTaskId(), approvalId: unavailable.id });
    const unavailableRejected = await refusesAsync(async () => {
      await listExecutionTasksFor(runtime, work.id, unavailable.id);
    });
    const current = await listExecutionTasksFor(runtime, work.id);
    const explicitCurrent = await listExecutionTasksFor(runtime, work.id, approval.id);
    updateWorkItemLifecycle(database, work.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
    const upstream = await listExecutionTasksFor(runtime, work.id);
    const retained = await listExecutionTasksFor(runtime, work.id, approval.id);
    json({
      empty: empty.length,
      historical: historical.map((task) => task.state),
      unavailableRejected,
      currentOnly: JSON.stringify(current) === JSON.stringify(original),
      explicitCurrent: JSON.stringify(explicitCurrent) === JSON.stringify(original),
      upstream: upstream.length,
      retained: JSON.stringify(retained) === JSON.stringify(original),
    });
  } finally {
    database.close();
  }
};

const listExecutionTasksFor = async (
  runtime: CoordinatorRuntime,
  workItemId: Parameters<typeof listExecutionTasks>[1],
  approvalId?: Parameters<typeof listExecutionTasks>[2],
): Promise<readonly ExecutionTask[]> => listExecutionTasks(runtime, workItemId, approvalId);

const contextHashScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot);
  try {
    const { work, approval } = await signoffFixture(runtime, repositoryRoot);
    const tasks = await listExecutionTasksFor(runtime, work.id);
    const task = tasks[0];
    if (task === undefined) throw new TypeError("fixture has no execution task");
    const context = await approvalContext(runtime, approval, task as never, "BUILDER");
    const make = (hash: string) =>
      insertRun(runtime, {
        id: newRunId(),
        workItemId: work.id,
        executionTaskId: task.id,
        stage: "EXECUTION",
        mode: "UNATTENDED",
        role: "BUILDER",
        triggerEventId: null,
        status: "RUNNING",
        attempt: 1,
        baselineCommit: approval.baselineCommit,
        contextHash: hash,
        providerSessionId: null,
        terminalClassification: null,
        startedAt: nowIsoDateTime(),
        endedAt: null,
      });
    const wrong = make(`sha256:${"9".repeat(64)}`);
    const matched = make(context.contextHash);
    let error: string | null = null;
    try {
      await approvalContextForRun(runtime, approval, task as never, wrong);
    } catch (caught) {
      error = message(caught);
    }
    const replayed = await approvalContextForRun(runtime, approval, task as never, matched);
    json({ error, expected: context.contextHash, replayed: replayed.contextHash });
  } finally {
    database.close();
  }
};

const concernPatternScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot);
  try {
    const { work, approval } = await signoffFixture(runtime, repositoryRoot);
    const tasks = await listExecutionTasksFor(runtime, work.id);
    const task = tasks[0];
    if (task === undefined) throw new TypeError("fixture has no execution task");
    const context = await approvalContext(runtime, approval, task as never, "BUILDER");
    const closure = await verifyApprovalClosureBytes(runtime, approval);
    const { manifest } = await signedManifestForClosure(runtime, approval, closure);
    const tree = await enumerateCommittedTree(repositoryRoot, approval.baselineCommit);
    const incomplete = {
      ...closure,
      material: closure.material.filter((value) => value.repositoryPath !== "docs/concern/b.md"),
    };
    let error: string | null = null;
    try {
      selectSignedExecutionPromptMaterial({
        workItemId: work.id as never,
        closure: incomplete,
        manifest,
        task: task as never,
        matcher: repositoryPatternMatches,
        v4: {
          authority: context.authority,
          declarations: [],
          baselineTree: tree,
          tasks: [task],
        },
      });
    } catch (caught) {
      error = message(caught);
    }
    json({
      selected: (context.promptArtifacts ?? [])
        .filter((value) => value.repositoryPath.startsWith("docs/concern/"))
        .map((value) => value.repositoryPath)
        .sort(),
      error,
    });
  } finally {
    database.close();
  }
};

const signedContextScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const plan = requireArg(args, 2);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot);
  try {
    const { work, approval } = await signoffFixture(runtime, repositoryRoot, "change-v1", plan);
    const tasks = await listExecutionTasksFor(runtime, work.id);
    const results = [];
    for (const task of tasks) {
      const context = await approvalContext(runtime, approval, task as never, "BUILDER");
      const running = await approvalContext(runtime, approval, { ...task, state: "RUNNING" } as never, "BUILDER");
      const currentWork = getWorkItem(runtime, work.id);
      const prompt = await executionPrompt(currentWork, "BUILDER", task as never, context, undefined, undefined, runtime.stateRoot);
      results.push({
        own: prompt.includes("SIGNED_OWN_BODY"),
        sibling: prompt.includes("SIGNED_SIBLING_BODY"),
        common: prompt.includes("SIGNED_COMMON_BODY"),
        closure: context.artifacts.filter((value) =>
          ["docs/own.md", "docs/sibling.md", "docs/common.md"].includes(value.repositoryPath),
        ).length,
        stable: context.contextHash === running.contextHash,
        v4: signedContextUsesV4(context.artifacts),
      });
    }
    json(results);
  } finally {
    database.close();
  }
};

const orderRangesScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const { database, runtime } = openRuntime(repositoryRoot, stateRoot);
  try {
    const { work, approval } = await signoffFixture(runtime, repositoryRoot);
    const tasks = await listExecutionTasksFor(runtime, work.id);
    const task = tasks[0];
    if (task === undefined) throw new TypeError("fixture has no execution task");
    const context = await approvalContext(runtime, approval, task as never, "BUILDER");
    const retained = approvalClosure(runtime, approval).material.filter(
      (artifact) => artifact.orderSource !== undefined,
    );
    const selected = (context.promptArtifacts ?? []).filter((artifact) => artifact.orderSource !== undefined);
    const reprojected = selected.every((artifact) => {
      const source = artifact.orderSource;
      if (source === undefined) return false;
      const retainedBytes = readRetainedOrderAuthority(runtime.stateRoot, artifact);
      const projection = selectOrderAuthorityRanges(source.ref, retainedBytes, source.ownerVersion);
      const ranges = applicableOrderSource(
        {
          repositoryPath: artifact.repositoryPath,
          authorityLayer: z.enum(["P1", "P3", "P4", "P6"]).parse(artifact.authorityLayer),
          sha256: artifact.sha256,
          orderSource: { ...source, ranges: projection.ranges },
          conditional: projection.conditional,
        },
        context.authority.inheritedDefaultRuleIds,
      ).ranges;
      return JSON.stringify(ranges) === JSON.stringify(source.ranges) &&
        source.ranges.every(([start, end]) => start < end && end <= retainedBytes.length) &&
        projection.ranges.length > 0;
    });
    json({
      retained: retained.length,
      selected: selected.length,
      reprojected,
      layers: context.authority.layers.map((layer) => layer.layer),
    });
  } finally {
    database.close();
  }
};

const v3RangeScenario = async (): Promise<void> => {
  const prefix = "GW-DOC-LIFECYCLE-CONTEXT";
  const oldBytes = readFileSync("docs/requirements/lifecycle-context.v3.md");
  const currentBytes = readFileSync("docs/requirements/lifecycle-context.md");
  const legacy = selectOrderAuthorityRanges(`${prefix}-V3`, oldBytes);
  const stable = selectOrderAuthorityRanges(prefix, oldBytes, `${prefix}-V3`);
  const v4 = selectOrderAuthorityRanges(prefix, currentBytes, `${prefix}-V4`);
  let refused = false;
  try {
    selectOrderAuthorityRanges(`${prefix}-V4`, oldBytes, `${prefix}-V3`);
  } catch {
    refused = true;
  }
  json({
    retained: JSON.stringify(legacy) === JSON.stringify(stable),
    current: JSON.stringify(v4) !== JSON.stringify(legacy),
    refused,
  });
};


/* ------------------------------------------------------------------------- *
 * Durable proposal intent, competing targets, late material and recovery.
 * ------------------------------------------------------------------------- */
type IntentBoundary =
  | "before-stage"
  | "before-publish"
  | "after-publish"
  | "conflict"
  | "shared-transaction"
  | "provider-unready";

const intentRecoveryScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const boundary = requireArg(args, 2) as IntentBoundary;
  claimStateRootCustody(stateRoot);
  let database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  let runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  const reopen = async (): Promise<void> => {
    await closeOrderDatabase(stateRoot, database);
    claimStateRootCustody(stateRoot);
    database = openOrderDatabase(stateRoot);
    runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  };
  try {
    writeFileSync(join(repositoryRoot, "docs", "product.md"), "# product\n");
    writeFileSync(
      join(repositoryRoot, "pontivus-order.toml"),
      fixtureManifest.replace(
        "p2 = []",
        'p2 = ["docs/product.md"]',
      ),
    );
    if (spawnSync("git", ["add", "."], { cwd: repositoryRoot }).status !== 0)
      throw new TypeError("fixture add failed");
    if (spawnSync("git", ["commit", "--amend", "--no-edit"], { cwd: repositoryRoot }).status !== 0)
      throw new TypeError("fixture commit failed");
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "exact intent recovery",
      concernIds: ["shell"],
    });
    updateWorkItemLifecycle(database, created.id, { stage: "R2", status: "ACTIVE", outcome: null });
    const work = getWorkItem(runtime, created.id);
    const run = insertRun(runtime, {
      id: newRunId(),
      workItemId: work.id,
      executionTaskId: null,
      stage: "R2",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: sha256Text("intent recovery"),
      providerSessionId: null,
      terminalClassification: null,
      startedAt: nowIsoDateTime(),
      endedAt: null,
    });
    appendRunEvent(runtime, run.id, {
      tag: "STAGE_STARTED",
      stage: "R2",
      mode: "INTERACTIVE",
      contextHash: run.contextHash,
    });
    appendRunEvent(runtime, run.id, {
      tag: "AGENT_MESSAGE_FINAL",
      text: "Exact product proposal",
      evidence: [],
    });
    const targetPath = "docs/product.md";
    const target = join(repositoryRoot, targetPath);
    const before = "# product\n";
    const after = "# product adopted\n";
    const base = sha256Text(before);
    const patch = `--- a/${targetPath}\n+++ b/${targetPath}\n@@ -1 +1 @@\n-# product\n+# product adopted\n`;
    const proposal = appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath,
      baseSha256: base,
      role: "GOVERNANCE",
      authorityLayer: "P2",
      unifiedDiff: patch,
      rationale: "Adopt exact product decision",
      supersedesProposalEventId: null,
    });
    if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
      throw new TypeError("proposal encoding changed");
    const verified = await verifyProposalPatchAdoption(repositoryRoot, targetPath, base, patch);
    const intentId = newRunEventId();
    requireProposalIntentStagingAbsent(repositoryRoot, targetPath, intentId);
    appendRunEvent(
      runtime,
      run.id,
      {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId: proposal.id,
        baseGitMode: verified.baseGitMode,
        postimageSha256: verified.postimageSha256,
      },
      intentId,
    );
    const temporary = join(repositoryRoot, "docs", `.order-write-${intentId}.tmp`);
    if (boundary === "after-publish") {
      await adoptProposalPatch(repositoryRoot, targetPath, base, patch, {
        id: intentId,
        event: {
          tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
          proposalEventId: proposal.id,
          baseGitMode: verified.baseGitMode,
          postimageSha256: verified.postimageSha256,
        },
      }, verified);
    } else if (boundary === "before-publish") {
      const fd = openSync(
        temporary,
        constants.O_WRONLY |
          constants.O_CREAT |
          constants.O_EXCL |
          constants.O_NOFOLLOW,
        0o600,
      );
      try {
        writeFileSync(fd, verified.postimage);
        fsyncSync(fd);
        // Production stages with the target's current mode; a mismatched
        // staging inode is correctly refused as unproved custody on recovery.
        fchmodSync(fd, statSync(target).mode & 0o777);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
    } else if (boundary === "conflict" || boundary === "provider-unready") {
      writeFileSync(target, "unrelated external bytes\n");
    }
    const initialStaging = existsSync(temporary);
    const initialBytes = readFileSync(target, "utf8");
    const initialInode = statSync(target).ino;
    const originalEvents = JSON.stringify(listRunEvents(runtime, run.id));
    const originalArtifacts = JSON.stringify(loadArtifactsForWorkItem(database, work.id));
    const originalWork = JSON.stringify(getWorkItem(runtime, work.id));

    await reopen();
    if (boundary === "shared-transaction") {
      database.exec(
        "CREATE TEMP TRIGGER refuse_intent_artifact BEFORE INSERT ON artifactRefs BEGIN SELECT RAISE(ABORT, 'fixture shared settlement failure'); END;",
      );
    }
    let refused = false;
    try {
      await recoverInterruptedRuns(runtime);
    } catch (error) {
      if (boundary !== "shared-transaction") throw error;
      refused = true;
    }
    const failureObservation = {
      refused,
      latched: runtime.infrastructureFault !== null,
      schedulerStopped: runtime.schedulerStopped,
      eventsUnchanged: JSON.stringify(listRunEvents(runtime, run.id)) === originalEvents,
      artifactsUnchanged:
        JSON.stringify(loadArtifactsForWorkItem(database, work.id)) === originalArtifacts,
      workUnchanged: JSON.stringify(getWorkItem(runtime, work.id)) === originalWork,
      runStatus: getRun(runtime, run.id).status,
      bytes: readFileSync(target, "utf8"),
      staging: existsSync(temporary),
    };
    const settledInode = statSync(target).ino;
    if (boundary === "conflict" || boundary === "provider-unready") writeFileSync(target, before);
    let tick: { result: string; executionTaskId: string | null; runId: string | null } | null = null;
    if (boundary === "provider-unready") {
      tick = await runReadyCoordinatorTick(createCoordinatorRuntimeOwner(runtime));
    } else {
      await reopen();
      await recoverInterruptedRuns(runtime);
    }
    const events = listRunEvents(runtime, run.id);
    const dispositions = events.filter(
      (value) =>
        value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        value.event.proposalEventId === proposal.id,
    );
    const artifact =
      dispositions.length === 1 &&
      dispositions[0]?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
      dispositions[0].event.adoptedArtifactRefId !== null
        ? loadArtifact(database, dispositions[0].event.adoptedArtifactRefId)
        : null;
    const finalRun = getRun(runtime, run.id);
    const finalBytes = readFileSync(target, "utf8");
    const finalInode = statSync(target).ino;
    const finalEvents = JSON.stringify(events);
    const finalArtifacts = JSON.stringify(loadArtifactsForWorkItem(database, work.id));
    await reopen();
    await recoverInterruptedRuns(runtime);
    json({
      initialBytes,
      initialInode,
      initialStaging,
      settledInode,
      finalInode,
      failureObservation,
      tick,
      runCount: listRuns(runtime, work.id).length,
      intentCount: events.filter(
        (value) => value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
      ).length,
      dispositionCount: dispositions.length,
      adopted: dispositions[0]?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
        ? dispositions[0].event.disposition
        : undefined,
      artifactMatches:
        artifact?.sha256 === verified.postimageSha256 &&
        artifact?.repositoryPath === targetPath &&
        artifact?.workItemId === work.id,
      finalBytes,
      finalStatus: finalRun.status,
      finalClassification: finalRun.terminalClassification,
      staging: existsSync(temporary),
      repeatedUnchanged:
        JSON.stringify(listRunEvents(runtime, run.id)) === finalEvents &&
        JSON.stringify(loadArtifactsForWorkItem(database, work.id)) === finalArtifacts &&
        statSync(target).ino === finalInode &&
        readFileSync(target, "utf8") === after &&
        JSON.stringify(getRun(runtime, run.id)) === JSON.stringify(finalRun),
    });
  } finally {
    await closeOrderDatabase(stateRoot, database);
  }
};

const competingProposalsScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const boundary = requireArg(args, 2);
  writeFileSync(join(repositoryRoot, "docs", "product.md"), "# product\n");
  writeFileSync(join(repositoryRoot, "docs", "independent.md"), "# independent\n");
  writeFileSync(
    join(repositoryRoot, "pontivus-order.toml"),
    declareAuthorityRefs(
      fixtureManifest.replace(
        "p2 = []",
        'p2 = ["docs/product.md", "docs/independent.md"]',
      ),
      { PRODUCT: "docs/product.md", INDEPENDENT: "docs/independent.md" },
    ),
  );
  // One shared prior-stage output declares both governing P2 paths; every
  // competing work item binds the same exact upstream conformance identity.
  writeFileSync(join(repositoryRoot, stagePathsV1.R1), "PRODUCT INDEPENDENT declared\n");
  if (spawnSync("git", ["add", "."], { cwd: repositoryRoot }).status !== 0)
    throw new TypeError("fixture add failed");
  if (spawnSync("git", ["commit", "--amend", "--no-edit"], { cwd: repositoryRoot }).status !== 0)
    throw new TypeError("fixture commit failed");
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  const seed = async (name: string, targetPath: string, before: string, after: string) => {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: name,
      concernIds: ["shell"],
    });
    await seedCurrentUpstreamAuthority(runtime, created.id, "R1");
    updateWorkItemLifecycle(database, created.id, { stage: "R2", status: "ACTIVE", outcome: null });
    const run = insertRun(runtime, {
      id: newRunId(),
      workItemId: created.id,
      executionTaskId: null,
      stage: "R2",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: sha256Text(name),
      providerSessionId: null,
      terminalClassification: null,
      startedAt: nowIsoDateTime(),
      endedAt: null,
    });
    appendRunEvent(runtime, run.id, {
      tag: "STAGE_STARTED",
      stage: "R2",
      mode: "INTERACTIVE",
      contextHash: run.contextHash,
    });
    appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL", text: name, evidence: [] });
    const base = sha256Text(`${before}\n`);
    const patch = `--- a/${targetPath}\n+++ b/${targetPath}\n@@ -1 +1 @@\n-${before}\n+${after}\n`;
    const proposal = appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath,
      baseSha256: base,
      role: "GOVERNANCE",
      authorityLayer: "P2",
      unifiedDiff: patch,
      rationale: name,
      supersedesProposalEventId: null,
    });
    return { run, proposal, base, patch, targetPath };
  };
  try {
    const first = await seed("first owner", "docs/product.md", "# product", "# first owner");
    const second = await seed("competing owner", "docs/product.md", "# product", "# competing owner");
    const other = await seed("independent owner", "docs/independent.md", "# independent", "# independent owner");
    const secondEvents = JSON.stringify(listRunEvents(runtime, second.run.id));
    const secondArtifacts = JSON.stringify(loadArtifactsForWorkItem(database, second.run.workItemId));
    let pending: Promise<unknown> | null = null;
    if (boundary === "durable") {
      const proof = await verifyProposalPatchAdoption(
        repositoryRoot,
        first.targetPath,
        first.base,
        first.patch,
      );
      const intentId = newRunEventId();
      requireProposalIntentStagingAbsent(repositoryRoot, first.targetPath, intentId);
      appendRunEvent(
        runtime,
        first.run.id,
        {
          tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
          proposalEventId: first.proposal.id,
          baseGitMode: proof.baseGitMode,
          postimageSha256: proof.postimageSha256,
        },
        intentId,
      );
    } else {
      pending = adoptArtifactProposal(runtime, first.proposal.id);
    }
    let refusal: string | null = null;
    try {
      await adoptArtifactProposal(runtime, second.proposal.id);
    } catch (error) {
      refusal = message(error);
    }
    const otherPending = adoptArtifactProposal(runtime, other.proposal.id);
    const [firstResult, otherResult] = await Promise.allSettled([
      pending ?? adoptArtifactProposal(runtime, first.proposal.id),
      otherPending,
    ]);
    const exact = (item: { run: { id: string }; proposal: { id: string } }, tag: string): number =>
      listRunEvents(runtime, item.run.id).filter(
        (event) => event.event.tag === tag && "proposalEventId" in event.event &&
          event.event.proposalEventId === item.proposal.id,
      ).length;
    json({
      refusal,
      firstResult: firstResult.status,
      otherResult: otherResult.status,
      firstIntents: exact(first, "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"),
      firstDispositions: exact(first, "ARTIFACT_PROPOSAL_DISPOSITIONED"),
      otherIntents: exact(other, "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"),
      otherDispositions: exact(other, "ARTIFACT_PROPOSAL_DISPOSITIONED"),
      competitorUnchanged:
        JSON.stringify(listRunEvents(runtime, second.run.id)) === secondEvents &&
        JSON.stringify(loadArtifactsForWorkItem(database, second.run.workItemId)) === secondArtifacts,
      product: readFileSync(join(repositoryRoot, "docs", "product.md"), "utf8"),
      independent: readFileSync(join(repositoryRoot, "docs", "independent.md"), "utf8"),
      claimsReleased: runtime.repositoryPathMutations.size === 0 && runtime.operatorMutations.size === 0,
    });
  } finally {
    database.close();
  }
};

const intentPartialStageScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const target = "docs/intent.md";
  const absolute = join(repositoryRoot, target);
  const before = "# base\n";
  const after = "# admitted postimage\n";
  writeFileSync(absolute, before, { mode: 0o644 });
  const base = sha256Text(before);
  const patch = `--- a/${target}\n+++ b/${target}\n@@ -1 +1 @@\n-# base\n+# admitted postimage\n`;
  const verified = await verifyProposalPatchAdoption(repositoryRoot, target, base, patch);
  const intent = {
    id: newRunEventId(),
    event: {
      tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" as const,
      proposalEventId: newRunEventId(),
      baseGitMode: verified.baseGitMode,
      postimageSha256: verified.postimageSha256,
    },
  };
  const temporary = join(dirname(absolute), `.order-write-${intent.id}.tmp`);
  requireProposalIntentStagingAbsent(repositoryRoot, target, intent.id);
  const refused = async (candidate: typeof intent, proof?: typeof verified): Promise<boolean> => {
    try {
      await adoptProposalPatch(repositoryRoot, target, base, patch, candidate, proof);
      return false;
    } catch {
      return true;
    }
  };
  const wrongHash = await refused({
    ...intent,
    event: { ...intent.event, postimageSha256: sha256Text("other") },
  }, verified);
  writeFileSync(temporary, after, { mode: 0o644 });
  chmodSync(temporary, 0o644);
  const stagedInode = statSync(temporary).ino;
  chmodSync(absolute, 0o755);
  const wrongMode = await refused(intent, verified);
  const modeRefusalUnchanged =
    readFileSync(absolute, "utf8") === before &&
    (statSync(absolute).mode & 0o777) === 0o755 &&
    readFileSync(temporary, "utf8") === after &&
    statSync(temporary).ino === stagedInode;
  chmodSync(absolute, 0o644);
  unlinkSync(temporary);
  writeFileSync(temporary, "unrelated", { mode: 0o600 });
  const foreignStage = await refused(intent, verified);
  const unchanged =
    readFileSync(absolute, "utf8") === before && readFileSync(temporary, "utf8") === "unrelated";
  unlinkSync(temporary);
  writeFileSync(temporary, after.slice(0, 5), { mode: 0o600 });
  const settled = await adoptProposalPatch(repositoryRoot, target, base, patch, intent);
  const repeated = await adoptProposalPatch(repositoryRoot, target, base, patch, intent);
  const legacyRaw = RunEventSchema.parse({
    id: newRunEventId(),
    runId: newRunId(),
    sequence: 1,
    occurredAt: nowIsoDateTime(),
    event: {
      tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
      proposalEventId: intent.event.proposalEventId,
      baseGitMode: verified.baseGitMode,
      postimageSha256: sha256Text("legacy intent without current proof"),
    },
  });
  const legacyEvent = legacyRaw.event;
  if (legacyEvent.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED")
    throw new TypeError("legacy intent encoding changed");
  const AdoptionRequestSchema = z.object({
    proposalEventId: z.string(),
    baseGitMode: z.enum(["100644", "100755"]).nullable(),
    postimageSha256: z.string(),
  });
  let legacy = false;
  try {
    const payload = AdoptionRequestSchema.parse(legacyEvent);
    legacy = await refused({
      id: legacyRaw.id,
      event: { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", ...payload },
    });
  } catch {
    legacy = true;
  }
  const partialBytes = readFileSync(absolute, "utf8");
  const partialStaging = existsSync(temporary);
  writeFileSync(absolute, before);
  chmodSync(absolute, 0o640);
  const completeProof = await verifyProposalPatchAdoption(repositoryRoot, target, base, patch);
  const completeIntent = {
    id: newRunEventId(),
    event: { ...intent.event, baseGitMode: completeProof.baseGitMode, postimageSha256: completeProof.postimageSha256 },
  };
  const completeTemporary = join(dirname(absolute), `.order-write-${completeIntent.id}.tmp`);
  writeFileSync(completeTemporary, after, { mode: 0o640 });
  chmodSync(completeTemporary, 0o640);
  const completeInode = statSync(completeTemporary).ino;
  const completeSettled = await adoptProposalPatch(repositoryRoot, target, base, patch, completeIntent);
  const completeReplayed = await adoptProposalPatch(repositoryRoot, target, base, patch, completeIntent);
  const completeRetained =
    statSync(absolute).ino === completeInode &&
    (statSync(absolute).mode & 0o777) === 0o640 &&
    readFileSync(absolute, "utf8") === after &&
    !existsSync(completeTemporary);
  json({
    wrongHash,
    wrongMode,
    modeRefusalUnchanged,
    foreignStage,
    unchanged,
    settled,
    repeated,
    expected: verified.postimageSha256,
    bytes: partialBytes,
    staging: partialStaging,
    legacy,
    completeSettled,
    completeReplayed,
    completeRetained,
  });
};

const planProposalRejectScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  writeFileSync(join(repositoryRoot, "docs", "plan.md"), "# plan\n");
  if (spawnSync("git", ["add", "."], { cwd: repositoryRoot }).status !== 0)
    throw new TypeError("fixture add failed");
  if (spawnSync("git", ["commit", "--amend", "--no-edit"], { cwd: repositoryRoot }).status !== 0)
    throw new TypeError("fixture commit failed");
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "plan proposal",
      concernIds: ["shell"],
    });
    updateWorkItemLifecycle(database, created.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
    const workItem = getWorkItem(runtime, created.id);
    const run = insertRun(runtime, {
      id: newRunId(),
      workItemId: workItem.id,
      executionTaskId: null,
      stage: "PLAN",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: sha256Text("plan-proposal"),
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
    appendRunEvent(runtime, run.id, {
      tag: "AGENT_MESSAGE_FINAL",
      text: "Plan proposal retained",
      evidence: [],
    });
    const target = "docs/plan.md";
    const base = sha256Text("# plan\n");
    const malformed = appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: target,
      baseSha256: base,
      role: "PLAN",
      authorityLayer: "P7",
      unifiedDiff: `--- a/${target}\n+++ b/${target}\n@@ -1 +1 @@\n-# plan\n+# plan revised\n\n`,
      rationale: "retained malformed proposal",
      supersedesProposalEventId: null,
    });
    const before = {
      events: listRunEvents(runtime, run.id).length,
      bytes: readFileSync(join(repositoryRoot, target), "utf8"),
      artifacts: JSON.stringify(loadArtifactsForWorkItem(database, workItem.id)),
    };
    let eligibility: string | null = null;
    try {
      await observeProposalAdoptionEligibility(runtime, malformed.id, run.id, malformed.sequence);
    } catch (error) {
      eligibility = message(error);
    }
    let refusal: string | null = null;
    try {
      rejectArtifactProposal(runtime, malformed.id);
    } catch (error) {
      refusal = message(error);
    }
    const events = listRunEvents(runtime, run.id);
    const dispositions = events.filter(
      (value) =>
        value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        "proposalEventId" in value.event &&
        value.event.proposalEventId === malformed.id,
    );
    json({
      eligibility,
      refusal,
      intentions: events.filter((value) => value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED").length,
      dispositions: dispositions.map((value) =>
        value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ? value.event.disposition : null,
      ),
      adoptedIds: dispositions.map((value) =>
        value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ? value.event.adoptedArtifactRefId : null,
      ),
      pending: hasUnresolvedArtifactProposal(runtime, run.id),
      bytes: readFileSync(join(repositoryRoot, target), "utf8"),
      noEffect:
        before.bytes === readFileSync(join(repositoryRoot, target), "utf8") &&
        before.artifacts === JSON.stringify(loadArtifactsForWorkItem(database, workItem.id)),
      noExtraEvents: listRunEvents(runtime, run.id).length === before.events + 1,
    });
  } finally {
    database.close();
  }
};

const planProposalEligibilityScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  writeFileSync(join(repositoryRoot, "docs", "plan.md"), "# plan\n");
  if (spawnSync("git", ["add", "."], { cwd: repositoryRoot }).status !== 0)
    throw new TypeError("fixture add failed");
  if (spawnSync("git", ["commit", "--amend", "--no-edit"], { cwd: repositoryRoot }).status !== 0)
    throw new TypeError("fixture commit failed");
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  const baseline = await resolveHeadCommit(repositoryRoot);
  const make = async (title: string) => {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title,
      concernIds: ["shell"],
    });
    updateWorkItemLifecycle(database, created.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
    const workItem = getWorkItem(runtime, created.id);
    const run = insertRun(runtime, {
      id: newRunId(),
      workItemId: workItem.id,
      executionTaskId: null,
      stage: "PLAN",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: baseline,
      contextHash: sha256Text("plan-eligibility"),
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
    appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL", text: "plan proposal retained", evidence: [] });
    const proposal = appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: "docs/plan.md",
      baseSha256: sha256Text("# plan\n"),
      role: "PLAN",
      authorityLayer: null,
      unifiedDiff: `--- a/docs/plan.md\n+++ b/docs/plan.md\n@@ -1 +1 @@\n-# plan\n+# ${title}\n`,
      rationale: "plan proposal",
      supersedesProposalEventId: null,
    });
    return { workItem, run, proposal };
  };
  try {
    const own = await make("own plan");
    const foreign = await make("foreign plan");
    if (foreign.proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
      throw new TypeError("proposal encoding changed");
    const verified = await verifyProposalPatchAdoption(
      repositoryRoot,
      "docs/plan.md",
      sha256Text("# plan\n"),
      foreign.proposal.event.unifiedDiff,
    );
    appendRunEvent(runtime, foreign.run.id, {
      tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
      proposalEventId: foreign.proposal.id,
      baseGitMode: verified.baseGitMode,
      postimageSha256: verified.postimageSha256,
    });
    const before = readFileSync(join(repositoryRoot, "docs", "plan.md"), "utf8");
    let eligibility: string | null = null;
    try {
      await observeProposalAdoptionEligibility(runtime, own.proposal.id, own.run.id, own.proposal.sequence);
    } catch (error) {
      eligibility = message(error);
    }
    let rejection: string | null = null;
    try {
      rejectArtifactProposal(runtime, own.proposal.id);
    } catch (error) {
      rejection = message(error);
    }
    const ownEvents = listRunEvents(runtime, own.run.id);
    const foreignEvents = listRunEvents(runtime, foreign.run.id);
    json({
      eligibility,
      rejection,
      ownDispositions: ownEvents
        .filter((value) => value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED")
        .map((value) => (value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ? value.event.disposition : null)),
      ownIntentions: ownEvents.filter((value) => value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED").length,
      foreignIntentPreserved: foreignEvents.some(
        (value) =>
          value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
          "proposalEventId" in value.event &&
          value.event.proposalEventId === foreign.proposal.id,
      ),
      foreignBytes: readFileSync(join(repositoryRoot, "docs", "plan.md"), "utf8"),
      bytesUnchanged: before === readFileSync(join(repositoryRoot, "docs", "plan.md"), "utf8"),
    });
  } finally {
    database.close();
  }
};

const planProposalRecoveryScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  writeFileSync(join(repositoryRoot, "docs", "plan.md"), "# plan\n");
  if (spawnSync("git", ["add", "."], { cwd: repositoryRoot }).status !== 0)
    throw new TypeError("fixture add failed");
  if (spawnSync("git", ["commit", "--amend", "--no-edit"], { cwd: repositoryRoot }).status !== 0)
    throw new TypeError("fixture commit failed");
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "plan recovery",
      concernIds: ["shell"],
    });
    updateWorkItemLifecycle(database, created.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
    const workItem = getWorkItem(runtime, created.id);
    const target = workItemDocumentPath("docs/order/work-items", workItem.id, "PLAN");
    mkdirSync(dirname(join(repositoryRoot, target)), { recursive: true });
    writeFileSync(join(repositoryRoot, target), "# plan\n");
    const run = insertRun(runtime, {
      id: newRunId(),
      workItemId: workItem.id,
      executionTaskId: null,
      stage: "PLAN",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: sha256Text("plan-recovery"),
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
    appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL", text: "plan proposal ready", evidence: [] });
    const before = sha256Text("# plan\n");
    const proposal = appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: target,
      baseSha256: before,
      role: "PLAN",
      authorityLayer: null,
      unifiedDiff: `--- a/${target}\n+++ b/${target}\n@@ -1 +1 @@\n-# plan\n+# plan adopted\n`,
      rationale: "durable intent recovery",
      supersedesProposalEventId: null,
    });
    const verified = await verifyProposalPatchAdoption(
    repositoryRoot,
    target,
    before,
    proposalUnifiedDiff(proposal.event),
  );
    appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
      proposalEventId: proposal.id,
      baseGitMode: verified.baseGitMode,
      postimageSha256: verified.postimageSha256,
    });
    const beforeCommands = JSON.stringify(listRunEvents(runtime, run.id));
    const refusal = async (command: () => Promise<unknown>): Promise<string> => {
      try {
        await command();
        return "";
      } catch (error) {
        return message(error);
      }
    };
    const rejected = await refusal(async () => {
      rejectArtifactProposal(runtime, proposal.id);
    });
    const input = await refusal(async () => {
      await submitRunInput(runtime, run.id, "competing input", null);
    });
    const cancel = await refusal(async () => {
      await cancelRun(runtime, run.id);
    });
    const competingRefused =
      /adoption is already in progress/.test(rejected) &&
      /publication intent owns the draft/.test(input) &&
      cancel === "STAGE Run cancellation is not admitted by current lifecycle custody" &&
      JSON.stringify(listRunEvents(runtime, run.id)) === beforeCommands;
    writeFileSync(join(repositoryRoot, target), "late unrelated drift\n");
    const drifted = readFileSync(join(repositoryRoot, target), "utf8");
    let recovered: unknown = null;
    try {
      await reconcilePendingArtifactProposals(runtime);
    } catch (error) {
      recovered = message(error);
    }
    const events = listRunEvents(runtime, run.id);
    const dispositions = events.filter(
      (value) =>
        value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        "proposalEventId" in value.event &&
        value.event.proposalEventId === proposal.id,
    );
    json({
      recovered,
      competingRefused,
      intents: events.filter(
        (value) =>
          value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
          "proposalEventId" in value.event &&
          value.event.proposalEventId === proposal.id,
      ).length,
      dispositions: dispositions.map((value) =>
        value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ? value.event.disposition : null,
      ),
      adoptedIds: dispositions.map((value) =>
        value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ? value.event.adoptedArtifactRefId : null,
      ),
      artifacts: loadArtifactsForWorkItem(database, workItem.id).map((value) => value.repositoryPath),
      bytes: readFileSync(join(repositoryRoot, target), "utf8"),
      drifted,
      stage: getWorkItem(runtime, workItem.id).stage,
    });
  } finally {
    database.close();
  }
};


/* ------------------------------------------------------------------------- *
 * Authority resolution, manifest precedence and committed baseline facts.
 * ------------------------------------------------------------------------- */
const baselineTreeScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const head = await resolveHeadCommit(repositoryRoot);
  writeFileSync(join(repositoryRoot, "src", "target.ts"), "working-tree drift\n");
  writeFileSync(join(repositoryRoot, "docs", "live-only.md"), "uncommitted\n");
  const entries = await enumerateCommittedTree(repositoryRoot, head);
  const committedTarget = text(await readCommittedFile(repositoryRoot, head, "src/target.ts"));
  let missing: string | null = null;
  try {
    await enumerateCommittedTree(repositoryRoot, "0".repeat(40));
  } catch (error) {
    missing = message(error);
  }
  json({
    head,
    paths: entries.map((entry) => entry.repositoryPath),
    modes: entries.map((entry) => entry.mode),
    objectIds: entries.map((entry) => entry.objectId),
    frozen: Object.isFrozen(entries) && entries.every((entry) => Object.isFrozen(entry)),
    committedTarget,
    regular: entries.every(
      (entry) => entry.type === "blob" && ["100644", "100755"].includes(entry.mode),
    ),
    missing,
  });
};

const manifestPrecedenceScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "resolved authority",
      concernIds: ["shell"],
    });
    const current = getWorkItem(runtime, created.id);
    const [, reachable] = await resolveCurrentStageAuthority(current, "R1");
    const resolved = await resolveStageContextState(runtime, current, "R1");
    const prompt = await stagePrompt(
      current,
      "R1",
      resolved.context,
      [],
      [],
      undefined,
      undefined,
      [],
      [],
      stateRoot,
    );
    const p2Paths = resolved.context.artifacts
      .filter((artifact) => artifact.authorityLayer === "P2")
      .map((artifact) => artifact.repositoryPath);
    const p1 = reachable.layers.find((entry) => entry.layer === "p1");
    const p2 = reachable.layers.find((entry) => entry.layer === "p2");
    const materialP2 = resolved.context.authority.layers.find((entry) => entry.layer === "p2");
    const manifestPath = join(repositoryRoot, "pontivus-order.toml");
    const invalidManifest = readFileSync(manifestPath, "utf8").replace(
      'p2 = ["docs/product-b.md", "docs/product-a.md"]',
      'p2 = ["docs/product-b.md", "docs/missing.md"]',
    );
    writeFileSync(manifestPath, invalidManifest);
    let blockedBeforeRun = false;
    try {
      await (await import("../src/daemon/coordinator.ts")).startStageRun(runtime, created.id, "INTERACTIVE");
    } catch {
      blockedBeforeRun = listRuns(runtime, created.id).length === 0;
    }
    json({
      p1,
      p2,
      p2Paths,
      materialP2,
      inherited: resolved.context.authority.inheritedDefaultRuleIds,
      fitness: resolved.context.authority.fitnessGateIds,
      promptHasProjection: prompt.includes("Resolved project authority projection:"),
      blockedBeforeRun,
    });
  } finally {
    database.close();
  }
};

const authorityPinScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const schema = requireArg(args, 2) as "change-v1" | "change-v2";
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: schema,
      title: "authority pin",
      concernIds: [],
    });
    const current = getWorkItem(runtime, created.id);
    const [, reachable] = await resolveCurrentStageAuthority(current, "R1");
    const resolved = await resolveStageContextState(runtime, current, "R1");
    const p3 = resolved.context.artifacts.filter((artifact) => artifact.authorityLayer === "P3");
    json({
      staleStage: resolved.staleStage,
      p3Paths: p3.map((artifact) => artifact.repositoryPath),
      p3Bindings: p3.map((artifact) => ({
        repositoryPath: artifact.repositoryPath,
        ref: artifact.orderSource?.ref ?? null,
        ownerVersion: artifact.orderSource?.ownerVersion ?? null,
        gitCommit: artifact.orderSource === undefined ? null : artifact.gitCommit,
      })),
      reachableP3: reachable.layers.find((entry) => entry.layer === "p3") ?? null,
      projectBindings: reachable.authorityRefs.filter(
        ([ref]) =>
          ref === "GW-DOC-LIFECYCLE-CONTEXT-V1" ||
          ref === "GW-DOC-LIFECYCLE-CONTEXT-V2" ||
          ref === "GW-DOC-WORK-LIFECYCLE-V1",
      ),
    });
  } finally {
    database.close();
  }
};

const catalogTemplateScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  const bound = (context: Awaited<ReturnType<typeof resolveStageContextState>>["context"]) =>
    context.artifacts
      .filter((artifact) => artifact.authorityLayer === "P3")
      .map((artifact) => ({
        repositoryPath: artifact.repositoryPath,
        ref: artifact.orderSource?.ref ?? null,
      }));
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v2",
      title: "catalog satisfied template authority",
      concernIds: [],
    });
    const current = () => getWorkItem(runtime, created.id);
    const withProjectMapping = await resolveStageContextState(runtime, current(), "R1");
    const [, reachableWithProjectMapping] = await resolveCurrentStageAuthority(current(), "R1");
    const manifestPath = join(repositoryRoot, "pontivus-order.toml");
    const withoutMappingText = readFileSync(manifestPath, "utf8").replace(
      'GW-DOC-LIFECYCLE-CONTEXT-V2 = "AGENTS.md"\n',
      "",
    );
    if (withoutMappingText === readFileSync(manifestPath, "utf8"))
      throw new TypeError("fixture did not remove the project mapping");
    writeFileSync(manifestPath, withoutMappingText);
    const [, reachable] = await resolveCurrentStageAuthority(current(), "R1");
    const withoutProjectMapping = await resolveStageContextState(runtime, current(), "R1");
    let unavailableCatalogError: string | null = null;
    try {
      resolveSourceAwareAuthorityRefs(reachable, [], {}, ["GW-DOC-LIFECYCLE-CONTEXT-V2"], [], []);
    } catch (caught) {
      unavailableCatalogError = message(caught);
    }
    json({
      withProjectMapping: bound(withProjectMapping.context),
      withProjectMappingStale: withProjectMapping.staleStage,
      withoutProjectMapping: bound(withoutProjectMapping.context),
      withoutProjectMappingStale: withoutProjectMapping.staleStage,
      projectMappingReachable: reachableWithProjectMapping.authorityRefs.filter(
        ([ref]) => ref === "GW-DOC-LIFECYCLE-CONTEXT-V2",
      ),
      projectMappingRemoved: reachable.authorityRefs.filter(
        ([ref]) => ref === "GW-DOC-LIFECYCLE-CONTEXT-V2",
      ),
      unavailableCatalogError,
      runCount: listRuns(runtime, created.id).length,
    });
  } finally {
    database.close();
  }
};

const producingAuthorityScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
  process.env.PONTIVUS_ORDER_OPENCODE_MODEL = "opencode/glm-5.3-flash-free";
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v2",
      title: "producing authority",
      concernIds: [],
    });
    promoteIdeaToR1(database, created.id);
    const work = getWorkItem(runtime, created.id);
    const outputPath = workItemDocumentPath("docs/order/work-items", work.id, "R1");
    mkdirSync(dirname(join(repositoryRoot, outputPath)), { recursive: true });
    writeFileSync(
      join(repositoryRoot, outputPath),
      (stageTemplateForSchema("change-v2", "R1") ?? "").replace(" -->", ", EXTRA -->") +
        "\nHISTORICAL is mentioned only as evidence.\n",
    );
    // A current-v2 producing lifecycle output has no authority layer; a wrong
    // P1 layer is refused as not the exact current-stage producing identity.
    const artifact = await currentFileArtifact(runtime, work, outputPath, "R1", null);
    writeFileSync(join(dirname(binary), "binding-id"), artifact.id);
    const initial = await resolveStageContextState(runtime, work, "R1");
    const candidate = await resolveStageContextState(runtime, work, "R1", false, artifact);
    // Only a persisted adoption can offer a draft for productive completion.
    const lines = readFileSync(join(repositoryRoot, outputPath), "utf8").trimEnd().split("\n");
    const stamp = nowIsoDateTime();
    const predecessor = insertRun(runtime, {
      id: newRunId(),
      workItemId: work.id,
      executionTaskId: null,
      stage: "R1",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: initial.context.contextHash,
      providerSessionId: null,
      terminalClassification: null,
      startedAt: stamp,
      endedAt: null,
    });
    appendRunEvent(runtime, predecessor.id, {
      tag: "STAGE_STARTED",
      stage: "R1",
      mode: "INTERACTIVE",
      contextHash: predecessor.contextHash,
    });
    const proposal = appendRunEvent(runtime, predecessor.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: outputPath,
      baseSha256: null,
      role: "R1",
      authorityLayer: null,
      unifiedDiff: `--- /dev/null\n+++ b/${outputPath}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => "+" + line).join("\n")}\n`,
      rationale: "existing admitted output",
    });
    appendRunEvent(runtime, predecessor.id, {
      tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
      proposalEventId: proposal.id,
    });
    appendRunEvent(runtime, predecessor.id, {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      proposalEventId: proposal.id,
      disposition: "ADOPTED",
      adoptedArtifactRefId: artifact.id,
    });
    updateRun(runtime, predecessor.id, { status: "CANCELLED", endedAt: nowIsoDateTime() });
    const settle = async (expectedTerminalRunId: Run["id"]) => {
      const run = await startStageRun(runtime, work.id, { mode: "INTERACTIVE", expectedTerminalRunId });
      await Promise.all([...runtime.stageTurnTasks.values()]);
      await waitForExecutionDrains(runtime);
      return { run: getRun(runtime, run.id), events: listRunEvents(runtime, run.id) };
    };
    const first = await settle(predecessor.id);
    const second = await settle(first.run.id);
    const current = getWorkItem(runtime, work.id);
    const downstream = await resolveStageContextState(runtime, current, "R2", false);
    const paths = (context: Awaited<ReturnType<typeof resolveStageContextState>>["context"]) =>
      context.artifacts.map((item) => item.repositoryPath);
    json({
      diagFirstEvents: first.events.map((e) => e.event.tag),
      diagSecondEvents: second.events.map((e) => e.event.tag),
      diagFirstText: first.events.filter((e) => e.event.tag === "AGENT_MESSAGE_FINAL").map((e) => e.event.tag === "AGENT_MESSAGE_FINAL" ? e.event.text : null),
      diagProvider: [...first.events, ...second.events]
        .flatMap(({ event }) =>
          event.tag === "PROVIDER_FAILED" ? [event.detail] :
          event.tag === "CONFORMANCE_FAILED" ? [event.summary] : []),
      initial: paths(initial.context),
      producing: paths(candidate.context),
      firstStatus: first.run.status,
      secondStatus: second.run.status,
      firstFailed: first.events.some((event) => event.event.tag === "CONFORMANCE_FAILED"),
      secondConformed: second.events.some((event) => event.event.tag === "CONFORMANCE_PASSED"),
      stage: current.stage,
      downstream: paths(downstream.context),
      outputPath,
      downstreamStale: downstream.staleStage,
    });
  } finally {
    // R1 completion can enqueue R2 after the original turn resolves. Drain
    // its admission and provider before releasing this case's state root.
    try {
      while (runtime.operatorMutations.size > 0) await Bun.sleep(10);
      await stopCoordinatorScheduler(runtime);
    } finally {
      database.close();
    }
  }
};


/* ------------------------------------------------------------------------- *
 * Permanent authority proposals: nonregular postimages, changed owner, no
 * intent, repeated adoption, late drift and dangling symlink refusal.
 * ------------------------------------------------------------------------- */
const governanceProposalScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const ownerStage = requireArg(args, 2) as "R2" | "DESIGN";
  const layer = requireArg(args, 3) as "P2" | "P4";
  const interruption = requireArg(args, 4) as "ordinary" | "before-effect" | "after-effect";
  writeFileSync(join(repositoryRoot, "docs", "product.md"), "# product\n");
  writeFileSync(
    join(repositoryRoot, "pontivus-order.toml"),
    declareAuthorityRefs(
      fixtureManifest.replace(
        `${layer.toLowerCase()} = []`,
        `${layer.toLowerCase()} = ["docs/product.md"]`,
      ),
      { PRODUCT: "docs/product.md" },
    ),
  );
  if (spawnSync("git", ["add", "."], { cwd: repositoryRoot }).status !== 0)
    throw new TypeError("fixture add failed");
  if (spawnSync("git", ["commit", "--amend", "--no-edit"], { cwd: repositoryRoot }).status !== 0)
    throw new TypeError("fixture commit failed");
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "governance proposal",
      concernIds: ["shell"],
    });
    await seedCurrentUpstreamAuthority(runtime, created.id, ownerStage === "R2" ? "R1" : "R2", ["PRODUCT"]);
    updateWorkItemLifecycle(database, created.id, { stage: ownerStage, status: "ACTIVE", outcome: null });
    const workItem = getWorkItem(runtime, created.id);
    const run = insertRun(runtime, {
      id: newRunId(),
      workItemId: workItem.id,
      executionTaskId: null,
      stage: ownerStage,
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: sha256Text("governance-proposal"),
      providerSessionId: null,
      terminalClassification: null,
      startedAt: nowIsoDateTime(),
      endedAt: null,
    });
    appendRunEvent(runtime, run.id, {
      tag: "STAGE_STARTED",
      stage: ownerStage,
      mode: "INTERACTIVE",
      contextHash: run.contextHash,
    });
    appendRunEvent(runtime, run.id, {
      tag: "AGENT_MESSAGE_FINAL",
      text: "Permanent authority proposal ready",
      evidence: [],
    });
    const productPath = "docs/product.md";
    const base = sha256Text("# product\n");
    const rejectedPostimages: Array<{ fault: string; error: string | null; preserved: boolean; intent: boolean }> = [];
    for (const fault of ["delete", "symlink"]) {
      const absolute = join(repositoryRoot, productPath);
      unlinkSync(absolute);
      if (fault === "symlink") symlinkSync("nonexistent.md", absolute);
      const diff = spawnSync("git", ["diff", "--binary", "--", productPath], {
        cwd: repositoryRoot,
        encoding: "utf8",
      });
      if (fault === "symlink") unlinkSync(absolute);
      writeFileSync(absolute, "# product\n");
      if (diff.status !== 0 || diff.stdout.length === 0)
        throw new TypeError("failed to generate invalid-postimage fixture");
      const invalid = appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: productPath,
        baseSha256: base,
        role: "GOVERNANCE",
        authorityLayer: layer,
        unifiedDiff: diff.stdout,
        rationale: "Reject nonregular result",
        supersedesProposalEventId: null,
      });
      let error: string | null = null;
      try {
        await adoptArtifactProposal(runtime, invalid.id);
      } catch (failure) {
        error = message(failure);
      }
      const preserved = statSync(absolute).isFile() && readFileSync(absolute, "utf8") === "# product\n";
      const intent = listRunEvents(runtime, run.id).some(
        (event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
          "proposalEventId" in event.event &&
          event.event.proposalEventId === invalid.id,
      );
      rejectedPostimages.push({ fault, error, preserved, intent });
      if (!preserved || intent || error === null)
        throw new TypeError("unsafe nonregular proposal admission");
      rejectArtifactProposal(runtime, invalid.id);
      // A rejected draft ends this provider turn. The next draft is reached
      // through a separately admitted open human input, not a second final
      // message attached to the same provider-turn trigger.
      appendRunEvent(runtime, run.id, {
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: null,
        text: "Revise the permanent authority proposal.",
      });
      appendRunEvent(runtime, run.id, {
        tag: "AGENT_MESSAGE_FINAL",
        text: "Corrected permanent authority proposal",
        evidence: [],
      });
    }
    const proposal = appendRunEvent(runtime, run.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: productPath,
      baseSha256: base,
      role: "GOVERNANCE",
      authorityLayer: layer,
      unifiedDiff:
        `--- a/${productPath}\n+++ b/${productPath}\n@@ -1 +1 @@\n-# product\n+# product adopted\n`,
      rationale: "Adopt the durable product decision",
      supersedesProposalEventId: null,
    });
    const manifestPath = join(repositoryRoot, "pontivus-order.toml");
    const originalManifest = readFileSync(manifestPath, "utf8");
    const ownerLayer = layer.toLowerCase();
    writeFileSync(
      manifestPath,
      originalManifest.replace(`${ownerLayer} = ["docs/product.md"]`, `${ownerLayer} = []`),
    );
    let changedOwnerError: string | null = null;
    try {
      await adoptArtifactProposal(runtime, proposal.id);
    } catch (error) {
      changedOwnerError = message(error);
    }
    const changedOwnerNoEffects =
      readFileSync(join(repositoryRoot, productPath), "utf8") === "# product\n" &&
      !listRunEvents(runtime, run.id).some(
        (event) =>
          (event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" ||
            event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED") &&
          event.event.proposalEventId === proposal.id,
      );
    writeFileSync(manifestPath, originalManifest);
    writeFileSync(join(repositoryRoot, productPath), "# product adopted\n");
    let noIntentError: string | null = null;
    try {
      await adoptArtifactProposal(runtime, proposal.id);
    } catch (error) {
      noIntentError = message(error);
    }
    const noIntentPreserved = readFileSync(join(repositoryRoot, productPath), "utf8") === "# product adopted\n";
    const prematureIntent = listRunEvents(runtime, run.id).some(
      (event) =>
        event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
        "proposalEventId" in event.event &&
        event.event.proposalEventId === proposal.id,
    );
    writeFileSync(join(repositoryRoot, productPath), "# product\n");
    if (changedOwnerError === null || noIntentError === null || !noIntentPreserved || prematureIntent)
      throw new TypeError("unsafe governance adoption without current owner and intent");
    if (interruption !== "ordinary") {
      const diff = proposalUnifiedDiff(proposal.event);
      const verified = await verifyProposalPatchAdoption(repositoryRoot, productPath, base, diff);
      const intent = appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId: proposal.id,
        baseGitMode: verified.baseGitMode,
        postimageSha256: verified.postimageSha256,
      });
      if (interruption === "after-effect") {
        await adoptProposalPatch(
          repositoryRoot,
          productPath,
          base,
          diff,
          {
            id: intent.id,
            event: {
              tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
              proposalEventId: proposal.id,
              baseGitMode: verified.baseGitMode,
              postimageSha256: verified.postimageSha256,
            },
          },
          verified,
        );
      }
    }
    const adopted = await adoptArtifactProposal(runtime, proposal.id);
    let repeatedError: string | null = null;
    try {
      await adoptArtifactProposal(runtime, proposal.id);
    } catch (error) {
      repeatedError = message(error);
    }
    const repeatedPreserved = readFileSync(join(repositoryRoot, productPath), "utf8") === "# product adopted\n";
    const events = listRunEvents(runtime, run.id);
    const exactDispositions = events.filter(
      (event) =>
        event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        "proposalEventId" in event.event &&
        event.event.proposalEventId === proposal.id,
    ).length;
    let driftError: string | null = null;
    const driftPath = "docs/drift.md";
    const before = "line one\nline two\nline three\nline four\nline five\n";
    const driftPatch =
      "--- a/docs/drift.md\n+++ b/docs/drift.md\n@@ -1,3 +1,3 @@\n-line one\n+adopted one\n line two\n line three\n";
    writeFileSync(join(repositoryRoot, driftPath), before);
    const driftProof = await verifyProposalPatchAdoption(
      repositoryRoot,
      driftPath,
      sha256Text(before),
      driftPatch,
    );
    const driftIntent = {
      id: newRunEventId(),
      event: {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" as const,
        proposalEventId: proposal.id,
        baseGitMode: driftProof.baseGitMode,
        postimageSha256: driftProof.postimageSha256,
      },
    };
    await adoptProposalPatch(repositoryRoot, driftPath, sha256Text(before), driftPatch, driftIntent, driftProof);
    appendFileSync(join(repositoryRoot, driftPath), "unrelated change\n");
    const observed = readFileSync(join(repositoryRoot, driftPath), "utf8");
    try {
      await adoptProposalPatch(repositoryRoot, driftPath, sha256Text(before), driftPatch, driftIntent);
    } catch (error) {
      driftError = message(error);
    }
    const driftPreserved = readFileSync(join(repositoryRoot, driftPath), "utf8") === observed;
    const danglingPath = "docs/dangling.md";
    const danglingTarget = join(repositoryRoot, "docs", "nonexistent.md");
    symlinkSync(danglingTarget, join(repositoryRoot, danglingPath));
    const newPatch =
      "diff --git a/docs/dangling.md b/docs/dangling.md\nnew file mode 100644\n--- /dev/null\n+++ b/docs/dangling.md\n@@ -0,0 +1 @@\n+new\n";
    let danglingRejected = false;
    try {
      await adoptProposalPatch(
        repositoryRoot,
        danglingPath,
        null,
        newPatch,
        {
          id: newRunEventId(),
          event: {
            tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
            proposalEventId: proposal.id,
            baseGitMode: null,
            postimageSha256: sha256Text("new\n"),
          },
        },
      );
    } catch (error) {
      danglingRejected = message(error).includes("symlink");
    }
    const danglingPreserved =
      lstatSync(join(repositoryRoot, danglingPath)).isSymbolicLink() &&
      readlinkSync(join(repositoryRoot, danglingPath)) === danglingTarget &&
      !existsSync(danglingTarget);
    // Publication retired the first operator. Exercise stale-base admission
    // on the next owner instead of appending to a cancelled attempt.
    const entry = events.find((event) => event.event.tag === "STAGE_ENTRY_RECORDED");
    if (!entry || getRun(runtime, run.id).status !== "CANCELLED") throw new Error("authority change did not retire its owner");
    await seedCurrentUpstreamAuthority(runtime, workItem.id, ownerStage === "R2" ? "R1" : "R2");
    const currentWork = getWorkItem(runtime, workItem.id);
    const currentContext = await resolveStageContextState(runtime, currentWork, ownerStage);
    if (currentContext.staleStage !== null) throw new TypeError("successor fixture upstream authority is stale");
    const successor = insertRun(runtime, {
      ...run,
      id: newRunId(),
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: currentContext.context.contextHash,
      attempt: nextAttempt(runtime, workItem.id, ownerStage, null),
      startedAt: nowIsoDateTime(),
    });
    appendRunEvent(runtime, successor.id, {
      tag: "STAGE_STARTED", stage: ownerStage, mode: "INTERACTIVE", contextHash: successor.contextHash,
      entryEventId: entry.id, initialEntry: false,
    });
    appendRunEvent(runtime, successor.id, {
      tag: "AGENT_MESSAGE_FINAL",
      text: "Second permanent authority proposal",
      evidence: [],
    });
    const staleBase = sha256Text("# product adopted\n");
    const stale = appendRunEvent(runtime, successor.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: productPath,
      baseSha256: staleBase,
      role: "GOVERNANCE",
      authorityLayer: layer,
      unifiedDiff:
        `--- a/${productPath}\n+++ b/${productPath}\n@@ -1 +1 @@\n-# product adopted\n+# stale attempt\n`,
      rationale: "This base will become stale",
      supersedesProposalEventId: null,
    });
    const tuples = await admittedProposalTuples(
      currentWork, ownerStage, currentContext.context.authority,
      await loadValidatedProjectManifest(repositoryRoot), currentContext.context.artifacts,
    );
    if (stale.event.tag !== "ARTIFACT_PROPOSAL_CREATED" || !proposalTupleIsAdmitted(tuples, stale.event))
      throw new TypeError("successor proposal is not admitted before deliberate base drift");
    writeFileSync(join(repositoryRoot, productPath), "# external change\n");
    let staleReadError: string | null = null;
    try {
      readArtifactProposalTarget(runtime, stale.id);
    } catch (error) {
      staleReadError = message(error);
    }
    let staleError: string | null = null;
    try {
      await adoptArtifactProposal(runtime, stale.id);
    } catch (error) {
      staleError = message(error);
    }
    const finalEvents = [...listRunEvents(runtime, run.id), ...listRunEvents(runtime, successor.id)];
    json({
      adopted: { role: adopted.role, layer: adopted.authorityLayer, path: adopted.repositoryPath },
      contentAfterFirstAdoption: finalEvents.some(
        (event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
          "proposalEventId" in event.event &&
          event.event.proposalEventId === proposal.id &&
          event.event.disposition === "ADOPTED",
      ),
      staleReadError,
      staleError,
      driftError,
      driftPreserved,
      danglingRejected,
      danglingPreserved,
      rejectedPostimages,
      changedOwnerError,
      changedOwnerNoEffects,
      noIntentError,
      noIntentPreserved,
      prematureIntent,
      repeatedError,
      repeatedPreserved,
      exactDispositions,
      adoptionRequests: finalEvents.filter(
        (event) => event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
      ).length,
      stage: getWorkItem(runtime, workItem.id).stage,
    });
  } finally {
    database.close();
  }
};


/* ------------------------------------------------------------------------- *
 * Retained instruction/model binding across legacy and linked STAGE attempts.
 * ------------------------------------------------------------------------- */
const retainedBindingScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  const { createInvocationEvidenceSink, readConfirmedProviderTurnEvidence } =
    await import("../src/daemon/provider-invocation.ts");
  const { openCodePromptId, productiveRequestText, providerOutputProjectionForRole, formatRepairPrompt, formatRepairPromptId } =
    await import("../src/shell/opencode-turn.ts");
  const { evidenceRefsInPayload } = await import("../src/core/contracts.ts");
  const { ProviderPreparedRequestSchema, ProviderSubmissionSchema } = await import("../src/core/contracts.ts");
  try {
    const workItem = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "Retained evidence custody",
      concernIds: ["shell"],
    });
    promoteIdeaToR1(database, workItem.id);
    const work = getWorkItem(runtime, workItem.id);
    const run = insertRun(runtime, {
      id: newRunId(),
      workItemId: work.id,
      executionTaskId: null,
      stage: "R1",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: `sha256:${"a".repeat(64)}`,
      providerSessionId: null,
      terminalClassification: null,
      startedAt: nowIsoDateTime(),
      endedAt: null,
    });
    const started = appendRunEvent(runtime, run.id, {
      tag: "STAGE_STARTED",
      stage: "R1",
      mode: "INTERACTIVE",
      contextHash: run.contextHash,
    });
    const markdown = "# Fixture instruction\n";
    const binding = recordInstructionBinding(runtime, run, {
      workItemId: work.id,
      approvalId: null,
      executionTaskId: null,
      baselineCommit: run.baselineCommit,
      configurationSha256: sha256Text(markdown),
      projectId: work.projectId,
      repositoryRoot: work.repositoryRoot,
      origin: "NEW_STAGE",
      methods: [
        {
          kind: "CHANGE",
          stage: "R1",
          role: "STAGE",
          qa: false,
          projectId: work.projectId,
          repositoryRoot: work.repositoryRoot,
          concerns: work.concernIds,
          model: MODEL,
          modelOrigin: "PROJECT_ASSIGNMENT",
          prompt: { id: "fixture", sha256: sha256Text(markdown), markdown },
          skills: [],
        },
      ],
    });
    const selected = { model: MODEL, origin: "ASSIGNMENT" as const };
    const owner = { ref: binding, rootRunId: run.id };
    const noSession = await refusesAsync(async () => {
      createInvocationEvidenceSink(runtime, run, null, started.id, owner, selected);
    });
    updateRun(runtime, run.id, { providerSessionId: "ses_fixture" });
    const capture = createInvocationEvidenceSink(runtime, run, null, started.id, owner, selected);
    const promptId = openCodePromptId(run, started.id);
    const productivePrompt = "Exact productive request";
    const productiveText = productiveRequestText("STAGE", productivePrompt);
    const projection = providerOutputProjectionForRole("STAGE", {});
    const repairText = formatRepairPrompt("STAGE");
    const event = {
      phase: "PREPARED" as const,
      promptId,
      kind: "PRODUCTIVE" as const,
      providerSessionId: "ses_fixture",
      text: productiveText,
      model: MODEL,
      modelOrigin: "ASSIGNMENT" as const,
      admittedModel: MODEL,
    };
    const before = listRunEvents(runtime, run.id).length;
    const mismatchRejected = await refusesAsync(async () => {
      await capture({ ...event, admittedModel: { ...MODEL, id: "wrong-model" } });
    });
    const wrongSession = await refusesAsync(async () => {
      await capture({ ...event, providerSessionId: "foreign" });
    });
    const wrongPrompt = await refusesAsync(async () => {
      await capture({ ...event, promptId: "foreign" });
    });
    const repairId = formatRepairPromptId(promptId);
    const prematureRepair = await refusesAsync(async () => {
      await capture({ ...event, kind: "FORMAT_REPAIR", promptId: repairId });
    });
    const wrongApproval = await refusesAsync(async () => {
      createInvocationEvidenceSink(
        runtime,
        run,
        "approval_11111111-1111-4111-8111-111111111111",
        started.id,
        owner,
        selected,
      );
    });
    const wrongBinding = await refusesAsync(async () => {
      createInvocationEvidenceSink(runtime, run, null, started.id, {
        ...owner,
        ref: { ...binding, sha256: `sha256:${"f".repeat(64)}` },
      }, selected);
    });
    const unchanged = listRunEvents(runtime, run.id).length === before;
    await capture(event);
    await capture({ phase: "CONFIRMED", promptId: event.promptId, model: MODEL, modelOrigin: "ASSIGNMENT" });
    await capture({ ...event, kind: "FORMAT_REPAIR", promptId: repairId, text: repairText });
    const unconfirmedRepair = await refusesAsync(async () => {
      readConfirmedProviderTurnEvidence(runtime, run, null, started.id, owner, selected, productivePrompt, projection);
    });
    await capture({ phase: "CONFIRMED", promptId: repairId, model: MODEL, modelOrigin: "ASSIGNMENT" });
    recordProviderDiagnostics(
      runtime,
      run.id,
      {
        providerId: MODEL.providerID,
        modelId: MODEL.id,
        providerSessionId: "ses_fixture",
        promptId,
        startedAt: nowIsoDateTime(),
        endedAt: nowIsoDateTime(),
        outcome: "SUCCEEDED",
        failurePhase: null,
        exceptionMessage: null,
        formatRepairAttempted: true,
        formatRepairSucceeded: true,
      },
      null,
    );
    const confirmedRefs = readConfirmedProviderTurnEvidence(
      runtime, run, null, started.id, owner, selected, productivePrompt, projection,
    );
    const wrongRequestRejected = await refusesAsync(async () => {
      readConfirmedProviderTurnEvidence(runtime, run, null, started.id, owner, selected, "Foreign request", projection);
    });
    const last = listRunEvents(runtime, run.id).at(-1);
    if (last === undefined) throw new TypeError("run has no events");
    const wrongTriggerRejected = await refusesAsync(async () => {
      readConfirmedProviderTurnEvidence(runtime, run, null, last.id, owner, selected, productivePrompt, projection);
    });
    const refs = listRunEvents(runtime, run.id).flatMap((e) => evidenceRefsInPayload(e.event));
    const findRef = (name: string, id: string) =>
      refs.find((ref) => ref.relativePath === `provider/${id}/${name}`);
    const preparedRef = findRef("prepared.json", promptId);
    const submissionRef = findRef("submitted.json", promptId);
    const repairRef = findRef("prepared.json", repairId);
    const repairSubmissionRef = findRef("submitted.json", repairId);
    if (!preparedRef || !submissionRef || !repairRef || !repairSubmissionRef)
      throw new TypeError("provider evidence refs missing");
    const read = (ref: typeof preparedRef): unknown =>
      JSON.parse(text(readEvidenceRef(runtime, run.id, ref)));
    const parsedPrepared = ProviderPreparedRequestSchema.parse(read(preparedRef));
    const submission = ProviderSubmissionSchema.parse(read(submissionRef));
    const repair = ProviderPreparedRequestSchema.parse(read(repairRef));
    const repairSubmission = ProviderSubmissionSchema.parse(read(repairSubmissionRef));
    const repairLinked =
      repair.kind === "FORMAT_REPAIR" &&
      "triggeringRunEventId" in repair &&
      repair.triggeringRunEventId === started.id &&
      "providerSessionId" in repair &&
      repair.providerSessionId === "ses_fixture" &&
      repairSubmission.preparedSha256 === repairRef.sha256 &&
      text(readEvidenceRef(runtime, run.id, repair.request)) === repairText;
    if (!("admittedModel" in parsedPrepared))
      throw new TypeError("current prepared request is not the v2 binding form");
    const { admittedModel: _admitted, ...v1Fields } = parsedPrepared;
    const historical = ProviderPreparedRequestSchema.safeParse({ ...v1Fields, version: 1 }).success;
    const badV2 = ProviderPreparedRequestSchema.safeParse({
      ...parsedPrepared,
      admittedModel: { ...MODEL, id: "wrong-model" },
    }).success;
    const duplicateSelection = ProviderSubmissionSchema.safeParse({
      ...submission,
      model: MODEL,
      modelOrigin: "ASSIGNMENT",
    }).success;

    updateRun(runtime, run.id, { status: "COMPLETED", endedAt: nowIsoDateTime() });
    const priorModel = { ...MODEL, id: "prior-model" };
    const legacy = insertRun(runtime, {
      ...run,
      id: newRunId(),
      attempt: 2,
      providerSessionId: "ses_legacy",
    });
    const legacyStart = appendRunEvent(runtime, legacy.id, {
      tag: "STAGE_STARTED",
      stage: "R1",
      mode: "INTERACTIVE",
      contextHash: legacy.contextHash,
    });
    const key = { kind: "CHANGE" as const, stage: "R1" as const, role: "STAGE" as const, qa: false };
    const resolve = () => resolveRetainedModelForRun(runtime, legacy, null, key);
    // No immutable v3 binding yet: the strict retained reader projects no
    // selection at all rather than borrowing a provider or config fallback.
    const noProof = resolve() === null;
    // The retained v3 Project-qualified binding is the only admissible proof;
    // its own PROJECT_DEFAULT origin is projected losslessly to INHERITED.
    const legacyRef = recordInstructionBinding(runtime, legacy, {
      workItemId: work.id,
      approvalId: null,
      executionTaskId: null,
      baselineCommit: legacy.baselineCommit,
      configurationSha256: sha256Text(markdown),
      projectId: work.projectId,
      repositoryRoot: work.repositoryRoot,
      origin: "NEW_STAGE",
      methods: [
        {
          ...key,
          projectId: work.projectId,
          repositoryRoot: work.repositoryRoot,
          concerns: work.concernIds,
          model: priorModel,
          modelOrigin: "PROJECT_DEFAULT",
          prompt: { id: "fixture", sha256: sha256Text(markdown), markdown },
          skills: [],
        },
      ],
    });
    const telemetry = appendRunEvent(runtime, legacy.id, {
      tag: "OBSERVATION_RECORDED",
      title: "not a productive trigger",
      detail: "telemetry",
      evidence: [],
    });
    const telemetryRejected = await refusesAsync(async () => {
      createInvocationEvidenceSink(runtime, legacy, null, telemetry.id, { ref: legacyRef, rootRunId: legacy.id }, selected);
    });
    const historicalPrompt = openCodePromptId(legacy, legacyStart.id);
    const diagnostic = {
      providerId: priorModel.providerID,
      modelId: priorModel.id,
      providerSessionId: "ses_legacy",
      promptId: historicalPrompt,
      startedAt: nowIsoDateTime(),
      endedAt: nowIsoDateTime(),
      outcome: "SUCCEEDED" as const,
      failurePhase: null,
      exceptionMessage: null,
      formatRepairAttempted: false,
      formatRepairSucceeded: null,
    };
    recordProviderDiagnostics(runtime, legacy.id, diagnostic, null);
    const legacySelection = resolve();
    const nextTrigger = appendRunEvent(runtime, legacy.id, {
      tag: "HUMAN_INPUT_RECEIVED",
      requestEventId: null,
      text: "Continue",
    });
    const nextPrompt = openCodePromptId(legacy, nextTrigger.id);
    const legacyCapture = createInvocationEvidenceSink(
      runtime, legacy, null, nextTrigger.id, { ref: legacyRef, rootRunId: legacy.id }, legacySelection,
    );
    await legacyCapture({
      ...event,
      promptId: nextPrompt,
      providerSessionId: "ses_legacy",
      model: priorModel,
      modelOrigin: "INHERITED",
      admittedModel: priorModel,
    });
    await legacyCapture({
      phase: "CONFIRMED",
      promptId: nextPrompt,
      model: priorModel,
      modelOrigin: "INHERITED",
    });
    const persistedLegacy = resolve();
    const conflictTrigger = appendRunEvent(runtime, legacy.id, {
      tag: "HUMAN_INPUT_RECEIVED",
      requestEventId: null,
      text: "Another turn",
    });
    recordProviderDiagnostics(
      runtime,
      legacy.id,
      {
        ...diagnostic,
        promptId: openCodePromptId(legacy, conflictTrigger.id),
        modelId: "conflicting-model",
      },
      null,
    );
    // A conflicting provider observation cannot rewrite the retained binding;
    // the strict reader still resolves the exact bound prior model.
    const conflictRefusedModel = resolve();
    const conflictRejected =
      conflictRefusedModel !== null &&
      canonicalJson(conflictRefusedModel.model) === canonicalJson(priorModel) &&
      conflictRefusedModel.origin === "INHERITED";
    const foreignLegacyOwner = await refusesAsync(async () => {
      resolveRetainedModelForRun(
        runtime,
        legacy,
        "approval_11111111-1111-4111-8111-111111111111",
        key,
      );
    });
    json({
      mismatchRejected,
      noSession,
      wrongSession,
      wrongPrompt,
      prematureRepair,
      wrongApproval,
      wrongBinding,
      unchanged,
      prepared: parsedPrepared,
      submission,
      preparedSha: preparedRef.sha256,
      request: text(readEvidenceRef(runtime, run.id, parsedPrepared.request)),
      productiveText,
      confirmedPaths: confirmedRefs.map((ref) => ref.relativePath),
      promptId,
      repairId,
      unconfirmedRepair,
      wrongRequestRejected,
      wrongTriggerRejected,
      telemetryRejected,
      historical,
      badV2,
      duplicateSelection,
      repairLinked,
      noProof,
      legacySelection,
      persistedLegacy,
      conflictRejected,
      foreignLegacyOwner,
    });
  } finally {
    database.close();
  }
};


const retainedLegacyRoleScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = requireArg(args, 2);
  process.env.PONTIVUS_ORDER_OPENCODE_MODEL = "opencode/glm-5.3-flash-free";
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  const { canonicalTasksForApproval } = await import("../src/daemon/approval-authority.ts");

  const { resolveTaskInstructionMethods } = await import("../src/core/agent-instructions.ts");
  const { readAgentInstructionsState } = await import("../src/shell/agent-instructions-config.ts");
  const { canonicalJson: canonical } = await import("../src/core/canonical.ts");
  try {
    const { work, approval } = await signoffFixture(runtime, repositoryRoot);
    const owner = getWorkItem(runtime, work.id);
    const task = (await canonicalTasksForApproval(runtime, approval))[0];
    if (task === undefined) throw new TypeError("fixture has no task");
    const executionRole = z.enum(["BUILDER", "REVIEWER"]);
    type ExecutionRole = z.infer<typeof executionRole>;
    const key = (role: ExecutionRole) => ({
      kind: "CHANGE" as const,
      stage: "EXECUTION" as const,
      role,
      qa: false,
    });
    // Strict v5 has no installation-global default model. The exact v3 Project
    // row carries the default; an EXECUTION/BUILDER assignment carries the
    // original role model. Both are retained in one strict v3 root binding and
    // later Runs consume only that immutable Project-qualified selection.
    const defaultModel = MODEL;
    const originalModel = { ...defaultModel, id: "legacy-actual-builder" };
    const methodConfig = readAgentInstructionsState(runtime.stateRoot);
    const edited = createCoordinatorRuntime(database, stateRoot, process.env, runtime.config);
    const shipped = parseProjectAgentInstructionsConfig(
      new Uint8Array(readFileSync("resources/agent-instructions.json")),
    );
    const legacyConfig = AgentInstructionsConfigV3Schema.parse({
      ...shipped,
      projectSettings: [
        {
          projectId: owner.projectId,
          repositoryRoot: owner.repositoryRoot,
          defaultModel,
          assignmentOverrides: [],
          assignmentModels: [
            {
              kind: "CHANGE",
              stage: "EXECUTION",
              role: "BUILDER",
              qa: false,
              model: originalModel,
            },
          ],
          promptOverrides: [],
          skillOverrides: [],
        },
      ],
    });
    const methods = resolveTaskInstructionMethods({
      config: legacyConfig,
      kind: "CHANGE",
      projectId: owner.projectId,
      repositoryRoot: owner.repositoryRoot,
      concernIds: task.concernIds ?? [],
      sha256Text,
    }).map((method) => ({
      ...method,
      projectId: owner.projectId,
      repositoryRoot: owner.repositoryRoot,
      concerns: task.concernIds ?? [],
      model: method.model ?? defaultModel,
      modelOrigin: method.modelOrigin ?? "PROJECT_DEFAULT" as const,
    }));
    const root = insertRun(runtime, {
      id: newRunId(),
      workItemId: work.id,
      executionTaskId: task.id,
      stage: "EXECUTION",
      mode: "UNATTENDED",
      role: "BUILDER",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: approval.baselineCommit,
      contextHash: sha256Text("legacy bound context"),
      providerSessionId: "legacy-builder-session",
      terminalClassification: null,
      startedAt: nowIsoDateTime(),
      endedAt: null,
    });
    const legacyRoot = InstructionBindingV3Schema.parse({
      version: 3,
      runId: root.id,
      workItemId: work.id,
      approvalId: approval.id,
      executionTaskId: task.id,
      baselineCommit: approval.baselineCommit,
      configurationSha256: methodConfig.sha256,
      projectId: owner.projectId,
      repositoryRoot: owner.repositoryRoot,
      origin: "NEW_TASK",
      methods,
    });
    const rootRef = recordInstructionBinding(runtime, root, {
      workItemId: legacyRoot.workItemId,
      approvalId: legacyRoot.approvalId,
      executionTaskId: legacyRoot.executionTaskId,
      baselineCommit: legacyRoot.baselineCommit,
      configurationSha256: legacyRoot.configurationSha256,
      projectId: legacyRoot.projectId,
      repositoryRoot: legacyRoot.repositoryRoot,
      origin: legacyRoot.origin,
      methods: legacyRoot.methods,
    });
    const trigger = appendRunEvent(runtime, root.id, {
      tag: "OBSERVATION_RECORDED",
      title: "EXECUTION_CONTEXT_READY",
      detail: "retained workspace",
      evidence: [],
    });
    const originalPrompt = openCodePromptId(root, trigger.id);
    const diag = {
      providerId: originalModel.providerID,
      modelId: originalModel.id,
      providerSessionId: "legacy-builder-session",
      promptId: originalPrompt,
      startedAt: nowIsoDateTime(),
      endedAt: nowIsoDateTime(),
      outcome: "SUCCEEDED" as const,
      failurePhase: null,
      exceptionMessage: null,
      formatRepairAttempted: false,
      formatRepairSucceeded: null,
    };
    const admit = async (target: CoordinatorRuntime, role: ExecutionRole, triggerId: string | null = null) => {
      const bind = await prepareExecutionBinding(target, owner, task, approval, role, false);
      return withTransaction(database, () =>
        createExecutionRun(target, owner, task, approval, role, triggerId, root.contextHash, bind),
      );
    };
    const retire = (run: { id: string }, status: "CANCELLED" | "BLOCKED" = "CANCELLED") =>
      updateRun(runtime, run.id, { status, endedAt: nowIsoDateTime(), terminalClassification: null });
    retire(root);
    const withoutProofBefore = JSON.stringify(listRuns(runtime, work.id));
    const unprovedRefused = await refusesAsync(async () => {
      await admit(edited, "BUILDER");
    });
    const rollbackUnchanged = withoutProofBefore === JSON.stringify(listRuns(runtime, work.id));
    recordProviderDiagnostics(runtime, root.id, diag, null);
    // The retained assignment must also be available in the provider catalog.
    const binary = requireArg(args, 2);
    const provider = readFileSync(binary, "utf8");
    const catalog = "data: [{ ...model, enabled: true }]";
    if (!provider.includes(catalog)) throw new Error("missing fixture model catalog");
    writeFileSync(binary, provider.replace(catalog,
      `data: [{ ...model, enabled: true }, { ...model, id: ${JSON.stringify(originalModel.id)}, enabled: true }]`));
    const builder = await admit(edited, "BUILDER");
    const builderSelection = resolveRetainedModelForRun(edited, builder, approval.id, key("BUILDER"));
    retire(builder);
    const patch = writeRunEvidence(runtime, builder.id, "candidate.patch", new Uint8Array(), "text/plain");
    const candidate = appendRunEvent(runtime, builder.id, {
      tag: "CANDIDATE_STATE_RECORDED",
      patch,
      changedPaths: [],
    });
    const reviewer = await admit(runtime, "REVIEWER", candidate.id);
    const reviewerSelection = resolveRetainedModelForRun(runtime, reviewer, approval.id, key("REVIEWER"));
    retire(reviewer);
    const retry = await admit(edited, "REVIEWER", candidate.id);
    const retrySelection = resolveRetainedModelForRun(edited, retry, approval.id, key("REVIEWER"));
    const readiness = projectInstructionModelReadiness(edited, methodConfig.configuration, {
      projectId: owner.projectId,
      repositoryRoot: owner.repositoryRoot,
    });
    const foreignApprovalRefused = await refusesAsync(async () => {
      resolveRetainedModelForRun(
        edited,
        retry,
        "approval_11111111-1111-4111-8111-111111111111",
        key("REVIEWER"),
      );
    });
    json({
      unprovedRefused,
      rollbackUnchanged,
      foreignApprovalRefused,
      rootUnchanged:
        text(readEvidenceRef(runtime, root.id, rootRef)) === canonical(legacyRoot) + "\n",
      builderSelection,
      reviewerSelection,
      retrySelection,
      defaultModel,
      originalModel,
      models: readiness.retainedChains
        .filter((value) => value.executionTaskId === task.id && value.selectedModel !== null)
        .map((value) => ({
          role: value.role,
          qa: value.qa,
          model: value.selectedModel,
          origin: value.origin,
        })),
    });
  } finally {
    database.close();
  }
};

const retainedStageChainScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  try {
    const workItem = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "Retained STAGE chain",
      concernIds: ["shell"],
    });
    promoteIdeaToR1(database, workItem.id);
    const work = getWorkItem(runtime, workItem.id);
    const baseline = await resolveHeadCommit(repositoryRoot);
    const markdown = "# Fixture instruction\n";
    const add = (
      attempt: number,
      status: z.infer<typeof RunStatusSchema>,
      predecessor: { id: string } | null,
      selected: Model,
    ) => {
      const run = insertRun(runtime, {
        id: newRunId(),
        workItemId: work.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status,
        attempt,
        baselineCommit: baseline,
        contextHash: `sha256:${"a".repeat(64)}`,
        providerSessionId: null,
        terminalClassification: null,
        startedAt: nowIsoDateTime(),
        endedAt: status === "RUNNING" ? null : nowIsoDateTime(),
      });
      appendRunEvent(runtime, run.id, {
        tag: "STAGE_STARTED",
        stage: "R1",
        mode: "INTERACTIVE",
        contextHash: run.contextHash,
        ...(predecessor === null ? {} : { continuedFromRunId: predecessor.id }),
      });
      recordInstructionBinding(runtime, run, {
        workItemId: work.id,
        approvalId: null,
        executionTaskId: null,
        baselineCommit: baseline,
        configurationSha256: sha256Text(markdown),
        projectId: work.projectId,
        repositoryRoot: work.repositoryRoot,
        origin: "NEW_STAGE",
        methods: [
          {
            kind: "CHANGE",
            stage: "R1",
            role: "STAGE",
            qa: false,
            projectId: work.projectId,
            repositoryRoot: work.repositoryRoot,
            concerns: work.concernIds,
            model: selected,
            modelOrigin: "PROJECT_ASSIGNMENT",
            prompt: { id: "fixture", sha256: sha256Text(markdown), markdown },
            skills: [],
          },
        ],
      });
      return run;
    };
    const first = add(1, "CANCELLED", null, MODEL);
    const continued = add(2, "CANCELLED", first, MODEL);
    const independent = add(3, "RUNNING", null, { ...MODEL, id: "different-model" });
    const config = parseProjectAgentInstructionsConfig(
      new Uint8Array(readFileSync("resources/agent-instructions.json")),
    );
    const project = { projectId: work.projectId, repositoryRoot: work.repositoryRoot };
    const before = listRuns(runtime, work.id);
    const readiness = projectInstructionModelReadiness(runtime, config, project);
    const unchanged = JSON.stringify(before) === JSON.stringify(listRuns(runtime, work.id));
    const changed = add(4, "CANCELLED", continued, { ...MODEL, id: "changed-linked-model" });
    const corruptBefore = JSON.stringify(listRuns(runtime, work.id));
    let changedRefused = false;
    try {
      projectInstructionModelReadiness(runtime, config, project);
    } catch (error) {
      changedRefused = message(error).includes("changed its method or selected model");
    }
    json({
      continued: continued.id,
      independent: independent.id,
      changed: changed.id,
      unchanged,
      changedRefused,
      corruptUnchanged: corruptBefore === JSON.stringify(listRuns(runtime, work.id)),
      chains: readiness.retainedChains,
    });
  } finally {
    database.close();
  }
};


/* ------------------------------------------------------------------------- *
 * Provider-driven stage turns, feedback settlement and decision history.
 * ------------------------------------------------------------------------- */
const feedbackSettlementScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = requireArg(args, 2);
  process.env.PONTIVUS_ORDER_OPENCODE_MODEL = "opencode/glm-5.3-flash-free";
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  const { startStageRun, submitRunInput } = await import("../src/daemon/coordinator.ts");
  const { readStageConformanceFeedback } = await import("../src/daemon/stage-feedback.ts");
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v2",
      title: "feedback settlement",
      concernIds: [],
    });
    promoteIdeaToR1(database, created.id);
    const work = getWorkItem(runtime, created.id);
    const outputPath = workItemDocumentPath("docs/order/work-items", work.id, "R1");
    const markdown = (await import("../src/core/work-item-source.ts")).stageTemplateForSchema("change-v2", "R1") ?? "";
    mkdirSync(dirname(join(repositoryRoot, outputPath)), { recursive: true });
    writeFileSync(join(repositoryRoot, outputPath), markdown);
    // A current-v2 producing lifecycle output has no authority layer; a wrong
    // P1 layer is refused as not the exact current-stage producing identity.
    const artifact = await currentFileArtifact(runtime, work, outputPath, "R1", null);
    const stamp = nowIsoDateTime();
    const predecessor = insertRun(runtime, {
      id: newRunId(),
      workItemId: work.id,
      executionTaskId: null,
      stage: "R1",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: sha256Text("historical stage"),
      providerSessionId: null,
      terminalClassification: null,
      startedAt: stamp,
      endedAt: null,
    });
    appendRunEvent(runtime, predecessor.id, {
      tag: "STAGE_STARTED",
      stage: "R1",
      mode: "INTERACTIVE",
      contextHash: predecessor.contextHash,
    });
    const proposal = appendRunEvent(runtime, predecessor.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: outputPath,
      baseSha256: null,
      role: "R1",
      authorityLayer: "P1",
      unifiedDiff: `--- /dev/null\n+++ b/${outputPath}\n@@ -0,0 +1 @@\n+historical output\n`,
      rationale: "existing admitted output",
    });
    appendRunEvent(runtime, predecessor.id, {
      tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
      proposalEventId: proposal.id,
    });
    appendRunEvent(runtime, predecessor.id, {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      proposalEventId: proposal.id,
      disposition: "ADOPTED",
      adoptedArtifactRefId: artifact.id,
    });
    updateRun(runtime, predecessor.id, { status: "CANCELLED", endedAt: nowIsoDateTime() });
    writeFileSync(join(dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN ?? ""), "binding-id"), artifact.id);
    const run = await startStageRun(runtime, work.id, {
      mode: "INTERACTIVE",
      expectedTerminalRunId: predecessor.id,
    });
    await Promise.all([...runtime.stageTurnTasks.values()]);
    const request = listRunEvents(runtime, run.id).find(
      (event) => event.event.tag === "HUMAN_INPUT_REQUESTED",
    );
    if (request === undefined) throw new TypeError("missing exact request");
    const input = await submitRunInput(runtime, run.id, "Use the existing canonical authority.", request.id);
    await Promise.all([...runtime.stageTurnTasks.values()]);
    await waitForExecutionDrains(runtime);
    const final = getRun(runtime, run.id);
    const events = listRunEvents(runtime, run.id);
    const conformance = events.find((event) => event.event.tag === "CONFORMANCE_PASSED");
    const conformanceEvent =
      conformance?.event.tag === "CONFORMANCE_PASSED" ? conformance.event : null;
    const promptId = openCodePromptId(run, input.id);
    const started = events.find((event) => event.event.tag === "STAGE_STARTED");
    if (started === undefined) throw new TypeError("missing STAGE_STARTED");
    const priorPrompt = openCodePromptId(run, started.id);
    const feedback =
      conformanceEvent !== null && conformance !== undefined
        ? readStageConformanceFeedback(runtime, final, conformance)
        : null;
    const captured = conformanceEvent?.evidence.find(
      (ref) => ref.relativePath === `provider/${promptId}/request.txt`,
    );
    const requestText = captured ? readRequiredTextEvidence(runtime, run.id, captured) : "";
    json({
      status: final.status,
      classification: final.terminalClassification,
      stage: getWorkItem(runtime, work.id).stage,
      feedback: feedback?.map((event) => event.id),
      input: input.id,
      request: request.id,
      rationale: (() => {
        const messageEvent = events.find((event) => event.event.tag === "AGENT_MESSAGE_FINAL");
        return messageEvent?.event.tag === "AGENT_MESSAGE_FINAL" ? messageEvent.event.text : null;
      })(),
      evidence: conformanceEvent?.evidence.map((ref) => ref.relativePath),
      promptId,
      priorPrompt,
      completed: events.filter((event) => event.event.tag === "STAGE_COMPLETED").length,
      proposals: events.filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_CREATED").length,
      requestText,
      bytesUnchanged: readFileSync(join(repositoryRoot, outputPath), "utf8") === markdown,
      artifactId: artifact.id,
      output: conformanceEvent?.outputArtifactRefIds,
      diagnostics: events.filter(
        (event) => event.event.tag === "PROVIDER_FAILED" || event.event.tag === "PRODUCTIVE_INVOCATION_FAILED",
      ),
    });
  } finally {
    database.close();
  }
};

/** CL-T03 provider boundary: the real R2 Run requests missing source intent,
 * consumes the operator's answer and offers exact proposed wording before the
 * existing fenced source Save returns ownership to R1. No synthetic provider
 * events or manufactured source-write settlement are used. */
const r2ClarificationProviderScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = requireArg(args, 2);
  process.env.PONTIVUS_ORDER_OPENCODE_MODEL = "opencode/glm-5.3-flash-free";
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v2",
      title: "Clarify the observable requirement",
      concernIds: [],
    });
    promoteIdeaToR1(database, created.id);
    const work = getWorkItem(runtime, created.id);
    const r1Path = workItemDocumentPath("docs/order/work-items", work.id, "R1");
    const r1Markdown = stageTemplateForSchema("change-v2", "R1");
    if (r1Markdown === null) throw new TypeError("current R1 fixture template missing");
    mkdirSync(dirname(join(repositoryRoot, r1Path)), { recursive: true });
    writeFileSync(join(repositoryRoot, r1Path), r1Markdown);
    const artifact = await currentFileArtifact(runtime, work, r1Path, "R1", null);
    await conformStage(runtime, work.id, "R1", artifact);
    updateWorkItemLifecycle(database, work.id, { stage: "R2", status: "ACTIVE", outcome: null });

    const run = await startRecoveredStageRun(runtime, getWorkItem(runtime, work.id), "R2");
    await Promise.all([...runtime.stageTurnTasks.values()]);
    const firstEvents = listRunEvents(runtime, run.id);
    const question = firstEvents.find(event => event.event.tag === "HUMAN_INPUT_REQUESTED");
    if (question?.event.tag !== "HUMAN_INPUT_REQUESTED" ||
        question.event.category !== "INFORMATION" ||
        question.event.question !== "Which Work request wording and observable outcome should govern?")
      throw new TypeError("productive R2 did not request exact missing intent");
    if (firstEvents.some(event => event.event.tag === "STAGE_COMPLETED" ||
        event.event.tag === "CONFORMANCE_PASSED"))
      throw new TypeError("unconfirmed R2 intent incorrectly promoted");

    const answerText = "Use the Work request. The LOCAL criterion is an observable source outcome.";
    const answer = await submitRunInput(runtime, run.id, answerText, question.id);
    await Promise.all([...runtime.stageTurnTasks.values()]);
    const settledEvents = listRunEvents(runtime, run.id);
    if (answer.event.tag !== "HUMAN_INPUT_RECEIVED" ||
        answer.event.requestEventId !== question.id ||
        answer.event.text !== answerText ||
        !settledEvents.some(event =>
          event.event.tag === "AGENT_MESSAGE_FINAL" &&
          event.event.text.includes("Proposed exact Work request wording:")))
      throw new TypeError("productive R2 answer/proposed source wording was not retained");
    if (settledEvents.some(event => event.event.tag === "STAGE_COMPLETED"))
      throw new TypeError("R2 must not complete without confirmed source intent");

    const current = await getWorkItemSource(runtime, work.id);
    const nextBody = current.bodyMarkdown +
      "\n## Confirmed clarification\n\nLOCAL requirement: the Work request records the exact operator-confirmed outcome.\n";
    const sequence = settledEvents.at(-1)?.sequence;
    if (sequence === undefined) throw new TypeError("missing settled R2 event sequence");
    const stale = await saveSourceBody(runtime, work.id, {
      expectedSha256: sha256Text("stale-source"),
      bodyMarkdown: nextBody,
      expectedStage: "R2",
      expectedRunId: run.id,
      expectedRunEventSequence: sequence,
      discardProposalEventId: null,
    });
    if (stale.tag !== "STALE" || (await getWorkItemSource(runtime, work.id)).sha256 !== current.sha256)
      throw new TypeError("stale source confirmation mutated canonical bytes");
    const saved = await saveSourceBody(runtime, work.id, {
      expectedSha256: current.sha256,
      bodyMarkdown: nextBody,
      expectedStage: "R2",
      expectedRunId: run.id,
      expectedRunEventSequence: sequence,
      discardProposalEventId: null,
    });
    const readback = await getWorkItemSource(runtime, work.id);
    const settled = getWorkItem(runtime, work.id);
    if (saved.tag !== "UPDATED" || settled.stage !== "R1" || settled.status !== "ACTIVE" ||
        readback.sha256 !== settled.sourceSha256 ||
        !readback.bodyMarkdown.includes("LOCAL requirement: the Work request"))
      throw new TypeError("confirmed productive clarification did not return source authority to R1");
    json(settled);
  } finally {
    database.close();
  }
};

const feedbackPromptScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = requireArg(args, 2);
  process.env.PONTIVUS_ORDER_OPENCODE_MODEL = "opencode/glm-5.3-flash-free";
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  const { startStageRun } = await import("../src/daemon/coordinator.ts");
  const { cancelRun } = await import("../src/daemon/run-control.ts");
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "decision history",
      concernIds: [],
    });
    promoteIdeaToR1(database, created.id);
    const work = getWorkItem(runtime, created.id);
    const baseline = await resolveHeadCommit(repositoryRoot);
    const append = (run: { id: string }, payload: RunEventPayload): RunEvent =>
      appendRunEvent(runtime, run.id, payload);
    const prior = (
      id: string,
      stage: "R1" | "R2",
      status: "CANCELLED" | "FAILED",
      entryEventId: string | null = null,
    ) => {
      const stamp = nowIsoDateTime();
      const run = insertRun(runtime, {
        id: newRunId(),
        workItemId: id,
        executionTaskId: null,
        stage,
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: nextAttempt(runtime, id, stage, null),
        baselineCommit: baseline,
        contextHash: sha256Text("prior decision context"),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: stamp,
        endedAt: null,
      });
      append(run, {
        tag: "STAGE_STARTED",
        stage,
        mode: "INTERACTIVE",
        contextHash: run.contextHash,
        // A terminal predecessor must bind and consume the current stage entry
        // it actually ran against; a source-authority change recorded after a
        // predecessor's Start would leave that predecessor stale for recovery.
        ...(entryEventId === null ? {} : { entryEventId, initialEntry: true }),
      });
      return {
        run,
        finish: () =>
          updateRun(runtime, run.id, {
            status,
            terminalClassification: status === "FAILED" ? "PROVIDER_FAILURE" : null,
            endedAt: nowIsoDateTime(),
          }),
      };
    };
    const answer = (
      run: { id: string },
      category: HumanInputCategory,
      question: string,
      text: string,
    ) => {
      const request = append(run, { tag: "HUMAN_INPUT_REQUESTED", category, question });
      return append(run, { tag: "HUMAN_INPUT_RECEIVED", requestEventId: request.id, text });
    };
    const first = prior(work.id, "R1", "CANCELLED");
    const firstAnswer = answer(first.run, "AUTHORITY_DECISION", "original decision question", "historical decision alpha");
    answer(first.run, "STAGE_CHOICE", "second decision question", "historical decision beta");
    answer(first.run, "INFORMATION", "ordinary information question", "ordinary information only");
    answer(first.run, "EVIDENCE", "ordinary evidence question", "ordinary evidence only");
    const artifactPath = workItemDocumentPath("docs/order/work-items", work.id, "R1");
    mkdirSync(dirname(join(repositoryRoot, artifactPath)), { recursive: true });
    writeFileSync(join(repositoryRoot, artifactPath), "unrelated adopted material\n");
    const artifact = await currentFileArtifact(runtime, work, artifactPath, "R1", "P1");
    const proposed = append(first.run, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: artifactPath,
      baseSha256: null,
      role: "R1",
      authorityLayer: "P1",
      unifiedDiff: `--- /dev/null\n+++ b/${artifactPath}\n@@ -0,0 +1 @@\n+unrelated adopted material\n`,
      rationale: "unrelated adoption rationale",
      supersedesProposalEventId: null,
    });
    append(first.run, { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: proposed.id });
    append(first.run, {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      proposalEventId: proposed.id,
      disposition: "ADOPTED",
      adoptedArtifactRefId: artifact.id,
    });
    append(first.run, {
      tag: "HUMAN_INPUT_REQUESTED",
      category: "AUTHORITY_DECISION",
      question: "unanswered question excluded",
    });
    first.finish();
    // The durable source-authority change must precede the predecessor Run so
    // its Start binds and consumes the resulting stage entry; a source change
    // recorded after a predecessor's Start leaves that predecessor stale.
    const original = readFileSync(join(repositoryRoot, work.sourcePath), "utf8");
    const saved = await saveSource(runtime, work.id, {
      expectedSha256: work.sourceSha256,
      markdown: `${original}\nDurable authority: superseding decision gamma. Retain historical decision beta.\n`,
    });
    const boundEntryEventId = stageEntryHistory(runtime, work.id).head?.id ?? null;
    if (boundEntryEventId === null) throw new TypeError("source authority change did not record a stage entry");
    const failed = prior(work.id, "R1", "FAILED", boundEntryEventId);
    answer(failed.run, "AUTHORITY_CONFLICT", "superseding decision question", "superseding decision gamma");
    failed.finish();
    const otherStage = prior(work.id, "R2", "CANCELLED");
    answer(otherStage.run, "AUTHORITY_DECISION", "foreign-stage question", "foreign-stage decision");
    otherStage.finish();
    const other = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "other item",
      concernIds: [],
    });
    const otherItem = prior(other.id, "R1", "CANCELLED");
    answer(otherItem.run, "AUTHORITY_DECISION", "foreign-item question", "foreign-item decision");
    otherItem.finish();
    const current = getWorkItem(runtime, work.id);
    const fresh = await startStageRun(runtime, work.id, {
      mode: "INTERACTIVE",
      expectedTerminalRunId: failed.run.id,
    });
    await Promise.all([...runtime.stageTurnTasks.values()]);
    const prompt = readFileSync(
      join(dirname(process.env.PONTIVUS_ORDER_OPENCODE_BIN ?? ""), "durable-history-prompt"),
      "utf8",
    );
    const events = listRunEvents(runtime, fresh.id);
    await cancelRun(runtime, fresh.id);
    json({
      prompt,
      saved,
      sourceHash: current.sourceSha256,
      artifactId: artifact.id,
      artifactHash: artifact.sha256,
      firstAnswerId: firstAnswer.id,
      providerObserved: events.some(
        (event) => event.event.tag === "AGENT_MESSAGE_FINAL" &&
          event.event.text === "history captured for inspection",
      ),
      completed: events.some((event) => event.event.tag === "STAGE_COMPLETED"),
    });
  } finally {
    database.close();
  }
};


const runningSourceDriftScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const providerRoot = requireArg(args, 2);
  const binary = requireArg(args, 3);
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
  process.env.PONTIVUS_ORDER_OPENCODE_MODEL = "opencode/glm-5.3-flash-free";
  const database = openOrderDatabase(stateRoot);
  const config = registerStrictFixtureState(stateRoot, repositoryRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  const { runCoordinatorTick, waitForExecutionDrains } = await import("../src/daemon/coordinator.ts");
  const { readWorkItemSource, replaceWorkItemSourceFile } = await import("../src/shell/work-item-source.ts");
  const startedFile = join(providerRoot, "provider-started");
  const releaseFile = join(providerRoot, "provider-release");
  try {
    const { work, approval } = await signoffFixture(runtime, repositoryRoot);
    const tickPromise = runCoordinatorTick(runtime);
    for (let attempt = 0; attempt < 3000 && !existsSync(startedFile); attempt += 1) {
      await Bun.sleep(10);
    }
    if (!existsSync(startedFile)) throw new TypeError("delayed provider did not start");
    const beforeDrift = getWorkItem(runtime, work.id);
    const source = readWorkItemSource(repositoryRoot, beforeDrift.sourcePath);
    replaceWorkItemSourceFile(
      repositoryRoot,
      source.path,
      source.sha256,
      source.markdown.replace("# fixture", "# changed during builder"),
    );
    writeFileSync(releaseFile, "release");
    const tick = await tickPromise;
    await waitForExecutionDrains(runtime);
    const tasks = await listExecutionTasks(runtime, work.id, approval.id);
    const runs = listRuns(runtime, work.id).filter((run) => run.executionTaskId !== null);
    const latest = runs.at(-1);
    const events = latest ? listRunEvents(runtime, latest.id) : [];
    json({
      tick,
      workItem: getWorkItem(runtime, work.id),
      taskState: tasks[0]?.state ?? null,
      runStatus: latest?.status ?? null,
      terminalClassification: latest?.terminalClassification ?? null,
      staleFailures: events.filter(
        (event) => event.event.tag === "VALIDATION_FAILED" &&
          event.event.classification === "APPROVAL_STALE",
      ).length,
    });
  } finally {
    database.close();
  }
};

const f02MandatoryScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const stage = requireArg(args, 3) as "PLAN" | "R3";
  const plan = requireArg(args, 4);
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
  process.env.PONTIVUS_ORDER_OPENCODE_MODEL = "opencode/glm-5.3-flash-free";
  const prefix = await restoreF02UpstreamPrefix(repositoryRoot, stateRoot, binary);
  const database = openOrderDatabase(stateRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, readOrderConfig(stateRoot));
  const { startStageRun } = await import("../src/daemon/coordinator.ts");
  const { cancelRun } = await import("../src/daemon/run-control.ts");
  const { readAgentInstructionsState, writeAgentInstructionsExpected } =
    await import("../src/shell/agent-instructions-config.ts");
  try {
    const work = getWorkItem(runtime, prefix.workItemId);
    if (work.repositoryRoot !== repositoryRoot || work.schemaId !== "change-v2" || work.stage !== "PLAN" ||
        listRuns(runtime, work.id).some((run) => run.stage === "PLAN" || run.stage === "R3"))
      throw new TypeError("F02 mandatory fixture must restore only current R1–DESIGN evidence");
    // Distinct PLAN/R3 tests consume the same authentic upstream provider
    // prefix, but their current PLAN bytes and stage Start remain independent.
    writeFileSync(join(repositoryRoot, workItemDocumentPath("docs/order/work-items", work.id, "PLAN")), plan);
    if (stage === "R3")
      await conformUpstreamStagesForV2(runtime, repositoryRoot, work, ["PLAN"], dirname(binary));
    const before = getWorkItem(runtime, work.id);
    const baseline = await resolveHeadCommit(repositoryRoot);
    const planPath = workItemDocumentPath("docs/order/work-items", work.id, "PLAN");
    const bytes = readFileSync(join(repositoryRoot, planPath));
    const taskBlock = admitSignedTaskBlockForSchema("change-v2", parseSignedTaskBlockFromPlan(bytes));
    const initial = readAgentInstructionsState(runtime.stateRoot);
    const promptId = stage === "PLAN" ? "plan" : "r3";
    const marker = "F02 editable method contains no concurrency instructions";
    const edited = writeAgentInstructionsExpected(runtime.stateRoot, initial.sha256, {
      ...initial.configuration,
      prompts: initial.configuration.prompts.map((p) =>
        p.id === promptId ? { ...p, markdown: marker } : p,
      ),
      assignments: initial.configuration.assignments.map((a) =>
        a.kind === "CHANGE" && a.stage === stage && a.role === "STAGE" && !a.qa
          ? { ...a, required: [], conditional: [] }
          : a,
      ),
    });
    if (edited === null) throw new TypeError("method Save was not admitted");
    updateWorkItemLifecycle(database, work.id, { stage, status: "ACTIVE", outcome: null });
    // The tested stage uses the fixture's own durable-history provider turn.
    rmSync(join(dirname(binary), "ordered-outputs.json"), { force: true });
    const run = await startFixtureStageRun(runtime, repositoryRoot, getWorkItem(runtime, work.id), stage);
    await Promise.all([...runtime.stageTurnTasks.values()]);
    await waitForExecutionDrains(runtime);
    const events = listRunEvents(runtime, run.id);
    const current = getRun(runtime, run.id);
    const started = events.find((event) => event.event.tag === "STAGE_STARTED");
    if (started === undefined) throw new TypeError("missing start identity");
    const providerPromptId = openCodePromptId(run, started.id);
    const refs = events.flatMap((event) => evidenceRefs(event.event));
    const ref = (name: string) => {
      const value = refs.find((item) => item.relativePath === `provider/${providerPromptId}/${name}`);
      if (value === undefined) throw new TypeError(`missing exact provider evidence ${name}`);
      return value;
    };
    const preparedRef = ref("prepared.json");
    const prepared = PreparedSchema.parse(JSON.parse(text(readEvidenceRef(runtime, run.id, preparedRef))));
    const submitted = SubmissionSchema.parse(JSON.parse(text(readEvidenceRef(runtime, run.id, ref("submitted.json")))));
    const request = readRequiredTextEvidence(runtime, run.id, prepared.request);
    const received = readFileSync(
      join(dirname(binary), "durable-history-prompt"),
      "utf8",
    );
    const binding = readInstructionBindingRoot(runtime, run, null);
    const afterBytes = readFileSync(join(repositoryRoot, planPath));
    const after = admitSignedTaskBlockForSchema("change-v2", parseSignedTaskBlockFromPlan(afterBytes));
    const observed = await resolveStageContextState(runtime, getWorkItem(runtime, work.id), stage, false);
    const planOutput = await currentFileArtifact(runtime, getWorkItem(runtime, work.id), planPath, "PLAN", null);
    const planMember = observed.context.artifacts.find((a) => a.id === planOutput.id);
    const stateAfter = getWorkItem(runtime, work.id);
    const result = {
      stage: stateAfter.stage,
      baseline: run.baselineCommit,
      expectedBaseline: baseline,
      before: taskBlock,
      after,
      unchanged: bytes.equals(afterBytes),
      providerObserved: events.some(
        (event) => event.event.tag === "AGENT_MESSAGE_FINAL" &&
          event.event.text === "history captured for inspection",
      ),
      preparedMatches:
        prepared.runId === run.id &&
        prepared.triggeringRunEventId === started.id &&
        prepared.providerSessionId === current.providerSessionId &&
        prepared.kind === "PRODUCTIVE" &&
        submitted.runId === run.id &&
        submitted.promptId === providerPromptId &&
        submitted.preparedSha256 === preparedRef.sha256 &&
        submitted.status === "CONFIRMED",
      request,
      received,
      marker,
      methods: binding.methods.map((m) => ({ stage: m.stage, prompt: m.prompt.markdown, skills: m.skills })),
      retainedConfig: binding.configurationSha256,
      editedConfig: edited.sha256,
      planBound: planMember?.sha256 === sha256(bytes),
      planPath,
      stageCompleted: events.some((event) => event.event.tag === "STAGE_COMPLETED"),
      conformed: events.some((event) => event.event.tag === "CONFORMANCE_PASSED"),
    };
    await cancelRun(runtime, run.id);
    json(result);
  } finally {
    database.close();
  }
};

const evidenceRefs = (payload: RunEventPayload): readonly EvidenceRef[] =>
  "evidence" in payload && Array.isArray(payload.evidence)
    ? EvidenceRefSchema.array().parse(payload.evidence)
    : [];

const PreparedSchema = ProviderPreparedRequestSchema;
const SubmissionSchema = ProviderSubmissionSchema;

type F02UpstreamPrefix = Readonly<{
  repositoryRoot: string;
  stateRoot: string;
  snapshotRoot: string;
  workItemId: WorkItem["id"];
}>;
const f02UpstreamPrefixes = new Map<string, F02UpstreamPrefix>();

/** One real R1–DESIGN provider/adoption/conformance prefix per suite-owned root.
 * Its persisted evidence stays intact; the snapshot is copied, never linked,
 * so variant mutations cannot alter the template or the next case. */
const restoreF02UpstreamPrefix = async (
  repositoryRoot: string,
  stateRoot: string,
  binary: string,
): Promise<F02UpstreamPrefix> => {
  const key = JSON.stringify([repositoryRoot, stateRoot]);
  let prefix = f02UpstreamPrefixes.get(key);
  if (prefix === undefined) {
    const database = openOrderDatabase(stateRoot);
    const config = registerStrictFixtureState(stateRoot, repositoryRoot);
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
    let workItemId: WorkItem["id"];
    try {
      const work = await prepareSignoffFixture(runtime, repositoryRoot, "change-v2", null);
      await conformUpstreamStagesForV2(runtime, repositoryRoot, work, ["R1", "R2", "DESIGN"], dirname(binary));
      const current = getWorkItem(runtime, work.id);
      if (current.stage !== "PLAN" || current.status !== "ACTIVE")
        throw new TypeError("F02 shared fixture has not completed its exact DESIGN prerequisite");
      workItemId = work.id;
    } finally {
      // A fresh runtime must never race the prefix's deferred stage-entry
      // scheduler or provider. Full effect drainage precedes SQLite close
      // and any repository/state snapshot.
      try {
        await stopCoordinatorScheduler(runtime);
      } finally {
        database.close();
      }
    }
    const snapshotRoot = join(dirname(repositoryRoot), "upstream-prefix");
    if (existsSync(snapshotRoot)) throw new TypeError("F02 suite prefix already exists outside this owner");
    mkdirSync(snapshotRoot);
    cpSync(repositoryRoot, join(snapshotRoot, "repository"), {
      recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true,
    });
    cpSync(stateRoot, join(snapshotRoot, "state"), {
      recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true,
    });
    prefix = { repositoryRoot, stateRoot, snapshotRoot, workItemId };
    f02UpstreamPrefixes.set(key, prefix);
  }
  if (prefix.repositoryRoot !== repositoryRoot || prefix.stateRoot !== stateRoot)
    throw new TypeError("F02 shared prefix belongs to another Project or state root");

  rmSync(repositoryRoot, { recursive: true, force: true });
  rmSync(stateRoot, { recursive: true, force: true });
  cpSync(join(prefix.snapshotRoot, "repository"), repositoryRoot, {
    recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true,
  });
  cpSync(join(prefix.snapshotRoot, "state"), stateRoot, {
    recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true,
  });
  // Check path identity and disk isolation before opening the next runtime.
  const source = statSync(join(prefix.snapshotRoot, "repository", ".git", "index"));
  const target = statSync(join(repositoryRoot, ".git", "index"));
  if (source.dev === target.dev && source.ino === target.ino)
    throw new TypeError("F02 writable Git metadata aliases the shared template");
  return prefix;
};

const f02ReviewScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const scenario = parseJson<{
    variant: string; reason: string; verdict: string; plan: string; checkouts: string;
  }>(requireArg(args, 3));
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
  process.env.PONTIVUS_ORDER_OPENCODE_MODEL = "opencode/glm-5.3-flash-free";
  const prefix = await restoreF02UpstreamPrefix(repositoryRoot, stateRoot, binary);
  const database = openOrderDatabase(stateRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, readOrderConfig(stateRoot));
  try {
    const work = getWorkItem(runtime, prefix.workItemId);
    if (work.repositoryRoot !== repositoryRoot || work.schemaId !== "change-v2" ||
        work.stage !== "PLAN" || listRuns(runtime, work.id).some((run) => run.stage === "PLAN" || run.stage === "R3"))
      throw new TypeError("F02 upstream snapshot leaked a later stage or another Project");

    // This PLAN is the only variant-specific upstream material. Keep it as
    // ordinary working-tree material until the real R3 sign-off baseline
    // commits all accepted stages together. An intermediate Git HEAD change
    // would give one signed closure multiple versions of the same authority.
    const planPathForVariant = workItemDocumentPath("docs/order/work-items", work.id, "PLAN");
    writeFileSync(join(repositoryRoot, planPathForVariant), scenario.plan);
    // A draft PLAN is not another admitted producing ArtifactRef. The real
    // provider proposal and accepted conformance own its material identity.
    // Adding a pre-publication snapshot here duplicates the signed closure.
    await conformUpstreamStagesForV2(runtime, repositoryRoot, work, ["PLAN"], dirname(binary));
    updateWorkItemLifecycle(database, work.id, { stage: "R3", status: "ACTIVE", outcome: null });
    const item = getWorkItem(runtime, work.id);
    const observed = await resolveStageContextState(runtime, item, "R3", false);
    if (observed.staleStage !== null) throw new TypeError("F02 stale prerequisite");
    const planPath = workItemDocumentPath("docs/order/work-items", work.id, "PLAN");
    const planRef = observed.context.artifacts.find(
      (a) => a.role === "PLAN" && a.repositoryPath === planPath,
    );
    const planBytes = readFileSync(join(repositoryRoot, planPath));
    const upstreamRoles = ["R1", "R2", "DESIGN", "PLAN"] as const;
    const upstreamBytes = (): Record<string, string> =>
      Object.fromEntries(
        upstreamRoles.map((role) => [
          role,
          sha256(readFileSync(join(repositoryRoot, workItemDocumentPath("docs/order/work-items", work.id, role)))),
        ]),
      );
    const before = upstreamBytes();
    const r3Path = workItemDocumentPath("docs/order/work-items", work.id, "R3");
    const old = readFileSync(join(repositoryRoot, r3Path), "utf8");
    const review =
      old.replace("## Readiness verdict\n", `## Readiness verdict\n\n${scenario.verdict}\n`) +
      `\n${scenario.reason}\n`;

    const writeBatch = (batch: RunEventPayload[]): void => {
      writeFileSync(
        join(dirname(binary), "ordered-outputs.json"),
        JSON.stringify([JSON.stringify(batch)]),
      );
    };
    const captured = (run: Run): { request: string; exact: boolean } => {
      const events = listRunEvents(runtime, run.id);
      const started = events.find((event) => event.event.tag === "STAGE_STARTED");
      if (started === undefined || started.event.tag !== "STAGE_STARTED")
        throw new TypeError("F02 missing exact start identity");
      const promptId = openCodePromptId(run, started.id);
      const refs = events.flatMap((event) => evidenceRefs(event.event));
      const ref = (name: string) => {
        const value = refs.find((item) => item.relativePath === `provider/${promptId}/${name}`);
        if (value === undefined) throw new TypeError(`F02 missing provider evidence ${name}`);
        return value;
      };
      const preparedRef = ref("prepared.json");
      const prepared = PreparedSchema.parse(JSON.parse(text(readEvidenceRef(runtime, run.id, preparedRef))));
      const submitted = SubmissionSchema.parse(JSON.parse(text(readEvidenceRef(runtime, run.id, ref("submitted.json")))));
      const request = readRequiredTextEvidence(runtime, run.id, prepared.request);
      const received = readFileSync(join(dirname(binary), "durable-history-prompt"), "utf8");
      return {
        request,
        exact:
          request === received &&
          prepared.runId === run.id &&
          prepared.triggeringRunEventId === started.id &&
          submitted.runId === run.id &&
          submitted.promptId === promptId &&
          submitted.preparedSha256 === preparedRef.sha256 &&
          submitted.status === "CONFIRMED",
      };
    };
    const unified = (p: string, before: string, after: string): string => {
      const a = before.split("\n");
      const b = after.split("\n");
      if (a.at(-1) === "") a.pop();
      if (b.at(-1) === "") b.pop();
      return `--- a/${p}\n+++ b/${p}\n@@ -1,${a.length} +1,${b.length} @@\n` +
        a.map((line) => `-${line}\n`).join("") + b.map((line) => `+${line}\n`).join("");
    };
    writeBatch([
      { tag: "AGENT_MESSAGE_FINAL", text: "readiness proposal rationale", evidence: [] },
      {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: r3Path,
        role: "R3",
        authorityLayer: null,
        baseSha256: sha256Text(old),
        unifiedDiff: unified(r3Path, old, review),
        rationale: "readiness approval fixture proposal",
        supersedesProposalEventId: null,
      },
    ]);
    const first = await startFixtureStageRun(runtime, repositoryRoot, getWorkItem(runtime, work.id), "R3");
    await Promise.all([...runtime.stageTurnTasks.values()]);
    await waitForExecutionDrains(runtime);
    const firstCapture = captured(first);
    const firstEvents = listRunEvents(runtime, first.id);
    const proposed = firstEvents.find((event) => event.event.tag === "ARTIFACT_PROPOSAL_CREATED");
    if (proposed === undefined) throw new TypeError("controlled R3 did not propose own output");
    const { adoptArtifactProposalUnlocked } = await import("../src/daemon/proposal-publication.ts");
    const outcome = appendRunEvent(runtime, first.id, {
      tag: "STAGE_OUTCOME_PROPOSED",
      completion: StageCompletionSchema.parse({ stage: "R3", outcome: scenario.verdict }),
    });
    const decision = appendRunEvent(runtime, first.id, {
      tag: "STAGE_DECISION_RECORDED",
      owningStage: "R3",
      decision: {
        tag: "ACCEPT",
        outcomeEventId: outcome.id,
        target: { tag: "PROPOSAL", proposalEventId: proposed.id },
      },
    });
    const adopted = await adoptArtifactProposalUnlocked(runtime, proposed.id, false, decision.id);
    const adoptedEvents = listRunEvents(runtime, first.id);
    writeBatch([
      { tag: "AGENT_MESSAGE_FINAL", text: "readiness completion rationale for the exact selected decision input", evidence: [] },
      {
        tag: "STAGE_COMPLETED",
        completion: StageCompletionSchema.parse({ stage: "R3", outcome: scenario.verdict }),
        artifactRefIds: [adopted.id],
      },
    ]);
    // Readiness acceptance has the same internal conformance entitlement as
    // every earlier stage; the public linked Start is only a recovery action.
    const second = await startAcceptedConformanceRun(runtime, decision.id);
    await Promise.all([...runtime.stageTurnTasks.values()]);
    await waitForExecutionDrains(runtime);
    const secondCapture = captured(second);
    const final = getRun(runtime, second.id);
    const events = listRunEvents(runtime, second.id);
    const conformance = events.find((event) => event.event.tag === "CONFORMANCE_PASSED");
    const completion = events.find((event) => event.event.tag === "STAGE_COMPLETED");
    const afterStage = getWorkItem(runtime, work.id).stage;
    let signoff: unknown = null;
    let refusal: string | null = null;
    let isolated: Array<{
      id: string; baseHead: string; original: Record<string, string>;
      initial: number[]; partial: number[] | null; passed: number[];
      paths: string[]; otherUnchanged: boolean;
    }> = [];
    if (scenario.verdict === "READY_FOR_SIGNOFF" && afterStage === "AWAITING_SIGNOFF") {
      const { computeSignoffPackage, canonicalTasksForApproval } = await import("../src/daemon/approval-authority.ts");
      // Sign-off rematerializes conformed outputs from the committed baseline;
      // commit the fixture's signed upstream and adopted R3 bytes first.
      for (const args of [["add", "-A"], ["commit", "-qm", "F02 signed upstream and R3"]]) {
        if (spawnSync("git", args, { cwd: repositoryRoot }).status !== 0)
          throw new TypeError("F02 fixture sign-off commit failed");
      }
      const prepared = await computeSignoffPackage(runtime, work.id);
      const approval = await signOffWorkItem(runtime, work.id, prepared.packageHash, "fixture-reviewer");
      const actual = await canonicalTasksForApproval(runtime, approval);
      signoff = {
        baseline: approval.baselineCommit,
        plan: prepared.taskBlock,
        r3: prepared.r3.sha256,
        tasks: actual.map((t) => ({
          id: t.planTaskId,
          scope: t.scope,
          changeSurface: t.changeSurface,
          gateIds: t.gateIds,
          acceptanceRefs: t.acceptanceRefs,
          authorityRefs: t.authorityRefs,
          concernIds: t.concernIds,
        })),
      };
      const manifest = await loadValidatedProjectManifest(repositoryRoot);
      for (const task of actual) {
        const checkout = join(scenario.checkouts, task.planTaskId);
        await createFreshCheckout(repositoryRoot, checkout, approval.baselineCommit);
        const baseHead = await resolveHeadCommit(checkout);
        const original = Object.fromEntries(
          ["src/target.ts", "src/second.ts"].map((p) => [p, readFileSync(join(checkout, p), "utf8")]),
        );
        const gate = (id: string): number => {
          const definition = manifest.verification[id];
          if (definition === undefined || !["test", "test-a", "test-b", "test-joint"].includes(id))
            throw new TypeError("F02 fixture unbounded gate");
          return spawnSync(definition.argv[0]!, definition.argv.slice(1), {
            cwd: join(checkout, definition.cwd),
          }).status === 0 ? 0 : 1;
        };
        const local = task.gateIds.filter((id) => id !== "test");
        const initial = local.map(gate);
        let partial: number[] | null = null;
        for (const [index, path] of task.changeSurface.entries()) {
          writeFileSync(join(checkout, path), "fixed\n");
          if (index === 0 && task.changeSurface.length > 1) partial = local.map(gate);
        }
        const passed = task.gateIds.map(gate);
        const candidate = await captureCandidate(checkout);
        isolated.push({
          id: task.planTaskId,
          baseHead,
          original,
          initial,
          partial,
          passed,
          paths: [...candidate.changedPaths],
          otherUnchanged: ["src/target.ts", "src/second.ts"]
            .filter((p) => !task.changeSurface.includes(p))
            .every((p) => readFileSync(join(checkout, p), "utf8") === original[p]),
        });
      }
    } else {
      try {
        await (await import("../src/daemon/approval-authority.ts")).computeSignoffPackage(runtime, work.id);
      } catch (error) {
        refusal = message(error);
      }
    }
    const continued = events.find((event) => event.event.tag === "STAGE_STARTED");
    const adoptionRequested = adoptedEvents.find(
      (event) => event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
    );
    const disposition = adoptedEvents.find(
      (event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED",
    );
    json({
      block: admitSignedTaskBlockForSchema("change-v2", parseSignedTaskBlockFromPlan(planBytes)),
      planBound: planRef?.sha256 === sha256(planBytes),
      design: readFileSync(join(repositoryRoot, workItemDocumentPath("docs/order/work-items", work.id, "DESIGN")), "utf8"),
      before,
      after: upstreamBytes(),
      firstCapture,
      secondCapture,
      adopted: adopted.sha256,
      reviewHash: sha256Text(review),
      proposalTarget: proposed.event.tag === "ARTIFACT_PROPOSAL_CREATED" ? proposed.event.targetPath : null,
      r3Path,
      firstStatus: getRun(runtime, first.id).status,
      continuedFromRunId:
        continued?.event.tag === "STAGE_STARTED" ? continued.event.continuedFromRunId ?? null : null,
      firstRunId: first.id,
      adoptionRequestProposalEventId:
        adoptionRequested?.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"
          ? adoptionRequested.event.proposalEventId : null,
      dispositionProposalEventId:
        disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
          ? disposition.event.proposalEventId : null,
      dispositionAdoptedArtifactRefId:
        disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
          ? disposition.event.adoptedArtifactRefId : null,
      status: final.status,
      afterStage,
      completion: completion?.event.tag === "STAGE_COMPLETED" ? completion.event.completion : null,
      conformanceOutput:
        conformance?.event.tag === "CONFORMANCE_PASSED" ? conformance.event.outputArtifactRefIds : [],
      adoptedId: adopted.id,
      signoff,
      refusal,
      isolated,
      approvalCount: loadApprovalsForWorkItem(database, work.id).length,
    });
  } finally {
    database.close();
  }
};


/** Exact legacy-v1 upstream evidence for Readiness/Approval consumer tests.
 * These historical conformance facts are the same admitted fixture records
 * formerly constructed separately for every variant; current-v2 productive
 * upstream turns continue to use the real provider-based F02 setup. */
const seedReadinessStage = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: "R1" | "R2" | "DESIGN" | "PLAN",
  artifact: Awaited<ReturnType<typeof currentFileArtifact>>,
  baseline: Run["baselineCommit"],
): Promise<void> => {
  const state = await resolveStageContextState(runtime, getWorkItem(runtime, workItem.id), stage, true, artifact);
  if (state.staleStage !== null) throw new TypeError(`readiness upstream stale at ${stage}`);
  const id = newRunId();
  insertRun(runtime, {
    id,
    workItemId: workItem.id,
    executionTaskId: null,
    stage,
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status: "COMPLETED",
    attempt: 1,
    baselineCommit: baseline,
    contextHash: state.context.contextHash,
    providerSessionId: null,
    terminalClassification: null,
    startedAt: "2026-11-11T04:00:00.000Z",
    endedAt: "2026-11-11T04:00:00.000Z",
  });
  withTransaction(runtime.database, () => {
    for (const dependency of state.context.artifacts) {
      if (dependency.id !== artifact.id) storeArtifactDependency(runtime.database, artifact.id, dependency.id);
    }
    appendRunEvent(runtime, id, { tag: "STAGE_STARTED", stage, mode: "INTERACTIVE", contextHash: state.context.contextHash });
    appendRunEvent(runtime, id, {
      tag: "STAGE_COMPLETED",
      completion: StageCompletionSchema.parse({ stage, outcome: stage === "R1" ? "CONFIRMED" : "ACCEPTED" }),
      artifactRefIds: [artifact.id],
    });
    appendRunEvent(runtime, id, {
      tag: "CONFORMANCE_PASSED",
      stage,
      outputArtifactRefIds: [artifact.id],
      contextHash: state.context.contextHash,
      evidence: [],
    });
  });
};

let readinessPrefix: Readonly<{
  repositoryRoot: string;
  stateRoot: string;
  snapshotRoot: string;
  workItemId: WorkItem["id"];
}> | null = null;

/** Snapshot one closed, genuine legacy-v1 R1/R2/DESIGN history. Copy all Git
 * metadata, config, persisted authority and SQLite namespace per case with
 * copy-on-write file copies; neither a runtime nor a writable inode is shared.
 * PLAN/R3 remain individually produced for every refusal and positive variant. */
const restoreReadinessPrefix = async (
  repositoryRoot: string,
  stateRoot: string,
): Promise<WorkItem["id"]> => {
  if (readinessPrefix === null) {
    const database = openOrderDatabase(stateRoot);
    const strictConfig = registerStrictFixtureState(stateRoot, repositoryRoot);
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, strictConfig);
    let workItemId: WorkItem["id"];
    try {
      const work = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", fixturePlanText());
      const baseline = await resolveHeadCommit(repositoryRoot);
      for (const stage of ["R1", "R2", "DESIGN"] as const) {
        const path = workItemDocumentPath("docs/order/work-items", work.id, stage);
        mkdirSync(dirname(join(repositoryRoot, path)), { recursive: true });
        writeFileSync(join(repositoryRoot, path), readFileSync(join(repositoryRoot, stagePathsV1[stage])));
        const artifact = await currentFileArtifact(runtime, getWorkItem(runtime, work.id), path, stage, null);
        await seedReadinessStage(runtime, work, stage, artifact, baseline);
      }
      if (getWorkItem(runtime, work.id).stage !== "AWAITING_SIGNOFF")
        throw new TypeError("readiness shared prefix changed its WorkItem owner");
      workItemId = work.id;
      await stopCoordinatorScheduler(runtime);
    } finally {
      database.close();
    }
    const snapshotRoot = join(dirname(repositoryRoot), "readiness-prefix");
    if (existsSync(snapshotRoot)) throw new TypeError("readiness prefix already exists outside suite custody");
    mkdirSync(snapshotRoot);
    cpSync(repositoryRoot, join(snapshotRoot, "repository"), {
      recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true,
    });
    cpSync(stateRoot, join(snapshotRoot, "state"), {
      recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true,
    });
    readinessPrefix = { repositoryRoot, stateRoot, snapshotRoot, workItemId };
  }
  const snapshot = readinessPrefix;
  if (snapshot.repositoryRoot !== repositoryRoot || snapshot.stateRoot !== stateRoot)
    throw new TypeError("readiness snapshot is foreign to this suite root");
  rmSync(repositoryRoot, { recursive: true, force: true });
  rmSync(stateRoot, { recursive: true, force: true });
  cpSync(join(snapshot.snapshotRoot, "repository"), repositoryRoot, {
    recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true,
  });
  cpSync(join(snapshot.snapshotRoot, "state"), stateRoot, {
    recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true,
  });
  const original = statSync(join(snapshot.snapshotRoot, "repository", ".git", "index"));
  const copied = statSync(join(repositoryRoot, ".git", "index"));
  if (original.dev === copied.dev && original.ino === copied.ino)
    throw new TypeError("readiness writable Git index aliases immutable prefix");
  return snapshot.workItemId;
};

const readinessApprovalScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const config = parseJson<{
    stage: "PLAN" | "R3";
    finalPlan: string;
    finalR3: string;
    outcome: "ACCEPTED" | "READY_FOR_SIGNOFF";
    humanDecision?: boolean;
    changeSelection?: boolean;
    foreignCapture?: boolean;
    wrongRoleCompletion?: boolean;
    staleTargetAfterStart?: boolean;
    stalePlanAfterStart?: boolean;
  }>(requireArg(args, 3));
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
  process.env.PONTIVUS_ORDER_OPENCODE_MODEL = "opencode/glm-5.3-flash-free";
  // All pre-PLAN facts were produced once with their original legacy-v1
  // conformance identities, and every case opens a clean disk-only copy.
  const workItemId = await restoreReadinessPrefix(repositoryRoot, stateRoot);
  const database = openOrderDatabase(stateRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, readOrderConfig(stateRoot));
  const { readAgentInstructionsState, writeAgentInstructionsExpected } =
    await import("../src/shell/agent-instructions-config.ts");
  const { readStageConformanceFeedback } = await import("../src/daemon/stage-feedback.ts");
  try {
    const workItem = getWorkItem(runtime, workItemId);
    const baseline = await resolveHeadCommit(repositoryRoot);
    const canonicalPath = (stage: string) => workItemDocumentPath("docs/order/work-items", workItem.id, stage as "R1");
    const canonical: Record<string, { id: string }> = {};
    for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"] as const) {
      const dest = canonicalPath(stage);
      mkdirSync(dirname(join(repositoryRoot, dest)), { recursive: true });
      if (stage === "PLAN" && config.stage === "R3")
        writeFileSync(join(repositoryRoot, dest), config.finalPlan);
      else if (stage === "PLAN" || stage === "R3")
        writeFileSync(join(repositoryRoot, dest), readFileSync(join(repositoryRoot, stagePathsV1[stage])));
      canonical[stage] = await currentFileArtifact(runtime, getWorkItem(runtime, workItem.id), dest, stage, null);
    }
    // The scenario-specific PLAN material remains an independently admitted
    // legacy upstream conformance; no R3 decision or evidence is snapshotted.
    const plan = canonical.PLAN;
    if (plan === undefined) throw new TypeError("readiness PLAN input is missing");
    await seedReadinessStage(runtime, workItem, "PLAN", plan as Awaited<ReturnType<typeof currentFileArtifact>>, baseline);
    updateWorkItemLifecycle(database, workItem.id, { stage: config.stage, status: "ACTIVE", outcome: null });
    const targetPath = canonicalPath(config.stage);
    const oldText = readFileSync(join(repositoryRoot, targetPath), "utf8");
    const newText = config.stage === "PLAN" ? config.finalPlan : config.finalR3;
    if (oldText === newText) throw new TypeError("readiness fixture proposal patch is empty");
    const unified = (p: string, before: string, after: string): string => {
      const a = before.split("\n");
      const b = after.split("\n");
      if (a.at(-1) === "") a.pop();
      if (b.at(-1) === "") b.pop();
      return `--- a/${p}\n+++ b/${p}\n@@ -1,${a.length} +1,${b.length} @@\n` +
        a.map((line) => `-${line}\n`).join("") + b.map((line) => `+${line}\n`).join("");
    };
    const providerRoot = dirname(binary);
    const outputsPath = join(providerRoot, "ordered-outputs.json");
    const writeBatch = (batch: RunEventPayload[]) =>
      writeFileSync(outputsPath, JSON.stringify([JSON.stringify(batch)]));
    const writeBatches = (batches: RunEventPayload[][]) =>
      writeFileSync(outputsPath, JSON.stringify(batches.map((b) => JSON.stringify(b))));
    const proposalBatch: RunEventPayload[] = [
      { tag: "AGENT_MESSAGE_FINAL", text: "readiness proposal rationale", evidence: [] },
      {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath,
        role: config.stage,
        authorityLayer: null,
        baseSha256: sha256Text(oldText),
        unifiedDiff: unified(targetPath, oldText, newText),
        rationale: "readiness approval fixture proposal",
        supersedesProposalEventId: null,
      },
    ];
    const waitTurns = () => Promise.all([...runtime.stageTurnTasks.values()]);
    let first;
    let capturedAnswer: { id: string; text: string } | null = null;
    if (config.humanDecision) {
      writeBatches([
        [
          {
            tag: "HUMAN_INPUT_REQUESTED",
            category: "AUTHORITY_DECISION",
            question: "Which exact adopted upstream conformance governs readiness?",
          },
        ],
        proposalBatch,
      ]);
      first = await startRecoveredStageRun(runtime, getWorkItem(runtime, workItem.id), config.stage);
      await waitTurns();
      const request = listRunEvents(runtime, first.id).find(
        (event) => event.event.tag === "HUMAN_INPUT_REQUESTED",
      );
      if (request === undefined) throw new TypeError("readiness fixture human decision was not requested");
      const submitted = await submitRunInput(
        runtime,
        first.id,
        "Use the exact adopted upstream task block.",
        request.id,
      );
      capturedAnswer = { id: submitted.id, text: "Use the exact adopted upstream task block." };
      await waitTurns();
    } else {
      writeBatch(proposalBatch);
      first = await startRecoveredStageRun(runtime, getWorkItem(runtime, workItem.id), config.stage);
      await waitTurns();
    }
    let selectionChanged = false;
    if (config.changeSelection) {
      const initial = readAgentInstructionsState(runtime.stateRoot);
      const editedConfig = writeAgentInstructionsExpected(runtime.stateRoot, initial.sha256, {
        ...initial.configuration,
        prompts: initial.configuration.prompts.map((prompt) =>
          prompt.id === (config.stage === "PLAN" ? "plan" : "r3")
            ? { ...prompt, markdown: `${prompt.markdown}\nChanged current selection marker.\n` }
            : prompt,
        ),
      });
      if (editedConfig === null) throw new TypeError("readiness fixture selection change was not admitted");
      selectionChanged = editedConfig.sha256 !== initial.sha256;
    }
    const firstEvents = listRunEvents(runtime, first.id);
    const proposed = firstEvents.find((event) => event.event.tag === "ARTIFACT_PROPOSAL_CREATED");
    if (proposed === undefined) throw new TypeError("readiness turn 1 emitted no proposal");
    const { adoptArtifactProposalUnlocked } = await import("../src/daemon/proposal-publication.ts");
    const outcome = appendRunEvent(runtime, first.id, {
      tag: "STAGE_OUTCOME_PROPOSED",
      completion: StageCompletionSchema.parse({ stage: config.stage, outcome: config.outcome }),
    });
    const decision = appendRunEvent(runtime, first.id, {
      tag: "STAGE_DECISION_RECORDED",
      owningStage: config.stage,
      decision: {
        tag: "ACCEPT",
        outcomeEventId: outcome.id,
        target: { tag: "PROPOSAL", proposalEventId: proposed.id },
      },
    });
    const adopted = await adoptArtifactProposalUnlocked(runtime, proposed.id, false, decision.id);
    if (config.foreignCapture) {
      appendRunEvent(runtime, first.id, {
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: "event_00000000-0000-4000-8000-000000000000",
        text: "fabricated foreign readiness answer",
      });
    }
    const completionArtifactId = config.wrongRoleCompletion
      ? (await currentFileArtifact(
          runtime,
          getWorkItem(runtime, workItem.id),
          canonicalPath("PLAN"),
          "PLAN",
          null,
        )).id
      : adopted.id;
    writeBatch([
      {
        tag: "AGENT_MESSAGE_FINAL",
        text: "readiness completion rationale for the exact selected decision input",
        evidence: [],
      },
      {
        tag: "STAGE_COMPLETED",
        completion: StageCompletionSchema.parse({ stage: config.stage, outcome: config.outcome }),
        artifactRefIds: [completionArtifactId],
      },
    ]);
    if (config.staleTargetAfterStart)
      writeFileSync(join(providerRoot, "readiness-gate"), "gate");
    let second = null;
    let startError: string | null = null;
    try {
      // The retained ACCEPT/adoption obliges one initial internal conformance
      // turn. Public Continue is reserved for exact terminal linked recovery,
      // not for consuming the first human decision.
      second = await startAcceptedConformanceRun(runtime, decision.id);
    } catch (error) {
      startError = message(error);
    }
    let final = null;
    let events: readonly RunEvent[] = [];
    let conformance = null;
    let conformanceEvent: Extract<RunEventPayload, { tag: "CONFORMANCE_FAILED" }> | null = null;
    let conformed = null;
    let completed = null;
    let productive = null;
    let firstConformance = null;
    if (second !== null) {
      if (config.stalePlanAfterStart)
        writeFileSync(join(repositoryRoot, canonicalPath("PLAN")), "# displaced upstream PLAN material\n");
      if (config.staleTargetAfterStart) {
        const started = join(providerRoot, "readiness-prompt-started");
        for (let attempt = 0; attempt < 3000 && !existsSync(started); attempt += 1)
          await Bun.sleep(10);
        if (!existsSync(started)) throw new TypeError("readiness gated completion prompt did not start");
        writeFileSync(join(repositoryRoot, targetPath), "# defective R3 output after adoption\n");
        writeFileSync(join(providerRoot, "readiness-release"), "release");
      }
      await waitTurns();
      await waitForExecutionDrains(runtime);
      final = getRun(runtime, second.id);
      events = listRunEvents(runtime, second.id);
      conformance = events.find((event) => event.event.tag === "CONFORMANCE_FAILED");
      conformanceEvent =
        conformance?.event.tag === "CONFORMANCE_FAILED" ? conformance.event : null;
      conformed = events.find((event) => event.event.tag === "CONFORMANCE_PASSED");
      completed = events.find((event) => event.event.tag === "STAGE_COMPLETED");
      productive = events.find((event) => event.event.tag === "PRODUCTIVE_INVOCATION_FAILED");
      firstConformance = conformed !== undefined
        ? readStageConformanceFeedback(runtime, final, conformed)
        : null;
    }
    json({
      firstStatus: getRun(runtime, first.id).status,
      startError,
      status: final?.status ?? null,
      classification: final?.terminalClassification ?? null,
      stage: getWorkItem(runtime, workItem.id).stage,
      conformance: conformanceEvent
        ? {
            stage: conformanceEvent.stage,
            defectiveLayer: conformanceEvent.defectiveLayer,
            summary: conformanceEvent.summary,
          }
        : null,
      conformed: conformed !== undefined && conformed !== null,
      completed: completed?.event.tag === "STAGE_COMPLETED" ? completed.event.completion : null,
      productive: productive?.event.tag === "PRODUCTIVE_INVOCATION_FAILED"
        ? { classification: productive.event.classification, detail: productive.event.detail }
        : null,
      providerFailed: events.filter((event) => event.event.tag === "PROVIDER_FAILED").length,
      providerDetail: null,
      adoptedSha: adopted.sha256,
      planAfterSha: sha256(readFileSync(join(repositoryRoot, canonicalPath("PLAN")))),
      firstTags: firstEvents.map((event) => event.event.tag),
      secondTags: events.map((event) => event.event.tag),
      capturedAnswer,
      feedbackIds: firstConformance?.map((event) => event.id) ?? [],
      rationale: (() => {
        const finalMessage = events.find((event) => event.event.tag === "AGENT_MESSAGE_FINAL");
        return finalMessage?.event.tag === "AGENT_MESSAGE_FINAL" ? finalMessage.event.text : null;
      })(),
      selectionChanged,
    });
  } finally {
    database.close();
  }
};

const fixturePlanText = (): string => {
  const plan = vacuousCurrentV2Plan;
  return plan.replace('"tasks":[]', '"tasks":[{"id":"T1","objective":"fixture","dependsOn":[],"scope":["src/target.ts"],"exclusions":[],"acceptanceRefs":[],"changeSurface":["src/target.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["shell"]}]');
};

/**
 * S-UAT-04 exact root fence at the real daemon projection. This runs in the
 * Bun child because it opens SQLite and the strict binding reader; the Node
 * parent only asserts the canonical facts printed here.
 */
const sUat04RootFenceScenario = async (args: ScenarioArgs): Promise<void> => {
  const alphaRoot = requireArg(args, 0);
  const betaRoot = requireArg(args, 1);
  const stateRoot = requireArg(args, 2);
  const alphaRefs = requireArg(args, 3);
  const betaRefs = requireArg(args, 4);
  const [alphaManifest, betaManifest] = await Promise.all([
    loadValidatedProjectManifest(alphaRoot),
    loadValidatedProjectManifest(betaRoot),
  ]);
  const v5 = OrderConfigV5Schema.parse({
    version: 5,
    repositoryRoots: [alphaRoot, betaRoot],
    projectReferences: [
      { projectId: "alpha", repositoryRoot: alphaRoot, referenceRoots: [alphaRefs] },
      { projectId: "beta", repositoryRoot: betaRoot, referenceRoots: [betaRefs] },
    ],
  });
  const alpha = v5.projectReferences[0]!;
  const beta = v5.projectReferences[1]!;
  const database = openOrderDatabase(stateRoot);
  try {
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, v5);
    const shipped = JSON.parse(
      readFileSync("resources/agent-instructions.json", "utf8"),
    ) as {
      skills: unknown[];
      prompts: unknown[];
      assignments: {
        kind: string; stage: string; role: string; qa: boolean; promptId: string;
      }[];
    };
    const builderKey = { kind: "CHANGE", stage: "EXECUTION", role: "BUILDER", qa: false } as const;
    const builderAssignment = shipped.assignments.find(
      (assignment) =>
        assignment.kind === builderKey.kind &&
        assignment.stage === builderKey.stage &&
        assignment.role === builderKey.role &&
        assignment.qa === builderKey.qa,
    );
    if (builderAssignment === undefined) throw new TypeError("S-UAT-04 fixture lost its builder assignment");
    const alphaModel = { providerID: "opencode", id: "alpha-only-model" } as const;
    const betaModel = { providerID: "opencode", id: "beta-only-model" } as const;
    const alphaPrompt = "# Alpha step prompt\n\nOnly Project alpha uses this step text.\n";
    const alphaSkill = "# Alpha engineering\n\nOnly Project alpha uses this method.\n";
    const v3 = AgentInstructionsConfigV3Schema.parse({
      version: 3,
      skills: shipped.skills,
      prompts: shipped.prompts,
      assignments: shipped.assignments,
      projectSettings: [
        {
          projectId: alpha.projectId,
          repositoryRoot: alpha.repositoryRoot,
          defaultModel: alphaModel,
          assignmentOverrides: [],
          assignmentModels: [{ ...builderKey, model: alphaModel }],
          promptOverrides: [{ id: builderAssignment.promptId, markdown: alphaPrompt }],
          skillOverrides: [{ id: "engineering", markdown: alphaSkill }],
        },
        {
          projectId: beta.projectId,
          repositoryRoot: beta.repositoryRoot,
          defaultModel: betaModel,
          assignmentOverrides: [],
          assignmentModels: [{ ...builderKey, model: betaModel }],
          promptOverrides: [],
          skillOverrides: [],
        },
      ],
    });
    const sha256Text = (text: string) =>
      Sha256Schema.parse(`sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`);
    const methodFor = (project: Readonly<{ projectId: string; repositoryRoot: string }>) =>
      selectProjectEffectiveMethod({
        config: v3,
        projectId: ProjectIdSchema.parse(project.projectId),
        repositoryRoot: AbsoluteDirectoryPathSchema.parse(project.repositoryRoot),
        ...builderKey,
        concernIds: [],
        sha256Text,
      });

    const alphaReadiness = projectInstructionModelReadiness(runtime, v3, alpha);
    const betaReadiness = projectInstructionModelReadiness(runtime, v3, beta);
    const alphaModels = [alphaReadiness.configuredDefault, ...alphaReadiness.assignments.map((a) => a.selectedModel)];
    const betaModels = [betaReadiness.configuredDefault, ...betaReadiness.assignments.map((a) => a.selectedModel)];
    const alphaMethod = methodFor(alpha);
    const betaMethod = methodFor(beta);
    const alphaSkillBytes = alphaMethod.method.skills.find((skill) => skill.id === "engineering")!;
    const betaSkillBytes = betaMethod.method.skills.find((skill) => skill.id === "engineering")!;

    const foreignAlpha = { projectId: alpha.projectId, repositoryRoot: betaRoot };
    const foreignBeta = { projectId: beta.projectId, repositoryRoot: alphaRoot };
    const refuses = (fn: () => unknown): boolean => {
      try {
        fn();
        return false;
      } catch (error) {
        return error instanceof TypeError && "orderCode" in error &&
          error.orderCode === "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION";
      }
    };

    json({
      manifestIds: [alphaManifest.projectId, betaManifest.projectId],
      alphaDefault: alphaReadiness.configuredDefault?.id ?? null,
      betaDefault: betaReadiness.configuredDefault?.id ?? null,
      alphaHasAlphaOnly: alphaModels.some((m) => m?.id === "alpha-only-model"),
      alphaHasBetaOnly: alphaModels.some((m) => m?.id === "beta-only-model"),
      betaHasBetaOnly: betaModels.some((m) => m?.id === "beta-only-model"),
      betaHasAlphaOnly: betaModels.some((m) => m?.id === "alpha-only-model"),
      alphaMethodModel: alphaMethod.method.model?.id ?? null,
      betaMethodModel: betaMethod.method.model?.id ?? null,
      alphaMethodPrompt: alphaMethod.method.prompt.markdown,
      betaMethodPrompt: betaMethod.method.prompt.markdown,
      alphaSkillMarkdown: alphaSkillBytes.markdown,
      betaSkillMarkdown: betaSkillBytes.markdown,
      skillShaDiffers: alphaSkillBytes.sha256 !== betaSkillBytes.sha256,
      alphaRefs: alpha.referenceRoots,
      betaRefs: beta.referenceRoots,
      fenceProjectionAlpha: refuses(() => projectInstructionModelReadiness(runtime, v3, foreignAlpha)),
      fenceProjectionBeta: refuses(() => projectInstructionModelReadiness(runtime, v3, foreignBeta)),
      fenceExactSettings: refuses(() => exactProjectSettings(v3, alpha.projectId, betaRoot)),
      fenceSelectorAlpha: refuses(() => methodFor(foreignAlpha)),
      fenceSelectorBeta: refuses(() => methodFor(foreignBeta)),
    });
  } finally {
    await closeOrderDatabase(stateRoot, database);
  }
};

/* ------------------------------------------------------------------------- *
 * Scenario dispatch. The name is a finite literal set, never free-form code.
 * ------------------------------------------------------------------------- */
type Scenario = (args: ScenarioArgs) => Promise<void>;
const scenarios: Readonly<Record<string, Scenario>> = {
  "committed-signoff": committedSignoffScenario,
  "plan-proposal-adopt": planProposalAdoptScenario,
  "signoff-once": signoffOnceScenario,
  "criterion": criterionScenario,
  "stale-signoff": staleSignoffScenario,
  "approval-freshness": approvalFreshnessScenario,
  "exact-approval-tasks": exactApprovalTasksScenario,
  "context-hash": contextHashScenario,
  "concern-pattern": concernPatternScenario,
  "signed-context": signedContextScenario,
  "order-ranges": orderRangesScenario,
  "v3-range": v3RangeScenario,
  "intent-recovery": intentRecoveryScenario,
  "competing-proposals": competingProposalsScenario,
  "intent-partial-stage": intentPartialStageScenario,
  "plan-proposal-reject": planProposalRejectScenario,
  "plan-proposal-eligibility": planProposalEligibilityScenario,
  "plan-proposal-recovery": planProposalRecoveryScenario,
  "baseline-tree": baselineTreeScenario,
  "manifest-precedence": manifestPrecedenceScenario,
  "authority-pin": authorityPinScenario,
  "catalog-template": catalogTemplateScenario,
  "producing-authority": producingAuthorityScenario,
  "governance-proposal": governanceProposalScenario,
  "retained-binding": retainedBindingScenario,
  "retained-legacy-role": retainedLegacyRoleScenario,
  "retained-stage-chain": retainedStageChainScenario,
  "s-uat-04-root-fence": sUat04RootFenceScenario,
  "feedback-settlement": feedbackSettlementScenario,
  "r2-clarification-provider": r2ClarificationProviderScenario,
  "feedback-prompt": feedbackPromptScenario,
  "running-source-drift": runningSourceDriftScenario,
  "f02-mandatory": f02MandatoryScenario,
  "f02-review": f02ReviewScenario,
  "readiness-approval": readinessApprovalScenario,
};

const main = async (): Promise<void> => {
  const name = process.argv[2];
  if (name === undefined) throw new TypeError("usage: daemon-authority-scenarios.ts <scenario> [...args]");
  const scenario = scenarios[name];
  if (scenario === undefined) throw new TypeError(`unknown daemon authority scenario: ${name}`);
  await scenario(process.argv.slice(3));
};

void serveScenarios(main).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
