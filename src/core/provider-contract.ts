import {
  type AdmittedArtifactProposalTuple,
  AgentMessageFinalSchema,
  ProviderProposalSchema,
  type ArtifactRefId,
  artifactProposalMatchesAdmittedTuple,
  type CandidateReviewEventId,
  type EvidenceRef,
  evidenceRefsInPayload,
  type GateId,
  HumanInputRequestedSchema,
  type OperationClassification,
  type OperationId,
  qaAssessmentsAreAdmitted,
  readinessAssessmentSchema,
  type RepositoryPath,
  type ProviderPayload,
  ProviderPayloadSchema,
  RunEventPayloadSchema,
  type RunEventPayloadTag,
  type RunRole,
  type RunEventId,
  type Sha256,
  type StageCompletion,
  type WorkStage,
  z,
} from "./contracts.ts";
import { lifecycleSchemas, parseLifecycleJson } from "./lifecycle-content.ts";
import { reviewPassage } from "./readiness-evidence.ts";

const evidenceRefMatches = (left: EvidenceRef, right: EvidenceRef): boolean =>
  left.relativePath === right.relativePath && left.sha256 === right.sha256 && left.mediaType === right.mediaType;

export type RunEventPayloadJsonSchemaOptions = Readonly<{
  r3Correction?: true;
  readinessBases?: ReadonlyMap<ArtifactRefId, string>;
  readinessSources?: ReadonlyMap<RepositoryPath, Sha256>;
  scopeSourceRevisionId?: import("./contracts.ts").ArtifactRefId;
  stageBlockedOwningStage?: WorkStage;
  requireReviewerMinimumChange?: boolean;
  admittedProposalTuples?: readonly AdmittedArtifactProposalTuple[];
  /** Captured head of the admitted STAGE draft lineage for this turn. */
  draftHeadEventId?: RunEventId | null;
  qaFindingIds?: readonly CandidateReviewEventId[];
  /** Ordinary REVIEWER turns must not carry QA assessments at all. */
  forbidQaAssessments?: boolean;
  /** Exact current completion binding: owning stage, schema-permitted outcomes
   * and the captured offered ArtifactRef set (including R3 return documents). */
  stageCompletion?: Readonly<{
    stage: WorkStage;
    outcomes: readonly StageCompletion["outcome"][];
    offeredArtifactRefIds: readonly ArtifactRefId[];
  }>;
  /** Exact admitted ExecutionTask.gateIds for a mutating Run. */
  admittedGateIds?: readonly GateId[];
  /** Exact signed task operationIds admitted for this productive turn. Absence
   * (or an empty list) grants no OPERATION_REQUESTED capability at all. */
  admittedOperationIds?: readonly OperationId[];
  /** Signed classification per admitted operation id, from the manifest
   * operations record. Preserves the exact (id, class) pair instead of a
   * Cartesian product of independently chosen ids and classes. */
  admittedOperationClassById?: Readonly<Partial<Record<OperationId, OperationClassification>>>;
  /** Exact verified same-Run references offered in this productive turn. */
  admittedEvidenceRefs?: readonly EvidenceRef[];
  /** §40.4: an extended task's REVIEW_PASSED must carry criterion proof
   * citations. Historical tasks leave this unset and keep §38 semantics. */
  requireCriterionProofCitations?: boolean;
  /** Exact eligible proof-event RunEventIds offered to this reviewer turn from
   * the single core proof-eligibility decision. Citations outside this set are
   * unoffered/future/foreign and are refused before persistence. */
  admittedCriterionProofEventIds?: readonly RunEventId[];
}>;

const roleProviderTags: Readonly<Record<RunRole, readonly RunEventPayloadTag[]>> = {
  STAGE: [
    "AGENT_MESSAGE_FINAL",
    "HUMAN_INPUT_REQUESTED",
    "ARTIFACT_PROPOSAL_CREATED",
    "STAGE_OUTCOME_PROPOSED",
    "STAGE_COMPLETED",
    "OBSERVATION_RECORDED",
  ],
  BUILDER: [
    "AGENT_MESSAGE_FINAL",
    "TASK_ALREADY_SATISFIED",
    "GATE_CHECKPOINT_REQUESTED",
    "OPERATION_REQUESTED",
    "STAGE_BLOCKED",
    "OBSERVATION_RECORDED",
  ],
  // §40.3: REVIEWER may request only signed READ_ONLY operations; the class
  // narrowing is applied by the shared projection/decoder helper below, never
  // by expanding the tag allowlist or by tool semantics.
  REVIEWER: ["REVIEW_PASSED", "REVIEW_FAILED", "OPERATION_REQUESTED", "OBSERVATION_RECORDED"],
  REMEDIATOR: ["AGENT_MESSAGE_FINAL", "OPERATION_REQUESTED", "STAGE_BLOCKED", "OBSERVATION_RECORDED"],
};

