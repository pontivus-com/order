import {
  AbsoluteDirectoryPathSchema,
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  type ConnectedRepositoryState,
  type ConnectRepository,
  ConnectRepositorySchema,
  type DisconnectRepository,
  type InstallationReadiness,
  type InstructionAssignmentModelRef,
  type MigrateWorkItemDocumentRoot,
  MigrateWorkItemDocumentRootSchema,
  type OpenCodeModelRef,
  type OrderConfigV5,
  OrderConfigV5Schema,
  type OrderConfigV5State,
  type ProjectId,
  ProjectReferenceSchema,
  type ProjectWorkflowSettings,
  ProjectWorkflowSettingsSchema,
  type Sha256,
  type UpdateRepositoryGitIdentity,
  UpdateRepositoryGitIdentitySchema,
  type WorkItemSourceReconciliation,
} from "../core/contracts.ts";
import { canonicalAbsolutePathIsWithinRoot } from "../core/governance.ts";
import {
  type AgentSkillLibraryCatalog,
  agentSkillLibrarySha256,
  assertInstructionCatalogIntegrity,
  type ProjectAgentInstructionsState,
  readAgentInstructionsState,
  readAgentSkillLibrary,
  writeAgentInstructionsExpected,
} from "../shell/agent-instructions-config.ts";
import { proveConfiguredDirectoryRoots, readOrderConfigState, writeOrderConfigExpected } from "../shell/config.ts";
import { repairRepositoryLocalIdentity, restoreRepositoryLocalIdentity } from "../shell/documentation-git";
import { usableActiveOpenCodeAccount } from "../shell/opencode.ts";
import {
  type InstallerManifestCustody,
  loadValidatedProjectManifest,
  prepareProjectRootForInstall,
  readProjectManifestSnapshot,
  restoreInstallerManifest,
} from "../shell/project.ts";
import {
  activateWorkItemsRootManifest,
  finalizeWorkItemsRootMigration,
  prepareWorkItemsRootMigration,
  rollbackWorkItemsRootMigration,
  type StagedWorkItemsRootMigration,
  stageWorkItemsRootMigration,
  verifyWorkItemsRootMigration,
} from "../shell/project-config.ts";
import { proveRepositoryRoot } from "../shell/repository.ts";
import { loadRunsForWorkItem, loadWorkItems, migrateWorkItemSourcePathsForRepository } from "../shell/sqlite.ts";
import {
  pauseCoordinatorScheduler,
  reconcileSources,
  recoverStageSavesForRepository,
  requestCoalescedRefill,
  requireSelectedRepositorySourcePaths,
  runCoordinatorTick,
  startCoordinatorScheduler,
  stopCoordinatorScheduler,
  type TickResult,
} from "./coordinator.ts";
import { type InstructionModelReadiness, projectInstructionModelReadiness } from "./instruction-binding";
import { openCodeAccountState } from "./opencode-account.ts";
import {
  type CoordinatorRuntime,
  type CoordinatorRuntimeOwner,
  createCoordinatorRuntime,
  latchRuntimeInfrastructureFault,
  pendingStageSave,
  requireRepositoryMutationAvailable,
  requireRepositorySourceAvailable,
  requireRuntimeInfrastructureSound,
  requireRuntimeProcessSettlement,
  rethrowUnprovedInfrastructureFailure,
  withRepositoryMutation,
  withRepositorySourceReconciliation,
} from "./runtime.ts";
import {
  availableOpenCodeModels,
  connectedRepositoryStates,
  executionReadyRepositoryRoots,
  inspectRepositoryCandidate,
  installationReadiness,
  readyRepositoryRoots,
  repositoryState,
} from "./settings-readiness.ts";

