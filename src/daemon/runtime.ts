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

export type ActiveProvider = Readonly<{
  server: OpenCodeServer;
  sessionId: string;
  trustedAccountId: OpenCodeAccountId;
  stageMaterialIdentity: Sha256 | null;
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
  unprovedProcessSettlement: Error | null;
  readonly stageTurnTasks: Map<RunId, Promise<Run>>;
  // Transient duplicate-drive fence, capacity accounting and shutdown drain.
  // Never persisted: RUNNING task links are the durable ownership record.
  readonly executionDrives: Map<ExecutionTaskId, Promise<void>>;
  readonly executionGateAborts: Map<RunId, AbortController>;
  readonly operatorMutations: Set<WorkItemId>;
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
  unprovedProcessSettlement: null,
  stageTurnTasks: new Map(),
  executionDrives: new Map(),
  executionGateAborts: new Map(),
  operatorMutations: new Set(),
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

export const requireRuntimeProcessSettlement = (runtime: CoordinatorRuntime): void => {
  if (runtime.unprovedProcessSettlement !== null || runtime.activeAccountControls.size !== 0) {
    throw new Error("Coordinator process settlement remains unproved", { cause: runtime.unprovedProcessSettlement });
  }
};

export const requireRuntimeInfrastructureSound = (runtime: CoordinatorRuntime): void => {
  if (runtime.infrastructureFault !== null) {
    throw new Error("Coordinator infrastructure custody remains unproved; restart is required", { cause: runtime.infrastructureFault });
  }
};


export const workItemOperatorMutationIsActive = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): boolean => runtime.operatorMutations.has(workItemId);

export const withWorkItemOperatorMutation = async <T>(
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  operation: () => Promise<T> | T,
): Promise<T> => {
  if (runtime.schedulerStopped) throw new TypeError("SCHEDULER_STOPPED");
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
