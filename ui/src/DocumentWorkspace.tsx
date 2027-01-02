import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { canonicalJson } from "../../src/core/canonical.ts";
import type { ArtifactRef, LifecycleArtifactRef, Sha256, WorkItem } from "../../src/core/contracts.ts";
import { artifactDirectEditIsAllowed } from "../../src/core/lifecycle.ts";
import {
  decodeLifecycleContent,
  type LifecycleContent,
  type PlanBody,
  type R2Body,
  parseLifecycleContent,
} from "../../src/core/lifecycle-content.ts";
import type { SettledStageWriteFence } from "../../src/core/stage-admission.ts";
import type { MaterialPresentationState } from "../../src/core/workflow-observation.ts";
import * as api from "./http.ts";
import { MarkdownEditor } from "./MarkdownEditor.tsx";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchProse } from "./primitives/WorkbenchDialogue.tsx";
import { WorkbenchDocument } from "./primitives/WorkbenchDocument.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";
import type { useWorkItemCoreObservation } from "./useWorkItemObservation.ts";
import { lifecycleArtifactLabel, materialPresentationStateLabel } from "./workbench-presentation.ts";

type DocumentProps = Readonly<{
  workItem: WorkItem;
  readOnly?: boolean;
  mutationsDisabled?: boolean;
  pendingSave?: boolean;
  mutationRefreshPending?: boolean;
  settledWriteFence?: SettledStageWriteFence | null;
  authoringBlockedReason?: string;
  authoringLocked?: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onContextDocumentChange: (path: string | null, sha256: Sha256 | null, artifactId?: string | null) => void;
  onMutationError?: (error: unknown, settled?: boolean) => void;
}>;
type MaterialProps = DocumentProps & {
  artifact: ArtifactRef;
  materialState: MaterialPresentationState | null;
  embeddedReadOnly?: boolean;
  onOpenArtifactEvidence: (artifactId: string) => void;
};

export const RevisionProse = ({ content }: { content: LifecycleContent }) => {
  const { body } = content;
  return (
    <>
      {"outcome" in body ? <WorkbenchProse>{body.outcome}</WorkbenchProse> : null}
      {"requirements" in body
        ? body.requirements.map((row) => (
            <section key={row.id}>
              <strong>
                {row.id} · {row.disposition.kind}{" "}
                {"authorityRef" in row.disposition ? row.disposition.authorityRef : ""}
              </strong>
              <WorkbenchProse>{row.statement}</WorkbenchProse>
            </section>
          ))
        : null}
      {"taskBlock" in body ? (
        <div data-testid="plan-task-inspection">
          {body.taskBlock.tasks.map((task) => (
            <section key={task.id}>
              <strong>{task.id}</strong>
              <WorkbenchProse>{task.objective}</WorkbenchProse>
              <p>Scope · {task.scope.join(", ")}</p>
              <p>Exclusions · {task.exclusions.join(", ") || "None"}</p>
              <p>Dependencies · {task.dependsOn.join(", ") || "None"}</p>
              <p>Acceptance · {task.acceptanceRefs.join(", ")}</p>
              <p>Gates · {task.gateIds.join(", ")}</p>
            </section>
          ))}
          {body.coverage.map((row) => (
            <div key={row.requirementId}>
              {row.requirementId} ·{" "}
              {row.kind === "DOCUMENT_ONLY"
                ? row.reason
                : row.bindings.map((b) => b.taskId + " / " + b.acceptanceRef).join(", ")}
            </div>
          ))}
        </div>
      ) : null}
      {"checks" in body ? (
        <>
          {body.checks.map((check, i) => (
            <section key={i}>
              <strong>
                {check.subjects
                  .map((s) =>
                    "requirementId" in s
                      ? s.requirementId
                      : "prerequisiteId" in s
                        ? s.taskId + " → " + s.prerequisiteId
                        : "taskId" in s
                          ? s.taskId
                          : s.kind,
                  )
                  .join(", ")}
              </strong>
              <WorkbenchProse>{check.evidence}</WorkbenchProse>
              {check.findingIds.length > 0 && <p>Findings · {check.findingIds.join(", ")}</p>}
            </section>
          ))}
          {body.findings.map((f) => (
            <section key={f.id}>
              <strong>
                {f.id} · {f.owner}
              </strong>
              <WorkbenchProse>{f.explanation}</WorkbenchProse>
              <details>
                <summary>Finding evidence</summary>
                <pre>{JSON.stringify(f.evidence, null, 2)}</pre>
              </details>
            </section>
          ))}
        </>
      ) : null}
      {body.narrative ? <WorkbenchProse>{body.narrative}</WorkbenchProse> : null}
      {"authorityRefs" in content && content.authorityRefs.length ? (
        <p>Authority · {content.authorityRefs.join(", ")}</p>
      ) : null}
    </>
  );
};

