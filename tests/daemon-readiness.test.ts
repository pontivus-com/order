import { scenarioRunner } from "./daemon-support.ts";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  createFakeOpenCode,
  createRepository,
  fixturePlan,
  providerEnvironment,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";
import type {
  ApprovalObservationOutput,
  CliGrammarOutput,
  ProspectiveClosureOutput,
  ProjectReadinessIsolationOutput,
  ReadinessHttpOutput,
  RoleAdmissionOutput,
  ReferenceRootsOutput,
  SignedCriterionOutput,
  SignedMembershipOutput,
  SignedProjectGuardOutput,
  StageSourceDriftOutput,
} from "./daemon-readiness-scenarios.ts";

registerDaemonCleanup();

const scenarioModule = join(process.cwd(), "tests", "daemon-readiness-scenarios.ts");

const runScenario = scenarioRunner<string>(scenarioModule);

describe("daemon control plane", () => {
  it("isolates sequential worker requests and restarts after a rejected scenario", async () => {
    type Probe = { pid: number; args: string[]; home: string; probe: string | null };
    const home = tempDir("order-worker-home-");
    const baseline = await runScenario<Probe>("worker-state");
    const changed = await runScenario<Probe>("worker-state", ["one"], { HOME: home, ORDER_TEST_PROBE: "only-one" });
    expect(changed).toEqual({ pid: baseline.pid, args: ["one"], home, probe: "only-one" });
    const before = await runScenario<CliGrammarOutput>("cli-grammar");
    expect(before.nonLoopbackRejected).toBe(true);
    expect(await runScenario<Probe>("worker-state")).toEqual(baseline);
    await expect(runScenario("invalid-worker-request", [], { HOME: home })).rejects.toThrow(
      "unknown daemon readiness scenario: invalid-worker-request",
    );
    const restarted = await runScenario<Probe>("worker-state");
    expect(restarted.pid).not.toBe(baseline.pid);
    expect(restarted).toEqual({ ...baseline, pid: restarted.pid });
    expect(await runScenario<CliGrammarOutput>("cli-grammar")).toEqual(before);
  });
  it("admits only authenticated canonical loopback readiness in the installed setup owner", async () => {
    const state = tempDir("order-installer-readiness-");
    const result = await runScenario<ReadinessHttpOutput>("readiness-http", [state, createRepository()]);
    expect(result.authenticated).toBe(true);
    expect(result.failures).toHaveLength(7);
    expect(result.failures.every((failure) => failure !== null)).toBe(true);
    expect(result.failures[0]).toContain("OPENCODE_ACCOUNT_REQUIRED");
    expect(result.report).toContain("could not be confirmed");
    expect(result.leaked).toBe(false);
  });

  it("observes only the exact prospective conformed closure without persisting an Approval", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-prospective-closure-");
    const output = await runScenario<ProspectiveClosureOutput>("prospective-closure", [repository, state]);
    expect(output.ids).toEqual(output.expected);
    expect(output.hasPlan).toBe(true);
    expect(output.same).toBe(true);
    expect(output.mismatch).toBe(true);
    expect(output.observational).toBe(true);
    expect(output.unavailableAfterApproval).toBe(true);
    expect(output.signedReadObservational).toBe(true);
  });

  it("observes exact Approval identity, immutable membership and successful final task aggregate", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-approval-observation-");
    const output = await runScenario<ApprovalObservationOutput>("approval-observation", [repository, state]);
    expect(output.current).toBe(output.approval);
    expect(output.history).toEqual([output.approval]);
    expect(output.roots).toBe(true);
    expect(output.returned).toBeNull();
    expect(output.missing).toBe(true);
    expect(output.final).toBe(output.approval);
    expect(output.terminal).toBe(output.approval);
    expect(output.retainedHistory).toEqual([output.approval]);
    expect(output.ambiguous).toBe(true);
  });

  it("returns stage settlement to R1 when the WorkItem source drifts during the provider turn", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-stage-source-drift-");
    const binary = createFakeOpenCode("stage-complete-delay");
    const original = readFileSync(binary, "utf8");
    const from = `      } else if (mode === "stage-empty-output" || mode === "stage-complete-delay") {
        output = '[{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]';
      }`;
    const to = `      } else if (mode === "stage-empty-output" || mode === "stage-complete-delay") {
        const bindingPath = join(own, "binding-id");
        const bindingId = existsSync(bindingPath) ? readFileSync(bindingPath, "utf8").trim() : "";
        output = JSON.stringify([{tag:"AGENT_MESSAGE_FINAL",text:"R1 research rationale for the source-drift fixture",evidence:[]},{tag:"STAGE_COMPLETED",completion:{stage:"R1",outcome:"CONFIRMED"},artifactRefIds:bindingId.length === 0 ? [] : [bindingId]}]);
      }`;
    if (!original.includes(from)) throw new Error("stage source-drift provider anchor changed");
    writeFileSync(binary, original.replace(from, to));

    const providerStarted = join(binary, "..", "provider-started");
    const providerRelease = join(binary, "..", "provider-release");
    const output = await runScenario<StageSourceDriftOutput>(
      "stage-source-drift",
      [repository, state, binary],
      providerEnvironment(binary, state),
    );
    expect(output.run.status).toBe("BLOCKED");
    // A source-identity drift returns the settled owner to R1 in ACTIVE state;
    // the bound provider completion is recorded before conformance refuses it.
    expect(output.workItem).toEqual({ stage: "R1", status: "ACTIVE" });
    expect(output.completed).toBe(1);
    expect(output.conformanceFailed).toBe(true);
  });

  it("resolves an exact signed task criterion observationally even after live authority drift", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signed-criterion-");
    const ref = "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW";
    const plan = fixturePlan.replace('"acceptanceRefs":[]', '"acceptanceRefs":["' + ref + '"]');
    const output = await runScenario<SignedCriterionOutput>("signed-criterion", [repository, state, ref, plan]);
    expect(output.length).toBe(1);
    expect(output.exact.repositoryPath).toBe("AGENTS.md");
    expect(output.exact).toEqual(output.member);
    expect(output.absent).toBe("NOT_FOUND");
    expect(output.unsigned).toBe("CURRENT_STATE_CONFLICT");
    expect(output.noWrites && output.historicalNoWrites && output.sameFull).toBe(true);
    expect(output.historical).toEqual([output.exact]);
  });

  it("rejects missing or injected signed closure membership without mutating observations", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signed-membership-");
    const output = await runScenario<SignedMembershipOutput>("signed-membership", [repository, state]);
    expect(output.missing.error).toContain("signed package hash");
    expect(output.injected.error).toContain("signed package hash");
    expect(output.foreign.error).toContain("Approval does not exist for WorkItem");
    expect(output.missing.observational && output.injected.observational && output.foreign.observational).toBe(true);
    expect(output.current).toBeNull();
    expect(output.unchanged && output.sameMembership).toBe(true);
    expect(output.stage).toBe("PLAN");
  });

  it("labels configured STAGE reference roots as read-only non-authoritative context", async () => {
    const repository = createRepository();
    const sourceMarkdown = `---
{
  "formatVersion": 1,
  "id": "work_11111111-1111-4111-8111-111111111111",
  "projectId": "fixture",
  "concernIds": [],
  "schemaId": "change-v1"
}
---
# reference roots

## Requested outcome

## Current context

## Constraints/non-goals

## Evidence/references
`;
    const output = (await runScenario<ReferenceRootsOutput>("stage-reference-roots", [
      repository,
      sourceMarkdown,
    ])).prompt;

    expect(output).toContain("Configured external reference roots (read-only, non-authoritative):");
    expect(output).toContain("/home/test/reference");
    expect(output).toContain("They are not project authority");
  });

  it("accepts only the fixed CLI grammar and loopback bind grammar", async () => {
    const output = await runScenario<CliGrammarOutput>("cli-grammar");

    expect(output.invalid).toBe(2);
    expect(output.incomplete).toBe(2);
    expect(output.stderr).toHaveLength(2);
    expect(output.ipv4).toMatchObject({ hostname: "127.0.0.1", port: 7347 });
    expect(output.ipv6).toMatchObject({ hostname: "::1", port: 7347 });
    expect(output.nonLoopbackRejected).toBe(true);
  });

  it("S-UAT-04 unavailable Project A does not block B", async () => {
    const repositoryA = createRepository("project-a");
    const repositoryB = createRepository("project-b");
    const state = tempDir("order-daemon-project-readiness-isolation-");
    const binary = createFakeOpenCode();
    const output = await runScenario<ProjectReadinessIsolationOutput>(
      "project-readiness-isolation",
      [repositoryA, repositoryB, state],
      providerEnvironment(binary, state),
    );

    expect(output.aModel).toBe("fixture-model-unavailable");
    expect(output.bModel).toBe("glm-5.3-flash-free");
    expect(output.aStageFailure).toContain("PROJECT_MODEL_UNAVAILABLE");
    expect(output.bStageFailure).toBeNull();
    expect(output.bAdmittedWithoutA).toBe(true);
    expect(output.aAbsentFromRegistry).toBe(true);
    expect(output.bRoots).toEqual([repositoryB]);
  });

  it("IA37 signed-work guards isolate active and held QA and idle execution to Project A", async () => {
    const repositoryA = createRepository("project-a");
    const repositoryB = createRepository("project-b");
    const state = tempDir("order-daemon-signed-project-guards-");
    const { rows } = await runScenario<SignedProjectGuardOutput>(
      "signed-project-guards", [repositoryA, repositoryB, state],
    );
    expect(rows.map(({ stage, status }) => [stage, status])).toEqual([
      ["AWAITING_ACCEPTANCE", "ACTIVE"],
      ["AWAITING_ACCEPTANCE", "BLOCKED"],
      ["EXECUTION", "ACTIVE"],
    ]);
    for (const row of rows) {
      expect(row.refused).toEqual([true, true, true, true]);
      expect(row.aUnchanged).toBe(true);
      expect(row.bSourceUpdated && row.bTitleUpdated && row.bArchiveRoundTrip).toBe(true);
      expect(row.configUnchanged).toBe(true);
    }
  });

  it("S-UAT-04 selected Research model works despite an unrelated Reviewer failure", async () => {
    const repository = createRepository("project-a");
    const state = tempDir("order-daemon-role-admission-");
    const binary = createFakeOpenCode();
    const output = await runScenario<RoleAdmissionOutput>(
      "project-role-admission",
      [repository, state],
      providerEnvironment(binary, state),
    );
    expect(output.researchModel).toBe("glm-5.3-flash-free");
    expect(output.reviewerModel).toBe("fixture-model-unavailable");
    expect(output.reviewerModelInvalid).toBe(true);
    expect(output.researchAdmitted).toBe(true);
  });
});
