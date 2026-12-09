import type { QueryClient } from "@tanstack/react-query";

import type { RunEvent, WorkItem, WorkItemSourceDiagnostic } from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";
import { runIsActive, sourceDiagnosticsForWorkItem } from "./workbench-presentation.ts";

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
  (error: unknown): void => {
    const diagnostic = api.sourceSettlementDiagnostic(error);
    if (
      diagnostic !== null &&
      diagnostic.projectId === workItem.projectId &&
      diagnostic.workItemId === workItem.id &&
      diagnostic.path === workItem.sourcePath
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
  reportMutationError: (error: unknown) => void;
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
    reportMutationError(error);
    await invalidate();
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
  reportMutationError: (error: unknown) => void;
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
    reportMutationError(error);
    if (api.sourceSettlementDiagnostic(error) !== null) setConfirmArchive(null);
    await invalidate();
  },
});

export const createStartMutationConfig = ({
  queryClient,
  workItem,
  canStart,
  canRetry,
  dirty,
  recovery,
  currentStageRun,
  currentStageEvents,
  followCurrentMaterial,
  setIndependentPredecessor,
  invalidate,
  reportMutationError,
}: Readonly<{
  queryClient: QueryClient;
  workItem: WorkItem;
  canStart: boolean;
  canRetry: boolean;
  dirty: boolean;
  recovery: import("../../src/core/stage-admission.ts").RecoveryDisposition;
  currentStageRun: import("../../src/core/contracts.ts").Run | null;
  currentStageEvents: readonly import("../../src/core/contracts.ts").RunEvent[];
  followCurrentMaterial: () => void;
  setIndependentPredecessor: (id: import("../../src/core/contracts.ts").Run["id"] | null) => void;
  invalidate: () => Promise<void>;
  reportMutationError: (error: unknown) => void;
}>) => ({
  mutationFn: (independent: import("../../src/core/contracts.ts").Run["id"] | null = null) => {
    if ((!canStart && !canRetry) || dirty) throw new TypeError("workflow observation is not ready for Start");
    if (independent !== null && (recovery.tag !== "RETRY_CURRENT_STAGE" || independent !== currentStageRun?.id))
      throw new TypeError("stage predecessor changed");
    if (currentStageRun !== null) {
      if (independent !== null || currentStageRun.status === "CANCELLED")
        return api.startInteractiveRun(workItem.id, { mode: "INTERACTIVE", expectedTerminalRunId: currentStageRun.id });
      if (recovery.tag === "RETRY_CURRENT_STAGE" || runIsActive(currentStageRun)) {
        const adopted = currentStageEvents.findLast(
          (event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && event.event.disposition === "ADOPTED",
        );
        return api.startInteractiveRun(workItem.id, {
          mode: "INTERACTIVE",
          continueFromRunId: currentStageRun.id,
          expectedAdoptedArtifactRefId:
            adopted?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ? adopted.event.adoptedArtifactRefId : null,
        });
      }
    }
    return api.startInteractiveRun(workItem.id);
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
    reportMutationError(error);
    await invalidate();
  },
});

export const createResumeMutationConfig = ({
  workItem,
  canResume,
  invalidate,
  reportMutationError,
}: Readonly<{
  workItem: WorkItem;
  canResume: boolean;
  invalidate: () => Promise<void>;
  reportMutationError: (error: unknown) => void;
}>) => ({
  mutationFn: () => {
    if (!canResume) {
      throw new TypeError("workflow observation is not ready for Resume");
    }
    return api.resumeWorkItem(workItem.id);
  },
  onSuccess: async () => {
    await invalidate();
  },
  onError: async (error: unknown) => {
    reportMutationError(error);
    await invalidate();
  },
});

export const createReconcileAuthorityMutationConfig = ({
  workItem,
  canReconcile,
  sourceAuthorityRequiresReconciliation,
  sourceSettlement,
  pendingSaveRequestId,
  observedStaleOwner,
  authorityRecoveryReady,
  packageStaleOwner,
  currentApproval,
  currentStageRun,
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
  sourceAuthorityRequiresReconciliation: boolean;
  sourceSettlement: import("../../src/core/contracts.ts").WorkItemSourceDiagnostic | null;
  pendingSaveRequestId: RunEvent["id"] | null;
  observedStaleOwner: import("../../src/core/contracts.ts").UpstreamReturnStage | null;
  authorityRecoveryReady: boolean;
  packageStaleOwner: import("../../src/core/contracts.ts").UpstreamReturnStage | null;
  currentApproval: import("../../src/core/contracts.ts").Approval | null | undefined;
  currentStageRun: import("../../src/core/contracts.ts").Run | null;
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
  reportMutationError: (error: unknown) => void;
}>) => ({
  mutationFn: async (): Promise<Readonly<{ settledPath: string | null }>> => {
    if (!canReconcile) {
      throw new TypeError("workflow observation is not ready for reconciliation");
    }
    if (sourceAuthorityRequiresReconciliation) {
      const result = pendingSaveRequestId === null
        ? await api.reconcileProjectSources(workItem.projectId, workItem.repositoryRoot)
        : await api.reconcileStageSave(workItem.id, pendingSaveRequestId);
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
    if (observedStaleOwner !== null && authorityRecoveryReady) {
      if (workItem.stage === "EXECUTION" && currentApproval != null) {
        await api.reconcileWorkItemAuthority(workItem.id, {
          expectedOwner: observedStaleOwner,
          expectedApprovalId: currentApproval.id,
        });
        return { settledPath: null };
      }
      if (
        workItem.stage === "R1" ||
        workItem.stage === "R2" ||
        workItem.stage === "DESIGN" ||
        workItem.stage === "PLAN" ||
        workItem.stage === "R3"
      ) {
        await api.reconcileWorkItemAuthority(workItem.id, {
          expectedOwner: observedStaleOwner,
          expectedStage: workItem.stage,
          expectedRunId: currentStageRun?.id ?? null,
        });
        return { settledPath: null };
      }
    }
    if (packageStaleOwner !== null) {
      await api.reconcileWorkItemAuthority(workItem.id, {
        expectedOwner: packageStaleOwner,
      });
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
    reportMutationError(error);
    await invalidate();
  },
});
