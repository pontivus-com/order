import { ensureFixtureProjectSettings, serveScenarios } from "./daemon-fixtures.ts";
/**
 * Bun-only scenario child for the daemon HTTP recovery / control-plane proof.
 * Every value printed here is a canonical fact or id read back from production
 * storage or a real authenticated loopback HTTP exchange; no database handle,
 * runtime, provider object, DaemonServer or Response crosses this boundary.
 * The signed WorkItem and candidate fixtures are produced by the released
 * typed daemon-fixtures.ts owner, never by a copied seed program. The
 * Node-hosted vitest parent owns every case identity and assertion.
 */
import { existsSync, readFileSync, statSync, writeFileSync, mkdirSync, chmodSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Database } from "bun:sqlite";

import { AgentInstructionsConfigV3Schema, CandidateReviewEventSchema, OrderHttpErrorSchema, RunIdSchema, WorkItemSchema, WorkItemSourceReconciliationSchema } from "../src/core/contracts.ts";
import type { Approval, ArtifactRef, OpenCodeModelRef, Run, RunId, WorkItem, WorkItemId } from "../src/core/contracts.ts";
import { parseWorkItemSourceMarkdown, workItemDocumentPath } from "../src/core/work-item-source.ts";
import { saveArtifactContent as saveArtifactContentCommand } from "../src/daemon/artifact-commands.ts";
import { approvalContext, listExecutionTasks } from "../src/daemon/approval-authority.ts";
import { currentFileArtifact, resolveStageContextState } from "../src/daemon/authority.ts";
import { workspaceForRun } from "../src/daemon/execution-candidate.ts";
import { createExecutionRun, prepareExecutionBinding } from "../src/daemon/execution.ts";
import { recordInstructionBinding } from "../src/daemon/instruction-binding.ts";
import { settleCandidateVerification } from "../src/daemon/qa-settlement.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { wakePendingStageEntry } from "../src/daemon/stage.ts";
import { writeRunEvidence } from "../src/daemon/run-evidence.ts";
import { appendRunEvent, insertRun, stopActiveProvider, updateRun } from "../src/daemon/run.ts";
import { createCoordinatorRuntime, createCoordinatorRuntimeOwner, type CoordinatorRuntime, withWorkItemOperatorMutation } from "../src/daemon/runtime.ts";
import { classifyHttpFailure, resolveDaemonBind, startDaemonServer } from "../src/daemon/server.ts";
import { saveAgentInstructionsExpected } from "../src/daemon/settings.ts";
import { projectProductiveBlockers } from "../src/daemon/settings-readiness.ts";
import {
  createWorkItem,
  getRun,
  getWorkItem,
  getWorkItemSource,
  listCurrentLifecycleArtifacts,
  listRunEvents,
  listRuns,
  reconcileSources,
  recoverInterruptedRuns,
  startStageRun,
} from "../src/daemon/coordinator.ts";
import { captureCandidate, discardCandidateTestCopy } from "../src/shell/candidate-workspace.ts";
import { createFreshCheckout, resolveHeadCommit } from "../src/shell/repository.ts";
import {
  newArtifactRefId,
  newApprovalId,
  newCandidateReviewEventId,
  newRunId,
  nowIsoDateTime,
  readRunEvidenceBytes,
  sha256Text,
  writeRunEvidenceBytes,
} from "../src/shell/runtime.ts";
import {
  loadApprovals,
  loadArtifactsForWorkItem,
  loadCandidateReviewEvents,
  loadTaskStatesForApproval,
  openOrderDatabase,
  promoteIdeaToR1,
  setExecutionTaskState,
  storeArtifact,
  storeCandidateReviewEvent,
  transactionSettlementUnproved,
  updateWorkItemLifecycle,
} from "../src/shell/sqlite.ts";
import {
  conformStage,
  installEvidenceConfirmationFault,
  openAuthenticatedDaemon,
  prepareSignoffFixture,
  seedCandidateFixture,
  signOffFixture,
  writeProjectScopedFixtureState,
} from "./daemon-fixtures.ts";
import {
  buildProjectScopedFixtures,
  createFakeOpenCode,
  createRepository,
  fakeOpenCode,
  FIXTURE_MODEL_UNAVAILABLE,
  FIXTURE_PROJECT_A_ID,
  FIXTURE_PROJECT_B_ID,
  providerEnvironment,
} from "./daemon-support.ts";
import { readAgentInstructionsState } from "../src/shell/agent-instructions-config.ts";
import { readOrderConfigState, writeOrderConfig } from "../src/shell/config.ts";

// ---------------------------------------------------------------------------
// Canonical fact projections. They are copied from the parent's typed case
// results; every field is an id/count/byte/status fact, never a handle.
// ---------------------------------------------------------------------------

export type SettlementHttpOutput = {
  classified: { status: number; code: string; message: string; sourceDiagnostic: { code: string; path: string; workItemId: string }; staleAuthorityOwner: null };
  sourcePath: string;
  workItemId: string;
  commandDiagnosticRejected: boolean;
  stale: { tag: string };
  stalePreserved: boolean;
  unsettled: { bytes: string; ownerUnchanged: boolean; artifactsUnchanged: boolean; latched: boolean };
  retry: { tag: string };
  refusedReplayUnchanged: boolean;
  recovered: boolean;
  reconciledWithoutReplay: boolean;
};

export type SettlementHttpCommitOutput = {
  first: number;
  firstBody: { code: string };
  afterFailure: { unchanged: boolean; latched: boolean; stopped: boolean; unproved: boolean; inTransaction: boolean; mutationReleased: boolean };
  late: { event: boolean; terminal: boolean; run: boolean; evidence: boolean };
  second: number;
  secondBody: { code: string };
  stillUnchanged: boolean;
};

export type ClassifyHttpFailuresOutput = {
  malformed: { status: number; code: string; message: string; sourceDiagnostic: unknown; staleAuthorityOwner: unknown };
  absent: { status: number; code: string; message: string; sourceDiagnostic: unknown; staleAuthorityOwner: unknown };
  conflict: { status: number; code: string; message: string; sourceDiagnostic: unknown; staleAuthorityOwner: unknown };
  unexpected: { status: number; code: string; message: string; sourceDiagnostic: unknown; staleAuthorityOwner: unknown };
  unexpectedSchema: { status: number; code: string; message: string; sourceDiagnostic: unknown; staleAuthorityOwner: unknown };
  staleWithoutOwnerAccepted: boolean;
  mixedRecoveryOwnersAccepted: boolean;
};

export type SourceConflictOutput = {
  created: { id: string; projectId: string; sourcePath: string };
  classified: {
    status: number;
    code: string;
    message: string;
    sourceDiagnostic: { projectId: string; path: string | null; workItemId: string; code: string; detail: string };
    staleAuthorityOwner: null;
  };
};

export type OrphanCandidateOutput = {
  status: string;
  terminalClassification: string | null;
  candidateEvents: number;
};

export type ApiT05Output = {
  refused: number[];
  refusalUnchanged: boolean;
  status: number;
  copyBytes: string | null;
  isolated: boolean;
  joinedFinishingDrive: boolean;
  releasedDrive: boolean;
  terminalRefused: number;
  terminalUnchanged: boolean;
};

export type ApiT05HeldOutput = {
  qaResumeRefusals: number[];
  qaResumeUnchanged: boolean;
  changedMemberRefusal: number;
  changedMemberUnchanged: boolean;
  changedStatusRefusal: number;
  changedStatusUnchanged: boolean;
  proofLossResumeRefusal: number;
  proofLossResumeCode: string;
  proofLossResumeUnchanged: boolean;
  drainRefusal: number;
  drainUnchanged: boolean;
  staleSequenceRefusal: number;
  staleSequenceUnchanged: boolean;
  accepted: number;
  stage: string;
  status: string;
  retainedHold: boolean;
  returned: boolean;
  successfulTasksRetained: boolean;
  approvalCount: number;
  returnEventCount: number;
  runCountUnchanged: boolean;
  duplicate: number;
  duplicateUnchanged: boolean;
};

export type ApiT05HeldResumeOutput = {
  historicalGet: number;
  currentGet: number;
  staleGet: number;
  foreignGet: number;
  malformedGet: number;
  readOnly: boolean;
  accepted: number;
  retainedHold: boolean;
  priorHistoryRetained: boolean;
  exactResume: boolean;
  resumedCount: number;
  approvalCount: number;
  workItemIdUnchanged: boolean;
  sourceUnchanged: boolean;
  successfulTasksRetained: boolean;
};

export type ApiT05StaleOutput = {
  proofLossBeforeStaleRefusal: number;
  proofLossBeforeStaleCode: string;
  proofLossBeforeStaleOwner: string | null;
  proofLossBeforeStaleUnchanged: boolean;
  wrongOwner: number;
  wrongOwnerUnchanged: boolean;
  accepted: number;
  stage: string;
  status: string;
  retainedHold: boolean;
  signedReturn: boolean;
  successfulTasksRetained: boolean;
  duplicate: number;
  duplicateUnchanged: boolean;
};

export type ApiT05SourceOutput = {
  staleSequence: number;
  staleUnchanged: boolean;
  accepted: number;
  stage: string;
  status: string;
  retainedHold: boolean;
  signedReturn: boolean;
  successfulTasksRetained: boolean;
  duplicate: number;
  duplicateUnchanged: boolean;
};

export type StageStartVisibilityOutput = {
  rejectedStatuses: number[];
  rejectedWithoutRun: boolean;
  duplicateStatus: number;
  returnedBeforeRelease: boolean;
  startedEvent: string | null;
};

export type ApiT01Output = {
  readiness: number;
  readinessUnchanged: boolean;
  refusals: number[];
  refusalsUnchanged: boolean;
  startStatus: number;
  runId: string;
  runStage: string;
  runMode: string;
  itemStage: string;
  itemStatus: string;
  startedEvent: { tag: string; stage: string; mode: string; entryEventId: string; initialEntry: boolean; continuedFromRunId?: string; acceptedDecisionEventId?: string } | null;
  readbackStage: string;
  runsReadback: boolean;
  eventsReadback: string[];
  duplicate: number;
  duplicateUnchanged: boolean;
  failedStatus: string;
  wrongRetry: number;
  incompleteRetry: number;
  retry: number;
  retryContinuedFrom: string | null;
  retryAttempt: number | null;
  refusalUnchanged: boolean;
  wrongTerminal: number;
  wrongTerminalUnchanged: boolean;
  independent: number;
  independentNoLink: string | null;
  independentAttempt: number | null;
};

export type ApiT06Output = {
  currentStage: string;
  runsRead: number;
  artifacts: number;
  lifecycleArtifacts: number;
  lifecycleArtifactsExpected: number;
  sourceSha256: string;
  approvals: number;
  currentApprovalId: string | null;
  approvalArtifacts: number;
  terminalTags: string[];
  tasks: number;
  readsUnchanged: boolean;
  statuses: number[];
  refusalsUnchanged: boolean;
  archive: number;
  archived: boolean;
  restored: number;
  noProductiveReopen: boolean;
};

export type ApiT02Output = {
  directAdopt: number;
  aUnchanged: boolean;
  decisionRefusals: number[];
  accept: number;
  decisionTag: string | null;
  decisionStage: string | null;
  intentDecisionId: string | null;
  decisionId: string | null;
  disposition: string | null;
  acceptCount: number;
  adoptedArtifactId: string | null;
  adoptedArtifactMatchesSelected: boolean;
  acceptedCancel: number;
  acceptedCancelUnchanged: boolean;
  bytesA: string;
  duplicateAccept: number;
  duplicateUnchanged: boolean;
  reject: number;
  rejectedDisposition: string | null;
  rejectedProposal: boolean;
  bytesB: string;
  beforeBUnchanged: boolean;
  duplicateReject: number;
  duplicateRejectUnchanged: boolean;
  governanceAdopt: number;
  governanceUnchanged: boolean;
  cancelPending: number;
  cancelledRunStatus: string;
  cancelledGovernanceDraft: boolean;
  cancelledMaterialUnchanged: boolean;
  pendingSaveAcceptStatus: number;
  pendingSaveAcceptUnchanged: boolean;
};

export type ApiT04Output = {
  refusals: number[];
  staleTag: string;
  refusalsUnchanged: boolean;
  saved: number;
  savedTag: string;
  savedError: string | null;
  requestCount: number;
  requestSequence: number | null;
  requestExpectedSequence: number | null;
  prefix: number;
  requestId: string | null;
  discardedCurrent: boolean;
  discardedEarlier: number;
  reconcile: number;
  reconcileBody: { code: string; message: string };
  attentionBefore: boolean;
  attentionAfter: boolean;
  source: string;
  pendingStartRefused: boolean;
  pendingStartError: string | null;
  pendingStartUnchanged: boolean;
};

export type StageEvidenceOutput = {
  status: string;
  classification: string;
  failure: { tag: string; detail: string };
  diagnostic: { outcome: string; failurePhase: string; formatRepairAttempted: boolean };
  rejectedEffects: number;
  preserved: boolean;
  retryTags: string[];
  retryStatus: string;
};

export type EvidenceOriginOutput = {
  injected: unknown;
  run: { status: string; terminalClassification: string | null };
  work: { stage: string; status: string };
  stopped: boolean;
  infrastructure: string | null;
  failure: { tag: string; detail: string } | null;
  effects: number;
};

export type InvalidStageBatchOutput = {
  status: string;
  classification: string | null;
  messages: number;
  admission: { phase: string; code: string; eventTags: string[]; truncated: boolean } | null;
  failure: { tag: string; detail: string; evidence: Array<{ relativePath: string }> } | null;
};

// ---------------------------------------------------------------------------
// Local typed accessors: JSON bodies and event payloads are objects, but their
// fields are read back through validation rather than unchecked casts.
// ---------------------------------------------------------------------------

const requireArg = (args: readonly string[], index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const field = (value: unknown, key: string): unknown => {
  if (!isObject(value) || !(key in value)) throw new TypeError(`missing field ${key}`);
  return value[key];
};

const text = (value: unknown, key: string): string => {
  const result = field(value, key);
  if (typeof result !== "string") throw new TypeError(`field ${key} must be text`);
  return result;
};

const integer = (value: unknown, key: string): number => {
  const result = field(value, key);
  if (typeof result !== "number" || !Number.isInteger(result)) throw new TypeError(`field ${key} must be an integer`);
  return result;
};

const boolean = (value: unknown, key: string): boolean => {
  const result = field(value, key);
  if (typeof result !== "boolean") throw new TypeError(`field ${key} must be a boolean`);
  return result;
};

const objectArray = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) throw new TypeError("expected a JSON array");
  return value;
};

const objectMap = (value: unknown): Record<string, unknown> => (isObject(value) ? value : (() => { throw new TypeError("expected a JSON object"); })());

const runIdFrom = (value: unknown): RunId => RunIdSchema.parse(text(value, "id"));

const eventTag = (event: unknown): string => text(event, "tag");

const firstEvent = (runtime: CoordinatorRuntime, runId: RunId): unknown => {
  const first = listRunEvents(runtime, runId)[0];
  if (first === undefined) throw new TypeError("Run has no events");
  return first.event;
};

const providerRef: OpenCodeModelRef = { providerID: "opencode", id: "glm-5.3-flash-free" };

const openRuntime = (
  repositoryRoot: string,
  stateRoot: string,
  binary?: string,
): { database: Database; runtime: CoordinatorRuntime } => {
  if (binary !== undefined) {
    process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;
    process.env.PONTIVUS_ORDER_OPENCODE_BIN = binary;
    process.env.PONTIVUS_ORDER_OPENCODE_MODEL = "opencode/glm-5.3-flash-free";
  }
  const database = openOrderDatabase(stateRoot);
  const config = {
    version: 5 as const,
    repositoryRoots: [repositoryRoot],
    projectReferences: [{ projectId: "fixture" as const, repositoryRoot, referenceRoots: [] }],
  };
  // Persist the same v5 config the runtime receives: strict provider/instruction
  // preflights re-read config.json from the owned state root.
  writeOrderConfig(stateRoot, config);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  ensureFixtureProjectSettings(stateRoot, repositoryRoot);
  return { database, runtime };
};

/** The released fixture builds the signed AWAITING_SIGNOFF WorkItem previously
 * produced by seedSignoffScript: source artifacts, Git baseline, all five
 * conforming stages and one real sign-off. */
const seedSignedFixture = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
): Promise<{ work: WorkItem; approval: Approval }> => {
  const work = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
  const paths: Readonly<Record<string, string>> = {
    R1: "docs/r1.md",
    R2: "docs/r2.md",
    DESIGN: "docs/design.md",
    PLAN: "docs/plan.md",
    R3: "docs/r3.md",
  };
  const layers: Readonly<Record<string, "P1" | "P3" | "P6" | "P7">> = {
    R1: "P1",
    R2: "P3",
    DESIGN: "P6",
    PLAN: "P7",
    R3: "P7",
  };
  for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"] as const) {
    const artifact = await currentFileArtifact(runtime, work, paths[stage], stage, layers[stage]);
    await conformStage(runtime, work.id, stage, artifact);
  }
  const approval = await signOffFixture(runtime, work.id, "human");
  return { work, approval };
};

