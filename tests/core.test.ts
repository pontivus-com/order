import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { orderVersion } from "../src/version.ts";

import {
  ApprovalSchema,
  CandidateReviewEventSchema,
  CandidateReviewEventIdSchema,
  CandidateMembersSchema,
  RunEventIdSchema,
  QaReanalysisCommandSchema,
  ArtifactRefSchema,
  EvidencePathSchema,
  evidenceRefsInPayload,
  ExecutionTaskSchema,
  OrderHttpErrorSchema,
  OrderConfigV5Schema,
  AgentInstructionsConfigV3Schema,
  IsoDateTimeSchema,
  ProjectManifestSchema,
  RepositoryPathSchema,
  RepositoryPatternSchema,
  RunEventPayloadSchema,
  RunEventSchema,
  RunSchema,
  StageDecisionCommandSchema,
  StageDecisionSchema,
  SignedTaskBlockSchema,
  WorkItemSchema,
  WorkItemIdSchema,
  WorkItemSourceDiagnosticCodeSchema,
  WorkItemSourceDiagnosticSchema,
  WorkItemSourceReconciliationSchema,
  type ApprovalId,
  type CandidateReviewEventPayload,
  artifactProposalMatchesAdmittedTuple,
  qaAssessmentsAreAdmitted,
  type AdmittedArtifactProposalTuple,
  type ArtifactRef,
  type ArtifactRefId,
  type ExecutionTask,
  type ExecutionTaskId,
  type Run,
  type RunEvent,
  type RunEventId,
  type Sha256,
  type StageDecision,
  type WorkItem,
} from "../src/core/contracts.ts";
// Historical v1-v4 config grammar lives only in the stopped installer codec.
// This suite uses it solely as an opaque converter input, never as a
// productive/default schema.
import { OrderConfigSchema } from "../src/installer/legacy-codecs.ts";
import {
  buildApprovalPackageProjection,
  canonicalApprovalPackageJson,
  canonicalJson,
  canonicalUtf8,
  compareArtifactSemanticIdentity,
  executionTaskRuns,
  isIsoDateTime,
  normalizeRepositoryPath,
  uniqueSortedRepositoryPaths,
} from "../src/core/canonical.ts";
import {
  approvalMaterialIsFresh,
  canonicalAbsolutePathIsWithinRoot,
  conformanceEventMatchesRun,
  evaluateStageConformance,
  invalidatedArtifactIds,
  permanentAuthorityProposalIsAdmitted,
  permanentAuthorityProposalLayerIsAdmitted,
  projectAuthorityForLayers,
  resolveApplicableArtifactIds,
  resolveConcernIds,
  resolveProjectAuthority,
  resolveAuthorityRefClosure,
  resolveSourceAwareAuthorityRefs,
  selectSignedAuthorityMember,
} from "../src/core/governance.ts";
import {
  artifactReturnOwner,
  evaluateStageCompletion,
  routeApprovalStale,
  routeValidationFailure,
  signoffPackageIsAdmitted,
  transitionWorkItem,
  type WorkItemTransitionCause,
} from "../src/core/lifecycle.ts";
import {
  admitCurrentAcceptanceIdentity,
  admitHeldAcceptanceIdentity,
  candidateFindingDispositions,
  candidateFindingReviewStates,
  candidateMembershipCanonicalJson,
  candidateReviewProofMatchesHistory,
  candidateSubmissionEvents,
  deriveAcceptanceDecision,
  reconstructCandidateRounds,
  verifyCandidateRoundHashes,
} from "../src/core/candidate-verification.ts";
import {
  admittedTerminalR1Artifact,
  authorityReturnIsAdmitted,
  currentProposedStageDecision,
  stageDecisionInputForCurrent,
  deriveProposalDecision,
  durableDecisionCompletionIsAdmitted,
  nonExecutionResumeIsAdmitted,
  ordinaryStageStartIsAdmitted,
  selectAdmittedStartCommand,
  selectAdmittedAuthorityReconciliation,
  selectAdmittedSourceReconciliation,
  proposalDecisionMatchesPhase,
  proposalEligibilityMatchesCreated,
  proposalSupersessionIsAdmitted,
  stageAcceptanceIsCurrent,
  stageInputIsAdmitted,
  stagePredecessorInteractionIsAdmitted,
  stageProposalDecisionIsCurrent,
  stageProviderBatchRejectionCode,
  stageRecoveryStartIsAdmitted,
  stageRunCancellationIsAdmitted,
  stageRunInputIsAdmitted,
  stageRunInputRefusal,
  stageRunInteraction,
  stageReturnIsAdmitted,
  stageDecisionIsAdmitted,
  stageEntryHead,
  stageEntryProjectionReady,
  type StageDecisionInput,
  unfinishedAcceptedStageDecision,
  validateStageProviderTurn,
} from "../src/core/stage-admission.ts";
import {
  artifactHasCurrentStageConformance,
  deriveCurrentAttention,
  deriveExecutionOwner,
  deriveMaterialPresentationState,
  deriveObservationCoherence,
  deriveReachedStages,
  deriveRecoveryDisposition,
  deriveValidationBoundary,
  deriveWorkflowRail,
  materialCurrentnessForStage,
  normalizeMaterialCurrentness,
  reachStateForStage,
  terminalExecutionFailureEvent,
} from "../src/core/workflow-observation.ts";
import {
  allowedR1CompletionsForSchema,
  authorityDispositionOwnerRefs,
  classifyExistingWorkItemSource,
  defaultSchemaForKind,
  duplicateWorkItemSourceIds,
  linkedRemediationIsAllowed,
  parseWorkItemSourceMarkdown,
  recomposeWorkItemSourceBody,
  renderWorkItemSourceMarkdown,
  rewriteWorkItemSourceTitle,
  stageTemplateForSchema,
  stageDocumentAuthorityRefs,
  unresolvedConcernIdsForProject,
  validateStageDocumentStructure,
  workItemArchiveMarkerPath,
  workItemDocumentPath,
  workItemKindForSchema,
  workItemSchemaCatalog,
} from "../src/core/work-item-source.ts";
import {
  admitSignedTaskBlockForSchema,
  aggregateTaskCompletion,
  builderCheckpointRequestForTurn,
  decideOperationalRecovery,
  dependencyIsSatisfied,
  executionCapacityAvailable,
  executionTaskActionIsAdmitted,
  executionAggregateIsBlocked,
  executionBlockerResolved,
  entitledExecutionContinuation,
  executionRecoveryBudgetIsExhausted,
  executionResumeIsAllowed,
  executionTaskIsEligible,
  materializeExecutionTasks,
  parseSignedTaskBlockFromPlan,
  providerEventIsAdmitted,
  providerEventJsonSchemaTextForRole,
  qaReviewAssessmentsAreAdmitted,
  remediatorProviderTags,
  reviewerProviderTags,
  semanticRepairIsAllowed,
  stageProviderTags,
  builderProviderTags,
} from "../src/core/execution.ts";
import { buildOrderConfig } from "../src/shell/config.ts";
import {
  buildProjectScopedFixtures,
  registerDaemonCleanup,
  tempDir,
} from "./daemon-support.ts";

registerDaemonCleanup();

const uuidA = "11111111-1111-4111-8111-111111111111";
const uuidB = "22222222-2222-4222-8222-222222222222";
const uuidC = "33333333-3333-4333-8333-333333333333";
const uuidD = "44444444-4444-4444-8444-444444444444";
const commitA = "a".repeat(40);
const commitB = "b".repeat(40);
const hashA = `sha256:${"a".repeat(64)}` as Sha256;
const hashB = `sha256:${"b".repeat(64)}` as Sha256;
const hashC = `sha256:${"c".repeat(64)}` as Sha256;

const artifact = (
  idSuffix: string,
  repositoryPath: string,
  role: ArtifactRef["role"],
  authorityLayer: ArtifactRef["authorityLayer"],
  sha256: Sha256,
  gitCommit = commitA,
): ArtifactRef =>
  ArtifactRefSchema.parse({
    id: `artifact_${idSuffix}`,
    workItemId: `work_${uuidA}`,
    repositoryPath,
    role,
    authorityLayer,
    sha256,
    gitCommit,
  });

const baseWorkItem = (): WorkItem =>
  WorkItemSchema.parse({
    id: `work_${uuidA}`,
    projectId: "order",
    repositoryRoot: "/repo",
    title: "Test",
    origin: "test",
    schemaId: "change-v1",
    sourcePath: `work_${uuidA}.md`,
    sourceSha256: hashA,
    derivedFromWorkItemId: null,
    stage: "R1",
    status: "ACTIVE",
    outcome: null,
    concernIds: ["core"],
    createdAt: "2026-11-11T03:30:00.000Z",
  });

const baseTask = (
  id: string,
  state: ExecutionTask["state"],
  dependsOn: readonly string[] = [],
): ExecutionTask => ({
  id: id as ExecutionTaskId,
  approvalId: `approval_${uuidA}` as ApprovalId,
  planTaskId: id,
  objective: "",
  dependsOn: dependsOn as readonly ExecutionTaskId[],
  scope: ["src/**"],
  exclusions: [],
  acceptanceRefs: [],
  changeSurface: ["src/core/contracts.ts"],
  gateIds: ["test"],
  authorityRefs: [],
  concernIds: ["core"],
  state,
});

const baseRun = (overrides: Partial<Run> = {}): Run =>
  RunSchema.parse({
    id: `run_${uuidA}`,
    workItemId: `work_${uuidA}`,
    executionTaskId: `task_${uuidA}`,
    stage: "EXECUTION",
    mode: "UNATTENDED",
    role: "BUILDER",
    triggerEventId: null,
    status: "RUNNING",
    attempt: 1,
    baselineCommit: commitA,
    contextHash: hashA,
    providerSessionId: null,
    terminalClassification: null,
    startedAt: "2026-11-11T03:30:00.000Z",
    endedAt: null,
    ...overrides,
  });

describe("productive configuration policy", () => {
  it("keeps configuration strict and path containment component-safe", () => {
    expect(OrderConfigSchema.safeParse({
      version: 4,
      model: { providerID: "opencode", id: "glm-5.3-flash-free" },
      repositoryRoots: ["/home/test/projects"],
      referenceRoots: [],
    }).success).toBe(true);
    expect(OrderConfigSchema.safeParse({
      version: 4,
      model: null,
      repositoryRoots: [],
      referenceRoots: [],
    }).success).toBe(true);
    expect(OrderConfigSchema.safeParse({
      version: 2,
      model: { providerID: "opencode", id: "glm-5.3-flash-free" },
      repositoryRoots: ["/home/test/projects"],
      referenceRoots: [],
      workItemRoot: "/home/test/work-items",
    }).success).toBe(false);
    expect(
      canonicalAbsolutePathIsWithinRoot(
        "/home/test/projects/repository",
        "/home/test/projects",
      ),
    ).toBe(true);
    expect(
      canonicalAbsolutePathIsWithinRoot(
        "/home/test/projects-escape/repository",
        "/home/test/projects",
      ),
    ).toBe(false);
    expect(canonicalAbsolutePathIsWithinRoot("/anything", "/")).toBe(true);
  });

  it("accepts only strict v5 Project-root-fenced config and v3 Project workflow state", () => {
    const rootA = tempDir("order-core-v5-root-a-");
    const rootB = tempDir("order-core-v5-root-b-");
    const fixtures = buildProjectScopedFixtures({
      repositoryRootA: rootA,
      repositoryRootB: rootB,
    });

    // Productive v5 is exactly two registered roots, each fenced to its own
    // Project; there is no installation-global model or reference root.
    expect(fixtures.orderConfig.version).toBe(5);
    expect(OrderConfigV5Schema.safeParse(fixtures.orderConfig).success).toBe(true);
    expect(fixtures.orderConfig.projectReferences.map((reference) => reference.projectId))
      .toEqual([fixtures.projectAId, fixtures.projectBId]);
    expect(fixtures.orderConfig).not.toHaveProperty("model");
    expect(fixtures.orderConfig).not.toHaveProperty("referenceRoots");

    // A v4 global-model config is retained only as legacy evidence; the
    // productive v5 schema refuses it and refuses an added global field.
    expect(OrderConfigV5Schema.safeParse({
      version: 4,
      model: fixtures.modelA,
      repositoryRoots: [rootA],
      referenceRoots: [],
    }).success).toBe(false);
    expect(OrderConfigV5Schema.safeParse({ ...fixtures.orderConfig, model: fixtures.modelA }).success)
      .toBe(false);
    expect(OrderConfigV5Schema.safeParse({ ...fixtures.orderConfig, referenceRoots: [] }).success)
      .toBe(false);

    // A Project grant cannot name an unregistered repository root.
    expect(() => buildOrderConfig([rootA], [{
      projectId: fixtures.projectBId,
      repositoryRoot: rootB,
      referenceRoots: [],
    }])).toThrow(/not a configured repository/);

    // Saved v3 state keeps two independent Project method/model rows with no
    // global modelSelection; no choice for A leaks into B.
    expect(AgentInstructionsConfigV3Schema.safeParse(fixtures.instructions).success).toBe(true);
    expect(fixtures.instructions).not.toHaveProperty("modelSelection");
    expect(fixtures.instructions.projectSettings.map((settings) => settings.projectId))
      .toEqual([fixtures.projectAId, fixtures.projectBId]);
    const settingsA = fixtures.instructions.projectSettings[0]!;
    const settingsB = fixtures.instructions.projectSettings[1]!;
    expect(settingsA.defaultModel).toEqual(fixtures.modelA);
    expect(settingsB.defaultModel).toEqual(fixtures.modelB);
    expect(settingsA.promptOverrides[0]?.markdown).toBe(fixtures.methodMarkdownA);
    expect(settingsB.promptOverrides[0]?.markdown).toBe(fixtures.methodMarkdownB);
  });
});

describe("canonical scalar and strict ingress contracts", () => {
  it("accepts only canonical repository literal paths and keeps patterns distinct", () => {
    expect(RepositoryPathSchema.safeParse("src/core/contracts.ts").success).toBe(true);
    expect(RepositoryPathSchema.safeParse(".").success).toBe(true);
    expect(RepositoryPathSchema.safeParse("src/**").success).toBe(false);
    expect(RepositoryPathSchema.safeParse("src/../x.ts").success).toBe(false);
    expect(RepositoryPathSchema.safeParse("src/./x.ts").success).toBe(false);
    expect(RepositoryPathSchema.safeParse("/src/x.ts").success).toBe(false);
    expect(RepositoryPatternSchema.safeParse("src/**/*.ts").success).toBe(true);
    expect(() => normalizeRepositoryPath("src/**")).toThrow();
  });

  it("rewrites only the canonical WorkItem H1 and derives the archive marker path", () => {
    const id = `work_${uuidA}`;
    const metadata = {
      formatVersion: 1 as const,
      id,
      projectId: "order",
      concernIds: ["core"],
      schemaId: "change-v1" as const,
    };
    const original = renderWorkItemSourceMarkdown(metadata, "Original title")
      .replace("## Current context\n", "## Current context\n# Nested heading remains\n");
    const rewritten = rewriteWorkItemSourceTitle(original, "Renamed title");
    expect(rewritten).toContain("# Renamed title\n");
    expect(rewritten).toContain("# Nested heading remains\n");
    expect(rewritten.replace("# Renamed title", "# Original title")).toBe(original);
    expect(workItemArchiveMarkerPath("docs/order/work-items", id))
      .toBe(`docs/order/work-items/${id}/.order-archived`);
  });

  it("derives deterministic repository-native WorkItem document paths", () => {
    const id = `work_${uuidA}`;
    expect(workItemDocumentPath("docs/order/work-items", id, "SOURCE"))
      .toBe(`docs/order/work-items/${id}/work-request.md`);
    expect(workItemDocumentPath("docs/order/work-items", id, "R1"))
      .toBe(`docs/order/work-items/${id}/research.md`);
    expect(workItemDocumentPath(".context/order", id, "R3"))
      .toBe(`.context/order/${id}/readiness-review.md`);
  });

  it("enforces canonical EvidencePath ambiguity rules", () => {
    expect(EvidencePathSchema.safeParse("candidate/patch.diff").success).toBe(true);
    expect(EvidencePathSchema.safeParse("../patch.diff").success).toBe(false);
    expect(EvidencePathSchema.safeParse("a\\b").success).toBe(false);
    expect(EvidencePathSchema.safeParse("").success).toBe(false);
  });

  it("accepts only exact canonical IsoDateTime values", () => {
    expect(isIsoDateTime("2026-11-11T03:30:00.000Z")).toBe(true);
    for (const value of [
      "2026-11-11T03:30:00Z",
      "2026-11-11t03:30:00.000z",
      "2026-11-11T10:30:00.000+07:00",
      "2026-02-30T03:30:00.000Z",
      "+002026-11-11T03:30:00.000Z",
    ]) {
      expect(IsoDateTimeSchema.safeParse(value).success, value).toBe(false);
    }
  });

  it("rejects unknown canonical object keys", () => {
    const value = { ...baseWorkItem(), invented: true };
    expect(WorkItemSchema.safeParse(value).success).toBe(false);
  });

  it("U2-P10-STRICT-INGRESS", () => {
    const workItemId = `work_${uuidA}`;
    const sourcePath = `docs/order/work-items/${workItemId}/work-request.md`;
    const ordinary = {
      projectId: "order",
      path: null,
      workItemId: null,
      code: "INVALID_SOURCE",
      detail: "source is invalid",
    } as const;
    expect(WorkItemSourceDiagnosticCodeSchema.safeParse("SOURCE_SETTLEMENT_REQUIRED").success)
      .toBe(true);
    expect(WorkItemSourceDiagnosticCodeSchema.safeParse("UNKNOWN_SOURCE_CODE").success)
      .toBe(false);
    expect(WorkItemSourceDiagnosticSchema.safeParse(ordinary).success).toBe(true);

    const settlement = {
      projectId: "order",
      path: sourcePath,
      workItemId,
      code: "SOURCE_SETTLEMENT_REQUIRED",
      detail: "source settlement is uncertain",
    } as const;
    expect(WorkItemSourceDiagnosticSchema.safeParse(settlement).success).toBe(true);
    expect(WorkItemSourceDiagnosticSchema.safeParse({ ...ordinary, unexpected: true }).success)
      .toBe(false);
    expect(WorkItemSourceDiagnosticSchema.safeParse({ ...settlement, path: null }).success)
      .toBe(false);
    expect(WorkItemSourceDiagnosticSchema.safeParse({ ...settlement, workItemId: null }).success)
      .toBe(false);

    const ordinaryReconciliation = {
      registered: [workItemId],
      updated: [],
      unchanged: [],
      diagnostics: [ordinary],
    } as const;
    expect(WorkItemSourceReconciliationSchema.safeParse(ordinaryReconciliation).success)
      .toBe(true);
    expect(WorkItemSourceReconciliationSchema.safeParse({
      ...ordinaryReconciliation,
      diagnostics: [settlement],
    }).success).toBe(false);

    const sourceConflict = {
      code: "WORK_ITEM_SOURCE_CONFLICT",
      message: "source settlement is required",
      sourceDiagnostic: settlement,
      staleAuthorityOwner: null,
    } as const;
    expect(OrderHttpErrorSchema.safeParse(sourceConflict).success).toBe(true);
    expect(OrderHttpErrorSchema.safeParse({
      ...sourceConflict,
      code: "CURRENT_STATE_CONFLICT",
    }).success).toBe(false);
    expect(OrderHttpErrorSchema.safeParse({ ...sourceConflict, unexpected: true }).success)
      .toBe(false);
    expect(OrderHttpErrorSchema.safeParse({
      ...sourceConflict,
      staleAuthorityOwner: "R1",
    }).success).toBe(false);
  });

  it("enforces WorkItem complete/status and outcome invariants without inventing non-empty string rules", () => {
    expect(
      WorkItemSchema.safeParse({
        ...baseWorkItem(),
        repositoryRoot: "",
        title: "",
        origin: "",
      }).success,
    ).toBe(true);
    expect(
      WorkItemSchema.safeParse({
        ...baseWorkItem(),
        stage: "COMPLETE",
        status: "ACTIVE",
      }).success,
    ).toBe(false);
    expect(
      WorkItemSchema.safeParse({
        ...baseWorkItem(),
        outcome: "DUPLICATE",
      }).success,
    ).toBe(false);
    expect(
      WorkItemSchema.safeParse({
        ...baseWorkItem(),
        stage: "COMPLETE",
        status: "COMPLETE",
        outcome: null,
      }).success,
    ).toBe(true);
  });

  it("enforces Run role/trigger/status invariants without requiring terminalClassification for pre-signoff completion", () => {
    expect(
      RunSchema.safeParse({
        ...baseRun(),
        id: `run_${uuidB}`,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        status: "COMPLETED",
        endedAt: "2026-11-11T03:31:00.000Z",
      }).success,
    ).toBe(true);
    expect(
      RunSchema.safeParse({
        ...baseRun(),
        role: "REVIEWER",
        triggerEventId: null,
      }).success,
    ).toBe(false);
    expect(
      RunSchema.safeParse({
        ...baseRun(),
        status: "WAITING_FOR_INPUT",
      }).success,
    ).toBe(false);
    expect(
      RunSchema.safeParse({
        ...baseRun(),
        terminalClassification: "PROVIDER_FAILURE",
      }).success,
    ).toBe(false);
  });

  it("enforces RunEvent sequence and event-specific invariants", () => {
    expect(
      RunEventSchema.safeParse({
        id: `event_${uuidA}`,
        runId: `run_${uuidA}`,
        sequence: 0,
        occurredAt: "2026-11-11T03:30:00.000Z",
        event: { tag: "REVIEW_PASSED", evidence: [] },
      }).success,
    ).toBe(false);

    const proposal = {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: "docs/r1.md",
      baseSha256: null,
      role: "R1",
      authorityLayer: "P1",
      unifiedDiff: "--- /dev/null\n+++ b/docs/r1.md\n@@ -0,0 +1 @@\n+# R1\n",
      rationale: "Create R1",
    } as const;
    // Retained historical CREATED (no supersedesProposalEventId) stays readable
    // as inspection history; the current encoding names its exact predecessor.
    expect(RunEventPayloadSchema.safeParse(proposal).success).toBe(true);
    expect(RunEventPayloadSchema.safeParse({
      ...proposal,
      supersedesProposalEventId: null,
    }).success).toBe(true);
    expect(RunEventPayloadSchema.safeParse({
      ...proposal,
      supersedesProposalEventId: `event_${uuidB}`,
    }).success).toBe(true);
    expect(
      RunEventPayloadSchema.safeParse({
        ...proposal,
        unifiedDiff: proposal.unifiedDiff.slice(0, -1),
      }).success,
    ).toBe(false);

    expect(RunEventPayloadSchema.safeParse({
      tag: "STAGE_OUTCOME_PROPOSED",
      completion: { stage: "R1", outcome: "CONFIRMED" },
    }).success).toBe(true);
    const acceptedOutcome = {
      tag: "ACCEPT" as const,
      outcomeEventId: `event_${uuidA}` as RunEventId,
      target: { tag: "PROPOSAL" as const, proposalEventId: `event_${uuidB}` as RunEventId },
    };
    expect(StageDecisionSchema.safeParse(acceptedOutcome).success).toBe(true);
    expect(StageDecisionSchema.safeParse({
      tag: "RETURN", returnTo: "R1", reason: "Reanalyze the request",
    }).success).toBe(true);
    expect(StageDecisionSchema.safeParse({ tag: "ACCEPT", outcomeEventId: acceptedOutcome.outcomeEventId }).success)
      .toBe(false);
    expect(StageDecisionSchema.safeParse({ ...acceptedOutcome, target: { tag: "PROPOSAL" } }).success)
      .toBe(false);
    expect(RunEventPayloadSchema.safeParse({
      tag: "STAGE_DECISION_RECORDED",
      owningStage: "R1",
      decision: acceptedOutcome,
    }).success).toBe(true);
    expect(StageDecisionCommandSchema.safeParse({
      expectedStage: "R1",
      expectedRunId: `run_${uuidA}`,
      expectedRunEventSequence: 4,
      decision: acceptedOutcome,
    }).success).toBe(true);
    expect(StageDecisionCommandSchema.safeParse({
      expectedStage: "R1",
      expectedRunId: `run_${uuidA}`,
      expectedRunEventSequence: 4,
      decision: acceptedOutcome,
      invented: true,
    }).success).toBe(false);

    expect(
      RunEventPayloadSchema.safeParse({
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: `event_${uuidA}`,
        disposition: "ADOPTED",
        adoptedArtifactRefId: null,
      }).success,
    ).toBe(false);

    const historicalReviewPass = {
      tag: "REVIEW_PASSED",
      evidence: [],
    } as const;
    expect(RunEventPayloadSchema.safeParse(historicalReviewPass).success).toBe(true);
    expect(providerEventIsAdmitted("REVIEWER", historicalReviewPass)).toBe(false);

    const currentReviewPass = {
      tag: "REVIEW_PASSED",
      minimumChange: "MINIMUM_SUFFICIENT",
      minimumChangeSummary: null,
      evidence: [],
    } as const;
    expect(RunEventPayloadSchema.safeParse(currentReviewPass).success).toBe(true);
    expect(providerEventIsAdmitted("REVIEWER", currentReviewPass)).toBe(true);
    expect(
      RunEventPayloadSchema.safeParse({
        tag: "REVIEW_PASSED",
        minimumChange: "CHANGE_BLOAT",
        minimumChangeSummary: null,
        evidence: [],
      }).success,
    ).toBe(false);
    expect(
      RunEventPayloadSchema.safeParse({
        tag: "REVIEW_PASSED",
        minimumChange: "CHANGE_BLOAT",
        minimumChangeSummary: "src/extra.ts is removable",
        evidence: [],
      }).success,
    ).toBe(true);

    expect(
      RunEventPayloadSchema.safeParse({
        tag: "VALIDATION_FAILED",
        stage: "V1",
        classification: "PRECONDITION_FAILED",
        summary: "",
        evidence: [],
      }).success,
    ).toBe(false);

    expect(
      RunEventPayloadSchema.safeParse({
        tag: "VALIDATION_FAILED",
        stage: "V3",
        classification: "TEST_FAILURE",
        summary: "",
        evidence: [],
      }).success,
    ).toBe(true);

    expect(
      RunEventPayloadSchema.safeParse({
        tag: "PRODUCTIVE_INVOCATION_FAILED",
        classification: "PRECONDITION_FAILED",
        detail: "repository instruction closure failed",
        evidence: [],
      }).success,
    ).toBe(true);
    expect(
      RunEventPayloadSchema.safeParse({
        tag: "PRODUCTIVE_INVOCATION_FAILED",
        classification: "ENVIRONMENT_BLOCKED",
        detail: "configured model is unavailable",
        evidence: [],
      }).success,
    ).toBe(true);
    expect(
      RunEventPayloadSchema.safeParse({
        tag: "PRODUCTIVE_INVOCATION_FAILED",
        classification: "PROVIDER_FAILURE",
        detail: "wrong taxonomy",
        evidence: [],
      }).success,
    ).toBe(false);
    expect(
      RunEventPayloadSchema.safeParse({
        tag: "PRODUCTIVE_INVOCATION_FAILED",
        classification: "PRECONDITION_FAILED",
        detail: "",
        evidence: [],
      }).success,
    ).toBe(false);

    expect(
      RunEventPayloadSchema.safeParse({
        tag: "AGENT_ACTIVITY_RECORDED",
        category: "READING",
        summary: "Reading lifecycle state",
        resource: "src/core/lifecycle.ts",
      }).success,
    ).toBe(true);
    expect(
      RunEventPayloadSchema.safeParse({
        tag: "AGENT_ACTIVITY_RECORDED",
        category: "READING",
        summary: "",
        resource: null,
      }).success,
    ).toBe(false);
    expect(
      RunEventPayloadSchema.safeParse({
        tag: "AGENT_ACTIVITY_RECORDED",
        category: "READING",
        summary: "x".repeat(161),
        resource: null,
      }).success,
    ).toBe(false);

    expect(
      RunEventPayloadSchema.safeParse({
        tag: "CANDIDATE_STATE_RECORDED",
        patch: { relativePath: "candidate.patch", sha256: hashA, mediaType: "text/x-diff" },
        changedPaths: ["b.ts", "a.ts"],
      }).success,
    ).toBe(false);
  });

  it("U2-DEC06-PROPOSAL-ROLE-LAYER-LIFECYCLE", () => {
    const emptyFileHash =
      `sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` as Sha256;
    const proposal = (baseSha256: Sha256 | null) => ({
      tag: "ARTIFACT_PROPOSAL_CREATED" as const,
      targetPath: "docs/requirements.md",
      baseSha256,
      role: "GOVERNANCE" as const,
      authorityLayer: "P3" as const,
      unifiedDiff:
        "--- a/docs/requirements.md\n+++ b/docs/requirements.md\n@@ -1 +1 @@\n-old\n+new\n",
      rationale: "exact correlated tuple",
    });
    // The persisted decoder accepts an absent base and an empty-file base alike.
    expect(RunEventPayloadSchema.safeParse(proposal(null)).success).toBe(true);
    expect(RunEventPayloadSchema.safeParse(proposal(emptyFileHash)).success).toBe(true);
    // A null authority layer still parses but is never admitted at any stage.
    const nullLayer = { ...proposal(null), authorityLayer: null };
    expect(RunEventPayloadSchema.safeParse(nullLayer).success).toBe(true);
    expect(
      permanentAuthorityProposalLayerIsAdmitted("R2", {
        role: nullLayer.role,
        authorityLayer: nullLayer.authorityLayer,
      }),
    ).toBe(false);
    // All five stage tuples with exact role/layer membership; non-GOVERNANCE
    // role and every unlisted layer refuse without schema coercion.
    const stages = ["R1", "R2", "DESIGN", "PLAN", "R3"] as const;
    const layers = ["P1", "P2", "P3", "P4", "P5", "P6"] as const;
    for (const stage of stages) {
      for (const layer of layers) {
        const admitted =
          (stage === "R2" && (layer === "P2" || layer === "P3")) ||
          (stage === "DESIGN" &&
            (layer === "P4" || layer === "P5" || layer === "P6"));
        expect(
          permanentAuthorityProposalLayerIsAdmitted(stage, {
            role: "GOVERNANCE",
            authorityLayer: layer,
          }),
        ).toBe(admitted);
      }
      expect(
        permanentAuthorityProposalLayerIsAdmitted(stage, {
          role: "R2",
          authorityLayer: "P2",
        }),
      ).toBe(false);
    }
    // Unknown role is refused by strict ingress, not normalized into GOVERNANCE.
    expect(
      RunEventPayloadSchema.safeParse({
        ...proposal(null),
        role: "NOT_A_ROLE",
      }).success,
    ).toBe(false);
    // The correlated-tuple producer accepts exactly one generated tuple and
    // refuses every role/layer/path/base substitution without normalization.
    const admitted: readonly AdmittedArtifactProposalTuple[] = [
      {
        role: "GOVERNANCE",
        authorityLayer: "P3",
        targetPath: "docs/requirements.md",
        baseSha256: null,
      },
    ];
    expect(artifactProposalMatchesAdmittedTuple(proposal(null), admitted)).toBe(true);
    expect(artifactProposalMatchesAdmittedTuple(proposal(emptyFileHash), admitted)).toBe(false);
    expect(
      artifactProposalMatchesAdmittedTuple(
        { ...proposal(null), authorityLayer: "P2" },
        admitted,
      ),
    ).toBe(false);
    expect(
      artifactProposalMatchesAdmittedTuple(
        { ...proposal(null), targetPath: "docs/product.md" },
        admitted,
      ),
    ).toBe(false);
    expect(
      artifactProposalMatchesAdmittedTuple(
        { ...proposal(null), role: "R2" },
        admitted,
      ),
    ).toBe(false);
  });

  it("U2-DEC06-PROPOSAL-ROLE-LAYER-GOVERNANCE", () => {
    const manifest = ProjectManifestSchema.parse({
      version: 1,
      projectId: "order",
      authority: {
        p1: ["AGENTS.md"],
        p2: ["docs/product.md"],
        p3: ["docs/requirements.md"],
        p4: ["docs/architecture.md"],
        p5: ["docs/qa.md"],
        p6: ["docs/plan.md"],
      },
      refs: {
        "P1-STRICT": "AGENTS.md",
        "P2-PRODUCT": "docs/product.md",
        "P3-REQ": "docs/requirements.md",
        "P4-CURRENT": "docs/architecture.md",
      },
      precedence: {},
      governance: { overrides: [], extensions: [], fitness: {} },
      verification: {
        architecture: {
          argv: ["node", "architecture.js"],
          timeoutSeconds: 10,
          inheritEnv: [],
          materialRefs: [],
        },
        test: {
          argv: ["node", "test.js"],
          timeoutSeconds: 10,
          inheritEnv: [],
          materialRefs: [],
        },
      },
    });
    const sources = {
      p1: ["AGENTS.md"],
      p2: ["docs/product.md"],
      p3: ["docs/requirements.md"],
      p4: ["docs/architecture.md"],
      p5: ["docs/qa.md"],
      p6: ["docs/plan.md"],
    } as const;
    const authority = resolveProjectAuthority(manifest, sources);
    // P2/P3 belong to R2, P4/P5/P6 to DESIGN.
    const stageFor = (layer: "P1" | "P2" | "P3" | "P4" | "P5" | "P6"): "R2" | "DESIGN" =>
      layer === "P2" || layer === "P3" ? "R2" : "DESIGN";
    const target = (role: "GOVERNANCE" | "R2", layer: "P1" | "P2" | "P3" | "P4" | "P5" | "P6", targetPath: string) =>
      permanentAuthorityProposalIsAdmitted(stageFor(layer), { role, authorityLayer: layer, targetPath }, authority);
    expect(target("GOVERNANCE", "P2", "docs/product.md")).toBe(true);
    expect(target("GOVERNANCE", "P3", "docs/requirements.md")).toBe(true);
    expect(target("GOVERNANCE", "P4", "docs/architecture.md")).toBe(true);
    expect(target("GOVERNANCE", "P5", "docs/qa.md")).toBe(true);
    expect(target("GOVERNANCE", "P6", "docs/plan.md")).toBe(true);
    // Cross-target, cross-layer, and Order-source (P1) targets refuse.
    expect(target("GOVERNANCE", "P2", "docs/requirements.md")).toBe(false);
    expect(target("GOVERNANCE", "P4", "docs/product.md")).toBe(false);
    expect(target("GOVERNANCE", "P1", "AGENTS.md")).toBe(false);
    expect(target("R2", "P2", "docs/product.md")).toBe(false);
    // The same correlated tuples gate the provider proposal projection: one
    // exact role/layer/path/base tuple is admitted, every cross substitution
    // and an Order-source (P1) tuple is refused at the shared pure owner.
    const tuples: readonly AdmittedArtifactProposalTuple[] = [
      { role: "GOVERNANCE", authorityLayer: "P2", targetPath: "docs/product.md", baseSha256: hashA },
      { role: "GOVERNANCE", authorityLayer: "P3", targetPath: "docs/requirements.md", baseSha256: hashA },
      { role: "GOVERNANCE", authorityLayer: "P4", targetPath: "docs/architecture.md", baseSha256: hashA },
      { role: "GOVERNANCE", authorityLayer: "P5", targetPath: "docs/qa.md", baseSha256: hashA },
      { role: "GOVERNANCE", authorityLayer: "P6", targetPath: "docs/plan.md", baseSha256: hashA },
    ];
    const created = (
      authorityLayer: "P1" | "P2" | "P3" | "P4" | "P5" | "P6",
      targetPath: string,
      baseSha256: Sha256,
    ) => ({
      tag: "ARTIFACT_PROPOSAL_CREATED" as const,
      targetPath,
      baseSha256,
      role: "GOVERNANCE" as const,
      authorityLayer,
      unifiedDiff:
        "--- a/docs/x.md\n+++ b/docs/x.md\n@@ -1 +1 @@\n-old\n+new\n",
      rationale: "correlated proposal",
    });
    expect(artifactProposalMatchesAdmittedTuple(created("P2", "docs/product.md", hashA), tuples)).toBe(true);
    expect(artifactProposalMatchesAdmittedTuple(created("P3", "docs/requirements.md", hashA), tuples)).toBe(true);
    expect(artifactProposalMatchesAdmittedTuple(created("P2", "docs/requirements.md", hashA), tuples)).toBe(false);
    expect(artifactProposalMatchesAdmittedTuple(created("P3", "docs/product.md", hashA), tuples)).toBe(false);
    expect(artifactProposalMatchesAdmittedTuple(created("P2", "docs/product.md", hashB), tuples)).toBe(false);
    expect(artifactProposalMatchesAdmittedTuple(created("P1", "AGENTS.md", hashA), tuples)).toBe(false);
  });
});

