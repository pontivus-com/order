// Standalone §9 QA settlement proof at the real coordinator/authority/SQLite
// owners. The signed candidate originates in sign-off; no human QA command is
// issued. Narrow cases only: automatic settlement, genuine hold/Resume, and
// duplicate/restart convergence.
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

import type {
  HoldResumeOutput,
  LegacySettlementOutput,
  QaAdmissionOutput,
  SettlementOutput,
} from "./s9-qa-settlement-scenarios.ts";
import {
  fixturePlan,
  fixtureTask,
  ensureFixtureDist,
  multiTaskPlan,
  registerDaemonCleanup,
  tempDir,
  createRepository,
  createFakeOpenCode,
  providerEnvironment,
} from "../daemon-support.ts";

registerDaemonCleanup();

const scenarioModule = "tests/core/s9-qa-settlement-scenarios.ts";

/** Launch one Bun-only scenario child. The child owns every runtime effect and
 * prints canonical facts as JSON; this Node host keeps the case identities and
 * all assertions. */
const runScenario = <T>(
  name: string,
  args: readonly string[],
  environment: Record<string, string> = providerEnvironment(createFakeOpenCode("fix"), args[1]!),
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
    throw new TypeError("§9 QA settlement scenario did not return a canonical fact object");
  }
  return value as T;
};

describe("§9 automatic verified settlement", () => {
  it("R04 admits QA review requests only from exact retained signed obligations", () => {
    const admitted = runScenario<QaAdmissionOutput>("qa-admission", [
      createRepository(),
      tempDir("order-s9-qa-admission-"),
      "true",
    ]);
    expect(admitted).toMatchObject({
      settled: true, duplicate: false, actor: null, status: "ACTIVE",
      request: {tag:"QA_REVIEW_REQUESTED",findingIds:[admitted.reportId],candidateEventId:admitted.memberId,
        taskId:admitted.taskId,candidateHash:admitted.hash,evidence:[admitted.memberId],
        acceptanceRefs:["GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW"]},
      history:["OPENED","REPORT","QA_REVIEW_REQUESTED"],
      afterDuplicate:["OPENED","REPORT","QA_REVIEW_REQUESTED"],
    });
    expect(runScenario<QaAdmissionOutput>("qa-admission", [
      createRepository(),
      tempDir("order-s9-qa-ineligible-"),
      "false",
    ])).toMatchObject({
      settled:false,duplicate:false,request:null,status:"BLOCKED",
      history:["OPENED","REPORT","VERIFICATION_HELD"],afterDuplicate:["OPENED","REPORT","VERIFICATION_HELD"],
    });
  });

  it("settles sign-off alone as coordinator VERIFIED/COMPLETE and cannot duplicate on restart", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-settlement-");
    const output = runScenario<SettlementOutput>("settlement", [repository, state]);
    expect(output.settled).toBe(true);
    expect(output.history).toEqual(["OPENED", "VERIFIED"]);
    if (output.verified === null) throw new TypeError("settlement did not emit a VERIFIED review event");
    expect(output.verified.actor).toBe(null);
    expect(output.verified.roundEventId).toBe(output.openedId);
    expect(output.verified.candidateHash).toBe(output.hash);
    expect(output.verified.candidateMembers).toEqual([[output.taskId, output.memberId]]);
    expect(output.final).toEqual({ stage: "COMPLETE", status: "COMPLETE", outcome: "CANDIDATE_DONE" });
    expect(output.historyAfterRepeat).toEqual(["OPENED", "VERIFIED"]);
    expect(output.afterRepeat).toEqual(output.final);
    expect(output.runsStable).toBe(true);

    // Non-vacuous variant: a real signed criterion obligation with applicable
    // gate and independent reviewer evidence must settle; the same obligation
    // without that proof must not establish VERIFIED/COMPLETE.
    const criterion = "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW";
    const plan = fixturePlan.replace('"acceptanceRefs":[]', `"acceptanceRefs":["${criterion}"]`);
    const sufficient = runScenario<SettlementOutput>("settlement", [
      createRepository(), tempDir("order-s9-qa-nonvacuous-"), plan, criterion,
    ]);
    expect(sufficient, JSON.stringify(sufficient)).toMatchObject({
      settled: true, verified: { actor: null, candidateMembers: [[sufficient.taskId, sufficient.memberId]] },
      final: { stage: "COMPLETE", status: "COMPLETE", outcome: "CANDIDATE_DONE" },
      historyAfterRepeat: ["OPENED", "VERIFIED"], runsStable: true,
    });
    const insufficient = runScenario<SettlementOutput>("settlement", [
      createRepository(), tempDir("order-s9-qa-unproved-"), plan,
    ]);
    expect(insufficient.settled).toBe(false); // unavailable proof records a hold, not successful settlement
    expect(insufficient.history).toEqual(["OPENED", "VERIFICATION_HELD"]);
    expect(insufficient.final).toMatchObject({ stage: "AWAITING_ACCEPTANCE", status: "BLOCKED" });

    const mixedPlan = multiTaskPlan([
      fixtureTask("T1").replace('"acceptanceRefs":[]', `"acceptanceRefs":["${criterion}"]`),
      fixtureTask("T2", ["T1"])
        .replaceAll("src/target.ts", "src/already.ts")
        .replace('"acceptanceRefs":[]', `"acceptanceRefs":["${criterion}"]`),
    ]);
    const mixed = runScenario<SettlementOutput>("settlement", [
      createRepository(), tempDir("order-s9-qa-mixed-no-op-"), mixedPlan, criterion,
    ]);
    expect(mixed.settled).toBe(true);
    if (mixed.verified === null) throw new TypeError("mixed settlement did not emit a VERIFIED review event");
    expect(mixed.verified.candidateMembers).toHaveLength(2);
    expect(mixed.final).toEqual({ stage: "COMPLETE", status: "COMPLETE", outcome: "CANDIDATE_DONE" });

    expect(runScenario<LegacySettlementOutput>("legacy-settlement", [
      createRepository(), tempDir("order-s9-qa-legacy-verified-"),
    ])).toEqual({settled:true,history:["OPENED","REPORT","SUBMIT","REVIEW_STARTED","REVIEW_COMPLETED","VERIFIED"],
      state:"RESOLVED"});
  });
});