/** An authenticated loopback daemon whose owner is exposed so the readiness
 * gate (settingsMutationActive) can be exercised at the real ingress. The
 * released openAuthenticatedDaemon intentionally hides that owner. */
const openOwnedDaemon = async (runtime: CoordinatorRuntime): Promise<{
  owner: ReturnType<typeof createCoordinatorRuntimeOwner>;
  origin: string;
  stop: () => Promise<void>;
  send: (method: string, path: string, body?: unknown, extraHeaders?: Record<string, string>) => Promise<Response>;
}> => {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("probe") });
  const port = probe.port;
  await probe.stop(true);
  const token = "a".repeat(64);
  const owner = createCoordinatorRuntimeOwner(runtime);
  const daemon = startDaemonServer(owner, token, resolveDaemonBind(`127.0.0.1:${port}`));
  try {
    const minted = await fetch(daemon.bind.origin + "/api/auth/connect-token", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: "{}",
    });
    if (!minted.ok) throw new TypeError(`connect-token mint failed: ${minted.status}`);
    const connectToken = text(await minted.json(), "token");
    const connected = await fetch(daemon.bind.origin + "/connect?token=" + connectToken, { redirect: "manual" });
    const setCookie = connected.headers.get("set-cookie");
    if (setCookie === null) throw new TypeError("connect did not set a browser session cookie");
    const cookie = setCookie.split(";")[0];
    if (cookie === undefined) throw new TypeError("connect session cookie is malformed");
    const origin = daemon.bind.origin;
    return {
      owner,
      origin,
      stop: () => daemon.stop(),
      send: (method, path, body, extraHeaders) => {
        const isRead = method === "GET" || method === "HEAD";
        return fetch(origin + path, {
          method,
          headers: {
            cookie,
            origin,
            ...(isRead ? {} : { "content-type": "application/json" }),
            ...(extraHeaders ?? {}),
          },
          ...(isRead ? {} : { body: typeof body === "string" ? body : JSON.stringify(body ?? {}) }),
        });
      },
    };
  } catch (error) {
    await daemon.stop();
    throw error;
  }
};

// ---------------------------------------------------------------------------
// Scenarios.
// ---------------------------------------------------------------------------

const settlementHttp = async (repository: string, state: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "Exact save",
      concernIds: ["shell"],
    });
    const source = await getWorkItemSource(runtime, created.id);
    updateWorkItemLifecycle(database, created.id, { stage: "R1", status: "ACTIVE", outcome: null });
    const before = getWorkItem(runtime, created.id);
    const path = `docs/order/work-items/${created.id}/research.md`;
    writeFileSync(join(repository, path), "# before\n");
    const artifact: ArtifactRef = {
      id: newArtifactRefId(),
      workItemId: created.id,
      repositoryPath: path,
      role: "R1",
      authorityLayer: "P1",
      sha256: sha256Text("# before\n"),
      gitCommit: null,
    };
    storeArtifact(database, artifact);
    // Materialize the initial governance snapshots before observing settlement.
    await resolveStageContextState(runtime, before, "R1", true);
    const oldArtifacts = JSON.stringify(loadArtifactsForWorkItem(database, created.id));
    const stale = await saveArtifactContentCommand(runtime, artifact.id, {
      expectedSha256: sha256Text("wrong"),
      markdown: "# forbidden\n",
    });
    const stalePreserved = readFileSync(join(repository, path), "utf8") === "# before\n";
    // A raw SQLite trigger error is now correctly classified as an
    // infrastructure defect (500). To exercise the canonical *source
    // settlement* conflict, inject a plain, non-SQLite settlement fault at the
    // exact artifactRefs insert; strict custody still proves the write unproved
    // and retains the original bytes without latching an infrastructure fault.
    const originalQuery = runtime.database.query;
    const boundQuery = originalQuery.bind(runtime.database);
    runtime.database.query = ((statement: string) => {
      if (statement.startsWith("INSERT INTO artifactRefs(") &&
          readFileSync(join(repository, path), "utf8") === "# after\n") {
        throw new TypeError("fixture artifact rollback");
      }
      return boundQuery(statement);
    }) as typeof runtime.database.query;
    let classified: ReturnType<typeof classifyHttpFailure> | undefined;
    try {
      await saveArtifactContentCommand(runtime, artifact.id, {
        expectedSha256: artifact.sha256,
        markdown: "# after\n",
      });
    } catch (error: unknown) {
      classified = classifyHttpFailure(error);
    }
    if (classified === undefined) throw new TypeError("fixture settlement fault was not classified");
    const unsettled = {
      bytes: readFileSync(join(repository, path), "utf8"),
      inode: statSync(join(repository, path)).ino,
      ownerUnchanged: JSON.stringify(getWorkItem(runtime, created.id)) === JSON.stringify(before),
      artifactsUnchanged: JSON.stringify(loadArtifactsForWorkItem(database, created.id)) === oldArtifacts,
      latched: runtime.infrastructureFault !== null,
    };
    runtime.database.query = originalQuery;
    const retry = await saveArtifactContentCommand(runtime, artifact.id, {
      expectedSha256: artifact.sha256,
      markdown: "# after\n",
    });
    const refusedReplayUnchanged = statSync(join(repository, path)).ino === unsettled.inode;
    await reconcileSources(runtime, [repository], true);
    const current = (await listCurrentLifecycleArtifacts(runtime, created.id)).find((a) => a.repositoryPath === path);
    const commandDiagnosticRejected = WorkItemSourceReconciliationSchema.safeParse({
      registered: [],
      updated: [],
      unchanged: [],
      diagnostics: [classified.sourceDiagnostic],
    }).success;
    const output: SettlementHttpOutput = {
      classified: {
        status: classified.status,
        code: classified.code,
        message: classified.message,
        sourceDiagnostic: classified.sourceDiagnostic as SettlementHttpOutput["classified"]["sourceDiagnostic"],
        staleAuthorityOwner: classified.staleAuthorityOwner as null,
      },
      commandDiagnosticRejected,
      stale: { tag: stale.tag },
      stalePreserved,
      sourcePath: source.path,
      workItemId: created.id,
      unsettled: {
        bytes: unsettled.bytes,
        ownerUnchanged: unsettled.ownerUnchanged,
        artifactsUnchanged: unsettled.artifactsUnchanged,
        latched: unsettled.latched,
      },
      retry: { tag: retry.tag },
      refusedReplayUnchanged,
      recovered: current?.sha256 === sha256Text("# after\n"),
      reconciledWithoutReplay: statSync(join(repository, path)).ino === unsettled.inode,
    };
    console.log(JSON.stringify(output));
  } finally {
    database.close();
  }
};

const settlementHttpCommit = async (repository: string, state: string): Promise<void> => {
  const database = openOrderDatabase(state);
  const runtime = createCoordinatorRuntime(database, state, process.env, {
    version: 5,
    repositoryRoots: [repository],
    projectReferences: [{ projectId: "fixture", repositoryRoot: repository, referenceRoots: [] }],
  });
  const work = await createWorkItem(runtime, {
    projectId: "fixture",
    schemaId: "change-v1",
    title: "Cancel commit",
    concernIds: ["shell"],
  });
  promoteIdeaToR1(database, work.id);
  const hash = sha256Text("cancel commit fixture");
  const run: Run = insertRun(runtime, {
    id: newRunId(),
    workItemId: work.id,
    executionTaskId: null,
    stage: "R1",
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status: "RUNNING",
    attempt: 1,
    baselineCommit: await resolveHeadCommit(repository),
    contextHash: hash,
    providerSessionId: null,
    terminalClassification: null,
    startedAt: nowIsoDateTime(),
    endedAt: null,
  });
  appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash });
  const snapshot = (): string => JSON.stringify({
    run: getRun(runtime, run.id),
    events: listRunEvents(runtime, run.id),
    work: getWorkItem(runtime, work.id),
  });
  const before = snapshot();
  database.exec(
    "CREATE TEMP TABLE commit_parent(id TEXT PRIMARY KEY); CREATE TEMP TABLE commit_child(id TEXT REFERENCES commit_parent(id) DEFERRABLE INITIALLY DEFERRED); CREATE TEMP TRIGGER refuse_cancel_commit AFTER UPDATE OF status ON runs WHEN NEW.status='CANCELLED' BEGIN INSERT INTO commit_child VALUES ('missing'); END;",
  );
  const daemon = await openAuthenticatedDaemon(runtime);
  try {
    const cancel = (): Promise<Response> => daemon.send("POST", `/api/runs/${run.id}/cancel`, {});
    const first = await cancel();
    const firstBody: unknown = await first.json();
    const afterFailure = {
      unchanged: snapshot() === before,
      latched: runtime.infrastructureFault !== null,
      stopped: runtime.schedulerStopped,
      unproved: transactionSettlementUnproved(runtime.infrastructureFault),
      inTransaction: database.inTransaction,
      mutationReleased: runtime.operatorMutations.size === 0,
    };
    database.exec("DROP TRIGGER refuse_cancel_commit");
    const refuses = (operation: () => unknown): boolean => {
      try {
        operation();
        return false;
      } catch (error: unknown) {
        return error instanceof Error && error.message.includes("infrastructure custody");
      }
    };
    const late = {
      event: refuses(() => appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL", text: "late result", evidence: [] })),
      terminal: refuses(() => updateRun(runtime, run.id, { status: "FAILED", terminalClassification: "COORDINATOR_INTERRUPTED", endedAt: nowIsoDateTime() })),
      run: refuses(() => insertRun(runtime, { ...run, id: newRunId(), attempt: 2 })),
      evidence: refuses(() => writeRunEvidence(runtime, run.id, "late.txt", new TextEncoder().encode("late"), "text/plain")),
    };
    const second = await cancel();
    const secondBody: unknown = await second.json();
    const output: SettlementHttpCommitOutput = {
      first: first.status,
      firstBody: { code: text(firstBody, "code") },
      afterFailure,
      late,
      second: second.status,
      secondBody: { code: text(secondBody, "code") },
      stillUnchanged: snapshot() === before,
    };
    console.log(JSON.stringify(output));
  } finally {
    await daemon.stop();
    database.close();
  }
};

const classifyHttpFailures = async (): Promise<void> => {
  const malformed = classifyHttpFailure(Object.assign(new TypeError("invalid request"), { orderHttpStatus: 400 }));
  const absent = classifyHttpFailure(new TypeError("WorkItem does not exist"));
  const conflict = classifyHttpFailure(new TypeError("WorkItem is not awaiting sign-off"));
  const unexpected = classifyHttpFailure(new Error("secret internal detail"));
  let unexpectedSchema: ReturnType<typeof classifyHttpFailure> | undefined;
  try {
    WorkItemSchema.parse({});
  } catch (error: unknown) {
    unexpectedSchema = classifyHttpFailure(error);
  }
  const staleWithoutOwnerAccepted = OrderHttpErrorSchema.safeParse({
    code: "STALE_AUTHORITY",
    message: "stale",
    sourceDiagnostic: null,
    staleAuthorityOwner: null,
  }).success;
  const mixedRecoveryOwnersAccepted = OrderHttpErrorSchema.safeParse({
    code: "STALE_AUTHORITY",
    message: "stale",
    sourceDiagnostic: { projectId: "fixture", path: null, workItemId: null, code: "MISSING_SOURCE", detail: "missing" },
    staleAuthorityOwner: "PLAN",
  }).success;
  if (unexpectedSchema === undefined) throw new TypeError("canonical schema failure was not classified");
  const output: ClassifyHttpFailuresOutput = {
    malformed,
    absent,
    conflict,
    unexpected,
    unexpectedSchema,
    staleWithoutOwnerAccepted,
    mixedRecoveryOwnersAccepted,
  };
  console.log(JSON.stringify(output));
};

const sourceConflict = async (repository: string, state: string): Promise<void> => {
  const database = openOrderDatabase(state);
  const runtime = createCoordinatorRuntime(database, state, process.env, {
    version: 5,
    repositoryRoots: [repository],
    projectReferences: [{ projectId: "fixture", repositoryRoot: repository, referenceRoots: [] }],
  });
  ensureFixtureProjectSettings(state, repository);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "source conflict",
      concernIds: ["shell"],
    });
    const fs = await import("node:fs");
    const path = await import("node:path");
    fs.unlinkSync(path.join(repository, created.sourcePath));
    let classified: ReturnType<typeof classifyHttpFailure> | null = null;
    try {
      await getWorkItemSource(runtime, created.id);
    } catch (error: unknown) {
      classified = classifyHttpFailure(error);
    }
    const output: SourceConflictOutput = {
      created: { id: created.id, projectId: created.projectId, sourcePath: created.sourcePath },
      classified: classified as SourceConflictOutput["classified"],
    };
    console.log(JSON.stringify(output));
  } finally {
    database.close();
  }
};

const orphanCandidate = async (repository: string, state: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repository);
    const tasks = await listExecutionTasks(runtime, work.id);
    const task = tasks[0];
    if (task === undefined) throw new TypeError("missing task");
    setExecutionTaskState(database, task.id, "RUNNING");
    const runningTask = { ...task, state: "RUNNING" as const };
    const context = await approvalContext(runtime, approval, runningTask, "BUILDER");
    const run = createExecutionRun(
      runtime, getWorkItem(runtime, work.id), runningTask, approval, "BUILDER", null, context.contextHash,
      await prepareExecutionBinding(runtime, getWorkItem(runtime, work.id), runningTask, approval, "BUILDER", false),
    );
    const workspace = workspaceForRun(runtime, run.id);
    await createFreshCheckout(repository, workspace, approval.baselineCommit);
    writeFileSync(join(workspace, "src", "target.ts"), "recovered candidate\n");
    const capture = await captureCandidate(workspace);
    writeRunEvidenceBytes(state, run.id, "candidate/patch.diff", capture.patch);
    await recoverInterruptedRuns(runtime);
    const recovered = getRun(runtime, run.id);
    const events = listRunEvents(runtime, run.id);
    const output: OrphanCandidateOutput = {
      status: recovered.status,
      terminalClassification: recovered.terminalClassification,
      candidateEvents: events.filter((event) => event.event.tag === "CANDIDATE_STATE_RECORDED").length,
    };
    console.log(JSON.stringify(output));
  } finally {
    database.close();
  }
};

const apiT05 = async (repository: string, state: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repository);
    const fixture = await seedCandidateFixture(runtime, work, approval, {
      realPatch: true,
      repositoryRoot: repository,
    });
    const tasks = await listExecutionTasks(runtime, work.id);
    const task = tasks[0];
    if (task === undefined) throw new TypeError("missing task");
    const lifecycle = await import("../src/daemon/qa-settlement.ts");
    const snapshot = (): string => JSON.stringify({
      item: getWorkItem(runtime, work.id),
      history: loadCandidateReviewEvents(database, approval.id),
      tasks: loadTaskStatesForApproval(database, approval.id),
      runs: listRuns(runtime, work.id),
      events: listRuns(runtime, work.id).flatMap((run) => listRunEvents(runtime, run.id)),
      source: readFileSync(join(repository, "src", "target.ts"), "utf8"),
      patch: readFileSync(fixture.patchPath).toString("base64"),
    });
    const initial = snapshot();
    const daemon = await openAuthenticatedDaemon(runtime);
    try {
      const post = (path: string, body: unknown): Promise<Response> =>
        daemon.send("POST", `/api/work-items/${work.id}${path}`, body);
      const preparePath = `/approvals/${approval.id}/qa/prepare-test-copy`;
      const command = {
        expectedCandidateHash: fixture.candidateHash,
        expectedReviewSequence: 1,
        taskId: task.id,
        candidateEventId: fixture.candidateRecordedEventId,
      };
      const refused = [
        (await post(preparePath, { ...command, expectedReviewSequence: 2 })).status,
        (await post(preparePath, { ...command, expectedCandidateHash: sha256Text("foreign") })).status,
        (await post(preparePath, { ...command, candidateEventId: fixture.candidateStateEventId })).status,
        (await post(preparePath, { ...command, unknown: true })).status,
        (await post("/resume", {})).status,
        (await post("/resume", { executionTaskId: task.id, expectedApprovalId: approval.id, expectedRunId: fixture.reviewerRunId })).status,
      ];
      const refusalUnchanged = snapshot() === initial;
      // The signed member is already durable, but its exact tracked drive
      // has not released finalization custody. The HTTP command must join it
      // without blocking the coordinator's drive finalizer on this guard.
      let releaseDrive: () => void = () => {};
      let finalizedUnderGuard = false;
      // Reproduce a completing Drive that must reacquire the exact WorkItem
      // exclusion. Joining this Drive inside the inspection guard deadlocks.
      const finishingDrive = new Promise<void>((resolve) => {
        releaseDrive = resolve;
      }).then(() =>
        withWorkItemOperatorMutation(runtime, work.id, () => {
          finalizedUnderGuard = runtime.operatorMutations.has(work.id);
          runtime.executionDrives.delete(task.id);
        }),
      );
      runtime.executionDrives.set(task.id, finishingDrive);
      let returned = false;
      const pending = post(preparePath, command).then((response) => {
        returned = true;
        return response;
      });
      await Bun.sleep(50);
      const completedBeforeRelease = returned;
      const guardHeldBeforeRelease = runtime.operatorMutations.has(work.id);
      releaseDrive();
      const prepared = await Promise.race([
        pending,
        Bun.sleep(2500).then(() => {
          throw new TypeError("candidate copy blocked its completing Drive on the WorkItem guard");
        }),
      ]);
      await finishingDrive;
      const joinedFinishingDrive = !completedBeforeRelease && !guardHeldBeforeRelease && finalizedUnderGuard;
      const releasedDrive = !runtime.executionDrives.has(task.id);
      const copy: unknown = await prepared.json();
      if (prepared.status === 200 && typeof copy !== "string") throw new TypeError("prepare-test-copy did not return a workspace path");
      const copyPath = prepared.status === 200 && typeof copy === "string" ? copy : null;
      const copyBytes = prepared.status === 200 && copyPath !== null ? readFileSync(join(copyPath, "src", "target.ts"), "utf8") : null;
      const isolated = prepared.status === 200 && copyPath !== repository && snapshot() === initial;
      if (prepared.status === 200 && copyPath !== null) discardCandidateTestCopy(copyPath);
      await lifecycle.settleCandidateVerification(runtime, work.id, approval.id, 1, () => false);
      const terminal = snapshot();
      const terminalRefused = (await post(preparePath, command)).status;
      const output: ApiT05Output = {
        refused,
        refusalUnchanged,
        status: prepared.status,
        copyBytes,
        isolated,
        joinedFinishingDrive,
        releasedDrive,
        terminalRefused,
        terminalUnchanged: snapshot() === terminal,
      };
      console.log(JSON.stringify(output));
    } finally {
      await daemon.stop();
    }
  } finally {
    database.close();
  }
};

