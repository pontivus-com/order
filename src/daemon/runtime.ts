import type { Database } from "bun:sqlite";
import {
  type EffectKey,
  type ExecutionTaskId,
  type OpenCodeAccountId,
  type OpenCodeAccountLabel,
  type OpenCodeAccountLoginAttempt,
  type OpenCodeAccountLoginAttemptId,
  type OrderConfigV5,
  type RepositoryPath,
  RepositoryPathSchema,
  type Run,
  type RunEventId,
  type RunId,
  type Sha256,
  type WorkItemId,
} from "../core/contracts.ts";
import type { AdmittedDraftStage } from "../core/stage-admission";
import { deriveProposalDecision, unresolvedStageSaveRequest } from "../core/stage-admission";
import type { OpenCodeProviderProcess, OpenCodeServer } from "../shell/opencode.ts";
import {
  clearOperationCustodyReceipt,
  drainOperationProcessGroup,
  processSettlementUnproved,
  readOperationCustodyReceipts,
} from "../shell/process.ts";
import {
  loadArtifact,
  loadRunEvents,
  loadRunsForWorkItem,
  loadWorkItems,
  transactionRollbackProved,
  transactionSettlementUnproved,
} from "../shell/sqlite.ts";

const isAdmittedDraftStage = (stage: string): stage is AdmittedDraftStage =>
  stage === "R1" || stage === "R2" || stage === "DESIGN" || stage === "PLAN" || stage === "R3";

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

/** Transient owner of a signed shared effect. The request event id is the
 * exact admitted custody receipt; the Run id identifies the owning drive. */
export type OperationCustodyOwner = Readonly<{ runId: RunId; requestEventId: RunEventId }>;

