import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WorkItemSchema } from "../src/core/contracts.ts";

import {
  createFakeOpenCode,
  createRepository,
  providerEnvironment,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";
import {
  ApprovalStalenessOutputSchema,
  CompletedSourceOutputSchema,
  DeterministicOutputSchema,
  DocumentationGitOutputSchema,
  DuplicateOutputSchema,
  IdenticalByteOutputSchema,
  MissingSourceOutputSchema,
  MutationConsumersOutputSchema,
  PublicationOutputSchema,
  ReclassificationOutputSchema,
  RegistrationOutputSchema,
  RemediationOutputSchema,
  ResolutionOutputSchema,
  ResumedStageOutputSchema,
  RootRecoveryOutputSchema,
  SettlementOutputSchema,
  SourceDiscoveryOutputSchema,
  SourceShellOutputSchema,
  StaleSaveOutputSchema,
  TitleArchiveOutputSchema,
  WaitingRunOutputSchema,
} from "./daemon-source-contract.ts";
import type { ZodType } from "zod";

registerDaemonCleanup();

const scenarioModule = join(process.cwd(), "tests", "daemon-source-scenarios.ts");

/** Spawn the Bun-only child that owns the real source effects. Only canonical
 * facts and ids are returned across the process boundary; the parent keeps the
 * Node setup, case identities and assertions and never touches a Bun global. */
const runScenario = <T>(
  schema: ZodType<T>,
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
    throw new TypeError("daemon source scenario did not return a canonical fact object");
  }
  return schema.parse(value);
};