const apiT05Held = async (repository: string, state: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repository);
    const fixture = await seedCandidateFixture(runtime, work, approval, { realPatch: true, repositoryRoot: repository });
    const task = (await listExecutionTasks(runtime, work.id))[0];
    if (task === undefined) throw new TypeError("held Acceptance fixture lacks a signed task");
    const hold = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(), approvalId: approval.id, sequence: 2, occurredAt: nowIsoDateTime(),
      actor: null, event: { tag: "VERIFICATION_HELD", roundEventId: fixture.openedEventId,
        candidateHash: fixture.candidateHash, cause: "CANDIDATE_PROOF_UNAVAILABLE", detail: "candidate patch lost" },
    });
    storeCandidateReviewEvent(database, hold);
    updateWorkItemLifecycle(database, work.id, { stage: "AWAITING_ACCEPTANCE", status: "BLOCKED", outcome: null });
    const snapshot = (): string => JSON.stringify({
      item: getWorkItem(runtime, work.id), history: loadCandidateReviewEvents(database, approval.id),
      approvals: loadApprovals(database),
      tasks: loadTaskStatesForApproval(database, approval.id), runs: listRuns(runtime, work.id),
      events: listRuns(runtime, work.id).flatMap((run) => listRunEvents(runtime, run.id)),
      source: readFileSync(join(repository, work.sourcePath), "utf8"),
      patchPresent: existsSync(fixture.patchPath),
    });
    const before = snapshot();
    const beforeRunCount = listRuns(runtime, work.id).length;
    const daemon = await openAuthenticatedDaemon(runtime);
    try {
      const path = `/api/work-items/${work.id}/approvals/${approval.id}/qa/reanalysis`;
      const command = { expectedCandidateHash: null, expectedReviewSequence: 2, actor: "human",
        reason: "CANDIDATE_PROOF_UNAVAILABLE", findingIds: [], owner: "PLAN", rationale: "Exact candidate patch unavailable" };
      const qaCommand = { expectedApprovalId: approval.id, expectedCandidateHash: fixture.candidateHash,
        expectedReviewSequence: 2, expectedRunEventSequence: listRuns(runtime, work.id).flatMap((member) =>
          listRunEvents(runtime, member.id)).reduce((max, event) => Math.max(max, event.sequence), 0),
        roundEventId: fixture.openedEventId, holdEventId: hold.id };
      const qaResumeRefusals = [
        { ...qaCommand, expectedApprovalId: newApprovalId() },
        { ...qaCommand, expectedReviewSequence: 1 },
        { ...qaCommand, roundEventId: hold.id },
        { ...qaCommand, holdEventId: fixture.openedEventId },
        { ...qaCommand, expectedCandidateHash: sha256Text("foreign round") },
        { ...qaCommand, expectedRunEventSequence: qaCommand.expectedRunEventSequence + 1 },
      ];
      const qaResumeStatuses: number[] = [];
      for (const variant of qaResumeRefusals) {
        qaResumeStatuses.push((await daemon.send("POST", `/api/work-items/${work.id}/resume`, variant)).status);
        if (snapshot() !== before) throw new TypeError("wrong QA Resume identity changed held Acceptance");
      }
      const qaResumeUnchanged = snapshot() === before;
      setExecutionTaskState(database, task.id, "RUNNING");
      const changedMember = snapshot();
      const changedMemberRefusal = (await daemon.send("POST", `/api/work-items/${work.id}/resume`, qaCommand)).status;
      const changedMemberUnchanged = snapshot() === changedMember;
      setExecutionTaskState(database, task.id, "CANDIDATE_DONE");
      updateWorkItemLifecycle(database, work.id, { stage: "AWAITING_ACCEPTANCE", status: "ACTIVE", outcome: null });
      const changedStatus = snapshot();
      const changedStatusRefusal = (await daemon.send("POST", `/api/work-items/${work.id}/resume`, qaCommand)).status;
      const changedStatusUnchanged = snapshot() === changedStatus;
      updateWorkItemLifecycle(database, work.id, { stage: "AWAITING_ACCEPTANCE", status: "BLOCKED", outcome: null });
      if (snapshot() !== before) throw new TypeError("QA Resume refusal fixture did not restore exact held owner");
      runtime.activeProviderDrains.set(fixture.reviewerRunId, Promise.resolve());
      const drainRefusal = (await daemon.send("POST", path, command)).status;
      const drainUnchanged = snapshot() === before;
      runtime.activeProviderDrains.delete(fixture.reviewerRunId);
      unlinkSync(fixture.patchPath);
      const withoutPatch = snapshot();
      const proofLossResponse = await daemon.send("POST", `/api/work-items/${work.id}/resume`, qaCommand);
      const proofLossBody = OrderHttpErrorSchema.parse(await proofLossResponse.json());
      const proofLossResumeUnchanged = snapshot() === withoutPatch;
      const staleSequenceRefusal = (await daemon.send("POST", path, { ...command, expectedReviewSequence: 1 })).status;
      const staleSequenceUnchanged = snapshot() === withoutPatch;
      const accepted = (await daemon.send("POST", path, command)).status;
      const history = loadCandidateReviewEvents(database, approval.id);
      const current = getWorkItem(runtime, work.id);
      const after = snapshot();
      const duplicate = (await daemon.send("POST", path, command)).status;
      console.log(JSON.stringify({ qaResumeRefusals: qaResumeStatuses, qaResumeUnchanged,
        changedMemberRefusal, changedMemberUnchanged, changedStatusRefusal, changedStatusUnchanged,
        proofLossResumeRefusal: proofLossResponse.status, proofLossResumeCode: proofLossBody.code,
        proofLossResumeUnchanged, drainRefusal, drainUnchanged, staleSequenceRefusal, staleSequenceUnchanged,
        accepted, stage: current.stage, status: current.status,
        retainedHold: history.some((event) => event.id === hold.id && event.event.tag === "VERIFICATION_HELD"),
        returned: history.some((event) => event.event.tag === "REANALYSIS_REQUESTED" && event.sequence === 3),
        successfulTasksRetained: loadTaskStatesForApproval(database, approval.id).every(([, state]) =>
          state === "CANDIDATE_DONE" || state === "ALREADY_SATISFIED"),
        approvalCount: loadApprovals(database).length,
        returnEventCount: history.filter((event) => event.event.tag === "REANALYSIS_REQUESTED").length,
        runCountUnchanged: listRuns(runtime, work.id).length === beforeRunCount,
        duplicate, duplicateUnchanged: snapshot() === after } satisfies ApiT05HeldOutput));
    } finally {
      await daemon.stop();
    }
  } finally {
    database.close();
  }
};

const apiT05HeldResume = async (repository: string, state: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repository);
    const fixture = await seedCandidateFixture(runtime, work, approval, { realPatch: true, repositoryRoot: repository });
    const hold = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(), approvalId: approval.id, sequence: 2, occurredAt: nowIsoDateTime(),
      actor: null, event: { tag: "VERIFICATION_HELD", roundEventId: fixture.openedEventId,
        candidateHash: fixture.candidateHash, cause: "CANDIDATE_PROOF_UNAVAILABLE", detail: "retained proof needs recheck" },
    });
    storeCandidateReviewEvent(database, hold);
    updateWorkItemLifecycle(database, work.id, { stage: "AWAITING_ACCEPTANCE", status: "BLOCKED", outcome: null });
    const previous = loadCandidateReviewEvents(database, approval.id);
    const sourceBytes = readFileSync(join(repository, work.sourcePath), "utf8");
    const command = { expectedApprovalId: approval.id, expectedCandidateHash: fixture.candidateHash,
      expectedReviewSequence: 2, expectedRunEventSequence: listRuns(runtime, work.id).flatMap((member) =>
        listRunEvents(runtime, member.id)).reduce((max, event) => Math.max(max, event.sequence), 0),
      roundEventId: fixture.openedEventId, holdEventId: hold.id };
    const daemon = await openAuthenticatedDaemon(runtime);
    try {
      const qaPath = `/api/work-items/${work.id}/approvals/${approval.id}/qa-events`;
      const readSnapshot = (): string => JSON.stringify({
        workItem: getWorkItem(runtime, work.id),
        history: loadCandidateReviewEvents(database, approval.id),
        tasks: loadTaskStatesForApproval(database, approval.id),
        runs: listRuns(runtime, work.id),
        events: listRuns(runtime, work.id).flatMap((run) => listRunEvents(runtime, run.id)),
      });
      const beforeReads = readSnapshot();
      const historical = await daemon.send("GET", qaPath);
      const current = await daemon.send("GET", qaPath + "?expectedReviewSequence=2");
      const stale = await daemon.send("GET", qaPath + "?expectedReviewSequence=1");
      const foreign = await daemon.send("GET", `/api/work-items/${work.id}/approvals/${newApprovalId()}/qa-events`);
      const malformed = await daemon.send("GET", qaPath + "?expectedReviewSequence=02");
      const readOnly = readSnapshot() === beforeReads &&
        JSON.stringify(await historical.json()) === JSON.stringify(previous) &&
        JSON.stringify(await current.json()) === JSON.stringify(previous);
      const accepted = (await daemon.send("POST", `/api/work-items/${work.id}/resume`, command)).status;
      const history = loadCandidateReviewEvents(database, approval.id);
      const resumed = history.filter((event) => event.event.tag === "VERIFICATION_RESUMED");
      const exact = resumed[0];
      const exactResume = exact?.event.tag === "VERIFICATION_RESUMED" &&
        exact.sequence === 3 && exact.approvalId === approval.id && exact.actor === null &&
        exact.event.roundEventId === fixture.openedEventId &&
        exact.event.candidateHash === fixture.candidateHash && exact.event.holdEventId === hold.id;
      console.log(JSON.stringify({ historicalGet: historical.status, currentGet: current.status,
        staleGet: stale.status, foreignGet: foreign.status, malformedGet: malformed.status, readOnly, accepted,
        retainedHold: history.some((event) => event.id === hold.id && event.event.tag === "VERIFICATION_HELD"),
        priorHistoryRetained: JSON.stringify(history.slice(0, previous.length)) === JSON.stringify(previous),
        exactResume, resumedCount: resumed.length, approvalCount: loadApprovals(database).length,
        workItemIdUnchanged: getWorkItem(runtime, work.id).id === work.id,
        sourceUnchanged: readFileSync(join(repository, work.sourcePath), "utf8") === sourceBytes,
        successfulTasksRetained: loadTaskStatesForApproval(database, approval.id).every(([, member]) =>
          member === "CANDIDATE_DONE" || member === "ALREADY_SATISFIED") } satisfies ApiT05HeldResumeOutput));
    } finally {
      await daemon.stop();
    }
  } finally {
    database.close();
  }
};

const apiT05Stale = async (repository: string, state: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repository);
    const fixture = await seedCandidateFixture(runtime, work, approval, { realPatch: true, repositoryRoot: repository });
    const hold = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(), approvalId: approval.id, sequence: 2, occurredAt: nowIsoDateTime(),
      actor: null, event: { tag: "VERIFICATION_HELD", roundEventId: fixture.openedEventId,
        candidateHash: fixture.candidateHash, cause: "CANDIDATE_PROOF_UNAVAILABLE", detail: "prior proof hold" },
    });
    storeCandidateReviewEvent(database, hold);
    updateWorkItemLifecycle(database, work.id, { stage: "AWAITING_ACCEPTANCE", status: "BLOCKED", outcome: null });
    const plan = loadArtifactsForWorkItem(database, work.id).find((artifact) => artifact.role === "PLAN");
    if (plan === undefined) throw new TypeError("fixture PLAN authority missing");
    const planPath = join(repository, plan.repositoryPath);
    writeFileSync(planPath, readFileSync(planPath, "utf8") + "\nExternal PLAN material change.\n");
    const snapshot = (): string => JSON.stringify({
      item: getWorkItem(runtime, work.id), history: loadCandidateReviewEvents(database, approval.id),
      approvals: loadApprovals(database),
      tasks: loadTaskStatesForApproval(database, approval.id), runs: listRuns(runtime, work.id),
      events: listRuns(runtime, work.id).flatMap((run) => listRunEvents(runtime, run.id)),
      source: readFileSync(join(repository, work.sourcePath), "utf8"),
      plan: readFileSync(planPath, "utf8"),
    });
    const before = snapshot();
    const daemon = await openAuthenticatedDaemon(runtime);
    try {
      const path = `/api/work-items/${work.id}/reconcile-authority`;
      const command = { expectedOwner: "PLAN", expectedApprovalId: approval.id, expectedReviewSequence: 2 };
      const proofLossBeforeStale = await daemon.send("POST",
        `/api/work-items/${work.id}/approvals/${approval.id}/qa/reanalysis`,
        { expectedCandidateHash: null, expectedReviewSequence: 2, actor: "human",
          reason: "CANDIDATE_PROOF_UNAVAILABLE", findingIds: [], owner: "PLAN",
          rationale: "Attempt to bypass stale signed PLAN with a held proof-loss return" });
      const proofLossBeforeStaleBody = OrderHttpErrorSchema.parse(await proofLossBeforeStale.json());
      const proofLossBeforeStaleUnchanged = snapshot() === before;
      const wrongOwner = (await daemon.send("POST", path, { ...command, expectedOwner: "DESIGN" })).status;
      const wrongOwnerUnchanged = snapshot() === before;
      const accepted = (await daemon.send("POST", path, command)).status;
      const current = getWorkItem(runtime, work.id);
      const history = loadCandidateReviewEvents(database, approval.id);
      const runs = listRuns(runtime, work.id);
      const signedReturn = runs.flatMap((run) => listRunEvents(runtime, run.id)).some((event) =>
        event.event.tag === "STAGE_ENTRY_RECORDED" && event.event.cause.tag === "SIGNED_RETURN" &&
        event.event.cause.reason === "APPROVAL_STALE" && event.event.to === "PLAN");
      const after = snapshot();
      const duplicate = (await daemon.send("POST", path, command)).status;
      console.log(JSON.stringify({ proofLossBeforeStaleRefusal: proofLossBeforeStale.status,
        proofLossBeforeStaleCode: proofLossBeforeStaleBody.code,
        proofLossBeforeStaleOwner: proofLossBeforeStaleBody.staleAuthorityOwner,
        proofLossBeforeStaleUnchanged,
        wrongOwner, wrongOwnerUnchanged, accepted, stage: current.stage,
        status: current.status, retainedHold: history.some((event) => event.id === hold.id), signedReturn,
        successfulTasksRetained: loadTaskStatesForApproval(database, approval.id).every(([, state]) =>
          state === "CANDIDATE_DONE" || state === "ALREADY_SATISFIED"),
        duplicate, duplicateUnchanged: snapshot() === after } satisfies ApiT05StaleOutput));
    } finally {
      await daemon.stop();
    }
  } finally {
    database.close();
  }
};

