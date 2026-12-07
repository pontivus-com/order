import { describe, expect, it } from "vitest";

import {
  bunEval,
  createRepository,
  seedSignoffScript,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";

registerDaemonCleanup();

describe("native QA assessment evidence", () => {
  it("validates nested review evidence before persistence and authorizes its exact persisted Run read", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-qa-evidence-");
    const output = bunEval(`
      ${seedSignoffScript(repository,state)}
      const execution = await import("./src/daemon/execution.ts");
      const task = (await coord.listExecutionTasks(runtime,work))[0];
      const running = {...task,state:"RUNNING"};
      sql.setExecutionTaskState(database,task.id,"RUNNING");
      const context = await authority.approvalContext(runtime,approval,running,"BUILDER");
      const run = execution.createExecutionRun(runtime,coord.getWorkItem(runtime,work),running,approval,"BUILDER",null,context.contextHash);
      const findingId = "review_00000000-0000-4000-8000-000000000001";
      const bytes = new TextEncoder().encode("independent evidence");
      const evidence = runStore.writeRunEvidence(runtime,run.id,"qa/assessment.txt",bytes,"text/plain");
      const review = {tag:"REVIEW_PASSED",minimumChange:"MINIMUM_SUFFICIENT",minimumChangeSummary:null,evidence:[],
        qaAssessments:[{findingId,verdict:"SATISFIED",rationale:"verified",evidence:[evidence]}]};
      const rejected = (fn) => { try { fn(); return false; } catch { return true; } };
      const bad = {...review,qaAssessments:[{...review.qaAssessments[0],evidence:[{...evidence,sha256:"sha256:"+"0".repeat(64)}]}]};
      const missing = {...review,qaAssessments:[{...review.qaAssessments[0],evidence:[{...evidence,relativePath:"qa/missing.txt"}]}]};
      const before = runStore.listRunEvents(runtime,run.id).length;
      const first = {tag:"OBSERVATION_RECORDED",title:"before invalid reference",detail:"must not be persisted",evidence:[]};
      const badRejected = rejected(()=>runStore.persistProviderEvents(runtime,run,[first,bad]));
      const missingRejected = rejected(()=>runStore.persistProviderEvents(runtime,run,[first,missing]));
      const unchanged = runStore.listRunEvents(runtime,run.id).length===before;
      runStore.persistProviderEvents(runtime,run,[review]);
      const read = new TextDecoder().decode(runStore.readReferencedEvidence(runtime,run.id,"qa/assessment.txt"));
      const stored=runStore.listRunEvents(runtime,run.id).find(event=>event.event.tag==="REVIEW_PASSED");
      const rendered=runStore.renderRequiredEventEvidence(runtime,[stored,stored]);
      const binary=runStore.writeRunEvidence(runtime,run.id,"qa/binary.bin",new Uint8Array([255]),"application/octet-stream");
      const malformed=runStore.writeRunEvidence(runtime,run.id,"qa/malformed.txt",new Uint8Array([255]),"text/plain");
      const unsupportedRejected=rejected(()=>runStore.readRequiredTextEvidence(runtime,run.id,binary));
      const malformedRejected=rejected(()=>runStore.readRequiredTextEvidence(runtime,run.id,malformed));
      const nestedRendered=rendered.includes(stored.id)&&rendered.includes(evidence.sha256)&&rendered.split("independent evidence").length===2;
      const fs=await import("node:fs");
      const evidencePath=rt.statePaths(runtime.stateRoot).evidence+"/"+run.id+"/qa/assessment.txt";
      const errorDetail=fn=>{try{fn();return "";}catch(error){return error.message;}};
      fs.writeFileSync(evidencePath,"corrupted");
      const hashFailure=errorDetail(()=>runStore.readEvidenceRef(runtime,run.id,evidence));
      fs.unlinkSync(evidencePath);
      const missingFailure=errorDetail(()=>runStore.readEvidenceRef(runtime,run.id,evidence));
      console.log(JSON.stringify({badRejected,missingRejected,unchanged,read,refs:(await import("./src/core/contracts.ts")).evidenceRefsInPayload(review),evidence,unsupportedRejected,malformedRejected,nestedRendered,hashFailure,missingFailure}));
      database.close();
    `) as {badRejected:boolean;missingRejected:boolean;unchanged:boolean;read:string;refs:unknown[];evidence:unknown;hashFailure:string;missingFailure:string};
    expect(output).toMatchObject({badRejected:true,missingRejected:true,unchanged:true,read:"independent evidence",unsupportedRejected:true,malformedRejected:true,nestedRendered:true});
    expect(output.refs).toEqual([output.evidence]);
    expect(output.hashFailure).toContain("hash does not match");
    expect(output.hashFailure).toContain("qa/assessment.txt");
    expect(output.missingFailure).toContain("referenced evidence does not exist");
    expect(output.missingFailure).toContain("qa/assessment.txt");
  });
});

