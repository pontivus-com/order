// Standalone §9 coverage. This file is intentionally small and independent of
// the legacy campaign suites; it proves only the current conversation-led
// authoring and autonomous QA invariants at their pure owners.
import { describe, expect, it } from "vitest";

import {
  CandidateReviewEventSchema,
  RunEventSchema,
  RunSchema,
  StageDecisionCommandSchema,
  StageDecisionSchema,
  WorkItemSchema,
  type Run,
  type RunEvent,
  type Sha256,
  type StageCompletion,
  type WorkItem,
  type ArtifactRef,
} from "../../src/core/contracts.ts";
import { transitionWorkItem } from "../../src/core/lifecycle.ts";
import {
  currentUnacceptedDraftHead,
  currentStageContinuationHold,
  deriveProposalDecision,
  proposalSupersessionIsAdmitted,
  type StageDecisionInput,
  stageAcceptanceIsCurrent,
  unresolvedInputRequests,
  stageDecisionIsAdmitted,
  stageProviderBatchRejectionCode,
  stageReturnIsAdmitted,
  stageRunInputRefusal,
} from "../../src/core/stage-admission.ts";
import { stageProviderTags } from "../../src/core/execution.ts";
import { runEventDisposition } from "../../ui/src/run-event-presentation.ts";

const runId = "run_11111111-1111-4111-8111-111111111111";
const otherRunId = "run_22222222-2222-4222-8222-222222222222";
const eventId = "event_11111111-1111-4111-8111-111111111111";
const otherEventId = "event_22222222-2222-4222-8222-222222222222";
const hashA = `sha256:${"a".repeat(64)}` as Sha256;
const commitA = "a".repeat(40);

const workItem = (): WorkItem => WorkItemSchema.parse({
  id: "work_11111111-1111-4111-8111-111111111111",
  projectId: "order",
  repositoryRoot: "/repo",
  title: "S9",
  origin: "test",
  schemaId: "change-v1",
  sourcePath: "s9.md",
  sourceSha256: hashA,
  derivedFromWorkItemId: null,
  stage: "R1",
  status: "ACTIVE",
  outcome: null,
  concernIds: ["core"],
  createdAt: "2026-11-11T03:30:00.000Z",
});

const stageRun = (): Run => RunSchema.parse({
  id: runId,
  workItemId: workItem().id,
  executionTaskId: null,
  stage: "R1",
  mode: "INTERACTIVE",
  role: "STAGE",
  triggerEventId: null,
  status: "RUNNING",
  attempt: 1,
  baselineCommit: commitA,
  contextHash: hashA,
  providerSessionId: null,
  terminalClassification: null,
  startedAt: "2026-11-11T03:30:00.000Z",
  endedAt: null,
});

const event = (id: string, sequence: number, payload: unknown): RunEvent =>
  RunEventSchema.parse({
    id, runId, sequence, occurredAt: "2026-11-11T03:30:00.000Z", event: payload,
  });

const eventIn = (id: string, ownerRunId: string, sequence: number, payload: unknown): RunEvent =>
  RunEventSchema.parse({
    id, runId: ownerRunId, sequence, occurredAt: "2026-11-11T03:30:00.000Z", event: payload,
  });

const outcome: StageCompletion = { stage: "R1", outcome: "CONFIRMED" };

const draft = (id: string, supersedes: string | null) => ({
  tag: "ARTIFACT_PROPOSAL_CREATED" as const,
  targetPath: "s9.md",
  baseSha256: null,
  role: "R1" as const,
  authorityLayer: null,
  unifiedDiff: "--- /dev/null\n+++ b/s9.md\n@@ -0,0 +1 @@\n+# R1\n",
  rationale: "First draft",
  supersedesProposalEventId: supersedes,
});

