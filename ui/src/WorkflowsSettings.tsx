import { Selector } from "@astryxdesign/core/Selector";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  type AgentInstructionsConfig,
  AgentInstructionsConfigSchema,
  type AgentInstructionsState,
  type ExpectedHashWriteResult,
  type InstructionAssignment,
  type OpenCodeModelRef,
  type Sha256,
} from "../../src/core/contracts.ts";
import {
  type AgentInstructionsSettingsProps,
  errorText,
  invalidateInstructions,
  saveConfiguration,
  shippedConfig,
} from "./AgentInstructionsSettings.tsx";
import * as api from "./http.ts";
import {
  assignmentModelKeyOf,
  type ModelSelectionView,
  modelOriginLabel,
  modelRefKey,
  modelRefLabel,
  resolveAssignmentModel,
} from "./instruction-presentation.ts";
import { MarkdownEditor } from "./MarkdownEditor.tsx";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchForm, type WorkbenchFormGroup } from "./primitives/WorkbenchForm.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";

type ConditionalReference = InstructionAssignment["conditional"][number];

// One key function for the assignment tuple and the optional model-selection
// entries; both use the exact D05.7 kind/stage/role/qa identity.
const assignmentKey = (assignment: InstructionAssignment): string => assignmentModelKeyOf(assignment);

const modelSelectionOf = (config: AgentInstructionsConfig | null): ModelSelectionView | null =>
  config?.modelSelection ?? null;

// Staged model selection is written inside the same whole configuration, with
// the same loaded expected hash and one dirty owner. No second document.
const withModelSelection = (
  config: AgentInstructionsConfig,
  view: ModelSelectionView | null,
): AgentInstructionsConfig => ({ ...config, modelSelection: view ?? undefined });

const assignmentLabel = (assignment: InstructionAssignment): string =>
  `${assignment.kind} · ${assignment.stage} · ${assignment.qa ? "QA " : ""}${assignment.role}`;

const categoryLabels = {
  CHANGE: "Change",
  DEFECT: "Defect",
  INVESTIGATION: "Investigation",
  AUDIT: "Audit",
} as const;

const stageLabels = {
  R1: "Research",
  R2: "Requirements",
  DESIGN: "Design",
  PLAN: "Plan",
  R3: "Readiness review",
  EXECUTION: "Execution",
} as const;

const roleLabel = (assignment: InstructionAssignment): string =>
  (assignment.qa ? "QA " : "") +
  (assignment.role === "STAGE"
    ? "Stage"
    : assignment.role === "BUILDER"
      ? "Builder"
      : assignment.role === "REVIEWER"
        ? "Reviewer"
        : "Remediator");

// One narrow navigator label per assignment: category is the group heading,
// so it is not repeated on every step and composite keys are never primary copy.
const stepLabel = (assignment: InstructionAssignment): string =>
  `${stageLabels[assignment.stage]} · ${roleLabel(assignment)}`;

