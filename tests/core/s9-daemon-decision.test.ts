// Standalone §9 daemon proof: the real operator stage-decision command at its
// owner, and the exact internal conformance turn that a committed ACCEPT owes.
// Cases are intentionally narrow; they do not repeat the legacy five-stage
// scenario or implement a second admission policy. The Bun child owns the
// scenario operations and prints canonical facts; this file keeps the
// Node-hosted assertions and case identities.
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

import {
  createRepository,
  ensureFixtureDist,
  providerEnvironment,
  registerDaemonCleanup,
  tempDir,
} from "../daemon-support.ts";
import { createFakeOpenCode } from "../ready-provider.ts";
import type {
  ApiT03ScenarioOutput,
  DecisionScenarioOutput,
  ColdAcceptedOutput,
  TerminalSettlementOutput,
  ShutdownAcceptedOutput,
  HumanLedR1Refusal,
  PostLinkedRecoveryOutput,
  TerminalPrecommitRecoveryOutput,
  ReturnScenarioOutput,
} from "./s9-daemon-decision-scenarios.ts";

registerDaemonCleanup();

const scenarioModule = "tests/core/s9-daemon-decision-scenarios.ts";
type ScenarioName = "accept-linked" | "post-linked-recovery" | "terminal-precommit-recovery" | "reject-negative-r1" | "return" | "api-t03";

const runScenario = <T>(
  name: ScenarioName,
  args: readonly string[],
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
  return value as T;
};

describe("§9 operator stage decision at the daemon owner", () => {
  it.each([
    ["decision-crash", "DECISION_COMMITTED"],
    ["adopted-crash", "ADOPTED"],
  ] as const)("recovers one ACCEPT from the %s boundary without independent consent", (boundary, phase) => {
    const repository = createRepository();
    const state = tempDir("order-s9-accepted-crash-");
    const binary = createFakeOpenCode();
    const output = runScenario<DecisionScenarioOutput>(
      "accept-linked",
      [repository, state, binary, "change-v1", "CONFIRMED", boundary],
      providerEnvironment(binary, state),
    );
    expect(output.recoveryBoundary).toBe(phase);
    expect(output.preRecoveryRunCount).toBe(2);
    expect(output.cancelledBeforeRecoveryNoEffect).toBe(true);
    expect(output.cancelledAfterRecoveryNoEffect).toBe(true);
    expect(output.exactAcceptCount).toBe(1);
    expect(output.linkedConformanceCount).toBe(1);
    expect(output.recorded.tag).toBe("STAGE_DECISION_RECORDED");
    expect(output.recorded.owningStage).toBe("R1");
    expect(output.conformance.acceptedDecisionEventId).toBe(output.acceptedDecisionId);
    expect(output.conformance.continuedFromRunId).toMatch(/^run_/);
    expect(output.acceptedOutcomeId).toBe(output.recorded.outcomeEventId);
    expect(output.predecessorRetired).toBe(true);
    expect(output.adopted).toBe(true);
    expect(output.bytes).toBe("# R1 accepted\n");
    expect(output.stage).toBe("R1");
    expect(output.duplicateConformance).toBe(true);
    for (const refusal of Object.values(output.refusals))
      expect(refusal).toMatchObject({ unchanged: true });
  });

  it("records one exact ACCEPT and admits the linked internal conformance turn", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-decision-");
    const binary = createFakeOpenCode();
    const output = runScenario<DecisionScenarioOutput>(
      "accept-linked",
      [repository, state, binary],
      providerEnvironment(binary, state),
    );
    expect(output.linkedDraftAccepted).toBe(true);
    expect(output.recorded.tag).toBe("STAGE_DECISION_RECORDED");
    expect(output.recorded.owningStage).toBe("R1");
    expect(output.recorded.outcomeEventId).toMatch(/^event_/);
    expect(output.recorded.proposalEventId).toMatch(/^event_/);
    expect(output.sequence).toBe(output.expectedSequence);
    expect(output.draftQuestionCoexist).toBe(true);
    expect(output.questionAnswered).toBe(true);
    expect(output.conformance.continuedFromRunId).toMatch(/^run_/);
    expect(output.conformance.acceptedDecisionEventId).toMatch(/^event_/);
    expect(output.acceptedDecisionId).toBe(output.conformance.acceptedDecisionEventId);
    expect(output.acceptedOutcomeId).toBe(output.recorded.outcomeEventId);
    expect(output.predecessorRetired).toBe(true);
    expect(output.adopted).toBe(true);
    expect(output.stage).toBe("R1");
    expect(output.bytes).toBe("# R1 accepted\n");
    expect(output.duplicateConformance).toBe(true);
    expect(output.exactAcceptCount).toBe(1);
    expect(output.linkedConformanceCount).toBe(1);
    for (const refusal of Object.values(output.refusals)) {
      expect(refusal).not.toBeNull();
      expect(refusal).toMatchObject({ unchanged: true });
      expect(refusal?.message).toBeTruthy();
    }
  });
});

