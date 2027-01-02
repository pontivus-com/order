import { z } from "zod";
import { canonicalJson } from "./canonical.ts";
import {
  ArtifactRefIdSchema,
  AuthorityRefSchema,
  ConcernIdSchema,
  type LifecycleRole,
  LifecycleRoleSchema,
  MarkdownTextSchema,
  ProjectIdSchema,
  proposalContentIsExactUtf8,
  Sha256Schema,
  SignedTaskBlockSchema,
  settledStageWriteFenceFields,
  WorkItemIdSchema,
  type WorkItemSchemaId,
  WorkItemSchemaIdSchema,
  WorkItemTitleSchema,
} from "./contracts.ts";

const text = MarkdownTextSchema.refine((value) => value.trim().length > 0 && proposalContentIsExactUtf8(value));
const key = z
  .string()
  .regex(/^[^\s\p{Cc}]+$/u)
  .refine(proposalContentIsExactUtf8);
const ref = AuthorityRefSchema.pipe(key);
const distinct = (values: readonly string[]) => new Set(values).size === values.length;
const formatVersion = z.literal(2);
const narrative = text.optional();
const prose = z.strictObject({ narrative: text });
const deliverySchema = WorkItemSchemaIdSchema.extract(["change-v3", "defect-v3"]);
const source = {
  formatVersion,
  projectId: ProjectIdSchema,
  concernIds: z.array(ConcernIdSchema).refine(distinct).readonly(),
  derivedFromWorkItemId: WorkItemIdSchema.optional(),
  title: WorkItemTitleSchema.refine(proposalContentIsExactUtf8),
};
export const SourceContentSchema = z.discriminatedUnion("schemaId", [
  z.strictObject({ ...source, schemaId: deliverySchema, body: z.strictObject({ outcome: text, narrative }) }),
  z.strictObject({ ...source, schemaId: WorkItemSchemaIdSchema.exclude(deliverySchema.options), body: prose }),
]);
export type SourceContent = z.infer<typeof SourceContentSchema>;

const [delivery, inquiry] = SourceContentSchema.options;
export const CreateSourceSchema = z.discriminatedUnion("schemaId", [
  delivery.omit({ formatVersion: true }),
  inquiry.omit({ formatVersion: true }),
]);
export type CreateSource = z.infer<typeof CreateSourceSchema>;
const writeFence = {
  expectedRunId: settledStageWriteFenceFields.expectedRunId,
  expectedRunEventSequence: settledStageWriteFenceFields.expectedRunEventSequence,
  discardProposalEventId: settledStageWriteFenceFields.discardProposalEventId.optional(),
};
const save = z.strictObject({ expectedBaseRevisionId: ArtifactRefIdSchema, content: SourceContentSchema });
export const SaveSourceSchema = z.union([save, save.extend(writeFence)]);
const saveOutput = save.extend({ content: z.unknown() });
export const SaveOutputSchema = z.union([saveOutput, saveOutput.extend(writeFence)]);
export type SaveSource = z.infer<typeof SaveSourceSchema>;

const requirement = z.strictObject({
  id: key,
  statement: text,
  disposition: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("LOCAL") }),
    z.strictObject({ kind: z.enum(["REFERENCE", "DELTA"]), authorityRef: ref }),
  ]),
});
export const R2BodySchema = z.strictObject({
  requirements: z
    .array(requirement)
    .min(1)
    .refine((rows) => distinct(rows.map((row) => row.id)))
    .readonly(),
  narrative,
});
export type R2Body = z.infer<typeof R2BodySchema>;

const binding = z.strictObject({ taskId: key, acceptanceRef: ref });
const coverage = z.discriminatedUnion("kind", [
  z.strictObject({
    requirementId: key,
    kind: z.literal("DELEGATED"),
    bindings: z
      .array(binding)
      .min(1)
      .refine((rows) => distinct(rows.map(canonicalJson)))
      .readonly(),
  }),
  z.strictObject({ requirementId: key, kind: z.literal("DOCUMENT_ONLY"), reason: text }),
]);
export const PlanBodySchema = z
  .strictObject({
    taskBlock: SignedTaskBlockSchema,
    coverage: z
      .array(coverage)
      .min(1)
      .refine((rows) => distinct(rows.map((row) => row.requirementId)))
      .readonly(),
    narrative,
  })
  .refine(({ taskBlock, coverage }) => {
    const expected = new Set(
      taskBlock.tasks.flatMap((task) =>
        task.acceptanceRefs.map((acceptanceRef) => canonicalJson({ taskId: task.id, acceptanceRef })),
      ),
    );
    const bound = new Set(coverage.flatMap((row) => (row.kind === "DELEGATED" ? row.bindings.map(canonicalJson) : [])));
    return expected.size === bound.size && [...expected].every((pair) => bound.has(pair));
  }, "delegated bindings must match signed task criteria");
export type PlanBody = z.infer<typeof PlanBodySchema>;

const subject = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(["AUTHORITY", "SCOPE", "PACKAGE"]) }),
  z.strictObject({ kind: z.literal("REQUIREMENT"), requirementId: key }),
  z.strictObject({ kind: z.literal("TASK"), taskId: key }),
  z.strictObject({ kind: z.literal("EDGE"), taskId: key, prerequisiteId: key }),
]);
const editable = LifecycleRoleSchema.extract(["R1", "R2", "DESIGN", "PLAN"]);
const owner = z.enum(["SOURCE", ...editable.options, "EXTERNAL_AUTHORITY", "HUMAN_DECISION"]);
const field = z.enum([
  "body",
  "narrative",
  "requirements",
  "statement",
  "taskBlock",
  "tasks",
  "objective",
  "scope",
  "exclusions",
  "coverage",
  "reason",
  "acceptanceRefs",
  "authorityRefs",
  "criterionProofs",
  "changeSurface",
  "operationIds",
  "gateIds",
  "concernIds",
  "dependsOn",
]);
const segment = z.union([
  z.strictObject({ field }),
  z.strictObject({ requirementId: key }),
  z.strictObject({ taskId: key }),
  z.strictObject({ acceptanceRef: ref }),
  z.strictObject({ member: text }),
]);
const location = z
  .strictObject({
    owner: editable,
    artifactRefId: ArtifactRefIdSchema,
    baseSha256: Sha256Schema,
    path: z.array(segment).min(1).readonly(),
    start: z.int().nonnegative(),
    end: z.int().positive(),
  })
  .refine((value) => value.start < value.end);
