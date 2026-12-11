// Installer-private, read-only historical grammar. Every schema and function in
// this module is the verbatim predecessor definition removed from the ordinary
// core by the C1 cutover. This module is pure: no effects, no daemon imports and
// no productive state. It exists only so the stopped installer can decode and
// convert historical bytes without reintroducing old grammar into any ordinary
// runtime entrypoint's transitive graph.

import { z } from "zod";
import { canonicalJson } from "../core/canonical.ts";
import {
  assignmentKey,
  decodeAgentInstructionsBytes,
  exactProjectSettings,
  projectConditionalIsAdmitted,
  TASK_INSTRUCTION_VARIANTS,
} from "../core/agent-instructions.ts";
import {
  type AbsoluteDirectoryPath,
  AbsoluteDirectoryPathSchema,
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  ApprovalIdSchema,
  type ConcernId,
  type CuratedSkillSourceRecord,
  CuratedSkillSourceRecordSchema,
  ConcernIdSchema,
  ExecutionTaskIdSchema,
  EvidenceRefSchema,
  GitCommitSchema,
  type InstructionAssignment,
  InstructionAssignmentSchema,
  type InstructionAssignmentModelRef,
  InstructionAssignmentModelRefSchema,
  type InstructionAssignmentV3,
  type InstructionModelOrigin,
  InstructionModelOriginSchema,
  InstructionRoleSchema,
  type InstructionSkill,
  InstructionSkillSchema,
  type InstructionSkillOrigin,
  InstructionSkillOriginSchema,
  InstructionSkillV2Schema,
  type InstructionPrompt,
  InstructionPromptSchema,
  type InstructionStage,
  InstructionStageSchema,
  type OpenCodeModelRef,
  OpenCodeModelRefSchema,
  type ProjectId,
  ProjectIdSchema,
  type ProjectMethodOrigin,
  type ProjectWorkflowSettings,
  ProviderRequestKindSchema,
  ProviderSubmissionStatusSchema,
  RunEventIdSchema,
  RunIdSchema,
  type RunRole,
  RunRoleSchema,
  RunStatusSchema,
  type Sha256,
  Sha256Schema,
  type SkillLibrarySourceCatalog,
  SkillLibrarySourceCatalogSchema,
  WorkItemIdSchema,
  type WorkItemKind,
  WorkItemKindSchema,
} from "../core/contracts.ts";

const unique = (values: readonly string[]): boolean => new Set(values).size === values.length;
const NonEmptyNoNulStringSchema = z
  .string()
  .min(1)
  .refine((value) => !value.includes("\\0"), "value must not contain NUL");
const InstructionMarkdownSchema = z
  .string()
  .min(1)
  .refine(
    (value) => value.trim().length > 0 && !value.includes("\0"),
    "method markdown must be nonblank UTF-8 without NUL",
  );

// --- Historical configuration grammar (v1-v4) ---

export const LegacyPredecessorConfigV1Schema = z.strictObject({
  version: z.literal(1),
  model: OpenCodeModelRefSchema,
  repositoryRoots: z
    .array(AbsoluteDirectoryPathSchema)
    .min(1)
    .refine(unique, "repositoryRoots must be unique")
    .readonly(),
  referenceRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique, "referenceRoots must be unique").readonly(),
});

export const LegacyOrderConfigV2Schema = z.strictObject({
  version: z.literal(2),
  model: OpenCodeModelRefSchema,
  repositoryRoots: z
    .array(AbsoluteDirectoryPathSchema)
    .min(1)
    .refine(unique, "repositoryRoots must be unique")
    .readonly(),
  referenceRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique, "referenceRoots must be unique").readonly(),
  workItemRoot: AbsoluteDirectoryPathSchema,
});