describe("§9 terminal conformance settlement and restart-safe stage advancement", () => {
  it("recovers one ACCEPT after a real terminal provider turn crashes before atomic R1 settlement", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-terminal-precommit-crash-");
    ensureFixtureDist();
    const binary = createFakeOpenCode("stage-accepted-settlement");
    const environment = providerEnvironment(binary, state);
    const crashed = spawnSync(
      "bun",
      [scenarioModule, "accept-linked", repository, state, binary, "change-v1", "CONFIRMED", "terminal-precommit-crash"],
      { cwd: process.cwd(), encoding: "utf8", env: { ...process.env, ...environment } },
    );
    expect(crashed.signal, crashed.stderr || crashed.stdout).toBe("SIGKILL");
    expect(crashed.status).toBeNull();
    const output = runScenario<TerminalPrecommitRecoveryOutput>(
      "terminal-precommit-recovery",
      [repository, state, binary],
      environment,
    );
    expect(output).toMatchObject({
      beforeStage: "R1",
      beforeStatus: "RUNNING",
      classifiedStatus: "FAILED",
      classifiedReason: "COORDINATOR_INTERRUPTED",
      afterStage: "R2",
      acceptedCount: 1,
      adoptedCount: 1,
      linkedCount: 2,
      completionCount: 1,
      conformanceCount: 1,
      entryCount: 1,
      repeatEntryCount: 1,
      independentStartRefused: true,
    });
    expect(output.successorCount).toBeLessThanOrEqual(1);
    expect(output.repeatSuccessorCount).toBe(output.successorCount);
    expect(output.entryPending).toBe(output.repeatSuccessorCount === 0);
  });

  it("commits accepted R1 completion, conformance and R2 entry together and admits only one successor after restart", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-accepted-settlement-");
    ensureFixtureDist();
    const binary = createFakeOpenCode("stage-accepted-settlement");
    const output = runScenario<TerminalSettlementOutput>(
      "accept-linked",
      [repository, state, binary, "change-v1", "CONFIRMED", "settlement-restart"],
      providerEnvironment(binary, state),
    );
    expect(output.acceptedDecisionId).toMatch(/^event_/);
    expect(output.conformanceRunId).toMatch(/^run_/);
    expect(output.settlementEntryId).toMatch(/^event_/);
    expect(output.settlementCompletionId).toMatch(/^event_/);
    expect(output.settlementProofId).toMatch(/^event_/);
    expect(output.settledRunStatus).toBe("COMPLETED");
    expect(output.settledStage).toBe("R2");
    expect(output.completionCount).toBe(1);
    expect(output.conformanceCount).toBe(1);
    expect(output.exactAcceptCount).toBe(1);
    expect(output.entryBindsCompletion).toBe(true);
    expect(output.entryBindsConformance).toBe(true);
    expect(output.beforeRestartSuccessors).toBeLessThanOrEqual(1);
    // The readiness-gated startup may retain the committed entry until the
    // next coordinator tick; either path must admit precisely one successor.
    expect(output.afterRestartSuccessors).toBeLessThanOrEqual(1);
    if (output.afterRestartSuccessors === 0) expect(output.entryWasPending).toBe(true);
    expect(output.afterRepeatTickSuccessors).toBe(1);
    expect(output.restoredStage).toBe("R2");
    expect(output.originalRunStillCompleted).toBe(true);
    expect(output.finalAcceptCount).toBe(1);
    expect(output.finalCompletionCount).toBe(1);
    expect(output.finalConformanceCount).toBe(1);
    expect(output.successorEntryConsumed).toBe(true);
  });
});