describe("signed task and manifest contracts", () => {
  const task = {
    id: "T1",
    objective: "Implement",
    dependsOn: [] as string[],
    scope: ["src/**"],
    exclusions: ["src/**/index.ts"],
    acceptanceRefs: ["FR-1"],
    changeSurface: ["src/core/contracts.ts"],
    gateIds: ["test"],
    authorityRefs: ["FR-1"],
    concernIds: ["core"],
  };

  it("rejects AGENTS.md changeSurface paths in signed and materialized task contracts", () => {
    for (const path of ["AGENTS.md", "nested/AGENTS.md"]) {
      expect(
        SignedTaskBlockSchema.safeParse({
          version: 1,
          tasks: [{ ...task, changeSurface: [path] }],
        }).success,
      ).toBe(false);
      expect(
        ExecutionTaskSchema.safeParse({
          ...baseTask("task_" + uuidA, "TODO"),
          changeSurface: [path],
        }).success,
      ).toBe(false);
    }

    expect(
      SignedTaskBlockSchema.safeParse({
        version: 1,
        tasks: [{ ...task, changeSurface: ["nested/AGENTS.md.bak"] }],
      }).success,
    ).toBe(true);
  });

  it("parses exactly one canonical order-tasks block from PLAN bytes", () => {
    const encoder = new TextEncoder();
    const valid = [
      "# Plan",
      "",
      "```order-tasks",
      JSON.stringify({ version: 1, tasks: [task] }),
      "```",
      "",
    ].join("\n");
    expect(parseSignedTaskBlockFromPlan(encoder.encode(valid))).toEqual({
      version: 1,
      tasks: [task],
    });
    expect(() =>
      parseSignedTaskBlockFromPlan(encoder.encode("# Plan\n"))
    ).toThrow(/exactly one order-tasks block/);
    expect(() =>
      parseSignedTaskBlockFromPlan(
        encoder.encode(valid + "\n" + valid),
      )
    ).toThrow(/exactly one order-tasks block/);
  });

  it("rejects duplicate, non-local and cyclic task dependencies", () => {
    expect(SignedTaskBlockSchema.safeParse({ version: 1, tasks: [task, task] }).success).toBe(false);
    expect(
      SignedTaskBlockSchema.safeParse({
        version: 1,
        tasks: [{ ...task, dependsOn: ["MISSING"] }],
      }).success,
    ).toBe(false);
    expect(
      SignedTaskBlockSchema.safeParse({
        version: 1,
        tasks: [
          { ...task, id: "T1", dependsOn: ["T2"] },
          { ...task, id: "T2", dependsOn: ["T1"] },
        ],
      }).success,
    ).toBe(false);
  });

  it("parses the canonical project manifest structure and rejects unknown keys", () => {
    const manifest = {
      version: 1,
      projectId: "example",
      authority: { p1: ["AGENTS.md"], p2: [], p3: [], p4: [], p5: [], p6: ["docs/contracts.md"] },
      refs: { "FR-1": "docs/contracts.md" },
      governance: {
        fitness: { "GW-P1-FCIS": ["architecture"], "GW-P1-DOC-CANONICALITY": ["architecture"] },
      },
      concerns: {
        core: { authority: ["docs/contracts.md"], paths: ["src/core/**"], gates: ["test"] },
      },
      verification: {
        architecture: {
          argv: ["node", "architecture.js"],
          timeoutSeconds: 10,
          inheritEnv: ["PATH"],
          materialRefs: [],
        },
        test: {
          argv: ["node", "test.js"],
          timeoutSeconds: 10,
          inheritEnv: ["PATH"],
          materialRefs: [],
        },
      },
    };
    const parsed = ProjectManifestSchema.parse(manifest);
    expect(parsed.workItems.root).toBe("docs/order/work-items");
    const overridden = ProjectManifestSchema.parse({
      ...manifest,
      workItems: { root: ".context/order" },
    });
    expect(overridden.workItems.root).toBe(".context/order");
    expect(ProjectManifestSchema.safeParse({
      ...manifest,
      workItems: { root: ".git/order" },
    }).success).toBe(false);
    expect(parsed.refs["FR-1"]).toBe("docs/contracts.md");
    expect(parsed.governance.fitness["GW-P1-FCIS"]).toEqual(["architecture"]);
    expect(parsed.governance.fitness["GW-P1-DOC-CANONICALITY"]).toEqual(["architecture"]);
    expect(parsed.verification.test?.cwd).toBe(".");
    expect(ProjectManifestSchema.safeParse({ ...manifest, invented: true }).success).toBe(false);
  });
});

describe("canonical JSON and deterministic projections", () => {
  it("sorts object keys recursively while preserving array order and primitive JSON escaping", () => {
    expect(canonicalJson({ z: 1, a: { d: 2, c: ["x", "\n"] } })).toBe(
      '{"a":{"c":["x","\\n"],"d":2},"z":1}',
    );
    expect(canonicalJson([2, 1])).toBe("[2,1]");
  });

  it("rejects non-finite, unsupported, cyclic, sparse and symbol-keyed values", () => {
    expect(() => canonicalJson(Number.NaN)).toThrow();
    expect(() => canonicalJson(BigInt(1))).toThrow();
    expect(() => canonicalJson(new Date())).toThrow();

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => canonicalJson(cyclic)).toThrow();

    const sparse = new Array(2);
    sparse[1] = "x";
    expect(() => canonicalJson(sparse)).toThrow();

    const symbol = Symbol("x");
    expect(() => canonicalJson({ [symbol]: "hidden", x: 1 })).toThrow();
    const symbolArray = ["x"] as unknown[] & { [key: symbol]: string };
    symbolArray[symbol] = "hidden";
    expect(() => canonicalJson(symbolArray)).toThrow();
  });

  it("encodes canonical text as exact UTF-8", () => {
    const value = { text: "ภาษาไทย" };
    expect([...canonicalUtf8(value)]).toEqual([...new TextEncoder().encode(canonicalJson(value))]);
  });

  it("sorts artifact identity by deterministic code-unit comparison", () => {
    const left = artifact(uuidA, "Z.ts", "PLAN", "P7", hashA);
    const right = artifact(uuidB, "a.ts", "R3", "P7", hashB);
    expect(compareArtifactSemanticIdentity(left, right)).toBeLessThan(0);
  });

  it("builds exact approval package projection and rejects duplicate semantic sources", () => {
    const plan = artifact(uuidA, "docs/plan.md", "PLAN", "P7", hashA);
    const r3 = artifact(uuidB, "docs/r3.md", "R3", null, hashB);
    const materialB = artifact(uuidC, "docs/z.md", "GOVERNANCE", "P1", hashC);
    const materialA = artifact(uuidD, "docs/a.md", "GOVERNANCE", "P1", hashB);

    const projection = buildApprovalPackageProjection({
      workItemId: `work_${uuidA}`,
      baselineCommit: commitA,
      sourceSha256: hashA,
      plan,
      r3,
      materialArtifacts: [materialB, materialA],
    });
    expect(projection.materialArtifacts.map((item) => item.repositoryPath)).toEqual([
      "docs/a.md",
      "docs/z.md",
    ]);
    expect(canonicalApprovalPackageJson({
      workItemId: `work_${uuidA}`,
      baselineCommit: commitA,
      sourceSha256: hashA,
      plan,
      r3,
      materialArtifacts: [materialB, materialA],
    })).toBe(canonicalJson(projection));

    expect(() =>
      buildApprovalPackageProjection({
        workItemId: `work_${uuidA}`,
        baselineCommit: commitA,
        sourceSha256: hashA,
        plan,
        r3,
        materialArtifacts: [
          materialA,
          artifact(uuidC, "docs/a.md", "GOVERNANCE", "P1", hashC),
        ],
      }),
    ).toThrow();
  });

  it("sorts and de-duplicates repository paths only at the semantic owner", () => {
    expect(uniqueSortedRepositoryPaths(["b.ts", "a.ts", "b.ts"])).toEqual(["a.ts", "b.ts"]);
  });
});