export const LegacyOrderConfigV3Schema = z.strictObject({
  version: z.literal(3),
  model: OpenCodeModelRefSchema,
  repositoryRoots: z
    .array(AbsoluteDirectoryPathSchema)
    .min(1)
    .refine(unique, "repositoryRoots must be unique")
    .readonly(),
  referenceRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique, "referenceRoots must be unique").readonly(),
});

export const OrderConfigSchema = z.strictObject({
  version: z.literal(4),
  model: OpenCodeModelRefSchema.nullable(),
  repositoryRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique, "repositoryRoots must be unique").readonly(),
  referenceRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique, "referenceRoots must be unique").readonly(),
});

export const HistoricalOrderConfigSchema = z.union([
  LegacyPredecessorConfigV1Schema,
  LegacyOrderConfigV2Schema,
  LegacyOrderConfigV3Schema,
  OrderConfigSchema,
]);

export const OrderConfigStateSchema = z.strictObject({
  config: OrderConfigSchema,
  sha256: Sha256Schema,
});

export type LegacyPredecessorConfigV1 = Readonly<z.infer<typeof LegacyPredecessorConfigV1Schema>>;
export type LegacyOrderConfigV2 = Readonly<z.infer<typeof LegacyOrderConfigV2Schema>>;
export type LegacyOrderConfigV3 = Readonly<z.infer<typeof LegacyOrderConfigV3Schema>>;
export type OrderConfig = Readonly<z.infer<typeof OrderConfigSchema>>;
export type HistoricalOrderConfig = Readonly<z.infer<typeof HistoricalOrderConfigSchema>>;
export type OrderConfigState = Readonly<z.infer<typeof OrderConfigStateSchema>>;

// --- Historical instruction grammar (v1/v2) ---

const LegacyModelOriginSchema = z.enum(["LEGACY_PROVEN", "LEGACY_DEFAULT"]);
export const ModelSelectionOriginSchema = z.union([InstructionModelOriginSchema, LegacyModelOriginSchema]);
export type ModelSelectionOrigin = z.infer<typeof ModelSelectionOriginSchema>;
export { LegacyModelOriginSchema };

export const InstructionModelSelectionSchema = z.strictObject({
  assignmentModels: z.array(InstructionAssignmentModelRefSchema).readonly(),
});
export type InstructionModelSelection = Readonly<z.infer<typeof InstructionModelSelectionSchema>>;

type InstructionConfigFields = Readonly<{
  skills: readonly InstructionSkill[];
  prompts: readonly InstructionPrompt[];
  assignments: readonly InstructionAssignment[];
  modelSelection?: InstructionModelSelection;
}>;

export const refineInstructionConfig = (value: InstructionConfigFields, ctx: z.RefinementCtx): void => {
  const skillIds = new Set(value.skills.map((s) => s.id));
  const promptIds = new Set(value.prompts.map((p) => p.id));
  if (skillIds.size !== value.skills.length) {
    ctx.addIssue({ code: "custom", message: "duplicate instruction skill id" });
  }
  if (promptIds.size !== value.prompts.length) {
    ctx.addIssue({ code: "custom", message: "duplicate instruction prompt id" });
  }
  const keys = value.assignments.map(assignmentKey);
  const admittedKeys = new Set(keys);
  if (admittedKeys.size !== keys.length) {
    ctx.addIssue({ code: "custom", message: "duplicate instruction assignment key" });
  }
  if (value.modelSelection !== undefined) {
    const modelKeys = value.modelSelection.assignmentModels.map(assignmentKey);
    if (new Set(modelKeys).size !== modelKeys.length) {
      ctx.addIssue({ code: "custom", message: "duplicate model selection assignment key" });
    }
    for (const entry of value.modelSelection.assignmentModels) {
      const key = assignmentKey(entry);
      if (!admittedKeys.has(key)) {
        ctx.addIssue({ code: "custom", message: `model selection key has no admitted assignment: ${key}` });
      }
    }
  }
  for (const assignment of value.assignments) {
    if (!promptIds.has(assignment.promptId)) {
      ctx.addIssue({ code: "custom", message: `unresolved step prompt ${assignment.promptId}` });
    }
    for (const id of assignment.required) {
      if (!skillIds.has(id)) ctx.addIssue({ code: "custom", message: `unresolved required skill ${id}` });
    }
    const triples = assignment.conditional.map((c) => `${c.skillId}/${c.projectId}/${c.concernId}`);
    if (new Set(triples).size !== triples.length) {
      ctx.addIssue({ code: "custom", message: "duplicate conditional selector" });
    }
    for (const c of assignment.conditional) {
      if (!skillIds.has(c.skillId)) {
        ctx.addIssue({ code: "custom", message: `unresolved conditional skill ${c.skillId}` });
      }
    }
  }
};

