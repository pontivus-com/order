import { canonicalJson } from "../../src/core/canonical.ts";
import { type LifecycleArtifactRef, type WorkItemSchemaId, SignedTaskBlockSchema } from "../../src/core/contracts.ts";
import { admitSignedTaskBlockForSchema, requireRequirementCoverage } from "../../src/core/execution.ts";
import {
  lifecycleSchemas,
  parseLifecycleContent,
  parseLifecycleJson,
  type LifecycleContent,
} from "../../src/core/lifecycle-content.ts";
import { pinnedMarkdownBlocks } from "../../src/core/markdown-blocks.ts";
import { requireReviewCoverage, requireReviewEvidence } from "../../src/core/readiness-evidence.ts";

const ledger = (text: string) => {
  const headings = pinnedMarkdownBlocks(text).filter((block) => /^(ATX|Setext)Heading[12]$/.test(block.type));
  const indices = headings.flatMap((block, i) =>
    text.slice(block.from, block.to) === "## Functional authority disposition ledger" ? [i] : [],
  );
  if (indices.length !== 1) throw new TypeError("Missing or ambiguous R2 disposition ledger");
  const i = indices[0]!;
  const lines = text
    .slice(headings[i]!.to, headings[i + 1]?.from)
    .trim()
    .split("\n");
  const cells = (line: string) => {
    const match = /^\|([^|]*)\|([^|]*)\|([^|]*)\|$/.exec(line.trim());
    if (!match) throw new TypeError("Malformed R2 ledger row");
    return match.slice(1).map((value) => value.trim());
  };
  if (
    cells(lines[0]!).join("|") !== "Requirement|Disposition|Canonical owner" ||
    !cells(lines[1] ?? "").every((cell) => /^:?-{3,}:?$/.test(cell))
  )
    throw new TypeError("Invalid R2 ledger header");
  const requirements = [];
  let ended = false;
  for (const line of lines.slice(2)) {
    if (!line.includes("|")) {
      ended = true;
      continue;
    }
    if (ended) throw new TypeError("Noncontiguous R2 ledger");
    const [statement, kind, authorityRef] = cells(line);
    if (!statement || authorityRef.startsWith("WF-FR-")) throw new TypeError("Invalid R2 requirement or owner");
    requirements.push({
      id: statement.split(/\s+/, 1)[0],
      statement,
      disposition: kind === "LOCAL" ? { kind } : { kind, authorityRef },
    });
  }
  return { requirements, narrative: text };
};

type Upstream = ReadonlyMap<string, { ref: LifecycleArtifactRef; content: LifecycleContent }>;

export function convertOutput(
  schema: WorkItemSchemaId,
  role: Exclude<LifecycleArtifactRef["role"], "SOURCE">,
  text: string,
  bases: Upstream,
) {
  const template = role === "R3" ? "delivery-r3-v3" : schema.split("-")[0] + "-" + role.toLowerCase() + "-v2";
  const header = /^<!-- Order template: ([^;]+); authority: (.+) -->$/.exec(text.split("\n", 1)[0]!);
  if (!header || header[1] !== template) throw new TypeError("Expected v7 output template " + template);
  const authorityRefs = header[2]!.split(",").map((ref) => {
    const decoded = decodeURIComponent(ref.trim());
    if (encodeURIComponent(decoded) !== ref.trim()) throw new TypeError("Invalid authority reference");
    return decoded;
  });
  const envelope = { formatVersion: 2, authorityRefs };
  if (role === "R1" || role === "DESIGN")
    return parseLifecycleContent(role, schema, { ...envelope, body: { narrative: text } });
  if (role === "R2") return parseLifecycleContent(role, schema, { ...envelope, body: ledger(text) });
  const requirements = lifecycleSchemas.R2.parse(bases.get("R2")?.content);
  const blocks = pinnedMarkdownBlocks(text);
  const fence = (name: string, from = 0, to = text.length) => {
    const matches = blocks
      .filter((b) => b.type === "FencedCode" && b.from >= from && b.to <= to)
      .map((b) => text.slice(b.from, b.to))
      .filter((block) => block.split("\n", 1)[0]!.trim() === "```" + name && block.trimEnd().endsWith("```"));
    if (matches.length !== 1) throw new TypeError("Missing or ambiguous explicit " + name + " evidence in " + role);
    return parseLifecycleJson(matches[0]!.trimEnd().slice(matches[0]!.indexOf("\n"), -3));
  };
  if (role === "PLAN") {
    const taskBlock = admitSignedTaskBlockForSchema(
      schema,
      SignedTaskBlockSchema.parse(fence("order-tasks")),
      "REVIEW",
    );
    const bound = new Set<string>();
    const coverage = requirements.body.requirements.map(({ id, disposition }) => {
      const bindings = taskBlock.tasks.flatMap((task) =>
        task.acceptanceRefs.flatMap((acceptanceRef) => {
          if (acceptanceRef !== id && (disposition.kind === "LOCAL" || acceptanceRef !== disposition.authorityRef))
            return [];
          const pair = canonicalJson([task.id, acceptanceRef]);
          if (bound.has(pair)) throw new TypeError("Ambiguous PLAN criterion for " + id);
          bound.add(pair);
          return [{ taskId: task.id, acceptanceRef }];
        }),
      );
      if (!bindings.length) throw new TypeError("Missing explicit PLAN criterion for " + id);
      return { requirementId: id, kind: "DELEGATED", bindings };
    });
    const plan = parseLifecycleContent(role, schema, { ...envelope, body: { taskBlock, coverage, narrative: text } });
    requireRequirementCoverage(
      schema,
      canonicalJson(requirements),
      canonicalJson(bases.get("DESIGN")!.content),
      plan.body,
    );
    return plan;
  }
  // Prose or a CLEAR verdict alone never proves a typed assessment.
  const headings = blocks.filter((b) => /^(ATX|Setext)Heading[12]$/.test(b.type));
  const evidence = headings.flatMap((b, i) => (text.slice(b.from, b.to) === "## Evidence" ? [i] : []));
  if (evidence.length !== 1) throw new TypeError("Missing or ambiguous R3 Evidence section");
  const index = evidence[0]!;
  const body = fence("json", headings[index]!.to, headings[index + 1]?.from);
  const review = parseLifecycleContent(role, schema, { ...envelope, body });
  requireReviewCoverage(review.body, requirements.body, lifecycleSchemas.PLAN.parse(bases.get("PLAN")?.content).body);
  requireReviewEvidence(review.body, bases);
  return review;
}
