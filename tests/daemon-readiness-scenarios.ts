import { loadValidatedProjectManifest } from "../src/shell/project.ts";
import { serveScenarios } from "./daemon-fixtures.ts";
/**
 * Bun-only scenario child for the daemon installer-readiness and signed-closure
 * proofs. Bun.serve/Response, bun:sqlite handles and CoordinatorRuntime values
 * stay in this process; only canonical facts and ids are printed as JSON. The
 * Node-hosted parent owns temp setup, case identities and every assertion.
 * Signed fixtures come from the released daemon-fixtures.ts owner, never from
 * a copied seed program.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import {
  AgentInstructionsConfigV3Schema,
  AuthorityLayerSchema,
  ExecutionTaskIdSchema,
  ProjectIdSchema,
  ProjectWorkflowSettingsSchema,
  RepositoryPathSchema,
  WorkItemIdSchema,
  type ArtifactRef,
  type OpenCodeModelRef,
  type WorkItemSchemaId,
} from "../src/core/contracts.ts";
import { type PreSignoffStage } from "../src/core/governance.ts";
import {
  stageTemplateForSchema,
  workItemDocumentPath,
} from "../src/core/work-item-source.ts";
import {
  computeSignoffPackage,
  dependencyClosure,
  observeSignoffPackageArtifacts,
} from "../src/daemon/approval-authority.ts";
import { currentFileArtifact, getWorkItem } from "../src/daemon/authority.ts";
import {
  createCoordinatorRuntime,
  createWorkItem,
  getWorkItemSource,
  getRun,
  getWorkItem as coordinatorGetWorkItem,
  listExecutionTasks,
  listRunEvents,
  observeApprovalArtifacts,
  observeApprovalHistory,
  observeCurrentApproval,
  saveSource,
  setArchived,
  startStageRun,
  updateTitle,
} from "../src/daemon/coordinator.ts";
import { agentInstructionsModelReadiness, disconnectRepository } from "../src/daemon/settings.ts";
import { classifyHttpFailure, resolveDaemonBind } from "../src/daemon/server.ts";
import {
  connectedRepositoryStates,
  projectProductiveBlockers,
  requireAvailableProjectModel,
  requireStageRunReadiness,
} from "../src/daemon/settings-readiness.ts";
import { stagePrompt } from "../src/daemon/stage-prompt.ts";
import { appendRunEvent, insertRun, nextAttempt } from "../src/daemon/run.ts";
import { createCoordinatorRuntimeOwner, type CoordinatorRuntime } from "../src/daemon/runtime.ts";
import { runCli } from "../src/cli.ts";
import {
  readAgentInstructionsState,
  writeAgentInstructionsExpected,
} from "../src/shell/agent-instructions-config.ts";
import { buildOrderConfig, readOrderConfigState, writeOrderConfig } from "../src/shell/config.ts";
import { loadOrCreateDaemonToken, newRunEventId, newRunId, sha256Text } from "../src/shell/runtime.ts";
import { resolveHeadCommit } from "../src/shell/repository.ts";
import {
  openOrderDatabase,
  promoteIdeaToR1,
  updateWorkItemLifecycle,
} from "../src/shell/sqlite.ts";
import {
  requireFreshInstallerReadiness,
  reportEstablishedInstallerReadiness,
} from "../src/shell/setup.ts";
import {
  conformStage,
  prepareSignoffFixture,
  signOffFixture,
  writeProjectScopedFixtureState,
} from "./daemon-fixtures.ts";
import {
  buildProductiveBOrderConfig,
  buildProjectScopedFixtures,
  FIXTURE_MODEL_UNAVAILABLE,
  FIXTURE_PROJECT_A_ID,
  FIXTURE_PROJECT_B_ID,
} from "./daemon-support.ts";

const requireArg = (args: readonly string[], index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`scenario argument ${index} is required`);
  return value;
};
const failureOf = async (operation: () => Promise<unknown>): Promise<string | null> => {
  try {
    await operation();
    return null;
  } catch (error) {
    return String(error);
  }
};

/** Historical v4 global-model preimage: read-only migration evidence only. It
 *  is never a productive v5/v3 value or a global fallback. */
const LEGACY_V4_GLOBAL_MODEL = { providerID: "opencode", id: "glm-5.3-flash-free" } as const;
const shellModel: OpenCodeModelRef = { ...LEGACY_V4_GLOBAL_MODEL };
const FIXTURE_PROJECT_ID = ProjectIdSchema.parse("fixture");

/** One exact v3 Project row; no global model or referenceRoots. */
const projectRow = (
  projectId: typeof FIXTURE_PROJECT_ID,
  repositoryRoot: string,
  model: OpenCodeModelRef,
) =>
  ProjectWorkflowSettingsSchema.parse({
    projectId,
    repositoryRoot,
    defaultModel: model,
    assignmentOverrides: [],
    assignmentModels: [],
    promptOverrides: [],
    skillOverrides: [],
  });

/** Strict v5 config + saved v3 Project row behind the runtime's historical
 *  config type projection; the document itself has no global model/reference. */
const runtimeFor = (
  database: Parameters<typeof createCoordinatorRuntime>[0],
  stateRoot: string,
  roots: readonly string[],
  model: OpenCodeModelRef | null = shellModel,
): CoordinatorRuntime => {
  const root = roots[0];
  if (root === undefined) throw new TypeError("readiness runtime requires one canonical root");
  const config = buildOrderConfig(roots, [
    { projectId: FIXTURE_PROJECT_ID, repositoryRoot: root, referenceRoots: [] },
  ]);
  writeOrderConfig(stateRoot, config);
  if (model !== null) {
    const current = readAgentInstructionsState(stateRoot);
    const configuration = AgentInstructionsConfigV3Schema.parse({
      ...current.configuration,
      projectSettings: [projectRow(FIXTURE_PROJECT_ID, root, model)],
    });
    if (writeAgentInstructionsExpected(stateRoot, current.sha256, configuration) === null)
      throw new TypeError("readiness Project row could not be adopted");
  }
  return createCoordinatorRuntime(
    database,
    stateRoot,
    process.env,
    config as unknown as Parameters<typeof createCoordinatorRuntime>[3],
  );
};

