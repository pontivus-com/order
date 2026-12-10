import { canonicalJson } from "./canonical.ts";
import type {
  AbsoluteDirectoryPath,
  ConcernId,
  InstructionStage,
  ProjectId,
  ProjectMethodOrigin,
  RunId,
  RunRole,
  Sha256,
  WorkItemKind,
} from "./contracts.ts";
import {
  type AgentInstructionsConfig,
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigSchema,
  AgentInstructionsConfigV3Schema,
  type CuratedSkillSourceRecord,
  type InstructionAssignment,
  type InstructionAssignmentV3,
  type InstructionConditionalV3,
  type InstructionMethod,
  type InstructionModelOrigin,
  type InstructionSkillOrigin,
  type OpenCodeModelRef,
  type ProjectModelReadiness,
  type ProjectWorkflowSettings,
  type RunInstructionProvenance,
  type SkillLibrarySourceCatalog,
  SkillLibrarySourceCatalogSchema,
} from "./contracts.ts";

/** Strict UTF-8 decode: malformed bytes fail closed rather than being replaced. */
export const decodeAgentInstructionsBytes = (bytes: Uint8Array): string =>
  new TextDecoder("utf-8", { fatal: true }).decode(bytes);

/** Parse and validate a complete shipped or saved (v1/v2) instruction document. */
export const parseAgentInstructionsConfig = (bytes: Uint8Array): AgentInstructionsConfig => {
  const text = decodeAgentInstructionsBytes(bytes);
  const parsed: unknown = JSON.parse(text);
  return AgentInstructionsConfigSchema.parse(parsed);
};

/** Parse and validate the current strict v3 Project-scoped instruction document. */
export const parseProjectAgentInstructionsConfig = (bytes: Uint8Array): AgentInstructionsConfigV3 => {
  const text = decodeAgentInstructionsBytes(bytes);
  const parsed: unknown = JSON.parse(text);
  return AgentInstructionsConfigV3Schema.parse(parsed);
};

/** Deterministic serialization of a complete configuration document (one canonical JSON + LF). */
export const serializeAgentInstructionsConfig = (config: AgentInstructionsConfig | AgentInstructionsConfigV3): string =>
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

type AssignmentKeyTuple = Readonly<{
  kind: WorkItemKind;
  stage: InstructionStage;
  role: RunRole;
  qa: boolean;
}>;

export const assignmentKey = (a: AssignmentKeyTuple): string =>
  `${a.kind}/${a.stage}/${a.role}/${a.qa ? "QA" : "ORDINARY"}`;

export const findAssignment = (
  config: AgentInstructionsConfig | AgentInstructionsConfigV3,
  key: AssignmentKeyTuple,
): InstructionAssignment | InstructionAssignmentV3 | null => {
  const target = assignmentKey(key);
  const found = config.assignments.find((a) => assignmentKey(a) === target);
  return found ?? null;
};

/** Effective model for one key: exact Project entry, else same-Project default, else fail closed. */
export type EffectiveInstructionModel = Readonly<{
  model: OpenCodeModelRef;
  /** Legacy-shaped origin keeps historical v1/v2 consumers byte-compatible. */
  origin: InstructionModelOrigin;
  /** Precise Project provenance, present only for strict v3 selections. */
  projectOrigin?: ProjectMethodOrigin;
}>;

/**
 * The single model matcher. With a Project row it selects only that Project's
 * assignmentModels then that same Project's defaultModel; it never consults a
 * v4/global default or another Project. Without a row it preserves the strict
 * read-only v1/v2 selector for historical evidence.
 */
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

/**
 * Exact identity fence (§35.12): one ProjectId is admissible only together with
 * its exact canonical Git root. A different root reusing the same ProjectId is
 * refused; a disconnected row is retained literally and never reactivated.
 */
export const exactProjectSettings = (
  config: AgentInstructionsConfigV3,
  projectId: ProjectId,
  repositoryRoot: AbsoluteDirectoryPath | null,
): ProjectWorkflowSettings | null => {
  const matches = config.projectSettings.filter((settings) => settings.projectId === projectId);
  if (matches.length > 1) {
    throw new Error(`ambiguous Project settings for ${projectId}`);
  }
  const row = matches[0];
  if (row === undefined) return null;
  if (repositoryRoot === null || row.repositoryRoot !== repositoryRoot) {
    throw new Error(`Project identity fence refused for ${projectId}: exact canonical Git root required`);
  }
  return row;
};

/** The one exact conditional matcher: Project-only pair or manifest-concern triple. */
export const projectConditionalIsAdmitted = (
  conditional: InstructionConditionalV3,
  input: Readonly<{ projectId: ProjectId; concerns: readonly ConcernId[] | null }>,
): boolean => {
  if (conditional.projectId !== input.projectId) return false;
  if (!("concernId" in conditional)) return true;
  return input.concerns?.includes(conditional.concernId) ?? false;
};