describe("§9 held QA and exact Resume", () => {
  it("holds on unavailable proof, consumes only its hold, then settles without task replay", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-hold-resume-");
    ensureFixtureDist();
    const output = runScenario<HoldResumeOutput>("hold-resume", [repository, state]);
    expect(output.held).toBe(false); // settlement refuses while proof is unavailable
    expect(output.heldHistory).toEqual(["OPENED", "VERIFICATION_HELD"]);
    if (output.hold === null) throw new TypeError("held settlement did not emit a VERIFICATION_HELD review event");
    expect(output.hold.actor).toBe(null);
    expect(output.hold.cause).toBe("CANDIDATE_PROOF_UNAVAILABLE");
    expect(output.hold.roundEventId).toMatch(/^review_/);
    expect(output.hold.candidateHash).toMatch(/^sha256:/);
    expect({ stage: output.heldItem.stage, status: output.heldItem.status })
      .toEqual({ stage: "AWAITING_ACCEPTANCE", status: "BLOCKED" });
    expect(output.taskState).toBe("CANDIDATE_DONE");
    expect(output.staleResume).toBe(true);
    expect(output.wrongResumeBranches).toEqual([409, 409]);
    expect(output.wrongResumeUnchanged).toBe(true);
    expect(output.genericTransitionRefused).toBe(true);
    expect(output.raceRefused).toBe(true);
    expect(output.raceMaxUnchanged).toBe(true);
    expect(output.raceHoldUnchanged).toBe(true);
    expect(output.resume).toEqual({ stage: "AWAITING_ACCEPTANCE", status: "ACTIVE" });
    if (output.resumeEvent === null) throw new TypeError("Resume did not emit a VERIFICATION_RESUMED review event");
    expect(output.resumeEvent.actor).toBe(null);
    expect(output.resumeEvent.roundEventId).toBe(output.hold.roundEventId);
    expect(output.resumeEvent.candidateHash).toBe(output.hold.candidateHash);
    expect(output.resumeEvent.holdEventId).toMatch(/^review_/);
    expect(output.duplicateResume).toBe(true);
    expect(output.settled).toBe(true);
    expect(output.finalHistory).toEqual(["OPENED", "VERIFICATION_HELD", "VERIFICATION_RESUMED", "VERIFIED"]);
    expect(output.final).toEqual({ stage: "COMPLETE", status: "COMPLETE", outcome: "CANDIDATE_DONE" });
    expect(output.runsAfter).toBe(output.runsBefore);
  });
});
