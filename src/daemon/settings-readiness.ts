import { existsSync, lstatSync } from "node:fs";
import { join } from "node:path";

import {
  AbsoluteDirectoryPathSchema,
  admittedGitIdentityValue,
  type ConnectedRepositoryState,
  type InstallationReadiness,
  InstallationReadinessSchema,
  type InstructionStage,
  InstructionStageSchema,
  type OpenCodeModelRef,
  type OrderConfigV5,
  type ProjectId,
  type ProjectProductiveReadiness,
  type ProjectProductiveReadinessBlocker,
  type RunRole,
  type WorkItem,
  type WorkItemId,
  type WorkItemKind,
} from "../core/contracts.ts";
import { assignmentKey, projectModelReadiness } from "../core/agent-instructions.ts";
import { workItemKindForSchema } from "../core/work-item-source.ts";
import { readAgentInstructionsState } from "../shell/agent-instructions-config.ts";
import { readCurrentOrderAuthorityCatalog } from "../shell/authority-catalog.ts";
import { proveConfiguredDirectoryRoots } from "../shell/config.ts";
import { repositoryLocalIdentity } from "../shell/documentation-git";
import { usableActiveOpenCodeAccount } from "../shell/opencode.ts";
import { listAvailableOpenCodeModels } from "../shell/opencode-account";
import { inspectProjectManifestBootstrap, readProjectManifestSnapshot } from "../shell/project.ts";
import { isRepositoryUnavailableFailure, proveRepositoryRoot } from "../shell/repository.ts";
import { loadWorkItems } from "../shell/sqlite.ts";
import { isWorkItemRootAccessFailure } from "../shell/work-item-source.ts";
import { openCodeAccountState } from "./opencode-account.ts";
import {
  type CoordinatorRuntime,
  type CoordinatorRuntimeOwner,
  requireRepositorySourceAvailable,
  requireRuntimeInfrastructureSound,
  retainUnprovedProcessSettlement,
} from "./runtime.ts";
import { requireSelectedRepositorySourcePaths } from "./source-observation.ts";

/**
 * S-03/LEG-I05: the one operation identity an affected-stage admission checks.
 * An unrelated stage/role/QA assignment or a retained historical model is never
 * a claim for this operation.
 */
export type ProjectOperationKey = Readonly<{
  kind: WorkItemKind;
  stage: InstructionStage;
  role: RunRole;
  qa: boolean;
}>;

/**
 * The exact STAGE operation a pre-signoff WorkItem Run would bind, or null for
 * a WorkItem outside the instruction-stage set. A WorkItem not yet at an
 * instruction stage has no exact operation claim; admission then falls back to
 * the Project's own default model, never to an unrelated assignment.
 */
export const stageOperationForWorkItem = (workItem: WorkItem): ProjectOperationKey | null => {
  const stage = InstructionStageSchema.safeParse(workItem.stage === "IDEA" ? "R1" : workItem.stage);
  if (!stage.success) return null;
  return {
    kind: workItemKindForSchema(workItem.schemaId),
    stage: stage.data,
    role: "STAGE",
    qa: false,
  };
};

/**
 * Current-format, name-neutral governed-manifest conflict refusal. The shell
 * project owner is the single rule: any noncanonical `.toml` carrying a
 * `projectId` at the repository root is an unsanctioned governed manifest. It
 * must be refused in ATTENTION, never offered as bootstrap material, so no
 * predecessor-name probe is needed here.
 */
const governedManifestConflict = (repositoryRoot: string): boolean => {
  try {
    readProjectManifestSnapshot(repositoryRoot);
    return false;
  } catch (error) {
    return error instanceof TypeError && error.message.includes("conflicting governed project manifest");
  }
};

