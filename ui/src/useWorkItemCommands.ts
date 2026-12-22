import type { QueryClient } from "@tanstack/react-query";

import type {
  ArtifactRef,
  ProjectId,
  ReconcileWorkItemAuthority,
  ReconcileWorkItemSourcesCommand,
  ResumeWorkItem,
  RunEvent,
  Sha256,
  StartWorkItemRun,
  WorkItem,
  WorkItemId,
  WorkItemSourceDiagnostic,
} from "../../src/core/contracts.ts";
import type { SettledStageWriteFence } from "../../src/core/stage-admission";
import {
  InstallationReadinessBlockerSchema,
  ProjectProductiveReadinessBlockerSchema,
} from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";
import {
  installationReadinessBlockerText,
  readinessRecoveryDestination,
  sourceDiagnosticsForWorkItem,
} from "./workbench-presentation.ts";

export const workItemReadinessRecovery = (workItem: WorkItem, error: unknown) => {
  if (!api.isOrderHttpRequestFailure(error)) return null;
  const blocker = ProjectProductiveReadinessBlockerSchema.or(InstallationReadinessBlockerSchema).safeParse(
    error.orderError.code,
  );
  if (!blocker.success) return null;
  return {
    description: installationReadinessBlockerText(blocker.data),
    destination: readinessRecoveryDestination(blocker.data, {
      projectId: workItem.projectId,
      repositoryRoot: workItem.repositoryRoot,
    }),
  };
};

// Command helpers are ordinary closures over their explicitly supplied owner
// bindings. They deliberately call no React hooks: flattening them at the
// exact original position preserves the component's hook order and every
// mutation's pending/error/invalidation behavior.
export const createWorkItemRefreshCommand = ({
  queryClient,
  workItemId,
  setMutationRefreshPending,
}: Readonly<{
  queryClient: QueryClient;
  workItemId: WorkItem["id"];
  setMutationRefreshPending: (pending: boolean) => void;
}>) => {
  const refreshWorkbenchMutation = async (acceptedEvent?: RunEvent): Promise<void> => {
    setMutationRefreshPending(true);
    if (acceptedEvent !== undefined) {
      const eventKey = workbenchQueryKeys.runEvents(acceptedEvent.runId);
      queryClient.setQueryData<readonly RunEvent[]>(eventKey, (current = []) => {
        const byId = new Map([...current, acceptedEvent].map((event) => [event.id, event] as const));
        return [...byId.values()].sort(
          (left, right) => left.sequence - right.sequence || left.id.localeCompare(right.id),
        );
      });
    }
    try {
      await invalidateWorkbenchMutation(queryClient, workItemId);
    } finally {
      setMutationRefreshPending(false);
    }
  };
  const invalidate = async (): Promise<void> => {
    await refreshWorkbenchMutation();
  };
  return { refreshWorkbenchMutation, invalidate };
};

/**
 * Internal (non-wire) identity of one exact document-save submission, captured
 * by the submitting caller at submit time and retained through the readback.
 * It is never sent to or returned by the daemon; no request contract changes.
 *
 * The captured project/workItem, exact target material/role/path, base digest,
 * write fence and attempt id let the reporter fence a classified failure
 * against the request that actually produced it instead of against whatever
 * `workItem` happens to be current when the error is reported (the prior
 * tautological fence bound both sides from the same current workItem).
 *
 * `submittedAt` is the client clock at submit. The caller uses it to require a
 * canonical readback whose observation postdates this exact request; a cached
 * value retained from before the submit is not a readback for it.
 */
export type SubmittedSaveIdentity = Readonly<{
  projectId: ProjectId;
  workItemId: WorkItemId;
  repositoryRoot: WorkItem["repositoryRoot"];
  target: Readonly<{
    role: "SOURCE" | ArtifactRef["role"];
    path: string;
    artifactId: ArtifactRef["id"] | null;
  }>;
  baseSha256: Sha256;
  writeFence: SettledStageWriteFence | null;
  attemptId: number;
  submittedAt: number;
}>;

/**
 * Fence the whole captured submit-time identity, not just its project/WorkItem
 * pair. Every field that can be cross-checked against the current WorkItem is
 * checked, and the remaining captured fields must be well-formed so a partial
 * or foreign submission can never interpret a classified failure.
 */
