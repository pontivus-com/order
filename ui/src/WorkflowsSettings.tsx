import { Selector } from "@astryxdesign/core/Selector";
import { TextArea } from "@astryxdesign/core/TextArea";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { assignmentKey, exactProjectSettings } from "../../src/core/agent-instructions.ts";
import {
  type AbsoluteDirectoryPath,
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  type ExpectedHashWriteResult,
  type InstructionAssignmentV3,
  type InstructionConditionalV3,
  type ProjectId,
  type ProjectWorkflowSettings,
  type Sha256,
  Sha256Schema,
} from "../../src/core/contracts.ts";
import {
  type AgentInstructionsSettingsProps,
  errorText,
  invalidateInstructions,
  saveConfiguration,
  shippedConfig,
} from "./AgentInstructionsSettings.tsx";
import * as api from "./http.ts";
import { modelRefKey, modelRefLabel, projectEffectiveMethodPreview } from "./instruction-presentation.ts";
import { MarkdownEditor } from "./MarkdownEditor.tsx";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchForm, type WorkbenchFormGroup } from "./primitives/WorkbenchForm.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { exactInstalledProject } from "./settings-queries.ts";

type ConditionalReference = InstructionConditionalV3;

/**
 * The one pure S-01 selector requires an injected text hasher. A browser
 * preview is synchronous and never displays or persists those hashes; a stable
 * well-formed placeholder keeps the preview free of a second hashing owner.
 */
const previewSha256Text = (_text: string): Sha256 => Sha256Schema.parse(`sha256:${"0".repeat(64)}`);

const rowFor = (
  config: AgentInstructionsConfigV3,
  projectId: ProjectId,
  repositoryRoot: AbsoluteDirectoryPath,
): ProjectWorkflowSettings | null => {
  try {
    return exactProjectSettings(config, projectId, repositoryRoot);
  } catch {
    return null;
  }
};

const emptyRow = (projectId: ProjectId, repositoryRoot: AbsoluteDirectoryPath): ProjectWorkflowSettings => ({
  projectId,
  repositoryRoot,
  defaultModel: null,
  assignmentOverrides: [],
  assignmentModels: [],
  promptOverrides: [],
  skillOverrides: [],
});

const referenceKey = (reference: ConditionalReference): string =>
  `${reference.skillId}/${reference.projectId}/${"concernId" in reference ? reference.concernId : ""}`;

const makeReference = (skillId: string, projectId: ProjectId, concernId: string): ConditionalReference =>
  concernId === "" ? { skillId, projectId } : { skillId, projectId, concernId };

const sameReference = (left: ConditionalReference, right: ConditionalReference): boolean =>
  referenceKey(left) === referenceKey(right);

const stageLabels = {
  R1: "Research",
  R2: "Requirements",
  DESIGN: "Design",
  PLAN: "Plan",
  R3: "Readiness review",
  EXECUTION: "Execution",
} as const;

const roleLabel = (assignment: InstructionAssignmentV3): string =>
  (assignment.qa ? "QA " : "") +
  (assignment.role === "STAGE"
    ? "Stage"
    : assignment.role === "BUILDER"
      ? "Builder"
      : assignment.role === "REVIEWER"
        ? "Reviewer"
        : "Remediator");

const stepLabel = (assignment: InstructionAssignmentV3): string =>
  `${stageLabels[assignment.stage]} · ${roleLabel(assignment)}`;

const categoryLabels = {
  CHANGE: "Change",
  DEFECT: "Defect",
  INVESTIGATION: "Investigation",
  AUDIT: "Audit",
} as const;

const originLabel = (origin: string | undefined): string =>
  origin === "PROJECT_ASSIGNMENT"
    ? "Explicit assignment · this Project"
    : origin === "PROJECT_DEFAULT"
      ? "Inherited · this Project default"
      : origin === "ASSIGNMENT"
        ? "Explicit assignment"
        : origin === "INHERITED"
          ? "Inherited"
          : "No Project model selected yet";

/**
 * S-05/b: every field below is a row in the exact Project's v3 settings. The
 * Project identity and canonical root come from the route; there is no editor
 * Project picker, no second registry and no global/legacy fallback.
 */
export type ProjectWorkflowsSettingsProps = AgentInstructionsSettingsProps &
  Readonly<{ projectId: ProjectId; repositoryRoot: AbsoluteDirectoryPath }>;