export const repositoryState = async (
  repositoryRoot: string,
  inspectCandidate = false,
): Promise<ConnectedRepositoryState> => {
  let gitIdentity: ConnectedRepositoryState["gitIdentity"] = null;
  if (!existsSync(repositoryRoot)) {
    return {
      repositoryRoot,
      status: "ATTENTION",
      projectId: null,
      workItemsRoot: null,
      manifestSha256: null,
      gitIdentity,
      bootstrapManifestSha256: null,
      attention: ["REPOSITORY_UNAVAILABLE"],
    };
  }

  try {
    const proven = await proveRepositoryRoot(repositoryRoot);
    if (proven !== repositoryRoot) {
      return {
        repositoryRoot,
        status: "ATTENTION",
        projectId: null,
        workItemsRoot: null,
        manifestSha256: null,
        gitIdentity,
        bootstrapManifestSha256: null,
        attention: ["REPOSITORY_IDENTITY_INVALID"],
      };
    }
  } catch (error) {
    return {
      repositoryRoot,
      status: "ATTENTION",
      projectId: null,
      workItemsRoot: null,
      manifestSha256: null,
      gitIdentity,
      bootstrapManifestSha256: null,
      attention: [isRepositoryUnavailableFailure(error) ? "REPOSITORY_UNAVAILABLE" : "REPOSITORY_IDENTITY_INVALID"],
    };
  }

  try {
    gitIdentity = await repositoryLocalIdentity(repositoryRoot);
  } catch {
    /* unavailable observation, not structural failure */
  }
  const manifestPath = join(repositoryRoot, "pontivus-order.toml");
  const manifest = lstatSync(manifestPath, { throwIfNoEntry: false });
  // Current-format, name-neutral refusal: a conflicting governed manifest is
  // never treated as a missing manifest or as bootstrap-eligible material.
  if (manifest === undefined && governedManifestConflict(repositoryRoot)) {
    return {
      repositoryRoot,
      status: "ATTENTION",
      projectId: null,
      workItemsRoot: null,
      manifestSha256: null,
      gitIdentity,
      bootstrapManifestSha256: null,
      attention: ["PROJECT_MANIFEST_INVALID"],
    };
  }
  if (manifest === undefined) {
    let bootstrap: Awaited<ReturnType<typeof inspectProjectManifestBootstrap>> | null = null;
    if (inspectCandidate) {
      try {
        bootstrap = await inspectProjectManifestBootstrap(repositoryRoot);
      } catch {
        /* no eligible bootstrap */
      }
    }
    return {
      repositoryRoot,
      status: "ATTENTION",
      projectId: bootstrap?.manifest.projectId ?? null,
      workItemsRoot: bootstrap?.manifest.workItems.root ?? null,
      manifestSha256: null,
      gitIdentity,
      bootstrapManifestSha256: bootstrap?.sha256 ?? null,
      attention: ["PROJECT_MANIFEST_MISSING"],
    };
  }
  if (manifest.isFile() !== true) {
    return {
      repositoryRoot,
      status: "ATTENTION",
      projectId: null,
      workItemsRoot: null,
      manifestSha256: null,
      gitIdentity,
      bootstrapManifestSha256: null,
      attention: ["PROJECT_MANIFEST_INVALID"],
    };
  }

  try {
    const snapshot = readProjectManifestSnapshot(repositoryRoot);
    return {
      repositoryRoot,
      status: "READY",
      projectId: snapshot.manifest.projectId,
      workItemsRoot: snapshot.manifest.workItems.root,
      manifestSha256: snapshot.sha256,
      gitIdentity,
      bootstrapManifestSha256: null,
      attention: [],
    };
  } catch (error) {
    const workItemsRootInvalid =
      isWorkItemRootAccessFailure(error) ||
      (typeof error === "object" &&
        error !== null &&
        "issues" in error &&
        Array.isArray((error as { issues?: unknown }).issues) &&
        (error as { issues: readonly { path?: readonly PropertyKey[] }[] }).issues.some(
          (issue) => issue.path?.[0] === "workItems",
        ));
    return {
      repositoryRoot,
      status: "ATTENTION",
      projectId: null,
      workItemsRoot: null,
      manifestSha256: null,
      gitIdentity,
      bootstrapManifestSha256: null,
      attention: [workItemsRootInvalid ? "WORKITEM_ROOT_INVALID" : "PROJECT_MANIFEST_INVALID"],
    };
  }
};

