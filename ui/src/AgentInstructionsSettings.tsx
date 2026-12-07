import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  type AgentInstructionsConfig,
  type AgentInstructionsConfigV2,
  type AgentInstructionsState,
  AgentInstructionsConfigSchema,
  AgentInstructionsPutSchema,
  type ExpectedHashWriteResult,
  type InstructionAssignment,
  type OpenCodeModelRef,
  type Sha256,
  SkillLibrarySourceCatalogSchema,
} from "../../src/core/contracts.ts";
import skillSourceCatalog from "../../resources/agent-skill-library.json";
import shippedInstructions from "../../resources/agent-instructions.json";
import {
  assignmentModelKeyOf,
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
import { WorkbenchForm, type WorkbenchFormGroup } from "./primitives/WorkbenchForm.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";

export type AgentInstructionsSettingsProps = Readonly<{
  onDirtyChange?: (dirty: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
  onSelectionChange?: (id: string | null) => void;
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
const shippedConfig = AgentInstructionsConfigSchema.parse(shippedInstructions);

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

const invalidateInstructions = (queryClient: ReturnType<typeof useQueryClient>): void => {
  void queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.settingsAgentInstructions }).catch(() => {});
};

// Both configuration editors use the same parsed PUT/readback boundary. A
// rejected busy admission is not staleness, and unavailable evidence is not
// permission to replay a write.
const saveConfiguration = async (
  queryClient: ReturnType<typeof useQueryClient>,
  configuration: AgentInstructionsConfig,
  expectedSha256: Sha256,
  onUncertain: () => void,
): Promise<ExpectedHashWriteResult> => {
  const input = AgentInstructionsPutSchema.parse({ configuration, expectedSha256 });
  const queryKey = workbenchQueryKeys.settingsAgentInstructions;
  await queryClient.cancelQueries({ queryKey });
  let updated: Awaited<ReturnType<typeof api.putAgentInstructions>>;
  try {
    updated = await api.putAgentInstructions(input);
  } catch (error) {
    if (api.isCurrentStateConflict(error)) {
      let observed: Awaited<ReturnType<typeof api.getAgentInstructionsState>>;
      try { observed = await api.getAgentInstructionsState(); }
      catch {
        onUncertain();
        throw new Error("Configuration readback unavailable. The attempted draft has been retained.", { cause: error });
      }
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, observed);
      if (observed.sha256 !== expectedSha256) {
        return { tag: "STALE", currentSha256: observed.sha256 };
      }
    } else if (!api.isOrderHttpRequestFailure(error) || error.status >= 500) {
      onUncertain();
    }
    throw error;
  }
  // Both values pass the same closed schema, which reconstructs every object
  // in declared field order. Compare the typed values, not persistence bytes.
  if (JSON.stringify(AgentInstructionsConfigSchema.parse(updated.configuration)) !==
      JSON.stringify(AgentInstructionsConfigSchema.parse(input.configuration))) {
    onUncertain();
    throw new Error("The returned configuration does not match the submitted configuration. Reload to reconcile the write.");
  }
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, updated);
  return { tag: "UPDATED", sha256: updated.sha256 };
};