const StructuredFields = ({
  body,
  onChange,
}: {
  body: R2Body | PlanBody;
  onChange: (value: R2Body | PlanBody) => void;
}) => {
  if ("requirements" in body)
    return body.requirements.map((row, index) => {
      const update = (disposition: typeof row.disposition) =>
        onChange({
          ...body,
          requirements: body.requirements.map((entry, i) => (i === index ? { ...entry, disposition } : entry)),
        });
      const disposition = row.disposition;
      return (
        <section key={row.id}>
          <label>
            {row.id} disposition
            <select
              value={disposition.kind}
              onChange={({ currentTarget: { value } }) => {
                if (value === "LOCAL") update({ kind: value });
                if (value === "DELTA" || value === "REFERENCE")
                  update({ kind: value, authorityRef: disposition.kind === "LOCAL" ? "" : disposition.authorityRef });
              }}
            >
              <option value="LOCAL">Local</option>
              <option value="REFERENCE">Reference</option>
              <option value="DELTA">Delta</option>
            </select>
          </label>
          {disposition.kind !== "LOCAL" && (
            <TextInput
              label={row.id + " authority reference"}
              value={disposition.authorityRef}
              onChange={(authorityRef) => update({ ...disposition, authorityRef })}
            />
          )}
        </section>
      );
    });
  return (
    <>
      {body.taskBlock.tasks.map((task, index) => (
        <section key={task.id}>
          <strong>{task.id}</strong>
          {(
            [
              "scope",
              "exclusions",
              "dependsOn",
              "changeSurface",
              "acceptanceRefs",
              "gateIds",
              "authorityRefs",
              "concernIds",
            ] as const
          ).map((key) => (
            <TextArea
              key={key}
              label={task.id + " · " + key}
              description="One value per line"
              rows={2}
              value={task[key].join("\n")}
              onChange={(value) =>
                onChange({
                  ...body,
                  taskBlock: {
                    ...body.taskBlock,
                    tasks: body.taskBlock.tasks.map((entry, i) =>
                      i === index ? { ...entry, [key]: value === "" ? [] : value.split("\n") } : entry,
                    ),
                  },
                })
              }
            />
          ))}
        </section>
      ))}
      {body.coverage.map((row, index) => {
        if (row.kind !== "DELEGATED") return null;
        const update = (bindings: typeof row.bindings) =>
          onChange({
            ...body,
            coverage: body.coverage.map((entry, i) => (i === index ? { ...row, bindings } : entry)),
          });
        return (
          <section key={row.requirementId}>
            <strong>{row.requirementId} coverage</strong>
            {row.bindings.map((binding, i) => (
              <div key={i}>
                <TextInput
                  label="Task ID"
                  value={binding.taskId}
                  onChange={(taskId) => update(row.bindings.map((v, j) => (j === i ? { ...v, taskId } : v)))}
                />
                <TextInput
                  label="Acceptance reference"
                  value={binding.acceptanceRef}
                  onChange={(acceptanceRef) =>
                    update(row.bindings.map((v, j) => (j === i ? { ...v, acceptanceRef } : v)))
                  }
                />
                <WorkbenchAction
                  label="Remove binding"
                  disabled={row.bindings.length === 1}
                  onClick={() => update(row.bindings.filter((_, j) => j !== i))}
                />
              </div>
            ))}
            <WorkbenchAction
              label="Add binding"
              onClick={() => update([...row.bindings, { taskId: "", acceptanceRef: "" }])}
            />
          </section>
        );
      })}
    </>
  );
};