export const inspectRepositoryCandidate = async (root: string): Promise<ConnectedRepositoryState> =>
  repositoryState(AbsoluteDirectoryPathSchema.parse(root), true);

export const connectedRepositoryStates = async (
  config: OrderConfigV5,
  runtime?: CoordinatorRuntime,
): Promise<readonly ConnectedRepositoryState[]> => {
  const states = await Promise.all(
    config.repositoryRoots.map(async (root) => {
      const state = await repositoryState(root);
      if (runtime === undefined || state.status !== "READY") return state;
      try {
        requireRepositorySourceAvailable(runtime, root);
        requireSelectedRepositorySourcePaths(runtime, root, state.manifestSha256 ?? undefined);
        return state;
      } catch {
        return { ...state, status: "ATTENTION" as const, attention: ["WORKITEM_ROOT_INVALID" as const] };
      }
    }),
  );
  const counts = new Map<string, number>();
  for (const state of states) {
    if (state.projectId !== null) {
      counts.set(state.projectId, (counts.get(state.projectId) ?? 0) + 1);
    }
  }
  return states.map((state) =>
    state.projectId !== null && (counts.get(state.projectId) ?? 0) > 1
      ? {
          repositoryRoot: state.repositoryRoot,
          status: "ATTENTION" as const,
          projectId: null,
          workItemsRoot: null,
          manifestSha256: null,
          gitIdentity: state.gitIdentity,
          bootstrapManifestSha256: null,
          attention: ["PROJECT_MANIFEST_INVALID" as const],
        }
      : state,
  );
};

export const readyRepositoryRoots = async (
  config: OrderConfigV5,
  runtime?: CoordinatorRuntime,
): Promise<readonly string[]> =>
  (await connectedRepositoryStates(config, runtime))
    .filter((state) => state.status === "READY")
    .map((state) => state.repositoryRoot);

/**
 * S-03: the only reference admission rule is the target Project's exact v5
 * grant. There is no installation-global `referenceRoots` field in the current
 * config and no global fallback that could block an unrelated READY Project.
 */
export const projectReferenceRootsAreReady = (
  config: OrderConfigV5,
  projectId: ProjectId,
  repositoryRoot: string,
): boolean => {
  const grant = config.projectReferences.find(
    (row) => row.projectId === projectId && row.repositoryRoot === repositoryRoot,
  );
  if (grant === undefined) return true; // no grant: nothing to admit, not a foreign blocker
  try {
    const proven = proveConfiguredDirectoryRoots(grant.referenceRoots);
    return proven.length === grant.referenceRoots.length && grant.referenceRoots.every((root) => proven.includes(root));
  } catch {
    return false;
  }
};

export const availableOpenCodeModels = async (owner: CoordinatorRuntimeOwner): Promise<readonly OpenCodeModelRef[]> => {
  return observeModelCatalog(owner.current);
};

const observeModelCatalog = async (runtime: CoordinatorRuntime): Promise<readonly OpenCodeModelRef[]> => {
  requireRuntimeInfrastructureSound(runtime);
  runtime.pendingAccountControlOperations++;
  try {
    return await listAvailableOpenCodeModels(runtime.stateRoot, runtime.environment);
  } catch (error) {
    retainUnprovedProcessSettlement(runtime, error);
    throw error;
  } finally {
    runtime.pendingAccountControlOperations--;
  }
};

/**
 * S-03: an absent account, a failed account observation and a failed provider
 * catalog observation are three distinct facts. Only a positive observation of
 * the catalog can prove a selected model unavailable; a failed observation can
 * never be reported as MODEL_INVALID.
 */
