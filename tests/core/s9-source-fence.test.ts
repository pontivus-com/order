import { describe, expect, it } from "vitest";

import {
  ExpectedHashWorkItemBodyWriteSchema,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  type WorkItem,
} from "../../src/core/contracts.ts";
import { settledStageWriteFenceIsAdmitted } from "../../src/core/stage-admission.ts";

const SHA = `sha256:${"a".repeat(64)}`;
const RUN = "run_00000000-0000-4000-8000-000000000001";
const OTHER_RUN = "run_00000000-0000-4000-8000-000000000002";
const E1 = "event_00000000-0000-4000-8000-000000000001";
const E2 = "event_00000000-0000-4000-8000-000000000002";
const E3 = "event_00000000-0000-4000-8000-000000000003";
const E4 = "event_00000000-0000-4000-8000-000000000004";
const AT = "2026-01-01T00:00:00.000Z";

const body = { expectedSha256: SHA, bodyMarkdown: "# Work request\n\nBody." };
const fenced = {
  ...body,
  expectedStage: "R2" as const,
  expectedRunId: RUN,
  expectedRunEventSequence: 2,
  discardProposalEventId: null as RunEventId | null,
};

describe("S9 settled source body write schema", () => {
  it("accepts exactly the two historical fields or all four fence fields", () => {
    expect(ExpectedHashWorkItemBodyWriteSchema.safeParse(body).success).toBe(true);
    expect(ExpectedHashWorkItemBodyWriteSchema.safeParse(fenced).success).toBe(true);
  });

  it("refuses unknown fields in either branch", () => {
    expect(ExpectedHashWorkItemBodyWriteSchema.safeParse({ ...body, extra: 1 }).success).toBe(false);
    expect(ExpectedHashWorkItemBodyWriteSchema.safeParse({ ...fenced, extra: 1 }).success).toBe(false);
  });

  it("refuses missing base fields and partial fences", () => {
    expect(ExpectedHashWorkItemBodyWriteSchema.safeParse({ expectedSha256: SHA }).success).toBe(false);
    expect(ExpectedHashWorkItemBodyWriteSchema.safeParse({ bodyMarkdown: "# t" }).success).toBe(false);
    expect(ExpectedHashWorkItemBodyWriteSchema.safeParse({ ...body, expectedStage: "R2" }).success).toBe(false);
    expect(ExpectedHashWorkItemBodyWriteSchema.safeParse({
      ...body, expectedRunId: RUN, expectedRunEventSequence: 0, discardProposalEventId: null,
    }).success).toBe(false);
  });

  it("refuses malformed fence values", () => {
    expect(ExpectedHashWorkItemBodyWriteSchema.safeParse({ ...fenced, expectedRunEventSequence: -1 }).success).toBe(false);
    expect(ExpectedHashWorkItemBodyWriteSchema.safeParse({ ...fenced, expectedRunId: "bad" }).success).toBe(false);
    expect(ExpectedHashWorkItemBodyWriteSchema.safeParse({ ...fenced, discardProposalEventId: "bad" }).success).toBe(false);
  });
});

const workItem = (stage = "R2", status = "ACTIVE"): WorkItem =>
  ({ id: "work_00000000-0000-4000-8000-000000000001", stage, status }) as WorkItem;
const run = (id = RUN, status = "RUNNING", attempt = 1): Run =>
  ({ id, workItemId: "work_00000000-0000-4000-8000-000000000001", stage: "R2",
    mode: "INTERACTIVE", role: "STAGE", status, attempt, startedAt: AT }) as Run;
const event = (id: string, sequence: number, payload: RunEventPayload, runId = RUN): RunEvent =>
  ({ id, runId, sequence, occurredAt: AT, event: payload }) as RunEvent;

const started = event(E1, 1, {
  tag: "STAGE_STARTED", stage: "R2", mode: "INTERACTIVE", contextHash: SHA,
} as RunEventPayload);
const finalMessage = event(E2, 2, {
  tag: "AGENT_MESSAGE_FINAL", text: "Proposed source wording.", evidence: [],
} as RunEventPayload);
const proposal = event(E3, 3, {
  tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: "docs/requirement.md",
  baseSha256: SHA, role: "R2", authorityLayer: "P3",
  unifiedDiff: "diff", rationale: "clarify", supersedesProposalEventId: null,
} as RunEventPayload);
const discard = event(E4, 4, {
  tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: E3,
  disposition: "REJECTED", adoptedArtifactRefId: null,
} as RunEventPayload);
const adoption = event(E4, 4, {
  tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: E3,
} as RunEventPayload);

