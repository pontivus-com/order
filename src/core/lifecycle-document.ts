import type { SignedTaskDefinition } from "./contracts.ts";
import {
  type LifecycleContent,
  lifecycleSchemas,
  type R2Body,
  type Review,
  SourceContentSchema,
} from "./lifecycle-content.ts";
import { pinnedMarkdownBlocks } from "./markdown-blocks.ts";

const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join("\n\n");
const code = (text: string) => {
  if (!text.includes("`")) return "`" + text + "`";
  const fence = "`".repeat(1 + Array.from(text.matchAll(/`+/g)).reduce((max, m) => Math.max(max, m[0].length), 0));
  return fence + " " + text + " " + fence;
};
const list = (label: string, values?: readonly string[]) =>
  values?.length ? "- **" + label + "** — " + values.map(code).join(", ") : "";

const owner = {
  SOURCE: "Work request",
  R1: "Research",
  R2: "Requirements",
  DESIGN: "Design",
  PLAN: "Implementation plan",
  EXTERNAL_AUTHORITY: "Project authority",
  HUMAN_DECISION: "Decision required",
};

export const findingsMarkdown = (review: Review): string =>
  join(...review.findings.map((f) => join("### " + owner[f.owner] + " · " + code(f.id), f.explanation)));

const evidenceLabel = (field: string) => {
  const labels: Record<string, string> = {
    body: "Document",
    narrative: "Text",
    taskBlock: "Plan",
    tasks: "Tasks",
    dependsOn: "Dependencies",
    changeSurface: "Expected changes",
    acceptanceRefs: "Acceptance criteria",
    acceptanceRef: "Criterion",
    authorityRefs: "Authority",
    authorityRef: "Authority",
    concernIds: "Concerns",
    gateIds: "Checks",
    operationIds: "Operations",
    criterionProofs: "Proof",
    disposition: "Use of project requirement",
    bindings: "Coverage",
    requirementId: "Requirement",
    taskId: "Task",
    projectId: "Project",
    derivedFromWorkItemId: "Original request",
    schemaId: "Work type",
    formatVersion: "Edition",
  };
  return labels[field] ?? field[0]!.toUpperCase() + field.slice(1);
};

const assessment = (body: Review) =>
  join(
    findingsMarkdown(body),
    "## Review evidence",
    ...body.checks.map((check) => {
      const subjects = check.subjects.map((s) => {
        if ("requirementId" in s) return "Requirement " + code(s.requirementId);
        if ("prerequisiteId" in s) return code(s.taskId) + " depends on " + code(s.prerequisiteId);
        if ("taskId" in s) return "Task " + code(s.taskId);
        return { AUTHORITY: "Authority", SCOPE: "Scope", PACKAGE: "Package" }[s.kind];
      });
      return join("### " + subjects.join(", "), check.evidence, list("Findings", check.findingIds));
    }),
    ...body.findings.map(({ id, evidence }) =>
      join(
        "### Evidence for " + code(id),
        evidence.kind === "TEXT"
          ? evidence.locations
              .map((location) => {
                const path = location.path
                  .map((part) => ("field" in part ? evidenceLabel(part.field) : code(Object.values(part)[0])))
                  .join(" / ");
                return (
                  "- " + owner[location.owner] + " · " + path + " · characters " + location.start + "–" + location.end
                );
              })
              .join("\n")
          : join(
              owner[evidence.target.owner] + " · " + code(evidence.target.key),
              evidence.target.field && evidenceLabel(evidence.target.field),
            ),
      ),
    ),
  );

const authority = (d: R2Body["requirements"][number]["disposition"]) =>
  d.kind === "LOCAL"
    ? "Applies to this work only."
    : (d.kind === "REFERENCE" ? "Follows " : "Changes ") + code(d.authorityRef) + ".";

const taskTerms = (task: SignedTaskDefinition) =>
  [
    list("Scope", task.scope),
    list("Exclusions", task.exclusions),
    list("Depends on", task.dependsOn),
    list("Expected changes", task.changeSurface),
    list("Acceptance criteria", task.acceptanceRefs),
    list("Required checks", task.gateIds),
    list("Operations", task.operationIds),
    list("Authority", task.authorityRefs),
    list("Concerns", task.concernIds),
    ...(task.criterionProofs ?? []).map(
      (proof) =>
        "- **Proof for " +
        code(proof.acceptanceRef) +
        "** — " +
        (proof.targets
          .map((target) => (target.kind === "GATE" ? "Check " : "Operation ") + code(target.id))
          .join(", ") || "None"),
    ),
  ]
    .filter(Boolean)
    .join("\n");

// Each section is anchored to the original typed member. Only its prose can
// change in the buffer. Never parse a new ID, relationship or decision from it.
const sections = (content: LifecycleContent) => {
  const { body } = content;
  const parts = [];
  if ("requirements" in body)
    for (const r of body.requirements) {
      parts.push({ anchor: "## Requirement " + code(r.id), prose: r.statement, terms: authority(r.disposition) });
    }
  if ("taskBlock" in body) {
    for (const task of body.taskBlock.tasks) {
      parts.push({ anchor: "## Task " + code(task.id), prose: task.objective, terms: taskTerms(task) });
    }
    for (const row of body.coverage) {
      parts.push({
        anchor: "### Coverage for " + code(row.requirementId),
        prose: row.kind === "DOCUMENT_ONLY" ? row.reason : undefined,
        terms:
          row.kind === "DOCUMENT_ONLY"
            ? "Documentation only."
            : row.bindings.map((b) => "- Task " + code(b.taskId) + " · Criterion " + code(b.acceptanceRef)).join("\n"),
      });
    }
  }
  return parts;
};

function refuse(): never {
  throw new TypeError(
    "Order cannot match these changes to the saved document. Keep the section labels and links intact and edit the wording separately.",
  );
}

// Existing requests can already contain the exact outcome. Match only a
// unique complete span of top-level blocks, never a substring or heading name.
function embedded(narrative: string, outcome: string) {
  const start = narrative.indexOf(outcome);
  if (start < 0 || start !== narrative.lastIndexOf(outcome)) return;
  const end = start + outcome.length;
  const blocks = pinnedMarkdownBlocks(narrative);
  const first = blocks.findIndex((b) => b.from === start);
  const last = blocks.findIndex((b) => b.to === end);
  if (first < 0 || last < first) return;
  return {
    start,
    end,
    blocks: last - first + 1,
    before: first === 0 ? "" : narrative.slice(blocks[first - 1]!.from, start),
    after: last === blocks.length - 1 ? "" : narrative.slice(end, blocks[last + 1]!.to),
  };
}

const contextSeparator = "\n\n## Supporting context\n\n";
const references = (content: LifecycleContent) =>
  "authorityRefs" in content && content.authorityRefs.length ? "\n\n" + list("References", content.authorityRefs) : "";

export function lifecycleMarkdown(content: LifecycleContent): string {
  const { body } = content;
  if ("outcome" in body) {
    if (!body.narrative) return body.outcome;
    return embedded(body.narrative, body.outcome) ? body.narrative : body.outcome + contextSeparator + body.narrative;
  }
  return (
    join(
      body.narrative,
      "checks" in body ? assessment(body) : undefined,
      ...sections(content).map((part) => join(part.anchor, part.prose, part.terms)),
    ) + references(content)
  );
}

function uniqueOffset(text: string, anchor: string) {
  const position = text.indexOf(anchor);
  if (position < 0 || position !== text.lastIndexOf(anchor)) refuse();
  return position;
}

function editRequest(body: { outcome: string; narrative?: string }, edited: string) {
  if (!body.narrative) return { outcome: edited };
  const span = embedded(body.narrative, body.outcome);
  if (!span) {
    const split = uniqueOffset(edited, contextSeparator);
    return { outcome: edited.slice(0, split), narrative: edited.slice(split + contextSeparator.length) };
  }
  // A context-only edit can replace either neighbour. Prove continuity from
  // the other boundary and reject an outcome moved across a retained boundary.
  const retained = embedded(edited, body.outcome);
  if (retained) {
    if (span.before !== retained.before && span.after !== retained.after) refuse();
    if (span.before && edited.indexOf(span.before) >= retained.end) refuse();
    if (span.after && edited.slice(0, retained.start).includes(span.after)) refuse();
    return { outcome: body.outcome, narrative: edited };
  }
  // An edited outcome requires both boundaries. Do not silently absorb a new
  // context paragraph or leave an ambiguous second copy.
  const start = span.before ? uniqueOffset(edited, span.before) + span.before.length : 0;
  const end = span.after ? uniqueOffset(edited, span.after) : edited.length;
  const outcome = edited.slice(start, end).trim();
  if (start >= end || embedded(edited, outcome)?.blocks !== span.blocks) refuse();
  return { outcome, narrative: edited };
}

export function editLifecycleMarkdown(content: LifecycleContent, original: string, edited: string): LifecycleContent {
  if (original !== lifecycleMarkdown(content)) refuse();
  if (original === edited) return content;
  const { body } = content;
  if ("checks" in body) throw new TypeError("Readiness is read-only.");
  if (!edited.trim()) throw new TypeError("Enter document text before saving.");
  if ("schemaId" in content) {
    const next = SourceContentSchema.safeParse({
      ...content,
      body: "outcome" in body ? editRequest(body, edited) : { narrative: edited },
    }).data;
    if (!next) throw new TypeError("Keep the request and its supporting text nonempty and use valid Markdown.");
    if (lifecycleMarkdown(next) !== edited) refuse();
    return next;
  }
  const suffix = references(content);
  if (!edited.endsWith(suffix)) refuse();
  const text = edited.slice(0, edited.length - suffix.length);
  const rows = sections(content)
    .map((part, index) => ({
      ...part,
      index,
      offset: uniqueOffset(text, part.anchor + "\n\n"),
    }))
    .sort((a, b) => a.offset - b.offset);
  const narrative = rows.length ? text.slice(0, Math.max(0, rows[0]!.offset - 2)) : text;
  const prose = rows.map((part, i) => {
    const end = rows[i + 1] ? rows[i + 1]!.offset - 2 : text.length;
    const value = text.slice(part.offset + part.anchor.length + 2, end);
    const tail = part.terms && (part.prose === undefined ? "" : "\n\n") + part.terms;
    if (!value.endsWith(tail)) refuse();
    const next = value.slice(0, value.length - tail.length);
    if (part.prose === undefined ? next !== "" : !next.trim()) refuse();
    if (part.index !== i && next !== (part.prose ?? "")) refuse();
    return next;
  });
  const intro = narrative ? { narrative } : {};
  let next: LifecycleContent;
  if ("requirements" in body) {
    const requirements = rows.map((row, i) => ({ ...body.requirements[row.index]!, statement: prose[i]! }));
    next = lifecycleSchemas.R2.safeParse({ ...content, body: { ...intro, requirements } }).data ?? refuse();
  } else if ("taskBlock" in body) {
    const count = body.taskBlock.tasks.length;
    const tasks = rows
      .slice(0, count)
      .map(({ index }, i) => ({ ...(body.taskBlock.tasks[index] ?? refuse()), objective: prose[i]! }));
    const coverage = rows.slice(count).map(({ index }, i) => {
      const row = body.coverage[index - count] ?? refuse();
      return row.kind === "DELEGATED" ? row : { ...row, reason: prose[i + count]! };
    });
    next =
      lifecycleSchemas.PLAN.safeParse({
        ...content,
        body: { ...intro, taskBlock: { ...body.taskBlock, tasks }, coverage },
      }).data ?? refuse();
  } else next = lifecycleSchemas.R1.safeParse({ ...content, body: { narrative } }).data ?? refuse();
  if (lifecycleMarkdown(next) !== edited) refuse();
  return next;
}

export function changeRequirementAuthority(
  content: LifecycleContent,
  requirementId: string,
  kind: "LOCAL" | "REFERENCE" | "DELTA",
  authorityRef: string,
): LifecycleContent {
  const { body } = content;
  if (!("requirements" in body) || !body.requirements.some((r) => r.id === requirementId)) refuse();
  const requirements = body.requirements.map((r) =>
    r.id === requirementId ? { ...r, disposition: kind === "LOCAL" ? { kind } : { kind, authorityRef } } : r,
  );
  return lifecycleSchemas.R2.safeParse({ ...content, body: { ...body, requirements } }).data ?? refuse();
}
