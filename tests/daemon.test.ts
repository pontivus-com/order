import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { orderVersion } from "../src/version.ts";
import { OrderConfigV5Schema } from "../src/core/contracts.ts";
import { readOrderConfigState, writeOrderConfig } from "../src/shell/config.ts";

import {
  buildProductiveBOrderConfig,
  buildPriorOrderConfig,
  buildProjectScopedFixtures,
  createFakeOpenCode,
  createRepository,
  ensureFixtureDist,
  providerEnvironment,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";
import type {
  AccountRemovalOutput,
  DaemonHttpOutput,
  DriftConfigOutput,
  DriftReconnectOutput,
  EmptyV4Output,
  MigrationOutput,
  RollbackOutput,
  SettingsHttpSwapOutput,
  SettingsReconnectOutput,
  SourceBodyOutput,
} from "./daemon-scenarios.ts";

registerDaemonCleanup();

const scenarioModule = join(process.cwd(), "tests", "daemon-scenarios.ts");

/** Spawn the Bun-only child that owns the real daemon effects. Only canonical
 * facts and ids cross the process boundary; this Node host keeps the case
 * identities, setup and every assertion. */
const runScenario = <T>(
  name: string,
  args: readonly string[] = [],
  environment: Record<string, string> = {},
): T => {
  const result = spawnSync("bun", [scenarioModule, name, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, ...environment },
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout);
  }
  const value: unknown = JSON.parse(result.stdout.trim());
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("daemon scenario did not return a canonical fact object");
  }
  return value as T;
};