describe("functional lifecycle and execution policy", () => {
  it("U2-P01-STAGE-ADMISSION", () => {
    const run = RunSchema.parse({
      ...baseRun(),
      id: `run_${uuidB}`,
      executionTaskId: null,
      stage: "R2",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      terminalClassification: null,
      endedAt: null,
    });
    const started = RunEventSchema.parse({
      id: `event_${uuidA}`,
      runId: run.id,
      sequence: 1,
      occurredAt: "2026-11-11T03:30:00.000Z",
      event: {
        tag: "STAGE_STARTED",
        stage: "R2",
        mode: "INTERACTIVE",
        contextHash: hashA,
      },
    });
    expect(stageRunInteraction(run, [started])).toEqual({ tag: "PROCESSING" });
    expect(stageInputIsAdmitted({ tag: "PROCESSING" }, null)).toBe(false);

    const message = {
      tag: "AGENT_MESSAGE_FINAL" as const,
      text: "The current R2 decision is complete.",
      evidence: [],
    };
    const messageEvent = RunEventSchema.parse({
      id: `event_${uuidB}`,
      runId: run.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:30:01.000Z",
      event: message,
    });
    expect(stageProviderBatchRejectionCode(run, [started], [message])).toBe(null);
    expect(() => validateStageProviderTurn(run, [started], [message])).not.toThrow();
    expect(stageRunInteraction(run, [started, messageEvent])).toEqual({ tag: "OPEN" });
    expect(stageInputIsAdmitted({ tag: "OPEN" }, null)).toBe(true);

    const request = RunEventSchema.parse({
      id: `event_${uuidC}`,
      runId: run.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:30:01.000Z",
      event: {
        tag: "HUMAN_INPUT_REQUESTED",
        category: "AUTHORITY_DECISION",
        question: "Which authority should govern?",
      },
    });
    expect(stageInputIsAdmitted({ tag: "OPEN" }, request.id)).toBe(false);
    const waiting = RunSchema.parse({ ...run, status: "WAITING_FOR_INPUT" });
    const owner = WorkItemSchema.parse({ ...baseWorkItem(), stage: "R2" });
    expect(deriveObservationCoherence(owner, [run], [started, request], [])).toBe("CONVERGING");
    expect(deriveObservationCoherence(owner, [waiting], [started], [])).toBe("CONVERGING");
    expect(deriveObservationCoherence(owner, [waiting], [started, request], [])).toBe("COHERENT");
    expect(deriveObservationCoherence(owner, [run], [started], [])).toBe("COHERENT");
    expect(() => stageRunInteraction(run, [started, request])).toThrow(/cannot have unresolved required input/);
    expect(() => stageRunInteraction(waiting, [started])).toThrow(/requires one unresolved request/);
    const received = RunEventSchema.parse({
      id: `event_${uuidD}`,
      runId: run.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: { tag: "HUMAN_INPUT_RECEIVED", requestEventId: request.id, text: "Use project authority." },
    });
    expect(deriveObservationCoherence(owner, [waiting], [started, request, received], [])).toBe("CONVERGING");
    expect(deriveObservationCoherence(owner, [run], [started, request, received], [])).toBe("COHERENT");
    expect(stageRunInteraction(waiting, [started, request])).toEqual({
      tag: "REQUIRED_INPUT",
      requestEventId: request.id,
    });
    expect(stageInputIsAdmitted({ tag: "REQUIRED_INPUT", requestEventId: request.id }, request.id))
      .toBe(true);
    expect(stageInputIsAdmitted({ tag: "REQUIRED_INPUT", requestEventId: request.id }, started.id))
      .toBe(false);

    const completion = {
      tag: "STAGE_COMPLETED" as const,
      completion: { stage: "R2" as const, outcome: "ACCEPTED" as const },
      artifactRefIds: [],
    };
    const proposal = {
      tag: "ARTIFACT_PROPOSAL_CREATED" as const,
      targetPath: "docs/requirements.md",
      baseSha256: hashA,
      role: "GOVERNANCE" as const,
      authorityLayer: "P3" as const,
      unifiedDiff: "--- a/docs/requirements.md\n+++ b/docs/requirements.md\n@@ -1 +1 @@\n-old\n+new\n",
      rationale: "Persist the answered decision",
    };
    expect(stageProviderBatchRejectionCode(run, [started], [proposal, completion]))
      .toBe("PROPOSAL_WITH_CONTROL");
    expect(stageProviderBatchRejectionCode(run, [started], [])).toBe("EMPTY_BATCH");

    // CL-SD02: a draft is material, not a competing turn owner. A question and
    // a typed outcome proposal each coexist with one working draft.
    const workingDraft = {
      ...proposal,
      role: "R2" as const,
      authorityLayer: null,
      baseSha256: null,
      supersedesProposalEventId: null,
    };
    expect(stageProviderBatchRejectionCode(run, [started], [message, workingDraft])).toBe(null);
    expect(stageProviderBatchRejectionCode(run, [started], [request.event, workingDraft])).toBe(null);
    expect(() => validateStageProviderTurn(run, [started], [message, workingDraft, request.event]))
      .not.toThrow();
    expect(stageProviderBatchRejectionCode(run, [started], [message, workingDraft, completion]))
      .toBe("PROPOSAL_WITH_CONTROL");

    const typedOutcome = {
      tag: "STAGE_OUTCOME_PROPOSED" as const,
      completion: { stage: "R2" as const, outcome: "ACCEPTED" as const },
    };
    expect(providerEventIsAdmitted("STAGE", typedOutcome)).toBe(true);
    expect(providerEventIsAdmitted("BUILDER", typedOutcome)).toBe(false);
    expect(stageProviderBatchRejectionCode(run, [started], [message, workingDraft, typedOutcome]))
      .toBe(null);
    expect(() => validateStageProviderTurn(run, [started], [message, workingDraft, typedOutcome]))
      .not.toThrow();
    expect(stageProviderBatchRejectionCode(run, [started], [typedOutcome, request.event]))
      .toBe("MULTIPLE_CONTROLS");

    const answer = RunEventSchema.parse({
      id: `event_${uuidD}`,
      runId: run.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: {
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: request.id,
        text: "Use the canonical P3 owner.",
      },
    });
    const proposalEvent = RunEventSchema.parse({
      id: "event_55555555-5555-4555-8555-555555555555",
      runId: run.id,
      sequence: 4,
      occurredAt: "2026-11-11T03:30:03.000Z",
      event: proposal,
    });
    const adoption = RunEventSchema.parse({
      id: "event_66666666-6666-4666-8666-666666666666",
      runId: run.id,
      sequence: 5,
      occurredAt: "2026-11-11T03:30:04.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId: proposalEvent.id,
      },
    });
    const adopted = RunEventSchema.parse({
      id: "event_77777777-7777-4777-8777-777777777777",
      runId: run.id,
      sequence: 6,
      occurredAt: "2026-11-11T03:30:05.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: proposalEvent.id,
        disposition: "ADOPTED",
        adoptedArtifactRefId: `artifact_${uuidA}`,
      },
    });
    const continuation = RunEventSchema.parse({
      id: "event_88888888-8888-4888-8888-888888888888",
      runId: run.id,
      sequence: 7,
      occurredAt: "2026-11-11T03:30:06.000Z",
      event: {
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: null,
        text: "Continue after adoption.",
      },
    });
    const adoptedHistory = [started, request, answer, proposalEvent, adoption, adopted, continuation];
    expect(durableDecisionCompletionIsAdmitted(run, adoptedHistory)).toBe(false);
    expect(() => validateStageProviderTurn(run, adoptedHistory, [completion])).toThrow();
    expect(() => validateStageProviderTurn(run, adoptedHistory, [message, completion])).not.toThrow();

    // A typed outcome is nonterminal: only the exact human ACCEPT recorded in
    // the event stream can bind it, and later material/question/decision
    // invalidates that consent without fabricating a completion.
    const draftEvent = RunEventSchema.parse({
      id: "event_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      runId: run.id,
      sequence: 8,
      occurredAt: "2026-11-11T03:30:07.000Z",
      event: workingDraft,
    });
    const outcomeEvent = RunEventSchema.parse({
      id: "event_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      runId: run.id,
      sequence: 9,
      occurredAt: "2026-11-11T03:30:08.000Z",
      event: typedOutcome,
    });
    const accept: StageDecision = {
      tag: "ACCEPT",
      outcomeEventId: outcomeEvent.id,
      target: { tag: "PROPOSAL", proposalEventId: draftEvent.id },
    };
    const recorded = (id: string, sequence: number, decision: StageDecision): RunEvent =>
      RunEventSchema.parse({
        id, runId: run.id, sequence, occurredAt: "2026-11-11T03:30:09.000Z",
        event: { tag: "STAGE_DECISION_RECORDED", owningStage: "R2", decision },
      });
    const decisionEvent = recorded("event_cccccccc-cccc-4ccc-8ccc-cccccccccccc", 10, accept);
    const consentHistory = [started, draftEvent, outcomeEvent, decisionEvent];
    expect(stageAcceptanceIsCurrent(consentHistory, typedOutcome.completion)).toBe(true);
    expect(providerEventIsAdmitted("STAGE", decisionEvent.event)).toBe(false);
    expect(stageAcceptanceIsCurrent([started, draftEvent, outcomeEvent], typedOutcome.completion))
      .toBe(false);
    expect(stageAcceptanceIsCurrent(consentHistory, { stage: "R1", outcome: "CONFIRMED" }))
      .toBe(false);
    const changedConsent = recorded("event_dddddddd-dddd-4ddd-8ddd-dddddddddddd", 10, {
      ...accept, outcomeEventId: draftEvent.id,
    });
    expect(stageAcceptanceIsCurrent(
      [started, draftEvent, outcomeEvent, changedConsent], typedOutcome.completion,
    )).toBe(false);
    const laterDraft = { ...draftEvent, id: "event_eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", sequence: 11 };
    expect(stageAcceptanceIsCurrent([...consentHistory, laterDraft], typedOutcome.completion))
      .toBe(false);
    const laterQuestion = { ...request, id: "event_ffffffff-ffff-4fff-8fff-ffffffffffff", sequence: 12 };
    expect(stageAcceptanceIsCurrent([...consentHistory, laterQuestion], typedOutcome.completion))
      .toBe(false);
    const laterReturn = recorded("event_aaaaaaaa-bbbb-4aaa-8aaa-cccccccccccc", 11, {
      tag: "RETURN", returnTo: "R1", reason: "Reanalyze the request",
    });
    expect(stageAcceptanceIsCurrent([...consentHistory, laterReturn], typedOutcome.completion))
      .toBe(false);
    const laterAdoption = { ...adoption, id: "event_bbbbbbbb-cccc-4aaa-8aaa-dddddddddddd", sequence: 13 };
    expect(stageAcceptanceIsCurrent([...consentHistory, laterAdoption], typedOutcome.completion))
      .toBe(false);

    const wrongStageCompletion = {
      tag: "STAGE_COMPLETED" as const,
      completion: { stage: "R1" as const, outcome: "CONFIRMED" as const },
      artifactRefIds: [],
    };
    expect(stageProviderBatchRejectionCode(run, [started], [wrongStageCompletion]))
      .toBe("COMPLETION_STAGE_MISMATCH");
  });

  it("returns adopted R3 artifacts to R3 even when they are P7 material", () => {
    expect(artifactReturnOwner({
      role: "R3",
      authorityLayer: "P7",
    })).toBe("R3");
  });

  it("evaluates lifecycle completions without skipping owning stages", () => {
    expect(evaluateStageCompletion(
      baseWorkItem(),
      { stage: "R1", outcome: "CONFIRMED" },
      allowedR1CompletionsForSchema("change-v1"),
    )).toEqual({
      stage: "R2",
      status: "ACTIVE",
      outcome: null,
    });
    expect(evaluateStageCompletion(
      baseWorkItem(),
      { stage: "R1", outcome: "DUPLICATE" },
      allowedR1CompletionsForSchema("change-v1"),
    )).toEqual({
      stage: "COMPLETE",
      status: "COMPLETE",
      outcome: "DUPLICATE",
    });
    expect(evaluateStageCompletion(
      { ...baseWorkItem(), schemaId: "investigation-v1" },
      { stage: "R1", outcome: "INVESTIGATION_COMPLETE" },
      allowedR1CompletionsForSchema("investigation-v1"),
    )).toEqual({
      stage: "COMPLETE",
      status: "COMPLETE",
      outcome: "INVESTIGATION_COMPLETE",
    });
    expect(() => evaluateStageCompletion(
      { ...baseWorkItem(), schemaId: "audit-v1" },
      { stage: "R1", outcome: "CONFIRMED" },
      allowedR1CompletionsForSchema("audit-v1"),
    )).toThrow(/invalid for schema audit-v1/);
    expect(() =>
      evaluateStageCompletion(
        { ...baseWorkItem(), stage: "PLAN" },
        { stage: "R1", outcome: "CONFIRMED" },
        allowedR1CompletionsForSchema("change-v1"),
      ),
    ).toThrow();

    // CL-SD07: the coordinator CANDIDATE_VERIFIED cause is exact and distinct
    // from the QA hold/resume causes.
    const acceptance = WorkItemSchema.parse({
      ...baseWorkItem(), stage: "AWAITING_ACCEPTANCE", status: "ACTIVE", outcome: null,
    });
    expect(transitionWorkItem(acceptance, { tag: "CANDIDATE_VERIFIED" })).toEqual({
      stage: "COMPLETE", status: "COMPLETE", outcome: "CANDIDATE_DONE",
    });
    expect(transitionWorkItem(acceptance, { tag: "QA_VERIFICATION_HELD" })).toEqual({
      stage: "AWAITING_ACCEPTANCE", status: "BLOCKED", outcome: null,
    });
    const held = WorkItemSchema.parse({ ...acceptance, status: "BLOCKED" });
    expect(transitionWorkItem(held, { tag: "QA_VERIFICATION_RESUMED" })).toEqual({
      stage: "AWAITING_ACCEPTANCE", status: "ACTIVE", outcome: null,
    });
    expect(transitionWorkItem(held, { tag: "EXECUTION_RETURN", owner: "PLAN" })).toEqual({
      stage: "PLAN", status: "ACTIVE", outcome: null,
    });
    expect(transitionWorkItem(held, { tag: "RECONCILE_AUTHORITY", owner: "R2" })).toEqual({
      stage: "R2", status: "ACTIVE", outcome: null,
    });
    expect(() => transitionWorkItem(held, { tag: "EXECUTION_RETURN", owner: "DESIGN" }))
      .toThrow(/Acceptance PLAN return/);
    expect(() => transitionWorkItem(acceptance, { tag: "EXECUTION_RETURN", owner: "PLAN" }))
      .not.toThrow();
    expect(() => transitionWorkItem(held, { tag: "CANDIDATE_VERIFIED" }))
      .toThrow(/requires active Acceptance/);
    expect(() => transitionWorkItem(acceptance, { tag: "QA_VERIFICATION_RESUMED" }))
      .toThrow(/requires held Acceptance/);
    expect(() => transitionWorkItem(
      WorkItemSchema.parse({ ...baseWorkItem(), stage: "EXECUTION" }),
      { tag: "QA_VERIFICATION_HELD" },
    )).toThrow(/requires active Acceptance/);
  });

  it("resolves concern and context artifact applicability as deterministic unions", () => {
    expect(resolveConcernIds(["core"], ["ui"], ["core"], ["verification"])).toEqual([
      "core",
      "ui",
      "verification",
    ]);
    expect(
      resolveApplicableArtifactIds(
        [`artifact_${uuidB}` as ArtifactRefId],
        [`artifact_${uuidA}` as ArtifactRefId],
        [`artifact_${uuidB}` as ArtifactRefId],
        [`artifact_${uuidC}` as ArtifactRefId],
      ),
    ).toEqual([
      `artifact_${uuidA}`,
      `artifact_${uuidB}`,
      `artifact_${uuidC}`,
    ]);
  });

  it("resolves project authority before provider inference without implicit same-layer precedence", () => {
    const manifest = ProjectManifestSchema.parse({
      version: 1,
      projectId: "example",
      authority: {
        p1: ["AGENTS.md", "docs/principles.md"],
        p2: ["docs/product.md"],
        p3: ["docs/requirements.md"],
        p4: ["docs/legacy-architecture.md", "docs/architecture.md"],
        p5: [],
        p6: [],
      },
      refs: {
        "P1-STRICT": "docs/principles.md",
        "P1-FCIS-EXT": "AGENTS.md",
        "P2-PRODUCT": "docs/product.md",
        "P4-CURRENT": "docs/architecture.md",
      },
      precedence: {
        p4: ["docs/architecture.md", "docs/legacy-architecture.md"],
      },
      governance: {
        overrides: [{
          defaultRuleId: "GW-P1-STRICT-TYPING",
          source: "docs/principles.md",
          authorityRef: "P1-STRICT",
          gates: ["architecture"],
        }],
        extensions: [{
          defaultRuleId: "GW-P1-FCIS",
          source: "AGENTS.md",
          authorityRef: "P1-FCIS-EXT",
          gates: ["test"],
        }],
        fitness: {
          "GW-P1-FCIS": ["architecture"],
        },
      },
      verification: {
        architecture: {
          argv: ["node", "architecture.js"],
          timeoutSeconds: 10,
          inheritEnv: [],
          materialRefs: [],
        },
        test: {
          argv: ["node", "test.js"],
          timeoutSeconds: 10,
          inheritEnv: [],
          materialRefs: [],
        },
      },
    });
    const sources = {
      p1: ["docs/principles.md", "AGENTS.md"],
      p2: ["docs/product.md"],
      p3: ["docs/requirements.md"],
      p4: ["docs/legacy-architecture.md", "docs/architecture.md"],
      p5: [],
      p6: [],
    } as const;
    const resolved = resolveProjectAuthority(manifest, sources);
    expect(resolved.layers.find((entry) => entry.layer === "p1")).toEqual({
      layer: "p1",
      sources: ["AGENTS.md", "docs/principles.md"],
      precedence: [],
    });
    expect(resolved.layers.find((entry) => entry.layer === "p4")).toEqual({
      layer: "p4",
      sources: ["docs/architecture.md", "docs/legacy-architecture.md"],
      precedence: ["docs/architecture.md", "docs/legacy-architecture.md"],
    });
    expect(resolved.inheritedDefaultRuleIds).toContain("GW-P1-FCIS");
    expect(resolved.inheritedDefaultRuleIds).not.toContain("GW-P1-STRICT-TYPING");
    expect(
      resolved.fitnessGateIdsByDefaultRuleId.find(
        ([ruleId]) => ruleId === "GW-P1-FCIS",
      )?.[1],
    ).toEqual(["architecture", "test"]);
    expect(resolved.fitnessGateIds).toEqual(["architecture", "test"]);

    const r2Authority = projectAuthorityForLayers(
      resolved,
      ["p1", "p2", "p3"],
    );
    expect(r2Authority.layers.map((entry) => entry.layer))
      .toEqual(["p1", "p2", "p3"]);
    expect(r2Authority.authorityRefs).not.toContainEqual(
      ["P4-CURRENT", "docs/architecture.md"],
    );

    expect(() =>
      resolveProjectAuthority(manifest, {
        ...sources,
        p4: ["docs/architecture.md"],
      })
    ).toThrow(/precedence\.p4 path is not selected/);
    expect(() =>
      resolveProjectAuthority(manifest, {
        ...sources,
        p1: ["AGENTS.md"],
      })
    ).toThrow(/source is not selected/);

    expect(permanentAuthorityProposalIsAdmitted(
      "R2",
      {
        role: "GOVERNANCE",
        authorityLayer: "P2",
        targetPath: "docs/product.md",
      },
      r2Authority,
    )).toBe(true);
    expect(permanentAuthorityProposalIsAdmitted(
      "R2",
      {
        role: "GOVERNANCE",
        authorityLayer: "P4",
        targetPath: "docs/architecture.md",
      },
      r2Authority,
    )).toBe(false);
    expect(permanentAuthorityProposalIsAdmitted(
      "R2",
      {
        role: "GOVERNANCE",
        authorityLayer: "P2",
        targetPath: "docs/not-selected.md",
      },
      r2Authority,
    )).toBe(false);
  });

  it("validates additive stage refs and resolves exact transitive dependency identities without precedence", () => {
    const sources = {
      p1: [], p2: ["docs/current.md", "docs/historical.md"],
      p3: ["docs/b.md", "docs/c.md", "docs/d.md"], p4: [], p5: [], p6: [],
    } as const;
    const input = {
      version: 1, projectId: "example", authority: sources,
      refs: {
        CURRENT: "docs/current.md", HISTORICAL: "docs/historical.md",
        B: "docs/b.md", C: "docs/c.md", D: "docs/d.md",
      },
    };
    const absent = ProjectManifestSchema.parse(input);
    const empty = ProjectManifestSchema.parse({ ...input, stageAuthorityRefs: {}, refDependencies: {} });
    expect(absent).toEqual(empty);
    const manifest = ProjectManifestSchema.parse({
      ...input,
      stageAuthorityRefs: { R2: ["CURRENT"] },
      refDependencies: { CURRENT: ["C", "B"], B: ["D"], C: ["D"], D: ["CURRENT"] },
    });
    const resolved = resolveProjectAuthority(manifest, sources);
    expect(resolveAuthorityRefClosure(resolved, manifest.refDependencies, manifest.stageAuthorityRefs.R2 ?? []))
      .toEqual(["B", "C", "CURRENT", "D"]);
    expect(resolveAuthorityRefClosure(resolved, manifest.refDependencies, ["HISTORICAL"]))
      .toEqual(["HISTORICAL"]);
    expect(resolveAuthorityRefClosure(resolved, manifest.refDependencies, [])).toEqual([]);
    expect(resolveAuthorityRefClosure(resolved, manifest.refDependencies, ["D", "CURRENT", "B"]))
      .toEqual(["B", "C", "CURRENT", "D"]);
    expect(resolved.layers).toEqual(resolveProjectAuthority(absent, sources).layers);
    expect(() => resolveAuthorityRefClosure(resolved, manifest.refDependencies, ["MISSING"]))
      .toThrow("unresolved AuthorityRef");
    for (const invalid of [
      { stageAuthorityRefs: { EXECUTION: ["CURRENT"] } },
      { stageAuthorityRefs: { R2: ["CURRENT", "CURRENT"] } },
      { refDependencies: { CURRENT: ["B", "B"] } },
    ]) {
      expect(ProjectManifestSchema.safeParse({ ...input, ...invalid }).success).toBe(false);
    }
    // Stage/dependency refs that are absent from the project refs index are
    // structurally admissible: they may resolve to an exact Order catalog
    // concern. Reachability is owned by the combined admitted resolution and
    // the exact closure below, never by project-only lookup.
    expect(ProjectManifestSchema.safeParse({ ...input, stageAuthorityRefs: { R2: ["MISSING"] } }).success)
      .toBe(true);
    expect(ProjectManifestSchema.safeParse({ ...input, refDependencies: { CURRENT: ["MISSING"] } }).success)
      .toBe(true);
    expect(() => resolveProjectAuthority(manifest, { ...sources, p3: ["docs/b.md", "docs/c.md"] }))
      .toThrow("source is not selected");
    expect(() => resolveProjectAuthority({
      ...manifest, refDependencies: { MISSING: ["CURRENT"] },
    }, sources)).toThrow("unresolved AuthorityRef");
  });

  it("requires a later nonblank rationale after answered durable decision input", () => {
    const run = RunSchema.parse({
      ...baseRun(),
      id: `run_${uuidB}`,
      executionTaskId: null,
      stage: "R2",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      terminalClassification: null,
      endedAt: null,
    });
    const started = RunEventSchema.parse({
      id: `event_${uuidA}`,
      runId: run.id,
      sequence: 1,
      occurredAt: "2026-11-11T03:30:00.000Z",
      event: {
        tag: "STAGE_STARTED",
        stage: "R2",
        mode: "INTERACTIVE",
        contextHash: hashA,
      },
    });
    const request = RunEventSchema.parse({
      id: `event_${uuidB}`,
      runId: run.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:30:01.000Z",
      event: {
        tag: "HUMAN_INPUT_REQUESTED",
        category: "AUTHORITY_DECISION",
        question: "Which authority should govern?",
      },
    });
    const answer = RunEventSchema.parse({
      id: `event_${uuidC}`,
      runId: run.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: {
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: request.id,
        text: "Use the canonical P2 owner.",
      },
    });
    expect(durableDecisionCompletionIsAdmitted(
      run,
      [started, request, answer],
    )).toBe(false);

    const proposal = RunEventSchema.parse({
      id: `event_${uuidD}`,
      runId: run.id,
      sequence: 4,
      occurredAt: "2026-11-11T03:30:03.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: "docs/product.md",
        baseSha256: hashA,
        role: "GOVERNANCE",
        authorityLayer: "P2",
        unifiedDiff: "--- a/docs/product.md\n+++ b/docs/product.md\n@@ -1 +1 @@\n-old\n+new\n",
        rationale: "Persist the decision in canonical authority",
      },
    });
    const adoptionRequested = RunEventSchema.parse({
      id: "event_55555555-5555-4555-8555-555555555555",
      runId: run.id,
      sequence: 5,
      occurredAt: "2026-11-11T03:30:04.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId: proposal.id,
      },
    });
    const adopted = RunEventSchema.parse({
      id: "event_66666666-6666-4666-8666-666666666666",
      runId: run.id,
      sequence: 6,
      occurredAt: "2026-11-11T03:30:05.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: proposal.id,
        disposition: "ADOPTED",
        adoptedArtifactRefId: `artifact_${uuidA}`,
      },
    });
    const continuation = RunEventSchema.parse({
      id: "event_77777777-7777-4777-8777-777777777777",
      runId: run.id,
      sequence: 7,
      occurredAt: "2026-11-11T03:30:06.000Z",
      event: {
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: null,
        text: "Continue after adoption.",
      },
    });
    const adoptedHistory = [
      started,
      request,
      answer,
      proposal,
      adoptionRequested,
      adopted,
      continuation,
    ];
    expect(durableDecisionCompletionIsAdmitted(run, adoptedHistory)).toBe(false);
    const rationale = RunEventSchema.parse({
      ...continuation,
      id: "event_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      sequence: 8,
      event: {
        tag: "AGENT_MESSAGE_FINAL",
        text: "The adopted decision is complete.",
        evidence: [],
      },
    });
    expect(durableDecisionCompletionIsAdmitted(
      run,
      [...adoptedHistory, rationale],
    )).toBe(true);

    const predecessor = RunSchema.parse({
      ...run,
      id: `run_${uuidA}`,
      status: "FAILED",
      attempt: 1,
      terminalClassification: "PROVIDER_FAILURE",
      endedAt: "2026-11-11T03:31:00.000Z",
    });
    const successor = RunSchema.parse({
      ...run,
      id: `run_${uuidD}`,
      attempt: 2,
    });
    const predecessorStarted = RunEventSchema.parse({
      ...started,
      id: "event_12121212-1212-4121-8121-121212121212",
      runId: predecessor.id,
    });
    const predecessorRequest = RunEventSchema.parse({
      ...request,
      id: "event_13131313-1313-4131-8131-131313131313",
      runId: predecessor.id,
    });
    const predecessorAnswer = RunEventSchema.parse({
      ...answer,
      id: "event_14141414-1414-4141-8141-141414141414",
      runId: predecessor.id,
      event: {
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: predecessorRequest.id,
        text: "Use the canonical P2 owner.",
      },
    });
    const successorStarted = RunEventSchema.parse({
      ...started,
      id: "event_15151515-1515-4151-8151-151515151515",
      runId: successor.id,
      event: {
        tag: "STAGE_STARTED",
        stage: "R2",
        mode: "INTERACTIVE",
        contextHash: hashA,
        continuedFromRunId: predecessor.id,
      },
    });
    const successorRationale = RunEventSchema.parse({
      ...rationale,
      id: "event_16161616-1616-4161-8161-161616161616",
      runId: successor.id,
      sequence: 2,
    });
    const predecessorEvidence = [predecessorStarted, predecessorRequest, predecessorAnswer];
    expect(durableDecisionCompletionIsAdmitted(
      successor,
      [successorStarted],
      predecessorEvidence,
    )).toBe(false);
    expect(durableDecisionCompletionIsAdmitted(
      successor,
      [successorStarted, successorRationale],
      predecessorEvidence,
    )).toBe(true);
    expect(() =>
      validateStageProviderTurn(
        run,
        adoptedHistory,
        [{
          tag: "STAGE_COMPLETED",
          completion: { stage: "R2", outcome: "ACCEPTED" },
          artifactRefIds: [],
        }, {
          tag: "AGENT_MESSAGE_FINAL",
          text: "The current decision is complete.",
          evidence: [],
        }],
      )
    ).not.toThrow();

    const rejected = RunEventSchema.parse({
      ...adopted,
      event: {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: proposal.id,
        disposition: "REJECTED",
        adoptedArtifactRefId: null,
      },
    });
    expect(durableDecisionCompletionIsAdmitted(
      run,
      [started, request, answer, proposal, rejected, continuation],
    )).toBe(false);

    // A stale/pending proposal has no adopted disposition and therefore cannot
    // satisfy the durable-decision completion boundary.
    expect(durableDecisionCompletionIsAdmitted(
      run,
      [started, request, answer, proposal, adoptionRequested],
    )).toBe(false);

    // An unrelated proposal that predates the durable answer cannot become the
    // decision's durable authority merely because it is adopted afterwards.
    const priorProposal = RunEventSchema.parse({
      ...proposal,
      id: "event_66666666-6666-4666-8666-666666666666",
      sequence: 2,
    });
    const laterRequest = RunEventSchema.parse({
      ...request,
      id: "event_77777777-7777-4777-8777-777777777777",
      sequence: 3,
    });
    const laterAnswer = RunEventSchema.parse({
      ...answer,
      id: "event_88888888-8888-4888-8888-888888888888",
      sequence: 4,
      event: {
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: laterRequest.id,
        text: "Use the canonical P2 owner.",
      },
    });
    const priorAdoptionRequested = RunEventSchema.parse({
      ...adoptionRequested,
      id: "event_99999999-9999-4999-8999-999999999999",
      sequence: 5,
      event: {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId: priorProposal.id,
      },
    });
    const priorAdopted = RunEventSchema.parse({
      ...adopted,
      id: "event_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      sequence: 6,
      event: {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: priorProposal.id,
        disposition: "ADOPTED",
        adoptedArtifactRefId: adopted.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
          ? adopted.event.adoptedArtifactRefId
          : null,
      },
    });
    expect(durableDecisionCompletionIsAdmitted(
      run,
      [
        started,
        priorProposal,
        laterRequest,
        laterAnswer,
        priorAdoptionRequested,
        priorAdopted,
      ],
    )).toBe(false);

    const cancelledRun = RunSchema.parse({
      ...run,
      status: "CANCELLED",
      endedAt: "2026-11-11T03:31:00.000Z",
    });
    expect(() =>
      validateStageProviderTurn(
        cancelledRun,
        [started, request, answer, proposal, adoptionRequested],
        [{
          tag: "STAGE_COMPLETED",
          completion: { stage: "R2", outcome: "ACCEPTED" },
          artifactRefIds: [],
        }],
      )
    ).toThrow(/RUNNING STAGE Run/);

    const informationalRequest = RunEventSchema.parse({
      ...request,
      event: {
        tag: "HUMAN_INPUT_REQUESTED",
        category: "INFORMATION",
        question: "What evidence is available?",
      },
    });
    expect(durableDecisionCompletionIsAdmitted(
      run,
      [started, informationalRequest, answer],
    )).toBe(true);

    const evidenceRequest = RunEventSchema.parse({
      ...request,
      event: {
        tag: "HUMAN_INPUT_REQUESTED",
        category: "EVIDENCE",
        question: "Which evidence should be considered?",
      },
    });
    expect(durableDecisionCompletionIsAdmitted(
      run,
      [started, evidenceRequest, answer],
    )).toBe(true);
  });

  it("computes approval freshness from semantic source identity and bytes, not generated ids or commit id", () => {
    const signed = [artifact(uuidA, "AGENTS.md", "GOVERNANCE", "P1", hashA, commitA)];
    const sameMaterial = [artifact(uuidB, "AGENTS.md", "GOVERNANCE", "P1", hashA, commitB)];
    const changedBytes = [artifact(uuidB, "AGENTS.md", "GOVERNANCE", "P1", hashB, commitB)];
    expect(approvalMaterialIsFresh(signed, sameMaterial)).toBe(true);
    expect(approvalMaterialIsFresh(signed, changedBytes)).toBe(false);
    expect(approvalMaterialIsFresh(signed, [])).toBe(false);
  });

  it("invalidates transitive artifact dependents", () => {
    const a = `artifact_${uuidA}` as ArtifactRefId;
    const b = `artifact_${uuidB}` as ArtifactRefId;
    const c = `artifact_${uuidC}` as ArtifactRefId;
    expect(invalidatedArtifactIds([a], [[b, a], [c, b]])).toEqual([a, b, c]);
  });

  it("materializes signed tasks with generated ids and uses dependencies only for eligibility", () => {
    const block = SignedTaskBlockSchema.parse({
      version: 1,
      tasks: [
        {
          id: "T1",
          objective: "one",
          dependsOn: [],
          scope: ["src/a.ts"],
          exclusions: [],
          acceptanceRefs: [],
          changeSurface: ["src/a.ts"],
          gateIds: ["test"],
          authorityRefs: [],
          concernIds: ["core"],
        },
        {
          id: "T2",
          objective: "two",
          dependsOn: ["T1"],
          scope: ["src/b.ts"],
          exclusions: [],
          acceptanceRefs: [],
          changeSurface: ["src/b.ts"],
          gateIds: ["test"],
          authorityRefs: [],
          concernIds: ["core"],
        },
      ],
    });
    const ids = [`task_${uuidA}`, `task_${uuidB}`] as readonly ExecutionTaskId[];
    const tasks = materializeExecutionTasks(`approval_${uuidA}` as ApprovalId, block, ids);
    expect(tasks[1]?.dependsOn).toEqual([ids[0]]);
    expect(executionTaskIsEligible(tasks[1]!, tasks)).toBe(false);
    const completed = [{ ...tasks[0]!, state: "CANDIDATE_DONE" as const }, tasks[1]!];
    expect(executionTaskIsEligible(completed[1]!, completed)).toBe(true);
    expect("candidate" in completed[1]!).toBe(false);
  });

  it("enforces signed-task non-vacuity only for current v2 Change/Defect", () => {
    const legacyVacuous = SignedTaskBlockSchema.parse({ version: 1, tasks: [] });
    expect(admitSignedTaskBlockForSchema("change-v1", legacyVacuous)).toBe(legacyVacuous);
    expect(admitSignedTaskBlockForSchema("defect-v1", legacyVacuous)).toBe(legacyVacuous);
    expect(() => admitSignedTaskBlockForSchema("change-v2", legacyVacuous))
      .toThrow(/at least one signed task/);

    const currentTask = {
      id: "T1",
      objective: "Implement the governed change",
      dependsOn: [],
      scope: ["src/**"],
      exclusions: [],
      acceptanceRefs: ["FR-1"],
      changeSurface: ["src/a.ts"],
      gateIds: ["test"],
      authorityRefs: ["ADR-1"],
      concernIds: ["core"],
    };
    const admitted = SignedTaskBlockSchema.parse({
      version: 1,
      tasks: [currentTask],
    });
    expect(admitSignedTaskBlockForSchema("change-v2", admitted)).toBe(admitted);
    expect(admitSignedTaskBlockForSchema("defect-v2", admitted)).toBe(admitted);

    for (const [field, value] of [
      ["scope", []],
      ["acceptanceRefs", []],
      ["changeSurface", []],
      ["gateIds", []],
      ["authorityRefs", []],
      ["concernIds", []],
    ] as const) {
      const block = SignedTaskBlockSchema.parse({
        version: 1,
        tasks: [{ ...currentTask, [field]: value }],
      });
      expect(() => admitSignedTaskBlockForSchema("change-v2", block))
        .toThrow(new RegExp("non-empty " + field));
    }

    for (const [field, value] of [
      ["id", "  "],
      ["id", " T1"],
      ["objective", "  "],
      ["objective", "Implement the governed change "],
    ] as const) {
      const block = SignedTaskBlockSchema.parse({
        version: 1,
        tasks: [{ ...currentTask, [field]: value }],
      });
      expect(() => admitSignedTaskBlockForSchema("change-v2", block))
        .toThrow(new RegExp(field + " must be trimmed and non-empty"));
    }
  });

  it("normalizes and validates Approval identity in the canonical schema", () => {
    const input = {
      id: `approval_${uuidA}`,
      workItemId: `work_${uuidA}`,
      baselineCommit: commitA,
      packageHash: hashA,
      planArtifactRefId: `artifact_${uuidA}`,
      r3ArtifactRefId: `artifact_${uuidB}`,
      sourceSha256: hashB,
      approvedAt: "2026-11-11T03:30:00.000Z",
    };
    expect(ApprovalSchema.parse({
      ...input,
      approvedBy: "  Human Operator  ",
    }).approvedBy).toBe("Human Operator");
    expect(ApprovalSchema.safeParse({ ...input, approvedBy: "   " }).success).toBe(false);
    expect(ApprovalSchema.safeParse({ ...input, approvedBy: "human\0operator" }).success).toBe(false);
  });

  it("computes aggregate completion exactly from successful terminal task states", () => {
    expect(dependencyIsSatisfied("CANDIDATE_DONE")).toBe(true);
    expect(dependencyIsSatisfied("ALREADY_SATISFIED")).toBe(true);
    expect(dependencyIsSatisfied("BLOCKED")).toBe(false);
    const executing = WorkItemSchema.parse({
      ...baseWorkItem(), stage: "EXECUTION", status: "ACTIVE", outcome: null,
    });
    const allNoOp = aggregateTaskCompletion([
      baseTask(`task_${uuidA}`, "ALREADY_SATISFIED"),
      baseTask(`task_${uuidB}`, "ALREADY_SATISFIED"),
    ]);
    expect(allNoOp).toEqual({ complete: true, outcome: "ALREADY_SATISFIED" });
    if (allNoOp.outcome !== "ALREADY_SATISFIED") throw new Error("all-no-op aggregate changed outcome");
    expect(transitionWorkItem(executing, { tag: "EXECUTION_COMPLETED", outcome: allNoOp.outcome }))
      .toEqual({ stage: "COMPLETE", status: "COMPLETE", outcome: "ALREADY_SATISFIED" });
    // Both task-order permutations must enter native Acceptance, whether the
    // candidate-producing task or final no-op settles last. No task ordering
    // or selection can fabricate immediate terminal completion.
    for (const states of [
      ["ALREADY_SATISFIED", "CANDIDATE_DONE"],
      ["CANDIDATE_DONE", "ALREADY_SATISFIED"],
    ] as const) {
      const aggregate = aggregateTaskCompletion([
        baseTask(`task_${uuidA}`, states[0]),
        baseTask(`task_${uuidB}`, states[1]),
      ]);
      expect(aggregate).toEqual({ complete: true, outcome: "CANDIDATE_DONE" });
      if (aggregate.outcome !== "CANDIDATE_DONE") throw new Error("mixed candidate aggregate changed outcome");
      expect(transitionWorkItem(executing, { tag: "EXECUTION_COMPLETED", outcome: aggregate.outcome }))
        .toEqual({ stage: "AWAITING_ACCEPTANCE", status: "ACTIVE", outcome: null });
    }
    expect(aggregateTaskCompletion([baseTask(`task_${uuidA}`, "BLOCKED")])).toEqual({
      complete: false,
      outcome: null,
    });
  });

  it("admits provider events only for the current Run role", () => {
    expect(providerEventIsAdmitted("STAGE", { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "" })).toBe(true);
    const observation = {
      tag: "OBSERVATION_RECORDED" as const,
      title: "Observed",
      detail: "Coordinator observation",
      evidence: [],
    };
    expect(providerEventIsAdmitted("STAGE", observation)).toBe(true);
    expect(providerEventIsAdmitted("BUILDER", observation)).toBe(true);
    expect(providerEventIsAdmitted("REMEDIATOR", observation)).toBe(true);
    expect(providerEventIsAdmitted("REVIEWER", observation)).toBe(true);
    expect(providerEventIsAdmitted("BUILDER", { tag: "REVIEW_PASSED", evidence: [] })).toBe(false);
    expect(providerEventIsAdmitted("BUILDER", { tag: "STAGE_BLOCKED", reason: "", owningStage: "EXECUTION" })).toBe(true);
    expect(providerEventIsAdmitted("BUILDER", { tag: "STAGE_BLOCKED", reason: "", owningStage: "PLAN" })).toBe(false);
    expect(providerEventIsAdmitted("BUILDER", { tag: "TASK_ALREADY_SATISFIED", summary: "already correct" })).toBe(true);
    expect(providerEventIsAdmitted("REMEDIATOR", { tag: "TASK_ALREADY_SATISFIED", summary: "already correct" })).toBe(false);
    expect(providerEventIsAdmitted("REVIEWER", { tag: "TASK_ALREADY_SATISFIED", summary: "already correct" })).toBe(false);
    expect(providerEventIsAdmitted("REVIEWER", { tag: "REVIEW_FAILED", classification: "REVIEW_FAILURE", summary: "", evidence: [] })).toBe(true);
    expect(providerEventIsAdmitted("REVIEWER", { tag: "VALIDATION_PASSED", stage: "V4", evidence: [] })).toBe(false);
    const proposed = { tag: "STAGE_OUTCOME_PROPOSED" as const, completion: { stage: "R1" as const, outcome: "CONFIRMED" as const } };
    expect(providerEventIsAdmitted("STAGE", proposed)).toBe(true);
    expect(providerEventIsAdmitted("BUILDER", proposed)).toBe(false);
    expect(providerEventIsAdmitted("STAGE", {
      tag: "STAGE_DECISION_RECORDED", owningStage: "R1",
      decision: { tag: "ACCEPT", outcomeEventId: `event_${uuidA}`, target: { tag: "PROPOSAL", proposalEventId: `event_${uuidB}` } },
    })).toBe(false);
  });

  it("U2-P06-EXECUTION-POLICY", () => {
    expect([...stageProviderTags].sort()).toEqual([
      "AGENT_MESSAGE_FINAL",
      "ARTIFACT_PROPOSAL_CREATED",
      "HUMAN_INPUT_REQUESTED",
      "OBSERVATION_RECORDED",
      "STAGE_BLOCKED",
      "STAGE_COMPLETED",
      "STAGE_OUTCOME_PROPOSED",
    ]);
    expect([...builderProviderTags].sort()).toEqual([
      "AGENT_MESSAGE_FINAL",
      "GATE_CHECKPOINT_REQUESTED",
      "OBSERVATION_RECORDED",
      "STAGE_BLOCKED",
      "TASK_ALREADY_SATISFIED",
    ]);
    expect([...reviewerProviderTags].sort()).toEqual([
      "OBSERVATION_RECORDED",
      "REVIEW_FAILED",
      "REVIEW_PASSED",
    ]);
    expect([...remediatorProviderTags].sort()).toEqual([
      "AGENT_MESSAGE_FINAL",
      "OBSERVATION_RECORDED",
      "STAGE_BLOCKED",
    ]);

    expect(providerEventIsAdmitted("BUILDER", { tag: "TASK_ALREADY_SATISFIED", summary: "already correct" }))
      .toBe(true);
    expect(providerEventIsAdmitted("REVIEWER", { tag: "TASK_ALREADY_SATISFIED", summary: "already correct" }))
      .toBe(false);
    expect(providerEventIsAdmitted("REMEDIATOR", { tag: "GATE_CHECKPOINT_REQUESTED", gateId: "test" }))
      .toBe(false);
    expect(providerEventIsAdmitted("BUILDER", { tag: "STAGE_BLOCKED", reason: "wrong owner", owningStage: "PLAN" }))
      .toBe(false);

    const taskA = `task_${uuidA}` as ExecutionTaskId;
    const taskB = `task_${uuidB}` as ExecutionTaskId;
    const taskC = `task_${uuidC}` as ExecutionTaskId;
    const taskD = `task_${uuidD}` as ExecutionTaskId;
    expect(executionCapacityAvailable([taskA, taskB], [taskB, taskC])).toBe(true);
    expect(executionCapacityAvailable([taskA, taskB, taskC], [taskD])).toBe(false);
    expect(executionCapacityAvailable([taskA, taskA], [taskA, taskB, taskC])).toBe(true);

    const firstLoss = baseRun({
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
      endedAt: "2026-11-11T03:31:00.000Z",
    });
    const key = { executionTaskId: taskA, role: "BUILDER" as const, triggerEventId: null };
    expect(decideOperationalRecovery([firstLoss], key)).toBe("REPLACE");
    const secondLoss = baseRun({
      id: `run_${uuidB}`,
      attempt: 2,
      status: "FAILED",
      terminalClassification: "COORDINATOR_INTERRUPTED",
      endedAt: "2026-11-11T03:32:00.000Z",
    });
    expect(decideOperationalRecovery([firstLoss, secondLoss], key)).toBe("BLOCK");

    const running = baseTask(taskA, "RUNNING");
    const select = (run: Run, history: readonly Run[], events: readonly RunEvent[], repairs: readonly string[] = []) =>
      entitledExecutionContinuation({ task: running, latestRun: run, runHistory: history,
        runEvents: events, priorRepairClassifications: repairs });
    expect(select(firstLoss, [firstLoss], [])).toEqual(key);
    expect(executionRecoveryBudgetIsExhausted(firstLoss, [firstLoss], [], [])).toBe(false);
    expect(select(secondLoss, [firstLoss, secondLoss], [])).toBeNull();
    expect(executionRecoveryBudgetIsExhausted(secondLoss, [firstLoss, secondLoss], [], [])).toBe(true);

    const failed = baseRun({ status: "FAILED", terminalClassification: "TEST_FAILURE",
      endedAt: "2026-11-11T03:32:00.000Z" });
    const failure = RunEventSchema.parse({
      id: `event_${uuidA}`, runId: failed.id, sequence: 1,
      occurredAt: "2026-11-11T03:31:00.000Z",
      event: { tag: "VALIDATION_FAILED", stage: "V3", classification: "TEST_FAILURE", summary: "failed", evidence: [] },
    });
    expect(select(failed, [failed], [failure])).toEqual({
      executionTaskId: taskA, role: "REMEDIATOR", triggerEventId: failure.id,
    });
    expect(select(failed, [failed], [failure], ["TEST_FAILURE"])).toBeNull();
    expect(executionRecoveryBudgetIsExhausted(failed, [failed], [failure], ["TEST_FAILURE"])).toBe(true);
    const unrelatedBlock = baseRun({ status: "BLOCKED", terminalClassification: "PRECONDITION_FAILED",
      endedAt: failed.endedAt });
    expect(select(unrelatedBlock, [unrelatedBlock], [failure])).toBeNull();
    expect(executionRecoveryBudgetIsExhausted(unrelatedBlock, [unrelatedBlock], [failure], ["TEST_FAILURE"])).toBe(false);
    const mismatched = baseRun({ status: "FAILED", terminalClassification: "REVIEW_FAILURE", endedAt: failed.endedAt });
    expect(select(mismatched, [mismatched], [failure])).toBeNull();
    const completed = baseRun({ status: "COMPLETED", endedAt: failed.endedAt });
    const candidate = RunEventSchema.parse({
      id: `event_${uuidB}`, runId: completed.id, sequence: 1,
      occurredAt: "2026-11-11T03:31:00.000Z",
      event: { tag: "CANDIDATE_STATE_RECORDED",
        patch: { relativePath: "candidate/patch.diff", sha256: hashA, mediaType: "text/x-diff" },
        changedPaths: ["src/example.ts"] },
    });
    expect(select(completed, [completed], [candidate])).toEqual({
      executionTaskId: taskA, role: "REVIEWER", triggerEventId: candidate.id,
    });
    expect(select(failed, [failed], [candidate])).toBeNull();
    expect(select(completed, [completed], [failure])).toBeNull();

    const blocked = baseTask(taskA, "BLOCKED");
    const independent = baseTask(taskB, "TODO");
    const dependent = baseTask(taskC, "TODO", [blocked.id]);
    expect(executionAggregateIsBlocked([blocked, independent])).toBe(false);
    expect(executionAggregateIsBlocked([blocked, dependent])).toBe(true);
    expect(executionAggregateIsBlocked([
      blocked,
      { ...independent, state: "RUNNING" },
    ])).toBe(false);
    expect(executionAggregateIsBlocked([{ ...blocked, state: "CANDIDATE_DONE" }, dependent])).toBe(false);
    expect(executionTaskIsEligible(dependent, [blocked, dependent])).toBe(false);
    expect(executionTaskIsEligible({ ...independent, state: "RUNNING" }, [independent])).toBe(false);
  });

  it("U2-DEC06-EXECUTION-ADMISSION-REVIEW", () => {
    type QaId = NonNullable<Parameters<typeof qaAssessmentsAreAdmitted>[1]>[number];
    const findingA = "review_11111111-1111-4111-8111-111111111111" as QaId;
    const findingB = "review_22222222-2222-4222-8222-222222222222" as QaId;
    const foreign = "review_33333333-3333-4333-8333-333333333333" as QaId;
    const assessment = (
      findingId: string,
      verdict: "SATISFIED" | "NOT_REPRODUCED" | "FAIL_REPAIRABLE" | "UPSTREAM",
    ) => ({ findingId, verdict, rationale: "checked", evidence: [] });

    // No submitted findings: the assessment field must be absent, not empty.
    expect(qaAssessmentsAreAdmitted({ tag: "REVIEW_PASSED" }, null)).toBe(true);
    expect(
      qaAssessmentsAreAdmitted(
        { tag: "REVIEW_FAILED", classification: "REVIEW_FAILURE" },
        null,
      ),
    ).toBe(true);
    expect(qaAssessmentsAreAdmitted({ tag: "REVIEW_PASSED", qaAssessments: [] }, null)).toBe(false);
    expect(qaAssessmentsAreAdmitted({ tag: "AGENT_MESSAGE_FINAL" }, null)).toBe(false);

    // Exactly one assessment per submitted finding, in any order; no missing,
    // duplicate, foreign, non-array or inconsistent member survives admission.
    expect(
      qaAssessmentsAreAdmitted(
        {
          tag: "REVIEW_PASSED",
          qaAssessments: [
            assessment(findingB, "SATISFIED"),
            assessment(findingA, "SATISFIED"),
          ],
        },
        [findingA, findingB],
      ),
    ).toBe(true);
    expect(
      qaAssessmentsAreAdmitted(
        { tag: "REVIEW_PASSED", qaAssessments: [assessment(findingA, "SATISFIED")] },
        [findingA, findingB],
      ),
    ).toBe(false);
    expect(
      qaAssessmentsAreAdmitted(
        {
          tag: "REVIEW_PASSED",
          qaAssessments: [
            assessment(findingA, "SATISFIED"),
            assessment(findingA, "SATISFIED"),
          ],
        },
        [findingA, findingB],
      ),
    ).toBe(false);
    expect(
      qaAssessmentsAreAdmitted(
        {
          tag: "REVIEW_PASSED",
          qaAssessments: [
            assessment(findingA, "SATISFIED"),
            assessment(foreign, "SATISFIED"),
          ],
        },
        [findingA, findingB],
      ),
    ).toBe(false);
    expect(
      qaAssessmentsAreAdmitted(
        { tag: "REVIEW_PASSED", qaAssessments: "not-an-array" },
        [findingA],
      ),
    ).toBe(false);
    expect(
      qaAssessmentsAreAdmitted(
        { tag: "REVIEW_PASSED", qaAssessments: [assessment(findingA, "SATISFIED")] },
        [findingA, findingA],
      ),
    ).toBe(false);

    // Verdicts constrain classification; an ordinary V4 failure may still fail
    // a separate signed obligation.
    expect(
      qaAssessmentsAreAdmitted(
        { tag: "REVIEW_PASSED", qaAssessments: [assessment(findingA, "UPSTREAM")] },
        [findingA],
      ),
    ).toBe(false);
    expect(
      qaAssessmentsAreAdmitted(
        { tag: "REVIEW_PASSED", qaAssessments: [assessment(findingA, "FAIL_REPAIRABLE")] },
        [findingA],
      ),
    ).toBe(false);
    expect(
      qaAssessmentsAreAdmitted(
        {
          tag: "REVIEW_FAILED",
          classification: "BLOCKED_FOR_REANALYSIS",
          qaAssessments: [assessment(findingA, "UPSTREAM")],
        },
        [findingA],
      ),
    ).toBe(true);
    expect(
      qaAssessmentsAreAdmitted(
        {
          tag: "REVIEW_FAILED",
          classification: "REVIEW_FAILURE",
          qaAssessments: [assessment(findingA, "FAIL_REPAIRABLE")],
        },
        [findingA],
      ),
    ).toBe(true);
    expect(
      qaAssessmentsAreAdmitted(
        {
          tag: "REVIEW_FAILED",
          classification: "TEST_FAILURE",
          qaAssessments: [assessment(findingA, "UPSTREAM")],
        },
        [findingA],
      ),
    ).toBe(false);
    expect(
      qaAssessmentsAreAdmitted(
        {
          tag: "REVIEW_FAILED",
          classification: "REVIEW_FAILURE",
          qaAssessments: [assessment(findingA, "NOT_REPRODUCED")],
        },
        [findingA],
      ),
    ).toBe(true);
    // The persisted historical decoder still accepts every verdict payload.
    for (const verdict of [
      "SATISFIED",
      "NOT_REPRODUCED",
      "FAIL_REPAIRABLE",
      "UPSTREAM",
    ] as const) {
      expect(
        RunEventPayloadSchema.safeParse({
          tag: "REVIEW_FAILED",
          classification: "REVIEW_FAILURE",
          summary: "review failed",
          evidence: [],
          qaAssessments: [assessment(findingA, verdict)],
        }).success,
      ).toBe(true);
    }
  });

  it("admits exactly one terminal checkpoint request only for BUILDER", () => {
    const checkpoint = RunEventPayloadSchema.parse({
      tag: "GATE_CHECKPOINT_REQUESTED",
      gateId: "architecture",
    });
    expect(providerEventIsAdmitted("BUILDER", checkpoint)).toBe(true);
    expect(providerEventIsAdmitted("REMEDIATOR", checkpoint)).toBe(false);
    expect(providerEventIsAdmitted("REVIEWER", checkpoint)).toBe(false);
    expect(providerEventIsAdmitted("STAGE", checkpoint)).toBe(false);

    expect(builderCheckpointRequestForTurn("BUILDER", [
      { tag: "AGENT_MESSAGE_FINAL", text: "checkpoint", evidence: [] },
      checkpoint,
    ])).toEqual(checkpoint);
    expect(() => builderCheckpointRequestForTurn("BUILDER", [
      checkpoint,
      { tag: "AGENT_MESSAGE_FINAL", text: "not terminal", evidence: [] },
    ])).toThrow("terminal turn action");
    expect(() => builderCheckpointRequestForTurn("BUILDER", [
      checkpoint,
      checkpoint,
    ])).toThrow("at most one");
    expect(() => builderCheckpointRequestForTurn("BUILDER", [
      { tag: "STAGE_BLOCKED", reason: "blocked", owningStage: "EXECUTION" },
      checkpoint,
    ])).toThrow("cannot coexist");
  });

  it("allows one semantic repair per repairable failure class", () => {
    expect(semanticRepairIsAllowed("TEST_FAILURE", [])).toBe(true);
    expect(semanticRepairIsAllowed("TEST_FAILURE", ["TEST_FAILURE"])).toBe(false);
    expect(semanticRepairIsAllowed("CHANGE_BLOAT", [])).toBe(true);
    expect(semanticRepairIsAllowed("ENVIRONMENT_BLOCKED", [])).toBe(false);
  });

  it("allows exactly one operational replacement for the action key", () => {
    const key = {
      executionTaskId: `task_${uuidA}` as ExecutionTaskId,
      role: "BUILDER" as const,
      triggerEventId: null,
    };
    expect(() => decideOperationalRecovery([], key)).toThrow();

    const firstLoss = baseRun({
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
      endedAt: "2026-11-11T03:31:00.000Z",
    });
    expect(decideOperationalRecovery([firstLoss], key)).toBe("REPLACE");

    const secondLoss = baseRun({
      id: `run_${uuidB}`,
      attempt: 2,
      status: "FAILED",
      terminalClassification: "COORDINATOR_INTERRUPTED",
      endedAt: "2026-11-11T03:32:00.000Z",
    });
    expect(decideOperationalRecovery([firstLoss, secondLoss], key)).toBe("BLOCK");
  });

  it("requires resolved blocker and current approval before execution resume", () => {
    expect(executionResumeIsAllowed({
      workItemStatus: "ACTIVE",
      taskState: "BLOCKED",
      approvalCurrent: true,
      blockerResolved: true,
    })).toBe(true);
    expect(executionResumeIsAllowed({
      workItemStatus: "BLOCKED",
      taskState: "BLOCKED",
      approvalCurrent: true,
      blockerResolved: true,
    })).toBe(true);
    expect(executionResumeIsAllowed({
      workItemStatus: "BLOCKED",
      taskState: "BLOCKED",
      approvalCurrent: false,
      blockerResolved: true,
    })).toBe(false);
  });

  it("derives aggregate execution blocking from independent task progress", () => {
    const blocked = baseTask(`task_${uuidA}`, "BLOCKED");
    const independent = baseTask(`task_${uuidB}`, "TODO");
    const dependent = baseTask(`task_${uuidC}`, "TODO", [blocked.id]);
    expect(executionAggregateIsBlocked([blocked, independent])).toBe(false);
    expect(executionAggregateIsBlocked([
      blocked, baseTask(`task_${uuidB}`, "RUNNING"),
    ])).toBe(false);
    expect(executionAggregateIsBlocked([blocked, dependent])).toBe(true);
    expect(executionAggregateIsBlocked([blocked])).toBe(true);
    // Capacity waiting alone is never a blocker.
    expect(executionAggregateIsBlocked([independent])).toBe(false);
    expect(executionAggregateIsBlocked([])).toBe(false);
  });

  it("resolves a selected task's blocker class under freshness only", () => {
    const cancelled = baseRun({
      status: "CANCELLED", terminalClassification: null,
      endedAt: "2026-11-11T03:33:00.000Z",
    });
    const selectedId = cancelled.executionTaskId!;
    expect(executionBlockerResolved({
      taskId: selectedId, history: [cancelled], materialFresh: true,
    })).toBe(true);
    expect(executionBlockerResolved({
      taskId: selectedId, history: [cancelled], materialFresh: false,
    })).toBe(false);
    const exhausted = baseRun({
      id: `run_${uuidB}`, attempt: 2, status: "FAILED",
      terminalClassification: "REVIEW_FAILURE",
      endedAt: "2026-11-11T03:34:00.000Z",
    });
    expect(executionBlockerResolved({
      taskId: selectedId, history: [exhausted], materialFresh: true,
    })).toBe(false);
    const environmental = baseRun({
      id: `run_${uuidC}`, status: "BLOCKED",
      terminalClassification: "ENVIRONMENT_BLOCKED",
      endedAt: "2026-11-11T03:35:00.000Z",
    });
    expect(executionBlockerResolved({
      taskId: selectedId, history: [environmental], materialFresh: true,
    })).toBe(true);
    // A later cancelled sibling never resolves the selected task's blocker.
    const sibling = baseRun({
      id: `run_${uuidD}`, executionTaskId: `task_${uuidB}`, attempt: 3,
      status: "CANCELLED", terminalClassification: null,
      endedAt: "2026-11-11T03:36:00.000Z",
    });
    expect(executionBlockerResolved({
      taskId: selectedId, history: [exhausted, sibling], materialFresh: true,
    })).toBe(false);
    expect(executionBlockerResolved({
      taskId: selectedId, history: [], materialFresh: true,
    })).toBe(false);
  });

  it("routes non-repairable failures to their exact owner", () => {
    expect(routeValidationFailure("SPEC_INVALID")).toBe("PLAN");
    expect(routeValidationFailure("SCOPE_BREACH")).toBe("PLAN");
    expect(routeValidationFailure("GOVERNANCE_BREACH")).toBe("DESIGN");
    expect(routeValidationFailure("PRECONDITION_FAILED")).toBeNull();
    expect(routeValidationFailure("BLOCKED_FOR_REANALYSIS", "R2")).toBe("R2");
    expect(routeApprovalStale(["PLAN", "R2", "DESIGN"])).toBe("R2");
  });

  it("requires conformance evidence to bind the current Run stage and context hash", () => {
    const run = baseRun({
      executionTaskId: null,
      stage: "R1",
      mode: "INTERACTIVE",
      role: "STAGE",
    });
    expect(conformanceEventMatchesRun(run, {
      tag: "CONFORMANCE_PASSED",
      stage: "R1",
      outputArtifactRefIds: [],
      contextHash: hashA,
      evidence: [],
    })).toBe(true);
    expect(conformanceEventMatchesRun(run, {
      tag: "CONFORMANCE_PASSED",
      stage: "R1",
      outputArtifactRefIds: [],
      contextHash: hashB,
      evidence: [],
    })).toBe(false);
  });
});


describe("stage conformance output closure", () => {
  it("requires exactly one canonical output artifact for promotion", () => {
    const output = ArtifactRefSchema.parse({
      id: `artifact_${uuidA}`,
      workItemId: `work_${uuidB}`,
      repositoryPath: `docs/order/work-items/work_${uuidB}/requirements.md`,
      role: "R2",
      authorityLayer: "P3",
      sha256: hashA,
      gitCommit: null,
    });

    expect(
      evaluateStageConformance("R2", output.workItemId, output.repositoryPath, []),
    ).toMatchObject({ tag: "FAIL" });
    expect(
      evaluateStageConformance(
        "R2",
        output.workItemId,
        output.repositoryPath,
        [output, output],
      ),
    ).toMatchObject({ tag: "FAIL" });
    expect(
      evaluateStageConformance(
        "R2",
        output.workItemId,
        output.repositoryPath,
        [output],
      ),
    ).toEqual({ tag: "PASS", output });
    expect(
      evaluateStageConformance(
        "R2",
        output.workItemId,
        "docs/order/work-items/other/requirements.md",
        [output],
      ),
    ).toMatchObject({ tag: "FAIL" });
  });
});

