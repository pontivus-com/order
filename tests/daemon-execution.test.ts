// Node-hosted assertions for real daemon execution effects. Every scenario is
// executed by the Bun-only typed child in daemon-execution-scenarios.ts; no
// injected program string, hand-written result DTO or Bun value crosses back
// into this process. Case identities and assertions remain unchanged.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  createFakeOpenCode,
  createFakeOpenCodeWithOutputs,
  createRepository,
  fixtureManifest,
  fixturePlan,
  fixtureTask,
  multiTaskPlan,
  providerEnvironment,
  runGit,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";
import {
  ActiveMixedSchema,
  AggregateAtomicSchema,
  ApprovalMembershipSchema,
  AtomicSettlementSchema,
  CancelIsolationSchema,
  CancelResumeSchema,
  CapacityRefillSchema,
  ChangeBloatSchema,
  CheckpointSchema,
  CheckpointScopeSchema,
  ColdReadinessSchema,
  ConcurrentAdmissionSchema,
  ExactRejectionSchema,
  ExecutionV0V7Schema,
  FailedCheckpointSchema,
  FailureIsolationSchema,
  GateFenceSchema,
  GateSettlementSchema,
  GenuineContinuationSchema,
  GovernanceBreachSchema,
  HistoricalPackageSchema,
  LateEvidenceSchema,
  MissingEvidenceSchema,
  NoopAcceptedSchema,
  NoopRejectedSchema,
  OperationalBlockSchema,
  OperationalReplaceSchema,
  OrphanCandidateSchema,
  QaRepairSchema,
  RefillOrderSchema,
  RefillWakeSchema,
  RepairExhaustionSchema,
  RetireSiblingsSchema,
  SettlementBatchSchema,
  StaleRunningSchema,
  UnsignedCheckpointSchema,
  UnresolvedResumeSchema,
} from "./daemon-execution-contract.ts";
import { z, type ZodType } from "zod";

registerDaemonCleanup();

const scenarioModule = "tests/daemon-execution-scenarios.ts";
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

const runScenario = <T>(
  schema: ZodType<T>,
  name: ScenarioName,
  args: readonly string[] = [],
  environment: Record<string, string> = {},
): T => {
  const result = spawnSync("bun", [scenarioModule, name, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, ...environment },
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout);
  }
  const value: unknown = JSON.parse(result.stdout.trim());
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("daemon scenario did not return a canonical fact object");
  }
  return schema.parse(value);
};

const ReviewerDriveRecoverySchema = z.strictObject({
  stage: z.literal("COMPLETE"), status: z.literal("COMPLETE"), outcome: z.literal("CANDIDATE_DONE"),
  interrupted: z.literal("COORDINATOR_INTERRUPTED"),
  approvalExact: z.literal(true), taskState: z.literal("CANDIDATE_DONE"),
  triggerExact: z.literal(true), orphanCount: z.literal(0),
  reviewerRuns: z.number().int().min(2), completedReviewers: z.number().int().min(1),
  originalTerminal: z.literal(false), verified: z.literal(1), candidates: z.literal(1),
  drives: z.literal(0), providers: z.literal(0), drains: z.literal(0),
  runIds: z.array(z.string()), eventIds: z.array(z.string()),
  reviewIds: z.array(z.string()), replayStable: z.literal(true),
});

