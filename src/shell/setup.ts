import { existsSync, lstatSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";

import {
  type AgentInstructionsConfig,
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  admittedGitIdentityValue,
  GitIdentityValueSchema,
  gitIdentityValueStatus,
  type HistoricalOrderConfig,
  type InstallationReadiness,
  InstallationReadinessSchema,
  type LegacyOrderConfigV2,
  type OpenCodeModelRef,
  type OrderConfigV5,
  OrderConfigV5Schema,
  ProjectIdSchema,
  type RepositoryGitIdentity,
  type RepositoryPath,
  type Sha256,
  type WorkItemSourcePath,
} from "../core/contracts.ts";
import { duplicateWorkItemSourceIds, workItemDocumentPath } from "../core/work-item-source.ts";

import {
  convertAgentInstructionsForAdoption,
  type ProjectAgentInstructionsState,
  readAgentInstructionsState,
  readSavedAgentInstructionsForUpgrade,
  writeAgentInstructionsExpected,
} from "./agent-instructions-config.ts";
import {
  buildOrderConfig,
  convertHistoricalConfigForAdoption,
  type HistoricalConfigAdoption,
  type InstallerConfigPublication,
  type InstallerConfigSnapshot,
  type OrderConfigProjectReferenceInput,
  proveConfiguredDirectoryRoots,
  readInstallerConfigForUpgrade,
  readOrderConfig,
  readOrderConfigForUpgrade,
  readOrderConfigIfPresent,
  writeOrderConfig,
} from "./config.ts";
import {
  repairRepositoryLocalIdentity,
  repositoryLocalIdentity,
  restoreRepositoryLocalIdentity,
} from "./documentation-git";
import {
  migrateOrderDatabaseV2ToV3,
  readLegacyWorkItemRepositoryRootsForInstall,
  readOrderV2MigrationStateForInstall,
} from "./installer-database.ts";
import { usableActiveOpenCodeAccount } from "./opencode.ts";
import {
  listAvailableOpenCodeModels,
  loginOpenCodeProviderInteractive,
  observeSavedOpenCodeAccounts,
} from "./opencode-account";
import { processSettlementUnproved } from "./process.ts";
import {
  type ConfiguredProject,
  type InstallerManifestCustody,
  type InstallerManifestEffects,
  loadConfiguredProjects,
  prepareProjectRootForInstall,
} from "./project.ts";
import { createWorkingTreeFileExclusive, readWorkingTreeFile } from "./repository.ts";
import { loadDaemonToken, resolveStateRoot, sha256 } from "./runtime.ts";
import { readWorkItemArchived, scanLegacyV2WorkItemSourcesForInstall } from "./work-item-source.ts";

export type { InstallerConfigPublication, InstallerConfigSnapshot } from "./config.ts";
// The installed setup boundary exposes the existing config owner’s rollback effects.
export {
  captureInstallerConfigSnapshot,
  releaseInstallerConfigSnapshot,
  requireInstallerConfigPublication,
  restoreInstallerConfig,
} from "./config.ts";
export { repositoryLocalIdentity, restoreRepositoryLocalIdentity } from "./documentation-git.ts";
export type { InstallerManifestCustody, InstallerManifestEffects } from "./project.ts";
export { requireInstallerManifest, restoreInstallerManifest } from "./project.ts";

export type SetupQuestion = (prompt: string) => Promise<string>;

const byteEqual = (left: Uint8Array, right: Uint8Array): boolean => {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
};

const asErrorCode = (error: unknown): string | null =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : null;

export const readLegacyOrderConfigV2ForInstall = (
  stateRoot: string,
  snapshot: InstallerConfigSnapshot,
): LegacyOrderConfigV2 | null => {
  const config = readInstallerConfigForUpgrade(stateRoot, snapshot);
  return config?.version === 2 ? config : null;
};

export const migrateRepositoryNativeV2StateForInstall = async (
  stateRoot: string,
  legacyConfig: LegacyOrderConfigV2,
): Promise<void> => {
  const currentConfig: OrderConfigV5 = readOrderConfig(stateRoot);
  const projects = await loadConfiguredProjects(currentConfig.repositoryRoots);
  const projectById = new Map(projects.map((project) => [project.manifest.projectId, project] as const));

  const legacySources = scanLegacyV2WorkItemSourcesForInstall(legacyConfig.workItemRoot);
  const duplicateIds = duplicateWorkItemSourceIds(legacySources);
  if (duplicateIds.length !== 0) {
    throw new TypeError(`v2→v3 migration found duplicate WorkItem ids: ${duplicateIds.join(", ")}`);
  }
  const sourceById = new Map(legacySources.map((source) => [source.metadata.id, source] as const));
  const migrationState = readOrderV2MigrationStateForInstall(stateRoot);
  const sourcePaths = new Map<string, WorkItemSourcePath>();
  const planned = new Map<
    string,
    Readonly<{
      repositoryRoot: string;
      repositoryPath: RepositoryPath;
      bytes: Uint8Array;
    }>
  >();

  const planCopy = (repositoryRoot: string, repositoryPath: RepositoryPath, bytes: Uint8Array): void => {
    const key = `${repositoryRoot}\0${repositoryPath}`;
    const prior = planned.get(key);
    if (prior !== undefined) {
      if (!byteEqual(prior.bytes, bytes)) {
        throw new TypeError(`v2→v3 migration maps different bytes to the same repository path: ${repositoryPath}`);
      }
      return;
    }
    const target = join(repositoryRoot, repositoryPath);
    if (existsSync(target)) {
      const stat = lstatSync(target);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        throw new TypeError(`v2→v3 migration destination is not a regular file: ${repositoryPath}`);
      }
      if (!byteEqual(new Uint8Array(readFileSync(target)), bytes)) {
        throw new TypeError(`v2→v3 migration destination already exists with different bytes: ${repositoryPath}`);
      }
    }
    planned.set(key, { repositoryRoot, repositoryPath, bytes });
  };

  for (const source of legacySources) {
    const project = projectById.get(source.metadata.projectId);
    if (project === undefined) {
      throw new TypeError(`v2→v3 migration cannot resolve projectId: ${source.metadata.projectId}`);
    }
    planCopy(
      project.repositoryRoot,
      workItemDocumentPath(project.manifest.workItems.root, source.metadata.id, "SOURCE"),
      new TextEncoder().encode(source.markdown),
    );
  }

  for (const [workItem, lifecycleArtifacts] of migrationState) {
    const source = sourceById.get(workItem.id);
    if (source === undefined) {
      throw new TypeError(`v2→v3 migration is missing persisted WorkItem source: ${workItem.id}`);
    }
    if (
      source.path !== workItem.sourcePath ||
      source.sha256 !== workItem.sourceSha256 ||
      source.metadata.projectId !== workItem.projectId
    ) {
      throw new TypeError(`v2→v3 persisted WorkItem source projection is stale: ${workItem.id}`);
    }

    const project = projectById.get(workItem.projectId);
    if (project === undefined) {
      throw new TypeError(`v2→v3 migration cannot resolve project for WorkItem: ${workItem.id}`);
    }
    if (project.repositoryRoot !== workItem.repositoryRoot) {
      throw new TypeError(`v2→v3 migration repository does not match persisted WorkItem: ${workItem.id}`);
    }

    const sourcePath = workItemDocumentPath(project.manifest.workItems.root, workItem.id, "SOURCE");
    sourcePaths.set(workItem.id, sourcePath as WorkItemSourcePath);

    for (const artifact of lifecycleArtifacts) {
      if (
        artifact.role !== "R1" &&
        artifact.role !== "R2" &&
        artifact.role !== "DESIGN" &&
        artifact.role !== "PLAN" &&
        artifact.role !== "R3"
      ) {
        continue;
      }
      const bytes = readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath);
      if (sha256(bytes) !== artifact.sha256) {
        throw new TypeError(`v2→v3 lifecycle source bytes differ from current ArtifactRef: ${artifact.repositoryPath}`);
      }
      planCopy(
        project.repositoryRoot,
        workItemDocumentPath(project.manifest.workItems.root, workItem.id, artifact.role),
        bytes,
      );
    }
  }

  for (const copy of planned.values()) {
    const target = join(copy.repositoryRoot, copy.repositoryPath);
    if (!existsSync(target)) {
      createWorkingTreeFileExclusive(copy.repositoryRoot, copy.repositoryPath, copy.bytes);
    }
    if (!byteEqual(readWorkingTreeFile(copy.repositoryRoot, copy.repositoryPath), copy.bytes)) {
      throw new TypeError(`v2→v3 repository copy failed read-back verification: ${copy.repositoryPath}`);
    }
  }

  const archivedById = new Map<import("../core/contracts.ts").WorkItemId, boolean>();
  for (const [workItem] of migrationState) {
    const project = projectById.get(workItem.projectId);
    if (project === undefined) {
      throw new TypeError(`v2→v3 migration cannot resolve archive project for WorkItem: ${workItem.id}`);
    }
    archivedById.set(
      workItem.id,
      readWorkItemArchived(project.repositoryRoot, project.manifest.workItems.root, workItem.id),
    );
  }

  migrateOrderDatabaseV2ToV3(
    stateRoot,
    sourcePaths as ReadonlyMap<import("../core/contracts.ts").WorkItemId, WorkItemSourcePath>,
    archivedById,
  );
};

