import { expect, test } from "bun:test";
import { StageCompletionSchema, type ArtifactRef, type Run, type RunEvent, type StageCompletion, type WorkItem } from "../src/core/contracts.ts";
import { transitionWorkItem } from "../src/core/lifecycle.ts";
import { stageDecisionIsAdmitted, stageReturnIsAdmitted, type StageDecisionInput } from "../src/core/stage-admission.ts";
import { prospectiveR1CompletionsForSchema } from "../src/core/work-item-source.ts";

const workId = "work_00000000-0000-4000-8000-000000000001";
const runId = "run_00000000-0000-4000-8000-000000000001";
const artifactId = "artifact_00000000-0000-4000-8000-000000000001";
const startId = "event_00000000-0000-4000-8000-000000000001";
const outcomeId = "event_00000000-0000-4000-8000-000000000002";
const finalId = "event_00000000-0000-4000-8000-000000000003";
const hash = `sha256:${"a".repeat(64)}`;
const time = "2026-12-16T00:00:00.000Z";
const r1Outcomes = ["CONFIRMED", "DISPROVEN", "DUPLICATE", "ALREADY_SATISFIED", "INVESTIGATION_COMPLETE", "AUDIT_COMPLETE"] as const;
const reached = ["R1", "R2", "DESIGN", "PLAN", "R3"] as const;

const work = (stage: WorkItem["stage"], schemaId: WorkItem["schemaId"] = "change-v2"): WorkItem => ({
  id: workId, projectId: "project", repositoryRoot: "/tmp/order-project", title: "Targeted lifecycle", origin: "operator",
  schemaId, sourcePath: `docs/order/work-items/${workId}/work-request.md`, sourceSha256: hash, derivedFromWorkItemId: null,
  stage, status: stage === "COMPLETE" ? "COMPLETE" : "ACTIVE", outcome: stage === "COMPLETE" ? "CANDIDATE_DONE" : null,
  concernIds: [], archived: false, createdAt: time,
});

const facts = (schemaId: WorkItem["schemaId"], completion: StageCompletion): StageDecisionInput => {
  const workItem = work(completion.stage, schemaId);
  const run: Run = {
    id: runId, workItemId: workId, executionTaskId: null, stage: completion.stage, mode: "INTERACTIVE", role: "STAGE",
    triggerEventId: null, status: "RUNNING", attempt: 1, baselineCommit: "a".repeat(40), contextHash: hash,
    providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: null,
  };
  const artifact: ArtifactRef = {
    id: artifactId, workItemId: workId, repositoryPath: "docs/stage.md", role: completion.stage,
    authorityLayer: null, sha256: hash, gitCommit: null,
  };
  const events: RunEvent[] = [
    { id: startId, runId, sequence: 1, occurredAt: time, event: { tag: "STAGE_STARTED", stage: completion.stage, mode: "INTERACTIVE", contextHash: hash, entryEventId: startId, initialEntry: true } },
    { id: outcomeId, runId, sequence: 2, occurredAt: time, event: { tag: "STAGE_OUTCOME_PROPOSED", completion } },
    { id: finalId, runId, sequence: 3, occurredAt: time, event: { tag: "AGENT_MESSAGE_FINAL", text: "Review this outcome.", evidence: [] } },
  ];
  return { workItem, run, runs: [run], events, artifacts: [artifact], currentArtifactRefId: artifactId, completion,
    expectedRunEventSequence: 3, draftInput: { workItemId: workId, stage: completion.stage, runs: [run], events }, reachedStages: reached };
};