const modelAvailable = (catalog: readonly OpenCodeModelRef[], model: OpenCodeModelRef): boolean =>
  catalog.some((entry) => entry.providerID === model.providerID && entry.id === model.id);

export const requireAvailableProjectModel = async (
  runtime: CoordinatorRuntime,
  model: OpenCodeModelRef,
): Promise<void> => {
  const catalog = await observeModelCatalog(runtime).catch(() => null);
  requireRuntimeInfrastructureSound(runtime);
  if (catalog === null)
    throw readinessFailure("OPENCODE_MODEL_OBSERVATION_FAILED", "Could not observe the OpenCode model catalog");
  if (!modelAvailable(catalog, model))
    throw readinessFailure("PROJECT_MODEL_UNAVAILABLE", "Select an available model in Project configuration");
};

const providerReadinessBlockers = async (
  owner: CoordinatorRuntimeOwner,
): Promise<readonly InstallationReadiness["blockers"][number][]> => {
  const runtime = owner.current;
  const blockers: InstallationReadiness["blockers"][number][] = [];
  const accounts = await openCodeAccountState(runtime).catch((error) => {
    retainUnprovedProcessSettlement(runtime, error);
    return null;
  });
  const usableAccount =
    accounts !== null &&
    usableActiveOpenCodeAccount(accounts.accounts)?.id === accounts.activeAccountId &&
    accounts.activeAccountId !== null;

  if (accounts === null) {
    blockers.push("OPENCODE_ACCOUNT_OBSERVATION_FAILED");
  } else if (!usableAccount) {
    blockers.push("OPENCODE_ACCOUNT_REQUIRED");
  }

  return blockers;
};

export type ProductiveBlocker = InstallationReadiness["blockers"][number] | ProjectProductiveReadinessBlocker;

export const projectProductiveBlockers = async (
  owner: CoordinatorRuntimeOwner,
  projectId: ProjectId,
  repositoryRoot: string,
  operation?: ProjectOperationKey,
): Promise<readonly ProductiveBlocker[]> => {
  const runtime = owner.current;
  const canonicalRoot = AbsoluteDirectoryPathSchema.parse(repositoryRoot);
  if (operation === undefined) return [];
  const blockers: ProductiveBlocker[] = [];
  const config = readAgentInstructionsState(runtime.stateRoot).configuration;
  const project = config.projectSettings.find((row) => row.projectId === projectId);
  if (project === undefined || project.repositoryRoot !== canonicalRoot) return ["PROJECT_CONFIGURATION_REQUIRED"];
  const readiness = projectModelReadiness({ config, projectId, repositoryRoot: canonicalRoot });
  const selected = readiness.assignments.find((entry) => assignmentKey(entry) === assignmentKey(operation));
  if (selected?.selectedModel == null) blockers.push("PROJECT_MODEL_REQUIRED");

  if (operation.role === "STAGE" && !projectReferenceRootsAreReady(runtime.config, projectId, canonicalRoot)) {
    blockers.push("PROJECT_REFERENCE_ROOT_CONFIGURATION_REQUIRES_ATTENTION");
  }
  return [...new Set(blockers)];
};

export const orderAuthorityAvailable = async (): Promise<boolean> =>
  readCurrentOrderAuthorityCatalog().then(
    () => true,
    () => false,
  );

/**
 * P6 §35.3: one row per currently registered, independently verified READY
 * ProjectId + canonical repositoryRoot pair. A repository whose ProjectId
 * cannot be proved stays an ATTENTION repository entry and never becomes a
 * fabricated Project row. Each row is independently classified: a degraded
 * Project A never poisons an unrelated READY Project B, and no Project-only
 * failure is promoted to an installation-global prohibition.
 */