const requireSetupHome = (environment: NodeJS.ProcessEnv): string => {
  const home = environment.HOME;
  if (home === undefined || home.length === 0 || !home.startsWith("/")) {
    throw new TypeError("HOME must be an absolute path for Order setup");
  }
  return home;
};

const collectRoots = async (first: string, nextPrompt: string, question: SetupQuestion): Promise<readonly string[]> => {
  const roots = [first];
  while (true) {
    const next = (await question(nextPrompt)).trim();
    if (next.length === 0) return roots;
    roots.push(next);
  }
};

const collectAdditionalRoots = async (
  first: string,
  label: string,
  question: SetupQuestion,
): Promise<readonly string[]> => collectRoots(first, `Add another ${label} root (blank to continue): `, question);

const pathIsWithin = (parent: string, candidate: string): boolean => {
  const child = relative(parent, candidate);
  return child === "" || (!isAbsolute(child) && child !== ".." && !child.startsWith(`..${sep}`));
};

const exactProjectRootForUpgrade = async (
  candidate: string,
  writeStdout: (value: string) => void,
  projectManifestCreated: (custody: InstallerManifestCustody) => void,
  manifestEffects?: InstallerManifestEffects,
): Promise<string | null> => {
  const prepared = await prepareProjectRootForInstall(candidate, projectManifestCreated, manifestEffects);
  if (prepared === null) return null;
  const [repositoryRoot, createdManifestPath] = prepared;
  if (createdManifestPath !== null) {
    writeStdout(
      "Order installer — created missing project manifest at " +
        createdManifestPath +
        " from existing repository identity" +
        ((await Bun.file(`${repositoryRoot}/AGENTS.md`).exists()) ? " and root AGENTS.md authority" : "") +
        ".\n",
    );
  }
  return repositoryRoot;
};

