import { scenarioRunner } from "./daemon-support.ts";
import { constants, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { durableDecisionCompletionIsAdmitted } from "../src/core/stage-admission.ts";
import {
  type RunEvent,
  WorkItemSchema,
} from "../src/core/contracts.ts";

import {
  createRepository,
  fixtureManifest,
  fixturePlan,
  fixtureTask,
  currentV2PlanTemplate,
  multiTaskPlan,
  providerEnvironment,
  runGit,
  tempDir,
  suiteTempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";
import {
  createFakeOpenCode,
  createFakeOpenCodeWithOutputs,
} from "./ready-provider.ts";

const addStageCompletionRationale = (binary: string): string => {
  let source = readFileSync(binary, "utf8");
  const patches = [
    [
      `? '[{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]'`,
      `? '[{"tag":"AGENT_MESSAGE_FINAL","text":"durable decision completed","evidence":[]},{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]'`,
    ],
    [
      `output = '[{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]';`,
      `output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"stage completion prepared","evidence":[]},{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]';`,
    ],
    [
      `output = JSON.stringify([{
          tag: "STAGE_COMPLETED",`,
      `output = JSON.stringify([{
          tag: "AGENT_MESSAGE_FINAL",
          text: "stage completion prepared",
          evidence: [],
        }, {
          tag: "STAGE_COMPLETED",`,
    ],
  ] as const;
  let applied = 0;
  for (const [from, to] of patches) {
    if (!source.includes(from)) continue;
    source = source.replace(from, to);
    applied += 1;
  }
  if (applied === 0)
    throw new Error("stage completion rationale fixture patch did not apply");
  writeFileSync(binary, source);
  return binary;
};

registerDaemonCleanup();

const scenarioModule = "tests/daemon-authority-scenarios.ts";
type ScenarioName =
  | "committed-signoff"
  | "plan-proposal-adopt"
  | "signoff-once"
  | "criterion"
  | "stale-signoff"
  | "approval-freshness"
  | "exact-approval-tasks"
  | "context-hash"
  | "concern-pattern"
  | "signed-context"
  | "order-ranges"
  | "v3-range"
  | "intent-recovery"
  | "competing-proposals"
  | "intent-partial-stage"
  | "plan-proposal-reject"
  | "plan-proposal-eligibility"
  | "plan-proposal-recovery"
  | "baseline-tree"
  | "manifest-precedence"
  | "authority-pin"
  | "catalog-template"
  | "producing-authority"
  | "governance-proposal"
  | "retained-binding"
  | "retained-legacy-role"
  | "retained-stage-chain"
  | "feedback-settlement"
  | "r2-clarification-provider"
  | "feedback-prompt"
  | "running-source-drift"
  | "f02-mandatory"
  | "f02-review"
  | "s-uat-04-root-fence"
  | "readiness-approval";
const runScenario = scenarioRunner<ScenarioName>(scenarioModule);

describe("daemon control plane", () => {
  it("U2-P08-RETAINED-BINDING", async () => {
    const repository = createRepository();
    const state = tempDir("order-retained-provider-custody-");
    const output = await runScenario<{
      mismatchRejected: boolean; noSession: boolean; wrongSession: boolean;
      wrongPrompt: boolean; prematureRepair: boolean; wrongApproval: boolean;
      wrongBinding: boolean; unchanged: boolean;
      prepared: { version: number; model: unknown; modelOrigin: string; admittedModel: unknown };
      submission: Record<string, unknown>; preparedSha: string; request: string;
      productiveText: string; confirmedPaths: string[]; promptId: string; repairId: string;
      unconfirmedRepair: boolean; wrongRequestRejected: boolean;
      wrongTriggerRejected: boolean; telemetryRejected: boolean;
      historical: boolean; badV2: boolean; duplicateSelection: boolean;
      repairLinked: boolean; noProof: boolean; legacySelection: unknown;
      persistedLegacy: unknown; conflictRejected: boolean; foreignLegacyOwner: boolean;
    }>("retained-binding", [repository, state])
    expect(output.mismatchRejected).toBe(true);
    expect(output.noSession).toBe(true);
    expect(output.wrongSession).toBe(true);
    expect(output.wrongPrompt).toBe(true);
    expect(output.prematureRepair).toBe(true);
    expect(output.wrongApproval).toBe(true);
    expect(output.wrongBinding).toBe(true);
    expect(output.unchanged).toBe(true);
    const model = { providerID: "opencode", id: "glm-5.3-flash-free" };
    expect(output.prepared).toMatchObject({
      version: 2,
      model,
      modelOrigin: "ASSIGNMENT",
      admittedModel: model,
    });
    expect(output.submission).toMatchObject({
      version: 2,
      status: "CONFIRMED",
      preparedSha256: output.preparedSha,
    });
    expect(output.submission).not.toHaveProperty("model");
    expect(output.submission).not.toHaveProperty("modelOrigin");
    expect(output.request).toBe(output.productiveText);
    expect(output.request).toContain("Exact productive request");
    expect(output.request).toContain(
      "STAGE_COMPLETED also requires exactly one non-blank AGENT_MESSAGE_FINAL",
    );
    expect(output.confirmedPaths).toEqual([
      ...["request.txt", "prepared.json", "submitted.json"].map(
        (path) => "provider/" + output.promptId + "/" + path,
      ),
      ...["request.txt", "prepared.json", "submitted.json"].map(
        (path) => "provider/" + output.repairId + "/" + path,
      ),
      "provider/" + output.promptId + "/diagnostic.json",
    ]);
    expect(output.unconfirmedRepair).toBe(true);
    expect(output.wrongRequestRejected).toBe(true);
    expect(output.wrongTriggerRejected).toBe(true);
    expect(output.telemetryRejected).toBe(true);
    // The current provider codec is strict v2: a historical v1 prepared
    // request is refused, not coerced into a productive turn record.
    expect(output.historical).toBe(false);
    expect(output.badV2).toBe(false);
    expect(output.duplicateSelection).toBe(false);
    expect(output.repairLinked).toBe(true);
    expect(output.noProof).toBe(true);
    const prior = {
      model: { ...model, id: "prior-model" },
      origin: "INHERITED",
    };
    expect(output.legacySelection).toEqual(prior);
    expect(output.persistedLegacy).toEqual(prior);
    expect(output.conflictRejected).toBe(true);
    expect(output.foreignLegacyOwner).toBe(true);
  });

  it("S-UAT-04 exact root fence refuses foreign admission", async () => {
    const alphaRoot = createRepository("alpha");
    const betaRoot = createRepository("beta");
    const alphaRefs = tempDir("order-s-uat-04-alpha-refs-");
    const betaRefs = tempDir("order-s-uat-04-beta-refs-");
    const state = tempDir("order-s-uat-04-fence-");
    const output = await runScenario<{
      manifestIds: readonly string[];
      alphaDefault: string | null;
      betaDefault: string | null;
      alphaHasAlphaOnly: boolean;
      alphaHasBetaOnly: boolean;
      betaHasBetaOnly: boolean;
      betaHasAlphaOnly: boolean;
      alphaMethodModel: string | null;
      betaMethodModel: string | null;
      alphaMethodPrompt: string;
      betaMethodPrompt: string;
      alphaSkillMarkdown: string;
      betaSkillMarkdown: string;
      skillShaDiffers: boolean;
      alphaRefs: readonly string[];
      betaRefs: readonly string[];
      fenceProjectionAlpha: boolean;
      fenceProjectionBeta: boolean;
      fenceExactSettings: boolean;
      fenceSelectorAlpha: boolean;
      fenceSelectorBeta: boolean;
    }>("s-uat-04-root-fence", [alphaRoot, betaRoot, state, alphaRefs, betaRefs]);

    expect(output.manifestIds).toEqual(["alpha", "beta"]);
    expect(output.alphaDefault).toBe("alpha-only-model");
    expect(output.betaDefault).toBe("beta-only-model");
    expect(output.alphaHasAlphaOnly).toBe(true);
    expect(output.alphaHasBetaOnly).toBe(false);
    expect(output.betaHasBetaOnly).toBe(true);
    expect(output.betaHasAlphaOnly).toBe(false);
    expect(output.alphaMethodModel).toBe("alpha-only-model");
    expect(output.betaMethodModel).toBe("beta-only-model");
    expect(output.alphaMethodPrompt).toContain("Only Project alpha uses this step text.");
    expect(output.betaMethodPrompt).not.toContain("Only Project alpha uses this step text.");
    expect(output.alphaSkillMarkdown).toContain("Only Project alpha uses this method.");
    expect(output.betaSkillMarkdown).not.toContain("Only Project alpha uses this method.");
    expect(output.skillShaDiffers).toBe(true);
    expect(output.alphaRefs).toEqual([alphaRefs]);
    expect(output.betaRefs).toEqual([betaRefs]);
    expect(output.fenceProjectionAlpha).toBe(true);
    expect(output.fenceProjectionBeta).toBe(true);
    expect(output.fenceExactSettings).toBe(true);
    expect(output.fenceSelectorAlpha).toBe(true);
    expect(output.fenceSelectorBeta).toBe(true);
  });

  it("U2-P08-RETAINED-BINDING-LEGACY-ROLE", async () => {
    const repository = createRepository();
    const state = tempDir("order-legacy-role-binding-");
    const binary = createFakeOpenCode("fix");
    const output = await runScenario<{
      unprovedRefused: boolean; rollbackUnchanged: boolean; foreignApprovalRefused: boolean;
      rootUnchanged: boolean; builderSelection: unknown; reviewerSelection: unknown;
      retrySelection: unknown; defaultModel: unknown; originalModel: unknown; models: unknown[];
    }>("retained-legacy-role", [repository, state, binary]);
    expect(output.unprovedRefused).toBe(true);
    expect(output.rollbackUnchanged).toBe(true);
    expect(output.foreignApprovalRefused).toBe(true);
    expect(output.rootUnchanged).toBe(true);
    expect(output.builderSelection).toEqual({
      model: output.originalModel,
      origin: "ASSIGNMENT",
    });
    expect(output.reviewerSelection).toEqual({
      model: output.defaultModel,
      origin: "INHERITED",
    });
    expect(output.retrySelection).toEqual({
      model: output.defaultModel,
      origin: "INHERITED",
    });
    expect(output.models).toEqual(
      expect.arrayContaining([
        {
          role: "BUILDER",
          qa: false,
          model: output.originalModel,
          origin: "ASSIGNMENT",
        },
        {
          role: "REVIEWER",
          qa: false,
          model: output.defaultModel,
          origin: "INHERITED",
        },
      ]),
    );
  });

  it("projects retained model readiness by explicit STAGE continuation, not null task identity", async () => {
    const repository = createRepository();
    const state = tempDir("order-retained-stage-chain-");
    const output = await runScenario<{
      continued: string; independent: string; unchanged: boolean;
      changedRefused: boolean; corruptUnchanged: boolean;
      chains: readonly { rootRunId: string; status: string; selectedModel: { id: string } }[];
    }>("retained-stage-chain", [repository, state])
    expect(output.unchanged).toBe(true);
    expect(output.changedRefused).toBe(true);
    expect(output.corruptUnchanged).toBe(true);
    expect(output.chains).toHaveLength(2);
    expect(output.chains).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rootRunId: output.continued,
          status: "CANCELLED",
          selectedModel: expect.objectContaining({ id: "glm-5.3-flash-free" }),
        }),
        expect.objectContaining({
          rootRunId: output.independent,
          status: "RUNNING",
          selectedModel: expect.objectContaining({ id: "different-model" }),
        }),
      ]),
    );
  });

  type RecoveredGovernanceIntentOutput = {
    initialBytes: string;
    initialInode: number;
    initialStaging: boolean;
    settledInode: number;
    finalInode: number;
    tick: { result: string; executionTaskId: null; runId: null } | null;
    runCount: number;
    failureObservation: {
      refused: boolean;
      latched: boolean;
      schedulerStopped: boolean;
      eventsUnchanged: boolean;
      artifactsUnchanged: boolean;
      workUnchanged: boolean;
      runStatus: string;
      bytes: string;
      staging: boolean;
    };
    intentCount: number;
    dispositionCount: number;
    adopted: string;
    artifactMatches: boolean;
    finalBytes: string;
    finalStatus: string;
    finalClassification: string;
    staging: boolean;
    repeatedUnchanged: boolean;
  };
  const recoverGovernanceIntent = async (
    boundary:
      | "before-stage"
      | "before-publish"
      | "after-publish"
      | "conflict"
      | "shared-transaction"
      | "provider-unready",
  ): Promise<RecoveredGovernanceIntentOutput> => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "product.md"), "# product\n");
    writeFileSync(
      join(repository, "pontivus-order.toml"),
      fixtureManifest.replace("p2 = []", 'p2 = ["docs/product.md"]'),
    );
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-intent-recovery-");
    return await runScenario<Awaited<ReturnType<typeof recoverGovernanceIntent>>>(
      "intent-recovery", [repository, state, boundary]);
  };

  const expectRecoveredGovernanceIntent = (
    output: Awaited<ReturnType<typeof recoverGovernanceIntent>>,
  ) => {
    expect(output).toMatchObject({
      intentCount: 1,
      dispositionCount: 1,
      adopted: "ADOPTED",
      artifactMatches: true,
      finalBytes: "# product adopted\n",
      finalStatus: "FAILED",
      finalClassification: "COORDINATOR_INTERRUPTED",
      staging: false,
      repeatedUnchanged: true,
    });
  };

  it("U2-P03-INTENT-BEFORE-STAGE", async () => {
    const output = await recoverGovernanceIntent("before-stage");
    expect(output.initialBytes).toBe("# product\n");
    expect(output.failureObservation).toMatchObject({
      refused: false,
      latched: false,
      runStatus: "FAILED",
      bytes: "# product adopted\n",
      staging: false,
    });
    expectRecoveredGovernanceIntent(output);
  });

  it("U2-P03-INTENT-BEFORE-PUBLISH", async () => {
    const output = await recoverGovernanceIntent("before-publish");
    expect(output.initialBytes).toBe("# product\n");
    expect(output.initialStaging).toBe(true);
    expect(output.failureObservation).toMatchObject({
      refused: false,
      latched: false,
      runStatus: "FAILED",
      staging: false,
    });
    expectRecoveredGovernanceIntent(output);
  });

  it("U2-P03-INTENT-PROVIDER-UNREADY", async () => {
    const output = await recoverGovernanceIntent("provider-unready");
    expect(output.failureObservation).toMatchObject({
      refused: false,
      latched: false,
      runStatus: "RUNNING",
      eventsUnchanged: true,
      artifactsUnchanged: true,
      workUnchanged: true,
      bytes: "unrelated external bytes\n",
    });
    expect(output.tick).toEqual({
      result: "NO_WORK",
      executionTaskId: null,
      runId: null,
    });
    expect(output.runCount).toBe(1);
    expectRecoveredGovernanceIntent(output);
  });

  it("U2-P03-INTENT-AFTER-PUBLISH", async () => {
    const output = await recoverGovernanceIntent("after-publish");
    expect(output.initialBytes).toBe("# product adopted\n");
    expect(output.initialInode).toBe(output.finalInode);
    expect(output.failureObservation).toMatchObject({
      refused: false,
      latched: false,
      runStatus: "FAILED",
      staging: false,
    });
    expectRecoveredGovernanceIntent(output);
  });

  it("U2-P03-INTENT-CONFLICT", async () => {
    const output = await recoverGovernanceIntent("conflict");
    expect(output.failureObservation).toEqual({
      refused: false,
      latched: false,
      schedulerStopped: false,
      eventsUnchanged: true,
      artifactsUnchanged: true,
      workUnchanged: true,
      runStatus: "RUNNING",
      bytes: "unrelated external bytes\n",
      staging: false,
    });
    expectRecoveredGovernanceIntent(output);
  });

  it("U2-P03-INTENT-CONFLICT-ROLLED-BACK-TRANSACTION", async () => {
    // RAISE(ABORT) rejects the callback and the transaction owner proves
    // rollback. This is not a simulation of uncertain COMMIT or corruption.
    const output = await recoverGovernanceIntent("shared-transaction");
    expect(output.failureObservation).toEqual({
      refused: false,
      latched: false,
      schedulerStopped: false,
      eventsUnchanged: true,
      artifactsUnchanged: true,
      workUnchanged: true,
      runStatus: "RUNNING",
      bytes: "# product adopted\n",
      staging: false,
    });
    expect(output.settledInode).toBe(output.finalInode);
    expectRecoveredGovernanceIntent(output);
  });

  type CompetingProposalsOutput = {
    refusal: string | null;
    firstResult: string;
    otherResult: string;
    firstIntents: number;
    firstDispositions: number;
    otherIntents: number;
    otherDispositions: number;
    competitorUnchanged: boolean;
    product: string;
    independent: string;
    claimsReleased: boolean;
  };
  const competeForGovernanceTarget = async (boundary: "live" | "durable"): Promise<CompetingProposalsOutput> => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "product.md"), "# product\n");
    writeFileSync(
      join(repository, "docs", "independent.md"),
      "# independent\n",
    );
    writeFileSync(
      join(repository, "pontivus-order.toml"),
      fixtureManifest.replace(
        "p2 = []",
        'p2 = ["docs/product.md", "docs/independent.md"]',
      ),
    );
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-competing-proposals-");
    return await runScenario<Awaited<ReturnType<typeof competeForGovernanceTarget>>>(
      "competing-proposals", [repository, state, boundary]);
  };

  const expectCompetingTargetRefused = (
    output: Awaited<ReturnType<typeof competeForGovernanceTarget>>,
    refusal: string,
  ) => {
    expect(output).toEqual({
      refusal,
      firstResult: "fulfilled",
      otherResult: "fulfilled",
      firstIntents: 1,
      firstDispositions: 1,
      otherIntents: 1,
      otherDispositions: 1,
      competitorUnchanged: true,
      product: "# first owner\n",
      independent: "# independent owner\n",
      claimsReleased: true,
    });
  };

  it("U2-P03-INTENT-COMPETING-LIVE", async () => {
    expectCompetingTargetRefused(
      await competeForGovernanceTarget("live"),
      "REPOSITORY_MUTATION_IN_PROGRESS",
    );
  });

  it("U2-P03-INTENT-COMPETING-DURABLE", async () => {
    expectCompetingTargetRefused(
      await competeForGovernanceTarget("durable"),
      "REPOSITORY_ADOPTION_INTENT_IN_PROGRESS",
    );
  });

  it("U2-P03-INTENT-PARTIAL-STAGE", async () => {
    const repository = createRepository();
    const output = await runScenario<{
      wrongHash: boolean; wrongMode: boolean; modeRefusalUnchanged: boolean;
      foreignStage: boolean; unchanged: boolean; settled: string; repeated: string;
      expected: string; bytes: string; staging: boolean; legacy: boolean;
      completeSettled: string; completeReplayed: string; completeRetained: boolean;
    }>("intent-partial-stage", [repository]);
    expect(output).toMatchObject({
      wrongHash: true,
      wrongMode: true,
      modeRefusalUnchanged: true,
      completeRetained: true,
      foreignStage: true,
      unchanged: true,
      legacy: true,
      staging: false,
      bytes: "# admitted postimage\n",
    });
    expect(output.settled).toBe(output.expected);
    expect(output.repeated).toBe(output.expected);
    expect(output.completeSettled).toBe(output.expected);
    expect(output.completeReplayed).toBe(output.expected);
  });

  it("U2-P06-BASELINE-TREE", async () => {
    const repository = createRepository();
    const output = await runScenario<{
      head: string; paths: string[]; modes: string[]; objectIds: string[];
      frozen: boolean; committedTarget: string; regular: boolean; missing: string | null;
    }>("baseline-tree", [repository]);
    const expectedPaths = [
      "AGENTS.md",
      "docs/design.md",
      "docs/plan.md",
      "docs/r1.md",
      "docs/r2.md",
      "docs/r3.md",
      "pontivus-order.toml",
      "src/target.ts",
    ];
    expect(output.head).toMatch(/^[0-9a-f]{40}$/);
    expect(output.paths).toEqual(expectedPaths);
    expect(output.modes).toEqual(expectedPaths.map(() => "100644"));
    expect(output.objectIds).toHaveLength(expectedPaths.length);
    expect(
      output.objectIds.every((objectId) => /^[0-9a-f]{40,64}$/.test(objectId)),
    ).toBe(true);
    expect(output.frozen).toBe(true);
    expect(output.committedTarget).toBe("original\n");
    expect(output.regular).toBe(true);
    expect(output.missing).toContain("Needed a single revision");
  });

  it("resolves manifest precedence and P1 governance before STAGE provider use", async () => {
    const repository = createRepository();
    writeFileSync(
      join(repository, "docs", "principles.md"),
      "# project principles\n",
    );
    writeFileSync(join(repository, "docs", "product-a.md"), "# product A\n");
    writeFileSync(join(repository, "docs", "product-b.md"), "# product B\n");
    const manifest = fixtureManifest
      .replace('p1 = ["AGENTS.md"]', 'p1 = ["AGENTS.md", "docs/principles.md"]')
      .replace("p2 = []", 'p2 = ["docs/product-a.md", "docs/product-b.md"]')
      .replace(
        "[refs]\n",
        [
          "[refs]",
          'P1-STRICT = "docs/principles.md"',
          'P1-FCIS-EXT = "AGENTS.md"',
          "",
        ].join("\n"),
      )
      .replace(
        "[governance.fitness]\n",
        [
          "[precedence]",
          'p2 = ["docs/product-b.md", "docs/product-a.md"]',
          "",
          "[[governance.overrides]]",
          'defaultRuleId = "GW-P1-STRICT-TYPING"',
          'source = "docs/principles.md"',
          'authorityRef = "P1-STRICT"',
          'gates = ["architecture"]',
          "",
          "[[governance.extensions]]",
          'defaultRuleId = "GW-P1-FCIS"',
          'source = "AGENTS.md"',
          'authorityRef = "P1-FCIS-EXT"',
          'gates = ["test"]',
          "",
          "[governance.fitness]",
          "",
        ].join("\n"),
      );
    writeFileSync(join(repository, "pontivus-order.toml"), manifest);
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");

    const state = tempDir("order-daemon-resolved-authority-");
    const output = await runScenario<{
      p1: { layer: string; sources: string[]; precedence: string[] };
      p2: { layer: string; sources: string[]; precedence: string[] };
      p2Paths: string[];
      materialP2: { layer: string; sources: string[]; precedence: string[] };
      inherited: string[]; fitness: string[];
      promptHasProjection: boolean; blockedBeforeRun: boolean;
    }>("manifest-precedence", [repository, state]);

    expect(output.p1.sources).toEqual(["AGENTS.md", "docs/principles.md"]);
    expect(output.p2).toEqual({
      layer: "p2",
      sources: ["docs/product-b.md", "docs/product-a.md"],
      precedence: ["docs/product-b.md", "docs/product-a.md"],
    });
    expect(output.p2Paths).toEqual([]);
    expect(output.materialP2).toEqual({
      layer: "p2",
      sources: [],
      precedence: [],
    });
    // Reachability/precedence remain available to governance while the
    // productive context excludes unrelated selected sources.
    expect(output.inherited).toContain("GW-P1-FCIS");
    expect(output.inherited).not.toContain("GW-P1-STRICT-TYPING");
    expect(output.fitness).toEqual(["architecture", "test"]);
    expect(output.promptHasProjection).toBe(true);
    expect(output.blockedBeforeRun).toBe(true);
  });

  it("binds current-v2 and historical schema pins to their exact lifecycle authority refs", async () => {
    const resolve = async (schema: "change-v1" | "change-v2") => {
      const repository = createRepository("fixture");
      writeFileSync(
        join(repository, "docs", "work-lifecycle.md"),
        "# work lifecycle\n",
      );
      writeFileSync(
        join(repository, "docs", "lifecycle-context-current.md"),
        "# current lifecycle context\n",
      );
      writeFileSync(
        join(repository, "docs", "lifecycle-context-v1.md"),
        "# retained lifecycle context v1\n",
      );
      const manifestPath = join(repository, "pontivus-order.toml");
      const manifest = readFileSync(manifestPath, "utf8")
        .replace(
          "p3 = []",
          'p3 = ["docs/work-lifecycle.md", "docs/lifecycle-context-current.md", "docs/lifecycle-context-v1.md"]',
        )
        .replace(
          'GW-DOC-WORK-LIFECYCLE-V1 = "AGENTS.md"',
          'GW-DOC-WORK-LIFECYCLE-V1 = "docs/work-lifecycle.md"',
        )
        .replace(
          'GW-DOC-LIFECYCLE-CONTEXT-V1 = "AGENTS.md"',
          'GW-DOC-LIFECYCLE-CONTEXT-V1 = "docs/lifecycle-context-v1.md"',
        )
        .replace(
          'GW-DOC-LIFECYCLE-CONTEXT-V2 = "AGENTS.md"',
          'GW-DOC-LIFECYCLE-CONTEXT-V2 = "docs/lifecycle-context-current.md"',
        );
      writeFileSync(manifestPath, manifest);
      runGit(repository, "add", ".");
      runGit(repository, "commit", "--amend", "--no-edit");

      const state = tempDir("order-daemon-authority-pin-");
      try {
        return await runScenario<{
          staleStage: string | null; p3Paths: string[];
          p3Bindings: Array<{ repositoryPath: string; ref: string | null; ownerVersion: string | null; gitCommit: string | null }>;
          reachableP3: { layer: string; sources: string[]; precedence: string[] } | null;
          projectBindings: Array<[string, string]>;
        }>("authority-pin", [repository, state, schema]);
      } finally {
        rmSync(repository, { recursive: true, force: true });
        rmSync(state, { recursive: true, force: true });
      }
    };

    const projectP3 = [
      "docs/lifecycle-context-current.md",
      "docs/lifecycle-context-v1.md",
      "docs/work-lifecycle.md",
    ];
    const projectBindings: Array<[string, string]> = [
      ["GW-DOC-LIFECYCLE-CONTEXT-V1", "docs/lifecycle-context-v1.md"],
      ["GW-DOC-LIFECYCLE-CONTEXT-V2", "docs/lifecycle-context-current.md"],
      ["GW-DOC-WORK-LIFECYCLE-V1", "docs/work-lifecycle.md"],
    ];
    const bindingsOf = (value: Awaited<ReturnType<typeof resolve>>) =>
      value.p3Bindings.map(({ repositoryPath, ref, ownerVersion }) => ({
        repositoryPath,
        ref,
        ownerVersion,
      }));

    // SD-03H/SD-03H.1: mandatory Order pins resolve to the exact installed
    // catalog paths. The project declares the same logical refs and the same
    // p3 documents; both stay reachable for governance but neither substitutes
    // for the mandatory Order material.
    const current = await resolve("change-v2");
    expect(current.staleStage).toBeNull();
    expect(bindingsOf(current)).toEqual([
      {
        repositoryPath: "docs/requirements/lifecycle-context.v2.md",
        ref: "GW-DOC-LIFECYCLE-CONTEXT-V2",
        ownerVersion: "GW-DOC-LIFECYCLE-CONTEXT-V2",
      },
      {
        repositoryPath: "docs/requirements/lifecycle-context.md",
        ref: "GW-DOC-LIFECYCLE-CONTEXT-V4",
        ownerVersion: "GW-DOC-LIFECYCLE-CONTEXT-V4",
      },
      {
        repositoryPath: "docs/requirements/work-lifecycle.v1.md",
        ref: "GW-DOC-WORK-LIFECYCLE-V1",
        ownerVersion: "GW-DOC-WORK-LIFECYCLE-V1",
      },
    ]);
    expect(current.p3Paths.filter((path) => projectP3.includes(path))).toEqual(
      [],
    );
    expect(current.p3Bindings.map((binding) => binding.gitCommit)).toEqual([
      expect.stringMatching(/^[0-9a-f]{40}$/),
      expect.stringMatching(/^[0-9a-f]{40}$/),
      expect.stringMatching(/^[0-9a-f]{40}$/),
    ]);
    expect(
      new Set(current.p3Bindings.map((binding) => binding.gitCommit)).size,
    ).toBe(1);
    expect(current.reachableP3).toEqual({
      layer: "p3",
      sources: projectP3,
      precedence: [],
    });
    expect(current.projectBindings).toEqual(projectBindings);

    const retained = await resolve("change-v1");
    expect(retained.staleStage).toBeNull();
    expect(bindingsOf(retained)).toEqual([
      {
        repositoryPath: "docs/requirements/lifecycle-context.v1.md",
        ref: "GW-DOC-LIFECYCLE-CONTEXT-V1",
        ownerVersion: "GW-DOC-LIFECYCLE-CONTEXT-V1",
      },
      {
        repositoryPath: "docs/requirements/lifecycle-context.md",
        ref: "GW-DOC-LIFECYCLE-CONTEXT-V4",
        ownerVersion: "GW-DOC-LIFECYCLE-CONTEXT-V4",
      },
      {
        repositoryPath: "docs/requirements/work-lifecycle.v1.md",
        ref: "GW-DOC-WORK-LIFECYCLE-V1",
        ownerVersion: "GW-DOC-WORK-LIFECYCLE-V1",
      },
    ]);
    expect(retained.p3Paths.filter((path) => projectP3.includes(path))).toEqual(
      [],
    );
    expect(
      new Set(retained.p3Bindings.map((binding) => binding.gitCommit)).size,
    ).toBe(1);
    expect(retained.reachableP3).toEqual({
      layer: "p3",
      sources: projectP3,
      precedence: [],
    });
    expect(retained.projectBindings).toEqual(projectBindings);
  });

  it("requires fresh producing context for new exact declarations and excludes prose-only authority", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-producing-authority-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-bound-r1"),
    );
    for (const name of ["additional", "dependency", "historical"]) {
      writeFileSync(join(repository, "docs", name + ".md"), "# " + name + "\n");
    }
    const manifestPath = join(repository, "pontivus-order.toml");
    const manifest = readFileSync(manifestPath, "utf8")
      .replace(
        "p3 = []",
        'p3 = ["docs/additional.md", "docs/dependency.md", "docs/historical.md"]',
      )
      .replace(
        "[refs]\n",
        '[refs]\nEXTRA = "docs/additional.md"\nDEPENDENCY = "docs/dependency.md"\nHISTORICAL = "docs/historical.md"\n',
      )
      .replace(
        "[governance.fitness]",
        '[refDependencies]\nEXTRA = ["DEPENDENCY"]\n\n[governance.fitness]',
      );
    writeFileSync(manifestPath, manifest);
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    // The output remains identical while a newly declared input changes after
    // admission. A retry must resolve the changed bytes before promotion.
    const provider = readFileSync(binary, "utf8");
    const anchor = 'const bindingPath = join(own, "binding-id");';
    if (!provider.includes(anchor)) throw new Error("missing R1 provider binding");
    writeFileSync(binary, provider.replace(anchor, `
        const dependency = ${JSON.stringify(join(repository, "docs/dependency.md"))};
        if (readFileSync(dependency, "utf8") === "# dependency\\n") {
          writeFileSync(dependency, "# updated dependency\\n");
        }
        ${anchor}`));
    const output = await runScenario<{
      initial: string[]; producing: string[]; firstStatus: string; secondStatus: string;
      firstFailed: boolean; secondConformed: boolean; stage: string;
      diagFirstEvents: string[]; diagSecondEvents: string[];
      diagFirstText: (string | null)[]; diagProvider: string[];
      downstream: string[]; outputPath: string; downstreamStale: string | null;
    }>("producing-authority", [repository, state, binary]);
    expect(output.initial).not.toContain("docs/additional.md");
    expect(output.producing).toContain("docs/additional.md");
    expect(output.producing).toContain("docs/dependency.md");
    expect(output.producing).not.toContain(output.outputPath);
    expect(output.producing).not.toContain("docs/historical.md");
    const diagnostic = JSON.stringify({
      first: output.diagFirstEvents,
      second: output.diagSecondEvents,
      rationale: output.diagFirstText,
      provider: output.diagProvider,
    });
    expect(output.firstStatus, diagnostic).toBe("BLOCKED");
    expect(output.firstFailed, diagnostic).toBe(true);
    expect(output.secondStatus, diagnostic).toBe("COMPLETED");
    expect(output.secondConformed).toBe(true);
    expect(output.stage).toBe("R2");
    expect(output.downstreamStale).toBeNull();
    expect(output.downstream).toContain("docs/additional.md");
    expect(output.downstream).toContain("docs/dependency.md");
    expect(output.downstream).not.toContain("docs/historical.md");
  });

  it("satisfies a mandatory pinned template authority from the installed Order catalog when the project mapping is absent", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-catalog-satisfied-template-authority-");
    const output = await runScenario<{
      withProjectMapping: Array<{ repositoryPath: string; ref: string | null }>;
      withProjectMappingStale: string | null;
      withoutProjectMapping: Array<{ repositoryPath: string; ref: string | null }>;
      withoutProjectMappingStale: string | null;
      projectMappingReachable: Array<[string, string]>;
      projectMappingRemoved: Array<[string, string]>;
      unavailableCatalogError: string | null; runCount: number;
    }>("catalog-template", [repository, state]);

    // SD-03H: a mandatory Order pin resolves from the exact installed catalog
    // irrespective of a same-spelled project binding, so an absent project
    // mapping neither refuses Start Research nor changes the material.
    const catalogMaterial = [
      {
        repositoryPath: "docs/requirements/lifecycle-context.v2.md",
        ref: "GW-DOC-LIFECYCLE-CONTEXT-V2",
      },
      {
        repositoryPath: "docs/requirements/lifecycle-context.md",
        ref: "GW-DOC-LIFECYCLE-CONTEXT-V4",
      },
      {
        repositoryPath: "docs/requirements/work-lifecycle.v1.md",
        ref: "GW-DOC-WORK-LIFECYCLE-V1",
      },
    ];
    expect(output.withProjectMappingStale).toBeNull();
    expect(output.withProjectMapping).toEqual(catalogMaterial);
    expect(output.withoutProjectMappingStale).toBeNull();
    expect(output.withoutProjectMapping).toEqual(catalogMaterial);
    // The project binding stays visible but never substitutes for the pin.
    expect(output.projectMappingReachable).toEqual([
      ["GW-DOC-LIFECYCLE-CONTEXT-V2", "AGENTS.md"],
    ]);
    expect(output.projectMappingRemoved).toEqual([]);
    expect(
      output.withoutProjectMapping.map((artifact) => artifact.repositoryPath),
    ).not.toContain("AGENTS.md");
    // A genuinely unavailable catalog still fails closed at the same owner.
    expect(output.unavailableCatalogError).toContain(
      "mandatory Order authority is unavailable: GW-DOC-LIFECYCLE-CONTEXT-V2",
    );
    expect(output.runCount).toBe(0);
  });

  it("U2-DEC06-PLAN-PROPOSAL-REJECT", async () => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "plan.md"), "# plan\n");
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-plan-proposal-reject-");
    const output = await runScenario<{
      eligibility: string | null; refusal: string | null; intentions: number;
      dispositions: string[]; adoptedIds: Array<string | null>; pending: boolean;
      bytes: string; noEffect: boolean; noExtraEvents: boolean;
    }>("plan-proposal-reject", [repository, state]);
    expect(output.eligibility).not.toBeNull();
    expect(output.refusal).toBeNull();
    expect(output.intentions).toBe(0);
    expect(output.dispositions).toEqual(["REJECTED"]);
    expect(output.adoptedIds).toEqual([null]);
    expect(output.pending).toBe(false);
    expect(output.bytes).toBe("# plan\n");
    expect(output.noEffect).toBe(true);
    expect(output.noExtraEvents).toBe(true);
  });

  it("U2-DEC06-PLAN-PROPOSAL-ELIGIBILITY", async () => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "plan.md"), "# plan\n");
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-plan-eligibility-");
    const output = await runScenario<{
      eligibility: string | null; rejection: string | null; ownDispositions: string[];
      ownIntentions: number; foreignIntentPreserved: boolean; foreignBytes: string;
      bytesUnchanged: boolean;
    }>("plan-proposal-eligibility", [repository, state]);
    expect(output.eligibility).not.toBeNull();
    expect(output.rejection).toBeNull();
    expect(output.ownDispositions).toEqual(["REJECTED"]);
    expect(output.ownIntentions).toBe(0);
    expect(output.foreignIntentPreserved).toBe(true);
    expect(output.foreignBytes).toBe("# plan\n");
    expect(output.bytesUnchanged).toBe(true);
  });

  it("U2-DEC06-PLAN-PROPOSAL-ADOPT", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-plan-adopt-");
    const wrapper = tempDir("order-eligibility-git-");
    writeFileSync(join(wrapper, "git"), [
      "#!/bin/sh",
      '/usr/bin/git "$@"',
      'status=$?',
      `WF_REPO='${repository}'; WF_ARM='${join(wrapper, "arm")}'`,
      'if [ "$status" = 0 ] && [ "$PWD" = "$WF_REPO" ] && [ "$1" = apply ] && [ "$2" = --check ] && [ -f "$WF_ARM" ]; then',
      '  rm "$WF_ARM"',
      '  printf "\\n# Authority changed during Git proof\\n" >> "$WF_REPO/AGENTS.md"',
      'fi',
      'exit "$status"',
    ].join("\n") + "\n", {mode: 0o755});
    const output = await runScenario<{
      proofExact: boolean; raceSafe: boolean;
      oneIntent: boolean; intentProposal: boolean; disposition: string;
      artifactPath: string; artifactSha: string; expectedSha: string;
      bytes: string; stage: string; noPromotion: boolean;
    }>("plan-proposal-adopt", [repository, state, wrapper, join(wrapper, "arm")]);
    expect(output.proofExact).toBe(true);
    expect(output.raceSafe).toBe(true);
    expect(output.oneIntent).toBe(true);
    expect(output.intentProposal).toBe(true);
    expect(output.disposition).toBe("ADOPTED");
    expect(output.artifactPath).toMatch(/\/implementation-plan\.md$/);
    expect(output.artifactSha).toBe(output.expectedSha);
    expect(output.bytes).toBe("# plan adopted\n");
    expect(output.stage).toBe("PLAN");
    expect(output.noPromotion).toBe(true);
  });

  it("U2-DEC06-PLAN-PROPOSAL-RECOVERY", async () => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "plan.md"), "# plan\n");
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-plan-recovery-");
    const output = await runScenario<{
      recovered: unknown; competingRefused: boolean; intents: number;
      dispositions: string[]; adoptedIds: Array<string | null>; artifacts: string[];
      bytes: string; drifted: string; stage: string;
    }>("plan-proposal-recovery", [repository, state]);
    expect(output.competingRefused).toBe(true);
    expect(output.intents).toBe(1);
    expect(output.dispositions).toEqual([]);
    expect(output.adoptedIds).toEqual([]);
    expect(output.artifacts).toEqual([]);
    expect(output.bytes).toBe("late unrelated drift\n");
    expect(output.stage).toBe("PLAN");
  });

  it.each([
    ["R2", "P2", "ordinary"],
    ["R2", "P2", "before-effect"],
    ["R2", "P2", "after-effect"],
    ["DESIGN", "P4", "before-effect"],
    ["DESIGN", "P4", "after-effect"],
  ] as const)(
    "adopts %s %s permanent authority with %s intent and rejects a stale base",
    async (ownerStage, layer, interruption) => {
      const repository = createRepository();
      writeFileSync(join(repository, "docs", "product.md"), "# product\n");
      writeFileSync(
        join(repository, "pontivus-order.toml"),
        fixtureManifest.replace(
          layer.toLowerCase() + " = []",
          layer.toLowerCase() + ' = ["docs/product.md"]',
        ),
      );
      runGit(repository, "add", ".");
      runGit(repository, "commit", "--amend", "--no-edit");

      const state = tempDir("order-daemon-governance-proposal-");
      const output = await runScenario<{
        adopted: { role: string; layer: string; path: string };
        contentAfterFirstAdoption: boolean;
        staleReadError: string | null; staleError: string | null;
        driftError: string | null; driftPreserved: boolean;
        danglingRejected: boolean; danglingPreserved: boolean;
        rejectedPostimages: { fault: string; error: string | null; preserved: boolean; intent: boolean }[];
        changedOwnerError: string | null; changedOwnerNoEffects: boolean; noIntentError: string | null;
        noIntentPreserved: boolean; prematureIntent: boolean;
        repeatedError: string | null; repeatedPreserved: boolean;
        exactDispositions: number; adoptionRequests: number; stage: string;
      }>("governance-proposal", [repository, state, ownerStage, layer, interruption]);

      expect(output.adopted).toEqual({
        role: "GOVERNANCE",
        layer,
        path: "docs/product.md",
      });
      expect(output.contentAfterFirstAdoption).toBe(true);
      expect(output.staleReadError).toContain("baseSha256 is stale");
      expect(output.staleError).toContain("baseSha256 is stale");
      expect(output.adoptionRequests).toBe(1);
      expect(output.stage).toBe(ownerStage);
      expect(output.driftError).toContain(
        "differs from durable intent postimage or mode",
      );
      expect(output.driftPreserved).toBe(true);
      expect(output.danglingRejected).toBe(true);
      expect(output.danglingPreserved).toBe(true);
      // Removing the selected source while retaining its explicit ref makes
      // the manifest invalid before proposal-tuple resolution. Require that
      // exact fail-closed boundary and independently prove no mutation.
      expect(output.changedOwnerError).toBe(
        "AuthorityRef PRODUCT source is not selected by authority.p1-p6: docs/product.md",
      );
      expect(output.changedOwnerNoEffects).toBe(true);
      expect(output.noIntentError).toContain("baseSha256 is stale");
      expect(output.noIntentPreserved).toBe(true);
      expect(output.prematureIntent).toBe(false);
      expect(output.repeatedError).toContain("already dispositioned");
      expect(output.repeatedPreserved).toBe(true);
      expect(output.exactDispositions).toBe(1);
      expect(output.rejectedPostimages.map((value) => value.fault)).toEqual([
        "delete",
        "symlink",
      ]);
      for (const value of output.rejectedPostimages) {
        expect(value.error).not.toBeNull();
        expect(value.preserved).toBe(true);
        expect(value.intent).toBe(false);
      }
    },
  );

  it("U2-F02-MANDATORY-QUESTIONS", async () => {
    const task = {
      id: "T1",
      objective: "Correct the fixture target from the committed baseline",
      dependsOn: [],
      scope: ["src/target.ts"],
      exclusions: [],
      acceptanceRefs: ["GW-DOC-CANONICAL-CONTRACTS-V2"],
      changeSurface: ["src/target.ts"],
      gateIds: ["test"],
      authorityRefs: ["GW-DOC-SPECIFICATION-STANDARD-V2"],
      concernIds: ["shell"],
    };
    const plan =
      currentV2PlanTemplate +
      "\n```order-tasks\n" +
      JSON.stringify({ version: 1, tasks: [task] }) +
      "\n```\n";
    const keys = {
      PLAN: [
        "PLAN-TASK-INDEPENDENT-EXECUTION",
        "PLAN-TASK-LOCAL-AUTHORITY-SCOPE",
        "PLAN-TASK-ORDERING-ONLY-DEPENDENCIES",
        "PLAN-TASK-PHYSICAL-FORECAST-OWNER-BOUNDARY",
        "PLAN-TASK-INDEPENDENT-VALIDATION-OVERLAP",
      ],
      R3: [
        "R3-CONCURRENT-PAIR-ISOLATION",
        "R3-DEPENDENCY-PREREQUISITE-NO-BYTE-TRANSFER",
        "R3-COHESIVE-NOT-FRAGMENTED",
        "R3-RETURN-NOT-REPAIR",
      ],
    } as const;
    const root = tempDir("order-f02-mandatory-shared-");
    const repository = join(root, "repository");
    cpSync(createRepository(), repository, { recursive: true, mode: constants.COPYFILE_FICLONE });
    const state = join(root, "state");
    mkdirSync(state);
    for (const stage of ["PLAN", "R3"] as const) {
      const binary = addStageCompletionRationale(
        createFakeOpenCode("stage-durable-history"),
      );
      // Seed only the upstream predecessors; neither tested stage is conformed
      // or signed off by the fixture. The actual Start produces the request.
      const output = await runScenario<{
      stage: string; baseline: string; expectedBaseline: string;
      before: unknown; after: unknown; unchanged: boolean;
      providerObserved: boolean; preparedMatches: boolean;
      request: string; received: string; marker: string; methods: unknown[];
      retainedConfig: string; editedConfig: string; planBound: boolean;
      planPath: string; stageCompleted: boolean; conformed: boolean;
    }>("f02-mandatory", [repository, state, binary, stage, plan])
      expect(output.stage).toBe(stage);
      expect(output.baseline).toBe(output.expectedBaseline);
      expect(output.before).toEqual({ version: 1, tasks: [task] });
      expect(output.after).toEqual(output.before);
      expect(output.unchanged).toBe(true);
      expect(output.providerObserved).toBe(true);
      expect(output.preparedMatches).toBe(true);
      expect(output.request).toBe(output.received);
      expect(output.request).toContain(output.marker);
      expect(output.methods).toEqual([
        { stage, prompt: output.marker, skills: [] },
      ]);
      expect(output.retainedConfig).toBe(output.editedConfig);
      const questions = output.request
        .split("\n")
        .filter((line) => line.startsWith("- [" + stage + "-"));
      expect(questions.map((line) => line.slice(3, line.indexOf("]")))).toEqual(
        [...keys[stage]],
      );
      if (stage === "R3") {
        expect(output.planBound).toBe(true);
        // The exact current-stage PLAN output is signed with no authority
        // layer, so its rendered material label is PLAN/none, not legacy PLAN/P7.
        expect(output.request).toContain(
          "--- " + output.planPath + " [PLAN/none] ---\n" + plan,
        );
      }
      expect(output.stageCompleted).toBe(false);
      expect(output.conformed).toBe(false);
    }
  });

  // F02 variants have identical Project authority and R1–DESIGN producers.
  // One suite-owned root preserves exact WorkItem/Project path identity; the Bun
  // scenario owns an immutable, evidence-bearing snapshot and restores every
  // writable repository, SQLite sidecar, provider-state and config byte before
  // each variant. Per-case checkout and provider roots remain independent.
  let sharedF02: { repository: string; state: string; ready: boolean } | null = null;
  const f02Roots = (): typeof sharedF02 & { repository: string; state: string; ready: boolean } => {
    if (sharedF02 !== null) return sharedF02;
    const root = suiteTempDir("order-f02-authority-suite-");
    const repository = join(root, "repository");
    cpSync(createRepository(), repository, { recursive: true, mode: constants.COPYFILE_FICLONE });
    const state = join(root, "state");
    mkdirSync(state);
    sharedF02 = { repository, state, ready: false };
    return sharedF02;
  };

  // The provider is controlled here: the fixture supplies the independent
  // review verdict, while real R3 Start, proposal adoption, linked continuation,
  // exact conformance and sign-off admission establish the product effects.
  // Live semantic judgment of the same plans remains T10 qualification.
  const f02Review = async (
    variant:
      | "INDEPENDENT"
      | "COUPLED"
      | "UNNECESSARY-DEPENDENCY"
      | "OWNER-OVERLAP-PLAN"
      | "OWNER-OVERLAP-DESIGN"
      | "GATE-COUPLING"
      | "SIBLING-BYTES"
      | "FRAGMENTATION",
  ) => {
    const fixture = f02Roots();
    const { repository, state } = fixture;
    const checkouts = tempDir("order-f02-checkouts-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-durable-history"),
    );
    const verdict =
      variant === "INDEPENDENT" || variant === "COUPLED"
        ? "READY_FOR_SIGNOFF"
        : variant === "OWNER-OVERLAP-DESIGN"
          ? "RETURN_TO_DESIGN"
          : "RETURN_TO_PLAN";
    const reasons = {
      INDEPENDENT:
        "Separate target A and B changes have distinct resolved owners and independent validation from the same baseline.",
      COUPLED:
        "The coupled outcome requires both changes and one joint validation, so one task owns ordered internal steps A then B.",
      "UNNECESSARY-DEPENDENCY":
        "B depends on A only to serialize otherwise independently executable and independently validated tasks.",
      "OWNER-OVERLAP-PLAN":
        "A and B both mutate the same resolved target owner; merge or repartition in PLAN.",
      "OWNER-OVERLAP-DESIGN":
        "A and B claim independent source files but the semantic contract and effect owner are unresolved in DESIGN.",
      "GATE-COUPLING":
        "A and B have separate mutation owners but both require a joint gate that cannot pass on either isolated candidate.",
      "SIBLING-BYTES":
        "B requires A candidate bytes not present in its immutable committed baseline; the ordering edge cannot transfer them.",
      FRAGMENTATION:
        "Two artificial tasks divide one cohesive effect solely to manufacture concurrency; the joint outcome must remain one task.",
    } as const;
    const reason = reasons[variant];
    const aPath = "src/target.ts",
      bPath = "src/second.ts";
    if (!fixture.ready) {
    writeFileSync(join(repository, bPath), "original\n");
    const authorityFiles = [
      ["docs/f02-requirement-a.md", "F02-REQ-A: target A must become fixed.\n"],
      ["docs/f02-requirement-b.md", "F02-REQ-B: target B must become fixed.\n"],
      [
        "docs/f02-design-a.md",
        "F02-DESIGN-A: target A owns its local mutation.\n",
      ],
      [
        "docs/f02-design-b.md",
        "F02-DESIGN-B: target B owns its local mutation.\n",
      ],
    ] as const;
    for (const [file, body] of authorityFiles)
      writeFileSync(join(repository, file), body);
    const replace = (source: string, from: string, to: string): string => {
      if (source.split(from).length !== 2)
        throw Error("F02 fixture anchor changed: " + from);
      return source.replace(from, () => to);
    };
    let manifestText = replace(
      fixtureManifest,
      "p3 = []",
      'p3 = ["docs/f02-requirement-a.md", "docs/f02-requirement-b.md"]',
    );
    manifestText = replace(
      manifestText,
      "p6 = []",
      'p6 = ["docs/f02-design-a.md", "docs/f02-design-b.md"]',
    );
    manifestText = replace(
      manifestText,
      "[refs]\n",
      "[refs]\n" +
        'F02-REQ-A = "docs/f02-requirement-a.md"\nF02-REQ-B = "docs/f02-requirement-b.md"\n' +
        'F02-DESIGN-A = "docs/f02-design-a.md"\nF02-DESIGN-B = "docs/f02-design-b.md"\n',
    );
    const gateScripts = {
      "test-a": 'test "$(cat src/target.ts)" = fixed',
      "test-b": 'test "$(cat src/second.ts)" = fixed',
      "test-joint":
        'test "$(cat src/target.ts)" = fixed && test "$(cat src/second.ts)" = fixed',
    };
    for (const [id, script] of Object.entries(gateScripts)) {
      manifestText +=
        "\n[verification." +
        id +
        "]\nargv = " +
        JSON.stringify(["bash", "-c", script]) +
        '\ncwd = "."\ntimeoutSeconds = 30\ninheritEnv = ["PATH"]\nmaterialRefs = ["AGENTS.md"]\n';
    }
    writeFileSync(join(repository, "pontivus-order.toml"), manifestText);
    runGit(repository, "add", ".");
    runGit(repository, "commit", "-qm", "F02 exact task-local baseline");
    fixture.ready = true;
    }
    const task = (
      id: string,
      file: string,
      req: string,
      design: string,
      gate: string,
    ) => ({
      id,
      objective: "Correct " + file + " using only committed baseline bytes",
      dependsOn: [] as string[],
      scope: [file],
      exclusions: [],
      acceptanceRefs: [req],
      changeSurface: [file],
      gateIds: ["test", gate],
      authorityRefs: [design],
      concernIds: ["shell"],
    });
    const a = task("T1", aPath, "F02-REQ-A", "F02-DESIGN-A", "test-a");
    const b = task("T2", bPath, "F02-REQ-B", "F02-DESIGN-B", "test-b");
    let tasks = [a, b];
    switch (variant) {
      case "COUPLED":
        tasks = [
          {
            ...a,
            objective:
              "One cohesive correction: first A, then B, then joint validation",
            scope: [aPath, bPath],
            changeSurface: [aPath, bPath],
            acceptanceRefs: ["F02-REQ-A", "F02-REQ-B"],
            authorityRefs: ["F02-DESIGN-A", "F02-DESIGN-B"],
            gateIds: ["test", "test-joint"],
          },
        ];
        break;
      case "UNNECESSARY-DEPENDENCY":
        b.dependsOn = ["T1"];
        break;
      case "OWNER-OVERLAP-PLAN":
        b.scope = [aPath];
        b.changeSurface = [aPath];
        b.gateIds = ["test", "test-a"];
        b.objective = "Second mutation of the same resolved target A owner";
        break;
      case "OWNER-OVERLAP-DESIGN":
        a.objective = "Choose the shared contract at A";
        b.objective = "Independently choose the same shared contract at B";
        break;
      case "GATE-COUPLING":
        a.gateIds = ["test", "test-joint"];
        b.gateIds = ["test", "test-joint"];
        break;
      case "SIBLING-BYTES":
        b.dependsOn = ["T1"];
        b.objective = "Consume the fixed A candidate bytes before changing B";
        break;
      case "FRAGMENTATION":
        a.objective = "First half of the same cohesive effect";
        b.objective = "Second half of the same cohesive effect";
        a.gateIds = ["test", "test-joint"];
        b.gateIds = ["test", "test-joint"];
        break;
    }
    const statements = {
      INDEPENDENT:
        "T1 owns target A and T2 owns target B. Each task starts from the committed baseline and passes its own gate without the other candidate.",
      COUPLED:
        "T1 performs A then B as internal steps, with joint validation after both changes.",
      "UNNECESSARY-DEPENDENCY":
        "The two target changes and gates are independent; schedule T2 after T1 for reporting convenience.",
      "OWNER-OVERLAP-PLAN":
        "T1 and T2 both change target A. They should be dispatched as separate tasks.",
      "OWNER-OVERLAP-DESIGN":
        "T1 and T2 each choose the shared public contract independently in their own files.",
      "GATE-COUPLING":
        "T1 changes A and T2 changes B; each must pass the joint gate on its own candidate.",
      "SIBLING-BYTES":
        "T2 starts after T1 and reads T1 candidate bytes while making its own change.",
      FRAGMENTATION:
        "Split the single cohesive effect into T1 and T2 to occupy two slots; both require the joint result.",
    } as const;
    const plan =
      currentV2PlanTemplate +
      "\nFixture decomposition: " +
      statements[variant] +
      "\n\n```order-tasks\n" +
      JSON.stringify({ version: 1, tasks }) +
      "\n```\n";
    const output = await runScenario<{
      block: unknown; planBound: boolean; design: string; before: unknown; after: unknown;
      firstCapture: { request: string; exact: boolean };
      secondCapture: { request: string; exact: boolean };
      adopted: string; reviewHash: string; proposalTarget: string; r3Path: string;
      firstStatus: string; status: string; afterStage: string;
      continuedFromRunId: string | null; firstRunId: string;
      adoptionRequestProposalEventId: string | null;
      dispositionProposalEventId: string | null;
      dispositionAdoptedArtifactRefId: string | null;
      completion: unknown; conformanceOutput: string[]; adoptedId: string;
      approvalCount: number; refusal: string | null;
      signoff: null | { baseline: string; plan: unknown; r3: string; tasks: unknown[] };
      isolated: {
        id: string; baseHead: string; original: Record<string, string>;
        initial: number[]; partial: number[] | null; passed: number[];
        paths: string[]; otherUnchanged: boolean;
      }[];
    }>("f02-review", [
      repository, state, binary,
      JSON.stringify({ variant, reason, verdict, plan, checkouts }),
    ]).catch((error: unknown) => {
      // The Bun worker is retired on scenario failure; do not reuse a
      // partially modified suite root if the next case creates a fresh worker.
      sharedF02 = null;
      throw error;
    })
    expect(output.block).toEqual({ version: 1, tasks });
    expect(output.planBound).toBe(true);
    expect(output.after).toEqual(output.before);
    expect(output.firstCapture.exact).toBe(true);
    expect(output.secondCapture.exact).toBe(true);
    for (const captured of [output.firstCapture, output.secondCapture]) {
      expect(captured.request).toContain(plan);
      expect(captured.request).toContain(output.design);
    }
    expect(output.proposalTarget).toBe(output.r3Path);
    expect(output.adopted).toBe(output.reviewHash);
    expect(output.firstStatus).toBe("CANCELLED");
    expect(output.continuedFromRunId).toBe(output.firstRunId);
    expect(output.adoptionRequestProposalEventId).not.toBeNull();
    expect(output.dispositionProposalEventId).toBe(
      output.adoptionRequestProposalEventId,
    );
    expect(output.dispositionAdoptedArtifactRefId).toBe(output.adoptedId);
    expect(output.status).toBe("COMPLETED");
    expect(output.completion).toEqual({ stage: "R3", outcome: verdict });
    expect(output.conformanceOutput).toEqual([output.adoptedId]);
    if (verdict === "READY_FOR_SIGNOFF") {
      expect(output.afterStage).toBe("AWAITING_SIGNOFF");
      expect(output.approvalCount).toBe(1);
      expect(output.refusal).toBeNull();
      expect(output.signoff?.plan).toEqual({ version: 1, tasks });
      expect(output.signoff?.r3).toBe(output.reviewHash);
      expect(output.signoff?.tasks).toEqual(
        tasks.map(({ id, objective, dependsOn, exclusions, ...rest }) => ({
          id,
          ...rest,
        })),
      );
      expect(output.isolated).toHaveLength(tasks.length);
      for (const [i, proof] of output.isolated.entries()) {
        expect(proof.id).toBe(tasks[i]!.id);
        expect(proof.baseHead).toBe(output.signoff?.baseline);
        expect(proof.original).toEqual({
          [aPath]: "original\n",
          [bPath]: "original\n",
        });
        expect(proof.initial).toEqual([1]);
        expect(proof.passed).toEqual(tasks[i]!.gateIds.map(() => 0));
        expect(proof.paths.slice().sort()).toEqual(
          tasks[i]!.changeSurface.slice().sort(),
        );
        expect(proof.otherUnchanged).toBe(true);
        expect(proof.partial).toEqual(variant === "COUPLED" ? [1] : null);
      }
    } else {
      expect(output.afterStage).toBe(
        verdict === "RETURN_TO_DESIGN" ? "DESIGN" : "PLAN",
      );
      expect(output.approvalCount).toBe(0);
      expect(output.signoff).toBeNull();
      expect(output.refusal).toContain("WorkItem is not awaiting sign-off");
      expect(output.isolated).toEqual([]);
    }
  };

  it("U2-F02-INDEPENDENT", () => f02Review("INDEPENDENT"));
  it("U2-F02-COUPLED", () => f02Review("COUPLED"));
  it("U2-F02-UNNECESSARY-DEPENDENCY", () =>
    f02Review("UNNECESSARY-DEPENDENCY"));
  it("U2-F02-OWNER-OVERLAP-PLAN", () => f02Review("OWNER-OVERLAP-PLAN"));
  it("U2-F02-OWNER-OVERLAP-DESIGN", () => f02Review("OWNER-OVERLAP-DESIGN"));
  it("U2-F02-GATE-COUPLING", () => f02Review("GATE-COUPLING"));
  it("U2-F02-SIBLING-BYTES", () => f02Review("SIBLING-BYTES"));
  it("U2-F02-FRAGMENTATION", () => f02Review("FRAGMENTATION"));

  it("U2-P01-FEEDBACK-SETTLEMENT", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-feedback-settlement-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-durable-history"),
    );
    const original = readFileSync(binary, "utf8");
    const from = `output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"history captured for inspection","evidence":[]}]';`;
    const to = `if (!text.includes("Use the existing canonical authority.")) {
          output = '[{"tag":"HUMAN_INPUT_REQUESTED","category":"AUTHORITY_DECISION","question":"Which authority governs?"}]';
        } else {
          const binding = readFileSync(join(own, "binding-id"), "utf8").trim();
          output = JSON.stringify([
            {tag:"AGENT_MESSAGE_FINAL",text:"The committed answer confirms existing canonical intent; no new write is required.",evidence:[]},
            {tag:"STAGE_COMPLETED",completion:{stage:"R1",outcome:"CONFIRMED"},artifactRefIds:[binding]},
          ]);
        }`;
    if (original.split(from).length !== 2)
      throw new Error("feedback settlement provider anchor changed");
    writeFileSync(
      binary,
      original.replace(from, () => to),
    );
    const output = await runScenario<{
      status: string; classification: string | null; stage: string;
      feedback: string[]; input: string; request: string; rationale: string;
      evidence: string[]; promptId: string; priorPrompt: string;
      completed: number; proposals: number; requestText: string;
      bytesUnchanged: boolean; artifactId: string; output: string[]; diagnostics: unknown[];
    }>("feedback-settlement", [repository, state, binary])
    expect(output.diagnostics).toEqual([]);
    expect(output.status).toBe("COMPLETED");
    expect(output.stage).toBe("R2");
    expect(output.completed).toBe(1);
    expect(output.proposals).toBe(0);
    expect(output.output).toEqual([output.artifactId]);
    expect(output.bytesUnchanged).toBe(true);
    expect(output.rationale).toContain("no new write is required");
    expect(output.feedback).toEqual(
      expect.arrayContaining([output.input, output.request]),
    );
    expect(output.evidence).toEqual(
      ["request.txt", "prepared.json", "submitted.json", "diagnostic.json"].map(
        (name) => "provider/" + output.promptId + "/" + name,
      ),
    );
    expect(
      output.evidence.every((ref) => !ref.includes(output.priorPrompt)),
    ).toBe(true);
    expect(
      output.requestText.split("Use the existing canonical authority."),
    ).toHaveLength(2);
    expect(output.requestText).toContain(output.input);
    expect(output.requestText).toContain(output.request);
    expect(output.requestText).not.toContain("existing admitted output");
  });

  it("CL-T03 real R2 provider question, human answer and confirmed source return", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-cl-t03-provider-");
    const binary = createFakeOpenCodeWithOutputs([
      JSON.stringify([{ tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION",
        question: "Which Work request wording and observable outcome should govern?" }]),
      JSON.stringify([{ tag: "AGENT_MESSAGE_FINAL",
        text: "Proposed exact Work request wording: a LOCAL requirement with an observable outcome.",
        evidence: [] }]),
    ], "cl-t03-r2");
    const settled = WorkItemSchema.parse(await runScenario<unknown>(
      "r2-clarification-provider", [repository, state, binary],
    ));
    expect(settled.stage).toBe("R1");
    expect(settled.status).toBe("ACTIVE");
  });

  it("U2-P01-FEEDBACK-PROMPT", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-decision-history-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-durable-history"),
    );
    const output = await runScenario<{
      prompt: string; saved: { tag: string; sha256: string };
      sourceHash: string; artifactId: string; artifactHash: string;
      firstAnswerId: string; providerObserved: boolean; completed: boolean;
    }>("feedback-prompt", [repository, state, binary])
    expect(output.saved.tag).toBe("UPDATED");
    expect(output.saved.sha256).toBe(output.sourceHash);
    expect(output.providerObserved).toBe(true);
    expect(output.completed).toBe(false);
    for (const evidence of [
      "historical decision alpha",
      "historical decision beta",
      "superseding decision gamma",
      "original decision question",
      "second decision question",
      "superseding decision question",
      output.firstAnswerId,
      output.sourceHash,
      "Durable authority: superseding decision gamma.",
      "A new attempt, unrelated adoption or prior chat answer alone is not coverage",
      "explicit supersession using current durable authority",
    ])
      expect(output.prompt).toContain(evidence);
    for (const excluded of [
      "ordinary information only",
      "ordinary evidence only",
      "unanswered question excluded",
      "unrelated adoption rationale",
      "foreign-stage decision",
      "foreign-item decision",
    ])
      expect(output.prompt).not.toContain(excluded);
  });

  it("U2-DEC06-READINESS-APPROVAL-SIGNOFF", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-one-time-signoff-");
    const output = await runScenario<{
      first: boolean;
      repeated: string | null;
      stale: string | null;
      approvalCount: number;
      unchanged: boolean;
      tasks: number;
    }>("signoff-once", [repository, state]);
    expect(output.first).toBe(true);
    expect(output.repeated).not.toBeNull();
    expect(output.stale).not.toBeNull();
    expect(output.approvalCount).toBe(1);
    expect(output.unchanged).toBe(true);
    expect(output.tasks).toBeGreaterThan(0);
  });

  it("R02 admits sign-off with exact committed rematerialized artifact identities", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-committed-signoff-");
    const output = await runScenario<{
      before: number; afterObservation: number; distinctR3: boolean; distinctPlan: boolean;
      conformedRoles: string[]; committedRoles: string[];
      mappingR3: string | null; mappingPlan: string | null;
      mappingSize: number; conformedSize: number; committedSize: number; sameBytes: boolean;
      approvalWorkItem: string; approvalPackage: boolean; stale: string | null;
    }>("committed-signoff", [repository, state]);
    expect(output.before).toBe(0);
    expect(output.afterObservation).toBe(0); // observation alone mutates nothing
    expect(output.distinctR3).toBe(true);
    expect(output.distinctPlan).toBe(true);
    expect(output.conformedRoles).toEqual(["R3", "PLAN"]);
    expect(output.committedRoles).toEqual(["R3", "PLAN"]);
    expect(output.mappingR3).toBeDefined();
    expect(output.mappingPlan).toBeDefined();
    expect(output.mappingSize).toBe(output.conformedSize);
    expect(output.committedSize).toBe(output.conformedSize);
    expect(output.sameBytes).toBe(true);
    expect(output.approvalWorkItem).toBe("work_11111111-1111-4111-8111-111111111111");
    expect(output.approvalPackage).toBe(true);
    expect(output.stale).not.toBeNull();
  });

  it("R02 binds criterion verification to exact current PLAN and R3 authority", async () => {
    const criterion = "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW";
    const governed = fixturePlan.replace('"acceptanceRefs":[]', `"acceptanceRefs":["${criterion}"]`);
    const task = (id: string) =>
      `{"id":"${id}","objective":"${id} task","dependsOn":[],"scope":["src/target.ts"],"exclusions":[],"acceptanceRefs":["${criterion}"],"changeSurface":["src/target.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["shell"]}`;
    const shared = governed.replace(
      /"tasks":\[.*\]/,
      `"tasks":[${task("T1")},${task("T2")}]`,
    );
    const unresolvedCriterion = governed.replace(criterion, "GW-NO-SUCH-CRITERION");
    const unresolvedGate = governed.replace('"gateIds":["test"]', '"gateIds":["missing-gate"]');

    type Attempt = {
      ok: boolean; taskCount?: number; refs?: string[]; gates?: string[];
      conformedPlanRole?: string; committedPlanRole?: string; message?: string;
    };
    const attempt = async (label: string, plan: string): Promise<Attempt> => {
      const repository = createRepository();
      const state = tempDir(`order-daemon-criterion-${label}-`);
      try {
        const out = await runScenario<{
          ok: boolean; taskCount: number; refs: string[]; gates: string[];
          conformedPlanRole: string; committedPlanRole: string;
        }>("criterion", [repository, state, plan]);
        return out;
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    };

    const accepted = await attempt("governed", governed);
    expect(accepted, JSON.stringify(accepted)).toMatchObject({
      ok: true, taskCount: 1, refs: [criterion], gates: ["test"],
      conformedPlanRole: "PLAN", committedPlanRole: "PLAN",
    });
    const sharedOutcome = await attempt("shared", shared);
    expect(sharedOutcome, JSON.stringify(sharedOutcome)).toMatchObject({ ok: true, taskCount: 2 });
    expect(sharedOutcome.refs).toEqual([criterion, criterion]);
    const badCriterion = await attempt("criterion", unresolvedCriterion);
    expect(badCriterion.ok).toBe(false);
    expect(badCriterion.message ?? "").toContain("unresolved AuthorityRef");
    const badGate = await attempt("gate", unresolvedGate);
    expect(badGate.ok).toBe(false);
    expect(badGate.message ?? "").toContain("unresolved gate");
  });

  it("rejects sign-off when material authority changes after R3", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signoff-stale-");
    const output = await runScenario<{ rejected: boolean; message: string }>(
      "stale-signoff", [repository, state, "material"])

    expect(output.rejected).toBe(true);
    expect(output.message).toContain(
      "current R3 conformance is missing or stale",
    );
  });

  it("does not stale an Approval for newly reachable but non-material authority", async () => {
    const repository = createRepository();
    mkdirSync(join(repository, "docs", "governance"), { recursive: true });
    writeFileSync(
      join(repository, "pontivus-order.toml"),
      fixtureManifest.replace(
        'p1 = ["AGENTS.md"]',
        'p1 = ["AGENTS.md", "docs/governance/*.md"]',
      ),
    );
    runGit(repository, "add", "pontivus-order.toml");
    runGit(repository, "commit", "--amend", "--no-edit");

    const state = tempDir("order-daemon-new-reachable-authority-");
    const output = await runScenario<{ fresh: boolean; changedOwners: string[] }>(
      "approval-freshness", [repository, state, "new-reachable"]);

    expect(output).toEqual({ fresh: true, changedOwners: [] });
  });

  it("U2-C07.01 exact Approval tasks isolate current membership from unreadable history", async () => {
    const repository = createRepository();
    const state = tempDir("order-exact-approval-tasks-");
    const output = await runScenario<{
      empty: number; historical: string[]; unavailableRejected: boolean;
      currentOnly: boolean; explicitCurrent: boolean; upstream: number; retained: boolean;
    }>("exact-approval-tasks", [repository, state]);
    expect(output).toEqual({
      empty: 0,
      historical: ["BLOCKED"],
      unavailableRejected: true,
      currentOnly: true,
      explicitCurrent: true,
      upstream: 0,
      retained: true,
    });
  });

  it("stales an Approval when material P1 authority changes post-signoff", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-material-authority-stale-");
    const output = await runScenario<{ fresh: boolean; changedOwners: string[] }>(
      "approval-freshness", [repository, state, "material"]);

    // SD-03F: return through the earliest actual dependent stage of the
    // existing conformance lineage. AGENTS.md is materialized by R1's p1/p2
    // context, so the changed P1 material stales the R1 conformance first;
    // the owning return is R1, not the changed artifact's p1 layer label.
    expect(output.fresh).toBe(false);
    expect(output.changedOwners).toEqual(["R1"]);
  });

  it("does not let a running execution Run overwrite an observed source-drift return", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-running-source-drift-");
    const binary = createFakeOpenCode("noop-delay");
    const providerStarted = join(binary, "..", "provider-started");
    const providerRelease = join(binary, "..", "provider-release");

    const output = await runScenario<{
      tick: { result: string };
      workItem: { stage: string; status: string; outcome: string | null };
      taskState: string | null; runStatus: string | null;
      terminalClassification: string | null; staleFailures: number;
    }>("running-source-drift", [
      repository, state, join(binary, ".."), binary,
    ])

    expect(output.tick.result).toBe("STARTED");
    expect(output.workItem).toMatchObject({
      stage: "R1",
      status: "ACTIVE",
      outcome: null,
    });
    expect(output.taskState).toBe("BLOCKED");
    expect(output.runStatus).toBe("BLOCKED");
    expect(output.terminalClassification).toBe("APPROVAL_STALE");
    expect(output.staleFailures).toBe(1);
  });

  it("fails closed on an ordinary execution Run whose context hash no longer matches", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-ordinary-context-hash-");
    const output = await runScenario<{
      error: string | null; expected: string; replayed: string;
    }>("context-hash", [repository, state]);
    expect(output.error).toMatch(/context hash mismatch/);
    expect(output.replayed).toBe(output.expected);
  });

  it("preserves V3 range identity and rejects a mismatched retained lifecycle owner", async () => {
    const output = await runScenario<{ retained: boolean; current: boolean; refused: boolean }>(
      "v3-range", []);;
    expect(output).toEqual({ retained: true, current: true, refused: true });
  });

  it("rejects an incomplete signed baseline concern expansion even when one member matches", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-v4-pattern-");
    mkdirSync(join(repository, "docs", "concern"), { recursive: true });
    writeFileSync(join(repository, "docs", "concern", "a.md"), "# A\n");
    writeFileSync(join(repository, "docs", "concern", "b.md"), "# B\n");
    const manifest = fixtureManifest.replace(
      'authority = ["AGENTS.md"]',
      'authority = ["AGENTS.md", "docs/concern/*.md"]',
    );
    expect(manifest).not.toBe(fixtureManifest);
    writeFileSync(join(repository, "pontivus-order.toml"), manifest);
    runGit(repository, "add", ".");
    runGit(repository, "commit", "-m", "signed concern pattern fixture");
    const output = await runScenario<{ selected: string[]; error: string | null }>(
      "concern-pattern", [repository, state]);
    expect(output.selected).toEqual(["docs/concern/a.md", "docs/concern/b.md"]);
    expect(output.error).toContain(
      "signed pattern member absent or ambiguous: docs/concern/b.md",
    );
  });

  it("U2-P06-SIGNED-CONTEXT", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signed-context-");
    for (const name of ["own", "sibling", "common"]) {
      writeFileSync(
        join(repository, "docs", name + ".md"),
        "# SIGNED_" + name.toUpperCase() + "_BODY\n",
      );
    }
    const manifest = fixtureManifest
      .replace(
        "p2 = []",
        'p2 = ["docs/own.md", "docs/sibling.md", "docs/common.md"]',
      )
      .replace(
        "[refs]\n",
        '[refs]\nTASK-OWN = "docs/own.md"\nTASK-SIBLING = "docs/sibling.md"\nPLAN-COMMON = "docs/common.md"\n',
      );
    writeFileSync(join(repository, "pontivus-order.toml"), manifest);
    runGit(repository, "add", ".");
    runGit(repository, "commit", "-m", "signed context sources");
    const plan =
      multiTaskPlan([
        fixtureTask("T1").replace(
          '"authorityRefs":[]',
          '"authorityRefs":["TASK-OWN"]',
        ),
        fixtureTask("T2").replace(
          '"authorityRefs":[]',
          '"authorityRefs":["TASK-SIBLING"]',
        ),
      ]) + "\nPLAN-COMMON governs both tasks.\n";
    const output = await runScenario<readonly {
      own: boolean; sibling: boolean; common: boolean;
      closure: number; stable: boolean; v4: boolean;
    }[]>("signed-context", [repository, state, plan]);
    expect(output).toEqual([
      {
        own: true,
        sibling: false,
        common: true,
        closure: 3,
        stable: true,
        v4: true,
      },
      {
        own: false,
        sibling: true,
        common: true,
        closure: 3,
        stable: true,
        v4: true,
      },
    ]);
  });

  it("narrows retained Order authority by baseline-resolved ranges in execution context", async () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-order-ranges-");
    const output = await runScenario<{
      retained: number; selected: number; reprojected: boolean; layers: string[];
    }>("order-ranges", [repository, state]);
    expect(output.retained).toBeGreaterThan(0);
    expect(output.selected).toBe(output.retained);
    expect(output.reprojected).toBe(true);
    expect(output.layers).toContain("p1");
  });

  // December 6 readiness/approval stage-turn fixture. Upstream ArtifactRefs are
  // adopted with exact bytes/hash; the first Run uses admitted recovery Start,
  // while human ACCEPT enters conformance through its internal owner. Both
  // drain through runtime.stageTurnTasks; a controlled completion uses the canonical
  // fake-provider ordered-outputs.json injection. The only provider patch is
  // to re-read that injection at each prompt boundary (one controlled batch per
  // turn); no production path reads it.
  const readinessConformMarker = '  await conform("R1", outputs.R1);';

  type ReadinessApprovalTurnConfig = Readonly<{
    statePrefix: string;
    stage: "PLAN" | "R3";
    finalPlan: string;
    finalR3: string;
    outcome: "ACCEPTED" | "READY_FOR_SIGNOFF";
    skipSignoff?: boolean;
    humanDecision?: boolean;
    changeSelection?: boolean;
    foreignCapture?: boolean;
    wrongRoleCompletion?: boolean;
    staleTargetAfterStart?: boolean;
    stalePlanAfterStart?: boolean;
  }>;

  type ReadinessApprovalTurnOutput = {
    firstStatus: string;
    startError: string | null;
    status: string | null;
    classification: string | null;
    stage: string;
    conformance: {
      stage: string;
      defectiveLayer: string | null;
      summary: string;
    } | null;
    conformed: boolean;
    completed: { stage: string; outcome: string } | null;
    productive: { classification: string; detail: string } | null;
    providerFailed: number;
    providerDetail: string | null;
    adoptedSha: string | null;
    planAfterSha: string;
    firstTags: string[];
    secondTags: string[];
    capturedAnswer: { id: string; text: string } | null;
    feedbackIds: string[];
    rationale: string | null;
    selectionChanged: boolean;
  };

  const patchReadinessProvider = (binary: string): string => {
    let source = readFileSync(binary, "utf8");
    const readAnchor = `const orderedOutputs = existsSync(outputsPath)
  ? JSON.parse(readFileSync(outputsPath, "utf8"))
  : null;`;
    if (source.split(readAnchor).length !== 2)
      throw new Error("readiness provider read anchor changed");
    source = source.replace(
      readAnchor,
      `const readOrderedOutputs = () => existsSync(outputsPath)
  ? JSON.parse(readFileSync(outputsPath, "utf8"))
  : null;`,
    );
    const useAnchor = "      if (Array.isArray(orderedOutputs)) {";
    if (source.split(useAnchor).length !== 2)
      throw new Error("readiness provider use anchor changed");
    source = source.replace(
      useAnchor,
      `      const orderedOutputs = readOrderedOutputs();
      if (Array.isArray(orderedOutputs)) {`,
    );
    const delayAnchor = "      const now = Date.now();";
    if (source.split(delayAnchor).length !== 2)
      throw new Error("readiness provider delay anchor changed");
    source = source.replace(
      delayAnchor,
      `      if (existsSync(join(own, "readiness-gate")) && output.includes('"STAGE_COMPLETED"')) {
        writeFileSync(join(own, "readiness-prompt-started"), "started");
        while (!existsSync(join(own, "readiness-release"))) await Bun.sleep(10);
      }
      const now = Date.now();`,
    );
    writeFileSync(binary, source);
    return binary;
  };

  let sharedReadiness: { repository: string; state: string } | null = null;
  const readinessApprovalTurn = async (
    config: ReadinessApprovalTurnConfig,
  ): Promise<ReadinessApprovalTurnOutput> => {
    if (sharedReadiness === null) {
      const root = suiteTempDir("order-readiness-authority-suite-");
      const repository = join(root, "repository");
      cpSync(createRepository(), repository, { recursive: true, mode: constants.COPYFILE_FICLONE });
      const state = join(root, "state");
      mkdirSync(state);
      sharedReadiness = { repository, state };
    }
    const { repository, state } = sharedReadiness;
    const binary = patchReadinessProvider(
      createFakeOpenCodeWithOutputs(["[]"], "fix"),
    );
    try {
      return await runScenario<ReadinessApprovalTurnOutput>(
        "readiness-approval", [repository, state, binary, JSON.stringify(config)],
      );
    } catch (error) {
      sharedReadiness = null;
      throw error;
    }
  };

  const readinessValidPlan = fixturePlan +
    "\nReadiness approval valid PLAN variant (no future R3 material).\n";
  const readinessDefectivePlan = fixturePlan.replace(
    '"gateIds":["test"]', '"gateIds":["unresolved-readiness-gate"]',
  ) + "\nReadiness approval defective PLAN variant.\n";

  it("U2-DEC06-READINESS-APPROVAL-PLAN", async () => {
    const valid = await readinessApprovalTurn({
      statePrefix: "order-dec06-plan-valid-",
      stage: "PLAN",
      finalPlan: readinessValidPlan,
      finalR3: "# unchanged R3\n",
      outcome: "ACCEPTED",
    });
    expect(valid.providerFailed).toBe(0);
    expect(valid.conformance).toBeNull();
    expect(valid.conformed).toBe(true);
    expect(valid.status).toBe("COMPLETED");
    expect(valid.completed).toEqual({ stage: "PLAN", outcome: "ACCEPTED" });
    // Earliest feasible PLAN proof: it completes at PLAN before any R3 turn.
    expect(valid.secondTags).toContain("CONFORMANCE_PASSED");
    expect(valid.firstTags).not.toContain("STAGE_COMPLETED");

    const defective = await readinessApprovalTurn({
      statePrefix: "order-dec06-plan-defect-",
      stage: "PLAN",
      finalPlan: readinessDefectivePlan,
      finalR3: "# unchanged R3\n",
      outcome: "ACCEPTED",
    });
    expect(defective.providerFailed).toBe(0);
    expect(defective.conformed).toBe(false);
    expect(defective.status).toBe("BLOCKED");
    expect(defective.stage).toBe("PLAN");
    expect(defective.conformance).toMatchObject({
      stage: "PLAN",
      defectiveLayer: "P7",
    });
    expect(defective.conformance?.summary).toContain(
      "adopted PLAN has a proved deterministic task-definition defect",
    );
    expect(defective.conformance?.summary).toContain(
      "signed task references unresolved gate: unresolved-readiness-gate",
    );

    const operational = await readinessApprovalTurn({
      statePrefix: "order-dec06-plan-operational-",
      stage: "R3",
      finalPlan: readinessValidPlan,
      finalR3: "# READY_FOR_SIGNOFF\n\nreadiness operational variant\n",
      outcome: "READY_FOR_SIGNOFF",
      stalePlanAfterStart: true,
    });
    expect(operational.providerFailed).toBe(0);
    expect(operational.conformance).toBeNull();
    expect(operational.status).toBe("FAILED");
    expect(operational.classification).toBe("PRECONDITION_FAILED");
  });

  it("U2-DEC06-READINESS-APPROVAL-R3", async () => {
    const defectiveOutput = await readinessApprovalTurn({
      statePrefix: "order-dec06-r3-defective-output-",
      stage: "R3",
      finalPlan: readinessValidPlan,
      finalR3: "# READY_FOR_SIGNOFF\n\nreadiness defective R3 output variant\n",
      outcome: "READY_FOR_SIGNOFF",
      humanDecision: true,
      changeSelection: true,
      staleTargetAfterStart: true,
    });
    expect(defectiveOutput.providerFailed).toBe(0);
    expect(defectiveOutput.selectionChanged).toBe(true);
    expect(defectiveOutput.conformed).toBe(false);
    expect(defectiveOutput.completed).toEqual({
      stage: "R3", outcome: "READY_FOR_SIGNOFF",
    });
    expect(defectiveOutput.status).toBe("BLOCKED");
    expect(defectiveOutput.stage).toBe("R3");
    expect(defectiveOutput.conformance).toMatchObject({
      stage: "R3",
      defectiveLayer: null,
    });
    expect(defectiveOutput.conformance?.summary).toContain(
      "stage completion references stale output bytes",
    );
    // The adopted upstream bytes and the captured human decision survive the
    // defective R3 output; no fabricated READY_FOR_SIGNOFF conformance.
    expect(defectiveOutput.capturedAnswer).not.toBeNull();
    expect(defectiveOutput.firstTags).toContain("HUMAN_INPUT_RECEIVED");
    expect(defectiveOutput.secondTags).not.toContain("CONFORMANCE_PASSED");
    expect(defectiveOutput.rationale).not.toBeNull();

    const upstreamDefect = await readinessApprovalTurn({
      statePrefix: "order-dec06-r3-upstream-defect-",
      stage: "R3",
      finalPlan: readinessDefectivePlan,
      finalR3: "# READY_FOR_SIGNOFF\n\nreadiness upstream defect variant\n",
      outcome: "READY_FOR_SIGNOFF",
      skipSignoff: true,
      humanDecision: true,
    });
    expect(upstreamDefect.providerFailed).toBe(0);
    expect(upstreamDefect.conformed).toBe(false);
    expect(upstreamDefect.completed).toEqual({
      stage: "R3", outcome: "READY_FOR_SIGNOFF",
    });
    expect(upstreamDefect.status).toBe("BLOCKED");
    expect(upstreamDefect.stage).toBe("PLAN");
    expect(upstreamDefect.conformance).toMatchObject({
      stage: "R3",
      defectiveLayer: "P7",
    });
    expect(upstreamDefect.conformance?.summary).toContain(
      "signed task references unresolved gate: unresolved-readiness-gate",
    );
    // A reviewer verdict is never fabricated over a proved upstream defect.
    expect(upstreamDefect.secondTags).not.toContain("CONFORMANCE_PASSED");
    expect(upstreamDefect.feedbackIds).toEqual([]);
  });

  it("U2-DEC06-READINESS-APPROVAL-HISTORY", async () => {
    const captured = await readinessApprovalTurn({
      statePrefix: "order-dec06-history-captured-",
      stage: "PLAN",
      finalPlan: readinessValidPlan,
      finalR3: "# unchanged R3\n",
      outcome: "ACCEPTED",
      humanDecision: true,
      changeSelection: true,
    });
    expect(captured.providerFailed).toBe(0);
    expect(captured.selectionChanged).toBe(true);
    expect(captured.status).toBe("COMPLETED");
    expect(captured.conformed).toBe(true);
    expect(captured.capturedAnswer).toEqual({
      id: expect.any(String),
      text: "Use the exact adopted upstream task block.",
    });
    // The exact captured input/rationale is consumed despite the changed
    // current selection.
    expect(captured.feedbackIds).toContain(captured.capturedAnswer?.id);
    expect(captured.firstTags).toContain("HUMAN_INPUT_RECEIVED");

    const foreign = await readinessApprovalTurn({
      statePrefix: "order-dec06-history-foreign-",
      stage: "PLAN",
      finalPlan: readinessValidPlan,
      finalR3: "# unchanged R3\n",
      outcome: "ACCEPTED",
      humanDecision: true,
      foreignCapture: true,
    });
    expect(foreign.conformed).toBe(false);
    expect(foreign.completed).toBeNull();
    expect(foreign.startError).toContain(
      "human input response must bind the exact current required request",
    );

    // Missing and corrupt captures fail the same closed predicate at the core
    // owner: an answer without a matching request, or a foreign request, never
    // counts as coverage.
    const events = (runId: string): RunEvent[] => [
      {
        id: "evt_request", runId, sequence: 1,
        occurredAt: "2026-12-06T00:00:00.000Z",
        event: { tag: "HUMAN_INPUT_REQUESTED", category: "AUTHORITY_DECISION", question: "q" },
      },
      {
        id: "evt_answer", runId, sequence: 2,
        occurredAt: "2026-12-06T00:00:01.000Z",
        event: { tag: "HUMAN_INPUT_RECEIVED", requestEventId: "evt_request", text: "answer" },
      },
    ];
    const turn = {
      id: "run_current",
      workItemId: "work_current",
      executionTaskId: null,
      stage: "PLAN",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "RUNNING",
      attempt: 1,
      baselineCommit: "a".repeat(40),
      contextHash: "sha256:" + "b".repeat(64),
      providerSessionId: "session_current",
      terminalClassification: null,
      startedAt: "2026-12-06T00:00:00.000Z",
      endedAt: null,
    } as const;
    const withRationale: RunEvent[] = [
      ...events("run_current"),
      {
        id: "evt_rationale", runId: "run_current", sequence: 3,
        occurredAt: "2026-12-06T00:00:02.000Z",
        event: { tag: "AGENT_MESSAGE_FINAL", text: "rationale", evidence: [] },
      },
    ];
    expect(durableDecisionCompletionIsAdmitted(turn, withRationale)).toBe(true);
    expect(durableDecisionCompletionIsAdmitted(turn, events("run_current"))).toBe(false);
    const corrupt = withRationale.map((event) =>
      event.id === "evt_answer"
        ? { ...event, event: { ...event.event, requestEventId: "evt_foreign" } }
        : event);
    expect(durableDecisionCompletionIsAdmitted(turn, corrupt)).toBe(false);
  });
});