type CompletionKey<C extends StageCompletion = StageCompletion> = C extends StageCompletion ? `${C["stage"]}:${C["outcome"]}` : never;
type CompletionCase = readonly [string, StageCompletion, WorkItem["stage"], WorkItem["status"], WorkItem["outcome"], WorkItem["schemaId"]?];
const completions = {
  "R1:CONFIRMED": ["LC-C01 R1 CONFIRMED has its admitted destination", { stage: "R1", outcome: "CONFIRMED" }, "R2", "ACTIVE", null],
  "R1:DISPROVEN": ["LC-C02 R1 DISPROVEN has its admitted destination", { stage: "R1", outcome: "DISPROVEN" }, "COMPLETE", "COMPLETE", "DISPROVEN"],
  "R1:DUPLICATE": ["LC-C03 R1 DUPLICATE has its admitted destination", { stage: "R1", outcome: "DUPLICATE" }, "COMPLETE", "COMPLETE", "DUPLICATE"],
  "R1:ALREADY_SATISFIED": ["LC-C04 R1 ALREADY_SATISFIED has its admitted destination", { stage: "R1", outcome: "ALREADY_SATISFIED" }, "COMPLETE", "COMPLETE", "ALREADY_SATISFIED"],
  "R1:INVESTIGATION_COMPLETE": ["LC-C05 R1 INVESTIGATION_COMPLETE has its admitted destination", { stage: "R1", outcome: "INVESTIGATION_COMPLETE" }, "COMPLETE", "COMPLETE", "INVESTIGATION_COMPLETE", "investigation-v2"],
  "R1:AUDIT_COMPLETE": ["LC-C06 R1 AUDIT_COMPLETE has its admitted destination", { stage: "R1", outcome: "AUDIT_COMPLETE" }, "COMPLETE", "COMPLETE", "AUDIT_COMPLETE", "audit-v2"],
  "R2:ACCEPTED": ["LC-C07 R2 ACCEPTED has its admitted destination", { stage: "R2", outcome: "ACCEPTED" }, "DESIGN", "ACTIVE", null],
  "DESIGN:ACCEPTED": ["LC-C08 DESIGN ACCEPTED has its admitted destination", { stage: "DESIGN", outcome: "ACCEPTED" }, "PLAN", "ACTIVE", null],
  "PLAN:ACCEPTED": ["LC-C09 PLAN ACCEPTED has its admitted destination", { stage: "PLAN", outcome: "ACCEPTED" }, "R3", "ACTIVE", null],
  "R3:READY_FOR_SIGNOFF": ["LC-C10 R3 READY_FOR_SIGNOFF has its admitted destination", { stage: "R3", outcome: "READY_FOR_SIGNOFF" }, "AWAITING_SIGNOFF", "ACTIVE", null],
  "R3:RETURN_TO_RESEARCH": ["LC-C11 R3 RETURN_TO_RESEARCH has its admitted destination", { stage: "R3", outcome: "RETURN_TO_RESEARCH" }, "R1", "ACTIVE", null],
  "R3:RETURN_TO_REQUIREMENTS": ["LC-C12 R3 RETURN_TO_REQUIREMENTS has its admitted destination", { stage: "R3", outcome: "RETURN_TO_REQUIREMENTS" }, "R2", "ACTIVE", null],
  "R3:RETURN_TO_DESIGN": ["LC-C13 R3 RETURN_TO_DESIGN has its admitted destination", { stage: "R3", outcome: "RETURN_TO_DESIGN" }, "DESIGN", "ACTIVE", null],
  "R3:RETURN_TO_PLAN": ["LC-C14 R3 RETURN_TO_PLAN has its admitted destination", { stage: "R3", outcome: "RETURN_TO_PLAN" }, "PLAN", "ACTIVE", null],
} satisfies Record<CompletionKey, CompletionCase>;

const completionCases: readonly CompletionCase[] = Object.values(completions);
for (const [title, completion, stage, status, outcome, schemaId = "change-v2"] of completionCases) test(title, () => {
  const input = work(completion.stage, schemaId);
  const before = structuredClone(input);
  expect(transitionWorkItem(input, { tag: "STAGE_COMPLETED", completion }, r1Outcomes)).toEqual({ stage, status, outcome });
  expect(input).toEqual(before);
});

test("LC-K01 current Change and Defect accept only CONFIRMED", () => {
  for (const schema of ["change-v1", "change-v2", "defect-v1", "defect-v2"] as const) {
    expect(prospectiveR1CompletionsForSchema(schema)).toEqual(["CONFIRMED"]);
    for (const outcome of r1Outcomes) {
      const input = facts(schema, { stage: "R1", outcome });
      const before = structuredClone(input);
      expect(stageDecisionIsAdmitted(input, { tag: "ACCEPT", outcomeEventId: outcomeId, target: { tag: "ARTIFACT", artifactRefId: artifactId } })).toBe(outcome === "CONFIRMED");
      expect(StageCompletionSchema.parse({ stage: "R1", outcome })).toEqual({ stage: "R1", outcome });
      expect(input).toEqual(before);
    }
  }
});

