import {storeLifecycleRevision, selectLifecycleRevision} from "../src/shell/lifecycle-revisions.ts";
import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunSchema } from "../src/core/contracts.ts";
import { currentFileArtifact, resolveStageContextState } from "../src/daemon/authority.ts";
import { adoptArtifactProposal, rejectArtifactProposal } from "../src/daemon/proposal-publication.ts";
import { appendRunEvent } from "../src/daemon/run.ts";
import { createCoordinatorRuntime, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { createWorkItemFromSource } from "../src/daemon/work-item-source.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { initializeSchema, loadRunEvents, loadRunsForWorkItem, loadWorkItem, storeRun, updateStoredRun, updateWorkItemLifecycle } from "../src/shell/sqlite.ts";

const time = "2026-12-16T00:00:00.000Z";
const fixtures: { root: string; runtime: CoordinatorRuntime }[] = [];
afterEach(() => { for (const { root, runtime } of fixtures.splice(0)) { runtime.database.close(); rmSync(root, { recursive: true, force: true }); } });

const fixture = async () => {
  const root = mkdtempSync(join(tmpdir(), "order-governance-command-")), project = join(root, "project"), state = join(root, "state");
  mkdirSync(state, { mode: 0o700 });
  if (Bun.spawnSync(["git", "init", "-q", project]).exitCode !== 0) throw new Error("fixture Git initialization failed");
  writeFileSync(join(project, "principles.md"), "# Fixture principles\n"); writeFileSync(join(project, "requirements.md"), "# Requirements\nOld\n");
  writeFileSync(join(project, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = ["principles.md"]\np2 = ["requirements.md"]\np3 = []\np4 = []\np5 = []\np6 = []\n[refs]\nFIXTURE-P1 = "principles.md"\nFIXTURE-P2 = "requirements.md"\n[stageAuthorityRefs]\nR1 = ["FIXTURE-P1"]\nR2 = ["FIXTURE-P1", "FIXTURE-P2"]\n');
  if (Bun.spawnSync(["git", "-C", project, "add", "."]).exitCode !== 0) throw new Error("fixture staging failed");
  if (Bun.spawnSync(["git", "-C", project, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]).exitCode !== 0) throw new Error("fixture baseline failed");
  const baselineCommit = Bun.spawnSync(["git", "-C", project, "rev-parse", "HEAD"]).stdout.toString().trim();
  const database = new Database(":memory:"); initializeSchema(database);
  const config = writeOrderConfig(state, { version: 5, repositoryRoots: [project], projectReferences: [] });
  const runtime = createCoordinatorRuntime(database, state, {}, config); fixtures.push({ root, runtime });
  const item = await createWorkItemFromSource(runtime, { projectId: "fixture", schemaId: "change-v3", title: "Governance", concernIds: [], body: { outcome: "Governance" } });
  const researchContent = {authorityRefs: [], body: {narrative: "Research"}, formatVersion: 2} as const;
  const output = {id: "artifact_00000000-0000-4000-8000-000000000083", workItemId: item.id, role: "R1", sha256: sha256Text(JSON.stringify(researchContent))} as const;
  database.transaction(() => { storeLifecycleRevision(database, output, null, researchContent, [item.sourceRevisionId]); selectLifecycleRevision(database, output, null); })();
  const context = (await resolveStageContextState(runtime, item, "R1", true, output)).context;
  const research = RunSchema.parse({ id: `run_${randomUUID()}`, workItemId: item.id, executionTaskId: null, stage: "R1", mode: "INTERACTIVE", role: "STAGE",
    triggerEventId: null, status: "COMPLETED", attempt: 1, baselineCommit, contextHash: context.contextHash, providerSessionId: null, terminalClassification: null, startedAt: time, endedAt: time });
  storeRun(database, research);
  const startId = `event_${randomUUID()}`;
  appendRunEvent(runtime, research.id, { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: context.contextHash, entryEventId: startId, initialEntry: true }, startId);
  const completed = appendRunEvent(runtime, research.id, { tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "CONFIRMED" }, artifactRefIds: [output.id] });
  const passed = appendRunEvent(runtime, research.id, { tag: "CONFORMANCE_PASSED", stage: "R1", outputArtifactRefIds: [output.id], contextHash: context.contextHash, evidence: [] });
  const entry = appendRunEvent(runtime, research.id, { tag: "STAGE_ENTRY_RECORDED", previousEntryEventId: startId, from: "R1", to: "R2", cause: { tag: "CONFORMANCE", completionEventId: completed.id, conformanceEventId: passed.id } });
  updateStoredRun(database, { ...research, endedAt: new Date().toISOString() });
  updateWorkItemLifecycle(database, item.id, { stage: "R2", status: "ACTIVE", outcome: null });
  const requirements = await resolveStageContextState(runtime, loadWorkItem(database, item.id)!, "R2", true);
  if (requirements.staleStage !== null) throw new Error(`fixture upstream conformance is stale: ${requirements.staleStage}`);
  const run = RunSchema.parse({ ...research, id: `run_${randomUUID()}`, stage: "R2", status: "RUNNING", contextHash: requirements.context.contextHash, startedAt: new Date().toISOString(), endedAt: null }); storeRun(database, run);
  appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage: "R2", mode: "INTERACTIVE", contextHash: run.contextHash, entryEventId: entry.id, initialEntry: true });
  return { runtime, item, run };
};