describe("source-backed WorkItem core", () => {
  it("round-trips the exact schema catalog and derives kind from schemaId only", () => {
    const expected = [
      ["change-v1", "CHANGE", false],
      ["defect-v1", "DEFECT", false],
      ["change-v2", "CHANGE", true],
      ["defect-v2", "DEFECT", true],
      ["investigation-v1", "INVESTIGATION", false],
      ["audit-v1", "AUDIT", false],
      ["investigation-v2", "INVESTIGATION", true],
      ["audit-v2", "AUDIT", true],
    ] as const;
    expect(
      workItemSchemaCatalog.map((entry) => [
        entry.schemaId,
        entry.kind,
        entry.authoringDefault,
      ]),
    ).toEqual(expected);

    for (const [schemaId, kind] of expected) {
      const metadata = {
        formatVersion: 1 as const,
        id: `work_${uuidA}`,
        projectId: "order",
        concernIds: ["core"],
        schemaId,
      };
      const markdown = renderWorkItemSourceMarkdown(metadata, "Canonical source");
      const parsed = parseWorkItemSourceMarkdown(
        `work_${uuidA}.md`,
        hashA,
        markdown,
      );
      expect(parsed.metadata).toEqual(metadata);
      expect(parsed.title).toBe("Canonical source");
      expect(workItemKindForSchema(parsed.metadata.schemaId)).toBe(kind);
    }
  });

  it("keeps historical R1 authority pins isolated from current v2 delivery authoring", () => {
    const historicalChange = stageTemplateForSchema("change-v1", "R1");
    const historicalDefect = stageTemplateForSchema("defect-v1", "R1");
    const currentChange = stageTemplateForSchema("change-v2", "R1");
    const currentDefect = stageTemplateForSchema("defect-v2", "R1");

    const historicalInvestigation = stageTemplateForSchema("investigation-v1", "R1");
    const historicalAudit = stageTemplateForSchema("audit-v1", "R1");
    const currentInvestigation = stageTemplateForSchema("investigation-v2", "R1");
    const currentAudit = stageTemplateForSchema("audit-v2", "R1");

    expect(historicalChange).toContain("GW-DOC-LIFECYCLE-CONTEXT-V1");
    expect(historicalDefect).toContain("GW-DOC-LIFECYCLE-CONTEXT-V1");
    expect(historicalInvestigation).toContain("GW-DOC-LIFECYCLE-CONTEXT-V1");
    expect(historicalAudit).toContain("GW-DOC-LIFECYCLE-CONTEXT-V1");
    expect(currentChange).toContain("GW-DOC-LIFECYCLE-CONTEXT-V2");
    expect(currentDefect).toContain("GW-DOC-LIFECYCLE-CONTEXT-V2");
    expect(currentInvestigation).toContain("GW-DOC-LIFECYCLE-CONTEXT-V2");
    expect(currentAudit).toContain("GW-DOC-LIFECYCLE-CONTEXT-V2");
    expect(currentChange).not.toContain("GW-DOC-LIFECYCLE-CONTEXT-V1");
    expect(currentDefect).not.toContain("GW-DOC-LIFECYCLE-CONTEXT-V1");
    expect(currentInvestigation).not.toContain("GW-DOC-LIFECYCLE-CONTEXT-V1");
    expect(currentAudit).not.toContain("GW-DOC-LIFECYCLE-CONTEXT-V1");
  });

  it("extracts exact pinned and explicitly declared stage authority identities", () => {
    const template = stageTemplateForSchema("change-v2", "R1")!;
    const additional = template.replace(" -->", ", POLICY%3Aexact%20version -->");
    expect(stageDocumentAuthorityRefs("change-v2", "R1", additional)).toEqual([
      "GW-DOC-WORK-LIFECYCLE-V1", "GW-DOC-LIFECYCLE-CONTEXT-V2", "POLICY:exact version",
    ]);
    expect(() => stageDocumentAuthorityRefs("change-v2", "R1", template.replace("change-r1-v2", "change-r1-v1")))
      .toThrow("exact pinned template");
    expect(() => stageDocumentAuthorityRefs("change-v2", "R1", template.replace(", GW-DOC-LIFECYCLE-CONTEXT-V2", "")))
      .toThrow("missing pinned AuthorityRef");
    expect(() => stageDocumentAuthorityRefs("change-v2", "R1", template.replace(" -->", ", GW-DOC-WORK-LIFECYCLE-V1 -->")))
      .toThrow("duplicate AuthorityRef");
    for (const token of ["%ZZ", "POLICY:raw", "%41", ""]) {
      expect(() => stageDocumentAuthorityRefs("change-v2", "R1", template.replace(" -->", ", " + token + " -->")))
        .toThrow();
    }
  });

  it("binds every current v2 stage template to current lifecycle context", () => {
    for (const schemaId of ["change-v2", "defect-v2"] as const) {
      for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"] as const) {
        const template = stageTemplateForSchema(schemaId, stage);
        expect(template).not.toBeNull();
        expect(template).toContain("GW-DOC-LIFECYCLE-CONTEXT-V2");
        expect(template).not.toContain("GW-DOC-LIFECYCLE-CONTEXT-V1");
      }
    }
    for (const schemaId of ["investigation-v2", "audit-v2"] as const) {
      const template = stageTemplateForSchema(schemaId, "R1");
      expect(template).toContain("GW-DOC-LIFECYCLE-CONTEXT-V2");
      expect(template).not.toContain("GW-DOC-LIFECYCLE-CONTEXT-V1");
      expect(stageTemplateForSchema(schemaId, "R2")).toBeNull();
    }
  });

  it("carries the complete S7 design-content contract in current delivery templates", () => {
    const change = stageTemplateForSchema("change-v2", "DESIGN");
    const defect = stageTemplateForSchema("defect-v2", "DESIGN");

    expect(change).toContain("## Existing capability/reuse, behavior to replace, and necessary new concepts");
    expect(change).toContain("## Decisions/rationale/rejected alternatives");
    expect(defect).toContain("## Existing capability/reuse, incorrect behavior to delete/replace, and necessary new concepts");
    expect(defect).toContain("## Rejected alternatives/rationale");
  });

  it("carries the complete S8-S10 PLAN contract only in current delivery templates", () => {
    const change = stageTemplateForSchema("change-v2", "PLAN");
    const defect = stageTemplateForSchema("defect-v2", "PLAN");
    const historical = stageTemplateForSchema("change-v1", "PLAN");

    expect(change).not.toBeNull();
    expect(defect).not.toBeNull();
    expect(historical).not.toBeNull();

    for (const heading of [
      "## Requirement/design traceability",
      "## Module ownership/decomposition constraints and architecture-feedback checkpoints",
      "## Expected production and test/validation surface",
      "## Completion evidence",
      "## Minimum-change forecast",
      "## Canonical order-tasks block",
    ]) {
      expect(change).toContain(heading);
      expect(defect).toContain(heading);
    }
    expect(change).toContain("## Verification contract");
    expect(defect).toContain("## Verification contract including reproduction/regression/preservation");
    expect(change).toContain("GW-DOC-SPECIFICATION-STANDARD-V2");
    expect(defect).toContain("GW-DOC-SPECIFICATION-STANDARD-V2");

    expect(historical).not.toContain(
      "## Module ownership/decomposition constraints and architecture-feedback checkpoints",
    );
    expect(historical).not.toContain("## Minimum-change forecast");

    expect(() =>
      validateStageDocumentStructure("change-v2", "PLAN", change!)
    ).not.toThrow();
    expect(() =>
      validateStageDocumentStructure(
        "change-v2",
        "PLAN",
        change!.replace("## Completion evidence\n", ""),
      )
    ).toThrow(/missing ordered section/);
  });

  it("projects the exact human body and preserves exact metadata bytes during body recomposition", () => {
    const metadata = {
      formatVersion: 1 as const,
      id: `work_${uuidA}`,
      projectId: "order",
      concernIds: ["core"],
      schemaId: "change-v1" as const,
    };
    const rendered = renderWorkItemSourceMarkdown(metadata, "Human body");
    const renderedParsed = parseWorkItemSourceMarkdown(
      `work_${uuidA}.md`,
      hashA,
      rendered,
    );
    expect(renderedParsed.bodyMarkdown).toBe(
      rendered.slice(rendered.indexOf("\n---\n") + "\n---\n".length),
    );

    const envelope = [
      "---",
      `{ "schemaId": "change-v1", "concernIds": ["core"], "projectId": "order", "id": "work_${uuidA}", "formatVersion": 1 }`,
      "---",
      "",
    ].join("\n");
    const exact = envelope + renderedParsed.bodyMarkdown;
    const changedBody = renderedParsed.bodyMarkdown.replace(
      "## Current context\n",
      "## Current context\nBody-only edit.\n",
    );
    const recomposed = recomposeWorkItemSourceBody(exact, changedBody);
    expect(recomposed.slice(0, envelope.length)).toBe(envelope);
    expect(recomposed.slice(envelope.length)).toBe(changedBody);
    expect(() => recomposeWorkItemSourceBody(
      exact,
      changedBody.replace("## Evidence/references", "## Missing evidence"),
    )).toThrow(/missing ordered section/);
  });

  it("requires exact ordered section-heading lines rather than fuzzy heading text", () => {
    const metadata = {
      formatVersion: 1 as const,
      id: `work_${uuidA}`,
      projectId: "order",
      concernIds: ["core"],
      schemaId: "change-v1" as const,
    };
    const valid = renderWorkItemSourceMarkdown(metadata, "Exact headings");
    expect(() => parseWorkItemSourceMarkdown(
      `work_${uuidA}.md`,
      hashA,
      valid.replace("## Current context", "paragraph mentioning ## Current context"),
    )).toThrow(/missing ordered section/);
    expect(() => parseWorkItemSourceMarkdown(
      `work_${uuidA}.md`,
      hashA,
      valid.replace(
        "## Current context",
        "## Current context\n\n## Current context",
      ),
    )).toThrow(/duplicate section/);
  });

  it("classifies duplicate stable source ids deterministically", () => {
    const metadata = {
      formatVersion: 1 as const,
      id: `work_${uuidA}`,
      projectId: "order",
      concernIds: ["core"],
      schemaId: "change-v1" as const,
    };
    const markdown = renderWorkItemSourceMarkdown(metadata, "Duplicate");
    const first = parseWorkItemSourceMarkdown(`work_${uuidA}.md`, hashA, markdown);
    const second = parseWorkItemSourceMarkdown("nested/duplicate.md", hashB, markdown);
    expect(duplicateWorkItemSourceIds([first, second])).toEqual([`work_${uuidA}`]);
  });

  it("enforces v2 stage structure without reinterpreting v1 pins", () => {
    const valid = [
      stageTemplateForSchema("defect-v2", "R2")!.split("\n")[0]!,
      "# Requirements",
      "",
      "## Proven defect/root cause",
      "",
      "## Functional authority disposition ledger",
      "",
      "| Requirement | Disposition | Canonical owner |",
      "|---|---|---|",
      "| Preserve canonical document ownership | REFERENCE | GW-P1-DOC-CANONICALITY |",
      "",
      "## Expected corrected behavior",
      "",
      "## Behavior that must remain unchanged",
      "",
      "## Acceptance proving the original defect",
      "",
      "## Regression/preservation acceptance",
      "",
      "## Scope/exclusions",
      "",
      "## Open product/authority questions",
      "",
    ].join("\n");
    expect(() =>
      validateStageDocumentStructure("defect-v2", "R2", valid)
    ).not.toThrow();
    expect(() =>
      validateStageDocumentStructure(
        "defect-v2",
        "R2",
        valid.replace("## Functional authority disposition ledger\n", ""),
      )
    ).toThrow(/missing ordered section/);
    expect(() =>
      validateStageDocumentStructure(
        "defect-v2",
        "R2",
        valid.replace(
          "| Preserve canonical document ownership | REFERENCE | GW-P1-DOC-CANONICALITY |",
          "|  |  |  |",
        ),
      )
    ).toThrow(/requires at least one requirement row/);
    expect(() =>
      validateStageDocumentStructure(
        "defect-v2",
        "R2",
        valid.replace("| REFERENCE |", "| COPY |"),
      )
    ).toThrow(/must be REFERENCE, DELTA or LOCAL/);
    expect(() =>
      validateStageDocumentStructure(
        "defect-v2",
        "R2",
        valid.replace(
          "GW-P1-DOC-CANONICALITY",
          "not-a-canonical-owner",
        ),
      )
    ).toThrow(/requires a GW-\* canonical owner/);
    expect(() =>
      validateStageDocumentStructure(
        "defect-v2",
        "R2",
        valid.replace(
          "| Preserve canonical document ownership | REFERENCE | GW-P1-DOC-CANONICALITY |",
          "| Package-local defect acceptance | LOCAL | — |",
        ),
      )
    ).not.toThrow();
    expect(
      authorityDispositionOwnerRefs("defect-v2", "R2", valid),
    ).toEqual(["GW-P1-DOC-CANONICALITY"]);
    expect(
      authorityDispositionOwnerRefs(
        "defect-v2",
        "R2",
        valid.replace(
          "| Preserve canonical document ownership | REFERENCE | GW-P1-DOC-CANONICALITY |",
          "| Package-local defect acceptance | LOCAL | — |",
        ),
      ),
    ).toEqual([]);
    expect(() =>
      validateStageDocumentStructure("defect-v1", "R2", "# legacy\n")
    ).not.toThrow();
  });

  it("owns kind defaults and R1 completion admissibility in the source catalog", () => {
    expect(defaultSchemaForKind("CHANGE")).toBe("change-v2");
    expect(defaultSchemaForKind("DEFECT")).toBe("defect-v2");
    expect(defaultSchemaForKind("INVESTIGATION")).toBe("investigation-v2");
    expect(defaultSchemaForKind("AUDIT")).toBe("audit-v2");
    const investigationOutcomes = [
      "INVESTIGATION_COMPLETE",
      "DUPLICATE",
      "ALREADY_SATISFIED",
    ] as const;
    expect(allowedR1CompletionsForSchema("investigation-v1")).toEqual(investigationOutcomes);
    expect(allowedR1CompletionsForSchema("investigation-v2")).toEqual(investigationOutcomes);
    expect(allowedR1CompletionsForSchema("audit-v1")).not.toContain("CONFIRMED");
    expect(allowedR1CompletionsForSchema("audit-v2")).toEqual([
      "AUDIT_COMPLETE",
      "DUPLICATE",
      "ALREADY_SATISFIED",
    ]);
    expect(stageTemplateForSchema("investigation-v2", "R2")).toBeNull();
    expect(stageTemplateForSchema("audit-v2", "R2")).toBeNull();
  });

  it("classifies current source changes without daemon-owned policy", () => {
    const existing = baseWorkItem();
    const metadata = {
      formatVersion: 1 as const,
      id: existing.id,
      projectId: existing.projectId,
      concernIds: existing.concernIds,
      schemaId: existing.schemaId,
    };
    const markdown = renderWorkItemSourceMarkdown(metadata, existing.title);
    const unchanged = parseWorkItemSourceMarkdown(existing.sourcePath, existing.sourceSha256, markdown);
    expect(classifyExistingWorkItemSource(existing, unchanged, false)).toEqual({
      tag: "ACCEPT",
      disposition: "UNCHANGED",
    });
    expect(classifyExistingWorkItemSource(
      existing,
      { ...unchanged, path: "nested/moved.md" },
      false,
    )).toEqual({
      tag: "REJECT",
      code: "INVALID_SOURCE",
      detail: "WorkItem source is not at its deterministic repository path",
    });
    expect(classifyExistingWorkItemSource(
      existing,
      { ...unchanged, sha256: hashB },
      false,
    )).toEqual({
      tag: "ACCEPT",
      disposition: "UPDATED",
    });
    expect(classifyExistingWorkItemSource(
      { ...existing, stage: "R1" },
      {
        ...unchanged,
        metadata: { ...unchanged.metadata, schemaId: "defect-v1" },
        sha256: hashB,
      },
      true,
    )).toMatchObject({
      tag: "REJECT",
      code: "SOURCE_RECLASSIFICATION_BLOCKED",
    });
    const completed = {
      ...existing,
      stage: "COMPLETE" as const,
      status: "COMPLETE" as const,
      outcome: "DUPLICATE" as const,
    };
    expect(classifyExistingWorkItemSource(
      completed,
      { ...unchanged, sha256: hashB },
      true,
    )).toMatchObject({
      tag: "REJECT",
      code: "COMPLETED_SOURCE_CHANGED",
    });
  });

  it("owns linked-remediation and concern-resolution policy as pure typed rules", () => {
    const parent = {
      ...baseWorkItem(),
      schemaId: "investigation-v1" as const,
      stage: "COMPLETE" as const,
      status: "COMPLETE" as const,
      outcome: "INVESTIGATION_COMPLETE" as const,
    };
    expect(linkedRemediationIsAllowed(parent, "order", "change-v1")).toBe(true);
    expect(linkedRemediationIsAllowed(parent, "order", "defect-v1")).toBe(true);
    expect(linkedRemediationIsAllowed(parent, "order", "audit-v1")).toBe(false);
    expect(linkedRemediationIsAllowed(parent, "other", "change-v1")).toBe(false);
    for (const schemaId of ["investigation-v1", "investigation-v2", "audit-v1", "audit-v2"] as const) {
      const outcomes = allowedR1CompletionsForSchema(schemaId);
      for (const outcome of ["DUPLICATE", "ALREADY_SATISFIED", "INVESTIGATION_COMPLETE", "AUDIT_COMPLETE"] as const) {
        for (const childSchemaId of ["change-v1", "change-v2", "defect-v1", "defect-v2"] as const) {
          expect(linkedRemediationIsAllowed({ ...parent, schemaId, outcome }, "order", childSchemaId))
            .toBe(outcomes.includes(outcome));
        }
      }
    }
    expect(linkedRemediationIsAllowed({ ...parent, stage: "R1", outcome: null }, "order", "change-v2")).toBe(false);
    expect(linkedRemediationIsAllowed({ ...parent, schemaId: "change-v2", outcome: "ALREADY_SATISFIED" }, "order", "change-v2")).toBe(false);
    expect(linkedRemediationIsAllowed({ ...parent, outcome: null }, "order", "change-v2")).toBe(false);

    const manifest = ProjectManifestSchema.parse({
      version: 1,
      projectId: "order",
      authority: { p1: [], p2: [], p3: [], p4: [], p5: [], p6: [] },
      refs: {},
      governance: { fitness: {} },
      concerns: {
        core: { authority: [], paths: ["src/core/**"], gates: [] },
      },
      verification: {},
    });
    expect(unresolvedConcernIdsForProject(["core"], manifest)).toEqual([]);
    expect(unresolvedConcernIdsForProject(["missing", "core"], manifest)).toEqual(["missing"]);
  });

  it("rejects persisted kind and unknown metadata from portable source grammar", () => {
    const id = `work_${uuidA}`;
    const invalid = [
      "---",
      JSON.stringify({
        formatVersion: 1,
        id,
        projectId: "order",
        concernIds: ["core"],
        schemaId: "change-v1",
        kind: "CHANGE",
      }, null, 2),
      "---",
      "# Invalid duplicate kind",
      "",
      "## Requested outcome",
      "",
      "## Current context",
      "",
      "## Constraints/non-goals",
      "",
      "## Evidence/references",
      "",
    ].join("\n");
    expect(() => parseWorkItemSourceMarkdown(`${id}.md`, hashA, invalid)).toThrow();
  });

  it("rejects self-linked portable source metadata at the pure parser", () => {
    const id = `work_${uuidA}`;
    expect(() => renderWorkItemSourceMarkdown({
      formatVersion: 1,
      id,
      projectId: "order",
      concernIds: ["core"],
      schemaId: "change-v1",
      derivedFromWorkItemId: id,
    }, "Self linked")).not.toThrow();

    const markdown = renderWorkItemSourceMarkdown({
      formatVersion: 1,
      id,
      projectId: "order",
      concernIds: ["core"],
      schemaId: "change-v1",
      derivedFromWorkItemId: id,
    }, "Self linked");
    expect(() => parseWorkItemSourceMarkdown(id + ".md", hashA, markdown))
      .toThrow(/must not equal/);
  });
});


describe("release version ownership", () => {
  it("derives the runtime version from package.json", () => {
    const packageJson = JSON.parse(readFileSync("package.json", "utf8")) as {
      version: string;
    };
    expect(orderVersion).toBe(packageJson.version);
    expect(orderVersion).toMatch(/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/);
  });
});


