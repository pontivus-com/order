import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  createFakeOpenCode,
  createRepository,
  fixturePlan,
  providerEnvironment,
  runGit,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";
import type {
  ApprovalIdentityOutput,
  DefectiveR3Output,
  RootPolicyOutput,
  SignoffErrorOutput,
  StageCompletionOutput,
  TaskAdmissionOutput,
} from "./daemon-task-contract-scenarios.ts";

registerDaemonCleanup();

const scenarioModule = "tests/daemon-task-contract-scenarios.ts";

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
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  const value: unknown = JSON.parse(result.stdout.trim());
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("daemon task contract scenario did not return a canonical fact object");
  }
  return value as T;
};

/** A completing STAGE turn now requires one non-blank final-message rationale
 * in the same provider batch. The fixture provider emits a bare STAGE_COMPLETED;
 * add the exact admitted rationale without changing any completion payload. */
const withCompletionRationale = (
  binary: string,
  completion: string,
): string => {
  const source = readFileSync(binary, "utf8");
  const anchor = `output = JSON.stringify([{
          tag: "STAGE_COMPLETED",
          completion: ${completion},`;
  const replacement = `output = JSON.stringify([{
          tag: "AGENT_MESSAGE_FINAL",
          text: "stage completion prepared for the exact admitted turn",
          evidence: [],
        }, {
          tag: "STAGE_COMPLETED",
          completion: ${completion},`;
  if (source.split(anchor).length !== 2) {
    throw new Error("stage completion rationale provider anchor changed");
  }
  writeFileSync(binary, source.replace(anchor, () => replacement));
  return binary;
};

describe("daemon control plane", () => {
  it.each(["bare", "reversed", "wrong-context", "duplicate", "return"] as const)(
    "does not admit sign-off from defective R3 completion evidence: %s", fault => {
      const repository = createRepository();
      const state = tempDir("order-daemon-exact-r3-");
      const output = runScenario<DefectiveR3Output>(
        "defective-r3-signoff",
        [repository, state, fault],
      );
      expect(output.error).toMatch(/conformance is missing or stale|no conformed R3 root/);
      expect(output.stage).toBe("AWAITING_SIGNOFF");
      expect(output.history).toBe(0);
    });

  it("rejects sign-off when a signed task omits a concern-required gate", () => {
    const repository = createRepository();
    writeFileSync(
      join(repository, "docs", "plan.md"),
      fixturePlan.replace('"gateIds":["test"]', '"gateIds":[]'),
    );
    runGit(repository, "add", "docs/plan.md");
    runGit(repository, "commit", "--amend", "--no-edit");

    const state = tempDir("order-daemon-missing-concern-gate-");
    const output = runScenario<SignoffErrorOutput>(
      "missing-concern-gate",
      [repository, state],
    );

    expect(output.error).toBe("signed task omits concern-required gate: test");
  });

  it("rejects WorkItems whose project is not one of the exact configured targets", () => {
    const repository = createRepository();
    const allowed = createRepository("allowed");
    const state = tempDir("order-daemon-root-policy-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = runScenario<RootPolicyOutput>("root-policy", [allowed, state]);

    expect(output).toEqual({ rejected: true, count: 0 });
    expect(repository).not.toBe(allowed);
  });

  it("applies current-v2 task admission in the daemon task-validation owner without changing v1", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-v2-task-admission-");
    const output = runScenario<TaskAdmissionOutput>(
      "v2-task-admission",
      [repository],
    );

    expect(output.v2Error).toMatch(/at least one signed task/);
    expect(output.v1Error).toBeNull();
  });

  it("normalizes approval identity before daemon persistence", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-approval-identity-");
    const output = runScenario<ApprovalIdentityOutput>(
      "normalized-approval-identity",
      [repository, state, "  Human Operator  "],
    );

    expect(output.approvedBy).toBe("Human Operator");
  });

  it("rejects whitespace-only approval identity at daemon ingress before persistence", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-approval-identity-blank-");
    const output = runScenario<SignoffErrorOutput>(
      "blank-approval-identity",
      [repository, state, "   "],
    );

    expect(output.error).toMatch(/approvedBy must be non-empty/);
  });

  it("rejects a vacuous current-v2 task block at sign-off package ingress", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-v2-signoff-task-admission-");
    const output = runScenario<SignoffErrorOutput>(
      "vacuous-v2-signoff",
      [repository, state, "human"],
    );

    expect(output.error).toMatch(/at least one signed task/);
  });

  it("blocks current-v2 PLAN completion when the signed task block is vacuous", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-plan-v2-task-validation-");
    const binary = withCompletionRationale(
      createFakeOpenCode("stage-plan-complete"),
      '{ stage: "PLAN", outcome: "ACCEPTED" }',
    );

    const output = runScenario<StageCompletionOutput>(
      "vacuous-v2-plan",
      [repository, state, binary],
      providerEnvironment(binary, state),
    );

    expect(output.runStatus).toBe("BLOCKED");
    expect(output.stage).toBe("PLAN");
    expect(output.failures.some((failure) =>
      /at least one signed task/.test(failure)
    )).toBe(true);
  });

  it("blocks R3 READY_FOR_SIGNOFF when signed task definitions are mechanically invalid", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-r3-task-validation-");
    const binary = withCompletionRationale(
      createFakeOpenCode("stage-r3-ready"),
      '{ stage: "R3", outcome: "READY_FOR_SIGNOFF" }',
    );

    const output = runScenario<StageCompletionOutput>(
      "invalid-v2-r3",
      [repository, state, binary],
      providerEnvironment(binary, state),
    );

    expect(output.runStatus).toBe("BLOCKED");
    // Canonical upstream return: a proved defective signed task block returns
    // ownership to its owning stage (PLAN); R3 does not claim the defect.
    expect(output.stage).toBe("PLAN");
    expect(output.failures.some((failure) =>
      /at least one signed task/.test(failure)
    )).toBe(true);
  });
});
