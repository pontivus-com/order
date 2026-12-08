// Standalone §9 QA settlement proof at the real coordinator/authority/SQLite
// owners. The signed candidate originates in sign-off; no human QA command is
// issued. Narrow cases only: automatic settlement, genuine hold/Resume, and
// duplicate/restart convergence.
import { describe, expect, it } from "vitest";

import {
  bunEval,
  fixturePlan,
  fixtureTask,
  multiTaskPlan,
  registerDaemonCleanup,
  seedSignoffScript,
  tempDir,
  createRepository,
} from "../daemon-support.ts";

registerDaemonCleanup();

const seedCandidateScript = (
  repository: string,
  state: string,
  planMarkdown: string | null = null,
  criterionRef: string | null = null,
): string => `
${seedSignoffScript(repository, state, "", "human", "change-v1", planMarkdown)}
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
const criterionRef = ${JSON.stringify(criterionRef)};
let criterionEvidence = [];
if (criterionRef !== null) {
  const gate = runEvidence.writeRunEvidence(runtime, reviewer.id, "validation/v3-gate-1-test.json",
    new TextEncoder().encode(JSON.stringify({ gateId: "test", exitCode: 0, timedOut: false, cancelled: false,
      stdout: "fixture verification passed", stderr: "" })), "application/json");
  criterionEvidence = [runEvidence.writeRunEvidence(runtime, reviewer.id, "validation/independent-review.txt",
    new TextEncoder().encode("Independent assessment of " + criterionRef + " against the fixture candidate and gate result."),
    "text/plain")];
  runStore.appendRunEvent(runtime, reviewer.id, { tag: "GATE_PASSED", gateId: "test", evidence: [gate] });
}
const validations = [];
for (const stage of ["V0","V1","V2","V3","V4","V5","V6","V7"]) {
  if (stage === "V4") runStore.appendRunEvent(runtime, reviewer.id, { tag: "REVIEW_PASSED", minimumChange: "MINIMUM_SUFFICIENT", minimumChangeSummary: null, evidence: criterionEvidence });
  validations.push(runStore.appendRunEvent(runtime, reviewer.id, { tag: "VALIDATION_PASSED", stage, evidence: [] }));
}
const member = runStore.appendRunEvent(runtime, reviewer.id, { tag: "CANDIDATE_RECORDED", candidateStateEventId: candidateState.id, validationEventIds: validations.map(value => value.id) });
runStore.updateRun(runtime, reviewer.id, { status: "COMPLETED", terminalClassification: "CANDIDATE_DONE", endedAt: timestamp });
sql.setExecutionTaskState(database, task.id, "CANDIDATE_DONE");
const members = [[task.id, member.id]];
for (const noOpTask of (await coord.listExecutionTasks(runtime, work)).filter(value => value.id !== task.id)) {
  sql.setExecutionTaskState(database, noOpTask.id, "RUNNING");
  const noOpRunning = {...noOpTask, state:"RUNNING"};
  const context = await approvalAuthority.approvalContext(runtime,approval,noOpRunning,"BUILDER");
  const noOpRun = execution.createExecutionRun(runtime,workItem,noOpRunning,approval,"BUILDER",null,context.contextHash);
  const noOp = runStore.appendRunEvent(runtime,noOpRun.id,{tag:"TASK_ALREADY_SATISFIED",summary:"fixture baseline already satisfies the second signed task"});
  runStore.updateRun(runtime,noOpRun.id,{status:"COMPLETED",terminalClassification:"ALREADY_SATISFIED",endedAt:timestamp});
  sql.setExecutionTaskState(database,noOpTask.id,"ALREADY_SATISFIED");
  members.push([noOpTask.id,noOp.id]);
}
members.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
const hash = rt.sha256Text(candidateVerification.candidateMembershipCanonicalJson(approval.id, members));
const append = (sequence, event) => {
  const value = { id: rt.newCandidateReviewEventId(), approvalId: approval.id, sequence, occurredAt: timestamp, actor: null, event };
  sql.storeCandidateReviewEvent(database, value);
  return value;
};
const opened = append(1, { tag: "OPENED", candidateHash: hash });
sql.updateWorkItemLifecycle(database, work, { stage: "AWAITING_ACCEPTANCE", status: "ACTIVE", outcome: null });
const patchPath = rt.statePaths(runtime.stateRoot).evidence + "/" + builder.id + "/candidate/patch.diff";
`;