export type CoordinatorRuntime = {
  readonly database: Database;
  readonly stateRoot: string;
  readonly config: OrderConfigV5;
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
  // §40.2 shared-effect custody: transient in-process exclusion keyed by the
  // signed effectKey. Durable active/retired ownership is derived from admitted
  // OPERATION_REQUESTED/OPERATION_RESULT lineage, never cached here; this map
  // only fences concurrent in-process drives until physical drain and result
  // commit. No persisted claim, counter or table.
  readonly operationCustody: Map<EffectKey, OperationCustodyOwner>;
  readonly operatorMutations: Set<WorkItemId>;
  // Exact transient path claims; "." is a repository-wide effect boundary.
  // Durable unresolved proposal ownership is derived from RunEvents, never cached here.
  readonly repositoryPathMutations: Map<string, Set<readonly RepositoryPath[]>>;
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
  config: OrderConfigV5,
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
  operationCustody: new Map(),
  operatorMutations: new Set(),
  repositoryPathMutations: new Map(),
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

export type CoordinatorRuntimeOwner = {
  current: CoordinatorRuntime;
  settingsMutationActive: boolean;
};

export const createCoordinatorRuntimeOwner = (current: CoordinatorRuntime): CoordinatorRuntimeOwner => ({
  current,
  settingsMutationActive: false,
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
  for (const provider of runtime.activeProviders.values()) provider.cancellation.abort();
  return runtime.infrastructureFault;
};

export const retainUnprovedProcessSettlement = (runtime: CoordinatorRuntime, error: unknown): void => {
  if (processSettlementUnproved(error)) latchRuntimeInfrastructureFault(runtime, error);
};

// A database or physical-settlement exception cannot be converted into a
// task-local provider/precondition failure or release its drive reservation.
export const retainUnprovedInfrastructureFailure = (runtime: CoordinatorRuntime, error: unknown): Error | null => {
  const seen = new Set<object>();
  const databaseFailure = (value: unknown): boolean => {
    if (typeof value !== "object" || value === null || seen.has(value)) return false;
    seen.add(value);
    if (transactionSettlementUnproved(value)) return true;
    if (transactionRollbackProved(value)) {
      // Rollback does not establish the integrity of an unreadable database.
      if (
        "code" in value &&
        typeof value.code === "string" &&
        /^SQLITE_(?:CORRUPT|NOTADB|IOERR|INTERNAL)(?:_|$)/.test(value.code)
      )
        return true;
      // A wrapper may retain a genuinely unproved inner effect as its cause.
      return (
        (value instanceof AggregateError && value.errors.some(databaseFailure)) ||
        ("cause" in value && databaseFailure(value.cause))
      );
    }
    if (value instanceof Error && value.name === "SQLiteError") return true;
    if ("code" in value && typeof value.code === "string" && value.code.startsWith("SQLITE_")) return true;
    if (value instanceof AggregateError && value.errors.some(databaseFailure)) return true;
    return "cause" in value && databaseFailure(value.cause);
  };
  return processSettlementUnproved(error) || databaseFailure(error)
    ? latchRuntimeInfrastructureFault(runtime, error)
    : null;
};

export const rethrowUnprovedInfrastructureFailure = (runtime: CoordinatorRuntime, error: unknown): void => {
  const failure = retainUnprovedInfrastructureFailure(runtime, error);
  if (failure !== null) throw failure;
};

export const requireRuntimeProcessSettlement = (runtime: CoordinatorRuntime): void => {
  if (
    runtime.unprovedProcessSettlement !== null ||
    runtime.activeAccountControls.size !== 0 ||
    runtime.pendingAccountControlOperations !== 0 ||
    runtime.activeProviders.size !== 0 ||
    runtime.activeProviderDrains.size !== 0 ||
    runtime.executionGateAborts.size !== 0 ||
    runtime.executionDrives.size !== 0 ||
    runtime.stageTurnTasks.size !== 0
  ) {
    throw new Error("Coordinator process settlement remains unproved", { cause: runtime.unprovedProcessSettlement });
  }
};

export const requireRuntimeInfrastructureSound = (runtime: CoordinatorRuntime): void => {
  if (runtime.infrastructureFault !== null) {
    throw new Error("Coordinator infrastructure custody remains unproved; restart is required", {
      cause: runtime.infrastructureFault,
    });
  }
};

export const requireRepositorySourceAvailable = (runtime: CoordinatorRuntime, repositoryRoot: string): void => {
  if (runtime.repositorySourceEffects.has(repositoryRoot) || runtime.repositorySourceAttention.has(repositoryRoot))
    throw new TypeError("Repository source convergence is required before current work may proceed");
};

const repositoryPathsOverlap = (left: RepositoryPath, right: RepositoryPath): boolean =>
  left === "." || right === "." || left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);

export const overlappingDurableAdoption = (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  paths: readonly RepositoryPath[],
  exactProposalEventId: RunEventId | null,
): boolean => {
  try {
    for (const workItem of loadWorkItems(runtime.database)) {
      if (workItem.repositoryRoot !== repositoryRoot) continue;
      const allRuns = loadRunsForWorkItem(runtime.database, workItem.id);
      const allEvents = allRuns.flatMap((value) => loadRunEvents(runtime.database, value.id));
      for (const run of allRuns) {
        if (run.role !== "STAGE" || !isAdmittedDraftStage(run.stage)) continue;
        const events = allEvents.filter((event) => event.runId === run.id);
        if (!events.some((event) => event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED")) continue;
        const decision = deriveProposalDecision({
          workItemId: workItem.id,
          stage: run.stage,
          runs: allRuns,
          events: allEvents,
        });
        if (decision.tag !== "ADOPTION_IN_PROGRESS" || decision.proposalEventId === exactProposalEventId) continue;
        const proposal = events.find((event) => event.id === decision.proposalEventId);
        if (proposal?.event.tag !== "ARTIFACT_PROPOSAL_CREATED")
          throw new TypeError("unresolved adoption has no exact proposal owner");
        const target = proposal.event.targetPath;
        if (paths.some((path) => repositoryPathsOverlap(path, target))) return true;
      }
    }
    return false;
  } catch (error) {
    // A malformed or unreadable durable owner is shared custody uncertainty,
    // not permission to publish or a task-local conflict.
    throw latchRuntimeInfrastructureFault(runtime, error);
  }
};

export const pendingStageSave = (runtime: CoordinatorRuntime, workItemId: WorkItemId) =>
  unresolvedStageSaveRequest(
    loadRunsForWorkItem(runtime.database, workItemId).flatMap((run) => loadRunEvents(runtime.database, run.id)),
  );

export const requireRepositoryMutationAvailable = (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  paths: readonly RepositoryPath[],
  exactProposalEventId: RunEventId | null = null,
  exactSaveRequestEventId: RunEventId | null = null,
): readonly RepositoryPath[] => {
  requireRuntimeInfrastructureSound(runtime);
  if (!runtime.config.repositoryRoots.includes(repositoryRoot))
    throw new TypeError("repository mutation root is not configured");
  const requested = [...new Set(paths.map((path) => RepositoryPathSchema.parse(path)))].sort();
  if (requested.length === 0) throw new TypeError("repository mutation requires an exact nonempty path set");
  const current = runtime.repositoryPathMutations.get(repositoryRoot);
  if (
    current !== undefined &&
    [...current].some((claim) => claim.some((held) => requested.some((path) => repositoryPathsOverlap(held, path))))
  )
    throw new TypeError("REPOSITORY_MUTATION_IN_PROGRESS");
  if (overlappingDurableAdoption(runtime, repositoryRoot, requested, exactProposalEventId))
    throw new TypeError("REPOSITORY_ADOPTION_INTENT_IN_PROGRESS");
  for (const item of loadWorkItems(runtime.database)) {
    if (item.repositoryRoot !== repositoryRoot) continue;
    const request = pendingStageSave(runtime, item.id);
    if (!request || request.id === exactSaveRequestEventId) continue;
    const target =
      request.event.target.tag === "SOURCE"
        ? item.sourcePath
        : loadArtifact(runtime.database, request.event.target.artifactRefId).repositoryPath;
    if (requested.some((path) => repositoryPathsOverlap(path, target)))
      throw new TypeError("REPOSITORY_SAVE_INTENT_IN_PROGRESS");
  }
  return requested;
};

const withRepositoryPathClaim = async <T>(
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  paths: readonly RepositoryPath[],
  operation: () => Promise<T> | T,
  exactProposalEventId: RunEventId | null,
  exactSaveRequestEventId: RunEventId | null = null,
): Promise<T> => {
  const requested = requireRepositoryMutationAvailable(
    runtime,
    repositoryRoot,
    paths,
    exactProposalEventId,
    exactSaveRequestEventId,
  );
  // Check and acquire the whole path set before yielding. No partial claim,
  // wait queue, provider-lifetime reservation or persisted shadow state.
  const current = runtime.repositoryPathMutations.get(repositoryRoot);
  const claims = current ?? new Set<readonly RepositoryPath[]>();
  if (current === undefined) runtime.repositoryPathMutations.set(repositoryRoot, claims);
  claims.add(requested);
  try {
    return await operation();
  } finally {
    claims.delete(requested);
    if (claims.size === 0) runtime.repositoryPathMutations.delete(repositoryRoot);
  }
};

export const withRepositoryMutation = async <T>(
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  paths: readonly RepositoryPath[],
  operation: () => Promise<T> | T,
  exactProposalEventId: RunEventId | null = null,
): Promise<T> => {
  requireRepositorySourceAvailable(runtime, repositoryRoot);
  return withRepositoryPathClaim(runtime, repositoryRoot, paths, operation, exactProposalEventId);
};

// Exact source reconciliation may recover a coherent but nonproductive root.
// It still takes the same root-wide claim and admits no overlapping source
// effect, path mutation or durable adoption.
export const withRepositorySourceReconciliation = async <T>(
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  operation: () => Promise<T> | T,
): Promise<T> => {
  if (runtime.repositorySourceEffects.has(repositoryRoot)) throw new TypeError("repository source operation is active");
  return withRepositoryPathClaim(runtime, repositoryRoot, ["."], operation, null);
};

export const withRepositorySaveRecovery = <T>(
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  path: RepositoryPath,
  requestId: RunEventId,
  operation: () => Promise<T> | T,
): Promise<T> => {
  if (runtime.repositorySourceEffects.has(repositoryRoot)) throw new TypeError("repository source operation is active");
  return withRepositoryPathClaim(runtime, repositoryRoot, [path], operation, null, requestId);
};

const requireWorkItemMutationRoot = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  ownedRoots?: ReadonlySet<string>,
): void => {
  requireRuntimeInfrastructureSound(runtime);
  if (runtime.repositorySourceEffects.size === 0 && runtime.repositorySourceAttention.size === 0) return;
  const workItem = loadWorkItems(runtime.database).find((item) => item.id === workItemId);
  if (workItem !== undefined && !ownedRoots?.has(workItem.repositoryRoot))
    requireRepositorySourceAvailable(runtime, workItem.repositoryRoot);
};

export const workItemOperatorMutationIsActive = (runtime: CoordinatorRuntime, workItemId: WorkItemId): boolean =>
  runtime.operatorMutations.has(workItemId);

export const withWorkItemOperatorMutation = async <T>(
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  operation: () => Promise<T> | T,
  ownedRoots?: ReadonlySet<string>,
  exactSaveRequestEventId: RunEventId | null = null,
): Promise<T> => {
  if (runtime.schedulerStopped && ownedRoots === undefined) throw new TypeError("SCHEDULER_STOPPED");
  requireWorkItemMutationRoot(runtime, workItemId, ownedRoots);
  if ((pendingStageSave(runtime, workItemId)?.id ?? null) !== exactSaveRequestEventId)
    throw new TypeError("WORKITEM_SAVE_INTENT_IN_PROGRESS");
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
  if (pendingStageSave(runtime, workItemId) !== null) throw new TypeError("WORKITEM_SAVE_INTENT_IN_PROGRESS");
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

/** §40.2: the exact in-process owner of a signed shared effect, if any. */
export const operationCustodyOwner = (
  runtime: CoordinatorRuntime,
  effectKey: EffectKey,
): OperationCustodyOwner | null => runtime.operationCustody.get(effectKey) ?? null;

/** §40.2: an in-process exclusion retained when a live invocation could not prove
 * physical drain. It is never persisted: a competing acquisition is refused
 * before physical launch, and its distinct requestEventId keeps in-process cold
 * receipt settlement from signalling a still-live group. Only a cold restart
 * that positively drains the group lifts the on-disk receipt. */
const unprovedDrainCustodyOwner: OperationCustodyOwner = Object.freeze({
  runId: "run_operation_custody_unproved_drain" as RunId,
  requestEventId: "event_operation_custody_unproved_drain" as RunEventId,
});

/** §40.2: check and acquire the whole signed effect key synchronously before
 * yielding. A competing owner refuses without taking custody; a reentrant call
 * by the same admitted request reuses its own key. Ownership is retained by the
 * caller until the invocation has drained and its single result is committed,
 * so a terminal Run alone never retires the key. `releaseEligible` gates release
 * on positive physical drain; when false, the key stays excluded in-process. */
export const withOperationCustody = async <T>(
  runtime: CoordinatorRuntime,
  effectKey: EffectKey,
  owner: OperationCustodyOwner,
  operation: () => Promise<T> | T,
  releaseEligible: () => boolean = () => true,
): Promise<T> => {
  requireRuntimeInfrastructureSound(runtime);
  if (runtime.schedulerStopped) throw new TypeError("SCHEDULER_STOPPED");
  const held = runtime.operationCustody.get(effectKey);
  if (held !== undefined && held.requestEventId !== owner.requestEventId)
    throw new TypeError("OPERATION_EFFECT_IN_PROGRESS");
  runtime.operationCustody.set(effectKey, owner);
  try {
    return await operation();
  } finally {
    if (runtime.operationCustody.get(effectKey)?.requestEventId === owner.requestEventId) {
      if (releaseEligible()) runtime.operationCustody.delete(effectKey);
      else runtime.operationCustody.set(effectKey, unprovedDrainCustodyOwner);
    }
  }
};

// A retained cross-restart receipt has no live request event; this sentinel
// keeps its effect key excluded from new in-process admissions. It is never
// persisted as a claim and is removed only after physical drain is proved.
const retainedOperationCustodyOwner: OperationCustodyOwner = Object.freeze({
  runId: "run_operation_custody_retained" as RunId,
  requestEventId: "event_operation_custody_retained" as RunEventId,
});

/** §40.2 cross-restart custody: drain only process groups left by a prior
 * daemon that have NO live owner, clear only proved-drained receipts, and keep
 * an in-process exclusion for every key whose group could not be proved
 * drained. A real admitted owner (held by an in-process drive through
 * withOperationCustody) owns its receipt for the whole invocation, so its group
 * is never drained here; only the retained cross-restart sentinel is drainable.
 * A drained group is never resumed. Returns the keys still excluded this pass. */
export const settleOperationCustodyReceipts = async (runtime: CoordinatorRuntime): Promise<readonly EffectKey[]> => {
  const retained: EffectKey[] = [];
  for (const receipt of readOperationCustodyReceipts(runtime.stateRoot)) {
    const held = runtime.operationCustody.get(receipt.effectKey);
    if (held !== undefined && held.requestEventId !== retainedOperationCustodyOwner.requestEventId) continue;
    if (await drainOperationProcessGroup(receipt.processGroupId)) {
      clearOperationCustodyReceipt(runtime.stateRoot, receipt.effectKey);
      if (held?.requestEventId === retainedOperationCustodyOwner.requestEventId)
        runtime.operationCustody.delete(receipt.effectKey);
      continue;
    }
    retained.push(receipt.effectKey);
    if (held === undefined) runtime.operationCustody.set(receipt.effectKey, retainedOperationCustodyOwner);
  }
  return retained;
};