// Seed a verified signed candidate for exact command/admission boundary cases.
const seedCandidateReviewScript = (repository: string, state: string): string => `
      ${seedSignoffScript(repository,state)}
      const execution = await import("./src/daemon/execution.ts");
      const core = await import("./src/core/lifecycle.ts");
      const task = (await coord.listExecutionTasks(runtime,work))[0];
      sql.setExecutionTaskState(database,task.id,"RUNNING");
      const running = {...task,state:"RUNNING"};
      const workItem = coord.getWorkItem(runtime,work);
      const ordinary = await authority.approvalContext(runtime,approval,running,"BUILDER");
      const builder = execution.createExecutionRun(runtime,workItem,running,approval,"BUILDER",null,ordinary.contextHash);
      const patch = runStore.writeRunEvidence(runtime,builder.id,"candidate/patch.diff",new TextEncoder().encode("patch"),"text/x-diff");
      const candidateState = runStore.appendRunEvent(runtime,builder.id,{tag:"CANDIDATE_STATE_RECORDED",patch,changedPaths:["src/target.ts"]});
      runStore.updateRun(runtime,builder.id,{status:"COMPLETED",endedAt:timestamp});
      const ordinaryReview = await authority.approvalContext(runtime,approval,running,"REVIEWER");
      const reviewer = execution.createExecutionRun(runtime,workItem,running,approval,"REVIEWER",candidateState.id,ordinaryReview.contextHash);
      const validations = [];
      for (const stage of ["V0","V1","V2","V3","V4","V5","V6","V7"]) {
        if(stage==="V4") runStore.appendRunEvent(runtime,reviewer.id,{tag:"REVIEW_PASSED",minimumChange:"MINIMUM_SUFFICIENT",minimumChangeSummary:null,evidence:[]});
        validations.push(runStore.appendRunEvent(runtime,reviewer.id,{tag:"VALIDATION_PASSED",stage,evidence:[]}));
      }
      const member = runStore.appendRunEvent(runtime,reviewer.id,{tag:"CANDIDATE_RECORDED",candidateStateEventId:candidateState.id,validationEventIds:validations.map(value=>value.id)});
      runStore.updateRun(runtime,reviewer.id,{status:"COMPLETED",terminalClassification:"CANDIDATE_DONE",endedAt:timestamp});
      sql.setExecutionTaskState(database,task.id,"CANDIDATE_DONE");
      const hash=rt.sha256Text(core.candidateMembershipCanonicalJson(approval.id,[[task.id,member.id]]));
      const append=(sequence,actor,event)=>{const value={id:rt.newCandidateReviewEventId(),approvalId:approval.id,sequence,occurredAt:timestamp,actor,event};sql.storeCandidateReviewEvent(database,value);return value;};
      const opened=append(1,null,{tag:"OPENED",candidateHash:hash});
      sql.updateWorkItemLifecycle(database,work,{stage:"AWAITING_ACCEPTANCE",status:"ACTIVE",outcome:null});
`;

