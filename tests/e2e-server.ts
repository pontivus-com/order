/**
 * IA26 P7 fixture owner: a real Bun/SQLite/HTTP Workbench, not intercepted API
 * responses. Seeded histories prove rendered consumer behavior only. The seed
 * is not a substitute for productive provider/conformance/QA acceptance.
 *
 * Start after the production Vite build: bun tests/e2e-server.ts
 * The sole stdout line is the authenticated daemon origin for the Playwright
 * consumer. Browser authentication still uses the production /connect route.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { currentFileArtifact } from "../src/daemon/authority.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { closeOrderDatabase, openOrderDatabase } from "../src/shell/sqlite.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import {
  conformStage,
  ensureFixtureProjectSettings,
  openAuthenticatedDaemon,
  prepareSignoffFixture,
  seedCandidateFixture,
  signOffFixture,
} from "./daemon-fixtures.ts";
import { createFakeOpenCode, createRepository, fixturePlan, providerEnvironment } from "./daemon-support.ts";

const run = async (): Promise<void> => {
  const repositoryRoot = createRepository();
  const stateRoot = mkdtempSync(join(tmpdir(), "order-ia26-state-"));
  const binary = createFakeOpenCode();
  Object.assign(process.env, providerEnvironment(binary, stateRoot));
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;

  const config = {
    version: 5 as const,
    repositoryRoots: [repositoryRoot],
    projectReferences: [{ projectId: "fixture" as const, repositoryRoot, referenceRoots: [] }],
  };
  writeOrderConfig(stateRoot, config);
  ensureFixtureProjectSettings(stateRoot, repositoryRoot);
  const database = openOrderDatabase(stateRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  try {
    // The existing signed-fixture owner supplies real source, Git, ArtifactRefs,
    // immutable Approval, Runs and SQLite events. No browser-only state exists.
    const criterion = "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW";
    const signedPlan = fixturePlan.replace('"acceptanceRefs":[]',
      '"acceptanceRefs":["' + criterion + '"]');
    if (signedPlan === fixturePlan) throw new TypeError("fixture criterion was not bound");
    const work = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", signedPlan);
    for (const [stage, path, layer] of [
      ["R1", "docs/r1.md", "P1"],
      ["R2", "docs/r2.md", "P3"],
      ["DESIGN", "docs/design.md", "P6"],
      ["PLAN", "docs/plan.md", "P7"],
      ["R3", "docs/r3.md", "P7"],
    ] as const) {
      const artifact = await currentFileArtifact(runtime, work, path, stage, layer);
      await conformStage(runtime, work.id, stage, artifact);
    }
    const approval = await signOffFixture(runtime, work.id, "fixture operator");
    await seedCandidateFixture(runtime, work, approval, {
      repositoryRoot, realPatch: true, criterionRef: criterion,
    });
    const daemon = await openAuthenticatedDaemon(runtime);
    try {
      // stdout is solely the loopback address; all authoritative fixture
      // identities must be queried through the real authenticated API.
      process.stdout.write(daemon.origin + "\n");
      await new Promise<void>((resolve) => {
        process.once("SIGINT", () => resolve());
        process.once("SIGTERM", () => resolve());
      });
    } finally {
      await daemon.stop();
    }
  } finally {
    await closeOrderDatabase(stateRoot, database);
    rmSync(stateRoot, { recursive: true, force: true });
    rmSync(repositoryRoot, { recursive: true, force: true });
  }
};

await run().catch((error: unknown) => {
  process.stderr.write(String(error instanceof Error ? error.stack ?? error.message : error) + "\n");
  process.exitCode = 1;
});
