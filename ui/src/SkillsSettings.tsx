import { TextInput } from "@astryxdesign/core/TextInput";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  type ExpectedHashWriteResult,
  type Sha256,
} from "../../src/core/contracts.ts";
import {
  type AgentInstructionsSettingsProps,
  errorText,
  invalidateInstructions,
  localSkillOrigin,
  reviewedSkillRecords,
  saveConfiguration,
  shippedConfig,
} from "./AgentInstructionsSettings.tsx";
import * as api from "./http.ts";
import { MarkdownEditor } from "./MarkdownEditor.tsx";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchForm } from "./primitives/WorkbenchForm.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";

/**
 * P6 Save-as-new LOCAL rule: a definition already adopted into a Project row
 * (or into the packaged assignment templates) is never overwritten in place.
 * An edit creates a fresh LOCAL identity and leaves the original method bytes
 * and every earlier Run untouched; Workflows alone explicitly adopts the new
 * id for one Project.
 */
const skillIsReferenced = (config: AgentInstructionsConfigV3, id: string): boolean => {
  const assignments = [...config.assignments, ...config.projectSettings.flatMap((row) => row.assignmentOverrides)];
  return assignments.some(
    (assignment) => assignment.required.includes(id) || assignment.conditional.some((entry) => entry.skillId === id),
  );
};

