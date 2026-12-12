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
import { exactProjectSettings } from "../core/agent-instructions.ts";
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
import { projectInstructionModelReadiness } from "./instruction-binding.ts";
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
  const stage = InstructionStageSchema.safeParse(workItem.stage);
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
const projectReferenceRootsAreReady = (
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

/**
 * S-03: an absent account, a failed account observation and a failed provider
 * catalog observation are three distinct facts. Only a positive observation of
 * the catalog can prove a selected model unavailable; a failed observation can
 * never be reported as MODEL_INVALID.
 */
const selectedModelBlockers = async (
  owner: CoordinatorRuntimeOwner,
  selected: readonly OpenCodeModelRef[],
): Promise<readonly InstallationReadiness["blockers"][number][]> => {
  if (selected.length === 0) return [];
  const runtime = owner.current;
  const accounts = await openCodeAccountState(runtime).catch((error) => {
    retainUnprovedProcessSettlement(runtime, error);
    return null;
  });
  if (accounts === null) return ["OPENCODE_ACCOUNT_OBSERVATION_FAILED"];
  if (
    accounts.activeAccountId === null ||
    usableActiveOpenCodeAccount(accounts.accounts)?.id !== accounts.activeAccountId
  ) {
    return ["OPENCODE_ACCOUNT_REQUIRED"];
  }
  let catalog: readonly OpenCodeModelRef[];
  try {
    catalog = await availableOpenCodeModels(owner);
  } catch {
    // availableOpenCodeModels retains the unproved process settlement itself.
    return ["OPENCODE_MODEL_OBSERVATION_FAILED"];
  }
  return selected.some(
    (model) => !catalog.some((entry) => entry.providerID === model.providerID && entry.id === model.id),
  )
    ? ["MODEL_INVALID"]
    : [];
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

  // Strict v5 has no installation-global model. Model readiness is the released
  // per-Project projection; an installation-level MODEL_INVALID is reported only
  // when no configured READY Project has an explicitly usable productive model.
  // A selected but unavailable model blocks only its own Project, never the
  // installation or an unrelated READY Project.
  if (requireAvailableDefault && accounts !== null && usableAccount) {
    const projects = (await connectedRepositoryStates(runtime.config, runtime)).filter(
      (state) => state.status === "READY" && state.projectId !== null,
    );
    let hasUsableProjectModel = false;
    let observationFailed = false;
    for (const state of projects) {
      if (state.projectId === null) continue;
      const projectBlockers = await projectProductiveBlockers(owner, state.projectId, state.repositoryRoot);
      if (
        projectBlockers.includes("OPENCODE_ACCOUNT_OBSERVATION_FAILED") ||
        projectBlockers.includes("OPENCODE_MODEL_OBSERVATION_FAILED")
      ) {
        observationFailed = true;
      }
      if (projectBlockers.length === 0) hasUsableProjectModel = true;
    }
    // MODEL_INVALID is a bootstrap capability blocker only when observations
    // succeeded and no registered READY Project has an explicitly usable model.
    if (!hasUsableProjectModel && !observationFailed) blockers.push("MODEL_INVALID");
  }

  return blockers;
};

/**
 * S-03/S-UAT-04: productive admission for one exact Project and, when given,
 * one exact stage/role/QA operation. The model/method view is the single C1
 * `projectInstructionModelReadiness` projection fenced to that ProjectId and
 * canonical root: an assignment model wins for its operation, otherwise the
 * Project default applies. Unrelated assignments and retained models are never
 * claims for the operation, and a failed catalog observation is not a proved
 * unavailable-model claim. A Project with no explicit row has no local claim
 * here (the binding owner refuses new work) and blocks nothing unrelated.
 */
export type ProductiveBlocker = InstallationReadiness["blockers"][number] | ProjectProductiveReadinessBlocker;

export const projectProductiveBlockers = async (
  owner: CoordinatorRuntimeOwner,
  projectId: ProjectId,
  repositoryRoot: string,
  operation?: ProjectOperationKey,
): Promise<readonly ProductiveBlocker[]> => {
  const runtime = owner.current;
  const canonicalRoot = AbsoluteDirectoryPathSchema.parse(repositoryRoot);
  const blockers: ProductiveBlocker[] = [];

  const state = readAgentInstructionsState(runtime.stateRoot);
  // P6 §35.3: admission consumes only current admissible configuration; any
  // retained Run chain is a separate historical inspection, never a predicate
  // or a poison for this operation.
  const readiness = projectInstructionModelReadiness(
    runtime,
    state.configuration,
    { projectId, repositoryRoot: canonicalRoot },
    { inspectRetainedChains: false },
  );
  const selected: readonly OpenCodeModelRef[] = (() => {
    if (operation === undefined) return [readiness.configuredDefault];
    const assigned = readiness.assignments.find(
      (entry) =>
        entry.kind === operation.kind &&
        entry.stage === operation.stage &&
        entry.role === operation.role &&
        entry.qa === operation.qa &&
        entry.selectedModel !== null,
    );
    return [assigned?.selectedModel ?? readiness.configuredDefault];
  })().filter((model): model is OpenCodeModelRef => model !== null);

  if (selected.length === 0) {
    // An absent required model is a typed Project prerequisite, never an empty
    // successful selection. A missing row and a missing explicit default are
    // distinct facts.
    const project = exactProjectSettings(state.configuration, projectId, canonicalRoot);
    blockers.push(project === null ? "PROJECT_CONFIGURATION_REQUIRED" : "PROJECT_MODEL_REQUIRED");
  } else {
    // Account/catalog observation failures keep their distinct installation
    // codes; a model proved unavailable in a successfully observed catalog is
    // reported against the Project, never as a global prohibition.
    for (const code of await selectedModelBlockers(owner, selected)) {
      blockers.push(code === "MODEL_INVALID" ? "PROJECT_MODEL_UNAVAILABLE" : code);
    }
  }

  if (!projectReferenceRootsAreReady(runtime.config, projectId, canonicalRoot)) {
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
const projectReadinessRows = async (
  owner: CoordinatorRuntimeOwner,
  commonPrerequisitesSatisfied: boolean,
): Promise<readonly ProjectProductiveReadiness[]> => {
  const runtime = owner.current;
  const states = (await connectedRepositoryStates(runtime.config, runtime)).filter(
    (state) => state.status === "READY" && state.projectId !== null,
  );
  if (states.length === 0) return [];

  const instructions = readAgentInstructionsState(runtime.stateRoot);
  // Observe the catalog at most once for the whole projection. A failed
  // observation proves nothing about any selected model's availability.
  let catalog: readonly OpenCodeModelRef[] | null = null;
  try {
    catalog = await availableOpenCodeModels(owner);
  } catch {
    catalog = null;
  }

  return states.map((state) => {
    const projectId = state.projectId as ProjectId;
    const repositoryRoot = AbsoluteDirectoryPathSchema.parse(state.repositoryRoot);
    const blockers: ProjectProductiveReadinessBlocker[] = [];

    const project = exactProjectSettings(instructions.configuration, projectId, repositoryRoot);
    if (project === null) {
      blockers.push("PROJECT_CONFIGURATION_REQUIRED");
    } else if (project.defaultModel === null) {
      blockers.push("PROJECT_MODEL_REQUIRED");
    } else if (catalog !== null) {
      const defaultModel = project.defaultModel;
      if (!catalog.some((entry) => entry.providerID === defaultModel.providerID && entry.id === defaultModel.id)) {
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
      ready: blockers.length === 0 && commonPrerequisitesSatisfied,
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

  blockers.push(...(await providerReadinessBlockers(owner, true)));

  const uniqueBlockers = [...new Set(blockers)];
  return InstallationReadinessSchema.parse({
    ready: uniqueBlockers.length === 0,
    blockers: uniqueBlockers,
    projects: await projectReadinessRows(owner, uniqueBlockers.length === 0),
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
    if (state?.status !== "READY") {
      blockers.push("REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION");
    }
  }
  if (!(await orderAuthorityAvailable())) blockers.push("ORDER_AUTHORITY_REQUIRED");
  // Only the target Project's own grant/selection is checked. An unrelated
  // configured root or Project needing attention never blocks this Project.
  if (projectId !== undefined) {
    blockers.push(...(await projectProductiveBlockers(owner, projectId, repositoryRoot, operation)));
  }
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
  const providerBlockers = await providerReadinessBlockers(owner, false);
  return providerBlockers.length === 0 ? readyRoots : [];
};

export const requireExecutionReadiness = async (
  owner: CoordinatorRuntimeOwner,
  target?: Readonly<{ projectId: ProjectId; repositoryRoot: string; operation?: ProjectOperationKey }>,
): Promise<readonly string[]> => {
  if (owner.settingsMutationActive) {
    throw new TypeError("productive work is blocked while Settings configuration is changing");
  }
  const roots = await executionReadyRepositoryRoots(owner);
  if (roots.length === 0) {
    throw new TypeError("productive execution requires a ready repository, model and OpenCode account");
  }
  if (target !== undefined) {
    if (!roots.includes(target.repositoryRoot)) {
      throw new TypeError("target Project repository is not admitted for productive execution");
    }
    const blockers = await projectProductiveBlockers(owner, target.projectId, target.repositoryRoot, target.operation);
    if (blockers.length !== 0) {
      throw readinessFailure(blockers[0], `target Project requires readiness: ${blockers.join(",")}`);
    }
  }
  return roots;
};