test("LC-P09 governance adoption stays separate from stage acceptance", async () => {
  const { runtime, item, run } = await fixture(), database = runtime.database;
  const lifecycle = appendRunEvent(runtime, run.id, { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R2", authorityLayer: null,
    target: {kind:"LIFECYCLE",expectedBaseRevisionId:null,candidateRevisionId:"artifact_00000000-0000-4000-8000-000000000082"}, rationale: "Lifecycle draft", supersedesProposalEventId: null });
  appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL", text: "Review lifecycle draft", evidence: [] });
  const before = loadRunEvents(database, run.id);
  await expect(adoptArtifactProposal(runtime, lifecycle.id)).rejects.toThrow("lifecycle publication requires the exact current stage ACCEPT");
  expect(loadRunEvents(database, run.id)).toEqual(before);
  rejectArtifactProposal(runtime, lifecycle.id);
  appendRunEvent(runtime, run.id, { tag: "HUMAN_INPUT_RECEIVED", requestEventId: null, text: "Propose the separate authority update" });
  const proposal = appendRunEvent(runtime, run.id, { tag: "ARTIFACT_PROPOSAL_CREATED", role: "GOVERNANCE", authorityLayer: "P2", target:{kind:"PROJECT",targetPath: "requirements.md",
    baseSha256: sha256Text("# Requirements\nOld\n"), content: "# Requirements\nReviewed\n"}, rationale: "Reviewed requirements", supersedesProposalEventId: null });
  appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL", text: "Review authority change separately", evidence: [] });
  const artifact = await adoptArtifactProposal(runtime, proposal.id);
  expect(readFileSync(join(item.repositoryRoot, "requirements.md"), "utf8")).toBe("# Requirements\nReviewed\n");
  expect(readFileSync(join(item.repositoryRoot, "principles.md"), "utf8")).toBe("# Fixture principles\n");
  expect(artifact).toMatchObject({ workItemId: item.id, repositoryPath: "requirements.md", role: "GOVERNANCE", authorityLayer: "P2", sha256: sha256Text("# Requirements\nReviewed\n") });
  expect(loadRunEvents(database, run.id).find(value => value.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED")?.event).toMatchObject({ proposalEventId: proposal.id, stageDecisionEventId: null });
  expect(loadRunEvents(database, run.id).filter(value => value.event.tag === "STAGE_DECISION_RECORDED")).toEqual([]);
  expect(loadWorkItem(database, item.id)).toMatchObject({ stage: "R2", status: "ACTIVE", outcome: null });
  expect(loadRunsForWorkItem(database, item.id)).toHaveLength(2);
});