const apiT05Source = async (repository: string, state: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repository);
    const fixture = await seedCandidateFixture(runtime, work, approval, { realPatch: true, repositoryRoot: repository });
    const hold = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(), approvalId: approval.id, sequence: 2, occurredAt: nowIsoDateTime(),
      actor: null, event: { tag: "VERIFICATION_HELD", roundEventId: fixture.openedEventId,
        candidateHash: fixture.candidateHash, cause: "CANDIDATE_PROOF_UNAVAILABLE", detail: "prior proof hold" },
    });
    storeCandidateReviewEvent(database, hold);
    updateWorkItemLifecycle(database, work.id, { stage: "AWAITING_ACCEPTANCE", status: "BLOCKED", outcome: null });
    const sourcePath = join(repository, work.sourcePath);
    writeFileSync(sourcePath, readFileSync(sourcePath, "utf8") + "\n");
    const snapshot = (): string => JSON.stringify({
      item: getWorkItem(runtime, work.id), history: loadCandidateReviewEvents(database, approval.id),
      tasks: loadTaskStatesForApproval(database, approval.id), runs: listRuns(runtime, work.id),
      events: listRuns(runtime, work.id).flatMap((run) => listRunEvents(runtime, run.id)),
    });
    const before = snapshot();
    const daemon = await openAuthenticatedDaemon(runtime);
    try {
      const path = "/api/work-item-sources/reconcile";
      const command = { workItemId: work.id, expectedApprovalId: approval.id, expectedReviewSequence: 2 };
      const staleSequence = (await daemon.send("POST", path, { ...command, expectedReviewSequence: 1 })).status;
      const staleUnchanged = snapshot() === before;
      const accepted = (await daemon.send("POST", path, command)).status;
      const current = getWorkItem(runtime, work.id);
      const history = loadCandidateReviewEvents(database, approval.id);
      const runs = listRuns(runtime, work.id);
      const signedReturn = runs.flatMap((run) => listRunEvents(runtime, run.id)).some((event) =>
        event.event.tag === "STAGE_ENTRY_RECORDED" && event.event.cause.tag === "SIGNED_RETURN" &&
        event.event.cause.reason === "SOURCE_AUTHORITY_CHANGED" && event.event.to === "R1");
      const after = snapshot();
      const duplicate = (await daemon.send("POST", path, command)).status;
      console.log(JSON.stringify({ staleSequence, staleUnchanged, accepted, stage: current.stage,
        status: current.status, retainedHold: history.some((event) => event.id === hold.id), signedReturn,
        successfulTasksRetained: loadTaskStatesForApproval(database, approval.id).every(([, state]) =>
          state === "CANDIDATE_DONE" || state === "ALREADY_SATISFIED"),
        duplicate, duplicateUnchanged: snapshot() === after } satisfies ApiT05SourceOutput));
    } finally {
      await daemon.stop();
    }
  } finally {
    database.close();
  }
};

const stageStartVisibility = async (repository: string, state: string, binary: string, providerStarted: string, providerRelease: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state, binary);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "stage start visibility",
      concernIds: ["shell"],
    });
    const daemon = await openAuthenticatedDaemon(runtime);
    try {
      const postStart = (body: unknown): Promise<Response> =>
        daemon.send("POST", `/api/work-items/${created.id}/runs`, body);
      const forbidden = await postStart({ mode: "AUTOMATIC" });
      const smuggled = await postStart({
        mode: "INTERACTIVE",
        acceptedDecisionEventId: "event_22222222-2222-4222-8222-222222222222",
      });
      const rejectedWithoutRun = listRuns(runtime, created.id).length === 0;
      const startPromise = postStart({ mode: "INTERACTIVE" }).then(async (response) => {
        const body: unknown = await response.json();
        if (response.status !== 201) throw new Error(`Start HTTP ${response.status} ${JSON.stringify(body)}`);
        return runIdFrom(body);
      });
      const result: { returnedBeforeRelease: boolean; runId: RunId | null } = await Promise.race([
        startPromise.then((runId) => ({ returnedBeforeRelease: true, runId })),
        Bun.sleep(15_000).then(() => ({ returnedBeforeRelease: false, runId: null as RunId | null })),
      ]);
      for (let attempt = 0; attempt < 500 && !existsSync(providerStarted); attempt += 1) {
        await Bun.sleep(10);
      }
      const visibleRun = result.runId === null ? null : getRun(runtime, result.runId);
      const startedEvent = visibleRun === null ? null : (listRunEvents(runtime, visibleRun.id)[0]?.event.tag ?? null);
      writeFileSync(providerRelease, "release");
      const runId = result.runId === null ? await startPromise : (visibleRun?.id ?? result.runId);
      await Promise.all([...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)));
      const current = getRun(runtime, runId);
      if (current.status === "RUNNING" || current.status === "WAITING_FOR_INPUT") await cancelRun(runtime, runId);
      const duplicate = await postStart({ mode: "INTERACTIVE" });
      const output: StageStartVisibilityOutput = {
        rejectedStatuses: [forbidden.status, smuggled.status],
        rejectedWithoutRun,
        duplicateStatus: duplicate.status,
        returnedBeforeRelease: result.returnedBeforeRelease,
        startedEvent: startedEvent ?? (listRunEvents(runtime, runId)[0]?.event.tag ?? null),
      };
      console.log(JSON.stringify(output));
    } finally {
      await daemon.stop();
    }
  } finally {
    database.close();
  }
};

const retryStartedFrom = (runtime: CoordinatorRuntime, run: Run | null): Record<string, unknown> | null =>
  run === null ? null : objectMap(firstEvent(runtime, run.id));

const apiT01 = async (repository: string, state: string, binary: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state, binary);
  try {
    const a = (await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "t01 initial",
      concernIds: ["shell"],
    })).id;
    const snapshot = (id: WorkItemId): string => JSON.stringify({
      item: getWorkItem(runtime, id),
      runs: listRuns(runtime, id),
      events: listRuns(runtime, id).flatMap((run) => listRunEvents(runtime, run.id)),
    });
    const daemon = await openOwnedDaemon(runtime);
    try {
      const postStart = (id: WorkItemId, body: unknown, query?: string): Promise<Response> =>
        daemon.send("POST", `/api/work-items/${id}/runs${query ?? ""}`, body);
      const initial = snapshot(a);
      daemon.owner.settingsMutationActive = true;
      const readiness = await postStart(a, { mode: "INTERACTIVE" });
      const readinessUnchanged = snapshot(a) === initial;
      daemon.owner.settingsMutationActive = false;
      const forbidden = await postStart(a, { mode: "AUTOMATIC" });
      const entryField = await postStart(a, { mode: "INTERACTIVE", entryEventId: "event_33333333-3333-4333-8333-333333333333" });
      const decisionField = await postStart(a, { mode: "INTERACTIVE", acceptedDecisionEventId: "event_22222222-2222-4222-8222-222222222222" });
      const malformed = await postStart(a, "{");
      const queryRefused = await postStart(a, { mode: "INTERACTIVE" }, "?unexpected=1");
      const foreign = await postStart("work_00000000-0000-4000-8000-000000000000" as WorkItemId, { mode: "INTERACTIVE" });
      const refusalsUnchanged = snapshot(a) === initial;
      const started = await postStart(a, { mode: "INTERACTIVE" });
      const runId = runIdFrom(await started.json());
      // The harness remedy removed the slow plugin poll, so the provider turn
      // can settle between two snapshots. Settle it first: a no-effect proof
      // must compare stable state, not race the original Start's own effects.
      await Promise.all([...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)));
      const afterStart = snapshot(a);
      const item = getWorkItem(runtime, a);
      const startedEvent = retryStartedFrom(runtime, getRun(runtime, runId));
      const readback = objectMap(await (await daemon.send("GET", `/api/work-items/${a}`)).json());
      const runsReadback: unknown = await (await daemon.send("GET", `/api/work-items/${a}/runs`)).json();
      const eventsReadback: unknown = await (await daemon.send("GET", `/api/runs/${runId}/events`)).json();
      const duplicate = await postStart(a, { mode: "INTERACTIVE" });
      const duplicateUnchanged = snapshot(a) === afterStart;
      await Promise.all([...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)));
      const failed = getRun(runtime, runId);
      const beforeRetryRefusals = snapshot(a);
      const wrongRetry = await postStart(a, {
        mode: "INTERACTIVE",
        continueFromRunId: "run_00000000-0000-4000-8000-000000000000",
        expectedAdoptedArtifactRefId: null,
      });
      const incompleteRetry = await postStart(a, { mode: "INTERACTIVE", continueFromRunId: runId });
      const refusalUnchanged = snapshot(a) === beforeRetryRefusals;
      const retry = await postStart(a, {
        mode: "INTERACTIVE",
        continueFromRunId: runId,
        expectedAdoptedArtifactRefId: null,
      });
      const retryRun = retry.status === 201 ? getRun(runtime, runIdFrom(await retry.json())) : null;
      const retryStarted = retryStartedFrom(runtime, retryRun);
      const b = (await createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "t01 terminal",
        concernIds: ["shell"],
      })).id;
      promoteIdeaToR1(database, b);
      const terminal: Run = insertRun(runtime, {
        id: newRunId(),
        workItemId: b,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "FAILED",
        attempt: 1,
        baselineCommit: "a".repeat(40),
        contextHash: sha256Text("terminal"),
        providerSessionId: null,
        terminalClassification: "PRECONDITION_FAILED",
        startedAt: nowIsoDateTime(),
        endedAt: nowIsoDateTime(),
      });
      appendRunEvent(runtime, terminal.id, {
        tag: "STAGE_STARTED",
        stage: "R1",
        mode: "INTERACTIVE",
        contextHash: terminal.contextHash,
      });
      const beforeTerminal = snapshot(b);
      const wrongTerminal = await postStart(b, {
        mode: "INTERACTIVE",
        expectedTerminalRunId: "run_00000000-0000-4000-8000-000000000000",
      });
      const wrongTerminalUnchanged = snapshot(b) === beforeTerminal;
      const independent = await postStart(b, { mode: "INTERACTIVE", expectedTerminalRunId: terminal.id });
      const independentRun = independent.status === 201 ? getRun(runtime, runIdFrom(await independent.json())) : null;
      const independentStarted = retryStartedFrom(runtime, independentRun);
      for (const id of [a, b]) {
        for (const value of listRuns(runtime, id)) {
          if (value.status === "RUNNING" || value.status === "WAITING_FOR_INPUT") await cancelRun(runtime, value.id);
        }
      }
      await Promise.all([...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)));
      for (const id of [a, b]) {
        for (const value of listRuns(runtime, id)) {
          if (runtime.activeProviders.has(value.id) || runtime.activeProviderDrains.has(value.id)) {
            await stopActiveProvider(runtime, value.id);
          }
        }
      }
      const output: ApiT01Output = {
        readiness: readiness.status,
        readinessUnchanged,
        refusals: [forbidden.status, entryField.status, decisionField.status, malformed.status, queryRefused.status, foreign.status],
        refusalsUnchanged,
        startStatus: started.status,
        runId,
        runStage: getRun(runtime, runId).stage,
        runMode: getRun(runtime, runId).mode,
        itemStage: item.stage,
        itemStatus: item.status,
        startedEvent: startedEvent as ApiT01Output["startedEvent"],
        readbackStage: text(readback, "stage"),
        runsReadback: objectArray(runsReadback).some((value) => text(value, "id") === runId),
        eventsReadback: objectArray(eventsReadback).map((value) => eventTag(field(value, "event"))),
        duplicate: duplicate.status,
        duplicateUnchanged,
        failedStatus: failed.status,
        wrongRetry: wrongRetry.status,
        incompleteRetry: incompleteRetry.status,
        retry: retry.status,
        retryContinuedFrom: "continuedFromRunId" in (retryStarted ?? {}) ? text(retryStarted, "continuedFromRunId") : null,
        retryAttempt: retryRun?.attempt ?? null,
        refusalUnchanged,
        wrongTerminal: wrongTerminal.status,
        wrongTerminalUnchanged,
        independent: independent.status,
        independentNoLink: "continuedFromRunId" in (independentStarted ?? {}) ? text(independentStarted, "continuedFromRunId") : null,
        independentAttempt: independentRun?.attempt ?? null,
      };
      console.log(JSON.stringify(output));
    } finally {
      await daemon.stop();
    }
  } finally {
    database.close();
  }
};

const apiT06 = async (repository: string, state: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state);
  try {
    const { work, approval } = await seedSignedFixture(runtime, repository);
    const b = (await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "t06 archive",
      concernIds: ["shell"],
    })).id;
    const daemon = await openOwnedDaemon(runtime);
    try {
      const snapshot = (): string => JSON.stringify({
        item: getWorkItem(runtime, work.id),
        runs: listRuns(runtime, work.id),
        events: listRuns(runtime, work.id).flatMap((run) => listRunEvents(runtime, run.id)),
        approvals: loadApprovals(database),
        source: readFileSync(join(repository, getWorkItem(runtime, work.id).sourcePath), "utf8"),
        itemB: getWorkItem(runtime, b),
        runsB: listRuns(runtime, b),
      });
      const initial = snapshot();
      const get = (path: string, extra?: Record<string, string>): Promise<Response> =>
        daemon.send("GET", path, undefined, extra);
      const current = objectMap(await (await get(`/api/work-items/${work.id}`)).json());
      const runsRead: unknown = await (await get(`/api/work-items/${work.id}/runs`)).json();
      const artifacts: unknown = await (await get(`/api/work-items/${work.id}/artifacts`)).json();
      const lifecycleArtifacts: unknown = await (await get(`/api/work-items/${work.id}/lifecycle-artifacts`)).json();
      const sourceRead = objectMap(await (await get(`/api/work-items/${work.id}/source`)).json());
      const approvalsRead: unknown = await (await get(`/api/work-items/${work.id}/approvals`)).json();
      const currentApproval = objectMap(await (await get(`/api/work-items/${work.id}/current-approval`)).json());
      const approvalArtifacts: unknown = await (await get(`/api/work-items/${work.id}/approvals/${approval.id}/artifacts`)).json();
      const terminalRun = listRuns(runtime, work.id).find((value) => value.stage === "R3" && value.status === "COMPLETED");
      if (terminalRun === undefined) throw new TypeError("fixture has no terminal R3 Run");
      const terminalEvents: unknown = await (await get(`/api/runs/${terminalRun.id}/events`)).json();
      const tasksRead: unknown = await (await get(`/api/work-items/${work.id}/tasks`)).json();
      const readsUnchanged = snapshot() === initial;
      const unauthenticated = await fetch(`${daemon.origin}/api/work-items/${work.id}`);
      const wrongOrigin = await daemon.send("PATCH", `/api/work-items/${work.id}/archive`, { expectedArchived: false, archived: true }, { origin: "http://127.0.0.1:1" });
      const malformed = await daemon.send("PATCH", `/api/work-items/${work.id}/archive`, "{");
      const unknownQuery = await get(`/api/work-items/${work.id}/tasks?unexpected=1`);
      const duplicateQuery = await get(`/api/work-items/${work.id}/approvals/${approval.id}/artifacts?taskId=x&taskId=y`);
      daemon.owner.settingsMutationActive = true;
      const readinessRefused = await daemon.send("PATCH", `/api/work-items/${work.id}/archive`, { expectedArchived: false, archived: true });
      daemon.owner.settingsMutationActive = false;
      const productiveReopen = await daemon.send("POST", `/api/work-items/${work.id}/runs`, { mode: "INTERACTIVE" });
      const refusalsUnchanged = snapshot() === initial;
      const archive = await daemon.send("PATCH", `/api/work-items/${b}/archive`, { expectedArchived: false, archived: true });
      const archived = getWorkItem(runtime, b).archived;
      const restored = await daemon.send("PATCH", `/api/work-items/${b}/archive`, { expectedArchived: true, archived: false });
      const noProductiveReopen = snapshot() === initial &&
        listRuns(runtime, b).length === 0 &&
        getWorkItem(runtime, b).stage === "IDEA" &&
        listRuns(runtime, work.id).length === objectArray(runsRead).length &&
        getWorkItem(runtime, work.id).stage === "EXECUTION";
      const output: ApiT06Output = {
        currentStage: text(current, "stage"),
        runsRead: objectArray(runsRead).length,
        artifacts: objectArray(artifacts).length,
        lifecycleArtifacts: objectArray(lifecycleArtifacts).length,
        lifecycleArtifactsExpected: (await listCurrentLifecycleArtifacts(runtime, work.id)).length,
        sourceSha256: text(sourceRead, "sha256"),
        approvals: objectArray(approvalsRead).length,
        currentApprovalId: "id" in currentApproval ? text(currentApproval, "id") : null,
        approvalArtifacts: objectArray(approvalArtifacts).length,
        terminalTags: objectArray(terminalEvents).map((value) => eventTag(field(value, "event"))),
        tasks: objectArray(tasksRead).length,
        readsUnchanged,
        statuses: [unauthenticated.status, wrongOrigin.status, malformed.status, unknownQuery.status, duplicateQuery.status, readinessRefused.status, productiveReopen.status],
        refusalsUnchanged,
        archive: archive.status,
        archived,
        restored: restored.status,
        noProductiveReopen,
      };
      console.log(JSON.stringify(output));
    } finally {
      await daemon.stop();
    }
  } finally {
    database.close();
  }
};

