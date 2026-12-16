import { scenarioRunner } from "./daemon-support.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { parseProjectAgentInstructionsConfig } from "../src/core/agent-instructions.ts";
import {
  createRepository,
  providerEnvironment,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";
import { createFakeOpenCode } from "./ready-provider.ts";
import type {
  AccountBlockerOutput,
  ActivationRefusalOutput,
  ActiveRunOutput,
  AffectedReadinessOutput,
  CandidateOutput,
  ConditionalSelectorsOutput,
  ConnectRepositoryOutput,
  DisconnectHistoryOutput,
  DocumentRootOutput,
  IndependentModelOutput,
  LibraryConflictOutput,
  LibrarySaveOutput,
  ModelPreflightOutput,
  ModelSelectionOutput,
  ProjectModelCasHttpOutput,
  ProviderUnavailableOutput,
  SharedSkillOutput,
  StructuralRecoveryOutput,
  UndrainedOutput,
} from "./daemon-settings-scenarios.ts";

registerDaemonCleanup();

const scenarioModule = "tests/daemon-settings-scenarios.ts";

const runScenario = scenarioRunner<string>(scenarioModule);

describe("daemon control plane", () => {
  it("keeps ready repository work admissible when an unrelated configured repository needs attention", async () => {
    const readyRepository = createRepository("settings-ready");
    const driftedRepository = createRepository("settings-drifted-unrelated");
    const state = tempDir("order-settings-affected-readiness-");
    const binary = createFakeOpenCode();

    const output = await runScenario<AffectedReadinessOutput>(
      "affected-readiness",
      [readyRepository, driftedRepository, state],
      providerEnvironment(binary, state),
    );

    // P6 §35.3: the unrelated ATTENTION repository is not aggregated globally;
    // global readiness here is governed by the common bootstrap prerequisite.
    expect(output.global.ready).toBe(false);
    // P6 §35.3: an unrelated ATTENTION repository is never aggregated into an
    // installation-global blocker; it appears only against its own Project row.
    expect(output.global.blockers).not.toContain("REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION");
    const readyRow = output.global.projects.find((project) => project.projectId === "settings-ready");
    expect(readyRow).toBeDefined();
    expect(readyRow?.repositoryRoot).toBe(readyRepository);
    expect(readyRow?.blockers).not.toContain("REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION");
    // This fixture has no saved Project settings row, so the exact target-local
    // prerequisite is the typed refusal — never the unrelated repository's
    // attention. Execution roots remain isolated to the ready repository.
    expect(output.stageFailure).toContain("PROJECT_CONFIGURATION_REQUIRED");
    expect(output.stageFailure).not.toContain("REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION");
    expect(output.executionRoots).toEqual([readyRepository]);
  });

  it("does not globally exclude ready repositories for a configured but unavailable default model", async () => {
    const repository = createRepository("settings-independent-model");
    const state = tempDir("order-settings-independent-model-");
    const binary = createFakeOpenCode();
    const output = await runScenario<IndependentModelOutput>(
      "independent-model",
      [repository, state],
      providerEnvironment(binary, state),
    );
    expect(output.installation.ready).toBe(false);
    expect(output.installation.blockers).toContain("MODEL_INVALID");
    expect(output.roots).toEqual([repository]);
  });

  it("keeps a structurally valid project visible and authorable when declared authority is unavailable", async () => {
    const repository = createRepository("structural-recovery");
    const state = tempDir("order-structural-recovery-");
    const binary = createFakeOpenCode();
    const output = await runScenario<StructuralRecoveryOutput>(
      "structural-recovery",
      [repository, state],
      providerEnvironment(binary, state),
    );
    expect(output.observed[0]).toMatchObject({
      status: "READY",
      projectId: "structural-recovery",
    });
    expect(output.roots).toEqual([repository]);
    expect(output.projects).toEqual(["structural-recovery"]);
    expect(output.created.id).toMatch(/^work_/);
    expect(output.authorityFailure).toContain("source is not selected");
    expect(output.global.blockers).not.toContain(
      "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION",
    );
    expect(output.recovered).toBe("structural-recovery");
  });

  it("classifies a configured root without Git metadata as unavailable", async () => {
    const repository = createRepository("settings-missing-git");
    const output = await runScenario<CandidateOutput>("missing-git", [repository]);

    expect(output).toMatchObject({
      status: "ATTENTION",
      attention: ["REPOSITORY_UNAVAILABLE"],
    });
  });

  it("activates connected repositories through immutable runtime replacement and rejects stale config identity", async () => {
    const repository = createRepository("settings-connect");
    const state = tempDir("order-settings-connect-");
    const binary = createFakeOpenCode();

    const output = await runScenario<ConnectRepositoryOutput>(
      "connect-repository",
      [repository, state],
      providerEnvironment(binary, state),
    );

    expect(output.runtimeReplaced).toBe(true);
    expect(output.oldSchedulerStopped).toBe(true);
    expect(output.oldSchedulerArmed).toBe(false);
    expect(output.candidateSchedulerStopped).toBe(false);
    expect(output.candidateSchedulerArmed).toBe(true);
    expect(output.mutationActive).toBe(false);
    expect(output.activeConfig.repositoryRoots).toEqual([repository]);
    expect(output.persisted.config.repositoryRoots).toEqual([repository]);
    expect(output.stale).toContain("changed since it was loaded");
  });

  it("U2-C01.02 failed predecessor drain refuses configuration replacement and live rearm", async () => {
    const state = tempDir("order-settings-undrained-");
    const output = await runScenario<UndrainedOutput>(
      "undrained-predecessor",
      [state],
    );
    expect(output.failure).toContain("unproved effect");
    expect(output.rearm).toContain("custody remains unproved");
    expect(output).toMatchObject({
      sameOwner: true,
      stopped: true,
      retained: 1,
      unchanged: true,
    });
  });

  it("retains disconnected repository history while removing it from productive work projection", async () => {
    const repository = createRepository("settings-disconnect");
    const state = tempDir("order-settings-disconnect-");
    const binary = createFakeOpenCode();

    const output = await runScenario<DisconnectHistoryOutput>(
      "disconnect-history",
      [repository, state],
      providerEnvironment(binary, state),
    );

    expect(output.visible).toEqual([]);
    expect(output.stored).toEqual([output.createdId]);
  });

  it("blocks Settings activation during coordinator admission and leaves persisted config unchanged", async () => {
    const repository = createRepository("settings-blocked");
    const state = tempDir("order-settings-blocked-");
    const binary = createFakeOpenCode();

    const output = await runScenario<ActivationRefusalOutput>(
      "blocked-admission",
      [repository, state],
      providerEnvironment(binary, state),
    );

    expect(output.failure).toContain("coordinator work is being admitted");
    expect(output.same).toBe(true);
  });

  it("keeps a valid connected repository when the provider is unavailable and reports it as readiness", async () => {
    const repository = createRepository("settings-provider-unavailable");
    const state = tempDir("order-settings-provider-unavailable-");
    const missingBinary = join(state, "missing-opencode");

    const output = await runScenario<ProviderUnavailableOutput>(
      "provider-unavailable",
      [repository, state, missingBinary],
    );

    // SD-04D: a missing provider or future WorkItem-specific authority does not
    // undo valid connected setup; readiness reports the productive blocker.
    expect(output.failure).toBeNull();
    expect(output.readiness?.ready).toBe(false);
    expect(output.readiness?.blockers).toContain(
      "OPENCODE_ACCOUNT_OBSERVATION_FAILED",
    );
    expect(output.readiness?.blockers ?? []).not.toContain(
      "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION",
    );
    expect(output.sameRuntime).toBe(false);
    expect(output.configGainedRepository).toBe(true);
    expect(output.runtimeConfigGainedRepository).toBe(true);
    expect(output.oldSchedulerStopped).toBe(true);
    expect(output.candidateSchedulerArmed).toBe(true);
    expect(output.mutationActive).toBe(false);
    expect(output.connected).toEqual([
      {
        repositoryRoot: repository,
        status: "READY",
        attention: [],
      },
    ]);
  });

  it("rejects unavailable model changes without mutating canonical config", async () => {
    const state = tempDir("order-settings-model-preflight-");
    const binary = createFakeOpenCode();

    const output = await runScenario<ModelPreflightOutput>(
      "model-preflight",
      [state],
      providerEnvironment(binary, state),
    );

    expect(output.failure).toContain("not currently available");
    expect(output.same).toBe(true);
    expect(output.sameRuntime).toBe(true);
  });

  it("blocks Settings activation during OpenCode login/account mutation", async () => {
    const repository = createRepository("settings-account-blocker");
    const state = tempDir("order-settings-account-blocker-");
    const binary = createFakeOpenCode();

    const output = await runScenario<AccountBlockerOutput>(
      "account-blocker",
      [repository, state],
      providerEnvironment(binary, state),
    );

    expect(output.mutationFailure).toContain(
      "OpenCode account control is active",
    );
    expect(output.loginFailure).toContain("OpenCode login is active");
    expect(output.same).toBe(true);
  });

  it("blocks Settings activation while a Run is active", async () => {
    const repository = createRepository("settings-active-run");
    const candidateRepository = createRepository(
      "settings-active-run-candidate",
    );
    const state = tempDir("order-settings-active-run-");

    const output = await runScenario<ActiveRunOutput>(
      "active-run",
      [repository, candidateRepository, state],
    );

    expect(output.failure).toContain("Order Run is active");
    expect(output.same).toBe(true);
    expect(output.sameRuntime).toBe(true);
  });

  it("rejects stale/conflicting document-root changes and active repository work without mutation", async () => {
    const repository = createRepository("document-root-admission");
    const state = tempDir("order-document-root-admission-");

    const output = await runScenario<DocumentRootOutput>(
      "document-root",
      [repository, state],
    );

    expect(String(output.stale)).toContain("manifest changed");
    expect(String(output.conflict)).toContain("conflicting bytes");
    expect(String(output.execution)).toContain(
      "repository signed work is active",
    );
    expect(String(output.acceptance)).toContain(
      "repository signed work is active",
    );
    expect(String(output.acceptanceDisconnect)).toContain(
      "repository disconnect is blocked by signed work",
    );
    expect(output.configUnchanged).toBe(true);
    expect(output.acceptanceTargetExists).toBe(false);
    expect(String(output.activeRun)).toContain("active Run");
    expect(output.manifestUnchanged).toBe(true);
    expect(output.oldRootExists).toBe(true);
    expect(output.staleTargetExists).toBe(false);
    expect(output.executionTargetExists).toBe(false);
    expect(output.runTargetExists).toBe(false);
  });
  it("U2-DEC06-LIBRARY-SAVE-ADOPT", async () => {
    const state = tempDir("order-settings-library-adopt-");
    const output = await runScenario<LibrarySaveOutput>(
      "library-save-adopt",
      [state],
    );
    expect(output.records).toBe(10);
    expect(output.sha).toBe(
      "sha256:cb095c239c6eb53fc783ea6ae769b1290ab8cf381abdb7ab874c0cef7c61d9d6",
    );
    expect(output.curated).toBe(10);
    expect(output.saved).toBe(true);
    expect(output.preserved).toBe(true);
    expect(output.catalogUnchanged).toBe(true);
  });

  it("U2-DEC06-LIBRARY-SAVE-CONFLICT", async () => {
    const state = tempDir("order-settings-library-conflict-");
    const output = await runScenario<LibraryConflictOutput>(
      "library-save-conflict",
      [state],
    );
    expect(output.stale).toBe(true);
    expect(output.unqualified).toContain("unqualified skill");
    expect(output.tampered).not.toBeNull();
    expect(output.unchanged).toBe(true);
    expect(output.skillCount).toBe(22);
    expect(output.localCreated).toBe(true);
    expect(output.unrelatedUnchanged).toBe(true);
    expect(output.invalidOrigin).toContain("does not match its immutable source record");
    expect(output.removed).toContain("preserves the existing skill");
  });
});
describe("settings model-selection persistence (D06.1)", () => {
  it("S-03 authenticates Project A/B model CAS and refuses stale, unavailable and foreign writes before effects", async () => {
    const state = tempDir("order-settings-project-model-cas-http-");
    const binary = createFakeOpenCode();
    const output = await runScenario<ProjectModelCasHttpOutput>(
      "project-model-cas-http",
      [state],
      providerEnvironment(binary, state),
    );
    expect(output.initialSha).not.toBe(output.savedSha);
    expect(output.savedSha).not.toBe(output.competingSha);
    expect(output.competingSha).not.toBe(output.recoveredSha);
    expect(output.staleStatus).toBe(409);
    expect(output.staleCode).toBe("CURRENT_STATE_CONFLICT");
    expect(output.unavailableStatus).toBe(409);
    expect(output.unavailableCode).toBe("CURRENT_STATE_CONFLICT");
    expect(output.foreignStatus).toBe(409);
    expect(output.foreignCode).toBe("CURRENT_STATE_CONFLICT");
    expect(output.missingModelCode).toBe("PROJECT_MODEL_REQUIRED");
    expect(output.staleBytesUnchanged).toBe(true);
    expect(output.refusalBytesUnchanged).toBe(true);
    expect(output.projectBUnchanged).toBe(true);
    expect(output.historicalRunUnchanged).toBe(true);
    expect(output.readbackCurrent).toBe(true);
    expect(output.recoveredModel).toBe(true);
  });

  it("saves a modelSelection edit with a fresh whole-config SHA and fails closed on a stale hash", async () => {
    const state = tempDir("order-settings-model-selection-");
    const binary = createFakeOpenCode();

    const output = await runScenario<ModelSelectionOutput>(
      "model-selection",
      [state],
      providerEnvironment(binary, state),
    );

    expect(output.savedSha).not.toBeNull();
    expect(output.savedSha).not.toBe(output.beforeSha);
    expect(output.savedSha).toBe(output.afterSaveSha);
    expect(output.savedModel).toEqual({
      providerID: "opencode",
      id: "glm-5.3-flash-free",
    });
    // The whole-config inventory is derived from the real shipped catalog, not a
    // hardcoded count: the agent-instruction catalog inventory changes over time.
    const shipped = parseProjectAgentInstructionsConfig(
      new Uint8Array(readFileSync("resources/agent-instructions.json")),
    );
    expect(output.afterSaveHasInventory).toBe(
      `${shipped.skills.length}/${shipped.prompts.length}/${shipped.assignments.length}`,
    );
    expect(output.stale).toBeNull();
    expect(output.afterStaleSha).toBe(output.afterSaveSha);
    expect(output.bufferPreserved).toBe(true);
    expect(output.conflict).toMatchObject({
      status: 409,
      code: "CURRENT_STATE_CONFLICT",
    });
    // Renaming a catalog skill id fails closed under the canonical schema's
    // required-skill reference integrity (the shipped catalog inventory changed
    // since the old fixed-message oracle); flipping an assignment key still
    // fails under the fixed-inventory owner. Both mutations remain refused.
    expect(output.changedSkillId).toContain("unresolved required skill research");
    expect(output.changedAssignmentKey).toContain("fixed");
  });

  it("S-UAT-02 saves shared skill without changing unrelated Project", async () => {
    const state = tempDir("order-settings-shared-skill-");
    const output = await runScenario<SharedSkillOutput>(
      "shared-skill-unrelated-project",
      [state],
    );
    expect(output.saved).toBe(true);
    expect(output.newSkillPresent).toBe(true);
    expect(output.bothRowsPresent).toBe(true);
    expect(output.aUnchanged).toBe(true);
    expect(output.bUnchanged).toBe(true);
    expect(output.configUnchanged).toBe(true);
  });

});

describe("conditional selector lifecycle under model selection (D06.1/D06.4)", () => {
  it("leaves conditional-selector validation and retention unchanged by model-selection edits", async () => {
    const repository = createRepository("registered-alpha");
    const state = tempDir("order-settings-model-selectors-");
    const binary = createFakeOpenCode();

    const output = await runScenario<ConditionalSelectorsOutput>(
      "conditional-selectors",
      [repository, state],
      providerEnvironment(binary, state),
    );

    expect(output.modelOnlyEdit).toBeNull();
    expect(output.unknownProject).toContain(
      "conditional instruction selector requires a configured READY project",
    );
    expect(output.unknownConcern).toContain(
      "conditional instruction selector requires an exact manifest concern",
    );
    expect(output.retainedAfterDisconnect).toBeNull();
    expect(output.newSelectorAfterDisconnect).toContain(
      "conditional instruction selector requires a configured READY project",
    );
  });
});
