import { useEffect, useMemo, useState } from "react";
import { Selector } from "@astryxdesign/core/Selector";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  type AgentInstructionsConfig,
  type AgentInstructionsConfigV2,
  AgentInstructionsConfigSchema,
  type ExpectedHashWriteResult,
  type InstructionAssignment,
  type OpenCodeModelRef,
  type Sha256,
  SkillLibrarySourceCatalogSchema,
} from "../../src/core/contracts.ts";
import skillSourceCatalog from "../../resources/agent-skill-library.json";
import {
  assignmentModelKeyOf,
  assignmentModelChanges,
  affectedRetainedModelChains,
  modelOriginLabel,
  modelRefKey,
  modelRefLabel,
  resolveAssignmentModel,
  type ModelSelectionView,
} from "./workbench-presentation.ts";
import { MarkdownEditor } from "./MarkdownEditor.tsx";
import * as api from "./http.ts";
import { workbenchQueryKeys } from "./query-keys.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchMasterDetail } from "./primitives/WorkbenchMasterDetail.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchSection } from "./primitives/WorkbenchSection.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";

export type AgentInstructionsSettingsProps = Readonly<{
  onDirtyChange?: (dirty: boolean) => void;
}>;

type ConditionalReference = InstructionAssignment["conditional"][number];

const errorText = (value: unknown): string =>
  value instanceof Error ? value.message : String(value);

// One key function for the assignment tuple and the optional model-selection
// entries; both use the exact D05.7 kind/stage/role/qa identity.
const assignmentKey = (assignment: InstructionAssignment): string =>
  assignmentModelKeyOf(assignment);

const modelSelectionOf = (config: AgentInstructionsConfig | null): ModelSelectionView | null =>
  config?.modelSelection ?? null;

// Staged model selection is written inside the same whole configuration, with
// the same loaded expected hash and one dirty owner. No second document.
const withModelSelection = (
  config: AgentInstructionsConfig,
  view: ModelSelectionView | null,
): AgentInstructionsConfig =>
  ({ ...config, modelSelection: view ?? undefined });

const assignmentLabel = (assignment: InstructionAssignment): string =>
  assignment.kind + " · " + assignment.stage + " · " +
  (assignment.qa ? "QA " : "") + assignment.role;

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
  (assignment.role === "STAGE" ? "Stage"
    : assignment.role === "BUILDER" ? "Builder"
    : assignment.role === "REVIEWER" ? "Reviewer"
    : "Remediator");

// One narrow navigator label per assignment: category is the group heading,
// so it is not repeated on every step and composite keys are never primary copy.
const stepLabel = (assignment: InstructionAssignment): string =>
  stageLabels[assignment.stage] + " · " + roleLabel(assignment);

// The immutable reviewed source catalog is read-only browser input. Its strict
// canonical shape is validated at the browser boundary; source qualification,
// notices and omissions remain catalog-owned and are shown verbatim rather
// than converted into a count-based completeness claim.
const reviewedSkillRecords = SkillLibrarySourceCatalogSchema.parse(skillSourceCatalog).records;

const asV2Config = (config: AgentInstructionsConfig): AgentInstructionsConfigV2 => {
  if (config.version === 2) return config;
  return {
    version: 2,
    skills: config.skills.map((skill) => ({
      ...skill, origin: { kind: "LOCAL" as const },
    })),
    prompts: config.prompts,
    assignments: config.assignments,
    ...(config.modelSelection === undefined ? {} : { modelSelection: config.modelSelection }),
  };
};

const localSkillOrigin = (
  skill: AgentInstructionsConfig["skills"][number],
): { kind: "LOCAL" } | { kind: "CURATED"; sourceId: string } => {
  if ("origin" in skill && skill.origin !== undefined) return skill.origin;
  return { kind: "LOCAL" as const };
};

const conflictSha256 = async (fallback: Sha256): Promise<Sha256> => {
  try {
    return (await api.getAgentInstructionsState()).sha256;
  } catch {
    return fallback;
  }
};