const seedCandidateReviewRetestScript = (repository: string, state: string): string => `
      ${seedCandidateReviewScript(repository,state)}
      const reportEvidence=runStore.writeRunEvidence(runtime,reviewer.id,"qa/report.txt",new TextEncoder().encode("exact report evidence"),"text/plain");
      const reportEvidenceEvent=runStore.appendRunEvent(runtime,reviewer.id,{tag:"PROVIDER_DIAGNOSTICS_RECORDED",evidence:[reportEvidence]});
      const report=await coord.recordCandidateReviewDecision(runtime,work,approval.id,hash,1,"human",{tag:"REPORT",candidateHash:hash,taskId:task.id,candidateEventId:member.id,acceptanceRefs:[],expected:"expected",observed:"observed",reproduction:"steps",impact:"impact",evidence:[reportEvidenceEvent.id]});
      const submit=await coord.recordCandidateReviewDecision(runtime,work,approval.id,hash,2,"human",{tag:"SUBMIT",candidateHash:hash,findingIds:[report.id]});
      const admission=await execution.startEligibleTask(runtime);
      if(admission===null) throw new Error("queued QA admission was not created");
      const qaRun=admission.run;
      const qaReviewEvidence=runStore.writeRunEvidence(runtime,qaRun.id,"qa/review.txt",new TextEncoder().encode("independent QA evidence"),"text/plain");
      runStore.appendRunEvent(runtime,qaRun.id,{tag:"REVIEW_PASSED",minimumChange:"MINIMUM_SUFFICIENT",minimumChangeSummary:null,evidence:[],qaAssessments:[{findingId:report.id,verdict:"SATISFIED",rationale:"verified",evidence:[qaReviewEvidence]}]});
      const qaValidations=[];
      for(const stage of ["V0","V1","V2","V3","V4","V5","V6","V7"]) qaValidations.push(runStore.appendRunEvent(runtime,qaRun.id,{tag:"VALIDATION_PASSED",stage,evidence:[]}));
      const qaMember=runStore.appendRunEvent(runtime,qaRun.id,{tag:"CANDIDATE_RECORDED",candidateStateEventId:candidateState.id,validationEventIds:qaValidations.map(value=>value.id)});
      runStore.updateRun(runtime,qaRun.id,{status:"COMPLETED",terminalClassification:"CANDIDATE_DONE",endedAt:timestamp});
      sql.setExecutionTaskState(database,task.id,"CANDIDATE_DONE");
      const replacementHash=rt.sha256Text(core.candidateMembershipCanonicalJson(approval.id,[[task.id,qaMember.id]]));
      const completed=append(5,null,{tag:"REVIEW_COMPLETED",submissionId:submit.id,candidateHash:replacementHash,candidateEventId:qaMember.id});
      sql.updateWorkItemLifecycle(database,work,{stage:"AWAITING_ACCEPTANCE",status:"ACTIVE",outcome:null});
`;

