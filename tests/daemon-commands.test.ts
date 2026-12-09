import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

import {
  createFakeOpenCode,
  createFakeOpenCodeWithOutputs,
  createRepository,
  providerEnvironment,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";
import type {
  AdoptInputOutput,
  ArtifactReadPurityOutput,
  AuthorityReconcileRaceOutput,
  CancelTerminalOutput,
  InputCancelOutput,
  InputInputOutput,
  ProposalCancelOutput,
  ProposalRoleOwnerOutput,
  ProviderCancelOutput,
  ResumeActiveRunOutput,
  ResumeCurrentnessRaceOutput,
  SaveStartOutput,
  SignoffSourceRaceOutput,
  SourceReadPurityOutput,
  StaleContextInputOutput,
  StaleContextStartOutput,
  StartStartOutput,
} from "./daemon-commands-scenarios.ts";

registerDaemonCleanup();

const scenarioModule = "tests/daemon-commands-scenarios.ts";

/** Launch one Bun-only scenario child. The child owns every runtime effect and
 * prints canonical facts as JSON; this Node host keeps the case identities and
 * all assertions. */
const runScenario = <T>(
  name: string,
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
    throw new TypeError("daemon command scenario did not return a canonical fact object");
  }
  return value as T;
};

describe("daemon control plane", () => {
  it("rejects stale upstream context Start without changing lifecycle state", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-stale-context-start-");

    const output = runScenario<StaleContextStartOutput>(
      "stale-context-start",
      [repository, state],
    );

    expect(output.error).toMatch(
      /upstream conformance is missing or stale: DESIGN/,
    );
    expect(output.after).toEqual(output.before);
    expect(output.after).toEqual({
      stage: "PLAN",
      status: "ACTIVE",
      outcome: null,
    });
    expect(output.runCountUnchanged).toBe(true);
  });

  it("restarts a waiting STAGE Run on stale upstream context input without changing WorkItem state", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-stale-context-input-");

    const output = runScenario<StaleContextInputOutput>(
      "stale-context-input",
      [repository, state],
    );

    // SD-03F/§37.3: manual authority edits restart the Run through the existing
    // freshness rules. The stale context is a classified precondition failure
    // of the waiting Run, never an accepted answer to a stale question.
    expect(output.error).toMatch(
      /upstream conformance is missing or stale: DESIGN/,
    );
    expect(output.after).toEqual(output.before);
    expect(output.runStatus).toBe("FAILED");
    expect(output.classification).toBe("PRECONDITION_FAILED");
    expect(output.failures).toEqual([
      expect.objectContaining({
        tag: "PRODUCTIVE_INVOCATION_FAILED",
        classification: "PRECONDITION_FAILED",
        detail: expect.stringContaining(
          "upstream conformance is missing or stale: DESIGN",
        ),
      }),
    ]);
    expect(output.receivedCount).toBe(0);
  });

  it("serializes concurrent Start commands to exactly one Run", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-start-start-");
    const binary = createFakeOpenCode("fix");

    const output = runScenario<StartStartOutput>(
      "start-start",
      [repository, state],
      providerEnvironment(binary, state),
    );

    expect(output.states.filter((state) => state === "fulfilled")).toHaveLength(
      1,
    );
    expect(output.states.filter((state) => state === "rejected")).toHaveLength(
      1,
    );
    expect(output.rejected).toHaveLength(1);
    expect(output.rejected[0]).toContain("WORKITEM_MUTATION_IN_PROGRESS");
    expect(output.runCount).toBe(1);
  });

  it("serializes source Save against Start without partial lifecycle mutation", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-save-start-");
    const binary = createFakeOpenCode("fix");

    const output = runScenario<SaveStartOutput>(
      "save-start",
      [repository, state],
      providerEnvironment(binary, state),
    );

    expect(output.states).toEqual(["fulfilled", "rejected"]);
    expect(output.current).toEqual({ stage: "IDEA", status: "ACTIVE" });
    expect(output.runCount).toBe(0);
    expect(output.body).toContain(
      "Saved before Start wins the mutation guard.",
    );
  });

  it("serializes duplicate human input to one accepted response", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-input-input-");
    const binary = createFakeOpenCodeWithOutputs([
      JSON.stringify([{tag:"HUMAN_INPUT_REQUESTED",category:"INFORMATION",question:"Choose once"}]),
      JSON.stringify([{tag:"AGENT_MESSAGE_FINAL",text:"Answer received.",evidence:[]}]),
    ]);

    const output = runScenario<InputInputOutput>(
      "input-input",
      [repository, state],
      providerEnvironment(binary, state),
    );

    expect(output.observation).toBe("STAGE_CONTINUATION_REQUIRED");
    expect(output.staleAnswer).toBe("STAGE_CONTINUATION_REQUIRED");
    expect(output.independentWhileActive).toMatch(/terminal stage Start/);
    expect(output.priorUnchanged).toBe(true);
    expect(output.linked).toBe(true);
    expect(output.retired).toBe(true);
    expect(output.states.filter((state) => state === "fulfilled")).toHaveLength(
      1,
    );
    expect(output.states.filter((state) => state === "rejected")).toHaveLength(
      1,
    );
    expect(output.received).toEqual(["first answer"]);
  });

  it("serializes human input against Cancel and preserves one command winner", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-input-cancel-");
    const binary = createFakeOpenCode("stage-delay");

    const output = runScenario<InputCancelOutput>(
      "input-cancel",
      [repository, state, binary],
      providerEnvironment(binary, state),
    );

    expect(output.states).toEqual(["fulfilled", "rejected"]);
    expect(output.receivedCount).toBe(1);
    expect(output.beforeCleanupStatus).toBe("RUNNING");
  });

  it("rejects Cancel while a current lifecycle proposal owns STAGE attention", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-proposal-cancel-");
    const output = runScenario<ProposalCancelOutput>(
      "proposal-cancel",
      [repository, state],
    );

    expect(output.pendingError).toContain("proposal owns attention");
    expect(output.beforeDisposition).toBe(0);
    expect(output.finalStatus).toBe("CANCELLED");
  });

  it("rejects Cancel when the Run is already terminal", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-cancel-terminal-");

    const output = runScenario<CancelTerminalOutput>(
      "cancel-terminal",
      [repository, state],
    );

    expect(output.error).toMatch(/Run is not cancellable/);
    expect(output.finalStatus).toBe("COMPLETED");
  });

  it("makes Cancel win over a delayed provider finalization without lifecycle mutation", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-provider-cancel-");
    const binary = createFakeOpenCode("stage-complete-delay");

    const output = runScenario<ProviderCancelOutput>(
      "provider-cancel",
      [repository, state, binary],
      providerEnvironment(binary, state),
    );

    expect(output.cancelled).toBe("CANCELLED");
    expect(output.finalRun).toBe("CANCELLED");
    expect(output.finalWorkItem).toEqual({ stage: "R1", status: "ACTIVE" });
    expect(output.completions).toBe(0);
  });

  it("rejects lifecycle proposal decisions whose role does not match the owning Run", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-proposal-role-owner-");

    const output = runScenario<ProposalRoleOwnerOutput>(
      "proposal-role-owner",
      [repository, state],
    );

    expect(output.rejectError).toMatch(
      /proposal role must equal owning Run stage/,
    );
    expect(output.adoptError).toMatch(
      /proposal role must equal owning Run stage/,
    );
    expect(output.dispositions).toBe(0);
    expect(output.adoptionRequests).toBe(0);
    expect(output.stage).toBe("R1");
  });

  it("serializes proposal adoption against free-form input", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-adopt-input-");

    const output = runScenario<AdoptInputOutput>(
      "adopt-input",
      [repository, state],
    );

    expect(output.states).toEqual(["fulfilled", "rejected"]);
    expect(output.adoptionRequests).toBe(1);
    expect(output.dispositions).toEqual(["ADOPTED"]);
    expect(output.receivedCount).toBe(0);
    expect(output.content).toBe("accepted\n");
  });

  it("serializes sign-off against an upstream source mutation", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signoff-source-race-");

    const output = runScenario<SignoffSourceRaceOutput>(
      "signoff-source-race",
      [repository, state],
    );

    expect(output.states).toEqual(["fulfilled", "rejected"]);
    expect(output.finalWorkItem).toEqual({
      stage: "EXECUTION",
      status: "ACTIVE",
    });
    expect(output.sourceUnchanged).toBe(true);
  });

  it("serializes duplicate stale-authority reconciliation to one lifecycle return", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-authority-reconcile-race-");

    const output = runScenario<AuthorityReconcileRaceOutput>(
      "authority-reconcile-race",
      [repository, state],
    );

    expect(output.states).toEqual(["fulfilled", "rejected"]);
    expect(output.finalWorkItem).toEqual({
      stage: "PLAN",
      status: "ACTIVE",
      outcome: null,
    });
  });

  it("rejects pre-signoff Resume while a Run remains active", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-resume-active-run-");

    const output = runScenario<ResumeActiveRunOutput>(
      "resume-active-run",
      [repository, state],
    );

    expect(output.error).toMatch(/cannot resume while a Run is active/);
    expect(output.finalWorkItem).toEqual({
      stage: "PLAN",
      status: "BLOCKED",
    });
    expect(output.runStatus).toBe("RUNNING");
  });

  it("rejects Resume when approval currentness changes during admission", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-resume-currentness-race-");

    const output = runScenario<ResumeCurrentnessRaceOutput>(
      "resume-currentness-race",
      [repository, state],
    );

    expect(output.error).toMatch(/resume preconditions are not satisfied/);
    expect(output.finalWorkItem).toEqual({
      stage: "EXECUTION",
      status: "BLOCKED",
    });
    expect(output.taskState).toBe("BLOCKED");
  });

  it("keeps source inspection observational across external source drift", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-read-purity-");

    const output = runScenario<SourceReadPurityOutput>(
      "source-read-purity",
      [repository, state],
    );

    expect(output.inspectedChanged).toBe(true);
    expect(output.projectionUnchanged).toBe(true);
    expect(output.bytesUnchanged).toBe(true);
    expect(output.canonicalTitle).toBe("source read purity");
  });

  it("keeps lifecycle-artifact inspection from materializing changed repository bytes", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-artifact-read-purity-");

    const output = runScenario<ArtifactReadPurityOutput>(
      "artifact-read-purity",
      [repository, state],
    );

    expect(output).toEqual({
      staleArtifactExcluded: true,
      projectionUnchanged: true,
      artifactCountUnchanged: true,
      bytesUnchanged: true,
    });
  });
});
