import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ArtifactRef,
  MarkdownTextSchema,
  type Sha256,
  type WorkItem,
  type WorkItemSchemaCatalogEntry,
  type WorkItemSourceDiagnostic,
} from "../../src/core/contracts.ts";
import { admitSignedTaskBlockForSchema, parseSignedTaskBlockFromPlan } from "../../src/core/execution.ts";
import { artifactDirectEditIsAllowed, artifactReturnOwner } from "../../src/core/lifecycle.ts";
import {
  type SettledStageWriteFence,
  stageSaveSettlementRequestId,
  unresolvedStageSaveRequest,
} from "../../src/core/stage-admission";
import { recomposeWorkItemSourceBody } from "../../src/core/work-item-source.ts";
import type { MaterialPresentationState } from "../../src/core/workflow-observation";
import {
  DocumentationGitAction,
  DocumentationGitFeedback,
  DocumentationGitReview,
  documentationGitTone,
  errorText,
  repositoryPathForGit,
  useDocumentationGitProjection,
} from "./documentation-git.tsx";
import type { useWorkItemCoreObservation } from "./useWorkItemObservation.ts";
import * as api from "./http.ts";
import type { SubmittedSaveIdentity } from "./useWorkItemCommands.ts";
import { MarkdownEditor } from "./MarkdownEditor.tsx";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchDocument } from "./primitives/WorkbenchDocument.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus, type WorkbenchStatusTone } from "./primitives/WorkbenchStatus.tsx";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";
import {
  lifecycleArtifactLabel,
  materialPresentationStateLabel,
  workflowPresentation,
} from "./workbench-presentation.ts";

// The accepted-save toast is document-local and out of flow: its anchor and
// overlay positions use inline geometry so the source body never shifts when
// the toast appears or disappears. Visual styling reuses existing status/theme
// classes through WorkbenchStatus; no notification framework or theme.css edit.
const SOURCE_SAVE_TOAST_ANCHOR_STYLE = { position: "relative" } as const;
const SOURCE_SAVE_TOAST_STYLE = {
  position: "absolute",
  insetBlockStart: 0,
  insetInlineEnd: 0,
  padding: "var(--spacing-2) var(--spacing-4)",
  pointerEvents: "none",
  zIndex: 1,
} as const;

const materialMaturityTone = (state: MaterialPresentationState): WorkbenchStatusTone => {
  switch (state.tag) {
    case "CURRENT":
      return "success";
    case "STALE":
    case "UPDATED_VALIDATION_REQUIRED":
      return "warning";
    case "DRAFT":
    case "HISTORICAL":
    case "SIGNED_LOCKED":
      return "neutral";
  }
};

const DocumentMaturity = ({ state }: Readonly<{ state: MaterialPresentationState }>) => (
  <span data-testid="document-maturity">
    <WorkbenchStatus tone={materialMaturityTone(state)} label={materialPresentationStateLabel(state)} />
  </span>
);