export type R3LostReceiptOutput = {
  precommitStatuses: number[];
  precommitUnchanged: boolean;
  receiptStatus: number;
  receiptBodyCancelled: boolean;
  acceptedDecisionId: string;
  acceptCount: number;
  ownerRunStatus: string;
  linkedCount: number;
  linkedRunStatus: string | null;
  linkedEventTags: string[];
  completionCount: number;
  conformanceCount: number;
  conformanceSelectedExact: boolean;
  entryCount: number;
  selectedArtifactId: string;
  reopenedStage: string;
  reopenedDecisionId: string;
  replayStatuses: number[];
  replayUnchanged: boolean;
  noOrphanRun: boolean;
};

const r3LostReceipt = async (repository: string, state: string, binary: string): Promise<void> => {
  const first = openRuntime(repository, state, binary);
  let workId: WorkItemId;
  let ownerRunId: RunId;
  let outcomeId: string;
  let artifactId: string;
  let expectedSequence: number;
  let precommitStatuses: number[] = [];
  let precommitUnchanged = false;
  let receiptStatus = 0;
  let receiptBodyCancelled = false;
  try {
    const work = await prepareSignoffFixture(first.runtime, repository, "change-v1", null);
    workId = work.id;
    const legacyPaths = { R1: "docs/r1.md", R2: "docs/r2.md", DESIGN: "docs/design.md", PLAN: "docs/plan.md" } as const;
    for (const stage of ["R1", "R2", "DESIGN", "PLAN"] as const) {
      const artifact = await currentFileArtifact(first.runtime, work, legacyPaths[stage],
        stage, stage === "R1" ? "P1" : stage === "R2" ? "P3" : stage === "DESIGN" ? "P6" : "P7");
      await conformStage(first.runtime, work.id, stage, artifact);
    }
    updateWorkItemLifecycle(first.database, work.id, { stage: "R3", status: "ACTIVE", outcome: null });
    const current = getWorkItem(first.runtime, work.id);
    const r3Path = workItemDocumentPath("docs/order/work-items", work.id, "R3");
    mkdirSync(dirname(join(repository, r3Path)), { recursive: true });
    writeFileSync(join(repository, r3Path), readFileSync(join(repository, "docs/r3.md")));
    const selected = await currentFileArtifact(first.runtime, current, r3Path, "R3", null);
    artifactId = selected.id;
    writeFileSync(join(dirname(binary), "binding-id"), artifactId);
    const terminalOutput = JSON.stringify([
      { tag: "AGENT_MESSAGE_FINAL", text: "The exact R3 review and selected artifact are ready for sign-off.", evidence: [] },
      { tag: "STAGE_COMPLETED", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" }, artifactRefIds: [artifactId] },
    ]);
    writeFileSync(join(dirname(binary), "ordered-outputs.json"), JSON.stringify(Array(8).fill(terminalOutput)));
    const contextState = await resolveStageContextState(first.runtime, current, "R3", true, selected);
    if (contextState.staleStage !== null) throw new TypeError("R3 fixture context is stale");
    const baseline = await resolveHeadCommit(repository);
    const prior = insertRun(first.runtime, {
      id: newRunId(), workItemId: work.id, executionTaskId: null, stage: "R3", mode: "INTERACTIVE",
      role: "STAGE", triggerEventId: null, status: "RUNNING", attempt: 1, baselineCommit: baseline,
      contextHash: contextState.context.contextHash, providerSessionId: null, terminalClassification: null,
      startedAt: nowIsoDateTime(), endedAt: null,
    });
    appendRunEvent(first.runtime, prior.id, { tag: "STAGE_STARTED", stage: "R3", mode: "INTERACTIVE", contextHash: prior.contextHash });
    const previousDraft = appendRunEvent(first.runtime, prior.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: r3Path, baseSha256: selected.sha256,
      role: "R3", authorityLayer: null, unifiedDiff: `--- a/${r3Path}\n+++ b/${r3Path}\n`,
      rationale: "already selected R3 review output", supersedesProposalEventId: null,
    });
    appendRunEvent(first.runtime, prior.id, {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: previousDraft.id,
      disposition: "ADOPTED", adoptedArtifactRefId: selected.id,
    });
    updateRun(first.runtime, prior.id, { status: "COMPLETED", endedAt: nowIsoDateTime() });
    const instruction = "# R3 receipt fixture\n";
    const run = insertRun(first.runtime, {
      id: newRunId(), workItemId: work.id, executionTaskId: null, stage: "R3", mode: "INTERACTIVE",
      role: "STAGE", triggerEventId: null, status: "RUNNING", attempt: 2, baselineCommit: baseline,
      contextHash: contextState.context.contextHash, providerSessionId: null, terminalClassification: null,
      startedAt: nowIsoDateTime(), endedAt: null,
    });
    ownerRunId = run.id;
    recordInstructionBinding(first.runtime, run, {
      workItemId: work.id, approvalId: null, executionTaskId: null, baselineCommit: baseline,
      configurationSha256: sha256Text(instruction), projectId: work.projectId,
      repositoryRoot: repository, origin: "NEW_STAGE", methods: [{
        kind: "CHANGE", stage: "R3", role: "STAGE", qa: false, projectId: work.projectId,
        repositoryRoot: repository, concerns: work.concernIds, model: providerRef,
        modelOrigin: "PROJECT_ASSIGNMENT", prompt: { id: "fixture", sha256: sha256Text(instruction), markdown: instruction },
        skills: [],
      }],
    });
    appendRunEvent(first.runtime, run.id, { tag: "STAGE_STARTED", stage: "R3", mode: "INTERACTIVE", contextHash: run.contextHash });
    appendRunEvent(first.runtime, run.id, { tag: "AGENT_MESSAGE_FINAL", text: "R3 is ready for human review.", evidence: [] });
    const proposed = appendRunEvent(first.runtime, run.id, {
      tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" },
    });
    outcomeId = proposed.id;
    expectedSequence = proposed.sequence;
    const snapshot = (): string => JSON.stringify({
      item: getWorkItem(first.runtime, work.id), runs: listRuns(first.runtime, work.id),
      events: listRuns(first.runtime, work.id).flatMap((member) => listRunEvents(first.runtime, member.id)),
      artifacts: loadArtifactsForWorkItem(first.database, work.id),
      bytes: readFileSync(join(repository, r3Path)).toString("base64"),
    });
    const daemon = await openAuthenticatedDaemon(first.runtime);
    try {
      const body = (sequence: number, runId: string, chosenId: string): unknown => ({
        expectedStage: "R3", expectedRunId: runId, expectedRunEventSequence: sequence,
        decision: { tag: "ACCEPT", outcomeEventId: proposed.id, target: { tag: "ARTIFACT", artifactRefId: chosenId } },
      });
      const before = snapshot();
      precommitStatuses = [
        (await daemon.send("POST", `/api/work-items/${work.id}/stage-decision`, body(expectedSequence - 1, run.id, artifactId))).status,
        (await daemon.send("POST", `/api/work-items/${work.id}/stage-decision`, body(expectedSequence, newRunId(), artifactId))).status,
        (await daemon.send("POST", `/api/work-items/${work.id}/stage-decision`, body(expectedSequence, run.id, newArtifactRefId()))).status,
      ];
      precommitUnchanged = snapshot() === before;
      const response = await daemon.send("POST", `/api/work-items/${work.id}/stage-decision`,
        body(expectedSequence, run.id, artifactId));
      receiptStatus = response.status;
      if (receiptStatus !== 200) throw new TypeError("R3 ACCEPT fixture refused: " + await response.text());
      // The real HTTP request has reached onCommitted, but the client drops
      // its response body before reading the decision receipt.
      if (response.body !== null) { await response.body.cancel(); receiptBodyCancelled = true; }
      for (let attempt = 0; attempt < 250; attempt++) {
        const history = listRuns(first.runtime, work.id).flatMap((member) => listRunEvents(first.runtime, member.id));
        if (getWorkItem(first.runtime, work.id).stage === "AWAITING_SIGNOFF" &&
          history.some((event) => event.event.tag === "CONFORMANCE_PASSED" && event.event.stage === "R3")) break;
        await Bun.sleep(20);
      }
    } finally { await daemon.stop(); }
  } finally { first.database.close(); }
  const reopened = openRuntime(repository, state, binary);
  try {
    await recoverInterruptedRuns(reopened.runtime);
    const all = () => listRuns(reopened.runtime, workId).flatMap((member) => listRunEvents(reopened.runtime, member.id));
    const accepted = all().filter((event) => event.event.tag === "STAGE_DECISION_RECORDED" &&
      event.event.decision.tag === "ACCEPT" && event.runId === ownerRunId);
    const decision = accepted[0];
    if (decision === undefined) throw new TypeError("lost R3 response has no durable decision: " +
      JSON.stringify({ precommitStatuses, precommitUnchanged, receiptStatus,
        events: all().filter((event) => event.runId === ownerRunId).map((event) => event.event.tag) }));
    const linked = all().filter((event) => event.event.tag === "STAGE_STARTED" &&
      "acceptedDecisionEventId" in event.event && event.event.acceptedDecisionEventId === decision.id);
    const completion = all().filter((event) => event.event.tag === "STAGE_COMPLETED" && event.event.completion.stage === "R3");
    const entries = all().filter((event) => event.event.tag === "STAGE_ENTRY_RECORDED" &&
      event.event.cause.tag === "CONFORMANCE" && event.event.from === "R3");
    const conformance = all().filter((event) => event.event.tag === "CONFORMANCE_PASSED" &&
      event.event.stage === "R3" && event.runId === linked[0]?.runId);
    const beforeReplay = JSON.stringify({ item: getWorkItem(reopened.runtime, workId),
      runs: listRuns(reopened.runtime, workId), events: all(), artifacts: loadArtifactsForWorkItem(reopened.database, workId),
      bytes: readFileSync(join(repository, workItemDocumentPath("docs/order/work-items", workId, "R3"))).toString("base64") });
    const daemon = await openAuthenticatedDaemon(reopened.runtime);
    let replayStatuses: number[];
    try {
      const replay = (sequence: number, runId: string): unknown => ({
        expectedStage: "R3", expectedRunId: runId, expectedRunEventSequence: sequence,
        decision: { tag: "ACCEPT", outcomeEventId: outcomeId,
          target: { tag: "ARTIFACT", artifactRefId: artifactId } },
      });
      replayStatuses = [
        (await daemon.send("POST", `/api/work-items/${workId}/stage-decision`, replay(expectedSequence, ownerRunId))).status,
        (await daemon.send("POST", `/api/work-items/${workId}/stage-decision`, replay(expectedSequence, newRunId()))).status,
      ];
    } finally { await daemon.stop(); }
    const afterReplay = JSON.stringify({ item: getWorkItem(reopened.runtime, workId),
      runs: listRuns(reopened.runtime, workId), events: all(), artifacts: loadArtifactsForWorkItem(reopened.database, workId),
      bytes: readFileSync(join(repository, workItemDocumentPath("docs/order/work-items", workId, "R3"))).toString("base64") });
    console.log(JSON.stringify({ precommitStatuses, precommitUnchanged, receiptStatus, receiptBodyCancelled,
      acceptedDecisionId: decision.id, acceptCount: accepted.length,
      ownerRunStatus: getRun(reopened.runtime, ownerRunId).status, linkedCount: linked.length,
      linkedRunStatus: linked[0] === undefined ? null : getRun(reopened.runtime, linked[0].runId).status,
      linkedEventTags: linked[0] === undefined ? [] : listRunEvents(reopened.runtime, linked[0].runId).map((event) => event.event.tag),
      completionCount: completion.length, conformanceCount: conformance.length,
      conformanceSelectedExact: conformance.length === 1 && conformance[0]?.event.tag === "CONFORMANCE_PASSED" &&
        conformance[0].event.outputArtifactRefIds.length === 1 && conformance[0].event.outputArtifactRefIds[0] === artifactId,
      entryCount: entries.length, selectedArtifactId: artifactId,
      reopenedStage: getWorkItem(reopened.runtime, workId).stage, reopenedDecisionId: decision.id,
      replayStatuses, replayUnchanged: beforeReplay === afterReplay,
      noOrphanRun: listRuns(reopened.runtime, workId).filter((member) => member.stage === "R3")
        .every((member) => member.status === "COMPLETED" || member.status === "FAILED" ||
          member.status === "BLOCKED" || member.status === "CANCELLED"),
    } satisfies R3LostReceiptOutput));
  } finally { reopened.database.close(); }
};

