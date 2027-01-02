import { expect, test } from "bun:test";
import { nextSignedRunSettlement, nextSignedTaskState, type SignedRunTransitionCause, type SignedTaskTransitionCause } from "../src/core/execution.ts";
import type { ExecutionTaskState, Run, RunTerminalClassification } from "../src/core/contracts.ts";

const taskCases: readonly [ExecutionTaskState, SignedTaskTransitionCause, ExecutionTaskState][] = [
  ["TODO", { tag: "ADMIT" }, "RUNNING"], ["CANDIDATE_DONE", { tag: "QA_ADMIT" }, "RUNNING"],
  ["RUNNING", { tag: "NO_OP" }, "ALREADY_SATISFIED"], ["RUNNING", { tag: "CANDIDATE_COMPLETE" }, "CANDIDATE_DONE"],
  ["RUNNING", { tag: "REPAIRABLE_FAILURE" }, "RUNNING"], ["RUNNING", { tag: "BLOCK" }, "BLOCKED"],
  ["BLOCKED", { tag: "RESUME", successorRun: false }, "TODO"], ["BLOCKED", { tag: "RESUME", successorRun: true }, "RUNNING"],
];
const runCases: readonly [Run["role"], SignedRunTransitionCause, Run["status"], RunTerminalClassification | null][] = [
  ["BUILDER", { tag: "BUILDER_CANDIDATE" }, "COMPLETED", null],
  ["BUILDER", { tag: "NO_OP" }, "COMPLETED", "ALREADY_SATISFIED"],
  ["REVIEWER", { tag: "CANDIDATE_COMPLETE" }, "COMPLETED", "CANDIDATE_DONE"],
  ["REVIEWER", { tag: "PROOF_BLOCK" }, "BLOCKED", "PRECONDITION_FAILED"],
  ["BUILDER", { tag: "OPERATIONAL_FAILURE", classification: "PROVIDER_FAILURE" }, "FAILED", "PROVIDER_FAILURE"],
  ["REVIEWER", { tag: "INTERRUPTED" }, "FAILED", "COORDINATOR_INTERRUPTED"],
  ["BUILDER", { tag: "CANCEL" }, "CANCELLED", null],
];

test("WF-J06 signed Run and task transition causes preserve exact states", () => {
  for (const [state, cause, expected] of taskCases) expect(nextSignedTaskState(state, cause)).toBe(expected);
  for (const [role, cause, status, terminalClassification] of runCases)
    expect(nextSignedRunSettlement({ role, status: "RUNNING" }, cause)).toEqual({ status, terminalClassification });
  expect(() => nextSignedTaskState("RUNNING", { tag: "ADMIT" })).toThrow();
  expect(() => nextSignedTaskState("CANDIDATE_DONE", { tag: "BLOCK" })).toThrow();
  expect(() => nextSignedRunSettlement({ role: "REVIEWER", status: "RUNNING" }, { tag: "NO_OP" })).toThrow();
  expect(() => nextSignedRunSettlement({ role: "BUILDER", status: "COMPLETED" }, { tag: "CANCEL" })).toThrow();
});