const activeRunExists = (runtime: CoordinatorRuntime): boolean =>
  loadWorkItems(runtime.database).some((workItem) =>
    loadRunsForWorkItem(runtime.database, workItem.id).some(
      (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
    ),
  );

const repositoryWorkItems = (runtime: CoordinatorRuntime, repositoryRoot: string) =>
  loadWorkItems(runtime.database).filter((workItem) => workItem.repositoryRoot === repositoryRoot);

const activeRunExistsForRepository = (runtime: CoordinatorRuntime, repositoryRoot: string): boolean =>
  repositoryWorkItems(runtime, repositoryRoot).some((workItem) =>
    loadRunsForWorkItem(runtime.database, workItem.id).some(
      (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
    ),
  );

const executionWorkItemExistsForRepository = (runtime: CoordinatorRuntime, repositoryRoot: string): boolean =>
  repositoryWorkItems(runtime, repositoryRoot).some(
    (workItem) => workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE",
  );

export const runReadyCoordinatorTick = async (
  owner: CoordinatorRuntimeOwner,
  allowDuringSettingsMutation = false,
): Promise<TickResult> => {
  if (owner.settingsMutationActive && !allowDuringSettingsMutation) {
    return { result: "NO_WORK", executionTaskId: null, runId: null };
  }
  const runtime = owner.current;
  if (runtime.infrastructureFault !== null) return { result: "NO_WORK", executionTaskId: null, runId: null };
  const roots = await readyRepositoryRoots(runtime.config, runtime);
  const admitted = () =>
    owner.current === runtime &&
    runtime.infrastructureFault === null &&
    !runtime.schedulerStopped &&
    (!owner.settingsMutationActive || allowDuringSettingsMutation);
  if (!admitted() || roots.length === 0) return { result: "NO_WORK", executionTaskId: null, runId: null };
  // The coordinator owns one decision pass. Settle local repository intents
  // before probing productive provider readiness; that readiness only controls
  // post-signoff admission, not already durable repository custody.
  return runCoordinatorTick(runtime, roots, async () => {
    const providerAdmission = () =>
      admitted() && !runtime.openCodeAccountMutationActive && runtime.openCodeAccountLogin === null;
    if (!providerAdmission()) return [];
    const productive = await executionReadyRepositoryRoots(owner, roots);
    return providerAdmission() ? productive : [];
  });
};

export const orderConfigState = (owner: CoordinatorRuntimeOwner): OrderConfigV5State => {
  if (owner.settingsMutationActive) {
    throw new TypeError("Settings configuration is currently changing");
  }
  const state = readOrderConfigState(owner.current.stateRoot);
  if (JSON.stringify(state.config) !== JSON.stringify(owner.current.config)) {
    throw new TypeError("persisted Order configuration differs from the active runtime");
  }
  return state;
};

export const agentInstructionsState = (owner: CoordinatorRuntimeOwner): ProjectAgentInstructionsState => {
  if (owner.settingsMutationActive) {
    throw new TypeError("Settings configuration is currently changing");
  }
  return readAgentInstructionsState(owner.current.stateRoot);
};

/**
 * SD02/D05.7: read-only packaged source-record catalog for the Settings/HTTP
 * consumer. It is the same immutable resource the shell config owner validates
 * and the browser imports; this accessor owns no Settings state and performs no
 * config, account or workflow mutation.
 */
export const agentSkillLibraryState = (): Readonly<{
  catalog: AgentSkillLibraryCatalog;
  sha256: Sha256;
}> => ({
  catalog: readAgentSkillLibrary(),
  sha256: agentSkillLibrarySha256(),
});

/**
 * D06.4/S-03: read-only, exact-Project readiness. This is a thin projection of
 * S-04/a's single `projectInstructionModelReadiness` matcher; it never builds a
 * second readiness rule. Both the ProjectId and its canonical Git root fence
 * the projection so another READY Project's selection cannot leak in.
 */
export const agentInstructionsModelReadiness = (
  owner: CoordinatorRuntimeOwner,
  projectId: ProjectId,
  repositoryRoot: string,
): InstructionModelReadiness =>
  projectInstructionModelReadiness(owner.current, agentInstructionsState(owner).configuration, {
    projectId,
    repositoryRoot: AbsoluteDirectoryPathSchema.parse(repositoryRoot),
  });

type ConditionalSelector = Readonly<{ skillId: string; projectId: string; concernId?: string }>;

const selectorKey = (selector: ConditionalSelector): string =>
  JSON.stringify([selector.skillId, selector.projectId, selector.concernId ?? null]);

// settings-readiness still exposes its historical config projection at this
// boundary; the live states it returns are derived only from repositoryRoots.
const readConnectedStates = (config: OrderConfigV5, runtime?: CoordinatorRuntime) =>
  connectedRepositoryStates(config as unknown as Parameters<typeof connectedRepositoryStates>[0], runtime);

const readReadyRoots = (config: OrderConfigV5) =>
  readyRepositoryRoots(config as unknown as Parameters<typeof readyRepositoryRoots>[0]);

/**
 * The live READY registry is the only admission source: a canonical Git root
 * plus the exact ProjectId its validated manifest declares. A ProjectId reused
 * from another root cannot match, and a disconnected/ATTENTION root is absent.
 */
const readyProjectRegistry = async (config: OrderConfigV5): Promise<Map<ProjectId, string>> => {
  const ready = new Map<ProjectId, string>();
  for (const state of await readConnectedStates(config)) {
    if (state.status === "READY" && state.projectId !== null && !ready.has(state.projectId)) {
      ready.set(state.projectId, state.repositoryRoot);
    }
  }
  return ready;
};

const assertReadyProjectRow = (
  registry: ReadonlyMap<ProjectId, string>,
  projectId: ProjectId,
  repositoryRoot: string,
): void => {
  const root = registry.get(projectId);
  if (root === undefined) {
    throw new TypeError(`strict v5 Project row requires a configured READY project: ${projectId}`);
  }
  if (root !== repositoryRoot) {
    throw new TypeError(`strict v5 Project row requires the exact canonical Git root: ${projectId}`);
  }
};

/**
 * D05.2a/S-03: a new or changed conditional selector must point at the exact
 * currently READY ProjectId and canonical root, and, for a manifest concern
 * triple, at a concern that root's validated manifest actually declares. An
 * unchanged selector may be retained when its Project disconnects or a concern
 * is renamed; it stays inactive and is never silently rewritten.
 */
export const validateInstructionSelectors = async (
  config: OrderConfigV5,
  current: AgentInstructionsConfigV3,
  proposed: AgentInstructionsConfigV3,
): Promise<void> => {
  const ready = await readyProjectRegistry(config);
  const retained = new Set<string>();
  for (const assignment of current.assignments)
    for (const selector of assignment.conditional) retained.add(selectorKey(selector));
  for (const row of current.projectSettings)
    for (const override of row.assignmentOverrides)
      for (const selector of override.conditional) retained.add(selectorKey(selector));

  const proposedSelectors: readonly { selector: ConditionalSelector; enclosingRoot: string | null }[] = [
    ...proposed.assignments.flatMap((assignment) =>
      assignment.conditional.map((selector) => ({ selector: selector as ConditionalSelector, enclosingRoot: null })),
    ),
    ...proposed.projectSettings.flatMap((row) =>
      row.assignmentOverrides.flatMap((override) =>
        override.conditional.map((selector) => ({
          selector: selector as ConditionalSelector,
          enclosingRoot: row.repositoryRoot,
        })),
      ),
    ),
  ];

  const manifests = new Map<string, Awaited<ReturnType<typeof loadValidatedProjectManifest>>>();
  for (const { selector, enclosingRoot } of proposedSelectors) {
    if (retained.has(selectorKey(selector))) continue;
    const readyRoot = ready.get(selector.projectId as ProjectId);
    if (readyRoot === undefined) {
      throw new TypeError(
        `conditional instruction selector requires a configured READY project: ${selector.projectId}`,
      );
    }
    if (enclosingRoot !== null && enclosingRoot !== readyRoot) {
      throw new TypeError(
        `conditional instruction selector requires the exact canonical Git root: ${selector.projectId}`,
      );
    }
    if (selector.concernId === undefined) continue;
    let manifest = manifests.get(readyRoot);
    if (manifest === undefined) {
      manifest = await loadValidatedProjectManifest(readyRoot);
      manifests.set(readyRoot, manifest);
    }
    if (!Object.hasOwn(manifest.concerns, selector.concernId)) {
      throw new TypeError(`conditional instruction selector requires an exact manifest concern: ${selector.concernId}`);
    }
  }
};

/** The one authenticated instruction PUT shape: a whole v3 document + expected SHA. */
export type ProjectAgentInstructionsPut = Readonly<{
  configuration: AgentInstructionsConfigV3;
  expectedSha256: Sha256;
}>;

const changedProjectRows = (
  current: AgentInstructionsConfigV3,
  proposed: AgentInstructionsConfigV3,
): readonly ProjectWorkflowSettings[] => {
  const prior = new Map(current.projectSettings.map((row) => [row.projectId, row]));
  return proposed.projectSettings.filter((row) => {
    const saved = prior.get(row.projectId);
    return saved === undefined || JSON.stringify(saved) !== JSON.stringify(row);
  });
};

const assertRowsAdmitted = (
  registry: ReadonlyMap<ProjectId, string>,
  rows: readonly ProjectWorkflowSettings[],
): void => {
  for (const row of rows) assertReadyProjectRow(registry, row.projectId, row.repositoryRoot);
};

const assertRowModelsAvailable = (
  rows: readonly ProjectWorkflowSettings[],
  models: readonly OpenCodeModelRef[],
): void => {
  for (const row of rows) {
    const selected = [row.defaultModel, ...row.assignmentModels.map((entry) => entry.model)].filter(
      (model): model is OpenCodeModelRef => model !== null,
    );
    for (const model of selected) {
      if (!models.some((entry) => entry.providerID === model.providerID && entry.id === model.id)) {
        throw new TypeError("selected OpenCode model is not currently available");
      }
    }
  }
};

/** Validate and persist a whole-document instruction edit under the existing Settings exclusion. */
export const saveAgentInstructionsExpected = async (
  owner: CoordinatorRuntimeOwner,
  input: ProjectAgentInstructionsPut,
): Promise<ProjectAgentInstructionsState> => {
  const runtime = owner.current;
  requireRuntimeInfrastructureSound(runtime);
  if (
    owner.settingsMutationActive ||
    runtime.tickActive ||
    runtime.operatorMutations.size !== 0 ||
    runtime.openCodeAccountMutationActive ||
    runtime.openCodeAccountLogin !== null ||
    runtime.activeAccountControls.size !== 0 ||
    runtime.pendingAccountControlOperations !== 0
  ) {
    throw new TypeError("Settings configuration is currently changing or work is being admitted");
  }
  owner.settingsMutationActive = true;
  try {
    const current = readAgentInstructionsState(runtime.stateRoot);
    // D05.7: a new curated addition must equal its reviewed packaged record;
    // curated skills already adopted in `current` may keep local edits. No
    // awaited catalog/account observation or mutation precedes this check.
    assertInstructionCatalogIntegrity(input.configuration, current.configuration);
    const loadedConfig = readOrderConfigState(runtime.stateRoot);
    if (JSON.stringify(loadedConfig.config) !== JSON.stringify(runtime.config)) {
      throw new TypeError("persisted Order configuration differs from the active runtime");
    }
    if (current.sha256 !== input.expectedSha256) {
      throw new TypeError("Order agent instructions changed since they were loaded");
    }
    const changed = changedProjectRows(current.configuration, input.configuration);

    // First async preflight: the live READY registry and exact manifest concerns.
    assertRowsAdmitted(await readyProjectRegistry(loadedConfig.config), changed);
    await validateInstructionSelectors(loadedConfig.config, current.configuration, input.configuration);

    // Second async preflight: the common account/provider catalog.
    if (changed.length !== 0) {
      const account = await openCodeAccountState(runtime);
      if (
        account.activeAccountId === null ||
        usableActiveOpenCodeAccount(account.accounts)?.id !== account.activeAccountId
      ) {
        throw new TypeError("selected OpenCode model requires a usable active account");
      }
      assertRowModelsAvailable(changed, await availableOpenCodeModels(owner));
      const confirmed = await openCodeAccountState(runtime);
      if (
        confirmed.activeAccountId !== account.activeAccountId ||
        usableActiveOpenCodeAccount(confirmed.accounts)?.id !== account.activeAccountId
      ) {
        throw new TypeError("OpenCode account changed during Settings validation");
      }
    }

    // Re-prove every admission after the awaits: no changed row may become
    // effective against a stale registry, config, account or instruction SHA.
    assertRowsAdmitted(await readyProjectRegistry(loadedConfig.config), changed);
    await validateInstructionSelectors(loadedConfig.config, current.configuration, input.configuration);
    const confirmedConfig = readOrderConfigState(runtime.stateRoot);
    if (
      owner.current !== runtime ||
      runtime.tickActive ||
      runtime.openCodeAccountMutationActive ||
      runtime.openCodeAccountLogin !== null ||
      confirmedConfig.sha256 !== loadedConfig.sha256 ||
      JSON.stringify(confirmedConfig.config) !== JSON.stringify(loadedConfig.config)
    ) {
      throw new TypeError("Order configuration changed during Settings validation");
    }
    if (readAgentInstructionsState(runtime.stateRoot).sha256 !== input.expectedSha256) {
      throw new TypeError("Order agent instructions changed since they were loaded");
    }
    const written = writeAgentInstructionsExpected(runtime.stateRoot, input.expectedSha256, input.configuration);
    if (written === null) {
      throw new TypeError("Order agent instructions changed since they were loaded");
    }
    return written;
  } finally {
    owner.settingsMutationActive = false;
  }
};

/** One exact Project model row mutation; the only productive model writer. */
export type ProjectModelMutation = Readonly<{
  projectId: ProjectId;
  repositoryRoot: string;
  expectedInstructionSha256: Sha256;
  defaultModel?: OpenCodeModelRef | null;
  assignmentModels?: readonly InstructionAssignmentModelRef[];
}>;

export const setProjectModel = async (
  owner: CoordinatorRuntimeOwner,
  input: ProjectModelMutation,
): Promise<ProjectAgentInstructionsState> => {
  const current = agentInstructionsState(owner);
  const repositoryRoot = AbsoluteDirectoryPathSchema.parse(input.repositoryRoot);
  const index = current.configuration.projectSettings.findIndex(
    (row) => row.projectId === input.projectId && row.repositoryRoot === repositoryRoot,
  );
  const base: ProjectWorkflowSettings =
    index < 0
      ? ProjectWorkflowSettingsSchema.parse({
          projectId: input.projectId,
          repositoryRoot,
          defaultModel: null,
          assignmentOverrides: [],
          assignmentModels: [],
          promptOverrides: [],
          skillOverrides: [],
        })
      : current.configuration.projectSettings[index]!;
  const row = ProjectWorkflowSettingsSchema.parse({
    ...base,
    ...(input.defaultModel === undefined ? {} : { defaultModel: input.defaultModel }),
    ...(input.assignmentModels === undefined ? {} : { assignmentModels: input.assignmentModels }),
  });
  const projectSettings = [...current.configuration.projectSettings];
  if (index < 0) projectSettings.push(row);
  else projectSettings[index] = row;
  const configuration = AgentInstructionsConfigV3Schema.parse({ ...current.configuration, projectSettings });
  return saveAgentInstructionsExpected(owner, {
    configuration,
    expectedSha256: input.expectedInstructionSha256,
  });
};

const assertNoOverlap = (repositories: readonly string[], references: readonly string[]): void => {
  for (const repository of repositories) {
    for (const reference of references) {
      if (
        canonicalAbsolutePathIsWithinRoot(repository, reference) ||
        canonicalAbsolutePathIsWithinRoot(reference, repository)
      ) {
        throw new TypeError("target repository and STAGE reference root must remain path-disjoint");
      }
    }
  }
};

const beginSettingsMutation = (owner: CoordinatorRuntimeOwner): CoordinatorRuntime => {
  const runtime = owner.current;
  requireRuntimeInfrastructureSound(runtime);
  if (owner.settingsMutationActive) {
    throw new TypeError("Settings configuration mutation is already active");
  }
  if (runtime.tickActive || runtime.operatorMutations.size !== 0 || runtime.repositorySourceEffects.size !== 0) {
    throw new TypeError("Settings configuration mutation is blocked while coordinator work is being admitted");
  }
  if (loadWorkItems(runtime.database).some((item) => pendingStageSave(runtime, item.id) !== null))
    throw new TypeError("Settings configuration mutation is blocked by unresolved stage Save");
  if (activeRunExists(runtime)) {
    throw new TypeError("Settings configuration mutation is blocked while an Order Run is active");
  }
  if (runtime.openCodeAccountLogin !== null) {
    throw new TypeError("Settings configuration mutation is blocked while OpenCode login is active");
  }
  if (
    runtime.openCodeAccountMutationActive ||
    runtime.activeAccountControls.size !== 0 ||
    runtime.pendingAccountControlOperations !== 0
  ) {
    throw new TypeError("Settings configuration mutation is blocked while OpenCode account control is active");
  }
  owner.settingsMutationActive = true;
  return runtime;
};

export const updateRepositoryGitIdentity = async (
  owner: CoordinatorRuntimeOwner,
  input: UpdateRepositoryGitIdentity,
): Promise<ConnectedRepositoryState> => {
  const command = UpdateRepositoryGitIdentitySchema.parse(input);
  const runtime = beginSettingsMutation(owner);
  try {
    const current = readOrderConfigState(runtime.stateRoot);
    if (
      current.sha256 !== command.expectedConfigSha256 ||
      JSON.stringify(current.config) !== JSON.stringify(runtime.config)
    )
      throw new TypeError("Order configuration changed since it was loaded");
    if (!current.config.repositoryRoots.includes(command.repositoryRoot))
      throw new TypeError("configured repository does not exist");
    const observed = await repairRepositoryLocalIdentity(
      command.repositoryRoot,
      command.expectedGitIdentity,
      command.authorName,
      command.authorEmail,
    );
    const confirmedConfig = readOrderConfigState(runtime.stateRoot);
    if (
      confirmedConfig.sha256 !== current.sha256 ||
      JSON.stringify(confirmedConfig.config) !== JSON.stringify(current.config)
    ) {
      try {
        await restoreRepositoryLocalIdentity(command.repositoryRoot, command.expectedGitIdentity, observed);
      } catch (restoreError) {
        throw new AggregateError(
          [new TypeError("Order configuration changed during Git identity repair"), restoreError],
          "Git identity repair recovery is unproved",
        );
      }
      throw new TypeError("Order configuration changed during Git identity repair");
    }
    const state = await repositoryState(command.repositoryRoot);
    if (JSON.stringify(state.gitIdentity) !== JSON.stringify(observed))
      throw new TypeError("Git identity changed after repair; inspect repository Settings");
    return state;
  } finally {
    owner.settingsMutationActive = false;
  }
};

const proposedRuntime = (current: CoordinatorRuntime, config: OrderConfigV5): CoordinatorRuntime => {
  // The runtime owner's public config projection is still typed against the
  // historical config shape; the document it stores here is strict v5. This
  // boundary assertion is the only v5/runtime bridge and carries no fallback.
  const candidate = createCoordinatorRuntime(
    current.database,
    current.stateRoot,
    current.environment,
    config as unknown as Parameters<typeof createCoordinatorRuntime>[3],
  );
  candidate.openCodeAccountLoginTerminal = current.openCodeAccountLoginTerminal;
  for (const root of current.repositorySourceAttention)
    if (config.repositoryRoots.includes(root)) candidate.repositorySourceAttention.add(root);
  return candidate;
};

export type SettingsActivationResult = Readonly<{
  configState: OrderConfigV5State;
  readiness: InstallationReadiness;
}>;

const activateConfigurationUnlocked = async (
  owner: CoordinatorRuntimeOwner,
  oldRuntime: CoordinatorRuntime,
  expectedConfigSha256: OrderConfigV5State["sha256"],
  proposed: OrderConfigV5,
  requireCandidate: () => Promise<void> = async () => {},
): Promise<SettingsActivationResult> => {
  const oldSchedulerStopped = oldRuntime.schedulerStopped;
  const oldState = readOrderConfigState(oldRuntime.stateRoot);
  let candidate: CoordinatorRuntime | null = null;
  let persisted: OrderConfigV5State | null = null;
  let activationEffectsStarted = false;
  let predecessorDrained = false;

  try {
    if (oldState.sha256 !== expectedConfigSha256) {
      throw new TypeError("Order configuration changed since it was loaded");
    }
    if (JSON.stringify(oldState.config) !== JSON.stringify(oldRuntime.config)) {
      throw new TypeError("persisted Order configuration differs from the active runtime");
    }

    const canonical = OrderConfigV5Schema.parse(proposed);
    const removed = oldRuntime.config.repositoryRoots.filter((root) => !canonical.repositoryRoots.includes(root));
    if (
      removed.some(
        (root) =>
          executionWorkItemExistsForRepository(oldRuntime, root) || activeRunExistsForRepository(oldRuntime, root),
      )
    )
      throw new TypeError("repository disconnect is blocked by signed work or an active Run");
    const candidateRoots = await readReadyRoots(canonical);

    activationEffectsStarted = true;
    await stopCoordinatorScheduler(oldRuntime);
    requireRuntimeProcessSettlement(oldRuntime);
    predecessorDrained = true;
    candidate = proposedRuntime(oldRuntime, canonical);
    candidate.schedulerStopped = true;
    await requireCandidate();
    await reconcileCoherentRepositorySources(candidate, candidateRoots);
    await requireCandidate();

    const write = writeOrderConfigExpected(oldRuntime.stateRoot, oldState.sha256, canonical);
    if (write.tag === "STALE") {
      throw new TypeError("Order configuration changed during activation");
    }
    persisted = write.state;
    owner.current = candidate;

    const readiness = await installationReadiness(owner);
    await requireCandidate();
    await startCoordinatorScheduler(
      candidate,
      () => runReadyCoordinatorTick(owner),
      () => runReadyCoordinatorTick(owner, true),
    );
    return { configState: persisted, readiness };
  } catch (error) {
    if (!activationEffectsStarted || !predecessorDrained) throw error;
    if (candidate !== null) {
      try {
        await stopCoordinatorScheduler(candidate);
        requireRuntimeProcessSettlement(candidate);
      } catch (drainError) {
        owner.current = candidate;
        throw new AggregateError(
          [error, drainError],
          "Settings activation failed and candidate effect custody remains unproved",
        );
      }
    }
    if (persisted !== null) {
      const restored = writeOrderConfigExpected(oldRuntime.stateRoot, persisted.sha256, oldState.config);
      if (restored.tag !== "UPDATED") {
        throw latchRuntimeInfrastructureFault(
          owner.current,
          new Error("failed to restore Order configuration after activation failure", { cause: error }),
        );
      }
    }
    owner.current = oldRuntime;
    try {
      const oldRoots = await readyRepositoryRoots(oldRuntime.config);
      await reconcileCoherentRepositorySources(oldRuntime, oldRoots);
      if (oldSchedulerStopped) {
        oldRuntime.schedulerStopped = true;
      } else {
        await startCoordinatorScheduler(
          oldRuntime,
          () => runReadyCoordinatorTick(owner),
          async () => ({ result: "NO_WORK", executionTaskId: null, runId: null }),
        );
        requestCoalescedRefill(oldRuntime);
      }
    } catch (recoveryError) {
      throw latchRuntimeInfrastructureFault(
        oldRuntime,
        new AggregateError([error, recoveryError], "Settings activation compensation did not converge"),
      );
    }
    throw error;
  }
};

export const connectRepository = async (
  owner: CoordinatorRuntimeOwner,
  input: ConnectRepository,
): Promise<SettingsActivationResult> => {
  const runtime = beginSettingsMutation(owner);
  let manifestCustody: InstallerManifestCustody | null = null;
  let writtenIdentity: ConnectedRepositoryState["gitIdentity"] = null;
  try {
    const command = ConnectRepositorySchema.parse(input);
    const current = readOrderConfigState(runtime.stateRoot);
    if (
      current.sha256 !== command.expectedConfigSha256 ||
      JSON.stringify(current.config) !== JSON.stringify(runtime.config)
    )
      throw new TypeError("Order configuration changed since it was loaded");
    const root = command.repositoryRoot;
    if ((await proveRepositoryRoot(root)) !== root)
      throw new TypeError("connected repository must be supplied as its exact canonical Git root");
    if (current.config.repositoryRoots.includes(root)) throw new TypeError("repository is already connected");
    for (const other of [
      runtime.stateRoot,
      ...current.config.repositoryRoots,
      ...current.config.projectReferences.flatMap((reference) => reference.referenceRoots),
    ])
      if (canonicalAbsolutePathIsWithinRoot(root, other) || canonicalAbsolutePathIsWithinRoot(other, root))
        throw new TypeError("repository roots must remain path-disjoint");
    const before = await inspectRepositoryCandidate(root);
    if (
      before.projectId === null ||
      before.gitIdentity === null ||
      JSON.stringify(before.gitIdentity) !== JSON.stringify(command.expectedGitIdentity) ||
      before.manifestSha256 !== command.expectedManifestSha256 ||
      before.bootstrapManifestSha256 !== command.createManifestSha256
    )
      throw new TypeError("repository manifest or Git identity changed since consent; inspect again");
    const connected = await readConnectedStates(current.config);
    if (connected.some((state) => state.projectId === before.projectId))
      throw new TypeError("projectId is already connected");
    if (command.createManifestSha256 !== null) {
      const prepared = await prepareProjectRootForInstall(
        root,
        (custody) => {
          manifestCustody = custody;
        },
        undefined,
        command.createManifestSha256,
      );
      if (prepared === null || prepared[1] === null) throw new TypeError("consented manifest was not created");
    }
    const admitted = readProjectManifestSnapshot(root);
    if (
      admitted.sha256 !== (command.expectedManifestSha256 ?? command.createManifestSha256) ||
      admitted.manifest.projectId !== before.projectId
    )
      throw new TypeError("repository manifest changed before activation");
    writtenIdentity = await repairRepositoryLocalIdentity(
      root,
      command.expectedGitIdentity,
      command.authorName,
      command.authorEmail,
    );
    const proposed = OrderConfigV5Schema.parse({
      ...current.config,
      repositoryRoots: [...current.config.repositoryRoots, root],
    });
    const requireCandidate = async (): Promise<void> => {
      const observed = (await readConnectedStates(proposed)).find((state) => state.repositoryRoot === root);
      if (
        observed?.status !== "READY" ||
        observed.projectId !== admitted.manifest.projectId ||
        observed.manifestSha256 !== admitted.sha256 ||
        JSON.stringify(observed.gitIdentity) !== JSON.stringify(writtenIdentity)
      )
        throw new TypeError("repository setup drifted before configuration activation");
    };
    await requireCandidate();
    return await activateConfigurationUnlocked(
      owner,
      runtime,
      command.expectedConfigSha256,
      proposed,
      requireCandidate,
    );
  } catch (error) {
    const recovery: unknown[] = [];
    let canRestore = false;
    try {
      const persisted = readOrderConfigState(runtime.stateRoot);
      canRestore =
        owner.current === runtime &&
        persisted.sha256 === input.expectedConfigSha256 &&
        !persisted.config.repositoryRoots.includes(input.repositoryRoot);
    } catch (failure) {
      recovery.push(failure);
    }
    if ((writtenIdentity !== null || manifestCustody !== null) && !canRestore)
      recovery.push(
        new TypeError("configuration activation state is uncertain; retained setup effects for explicit recovery"),
      );
    if (canRestore) {
      if (writtenIdentity !== null) {
        try {
          await restoreRepositoryLocalIdentity(input.repositoryRoot, input.expectedGitIdentity, writtenIdentity);
        } catch (failure) {
          recovery.push(failure);
        }
      }
      if (manifestCustody !== null) {
        try {
          restoreInstallerManifest(manifestCustody);
        } catch (failure) {
          recovery.push(failure);
        }
      }
    }
    if (recovery.length > 0)
      throw new AggregateError(
        [error, ...recovery],
        `repository setup recovery incomplete: ${recovery.map(String).join("; ")}`,
      );
    throw error;
  } finally {
    owner.settingsMutationActive = false;
  }
};

export const disconnectRepository = async (
  owner: CoordinatorRuntimeOwner,
  input: DisconnectRepository,
): Promise<SettingsActivationResult> => {
  const runtime = beginSettingsMutation(owner);
  try {
    const current = readOrderConfigState(runtime.stateRoot);
    if (
      current.sha256 !== input.expectedConfigSha256 ||
      JSON.stringify(current.config) !== JSON.stringify(runtime.config)
    ) {
      throw new TypeError("Order configuration changed since it was loaded");
    }
    if (!current.config.repositoryRoots.includes(input.repositoryRoot)) {
      throw new TypeError("configured repository does not exist");
    }
    return await activateConfigurationUnlocked(
      owner,
      runtime,
      input.expectedConfigSha256,
      OrderConfigV5Schema.parse({
        ...current.config,
        repositoryRoots: current.config.repositoryRoots.filter((root) => root !== input.repositoryRoot),
      }),
    );
  } finally {
    owner.settingsMutationActive = false;
  }
};

/** One exact Project reference grant row mutation; no installation-global path. */
export type ProjectReferenceMutation = Readonly<{
  projectId: ProjectId;
  repositoryRoot: string;
  expectedConfigSha256: Sha256;
  referenceRoots: readonly string[];
}>;

/**
 * S-03: the only productive external-reference writer. It changes exactly one
 * projectReferences row, through the one OrderConfig activation owner, and
 * re-proves the exact READY ProjectId/canonical root after every async
 * preflight. An unrelated Project's grant and all inactive saved rows remain
 * byte-identical; a stale SHA, reused root or absent registration writes nothing.
 */
export const setProjectReferenceRoots = async (
  owner: CoordinatorRuntimeOwner,
  input: ProjectReferenceMutation,
): Promise<SettingsActivationResult> => {
  const runtime = beginSettingsMutation(owner);
  try {
    const current = readOrderConfigState(runtime.stateRoot);
    if (
      current.sha256 !== input.expectedConfigSha256 ||
      JSON.stringify(current.config) !== JSON.stringify(runtime.config)
    ) {
      throw new TypeError("Order configuration changed since it was loaded");
    }
    const repositoryRoot = AbsoluteDirectoryPathSchema.parse(input.repositoryRoot);
    assertReadyProjectRow(await readyProjectRegistry(current.config), input.projectId, repositoryRoot);

    const references = proveConfiguredDirectoryRoots(input.referenceRoots);
    const otherGrants = current.config.projectReferences
      .filter((row) => !(row.projectId === input.projectId && row.repositoryRoot === repositoryRoot))
      .flatMap((row) => row.referenceRoots);
    assertNoOverlap([...current.config.repositoryRoots, ...otherGrants], references);
    for (const reference of references) {
      if (canonicalAbsolutePathIsWithinRoot(runtime.stateRoot, reference)) {
        throw new TypeError("project reference root must remain path-disjoint from the state root");
      }
    }

    const index = current.config.projectReferences.findIndex(
      (row) => row.projectId === input.projectId && row.repositoryRoot === repositoryRoot,
    );
    const row = ProjectReferenceSchema.parse({
      projectId: input.projectId,
      repositoryRoot,
      referenceRoots: references,
    });
    const projectReferences = [...current.config.projectReferences];
    if (index < 0) projectReferences.push(row);
    else projectReferences[index] = row;
    const proposed = OrderConfigV5Schema.parse({ ...current.config, projectReferences });

    const requireCandidate = async (): Promise<void> => {
      const registry = await readyProjectRegistry(proposed);
      assertReadyProjectRow(registry, input.projectId, repositoryRoot);
      const observed = (await readConnectedStates(proposed)).find((state) => state.repositoryRoot === repositoryRoot);
      if (observed?.status !== "READY" || observed.projectId !== input.projectId) {
        throw new TypeError("Project reference grant requires the exact READY Project/root");
      }
    };
    await requireCandidate();
    return await activateConfigurationUnlocked(owner, runtime, input.expectedConfigSha256, proposed, requireCandidate);
  } finally {
    owner.settingsMutationActive = false;
  }
};

export const reconcileCoherentRepositorySources = async (
  runtime: CoordinatorRuntime,
  roots: readonly string[],
): Promise<void> => {
  // A configured root omitted by structural preflight must not expose its
  // persisted paths as current simply because no reconciliation was attempted.
  for (const root of runtime.config.repositoryRoots) {
    if (!roots.includes(root)) runtime.repositorySourceAttention.add(root);
  }
  for (const root of roots) {
    try {
      await recoverStageSavesForRepository(runtime, root);
      await reconcileSources(runtime, [root]);
      requireSelectedRepositorySourcePaths(runtime, root);
      runtime.repositorySourceAttention.delete(root);
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      if (runtime.infrastructureFault !== null) throw error;
      runtime.repositorySourceAttention.add(root);
      console.error("Repository source convergence is required", root, error);
    }
  }
};

export const reconcileExactRepositorySources = async (
  owner: CoordinatorRuntimeOwner,
  repositoryRoot: string,
  expectedManifestSha256: string,
): Promise<WorkItemSourceReconciliation> => {
  const runtime = owner.current;
  if (owner.settingsMutationActive || runtime.tickActive || runtime.repositorySourceEffects.has(repositoryRoot))
    throw new TypeError("repository source operation is active");
  const state = (await connectedRepositoryStates(runtime.config)).find(
    (candidate) => candidate.repositoryRoot === repositoryRoot,
  );
  if (
    state?.status !== "READY" ||
    state.manifestSha256 !== expectedManifestSha256 ||
    owner.current !== runtime ||
    owner.settingsMutationActive ||
    runtime.tickActive ||
    runtime.repositorySourceEffects.has(repositoryRoot)
  )
    throw new TypeError("selected repository manifest or source operation changed");
  requireSelectedRepositorySourcePaths(runtime, repositoryRoot, expectedManifestSha256);
  if (repositoryWorkItems(runtime, repositoryRoot).some((item) => runtime.operatorMutations.has(item.id)))
    throw new TypeError("repository source reconciliation conflicts with active work");
  return withRepositorySourceReconciliation(runtime, repositoryRoot, async () => {
    runtime.repositorySourceEffects.add(repositoryRoot);
    try {
      const result = await reconcileSources(runtime, [repositoryRoot], true, repositoryRoot, expectedManifestSha256);
      requireSelectedRepositorySourcePaths(runtime, repositoryRoot, expectedManifestSha256);
      runtime.repositorySourceAttention.delete(repositoryRoot);
      return result;
    } catch (error) {
      runtime.repositorySourceAttention.add(repositoryRoot);
      rethrowUnprovedInfrastructureFailure(runtime, error);
      throw error;
    } finally {
      runtime.repositorySourceEffects.delete(repositoryRoot);
      if (!runtime.repositorySourceAttention.has(repositoryRoot)) requestCoalescedRefill(runtime);
    }
  });
};

const beginDocumentRootMigration = (owner: CoordinatorRuntimeOwner, repositoryRoot: string): CoordinatorRuntime => {
  const runtime = owner.current;
  requireRuntimeInfrastructureSound(runtime);
  if (owner.settingsMutationActive) {
    throw new TypeError("Settings configuration mutation is already active");
  }
  if (
    runtime.tickActive ||
    runtime.repositorySourceEffects.has(repositoryRoot) ||
    repositoryWorkItems(runtime, repositoryRoot).some((item) => runtime.operatorMutations.has(item.id))
  ) {
    throw new TypeError("WorkItem document-root migration is blocked while repository work is being admitted");
  }
  requireRepositorySourceAvailable(runtime, repositoryRoot);
  requireSelectedRepositorySourcePaths(runtime, repositoryRoot);
  requireRepositoryMutationAvailable(runtime, repositoryRoot, ["."]);
  if (executionWorkItemExistsForRepository(runtime, repositoryRoot)) {
    throw new TypeError("WorkItem document-root migration is blocked while repository signed work is active");
  }
  if (activeRunExistsForRepository(runtime, repositoryRoot)) {
    throw new TypeError("WorkItem document-root migration is blocked while the repository has an active Run");
  }
  if (runtime.openCodeAccountLogin !== null) {
    throw new TypeError("WorkItem document-root migration is blocked while OpenCode login is active");
  }
  if (runtime.openCodeAccountMutationActive) {
    throw new TypeError("WorkItem document-root migration is blocked while OpenCode account state is changing");
  }
  if (runtime.activeAccountControls.size !== 0 || runtime.pendingAccountControlOperations !== 0) {
    throw new TypeError("WorkItem document-root migration is blocked while OpenCode account control is active");
  }
  pauseCoordinatorScheduler(runtime);
  owner.settingsMutationActive = true;
  return runtime;
};

const resumeAfterDocumentRootMigration = async (
  owner: CoordinatorRuntimeOwner,
  runtime: CoordinatorRuntime,
  wasStopped: boolean,
): Promise<void> => {
  if (wasStopped) {
    runtime.schedulerStopped = true;
    return;
  }
  requestCoalescedRefill(runtime);
  await startCoordinatorScheduler(
    runtime,
    () => runReadyCoordinatorTick(owner),
    async () => ({ result: "NO_WORK", executionTaskId: null, runId: null }),
  );
};

export const migrateWorkItemDocumentRoot = async (
  owner: CoordinatorRuntimeOwner,
  input: MigrateWorkItemDocumentRoot,
): Promise<ConnectedRepositoryState> => {
  const command = MigrateWorkItemDocumentRootSchema.parse(input);
  const runtime = owner.current;
  if (!runtime.config.repositoryRoots.includes(command.repositoryRoot)) {
    throw new TypeError("configured repository does not exist");
  }
  const beforeRepository = (await connectedRepositoryStates(runtime.config, runtime)).find(
    (candidate) => candidate.repositoryRoot === command.repositoryRoot,
  );
  if (beforeRepository?.status !== "READY" || beforeRepository.workItemsRoot === null) {
    throw new TypeError("repository must be READY before its WorkItem document root can migrate");
  }
  if (beforeRepository.manifestSha256 !== command.expectedManifestSha256) {
    throw new TypeError("project manifest changed since it was loaded");
  }

  if (owner.current !== runtime) throw new TypeError("configuration changed during document-root admission");
  const activeRuntime = beginDocumentRootMigration(owner, command.repositoryRoot);
  const schedulerWasStopped = activeRuntime.schedulerStopped;
  const performMigration = async (): Promise<ConnectedRepositoryState> => {
    let staged: StagedWorkItemsRootMigration | null = null;
    let sourcePathsMigrated = false;
    let committed = false;

    try {
      const prepared = await prepareWorkItemsRootMigration(
        command.repositoryRoot,
        command.expectedManifestSha256,
        command.targetWorkItemsRoot,
      );
      if (prepared.oldWorkItemsRoot !== beforeRepository.workItemsRoot) {
        throw new TypeError("repository WorkItem root changed during migration admission");
      }

      requireSelectedRepositorySourcePaths(activeRuntime, command.repositoryRoot, command.expectedManifestSha256);
      staged = stageWorkItemsRootMigration(prepared);
      activateWorkItemsRootManifest(staged);

      migrateWorkItemSourcePathsForRepository(
        activeRuntime.database,
        command.repositoryRoot,
        staged.oldWorkItemsRoot,
        staged.targetWorkItemsRoot,
      );
      sourcePathsMigrated = true;

      await verifyWorkItemsRootMigration(staged);
      requireSelectedRepositorySourcePaths(activeRuntime, command.repositoryRoot, staged.afterManifestSha256);
      finalizeWorkItemsRootMigration(staged);
      const afterRepository = await repositoryState(command.repositoryRoot);
      if (
        afterRepository.status !== "READY" ||
        afterRepository.workItemsRoot !== staged.targetWorkItemsRoot ||
        afterRepository.manifestSha256 !== staged.afterManifestSha256
      ) {
        throw new TypeError("document-root migration did not activate one coherent repository state");
      }
      requireSelectedRepositorySourcePaths(activeRuntime, command.repositoryRoot, staged.afterManifestSha256);
      committed = true;
      // Ordinary source and draft effects belong exclusively to the committed root.
      await reconcileSources(
        activeRuntime,
        [command.repositoryRoot],
        false,
        command.repositoryRoot,
        staged.afterManifestSha256,
      );
      requireSelectedRepositorySourcePaths(activeRuntime, command.repositoryRoot, staged.afterManifestSha256);
      activeRuntime.repositorySourceAttention.delete(command.repositoryRoot);
      return afterRepository;
    } catch (error) {
      if (committed) {
        activeRuntime.repositorySourceAttention.add(command.repositoryRoot);
        throw new TypeError(
          "WorkItem document root committed at " +
            command.targetWorkItemsRoot +
            "; source convergence requires recovery: " +
            (error instanceof Error ? error.message : String(error)),
          { cause: error },
        );
      }
      if (staged !== null) {
        // Prove restoration of the physical tree and manifest before returning
        // durable source ownership to it. No ordinary source writes occur here.
        try {
          rollbackWorkItemsRootMigration(staged, () => {
            if (sourcePathsMigrated) {
              migrateWorkItemSourcePathsForRepository(
                activeRuntime.database,
                command.repositoryRoot,
                staged!.targetWorkItemsRoot,
                staged!.oldWorkItemsRoot,
              );
            }
            requireSelectedRepositorySourcePaths(activeRuntime, command.repositoryRoot, staged?.beforeManifestSha256);
          });
        } catch (rollbackError) {
          activeRuntime.repositorySourceAttention.add(command.repositoryRoot);
          throw new AggregateError(
            [error, rollbackError],
            "failed to restore repository bytes and persisted paths after document-root migration failure",
          );
        }
      }
      try {
        requireSelectedRepositorySourcePaths(
          activeRuntime,
          command.repositoryRoot,
          beforeRepository.manifestSha256 ?? undefined,
        );
      } catch (proofError) {
        activeRuntime.repositorySourceAttention.add(command.repositoryRoot);
        throw new AggregateError([error, proofError], "document-root migration compensation remains unproved");
      }
      throw error;
    } finally {
      activeRuntime.repositorySourceEffects.delete(command.repositoryRoot);
    }
  };

  let result: ConnectedRepositoryState;
  let migrationCompleted = false;
  try {
    result = await withRepositoryMutation(activeRuntime, command.repositoryRoot, ["."], async () => {
      activeRuntime.repositorySourceEffects.add(command.repositoryRoot);
      return performMigration();
    });
    migrationCompleted = true;
  } finally {
    owner.settingsMutationActive = false;
    try {
      await resumeAfterDocumentRootMigration(owner, activeRuntime, schedulerWasStopped);
    } catch (rearmError) {
      // A failed migration remains represented by its source-attention state;
      // preserve the original failure while logging the independent rearm issue.
      if (migrationCompleted) throw rearmError;
      console.error("Document-root migration scheduler rearm failed", rearmError);
    }
  }
  return result;
};

export const resumeSchedulerForReadiness = async (owner: CoordinatorRuntimeOwner): Promise<void> => {
  const runtime = owner.current;
  const tick = () => runReadyCoordinatorTick(owner);
  if (!requestCoalescedRefill(runtime) && !runtime.tickActive) {
    await startCoordinatorScheduler(runtime, tick, async () => ({
      result: "NO_WORK",
      executionTaskId: null,
      runId: null,
    }));
  }
};
