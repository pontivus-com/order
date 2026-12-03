import {
  Database,
} from "bun:sqlite";
import {
  type OpenCodeAccountId,
  type OpenCodeAccountLabel,
  type OpenCodeAccountLoginAttempt,
  type OpenCodeAccountLoginAttemptId,
  type ExecutionTaskId,
  type OrderConfig,
  type Run,
  type RunId,
  type Sha256,
  type WorkItemId,
} from "../core/contracts.ts";
import {
  type OpenCodeProviderProcess,
  type OpenCodeServer,
} from "../shell/opencode.ts";

import { processSettlementUnproved } from "../shell/process.ts";
import { loadWorkItems } from "../shell/sqlite.ts";

export type ActiveProvider = Readonly<{
  server: OpenCodeServer;
  sessionId: string;
  trustedAccountId: OpenCodeAccountId;
  stageMaterialIdentity: Sha256 | null;
  cancellation: AbortController;
}>;

export type OpenCodeAccountLoginControl = {
  readonly id: OpenCodeAccountLoginAttemptId;
  readonly providerAttemptId: string;
  readonly process: OpenCodeProviderProcess;
  readonly label: OpenCodeAccountLabel;
  readonly authorizationUrl: string;
  readonly instructions: string;
  readonly expiresAt: string;
};

export type CoordinatorRuntime = {
  readonly database: Database;
  readonly stateRoot: string;
  readonly config: OrderConfig;
  readonly environment: NodeJS.ProcessEnv;
  readonly activeProviders: Map<RunId, ActiveProvider>;
  readonly activeProviderDrains: Map<RunId, Promise<void>>;
  readonly activeAccountControls: Set<OpenCodeProviderProcess>;
  pendingAccountControlOperations: number;
  unprovedProcessSettlement: Error | null;
  readonly stageTurnTasks: Map<RunId, Promise<Run>>;
  // Transient duplicate-drive fence, capacity accounting and shutdown drain.
  // Never persisted: RUNNING task links are the durable ownership record.
  readonly executionDrives: Map<ExecutionTaskId, Promise<void>>;
  readonly executionGateAborts: Map<RunId, AbortController>;
  readonly operatorMutations: Set<WorkItemId>;
  // Transient repository exclusion and unproved source convergence; the manifest remains sole root authority.
  readonly repositorySourceEffects: Set<string>;
  readonly repositorySourceAttention: Set<string>;
  openCodeAccountMutationActive: boolean;
  openCodeAccountLogin: OpenCodeAccountLoginControl | null;
  openCodeAccountLoginTerminal: OpenCodeAccountLoginAttempt | null;
  tickActive: boolean;
  schedulerTimer: ReturnType<typeof setTimeout> | null;
  schedulerStopped: boolean;
  infrastructureFault: Error | null;
};

export const createCoordinatorRuntime = (
  database: Database,
  stateRoot: string,
  environment: NodeJS.ProcessEnv,
  config: OrderConfig,
): CoordinatorRuntime => ({
  database,
  stateRoot,
  config,
  environment,
  activeProviders: new Map(),
  activeProviderDrains: new Map(),
  activeAccountControls: new Set(),
  pendingAccountControlOperations: 0,
  unprovedProcessSettlement: null,
  stageTurnTasks: new Map(),
  executionDrives: new Map(),
  executionGateAborts: new Map(),
  operatorMutations: new Set(),
  repositorySourceEffects: new Set(),
  repositorySourceAttention: new Set(),
  openCodeAccountMutationActive: false,
  openCodeAccountLogin: null,
  openCodeAccountLoginTerminal: null,
  tickActive: false,
  schedulerTimer: null,
  schedulerStopped: false,
  infrastructureFault: null,
});

export const latchRuntimeInfrastructureFault = (runtime: CoordinatorRuntime, error: unknown): Error => {
  const failure = error instanceof Error ? error : new Error("Coordinator infrastructure failure", { cause: error });
  if (processSettlementUnproved(error)) runtime.unprovedProcessSettlement ??= failure;
  if (runtime.infrastructureFault === null) {
    runtime.infrastructureFault = failure;
    console.error("Order coordinator infrastructure custody remains unproved", failure);
  }
  runtime.schedulerStopped = true;
  if (runtime.schedulerTimer !== null) {
    clearTimeout(runtime.schedulerTimer);
    runtime.schedulerTimer = null;
  }
  for (const controller of runtime.executionGateAborts.values()) controller.abort();
  return runtime.infrastructureFault;
};