const apiT02 = async (repository: string, state: string, binary: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state, binary);
  try {
    const path = await import("node:path");
    const instruction = "# Fixture instruction\n";
    const instructionHash = sha256Text(instruction);
    const mkdirTarget = (target: string): void => {
      mkdirSync(dirname(join(repository, target)), { recursive: true });
    };
    const makeRun = (stage: { work: WorkItemId; name: string; baseline: string }): Run => {
      const item = getWorkItem(runtime, stage.work);
      const run = insertRun(runtime, {
        id: newRunId(),
        workItemId: item.id,
        executionTaskId: null,
        stage: stage.name as Run["stage"],
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: 1,
        baselineCommit: stage.baseline,
        contextHash: sha256Text(`${stage.name} context`),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: nowIsoDateTime(),
        endedAt: null,
      });
      recordInstructionBinding(runtime, run, {
        workItemId: item.id,
        approvalId: null,
        executionTaskId: null,
        baselineCommit: stage.baseline,
        configurationSha256: instructionHash,
        projectId: item.projectId,
        repositoryRoot: item.repositoryRoot,
        origin: "NEW_STAGE",
        methods: [{
          kind: "CHANGE",
          stage: stage.name as "R1",
          role: "STAGE",
          qa: false,
          projectId: item.projectId,
          repositoryRoot: item.repositoryRoot,
          concerns: item.concernIds,
          model: providerRef,
          modelOrigin: "PROJECT_ASSIGNMENT",
          prompt: { id: "fixture", sha256: instructionHash, markdown: instruction },
          skills: [],
        }],
      });
      appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage: stage.name as "R1", mode: "INTERACTIVE", contextHash: run.contextHash });
      return run;
    };
    const createStage = async (title: string, stageName: string): Promise<{ work: WorkItemId; name: string; baseline: string }> => {
      const created = await createWorkItem(runtime, { projectId: "fixture", schemaId: "change-v1", title, concernIds: ["shell"] });
      promoteIdeaToR1(database, created.id);
      if (stageName !== "R1") updateWorkItemLifecycle(database, created.id, { stage: stageName as "R2", status: "ACTIVE", outcome: null });
      return { work: created.id, name: stageName, baseline: await resolveHeadCommit(repository) };
    };
    const a = await createStage("t02 accept", "R1");
    const targetA = workItemDocumentPath("docs/order/work-items", a.work, "R1");
    mkdirTarget(targetA);
    const oldA = "# R1 base\n";
    writeFileSync(join(repository, targetA), oldA);
    const runA = makeRun(a);
    const diffA = `--- a/${targetA}\n+++ b/${targetA}\n@@ -1 +1 @@\n-# R1 base\n+# R1 accepted\n`;
    appendRunEvent(runtime, runA.id, {
      tag: "AGENT_MESSAGE_FINAL",
      text: "The exact Research draft and outcome are ready for human review.",
      evidence: [],
    });
    const proposalA = appendRunEvent(runtime, runA.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: targetA,
      baseSha256: sha256Text(oldA),
      role: "R1",
      authorityLayer: null,
      unifiedDiff: diffA,
      rationale: "first draft",
      supersedesProposalEventId: null,
    });
    const outcomeA = appendRunEvent(runtime, runA.id, { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } });
    const seqA = listRunEvents(runtime, runA.id).at(-1)?.sequence;
    if (seqA === undefined) throw new TypeError("missing event sequence");
    const snapA = (): string => JSON.stringify({
      item: getWorkItem(runtime, a.work),
      runs: listRuns(runtime, a.work),
      events: listRuns(runtime, a.work).flatMap((run) => listRunEvents(runtime, run.id)),
      artifacts: loadArtifactsForWorkItem(database, a.work),
      bytes: readFileSync(join(repository, targetA), "utf8"),
    });
    const b = await createStage("t02 reject", "R1");
    const targetB = workItemDocumentPath("docs/order/work-items", b.work, "R1");
    mkdirTarget(targetB);
    const oldB = "# reject base\n";
    writeFileSync(join(repository, targetB), oldB);
    const runB = makeRun(b);
    appendRunEvent(runtime, runB.id, {
      tag: "AGENT_MESSAGE_FINAL",
      text: "The proposed Research draft is ready for explicit rejection.",
      evidence: [],
    });
    const proposalB = appendRunEvent(runtime, runB.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: targetB,
      baseSha256: sha256Text("wrong applicability base"),
      role: "R1",
      authorityLayer: null,
      unifiedDiff: `--- a/${targetB}\n+++ b/${targetB}\n@@ -1 +1 @@\n-# reject base\n+# rejected\n`,
      rationale: "not applicable",
      supersedesProposalEventId: null,
    });
    const snapB = (): string => JSON.stringify({
      item: getWorkItem(runtime, b.work),
      runs: listRuns(runtime, b.work),
      events: listRuns(runtime, b.work).flatMap((run) => listRunEvents(runtime, run.id)),
      bytes: readFileSync(join(repository, targetB), "utf8"),
    });
    const c = await createStage("t02 pending Save versus ACCEPT", "R1");
    const targetC = workItemDocumentPath("docs/order/work-items", c.work, "R1");
    mkdirTarget(targetC);
    const oldC = "# pending base\n";
    writeFileSync(join(repository, targetC), oldC);
    const runC = makeRun(c);
    appendRunEvent(runtime, runC.id, {
      tag: "AGENT_MESSAGE_FINAL", text: "Research is ready for consent.", evidence: [],
    });
    const proposalC = appendRunEvent(runtime, runC.id, {
      tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: targetC, baseSha256: sha256Text(oldC),
      role: "R1", authorityLayer: null,
      unifiedDiff: `--- a/${targetC}\n+++ b/${targetC}\n@@ -1 +1 @@\n-# pending base\n+# updated\n`,
      rationale: "proposed while Save is pending", supersedesProposalEventId: null,
    });
    const outcomeC = appendRunEvent(runtime, runC.id, {
      tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" },
    });
    const beforeSaveSequence = listRunEvents(runtime, runC.id).at(-1)?.sequence;
    if (beforeSaveSequence === undefined) throw new TypeError("pending Save lacks Run sequence");
    appendRunEvent(runtime, runC.id, {
      tag: "STAGE_SAVE_REQUESTED", entryEventId: null, owningStage: "R1",
      target: { tag: "SOURCE" }, baseSha256: getWorkItem(runtime, c.work).sourceSha256,
      postimageSha256: sha256Text("pending source update"),
      expectedRunId: runC.id, expectedRunEventSequence: beforeSaveSequence,
      discardProposalEventId: proposalC.id,
    });
    const pendingSequence = listRunEvents(runtime, runC.id).at(-1)?.sequence;
    if (pendingSequence === undefined) throw new TypeError("pending Save has no final sequence");
    const snapC = (): string => JSON.stringify({
      item: getWorkItem(runtime, c.work),
      runs: listRuns(runtime, c.work),
      events: listRuns(runtime, c.work).flatMap((run) => listRunEvents(runtime, run.id)),
      bytes: readFileSync(join(repository, targetC), "utf8"),
    });
    const daemon = await openAuthenticatedDaemon(runtime);
    try {
      const beforeA = snapA();
      const directAdopt = await daemon.send("POST", `/api/run-events/${proposalA.id}/adopt`, {});
      const decision = (
        sequence: number, runId: string | RunId, proposalEventId: string, outcomeEventId = outcomeA.id,
      ): unknown => ({
        expectedStage: "R1",
        expectedRunId: runId,
        expectedRunEventSequence: sequence,
        decision: { tag: "ACCEPT", outcomeEventId, target: { tag: "PROPOSAL", proposalEventId } },
      });
      const staleDecision = await daemon.send("POST", `/api/work-items/${a.work}/stage-decision`, decision(seqA - 1, runA.id, proposalA.id));
      const foreignDecision = await daemon.send("POST", `/api/work-items/${a.work}/stage-decision`, decision(seqA, "run_00000000-0000-4000-8000-000000000000", proposalA.id));
      const foreignProposal = await daemon.send("POST", `/api/work-items/${a.work}/stage-decision`, decision(seqA, runA.id, "event_00000000-0000-4000-8000-000000000000"));
      const malformedDecision = await daemon.send("POST", `/api/work-items/${a.work}/stage-decision`, "{");
      const aUnchanged = snapA() === beforeA;
      const beforeC = snapC();
      const pendingSaveAccept = await daemon.send(
        "POST", `/api/work-items/${c.work}/stage-decision`,
        decision(pendingSequence, runC.id, proposalC.id, outcomeC.id),
      );
      const pendingSaveAcceptUnchanged = snapC() === beforeC;
      const accept = await daemon.send("POST", `/api/work-items/${a.work}/stage-decision`, decision(seqA, runA.id, proposalA.id));
      const decisionBody = objectMap(await accept.json());
      // The HTTP receipt is the committed human decision; publication is an
      // independent admitted effect. Observe its persisted intent/disposition
      // rather than assuming they are synchronous with the HTTP response.
      let eventsA = listRunEvents(runtime, runA.id).map((value) => value.event);
      for (let attempt = 0; attempt < 500; attempt++) {
        if (eventsA.some((value) => value.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED") &&
            eventsA.some((value) => value.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED")) break;
        await Bun.sleep(20);
        eventsA = listRunEvents(runtime, runA.id).map((value) => value.event);
      }
      const intent = eventsA.find((value) => value.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED");
      const disposition = eventsA.find((value) => value.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED");
      const afterAccept = snapA();
      const duplicateAccept = await daemon.send("POST", `/api/work-items/${a.work}/stage-decision`, decision(seqA, runA.id, proposalA.id));
      const duplicateUnchanged = snapA() === afterAccept;
      const beforeAcceptedCancel = snapA();
      const acceptedCancel = await daemon.send("POST", `/api/runs/${runA.id}/cancel`, {});
      const acceptedCancelUnchanged = snapA() === beforeAcceptedCancel;
      const beforeB = snapB();
      const reject = await daemon.send("POST", `/api/run-events/${proposalB.id}/reject`, {});
      const rejected = listRunEvents(runtime, runB.id).map((value) => value.event)
        .find((value) => value.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED");
      const afterReject = snapB();
      const duplicateReject = await daemon.send("POST", `/api/run-events/${proposalB.id}/reject`, {});
      const duplicateRejectUnchanged = snapB() === afterReject;
      const governanceProposal = appendRunEvent(runtime, runB.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: targetB,
        baseSha256: sha256Text(oldB),
        role: "GOVERNANCE",
        authorityLayer: "P2",
        unifiedDiff: `--- a/${targetB}\n+++ b/${targetB}\n@@ -1 +1 @@\n-# reject base\n+# governance\n`,
        rationale: "separate governance consent",
        supersedesProposalEventId: null,
      });
      const beforeGovernanceAdopt = snapB();
      const governanceAdopt = await daemon.send("POST", `/api/run-events/${governanceProposal.id}/adopt`, {});
      const governanceUnchanged = snapB() === beforeGovernanceAdopt;
      // Cancel only the independently admitted B operator Run. The accepted
      // conformance successor of A is not an operator cleanup target.
      const cancelPending = await daemon.send("POST", `/api/runs/${runB.id}/cancel`, {});
      const cancelledRunStatus = getRun(runtime, runB.id).status;
      const cancelledGovernanceDraft = listRunEvents(runtime, runB.id).some(
        (event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
          event.event.proposalEventId === governanceProposal.id &&
          event.event.disposition === "REJECTED" &&
          event.event.adoptedArtifactRefId === null,
      );
      const cancelledMaterialUnchanged = readFileSync(join(repository, targetB), "utf8") === oldB;
      const decisionEvent = "event" in decisionBody ? objectMap(decisionBody.event) : null;
      const adoptedArtifactId = disposition !== undefined && disposition.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
        ? disposition.adoptedArtifactRefId : null;
      const selectedArtifact = loadArtifactsForWorkItem(database, a.work).find((artifact) => artifact.id === adoptedArtifactId);
      const output: ApiT02Output = {
        directAdopt: directAdopt.status,
        aUnchanged,
        decisionRefusals: [staleDecision.status, foreignDecision.status, foreignProposal.status, malformedDecision.status],
        accept: accept.status,
        decisionTag: decisionEvent === null ? null : text(decisionEvent, "tag"),
        decisionStage: decisionEvent === null ? null : (("owningStage" in decisionEvent) ? text(decisionEvent, "owningStage") : null),
        intentDecisionId: intent === undefined ? null : (("stageDecisionEventId" in intent) ? text(intent, "stageDecisionEventId") : null),
        decisionId: "id" in decisionBody ? text(decisionBody, "id") : null,
        disposition: disposition === undefined ? null : (("disposition" in disposition) ? text(disposition, "disposition") : null),
        acceptCount: listRunEvents(runtime, runA.id).filter((event) => event.event.tag === "STAGE_DECISION_RECORDED" &&
          event.event.decision.tag === "ACCEPT").length,
        adoptedArtifactId,
        adoptedArtifactMatchesSelected: selectedArtifact?.role === "R1" &&
          selectedArtifact.repositoryPath === targetA && selectedArtifact.sha256 === sha256Text("# R1 accepted\n"),
        acceptedCancel: acceptedCancel.status,
        acceptedCancelUnchanged,
        bytesA: readFileSync(join(repository, targetA), "utf8"),
        duplicateAccept: duplicateAccept.status,
        duplicateUnchanged,
        reject: reject.status,
        rejectedDisposition: rejected === undefined ? null : (("disposition" in rejected) ? text(rejected, "disposition") : null),
        rejectedProposal: rejected !== undefined && field(rejected, "proposalEventId") === proposalB.id,
        bytesB: readFileSync(join(repository, targetB), "utf8"),
        beforeBUnchanged: beforeB === JSON.stringify({
          item: getWorkItem(runtime, b.work),
          runs: listRuns(runtime, b.work),
          events: listRuns(runtime, b.work).flatMap((run) => listRunEvents(runtime, run.id)),
          bytes: oldB,
        }),
        duplicateReject: duplicateReject.status,
        duplicateRejectUnchanged,
        governanceAdopt: governanceAdopt.status,
        governanceUnchanged,
        cancelPending: cancelPending.status,
        cancelledRunStatus,
        cancelledGovernanceDraft,
        cancelledMaterialUnchanged,
        pendingSaveAcceptStatus: pendingSaveAccept.status,
        pendingSaveAcceptUnchanged,
      };
      console.log(JSON.stringify(output));
    } finally {
      await daemon.stop();
    }
  } finally {
    database.close();
  }
};

const apiT04Authority = async (
  repository: string,
  state: string,
  mode: "PENDING" | "NONE" | "ADOPTION" | "UNSETTLED" | "RESTORED" | "SAVE" | "ACCEPT" | "SOURCE" | "UNDRAINED",
): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state);
  try {
    const prepared = await prepareSignoffFixture(runtime, repository, "change-v1", null);
    const research = loadArtifactsForWorkItem(database, prepared.id).find((artifact) => artifact.role === "R1");
    if (research === undefined) throw new TypeError("exact R1 prerequisite artifact missing");
    await conformStage(runtime, prepared.id, "R1", research);
    updateWorkItemLifecycle(database, prepared.id, { stage: "R2", status: "ACTIVE", outcome: null });
    const owner = getWorkItem(runtime, prepared.id);
    const context = await resolveStageContextState(runtime, owner, "R2", false);
    if (context.staleStage !== null) throw new TypeError("fixture R2 starts with stale upstream authority");
    const run = insertRun(runtime, {
      id: newRunId(), workItemId: prepared.id, executionTaskId: null, stage: "R2",
      mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
      status: "RUNNING", attempt: 1, baselineCommit: await resolveHeadCommit(repository),
      contextHash: context.context.contextHash, providerSessionId: null,
      terminalClassification: null, startedAt: nowIsoDateTime(), endedAt: null,
    });
    appendRunEvent(runtime, run.id, {
      tag: "STAGE_STARTED", stage: "R2", mode: "INTERACTIVE", contextHash: run.contextHash,
    });
    let headId: string | null = null;
    if (mode !== "NONE") {
      const target = workItemDocumentPath("docs/order/work-items", owner.id, "R2");
      const draft = appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: target, baseSha256: null,
        role: "R2", authorityLayer: null, rationale: "Review updated requirements",
        unifiedDiff: `--- a/${target}\n+++ b/${target}\n@@ -1 +1 @@\n-old\n+new\n`,
        supersedesProposalEventId: null,
      });
      headId = draft.id;
      if (mode === "ADOPTION") {
        appendRunEvent(runtime, run.id, { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: draft.id });
      }
    }
    if (mode !== "UNSETTLED")
      appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL", text: "Requirements are ready.", evidence: [] });
    if (mode === "SAVE") {
      const prefix = listRunEvents(runtime, run.id).at(-1)?.sequence;
      if (prefix === undefined || headId === null) throw new TypeError("pending Save lacks exact draft head");
      appendRunEvent(runtime, run.id, {
        tag: "STAGE_SAVE_REQUESTED", entryEventId: null, owningStage: "R2",
        target: { tag: "SOURCE" }, baseSha256: owner.sourceSha256,
        postimageSha256: sha256Text("pending source postimage"),
        expectedRunId: run.id, expectedRunEventSequence: prefix,
        discardProposalEventId: headId,
      });
    }
    if (mode === "ACCEPT") {
      if (headId === null) throw new TypeError("accepted decision lacks exact draft head");
      const outcome = appendRunEvent(runtime, run.id, {
        tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R2", outcome: "ACCEPTED" },
      });
      appendRunEvent(runtime, run.id, {
        tag: "STAGE_DECISION_RECORDED", owningStage: "R2",
        decision: { tag: "ACCEPT", outcomeEventId: outcome.id,
          target: { tag: "PROPOSAL", proposalEventId: headId } },
      });
    }
    const researchPath = join(repository, research.repositoryPath);
    const previousBytes = readFileSync(researchPath);
    writeFileSync(researchPath, Buffer.concat([previousBytes, Buffer.from("\nStale R1 revision.\n")]));
    const initiallyStale = (await resolveStageContextState(runtime, owner, "R2", false)).staleStage;
    if (mode === "RESTORED") writeFileSync(researchPath, previousBytes);
    const sourcePath = join(repository, owner.sourcePath);
    if (mode === "SOURCE") writeFileSync(sourcePath, readFileSync(sourcePath, "utf8") + "\n");
    const snapshot = (): string => JSON.stringify({
      item: getWorkItem(runtime, owner.id), runs: listRuns(runtime, owner.id),
      events: listRuns(runtime, owner.id).flatMap((member) => listRunEvents(runtime, member.id)),
      bytes: readFileSync(researchPath).toString("base64"),
      source: readFileSync(sourcePath).toString("base64"),
    });
    const before = snapshot();
    const daemon = await openAuthenticatedDaemon(runtime);
    try {
      const command = { expectedOwner: "R1", expectedStage: "R2", expectedRunId: run.id };
      const path = `/api/work-items/${owner.id}/reconcile-authority`;
      const wrongOwner = (await daemon.send("POST", path, { ...command, expectedOwner: "DESIGN" })).status;
      const wrongStage = (await daemon.send("POST", path, { ...command, expectedStage: "PLAN" })).status;
      const wrongRun = (await daemon.send("POST", path, { ...command, expectedRunId: newRunId() })).status;
      const preflightUnchanged = snapshot() === before;
      if (mode === "UNDRAINED") runtime.activeProviderDrains.set(run.id, Promise.resolve());
      const response = await daemon.send("POST", path, command);
      if (mode === "UNDRAINED") runtime.activeProviderDrains.delete(run.id);
      const refusedUnchanged = response.status !== 200 ? snapshot() === before : true;
      const events = listRunEvents(runtime, run.id);
      const current = getWorkItem(runtime, owner.id);
      const status = getRun(runtime, run.id).status;
      const disposition = events.filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        event.event.proposalEventId === headId && event.event.disposition === "REJECTED");
      const entries = events.filter((event) => event.event.tag === "STAGE_ENTRY_RECORDED" &&
        event.event.cause.tag === "AUTHORITY_CHANGED" && event.event.to === "R1");
      const after = snapshot();
      const duplicate = response.status === 200 ? (await daemon.send("POST", path, command)).status : null;
      const duplicateUnchanged = duplicate === null || snapshot() === after;
      const wake = response.status === 200 ? await wakePendingStageEntry(runtime, owner.id) : null;
      const repeatWake = response.status === 200 ? await wakePendingStageEntry(runtime, owner.id) : null;
      const wakeStarts = entries.flatMap((entry) => listRuns(runtime, owner.id).flatMap((member) =>
        listRunEvents(runtime, member.id).filter((event) => event.event.tag === "STAGE_STARTED" &&
          "entryEventId" in event.event && event.event.entryEventId === entry.id && event.event.initialEntry === true)));
      console.log(JSON.stringify({
        mode, initiallyStale, status: response.status, refusedUnchanged,
        preflightRefusals: [wrongOwner, wrongStage, wrongRun], preflightUnchanged,
        stage: current.stage, runStatus: status,
        rejectedCurrentHead: disposition.length,
        dispositionOnCreatingRun: disposition.every((event) => event.runId === run.id),
        authorityEntries: entries.length,
        causalEntryOnCreatingRun: entries.every((event) => event.runId === run.id &&
          event.event.tag === "STAGE_ENTRY_RECORDED" && event.event.from === "R2" &&
          event.event.cause.tag === "AUTHORITY_CHANGED"),
        sourceUnchanged: readFileSync(sourcePath).toString("base64") === JSON.parse(before).source,
        duplicate, duplicateUnchanged,
        wakeRunId: wake?.id ?? null,
        wakeStarts: wakeStarts.length,
        wakeBindsEntry: wakeStarts.length === 1 && wakeStarts[0]?.runId === wake?.id,
        repeatWakeRefused: repeatWake === null,
      } satisfies ApiT04AuthorityOutput));
    } finally { await daemon.stop(); }
  } finally { database.close(); }
};