const invalidateInstructions = async (
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> => {
  await queryClient.invalidateQueries({
    queryKey: workbenchQueryKeys.settingsAgentInstructions,
  });
};

export const SkillsSettings = ({
  onDirtyChange,
}: AgentInstructionsSettingsProps) => {
  const queryClient = useQueryClient();
  const stateQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsAgentInstructions,
    queryFn: api.getAgentInstructionsState,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [requestedId, setRequestedId] = useState<string | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [editorVersion, setEditorVersion] = useState(0);
  const [loadedSha256, setLoadedSha256] = useState<Sha256 | null>(null);
  const [adoptError, setAdoptError] = useState<string | null>(null);
  const [adopting, setAdopting] = useState(false);

  const state = stateQuery.data ?? null;
  const skills = state?.configuration.skills ?? [];
  const activeId = selectedId ?? skills[0]?.id ?? null;
  const skill = skills.find((item) => item.id === activeId) ?? null;
  const adoptedIds = new Set(skills.map((item) => item.id));
  const reviewedRecord = reviewedSkillRecords.find((item) => item.sourceId === activeId) ?? null;
  const usesFor = (id: string): string[] =>
    (state?.configuration.assignments ?? [])
      .filter((assignment) => assignment.required.includes(id) ||
        assignment.conditional.some((reference) => reference.skillId === id))
      .map(assignmentLabel);

  useEffect(() => {
    onDirtyChange?.(editorDirty);
  }, [editorDirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => {
    if (state === null || saving) return;
    if (!editorDirty && !conflict) {
      setLoadedSha256(state.sha256);
    } else if (editorDirty && loadedSha256 !== null && state.sha256 !== loadedSha256) {
      setConflict(true);
    }
  }, [conflict, editorDirty, loadedSha256, saving, state?.sha256]);

  const handleDirtyChange = (dirty: boolean, editorLoadedSha256?: Sha256): void => {
    setEditorDirty(dirty);
    if (dirty) {
      setSaved(false);
      if (loadedSha256 === null) setLoadedSha256(editorLoadedSha256 ?? state?.sha256 ?? null);
      if (editorLoadedSha256 !== undefined && state !== null && editorLoadedSha256 !== state.sha256) {
        setConflict(true);
      }
    } else {
      setLoadedSha256(null);
    }
  };

  const resetBuffer = (): void => {
    setEditorDirty(false);
    setConflict(false);
    setLoadedSha256(null);
    setEditorVersion((version) => version + 1);
  };

  const requestSkill = (id: string): void => {
    if (id === activeId) return;
    if (editorDirty) {
      setRequestedId(id);
      return;
    }
    setSelectedId(id);
    setSaved(false);
    resetBuffer();
  };

  const onSave = async (
    expectedSha256: Sha256,
    markdown: string,
  ): Promise<ExpectedHashWriteResult> => {
    const loaded = stateQuery.data;
    const active = skill;
    if (loaded === undefined || active === null) {
      throw new TypeError("A loaded skill is required to save agent instructions");
    }
    if (loaded.sha256 !== expectedSha256) {
      setConflict(true);
      void stateQuery.refetch();
      return {
        tag: "STALE",
        currentSha256: await conflictSha256(expectedSha256),
      };
    }
    setSaving(true);
    try {
      // One expression over the loaded snapshot. The canonical union schema
      // selects the exact v1/v2 shape after the skill text replacement, so no
      // version-specific branch or format conversion is introduced here.
      const configuration = AgentInstructionsConfigSchema.parse({
        ...loaded.configuration,
        skills: loaded.configuration.skills.map((item) =>
          item.id === active.id ? { ...item, markdown } : item),
      });
      const updated = await api.putAgentInstructions({ configuration, expectedSha256 });
      setLoadedSha256(updated.sha256);
      queryClient.setQueryData(workbenchQueryKeys.settingsAgentInstructions, updated);
      await invalidateInstructions(queryClient);
      setSaved(true);
      return { tag: "UPDATED", sha256: updated.sha256 };
    } catch (error) {
      if (api.isCurrentStateConflict(error)) {
        // A busy admission guard is not evidence of changed canonical bytes.
        // Require actual readback before reporting a stale draft.
        const observed = await api.getAgentInstructionsState().catch(() => null);
        if (observed !== null && observed.sha256 === expectedSha256) throw error;
        setConflict(true);
        void stateQuery.refetch();
        return {
          tag: "STALE",
          currentSha256: observed?.sha256 ?? expectedSha256,
        };
      }
      throw error;
    } finally {
      setSaving(false);
    }
  };

  const adoptReviewedSkill = async (sourceId: string): Promise<void> => {
    const record = reviewedSkillRecords.find((item) => item.sourceId === sourceId);
    if (record === undefined || state === null || adoptedIds.has(record.sourceId)) return;
    setAdopting(true);
    setAdoptError(null);
    try {
      const base = asV2Config(state.configuration);
      const updated = await api.putAgentInstructions({
        configuration: {
          ...base,
          skills: [...base.skills, {
            id: record.sourceId,
            name: record.name,
            markdown: record.markdown,
            origin: { kind: "CURATED" as const, sourceId: record.sourceId },
          }],
        },
        expectedSha256: state.sha256,
      });
      queryClient.setQueryData(workbenchQueryKeys.settingsAgentInstructions, updated);
      await invalidateInstructions(queryClient);
      setSelectedId(record.sourceId);
      setSaved(true);
      resetBuffer();
    } catch (error) {
      if (api.isCurrentStateConflict(error)) {
        setConflict(true);
        void stateQuery.refetch();
        setAdoptError("The configuration changed before adoption. Nothing was written; reload before adopting.");
      } else {
        setAdoptError(errorText(error));
      }
    } finally {
      setAdopting(false);
    }
  };

  const masterItems = [
    ...skills.map((item) => ({
      id: item.id,
      label: item.name,
      detail: localSkillOrigin(item).kind === "CURATED" ? "Reviewed" : "Local",
      selected: item.id === activeId,
      state: editorDirty && item.id === activeId
        ? <WorkbenchStatus tone="warning" label="Unsaved" />
        : undefined,
      onSelect: () => requestSkill(item.id),
    })),
    ...reviewedSkillRecords
      .filter((record) => !adoptedIds.has(record.sourceId))
      .map((record) => ({
        id: record.sourceId,
        label: record.name,
        detail: "Available",
        selected: false,
        state: <WorkbenchStatus tone="info" label="Reviewed" />,
        onSelect: () => requestSkill(record.sourceId),
      })),
  ];

  const sourceFacts = (recordId: string) => {
    const record = reviewedSkillRecords.find((item) => item.sourceId === recordId);
    if (record === undefined) return [];
    return [
      { id: "source", label: "Reviewed source", value: <code>{record.repository + "@" + record.commit}</code> },
      { id: "original", label: "Original", value: <code>{record.originalPath}</code> },
      { id: "license", label: "License", value: record.license },
      { id: "notices", label: "Notices", value: record.notices.join(" · ") },
      { id: "effective", label: "Effective Markdown SHA-256", value: <code>{record.sha256}</code> },
      { id: "references", label: "Included references", value: record.includedReferences.map((item) => item.path).join(", ") || "None" },
      { id: "omitted", label: "Excluded material", value: record.omissions.map((item) => item.path).join(", ") || "None" },
    ];
  };

  const detail = state !== null && skill !== null ? (
    <div className="order-settings-editor-task order-settings-skill-editor-task" data-testid="skill-detail">
      <WorkbenchSection
        title={skill.name}
        description="This Markdown is one skill in the single canonical agent-instructions document. Saving replaces that document atomically using its exact observed hash."
        content={
          <>
            <WorkbenchFacts label="Skill identity" items={[
              { id: "id", label: "Skill id", value: <code>{skill.id}</code> },
              { id: "origin", label: "Origin", value: (() => {
                const origin = localSkillOrigin(skill);
                return origin.kind === "CURATED"
                  ? "Reviewed source: " + origin.sourceId
                  : "Locally authored";
              })() },
              ...sourceFacts(skill.id),
            ]} />
            <WorkbenchFacts label="Assignment uses" items={usesFor(skill.id).length === 0
              ? [{ id: "uses-none", label: "Uses", value: "Not currently assigned" }]
              : usesFor(skill.id).map((label, index) => ({
                  id: "use-" + index + "-" + label, label: "Assigned to", value: label,
                }))} />
            <MarkdownEditor
              key={skill.id + ":" + editorVersion}
              sourceLabel={skill.name}
              sha256={state.sha256}
              markdown={skill.markdown}
              readOnly={false}
              onDirtyChange={handleDirtyChange}
              onSave={onSave}
              externalConflict={conflict}
              onDiscardExternal={resetBuffer}
              saveConsequence="Saving changes this skill for every workflow that binds it. The complete agent-instructions configuration is written once, with the loaded hash used for the expected hash."
            />
          </>
        }
      />
    </div>
  ) : state !== null && reviewedRecord !== null ? (
    <div className="order-settings-editor-task" data-testid="skill-reviewed-detail">
      <WorkbenchSection
        title={reviewedRecord.name}
        description={reviewedRecord.purpose}
        action={<WorkbenchAction label="Adopt reviewed skill" tone="primary"
          loading={adopting} disabled={adopting || conflict || state === null}
          onClick={() => { void adoptReviewedSkill(reviewedRecord.sourceId); }} />}
        content={
          <>
            <WorkbenchFacts label="Reviewed source record" items={[
              { id: "id", label: "Source id", value: <code>{reviewedRecord.sourceId}</code> },
              { id: "purpose", label: "Purpose", value: reviewedRecord.purpose },
              ...sourceFacts(reviewedRecord.sourceId),
            ]} />
            <WorkbenchFacts label="Assignment uses" items={usesFor(reviewedRecord.sourceId).length === 0
              ? [{ id: "uses-none", label: "Uses", value: "Not assigned; adoption never auto-assigns" }]
              : usesFor(reviewedRecord.sourceId).map((label, index) => ({
                  id: "use-" + index + "-" + label, label: "Assigned to", value: label,
                }))} />
            {adoptError !== null ? (
              <WorkbenchNotice tone="danger" title="Skill adoption failed" description={adoptError} />
            ) : null}
          </>
        }
      />
    </div>
  ) : (
    <WorkbenchState kind="empty" title="No skills are configured" />
  );

  return (
    <section className="order-settings-pane" data-testid="settings-skills">
      <WorkbenchSection
        title="Skills"
        description="Inspect and edit the shipped discipline skills. Skills are bound by workflow assignments; this surface does not create, delete or import them."
        action={saved && !editorDirty
          ? <WorkbenchStatus tone="success" label="Skill saved" />
          : undefined}
        content={
          <>
            <div className="order-settings-editor-notices">
              {stateQuery.isPending ? (
                <WorkbenchState kind="loading" title="Loading agent instructions…" />
              ) : null}
              {stateQuery.isError ? (
                <WorkbenchNotice
                  tone="danger"
                  title="Agent instructions unavailable"
                  description={errorText(stateQuery.error)}
                  action={<WorkbenchAction label="Retry agent instructions"
                    onClick={() => { void stateQuery.refetch(); }} />}
                />
              ) : null}
              {conflict ? (
                <WorkbenchNotice
                  tone="danger"
                  title="Agent instructions changed elsewhere"
                  description="The canonical configuration changed while this buffer was open. The attempted Markdown was kept locally and no stale write was applied."
                  action={<div className="order-inline-actions">
                    <WorkbenchAction label="Reload canonical" onClick={() => {
                      void stateQuery.refetch();
                      resetBuffer();
                    }} />
                    <WorkbenchAction label="Discard local buffer" onClick={resetBuffer} />
                  </div>}
                />
              ) : null}
            </div>
            {stateQuery.data !== undefined ? (
              <div className="order-settings-editor-master-detail">
                <WorkbenchMasterDetail
                  master={{ label: "Skills", items: masterItems }}
                  detail={detail}
                />
              </div>
            ) : null}
          </>
        }
      />
      <WorkbenchConfirmation
        kind="safety"
        open={requestedId !== null}
        onOpenChange={(open) => { if (!open) setRequestedId(null); }}
        title="Discard unsaved skill Markdown?"
        description="Selecting another skill discards the current unsaved Markdown buffer. Nothing is written until Save succeeds."
        confirmLabel="Discard unsaved changes"
        pending={false}
        onConfirm={() => {
          const id = requestedId;
          setRequestedId(null);
          if (id !== null) {
            setSelectedId(id);
            setSaved(false);
            resetBuffer();
          }
        }}
      />
    </section>
  );
};

export const WorkflowsSettings = ({
  onDirtyChange,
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
  const [requestedKey, setRequestedKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<AgentInstructionsConfig | null>(null);
  const [draftBase, setDraftBase] = useState<Readonly<{
    configuration: AgentInstructionsConfig;
    sha256: Sha256;
  }> | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [saveConflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editorVersion, setEditorVersion] = useState(0);
  const [skillChoice, setSkillChoice] = useState("");
  const [requiredSkillChoice, setRequiredSkillChoice] = useState("");
  const [projectChoice, setProjectChoice] = useState("");
  const [concernChoice, setConcernChoice] = useState("");
  const [saveRequest, setSaveRequest] = useState(0);

  const state = stateQuery.data ?? null;
  const config = draft ?? draftBase?.configuration ?? state?.configuration ?? null;
  const conflict = saveConflict || (!saving && draftBase !== null && state?.sha256 !== draftBase.sha256);
  const assignments = config?.assignments ?? [];
  const firstAssignment = assignments[0];
  const activeKey = selectedKey ??
    (firstAssignment === undefined ? null : assignmentKey(firstAssignment));
  const activeAssignment = assignments.find((item) => assignmentKey(item) === activeKey) ?? null;
  const prompt = activeAssignment === null
    ? null
    : config?.prompts.find((item) => item.id === activeAssignment.promptId) ?? null;
  const dirty = editorDirty || draft !== null;

  const centralizedDefault: OpenCodeModelRef | null = configStateQuery.data?.config.model ?? null;
  const availableModels = modelsQuery.data ?? [];
  const modelSelection = modelSelectionOf(config);
  const activeModelEntry = activeAssignment === null
    ? null
    : (modelSelection?.assignmentModels ?? []).find((entry) =>
        assignmentModelKeyOf(entry) === assignmentKey(activeAssignment)) ?? null;
  const effectiveModel = activeAssignment === null
    ? null
    : resolveAssignmentModel(modelSelection, centralizedDefault, activeAssignment);
  // Read-only pending consequences; retained bindings are never re-resolved.
  const affectedModelChanges = draft === null ? [] : assignmentModelChanges(
    modelSelectionOf(draftBase?.configuration ?? state?.configuration ?? null),
    modelSelection,
    centralizedDefault,
    assignments,
  );
  const affectedAssignmentFacts = affectedModelChanges.length === 0
    ? [{ id: "affected-none", label: "Affected assignments",
        value: draft === null ? "No pending edit" : "None — effective reference unchanged" }]
    : affectedModelChanges.map((change) => ({
        id: "affected-" + change.key,
        label: change.label,
        value: modelRefLabel(change.before.model) + " → " + modelRefLabel(change.after.model),
      }));
  const modelOptions = useMemo(() => {
    const options = [
      { value: "", label: "Inherit centralized default" },
      ...availableModels.map((model) => ({
        value: modelRefKey(model),
        label: `${model.providerID} / ${model.id}`,
      })),
    ];
    if (activeModelEntry !== null &&
      !availableModels.some((model) => modelRefKey(model) === modelRefKey(activeModelEntry.model))) {
      options.push({
        value: modelRefKey(activeModelEntry.model),
        label: `${activeModelEntry.model.providerID} / ${activeModelEntry.model.id} (configured)`,
      });
    }
    return options;
  }, [modelsQuery.data, activeModelEntry]);

  const skillOptions = useMemo(() =>
    (state?.configuration.skills ?? [])
      .slice()
      .sort((left, right) => left.name.localeCompare(right.name))
      .map((item) => ({ value: item.id, label: item.name })),
  [state?.configuration.skills]);
  // Only READY connected repositories with an admitted manifest may be chosen
  // for a new or changed conditional binding. Stored bindings remain visible
  // with their exact identity when their project disconnects or a concern is
  // removed; never silently re-resolve or drop them.
  const readyProjects = useMemo(() => {
    const ready = new Set((repositoriesQuery.data ?? [])
      .filter((repository) => repository.status === "READY" &&
        repository.attention.length === 0)
      .map((repository) => repository.projectId)
      .filter((id): id is string => id !== null));
    return (projectsQuery.data ?? [])
      .filter((manifest) => ready.has(manifest.projectId))
      .map((manifest) => ({
        id: manifest.projectId,
        concerns: Object.keys(manifest.concerns).sort(),
      }));
  }, [repositoriesQuery.data, projectsQuery.data]);
  const readyProjectIds = readyProjects.map((project) => project.id);
  const concernsFor = (projectId: string): readonly string[] =>
    readyProjects.find((project) => project.id === projectId)?.concerns ?? [];
  const storedProjectIds = useMemo(() => {
    const ids = new Set<string>();
    for (const assignment of state?.configuration.assignments ?? []) {
      for (const reference of assignment.conditional) ids.add(reference.projectId);
    }
    return [...ids].sort();
  }, [state?.configuration.assignments]);
  const projectOptionValues = [...readyProjectIds, ...storedProjectIds.filter(
    (id) => !readyProjectIds.includes(id))];
  const projectOptions = projectOptionValues.map((value) => ({
    value, label: readyProjectIds.includes(value) ? value : value + " (unavailable)",
  }));
  const concernOptions = (projectId: string): { value: string; label: string }[] => {
    const admitted = concernsFor(projectId);
    const stored = new Set<string>();
    for (const assignment of state?.configuration.assignments ?? []) {
      for (const reference of assignment.conditional) {
        if (reference.projectId === projectId) stored.add(reference.concernId);
      }
    }
    return [...admitted, ...[...stored].filter((id) => !admitted.includes(id))].map(
      (value) => ({ value, label: admitted.includes(value) ? value : value + " (unavailable)" }));
  };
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
  const isStale = (reference: ConditionalReference): boolean =>
    unknownSkillIds.has(reference.skillId) ||
    !readyProjectIds.includes(reference.projectId) ||
    !concernsFor(reference.projectId).includes(reference.concernId);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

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
    } else if (draft === null) {
      setDraftBase(null);
    }
  };

  const beginReferenceEdit = (): boolean => {
    if (state === null || conflict || saving) return false;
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
    setEditorVersion((version) => version + 1);
    setSkillChoice("");
    setRequiredSkillChoice("");
    setProjectChoice("");
    setConcernChoice("");
  };

  const requestAssignment = (key: string): void => {
    if (key === activeKey) return;
    if (dirty) {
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
      assignments: config.assignments.map((item) =>
        assignmentKey(item) === activeKey ? next : item),
    });
    setSaved(false);
  };

  // Empty selection means explicit inheritance: the entry is removed rather
  // than replaced by a copied default reference. Other assignments' entries
  // are preserved in the same staged whole configuration.
  const updateAssignmentModel = (value: string): void => {
    if (config === null || activeAssignment === null || !beginReferenceEdit()) return;
    const model = value === "" ? null :
      availableModels.find((item) => modelRefKey(item) === value) ??
      (activeModelEntry !== null && modelRefKey(activeModelEntry.model) === value
        ? activeModelEntry.model
        : null);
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

  const updateConditional = (
    index: number,
    patch: Partial<ConditionalReference>,
  ): void => {
    if (activeAssignment === null) return;
    updateAssignment({
      ...activeAssignment,
      conditional: activeAssignment.conditional.map((item, position) =>
        position === index ? { ...item, ...patch } : item),
    });
  };

  const removeConditional = (index: number): void => {
    if (activeAssignment === null) return;
    updateAssignment({
      ...activeAssignment,
      conditional: activeAssignment.conditional.filter((_, position) => position !== index),
    });
  };

  const addRequired = (): void => {
    if (activeAssignment === null || requiredSkillChoice === "") return;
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

  const addProject = projectChoice !== "" ? projectChoice : readyProjectIds[0] ?? "";
  const addConcerns = concernsFor(addProject);
  const addConcern = concernChoice !== "" && addConcerns.includes(concernChoice)
    ? concernChoice
    : addConcerns[0] ?? "";
  const addConditional = (): void => {
    if (activeAssignment === null || skillChoice === "" || addProject === "" || addConcern === "") return;
    const reference: ConditionalReference = {
      skillId: skillChoice,
      projectId: addProject,
      concernId: addConcern,
    };
    if (activeAssignment.conditional.some((item) =>
      item.skillId === reference.skillId &&
      item.projectId === reference.projectId &&
      item.concernId === reference.concernId)) return;
    updateAssignment({
      ...activeAssignment,
      conditional: [...activeAssignment.conditional, reference],
    });
    setSkillChoice("");
    setProjectChoice("");
    setConcernChoice("");
  };

  const onSave = async (
    expectedSha256: Sha256,
    markdown: string,
  ): Promise<ExpectedHashWriteResult> => {
    const loaded = stateQuery.data;
    const active = activeAssignment;
    if (loaded === undefined || active === null || config === null) {
      throw new TypeError("A loaded workflow assignment is required to save agent instructions");
    }
    const baseSha256 = draftBase?.sha256 ?? expectedSha256;
    if (conflict || expectedSha256 !== baseSha256 || loaded.sha256 !== baseSha256) {
      setConflict(true);
      return { tag: "STALE", currentSha256: loaded.sha256 };
    }
    setSaveError(null);
    setSaving(true);
    try {
      const updated = await api.putAgentInstructions({
        configuration: withModelSelection({
          ...config,
          prompts: config.prompts.map((item) =>
            item.id === active.promptId ? { ...item, markdown } : item),
          assignments: config.assignments,
        }, modelSelectionOf(config)),
        expectedSha256: baseSha256,
      });
      queryClient.setQueryData(workbenchQueryKeys.settingsAgentInstructions, updated);
      setDraft(null);
      setDraftBase(null);
      await invalidateInstructions(queryClient);
      setSaved(true);
      return { tag: "UPDATED", sha256: updated.sha256 };
    } catch (error) {
      if (api.isCurrentStateConflict(error)) {
        // A busy admission guard is not evidence of changed canonical bytes.
        // Require actual readback before reporting a stale draft.
        const observed = await api.getAgentInstructionsState().catch(() => null);
        if (observed !== null && observed.sha256 === expectedSha256) throw error;
        setConflict(true);
        void stateQuery.refetch();
        return {
          tag: "STALE",
          currentSha256: observed?.sha256 ?? expectedSha256,
        };
      }
      setSaveError(errorText(error));
      throw error;
    } finally {
      setSaving(false);
    }
  };

  const categories: readonly (keyof typeof categoryLabels)[] =
    Object.keys(categoryLabels).filter(
      (key): key is keyof typeof categoryLabels => key in categoryLabels,
    );
  const masterItems = categories.flatMap((category) => {
      const items = assignments.filter((item) => item.kind === category);
      const first = items[0];
      if (first === undefined) return [];
      const parentId = "category:" + category;
      const containsSelection = items.some((item) => assignmentKey(item) === activeKey);
      return [
        {
          id: parentId,
          label: categoryLabels[category],
          detail: items.length + " steps",
          selected: false,
          containsSelection,
          state: dirty && containsSelection
            ? <WorkbenchStatus tone="warning" label="Unsaved" />
            : undefined,
          onSelect: () => requestAssignment(assignmentKey(first)),
        },
        ...items.map((item) => ({
          id: assignmentKey(item),
          label: stepLabel(item),
          detail: item.promptId,
          parentId,
          selected: assignmentKey(item) === activeKey,
          state: dirty && assignmentKey(item) === activeKey
            ? <WorkbenchStatus tone="warning" label="Unsaved" />
            : undefined,
          onSelect: () => requestAssignment(assignmentKey(item)),
        })),
      ];
    });

  const otherPromptKeys = activeAssignment === null ? [] :
    assignments.filter((item) => item.promptId === activeAssignment.promptId &&
      assignmentKey(item) !== activeKey).map(assignmentKey);
  const affectedAdmittedWork = activeAssignment === null ? [] :
    affectedRetainedModelChains(
      state?.modelReadiness?.retainedChains ?? [],
      activeAssignment,
      draft === null ? undefined : effectiveModel ?? undefined,
    );

  const conditionalRows = activeAssignment === null ? null : (
    <ul className="order-settings-conditional-list" data-testid="conditional-skills">
      {activeAssignment.conditional.map((reference, index) => {
        const stale = isStale(reference);
        return (
          <li key={index + ":" + reference.skillId + ":" + reference.projectId + ":" + reference.concernId}>
            {stale ? (
              <div data-testid="conditional-stale-reference">
                <WorkbenchStatus tone="warning" label="Unavailable reference" />
                <WorkbenchFacts items={[
                  { id: "skill", label: "Skill id", value: <code>{reference.skillId}</code> },
                  { id: "project", label: "Project", value: <code>{reference.projectId}</code> },
                  { id: "concern", label: "Concern", value: <code>{reference.concernId}</code> },
                ]} />
                <WorkbenchAction
                  label="Remove unavailable reference"
                  disabled={saving || conflict}
                  onClick={() => removeConditional(index)}
                />
              </div>
            ) : (
              <div className="order-settings-conditional-row" data-testid="conditional-reference">
                <Selector
                  label="Skill"
                  options={skillOptions}
                  value={reference.skillId}
                  onChange={(value) => updateConditional(index, { skillId: value })}
                  isDisabled={saving || conflict}
                />
                <Selector
                  label="Project"
                  options={projectOptions}
                  value={reference.projectId}
                  onChange={(value) => {
                    const concerns = concernsFor(value);
                    updateConditional(index, {
                      projectId: value,
                      concernId: concerns.includes(reference.concernId)
                        ? reference.concernId
                        : concerns[0] ?? reference.concernId,
                    });
                  }}
                  isDisabled={saving || conflict}
                />
                <Selector
                  label="Concern"
                  options={concernOptions(reference.projectId)}
                  value={reference.concernId}
                  onChange={(value) => updateConditional(index, { concernId: value })}
                  isDisabled={saving || conflict}
                />
                <WorkbenchAction
                  label="Remove conditional skill"
                  tone="ghost"
                  disabled={saving || conflict}
                  onClick={() => removeConditional(index)}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );

  const requiredRows = activeAssignment === null ? null : (
    <ul className="order-settings-conditional-list" data-testid="required-skills">
      {activeAssignment.required.map((id, index) => {
        const unavailable = unknownSkillIds.has(id);
        return (
          <li key={index + ":" + id} className="order-settings-conditional-row">
            <WorkbenchStatus tone={unavailable ? "warning" : "neutral"}
              label={unavailable ? "Unavailable reference" : "Required skill"} />
            <code>{id}</code>
            <WorkbenchAction label="Remove required skill" tone="ghost"
              disabled={saving || conflict} onClick={() => removeRequired(index)} />
          </li>
        );
      })}
    </ul>
  );

  const detail = state !== null && config !== null &&
    activeAssignment !== null && prompt !== null ? (
    <div className="order-settings-editor-task order-settings-workflow-editor-task" data-testid="workflow-detail">
      <WorkbenchSection
        title={assignmentLabel(activeAssignment)}
        description="One prompt and its skill bindings are saved together in one atomic configuration write."
        content={
          <>
            <div className="order-settings-workflow-supporting">
              <WorkbenchFacts label="Workflow binding" items={[
                { id: "key", label: "Assignment key", value: <code>{assignmentKey(activeAssignment)}</code> },
                { id: "prompt", label: "Prompt", value: prompt.name + " (" + prompt.id + ")" },
                { id: "shared", label: "Other assignments using this prompt",
                  value: otherPromptKeys.length === 0 ? "None" : otherPromptKeys.join(", ") },
                { id: "required", label: "Required skills",
                  value: activeAssignment.required.map((id) =>
                    config.skills.find((item) => item.id === id)?.name ?? id + " (unavailable)").join(", ") },
              ]} />
              <div className="order-settings-workflow-controls">
                {/* D06.4: the effective model is the first control in the
                    selected assignment, before any skill rows or prompt. */}
                <div className="order-settings-workflow-control-group" data-testid="workflow-model-selection">
                  <div className="order-settings-control-heading">
                    <h3>Model</h3>
                    <p>Choose a model for this assignment or inherit the centralized default. This reference saves with the prompt and other staged edits.</p>
                  </div>
                  <WorkbenchFacts label="Effective model reference" items={[
                    { id: "central-model", label: "Centralized default",
                      value: <code>{modelRefLabel(centralizedDefault)}</code> },
                    { id: "effective-model", label: "Effective model for this assignment",
                      value: <code>{modelRefLabel(effectiveModel?.model ?? null)}</code> },
                    { id: "effective-origin", label: "Origin",
                      value: <code>{modelOriginLabel(effectiveModel?.origin ?? null)}</code> },
                  ]} />
                  <Selector
                    label="Assignment model"
                    options={modelOptions}
                    value={activeModelEntry === null ? "" : modelRefKey(activeModelEntry.model)}
                    onChange={updateAssignmentModel}
                    isDisabled={saving || conflict || modelsQuery.isPending || modelsQuery.isError}
                  />
                  {modelsQuery.isError ? (
                    <WorkbenchNotice tone="warning" title="Configured models unavailable"
                      description="Model selection is read-only until the existing models API is available; no model is added." />
                  ) : null}
                  {configStateQuery.isError ? (
                    <WorkbenchNotice tone="warning" title="Centralized default unavailable"
                      description="Inheritance cannot be presented until the existing configuration read succeeds." />
                  ) : null}
                  <div data-testid="workflow-affected-assignments">
                    <WorkbenchFacts label="Assignments affected by the pending model edit" items={affectedAssignmentFacts} />
                  </div>
                  <div data-testid="workflow-affected-admitted-work">
                    <WorkbenchFacts label="Retained work with a different model selection for a new chain"
                      items={state.modelReadiness === undefined
                        ? [{ id: "retained-unavailable", label: "Affected retained work", value: "Readiness unavailable" }]
                        : affectedAdmittedWork.length === 0
                          ? [{ id: "retained-none", label: "Affected retained work", value: "None for this assignment" }]
                          : affectedAdmittedWork.map((chain) => ({
                              id: chain.rootRunId,
                              label: `${chain.workItemId} · ${chain.status}`,
                              value: `${chain.rootRunId} · Retains ${modelRefLabel(chain.selectedModel)} · New chain: ${modelRefLabel(effectiveModel?.model ?? null)}`,
                            }))} />
                  </div>
                </div>
                <div className="order-settings-workflow-control-group">
                  <div className="order-settings-control-heading">
                    <h3>Required skill references</h3>
                    <p>Required references apply unconditionally. Add or remove adopted skills here; definitions are edited in the Skill library.</p>
                  </div>
                  {requiredRows}
                  <div className="order-settings-reference-add">
                    <Selector label="Skill to require" options={[
                      { value: "", label: "Select an adopted skill" },
                      ...skillOptions,
                    ]} value={requiredSkillChoice} onChange={setRequiredSkillChoice}
                      isDisabled={saving || conflict || skillOptions.length === 0} />
                    <WorkbenchAction label="Add required skill"
                      disabled={saving || conflict || requiredSkillChoice === ""} onClick={addRequired} />
                  </div>
                </div>
                <div className="order-settings-workflow-control-group">
                  <div className="order-settings-control-heading">
                    <h3>Conditional skill references</h3>
                    <p>Bind exact skill, project and concern references. Unavailable references remain visible until explicitly removed.</p>
                  </div>
                  {conditionalRows}
                  <div className="order-settings-reference-add">
                    <Selector label="Skill to bind" options={[
                      { value: "", label: "Select a skill" },
                      ...skillOptions,
                    ]} value={skillChoice} onChange={setSkillChoice}
                      isDisabled={saving || conflict} />
                    <Selector label="Project" options={projectOptions}
                      value={addProject} onChange={setProjectChoice}
                      isDisabled={saving || conflict || readyProjectIds.length === 0} />
                    <Selector label="Concern" options={concernOptions(addProject)}
                      value={addConcern} onChange={setConcernChoice}
                      isDisabled={saving || conflict || addConcerns.length === 0} />
                    <WorkbenchAction
                      label="Add conditional skill"
                      disabled={saving || conflict || skillChoice === "" ||
                        addProject === "" || addConcern === ""}
                      onClick={addConditional}
                    />
                  </div>
                </div>
              </div>
            </div>
            <div className="order-inline-actions" data-testid="workflow-save-actions">
              <WorkbenchAction label="Save workflow" tone="primary"
                disabled={!dirty || conflict || state === null}
                onClick={() => setSaveRequest((request) => request + 1)} />
              <WorkbenchAction label="Discard workflow changes" tone="secondary"
                disabled={!dirty || conflict} onClick={resetBuffer} />
            </div>
            <MarkdownEditor
              key={activeAssignment.promptId + ":" + editorVersion}
              sourceLabel={prompt.name}
              sha256={state.sha256}
              markdown={prompt.markdown}
              readOnly={false}
              onDirtyChange={handleDirtyChange}
              onSave={onSave}
              externalDirty={draft !== null}
              externalConflict={conflict}
              onDiscardExternal={resetBuffer}
              externalSubmit
              submitRequest={saveRequest}
              externalDraftEntersEditor={false}
              saveConsequence="Saving writes this prompt Markdown together with all staged required, conditional and model-selection changes in one hash-checked configuration write."
            />
          </>
        }
      />
    </div>
  ) : (
    <WorkbenchState kind="empty" title="No workflow assignment is configured" />
  );

  return (
    <section className="order-settings-pane" data-testid="settings-workflows">
      <WorkbenchSection
        title="Workflows"
        description="Inspect each kind/stage/role/QA assignment, its bound prompt, required or conditional skills and effective model reference, then edit the prompt and its bindings together."
        action={saved && !dirty
          ? <WorkbenchStatus tone="success" label="Workflow saved" />
          : undefined}
        content={
          <>
            <div className="order-settings-editor-notices">
              {stateQuery.isPending ? (
                <WorkbenchState kind="loading" title="Loading agent instructions…" />
              ) : null}
              {stateQuery.isError ? (
                <WorkbenchNotice
                  tone="danger"
                  title="Agent instructions unavailable"
                  description={errorText(stateQuery.error)}
                  action={<WorkbenchAction label="Retry agent instructions"
                    onClick={() => { void stateQuery.refetch(); }} />}
                />
              ) : null}
              {conflict ? (
                <WorkbenchNotice
                  tone="danger"
                  title="Agent instructions changed elsewhere"
                  description="The canonical configuration changed while the prompt and reference buffer were open. The attempted buffer was kept locally and no stale write was applied."
                  action={<div className="order-inline-actions">
                    <WorkbenchAction label="Reload canonical" onClick={() => {
                      void stateQuery.refetch();
                      resetBuffer();
                    }} />
                    <WorkbenchAction label="Discard local buffer" onClick={resetBuffer} />
                  </div>}
                />
              ) : null}
              {saveError !== null ? (
                <WorkbenchNotice tone="danger" title="Workflow save failed" description={saveError} />
              ) : null}
            </div>
            {stateQuery.data !== undefined ? (
              <div className="order-settings-editor-master-detail">
                <WorkbenchMasterDetail
                  master={{ label: "Workflow assignments", groupLabel: "Steps", items: masterItems }}
                  detail={detail}
                />
              </div>
            ) : null}
          </>
        }
      />
      <WorkbenchConfirmation
        kind="safety"
        open={requestedKey !== null}
        onOpenChange={(open) => { if (!open) setRequestedKey(null); }}
        title="Discard unsaved workflow changes?"
        description="Selecting another assignment discards the current prompt and conditional reference buffer. Nothing is written until Save succeeds."
        confirmLabel="Discard unsaved changes"
        pending={false}
        onConfirm={() => {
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