export const WorkflowsSettings = ({
  onDirtyChange,
  onPendingChange,
  onSelectionChange,
}: AgentInstructionsSettingsProps) => {
  const queryClient = useQueryClient();
  const stateQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsAgentInstructions,
    queryFn: api.getAgentInstructionsState,
  });
  // D06: reuse the existing centralized-config and models reads; no new
  // Settings destination, query key or API endpoint is introduced.
  const configStateQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsConfig,
    queryFn: api.getOrderConfigState,
  });
  const modelsQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsModels,
    queryFn: api.getAvailableOpenCodeModels,
  });
  // D05.2a: new conditional bindings select only currently ready projects and
  // their exact manifest concerns. Both reads are existing shared HTTP owners.
  const repositoriesQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsRepositories,
    queryFn: api.getConnectedRepositories,
  });
  const projectsQuery = useQuery({
    queryKey: workbenchQueryKeys.projects,
    queryFn: api.listProjects,
  });
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selectedByCategory = useRef<Partial<Record<InstructionAssignment["kind"], string>>>({});
  const [requestedKey, setRequestedKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<AgentInstructionsConfig | null>(null);
  const [draftBase, setDraftBase] = useState<Readonly<{
    configuration: AgentInstructionsConfig;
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
  const [projectChoice, setProjectChoice] = useState("");
  const [concernChoice, setConcernChoice] = useState("");
  const [saveRequest, setSaveRequest] = useState(0);
  const [cancelRequest, setCancelRequest] = useState(0);
  const [conditionalEdit, setConditionalEdit] = useState<Readonly<{
    index: number;
    reference: ConditionalReference;
  }> | null>(null);

  const state =
    queryClient.getQueryData<AgentInstructionsState>(workbenchQueryKeys.settingsAgentInstructions) ??
    stateQuery.data ??
    null;
  const config = draft ?? draftBase?.configuration ?? state?.configuration ?? null;
  const conflict = saveConflict || (!saving && draftBase !== null && state?.sha256 !== draftBase.sha256);
  const assignments = config?.assignments ?? [];
  const firstAssignment = assignments[0];
  const activeKey = selectedKey ?? (firstAssignment === undefined ? null : assignmentKey(firstAssignment));
  const activeAssignment = assignments.find((item) => assignmentKey(item) === activeKey) ?? null;
  const prompt =
    activeAssignment === null ? null : (config?.prompts.find((item) => item.id === activeAssignment.promptId) ?? null);
  const pendingAdd = requiredSkillChoice !== "" || skillChoice !== "" || projectChoice !== "" || concernChoice !== "";
  const committableDirty = editorDirty || draft !== null;
  const dirty = committableDirty || conditionalEdit !== null || pendingAdd;
  const blocked = saving || conflict || uncertain;

  const centralizedDefault: OpenCodeModelRef | null = configStateQuery.data?.config.model ?? null;
  const availableModels = modelsQuery.data ?? [];
  const modelSelection = modelSelectionOf(config);
  const activeModelEntry =
    activeAssignment === null
      ? null
      : ((modelSelection?.assignmentModels ?? []).find(
          (entry) => assignmentModelKeyOf(entry) === assignmentKey(activeAssignment),
        ) ?? null);
  const effectiveModel =
    activeAssignment === null ? null : resolveAssignmentModel(modelSelection, centralizedDefault, activeAssignment);
  const modelOptions = useMemo(() => {
    const options: { value: string; label: string; disabled?: boolean }[] = [
      { value: "", label: "Inherit centralized default" },
      ...availableModels.map((model) => ({
        value: modelRefKey(model),
        label: `${model.providerID} / ${model.id}`,
      })),
    ];
    if (
      activeModelEntry !== null &&
      !availableModels.some((model) => modelRefKey(model) === modelRefKey(activeModelEntry.model))
    ) {
      options.push({
        value: modelRefKey(activeModelEntry.model),
        label: `${activeModelEntry.model.providerID} / ${activeModelEntry.model.id} (unavailable)`,
        disabled: true,
      });
    }
    return options;
  }, [modelsQuery.data, activeModelEntry]);

  const skillOptions = useMemo(
    () =>
      (state?.configuration.skills ?? [])
        .slice()
        .sort((left, right) => left.name.localeCompare(right.name))
        .map((item) => ({ value: item.id, label: item.name })),
    [state?.configuration.skills],
  );
  // Only READY connected repositories with an admitted manifest may be chosen
  // for a new or changed conditional binding. Stored bindings remain visible
  // with their exact identity when their project disconnects or a concern is
  // removed; never silently re-resolve or drop them.
  const readyProjects = useMemo(() => {
    const ready = new Set(
      (repositoriesQuery.data ?? [])
        .filter((repository) => repository.status === "READY" && repository.attention.length === 0)
        .map((repository) => repository.projectId)
        .filter((id): id is string => id !== null),
    );
    return (projectsQuery.data ?? [])
      .filter((manifest) => ready.has(manifest.projectId))
      .map((manifest) => ({
        id: manifest.projectId,
        concerns: Object.keys(manifest.concerns).sort(),
      }));
  }, [repositoriesQuery.data, projectsQuery.data]);
  const projectInventoryReady = repositoriesQuery.isSuccess && projectsQuery.isSuccess;
  const readyProjectIds = projectInventoryReady ? readyProjects.map((project) => project.id) : [];
  const concernsFor = (projectId: string): readonly string[] =>
    projectInventoryReady ? (readyProjects.find((project) => project.id === projectId)?.concerns ?? []) : [];
  const projectOptions = [
    { value: "", label: "Select a project" },
    ...readyProjectIds.map((value) => ({ value, label: value })),
  ];
  const concernOptions = (projectId: string): { value: string; label: string }[] => [
    { value: "", label: "Select a concern" },
    ...concernsFor(projectId).map((value) => ({ value, label: value })),
  ];
  const unknownSkillIds = useMemo(() => {
    const adopted = new Set((config?.skills ?? []).map((item) => item.id));
    const ids = new Set<string>();
    for (const assignment of state?.configuration.assignments ?? []) {
      for (const reference of assignment.conditional) {
        if (!adopted.has(reference.skillId)) ids.add(reference.skillId);
      }
      for (const id of assignment.required) {
        if (!adopted.has(id)) ids.add(id);
      }
    }
    return ids;
  }, [config?.skills, state?.configuration.assignments]);
  const referenceStatus = (reference: ConditionalReference): string | undefined =>
    unknownSkillIds.has(reference.skillId)
      ? "Skill unavailable"
      : !projectInventoryReady
        ? undefined
        : !readyProjectIds.includes(reference.projectId)
          ? "Inactive — project not ready"
          : !concernsFor(reference.projectId).includes(reference.concernId)
            ? "Inactive — concern unavailable"
            : undefined;

  useLayoutEffect(() => {
    onDirtyChange?.(dirty || saving || uncertain || conflict);
  }, [dirty, saving, uncertain, conflict, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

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
      invalidateInstructions(queryClient);
    }
  };
  const handleDirtyChange = (value: boolean, loadedSha256?: Sha256): void => {
    setEditorDirty(value);
    if (value) {
      setSaved(false);
      if (draftBase === null && state !== null) {
        if (loadedSha256 !== state.sha256) {
          setConflict(true);
        } else {
          setDraftBase({ configuration: state.configuration, sha256: state.sha256 });
        }
      }
    } else if (draft === null && conditionalEdit === null && !pendingAdd) {
      setDraftBase(null);
    }
  };

  const beginReferenceEdit = (): boolean => {
    if (state === null || conflict || uncertain || pendingRef.current) return false;
    if (draftBase === null) setDraftBase({ configuration: state.configuration, sha256: state.sha256 });
    return true;
  };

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
    setProjectChoice("");
    setConcernChoice("");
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

  const updateAssignment = (next: InstructionAssignment): void => {
    if (config === null || activeKey === null || !beginReferenceEdit()) return;
    setDraft({
      ...config,
      assignments: config.assignments.map((item) => (assignmentKey(item) === activeKey ? next : item)),
    });
    setSaved(false);
  };

  // Empty selection means explicit inheritance: the entry is removed rather
  // than replaced by a copied default reference. Other assignments' entries
  // are preserved in the same staged whole configuration.
  const updateAssignmentModel = (value: string): void => {
    if (config === null || activeAssignment === null) return;
    const model = value === "" ? null : availableModels.find((item) => modelRefKey(item) === value);
    if (model === undefined || !beginReferenceEdit()) return;
    const entries = (modelSelection?.assignmentModels ?? [])
      .filter((entry) => assignmentModelKeyOf(entry) !== assignmentKey(activeAssignment))
      .slice();
    if (model !== null) {
      entries.push({
        kind: activeAssignment.kind,
        stage: activeAssignment.stage,
        role: activeAssignment.role,
        qa: activeAssignment.qa,
        model,
      });
    }
    setDraft(withModelSelection(config, { assignmentModels: entries }));
    setSaved(false);
  };

  const sameReference = (left: ConditionalReference, right: ConditionalReference): boolean =>
    left.skillId === right.skillId && left.projectId === right.projectId && left.concernId === right.concernId;
  const validReference = (reference: ConditionalReference): boolean =>
    skillOptions.some((item) => item.value === reference.skillId) &&
    readyProjectIds.includes(reference.projectId) &&
    concernsFor(reference.projectId).includes(reference.concernId);
  const updateConditional = (index: number, patch: Partial<ConditionalReference>): void => {
    if (conditionalEdit?.index !== index || !beginReferenceEdit()) return;
    setConditionalEdit({ index, reference: { ...conditionalEdit.reference, ...patch } });
  };
  const applyConditional = (): void => {
    if (activeAssignment === null || conditionalEdit === null || !beginReferenceEdit()) return;
    const { index, reference } = conditionalEdit;
    if (
      !validReference(reference) ||
      activeAssignment.conditional.some((item, position) => position !== index && sameReference(item, reference))
    )
      return;
    updateAssignment({
      ...activeAssignment,
      conditional: activeAssignment.conditional.map((item, position) => (position === index ? reference : item)),
    });
    setConditionalEdit(null);
  };
  const removeConditional = (index: number): void => {
    if (
      activeAssignment === null ||
      (conditionalEdit !== null && conditionalEdit.index !== index) ||
      !beginReferenceEdit()
    )
      return;
    setConditionalEdit(null);
    updateAssignment({
      ...activeAssignment,
      conditional: activeAssignment.conditional.filter((_, position) => position !== index),
    });
  };
  const addRequired = (): void => {
    if (
      activeAssignment === null ||
      !skillOptions.some((item) => item.value === requiredSkillChoice) ||
      !beginReferenceEdit()
    )
      return;
    if (activeAssignment.required.includes(requiredSkillChoice)) return;
    updateAssignment({
      ...activeAssignment,
      required: [...activeAssignment.required, requiredSkillChoice],
    });
    setRequiredSkillChoice("");
  };

  const removeRequired = (index: number): void => {
    if (activeAssignment === null) return;
    updateAssignment({
      ...activeAssignment,
      required: activeAssignment.required.filter((_, position) => position !== index),
    });
  };

  const addProject = projectChoice;
  const addConcern = concernChoice;
  const addConditional = (): void => {
    if (activeAssignment === null || conditionalEdit !== null || !beginReferenceEdit()) return;
    const reference: ConditionalReference = {
      skillId: skillChoice,
      projectId: addProject,
      concernId: addConcern,
    };
    if (!validReference(reference) || activeAssignment.conditional.some((item) => sameReference(item, reference)))
      return;
    updateAssignment({
      ...activeAssignment,
      conditional: [...activeAssignment.conditional, reference],
    });
    setSkillChoice("");
    setProjectChoice("");
    setConcernChoice("");
  };

  const onSave = async (expectedSha256: Sha256, markdown: string): Promise<ExpectedHashWriteResult> => {
    const loaded = queryClient.getQueryData<AgentInstructionsState>(workbenchQueryKeys.settingsAgentInstructions);
    const active = activeAssignment;
    if (loaded === undefined || active === null || config === null || conditionalEdit !== null || pendingAdd)
      throw new Error("A loaded assignment and complete references are required.");
    const baseSha256 = draftBase?.sha256 ?? expectedSha256;
    if (loaded.sha256 !== baseSha256) {
      setConflict(true);
      return { tag: "STALE", currentSha256: loaded.sha256 };
    }
    if (conflict || expectedSha256 !== baseSha256)
      throw new Error("The loaded configuration identity does not match the editor.");
    const configuration = AgentInstructionsConfigSchema.parse({
      ...config,
      prompts: config.prompts.map((item) => (item.id === active.promptId ? { ...item, markdown } : item)),
    });
    setSaveError(null);
    try {
      const result = await saveConfiguration(queryClient, configuration, baseSha256, () => setUncertain(true));
      if (result.tag === "STALE") setConflict(true);
      else {
        accepted.current = true;
        setDraft(null);
        setDraftBase(null);
        setSaved(true);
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
    (id) => skillOptions.some((item) => item.value === id) && !activeAssignment?.required.includes(id),
  );
  const missingConditional = (defaultAssignment?.conditional ?? []).filter(
    (reference) =>
      validReference(reference) && !activeAssignment?.conditional.some((item) => sameReference(item, reference)),
  );
  const groups: readonly WorkbenchFormGroup[] =
    activeAssignment === null
      ? []
      : [
          {
            id: "model",
            title: "Assignment model",
            placement: "before",
            description: `${modelRefLabel(effectiveModel?.model ?? null)} · ${modelOriginLabel(effectiveModel?.origin ?? null)}`,
            fields: [
              {
                id: "model",
                control: (
                  <Selector
                    label="Assignment model"
                    options={modelOptions}
                    value={activeModelEntry === null ? "" : modelRefKey(activeModelEntry.model)}
                    onChange={updateAssignmentModel}
                    isDisabled={blocked || modelsQuery.isPending || modelsQuery.isError || configStateQuery.isError}
                  />
                ),
              },
            ],
          },
          {
            id: "required-skills",
            title: "Required skills",
            placement: "after",
            description: "Always apply to this assignment.",
            rows: activeAssignment.required.map((id, index) => ({
              id,
              label: skillOptions.find((item) => item.value === id)?.label ?? id,
              detail: unknownSkillIds.has(id) ? "Unavailable reference" : undefined,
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
                  activeAssignment.required.includes(requiredSkillChoice),
              },
              ...missingRequired.map((id) => ({
                id: `default:${id}`,
                label: `Add shipped default: ${skillOptions.find((item) => item.value === id)?.label ?? id}`,
                onInvoke: () => updateAssignment({ ...activeAssignment, required: [...activeAssignment.required, id] }),
                disabled: blocked,
              })),
            ],
          },
          {
            id: "conditional-skills",
            title: "Conditional skills",
            placement: "after",
            description: !projectInventoryReady
              ? "Project and concern availability is not verified. Stored bindings are retained."
              : readyProjectIds.length === 0
                ? "No ready projects. Saved conditional bindings remain inactive until their exact project and concern are available."
                : "Apply only to the exact connected project and concern. Inactive bindings do not apply.",
            rows: activeAssignment.conditional.map((stored, index) => {
              const editing = conditionalEdit?.index === index;
              const reference = editing ? conditionalEdit.reference : stored;
              const disabled = blocked || (conditionalEdit !== null && !editing);
              const status = referenceStatus(stored);
              return {
                id: JSON.stringify([stored.skillId, stored.projectId, stored.concernId]),
                label: skillOptions.find((item) => item.value === stored.skillId)?.label ?? stored.skillId,
                detail: `${stored.projectId} / ${stored.concernId}${status === undefined ? "" : ` · ${status}`}`,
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
                        id: "project",
                        control: (
                          <Selector
                            label="Project"
                            options={withUnavailable(projectOptions, reference.projectId)}
                            value={reference.projectId}
                            onChange={(value) => updateConditional(index, { projectId: value, concernId: "" })}
                            isDisabled={disabled}
                          />
                        ),
                      },
                      {
                        id: "concern",
                        control: (
                          <Selector
                            label="Concern"
                            options={withUnavailable(concernOptions(reference.projectId), reference.concernId)}
                            value={reference.concernId}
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
                          activeAssignment.conditional.some(
                            (item, position) => position !== index && sameReference(item, reference),
                          ),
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
                        disabled: disabled || !projectInventoryReady || readyProjectIds.length === 0,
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
                    isDisabled={
                      blocked || !projectInventoryReady || readyProjectIds.length === 0 || conditionalEdit !== null
                    }
                  />
                ),
              },
              {
                id: "project",
                control: (
                  <Selector
                    label="Project"
                    options={projectOptions}
                    value={addProject}
                    onChange={(value) => {
                      if (beginReferenceEdit()) {
                        setProjectChoice(value);
                        setConcernChoice("");
                      }
                    }}
                    isDisabled={
                      blocked || !projectInventoryReady || readyProjectIds.length === 0 || conditionalEdit !== null
                    }
                  />
                ),
              },
              {
                id: "concern",
                control: (
                  <Selector
                    label="Concern"
                    options={concernOptions(addProject)}
                    value={addConcern}
                    onChange={(value) => {
                      if (beginReferenceEdit()) setConcernChoice(value);
                    }}
                    isDisabled={blocked || !projectInventoryReady || conditionalEdit !== null || addProject === ""}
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
                  !validReference({ skillId: skillChoice, projectId: addProject, concernId: addConcern }) ||
                  activeAssignment.conditional.some((item) =>
                    sameReference(item, { skillId: skillChoice, projectId: addProject, concernId: addConcern }),
                  ),
              },
              ...missingConditional.map((reference) => ({
                id: `default:${JSON.stringify(reference)}`,
                label:
                  "Add shipped default: " +
                  reference.skillId +
                  " · " +
                  reference.projectId +
                  " · " +
                  reference.concernId,
                onInvoke: () =>
                  updateAssignment({ ...activeAssignment, conditional: [...activeAssignment.conditional, reference] }),
                disabled: blocked || conditionalEdit !== null,
              })),
            ],
          },
        ];
  const content =
    state === null ? (
      <WorkbenchState kind="loading" title="Loading agent instructions…" />
    ) : activeAssignment === null || prompt === null ? (
      <WorkbenchState kind="empty" title="Select a workflow assignment" />
    ) : (
      <MarkdownEditor
        key={`${activeKey}:${editorVersion}`}
        sourceLabel={prompt.name}
        sha256={state.sha256}
        markdown={prompt.markdown}
        readOnly={false}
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
                      ? prompt?.name
                      : `Shared prompt: edits also affect ${otherPromptAssignments.map(assignmentLabel).join(", ")}`,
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
            prompt === null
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
                prompt === null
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
            {stateQuery.isError ? (
              <WorkbenchNotice
                tone="danger"
                title="Agent instructions unavailable"
                description={errorText(stateQuery.error)}
              />
            ) : null}
            {modelsQuery.isError || configStateQuery.isError ? (
              <WorkbenchNotice
                tone="warning"
                title="Model selection unavailable"
                description="The current model reference is preserved until existing reads succeed."
              />
            ) : null}
            {conflict || uncertain ? (
              <WorkbenchNotice
                tone="danger"
                title={uncertain ? "Configuration write not confirmed" : "Agent instructions changed elsewhere"}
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
        description="Selecting another assignment discards the current prompt and reference buffer."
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