export const AgentInstructionsConfigV1Schema = z
  .strictObject({
    version: z.literal(1),
    skills: z.array(InstructionSkillSchema).readonly(),
    prompts: z.array(InstructionPromptSchema).readonly(),
    assignments: z.array(InstructionAssignmentSchema).readonly(),
    modelSelection: InstructionModelSelectionSchema.optional(),
  })
  .superRefine(refineInstructionConfig);

export const AgentInstructionsConfigV2Schema = z
  .strictObject({
    version: z.literal(2),
    skills: z.array(InstructionSkillV2Schema).readonly(),
    prompts: z.array(InstructionPromptSchema).readonly(),
    assignments: z.array(InstructionAssignmentSchema).readonly(),
    modelSelection: InstructionModelSelectionSchema.optional(),
  })
  .superRefine(refineInstructionConfig);

export const AgentInstructionsConfigSchema = z.union([
  AgentInstructionsConfigV1Schema,
  AgentInstructionsConfigV2Schema,
]);
export type AgentInstructionsConfig = Readonly<z.infer<typeof AgentInstructionsConfigSchema>>;
export type AgentInstructionsConfigV1 = Readonly<z.infer<typeof AgentInstructionsConfigV1Schema>>;
export type AgentInstructionsConfigV2 = Readonly<z.infer<typeof AgentInstructionsConfigV2Schema>>;

// The legacy chain/readiness vocabulary, verbatim (v1/v2 model origins).
export const LegacyInstructionModelReadinessChainSchema = z.strictObject({
  workItemId: WorkItemIdSchema,
  executionTaskId: ExecutionTaskIdSchema.nullable(),
  rootRunId: RunIdSchema,
  status: RunStatusSchema,
  kind: WorkItemKindSchema,
  stage: InstructionStageSchema,
  role: RunRoleSchema,
  qa: z.boolean(),
  selectedModel: OpenCodeModelRefSchema.nullable(),
  origin: z.union([ModelSelectionOriginSchema, z.literal("NONE")]),
  wouldUseEditedValue: z.boolean(),
});
export const LegacyInstructionModelReadinessSchema = z.strictObject({
  configuredDefault: OpenCodeModelRefSchema.nullable(),
  assignments: z
    .array(
      z.strictObject({
        kind: WorkItemKindSchema,
        stage: InstructionStageSchema,
        role: RunRoleSchema,
        qa: z.boolean(),
        selectedModel: OpenCodeModelRefSchema.nullable(),
        origin: z.union([ModelSelectionOriginSchema, z.literal("MISSING")]),
      }),
    )
    .readonly(),
  retainedChains: z.array(LegacyInstructionModelReadinessChainSchema).readonly(),
});

export const AgentInstructionsStateSchema = z.strictObject({
  configuration: AgentInstructionsConfigSchema,
  sha256: Sha256Schema,
  modelReadiness: LegacyInstructionModelReadinessSchema.optional(),
});
export type AgentInstructionsState = Readonly<z.infer<typeof AgentInstructionsStateSchema>>;