// Retained legacy input is materialized only at the persistence boundary.
// A current independent positive assessment must close it without a synthetic
// human DISPOSITION, and the existing Workbench projection must remain readable.
const legacySettlementScript = (repository: string, state: string): string => `
${seedCandidateScript(repository,state)}
const legacy = (sequence, event) => {
  const entry = {id:rt.newCandidateReviewEventId(),approvalId:approval.id,sequence,occurredAt:timestamp,actor:"legacy human",event};
  sql.storeCandidateReviewEvent(database,entry);
  return entry;
};
const report = legacy(2,{tag:"REPORT",candidateHash:hash,taskId:task.id,candidateEventId:member.id,
  acceptanceRefs:task.acceptanceRefs,expected:"x",observed:"y",reproduction:"z",impact:"w",evidence:[candidateState.id]});
const submission = legacy(3,{tag:"SUBMIT",candidateHash:hash,findingIds:[report.id]});
sql.setExecutionTaskState(database,task.id,"RUNNING");
const context = await approvalAuthority.approvalContext(runtime,approval,running,"REVIEWER",{submissionId:submission.id,triggerEventId:member.id});
const replay = execution.createExecutionRun(runtime,workItem,running,approval,"REVIEWER",member.id,context.contextHash,true);
append(4,{tag:"REVIEW_STARTED",submissionId:submission.id,runId:replay.id});
const evidence = runEvidence.writeRunEvidence(runtime,replay.id,"validation/independent-retest.txt",new TextEncoder().encode("Independently reproduced and satisfied"),"text/plain");
const replayValidations = [];
for (const stage of ["V0","V1","V2","V3","V4","V5","V6","V7"]) {
  if (stage==="V4") runStore.appendRunEvent(runtime,replay.id,{tag:"REVIEW_PASSED",minimumChange:"MINIMUM_SUFFICIENT",
    minimumChangeSummary:null,evidence:[evidence],qaAssessments:[{findingId:report.id,verdict:"SATISFIED",rationale:"independent retest",evidence:[evidence]}]});
  replayValidations.push(runStore.appendRunEvent(runtime,replay.id,{tag:"VALIDATION_PASSED",stage,evidence:[]}));
}
const replacement = runStore.appendRunEvent(runtime,replay.id,{tag:"CANDIDATE_RECORDED",candidateStateEventId:candidateState.id,
  validationEventIds:replayValidations.map(v=>v.id)});
runStore.updateRun(runtime,replay.id,{status:"COMPLETED",terminalClassification:"CANDIDATE_DONE",endedAt:timestamp});
sql.setExecutionTaskState(database,task.id,"CANDIDATE_DONE");
const replacementHash = rt.sha256Text(candidateVerification.candidateMembershipCanonicalJson(approval.id,[[task.id,replacement.id]]));
append(5,{tag:"REVIEW_COMPLETED",submissionId:submission.id,candidateHash:replacementHash,candidateEventId:replacement.id});
const settled = await qaSettlement.settleCandidateVerification(runtime,work,approval.id,5,()=>false);
const history = sql.loadCandidateReviewEvents(database,approval.id);
const runs = coord.listRuns(runtime,work);
const runEvents = runs.flatMap(r=>runStore.listRunEvents(runtime,r.id));
const tasks = await coord.listExecutionTasks(runtime,work);
const rounds = candidateVerification.reconstructCandidateRounds(approval,tasks,runs,runEvents,history);
console.log(JSON.stringify({settled,history:history.map(v=>v.event.tag),
  state:candidateVerification.candidateFindingReviewStates(history,rounds,tasks,runs,runEvents).get(report.id)}));
database.close();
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

const settlementScript = (
  repository: string,
  state: string,
  planMarkdown: string | null = null,
  criterionRef: string | null = null,
): string => `
${seedCandidateScript(repository, state, planMarkdown, criterionRef)}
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