const legacyTargetRootsForUpgrade = async (
  stateRoot: string,
  configuredRoots: readonly string[],
  writeStdout: (value: string) => void,
  projectManifestCreated: (custody: InstallerManifestCustody) => void,
  onIncompleteDatabaseInspection: () => void,
  manifestEffects?: InstallerManifestEffects,
): Promise<readonly string[]> => {
  const observedRoots = readLegacyWorkItemRepositoryRootsForInstall(stateRoot, onIncompleteDatabaseInspection);
  for (const observed of observedRoots) {
    if (!configuredRoots.some((configured) => pathIsWithin(configured, observed))) {
      throw new TypeError(`legacy WorkItem repository lies outside the persisted v1 target roots: ${observed}`);
    }
  }

  const migrated = new Set<string>();
  for (const configured of configuredRoots) {
    const exact = await exactProjectRootForUpgrade(configured, writeStdout, projectManifestCreated, manifestEffects);
    if (exact !== null) migrated.add(exact);
  }
  for (const observed of observedRoots) {
    const exact = await exactProjectRootForUpgrade(observed, writeStdout, projectManifestCreated, manifestEffects);
    if (exact === null) return [];
    migrated.add(exact);
  }

  const roots = [...migrated].sort();
  if (roots.length > 0) await loadConfiguredProjects(roots);
  return roots;
};

/** Current strict v5 readback, historical v1–v4 evidence, or proven absence. */
const readConfiguredForSetup = (
  stateRoot: string,
  publication?: InstallerConfigPublication,
): Readonly<{ current: OrderConfigV5 | null; historical: HistoricalOrderConfig | null }> => {
  if (publication === undefined) {
    try {
      return { current: readOrderConfigIfPresent(stateRoot), historical: null };
    } catch {
      return { current: null, historical: readOrderConfigForUpgrade(stateRoot) };
    }
  }
  try {
    return { current: readOrderConfig(stateRoot), historical: null };
  } catch (error) {
    if (asErrorCode(error) === "ENOENT") return { current: null, historical: null };
    return { current: null, historical: readInstallerConfigForUpgrade(stateRoot, publication.snapshot) };
  }
};

/**
 * Version-only historical adoption: the v5 document carries repository roots
 * and no Project grant. Legacy model and unscoped reference roots are returned
 * as operator-reviewable adoption data and never become a productive default.
 */
const historicalAdoptionForSetup = (historical: HistoricalOrderConfig | null): HistoricalConfigAdoption | null => {
  if (historical === null) return null;
  try {
    return convertHistoricalConfigForAdoption(historical);
  } catch (error) {
    if (asErrorCode(error) !== "ENOENT") throw error;
    // Unavailable historical roots remain stored strings; no legacy value is adopted.
    return {
      config: OrderConfigV5Schema.parse({
        version: 5,
        repositoryRoots: historical.repositoryRoots,
        projectReferences: [],
      }),
      legacyModel: historical.model,
      legacyReferenceRoots: historical.referenceRoots,
    };
  }
};

const observeSavedInstructionsForSetup = (
  stateRoot: string,
): Readonly<{
  // A present v1/v2 file is historical evidence only: never coerced by the
  // strict current-version reader until an operator has adopted it.
  preimage: ReturnType<typeof readSavedAgentInstructionsForUpgrade>;
  state: ProjectAgentInstructionsState | null;
}> => {
  const preimage = readSavedAgentInstructionsForUpgrade(stateRoot);
  return { preimage, state: preimage === null ? readAgentInstructionsState(stateRoot) : null };
};

