import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { durableDecisionCompletionIsAdmitted } from "../src/core/stage-admission.ts";
import {
  exactProjectSettings,
  selectProjectEffectiveMethod,
} from "../src/core/agent-instructions.ts";
import {
  AgentInstructionsConfigV3Schema,
  OrderConfigV5Schema,
  Sha256Schema,
  type RunEvent,
  WorkItemSchema,
} from "../src/core/contracts.ts";
import {
  type BoundProjectIdentity,
  projectInstructionModelReadiness,
} from "../src/daemon/instruction-binding.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { loadValidatedProjectManifest } from "../src/shell/project.ts";
import { openOrderDatabase } from "../src/shell/sqlite.ts";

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
    [
      `if (request.method === "GET" && url.pathname === "/api/skill") {`,
      `if (request.method === "GET" && url.pathname === "/api/plugin") {
      return json({ location: { directory: process.cwd() }, data: [{
        id: "fixture",
        source: { type: "builtin" },
        features: {},
        state: { status: "active" },
      }] });
    }
    if (request.method === "GET" && url.pathname === "/api/skill") {`,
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
  | "readiness-approval";
const runScenario = <T>(
  name: ScenarioName,
  args: readonly string[],
  environment: Record<string, string> = {},
): T => {
  const result = spawnSync("bun", [scenarioModule, name, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, ...environment },
  });
  writeFileSync("/tmp/opencode/last-scenario-stdout.json", result.stdout);
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  const value: unknown = JSON.parse(result.stdout.trim());
  if (typeof value !== "object" || value === null) {
    throw new TypeError("daemon authority scenario did not return canonical facts");
  }
  return value as T;
};

