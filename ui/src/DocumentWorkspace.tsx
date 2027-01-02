import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { canonicalJson } from "../../src/core/canonical.ts";
import type {
  ArtifactRef,
  ExpectedHashWriteResult,
  LifecycleArtifactRef,
  Sha256,
  WorkItem,
} from "../../src/core/contracts.ts";
import { artifactDirectEditIsAllowed } from "../../src/core/lifecycle.ts";
import { decodeLifecycleContent, type LifecycleContent } from "../../src/core/lifecycle-content.ts";
import {
  changeRequirementAuthority,
  editLifecycleMarkdown,
  lifecycleMarkdown,
} from "../../src/core/lifecycle-document.ts";
import { workItemKindForSchema } from "../../src/core/work-item-source.ts";
import type { SettledStageWriteFence } from "../../src/core/stage-admission.ts";
import type { MaterialPresentationState } from "../../src/core/workflow-observation.ts";
import * as api from "./http.ts";
import { MarkdownEditor } from "./MarkdownEditor.tsx";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchProse } from "./primitives/WorkbenchDialogue.tsx";
import { WorkbenchDocument } from "./primitives/WorkbenchDocument.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { WorkbenchTaskPanel } from "./primitives/WorkbenchTaskPanel.tsx";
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

export const RevisionProse = ({ content }: { content: LifecycleContent }) => (
  <WorkbenchProse>{lifecycleMarkdown(content)}</WorkbenchProse>
);

const RequirementChange = ({
  content,
  disabled,
  onApply,
}: {
  content: LifecycleContent;
  disabled: boolean;
  onApply: (value: LifecycleContent) => void;
}) => {
  const [draft, setDraft] = useState<LifecycleContent | null>(null);
  const { body } = draft ?? content;
  if (!("requirements" in body)) return null;
  const linked = body.requirements.filter((row) => row.disposition.kind !== "LOCAL");
  if (linked.length === 0) return null;
  return (
    <>
      <WorkbenchAction label="Change requirement" disabled={disabled} onClick={() => setDraft(content)} />
      {draft && (
        <WorkbenchTaskPanel
          open
          title="Change requirement"
          description="Choose how the work uses each linked project requirement. To change the link itself, request a revision in the conversation."
          onOpenChange={(open) => {
            if (!open) setDraft(null);
          }}
          body={linked.map(({ id, statement, disposition }) => (
            <RadioList
              key={id}
              label={statement}
              value={disposition.kind}
              onChange={(kind) => {
                if ((kind === "REFERENCE" || kind === "DELTA") && "authorityRef" in disposition)
                  setDraft(changeRequirementAuthority(draft, id, kind, disposition.authorityRef));
              }}
            >
              <RadioListItem value="REFERENCE" label="Use the existing project requirement" />
              <RadioListItem value="DELTA" label="Change the project requirement" />
            </RadioList>
          ))}
          footer={
            <>
              <WorkbenchAction label="Cancel" onClick={() => setDraft(null)} />
              <WorkbenchAction
                label="Apply"
                tone="primary"
                disabled={disabled || canonicalJson(content) === canonicalJson(draft)}
                onClick={() => {
                  onApply(draft);
                  setDraft(null);
                }}
              />
            </>
          }
        />
      )}
    </>
  );
};