const RevisionEditor = (
  props: DocumentProps & { artifact: LifecycleArtifactRef; content: LifecycleContent; unavailable?: boolean },
) => {
  const { artifact, content, workItem, readOnly, onDirtyChange, onMutationError } = props;
  const client = useQueryClient();
  const [field, setField] = useState("outcome" in content.body ? "outcome" : "narrative");
  const [dirty, setDirty] = useState(false);
  const [structured, setStructured] = useState<R2Body | PlanBody | null>(null);
  const [saving, setSaving] = useState(false);
  const [discardConsent, setDiscardConsent] = useState<string | null>(null);
  const discardKey = props.settledWriteFence?.discardProposalEventId
    ? canonicalJson([artifact.id, props.settledWriteFence])
    : null;
  const needsConsent = discardKey !== null && discardKey !== discardConsent;
  const base = useRef(artifact.id);
  const [saved, setSaved] = useState(false);
  const conflict = dirty && base.current !== artifact.id;
  useEffect(() => {
    if (!dirty) base.current = artifact.id;
  }, [dirty, artifact.id]);
  if (readOnly && !dirty) return <RevisionProse content={content} />;
  const body = structured ?? content.body;
  const requirement =
    "requirements" in body ? body.requirements.find((row) => field === "requirement/" + row.id) : undefined;
  const task = "taskBlock" in body ? body.taskBlock.tasks.find((row) => field === "task/" + row.id) : undefined;
  const coverage =
    "coverage" in body ? body.coverage.find((row) => field === "reason/" + row.requirementId) : undefined;
  const markdown =
    requirement?.statement ??
    task?.objective ??
    (coverage?.kind === "DOCUMENT_ONLY" ? coverage.reason : undefined) ??
    (field === "outcome" && "outcome" in body ? body.outcome : (body.narrative ?? ""));
  return (
    <>
      {"outcome" in body || "requirements" in body || "taskBlock" in body ? (
        <label>
          Field{" "}
          <select value={field} disabled={dirty} onChange={(event) => setField(event.currentTarget.value)}>
            {"outcome" in body ? <option value="outcome">Requested outcome</option> : null}
            <option value="narrative">Narrative</option>
            {"requirements" in body
              ? body.requirements.map((row) => (
                  <option key={row.id} value={"requirement/" + row.id}>
                    {row.id} · Statement
                  </option>
                ))
              : null}
            {"taskBlock" in body
              ? body.taskBlock.tasks.map((row) => (
                  <option key={row.id} value={"task/" + row.id}>
                    {row.id} · Objective
                  </option>
                ))
              : null}
            {"coverage" in body &&
              body.coverage.map(
                (row) =>
                  row.kind === "DOCUMENT_ONLY" && (
                    <option key={row.requirementId} value={"reason/" + row.requirementId}>
                      {row.requirementId} · Documentation reason
                    </option>
                  ),
              )}
          </select>
        </label>
      ) : null}
      {saved && !dirty ? <span role="status">Saved</span> : null}
      {("requirements" in body || "taskBlock" in body) && (
        <details>
          <summary>Structured fields</summary>
          <fieldset
            disabled={
              readOnly || saving || props.unavailable || props.authoringLocked || props.mutationsDisabled || conflict
            }
          >
            <StructuredFields body={body} onChange={setStructured} />
          </fieldset>
        </details>
      )}
      {dirty && discardKey && (
        <div>
          <p>Saving will reject the current working draft and end the settled conversation.</p>
          <WorkbenchAction
            label={needsConsent ? "Allow draft rejection on Save" : "Keep working draft"}
            disabled={saving || readOnly || conflict || props.unavailable || props.mutationsDisabled}
            onClick={() => setDiscardConsent(needsConsent ? discardKey : null)}
          />
        </div>
      )}
      <MarkdownEditor
        key={field}
        sourceLabel={
          artifact.role === "SOURCE" ? "WorkItem source" : lifecycleArtifactLabel(artifact.role) + " document"
        }
        sha256={artifact.sha256}
        markdown={markdown}
        readOnly={!!readOnly}
        saveDisabled={props.mutationsDisabled || props.authoringLocked || props.unavailable}
        requiresDiscardConsent={needsConsent}
        externalConflict={conflict}
        externalDirty={structured !== null}
        onDiscardExternal={() => setStructured(null)}
        currentReadbackUnavailable={props.unavailable}
        pendingSave={props.pendingSave}
        mutationRefreshPending={props.mutationRefreshPending}
        onDirtyChange={(value) => {
          setDirty(value);
          onDirtyChange(value);
          if (value) setSaved(false);
          else setDiscardConsent(null);
        }}
        onSave={async (expected, value) => {
          if (needsConsent) throw new Error("Confirm draft rejection before saving.");
          if (expected !== artifact.sha256 || base.current !== artifact.id)
            return { tag: "STALE", currentSha256: artifact.sha256 };
          const next =
            requirement && "requirements" in body
              ? {
                  ...body,
                  requirements: body.requirements.map((row) =>
                    row.id === requirement.id ? { ...row, statement: value } : row,
                  ),
                }
              : task && "taskBlock" in body
                ? {
                    ...body,
                    taskBlock: {
                      ...body.taskBlock,
                      tasks: body.taskBlock.tasks.map((row) =>
                        row.id === task.id ? { ...row, objective: value } : row,
                      ),
                    },
                  }
                : coverage?.kind === "DOCUMENT_ONLY" && "coverage" in body
                  ? {
                      ...body,
                      coverage: body.coverage.map((row) => (row === coverage ? { ...coverage, reason: value } : row)),
                    }
                  : { ...body, [field]: value };
          if (
            field === "narrative" &&
            !value &&
            (artifact.role === "R2" || artifact.role === "PLAN" || "outcome" in body)
          )
            Reflect.deleteProperty(next, "narrative");
          const parsed = parseLifecycleContent(artifact.role, workItem.schemaId, { ...content, body: next });
          const fence = props.settledWriteFence;
          const command = {
            expectedBaseRevisionId: artifact.id,
            ...(fence
              ? {
                  expectedRunId: fence.expectedRunId,
                  expectedRunEventSequence: fence.expectedRunEventSequence,
                  discardProposalEventId: fence.discardProposalEventId,
                }
              : {}),
          };
          setSaving(true);
          try {
            const accepted =
              "schemaId" in parsed
                ? await api.saveWorkItemSource(workItem.id, { ...command, content: parsed })
                : await api.saveArtifactContent(artifact.id, { ...command, content: parsed });
            const actual =
              artifact.role === "SOURCE"
                ? (await api.getWorkItemSource(workItem.id)).artifactRef
                : (await api.listLifecycleArtifacts(workItem.id)).find((ref) => ref.role === artifact.role);
            if (
              accepted.workItemId !== workItem.id ||
              actual?.id !== accepted.id ||
              accepted.role !== artifact.role ||
              new TextDecoder("utf-8", { fatal: true }).decode(await api.readArtifactContent(accepted.id)) !==
                canonicalJson(parsed)
            )
              throw new Error("Selected revision changed. Your draft is retained.");
            base.current = accepted.id;
            await invalidateWorkbenchMutation(client, workItem.id);
            setStructured(null);
            setSaved(true);
            return { tag: "UPDATED", sha256: accepted.sha256 };
          } catch (error) {
            await invalidateWorkbenchMutation(client, workItem.id);
            onMutationError?.(error, true);
            throw error;
          } finally {
            setSaving(false);
          }
        }}
      />
      {!("schemaId" in content) ? (
        <details>
          <summary>Saved revision</summary>
          <RevisionProse content={content} />
        </details>
      ) : null}
    </>
  );
};