export const retainUnprovedProcessSettlement = (runtime: CoordinatorRuntime, error: unknown): void => {
  if (processSettlementUnproved(error)) latchRuntimeInfrastructureFault(runtime, error);
};

// A database or physical-settlement exception cannot be converted into a
// task-local provider/precondition failure or release its drive reservation.
export const rethrowUnprovedInfrastructureFailure = (runtime: CoordinatorRuntime, error: unknown): void => {
  const seen = new Set<object>();
  const databaseFailure = (value: unknown): boolean => {
    if (typeof value !== "object" || value === null || seen.has(value)) return false;
    seen.add(value);
    if (value instanceof Error && value.name === "SQLiteError") return true;
    if ("code" in value && typeof value.code === "string" && value.code.startsWith("SQLITE_")) return true;
    if (value instanceof AggregateError && value.errors.some(databaseFailure)) return true;
    return "cause" in value && databaseFailure(value.cause);
  };
  if (processSettlementUnproved(error) || databaseFailure(error)) throw latchRuntimeInfrastructureFault(runtime, error);
};

export const requireRuntimeProcessSettlement = (runtime: CoordinatorRuntime): void => {
  if (runtime.unprovedProcessSettlement !== null || runtime.activeAccountControls.size !== 0 || runtime.pendingAccountControlOperations !== 0) {
    throw new Error("Coordinator process settlement remains unproved", { cause: runtime.unprovedProcessSettlement });
  }
};

export const requireRuntimeInfrastructureSound = (runtime: CoordinatorRuntime): void => {
  if (runtime.infrastructureFault !== null) {
    throw new Error("Coordinator infrastructure custody remains unproved; restart is required", { cause: runtime.infrastructureFault });
  }
};


export const requireRepositorySourceAvailable = (runtime: CoordinatorRuntime, repositoryRoot: string): void => {
  if (runtime.repositorySourceEffects.has(repositoryRoot) || runtime.repositorySourceAttention.has(repositoryRoot))
    throw new TypeError("Repository source convergence is required before current work may proceed");
};

const requireWorkItemMutationRoot = (runtime: CoordinatorRuntime, workItemId: WorkItemId, ownedRoots?: ReadonlySet<string>): void => {
  requireRuntimeInfrastructureSound(runtime);
  if (runtime.repositorySourceEffects.size === 0 && runtime.repositorySourceAttention.size === 0) return;
  const workItem = loadWorkItems(runtime.database).find(item => item.id === workItemId);
  if (workItem !== undefined && !ownedRoots?.has(workItem.repositoryRoot))
    requireRepositorySourceAvailable(runtime, workItem.repositoryRoot);
};

export const workItemOperatorMutationIsActive = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): boolean => runtime.operatorMutations.has(workItemId);

export const withWorkItemOperatorMutation = async <T>(
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  operation: () => Promise<T> | T,
  ownedRoots?: ReadonlySet<string>,
): Promise<T> => {
  if (runtime.schedulerStopped && ownedRoots === undefined) throw new TypeError("SCHEDULER_STOPPED");
  requireWorkItemMutationRoot(runtime, workItemId, ownedRoots);
  if (runtime.operatorMutations.has(workItemId)) {
    throw new TypeError("WORKITEM_MUTATION_IN_PROGRESS");
  }
  runtime.operatorMutations.add(workItemId);
  try {
    return await operation();
  } finally {
    runtime.operatorMutations.delete(workItemId);
  }
};


export const withWorkItemOperatorMutationSync = <T>(
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  operation: () => T,
): T => {
  if (runtime.schedulerStopped) throw new TypeError("SCHEDULER_STOPPED");
  requireWorkItemMutationRoot(runtime, workItemId);
  if (runtime.operatorMutations.has(workItemId)) {
    throw new TypeError("WORKITEM_MUTATION_IN_PROGRESS");
  }
  runtime.operatorMutations.add(workItemId);
  try {
    return operation();
  } finally {
    runtime.operatorMutations.delete(workItemId);
  }
};
