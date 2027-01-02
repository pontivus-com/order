import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { z } from "zod";
import {
  CandidateReviewEventPayloadSchema,
  EvidenceRefSchema,
  ExternalArtifactRefSchema,
  GitCommitSchema,
  RepositoryPathSchema,
  RunEventIdSchema,
  RunIdSchema,
  type WorkItem,
} from "../../src/core/contracts.ts";
import { parseLifecycleJson } from "../../src/core/lifecycle-content.ts";
import { readRetainedOrderAuthority } from "../../src/shell/authority-bytes.ts";
import {
  gitText,
  readCommittedFile,
  readCommittedFileIfPresent,
  retainHistoricalGit,
  verifyCommit,
} from "../../src/shell/repository.ts";
import { readRunEvidenceBytes, sha256 } from "../../src/shell/runtime.ts";
import { loadApprovalsForWorkItem } from "../../src/shell/sqlite.ts";
import { type Project, save } from "./inventory.ts";
import type { Row } from "./source.ts";

type Ref = {
  id: string;
  workItemId: string;
  repositoryPath: string;
  role: string;
  authorityLayer: string | null;
  sha256: string;
  gitCommit: string | null;
  orderSourceJson: string | null;
};
const key = (path: string, digest: string, commit: string | null) => JSON.stringify([path, digest, commit]);
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

const proposal = z.object({
  role: z.string(),
  authorityLayer: z.string().nullable(),
  targetPath: RepositoryPathSchema,
  baseSha256: z.string().nullable(),
  supersedesProposalEventId: RunEventIdSchema.nullable(),
});
function checkEvidence(source: string, runId: string, value: unknown) {
  if (!value || typeof value !== "object") return;
  if ("relativePath" in value && "mediaType" in value) {
    const evidence = EvidenceRefSchema.parse(value);
    if (sha256(readRunEvidenceBytes(source, RunIdSchema.parse(runId), evidence.relativePath)) !== evidence.sha256)
      throw new TypeError("Invalid evidence for run " + runId);
  } else for (const member of Object.values(value)) checkEvidence(source, runId, member);
}

