import { afterEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunEventSchema, RunSchema, WorkItemSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { loadRun, loadRunEvents, loadWorkItem, openOrderDatabase, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const time = "2026-12-16T00:00:00.000Z";
const hash = `sha256:${"a".repeat(64)}`;
const id = (sequence: number) => `event_00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`;
const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
afterEach(() => {
  for (const { root, runtime } of fixtures.splice(0)) {
    runtime.database.close();
    rmSync(root, { recursive: true, force: true });
  }
});
const started: RunEventPayload = { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash };
const final: RunEventPayload = { tag: "AGENT_MESSAGE_FINAL", text: "Review research", evidence: [] };
const outcome: RunEventPayload = { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } };
const accepted: RunEventPayload = { tag: "STAGE_DECISION_RECORDED", owningStage: "R1",
  decision: { tag: "ACCEPT", outcomeEventId: id(4), target: { tag: "PROPOSAL", proposalEventId: id(2) } } };
const entry: RunEventPayload = { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: null, from: "R1", to: "R1",
  cause: { tag: "SOURCE_CHANGED", priorSourceSha256: `sha256:${"b".repeat(64)}`, sourceSha256: hash, saveRequestEventId: null } };
const held = { tag: "STAGE_CONTINUATION_HELD", classification: "PRECONDITION_FAILED", detail: "Source unavailable", evidence: [] } as const;
const save: RunEventPayload = { tag: "STAGE_SAVE_REQUESTED", entryEventId: null, owningStage: "R1", target: { tag: "SOURCE" },
  baseSha256: hash, postimageSha256: `sha256:${"b".repeat(64)}`, expectedRunId: null, expectedRunEventSequence: 0, discardProposalEventId: null };

const fixture = (extra: readonly RunEventPayload[], linkedHold = false, status: "ACTIVE" | "BLOCKED" = "ACTIVE", terminal = false) => {
  const root = mkdtempSync(join(tmpdir(), "order-cancel-command-"));
  const database = openOrderDatabase(root);
  const runtime = createCoordinatorRuntime(database, root, {}, { version: 5, repositoryRoots: [root], projectReferences: [] });
  fixtures.push({ root, runtime });
  const workItemId = `work_${randomUUID()}`;
  const item = WorkItemSchema.parse({
    id: workItemId, projectId: "fixture", repositoryRoot: root, title: "Cancel fixture", origin: "CREATED",
    schemaId: "change-v2", sourcePath: `docs/order/work-items/${workItemId}/work-request.md`, sourceSha256: hash, derivedFromWorkItemId: null,
    stage: "R1", status, outcome: null, concernIds: [], archived: false, createdAt: time,
  });
  const run = RunSchema.parse({
    id: `run_${randomUUID()}`, workItemId: item.id, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE",
    triggerEventId: null, status: terminal ? "FAILED" : "RUNNING", attempt: 1, baselineCommit: "a".repeat(40), contextHash: hash,
    providerSessionId: null, terminalClassification: terminal ? "PROVIDER_FAILURE" : null, startedAt: time, endedAt: terminal ? time : null,
  });
  storeWorkItem(database, item);
  storeRun(database, run);
  const targetPath = `docs/order/work-items/${item.id}/research.md`;
  const draft: RunEventPayload = {
    tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath, baseSha256: null,
    unifiedDiff: `--- /dev/null\n+++ b/${targetPath}\n@@ -0,0 +1 @@\n+Research\n`, rationale: "Proposed research", supersedesProposalEventId: null,
  };
  const prepared = extra.map((payload): RunEventPayload => payload.tag === "STAGE_SAVE_REQUESTED"
    ? { ...payload, expectedRunId: run.id, expectedRunEventSequence: 3, discardProposalEventId: id(2) } : payload);
  const payloads: readonly RunEventPayload[] = [started, draft, final, ...prepared,
    ...(linkedHold ? [{ ...held, operation: { tag: "LINKED" as const, predecessorRunId: run.id, predecessorEventId: id(3) } }] : [])];
  payloads.forEach((payload, index) => storeRunEvent(database, RunEventSchema.parse({
    id: id(index + 1), runId: run.id, sequence: index + 1, occurredAt: time, event: payload,
  })));
  return { root, runtime, item, run, targetPath };
};

const refusals: readonly { extra: readonly RunEventPayload[]; linked?: boolean; status?: "BLOCKED"; terminal?: boolean; message: string }[] = [
  { extra: [save], message: "WORKITEM_SAVE_INTENT_IN_PROGRESS" },
  { extra: [outcome, accepted], message: "STAGE Run cancellation is not admitted by current lifecycle custody" },
  { extra: [entry, { ...held, operation: { tag: "ENTRY", entryEventId: id(4) } }], status: "BLOCKED", terminal: true, message: "retained stage continuation forbids ordinary cancellation" },
  { extra: [outcome, accepted, { ...held, operation: { tag: "ACCEPT", decisionEventId: id(5) } }], status: "BLOCKED", message: "retained stage continuation forbids ordinary cancellation" },
  { extra: [], linked: true, status: "BLOCKED", message: "retained stage continuation forbids ordinary cancellation" },
];

test("LC-P08 Cancel preserves stage and refuses durable custody", async () => {
  const allowed = fixture([]);
  expect((await cancelRun(allowed.runtime, allowed.run.id)).status).toBe("CANCELLED");
  expect(loadWorkItem(allowed.runtime.database, allowed.item.id)).toEqual(allowed.item);
  expect(loadRunEvents(allowed.runtime.database, allowed.run.id).at(-1)?.event).toEqual({
    tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: id(2), disposition: "REJECTED", adoptedArtifactRefId: null,
  });
  for (const { extra, linked, status, terminal, message } of refusals) {
    const { root, runtime, item, run, targetPath } = fixture(extra, linked, status, terminal);
    const before = loadRunEvents(runtime.database, run.id);
    await expect(cancelRun(runtime, run.id)).rejects.toThrow(message);
    expect(loadRun(runtime.database, run.id)).toEqual(run);
    expect(loadRunEvents(runtime.database, run.id)).toEqual(before);
    expect(loadWorkItem(runtime.database, item.id)).toEqual(item);
    expect(existsSync(join(root, targetPath))).toBe(false);
  }
});