describe("§9 accepted-conformance interruption and recovery", () => {
  it("recovers exact accepted conformance after a post-linked-start pre-provider crash and cold restart", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-post-linked-crash-");
    ensureFixtureDist();
    const binary = createFakeOpenCode("stage-delay");
    const environment = providerEnvironment(binary, state);
    const crashed = spawnSync(
      "bun",
      [scenarioModule, "accept-linked", repository, state, binary, "change-v1", "CONFIRMED", "post-linked-crash"],
      { cwd: process.cwd(), encoding: "utf8", env: { ...process.env, ...environment } },
    );
    expect(crashed.signal, crashed.stderr || crashed.stdout).toBe("SIGKILL");
    expect(crashed.status).toBeNull();
    const output = runScenario<PostLinkedRecoveryOutput>(
      "post-linked-recovery",
      [repository, state, binary],
      environment,
    );
    expect(output).toMatchObject({
      beforeLinkedCount: 1,
      afterLinkedCount: 2,
      repeatedLinkedCount: 2,
      acceptedCount: 1,
      adoptedCount: 1,
      exactContinuation: true,
      held: false,
      cancelRefused: true,
      independentStartRefused: true,
      stage: "R1",
      falseCompletion: false,
    });
    expect(output.repeatedLinkedCount).toBe(output.afterLinkedCount);
  });

  it.each([
    ["decision-cold", "DECISION_COMMITTED"],
    ["adopted-cold", "ADOPTED"],
  ] as const)("restarts a fresh daemon after %s and retains one entitled conformance Run", (boundary, phase) => {
    const repository = createRepository();
    const state = tempDir("order-s9-accepted-cold-");
    const binary = createFakeOpenCode("stage-delay");
    ensureFixtureDist();
    const output = runScenario<ColdAcceptedOutput>(
      "accept-linked",
      [repository, state, binary, "change-v1", "CONFIRMED", boundary],
      providerEnvironment(binary, state),
    );
    expect(output.boundary).toBe(phase);
    expect(output.preRestartRunCount).toBe(2);
    expect(output.acceptedDecisionId).toMatch(/^event_/);
    expect(output.beforeBootLinkedCount).toBeLessThanOrEqual(1);
    expect(output.afterTickLinkedCount).toBe(1);
    expect(output.afterRepeatLinkedCount).toBe(1);
    expect(output.persistedLinkedCount).toBe(1);
    expect(output.persistedAcceptCount).toBe(1);
    expect(output.adoptedCount).toBe(1);
    expect(output.predecessorRetired).toBe(true);
    expect(output.linkedPredecessorId).toMatch(/^run_/);
    expect(output.linkedDecisionId).toBe(output.acceptedDecisionId);
    expect(output.stage).toBe("R1");
    expect(output.fabricatedCompletion).toBe(false);
    expect(output.outputBytes).toBe("# R1 accepted\n");
  });

  it("retries the exact interrupted accepted Run after fresh cold classification without another ACCEPT", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-accepted-cold-retry-");
    ensureFixtureDist();
    const binary = createFakeOpenCode("stage-delay");
    const output = runScenario<ShutdownAcceptedOutput>(
      "accept-linked",
      [repository, state, binary, "change-v1", "CONFIRMED", "shutdown-retry"],
      providerEnvironment(binary, state),
    );
    expect(output.beforeStopStatus).toBe("RUNNING");
    expect(output.afterStopStatus).toBe("RUNNING");
    expect(output.afterWakeStatus).toBe("FAILED");
    expect(output.afterWakeClassification).toBe("COORDINATOR_INTERRUPTED");
    expect(output.exactAcceptCount).toBe(1);
    expect(output.fabricatedCompletion).toBe(false);
    expect(output.providerFailureRecorded).toBe(false);
    expect(output.physicalDrainComplete).toBe(true);
    expect(output.retry).toMatchObject({
      interruptedStatus: "FAILED",
      interruptedClassification: "COORDINATOR_INTERRUPTED",
      attempt: 4,
      linkedStartCount: 2,
      consentCount: 1,
      rejectedDuplicate: true,
      stage: "R1",
    });
    expect(output.retry?.predecessorRunId).toBe(output.linkedRunId);
    expect(output.retry?.acceptedDecisionId).toBe(output.acceptedDecisionId);
  });

  it("retains the exact ACCEPT across a fresh daemon process after provider retirement", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-accepted-shutdown-");
    ensureFixtureDist();
    const binary = createFakeOpenCode("stage-delay");
    const output = runScenario<ShutdownAcceptedOutput>(
      "accept-linked",
      [repository, state, binary, "change-v1", "CONFIRMED", "shutdown"],
      providerEnvironment(binary, state),
    );
    expect(output.acceptedDecisionId).toMatch(/^event_/);
    expect(output.linkedRunId).toMatch(/^run_/);
    expect(output).toMatchObject({
      beforeStopStatus: "RUNNING",
      afterStopStatus: "RUNNING",
      afterStopClassification: null,
      afterWakeStatus: "FAILED",
      afterWakeClassification: "COORDINATOR_INTERRUPTED",
      exactAcceptCount: 1,
      fabricatedCompletion: false,
      providerFailureRecorded: false,
      physicalDrainComplete: true,
    });
  });
});