describe("closed Workbench workflow-state kernel", () => {
  const stageRun = (
    status: Run["status"] = "RUNNING",
    stage: "R1" | "R2" | "DESIGN" | "PLAN" | "R3" = "R1",
    attempt = 1,
  ): Run =>
    RunSchema.parse({
      ...baseRun(),
      id: `run_${uuidB}`,
      executionTaskId: null,
      stage,
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status,
      attempt,
      terminalClassification: status === "FAILED" ? "PROVIDER_FAILURE" : null,
      endedAt:
        status === "COMPLETED" ||
        status === "BLOCKED" ||
        status === "FAILED" ||
        status === "CANCELLED"
          ? "2026-11-11T03:31:00.000Z"
          : null,
    });

  const stageStarted = (run: Run, sequence = 1) =>
    RunEventSchema.parse({
      id: `event_${uuidA}`,
      runId: run.id,
      sequence,
      occurredAt: "2026-11-11T03:30:00.000Z",
      event: {
        tag: "STAGE_STARTED",
        stage: run.stage,
        mode: "INTERACTIVE",
        contextHash: hashA,
      },
    });

  // One regression identity per real core transition: a failure points to the
  // exact first illegal or missing step without introducing a test-only state machine.
  const forwardSteps: readonly {
    label: string;
    from: WorkItem["stage"];
    cause: WorkItemTransitionCause;
    to: WorkItem["stage"];
  }[] = [
    { label: "IDEA to Research", from: "IDEA", cause: { tag: "START_RESEARCH" }, to: "R1" },
    { label: "Research to Requirements", from: "R1", cause: { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" } }, to: "R2" },
    { label: "Requirements to Design", from: "R2", cause: { tag: "STAGE_COMPLETED", completion: { stage: "R2", outcome: "ACCEPTED" } }, to: "DESIGN" },
    { label: "Design to Plan", from: "DESIGN", cause: { tag: "STAGE_COMPLETED", completion: { stage: "DESIGN", outcome: "ACCEPTED" } }, to: "PLAN" },
    { label: "Plan to Readiness", from: "PLAN", cause: { tag: "STAGE_COMPLETED", completion: { stage: "PLAN", outcome: "ACCEPTED" } }, to: "R3" },
    { label: "Readiness to signoff", from: "R3", cause: { tag: "STAGE_COMPLETED", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" } }, to: "AWAITING_SIGNOFF" },
    { label: "Signoff to execution", from: "AWAITING_SIGNOFF", cause: { tag: "SIGN_OFF" }, to: "EXECUTION" },
    { label: "Execution to acceptance", from: "EXECUTION", cause: { tag: "EXECUTION_COMPLETED", outcome: "CANDIDATE_DONE" }, to: "AWAITING_ACCEPTANCE" },
    { label: "Verified candidate to terminal", from: "AWAITING_ACCEPTANCE", cause: { tag: "CANDIDATE_VERIFIED" }, to: "COMPLETE" },
  ];

  it.each(forwardSteps)("progression-contract $label", ({ from, cause, to }) => {
    const before = WorkItemSchema.parse({ ...baseWorkItem(), stage: from, status: "ACTIVE", outcome: null });
    const result = transitionWorkItem(before, cause, allowedR1CompletionsForSchema(before.schemaId));
    const expected = {
      stage: to, status: to === "COMPLETE" ? "COMPLETE" : "ACTIVE",
      outcome: to === "COMPLETE" ? "CANDIDATE_DONE" : null,
    };
    expect(result).toEqual(expected);
    expect(WorkItemSchema.parse({ ...before, ...result })).toMatchObject(expected);
  });

  it("progression-contract full path cannot skip an owner or mutate a completed item", () => {
    let current = WorkItemSchema.parse({ ...baseWorkItem(), stage: "IDEA", status: "ACTIVE", outcome: null });
    const visited: WorkItem["stage"][] = [current.stage];
    for (const { label, from, cause, to } of forwardSteps) {
      expect(current.stage, label + " has the expected predecessor").toBe(from);
      const next = transitionWorkItem(current, cause, allowedR1CompletionsForSchema(current.schemaId));
      expect(next.stage, label + " reaches the exact successor").toBe(to);
      current = WorkItemSchema.parse({ ...current, ...next });
      visited.push(current.stage);
    }
    expect(visited).toEqual([
      "IDEA", "R1", "R2", "DESIGN", "PLAN", "R3",
      "AWAITING_SIGNOFF", "EXECUTION", "AWAITING_ACCEPTANCE", "COMPLETE",
    ]);
    expect(current).toMatchObject({ stage: "COMPLETE", status: "COMPLETE", outcome: "CANDIDATE_DONE" });
    expect(() => transitionWorkItem(current, { tag: "START_RESEARCH" })).toThrow(TypeError);
    expect(() => transitionWorkItem(current, { tag: "SIGN_OFF" })).toThrow(TypeError);
  });

  it.each([
    { label: "Research can end as a classified duplicate", from: "R1", status: "ACTIVE", cause: { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "DUPLICATE" } }, to: "COMPLETE", nextStatus: "COMPLETE", outcome: "DUPLICATE" },
    { label: "Readiness can return to Requirements", from: "R3", status: "ACTIVE", cause: { tag: "STAGE_COMPLETED", completion: { stage: "R3", outcome: "RETURN_TO_REQUIREMENTS" } }, to: "R2", nextStatus: "ACTIVE", outcome: null },
    { label: "Signoff can return to Plan", from: "AWAITING_SIGNOFF", status: "ACTIVE", cause: { tag: "STAGE_RETURN", owner: "PLAN" }, to: "PLAN", nextStatus: "ACTIVE", outcome: null },
    { label: "Stage can block", from: "R2", status: "ACTIVE", cause: { tag: "BLOCK_CURRENT_OWNER" }, to: "R2", nextStatus: "BLOCKED", outcome: null },
    { label: "Blocked stage can resume", from: "R2", status: "BLOCKED", cause: { tag: "RESUME_CURRENT_OWNER" }, to: "R2", nextStatus: "ACTIVE", outcome: null },
    { label: "Execution can finish as already satisfied", from: "EXECUTION", status: "ACTIVE", cause: { tag: "EXECUTION_COMPLETED", outcome: "ALREADY_SATISFIED" }, to: "COMPLETE", nextStatus: "COMPLETE", outcome: "ALREADY_SATISFIED" },
    { label: "QA can request another execution", from: "AWAITING_ACCEPTANCE", status: "ACTIVE", cause: { tag: "QA_REVIEW_STARTED" }, to: "EXECUTION", nextStatus: "ACTIVE", outcome: null },
    { label: "QA can hold the candidate", from: "AWAITING_ACCEPTANCE", status: "ACTIVE", cause: { tag: "QA_VERIFICATION_HELD" }, to: "AWAITING_ACCEPTANCE", nextStatus: "BLOCKED", outcome: null },
    { label: "Held QA can resume", from: "AWAITING_ACCEPTANCE", status: "BLOCKED", cause: { tag: "QA_VERIFICATION_RESUMED" }, to: "AWAITING_ACCEPTANCE", nextStatus: "ACTIVE", outcome: null },
    { label: "Held QA can return to Plan", from: "AWAITING_ACCEPTANCE", status: "BLOCKED", cause: { tag: "EXECUTION_RETURN", owner: "PLAN" }, to: "PLAN", nextStatus: "ACTIVE", outcome: null },
  ] satisfies readonly {
    label: string; from: WorkItem["stage"]; status: WorkItem["status"];
    cause: WorkItemTransitionCause; to: WorkItem["stage"];
    nextStatus: WorkItem["status"]; outcome: WorkItem["outcome"];
  }[])("progression-contract $label", ({ from, status, cause, to, nextStatus, outcome }) => {
    const before = WorkItemSchema.parse({ ...baseWorkItem(), stage: from, status, outcome: null });
    const result = transitionWorkItem(before, cause, allowedR1CompletionsForSchema(before.schemaId));
    expect(result).toEqual({ stage: to, status: nextStatus, outcome });
    expect(WorkItemSchema.parse({ ...before, ...result })).toMatchObject(result);
  });

  it.each([
    { label: "Research cannot be started twice", stage: "R1", status: "ACTIVE", cause: { tag: "START_RESEARCH" } },
    { label: "Requirements cannot complete Research", stage: "R2", status: "ACTIVE", cause: { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" } } },
    { label: "Blocked Requirements cannot complete", stage: "R2", status: "BLOCKED", cause: { tag: "STAGE_COMPLETED", completion: { stage: "R2", outcome: "ACCEPTED" } } },
    { label: "Plan cannot skip Readiness and sign off", stage: "PLAN", status: "ACTIVE", cause: { tag: "SIGN_OFF" } },
    { label: "Readiness cannot sign off itself", stage: "R3", status: "ACTIVE", cause: { tag: "SIGN_OFF" } },
    { label: "Signoff cannot execute completion", stage: "AWAITING_SIGNOFF", status: "ACTIVE", cause: { tag: "EXECUTION_COMPLETED", outcome: "CANDIDATE_DONE" } },
    { label: "Execution cannot verify QA before acceptance", stage: "EXECUTION", status: "ACTIVE", cause: { tag: "CANDIDATE_VERIFIED" } },
    { label: "Acceptance cannot sign off again", stage: "AWAITING_ACCEPTANCE", status: "ACTIVE", cause: { tag: "SIGN_OFF" } },
    { label: "Held QA cannot verify a candidate", stage: "AWAITING_ACCEPTANCE", status: "BLOCKED", cause: { tag: "CANDIDATE_VERIFIED" } },
    { label: "Active QA cannot resume an absent hold", stage: "AWAITING_ACCEPTANCE", status: "ACTIVE", cause: { tag: "QA_VERIFICATION_RESUMED" } },
  ] satisfies readonly {
    label: string; stage: WorkItem["stage"]; status: WorkItem["status"];
    cause: WorkItemTransitionCause;
  }[])("progression-contract rejects $label", ({ stage, status, cause }) => {
    const before = WorkItemSchema.parse({ ...baseWorkItem(), stage, status, outcome: null });
    expect(() => transitionWorkItem(before, cause, allowedR1CompletionsForSchema(before.schemaId))).toThrow(TypeError);
  });

  it("routes every lifecycle mutation through the closed transition-cause language", () => {
    const idea = WorkItemSchema.parse({
      ...baseWorkItem(),
      stage: "IDEA",
      status: "ACTIVE",
      outcome: null,
    });
    expect(transitionWorkItem(idea, { tag: "START_RESEARCH" })).toEqual({
      stage: "R1",
      status: "ACTIVE",
      outcome: null,
    });
    expect(transitionWorkItem(idea, { tag: "SOURCE_AUTHORITY_CHANGED" })).toEqual({
      stage: "IDEA",
      status: "ACTIVE",
      outcome: null,
    });
    expect(() =>
      transitionWorkItem(baseWorkItem(), { tag: "START_RESEARCH" }),
    ).toThrow(/IDEA/);

    expect(() => transitionWorkItem(idea, { tag: "BLOCK_CURRENT_OWNER" })).toThrow(/after IDEA/);

    const research = baseWorkItem();
    const plan = WorkItemSchema.parse({
      ...research,
      stage: "PLAN",
      status: "ACTIVE",
      outcome: null,
    });
    expect(transitionWorkItem(plan, { tag: "SOURCE_AUTHORITY_CHANGED" })).toEqual({
      stage: "R1",
      status: "ACTIVE",
      outcome: null,
    });
    expect(
      transitionWorkItem(plan, {
        tag: "LIFECYCLE_ARTIFACT_CHANGED",
        owner: "DESIGN",
      }),
    ).toEqual({
      stage: "DESIGN",
      status: "ACTIVE",
      outcome: null,
    });
    expect(() =>
      transitionWorkItem(research, {
        tag: "LIFECYCLE_ARTIFACT_CHANGED",
        owner: "R3",
      }),
    ).toThrow(/has not been reached/);
    expect(() => transitionWorkItem(idea, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: "R1" }))
      .toThrow(/has not been reached/);
    expect(transitionWorkItem(plan, { tag: "STAGE_RETURN", owner: "R2" }))
      .toEqual({ stage: "R2", status: "ACTIVE", outcome: null });
    expect(transitionWorkItem(WorkItemSchema.parse({ ...plan, status: "BLOCKED" }), {
      tag: "STAGE_RETURN", owner: "DESIGN",
    })).toEqual({ stage: "DESIGN", status: "ACTIVE", outcome: null });
    expect(() => transitionWorkItem(plan, { tag: "STAGE_RETURN", owner: "PLAN" }))
      .toThrow(/earlier reached/);
    expect(() => transitionWorkItem(idea, { tag: "STAGE_RETURN", owner: "R1" }))
      .toThrow(/earlier reached/);
    expect(transitionWorkItem(plan, { tag: "CONFORMANCE_RETURN", owner: "R2" }))
      .toEqual({ stage: "R2", status: "ACTIVE", outcome: null });
    expect(transitionWorkItem(WorkItemSchema.parse({ ...plan, stage: "R3" }), {
      tag: "CONFORMANCE_RETURN", owner: "PLAN",
    })).toEqual({ stage: "PLAN", status: "ACTIVE", outcome: null });
    expect(() => transitionWorkItem(plan, { tag: "CONFORMANCE_RETURN", owner: "PLAN" }))
      .toThrow(/proved earlier upstream owner/);
    expect(() => transitionWorkItem(research, { tag: "CONFORMANCE_RETURN", owner: "R1" }))
      .toThrow(/proved earlier upstream owner/);
    expect(() => transitionWorkItem(WorkItemSchema.parse({ ...plan, status: "BLOCKED" }), {
      tag: "CONFORMANCE_RETURN", owner: "R2",
    })).toThrow(/ACTIVE stage/);
    expect(() => transitionWorkItem(plan, { tag: "CONFORMANCE_RETURN", owner: "R3" }))
      .toThrow(/proved earlier upstream owner/);
    expect(transitionWorkItem(plan, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: "PLAN" }))
      .toEqual({ stage: "PLAN", status: "ACTIVE", outcome: null });

    expect(transitionWorkItem(research, { tag: "BLOCK_CURRENT_OWNER" })).toEqual({
      stage: "R1",
      status: "BLOCKED",
      outcome: null,
    });
    const blocked = WorkItemSchema.parse({ ...research, status: "BLOCKED" });
    expect(transitionWorkItem(blocked, { tag: "RESUME_CURRENT_OWNER" })).toEqual({
      stage: "R1",
      status: "ACTIVE",
      outcome: null,
    });
    expect(() =>
      transitionWorkItem(blocked, { tag: "BLOCK_CURRENT_OWNER" }),
    ).toThrow(/requires ACTIVE/);
    expect(() =>
      transitionWorkItem(research, { tag: "RESUME_CURRENT_OWNER" }),
    ).toThrow(/requires BLOCKED/);
    expect(
      transitionWorkItem(research, {
        tag: "STAGE_COMPLETED",
        completion: { stage: "R1", outcome: "CONFIRMED" },
      }, ["CONFIRMED"]),
    ).toEqual({ stage: "R2", status: "ACTIVE", outcome: null });

    expect(() =>
      transitionWorkItem(blocked, {
        tag: "STAGE_COMPLETED",
        completion: { stage: "R1", outcome: "CONFIRMED" },
      }, ["CONFIRMED"]),
    ).toThrow(/requires ACTIVE/);

    const awaiting = WorkItemSchema.parse({
      ...research,
      stage: "AWAITING_SIGNOFF",
      status: "ACTIVE",
    });
    expect(transitionWorkItem(awaiting, { tag: "SOURCE_AUTHORITY_CHANGED" })).toEqual({
      stage: "R1",
      status: "ACTIVE",
      outcome: null,
    });
    expect(transitionWorkItem(awaiting, { tag: "SIGN_OFF" })).toEqual({
      stage: "EXECUTION",
      status: "ACTIVE",
      outcome: null,
    });
    expect(transitionWorkItem(awaiting, { tag: "STAGE_RETURN", owner: "R3" }))
      .toEqual({ stage: "R3", status: "ACTIVE", outcome: null });
    expect(() => transitionWorkItem(awaiting, { tag: "CONFORMANCE_RETURN", owner: "PLAN" }))
      .toThrow(/ACTIVE stage/);
    expect(
      transitionWorkItem(awaiting, {
        tag: "RECONCILE_AUTHORITY",
        owner: "DESIGN",
      }),
    ).toEqual({
      stage: "DESIGN",
      status: "ACTIVE",
      outcome: null,
    });

    const execution = WorkItemSchema.parse({
      ...research,
      stage: "EXECUTION",
      status: "ACTIVE",
    });
    expect(
      transitionWorkItem(execution, { tag: "EXECUTION_RETURN", owner: "DESIGN" }),
    ).toEqual({ stage: "DESIGN", status: "ACTIVE", outcome: null });
    expect(
      transitionWorkItem(execution, {
        tag: "EXECUTION_COMPLETED",
        outcome: "CANDIDATE_DONE",
      }),
    ).toEqual({
      stage: "AWAITING_ACCEPTANCE",
      status: "ACTIVE",
      outcome: null,
    });
    expect(() =>
      transitionWorkItem(WorkItemSchema.parse({ ...execution, status: "BLOCKED" }), {
        tag: "EXECUTION_COMPLETED",
        outcome: "CANDIDATE_DONE",
      }),
    ).toThrow(/ACTIVE/);
    const acceptance = WorkItemSchema.parse({...execution,stage:"AWAITING_ACCEPTANCE"});
    expect(transitionWorkItem(acceptance,{tag:"CANDIDATE_VERIFIED"})).toEqual({
      stage:"COMPLETE",status:"COMPLETE",outcome:"CANDIDATE_DONE",
    });
    expect(transitionWorkItem(acceptance,{tag:"QA_REVIEW_STARTED"})).toEqual({
      stage:"EXECUTION",status:"ACTIVE",outcome:null,
    });
    expect(transitionWorkItem(execution,{tag:"EXECUTION_COMPLETED",outcome:"ALREADY_SATISFIED"})).toEqual({
      stage:"COMPLETE",status:"COMPLETE",outcome:"ALREADY_SATISFIED",
    });
    expect(()=>transitionWorkItem(execution,{tag:"CANDIDATE_VERIFIED"})).toThrow();
    expect(() =>
      transitionWorkItem(research, {
        tag: "EXECUTION_RETURN",
        owner: "R1",
      }),
    ).toThrow(/EXECUTION owner/);
    expect(() =>
      transitionWorkItem(research, {
        tag: "EXECUTION_COMPLETED",
        outcome: "ALREADY_SATISFIED",
      }),
    ).toThrow(/EXECUTION owner/);
    expect(() => transitionWorkItem(execution, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: "PLAN" }))
      .toThrow(/not editable/);
    expect(() => transitionWorkItem(execution, { tag: "CONFORMANCE_RETURN", owner: "PLAN" }))
      .toThrow(/ACTIVE stage/);
    expect(() => transitionWorkItem(execution, { tag: "STAGE_RETURN", owner: "PLAN" }))
      .toThrow(/earlier reached/);
    const complete = WorkItemSchema.parse({ ...execution, stage: "COMPLETE", status: "COMPLETE", outcome: "CANDIDATE_DONE" });
    expect(transitionWorkItem(complete, { tag: "SOURCE_AUTHORITY_CHANGED" }))
      .toEqual({ stage: "COMPLETE", status: "COMPLETE", outcome: "CANDIDATE_DONE" });
    expect(() => transitionWorkItem(complete, { tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: "PLAN" }))
      .toThrow(/no mutable lifecycle owner/);
    expect(() =>
      transitionWorkItem(research, { tag: "SIGN_OFF" }),
    ).toThrow(/AWAITING_SIGNOFF/);
    expect(() =>
      transitionWorkItem(research, {
        tag: "RECONCILE_AUTHORITY",
        owner: "R1",
      }),
    ).toThrow(/exact earlier stale owner/);
  });

  it("admits human Return only for exact settled, held, pending-entry and sign-off owners", () => {
    const run = stageRun("RUNNING", "R2");
    const workItem = WorkItemSchema.parse({ ...baseWorkItem(), id: run.workItemId, stage: "R2" });
    const started = stageStarted(run);
    const final = RunEventSchema.parse({
      id: `event_${uuidB}`, runId: run.id, sequence: 2, occurredAt: "2026-11-11T03:30:01.000Z",
      event: { tag: "AGENT_MESSAGE_FINAL", text: "R2 is ready for your direction.", evidence: [] },
    });
    const input = (owner: WorkItem, attempt: Run, history: readonly RunEvent[]): StageDecisionInput => ({
      workItem: owner, run: attempt, runs: [attempt], events: history, artifacts: [], completion: null,
      expectedRunEventSequence: history.at(-1)?.sequence ?? 0,
      draftInput: { workItemId: attempt.workItemId, stage: owner.stage === "AWAITING_SIGNOFF" ? "R3" : "R2",
        runs: [attempt], events: history },
      reachedStages: new Set(["R1", "R2", "DESIGN", "PLAN", "R3"]),
    });
    const decision = { tag: "RETURN", returnTo: "R1", reason: "Reconsider Research" } as const;
    expect(stageReturnIsAdmitted(input(workItem, run, [started, final]), decision)).toBe(true);
    expect(stageDecisionIsAdmitted(input(workItem, run, [started, final]), decision)).toBe(true);
    expect(stageReturnIsAdmitted(input(workItem, run, [started]), decision)).toBe(false);
    expect(stageReturnIsAdmitted(input(workItem, run, [started, final]), {
      ...decision, returnTo: "R2",
    })).toBe(false);
    const waiting = RunSchema.parse({ ...run, status: "WAITING_FOR_INPUT" });
    const request = RunEventSchema.parse({
      ...final, event: { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which requirement?" },
    });
    expect(stageReturnIsAdmitted(input(workItem, waiting, [started, request]), decision)).toBe(true);
    const answer = RunEventSchema.parse({
      id: "event_88888888-8888-4888-8888-888888888888", runId: run.id, sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: { tag: "HUMAN_INPUT_RECEIVED", requestEventId: null, text: "Continue after the settled reply" },
    });
    const hold = RunEventSchema.parse({
      id: "event_99999999-9999-4999-8999-999999999999", runId: run.id, sequence: 4,
      occurredAt: "2026-11-11T03:30:03.000Z",
      event: { tag: "STAGE_CONTINUATION_HELD",
        operation: { tag: "LINKED", predecessorRunId: run.id, predecessorEventId: answer.id },
        classification: "PRECONDITION_FAILED", detail: "Continuation prerequisite unavailable", evidence: [] },
    });
    expect(stageReturnIsAdmitted(input({ ...workItem, status: "BLOCKED" }, run,
      [started, final, answer, hold]), decision)).toBe(true);
    const blocked = stageRun("BLOCKED", "R2");
    expect(stageReturnIsAdmitted(input({ ...workItem, status: "BLOCKED" }, blocked, [started]), decision)).toBe(true);
    expect(stageReturnIsAdmitted(input(workItem, blocked, [started]), decision)).toBe(false);
    const accepted = RunEventSchema.parse({
      ...final, event: { tag: "STAGE_DECISION_RECORDED", owningStage: "R2",
        decision: { tag: "RETURN", returnTo: "R1", reason: "Already returned" } },
    });
    expect(stageReturnIsAdmitted(input(workItem, run, [started, accepted]), decision)).toBe(false);
    const terminalR3 = stageRun("COMPLETED", "R3");
    const signoff = WorkItemSchema.parse({ ...workItem, stage: "AWAITING_SIGNOFF" });
    const r3Start = stageStarted(terminalR3);
    const artifactRefId = `artifact_${uuidA}` as ArtifactRef["id"];
    const r3Completion = RunEventSchema.parse({
      id: `event_${uuidB}`, runId: terminalR3.id, sequence: 2, occurredAt: "2026-11-11T03:30:01.000Z",
      event: { tag: "STAGE_COMPLETED", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" },
        artifactRefIds: [artifactRefId] },
    });
    const r3Conformance = RunEventSchema.parse({
      id: `event_${uuidC}`, runId: terminalR3.id, sequence: 3, occurredAt: "2026-11-11T03:30:02.000Z",
      event: { tag: "CONFORMANCE_PASSED", stage: "R3", outputArtifactRefIds: [artifactRefId],
        contextHash: terminalR3.contextHash, evidence: [] },
    });
    const r3Proof = [r3Start, r3Completion, r3Conformance];
    expect(stageReturnIsAdmitted(input(signoff, terminalR3, r3Proof), {
      tag: "RETURN", returnTo: "PLAN", reason: "Return to implementation planning",
    })).toBe(true);
    expect(stageReturnIsAdmitted(input(signoff, terminalR3, r3Proof), {
      tag: "RETURN", returnTo: "R3", reason: "Revisit readiness",
    })).toBe(true);
    expect(stageReturnIsAdmitted(input(signoff, terminalR3, [r3Start]), {
      tag: "RETURN", returnTo: "PLAN", reason: "No completed R3 proof",
    })).toBe(false);
    expect(stageReturnIsAdmitted(input({ ...signoff, status: "BLOCKED" }, terminalR3,
      r3Proof), decision)).toBe(false);

    const predecessor = stageRun("CANCELLED", "PLAN");
    const predecessorStart = stageStarted(predecessor);
    const priorDecision = RunEventSchema.parse({
      id: `event_${uuidB}`, runId: predecessor.id, sequence: 2, occurredAt: "2026-11-11T03:30:01.000Z",
      event: { tag: "STAGE_DECISION_RECORDED", owningStage: "PLAN",
        decision: { tag: "RETURN", returnTo: "DESIGN", reason: "Correct design" } },
    });
    const entry = RunEventSchema.parse({
      id: `event_${uuidC}`, runId: predecessor.id, sequence: 3, occurredAt: "2026-11-11T03:30:02.000Z",
      event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
        from: "PLAN", to: "DESIGN", cause: { tag: "RETURN", decisionEventId: priorDecision.id } },
    });
    const pendingOwner = WorkItemSchema.parse({ ...workItem, stage: "DESIGN" });
    const pending: StageDecisionInput = {
      workItem: pendingOwner, run: predecessor, runs: [predecessor],
      events: [predecessorStart, priorDecision, entry], artifacts: [], completion: null,
      expectedRunEventSequence: 3, draftInput: { workItemId: predecessor.workItemId, stage: "DESIGN",
        runs: [predecessor], events: [predecessorStart, priorDecision, entry] },
      reachedStages: new Set(["R1", "R2", "DESIGN", "PLAN"]),
    };
    expect(stageReturnIsAdmitted(pending, { tag: "RETURN", returnTo: "R2", reason: "Correct requirements" })).toBe(true);
    for (const role of ["BUILDER", "REVIEWER"] as const) {
      const terminalExecution = RunSchema.parse({
        ...predecessor,
        stage: "EXECUTION",
        mode: "UNATTENDED",
        role,
        executionTaskId: `task_${uuidA}`,
        triggerEventId: role === "REVIEWER" ? `event_${uuidA}` : null,
      });
      expect(stageReturnIsAdmitted({ ...pending, run: terminalExecution, runs: [terminalExecution] }, {
        tag: "RETURN", returnTo: "R2", reason: "Execution Run cannot control pending stage entry",
      })).toBe(false);
    }
    const foreignControllingRun = RunSchema.parse({ ...predecessor, workItemId: `work_${uuidC}` });
    expect(stageReturnIsAdmitted({ ...pending, run: foreignControllingRun, runs: [foreignControllingRun] }, {
      tag: "RETURN", returnTo: "R2", reason: "Foreign WorkItem cannot control pending stage entry",
    })).toBe(false);
    expect(stageReturnIsAdmitted({ ...pending, expectedRunEventSequence: 2 }, {
      tag: "RETURN", returnTo: "R2", reason: "Stale sequence",
    })).toBe(false);
    const historicalDesign = RunSchema.parse({
      ...stageRun("CANCELLED", "DESIGN"), id: "run_44444444-4444-4444-8444-444444444444",
    });
    expect(stageReturnIsAdmitted({ ...pending, runs: [predecessor, historicalDesign] }, {
      tag: "RETURN", returnTo: "R2", reason: "Historical DESIGN attempt is not a new entry",
    })).toBe(true);
    const successor = RunSchema.parse({
      ...stageRun("RUNNING", "DESIGN"), id: "run_55555555-5555-4555-8555-555555555555",
    });
    const consumedStart = RunEventSchema.parse({
      id: "event_66666666-6666-4666-8666-666666666666", runId: successor.id, sequence: 1,
      occurredAt: "2026-11-11T03:30:03.000Z",
      event: { tag: "STAGE_STARTED", stage: "DESIGN", mode: "INTERACTIVE", contextHash: hashA,
        entryEventId: entry.id, initialEntry: true },
    });
    expect(stageReturnIsAdmitted({ ...pending, runs: [predecessor, successor],
      events: [...pending.events, consumedStart] }, {
      tag: "RETURN", returnTo: "R2", reason: "Successor already admitted",
    })).toBe(false);
    const pendingHold = RunEventSchema.parse({
      id: "event_77777777-7777-4777-8777-777777777777", runId: predecessor.id, sequence: 4,
      occurredAt: "2026-11-11T03:30:04.000Z",
      event: { tag: "STAGE_CONTINUATION_HELD", operation: { tag: "ENTRY", entryEventId: entry.id },
        classification: "PRECONDITION_FAILED", detail: "Entry prerequisite unavailable", evidence: [] },
    });
    expect(stageReturnIsAdmitted({ ...pending, workItem: { ...pendingOwner, status: "BLOCKED" },
      events: [...pending.events, pendingHold], expectedRunEventSequence: 4 }, {
      tag: "RETURN", returnTo: "R2", reason: "Return during blocked entry admission",
    })).toBe(true);
  });

  it("derives PROCESSING, OPEN, REQUIRED_INPUT and CLOSED from canonical Run history", () => {
    const running = stageRun();
    const started = stageStarted(running);
    expect(stageRunInteraction(running, [started])).toEqual({ tag: "PROCESSING" });

    const message = RunEventSchema.parse({
      id: `event_${uuidB}`,
      runId: running.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:30:01.000Z",
      event: { tag: "AGENT_MESSAGE_FINAL", text: "Ready", evidence: [] },
    });
    const mismatchedModeStarted = RunEventSchema.parse({
      ...started,
      id: "event_12121212-1212-4121-8121-121212121212",
      event: {
        tag: "STAGE_STARTED",
        stage: running.stage,
        mode: "UNATTENDED",
        contextHash: hashA,
      },
    });
    expect(() => stageRunInteraction(running, [mismatchedModeStarted]))
      .toThrow(/exactly one linked STAGE_STARTED/);
    const selfLinkedStarted = RunEventSchema.parse({
      ...started,
      id: "event_13131313-1313-4131-8131-131313131313",
      event: {
        tag: "STAGE_STARTED",
        stage: running.stage,
        mode: running.mode,
        contextHash: hashA,
        continuedFromRunId: running.id,
      },
    });
    expect(() => stageRunInteraction(running, [selfLinkedStarted]))
      .toThrow(/exactly one linked STAGE_STARTED/);
    expect(() => stageRunInteraction(running, [message, started]))
      .toThrow(/strictly ordered/);
    expect(stageRunInteraction(running, [started, message])).toEqual({ tag: "OPEN" });
    const noFinalOutcome = RunEventSchema.parse({
      ...message,
      event: { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } },
    });
    expect(stageRunInteraction(running, [started, noFinalOutcome])).toEqual({ tag: "PROCESSING" });
    expect(stageRunInputIsAdmitted(running, [started], null)).toBe(false);
    expect(stageRunInputIsAdmitted(running, [started, message], null)).toBe(true);
    expect(stageRunInputIsAdmitted(running, [started, message], started.id)).toBe(false);
    expect(stageInputIsAdmitted({ tag: "OPEN" }, null)).toBe(true);
    expect(stageInputIsAdmitted({ tag: "OPEN" }, `event_${uuidC}` as RunEventId)).toBe(false);

    const request = RunEventSchema.parse({
      id: `event_${uuidC}`,
      runId: running.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:30:01.000Z",
      event: { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Clarify?" },
    });
    const waiting = RunSchema.parse({ ...running, status: "WAITING_FOR_INPUT" });
    expect(stageRunInteraction(waiting, [started, request])).toEqual({
      tag: "REQUIRED_INPUT",
      requestEventId: request.id,
    });
    expect(stageInputIsAdmitted(
      { tag: "REQUIRED_INPUT", requestEventId: request.id },
      request.id,
    )).toBe(true);
    expect(stageInputIsAdmitted(
      { tag: "REQUIRED_INPUT", requestEventId: request.id },
      null,
    )).toBe(false);

    expect(stageRunInputIsAdmitted(waiting, [started, request], request.id)).toBe(true);
    expect(stageRunInputIsAdmitted(waiting, [started, request], null)).toBe(false);
    const owner = WorkItemSchema.parse({ ...baseWorkItem(), id: running.workItemId, stage: "R1" });
    expect(ordinaryStageStartIsAdmitted(owner, [])).toBe(false);
    expect(ordinaryStageStartIsAdmitted({ ...owner, stage: "IDEA" }, [])).toBe(true);
    expect(ordinaryStageStartIsAdmitted(owner, [running])).toBe(false);
    expect(stageRecoveryStartIsAdmitted(owner, [waiting], { tag: "REQUIRED_INPUT", requestEventId: request.id },
      { tag: "NONE" }, { tag: "NONE" }, { tag: "CURRENT" }, [started, request])).toBe(false);
    expect(stagePredecessorInteractionIsAdmitted(waiting, { tag: "REQUIRED_INPUT", requestEventId: request.id }, true)).toBe(true);
    expect(stageRecoveryStartIsAdmitted(owner, [waiting], { tag: "REQUIRED_INPUT", requestEventId: request.id },
      { tag: "NONE" }, { tag: "NONE" }, { tag: "STALE", owner: "R1" }, [started, request])).toBe(false);
    const required = stageRunInteraction(waiting, [started, request]);
    const requiredDraft = {
      workItemId: owner.id, stage: "R1" as const, runs: [waiting], events: [started, request],
    };
    expect(authorityReturnIsAdmitted(owner, [waiting], {tag:"NONE"}, required, false, requiredDraft)).toBe(true);
    expect(authorityReturnIsAdmitted(owner, [waiting], {tag:"NONE"}, required, true, requiredDraft)).toBe(false);
    expect(authorityReturnIsAdmitted(owner, [waiting], {tag:"NONE"}, required, false, null)).toBe(false);
    for (const status of ["FAILED", "BLOCKED", "CANCELLED"] as const) {
      const terminal = stageRun(status);
      const recovery = deriveRecoveryDisposition(owner, [terminal], {tag:"CURRENT"}, []);
      expect(ordinaryStageStartIsAdmitted(owner, [terminal])).toBe(false);
      expect(stagePredecessorInteractionIsAdmitted(terminal, {tag:"CLOSED"}, false)).toBe(true);
      expect(stagePredecessorInteractionIsAdmitted(terminal, {tag:"CLOSED"}, true)).toBe(status !== "CANCELLED");
      expect(stageRecoveryStartIsAdmitted(owner, [terminal], {tag:"CLOSED"}, {tag:"NONE"}, recovery, {tag:"CURRENT"}, [])).toBe(true);
      expect(stageRecoveryStartIsAdmitted(owner, [terminal], {tag:"CLOSED"}, {tag:"PENDING",proposalEventId:request.id}, recovery, {tag:"CURRENT"}, [])).toBe(false);
    }
    expect(stagePredecessorInteractionIsAdmitted(running, {tag:"OPEN"}, false)).toBe(false);
    const failed = stageRun("FAILED");
    const independentInput = {
      workItem: owner,
      runs: [failed],
      events: [] as RunEvent[],
      recovery: { tag: "RETRY_CURRENT_STAGE" as const },
      interaction: { tag: "CLOSED" as const },
      proposal: { tag: "NONE" as const },
      currentness: { tag: "CURRENT" as const },
      independentPredecessor: failed.id,
    };
    expect(selectAdmittedStartCommand(independentInput))
      .toEqual({ mode: "INTERACTIVE", expectedTerminalRunId: failed.id });
    expect(selectAdmittedStartCommand({
      ...independentInput, proposal: { tag: "PENDING", proposalEventId: request.id },
    })).toBeNull();
    expect(selectAdmittedStartCommand({
      ...independentInput, currentness: { tag: "STALE", owner: "R1" },
    })).toBeNull();
    expect(selectAdmittedStartCommand({
      ...independentInput, runs: [failed, RunSchema.parse({ ...running, id: `run_${uuidD}` })],
    })).toBeNull();
    expect(selectAdmittedStartCommand({
      ...independentInput, independentPredecessor: `run_${uuidD}`,
    })).toBeNull();
    expect(selectAdmittedStartCommand({
      ...independentInput, workItem: { ...owner, status: "BLOCKED" },
    })).toBeNull();
    expect(nonExecutionResumeIsAdmitted({...owner,status:"BLOCKED"}, [])).toBe(true);
    expect(nonExecutionResumeIsAdmitted({...owner,status:"BLOCKED"}, [running])).toBe(false);
    const answer = RunEventSchema.parse({
      id: `event_${uuidD}`,
      runId: running.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: { tag: "HUMAN_INPUT_RECEIVED", requestEventId: request.id, text: "Answer" },
    });
    expect(stageRunInteraction(running, [started, request, answer])).toEqual({
      tag: "PROCESSING",
    });

    const duplicateAnswer = RunEventSchema.parse({
      id: "event_55555555-5555-4555-8555-555555555555",
      runId: running.id,
      sequence: 4,
      occurredAt: "2026-11-11T03:30:03.000Z",
      event: {
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: request.id,
        text: "Duplicate answer",
      },
    });
    expect(() =>
      stageRunInteraction(running, [started, request, answer, duplicateAnswer]),
    ).toThrow(/exact current required request/);

    const unknownAnswer = RunEventSchema.parse({
      id: "event_66666666-6666-4666-8666-666666666666",
      runId: running.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:30:01.000Z",
      event: {
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: "event_77777777-7777-4777-8777-777777777777",
        text: "Unknown answer",
      },
    });
    expect(() =>
      stageRunInteraction(running, [started, unknownAnswer]),
    ).toThrow(/exact current required request/);

    const freeFormDuringRequest = RunEventSchema.parse({
      id: "event_88888888-8888-4888-8888-888888888888",
      runId: running.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: {
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: null,
        text: "Bypass required request",
      },
    });
    expect(() =>
      stageRunInteraction(
        running,
        [started, request, freeFormDuringRequest],
      ),
    ).toThrow(/cannot bypass/);

    const secondRequest = RunEventSchema.parse({
      id: "event_99999999-9999-4999-8999-999999999999",
      runId: running.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: {
        tag: "HUMAN_INPUT_REQUESTED",
        category: "INFORMATION",
        question: "Second unresolved request?",
      },
    });
    expect(() =>
      stageRunInteraction(
        RunSchema.parse({ ...running, status: "WAITING_FOR_INPUT" }),
        [started, request, secondRequest],
      ),
    ).toThrow(/multiple unresolved input requests/);

    const closed = stageRun("CANCELLED");
    expect(stageRunInteraction(closed, [])).toEqual({ tag: "CLOSED" });
  });

  it("rejects contradictory STAGE provider-result batches before persistence", () => {
    const run = stageRun();
    const prior = [stageStarted(run)];
    const completion = {
      tag: "STAGE_COMPLETED",
      completion: { stage: "R1", outcome: "CONFIRMED" },
      artifactRefIds: [],
    } as const;
    const request = {
      tag: "HUMAN_INPUT_REQUESTED",
      category: "INFORMATION",
      question: "Clarify?",
    } as const;
    const proposal = {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: "docs/r1.md",
      baseSha256: null,
      role: "R1",
      authorityLayer: "P1",
      unifiedDiff: "--- a/docs/r1.md\n+++ b/docs/r1.md\n@@ -1 +1 @@\n-old\n+new\n",
      rationale: "Update research",
    } as const;

    const message = {
      tag: "AGENT_MESSAGE_FINAL",
      text: "I updated the proposed lifecycle material.",
      evidence: [],
    } as const;

    expect(stageProviderBatchRejectionCode(run, prior, [])).toBe("EMPTY_BATCH");
    expect(() => validateStageProviderTurn(run, prior, [])).toThrow(/non-empty/);
    expect(stageProviderBatchRejectionCode(run, prior, [request, completion]))
      .toBe("MULTIPLE_CONTROLS");
    expect(() =>
      validateStageProviderTurn(run, prior, [request, completion]),
    ).toThrow(/contradictory/);
    // CL-SD02/CL-SD01: a required question is a control, while a draft is
    // material. They coexist in one complete batch; block/completion still
    // cannot be paired with a draft.
    expect(stageProviderBatchRejectionCode(run, prior, [request, proposal])).toBe(null);
    expect(() =>
      validateStageProviderTurn(run, prior, [request, proposal, message]),
    ).not.toThrow();
    expect(stageProviderBatchRejectionCode(run, prior, [message, proposal, {
      tag: "STAGE_BLOCKED", reason: "blocked", owningStage: "R1",
    }])).toBe("PROPOSAL_WITH_CONTROL");
    expect(stageProviderBatchRejectionCode(run, prior, [message, proposal, completion]))
      .toBe("PROPOSAL_WITH_CONTROL");
    const outcome = {
      tag: "STAGE_OUTCOME_PROPOSED" as const,
      completion: { stage: "R1" as const, outcome: "CONFIRMED" as const },
    };
    expect(stageProviderBatchRejectionCode(run, prior, [message, proposal, outcome])).toBe(null);
    expect(() => validateStageProviderTurn(run, prior, [message, proposal, outcome])).not.toThrow();
    expect(stageProviderBatchRejectionCode(run, prior, [outcome])).toBe("OPEN_REQUIRES_AGENT_MESSAGE");
    expect(stageProviderBatchRejectionCode(run, prior, [{ ...message, text: " " }, outcome]))
      .toBe("OPEN_REQUIRES_AGENT_MESSAGE");
    expect(stageProviderBatchRejectionCode(run, prior, [outcome, outcome]))
      .toBe("MULTIPLE_STAGE_OUTCOMES");
    expect(stageProviderBatchRejectionCode(run, prior, [request, outcome]))
      .toBe("MULTIPLE_CONTROLS");
    expect(stageProviderBatchRejectionCode(run, prior, [outcome, completion]))
      .toBe("MULTIPLE_CONTROLS");
    expect(stageProviderBatchRejectionCode(run, prior, [{
      ...outcome, completion: { stage: "R2", outcome: "ACCEPTED" },
    }, message])).toBe("COMPLETION_STAGE_MISMATCH");
    expect(stageProviderBatchRejectionCode(run, prior, [proposal]))
      .toBe("OPEN_REQUIRES_AGENT_MESSAGE");
    expect(() =>
      validateStageProviderTurn(run, prior, [proposal]),
    ).toThrow(/requires exactly one non-blank agent message/);
    expect(() =>
      validateStageProviderTurn(run, prior, [message, proposal]),
    ).not.toThrow();

    // CL-SD01: a replacement is a complete diff naming the exact current head.
    // A retained CREATED without the field is inspection history, never a head.
    expect(RunEventPayloadSchema.safeParse(proposal).success).toBe(true);
    const draftPayload = (supersedes: RunEventId | null) => ({
      ...proposal,
      supersedesProposalEventId: supersedes,
    });
    const draftEvent = (id: string, sequence: number, supersedes: RunEventId | null): RunEvent =>
      RunEventSchema.parse({
        id, runId: run.id, sequence, occurredAt: "2026-11-11T03:30:01.000Z",
        event: draftPayload(supersedes),
      });
    const head = draftEvent("event_aaaa0001-0000-4000-8000-000000000001", 2, null);
    const historical = draftEvent("event_aaaa0002-0000-4000-8000-000000000002", 2, null);
    const historicalEncoding = { ...historical, event: proposal };
    expect(RunEventSchema.safeParse(historicalEncoding).success).toBe(true);
    const variants = [
      { label: "first draft", priorEvents: prior, draft: draftPayload(null), code: null },
      { label: "exact current head", priorEvents: [...prior, head], draft: draftPayload(head.id), code: null },
      { label: "stale head", priorEvents: [...prior, head], draft: draftPayload(historical.id), code: "STALE_DRAFT_SUPERSESSION" },
    ] as const;
    for (const variant of variants) {
      expect(
        stageProviderBatchRejectionCode(run, variant.priorEvents, [message, variant.draft]),
        variant.label,
      ).toBe(variant.code);
    }
    const supersessionInput = (events: readonly RunEvent[]) => ({
      workItemId: run.workItemId, stage: "R1" as const, runs: [run], events,
    });
    const headInput = supersessionInput([...prior, head]);
    expect(proposalSupersessionIsAdmitted(supersessionInput(prior), draftPayload(null), run)).toBe(true);
    expect(proposalSupersessionIsAdmitted(headInput, draftPayload(head.id), run)).toBe(true);
    expect(proposalSupersessionIsAdmitted(headInput, draftPayload(historical.id), run)).toBe(false);
    expect(proposalSupersessionIsAdmitted(headInput, proposal, run)).toBe(false);
    expect(proposalSupersessionIsAdmitted(headInput, draftPayload(head.id),
      RunSchema.parse({ ...run, workItemId: `work_${uuidB}` }))).toBe(false);
    expect(proposalSupersessionIsAdmitted(headInput, { ...draftPayload(head.id), role: "R2" }, run))
      .toBe(false);
    expect(proposalSupersessionIsAdmitted(headInput, {
      ...draftPayload(head.id), targetPath: "docs/other.md",
    }, run)).toBe(false);
    expect(proposalSupersessionIsAdmitted(headInput, {
      ...draftPayload(head.id), baseSha256: hashB,
    }, run)).toBe(false);
    const intent = RunEventSchema.parse({
      id: "event_aaaa0003-0000-4000-8000-000000000003", runId: run.id, sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: head.id },
    });
    expect(stageProviderBatchRejectionCode(run, [...prior, head, intent], [message, draftPayload(head.id)]))
      .toBe("STALE_DRAFT_SUPERSESSION");
    expect(() =>
      validateStageProviderTurn(run, prior, [{
        ...proposal,
        role: "PLAN",
      }, message]),
    ).toThrow(/role must equal/);
    expect(stageProviderBatchRejectionCode(run, prior, [{
      ...message,
      text: "   ",
    }])).toBe("OPEN_REQUIRES_AGENT_MESSAGE");
    expect(stageProviderBatchRejectionCode(run, prior, [message, message]))
      .toBe("MULTIPLE_AGENT_MESSAGES");
  });

  it("derives durable proposal decision and adoption-in-progress from canonical events", () => {
    const run = stageRun();
    const decisionInput = (events: readonly RunEvent[]) => ({
      workItemId: run.workItemId, stage: "R1" as const, runs: [run], events,
    });
    const proposal = RunEventSchema.parse({
      id: `event_${uuidA}`,
      runId: run.id,
      sequence: 1,
      occurredAt: "2026-11-11T03:30:00.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: "docs/r1.md",
        baseSha256: null,
        role: "R1",
        authorityLayer: "P1",
        unifiedDiff: "--- a/docs/r1.md\n+++ b/docs/r1.md\n@@ -1 +1 @@\n-old\n+new\n",
        rationale: "Update research",
        supersedesProposalEventId: null,
      },
    });
    const requested = RunEventSchema.parse({
      id: `event_${uuidB}`,
      runId: run.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:30:01.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId: proposal.id,
      },
    });
    const adopted = RunEventSchema.parse({
      id: `event_${uuidC}`,
      runId: run.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: proposal.id,
        disposition: "ADOPTED",
        adoptedArtifactRefId: `artifact_${uuidA}`,
      },
    });
    const rejected = RunEventSchema.parse({
      id: `event_${uuidD}`,
      runId: run.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: proposal.id,
        disposition: "REJECTED",
        adoptedArtifactRefId: null,
      },
    });
    const secondProposal = RunEventSchema.parse({
      id: "event_55555555-5555-4555-8555-555555555555",
      runId: run.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:30:01.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: "docs/r1-alt.md",
        baseSha256: null,
        role: "R1",
        authorityLayer: "P1",
        unifiedDiff: "--- /dev/null\n+++ b/docs/r1-alt.md\n@@ -0,0 +1 @@\n+new\n",
        rationale: "Contradictory second proposal",
        supersedesProposalEventId: null,
      },
    });
    const duplicateAdoption = RunEventSchema.parse({
      id: "event_66666666-6666-4666-8666-666666666666",
      runId: run.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId: proposal.id,
      },
    });
    const duplicateDisposition = RunEventSchema.parse({
      id: "event_77777777-7777-4777-8777-777777777777",
      runId: run.id,
      sequence: 4,
      occurredAt: "2026-11-11T03:30:03.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: proposal.id,
        disposition: "ADOPTED",
        adoptedArtifactRefId: `artifact_${uuidA}`,
      },
    });
    const unknownControl = RunEventSchema.parse({
      id: "event_88888888-8888-4888-8888-888888888888",
      runId: run.id,
      sequence: 4,
      occurredAt: "2026-11-11T03:30:03.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId: "event_99999999-9999-4999-8999-999999999999",
      },
    });

    expect(deriveProposalDecision(decisionInput([proposal]))).toEqual({
      tag: "PENDING",
      proposalEventId: proposal.id,
    });

    // A question, its exact answer and a working draft are orthogonal facts:
    // the draft stays the single pending head while the turn settles to OPEN.
    const started = RunEventSchema.parse({
      id: "event_aaaa0004-0000-4000-8000-000000000004", runId: run.id, sequence: 1,
      occurredAt: "2026-11-11T03:30:00.000Z",
      event: { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hashA },
    });
    const draft = RunEventSchema.parse({
      ...proposal, id: "event_aaaa0005-0000-4000-8000-000000000005", sequence: 2,
      event: { ...proposal.event, supersedesProposalEventId: null },
    });
    const question = RunEventSchema.parse({
      id: "event_aaaa0006-0000-4000-8000-000000000006", runId: run.id, sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which target?" },
    });
    const response = RunEventSchema.parse({
      id: "event_aaaa0007-0000-4000-8000-000000000007", runId: run.id, sequence: 4,
      occurredAt: "2026-11-11T03:30:03.000Z",
      event: { tag: "HUMAN_INPUT_RECEIVED", requestEventId: question.id, text: "Use docs/r1.md." },
    });
    const settled = RunEventSchema.parse({
      id: "event_aaaa0008-0000-4000-8000-000000000008", runId: run.id, sequence: 5,
      occurredAt: "2026-11-11T03:30:04.000Z",
      event: { tag: "AGENT_MESSAGE_FINAL", text: "Draft refined with your answer.", evidence: [] },
    });
    const coexisting = [started, draft, question, response, settled];
    expect(stageRunInteraction(run, coexisting)).toEqual({ tag: "OPEN" });
    expect(stageRunInputIsAdmitted(run, coexisting, null)).toBe(true);
    expect(stageRunCancellationIsAdmitted(run, coexisting)).toBe(true);
    expect(deriveProposalDecision(decisionInput(coexisting))).toEqual({
      tag: "PENDING", proposalEventId: draft.id,
    });

    expect(deriveProposalDecision(decisionInput([proposal, requested]))).toEqual({
      tag: "ADOPTION_IN_PROGRESS",
      proposalEventId: proposal.id,
    });
    expect(deriveProposalDecision(decisionInput([proposal, requested, adopted]))).toEqual({
      tag: "NONE",
    });
    expect(deriveProposalDecision(decisionInput([proposal, rejected]))).toEqual({
      tag: "NONE",
    });
    expect(() =>
      deriveProposalDecision(decisionInput([proposal, secondProposal])),
    ).toThrow(/multiple unaccepted heads/);
    expect(() =>
      deriveProposalDecision(decisionInput([proposal, requested, duplicateAdoption])),
    ).toThrow(/duplicate adoption intent/);
    expect(() =>
      deriveProposalDecision(decisionInput([
        proposal,
        requested,
        adopted,
        duplicateDisposition,
      ])),
    ).toThrow(/duplicate disposition/);
    expect(() =>
      deriveProposalDecision(decisionInput([proposal, requested, rejected])),
    ).toThrow(/rejected proposal cannot have adoption intent/);
    expect(() =>
      deriveProposalDecision(decisionInput([proposal, adopted])),
    ).toThrow(/requires durable adoption intent/);
    expect(() =>
      deriveProposalDecision(decisionInput([proposal, unknownControl])),
    ).toThrow(/lacks its exact prior proposal/);
  });

  it("keeps coordinator activity observational for STAGE interaction settlement", () => {
    const run = stageRun();
    const started = stageStarted(run);
    const activity = RunEventSchema.parse({
      id: `event_${uuidB}`,
      runId: run.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:30:01.000Z",
      event: {
        tag: "AGENT_ACTIVITY_RECORDED",
        category: "READING",
        summary: "Reading current lifecycle material",
        resource: "docs/r1.md",
      },
    });
    expect(stageRunInteraction(run, [started, activity])).toEqual({ tag: "PROCESSING" });
  });

  it("admits STAGE cancellation only while no lifecycle proposal owns attention", () => {
    const run = stageRun();
    const decisionInput = (events: readonly RunEvent[]) => ({
      workItemId: run.workItemId, stage: "R1" as const, runs: [run], events,
    });
    const started = stageStarted(run);
    expect(stageRunCancellationIsAdmitted(run, [started])).toBe(true);

    const proposal = RunEventSchema.parse({
      id: `event_${uuidB}`,
      runId: run.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:30:01.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: "docs/r1.md",
        baseSha256: null,
        role: "R1",
        authorityLayer: "P1",
        unifiedDiff: "--- a/docs/r1.md\n+++ b/docs/r1.md\n@@ -1 +1 @@\n-old\n+new\n",
        rationale: "Update research",
        supersedesProposalEventId: null,
      },
    });
    // A pending draft is material, not an owned intent: cancel and input remain
    // admitted until a durable publication intent owns the exact draft.
    expect(stageRunCancellationIsAdmitted(run, [started, proposal])).toBe(true);
    const owner = WorkItemSchema.parse({ ...baseWorkItem(), id: run.workItemId, stage: "R1" });
    const pending = deriveProposalDecision(decisionInput([started, proposal]));
    expect(stageProposalDecisionIsCurrent(owner, run.id, run.id, { tag: "OPEN" }, pending, proposal.id)).toBe(true);
    expect(stageProposalDecisionIsCurrent(owner, run.id, null, { tag: "OPEN" }, pending, proposal.id)).toBe(false);
    expect(authorityReturnIsAdmitted(owner, [run], pending, { tag: "OPEN" }, false, null)).toBe(false);
    const exactDraft = decisionInput([started, proposal]);
    expect(authorityReturnIsAdmitted(owner, [run], pending, { tag: "OPEN" }, false, exactDraft)).toBe(true);
    // The claimed proposal phase and actual draft lineage must agree.
    expect(authorityReturnIsAdmitted(owner, [run], {tag:"NONE"}, {tag:"OPEN"}, false, exactDraft)).toBe(false);
    const pendingSave = RunEventSchema.parse({
      id: `event_${uuidD}`, runId: run.id, sequence: 3,
      occurredAt: "2026-11-11T03:30:03.000Z",
      event: {
        tag: "STAGE_SAVE_REQUESTED", entryEventId: null, owningStage: "R1",
        target: {tag: "SOURCE"}, baseSha256: hashA, postimageSha256: hashB,
        expectedRunId: run.id, expectedRunEventSequence: 2, discardProposalEventId: proposal.id,
      },
    });
    expect(authorityReturnIsAdmitted(owner, [run], pending, {tag:"OPEN"}, false,
      { ...exactDraft, events: [...exactDraft.events, pendingSave] })).toBe(false);
    expect(authorityReturnIsAdmitted(owner, [run], pending, { tag: "OPEN" }, true, exactDraft)).toBe(false);
    expect(authorityReturnIsAdmitted(owner, [run], pending, { tag: "PROCESSING" }, false, exactDraft)).toBe(false);
    expect(authorityReturnIsAdmitted(owner, [run], pending, { tag: "REQUIRED_INPUT", requestEventId: started.id }, false, exactDraft)).toBe(true);
    expect(authorityReturnIsAdmitted(owner, [run], pending, { tag: "OPEN" }, false,
      { ...exactDraft, stage: "R2" })).toBe(false);
    expect(authorityReturnIsAdmitted(owner, [run], pending, { tag: "OPEN" }, false,
      { ...exactDraft, workItemId: `work_${uuidD}` as WorkItem["id"] })).toBe(false);
    const r2Run = RunSchema.parse({ ...run, stage: "R2" });
    const r2Started = RunEventSchema.parse({ ...started, event: { ...started.event, stage: "R2" } });
    const r2Proposal = RunEventSchema.parse({ ...proposal, event: { ...proposal.event, role: "R2" } });
    const r2Draft = { workItemId: r2Run.workItemId, stage: "R2" as const,
      runs: [r2Run], events: [r2Started, r2Proposal] };
    const r2Pending = deriveProposalDecision(r2Draft);
    const staleOwner = WorkItemSchema.parse({ ...owner, stage: "R2" });
    const selection = {
      workItem: staleOwner, recoveryReady: true, observedStaleOwner: "R1" as const,
      packageStaleOwner: null, currentApproval: null, currentStageRun: r2Run, runs: [r2Run],
      proposal: r2Pending, interaction: { tag: "OPEN" as const }, sourceReconciliation: false,
      draftInput: r2Draft,
    };
    expect(selectAdmittedAuthorityReconciliation(selection)).toEqual({
      expectedOwner: "R1", expectedStage: "R2", expectedRunId: r2Run.id,
    });
    expect(selectAdmittedAuthorityReconciliation({ ...selection, unresolvedSave: true })).toBeNull();
    expect(selectAdmittedAuthorityReconciliation({ ...selection, sourceReconciliation: true })).toBeNull();
    expect(selectAdmittedAuthorityReconciliation({ ...selection, proposal: { tag: "NONE" }, draftInput: null })).toBeNull();
    expect(selectAdmittedAuthorityReconciliation({ ...selection, observedStaleOwner: "R2" })).toBeNull();
    expect(selectAdmittedAuthorityReconciliation({ ...selection, draftInput: exactDraft })).toBeNull();
    expect(proposalEligibilityMatchesCreated(proposal, proposal)).toBe(true);
    expect(proposalEligibilityMatchesCreated(proposal, { ...proposal, sequence: proposal.sequence + 1 })).toBe(false);
    expect(proposalDecisionMatchesPhase(pending, proposal.id, "PENDING")).toBe(true);
    expect(proposalDecisionMatchesPhase(pending, proposal.id, "ADOPTION_IN_PROGRESS")).toBe(false);
    expect(stageRunInputRefusal(run, [started, proposal], null)).toMatch(/current STAGE interaction/);
    const message = RunEventSchema.parse({
      id: "event_bbbb0001-0000-4000-8000-000000000001", runId: run.id, sequence: 2,
      occurredAt: "2026-11-11T03:30:01.000Z",
      event: { tag: "AGENT_MESSAGE_FINAL", text: "Draft ready for your question.", evidence: [] },
    });
    const draft = RunEventSchema.parse({
      ...proposal, id: "event_bbbb0002-0000-4000-8000-000000000002", sequence: 3,
      event: { ...proposal.event, supersedesProposalEventId: null },
    });
    const question = RunEventSchema.parse({
      id: "event_bbbb0003-0000-4000-8000-000000000003", runId: run.id, sequence: 4,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which target?" },
    });
    const response = RunEventSchema.parse({
      id: "event_bbbb0004-0000-4000-8000-000000000004", runId: run.id, sequence: 5,
      occurredAt: "2026-11-11T03:30:03.000Z",
      event: { tag: "HUMAN_INPUT_RECEIVED", requestEventId: question.id, text: "Use docs/r1.md." },
    });
    const settled = RunEventSchema.parse({
      id: "event_bbbb0005-0000-4000-8000-000000000005", runId: run.id, sequence: 6,
      occurredAt: "2026-11-11T03:30:04.000Z",
      event: { tag: "AGENT_MESSAGE_FINAL", text: "Draft refined with your answer.", evidence: [] },
    });
    const pendingTurn = [started, message, draft, question, response, settled];
    expect(stageRunInteraction(run, pendingTurn)).toEqual({ tag: "OPEN" });
    expect(stageRunInputRefusal(run, pendingTurn, null)).toBe(null);
    expect(stageRunInputIsAdmitted(run, pendingTurn, null)).toBe(true);
    expect(stageRunCancellationIsAdmitted(run, pendingTurn)).toBe(true);
    const ownedIntent = RunEventSchema.parse({
      id: "event_bbbb0006-0000-4000-8000-000000000006", runId: run.id, sequence: 7,
      occurredAt: "2026-11-11T03:30:05.000Z",
      event: { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: draft.id },
    });
    const owned = [...pendingTurn, ownedIntent];
    expect(stageRunInputRefusal(run, owned, null)).toMatch(/publication intent/);
    expect(stageRunInputIsAdmitted(run, owned, null)).toBe(false);
    expect(stageRunCancellationIsAdmitted(run, owned)).toBe(false);

    const intent = RunEventSchema.parse({
      id: `event_${uuidD}`, runId: run.id, sequence: 3, occurredAt: proposal.occurredAt,
      event: { tag:"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId:proposal.id },
    });
    const intentHistory = [started, proposal, intent];
    const adopting = deriveProposalDecision(decisionInput(intentHistory));
    expect(proposalDecisionMatchesPhase(adopting, proposal.id, "ADOPTION_IN_PROGRESS")).toBe(true);
    expect(proposalDecisionMatchesPhase(adopting, proposal.id, "PENDING")).toBe(false);
    expect(proposalDecisionMatchesPhase(adopting, started.id, "ADOPTION_IN_PROGRESS")).toBe(false);
    expect(stageRunInputIsAdmitted(run, intentHistory, null)).toBe(false);
    expect(stageRunCancellationIsAdmitted(run, intentHistory)).toBe(false);
    expect(authorityReturnIsAdmitted(owner, [run], adopting, {tag:"OPEN"}, false, decisionInput(intentHistory))).toBe(false);
    expect(authorityReturnIsAdmitted(owner, [run], adopting, {tag:"OPEN"}, false, decisionInput(intentHistory))).toBe(false);

    const disposition = RunEventSchema.parse({
      id: `event_${uuidC}`,
      runId: run.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: proposal.id,
        disposition: "REJECTED",
        adoptedArtifactRefId: null,
      },
    });
    expect(stageRunCancellationIsAdmitted(run, [started, proposal, disposition])).toBe(true);
    expect(authorityReturnIsAdmitted(owner, [run], deriveProposalDecision(decisionInput([started, proposal, disposition])), { tag: "OPEN" }, false, decisionInput([started, proposal, disposition]))).toBe(true);
  });

  it("P0 ACCEPT cannot race a pending stage Save", () => {
    const run = stageRun("RUNNING", "R1");
    const owner = baseWorkItem();
    const started = stageStarted(run);
    const final = RunEventSchema.parse({
      id: `event_${uuidB}`, runId: run.id, sequence: 2, occurredAt: "2026-11-11T03:30:01.000Z",
      event: { tag: "AGENT_MESSAGE_FINAL", text: "Research completed.", evidence: [] },
    });
    const outcome = RunEventSchema.parse({
      id: `event_${uuidC}`, runId: run.id, sequence: 3, occurredAt: "2026-11-11T03:30:02.000Z",
      event: { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } },
    });
    const target = artifact(uuidA, "docs/research.md", "R1", null, hashA);
    const decision = {
      tag: "ACCEPT" as const,
      outcomeEventId: outcome.id,
      target: { tag: "ARTIFACT" as const, artifactRefId: target.id },
    };
    const input = (events: readonly RunEvent[]): StageDecisionInput => ({
      workItem: owner, run, runs: [run], events, artifacts: [target],
      completion: { stage: "R1", outcome: "CONFIRMED" },
      expectedRunEventSequence: events.at(-1)?.sequence ?? 0,
      draftInput: { workItemId: owner.id, stage: "R1", runs: [run], events },
      reachedStages: new Set(["R1"]),
      currentArtifactRefId: target.id,
    });
    expect(stageDecisionIsAdmitted(input([started, final, outcome]), decision)).toBe(true);
    const save = RunEventSchema.parse({
      id: `event_${uuidD}`, runId: run.id, sequence: 4, occurredAt: "2026-11-11T03:30:03.000Z",
      event: {
        tag: "STAGE_SAVE_REQUESTED", entryEventId: null, owningStage: "R1",
        target: { tag: "SOURCE" }, baseSha256: hashA, postimageSha256: hashB,
        expectedRunId: run.id, expectedRunEventSequence: 3, discardProposalEventId: null,
      },
    });
    expect(stageDecisionIsAdmitted(input([started, final, outcome, save]), decision)).toBe(false);
  });

  it("P0 accepted conformance cannot be cancelled or replaced by independent Research", () => {
    const owner = baseWorkItem();
    const original = stageRun("CANCELLED");
    const conformance = RunSchema.parse({
      ...stageRun("RUNNING", "R1", 2),
      id: `run_${uuidC}`,
      startedAt: "2026-11-11T03:32:00.000Z",
    });
    const started = RunEventSchema.parse({
      ...stageStarted(original),
      event: {
        tag: "STAGE_STARTED",
        stage: "R1",
        mode: "INTERACTIVE",
        contextHash: original.contextHash,
        entryEventId: `event_${uuidA}`,
        initialEntry: true,
      },
    });
    const outcome = RunEventSchema.parse({
      id: `event_${uuidB}`,
      runId: original.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:30:20.000Z",
      event: { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } },
    });
    const artifactId = `artifact_${uuidA}`;
    const accepted = RunEventSchema.parse({
      id: `event_${uuidC}`,
      runId: original.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:21.000Z",
      event: {
        tag: "STAGE_DECISION_RECORDED",
        owningStage: "R1",
        decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: { tag: "ARTIFACT", artifactRefId: artifactId } },
      },
    });
    const conformanceStart = RunEventSchema.parse({
      id: `event_${uuidD}`,
      runId: conformance.id,
      sequence: 1,
      occurredAt: "2026-11-11T03:32:00.000Z",
      event: {
        tag: "STAGE_STARTED",
        stage: "R1",
        mode: "INTERACTIVE",
        contextHash: conformance.contextHash,
        entryEventId: started.id,
        initialEntry: false,
        continuedFromRunId: original.id,
        acceptedDecisionEventId: accepted.id,
      },
    });
    const history = [started, outcome, accepted, conformanceStart];
    const input = { workItemId: owner.id, stage: "R1" as const, runs: [original, conformance], events: history };
    expect(unfinishedAcceptedStageDecision(input)?.id).toBe(accepted.id);
    // The instant after durable consent, before a linked successor is
    // admitted, the original OPEN interaction is still an owned conformance
    // operation. It cannot project as an ordinary actionable stage.
    const beforeSuccessor = RunSchema.parse({ ...original, status: "RUNNING", endedAt: null });
    const finalBeforeAccept = RunEventSchema.parse({
      id: "event_41414141-4141-4141-8141-414141414141",
      runId: original.id, sequence: 2, occurredAt: outcome.occurredAt,
      event: { tag: "AGENT_MESSAGE_FINAL", text: "Review the Research outcome.", evidence: [] },
    });
    const acceptedHistory = [
      started,
      finalBeforeAccept,
      RunEventSchema.parse({ ...outcome, sequence: 3 }),
      RunEventSchema.parse({ ...accepted, sequence: 4 }),
    ];
    const acceptedInput = stageDecisionInputForCurrent(
      owner, beforeSuccessor, [beforeSuccessor], acceptedHistory, [], null, new Set(["R1"]),
    );
    expect(acceptedInput).not.toBeNull();
    const stageAttention = deriveCurrentAttention({
      workItem: owner, coherence: "COHERENT", mutationConflict: false,
      stageInteraction: stageRunInteraction(beforeSuccessor, acceptedHistory),
      proposal: { tag: "NONE" }, stageDecisionInput: acceptedInput,
      recovery: { tag: "NONE" }, currentness: { tag: "CURRENT" },
      executionOwner: { tag: "NONE" }, automaticWorkActive: false,
      ordinaryActionAvailable: false,
    });
    expect(stageAttention).toBe("PROCESSING");
    expect(deriveWorkflowRail(owner, new Set(["R1"]), stageAttention, { tag: "NONE" }, "R1")
      .find((row) => row.stage === "R1")?.marker).toBe("PROCESSING");
    // A terminal interrupted predecessor retains the original ACCEPT but
    // offers its admitted recovery, not an uninterruptible processing marker.
    const interrupted = RunSchema.parse({ ...original, status: "CANCELLED" });
    expect(deriveCurrentAttention({
      workItem: owner, coherence: "COHERENT", mutationConflict: false,
      stageInteraction: { tag: "CLOSED" },
      proposal: { tag: "NONE" },
      stageDecisionInput: stageDecisionInputForCurrent(
        owner, interrupted, [interrupted], acceptedHistory, [], null, new Set(["R1"]),
      ),
      recovery: { tag: "RETRY_CURRENT_STAGE" }, currentness: { tag: "CURRENT" },
      executionOwner: { tag: "NONE" }, automaticWorkActive: false,
      ordinaryActionAvailable: false,
    })).toBe("RECOVERY");
    // A matching ACCEPT id is not sufficient: the Run must inherit that
    // consent through the actual same-entry predecessor link.
    // The canonical event schema also rejects an ACCEPT-linked Start with no
    // actual predecessor, before the pure history projection is invoked.
    expect(() => RunEventSchema.parse({
      ...conformanceStart,
      event: { ...conformanceStart.event, continuedFromRunId: undefined },
    })).toThrow(/contradictory stage entry admission/);
    const forgedEntry = RunEventSchema.parse({
      ...conformanceStart,
      event: { ...conformanceStart.event, entryEventId: `event_${uuidB}` },
    });
    expect(() => unfinishedAcceptedStageDecision({
      ...input, events: [started, outcome, accepted, forgedEntry],
    })).toThrow(/differs from its predecessor/);
    // A newer Run row missing its causal Start cannot erase an earlier ACCEPT.
    // Ordinary historical no-Start rows without ACCEPT retain their old admission.
    const missingStart = RunSchema.parse({
      ...conformance,
      id: "run_45454545-4545-4454-8454-454545454545",
      attempt: 3,
      status: "CANCELLED",
      endedAt: "2026-11-11T03:34:00.000Z",
    });
    expect(() => unfinishedAcceptedStageDecision({
      ...input,
      runs: [original, conformance, missingStart],
    })).toThrow(/latest STAGE Run lacks its start in accepted conformance history/);
    expect(unfinishedAcceptedStageDecision({
      workItemId: owner.id,
      stage: "R1",
      runs: [missingStart],
      events: [],
    })).toBeNull();
    // One independent Run must never supersede unfinished ACCEPT, regardless
    // of its persisted terminal/active status. The same causal entry is used
    // for every status: status cannot become a substitute for accepted lineage.
    for (const status of ["RUNNING", "FAILED", "CANCELLED"] as const) {
      const independent = RunSchema.parse({
        ...conformance,
        id: "run_99999999-9999-4999-8999-999999999999",
        attempt: 3,
        status,
        endedAt: status === "RUNNING" ? null : "2026-11-11T03:34:00.000Z",
      });
      const independentStart = RunEventSchema.parse({
        id: "event_88888888-8888-4888-8888-888888888888",
        runId: independent.id,
        sequence: 1,
        occurredAt: "2026-11-11T03:33:59.000Z",
        event: {
          tag: "STAGE_STARTED",
          stage: "R1",
          mode: "INTERACTIVE",
          contextHash: independent.contextHash,
          entryEventId: started.id,
          initialEntry: false,
        },
      });
      expect(() =>
        unfinishedAcceptedStageDecision({
          ...input,
          runs: [original, conformance, independent],
          events: [...history, independentStart],
        }),
      ).toThrow(/bypassed by an independent stage Run/);
    }
    expect(stageRunCancellationIsAdmitted(conformance, [conformanceStart], input)).toBe(false);
    expect(stageRunInputRefusal(conformance, [conformanceStart], null, input)).toMatch(/accepted stage conformance/);

    // An exact provider question must not reopen operator input after ACCEPT.
    const question = RunEventSchema.parse({
      id: "event_aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa",
      runId: conformance.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:32:01.000Z",
      event: { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Please clarify the accepted decision." },
    });
    const waitingConformance = RunSchema.parse({ ...conformance, status: "WAITING_FOR_INPUT" });
    const questionedInput = { ...input, runs: [original, waitingConformance], events: [...history, question] };
    expect(stageRunInteraction(waitingConformance, [conformanceStart, question])).toEqual({
      tag: "REQUIRED_INPUT", requestEventId: question.id,
    });
    expect(stageRunInputRefusal(
      waitingConformance, [conformanceStart, question], question.id, questionedInput,
    )).toMatch(/accepted stage conformance owns this interaction/);
    expect(stageRunInputIsAdmitted(
      waitingConformance, [conformanceStart, question], question.id, questionedInput,
    )).toBe(false);
    // Provider output must settle/hold the admitted conformance turn, not
    // manufacture another human decision or unowned OPEN turn.
    expect(stageProviderBatchRejectionCode(conformance, [conformanceStart], [question.event]))
      .toBe("ACCEPTED_CONFORMANCE_REQUIRES_TERMINAL_CONTROL");
    expect(stageProviderBatchRejectionCode(conformance, [conformanceStart], [
      { tag: "AGENT_MESSAGE_FINAL", text: "Conformance requires more dialogue.", evidence: [] },
    ])).toBe("ACCEPTED_CONFORMANCE_REQUIRES_TERMINAL_CONTROL");
    expect(stageProviderBatchRejectionCode(conformance, [conformanceStart], [
      { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: [artifactId] },
    ])).toBeNull();

    const cancelled = RunSchema.parse({ ...conformance, status: "CANCELLED",
      endedAt: "2026-11-11T03:33:00.000Z" });
    const cancelledRuns = [original, cancelled];
    const cancelledInput = { ...input, runs: cancelledRuns };
    expect(unfinishedAcceptedStageDecision(cancelledInput)?.id).toBe(accepted.id);
    expect(authorityReturnIsAdmitted(owner, cancelledRuns, {tag:"NONE"}, {tag:"CLOSED"}, false,
      cancelledInput)).toBe(false);
    // A lawful replacement inherits the same ACCEPT through the interrupted
    // linked conformance Run, without a second human decision.
    const recovered = RunSchema.parse({
      ...conformance, id: "run_10101010-1010-4010-8010-101010101010",
      attempt: 3, startedAt: "2026-11-11T03:34:00.000Z",
    });
    const recoveredStart = RunEventSchema.parse({
      ...conformanceStart,
      id: "event_20202020-2020-4020-8020-202020202020", runId: recovered.id,
      event: { ...conformanceStart.event, continuedFromRunId: cancelled.id },
    });
    const recoveredInput = {
      ...input, runs: [...cancelledRuns, recovered], events: [...history, recoveredStart],
    };
    expect(unfinishedAcceptedStageDecision(recoveredInput)?.id).toBe(accepted.id);
    expect(stageRunCancellationIsAdmitted(recovered, [recoveredStart], recoveredInput)).toBe(false);
    const recovery = deriveRecoveryDisposition(owner, cancelledRuns, { tag: "CURRENT" }, history);
    expect(recovery).toEqual({ tag: "RETRY_CURRENT_STAGE" });
    // Stale material does not erase the accepted obligation or authorize an
    // authority return while the exact linked conformance is unfinished.
    const stale = { tag: "STALE" as const, owner: "R1" as const };
    expect(deriveRecoveryDisposition(owner, cancelledRuns, stale, history)).toEqual({ tag: "NONE" });
    expect(stageRecoveryStartIsAdmitted(
      owner, cancelledRuns, { tag: "CLOSED" }, { tag: "NONE" },
      { tag: "NONE" }, stale, history,
    )).toBe(false);
    expect(stageRecoveryStartIsAdmitted(
      owner, cancelledRuns, { tag: "CLOSED" }, { tag: "NONE" }, recovery, { tag: "CURRENT" }, history,
    )).toBe(true);
    const commandInput = {
      workItem: owner, runs: cancelledRuns, events: history, recovery,
      interaction: { tag: "CLOSED" as const }, proposal: { tag: "NONE" as const },
      currentness: { tag: "CURRENT" as const }, independentPredecessor: null,
    };
    expect(selectAdmittedStartCommand(commandInput)).toEqual({
      mode: "INTERACTIVE", continueFromRunId: cancelled.id, expectedAdoptedArtifactRefId: artifactId,
    });
    expect(selectAdmittedStartCommand({ ...commandInput, independentPredecessor: cancelled.id })).toBeNull();

    const completed = RunSchema.parse({ ...cancelled, status: "COMPLETED" });
    const completedEvents = [
      ...history,
      RunEventSchema.parse({
        id: `event_55555555-5555-4555-8555-555555555555`,
        runId: conformance.id, sequence: 2, occurredAt: "2026-11-11T03:32:30.000Z",
        event: { tag: "STAGE_COMPLETED",
          completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: [artifactId] },
      }),
      RunEventSchema.parse({
        id: `event_66666666-6666-4666-8666-666666666666`,
        runId: conformance.id, sequence: 3, occurredAt: "2026-11-11T03:32:31.000Z",
        event: { tag: "CONFORMANCE_PASSED", stage: "R1",
          outputArtifactRefIds: [artifactId], contextHash: conformance.contextHash, evidence: [] },
      }),
    ];
    // A completed Run with conformance events is not yet a discharged human
    // ACCEPT unless the exact stage transition was recorded atomically too.
    expect(unfinishedAcceptedStageDecision({
      ...input, runs: [original, completed], events: completedEvents,
    })?.id).toBe(accepted.id);
    const completionEvent = completedEvents.find((event) => event.event.tag === "STAGE_COMPLETED")!;
    const conformanceEvent = completedEvents.find((event) => event.event.tag === "CONFORMANCE_PASSED")!;
    const entry = RunEventSchema.parse({
      id: "event_99999999-9999-4999-8999-999999999999", runId: conformance.id,
      sequence: 4, occurredAt: "2026-11-11T03:32:32.000Z",
      event: {
        tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: started.id,
        from: "R1", to: "R2",
        cause: {
          tag: "CONFORMANCE",
          completionEventId: completionEvent.id, conformanceEventId: conformanceEvent.id,
        },
      },
    });
    const settledHistory = [...completedEvents, entry];
    expect(unfinishedAcceptedStageDecision({
      ...input, runs: [original, completed], events: settledHistory,
    })).toBeNull();
    // A terminal Investigation/Audit outcome has no R2 entry: the Run's
    // completed/conformed events alone must not discharge consent while the
    // canonical WorkItem is still observed at R1.
    const terminalProposed = RunEventSchema.parse({
      ...outcome,
      event: { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "INVESTIGATION_COMPLETE" } },
    });
    const terminalCompleted = RunEventSchema.parse({
      ...completionEvent,
      event: {
        tag: "STAGE_COMPLETED",
        completion: { stage: "R1", outcome: "INVESTIGATION_COMPLETE" },
        artifactRefIds: [artifactId],
      },
    });
    const terminalHistory = [started, terminalProposed, accepted, conformanceStart, terminalCompleted, conformanceEvent];
    expect(unfinishedAcceptedStageDecision({
      ...input, runs: [original, completed], events: terminalHistory,
    })?.id).toBe(accepted.id);
    const wrongOutcome = settledHistory.map((event) =>
      event.event.tag === "STAGE_COMPLETED"
        ? RunEventSchema.parse({
            ...event, event: { ...event.event, completion: { stage: "R1", outcome: "DISPROVEN" } },
          })
        : event,
    );
    expect(unfinishedAcceptedStageDecision({
      ...input, runs: [original, completed], events: wrongOutcome,
    })?.id).toBe(accepted.id);
    const wrongArtifact = settledHistory.map((event) =>
      event.event.tag === "STAGE_COMPLETED"
        ? RunEventSchema.parse({ ...event, event: { ...event.event, artifactRefIds: [`artifact_${uuidB}`] } })
        : event.event.tag === "CONFORMANCE_PASSED"
          ? RunEventSchema.parse({ ...event, event: { ...event.event, outputArtifactRefIds: [`artifact_${uuidB}`] } })
          : event,
    );
    expect(unfinishedAcceptedStageDecision({
      ...input, runs: [original, completed], events: wrongArtifact,
    })?.id).toBe(accepted.id);
    const forgedConformance = settledHistory.map((event) =>
      event.event.tag === "CONFORMANCE_PASSED"
        ? RunEventSchema.parse({ ...event, event: { ...event.event, contextHash: hashB } })
        : event,
    );
    expect(unfinishedAcceptedStageDecision({
      ...input, runs: [original, completed], events: forgedConformance,
    })?.id).toBe(accepted.id);
    const wrongTransition = RunEventSchema.parse({
      ...entry, event: { ...entry.event, to: "R3" },
    });
    expect(unfinishedAcceptedStageDecision({
      ...input, runs: [original, completed], events: [...completedEvents, wrongTransition],
    })?.id).toBe(accepted.id);
    const secondAccept = RunEventSchema.parse({
      ...accepted,
      id: "event_77777777-7777-4777-8777-777777777777",
      runId: cancelled.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:33:00.000Z",
    });
    // A forged second ACCEPT cannot borrow the first Run's outcome.
    expect(() => unfinishedAcceptedStageDecision({
      ...cancelledInput, events: [...history, secondAccept],
    })).toThrow(/accepted stage decision lacks its exact outcome/);
    const secondOutcome = RunEventSchema.parse({
      id: "event_30303030-3030-4030-8030-303030303030",
      runId: cancelled.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:33:00.000Z",
      event: { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } },
    });
    const secondLocalAccept = RunEventSchema.parse({
      ...secondAccept,
      sequence: 3,
      event: {
        tag: "STAGE_DECISION_RECORDED",
        owningStage: "R1",
        decision: { tag: "ACCEPT", outcomeEventId: secondOutcome.id,
          target: { tag: "ARTIFACT", artifactRefId: artifactId } },
      },
    });
    expect(() => unfinishedAcceptedStageDecision({
      ...cancelledInput, events: [...history, secondOutcome, secondLocalAccept],
    })).toThrow(/multiple unfinished human ACCEPT/);
  });

  it("derives lifecycle material maturity only from canonical facts", () => {
    expect(deriveMaterialPresentationState(
      true,
      "UNREACHED",
      { tag: "CURRENT" },
      false,
      false,
    )).toEqual({ tag: "DRAFT" });
    expect(deriveMaterialPresentationState(
      true,
      "CURRENT",
      { tag: "CURRENT" },
      false,
      false,
    )).toEqual({ tag: "UPDATED_VALIDATION_REQUIRED" });
    expect(deriveMaterialPresentationState(
      true,
      "CURRENT",
      { tag: "CURRENT" },
      true,
      false,
    )).toEqual({ tag: "CURRENT" });
    expect(deriveMaterialPresentationState(
      true,
      "REACHED_HISTORICAL",
      { tag: "STALE", owner: "R2" },
      false,
      false,
    )).toEqual({ tag: "STALE", owner: "R2" });
    expect(deriveMaterialPresentationState(
      false,
      "REACHED_HISTORICAL",
      { tag: "CURRENT" },
      true,
      false,
    )).toEqual({ tag: "HISTORICAL" });
    expect(deriveMaterialPresentationState(
      true,
      "REACHED_HISTORICAL",
      { tag: "CURRENT" },
      true,
      true,
    )).toEqual({ tag: "SIGNED_LOCKED" });
    expect(deriveMaterialPresentationState(false, "REACHED_HISTORICAL", { tag: "CURRENT" }, false, true))
      .toEqual({ tag: "SIGNED_LOCKED" });
    expect(() => deriveMaterialPresentationState(false, "UNREACHED", { tag: "CURRENT" }, false, true))
      .toThrow();
  });

  it("scopes stale currentness to the changed owner and downstream stages", () => {
    const stale = { tag: "STALE", owner: "DESIGN" } as const;
    expect(materialCurrentnessForStage(stale, "R1")).toEqual({ tag: "CURRENT" });
    expect(materialCurrentnessForStage(stale, "R2")).toEqual({ tag: "CURRENT" });
    expect(materialCurrentnessForStage(stale, "DESIGN")).toEqual(stale);
    expect(materialCurrentnessForStage(stale, "PLAN")).toEqual(stale);
    expect(materialCurrentnessForStage({ tag: "CURRENT" }, "PLAN"))
      .toEqual({ tag: "CURRENT" });
  });

  it("matches conformance only when the exact current ArtifactRef was covered", () => {
    const current = artifact(uuidA, "docs/r2.md", "R2", "P3", hashA);
    const other = artifact(uuidB, "docs/r2.md", "R2", "P3", hashA);
    const run = stageRun("COMPLETED", "R2");
    const event = RunEventSchema.parse({
      id: `event_${uuidC}`,
      runId: run.id,
      sequence: 1,
      occurredAt: "2026-11-11T03:30:00.000Z",
      event: {
        tag: "CONFORMANCE_PASSED",
        stage: "R2",
        outputArtifactRefIds: [current.id],
        contextHash: run.contextHash,
        evidence: [],
      },
    });
    const completion = RunEventSchema.parse({
      ...event, id: `event_${uuidD}`, sequence: 1,
      event: { tag: "STAGE_COMPLETED", completion: { stage: "R2", outcome: "ACCEPTED" }, artifactRefIds: [current.id] },
    });
    const paired = [{ ...event, sequence: 2 }, completion];
    expect(artifactHasCurrentStageConformance(current, [run], paired)).toBe(true);
    expect(artifactHasCurrentStageConformance(other, [run], paired)).toBe(false);
    expect(artifactHasCurrentStageConformance(current, [run], [event])).toBe(false);
    expect(artifactHasCurrentStageConformance(current, [run], [completion, { ...event, sequence: 0 }])).toBe(false);
    expect(artifactHasCurrentStageConformance(current, [], paired)).toBe(false);
    expect(artifactHasCurrentStageConformance(current, [{ ...run, status: "FAILED" }], paired)).toBe(false);
    expect(artifactHasCurrentStageConformance(current, [{ ...run, workItemId: `work_${uuidB}` }], paired)).toBe(false);
  });

  it("validates exact causal Save custody and distinct historical entry material", () => {
    const workItem = WorkItemSchema.parse({ ...baseWorkItem(), stage: "R1" });
    const owner = stageRun("COMPLETED", "PLAN");
    const run = (id: string, sequence: number, payload: RunEvent["event"]): RunEvent =>
      RunEventSchema.parse({
        id, runId: owner.id, sequence, occurredAt: "2026-11-11T03:30:00.000Z", event: payload,
      });
    const request = run("event_11111111-1111-4111-8111-111111111111", 1, {
      tag: "STAGE_SAVE_REQUESTED", entryEventId: null, owningStage: "PLAN",
      target: { tag: "SOURCE" }, baseSha256: hashA, postimageSha256: hashB,
      expectedRunId: owner.id, expectedRunEventSequence: 0, discardProposalEventId: null,
    });
    const source = run("event_22222222-2222-4222-8222-222222222222", 2, {
      tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null, from: "PLAN", to: "R1",
      cause: { tag: "SOURCE_CHANGED", priorSourceSha256: hashA, sourceSha256: hashB,
        saveRequestEventId: request.id },
    });
    expect(stageEntryHead(workItem, [owner], [request, source])).toEqual(source);
    const reach = deriveReachedStages(workItem, [owner], [request, source], [], []);
    expect(reach.has("PLAN")).toBe(true);
    expect(reach.has("R1")).toBe(true);
    expect(() => stageEntryHead(workItem, [owner], [request, source, source]))
      .toThrow(/duplicate canonical RunEvent identity/);
    const changed = (cause: Extract<RunEvent["event"], { tag: "STAGE_ENTRY_RECORDED" }>["cause"]) =>
      run(source.id, 2, { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
        from: "PLAN", to: "R1", cause });
    expect(() => stageEntryHead(workItem, [owner], [request, changed({
      tag: "SOURCE_CHANGED", priorSourceSha256: hashA, sourceSha256: hashA, saveRequestEventId: request.id,
    })])).toThrow(/stage entry requires positive causal evidence/);
    expect(() => stageEntryHead(workItem, [owner], [request, changed({
      tag: "SOURCE_CHANGED", priorSourceSha256: hashB, sourceSha256: hashA, saveRequestEventId: request.id,
    })])).toThrow(/exact Save custody/);
    const mismatchedRequest = run(request.id, 1, {
      tag: "STAGE_SAVE_REQUESTED", entryEventId: null, owningStage: "PLAN",
      target: { tag: "ARTIFACT", artifactRefId: `artifact_${uuidA}` },
      baseSha256: hashA, postimageSha256: hashB,
      expectedRunId: owner.id, expectedRunEventSequence: 0, discardProposalEventId: null,
    });
    expect(() => stageEntryHead(workItem, [owner], [mismatchedRequest, source]))
      .toThrow(/exact Save custody/);
    const aborted = run("event_33333333-3333-4333-8333-333333333333", 2, {
      tag: "STAGE_SAVE_ABORTED", requestEventId: request.id,
    });
    expect(() => stageEntryHead(workItem, [owner], [request, aborted, { ...source, sequence: 3 }]))
      .toThrow(/exact unsettled Save request/);
    const artifactRequest = mismatchedRequest;
    const artifactEntry = run(source.id, 2, {
      tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null, from: "PLAN", to: "DESIGN",
      cause: { tag: "ARTIFACT_CHANGED", priorArtifactRefId: `artifact_${uuidA}`,
        artifactRefId: `artifact_${uuidB}`, saveRequestEventId: artifactRequest.id },
    });
    expect(stageEntryHead(workItem, [owner], [artifactRequest, artifactEntry])).toEqual(artifactEntry);
    const beforeArtifact = artifact(uuidA, "docs/design.md", "DESIGN", "P4", hashA);
    const afterArtifact = artifact(uuidB, "docs/design.md", "DESIGN", "P4", hashB);
    expect(stageEntryHead(workItem, [owner], [artifactRequest, artifactEntry], [
      beforeArtifact, afterArtifact,
    ])).toEqual(artifactEntry);
    expect(() => stageEntryHead(workItem, [owner], [artifactRequest, artifactEntry], [
      beforeArtifact, { ...afterArtifact, repositoryPath: "docs/elsewhere.md" },
    ])).toThrow(/exact role, path, owner/);
    expect(() => stageEntryHead(workItem, [owner], [
      { ...artifactEntry, event: {
        tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null, from: "PLAN", to: "DESIGN",
        cause: { tag: "ARTIFACT_CHANGED", priorArtifactRefId: `artifact_${uuidA}`,
          artifactRefId: `artifact_${uuidB}`, saveRequestEventId: null },
      } },
    ], [beforeArtifact, afterArtifact])).toThrow(/atomic anchorless admission/);
    expect(() => run(artifactEntry.id, 2, {
      tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null, from: "PLAN", to: "DESIGN",
      cause: { tag: "ARTIFACT_CHANGED",
        priorArtifactRefId: `artifact_${uuidA}`, artifactRefId: `artifact_${uuidA}`,
        saveRequestEventId: artifactRequest.id },
    })).toThrow(/stage entry requires positive causal evidence/);
    const futureTarget = run(artifactEntry.id, 2, {
      tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null, from: "PLAN", to: "R3",
      cause: { tag: "ARTIFACT_CHANGED", priorArtifactRefId: `artifact_${uuidA}`,
        artifactRefId: `artifact_${uuidB}`, saveRequestEventId: artifactRequest.id },
    });
    expect(() => stageEntryHead(workItem, [owner], [artifactRequest, futureTarget]))
      .toThrow(/distinct editable identity/);
  });

  it("validates conformance, explicit Return and classified signed causal entries", () => {
    const item = WorkItemSchema.parse({ ...baseWorkItem(), stage: "R2" });
    const owner = stageRun("COMPLETED", "R2");
    const entry = (id: string, sequence: number, payload: RunEvent["event"]): RunEvent =>
      RunEventSchema.parse({
        id, runId: owner.id, sequence, occurredAt: "2026-11-11T03:30:00.000Z", event: payload,
      });
    const completion = entry("event_11111111-1111-4111-8111-111111111111", 1, {
      tag: "STAGE_COMPLETED", completion: { stage: "R2", outcome: "ACCEPTED" },
      artifactRefIds: [`artifact_${uuidA}`],
    });
    const conformance = entry("event_22222222-2222-4222-8222-222222222222", 2, {
      tag: "CONFORMANCE_PASSED", stage: "R2", contextHash: owner.contextHash,
      outputArtifactRefIds: [`artifact_${uuidA}`], evidence: [],
    });
    const promotion = entry("event_33333333-3333-4333-8333-333333333333", 3, {
      tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null, from: "R2", to: "DESIGN",
      cause: { tag: "CONFORMANCE", completionEventId: completion.id,
        conformanceEventId: conformance.id },
    });
    expect(stageEntryHead(item, [owner], [completion, conformance, promotion])).toEqual(promotion);
    expect(stageEntryProjectionReady([owner], [completion, conformance, promotion])).toBe(true);
    expect(stageEntryProjectionReady([{ ...owner, status: "RUNNING" }], [
      completion, conformance, promotion,
    ])).toBe(false);
    expect(deriveReachedStages(item, [owner], [completion, conformance, promotion], [], []).has("DESIGN"))
      .toBe(true);
    expect(() => stageEntryHead(item, [{ ...owner, status: "RUNNING" }], [
      completion, conformance, promotion,
    ])).toThrow(/exact controlling completion and conformance/);
    const unrelated = RunSchema.parse({ ...owner, id: `run_${uuidB}`, stage: "PLAN" });
    const laterDecision = RunEventSchema.parse({
      id: `event_${uuidD}`, runId: unrelated.id, sequence: 1, occurredAt: completion.occurredAt,
      event: { tag: "STAGE_DECISION_RECORDED", owningStage: "PLAN",
        decision: { tag: "RETURN", returnTo: "R1", reason: "Return to research" } },
    });
    const discontinuity = RunEventSchema.parse({
      id: "event_55555555-5555-4555-8555-555555555555", runId: unrelated.id, sequence: 2,
      occurredAt: completion.occurredAt,
      event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: promotion.id,
        from: "PLAN", to: "R1", cause: { tag: "RETURN", decisionEventId: laterDecision.id } },
    });
    expect(() => stageEntryHead(item, [unrelated, owner], [
      laterDecision, discontinuity, completion, conformance, promotion,
    ])).toThrow(/discontinuous pre-signoff stage entry/);
    expect(() => stageEntryHead(item, [owner], [completion, RunEventSchema.parse({
      ...conformance,
      event: { tag: "CONFORMANCE_PASSED", stage: "R2", contextHash: owner.contextHash,
        outputArtifactRefIds: [`artifact_${uuidB}`], evidence: [] },
    }), promotion]))
      .toThrow(/exact controlling completion and conformance/);
    const decision = entry(completion.id, 1, {
      tag: "STAGE_DECISION_RECORDED", owningStage: "R2",
      decision: { tag: "RETURN", returnTo: "R1", reason: "Earlier Research evidence" },
    });
    const human = entry(promotion.id, 2, {
      tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null, from: "R2", to: "R1",
      cause: { tag: "RETURN", decisionEventId: decision.id },
    });
    expect(stageEntryHead(item, [owner], [decision, human])).toEqual(human);
    expect(() => stageEntryHead(item, [owner], [decision, RunEventSchema.parse({
      ...human, event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
        from: "R2", to: "PLAN", cause: { tag: "RETURN", decisionEventId: decision.id } },
    })])).toThrow(/exact earlier human Return/);
    const evidence = [{ relativePath: "stage-entry/stale-proof.json", sha256: hashA,
      mediaType: "application/json" as const }];
    const failingRun = stageRun("BLOCKED", "R3");
    const failure = RunEventSchema.parse({
      id: decision.id, runId: failingRun.id, sequence: 1, occurredAt: decision.occurredAt,
      event: { tag: "CONFORMANCE_FAILED", stage: "R3", defectiveLayer: "P7",
        summary: "Proved upstream PLAN defect", evidence },
    });
    const upstream = RunEventSchema.parse({
      id: human.id, runId: failingRun.id, sequence: 2, occurredAt: human.occurredAt,
      event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
        from: "R3", to: "PLAN", cause: { tag: "CONFORMANCE_RETURN",
          failureEventId: failure.id, evidence } },
    });
    expect(stageEntryHead(item, [failingRun], [failure, upstream])).toEqual(upstream);
    expect(() => stageEntryHead(item, [failingRun], [failure, RunEventSchema.parse({
      ...upstream, event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
        from: "R3", to: "R2", cause: { tag: "CONFORMANCE_RETURN",
          failureEventId: failure.id, evidence } },
    })])).toThrow(/upstream conformance failure/);
    const signedRun = RunSchema.parse({ ...baseRun(), stage: "EXECUTION", role: "REVIEWER",
      triggerEventId: `event_${uuidA}`, status: "COMPLETED", endedAt: "2026-11-11T03:31:00.000Z" });
    const signed = RunEventSchema.parse({
      id: human.id, runId: signedRun.id, sequence: 1, occurredAt: human.occurredAt,
      event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
        from: "EXECUTION", to: "PLAN", cause: { tag: "SIGNED_RETURN",
          approvalId: `approval_${uuidA}`, reason: "SPEC_INVALID",
          controllingRunEventId: null, candidateReviewEventId: null, evidence } },
    });
    expect(stageEntryHead(item, [signedRun], [signed])).toEqual(signed);
    const signedApproval = ApprovalSchema.parse({
      id: `approval_${uuidA}`, workItemId: item.id, baselineCommit: "a".repeat(40),
      packageHash: hashA, planArtifactRefId: `artifact_${uuidA}`,
      r3ArtifactRefId: `artifact_${uuidB}`, sourceSha256: item.sourceSha256,
      approvedBy: "operator", approvedAt: signed.occurredAt,
    });
    expect(stageEntryHead(item, [signedRun], [signed], [], [signedApproval], [])).toEqual(signed);
    expect(stageEntryProjectionReady([signedRun], [signed], [], [])).toBe(false);
    expect(stageEntryProjectionReady([signedRun], [signed], [signedApproval], [])).toBe(true);
    const signedReview = CandidateReviewEventSchema.parse({
      id: `review_${uuidB}`, approvalId: signedApproval.id, sequence: 1,
      occurredAt: signed.occurredAt, actor: "operator",
      event: { tag: "REANALYSIS_REQUESTED", reason: "CANDIDATE_PROOF_UNAVAILABLE",
        candidateHash: null, findingIds: [], owner: "PLAN", rationale: "Reanalyse unavailable proof" },
    });
    const reviewedEntry = RunEventSchema.parse({
      ...signed, event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
        from: "EXECUTION", to: "PLAN", cause: { tag: "SIGNED_RETURN",
          approvalId: signedApproval.id, reason: "CANDIDATE_PROOF_UNAVAILABLE",
          controllingRunEventId: null, candidateReviewEventId: signedReview.id, evidence } },
    });
    expect(stageEntryProjectionReady([signedRun], [reviewedEntry], [signedApproval], [])).toBe(false);
    expect(stageEntryProjectionReady([signedRun], [reviewedEntry], [signedApproval], [signedReview])).toBe(true);
    expect(stageEntryHead(item, [signedRun], [reviewedEntry], [], [signedApproval], [signedReview]))
      .toEqual(reviewedEntry);
    expect(() => stageEntryHead(item, [signedRun], [signed], [], [], []))
      .toThrow(/missing Approval/);
    expect(() => stageEntryHead(item, [signedRun], [{
      ...signed, event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
        from: "EXECUTION", to: "PLAN", cause: { tag: "SIGNED_RETURN",
          approvalId: `approval_${uuidA}`, reason: "SPEC_INVALID",
          controllingRunEventId: null, candidateReviewEventId: `review_${uuidB}`, evidence } },
    }], [], [signedApproval], [])).toThrow(/controlling QA review event/);
    expect(() => stageEntryHead(item, [signedRun], [RunEventSchema.parse({
      ...signed, event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
        from: "EXECUTION", to: "R2", cause: { tag: "SIGNED_RETURN",
          approvalId: `approval_${uuidA}`, reason: "SPEC_INVALID",
          controllingRunEventId: null, candidateReviewEventId: null, evidence } },
    })])).toThrow(/classified owner/);
    expect(() => RunEventSchema.parse({
      ...signed, event: { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null,
        from: "EXECUTION", to: "PLAN", cause: { tag: "SIGNED_RETURN",
          approvalId: `approval_${uuidA}`, reason: "SPEC_INVALID",
          controllingRunEventId: null, candidateReviewEventId: null, evidence: [] } },
    })).toThrow(/stage entry requires positive causal evidence/);
  });

  it("derives reached history only from actual canonical evidence", () => {
    const plan = WorkItemSchema.parse({
      ...baseWorkItem(),
      stage: "PLAN",
      status: "ACTIVE",
      outcome: null,
    });
    const withoutHistory = deriveReachedStages(plan, [], [], [], []);
    expect([...withoutHistory]).toEqual(["IDEA", "PLAN"]);
    expect(withoutHistory.has("R1")).toBe(false);
    expect(withoutHistory.has("R3")).toBe(false);
    const approval = ApprovalSchema.parse({
      id:"approval_"+uuidA,workItemId:plan.id,baselineCommit:"a".repeat(40),
      packageHash:hashA,planArtifactRefId:"artifact_"+uuidA,r3ArtifactRefId:"artifact_"+uuidB,
      sourceSha256:plan.sourceSha256,approvedBy:"operator",approvedAt:"2026-11-11T03:00:00.000Z",
    });
    const opened=CandidateReviewEventSchema.parse({
      id:"review_"+uuidA,approvalId:approval.id,sequence:1,occurredAt:approval.approvedAt,
      actor:null,event:{tag:"OPENED",candidateHash:hashA},
    });
    const admitted=deriveReachedStages(plan,[],[],[],[approval],[opened]);
    expect(admitted.has("EXECUTION")).toBe(true);
    expect(admitted.has("AWAITING_ACCEPTANCE")).toBe(true);
    expect(deriveReachedStages(plan,[],[],[],[],[opened]).has("AWAITING_ACCEPTANCE")).toBe(false);

    const repositoryDraft = artifact(uuidA, "docs/r2.md", "R2", "P3", hashA);
    const withDraftOnly = deriveReachedStages(plan, [], [], [repositoryDraft], []);
    expect(withDraftOnly.has("R2")).toBe(false);

    const readinessRun = stageRun("COMPLETED", "R3");
    const reached = deriveReachedStages(plan, [readinessRun], [], [], []);
    expect(reached.has("R3")).toBe(true);
    const unauthenticatedActive = { ...readinessRun, status: "RUNNING" as const };
    expect(deriveReachedStages(plan, [unauthenticatedActive], [], [], []).has("R3")).toBe(false);
    expect(reached.has("R2")).toBe(false);

    const readinessCompleted = RunEventSchema.parse({
      id: `event_${uuidD}`,
      runId: readinessRun.id,
      sequence: 1,
      occurredAt: "2026-11-11T03:30:00.000Z",
      event: {
        tag: "STAGE_COMPLETED",
        completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" },
        artifactRefIds: [repositoryDraft.id],
      },
    });
    const readinessConformed = RunEventSchema.parse({
      ...readinessCompleted,
      id: `event_${uuidC}`,
      sequence: 2,
      event: {
        tag: "CONFORMANCE_PASSED", stage: "R3",
        outputArtifactRefIds: [repositoryDraft.id],
        contextHash: readinessRun.contextHash, evidence: [],
      },
    });
    for (const invalid of [
      [],
      [readinessCompleted],
      [readinessConformed],
      [readinessCompleted, { ...readinessConformed, sequence: 0 }],
      [readinessCompleted, { ...readinessConformed, runId: `run_${uuidA}` }],
      [readinessCompleted, { ...readinessConformed, event: {
        tag: "CONFORMANCE_PASSED", stage: "R3", outputArtifactRefIds: [repositoryDraft.id],
        contextHash: hashB, evidence: [],
      } }],
      [readinessCompleted, { ...readinessConformed, event: {
        tag: "CONFORMANCE_PASSED", stage: "R3",
        outputArtifactRefIds: [`artifact_${uuidD}`], contextHash: readinessRun.contextHash, evidence: [],
      } }],
    ]) {
      expect(deriveReachedStages(plan, [readinessRun], invalid as RunEvent[], [], []).has("AWAITING_SIGNOFF")).toBe(false);
    }
    for (const duplicate of [
      [readinessCompleted, readinessConformed, { ...readinessCompleted, sequence: 3 }],
      [readinessCompleted, readinessConformed, { ...readinessConformed, sequence: 3 }],
    ]) {
      expect(() => deriveReachedStages(plan, [readinessRun], duplicate, [], []))
        .toThrow(/duplicate canonical RunEvent identity/);
    }
    const returnedUpstream = deriveReachedStages(
      plan,
      [readinessRun],
      [readinessCompleted, readinessConformed],
      [],
      [],
    );
    expect(returnedUpstream.has("R3")).toBe(true);
    expect(returnedUpstream.has("AWAITING_SIGNOFF")).toBe(true);
    expect(
      reachStateForStage(plan, returnedUpstream, "AWAITING_SIGNOFF"),
    ).toBe("REACHED_HISTORICAL");
  });

  it("selects exactly one schema-admitted terminal R1 artifact and rejects contradictory provenance", () => {
    const complete = WorkItemSchema.parse({
      ...baseWorkItem(), stage: "COMPLETE", status: "COMPLETE", outcome: "ALREADY_SATISFIED",
    });
    const run = stageRun("COMPLETED", "R1");
    const output = artifact(uuidA, "docs/r1.md", "R1", "P1", hashA);
    const completion = RunEventSchema.parse({
      id: `event_${uuidA}`, runId: run.id, sequence: 1,
      occurredAt: "2026-11-11T03:30:00.000Z",
      event: { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "ALREADY_SATISFIED" }, artifactRefIds: [output.id] },
    });
    const conformance = RunEventSchema.parse({
      ...completion, id: `event_${uuidB}`, sequence: 2,
      event: { tag: "CONFORMANCE_PASSED", stage: "R1", contextHash: run.contextHash, outputArtifactRefIds: [output.id], evidence: [] },
    });
    const events = [completion, conformance];
    const allowed = allowedR1CompletionsForSchema(complete.schemaId);
    expect(admittedTerminalR1Artifact(complete, [run], events, [output], allowed)).toEqual(output);
    expect(admittedTerminalR1Artifact(complete, [run], [completion], [output], allowed)).toBeNull();
    expect(() => admittedTerminalR1Artifact(complete, [run], events, [], allowed)).toThrow("exact output");
    expect(() => admittedTerminalR1Artifact(complete, [run], events, [{ ...output, role: "R2" }], allowed)).toThrow("exact output");
    expect(() => admittedTerminalR1Artifact(complete, [run], events, [output], ["DISPROVEN"])).toThrow("inconsistent");
    expect(() => admittedTerminalR1Artifact({ ...complete, outcome: "DUPLICATE" }, [run], events, [output], allowed)).toThrow("inconsistent");
    const other = RunSchema.parse({ ...run, id: `run_${uuidD}`, attempt: 2 });
    const otherEvents = events.map((event) => RunEventSchema.parse({ ...event, runId: other.id }));
    expect(() => admittedTerminalR1Artifact(complete, [run, other], [...events, ...otherEvents], [output], allowed)).toThrow("ambiguous");
  });

  it("derives execution owner and current-candidate validation boundary independently of selection", () => {
    const runningTask = baseTask(`task_${uuidA}`, "RUNNING");
    const run = baseRun({ executionTaskId: runningTask.id });
    const v0 = RunEventSchema.parse({
      id: `event_${uuidA}`,
      runId: run.id,
      sequence: 1,
      occurredAt: "2026-11-11T03:30:00.000Z",
      event: { tag: "VALIDATION_PASSED", stage: "V0", evidence: [] },
    });
    const v1 = RunEventSchema.parse({
      id: `event_${uuidB}`,
      runId: run.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:30:01.000Z",
      event: { tag: "VALIDATION_PASSED", stage: "V1", evidence: [] },
    });
    const owner = deriveExecutionOwner([runningTask], [run]);
    expect(owner).toEqual({ tag: "CURRENT_TASK", taskId: runningTask.id });
    expect(deriveValidationBoundary(owner, [runningTask], [run], [v0, v1]))
      .toEqual({ tag: "PASSED_THROUGH", stage: "V1" });

    const blockedTask = { ...runningTask, state: "BLOCKED" as const };
    expect(deriveExecutionOwner([blockedTask], [run])).toEqual({
      tag: "BLOCKED_TASK",
      taskId: blockedTask.id,
    });

    const eligibleTask = baseTask(`task_${uuidB}`, "TODO");
    expect(deriveExecutionOwner([eligibleTask], [])).toEqual({
      tag: "CURRENT_TASK",
      taskId: eligibleTask.id,
    });

    const prerequisiteTask = baseTask(`task_${uuidC}`, "TODO");
    const dependentTask = {
      ...baseTask(`task_${uuidD}`, "TODO"),
      dependsOn: [prerequisiteTask.id],
    };
    expect(deriveExecutionOwner([dependentTask, prerequisiteTask], [])).toEqual({
      tag: "CURRENT_TASK",
      taskId: prerequisiteTask.id,
    });
    expect(deriveExecutionOwner([
      dependentTask,
      { ...prerequisiteTask, state: "CANDIDATE_DONE" },
    ], [])).toEqual({
      tag: "CURRENT_TASK",
      taskId: dependentTask.id,
    });

    expect(deriveExecutionOwner([], [])).toEqual({ tag: "NONE" });
    expect(deriveExecutionOwner([], [{
      ...run,
      status: "COMPLETED",
      endedAt: "2026-11-11T03:30:03.000Z",
    }])).toEqual({ tag: "NONE" });
    expect(deriveValidationBoundary(
      { tag: "NONE" },
      [],
      [],
      [],
    )).toEqual({ tag: "NONE" });

    const failedValidation = RunEventSchema.parse({
      id: `event_${uuidC}`,
      runId: run.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:02.000Z",
      event: {
        tag: "VALIDATION_FAILED",
        stage: "V2",
        classification: "TEST_FAILURE",
        summary: "candidate tests failed",
        evidence: [],
      },
    });
    expect(
      deriveValidationBoundary(
        owner,
        [runningTask],
        [run],
        [v0, v1, failedValidation],
      ),
    ).toEqual({
      tag: "FAILED_AT",
      stage: "V2",
      classification: "TEST_FAILURE",
    });

    const candidateEvent = RunEventSchema.parse({
      id: `event_${uuidD}`,
      runId: run.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:30:03.000Z",
      event: {
        tag: "CANDIDATE_STATE_RECORDED",
        patch: {
          relativePath: "candidate/patch.diff",
          sha256: hashA,
          mediaType: "text/x-diff",
        },
        changedPaths: ["src/core/contracts.ts"],
      },
    });
    const reviewerOne = baseRun({
      id: `run_${uuidB}`,
      executionTaskId: runningTask.id,
      role: "REVIEWER",
      triggerEventId: candidateEvent.id,
      attempt: 2,
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
      startedAt: "2026-11-11T03:31:00.000Z",
      endedAt: "2026-11-11T03:31:10.000Z",
    });
    const reviewerTwo = baseRun({
      id: "run_55555555-5555-4555-8555-555555555555",
      executionTaskId: runningTask.id,
      role: "REVIEWER",
      triggerEventId: candidateEvent.id,
      attempt: 3,
      startedAt: "2026-11-11T03:32:00.000Z",
    });
    const reviewerPasses = ([
      ["event_66666666-6666-4666-8666-666666666666", reviewerOne.id, 1, "V0"],
      ["event_77777777-7777-4777-8777-777777777777", reviewerOne.id, 2, "V1"],
      ["event_88888888-8888-4888-8888-888888888888", reviewerOne.id, 3, "V2"],
      ["event_99999999-9999-4999-8999-999999999999", reviewerOne.id, 4, "V3"],
      ["event_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", reviewerTwo.id, 1, "V0"],
    ] as const).map(([id, runId, sequence, stage]) =>
      RunEventSchema.parse({
        id,
        runId,
        sequence,
        occurredAt: "2026-11-11T03:32:01.000Z",
        event: { tag: "VALIDATION_PASSED", stage, evidence: [] },
      })
    );
    expect(
      deriveValidationBoundary(
        owner,
        [runningTask],
        [run, reviewerOne, reviewerTwo],
        [candidateEvent, ...reviewerPasses],
      ),
    ).toEqual({ tag: "PASSED_THROUGH", stage: "V0" });
    const staleFailure = RunEventSchema.parse({
      ...reviewerPasses[3],
      id: "event_babababa-baba-4aba-8aba-babababababa",
      sequence: 5,
      event: { tag: "VALIDATION_FAILED", stage: "V4", classification: "REVIEW_FAILURE", summary: "older attempt failed", evidence: [] },
    });
    expect(deriveValidationBoundary(owner, [runningTask], [reviewerTwo, run, reviewerOne],
      [candidateEvent, ...reviewerPasses, staleFailure])).toEqual({ tag: "PASSED_THROUGH", stage: "V0" });
    const wrongBaseline = RunSchema.parse({ ...reviewerTwo, baselineCommit: "b".repeat(40) });
    expect(() => deriveValidationBoundary(owner, [runningTask], [run, wrongBaseline],
      [candidateEvent, ...reviewerPasses])).toThrow(/baseline/);

    const outOfOrder = RunEventSchema.parse({
      ...reviewerPasses[4],
      event: { tag: "VALIDATION_PASSED", stage: "V2", evidence: [] },
    });
    expect(() => deriveValidationBoundary(owner, [runningTask], [run, reviewerTwo],
      [candidateEvent, outOfOrder])).toThrow(/ordered V0/);

    const malformedReviewer = RunSchema.parse({
      ...reviewerTwo,
      triggerEventId: "event_12121212-1212-4212-8212-121212121212",
    });
    expect(() =>
      deriveValidationBoundary(
        owner,
        [runningTask],
        [run, malformedReviewer],
        reviewerPasses.filter((event) => event.runId === reviewerTwo.id),
      ),
    ).toThrow(/CANDIDATE_STATE_RECORDED/);

    const reviewerFailure = RunEventSchema.parse({
      id: "event_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      runId: reviewerTwo.id,
      sequence: 2,
      occurredAt: "2026-11-11T03:32:02.000Z",
      event: {
        tag: "VALIDATION_FAILED",
        stage: "V4",
        classification: "REVIEW_FAILURE",
        summary: "candidate review failed",
        evidence: [],
      },
    });
    const remediator = baseRun({
      id: "run_cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      executionTaskId: runningTask.id,
      role: "REMEDIATOR",
      triggerEventId: reviewerFailure.id,
      attempt: 4,
      startedAt: "2026-11-11T03:33:00.000Z",
    });
    const remediationPreflight = [
      RunEventSchema.parse({
        id: "event_dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        runId: remediator.id,
        sequence: 1,
        occurredAt: "2026-11-11T03:33:01.000Z",
        event: { tag: "VALIDATION_PASSED", stage: "V0", evidence: [] },
      }),
      RunEventSchema.parse({
        id: "event_eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        runId: remediator.id,
        sequence: 2,
        occurredAt: "2026-11-11T03:33:02.000Z",
        event: { tag: "VALIDATION_PASSED", stage: "V1", evidence: [] },
      }),
    ];
    const remediationHistory = [
      candidateEvent,
      ...reviewerPasses,
      reviewerFailure,
      ...remediationPreflight,
    ];
    expect(
      deriveValidationBoundary(
        owner,
        [runningTask],
        [run, reviewerOne, reviewerTwo, remediator],
        remediationHistory,
      ),
    ).toEqual({
      tag: "FAILED_AT",
      stage: "V4",
      classification: "REVIEW_FAILURE",
    });

    const foreignFailure = RunEventSchema.parse({
      id: "event_13131313-1313-4313-8313-131313131313",
      runId: "run_14141414-1414-4414-8414-141414141414",
      sequence: 1,
      occurredAt: "2026-11-11T03:33:04.000Z",
      event: {
        tag: "VALIDATION_FAILED",
        stage: "V4",
        classification: "REVIEW_FAILURE",
        summary: "foreign task failure",
        evidence: [],
      },
    });
    const foreignTriggeredRemediator = RunSchema.parse({
      ...remediator,
      triggerEventId: foreignFailure.id,
    });
    expect(() =>
      deriveValidationBoundary(
        owner,
        [runningTask],
        [run, reviewerOne, reviewerTwo, foreignTriggeredRemediator],
        [candidateEvent, foreignFailure, ...remediationPreflight],
      ),
    ).toThrow(/current ExecutionTask/);

    const replacementCandidate = RunEventSchema.parse({
      id: "event_ffffffff-ffff-4fff-8fff-ffffffffffff",
      runId: remediator.id,
      sequence: 3,
      occurredAt: "2026-11-11T03:33:03.000Z",
      event: {
        tag: "CANDIDATE_STATE_RECORDED",
        patch: {
          relativePath: "candidate/patch.diff",
          sha256: hashB,
          mediaType: "text/x-diff",
        },
        changedPaths: ["src/core/contracts.ts"],
      },
    });
    expect(
      deriveValidationBoundary(
        owner,
        [runningTask],
        [run, reviewerOne, reviewerTwo, remediator],
        [...remediationHistory, replacementCandidate],
      ),
    ).toEqual({ tag: "NONE" });

    const completeTask = {
      ...runningTask,
      state: "CANDIDATE_DONE" as const,
    };
    expect(
      deriveValidationBoundary(
        { tag: "CURRENT_TASK", taskId: completeTask.id },
        [completeTask],
        [run],
        [v0, v1],
      ),
    ).toEqual({ tag: "COMPLETE" });
  });

  it("selects only matching terminal execution failure evidence from the exact task attempt", () => {
    const task = baseTask(`task_${uuidA}`, "BLOCKED");
    const run = baseRun({ status: "BLOCKED", terminalClassification: "PRECONDITION_FAILED", endedAt: "2026-11-11T03:30:10.000Z" });
    const other = baseRun({ id: `run_${uuidB}`, executionTaskId: baseTask(`task_${uuidB}`, "RUNNING").id, attempt: 9 });
    const checkpoint = RunEventSchema.parse({ id: `event_${uuidA}`, runId: run.id, sequence: 1,
      occurredAt: run.startedAt, event: { tag: "GATE_FAILED", gateId: "test", classification: "TEST_FAILURE", evidence: [] } });
    const cause = RunEventSchema.parse({ ...checkpoint, id: `event_${uuidB}`, sequence: 2,
      event: { tag: "STAGE_BLOCKED", owningStage: "EXECUTION", reason: "Required input is unavailable" } });
    const mismatch = RunEventSchema.parse({ ...checkpoint, id: `event_${uuidC}`, sequence: 3,
      event: { tag: "VALIDATION_FAILED", stage: "V3", classification: "TEST_FAILURE", summary: "unrelated classification", evidence: [] } });
    const foreign = RunEventSchema.parse({ ...cause, id: `event_${uuidD}`, runId: other.id, sequence: 4 });
    expect(executionTaskRuns(task.id, [other, run])).toEqual([run]);
    expect(terminalExecutionFailureEvent(run, [foreign, mismatch, cause, checkpoint])).toEqual(cause);
    expect(terminalExecutionFailureEvent(run, [foreign, mismatch, checkpoint])).toBeNull();
    expect(terminalExecutionFailureEvent(baseRun(), [cause, checkpoint])).toBeNull();
    const provider = RunSchema.parse({ ...run, status: "FAILED", terminalClassification: "PROVIDER_FAILURE" });
    const providerFailure = RunEventSchema.parse({ ...cause, event: { tag: "PROVIDER_FAILED", detail: "Provider disconnected", evidence: [] } });
    expect(terminalExecutionFailureEvent(provider, [checkpoint, providerFailure, mismatch])).toEqual(providerFailure);
    expect(terminalExecutionFailureEvent(provider, [cause, mismatch])).toBeNull();
  });

  it("projects every current-attention and rail-marker variant", () => {
    const active = baseWorkItem();
    const requestEventId = `event_${uuidA}` as RunEventId;
    const noneRecovery = { tag: "NONE" } as const;
    const current = { tag: "CURRENT" } as const;
    const noOwner = { tag: "NONE" } as const;
    const baseInput = {
      workItem: active,
      coherence: "COHERENT" as const,
      mutationConflict: false,
      stageInteraction: null,
      proposal: { tag: "NONE" } as const,
      recovery: noneRecovery,
      currentness: current,
      executionOwner: noOwner,
      automaticWorkActive: false,
      ordinaryActionAvailable: false,
    };

    const cases = [
      {
        expected: "CONVERGING" as const,
        input: { ...baseInput, coherence: "CONVERGING" as const },
        marker: "PROCESSING" as const,
      },
      {
        expected: "MUTATION_CONFLICT" as const,
        input: { ...baseInput, mutationConflict: true },
        marker: "ACTION_REQUIRED" as const,
      },
      {
        expected: "REQUIRED_INPUT" as const,
        input: {
          ...baseInput,
          stageInteraction: {
            tag: "REQUIRED_INPUT" as const,
            requestEventId,
          },
        },
        marker: "ACTION_REQUIRED" as const,
      },
      {
        expected: "ORDINARY" as const,
        input: {
          ...baseInput,
          proposal: {
            tag: "PENDING" as const,
            proposalEventId: requestEventId,
          },
        },
        marker: "READY" as const,
      },
      {
        // A required question owns attention even when a draft remains pending.
        expected: "REQUIRED_INPUT" as const,
        input: {
          ...baseInput,
          stageInteraction: {
            tag: "REQUIRED_INPUT" as const,
            requestEventId,
          },
          proposal: {
            tag: "PENDING" as const,
            proposalEventId: requestEventId,
          },
        },
        marker: "ACTION_REQUIRED" as const,
      },
      {
        expected: "PROPOSAL_ADOPTION" as const,
        input: {
          ...baseInput,
          proposal: {
            tag: "ADOPTION_IN_PROGRESS" as const,
            proposalEventId: requestEventId,
          },
        },
        marker: "PROCESSING" as const,
      },
      {
        expected: "BLOCKER" as const,
        input: {
          ...baseInput,
          workItem: WorkItemSchema.parse({
            ...active,
            status: "BLOCKED",
          }),
        },
        marker: "BLOCKED" as const,
      },
      {
        expected: "STALE_AUTHORITY" as const,
        input: {
          ...baseInput,
          currentness: { tag: "STALE" as const, owner: "R1" as const },
          recovery: { tag: "RECONCILE_AUTHORITY" as const },
        },
        marker: "STALE" as const,
      },
      {
        expected: "RECOVERY" as const,
        input: {
          ...baseInput,
          recovery: { tag: "RETRY_CURRENT_STAGE" as const },
        },
        marker: "ACTION_REQUIRED" as const,
      },
      {
        expected: "PROCESSING" as const,
        input: {
          ...baseInput,
          stageInteraction: { tag: "PROCESSING" as const },
        },
        marker: "PROCESSING" as const,
      },
      {
        expected: "ACTIONABLE" as const,
        input: { ...baseInput, ordinaryActionAvailable: true },
        marker: "READY" as const,
      },
      {
        expected: "ORDINARY" as const,
        input: baseInput,
        marker: "READY" as const,
      },
    ];

    const signed = WorkItemSchema.parse({ ...active, stage: "AWAITING_SIGNOFF" });
    expect(signoffPackageIsAdmitted(signed, hashA, hashA)).toBe(true);
    expect(signoffPackageIsAdmitted(signed, hashA, hashB)).toBe(false);
    // CL-R06: normal Start/Continue are scheduler-owned, not operator actions.
    expect(executionTaskActionIsAdmitted({ stage: "EXECUTION", status: "ACTIVE" }, { state: "TODO" }, "START", null, false)).toBe(false);
    expect(executionTaskActionIsAdmitted({ stage: "COMPLETE", status: "COMPLETE" }, { state: "TODO" }, "START", null, false)).toBe(false);
    const execution = {...active,stage:"EXECUTION" as const};
    const taskRun = baseRun();
    for (const [action,state,run,activeRun,eligible] of [
      ["START","TODO",null,false,false],
      ["START","TODO",taskRun,true,false],
      ["CONTINUE","RUNNING",taskRun,false,false],
      ["CONTINUE","RUNNING",taskRun,true,false],
      ["CANCEL","RUNNING",taskRun,true,true],
      ["CANCEL","RUNNING",taskRun,false,false],
      ["RESUME","BLOCKED",taskRun,false,true],
      ["RESUME","BLOCKED",null,false,false],
    ] as const) expect(executionTaskActionIsAdmitted(execution,{state},action,run,activeRun)).toBe(eligible);
    expect(executionTaskActionIsAdmitted({...execution,status:"BLOCKED"},{state:"BLOCKED"},"RETURN_EXHAUSTED",taskRun,false)).toBe(true);
    expect(executionTaskActionIsAdmitted(execution,{state:"BLOCKED"},"RETURN_EXHAUSTED",taskRun,false)).toBe(false);
    const stale = { tag: "STALE", owner: "R1" } as const;
    const reconcile = { tag: "RECONCILE_AUTHORITY" } as const;
    expect(deriveCurrentAttention({...baseInput,workItem:{...active,status:"BLOCKED"},currentness:stale,recovery:reconcile})).toBe("BLOCKER");
    expect(deriveCurrentAttention({...baseInput,stageInteraction:{tag:"REQUIRED_INPUT",requestEventId},currentness:stale,recovery:reconcile})).toBe("STALE_AUTHORITY");
    expect(deriveCurrentAttention({ ...baseInput, currentness: stale, recovery: reconcile,
      proposal: { tag: "PENDING", proposalEventId: requestEventId } })).toBe("STALE_AUTHORITY");
    expect(deriveCurrentAttention({ ...baseInput, currentness: stale, recovery: reconcile,
      proposal: { tag: "ADOPTION_IN_PROGRESS", proposalEventId: requestEventId } })).toBe("STALE_AUTHORITY");
    expect(deriveCurrentAttention({ ...baseInput, stageInteraction: { tag: "PROCESSING" },
      proposal: { tag: "PENDING", proposalEventId: requestEventId } })).toBe("PROCESSING");
    expect(deriveCurrentAttention({ ...baseInput, stageInteraction: { tag: "REQUIRED_INPUT", requestEventId },
      recovery: { tag: "NONE" } })).toBe("REQUIRED_INPUT");
    const reached = deriveReachedStages(active, [], [], [], []);
    for (const item of cases) {
      const attention = deriveCurrentAttention(item.input);
      expect(attention).toBe(item.expected);
      const rail = deriveWorkflowRail(
        item.input.workItem,
        reached,
        attention,
        item.input.recovery,
        item.input.workItem.stage,
      );
      expect(
        rail.find((entry) => entry.stage === item.input.workItem.stage)?.marker,
      ).toBe(item.marker);
    }

    const complete = WorkItemSchema.parse({
      ...active,
      stage: "COMPLETE",
      status: "COMPLETE",
      outcome: "CANDIDATE_DONE",
    });
    const completeRail = deriveWorkflowRail(
      complete,
      deriveReachedStages(complete, [], [], [], []),
      "ORDINARY",
      noneRecovery,
      "COMPLETE",
    );
    expect(
      completeRail.find((entry) => entry.stage === "COMPLETE")?.marker,
    ).toBe("COMPLETE");

    expect(
      deriveRecoveryDisposition(
        WorkItemSchema.parse({ ...active, status: "BLOCKED" }),
        [],
        current,
        [],
      ),
    ).toEqual({ tag: "RESUME_CURRENT_OWNER" });
    expect(deriveRecoveryDisposition(active, [], current, [])).toEqual({
      tag: "NONE",
    });
    expect(deriveRecoveryDisposition(active, [stageRun("BLOCKED")], current, [])).toEqual({
      tag: "RETRY_CURRENT_STAGE",
    });
    expect(deriveRecoveryDisposition(active, [stageRun("CANCELLED")], current, [])).toEqual({
      tag: "START_NEW_STAGE_ATTEMPT",
    });
  });

  it("projects coherence, attention, recovery and rail through one canonical owner", () => {
    const active = baseWorkItem();
    const failed = stageRun("FAILED");
    const currentness = normalizeMaterialCurrentness(true, []);
    const recovery = deriveRecoveryDisposition(active, [failed], currentness, []);
    expect(recovery).toEqual({ tag: "RETRY_CURRENT_STAGE" });

    const attention = deriveCurrentAttention({
      workItem: active,
      coherence: "COHERENT",
      mutationConflict: false,
      stageInteraction: null,
      proposal: { tag: "NONE" },
      recovery,
      currentness,
      executionOwner: { tag: "NONE" },
      automaticWorkActive: false,
      ordinaryActionAvailable: true,
    });
    expect(attention).toBe("RECOVERY");

    const reached = deriveReachedStages(active, [failed], [], [], []);
    const rail = deriveWorkflowRail(active, reached, attention, recovery, "PLAN");
    expect(rail).toHaveLength(10);
    expect(rail.find(item=>item.stage==="AWAITING_ACCEPTANCE")?.reach).toBe("UNREACHED");
    expect(rail.filter((item) => item.reach === "CURRENT")).toHaveLength(1);
    expect(rail.find((item) => item.stage === "R1")?.marker).toBe("ACTION_REQUIRED");
    expect(rail.find((item) => item.stage === "PLAN")?.marker).toBeNull();

    const running = stageRun();
    const completion = RunEventSchema.parse({
      id: `event_${uuidC}`,
      runId: running.id,
      sequence: 1,
      occurredAt: "2026-11-11T03:30:00.000Z",
      event: {
        tag: "STAGE_COMPLETED",
        completion: { stage: "R1", outcome: "CONFIRMED" },
        artifactRefIds: [],
      },
    });
    expect(deriveObservationCoherence(active, [running], [completion], []))
      .toBe("CONVERGING");

    // A typed outcome proposal is observation, not a terminal completion or a
    // human decision. Without the exact ACCEPT it cannot carry progression.
    const proposedOutcome = { stage: "R1" as const, outcome: "CONFIRMED" as const };
    const proposed = RunEventSchema.parse({
      id: "event_cccc0001-0000-4000-8000-000000000001", runId: running.id, sequence: 2,
      occurredAt: "2026-11-11T03:30:00.000Z",
      event: { tag: "STAGE_OUTCOME_PROPOSED", completion: proposedOutcome },
    });
    // The outcome proposal is a coherent observation on a processing Run; it
    // does not by itself force convergence or authorize progression.
    expect(deriveObservationCoherence(active, [running], [proposed], []))
      .toBe("COHERENT");
    expect(stageAcceptanceIsCurrent([proposed], proposedOutcome)).toBe(false);
    const started = stageStarted(running);
    const final = RunEventSchema.parse({
      id: "event_cccc0002-0000-4000-8000-000000000002", runId: running.id,
      sequence: 3, occurredAt: proposed.occurredAt,
      event: { tag: "AGENT_MESSAGE_FINAL", text: "Research confirmed.", evidence: [] },
    });
    const currentArtifact = artifact(uuidB, "docs/research.md", "R1", null, hashB);
    const stageInput = stageDecisionInputForCurrent(
      active, running, [running], [started, proposed, final], [currentArtifact],
      currentArtifact.id, new Set(["R1" as const]),
    );
    expect(stageInput).not.toBeNull();
    expect(currentProposedStageDecision(stageInput!)).toEqual({
      tag: "ACCEPT", outcomeEventId: proposed.id,
      target: { tag: "ARTIFACT", artifactRefId: currentArtifact.id },
    });
    expect(deriveCurrentAttention({
      workItem: active, coherence: "COHERENT", mutationConflict: false,
      stageInteraction: { tag: "OPEN" }, proposal: { tag: "NONE" },
      stageDecisionInput: stageInput,
      recovery: { tag: "NONE" }, currentness: { tag: "CURRENT" },
      executionOwner: { tag: "NONE" }, automaticWorkActive: false,
      ordinaryActionAvailable: false,
    })).toBe("PROPOSAL_DECISION");
    expect(currentProposedStageDecision({
      ...stageInput!, events: [started, proposed],
      expectedRunEventSequence: 2,
    })).toBeNull();
    // A different current artifact identity cannot be substituted for the
    // exact output reviewed by the current stage.
    expect(currentProposedStageDecision({
      ...stageInput!, currentArtifactRefId: artifact(uuidC, "docs/other.md", "R1", null, hashB).id,
    })).toBeNull();

    const completedR1 = stageRun("COMPLETED", "R1");
    const settledCompletion = RunEventSchema.parse({
      ...completion,
      runId: completedR1.id,
    });
    expect(
      deriveObservationCoherence(
        active,
        [completedR1],
        [settledCompletion],
        [],
      ),
    ).toBe("COHERENT");

    const idea = WorkItemSchema.parse({
      ...active,
      stage: "IDEA",
      status: "ACTIVE",
      outcome: null,
    });
    expect(deriveObservationCoherence(idea, [running], [], []))
      .toBe("CONVERGING");

    const executionWorkItem = WorkItemSchema.parse({
      ...active,
      stage: "EXECUTION",
      status: "ACTIVE",
      outcome: null,
    });
    const executionTask = baseTask(`task_${uuidA}`, "TODO");
    const executionRun = baseRun();
    expect(
      deriveObservationCoherence(
        executionWorkItem,
        [executionRun],
        [],
        [executionTask],
      ),
    ).toBe("CONVERGING");
    expect(
      deriveObservationCoherence(
        executionWorkItem,
        [executionRun],
        [],
        [{ ...executionTask, state: "RUNNING" }],
      ),
    ).toBe("COHERENT");
    const priorAttempt = baseRun({ id: `run_${uuidC}`, status: "FAILED", terminalClassification: "PROVIDER_FAILURE", endedAt: "2026-11-11T03:30:00.000Z" });
    const retryAttempt = baseRun({ attempt: 2 });
    expect(
      deriveObservationCoherence(
        executionWorkItem,
        [priorAttempt, retryAttempt],
        [],
        [{ ...executionTask, state: "RUNNING" }],
      ),
    ).toBe("COHERENT");
    const betweenRoleAttempt = baseRun({
      status: "COMPLETED",
      endedAt: "2026-11-11T03:31:00.000Z",
    });
    expect(
      deriveObservationCoherence(
        executionWorkItem,
        [betweenRoleAttempt],
        [],
        [{ ...executionTask, state: "RUNNING" }],
      ),
    ).toBe("COHERENT");
    expect(
      deriveObservationCoherence(
        executionWorkItem,
        [betweenRoleAttempt],
        [],
        [
          { ...executionTask, state: "RUNNING" },
          baseTask(`task_${uuidB}`, "BLOCKED"),
        ],
      ),
    ).toBe("COHERENT");
    expect(
      deriveObservationCoherence(
        executionWorkItem,
        [],
        [],
        [{ ...executionTask, state: "RUNNING" }],
      ),
    ).toBe("CONVERGING");
    expect(
      deriveObservationCoherence(
        executionWorkItem,
        [],
        [],
        [{ ...executionTask, state: "BLOCKED" }],
      ),
    ).toBe("CONVERGING");
    expect(
      deriveObservationCoherence(
        WorkItemSchema.parse({
          ...executionWorkItem,
          status: "BLOCKED",
        }),
        [],
        [],
        [executionTask],
      ),
    ).toBe("CONVERGING");

    expect(deriveCurrentAttention({
      workItem: active,
      coherence: "CONVERGING",
      mutationConflict: true,
      stageInteraction: { tag: "REQUIRED_INPUT", requestEventId: completion.id },
      proposal: { tag: "PENDING", proposalEventId: completion.id },
      recovery,
      currentness: { tag: "STALE", owner: "R1" },
      executionOwner: { tag: "NONE" },
      automaticWorkActive: true,
      ordinaryActionAvailable: true,
    })).toBe("CONVERGING");

    const staleCurrentness = normalizeMaterialCurrentness(false, ["PLAN", "R2"]);
    expect(staleCurrentness).toEqual({ tag: "STALE", owner: "R2" });
    const staleRecovery = deriveRecoveryDisposition(active, [], staleCurrentness, []);
    expect(staleRecovery).toEqual({ tag: "RECONCILE_AUTHORITY" });
    const staleAttention = deriveCurrentAttention({
      workItem: active,
      coherence: "COHERENT",
      mutationConflict: false,
      stageInteraction: null,
      proposal: { tag: "NONE" },
      recovery: staleRecovery,
      currentness: staleCurrentness,
      executionOwner: { tag: "NONE" },
      automaticWorkActive: false,
      ordinaryActionAvailable: true,
    });
    expect(staleAttention).toBe("STALE_AUTHORITY");
    const staleRail = deriveWorkflowRail(
      active,
      reached,
      staleAttention,
      staleRecovery,
      "R1",
    );
    expect(staleRail.find((item) => item.stage === "R1")?.marker).toBe("STALE");
  });
});