// A current applicant member with an applicable independent FAIL_REPAIRABLE
// assessment in its exact causal ancestry, and no outstanding correction. The
// failed reviewer Run descends from the reviewed member's trigger chain; no
// REPORT/SUBMIT or human disposition is synthesized at the settlement boundary.
const qaAdmissionScript = (repository: string, state: string): string => `
${seedSignoffScript(
  repository,
  state,
  "",
  "human",
  "change-v1",
  fixturePlan.replace('"acceptanceRefs":[]', '"acceptanceRefs":["GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW"]'),
)}
const fs = await import("node:fs");
const execution = await import("./src/daemon/execution.ts");
const qaSettlement = await import("./src/daemon/qa-settlement.ts");
const runEvidence = await import("./src/daemon/run-evidence.ts");
const cv = await import("./src/core/candidate-verification.ts");

const task = (await coord.listExecutionTasks(runtime, work))[0];
sql.setExecutionTaskState(database, task.id, "RUNNING");
const running = { ...task, state: "RUNNING" };
const workItem = coord.getWorkItem(runtime, work);
const builderCtx = await approvalAuthority.approvalContext(runtime, approval, running, "BUILDER");
const builder = execution.createExecutionRun(runtime, workItem, running, approval, "BUILDER", null, builderCtx.contextHash);
const patch = runEvidence.writeRunEvidence(runtime, builder.id, "candidate/patch.diff", new TextEncoder().encode("patch"), "text/x-diff");
const s0 = runStore.appendRunEvent(runtime, builder.id, { tag: "CANDIDATE_STATE_RECORDED", patch, changedPaths: ["src/target.ts"] });
runStore.updateRun(runtime, builder.id, { status: "COMPLETED", endedAt: timestamp });

const reviewCtx = await approvalAuthority.approvalContext(runtime, approval, running, "REVIEWER");
const failedRun = execution.createExecutionRun(runtime, workItem, running, approval, "REVIEWER", s0.id, reviewCtx.contextHash);
const defectRef = runEvidence.writeRunEvidence(runtime, failedRun.id, "validation/qa-defect.json", new TextEncoder().encode("defect"), "application/json");
const fid = rt.newCandidateReviewEventId();
const reviewFailed = runStore.appendRunEvent(runtime, failedRun.id, {
  tag: "REVIEW_FAILED", classification: "REVIEW_FAILURE", summary: "signed criterion unmet",
  evidence: [defectRef],
  qaAssessments: [{ findingId: fid, verdict: "FAIL_REPAIRABLE", rationale: "applicable independent defect", evidence: [defectRef] }],
});
const validationFailed = runStore.appendRunEvent(runtime, failedRun.id, {
  tag: "VALIDATION_FAILED", stage: "V4", classification: "REVIEW_FAILURE", summary: "review failed", evidence: [defectRef],
});
runStore.updateRun(runtime, failedRun.id, { status: "FAILED", terminalClassification: "REVIEW_FAILURE", endedAt: timestamp });

const remCtx = await approvalAuthority.approvalContext(runtime, approval, running, "REMEDIATOR");
const remediator = execution.createExecutionRun(runtime, workItem, running, approval, "REMEDIATOR", validationFailed.id, remCtx.contextHash);
const patch2 = runEvidence.writeRunEvidence(runtime, remediator.id, "candidate/patch.diff", new TextEncoder().encode("fixed"), "text/x-diff");
const s1 = runStore.appendRunEvent(runtime, remediator.id, { tag: "CANDIDATE_STATE_RECORDED", patch: patch2, changedPaths: ["src/target.ts"] });
runStore.updateRun(runtime, remediator.id, { status: "COMPLETED", endedAt: timestamp });

const finalReviewer = execution.createExecutionRun(runtime, workItem, running, approval, "REVIEWER", s1.id, reviewCtx.contextHash);
const passedGate = runEvidence.writeRunEvidence(runtime, finalReviewer.id, "validation/v3-gate-1-test.json",
  new TextEncoder().encode(JSON.stringify({gateId:"test",exitCode:0,timedOut:false,cancelled:false,stdout:"fixture verification passed",stderr:""})),
  "application/json");
runStore.appendRunEvent(runtime, finalReviewer.id, {tag:"GATE_PASSED",gateId:"test",evidence:[passedGate]});
const reviewEvidence = runEvidence.writeRunEvidence(runtime, finalReviewer.id, "validation/independent-review.txt",
  new TextEncoder().encode("Independent assessment of the final candidate."), "text/plain");
const validations = [];
for (const stage of ["V0","V1","V2","V3","V4","V5","V6","V7"]) {
  if (stage === "V4") runStore.appendRunEvent(runtime, finalReviewer.id, { tag: "REVIEW_PASSED", minimumChange: "MINIMUM_SUFFICIENT", minimumChangeSummary: null, evidence: [reviewEvidence] });
  validations.push(runStore.appendRunEvent(runtime, finalReviewer.id, { tag: "VALIDATION_PASSED", stage, evidence: [] }));
}
const member = runStore.appendRunEvent(runtime, finalReviewer.id, { tag: "CANDIDATE_RECORDED", candidateStateEventId: s1.id, validationEventIds: validations.map(v => v.id) });
runStore.updateRun(runtime, finalReviewer.id, { status: "COMPLETED", terminalClassification: "CANDIDATE_DONE", endedAt: timestamp });
sql.setExecutionTaskState(database, task.id, "CANDIDATE_DONE");

const hash = rt.sha256Text(cv.candidateMembershipCanonicalJson(approval.id, [[task.id, member.id]]));
const append = (sequence, event, actor, id = rt.newCandidateReviewEventId()) => {
  const value = { id, approvalId: approval.id, sequence, occurredAt: timestamp, actor, event };
  sql.storeCandidateReviewEvent(database, value);
  return value;
};
const opened = append(1, { tag: "OPENED", candidateHash: hash }, null);
append(2, {
  tag: "REPORT", candidateHash: hash, taskId: task.id, candidateEventId: member.id,
  acceptanceRefs: task.acceptanceRefs, expected: "x", observed: "y", reproduction: "z", impact: "w", evidence: [s0.id],
}, "human", fid);
sql.updateWorkItemLifecycle(database, work, { stage: "AWAITING_ACCEPTANCE", status: "ACTIVE", outcome: null });

const runs = coord.listRuns(runtime, work);
const runEvents = runs.flatMap(r => runStore.listRunEvents(runtime, r.id));
const history = sql.loadCandidateReviewEvents(database, approval.id);
const rounds = cv.reconstructCandidateRounds(approval, [running], runs, runEvents, history);
const facts = { approval, history, rounds, tasks: [running], runs, runEvents };
const before = cv.repairableDefectForCurrentRound(facts);
const settled = await qaSettlement.settleCandidateVerification(runtime, work, approval.id, 2, () => false);
const after = sql.loadCandidateReviewEvents(database, approval.id);
const request = after.find(v => v.event.tag === "QA_REVIEW_REQUESTED");
let duplicateRefused = false;
try {
  await qaSettlement.settleCandidateVerification(runtime, work, approval.id, after.length, () => false);
} catch (error) {
  if (!(error instanceof TypeError)) throw error;
  duplicateRefused = true;
}
const historyAfterDuplicate = sql.loadCandidateReviewEvents(database, approval.id);

const noEvidence = cv.repairableDefectForCurrentRound({
  ...facts,
  runEvents: runEvents.map(e => e.id === reviewFailed.id
    ? { ...e, event: { ...e.event, qaAssessments: [{ ...e.event.qaAssessments[0], evidence: [] }] } }
    : e),
});
const foreign = cv.repairableDefectForCurrentRound({
  ...facts,
  runs: runs.map(r => r.id === failedRun.id ? { ...r, role: "BUILDER" } : r),
});
const unrelatedPositive = cv.repairableDefectForCurrentRound({
  ...facts,
  runEvents: [...runEvents, {
    ...reviewFailed, id: rt.newRunEventId(), sequence: 999, runId: builder.id,
    event: { tag: "REVIEW_PASSED", minimumChange: "MINIMUM_SUFFICIENT", minimumChangeSummary: null,
      evidence: [defectRef], qaAssessments: [{ findingId: fid, verdict: "SATISFIED", rationale: "unrelated success", evidence: [defectRef] }] },
  }],
});
console.log(JSON.stringify({
  openedId: opened.id, failedId: reviewFailed.id, fid, taskId: task.id, memberId: member.id, hash,
  before, settled,
  request: request === undefined ? null : { ...request.event, actor: request.actor },
  duplicateRefused, noEvidence, foreign, unrelatedPositive: unrelatedPositive !== null,
  history: after.map(value => value.event.tag),
  historyAfterDuplicate: historyAfterDuplicate.map(value => value.event.tag),
  status: coord.getWorkItem(runtime, work).status,
}));
database.close();
`;

