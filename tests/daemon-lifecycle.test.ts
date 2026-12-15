import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  createRepository,
  ensureFixtureDist,
  providerEnvironment,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";
import { createFakeOpenCode } from "./ready-provider.ts";
import type {
  BoundR1ScenarioOutput,
  R3AcceptedArtifactOutput,
  CurrentLifecycleScenarioOutput,
  DirectEditScenarioOutput,
  ForegroundLossScenarioOutput,
  ProposalReconcileScenarioOutput,
  SchemaOutcomeScenarioOutput,
  ShutdownCustodyScenarioOutput,
  SignoffRecoveryScenarioOutput,
  SourcePreconditionScenarioOutput,
  StageFailureScenarioOutput,
  StartupCustodyScenarioOutput,
} from "./daemon-lifecycle-scenarios.ts";

const scenarioModule = "tests/daemon-lifecycle-scenarios.ts";
type ScenarioName =
  | "startup-custody"
  | "foreground-loss"
  | "shutdown-custody"
  | "empty-stage-output"
  | "schema-outcome-conformance"
  | "bound-r1"
  | "accepted-r3-artifact"
  | "signoff-recovery"
  | "source-precondition"
  | "current-lifecycle-snapshots"
  | "direct-edit"
  | "proposal-reconcile";

/** Typed launcher: the Bun child owns the scenario effects and prints canonical
 * facts as JSON; this Node-hosted file keeps only the assertions. */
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
    throw new TypeError("daemon lifecycle scenario did not return a canonical fact object");
  }
  return value as T;
};

const addStageCompletionRationale = (binary: string): string => {
  let source = readFileSync(binary, "utf8");
  const patches = [
    [
      `? '[{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]'`,
      `? '[{"tag":"AGENT_MESSAGE_FINAL","text":"durable decision completed","evidence":[]},{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]'`,
    ],
    [
      `output = '[{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]';`,
      `output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"stage completion prepared","evidence":[]},{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]';`,
    ],
    [
      `output = JSON.stringify([{
          tag: "STAGE_COMPLETED",`,
      `output = JSON.stringify([{
          tag: "AGENT_MESSAGE_FINAL",
          text: "stage completion prepared",
          evidence: [],
        }, {
          tag: "STAGE_COMPLETED",`,
    ],
  ] as const;
  let applied = 0;
  for (const [from, to] of patches) {
    if (!source.includes(from)) continue;
    source = source.replace(from, to);
    applied += 1;
  }
  if (applied === 0)
    throw new Error("stage completion rationale fixture patch did not apply");
  writeFileSync(binary, source);
  return binary;
};

registerDaemonCleanup();

