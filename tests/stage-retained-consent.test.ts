import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ArtifactRefSchema, RunEventSchema, RunSchema, WorkItemSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { unfinishedAcceptedStageCustody } from "../src/core/stage-admission.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { recoverStageContinuation } from "../src/daemon/stage.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeArtifact, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001", time = "2026-12-16T00:00:00.000Z";
const runs = ["run_00000000-0000-4000-8000-000000000001", "run_00000000-0000-4000-8000-000000000002", "run_00000000-0000-4000-8000-000000000003", "run_00000000-0000-4000-8000-000000000004"] as const;
const entry = "event_00000000-0000-4000-8000-000000000011", proposal = "event_00000000-0000-4000-8000-000000000012";
const outcome = "event_00000000-0000-4000-8000-000000000013", decision = "event_00000000-0000-4000-8000-000000000014";
const aliasOutcome = "event_00000000-0000-4000-8000-000000000032", aliasDecision = "event_00000000-0000-4000-8000-000000000033";
const artifact = "artifact_00000000-0000-4000-8000-000000000001", otherArtifact = "artifact_00000000-0000-4000-8000-000000000002";
const hash = `sha256:${"a".repeat(64)}`, otherHash = `sha256:${"b".repeat(64)}`;
type History = readonly (readonly RunEventPayload[])[];
const a: readonly RunEventPayload[] = [
  { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: entry, initialEntry: true },
  { tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: `docs/order/work-items/${workId}/research.md`, baseSha256: null, role: "R1", authorityLayer: null, unifiedDiff: `--- /dev/null\n+++ b/docs/order/work-items/${workId}/research.md\n@@ -0,0 +1 @@\n+Research\n`, rationale: "Research outcome", supersedesProposalEventId: null },
  { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } },
  { tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: { tag: "ACCEPT", outcomeEventId: outcome, target: { tag: "PROPOSAL", proposalEventId: proposal } } },
  { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: proposal, baseGitMode: null, postimageSha256: hash, stageDecisionEventId: decision },
  { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: proposal, disposition: "ADOPTED", adoptedArtifactRefId: artifact },
];
const b: readonly RunEventPayload[] = [{ tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: entry, initialEntry: false, continuedFromRunId: runs[0], acceptedDecisionEventId: decision }];
const c: readonly RunEventPayload[] = [
  { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: entry, initialEntry: false },
  { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } },
  { tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: { tag: "ACCEPT", outcomeEventId: aliasOutcome, target: { tag: "ARTIFACT", artifactRefId: artifact } } },
];
const d: readonly RunEventPayload[] = [{ tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: entry, initialEntry: false, continuedFromRunId: runs[2], acceptedDecisionEventId: aliasDecision }];
const base: History = [a, b, c, d];
const secondProposal = "event_00000000-0000-4000-8000-000000000032", secondOutcome = "event_00000000-0000-4000-8000-000000000033", secondDecision = "event_00000000-0000-4000-8000-000000000034";
const secondRoot: readonly RunEventPayload[] = [c[0]!, a[1]!, c[1]!,
  { tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: { tag: "ACCEPT", outcomeEventId: secondOutcome, target: { tag: "PROPOSAL", proposalEventId: secondProposal } } },
  { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: secondProposal, baseGitMode: null, postimageSha256: otherHash, stageDecisionEventId: secondDecision },
  { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: secondProposal, disposition: "ADOPTED", adoptedArtifactRefId: otherArtifact },
];
const variants: readonly [string, History][] = [
  ["missing-intent-decision", [[...a.slice(0, 4), { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: proposal, baseGitMode: null, postimageSha256: hash }, a[5]!], b, c, d]],
  ["second-publication-root", [a, b, secondRoot, [{ ...d[0]!, acceptedDecisionEventId: secondDecision } as RunEventPayload]]],
  ["different-artifact", [a, b, [c[0]!, c[1]!, { tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: { tag: "ACCEPT", outcomeEventId: aliasOutcome, target: { tag: "ARTIFACT", artifactRefId: otherArtifact } } }], d]],
  ["different-outcome", [a, b, [c[0]!, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "DISPROVEN" } }, c[2]!], d]],
  ["cross-entry-link", [a, b, c, [{ ...d[0]!, entryEventId: "event_00000000-0000-4000-8000-000000000031" } as RunEventPayload]]],
  ["intervening-draft", [a, [...b, a[1]!], c, d]],
  ["intervening-input", [a, [...b, { tag: "HUMAN_INPUT_RECEIVED", requestEventId: null, text: "New material" }], c, d]],
  ["intervening-question", [a, [...b, { tag: "HUMAN_INPUT_REQUESTED", category: "EVIDENCE", question: "New evidence?" }], c, d]],
  ["intervening-save", [a, [...b, { tag: "STAGE_SAVE_REQUESTED", entryEventId: entry, owningStage: "R1", target: { tag: "SOURCE" }, baseSha256: hash, postimageSha256: otherHash, expectedRunId: runs[1], expectedRunEventSequence: 1, discardProposalEventId: null }], c, d]],
  ["intervening-return", [a, [...b, { tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: { tag: "RETURN", returnTo: "R1", reason: "Conflicting retained decision" } }], c, d]],
  ["authority-invalidation", [a, [...b, { tag: "CONFORMANCE_FAILED", stage: "R1", defectiveLayer: "P1", summary: "Authority invalidated", evidence: [] }], c, d]],
  ["missing-link", [a, [{ ...b[0]!, continuedFromRunId: "run_00000000-0000-4000-8000-000000000099" } as RunEventPayload], c, d]],
  ["cycle", [a, [{ ...b[0]!, continuedFromRunId: runs[3] } as RunEventPayload], c, [{ ...d[0]!, continuedFromRunId: runs[1] } as RunEventPayload]]],
  ["fork", [a, b, c, [{ ...d[0]!, continuedFromRunId: runs[0], acceptedDecisionEventId: decision } as RunEventPayload]]],
];
const fixtures: { root: string; database: Database }[] = [];
afterEach(() => { for (const { root, database } of fixtures.splice(0)) { database.close(); rmSync(root, { recursive: true, force: true }); } });
const fixture = (histories: History) => {
  const root = mkdtempSync(join(tmpdir(), "order-retained-consent-")), database = new Database(":memory:");
  initializeSchema(database); fixtures.push({ root, database });
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot: root, title: "Retained consent", origin: "CREATED", schemaId: "change-v2",
    sourcePath: `docs/order/work-items/${workId}/work-request.md`, sourceSha256: hash, derivedFromWorkItemId: null, stage: "R1", status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: time });
  storeWorkItem(database, item);
  storeArtifact(database, ArtifactRefSchema.parse({ id: artifact, workItemId: workId, repositoryPath: `docs/order/work-items/${workId}/research.md`, role: "R1", authorityLayer: null, sha256: hash, gitCommit: null }));
  histories.forEach((history, runIndex) => {
    const run = RunSchema.parse({ id: runs[runIndex], workItemId: workId, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "CANCELLED",
      attempt: runIndex + 1, baselineCommit: "a".repeat(40), contextHash: hash, providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: time });
    storeRun(database, run);
    history.forEach((payload, index) => storeRunEvent(database, RunEventSchema.parse({ id: `event_00000000-0000-4000-8000-${String((runIndex + 1) * 10 + index + 1).padStart(12, "0")}`,
      runId: run.id, sequence: index + 1, occurredAt: time, event: payload })));
  });
  return createCoordinatorRuntime(database, join(root, "state"), {}, { version: 5, repositoryRoots: [root], projectReferences: [] });
};
const snapshot = (runtime: CoordinatorRuntime) => {
  const owned = loadRunsForWorkItem(runtime.database, workId);
  return { workItem: loadWorkItem(runtime.database, workId), runs: owned, events: owned.flatMap((run) => loadRunEvents(runtime.database, run.id)) };
};

test("LC-E02 conflicting retained consent cannot acquire recovery", async () => {
  const valid = fixture(base), baseline = snapshot(valid);
  expect(unfinishedAcceptedStageCustody({ workItemId: workId, stage: "R1", runs: baseline.runs, events: baseline.events })?.map((value) => value.id)).toEqual([decision, runs[1]]);
  for (const [name, history] of variants) {
    const runtime = fixture(history), before = snapshot(runtime);
    try {
      expect(await recoverStageContinuation(runtime, workId), name).toBeNull();
    } catch (error) {
      expect(error, name).toBeInstanceOf(TypeError);
      expect((error as Error).message, name).toMatch(/acceptance|accepted.*(?:entry|lineage|decision)|stage (?:entry|Start)|WORKITEM_SAVE_INTENT/);
    }
    expect(snapshot(runtime), name).toEqual(before);
  }
});
