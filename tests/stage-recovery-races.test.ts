import {storeLifecycleRevision, selectLifecycleRevision} from "../src/shell/lifecycle-revisions.ts";
import {sha256Text} from "../src/shell/runtime.ts";
import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ArtifactRefSchema, ProviderPreparedRequestSchema, RunEventSchema, RunSchema, WorkItemSchema, type RunEventPayload } from "../src/core/contracts.ts";
import { recoverInterruptedRuns } from "../src/daemon/coordinator.ts";
import { writeRunEvidence } from "../src/daemon/run-evidence.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { openCodePromptId } from "../src/shell/opencode-turn.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeArtifact, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001";
const rootRunId = "run_00000000-0000-4000-8000-000000000001";
const leafRunId = "run_00000000-0000-4000-8000-000000000002";
const artifactId = "artifact_00000000-0000-4000-8000-000000000001";
const [startId, outcomeId, finalId, decisionId, leafStartId, captureId] = [1, 2, 3, 4, 5, 6].map(
  (value) => `event_00000000-0000-4000-8000-${String(value).padStart(12, "0")}`,
);
const hash = `sha256:${"1".repeat(64)}`, time = "2026-12-16T00:00:00.000Z";
const fixtures: { root: string; database: Database }[] = [];
afterEach(() => {
  for (const { root, database } of fixtures.splice(0)) {
    database.close();
    rmSync(root, { recursive: true, force: true });
  }
});

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "order-recovery-evidence-")), database = new Database(":memory:");
  fixtures.push({ root, database }); initializeSchema(database);
  const runtime = createCoordinatorRuntime(database, root, {}, { version: 5, repositoryRoots: [root], projectReferences: [] });
  database.transaction(() => storeWorkItem(database, WorkItemSchema.parse({
    id: workId, projectId: "fixture", repositoryRoot: root, title: "Retained conformance", origin: "CREATED", schemaId: "change-v3",
    sourceRevisionId: "artifact_00000000-0000-4000-8000-000000000081", derivedFromWorkItemId: null,
    stage: "R1", status: "ACTIVE", outcome: null, concernIds: [], archived: false, createdAt: time,
  }), { formatVersion: 2, projectId: "fixture", schemaId: "change-v3", title: "Retained conformance", concernIds: [], body: { outcome: "Retained conformance" } }))();
  const original = RunSchema.parse({
    id: rootRunId, workItemId: workId, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
    status: "CANCELLED", attempt: 1, baselineCommit: "0".repeat(40), contextHash: hash, providerSessionId: null,
    terminalClassification: null, startedAt: time, endedAt: time,
  });
  const leaf = RunSchema.parse({ ...original, id: leafRunId, attempt: 2, status: "RUNNING", endedAt: null, providerSessionId: "retained-session" });
  storeRun(database, original); storeRun(database, leaf);
  const researchContent = {authorityRefs: [], body: {narrative: "Research"}, formatVersion: 2} as const;
  const r1 = {id: artifactId, workItemId: workId, role: "R1", sha256: sha256Text(JSON.stringify(researchContent))} as const;
  database.transaction(() => { storeLifecycleRevision(database, r1, null, researchContent, ["artifact_00000000-0000-4000-8000-000000000081"]); selectLifecycleRevision(database, r1, null); })();
  const originalPayloads: readonly RunEventPayload[] = [
    { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, entryEventId: startId, initialEntry: true },
    { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } },
    { tag: "AGENT_MESSAGE_FINAL", text: "Review the current Research document.", evidence: [] },
    { tag: "STAGE_DECISION_RECORDED", owningStage: "R1", decision: { tag: "ACCEPT", outcomeEventId: outcomeId, target: { tag: "ARTIFACT", artifactRefId: artifactId } } },
  ];
  originalPayloads.forEach((event, index) => storeRunEvent(database, RunEventSchema.parse({
    id: [startId, outcomeId, finalId, decisionId][index], runId: rootRunId, sequence: index + 1, occurredAt: time, event,
  })));
  storeRunEvent(database, RunEventSchema.parse({ id: leafStartId, runId: leafRunId, sequence: 1, occurredAt: time, event: {
    tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash, continuedFromRunId: rootRunId,
    acceptedDecisionEventId: decisionId, entryEventId: startId, initialEntry: false,
  } }));
  const promptId = openCodePromptId(leaf, leafStartId), prefix = `provider/${promptId}`;
  const request = writeRunEvidence(runtime, leafRunId, `${prefix}/request.txt`, new TextEncoder().encode("Retained conformance request"), "text/plain");
  const prepared = ProviderPreparedRequestSchema.parse({ version: 2, runId: leafRunId, triggeringRunEventId: leafStartId,
    providerSessionId: "retained-session", promptId, kind: "PRODUCTIVE", rootRunId,
    bindingSha256: hash, admittedModel: { providerID: "fixture", id: "fixture-model" }, request });
  const ref = writeRunEvidence(runtime, leafRunId, `${prefix}/prepared.json`, new TextEncoder().encode(JSON.stringify(prepared)), "application/json");
  storeRunEvent(database, RunEventSchema.parse({ id: captureId, runId: leafRunId, sequence: 2, occurredAt: time,
    event: { tag: "PROVIDER_DIAGNOSTICS_RECORDED", evidence: [request, ref] } }));
  return { runtime, preparedPath: join(root, "evidence", leafRunId, ref.relativePath) };
};

const snapshot = (runtime: CoordinatorRuntime) => ({
  item: loadWorkItem(runtime.database, workId),
  runs: loadRunsForWorkItem(runtime.database, workId),
  rootEvents: loadRunEvents(runtime.database, rootRunId),
  leafEvents: loadRunEvents(runtime.database, leafRunId),
});

test("LC-R07 failed ownership proof preserves committed facts", async () => {
  for (const corruption of ["missing", "changed"] as const) {
    const { runtime, preparedPath } = fixture();
    if (corruption === "missing") unlinkSync(preparedPath);
    else writeFileSync(preparedPath, "corrupt retained capture");
    const before = snapshot(runtime);
    const message = corruption === "missing"
      ? "Required Run evidence: referenced evidence does not exist"
      : "Required Run evidence: referenced evidence hash does not match persisted bytes";
    await expect(recoverInterruptedRuns(runtime)).rejects.toMatchObject({
      productiveInvocationClassification: "PRECONDITION_FAILED", message: expect.stringContaining(message),
    });
    expect(snapshot(runtime)).toEqual(before);
  }
});