const projectReadinessRows = (
  runtime: CoordinatorRuntime,
  repositories: readonly ConnectedRepositoryState[],
  catalog: readonly OpenCodeModelRef[] | null,
  blockersShared: InstallationReadiness["blockers"][number][],
): readonly ProjectProductiveReadiness[] => {
  const states = repositories.filter((state) => state.status === "READY" && state.projectId !== null);
  if (states.length === 0) return [];
  const { configuration } = readAgentInstructionsState(runtime.stateRoot);
  const registered = states.map((state) =>
    configuration.projectSettings.find(
      (row) => row.projectId === state.projectId && row.repositoryRoot === state.repositoryRoot,
    ),
  );
  if (
    catalog !== null &&
    !registered.some(
      (row) =>
        row !== undefined &&
        ((row.defaultModel !== null && modelAvailable(catalog, row.defaultModel)) ||
          row.assignmentModels.some(({ model }) => modelAvailable(catalog, model))),
    )
  )
    blockersShared.push("MODEL_INVALID");

  return states.map((state, index) => {
    const projectId = state.projectId as ProjectId;
    const repositoryRoot = AbsoluteDirectoryPathSchema.parse(state.repositoryRoot);
    const blockers: ProjectProductiveReadinessBlocker[] = [];

    const project = registered[index];
    if (project === undefined) {
      blockers.push("PROJECT_CONFIGURATION_REQUIRED");
    } else if (project.defaultModel === null) {
      blockers.push("PROJECT_MODEL_REQUIRED");
    } else if (catalog !== null) {
      const defaultModel = project.defaultModel;
      if (!modelAvailable(catalog, defaultModel)) {
        blockers.push("PROJECT_MODEL_UNAVAILABLE");
      }
    }

    if (!projectReferenceRootsAreReady(runtime.config, projectId, repositoryRoot)) {
      blockers.push("PROJECT_REFERENCE_ROOT_CONFIGURATION_REQUIRES_ATTENTION");
    }
    if (
      state.gitIdentity === null ||
      admittedGitIdentityValue(state.gitIdentity.authorNameValues) === null ||
      admittedGitIdentityValue(state.gitIdentity.authorEmailValues) === null
    ) {
      blockers.push("REPOSITORY_GIT_IDENTITY_REQUIRED");
    }

    return {
      projectId,
      repositoryRoot,
      // P6 §35.3: a row is ready only with zero row blockers AND satisfied
      // common provider/authority prerequisites. This is an overview, not the
      // per-operation admission predicate.
      ready: blockers.length === 0 && blockersShared.length === 0,
      blockers: [...new Set(blockers)],
    };
  });
};

export const installationReadiness = async (owner: CoordinatorRuntimeOwner): Promise<InstallationReadiness> => {
  const runtime = owner.current;
  const repositories = await connectedRepositoryStates(runtime.config, runtime);
  const blockers: InstallationReadiness["blockers"][number][] = [];

  if (runtime.config.repositoryRoots.length === 0) {
    blockers.push("REPOSITORY_REQUIRED");
  } else if (!repositories.some((state) => state.status === "READY" && state.projectId !== null)) {
    // Installation-level attention means no admitted READY registered target
    // despite configured roots — not that any one of several repositories is
    // in ATTENTION. See P6 §35.3 scope and classification.
    blockers.push("REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION");
  }

  if (!(await orderAuthorityAvailable())) blockers.push("ORDER_AUTHORITY_REQUIRED");

  const provider = await providerReadinessBlockers(owner);
  blockers.push(...provider);
  let catalog: readonly OpenCodeModelRef[] | null = null;
  if (provider.length === 0 && repositories.some((row) => row.status === "READY" && row.projectId !== null)) {
    catalog = await availableOpenCodeModels(owner).catch(() => null);
    if (catalog === null) blockers.push("OPENCODE_MODEL_OBSERVATION_FAILED");
  }
  const projects = projectReadinessRows(runtime, repositories, catalog, blockers);
  return InstallationReadinessSchema.parse({
    ready: blockers.length === 0,
    blockers,
    projects,
  });
};