export const SkillsSettings = ({
  onDirtyChange,
  onPendingChange,
  onSelectionChange,
}: AgentInstructionsSettingsProps) => {
  const queryClient = useQueryClient();
  const stateQuery = useQuery({
    queryKey: workbenchQueryKeys.settingsAgentInstructions,
    queryFn: () => api.getProjectAgentInstructionsState(),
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
  const state =
    queryClient.getQueryData<api.ProjectInstructionState>(workbenchQueryKeys.settingsAgentInstructions) ??
    stateQuery.data;
  const skills = (draftBase ?? state)?.configuration.skills ?? [];
  const activeId = newSkill !== null ? null : reviewLibrary ? reviewSelectedId : (selectedId ?? skills[0]?.id ?? null);
  const skill = skills.find((item) => item.id === activeId);
  const source = reviewedSkillRecords.find((item) => item.sourceId === activeId);
  const shipped = shippedConfig.skills.find((item) => item.id === activeId);
  const preview = reviewLibrary && (source !== undefined || shipped !== undefined);
  const previewMarkdown = source?.markdown ?? shipped?.markdown;
  const previewName = source?.name ?? shipped?.name;
  const conflict = saveConflict || (!pending && draftBase !== undefined && state?.sha256 !== draftBase.sha256);
  const blocked = pending || conflict || uncertain;
  const saveAsNew =
    newSkill !== null ||
    (skill !== undefined &&
      (localSkillOrigin(skill).kind === "CURATED" ||
        (state !== undefined && skillIsReferenced(state.configuration, skill.id))));
  const availableUpdates = shippedConfig.skills.filter((item) => {
    const existing = skills.find((candidate) => candidate.id === item.id);
    return (
      existing !== undefined &&
      existing.markdown !== item.markdown &&
      !reviewedSkillRecords.some((record) => record.sourceId === item.id)
    );
  });
  const items = (
    reviewLibrary
      ? [
          ...reviewedSkillRecords.map((item) => ({
            id: item.sourceId,
            label: item.name,
            detail:
              (skills.some((skill) => skill.id === item.sourceId) ? "Reviewed adopted" : "Available for adoption") +
              " · " +
              item.purpose,
          })),
          ...availableUpdates.map((item) => ({
            id: item.id,
            label: item.name,
            detail: "Shipped content update",
          })),
        ]
      : skills.map((item) => ({
          id: item.id,
          label: item.name,
          detail:
            (localSkillOrigin(item).kind === "CURATED" ? "Reviewed adopted" : "Local") +
            (reviewedSkillRecords.find((record) => record.sourceId === item.id)?.purpose
              ? ` · ${reviewedSkillRecords.find((record) => record.sourceId === item.id)?.purpose}`
              : ""),
        }))
  ).filter((item) => `${item.label} ${item.id} ${item.detail}`.toLowerCase().includes(search.toLowerCase()));

  useLayoutEffect(() => {
    onDirtyChange?.(newSkill !== null || editorDirty || pending || adoptionBase !== undefined || uncertain || conflict);
  }, [newSkill, editorDirty, pending, adoptionBase, uncertain, conflict, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => {
    onSelectionChange?.(activeId);
  }, [activeId, onSelectionChange]);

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
        setEditorVersion((version) => version + 1);
      }
      invalidateInstructions(queryClient);
    }
  };
  const handleDirtyChange = (dirty: boolean, hash?: Sha256): void => {
    setEditorDirty(dirty);
    if (!dirty) {
      if (newSkill === null) setDraftBase(undefined);
      return;
    }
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
    setEditorVersion((version) => version + 1);
  };
  const requestSkill = (id: string): void => {
    if (pendingRef.current || uncertain || adoptionBase !== undefined || id === activeId) return;
    if (editorDirty || newSkill !== null || conflict) {
      setRequestedId(id);
      return;
    }
    if (reviewLibrary) setReviewSelectedId(id);
    else setSelectedId(id);
    resetBuffer();
  };
  const startNewSkill = (): void => {
    if (pendingRef.current || blocked || editorDirty || newSkill !== null || state === undefined) return;
    resetBuffer();
    setReviewLibrary(false);
    setDraftBase(state);
    setNewSkill({ id: `local/${crypto.randomUUID()}`, name: "" });
  };
  const switchLibrary = (): void => {
    if (pendingRef.current || uncertain || conflict || editorDirty || newSkill !== null) return;
    if (!reviewLibrary && reviewSelectedId === null)
      setReviewSelectedId(reviewedSkillRecords[0]?.sourceId ?? availableUpdates[0]?.id ?? null);
    setReviewLibrary((value) => !value);
    setSearch("");
    resetBuffer();
  };
  const onSave = async (expectedSha256: Sha256, markdown: string): Promise<ExpectedHashWriteResult> => {
    const current = queryClient.getQueryData<api.ProjectInstructionState>(workbenchQueryKeys.settingsAgentInstructions);
    const loaded = draftBase ?? state;
    if (loaded === undefined || (skill === undefined && newSkill === null) || preview)
      throw new Error("A loaded skill is required.");
    if (current !== undefined && current.sha256 !== expectedSha256) {
      setConflict(true);
      return { tag: "STALE", currentSha256: current.sha256 };
    }
    if (loaded.sha256 !== expectedSha256)
      throw new Error("The loaded configuration identity does not match the editor.");
    const base = loaded.configuration;
    if (!saveAsNew && skill === undefined) throw new Error("A loaded skill is required.");
    const targetId =
      newSkill !== null ? newSkill.id : saveAsNew ? `local/${crypto.randomUUID()}` : (skill as { id: string }).id;
    const name = (newSkill !== null ? newSkill.name : (skill as { name: string }).name).trim();
    if (name === "" || base.skills.some((item) => item.id === targetId)) {
      throw new Error("A unique local skill identity and nonblank name are required.");
    }
    const configuration = AgentInstructionsConfigV3Schema.parse({
      ...base,
      skills: saveAsNew
        ? [...base.skills, { id: targetId, name, markdown, origin: { kind: "LOCAL" as const } }]
        : base.skills.map((item) => (item.id === targetId ? { ...item, markdown } : item)),
    });
    const result = await saveConfiguration(queryClient, configuration, expectedSha256, () => setUncertain(true));
    if (result.tag === "STALE") setConflict(true);
    else {
      accepted.current = true;
      createdSkillId.current = saveAsNew ? targetId : null;
      setSaved(true);
    }
    return result;
  };
  const adopt = async (): Promise<void> => {
    const loaded = adoptionBase;
    if (pendingRef.current || loaded === undefined || activeId === null || previewMarkdown === undefined) return;
    const existing = loaded.configuration.skills.find((item) => item.id === activeId);
    if (existing === undefined && source === undefined) return;
    changePending(true);
    setAdoptError(null);
    try {
      const base = loaded.configuration;
      const adoptionName = existing?.name ?? source?.name ?? activeId;
      const adopted = existing !== undefined;
      const saveAsNewAdoption =
        adopted && (localSkillOrigin(existing).kind === "CURATED" || skillIsReferenced(base, activeId));
      const freshId =
        !adopted && source !== undefined
          ? source.sourceId
          : saveAsNewAdoption
            ? `local/${crypto.randomUUID()}`
            : activeId;
      const configuration = AgentInstructionsConfigV3Schema.parse({
        ...base,
        skills:
          !adopted && source !== undefined
            ? [
                ...base.skills,
                {
                  id: freshId,
                  name: source.name,
                  markdown: source.markdown,
                  origin: { kind: "CURATED" as const, sourceId: source.sourceId },
                },
              ]
            : freshId === activeId
              ? base.skills.map((item) => (item.id === activeId ? { ...item, markdown: previewMarkdown } : item))
              : [
                  ...base.skills,
                  {
                    id: freshId,
                    name: adoptionName,
                    markdown: previewMarkdown,
                    origin: { kind: "LOCAL" as const },
                  },
                ],
      });
      const result = await saveConfiguration(queryClient, configuration, loaded.sha256, () => {
        setDraftBase(loaded);
        setUncertain(true);
      });
      if (result.tag === "STALE") setConflict(true);
      else {
        setReviewLibrary(false);
        resetBuffer();
        setSaved(true);
        createdSkillId.current = freshId === activeId ? null : freshId;
        accepted.current = true;
      }
    } catch (error) {
      setAdoptError(errorText(error));
    } finally {
      setAdoptionBase(undefined);
      changePending(false);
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

  const content =
    state === undefined ? (
      <WorkbenchState kind="loading" title="Loading agent instructions…" />
    ) : newSkill !== null ? (
      <MarkdownEditor
        key={`${newSkill.id}:${editorVersion}`}
        sourceLabel="New local skill"
        sha256={state.sha256}
        markdown=""
        readOnly={false}
        externalSubmit
        externalDirty
        submitRequest={submitRequest}
        cancelRequest={cancelRequest}
        onPendingChange={changePending}
        onDirtyChange={handleDirtyChange}
        onSave={onSave}
        externalConflict={conflict}
        currentReadbackUnavailable={uncertain}
        onDiscardExternal={resetBuffer}
      />
    ) : reviewLibrary && !preview ? (
      <WorkbenchState kind="empty" title="Select reviewed or shipped content" />
    ) : preview && previewMarkdown !== undefined ? (
      <MarkdownEditor
        key={`review:${activeId}:${editorVersion}`}
        sourceLabel={previewName ?? "Reviewed skill"}
        sha256={state.sha256}
        markdown={previewMarkdown}
        readOnly
        externalSubmit
        onSave={onSave}
      />
    ) : skill === undefined ? (
      <WorkbenchState kind="empty" title="Select a skill" />
    ) : (
      <MarkdownEditor
        key={`${skill.id}:${editorVersion}`}
        sourceLabel={skill.name}
        sha256={state.sha256}
        markdown={skill.markdown}
        readOnly={false}
        externalSubmit
        submitRequest={submitRequest}
        cancelRequest={cancelRequest}
        onPendingChange={changePending}
        onDirtyChange={handleDirtyChange}
        onSave={onSave}
        externalConflict={conflict}
        currentReadbackUnavailable={uncertain}
        onDiscardExternal={resetBuffer}
      />
    );
  return (
    <section className="order-settings-pane" data-testid="settings-skills">
      <WorkbenchForm
        peerSelection={{
          label: reviewLibrary ? "Reviewed library" : "Skill library",
          value: activeId,
          items,
          onChange: requestSkill,
          disabled: pending || uncertain || adoptionBase !== undefined,
          identity:
            activeId === null
              ? null
              : {
                  id: activeId,
                  title: preview ? (previewName ?? activeId) : (skill?.name ?? activeId),
                  description: preview
                    ? (source?.purpose ?? "Review shipped content before replacing the saved definition.")
                    : skill === undefined
                      ? undefined
                      : localSkillOrigin(skill).kind === "CURATED"
                        ? "Reviewed skill"
                        : "Local skill",
                },
          search: {
            label: "Search skills",
            value: search,
            onChange: setSearch,
            disabled: pending || adoptionBase !== undefined,
          },
          commands: [
            {
              id: "add-skill",
              label: "Add skill",
              onInvoke: startNewSkill,
              disabled: blocked || editorDirty || newSkill !== null || state === undefined,
            },
            {
              id: "review-library",
              label: reviewLibrary ? "Back to saved skills" : "Review packaged skills",
              onInvoke: switchLibrary,
              disabled: blocked || editorDirty || newSkill !== null,
            },
          ],
        }}
        fieldGroups={
          newSkill === null
            ? []
            : [
                {
                  id: "new-skill",
                  title: "New local skill",
                  placement: "before",
                  fields: [
                    {
                      id: "name",
                      control: (
                        <TextInput
                          label="Skill name"
                          value={newSkill.name}
                          isDisabled={blocked}
                          onChange={(name) => {
                            if (!pendingRef.current)
                              setNewSkill((current) => (current === null ? null : { ...current, name }));
                          }}
                        />
                      ),
                    },
                  ],
                },
              ]
        }
        content={content}
        onSubmit={(event) => {
          event.preventDefault();
          if (
            pendingRef.current ||
            blocked ||
            reviewLibrary ||
            (newSkill === null && (!editorDirty || skill === undefined)) ||
            (newSkill !== null && newSkill.name.trim() === "")
          )
            return;
          changePending(true);
          setSubmitRequest((value) => value + 1);
        }}
        actions={
          reviewLibrary ? (
            <WorkbenchAction
              label={skill === undefined ? "Adopt reviewed skill" : "Replace selected content"}
              tone="primary"
              disabled={
                blocked ||
                adoptionBase !== undefined ||
                state === undefined ||
                !preview ||
                previewMarkdown === undefined ||
                skill?.markdown === previewMarkdown
              }
              onClick={() => {
                if (!pendingRef.current && state !== undefined) setAdoptionBase(state);
              }}
            />
          ) : (
            <>
              <WorkbenchAction
                type="submit"
                label={newSkill === null ? (saveAsNew ? "Save as new skill" : "Save skill") : "Create skill"}
                tone="primary"
                loading={pending}
                disabled={
                  blocked || (newSkill === null ? !editorDirty || skill === undefined : newSkill.name.trim() === "")
                }
              />
              <WorkbenchAction
                label="Cancel"
                disabled={pending || uncertain || (!editorDirty && newSkill === null)}
                onClick={() => {
                  if (newSkill !== null) resetBuffer();
                  else setCancelRequest((value) => value + 1);
                }}
              />
            </>
          )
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
            {conflict || uncertain ? (
              <WorkbenchNotice
                tone="danger"
                title={uncertain ? "Configuration write not confirmed" : "Agent instructions changed elsewhere"}
                description="The attempted draft is retained. Reload and discard explicitly before editing again."
                action={
                  <WorkbenchAction
                    label="Reload canonical and discard"
                    disabled={pending}
                    onClick={() => {
                      void reload();
                    }}
                  />
                }
              />
            ) : null}
            {adoptError !== null ? (
              <WorkbenchNotice tone="danger" title="Skill adoption or update failed" description={adoptError} />
            ) : null}
            {saved && !editorDirty ? <WorkbenchStatus tone="success" label="Skill saved" /> : null}
          </>
        }
      />
      <WorkbenchConfirmation
        kind="safety"
        open={requestedId !== null}
        onOpenChange={(open) => {
          if (!open) setRequestedId(null);
        }}
        title="Discard unsaved skill Markdown?"
        description="Selecting another skill discards the current unsaved Markdown buffer."
        confirmLabel="Discard unsaved changes"
        pending={pending}
        onConfirm={() => {
          if (pendingRef.current || uncertain) return;
          const id = requestedId;
          setRequestedId(null);
          if (id !== null) {
            if (reviewLibrary) setReviewSelectedId(id);
            else setSelectedId(id);
            resetBuffer();
          }
        }}
      />
      <WorkbenchConfirmation
        kind="safety"
        open={adoptionBase !== undefined}
        onOpenChange={(open) => {
          if (!open && !pendingRef.current) setAdoptionBase(undefined);
        }}
        title={skill === undefined ? "Adopt reviewed skill?" : "Replace the selected skill's content?"}
        description={
          saveAsNew
            ? "Save the exact previewed Markdown as a new LOCAL skill and keep the original identity and every Project method untouched. No workflow assignment is changed here."
            : "Apply the exact previewed Markdown to this unreferenced LOCAL skill only. No workflow assignments will be changed."
        }
        confirmLabel={
          skill === undefined ? "Adopt reviewed skill" : saveAsNew ? "Save as new skill" : "Replace content"
        }
        pending={pending}
        onConfirm={adopt}
      />
    </section>
  );
};