const submittedIdentityFencesWorkItem = (submission: SubmittedSaveIdentity, workItem: WorkItem): boolean => {
  if (
    submission.projectId !== workItem.projectId ||
    submission.workItemId !== workItem.id ||
    submission.repositoryRoot !== workItem.repositoryRoot
  )
    return false;
  if (submission.target.role === "SOURCE") {
    if (submission.target.artifactId !== null || submission.target.path !== workItem.sourcePath) return false;
  } else if (submission.target.artifactId === null || submission.target.path.length === 0) {
    return false;
  }
  if (typeof submission.baseSha256 !== "string" || submission.baseSha256.length === 0) return false;
  if (!Number.isInteger(submission.attemptId) || submission.attemptId < 1) return false;
  if (!Number.isFinite(submission.submittedAt) || submission.submittedAt <= 0) return false;
  if (submission.writeFence !== null) {
    const fence = submission.writeFence;
    if (
      typeof fence.expectedStage !== "string" ||
      typeof fence.expectedRunId !== "string" ||
      fence.expectedRunId.length === 0 ||
      !Number.isInteger(fence.expectedRunEventSequence) ||
      fence.expectedRunEventSequence < 0 ||
      (fence.discardProposalEventId !== null && typeof fence.discardProposalEventId !== "string")
    )
      return false;
  }
  return true;
};

export const createWorkItemMutationReporter =
  ({
    workItem,
    selectedWorkItemUpdatedAt,
    observationVersion,
    mutationConflictObservation,
    mutationConflictWorkItemUpdatedAt,
    setSourceSettlement,
    setMutationConflict,
  }: Readonly<{
    workItem: WorkItem;
    selectedWorkItemUpdatedAt: number;
    observationVersion: string;
    mutationConflictObservation: { current: string | null };
    mutationConflictWorkItemUpdatedAt: { current: number | null };
    setSourceSettlement: (diagnostic: WorkItemSourceDiagnostic | null) => void;
    setMutationConflict: (conflict: boolean) => void;
  }>) =>
  /**
   * `settled` may be true only when a caller has proved the exact submitted
   * request's canonical readback — never from invalidation completion. It
   * defaults to false, so an unproved/unreported settlement (including a §34.5
   * SOURCE_SETTLEMENT_REQUIRED, which is PENDING custody) is never interpreted
   * into workflow-authority state by P3.
   *
   * `submission` is the caller-captured submit-time identity. When supplied it
   * fences the interpretation against the exact request; when absent (the
   * non-document mutation configs) the diagnostic is matched against the
   * current WorkItem as before. The reporter never decides settlement itself.
   */
  (error: unknown, settled = false, submission?: SubmittedSaveIdentity): void => {
    // An unproved readback is never interpreted into workflow-authority state.
    if (!settled) return;
    // When the caller captured submit-time identity, fence the full captured
    // request rather than only its project/WorkItem pair.
    if (submission !== undefined && !submittedIdentityFencesWorkItem(submission, workItem)) return;
    const diagnostic = api.sourceSettlementDiagnostic(error);
    if (
      diagnostic !== null &&
      (submission === undefined
        ? diagnostic.projectId === workItem.projectId &&
          diagnostic.workItemId === workItem.id &&
          diagnostic.path === workItem.sourcePath
        : diagnostic.projectId === submission.projectId &&
          diagnostic.workItemId === submission.workItemId &&
          diagnostic.path === submission.target.path &&
          submission.target.role === "SOURCE")
    ) {
      setSourceSettlement(diagnostic);
    }
    if (!api.isCurrentStateConflict(error)) return;
    mutationConflictObservation.current = observationVersion;
    mutationConflictWorkItemUpdatedAt.current = selectedWorkItemUpdatedAt;
    setMutationConflict(true);
  };

// Identity command configs are pure factories over explicitly supplied owner
// bindings. The `useMutation` call itself stays at the component's original
// hook position, preserving flattened hook order and mutation identity.
export const createTitleMutationConfig = ({
  workItem,
  documentMutationsDisabled,
  setTitleError,
  setTitleEditing,
  invalidate,
  reportMutationError,
}: Readonly<{
  workItem: WorkItem;
  documentMutationsDisabled: boolean;
  setTitleError: (error: string | null) => void;
  setTitleEditing: (editing: boolean) => void;
  invalidate: () => Promise<void>;
  reportMutationError: (error: unknown, settled?: boolean) => void;
}>) => ({
  mutationFn: (command: import("../../src/core/contracts.ts").UpdateWorkItemTitle) => {
    if (documentMutationsDisabled || command.expectedSourceSha256 !== workItem.sourceSha256)
      throw new TypeError("work item title authoring is not currently admitted against the loaded source");
    return api.updateWorkItemTitle(workItem.id, command);
  },
  onSuccess: async (result: { tag: string }) => {
    if (result.tag === "STALE") {
      setTitleError("The WorkItem source changed. Reload the current title before editing again.");
      await invalidate();
      return;
    }
    setTitleEditing(false);
    setTitleError(null);
    await invalidate();
  },
  onError: async (error: unknown) => {
    // Interpret the classified failure only after canonical re-read settles.
    await invalidate();
    reportMutationError(error, true);
  },
});