describe("native Acceptance preparation", () => {
  const identity = (prefix: string, n: number): string =>
    prefix + "_00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const time = "2026-11-28T00:00:00.000Z";
  const approval = ApprovalSchema.parse({
    id: identity("approval", 1), workItemId: identity("work", 1), baselineCommit: commitA,
    packageHash: hashA, planArtifactRefId: identity("artifact", 1), r3ArtifactRefId: identity("artifact", 2),
    sourceSha256: hashB, approvedBy: "human", approvedAt: time,
  });
  const task = (n: number, state: ExecutionTask["state"]) => ExecutionTaskSchema.parse({
    ...baseTask(identity("task", n), state), approvalId: approval.id, acceptanceRefs: ["GW-FR-TEST"],
  });
  const tasks = [task(1, "CANDIDATE_DONE"), task(2, "ALREADY_SATISFIED")];
  const run = (n: number, taskId: ExecutionTaskId, role: Run["role"], attempt: number,
    triggerEventId: RunEventId | null, terminalClassification: Run["terminalClassification"]) => RunSchema.parse({
    ...baseRun(), id: identity("run", n), workItemId: approval.workItemId, executionTaskId: taskId,
    role, attempt, triggerEventId, status: "COMPLETED", terminalClassification, startedAt: time, endedAt: time,
  });
  const event = (n: number, owner: Run, sequence: number, payload: RunEvent["event"]) => RunEventSchema.parse({
    id: identity("event", n), runId: owner.id, sequence, occurredAt: time, event: payload,
  });
  const builder = run(1, tasks[0]!.id, "BUILDER", 1, null, null);
  const state = event(1, builder, 1, { tag: "CANDIDATE_STATE_RECORDED", patch: {
    relativePath: "candidate/patch.diff", sha256: hashA, mediaType: "text/x-diff",
  }, changedPaths: ["src/a.ts"] });
  const reviewer = run(2, tasks[0]!.id, "REVIEWER", 2, state.id, "CANDIDATE_DONE");
  const reviewed = (owner: Run, base: number, assessments: Extract<RunEvent["event"], {tag:"REVIEW_PASSED"}>["qaAssessments"] = undefined) => {
    const evidence = [{ relativePath: "review.txt", sha256: hashA, mediaType: "text/plain" }];
    const results = (["V0","V1","V2","V3","V4","V5","V6","V7"] as const).map((stage,index) =>
      event(base+index, owner, index < 4 ? index+1 : index+2, { tag:"VALIDATION_PASSED", stage, evidence }));
    const review = event(base+8, owner, 5, { tag: "REVIEW_PASSED", minimumChange: "MINIMUM_SUFFICIENT", minimumChangeSummary: null,
      evidence, ...(assessments === undefined ? {} : {qaAssessments: assessments}) });
    const result = event(base+9, owner, 10, { tag:"CANDIDATE_RECORDED", candidateStateEventId: state.id,
      validationEventIds: results.map(value => value.id) });
    return {events: [...results.slice(0,4),review,...results.slice(4),result], result, review};
  };
  const prior = reviewed(reviewer, 10);
  const noOpRun = run(3, tasks[1]!.id, "BUILDER", 1, null, "ALREADY_SATISFIED");
  const noOp = event(30, noOpRun, 1, {tag:"TASK_ALREADY_SATISFIED", summary:"Already satisfied"});
  const baseRuns = [builder, reviewer, noOpRun];
  const baseEvents = [state,...prior.events,noOp];
  const reviewEvent = (n:number, payload: CandidateReviewEventPayload) =>
    CandidateReviewEventSchema.parse({ id:identity("review",n), approvalId:approval.id, sequence:n, occurredAt:time,
      actor:payload.tag === "OPENED" || payload.tag === "REVIEW_STARTED" || payload.tag === "REVIEW_COMPLETED" ? null : " human ", event:payload });
  const opened = reviewEvent(1,{tag:"OPENED",candidateHash:hashA});
  const report = (n:number, taskIndex:number, candidateEventId:RunEventId) => reviewEvent(n,{tag:"REPORT",candidateHash:hashA,
    taskId:tasks[taskIndex]!.id,candidateEventId,acceptanceRefs:[],expected:"expected",observed:"observed",reproduction:"steps",impact:"impact",evidence:[]});
  it("validates strict review identity, actors, branch-specific commands and canonical membership", () => {
    expect(CandidateReviewEventIdSchema.safeParse(identity("review",1)).success).toBe(true);
    expect(RunEventIdSchema.safeParse(identity("review",1)).success).toBe(false);
    expect(CandidateReviewEventSchema.safeParse({...opened,actor:"human"}).success).toBe(false);
    expect(CandidateReviewEventSchema.safeParse({...report(2,0,prior.result.id),actor:" "}).success).toBe(false);
    expect(QaReanalysisCommandSchema.safeParse({expectedCandidateHash:null,expectedReviewSequence:1,actor:"human",reason:"CANDIDATE_PROOF_UNAVAILABLE",findingIds:[],owner:"PLAN",rationale:"missing patch"}).success).toBe(true);
    expect(QaReanalysisCommandSchema.safeParse({expectedCandidateHash:hashA,expectedReviewSequence:1,actor:"human",reason:"CANDIDATE_PROOF_UNAVAILABLE",findingIds:[],owner:"PLAN",rationale:"missing patch"}).success).toBe(false);
    const members = CandidateMembersSchema.parse([[tasks[0]!.id,prior.result.id],[tasks[1]!.id,noOp.id]]);
    expect(candidateMembershipCanonicalJson(approval.id,members)).toBe(JSON.stringify([approval.id,members]));
    expect(CandidateMembersSchema.safeParse([...members].reverse()).success).toBe(false);
    // Current coordinator settlement/hold/resume/review-request events are
    // human-free; retained human decisions keep the opposite actor rule.
    expect(CandidateReviewEventSchema.safeParse({ ...report(2, 0, prior.result.id), actor: null }).success)
      .toBe(false);
    const coordinator = (n: number): CandidateReviewEventPayload => {
      const payloads: readonly CandidateReviewEventPayload[] = [
        { tag: "VERIFIED", roundEventId: opened.id, candidateHash: hashA, candidateMembers: members, resolvedLegacyFindings: [] },
        { tag: "VERIFICATION_HELD", roundEventId: opened.id, candidateHash: hashA,
          cause: "CANDIDATE_PROOF_UNAVAILABLE", detail: "independent proof unavailable" },
        { tag: "VERIFICATION_RESUMED", roundEventId: opened.id, candidateHash: hashA,
          holdEventId: identity("review", 12) },
        { tag: "QA_REVIEW_REQUESTED", roundEventId: opened.id, candidateHash: hashA,
          taskId: tasks[0]!.id, candidateEventId: prior.result.id,
          acceptanceRefs: ["GW-FR-TEST"], evidence: [], rationale: "independent retest required" },
      ];
      return payloads[n - 11]!;
    };
    for (const n of [11, 12, 13, 14]) {
      const base = { id: identity("review", n), approvalId: approval.id, sequence: n, occurredAt: time };
      expect(CandidateReviewEventSchema.safeParse({ ...base, actor: null, event: coordinator(n) }).success)
        .toBe(true);
      expect(CandidateReviewEventSchema.safeParse({ ...base, actor: "human", event: coordinator(n) }).success)
        .toBe(false);
    }
  });
  it("admits only the shared exact current Acceptance identity", () => {
    const workItem = WorkItemSchema.parse({...baseWorkItem(), id: approval.workItemId, stage: "AWAITING_ACCEPTANCE"});
    const history = [opened];
    const admit = (
      item = workItem, current: typeof approval | null = approval, sequence = 1,
      entries: readonly typeof opened[] = history, runs: readonly Run[] = baseRuns,
      expected = approval.id,
    ) => admitCurrentAcceptanceIdentity(item, current, expected, sequence, entries, runs);
    expect(admit()).toEqual({approval, history});
    const heldItem = WorkItemSchema.parse({ ...workItem, status: "BLOCKED" });
    const hold = CandidateReviewEventSchema.parse({
      id: identity("review", 2), approvalId: approval.id, sequence: 2, occurredAt: time, actor: null,
      event: { tag: "VERIFICATION_HELD", roundEventId: opened.id, candidateHash: hashA,
        cause: "CANDIDATE_PROOF_UNAVAILABLE", detail: "candidate patch unavailable" },
    });
    expect(admitHeldAcceptanceIdentity(heldItem, approval, approval.id, 2, [opened, hold], baseRuns))
      .toEqual({ approval, history: [opened, hold], hold });
    expect(() => admitHeldAcceptanceIdentity(workItem, approval, approval.id, 2, [opened, hold], baseRuns))
      .toThrow(/held Acceptance identity/);
    expect(() => admitHeldAcceptanceIdentity(heldItem, approval, approval.id, 1, [opened, hold], baseRuns))
      .toThrow(/review sequence/);
    expect(() => admit({...workItem, stage: "EXECUTION"})).toThrow(/identity/);
    expect(() => admit({...workItem, status: "BLOCKED"})).toThrow(/identity/);
    expect(() => admit(workItem, null)).toThrow(/identity/);
    expect(() => admit(workItem, ApprovalSchema.parse({...approval, id: identity("approval", 2)}))).toThrow(/identity/);
    expect(() => admit(workItem, ApprovalSchema.parse({...approval, workItemId: identity("work", 2)}))).toThrow(/identity/);
    expect(() => admit(workItem, approval, 0)).toThrow(/sequence/);
    expect(() => admit(workItem, approval, 0, [])).toThrow(/identity/);
    expect(() => admit(workItem, approval, 1, [report(1, 0, prior.result.id)])).toThrow(/identity/);
    expect(() => admit(workItem, approval, 1, [{...opened, sequence: 2}])).toThrow(/sequence/);
    expect(() => admit(workItem, approval, 1, [CandidateReviewEventSchema.parse({...opened, approvalId: identity("approval", 2)})])).toThrow(/sequence/);
    expect(() => admit(workItem, approval, 2, [opened, {...opened, sequence: 2}])).toThrow(/sequence/);
    const terminal = reviewEvent(2, {tag: "REANALYSIS_REQUESTED", reason: "CANDIDATE_PROOF_UNAVAILABLE",
      candidateHash: null, findingIds: [], owner: "PLAN", rationale: "missing proof"});
    expect(() => admit(workItem, approval, 2, [opened, terminal])).toThrow(/identity/);
    const accepted = reviewEvent(2, {tag: "ACCEPT", candidateHash: hashA,
      candidateMembers: CandidateMembersSchema.parse([[tasks[0]!.id, prior.result.id], [tasks[1]!.id, noOp.id]])});
    expect(() => admit(workItem, approval, 2, [opened, accepted])).toThrow(/identity/);
    const running = RunSchema.parse({...reviewer, status: "RUNNING", terminalClassification: null, endedAt: null});
    const waiting = RunSchema.parse({...reviewer, role: "STAGE", stage: "R1", mode: "INTERACTIVE",
      executionTaskId: null, triggerEventId: null, status: "WAITING_FOR_INPUT", terminalClassification: null, endedAt: null});
    for (const active of [running, waiting]) {
      expect(() => admit(workItem, approval, 1, history, [active])).toThrow(/active Run/);
    }
    const finding = report(2, 0, prior.result.id);
    const queued = reviewEvent(3, {tag: "SUBMIT", candidateHash: hashA, findingIds: [finding.id]});
    expect(admit(workItem, approval, 3, [opened, finding, queued]).history).toEqual([opened, finding, queued]);
  });
  it("derives a fresh validation boundary for exact admitted QA replay only", () => {
    const finding=report(2,0,prior.result.id);
    const submission=reviewEvent(3,{tag:"SUBMIT",candidateHash:hashA,findingIds:[finding.id]});
    const correction=RunSchema.parse({...run(4,tasks[0]!.id,"REVIEWER",3,prior.result.id,"CANDIDATE_DONE"),
      status:"RUNNING",terminalClassification:null,endedAt:null});
    const started=reviewEvent(4,{tag:"REVIEW_STARTED",submissionId:submission.id,runId:correction.id});
    const activeTasks=[{...tasks[0]!,state:"RUNNING" as const},tasks[1]!];
    const owner=deriveExecutionOwner(activeTasks,[...baseRuns,correction]);
    const history=[opened,finding,submission,started];
    const v0=event(40,correction,1,{tag:"VALIDATION_PASSED",stage:"V0",evidence:[]});
    const args=[owner,activeTasks,[...baseRuns,correction],[...baseEvents,v0]] as const;
    expect(deriveValidationBoundary(...args,approval,history)).toEqual({tag:"PASSED_THROUGH",stage:"V0"});
    expect(()=>deriveValidationBoundary(...args,approval,history.slice(0,3))).toThrow(/REVIEW_STARTED/);
    expect(()=>deriveValidationBoundary(...args,null,history)).toThrow(/exact signed candidate/);
    const foreign=RunSchema.parse({...correction,baselineCommit:"b".repeat(40)});
    expect(()=>deriveValidationBoundary(owner,activeTasks,[...baseRuns,foreign],[...baseEvents,v0],approval,history)).toThrow(/baseline/);
    const failed=event(41,correction,2,{tag:"VALIDATION_FAILED",stage:"V1",classification:"TEST_FAILURE",summary:"failed retest validation",evidence:[]});
    expect(deriveValidationBoundary(owner,activeTasks,[...baseRuns,correction],[...baseEvents,v0,failed],approval,history))
      .toEqual({tag:"FAILED_AT",stage:"V1",classification:"TEST_FAILURE"});
  });
  it("rejects contradictory V6 pass in original and replacement candidate proof", () => {
    const bloatReview = (entry: RunEvent): RunEvent => entry.event.tag === "REVIEW_PASSED"
      ? RunEventSchema.parse({ ...entry, event: { ...entry.event, minimumChange: "CHANGE_BLOAT", minimumChangeSummary: "Remove unnecessary change" } })
      : entry;
    expect(reconstructCandidateRounds(approval, tasks, baseRuns, baseEvents, [opened]).get(opened.id))
      .toEqual([[tasks[0]!.id, prior.result.id], [tasks[1]!.id, noOp.id]]);
    expect(() => reconstructCandidateRounds(approval, tasks, baseRuns, baseEvents.map(bloatReview), [opened]))
      .toThrow(/V6 requires independently reviewed minimum-sufficient change/);
    const finding = report(2, 0, prior.result.id);
    const submit = reviewEvent(3, { tag: "SUBMIT", candidateHash: hashA, findingIds: [finding.id] });
    const correction = run(4, tasks[0]!.id, "REVIEWER", 3, prior.result.id, "CANDIDATE_DONE");
    const result = reviewed(correction, 40, [{ findingId: finding.id, verdict: "SATISFIED", rationale: "Verified correction", evidence: [] }]);
    const started = reviewEvent(4, { tag: "REVIEW_STARTED", submissionId: submit.id, runId: correction.id });
    const completed = reviewEvent(5, { tag: "REVIEW_COMPLETED", submissionId: submit.id, candidateHash: hashB, candidateEventId: result.result.id });
    const history = [opened, finding, submit, started, completed];
    const runs = [...baseRuns, correction];
    expect(reconstructCandidateRounds(approval, tasks, runs, [...baseEvents, ...result.events], history).get(completed.id))
      .toEqual([[tasks[0]!.id, result.result.id], [tasks[1]!.id, noOp.id]]);
    expect(() => reconstructCandidateRounds(approval, tasks, runs, [...baseEvents, ...result.events.map(bloatReview)], history))
      .toThrow(/V6 requires independently reviewed minimum-sufficient change/);
  });
  it("derives acceptance decisions from the canonical review fold and exact proof identity", () => {
    const first = report(2,0,prior.result.id);
    const noOpFinding = report(3,1,noOp.id);
    const inputFor = (history: readonly ReturnType<typeof reviewEvent>[]) => ({
      current:true, coherent:true, mutationConflict:false, approval, history, currentProof:history,
      diagnostic:null, rounds:reconstructCandidateRounds(approval,tasks,baseRuns,baseEvents,history), tasks, runs:baseRuns, runEvents:baseEvents,
    });
    const input = inputFor([opened,first,noOpFinding]);
    expect(deriveAcceptanceDecision(input)).toEqual({tag:"REANALYSE_NO_OP",findingIds:[noOpFinding.id]});
    expect(candidateReviewProofMatchesHistory(input.history,input.currentProof)).toBe(true);
    expect(candidateReviewProofMatchesHistory(input.history,null)).toBe(false);
    expect(candidateReviewProofMatchesHistory(input.history,[opened,first])).toBe(false);
    expect(candidateReviewProofMatchesHistory(input.history,[opened,first,first])).toBe(false);
    const refreshing={...input,coherent:false};
    expect(candidateReviewProofMatchesHistory(refreshing.history,refreshing.currentProof)).toBe(true);
    expect(deriveAcceptanceDecision(refreshing)).toEqual({tag:"NONE"});
    const submit = reviewEvent(3,{tag:"SUBMIT",candidateHash:hashA,findingIds:[first.id]});
    const queued = inputFor([opened,first,submit]);
    expect(deriveAcceptanceDecision(queued)).toEqual({tag:"QUEUED",submissionId:submit.id});
    expect(deriveAcceptanceDecision({...queued,diagnostic:{code:"CANDIDATE_PROOF_UNAVAILABLE",message:"missing",sourceDiagnostic:null,staleAuthorityOwner:null}})).toEqual({tag:"REANALYSE_PROOF_UNAVAILABLE"});
  });
  it("selects exact ordered QA submission inputs including only each latest preceding failed retest", () => {
    const first = report(2,0,prior.result.id);
    const second = report(3,0,prior.result.id);
    const unrelated = report(4,1,noOp.id);
    const failed = (n:number,findingId:typeof first.id, observed:string) =>
      reviewEvent(n,{tag:"RETEST_FAILED",findingId,candidateHash:hashB,observed,rationale:"reproduced",evidence:[]});
    const earlier = failed(5,first.id,"earlier");
    const other = failed(6,unrelated.id,"unrelated");
    const latest = failed(7,first.id,"latest");
    const submit = reviewEvent(8,{tag:"SUBMIT",candidateHash:hashB,findingIds:[second.id,first.id]});
    const later = failed(9,first.id,"later");
    // This tests the immutable selector; semantic admission is separately
    // enforced by the round/disposition fold before context selection.
    const history = [opened,first,second,unrelated,earlier,other,latest,submit,later];
    expect(candidateSubmissionEvents(approval.id,history,submit.id)).toEqual([submit,second,first,latest]);
    expect(candidateSubmissionEvents(approval.id,history.slice(0,-1),submit.id)).toEqual([submit,second,first,latest]);
    expect(()=>candidateSubmissionEvents(approval.id,history,first.id)).toThrow(/submission missing/);
    const foreign = reviewEvent(8,{tag:"SUBMIT",candidateHash:hashB,findingIds:[first.id,unrelated.id]});
    expect(()=>candidateSubmissionEvents(approval.id,[...history.slice(0,7),foreign],foreign.id)).toThrow(/one task/);
    expect(()=>candidateSubmissionEvents(approval.id,history.map(value=>value.id===second.id?{...value,approvalId:identity("approval",2)} as typeof value:value),submit.id)).toThrow(/stream identity/);
  });
  it("reconstructs exact historical replacement and reopens disposed reports without absorbing other open reports", () => {
    const first = report(2,0,prior.result.id);
    const withdrawal = reviewEvent(3,{tag:"DISPOSITION",findingId:first.id,candidateHash:hashA,outcome:"WITHDRAWN",rationale:"mistaken report",followupWorkItemId:null,withdrawalAttestation:"NOT_A_KNOWN_UNMET_OBLIGATION"});
    const submitted = report(4,0,prior.result.id);
    const other = report(5,0,prior.result.id);
    const unchanged = report(6,1,noOp.id);
    const submit = reviewEvent(7,{tag:"SUBMIT",candidateHash:hashA,findingIds:[submitted.id]});
    const correction = run(4,tasks[0]!.id,"REVIEWER",3,prior.result.id,"CANDIDATE_DONE");
    const result = reviewed(correction,40,[{findingId:submitted.id,verdict:"NOT_REPRODUCED",rationale:"independent evaluation",evidence:[{relativePath:"review.txt",sha256:hashA,mediaType:"text/plain"}]}]);
    const started = reviewEvent(8,{tag:"REVIEW_STARTED",submissionId:submit.id,runId:correction.id});
    const completed = reviewEvent(9,{tag:"REVIEW_COMPLETED",submissionId:submit.id,candidateHash:hashB,candidateEventId:result.result.id});
    const history = [opened,first,withdrawal,submitted,other,unchanged,submit,started,completed];
    const runs = [...baseRuns,correction], events = [...baseEvents,...result.events];
    const rounds = reconstructCandidateRounds(approval,tasks,runs,events,history);
    expect(rounds.get(opened.id)).toEqual([[tasks[0]!.id,prior.result.id],[tasks[1]!.id,noOp.id]]);
    expect(rounds.get(completed.id)).toEqual([[tasks[0]!.id,result.result.id],[tasks[1]!.id,noOp.id]]);
    verifyCandidateRoundHashes(history,new Map([[opened.id,hashA],[completed.id,hashB]]));
    expect(()=>verifyCandidateRoundHashes(history,new Map([[opened.id,hashA],[completed.id,hashA]]))).toThrow(/hash mismatch/);
    const queued=candidateFindingReviewStates(history.slice(0,7),rounds,tasks,runs,events);
    expect(queued.get(first.id)).toBe("WITHDRAWN");
    expect(queued.get(submitted.id)).toBe("QUEUED");
    expect(queued.get(other.id)).toBe("OPEN");
    expect(candidateFindingReviewStates(history.slice(0,8),rounds,tasks,runs,events).get(submitted.id)).toBe("CORRECTION_IN_PROGRESS");
    const findings = candidateFindingDispositions(history,rounds,tasks,runs,events);
    expect(candidateFindingReviewStates(history,rounds,tasks,runs,events).get(first.id)).toBe("RETEST_REQUIRED");
    expect(findings.get(first.id)).toBe("RETEST_REQUIRED");
    expect(findings.get(submitted.id)).toBe("RETEST_REQUIRED");
    expect(findings.get(other.id)).toBe("OPEN");
    expect(findings.get(unchanged.id)).toBe("OPEN");
    const input = {current:true,coherent:true,mutationConflict:false,approval,history,currentProof:history,diagnostic:null,rounds,tasks,runs,runEvents:events};
    expect(deriveAcceptanceDecision(input)).toEqual({tag:"REANALYSE_NO_OP",findingIds:[unchanged.id]});
    expect(deriveAcceptanceDecision({...input,currentProof:null})).toEqual({tag:"NONE"});
    expect(deriveAcceptanceDecision({...input,diagnostic:{code:"SOURCE_AUTHORITY_STALE",message:"source",sourceDiagnostic:null,staleAuthorityOwner:null}})).toEqual({tag:"RECONCILE_SOURCE"});
    expect(deriveAcceptanceDecision({...input,diagnostic:{code:"STALE_AUTHORITY",message:"material",sourceDiagnostic:null,staleAuthorityOwner:"R1"}})).toEqual({tag:"RECONCILE_AUTHORITY",owner:"R1"});
    expect(deriveAcceptanceDecision({...input,diagnostic:{code:"CANDIDATE_PROOF_UNAVAILABLE",message:"patch",sourceDiagnostic:null,staleAuthorityOwner:null}})).toEqual({tag:"REANALYSE_PROOF_UNAVAILABLE"});
    const failedRetest=reviewEvent(10,{tag:"RETEST_FAILED",findingId:submitted.id,candidateHash:hashB,observed:"still failing",rationale:"reproduced",evidence:[]});
    expect(candidateFindingDispositions([...history,failedRetest],rounds,tasks,runs,events).get(submitted.id)).toBe("RETEST_FAILED");
    expect(()=>candidateFindingDispositions([...history,failedRetest,reviewEvent(11,{tag:"DISPOSITION",findingId:submitted.id,candidateHash:hashB,outcome:"WITHDRAWN",rationale:"waive",followupWorkItemId:null,withdrawalAttestation:"NOT_A_KNOWN_UNMET_OBLIGATION"})],rounds,tasks,runs,events)).toThrow(/independent supporting/);
    expect(()=>reconstructCandidateRounds(approval,tasks,runs,events.filter(value=>value.id!==prior.result.id),history)).toThrow();
    expect(qaReviewAssessmentsAreAdmitted(result.review.event,[submitted.id])).toBe(true);
    expect(qaReviewAssessmentsAreAdmitted(result.review.event,[other.id])).toBe(false);
    expect(qaReviewAssessmentsAreAdmitted(result.review.event,null)).toBe(false);
  });
});