describe("daemon control plane", () => {
  it("U2-C07.02 scheduler returns only positively proved invalid initial specification", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-initial-specification-");
    const planPath = join(repository, "docs", "plan.md");
    writeFileSync(planPath, fixturePlan.replace('"gateIds":["test"]', '"gateIds":["test","missing"]'));
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    // Materialize an exact historical signed package at the persistence boundary.
    // Current Sign-off must reject it; this is not a successful Sign-off proof.
    const binary = createFakeOpenCode("fix");
    const output = runScenario(HistoricalPackageSchema, 
      "u2-c07-02", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(output).toEqual({rejectedSignoff:true,readRefused:true,readUnchanged:true,
      staleUnchanged:true,missingUnchanged:true,returned:true,oldTaskBlocked:true,noRun:true,repeated:true});
  });

  it("U2-C07.01 exact Approval task membership preserves current and historical boundaries", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-approval-task-membership-");
    const binary = createFakeOpenCode("fix");
    const output = runScenario(ApprovalMembershipSchema, 
      "approval-membership", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(output).toEqual({
      empty: 0,
      historical: ["BLOCKED"],
      unavailableRejected: true,
      unavailableTaskCount: 1,
      foreignRejected: true,
      currentOnly: true,
      explicitCurrent: true,
      upstream: 0,
      retained: true,
      workItemUnchanged: true,
    });
  });

  it("requires explicit semantic classification for zero-diff builder success", () => {
    const acceptedRepository = createRepository();
    const acceptedState = tempDir("order-daemon-explicit-noop-");
    const acceptedBinary = createFakeOpenCode("noop");
    const accepted = runScenario(NoopAcceptedSchema, 
      "explicit-noop-accepted", [acceptedRepository, acceptedState, acceptedBinary],
      providerEnvironment(acceptedBinary, acceptedState),
    );

    expect(accepted.workItem).toMatchObject({
      stage: "COMPLETE",
      status: "COMPLETE",
      outcome: "ALREADY_SATISFIED",
    });
    expect(accepted.taskState).toBe("ALREADY_SATISFIED");
    expect(accepted.runs).toContainEqual(
      expect.objectContaining({
        role: "BUILDER",
        status: "COMPLETED",
        terminalClassification: "ALREADY_SATISFIED",
      }),
    );

    const rejectedRepository = createRepository();
    const rejectedState = tempDir("order-daemon-silent-noop-");
    const rejectedBinary = createFakeOpenCode("empty");
    const rejected = runScenario(NoopRejectedSchema, 
      "silent-noop-rejected", [rejectedRepository, rejectedState, rejectedBinary],
      providerEnvironment(rejectedBinary, rejectedState),
    );

    expect(rejected.workItem).toMatchObject({
      stage: "EXECUTION",
      status: "BLOCKED",
      outcome: null,
    });
    expect(rejected.taskState).toBe("BLOCKED");
    const providerFailures = rejected.failures.filter(
      (run) => run.terminalClassification === "PROVIDER_FAILURE",
    );
    expect(providerFailures).toHaveLength(2);
    expect(providerFailures.every((run) =>
      run.diagnosticEvidence.length > 0 &&
      run.failureEvidence.length > 0 &&
      JSON.stringify(run.failureEvidence) === JSON.stringify(run.diagnosticEvidence)
    )).toBe(true);
  });


  it("admits two independent tasks concurrently without awaiting either provider turn", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-concurrent-admission-");
    const binary = createFakeOpenCode("noop-delay");
    writeFileSync(
      join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = runScenario(ConcurrentAdmissionSchema, 
      "concurrent-admission", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.beforeRelease.tick.result).toBe("STARTED");
    expect(output.beforeRelease.taskStates).toEqual(["RUNNING", "RUNNING"]);
    expect(output.beforeRelease.distinctTaskIds).toBe(2);
    expect(output.beforeRelease.roles).toEqual(["BUILDER", "BUILDER"]);
    expect(output.beforeRelease.statuses).toEqual(["RUNNING", "RUNNING"]);
    expect(output.beforeRelease.activeProviders).toBe(2);
    expect(output.beforeRelease.drives).toBe(2);
    expect(output.beforeRelease.tickActive).toBe(false);
    expect(output.afterCompeting.runCount).toBe(2);
    expect(output.afterCompeting.drives).toBe(2);
    expect(output.afterCompeting.taskStates).toEqual(["RUNNING", "RUNNING"]);
    expect(output.afterCompeting).toMatchObject({result: "NO_WORK", executionTaskId: null, runId: null});
    expect(output.after.taskStates).toEqual(["ALREADY_SATISFIED", "ALREADY_SATISFIED"]);
    expect(output.after.runResults.every((run) =>
      run.status === "COMPLETED" && run.terminalClassification === "ALREADY_SATISFIED"
    )).toBe(true);
    expect(output.after.workItem).toMatchObject({
      stage: "COMPLETE",
      status: "COMPLETE",
      outcome: "ALREADY_SATISFIED",
    });
  });

  it("U2-P06-RECOVERY-REFILL coalesces ready decision passes after sign-off and in-flight admission", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-refill-wake-");
    const binary = createFakeOpenCode("fix");
    const output = runScenario(RefillWakeSchema, 
      "refill-wake", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(output).toEqual({ calls: 4, admittedRuns: 0, paused: false, stopped: true, timerCleared: true });
  });

  it("refills the four-slot execution capacity on a later tick", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-capacity-refill-");
    const binary = createFakeOpenCode("noop-delay");
    writeFileSync(
      join(repository, "docs", "plan.md"),
      multiTaskPlan([
        fixtureTask("T1"), fixtureTask("T2"), fixtureTask("T3"),
        fixtureTask("T4"), fixtureTask("T5"),
      ]),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = runScenario(CapacityRefillSchema, 
      "capacity-refill", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.afterFirst.result).toBe("STARTED");
    expect(output.afterFirst.taskStates.slice(0, 4)).toEqual([
      "RUNNING", "RUNNING", "RUNNING", "RUNNING",
    ]);
    expect(output.afterFirst.taskStates[4]).toBe("TODO");
    expect(output.afterFirst.runCount).toBe(4);
    expect(output.afterFirst.workItem).toMatchObject({ stage: "EXECUTION", status: "ACTIVE" });
    expect(output.afterSecond.result).toBe("STARTED");
    expect(output.afterSecond.taskStates).toEqual([
      "ALREADY_SATISFIED", "ALREADY_SATISFIED", "ALREADY_SATISFIED",
      "ALREADY_SATISFIED", "ALREADY_SATISFIED",
    ]);
    expect(output.afterSecond.runCount).toBe(5);
    expect(output.afterSecond.workItem).toMatchObject({
      stage: "COMPLETE", status: "COMPLETE", outcome: "ALREADY_SATISFIED",
    });
  });

  it("refuses ineligible and stale exact execution eligibility without mutating tasks", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-exact-rejection-");
    const binary = createFakeOpenCode("fix");
    writeFileSync(
      join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2", ["T1"])]),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = runScenario(ExactRejectionSchema, 
      "exact-rejection", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.ineligibleMessage).toContain("not currently eligible");
    expect(output.staleMessage).toContain("stale");
    expect(output.taskStates).toEqual(["TODO", "TODO"]);
    expect(output.runCount).toBe(0);
  });

  it("R04 binds QA repair to the exact failed reviewer assessment", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-qa-repair-");
    const binary = createFakeOpenCode("qa-repair");
    const criterion = "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW";
    const plan = fixturePlan.replace('"acceptanceRefs":[]', `"acceptanceRefs":["${criterion}"]`);
    const result = runScenario(QaRepairSchema, 
      "qa-repair", [repository, state, binary, plan, criterion], providerEnvironment(binary, state),
    );
    expect(result).toMatchObject({roles:["BUILDER","REVIEWER","REVIEWER","REMEDIATOR","REVIEWER"],
      failed:true,exactRepair:true,exactRequest:true,positive:true,
      history:["OPENED","REPORT","QA_REVIEW_REQUESTED","REVIEW_STARTED","REVIEW_COMPLETED","VERIFIED"],
      final:{stage:"COMPLETE",status:"COMPLETE",outcome:"CANDIDATE_DONE"}});
  });

  it("IA39 retains the latest preceding failed retest in resubmitted QA reviewer context", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-ia39-retest-context-");
    const binary = createFakeOpenCode("qa-repair");
    const criterion = "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW";
    const plan = fixturePlan.replace('"acceptanceRefs":[]', `"acceptanceRefs":["${criterion}"]`);
    const result = runScenario(z.strictObject({
      inputTags: z.array(z.string()), inputIds: z.array(z.string()), expectedIds: z.array(z.string()),
      originalSubmissionExcluded: z.boolean(), exactTrigger: z.boolean(),
      storedHash: z.string(), reconstructedHash: z.string(), repeatHash: z.string(),
      restartHash: z.string(), foreignTriggerRefused: z.boolean(), refusalNoEffect: z.boolean(),
    }), "retained-retest-context", [repository, state, binary, plan, criterion], providerEnvironment(binary, state));
    expect(result.inputTags).toEqual(["SUBMIT", "REPORT", "RETEST_FAILED"]);
    expect(result.inputIds).toEqual(result.expectedIds);
    expect(result.originalSubmissionExcluded).toBe(true);
    expect(result.exactTrigger).toBe(true);
    expect(result.reconstructedHash).toBe(result.storedHash);
    expect(result.repeatHash).toBe(result.storedHash);
    expect(result.restartHash).toBe(result.storedHash);
    expect(result.foreignTriggerRefused).toBe(true);
    expect(result.refusalNoEffect).toBe(true);
  });

  it("L-10 REVIEWER Drive claim recovers its exact signed task and settles once after restart", () => {
    const repository = createRepository();
    const state = tempDir("order-l10-reviewer-drive-");
    const binary = createFakeOpenCode("fix");
    const environment = providerEnvironment(binary, state);
    const claimed = spawnSync("bun", [scenarioModule, "reviewer-drive-claim", repository, state, binary], {
      cwd: process.cwd(), encoding: "utf8", env: { ...process.env, ...environment },
    });
    expect(claimed.signal, claimed.stderr || claimed.stdout).toBe("SIGKILL");
    expect(claimed.status).toBeNull();
    const recovered = runScenario(ReviewerDriveRecoverySchema, "reviewer-drive-recovery",
      [repository, state, binary], environment);
    expect(recovered.reviewerRuns).toBeGreaterThanOrEqual(2);
    expect(recovered.completedReviewers).toBeGreaterThanOrEqual(1);
    expect(recovered.originalTerminal).toBe(false);
    expect(recovered.approvalExact).toBe(true);
    expect(recovered.taskState).toBe("CANDIDATE_DONE");
    expect(recovered.triggerExact).toBe(true);
    expect(recovered.orphanCount).toBe(0);
    expect(recovered.verified).toBe(1);
    expect(recovered.candidates).toBe(1);
    expect(recovered.drives).toBe(0);
    expect(recovered.providers).toBe(0);
    expect(recovered.drains).toBe(0);
    expect(recovered.replayStable).toBe(true);
  });

  it("executes sign-off through BUILDER, one REMEDIATOR, final REVIEWER V0-V7, and aggregate completion", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-execution-");
    const binary = createFakeOpenCode("fix");

    const output = runScenario(ExecutionV0V7Schema, 
      "execution-v0-v7", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.tick.result).toBe("STARTED");
    expect(output.workItem, JSON.stringify(output)).toMatchObject({
      stage: "COMPLETE",
      status: "COMPLETE",
      outcome: "CANDIDATE_DONE",
    });
    expect(output).toMatchObject({acceptance:{final:"COMPLETE",finalOutcome:"CANDIDATE_DONE",verifiedActor:null,verifiedHash:output.acceptance.expectedHash,finalApproval:true,history:["OPENED","VERIFIED"],noReplay:true}});
    expect(output.taskState).toBe("CANDIDATE_DONE");
    expect(output.roles, JSON.stringify(output)).toEqual(["BUILDER", "REVIEWER", "REMEDIATOR", "REVIEWER"]);
    expect(output.remediationCount).toBe(1);
    expect(output.recordedCandidate).toBe(output.candidateTrigger);
    expect(output.passes).toEqual(["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7"]);
    expect(output.reviewPassBeforeV4).toBe(true);
    expect(output.architectureGatePasses).toBe(1);
    expect(output.providerDiagnostics).toHaveLength(4);
    expect(output.providerDiagnostics.every((record) =>
      record.providerId === "opencode" &&
      record.modelId === "glm-5.3-flash-free" &&
      record.outcome === "SUCCEEDED" &&
      record.failurePhase === null &&
      record.exceptionMessage === null
    )).toBe(true);
    // Retained task/QA/Retry binding: the single Project-qualified model and
    // its immutable method stay bound across BUILDER, ordinary REVIEWER, the
    // REMEDIATOR retry and the final QA-linked REVIEWER. No role, retry or QA
    // turn re-resolves a current default or a foreign Project's selection.
    const [builderDiagnostic, , remediatorDiagnostic, qaReviewerDiagnostic] = output.providerDiagnostics;
    expect(builderDiagnostic?.modelId).toBe("glm-5.3-flash-free");
    expect(remediatorDiagnostic?.modelId).toBe(builderDiagnostic?.modelId);
    expect(qaReviewerDiagnostic?.modelId).toBe(builderDiagnostic?.modelId);
    expect(output.diagnosticsBeforeProviderEvents).toBe(true);
  });

  it("executes signed BUILDER checkpoints and continues the same Run/provider session", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-checkpoint-");
    const binary = createFakeOpenCode("checkpoint");

    const output = runScenario(CheckpointSchema, 
      "checkpoint", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.workItem).toMatchObject({
      stage: "AWAITING_ACCEPTANCE",
      status: "ACTIVE",
      outcome: null,
    });
    expect(output.eventTags).toContain("GATE_CHECKPOINT_REQUESTED");
    expect(output.eventTags).toContain("GATE_PASSED");
    expect(output.eventTags.indexOf("GATE_CHECKPOINT_REQUESTED"))
      .toBeLessThan(output.eventTags.indexOf("GATE_PASSED"));
    expect(output.eventTags.indexOf("GATE_PASSED"))
      .toBeLessThan(output.eventTags.indexOf("CANDIDATE_STATE_RECORDED"));
    expect(output.checkpointGateIds).toEqual(["test", "test"]);
    expect(output.diagnosticSessions).toHaveLength(2);
    expect(new Set(output.diagnosticSessions).size).toBe(1);
    expect(new Set(output.diagnosticPrompts).size).toBe(2);
    expect(output.returnedEvidence).toHaveLength(1);
    expect(output.checkpointEvidence).toContainEqual(output.returnedEvidence[0]);
    expect(output.evidenceReadback).toBe(true);
  });

  it("EV-T03 rejects unoffered evidence before execution controlling effects", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-ev-t03-execution-");
    const scenario = "BUILDER-checkpoint";
    const binary = createFakeOpenCode("missing-evidence-" + scenario);
    const output = runScenario(MissingEvidenceSchema, "missing-evidence",
      [repository, state, binary, scenario], providerEnvironment(binary, state));
    expect(output.work).toMatchObject({stage:"EXECUTION",status:"BLOCKED"});
    expect(output.task).toBe("BLOCKED");
    expect(output.active).toBe(0);
    expect(output.results.length).toBeGreaterThan(0);
    for (const run of output.results) {
      expect(run).toMatchObject({status:"FAILED",classification:"PROVIDER_FAILURE"});
      expect(run.failure).toMatchObject({tag:"PROVIDER_FAILED",detail:expect.stringContaining("not offered")});
      expect(run.diagnostic).toMatchObject({outcome:"INVALID_OUTPUT",failurePhase:"ADMISSION",formatRepairAttempted:false});
      expect(run.effects).toEqual([]);
      expect(run.verdict).toBeNull();
    }
  });

  it.each([
    "BUILDER-checkpoint", "BUILDER-noop", "REVIEWER-pass", "REVIEWER-fail", "REMEDIATOR",
  ])("EV-T03/04/05: verifies evidence admission and settlement for %s", (scenario) => {
    const repository = createRepository();
    const state = tempDir("order-daemon-execution-evidence-");
    const binary = createFakeOpenCode("missing-evidence-" + scenario);
    const output = runScenario(MissingEvidenceSchema, 
      "missing-evidence", [repository, state, binary, scenario], providerEnvironment(binary, state),
    );
    expect(output.results.length).toBeGreaterThan(0);
    expect(output.active).toBe(0);
    expect(output.task).toBe("BLOCKED");
    expect(output.work).toMatchObject({stage:"EXECUTION",status:"BLOCKED"});
    expect(output.active).toBe(0);
    for (const run of output.results) {
      expect(run.status).toBe("FAILED");
      expect(run.classification).toBe("PROVIDER_FAILURE");
      expect(run.failure.detail).toContain("not offered");
      expect(run.diagnostic).toMatchObject({outcome:"INVALID_OUTPUT",failurePhase:"ADMISSION",formatRepairAttempted:false});
      expect(run.effects).toEqual([]);
    }
  });

  it.each([
    ["BUILDER", "checkpoint", "missing"],
    ["BUILDER", "noop", "corrupt"],
    ["REVIEWER", "fix", "missing"],
    ["REVIEWER", "evidence-review-pass", "nonregular"],
    ["REMEDIATOR", "evidence-remediator-block", "missing"],
  ] as const)("EV-T04/06 proves late %s/%s %s settlement", (role,mode,kind) => {
    const repository=createRepository();
    const state=tempDir("order-daemon-late-evidence-");
    const binary=createFakeOpenCode(mode);
    const output=runScenario(LateEvidenceSchema, 
      "late-evidence", [repository, state, binary, role, mode, kind], providerEnvironment(binary, state),
    );
    expect(output.injected).toMatchObject({lookup:5,kind,outcome:"SUCCEEDED"});
    expect(output.run).toMatchObject({status:"FAILED",terminalClassification:"PRECONDITION_FAILED"});
    expect(output.failure).toMatchObject({tag:"PRODUCTIVE_INVOCATION_FAILED",detail:expect.stringContaining("prepared.json")});
    expect(output.task.state).toBe("BLOCKED");
    expect(output.work).toMatchObject({stage:"EXECUTION",status:"BLOCKED"});
    expect(output.active).toBe(false);
    expect(output.effects).toEqual([]);
    if (mode==="noop") expect(output.recovery).toMatchObject({
      eligible:true,newRun:true,classification:"ALREADY_SATISFIED",task:"ALREADY_SATISFIED",
      work:{stage:"COMPLETE"},preserved:true,noops:1,
    });
  });

  it("EV-T04 refuses post-admission execution evidence loss", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-ev-t04-execution-");
    const role = "REVIEWER";
    const mode = "evidence-review-pass";
    const kind = "nonregular";
    const binary = createFakeOpenCode(mode);
    const output = runScenario(LateEvidenceSchema, 
      "late-evidence", [repository, state, binary, role, mode, kind], providerEnvironment(binary, state),
    );
    expect(output.injected).toMatchObject({lookup:5,kind,outcome:"SUCCEEDED"});
    expect(output.run).toMatchObject({status:"FAILED",terminalClassification:"PRECONDITION_FAILED"});
    expect(output.failure).toMatchObject({tag:"PRODUCTIVE_INVOCATION_FAILED",detail:expect.stringContaining("prepared.json")});
    expect(output.task.state).toBe("BLOCKED");
    expect(output.work).toMatchObject({stage:"EXECUTION",status:"BLOCKED"});
    expect(output.active).toBe(false);
    expect(output.effects).toEqual([]);
  });

  it("rejects an unsigned BUILDER checkpoint before executing the gate", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-checkpoint-unsigned-");
    const binary = createFakeOpenCode("checkpoint-unsigned");

    const output = runScenario(UnsignedCheckpointSchema, 
      "checkpoint-unsigned", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.run).toMatchObject({
      status: "FAILED",
      terminalClassification: "PROVIDER_FAILURE",
    });
    expect(output.checkpointResults).toBe(0);
    expect(output.tags).not.toContain("GATE_CHECKPOINT_REQUESTED");
    expect(output.providerFailure).toMatchObject({
      tag: "PROVIDER_FAILED",
    });
    expect(output.providerFailure?.detail).toContain(
      "checkpoint gateId is not an admitted signed gate",
    );
  });

  it("continues a failed signed checkpoint only to an explicit execution block", () => {
    const repository = createRepository();
    const failingManifest = fixtureManifest.replace(
      'argv = ["bash", "-c", "test -f src/target.ts"]',
      'argv = ["bash", "-c", "exit 1"]',
    );
    writeFileSync(join(repository, "pontivus-order.toml"), failingManifest);
    runGit(repository, "add", "pontivus-order.toml");
    runGit(repository, "commit", "--amend", "--no-edit");

    const state = tempDir("order-daemon-checkpoint-fail-");
    const binary = createFakeOpenCode("checkpoint-fail");
    const output = runScenario(FailedCheckpointSchema, 
      "checkpoint-fail", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.workItem).toMatchObject({ stage: "EXECUTION", status: "BLOCKED" });
    expect(output.builder).toMatchObject({
      status: "BLOCKED",
      terminalClassification: "PRECONDITION_FAILED",
    });
    expect(output.tags).toContain("GATE_CHECKPOINT_REQUESTED");
    expect(output.tags).toContain("GATE_FAILED");
    expect(output.tags).toContain("STAGE_BLOCKED");
    expect(output.sessions).toHaveLength(2);
    expect(new Set(output.sessions).size).toBe(1);
  });

  it("rejects an out-of-scope checkpoint diff before executing the gate", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-checkpoint-scope-");
    const binary = createFakeOpenCode("checkpoint-outside");

    const output = runScenario(CheckpointScopeSchema, 
      "checkpoint-scope", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.gateResults).toBe(0);
    expect(output.v2Failures).toHaveLength(1);
    expect(output.v2Failures[0]).toMatchObject({
      tag: "VALIDATION_FAILED",
      stage: "V2",
      classification: "SCOPE_BREACH",
    });
    expect(output.workItem.stage).toBe("PLAN");
  });

  it("classifies a failed V5 governance fitness gate as GOVERNANCE_BREACH", () => {
    const repository = createRepository();
    const failingManifest = fixtureManifest.replace(
      'argv = ["bash", "-c", "test -f AGENTS.md"]',
      'argv = ["bash", "-c", "exit 1"]',
    );
    writeFileSync(join(repository, "pontivus-order.toml"), failingManifest);
    runGit(repository, "add", "pontivus-order.toml");
    runGit(repository, "commit", "--amend", "--no-edit");

    const state = tempDir("order-daemon-governance-breach-");
    const binary = createFakeOpenCode("fix");

    const output = runScenario(GovernanceBreachSchema, 
      "governance-breach", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.failures).toHaveLength(1);
    expect(output.failures[0]).toMatchObject({
      tag: "VALIDATION_FAILED",
      stage: "V5",
      classification: "GOVERNANCE_BREACH",
    });
  });

  it("classifies reviewer-proven removable surface as V6 CHANGE_BLOAT and permits one reduction", () => {
    const repository = createRepository();
    const planPath = join(repository, "docs", "plan.md");
    writeFileSync(
      planPath,
      readFileSync(planPath, "utf8").replace(
        '"scope":["src/target.ts"]',
        '"scope":["src/**"]',
      ),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const state = tempDir("order-daemon-change-bloat-");
    const binary = createFakeOpenCode("bloat");
    const output = runScenario(ChangeBloatSchema, 
      "change-bloat", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.v6Bloat).toHaveLength(1);
    expect(output.v6Bloat[0]).toMatchObject({
      tag: "VALIDATION_FAILED",
      stage: "V6",
      classification: "CHANGE_BLOAT",
      summary: "src/extra.ts is removable",
    });
    expect(output.roles).toEqual(["BUILDER", "REVIEWER", "REMEDIATOR", "REVIEWER"]);
    expect(output.v6Passes).toBe(1);
    expect(output.task.state).toBe("CANDIDATE_DONE");
    expect(output.workItem).toMatchObject({
      stage: "AWAITING_ACCEPTANCE",
      status: "ACTIVE",
      outcome: null,
    });
  });

  it("blocks after the same semantic failure recurs instead of creating a second remediator", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-repair-exhaustion-");
    const binary = createFakeOpenCode("no-fix");

    const output = runScenario(RepairExhaustionSchema, 
      "repair-exhaustion", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.workItem).toMatchObject({ stage: "EXECUTION", status: "BLOCKED" });
    expect(output.taskState).toBe("BLOCKED");
    expect(output.roles).toEqual(["BUILDER", "REVIEWER", "REMEDIATOR", "REVIEWER"]);
    expect(output.remediators).toBe(1);
    expect(output.reviewFailures).toBe(2);
  });

  it("replaces the first operational loss with the same action key and blocks the second", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-operational-");
    const binary = createFakeOpenCode("fix");

    const output = runScenario(OperationalReplaceSchema, 
      "operational-replace", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.sameActionKey).toBe(true);
    expect(output.firstTwoRoles).toEqual(["BUILDER", "BUILDER"]);
    expect(output.final, JSON.stringify(output)).toMatchObject({ status: "ACTIVE", stage: "AWAITING_ACCEPTANCE" });

    const repository2 = createRepository();
    const state2 = tempDir("order-daemon-operational-block-");
    const output2 = runScenario(OperationalBlockSchema, 
      "operational-block", [repository2, state2, binary], providerEnvironment(binary, state2),
    );

    expect(output2.tick.result).toBe("NO_WORK");
    expect(output2.workItem).toMatchObject({ status: "BLOCKED", stage: "EXECUTION" });
    expect(output2.taskState).toBe("BLOCKED");
    expect(output2.runCount).toBe(2);
  });

  it("cancellation blocks execution and explicit resume returns only the task to TODO", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-cancel-");
    const binary = createFakeOpenCode("fix");

    const output = runScenario(CancelResumeSchema, 
      "cancel-resume", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.cancelled.status).toBe("CANCELLED");
    expect(output.afterCancel.workItem.status).toBe("BLOCKED");
    expect(output.afterCancel.task.state).toBe("BLOCKED");
    expect(output.afterResume.workItem.status).toBe("ACTIVE");
    expect(output.afterResume.task.state).toBe("TODO");
    expect(output.afterResume.runs).toHaveLength(1);
    expect(output.afterResume.runs[0]?.status).toBe("CANCELLED");
  });

  it("keeps an independent sibling task intact when one concurrent task is cancelled", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-cancel-isolation-");
    const binary = createFakeOpenCode("noop-delay");
    writeFileSync(
      join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = runScenario(CancelIsolationSchema, 
      "cancel-isolation", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.afterCancel.cancelled).toBe("CANCELLED");
    expect(output.afterCancel.siblingStatus).toBe("RUNNING");
    expect(output.afterCancel.taskStates).toEqual(["BLOCKED", "RUNNING"]);
    expect(output.afterCancel.siblingDrive).toBe(true);
    expect(output.afterDrain.cancelled).toBe("CANCELLED");
    expect(output.afterDrain.sibling).toMatchObject({
      status: "COMPLETED",
      terminalClassification: "ALREADY_SATISFIED",
    });
    expect(output.afterDrain.taskStates).toEqual(["BLOCKED", "ALREADY_SATISFIED"]);
    expect(output.afterDrain.workItem).toMatchObject({ stage: "EXECUTION", status: "BLOCKED" });
  });

  it("isolates a task-local operational block from an independently driven sibling", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-failure-isolation-");
    const binary = createFakeOpenCode("noop");
    writeFileSync(
      join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = runScenario(FailureIsolationSchema, 
      "failure-isolation", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.tick.result).toBe("STARTED");
    expect(output.tick.executionTaskId).toBe(output.taskIds[1]);
    expect(output.tick.runId).toBe(output.siblingRun);
    expect(output.taskStates).toEqual(["BLOCKED", "ALREADY_SATISFIED"]);
    expect(output.sibling).toMatchObject({
      status: "COMPLETED",
      terminalClassification: "ALREADY_SATISFIED",
    });
    expect(output.siblingRunCount).toBe(1);
    expect(output.blockedRunCount).toBe(2);
  });

  it("refills WorkItems with no admitted task before WorkItems that already own one", () => {
    const output = runScenario(RefillOrderSchema, "refill-order");
    expect(output.none).toEqual(["approval_a", "approval_b", "approval_c"]);
    expect(output.secondAdmitted).toEqual(["approval_a", "approval_c", "approval_b"]);
    expect(output.mixed).toEqual(["approval_b", "approval_a", "approval_c"]);
  });

  it("U2-DEC06-EXECUTION-SETTLEMENT-BATCH", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-settlement-batch-");
    // Invalid complete batch at the real provider boundary: two mutually
    // exclusive controlling actions in one response, with no seeded successor.
    const invalidBatch = JSON.stringify([
      { tag: "STAGE_BLOCKED", reason: "batch has two controls", owningStage: "EXECUTION" },
      { tag: "TASK_ALREADY_SATISFIED", summary: "conflicting no-op" },
    ]);
    const binary = createFakeOpenCodeWithOutputs([invalidBatch], "fix");
    const output = runScenario(SettlementBatchSchema, 
      "settlement-batch", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(output.controlling).toEqual([]);
    expect(output.gates).toBe(0);
    expect(output.v4ToV7).toBe(0);
    expect(output.failures).toHaveLength(1);
    expect(output.failures[0]!.classification).toBe("PRECONDITION_FAILED");
    expect(output.status).toBe("FAILED");
    expect(output.terminal).toBe("PRECONDITION_FAILED");
    expect(output.taskState).toBe("BLOCKED");
    expect(output.attempts).toEqual([output.attempts[0], output.attempts[0]]);
    expect(output.otherRunsUnchanged).toBe(true);
    expect(output.humanDecisionsUnchanged).toBe(true);
  });

  it("U2-P06-GATE-FENCE", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-gate-fence-");
    const manifestPath = join(repository,"pontivus-order.toml");
    const original = readFileSync(manifestPath,"utf8");
    const before = 'argv = ["bash", "-c", "test -f src/target.ts"]';
    const command = 'argv = ["bash", "-c", "pwd > gate-entered; while test ! -f gate-release; do sleep 0.05; done; touch gate-finished"]';
    if (original.split(before).length !== 2) throw new Error("signed gate fixture anchor changed");
    writeFileSync(manifestPath,original.replace(before,()=>command));
    runGit(repository,"add","pontivus-order.toml");
    runGit(repository,"commit","--amend","--no-edit");
    const binary = createFakeOpenCode("fix");
    const output = runScenario(GateFenceSchema, 
      "gate-fence", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(output).toEqual({
      preCancelled:true,preAbsent:true,foreignTaskRefused:true,wrongWorkspaceRefused:true,beforeEffects:true,
      exactCwd:true,aborted:true,late:null,run:"CANCELLED",task:"BLOCKED",work:"BLOCKED",events:[],drained:true,finished:false,
    });
  });

  it("settles an actual failed signed gate and its controlling validation result atomically", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-gate-settlement-");
    const binary = createFakeOpenCode("fix");
    const output = runScenario(GateSettlementSchema, 
      "gate-settlement", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(output).toEqual({before:0,afterRollback:0,rollback:true,rollbackRun:"RUNNING",
      status:"FAILED",classification:"TEST_FAILURE",task:"RUNNING",events:["GATE_FAILED","VALIDATION_FAILED"]});
  });

  it("retires only the old Approval's active sibling Runs in the upstream return transaction", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-retire-siblings-");
    writeFileSync(join(repository, "docs", "plan.md"), multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]));
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");
    const binary = createFakeOpenCode("fix");
    const output = runScenario(RetireSiblingsSchema, 
      "retire-siblings", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(output).toEqual({owner:"PLAN",tasks:["BLOCKED","BLOCKED"],
      runs:[["BLOCKED","SCOPE_BREACH"],["CANCELLED",null]],events:[["VALIDATION_FAILED"],[]]});
  });

  it("settles the aggregate from transaction-local task states and rolls back together", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-aggregate-atomic-");
    const binary = createFakeOpenCode("fix");
    writeFileSync(join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]));
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");
    const output = runScenario(AggregateAtomicSchema, 
      "aggregate-atomic", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(output).toEqual({first:"ACTIVE",rolledBack:"ACTIVE",rollbackTask:"TODO",final:"BLOCKED"});
  });

  it("U2-P06-ATOMIC-SETTLEMENT", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-atomic-settlement-");
    const binary = createFakeOpenCode("fix");
    writeFileSync(join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]));
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");
    const output = runScenario(AtomicSettlementSchema, 
      "atomic-settlement", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(output.before).toEqual({work:{status:"ACTIVE",stage:"EXECUTION"},tasks:["RUNNING","RUNNING"],
      runs:[["RUNNING",null],["RUNNING",null]],events:[[],[]],activeProviders:0,activeProviderDrains:0});
    expect(output.rolledBack).toBe(true);
    expect(output.afterRollback).toEqual(output.before);
    expect(output.rollbackUnchanged).toBe(true);
    expect(output.settled.work).toEqual({status:"ACTIVE",stage:"PLAN"});
    expect(output.settled.tasks).toEqual(["BLOCKED","BLOCKED"]);
    expect(output.settled.runs).toEqual([["BLOCKED","SCOPE_BREACH"],["CANCELLED",null]]);
    expect(output.settled.events).toEqual([["VALIDATION_FAILED"],[]]);
    expect(output.settled.activeProviders).toBe(0);
    expect(output.settled.activeProviderDrains).toBe(0);
    expect(output.lateUnchanged).toBe(true);
  });

  it("keeps the owner ACTIVE while an eligible sibling can progress after a task-local block", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-active-mixed-");
    const binary = createFakeOpenCode("fix");
    writeFileSync(
      join(repository, "docs", "plan.md"),
      multiTaskPlan([fixtureTask("T1"), fixtureTask("T2")]),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const output = runScenario(ActiveMixedSchema, 
      "active-mixed", [repository, state, binary], providerEnvironment(binary, state),
    );

    expect(output.tick).toMatchObject({ result: "STARTED", executionTaskId: output.taskIds[1] });
    expect(output.afterBlock.workItem).toMatchObject({ stage: "EXECUTION", status: "ACTIVE" });
    expect(output.afterBlock.taskStates).toEqual([
      `${output.taskIds[0]}:BLOCKED`, `${output.taskIds[1]}:RUNNING`,
    ]);
    // Once no independent task remains, the aggregate becomes BLOCKED.
    expect(output.afterDrain).toMatchObject({ stage: "EXECUTION", status: "BLOCKED" });
  });

  it("does not throw on a stale RUNNING link but still surfaces genuine continuation failures", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-stale-running-");
    const binary = createFakeOpenCode("fix");
    const stale = runScenario(StaleRunningSchema, 
      "stale-running", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(stale).toMatchObject({ tick: { result: "NO_WORK" }, status: "BLOCKED" });

    const activeRepository = createRepository();
    const activeState = tempDir("order-daemon-genuine-continuation-");
    const genuine = runScenario(GenuineContinuationSchema, 
      "genuine-continuation", [activeRepository, activeState, binary], providerEnvironment(binary, activeState),
    );
    expect(genuine.error).toMatch(/no Run history/);
  });

  it("U2-P06-RECOVERY-REFILL-COLD-READINESS settles interrupted work without productive readiness", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-cold-readiness-");
    const binary = createFakeOpenCode("fix");
    const output = runScenario(ColdReadinessSchema, 
      "cold-readiness", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(output.cold.runs).toHaveLength(1);
    expect(output.cold.runs[0]).toMatchObject({status:"FAILED",terminalClassification:"COORDINATOR_INTERRUPTED"});
    expect(output.cold.drives).toBe(0);
    expect(output.cold.providers).toBe(0);
    expect(JSON.stringify(output.cold.task)).toContain("RUNNING");
    expect(output.after).toEqual(output.cold);
    expect(output.unready.result).toBe("NO_WORK");
  });

  it("defers an unproved orphan candidate without relaunching its interrupted Run", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-orphan-candidate-");
    const binary = createFakeOpenCode("fix");
    const output = runScenario(OrphanCandidateSchema, 
      "orphan-candidate", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(output.deferred.result).toBe("NO_WORK");
    expect(output.preserved.status).toBe("RUNNING");
    expect(output.before).toBe(1);
    expect(output.resumed.result).toBe("STARTED");
    expect(output.resumed.runId).not.toBe(output.original);
    expect(output.interrupted.terminalClassification).toBe("COORDINATOR_INTERRUPTED");
  });

  it("refuses Resume when the selected task's blocker class is an exhausted repair budget", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-unresolved-resume-");
    const binary = createFakeOpenCode("fix");
    const output = runScenario(UnresolvedResumeSchema, 
      "unresolved-resume", [repository, state, binary], providerEnvironment(binary, state),
    );
    expect(output.error).toMatch(/preconditions are not satisfied/);
    expect(output.status).toBe("BLOCKED");
    expect(output.taskState).toBe("BLOCKED");
  });
});
