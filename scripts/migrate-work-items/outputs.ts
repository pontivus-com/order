import type { Database } from "bun:sqlite";
import { dirname, join } from "node:path";
import { canonicalJson } from "../../src/core/canonical.ts";
import {
  ArtifactRefIdSchema,
  ExternalArtifactRefSchema,
  GitCommitSchema,
  LifecycleArtifactRefSchema,
  LifecycleRoleSchema,
  RepositoryPathSchema,
  Sha256Schema,
  WorkItemDecisionSchema,
  type WorkItem,
  type LifecycleArtifactRef,
  type WorkItemDecision,
} from "../../src/core/contracts.ts";
import { priorStagesForStage } from "../../src/core/governance.ts";
import { encodeLifecycleContent, parseLifecycleJson } from "../../src/core/lifecycle-content.ts";
import {
  admittedTerminalR1Artifact,
  humanStageDestination,
  latestHumanStageDecision,
  latestStageAuthorityDecision,
} from "../../src/core/stage-admission.ts";
import { allowedR1CompletionsForSchema } from "../../src/core/work-item-source.ts";
import {
  readLifecycleRevision,
  selectLifecycleRevision,
  storeLifecycleRevision,
} from "../../src/shell/lifecycle-revisions.ts";
import { sha256, sha256Text } from "../../src/shell/runtime.ts";
import {
  loadArtifact,
  loadArtifactsForWorkItem,
  loadWorkItemDecisions,
  storeArtifact,
  storeWorkItemDecision,
} from "../../src/shell/sqlite.ts";
import { convertOutput } from "./outputs-content.ts";
import { parseSource, sourceRevisionIdFor } from "./source.ts";

const files = {
  R1: "research.md",
  R2: "requirements.md",
  DESIGN: "solution-design.md",
  PLAN: "implementation-plan.md",
  R3: "readiness-review.md",
} as const;
type Output = keyof typeof files;
type Read = (path: string, sha256: string, commit: string | null) => string;
type Snapshot = {
  id: string;
  workItemId: string;
  role: string;
  repositoryPath: string;
  authorityLayer: string | null;
  sha256: string;
  gitCommit: string | null;
  orderSourceJson: string | null;
};

// A v7 proposal becomes a published artifact only after its own human receipt,
// matching write intent and successful disposition in the same stage Run.
function adopted(old: Database, receipt: WorkItemDecision, proposalId: string) {
  const matches = old
    .query<{ id: string; sha256: string }, string[]>(`
    SELECT a.id,a.sha256 FROM runEvents p JOIN runs r ON r.id=p.runId
    JOIN runEvents w ON w.runId=r.id AND w.sequence>p.sequence
    JOIN runEvents d ON d.runId=r.id AND d.sequence>w.sequence
    JOIN artifactRefs a ON a.id=json_extract(d.eventJson,'$.adoptedArtifactRefId')
    WHERE p.id=?1 AND r.workItemId=?2 AND r.role='STAGE' AND a.workItemId=r.workItemId
      AND json_extract(p.eventJson,'$.tag')='ARTIFACT_PROPOSAL_CREATED'
      AND json_extract(p.eventJson,'$.role')=a.role AND a.role=r.stage
      AND json_extract(p.eventJson,'$.targetPath')=a.repositoryPath AND json_type(p.eventJson,'$.authorityLayer')='null'
      AND json_extract(w.eventJson,'$.tag')='ARTIFACT_PROPOSAL_ADOPTION_REQUESTED'
      AND json_extract(w.eventJson,'$.proposalEventId')=p.id AND json_extract(w.eventJson,'$.stageDecisionEventId')=?3
      AND json_extract(w.eventJson,'$.postimageSha256')=a.sha256
      AND json_extract(d.eventJson,'$.tag')='ARTIFACT_PROPOSAL_DISPOSITIONED'
      AND json_extract(d.eventJson,'$.proposalEventId')=p.id AND json_extract(d.eventJson,'$.disposition')='ADOPTED'
  `)
    .all(proposalId, receipt.workItemId, receipt.id);
  if (matches.length !== 1) throw new TypeError("Unproved proposal adoption " + proposalId);
  return matches[0]!.id;
}

