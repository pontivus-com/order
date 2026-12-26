import type { Database } from "bun:sqlite";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AbsoluteDirectoryPathSchema,
  ActivateOpenCodeAccountSchema,
  AgentInstructionsV3PutSchema,
  ApprovalIdSchema,
  ArtifactRefIdSchema,
  AuthorityRefSchema,
  CommitWorkItemDocumentationSchema,
  ConnectRepositorySchema,
  CreateWorkItemSourceSchema,
  DisconnectRepositorySchema,
  type ExecutionTaskAction,
  ExecutionTaskActionSchema,
  ExecutionTaskIdSchema,
  ExpectedHashArtifactWriteSchema,
  ExpectedHashMarkdownWriteSchema,
  ExpectedHashWorkItemBodyWriteSchema,
  MigrateWorkItemDocumentRootSchema,
  OpenCodeAccountIdSchema,
  OpenCodeAccountLoginAttemptIdSchema,
  OrderHttpErrorSchema,
  ProjectIdSchema,
  ProjectReferenceSchema,
  QaPrepareTestCopyCommandSchema,
  QaReanalysisCommandSchema,
  QaResumeCommandSchema,
  ReconcileWorkItemAuthoritySchema,
  ReconcileWorkItemSourcesCommandSchema,
  RemoveOpenCodeAccountSchema,
  RenameOpenCodeAccountSchema,
  ResumeWorkItemSchema,
  RunEventIdSchema,
  RunIdSchema,
  SetWorkItemArchivedSchema,
  Sha256Schema,
  ReadinessRepairCommandSchema,
  StageDecisionCommandSchema,
  StageDocumentInitCommandSchema,
  StartOpenCodeAccountLoginSchema,
  StartWorkItemRunSchema,
  UpdateRepositoryGitIdentitySchema,
  UpdateWorkItemTitleSchema,
  UpstreamReturnStageSchema,
  type WorkItemId,
  WorkItemIdSchema,
  WorkItemSourceDiagnosticsSchema,
} from "../core/contracts.ts";
import { readOrderConfig } from "../shell/config.ts";
import { readOperationCustodyKeys } from "../shell/operation-receipts.ts";
import { processSettlementUnproved } from "../shell/process.ts";
import { gitVersion } from "../shell/repository.ts";
import {
  claimDaemonStateRootCustody,
  isoDateTimeFromEpochMillis,
  loadOrCreateDaemonToken,
  resolveStateRoot,
  secureTokenHex,
  settleStateRootCustody,
} from "../shell/runtime.ts";
import { closeOrderDatabase, openOrderDatabase } from "../shell/sqlite.ts";
import { orderVersion } from "../version.ts";
import {
  listExecutionTasks,
  observeApprovalArtifacts,
  observeApprovalHistory,
  observeCurrentApproval,
  observeExecutionAuthorityCurrentness,
  observeSignoffPackageArtifacts,
  requireDurableCoordinatorOwnership,
  signoffPackageForWorkItem,
} from "./approval-authority.ts";
import { readArtifactContent } from "./artifact-commands";
import { reconcileWorkItemAuthority } from "./authority-reconciliation.ts";
import {
  acceptanceObservationCodeForFailure,
  observeCandidateReviewEvents,
  prepareCandidateTestCopy,
} from "./candidate-proof.ts";
import {
  type CoordinatorRuntime,
  commitDocumentation,
  createCoordinatorRuntime,
  createWorkItem,
  getDocumentationGitStatus,
  getRun,
  getWorkItem,
  getWorkItemSource,
  getWorkItemSourceDiagnostics,
  createHumanStageDocument,
  listArtifacts,
  listCurrentLifecycleArtifacts,
  listProjects,
  listRunEvents,
  listRuns,
  listWorkItemSchemas,
  listWorkItems,
  listWorkItemDecisions,
  pauseCoordinatorScheduler,
  readReferencedEvidence,
  reconcileAcceptanceSource,
  reconcileExecutionAuthority,
  reconcileSources,
  reconcileStageAuthority,
  reconcileStageSave,
  recoverInterruptedRuns,
  requestAcceptanceReanalysis,
  requestCoalescedRefill,
  resumeWorkItem,
  saveArtifactContent,
  saveSource,
  saveSourceBody,
  setArchived,
  signOffWorkItem,
  staleAuthorityOwnerForFailure,
  stopCoordinatorScheduler,
  submitRunInput,
  updateTitle,
} from "./coordinator.ts";
import { observeExecutionTaskActionEligibility } from "./execution-actions";
import { readRunModelSelectionInspection } from "./instruction-binding";
import {
  activateSavedOpenCodeAccount,
  cancelSavedOpenCodeAccountLogin,
  openCodeAccountState,
  pollSavedOpenCodeAccountLogin,
  removeSavedOpenCodeAccount,
  renameSavedOpenCodeAccount,
  startSavedOpenCodeAccountLogin,
  stopSavedOpenCodeAccountControl,
} from "./opencode-account.ts";
import {
  adoptArtifactProposal,
  observeProposalAdoptionEligibility,
  readArtifactProposalTarget,
  rejectArtifactProposal,
} from "./proposal-publication.ts";
import { resumeQaVerification } from "./qa-settlement";
import { cancelRun } from "./run-control";
import {
  type CoordinatorRuntimeOwner,
  createCoordinatorRuntimeOwner,
  requireRuntimeProcessSettlement,
  retainUnprovedInfrastructureFailure,
  retainUnprovedProcessSettlement,
} from "./runtime.ts";
import {
  agentInstructionsModelReadiness,
  agentInstructionsState,
  connectRepository,
  disconnectRepository,
  migrateWorkItemDocumentRoot,
  orderConfigState,
  reconcileCoherentRepositorySources,
  reconcileExactRepositorySources,
  resumeSchedulerForReadiness,
  runReadyCoordinatorTick,
  saveAgentInstructionsExpected,
  setProjectReferenceRoots,
  updateRepositoryGitIdentity,
} from "./settings.ts";
import {
  availableOpenCodeModels,
  inspectRepositoryCandidate,
  installationReadiness,
  readyRepositoryRoots,
  requireExecutionReadiness,
  stageOperationForWorkItem,
} from "./settings-readiness";
import { connectedRepositoryStates } from "./settings-readiness.ts";
import { sourceDiagnosticForFailure } from "./source-observation.ts";
import { startStageRun, submitStageDecision } from "./stage.ts";
import { submitReadinessRepairUnlocked } from "./stage-settlement.ts";
import { observeStageAuthorityCurrentness } from "./stage-currentness.ts";

const connectTokenLifetimeMillis = 60_000;
const tokenPattern = /^[0-9a-f]{64}$/;

type BindAddress = Readonly<{
  hostname: "127.0.0.1" | "::1";
  port: number;
  origin: string;
}>;

export const resolveDaemonBind = (value = process.env.PONTIVUS_ORDER_BIND ?? "127.0.0.1:7347"): BindAddress => {
  const ipv4 = /^(127\.0\.0\.1):([0-9]+)$/.exec(value);
  const ipv6 = /^\[::1\]:([0-9]+)$/.exec(value);
  const hostname: BindAddress["hostname"] | undefined = ipv4 ? "127.0.0.1" : ipv6 ? "::1" : undefined;
  const rawPort = ipv4?.[2] ?? ipv6?.[1];
  if (hostname === undefined || rawPort === undefined) {
    throw new TypeError("PONTIVUS_ORDER_BIND must be loopback 127.0.0.1:<port> or [::1]:<port>");
  }
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TypeError("PONTIVUS_ORDER_BIND port must be an integer from 1 through 65535");
  }
  return {
    hostname,
    port,
    origin: hostname === "::1" ? `http://[::1]:${port}` : `http://127.0.0.1:${port}`,
  };
};

type LocalSessions = {
  readonly daemonToken: string;
  readonly browserSessions: Set<string>;
  readonly connectTokens: Map<string, number>;
};

const commonHeaders = (): Headers => {
  const headers = new Headers();
  headers.set("Referrer-Policy", "no-referrer");
  return headers;
};