export const SourceDocumentMaterial = (
  props: DocumentProps & { sourceQuery: ReturnType<typeof useWorkItemCoreObservation>["sourceQuery"] },
) => {
  const { workItem, sourceQuery, onContextDocumentChange } = props;
  const current = sourceQuery.data;
  useEffect(() => {
    onContextDocumentChange(current?.artifactRef.id ?? null, current?.artifactRef.sha256 ?? null);
  }, [current, onContextDocumentChange]);
  if (!current)
    return (
      <WorkbenchState
        kind={sourceQuery.error ? "error" : "loading"}
        title={sourceQuery.error ? "Work request unavailable" : "Loading work request…"}
      />
    );
  return (
    <div className="order-document-material" data-testid="source-document-material">
      <WorkbenchDocument
        title="Work request"
        description={props.authoringBlockedReason}
        content={
          <RevisionEditor
            {...props}
            artifact={current.artifactRef}
            content={current.content}
            unavailable={sourceQuery.isError || current.artifactRef.id !== workItem.sourceRevisionId}
            readOnly={props.readOnly || ["EXECUTION", "AWAITING_ACCEPTANCE", "COMPLETE"].includes(workItem.stage)}
          />
        }
      />
    </div>
  );
};

export const LifecycleDocumentMaterial = (props: MaterialProps) => {
  const { artifact, onContextDocumentChange, materialState, workItem } = props;
  const dirty = useRef(false);
  const retained = useRef<{ artifact: LifecycleArtifactRef; content: LifecycleContent } | null>(null);
  const query = useQuery({
    queryKey: workbenchQueryKeys.artifactContent(artifact.id),
    queryFn: () => api.readArtifactContent(artifact.id),
  });
  const path = "repositoryPath" in artifact ? artifact.repositoryPath : artifact.id;
  useEffect(() => {
    onContextDocumentChange(path, artifact.sha256, artifact.id);
  }, [artifact.id, artifact.sha256, path, onContextDocumentChange]);
  let revision: typeof retained.current = null;
  let raw: string | undefined;
  if (query.data) {
    try {
      raw = new TextDecoder("utf-8", { fatal: true }).decode(query.data);
      if (!("repositoryPath" in artifact))
        revision = {
          artifact,
          content: decodeLifecycleContent(
            artifact.role,
            artifact.role === "SOURCE" ? undefined : workItem.schemaId,
            raw,
          ),
        };
    } catch {
      raw = undefined;
    }
  }
  useEffect(() => {
    if (revision) retained.current = revision;
  }, [revision]);
  const previous = retained.current;
  const shown =
    revision ??
    (dirty.current && previous?.artifact.role === artifact.role && previous.artifact.workItemId === artifact.workItemId
      ? previous
      : null);
  if (!shown && !query.data)
    return (
      <WorkbenchState
        kind={query.error ? "error" : "loading"}
        title={query.error ? "Document unavailable" : "Loading document…"}
      />
    );
  if (!shown && raw === undefined)
    return <WorkbenchAction label="Inspect original bytes" onClick={() => props.onOpenArtifactEvidence(artifact.id)} />;
  const content = shown ? (
    <RevisionEditor
      {...props}
      artifact={shown.artifact}
      content={shown.content}
      onDirtyChange={(value) => {
        dirty.current = value;
        props.onDirtyChange(value);
      }}
      readOnly={
        props.readOnly ||
        !materialState ||
        ["HISTORICAL", "SIGNED_LOCKED"].includes(materialState.tag) ||
        !artifactDirectEditIsAllowed(workItem, artifact)
      }
      unavailable={query.isError || !revision}
    />
  ) : (
    <WorkbenchProse>{raw ?? ""}</WorkbenchProse>
  );
  return (
    <div className="order-document-material" data-testid="lifecycle-document-material">
      <WorkbenchDocument
        title={lifecycleArtifactLabel(artifact.role) + " document"}
        description={props.authoringBlockedReason}
        status={
          materialState ? (
            <span data-testid="document-maturity">{materialPresentationStateLabel(materialState)}</span>
          ) : null
        }
        omitHeader={props.embeddedReadOnly}
        content={content}
      />
    </div>
  );
};
export const ReadOnlyLifecycleDocumentMaterial = (props: Omit<MaterialProps, "onDirtyChange">) => (
  <LifecycleDocumentMaterial {...props} readOnly onDirtyChange={() => {}} />
);