describe("§9 restored human-led Research admission", () => {
  it.each([
    ["change-v1", "DISPROVEN"],
    ["change-v2", "DUPLICATE"],
    ["change-v2", "ALREADY_SATISFIED"],
    ["defect-v1", "ALREADY_SATISFIED"],
    ["defect-v2", "DISPROVEN"],
    ["defect-v2", "DUPLICATE"],
  ] as const)("refuses new %s %s dismissal despite the retained historical schema", (schemaId, outcome) => {
    const repository = createRepository();
    const state = tempDir("order-human-led-r1-");
    const binary = createFakeOpenCode();
    const output = runScenario<HumanLedR1Refusal>(
      "reject-negative-r1",
      [repository, state, binary, schemaId, outcome],
      providerEnvironment(binary, state),
    );
    expect(output).toMatchObject({
      schemaId,
      attemptedOutcome: outcome,
      historicAllowed: true,
      currentAllowed: ["CONFIRMED"],
      refusal: { unchanged: true, message: expect.stringContaining("not admitted") },
      stage: "R1",
      outcome: null,
      decisionEvents: 0,
      sourceUnchanged: true,
    });
  });
});

describe("§9 explicit reached-owner return", () => {
  it("settles the unaccepted draft and returns from sign-off to an earlier reached owner", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-return-");
    const binary = createFakeOpenCode();
    const output = runScenario<ReturnScenarioOutput>(
      "return",
      [repository, state, binary],
      providerEnvironment(binary, state),
    );
    expect(output.recorded.tag).toBe("STAGE_DECISION_RECORDED");
    expect(output.recorded.owningStage).toBe("AWAITING_SIGNOFF");
    expect(output.recorded.decision).toEqual({
      tag: "RETURN",
      returnTo: "R2",
      reason: "reanalyze before sign-off",
    });
    expect(output.rejected).toBe("REJECTED");
    expect(output.rejectedProposal).toBe(true);
    expect(output.adoptedRef).toBe(null);
    expect(output.terminalUnchanged).toBe(true);
    expect({ stage: output.stage, status: output.status }).toEqual({ stage: "R2", status: "ACTIVE" });
    expect(output.successorCount).toBe(1);
    expect(output.entryBindsDecision).toBe(true);
    expect(output.draftUnpublished).toBe(true);
  });

  // API-T03 reuses the committed signed fixture. One scenario drives two real
  // sign-off Returns (R2 then R1 with identical bytes), a crash with a
  // committed-but-unadmitted entry, and its restart tick; it reports only
  // canonical persisted ids/bindings for the thin assertions below.
  it("API-T03 derives exactly one successor across promotion return and restart", () => {
    const repository = createRepository();
    const state = tempDir("order-api-t03-");
    const binary = createFakeOpenCode();
    const output = runScenario<ApiT03ScenarioOutput>(
      "api-t03",
      [repository, state, binary],
      providerEnvironment(binary, state),
    );
    const variations = [
      { label: "return to R2", to: "R2", fact: output.returns[0] },
      { label: "return to older R1 with identical bytes", to: "R1", fact: output.returns[1] },
    ];
    for (const { label, to, fact } of variations) {
      expect(fact.cause, label).toBe("RETURN");
      expect(fact.from, label).toBe("AWAITING_SIGNOFF");
      expect(fact.to, label).toBe(to);
      expect(fact.causeDecisionId, label).toBe(fact.decisionId);
      expect(fact.successors.length, label).toBe(1);
      expect(fact.successors[0].entryEventId, label).toBe(fact.entryId);
      expect(fact.successors[0].initialEntry, label).toBe(true);
      expect(fact.terminalStatus, label).toBe("COMPLETED");
      expect(fact.draftRejected, label).toBe(true);
    }
    const [first, second] = output.returns;
    expect(second.previousEntryEventId).toBe(first.entryId);
    expect(second.entryId).not.toBe(first.entryId);
    expect(second.successors[0].runId).not.toBe(first.successors[0].runId);
    expect(second.successors[0].runId).not.toBe(output.olderR1Id);
    expect(output.bytes[0]).toBe(output.bytes[1]);

    expect(output.crash.previousEntryEventId).toBe(second.entryId);
    expect(output.crash.pendingBefore).toBe(output.crash.entryId);
    expect(output.crash.wakeRunId).toBe(output.crash.successors[0].runId);
    expect(output.crash.successors.length).toBe(1);
    expect(output.crash.successors[0].initialEntry).toBe(true);
    expect(output.crash.repeatRunId).toBeNull();
    expect(output.restart.entryId).not.toBe(output.crash.entryId);
    expect(output.restart.successors.length).toBe(1);
    expect(output.restart.runsAfter).toBe(output.restart.runsBefore + 1);

    expect(output.chain.headId).toBe(output.restart.entryId);
    expect(output.chain.consumed).toEqual([true, true, true, true]);
    expect(new Set(output.chain.entryIds).size).toBe(output.chain.entryIds.length);
    expect(output.chain.previousEntryEventIds.slice(1)).toEqual(output.chain.entryIds.slice(0, -1));
    expect(output.chain.previousEntryEventIds[0]).toBeNull();
    expect(output.chain.decisionCount).toBe(4);
    expect(output.chain.adoptedCount).toBe(0);
    expect(output.chain.syntheticInputCount).toBe(0);
  });
});