export const providerTagsForRole = (
  role: RunRole,
  context: RunEventPayloadJsonSchemaOptions = {},
): readonly RunEventPayloadTag[] => {
  if (!context.r3Correction) {
    if (role === "STAGE" && context.stageCompletion?.stage === "R3")
      return roleProviderTags.STAGE.filter((tag) => tag !== "STAGE_COMPLETED" && tag !== "STAGE_OUTCOME_PROPOSED");
    return roleProviderTags[role];
  }
  if (
    role !== "STAGE" ||
    context.stageCompletion?.stage !== "R3" ||
    context.draftHeadEventId === undefined ||
    !context.admittedProposalTuples?.some((tuple) => tuple.role === "R3")
  )
    throw new TypeError("Readiness correction requires an admitted R3 turn");
  return ["ARTIFACT_PROPOSAL_CREATED", "AGENT_MESSAGE_FINAL"];
};

type AdmittedOperationTuple = Readonly<{
  operationId: OperationId;
  /** Always pinned: READ_ONLY for REVIEWER, the exact signed class otherwise.
   * No id is ever paired with more than one projected branch. */
  operationClass: OperationClassification;
}>;

/** Single canonical policy shared by the JSON-schema projection and the
 * runtime decoder. Derives exact (id, class) tuples from the signed task's
 * operationIds and role; no Cartesian product, prose or tool inference. */
const admittedOperationTuples = (
  role: RunRole,
  options: RunEventPayloadJsonSchemaOptions,
): readonly AdmittedOperationTuple[] => {
  const ids = options.admittedOperationIds;
  if (ids === undefined || ids.length === 0) return [];
  if (new Set(ids).size !== ids.length) throw new TypeError("admitted operation ids must be unique");
  const classes = options.admittedOperationClassById;
  return ids.flatMap((operationId): readonly AdmittedOperationTuple[] => {
    const signedClass = classes?.[operationId];
    // REVIEWER never gets a MUTATING operation, even when one is signed for a
    // mutating role; that id simply has no reviewer capability.
    if (role === "REVIEWER") {
      if (signedClass !== undefined && signedClass !== "READ_ONLY") return [];
      return [{ operationId, operationClass: "READ_ONLY" }];
    }
    // An admitted id without its signed class is a programming error in the
    // caller, not a licence to project an unpinned class enum.
    if (signedClass === undefined) {
      throw new TypeError(`admitted operation ${operationId} lacks a signed classification`);
    }
    return [{ operationId, operationClass: signedClass }];
  });
};

const providerEventSchemaOptionsForRole = (
  role: RunRole,
  context: RunEventPayloadJsonSchemaOptions = {},
): RunEventPayloadJsonSchemaOptions =>
  role === "STAGE"
    ? {
        stageCompletion: context.stageCompletion,
        readinessBases: context.readinessBases,
        readinessSources: context.readinessSources,
        r3Correction: context.r3Correction,
        scopeSourceRevisionId: context.scopeSourceRevisionId,
        admittedProposalTuples:
          context.stageCompletion?.stage === "R3"
            ? context.admittedProposalTuples?.filter((tuple) => tuple.role === "R3")
            : context.admittedProposalTuples,
        draftHeadEventId: context.draftHeadEventId,
        admittedEvidenceRefs: context.admittedEvidenceRefs ?? [],
      }
    : role === "REVIEWER"
      ? {
          requireReviewerMinimumChange: true,
          qaFindingIds: context.qaFindingIds,
          forbidQaAssessments: context.qaFindingIds === undefined,
          admittedOperationIds: context.admittedOperationIds,
          admittedOperationClassById: context.admittedOperationClassById,
          admittedEvidenceRefs: context.admittedEvidenceRefs ?? [],
          requireCriterionProofCitations: context.requireCriterionProofCitations,
          admittedCriterionProofEventIds: context.admittedCriterionProofEventIds,
        }
      : {
          stageBlockedOwningStage: "EXECUTION",
          admittedGateIds: context.admittedGateIds,
          admittedOperationIds: context.admittedOperationIds,
          admittedOperationClassById: context.admittedOperationClassById,
          admittedEvidenceRefs: context.admittedEvidenceRefs ?? [],
        };

export const providerEventJsonSchemaTextForRole = (
  role: RunRole,
  context: RunEventPayloadJsonSchemaOptions = {},
): string =>
  runEventPayloadJsonSchemaTextForTags(
    providerTagsForRole(role, context),
    providerEventSchemaOptionsForRole(role, context),
    role,
  );

export const providerEventSchemaForRole = (role: RunRole, context: RunEventPayloadJsonSchemaOptions = {}) =>
  runEventPayloadSchemaForTags(
    providerTagsForRole(role, context),
    providerEventSchemaOptionsForRole(role, context),
    role,
  );

export const providerEventIsAdmitted = (
  role: RunRole,
  payload: ProviderPayload | z.infer<typeof RunEventPayloadSchema>,
  context: RunEventPayloadJsonSchemaOptions = {},
): boolean => providerEventSchemaForRole(role, context).safeParse(payload).success;
const isJsonSchemaObject = (value: unknown): value is z.core.JSONSchema.JSONSchema =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Keep only object-valued schema properties; scalar keywords are set explicitly. */
const narrowJsonProperties = (schema: z.core.JSONSchema.JSONSchema): Record<string, z.core.JSONSchema.JSONSchema> => {
  const result: Record<string, z.core.JSONSchema.JSONSchema> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (isJsonSchemaObject(value)) result[key] = value;
  }
  return result;
};

const jsonSchemaTag = (branch: z.core.JSONSchema.JSONSchema): string | null => {
  const tag = branch.properties?.tag;
  if (!isJsonSchemaObject(tag) || typeof tag.const !== "string") return null;
  return tag.const;
};