const apiT04 = async (repository: string, state: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state);
  try {
    const instruction = "# Fixture instruction\n";
    const instructionHash = sha256Text(instruction);
    const createOpenR1 = async (title: string): Promise<{
      work: WorkItemId;
      item: WorkItem;
      run: Run;
      target: string;
      earlier: string;
      draft: string;
      prefix: number;
    }> => {
      const created = await createWorkItem(runtime, { projectId: "fixture", schemaId: "change-v1", title, concernIds: ["shell"] });
      promoteIdeaToR1(database, created.id);
      const item = getWorkItem(runtime, created.id);
      const target = workItemDocumentPath("docs/order/work-items", item.id, "R1");
      mkdirSync(dirname(join(repository, target)), { recursive: true });
      writeFileSync(join(repository, target), "# R1 base\n");
      const run = insertRun(runtime, {
        id: newRunId(),
        workItemId: item.id,
        executionTaskId: null,
        stage: "R1",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: 1,
        baselineCommit: await resolveHeadCommit(repository),
        contextHash: sha256Text("R1 context"),
        providerSessionId: null,
        terminalClassification: null,
        startedAt: nowIsoDateTime(),
        endedAt: null,
      });
      recordInstructionBinding(runtime, run, {
        workItemId: item.id,
        approvalId: null,
        executionTaskId: null,
        baselineCommit: run.baselineCommit,
        configurationSha256: instructionHash,
        projectId: item.projectId,
        repositoryRoot: item.repositoryRoot,
        origin: "NEW_STAGE",
        methods: [{
          kind: "CHANGE",
          stage: "R1",
          role: "STAGE",
          qa: false,
          projectId: item.projectId,
          repositoryRoot: item.repositoryRoot,
          concerns: item.concernIds,
          model: providerRef,
          modelOrigin: "PROJECT_ASSIGNMENT",
          prompt: { id: "fixture", sha256: instructionHash, markdown: instruction },
          skills: [],
        }],
      });
      const append = (event: Parameters<typeof appendRunEvent>[2]) => appendRunEvent(runtime, run.id, event);
      append({ tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: run.contextHash });
      const earlier = append({
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: target,
        baseSha256: sha256Text("# R1 base\n"),
        role: "R1",
        authorityLayer: null,
        unifiedDiff: `--- a/${target}\n+++ b/${target}\n@@ -1 +1 @@\n-# R1 base\n+# earlier\n`,
        rationale: "earlier",
        supersedesProposalEventId: null,
      });
      append({ tag: "ARTIFACT_PROPOSAL_DISPOSITIONED", proposalEventId: earlier.id, disposition: "REJECTED", adoptedArtifactRefId: null });
      const draft = append({
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: target,
        baseSha256: sha256Text("# R1 base\n"),
        role: "R1",
        authorityLayer: null,
        unifiedDiff: `--- a/${target}\n+++ b/${target}\n@@ -1 +1 @@\n-# R1 base\n+# current\n`,
        rationale: "current",
        supersedesProposalEventId: earlier.id,
      });
      append({ tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Research input?" });
      append({
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: listRunEvents(runtime, run.id).at(-1)?.id ?? newRunId(),
        text: "resolved",
      });
      append({ tag: "AGENT_MESSAGE_FINAL", text: "research observed", evidence: [] });
      const prefix = listRunEvents(runtime, run.id).at(-1)?.sequence;
      if (prefix === undefined) throw new TypeError("missing event prefix");
      return { work: item.id, item, run, target, earlier: earlier.id, draft: draft.id, prefix };
    };
    const a = await createOpenR1("t04 save");
    const source = (await getWorkItemSource(runtime, a.work)).markdown;
    const parsed = parseWorkItemSourceMarkdown(a.item.sourcePath, sha256Text(source), source);
    const changedBody = parsed.bodyMarkdown.replace(
      "## Requested outcome\n\n",
      "## Requested outcome\n\nChanged research outcome.\n\n",
    );
    const snap = async (value: { work: WorkItemId }): Promise<string> => JSON.stringify({
      item: getWorkItem(runtime, value.work),
      runs: listRuns(runtime, value.work),
      events: listRuns(runtime, value.work).flatMap((run) => listRunEvents(runtime, run.id)),
      source: (await getWorkItemSource(runtime, value.work)).markdown,
    });
    const daemon = await openAuthenticatedDaemon(runtime);
    try {
      const putBody = (value: { work: WorkItemId }, body: unknown): Promise<Response> =>
        daemon.send("PUT", `/api/work-items/${value.work}/source/body`, body);
      const fence = (value: typeof a, expectedSha: string, body: string, extra?: Record<string, unknown>): unknown => ({
        expectedSha256: sha256Text(expectedSha),
        bodyMarkdown: body,
        expectedStage: "R1",
        expectedRunId: value.run.id,
        expectedRunEventSequence: value.prefix,
        discardProposalEventId: value.draft,
        ...(extra ?? {}),
      });
      const fenceA = (extra?: Record<string, unknown>): unknown => fence(a, source, changedBody, extra);
      const before = await snap(a);
      const stale = await putBody(a, { ...objectMap(fenceA()), expectedSha256: sha256Text("wrong") });
      const staleTag = text(await stale.json(), "tag");
      const wrongSequence = await putBody(a, fenceA({ expectedRunEventSequence: a.prefix - 1 }));
      const wrongDiscard = await putBody(a, fenceA({ discardProposalEventId: a.earlier }));
      const unfenced = await putBody(a, { expectedSha256: sha256Text(source), bodyMarkdown: "# changed body\n" });
      const refusalsUnchanged = (await snap(a)) === before;
      const saved = await putBody(a, fenceA());
      const savedBody = objectMap(await saved.json());
      const savedError = saved.status === 200 ? null : `${("code" in savedBody) ? text(savedBody, "code") : "?"}: ${("message" in savedBody) ? text(savedBody, "message") : "?"}`;
      const requests = listRuns(runtime, a.work).flatMap((run) => listRunEvents(runtime, run.id))
        .filter((event) => event.event.tag === "STAGE_SAVE_REQUESTED");
      const dispositions = listRuns(runtime, a.work).flatMap((run) => listRunEvents(runtime, run.id))
        .filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED");
      const attentionBefore = runtime.repositorySourceAttention.has(repository);
      const reconcile = await daemon.send("POST", "/api/work-item-sources/reconcile", {
        workItemId: a.work,
        expectedSaveRequestEventId: requests[0]?.id ?? null,
      });
      const attentionAfter = runtime.repositorySourceAttention.has(repository);
      const reconcileBody = objectMap(await reconcile.json());
      const updatedSource = (await getWorkItemSource(runtime, a.work)).markdown;
      // A separate real STAGE owner holds a durable pending Save. A public
      // linked Start may not consume that Run before Save settles or aborts.
      const pending = await createOpenR1("pending Start fence");
      appendRunEvent(runtime, pending.run.id, {
        tag: "STAGE_SAVE_REQUESTED", entryEventId: null, owningStage: "R1",
        target: { tag: "SOURCE" }, baseSha256: pending.item.sourceSha256,
        postimageSha256: sha256Text("pending source postimage"),
        expectedRunId: pending.run.id, expectedRunEventSequence: pending.prefix,
        discardProposalEventId: pending.draft,
      });
      const pendingSnapshot = (): string => JSON.stringify({
        item: getWorkItem(runtime, pending.work),
        runs: listRuns(runtime, pending.work),
        events: listRuns(runtime, pending.work).flatMap((run) => listRunEvents(runtime, run.id)),
      });
      const beforePendingStart = pendingSnapshot();
      let pendingStartRefused = false;
      let pendingStartError: string | null = null;
      try {
        await startStageRun(runtime, pending.work, {
          mode: "INTERACTIVE", continueFromRunId: pending.run.id,
          expectedAdoptedArtifactRefId: null,
        });
      } catch (error) {
        pendingStartError = error instanceof Error ? error.message : String(error);
        pendingStartRefused = error instanceof TypeError && error.message === "WORKITEM_SAVE_INTENT_IN_PROGRESS";
      }
      const pendingStartUnchanged = pendingSnapshot() === beforePendingStart;
      const output: ApiT04Output = {
        refusals: [stale.status, wrongSequence.status, wrongDiscard.status, unfenced.status],
        staleTag,
        refusalsUnchanged,
        saved: saved.status,
        savedTag: ("tag" in savedBody) ? text(savedBody, "tag") : "",
        savedError,
        requestCount: requests.length,
        requestSequence: requests[0]?.sequence ?? null,
        requestExpectedSequence: requests[0] === undefined ? null : integer(requests[0].event, "expectedRunEventSequence"),
        prefix: a.prefix,
        requestId: requests[0]?.id ?? null,
        discardedCurrent: dispositions.some((event) => field(event.event, "proposalEventId") === a.draft && eventTag(event.event) === "ARTIFACT_PROPOSAL_DISPOSITIONED" && text(event.event, "disposition") === "REJECTED"),
        discardedEarlier: dispositions.filter((event) => field(event.event, "proposalEventId") === a.earlier).length,
        reconcile: reconcile.status,
        reconcileBody: {
          code: text(reconcileBody, "code"),
          message: text(reconcileBody, "message"),
        },
        attentionBefore,
        attentionAfter,
        source: updatedSource,
        pendingStartRefused,
        pendingStartError,
        pendingStartUnchanged,
      };
      console.log(JSON.stringify(output));
    } finally {
      await daemon.stop();
    }
  } finally {
    database.close();
  }
};

const stageEvidence = async (repository: string, state: string, binary: string, mode: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state, binary);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v2",
      title: "Evidence reference research",
      concernIds: ["shell"],
    });
    const drain = async (): Promise<void> => {
      await Promise.all([...runtime.stageTurnTasks.values()]);
    };
    const first = await startStageRun(runtime, created.id, "INTERACTIVE");
    await drain();
    const failed = getRun(runtime, first.id);
    const before = listRunEvents(runtime, first.id);
    const failureEvent = before.findLast((event) => event.event.tag === "PROVIDER_FAILED" || event.event.tag === "PRODUCTIVE_INVOCATION_FAILED")?.event;
    if (failureEvent === undefined) throw new TypeError("no provider failure was recorded");
    const diagnosticRef = before
      .flatMap((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" ? event.event.evidence : [])
      .findLast((ref) => ref.relativePath.endsWith("/diagnostic.json"));
    const diagnostic: unknown = diagnosticRef === undefined
      ? null
      : JSON.parse(new TextDecoder().decode(readRunEvidenceBytes(runtime.stateRoot, first.id, diagnosticRef.relativePath)));
    const path = workItemDocumentPath("docs/order/work-items", created.id, "R1");
    const old = existsSync(join(repository, path)) ? readFileSync(join(repository, path), "utf8") : null;
    const lines = old === null ? [] : old.replace(/\n$/, "").split("\n");
    const patch = old === null
      ? ["diff --git a/" + path + " b/" + path, "new file mode 100644", "--- /dev/null", "+++ b/" + path, "@@ -0,0 +1,2 @@", "+# Research", "+Observed src/target.ts:1", ""].join("\n")
      : ["diff --git a/" + path + " b/" + path, "--- a/" + path, "+++ b/" + path, `@@ -1,${lines.length} +1,${lines.length + 1} @@`, ...lines.map((line) => " " + line), "+Observed src/target.ts:1", ""].join("\n");
    const control: unknown = mode === "unoffered-question"
      ? { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Clarify the research input?" }
      : mode === "unoffered-block"
        ? { tag: "STAGE_BLOCKED", reason: "A research input is unavailable", owningStage: "R1" }
        : null;
    const retryBatch = [
      { tag: "AGENT_MESSAGE_FINAL", text: "Observed src/target.ts:1", evidence: [] },
      control ?? {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        role: "R1",
        authorityLayer: null,
        targetPath: path,
        baseSha256: old === null ? null : sha256Text(old),
        unifiedDiff: patch,
        rationale: "Record repository research",
        supersedesProposalEventId: null,
      },
    ];
    writeFileSync(join(dirname(binary), "ordered-outputs.json"), JSON.stringify([JSON.stringify(retryBatch)]));
    const retry = await startStageRun(runtime, created.id, { mode: "INTERACTIVE", expectedTerminalRunId: first.id });
    await drain();
    const later = listRunEvents(runtime, retry.id);
    const output: StageEvidenceOutput = {
      status: failed.status,
      classification: failed.terminalClassification ?? "",
      failure: { tag: eventTag(failureEvent), detail: text(failureEvent, "detail") },
      diagnostic: diagnostic as StageEvidenceOutput["diagnostic"],
      rejectedEffects: before.filter((event) => ["AGENT_MESSAGE_FINAL", "ARTIFACT_PROPOSAL_CREATED", "HUMAN_INPUT_REQUESTED", "STAGE_BLOCKED", "STAGE_COMPLETED"].includes(event.event.tag)).length,
      preserved: JSON.stringify(before) === JSON.stringify(listRunEvents(runtime, first.id)),
      retryTags: later.map((event) => event.event.tag),
      retryStatus: getRun(runtime, retry.id).status,
    };
    console.log(JSON.stringify(output));
    await stopActiveProvider(runtime, retry.id);
  } finally {
    database.close();
  }
};

const evidenceOrigin = async (repository: string, state: string, binary: string, kind: "sqlite" | "nonregular" | "unreadable"): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state, binary);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v2",
      title: "Evidence origin",
      concernIds: ["shell"],
    });
    const fault = installEvidenceConfirmationFault(runtime, { role: "STAGE", kind, lookup: 1 });
    try {
      const run = await startStageRun(runtime, created.id, "INTERACTIVE");
      await Promise.allSettled([...runtime.stageTurnTasks.values()]);
      const events = listRunEvents(runtime, run.id);
      const failureEvent = events.findLast((event) => event.event.tag === "PROVIDER_FAILED" || event.event.tag === "PRODUCTIVE_INVOCATION_FAILED")?.event;
      const output: EvidenceOriginOutput = {
        injected: fault.observed(),
        run: { status: getRun(runtime, run.id).status, terminalClassification: getRun(runtime, run.id).terminalClassification },
        work: { stage: getWorkItem(runtime, created.id).stage, status: getWorkItem(runtime, created.id).status },
        stopped: runtime.schedulerStopped,
        infrastructure: runtime.infrastructureFault?.message ?? null,
        failure: failureEvent === undefined ? null : { tag: eventTag(failureEvent), detail: text(failureEvent, "detail") },
        effects: events.filter((event) => ["AGENT_MESSAGE_FINAL", "ARTIFACT_PROPOSAL_CREATED", "STAGE_COMPLETED", "CONFORMANCE_PASSED"].includes(event.event.tag)).length,
      };
      console.log(JSON.stringify(output));
    } finally {
      fault.restore();
    }
  } finally {
    database.close();
  }
};