const decodeCanonicalMarkdown = (bytes: Uint8Array): string | null => {
  try {
    const parsed = MarkdownTextSchema.safeParse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

// Read directly after the response. An unrelated cache update is only a retry
// opportunity and cannot stand in for reading this request's target.
const readSaveTarget = async (submitted: SubmittedSaveIdentity, rejected: boolean) => {
  const current = await api.readReconciledWorkItem(
    submitted.projectId,
    submitted.workItemId,
    submitted.sourcePath,
    submitted.repositoryRoot,
  );
  if (current === null) return null;
  const fence = submitted.writeFence;
  let completedPostimage: Sha256 | null = null;
  if (fence !== null) {
    const events = await api.listRunEvents(fence.expectedRunId, 0);
    if (unresolvedStageSaveRequest(events) !== null || (events.at(-1)?.sequence ?? 0) < fence.expectedRunEventSequence)
      return null;
    const request = events.find((event) => event.sequence === fence.expectedRunEventSequence + 1);
    if (!rejected && request?.event.tag === "STAGE_SAVE_REQUESTED") {
      const save = request.event;
      if (
        request.runId !== fence.expectedRunId ||
        save.expectedRunId !== fence.expectedRunId ||
        save.expectedRunEventSequence !== fence.expectedRunEventSequence ||
        save.owningStage !== fence.expectedStage ||
        save.discardProposalEventId !== fence.discardProposalEventId ||
        save.baseSha256 !== submitted.baseSha256 ||
        (save.target.tag === "SOURCE" ? null : save.target.artifactRefId) !== submitted.target.artifactId
      )
        return null;
      const terminal = events.find((event) => stageSaveSettlementRequestId(event.event) === request.id);
      if (terminal === undefined) return null;
      if (terminal.event.tag === "STAGE_SAVE_COMPLETED") completedPostimage = save.postimageSha256;
    }
  }
  let digest = current.sourceSha256;
  if (submitted.target.artifactId !== null) {
    const matches = (await api.listLifecycleArtifacts(current.id)).filter(
      (item) =>
        item.workItemId === current.id &&
        item.role === submitted.target.role &&
        item.repositoryPath === submitted.target.path,
    );
    if (matches.length !== 1 || matches[0] === undefined) return null;
    digest = matches[0].sha256;
  }
  // A lost response can converge on the submitted bytes. A fenced Save also
  // needs its own completion receipt. Aborted requests never establish success.
  if (rejected || (fence !== null && completedPostimage === null)) return { digest, recovered: false };
  if (completedPostimage !== null && completedPostimage !== digest) return null;
  let text = submitted.markdown;
  if (submitted.sourceMarkdown !== null) {
    try {
      text = recomposeWorkItemSourceBody(submitted.sourceMarkdown, submitted.markdown);
    } catch {
      // An invalid body cannot have been admitted even when transport failed.
      return { digest, recovered: false };
    }
  }
  const hash = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const postimage = `sha256:${[...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  return { digest, recovered: digest === postimage && (fence === null || completedPostimage === postimage) };
};

const useSettledSaveFailureReport = (
  queryClient: QueryClient,
  workItem: WorkItem,
  onMutationError: ((error: unknown, settled?: boolean, submission?: SubmittedSaveIdentity) => void) | undefined,
  onCustody: ((diagnostic: WorkItemSourceDiagnostic) => void) | undefined,
  reconciled: WorkItemSourceDiagnostic | null,
  pendingSave: boolean,
) => {
  const [pending, setPending] = useState<{ submission: SubmittedSaveIdentity; error: unknown } | null>(null);
  const [recoveredSha, setRecoveredSha] = useState<Sha256 | null>(null);
  const report = useRef(onMutationError);
  report.current = onMutationError;
  const active = useRef<SubmittedSaveIdentity | null>(null);
  useEffect(() => {
    if (pending === null || pendingSave) return;
    const { submission, error } = pending;
    const diagnostic = api.sourceSettlementDiagnostic(error);
    // §32.3 excludes custody diagnostics from scan results. Require the
    // explicit recovery of this exact direct response, even if bytes match.
    if (diagnostic !== null && diagnostic !== reconciled) return;
    if (
      workItem.id !== submission.workItemId ||
      workItem.projectId !== submission.projectId ||
      workItem.sourcePath !== submission.sourcePath ||
      workItem.repositoryRoot !== submission.repositoryRoot
    )
      return;
    let cancelled = false;
    let reading = false;
    const flush = async (): Promise<void> => {
      if (reading || cancelled || active.current !== submission) return;
      reading = true;
      try {
        const result = await readSaveTarget(submission, diagnostic === null && api.isOrderHttpRequestFailure(error));
        if (cancelled || active.current !== submission || result === null) return;
        active.current = null;
        setPending(null);
        if (diagnostic !== null || result.recovered) setRecoveredSha(result.digest);
        else report.current?.(error, true, submission);
      } catch {
        // Unavailable canonical readback keeps the buffer and classification.
      } finally {
        reading = false;
      }
    };
    void flush();
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "success") void flush();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [
    pending,
    pendingSave,
    queryClient,
    reconciled,
    workItem.id,
    workItem.projectId,
    workItem.repositoryRoot,
    workItem.sourcePath,
  ]);

  const begin = (submission: SubmittedSaveIdentity | null): void => {
    active.current = submission;
    setPending(null);
    setRecoveredSha(null);
  };
  const failed = (error: unknown, submission: SubmittedSaveIdentity): void => {
    if (active.current !== submission) return;
    setPending({ submission, error });
    const diagnostic = api.sourceSettlementDiagnostic(error);
    if (
      diagnostic !== null &&
      diagnostic.projectId === submission.projectId &&
      diagnostic.workItemId === submission.workItemId &&
      diagnostic.path === submission.sourcePath
    )
      onCustody?.(diagnostic);
  };
  return { begin, failed, recoveredSha, awaitingReadback: pending !== null };
};

const humanKindLabel = (kind: WorkItemSchemaCatalogEntry["kind"]): string =>
  kind.charAt(0) + kind.slice(1).toLowerCase();

export const SourceDocumentMaterial = ({
  workItem,
  sourceQuery,
  readOnly = false,
  settledWriteFence = null,
  mutationsDisabled = false,
  authoringLocked = false,
  authoringBlockedReason,
  onDirtyChange,
  onContextDocumentChange,
  onMutationError,
  onCustody,
  reconciled = null,
  pendingSave = false,
  mutationRefreshPending = false,
}: Readonly<{
  workItem: WorkItem;
  sourceQuery: ReturnType<typeof useWorkItemCoreObservation>["sourceQuery"];
  readOnly?: boolean;
  settledWriteFence?: SettledStageWriteFence | null;
  mutationsDisabled?: boolean;
  authoringLocked?: boolean;
  authoringBlockedReason?: string;
  onDirtyChange: (dirty: boolean) => void;
  onContextDocumentChange: (path: string | null, sha256: Sha256 | null, artifactId?: ArtifactRef["id"] | null) => void;
  onCustody?: (diagnostic: WorkItemSourceDiagnostic) => void;
  reconciled?: WorkItemSourceDiagnostic | null;
  onMutationError?: (error: unknown, settled?: boolean, submission?: SubmittedSaveIdentity) => void;
  /** Observation owner supplies custody/refresh state so a failed read is not shown as terminal mid-write. */
  pendingSave?: boolean;
  mutationRefreshPending?: boolean;
}>) => {
  const queryClient = useQueryClient();
  const save = useSettledSaveFailureReport(queryClient, workItem, onMutationError, onCustody, reconciled, pendingSave);
  const [dirty, setDirty] = useState(false);
  const [acceptedSave, setAcceptedSave] = useState(false);
  const acceptedSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAcceptedSaveToast = useCallback((): void => {
    if (acceptedSaveTimer.current !== null) {
      clearTimeout(acceptedSaveTimer.current);
      acceptedSaveTimer.current = null;
    }
    setAcceptedSave(false);
  }, []);

  const showAcceptedSaveToast = useCallback((): void => {
    clearAcceptedSaveToast();
    setAcceptedSave(true);
    acceptedSaveTimer.current = setTimeout(() => {
      acceptedSaveTimer.current = null;
      setAcceptedSave(false);
    }, 4000);
  }, [clearAcceptedSaveToast]);

  // Navigation clears prior success feedback so it is never shown against unrelated material.
  useEffect(() => {
    clearAcceptedSaveToast();
  }, [workItem.id, clearAcceptedSaveToast]);

  useEffect(
    () => () => {
      if (acceptedSaveTimer.current !== null) clearTimeout(acceptedSaveTimer.current);
    },
    [],
  );

  const git = useDocumentationGitProjection(workItem, dirty, repositoryPathForGit(workItem, null));
  const schemasQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemSchemas,
    queryFn: api.listWorkItemSchemas,
  });
  const selectedRepositoryPath = sourceQuery.data?.path ?? workItem.sourcePath;
  // A failed observation is a status, not a final outcome, while an admitted
  // write or custody reconciliation is still in flight. Defer the terminal
  // error surface until the re-read settles (P3 presents admitted facts only).
  const writeUnsettled = pendingSave || mutationRefreshPending || sourceQuery.isFetching;
  useEffect(() => {
    onContextDocumentChange(selectedRepositoryPath, sourceQuery.data?.sha256 ?? null);
  }, [sourceQuery.data?.sha256, onContextDocumentChange, selectedRepositoryPath]);

  if (sourceQuery.isPending) {
    return (
      <div className="order-document-material" data-testid="source-document-material">
        <WorkbenchState kind="loading" title="Loading work request…" />
      </div>
    );
  }

  if (sourceQuery.data === undefined) {
    if (writeUnsettled) {
      return (
        <div className="order-document-material" data-testid="source-document-material">
          <WorkbenchState kind="loading" title="Refreshing Work request…" />
        </div>
      );
    }
    return (
      <div className="order-document-material" data-testid="source-document-material">
        <WorkbenchState
          kind="error"
          title="Work request unavailable"
          description={`${selectedRepositoryPath}: ${errorText(sourceQuery.error)}`}
        />
      </div>
    );
  }

  const source = sourceQuery.data;
  const sourceSchema = schemasQuery.data?.find((schema) => schema.schemaId === source.metadata.schemaId);
  const sourceReadOnly =
    readOnly ||
    authoringLocked ||
    sourceQuery.isError ||
    sourceSchema === undefined ||
    workItem.stage === "EXECUTION" ||
    workItem.stage === "AWAITING_ACCEPTANCE" ||
    workItem.stage === "COMPLETE";

  // The merged toolbar owns identity; source Git controls stay beside the
  // Markdown controls instead of creating another persistent header.
  return (
    <div
      className="order-document-material"
      data-testid="source-document-material"
      style={SOURCE_SAVE_TOAST_ANCHOR_STYLE}
    >
      <WorkbenchDocument
        title="Work request"
        omitHeader
        details={{
          label: "Work request context",
          content: (
            <WorkbenchFacts
              label="Work request context"
              items={[
                ...(sourceReadOnly ? [{ id: "access", label: "Access", value: "Read-only" }] : []),
                {
                  id: "work-type",
                  label: "Work type",
                  value: sourceSchema === undefined ? source.metadata.schemaId : humanKindLabel(sourceSchema.kind),
                },
                {
                  id: "project",
                  label: "Project",
                  value: source.metadata.projectId,
                },
                {
                  id: "concerns",
                  label: "Concerns",
                  value: source.metadata.concernIds.length === 0 ? "—" : source.metadata.concernIds.join(", "),
                },
                {
                  id: "repository-path",
                  label: "Repository path",
                  value: source.path,
                },
                {
                  id: "workitem-documents",
                  label: "WorkItem documents",
                  value: git.workItemDirectory,
                },
              ]}
            />
          ),
        }}
        content={
          <>
            {sourceQuery.isError && !writeUnsettled ? (
              <WorkbenchNotice
                tone="warning"
                title="Current Work request read unavailable"
                description={errorText(sourceQuery.error)}
              />
            ) : null}
            {schemasQuery.isError || (schemasQuery.isSuccess && sourceSchema === undefined) ? (
              <WorkbenchNotice
                tone="warning"
                title="Work request schema unavailable"
                description={errorText(
                  schemasQuery.error ?? `Schema ${source.metadata.schemaId} is not in the catalog`,
                )}
              />
            ) : null}
            <MarkdownEditor
              key={`source-${workItem.id}`}
              sourceLabel="WorkItem source"
              sha256={source.sha256}
              markdown={source.bodyMarkdown}
              readOnly={sourceReadOnly}
              toolbarAccessory={
                sourceReadOnly ? undefined : (
                  <DocumentationGitAction dirty={dirty} projection={git} mutationsDisabled={mutationsDisabled} />
                )
              }
              saveDisabled={save.awaitingReadback || mutationsDisabled || sourceQuery.isError}
              currentReadbackUnavailable={sourceQuery.isError}
              pendingSave={pendingSave || save.awaitingReadback}
              recoveredSha={save.recoveredSha}
              onDiscardExternal={() => save.begin(null)}
              mutationRefreshPending={mutationRefreshPending}
              saveConsequence={
                workItem.stage === "IDEA"
                  ? undefined
                  : "Saving a changed Work request keeps the selected phase and invalidates affected downstream conformance. Prior material remains available for inspection."
              }
              onDirtyChange={(value) => {
                setDirty(value);
                onDirtyChange(value);
              }}
              onSave={async (expectedSha256, value) => {
                // A new save supersedes any prior success feedback immediately;
                // stale/conflict/blocker/error material stays in its own owner.
                clearAcceptedSaveToast();
                // Freeze the exact submitted request before any await: a
                // classified failure must be fenced against this request, not
                // against the workItem current when the error is reported.
                const submitted: SubmittedSaveIdentity = {
                  projectId: workItem.projectId,
                  workItemId: workItem.id,
                  repositoryRoot: workItem.repositoryRoot,
                  target: { role: "SOURCE", path: workItem.sourcePath, artifactId: null },
                  baseSha256: expectedSha256,
                  markdown: value,
                  sourceMarkdown: source.markdown,
                  writeFence: settledWriteFence,
                  sourcePath: workItem.sourcePath,
                };
                // A new request supersedes any classification still awaiting
                // its own readback; it must never be flushed against this one.
                save.begin(submitted);
                let failed = false;
                let failure: unknown;
                try {
                  const result =
                    settledWriteFence === null
                      ? await api.saveWorkItemSourceBody(workItem.id, {
                          expectedSha256,
                          bodyMarkdown: value,
                        })
                      : await api.saveWorkItemSourceBody(workItem.id, {
                          expectedSha256,
                          bodyMarkdown: value,
                          ...settledWriteFence,
                        });
                  if (result.tag === "UPDATED") showAcceptedSaveToast();
                  return result;
                } catch (error) {
                  failed = true;
                  failure = error;
                } finally {
                  // Invalidation only refreshes; it is never a settlement
                  // oracle. Dispatch a classified failure only once the exact
                  // submitted write is observed in the canonical readback
                  // (§10/§34.5); otherwise retain it for a later observation.
                  await invalidateWorkbenchMutation(queryClient, workItem.id);
                  if (failed) save.failed(failure, submitted);
                }
                throw failure;
              }}
            />
            {sourceReadOnly ? null : <DocumentationGitFeedback projection={git} />}
            {!readOnly && mutationsDisabled ? (
              <WorkbenchNotice
                tone="info"
                title="Document authoring is unavailable"
                description={
                  authoringBlockedReason ??
                  "Document authoring is unavailable while the current workflow state is reconciled."
                }
              />
            ) : null}
          </>
        }
      />
      {sourceReadOnly ? null : <DocumentationGitReview projection={git} />}
      <div role="status" aria-live="polite" style={SOURCE_SAVE_TOAST_STYLE}>
        {acceptedSave ? <WorkbenchStatus tone="success" label="Work request saved" /> : null}
      </div>
    </div>
  );
};

export const LifecycleDocumentMaterial = ({
  workItem,
  artifact,
  materialState,
  settledWriteFence = null,
  readOnly = false,
  mutationsDisabled = false,
  authoringBlockedReason,
  onDirtyChange,
  onOpenArtifactEvidence,
  onContextDocumentChange,
  onMutationError,
  onCustody,
  reconciled = null,
  embeddedReadOnly = false,
  pendingSave = false,
  mutationRefreshPending = false,
}: Readonly<{
  workItem: WorkItem;
  artifact: ArtifactRef;
  materialState: MaterialPresentationState | null;
  settledWriteFence?: SettledStageWriteFence | null;
  readOnly?: boolean;
  mutationsDisabled?: boolean;
  authoringBlockedReason?: string;
  embeddedReadOnly?: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onOpenArtifactEvidence: (artifactId: ArtifactRef["id"]) => void;
  onContextDocumentChange: (path: string | null, sha256: Sha256 | null, artifactId?: ArtifactRef["id"] | null) => void;
  onCustody?: (diagnostic: WorkItemSourceDiagnostic) => void;
  reconciled?: WorkItemSourceDiagnostic | null;
  onMutationError?: (error: unknown, settled?: boolean, submission?: SubmittedSaveIdentity) => void;
  /** Observation owner supplies custody/refresh state so a failed read is not shown as terminal mid-write. */
  pendingSave?: boolean;
  mutationRefreshPending?: boolean;
}>) => {
  const queryClient = useQueryClient();
  const save = useSettledSaveFailureReport(queryClient, workItem, onMutationError, onCustody, reconciled, pendingSave);
  const [dirty, setDirty] = useState(false);

  const contentQuery = useQuery({
    queryKey: workbenchQueryKeys.artifactContent(artifact.id),
    queryFn: () => api.readArtifactContent(artifact.id),
  });
  // Retain only the last successfully observed exact artifact and its bytes,
  // never relabel those bytes with a newly selected ArtifactRef or hash.
  const retainedDocument = useRef<Readonly<{ artifact: ArtifactRef; bytes: Uint8Array }> | null>(null);
  const retained = retainedDocument.current;
  const sameDocumentOwner =
    retained === null ||
    (artifact.workItemId === retained.artifact.workItemId &&
      artifact.repositoryPath === retained.artifact.repositoryPath &&
      artifact.role === retained.artifact.role);
  const currentDocument =
    contentQuery.isSuccess && (!dirty || sameDocumentOwner) ? { artifact, bytes: contentQuery.data } : null;
  useEffect(() => {
    if (currentDocument !== null) retainedDocument.current = currentDocument;
  }, [artifact, contentQuery.data, contentQuery.isSuccess, dirty, sameDocumentOwner]);
  const retainingDirtyDocument =
    dirty && currentDocument === null && retained !== null && retained.artifact.workItemId === workItem.id;
  const document = currentDocument ?? (retainingDirtyDocument ? retained : null);
  const selectedArtifact = document?.artifact ?? artifact;
  const selectedRepositoryPath = selectedArtifact?.repositoryPath ?? null;
  const git = useDocumentationGitProjection(workItem, dirty, repositoryPathForGit(workItem, selectedRepositoryPath));

  useEffect(() => {
    onContextDocumentChange(
      selectedArtifact?.repositoryPath ?? null,
      selectedArtifact?.sha256 ?? null,
      selectedArtifact?.id ?? null,
    );
  }, [onContextDocumentChange, selectedArtifact?.id, selectedArtifact?.repositoryPath, selectedArtifact?.sha256]);

  if (document === null && contentQuery.isPending) {
    return (
      <div className="order-document-material" data-testid="lifecycle-document-material">
        <WorkbenchState kind="loading" title="Loading lifecycle document…" />
      </div>
    );
  }

  if (document === null && contentQuery.isError) {
    // Defer the terminal error until an in-flight write/custody refresh settles.
    if (pendingSave || mutationRefreshPending || contentQuery.isFetching) {
      return (
        <div className="order-document-material" data-testid="lifecycle-document-material">
          <WorkbenchState kind="loading" title="Refreshing lifecycle document…" />
        </div>
      );
    }
    return (
      <div className="order-document-material" data-testid="lifecycle-document-material">
        <WorkbenchState
          kind="error"
          title="Lifecycle document unavailable"
          description={`Exact document ${artifact.id}: ${errorText(contentQuery.error)}`}
        />
      </div>
    );
  }

  if (document === null) {
    return (
      <div className="order-document-material" data-testid="lifecycle-document-material">
        <WorkbenchState kind="empty" title="Lifecycle document is no longer current" />
      </div>
    );
  }

  const contentBytes = document.bytes;
  const markdown = decodeCanonicalMarkdown(contentBytes);
  const planTasks =
    selectedArtifact.role === "PLAN"
      ? (() => {
          try {
            return {
              block: admitSignedTaskBlockForSchema(
                workItem.schemaId,
                parseSignedTaskBlockFromPlan(contentBytes),
                materialState?.tag === "SIGNED_LOCKED" ? "DELIVERY" : "REVIEW",
              ),
              error: null,
            };
          } catch (error) {
            return { block: null, error: errorText(error) };
          }
        })()
      : null;
  const artifactReadOnly =
    readOnly ||
    retainingDirtyDocument ||
    materialState === null ||
    materialState?.tag === "DRAFT" ||
    materialState?.tag === "HISTORICAL" ||
    materialState?.tag === "SIGNED_LOCKED" ||
    !artifactDirectEditIsAllowed(workItem, selectedArtifact);
  const title = `${lifecycleArtifactLabel(selectedArtifact.role)} document`;
  const description =
    embeddedReadOnly && artifactReadOnly
      ? "Read-only supporting governed document."
      : mutationsDisabled && !readOnly && authoringBlockedReason !== undefined
        ? authoringBlockedReason
        : artifactReadOnly
          ? "Read-only in the current lifecycle state."
          : "Canonical governed lifecycle document.";

  const gitStatus = artifactReadOnly ? (
    <WorkbenchStatus tone="neutral" label="Read-only" />
  ) : (
    <span data-testid="document-git-state">
      <WorkbenchStatus tone={documentationGitTone(dirty, git)} label={git.statusLabel} />
    </span>
  );

  const documentContent =
    markdown === null ? (
      <WorkbenchNotice
        tone="warning"
        title="Lifecycle document is not canonical editable Markdown"
        description={
          <span>
            The exact bytes remain inspection-only and will not be normalized or overwritten.
            <span className="order-inline-actions">
              <WorkbenchAction
                label="Inspect exact bytes"
                onClick={() => onOpenArtifactEvidence(selectedArtifact.id)}
              />
            </span>
          </span>
        }
      />
    ) : (
      <>
        <MarkdownEditor
          sourceLabel={title}
          sha256={selectedArtifact.sha256}
          markdown={markdown}
          readOnly={artifactReadOnly}
          saveDisabled={save.awaitingReadback || mutationsDisabled || retainingDirtyDocument}
          currentReadbackUnavailable={retainingDirtyDocument}
          pendingSave={pendingSave || save.awaitingReadback}
          recoveredSha={save.recoveredSha}
          onDiscardExternal={() => save.begin(null)}
          mutationRefreshPending={mutationRefreshPending}
          saveConsequence={
            "Saving a changed document returns workflow ownership to " +
            workflowPresentation(artifactReturnOwner(selectedArtifact)).label +
            " and invalidates affected downstream conformance. Prior material remains available for inspection."
          }
          onDirtyChange={(value) => {
            setDirty(value);
            onDirtyChange(value);
          }}
          onSave={async (expectedSha256, value) => {
            // Freeze the exact target material before any await: the failure
            // fence must use the submitted artifact identity, never a later
            // selection or the current workItem (§10/§34.5).
            const submitted: SubmittedSaveIdentity = {
              projectId: workItem.projectId,
              workItemId: workItem.id,
              repositoryRoot: workItem.repositoryRoot,
              target: {
                role: selectedArtifact.role,
                path: selectedArtifact.repositoryPath,
                artifactId: selectedArtifact.id,
              },
              baseSha256: expectedSha256,
              markdown: value,
              sourceMarkdown: null,
              writeFence: settledWriteFence,
              sourcePath: workItem.sourcePath,
            };
            // A new request supersedes any classification still awaiting its
            // own readback; it must never be flushed against this one.
            save.begin(submitted);
            let failed = false;
            let failure: unknown;
            try {
              return await api.saveArtifactContent(selectedArtifact.id, {
                expectedSha256,
                markdown: value,
                ...(settledWriteFence ?? {}),
              });
            } catch (error) {
              failed = true;
              failure = error;
            } finally {
              // Invalidation only refreshes; dispatch a classified failure
              // only once the exact submitted write is observed in the
              // canonical readback, otherwise retain it for a later observation.
              await invalidateWorkbenchMutation(queryClient, workItem.id);
              if (failed) save.failed(failure, submitted);
            }
            throw failure;
          }}
        />
        {artifactReadOnly ? null : <DocumentationGitFeedback projection={git} />}
      </>
    );

  return (
    <div className="order-document-material" data-testid="lifecycle-document-material">
      <WorkbenchDocument
        title={title}
        description={description}
        status={
          <>
            {materialState === null ? null : <DocumentMaturity state={materialState} />}
            {gitStatus}
          </>
        }
        action={
          artifactReadOnly ? undefined : (
            <DocumentationGitAction dirty={dirty} projection={git} mutationsDisabled={mutationsDisabled} />
          )
        }
        details={{
          label: "Document location",
          content: (
            <>
              <WorkbenchFacts
                label="Document location"
                items={[
                  {
                    id: "repository-path",
                    label:
                      selectedArtifact.orderSource === undefined ? "Repository path" : "Order source path (read-only)",
                    value: selectedArtifact.repositoryPath,
                  },
                  ...(selectedArtifact.orderSource === undefined
                    ? [
                        {
                          id: "workitem-documents",
                          label: "WorkItem documents",
                          value: git.workItemDirectory,
                        },
                      ]
                    : [
                        { id: "order-ref", label: "Order authority", value: selectedArtifact.orderSource.ref },
                        {
                          id: "order-version",
                          label: "Versioned owner",
                          value: selectedArtifact.orderSource.ownerVersion,
                        },
                        { id: "order-commit", label: "Order source commit", value: selectedArtifact.gitCommit },
                      ]),
                ]}
              />
              {planTasks === null ? null : planTasks.block === null ? (
                <WorkbenchState
                  kind="error"
                  title="PLAN task inspection unavailable"
                  description={planTasks.error ?? undefined}
                />
              ) : planTasks.block.tasks.length === 0 ? (
                <WorkbenchState kind="empty" title="No implementation tasks delegated" />
              ) : (
                <div data-testid="plan-task-inspection">
                  {planTasks.block.tasks.map((task) => (
                    <WorkbenchFacts
                      key={task.id}
                      label={`Task ${task.id}`}
                      items={[
                        { id: "objective", label: "Objective", value: task.objective, emphasis: "strong" },
                        { id: "dependencies", label: "Dependencies", value: task.dependsOn.join(", ") || "None" },
                        { id: "scope", label: "Scope", value: task.scope.join(", ") || "None" },
                        { id: "exclusions", label: "Exclusions", value: task.exclusions.join(", ") || "None" },
                        {
                          id: "forecast",
                          label: "Expected change surface (forecast)",
                          value: task.changeSurface.join(", ") || "None",
                        },
                        { id: "acceptance", label: "Acceptance", value: task.acceptanceRefs.join(", ") || "None" },
                        { id: "gates", label: "Gates", value: task.gateIds.join(", ") || "None" },
                        { id: "authority", label: "Authority", value: task.authorityRefs.join(", ") || "None" },
                        { id: "concerns", label: "Concerns", value: task.concernIds.join(", ") || "None" },
                      ]}
                    />
                  ))}
                </div>
              )}
            </>
          ),
        }}
        content={documentContent}
      />
      {artifactReadOnly ? null : <DocumentationGitReview projection={git} />}
    </div>
  );
};

export const ReadOnlyLifecycleDocumentMaterial = (
  props: Readonly<{
    workItem: WorkItem;
    artifact: ArtifactRef;
    materialState: MaterialPresentationState | null;
    onOpenArtifactEvidence: (artifactId: ArtifactRef["id"]) => void;
    onContextDocumentChange: (
      path: string | null,
      sha256: Sha256 | null,
      artifactId?: ArtifactRef["id"] | null,
    ) => void;
    embeddedReadOnly?: boolean;
  }>,
) => <LifecycleDocumentMaterial {...props} readOnly onDirtyChange={() => {}} />;
