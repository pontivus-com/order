import { existsSync, lstatSync } from "node:fs";
import { join } from "node:path";

import {
  AbsoluteDirectoryPathSchema,
  admittedGitIdentityValue,
  type ConnectedRepositoryState,
  type InstallationReadiness,
  InstallationReadinessSchema,
  type OpenCodeModelRef,
  type OrderConfig,
  type WorkItemId,
} from "../core/contracts.ts";
import { readCurrentOrderAuthorityCatalog } from "../shell/authority-catalog.ts";
import { proveConfiguredDirectoryRoots } from "../shell/config.ts";
import { repositoryLocalIdentity } from "../shell/documentation-git";
import { usableActiveOpenCodeAccount } from "../shell/opencode.ts";
import { listAvailableOpenCodeModels } from "../shell/opencode-account";
import {
  inspectProjectManifestBootstrap,
  legacyProjectManifestPresent,
  readProjectManifestSnapshot,
} from "../shell/project.ts";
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
  const legacy = legacyProjectManifestPresent(repositoryRoot) ? {} : undefined;
  if (manifest === undefined && legacy === undefined) {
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
  if (manifest?.isFile() !== true || legacy !== undefined) {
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
  config: OrderConfig,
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
  config: OrderConfig,
  runtime?: CoordinatorRuntime,
): Promise<readonly string[]> =>
  (await connectedRepositoryStates(config, runtime))
    .filter((state) => state.status === "READY")
    .map((state) => state.repositoryRoot);

export const referenceRootsAreReady = (config: OrderConfig): boolean => {
  try {
    const proven = proveConfiguredDirectoryRoots(config.referenceRoots);
    return (
      proven.length === config.referenceRoots.length && config.referenceRoots.every((root) => proven.includes(root))
    );
  } catch {
    return false;
  }
};

export const availableOpenCodeModels = async (owner: CoordinatorRuntimeOwner): Promise<readonly OpenCodeModelRef[]> => {
  const runtime = owner.current;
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

export const providerReadinessBlockers = async (
  owner: CoordinatorRuntimeOwner,
  requireAvailableDefault: boolean,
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

  if (runtime.config.model === null) {
    blockers.push("MODEL_INVALID");
  } else if (usableAccount && requireAvailableDefault) {
    try {
      const models = await availableOpenCodeModels(owner);
      if (
        !models.some(
          (model) => model.providerID === runtime.config.model?.providerID && model.id === runtime.config.model?.id,
        )
      ) {
        blockers.push("MODEL_INVALID");
      }
    } catch {
      blockers.push("OPENCODE_MODEL_OBSERVATION_FAILED");
    }
  }

  return blockers;
};

export const orderAuthorityAvailable = async (): Promise<boolean> =>
  readCurrentOrderAuthorityCatalog().then(
    () => true,
    () => false,
  );

export const installationReadiness = async (owner: CoordinatorRuntimeOwner): Promise<InstallationReadiness> => {
  const runtime = owner.current;
  const repositories = await connectedRepositoryStates(runtime.config, runtime);
  const blockers: InstallationReadiness["blockers"][number][] = [];

  if (runtime.config.repositoryRoots.length === 0) {
    blockers.push("REPOSITORY_REQUIRED");
  } else if (repositories.some((state) => state.status === "ATTENTION")) {
    blockers.push("REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION");
  }

  if (
    repositories.some(
      (state) =>
        state.status === "READY" &&
        (state.gitIdentity === null ||
          admittedGitIdentityValue(state.gitIdentity.authorNameValues) === null ||
          admittedGitIdentityValue(state.gitIdentity.authorEmailValues) === null),
    )
  ) {
    blockers.push("REPOSITORY_GIT_IDENTITY_REQUIRED");
  }

  if (!(await orderAuthorityAvailable())) blockers.push("ORDER_AUTHORITY_REQUIRED");
  if (!referenceRootsAreReady(runtime.config)) {
    blockers.push("REFERENCE_ROOT_CONFIGURATION_REQUIRES_ATTENTION");
  }

  blockers.push(...(await providerReadinessBlockers(owner, true)));

  return InstallationReadinessSchema.parse({
    ready: blockers.length === 0,
    blockers: [...new Set(blockers)],
  });
};

export const affectedProductiveBlockers = async (
  owner: CoordinatorRuntimeOwner,
  repositoryRoot: string,
  includeReferenceRoots: boolean,
): Promise<readonly InstallationReadiness["blockers"][number][]> => {
  const runtime = owner.current;
  const blockers: InstallationReadiness["blockers"][number][] = [];
  if (!runtime.config.repositoryRoots.includes(repositoryRoot)) {
    blockers.push("REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION");
  } else {
    const state = (await connectedRepositoryStates(runtime.config, runtime)).find(
      (candidate) => candidate.repositoryRoot === repositoryRoot,
    );
    if (state?.status !== "READY") {
      blockers.push("REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION");
    }
  }
  if (!(await orderAuthorityAvailable())) blockers.push("ORDER_AUTHORITY_REQUIRED");
  if (includeReferenceRoots && !referenceRootsAreReady(runtime.config)) {
    blockers.push("REFERENCE_ROOT_CONFIGURATION_REQUIRES_ATTENTION");
  }
  // Productive turns preflight their exact retained model, not the default.
  blockers.push(...(await providerReadinessBlockers(owner, false)));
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
  const blockers = await affectedProductiveBlockers(owner, workItem.repositoryRoot, true);
  if (blockers.length !== 0) {
    throw new TypeError(`productive stage work requires readiness: ${blockers.join(",")}`);
  }
};

export const executionReadyRepositoryRoots = async (
  owner: CoordinatorRuntimeOwner,
  structuralRoots?: readonly string[],
): Promise<readonly string[]> => {
  if (!(await orderAuthorityAvailable())) return [];
  const readyRoots = structuralRoots ?? (await readyRepositoryRoots(owner.current.config, owner.current));
  if (readyRoots.length === 0) return [];
  const providerBlockers = await providerReadinessBlockers(owner, false);
  return providerBlockers.length === 0 ? readyRoots : [];
};

export const requireExecutionReadiness = async (owner: CoordinatorRuntimeOwner): Promise<readonly string[]> => {
  if (owner.settingsMutationActive) {
    throw new TypeError("productive work is blocked while Settings configuration is changing");
  }
  const roots = await executionReadyRepositoryRoots(owner);
  if (roots.length === 0) {
    throw new TypeError("productive execution requires a ready repository, model and OpenCode account");
  }
  return roots;
};
