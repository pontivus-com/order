import { z } from "zod";
import { canonicalJson } from "../../src/core/canonical.ts";
import {
  ArtifactRefIdSchema,
  MarkdownTextSchema,
  WorkItemIdSchema,
  WorkItemSchema,
  type WorkItemSchemaId,
} from "../../src/core/contracts.ts";
import { parseLifecycleJson, SourceContentSchema, type SourceContent } from "../../src/core/lifecycle-content.ts";
import { pinnedMarkdownBlocks } from "../../src/core/markdown-blocks.ts";
import { sha256, sha256TextHex } from "../../src/shell/runtime.ts";

// v7 identified SOURCE by the WorkItem and exact source digest. Retain
// this mapping across preview, apply and interrupted retries.
export const sourceRevisionIdFor = (item: string, digest: string) => {
  const hex = sha256TextHex(canonicalJson(["order-v7-source", item, digest]));
  const variant = ((Number.parseInt(hex[16]!, 16) & 3) | 8).toString(16);
  return ArtifactRefIdSchema.parse(
    "artifact_" +
      hex.slice(0, 8) +
      "-" +
      hex.slice(8, 12) +
      "-4" +
      hex.slice(13, 16) +
      "-" +
      variant +
      hex.slice(17, 20) +
      "-" +
      hex.slice(20, 32),
  );
};

const sections: Record<WorkItemSchemaId, string[]> = {
  "change-v3": ["Requested outcome", "Current context", "Constraints/non-goals", "Evidence/references"],
  "defect-v3": [
    "Observed behavior",
    "Expected behavior",
    "Reproduction/evidence",
    "Behavior that must remain unchanged",
    "Impact/context",
  ],
  "investigation-v2": ["Question", "Why it matters", "Known evidence/context", "Investigation boundary"],
  "audit-v2": ["Target under audit", "Governing authority/criteria", "Scope/exclusions", "Requested evidence/verdict"],
};

// The v7 title and outcome were read from top-level Markdown blocks. Fenced
// examples and nested headings must never contribute an outcome.
export function parseSource(markdown: string, workItemId: string): SourceContent {
  const parts = /^---\n([\s\S]+?)\n---\n([\s\S]+)$/.exec(MarkdownTextSchema.parse(markdown));
  if (!parts) throw new TypeError("Missing v7 WorkItem metadata");
  const { formatVersion, id, ...metadata } = z
    .looseObject({
      formatVersion: z.literal(1),
      id: WorkItemIdSchema,
    })
    .parse(parseLifecycleJson(parts[1]!));
  if (id !== workItemId || metadata.derivedFromWorkItemId === id || "body" in metadata || "title" in metadata)
    throw new TypeError("Conflicting v7 WorkItem metadata");
  const narrative = parts[2]!;
  const title = narrative.trimStart().split("\n", 1)[0]!;
  if (!title.startsWith("# ")) throw new TypeError("Missing v7 WorkItem title");
  const schemaId = WorkItemSchema.shape.schemaId.parse(metadata.schemaId);
  const headings = pinnedMarkdownBlocks(narrative).filter((b) => /^(ATX|Setext)Heading[12]$/.test(b.type));
  let previous = -1;
  let outcome: string | undefined;
  for (const name of sections[schemaId]) {
    const indices = headings.flatMap((b, i) => (narrative.slice(b.from, b.to) === "## " + name ? [i] : []));
    if (indices.length !== 1 || indices[0]! <= previous)
      throw new TypeError("Missing, duplicated or misplaced v7 section: " + name);
    previous = indices[0]!;
    if (name === "Requested outcome" || name === "Expected behavior")
      outcome = narrative.slice(headings[previous]!.to, headings[previous + 1]?.from).trim();
  }
  const source = SourceContentSchema.parse({
    ...metadata,
    formatVersion: formatVersion + 1,
    title: title.slice(2),
    body: outcome === undefined ? { narrative } : { outcome, narrative },
  });
  if (source.concernIds.some((value, i) => i > 0 && source.concernIds[i - 1]! >= value))
    throw new TypeError("Unsorted v7 concern IDs");
  return source;
}

export type Row = {
  id: string;
  projectId: string;
  repositoryRoot: string;
  title: string;
  origin: string;
  stage: string;
  status: string;
  outcome: string | null;
  archived: number;
  createdAt: string;
  concernIdsJson: string;
  schemaId: string;
  sourcePath: string;
  sourceSha256: string;
  derivedFromWorkItemId: string | null;
};
export const convertSource = (row: Row, files: Map<string, Uint8Array>, root: string) => {
  const { sourcePath, sourceSha256, concernIdsJson, archived, ...fields } = row;
  const folder = root + "/" + WorkItemIdSchema.parse(row.id) + "/";
  if (sourcePath !== folder + "work-request.md") throw new TypeError("Foreign or missing source path");
  const bytes = files.get(sourcePath);
  if (!bytes) throw new TypeError("Database-only WorkItem, missing " + sourcePath);
  if (sha256(bytes) !== sourceSha256) throw new TypeError("Conflicting source hash for " + sourcePath);
  const marker = files.get(folder + ".order-archived");
  if ((marker && new TextDecoder().decode(marker) !== "archived\n") || archived !== Number(!!marker))
    throw new TypeError("Conflicting archive marker");
  const source = parseSource(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes), row.id);
  const item = WorkItemSchema.parse({
    ...fields,
    sourceRevisionId: sourceRevisionIdFor(row.id, sourceSha256),
    archived: !!marker,
    concernIds: parseLifecycleJson(concernIdsJson),
  });
  if (
    item.schemaId !== source.schemaId ||
    item.title !== source.title ||
    item.projectId !== source.projectId ||
    item.derivedFromWorkItemId !== (source.derivedFromWorkItemId ?? null) ||
    canonicalJson(item.concernIds) !== canonicalJson(source.concernIds)
  )
    throw new TypeError("Database projection conflicts with v7 source metadata");
  if (["AWAITING_ACCEPTANCE", "EXECUTION"].includes(item.stage) || item.outcome === "CANDIDATE_DONE")
    throw new TypeError("A signed predecessor execution cannot become current execution or completion");
  return { item, source };
};
