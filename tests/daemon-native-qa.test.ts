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
    const output = bunEval(`var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");
var runEvidence = runEvidence ?? await import("./src/daemon/run-evidence.ts");

      ${seedSignoffScript(repository,state)}
      const execution = await import("./src/daemon/execution.ts");
      const task = (await coord.listExecutionTasks(runtime,work))[0];
      const running = {...task,state:"RUNNING"};
      sql.setExecutionTaskState(database,task.id,"RUNNING");
      const context = await approvalAuthority.approvalContext(runtime,approval,running,"BUILDER");
      const run = execution.createExecutionRun(runtime,coord.getWorkItem(runtime,work),running,approval,"BUILDER",null,context.contextHash);
      const findingId = "review_00000000-0000-4000-8000-000000000001";
      const bytes = new TextEncoder().encode("independent evidence");
      const evidence = runEvidence.writeRunEvidence(runtime,run.id,"qa/assessment.txt",bytes,"text/plain");
      const review = {tag:"REVIEW_PASSED",minimumChange:"MINIMUM_SUFFICIENT",minimumChangeSummary:null,evidence:[],
        qaAssessments:[{findingId,verdict:"SATISFIED",rationale:"verified",evidence:[evidence]}]};
      const rejected = (fn) => { try { fn(); return false; } catch { return true; } };
      const bad = {...review,qaAssessments:[{...review.qaAssessments[0],evidence:[{...evidence,sha256:"sha256:"+"0".repeat(64)}]}]};
      const missing = {...review,qaAssessments:[{...review.qaAssessments[0],evidence:[{...evidence,relativePath:"qa/missing.txt"}]}]};
      const before = runStore.listRunEvents(runtime,run.id).length;
      const first = {tag:"OBSERVATION_RECORDED",title:"before invalid reference",detail:"must not be persisted",evidence:[]};
      const badRejected = rejected(()=>runEvidence.persistProviderEvents(runtime,run,[first,bad]));
      const missingRejected = rejected(()=>runEvidence.persistProviderEvents(runtime,run,[first,missing]));
      const unchanged = runStore.listRunEvents(runtime,run.id).length===before;
      runEvidence.persistProviderEvents(runtime,run,[review]);
      const read = new TextDecoder().decode(runEvidence.readReferencedEvidence(runtime,run.id,"qa/assessment.txt"));
      const stored=runStore.listRunEvents(runtime,run.id).find(event=>event.event.tag==="REVIEW_PASSED");
      const rendered=runEvidence.renderRequiredEventEvidence(runtime,[stored,stored]);
      const binary=runEvidence.writeRunEvidence(runtime,run.id,"qa/binary.bin",new Uint8Array([255]),"application/octet-stream");
      const malformed=runEvidence.writeRunEvidence(runtime,run.id,"qa/malformed.txt",new Uint8Array([255]),"text/plain");
      const unsupportedRejected=rejected(()=>runEvidence.readRequiredTextEvidence(runtime,run.id,binary));
      const malformedRejected=rejected(()=>runEvidence.readRequiredTextEvidence(runtime,run.id,malformed));
      const nestedRendered=rendered.includes(stored.id)&&rendered.includes(evidence.sha256)&&rendered.split("independent evidence").length===2;
      const fs=await import("node:fs");
      const evidencePath=rt.statePaths(runtime.stateRoot).evidence+"/"+run.id+"/qa/assessment.txt";
      const errorDetail=fn=>{try{fn();return "";}catch(error){return error.message;}};
      fs.writeFileSync(evidencePath,"corrupted");
      const hashFailure=errorDetail(()=>runEvidence.readEvidenceRef(runtime,run.id,evidence));
      fs.unlinkSync(evidencePath);
      const missingFailure=errorDetail(()=>runEvidence.readEvidenceRef(runtime,run.id,evidence));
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