export const WorkflowsSettings = ({
  projectId,
  repositoryRoot,
  onDirtyChange,
  onPendingChange,
  onSelectionChange,
}: ProjectWorkflowsSettingsProps) => {
  const queryClient = useQueryClient();
  const stateQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsAgentInstructionsProject(projectId, repositoryRoot),
    queryFn: () => api.getProjectAgentInstructionsState(projectId, repositoryRoot),
  });
  const modelsQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsModels,
    queryFn: api.getAvailableOpenCodeModels,
  });
  const configQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsConfig,
    queryFn: api.getOrderConfigV5State,
  });
  const repositoriesQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsRepositories,
    queryFn: api.getConnectedRepositories,
  });
  const projectsQuery = useQuery({
    queryKey: workbenchQueryKeys.projects,
    queryFn: api.listProjects,
  });

  // Exact identity + READY registration + canonical Git root are rechecked
  // before editing and before every Save; ATTENTION/disconnected/reused ids
  // stay read-only recovery. The strict v5 client already parsed the daemon
  // state; a failed parse is a query error, not unloaded configuration.
  const installed =
    configQuery.data === undefined || repositoriesQuery.data === undefined
      ? null
      : exactInstalledProject(configQuery.data.config, repositoriesQuery.data, projectId, repositoryRoot);
  const exactProject = installed?.status === "READY" ? installed : null;

  const concerns = useMemo(() => {
    if (exactProject === null) return [] as string[];
    const manifest = (projectsQuery.data ?? []).find((row) => row.projectId === projectId);
    return Object.keys(manifest?.concerns ?? {}).sort();
  }, [exactProject, projectsQuery.data, projectId]);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selectedByCategory = useRef<Partial<Record<InstructionAssignmentV3["kind"], string>>>({});
  const [requestedKey, setRequestedKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<AgentInstructionsConfigV3 | null>(null);
  const [draftBase, setDraftBase] = useState<Readonly<{
    configuration: AgentInstructionsConfigV3;
    sha256: Sha256;
  }> | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [saveConflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const pendingRef = useRef(false);
  const accepted = useRef(false);
  const [uncertain, setUncertain] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editorVersion, setEditorVersion] = useState(0);
  const [skillChoice, setSkillChoice] = useState("");
  const [requiredSkillChoice, setRequiredSkillChoice] = useState("");
  const [concernChoice, setConcernChoice] = useState("");
  const [skillContentChoice, setSkillContentChoice] = useState("");
  const [saveRequest, setSaveRequest] = useState(0);
  const [cancelRequest, setCancelRequest] = useState(0);
  const [conditionalEdit, setConditionalEdit] = useState<Readonly<{
    index: number;
    reference: ConditionalReference;
  }> | null>(null);

  const state = stateQuery.data ?? null;
  const config = draft ?? draftBase?.configuration ?? state?.configuration ?? null;
  const projectRow = config === null ? null : rowFor(config, projectId, repositoryRoot);
  const conflict = saveConflict || (!saving && draftBase !== null && state?.sha256 !== draftBase.sha256);
  const assignments = config?.assignments ?? [];
  const firstAssignment = assignments[0];
  const activeKey = selectedKey ?? (firstAssignment === undefined ? null : assignmentKey(firstAssignment));
  const activeAssignment = assignments.find((item) => assignmentKey(item) === activeKey) ?? null;
  const activeOverride = projectRow?.assignmentOverrides.find((item) => assignmentKey(item) === activeKey) ?? null;
  const effectiveAssignment = activeAssignment === null ? null : (activeOverride ?? activeAssignment);
  const required = effectiveAssignment?.required ?? [];
  const conditional = effectiveAssignment?.conditional ?? [];
  const promptId = activeAssignment?.promptId ?? null;
  const promptDefinition = config?.prompts.find((item) => item.id === promptId) ?? null;
  const promptMarkdown =
    projectRow?.promptOverrides.find((item) => item.id === promptId)?.markdown ?? promptDefinition?.markdown ?? "";
  const pendingAdd = requiredSkillChoice !== "" || skillChoice !== "" || concernChoice !== "";
  const committableDirty = editorDirty || draft !== null;
  const dirty = committableDirty || conditionalEdit !== null || pendingAdd;
  const readOnly = exactProject === null || stateQuery.isError || configQuery.isError || repositoriesQuery.isError;
  const blocked = saving || conflict || uncertain || readOnly;

  const availableModels = modelsQuery.data ?? [];
  const activeModelEntry = projectRow?.assignmentModels.find((item) => assignmentKey(item) === activeKey) ?? null;
  const effective = useMemo(() => {
    if (config === null || activeAssignment === null || readOnly) return null;
    try {
      // The one S-01 pure Project-effective selector; no second matcher, no
      // DTO, no Run effect and no persistence.
      return projectEffectiveMethodPreview({
        config,
        projectId,
        repositoryRoot,
        kind: activeAssignment.kind,
        stage: activeAssignment.stage,
        role: activeAssignment.role,
        qa: activeAssignment.qa,
        concernIds: concerns,
        sha256Text: previewSha256Text,
      });
    } catch {
      // A Project row with no selected model is a valid incomplete Project.
      return null;
    }
  }, [config, activeAssignment, readOnly, projectId, repositoryRoot, concerns]);

  const modelOptions = useMemo(() => {
    const options: { value: string; label: string; disabled?: boolean }[] = [
      { value: "", label: "Inherit this Project default" },
      ...availableModels.map((model) => ({
        value: modelRefKey(model),
        label: `${model.providerID} / ${model.id}`,
      })),
    ];
    const current = activeModelEntry?.model;
    if (current !== undefined && !availableModels.some((model) => modelRefKey(model) === modelRefKey(current))) {
      options.push({
        value: modelRefKey(current),
        label: `${current.providerID} / ${current.id} (unavailable)`,
        disabled: true,
      });
    }
    return options;
  }, [modelsQuery.data, activeModelEntry]);

  const skillOptions = useMemo(
    () =>
      (config?.skills ?? [])
        .slice()
        .sort((left, right) => left.name.localeCompare(right.name))
        .map((item) => ({ value: item.id, label: item.name })),
    [config?.skills],
  );

  const validReference = (reference: ConditionalReference): boolean =>
    skillOptions.some((item) => item.value === reference.skillId) &&
    reference.projectId === projectId &&
    !readOnly &&
    ("concernId" in reference ? concerns.includes(reference.concernId) : true);

  const skillContentOptions = useMemo(() => {
    const ids = new Set<string>([
      ...required,
      ...conditional.map((item) => item.skillId),
      ...(projectRow?.skillOverrides.map((item) => item.id) ?? []),
      ...(skillContentChoice === "" ? [] : [skillContentChoice]),
    ]);
    return [...ids].map((id) => ({ value: id, label: skillOptions.find((item) => item.value === id)?.label ?? id }));
  }, [required, conditional, projectRow?.skillOverrides, skillContentChoice, skillOptions]);

  const skillContentMarkdown =
    skillContentChoice === ""
      ? ""
      : (projectRow?.skillOverrides.find((item) => item.id === skillContentChoice)?.markdown ??
        effective?.skills.find((item) => item.id === skillContentChoice)?.markdown ??
        config?.skills.find((item) => item.id === skillContentChoice)?.markdown ??
        "");

  useLayoutEffect(() => {
    onDirtyChange?.(dirty || saving || uncertain || conflict);
  }, [dirty, saving, uncertain, conflict, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => {
    onPendingChange?.(saving);
  }, [saving, onPendingChange]);

  useEffect(() => {
    if (activeAssignment !== null && activeKey !== null) selectedByCategory.current[activeAssignment.kind] = activeKey;
    onSelectionChange?.(activeKey);
  }, [activeKey, activeAssignment?.kind, onSelectionChange]);

  const changePending = (value: boolean): void => {
    pendingRef.current = value;
    setSaving(value);
    onPendingChange?.(value);
    if (!value && accepted.current) {
      accepted.current = false;
      resetBuffer();
      setSaved(true);
      invalidateInstructions(queryClient);
    }
  };

  const beginReferenceEdit = (): boolean => {
    if (state === null || conflict || uncertain || pendingRef.current || readOnly) return false;
    if (draftBase === null) setDraftBase({ configuration: state.configuration, sha256: state.sha256 });
    return true;
  };

  const withRow = (
    base: AgentInstructionsConfigV3,
    patch: (row: ProjectWorkflowSettings) => ProjectWorkflowSettings,
  ): AgentInstructionsConfigV3 => ({
    ...base,
    projectSettings: [
      ...base.projectSettings.filter((row) => !(row.projectId === projectId && row.repositoryRoot === repositoryRoot)),
      patch(rowFor(base, projectId, repositoryRoot) ?? emptyRow(projectId, repositoryRoot)),
    ],
  });

  const resetBuffer = (): void => {
    setDraft(null);
    setDraftBase(null);
    setEditorDirty(false);
    setConflict(false);
    setSaved(false);
    setSaveError(null);
    setUncertain(false);
    setConditionalEdit(null);
    setEditorVersion((version) => version + 1);
    setSkillChoice("");
    setRequiredSkillChoice("");
    setConcernChoice("");
    setSkillContentChoice("");
  };

  const handleDirtyChange = (value: boolean, loadedSha256?: Sha256): void => {
    setEditorDirty(value);
    if (value) {
      setSaved(false);
      if (draftBase === null && state !== null) {
        if (loadedSha256 !== state.sha256) setConflict(true);
        else setDraftBase({ configuration: state.configuration, sha256: state.sha256 });
      }
    } else if (draft === null && conditionalEdit === null && !pendingAdd) {
      setDraftBase(null);
    }
  };

  const requestAssignment = (key: string): void => {
    if (pendingRef.current || uncertain || key === activeKey) return;
    if (dirty || conflict) {
      setRequestedKey(key);
      return;
    }
    setSelectedKey(key);
    resetBuffer();
  };

  const updateAssignment = (next: InstructionAssignmentV3): void => {
    if (config === null || activeKey === null || !beginReferenceEdit()) return;
    setDraft(
      withRow(config, (row) => ({
        ...row,
        assignmentOverrides: [...row.assignmentOverrides.filter((item) => assignmentKey(item) !== activeKey), next],
      })),
    );
    setSaved(false);
  };

  // Empty selection explicitly removes this Project's assignment model entry;
  // inheritance then resolves to this same Project's default, never a global.
  const updateAssignmentModel = (value: string): void => {
    if (config === null || activeAssignment === null) return;
    const model = value === "" ? null : availableModels.find((item) => modelRefKey(item) === value);
    if (model === undefined || !beginReferenceEdit()) return;
    const entries = (projectRow?.assignmentModels ?? []).filter((entry) => assignmentKey(entry) !== activeKey).slice();
    if (model !== null)
      entries.push({
        kind: activeAssignment.kind,
        stage: activeAssignment.stage,
        role: activeAssignment.role,
        qa: activeAssignment.qa,
        model,
      });
    setDraft(withRow(config, (row) => ({ ...row, assignmentModels: entries })));
    setSaved(false);
  };

  const updateConditional = (index: number, patch: { skillId?: string; concernId?: string }): void => {
    if (conditionalEdit?.index !== index || !beginReferenceEdit()) return;
    const current = conditionalEdit.reference;
    const skillId = patch.skillId ?? current.skillId;
    const concernId = patch.concernId ?? ("concernId" in current ? current.concernId : "");
    setConditionalEdit({ index, reference: makeReference(skillId, projectId, concernId) });
  };

  const applyConditional = (): void => {
    if (effectiveAssignment === null || conditionalEdit === null || !beginReferenceEdit()) return;
    const { index, reference } = conditionalEdit;
    if (
      !validReference(reference) ||
      conditional.some((item, position) => position !== index && sameReference(item, reference))
    )
      return;
    updateAssignment({
      ...effectiveAssignment,
      conditional: conditional.map((item, position) => (position === index ? reference : item)),
    });
    setConditionalEdit(null);
  };

  const removeConditional = (index: number): void => {
    if (
      effectiveAssignment === null ||
      (conditionalEdit !== null && conditionalEdit.index !== index) ||
      !beginReferenceEdit()
    )
      return;
    setConditionalEdit(null);
    updateAssignment({ ...effectiveAssignment, conditional: conditional.filter((_, position) => position !== index) });
  };

  const addRequired = (): void => {
    if (
      effectiveAssignment === null ||
      !skillOptions.some((item) => item.value === requiredSkillChoice) ||
      !beginReferenceEdit()
    )
      return;
    if (required.includes(requiredSkillChoice)) return;
    updateAssignment({ ...effectiveAssignment, required: [...required, requiredSkillChoice] });
    setRequiredSkillChoice("");
  };

  const removeRequired = (index: number): void => {
    if (effectiveAssignment === null) return;
    updateAssignment({ ...effectiveAssignment, required: required.filter((_, position) => position !== index) });
  };

  const addConditional = (): void => {
    if (effectiveAssignment === null || conditionalEdit !== null || !beginReferenceEdit()) return;
    const reference = makeReference(skillChoice, projectId, concernChoice);
    if (!validReference(reference) || conditional.some((item) => sameReference(item, reference))) return;
    updateAssignment({ ...effectiveAssignment, conditional: [...conditional, reference] });
    setSkillChoice("");
    setConcernChoice("");
  };

  const updateSkillContent = (markdown: string): void => {
    if (config === null || skillContentChoice === "" || markdown.trim() === "" || !beginReferenceEdit()) return;
    setDraft(
      withRow(config, (row) => ({
        ...row,
        skillOverrides: [
          ...row.skillOverrides.filter((item) => item.id !== skillContentChoice),
          { id: skillContentChoice, markdown },
        ],
      })),
    );
    setSaved(false);
  };

  const onSave = async (expectedSha256: Sha256, markdown: string): Promise<ExpectedHashWriteResult> => {
    const loaded =
      queryClient.getQueryData<api.ProjectInstructionState>(workbenchQueryKeys.settingsAgentInstructions) ??
      state ??
      undefined;
    if (
      loaded === undefined ||
      activeAssignment === null ||
      promptId === null ||
      config === null ||
      conditionalEdit !== null ||
      pendingAdd
    )
      throw new Error("A loaded assignment and complete references are required.");
    const baseSha256 = draftBase?.sha256 ?? expectedSha256;
    if (loaded.sha256 !== baseSha256) {
      setConflict(true);
      return { tag: "STALE", currentSha256: loaded.sha256 };
    }
    if (conflict || expectedSha256 !== baseSha256)
      throw new Error("The loaded configuration identity does not match the editor.");
    const configuration = AgentInstructionsConfigV3Schema.parse(
      withRow(config, (row) => ({
        ...row,
        promptOverrides: [...row.promptOverrides.filter((item) => item.id !== promptId), { id: promptId, markdown }],
      })),
    );
    setSaveError(null);
    try {
      const result = await saveConfiguration(queryClient, configuration, baseSha256, () => setUncertain(true));
      if (result.tag === "STALE") setConflict(true);
      else {
        // The shared PUT body cannot satisfy this exact Project/root's
        // independent readiness observation. Preserve the pending draft until
        // the current Project GET confirms the committed SHA and row.
        const readback = await stateQuery.refetch();
        const savedRow = readback.isSuccess
          ? rowFor(readback.data.configuration, projectId, repositoryRoot)
          : null;
        const intendedRow = rowFor(configuration, projectId, repositoryRoot);
        if (
          !readback.isSuccess ||
          readback.data.sha256 !== result.sha256 ||
          intendedRow === null ||
          JSON.stringify(savedRow) !== JSON.stringify(intendedRow)
        ) {
          setUncertain(true);
          throw new Error("Exact Project workflow readback is unavailable or differs from the saved configuration.");
        }
        accepted.current = true;
        setDraft(null);
        setDraftBase(null);
      }
      return result;
    } catch (error) {
      setSaveError(errorText(error));
      throw error;
    }
  };

  const reload = async (): Promise<void> => {
    if (pendingRef.current) return;
    changePending(true);
    try {
      const observed = await stateQuery.refetch();
      if (observed.isSuccess) resetBuffer();
    } finally {
      changePending(false);
    }
  };

  const categories = Object.keys(categoryLabels).filter(
    (key): key is keyof typeof categoryLabels => key in categoryLabels,
  );
  const category = activeAssignment?.kind ?? null;
  const otherPromptAssignments =
    activeAssignment === null
      ? []
      : assignments.filter((item) => item.promptId === activeAssignment.promptId && assignmentKey(item) !== activeKey);
  const withUnavailable = (options: { value: string; label: string }[], value: string) =>
    value === "" || options.some((item) => item.value === value)
      ? options
      : [...options, { value, label: `${value} (unavailable)`, disabled: true }];
  const defaultAssignment = shippedConfig.assignments.find((item) => assignmentKey(item) === activeKey);
  const missingRequired = (defaultAssignment?.required ?? []).filter(
    (id) => skillOptions.some((item) => item.value === id) && !required.includes(id),
  );
  const missingConditional = (defaultAssignment?.conditional ?? []).filter((reference) => {
    const referenceConcern = "concernId" in reference ? reference.concernId : "";
    return (
      reference.projectId === projectId &&
      (referenceConcern === "" || concerns.includes(referenceConcern)) &&
      skillOptions.some((item) => item.value === reference.skillId) &&
      !conditional.some((item) => sameReference(item, reference))
    );
  });

  const groups: readonly WorkbenchFormGroup[] =
    activeAssignment === null || effectiveAssignment === null
      ? []
      : [
          {
            id: "model",
            title: "Assignment model",
            placement: "before",
            description: `${modelRefLabel(effective?.model ?? null)} · ${originLabel(effective?.modelOrigin)}`,
            fields: [
              {
                id: "model",
                control: (
                  <Selector
                    label="Assignment model"
                    options={modelOptions}
                    value={activeModelEntry === null ? "" : modelRefKey(activeModelEntry.model)}
                    onChange={updateAssignmentModel}
                    isDisabled={blocked || modelsQuery.isPending || modelsQuery.isError || configQuery.isError}
                  />
                ),
              },
            ],
          },
          {
            id: "required-skills",
            title: "Required skills",
            placement: "after",
            description: "Always apply to this assignment for this Project.",
            rows: required.map((id, index) => ({
              id,
              label: skillOptions.find((item) => item.value === id)?.label ?? id,
              fields: [],
              commands: [
                {
                  id: "remove",
                  label: "Remove required skill",
                  onInvoke: () => removeRequired(index),
                  disabled: blocked,
                },
              ],
            })),
            addFields: [
              {
                id: "skill",
                control: (
                  <Selector
                    label="Skill to require"
                    options={[{ value: "", label: "Select a saved skill" }, ...skillOptions]}
                    value={requiredSkillChoice}
                    onChange={(value) => {
                      if (beginReferenceEdit()) setRequiredSkillChoice(value);
                    }}
                    isDisabled={blocked}
                  />
                ),
              },
            ],
            commands: [
              {
                id: "add",
                label: "Add required skill",
                onInvoke: addRequired,
                disabled:
                  blocked ||
                  !skillOptions.some((item) => item.value === requiredSkillChoice) ||
                  required.includes(requiredSkillChoice),
              },
              ...missingRequired.map((id) => ({
                id: `default:${id}`,
                label: `Add shipped default: ${skillOptions.find((item) => item.value === id)?.label ?? id}`,
                onInvoke: () => updateAssignment({ ...effectiveAssignment, required: [...required, id] }),
                disabled: blocked,
              })),
            ],
          },
          {
            id: "conditional-skills",
            title: "Conditional skills",
            placement: "after",
            description: readOnly
              ? "Read-only: an exact registered READY Project is required."
              : concerns.length === 0
                ? "Apply to this exact Project only; it has no manifest concerns."
                : "Apply to this exact Project and, when selected, one of its manifest concerns.",
            rows: conditional.map((stored, index) => {
              const editing = conditionalEdit?.index === index;
              const reference = editing ? conditionalEdit.reference : stored;
              const disabled = blocked || (conditionalEdit !== null && !editing);
              const concern = "concernId" in reference ? reference.concernId : "";
              return {
                id: referenceKey(stored),
                label: skillOptions.find((item) => item.value === stored.skillId)?.label ?? stored.skillId,
                detail: `${projectId}${concern === "" ? " · project-wide" : ` / ${concern}`}`,
                fields: !editing
                  ? []
                  : [
                      {
                        id: "skill",
                        control: (
                          <Selector
                            label="Skill"
                            options={withUnavailable(skillOptions, reference.skillId)}
                            value={reference.skillId}
                            onChange={(value) => updateConditional(index, { skillId: value })}
                            isDisabled={disabled}
                          />
                        ),
                      },
                      {
                        id: "concern",
                        control: (
                          <Selector
                            label="Concern"
                            options={[
                              { value: "", label: "This Project (no concern)" },
                              ...concerns.map((value) => ({ value, label: value })),
                            ]}
                            value={concern}
                            onChange={(value) => updateConditional(index, { concernId: value })}
                            isDisabled={disabled}
                          />
                        ),
                      },
                    ],
                commands: editing
                  ? [
                      {
                        id: "apply",
                        label: "Apply edit",
                        disabled:
                          blocked ||
                          !validReference(reference) ||
                          conditional.some((item, position) => position !== index && sameReference(item, reference)),
                        onInvoke: applyConditional,
                      },
                      {
                        id: "cancel",
                        label: "Cancel edit",
                        disabled: blocked,
                        onInvoke: () => setConditionalEdit(null),
                      },
                    ]
                  : [
                      {
                        id: "edit",
                        label: "Edit",
                        disabled: disabled || readOnly,
                        onInvoke: () => {
                          if (beginReferenceEdit()) setConditionalEdit({ index, reference: stored });
                        },
                      },
                      { id: "remove", label: "Remove", disabled, onInvoke: () => removeConditional(index) },
                    ],
              };
            }),
            addFields: [
              {
                id: "skill",
                control: (
                  <Selector
                    label="Skill to bind"
                    options={[{ value: "", label: "Select a skill" }, ...skillOptions]}
                    value={skillChoice}
                    onChange={(value) => {
                      if (beginReferenceEdit()) setSkillChoice(value);
                    }}
                    isDisabled={blocked || conditionalEdit !== null}
                  />
                ),
              },
              {
                id: "concern",
                control: (
                  <Selector
                    label="Concern"
                    options={[
                      { value: "", label: "This Project (no concern)" },
                      ...concerns.map((value) => ({ value, label: value })),
                    ]}
                    value={concernChoice}
                    onChange={(value) => {
                      if (beginReferenceEdit()) setConcernChoice(value);
                    }}
                    isDisabled={blocked || conditionalEdit !== null}
                  />
                ),
              },
            ],
            commands: [
              {
                id: "add",
                label: "Add conditional skill",
                onInvoke: addConditional,
                disabled:
                  blocked ||
                  conditionalEdit !== null ||
                  !validReference(makeReference(skillChoice, projectId, concernChoice)) ||
                  conditional.some((item) => sameReference(item, makeReference(skillChoice, projectId, concernChoice))),
              },
              ...missingConditional.map((reference) => ({
                id: `default:${referenceKey(reference)}`,
                label: `Add shipped default: ${reference.skillId} · ${reference.projectId} · ${"concernId" in reference ? reference.concernId : "project-wide"}`,
                onInvoke: () =>
                  updateAssignment({
                    ...effectiveAssignment,
                    conditional: [...conditional, reference],
                  }),
                disabled: blocked || conditionalEdit !== null,
              })),
            ],
          },
          {
            id: "project-skill-content",
            title: "Project skill content",
            placement: "after",
            description: "An explicit Markdown override for this Project only; the shared definition is unchanged.",
            rows: [],
            fields: [
              {
                id: "skill",
                control: (
                  <Selector
                    label="Skill with Project content"
                    options={[{ value: "", label: "Select a skill" }, ...skillContentOptions]}
                    value={skillContentChoice}
                    onChange={(value) => {
                      if (beginReferenceEdit()) setSkillContentChoice(value);
                    }}
                    isDisabled={blocked}
                  />
                ),
              },
              {
                id: "markdown",
                control: (
                  <TextArea
                    label="Project Markdown override"
                    rows={5}
                    width="100%"
                    value={skillContentMarkdown}
                    onChange={updateSkillContent}
                    isDisabled={blocked || skillContentChoice === ""}
                  />
                ),
              },
            ],
          },
        ];

  const content =
    state === null ? (
      stateQuery.isPending ? (
        <WorkbenchState kind="loading" title="Loading Project configuration…" />
      ) : null
    ) : activeAssignment === null || promptId === null ? (
      <WorkbenchState kind="empty" title="Select a workflow assignment" />
    ) : (
      <MarkdownEditor
        key={`${activeKey}:${editorVersion}`}
        sourceLabel={promptDefinition?.name ?? promptId}
        sha256={state.sha256}
        markdown={promptMarkdown}
        readOnly={readOnly}
        externalSubmit
        submitRequest={saveRequest}
        cancelRequest={cancelRequest}
        onPendingChange={changePending}
        onDirtyChange={handleDirtyChange}
        onSave={onSave}
        externalDirty={draft !== null}
        externalConflict={conflict}
        currentReadbackUnavailable={uncertain}
        onDiscardExternal={resetBuffer}
      />
    );

  return (
    <section className="order-settings-pane" data-testid="settings-workflows">
      <WorkbenchForm
        peerSelection={{
          label: "Workflow assignments",
          value: activeKey,
          disabled: saving || uncertain,
          items: assignments
            .filter((item) => item.kind === category)
            .map((item) => ({ id: assignmentKey(item), label: stepLabel(item), detail: item.promptId })),
          onChange: requestAssignment,
          category: {
            label: "Category",
            value: category,
            disabled: saving || uncertain,
            items: categories
              .filter((kind) => assignments.some((item) => item.kind === kind))
              .map((kind) => ({ id: kind, label: categoryLabels[kind] })),
            onChange: (kind) => {
              const candidates = assignments.filter((item) => item.kind === kind);
              const selected =
                candidates.find((item) => assignmentKey(item) === selectedByCategory.current[item.kind]) ??
                candidates[0];
              if (selected !== undefined) requestAssignment(assignmentKey(selected));
            },
          },
          identity:
            activeAssignment === null
              ? null
              : {
                  id: assignmentKey(activeAssignment),
                  title: `${categoryLabels[activeAssignment.kind]} · ${stepLabel(activeAssignment)}`,
                  description:
                    otherPromptAssignments.length === 0
                      ? promptDefinition?.name
                      : `Shared prompt: this Project's override applies to ${otherPromptAssignments.map((item) => stepLabel(item)).join(", ")}`,
                },
        }}
        fieldGroups={groups}
        content={content}
        onSubmit={(event) => {
          event.preventDefault();
          if (
            pendingRef.current ||
            blocked ||
            !committableDirty ||
            pendingAdd ||
            conditionalEdit !== null ||
            activeAssignment === null ||
            promptId === null
          )
            return;
          changePending(true);
          setSaveRequest((value) => value + 1);
        }}
        actions={
          <>
            <WorkbenchAction
              label="Save workflow"
              type="submit"
              tone="primary"
              loading={saving}
              disabled={
                blocked ||
                !committableDirty ||
                pendingAdd ||
                conditionalEdit !== null ||
                state === null ||
                activeAssignment === null ||
                promptId === null
              }
            />
            <WorkbenchAction
              label="Cancel"
              disabled={saving || uncertain || !dirty}
              onClick={() => setCancelRequest((value) => value + 1)}
            />
          </>
        }
        feedback={
          <>
            {readOnly ? (
              <WorkbenchNotice
                tone="warning"
                title="Workflows are read-only"
                description={
                  installed === null
                    ? "This is not an exact registered Project at the canonical Git root. Recover repository registration in Installation Settings → Repositories."
                    : `Read-only · ${installed.status}. Only an exact registered READY Project can adopt workflow content or IDs.`
                }
              />
            ) : null}
            {configQuery.isError ? (
              <WorkbenchNotice
                tone="danger"
                title="Project configuration unavailable"
                description={errorText(configQuery.error)}
                action={
                  <WorkbenchAction
                    label="Retry project configuration"
                    onClick={() => {
                      void configQuery.refetch();
                    }}
                  />
                }
              />
            ) : null}
            {stateQuery.isError ? (
              <WorkbenchNotice
                tone="danger"
                title="Project instructions unavailable"
                description={errorText(stateQuery.error)}
                action={
                  <WorkbenchAction
                    label="Retry project instructions"
                    onClick={() => {
                      void stateQuery.refetch();
                    }}
                  />
                }
              />
            ) : null}
            {modelsQuery.isError || configQuery.isError ? (
              <WorkbenchNotice
                tone="warning"
                title="Model selection unavailable"
                description="The current Project model reference is preserved until existing reads succeed."
              />
            ) : null}
            {conflict || uncertain ? (
              <WorkbenchNotice
                tone="danger"
                title={uncertain ? "Configuration write not confirmed" : "Project configuration changed elsewhere"}
                description="The attempted draft is retained. Reload and discard explicitly before editing again."
                action={
                  <WorkbenchAction
                    label="Reload canonical and discard"
                    disabled={saving}
                    onClick={() => {
                      void reload();
                    }}
                  />
                }
              />
            ) : null}
            {pendingAdd || conditionalEdit !== null ? (
              <WorkbenchNotice
                tone="info"
                title="Complete or cancel reference changes"
                description="Add the selected reference explicitly or clear the pending selection before saving."
              />
            ) : null}
            {saveError !== null ? (
              <WorkbenchNotice tone="danger" title="Workflow save failed" description={saveError} />
            ) : null}
            {saved && !dirty ? <WorkbenchStatus tone="success" label="Workflow saved" /> : null}
          </>
        }
      />
      <WorkbenchConfirmation
        kind="safety"
        open={requestedKey !== null}
        onOpenChange={(open) => {
          if (!open) setRequestedKey(null);
        }}
        title="Discard unsaved workflow changes?"
        description="Selecting another assignment discards the current prompt and reference buffer for this Project."
        confirmLabel="Discard unsaved changes"
        pending={saving}
        onConfirm={() => {
          if (pendingRef.current || uncertain) return;
          const key = requestedKey;
          setRequestedKey(null);
          if (key !== null) {
            setSelectedKey(key);
            resetBuffer();
          }
        }}
      />
    </section>
  );
};
