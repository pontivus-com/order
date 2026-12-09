/**
 * Bun-only scenario child for nested QA assessment evidence proofs. Every value
 * printed as JSON is a canonical fact or id read back from production storage;
 * no database, runtime, provider or server object crosses this process boundary.
 * The signed fixture is produced by the released daemon-fixtures.ts owner, never
 * by a copied seed program. Invalid nested references, unreadable evidence and
 * digest failures are produced by real production readers on mutated files.
 */
import { unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import {
  evidenceRefsInPayload,
  type EvidenceRef,
  EvidenceRefSchema,
  type ExecutionTask,
  type QaFindingAssessment,
  type RunEventPayload,
  RunEventPayloadSchema,
  Sha256Schema,
  CandidateReviewEventIdSchema,
} from "../src/core/contracts.ts";
import { approvalContext } from "../src/daemon/approval-authority.ts";
import { currentFileArtifact } from "../src/daemon/authority.ts";
import {
  getWorkItem,
  listExecutionTasks,
} from "../src/daemon/coordinator.ts";
import { createExecutionRun } from "../src/daemon/execution.ts";
import { listRunEvents } from "../src/daemon/run.ts";
import {
  persistProviderEvents,
  readEvidenceRef,
  readReferencedEvidence,
  readRequiredTextEvidence,
  renderRequiredEventEvidence,
  writeRunEvidence,
} from "../src/daemon/run-evidence.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { statePaths } from "../src/shell/runtime.ts";
import {
  openOrderDatabase,
  setExecutionTaskState,
} from "../src/shell/sqlite.ts";
import {
  conformStage,
  prepareSignoffFixture,
  signOffFixture,
} from "./daemon-fixtures.ts";

type ScenarioArgs = readonly string[];
const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
const refuses = (action: () => unknown): boolean => {
  try {
    action();
    return false;
  } catch {
    return true;
  }
};
const errorDetail = (action: () => unknown): string => {
  try {
    action();
    return "";
  } catch (error) {
    return messageOf(error);
  }
};

const MODEL = { providerID: "opencode", id: "glm-5.3-flash-free" } as const;
const STAGES = ["R1", "R2", "DESIGN", "PLAN", "R3"] as const;
const STAGE_PATHS = {
  R1: "docs/r1.md",
  R2: "docs/r2.md",
  DESIGN: "docs/design.md",
  PLAN: "docs/plan.md",
  R3: "docs/r3.md",
} as const;
const STAGE_LAYERS = {
  R1: "P1",
  R2: "P3",
  DESIGN: "P6",
  PLAN: "P7",
  R3: "P7",
} as const;

const NestedQaEvidenceSchema = z.strictObject({
  badRejected: z.boolean(),
  missingRejected: z.boolean(),
  unchanged: z.boolean(),
  read: z.string(),
  refs: z.array(EvidenceRefSchema),
  evidence: EvidenceRefSchema,
  unsupportedRejected: z.boolean(),
  malformedRejected: z.boolean(),
  nestedRendered: z.boolean(),
  hashFailure: z.string(),
  missingFailure: z.string(),
});
export type NestedQaEvidenceOutput = z.infer<typeof NestedQaEvidenceSchema>;

const nestedReviewEvidenceScenario = async (args: ScenarioArgs): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
  const database = openOrderDatabase(stateRoot);
  try {
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, {
      version: 4,
      model: MODEL,
      repositoryRoots: [repositoryRoot],
      referenceRoots: [],
    });
    const prepared = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
    for (const stage of STAGES) {
      const artifact = await currentFileArtifact(
        runtime,
        prepared,
        STAGE_PATHS[stage],
        stage,
        STAGE_LAYERS[stage],
      );
      await conformStage(runtime, prepared.id, stage, artifact);
    }
    const approval = await signOffFixture(runtime, prepared.id, "human");

    const tasks = await listExecutionTasks(runtime, prepared.id);
    const task = tasks[0];
    if (task === undefined) throw new TypeError("fixture has no execution task");
    const running: ExecutionTask = { ...task, state: "RUNNING" };
    setExecutionTaskState(database, task.id, "RUNNING");
    const context = await approvalContext(runtime, approval, running, "BUILDER");
    const run = createExecutionRun(
      runtime,
      getWorkItem(runtime, prepared.id),
      running,
      approval,
      "BUILDER",
      null,
      context.contextHash,
    );

    const findingId = CandidateReviewEventIdSchema.parse(
      "review_00000000-0000-4000-8000-000000000001",
    );
    const evidence = writeRunEvidence(
      runtime,
      run.id,
      "qa/assessment.txt",
      new TextEncoder().encode("independent evidence"),
      "text/plain",
    );
    const assessment: QaFindingAssessment = {
      findingId,
      verdict: "SATISFIED",
      rationale: "verified",
      evidence: [evidence],
    };
    const review: RunEventPayload = RunEventPayloadSchema.parse({
      tag: "REVIEW_PASSED",
      minimumChange: "MINIMUM_SUFFICIENT",
      minimumChangeSummary: null,
      evidence: [],
      qaAssessments: [assessment],
    });
    const bad: RunEventPayload = RunEventPayloadSchema.parse({
      ...review,
      qaAssessments: [
        {
          ...assessment,
          evidence: [
            { ...evidence, sha256: Sha256Schema.parse("sha256:" + "0".repeat(64)) },
          ],
        },
      ],
    });
    const missing: RunEventPayload = RunEventPayloadSchema.parse({
      ...review,
      qaAssessments: [
        { ...assessment, evidence: [{ ...evidence, relativePath: "qa/missing.txt" }] },
      ],
    });
    const first: RunEventPayload = RunEventPayloadSchema.parse({
      tag: "OBSERVATION_RECORDED",
      title: "before invalid reference",
      detail: "must not be persisted",
      evidence: [],
    });

    const before = listRunEvents(runtime, run.id).length;
    const badRejected = refuses(() => persistProviderEvents(runtime, run, [first, bad]));
    const missingRejected = refuses(() =>
      persistProviderEvents(runtime, run, [first, missing]),
    );
    const unchanged = listRunEvents(runtime, run.id).length === before;
    persistProviderEvents(runtime, run, [review]);
    const read = new TextDecoder().decode(
      readReferencedEvidence(runtime, run.id, "qa/assessment.txt"),
    );
    const stored = listRunEvents(runtime, run.id).find(
      (event) => event.event.tag === "REVIEW_PASSED",
    );
    if (stored === undefined) throw new TypeError("persisted QA review was not found");
    const rendered = renderRequiredEventEvidence(runtime, [stored, stored]);
    const binary = writeRunEvidence(
      runtime,
      run.id,
      "qa/binary.bin",
      new Uint8Array([255]),
      "application/octet-stream",
    );
    const malformed = writeRunEvidence(
      runtime,
      run.id,
      "qa/malformed.txt",
      new Uint8Array([255]),
      "text/plain",
    );
    const unsupportedRejected = refuses(() =>
      readRequiredTextEvidence(runtime, run.id, binary),
    );
    const malformedRejected = refuses(() =>
      readRequiredTextEvidence(runtime, run.id, malformed),
    );
    const nestedRendered =
      rendered.includes(stored.id) &&
      rendered.includes(evidence.sha256) &&
      rendered.split("independent evidence").length === 2;

    const evidencePath = join(
      statePaths(runtime.stateRoot).evidence,
      run.id,
      "qa/assessment.txt",
    );
    writeFileSync(evidencePath, "corrupted");
    const hashFailure = errorDetail(() =>
      readEvidenceRef(runtime, run.id, evidence),
    );
    unlinkSync(evidencePath);
    const missingFailure = errorDetail(() =>
      readEvidenceRef(runtime, run.id, evidence),
    );

    const output = NestedQaEvidenceSchema.parse({
      badRejected,
      missingRejected,
      unchanged,
      read,
      refs: evidenceRefsInPayload(review),
      evidence,
      unsupportedRejected,
      malformedRejected,
      nestedRendered,
      hashFailure,
      missingFailure,
    });
    process.stdout.write(JSON.stringify(output) + "\n");
  } finally {
    database.close();
  }
};

/* ------------------------------------------------------------------------- *
 * Scenario dispatch. The name is a finite literal set, never free-form code.
 * ------------------------------------------------------------------------- */
const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "nested-review-evidence":
      return nestedReviewEvidenceScenario(args);
    default:
      throw new TypeError(`unknown daemon native QA scenario: ${String(name)}`);
  }
};

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
