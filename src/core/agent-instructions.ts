import { canonicalJson } from "./canonical.ts";
import type { ConcernId, InstructionStage, ProjectId, RunRole, WorkItemKind } from "./contracts.ts";
import {
  type AgentInstructionsConfig,
  AgentInstructionsConfigSchema,
  type CuratedSkillSourceRecord,
  type InstructionAssignment,
  type InstructionMethod,
  type InstructionModelOrigin,
  type InstructionSkill,
  type InstructionSkillOrigin,
  type OpenCodeModelRef,
  type Sha256,
  type SkillLibrarySourceCatalog,
  SkillLibrarySourceCatalogSchema,
} from "./contracts.ts";

/** Strict UTF-8 decode: malformed bytes fail closed rather than being replaced. */
export const decodeAgentInstructionsBytes = (bytes: Uint8Array): string =>
  new TextDecoder("utf-8", { fatal: true }).decode(bytes);

/** Parse and validate a complete shipped or saved instruction configuration document. */
export const parseAgentInstructionsConfig = (bytes: Uint8Array): AgentInstructionsConfig => {
  const text = decodeAgentInstructionsBytes(bytes);
  const parsed: unknown = JSON.parse(text);
  return AgentInstructionsConfigSchema.parse(parsed);
};

/** Deterministic serialization of a complete configuration document (one canonical JSON + LF). */
export const serializeAgentInstructionsConfig = (config: AgentInstructionsConfig): string =>
  `${canonicalJson(config)}\n`;

/** Parse the single immutable packaged source-record catalog (D05.7). */
export const parseSkillLibrarySourceCatalog = (bytes: Uint8Array): SkillLibrarySourceCatalog =>
  SkillLibrarySourceCatalogSchema.parse(JSON.parse(decodeAgentInstructionsBytes(bytes)));

/** Stable curated identity: provenance and effective bytes, never prose labels. */
export const curatedSkillSourceIdentity = (record: CuratedSkillSourceRecord): string =>
  canonicalJson({
    sourceId: record.sourceId,
    repository: record.repository,
    commit: record.commit,
    originalPath: record.originalPath,
    originalBlob: record.originalBlob,
    sha256: record.sha256,
  });

/**
 * Validate every v2 skill origin against the immutable catalog. A CURATED
 * origin must name an exact record with matching id and effective bytes; a
 * LOCAL origin must not claim packaged provenance. v1 skills are LOCAL by
 * construction and are preserved unchanged. No provenance is inferred.
 */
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

export const assignmentKey = (a: Readonly<InstructionAssignment>): string =>
  `${a.kind}/${a.stage}/${a.role}/${a.qa ? "QA" : "ORDINARY"}`;

export const findAssignment = (
  config: AgentInstructionsConfig,
  key: Readonly<{ kind: WorkItemKind; stage: InstructionStage; role: RunRole; qa: boolean }>,
): InstructionAssignment | null => {
  const target = `${key.kind}/${key.stage}/${key.role}/${key.qa ? "QA" : "ORDINARY"}`;
  const found = config.assignments.find((a) => assignmentKey(a) === target);
  return found ?? null;
};

/** Effective model for one assignment key: explicit entry, else centralized default, else fail closed. */
export type EffectiveInstructionModel = Readonly<{
  model: OpenCodeModelRef;
  origin: InstructionModelOrigin;
}>;

export const resolveEffectiveInstructionModel = (
  config: AgentInstructionsConfig,
  key: Readonly<{ kind: WorkItemKind; stage: InstructionStage; role: RunRole; qa: boolean }>,
  configuredDefault: OpenCodeModelRef | null,
): EffectiveInstructionModel => {
  const matching =
    config.modelSelection?.assignmentModels.filter(
      (entry) => entry.kind === key.kind && entry.stage === key.stage && entry.role === key.role && entry.qa === key.qa,
    ) ?? [];
  const label = `${key.kind}/${key.stage}/${key.role}/${key.qa ? "QA" : "ORDINARY"}`;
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
): InstructionMethod => {
  const { config, kind, stage, role, qa, projectId, concernIds, configuredDefault, sha256Text } = input;
  const selection = resolveEffectiveInstructionModel(config, { kind, stage, role, qa }, configuredDefault);
  const assignment = findAssignment(config, { kind, stage, role, qa });
  if (!assignment) {
    throw new Error(`no admitted instruction assignment for ${kind}/${stage}/${role}/${qa ? "QA" : "ORDINARY"}`);
  }
  const prompt = config.prompts.find((p) => p.id === assignment.promptId);
  if (!prompt) throw new Error(`missing step prompt ${assignment.promptId}`);

  const byId = (id: string): InstructionSkill => {
    const skill = config.skills.find((s) => s.id === id);
    if (!skill) throw new Error(`missing skill ${id}`);
    return skill;
  };
  const concerns = new Set(concernIds);
  const originOf = (skill: InstructionSkill): { origin: InstructionSkillOrigin } | Record<string, never> =>
    "origin" in skill && skill.origin !== undefined ? { origin: skill.origin as InstructionSkillOrigin } : {};
  const selected: {
    id: string;
    sha256: Sha256;
    markdown: string;
    origin?: InstructionSkillOrigin;
    selection: "REQUIRED" | "CONDITIONAL";
    matches: readonly { projectId: ProjectId; concernId: ConcernId }[];
  }[] = [];
  const seen = new Set<string>();

  for (const id of assignment.required) {
    if (seen.has(id)) continue;
    const skill = byId(id);
    seen.add(id);
    selected.push({
      id: skill.id,
      markdown: skill.markdown,
      sha256: sha256Text(skill.markdown),
      ...originOf(skill),
      selection: "REQUIRED",
      matches: [],
    });
  }
  const conditional = [...assignment.conditional].sort((a, b) =>
    a.skillId < b.skillId ? -1 : a.skillId > b.skillId ? 1 : 0,
  );
  for (const c of conditional) {
    if (c.projectId !== projectId || !concerns.has(c.concernId)) continue;
    if (seen.has(c.skillId)) continue;
    const skill = byId(c.skillId);
    seen.add(skill.id);
    selected.push({
      id: skill.id,
      markdown: skill.markdown,
      sha256: sha256Text(skill.markdown),
      ...originOf(skill),
      selection: "CONDITIONAL",
      matches: [{ projectId: c.projectId, concernId: c.concernId }],
    });
  }

  return {
    kind,
    stage,
    role,
    qa,
    model: selection.model,
    modelOrigin: selection.origin,
    prompt: { id: prompt.id, markdown: prompt.markdown, sha256: sha256Text(prompt.markdown) },
    skills: selected,
  };
};

