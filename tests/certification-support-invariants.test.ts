// Focused invariants for certification support contracts whose rejection and
// declaration branches are not reached by the provider/drive happy paths in
// run-stage-certification.ts or productive-certification.test.ts.
import { describe, expect, it } from "vitest";
import {
  peakObservedExecutionTasks,
  selectDrivePromptObservation,
  type ExecutionInterval,
} from "./drive-scenario-contract.ts";
import { qualificationVariants } from "./packaged-candidate.ts";

const at = (second: number): string =>
  `2026-01-01T00:00:${String(second).padStart(2, "0")}.000Z`;

const runId = (ordinal: number): string =>
  `run_00000000-0000-4000-8000-${String(ordinal).padStart(12, "0")}`;
const taskId = (ordinal: number): string =>
  `task_22222222-2222-4222-8222-${String(ordinal).padStart(12, "0")}`;
const workItemId = "work_11111111-1111-4111-8111-111111111111";

const interval = (
  ordinal: number,
  start: number,
  end: number,
): ExecutionInterval => ({
  runId: runId(ordinal),
  workItemId,
  taskId: taskId(ordinal),
  providerSessionId: "session-" + ordinal,
  startedAt: at(start),
  endedAt: at(end),
});

describe("matched capacity observation contract", () => {
  it("measures serial overlap as one in-flight task", () => {
    expect(
      peakObservedExecutionTasks([
        interval(1, 0, 10),
        interval(2, 10, 20),
        interval(3, 20, 30),
        interval(4, 30, 40),
      ]),
    ).toBe(1);
  });

  it("measures four overlapping tasks as four in-flight tasks", () => {
    expect(
      peakObservedExecutionTasks([
        interval(1, 0, 40),
        interval(2, 0, 40),
        interval(3, 0, 40),
        interval(4, 0, 40),
      ]),
    ).toBe(4);
  });

  it("refuses duplicate-run and inverted-interval evidence", () => {
    const duplicate = interval(1, 0, 10);
    expect(() =>
      peakObservedExecutionTasks([duplicate, { ...duplicate, taskId: taskId(2) }])
    ).toThrow("Invalid or conflicting execution interval");
    expect(() => peakObservedExecutionTasks([interval(1, 10, 0)])).toThrow(
      "Invalid or conflicting execution interval",
    );
  });
});

describe("independent drive prompt observation contract", () => {
  const promptSha256 = "sha256:" + "a".repeat(64);
  const contextSha256 = "sha256:" + "b".repeat(64);
  const model = { providerID: "opencode", id: "glm-5.3-flash-free" };
  const observation = {
    kind: "request" as const,
    requestId: "request_1",
    index: 0,
    receivedModel: model,
    promptSha256,
    contextSha256,
    requestStartedAt: at(0),
    requestSettledAt: at(5),
  };

  it("selects the unique matching initial prompt with its exact model", () => {
    const selected = selectDrivePromptObservation(
      [{ kind: "settlement" }, observation],
      promptSha256,
      model,
    );
    expect(selected).toEqual(observation);
  });

  it("refuses missing or ambiguous initial prompt observations", () => {
    expect(() => selectDrivePromptObservation([], promptSha256, model)).toThrow(
      "Missing or ambiguous independently observed initial provider request",
    );
    expect(() =>
      selectDrivePromptObservation(
        [observation, { ...observation, requestId: "request_2" }],
        promptSha256,
        model,
      ),
    ).toThrow("Missing or ambiguous independently observed initial provider request");
  });

  it("refuses a wrong prompt hash or a wrong observed model", () => {
    expect(() =>
      selectDrivePromptObservation(
        [observation],
        "sha256:" + "c".repeat(64),
        model,
      ),
    ).toThrow("Missing or ambiguous independently observed initial provider request");
    expect(() =>
      selectDrivePromptObservation([observation], promptSha256, {
        providerID: "opencode",
        id: "other-model",
      }),
    ).toThrow("Observed provider request model or interval does not match");
  });

  it("refuses an observation whose interval is inverted", () => {
    expect(() =>
      selectDrivePromptObservation(
        [
          {
            ...observation,
            requestStartedAt: at(5),
            requestSettledAt: at(0),
          },
        ],
        promptSha256,
        model,
      ),
    ).toThrow("Observed provider request model or interval does not match");
  });
});

describe("packaged qualification variant declaration", () => {
  it("declares the exact canonical qualification variant order", () => {
    expect(qualificationVariants).toEqual(["S4", "S1", "A1"]);
  });
});