const target = z.strictObject({
  owner,
  key,
  field: z
    .enum([
      ...field.options,
      "id",
      "disposition",
      "kind",
      "authorityRef",
      "bindings",
      "requirementId",
      "taskId",
      "acceptanceRef",
      "targets",
      "version",
      "projectId",
      "derivedFromWorkItemId",
      "schemaId",
      "title",
      "outcome",
      "formatVersion",
    ])
    .optional(),
});
const finding = z
  .strictObject({
    id: key,
    owner,
    explanation: text,
    evidence: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("TEXT"), locations: z.array(location).min(1).readonly() }),
      z.strictObject({ kind: z.literal("STRUCTURAL"), target }),
    ]),
  })
  .refine(({ owner, evidence }) =>
    evidence.kind === "TEXT"
      ? evidence.locations.every((item) => item.owner === owner)
      : evidence.target.owner === owner,
  );
const check = z.strictObject({
  subjects: z.array(subject).min(1).readonly(),
  evidence: text,
  findingIds: z.array(key).refine(distinct).readonly(),
});
export const ReviewSchema = z
  .strictObject({
    checks: z.array(check).min(1).readonly(),
    findings: z.array(finding).readonly(),
    narrative,
  })
  .refine(({ checks, findings }) => {
    const subjects = checks.flatMap((check) => check.subjects);
    const cited = new Set(checks.flatMap((check) => check.findingIds));
    return (
      distinct(subjects.map(canonicalJson)) &&
      ["AUTHORITY", "SCOPE", "PACKAGE"].every((kind) => subjects.some((item) => item.kind === kind)) &&
      distinct(findings.map((item) => item.id)) &&
      cited.size === findings.length &&
      findings.every((item) => cited.has(item.id))
    );
  }, "incomplete or duplicate review subjects and findings");
export type Review = z.infer<typeof ReviewSchema>;
export type ReviewLocation = z.infer<typeof location>;
export type StructuralTarget = z.infer<typeof target>;
export { editable as EditableRoleSchema };

const output = <T extends z.ZodType>(body: T) =>
  z.strictObject({
    formatVersion,
    authorityRefs: z.array(ref).refine(distinct).readonly(),
    body,
  });
export const PlanContentSchema = output(PlanBodySchema);
export const lifecycleSchemas = {
  SOURCE: SourceContentSchema,
  R1: output(prose),
  R2: output(R2BodySchema),
  DESIGN: output(prose),
  PLAN: PlanContentSchema,
  R3: output(ReviewSchema),
} satisfies Record<LifecycleRole, z.ZodType>;
export type LifecycleContentByRole = { [R in LifecycleRole]: z.infer<(typeof lifecycleSchemas)[R]> };
export type LifecycleContent = LifecycleContentByRole[LifecycleRole];

export function parseLifecycleContent<R extends LifecycleRole>(
  role: R,
  schemaId: WorkItemSchemaId | undefined,
  value: unknown,
): LifecycleContentByRole[R] {
  LifecycleRoleSchema.parse(role);
  if (role !== "SOURCE") {
    WorkItemSchemaIdSchema.parse(schemaId);
    if (role !== "R1") deliverySchema.parse(schemaId);
  }
  const content = lifecycleSchemas[role].parse(value);
  if ("schemaId" in content && schemaId !== undefined && content.schemaId !== schemaId)
    throw new TypeError("SOURCE schema mismatch");
  return content as LifecycleContentByRole[R];
}

// Scan only string boundaries and container scopes. Native JSON.parse owns syntax.
export function parseLifecycleJson(raw: string): unknown {
  if (!proposalContentIsExactUtf8(raw)) throw new TypeError("invalid lifecycle encoding");
  const stack: (Set<string> | null)[] = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === "{" || c === "[") {
      if (stack.length >= 32) throw new TypeError("lifecycle content exceeds schema nesting");
      stack.push(c === "{" ? new Set() : null);
    } else if (c === "}" || c === "]") stack.pop();
    else if (c === '"') {
      const start = i;
      while (++i < raw.length && raw[i] !== '"') if (raw[i] === "\\") i++;
      let next = i + 1;
      while (next < raw.length && /[ \t\r\n]/.test(raw[next]!)) next++;
      const names = stack.at(-1);
      if (names && raw[next] === ":") {
        const name: string = JSON.parse(raw.slice(start, i + 1));
        if (names.has(name)) throw new TypeError("duplicate lifecycle member");
        names.add(name);
      }
    }
  }
  return JSON.parse(raw);
}

export const decodeLifecycleContent = <R extends LifecycleRole>(
  role: R,
  schemaId: WorkItemSchemaId | undefined,
  raw: string,
) => parseLifecycleContent(role, schemaId, parseLifecycleJson(raw));
export const encodeLifecycleContent = (
  role: LifecycleRole,
  schemaId: WorkItemSchemaId | undefined,
  value: unknown,
): string => canonicalJson(parseLifecycleContent(role, schemaId, value));
