import { canonicalJson } from "./canonical.ts";
import { type LifecycleArtifactRef, proposalContentIsExactUtf8, SignedTaskBlockSchema } from "./contracts.ts";
import {
  type LifecycleContent,
  type PlanBody,
  type R2Body,
  type Review,
  type ReviewLocation,
  type StructuralTarget,
  EditableRoleSchema,
  PlanBodySchema,
} from "./lifecycle-content.ts";

export function requireReviewCoverage(review: Review, requirements: R2Body, plan: PlanBody) {
  const expected = [
    { kind: "AUTHORITY" },
    { kind: "SCOPE" },
    { kind: "PACKAGE" },
    ...requirements.requirements.map(({ id }) => ({ kind: "REQUIREMENT", requirementId: id })),
    ...plan.taskBlock.tasks.flatMap(({ id, dependsOn }) => [
      { kind: "TASK", taskId: id },
      ...dependsOn.map((prerequisiteId) => ({ kind: "EDGE", taskId: id, prerequisiteId })),
    ]),
  ]
    .map(canonicalJson)
    .sort();
  const actual = review.checks.flatMap((check) => check.subjects.map(canonicalJson)).sort();
  if (canonicalJson(actual) !== canonicalJson(expected))
    throw new TypeError("R3 must assess every required subject exactly once");
}

function citedTarget(content: LifecycleContent, path: ReviewLocation["path"]): unknown {
  let value: unknown = content;
  for (const step of path) {
    if ("field" in step) {
      if (!value || typeof value !== "object" || Array.isArray(value) || !Object.hasOwn(value, step.field))
        return undefined;
      value = Reflect.get(value, step.field);
    } else {
      if (!Array.isArray(value)) return undefined;
      const matches = value.filter((item) => {
        if ("member" in step) return item === step.member;
        if (!item || typeof item !== "object") return false;
        if ("taskId" in step) return item.id === step.taskId && "objective" in item;
        if ("requirementId" in step)
          return item.requirementId === step.requirementId || (item.id === step.requirementId && "statement" in item);
        return item.acceptanceRef === step.acceptanceRef;
      });
      if (matches.length !== 1) return undefined;
      value = matches[0];
    }
  }
  return value;
}

function citedValue(content: LifecycleContent, path: ReviewLocation["path"]): string | undefined {
  const value = citedTarget(content, path);
  return typeof value === "string" ? value : undefined;
}

function correctedValues(
  original: LifecycleContent,
  content: LifecycleContent,
  citation: ReviewLocation,
  review: Review,
): string[] {
  const { path } = citation;
  const last = path.at(-1);
  if (last && "member" in last) {
    // A scalar is its own key. Compare the cited set under its stable
    // parent, never positions. A deletion alone cannot repair a member.
    const parent = path.slice(0, -1);
    const before = citedTarget(original, parent);
    const after = citedTarget(content, parent);
    if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length) return [];
    const cited = new Set<string>();
    for (const { evidence } of review.findings) {
      if (evidence.kind !== "TEXT") continue;
      for (const item of evidence.locations) {
        const step = item.path.at(-1);
        if (
          item.owner === citation.owner &&
          step &&
          "member" in step &&
          canonicalJson(item.path.slice(0, -1)) === canonicalJson(parent)
        )
          cited.add(step.member);
      }
    }
    if (before.some((member) => cited.has(member) === after.includes(member))) return [];
    const added = after.filter((member) => !before.includes(member));
    return added.length === cited.size && added.every((member) => typeof member === "string") ? added : [];
  }
  const value = citedValue(content, path);
  return value === undefined ? [] : [value];
}

export function reviewPassage(
  review: Review,
  base: { owner: ReviewLocation["owner"]; artifactRefId: string; baseSha256: string },
  content: LifecycleContent,
  passage: string,
) {
  const matches = review.findings.flatMap(({ evidence }) =>
    evidence.kind === "TEXT"
      ? evidence.locations.filter(
          (item) =>
            item.owner === base.owner &&
            item.artifactRefId === base.artifactRefId &&
            item.baseSha256 === base.baseSha256 &&
            citedValue(content, item.path)?.slice(item.start, item.end) === passage,
        )
      : [],
  );
  if (matches.length !== 1) throw new TypeError("Scope passage must identify one cited field in the offered base");
  const { owner, start, end } = matches[0];
  return { owner, start, end };
}