/** One exact Project's model row; every other Project row is carried unchanged. */
const withProjectModel = (
  base: AgentInstructionsConfigV3,
  project: ConfiguredProject,
  model: OpenCodeModelRef,
): AgentInstructionsConfigV3 => {
  const projectId = ProjectIdSchema.parse(project.manifest.projectId);
  const others = base.projectSettings.filter((settings) => settings.projectId !== projectId);
  return AgentInstructionsConfigV3Schema.parse({
    ...base,
    projectSettings: [
      ...others,
      {
        projectId,
        repositoryRoot: project.repositoryRoot,
        defaultModel: model,
        assignmentOverrides: [],
        assignmentModels: [],
        promptOverrides: [],
        skillOverrides: [],
      },
    ].sort((left, right) => left.projectId.localeCompare(right.projectId)),
  });
};

const chooseProject = async (
  projects: readonly ConfiguredProject[],
  writeStdout: (value: string) => void,
  question: SetupQuestion,
): Promise<ConfiguredProject> => {
  if (projects.length === 0) {
    throw new TypeError("an exact connected READY Project is required before productive setup");
  }
  if (projects.length === 1) {
    const only = projects[0]!;
    const answer = (await question(`Use Project ${only.manifest.projectId} at ${only.repositoryRoot}? [yes/no]: `))
      .trim()
      .toLowerCase();
    if (answer !== "yes") throw new TypeError("an exact connected READY Project is required before productive setup");
    return only;
  }
  writeStdout("Connected READY Projects:\n");
  projects.forEach((project, index) => {
    writeStdout(`  ${index + 1}. ${project.manifest.projectId} (${project.repositoryRoot})\n`);
  });
  const answer = (await question("Configure Project number: ")).trim();
  const index = Number(answer) - 1;
  if (!Number.isInteger(index) || index < 0 || index >= projects.length) {
    throw new TypeError("project selection must be one listed number");
  }
  return projects[index]!;
};

type SetupRootSelection = Readonly<{
  repositoryRoots: readonly string[];
  projectReferences: readonly OrderConfigProjectReferenceInput[];
}>;