const RevisionEditor = (
  props: DocumentProps & { artifact: LifecycleArtifactRef; content: LifecycleContent; unavailable?: boolean },
) => {
  const { artifact, content, workItem, readOnly, onDirtyChange, onMutationError } = props;
  const client = useQueryClient();
  const [dirty, setDirty] = useState(false);
  const [draft, setDraft] = useState<LifecycleContent | null>(null);
  const base = useRef(artifact.id);
  const disabled = Boolean(props.mutationsDisabled || props.authoringLocked || props.unavailable);
  const source = artifact.role === "SOURCE";
  const original = lifecycleMarkdown(draft ?? content);
  const fence = props.settledWriteFence;
  const discardKey = fence?.discardProposalEventId ? canonicalJson([artifact.id, fence]) : null;
  useEffect(() => {
    if (!dirty) base.current = artifact.id;
  }, [dirty, artifact.id]);

  return (
    <MarkdownEditor
      sourceLabel={source ? "WorkItem source" : lifecycleArtifactLabel(artifact.role) + " document"}
      sha256={artifact.sha256}
      markdown={draft ? lifecycleMarkdown(content) : original}
      draftMarkdown={draft ? original : undefined}
      readOnly={!!readOnly}
      saveDisabled={disabled}
      discardKey={discardKey}
      externalConflict={dirty && base.current !== artifact.id}
      currentReadbackUnavailable={props.unavailable}
      pendingSave={props.pendingSave}
      mutationRefreshPending={props.mutationRefreshPending}
      saveConsequence={
        source && workItem.stage === "IDEA"
          ? undefined
          : "Saving keeps the current step and marks affected later work for review. Earlier versions remain available." +
            (artifact.role === "PLAN" ? " Request changes to task relationships in the conversation." : "")
      }
      toolbarAccessory={
        artifact.role === "R2" && !readOnly ? (
          <RequirementChange key={artifact.id} content={content} disabled={disabled || dirty} onApply={setDraft} />
        ) : undefined
      }
      onDirtyChange={(value) => {
        setDirty(value);
        if (!value) setDraft(null);
        onDirtyChange(value);
      }}
      onSave={async (expected, value) => {
        if (expected !== artifact.sha256 || base.current !== artifact.id)
          return { tag: "STALE", currentSha256: artifact.sha256 };
        const parsed = editLifecycleMarkdown(draft ?? content, original, value);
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
        let accepted: LifecycleArtifactRef | undefined;
        try {
          accepted =
            "schemaId" in parsed
              ? await api.saveWorkItemSource(workItem.id, { ...command, content: parsed })
              : await api.saveArtifactContent(artifact.id, { ...command, content: parsed });
        } catch (error) {
          if (api.isOrderHttpRequestFailure(error) && error.status < 500) {
            await invalidateWorkbenchMutation(client, workItem.id);
            onMutationError?.(error, true);
            throw error;
          }
        }
        // A lost response can follow a committed revision. Recheck the exact
        // submitted content without ever replaying the write or its consent.
        const observe = async (): Promise<ExpectedHashWriteResult | null> => {
          let selected: ArtifactRef | undefined;
          let raw: string;
          try {
            selected = source
              ? (await api.getWorkItemSource(workItem.id)).artifactRef
              : (await api.listLifecycleArtifacts(workItem.id)).find((ref) => ref.role === artifact.role);
            if (!selected || selected.workItemId !== workItem.id) return null;
            raw = new TextDecoder("utf-8", { fatal: true }).decode(await api.readArtifactContent(selected.id));
            await invalidateWorkbenchMutation(client, workItem.id);
          } catch {
            return null;
          }
          if (selected.id === artifact.id && !accepted)
            throw new Error("The saved document is unchanged. Your draft is retained. Retry Save when ready.");
          if (
            (accepted &&
              (accepted.id !== selected.id ||
                accepted.role !== artifact.role ||
                accepted.workItemId !== workItem.id)) ||
            raw !== canonicalJson(parsed)
          )
            return { tag: "STALE", currentSha256: selected.sha256 };
          base.current = selected.id;
          return { tag: "UPDATED", sha256: selected.sha256 };
        };
        return (await observe()) ?? { tag: "PENDING", observe };
      }}
    />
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
  const kind = workItemKindForSchema(current.content.schemaId);
  const readOnly = props.readOnly || ["EXECUTION", "AWAITING_ACCEPTANCE", "COMPLETE"].includes(workItem.stage);
  const unavailable = sourceQuery.isError || current.artifactRef.id !== workItem.sourceRevisionId;
  return (
    <div className="order-document-material" data-testid="source-document-material">
      <WorkbenchDocument
        title="Work request"
        description={props.authoringBlockedReason}
        status={readOnly ? <WorkbenchStatus tone="neutral" label="Read-only" /> : undefined}
        details={{
          label: "Work request context",
          content: (
            <WorkbenchFacts
              label="Work request context"
              items={[
                { id: "kind", label: "Work type", value: kind.charAt(0) + kind.slice(1).toLowerCase() },
                { id: "project", label: "Project", value: current.content.projectId },
                { id: "concerns", label: "Concerns", value: current.content.concernIds.join(", ") || "—" },
              ]}
            />
          ),
        }}
        content={
          <>
            {unavailable && (
              <WorkbenchNotice
                tone="warning"
                title="The latest work request is unavailable"
                description="Your current document remains open while Order checks for updates."
              />
            )}
            <RevisionEditor
              key={workItem.id}
              {...props}
              artifact={current.artifactRef}
              content={current.content}
              unavailable={unavailable}
              readOnly={readOnly}
            />
          </>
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
  const readOnly =
    props.readOnly ||
    !materialState ||
    ["DRAFT", "HISTORICAL", "SIGNED_LOCKED"].includes(materialState.tag) ||
    !artifactDirectEditIsAllowed(workItem, artifact);
  const content = shown ? (
    <RevisionEditor
      key={workItem.id + shown.artifact.role}
      {...props}
      artifact={shown.artifact}
      content={shown.content}
      onDirtyChange={(value) => {
        dirty.current = value;
        props.onDirtyChange(value);
      }}
      readOnly={readOnly}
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
          <>
            {materialState && (
              <span data-testid="document-maturity">
                <WorkbenchStatus
                  tone={
                    materialState.tag === "CURRENT"
                      ? "success"
                      : materialState.tag === "STALE" || materialState.tag === "UPDATED_VALIDATION_REQUIRED"
                        ? "warning"
                        : "neutral"
                  }
                  label={materialPresentationStateLabel(materialState)}
                />
              </span>
            )}
            {readOnly && <WorkbenchStatus tone="neutral" label="Read-only" />}
          </>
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
    const proposed = decodeLifecycleContent(role, workItem.schemaId, raw);
    if (base === undefined) return <RevisionProse content={proposed} />;
    let original: string | null = null;
    if (base !== null) {
      try {
        original = lifecycleMarkdown(decodeLifecycleContent(role, workItem.schemaId, base));
      } catch {
        return <RevisionProse content={proposed} />;
      }
    }
    return <DocumentChangeView content={lifecycleMarkdown(proposed)} base={original} />;
  } catch {
    return <WorkbenchState kind="error" title="Proposal content is invalid" />;
  }
};