const LEGACY_STAGE_PATHS: Readonly<Record<PreSignoffStage, string>> = Object.freeze({
  R1: "docs/r1.md",
  R2: "docs/r2.md",
  DESIGN: "docs/design.md",
  PLAN: "docs/plan.md",
  R3: "docs/r3.md",
});
const STAGE_AUTHORITY: Readonly<Record<PreSignoffStage, "P1" | "P3" | "P6" | "P7">> = Object.freeze({
  R1: "P1",
  R2: "P3",
  DESIGN: "P6",
  PLAN: "P7",
  R3: "P7",
});
const SIGNED_STAGES: readonly PreSignoffStage[] = ["R1", "R2", "DESIGN", "PLAN", "R3"];

/** Real source artifacts, Git baseline and conformed pre-signoff stages. */
const conformedFixture = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  schemaId: WorkItemSchemaId = "change-v1",
  planMarkdown: string | null = null,
): Promise<{
  work: ReturnType<typeof getWorkItem>;
  outputs: Readonly<Record<PreSignoffStage, ArtifactRef>>;
}> => {
  const work = await prepareSignoffFixture(runtime, repositoryRoot, schemaId, planMarkdown);
  const outputs: Partial<Record<PreSignoffStage, ArtifactRef>> = {};
  for (const stage of SIGNED_STAGES) {
    const artifact = await currentFileArtifact(
      runtime,
      work,
      RepositoryPathSchema.parse(LEGACY_STAGE_PATHS[stage]),
      stage,
      AuthorityLayerSchema.parse(STAGE_AUTHORITY[stage]),
    );
    outputs[stage] = artifact;
    await conformStage(runtime, work.id, stage, artifact);
  }
  const complete = outputs as Record<PreSignoffStage, ArtifactRef>;
  return { work, outputs: complete };
};

const ReadinessHttpOutputSchema = z.object({
  failures: z.array(z.string().nullable()),
  authenticated: z.boolean(),
  report: z.string(),
  leaked: z.boolean(),
});
export type ReadinessHttpOutput = z.infer<typeof ReadinessHttpOutputSchema>;

/** Real authenticated loopback HTTP probes: exact path, Bearer credential,
 * status variants, redirect refusal and remote-host bind refusal. */
const readinessHttp = async (args: readonly string[]): Promise<void> => {
  const state = requireArg(args, 0);
  const token = loadOrCreateDaemonToken(state);
  const repositoryRoot = requireArg(args, 1);
  const manifest = await loadValidatedProjectManifest(repositoryRoot);
  const selected = { repositoryRoot, manifest };
  const projects = [{ projectId: manifest.projectId, repositoryRoot, ready: true, blockers: [] }];
  let body: { ready: boolean; blockers: string[]; secret?: string } = { ready: true, blockers: [] };
  let status = 200;
  let redirected = false;
  let authenticated = true;
  const server: Bun.Server<unknown> = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request): Response {
      authenticated &&=
        request.method === "GET" &&
        new URL(request.url).pathname === "/api/settings/readiness" &&
        request.headers.get("authorization") === `Bearer ${token}`;
      if (redirected) {
        return Response.redirect(`http://127.0.0.1:${server.port}/unexpected`);
      }
      return Response.json({ ...body, projects }, { status });
    },
  });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PONTIVUS_ORDER_STATE_ROOT: state,
    PONTIVUS_ORDER_BIND: `127.0.0.1:${server.port}`,
  };
  const failures: (string | null)[] = [];
  const reject = async (environment: NodeJS.ProcessEnv = env): Promise<void> => {
    try {
      await requireFreshInstallerReadiness(environment, selected);
      failures.push(null);
    } catch (error) {
      failures.push(String(error));
    }
  };
  try {
    await requireFreshInstallerReadiness(env, selected);
    body = { ready: false, blockers: ["OPENCODE_ACCOUNT_REQUIRED"] };
    await reject();
    body = { ready: true, blockers: ["MODEL_INVALID"] };
    await reject();
    body = { ready: true, blockers: [], secret: token };
    await reject();
    status = 503;
    await reject();
    status = 200;
    redirected = true;
    await reject();
    redirected = false;
    await reject({ ...env, PONTIVUS_ORDER_BIND: "example.com:7347" });
    await reject({ ...env, PONTIVUS_ORDER_BIND: "127.0.0.1:7347/extra" });
    let report = "";
    await reportEstablishedInstallerReadiness(env, (line) => {
      report += line;
    });
    console.log(
      JSON.stringify({
        failures,
        authenticated,
        report,
        leaked: JSON.stringify(failures).includes(token) || report.includes(token),
      }),
    );
  } finally {
    server.stop(true);
  }
};

const ProspectiveClosureOutputSchema = z.object({
  ids: z.array(z.string()),
  expected: z.array(z.string()),
  hasPlan: z.boolean(),
  same: z.boolean(),
  mismatch: z.boolean(),
  observational: z.boolean(),
  unavailableAfterApproval: z.boolean(),
  signedReadObservational: z.boolean(),
});
export type ProspectiveClosureOutput = z.infer<typeof ProspectiveClosureOutputSchema>;