const runGuidedSetupInternal = async (
  reconfigure: boolean,
  environment: NodeJS.ProcessEnv,
  writeStdout: (value: string) => void,
  question: SetupQuestion,
  projectManifestCreated: (custody: InstallerManifestCustody) => void,
  publication?: InstallerConfigPublication,
  established = false,
  onIncompleteDatabaseInspection: () => void = () => {},
  manifestEffects?: InstallerManifestEffects,
  identityWritten: (root: string, before: RepositoryGitIdentity, written: RepositoryGitIdentity) => void = () => {},
): Promise<number> => {
  const allowLegacyUpdate = publication !== undefined;
  const stateRoot = resolveStateRoot(environment);
  requireSetupHome(environment);
  const { current: currentConfig, historical } = readConfiguredForSetup(stateRoot, publication);
  const adoption = historicalAdoptionForSetup(historical);
  const upgrading = adoption !== null && currentConfig === null;

  // Established recovery is nonmutating for historical evidence: no provider
  // work, no Project assignment, no saved-instruction rewrite.
  if (publication !== undefined && established) {
    const retained =
      currentConfig ??
      adoption?.config ??
      OrderConfigV5Schema.parse({
        version: 5,
        repositoryRoots: historical?.repositoryRoots ?? [],
        projectReferences: [],
      });
    writeOrderConfig(stateRoot, retained, publication);
    writeStdout(
      currentConfig !== null
        ? "Order configuration version 5 retained unchanged.\n"
        : historical !== null
          ? "Order historical configuration versioned to 5; no model or reference grant was assigned to any Project.\n"
          : "Order configuration version 5 initialized for established recovery.\n",
    );
    if (retained.repositoryRoots.length === 0) {
      writeStdout("requires operator action: connect a READY Project in browser Settings.\n");
    }
    if (adoption !== null && adoption.legacyModel !== null) {
      writeStdout("Historical global model retained as adoption evidence only; no Project inherited it.\n");
    }
    return 0;
  }

  const completeIdentityAdmission = async (
    config: OrderConfigV5,
    publish: () => void | Promise<void>,
    preparePublication: () => void | Promise<void> = () => {},
  ): Promise<number> => {
    // Establish local attribution only after the operator sees the exact root
    // and the observed/proposed values; established recovery remains nonmutating.
    const identities: [string, RepositoryGitIdentity, RepositoryGitIdentity][] = [];
    const observedIdentities = new Map<string, RepositoryGitIdentity>();
    const restoreIdentities = async () => {
      const failures: unknown[] = [];
      while (identities.length > 0) {
        const [root, before, written] = identities.pop()!;
        try {
          await restoreRepositoryLocalIdentity(root, before, written);
        } catch (error) {
          failures.push(error);
        }
      }
      if (failures.length) throw new AggregateError(failures, "Guided setup Git identity restoration incomplete");
    };
    try {
      for (const root of config.repositoryRoots) {
        const before = await repositoryLocalIdentity(root);
        const name = admittedGitIdentityValue(before.authorNameValues);
        const email = admittedGitIdentityValue(before.authorEmailValues);
        if (name !== null && email !== null) {
          observedIdentities.set(root, before);
          continue;
        }
        if (
          [before.authorNameValues, before.authorEmailValues].some((values) =>
            ["INVALID", "AMBIGUOUS"].includes(gitIdentityValueStatus(values)),
          )
        )
          throw new TypeError(`Repair ambiguous or invalid repository-local Git identity for ${root}`);
        const desiredName =
          name ?? GitIdentityValueSchema.parse((await question(`Git author name for ${root}: `)).trim());
        const desiredEmail =
          email ?? GitIdentityValueSchema.parse((await question(`Git author email for ${root}: `)).trim());
        writeStdout(
          "Repository-local Git identity: " +
            root +
            "\nCurrent: " +
            JSON.stringify(before) +
            "\nProposed: " +
            JSON.stringify({ authorName: desiredName, authorEmail: desiredEmail }) +
            "\n",
        );
        if ((await question("Confirm repository-local Git identity? [yes/no]: ")).trim().toLowerCase() !== "yes") {
          await restoreIdentities();
          return 130;
        }
        const written = await repairRepositoryLocalIdentity(root, before, desiredName, desiredEmail);
        identities.push([root, before, written]);
        observedIdentities.set(root, written);
      }
      await preparePublication();
      // Earlier roots may have changed while the operator was answering
      // questions about later roots. Never publish a stale admission.
      for (const [root, admitted] of observedIdentities) {
        const observed = await repositoryLocalIdentity(root);
        if (JSON.stringify(observed) !== JSON.stringify(admitted))
          throw new TypeError(`Repository-local Git identity changed during guided setup: ${root}`);
      }
      await publish();
      for (const [root, before, written] of identities) identityWritten(root, before, written);
    } catch (error) {
      try {
        await restoreIdentities();
      } catch (recovery) {
        throw new AggregateError([error, recovery], "Guided setup failed; Git identity restoration incomplete");
      }
      throw error;
    }
    return 0;
  };

  // Fresh or unproven installation must establish exact roots before provider work.
  let installerRoots: SetupRootSelection | null = null;
  const repairInstallerRoots = async (initial: readonly string[]): Promise<readonly string[]> => {
    const accepted: string[] = [];
    const repairRoots = async (roots: readonly string[], target: boolean): Promise<string[]> => {
      const result: string[] = [];
      const prove = async (path: string, retained: boolean): Promise<string> => {
        if (!isAbsolute(path)) throw new TypeError("configured root must be absolute");
        const exact = proveConfiguredDirectoryRoots([path])[0]!;
        if (retained && exact !== path) throw new TypeError("stored root identity changed");
        if ([stateRoot, ...accepted].some((root) => pathIsWithin(root, exact) || pathIsWithin(exact, root))) {
          throw new TypeError("configured roots must remain path-disjoint");
        }
        if (target) await loadConfiguredProjects([exact]);
        return exact;
      };
      for (const root of roots) {
        let candidate = root;
        let retained = true;
        while (candidate !== "") {
          try {
            const exact = await prove(candidate, retained);
            result.push(exact);
            accepted.push(exact);
            break;
          } catch (error) {
            writeStdout(`Root requires attention: ${candidate}: ${String(error)}\n`);
            candidate = (await question(`Replacement for ${root} (blank removes): `)).trim();
            retained = false;
          }
        }
      }
      return result;
    };
    let repositoryRoots = await repairRoots(initial, true);
    while (repositoryRoots.length === 0) {
      const first = (await question("Target repository root: ")).trim();
      if (first === "") throw new TypeError("an exact target repository root is required");
      repositoryRoots = await repairRoots(await collectAdditionalRoots(first, "target repository", question), true);
    }
    return [...repositoryRoots].sort();
  };

  let initialRoots: readonly string[] = [];
  if (historical?.version === 1 && allowLegacyUpdate) {
    initialRoots = await legacyTargetRootsForUpgrade(
      stateRoot,
      historical.repositoryRoots,
      writeStdout,
      projectManifestCreated,
      onIncompleteDatabaseInspection,
      manifestEffects,
    );
  } else {
    initialRoots = currentConfig?.repositoryRoots ?? adoption?.config.repositoryRoots ?? [];
  }
  installerRoots = { repositoryRoots: await repairInstallerRoots(initialRoots), projectReferences: [] };

  const reproveInstallerRoots = async (): Promise<boolean> => {
    if (installerRoots === null) return true;
    try {
      const roots = installerRoots;
      const pathsStillExact = (): boolean => {
        const exact = buildOrderConfig(roots.repositoryRoots, roots.projectReferences);
        return JSON.stringify(exact.repositoryRoots) === JSON.stringify(roots.repositoryRoots);
      };
      if (!pathsStillExact()) return false;
      await loadConfiguredProjects(roots.repositoryRoots);
      return pathsStillExact();
    } catch {
      return false;
    }
  };
  const repairStartupDrift = async (): Promise<boolean> => {
    if (installerRoots === null || (await reproveInstallerRoots())) return false;
    writeStdout("Configured roots changed before provider startup; repair the exact roots.\n");
    installerRoots = {
      repositoryRoots: await repairInstallerRoots(installerRoots.repositoryRoots),
      projectReferences: [],
    };
    return true;
  };
  const providerOperation = async <T>(operation: () => Promise<T>): Promise<T> => {
    for (;;) {
      // A correction can itself be invalidated while answering another
      // root question. Re-prove the complete repaired set before using it.
      while (await repairStartupDrift()) {
        /* repeat guided correction */
      }
      try {
        return await operation();
      } catch (error) {
        if (processSettlementUnproved(error)) throw error;
        if (await repairStartupDrift()) continue;
        throw error;
      }
    }
  };
  const observeAccount = async () => {
    try {
      return usableActiveOpenCodeAccount(
        await providerOperation(() => observeSavedOpenCodeAccounts(stateRoot, environment)),
      );
    } catch (error) {
      throw new Error("OPENCODE_ACCOUNT_OBSERVATION_FAILED: retry account observation", { cause: error });
    }
  };
  const observeModels = async () => {
    try {
      return await providerOperation(() => listAvailableOpenCodeModels(stateRoot, environment));
    } catch (error) {
      throw new Error("OPENCODE_MODEL_OBSERVATION_FAILED: retry model observation", { cause: error });
    }
  };

  if (currentConfig !== null && !reconfigure && publication === undefined) {
    const retained = currentConfig;
    const proveRetainedRoots = async (): Promise<void> => {
      const exact = buildOrderConfig(retained.repositoryRoots, retained.projectReferences);
      if (JSON.stringify(exact) !== JSON.stringify(retained))
        throw new TypeError("Retained setup root identity changed; inspect browser Settings");
      await loadConfiguredProjects(retained.repositoryRoots);
    };
    await proveRetainedRoots();
    const identityResult = await completeIdentityAdmission(retained, async () => {
      await proveRetainedRoots();
      if (JSON.stringify(readOrderConfig(stateRoot)) !== JSON.stringify(retained))
        throw new TypeError("Retained setup configuration changed; inspect browser Settings");
    });
    if (identityResult !== 0) return identityResult;
    // Local identity repair is complete independently of provider availability.
    // A retained configuration is not a readiness assertion; a Project without
    // an explicit model row remains independently incomplete.
    try {
      const account = await observeAccount();
      if (account === undefined) {
        writeStdout("OPENCODE_ACCOUNT_REQUIRED: retained configuration; complete account recovery in Settings.\n");
        return 1;
      }
      const available = await observeModels();
      const configured = await loadConfiguredProjects(retained.repositoryRoots);
      const byId = new Map(configured.map((project) => [project.manifest.projectId, project] as const));
      const instructions = observeSavedInstructionsForSetup(stateRoot);
      if (instructions.preimage !== null) {
        writeStdout("requires operator action: saved v1/v2 instructions need explicit Project adoption.\n");
        return 0;
      }
      let incomplete = false;
      for (const settings of instructions.state?.configuration.projectSettings ?? []) {
        const project = byId.get(settings.projectId);
        if (
          project === undefined ||
          settings.defaultModel === null ||
          project.repositoryRoot !== settings.repositoryRoot
        ) {
          incomplete = true;
          continue;
        }
        if (
          !available.some(
            (model) => model.providerID === settings.defaultModel!.providerID && model.id === settings.defaultModel!.id,
          )
        ) {
          writeStdout(`MODEL_INVALID: retained Project ${settings.projectId}; repair model selection in Settings.\n`);
          return 1;
        }
      }
      if (incomplete) writeStdout("requires operator action: complete Project model selection in browser Settings.\n");
    } catch (error) {
      if (processSettlementUnproved(error)) throw error;
      writeStdout(`${String(error)}\n`);
      return 1;
    }
    writeStdout("Order configuration is already valid; existing choices retained.\n");
    return 0;
  }

  let account = await observeAccount();
  let loginRequested = account === undefined;
  if (installerRoots !== null && account !== undefined) {
    const choice = (await question("Retain saved OpenCode credentials or login again? [retain/login]: "))
      .trim()
      .toLowerCase();
    if (choice === "login") loginRequested = true;
    else if (choice !== "" && choice !== "retain") throw new TypeError("choose retain or login");
  }
  if (loginRequested) {
    const login = await providerOperation(() => loginOpenCodeProviderInteractive(stateRoot, environment));
    if (login.cancelled) return 130;
    if (login.exitCode !== 0) return login.exitCode;
    account = await observeAccount();
    if (account === undefined)
      throw new TypeError("OPENCODE_ACCOUNT_REQUIRED: login did not establish a usable active account");
  }
  const models = await observeModels();
  if (models.length === 0) throw new TypeError("MODEL_INVALID: no enabled OpenCode models are available");

  const repositoryRoots = installerRoots?.repositoryRoots ?? [];
  const configuredProjects = await loadConfiguredProjects(repositoryRoots);
  const project = await chooseProject(configuredProjects, writeStdout, question);
  const projectId = ProjectIdSchema.parse(project.manifest.projectId);

  // Historical model and unscoped reference roots are shown as evidence only.
  // The operator may explicitly adopt reference roots for this one Project;
  // a model is always chosen from the observed usable models below.
  if (adoption !== null) {
    writeStdout(
      "Historical global model (adoption evidence only, never assigned implicitly): " +
        JSON.stringify(adoption.legacyModel) +
        "\n",
    );
    writeStdout(
      "Historical unscoped reference roots (adoption evidence only): " +
        JSON.stringify(adoption.legacyReferenceRoots) +
        "\n",
    );
  }
  let referenceRoots: readonly string[] = [];
  if (adoption !== null && adoption.legacyReferenceRoots.length > 0) {
    const answer = (await question(`Adopt historical reference roots for Project ${projectId}? [yes/no]: `))
      .trim()
      .toLowerCase();
    if (answer === "yes") referenceRoots = adoption.legacyReferenceRoots;
  }
  const firstReference = (
    await question(`STAGE reference roots for Project ${projectId} (first path, blank for none): `)
  ).trim();
  if (firstReference !== "") {
    referenceRoots = await collectRoots(
      firstReference,
      `Add another STAGE reference root for Project ${projectId} (blank to continue): `,
      question,
    );
  } else if (!installerRoots || referenceRoots.length === 0) {
    referenceRoots = [];
  }

  const projectReferences: readonly OrderConfigProjectReferenceInput[] =
    referenceRoots.length === 0 ? [] : [{ projectId, repositoryRoot: project.repositoryRoot, referenceRoots }];
  if (installerRoots !== null) installerRoots = { repositoryRoots, projectReferences };
  const config = buildOrderConfig(repositoryRoots, projectReferences);

  const saved = observeSavedInstructionsForSetup(stateRoot);
  let instructionBase: AgentInstructionsConfigV3;
  let expected: Sha256;
  let adopted: AgentInstructionsConfig | undefined;
  if (saved.preimage !== null) {
    writeStdout(
      "Saved v1/v2 instructions carry a global model and assignment selection; " +
        "explicit Project adoption is required and no global choice is inherited.\n" +
        `Original saved bytes SHA-256: ${saved.preimage.sha256}\n`,
    );
    const answer = (await question(`Adopt saved instructions for Project ${projectId}? [yes/no]: `))
      .trim()
      .toLowerCase();
    if (answer !== "yes") {
      // No model is selected and no saved byte is touched when adoption is
      // refused; the historical document remains read-only evidence.
      const identityResult = await completeIdentityAdmission(config, () => {
        writeOrderConfig(stateRoot, config, publication);
      });
      if (identityResult !== 0) return identityResult;
      writeStdout(
        "requires operator action: saved v1/v2 instructions were retained unchanged; " +
          "no Project inherited the global model.\n",
      );
      return 0;
    }
    adopted = saved.preimage.configuration;
    instructionBase = convertAgentInstructionsForAdoption(saved.preimage.configuration).config;
    expected = saved.preimage.sha256;
  } else if (saved.state !== null) {
    instructionBase = saved.state.configuration;
    expected = saved.state.sha256;
  } else {
    throw new TypeError("saved agent instructions could not be observed for setup");
  }

  writeStdout("Available OpenCode models:\n");
  models.forEach((model, index) => {
    writeStdout(`  ${index + 1}. ${model.providerID}/${model.id}\n`);
  });
  const selectedText = (await question(`Select model for Project ${projectId}: `)).trim();
  const selectedIndex = Number(selectedText) - 1;
  if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= models.length) {
    throw new TypeError("model selection must be one listed number");
  }
  const selectedModel = models[selectedIndex]!;
  const instructionWrite: Readonly<{
    configuration: AgentInstructionsConfigV3;
    expected: Sha256;
    adopted?: AgentInstructionsConfig;
  }> = {
    configuration: withProjectModel(instructionBase, project, selectedModel),
    expected,
    adopted,
  };

  const identityResult = await completeIdentityAdmission(
    config,
    () => {
      writeOrderConfig(stateRoot, config, publication);
    },
    async () => {
      const currentAccount = await observeAccount();
      if (currentAccount?.id !== account?.id || currentAccount === undefined)
        throw new TypeError("OPENCODE_ACCOUNT_REQUIRED: selected account changed during setup");
      const currentModels = await observeModels();
      if (
        !currentModels.some((model) => model.providerID === selectedModel.providerID && model.id === selectedModel.id)
      )
        throw new TypeError("MODEL_INVALID: selected model changed during setup");
      if (installerRoots !== null && !(await reproveInstallerRoots()))
        throw new TypeError("configured roots changed during setup");
      const exact = buildOrderConfig(config.repositoryRoots, config.projectReferences);
      if (JSON.stringify(exact) !== JSON.stringify(config))
        throw new TypeError("configured root identity changed during setup");
      await loadConfiguredProjects(config.repositoryRoots);
      if (instructionWrite !== null) {
        const written = writeAgentInstructionsExpected(
          stateRoot,
          instructionWrite.expected,
          instructionWrite.configuration,
          instructionWrite.adopted,
        );
        if (written === null) throw new TypeError("saved agent instructions changed during setup");
      }
    },
  );
  if (identityResult !== 0) return identityResult;
  writeStdout(upgrading ? "Order configuration upgraded to version 5.\n" : "Order configuration complete.\n");
  return 0;
};