export const SkillsSettings = ({
  onDirtyChange, onPendingChange, onSelectionChange,
}: AgentInstructionsSettingsProps) => {
  const queryClient = useQueryClient();
  const stateQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsAgentInstructions,
    queryFn: api.getAgentInstructionsState,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reviewSelectedId, setReviewSelectedId] = useState<string | null>(null);
  const [requestedId, setRequestedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [reviewLibrary, setReviewLibrary] = useState(false);
  const [newSkill, setNewSkill] = useState<Readonly<{ id: string; name: string }> | null>(null);
  const createdSkillId = useRef<string | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [draftBase, setDraftBase] = useState<typeof stateQuery.data>(undefined);
  const [saveConflict, setConflict] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const accepted = useRef(false);
  const [saved, setSaved] = useState(false);
  const [editorVersion, setEditorVersion] = useState(0);
  const [submitRequest, setSubmitRequest] = useState(0);
  const [cancelRequest, setCancelRequest] = useState(0);
  const [adoptError, setAdoptError] = useState<string | null>(null);
  const [adoptionBase, setAdoptionBase] = useState<typeof stateQuery.data>(undefined);

  // The observer may notify after the accepted PUT is installed. Render from
  // that same query-cache identity, including during the settlement render.
  const state = queryClient.getQueryData<AgentInstructionsState>(workbenchQueryKeys.settingsAgentInstructions) ?? stateQuery.data;
  const skills = (draftBase ?? state)?.configuration.skills ?? [];
  const activeId = newSkill !== null ? null : reviewLibrary ? reviewSelectedId : selectedId ?? skills[0]?.id ?? null;
  const skill = skills.find(item => item.id === activeId);
  const source = reviewedSkillRecords.find(item => item.sourceId === activeId);
  const shipped = shippedConfig.skills.find(item => item.id === activeId);
  const preview = reviewLibrary && (source !== undefined || shipped !== undefined);
  const previewMarkdown = source?.markdown ?? shipped?.markdown;
  const previewName = source?.name ?? shipped?.name;
  const conflict = saveConflict || (!pending && draftBase !== undefined && state?.sha256 !== draftBase.sha256);
  const blocked = pending || conflict || uncertain;
  const availableUpdates = shippedConfig.skills.filter(item => {
    const existing = skills.find(candidate => candidate.id === item.id);
    return existing !== undefined && existing.markdown !== item.markdown &&
      !reviewedSkillRecords.some(record => record.sourceId === item.id);
  });
  const items = (reviewLibrary ? [
    ...reviewedSkillRecords.map(item => ({
      id: item.sourceId, label: item.name,
      detail: (skills.some(skill => skill.id === item.sourceId) ? "Reviewed adopted" : "Available for adoption") + " · " + item.purpose,
    })),
    ...availableUpdates.map(item => ({
      id: item.id, label: item.name, detail: "Shipped content update",
    })),
  ] : skills.map(item => ({
    id: item.id, label: item.name,
    detail: (localSkillOrigin(item).kind === "CURATED" ? "Reviewed adopted" : "Local") +
      (reviewedSkillRecords.find(record => record.sourceId === item.id)?.purpose ? " · " + reviewedSkillRecords.find(record => record.sourceId === item.id)?.purpose : ""),
  }))).filter(item => (item.label + " " + item.id + " " + item.detail).toLowerCase().includes(search.toLowerCase()));

  useLayoutEffect(() => { onDirtyChange?.(newSkill !== null || editorDirty || pending || adoptionBase !== undefined || uncertain || conflict); },
    [newSkill, editorDirty, pending, adoptionBase, uncertain, conflict, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => { onSelectionChange?.(activeId); }, [activeId, onSelectionChange]);

  const changePending = (value: boolean): void => {
    pendingRef.current = value;
    setPending(value);
    onPendingChange?.(value);
    if (!value && accepted.current) {
      accepted.current = false;
      if (createdSkillId.current !== null) {
        setSelectedId(createdSkillId.current);
        createdSkillId.current = null;
        setNewSkill(null);
        setEditorDirty(false);
        setDraftBase(undefined);
        setEditorVersion(version => version + 1);
      }
      invalidateInstructions(queryClient);
    }
  };
  const handleDirtyChange = (dirty: boolean, hash?: Sha256): void => {
    setEditorDirty(dirty);
    if (!dirty) { if (newSkill === null) setDraftBase(undefined); return; }
    setSaved(false);
    if (draftBase === undefined && state !== undefined) {
      if (hash !== state.sha256) setConflict(true);
      else setDraftBase(state);
    }
  };
  const resetBuffer = (): void => {
    setNewSkill(null);
    setDraftBase(undefined);
    setEditorDirty(false);
    setConflict(false);
    setUncertain(false);
    setAdoptError(null);
    setSaved(false);
    setEditorVersion(version => version + 1);
  };
  const requestSkill = (id: string): void => {
    if (pendingRef.current || uncertain || adoptionBase !== undefined || id === activeId) return;
    if (editorDirty || newSkill !== null || conflict) { setRequestedId(id); return; }
    if (reviewLibrary) setReviewSelectedId(id);
    else setSelectedId(id);
    resetBuffer();
  };
  const startNewSkill = (): void => {
    if (pendingRef.current || blocked || editorDirty || newSkill !== null || state === undefined) return;
    resetBuffer();
    setReviewLibrary(false);
    setDraftBase(state);
    setNewSkill({ id: "local/" + crypto.randomUUID(), name: "" });
  };
  const switchLibrary = (): void => {
    if (pendingRef.current || uncertain || conflict || editorDirty || newSkill !== null) return;
    if (!reviewLibrary && reviewSelectedId === null) setReviewSelectedId(reviewedSkillRecords[0]?.sourceId ?? availableUpdates[0]?.id ?? null);
    setReviewLibrary(value => !value);
    setSearch("");
    resetBuffer();
  };
  const onSave = async (expectedSha256: Sha256, markdown: string): Promise<ExpectedHashWriteResult> => {
    const current = queryClient.getQueryData<AgentInstructionsState>(workbenchQueryKeys.settingsAgentInstructions);
    const loaded = draftBase ?? state;
    if (loaded === undefined || (skill === undefined && newSkill === null) || preview) throw new Error("A loaded skill is required.");
    if (current !== undefined && current.sha256 !== expectedSha256) {
      setConflict(true);
      return { tag: "STALE", currentSha256: current.sha256 };
    }
    if (loaded.sha256 !== expectedSha256) throw new Error("The loaded configuration identity does not match the editor.");
    const base = newSkill === null ? loaded.configuration : asV2Config(loaded.configuration);
    if (newSkill !== null && (newSkill.name.trim() === "" || base.skills.some(item => item.id === newSkill.id))) {
      throw new Error("A unique local skill identity and nonblank name are required.");
    }
    const configuration = AgentInstructionsConfigSchema.parse({
      ...base,
      skills: newSkill === null
        ? base.skills.map(item => item.id === skill?.id ? { ...item, markdown } : item)
        : [...base.skills, { id: newSkill.id, name: newSkill.name.trim(), markdown, origin: { kind: "LOCAL" } }],
    });
    const result = await saveConfiguration(queryClient, configuration, expectedSha256, () => setUncertain(true));
    if (result.tag === "STALE") setConflict(true);
    else {
      accepted.current = true;
      createdSkillId.current = newSkill?.id ?? null;
      setSaved(true);
    }
    return result;
  };
  const adopt = async (): Promise<void> => {
    const loaded = adoptionBase;
    if (pendingRef.current || loaded === undefined || activeId === null || previewMarkdown === undefined) return;
    const existing = loaded.configuration.skills.find(item => item.id === activeId);
    if (existing === undefined && source === undefined) return;
    changePending(true);
    setAdoptError(null);
    try {
      const base = existing === undefined ? asV2Config(loaded.configuration) : loaded.configuration;
      const configuration = AgentInstructionsConfigSchema.parse({
        ...base,
        skills: existing === undefined && source !== undefined
          ? [...base.skills, { id: source.sourceId, name: source.name, markdown: source.markdown,
              origin: { kind: "CURATED", sourceId: source.sourceId } }]
          : base.skills.map(item => item.id === activeId ? { ...item, markdown: previewMarkdown } : item),
      });
      const result = await saveConfiguration(queryClient, configuration, loaded.sha256, () => { setDraftBase(loaded); setUncertain(true); });
      if (result.tag === "STALE") setConflict(true);
      else {
        setReviewLibrary(false);
        setSelectedId(activeId);
        resetBuffer();
        setSaved(true);
        accepted.current = true;
      }
    } catch (error) { setAdoptError(errorText(error)); }
    finally { setAdoptionBase(undefined); changePending(false); }
  };
  const reload = async (): Promise<void> => {
    if (pendingRef.current) return;
    changePending(true);
    try {
      const observed = await stateQuery.refetch();
      if (observed.isSuccess) resetBuffer();
    } finally { changePending(false); }
  };

  const content = state === undefined ? <WorkbenchState kind="loading" title="Loading agent instructions…" />
    : newSkill !== null ? (
      <MarkdownEditor key={newSkill.id + ":" + editorVersion} sourceLabel="New local skill"
        sha256={state.sha256} markdown="" readOnly={false}
        externalSubmit externalDirty submitRequest={submitRequest} cancelRequest={cancelRequest}
        onPendingChange={changePending} onDirtyChange={handleDirtyChange} onSave={onSave}
        externalConflict={conflict} currentReadbackUnavailable={uncertain}
        onDiscardExternal={resetBuffer} />
    )
    : reviewLibrary && !preview ? <WorkbenchState kind="empty" title="Select reviewed or shipped content" />
    : preview && previewMarkdown !== undefined ? (
      <MarkdownEditor key={"review:" + activeId + ":" + editorVersion}
        sourceLabel={previewName ?? "Reviewed skill"} sha256={state.sha256} markdown={previewMarkdown}
        readOnly externalSubmit onSave={onSave} />
    ) : skill === undefined ? <WorkbenchState kind="empty" title="Select a skill" />
    : <MarkdownEditor key={skill.id + ":" + editorVersion} sourceLabel={skill.name}
        sha256={state.sha256} markdown={skill.markdown} readOnly={false}
        externalSubmit submitRequest={submitRequest} cancelRequest={cancelRequest}
        onPendingChange={changePending} onDirtyChange={handleDirtyChange} onSave={onSave}
        externalConflict={conflict} currentReadbackUnavailable={uncertain}
        onDiscardExternal={resetBuffer} />;
  return (
    <section className="order-settings-pane" data-testid="settings-skills">
      <WorkbenchForm
        peerSelection={{
          label: reviewLibrary ? "Reviewed library" : "Skill library",
          value: activeId, items, onChange: requestSkill, disabled: pending || uncertain || adoptionBase !== undefined,
          identity: activeId === null ? null : {
            id: activeId, title: preview ? previewName ?? activeId : skill?.name ?? activeId,
            description: preview ? source?.purpose ?? "Review shipped content before replacing the saved definition."
              : skill === undefined ? undefined : localSkillOrigin(skill).kind === "CURATED" ? "Reviewed skill" : "Local skill",
          },
          search: { label: "Search skills", value: search, onChange: setSearch, disabled: pending || adoptionBase !== undefined },
          commands: [
            { id: "add-skill", label: "Add skill", onInvoke: startNewSkill, disabled: blocked || editorDirty || newSkill !== null || state === undefined },
            { id: "review-library", label: reviewLibrary ? "Back to saved skills" : "Review packaged skills",
              onInvoke: switchLibrary, disabled: blocked || editorDirty || newSkill !== null },
          ],
        }}
        fieldGroups={newSkill === null ? [] : [{ id: "new-skill", title: "New local skill", placement: "before", fields: [
          { id: "name", control: <TextInput label="Skill name" value={newSkill.name} isDisabled={blocked}
            onChange={name => { if (!pendingRef.current) setNewSkill(current => current === null ? null : { ...current, name }); }} /> },
        ] }]}
        content={content}
        onSubmit={event => {
          event.preventDefault();
          if (pendingRef.current || blocked || reviewLibrary || (newSkill === null && (!editorDirty || skill === undefined)) ||
              (newSkill !== null && newSkill.name.trim() === "")) return;
          changePending(true);
          setSubmitRequest(value => value + 1);
        }}
        actions={<>
          {reviewLibrary ? <WorkbenchAction label={skill === undefined ? "Adopt reviewed skill" : "Replace selected content"}
            tone="primary" disabled={blocked || adoptionBase !== undefined || state === undefined || !preview || previewMarkdown === undefined || skill?.markdown === previewMarkdown}
            onClick={() => { if (!pendingRef.current && state !== undefined) setAdoptionBase(state); }} /> : <>
            <WorkbenchAction type="submit" label={newSkill === null ? "Save skill" : "Create skill"} tone="primary" loading={pending}
              disabled={blocked || (newSkill === null ? !editorDirty || skill === undefined : newSkill.name.trim() === "")} />
            <WorkbenchAction label="Cancel" disabled={pending || uncertain || (!editorDirty && newSkill === null)}
              onClick={() => { if (newSkill !== null) resetBuffer(); else setCancelRequest(value => value + 1); }} />
          </>}
        </>}
        feedback={<>
          {stateQuery.isError ? <WorkbenchNotice tone="danger" title="Agent instructions unavailable" description={errorText(stateQuery.error)} /> : null}
          {conflict || uncertain ? <WorkbenchNotice tone="danger" title={uncertain ? "Configuration write not confirmed" : "Agent instructions changed elsewhere"}
            description="The attempted draft is retained. Reload and discard explicitly before editing again."
            action={<WorkbenchAction label="Reload canonical and discard" disabled={pending} onClick={() => { void reload(); }} />} /> : null}
          {adoptError !== null ? <WorkbenchNotice tone="danger" title="Skill adoption or update failed" description={adoptError} /> : null}
          {saved && !editorDirty ? <WorkbenchStatus tone="success" label="Skill saved" /> : null}
        </>}
      />
      <WorkbenchConfirmation kind="safety" open={requestedId !== null}
        onOpenChange={open => { if (!open) setRequestedId(null); }}
        title="Discard unsaved skill Markdown?"
        description="Selecting another skill discards the current unsaved Markdown buffer."
        confirmLabel="Discard unsaved changes" pending={pending}
        onConfirm={() => {
          if (pendingRef.current || uncertain) return;
          const id = requestedId;
          setRequestedId(null);
          if (id !== null) { if (reviewLibrary) setReviewSelectedId(id); else setSelectedId(id); resetBuffer(); }
        }} />
      <WorkbenchConfirmation kind="safety" open={adoptionBase !== undefined}
        onOpenChange={open => { if (!open && !pendingRef.current) setAdoptionBase(undefined); }}
        title={skill === undefined ? "Adopt reviewed skill?" : "Replace the selected skill's content?"}
        description="Apply the exact previewed Markdown to this skill only. No workflow assignments will be changed."
        confirmLabel={skill === undefined ? "Adopt reviewed skill" : "Replace content"} pending={pending}
        onConfirm={adopt} />
    </section>
  );
};

export const WorkflowsSettings = ({
  onDirtyChange, onPendingChange, onSelectionChange,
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
  const [conditionalEdit, setConditionalEdit] = useState<Readonly<{ index: number; reference: ConditionalReference }> | null>(null);

  const state = queryClient.getQueryData<AgentInstructionsState>(workbenchQueryKeys.settingsAgentInstructions) ?? stateQuery.data ?? null;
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
  const pendingAdd = requiredSkillChoice !== "" || skillChoice !== "" || projectChoice !== "" || concernChoice !== "";
  const committableDirty = editorDirty || draft !== null;
  const dirty = committableDirty || conditionalEdit !== null || pendingAdd;
  const blocked = saving || conflict || uncertain;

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
  const modelOptions = useMemo(() => {
    const options: { value: string; label: string; disabled?: boolean }[] = [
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
        label: `${activeModelEntry.model.providerID} / ${activeModelEntry.model.id} (unavailable)`,
        disabled: true,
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
  const projectInventoryReady = repositoriesQuery.isSuccess && projectsQuery.isSuccess;
  const readyProjectIds = projectInventoryReady ? readyProjects.map((project) => project.id) : [];
  const concernsFor = (projectId: string): readonly string[] =>
    projectInventoryReady ? readyProjects.find((project) => project.id === projectId)?.concerns ?? [] : [];
  const projectOptions = [{ value: "", label: "Select a project" }, ...readyProjectIds.map(value => ({ value, label: value }))];
  const concernOptions = (projectId: string): { value: string; label: string }[] =>
    [{ value: "", label: "Select a concern" }, ...concernsFor(projectId).map(value => ({ value, label: value }))];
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
    unknownSkillIds.has(reference.skillId) ? "Skill unavailable" :
    !projectInventoryReady ? undefined :
    !readyProjectIds.includes(reference.projectId) ? "Inactive — project not ready" :
    !concernsFor(reference.projectId).includes(reference.concernId) ? "Inactive — concern unavailable" : undefined;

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
    if (!value && accepted.current) { accepted.current = false; invalidateInstructions(queryClient); }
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
      assignments: config.assignments.map((item) =>
        assignmentKey(item) === activeKey ? next : item),
    });
    setSaved(false);
  };

  // Empty selection means explicit inheritance: the entry is removed rather
  // than replaced by a copied default reference. Other assignments' entries
  // are preserved in the same staged whole configuration.
  const updateAssignmentModel = (value: string): void => {
    if (config === null || activeAssignment === null) return;
    const model = value === "" ? null : availableModels.find(item => modelRefKey(item) === value);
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
    skillOptions.some(item => item.value === reference.skillId) &&
    readyProjectIds.includes(reference.projectId) && concernsFor(reference.projectId).includes(reference.concernId);
  const updateConditional = (index: number, patch: Partial<ConditionalReference>): void => {
    if (conditionalEdit?.index !== index || !beginReferenceEdit()) return;
    setConditionalEdit({ index, reference: { ...conditionalEdit.reference, ...patch } });
  };
  const applyConditional = (): void => {
    if (activeAssignment === null || conditionalEdit === null || !beginReferenceEdit()) return;
    const { index, reference } = conditionalEdit;
    if (!validReference(reference) || activeAssignment.conditional.some((item, position) => position !== index && sameReference(item, reference))) return;
    updateAssignment({ ...activeAssignment, conditional: activeAssignment.conditional.map((item, position) => position === index ? reference : item) });
    setConditionalEdit(null);
  };
  const removeConditional = (index: number): void => {
    if (activeAssignment === null || (conditionalEdit !== null && conditionalEdit.index !== index) || !beginReferenceEdit()) return;
    setConditionalEdit(null);
    updateAssignment({ ...activeAssignment, conditional: activeAssignment.conditional.filter((_, position) => position !== index) });
  };
  const addRequired = (): void => {
    if (activeAssignment === null || !skillOptions.some(item => item.value === requiredSkillChoice) || !beginReferenceEdit()) return;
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
    if (!validReference(reference) || activeAssignment.conditional.some(item => sameReference(item, reference))) return;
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
    if (loaded === undefined || active === null || config === null || conditionalEdit !== null || pendingAdd) throw new Error("A loaded assignment and complete references are required.");
    const baseSha256 = draftBase?.sha256 ?? expectedSha256;
    if (loaded.sha256 !== baseSha256) { setConflict(true); return { tag: "STALE", currentSha256: loaded.sha256 }; }
    if (conflict || expectedSha256 !== baseSha256) throw new Error("The loaded configuration identity does not match the editor.");
    const configuration = AgentInstructionsConfigSchema.parse({
      ...config, prompts: config.prompts.map(item => item.id === active.promptId ? { ...item, markdown } : item),
    });
    setSaveError(null);
    try {
      const result = await saveConfiguration(queryClient, configuration, baseSha256, () => setUncertain(true));
      if (result.tag === "STALE") setConflict(true);
      else { accepted.current = true; setDraft(null); setDraftBase(null); setSaved(true); }
      return result;
    } catch (error) { setSaveError(errorText(error)); throw error; }
  };
  const reload = async (): Promise<void> => {
    if (pendingRef.current) return;
    changePending(true);
    try {
      const observed = await stateQuery.refetch();
      if (observed.isSuccess) resetBuffer();
    } finally { changePending(false); }
  };
  const categories = Object.keys(categoryLabels).filter((key): key is keyof typeof categoryLabels => key in categoryLabels);
  const category = activeAssignment?.kind ?? null;
  const otherPromptAssignments = activeAssignment === null ? [] : assignments.filter(item => item.promptId === activeAssignment.promptId && assignmentKey(item) !== activeKey);
  const withUnavailable = (options: { value: string; label: string }[], value: string) =>
    value === "" || options.some(item => item.value === value) ? options : [...options, { value, label: value + " (unavailable)", disabled: true }];
  const defaultAssignment = shippedConfig.assignments.find(item => assignmentKey(item) === activeKey);
  const missingRequired = (defaultAssignment?.required ?? []).filter(id => skillOptions.some(item => item.value === id) && !activeAssignment?.required.includes(id));
  const missingConditional = (defaultAssignment?.conditional ?? []).filter(reference => validReference(reference) && !activeAssignment?.conditional.some(item => sameReference(item, reference)));
  const groups: readonly WorkbenchFormGroup[] = activeAssignment === null ? [] : [
    { id: "model", title: "Assignment model", placement: "before",
      description: modelRefLabel(effectiveModel?.model ?? null) + " · " + modelOriginLabel(effectiveModel?.origin ?? null),
      fields: [{ id: "model", control: <Selector label="Assignment model" options={modelOptions} value={activeModelEntry === null ? "" : modelRefKey(activeModelEntry.model)}
        onChange={updateAssignmentModel} isDisabled={blocked || modelsQuery.isPending || modelsQuery.isError || configStateQuery.isError} /> }] },
    { id: "required-skills", title: "Required skills", placement: "after", description: "Always apply to this assignment.",
      rows: activeAssignment.required.map((id, index) => ({ id, label: skillOptions.find(item => item.value === id)?.label ?? id,
        detail: unknownSkillIds.has(id) ? "Unavailable reference" : undefined, fields: [],
        commands: [{ id: "remove", label: "Remove required skill", onInvoke: () => removeRequired(index), disabled: blocked }] })),
      addFields: [{ id: "skill", control: <Selector label="Skill to require" options={[{ value: "", label: "Select a saved skill" }, ...skillOptions]}
        value={requiredSkillChoice} onChange={value => { if (beginReferenceEdit()) setRequiredSkillChoice(value); }} isDisabled={blocked} /> }],
      commands: [{ id: "add", label: "Add required skill", onInvoke: addRequired,
        disabled: blocked || !skillOptions.some(item => item.value === requiredSkillChoice) || activeAssignment.required.includes(requiredSkillChoice) },
        ...missingRequired.map(id => ({ id: "default:" + id, label: "Add shipped default: " + (skillOptions.find(item => item.value === id)?.label ?? id),
          onInvoke: () => updateAssignment({ ...activeAssignment, required: [...activeAssignment.required, id] }), disabled: blocked }))] },
    { id: "conditional-skills", title: "Conditional skills", placement: "after", description: !projectInventoryReady
        ? "Project and concern availability is not verified. Stored bindings are retained."
        : readyProjectIds.length === 0 ? "No ready projects. Saved conditional bindings remain inactive until their exact project and concern are available."
          : "Apply only to the exact connected project and concern. Inactive bindings do not apply.",
      rows: activeAssignment.conditional.map((stored, index) => {
        const editing = conditionalEdit?.index === index;
        const reference = editing ? conditionalEdit.reference : stored;
        const disabled = blocked || (conditionalEdit !== null && !editing);
        const status = referenceStatus(stored);
        return { id: JSON.stringify([stored.skillId, stored.projectId, stored.concernId]),
          label: skillOptions.find(item => item.value === stored.skillId)?.label ?? stored.skillId,
          detail: stored.projectId + " / " + stored.concernId + (status === undefined ? "" : " · " + status),
          fields: !editing ? [] : [
            { id: "skill", control: <Selector label="Skill" options={withUnavailable(skillOptions, reference.skillId)} value={reference.skillId}
              onChange={value => updateConditional(index, { skillId: value })} isDisabled={disabled} /> },
            { id: "project", control: <Selector label="Project" options={withUnavailable(projectOptions, reference.projectId)} value={reference.projectId}
              onChange={value => updateConditional(index, { projectId: value, concernId: "" })} isDisabled={disabled} /> },
            { id: "concern", control: <Selector label="Concern" options={withUnavailable(concernOptions(reference.projectId), reference.concernId)} value={reference.concernId}
              onChange={value => updateConditional(index, { concernId: value })} isDisabled={disabled} /> },
          ], commands: editing ? [
            { id: "apply", label: "Apply edit", disabled: blocked || !validReference(reference) ||
              activeAssignment.conditional.some((item, position) => position !== index && sameReference(item, reference)), onInvoke: applyConditional },
            { id: "cancel", label: "Cancel edit", disabled: blocked, onInvoke: () => setConditionalEdit(null) },
          ] : [
            { id: "edit", label: "Edit", disabled: disabled || !projectInventoryReady || readyProjectIds.length === 0,
              onInvoke: () => { if (beginReferenceEdit()) setConditionalEdit({ index, reference: stored }); } },
            { id: "remove", label: "Remove", disabled, onInvoke: () => removeConditional(index) },
          ] };
      }),
      addFields: [
        { id: "skill", control: <Selector label="Skill to bind" options={[{ value: "", label: "Select a skill" }, ...skillOptions]} value={skillChoice} onChange={value => { if (beginReferenceEdit()) setSkillChoice(value); }} isDisabled={blocked || !projectInventoryReady || readyProjectIds.length === 0 || conditionalEdit !== null} /> },
        { id: "project", control: <Selector label="Project" options={projectOptions} value={addProject} onChange={value => { if (beginReferenceEdit()) { setProjectChoice(value); setConcernChoice(""); } }} isDisabled={blocked || !projectInventoryReady || readyProjectIds.length === 0 || conditionalEdit !== null} /> },
        { id: "concern", control: <Selector label="Concern" options={concernOptions(addProject)} value={addConcern} onChange={value => { if (beginReferenceEdit()) setConcernChoice(value); }} isDisabled={blocked || !projectInventoryReady || conditionalEdit !== null || addProject === ""} /> },
      ], commands: [{ id: "add", label: "Add conditional skill", onInvoke: addConditional,
        disabled: blocked || conditionalEdit !== null || !validReference({ skillId: skillChoice, projectId: addProject, concernId: addConcern }) ||
          activeAssignment.conditional.some(item => sameReference(item, { skillId: skillChoice, projectId: addProject, concernId: addConcern })) },
        ...missingConditional.map(reference => ({ id: "default:" + JSON.stringify(reference), label: "Add shipped default: " + reference.skillId + " · " + reference.projectId + " · " + reference.concernId,
          onInvoke: () => updateAssignment({ ...activeAssignment, conditional: [...activeAssignment.conditional, reference] }), disabled: blocked || conditionalEdit !== null }))] },
  ];
  const content = state === null ? <WorkbenchState kind="loading" title="Loading agent instructions…" />
    : activeAssignment === null || prompt === null ? <WorkbenchState kind="empty" title="Select a workflow assignment" />
    : <MarkdownEditor key={activeKey + ":" + editorVersion} sourceLabel={prompt.name} sha256={state.sha256} markdown={prompt.markdown} readOnly={false}
        externalSubmit submitRequest={saveRequest} cancelRequest={cancelRequest} onPendingChange={changePending}
        onDirtyChange={handleDirtyChange} onSave={onSave} externalDirty={draft !== null}
        externalConflict={conflict} currentReadbackUnavailable={uncertain} onDiscardExternal={resetBuffer} />;
  return (
    <section className="order-settings-pane" data-testid="settings-workflows">
      <WorkbenchForm peerSelection={{
          label: "Workflow assignments", value: activeKey, disabled: saving || uncertain,
          items: assignments.filter(item => item.kind === category).map(item => ({ id: assignmentKey(item), label: stepLabel(item), detail: item.promptId })),
          onChange: requestAssignment,
          category: { label: "Category", value: category, disabled: saving || uncertain,
            items: categories.filter(kind => assignments.some(item => item.kind === kind)).map(kind => ({ id: kind, label: categoryLabels[kind] })),
            onChange: kind => {
              const candidates = assignments.filter(item => item.kind === kind);
              const selected = candidates.find(item => assignmentKey(item) === selectedByCategory.current[item.kind]) ?? candidates[0];
              if (selected !== undefined) requestAssignment(assignmentKey(selected));
            } },
          identity: activeAssignment === null ? null : { id: assignmentKey(activeAssignment), title: categoryLabels[activeAssignment.kind] + " · " + stepLabel(activeAssignment),
            description: otherPromptAssignments.length === 0 ? prompt?.name : "Shared prompt: edits also affect " + otherPromptAssignments.map(assignmentLabel).join(", ") },
        }} fieldGroups={groups} content={content}
        onSubmit={event => { event.preventDefault(); if (pendingRef.current || blocked || !committableDirty || pendingAdd || conditionalEdit !== null || activeAssignment === null || prompt === null) return;
          changePending(true); setSaveRequest(value => value + 1); }}
        actions={<>
          <WorkbenchAction label="Save workflow" type="submit" tone="primary" loading={saving} disabled={blocked || !committableDirty || pendingAdd || conditionalEdit !== null || state === null || activeAssignment === null || prompt === null} />
          <WorkbenchAction label="Cancel" disabled={saving || uncertain || !dirty} onClick={() => setCancelRequest(value => value + 1)} />
        </>}
        feedback={<>
          {stateQuery.isError ? <WorkbenchNotice tone="danger" title="Agent instructions unavailable" description={errorText(stateQuery.error)} /> : null}
          {modelsQuery.isError || configStateQuery.isError ? <WorkbenchNotice tone="warning" title="Model selection unavailable" description="The current model reference is preserved until existing reads succeed." /> : null}
          {conflict || uncertain ? <WorkbenchNotice tone="danger" title={uncertain ? "Configuration write not confirmed" : "Agent instructions changed elsewhere"}
            description="The attempted draft is retained. Reload and discard explicitly before editing again."
            action={<WorkbenchAction label="Reload canonical and discard" disabled={saving} onClick={() => { void reload(); }} />} /> : null}
          {pendingAdd || conditionalEdit !== null ? <WorkbenchNotice tone="info" title="Complete or cancel reference changes" description="Add the selected reference explicitly or clear the pending selection before saving." /> : null}
          {saveError !== null ? <WorkbenchNotice tone="danger" title="Workflow save failed" description={saveError} /> : null}
          {saved && !dirty ? <WorkbenchStatus tone="success" label="Workflow saved" /> : null}
        </>} />
      <WorkbenchConfirmation kind="safety" open={requestedKey !== null} onOpenChange={open => { if (!open) setRequestedKey(null); }}
        title="Discard unsaved workflow changes?" description="Selecting another assignment discards the current prompt and reference buffer."
        confirmLabel="Discard unsaved changes" pending={saving} onConfirm={() => {
          if (pendingRef.current || uncertain) return;
          const key = requestedKey; setRequestedKey(null); if (key !== null) { setSelectedKey(key); resetBuffer(); }
        }} />
    </section>
  );
};
