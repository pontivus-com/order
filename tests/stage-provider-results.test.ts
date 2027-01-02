import { expect, test } from "bun:test";
import { RunEventSchema, type RunEventPayload, RunSchema } from "../src/core/contracts.ts";
import { stageRunInteraction, validateStageProviderTurn } from "../src/core/stage-admission.ts";

const run = RunSchema.parse({
  id: "run_00000000-0000-4000-8000-000000000001", workItemId: "work_00000000-0000-4000-8000-000000000001",
  executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
  status: "RUNNING", attempt: 1, baselineCommit: "0".repeat(40), contextHash: "sha256:" + "1".repeat(64),
  providerSessionId: null, terminalClassification: null, startedAt: "2026-12-16T00:00:00.000Z", endedAt: null,
});
const event = (payload: RunEventPayload, sequence: number) => RunEventSchema.parse({
  id: "event_00000000-0000-4000-8000-" + String(sequence).padStart(12, "0"),
  runId: run.id, sequence, occurredAt: "2026-12-16T00:00:00.000Z", event: payload,
});
const prior = [event({
  tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: run.contextHash,
  entryEventId: "event_00000000-0000-4000-8000-000000000001", initialEntry: true,
}, 1)];
const telemetry: readonly Exclude<RunEventPayload,{tag:"ARTIFACT_PROPOSAL_CREATED"}>[] = [
  { tag: "PROVIDER_DIAGNOSTICS_RECORDED", evidence: [] },
  { tag: "AGENT_ACTIVITY_RECORDED", category: "READING", summary: "Reading supplied material", resource: null },
  { tag: "OBSERVATION_RECORDED", title: "Observed", detail: "Material inspected", evidence: [] },
];

test("LC-B01 telemetry alone cannot open or advance a stage", () => {
  const before = structuredClone({ run, prior });
  const invalid: readonly (typeof telemetry)[] = [[], ...telemetry.map(payload => [payload]), telemetry, [{ tag: "AGENT_MESSAGE_FINAL", text: " \n\t", evidence: [] }]];
  for (const payloads of invalid) {
    expect(() => validateStageProviderTurn(run, prior, payloads), JSON.stringify(payloads)).toThrow(TypeError);
    const history = [...prior, ...payloads.map((payload, index) => event(payload, index + 2))];
    expect(stageRunInteraction(run, history)).toEqual({ tag: "PROCESSING" });
  }
  const final: RunEventPayload = { tag: "AGENT_MESSAGE_FINAL", text: "The material is ready for discussion.", evidence: [] };
  expect(() => validateStageProviderTurn(run, prior, [final])).not.toThrow();
  const history = [...prior, event(final, 2)];
  expect(stageRunInteraction(run, history)).toEqual({ tag: "OPEN" });
  expect({ stage: run.stage, status: run.status }).toEqual({ stage: "R1", status: "RUNNING" });
  expect({ run, prior }).toEqual(before);
});