describe("§9 strict wire contracts", () => {
  it("admits only the typed human decision and the nonterminal outcome", () => {
    expect(RunEventSchema.safeParse({
      id: otherEventId, runId, sequence: 1,
      occurredAt: "2026-11-11T03:30:00.000Z",
      event: { tag: "STAGE_OUTCOME_PROPOSED", completion: outcome },
    }).success).toBe(true);
    expect(StageDecisionSchema.safeParse({
      tag: "ACCEPT", outcomeEventId: eventId,
      target: { tag: "PROPOSAL", proposalEventId: otherEventId },
    }).success).toBe(true);
    expect(StageDecisionSchema.safeParse({
      tag: "RETURN", returnTo: "R1", reason: "Reanalyze",
    }).success).toBe(true);
    expect(StageDecisionSchema.safeParse({ tag: "ACCEPT", outcomeEventId: eventId }).success).toBe(false);
    expect(StageDecisionCommandSchema.safeParse({
      expectedStage: "R1", expectedRunId: runId,
      expectedRunEventSequence: 3,
      decision: { tag: "ACCEPT", outcomeEventId: eventId,
        target: { tag: "PROPOSAL", proposalEventId: otherEventId } },
      invented: true,
    }).success).toBe(false);
  });

  it("admits coordinator-only QA settlement events and refuses human actors", () => {
    for (const payload of [
      { tag: "VERIFIED", roundEventId: `review_11111111-1111-4111-8111-111111111111`, candidateHash: hashA,
        candidateMembers: [[`task_11111111-1111-4111-8111-111111111111`, eventId]], resolvedLegacyFindings: [] },
      { tag: "VERIFICATION_HELD", roundEventId: `review_11111111-1111-4111-8111-111111111111`, candidateHash: hashA,
        cause: "CANDIDATE_PROOF_UNAVAILABLE", detail: "proof unavailable" },
      { tag: "VERIFICATION_RESUMED", roundEventId: `review_11111111-1111-4111-8111-111111111111`, candidateHash: hashA,
        holdEventId: `review_22222222-2222-4222-8222-222222222222` },
    ]) {
      expect(CandidateReviewEventSchema.safeParse({
        id: `review_33333333-3333-4333-8333-333333333333`, approvalId: `approval_11111111-1111-4111-8111-111111111111`,
        sequence: 2, occurredAt: "2026-11-11T03:30:00.000Z", actor: null, event: payload,
      }).success).toBe(true);
      expect(CandidateReviewEventSchema.safeParse({
        id: `review_33333333-3333-4333-8333-333333333333`, approvalId: `approval_11111111-1111-4111-8111-111111111111`,
        sequence: 2, occurredAt: "2026-11-11T03:30:00.000Z", actor: "human", event: payload,
      }).success).toBe(false);
    }
  });
});