/**
 * P6 §34.5: a typed pre-effect refusal. The exact canonical blocker is carried
 * on `orderCode`, never recovered by parsing the message. `classifyHttpFailure`
 * preserves it as the HTTP error code with status 409.
 */
export type OrderReadinessFailure = TypeError & Readonly<{ orderCode: ProductiveBlocker }>;

export const readinessFailure = (code: ProductiveBlocker, message: string): OrderReadinessFailure =>
  Object.assign(new TypeError(message), { orderCode: code });

export const affectedProductiveBlockers = async (
  owner: CoordinatorRuntimeOwner,
  repositoryRoot: string,
  projectId?: ProjectId,
  operation?: ProjectOperationKey,
): Promise<readonly ProductiveBlocker[]> => {
  const runtime = owner.current;
  const blockers: ProductiveBlocker[] = [];
  if (!runtime.config.repositoryRoots.includes(repositoryRoot)) {
    blockers.push("REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION");
  } else {
    const state = (await connectedRepositoryStates(runtime.config, runtime)).find(
      (candidate) => candidate.repositoryRoot === repositoryRoot,
    );
    if (state?.status !== "READY" || (projectId !== undefined && state.projectId !== projectId)) {
      blockers.push("REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION");
    }
  }
  if (!(await orderAuthorityAvailable())) blockers.push("ORDER_AUTHORITY_REQUIRED");
  // Only the target Project's own grant/selection is checked. An unrelated
  // configured root or Project needing attention never blocks this Project.
  if (projectId !== undefined) {
    blockers.push(...(await projectProductiveBlockers(owner, projectId, repositoryRoot, operation)));
  }
  if (blockers.length === 0) blockers.push(...(await providerReadinessBlockers(owner)));
  return [...new Set(blockers)];
};

export const requireStageRunReadiness = async (
  owner: CoordinatorRuntimeOwner,
  workItemId: WorkItemId,
): Promise<void> => {
  if (owner.settingsMutationActive) {
    throw new TypeError("productive work is blocked while Settings configuration is changing");
  }
  const workItem = loadWorkItems(owner.current.database).find((candidate) => candidate.id === workItemId);
  if (workItem === undefined) throw new TypeError("WorkItem does not exist");
  const blockers = await affectedProductiveBlockers(
    owner,
    workItem.repositoryRoot,
    workItem.projectId,
    stageOperationForWorkItem(workItem) ?? undefined,
  );
  if (blockers.length !== 0) {
    throw readinessFailure(blockers[0], `productive stage work requires readiness: ${blockers.join(",")}`);
  }
};

export const executionReadyRepositoryRoots = async (
  owner: CoordinatorRuntimeOwner,
  structuralRoots?: readonly string[],
): Promise<readonly string[]> => {
  if (!(await orderAuthorityAvailable())) return [];
  const readyRoots = structuralRoots ?? (await readyRepositoryRoots(owner.current.config, owner.current));
  if (readyRoots.length === 0) return [];
  const providerBlockers = await providerReadinessBlockers(owner);
  return providerBlockers.length === 0 ? readyRoots : [];
};

export const requireExecutionReadiness = async (
  owner: CoordinatorRuntimeOwner,
  target?: Readonly<{ projectId: ProjectId; repositoryRoot: string; operation?: ProjectOperationKey }>,
): Promise<readonly string[]> => {
  if (owner.settingsMutationActive) {
    throw new TypeError("productive work is blocked while Settings configuration is changing");
  }
  if (target === undefined) {
    const roots = await executionReadyRepositoryRoots(owner);
    if (roots.length === 0)
      throw new TypeError("productive execution requires a ready repository and OpenCode account");
    return roots;
  }
  const blockers = await affectedProductiveBlockers(owner, target.repositoryRoot, target.projectId, target.operation);
  if (blockers.length !== 0)
    throw readinessFailure(blockers[0], `Target Project requires readiness: ${blockers.join(", ")}`);
  return [target.repositoryRoot];
};