function structuralValue(content: LifecycleContent, location: StructuralTarget) {
  const { key, field } = location;
  const body = content.body;
  if (key === location.owner) {
    if (field === undefined) return content;
    if (Object.hasOwn(content, field)) return Reflect.get(content, field);
    if (Object.hasOwn(body, field) || field === "narrative") return Reflect.get(body, field);
    if ("taskBlock" in body && Object.hasOwn(body.taskBlock, field)) return Reflect.get(body.taskBlock, field);
  } else if ("requirements" in body) {
    const row = body.requirements.find((entry) => entry.id === key);
    if (row) {
      if (field === undefined) return row;
      if (Object.hasOwn(row, field)) return Reflect.get(row, field);
      if (field === "authorityRef" || field === "kind") return Reflect.get(row.disposition, field);
    } else if (
      field === undefined &&
      body.requirements.some(({ disposition }) => disposition.kind !== "LOCAL" && disposition.authorityRef === key)
    )
      return key;
  } else if ("taskBlock" in body) {
    const task = body.taskBlock.tasks.find((entry) => entry.id === key);
    const row = body.coverage.find((entry) => entry.requirementId === key);
    if (task && row) throw new TypeError("Ambiguous structural target " + key);
    if (task && (!field || Object.hasOwn(SignedTaskBlockSchema.shape.tasks.unwrap().element.shape, field)))
      return field ? Reflect.get(task, field) : task;
    if (
      row &&
      (!field ||
        PlanBodySchema.shape.coverage.unwrap().element.options.some((variant) => Object.hasOwn(variant.shape, field)))
    )
      return field ? Reflect.get(row, field) : row;
  }
  if (field === undefined && "authorityRefs" in content && content.authorityRefs.includes(key)) return key;
  throw new TypeError("Invalid structural target for " + location.owner + ": " + key);
}

export function requireReviewEvidence(
  review: Review,
  bases: ReadonlyMap<string, { ref: LifecycleArtifactRef; content: LifecycleContent }>,
  postimages?: ReadonlyMap<string, LifecycleContent>,
  registered: ReadonlySet<string> = new Set(),
  deviations: readonly { owner: string; start: number; end: number }[] = [],
) {
  const needed = new Set<string>();
  const unmatched = new Set(deviations);
  for (const { owner, evidence } of review.findings) {
    if (!EditableRoleSchema.safeParse(owner).success) {
      if (postimages) throw new TypeError("Independent human or authority correction required for " + owner);
      continue;
    }
    const base = bases.get(owner);
    if (!base || base.ref.role !== owner) throw new TypeError("Missing selected " + owner + " finding base");
    const replacement = postimages?.get(owner);
    if (evidence.kind === "STRUCTURAL") {
      const before = structuralValue(base.content, evidence.target);
      if (owner === "R2" && !evidence.target.field && registered.has(evidence.target.key)) continue;
      if (postimages) {
        if (!replacement) throw new TypeError("Missing correction for " + owner);
        const after = structuralValue(replacement, evidence.target);
        if (after === undefined || (before !== undefined && canonicalJson(before) === canonicalJson(after)))
          throw new TypeError("Unresolved structural finding for " + evidence.target.key);
      }
    } else
      for (const location of evidence.locations) {
        const { artifactRefId, baseSha256, path, start, end } = location;
        const value = citedValue(base.content, path);
        if (
          base.ref.id !== artifactRefId ||
          base.ref.sha256 !== baseSha256 ||
          !value ||
          end > value.length ||
          !value.slice(start, end).trim() ||
          !proposalContentIsExactUtf8(value.slice(start, end))
        )
          throw new TypeError("Invalid R3 location in " + owner);
        const passage = value.slice(start, end);
        for (const deviation of unmatched)
          if (deviation.owner === owner && deviation.start === start && deviation.end === end)
            unmatched.delete(deviation);
        if (replacement) {
          const values = correctedValues(base.content, replacement, location, review);
          // A detached quotation does not identify the cited span. Wrapping
          // the original field or swapping two intact blocks leaves it unchanged.
          if (
            !values.length ||
            values.some(
              (after) =>
                after.slice(start, end) === passage ||
                after.includes(value) ||
                (after.length === value.length && after.includes(passage) && (value + value).includes(after)),
            )
          )
            throw new TypeError("Missing member or unchanged cited text in " + owner);
        }
      }
    needed.add(owner);
    if (postimages && !replacement) throw new TypeError("Missing correction for " + owner);
  }
  if (unmatched.size) throw new TypeError("Scope deviation requires an exact cited field and selected base");
  if (postimages && [...postimages.keys()].some((key) => !needed.has(key)))
    throw new TypeError("Unrelated R3 correction");
}
