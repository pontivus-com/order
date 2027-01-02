import { expect, test } from "bun:test";
import { RunEventSchema, type RunEventPayload, RunSchema, WorkItemSchema } from "../src/core/contracts.ts";
import { selectAdmittedResumeCommand } from "../src/core/stage-admission.ts";

const time = "2026-12-16T00:00:00.000Z", hash = "sha256:" + "0".repeat(64);
const workItem = WorkItemSchema.parse({
  id: "work_00000000-0000-4000-8000-000000000001", projectId: "fixture", repositoryRoot: "/tmp/resume-projection", title: "Held request", origin: "CREATED", schemaId: "change-v3",
  sourceRevisionId: "artifact_00000000-0000-4000-8000-000000000081",
  derivedFromWorkItemId: null, stage: "R1", status: "BLOCKED", outcome: null, concernIds: [], archived: false, createdAt: time,
});
const running = RunSchema.parse({
  id: "run_00000000-0000-4000-8000-000000000001", workItemId: workItem.id, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
  status: "RUNNING", attempt: 1, baselineCommit: "0".repeat(40), contextHash: hash, providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: null,
});
const waiting = RunSchema.parse({ ...running, status: "WAITING_FOR_INPUT" });
const terminal = RunSchema.parse({ ...running, status: "CANCELLED", endedAt: time });
const other = RunSchema.parse({ ...running, id: "run_00000000-0000-4000-8000-000000000002", stage: "R2", attempt: 2 });
const event = (payload: RunEventPayload, sequence: number, runId = running.id) => RunEventSchema.parse({
  id: "event_00000000-0000-4000-8000-" + String(sequence).padStart(12, "0"), runId, sequence, occurredAt: time, event: payload,
});
const start = event({ tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: "event_00000000-0000-4000-8000-000000000001", initialEntry: true }, 1);
const final = event({ tag: "AGENT_MESSAGE_FINAL", text: "Ready for further input.", evidence: [] }, 2);
const question = event({ tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which requirement applies?" }, 2);
const linkedHold = event({ tag: "STAGE_CONTINUATION_HELD", operation: { tag: "LINKED", predecessorRunId: running.id, predecessorEventId: final.id }, classification: "PRECONDITION_FAILED", detail: "Required preparation unavailable", evidence: [] }, 3);
const linked = [start, final, linkedHold], required = [start, question, linkedHold];
const outcome = event({ tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } }, 3);
const decision = event({ tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: { tag: "ACCEPT", outcomeEventId: outcome.id, target: { tag: "ARTIFACT", artifactRefId: "artifact_00000000-0000-4000-8000-000000000001" } } }, 4);
const acceptHold = event({ tag: "STAGE_CONTINUATION_HELD", operation: { tag: "ACCEPT", decisionEventId: decision.id }, classification: "PRECONDITION_FAILED", detail: "Required preparation unavailable", evidence: [] }, 5);
const accepted = [start, final, outcome, decision, acceptHold];
const entry = event({ tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: start.id, from: "R1", to: "R1", cause: { tag: "SOURCE_CHANGED", priorSourceRevisionId:"artifact_00000000-0000-4000-8000-000000000082", sourceRevisionId:"artifact_00000000-0000-4000-8000-000000000081", saveRequestEventId: null } }, 2);
const entryHold = event({ tag: "STAGE_CONTINUATION_HELD", operation: { tag: "ENTRY", entryEventId: entry.id }, classification: "PRECONDITION_FAILED", detail: "Required preparation unavailable", evidence: [] }, 3);
const unconsumed = [start, entry, entryHold];
const foreign = [start, final, event(linkedHold.event, 3, other.id)];
const stale = [start, final, event({ tag: "STAGE_CONTINUATION_HELD", operation: { tag: "LINKED", predecessorRunId: running.id, predecessorEventId: start.id }, classification: "PRECONDITION_FAILED", detail: "Required preparation unavailable", evidence: [] }, 3)];
const ambiguous = [...linked, event(linkedHold.event, 4)];
const resumed = [...linked, event({ tag: "STAGE_CONTINUATION_RESUMED", holdEventId: linkedHold.id }, 4)];

// Projection evidence only: native Resume separately re-proves prerequisite resolution and physical drainage.
test("LC-H08 Resume projection preserves held-predecessor recovery", () => {
  for (const [run, events] of [[running, linked], [waiting, required], [running, accepted], [terminal, unconsumed]] as const) {
    const input = { workItem, runs: [run], events }, before = structuredClone(input);
    expect(selectAdmittedResumeCommand(input)).toEqual({});
    expect(input).toEqual(before);
  }
  for (const events of [foreign, resumed, [start, final]]) expect(selectAdmittedResumeCommand({ workItem, runs: [running], events })).toBeNull();
  for (const events of [stale, ambiguous]) expect(() => selectAdmittedResumeCommand({ workItem, runs: [running], events })).toThrow(TypeError);
  expect(selectAdmittedResumeCommand({ workItem, runs: [running, other], events: linked })).toBeNull();
  expect(selectAdmittedResumeCommand({ workItem, runs: [terminal], events: [start, final] })).toEqual({});
  expect(selectAdmittedResumeCommand({ workItem: { ...workItem, status: "ACTIVE" }, runs: [running], events: linked })).toBeNull();
  for (const stage of ["EXECUTION", "AWAITING_ACCEPTANCE"] as const) expect(selectAdmittedResumeCommand({ workItem: { ...workItem, stage }, runs: [], events: [] })).toBeNull();
});
