// Standalone §9 QA settlement proof at the real coordinator/authority/SQLite
// owners. The signed candidate originates in sign-off; no human QA command is
// issued. Narrow cases only: automatic settlement, genuine hold/Resume, and
// duplicate/restart convergence.
import { describe, expect, it } from "vitest";

import {
  bunEval,
  fixturePlan,
  fixtureTask,
  ensureFixtureDist,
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

// Current QA initiation is derived from an exact retained signed finding.
// A report is not an independent verdict: replay must prove its disposition.
const qaAdmissionScript = (repository: string, state: string, eligible: boolean): string => `
${seedCandidateScript(
  repository,
  state,
  fixturePlan.replace('"acceptanceRefs":[]', '"acceptanceRefs":["GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW"]'),
  "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW",
)}
const report = {id:rt.newCandidateReviewEventId(),approvalId:approval.id,sequence:2,occurredAt:timestamp,actor:"legacy human",
  event:{tag:"REPORT",candidateHash:hash,taskId:task.id,candidateEventId:member.id,
    acceptanceRefs:${eligible} ? task.acceptanceRefs : [],expected:"x",observed:"y",reproduction:"z",impact:"w",evidence:[member.id]}};
sql.storeCandidateReviewEvent(database,report);
const settled = await qaSettlement.settleCandidateVerification(runtime,work,approval.id,2,()=>false);
const history = sql.loadCandidateReviewEvents(database,approval.id);
const request = history.find(value=>value.event.tag==="QA_REVIEW_REQUESTED");
let duplicate = false;
try { duplicate = await qaSettlement.settleCandidateVerification(runtime,work,approval.id,history.length,()=>false); }
catch (error) { if (!(error instanceof TypeError)) throw error; }
console.log(JSON.stringify({settled,duplicate,reportId:report.id,memberId:member.id,taskId:task.id,hash,
  request:request?.event??null,actor:request?.actor??null,history:history.map(value=>value.event.tag),
  afterDuplicate:sql.loadCandidateReviewEvents(database,approval.id).map(value=>value.event.tag),
  status:coord.getWorkItem(runtime,work).status}));
database.close();
`;

describe("§9 automatic verified settlement", () => {
  it("R04 admits QA review requests only from exact retained signed obligations", () => {
    const admitted = bunEval(qaAdmissionScript(createRepository(), tempDir("order-s9-qa-admission-"), true)) as {
      settled: boolean; duplicate: boolean; reportId: string; memberId: string; taskId: string; hash: string;
      request: unknown; actor: unknown; history: string[]; afterDuplicate: string[]; status: string;
    };
    expect(admitted).toMatchObject({
      settled: true, duplicate: false, actor: null, status: "ACTIVE",
      request: {tag:"QA_REVIEW_REQUESTED",findingIds:[admitted.reportId],candidateEventId:admitted.memberId,
        taskId:admitted.taskId,candidateHash:admitted.hash,evidence:[admitted.memberId],
        acceptanceRefs:["GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW"]},
      history:["OPENED","REPORT","QA_REVIEW_REQUESTED"],
      afterDuplicate:["OPENED","REPORT","QA_REVIEW_REQUESTED"],
    });
    expect(bunEval(qaAdmissionScript(createRepository(), tempDir("order-s9-qa-ineligible-"), false))).toMatchObject({
      settled:false,duplicate:false,request:null,status:"BLOCKED",
      history:["OPENED","REPORT","VERIFICATION_HELD"],afterDuplicate:["OPENED","REPORT","VERIFICATION_HELD"],
    });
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
  wrongResumeBranches: number[];
  wrongResumeUnchanged: boolean;
  genericTransitionRefused: boolean;
  raceRefused: boolean;
  raceMaxUnchanged: boolean;
  raceHoldUnchanged: boolean;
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
const server = await import("./src/daemon/server.ts");
const runtimeOwner = await import("./src/daemon/runtime.ts");
const lifecycle = await import("./src/core/lifecycle.ts");
const snapshot = () => JSON.stringify({
  item: coord.getWorkItem(runtime, work), history: sql.loadCandidateReviewEvents(database, approval.id),
  tasks: sql.loadTaskStatesForApproval(database, approval.id), runs: coord.listRuns(runtime, work),
  events: coord.listRuns(runtime, work).flatMap(run => runStore.listRunEvents(runtime, run.id)),
  source: fs.readFileSync(repositoryRoot + "/" + heldItem.sourcePath, "utf8"),
});
const beforeWrongResume = snapshot();
let genericTransitionRefused = false;
try { lifecycle.transitionWorkItem(heldItem, {tag:"RESUME_CURRENT_OWNER"}); }
catch { genericTransitionRefused = true; }
const probe = Bun.serve({hostname:"127.0.0.1",port:0,fetch:()=>new Response("probe")});
const port = probe.port; await probe.stop(true);
const token = "a".repeat(64);
const http = server.startDaemonServer(runtimeOwner.createCoordinatorRuntimeOwner(runtime),token,server.resolveDaemonBind("127.0.0.1:"+port));
let wrongResumeBranches;
try {
  const minted = await fetch(http.bind.origin+"/api/auth/connect-token",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:"{}"});
  const {token:connect} = await minted.json();
  const connected = await fetch(http.bind.origin+"/connect?token="+connect,{redirect:"manual"});
  const cookie = connected.headers.get("set-cookie").split(";")[0];
  const resumeHttp = body => fetch(http.bind.origin+"/api/work-items/"+work+"/resume",{method:"POST",headers:{cookie,origin:http.bind.origin,"content-type":"application/json"},body:JSON.stringify(body)});
  wrongResumeBranches = [(await resumeHttp({})).status, (await resumeHttp({executionTaskId:task.id,expectedApprovalId:approval.id,expectedRunId:reviewer.id})).status];
} finally { await http.stop(); }
const wrongResumeUnchanged = snapshot() === beforeWrongResume;
const beforeRace = JSON.stringify(sql.loadCandidateReviewEvents(database, approval.id));
const racing = stale(command);
runStore.appendRunEvent(runtime, builder.id, {tag:"OBSERVATION_RECORDED",title:"Concurrent retained evidence",detail:"Changed lower sequence during proof",evidence:[]});
const raceRefused = await racing;
const raceMaxUnchanged = coord.listRuns(runtime, work).flatMap(run => runStore.listRunEvents(runtime, run.id)).reduce((max,event)=>Math.max(max,event.sequence),0) === expectedRunEventSequence;
const raceHoldUnchanged = JSON.stringify(sql.loadCandidateReviewEvents(database,approval.id)) === beforeRace && coord.getWorkItem(runtime,work).status === "BLOCKED";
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
  staleResume, wrongResumeBranches, wrongResumeUnchanged, genericTransitionRefused, raceRefused, raceMaxUnchanged, raceHoldUnchanged,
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
    ensureFixtureDist();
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
    expect(output.wrongResumeBranches).toEqual([409, 409]);
    expect(output.wrongResumeUnchanged).toBe(true);
    expect(output.genericTransitionRefused).toBe(true);
    expect(output.raceRefused).toBe(true);
    expect(output.raceMaxUnchanged).toBe(true);
    expect(output.raceHoldUnchanged).toBe(true);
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