export const AgentInstructionsPutSchema = z.strictObject({
  configuration: AgentInstructionsConfigSchema,
  expectedSha256: Sha256Schema,
});
export type AgentInstructionsPut = Readonly<z.infer<typeof AgentInstructionsPutSchema>>;

// Legacy method/binding grammar: modelOrigin admits the LEGACY_PROVEN origin.
export const LegacyInstructionMethodSchema = z
  .strictObject({
    kind: WorkItemKindSchema,
    stage: InstructionStageSchema,
    role: InstructionRoleSchema,
    qa: z.boolean(),
    model: OpenCodeModelRefSchema.optional(),
    modelOrigin: z.union([InstructionModelOriginSchema, z.literal("LEGACY_PROVEN")]).optional(),
    prompt: z.strictObject({
      id: NonEmptyNoNulStringSchema,
      sha256: Sha256Schema,
      markdown: InstructionMarkdownSchema,
    }),
    skills: z
      .array(
        z.strictObject({
          id: NonEmptyNoNulStringSchema,
          sha256: Sha256Schema,
          markdown: InstructionMarkdownSchema,
          origin: InstructionSkillOriginSchema.optional(),
          selection: z.enum(["REQUIRED", "CONDITIONAL"]),
          matches: z
            .array(z.strictObject({ projectId: ProjectIdSchema, concernId: ConcernIdSchema.nullable() }))
            .readonly(),
        }),
      )
      .readonly(),
  })
  .refine(
    (method) => (method.model === undefined) === (method.modelOrigin === undefined),
    "retained model and origin must be present together",
  );
export type LegacyInstructionMethod = Readonly<z.infer<typeof LegacyInstructionMethodSchema>>;

export const InstructionBindingOriginSchema = z.enum(["NEW_STAGE", "NEW_TASK", "LEGACY_FIRST_ADMISSION"]);
export const InstructionBindingSchema = z
  .strictObject({
    version: z.union([z.literal(1), z.literal(2)]),
    workItemId: WorkItemIdSchema,
    approvalId: ApprovalIdSchema.nullable(),
    executionTaskId: ExecutionTaskIdSchema.nullable(),
    runId: RunIdSchema,
    baselineCommit: GitCommitSchema,
    configurationSha256: Sha256Schema,
    origin: InstructionBindingOriginSchema,
    legacyPredecessorRunId: RunIdSchema.nullable(),
    legacyTriggerEventId: RunEventIdSchema.nullable(),
    methods: z.array(LegacyInstructionMethodSchema).min(1).readonly(),
  })
  .refine(
    (binding) =>
      binding.methods.every((method) => method.model !== undefined) ||
      (binding.version === 1 && binding.methods.every((method) => method.model === undefined)),
    "new bindings require complete model custody; historical bindings must not mix bound and unbound methods",
  )
  .refine(
    (binding) =>
      binding.methods.every(
        (method) =>
          method.modelOrigin !== "LEGACY_PROVEN" ||
          (binding.version === 2 &&
            binding.origin === "NEW_STAGE" &&
            binding.approvalId === null &&
            binding.executionTaskId === null &&
            binding.legacyPredecessorRunId !== null &&
            method.role === "STAGE" &&
            binding.methods.length === 1),
      ),
    "legacy proof origin is restricted to linked STAGE bindings",
  )
  .refine(
    (binding) => unique(binding.methods.map(assignmentKey)),
    "duplicate retained instruction method key",
  );
export type InstructionBinding = Readonly<z.infer<typeof InstructionBindingSchema>>;

export const ProviderPreparedRequestV1Schema = z
  .strictObject({
    version: z.literal(1),
    runId: RunIdSchema,
    triggeringRunEventId: RunEventIdSchema,
    providerSessionId: z.string().min(1),
    promptId: z.string().min(1),
    kind: ProviderRequestKindSchema,
    rootRunId: RunIdSchema,
    bindingSha256: Sha256Schema,
    model: OpenCodeModelRefSchema.optional(),
    modelOrigin: InstructionModelOriginSchema.optional(),
    request: EvidenceRefSchema,
  })
  .refine(
    (value) => (value.model === undefined) === (value.modelOrigin === undefined),
    "prepared request model and origin must be present together",
  );