describe("source-aware material purpose and legacy identity", () => {
  it("does not collapse mandatory Order and explicit project bindings of the same logical reference", () => {
    const shared="GW-DOC-LIFECYCLE-CONTEXT-V3";
    const authority={authorityRefs:[[shared,"docs/project.md"],["PROJECT-ONLY","docs/only.md"]] as const};
    expect(resolveSourceAwareAuthorityRefs(authority,[shared,"ORDER-ONLY"],{},[shared],[shared,"ORDER-ONLY"],["PROJECT-ONLY"]))
      .toEqual({projectRefs:[shared,"PROJECT-ONLY"].sort(),orderRefs:[shared,"ORDER-ONLY"].sort()});
    expect(()=>resolveSourceAwareAuthorityRefs(authority,[],{},[shared],[],[])).toThrow("mandatory Order authority is unavailable");
    expect(()=>resolveSourceAwareAuthorityRefs(authority,[shared],{},[],[],["MISSING-PROJECT"])).toThrow("project-owned AuthorityRef is unavailable");
    expect(resolveSourceAwareAuthorityRefs(authority,[shared,"ORDER-ONLY"],{[shared]:["ORDER-ONLY"]},[shared],[],[]))
      .toEqual({projectRefs:[],orderRefs:[shared,"ORDER-ONLY"].sort()});
  });
  it("selects exact signed project or Order membership without current catalog fallback", () => {
    const project = ArtifactRefSchema.parse({
      id:"artifact_11111111-1111-4111-8111-111111111111",
      workItemId:"work_11111111-1111-4111-8111-111111111111",
      repositoryPath:"docs/project.md",role:"GOVERNANCE",authorityLayer:"P3",
      sha256:"sha256:"+"a".repeat(64),gitCommit:"a".repeat(40),
    });
    const order = ArtifactRefSchema.parse({...project,
      id:"artifact_22222222-2222-4222-8222-222222222222",
      sha256:"sha256:"+"b".repeat(64),gitCommit:"b".repeat(40),
      orderSource:{ref:"SHARED",ownerVersion:"GW-DOC-WORK-LIFECYCLE-V2",ranges:[[0,5]]},
    });
    expect(selectSignedAuthorityMember("SHARED",project.repositoryPath,["P3"],[order,project])).toBe(project);
    expect(selectSignedAuthorityMember("SHARED",undefined,[],[project,order])).toBe(order);
    expect(()=>selectSignedAuthorityMember("SHARED",project.repositoryPath,["P3"],[order])).toThrow("exact authority ArtifactRef");
    expect(()=>selectSignedAuthorityMember("SHARED",project.repositoryPath,["P4"],[project,order])).toThrow("exact authority ArtifactRef");
    expect(()=>selectSignedAuthorityMember("SHARED",project.repositoryPath,["P3"],[project,project,order])).toThrow("exact authority ArtifactRef");
    expect(()=>selectSignedAuthorityMember("SHARED",undefined,[],[order,order])).toThrow("exact authority ArtifactRef");
    expect(()=>selectSignedAuthorityMember("MISSING",undefined,[],[project,order])).toThrow("unresolved explicit AuthorityRef");
    expect(selectSignedAuthorityMember("LEGACY",project.repositoryPath,["P3"],[project])).toBe(project);
  });
});

