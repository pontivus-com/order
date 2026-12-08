// Standalone §9 QA settlement proof at the real coordinator/authority/SQLite
// owners. The signed candidate originates in sign-off; no human QA command is
// issued. Narrow cases only: automatic settlement, genuine hold/Resume, and
// duplicate/restart convergence.
import { describe, expect, it } from "vitest";

import {
  bunEval,
  registerDaemonCleanup,
  seedSignoffScript,
  tempDir,
  createRepository,
} from "../daemon-support.ts";

registerDaemonCleanup();

const seedCandidateScript = (repository: string, state: string): string => `
${seedSignoffScript(repository, state)}
const fs = await import("node:fs");
const execution = await import("./src/daemon/execution.ts");
const qaSettlement = await import("./src/daemon/qa-settlement.ts");
const runEvidence = await import("./src/daemon/run-evidence.ts");
const candidateVerification = await import("./src/core/candidate-verification.ts");
const task = (await coord.listExecutionTasks(runtime, work))[0];
sql.setExecutionTaskState(database, task.id, "RUNNING");
const running = { ...task, state: "RUNNING" };
const workItem = coord.getWorkItem(runtime, work);
const ordinary = await approvalAuthority.approvalContext(runtime, approval, running, "BUILDER");
const builder = execution.createExecutionRun(runtime, workItem, running, approval, "BUILDER", null, ordinary.contextHash);
const patch = runEvidence.writeRunEvidence(runtime, builder.id, "candidate/patch.diff", new TextEncoder().encode("patch"), "text/x-diff");
const candidateState = runStore.appendRunEvent(runtime, builder.id, { tag: "CANDIDATE_STATE_RECORDED", patch, changedPaths: ["src/target.ts"] });
runStore.updateRun(runtime, builder.id, { status: "COMPLETED", endedAt: timestamp });
const ordinaryReview = await approvalAuthority.approvalContext(runtime, approval, running, "REVIEWER");
const reviewer = execution.createExecutionRun(runtime, workItem, running, approval, "REVIEWER", candidateState.id, ordinaryReview.contextHash);
const validations = [];
for (const stage of ["V0","V1","V2","V3","V4","V5","V6","V7"]) {
  if (stage === "V4") runStore.appendRunEvent(runtime, reviewer.id, { tag: "REVIEW_PASSED", minimumChange: "MINIMUM_SUFFICIENT", minimumChangeSummary: null, evidence: [] });
  validations.push(runStore.appendRunEvent(runtime, reviewer.id, { tag: "VALIDATION_PASSED", stage, evidence: [] }));
}
const member = runStore.appendRunEvent(runtime, reviewer.id, { tag: "CANDIDATE_RECORDED", candidateStateEventId: candidateState.id, validationEventIds: validations.map(value => value.id) });
runStore.updateRun(runtime, reviewer.id, { status: "COMPLETED", terminalClassification: "CANDIDATE_DONE", endedAt: timestamp });
sql.setExecutionTaskState(database, task.id, "CANDIDATE_DONE");
const hash = rt.sha256Text(candidateVerification.candidateMembershipCanonicalJson(approval.id, [[task.id, member.id]]));
const append = (sequence, event) => {
  const value = { id: rt.newCandidateReviewEventId(), approvalId: approval.id, sequence, occurredAt: timestamp, actor: null, event };
  sql.storeCandidateReviewEvent(database, value);
  return value;
};
const opened = append(1, { tag: "OPENED", candidateHash: hash });
sql.updateWorkItemLifecycle(database, work, { stage: "AWAITING_ACCEPTANCE", status: "ACTIVE", outcome: null });
const patchPath = rt.statePaths(runtime.stateRoot).evidence + "/" + builder.id + "/candidate/patch.diff";
`;

type SettlementOutput = {
  settled: boolean;
  history: string[];
  verified: {
    actor: string | null;
    roundEventId: string;
    candidateHash: string;
    candidateMembers: string[][];
  };
  openedId: string;
  taskId: string;
  memberId: string;
  hash: string;
  final: { stage: string; status: string; outcome: string | null };
  afterRepeat: { stage: string; status: string; outcome: string | null };
  historyAfterRepeat: string[];
  runsStable: boolean;
};

const settlementScript = (repository: string, state: string): string => `
${seedCandidateScript(repository, state)}
const settled = await qaSettlement.settleCandidateVerification(runtime, work, approval.id, 1, () => false);
const history = await coord.observeCandidateReviewEvents(runtime, work, approval.id);
const final = coord.getWorkItem(runtime, work);
const verified = history.find(value => value.event.tag === "VERIFIED");
const before = coord.listRuns(runtime, work).map(value => value.id).join(",");
await coord.runCoordinatorTick(runtime);
await coord.runCoordinatorTick(runtime);
const afterRepeat = coord.getWorkItem(runtime, work);
const historyAfterRepeat = await coord.observeCandidateReviewEvents(runtime, work, approval.id);
const after = coord.listRuns(runtime, work).map(value => value.id).join(",");
console.log(JSON.stringify({
  settled,
  history: history.map(value => value.event.tag),
  verified: verified === undefined ? null : { actor: verified.actor, ...verified.event },
  openedId: opened.id, taskId: task.id, memberId: member.id, hash,
  final: { stage: final.stage, status: final.status, outcome: final.outcome },
  afterRepeat: { stage: afterRepeat.stage, status: afterRepeat.status, outcome: afterRepeat.outcome },
  historyAfterRepeat: historyAfterRepeat.map(value => value.event.tag),
  runsStable: before === after,
}));
database.close();
`;