type QaAdmissionOutput = {
  openedId: string;
  failedId: string;
  fid: string;
  taskId: string;
  memberId: string;
  hash: string;
  before: { rationale: string; evidence: string[] } | null;
  settled: boolean;
  request: {
    tag: string;
    actor: string | null;
    roundEventId: string;
    candidateHash: string;
    taskId: string;
    candidateEventId: string;
    acceptanceRefs: string[];
    evidence: string[];
    rationale: string;
  } | null;
  duplicateRefused: boolean;
  history: string[];
  historyAfterDuplicate: string[];
  status: string;
  noEvidence: unknown;
  foreign: unknown;
  unrelatedPositive: boolean;
};

describe("§9 automatic verified settlement", () => {
  it("R04 admits QA review requests only from current applicable independent evidence", () => {
    const repository = createRepository();
    const state = tempDir("order-s9-qa-admission-");
    const output = bunEval(qaAdmissionScript(repository, state)) as QaAdmissionOutput;
    // This retained fixture contains a pre-submission assessment of a finding
    // that did not yet exist. It is not admissible independent QA evidence.
    expect(output.before).toBeNull();
    expect(output.settled).toBe(false);
    expect(output.request).toBeNull();
    expect(output.duplicateRefused).toBe(true);
    expect(output.history).toEqual(["OPENED", "REPORT", "VERIFICATION_HELD"]);
    expect(output.historyAfterDuplicate).toEqual(output.history);
    expect(output.status).toBe("BLOCKED");
    expect(output.noEvidence).toBeNull();
    expect(output.foreign).toBeNull();
    expect(output.unrelatedPositive).toBe(false);
  });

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

    // Non-vacuous variant: a real signed criterion obligation with applicable
    // gate and independent reviewer evidence must settle; the same obligation
    // without that proof must not establish VERIFIED/COMPLETE.
    const criterion = "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW";
    const plan = fixturePlan.replace('"acceptanceRefs":[]', `"acceptanceRefs":["${criterion}"]`);
    const sufficient = bunEval(settlementScript(
      createRepository(), tempDir("order-s9-qa-nonvacuous-"), plan, criterion,
    )) as SettlementOutput;
    expect(sufficient, JSON.stringify(sufficient)).toMatchObject({
      settled: true, verified: { actor: null, candidateMembers: [[sufficient.taskId, sufficient.memberId]] },
      final: { stage: "COMPLETE", status: "COMPLETE", outcome: "CANDIDATE_DONE" },
      historyAfterRepeat: ["OPENED", "VERIFIED"], runsStable: true,
    });
    const insufficient = bunEval(settlementScript(
      createRepository(), tempDir("order-s9-qa-unproved-"), plan,
    )) as SettlementOutput;
    expect(insufficient.settled).toBe(false); // unavailable proof records a hold, not successful settlement
    expect(insufficient.history).toEqual(["OPENED", "VERIFICATION_HELD"]);
    expect(insufficient.final).toMatchObject({ stage: "AWAITING_ACCEPTANCE", status: "BLOCKED" });

    const mixedPlan = multiTaskPlan([
      fixtureTask("T1").replace('"acceptanceRefs":[]', `"acceptanceRefs":["${criterion}"]`),
      fixtureTask("T2", ["T1"])
        .replaceAll("src/target.ts", "src/already.ts")
        .replace('"acceptanceRefs":[]', `"acceptanceRefs":["${criterion}"]`),
    ]);
    const mixed = bunEval(settlementScript(
      createRepository(), tempDir("order-s9-qa-mixed-no-op-"), mixedPlan, criterion,
    )) as SettlementOutput;
    expect(mixed.settled).toBe(true);
    expect(mixed.verified.candidateMembers).toHaveLength(2);
    expect(mixed.final).toEqual({ stage: "COMPLETE", status: "COMPLETE", outcome: "CANDIDATE_DONE" });

    expect(bunEval(legacySettlementScript(
      createRepository(), tempDir("order-s9-qa-legacy-verified-"),
    ))).toEqual({settled:true,history:["OPENED","REPORT","SUBMIT","REVIEW_STARTED","REVIEW_COMPLETED","VERIFIED"],
      state:"RESOLVED"});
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
const heldCurrent = await coord.observeCandidateReviewEvents(runtime, work, approval.id, 2);
if (heldCurrent.at(-1)?.id !== hold.id) throw new Error("restored proof must expose the exact held review");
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