const invalidStageBatch = async (repository: string, state: string, binary: string): Promise<void> => {
  const { database, runtime } = openRuntime(repository, state, binary);
  try {
    const created = await createWorkItem(runtime, {
      projectId: "fixture",
      schemaId: "change-v1",
      title: "invalid batch",
      concernIds: ["shell"],
    });
    const run = await startStageRun(runtime, created.id, "INTERACTIVE");
    await Promise.all([...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)));
    const settled = getRun(runtime, run.id);
    const events = listRunEvents(runtime, run.id);
    const diagnosticRefs = events
      .filter((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED")
      .flatMap((event) => event.event.tag === "PROVIDER_DIAGNOSTICS_RECORDED" ? event.event.evidence : []);
    const admissionRef = diagnosticRefs.find((ref) => ref.relativePath.endsWith("/order-stage-batch-admission.json"));
    const admission: unknown = admissionRef === undefined
      ? null
      : JSON.parse(new TextDecoder().decode(readRunEvidenceBytes(runtime.stateRoot, run.id, admissionRef.relativePath)));
    const failureEvent = events.findLast((event) => event.event.tag === "PROVIDER_FAILED")?.event;
    const output: InvalidStageBatchOutput = {
      status: settled.status,
      classification: settled.terminalClassification,
      messages: events.filter((event) => event.event.tag === "AGENT_MESSAGE_FINAL").length,
      admission: admission as InvalidStageBatchOutput["admission"],
      failure: failureEvent === undefined ? null : {
        tag: eventTag(failureEvent),
        detail: text(failureEvent, "detail"),
        evidence: objectArray(field(failureEvent, "evidence")).map((ref) => ({ relativePath: text(ref, "relativePath") })),
      },
    };
    console.log(JSON.stringify(output));
  } finally {
    database.close();
  }
};

export type SettingsReadinessHttpOutput = {
  configStatus: number;
  configVersion: number;
  configRoots: number;
  repositoriesStatus: number;
  repositoryRows: number;
  readinessStatus: number;
  readinessReady: boolean;
  readinessBlockers: readonly string[];
  instructionsStatus: number;
  inspectedModel: string | null;
  retiredStatus: number;
  retiredCode: string;
  retiredConfigUnchanged: boolean;
  retiredInstructionsUnchanged: boolean;
  startAStatus: number;
  startACode: string;
  startAMessage: string;
  startAUnchanged: boolean;
  startAAfterStatus: number;
  startAAfterMessage: string;
  startBStatus: number;
  modelSelectionStatus: number;
  modelSelectionCount: number;
};

/**
 * LEG-I05/S-03 over the real authenticated loopback daemon: strict v5/v3 GETs,
 * the retired installation-global model writer, exact affected-Project typed
 * 409 before effects, deliberate Project configuration, and read-only current
 * model-selection inspection. Unrelated A failure never admits or blocks B.
 */
const settingsReadinessHttp = async (repositoryA: string, repositoryB: string, stateRoot: string): Promise<void> => {
  const database = openOrderDatabase(stateRoot);
  try {
    const fixtures = buildProjectScopedFixtures({
      repositoryRootA: repositoryA,
      repositoryRootB: repositoryB,
      defaultModelA: FIXTURE_MODEL_UNAVAILABLE,
      defaultModelB: providerRef,
      assignmentModelA: FIXTURE_MODEL_UNAVAILABLE,
      assignmentModelB: providerRef,
    });
    const initial = writeProjectScopedFixtureState(stateRoot, fixtures);
    const runtime = createCoordinatorRuntime(database, stateRoot, process.env, fixtures.orderConfig);
    const daemon = await openOwnedDaemon(runtime);
    try {
      const configResponse = await daemon.send("GET", "/api/settings/config");
      const configBody = objectMap(await configResponse.json());
      const config = objectMap(field(configBody, "config"));
      const repositoriesResponse = await daemon.send("GET", "/api/settings/repositories");
      const repositoryRows = objectArray(await repositoriesResponse.json()).length;
      const readinessResponse = await daemon.send("GET", "/api/settings/readiness");
      const readinessBody = objectMap(await readinessResponse.json());
      const instructionsResponse = await daemon.send(
        "GET",
        `/api/settings/agent-instructions?projectId=${FIXTURE_PROJECT_B_ID}&repositoryRoot=${encodeURIComponent(repositoryB)}`,
      );
      const instructionsBody = objectMap(await instructionsResponse.json());
      const inspected = objectMap(field(instructionsBody, "modelReadiness"));
      const inspectedModel = (field(inspected, "configuredDefault") as OpenCodeModelRef | null)?.id ?? null;

      const retiredResponse = await daemon.send("PUT", "/api/settings/model", {
        model: { providerID: "opencode", id: "glm-5.3-flash-free" },
      });
      const retiredBody = objectMap(await retiredResponse.json());
      const afterRetiredConfig = readOrderConfigState(stateRoot);
      const afterRetiredInstructions = readAgentInstructionsState(stateRoot);

      const workA = await createWorkItem(
        runtime,
        { projectId: FIXTURE_PROJECT_A_ID, schemaId: "change-v1", title: "A unavailable model", concernIds: [] },
        [repositoryA],
      );
      const workB = await createWorkItem(
        runtime,
        { projectId: FIXTURE_PROJECT_B_ID, schemaId: "change-v1", title: "B productive", concernIds: [] },
        [repositoryB],
      );
      const snapshot = (workItemId: WorkItemId): string =>
        JSON.stringify({
          workItem: getWorkItem(runtime, workItemId),
          runs: listRuns(runtime, workItemId),
          events: listRuns(runtime, workItemId).flatMap((run) => listRunEvents(runtime, run.id)),
        });
      const beforeA = snapshot(workA.id);
      const startAResponse = await daemon.send("POST", `/api/work-items/${workA.id}/runs`, {
        mode: "INTERACTIVE",
      });
      const startABody = objectMap(await startAResponse.json());
      const startAUnchanged = beforeA === snapshot(workA.id);

      // Deliberate exact-Project model configuration makes the same Research
      // operation admissible; B was never touched by A's failure or repair.
      const beforeSave = readAgentInstructionsState(stateRoot);
      const saved = await saveAgentInstructionsExpected(daemon.owner, {
        expectedSha256: beforeSave.sha256,
        configuration: AgentInstructionsConfigV3Schema.parse({
          ...beforeSave.configuration,
          projectSettings: beforeSave.configuration.projectSettings.map((row) =>
            row.projectId === FIXTURE_PROJECT_A_ID && row.repositoryRoot === repositoryA
              ? {
                  ...row,
                  defaultModel: providerRef,
                  assignmentModels: [
                    { kind: "CHANGE", stage: "R1", role: "STAGE", qa: false, model: providerRef },
                  ],
                }
              : row,
          ),
        }),
      });
      if (saved.sha256 === beforeSave.sha256) throw new TypeError("Project model configuration did not persist");
      const startAAfterResponse = await daemon.send("POST", `/api/work-items/${workA.id}/runs`, {
        mode: "INTERACTIVE",
      });
      const startBResponse = await daemon.send("POST", `/api/work-items/${workB.id}/runs`, {
        mode: "INTERACTIVE",
      });
      const startAAfterBody = objectMap(await startAAfterResponse.json());
      const startedA = startAAfterResponse.ok ? runIdFrom(startAAfterBody) : null;
      const evidenceResponse = startedA === null
        ? null
        : await daemon.send("GET", `/api/runs/${startedA}/evidence?view=model-selection`);
      // P6 §35.12: the model-selection evidence view is one strict read-only
      // inspection object, not the legacy array projection.
      const modelSelection = evidenceResponse === null ? null : objectMap(await evidenceResponse.json());

      // Settle the real provider work started by the admitted Runs before the
      // scenario child exits; no provider process may outlive its proof.
      for (const workId of [workA.id, workB.id]) {
        for (const run of listRuns(runtime, workId)) {
          if (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT") await cancelRun(runtime, run.id);
        }
      }
      await Promise.all([...runtime.stageTurnTasks.values()].map((task) => task.catch(() => undefined)));
      for (const workId of [workA.id, workB.id]) {
        for (const run of listRuns(runtime, workId)) {
          if (runtime.activeProviders.has(run.id) || runtime.activeProviderDrains.has(run.id)) {
            await stopActiveProvider(runtime, run.id);
          }
        }
      }

      console.log(
        JSON.stringify({
          configStatus: configResponse.status,
          configVersion: integer(config, "version"),
          configRoots: objectArray(field(config, "repositoryRoots")).length,
          repositoriesStatus: repositoriesResponse.status,
          repositoryRows,
          readinessStatus: readinessResponse.status,
          readinessReady: boolean(readinessBody, "ready"),
          readinessBlockers: objectArray(field(readinessBody, "blockers")).map(String),
          instructionsStatus: instructionsResponse.status,
          inspectedModel,
          retiredStatus: retiredResponse.status,
          retiredCode: text(retiredBody, "code"),
          retiredConfigUnchanged:
            afterRetiredConfig.sha256 === initial.configState.sha256 &&
            afterRetiredInstructions.sha256 === initial.instructionState.sha256,
          retiredInstructionsUnchanged: afterRetiredInstructions.sha256 === initial.instructionState.sha256,
          startAStatus: startAResponse.status,
          startACode: text(startABody, "code"),
          startAMessage: text(startABody, "message"),
          startAUnchanged,
          startAAfterStatus: startAAfterResponse.status,
          startAAfterMessage: JSON.stringify(startAAfterBody),
          startBStatus: startBResponse.status,
          modelSelectionStatus: evidenceResponse === null ? 0 : evidenceResponse.status,
          modelSelectionCount: modelSelection === null ? 0 : 1,
        } satisfies SettingsReadinessHttpOutput),
      );
    } finally {
      await daemon.stop();
    }
  } finally {
    database.close();
  }
};

export type ApiT04AuthorityOutput = {
  mode: string;
  initiallyStale: string | null;
  status: number;
  refusedUnchanged: boolean;
  preflightRefusals: number[];
  preflightUnchanged: boolean;
  stage: string;
  runStatus: string;
  rejectedCurrentHead: number;
  dispositionOnCreatingRun: boolean;
  authorityEntries: number;
  causalEntryOnCreatingRun: boolean;
  sourceUnchanged: boolean;
  duplicate: number | null;
  duplicateUnchanged: boolean;
  wakeRunId: string | null;
  wakeStarts: number;
  wakeBindsEntry: boolean;
  repeatWakeRefused: boolean;
};

export type ReadinessObservationOutput = {
  availableBlockers: readonly string[];
  unavailableBlockers: readonly string[];
  absentAccountBlockers: readonly string[];
  failedAccountBlockers: readonly string[];
  failedCatalogBlockers: readonly string[];
  available: boolean;
  unavailable: boolean;
  absentAccount: boolean;
  failedAccountObservation: boolean;
  failedCatalogObservation: boolean;
};

/**
 * A failed observation is a different fact from an absent account or a proved
 * unavailable model. Each arm uses the same exact-Project blocker projection;
 * only the real provider observation changes.
 */
const readinessObservation = async (repositoryA: string, repositoryB: string, stateRoot: string): Promise<void> => {
  const database = openOrderDatabase(stateRoot);
  try {
    const blockersFor = async (binary: string, modelA: import("../src/core/contracts.ts").OpenCodeModelRef) => {
      const fixtures = buildProjectScopedFixtures({
        repositoryRootA: repositoryA,
        repositoryRootB: repositoryB,
        defaultModelA: modelA,
        defaultModelB: providerRef,
        assignmentModelA: modelA,
        assignmentModelB: providerRef,
      });
      writeProjectScopedFixtureState(stateRoot, fixtures);
      const environment = { ...process.env, ...providerEnvironment(binary, stateRoot) };
      const runtime = createCoordinatorRuntime(database, stateRoot, environment, fixtures.orderConfig);
      runtime.schedulerStopped = true;
      const owner = createCoordinatorRuntimeOwner(runtime);
      return projectProductiveBlockers(owner, FIXTURE_PROJECT_A_ID, repositoryA);
    };

    const working = createFakeOpenCode();
    const available = await blockersFor(working, providerRef);
    const unavailable = await blockersFor(working, FIXTURE_MODEL_UNAVAILABLE);

    // An existing provider with no saved active credential is an absent
    // account, not an observation failure.
    const noAccount = createFakeOpenCode();
    writeFileSync(join(dirname(noAccount), "account-removed"), "removed");
    const absentAccount = await blockersFor(noAccount, providerRef);

    // A provider that cannot be started at all fails the account observation.
    const failedAccountObservation = await blockersFor(join(stateRoot, "missing-opencode"), providerRef);

    // A provider that serves accounts but rejects the model catalog fails the
    // catalog observation; it must not be reported as MODEL_INVALID.
    const catalogAnchor = 'if (request.method === "GET" && url.pathname === "/api/model") {';
    if (!fakeOpenCode.includes(catalogAnchor)) throw new TypeError("fake provider model anchor changed");
    const failingCatalog = join(stateRoot, "opencode-catalog-failure");
    writeFileSync(
      failingCatalog,
      fakeOpenCode.replace(
        catalogAnchor,
        `${catalogAnchor} return json({ message: "catalog observation failed" }, 500);`,
      ),
      { mode: 0o755 },
    );
    chmodSync(failingCatalog, 0o755);
    const failedCatalogObservation = await blockersFor(failingCatalog, providerRef);

    console.log(
      JSON.stringify({
        availableBlockers: available.map(String),
        unavailableBlockers: unavailable.map(String),
        absentAccountBlockers: absentAccount.map(String),
        failedAccountBlockers: failedAccountObservation.map(String),
        failedCatalogBlockers: failedCatalogObservation.map(String),
        available: available.length === 0,
        unavailable: unavailable.includes("PROJECT_MODEL_UNAVAILABLE"),
        absentAccount: absentAccount.includes("OPENCODE_ACCOUNT_REQUIRED") && !absentAccount.includes("OPENCODE_ACCOUNT_OBSERVATION_FAILED"),
        failedAccountObservation: failedAccountObservation.includes("OPENCODE_ACCOUNT_OBSERVATION_FAILED") && !failedAccountObservation.includes("OPENCODE_ACCOUNT_REQUIRED"),
        failedCatalogObservation: failedCatalogObservation.includes("OPENCODE_MODEL_OBSERVATION_FAILED") && !failedCatalogObservation.includes("MODEL_INVALID"),
      } satisfies ReadinessObservationOutput),
    );
  } finally {
    database.close();
  }
};

type ScenarioName =
  | "settlement-http"
  | "settlement-http-commit"
  | "classify-http-failures"
  | "source-conflict"
  | "orphan-candidate"
  | "api-t05"
  | "api-t05-held"
  | "api-t05-held-resume"
  | "api-t05-stale"
  | "api-t05-source"
  | "stage-start-visibility"
  | "api-t01"
  | "api-t06"
  | "api-t02"
  | "api-t04"
  | "r3-lost-receipt"
  | "api-t04-authority"
  | "stage-evidence"
  | "evidence-origin"
  | "invalid-stage-batch"
  | "settings-readiness-http"
  | "readiness-observation";

const main = async (): Promise<void> => {
  const name = process.argv[2] as ScenarioName | undefined;
  const args = process.argv.slice(3);
  switch (name) {
    case "settlement-http":
      return settlementHttp(requireArg(args, 0), requireArg(args, 1));
    case "settlement-http-commit":
      return settlementHttpCommit(requireArg(args, 0), requireArg(args, 1));
    case "classify-http-failures":
      return classifyHttpFailures();
    case "source-conflict":
      return sourceConflict(requireArg(args, 0), requireArg(args, 1));
    case "orphan-candidate":
      return orphanCandidate(requireArg(args, 0), requireArg(args, 1));
    case "api-t05":
      return apiT05(requireArg(args, 0), requireArg(args, 1));
    case "api-t05-held":
      return apiT05Held(requireArg(args, 0), requireArg(args, 1));
    case "api-t05-held-resume":
      return apiT05HeldResume(requireArg(args, 0), requireArg(args, 1));
    case "api-t05-stale":
      return apiT05Stale(requireArg(args, 0), requireArg(args, 1));
    case "api-t05-source":
      return apiT05Source(requireArg(args, 0), requireArg(args, 1));
    case "stage-start-visibility":
      return stageStartVisibility(requireArg(args, 0), requireArg(args, 1), requireArg(args, 2), requireArg(args, 3), requireArg(args, 4));
    case "api-t01":
      return apiT01(requireArg(args, 0), requireArg(args, 1), requireArg(args, 2));
    case "api-t06":
      return apiT06(requireArg(args, 0), requireArg(args, 1));
    case "api-t02":
      return apiT02(requireArg(args, 0), requireArg(args, 1), requireArg(args, 2));
    case "api-t04":
      return apiT04(requireArg(args, 0), requireArg(args, 1));
    case "r3-lost-receipt":
      return r3LostReceipt(requireArg(args, 0), requireArg(args, 1), requireArg(args, 2));
    case "api-t04-authority": {
      const mode = requireArg(args, 2);
      if (mode !== "PENDING" && mode !== "NONE" && mode !== "ADOPTION" && mode !== "UNSETTLED" &&
        mode !== "RESTORED" && mode !== "SAVE" && mode !== "ACCEPT" && mode !== "SOURCE" && mode !== "UNDRAINED")
        throw new TypeError("unknown authority return fixture variant");
      return apiT04Authority(requireArg(args, 0), requireArg(args, 1), mode);
    }
    case "stage-evidence":
      return stageEvidence(requireArg(args, 0), requireArg(args, 1), requireArg(args, 2), requireArg(args, 3));
    case "evidence-origin": {
      const kind = requireArg(args, 3);
      if (kind !== "sqlite" && kind !== "nonregular" && kind !== "unreadable") {
        throw new TypeError(`unknown evidence failure kind: ${kind}`);
      }
      return evidenceOrigin(requireArg(args, 0), requireArg(args, 1), requireArg(args, 2), kind);
    }
    case "invalid-stage-batch":
      return invalidStageBatch(requireArg(args, 0), requireArg(args, 1), requireArg(args, 2));
    case "settings-readiness-http":
      return settingsReadinessHttp(requireArg(args, 0), requireArg(args, 1), requireArg(args, 2));
    case "readiness-observation":
      return readinessObservation(requireArg(args, 0), requireArg(args, 1), requireArg(args, 2));
    default:
      throw new TypeError(`unknown daemon HTTP recovery scenario: ${String(name)}`);
  }
};

await serveScenarios(main).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