/** Input to the one pure Project method/model selector. */
export type ProjectEffectiveMethodInput = Readonly<{
  config: AgentInstructionsConfig | AgentInstructionsConfigV3;
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath | null;
  kind: WorkItemKind;
  stage: InstructionStage;
  role: RunRole;
  qa: boolean;
  /** null = no concern context supplied; [] = explicitly zero manifest concerns. */
  concernIds: readonly ConcernId[] | null;
  configuredDefault: OpenCodeModelRef | null;
  sha256Text: (text: string) => Sha256;
}>;

/** One selected method plus the exact Project provenance it was resolved against. */
export type ProjectEffectiveMethod = Readonly<{
  method: InstructionMethod;
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath | null;
  concerns: readonly ConcernId[] | null;
  modelOrigin: InstructionModelOrigin | ProjectMethodOrigin;
}>;

/**
 * P6 §35.12 — the ONE pure Project-effective method/model selector, consumed by
 * both Run binding and the Settings preview. No I/O, no workflow authority, no
 * second registry: it resolves the exact Project row or the immutable shipped
 * template, applies same-Project Markdown precedence, required-first dedup and
 * exact pair/triple concerns, and chooses assignment model before same-Project
 * default with no foreign/global fallback.
 */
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
  const method: InstructionMethod = {
    kind,
    stage,
    role,
    qa,
    model: selection.model,
    modelOrigin: selection.origin,
    prompt: { id: assignment.promptId, markdown: promptMarkdown, sha256: sha256Text(promptMarkdown) },
    skills: selected,
  };
  return {
    method,
    projectId,
    repositoryRoot,
    concerns: concernIds === null ? null : [...concernIds],
    modelOrigin: selection.projectOrigin ?? selection.origin,
  };
};

/** Settings preview: the same pure selector, projected without any Run effect. */
export const previewProjectEffectiveMethod = (input: ProjectEffectiveMethodInput) => {
  const selected = selectProjectEffectiveMethod(input);
  return {
    projectId: selected.projectId,
    repositoryRoot: selected.repositoryRoot,
    concerns: selected.concerns,
    model: selected.method.model,
    modelOrigin: selected.modelOrigin,
    prompt: selected.method.prompt,
    skills: selected.method.skills,
  };
};

/** Per-Project model readiness from the same strict v3 row; missing stays local. */
export const projectModelReadiness = (
  input: Readonly<{
    config: AgentInstructionsConfigV3;
    projectId: ProjectId;
    repositoryRoot: AbsoluteDirectoryPath;
  }>,
): ProjectModelReadiness => {
  const project = exactProjectSettings(input.config, input.projectId, input.repositoryRoot);
  const assignments = input.config.assignments.map((assignment) => {
    const key = {
      kind: assignment.kind,
      stage: assignment.stage,
      role: assignment.role,
      qa: assignment.qa,
    };
    const label = assignmentKey(key);
    const matching = project?.assignmentModels.filter((entry) => assignmentKey(entry) === label) ?? [];
    const selectedModel = matching.length === 1 ? matching[0].model : (project?.defaultModel ?? null);
    const origin: InstructionModelOrigin | "MISSING" =
      matching.length === 1 ? "ASSIGNMENT" : matching.length === 0 && selectedModel !== null ? "INHERITED" : "MISSING";
    return { ...key, selectedModel, origin };
  });
  return {
    projectId: input.projectId,
    repositoryRoot: input.repositoryRoot,
    configuredDefault: project?.defaultModel ?? null,
    assignments,
    missing: assignments
      .filter((entry) => entry.origin === "MISSING")
      .map(({ kind, stage, role, qa }) => ({ kind, stage, role, qa })),
  };
};

/** Read-only Run provenance projection for one retained Project-effective selection. */
export const runInstructionProvenance = (
  input: Readonly<{
    runId: RunId;
    configurationSha256: Sha256;
    selected: ProjectEffectiveMethod;
  }>,
): RunInstructionProvenance => {
  const { selected } = input;
  if (selected.repositoryRoot === null) {
    throw new TypeError("Run provenance requires the exact registered Project root");
  }
  if (selected.modelOrigin !== "PROJECT_ASSIGNMENT" && selected.modelOrigin !== "PROJECT_DEFAULT") {
    throw new TypeError("Run provenance requires a Project-scoped model origin");
  }
  const model = selected.method.model;
  if (model === undefined) throw new TypeError("Run provenance requires a bound method model");
  return {
    runId: input.runId,
    projectId: selected.projectId,
    repositoryRoot: selected.repositoryRoot,
    configurationSha256: input.configurationSha256,
    model,
    origin: selected.modelOrigin,
    concerns: selected.concerns,
    methodDigest: instructionMethodDigest(selected.method),
    promptId: selected.method.prompt.id,
    skillIds: selected.method.skills.map((skill) => skill.id),
  };
};

/**
 * Run binding entry point. Historical v1/v2 runs keep their exact read-only
 * resolution; the same pure selector that backs the Settings preview owns all
 * method/model choice, so there is no duplicate matcher.
 */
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
): InstructionMethod =>
  selectProjectEffectiveMethod({
    ...input,
    repositoryRoot: null,
    concernIds: input.concernIds,
  }).method;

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