describe("daemon control plane", () => {
  it("boots with valid incomplete v4 configuration and with a drifted configured repository", () => {
    ensureFixtureDist();
    const binary = createFakeOpenCode();

    const emptyState = tempDir("order-daemon-empty-v4-");
    const empty = runScenario<EmptyV4Output>(
      "empty-v4",
      [emptyState, binary],
      providerEnvironment(binary, emptyState),
    );
    // Strict v5 incomplete config: two empty canonical lists and no
    // installation-global model. The original v4 preimage this case once used
    // is now exercised only under the installer converter owner.
    expect(empty.config).toMatchObject({ version: 5, repositoryRoots: [], projectReferences: [] });
    expect(empty.config).not.toHaveProperty("model");
    expect(empty.schedulerStopped).toBe(false);
    expect(empty.readiness.ready).toBe(false);
    expect(empty.readiness.blockers).toContain("REPOSITORY_REQUIRED");
    expect(empty.readiness.blockers).toContain("MODEL_INVALID");

    const repository = createRepository("drifted");
    const driftState = tempDir("order-daemon-drift-v4-");
    const driftConfig = runScenario<DriftConfigOutput>("drift-config", [driftState, repository]);
    expect(driftConfig.version).toBe(5);
    rmSync(repository, { recursive: true, force: true });

    const drift = runScenario<DriftReconnectOutput>(
      "drift-reconnect",
      [driftState, binary],
      providerEnvironment(binary, driftState),
    );
    expect(drift.repositories).toEqual([expect.objectContaining({
      status: "ATTENTION",
      attention: ["REPOSITORY_UNAVAILABLE"],
    })]);
    expect(drift.schedulerStopped).toBe(false);
  });

  it("converges daemon boot configuration to strict v5 Project fences and v3 instructions", () => {
    const rootA = tempDir("order-daemon-v5-root-a-");
    const rootB = tempDir("order-daemon-v5-root-b-");
    const state = tempDir("order-daemon-v5-state-");
    const fixtures = buildProjectScopedFixtures({
      repositoryRootA: rootA,
      repositoryRootB: rootB,
    });

    // The boot config the daemon reads is strict v5: two exact ProjectId/root
    // fences, no installation-global model and no global reference roots.
    expect(fixtures.orderConfig.version).toBe(5);
    expect(OrderConfigV5Schema.safeParse(fixtures.orderConfig).success).toBe(true);
    expect(fixtures.orderConfig.projectReferences.map((reference) => reference.projectId))
      .toEqual([fixtures.projectAId, fixtures.projectBId]);
    expect(fixtures.orderConfig).not.toHaveProperty("model");
    expect(fixtures.orderConfig).not.toHaveProperty("referenceRoots");

    // The canonical shell writers persist and read back that exact v5 state.
    writeOrderConfig(state, fixtures.orderConfig);
    expect(readOrderConfigState(state).config).toEqual(fixtures.orderConfig);

    // A remains unregistered while B alone stays fully productive.
    const productiveB = buildProductiveBOrderConfig({ repositoryRootB: rootB });
    expect(productiveB.repositoryRoots).toHaveLength(1);
    expect(productiveB.projectReferences).toEqual([{
      projectId: fixtures.projectBId,
      repositoryRoot: productiveB.repositoryRoots[0],
      referenceRoots: [],
    }]);

    // Rollback restores registered roots with no Project grants; no historical
    // global model or unscoped reference root becomes a productive default.
    const prior = buildPriorOrderConfig([rootA, rootB]);
    expect(prior.projectReferences).toEqual([]);
    expect(prior.repositoryRoots).toHaveLength(2);
    expect(prior).not.toHaveProperty("model");
    expect(prior).not.toHaveProperty("referenceRoots");

    // Saved v3 workflow state stays Project-fenced; no global modelSelection
    // fallback can select a model for either Project.
    expect(fixtures.instructions.projectSettings.map((settings) => settings.projectId))
      .toEqual([fixtures.projectAId, fixtures.projectBId]);
    expect(fixtures.instructions).not.toHaveProperty("modelSelection");
  });

  it("blocks account removal during active Runs and reports account-required readiness after final removal", () => {
    const repository = createRepository("account-removal");
    const state = tempDir("order-account-removal-");
    const binary = createFakeOpenCode();

    const output = runScenario<AccountRemovalOutput>(
      "account-removal",
      [repository, state, binary],
      providerEnvironment(binary, state),
    );
    expect(output.blocked).toContain("ACTIVE_RUN");
    expect(output.afterBlocked.accounts).toHaveLength(1);
    expect(output.afterBlocked.activeAccountId).toBe("credential_fixture");
    expect(output.removed.accounts).toEqual([]);
    expect(output.removed.activeAccountId).toBeNull();
    expect(output.readiness.ready).toBe(false);
    expect(output.readiness.blockers).toContain("OPENCODE_ACCOUNT_REQUIRED");
  });

  it("rediscovers retained WorkItems after reconnecting the same repository", () => {
    const repository = createRepository("settings-reconnect");
    const state = tempDir("order-settings-reconnect-");
    const binary = createFakeOpenCode();

    const output = runScenario<SettingsReconnectOutput>(
      "settings-reconnect",
      [repository, state, binary],
      providerEnvironment(binary, state),
    );

    expect(output.hidden).toEqual([]);
    expect(output.visible).toEqual([output.createdId]);
  });

  it("serves the replacement runtime immediately after a Settings HTTP mutation", () => {
    const repository = createRepository("settings-http-swap");
    const state = tempDir("order-settings-http-swap-");
    const binary = createFakeOpenCode();
    ensureFixtureDist();

    const output = runScenario<SettingsHttpSwapOutput>(
      "settings-http-swap",
      [repository, state, binary],
      providerEnvironment(binary, state),
    );

    expect(output.mutationStatus).toBe(200);
    expect(output.runtimeReplaced).toBe(true);
    expect(output.readinessProof).toMatchObject({
      browser: 200, bearer: 200, sameReadiness: true,
      unauthenticated: 401, wrongBearer: 401, otherSettings: 401, unchanged: true,
    });
    expect(output.readinessProof.wrongMethod).toBeGreaterThanOrEqual(400);
    expect(output.after.config.repositoryRoots).toEqual([repository]);
  });

  it("migrates a repository WorkItem document root without rewriting history or bytes", () => {
    const repository = createRepository("document-root");
    const state = tempDir("order-document-root-migration-");
    const targetRoot = "docs/order/migrated-work-items";

    const output = runScenario<MigrationOutput>("document-root-migration", [repository, state, targetRoot]);

    expect(output.migrated).toMatchObject({ status: "READY", workItemsRoot: targetRoot });
    expect(output.afterSourcePath).toBe(
      `${targetRoot}/${output.createdId}/work-request.md`,
    );
    expect(output.sourceBytesEqual).toBe(true);
    expect(output.planBytesEqual).toBe(true);
    expect(output.oldRootExists).toBe(false);
    expect(output.targetRootExists).toBe(true);
    expect(output.diagnostics).toEqual([]);
    expect(output.afterManifestRoot).toBe(targetRoot);
    expect(output.beforeManifestBytes).toContain('projectId = "document-root"');
    expect(output.afterManifestBytes).toContain('projectId = "document-root"');
    expect(output.allArtifacts).toContainEqual(expect.objectContaining(output.historical));
    expect(output.currentLifecycle).toEqual([
      expect.objectContaining({
        path: `${targetRoot}/${output.createdId}/implementation-plan.md`,
        role: "PLAN",
      }),
    ]);
    expect(output.allArtifacts).toContainEqual(expect.objectContaining({
      path: `${targetRoot}/${output.createdId}/implementation-plan.md`,
      role: "PLAN",
    }));
    const migratedPlan = output.allArtifacts.find((artifact) =>
      artifact.role === "PLAN" &&
      artifact.path === `${targetRoot}/${output.createdId}/implementation-plan.md`
    );
    expect(migratedPlan?.id).not.toBe(output.historical.id);
  });

  it("rolls back repository bytes when activation fails after manifest mutation", () => {
    const repository = createRepository("document-root-rollback");
    const state = tempDir("order-document-root-rollback-");
    const targetRoot = "docs/order/rollback-target";

    const output = runScenario<RollbackOutput>("document-root-rollback", [repository, state, targetRoot]);

    expect(output.failure).toContain("repository must be READY before its WorkItem document root can migrate");
    expect(output.manifestRestored).toBe(true);
    expect(output.oldRootExists).toBe(true);
    expect(output.targetExists).toBe(false);
    expect(output.mutationActive).toBe(false);
    // The injected corrupt projection is intentionally retained; rollback must not invent its prior value.
    expect(output.storedPath).toContain("/wrong/work-request.md");
  });

  it("enforces public-health-only, one-time connect, cookie auth, Origin, and no CORS", () => {
    const state = tempDir("order-daemon-http-");
        ensureFixtureDist();

    const output = runScenario<DaemonHttpOutput>("daemon-http", [state]);

    expect(output.healthStatus).toBe(200);
    expect(output.healthBody).toEqual({ status: "ok", version: orderVersion });
    expect(output.unauth).toBe(401);
    expect(output.connectStatus).toBe(303);
    expect(output.location).toBe("/");
    expect(output.cache).toBe("no-store");
    expect(output.referrer).toBe("no-referrer");
    expect(String(output.cookie)).toMatch(
      /^pontivus_order_session=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Strict$/,
    );
    expect(output.reused).toBe(401);
    expect(output.listed).toBe(200);
    expect(output.malformedStatus).toBe(400);
    expect(output.malformedBody).toEqual({
      code: "INVALID_REQUEST",
      message: "request body must contain valid JSON",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.absentStatus).toBe(404);
    expect(output.absentBody).toEqual({
      code: "NOT_FOUND",
      message: "WorkItem does not exist",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.invalidAuthorityReconcileStatus).toBe(400);
    expect(output.invalidAuthorityReconcileBody).toMatchObject({
      code: "INVALID_REQUEST",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.absentAuthorityReconcileStatus).toBe(404);
    expect(output.absentAuthorityReconcileBody).toEqual({
      code: "NOT_FOUND",
      message: "WorkItem does not exist",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    });
    expect(output.missingOrigin).toBe(401);
    expect(output.wrongOrigin).toBe(401);
    expect(output.tickStatus).toBe(401);
    expect(output.tickBody).toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(output.cliTickStatus).toBe(409);
    expect(output.cliTickBody).toMatchObject({
      code: "CURRENT_STATE_CONFLICT",
    });
    expect(output.expired).toBe(401);
    expect(output.cors).toBeNull();
  });

  it("saves only WorkItem body Markdown while preserving exact metadata and complete-file concurrency", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-body-save-");

    const output = runScenario<SourceBodyOutput>("source-body-save", [repository, state]);

    expect(output.currentBody).toMatch(/^# body-only source/);
    expect(output.currentBody).not.toContain('"formatVersion"');
    expect(output.saved.tag).toBe("UPDATED");
    expect(output.savedBytes.startsWith(output.exactEnvelope)).toBe(true);
    expect(output.savedBytes).toContain("Body-only edit remains human Markdown.");
    expect(output.invalid).toContain("missing ordered section");
    expect(output.unchangedAfterInvalid).toBe(true);
    expect(output.stale).toEqual({
      tag: "STALE",
      currentSha256: output.external.sha256,
    });
    expect(output.finalBytes).toContain("# externally changed body-only source");
    expect(output.finalBytes).not.toContain("Removed evidence");
  });
});