const jsonResponse = (value: unknown, status = 200, extra?: HeadersInit): Response => {
  const headers = commonHeaders();
  headers.set("Content-Type", "application/json; charset=utf-8");
  if (extra) {
    for (const [name, value] of new Headers(extra)) headers.set(name, value);
  }
  return new Response(JSON.stringify(value), { status, headers });
};

const rawResponse = (bytes: Uint8Array): Response => {
  const headers = commonHeaders();
  headers.set("Content-Type", "application/octet-stream");
  const body = new Uint8Array(bytes.byteLength);
  body.set(bytes);
  return new Response(body.buffer, { status: 200, headers });
};

const errorResponse = (
  status: number,
  code: string,
  message: string,
  sourceDiagnostic: ReturnType<typeof sourceDiagnosticForFailure> = null,
  staleAuthorityOwner: ReturnType<typeof staleAuthorityOwnerForFailure> = null,
): Response =>
  jsonResponse(
    OrderHttpErrorSchema.parse({
      code,
      message,
      sourceDiagnostic,
      staleAuthorityOwner,
    }),
    status,
  );

type BadRequestFailure = TypeError & Readonly<{ orderHttpStatus: 400 }>;

const badRequest = (message: string): BadRequestFailure =>
  Object.assign(new TypeError(message), { orderHttpStatus: 400 as const });

const isZodFailure = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "name" in error && (error as { name?: unknown }).name === "ZodError";

const parseRequest = async <T>(parse: () => T | Promise<T>): Promise<T> => {
  try {
    return await parse();
  } catch (error) {
    if (isZodFailure(error)) {
      throw badRequest(error instanceof Error ? error.message : "Invalid request");
    }
    throw error;
  }
};

export const classifyHttpFailure = (
  error: unknown,
): Readonly<{
  status: 400 | 404 | 409 | 500;
  code: string;
  message: string;
  sourceDiagnostic: ReturnType<typeof sourceDiagnosticForFailure>;
  staleAuthorityOwner: ReturnType<typeof staleAuthorityOwnerForFailure>;
}> => {
  const sourceDiagnostic = sourceDiagnosticForFailure(error);
  if (sourceDiagnostic !== null) {
    return {
      status: 409,
      code: "WORK_ITEM_SOURCE_CONFLICT",
      message: sourceDiagnostic.detail,
      sourceDiagnostic,
      staleAuthorityOwner: null,
    };
  }

  const staleAuthorityOwner = staleAuthorityOwnerForFailure(error);
  if (staleAuthorityOwner !== null) {
    return {
      status: 409,
      code: "STALE_AUTHORITY",
      message: error instanceof Error ? error.message : "approval authority is stale",
      sourceDiagnostic: null,
      staleAuthorityOwner,
    };
  }

  if (error instanceof TypeError && "orderCode" in error && error.orderCode === "STAGE_CONTINUATION_REQUIRED")
    return {
      status: 409,
      code: "STAGE_CONTINUATION_REQUIRED",
      message: error.message,
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    };

  const acceptanceCode = acceptanceObservationCodeForFailure(error);
  if (acceptanceCode !== null)
    return {
      status: 409,
      code: acceptanceCode,
      message: (error as Error).message,
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    };

  // P6 §34.5: a proved data-integrity defect is a genuine internal failure,
  // not a fabricated readiness refusal. The detailed diagnostic stays internal.
  if (error instanceof TypeError && "defect" in error && error.defect === true) {
    return {
      status: 500,
      code: "INTERNAL_ERROR",
      message: "Internal daemon error",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    };
  }

  // P6 §34.5/§35.3: typed pre-effect refusals carry the exact canonical code.
  // Never recover a readiness or historical-inspection code by parsing message
  // text. Source-conflict, stale-authority, stage-continuation and acceptance
  // classifications above take precedence and remain intact.
  if (error instanceof TypeError && "orderCode" in error && typeof error.orderCode === "string") {
    return {
      status: 409,
      code: error.orderCode,
      message: error.message,
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    };
  }

  if (
    error instanceof TypeError &&
    "orderHttpStatus" in error &&
    (error as { orderHttpStatus?: unknown }).orderHttpStatus === 400
  ) {
    return {
      status: 400,
      code: "INVALID_REQUEST",
      message: error instanceof Error ? error.message : "Invalid request",
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    };
  }

  if (
    error instanceof TypeError &&
    /(?:WorkItem|ArtifactRef|Approval|Run|RunEvent|execution task|OpenCode account(?: login attempt)?) does not exist/.test(
      error.message,
    )
  ) {
    return {
      status: 404,
      code: "NOT_FOUND",
      message: error.message,
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    };
  }

  if (error instanceof TypeError) {
    return {
      status: 409,
      code: "CURRENT_STATE_CONFLICT",
      message: error.message,
      sourceDiagnostic: null,
      staleAuthorityOwner: null,
    };
  }

  return {
    status: 500,
    code: "INTERNAL_ERROR",
    message: "Internal daemon error",
    sourceDiagnostic: null,
    staleAuthorityOwner: null,
  };
};

const parseCookie = (request: Request, name: string): string | null => {
  const cookie = request.headers.get("cookie");
  if (!cookie) return null;
  for (const part of cookie.split(";")) {
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    if (part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return null;
};

const hasBrowserSession = (request: Request, sessions: LocalSessions): boolean => {
  const session = parseCookie(request, "pontivus_order_session");
  return session !== null && tokenPattern.test(session) && sessions.browserSessions.has(session);
};

const hasDaemonBearer = (request: Request, sessions: LocalSessions): boolean =>
  request.headers.get("authorization") === `Bearer ${sessions.daemonToken}`;

const requireBrowserQuery = (request: Request, sessions: LocalSessions): Response | null =>
  hasBrowserSession(request, sessions) ? null : errorResponse(401, "UNAUTHORIZED", "browser session required");

const requireBrowserMutation = (request: Request, sessions: LocalSessions, origin: string): Response | null => {
  if (!hasBrowserSession(request, sessions)) {
    return errorResponse(401, "UNAUTHORIZED", "browser session required");
  }
  if (request.headers.get("origin") !== origin) {
    return errorResponse(403, "ORIGIN_REJECTED", "exact daemon Origin required");
  }
  return null;
};

const requireCliBearer = (request: Request, sessions: LocalSessions): Response | null =>
  hasDaemonBearer(request, sessions) ? null : errorResponse(401, "UNAUTHORIZED", "daemon Bearer token required");

const readJsonBody = async (request: Request): Promise<Record<string, unknown>> => {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw badRequest("Content-Type must be application/json");
  }
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    throw badRequest("request body must contain valid JSON");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw badRequest("request body must be a JSON object");
  }
  return value as Record<string, unknown>;
};

const requireKeys = (value: Record<string, unknown>, required: readonly string[]): void => {
  const actual = Object.keys(value).sort();
  const expected = [...required].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    throw badRequest(`request body must contain exactly: ${expected.join(", ")}`);
  }
};

const requireString = (body: Record<string, unknown>, key: string): string => {
  const value = body[key];
  if (typeof value !== "string") throw badRequest(`${key} must be a string`);
  return value;
};

const staticRoot = (): string => {
  const root = fileURLToPath(new URL("../../dist/", import.meta.url));
  if (!existsSync(root) || !lstatSync(root).isDirectory()) {
    throw new TypeError("production dist/ directory does not exist");
  }
  const index = resolve(root, "index.html");
  if (!existsSync(index) || !lstatSync(index).isFile() || lstatSync(index).isSymbolicLink()) {
    throw new TypeError("dist/index.html must exist as a regular file");
  }
  return realpathSync(root);
};

const mimeType = (path: string): string => {
  switch (extname(path)) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".ico":
      return "image/x-icon";
    default:
      return "application/octet-stream";
  }
};

const staticResponse = (root: string, pathname: string): Response => {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return errorResponse(400, "INVALID_PATH", "invalid static path encoding");
  }
  const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const candidate = resolve(root, relative);
  const inside = candidate === root || candidate.startsWith(`${root}${sep}`);
  let target = inside ? candidate : resolve(root, "index.html");
  if (!inside || !existsSync(target) || !lstatSync(target).isFile() || lstatSync(target).isSymbolicLink()) {
    target = resolve(root, "index.html");
  }
  const real = realpathSync(target);
  if (real !== root && !real.startsWith(`${root}${sep}`)) {
    return errorResponse(404, "NOT_FOUND", "static resource not found");
  }
  const headers = commonHeaders();
  headers.set("Content-Type", mimeType(real));
  return new Response(readFileSync(real), { status: 200, headers });
};

