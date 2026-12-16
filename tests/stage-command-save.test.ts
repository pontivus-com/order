import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ArtifactRefSchema, RunEventSchema, RunSchema, WorkItemSchema, type ArtifactRole, type RunEventPayload, type WorkStage } from "../src/core/contracts.ts";
import { renderWorkItemSourceMarkdown } from "../src/core/work-item-source.ts";
import { saveArtifactContent, saveSourceBody } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadArtifactsForWorkItem, loadRunEvents, loadWorkItem, storeArtifact, storeRun, storeRunEvent, storeWorkItem } from "../src/shell/sqlite.ts";

const workId = "work_00000000-0000-4000-8000-000000000001", runId = "run_00000000-0000-4000-8000-000000000001";
const artifactId = "artifact_00000000-0000-4000-8000-000000000001", time = "2026-12-16T00:00:00.000Z";
const oldHash = `sha256:${"0".repeat(64)}`, metadata = { formatVersion: 1, id: workId, projectId: "fixture", concernIds: [], schemaId: "change-v2" } as const;
const fixtures: { root: string; database: Database }[] = [];
afterEach(() => { for (const { root, database } of fixtures.splice(0)) { database.close(); rmSync(root, { recursive: true, force: true }); } });
const fixture = (stage: WorkStage, role: ArtifactRole = "R1", active = false, extra: readonly RunEventPayload[] = [], waiting = false, held = false) => {
  const root = mkdtempSync(join(tmpdir(), "order-save-")), repositoryRoot = join(root, "project");
  const database = new Database(":memory:"); initializeSchema(database); fixtures.push({ root, database });
  if (Bun.spawnSync(["git", "init", "-q", repositoryRoot]).exitCode !== 0) throw new Error("fixture Git init failed");
  if (Bun.spawnSync(["git", "-C", repositoryRoot, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--allow-empty", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture Git commit failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", repositoryRoot, "rev-parse", "HEAD"]).stdout.toString().trim();
  writeFileSync(join(repositoryRoot, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = []\np3 = []\np4 = []\np5 = []\np6 = []\n');
  const sourcePath = `docs/order/work-items/${workId}/work-request.md`, source = join(repositoryRoot, sourcePath);
  const markdown = renderWorkItemSourceMarkdown(metadata, "Isolated request");
  mkdirSync(dirname(source), { recursive: true }); writeFileSync(source, markdown);
  const item = WorkItemSchema.parse({ id: workId, projectId: "fixture", repositoryRoot, title: "Isolated request", origin: "CREATED", schemaId: "change-v2", sourcePath,
    sourceSha256: sha256Text(markdown), derivedFromWorkItemId: null, stage, status: stage === "COMPLETE" ? "COMPLETE" : held ? "BLOCKED" : "ACTIVE", outcome: stage === "COMPLETE" ? "CANDIDATE_DONE" : null, concernIds: [], archived: false, createdAt: time });
  storeWorkItem(database, item);
  const run = RunSchema.parse({ id: runId, workItemId: workId, executionTaskId: null, stage: ["R1", "R2", "DESIGN", "PLAN", "R3"].includes(stage) ? stage : "R1",
    mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: active ? waiting ? "WAITING_FOR_INPUT" : "RUNNING" : "CANCELLED", attempt: 1, baselineCommit, contextHash: oldHash, providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: active ? null : time });
  if (stage !== "IDEA") {
    storeRun(database, run);
    storeRunEvent(database, RunEventSchema.parse({ id: "event_00000000-0000-4000-8000-000000000001", runId, sequence: 1, occurredAt: time, event: { tag: "STAGE_STARTED", stage: run.stage, mode: "INTERACTIVE", contextHash: oldHash } }));
    storeRunEvent(database, RunEventSchema.parse({ id: "event_00000000-0000-4000-8000-000000000002", runId, sequence: 2, occurredAt: time, event: { tag: "AGENT_MESSAGE_FINAL", text: "Review this material", evidence: [] } }));
    extra.forEach((payload, index) => storeRunEvent(database, RunEventSchema.parse({ id: `event_00000000-0000-4000-8000-${String(index + 3).padStart(12, "0")}`, runId, sequence: index + 3, occurredAt: time, event: payload })));
  }
  const names = { R1: "research.md", R2: "requirements.md", DESIGN: "solution-design.md", PLAN: "implementation-plan.md", R3: "readiness-review.md" };
  const artifact = ArtifactRefSchema.parse({ id: artifactId, workItemId: workId, repositoryPath: `docs/order/work-items/${workId}/${names[role as keyof typeof names] ?? "governance.md"}`,
    role, authorityLayer: role === "GOVERNANCE" ? "P1" : null, sha256: sha256Text("Original material\n"), gitCommit: null });
  const target = join(repositoryRoot, artifact.repositoryPath); writeFileSync(target, "Original material\n"); storeArtifact(database, artifact);
  if (stage !== "IDEA" && ["R1", "R2", "DESIGN", "PLAN"].includes(role) && role !== run.stage) storeRun(database, RunSchema.parse({ ...run, id: "run_00000000-0000-4000-8000-000000000002", stage: role, status: "CANCELLED", endedAt: time }));
  const runtime = createCoordinatorRuntime(database, join(root, "state"), { PATH: process.env.PATH }, { version: 5, repositoryRoots: [repositoryRoot], projectReferences: [] });
  const fence = { expectedStage: run.stage as "R1" | "R2" | "DESIGN" | "PLAN", expectedRunId: runId, expectedRunEventSequence: 2, discardProposalEventId: null };
  return { root, runtime, database, item, run, artifact, source, markdown, target, fence };
};
const deniedWrites: readonly { variant: string; extra?: readonly RunEventPayload[]; waiting?: boolean; held?: boolean }[] = [
  { variant: "future" }, { variant: "stale" }, { variant: "fence" },
  { variant: "question", waiting: true, extra: [{ tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Exact information?" }] },
  { variant: "accepted", extra: [{ tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "PLAN", outcome: "ACCEPTED" } }, { tag: "STAGE_DECISION_RECORDED", owningStage: "PLAN", decision: { tag: "ACCEPT", outcomeEventId: "event_00000000-0000-4000-8000-000000000003", target: { tag: "ARTIFACT", artifactRefId: artifactId } } }] },
  { variant: "hold", held: true, extra: [{ tag: "STAGE_CONTINUATION_HELD", operation: { tag: "LINKED", predecessorRunId: runId, predecessorEventId: "event_00000000-0000-4000-8000-000000000002" }, classification: "PRECONDITION_FAILED", detail: "Source preparation unavailable", evidence: [] }] },
];

test("LC-W01 source Save distinguishes changed unchanged and stale bytes", async () => {
  for (const [stage, body, stale] of [["IDEA", "Changed request", false], ["R2", "Changed request", false], ["R2", "Isolated request", false], ["R2", "Changed request", true]] as const) {
    const f = fixture(stage, "R1", stage === "R2"), before = loadRunEvents(f.database, runId);
    const expected = renderWorkItemSourceMarkdown(metadata, body);
    const command = { expectedSha256: stale ? oldHash : f.item.sourceSha256, bodyMarkdown: expected.slice(expected.indexOf("# ")), ...(stage === "R2" ? f.fence : {}) };
    expect(await saveSourceBody(f.runtime, workId, command)).toEqual(stale ? { tag: "STALE", currentSha256: f.item.sourceSha256 } : { tag: "UPDATED", sha256: sha256Text(expected) });
    expect(readFileSync(f.source, "utf8")).toBe(stale ? f.markdown : expected);
    const changed = !stale && body === "Changed request";
    expect(loadWorkItem(f.database, workId)).toMatchObject({ stage: stage === "R2" && changed ? "R1" : stage, status: "ACTIVE" });
    if (!changed) expect(loadRunEvents(f.database, runId)).toEqual(before);
    if (stage === "R2" && changed) expect(loadRunEvents(f.database, runId).at(-1)?.event).toMatchObject({ tag: "STAGE_ENTRY_RECORDED", from: "R2", to: "R1" });
  }
});

test("LC-W02 artifact Save returns its reached editable owner", async () => {
  for (const owner of ["R1", "R2", "DESIGN", "PLAN"] as const) {
    const f = fixture("PLAN", owner, true);
    expect(await saveArtifactContent(f.runtime, artifactId, { expectedSha256: f.artifact.sha256, markdown: "Changed material\n", ...f.fence })).toEqual({ tag: "UPDATED", sha256: sha256Text("Changed material\n") });
    expect(readFileSync(f.target, "utf8")).toBe("Changed material\n");
    expect(loadWorkItem(f.database, workId)).toMatchObject({ stage: owner, status: "ACTIVE" });
    expect(loadArtifactsForWorkItem(f.database, workId)).toContainEqual(f.artifact);
    expect(loadArtifactsForWorkItem(f.database, workId)).toContainEqual(expect.objectContaining({ role: owner, sha256: sha256Text("Changed material\n") }));
  }
  for (const { variant, extra, waiting, held } of deniedWrites) {
    const f = fixture(variant === "future" ? "R1" : "PLAN", "PLAN", true, extra, waiting, held), before = loadRunEvents(f.database, runId);
    const command = { expectedSha256: variant === "stale" ? oldHash : f.artifact.sha256, markdown: "Rejected material\n", ...f.fence, expectedRunEventSequence: variant === "fence" ? 1 : 2 };
    if (variant === "stale") expect(await saveArtifactContent(f.runtime, artifactId, command)).toEqual({ tag: "STALE", currentSha256: f.artifact.sha256 });
    else await expect(saveArtifactContent(f.runtime, artifactId, command)).rejects.toThrow(/not directly editable|cannot change while a Run is active/);
    expect(readFileSync(f.target, "utf8")).toBe("Original material\n");
    expect(loadWorkItem(f.database, workId)).toEqual(f.item);
    expect(loadRunEvents(f.database, runId)).toEqual(before);
  }
});

test("LC-W03 signed and read-only material refuses direct Save", async () => {
  for (const [stage, role] of [["R3", "R3"], ["PLAN", "GOVERNANCE"], ["EXECUTION", "R1"], ["AWAITING_ACCEPTANCE", "R1"], ["COMPLETE", "R1"]] as const) {
    const f = fixture(stage, role), before = loadRunEvents(f.database, runId);
    await expect(saveArtifactContent(f.runtime, artifactId, { expectedSha256: f.artifact.sha256, markdown: "Forbidden\n" })).rejects.toThrow(/read-only|not directly editable/);
    if (stage === "EXECUTION" || stage === "AWAITING_ACCEPTANCE" || stage === "COMPLETE") await expect(saveSourceBody(f.runtime, workId, { expectedSha256: f.item.sourceSha256, bodyMarkdown: "Forbidden" })).rejects.toThrow("read-only");
    expect(readFileSync(f.target, "utf8")).toBe("Original material\n");
    expect(readFileSync(f.source, "utf8")).toBe(f.markdown);
    expect(loadWorkItem(f.database, workId)).toEqual(f.item);
    expect(loadRunEvents(f.database, runId)).toEqual(before);
  }
  for (const unsafe of ["directory", "symlink"] as const) {
    const f = fixture("PLAN"), outside = join(f.root, "outside.md");
    rmSync(f.target); writeFileSync(outside, "Outside material\n");
    if (unsafe === "directory") mkdirSync(f.target); else symlinkSync(outside, f.target);
    await expect(saveArtifactContent(f.runtime, artifactId, { expectedSha256: f.artifact.sha256, markdown: "Forbidden\n" })).rejects.toThrow();
    expect(readFileSync(outside, "utf8")).toBe("Outside material\n");
    expect(loadWorkItem(f.database, workId)).toEqual(f.item);
  }
});