describe("daemon control plane", () => {
  it("U2-P02-PUBLICATION", () => {
    const repository = createRepository();
    const output = runScenario(PublicationOutputSchema, "u2-p02-publication", [repository]);
    expect(output.mode).toBe(0o600);
    expect(output.duplicate).toContain("already exists");
    expect(output.stale).toEqual({
      tag: "STALE",
      currentSha256: output.created.sha256,
    });
    expect(output.currentSha256).toBe(output.created.sha256);
    expect(output.bytes).toContain("publication proof");
    expect(output.removal).toEqual({ tag: "REMOVED" });
    expect(output.removalAbsent).toBe(true);
  });

  it("U2-P08-SOURCE-SHELL", () => {
    const repository = createRepository();
    const output = runScenario(SourceShellOutputSchema, "u2-p08-source-shell", [repository]);
    expect(output.archived).toBe(true);
    expect(output.restored).toBe(false);
    expect(output.currentSha256).toBe(output.created.sha256);
  });

  // Each selection invokes only its own real source publication and failed
  // durable settlement. Recovery must adopt that exact effect, never replay it.
  it.each([
    ["U2-C02.01", "create"],
    ["U2-C02.03", "body"],
    ["U2-C02.03-FULL-SOURCE", "full-source"],
    ["U2-C02.04", "title"],
    ["U2-C02.05-ARCHIVE", "archive"],
    ["U2-C02.05-RESTORE", "restore"],
    ["U2-C02.05-ARCHIVE-UNCERTAIN", "archive-uncertain"],
    ["U2-C02.05-RESTORE-UNCERTAIN", "restore-uncertain"],
  ] as const)("%s", (_caseName, effect) => {
    const repository = createRepository();
    const unrelated = createRepository("unrelated-settlement");
    const state = tempDir("order-source-settlement-");
    const output = runScenario(SettlementOutputSchema, "u2-c02-settlement", [repository, unrelated, state, effect]);
    expect(output).toEqual({
      afterFailure:{
        exactDiagnostic:true,rowsUnchanged:true,publishedExact:true,markerExact:true,notLatched:true,guardsReleased:true,
      },
      exactRecovery:true,noDuplicate:true,noReplay:true,idempotent:true,historyPreserved:true,
      queueExact:true,unrelatedUnchanged:true,guardsReleased:true,
    });
  });

  it("U2-C02.02", () => {
    const selected = createRepository("root-recovery-selected");
    const other = createRepository("root-recovery-other");
    const state = tempDir("order-root-recovery-");
    const output = runScenario(RootRecoveryOutputSchema, "u2-c02-root-recovery", [selected, other, state]);
    expect(output.isolated).toBe(true);
    expect(output.attention).toEqual(["WORKITEM_ROOT_INVALID"]);
    expect(String(output.stale)).toContain("manifest");
    expect(output.foreign).not.toBeNull();
    expect(output.surplus).toBe(false);
    expect(String(output.mixed)).toContain(
      "persisted WorkItem source paths disagree",
    );
    expect(output.recovered).toBeNull();
    expect(output.repeated).toBeNull();
    expect(String(output.ordinaryRefusal)).toContain("Repository source convergence is required");
    expect(String(output.competing)).toContain("REPOSITORY_MUTATION_IN_PROGRESS");
    expect(output.claimsReleased).toBe(true);
    expect(output.cleared).toBe(true);
    expect(output.unchangedSnapshot).toBe(true);
    expect(output.unchangedOther).toBe(true);
    expect(output.unrelatedBytesRetained).toBe(true);
  });

  it("rejects cross-project IDEA source reclassification outside the owning repository", () => {
    const originalRepository = createRepository("original");
    const reclassifiedRepository = createRepository("reclassified");
    const state = tempDir("order-daemon-r1-reclassification-");
    const workItemRoot = join(
      originalRepository,
      "docs",
      "order",
      "work-items",
    );
    mkdirSync(workItemRoot, { recursive: true });
    const binary = createFakeOpenCode("fix");

    const output = runScenario(ReclassificationOutputSchema, 
      "reclassification-refusal",
      [originalRepository, reclassifiedRepository, state, binary],
      providerEnvironment(binary, state),
    );

    expect(output.codes).toContain("UNRESOLVED_PROJECT");
    expect(output.projectId).toBe("original");
    expect(output.repositoryRoot).toBe(originalRepository);
    expect(output.startError).toContain("reconciliation is required");
    expect(output.runCount).toBe(0);
  });

  it.each([
    ["investigation-v1", "INVESTIGATION_COMPLETE"],
    ["audit-v1", "AUDIT_COMPLETE"],
    ["investigation-v2", "DUPLICATE"],
    ["audit-v2", "ALREADY_SATISFIED"],
    ["audit-v2", "DUPLICATE"],
    ["investigation-v2", "ALREADY_SATISFIED"],
  ] as const)(
    "enforces same-project %s %s lineage and delivery-only remediation",
    (parentSchemaId, parentOutcome) => {
      const repository = createRepository();
      const state = tempDir("order-daemon-remediation-");
      const workItemRoot = join(repository, "docs", "order", "work-items");
      mkdirSync(workItemRoot, { recursive: true });

      const output = runScenario(RemediationOutputSchema, "remediation-lineage", [
        repository,
        state,
        parentSchemaId,
        parentOutcome,
      ]);

      expect(output.childParent).toMatch(/^work_/);
      expect(output.childSchema).toBe("change-v1");
      expect(output.invalidChildRejected).toBe(true);
      expect(output.selfCodes).toContain("INVALID_SOURCE");
    },
  );

  it("U2-P03-MUTATION-CONSUMERS", () => {
    const repository = createRepository();
    const state = tempDir("order-mutation-consumers-");
    const output = runScenario(MutationConsumersOutputSchema, "u2-p03-mutation-consumers", [repository, state]);
    expect(output).toEqual({
      refused: Array(5).fill("REPOSITORY_MUTATION_IN_PROGRESS"),
      independent: "UPDATED",
      committed: true,
      title: "UPDATED",
      archived: true,
      claimsReleased: true,
    });
  });

  it("persists source and archive-marker changes through exact documentation Git commands", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-documentation-git-");

    const output = runScenario(DocumentationGitOutputSchema, "documentation-git", [repository, state]);

    expect(output.sourceStatus.blockers).toEqual([]);
    expect(output.sourceStatus.paths).toEqual([
      expect.objectContaining({
        state: "UNTRACKED",
        repositoryPath: expect.stringMatching(/work-request\.md$/),
      }),
    ]);
    expect(output.sourceCommit.repositoryPaths).toHaveLength(1);
    expect(output.archiveStatus.paths).toContainEqual(
      expect.objectContaining({
        state: "UNTRACKED",
        repositoryPath: expect.stringMatching(/\.order-archived$/),
      }),
    );
    expect(output.archiveCommit.repositoryPaths).toContainEqual(
      expect.stringMatching(/\.order-archived$/),
    );
    expect(output.restoreStatus.paths).toContainEqual(
      expect.objectContaining({
        state: "DELETED",
        repositoryPath: expect.stringMatching(/\.order-archived$/),
      }),
    );
    expect(output.restoreCommit.repositoryPaths).toContainEqual(
      expect.stringMatching(/\.order-archived$/),
    );
    expect(
      output.finalStatus.paths.every((path) => path.state === "MATCHES_HEAD"),
    ).toBe(true);
  });

  it("edits the canonical title and archives/restores without lifecycle mutation", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-title-archive-");

    const output = runScenario(TitleArchiveOutputSchema, "title-archive", [repository, state]);

    expect(output.titleWrite.tag).toBe("UPDATED");
    expect(output.renamed.title).toBe("Renamed title");
    expect(output.archived.archived).toBe(true);
    expect(output.marker).toBe(true);
    expect(output.defaultQueue).toEqual([]);
    expect(output.allQueue).toHaveLength(1);
    expect({
      stage: output.archived.stage,
      status: output.archived.status,
      outcome: output.archived.outcome,
    }).toEqual(output.beforeArchiveLifecycle);
    expect(output.restored.archived).toBe(false);
    expect({
      stage: output.restored.stage,
      status: output.restored.status,
      outcome: output.restored.outcome,
    }).toEqual(output.beforeArchiveLifecycle);
  });

  it("discovers an existing source and binds its exact hash into R1 context", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-discovery-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = runScenario(SourceDiscoveryOutputSchema, "source-discovery", [repository, state]);

    expect(output.registered).toHaveLength(1);
    expect(output.origin).toBe("DISCOVERED");
    expect(output.schemaId).toBe("change-v1");
    expect(output.sourcePath).toBe(output.created.path);
    expect(output.sourceSha256).toBe(output.created.sha256);
    expect(output.beforeSourceSha256).toBe(output.created.sha256);
    expect(output.changed.tag).toBe("UPDATED");
    expect(output.afterSourceSha256).toBe(output.changed.sha256);
    expect(output.afterContextHash).not.toBe(output.beforeContextHash);
    expect(output.updatedStage).toBe("R1");
    expect(output.updatedTitle).toBe("externally changed source");
  });

  it("blocks productive stage start when the canonical source is missing without changing lifecycle state", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-missing-boundary-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = runScenario(MissingSourceOutputSchema, "missing-source-boundary", [repository, state]);

    expect(output).toEqual({
      rejected: true,
      stage: "IDEA",
      status: "ACTIVE",
      diagnostics: ["MISSING_SOURCE"],
    });
  });

  it("keeps completed source changes diagnostic-only and preserves terminal history", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-completed-source-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = runScenario(CompletedSourceOutputSchema, "completed-source", [repository, state]);

    expect(output.write.tag).toBe("UPDATED");
    expect(output.codes).toContain("COMPLETED_SOURCE_CHANGED");
    expect(output.stage).toBe("COMPLETE");
    expect(output.status).toBe("COMPLETE");
    expect(output.outcome).toBe("DUPLICATE");
    expect(output.sourceSha256).toBe(output.originalSha256);
  });

  it("does not invalidate lifecycle state for an identical-byte source save", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-noop-save-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = runScenario(IdenticalByteOutputSchema, "identical-byte-save", [repository, state]);

    expect(output.saved.tag).toBe("UPDATED");
    expect(output.beforeStage).toBe("PLAN");
    expect(output.afterStage).toBe("PLAN");
    expect(output.beforeSha).toBe(output.afterSha);
  });

  it("returns STALE before parsing a stale source-save buffer and never overwrites newer bytes", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-save-stale-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = runScenario(StaleSaveOutputSchema, "stale-save-buffer", [repository, state]);

    expect(output.external.tag).toBe("UPDATED");
    expect(output.stale).toEqual({
      tag: "STALE",
      currentSha256: output.external.sha256,
    });
    expect(output.exact).toContain("# newer source");
    expect(output.exact).not.toContain("not valid");
    expect(output.title).toBe("newer source");
    expect(output.stage).toBe("IDEA");
  });

  it("CL-T03 clarifies ambiguous R2 intent before source confirmation", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-r2-clarification-");
    const settled = WorkItemSchema.parse(
      runScenario(WorkItemSchema, "r2-clarification-source", [repository, state]),
    );
    expect(settled.stage).toBe("R1");
    expect(settled.status).toBe("ACTIVE");
  });

  it("revalidates a waiting STAGE Run before recording human input", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-resume-source-freshness-");

    const output = runScenario(WaitingRunOutputSchema, "waiting-run-revalidation", [repository, state]);

    expect(output.rejected).toBe(true);
    expect(output.beforeRecovery.workItem).toMatchObject({
      stage: "PLAN",
      status: "ACTIVE",
    });
    expect(output.beforeRecovery.runStatus).toBe("WAITING_FOR_INPUT");
    expect(output.beforeRecovery.receivedCount).toBe(0);
    expect(output.beforeRecovery.conformanceFailures).toBe(0);
    expect(output.afterRecovery).toMatchObject({
      stage: "R1",
      status: "ACTIVE",
    });
  });

  it("rejects a resumed STAGE session after a clean source HEAD advance", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-stage-head-freshness-");

    const output = runScenario(ResumedStageOutputSchema, "resumed-stage-head-advance", [repository, state]);

    expect(output.status).toBe("FAILED");
    expect(output.classification).toBe("PRECONDITION_FAILED");
    expect(output.productiveFailures).toEqual([
      expect.objectContaining({
        classification: "PRECONDITION_FAILED",
        detail: expect.stringContaining(
          "source HEAD no longer equals the Run baseline",
        ),
      }),
    ]);
    expect(output.providerFailures).toBe(0);
    expect(output.activeProvider).toBe(false);
  });

  it("routes an externally changed source through approval staleness to R1", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-stale-");

    const output = runScenario(ApprovalStalenessOutputSchema, "approval-staleness-r1", [repository, state]);

    expect(output.before).toEqual({ fresh: true, changedOwners: [] });
    expect(output.write.tag).toBe("UPDATED");
    expect(output.after).toEqual({ fresh: false, changedOwners: ["R1"] });
    expect(output.stage).toBe("R1");
    expect(output.status).toBe("ACTIVE");
    expect(
      output.taskStates.every((stateValue) => stateValue === "BLOCKED"),
    ).toBe(true);
  });

  it("converges created and discovered sources through the same registered WorkItem semantics", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-registration-owner-");
    const output = runScenario(RegistrationOutputSchema, "source-registration-owner", [repository, state]);

    expect(output.createdOrigin).toBe("CREATED");
    expect(output.discoveredOrigin).toBe("DISCOVERED");
    expect(output.sameSemantics).toBe(true);
    expect(output.registered).toHaveLength(1);
  });

  it("keeps unresolved project and concern diagnostics as distinct typed source conditions", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-resolution-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = runScenario(ResolutionOutputSchema, "source-resolution", [repository, state]);

    expect(output.codes).toEqual(["UNRESOLVED_CONCERN", "UNRESOLVED_PROJECT"]);
    expect(output.count).toBe(0);
  });

  it("keeps the deterministic source path authoritative when bytes are moved elsewhere", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-deterministic-boundary-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = runScenario(DeterministicOutputSchema, "deterministic-source-boundary", [repository, state]);

    expect(output.rejected).toBe(true);
    expect(output.runCount).toBe(0);
    expect(output.sourcePath).toMatch(
      /^docs\/order\/work-items\/work_.+\/work-request\.md$/,
    );
    expect(output.codes).toContain("MISSING_SOURCE");
  });

  it("does not create duplicate WorkItems when a second repository reuses an existing WorkItem id", () => {
    const repositoryA = createRepository("duplicate-a");
    const repositoryB = createRepository("duplicate-b");
    const state = tempDir("order-daemon-source-duplicate-");

    const output = runScenario(DuplicateOutputSchema, "duplicate-work-item-id", [repositoryA, repositoryB, state]);

    expect(
      output.codes.filter((code) => code === "DUPLICATE_WORK_ITEM_ID"),
    ).toHaveLength(2);
    expect(output.count).toBe(0);
  });
});