const purgeExpiredConnectTokens = (sessions: LocalSessions, now = Date.now()): void => {
  for (const [token, expiresAt] of sessions.connectTokens) {
    if (expiresAt <= now) sessions.connectTokens.delete(token);
  }
};

const mintConnectToken = (sessions: LocalSessions): Readonly<{ token: string; expiresAt: string }> => {
  purgeExpiredConnectTokens(sessions);
  const token = secureTokenHex();
  const expiresAtMillis = Date.now() + connectTokenLifetimeMillis;
  sessions.connectTokens.set(token, expiresAtMillis);
  return {
    token,
    expiresAt: isoDateTimeFromEpochMillis(expiresAtMillis),
  };
};

const consumeConnectToken = (sessions: LocalSessions, token: string | null): string | null => {
  purgeExpiredConnectTokens(sessions);
  if (token === null || !tokenPattern.test(token)) return null;
  const expiresAt = sessions.connectTokens.get(token);
  sessions.connectTokens.delete(token);
  if (expiresAt === undefined || expiresAt <= Date.now()) return null;
  const browserSession = secureTokenHex();
  sessions.browserSessions.add(browserSession);
  return browserSession;
};

const apiPath = (url: URL): string[] => url.pathname.split("/").filter((part) => part.length > 0);

const requireOpenCodeAccountStableForRunStart = (owner: CoordinatorRuntimeOwner): void => {
  const runtime = owner.current;
  if (owner.settingsMutationActive || runtime.openCodeAccountMutationActive || runtime.openCodeAccountLogin !== null) {
    throw new TypeError("Run start is blocked while installation/account configuration is changing");
  }
};

const requireCurrentAccountRuntime = (owner: CoordinatorRuntimeOwner, runtime: CoordinatorRuntime): void => {
  if (owner.current !== runtime) throw new TypeError("Order configuration changed during account operation");
};

const pauseSchedulerForOpenCodeAccountMutation = (
  owner: CoordinatorRuntimeOwner,
  runtime: CoordinatorRuntime,
): void => {
  requireCurrentAccountRuntime(owner, runtime);
  if (owner.settingsMutationActive) {
    throw new TypeError("OpenCode account mutation is blocked while Settings configuration is changing");
  }
  if (runtime.tickActive || runtime.operatorMutations.size !== 0) {
    throw new TypeError("OpenCode account mutation is blocked while coordinator work is being admitted");
  }
  pauseCoordinatorScheduler(runtime);
};

const resumeSchedulerAfterOpenCodeAccountMutation = async (
  owner: CoordinatorRuntimeOwner,
  runtime: CoordinatorRuntime,
): Promise<void> => {
  if (
    owner.current === runtime &&
    !runtime.schedulerStopped &&
    runtime.openCodeAccountLogin === null &&
    !runtime.openCodeAccountMutationActive
  ) {
    await resumeSchedulerForReadiness(owner);
  }
};

const parseProposalEligibilityQuery = async (url: URL) => {
  const entries = [...url.searchParams.entries()];
  const expected = ["view", "expectedRunId", "expectedRunEventSequence"];
  const actual = entries.map(([key]) => key);
  if (
    entries.length !== expected.length ||
    new Set(actual).size !== expected.length ||
    actual.some((key) => !expected.includes(key))
  ) {
    throw badRequest("adoption eligibility requires exactly the canonical query parameters");
  }
  if (url.searchParams.get("view") !== "adoption-eligibility") {
    throw badRequest("unsupported proposal-target view");
  }
  const raw = url.searchParams.getAll("expectedRunEventSequence");
  if (raw.length !== 1 || !/^(0|[1-9]\d*)$/.test(raw[0]!)) {
    throw badRequest("expectedRunEventSequence must be a canonical nonnegative integer");
  }
  const sequence = Number(raw[0]);
  if (!Number.isSafeInteger(sequence)) {
    throw badRequest("expectedRunEventSequence must be a safe integer");
  }
  const runId = await parseRequest(() => RunIdSchema.parse(url.searchParams.get("expectedRunId")));
  return { runId, sequence };
};

const parseActionEligibilityQuery = async (
  url: URL,
): Promise<
  Readonly<{
    action: ExecutionTaskAction;
    executionTaskId: string;
    expectedApprovalId: string;
    expectedRunId: string;
    expectedRunEventSequence: number;
  }>
> => {
  const entries = [...url.searchParams.entries()];
  const expected = [
    "view",
    "action",
    "expectedApprovalId",
    "executionTaskId",
    "expectedRunId",
    "expectedRunEventSequence",
  ];
  const actual = entries.map(([key]) => key);
  if (
    entries.length !== expected.length ||
    new Set(actual).size !== expected.length ||
    actual.some((key) => !expected.includes(key))
  ) {
    throw badRequest("action eligibility requires exactly the canonical query parameters");
  }
  const value = (key: string): string => {
    const values = url.searchParams.getAll(key);
    if (values.length !== 1) throw badRequest(`action eligibility requires one ${key}`);
    return values[0]!;
  };
  const action = await parseRequest(() => ExecutionTaskActionSchema.parse(value("action")));
  const rawSequence = value("expectedRunEventSequence");
  if (!/^(0|[1-9]\d*)$/.test(rawSequence))
    throw badRequest("expectedRunEventSequence must be a canonical nonnegative integer");
  const expectedRunEventSequence = Number(rawSequence);
  if (!Number.isSafeInteger(expectedRunEventSequence)) {
    throw badRequest("expectedRunEventSequence must be a safe integer");
  }
  return {
    action,
    executionTaskId: value("executionTaskId"),
    expectedApprovalId: value("expectedApprovalId"),
    expectedRunId: value("expectedRunId"),
    expectedRunEventSequence,
  };
};

const actionEligibilityResponse = async (
  owner: CoordinatorRuntimeOwner,
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  url: URL,
): Promise<Response> => {
  const query = await parseActionEligibilityQuery(url);
  const taskId = await parseRequest(() => ExecutionTaskIdSchema.parse(query.executionTaskId));
  const approvalId = await parseRequest(() => ApprovalIdSchema.parse(query.expectedApprovalId));
  const runId =
    query.expectedRunId === "none" ? null : await parseRequest(() => RunIdSchema.parse(query.expectedRunId));
  if (query.action === "START" || query.action === "RESUME" || query.action === "CONTINUE") {
    requireOpenCodeAccountStableForRunStart(owner);
    const selected = getWorkItem(runtime, workItemId);
    const roots = await requireExecutionReadiness(owner, {
      projectId: selected.projectId,
      repositoryRoot: selected.repositoryRoot,
    });
    if (!roots.includes(selected.repositoryRoot) || owner.current !== runtime)
      throw new TypeError("execution owner readiness unavailable");
  }
  return jsonResponse(
    await observeExecutionTaskActionEligibility(
      runtime,
      workItemId,
      taskId,
      query.action,
      approvalId,
      runId,
      query.expectedRunEventSequence,
    ),
  );
};