describe("daemon control plane", () => {
  it("U2-P06-STARTUP-CUSTODY rejects corrupt durable authority before recovery effects", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-durable-startup-");
    const output = runScenario<StartupCustodyScenarioOutput>(
      "startup-custody",
      [repository, state],
    );
    expect(output.refusal).toContain(
      "approval closure does not match the signed package hash",
    );
    expect(output).toMatchObject({
      tokenCreated: false,
      finalCustody: "DRAINED",
      itemUnchanged: true,
      runsUnchanged: true,
    });
  });

  it("U2-P06-FOREGROUND-LOSS refuses same-boot restart before any recovery effect", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-foreground-loss-");
    ensureFixtureDist();
    const binary = createFakeOpenCode("fix");
    const output = runScenario<ForegroundLossScenarioOutput>(
      "foreground-loss",
      [repository, state],
      providerEnvironment(binary, state),
    );
    expect(output.competingRefused).toBe(true);
    expect(output.refusal).toContain("unproved same-boot owner");
    expect(output).toMatchObject({
      unchanged: true,
      retained: "RUNNING",
      runCount: 1,
      custody: "OWNED",
    });
  });

  it("U2-P06-SHUTDOWN-CUSTODY drains admitted HTTP operations before releasing state ownership", () => {
    const state = tempDir("order-daemon-http-drain-");
    ensureFixtureDist();
    const output = runScenario<ShutdownCustodyScenarioOutput>(
      "shutdown-custody",
      [state],
    );
    expect(output).toEqual({
      during: { stopped: false, custody: "OWNED", databaseOpen: true },
      rejected: 503,
      admittedStatus: 200,
      databaseClosed: true,
      after: "DRAINED",
    });
  });

  it("blocks a stage completion that has no lifecycle output artifact", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-empty-stage-output-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-empty-output"),
    );

    const output = runScenario<StageFailureScenarioOutput>(
      "empty-stage-output",
      [repository, state],
      providerEnvironment(binary, state),
    );

    // A completion with no lifecycle output artifact is now refused at
    // provider-output admission, before any STAGE_COMPLETED or conformance
    // event can be persisted. No lifecycle effect is admitted and the Run
    // stays at R1 without promoting.
    expect(output).toMatchObject({
      runStatus: "FAILED",
      stage: "R1",
      completionCount: 0,
      failures: [],
      terminalClassification: "PROVIDER_FAILURE",
      refusal: expect.stringContaining("completion requires exactly one offered ArtifactRef identity"),
      offeredArtifactCount: 0,
    });
  });

  it("preserves schema-outcome conformance after exact output binding passes", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-kind-invalid-r1-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-invalid-r1"),
    );

    const output = runScenario<SchemaOutcomeScenarioOutput>(
      "schema-outcome-conformance",
      [repository, state],
      providerEnvironment(binary, state),
    );

    // The schema-outcome rule is enforced at provider-output admission: the
    // CONFIRMED completion is refused for audit-v1, so no conformance event is
    // reached and the Run fails without promoting the WorkItem past R1.
    expect(output).toMatchObject({
      runStatus: "FAILED",
      stage: "R1",
      failures: [],
      terminalClassification: "PROVIDER_FAILURE",
      refusal: expect.stringContaining("completion is not the admitted owning stage/outcome"),
    });
    expect(output.allowedOutcomes).toContain("AUDIT_COMPLETE");
    expect(output.allowedOutcomes).not.toContain("CONFIRMED");
  });

  it.each(["DISPROVEN", "DUPLICATE", "ALREADY_SATISFIED"] as const)(
    "rejects agent-originated %s R1 terminal completion for a new Change work item",
    (outcome) => {
      const repository = createRepository();
      const state = tempDir("order-human-led-provider-");
      const binary = addStageCompletionRationale(createFakeOpenCode("stage-invalid-r1"));
      const fixture = readFileSync(binary, "utf8");
      const anchor = 'completion: { stage: "R1", outcome: "CONFIRMED" },';
      if (fixture.split(anchor).length !== 2) throw new TypeError("unique R1 provider fixture output not found");
      writeFileSync(binary, fixture.replace(anchor, `completion: { stage: "R1", outcome: "${outcome}" },`));

      const output = runScenario<SchemaOutcomeScenarioOutput>(
        "schema-outcome-conformance",
        [repository, state, "change-v1"],
        providerEnvironment(binary, state),
      );
      expect(output).toMatchObject({
        runStatus: "FAILED",
        stage: "R1",
        failures: [],
        terminalClassification: "PROVIDER_FAILURE",
        refusal: expect.stringContaining("completion is not the admitted owning stage/outcome"),
        allowedOutcomes: ["CONFIRMED"],
      });
    },
  );

  it.each([false,true])("EV-T03 promotes exact R1 completion only with admitted evidence (unoffered=%s)", (unoffered) => {
    const repository = createRepository();
    const state = tempDir("order-daemon-bound-r1-");
    const binary = createFakeOpenCode("stage-bound-r1");

    const output = runScenario<BoundR1ScenarioOutput>(
      "bound-r1",
      [repository, state, String(unoffered)],
      providerEnvironment(binary, state),
    );

    if (unoffered) {
      expect(output.runStatus).toBe("FAILED");
      expect(output.stage).toBe("R1");
      expect(output.terminalClassification).toBe("PROVIDER_FAILURE");
      expect(output.failure?.detail).toContain("not offered");
      expect(output.providerEffects).toEqual([]);
      expect(output.conformanceOutput).toEqual([]);
    } else {
      expect(output.runStatus).toBe("COMPLETED");
      expect(output.stage).toBe("R2");
      expect(output.conformanceOutput).toEqual([output.expectedArtifact]);
      expect(output.providerEffects).toContain("STAGE_COMPLETED");
    }
  });

  it("offers the exact unchanged R3 accepted artifact and refuses stale bytes", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-accepted-r3-artifact-");
    const output = runScenario<R3AcceptedArtifactOutput>("accepted-r3-artifact", [repository, state]);
    expect(output.offeredIds).toEqual([output.acceptedArtifactId]);
    expect(output.staleOfferedIds).toEqual([]);
    expect(output.acceptCount).toBe(1);
    expect(output.conformanceRunStatus).toBe("RUNNING");
    expect(output.completionCount).toBe(0);
  });

  it("keeps sign-off package inspection read-only when current Markdown diverges", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signoff-recovery-");

    const output = runScenario<SignoffRecoveryScenarioOutput>(
      "signoff-recovery",
      [repository, state],
    );

    expect(output.error).toMatch(/missing or stale: PLAN/);
    expect(output.classified).toMatchObject({
      status: 409,
      code: "STALE_AUTHORITY",
      sourceDiagnostic: null,
      staleAuthorityOwner: "PLAN",
    });
    expect(output).toMatchObject({
      stage: "AWAITING_SIGNOFF",
      status: "ACTIVE",
    });
    expect(output.projectionUnchanged).toBe(true);
    expect(output.artifactCountUnchanged).toBe(true);
    expect(output.bytesUnchanged).toBe(true);
    expect(output.wrongOwnerError).toMatch(/owner changed/);
    expect(output.wrongOwnerStateUnchanged).toBe(true);
    expect(output.reconciled).toEqual({
      stage: "PLAN",
      status: "ACTIVE",
      outcome: null,
    });
    expect(output.recoveryArtifactCountUnchanged).toBe(true);
    expect(output.recoveryBytesUnchanged).toBe(true);
  });

  it("does not misclassify an unavailable WorkItem root as semantic approval staleness", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-precondition-");

    const output = runScenario<SourcePreconditionScenarioOutput>(
      "source-precondition",
      [repository, state],
    );

    // SD-04B: an unavailable WorkItem root is a repository/structural
    // precondition, never a semantic approval-staleness finding. The freshness
    // observer fails closed and the HTTP classification owner reports a plain
    // current-state conflict with no stale owner and no source diagnostic.
    expect(output.verdict).toBeNull();
    expect(output.classification).toMatchObject({
      code: "CURRENT_STATE_CONFLICT",
      staleAuthorityOwner: null,
      sourceDiagnostic: null,
    });
    expect(output.message).toMatch(/WorkItem root/);
    expect(output.workItemUnchanged).toBe(true);
    expect(output.runCount).toBe(5);
  });

  it("materializes current lifecycle Markdown snapshots from latest STAGE lineage", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-current-lifecycle-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });
    writeFileSync(join(repository, "docs", "plan.md"), "plan original\n");

    const output = runScenario<CurrentLifecycleScenarioOutput>(
      "current-lifecycle-snapshots",
      [repository, state],
    );

    expect(output.count).toBe(0);
    expect(output.draftCount).toBe(1);
    expect(output.currentId).not.toBe(output.oldId);
    expect(output.currentHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(output.text).toBe("plan externally changed\n");
  });

  it("returns direct PLAN Markdown edits to PLAN and rejects direct R3 mutation", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-direct-edit-");

    const output = runScenario<DirectEditScenarioOutput>(
      "direct-edit",
      [repository, state],
    );

    expect(output.saved.tag).toBe("UPDATED");
    expect(output.saved.sha256).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(output.stage).toBe("PLAN");
    expect(output.currentPlanId).not.toBeNull();
    expect(output.currentPlanId).not.toBe(output.originalPlanId);
    expect(output.currentPlanSha256).toBe(output.saved.sha256);
    expect(output.draftCount).toBe(1);
    expect(output.draftSha256).toBe(output.saved.sha256);
    expect(output.promptHasDraft).toBe(true);
    expect(output.completionArtifactId).toBe(output.currentPlanId);
    expect(output.promptHasCompletionBinding).toBe(true);
    expect(output.conformanceCount).toBe(1);
    expect(output.r3Rejected).toBe(true);
    expect(readFileSync(join(repository, output.planPath), "utf8")).toBe(
      "plan after\n",
    );
    expect(readFileSync(join(repository, output.r3Path), "utf8")).toBe(
      "r3 before\n",
    );
  });

  it("reconciles a pending deterministic-path proposal from repository facts on the next coordinator pass", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-proposal-reconcile-");
    ensureFixtureDist();

    const output = runScenario<ProposalReconcileScenarioOutput>(
      "proposal-reconcile",
      [repository, state],
    );

    expect(output.startupRecovered).toBe(true);
    expect(output.adoptionRequestCount).toBe(1);
    expect(output.adoptionRequestEventId).toBe(output.intentEventId);
    expect(output.adoptionRequestProposalEventId).toBe(output.proposalEventId);
    expect(output.disposition).toMatchObject({
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      disposition: "ADOPTED",
      proposalEventId: output.proposalEventId,
    });
    expect(output.exactRefs).toEqual([
      output.disposition?.adoptedArtifactRefId,
    ]);
    expect(output.runStatus).toBe("FAILED");
    expect(output.runClassification).toBe("COORDINATOR_INTERRUPTED");
    expect(output.content).toBe("accepted\n");
    expect(output.proposalPath).toMatch(/\/research\.md$/);
    expect(output.stage).toBe("R1");
  });
});