const editOrder = readinessAssessmentSchema.shape.edits.unwrap().element.shape.owner.options;

const readinessCapture = (context: RunEventPayloadJsonSchemaOptions) => {
  const tuples = context.admittedProposalTuples?.filter((tuple) => tuple.role === "R3");
  const target = tuples?.[0];
  const bases = target?.editBases;
  const { draftHeadEventId, readinessSources } = context;
  if (
    context.stageCompletion?.stage !== "R3" ||
    tuples?.length !== 1 ||
    target?.authorityLayer !== null ||
    !bases ||
    draftHeadEventId === undefined ||
    context.scopeSourceRevisionId === undefined ||
    !readinessSources ||
    new Set(bases.map((base) => base.owner)).size !== bases.length ||
    new Set(bases.map((base) => base.artifactRefId)).size !== bases.length ||
    target.expectedBaseRevisionId === undefined
  )
    throw new TypeError("Missing or ambiguous Readiness capture");
  return { target, bases, draftHeadEventId, readinessSources };
};

const offeredOwners = (bases: AdmittedArtifactProposalTuple["editBases"]) =>
  editOrder.filter((owner) => bases?.some((base) => base.owner === owner));

export const readinessDocumentLabels = (context: RunEventPayloadJsonSchemaOptions): readonly string[] => [
  "R3",
  ...offeredOwners(readinessCapture(context).bases),
];

// Only the two headers with Order-owned fields differ from canonical events.
// Advertise and parse the same strict substitutions, then restore captured identities.
const readinessHeaderSchemas = (context: RunEventPayloadJsonSchemaOptions) => {
  const proposal = ProviderProposalSchema;
  const scope = proposal.shape.scopeEvidence.unwrap().omit({ sourceRevisionId: true });
  const selection = proposal.shape.registrationRequest.unwrap().unwrap().element.omit({ sourceSha256: true });
  const owners = offeredOwners(context.admittedProposalTuples?.find((tuple) => tuple.role === "R3")?.editBases);
  const sources = [...(context.readinessSources?.keys() ?? [])];
  return {
    ARTIFACT_PROPOSAL_CREATED: proposal.pick({ tag: true, rationale: true }).extend({
      text: AgentMessageFinalSchema.shape.text.regex(/\S/),
      evidence: AgentMessageFinalSchema.shape.evidence,
      result: context.r3Correction ? z.literal("FINDINGS") : readinessAssessmentSchema.shape.result,
      edits: z.array(owners.length ? z.enum(owners) : z.never()).max(owners.length),
      deviations: z.array(
        z.strictObject({ owner: owners.length ? z.enum(owners) : z.never(), passage: z.string().regex(/\S/) }),
      ),
      registrationRequest: sources.length
        ? z
            .array(selection.extend({ source: z.enum(sources) }))
            .min(1)
            .optional()
        : z.never().optional(),
    }),
    HUMAN_INPUT_REQUESTED: HumanInputRequestedSchema.extend({
      scopeEvidence: context.scopeSourceRevisionId
        ? scope.extend({ deviations: z.array(scope.shape.deviations.unwrap().element).max(0) })
        : z.never().optional(),
    }),
  };
};