/** Observation of the exact prospective conformed closure before any Approval
 * exists, followed by the refusal after signing. */
const prospectiveClosure = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  const runtime = runtimeFor(database, state, [repository]);
  try {
    const { work, outputs } = await conformedFixture(runtime, repository);
    const changes = (): number => {
      const row = database.query("SELECT total_changes() AS n").get() as { n: number };
      return row.n;
    };
    const before = changes();
    const prospective = await computeSignoffPackage(runtime, work.id);
    const members = await observeSignoffPackageArtifacts(runtime, work.id, prospective.packageHash);
    const again = await observeSignoffPackageArtifacts(runtime, work.id, prospective.packageHash);
    let mismatch = false;
    try {
      await observeSignoffPackageArtifacts(runtime, work.id, sha256Text("other package"));
    } catch (error) {
      mismatch = String(error).includes("identity changed");
    }
    const proof = {
      ids: members.map((member) => member.id).sort(),
      expected: [...new Set([outputs.R3.id, ...dependencyClosure(runtime, outputs.R3.id)])].sort(),
      hasPlan: members.some((member) => member.id === outputs.PLAN.id),
      same: JSON.stringify(members) === JSON.stringify(again),
      mismatch,
      observational: before === changes(),
    };
    await signOffFixture(runtime, work.id, "human");
    const beforeSignedRead = changes();
    let unavailableAfterApproval = false;
    try {
      await observeSignoffPackageArtifacts(runtime, work.id, prospective.packageHash);
    } catch {
      unavailableAfterApproval = true;
    }
    console.log(
      JSON.stringify({
        ...proof,
        unavailableAfterApproval,
        signedReadObservational: beforeSignedRead === changes(),
      }),
    );
  } finally {
    database.close();
  }
};

const ApprovalObservationOutputSchema = z.object({
  current: z.string().nullable(),
  approval: z.string(),
  history: z.array(z.string()),
  roots: z.boolean(),
  returned: z.string().nullable(),
  missing: z.boolean(),
  final: z.string().nullable(),
  terminal: z.string().nullable(),
  retainedHistory: z.array(z.string()),
  ambiguous: z.boolean(),
});
export type ApprovalObservationOutput = z.infer<typeof ApprovalObservationOutputSchema>;

/** Exact Approval identity, immutable membership and terminal task aggregate. */
const approvalObservation = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  const runtime = runtimeFor(database, state, [repository]);
  try {
    const { work } = await conformedFixture(runtime, repository);
    const approval = await signOffFixture(runtime, work.id, "human");
    const current = await observeCurrentApproval(runtime, work.id);
    const history = observeApprovalHistory(runtime, work.id);
    const members = await observeApprovalArtifacts(runtime, work.id, approval.id);
    const [task] = await listExecutionTasks(runtime, work.id);
    if (task === undefined) throw new TypeError("signed readiness task missing");
    const timestamp = "2026-11-13T09:02:00.000Z";
    const terminalRun = (): void => {
      const run = insertRun(runtime, {
        id: newRunId(),
        workItemId: work.id,
        executionTaskId: task.id,
        stage: "EXECUTION",
        role: "BUILDER",
        mode: "UNATTENDED",
        triggerEventId: null,
        status: "COMPLETED",
        attempt: nextAttempt(runtime, work.id, "EXECUTION", task.id),
        baselineCommit: approval.baselineCommit,
        contextHash: sha256Text("terminal-r1"),
        providerSessionId: null,
        terminalClassification: "ALREADY_SATISFIED",
        startedAt: timestamp,
        endedAt: timestamp,
      });
      appendRunEvent(runtime, run.id, {
        tag: "TASK_ALREADY_SATISFIED",
        summary: "signed task is already satisfied at the baseline",
      });
    };
    updateWorkItemLifecycle(database, work.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
    const returned = await observeCurrentApproval(runtime, work.id);
    updateWorkItemLifecycle(database, work.id, {
      stage: "COMPLETE",
      status: "COMPLETE",
      outcome: "ALREADY_SATISFIED",
    });
    let missing = false;
    try {
      await observeCurrentApproval(runtime, work.id);
    } catch {
      missing = true;
    }
    database
      .query("UPDATE executionTasks SET state = 'ALREADY_SATISFIED' WHERE approvalId = ?1")
      .run(approval.id);
    terminalRun();
    const terminal = await observeCurrentApproval(runtime, work.id);
    const final = await observeCurrentApproval(runtime, work.id);
    const retainedHistory = observeApprovalHistory(runtime, work.id).map((value) => value.id);
    terminalRun();
    let ambiguous = false;
    try {
      await observeCurrentApproval(runtime, work.id);
    } catch {
      ambiguous = true;
    }
    console.log(
      JSON.stringify({
        current: current?.id ?? null,
        approval: approval.id,
        history: history.map((value) => value.id),
        roots:
          members.some((value) => value.id === approval.planArtifactRefId) &&
          members.some((value) => value.id === approval.r3ArtifactRefId),
        returned: returned?.id ?? null,
        missing,
        final: final?.id ?? null,
        terminal: terminal?.id ?? null,
        retainedHistory,
        ambiguous,
      }),
    );
  } finally {
    database.close();
  }
};

const StageSourceDriftOutputSchema = z.object({
  run: z.object({ status: z.string(), classification: z.string().nullable() }),
  workItem: z.object({ stage: z.string(), status: z.string() }),
  completed: z.number(),
  conformanceFailed: z.boolean(),
});
export type StageSourceDriftOutput = z.infer<typeof StageSourceDriftOutputSchema>;

/** A real provider turn whose WorkItem source drifts before completion settles
 * the stage back to R1. */