export const runGuidedSetup = async (
  reconfigure: boolean,
  environment: NodeJS.ProcessEnv,
  writeStdout: (value: string) => void,
  question: SetupQuestion,
): Promise<number> => runGuidedSetupInternal(reconfigure, environment, writeStdout, question, () => {});

export const runInstallerGuidedSetup = async (
  environment: NodeJS.ProcessEnv,
  writeStdout: (value: string) => void,
  question: SetupQuestion,
  established: boolean,
  publication: InstallerConfigPublication,
  projectManifestCreated: (custody: InstallerManifestCustody) => void,
  onIncompleteDatabaseInspection: () => void = () => {},
  manifestEffects?: InstallerManifestEffects,
  identityWritten: (root: string, before: RepositoryGitIdentity, written: RepositoryGitIdentity) => void = () => {},
): Promise<number> =>
  runGuidedSetupInternal(
    false,
    environment,
    writeStdout,
    question,
    projectManifestCreated,
    publication,
    established,
    onIncompleteDatabaseInspection,
    manifestEffects,
    identityWritten,
  );

/** Strict current-version readback used by the installer's joined custody check. */
export const readInstalledOrderConfigForInstall = (stateRoot: string): OrderConfigV5 => readOrderConfig(stateRoot);

/** Strict current-version saved-instruction readback used by installer custody. */
export const readInstalledInstructionsForInstall = (stateRoot: string): ProjectAgentInstructionsState =>
  readAgentInstructionsState(stateRoot);