const resumeWorkItemResponse = async (
  owner: CoordinatorRuntimeOwner,
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  request: Request,
): Promise<Response> => {
  const body = await readJsonBody(request);
  // Exact held-QA Resume branch: one unresolved hold, Approval, round, hash and
  // latest review/run sequence. It is coordinator-owned evidence, never a
  // human verification override or a new QA endpoint.
  if (body !== null && typeof body === "object" && !Array.isArray(body) && "holdEventId" in body) {
    const qaCommand = await parseRequest(() => QaResumeCommandSchema.parse(body));
    return jsonResponse(await resumeQaVerification(runtime, workItemId, qaCommand, requestCoalescedRefill));
  }
  const command = await parseRequest(() => ResumeWorkItemSchema.parse(body));
  if (!("executionTaskId" in command)) {
    // Reject the wrong owner before readiness or source effects.
    const selected = getWorkItem(runtime, workItemId);
    if (
      selected.status !== "BLOCKED" ||
      !["R1", "R2", "DESIGN", "PLAN", "R3", "AWAITING_SIGNOFF"].includes(selected.stage)
    )
      throw new TypeError("empty Resume requires a blocked pre-signoff owner");
    requireOpenCodeAccountStableForRunStart(owner);
    const roots = await requireExecutionReadiness(owner, {
      projectId: selected.projectId,
      repositoryRoot: selected.repositoryRoot,
    });
    if (owner.current !== runtime || !roots.includes(selected.repositoryRoot))
      throw new TypeError("stage Resume readiness unavailable");
    return jsonResponse(await resumeWorkItem(runtime, workItemId));
  }
  const executionTaskId = await parseRequest(() => ExecutionTaskIdSchema.parse(command.executionTaskId));
  const selected = getWorkItem(runtime, workItemId);
  if (selected.stage !== "EXECUTION") throw new TypeError("execution Resume requires the EXECUTION owner");
  requireOpenCodeAccountStableForRunStart(owner);
  await requireExecutionReadiness(owner, {
    projectId: selected.projectId,
    repositoryRoot: selected.repositoryRoot,
  });
  if (owner.current !== runtime) throw new TypeError("Order configuration changed before Resume");
  return jsonResponse(
    await resumeWorkItem(runtime, workItemId, executionTaskId, {
      approvalId: command.expectedApprovalId,
      runId: command.expectedRunId,
    }),
  );
};