/** The five ordinary and linked-QA role variants bound as one immutable task chain. */
export const TASK_INSTRUCTION_VARIANTS = [
  { stage: "EXECUTION", role: "BUILDER", qa: false },
  { stage: "EXECUTION", role: "REVIEWER", qa: false },
  { stage: "EXECUTION", role: "REMEDIATOR", qa: false },
  { stage: "EXECUTION", role: "REVIEWER", qa: true },
  { stage: "EXECUTION", role: "REMEDIATOR", qa: true },
] as const satisfies readonly { stage: InstructionStage; role: RunRole; qa: boolean }[];

/** Effective model selection for all five task-chain role variants, in TASK_INSTRUCTION_VARIANTS order. */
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

/** Resolve the complete immutable method set for a task's first admitted Run. */
export const resolveTaskInstructionMethods = (
  input: Readonly<{
    config: AgentInstructionsConfig;
    kind: WorkItemKind;
    projectId: ProjectId;
    concernIds: readonly ConcernId[];
    configuredDefault: OpenCodeModelRef | null;
    sha256Text: (text: string) => Sha256;
  }>,
): readonly InstructionMethod[] =>
  TASK_INSTRUCTION_VARIANTS.map((variant) => resolveInstructionMethod({ ...input, ...variant }));

/** Select the exact method variant for one Run from a retained immutable binding. */
export const findBoundInstructionMethod = (
  methods: readonly InstructionMethod[],
  key: Readonly<{ kind: WorkItemKind; stage: InstructionStage; role: RunRole; qa: boolean }>,
): InstructionMethod => {
  const found = methods.find(
    (method) =>
      method.kind === key.kind && method.stage === key.stage && method.role === key.role && method.qa === key.qa,
  );
  if (found === undefined) {
    throw new TypeError(
      `retained instruction binding has no method for ${key.kind}/${key.stage}/${key.role}/${key.qa ? "QA" : "ORDINARY"}`,
    );
  }
  return found;
};

/** Stable identity of a method selection, independent of canonical authority/contextHash. */
export const instructionMethodIdentity = (method: InstructionMethod): string =>
  canonicalJson({
    ...(method.model === undefined ? {} : { model: method.model, modelOrigin: method.modelOrigin }),
    prompt: { id: method.prompt.id, sha256: method.prompt.sha256 },
    skills: method.skills.map((skill) => ({
      id: skill.id,
      sha256: skill.sha256,
      // v1 skills carry no origin; retained identities stay byte-identical.
      ...("origin" in skill && skill.origin !== undefined ? { origin: skill.origin } : {}),
    })),
  });

/** Render the resolved method as separately labelled, non-authority instructions. */
export const renderInstructionMethod = (method: InstructionMethod): string => {
  const lines = [
    "## Selected workflow method (editable methodology, not canonical authority)",
    `Step prompt [${method.prompt.id}]:`,
    method.prompt.markdown.trimEnd(),
  ];
  for (const skill of method.skills) {
    const reason = skill.selection === "REQUIRED" ? "required" : "conditional";
    lines.push(`Discipline skill [${skill.id}] (${reason}):`, skill.markdown.trimEnd());
  }
  return `${lines.join("\n")}\n`;
};

/** Canonical identity of the effective method selection, independent of authority/contextHash. */
export const instructionMethodDigest = (method: InstructionMethod): string => canonicalJson(method);
