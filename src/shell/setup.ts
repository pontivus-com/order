import { isAbsolute, relative, sep } from "node:path";

import {
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  admittedGitIdentityValue,
  GitIdentityValueSchema,
  gitIdentityValueStatus,
  type InstallationReadiness,
  InstallationReadinessSchema,
  type OpenCodeModelRef,
  type OrderConfigV5,
  OrderConfigV5Schema,
  ProjectIdSchema,
  type RepositoryGitIdentity,
  type Sha256,
} from "../core/contracts.ts";

import {
  type ProjectAgentInstructionsState,
  readAgentInstructionsState,
  writeAgentInstructionsExpected,
} from "./agent-instructions-config.ts";
import {
  buildOrderConfig,
  type InstallerConfigPublication,
  type OrderConfigProjectReferenceInput,
  proveConfiguredDirectoryRoots,
  readOrderConfig,
  readOrderConfigIfPresent,
  writeOrderConfig,
} from "./config.ts";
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
  inspectProjectManifestBootstrap,
  loadConfiguredProjects,
  prepareProjectRootForInstall,
} from "./project.ts";
import {
  repairRepositoryLocalIdentity,
  repositoryLocalIdentity,
  restoreRepositoryLocalIdentity,
} from "./repository-identity";
import { loadDaemonToken, resolveStateRoot } from "./runtime.ts";

export { captureInstallerInstructionsSnapshot } from "./agent-instructions-config.ts";
export type { InstallerConfigPublication, InstallerConfigSnapshot } from "./config.ts";
// The installed setup boundary exposes the existing config owner’s rollback effects.
export {
  captureInstallerConfigSnapshot,
  releaseInstallerConfigSnapshot,
  requireInstallerConfigPublication,
  requireInstallerSnapshotCustody,
  restoreInstallerConfig,
} from "./config.ts";
export type { InstallerManifestCustody, InstallerManifestEffects } from "./project.ts";
export { requireInstallerManifest, restoreInstallerManifest } from "./project.ts";
export { repositoryLocalIdentity, restoreRepositoryLocalIdentity } from "./repository-identity.ts";

export type SetupQuestion = (prompt: string) => Promise<string>;

/** Converter-produced current admission for the installer-only guided path. */
export type InstallerSetupInput = Readonly<{
  roots: readonly string[] | null;
  instructions: Readonly<{ configuration: AgentInstructionsConfigV3; expectedSha256: Sha256 }> | null;
}> | null;

const asErrorCode = (error: unknown): string | null =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : null;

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

/** Current strict v5 readback, or proven absence. Historical versions are not admitted here. */
const readConfiguredForSetup = (stateRoot: string, publication?: InstallerConfigPublication): OrderConfigV5 | null => {
  if (publication === undefined) return readOrderConfigIfPresent(stateRoot);
  try {
    return readOrderConfig(stateRoot);
  } catch (error) {
    if (asErrorCode(error) === "ENOENT") return null;
    throw error;
  }
};

/** Current strict v3 saved-instruction state; the shipped catalog is the only baseline. */
const observeSavedInstructionsForSetup = (stateRoot: string): ProjectAgentInstructionsState =>
  readAgentInstructionsState(stateRoot);