const routeApi = async (
  owner: CoordinatorRuntimeOwner,
  sessions: LocalSessions,
  bind: BindAddress,
  request: Request,
  url: URL,
  admittedRequests: Set<Promise<unknown>>,
): Promise<Response> => {
  const runtime = owner.current;
  if (request.method === "GET" && url.pathname === "/api/health") {
    return jsonResponse({ status: "ok", version: orderVersion });
  }

  if (request.method === "POST" && url.pathname === "/api/auth/connect-token") {
    const auth = requireCliBearer(request, sessions);
    if (auth) return auth;
    const body = await readJsonBody(request);
    requireKeys(body, []);
    return jsonResponse(mintConnectToken(sessions));
  }

  if (request.method === "POST" && url.pathname === "/api/tick") {
    const auth = requireCliBearer(request, sessions);
    if (auth) return auth;
    const body = await readJsonBody(request);
    requireKeys(body, []);
    if (runtime.infrastructureFault !== null)
      return errorResponse(
        500,
        "INTERNAL_ERROR",
        "Coordinator infrastructure custody remains unproved; restart is required",
      );
    try {
      requireOpenCodeAccountStableForRunStart(owner);
      await requireExecutionReadiness(owner);
      return jsonResponse(await runReadyCoordinatorTick(owner));
    } catch (error) {
      if (error instanceof TypeError && error.message === "TICK_ALREADY_ACTIVE") {
        return errorResponse(409, "TICK_ALREADY_ACTIVE", "coordinator tick already active");
      }
      throw error;
    }
  }

  if (request.method === "GET" && url.pathname === "/api/settings/readiness" && hasDaemonBearer(request, sessions)) {
    if (runtime.infrastructureFault !== null)
      return errorResponse(
        500,
        "INTERNAL_ERROR",
        "Coordinator infrastructure custody remains unproved; restart is required",
      );
    if (owner.settingsMutationActive) throw new TypeError("Settings configuration is currently changing");
    return jsonResponse(await installationReadiness(owner));
  }

  const parts = apiPath(url);
  const browserAuth =
    request.method === "GET"
      ? requireBrowserQuery(request, sessions)
      : requireBrowserMutation(request, sessions, bind.origin);
  if (browserAuth) return browserAuth;
  if (runtime.infrastructureFault !== null && !(request.method === "GET" && url.pathname === "/api/settings/config")) {
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "Coordinator infrastructure custody remains unproved; restart is required",
    );
  }

  if (request.method === "GET" && url.pathname === "/api/settings/config") {
    return jsonResponse(orderConfigState(owner));
  }
  if (request.method === "GET" && url.pathname === "/api/settings/agent-instructions") {
    // The Settings owner returns the canonical strict v3 state; the historical
    // v1/v2 response schema cannot parse it and is not applied here.
    const state = agentInstructionsState(owner);
    // D06.4/S-03: the readiness projection is exact-Project. A caller that has
    // selected a Project supplies both identity and canonical root; without a
    // target there is no per-Project projection to return and no global fallback.
    const projectId = url.searchParams.get("projectId");
    const repositoryRoot = url.searchParams.get("repositoryRoot");
    if (url.searchParams.size === 0) return jsonResponse(state);
    if (url.searchParams.size !== 2 || projectId === null || repositoryRoot === null)
      throw badRequest("agent-instructions readiness requires both projectId and repositoryRoot");
    const target = await parseRequest(() => ({
      projectId: ProjectIdSchema.parse(projectId),
      repositoryRoot: AbsoluteDirectoryPathSchema.parse(repositoryRoot),
    }));
    return jsonResponse({
      ...state,
      modelReadiness: agentInstructionsModelReadiness(owner, target.projectId, target.repositoryRoot),
    });
  }
  if (request.method === "GET" && url.pathname === "/api/settings/readiness") {
    if (owner.settingsMutationActive) throw new TypeError("Settings configuration is currently changing");
    return jsonResponse(await installationReadiness(owner));
  }
  if (request.method === "GET" && url.pathname === "/api/settings/repositories") {
    const candidate = url.searchParams.get("candidateRoot");
    if (candidate !== null) return jsonResponse([await inspectRepositoryCandidate(candidate)]);
    return jsonResponse(await connectedRepositoryStates(runtime.config, runtime));
  }
  if (request.method === "GET" && url.pathname === "/api/settings/models") {
    if (owner.settingsMutationActive) throw new TypeError("Settings configuration is currently changing");
    return jsonResponse(await availableOpenCodeModels(owner));
  }
  if (request.method === "POST" && url.pathname === "/api/settings/repositories/connect") {
    const body = await parseRequest(async () => ConnectRepositorySchema.parse(await readJsonBody(request)));
    return jsonResponse(await connectRepository(owner, body));
  }
  if (request.method === "PUT" && url.pathname === "/api/settings/repositories/git-identity") {
    const body = await parseRequest(async () => UpdateRepositoryGitIdentitySchema.parse(await readJsonBody(request)));
    return jsonResponse(await updateRepositoryGitIdentity(owner, body));
  }
  if (request.method === "POST" && url.pathname === "/api/settings/repositories/disconnect") {
    const body = await parseRequest(async () => DisconnectRepositorySchema.parse(await readJsonBody(request)));
    return jsonResponse(await disconnectRepository(owner, body));
  }
  if (request.method === "PUT" && url.pathname === "/api/settings/repositories/document-root") {
    const body = await parseRequest(async () => MigrateWorkItemDocumentRootSchema.parse(await readJsonBody(request)));
    return jsonResponse(await migrateWorkItemDocumentRoot(owner, body));
  }
  // S-03/LEG-I05: the installation-global model writer is retired. It never
  // mutates state; the only productive model writer is the exact Project row
  // inside the authenticated whole-document agent-instructions PUT.
  if (request.method === "PUT" && url.pathname === "/api/settings/model") {
    return errorResponse(
      409,
      "CURRENT_STATE_CONFLICT",
      "installation-global model mutation is retired; save the exact Project model row",
    );
  }
  // S-03: there is no global model mutation. The only productive model writes
  // are exact Project rows inside the authenticated agent-instructions PUT.
  if (request.method === "PUT" && url.pathname === "/api/settings/reference-roots") {
    // Project reference CAS: exact ProjectId + canonical Git root, one
    // expected OrderConfig SHA, through the one activation owner.
    const body = await parseRequest(async () => {
      const raw = await readJsonBody(request);
      const { expectedConfigSha256, ...grant } = raw as Record<string, unknown>;
      return {
        ...ProjectReferenceSchema.parse(grant),
        expectedConfigSha256: Sha256Schema.parse(expectedConfigSha256),
      };
    });
    return jsonResponse(await setProjectReferenceRoots(owner, body));
  }
  if (request.method === "PUT" && url.pathname === "/api/settings/agent-instructions") {
    // The one authenticated instruction PUT is the whole strict v3 document
    // plus the expected Settings SHA consumed by the one CAS writer.
    const body = await parseRequest(async () => AgentInstructionsV3PutSchema.parse(await readJsonBody(request)));
    return jsonResponse(await saveAgentInstructionsExpected(owner, body));
  }

  if (request.method === "GET" && url.pathname === "/api/opencode/accounts") {
    if (owner.settingsMutationActive) throw new TypeError("Settings configuration is currently changing");
    requireCurrentAccountRuntime(owner, runtime);
    const state = await openCodeAccountState(runtime);
    requireCurrentAccountRuntime(owner, runtime);
    return jsonResponse(state);
  }

  if (request.method === "POST" && url.pathname === "/api/opencode/accounts/login") {
    const body = await parseRequest(async () => StartOpenCodeAccountLoginSchema.parse(await readJsonBody(request)));
    pauseSchedulerForOpenCodeAccountMutation(owner, runtime);
    try {
      const attempt = await startSavedOpenCodeAccountLogin(runtime, body);
      requireCurrentAccountRuntime(owner, runtime);
      return jsonResponse(attempt, 201);
    } catch (error) {
      await resumeSchedulerAfterOpenCodeAccountMutation(owner, runtime);
      throw error;
    }
  }

  if (
    parts[0] === "api" &&
    parts[1] === "opencode" &&
    parts[2] === "accounts" &&
    parts[3] === "login" &&
    parts[4] &&
    parts.length === 5
  ) {
    const attemptId = await parseRequest(() => OpenCodeAccountLoginAttemptIdSchema.parse(parts[4]));
    requireCurrentAccountRuntime(owner, runtime);
    if (owner.settingsMutationActive) throw new TypeError("Settings configuration is currently changing");
    if (request.method === "GET") {
      const attempt = await pollSavedOpenCodeAccountLogin(runtime, attemptId);
      if (attempt.status !== "PENDING") {
        await resumeSchedulerAfterOpenCodeAccountMutation(owner, runtime);
      }
      requireCurrentAccountRuntime(owner, runtime);
      return jsonResponse(attempt);
    }
    if (request.method === "DELETE") {
      await cancelSavedOpenCodeAccountLogin(runtime, attemptId);
      await resumeSchedulerAfterOpenCodeAccountMutation(owner, runtime);
      requireCurrentAccountRuntime(owner, runtime);
      return new Response(null, { status: 204, headers: commonHeaders() });
    }
  }

  if (parts[0] === "api" && parts[1] === "opencode" && parts[2] === "accounts" && parts[3] && parts[3] !== "login") {
    const accountId = await parseRequest(() => OpenCodeAccountIdSchema.parse(parts[3]));
    if (parts.length === 4 && request.method === "DELETE") {
      const body = await parseRequest(async () => RemoveOpenCodeAccountSchema.parse(await readJsonBody(request)));
      pauseSchedulerForOpenCodeAccountMutation(owner, runtime);
      const state = await removeSavedOpenCodeAccount(runtime, accountId, body).finally(() =>
        resumeSchedulerAfterOpenCodeAccountMutation(owner, runtime),
      );
      requireCurrentAccountRuntime(owner, runtime);
      return jsonResponse(state);
    }
    if (parts.length === 4 && request.method === "PATCH") {
      const body = await parseRequest(async () => RenameOpenCodeAccountSchema.parse(await readJsonBody(request)));
      pauseSchedulerForOpenCodeAccountMutation(owner, runtime);
      const state = await renameSavedOpenCodeAccount(runtime, accountId, body).finally(() =>
        resumeSchedulerAfterOpenCodeAccountMutation(owner, runtime),
      );
      requireCurrentAccountRuntime(owner, runtime);
      return jsonResponse(state);
    }
    if (parts.length === 5 && parts[4] === "activate" && request.method === "POST") {
      const body = await parseRequest(async () => ActivateOpenCodeAccountSchema.parse(await readJsonBody(request)));
      pauseSchedulerForOpenCodeAccountMutation(owner, runtime);
      const state = await activateSavedOpenCodeAccount(runtime, accountId, body).finally(() =>
        resumeSchedulerAfterOpenCodeAccountMutation(owner, runtime),
      );
      requireCurrentAccountRuntime(owner, runtime);
      return jsonResponse(state);
    }
  }

  if (request.method === "GET" && url.pathname === "/api/work-items") {
    const includeArchived = url.searchParams.get("includeArchived");
    if (
      (includeArchived !== null && includeArchived !== "true") ||
      [...url.searchParams.keys()].some((key) => key !== "includeArchived")
    ) {
      throw badRequest("includeArchived query must be exact true or absent");
    }
    return jsonResponse(listWorkItems(runtime, includeArchived === "true"));
  }

  if (request.method === "GET" && url.pathname === "/api/work-item-schemas") {
    return jsonResponse(listWorkItemSchemas());
  }

  if (request.method === "GET" && url.pathname === "/api/projects") {
    return jsonResponse(await listProjects(runtime, await readyRepositoryRoots(runtime.config, runtime)));
  }

  if (request.method === "GET" && url.pathname === "/api/work-item-sources/diagnostics") {
    return jsonResponse(
      WorkItemSourceDiagnosticsSchema.parse(
        await getWorkItemSourceDiagnostics(runtime, await readyRepositoryRoots(runtime.config, runtime)),
      ),
    );
  }

  if (request.method === "POST" && url.pathname === "/api/work-item-sources/reconcile") {
    const body = await parseRequest(async () =>
      ReconcileWorkItemSourcesCommandSchema.parse(await readJsonBody(request)),
    );
    if ("expectedSaveRequestEventId" in body) {
      const item = getWorkItem(runtime, body.workItemId);
      // Scoped recovery settles only the exact retained §10 Save request.
      // It never admits ordinary repository reconciliation, attention changes
      // or a productive wake as an implicit side effect (P6 §18). Subsequent
      // convergence belongs to the ordinary owner on its own admission.
      return jsonResponse(await reconcileStageSave(runtime, item.id, body.expectedSaveRequestEventId));
    }
    return jsonResponse(
      "workItemId" in body
        ? await reconcileAcceptanceSource(
            runtime,
            body.workItemId,
            body.expectedApprovalId,
            body.expectedReviewSequence,
          )
        : "repositoryRoot" in body
          ? await reconcileExactRepositorySources(owner, body.repositoryRoot, body.expectedManifestSha256)
          : await reconcileSources(runtime, await readyRepositoryRoots(runtime.config, runtime), true),
    );
  }

  if (request.method === "POST" && url.pathname === "/api/work-items") {
    const body = await parseRequest(async () => CreateWorkItemSourceSchema.parse(await readJsonBody(request)));
    return jsonResponse(await createWorkItem(runtime, body, await readyRepositoryRoots(runtime.config, runtime)), 201);
  }

  if (parts[0] === "api" && parts[1] === "work-items" && parts[2]) {
    const workItemId = await parseRequest(() => WorkItemIdSchema.parse(parts[2]));

    if (parts.length === 3 && request.method === "GET") {
      if (url.searchParams.size === 0) {
        return jsonResponse(getWorkItem(runtime, workItemId));
      }
      const stage = url.searchParams.get("expectedStage");
      const identityKey = stage === "EXECUTION" ? "expectedApprovalId" : "expectedRunId";
      if (
        url.searchParams.size !== 3 ||
        url.searchParams.get("view") !== "authority-currentness" ||
        ["view", "expectedStage", identityKey].some((key) => url.searchParams.getAll(key).length !== 1)
      )
        throw badRequest("invalid authority currentness query");
      const identity = url.searchParams.get(identityKey);
      if (stage === "EXECUTION")
        return jsonResponse(
          await observeExecutionAuthorityCurrentness(
            runtime,
            workItemId,
            await parseRequest(() => ApprovalIdSchema.parse(identity)),
          ),
        );
      return jsonResponse(
        await observeStageAuthorityCurrentness(
          runtime,
          workItemId,
          await parseRequest(() => UpstreamReturnStageSchema.parse(stage)),
          identity === "none" ? null : await parseRequest(() => RunIdSchema.parse(identity)),
        ),
      );
    }
    if (parts[3] === "decisions" && parts.length === 4 && request.method === "GET") {
      return jsonResponse(listWorkItemDecisions(runtime, workItemId));
    }
    if (parts[3] === "stage-document" && parts.length === 4 && request.method === "POST") {
      const body = await parseRequest(async () => StageDocumentInitCommandSchema.parse(await readJsonBody(request)));
      return jsonResponse(await createHumanStageDocument(runtime, workItemId, body));
    }
    if (parts[3] === "artifacts" && parts.length === 4 && request.method === "GET") {
      return jsonResponse(listArtifacts(runtime, workItemId));
    }
    if (parts[3] === "lifecycle-artifacts" && parts.length === 4 && request.method === "GET") {
      return jsonResponse(await listCurrentLifecycleArtifacts(runtime, workItemId));
    }
    if (parts[3] === "source" && parts.length === 4 && request.method === "GET") {
      return jsonResponse(await getWorkItemSource(runtime, workItemId));
    }
    if (parts[3] === "source" && parts.length === 4 && request.method === "PUT") {
      const body = await parseRequest(async () => ExpectedHashMarkdownWriteSchema.parse(await readJsonBody(request)));
      return jsonResponse(await saveSource(runtime, workItemId, body));
    }
    if (parts[3] === "source" && parts[4] === "body" && parts.length === 5 && request.method === "PUT") {
      const body = await parseRequest(async () =>
        ExpectedHashWorkItemBodyWriteSchema.parse(await readJsonBody(request)),
      );
      return jsonResponse(await saveSourceBody(runtime, workItemId, body));
    }
    if (parts[3] === "title" && parts.length === 4 && request.method === "PATCH") {
      const body = await parseRequest(async () => UpdateWorkItemTitleSchema.parse(await readJsonBody(request)));
      return jsonResponse(await updateTitle(runtime, workItemId, body));
    }
    if (parts[3] === "archive" && parts.length === 4 && request.method === "PATCH") {
      const body = await parseRequest(async () => SetWorkItemArchivedSchema.parse(await readJsonBody(request)));
      return jsonResponse(await setArchived(runtime, workItemId, body));
    }
    if (parts[3] === "documentation-git-status" && parts.length === 4 && request.method === "GET") {
      return jsonResponse(await getDocumentationGitStatus(runtime, workItemId));
    }
    if (parts[3] === "documentation-commit" && parts.length === 4 && request.method === "POST") {
      const body = await parseRequest(async () => CommitWorkItemDocumentationSchema.parse(await readJsonBody(request)));
      return jsonResponse(await commitDocumentation(runtime, workItemId, body));
    }
    if (parts[3] === "current-approval" && parts.length === 4 && request.method === "GET") {
      return jsonResponse(await observeCurrentApproval(runtime, workItemId));
    }
    if (parts[3] === "approvals" && parts.length === 4 && request.method === "GET") {
      return jsonResponse(observeApprovalHistory(runtime, workItemId));
    }
    if (parts[3] === "approvals" && parts.length === 6 && parts[5] === "artifacts" && request.method === "GET") {
      const approvalId = await parseRequest(() => ApprovalIdSchema.parse(parts[4]));
      const entries = [...url.searchParams.entries()];
      if (entries.length === 0) return jsonResponse(await observeApprovalArtifacts(runtime, workItemId, approvalId));
      const taskIds = url.searchParams.getAll("taskId");
      const refs = url.searchParams.getAll("acceptanceRef");
      if (
        entries.length !== 2 ||
        taskIds.length !== 1 ||
        refs.length !== 1 ||
        refs[0]?.trim().length === 0 ||
        refs[0]?.includes("\0")
      ) {
        throw badRequest("expected exactly one taskId and one acceptanceRef");
      }
      const taskId = await parseRequest(() => ExecutionTaskIdSchema.parse(taskIds[0]));
      const acceptanceRef = await parseRequest(() => AuthorityRefSchema.parse(refs[0]));
      return jsonResponse(await observeApprovalArtifacts(runtime, workItemId, approvalId, taskId, acceptanceRef));
    }
    if (parts[3] === "approvals" && parts.length === 6 && parts[5] === "qa-events" && request.method === "GET") {
      const approvalId = await parseRequest(() => ApprovalIdSchema.parse(parts[4]));
      const entries = [...url.searchParams.entries()];
      let sequence: number | undefined;
      if (entries.length !== 0) {
        const entry = entries[0]!;
        if (
          entries.length !== 1 ||
          entry[0] !== "expectedReviewSequence" ||
          !/^(0|[1-9][0-9]*)$/.test(entry[1]) ||
          !Number.isSafeInteger(Number(entry[1]))
        ) {
          throw badRequest("expected exactly one canonical expectedReviewSequence");
        }
        sequence = Number(entry[1]);
      }
      return jsonResponse(await observeCandidateReviewEvents(runtime, workItemId, approvalId, sequence));
    }
    // Inspection is isolated and subordinate; it cannot settle or accept QA.
    if (
      parts[3] === "approvals" &&
      parts.length === 7 &&
      parts[5] === "qa" &&
      parts[6] === "prepare-test-copy" &&
      request.method === "POST"
    ) {
      if (url.searchParams.size !== 0) throw badRequest("unsupported candidate inspection query");
      const approvalId = await parseRequest(() => ApprovalIdSchema.parse(parts[4]));
      const command = await parseRequest(async () => QaPrepareTestCopyCommandSchema.parse(await readJsonBody(request)));
      try {
        return jsonResponse(await prepareCandidateTestCopy(runtime, workItemId, approvalId, command));
      } finally {
        // Drive release may have requested settlement while inspection owned the WorkItem.
        if (!runtime.schedulerStopped) requestCoalescedRefill(runtime);
      }
    }
    // Genuine reanalysis remains the only human QA decision; ordinary
    // report/submit/retest/accept and candidate acceptance are retired.
    if (
      parts[3] === "approvals" &&
      parts.length === 7 &&
      parts[5] === "qa" &&
      parts[6] === "reanalysis" &&
      request.method === "POST"
    ) {
      const approvalId = await parseRequest(() => ApprovalIdSchema.parse(parts[4]));
      const body = await readJsonBody(request);
      const command = await parseRequest(() => QaReanalysisCommandSchema.parse(body));
      const { actor, expectedReviewSequence, expectedCandidateHash } = command;
      const payload =
        command.reason === "NO_OP_CHALLENGE"
          ? {
              tag: "REANALYSIS_REQUESTED" as const,
              reason: command.reason,
              candidateHash: command.expectedCandidateHash,
              findingIds: command.findingIds,
              owner: command.owner,
              rationale: command.rationale,
            }
          : {
              tag: "REANALYSIS_REQUESTED" as const,
              reason: command.reason,
              candidateHash: null,
              findingIds: command.findingIds,
              owner: command.owner,
              rationale: command.rationale,
            };
      return jsonResponse(
        await requestAcceptanceReanalysis(
          runtime,
          workItemId,
          approvalId,
          expectedCandidateHash,
          expectedReviewSequence,
          actor,
          payload,
        ),
      );
    }
    if (parts[3] === "stage-decision" && parts.length === 4 && request.method === "POST") {
      const body = await readJsonBody(request);
      const command = await parseRequest(() => StageDecisionCommandSchema.parse(body));
      // The receipt is the committed event. Keep the guarded continuation
      // in shutdown custody even after the browser receives that receipt.
      return new Promise<Response>((resolve, reject) => {
        let committed = false;
        const operation = submitStageDecision(runtime, workItemId, command, (event) => {
          resolve(jsonResponse(event));
          committed = true;
        });
        admittedRequests.add(operation);
        void operation.then(
          () => admittedRequests.delete(operation),
          (error: unknown) => {
            admittedRequests.delete(operation);
            if (!committed) reject(error);
            else {
              retainUnprovedInfrastructureFailure(runtime, error);
              console.error("Order deferred committed stage decision", workItemId, error);
            }
          },
        );
      });
    }
    if (parts[3] === "readiness-repair" && parts.length === 4 && request.method === "POST") {
      const body = await readJsonBody(request);
      const command = await parseRequest(() => ReadinessRepairCommandSchema.parse(body));
      return jsonResponse(await submitReadinessRepairUnlocked(runtime, workItemId, command));
    }
    if (parts[3] === "tasks" && parts.length === 4 && request.method === "GET") {
      const entries = [...url.searchParams.entries()];
      if (entries.length === 0) return jsonResponse(await listExecutionTasks(runtime, workItemId));
      if (url.searchParams.get("view") === "action-eligibility") {
        return actionEligibilityResponse(owner, runtime, workItemId, url);
      }
      const entry = entries[0]!;
      if (entries.length !== 1 || entry[0] !== "approvalId") {
        throw badRequest("expected exactly one canonical approvalId");
      }
      const approvalId = await parseRequest(() => ApprovalIdSchema.parse(entry[1]));
      return jsonResponse(await listExecutionTasks(runtime, workItemId, approvalId));
    }
    // The routine browser task-scoped Start route is retired. Signed TODO
    // admission uses only the authenticated scheduler; stale clients get no
    // admission and no write.
    if (parts[3] === "signoff-package" && parts.length === 5 && parts[4] === "artifacts" && request.method === "GET") {
      const expected = await parseRequest(() => {
        const values = url.searchParams.getAll("expectedPackageHash");
        return Sha256Schema.parse(values.length === 1 ? values[0] : undefined);
      });
      return jsonResponse(await observeSignoffPackageArtifacts(runtime, workItemId, expected));
    }
    if (parts[3] === "signoff-package" && parts.length === 4 && request.method === "GET") {
      return jsonResponse(await signoffPackageForWorkItem(runtime, workItemId));
    }
    if (parts[3] === "runs" && parts.length === 4 && request.method === "GET") {
      return jsonResponse(listRuns(runtime, workItemId));
    }
    if (parts[3] === "runs" && parts.length === 4 && request.method === "POST") {
      if (url.searchParams.size !== 0) throw badRequest("unsupported Start query");
      const command = await parseRequest(async () => StartWorkItemRunSchema.parse(await readJsonBody(request)));
      requireOpenCodeAccountStableForRunStart(owner);
      const selected = getWorkItem(runtime, workItemId);
      // Exact affected-stage admission before any Run/Event/provider effect.
      // An unrelated assignment or retained model never blocks this Start.
      const roots = await requireExecutionReadiness(owner, {
        projectId: selected.projectId,
        repositoryRoot: selected.repositoryRoot,
        operation: "continueFromRunId" in command ? undefined : (stageOperationForWorkItem(selected) ?? undefined),
      });
      requireOpenCodeAccountStableForRunStart(owner);
      if (owner.current !== runtime || !roots.includes(selected.repositoryRoot))
        throw new TypeError("stage owner readiness unavailable");
      return jsonResponse(await startStageRun(runtime, workItemId, command), 201);
    }
    if (parts[3] === "resume" && parts.length === 4 && request.method === "POST") {
      return resumeWorkItemResponse(owner, runtime, workItemId, request);
    }
    if (parts[3] === "reconcile-authority" && parts.length === 4 && request.method === "POST") {
      const body = await parseRequest(async () => ReconcileWorkItemAuthoritySchema.parse(await readJsonBody(request)));
      if ("reason" in body) return jsonResponse(await reconcileExecutionAuthority(runtime, workItemId, body));
      if ("expectedReviewSequence" in body) {
        return jsonResponse(await reconcileWorkItemAuthority(runtime, workItemId, body.expectedOwner, body));
      }
      if ("expectedStage" in body) return jsonResponse(await reconcileStageAuthority(runtime, workItemId, body));
      if ("expectedApprovalId" in body)
        return jsonResponse(await reconcileExecutionAuthority(runtime, workItemId, body));
      return jsonResponse(await reconcileWorkItemAuthority(runtime, workItemId, body.expectedOwner, undefined));
    }
    if (parts[3] === "signoff" && parts.length === 4 && request.method === "POST") {
      const body = await readJsonBody(request);
      requireKeys(body, ["expectedPackageHash", "approvedBy"]);
      return jsonResponse(
        await signOffWorkItem(
          runtime,
          workItemId,
          await parseRequest(() => Sha256Schema.parse(body.expectedPackageHash)),
          requireString(body, "approvedBy"),
        ),
      );
    }
  }

  if (parts[0] === "api" && parts[1] === "runs" && parts[2]) {
    const runId = await parseRequest(() => RunIdSchema.parse(parts[2]));
    if (parts[3] === "events" && parts.length === 4 && request.method === "GET") {
      const raw = url.searchParams.get("afterSequence") ?? "0";
      if (!/^[0-9]+$/.test(raw)) throw badRequest("afterSequence must be a non-negative integer");
      return jsonResponse(listRunEvents(runtime, runId, Number(raw)));
    }
    if (parts[3] === "evidence" && parts.length === 4 && request.method === "GET") {
      // D06.4/P6 §35.12: one strict read-only inspection object for the
      // selected Run on the existing evidence endpoint — the current-v3
      // provenance of its retained binding or the anchored historical carrier.
      // No array, no admitted-work mutation, no re-resolution or replay.
      if (url.searchParams.get("view") === "model-selection") {
        const run = getRun(runtime, runId);
        if ([...url.searchParams].length !== 1) throw badRequest("model-selection accepts only its exact view");
        return jsonResponse(readRunModelSelectionInspection(runtime, run));
      }
      const path = url.searchParams.get("path");
      if (path === null) throw badRequest("evidence path query parameter is required");
      return rawResponse(readReferencedEvidence(runtime, runId, path));
    }
    if (parts[3] === "input" && parts.length === 4 && request.method === "POST") {
      const body = await readJsonBody(request);
      requireKeys(body, ["text", "requestEventId"]);
      const rawEventId = body.requestEventId;
      const requestEventId = rawEventId === null ? null : await parseRequest(() => RunEventIdSchema.parse(rawEventId));
      const text = requireString(body, "text");
      requireOpenCodeAccountStableForRunStart(owner);
      const selected = getWorkItem(runtime, getRun(runtime, runId).workItemId);
      await requireExecutionReadiness(owner, {
        projectId: selected.projectId,
        repositoryRoot: selected.repositoryRoot,
      });
      requireOpenCodeAccountStableForRunStart(owner);
      if (owner.current !== runtime) throw new TypeError("Order configuration changed before input");
      return jsonResponse(await submitRunInput(runtime, runId, text, requestEventId));
    }
    if (parts[3] === "cancel" && parts.length === 4 && request.method === "POST") {
      const body = await readJsonBody(request);
      requireKeys(body, []);
      return jsonResponse(await cancelRun(runtime, runId));
    }
  }

  if (
    parts[0] === "api" &&
    parts[1] === "run-events" &&
    parts[2] &&
    (parts[3] === "adopt" || parts[3] === "reject") &&
    parts.length === 4 &&
    request.method === "POST"
  ) {
    if (url.searchParams.size !== 0) throw badRequest("unsupported proposal decision query");
    requireKeys(await readJsonBody(request), []);
    const proposalEventId = await parseRequest(() => RunEventIdSchema.parse(parts[2]));
    if (parts[3] === "adopt") {
      const artifact = await adoptArtifactProposal(runtime, proposalEventId);
      requestCoalescedRefill(runtime);
      return jsonResponse(artifact);
    }
    return jsonResponse(rejectArtifactProposal(runtime, proposalEventId));
  }

  if (
    parts[0] === "api" &&
    parts[1] === "run-events" &&
    parts[2] &&
    parts[3] === "proposal-target" &&
    parts.length === 4 &&
    request.method === "GET"
  ) {
    const proposalEventId = await parseRequest(() => RunEventIdSchema.parse(parts[2]));
    if (url.searchParams.has("view")) {
      const { runId, sequence } = await parseProposalEligibilityQuery(url);
      return jsonResponse(await observeProposalAdoptionEligibility(runtime, proposalEventId, runId, sequence));
    }
    if ([...url.searchParams.keys()].length !== 0) {
      throw badRequest("unsupported proposal-target query");
    }
    return rawResponse(readArtifactProposalTarget(runtime, proposalEventId));
  }

  if (
    parts[0] === "api" &&
    parts[1] === "artifacts" &&
    parts[2] &&
    parts[3] === "content" &&
    parts.length === 4 &&
    request.method === "GET"
  ) {
    return rawResponse(
      await readArtifactContent(runtime, await parseRequest(() => ArtifactRefIdSchema.parse(parts[2]))),
    );
  }

  if (
    parts[0] === "api" &&
    parts[1] === "artifacts" &&
    parts[2] &&
    parts[3] === "content" &&
    parts.length === 4 &&
    request.method === "PUT"
  ) {
    const body = await parseRequest(async () => ExpectedHashArtifactWriteSchema.parse(await readJsonBody(request)));
    return jsonResponse(
      await saveArtifactContent(runtime, await parseRequest(() => ArtifactRefIdSchema.parse(parts[2])), body),
    );
  }

  return errorResponse(404, "NOT_FOUND", "API route not found");
};