// Preserve the original event stream in the private v7 archive. No v7 provider
// session, executable task, approval or QA decision is replayed in the new store.
function checkEvents(db: Database, source: string, row: Row) {
  const events = db
    .query<{ id: string; runId: string; stage: string; eventJson: string }, [string]>(
      "SELECT e.id,e.runId,r.stage,e.eventJson FROM runEvents e JOIN runs r ON e.runId=r.id WHERE r.workItemId=?1 ORDER BY r.rowid,e.sequence",
    )
    .all(row.id);
  const outstanding = new Set<string>();
  const proposals = new Map<string, string>();
  const intents = new Set<string>();
  for (const { id, runId, stage, eventJson } of events) {
    const event = parseLifecycleJson(eventJson);
    if (!event || typeof event !== "object" || !("tag" in event)) throw new TypeError("Malformed v7 Run event");
    if (event.tag === "STAGE_SAVE_REQUESTED" || event.tag === "OPERATION_REQUESTED") outstanding.add(id);
    if (
      (event.tag === "STAGE_SAVE_ABORTED" ||
        event.tag === "STAGE_SAVE_COMPLETED" ||
        event.tag === "OPERATION_RESULT") &&
      "requestEventId" in event
    )
      outstanding.delete(String(event.requestEventId));
    if (event.tag === "ARTIFACT_PROPOSAL_CREATED") {
      const { supersedesProposalEventId: previous, ...target } = proposal.parse(event);
      const identity = JSON.stringify([stage, target]);
      if (previous !== null) {
        if (proposals.get(previous) !== identity || intents.has(previous))
          throw new TypeError("Unproved draft supersession: " + previous);
        proposals.delete(previous);
      }
      proposals.set(id, identity);
    }
    if (event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" && "proposalEventId" in event)
      intents.add(RunEventIdSchema.parse(event.proposalEventId));
    if (event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && "proposalEventId" in event) {
      const target = RunEventIdSchema.parse(event.proposalEventId);
      if (!proposals.delete(target)) throw new TypeError("Foreign proposal disposition: " + target);
      intents.delete(target);
    }
    checkEvidence(source, runId, event);
  }
  if (outstanding.size || proposals.size || intents.size)
    throw new TypeError("Unresolved effects: " + [...outstanding, ...proposals.keys(), ...intents].join(", "));
  for (const { eventJson } of db
    .query<{ eventJson: string }, [string]>(
      "SELECT eventJson FROM workItemDecisions WHERE workItemId=? AND json_extract(eventJson,'$.tag')='HISTORICAL_EVIDENCE'",
    )
    .all(row.id)) {
    const { runId, evidence } = z
      .object({ runId: RunIdSchema, evidence: z.array(EvidenceRefSchema) })
      .parse(parseLifecycleJson(eventJson));
    if (!db.query("SELECT 1 FROM runs WHERE id=? AND workItemId=?").get(runId, row.id))
      throw new TypeError("Foreign historical evidence owner: " + runId);
    checkEvidence(source, runId, evidence);
  }
  for (const { eventJson } of db
    .query<{ eventJson: string }, [string]>(
      "SELECT e.eventJson FROM candidateReviewEvents e JOIN approvals a ON e.approvalId=a.id WHERE a.workItemId=?",
    )
    .all(row.id)) {
    const event = CandidateReviewEventPayloadSchema.parse(parseLifecycleJson(eventJson));
    if ("evidence" in event && event.evidence.some((id) => !events.some((e) => e.id === id)))
      throw new TypeError("Missing or foreign QA evidence");
  }
}

export async function inspectHistory(db: Database, source: string, project: Project, row: Row) {
  const runs = db
    .query<{ id: string; baselineCommit: string; status: string }, [string]>(
      "SELECT id,baselineCommit,status FROM runs WHERE workItemId=?1",
    )
    .all(row.id);
  if (runs.some((r) => ["RUNNING", "WAITING_FOR_INPUT"].includes(r.status))) throw new TypeError("Unsettled Run");
  const approvals = loadApprovalsForWorkItem(db, row.id);
  if (
    db
      .query(
        "SELECT 1 FROM executionTasks t JOIN approvals a ON t.approvalId=a.id WHERE a.workItemId=?1 AND t.state='RUNNING'",
      )
      .get(row.id)
  )
    throw new TypeError("Running task");
  checkEvents(db, source, row);
  const commits = new Set([
    project.head,
    ...[...runs, ...approvals].map((r) => GitCommitSchema.parse(r.baselineCommit)),
  ]);
  const materials = new Map<string, Uint8Array>();
  const { repositoryRoot } = project;
  const refs = db.query<Ref, [string]>("SELECT * FROM artifactRefs WHERE workItemId=?1 ORDER BY id").all(row.id);
  const decisions = db
    .query<{ sourceSha256: string }, [string]>(
      "SELECT DISTINCT sourceSha256 FROM workItemDecisions WHERE workItemId=?1",
    )
    .all(row.id);
  const observe = async (path: string, digest: string, commit: string | null, retained?: Uint8Array) => {
    RepositoryPathSchema.parse(path);
    const identity = key(path, digest, commit);
    if (materials.has(identity)) return;
    let bytes = retained;
    if (!bytes && commit !== null) {
      commits.add(GitCommitSchema.parse(commit));
      bytes = await readCommittedFile(repositoryRoot, commit, path);
    } else if (!bytes) {
      bytes = project.files.get(path);
      if (!bytes || sha256(bytes) !== digest) {
        // An uncommitted reference can still be proved by its exact historical
        // path and digest. Never substitute a different revision of that path.
        const history = await gitText(
          repositoryRoot,
          ["--literal-pathspecs", "log", "--all", "--format=%H", "--", path],
          { GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" },
        );
        for (const revision of history.split("\n").filter(Boolean)) {
          const candidate = await readCommittedFileIfPresent(repositoryRoot, GitCommitSchema.parse(revision), path);
          if (candidate && sha256(candidate) === digest) {
            bytes = candidate;
            commits.add(revision);
            break;
          }
        }
      }
    }
    if (!bytes || sha256(bytes) !== digest)
      throw new TypeError("Missing exact predecessor bytes: " + path + " " + digest);
    materials.set(identity, bytes);
  };
  for (const { orderSourceJson, ...ref } of refs) {
    const retained =
      orderSourceJson === null
        ? undefined
        : readRetainedOrderAuthority(
            source,
            ExternalArtifactRefSchema.parse({ ...ref, orderSource: parseLifecycleJson(orderSourceJson) }),
          );
    await observe(ref.repositoryPath, ref.sha256, ref.gitCommit, retained);
  }
  for (const approval of approvals) {
    await observe(row.sourcePath, approval.sourceSha256, approval.baselineCommit);
    for (const [role, id] of [
      ["PLAN", approval.planArtifactRefId],
      ["R3", approval.r3ArtifactRefId],
    ]) {
      const ref = refs.find((r) => r.id === id && r.role === role);
      if (!ref) throw new TypeError("Foreign historical " + role + " in " + approval.id);
      await observe(ref.repositoryPath, ref.sha256, approval.baselineCommit);
    }
  }
  for (const decision of decisions) await observe(row.sourcePath, decision.sourceSha256, null);
  for (const commit of commits)
    if ((await verifyCommit(repositoryRoot, commit)) !== commit)
      throw new TypeError("Missing exact Git commit " + commit);
  const read = (path: string, digest: string, commit: string | null) => {
    const bytes = materials.get(key(path, digest, commit)) ?? project.files.get(path);
    if (!bytes || sha256(bytes) !== digest) throw new TypeError("Unproved material " + path + " " + digest);
    return utf8.decode(bytes);
  };
  const drafts = Array.from(project.files)
    .filter(
      ([path, bytes]) =>
        path.startsWith(project.root + "/" + row.id + "/") &&
        path !== row.sourcePath &&
        !path.endsWith("/.order-archived") &&
        !refs.some((ref) => ref.repositoryPath === path && ref.sha256 === sha256(bytes)),
    )
    .map(([path]) => path);
  return { commits, read, archive: { runs, approvals, drafts, commits: [...commits].sort() } };
}

export async function preserveProject(
  source: string,
  original: string,
  project: Project,
  items: WorkItem[],
  commits: Set<string>,
) {
  const destination = join(original, "projects", project.projectId);
  for (const [path, bytes] of project.files) save(join(destination, path), bytes);
  if (items.length) await retainHistoricalGit(source, original, items[0]!, [...commits]);
}
