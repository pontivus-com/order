import { afterEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunEventSchema, RunSchema, WorkItemSchema, type Run, type RunEventPayload } from "../src/core/contracts.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { rejectArtifactProposal } from "../src/daemon/proposal-publication.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { loadRunEvents, loadRunsForWorkItem, loadWorkItem, openOrderDatabase, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const time = "2026-12-16T00:00:00.000Z";
const hash = `sha256:${"a".repeat(64)}`;
const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
afterEach(() => {
  for (const { root, runtime } of fixtures.splice(0)) {
    runtime.database.close();
    rmSync(root, { recursive: true, force: true });
  }
});

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "order-proposal-command-"));
  const database = openOrderDatabase(root);
  const runtime = createCoordinatorRuntime(database, root, {}, { version: 5, repositoryRoots: [root], projectReferences: [] });
  fixtures.push({ root, runtime });
  const workItemId = `work_${randomUUID()}`;
  const item = WorkItemSchema.parse({
    id: workItemId, projectId: "fixture", repositoryRoot: root, title: "Reject fixture", origin: "CREATED",
    schemaId: "change-v3", sourcePath: `docs/order/work-items/${workItemId}/work-request.md`, sourceSha256: hash, derivedFromWorkItemId: null,
    stage: "R1", status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: time,
  });
  const run = RunSchema.parse({
    id: `run_${randomUUID()}`, workItemId: item.id, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE",
    triggerEventId: null, status: "RUNNING", attempt: 1, baselineCommit: "a".repeat(40), contextHash: hash,
    providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: null,
  });
  storeWorkItem(database, item);
  storeRun(database, run);
  const targetPath = `docs/order/work-items/${item.id}/research.md`;
  const draft: Extract<RunEventPayload, {tag:"ARTIFACT_PROPOSAL_CREATED"}> = {
    tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, targetPath, baseSha256: null,
    content: "Research\n", rationale: "Proposed research", supersedesProposalEventId: null,
  };
  return { root, runtime, item, run, draft, targetPath };
};

const event = (runtime: CoordinatorRuntime, run: Run, payload: RunEventPayload) => {
  const value = RunEventSchema.parse({ id: `event_${randomUUID()}`, runId: run.id,
    sequence: loadRunEvents(runtime.database, run.id).length + 1, occurredAt: time, event: payload });
  storeRunEvent(runtime.database, value);
  return value;
};
const started: RunEventPayload = { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash };

test("LC-P10 Reject discards only the current unaccepted head", async () => {
  for (const variant of ["pending", "superseded", "foreign", "intent"] as const) {
    const { root, runtime, item, run, draft, targetPath } = fixture();
    event(runtime, run, started);
    const proposal = event(runtime, run, draft);
    event(runtime, run, { tag: "AGENT_MESSAGE_FINAL", text: "Review research", evidence: [] });
    if (variant === "superseded") event(runtime, run, { ...draft, supersedesProposalEventId: proposal.id });
    if (variant === "foreign") {
      await cancelRun(runtime, run.id);
      const current = RunSchema.parse({ ...run, id: `run_${randomUUID()}`, attempt: 2 });
      storeRun(runtime.database, current);
      event(runtime, current, started);
    }
    if (variant === "intent") event(runtime, run, { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: proposal.id, baseGitMode: null, postimageSha256: sha256Text(draft.content), stageDecisionEventId: null });
    const before = { events: loadRunEvents(runtime.database, run.id), runs: loadRunsForWorkItem(runtime.database, item.id) };
    if (variant === "pending") expect(rejectArtifactProposal(runtime, proposal.id).event).toEqual({ tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: proposal.id, disposition: "REJECTED", adoptedArtifactRefId: null });
    else {
      expect(() => rejectArtifactProposal(runtime, proposal.id)).toThrow(/current draft head|already dispositioned|adoption is already in progress/);
      expect(loadRunEvents(runtime.database, run.id)).toEqual(before.events);
    }
    expect(loadWorkItem(runtime.database, item.id)).toEqual(item);
    expect(loadRunsForWorkItem(runtime.database, item.id)).toEqual(before.runs);
    expect(existsSync(join(root, targetPath))).toBe(false);
  }
});