export const assembleReadinessEvents = (
  context: RunEventPayloadJsonSchemaOptions,
  header: unknown,
  bodies: readonly Readonly<{ owner: string; content: string }>[],
): readonly ProviderPayload[] => {
  const { target, bases, draftHeadEventId, readinessSources } = readinessCapture(context);
  const schemas = readinessHeaderSchemas(context);
  const allowed = providerTagsForRole("STAGE", context);
  const entries = z
    .array(z.looseObject({ tag: z.enum(allowed) }))
    .min(1)
    .parse(header);
  const proposals = entries.filter((entry) => entry.tag === "ARTIFACT_PROPOSAL_CREATED");
  if (proposals.length > 1) throw new TypeError("Multiple Readiness proposals");
  const proposal = proposals.length ? schemas.ARTIFACT_PROPOSAL_CREATED.parse(proposals[0]) : undefined;
  const owners = proposal?.edits ?? [];
  const citations = proposal?.deviations ?? [];
  if (
    proposal &&
    (entries.some((e) => e.tag === "HUMAN_INPUT_REQUESTED" || e.tag === "AGENT_MESSAGE_FINAL") ||
      (proposal.result === "CLEAR" && (owners.length || proposal.registrationRequest || citations.length)))
  )
    throw new TypeError("Contradictory Readiness header");
  const expected = proposal ? ["R3", ...owners] : [];
  const positions = bodies.map(({ owner }) => expected.indexOf(owner));
  if (
    owners.some((owner, i) => i > 0 && editOrder.indexOf(owner) <= editOrder.indexOf(owners[i - 1])) ||
    positions.some((pos, i) => pos < 0 || (i > 0 && pos <= positions[i - 1]))
  )
    throw new TypeError("Unexpected or unordered Readiness document");
  const final =
    proposal &&
    providerEventSchemaForRole("STAGE", context).parse({
      tag: "AGENT_MESSAGE_FINAL",
      text: proposal.text,
      evidence: proposal.evidence,
    });
  if (bodies.length < expected.length) {
    const canonical = providerEventSchemaForRole("STAGE", context);
    for (const entry of entries) if (entry.tag !== "ARTIFACT_PROPOSAL_CREATED") canonical.parse(entry);
    throw Object.assign(new TypeError("Missing declared Readiness document"), { missingReadinessBody: true });
  }
  return entries.flatMap((entry): ProviderPayload | ProviderPayload[] => {
    if (entry.tag !== "ARTIFACT_PROPOSAL_CREATED" && entry.tag !== "HUMAN_INPUT_REQUESTED")
      return ProviderPayloadSchema.parse(entry);
    if (entry.tag === "HUMAN_INPUT_REQUESTED") {
      const value = schemas.HUMAN_INPUT_REQUESTED.parse(entry);
      return ProviderPayloadSchema.parse({
        ...value,
        scopeEvidence: { ...value.scopeEvidence, sourceRevisionId: context.scopeSourceRevisionId },
      });
    }
    const value = proposal!;
    const deviations = citations.map(({ owner, passage }) => {
      const base = bases.find((candidate) => candidate.owner === owner);
      const text = base && context.readinessBases?.get(base.artifactRefId);
      if (!base || !text) throw new TypeError("Missing Readiness citation base");
      const review = lifecycleSchemas.R3.parse(parseLifecycleJson(bodies[0].content)).body;
      return reviewPassage(review, base, lifecycleSchemas[owner].parse(parseLifecycleJson(text)), passage);
    });
    const edits = owners.map((owner, index) => ({
      ...bases.find((base) => base.owner === owner)!,
      content: bodies[index + 1].content,
    }));
    const additions = value.registrationRequest?.map(({ key, source }) => ({
      key,
      source,
      sourceSha256: readinessSources.get(source),
    }));
    return [
      ProviderPayloadSchema.parse({
        tag: value.tag,
        rationale: value.rationale,
        scopeEvidence: { sourceRevisionId: context.scopeSourceRevisionId, deviations },
        role: target.role,
        authorityLayer: target.authorityLayer,
        expectedBaseRevisionId: target.expectedBaseRevisionId,
        baseSha256: target.baseSha256,
        supersedesProposalEventId: draftHeadEventId,
        content: bodies[0].content,
        assessment: { result: value.result, edits },
        ...(additions ? { registrationRequest: additions } : {}),
      }),
      final!,
    ];
  });
};