export const createArchiveMutationConfig = ({
  workItem,
  mutationsDisabled,
  sourceSettlement,
  setConfirmArchive,
  invalidate,
  reportMutationError,
  onBack,
}: Readonly<{
  workItem: WorkItem;
  mutationsDisabled: boolean;
  sourceSettlement: import("../../src/core/contracts.ts").WorkItemSourceDiagnostic | null;
  setConfirmArchive: (confirm: import("../../src/core/contracts.ts").SetWorkItemArchived | null) => void;
  invalidate: () => Promise<void>;
  reportMutationError: (error: unknown, settled?: boolean) => void;
  onBack: () => void;
}>) => ({
  mutationFn: (command: import("../../src/core/contracts.ts").SetWorkItemArchived) => {
    if (mutationsDisabled || sourceSettlement !== null || command.expectedArchived !== workItem.archived)
      throw new TypeError("workflow observation, archive identity or source settlement is unresolved");
    return api.setWorkItemArchived(workItem.id, command);
  },
  onSuccess: async () => {
    setConfirmArchive(null);
    await invalidate();
    onBack();
  },
  onError: async (error: unknown) => {
    // Interpret the classified failure only after canonical re-read settles.
    await invalidate();
    reportMutationError(error, true);
    if (api.sourceSettlementDiagnostic(error) !== null) setConfirmArchive(null);
  },
});

export const createStartMutationConfig = ({
  queryClient,
  workItem,
  command,
  ready,
  dirty,
  followCurrentMaterial,
  setIndependentPredecessor,
  invalidate,
  reportMutationError,
}: Readonly<{
  queryClient: QueryClient;
  workItem: WorkItem;
  command: StartWorkItemRun | null;
  ready: boolean;
  dirty: boolean;
  followCurrentMaterial: () => void;
  setIndependentPredecessor: (id: RunEvent["runId"] | null) => void;
  invalidate: () => Promise<void>;
  reportMutationError: (error: unknown, settled?: boolean) => void;
}>) => ({
  mutationFn: (independent: RunEvent["runId"] | null = null) => {
    if (!ready || command === null || dirty) throw new TypeError("workflow observation is not ready for Start");
    if (
      independent !== null &&
      (!("expectedTerminalRunId" in command) || command.expectedTerminalRunId !== independent)
    )
      throw new TypeError("stage predecessor changed");
    return api.startInteractiveRun(workItem.id, command);
  },
  onSuccess: async (run: import("../../src/core/contracts.ts").Run) => {
    setIndependentPredecessor(null);
    // Start is a current-following transition. Do not pin the returned Run
    // through deliberate inspection; otherwise it will hide a later current proposal or
    // required action.
    followCurrentMaterial();
    queryClient.setQueryData<readonly import("../../src/core/contracts.ts").Run[]>(
      workbenchQueryKeys.runs(workItem.id),
      (current) => [...(current ?? []).filter((item) => item.id !== run.id), run],
    );
    await invalidate();
  },
  onError: async (error: unknown) => {
    // Interpret the classified failure only after canonical re-read settles.
    await invalidate();
    reportMutationError(error, true);
  },
});

export const createResumeMutationConfig = ({
  workItem,
  canResume,
  command,
  invalidate,
  reportMutationError,
}: Readonly<{
  workItem: WorkItem;
  canResume: boolean;
  command: ResumeWorkItem | null;
  invalidate: () => Promise<void>;
  reportMutationError: (error: unknown, settled?: boolean) => void;
}>) => ({
  mutationFn: () => {
    if (!canResume || command === null) {
      throw new TypeError("workflow observation is not ready for Resume");
    }
    return api.resumeWorkItem(workItem.id);
  },
  onSuccess: async () => {
    await invalidate();
  },
  onError: async (error: unknown) => {
    // Interpret the classified failure only after canonical re-read settles.
    await invalidate();
    reportMutationError(error, true);
  },
});

