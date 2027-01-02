import type { QueryClient } from "@tanstack/react-query";

import type {
  ReconcileWorkItemAuthority,
  ResumeWorkItem,
  RunEvent,
  StartWorkItemRun,
  WorkItem,
} from "../../src/core/contracts.ts";
import {
  InstallationReadinessBlockerSchema,
  ProjectProductiveReadinessBlockerSchema,
} from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { invalidateWorkbenchMutation, mergeRunEvents, workbenchQueryKeys } from "./query-keys.ts";
import { installationReadinessBlockerText, readinessRecoveryDestination } from "./workbench-presentation.ts";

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
      queryClient.setQueryData<readonly RunEvent[]>(eventKey, (current) => mergeRunEvents(current, [acceptedEvent]));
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
    selectedWorkItemUpdatedAt,
    observationVersion,
    mutationConflictObservation,
    mutationConflictWorkItemUpdatedAt,
    setMutationConflict,
  }: Readonly<{
    selectedWorkItemUpdatedAt: number;
    observationVersion: string;
    mutationConflictObservation: { current: string | null };
    mutationConflictWorkItemUpdatedAt: { current: number | null };
    setMutationConflict: (conflict: boolean) => void;
  }>) =>
  (error: unknown, settled = false): void => {
    if (!settled) return;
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
    if (documentMutationsDisabled || command.expectedSourceRevisionId !== workItem.sourceRevisionId)
      throw new TypeError("work item title authoring is not currently admitted against the loaded source");
    return api.updateWorkItemTitle(workItem.id, command);
  },
  onSuccess: async () => {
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
  setConfirmArchive,
  invalidate,
  reportMutationError,
  onBack,
}: Readonly<{
  workItem: WorkItem;
  mutationsDisabled: boolean;
  setConfirmArchive: (confirm: import("../../src/core/contracts.ts").SetWorkItemArchived | null) => void;
  invalidate: () => Promise<void>;
  reportMutationError: (error: unknown, settled?: boolean) => void;
  onBack: () => void;
}>) => ({
  mutationFn: (command: import("../../src/core/contracts.ts").SetWorkItemArchived) => {
    if (mutationsDisabled || command.expectedArchived !== workItem.archived)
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
  authorityCommand,
  invalidate,
  reportMutationError,
}: Readonly<{
  workItem: WorkItem;
  canReconcile: boolean;
  authorityCommand: ReconcileWorkItemAuthority | null;
  invalidate: () => Promise<void>;
  reportMutationError: (error: unknown, settled?: boolean) => void;
}>) => ({
  mutationFn: async () => {
    if (!canReconcile || !authorityCommand) throw new TypeError("Authority recheck is unavailable");
    await api.reconcileWorkItemAuthority(workItem.id, authorityCommand);
  },
  onSuccess: invalidate,
  onError: async (error: unknown) => {
    // Interpret the classified failure only after canonical re-read settles.
    await invalidate();
    reportMutationError(error, true);
  },
});
