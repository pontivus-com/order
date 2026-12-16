import { scenarioRunner } from "./daemon-support.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  createFakeOpenCode,
  createFakeOpenCodeWithOutputs,
  createRepository,
  ensureFixtureDist,
  providerEnvironment,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";
import type {
  ApiT01Output,
  ApiT02Output,
  ApiT04Output,
  ApiT04AuthorityOutput,
  ApiT05Output,
  ApiT05HeldOutput,
  ApiT05HeldResumeOutput,
  ApiT05StaleOutput,
  ApiT05SourceOutput,
  ApiT06Output,
  R3LostReceiptOutput,
  ClassifyHttpFailuresOutput,
  EvidenceOriginOutput,
  InvalidStageBatchOutput,
  OrphanCandidateOutput,
  ReadinessObservationOutput,
  SettlementHttpCommitOutput,
  SettlementHttpOutput,
  SettingsReadinessHttpOutput,
  SourceConflictOutput,
  StageEvidenceOutput,
  StageStartVisibilityOutput,
} from "./daemon-http-recovery-scenarios.ts";

registerDaemonCleanup();

const scenarioModule = "tests/daemon-http-recovery-scenarios.ts";

const runScenario = scenarioRunner<string>(scenarioModule);

describe("daemon control plane", () => {
  it("U2-P10-SETTLEMENT-HTTP", async () => {
    const repository = createRepository();
    const state = tempDir("order-http-exact-settlement-");
    const output = await runScenario<SettlementHttpOutput>("settlement-http", [repository, state], providerEnvironment(createFakeOpenCode("fix"), state));
    expect(output.classified, JSON.stringify(output)).toMatchObject({
      status:409,code:"WORK_ITEM_SOURCE_CONFLICT",sourceDiagnostic:{
        code:"SOURCE_SETTLEMENT_REQUIRED",path:output.sourcePath,workItemId:output.workItemId,
      },staleAuthorityOwner:null,
    });
    expect(output.classified.message).toContain("fixture artifact rollback");
    expect(output.commandDiagnosticRejected).toBe(false);
    expect(output.stale.tag).toBe("STALE");
    expect(output.stalePreserved).toBe(true);
    expect(output.unsettled).toMatchObject({bytes:"# after\n",ownerUnchanged:true,artifactsUnchanged:true,latched:false});
    expect(output.retry.tag).toBe("STALE");
    expect(output.refusedReplayUnchanged).toBe(true);
    expect(output.recovered).toBe(true);
    expect(output.reconciledWithoutReplay).toBe(true);
  });

  it("U2-P10-SETTLEMENT-HTTP-COMMIT", async () => {
    const repository = createRepository();
    const state = tempDir("order-http-commit-boundary-");
    ensureFixtureDist();
    const output = await runScenario<SettlementHttpCommitOutput>("settlement-http-commit", [repository, state]);
    expect(output).toMatchObject({first:500,firstBody:{code:"INTERNAL_ERROR"},
      afterFailure:{unchanged:true,latched:true,stopped:true,unproved:true,inTransaction:false,mutationReleased:true},
      late:{event:true,terminal:true,run:true,evidence:true},
      second:500,secondBody:{code:"INTERNAL_ERROR"},stillUnchanged:true});
  });

  it("classifies canonical HTTP failures without leaking unexpected daemon detail", async () => {
    const output = await runScenario<ClassifyHttpFailuresOutput>("classify-http-failures", []);

    expect(output.malformed).toMatchObject({
      status: 400,
      code: "INVALID_REQUEST",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.absent).toEqual({
      status: 404,
      code: "NOT_FOUND",
      message: "WorkItem does not exist",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.conflict).toEqual({
      status: 409,
      code: "CURRENT_STATE_CONFLICT",
      message: "WorkItem is not awaiting sign-off",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.unexpected).toEqual({
      status: 500,
      code: "INTERNAL_ERROR",
      message: "Internal daemon error",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.unexpected.message).not.toContain("secret internal detail");
    expect(output.unexpectedSchema).toEqual({
      status: 500,
      code: "INTERNAL_ERROR",
      message: "Internal daemon error",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.staleWithoutOwnerAccepted).toBe(false);
    expect(output.mixedRecoveryOwnersAccepted).toBe(false);
  });

  it("preserves the exact canonical source diagnostic on HTTP conflict classification", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-http-source-conflict-");

    const output = await runScenario<SourceConflictOutput>("source-conflict", [repository, state]);

    expect(output.classified).toMatchObject({
      status: 409,
      code: "WORK_ITEM_SOURCE_CONFLICT",
      sourceDiagnostic: {
        projectId: output.created.projectId,
        path: null,
        workItemId: output.created.id,
        code: "MISSING_SOURCE",
      },
      staleAuthorityOwner: null,
    });
    expect(output.classified.message).toBe(output.classified.sourceDiagnostic.detail);
  });

  it("reconciles orphan candidate evidence before charging interruption recovery", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-orphan-candidate-");
    const output = await runScenario<OrphanCandidateOutput>("orphan-candidate", [repository, state], providerEnvironment(createFakeOpenCode("fix"), state));

    expect(output).toEqual({
      status: "COMPLETED",
      terminalClassification: null,
      candidateEvents: 1,
    });
  });

  it("API-T05 enforces disjoint Resume and isolated candidate inspection over HTTP", async () => {
    const repository = createRepository();
    const state = tempDir("order-http-candidate-inspection-");
    ensureFixtureDist();
    const output = await runScenario<ApiT05Output>(
      "api-t05", [repository, state], providerEnvironment(createFakeOpenCode("fix"), state),
    );
    expect(output).toEqual({
      refused:[409,409,409,400,409,409], refusalUnchanged:true,
      status:200,copyBytes:"fixed\n",isolated:true,
      joinedFinishingDrive:true,releasedDrive:true,terminalRefused:409,terminalUnchanged:true,
    });
  });

  it("API-T05 held Acceptance reanalysis preserves history and rejects undrained or stale commands", async () => {
    const repository = createRepository();
    const state = tempDir("order-http-qa-held-return-");
    ensureFixtureDist();
    const output = await runScenario<ApiT05HeldOutput>(
      "api-t05-held", [repository, state], providerEnvironment(createFakeOpenCode("fix"), state),
    );
    expect(output).toEqual({
      qaResumeRefusals: [404, 409, 409, 409, 409, 409], qaResumeUnchanged: true,
      changedMemberRefusal: 409, changedMemberUnchanged: true,
      changedStatusRefusal: 409, changedStatusUnchanged: true,
      proofLossResumeRefusal: 409, proofLossResumeCode: "CANDIDATE_PROOF_UNAVAILABLE",
      proofLossResumeUnchanged: true,
      drainRefusal: 409, drainUnchanged: true,
      staleSequenceRefusal: 409, staleSequenceUnchanged: true,
      accepted: 200, stage: "PLAN", status: "ACTIVE",
      retainedHold: true, returned: true, successfulTasksRetained: true,
      approvalCount: 1, returnEventCount: 1, runCountUnchanged: true,
      duplicate: 409, duplicateUnchanged: true,
    });
  });

  it("API-T05 exact held QA Resume preserves its one Approval, round and historical hold", async () => {
    const repository = createRepository();
    const state = tempDir("order-http-qa-held-resume-");
    ensureFixtureDist();
    const output = await runScenario<ApiT05HeldResumeOutput>(
      "api-t05-held-resume", [repository, state], providerEnvironment(createFakeOpenCode("fix"), state),
    );
    expect(output).toEqual({ historicalGet: 200, currentGet: 200, staleGet: 409,
      foreignGet: 404, malformedGet: 400, readOnly: true,
      accepted: 200, retainedHold: true, priorHistoryRetained: true,
      exactResume: true, resumedCount: 1, approvalCount: 1, workItemIdUnchanged: true,
      sourceUnchanged: true, successfulTasksRetained: true });
  });

  it("API-T05 held Acceptance stale authority reconciles its exact earlier owner", async () => {
    const repository = createRepository();
    const state = tempDir("order-http-qa-stale-return-");
    ensureFixtureDist();
    const output = await runScenario<ApiT05StaleOutput>(
      "api-t05-stale", [repository, state], providerEnvironment(createFakeOpenCode("fix"), state),
    );
    expect(output).toEqual({ proofLossBeforeStaleRefusal: 409, proofLossBeforeStaleCode: "STALE_AUTHORITY",
      proofLossBeforeStaleOwner: "PLAN", proofLossBeforeStaleUnchanged: true,
      wrongOwner: 409, wrongOwnerUnchanged: true, accepted: 200,
      stage: "PLAN", status: "ACTIVE", retainedHold: true, signedReturn: true,
      successfulTasksRetained: true, duplicate: 409, duplicateUnchanged: true });
  });

  it("API-T05 held Acceptance source invalidation returns to Research without losing historical QA", async () => {
    const repository = createRepository();
    const state = tempDir("order-http-qa-source-return-");
    ensureFixtureDist();
    const output = await runScenario<ApiT05SourceOutput>(
      "api-t05-source", [repository, state], providerEnvironment(createFakeOpenCode("fix"), state),
    );
    expect(output).toEqual({ staleSequence: 409, staleUnchanged: true, accepted: 200,
      stage: "R1", status: "ACTIVE", retainedHold: true, signedReturn: true,
      successfulTasksRetained: true, duplicate: 409, duplicateUnchanged: true });
  });

  it("returns a stage Run before the OpenCode turn completes", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-stage-start-visibility-");
    const binary = createFakeOpenCode("stage-delay");
    ensureFixtureDist();
    const providerStarted = join(binary, "..", "provider-started");
    const providerRelease = join(binary, "..", "provider-release");

    const output = await runScenario<StageStartVisibilityOutput>("stage-start-visibility", [repository, state, binary, providerStarted, providerRelease]);

    expect(output).toEqual({
      rejectedStatuses: [400, 400],
      rejectedWithoutRun: true,
      duplicateStatus: 409,
      returnedBeforeRelease: true,
      startedEvent: "STAGE_STARTED",
    });
  });

  it("API-T01 admits only initial Start and exact stage recovery over HTTP", async () => {
    const repository = createRepository();
    const state = tempDir("order-http-api-t01-");
    const binary = createFakeOpenCode("stage-invalid-batch");
    ensureFixtureDist();
    const output = await runScenario<ApiT01Output>("api-t01", [repository, state, binary], providerEnvironment(binary, state));
    expect(output.readiness).toBe(409);
    expect(output.readinessUnchanged).toBe(true);
    expect(output.refusals).toEqual([400, 400, 400, 400, 400, 404]);
    expect(output.refusalsUnchanged).toBe(true);
    expect(output.startStatus).toBe(201);
    expect(output.runId).toMatch(/^run_/);
    expect(output).toMatchObject({ runStage: "R1", runMode: "INTERACTIVE", itemStage: "R1", itemStatus: "ACTIVE" });
    expect(output.startedEvent).toMatchObject({ tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", initialEntry: true });
    expect(output.startedEvent?.entryEventId).toMatch(/^event_/);
    expect(output.startedEvent).not.toHaveProperty("continuedFromRunId");
    expect(output.startedEvent).not.toHaveProperty("acceptedDecisionEventId");
    expect(output.readbackStage).toBe("R1");
    expect(output.runsReadback).toBe(true);
    expect(output.eventsReadback).toContain("STAGE_STARTED");
    expect(output.duplicate).toBe(409);
    expect(output.duplicateUnchanged).toBe(true);
    expect(output.failedStatus).toBe("FAILED");
    expect([output.wrongRetry, output.incompleteRetry]).toEqual([404, 400]);
    expect(output.retry).toBe(201);
    expect(output.retryContinuedFrom).toBe(output.runId);
    expect(output.retryAttempt).toBe(2);
    expect(output.refusalUnchanged).toBe(true);
    expect(output.wrongTerminal).toBe(404);
    expect(output.wrongTerminalUnchanged).toBe(true);
    expect(output.independent).toBe(201);
    expect(output.independentNoLink).toBeNull();
    expect(output.independentAttempt).toBe(2);
  });

  it("API-T06 preserves observational lifecycle reads and rejects inadmissible HTTP commands", async () => {
    const repository = createRepository();
    const state = tempDir("order-http-api-t06-");
    ensureFixtureDist();
    const output = await runScenario<ApiT06Output>("api-t06", [repository, state], providerEnvironment(createFakeOpenCode("fix"), state));
    expect(output.currentStage).toBe("EXECUTION");
    expect(output.runsRead).toBeGreaterThan(0);
    expect(output.artifacts).toBeGreaterThan(0);
    expect(output.lifecycleArtifacts).toBe(output.lifecycleArtifactsExpected);
    expect(output.sourceSha256).toMatch(/^sha256:/);
    expect(output.approvals).toBe(1);
    expect(output.currentApprovalId).toMatch(/^approval_/);
    expect(output.approvalArtifacts).toBeGreaterThan(0);
    expect(output.terminalTags).toContain("STAGE_COMPLETED");
    expect(output.tasks).toBeGreaterThan(0);
    expect(output.readsUnchanged).toBe(true);
    expect(output.statuses).toEqual([401, 403, 400, 400, 400, 409, 409]);
    expect(output.refusalsUnchanged).toBe(true);
    expect(output.archive).toBe(200);
    expect(output.archived).toBe(true);
    expect(output.restored).toBe(200);
    expect(output.noProductiveReopen).toBe(true);
  });

  it("L-10(c) retains one R3 ACCEPT and sign-off transition after the HTTP receipt body is lost and SQLite reopens", async () => {
    const repository = createRepository();
    const state = tempDir("order-http-r3-lost-receipt-");
    const binary = createFakeOpenCode("stage-r3-ready");
    ensureFixtureDist();
    const output = await runScenario<R3LostReceiptOutput>("r3-lost-receipt", [repository, state, binary],
      providerEnvironment(binary, state));
    expect(output.precommitStatuses).toEqual([409, 404, 409]);
    expect(output.precommitUnchanged).toBe(true);
    expect(output.receiptStatus).toBe(200);
    expect(output.receiptBodyCancelled).toBe(true);
    expect(output.acceptedDecisionId).toBe(output.reopenedDecisionId);
    expect(output.acceptCount).toBe(1);
    expect(output.ownerRunStatus).toBe("CANCELLED");
    expect(output.linkedCount, JSON.stringify(output)).toBe(1);
    expect(output.linkedRunStatus).toBe("COMPLETED");
    expect(output.linkedEventTags).toContain("CONFORMANCE_PASSED");
    expect(output.linkedEventTags).not.toContain("CONFORMANCE_FAILED");
    expect(output.completionCount, JSON.stringify(output)).toBe(1);
    expect(output.conformanceCount).toBe(1);
    expect(output.conformanceSelectedExact).toBe(true);
    expect(output.entryCount).toBe(0);
    expect(output.selectedArtifactId).toMatch(/^artifact_/);
    expect(output.reopenedStage).toBe("AWAITING_SIGNOFF");
    expect(output.replayStatuses).toEqual([409, 404]);
    expect(output.replayUnchanged).toBe(true);
    expect(output.noOrphanRun).toBe(true);
  });

  it("API-T02 enforces exact proposal consent and discard over HTTP", async () => {
    const repository = createRepository();
    const state = tempDir("order-http-api-t02-");
    const binary = createFakeOpenCode("stage-invalid-batch");
    ensureFixtureDist();
    const output = await runScenario<ApiT02Output>("api-t02", [repository, state, binary], providerEnvironment(binary, state));
    expect(output.directAdopt).toBe(409);
    expect(output.aUnchanged).toBe(true);
    expect(output.decisionRefusals).toEqual([409, 404, 409, 400]);
    expect(output.accept).toBe(200);
    expect(output.decisionTag).toBe("STAGE_DECISION_RECORDED");
    expect(output.decisionStage).toBe("R1");
    expect(output.intentDecisionId).toBe(output.decisionId);
    expect(output.disposition).toBe("ADOPTED");
    expect(output.acceptCount).toBe(1);
    expect(output.adoptedArtifactId).toMatch(/^artifact_/);
    expect(output.adoptedArtifactMatchesSelected).toBe(true);
    expect(output.acceptedCancel).toBe(409);
    expect(output.acceptedCancelUnchanged).toBe(true);
    expect(output.bytesA).toBe("# R1 accepted\n");
    expect(output.duplicateAccept).toBe(409);
    expect(output.duplicateUnchanged).toBe(true);
    expect(output.reject).toBe(200);
    expect(output.rejectedDisposition).toBe("REJECTED");
    expect(output.rejectedProposal).toBe(true);
    expect(output.bytesB).toBe("# reject base\n");
    expect(output.duplicateReject).toBe(409);
    expect(output.duplicateRejectUnchanged).toBe(true);
    expect(output.governanceAdopt).toBe(409);
    expect(output.governanceUnchanged).toBe(true);
    expect(output.cancelPending).toBe(200);
    expect(output.cancelledRunStatus).toBe("CANCELLED");
    expect(output.cancelledGovernanceDraft).toBe(true);
    expect(output.cancelledMaterialUnchanged).toBe(true);
    expect(output.pendingSaveAcceptStatus).toBe(409);
    expect(output.pendingSaveAcceptUnchanged).toBe(true);

  });

  it("API-T04 settles exact source artifact authority and pre-signoff Resume commands", async () => {
    const repository = createRepository();
    const state = tempDir("order-http-api-t04-");
    ensureFixtureDist();
    const output = await runScenario<ApiT04Output>("api-t04", [repository, state], providerEnvironment(createFakeOpenCode("stage-invalid-batch"), state));
    expect(output.refusals).toEqual([200, 409, 409, 409]);
    expect(output.staleTag).toBe("STALE");
    expect(output.refusalsUnchanged).toBe(true);
    expect(output.savedError).toBe(null);
    expect(output.savedTag).toBe("UPDATED");
    expect(output.requestCount).toBe(1);
    expect(output.requestSequence).toBe(output.prefix + 1);
    expect(output.requestExpectedSequence).toBe(output.prefix);
    expect(output.discardedCurrent).toBe(true);
    expect(output.discardedEarlier).toBe(1);
    // The fenced PUT both records and settles its exact Save request, so the
    // post-settlement scoped reconcile must refuse that id instead of applying
    // an implicit second convergence. The canonical conflict proves no replay.
    expect(output.reconcile).toBe(409);
    expect(output.reconcileBody).toEqual({
      code: "CURRENT_STATE_CONFLICT",
      message: "exact unresolved Save request required",
    });
    expect(output.attentionAfter).toBe(output.attentionBefore);
    expect(output.source).toContain("Changed research outcome.");
    expect(output.pendingStartRefused, JSON.stringify(output)).toBe(true);
    expect(output.pendingStartError).toBe("WORKITEM_SAVE_INTENT_IN_PROGRESS");
    expect(output.pendingStartUnchanged).toBe(true);
  });

  it.each(["PENDING", "NONE", "ADOPTION", "UNSETTLED", "RESTORED", "SAVE", "ACCEPT", "SOURCE", "UNDRAINED"] as const)(
    "API-T04 reconciles stale R2 authority with %s exact draft custody",
    async (mode) => {
      const repository = createRepository();
      const state = tempDir("order-http-authority-return-");
      ensureFixtureDist();
      const output = await runScenario<ApiT04AuthorityOutput>(
        "api-t04-authority", [repository, state, mode],
        providerEnvironment(createFakeOpenCode("stage-invalid-batch"), state),
      );
      const admitted = mode === "PENDING" || mode === "NONE";
      expect(output.mode).toBe(mode);
      expect(output.initiallyStale).toBe("R1");
      expect(output.status).toBe(admitted ? 200 : 409);
      expect(output.refusedUnchanged).toBe(true);
      expect(output.preflightRefusals).toEqual([409, 409, 409]);
      expect(output.preflightUnchanged).toBe(true);
      expect(output.stage).toBe(admitted ? "R1" : "R2");
      expect(output.runStatus).toBe(admitted ? "CANCELLED" : "RUNNING");
      expect(output.rejectedCurrentHead).toBe(mode === "PENDING" ? 1 : 0);
      expect(output.dispositionOnCreatingRun).toBe(true);
      expect(output.authorityEntries).toBe(admitted ? 1 : 0);
      expect(output.causalEntryOnCreatingRun).toBe(true);
      expect(output.sourceUnchanged).toBe(true);
      expect(output.duplicate).toBe(admitted ? 409 : null);
      expect(output.duplicateUnchanged).toBe(true);
      expect(output.wakeRunId === null).toBe(!admitted);
      expect(output.wakeStarts).toBe(admitted ? 1 : 0);
      expect(output.wakeBindsEntry).toBe(admitted);
      expect(output.repeatWakeRefused).toBe(true);
    },
  );

  it.each(["unoffered", "unoffered-question", "unoffered-block", "stage-missing-proof", "stage-corrupt-proof"])(
    "EV-T02/03/04/05/06: settles R1 %s evidence failures and allows a valid retry",
    async (mode) => {
      const repository = createRepository();
      const state = tempDir("order-daemon-stage-evidence-");
      const message = { tag: "AGENT_MESSAGE_FINAL", text: "Observed src/target.ts:1", evidence: [] };
      const unoffered=mode.startsWith("unoffered");
      const control=mode==="unoffered-question"?{tag:"HUMAN_INPUT_REQUESTED",category:"INFORMATION",question:"Clarify the research input?"}:
        mode==="unoffered-block"?{tag:"STAGE_BLOCKED",reason:"A research input is unavailable",owningStage:"R1"}:null;
      const batch=[unoffered?{...message,evidence:[{relativePath:"src/target.ts",sha256:"sha256:"+"a".repeat(64),mediaType:"text/plain"}]}:message,
        ...(control===null?[]:[control])];
      const binary=createFakeOpenCodeWithOutputs([JSON.stringify(batch)],mode);
      if (!unoffered) writeFileSync(join(binary, "../evidence-root"), join(state, "evidence"));
      const output = await runScenario<StageEvidenceOutput>("stage-evidence", [repository, state, binary, mode], providerEnvironment(binary, state));
      expect(output.status).toBe("FAILED");
      expect(output.classification).toBe(unoffered?"PROVIDER_FAILURE":"PRECONDITION_FAILED");
      expect(output.failure.tag).toBe(unoffered?"PROVIDER_FAILED":"PRODUCTIVE_INVOCATION_FAILED");
      expect(output.failure.detail).toContain(unoffered?"not offered":mode==="stage-missing-proof"?"does not exist":"hash does not match");
      expect(output.diagnostic).toMatchObject(unoffered
        ? {outcome:"INVALID_OUTPUT",failurePhase:"ADMISSION",formatRepairAttempted:false}
        : {outcome:"SUCCEEDED",formatRepairAttempted:false});
      expect(output.rejectedEffects).toBe(0);
      expect(output.preserved).toBe(true);
      expect(output.retryTags).toContain("AGENT_MESSAGE_FINAL");
      expect(output.retryTags).toContain(control?.tag??"ARTIFACT_PROPOSAL_CREATED");
      expect(output.retryStatus).not.toBe("FAILED");
      if(control?.tag==="HUMAN_INPUT_REQUESTED") expect(output.retryStatus).toBe("WAITING_FOR_INPUT");
      if(control?.tag==="STAGE_BLOCKED") expect(output.retryStatus).toBe("BLOCKED");
    },
  );

  it("EV-T04 refuses stage evidence lost after initial admission", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-ev-t04-stage-");
    const mode = "stage-corrupt-proof";
    const binary = createFakeOpenCodeWithOutputs([
      JSON.stringify([{tag:"AGENT_MESSAGE_FINAL",text:"Confirmed R1 evidence",evidence:[]}]),
    ], mode);
    writeFileSync(join(binary, "../evidence-root"), join(state, "evidence"));
    const output = await runScenario<StageEvidenceOutput>("stage-evidence",
      [repository, state, binary, mode], providerEnvironment(binary, state));
    expect(output.status).toBe("FAILED");
    expect(output.classification).toBe("PRECONDITION_FAILED");
    expect(output.failure).toMatchObject({tag:"PRODUCTIVE_INVOCATION_FAILED",detail:expect.stringContaining("hash does not match")});
    expect(output.diagnostic).toMatchObject({outcome:"SUCCEEDED",formatRepairAttempted:false});
    expect(output.rejectedEffects).toBe(0);
    expect(output.preserved).toBe(true);
    expect(output.retryTags).toContain("AGENT_MESSAGE_FINAL");
    expect(output.retryStatus).not.toBe("FAILED");
  });

  it.each(["sqlite", "nonregular", "unreadable"] as const)(
    "EV-T05 preserves local R1 %s failure origin at actual confirmation",
    async (kind) => {
      const repository = createRepository();
      const state = tempDir("order-daemon-evidence-origin-");
      const binary = createFakeOpenCode("fix");
      const output = await runScenario<EvidenceOriginOutput>("evidence-origin", [repository, state, binary, kind], providerEnvironment(binary, state));
      expect(output.injected).toMatchObject({lookup:1,kind,outcome:"SUCCEEDED"});
      expect(output.effects).toBe(0);
      expect(output.work).toMatchObject({stage:"R1",status:"ACTIVE"});
      if (kind==="sqlite") {
        expect(output).toMatchObject({stopped:true,infrastructure:expect.stringContaining("injected evidence database read"),
          run:{status:"RUNNING",terminalClassification:null},failure:null});
      } else {
        expect(output.run).toMatchObject({status:"FAILED",terminalClassification:"PRECONDITION_FAILED"});
        expect(output.failure).toMatchObject({tag:"PRODUCTIVE_INVOCATION_FAILED",
          detail:expect.stringContaining(kind==="nonregular"?"not a regular file":"cannot read")});
      }
    },
  );

  it("records causal admission evidence and applies no effects for a provider-success invalid STAGE batch", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-invalid-stage-batch-");
    const binary = createFakeOpenCode("stage-invalid-batch");

    const output = await runScenario<InvalidStageBatchOutput>("invalid-stage-batch", [repository, state, binary], providerEnvironment(binary, state));

    expect(output.status).toBe("FAILED");
    expect(output.classification).toBe("PROVIDER_FAILURE");
    expect(output.messages).toBe(0);
    expect(output.admission).toEqual({
      phase: "ORDER_STAGE_BATCH_ADMISSION",
      code: "MULTIPLE_AGENT_MESSAGES",
      eventTags: ["AGENT_MESSAGE_FINAL", "AGENT_MESSAGE_FINAL"],
      truncated: false,
    });
    expect(output.failure).toMatchObject({
      tag: "PROVIDER_FAILED",
      detail: "Agent result could not be accepted",
    });
    expect(output.failure?.evidence.some((ref) =>
      ref.relativePath.endsWith("/order-stage-batch-admission.json")
    )).toBe(true);
  });

  it("serves strict current Settings HTTP, retires global model mutation and admits only exact Project readiness", async () => {
    const repositoryA = createRepository("project-a");
    const repositoryB = createRepository("project-b");
    ensureFixtureDist();
    const state = tempDir("order-http-settings-readiness-");
    const binary = createFakeOpenCode();
    const output = await runScenario<SettingsReadinessHttpOutput>(
      "settings-readiness-http",
      [repositoryA, repositoryB, state],
      providerEnvironment(binary, state),
    );

    expect(output.configStatus).toBe(200);
    expect(output.configVersion).toBe(5);
    expect(output.configRoots).toBe(2);
    expect(output.repositoriesStatus).toBe(200);
    expect(output.repositoryRows).toBe(2);
    expect(output.readinessStatus).toBe(200);
    // Installation readiness aggregates the available Project B; A's exact
    // unavailable model is proven by its own Start refusal below, not by a
    // global flag that would disqualify B.
    expect(output.readinessReady).toBe(true);
    expect(output.readinessBlockers).not.toContain("MODEL_INVALID");
    expect(output.instructionsStatus).toBe(200);
    expect(output.inspectedModel).toBe("glm-5.3-flash-free");

    // The retired installation-global PUT is a typed refusal with no effect.
    expect(output.retiredStatus).toBe(409);
    expect(output.retiredCode).toBe("CURRENT_STATE_CONFLICT");
    expect(output.retiredConfigUnchanged).toBe(true);
    expect(output.retiredInstructionsUnchanged).toBe(true);

    // A's unavailable Project model yields a typed 409 before any effect; B
    // stays independently admissible and deliberate A configuration admits A.
    expect(output.startAStatus).toBe(409);
    // P6 §34.5: the exact canonical Project blocker is the HTTP code, not a
    // generic conflict inferred from the refusal message.
    expect(output.startACode).toBe("PROJECT_MODEL_UNAVAILABLE");
    expect(output.startAMessage).toBe("Select an available model in Project configuration");
    expect(output.startAUnchanged).toBe(true);
    expect(output.startAAfterStatus).toBe(201);
    expect(output.startBStatus).toBe(201);
    expect(output.modelSelectionStatus).toBe(200);
    expect(output.modelSelectionCount).toBeGreaterThan(0);
  });

  it("distinguishes failed readiness observations from absent accounts and unavailable models", async () => {
    const repositoryA = createRepository("project-a");
    const repositoryB = createRepository("project-b");
    const state = tempDir("order-http-readiness-observation-");
    const output = await runScenario<ReadinessObservationOutput>(
      "readiness-observation",
      [repositoryA, repositoryB, state],
    );
    expect(output.available).toBe(true);
    expect(output.unavailable).toBe(true);
    expect(output.absentAccount).toBe(true);
    expect(output.failedAccountObservation).toBe(true);
    expect(output.failedCatalogObservation).toBe(true);
  });
});