export function migrateOutputs(
  old: Database,
  db: Database,
  item: WorkItem,
  read: Read,
  projectFiles: ReadonlyMap<string, Uint8Array>,
) {
  const source = old
    .query<{ sourcePath: string; sourceSha256: string }, [string]>(
      "SELECT sourcePath,sourceSha256 FROM workItemSources WHERE workItemId=?",
    )
    .get(item.id)!;
  const sourceIds = new Map([[source.sourceSha256, item.sourceRevisionId]]);
  const accepted = new Map<string, string>();
  const receipts = old
    .query<
      { id: string; workItemId: string; sequence: number; occurredAt: string; sourceSha256: string; eventJson: string },
      [string]
    >("SELECT * FROM workItemDecisions WHERE workItemId=? ORDER BY sequence")
    .all(item.id);
  for (const { sourceSha256, eventJson, ...fields } of receipts) {
    let sourceRevisionId = sourceIds.get(sourceSha256);
    if (!sourceRevisionId) {
      const text = read(source.sourcePath, Sha256Schema.parse(sourceSha256), null);
      if (sha256Text(text) !== sourceSha256) throw new TypeError("Missing historical SOURCE " + sourceSha256);
      const content = parseSource(text, item.id);
      if (content.projectId !== item.projectId || content.schemaId !== item.schemaId)
        throw new TypeError("Foreign historical SOURCE");
      sourceRevisionId = sourceRevisionIdFor(item.id, sourceSha256);
      storeLifecycleRevision(
        db,
        {
          id: sourceRevisionId,
          workItemId: item.id,
          role: "SOURCE",
          sha256: sha256Text(encodeLifecycleContent("SOURCE", item.schemaId, content)),
        },
        null,
        content,
        [],
      );
      sourceIds.set(sourceSha256, sourceRevisionId);
    }
    const receipt = WorkItemDecisionSchema.parse({ ...fields, sourceRevisionId, event: parseLifecycleJson(eventJson) });
    if (canonicalJson(receipt.event) !== eventJson) throw new TypeError("Noncanonical decision " + receipt.id);
    const { event } = receipt;
    // Preserve the human decision. Only the archived v7 Run history can
    // establish whether its automatic stage wake was already consumed.
    if (event.tag === "STAGE_DECISION_RECORDED") delete event.stageRunEntry;
    if (event.tag === "READINESS_REPAIR_RECORDED")
      throw new TypeError("Repair consent cannot be rebound to converted bytes: " + receipt.id);
    if (event.tag === "HISTORICAL_EVIDENCE") {
      const run = old.query("SELECT 1 FROM runs WHERE id=? AND workItemId=?").get(event.runId, item.id);
      if (!run) throw new TypeError("Foreign historical Run decision " + receipt.id);
    }
    if (event.tag === "STAGE_DECISION_RECORDED" && event.decision.tag === "ACCEPT") {
      const { target, completion } = event.decision;
      const artifactRefId =
        target.tag === "ARTIFACT" ? target.artifactRefId : adopted(old, receipt, target.proposalEventId);
      const ref = old
        .query<{ role: string; authorityLayer: string | null }, string[]>(
          "SELECT role,authorityLayer FROM artifactRefs WHERE workItemId=? AND id=?",
        )
        .get(item.id, artifactRefId);
      if (
        !ref ||
        ref.authorityLayer !== null ||
        ref.role !== completion.stage ||
        ref.role !== event.owningStage ||
        (accepted.has(artifactRefId) && accepted.get(artifactRefId) !== sourceRevisionId)
      )
        throw new TypeError("Conflicting acceptance " + artifactRefId);
      accepted.set(artifactRefId, sourceRevisionId);
      event.decision.target = { tag: "ARTIFACT", artifactRefId };
    }
    if (sourceRevisionId === item.sourceRevisionId) storeWorkItemDecision(db, receipt);
    else {
      // Historical decisions never select their SOURCE over the current head.
      db.query(
        "INSERT INTO workItemDecisions(id,workItemId,sequence,occurredAt,sourceRevisionId,eventJson) VALUES(?,?,?,?,?,?)",
      ).run(receipt.id, item.id, receipt.sequence, receipt.occurredAt, sourceRevisionId, canonicalJson(event));
    }
  }
  const decisions = loadWorkItemDecisions(db, item.id);
  const latest = latestHumanStageDecision(item.id, decisions);
  if (latest ? humanStageDestination(latest) !== item.stage : item.stage !== "IDEA")
    throw new TypeError("WorkItem stage lacks a matching human decision: " + item.stage);
  const refs = old.query<Snapshot, [string]>("SELECT * FROM artifactRefs WHERE workItemId=? ORDER BY id").all(item.id);
  const dependencies = old.query<{ id: string }, [string]>(
    "SELECT dependsOnArtifactRefId AS id FROM artifactDependencies WHERE artifactRefId=? ORDER BY id",
  );
  const archived: string[] = [];
  for (const { orderSourceJson, ...row } of refs) {
    if (LifecycleRoleSchema.safeParse(row.role).success) continue;
    const ref = ExternalArtifactRefSchema.parse(
      orderSourceJson === null ? row : { ...row, orderSource: parseLifecycleJson(orderSourceJson) },
    );
    if (dependencies.get(ref.id)) throw new TypeError("Unexpected external owner " + ref.id);
    storeArtifact(db, ref);
  }
  const revisions: LifecycleArtifactRef[] = [];
  for (const role of Object.keys(files) as Output[]) {
    const receipt = latestStageAuthorityDecision(item.id, role, decisions);
    const event = receipt?.event;
    const selected =
      receipt?.sourceRevisionId === item.sourceRevisionId &&
      event?.tag === "STAGE_DECISION_RECORDED" &&
      event.decision.tag === "ACCEPT" &&
      event.decision.target.tag === "ARTIFACT"
        ? event.decision.target.artifactRefId
        : null;
    for (const row of refs.filter((r) => r.role === role)) {
      const id = ArtifactRefIdSchema.parse(row.id);
      if (
        row.orderSourceJson !== null ||
        RepositoryPathSchema.parse(row.repositoryPath) !== join(dirname(source.sourcePath), files[role])
      )
        throw new TypeError("Foreign output path " + id);
      const text = read(
        row.repositoryPath,
        Sha256Schema.parse(row.sha256),
        GitCommitSchema.nullable().parse(row.gitCommit),
      );
      if (sha256Text(text) !== row.sha256) throw new TypeError("Missing v7 output " + id);
      const current = projectFiles.get(row.repositoryPath);
      if (selected === id && (!current || sha256(current) !== row.sha256))
        throw new TypeError("Selected v7 output is missing or differs from its acceptance: " + row.repositoryPath);
      const edgeIds = dependencies.all(id).map((entry) => entry.id);
      const sourceId = accepted.get(id);
      if (!sourceId) {
        if (edgeIds.length) throw new TypeError("Unproved SOURCE dependency for " + id);
        archived.push(id);
        continue;
      }
      const bases = new Map<string, ReturnType<typeof readLifecycleRevision>>();
      const external = new Set<string>();
      let manifest = false;
      for (const dependency of edgeIds) {
        const ref = loadArtifact(db, dependency);
        if (ref.workItemId !== item.id) throw new TypeError("Foreign output dependency " + dependency);
        if (!("repositoryPath" in ref)) {
          if (bases.has(ref.role) || accepted.get(dependency) !== sourceId)
            throw new TypeError("Duplicate role or foreign SOURCE dependency " + dependency);
          bases.set(ref.role, readLifecycleRevision(db, dependency));
        } else {
          if (ref.role === "PROJECT_MANIFEST") {
            if (manifest || ref.authorityLayer !== null || ref.repositoryPath !== "pontivus-order.toml")
              throw new TypeError("Invalid Project manifest dependency " + dependency);
            manifest = true;
          }
          const key = canonicalJson([ref.role, ref.repositoryPath, ref.authorityLayer, ref.orderSource?.ref ?? null]);
          if (external.has(key)) throw new TypeError("Conflicting external dependency " + dependency);
          external.add(key);
        }
      }
      // A terminal human R1 can precede the v7 downstream materialization pass.
      if (!manifest && !(role === "R1" && item.stage === "COMPLETE" && selected === id && !edgeIds.length))
        throw new TypeError("Missing Project manifest dependency for " + id);
      for (const prior of priorStagesForStage(role))
        if (!bases.has(prior)) throw new TypeError("Missing " + prior + " dependency for " + id);
      const content = convertOutput(item.schemaId, role, text, bases);
      const ref = LifecycleArtifactRefSchema.parse({
        id,
        workItemId: item.id,
        role,
        sha256: sha256Text(encodeLifecycleContent(role, item.schemaId, content)),
      });
      storeLifecycleRevision(db, ref, null, content, [sourceId, ...edgeIds]);
      if (selected === id) selectLifecycleRevision(db, ref, null);
      revisions.push(ref);
    }
    if (
      (item.stage === "AWAITING_SIGNOFF" ||
        (item.stage === "COMPLETE" && role === "R1") ||
        (item.stage in files && priorStagesForStage(item.stage as Output).includes(role))) &&
      selected === null
    )
      throw new TypeError("Missing current human decision for " + role);
  }
  if (refs.some((r) => r.role === "SOURCE")) throw new TypeError("Unexpected v7 SOURCE artifact");
  if (
    item.stage === "COMPLETE" &&
    !admittedTerminalR1Artifact(
      item,
      [],
      [],
      loadArtifactsForWorkItem(db, item.id),
      allowedR1CompletionsForSchema(item.schemaId),
      decisions,
    )
  )
    throw new TypeError("Missing terminal R1 decision");
  return { revisions, decisions: decisions.length, archived, sources: Object.fromEntries(sourceIds) };
}