export const ProviderSubmissionV1Schema = z
  .strictObject({
    version: z.literal(1),
    runId: RunIdSchema,
    promptId: z.string().min(1),
    status: ProviderSubmissionStatusSchema,
    preparedSha256: Sha256Schema,
    model: OpenCodeModelRefSchema.optional(),
    modelOrigin: InstructionModelOriginSchema.optional(),
  })
  .refine(
    (value) => (value.model === undefined) === (value.modelOrigin === undefined),
    "provider submission model and origin must be present together",
  );

const InstructionBindingReferenceV1Schema = z.strictObject({
  version: z.literal(1),
  runId: RunIdSchema,
  workItemId: WorkItemIdSchema,
  approvalId: ApprovalIdSchema,
  executionTaskId: ExecutionTaskIdSchema,
  rootRunId: RunIdSchema,
  binding: EvidenceRefSchema,
  kind: WorkItemKindSchema,
  stage: InstructionStageSchema,
  role: RunRoleSchema,
  qa: z.boolean(),
});
export const InstructionBindingReferenceV2Schema = InstructionBindingReferenceV1Schema.extend({
  version: z.literal(2),
  model: OpenCodeModelRefSchema,
  modelOrigin: LegacyModelOriginSchema,
});
export const InstructionBindingReferenceSchema = z.union([
  InstructionBindingReferenceV1Schema,
  InstructionBindingReferenceV2Schema,
]);
export type InstructionBindingReference = Readonly<z.infer<typeof InstructionBindingReferenceSchema>>;
export { InstructionBindingReferenceV1Schema };

// Predecessor SQLite row projection, converter-only (never used by current reads).
export const legacyArtifactSelect =
  "SELECT id, workItemId, repositoryPath, role, authorityLayer, sha256, gitCommit FROM artifactRefs";

// --- Verbatim historical pure functions ---

export const parseAgentInstructionsConfig = (bytes: Uint8Array): AgentInstructionsConfig => {
  const text = decodeAgentInstructionsBytes(bytes);
  const parsed: unknown = JSON.parse(text);
  return AgentInstructionsConfigSchema.parse(parsed);
};

export const serializeAgentInstructionsConfig = (
  config: AgentInstructionsConfig | AgentInstructionsConfigV3,
): string => `${canonicalJson(config)}\n`;

export const validateSkillSourceRecords = (
  config: AgentInstructionsConfig,
  catalog: SkillLibrarySourceCatalog,
  sha256Text: (text: string) => Sha256,
): void => {
  const byId = new Map(catalog.records.map((record) => [record.sourceId, record] as const));
  for (const skill of config.skills) {
    if (!("origin" in skill)) continue; // retained v1: LOCAL by construction
    if (skill.origin.kind === "LOCAL") continue;
    const record = byId.get(skill.origin.sourceId);
    if (record === undefined) {
      throw new TypeError(`curated skill origin ${skill.origin.sourceId} has no reviewed source record`);
    }
    if (
      skill.id !== record.sourceId ||
      skill.name !== record.name ||
      skill.markdown !== record.markdown ||
      sha256Text(skill.markdown) !== record.sha256
    ) {
      throw new TypeError(`curated skill ${skill.id} does not match its immutable source record`);
    }
  }
};

type AssignmentKeyTuple = Readonly<{
  kind: WorkItemKind;
  stage: InstructionStage;
  role: RunRole;
  qa: boolean;
}>;

export const findAssignment = (
  config: AgentInstructionsConfig | AgentInstructionsConfigV3,
  key: AssignmentKeyTuple,
): InstructionAssignment | InstructionAssignmentV3 | null => {
  const target = assignmentKey(key);
  const found = config.assignments.find((a) => assignmentKey(a) === target);
  return found ?? null;
};