import { DocumentChangeView } from "./DocumentChangeView.tsx";
export const ProposalContent = ({
  proposal,
  workItem,
  base,
}: {
  proposal: import("../../src/core/contracts.ts").ArtifactProposalCreatedContent;
  workItem: WorkItem;
  base?: string | null;
}) => {
  const target = proposal.target;
  const id = target.kind === "LIFECYCLE" ? target.candidateRevisionId : null;
  const query = useQuery({
    queryKey: workbenchQueryKeys.artifactContent(id),
    enabled: id !== null,
    queryFn: () => api.readArtifactContent(id!),
  });
  if (target.kind === "PROJECT")
    return base === undefined ? (
      <WorkbenchProse>{target.content}</WorkbenchProse>
    ) : (
      <DocumentChangeView content={target.content} base={base} />
    );
  if (!query.data)
    return (
      <WorkbenchState
        kind={query.isError ? "error" : "loading"}
        title={query.isError ? "Proposal unavailable" : "Loading proposal…"}
      />
    );
  const role = proposal.role;
  if (role === "GOVERNANCE" || role === "PROJECT_MANIFEST" || role === "VERIFICATION_MATERIAL") return null;
  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(query.data);
    return (
      <>
        <RevisionProse content={decodeLifecycleContent(role, workItem.schemaId, raw)} />
        {base !== undefined ? (
          <details>
            <summary>Exact revision changes</summary>
            <DocumentChangeView content={raw} base={base} />
          </details>
        ) : null}
      </>
    );
  } catch {
    return <WorkbenchState kind="error" title="Proposal content is invalid" />;
  }
};