const stageSourceDrift = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const database = openOrderDatabase(state);
  const runtime = runtimeFor(database, state, [repository]);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v2",
      title: "stage source drift",
      concernIds: ["shell"],
    });
    promoteIdeaToR1(database, created.id);
    const work = coordinatorGetWorkItem(runtime, created.id);
    const outputPath = workItemDocumentPath("docs/order/work-items", work.id, "R1");
    const markdown = stageTemplateForSchema(work.schemaId, "R1");
    if (markdown === null) throw new TypeError("R1 fixture template missing");
    writeFileSync(`${repository}/${outputPath}`, markdown);
    const artifact = await currentFileArtifact(runtime, work, outputPath, "R1", null);
    const providerDir = dirname(binary);
    writeFileSync(join(providerDir, "binding-id"), artifact.id);
    // The control plane admits a non-IDEA Start only as recovery of an exact
    // settled terminal predecessor. The predecessor also publishes the R1
    // completion artifact the productive turn must bind; without it the
    // provider completion has no offered identity and cannot conform.
    const contextHash = sha256Text("prior-stage-source-drift");
    const timestamp = "2026-11-13T09:10:00.000Z";
    const predecessor = insertRun(runtime, {
      id: newRunId(),
      workItemId: work.id,
      executionTaskId: null,
      stage: "R1",
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "FAILED",
      attempt: 1,
      baselineCommit: await resolveHeadCommit(repository),
      contextHash,
      providerSessionId: null,
      terminalClassification: "PROVIDER_FAILURE",
      startedAt: timestamp,
      endedAt: timestamp,
    });
    const entryEventId = newRunEventId();
    appendRunEvent(
      runtime,
      predecessor.id,
      {
        tag: "STAGE_STARTED",
        stage: "R1",
        mode: "INTERACTIVE",
        contextHash,
        entryEventId,
        initialEntry: true,
      },
      entryEventId,
    );
    appendRunEvent(runtime, predecessor.id, {
      tag: "STAGE_COMPLETED",
      completion: { stage: "R1", outcome: "CONFIRMED" },
      artifactRefIds: [artifact.id],
    });
    const run = await startStageRun(runtime, created.id, {
      mode: "INTERACTIVE",
      expectedTerminalRunId: predecessor.id,
    });
    const providerStarted = join(providerDir, "provider-started");
    const providerRelease = join(providerDir, "provider-release");
    // Provider admission includes an exact plugin-readiness window; wait for
    // the productive turn to reach the provider before injecting source drift.
    for (let attempt = 0; attempt < 4000 && !existsSync(providerStarted); attempt++) {
      await Bun.sleep(10);
    }
    if (!existsSync(providerStarted)) throw new TypeError("stage provider did not start");
    appendFileSync(`${repository}/${work.sourcePath}`, "\nsource drift during turn\n");
    // Settle the drifted source projection so the productive turn observes the
    // new source identity and returns to its owning R1 stage at conformance.
    const driftedSha256 = sha256Text(readFileSync(`${repository}/${work.sourcePath}`, "utf8"));
    database
      .query("UPDATE workItemSources SET sourceSha256=?2 WHERE workItemId=?1")
      .run(created.id, driftedSha256);
    writeFileSync(providerRelease, "release");
    await Promise.all([...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)));
    const finalRun = getRun(runtime, run.id);
    const events = listRunEvents(runtime, run.id);
    const finalWorkItem = coordinatorGetWorkItem(runtime, created.id);
    console.log(
      JSON.stringify({
        run: { status: finalRun.status, classification: finalRun.terminalClassification },
        workItem: { stage: finalWorkItem.stage, status: finalWorkItem.status },
        completed: events.filter((event) => event.event.tag === "STAGE_COMPLETED").length,
        conformanceFailed: events.some((event) => event.event.tag === "CONFORMANCE_FAILED"),
      }),
    );
  } finally {
    database.close();
  }
};

const ArtifactProjectionSchema = z
  .object({ repositoryPath: z.string(), id: z.string().optional() })
  .passthrough();
const SignedCriterionOutputSchema = z.object({
  length: z.number(),
  exact: ArtifactProjectionSchema,
  member: ArtifactProjectionSchema.nullable(),
  absent: z.string().nullable(),
  unsigned: z.string().nullable(),
  noWrites: z.boolean(),
  historical: z.array(ArtifactProjectionSchema),
  historicalNoWrites: z.boolean(),
  sameFull: z.boolean(),
});
export type SignedCriterionOutput = z.infer<typeof SignedCriterionOutputSchema>;

/** Exact signed task criterion observation before and after live authority
 * drift, with no writes during any observation. */