export type DaemonServer = Readonly<{
  server: Bun.Server<unknown>;
  bind: BindAddress;
  sessions: LocalSessions;
  stop: () => Promise<void>;
}>;

export const startDaemonServer = (
  owner: CoordinatorRuntimeOwner,
  daemonToken: string,
  bind = resolveDaemonBind(owner.current.environment.PONTIVUS_ORDER_BIND),
): DaemonServer => {
  if (!tokenPattern.test(daemonToken)) {
    throw new TypeError("daemon token is malformed");
  }
  const root = staticRoot();
  const sessions: LocalSessions = {
    daemonToken,
    browserSessions: new Set(),
    connectTokens: new Map(),
  };

  const admittedRequests = new Set<Promise<unknown>>();
  let closing = false;
  let stopping: Promise<void> | undefined;

  const server = Bun.serve({
    hostname: bind.hostname,
    port: bind.port,
    development: false,
    // Readiness and sign-off observations legitimately spawn provider
    // processes and can exceed Bun.serve's 10s default request timeout.
    // Align with the 180s bound already used by the guided setup owner.
    idleTimeout: 180,
    async fetch(request) {
      if (closing) return errorResponse(503, "INTERNAL_ERROR", "daemon is shutting down");
      const url = new URL(request.url);

      if (request.method === "GET" && url.pathname === "/connect") {
        const browserSession = consumeConnectToken(sessions, url.searchParams.get("token"));
        if (browserSession === null) {
          return errorResponse(401, "CONNECT_TOKEN_INVALID", "connect token is invalid or expired");
        }
        const headers = commonHeaders();
        headers.set("Location", "/");
        headers.set("Cache-Control", "no-store");
        headers.set("Set-Cookie", `pontivus_order_session=${browserSession}; Path=/; HttpOnly; SameSite=Strict`);
        return new Response(null, { status: 303, headers });
      }

      if (url.pathname.startsWith("/api/")) {
        const operation = routeApi(owner, sessions, bind, request, url, admittedRequests);
        admittedRequests.add(operation);
        try {
          return await operation;
        } catch (error) {
          const infrastructureFailure = retainUnprovedInfrastructureFailure(owner.current, error);
          if (infrastructureFailure !== null || owner.current.infrastructureFault !== null)
            return errorResponse(
              500,
              "INTERNAL_ERROR",
              "Coordinator infrastructure custody remains unproved; restart is required",
            );
          const failure = classifyHttpFailure(error);
          return errorResponse(
            failure.status,
            failure.code,
            failure.message,
            failure.sourceDiagnostic,
            failure.staleAuthorityOwner,
          );
        } finally {
          admittedRequests.delete(operation);
        }
      }

      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "METHOD_NOT_ALLOWED", "method not allowed");
      }
      const response = staticResponse(root, url.pathname);
      return request.method === "HEAD"
        ? new Response(null, { status: response.status, headers: response.headers })
        : response;
    },
  });
  const stop = (): Promise<void> => {
    if (stopping !== undefined) return stopping;
    closing = true;
    stopping = (async () => {
      // No request can acquire custody after the synchronous ingress fence.
      // Wait even for an abandoned client's already admitted operation.
      while (admittedRequests.size > 0) await Promise.allSettled([...admittedRequests]);
      await server.stop(false);
    })();
    return stopping;
  };
  return { server, bind, sessions, stop };
};