describe("§9 automatic verified settlement", () => {
  it("settles sign-off alone as coordinator VERIFIED/COMPLETE and cannot duplicate on restart", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-settlement-");
    const output = bunEval(settlementScript(repository, state)) as SettlementOutput;
    expect(output.settled).toBe(true);
    expect(output.history).toEqual(["OPENED", "VERIFIED"]);
    expect(output.verified.actor).toBe(null);
    expect(output.verified.roundEventId).toBe(output.openedId);
    expect(output.verified.candidateHash).toBe(output.hash);
    expect(output.verified.candidateMembers).toEqual([[output.taskId, output.memberId]]);
    expect(output.final).toEqual({ stage: "COMPLETE", status: "COMPLETE", outcome: "CANDIDATE_DONE" });
    expect(output.historyAfterRepeat).toEqual(["OPENED", "VERIFIED"]);
    expect(output.afterRepeat).toEqual(output.final);
    expect(output.runsStable).toBe(true);
  });
});

type HoldOutput = {
  held: boolean;
  hold: { actor: string | null; cause: string; roundEventId: string; candidateHash: string; holdEventId: string };
  heldHistory: string[];
  heldItem: { stage: string; status: string };
  taskState: string;
  runsBefore: string;
  staleResume: boolean;
  resume: { stage: string; status: string };
  resumeEvent: { actor: string | null; roundEventId: string; candidateHash: string; holdEventId: string };
  duplicateResume: boolean;
  settled: boolean;
  finalHistory: string[];
  final: { stage: string; status: string; outcome: string | null };
  runsAfter: string;
};

const holdResumeScript = (repository: string, state: string): string => `
${seedCandidateScript(repository, state)}
fs.unlinkSync(patchPath);
const held = await qaSettlement.settleCandidateVerification(runtime, work, approval.id, 1, () => false);
const heldHistory = await coord.observeCandidateReviewEvents(runtime, work, approval.id);
const heldItem = coord.getWorkItem(runtime, work);
const hold = heldHistory.find(value => value.event.tag === "VERIFICATION_HELD");
const taskState = sql.loadTaskStatesForApproval(database, approval.id)[0][1];
const runsBefore = coord.listRuns(runtime, work).map(value => value.id).join(",");
fs.writeFileSync(patchPath, new TextEncoder().encode("patch"));
const expectedRunEventSequence = coord.listRuns(runtime, work)
  .flatMap(run => runStore.listRunEvents(runtime, run.id))
  .reduce((max, event) => Math.max(max, event.sequence), 0);
const command = {
  expectedApprovalId: approval.id, expectedReviewSequence: 2,
  expectedRunEventSequence, expectedCandidateHash: hash,
  roundEventId: opened.id, holdEventId: hold.id,
};
const stale = async value => {
  try { await qaSettlement.resumeQaVerification(runtime, work, value, () => false); return false; }
  catch { return true; }
};
const staleResume = await stale({ ...command, holdEventId: rt.newCandidateReviewEventId() });
const resumed = await qaSettlement.resumeQaVerification(runtime, work, command, () => false);
const duplicateResume = await stale(command);
const resumeHistory = await coord.observeCandidateReviewEvents(runtime, work, approval.id);
const resumeEvent = resumeHistory.find(value => value.event.tag === "VERIFICATION_RESUMED");
const settled = await qaSettlement.settleCandidateVerification(runtime, work, approval.id, 3, () => false);
const finalHistory = await coord.observeCandidateReviewEvents(runtime, work, approval.id);
const final = coord.getWorkItem(runtime, work);
const runsAfter = coord.listRuns(runtime, work).map(value => value.id).join(",");
console.log(JSON.stringify({
  held, hold: hold === undefined ? null : { actor: hold.actor, ...hold.event },
  heldHistory: heldHistory.map(value => value.event.tag),
  heldItem: { stage: heldItem.stage, status: heldItem.status }, taskState, runsBefore,
  staleResume,
  resume: { stage: resumed.stage, status: resumed.status },
  resumeEvent: resumeEvent === undefined ? null : { actor: resumeEvent.actor, ...resumeEvent.event },
  duplicateResume, settled,
  finalHistory: finalHistory.map(value => value.event.tag),
  final: { stage: final.stage, status: final.status, outcome: final.outcome },
  runsAfter,
}));
database.close();
`;

describe("§9 held QA and exact Resume", () => {
  it("holds on unavailable proof, consumes only its hold, then settles without task replay", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-hold-resume-");
    const output = bunEval(holdResumeScript(repository, state)) as HoldOutput;
    expect(output.held).toBe(false); // settlement refuses while proof is unavailable
    expect(output.heldHistory).toEqual(["OPENED", "VERIFICATION_HELD"]);
    expect(output.hold.actor).toBe(null);
    expect(output.hold.cause).toBe("CANDIDATE_PROOF_UNAVAILABLE");
    expect(output.hold.roundEventId).toMatch(/^review_/);
    expect(output.hold.candidateHash).toMatch(/^sha256:/);
    expect({ stage: output.heldItem.stage, status: output.heldItem.status })
      .toEqual({ stage: "AWAITING_ACCEPTANCE", status: "BLOCKED" });
    expect(output.taskState).toBe("CANDIDATE_DONE");
    expect(output.staleResume).toBe(true);
    expect(output.resume).toEqual({ stage: "AWAITING_ACCEPTANCE", status: "ACTIVE" });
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