const projectRunEventPayloadJsonSchema = (
  allowedTags: readonly RunEventPayloadTag[],
  options: RunEventPayloadJsonSchemaOptions,
  role?: RunRole,
): z.core.JSONSchema.JSONSchema => {
  const full = z.toJSONSchema(ProviderPayloadSchema, { unrepresentable: "any" });
  const branches = full.anyOf;
  if (branches === undefined) {
    throw new TypeError("canonical RunEventPayload JSON Schema must be a union");
  }
  const allowed = new Set<string>(allowedTags);
  const constField = (existing: unknown, value: string | null, field: string) => {
    if (!isJsonSchemaObject(existing)) {
      throw new TypeError(`canonical proposal JSON Schema must expose ${field}`);
    }
    return { ...existing, enum: undefined, const: value };
  };
  const enumField = (existing: unknown, values: readonly string[], field: string) => {
    if (!isJsonSchemaObject(existing)) {
      throw new TypeError(`canonical provider JSON Schema must expose ${field}`);
    }
    return values.length === 1
      ? { ...existing, enum: undefined, const: values[0] }
      : { ...existing, const: undefined, enum: [...values] };
  };
  const constOf = (value: unknown): string | null => {
    if (!isJsonSchemaObject(value)) return null;
    if (typeof value.const === "string") return value.const;
    if (Array.isArray(value.enum) && value.enum.length === 1 && typeof value.enum[0] === "string") {
      return value.enum[0];
    }
    return null;
  };
  const scopeSchema = (schema: unknown) => {
    if (!isJsonSchemaObject(schema) || !isJsonSchemaObject(schema.properties?.deviations))
      throw new TypeError("missing canonical scope evidence");
    const fields = schema.properties;
    return {
      ...schema,
      properties: {
        ...fields,
        sourceRevisionId: constField(fields.sourceRevisionId, options.scopeSourceRevisionId!, "scope source"),
        deviations: { ...schema.properties.deviations, maxItems: 0 },
        question: false,
      },
    };
  };
  const headers =
    role === "STAGE" && options.stageCompletion?.stage === "R3" ? readinessHeaderSchemas(options) : undefined;
  const constrainEvidence = (schema: unknown): z.core.JSONSchema.JSONSchema => {
    if (!isJsonSchemaObject(schema)) throw new TypeError("canonical provider evidence array is missing");
    const refs = options.admittedEvidenceRefs;
    if (refs === undefined) return schema;
    if (refs.length === 0) return { ...schema, maxItems: 0 };
    const item = schema.items;
    if (!isJsonSchemaObject(item)) throw new TypeError("canonical provider evidence item is missing");
    const fields = narrowJsonProperties(item.properties ?? {});
    return {
      ...schema,
      items: {
        anyOf: refs.map((ref) => ({
          ...item,
          properties: {
            ...fields,
            relativePath: constField(fields.relativePath, ref.relativePath, "evidence.relativePath"),
            sha256: constField(fields.sha256, ref.sha256, "evidence.sha256"),
            mediaType: constField(fields.mediaType, ref.mediaType, "evidence.mediaType"),
          },
        })),
      },
    };
  };
  const projected = branches.flatMap((branch) => {
    const tag = jsonSchemaTag(branch);
    if (!allowed.has(tag ?? "")) return [];
    if (headers && (tag === "ARTIFACT_PROPOSAL_CREATED" || tag === "HUMAN_INPUT_REQUESTED")) {
      const { $schema, ...schema } = z.toJSONSchema(headers[tag], { unrepresentable: "any" });
      if (tag === "ARTIFACT_PROPOSAL_CREATED" && schema.properties)
        schema.properties.evidence = constrainEvidence(schema.properties.evidence);
      return [schema];
    }
    if (headers && options.r3Correction && tag === "AGENT_MESSAGE_FINAL") return [];
    const properties = branch.properties;
    if (properties === undefined) return [branch];
    // P6 §25: one correlated tuple per admitted proposal. Expanding the single
    // canonical branch into const-constrained branches keeps role/layer/path/
    // base bound together and prevents a Cartesian product of independent fields.
    if (tag === "ARTIFACT_PROPOSAL_CREATED" && options.admittedProposalTuples !== undefined) {
      if (options.admittedProposalTuples.length === 0) return [];
      return options.admittedProposalTuples.map((tuple) => ({
        ...branch,
        required: [
          ...(branch.required ?? []),
          tuple.role === "GOVERNANCE" ? "targetPath" : "expectedBaseRevisionId",
          ...(options.scopeSourceRevisionId && tuple.role === options.stageCompletion?.stage ? ["scopeEvidence"] : []),
        ],
        properties: {
          ...properties,
          scopeEvidence:
            options.scopeSourceRevisionId && tuple.role === options.stageCompletion?.stage
              ? scopeSchema(properties.scopeEvidence)
              : false,
          registration: false,
          registrationRequest: tuple.role === "R2" ? properties.registrationRequest : false,
          assessment: false,
          role: constField(properties.role, tuple.role, "role"),
          authorityLayer: constField(properties.authorityLayer, tuple.authorityLayer, "authorityLayer"),
          targetPath:
            tuple.targetPath === undefined ? false : constField(properties.targetPath, tuple.targetPath, "targetPath"),
          expectedBaseRevisionId:
            tuple.expectedBaseRevisionId === undefined
              ? false
              : constField(properties.expectedBaseRevisionId, tuple.expectedBaseRevisionId, "expectedBaseRevisionId"),
          baseSha256: constField(properties.baseSha256, tuple.baseSha256, "baseSha256"),
          ...(options.draftHeadEventId !== undefined
            ? {
                supersedesProposalEventId: constField(
                  properties.supersedesProposalEventId,
                  options.draftHeadEventId,
                  "supersedesProposalEventId",
                ),
              }
            : {}),
        },
      }));
    }

    const projectedProperties = { ...properties };
    if (tag === "ARTIFACT_PROPOSAL_CREATED" && options.draftHeadEventId !== undefined) {
      projectedProperties.supersedesProposalEventId = constField(
        properties.supersedesProposalEventId,
        options.draftHeadEventId,
        "supersedesProposalEventId",
      );
    }
    if (options.admittedEvidenceRefs !== undefined && properties.evidence !== undefined) {
      projectedProperties.evidence = constrainEvidence(properties.evidence);
    }
    if (tag === "STAGE_BLOCKED" && options.stageBlockedOwningStage !== undefined) {
      projectedProperties.owningStage = constField(
        properties.owningStage,
        options.stageBlockedOwningStage,
        "owningStage",
      );
    }

    // P6 §10/§11.1: a proposed (nonterminal) outcome is bound to the same exact
    // owning stage and permitted outcomes. It carries no ArtifactRef and never
    // promotes on its own; the human decision consumes it later.
    if (tag === "STAGE_OUTCOME_PROPOSED" && options.stageCompletion !== undefined) {
      const binding = options.stageCompletion;
      if (binding.outcomes.length === 0) return [];
      const completionSchema = properties.completion;
      if (!isJsonSchemaObject(completionSchema)) {
        throw new TypeError("STAGE_OUTCOME_PROPOSED JSON Schema must expose completion branches");
      }
      const completionAlternatives = completionSchema.anyOf ?? completionSchema.oneOf;
      if (!Array.isArray(completionAlternatives)) {
        throw new TypeError("STAGE_OUTCOME_PROPOSED JSON Schema must expose completion branches");
      }
      const outcomes = new Set<string>(binding.outcomes);
      const completionBranches = completionAlternatives.flatMap((candidate) => {
        if (!isJsonSchemaObject(candidate)) return [];
        if (constOf(candidate.properties?.stage) !== binding.stage) return [];
        const outcomeSchema = candidate.properties?.outcome;
        if (!isJsonSchemaObject(outcomeSchema)) return [];
        const values =
          constOf(outcomeSchema) !== null
            ? [constOf(outcomeSchema)!]
            : Array.isArray(outcomeSchema.enum)
              ? outcomeSchema.enum.filter((value): value is string => typeof value === "string")
              : [];
        const kept = values.filter((value) => outcomes.has(value));
        if (kept.length === 0) return [];
        return [
          {
            ...candidate,
            properties: {
              ...candidate.properties,
              outcome: enumField(outcomeSchema, kept, "completion.outcome"),
            },
          },
        ] as z.core.JSONSchema.JSONSchema[];
      });
      if (completionBranches.length === 0) return [];
      return [
        {
          ...branch,
          properties: {
            ...projectedProperties,
            completion: {
              ...completionSchema,
              anyOf: undefined,
              oneOf: undefined,
              [Array.isArray(completionSchema.oneOf) ? "oneOf" : "anyOf"]: completionBranches,
            },
          },
        },
      ];
    }

    // SD06 M04: the completion branch is bound to the exact owning stage, the
    // WorkItem-schema-permitted outcomes and one offered ArtifactRef identity.
    // The offered set includes lawful R3 return documents; no offered output
    // means no completion branch at all, never an unconstrained provider choice.
    if (tag === "STAGE_COMPLETED" && options.stageCompletion !== undefined) {
      const binding = options.stageCompletion;
      if (binding.offeredArtifactRefIds.length === 0 || binding.outcomes.length === 0) return [];
      const completionSchema = properties.completion;
      if (!isJsonSchemaObject(completionSchema)) {
        throw new TypeError("STAGE_COMPLETED JSON Schema must expose completion branches");
      }
      const completionAlternatives = completionSchema.anyOf ?? completionSchema.oneOf;
      if (!Array.isArray(completionAlternatives)) {
        throw new TypeError("STAGE_COMPLETED JSON Schema must expose completion branches");
      }
      const outcomes = new Set<string>(binding.outcomes);
      const completionBranches = completionAlternatives.flatMap((candidate) => {
        if (!isJsonSchemaObject(candidate)) return [];
        if (constOf(candidate.properties?.stage) !== binding.stage) return [];
        const outcomeSchema = candidate.properties?.outcome;
        if (!isJsonSchemaObject(outcomeSchema)) return [];
        const values =
          constOf(outcomeSchema) !== null
            ? [constOf(outcomeSchema)!]
            : Array.isArray(outcomeSchema.enum)
              ? outcomeSchema.enum.filter((value): value is string => typeof value === "string")
              : [];
        const kept = values.filter((value) => outcomes.has(value));
        if (kept.length === 0) return [];
        return [
          {
            ...candidate,
            properties: {
              ...candidate.properties,
              outcome: enumField(outcomeSchema, kept, "completion.outcome"),
            },
          },
        ] as z.core.JSONSchema.JSONSchema[];
      });
      if (completionBranches.length === 0) return [];
      const refSchema = properties.artifactRefIds;
      if (!isJsonSchemaObject(refSchema) || !isJsonSchemaObject(refSchema.items)) {
        throw new TypeError("STAGE_COMPLETED JSON Schema must expose artifactRefIds");
      }
      return [
        {
          ...branch,
          properties: {
            ...projectedProperties,
            completion: {
              ...completionSchema,
              anyOf: undefined,
              oneOf: undefined,
              [Array.isArray(completionSchema.oneOf) ? "oneOf" : "anyOf"]: completionBranches,
            },
            artifactRefIds: {
              ...refSchema,
              minItems: 1,
              maxItems: 1,
              uniqueItems: true,
              items: {
                ...refSchema.items,
                const: undefined,
                enum: [...binding.offeredArtifactRefIds],
              },
            },
          },
        },
      ];
    }

    // SD07 M06/§37.6: only exact signed task gate IDs may be requested.
    if (tag === "GATE_CHECKPOINT_REQUESTED" && options.admittedGateIds !== undefined) {
      if (options.admittedGateIds.length === 0) return [];
      projectedProperties.gateId = enumField(properties.gateId, options.admittedGateIds, "gateId");
    }

    // §40.3/§25: one correlated branch per admitted signed operation id, with
    // its class pinned by role/signed classification. With no admitted ids the
    // branch is absent, so STAGE/format-repair and tasks without operations have
    // no operation capability. The same tuples drive the runtime decoder.
    if (tag === "OPERATION_REQUESTED") {
      const tuples = admittedOperationTuples(role ?? "STAGE", options);
      if (tuples.length === 0) return [];
      return tuples.map((tuple) => ({
        ...branch,
        properties: {
          ...projectedProperties,
          operationId: constField(properties.operationId, tuple.operationId, "operationId"),
          operationClass: constField(properties.operationClass, tuple.operationClass, "operationClass"),
        },
      }));
    }

    // An ordinary REVIEWER turn carries no QA assessments at all.
    if ((tag === "REVIEW_PASSED" || tag === "REVIEW_FAILED") && options.forbidQaAssessments === true) {
      return [{ ...branch, properties: projectedProperties, not: { required: ["qaAssessments"] } }];
    }

    const required = new Set(branch.required ?? []);
    if (tag === "HUMAN_INPUT_REQUESTED") projectedProperties.scopeEvidence = false;
    if ((tag === "REVIEW_PASSED" || tag === "REVIEW_FAILED") && options.qaFindingIds !== undefined) {
      const existing = properties.qaAssessments;
      if (!isJsonSchemaObject(existing)) {
        throw new TypeError("review JSON Schema must expose qaAssessments");
      }
      const items = isJsonSchemaObject(existing.items) ? existing.items : {};
      const itemProperties = isJsonSchemaObject(items.properties) ? narrowJsonProperties(items.properties) : {};
      const constrainedItems: z.core.JSONSchema.JSONSchema = {
        ...narrowJsonProperties(items),
        type: "object",
        properties: {
          ...itemProperties,
          findingId: { type: "string", enum: [...options.qaFindingIds] },
          ...(options.admittedEvidenceRefs === undefined
            ? {}
            : { evidence: constrainEvidence(itemProperties.evidence) }),
        },
        required: ["findingId", "verdict", "rationale", "evidence"],
        additionalProperties: false,
      };
      projectedProperties.qaAssessments = {
        ...narrowJsonProperties(existing),
        type: "array",
        minItems: options.qaFindingIds.length,
        maxItems: options.qaFindingIds.length,
        items: constrainedItems,
      };
      required.add("qaAssessments");
    }

    // §40.4: an extended task's REVIEW_PASSED must cite the exact eligible
    // proof events. The canonical payload keeps the carrier optional so
    // historical events stay valid; the productive reviewer projection makes
    // it required and enumerates only ids from the single core decision.
    if (tag === "REVIEW_PASSED" && options.requireCriterionProofCitations === true) {
      required.add("criterionProofCitations");
      const citations = properties.criterionProofCitations;
      if (isJsonSchemaObject(citations) && options.admittedCriterionProofEventIds !== undefined) {
        projectedProperties.criterionProofCitations = {
          ...narrowJsonProperties(citations),
          type: "array",
          minItems: 1,
          uniqueItems: true,
          items: { type: "string", enum: [...options.admittedCriterionProofEventIds] },
        };
      }
    }

    // Representable per-verdict field conditions; the full class/verdict/
    // assessment consistency is enforced by qaAssessmentsAreAdmitted below.
    const branchExtras: z.core.JSONSchema.JSONSchema =
      tag === "REVIEW_FAILED" && options.qaFindingIds !== undefined
        ? {
            allOf: [
              {
                if: { properties: { qaAssessments: { contains: { properties: { verdict: { const: "UPSTREAM" } } } } } },
                then: { properties: { classification: { const: "BLOCKED_FOR_REANALYSIS" } } },
              },
              {
                if: {
                  properties: {
                    qaAssessments: { contains: { properties: { verdict: { const: "FAIL_REPAIRABLE" } } } },
                  },
                },
                then: { properties: { classification: { const: "REVIEW_FAILURE" } } },
              },
            ],
          }
        : {};

    if (tag === "REVIEW_PASSED" && options.requireReviewerMinimumChange === true) {
      required.add("minimumChange");
      required.add("minimumChangeSummary");
      return [
        {
          ...branch,
          ...branchExtras,
          properties: projectedProperties,
          required: [...required],
          oneOf: [
            {
              properties: {
                minimumChange: { const: "MINIMUM_SUFFICIENT" as const },
                minimumChangeSummary: { const: null as null },
              },
            },
            {
              properties: {
                minimumChange: { const: "CHANGE_BLOAT" as const },
                minimumChangeSummary: { type: "string" as const, minLength: 1 },
              },
            },
          ],
        },
      ];
    }
    return [{ ...branch, ...branchExtras, properties: projectedProperties, required: [...required] }];
  });
  return { ...full, anyOf: projected };
};
/** Build the provider-emittable item schema from the canonical payload union. */
export const runEventPayloadJsonSchemaTextForTags = (
  allowedTags: readonly RunEventPayloadTag[],
  options: RunEventPayloadJsonSchemaOptions = {},
  role?: RunRole,
): string => JSON.stringify(projectRunEventPayloadJsonSchema(allowedTags, options, role));
/** Runtime counterpart of the role projection; persisted/history decoding stays canonical. */
export const runEventPayloadSchemaForTags = (
  allowedTags: readonly RunEventPayloadTag[],
  options: RunEventPayloadJsonSchemaOptions = {},
  role?: RunRole,
) =>
  ProviderPayloadSchema.superRefine((value, ctx) => {
    if (options.r3Correction && value.tag === "ARTIFACT_PROPOSAL_CREATED" && value.assessment?.result !== "FINDINGS")
      ctx.addIssue({ code: "custom", message: "Readiness correction requires complete FINDINGS" });
    if (value.tag === "ARTIFACT_PROPOSAL_CREATED" || value.tag === "HUMAN_INPUT_REQUESTED") {
      const input = value.tag === "HUMAN_INPUT_REQUESTED";
      const scoped =
        options.scopeSourceRevisionId &&
        (input ? options.stageCompletion?.stage === "R3" : value.role === options.stageCompletion?.stage);
      if (
        scoped
          ? !value.scopeEvidence ||
            value.scopeEvidence.sourceRevisionId !== options.scopeSourceRevisionId ||
            (!input && value.scopeEvidence.question !== undefined) ||
            (value.scopeEvidence.deviations.length > 0 && (input || value.assessment?.result !== "FINDINGS"))
          : value.scopeEvidence !== undefined
      )
        ctx.addIssue({ code: "custom", message: "scope evidence must bind the current source and turn" });
    }
    if (!allowedTags.includes(value.tag)) {
      ctx.addIssue({ code: "custom", message: `provider event tag ${value.tag} is not admitted` });
    }
    if (
      value.tag === "ARTIFACT_PROPOSAL_CREATED" &&
      (!("content" in value) || !("supersedesProposalEventId" in value))
    ) {
      ctx.addIssue({
        code: "custom",
        message: "current proposal requires content encoding and explicit supersedesProposalEventId",
      });
    }
    if (
      value.tag === "ARTIFACT_PROPOSAL_CREATED" &&
      options.draftHeadEventId !== undefined &&
      ("supersedesProposalEventId" in value ? value.supersedesProposalEventId : undefined) !== options.draftHeadEventId
    ) {
      ctx.addIssue({ code: "custom", message: "proposal does not name the captured current draft head" });
    }
    const offeredEvidence = options.admittedEvidenceRefs;
    if (offeredEvidence !== undefined) {
      const rejected = evidenceRefsInPayload(value).find(
        (ref) => !offeredEvidence.some((offered) => evidenceRefMatches(ref, offered)),
      );
      if (rejected !== undefined) {
        ctx.addIssue({
          code: "custom",
          message: `Run evidence not offered for ${value.tag}: ${JSON.stringify(rejected.relativePath.slice(0, 160))} (${rejected.sha256})`,
        });
      }
    }
    if (
      options.stageBlockedOwningStage !== undefined &&
      value.tag === "STAGE_BLOCKED" &&
      value.owningStage !== options.stageBlockedOwningStage
    ) {
      ctx.addIssue({ code: "custom", message: "STAGE_BLOCKED owningStage is not admitted for this role" });
    }
    if (
      options.requireReviewerMinimumChange === true &&
      value.tag === "REVIEW_PASSED" &&
      value.minimumChange === undefined
    ) {
      ctx.addIssue({ code: "custom", message: "REVIEW_PASSED requires current minimum-change fields" });
    }
    if (options.requireCriterionProofCitations === true && value.tag === "REVIEW_PASSED") {
      if (value.criterionProofCitations === undefined) {
        ctx.addIssue({
          code: "custom",
          message: "REVIEW_PASSED requires criterion proof citations for an extended task",
        });
      } else if (options.admittedCriterionProofEventIds !== undefined) {
        const rejected = value.criterionProofCitations.find(
          (id) => !options.admittedCriterionProofEventIds?.includes(id),
        );
        if (rejected !== undefined)
          ctx.addIssue({
            code: "custom",
            message: `criterion proof citation ${rejected} was not offered for this review`,
          });
      }
    }
    if (
      value.tag === "ARTIFACT_PROPOSAL_CREATED" &&
      options.admittedProposalTuples !== undefined &&
      !artifactProposalMatchesAdmittedTuple(value, options.admittedProposalTuples)
    ) {
      ctx.addIssue({ code: "custom", message: "proposal identity is not an admitted correlated tuple" });
    }
    if (
      (value.tag === "REVIEW_PASSED" || value.tag === "REVIEW_FAILED") &&
      options.qaFindingIds !== undefined &&
      !qaAssessmentsAreAdmitted(value, options.qaFindingIds)
    ) {
      ctx.addIssue({ code: "custom", message: "QA result is not an admitted finding assessment projection" });
    }
    if (
      (value.tag === "REVIEW_PASSED" || value.tag === "REVIEW_FAILED") &&
      options.forbidQaAssessments === true &&
      value.qaAssessments !== undefined
    ) {
      ctx.addIssue({ code: "custom", message: "ordinary review cannot carry QA assessments" });
    }
    if (value.tag === "STAGE_COMPLETED" && options.stageCompletion !== undefined) {
      const binding = options.stageCompletion;
      if (binding.stage !== value.completion.stage || !binding.outcomes.includes(value.completion.outcome)) {
        ctx.addIssue({ code: "custom", message: "completion is not the admitted owning stage/outcome" });
      }
      if (
        binding.offeredArtifactRefIds.length === 0 ||
        value.artifactRefIds.length !== 1 ||
        new Set(value.artifactRefIds).size !== 1 ||
        !binding.offeredArtifactRefIds.includes(value.artifactRefIds[0]!)
      ) {
        ctx.addIssue({ code: "custom", message: "completion requires exactly one offered ArtifactRef identity" });
      }
    }
    if (
      value.tag === "GATE_CHECKPOINT_REQUESTED" &&
      options.admittedGateIds !== undefined &&
      !options.admittedGateIds.includes(value.gateId)
    ) {
      ctx.addIssue({ code: "custom", message: "checkpoint gateId is not an admitted signed gate" });
    }
    // §40.3: reject foreign ids and wrong-class requests before persistence.
    // The single-terminal-action exclusivity for this controlling action stays
    // with builderCheckpointRequestForTurn in core/execution.ts; do not duplicate
    // or weaken that shared pure owner here.
    if (value.tag === "OPERATION_REQUESTED") {
      const tuples = admittedOperationTuples(role ?? "STAGE", options);
      const tuple = tuples.find((candidate) => candidate.operationId === value.operationId);
      if (tuple === undefined) {
        ctx.addIssue({ code: "custom", message: "operation id is not admitted for this task or role" });
      } else if (tuple.operationClass !== value.operationClass) {
        ctx.addIssue({ code: "custom", message: "operation class does not match its signed classification" });
      }
    }
  });
export const RunEventPayloadJsonSchemaText = JSON.stringify(
  z.toJSONSchema(RunEventPayloadSchema, { unrepresentable: "any" }),
);
