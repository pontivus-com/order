import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

import { NestedQaEvidenceSchema, type NestedQaEvidenceOutput } from "./daemon-native-qa-contract.ts";
import {
  createRepository,
  createFakeOpenCode,
  providerEnvironment,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";

registerDaemonCleanup();

const scenarioModule = "tests/daemon-native-qa-scenarios.ts";

/** Launch one Bun-only scenario child. The child owns every runtime effect and
 * prints canonical facts as JSON; this Node host keeps the case identities and
 * all assertions. */
const runScenario = (
  name: string,
  args: readonly string[],
  environment: Record<string, string> = providerEnvironment(createFakeOpenCode("fix"), args[1]!),
): NestedQaEvidenceOutput => {
  const result = spawnSync("bun", [scenarioModule, name, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, ...environment },
  });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  const value: unknown = JSON.parse(result.stdout.trim());
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("daemon native QA scenario did not return a canonical fact object");
  }
  return NestedQaEvidenceSchema.parse(value);
};

describe("native QA assessment evidence", () => {
  it("EV-T05 distinguishes infrastructure evidence-read faults from absence or wrong digest", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-ev-t05-native-qa-");
    const output = runScenario("nested-review-evidence", [repository, state]);
    expect(output.badRejected).toBe(true);
    expect(output.missingRejected).toBe(true);
    expect(output.unchanged).toBe(true);
    expect(output.hashFailure).toContain("hash does not match");
    expect(output.missingFailure).toContain("referenced evidence does not exist");
    expect(output.hashFailure).not.toBe(output.missingFailure);
    expect(output.refs).toEqual([output.evidence]);
  });

  it("validates nested review evidence before persistence and authorizes its exact persisted Run read", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-qa-evidence-");
    const output = runScenario(
      "nested-review-evidence",
      [repository, state],
    );
    expect(output).toMatchObject({badRejected:true,missingRejected:true,unchanged:true,read:"independent evidence",unsupportedRejected:true,malformedRejected:true,nestedRendered:true});
    expect(output.refs).toEqual([output.evidence]);
    expect(output.hashFailure).toContain("hash does not match");
    expect(output.hashFailure).toContain("qa/assessment.txt");
    expect(output.missingFailure).toContain("referenced evidence does not exist");
    expect(output.missingFailure).toContain("qa/assessment.txt");
  });
});