describe("§9 stage admission", () => {
  it("retains the exact resumed terminal predecessor until its successor is admitted", () => {
    const owner = workItem();
    const terminal = RunSchema.parse({
      ...stageRun(), status: "FAILED", terminalClassification: "COORDINATOR_INTERRUPTED",
      endedAt: "2026-11-11T03:30:00.000Z",
    });
    const started = event(eventId, 1, {
      tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hashA,
      entryEventId: eventId, initialEntry: true,
    });
    const held = event(otherEventId, 2, {
      tag: "STAGE_CONTINUATION_HELD",
      operation: { tag: "LINKED", predecessorRunId: terminal.id, predecessorEventId: started.id },
      classification: "PRECONDITION_FAILED", detail: "Retained model unavailable", evidence: [],
    });
    const resumed = event("event_33333333-3333-4333-8333-333333333333", 3, {
      tag: "STAGE_CONTINUATION_RESUMED", holdEventId: held.id,
    });
    const blocked = { ...owner, status: "BLOCKED" as const };
    expect(currentStageContinuationHold(blocked, [terminal], [started, held])?.id).toBe(held.id);
    expect(currentStageContinuationHold(owner, [terminal], [started, held, resumed])).toBeNull();
    expect(currentStageContinuationHold(owner, [terminal], [started, held, resumed], true)?.id).toBe(held.id);
    const successor = RunSchema.parse({ ...stageRun(), id: otherRunId, attempt: 2 });
    const successorStarted = eventIn("event_44444444-4444-4444-8444-444444444444", successor.id, 1, {
      tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hashA,
      entryEventId: started.id, initialEntry: false, continuedFromRunId: terminal.id,
    });
    expect(currentStageContinuationHold(owner, [terminal, successor], [started, held, resumed, successorStarted], true)).toBeNull();
    expect(() => currentStageContinuationHold(owner, [terminal], [started, held, resumed,
      event("event_55555555-5555-4555-8555-555555555555", 4, resumed.event)], true)).toThrow();
  });

  it("keeps dialogue open with a working draft", () => {
    const run = stageRun();
    const started = event(`event_66666666-6666-4666-8666-666666666666`, 1, {
      tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hashA,
    });
    const history = [started, event(eventId, 2, draft(eventId, null)),
      event(`event_77777777-7777-4777-8777-777777777777`, 3,
        { tag: "AGENT_MESSAGE_FINAL", text: "draft ready", evidence: [] })];
    expect(stageRunInputRefusal(run, history, null)).toBeNull();
    expect(stageProviderBatchRejectionCode(run, [], [
      { tag: "AGENT_MESSAGE_FINAL", text: "draft", evidence: [] },
      draft(eventId, null),
      { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "scope?" },
    ])).toBeNull();
    expect(stageProviderBatchRejectionCode(run, [], [
      draft(eventId, null), { tag: "STAGE_COMPLETED", completion: outcome, artifactRefIds: [] },
    ])).toBe("PROPOSAL_WITH_CONTROL");
  });

  it("supersedes only the exact current unaccepted head", () => {
    const run = stageRun();
    const head = event(eventId, 1, draft(eventId, null));
    const prior = { ...run, id: otherRunId };
    const draftInput = (events: readonly RunEvent[]) => ({
      workItemId: run.workItemId, stage: "R1" as const, runs: [run], events,
    });
    const headInput = draftInput([head]);
    expect(proposalSupersessionIsAdmitted(headInput, draft(otherEventId, eventId), run)).toBe(true);
    expect(proposalSupersessionIsAdmitted(headInput, draft(otherEventId, null), run)).toBe(false);
    expect(proposalSupersessionIsAdmitted(headInput, draft(otherEventId, eventId), prior)).toBe(false);
    const message = { tag: "AGENT_MESSAGE_FINAL" as const, text: "revised draft", evidence: [] };
    expect(stageProviderBatchRejectionCode(run, [head], [message, draft(otherEventId, eventId)]))
      .toBeNull();
    expect(stageProviderBatchRejectionCode(run, [head],
      [message, draft(otherEventId, otherEventId)])).toBe("STALE_DRAFT_SUPERSESSION");

    // Persisted-history fold, not merely provider-batch admission.
    const a = event(eventId, 1, draft(eventId, null));
    const bId = "event_aaaaaaa1-1111-4111-8111-111111111111";
    const cId = "event_aaaaaaa2-2222-4222-8222-222222222222";
    const b = event(bId, 2, draft(bId, a.id));
    const c = event(cId, 3, draft(cId, b.id));
    const dialogue = event("event_aaaaaaa3-3333-4333-8333-333333333333", 4,
      { tag: "AGENT_MESSAGE_FINAL", text: "continued dialogue", evidence: [] });
    expect(currentUnacceptedDraftHead(draftInput([a, b]))?.proposal.id).toBe(b.id);
    expect(deriveProposalDecision(draftInput([a, b]))).toEqual({ tag: "PENDING", proposalEventId: b.id });
    expect(deriveProposalDecision(draftInput([a, b, c, dialogue]))).toEqual({
      tag: "PENDING", proposalEventId: c.id,
    });
    // Supersession is not rejection: no ARTIFACT_PROPOSAL_DISPOSITIONED exists.
    expect([a, b, c, dialogue].some((value) => value.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED")).toBe(false);
    // Previous drafts remain inspectable but cannot be replaced again.
    expect(proposalSupersessionIsAdmitted(draftInput([a, b, c]), draft(otherEventId, a.id), run)).toBe(false);
    expect(proposalSupersessionIsAdmitted(draftInput([a, b, c]), draft(otherEventId, b.id), run)).toBe(false);
    expect(proposalSupersessionIsAdmitted(draftInput([a, b, c]), draft(otherEventId, null), run)).toBe(false);
    const intent = event("event_aaaaaaa4-4444-4444-8444-444444444444", 5, {
      tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: c.id,
    });
    expect(deriveProposalDecision(draftInput([a, b, c, intent]))).toEqual({
      tag: "ADOPTION_IN_PROGRESS", proposalEventId: c.id,
    });
    expect(proposalSupersessionIsAdmitted(draftInput([a, b, c, intent]),
      draft(otherEventId, c.id), run)).toBe(false);
  });

  it("R03 admits exact current stage decisions across linked Run histories", () => {
    const prior = { ...stageRun(), id: otherRunId, attempt: 1 };
    const current = { ...stageRun(), attempt: 2 };
    const work = workItem();
    const runs = [current, prior];
    const draftInput = {
      workItemId: work.id, stage: "R1" as const, runs,
      events: [
        eventIn("event_bbbbbbb1-1111-4111-8111-111111111111", prior.id, 1,
          { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hashA }),
        eventIn("event_bbbbbbb2-2222-4222-8222-222222222222", prior.id, 9,
          draft("event_bbbbbbb2-2222-4222-8222-222222222222", null)),
        eventIn("event_bbbbbbb3-3333-4333-8333-333333333333", prior.id, 11,
          { tag: "STAGE_OUTCOME_PROPOSED", completion: outcome }),
        eventIn("event_bbbbbbb4-4444-4444-8444-444444444444", current.id, 1,
          { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hashA, continuedFromRunId: prior.id }),
        event(otherEventId, 3, { tag: "STAGE_OUTCOME_PROPOSED", completion: outcome }),
      ],
    };
    const accept = {
      tag: "ACCEPT" as const, outcomeEventId: otherEventId,
      target: { tag: "PROPOSAL" as const, proposalEventId: "event_bbbbbbb2-2222-4222-8222-222222222222" },
    };
    const input: StageDecisionInput = {
      workItem: work, run: current, runs, events: draftInput.events, artifacts: [],
      completion: outcome, expectedRunEventSequence: 3, draftInput,
      reachedStages: new Set(["IDEA", "R1"]), currentArtifactRefId: null,
    };
    expect(deriveProposalDecision(draftInput)).toEqual({
      tag: "PENDING", proposalEventId: "event_bbbbbbb2-2222-4222-8222-222222222222",
    });
    // The predecessor has larger local sequence values; owning-Run scoping
    // prevents them from invalidating current consent.
    expect(stageDecisionIsAdmitted(input, accept)).toBe(true);
    expect(proposalSupersessionIsAdmitted(draftInput,
      draft("event_bbbbbbb5-5555-4555-8555-555555555555", accept.target.proposalEventId), current)).toBe(true);
    expect(proposalSupersessionIsAdmitted(draftInput,
      draft("event_bbbbbbb5-5555-4555-8555-555555555555", accept.target.proposalEventId), prior)).toBe(false);
    const competing = event("event_bbbbbbb5-5555-4555-8555-555555555555", 4,
      draft("event_bbbbbbb5-5555-4555-8555-555555555555", "event_bbbbbbb2-2222-4222-8222-222222222222"));
    expect(stageDecisionIsAdmitted({ ...input, events: [...input.events, competing] }, accept)).toBe(false);
    const request = event("event_bbbbbbb6-6666-4666-8666-666666666666", 4,
      { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "scope?" });
    const unrelatedAnswer = event("event_bbbbbbb7-7777-4777-8777-777777777777", 5,
      { tag: "HUMAN_INPUT_RECEIVED", requestEventId: null, text: "unrelated" });
    expect(() => stageDecisionIsAdmitted({
      ...input, events: [...input.events, request, unrelatedAnswer], expectedRunEventSequence: 5,
    }, accept)).toThrow();
    const exactAnswer = event("event_bbbbbbb8-8888-4888-8888-888888888888", 5,
      { tag: "HUMAN_INPUT_RECEIVED", requestEventId: request.id, text: "scope answer" });
    const runLocal = (events: readonly RunEvent[]) => events.filter((value) => value.runId === current.id);
    expect(() => unresolvedInputRequests(runLocal([...input.events, request, unrelatedAnswer]))).toThrow();
    expect(unresolvedInputRequests(runLocal([...input.events, request, exactAnswer]))).toEqual([]);
    // The exact answer starts a fresh provider turn, so consent is not silently
    // reused on the old reviewed outcome.
    expect(stageDecisionIsAdmitted({
      ...input, events: [...input.events, request, exactAnswer], expectedRunEventSequence: 5,
    }, accept)).toBe(false);

    // Exact reviewed artifact identity, not a historical same-stage ArtifactRef.
    const historical = { id: "artifact_historical", workItemId: work.id, role: "R1" } as unknown as ArtifactRef;
    const currentArtifact = { id: "artifact_current", workItemId: work.id, role: "R1" } as unknown as ArtifactRef;
    const artifactInput: StageDecisionInput = {
      ...input,
      events: draftInput.events.filter((value) => value.event.tag !== "ARTIFACT_PROPOSAL_CREATED"),
      artifacts: [historical, currentArtifact],
      currentArtifactRefId: currentArtifact.id,
      draftInput: { ...draftInput, events: draftInput.events.filter((value) => value.event.tag !== "ARTIFACT_PROPOSAL_CREATED") },
    };
    const artifactAccept = { tag: "ACCEPT" as const, outcomeEventId: otherEventId,
      target: { tag: "ARTIFACT" as const, artifactRefId: historical.id } };
    expect(stageDecisionIsAdmitted(artifactInput, artifactAccept)).toBe(false);
    expect(stageDecisionIsAdmitted(artifactInput, {
      ...artifactAccept, target: { tag: "ARTIFACT", artifactRefId: currentArtifact.id },
    })).toBe(true);

    // RETURN requires an earlier reached pre-signoff owner.
    const returnWork = { ...work, stage: "R2" as const };
    const returnRun = { ...current, stage: "R2" as const };
    const returnPrior = { ...prior, stage: "R2" as const };
    const returnEvents = draftInput.events.map((value) =>
      value.event.tag === "STAGE_STARTED"
        ? { ...value, event: { ...value.event, stage: "R2" as const } }
        : value,
    );
    const returnInput: StageDecisionInput = {
      ...input,
      workItem: returnWork, run: returnRun, runs: [returnRun, returnPrior],
      events: returnEvents, completion: { stage: "R2", outcome: "ACCEPTED" },
      draftInput: { ...draftInput, stage: "R2", runs: [returnRun, returnPrior], events: returnEvents },
      reachedStages: new Set(["IDEA", "R1", "R2"]),
    };
    const returned = { tag: "RETURN" as const, returnTo: "R1" as const, reason: "reached owner" };
    expect(stageReturnIsAdmitted(returnInput, returned)).toBe(true);
    expect(stageReturnIsAdmitted({ ...returnInput, reachedStages: new Set(["DESIGN"]) }, returned)).toBe(false);
  });

  it("requires an exact current human ACCEPT for progression", () => {
    const proposal = event(eventId, 1, draft(eventId, null));
    const proposed = event(otherEventId, 2, { tag: "STAGE_OUTCOME_PROPOSED", completion: outcome });
    const decision = {
      tag: "STAGE_DECISION_RECORDED" as const,
      owningStage: "R1" as const,
      decision: { tag: "ACCEPT" as const, outcomeEventId: otherEventId,
        target: { tag: "PROPOSAL" as const, proposalEventId: eventId } },
    };
    expect(stageAcceptanceIsCurrent([proposal, proposed], outcome)).toBe(false);
    const recorded = RunEventSchema.parse({
      id: `event_44444444-4444-4444-8444-444444444444`, runId, sequence: 3,
      occurredAt: "2026-11-11T03:30:00.000Z", event: decision,
    });
    expect(stageAcceptanceIsCurrent([proposal, proposed, recorded], outcome)).toBe(true);
    expect(stageAcceptanceIsCurrent([proposal, proposed, recorded,
      event(`event_55555555-5555-4555-8555-555555555555`, 4, draft(`event_55555555-5555-4555-8555-555555555555`, eventId))], outcome))
      .toBe(false);
    expect(stageProviderTags.has("STAGE_OUTCOME_PROPOSED")).toBe(true);
  });
});

describe("§9 autonomous QA settlement", () => {
  it("transitions only on coordinator proof and hold resolution", () => {
    const item = workItem();
    const active = { ...item, stage: "AWAITING_ACCEPTANCE" as const };
    expect(transitionWorkItem(active, { tag: "CANDIDATE_VERIFIED" })).toEqual({
      stage: "COMPLETE", status: "COMPLETE", outcome: "CANDIDATE_DONE",
    });
    expect(transitionWorkItem(active, { tag: "QA_VERIFICATION_HELD" })).toEqual({
      stage: "AWAITING_ACCEPTANCE", status: "BLOCKED", outcome: null,
    });
    expect(transitionWorkItem({ ...active, status: "BLOCKED" },
      { tag: "QA_VERIFICATION_RESUMED" })).toEqual({
      stage: "AWAITING_ACCEPTANCE", status: "ACTIVE", outcome: null,
    });
    expect(() => transitionWorkItem(item, { tag: "CANDIDATE_VERIFIED" })).toThrow();
  });

  it("presents the new events as chronology, not conversation", () => {
    const proposed = event(eventId, 1, { tag: "STAGE_OUTCOME_PROPOSED", completion: outcome });
    const recorded = event(eventId, 1, { tag: "STAGE_DECISION_RECORDED", owningStage: "R1",
      decision: { tag: "RETURN", returnTo: "R1", reason: "reanalyze" } });
    expect(runEventDisposition(proposed, "STAGE").plane).toBe("CHRONOLOGY");
    expect(runEventDisposition(recorded, "STAGE").plane).toBe("CHRONOLOGY");
    expect(runEventDisposition(proposed, "STAGE").plane).not.toBe("CONVERSATION");
  });
});