test("LC-K02 Investigation and Audit keep their exact terminal sets", () => {
  const policies = [
    [["investigation-v1", "investigation-v2"], ["INVESTIGATION_COMPLETE", "DUPLICATE", "ALREADY_SATISFIED"]],
    [["audit-v1", "audit-v2"], ["AUDIT_COMPLETE", "DUPLICATE", "ALREADY_SATISFIED"]],
  ] as const;
  for (const [schemas, expected] of policies) for (const schema of schemas) {
    expect(prospectiveR1CompletionsForSchema(schema)).toEqual(expected);
    for (const outcome of r1Outcomes) {
      const input = facts(schema, { stage: "R1", outcome });
      const before = structuredClone(input);
      expect(stageDecisionIsAdmitted(input, { tag: "ACCEPT", outcomeEventId: outcomeId, target: { tag: "ARTIFACT", artifactRefId: artifactId } })).toBe((expected as readonly string[]).includes(outcome));
      expect(input).toEqual(before);
    }
  }
});

test("LC-K03 absent or excluding R1 allowance refuses completion", () => {
  const input = work("R1");
  const before = structuredClone(input);
  for (const allowance of [null, ["DUPLICATE"]] as const) {
    expect(() => transitionWorkItem(input, { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" } }, allowance)).toThrow();
    expect(input).toEqual(before);
  }
});

test("LC-S02 Return targets preserve strict reach and terminal ownership", () => {
  const base = facts("change-v2", { stage: "R3", outcome: "READY_FOR_SIGNOFF" });
  const run: Run = { ...base.runs[0]!, status: "COMPLETED", endedAt: time };
  const events: RunEvent[] = [{ id: startId, runId, sequence: 1, occurredAt: time, event: { tag: "STAGE_STARTED", stage: "R3", mode: "INTERACTIVE", contextHash: hash } },
    { id: finalId, runId, sequence: 2, occurredAt: time, event: { tag: "AGENT_MESSAGE_FINAL", text: "Advice only; the human chooses Return.", evidence: [] } }];
  const terminal = work("COMPLETE"), terminalBefore = structuredClone(terminal);
  for (const retained of [false, true]) {
    const input: StageDecisionInput = { ...base, workItem: work("AWAITING_SIGNOFF"), run: retained ? run : null, runs: retained ? [run] : [], events: retained ? events : [],
      completion: null, expectedRunEventSequence: retained ? 2 : 0, draftInput: { ...base.draftInput, runs: retained ? [run] : [], events: retained ? events : [] } };
    const before = structuredClone(input);
    for (const owner of reached) {
      const decision = { tag: "RETURN", returnTo: owner, reason: "Human requests this reached phase." } as const;
      expect(stageReturnIsAdmitted(input, decision)).toBe(true);
      expect(transitionWorkItem(work("AWAITING_SIGNOFF"), { tag: "STAGE_RETURN", owner })).toEqual({ stage: owner, status: "ACTIVE", outcome: null });
      expect(stageReturnIsAdmitted({ ...input, reachedStages: reached.filter((stage) => stage !== owner) }, decision)).toBe(false);
      expect(stageReturnIsAdmitted({ ...input, workItem: work(owner), run: null, runs: [], events: [], expectedRunEventSequence: 0, draftInput: { ...input.draftInput, stage: owner, runs: [], events: [] } }, decision)).toBe(false);
      expect(stageReturnIsAdmitted({ ...input, run: { ...run, id: "run_00000000-0000-4000-8000-000000000002", workItemId: "work_00000000-0000-4000-8000-000000000002" } }, decision)).toBe(false);
      expect(stageReturnIsAdmitted({ ...input, workItem: terminal }, decision)).toBe(false);
      expect(() => transitionWorkItem(terminal, { tag: "STAGE_RETURN", owner })).toThrow();
    }
    expect(stageReturnIsAdmitted({ ...input, workItem: work("PLAN"), run: null, runs: [], events: [], expectedRunEventSequence: 0, draftInput: { ...input.draftInput, stage: "PLAN", runs: [], events: [] } }, { tag: "RETURN", returnTo: "R3", reason: "Human requests a forward jump." })).toBe(false);
    expect(input).toEqual(before);
  }
  expect(terminal).toEqual(terminalBefore);
});