const signedCriterion = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const ref = requireArg(args, 2);
  const plan = requireArg(args, 3);
  const database = openOrderDatabase(state);
  const runtime = runtimeFor(database, state, [repository]);
  try {
    const { work } = await conformedFixture(runtime, repository, "change-v1", plan);
    const approval = await signOffFixture(runtime, work.id, "human");
    const tasks = await listExecutionTasks(runtime, work.id);
    const task = tasks[0];
    if (task === undefined) throw new TypeError("signed criterion task missing");
    const changes = (): number => {
      const row = database.query("SELECT total_changes() AS n").get() as { n: number };
      return row.n;
    };
    const before = changes();
    const full = await observeApprovalArtifacts(runtime, work.id, approval.id);
    const exact = await observeApprovalArtifacts(runtime, work.id, approval.id, task.id, ref);
    const exactArtifact = exact[0];
    if (exactArtifact === undefined) throw new TypeError("signed criterion artifact missing");
    const denied = async (id: string, key: string): Promise<string | null> => {
      try {
        await observeApprovalArtifacts(
          runtime,
          work.id,
          approval.id,
          ExecutionTaskIdSchema.parse(id),
          key,
        );
        return null;
      } catch (error) {
        return classifyHttpFailure(error).code;
      }
    };
    const absent = await denied("task_00000000-0000-4000-8000-000000000000", ref);
    const unsigned = await denied(task.id, "GW-DOC-WORK-LIFECYCLE-V1");
    const noWrites = changes() === before;
    updateWorkItemLifecycle(database, work.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
    const manifest = `${repository}/pontivus-order.toml`;
    writeFileSync(
      manifest,
      readFileSync(manifest, "utf8").replace(`${ref} = "AGENTS.md"`, `${ref} = "docs/r2.md"`),
    );
    appendFileSync(`${repository}/AGENTS.md`, "\nlive drift\n");
    const historicalBefore = changes();
    const historical = await observeApprovalArtifacts(
      runtime,
      work.id,
      approval.id,
      task.id,
      ref,
    );
    console.log(
      JSON.stringify({
        length: exact.length,
        exact: exactArtifact,
        member: full.find((value) => value.id === exactArtifact.id) ?? null,
        absent,
        unsigned,
        noWrites,
        historical,
        historicalNoWrites: changes() === historicalBefore,
        sameFull:
          JSON.stringify(await observeApprovalArtifacts(runtime, work.id, approval.id)) ===
          JSON.stringify(full),
      }),
    );
  } finally {
    database.close();
  }
};

const SignedMembershipOutputSchema = z.object({
  missing: z.object({ error: z.string().nullable(), observational: z.boolean() }),
  injected: z.object({ error: z.string().nullable(), observational: z.boolean() }),
  foreign: z.object({ error: z.string().nullable(), observational: z.boolean() }),
  current: z.string().nullable(),
  unchanged: z.boolean(),
  sameMembership: z.boolean(),
  stage: z.string(),
});
export type SignedMembershipOutput = z.infer<typeof SignedMembershipOutputSchema>;

/** Missing, injected and foreign signed closure membership are all rejected
 * without mutating any observation. */
const signedMembership = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  const runtime = runtimeFor(database, state, [repository]);
  try {
    const { work } = await conformedFixture(runtime, repository);
    const approval = await signOffFixture(runtime, work.id, "human");
    const members = await observeApprovalArtifacts(runtime, work.id, approval.id);
    const material = members.find((member) => member.role === "VERIFICATION_MATERIAL");
    if (material === undefined) throw new TypeError("fixture signed verification material missing");
    const edges = database
      .query("SELECT artifactRefId, dependsOnArtifactRefId FROM artifactDependencies WHERE dependsOnArtifactRefId=?1")
      .all(material.id) as { artifactRefId: string; dependsOnArtifactRefId: string }[];
    if (edges.length === 0) throw new TypeError("fixture signed dependency missing");
    const changes = (): number => {
      const row = database.query("SELECT total_changes() AS n").get() as { n: number };
      return row.n;
    };
    const rejection = async (id = work.id): Promise<{ error: string | null; observational: boolean }> => {
      const before = changes();
      let error: string | null = null;
      try {
        await observeApprovalArtifacts(runtime, id, approval.id);
      } catch (failure) {
        error = String(failure);
      }
      return { error, observational: changes() === before };
    };
    database
      .query("DELETE FROM artifactDependencies WHERE dependsOnArtifactRefId=?1")
      .run(material.id);
    const missing = await rejection();
    const { storeArtifactDependency } = await import("../src/shell/sqlite.ts");
    for (const edge of edges) {
      storeArtifactDependency(database, edge.artifactRefId, edge.dependsOnArtifactRefId);
    }
    const extra = await currentFileArtifact(
      runtime,
      coordinatorGetWorkItem(runtime, work.id),
      RepositoryPathSchema.parse("src/target.ts"),
      "GOVERNANCE",
      "P1",
    );
    storeArtifactDependency(database, approval.r3ArtifactRefId, extra.id);
    const injected = await rejection();
    database
      .query("DELETE FROM artifactDependencies WHERE artifactRefId=?1 AND dependsOnArtifactRefId=?2")
      .run(approval.r3ArtifactRefId, extra.id);
    const other = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "other work",
      concernIds: [],
    });
    const foreign = await rejection(other.id);
    updateWorkItemLifecycle(database, work.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
    appendFileSync(`${repository}/AGENTS.md`, "\nchanged working authority\n");
    const before = changes();
    const historical = await observeApprovalArtifacts(runtime, work.id, approval.id);
    const current = await observeCurrentApproval(runtime, work.id);
    const unchanged = changes() === before;
    console.log(
      JSON.stringify({
        missing,
        injected,
        foreign,
        current: current?.id ?? null,
        unchanged,
        sameMembership:
          JSON.stringify(historical.map((member) => member.id).sort()) ===
          JSON.stringify(members.map((member) => member.id).sort()),
        stage: coordinatorGetWorkItem(runtime, work.id).stage,
      }),
    );
  } finally {
    database.close();
  }
};

const ReferenceRootsOutputSchema = z.object({ prompt: z.string() });
export type ReferenceRootsOutput = z.infer<typeof ReferenceRootsOutputSchema>;

