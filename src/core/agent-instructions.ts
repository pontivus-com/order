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
  WorkStage,
} from "./contracts.ts";
import {
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  type CuratedSkillSourceRecord,
  type InstructionAssignmentV3,
  type InstructionBindingV3,
  type InstructionConditionalV3,
  type InstructionMethod,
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

/** Parse and validate the current strict v3 Project-scoped instruction document. */
export const parseProjectAgentInstructionsConfig = (bytes: Uint8Array): AgentInstructionsConfigV3 => {
  const text = decodeAgentInstructionsBytes(bytes);
  const parsed: unknown = JSON.parse(text);
  return AgentInstructionsConfigV3Schema.parse(parsed);
};

/** Deterministic serialization of a complete strict v3 configuration document (one canonical JSON + LF). */
export const serializeAgentInstructionsConfig = (config: AgentInstructionsConfigV3): string =>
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
 * Validate every curated skill origin against the immutable catalog. A CURATED
 * origin must name an exact record with matching id and effective bytes; a
 * LOCAL origin must not claim packaged provenance. No provenance is inferred
 * and no predecessor document shape is admitted.
 */
export const validateSkillSourceRecords = (
  config: AgentInstructionsConfigV3,
  catalog: SkillLibrarySourceCatalog,
  sha256Text: (text: string) => Sha256,
): void => {
  const byId = new Map(catalog.records.map((record) => [record.sourceId, record] as const));
  for (const skill of config.skills) {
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
  config: AgentInstructionsConfigV3,
  key: AssignmentKeyTuple,
): InstructionAssignmentV3 | null => {
  const target = assignmentKey(key);
  const found = config.assignments.find((a) => assignmentKey(a) === target);
  return found ?? null;
};

/** Effective model for one key: exact Project entry, else same-Project default, else fail closed. */
export type EffectiveInstructionModel = Readonly<{
  model: OpenCodeModelRef;
  origin: ProjectMethodOrigin;
}>;

/**
 * The one model matcher. It selects only the exact Project's assignmentModels
 * then that same Project's defaultModel; it never consults a global/v4 default,
 * a foreign Project or a predecessor-origin vocabulary.
 */
const selectedInstructionModel = (
  key: AssignmentKeyTuple,
  project: ProjectWorkflowSettings,
): EffectiveInstructionModel | null => {
  const label = assignmentKey(key);
  const projectMatching = project.assignmentModels.filter((entry) => assignmentKey(entry) === label);
  if (projectMatching.length > 1) {
    throw new Error(`ambiguous Project instruction model selection for ${label}`);
  }
  if (projectMatching.length === 1) {
    return { model: projectMatching[0].model, origin: "PROJECT_ASSIGNMENT" };
  }
  if (project.defaultModel !== null) {
    return { model: project.defaultModel, origin: "PROJECT_DEFAULT" };
  }
  return null;
};

export const resolveEffectiveInstructionModel = (
  key: AssignmentKeyTuple,
  project: ProjectWorkflowSettings,
): EffectiveInstructionModel => {
  const selection = selectedInstructionModel(key, project);
  if (selection === null)
    throw Object.assign(new TypeError(`missing Project instruction model for ${assignmentKey(key)}`), {
      orderCode: "PROJECT_MODEL_REQUIRED" as const,
    });
  return selection;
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
    throw Object.assign(
      new TypeError(`Project identity fence requires the registered repository root for ${projectId}`),
      {
        orderCode: "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION" as const,
      },
    );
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
  config: AgentInstructionsConfigV3;
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath;
  kind: WorkItemKind;
  stage: InstructionStage;
  role: RunRole;
  qa: boolean;
  /** null = no concern context supplied; [] = explicitly zero manifest concerns. */
  concernIds: readonly ConcernId[] | null;
  sha256Text: (text: string) => Sha256;
}>;

/** One selected method plus the exact Project provenance it was resolved against. */
export type ProjectEffectiveMethod = Readonly<{
  method: InstructionMethod;
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath;
  concerns: readonly ConcernId[] | null;
  modelOrigin: ProjectMethodOrigin;
}>;

/**
 * P6 §35.12 — the ONE pure Project-effective method/model selector, consumed by
 * both Run binding and the Settings preview. No I/O, no workflow authority, no
 * second registry: it resolves the exact Project row or the immutable shipped
 * template, applies same-Project Markdown precedence, required-first dedup and
 * exact pair/triple concerns, and chooses assignment model before same-Project
 * default with no foreign/global/predecessor fallback.
 */
export const selectProjectEffectiveMethod = (input: ProjectEffectiveMethodInput): ProjectEffectiveMethod => {
  const { config, projectId, repositoryRoot, kind, stage, role, qa, concernIds, sha256Text } = input;
  const key = { kind, stage, role, qa };
  const label = assignmentKey(key);
  const project = exactProjectSettings(config, projectId, repositoryRoot);
  if (project === null) {
    throw Object.assign(new TypeError(`Configure Project ${projectId} before starting work`), {
      orderCode: "PROJECT_CONFIGURATION_REQUIRED" as const,
    });
  }

  const override = project.assignmentOverrides.find((candidate) => assignmentKey(candidate) === label);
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
    const origin = definition?.origin;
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
  const matches = new Map<string, Set<ConcernId | null>>();
  for (const entry of assignment.conditional) {
    if (!projectConditionalIsAdmitted(entry, { projectId, concerns: concernIds })) continue;
    const admitted = matches.get(entry.skillId) ?? new Set<ConcernId | null>();
    admitted.add("concernId" in entry ? entry.concernId : null);
    matches.set(entry.skillId, admitted);
  }
  const required = new Set(assignment.required);
  // Render each skill once. A required skill still retains the complete,
  // deterministic set of conditional matches that also selected it.
  for (const id of new Set([...required, ...[...matches.keys()].sort()])) {
    const admitted = [...(matches.get(id) ?? [])].sort((a, b) =>
      a === b ? 0 : a === null ? -1 : b === null ? 1 : a < b ? -1 : 1,
    );
    selected.push({
      ...skillText(id),
      selection: required.has(id) ? "REQUIRED" : "CONDITIONAL",
      matches: admitted.map((concernId) => ({ projectId, concernId })),
    });
  }

  const selection = resolveEffectiveInstructionModel(key, project);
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
    modelOrigin: selection.origin,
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
    const selection = project === null ? null : selectedInstructionModel(key, project);
    const selectedModel = selection?.model ?? null;
    const origin: "ASSIGNMENT" | "INHERITED" | "MISSING" =
      selection === null ? "MISSING" : selection.origin === "PROJECT_ASSIGNMENT" ? "ASSIGNMENT" : "INHERITED";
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

/** Run binding projection: the same one pure selector, never a second matcher. */
export const resolveInstructionMethod = (
  input: Readonly<{
    config: AgentInstructionsConfigV3;
    kind: WorkItemKind;
    stage: InstructionStage;
    role: RunRole;
    qa: boolean;
    projectId: ProjectId;
    repositoryRoot: AbsoluteDirectoryPath;
    concernIds: readonly ConcernId[];
    sha256Text: (text: string) => Sha256;
  }>,
): InstructionMethod =>
  selectProjectEffectiveMethod({
    ...input,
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

/** The installer and the active daemon require the same closed method set. */
export const requireBindingMethods = (
  binding: InstructionBindingV3,
  kind: WorkItemKind,
  stage: WorkStage,
  sha256Text: (text: string) => Sha256,
): void => {
  const variants =
    binding.origin === "NEW_TASK" ? TASK_INSTRUCTION_VARIANTS : [{ stage, role: "STAGE", qa: false } as const];
  if (
    (binding.origin === "NEW_TASK") !== (stage === "EXECUTION") ||
    binding.methods.length !== variants.length ||
    variants.some(
      (variant) =>
        !binding.methods.some(
          (method) =>
            method.kind === kind &&
            method.stage === variant.stage &&
            method.role === variant.role &&
            method.qa === variant.qa,
        ),
    ) ||
    binding.methods.some((method) =>
      [method.prompt, ...method.skills].some((part) => sha256Text(part.markdown) !== part.sha256),
    )
  )
    throw new TypeError("incomplete or corrupt Project instruction binding");
};

/** Resolve the complete immutable method set for a task's first admitted Run. */
export const resolveTaskInstructionMethods = (
  input: Readonly<{
    config: AgentInstructionsConfigV3;
    kind: WorkItemKind;
    projectId: ProjectId;
    repositoryRoot: AbsoluteDirectoryPath;
    concernIds: readonly ConcernId[];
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