export type EffectiveInstructionModel = Readonly<{
  model: OpenCodeModelRef;
  origin: InstructionModelOrigin;
  projectOrigin?: ProjectMethodOrigin;
}>;

export const resolveEffectiveInstructionModel = (
  config: AgentInstructionsConfig | AgentInstructionsConfigV3,
  key: AssignmentKeyTuple,
  configuredDefault: OpenCodeModelRef | null,
  project?: ProjectWorkflowSettings,
): EffectiveInstructionModel => {
  const label = assignmentKey(key);
  if (project !== undefined) {
    const projectMatching = project.assignmentModels.filter((entry) => assignmentKey(entry) === label);
    if (projectMatching.length > 1) {
      throw new Error(`ambiguous Project instruction model selection for ${label}`);
    }
    if (projectMatching.length === 1) {
      return { model: projectMatching[0].model, origin: "ASSIGNMENT", projectOrigin: "PROJECT_ASSIGNMENT" };
    }
    if (project.defaultModel !== null) {
      return { model: project.defaultModel, origin: "INHERITED", projectOrigin: "PROJECT_DEFAULT" };
    }
    throw new Error(`missing Project instruction model selection for ${label}`);
  }
  const modelSelection = "modelSelection" in config ? config.modelSelection : undefined;
  const matching = modelSelection?.assignmentModels.filter((entry) => assignmentKey(entry) === label) ?? [];
  if (matching.length > 1) {
    throw new Error(`ambiguous instruction model selection for ${label}`);
  }
  if (matching.length === 1) {
    return { model: matching[0].model, origin: "ASSIGNMENT" };
  }
  if (configuredDefault !== null) {
    return { model: configuredDefault, origin: "INHERITED" };
  }
  throw new Error(`missing instruction model selection for ${label}`);
};

export type ProjectEffectiveMethodInput = Readonly<{
  config: AgentInstructionsConfig | AgentInstructionsConfigV3;
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath | null;
  kind: WorkItemKind;
  stage: InstructionStage;
  role: RunRole;
  qa: boolean;
  concernIds: readonly ConcernId[] | null;
  configuredDefault: OpenCodeModelRef | null;
  sha256Text: (text: string) => Sha256;
}>;

export type ProjectEffectiveMethod = Readonly<{
  method: LegacyInstructionMethod;
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath | null;
  concerns: readonly ConcernId[] | null;
  modelOrigin: InstructionModelOrigin | ProjectMethodOrigin;
}>;