/** Configured STAGE reference roots are labelled read-only context. */
const referenceRoots = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const sourceMarkdown = requireArg(args, 1);
  const workId = WorkItemIdSchema.parse("work_11111111-1111-4111-8111-111111111111");
  const sourcePath = `docs/order/work-items/${workId}/work-request.md`;
  const sha256 = `sha256:${"a".repeat(64)}`;
  const prompt = await stagePrompt(
    {
      id: workId,
      projectId: "fixture",
      repositoryRoot: repository,
      title: "reference roots",
      origin: "test",
      schemaId: "change-v1",
      sourcePath,
      sourceSha256: sha256,
      derivedFromWorkItemId: null,
      stage: "R1",
      status: "ACTIVE",
      outcome: null,
      concernIds: [],
      archived: false,
      createdAt: "2026-11-11T04:00:00.000Z",
    },
    "R1",
    {
      source: {
        path: sourcePath,
        sha256,
        metadata: {
          formatVersion: 1,
          id: workId,
          projectId: "fixture",
          concernIds: [],
          schemaId: "change-v1",
        },
        markdown: sourceMarkdown,
        bodyMarkdown: sourceMarkdown.replace(/^---\n[\s\S]*?\n---\n/, ""),
      },
      authority: {
        layers: [],
        inheritedDefaultRuleIds: [],
        overrides: [],
        extensions: [],
        fitnessGateIdsByDefaultRuleId: [],
        fitnessGateIds: [],
        authorityRefs: [],
      },
      artifacts: [],
      p1Paths: [],
      contextHash: sha256,
    },
    [],
    ["/home/test/reference"],
  );
  console.log(JSON.stringify({ prompt }));
};

const ProjectReadinessIsolationSchema = z.object({
  aModel: z.string().nullable(),
  bModel: z.string().nullable(),
  aStageFailure: z.string().nullable(),
  bStageFailure: z.string().nullable(),
  bAdmittedWithoutA: z.boolean(),
  aAbsentFromRegistry: z.boolean(),
  bRoots: z.array(z.string()),
});
export type ProjectReadinessIsolationOutput = z.infer<typeof ProjectReadinessIsolationSchema>;

// The configuration check and the live catalog check are separate admission steps.
const researchFailure = async (
  owner: ReturnType<typeof createCoordinatorRuntimeOwner>,
  work: Awaited<ReturnType<typeof createWorkItem>>,
): Promise<string | null> => {
  await requireStageRunReadiness(owner, work.id);
  const readiness = agentInstructionsModelReadiness(owner, work.projectId, work.repositoryRoot);
  const model = readiness.assignments.find((row) =>
    row.kind === "CHANGE" && row.stage === "R1" && row.role === "STAGE" && !row.qa,
  )?.selectedModel;
  if (!model) throw new Error("missing R1 assignment");
  try {
    await requireAvailableProjectModel(owner.current, model);
    return null;
  } catch (error) {
    if (error instanceof TypeError && "orderCode" in error) return String(error.orderCode);
    throw error;
  }
};

/** S-UAT-04: an unavailable Project A (unavailable selected model, then no
 *  registration at all) must not block an unrelated READY Project B. Both
 *  Projects come from S-06/a's released v5/v3 fixtures and the readiness view
 *  is the released exact-Project three-argument projection. */
const projectReadinessIsolation = async (args: readonly string[]): Promise<void> => {
  const repositoryRootA = requireArg(args, 0);
  const repositoryRootB = requireArg(args, 1);
  const stateRoot = requireArg(args, 2);
  const database = openOrderDatabase(stateRoot);
  try {
    const fixtures = buildProjectScopedFixtures({
      repositoryRootA,
      repositoryRootB,
      defaultModelA: FIXTURE_MODEL_UNAVAILABLE,
      defaultModelB: shellModel,
      assignmentModelA: FIXTURE_MODEL_UNAVAILABLE,
      assignmentModelB: shellModel,
      methodMarkdownA: "# Project A method\n\nA-only unavailable method bytes.\n",
      methodMarkdownB: "# Project B method\n\nB-only productive method bytes.\n",
    });
    writeProjectScopedFixtureState(stateRoot, fixtures);
    const runtime = createCoordinatorRuntime(
      database,
      stateRoot,
      process.env,
      fixtures.orderConfig as unknown as Parameters<typeof createCoordinatorRuntime>[3],
    );
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const workA = await createWorkItem(
      runtime,
      { projectId: FIXTURE_PROJECT_A_ID, schemaId: "change-v1", title: "A unavailable", concernIds: [] },
      [repositoryRootA],
    );
    const workB = await createWorkItem(
      runtime,
      { projectId: FIXTURE_PROJECT_B_ID, schemaId: "change-v1", title: "B productive", concernIds: [] },
      [repositoryRootB],
    );

    const readinessA = agentInstructionsModelReadiness(owner, FIXTURE_PROJECT_A_ID, repositoryRootA);
    const readinessB = agentInstructionsModelReadiness(owner, FIXTURE_PROJECT_B_ID, repositoryRootB);
    promoteIdeaToR1(database, workA.id);
    promoteIdeaToR1(database, workB.id);
    const aStageFailure = await researchFailure(owner, workA);
    const bStageFailure = await researchFailure(owner, workB);

    // A fully unregistered Project is the second S-UAT-04 arm: removing A from
    // the v5 registry changes neither B's saved row nor B's admission.
    const bOnly = buildProductiveBOrderConfig({ repositoryRootB });
    writeOrderConfig(stateRoot, bOnly);
    const afterRuntime = createCoordinatorRuntime(
      database,
      stateRoot,
      process.env,
      bOnly as unknown as Parameters<typeof createCoordinatorRuntime>[3],
    );
    afterRuntime.schedulerStopped = true;
    const afterOwner = createCoordinatorRuntimeOwner(afterRuntime);
    const bAdmittedWithoutA = (await researchFailure(afterOwner, workB)) === null;
    const aAbsentFromRegistry = !(await connectedRepositoryStates(
      bOnly as unknown as Parameters<typeof connectedRepositoryStates>[0],
    )).some((state) => state.projectId === FIXTURE_PROJECT_A_ID);

    console.log(
      JSON.stringify(
        ProjectReadinessIsolationSchema.parse({
          aModel: readinessA.configuredDefault?.id ?? null,
          bModel: readinessB.configuredDefault?.id ?? null,
          aStageFailure,
          bStageFailure,
          bAdmittedWithoutA,
          aAbsentFromRegistry,
          bRoots: [repositoryRootB],
        }),
      ),
    );
  } finally {
    database.close();
  }
};