export const createReconcileAuthorityMutationConfig = ({
  workItem,
  canReconcile,
  sourceCommand,
  sourceSettlement,
  authorityCommand,
  titleMutation,
  archiveMutation,
  setTitleEditing,
  setTitleError,
  setConfirmArchive,
  setSourceSettlement,
  invalidate,
  reportMutationError,
}: Readonly<{
  workItem: WorkItem;
  canReconcile: boolean;
  sourceCommand: ReconcileWorkItemSourcesCommand | null;
  sourceSettlement: import("../../src/core/contracts.ts").WorkItemSourceDiagnostic | null;
  authorityCommand: ReconcileWorkItemAuthority | null;
  titleMutation: {
    error: unknown;
    variables: import("../../src/core/contracts.ts").UpdateWorkItemTitle | undefined;
    reset: () => void;
  };
  archiveMutation: {
    error: unknown;
    variables: import("../../src/core/contracts.ts").SetWorkItemArchived | undefined;
    reset: () => void;
  };
  setTitleEditing: (editing: boolean) => void;
  setTitleError: (error: string | null) => void;
  setConfirmArchive: (confirm: import("../../src/core/contracts.ts").SetWorkItemArchived | null) => void;
  setSourceSettlement: (diagnostic: import("../../src/core/contracts.ts").WorkItemSourceDiagnostic | null) => void;
  invalidate: () => Promise<void>;
  reportMutationError: (error: unknown, settled?: boolean) => void;
}>) => ({
  mutationFn: async (): Promise<Readonly<{ settledPath: string | null }>> => {
    if (!canReconcile) {
      throw new TypeError("workflow observation is not ready for reconciliation");
    }
    if (sourceCommand !== null) {
      const result =
        "expectedSaveRequestEventId" in sourceCommand
          ? await api.reconcileStageSave(sourceCommand.workItemId, sourceCommand.expectedSaveRequestEventId)
          : await api.reconcileProjectSources(workItem.projectId, workItem.repositoryRoot);
      if (sourceSettlement !== null) {
        const current = await api.readReconciledWorkItem(
          workItem.projectId,
          workItem.id,
          workItem.sourcePath,
          workItem.repositoryRoot,
        );
        if (
          current === null ||
          current.sourcePath !== sourceSettlement.path ||
          sourceDiagnosticsForWorkItem(current, result.diagnostics).length > 0
        ) {
          throw new TypeError("Source settlement remains unresolved after exact reconciliation");
        }
        if (api.sourceSettlementDiagnostic(titleMutation.error) !== null && titleMutation.variables !== undefined) {
          if (current.title === titleMutation.variables.title) {
            setTitleEditing(false);
            setTitleError(null);
            titleMutation.reset();
          } else {
            setTitleError(
              "Source reconciled, but the submitted title is not the current title. Discard the retained edit before editing again.",
            );
          }
        }
        if (
          api.sourceSettlementDiagnostic(archiveMutation.error) !== null &&
          archiveMutation.variables !== undefined &&
          current.archived === archiveMutation.variables.archived
        )
          archiveMutation.reset();
        setConfirmArchive(null);
        return { settledPath: sourceSettlement.path };
      }
      return { settledPath: null };
    }
    if (authorityCommand !== null) {
      await api.reconcileWorkItemAuthority(workItem.id, authorityCommand);
      return { settledPath: null };
    }
    throw new TypeError("no stale authority owner is available for reconciliation");
  },
  onSuccess: async (result: Readonly<{ settledPath: string | null }>) => {
    await invalidate();
    if (result.settledPath === null) return;
    // The mutation response is not itself a settled projection. Release the
    // retained diagnostic only after refreshed source identity and the
    // diagnostic register both prove convergence for this exact WorkItem.
    const [current, diagnostics] = await Promise.all([
      api.readReconciledWorkItem(workItem.projectId, workItem.id, workItem.sourcePath, workItem.repositoryRoot),
      api.listWorkItemSourceDiagnostics(),
    ]);
    if (
      current !== null &&
      current.sourcePath === result.settledPath &&
      sourceDiagnosticsForWorkItem(current, diagnostics).length === 0
    ) {
      setSourceSettlement(null);
    }
  },
  onError: async (error: unknown) => {
    // Interpret the classified failure only after canonical re-read settles.
    await invalidate();
    reportMutationError(error, true);
  },
});