describe("UI-C canonical command selection", () => {
  it("selects an exact pending stage Save without broad source reconciliation", () => {
    const id = WorkItemIdSchema.parse("work_11111111-1111-4111-8111-111111111111");
    const requestId = RunEventIdSchema.parse("event_11111111-1111-4111-8111-111111111111");
    expect(selectAdmittedSourceReconciliation(id, requestId, false)).toEqual({
      workItemId: id, expectedSaveRequestEventId: requestId,
    });
    expect(selectAdmittedSourceReconciliation(id, requestId, true)).toEqual({
      workItemId: id, expectedSaveRequestEventId: requestId,
    });
    expect(selectAdmittedSourceReconciliation(id, null, true)).toEqual({});
    expect(selectAdmittedSourceReconciliation(id, null, false)).toBeNull();
  });
});

describe("EV-T01/07 exact productive evidence contract", () => {
  const ref = { relativePath: "validation/test.txt", sha256: "sha256:" + "a".repeat(64), mediaType: "text/plain" };
  const absent = { ...ref, relativePath: "src/target.ts" };
  const message = (evidence: readonly typeof ref[]) => RunEventPayloadSchema.parse({ tag: "AGENT_MESSAGE_FINAL", text: "src/target.ts:1", evidence });
  const findingId = CandidateReviewEventIdSchema.parse("review_00000000-0000-4000-8000-000000000001");
  const review = (evidence: readonly typeof ref[], nested: readonly typeof ref[]) => RunEventPayloadSchema.parse({
    tag: "REVIEW_PASSED", minimumChange: "MINIMUM_SUFFICIENT", minimumChangeSummary: null, evidence,
    qaAssessments: [{ findingId, verdict: "SATISFIED", rationale: "independent inspection", evidence: nested }],
  });

  it.each([
    ["STAGE", "R1"], ["STAGE", "R2"], ["STAGE", "DESIGN"], ["STAGE", "PLAN"], ["STAGE", "R3"],
    ["BUILDER", "EXECUTION"], ["REMEDIATOR", "EXECUTION"], ["REVIEWER", "EXECUTION"],
  ] as const)("admits only captured evidence for %s/%s", (role, stage) => {
    const payload = (refs: readonly typeof ref[]) => role === "REVIEWER" ? review([], refs) : message(refs);
    const completion = stage === "R1" ? {stage:"R1",outcome:"CONFIRMED"} as const :
      stage === "R2" ? {stage:"R2",outcome:"ACCEPTED"} as const :
      stage === "DESIGN" ? {stage:"DESIGN",outcome:"ACCEPTED"} as const :
      stage === "PLAN" ? {stage:"PLAN",outcome:"ACCEPTED"} as const :
      stage === "R3" ? {stage:"R3",outcome:"READY_FOR_SIGNOFF"} as const : null;
    const artifact = `artifact_${uuidA}` as ArtifactRefId;
    const context = { admittedEvidenceRefs: [ref], stageBlockedOwningStage: stage,
      ...(role === "STAGE" && completion !== null ? {
        stageCompletion: {stage:completion.stage,outcomes:[completion.outcome],offeredArtifactRefIds:[artifact]},
      } : {}),
      ...(role === "REVIEWER" ? { qaFindingIds: [findingId] } : {}) };
    if (role === "STAGE" && completion !== null) {
      const control = RunEventPayloadSchema.parse({tag:"STAGE_COMPLETED",completion,artifactRefIds:[artifact]});
      const run=baseRun({role:"STAGE",stage:completion.stage,executionTaskId:null,mode:"INTERACTIVE"});
      const valid=[payload([ref]),control];
      const invalid=[payload([absent]),control];
      expect(stageProviderBatchRejectionCode(run,[],valid)).toBeNull();
      expect(stageProviderBatchRejectionCode(run,[],invalid)).toBeNull();
      expect(valid.every(event=>providerEventIsAdmitted(role,event,context))).toBe(true);
      expect(invalid.every(event=>providerEventIsAdmitted(role,event,context))).toBe(false);
    }
    const empty = { ...context, admittedEvidenceRefs: [] };
    expect(providerEventIsAdmitted(role, payload([ref]), context)).toBe(true);
    expect(providerEventIsAdmitted(role, payload([]), empty)).toBe(true);
    expect(providerEventIsAdmitted(role, payload([ref]), empty)).toBe(false);
    for (const invalid of [absent, { ...ref, sha256: "sha256:" + "b".repeat(64) }, { ...ref, mediaType: "application/json" }]) {
      expect(providerEventIsAdmitted(role, payload([invalid]), context)).toBe(false);
    }
    const branchTag = role === "REVIEWER" ? "REVIEW_PASSED" : "AGENT_MESSAGE_FINAL";
    const schemaHasConstraint = (array: object) => expect.objectContaining({
      anyOf: expect.arrayContaining([expect.objectContaining({ properties: expect.objectContaining({
        tag: expect.objectContaining({ const: branchTag }),
        evidence: expect.objectContaining(array),
        ...(role === "REVIEWER" ? { qaAssessments: expect.objectContaining({
          items: expect.objectContaining({ properties: expect.objectContaining({ evidence: expect.objectContaining(array) }) }),
        }) } : {}),
      }) })]),
    });
    expect(JSON.parse(providerEventJsonSchemaTextForRole(role, context))).toEqual(schemaHasConstraint({
      items: expect.objectContaining({ anyOf: [expect.objectContaining({
        properties: expect.objectContaining({
          relativePath: expect.objectContaining({ const: ref.relativePath }),
          sha256: expect.objectContaining({ const: ref.sha256 }),
          mediaType: expect.objectContaining({ const: ref.mediaType }),
        }),
      })] }),
    }));
    expect(JSON.parse(providerEventJsonSchemaTextForRole(role, empty))).toEqual(schemaHasConstraint({ maxItems: 0 }));
    // Persisted history is not decoded under the new contextual offer.
    expect(RunEventPayloadSchema.safeParse(payload([absent])).success).toBe(true);
  });

  it("extracts canonical evidence including nested review evidence and candidate patches", () => {
    const payloads = [
      [message([ref]), [ref]], [message([]), []], [review([ref], [absent]), [ref, absent]],
      [review([], [absent]), [absent]],
      [RunEventPayloadSchema.parse({...review([ref],[absent]),qaAssessments:[
        {findingId,verdict:"SATISFIED",rationale:"first",evidence:[absent]},
        {findingId:CandidateReviewEventIdSchema.parse("review_00000000-0000-4000-8000-000000000002"),
          verdict:"SATISFIED",rationale:"second",evidence:[{...ref,relativePath:"validation/second.txt"},ref]},
      ]}),[ref,absent,{...ref,relativePath:"validation/second.txt"},ref]],
      [RunEventPayloadSchema.parse({ tag: "REVIEW_FAILED", classification: "REVIEW_FAILURE", summary: "failed", evidence: [ref], qaAssessments: [{ findingId, verdict: "FAIL_REPAIRABLE", rationale: "observed", evidence: [absent] }] }), [ref, absent]],
      [RunEventPayloadSchema.parse({ tag: "CANDIDATE_STATE_RECORDED", patch: ref, changedPaths: [] }), [ref]],
      [RunEventPayloadSchema.parse({ tag: "TASK_ALREADY_SATISFIED", summary: "no change" }), []],
    ] as const;
    for (const [payload, expected] of payloads) expect(evidenceRefsInPayload(payload)).toEqual(expected);
  });
});