const SignedProjectGuardOutputSchema = z.object({ rows: z.array(z.object({
  stage: z.string(),
  status: z.string(),
  refused: z.array(z.boolean()),
  aUnchanged: z.boolean(),
  bSourceUpdated: z.boolean(),
  bTitleUpdated: z.boolean(),
  bArchiveRoundTrip: z.boolean(),
  configUnchanged: z.boolean(),
})) });
export type SignedProjectGuardOutput = z.infer<typeof SignedProjectGuardOutputSchema>;

/** Real source and Settings effects over two persisted Projects. Stage rows are
 * placed at each signed-work guard boundary; the full signed QA lineage is
 * proved by the separate IA37 settlement/recovery scenarios. */
const signedProjectGuards = async (args: readonly string[]): Promise<void> => {
  const repositoryRootA = requireArg(args, 0);
  const repositoryRootB = requireArg(args, 1);
  const stateRoot = requireArg(args, 2);
  const database = openOrderDatabase(stateRoot);
  try {
    const fixtures = buildProjectScopedFixtures({ repositoryRootA, repositoryRootB });
    writeProjectScopedFixtureState(stateRoot, fixtures);
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, fixtures.orderConfig);
    const owner = createCoordinatorRuntimeOwner(runtime);
    const a = await createWorkItem(runtime,
      { projectId: FIXTURE_PROJECT_A_ID, schemaId: "change-v1", title: "A signed guard", concernIds: [] },
      [repositoryRootA]);
    const b = await createWorkItem(runtime,
      { projectId: FIXTURE_PROJECT_B_ID, schemaId: "change-v1", title: "B independent", concernIds: [] },
      [repositoryRootB]);
    const rows: SignedProjectGuardOutput["rows"] = [];
    for (const [index, [stage, status]] of ([
      ["AWAITING_ACCEPTANCE", "ACTIVE"],
      ["AWAITING_ACCEPTANCE", "BLOCKED"],
      ["EXECUTION", "ACTIVE"],
    ] as const).entries()) {
      updateWorkItemLifecycle(database, a.id, { stage, status, outcome: null });
      const sourceA = await getWorkItemSource(runtime, a.id);
      const beforeA = JSON.stringify(getWorkItem(runtime, a.id));
      const bytesA = readFileSync(join(repositoryRootA, a.sourcePath), "utf8");
      const configBefore = readOrderConfigState(stateRoot);
      const changedA = sourceA.markdown.replace("## Requested outcome", "## Requested outcome\n\nForbidden A edit.");
      const sourceFailure = await failureOf(() => saveSource(runtime, a.id,
        { expectedSha256: sourceA.sha256, markdown: changedA }));
      const titleFailure = await failureOf(() => updateTitle(runtime, a.id,
        { expectedSourceSha256: sourceA.sha256, title: "Forbidden A title" }));
      const archiveFailure = await failureOf(() => setArchived(runtime, a.id,
        { expectedArchived: false, archived: true }));
      const disconnectFailure = await failureOf(() => disconnectRepository(owner,
        { expectedConfigSha256: configBefore.sha256, repositoryRoot: repositoryRootA }));
      const refused = [
        sourceFailure?.includes("read-only") === true,
        titleFailure?.includes("read-only") === true,
        archiveFailure?.includes("may not be archived") === true,
        disconnectFailure?.includes("blocked by signed work") === true,
      ];
      const sourceB = await getWorkItemSource(runtime, b.id);
      const changedB = sourceB.markdown.replace("## Requested outcome",
        `## Requested outcome\n\nIndependent B edit ${index}.`);
      const bSourceUpdated = (await saveSource(runtime, b.id,
        { expectedSha256: sourceB.sha256, markdown: changedB })).tag === "UPDATED";
      const afterSourceB = await getWorkItemSource(runtime, b.id);
      const bTitleUpdated = (await updateTitle(runtime, b.id,
        { expectedSourceSha256: afterSourceB.sha256, title: `B independent ${index}` })).tag === "UPDATED";
      const archived = await setArchived(runtime, b.id, { expectedArchived: false, archived: true });
      const restored = await setArchived(runtime, b.id, { expectedArchived: true, archived: false });
      const aUnchanged = JSON.stringify(getWorkItem(runtime, a.id)) === beforeA &&
        readFileSync(join(repositoryRootA, a.sourcePath), "utf8") === bytesA;
      rows.push({ stage, status, refused, aUnchanged,
        bSourceUpdated, bTitleUpdated,
        bArchiveRoundTrip: archived.archived && !restored.archived,
        configUnchanged: readOrderConfigState(stateRoot).sha256 === configBefore.sha256 });
    }
    console.log(JSON.stringify(SignedProjectGuardOutputSchema.parse({ rows })));
  } finally {
    database.close();
  }
};

const RoleAdmissionOutputSchema = z.object({
  researchAdmitted: z.boolean(),
  reviewerModelInvalid: z.boolean(),
  researchModel: z.string().nullable(),
  reviewerModel: z.string().nullable(),
});
export type RoleAdmissionOutput = z.infer<typeof RoleAdmissionOutputSchema>;

/**
 * S-UAT-04: an unavailable REVIEWER assignment in the same exact READY Project
 * is a degraded summary, not a claim for an independently admitted Research
 * (R1/STAGE) operation. Both models come from C1's one selector projection;
 * admission reads only the model for the affected operation.
 */