export type RunningDaemon = Readonly<{
  database: Database;
  coordinator: CoordinatorRuntime;
  http: DaemonServer;
  stop: () => Promise<void>;
}>;

const cleanupFailedDaemonStart = async (
  stateRoot: string,
  database: Database | undefined,
  owner: CoordinatorRuntimeOwner | undefined,
  http: DaemonServer | undefined,
): Promise<void> => {
  if (http !== undefined) await http.stop();
  if (owner !== undefined) {
    const current = owner.current;
    await stopSavedOpenCodeAccountControl(current);
    await stopCoordinatorScheduler(current);
    requireRuntimeProcessSettlement(current);
  }
  if (database !== undefined) database.close();
  await settleStateRootCustody(stateRoot);
};

export const startOrderDaemon = async (environment: NodeJS.ProcessEnv = process.env): Promise<RunningDaemon> => {
  if (Bun.version !== "1.4.4") {
    throw new TypeError(`Order requires Bun 1.4.4; found ${Bun.version}`);
  }
  const stateRoot = resolveStateRoot(environment);
  claimDaemonStateRootCustody(stateRoot, environment);
  let database: Database | undefined;
  let owner: CoordinatorRuntimeOwner | undefined;
  let http: DaemonServer | undefined;

  try {
    const config = readOrderConfig(stateRoot);
    database = openOrderDatabase(stateRoot);
    const initial = createCoordinatorRuntime(database, stateRoot, environment, config);
    requireDurableCoordinatorOwnership(initial);
    // §21: claimDaemonStateRootCustody already proved predecessor drainage.
    // Only this cold entry point may adopt old receipts. Keep each key fenced
    // through durable request settlement, never signal a potentially reused id.
    initial.unresolvedOperationCustody = true;
    for (const key of readOperationCustodyKeys(stateRoot)) initial.operationCustody.set(key, null);
    const daemonToken = loadOrCreateDaemonToken(stateRoot);
    owner = createCoordinatorRuntimeOwner(initial);

    const git = await gitVersion();
    if (!/^git version [0-9]+\.[0-9]+\.[0-9]+/.test(git)) {
      throw new TypeError("Git version probe returned an unexpected result");
    }

    // Structural root discovery is deliberately separate from post-reconcile
    // readiness. Each structurally coherent root gets its own source pass;
    // only roots that prove source convergence may enter cold recovery.
    const configuredRoots = await readyRepositoryRoots(config);
    await reconcileCoherentRepositorySources(initial, configuredRoots);
    const coherentRoots = await readyRepositoryRoots(config, initial);
    await recoverInterruptedRuns(initial, coherentRoots);
    await resumeSchedulerForReadiness(owner);

    http = startDaemonServer(owner, daemonToken);
    let stopped = false;
    let stopping: Promise<void> | undefined;
    return {
      database,
      get coordinator() {
        return owner!.current;
      },
      http,
      stop: async () => {
        if (stopped) return;
        if (stopping !== undefined) return stopping;
        stopping = (async () => {
          await http?.stop();
          const current = owner!.current;
          await stopSavedOpenCodeAccountControl(current);
          await stopCoordinatorScheduler(current);
          requireRuntimeProcessSettlement(current);
          await closeOrderDatabase(stateRoot, database!);
          stopped = true;
        })();
        try {
          await stopping;
        } finally {
          if (!stopped) stopping = undefined;
        }
      },
    };
  } catch (error) {
    if (processSettlementUnproved(error)) {
      if (owner !== undefined) retainUnprovedProcessSettlement(owner.current, error);
      throw error;
    }
    try {
      await cleanupFailedDaemonStart(stateRoot, database, owner, http);
    } catch (drainError) {
      throw new AggregateError([error, drainError], "daemon startup failed and prior custody remains unproved");
    }
    throw error;
  }
};