/** One exact Project's model row; every other Project row is carried unchanged. */
const withProjectModel = (
  base: AgentInstructionsConfigV3,
  project: ConfiguredProject,
  model: OpenCodeModelRef,
): AgentInstructionsConfigV3 => {
  const projectId = ProjectIdSchema.parse(project.manifest.projectId);
  const existing = base.projectSettings.find((row) => row.projectId === projectId);
  if (existing && existing.repositoryRoot !== project.repositoryRoot) {
    throw new TypeError("Project identity changed. Resolve the saved configuration before selecting a model.");
  }
  const others = base.projectSettings.filter((settings) => settings.projectId !== projectId);
  return AgentInstructionsConfigV3Schema.parse({
    ...base,
    projectSettings: [
      ...others,
      {
        projectId,
        repositoryRoot: project.repositoryRoot,
        defaultModel: model,
        assignmentOverrides: existing?.assignmentOverrides ?? [],
        assignmentModels: existing?.assignmentModels ?? [],
        promptOverrides: existing?.promptOverrides ?? [],
        skillOverrides: existing?.skillOverrides ?? [],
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
  _onIncompleteDatabaseInspection: () => void = () => {},
  manifestEffects?: InstallerManifestEffects,
  identityWritten: (root: string, before: RepositoryGitIdentity, written: RepositoryGitIdentity) => void = () => {},
  installerInput: InstallerSetupInput = null,
  selectedProject?: (project: ConfiguredProject) => void,
): Promise<number> => {
  const stateRoot = resolveStateRoot(environment);
  requireSetupHome(environment);
  const currentConfig = installerInput?.roots == null ? readConfiguredForSetup(stateRoot, publication) : null;

  // Established recovery never selects a provider or assigns a Project.
  if (publication !== undefined && established) {
    const preparedInstructions = installerInput?.instructions;
    if (preparedInstructions != null) {
      const written = writeAgentInstructionsExpected(
        stateRoot,
        preparedInstructions.expectedSha256,
        preparedInstructions.configuration,
        publication.instructions,
      );
      if (written === null) throw new TypeError("saved agent instructions changed during conversion");
    }
    const retained =
      currentConfig ??
      OrderConfigV5Schema.parse({
        version: 5,
        repositoryRoots: installerInput?.roots ?? [],
        projectReferences: [],
      });
    writeOrderConfig(stateRoot, retained, publication);
    writeStdout(
      currentConfig !== null
        ? "Order configuration version 5 retained unchanged.\n"
        : "Order configuration version 5 initialized for established recovery.\n",
    );
    if (retained.repositoryRoots.length === 0) {
      writeStdout("requires operator action: connect a READY Project in browser Settings.\n");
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
      let creatingManifest = false;
      const prove = async (path: string, retained: boolean): Promise<string> => {
        if (!isAbsolute(path)) throw new TypeError("configured root must be absolute");
        const exact = proveConfiguredDirectoryRoots([path])[0]!;
        if (retained && exact !== path) throw new TypeError("stored root identity changed");
        if ([stateRoot, ...accepted].some((root) => pathIsWithin(root, exact) || pathIsWithin(exact, root))) {
          throw new TypeError("configured roots must remain path-disjoint");
        }
        if (target) {
          try {
            await loadConfiguredProjects([exact]);
          } catch (error) {
            if (publication === undefined || retained) throw error;
            const proposal = await inspectProjectManifestBootstrap(exact);
            const consent = await question(
              `Create pontivus-order.toml for new Project ${proposal.manifest.projectId} at ${exact} (SHA-256 ${proposal.sha256})? [yes/no]: `,
            );
            if (consent.trim().toLowerCase() !== "yes") throw error;
            creatingManifest = true;
            const created = await prepareProjectRootForInstall(
              exact,
              projectManifestCreated,
              manifestEffects,
              proposal.sha256,
            );
            if (!created || created[1] === null) throw new TypeError("Project bootstrap identity changed");
            await loadConfiguredProjects([exact]);
            creatingManifest = false;
          }
        }
        return exact;
      };
      for (const root of roots) {
        let candidate = root;
        let retained = initial.includes(root);
        while (candidate !== "") {
          try {
            const exact = await prove(candidate, retained);
            result.push(exact);
            accepted.push(exact);
            break;
          } catch (error) {
            if (creatingManifest) throw error;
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

  const initialRoots: readonly string[] = installerInput?.roots ?? currentConfig?.repositoryRoots ?? [];
  if (publication !== undefined || reconfigure || currentConfig === null)
    installerRoots = { repositoryRoots: await repairInstallerRoots(initialRoots), projectReferences: [] };

  const reproveInstallerRoots = async (): Promise<boolean> => {
    if (installerRoots === null) return true;
    try {
      const roots = installerRoots;
      const pathsStillExact = (): boolean => {
        const exact = buildOrderConfig(roots.repositoryRoots, roots.projectReferences);
        return (
          JSON.stringify(exact.repositoryRoots) === JSON.stringify(roots.repositoryRoots) &&
          JSON.stringify(exact.projectReferences) === JSON.stringify(roots.projectReferences)
        );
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
      let incomplete =
        configured.length === 0 ||
        configured.some(
          (project) =>
            !instructions.configuration.projectSettings.some(
              (row) => row.projectId === project.manifest.projectId && row.repositoryRoot === project.repositoryRoot,
            ),
        );
      for (const settings of instructions.configuration.projectSettings) {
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
      if (incomplete) {
        writeStdout("Select a model for each incomplete Project in browser Project configuration.\n");
        return 1;
      }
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

  // Historical model and unscoped reference roots are evidence only. The
  // operator may explicitly adopt reference roots for this one Project; a model
  // is always chosen from the observed usable models below.
  let referenceRoots: readonly string[] = [];
  const firstReference = (
    await question(`STAGE reference roots for Project ${projectId} (first path, blank for none): `)
  ).trim();
  if (firstReference !== "") {
    referenceRoots = await collectRoots(
      firstReference,
      `Add another STAGE reference root for Project ${projectId} (blank to continue): `,
      question,
    );
  }

  const projectReferences: OrderConfigProjectReferenceInput[] = [];
  for (const grant of currentConfig?.projectReferences ?? []) {
    if (grant.projectId === projectId) continue;
    const registered = configuredProjects.some(
      (row) => row.manifest.projectId === grant.projectId && row.repositoryRoot === grant.repositoryRoot,
    );
    if (!registered) throw new TypeError("Project reference identity changed during setup");
    projectReferences.push(grant);
  }
  if (referenceRoots.length > 0) {
    projectReferences.push({ projectId, repositoryRoot: project.repositoryRoot, referenceRoots });
  }
  if (installerRoots !== null) installerRoots = { repositoryRoots, projectReferences };
  const config = buildOrderConfig(repositoryRoots, projectReferences);

  const admittedInstructions = installerInput?.instructions;
  const saved = admittedInstructions == null ? observeSavedInstructionsForSetup(stateRoot) : null;
  const instructionBase: AgentInstructionsConfigV3 | undefined =
    admittedInstructions?.configuration ?? saved?.configuration;
  const expected: Sha256 | undefined = admittedInstructions?.expectedSha256 ?? saved?.sha256;
  if (instructionBase === undefined || expected === undefined) {
    throw new TypeError("current agent instructions could not be observed for setup");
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
  if (!(await reproveInstallerRoots())) throw new TypeError("configured root identity changed after model selection");
  const selectedModel = models[selectedIndex]!;
  const instructionWrite: Readonly<{
    configuration: AgentInstructionsConfigV3;
    expected: Sha256;
  }> = {
    configuration: withProjectModel(instructionBase, project, selectedModel),
    expected,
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
      const observed = await loadConfiguredProjects(config.repositoryRoots);
      if (
        !observed.some((row) => row.manifest.projectId === projectId && row.repositoryRoot === project.repositoryRoot)
      )
        throw new TypeError("selected Project registration changed during setup");
      if (instructionWrite !== null) {
        const written = writeAgentInstructionsExpected(
          stateRoot,
          instructionWrite.expected,
          instructionWrite.configuration,
          publication?.instructions,
        );
        if (written === null) throw new TypeError("saved agent instructions changed during setup");
      }
    },
  );
  if (identityResult !== 0) return identityResult;
  selectedProject?.(project);
  writeStdout("Order configuration complete.\n");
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
  installerInput: InstallerSetupInput = null,
  selectedProject?: (project: ConfiguredProject) => void,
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
    installerInput,
    selectedProject,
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

export const requireFreshInstallerReadiness = async (
  environment: NodeJS.ProcessEnv,
  selected: ConfiguredProject | undefined,
): Promise<void> => {
  if (!selected) throw new TypeError("fresh installation lacks explicit Project selection");
  const readiness = await observeInstalledReadiness(environment);
  const rows = readiness.projects.filter((row) => row.projectId === selected.manifest.projectId);
  const row = rows[0];
  if (
    !readiness.ready ||
    readiness.blockers.length !== 0 ||
    rows.length !== 1 ||
    !row ||
    row.repositoryRoot !== selected.repositoryRoot ||
    !row.ready ||
    row.blockers.length !== 0
  ) {
    const blockers = [...readiness.blockers, ...(row?.blockers ?? [])];
    throw new TypeError(
      `Fresh installation requires the selected Project ${selected.manifest.projectId} at ${selected.repositoryRoot}. ` +
        (blockers.join(", ") || "Verify Project registration and readiness."),
    );
  }
};

export const reportEstablishedInstallerReadiness = async (
  environment: NodeJS.ProcessEnv,
  writeStdout: (value: string) => void,
): Promise<void> => {
  try {
    const readiness = await observeInstalledReadiness(environment);
    for (const project of readiness.projects) {
      if (project.blockers.length > 0)
        writeStdout(`Project ${project.projectId} requires attention: ${project.blockers.join(", ")}\n`);
    }
    writeStdout(
      readiness.ready && readiness.projects.length > 0 && readiness.projects.every((project) => project.ready)
        ? "Productive readiness confirmed.\n"
        : readiness.ready
          ? "Complete the affected Project configuration in browser Settings.\n"
          : `Requires operator action in browser Settings: ${readiness.blockers.join(", ")}\n`,
    );
  } catch {
    writeStdout("Productive readiness could not be confirmed; inspect browser Settings.\n");
  }
};