const projectRoleAdmission = async (args: readonly string[]): Promise<void> => {
  const repositoryRoot = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const database = openOrderDatabase(stateRoot);
  try {
    const config = buildOrderConfig([repositoryRoot], [
      { projectId: FIXTURE_PROJECT_A_ID, repositoryRoot, referenceRoots: [] },
    ]);
    writeOrderConfig(stateRoot, config);
    const before = readAgentInstructionsState(stateRoot);
    const project = projectRow(FIXTURE_PROJECT_A_ID, repositoryRoot, shellModel);
    const configuration = AgentInstructionsConfigV3Schema.parse({
      ...before.configuration,
      projectSettings: [
        {
          ...project,
          assignmentModels: [
            { kind: "CHANGE", stage: "R1", role: "STAGE", qa: false, model: shellModel },
            { kind: "CHANGE", stage: "EXECUTION", role: "REVIEWER", qa: false, model: FIXTURE_MODEL_UNAVAILABLE },
          ],
        },
      ],
    });
    if (writeAgentInstructionsExpected(stateRoot, before.sha256, configuration) === null) {
      throw new TypeError("Project role-admission fixture did not persist");
    }
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
    runtime.schedulerStopped = true;
    const owner = createCoordinatorRuntimeOwner(runtime);
    const work = await createWorkItem(
      runtime,
      { projectId: FIXTURE_PROJECT_A_ID, schemaId: "change-v1", title: "Research admitted", concernIds: [] },
      [repositoryRoot],
    );
    promoteIdeaToR1(database, work.id);
    const researchAdmitted = (await researchFailure(owner, work)) === null;
    const reviewerBlockers = await projectProductiveBlockers(owner, FIXTURE_PROJECT_A_ID, repositoryRoot, {
      kind: "CHANGE",
      stage: "EXECUTION",
      role: "REVIEWER",
      qa: false,
    });
    const readiness = agentInstructionsModelReadiness(owner, FIXTURE_PROJECT_A_ID, repositoryRoot);
    const reviewer = readiness.assignments.find((row) =>
      row.kind === "CHANGE" && row.stage === "EXECUTION" && row.role === "REVIEWER" && !row.qa,
    )?.selectedModel;
    if (!reviewer || reviewerBlockers.length) throw new Error("missing Reviewer configuration");
    let reviewerModelInvalid = false;
    try {
      await requireAvailableProjectModel(runtime, reviewer);
    } catch (error) {
      if (!(error instanceof TypeError && "orderCode" in error && error.orderCode === "PROJECT_MODEL_UNAVAILABLE"))
        throw error;
      reviewerModelInvalid = true;
    }
    console.log(
      JSON.stringify(
        RoleAdmissionOutputSchema.parse({
          researchAdmitted,
          reviewerModelInvalid,
          researchModel: readiness.configuredDefault?.id ?? null,
          reviewerModel: reviewer.id,
        }),
      ),
    );
  } finally {
    database.close();
  }
};

const CliGrammarOutputSchema = z.object({
  invalid: z.number(),
  incomplete: z.number(),
  stderr: z.array(z.string()),
  ipv4: z.object({ hostname: z.string(), port: z.number() }),
  ipv6: z.object({ hostname: z.string(), port: z.number() }),
  nonLoopbackRejected: z.boolean(),
});
export type CliGrammarOutput = z.infer<typeof CliGrammarOutputSchema>;

/** Fixed CLI grammar and loopback bind grammar. */
const cliGrammar = async (): Promise<void> => {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const invalid = await runCli(["signoff"], process.env, (value) => stdout.push(value), (value) =>
    stderr.push(value),
  );
  const incomplete = await runCli(
    ["provider", "login"],
    process.env,
    (value) => stdout.push(value),
    (value) => stderr.push(value),
  );
  let nonLoopbackRejected = false;
  try {
    resolveDaemonBind("0.0.0.0:7347");
  } catch {
    nonLoopbackRejected = true;
  }
  console.log(
    JSON.stringify({
      invalid,
      incomplete,
      stderr,
      ipv4: resolveDaemonBind("127.0.0.1:7347"),
      ipv6: resolveDaemonBind("[::1]:7347"),
      nonLoopbackRejected,
    }),
  );
};

type ScenarioName =
  | "readiness-http"
  | "prospective-closure"
  | "approval-observation"
  | "stage-source-drift"
  | "signed-criterion"
  | "signed-membership"
  | "stage-reference-roots"
  | "project-readiness-isolation"
  | "signed-project-guards"
  | "project-role-admission"
  | "worker-state"
  | "cli-grammar";

const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "readiness-http":
      return readinessHttp(args);
    case "prospective-closure":
      return prospectiveClosure(args);
    case "approval-observation":
      return approvalObservation(args);
    case "stage-source-drift":
      return stageSourceDrift(args);
    case "signed-criterion":
      return signedCriterion(args);
    case "signed-membership":
      return signedMembership(args);
    case "stage-reference-roots":
      return referenceRoots(args);
    case "project-readiness-isolation":
      return projectReadinessIsolation(args);
    case "signed-project-guards":
      return signedProjectGuards(args);
    case "project-role-admission":
      return projectRoleAdmission(args);
    case "worker-state":
      console.log(JSON.stringify({ pid: process.pid, args, home: process.env.HOME, probe: process.env.ORDER_TEST_PROBE ?? null }));
      return;
    case "cli-grammar":
      return cliGrammar();
    default:
      throw new TypeError(`unknown daemon readiness scenario: ${String(name)}`);
  }
};

void serveScenarios(main).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