describe("daemon control plane", () => {
  it("U2-P08-RETAINED-BINDING", () => {
    const repository = createRepository();
    const state = tempDir("order-retained-provider-custody-");
    const output = runScenario<{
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
    // Two distinct, real canonical Git roots with matching validated manifests.
    const alphaRoot = createRepository("alpha");
    const betaRoot = createRepository("beta");
    const [alphaManifest, betaManifest] = await Promise.all([
      loadValidatedProjectManifest(alphaRoot),
      loadValidatedProjectManifest(betaRoot),
    ]);
    expect(alphaManifest.projectId).toBe("alpha");
    expect(betaManifest.projectId).toBe("beta");

    // Real daemon registration: exactly these two READY Projects and their
    // separate external reference grants; no installation-global model/root.
    const alphaRefs = tempDir("order-s-uat-04-alpha-refs-");
    const betaRefs = tempDir("order-s-uat-04-beta-refs-");
    const v5 = OrderConfigV5Schema.parse({
      version: 5,
      repositoryRoots: [alphaRoot, betaRoot],
      projectReferences: [
        { projectId: "alpha", repositoryRoot: alphaRoot, referenceRoots: [alphaRefs] },
        { projectId: "beta", repositoryRoot: betaRoot, referenceRoots: [betaRefs] },
      ],
    });
    const alpha = v5.projectReferences[0]!;
    const beta = v5.projectReferences[1]!;
    const state = tempDir("order-s-uat-04-fence-");
    const database = openOrderDatabase(state);
    const runtime = createCoordinatorRuntime(database, state, { ...process.env }, v5);
    try {
      // Strict v3 rows: distinct default/assignment models and distinct
      // prompt/skill bytes for A and B, with no cross-Project fallback.
      const shipped = JSON.parse(
        readFileSync(new URL("../resources/agent-instructions.json", import.meta.url), "utf8"),
      ) as {
        skills: unknown[];
        prompts: unknown[];
        assignments: {
          kind: string; stage: string; role: string; qa: boolean; promptId: string;
        }[];
      };
      const builderKey = {
        kind: "CHANGE", stage: "EXECUTION", role: "BUILDER", qa: false,
      } as const;
      const builderAssignment = shipped.assignments.find(
        (assignment) =>
          assignment.kind === builderKey.kind &&
          assignment.stage === builderKey.stage &&
          assignment.role === builderKey.role &&
          assignment.qa === builderKey.qa,
      );
      if (builderAssignment === undefined)
        throw new Error("S-UAT-04 fixture lost its builder assignment");
      const alphaModel = { providerID: "opencode", id: "alpha-only-model" } as const;
      const betaModel = { providerID: "opencode", id: "beta-only-model" } as const;
      const alphaPrompt = "# Alpha step prompt\n\nOnly Project alpha uses this step text.\n";
      const alphaSkill = "# Alpha engineering\n\nOnly Project alpha uses this method.\n";
      const v3 = AgentInstructionsConfigV3Schema.parse({
        version: 3,
        skills: shipped.skills,
        prompts: shipped.prompts,
        assignments: shipped.assignments,
        projectSettings: [
          {
            projectId: alpha.projectId,
            repositoryRoot: alpha.repositoryRoot,
            defaultModel: alphaModel,
            assignmentOverrides: [],
            assignmentModels: [{ ...builderKey, model: alphaModel }],
            promptOverrides: [{ id: builderAssignment.promptId, markdown: alphaPrompt }],
            skillOverrides: [{ id: "engineering", markdown: alphaSkill }],
          },
          {
            projectId: beta.projectId,
            repositoryRoot: beta.repositoryRoot,
            defaultModel: betaModel,
            assignmentOverrides: [],
            assignmentModels: [{ ...builderKey, model: betaModel }],
            promptOverrides: [],
            skillOverrides: [],
          },
        ],
      });
      const sha256Text = (text: string) =>
        Sha256Schema.parse(`sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`);
      const methodFor = (project: BoundProjectIdentity) =>
        selectProjectEffectiveMethod({
          config: v3,
          projectId: project.projectId,
          repositoryRoot: project.repositoryRoot,
          ...builderKey,
          concernIds: [],
          sha256Text,
        });

      // Real daemon admission projections, not a browser mock: each Project
      // reads only its own model/method and its own external reference grant.
      const alphaReadiness = projectInstructionModelReadiness(runtime, v3, alpha);
      const betaReadiness = projectInstructionModelReadiness(runtime, v3, beta);
      expect(alphaReadiness.configuredDefault).toEqual(alphaModel);
      expect(betaReadiness.configuredDefault).toEqual(betaModel);
      const alphaModels = [
        alphaReadiness.configuredDefault,
        ...alphaReadiness.assignments.map((entry) => entry.selectedModel),
      ];
      const betaModels = [
        betaReadiness.configuredDefault,
        ...betaReadiness.assignments.map((entry) => entry.selectedModel),
      ];
      expect(alphaModels).toContainEqual(alphaModel);
      expect(alphaModels).not.toContainEqual(betaModel);
      expect(betaModels).toContainEqual(betaModel);
      expect(betaModels).not.toContainEqual(alphaModel);

      const alphaMethod = methodFor(alpha);
      const betaMethod = methodFor(beta);
      expect(alphaMethod.method.model).toEqual(alphaModel);
      expect(betaMethod.method.model).toEqual(betaModel);
      expect(alphaMethod.method.prompt.markdown).toBe(alphaPrompt);
      expect(betaMethod.method.prompt.markdown).not.toBe(alphaPrompt);
      const alphaSkillBytes = alphaMethod.method.skills.find(
        (skill) => skill.id === "engineering",
      )!;
      const betaSkillBytes = betaMethod.method.skills.find(
        (skill) => skill.id === "engineering",
      )!;
      expect(alphaSkillBytes.markdown).toBe(alphaSkill);
      expect(betaSkillBytes.markdown).not.toBe(alphaSkill);
      expect(alphaSkillBytes.sha256).not.toBe(betaSkillBytes.sha256);
      expect(alpha.referenceRoots).toEqual([alphaRefs]);
      expect(beta.referenceRoots).toEqual([betaRefs]);
      expect(alpha.referenceRoots).not.toContain(betaRefs);
      expect(beta.referenceRoots).not.toContain(alphaRefs);

      // Exact root fence: a saved ProjectId reused at a different canonical
      // root is refused by the real daemon projection and the core selector it
      // consumes, in both directions.
      const foreignAlpha: BoundProjectIdentity = {
        projectId: alpha.projectId,
        repositoryRoot: beta.repositoryRoot,
      };
      const foreignBeta: BoundProjectIdentity = {
        projectId: beta.projectId,
        repositoryRoot: alpha.repositoryRoot,
      };
      expect(() => projectInstructionModelReadiness(runtime, v3, foreignAlpha)).toThrow(
        /identity fence/,
      );
      expect(() => projectInstructionModelReadiness(runtime, v3, foreignBeta)).toThrow(
        /identity fence/,
      );
      expect(() => exactProjectSettings(v3, alpha.projectId, beta.repositoryRoot)).toThrow(
        /identity fence/,
      );
      expect(() => methodFor(foreignAlpha)).toThrow(/identity fence/);
      expect(() => methodFor(foreignBeta)).toThrow(/identity fence/);
    } finally {
      database.close();
    }
  });

  it("U2-P08-RETAINED-BINDING-LEGACY-ROLE", () => {
    const repository = createRepository();
    const state = tempDir("order-legacy-role-binding-");
    const binary = createFakeOpenCode("fix");
    const output = runScenario<{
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

  it("projects retained model readiness by explicit STAGE continuation, not null task identity", () => {
    const repository = createRepository();
    const state = tempDir("order-retained-stage-chain-");
    const output = runScenario<{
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
  const recoverGovernanceIntent = (
    boundary:
      | "before-stage"
      | "before-publish"
      | "after-publish"
      | "conflict"
      | "shared-transaction"
      | "provider-unready",
  ): RecoveredGovernanceIntentOutput => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "product.md"), "# product\n");
    writeFileSync(
      join(repository, "pontivus-order.toml"),
      fixtureManifest.replace("p2 = []", 'p2 = ["docs/product.md"]'),
    );
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-intent-recovery-");
    return runScenario<ReturnType<typeof recoverGovernanceIntent>>(
      "intent-recovery", [repository, state, boundary]);
  };

  const expectRecoveredGovernanceIntent = (
    output: ReturnType<typeof recoverGovernanceIntent>,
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

  it("U2-P03-INTENT-BEFORE-STAGE", () => {
    const output = recoverGovernanceIntent("before-stage");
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

  it("U2-P03-INTENT-BEFORE-PUBLISH", () => {
    const output = recoverGovernanceIntent("before-publish");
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

  it("U2-P03-INTENT-PROVIDER-UNREADY", () => {
    const output = recoverGovernanceIntent("provider-unready");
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

  it("U2-P03-INTENT-AFTER-PUBLISH", () => {
    const output = recoverGovernanceIntent("after-publish");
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

  it("U2-P03-INTENT-CONFLICT", () => {
    const output = recoverGovernanceIntent("conflict");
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

  it("U2-P03-INTENT-CONFLICT-ROLLED-BACK-TRANSACTION", () => {
    // RAISE(ABORT) rejects the callback and the transaction owner proves
    // rollback. This is not a simulation of uncertain COMMIT or corruption.
    const output = recoverGovernanceIntent("shared-transaction");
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
  const competeForGovernanceTarget = (boundary: "live" | "durable"): CompetingProposalsOutput => {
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
    return runScenario<ReturnType<typeof competeForGovernanceTarget>>(
      "competing-proposals", [repository, state, boundary]);
  };

  const expectCompetingTargetRefused = (
    output: ReturnType<typeof competeForGovernanceTarget>,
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

  it("U2-P03-INTENT-COMPETING-LIVE", () => {
    expectCompetingTargetRefused(
      competeForGovernanceTarget("live"),
      "REPOSITORY_MUTATION_IN_PROGRESS",
    );
  });

  it("U2-P03-INTENT-COMPETING-DURABLE", () => {
    expectCompetingTargetRefused(
      competeForGovernanceTarget("durable"),
      "REPOSITORY_ADOPTION_INTENT_IN_PROGRESS",
    );
  });

  it("U2-P03-INTENT-PARTIAL-STAGE", () => {
    const repository = createRepository();
    const output = runScenario<{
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

  it("U2-P06-BASELINE-TREE", () => {
    const repository = createRepository();
    const output = runScenario<{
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

  it("resolves manifest precedence and P1 governance before STAGE provider use", () => {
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
    const output = runScenario<{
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

  it("binds current-v2 and historical schema pins to their exact lifecycle authority refs", () => {
    const resolve = (schema: "change-v1" | "change-v2") => {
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
        return runScenario<{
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
    const bindingsOf = (value: ReturnType<typeof resolve>) =>
      value.p3Bindings.map(({ repositoryPath, ref, ownerVersion }) => ({
        repositoryPath,
        ref,
        ownerVersion,
      }));

    // SD-03H/SD-03H.1: mandatory Order pins resolve to the exact installed
    // catalog paths. The project declares the same logical refs and the same
    // p3 documents; both stay reachable for governance but neither substitutes
    // for the mandatory Order material.
    const current = resolve("change-v2");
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

    const retained = resolve("change-v1");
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

  it("requires fresh producing context for new exact declarations and excludes prose-only authority", () => {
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
    const output = runScenario<{
      initial: string[]; producing: string[]; firstStatus: string; secondStatus: string;
      firstFailed: boolean; secondConformed: boolean; stage: string;
      downstream: string[]; outputPath: string; downstreamStale: string | null;
    }>("producing-authority", [repository, state, binary]);
    expect(output.initial).not.toContain("docs/additional.md");
    expect(output.producing).toContain("docs/additional.md");
    expect(output.producing).toContain("docs/dependency.md");
    expect(output.producing).not.toContain(output.outputPath);
    expect(output.producing).not.toContain("docs/historical.md");
    expect(output.firstStatus).toBe("BLOCKED");
    expect(output.firstFailed).toBe(true);
    expect(output.secondStatus).toBe("COMPLETED");
    expect(output.secondConformed).toBe(true);
    expect(output.stage).toBe("R2");
    expect(output.downstreamStale).toBeNull();
    expect(output.downstream).toContain("docs/additional.md");
    expect(output.downstream).toContain("docs/dependency.md");
    expect(output.downstream).not.toContain("docs/historical.md");
  });

  it("satisfies a mandatory pinned template authority from the installed Order catalog when the project mapping is absent", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-catalog-satisfied-template-authority-");
    const output = runScenario<{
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

  it("U2-DEC06-PLAN-PROPOSAL-REJECT", () => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "plan.md"), "# plan\n");
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-plan-proposal-reject-");
    const output = runScenario<{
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

  it("U2-DEC06-PLAN-PROPOSAL-ELIGIBILITY", () => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "plan.md"), "# plan\n");
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-plan-eligibility-");
    const output = runScenario<{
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

  it("U2-DEC06-PLAN-PROPOSAL-ADOPT", () => {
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
    const output = runScenario<{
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

  it("U2-DEC06-PLAN-PROPOSAL-RECOVERY", () => {
    const repository = createRepository();
    writeFileSync(join(repository, "docs", "plan.md"), "# plan\n");
    runGit(repository, "add", ".");
    runGit(repository, "commit", "--amend", "--no-edit");
    const state = tempDir("order-daemon-plan-recovery-");
    const output = runScenario<{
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
    (ownerStage, layer, interruption) => {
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
      const output = runScenario<{
        adopted: { role: string; layer: string; path: string };
        contentAfterFirstAdoption: boolean;
        staleReadError: string | null; staleError: string | null;
        driftError: string | null; driftPreserved: boolean;
        danglingRejected: boolean; danglingPreserved: boolean;
        rejectedPostimages: { fault: string; error: string | null; preserved: boolean; intent: boolean }[];
        changedOwnerError: string | null; noIntentError: string | null;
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
      expect(output.changedOwnerError).toContain(
        "not admitted by current resolved authority",
      );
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

  it("U2-F02-MANDATORY-QUESTIONS", () => {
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
    for (const stage of ["PLAN", "R3"] as const) {
      const repository = createRepository();
      const state = tempDir("order-f02-mandatory-" + stage + "-");
      const binary = addStageCompletionRationale(
        createFakeOpenCode("stage-durable-history"),
      );
      // Seed only the upstream predecessors; neither tested stage is conformed
      // or signed off by the fixture. The actual Start produces the request.
      const output = runScenario<{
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

  // The provider is controlled here: the fixture supplies the independent
  // review verdict, while real R3 Start, proposal adoption, linked continuation,
  // exact conformance and sign-off admission establish the product effects.
  // Live semantic judgment of the same plans remains T10 qualification.
  const f02Review = (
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
    const repository = createRepository();
    const state = tempDir("order-f02-review-");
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
    const output = runScenario<{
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
    ])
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

  it("U2-P01-FEEDBACK-SETTLEMENT", () => {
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
    const output = runScenario<{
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

  it("CL-T03 real R2 provider question, human answer and confirmed source return", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-cl-t03-provider-");
    const binary = createFakeOpenCodeWithOutputs([
      JSON.stringify([{ tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION",
        question: "Which Work request wording and observable outcome should govern?" }]),
      JSON.stringify([{ tag: "AGENT_MESSAGE_FINAL",
        text: "Proposed exact Work request wording: a LOCAL requirement with an observable outcome.",
        evidence: [] }]),
    ], "cl-t03-r2");
    const settled = WorkItemSchema.parse(runScenario<unknown>(
      "r2-clarification-provider", [repository, state, binary],
    ));
    expect(settled.stage).toBe("R1");
    expect(settled.status).toBe("ACTIVE");
  });

  it("U2-P01-FEEDBACK-PROMPT", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-decision-history-");
    const binary = addStageCompletionRationale(
      createFakeOpenCode("stage-durable-history"),
    );
    const output = runScenario<{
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

  it("U2-DEC06-READINESS-APPROVAL-SIGNOFF", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-one-time-signoff-");
    const output = runScenario<{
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

  it("R02 admits sign-off with exact committed rematerialized artifact identities", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-committed-signoff-");
    const output = runScenario<{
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

  it("R02 binds criterion verification to exact current PLAN and R3 authority", () => {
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
    const attempt = (label: string, plan: string): Attempt => {
      const repository = createRepository();
      const state = tempDir(`order-daemon-criterion-${label}-`);
      try {
        const out = runScenario<{
          ok: boolean; taskCount: number; refs: string[]; gates: string[];
          conformedPlanRole: string; committedPlanRole: string;
        }>("criterion", [repository, state, plan]);
        return out;
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    };

    const accepted = attempt("governed", governed);
    expect(accepted, JSON.stringify(accepted)).toMatchObject({
      ok: true, taskCount: 1, refs: [criterion], gates: ["test"],
      conformedPlanRole: "PLAN", committedPlanRole: "PLAN",
    });
    const sharedOutcome = attempt("shared", shared);
    expect(sharedOutcome, JSON.stringify(sharedOutcome)).toMatchObject({ ok: true, taskCount: 2 });
    expect(sharedOutcome.refs).toEqual([criterion, criterion]);
    const badCriterion = attempt("criterion", unresolvedCriterion);
    expect(badCriterion.ok).toBe(false);
    expect(badCriterion.message ?? "").toContain("unresolved AuthorityRef");
    const badGate = attempt("gate", unresolvedGate);
    expect(badGate.ok).toBe(false);
    expect(badGate.message ?? "").toContain("unresolved gate");
  });

  it("rejects sign-off when material authority changes after R3", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signoff-stale-");
    const output = runScenario<{ rejected: boolean; message: string }>(
      "stale-signoff", [repository, state, "material"])

    expect(output.rejected).toBe(true);
    expect(output.message).toContain(
      "current R3 conformance is missing or stale",
    );
  });

  it("does not stale an Approval for newly reachable but non-material authority", () => {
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
    const output = runScenario<{ fresh: boolean; changedOwners: string[] }>(
      "approval-freshness", [repository, state, "new-reachable"]);

    expect(output).toEqual({ fresh: true, changedOwners: [] });
  });

  it("U2-C07.01 exact Approval tasks isolate current membership from unreadable history", () => {
    const repository = createRepository();
    const state = tempDir("order-exact-approval-tasks-");
    const output = runScenario<{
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

  it("stales an Approval when material P1 authority changes post-signoff", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-material-authority-stale-");
    const output = runScenario<{ fresh: boolean; changedOwners: string[] }>(
      "approval-freshness", [repository, state, "material"]);

    // SD-03F: return through the earliest actual dependent stage of the
    // existing conformance lineage. AGENTS.md is materialized by R1's p1/p2
    // context, so the changed P1 material stales the R1 conformance first;
    // the owning return is R1, not the changed artifact's p1 layer label.
    expect(output.fresh).toBe(false);
    expect(output.changedOwners).toEqual(["R1"]);
  });

  it("does not let a running execution Run overwrite an observed source-drift return", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-running-source-drift-");
    const binary = createFakeOpenCode("noop-delay");
    const providerStarted = join(binary, "..", "provider-started");
    const providerRelease = join(binary, "..", "provider-release");

    const output = runScenario<{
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

  it("fails closed on an ordinary execution Run whose context hash no longer matches", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-ordinary-context-hash-");
    const output = runScenario<{
      error: string | null; expected: string; replayed: string;
    }>("context-hash", [repository, state]);
    expect(output.error).toMatch(/context hash mismatch/);
    expect(output.replayed).toBe(output.expected);
  });

  it("preserves V3 range identity and rejects a mismatched retained lifecycle owner", () => {
    const output = runScenario<{ retained: boolean; current: boolean; refused: boolean }>(
      "v3-range", []);;
    expect(output).toEqual({ retained: true, current: true, refused: true });
  });

  it("rejects an incomplete signed baseline concern expansion even when one member matches", () => {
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
    const output = runScenario<{ selected: string[]; error: string | null }>(
      "concern-pattern", [repository, state]);
    expect(output.selected).toEqual(["docs/concern/a.md", "docs/concern/b.md"]);
    expect(output.error).toContain(
      "signed pattern member absent or ambiguous: docs/concern/b.md",
    );
  });

  it("U2-P06-SIGNED-CONTEXT", () => {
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
    const output = runScenario<readonly {
      own: boolean; sibling: boolean; common: boolean;
      closure: number; stable: boolean; v4: boolean;
    }[]>("signed-context", [repository, state, plan]);;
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

  it("narrows retained Order authority by baseline-resolved ranges in execution context", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-order-ranges-");
    const output = runScenario<{
      retained: number; selected: number; reprojected: boolean; layers: string[];
    }>("order-ranges", [repository, state]);
    expect(output.retained).toBeGreaterThan(0);
    expect(output.selected).toBe(output.retained);
    expect(output.reprojected).toBe(true);
    expect(output.layers).toContain("p1");
  });

  // December 6 readiness/approval stage-turn fixture. Upstream ArtifactRefs are
  // adopted with exact bytes/hash, the run is admitted through
  // coord.startStageRun and drained through runtime.stageTurnTasks, and a
  // controlled provider completion batch is emitted through the canonical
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

  const readinessApprovalTurn = (
    config: ReadinessApprovalTurnConfig,
  ): ReadinessApprovalTurnOutput => {
    const repository = createRepository();
    const state = tempDir(config.statePrefix);
    const binary = patchReadinessProvider(
      createFakeOpenCodeWithOutputs(["[]"], "fix"),
    );

    return runScenario<ReadinessApprovalTurnOutput>(
      "readiness-approval", [repository, state, binary, JSON.stringify(config)])
  };

  const readinessValidPlan = fixturePlan +
    "\nReadiness approval valid PLAN variant (no future R3 material).\n";
  const readinessDefectivePlan = fixturePlan.replace(
    '"gateIds":["test"]', '"gateIds":["unresolved-readiness-gate"]',
  ) + "\nReadiness approval defective PLAN variant.\n";

  it("U2-DEC06-READINESS-APPROVAL-PLAN", () => {
    const valid = readinessApprovalTurn({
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

    const defective = readinessApprovalTurn({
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

    const operational = readinessApprovalTurn({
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

  it("U2-DEC06-READINESS-APPROVAL-R3", () => {
    const defectiveOutput = readinessApprovalTurn({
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

    const upstreamDefect = readinessApprovalTurn({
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
    const captured = readinessApprovalTurn({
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

    const foreign = readinessApprovalTurn({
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