const observeInstalledReadiness = async (environment: NodeJS.ProcessEnv): Promise<InstallationReadiness> => {
  // Credential transport is restricted to the exact installed loopback bind.
  const bind = environment.PONTIVUS_ORDER_BIND;
  if (bind === undefined || !/^(?:127\.0\.0\.1|\[::1\]):[0-9]+$/.test(bind)) {
    throw new TypeError("installed daemon bind is not a valid loopback endpoint");
  }
  try {
    const origin = new URL(`http://${bind}`);
    const token = loadDaemonToken(resolveStateRoot(environment));
    const response = await fetch(new URL("/api/settings/readiness", origin), {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(180_000),
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new TypeError("readiness HTTP observation failed");
    }
    return InstallationReadinessSchema.parse(await response.json());
  } catch {
    // Never propagate a raw response, authorization header or transport detail.
    throw new TypeError("canonical installed readiness could not be confirmed");
  }
};

export const requireFreshInstallerReadiness = async (environment: NodeJS.ProcessEnv): Promise<void> => {
  const readiness = await observeInstalledReadiness(environment);
  if (!readiness.ready) {
    throw new TypeError(
      "fresh installation is not productively ready: " +
        readiness.blockers.join(", ") +
        "; retry guided installation after correcting these blockers",
    );
  }
};

export const reportEstablishedInstallerReadiness = async (
  environment: NodeJS.ProcessEnv,
  writeStdout: (value: string) => void,
): Promise<void> => {
  try {
    const readiness = await observeInstalledReadiness(environment);
    writeStdout(
      readiness.ready
        ? "Productive readiness confirmed.\n"
        : `Requires operator action in browser Settings: ${readiness.blockers.join(", ")}\n`,
    );
  } catch {
    writeStdout("Productive readiness could not be confirmed; inspect browser Settings.\n");
  }
};