describe("native QA immutable execution context", () => {
  it("U2-P07-REPORT-EVIDENCE", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-qa-report-evidence-");
    const output = bunEval(`
      ${seedCandidateReviewScript(repository,state)}
      const valid=runStore.writeRunEvidence(runtime,reviewer.id,"qa/valid.txt",new TextEncoder().encode("exact selected text"),"text/plain");
      const binary=runStore.writeRunEvidence(runtime,reviewer.id,"qa/binary.bin",new Uint8Array([255]),"application/octet-stream");
      const malformed=runStore.writeRunEvidence(runtime,reviewer.id,"qa/malformed.txt",new Uint8Array([255]),"text/plain");
      const addEvidence=ref=>runStore.appendRunEvent(runtime,reviewer.id,{tag:"PROVIDER_DIAGNOSTICS_RECORDED",evidence:[ref]});
      const validEvent=addEvidence(valid);
      const binaryEvent=addEvidence(binary);
      const malformedEvent=addEvidence(malformed);
      const changes=()=>database.query("SELECT total_changes() AS n").get().n;
      const report=evidence=>({tag:"REPORT",candidateHash:hash,taskId:task.id,candidateEventId:member.id,acceptanceRefs:[],expected:"expected",observed:"observed",reproduction:"steps",impact:"impact",evidence});
      const classify=(await import("./src/daemon/server.ts")).classifyHttpFailure;
      const reject=async evidence=>{
        const before=changes();
        try { await coord.recordCandidateReviewDecision(runtime,work,approval.id,hash,1,"human",report(evidence)); return null; }
        catch(error) { return {code:classify(error).code,message:error.message,unchanged:changes()===before&&sql.loadCandidateReviewEvents(database,approval.id).length===1}; }
      };
      const unsupported=await reject([binaryEvent.id]);
      const invalidUtf8=await reject([malformedEvent.id]);
      const missing=await reject([rt.newRunEventId()]);
      const accepted=await coord.recordCandidateReviewDecision(runtime,work,approval.id,hash,1,"human",report([validEvent.id]));
      const text=runStore.renderRequiredQaEvidence(runtime,[accepted]);
      console.log(JSON.stringify({unsupported,invalidUtf8,missing,accepted:accepted.sequence===2&&accepted.event.evidence[0]===validEvent.id,
        selectedText:text.includes("exact selected text")&&!text.includes(binaryEvent.id)&&!text.includes(malformedEvent.id)}));
      database.close();
    `);
    expect(output).toMatchObject({
      unsupported:{code:"CURRENT_STATE_CONFLICT",message:expect.stringContaining("unsupported media type"),unchanged:true},
      invalidUtf8:{code:"CURRENT_STATE_CONFLICT",message:expect.stringContaining("not valid UTF-8"),unchanged:true},
      missing:{code:"CURRENT_STATE_CONFLICT",unchanged:true},
      accepted:true,selectedText:true,
    });
  });

  it("U2-P07-RETEST-EVIDENCE", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-qa-retest-evidence-");
    const output = bunEval(`
      ${seedCandidateReviewRetestScript(repository,state)}
      const classify=(await import("./src/daemon/server.ts")).classifyHttpFailure;
      const changes=()=>database.query("SELECT total_changes() AS n").get().n;
      const qaValid=runStore.writeRunEvidence(runtime,qaRun.id,"qa/retest.txt",new TextEncoder().encode("exact retest evidence"),"text/plain");
      const qaBinary=runStore.writeRunEvidence(runtime,qaRun.id,"qa/retest.bin",new Uint8Array([255]),"application/octet-stream");
      const qaMalformed=runStore.writeRunEvidence(runtime,qaRun.id,"qa/retest-malformed.txt",new Uint8Array([255]),"text/plain");
      const addEvidence=ref=>runStore.appendRunEvent(runtime,qaRun.id,{tag:"PROVIDER_DIAGNOSTICS_RECORDED",evidence:[ref]});
      const validEvent=addEvidence(qaValid);
      const binaryEvent=addEvidence(qaBinary);
      const malformedEvent=addEvidence(qaMalformed);
      const foreignBuilder=execution.createExecutionRun(runtime,workItem,{...task,state:"RUNNING"},approval,"BUILDER",null,ordinary.contextHash);
      const foreignEvidence=runStore.writeRunEvidence(runtime,foreignBuilder.id,"qa/foreign.txt",new TextEncoder().encode("foreign retest evidence"),"text/plain");
      const foreignEvent=runStore.appendRunEvent(runtime,foreignBuilder.id,{tag:"PROVIDER_DIAGNOSTICS_RECORDED",evidence:[foreignEvidence]});
      runStore.updateRun(runtime,foreignBuilder.id,{status:"COMPLETED",terminalClassification:"CANDIDATE_DONE",endedAt:timestamp});
      const retest=(findingId,evidence)=>({tag:"RETEST_FAILED",candidateHash:replacementHash,findingId,observed:"still failing",rationale:"reproduced",evidence});
      const reject=async (candidateHash,sequence,findingId,evidence)=>{
        const before=changes();
        try { await coord.recordCandidateReviewDecision(runtime,work,approval.id,candidateHash,sequence,"human",retest(findingId,evidence)); return null; }
        catch(error) { return {code:classify(error).code,unchanged:changes()===before&&sql.loadCandidateReviewEvents(database,approval.id).length===5}; }
      };
      const wrongFinding=await reject(replacementHash,5,rt.newCandidateReviewEventId(),[validEvent.id]);
      const wrongHash=await reject(hash,5,report.id,[validEvent.id]);
      const wrongSequence=await reject(replacementHash,4,report.id,[validEvent.id]);
      const unsupported=await reject(replacementHash,5,report.id,[binaryEvent.id]);
      const invalidUtf8=await reject(replacementHash,5,report.id,[malformedEvent.id]);
      const foreign=await reject(replacementHash,5,report.id,[foreignEvent.id]);
      const accepted=await coord.recordCandidateReviewDecision(runtime,work,approval.id,replacementHash,5,"human",retest(report.id,[validEvent.id]));
      const rendered=runStore.renderRequiredQaEvidence(runtime,[accepted]);
      console.log(JSON.stringify({wrongFinding,wrongHash,wrongSequence,unsupported,invalidUtf8,foreign,
        accepted:accepted.sequence===6&&accepted.event.tag==="RETEST_FAILED"&&accepted.event.evidence[0]===validEvent.id,
        renderedExact:rendered.includes("exact retest evidence")&&!rendered.includes("foreign retest evidence"),
        history:sql.loadCandidateReviewEvents(database,approval.id).map(value=>value.event.tag)}));
      database.close();
    `) as {
      wrongFinding:{code:string;unchanged:boolean}; wrongHash:{code:string;unchanged:boolean};
      wrongSequence:{code:string;unchanged:boolean}; unsupported:{code:string;unchanged:boolean};
      invalidUtf8:{code:string;unchanged:boolean}; foreign:{code:string;unchanged:boolean};
      accepted:boolean; renderedExact:boolean; history:string[];
    };
    expect(output).toMatchObject({
      wrongFinding:{code:"CURRENT_STATE_CONFLICT",unchanged:true},
      wrongHash:{code:"CURRENT_STATE_CONFLICT",unchanged:true},
      wrongSequence:{code:"CURRENT_STATE_CONFLICT",unchanged:true},
      unsupported:{code:"CURRENT_STATE_CONFLICT",unchanged:true},
      invalidUtf8:{code:"CURRENT_STATE_CONFLICT",unchanged:true},
      foreign:{code:"CURRENT_STATE_CONFLICT",unchanged:true},
      accepted:true,renderedExact:true,
    });
    expect(output.history).toEqual(["OPENED","REPORT","SUBMIT","REVIEW_STARTED","REVIEW_COMPLETED","RETEST_FAILED"]);
  });

  it("U2-P07-SUBMIT-EVIDENCE", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-qa-submit-evidence-");
    const output = bunEval(`
      ${seedCandidateReviewRetestScript(repository,state)}
      const retestEvidence=runStore.writeRunEvidence(runtime,qaRun.id,"qa/retest.txt",new TextEncoder().encode("exact retest evidence"),"text/plain");
      const retestEvidenceEvent=runStore.appendRunEvent(runtime,qaRun.id,{tag:"PROVIDER_DIAGNOSTICS_RECORDED",evidence:[retestEvidence]});
      const retest=await coord.recordCandidateReviewDecision(runtime,work,approval.id,replacementHash,5,"human",{tag:"RETEST_FAILED",candidateHash:replacementHash,findingId:report.id,observed:"still failing",rationale:"reproduced",evidence:[retestEvidenceEvent.id]});
      const submitted=await coord.recordCandidateReviewDecision(runtime,work,approval.id,replacementHash,6,"human",{tag:"SUBMIT",candidateHash:replacementHash,findingIds:[report.id]});
      const qa={submissionId:submitted.id,triggerEventId:qaMember.id};
      const context=await authority.approvalContext(runtime,approval,{...task,state:"CANDIDATE_DONE"},"REVIEWER",qa);
      const prompt=await execution.executionPrompt(workItem,"REVIEWER",{...task,state:"CANDIDATE_DONE"},context,undefined,undefined,runtime.stateRoot);
      const rendered=runStore.renderRequiredQaEvidence(runtime,context.qa?.events ?? []);
      console.log(JSON.stringify({
        ordered:context.qa?.events.map(value=>value.id),expected:[submitted.id,report.id,retest.id],
        selectedText:rendered.includes("exact report evidence")&&rendered.includes("exact retest evidence")&&
          !rendered.includes("foreign retest evidence")&&prompt.includes(report.id)&&prompt.includes(retest.id),
        sequence:submitted.sequence,history:sql.loadCandidateReviewEvents(database,approval.id).map(value=>value.event.tag),
      }));
      database.close();
    `) as {ordered:string[];expected:string[];selectedText:boolean;sequence:number;history:string[]};
    expect(output).toMatchObject({ordered:output.expected,selectedText:true,sequence:7,
      history:["OPENED","REPORT","SUBMIT","REVIEW_STARTED","REVIEW_COMPLETED","RETEST_FAILED","SUBMIT"]});
  });

  it("shares exact Acceptance identity admission without making source recovery depend on candidate proof", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-qa-source-return-");
    const output = bunEval(`
      ${seedSignoffScript(repository,state)}
      const task = (await coord.listExecutionTasks(runtime,work))[0];
      sql.setExecutionTaskState(database,task.id,"CANDIDATE_DONE");
      sql.updateWorkItemLifecycle(database,work,{stage:"AWAITING_ACCEPTANCE",status:"ACTIVE",outcome:null});
      const opened={id:rt.newCandidateReviewEventId(),approvalId:approval.id,sequence:1,occurredAt:timestamp,actor:null,
        event:{tag:"OPENED",candidateHash:"sha256:"+"a".repeat(64)}};
      sql.storeCandidateReviewEvent(database,opened);
      const classify=(await import("./src/daemon/server.ts")).classifyHttpFailure;
      const rejected=async fn=>{try{await fn();return null;}catch(error){return classify(error).code;}};
      const changes=()=>database.query("SELECT total_changes() AS n").get().n;
      const before=changes();
      const proofUnavailable=await rejected(()=>coord.observeCandidateReviewEvents(runtime,work,approval.id,1));
      const unchanged=await rejected(()=>coord.reconcileAcceptanceSource(runtime,work,approval.id,1));
      const fs=await import("node:fs");
      const sourceFile=repositoryRoot+"/"+coord.getWorkItem(runtime,work).sourcePath;
      fs.appendFileSync(sourceFile,"\\nChanged work request.\\n");
      const proofConflict=await rejected(()=>coord.observeCandidateReviewEvents(runtime,work,approval.id,0));
      const sourceConflict=await rejected(()=>coord.reconcileAcceptanceSource(runtime,work,approval.id,0));
      const rejectedWithoutWrites=changes()===before;
      const drift=await rejected(()=>coord.observeCandidateReviewEvents(runtime,work,approval.id,1));
      const result=await coord.reconcileAcceptanceSource(runtime,work,approval.id,1);
      const returned=coord.getWorkItem(runtime,work);
      const history=await coord.observeCandidateReviewEvents(runtime,work,approval.id);
      console.log(JSON.stringify({proofUnavailable,unchanged,proofConflict,sourceConflict,rejectedWithoutWrites,drift,
        updated:result.updated.length===1&&result.updated[0]===work,stage:returned.stage,status:returned.status,
        oldApprovalHistorical:await coord.observeCurrentApproval(runtime,work)===null,
        retained:history.length===1&&history[0].id===opened.id,
        taskState:sql.loadTaskStatesForApproval(database,approval.id)[0][1]}));
      database.close();
    `);
    expect(output).toMatchObject({proofUnavailable:"CANDIDATE_PROOF_UNAVAILABLE",unchanged:"CURRENT_STATE_CONFLICT",
      proofConflict:"CURRENT_STATE_CONFLICT",sourceConflict:"CURRENT_STATE_CONFLICT",rejectedWithoutWrites:true,
      drift:"SOURCE_AUTHORITY_STALE",updated:true,stage:"R1",status:"ACTIVE",oldApprovalHistorical:true,
      retained:true,taskState:"CANDIDATE_DONE"});
  });
  it("binds exact submitted events and trigger without mutable task state or future Run identity", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-qa-context-");
    const output = bunEval(`
      ${seedCandidateReviewScript(repository,state)}
      // Exact current proof is observational; history remains inspectable even
      // after the current source or evidence has become unavailable.
      const fs=await import("node:fs");
      const changes=()=>database.query("SELECT total_changes() AS n").get().n;
      const beforeProof=changes();
      const proof=await coord.observeCandidateReviewEvents(runtime,work,approval.id,1);
      const sourceFile=repositoryRoot+"/"+workItem.sourcePath;
      const originalSource=fs.readFileSync(sourceFile);
      const patchFile=rt.statePaths(runtime.stateRoot).evidence+"/"+builder.id+"/candidate/patch.diff";
      const originalPatch=fs.readFileSync(patchFile);
      const diagnostic=async sequence=>{try{await coord.observeCandidateReviewEvents(runtime,work,approval.id,sequence);return null;}catch(error){return (await import("./src/daemon/server.ts")).classifyHttpFailure(error).code;}};
      fs.writeFileSync(patchFile,"corrupt");
      const proofMissing=await diagnostic(1);
      fs.appendFileSync(sourceFile,"\\nChanged work request.\\n");
      const staleBeforeProof=await diagnostic(1);
      fs.writeFileSync(sourceFile,originalSource);
      fs.unlinkSync(patchFile);
      fs.rmdirSync(patchFile.slice(0,patchFile.lastIndexOf("/")));
      const missing=await diagnostic(1);
      const noEvidenceReadEffects=!fs.existsSync(patchFile.slice(0,patchFile.lastIndexOf("/")));
      const history=await coord.observeCandidateReviewEvents(runtime,work,approval.id);
      const sequenceConflict=await diagnostic(0);
      fs.mkdirSync(patchFile.slice(0,patchFile.lastIndexOf("/")));
      fs.writeFileSync(patchFile,originalPatch);
      const observational=changes()===beforeProof&&proof[0].id===opened.id&&history[0].id===opened.id;
      const report=await coord.recordCandidateReviewDecision(runtime,work,approval.id,hash,1,"human",{tag:"REPORT",candidateHash:hash,taskId:task.id,candidateEventId:member.id,acceptanceRefs:[],expected:"expected",observed:"observed",reproduction:"steps",impact:"impact",evidence:[candidateState.id]});
      const submit=await coord.recordCandidateReviewDecision(runtime,work,approval.id,hash,2,"human",{tag:"SUBMIT",candidateHash:hash,findingIds:[report.id]});
      const qa={submissionId:submit.id,triggerEventId:member.id};
      const beforeQueued=changes();
      const queued=await coord.observeCandidateReviewEvents(runtime,work,approval.id,3);
      const queuedReadOnly=changes()===beforeQueued && queued.at(-1).id===submit.id &&
        sql.loadTaskStatesForApproval(database,approval.id)[0][1]==="CANDIDATE_DONE";
      fs.unlinkSync(patchFile);
      const beforeRefusal=changes();
      const refused=await execution.startEligibleTask(runtime);
      const queuedRefusalReadOnly=refused===null&&changes()===beforeRefusal&&
        sql.loadCandidateReviewEvents(database,approval.id).at(-1).id===submit.id&&
        sql.loadTaskStatesForApproval(database,approval.id)[0][1]==="CANDIDATE_DONE"&&
        coord.getWorkItem(runtime,work).stage==="AWAITING_ACCEPTANCE";
      fs.writeFileSync(patchFile,originalPatch);
      const done=await authority.approvalContext(runtime,approval,{...task,state:"CANDIDATE_DONE"},"REVIEWER",qa);
      const active=await authority.approvalContext(runtime,approval,running,"REVIEWER",qa);
      const admission=await execution.startEligibleTask(runtime);
      if(admission===null) throw new Error("restored exact queued member was not admitted");
      const replay=admission.run;
      const started=sql.loadCandidateReviewEvents(database,approval.id).at(-1);
      const queuedAdmissionExact=admission.task.id===task.id&&replay.role==="REVIEWER"&&
        replay.triggerEventId===member.id&&started.sequence===4&&started.event.tag==="REVIEW_STARTED"&&
        started.event.submissionId===submit.id&&started.event.runId===replay.id&&
        coord.getWorkItem(runtime,work).stage==="EXECUTION"&&
        sql.loadTaskStatesForApproval(database,approval.id)[0][1]==="RUNNING";
      const duplicate=await execution.startEligibleTask(runtime);
      const queuedSingleAdmission=duplicate===null&&sql.loadCandidateReviewEvents(database,approval.id).length===4;
      const reloaded=await authority.approvalContextForRun(runtime,approval,running,replay);
      const replayState=execution.candidateForRun(runtime,replay,approval);
      const prompt=await execution.executionPrompt(workItem,"REVIEWER",running,reloaded,undefined,undefined,runtime.stateRoot);
      const rejects=async fn=>{try{await fn();return false;}catch{return true;}};
      const wrongTrigger=await rejects(()=>authority.approvalContext(runtime,approval,running,"REVIEWER",{...qa,triggerEventId:candidateState.id}));
      const wrongHash=await rejects(()=>authority.approvalContextForRun(runtime,approval,running,{...replay,contextHash:ordinaryReview.contextHash}));
      sql.setExecutionTaskState(database,task.id,"RUNNING");
      runStore.updateRun(runtime,replay.id,{status:"FAILED",terminalClassification:"PROVIDER_FAILURE",endedAt:timestamp});
      const replacement=await execution.continuationForRunningTask(runtime,workItem,running,approval);
      const replacementHistory=sql.loadCandidateReviewEvents(database,approval.id);
      const replacementContext=await authority.approvalContextForRun(runtime,approval,running,replacement);
      console.log(JSON.stringify({stable:done.contextHash===active.contextHash&&active.contextHash===reloaded.contextHash,
        replayExact:replayState.id===candidateState.id,
        replacementExact:replacement.id!==replay.id&&replacement.triggerEventId===replay.triggerEventId&&
          replacementContext.contextHash===replay.contextHash&&replacementHistory.at(-1).event.runId===replacement.id&&
          replacementHistory.at(-1).event.submissionId===submit.id,
        observational,queuedReadOnly,queuedRefusalReadOnly,queuedAdmissionExact,queuedSingleAdmission,proofMissing,staleBeforeProof,missing,noEvidenceReadEffects,sequenceConflict,
        ordinaryDifferent:ordinaryReview.contextHash!==active.contextHash,
        events:reloaded.qa.events.map(value=>value.id),expected:[submit.id,report.id],
        promptContains:prompt.includes(JSON.stringify(report.id))&&prompt.includes(member.id)&&!prompt.includes('"state":"RUNNING"'),
        wrongTrigger,wrongHash}));
      database.close();
    `) as {stable:boolean;ordinaryDifferent:boolean;events:string[];expected:string[];promptContains:boolean;wrongTrigger:boolean;wrongHash:boolean;replayExact:boolean;replacementExact:boolean};
    expect(output).toMatchObject({stable:true,ordinaryDifferent:true,promptContains:true,wrongTrigger:true,wrongHash:true,replayExact:true,replacementExact:true,observational:true,queuedReadOnly:true,queuedRefusalReadOnly:true,queuedAdmissionExact:true,queuedSingleAdmission:true,proofMissing:"CANDIDATE_PROOF_UNAVAILABLE",staleBeforeProof:"SOURCE_AUTHORITY_STALE",missing:"CANDIDATE_PROOF_UNAVAILABLE",noEvidenceReadEffects:true,sequenceConflict:"CURRENT_STATE_CONFLICT"});
    expect(output.events).toEqual(output.expected);
  });
});