const admitted = (
  item: WorkItem,
  events: readonly RunEvent[],
  fence = fenced,
  runs: readonly Run[] = [run()],
): boolean => settledStageWriteFenceIsAdmitted(item, runs, events, fence);

describe("S9 settled source write owner fence", () => {
  it("admits a settled OPEN turn with no unaccepted draft", () => {
    expect(admitted(workItem(), [started, finalMessage])).toBe(true);
  });

  it("admits only the exact current CREATED draft as discard consent", () => {
    expect(admitted(workItem(), [started, finalMessage, proposal], {
      ...fenced, expectedRunEventSequence: 3, discardProposalEventId: E3,
    })).toBe(true);
    expect(admitted(workItem(), [started, finalMessage, proposal, discard], {
      ...fenced, expectedRunEventSequence: 4, discardProposalEventId: E4,
    })).toBe(false);
    expect(admitted(workItem(), [started, finalMessage, proposal, discard], {
      ...fenced, expectedRunEventSequence: 4, discardProposalEventId: null,
    })).toBe(true);
  });

  it("refuses a non-ACTIVE owner or a changed stage", () => {
    expect(admitted(workItem("R2", "BLOCKED"), [started, finalMessage])).toBe(false);
    expect(admitted(workItem("R1"), [started, finalMessage])).toBe(false);
  });

  it("refuses a wrong, missing or non-current owning Run", () => {
    expect(admitted(workItem(), [started, finalMessage], {
      ...fenced, expectedRunId: OTHER_RUN,
    })).toBe(false);
    expect(admitted(workItem(), [started, finalMessage], fenced, [run(OTHER_RUN)])).toBe(false);
    expect(admitted(workItem(), [started, finalMessage], fenced, [run(RUN), run(OTHER_RUN)])).toBe(false);
  });

  it("refuses a stale or malformed event sequence", () => {
    expect(admitted(workItem(), [started, finalMessage], {
      ...fenced, expectedRunEventSequence: 3,
    })).toBe(false);
    expect(admitted(workItem(), [started, finalMessage], {
      ...fenced, expectedRunEventSequence: 1,
    })).toBe(false);
    expect(admitted(workItem(), [started, finalMessage, event(E3, 2, {
      tag: "PROVIDER_DIAGNOSTICS_RECORDED", evidence: [],
    } as RunEventPayload)], { ...fenced, expectedRunEventSequence: 2 })).toBe(false);
    expect(admitted(workItem(), [started, finalMessage, event(E3, 3, {
      tag: "PROVIDER_DIAGNOSTICS_RECORDED", evidence: [],
    } as RunEventPayload, OTHER_RUN)], { ...fenced, expectedRunEventSequence: 3 })).toBe(false);
  });

  it("refuses an unresolved question or an un-settled turn", () => {
    expect(admitted(workItem(), [started, event(E2, 2, {
      tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "What target?",
    } as RunEventPayload)], { ...fenced, expectedRunEventSequence: 2 }, [run(RUN, "WAITING_FOR_INPUT")])).toBe(false);
    expect(admitted(workItem(), [started], { ...fenced, expectedRunEventSequence: 1 })).toBe(false);
  });

  it("refuses a competing turn after the settled final message", () => {
    expect(admitted(workItem(), [started, finalMessage, event(E3, 3, {
      tag: "HUMAN_INPUT_RECEIVED", requestEventId: null, text: "revise",
    } as RunEventPayload)], { ...fenced, expectedRunEventSequence: 3 })).toBe(false);
  });

  it("refuses an unaccepted draft, a durable intent and a bogus discard", () => {
    expect(admitted(workItem(), [started, finalMessage, proposal], {
      ...fenced, expectedRunEventSequence: 3,
    })).toBe(false);
    expect(admitted(workItem(), [started, finalMessage, proposal, adoption], {
      ...fenced, expectedRunEventSequence: 4, discardProposalEventId: E4,
    })).toBe(false);
    expect(admitted(workItem(), [started, finalMessage, proposal, discard], {
      ...fenced, expectedRunEventSequence: 4, discardProposalEventId: E2,
    })).toBe(false);
    expect(admitted(workItem(), [started, finalMessage], {
      ...fenced, discardProposalEventId: E4,
    })).toBe(false);
  });
});