export const selectProjectEffectiveMethod = (input: ProjectEffectiveMethodInput): ProjectEffectiveMethod => {
  const { config, projectId, repositoryRoot, kind, stage, role, qa, concernIds, configuredDefault, sha256Text } = input;
  const key = { kind, stage, role, qa };
  const label = assignmentKey(key);
  const project = config.version === 3 ? exactProjectSettings(config, projectId, repositoryRoot) : null;

  const override = project?.assignmentOverrides.find((candidate) => assignmentKey(candidate) === label);
  const assignment = override ?? findAssignment(config, key);
  if (assignment === null) {
    throw new Error(`no admitted instruction assignment for ${label}`);
  }

  const promptDefinition = config.prompts.find((prompt) => prompt.id === assignment.promptId);
  const promptMarkdown =
    project?.promptOverrides.find((entry) => entry.id === assignment.promptId)?.markdown ?? promptDefinition?.markdown;
  if (promptMarkdown === undefined) {
    throw new Error(`missing step prompt ${assignment.promptId}`);
  }

  const skillText = (id: string) => {
    const definition = config.skills.find((skill) => skill.id === id);
    const overrideMarkdown = project?.skillOverrides.find((entry) => entry.id === id)?.markdown;
    const markdown = overrideMarkdown ?? definition?.markdown;
    if (markdown === undefined) throw new Error(`missing skill ${id}`);
    const origin: InstructionSkillOrigin | undefined =
      definition !== undefined && "origin" in definition
        ? (definition.origin as InstructionSkillOrigin | undefined)
        : undefined;
    return { id, markdown, sha256: sha256Text(markdown), ...(origin !== undefined ? { origin } : {}) };
  };

  const selected: {
    id: string;
    sha256: Sha256;
    markdown: string;
    origin?: InstructionSkillOrigin;
    selection: "REQUIRED" | "CONDITIONAL";
    matches: readonly { projectId: ProjectId; concernId: ConcernId | null }[];
  }[] = [];
  const seen = new Set<string>();
  for (const id of assignment.required) {
    if (seen.has(id)) continue;
    seen.add(id);
    selected.push({ ...skillText(id), selection: "REQUIRED", matches: [] });
  }
  const conditional = [...assignment.conditional].sort((a, b) =>
    a.skillId < b.skillId ? -1 : a.skillId > b.skillId ? 1 : 0,
  );
  for (const entry of conditional) {
    if (!projectConditionalIsAdmitted(entry, { projectId, concerns: concernIds })) continue;
    if (seen.has(entry.skillId)) continue;
    seen.add(entry.skillId);
    selected.push({
      ...skillText(entry.skillId),
      selection: "CONDITIONAL",
      matches: [{ projectId: entry.projectId, concernId: "concernId" in entry ? entry.concernId : null }],
    });
  }

  const selection = resolveEffectiveInstructionModel(
    config,
    key,
    config.version === 3 ? null : configuredDefault,
    project ?? undefined,
  );
  const method: LegacyInstructionMethod = LegacyInstructionMethodSchema.parse({
    kind,
    stage,
    role,
    qa,
    model: selection.model,
    modelOrigin: selection.origin,
    prompt: { id: assignment.promptId, markdown: promptMarkdown, sha256: sha256Text(promptMarkdown) },
    skills: selected,
  });
  return {
    method,
    projectId,
    repositoryRoot,
    concerns: concernIds === null ? null : [...concernIds],
    modelOrigin: selection.projectOrigin ?? selection.origin,
  };
};

export const resolveInstructionMethod = (
  input: Readonly<{
    config: AgentInstructionsConfig;
    kind: WorkItemKind;
    stage: InstructionStage;
    role: RunRole;
    qa: boolean;
    projectId: ProjectId;
    concernIds: readonly ConcernId[];
    configuredDefault: OpenCodeModelRef | null;
    sha256Text: (text: string) => Sha256;
  }>,
): LegacyInstructionMethod =>
  selectProjectEffectiveMethod({
    ...input,
    repositoryRoot: null,
    concernIds: input.concernIds,
  }).method;

export type ModelSelectionForMethod = EffectiveInstructionModel &
  Readonly<{
    kind: WorkItemKind;
    stage: InstructionStage;
    role: RunRole;
    qa: boolean;
  }>;

export const modelSelectionForMethods = (
  input: Readonly<{
    config: AgentInstructionsConfig;
    kind: WorkItemKind;
    configuredDefault: OpenCodeModelRef | null;
  }>,
): readonly ModelSelectionForMethod[] =>
  TASK_INSTRUCTION_VARIANTS.map((variant) => ({
    kind: input.kind,
    stage: variant.stage,
    role: variant.role,
    qa: variant.qa,
    ...resolveEffectiveInstructionModel(input.config, { kind: input.kind, ...variant }, input.configuredDefault),
  }));

// Re-exported building blocks that the converter needs for current v3 work.
export {
  AgentInstructionsConfigV3Schema,
  CuratedSkillSourceRecordSchema,
  SkillLibrarySourceCatalogSchema,
  type CuratedSkillSourceRecord,
  type SkillLibrarySourceCatalog,
  type InstructionAssignmentModelRef,
};
