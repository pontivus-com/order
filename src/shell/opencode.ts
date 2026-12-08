import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import {
  OpenCode,
  type OpenCodeClient,
  type PermissionRule,
  type SessionInfo,
  type SessionMessageInfo,
} from "@opencode/client";
import {
  IsoDateTimeSchema,
  OpenCodeAccountIdSchema,
  OpenCodeAccountSchema,
  OpenCodeModelRefSchema,
  ModelSelectionOriginSchema,
  type ModelSelectionOrigin,
  ProviderDiagnosticRecordSchema,
  ProviderTurnOutcomeSchema,
  type ArtifactRef,
  type ExecutionTask,
  type OpenCodeAccount,
  type OpenCodeAccountId,
  type OpenCodeModelRef,
  type ProviderDiagnosticRecord,
  type ProviderTurnOutcome,
  repositoryPathNamesAgentInstruction,
  RepositoryPatternSchema,
  type RepositoryPath,
  type RepositoryPattern,
  type Run,
  type RunEventId,
  type RunEventPayload,
  RunEventPayloadSchema,
  type RunEventPayloadJsonSchemaOptions,
  type RunEventPayloadTag,
  type RunRole,
} from "../core/contracts.ts";
import { canonicalJson } from "../core/canonical.ts";
import {
  providerEventJsonSchemaTextForRole,
  providerEventSchemaForRole,
  providerTagsForRole,
} from "../core/execution.ts";
import {
  enumerateAgentInstructions,
  proveWorkspaceEscapeConstraints,
  readWorkingTreeFile,
  workspaceSymlinkPaths,
} from "./repository.ts";
import {
  processOutputLimitBytes,
  runProcess,
  runTerminalProcess,
  startManagedProcess,
  type ManagedProcess,
  type TerminalProcessResult,
} from "./process.ts";
import {
  nowIsoDateTime,
  secureTokenHex,
  sha256,
  sha256TextHex,
} from "./runtime.ts";

const openCodeVersion = "2.4.4";
const openCodeVersionOutput = `opencode v${openCodeVersion}`;
// The installed productive binary and generated client are one exact audited
// OpenCode release; a version family or newer binary is not admissible.
type OpenCodeSemver = readonly [number, number, number];
const minimumOpenCodeVersion: OpenCodeSemver = [2, 4, 4];
const parseOpenCodeVersion = (value: string): OpenCodeSemver | null => {
  const match = /^(?:opencode v)?(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  return match === null
    ? null
    : [Number(match[1]), Number(match[2]), Number(match[3])];
};
const supportedOpenCodeVersion = (value: string): boolean => {
  const parsed = parseOpenCodeVersion(value);
  return (
    parsed !== null &&
    parsed.every((part, index) => part === minimumOpenCodeVersion[index])
  );
};
const startupTimeoutMillis = 60_000;
const productiveTurnTimeoutMillis = 3_600_000;
const terminalPollMillis = 250;
const postInterruptPollMillis = 5_000;
const diagnosticStderrHeadBytes = 8 * 1024;
const diagnosticStderrTailBytes = 8 * 1024;
const diagnosticLineCharacterLimit = 16 * 1024;
const diagnosticTruncationMarker = new TextEncoder().encode(
  "\n...[stderr truncated]...\n",
);
const diagnosticEncoder = new TextEncoder();
const sensitiveEnvironmentName =
  /(?:TOKEN|SECRET|PASSWORD|API_?KEY|CREDENTIAL|AUTH)/i;

const runtimeEnvironmentNames = [
  "PATH",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TMPDIR",
  "TMP",
  "TEMP",
  "TERM",
  "COLORTERM",
  "NO_COLOR",
] as const;

type DiagnosticStderrCapture = Readonly<{
  reset: () => void;
  record: (line: string) => void;
  snapshot: () => Uint8Array | null;
  redact: (text: string) => string;
}>;

export type OpenCodeServer = Readonly<{
  client: OpenCodeClient;
  process: ManagedProcess;
  model: OpenCodeModelRef;
  workspace: string;
  diagnosticStderr: DiagnosticStderrCapture;
  startupDeadline: number;
  // Exact permissions and session identity returned by shared admission.
  binding: Readonly<{
    sessionId: string;
    permissions: readonly PermissionRule[];
    mcpServerNames: readonly string[];
  }> | null;
}>;

/** Origin of an effective instruction model selection retained for a Run (D06.2). */
export type InstructionModelOrigin = ModelSelectionOrigin;

/**
 * The exact effective model selection retained at a Run's D05.3 binding point.
 * Accepts both core's resolver result (`{ model, origin }`) and the
 * `{ model, modelOrigin }` fields carried by a retained `InstructionMethod`.
 */
export type SelectedInstructionModel = Readonly<{
  model: OpenCodeModelRef;
  modelOrigin?: InstructionModelOrigin;
  origin?: InstructionModelOrigin;
}>;

/** Canonical, frozen form emitted to the capture callback. */
type VerifiedInstructionModel = Readonly<{
  model: OpenCodeModelRef;
  modelOrigin: InstructionModelOrigin;
}>;

/** Fail closed on an unreadable or malformed retained selection. */
const requireSelectedInstructionModel = (
  value: SelectedInstructionModel | null | undefined,
): VerifiedInstructionModel | null => {
  if (value === undefined || value === null) return null;
  const model = OpenCodeModelRefSchema.parse(value.model);
  const origin = ModelSelectionOriginSchema.parse(
    value.modelOrigin ?? value.origin,
  );
  if (
    value.modelOrigin !== undefined &&
    value.origin !== undefined &&
    value.modelOrigin !== value.origin
  ) {
    throw new TypeError("retained instruction model origins disagree");
  }
  return Object.freeze({ model, modelOrigin: origin });
};

const concatBytes = (left: Uint8Array, right: Uint8Array): Uint8Array => {
  const result = new Uint8Array(left.byteLength + right.byteLength);
  result.set(left);
  result.set(right, left.byteLength);
  return result;
};

const knownDiagnosticSecrets = (
  sourceEnvironment: NodeJS.ProcessEnv,
  password: string,
): readonly string[] =>
  [
    ...new Set([
      password,
      basicAuthorization(password),
      ...Object.entries(sourceEnvironment).flatMap(([name, value]) =>
        sensitiveEnvironmentName.test(name) &&
        value !== undefined &&
        value.length > 0
          ? [value]
          : [],
      ),
    ]),
  ].filter((value) => value.length > 0);

const redactDiagnosticText = (
  text: string,
  secrets: readonly string[],
): string =>
  text
    .split(/\r?\n/)
    .map((line) =>
      secrets.some((secret) => line.includes(secret))
        ? "[REDACTED SECRET LINE]"
        : line,
    )
    .join("\n");

const boundedDiagnosticLine = (line: string): string => {
  if (line.length <= diagnosticLineCharacterLimit) return line;
  const half = Math.floor(diagnosticLineCharacterLimit / 2);
  return `${line.slice(0, half)}...[line truncated]...${line.slice(-half)}`;
};

const createDiagnosticStderrCapture = (
  secrets: readonly string[],
): DiagnosticStderrCapture => {
  let complete: Uint8Array = new Uint8Array();
  let head: Uint8Array = new Uint8Array();
  let tail: Uint8Array = new Uint8Array();
  let truncated = false;

  const reset = (): void => {
    complete = new Uint8Array();
    head = new Uint8Array();
    tail = new Uint8Array();
    truncated = false;
  };

  const record = (line: string): void => {
    const redacted = redactDiagnosticText(boundedDiagnosticLine(line), secrets);
    const chunk = diagnosticEncoder.encode(redacted + "\n");
    if (!truncated) {
      const combined = concatBytes(complete, chunk);
      if (
        combined.byteLength <=
        diagnosticStderrHeadBytes + diagnosticStderrTailBytes
      ) {
        complete = combined;
        return;
      }
      head = combined.slice(0, diagnosticStderrHeadBytes);
      tail = combined.slice(-diagnosticStderrTailBytes);
      complete = new Uint8Array();
      truncated = true;
      return;
    }
    tail = concatBytes(tail, chunk).slice(-diagnosticStderrTailBytes);
  };

  const snapshot = (): Uint8Array | null => {
    const bytes = truncated
      ? concatBytes(concatBytes(head, diagnosticTruncationMarker), tail)
      : complete;
    return bytes.byteLength === 0 ? null : bytes.slice();
  };

  return {
    reset,
    record,
    snapshot,
    redact: (text) => redactDiagnosticText(text, secrets),
  };
};

const sleep = (milliseconds: number): Promise<void> =>
  new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));

const requireAbsoluteStateRoot = (stateRoot: string): string => {
  if (!isAbsolute(stateRoot))
    throw new TypeError("OpenCode state root must be absolute");
  return stateRoot;
};

const requireNonEmpty = (name: string, value: string | undefined): string => {
  if (value === undefined || value.length === 0 || value.includes("\0")) {
    throw new TypeError(`${name} must be non-empty`);
  }
  return value;
};

export const resolveOpenCodeBinary = (
  environment: NodeJS.ProcessEnv = process.env,
): string => {
  const value = environment.PONTIVUS_ORDER_OPENCODE_BIN;
  return value === undefined
    ? "opencode"
    : requireNonEmpty("PONTIVUS_ORDER_OPENCODE_BIN", value);
};

const copyRuntimeEnvironment = (
  source: NodeJS.ProcessEnv,
): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const name of runtimeEnvironmentNames) {
    const value = source[name];
    if (value !== undefined) result[name] = value;
  }
  return result;
};

const prepareOpenCodeState = (
  stateRoot: string,
): Readonly<{
  home: string;
  config: string;
  data: string;
  state: string;
  cache: string;
  database: string;
}> => {
  const root = join(requireAbsoluteStateRoot(stateRoot), "opencode");
  const directories = {
    home: join(root, "home"),
    config: join(root, "config"),
    data: join(root, "data"),
    state: join(root, "state"),
    cache: join(root, "cache"),
  };
  mkdirSync(root, { recursive: true, mode: 0o700 });
  for (const directory of Object.values(directories)) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
  }
  return { ...directories, database: join(root, "opencode.db") };
};

export const buildOpenCodeEnvironment = (
  stateRoot: string,
  source: NodeJS.ProcessEnv = process.env,
  password?: string,
  processPrivateRoot?: string,
  inlineConfig?: string,
): Readonly<Record<string, string>> => {
  const paths = prepareOpenCodeState(stateRoot);
  const home =
    processPrivateRoot === undefined
      ? paths.home
      : join(processPrivateRoot, "home");
  const config =
    processPrivateRoot === undefined
      ? paths.config
      : join(processPrivateRoot, "config");
  if (processPrivateRoot !== undefined) {
    mkdirSync(home, { recursive: true, mode: 0o700 });
    mkdirSync(config, { recursive: true, mode: 0o700 });
  }
  return {
    ...copyRuntimeEnvironment(source),
    HOME: home,
    XDG_CONFIG_HOME: config,
    XDG_DATA_HOME: paths.data,
    XDG_STATE_HOME: paths.state,
    XDG_CACHE_HOME: paths.cache,
    OPENCODE_DB: paths.database,
    OPENCODE_DISABLE_PROJECT_CONFIG: "1",
    OPENCODE_DISABLE_CLAUDE_CODE: "1",
    OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: "1",
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    ...(processPrivateRoot === undefined
      ? {}
      : { OPENCODE_CONFIG_DIR: config }),
    ...(inlineConfig === undefined
      ? {}
      : { OPENCODE_CONFIG_CONTENT: inlineConfig }),
    ...(password === undefined ? {} : { OPENCODE_PASSWORD: password }),
  };
};

export const productiveOpenCodeConfig = (
  role: RunRole,
  referenceRoots: readonly string[],
): string =>
  canonicalJson(
    role === "STAGE"
      ? {
          references: Object.fromEntries(
            [...referenceRoots].sort().map((path, index) => [
              `order-reference-${String(index + 1).padStart(3, "0")}`,
              {
                path,
                description:
                  "Order STAGE external reference; non-authoritative read-only evidence.",
              },
            ]),
          ),
        }
      : {},
  );

export const assertNoOpenCodeSystemConfig = (path = "/etc/opencode"): void => {
  if (existsSync(path)) {
    throw new TypeError(`OpenCode system configuration exists at ${path}`);
  }
};

const decodeText = (bytes: Uint8Array): string =>
  new TextDecoder("utf-8", { fatal: true }).decode(bytes);

export const assertOpenCodeBinaryVersion = async (
  binary: string,
  cwd: string,
  environment: Readonly<Record<string, string>>,
): Promise<void> => {
  const result = await runProcess([binary, "--version"], cwd, environment, 30);
  if (result.timedOut || result.cancelled || result.exitCode !== 0) {
    throw new TypeError("OpenCode binary version probe failed");
  }
  if (!supportedOpenCodeVersion(decodeText(result.stdout))) {
    throw new TypeError(
      `OpenCode binary must be exact version ${openCodeVersion}`,
    );
  }
};

const basicAuthorization = (password: string): string =>
  `Basic ${Buffer.from(`opencode:${password}`, "utf8").toString("base64")}`;

const parseLoopbackEndpoint = (line: string): string | null => {
  const match = /^server listening on (http:\/\/127\.0\.0\.1:[0-9]+)$/.exec(
    line,
  );
  const endpoint = match?.[1];
  if (endpoint === undefined) return null;
  const url = new URL(endpoint);
  const port = Number(url.port);
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new TypeError("OpenCode reported an invalid loopback endpoint");
  }
  return url.origin;
};

const requireReadable = (
  stream: ReadableStream<Uint8Array> | number | undefined,
  name: string,
): ReadableStream<Uint8Array> => {
  if (!(stream instanceof ReadableStream)) {
    throw new TypeError(`OpenCode ${name} is not readable`);
  }
  return stream;
};

const consumeTextStream = async (
  stream: ReadableStream<Uint8Array>,
  onLine: (line: string) => void,
): Promise<void> => {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0;
  let pending = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > processOutputLimitBytes) {
        throw new TypeError(
          "OpenCode output exceeded the bounded process-output limit",
        );
      }
      pending += decoder.decode(value, { stream: true });
      while (true) {
        const newline = pending.indexOf("\n");
        if (newline === -1) break;
        const line = pending.slice(0, newline).replace(/\r$/, "");
        pending = pending.slice(newline + 1);
        onLine(line);
      }
    }
    pending += decoder.decode();
    if (pending.length > 0) onLine(pending.replace(/\r$/, ""));
  } finally {
    reader.releaseLock();
  }
};

const startOutputDrain = (
  child: ManagedProcess,
  diagnosticStderr: DiagnosticStderrCapture,
): Readonly<{ endpoint: Promise<string> }> => {
  let settled = false;
  let resolveEndpoint!: (endpoint: string) => void;
  let rejectEndpoint!: (error: unknown) => void;
  const endpoint = new Promise<string>((resolvePromise, rejectPromise) => {
    resolveEndpoint = resolvePromise;
    rejectEndpoint = rejectPromise;
  });

  const stdout = consumeTextStream(
    requireReadable(child.stdout, "stdout"),
    (line) => {
      if (settled) return;
      const parsed = parseLoopbackEndpoint(line);
      if (parsed !== null) {
        settled = true;
        resolveEndpoint(parsed);
      }
    },
  );
  const stderr = consumeTextStream(
    requireReadable(child.stderr, "stderr"),
    diagnosticStderr.record,
  );

  const fail = (error: unknown): void => {
    if (!settled) {
      settled = true;
      rejectEndpoint(error);
    }
    void child.terminate().catch(() => undefined);
  };
  void stdout.then(() => {
    if (!settled)
      fail(new TypeError("OpenCode stdout closed before readiness"));
  }, fail);
  void stderr.catch(fail);
  void child.exited.then((exitCode) => {
    if (!settled)
      fail(
        new TypeError(`OpenCode exited before readiness with code ${exitCode}`),
      );
  });

  return { endpoint };
};

export const withDeadlineSignal = (
  deadline: number,
  maximumMillis: number,
): AbortSignal => {
  const remaining = Math.max(1, deadline - Date.now());
  return AbortSignal.timeout(Math.min(remaining, maximumMillis));
};

const waitForServerInfo = async (
  client: OpenCodeClient,
  deadline: number,
): Promise<void> => {
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const info = await client.server.info({
        signal: withDeadlineSignal(deadline, 2_000),
      });
      if (!supportedOpenCodeVersion(info.version)) {
        throw new TypeError(
          `OpenCode server version ${info.version} is not exact version ${openCodeVersion}`,
        );
      }
      return;
    } catch (error) {
      lastError = error;
      if (
        error instanceof TypeError &&
        error.message.includes("is not a supported 2.x release")
      )
        throw error;
      await sleep(100);
    }
  }
  throw new TypeError("OpenCode server readiness timed out", {
    cause: lastError,
  });
};

const requireConfiguredModel = async (
  client: OpenCodeClient,
  workspace: string,
  model: OpenCodeModelRef,
  deadline: number,
): Promise<void> => {
  // OpenCode 2.4 no longer blocks model/plugin discovery on plugin loading, so
  // a freshly started server can briefly report an empty catalog. Poll the
  // configured entry within the existing startup deadline instead of treating
  // the first empty answer as a permanent unavailability.
  let observedCatalogue = false;
  while (Date.now() < deadline) {
    const result = await client.model.list(
      { location: { directory: workspace } },
      {
        signal: withDeadlineSignal(
          deadline,
          Math.max(1, deadline - Date.now()),
        ),
      },
    );
    if (
      result.data.some(
        (candidate) =>
          candidate.enabled &&
          candidate.providerID === model.providerID &&
          candidate.id === model.id,
      )
    ) {
      return;
    }
    observedCatalogue = true;
    const remaining = deadline - Date.now();
    if (remaining <= 100) {
      if (remaining > 0) await sleep(remaining);
      break;
    }
    await sleep(100);
  }
  throw new TypeError(observedCatalogue
    ? `configured OpenCode model is unavailable: ${model.providerID}/${model.id}`
    : `OpenCode model binding deadline expired before catalogue observation: ${model.providerID}/${model.id}`);
};

/** Wait briefly for plugin-provided capabilities to load. OpenCode 2.4 returns
 * list catalogs without waiting for plugins; a bounded probe preserves the
 * previous admission behavior without stalling installations that have none. */
const awaitPluginReadiness = async (
  client: OpenCodeClient,
  workspace: string,
  deadline: number,
  windowMillis = 10_000,
): Promise<void> => {
  const until = Math.min(deadline, Date.now() + windowMillis);
  for (;;) {
    try {
      const plugins = await client.plugin.list(
        { location: { directory: workspace } },
        {
          signal: withDeadlineSignal(
            deadline,
            Math.max(1, deadline - Date.now()),
          ),
        },
      );
      if (plugins.data.length > 0) return;
    } catch {
      // Transient startup errors are retried within the window.
    }
    if (Date.now() >= until) return;
    await sleep(100);
  }
};

export type OpenCodeProviderProcess = Readonly<{
  client: OpenCodeClient;
  process: ManagedProcess;
  workspace: string;
  deadline: number;
  diagnosticStderr: DiagnosticStderrCapture;
}>;

/** Pure request rule for the pinned provider control API. */
export const providerControlRequestHeaders = (
  pathname: string,
  original?: HeadersInit,
): Headers => {
  const headers = new Headers(original);
  // The pinned provider advertises Brotli on JSON control endpoints that the
  // pinned Bun client cannot reconstruct. Event streams are excluded because
  // forcing identity on them breaks the provider's live event bus.
  if (pathname !== "/api/event") headers.set("Accept-Encoding", "identity");
  return headers;
};

export const providerControlFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> => {
  const url = new URL(
    input instanceof Request
      ? input.url
      : input instanceof URL
        ? input.href
        : input,
  );
  if (url.pathname === "/api/event") return globalThis.fetch(input, init);
  const headers = providerControlRequestHeaders(
    url.pathname,
    init?.headers ?? (input instanceof Request ? input.headers : undefined),
  );
  return globalThis.fetch(input, { ...init, headers });
};

const startOpenCodeProviderProcess = async (
  stateRoot: string,
  workspace: string,
  sourceEnvironment: NodeJS.ProcessEnv,
  productiveConfig?: string,
): Promise<OpenCodeProviderProcess> => {
  assertNoOpenCodeSystemConfig();
  const binary = resolveOpenCodeBinary(sourceEnvironment);
  const password = secureTokenHex();
  const persistentRoot = join(requireAbsoluteStateRoot(stateRoot), "opencode");
  mkdirSync(persistentRoot, { recursive: true, mode: 0o700 });
  const processRoot =
    productiveConfig === undefined
      ? undefined
      : mkdtempSync(join(persistentRoot, "productive-"));
  const environment = buildOpenCodeEnvironment(
    stateRoot,
    sourceEnvironment,
    password,
    processRoot,
    productiveConfig,
  );
  await assertOpenCodeBinaryVersion(binary, workspace, environment);

  const child = startManagedProcess(
    [binary, "serve", "--hostname", "127.0.0.1", "--port", "0"],
    workspace,
    environment,
  );
  const diagnosticStderr = createDiagnosticStderrCapture(
    knownDiagnosticSecrets(sourceEnvironment, password),
  );
  const drain = startOutputDrain(child, diagnosticStderr);
  const deadline = Date.now() + startupTimeoutMillis;

  try {
    let startupTimer: ReturnType<typeof setTimeout> | undefined;
    const endpoint = await Promise.race([
      drain.endpoint,
      new Promise<never>((_, reject) => {
        const delay = Math.max(1, deadline - Date.now());
        startupTimer = setTimeout(
          () => reject(new TypeError("OpenCode startup timed out")),
          delay,
        );
      }),
    ]).finally(() => {
      if (startupTimer !== undefined) clearTimeout(startupTimer);
    });
    // The pinned OpenCode server may advertise Brotli on its control API; the
    // pinned Bun fetch client cannot reconstruct that encoding on every
    // response. Request identity encoding explicitly so canonical control
    // responses are read as the exact bytes the server produced.
    const controlFetch = ((input: RequestInfo | URL, init?: RequestInit) =>
      providerControlFetch(input, init)) as typeof globalThis.fetch;
    const client = OpenCode.make({
      baseUrl: endpoint,
      headers: { Authorization: basicAuthorization(password) },
      fetch: controlFetch,
    });
    await waitForServerInfo(client, deadline);
    if (processRoot === undefined) {
      return { client, process: child, workspace, deadline, diagnosticStderr };
    }
    const cleanup = (): void =>
      rmSync(processRoot, { recursive: true, force: true });
    const process: ManagedProcess = {
      ...child,
      terminate: async () => {
        const exitCode = await child.terminate();
        cleanup();
        return exitCode;
      },
    };
    return { client, process, workspace, deadline, diagnosticStderr };
  } catch (error) {
    try {
      await child.terminate();
    } catch (settlement) {
      throw new AggregateError(
        [error, settlement],
        "OpenCode startup and process settlement failed",
      );
    }
    if (processRoot !== undefined)
      rmSync(processRoot, { recursive: true, force: true });
    throw error;
  }
};

const openCodeAccountIntegrationId = "opencode";
const openCodeAccountMethodId = "device";
const openCodeConsoleDefaultEndpoint = "https://opencode.ai/console";

export type OpenCodeAccountOAuthStart = Readonly<{
  providerAttemptId: string;
  authorizationUrl: string;
  instructions: string;
  expiresAt: string;
}>;

export type OpenCodeAccountOAuthStatus = Readonly<
  | { status: "PENDING"; message: null }
  | { status: "COMPLETED"; message: null }
  | { status: "FAILED"; message: string }
  | { status: "EXPIRED"; message: null }
>;

const accountControlWorkspace = (stateRoot: string): string => {
  const workspace = join(
    requireAbsoluteStateRoot(stateRoot),
    "opencode",
    "account-control",
  );
  mkdirSync(workspace, { recursive: true, mode: 0o700 });
  return workspace;
};

const waitForOpenCodeLocationIntegration = async (
  control: OpenCodeProviderProcess,
): Promise<void> => {
  let lastError: unknown = null;
  while (Date.now() < control.deadline) {
    try {
      const result = await control.client.integration.list(
        { location: { directory: control.workspace } },
        {
          signal: withDeadlineSignal(
            control.deadline,
            Math.max(1, control.deadline - Date.now()),
          ),
        },
      );
      if (
        result.data.some(
          (integration) => integration.id === openCodeAccountIntegrationId,
        )
      ) {
        return;
      }
      lastError = new TypeError(
        "OpenCode account integration is not registered yet",
      );
    } catch (error) {
      lastError = error;
    }
    await sleep(100);
  }
  throw new TypeError("OpenCode account integration readiness timed out", {
    cause: lastError,
  });
};

export const startOpenCodeAccountControl = async (
  stateRoot: string,
  sourceEnvironment: NodeJS.ProcessEnv = process.env,
): Promise<OpenCodeProviderProcess> => {
  const control = await startOpenCodeProviderProcess(
    stateRoot,
    accountControlWorkspace(stateRoot),
    sourceEnvironment,
  );
  try {
    await waitForOpenCodeLocationIntegration(control);
    return control;
  } catch (error) {
    try {
      await control.process.terminate();
    } catch (settlement) {
      throw new AggregateError(
        [error, settlement],
        "OpenCode account startup and process settlement failed",
      );
    }
    throw error;
  }
};

export const stopOpenCodeAccountControl = async (
  control: OpenCodeProviderProcess,
): Promise<void> => {
  await control.process.terminate();
};

const accountStatus = (
  status:
    | Readonly<{ status: "needs_auth"; message: string; url?: string }>
    | undefined,
): OpenCodeAccount["status"] =>
  status === undefined
    ? { status: "READY" }
    : {
        status: "NEEDS_AUTH",
        message: status.message,
        url: status.url ?? null,
      };

export const listOpenCodeAccounts = async (
  control: OpenCodeProviderProcess,
  signal?: AbortSignal,
): Promise<readonly OpenCodeAccount[]> => {
  const result = await control.client.integration.get(
    {
      integrationID: openCodeAccountIntegrationId,
      location: { directory: control.workspace },
    },
    signal === undefined ? undefined : { signal },
  );
  const first = result.data.connections[0];
  const activeCredentialId = first?.type === "credential" ? first.id : null;
  return result.data.connections
    .flatMap((connection) => {
      if (connection.type !== "credential" || connection.method !== "oauth")
        return [];
      return [
        OpenCodeAccountSchema.parse({
          id: OpenCodeAccountIdSchema.parse(connection.id),
          label: connection.label,
          active: connection.id === activeCredentialId,
          status: accountStatus(connection.status),
        }),
      ];
    })
    .sort(
      (left, right) =>
        Number(right.active) - Number(left.active) ||
        left.label.localeCompare(right.label) ||
        left.id.localeCompare(right.id),
    );
};

export const usableActiveOpenCodeAccount = (
  accounts: readonly OpenCodeAccount[],
): OpenCodeAccount | undefined =>
  accounts.find(
    (account) => account.active && account.status.status === "READY",
  );

export const observeSavedOpenCodeAccounts = async (
  stateRoot: string,
  sourceEnvironment: NodeJS.ProcessEnv = process.env,
): Promise<readonly OpenCodeAccount[]> => {
  const control = await startOpenCodeAccountControl(
    stateRoot,
    sourceEnvironment,
  );
  try {
    return await listOpenCodeAccounts(
      control,
      withDeadlineSignal(control.deadline, startupTimeoutMillis),
    );
  } finally {
    await stopOpenCodeAccountControl(control);
  }
};

export const activateOpenCodeAccount = async (
  control: OpenCodeProviderProcess,
  accountId: OpenCodeAccountId,
): Promise<void> => {
  await control.client.credential.activate({
    credentialID: OpenCodeAccountIdSchema.parse(accountId),
  });
};

export const renameOpenCodeAccount = async (
  control: OpenCodeProviderProcess,
  accountId: OpenCodeAccountId,
  label: string,
): Promise<void> => {
  await control.client.credential.update({
    credentialID: OpenCodeAccountIdSchema.parse(accountId),
    label,
  });
};

export const removeOpenCodeAccount = async (
  control: OpenCodeProviderProcess,
  accountId: OpenCodeAccountId,
): Promise<void> => {
  await control.client.credential.remove({
    credentialID: OpenCodeAccountIdSchema.parse(accountId),
  });
};

const requireDefaultConsoleAuthorizationUrl = (value: string): string => {
  const candidate = new URL(value);
  const expected = new URL(openCodeConsoleDefaultEndpoint);
  if (candidate.protocol !== "https:" || candidate.origin !== expected.origin) {
    throw new TypeError(
      "OpenCode account authorization URL is not the pinned Console origin",
    );
  }
  return candidate.href;
};

export const startOpenCodeAccountOAuth = async (
  control: OpenCodeProviderProcess,
  label: string,
): Promise<OpenCodeAccountOAuthStart> => {
  const result = await control.client.integration.oauth.connect({
    integrationID: openCodeAccountIntegrationId,
    methodID: openCodeAccountMethodId,
    label,
    location: { directory: control.workspace },
  });
  return {
    providerAttemptId: result.data.attemptID,
    authorizationUrl: requireDefaultConsoleAuthorizationUrl(result.data.url),
    instructions: result.data.instructions,
    expiresAt: IsoDateTimeSchema.parse(
      new Date(result.data.time.expires).toISOString(),
    ),
  };
};

export const pollOpenCodeAccountOAuth = async (
  control: OpenCodeProviderProcess,
  providerAttemptId: string,
): Promise<OpenCodeAccountOAuthStatus> => {
  const result = await control.client.integration.oauth.status({
    integrationID: openCodeAccountIntegrationId,
    attemptID: providerAttemptId,
    location: { directory: control.workspace },
  });
  switch (result.data.status) {
    case "pending":
      return { status: "PENDING", message: null };
    case "complete":
      return { status: "COMPLETED", message: null };
    case "failed":
      return { status: "FAILED", message: result.data.message };
    case "expired":
      return { status: "EXPIRED", message: null };
  }
};

export const cancelOpenCodeAccountOAuth = async (
  control: OpenCodeProviderProcess,
  providerAttemptId: string,
): Promise<void> => {
  await control.client.integration.oauth.cancel({
    integrationID: openCodeAccountIntegrationId,
    attemptID: providerAttemptId,
    location: { directory: control.workspace },
  });
};

export const listAvailableOpenCodeModels = async (
  stateRoot: string,
  sourceEnvironment: NodeJS.ProcessEnv = process.env,
): Promise<readonly OpenCodeModelRef[]> => {
  // Model discovery is installation-owned control, not productive project work.
  const provider = await startOpenCodeAccountControl(
    stateRoot,
    sourceEnvironment,
  );
  try {
    await awaitPluginReadiness(
      provider.client,
      provider.workspace,
      provider.deadline,
    );
    // OpenCode 2.4.4 publishes the configured provider catalog after the
    // account-control server becomes location-ready. Keep exact availability
    // validation, but do not mistake that bounded startup window for an empty
    // catalog.
    const catalogDeadline = Math.min(provider.deadline, Date.now() + 10_000);
    for (;;) {
      const result = await provider.client.model.list(
        { location: { directory: provider.workspace } },
        {
          signal: withDeadlineSignal(
            provider.deadline,
            Math.max(1, provider.deadline - Date.now()),
          ),
        },
      );
      const models = new Map<string, OpenCodeModelRef>();
      for (const candidate of result.data) {
        if (!candidate.enabled) continue;
        const model = OpenCodeModelRefSchema.parse({
          providerID: candidate.providerID,
          id: candidate.id,
        });
        models.set(model.providerID + "\0" + model.id, model);
      }
      if (models.size > 0 || Date.now() >= catalogDeadline) {
        return [...models.values()].sort((left, right) =>
          (left.providerID + "/" + left.id).localeCompare(
            right.providerID + "/" + right.id,
          ),
        );
      }
      await sleep(100);
    }
  } finally {
    await stopOpenCodeAccountControl(provider);
  }
};

export const startOpenCodeServer = async (
  stateRoot: string,
  workspace: string,
  model: OpenCodeModelRef,
  sourceEnvironment: NodeJS.ProcessEnv = process.env,
  productiveConfig = canonicalJson({}),
): Promise<OpenCodeServer> => {
  const configuredModel = OpenCodeModelRefSchema.parse(model);
  const provider = await startOpenCodeProviderProcess(
    stateRoot,
    workspace,
    sourceEnvironment,
    productiveConfig,
  );
  try {
    await waitForOpenCodeLocationIntegration(provider);
    await requireConfiguredModel(
      provider.client,
      workspace,
      configuredModel,
      provider.deadline,
    );
    return {
      client: provider.client,
      process: provider.process,
      model: configuredModel,
      workspace,
      diagnosticStderr: provider.diagnosticStderr,
      startupDeadline: provider.deadline,
      binding: null,
    };
  } catch (error) {
    try {
      await provider.process.terminate();
    } catch (settlement) {
      throw new AggregateError(
        [error, settlement],
        "OpenCode server startup and process settlement failed",
      );
    }
    throw error;
  }
};
export const stopOpenCodeServer = async (
  server: OpenCodeServer,
): Promise<void> => {
  await server.process.terminate();
};

const denyAllRule = (): PermissionRule => ({
  action: "*",
  resource: "*",
  effect: "deny",
});

export const normalizeOpenCodeMcpNamespace = (serverName: string): string =>
  serverName.replace(/[^A-Za-z0-9_-]/g, "_");

const repositoryScopeCapabilityResource = (
  pattern: RepositoryPattern,
): string => {
  const canonical = RepositoryPatternSchema.parse(pattern);
  const globMeta = "*?{}[]!()+@";
  let firstMeta = -1;
  for (let index = 0; index < canonical.length; index += 1) {
    if (globMeta.includes(canonical[index] ?? "")) {
      firstMeta = index;
      break;
    }
  }
  if (firstMeta < 0) return canonical;
  return canonical.slice(0, firstMeta) + "*";
};

export const openCodePermissionRules = (
  role: RunRole,
  task: ExecutionTask | null,
  referenceRoots: readonly string[],
  skillIds: readonly string[] = [],
  mcpServerNames: readonly string[] = [],
  protectedPaths: readonly RepositoryPath[] = [],
  symlinkPaths: readonly RepositoryPath[] = [],
): readonly PermissionRule[] => {
  if (role !== "STAGE" && task === null) {
    throw new TypeError(
      "post-signoff OpenCode permissions require an ExecutionTask",
    );
  }

  const rules: PermissionRule[] = [
    denyAllRule(),
    { action: "read", resource: "*", effect: "allow" },
    { action: "glob", resource: "*", effect: "allow" },
    { action: "grep", resource: "*", effect: "allow" },
    { action: "read", resource: ".git", effect: "deny" },
    { action: "read", resource: ".git/*", effect: "deny" },
  ];

  if (role === "STAGE") {
    for (const root of referenceRoots) {
      rules.push({
        action: "external_directory",
        resource: root === "/" ? "/*" : root + "/*",
        effect: "allow",
      });
    }
  }

  if (role === "BUILDER" || role === "REMEDIATOR") {
    if (task === null) {
      throw new TypeError(
        "mutating OpenCode permissions require an ExecutionTask",
      );
    }
    const scopeResources = [
      ...new Set(
        task.scope.map((pattern) => repositoryScopeCapabilityResource(pattern)),
      ),
    ].sort();
    for (const resource of scopeResources) {
      rules.push({ action: "edit", resource, effect: "allow" });
    }

    const immutableResources = new Set<string>([
      ".git",
      ".git/*",
      "AGENTS.md",
      "*/AGENTS.md",
      ...protectedPaths,
    ]);
    for (const path of symlinkPaths) {
      immutableResources.add(path);
      immutableResources.add(path + "/*");
    }
    for (const resource of [...immutableResources].sort()) {
      rules.push({ action: "edit", resource, effect: "deny" });
    }
  }

  for (const skillId of [...new Set(skillIds)].sort()) {
    rules.push({ action: "skill", resource: skillId, effect: "allow" });
  }
  const namespaces = [...new Set(mcpServerNames)]
    .map(normalizeOpenCodeMcpNamespace)
    .sort();
  for (let i = 0; i < namespaces.length; i++) {
    const namespace = namespaces[i]!;
    if (
      namespace.length === 0 ||
      namespaces
        .slice(i + 1)
        .some(
          (other) => other === namespace || other.startsWith(namespace + "_"),
        )
    ) {
      throw new TypeError("ambiguous OpenCode MCP action namespace");
    }
    rules.push({
      action: namespace + "_*",
      resource: "*",
      effect: "allow",
    });
  }
  return rules;
};

const samePermissions = (
  actual: readonly PermissionRule[] | undefined,
  expected: readonly PermissionRule[],
): boolean => canonicalJson(actual ?? []) === canonicalJson(expected);

export const assertAgentInstructionsResolved = async (
  workspace: string,
  resolvedArtifacts: readonly ArtifactRef[],
  task: ExecutionTask | null,
): Promise<void> => {
  proveWorkspaceEscapeConstraints(workspace, task?.changeSurface ?? []);
  const instructions = await enumerateAgentInstructions(workspace);
  const actual = new Set(instructions);
  const resolved = new Map<RepositoryPath, ArtifactRef>();
  for (const artifact of resolvedArtifacts) {
    if (
      artifact.orderSource !== undefined ||
      artifact.authorityLayer !== "P1" ||
      !repositoryPathNamesAgentInstruction(artifact.repositoryPath)
    )
      continue;
    if (resolved.has(artifact.repositoryPath))
      throw new TypeError(
        "ambiguous resolved P1 repository instruction: " +
          artifact.repositoryPath,
      );
    resolved.set(artifact.repositoryPath, artifact);
  }
  for (const path of instructions) {
    const artifact = resolved.get(path);
    if (artifact === undefined) {
      throw new TypeError(
        `repository instruction is not resolved material P1 authority: ${path}`,
      );
    }
    if (sha256(readWorkingTreeFile(workspace, path)) !== artifact.sha256) {
      throw new TypeError(
        `repository instruction bytes do not match resolved P1 authority: ${path}`,
      );
    }
  }
  for (const path of resolved.keys()) {
    if (!actual.has(path)) {
      throw new TypeError(
        `resolved P1 repository instruction is absent from admitted workspace: ${path}`,
      );
    }
  }
  for (const path of task?.changeSurface ?? []) {
    if (repositoryPathNamesAgentInstruction(path)) {
      throw new TypeError(
        `ExecutionTask changeSurface contains signed repository instruction: ${path}`,
      );
    }
  }
};

const requireSessionBinding = (
  session: SessionInfo,
  model: OpenCodeModelRef,
  permissions: readonly PermissionRule[],
): OpenCodeModelRef => {
  if (
    session.model?.providerID !== model.providerID ||
    session.model.id !== model.id
  ) {
    throw new TypeError(
      "OpenCode session did not retain the exact configured model",
    );
  }
  if (!samePermissions(session.permissions, permissions)) {
    throw new TypeError(
      "OpenCode session did not retain the exact permission profile",
    );
  }
  return { providerID: session.model.providerID, id: session.model.id };
};

/** Read the exact still-live session without switching its model or permissions. */
export const readAdmittedSessionModel = async (
  server: OpenCodeServer,
  sessionID: string,
  cancellationSignal?: AbortSignal,
): Promise<OpenCodeModelRef> => {
  const binding = server.binding;
  if (binding === null || binding.sessionId !== sessionID) {
    throw new TypeError("legacy model readback has no exact admitted session");
  }
  const timeout = AbortSignal.timeout(startupTimeoutMillis);
  const signal =
    cancellationSignal === undefined
      ? timeout
      : AbortSignal.any([timeout, cancellationSignal]);
  const observed = await server.client.session.get({ sessionID }, { signal });
  if (observed.id !== sessionID)
    throw new TypeError("legacy model readback belongs to another session");
  return requireSessionBinding(observed, server.model, binding.permissions);
};

type ProductiveInvocationClassification = Extract<
  NonNullable<Run["terminalClassification"]>,
  "PRECONDITION_FAILED" | "ENVIRONMENT_BLOCKED"
>;

type ProductiveInvocationError = TypeError &
  Readonly<{
    productiveInvocationClassification: ProductiveInvocationClassification;
  }>;

export const productiveInvocationFailure = (
  classification: ProductiveInvocationClassification,
  error: unknown,
): ProductiveInvocationError =>
  Object.assign(
    new TypeError(error instanceof Error ? error.message : String(error), { cause: error }),
    { productiveInvocationClassification: classification } as const,
  );

export const productiveInvocationFailureClassification = (
  error: unknown,
): ProductiveInvocationClassification | null =>
  error instanceof TypeError &&
  "productiveInvocationClassification" in error &&
  ((error as { productiveInvocationClassification?: unknown })
    .productiveInvocationClassification === "PRECONDITION_FAILED" ||
    (error as { productiveInvocationClassification?: unknown })
      .productiveInvocationClassification === "ENVIRONMENT_BLOCKED")
    ? (error as ProductiveInvocationError).productiveInvocationClassification
    : null;

const productiveIntegrationAdmission = async (
  server: OpenCodeServer,
): Promise<
  Readonly<{
    trustedAccountId: OpenCodeAccountId;
    skillIds: readonly string[];
    mcpServerNames: readonly string[];
  }>
> => {
  const deadline = server.startupDeadline;
  const signal = withDeadlineSignal(deadline, startupTimeoutMillis);
  await awaitPluginReadiness(server.client, server.workspace, deadline);
  const accounts = await listOpenCodeAccounts(
    {
      client: server.client,
      process: server.process,
      workspace: server.workspace,
      deadline,
      diagnosticStderr: server.diagnosticStderr,
    },
    signal,
  );
  const active = usableActiveOpenCodeAccount(accounts);
  if (active === undefined) {
    throw productiveInvocationFailure(
      "ENVIRONMENT_BLOCKED",
      new TypeError(
        "productive OpenCode admission requires a usable active Console account",
      ),
    );
  }
  const skills = await server.client.skill.list(
    { location: { directory: server.workspace } },
    { signal },
  );
  const mcps = await server.client.mcp.list(
    { location: { directory: server.workspace } },
    { signal },
  );
  return {
    trustedAccountId: active.id,
    skillIds: [...new Set(skills.data.map((skill) => skill.id))].sort(),
    mcpServerNames: [
      ...new Set(mcps.data.map((serverInfo) => serverInfo.name)),
    ].sort(),
  };
};

const createBoundOpenCodeSession = async (
  server: OpenCodeServer,
  permissions: readonly PermissionRule[],
): Promise<string> => {
  const signal = withDeadlineSignal(
    server.startupDeadline,
    startupTimeoutMillis,
  );
  const created = await server.client.session.create(
    {
      location: { directory: server.workspace },
    },
    { signal },
  );
  await server.client.session.switchModel(
    {
      sessionID: created.id,
      model: server.model,
    },
    { signal },
  );
  await server.client.session.update(
    {
      sessionID: created.id,
      permissions,
    },
    { signal },
  );
  const rebound = await server.client.session.get(
    { sessionID: created.id },
    { signal },
  );
  requireSessionBinding(rebound, server.model, permissions);
  return created.id;
};

export type ProductiveOpenCodeAdmission = Readonly<{
  server: OpenCodeServer;
  sessionId: string;
  trustedAccountId: OpenCodeAccountId;
}>;

const resolveAdmittedModel = (
  requested: OpenCodeModelRef,
  retained: SelectedInstructionModel | null | undefined,
): OpenCodeModelRef => {
  const requestedModel = OpenCodeModelRefSchema.parse(requested);
  const retainedModel = requireSelectedInstructionModel(retained);
  if (
    retainedModel !== null &&
    canonicalJson(retainedModel.model) !== canonicalJson(requestedModel)
  ) {
    throw new TypeError(
      "productive OpenCode model does not match the retained instruction binding",
    );
  }
  return retainedModel?.model ?? requestedModel;
};

export const admitProductiveOpenCode = async (
  stateRoot: string,
  workspace: string,
  model: OpenCodeModelRef,
  sourceEnvironment: NodeJS.ProcessEnv,
  role: RunRole,
  task: ExecutionTask | null,
  resolvedArtifacts: readonly ArtifactRef[],
  referenceRoots: readonly string[],
  protectedPaths: readonly RepositoryPath[] = [],
  retainedModel?: SelectedInstructionModel | null,
): Promise<ProductiveOpenCodeAdmission> => {
  let admittedModel: OpenCodeModelRef;
  try {
    admittedModel = resolveAdmittedModel(model, retainedModel);
  } catch (error) {
    throw productiveInvocationFailure("PRECONDITION_FAILED", error);
  }
  let basePermissions: readonly PermissionRule[];
  let symlinkPaths: readonly RepositoryPath[];
  try {
    await assertAgentInstructionsResolved(workspace, resolvedArtifacts, task);
    symlinkPaths = workspaceSymlinkPaths(workspace);
    basePermissions = openCodePermissionRules(
      role,
      task,
      referenceRoots,
      [],
      [],
      protectedPaths,
      symlinkPaths,
    );
  } catch (error) {
    throw productiveInvocationFailure("PRECONDITION_FAILED", error);
  }

  const server = await startOpenCodeServer(
    stateRoot,
    workspace,
    admittedModel,
    sourceEnvironment,
    productiveOpenCodeConfig(role, role === "STAGE" ? referenceRoots : []),
  );
  try {
    const integration = await productiveIntegrationAdmission(server);
    const permissions = [
      ...basePermissions,
      ...openCodePermissionRules(
        role,
        task,
        referenceRoots,
        integration.skillIds,
        integration.mcpServerNames,
        protectedPaths,
        symlinkPaths,
      ).slice(basePermissions.length),
    ];
    const sessionId = await createBoundOpenCodeSession(server, permissions);
    return {
      server: {
        ...server,
        binding: Object.freeze({
          sessionId,
          permissions: Object.freeze(
            permissions.map((rule) => Object.freeze({ ...rule })),
          ),
          mcpServerNames: Object.freeze([...integration.mcpServerNames]),
        }),
      },
      sessionId,
      trustedAccountId: integration.trustedAccountId,
    };
  } catch (error) {
    await stopOpenCodeServer(server).catch(() => undefined);
    throw error;
  }
};

export const openCodePromptId = (
  run: Pick<Run, "id" | "contextHash">,
  triggeringRunEventId: RunEventId,
): string =>
  "msg_" +
  sha256TextHex(
    canonicalJson({
      contextHash: run.contextHash,
      runEventId: triggeringRunEventId,
      runId: run.id,
    }),
  );

export const formatRepairPromptId = (productivePromptId: string): string =>
  "msg_" +
  sha256TextHex(canonicalJson({ kind: "FORMAT_REPAIR", productivePromptId }));

const idleAdvanced = (
  current: number | undefined,
  prior: number | undefined,
): boolean => current !== undefined && (prior === undefined || current > prior);

type ProviderFailurePhase = Exclude<
  ProviderDiagnosticRecord["failurePhase"],
  null
>;

type ProviderTurnFailure = TypeError &
  Readonly<{
    providerOutcome: ProviderTurnOutcome;
    providerFailurePhase: ProviderFailurePhase;
    providerCause: unknown;
  }>;

const providerErrorRecords = (error: unknown): readonly Record<string, unknown>[] => {
  if (error === null || typeof error !== "object") return [];
  const records: Record<string, unknown>[] = [];
  const pending: unknown[] = [error];
  const seen = new Set<object>();
  while (pending.length > 0) {
    const value = pending.shift();
    if (value === null || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);
    const record = value as Record<string, unknown>;
    records.push(record);
    for (const key of ["data", "cause", "error", "response"]) {
      const nested = record[key];
      if (nested !== null && typeof nested === "object") pending.push(nested);
    }
    const body = (record.response as Record<string, unknown> | undefined)?.body;
    if (
      typeof body === "string" &&
      body.length <= diagnosticLineCharacterLimit
    ) {
      try {
        pending.push(JSON.parse(body));
      } catch {
        // Provider response bodies are diagnostic input, not a second protocol.
      }
    }
  }
  return records;
};

const providerBaseMessage = (error: unknown): string =>
  error instanceof Error
    ? error.message
    : error !== null &&
        typeof error === "object" &&
        typeof (error as Record<string, unknown>).message === "string"
      ? ((error as Record<string, unknown>).message as string)
      : String(error);

const providerErrorMessage = (error: unknown): string => {
  const message = providerBaseMessage(error);
  const records = providerErrorRecords(error);
  const details: string[] = [];
  const detailCharacterLimit = 512;
  for (const key of [
    "type",
    "code",
    "status",
    "statusCode",
    "quota",
    "quotaLimit",
    "retryAfter",
    "retry_after",
    "retry-after",
    "retryAfterSeconds",
    "retryAfterMs",
  ]) {
    const value = records.find((record) => record[key] !== undefined)?.[key];
    if ((typeof value === "string" && value.length > 0) || typeof value === "number") {
      const text = String(value);
      details.push(
        `${key}=${
          text.length <= detailCharacterLimit
            ? text
            : `${text.slice(0, detailCharacterLimit)}...[truncated]`
        }`,
      );
    }
  }
  return details.length === 0 ? message : `${message} [${details.join(", ")}]`;
};

const providerErrorHasStructuredMetadata = (error: unknown): boolean => {
  const records = providerErrorRecords(error);
  return records.some((record) =>
    [
      "code",
      "status",
      "statusCode",
      "quota",
      "quotaLimit",
      "retryAfter",
      "retry_after",
      "retry-after",
      "retryAfterSeconds",
      "retryAfterMs",
    ].some((key) => record[key] !== undefined),
  );
};

/**
 * Bounded, redacted provider cause for one admitted turn (P6 §34). Code,
 * status and retry facts are present only when the pinned protocol actually
 * supplied them; they are never inferred from neighbouring diagnostics.
 */
export type ProviderTurnFailureDetail = Readonly<{
  promptId: string;
  providerSessionId: string;
  message: string;
  code: string | null;
  status: string | null;
  retry: string | null;
}>;

const providerFailureFact = (error: unknown, key: string): string | null => {
  const value = providerErrorRecords(error).find(
    (record) => record[key] !== undefined,
  )?.[key];
  if (typeof value === "string") return value.length > 0 ? value : null;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
};

export const providerFailureDetailText = (
  detail: ProviderTurnFailureDetail,
): string => {
  const facts = [
    detail.code === null ? null : `code=${detail.code}`,
    detail.status === null ? null : `status=${detail.status}`,
    detail.retry === null ? null : `retry=${detail.retry}`,
  ].filter((fact): fact is string => fact !== null);
  if (facts.length === 0) {
    return detail.message.length === 0
      ? "OpenCode provider turn failed without a supplied diagnostic"
      : detail.message;
  }
  return `${detail.message} [${facts.join(", ")}]`;
};

const providerTurnFailure = (
  providerOutcome: ProviderTurnOutcome,
  providerFailurePhase: ProviderFailurePhase,
  error: unknown,
): ProviderTurnFailure => {
  const message = providerErrorMessage(error);
  return Object.assign(
    new TypeError(
      message.length === 0 ? "OpenCode provider turn failed" : message,
    ),
    {
      providerOutcome,
      providerFailurePhase,
      providerCause: error,
    },
  );
};

const isProviderTurnFailure = (error: unknown): error is ProviderTurnFailure =>
  error instanceof TypeError &&
  "providerOutcome" in error &&
  ProviderTurnOutcomeSchema.safeParse(error.providerOutcome).success &&
  "providerFailurePhase" in error &&
  [
    "ADMISSION",
    "TRANSPORT",
    "PROVIDER",
    "COMPLETION",
    "PARSE",
    "FORMAT_REPAIR",
  ].includes(
    typeof error.providerFailurePhase === "string"
      ? error.providerFailurePhase
      : "",
  );

const pollForTerminal = async (
  client: OpenCodeClient,
  sessionID: string,
  priorIdle: number | undefined,
  deadline: number,
  cancellationSignal?: AbortSignal,
): Promise<SessionInfo> => {
  while (Date.now() < deadline) {
    try {
      cancellationSignal?.throwIfAborted();
    } catch (error) {
      throw providerTurnFailure("INTERRUPTED", "ADMISSION", error);
    }
    let session: SessionInfo;
    try {
      session = await client.session.get(
        { sessionID },
        { signal: cancellationSignal },
      );
    } catch (error) {
      if (cancellationSignal?.aborted)
        throw providerTurnFailure(
          "INTERRUPTED",
          "ADMISSION",
          cancellationSignal.reason,
        );
      throw providerTurnFailure("TRANSPORT_ERROR", "TRANSPORT", error);
    }
    if (
      idleAdvanced(session.time.idle, priorIdle) &&
      session.outcome !== undefined
    ) {
      return session;
    }
    await sleep(
      Math.min(terminalPollMillis, Math.max(1, deadline - Date.now())),
    );
  }
  throw providerTurnFailure(
    "TIMEOUT",
    "COMPLETION",
    new TypeError(
      "OpenCode productive turn did not reach a terminal projection",
    ),
  );
};

const failStructuredProviderPrompt = async (
  error: unknown,
  assertSubmission: () => void,
  onCapture: ProviderInvocationCapture | undefined,
  promptId: string,
  selectedModel: SelectedInstructionModel | undefined,
): Promise<never> => {
  const recordUnconfirmed = async (): Promise<void> => {
    if (onCapture === undefined) return;
    await onCapture({
      phase: "UNCONFIRMED",
      promptId,
      model: selectedModel?.model,
      modelOrigin: selectedModel?.modelOrigin,
    });
  };
  try {
    assertSubmission();
  } catch (assertionError) {
    await recordUnconfirmed();
    if (isProviderTurnFailure(assertionError)) throw assertionError;
    throw providerTurnFailure("TRANSPORT_ERROR", "ADMISSION", assertionError);
  }
  await recordUnconfirmed();
  throw providerTurnFailure("FAILED", "PROVIDER", error);
};

const promptWithReconciliation = async (
  client: OpenCodeClient,
  sessionID: string,
  promptId: string,
  text: string,
  kind: "PRODUCTIVE" | "FORMAT_REPAIR",
  admittedModel: OpenCodeModelRef,
  onCapture?: ProviderInvocationCapture,
  selectedModel?: SelectedInstructionModel,
  beforeSubmission?: () => void,
  cancellationSignal?: AbortSignal,
): Promise<void> => {
  const assertSubmission = (): void => {
    beforeSubmission?.();
    if (cancellationSignal?.aborted) {
      throw providerTurnFailure(
        "INTERRUPTED",
        "ADMISSION",
        cancellationSignal.reason,
      );
    }
  };
  // Check before evidence capture and again synchronously before transport.
  assertSubmission();
  if (onCapture !== undefined) {
    await onCapture({
      phase: "PREPARED",
      promptId,
      kind,
      providerSessionId: sessionID,
      text,
      admittedModel,
      model: selectedModel?.model,
      modelOrigin: selectedModel?.modelOrigin,
    });
  }
  assertSubmission();
  try {
    await client.session.prompt(
      { sessionID, id: promptId, text },
      { signal: cancellationSignal },
    );
  } catch (error) {
    if (providerErrorHasStructuredMetadata(error))
      return failStructuredProviderPrompt(
        error,
        assertSubmission,
        onCapture,
        promptId,
        selectedModel,
      );
    try {
      assertSubmission();
      await client.session.prompt(
        { sessionID, id: promptId, text },
        { signal: cancellationSignal },
      );
    } catch (error) {
      // The first attempt was sent but its outcome is unproved. Retain that
      // evidence even if retirement now forbids the deterministic resend.
      if (onCapture !== undefined)
        await onCapture({
          phase: "UNCONFIRMED",
          promptId,
          model: selectedModel?.model,
          modelOrigin: selectedModel?.modelOrigin,
        });
      if (isProviderTurnFailure(error)) throw error;
      throw providerTurnFailure("TRANSPORT_ERROR", "ADMISSION", error);
    }
  }
  if (onCapture !== undefined)
    await onCapture({
      phase: "CONFIRMED",
      promptId,
      model: selectedModel?.model,
      modelOrigin: selectedModel?.modelOrigin,
    });
};

const completedAssistantText = (
  context: readonly SessionMessageInfo[],
  promptId: string,
): string => {
  const promptIndex = context.findIndex(
    (message) => message.type === "user" && message.id === promptId,
  );
  if (promptIndex === -1) {
    throw new TypeError(
      "OpenCode final context does not contain the admitted prompt",
    );
  }

  const assistant = [...context.slice(promptIndex + 1)]
    .reverse()
    .find((message) => message.type === "assistant");
  if (assistant === undefined) {
    throw new TypeError(
      "OpenCode final context does not contain a completed assistant message",
    );
  }

  const text = assistant.content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
  if (text.length === 0) {
    throw new TypeError(
      "OpenCode completed assistant message has no text content",
    );
  }
  return text;
};

const failedProviderContextError = (
  context: readonly SessionMessageInfo[],
  promptId: string,
  outcome: "failed" | "interrupted",
  expectedModel: OpenCodeModelRef,
): unknown | null => {
  const promptIndex = context.findIndex(
    (message) => message.type === "user" && message.id === promptId,
  );
  if (promptIndex === -1) return null;

  let assistantError: unknown | null = null;
  for (const message of context.slice(promptIndex + 1)) {
    if (message.type === "user") break;
    if (
      message.type === "idle" &&
      message.outcome === outcome &&
      message.error !== undefined
    ) {
      return message.error;
    }
    if (
      message.type === "assistant" &&
      message.model.providerID === expectedModel.providerID &&
      message.model.id === expectedModel.id &&
      message.error !== undefined
    ) {
      assistantError = message.error;
    }
  }
  return assistantError;
};

const failFromTerminalProviderContext = async (
  client: OpenCodeClient,
  sessionID: string,
  promptId: string,
  outcome: "failed" | "interrupted",
  expectedModel: OpenCodeModelRef,
  cancellationSignal?: AbortSignal,
): Promise<never> => {
  let context: readonly SessionMessageInfo[] | null = null;
  try {
    context = await client.session.context(
      { sessionID },
      { signal: cancellationSignal },
    );
  } catch {
    if (cancellationSignal?.aborted)
      throw providerTurnFailure(
        "INTERRUPTED",
        "ADMISSION",
        cancellationSignal.reason,
      );
  }
  const providerError =
    context === null
      ? null
      : failedProviderContextError(
          context,
          promptId,
          outcome,
          expectedModel,
        );
  throw providerTurnFailure(
    outcome === "interrupted" ? "INTERRUPTED" : "FAILED",
    "PROVIDER",
    providerError ??
      new TypeError(`OpenCode productive turn ended with outcome ${outcome}`),
  );
};

const parseProviderJsonArray = (text: string): readonly unknown[] => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new SyntaxError("OpenCode assistant output is not JSON", {
      cause: error,
    });
  }
  if (!Array.isArray(parsed)) {
    throw new SyntaxError("OpenCode assistant output is not a JSON array");
  }
  return parsed;
};

/**
 * The exact contextual projection owned by the canonical core (Lane A) and
 * consumed unchanged at the shell transport boundary. It carries the role,
 * the admitted tag set, the projected canonical JSON Schema text and the
 * matching runtime parser; the shell never rebuilds a full-union contract or
 * a role-only tag selector of its own.
 */
export type ProviderOutputProjection = Readonly<{
  role: RunRole;
  /** Exact admitted contextual inputs used for both schema text and parser. */
  context: RunEventPayloadJsonSchemaOptions;
  tags: readonly RunEventPayloadTag[];
  schemaText: string;
  /** Role-agnostic canonical payload parse only: the canonical union, with no
   * role projection and no admittedProposalTuples/qaFindingIds. Only a value
   * that fails canonical encoding may take the one deny-all repair turn; a
   * valid-shaped forbidden-role event is left to contextual admission. */
  canonicalParseEvent: (value: unknown) => RunEventPayload;
  /** Contextual admission parse: foreign tuples/findings fail here, after the
   * repair boundary, as a distinct admission refusal with no repair turn. */
  parseEvent: (value: unknown) => RunEventPayload;
}>;

/** Build the shell projection from Lane A's exact contextual core projection.
 * The context carries the admitted proposal tuples for STAGE and the submitted
 * QA finding IDs for REVIEWER; it is supplied by the owning daemon call site. */
export const providerOutputProjectionForRole = (
  role: RunRole,
  context: RunEventPayloadJsonSchemaOptions = {},
): ProviderOutputProjection =>
  Object.freeze({
    role,
    // STAGE carries admittedProposalTuples; REVIEWER carries qaFindingIds.
    // The same context drives the rendered schema and the runtime parser, and
    // is carried here so confirmation readers cannot substitute a different
    // (role-only) contract for the admitted turn.
    context: Object.freeze({ ...context, admittedEvidenceRefs: context.admittedEvidenceRefs ?? [] }),
    tags: providerTagsForRole(role),
    schemaText: providerEventJsonSchemaTextForRole(role, context),
    canonicalParseEvent: (value: unknown): RunEventPayload =>
      RunEventPayloadSchema.parse(value),
    parseEvent: (value: unknown): RunEventPayload =>
      providerEventSchemaForRole(role, context).parse(value),
  });

const asProviderOutputProjection = (
  value: ProviderOutputProjection | RunRole,
): ProviderOutputProjection =>
  typeof value === "string"
    ? providerOutputProjectionForRole(value, {})
    : value;

const parseCanonicalProviderEvents = (
  text: string,
  projection: ProviderOutputProjection,
): readonly RunEventPayload[] =>
  parseProviderJsonArray(text).map((value) => projection.canonicalParseEvent(value));

const validateProviderAdmission = (
  projection: ProviderOutputProjection,
  events: readonly RunEventPayload[],
): readonly RunEventPayload[] => {
  for (const event of events) {
    if (!projection.tags.includes(event.tag)) {
      throw new TypeError(
        `OpenCode emitted an event not admitted for role ${projection.role}: ${event.tag}`,
      );
    }
    try {
      // Contextual constraints (admittedProposalTuples / qaFindingIds) are the
      // decisive core predicates. They are applied only here, after the single
      // deny-all format-repair boundary: a valid-shaped but wrong-identity
      // proposal is an admission refusal, never a coercion or a repair turn.
      projection.parseEvent(event);
    } catch (error) {
      // Carry the core's discriminating rejection reason (which tuple/finding
      // was refused) into providerCause, so it reaches the bounded/redacted
      // INVALID_OUTPUT / ADMISSION detail. No new taxonomy or repair path.
      const reason =
        error instanceof Error ? error.message : String(error);
      throw new TypeError(
        `contextual admission refusal for ${projection.role} event ${event.tag}: ${
          reason.length === 0 ? "core predicate rejected the event" : reason
        } (no format repair)`,
        { cause: error },
      );
    }
  }
  return events;
};

const providerOutputContract = (projection: ProviderOutputProjection): string =>
  [
    "Output contract:",
    "Return only a JSON array. Every array item must satisfy the canonical RunEventPayload JSON Schema below.",
    `For role ${projection.role}, only these event tags are admitted: ${projection.tags.join(", ")}.`,
    "Do not rename fields, add wrapper keys, or substitute synonyms.",
    "Evidence references are immutable same-Run identities supplied by Order. Use only exact offered references in the schema (empty arrays when none are offered), including nested QA assessments. Cite repository files, lines and revisions in narrative or artifact content; never invent Run evidence paths or hashes.",
    projection.role === "STAGE"
      ? [
          "STAGE turn grammar: return a non-empty batch with at most one AGENT_MESSAGE_FINAL, HUMAN_INPUT_REQUESTED, STAGE_OUTCOME_PROPOSED, STAGE_BLOCKED, STAGE_COMPLETED, and lifecycle ARTIFACT_PROPOSAL_CREATED.",
          "HUMAN_INPUT_REQUESTED, STAGE_BLOCKED, STAGE_OUTCOME_PROPOSED, and STAGE_COMPLETED are mutually exclusive controlling events; each occurs at most once.",
          "STAGE_OUTCOME_PROPOSED carries only { completion }, the StageCompletion allowed by the owning stage and pinned schema. It is nonterminal: propose the intended outcome here; do not self-promote to STAGE_COMPLETED on an ordinary authoring turn.",
          "STAGE_COMPLETED is admissible only on the internally entitled conformance turn after an exact human ACCEPT, with matching accepted outcome and output; a provider assertion never authorizes completion.",
          "ARTIFACT_PROPOSAL_CREATED is a working draft, not a turn lock: it may accompany HUMAN_INPUT_REQUESTED or STAGE_OUTCOME_PROPOSED, never STAGE_BLOCKED or STAGE_COMPLETED.",
          "ARTIFACT_PROPOSAL_CREATED carries supersedesProposalEventId = null for the first draft, or the exact current unaccepted head event id for a replacement; each replacement is a complete diff against the same proved base, not a patch chain.",
          "A non-controlling turn and a STAGE_OUTCOME_PROPOSED each require exactly one non-blank AGENT_MESSAGE_FINAL stating the rationale. STAGE_COMPLETED also requires exactly one non-blank AGENT_MESSAGE_FINAL explaining the stage-owned disposition of the selected inputs and exact offered output. HUMAN_INPUT_REQUESTED is itself the conversational anchor; STAGE_BLOCKED does not require an agent message.",
          "OBSERVATION_RECORDED is observational and never satisfies the conversational-anchor rule.",
          "For ARTIFACT_PROPOSAL_CREATED, unifiedDiff must be a complete Git unified diff whose decoded string ends with LF (U+000A); in JSON encode that final LF as \\n immediately before the closing quote. Do not omit it and do not rely on Order to append or normalize patch bytes.",
        ].join(" ")
      : "",
    `Canonical role-specific RunEventPayload JSON Schema: ${projection.schemaText}`,
  ]
    .filter((value) => value.length > 0)
    .join("\n");

type AgentActivityEvent = Extract<
  RunEventPayload,
  { tag: "AGENT_ACTIVITY_RECORDED" }
>;

type AgentActivitySink = (activity: AgentActivityEvent) => void | Promise<void>;

/**
 * Order-owned capture at the final session.prompt transport boundary (D05.4a).
 * D06.3: PREPARED carries the exact observed session model separately from
 * retained selection. Submission phases identify the prepared request;
 * a retry reuses that request without re-resolution.
 */
export type ProviderInvocationCapture = (
  event:
    | {
        phase: "PREPARED";
        promptId: string;
        kind: "PRODUCTIVE" | "FORMAT_REPAIR";
        providerSessionId: string;
        text: string;
        admittedModel: OpenCodeModelRef;
        model?: OpenCodeModelRef;
        modelOrigin?: InstructionModelOrigin;
      }
    | {
        phase: "CONFIRMED" | "UNCONFIRMED";
        promptId: string;
        model?: OpenCodeModelRef;
        modelOrigin?: InstructionModelOrigin;
      },
) => void | Promise<void>;

const activityForToolName = (name: string): AgentActivityEvent | null => {
  const normalized = name.toLowerCase();
  const category =
    normalized === "read" || normalized.includes("read")
      ? "READING"
      : normalized === "grep" ||
          normalized === "glob" ||
          normalized.includes("search") ||
          normalized.includes("find")
        ? "SEARCHING"
        : normalized.includes("edit") ||
            normalized.includes("write") ||
            normalized.includes("patch")
          ? "EDITING"
          : normalized.includes("bash") ||
              normalized.includes("shell") ||
              normalized.includes("execute") ||
              normalized.includes("test")
            ? "RUNNING_CHECKS"
            : null;
  if (category === null) return null;
  const summary =
    category === "READING"
      ? "Reading repository material"
      : category === "SEARCHING"
        ? "Searching repository material"
        : category === "EDITING"
          ? "Editing candidate files"
          : "Running repository checks";
  return {
    tag: "AGENT_ACTIVITY_RECORDED",
    category,
    summary,
    resource: null,
  };
};

const recordTerminalContextActivity = async (
  context: readonly SessionMessageInfo[],
  promptId: string,
  onActivity: AgentActivitySink,
): Promise<void> => {
  const promptIndex = context.findIndex(
    (message) => message.type === "user" && message.id === promptId,
  );
  if (promptIndex === -1) return;
  for (const message of context.slice(promptIndex + 1)) {
    if (message.type !== "assistant") continue;
    for (const part of message.content) {
      if (part.type !== "tool") continue;
      const activity = activityForToolName(part.name);
      if (activity !== null) await onActivity(activity);
      if (
        activity !== null &&
        (part.state.status === "completed" || part.state.status === "error")
      ) {
        await onActivity({
          tag: "AGENT_ACTIVITY_RECORDED",
          category: "REVIEWING_RESULTS",
          summary: "Reviewing tool result",
          resource: null,
        });
      }
    }
  }
};

const assertTransportOwner = (
  server: OpenCodeServer,
  sessionID: string,
  model: OpenCodeModelRef,
): void => {
  const binding = server.binding;
  if (
    binding === null ||
    binding.sessionId !== sessionID ||
    canonicalJson(server.model) !== canonicalJson(model) ||
    binding.permissions.length === 0
  ) {
    throw providerTurnFailure(
      "FAILED",
      "ADMISSION",
      new TypeError("OpenCode transport owner is no longer admitted"),
    );
  }
};

const consumeLiveActivity = async (
  client: OpenCodeClient,
  sessionID: string,
  signal: AbortSignal,
  onActivity: AgentActivitySink,
): Promise<void> => {
  const toolNames = new Map<string, string>();
  for await (const event of client.event.subscribe({ signal })) {
    if (signal.aborted) return;
    if (
      "data" in event &&
      event.data !== null &&
      typeof event.data === "object" &&
      "sessionID" in event.data &&
      event.data.sessionID !== sessionID
    ) {
      continue;
    }
    switch (event.type) {
      case "session.step.started":
        if (event.data.sessionID === sessionID) {
          await onActivity({
            tag: "AGENT_ACTIVITY_RECORDED",
            category: "PREPARING_CONTEXT",
            summary: "Preparing agent step",
            resource: null,
          });
        }
        break;
      case "session.tool.input.started":
        if (event.data.sessionID === sessionID) {
          toolNames.set(event.data.id, event.data.name);
          const activity = activityForToolName(event.data.name);
          if (activity !== null) await onActivity(activity);
        }
        break;
      case "session.tool.success":
      case "session.tool.failed":
        if (event.data.sessionID === sessionID) {
          const name = toolNames.get(event.data.id);
          if (name !== undefined && activityForToolName(name) !== null) {
            await onActivity({
              tag: "AGENT_ACTIVITY_RECORDED",
              category: "REVIEWING_RESULTS",
              summary: "Reviewing tool result",
              resource: null,
            });
          }
        }
        break;
      case "session.retry.scheduled":
        if (event.data.sessionID === sessionID) {
          await onActivity({
            tag: "AGENT_ACTIVITY_RECORDED",
            category: "RETRYING",
            summary: "Retrying provider request",
            resource: null,
          });
        }
        break;
      default:
        break;
    }
  }
};

const runPromptToText = async (
  client: OpenCodeClient,
  sessionID: string,
  promptId: string,
  prompt: string,
  timeoutMillis: number,
  expectedModel: OpenCodeModelRef,
  expectedPermissions: readonly PermissionRule[],
  onActivity?: AgentActivitySink,
  kind: "PRODUCTIVE" | "FORMAT_REPAIR" = "PRODUCTIVE",
  onCapture?: ProviderInvocationCapture,
  selectedModel?: SelectedInstructionModel,
  beforeSubmission?: () => void,
  cancellationSignal?: AbortSignal,
): Promise<string> => {
  let before: SessionInfo;
  try {
    before = await client.session.get(
      { sessionID },
      { signal: cancellationSignal },
    );
  } catch (error) {
    if (cancellationSignal?.aborted)
      throw providerTurnFailure(
        "INTERRUPTED",
        "ADMISSION",
        cancellationSignal.reason,
      );
    throw providerTurnFailure("TRANSPORT_ERROR", "TRANSPORT", error);
  }

  let observedModel: OpenCodeModelRef;
  try {
    if (before.id !== sessionID)
      throw new TypeError("OpenCode readback belongs to another session");
    observedModel = requireSessionBinding(
      before,
      expectedModel,
      expectedPermissions,
    );
  } catch (error) {
    throw providerTurnFailure("FAILED", "ADMISSION", error);
  }

  const deadline = Date.now() + timeoutMillis;
  const activityController =
    onActivity === undefined ? null : new AbortController();
  if (activityController !== null && onActivity !== undefined) {
    void consumeLiveActivity(
      client,
      sessionID,
      activityController.signal,
      onActivity,
    ).catch(() => undefined);
  }
  try {
    await promptWithReconciliation(
      client,
      sessionID,
      promptId,
      prompt,
      kind,
      observedModel,
      onCapture,
      selectedModel,
      beforeSubmission,
      cancellationSignal,
    );

    let terminal: SessionInfo;
    try {
      terminal = await pollForTerminal(
        client,
        sessionID,
        before.time.idle,
        deadline,
        cancellationSignal,
      );
    } catch (error) {
      if (
        !isProviderTurnFailure(error) ||
        error.providerOutcome !== "TIMEOUT"
      ) {
        throw error;
      }
      try {
        await client.session.interrupt(
          { sessionID, resume: false },
          { signal: cancellationSignal },
        );
      } catch {
        // The timeout remains the governing failure if interruption cannot be confirmed.
      }
      const interruptDeadline = Date.now() + postInterruptPollMillis;
      const afterInterrupt = await pollForTerminal(
        client,
        sessionID,
        before.time.idle,
        interruptDeadline,
        cancellationSignal,
      ).catch(() => undefined);
      if (afterInterrupt?.outcome !== "succeeded") throw error;
      terminal = afterInterrupt;
    }

    try {
      if (terminal.id !== sessionID)
        throw new TypeError("OpenCode terminal readback belongs to another session");
      requireSessionBinding(terminal, expectedModel, expectedPermissions);
    } catch (error) {
      throw providerTurnFailure("FAILED", "ADMISSION", error);
    }

    const terminalOutcome = terminal.outcome;
    if (terminalOutcome === undefined) {
      throw providerTurnFailure(
        "FAILED",
        "COMPLETION",
        new TypeError("OpenCode terminal readback omitted its outcome"),
      );
    }
    if (terminalOutcome !== "succeeded")
      await failFromTerminalProviderContext(
        client,
        sessionID,
        promptId,
        terminalOutcome,
        expectedModel,
        cancellationSignal,
      );

    let context: readonly SessionMessageInfo[];
    try {
      context = await client.session.context(
        { sessionID },
        { signal: cancellationSignal },
      );
    } catch (error) {
      throw providerTurnFailure("TRANSPORT_ERROR", "TRANSPORT", error);
    }
    try {
      if (onActivity !== undefined) {
        await recordTerminalContextActivity(context, promptId, onActivity);
      }
      return completedAssistantText(context, promptId);
    } catch (error) {
      throw providerTurnFailure("FAILED", "COMPLETION", error);
    }
  } finally {
    activityController?.abort();
  }
};

export const productiveRequestText = (
  projection: ProviderOutputProjection | RunRole,
  prompt: string,
): string => [prompt, providerOutputContract(asProviderOutputProjection(projection))].join("\n\n");

export const formatRepairPrompt = (
  projection: ProviderOutputProjection | RunRole,
): string =>
  [
    "Re-encode the immediately preceding answer without changing its meaning.",
    "Return only a valid JSON array. Do not add commentary, markdown fences, or new substantive content.",
    providerOutputContract(asProviderOutputProjection(projection)),
  ].join("\n\n");

export const runOpenCodeTurn = async (
  server: OpenCodeServer,
  sessionID: string,
  run: Pick<Run, "id" | "contextHash">,
  triggeringRunEventId: RunEventId,
  role: RunRole,
  task: ExecutionTask | null,
  referenceRoots: readonly string[],
  prompt: string,
  selectedModel: SelectedInstructionModel | null | undefined = undefined,
  onDiagnostics: (
    record: ProviderDiagnosticRecord,
    stderr: Uint8Array | null,
  ) => void | Promise<void>,
  onActivity: AgentActivitySink = () => undefined,
  onCapture?: ProviderInvocationCapture,
  assertAdmittedOwner?: () => void,
  cancellationSignal?: AbortSignal,
  projection?: ProviderOutputProjection | RunRole,
): Promise<readonly RunEventPayload[]> => {
  const output = asProviderOutputProjection(projection ?? role);
  const requiredPermissions = openCodePermissionRules(
    role,
    task,
    referenceRoots,
  );
  const promptId = openCodePromptId(run, triggeringRunEventId);
  const startedAt = nowIsoDateTime();
  server.diagnosticStderr.reset();

  // D06.2/D06.3: daemon invocations carry the retained effective selection.
  // The separately admitted direct shell caller uses its exact server binding.
  const retainedModel = requireSelectedInstructionModel(selectedModel);
  const admittedModel =
    retainedModel === null ? server.model : retainedModel.model;
  const assertOwner = (): void => {
    assertTransportOwner(server, sessionID, admittedModel);
    try {
      assertAdmittedOwner?.();
      cancellationSignal?.throwIfAborted();
    } catch (error) {
      if (cancellationSignal?.aborted)
        throw providerTurnFailure(
          "INTERRUPTED",
          "ADMISSION",
          cancellationSignal.reason,
        );
      throw providerTurnFailure("FAILED", "ADMISSION", error);
    }
  };

  let events: readonly RunEventPayload[] | null = null;
  let failure: ProviderTurnFailure | null = null;
  let localFailure: ProductiveInvocationClassification | null = null;
  let formatRepairAttempted = false;
  let formatRepairSucceeded: boolean | null = null;

  try {
    // Provider readback must equal the immutable envelope admitted for this
    // session; an unexpectedly broadened live profile is not a restoration source.
    const binding = server.binding;
    if (
      binding === null ||
      binding.sessionId !== sessionID ||
      requiredPermissions.some(
        (rule) =>
          !binding.permissions.some(
            (actual) => canonicalJson(actual) === canonicalJson(rule),
          ),
      )
    ) {
      throw providerTurnFailure(
        "FAILED",
        "ADMISSION",
        new TypeError("OpenCode session has no matching admitted permissions"),
      );
    }
    const productivePermissions = binding.permissions;
    assertOwner();
    try {
      const observed = await server.client.mcp.list(
        { location: { directory: server.workspace } },
        { signal: AbortSignal.timeout(startupTimeoutMillis) },
      );
      const names = [
        ...new Set(observed.data.map((value) => value.name)),
      ].sort();
      if (canonicalJson(names) !== canonicalJson(binding.mcpServerNames)) {
        throw new TypeError(
          "OpenCode MCP server names changed after admission",
        );
      }
      if (retainedModel !== null) {
        // Prove the retained selection is actually available on the admitted
        // server (no fallback to the configured default), then bind the
        // admitted provider session to that exact reference. Both are existing
        // Order-owned admission APIs; no adapter or alternate transport is used.
        await requireConfiguredModel(
          server.client,
          server.workspace,
          admittedModel,
          Date.now() + startupTimeoutMillis,
        );
        assertOwner();
        await server.client.session.switchModel(
          { sessionID, model: admittedModel },
          { signal: AbortSignal.timeout(startupTimeoutMillis) },
        );
      }
      requireSessionBinding(
        await server.client.session.get(
          { sessionID },
          { signal: AbortSignal.timeout(startupTimeoutMillis) },
        ),
        admittedModel,
        productivePermissions,
      );
    } catch (error) {
      await stopOpenCodeServer(server).catch(() => undefined);
      throw providerTurnFailure("FAILED", "ADMISSION", error);
    }
    const text = await runPromptToText(
      server.client,
      sessionID,
      promptId,
      productiveRequestText(output, prompt),
      productiveTurnTimeoutMillis,
      admittedModel,
      productivePermissions,
      onActivity,
      "PRODUCTIVE",
      onCapture,
      retainedModel ?? undefined,
      assertOwner,
      cancellationSignal,
    );

    try {
      events = parseCanonicalProviderEvents(text, output);
    } catch {
      formatRepairAttempted = true;
      formatRepairSucceeded = false;
      try {
        assertOwner();
        await server.client.session.update({
          sessionID,
          permissions: [denyAllRule()],
        });
        requireSessionBinding(
          await server.client.session.get({ sessionID }),
          admittedModel,
          [denyAllRule()],
        );
        assertOwner();
      } catch (error) {
        throw providerTurnFailure("TRANSPORT_ERROR", "FORMAT_REPAIR", error);
      }

      const repairedText = await runPromptToText(
        server.client,
        sessionID,
        formatRepairPromptId(promptId),
        formatRepairPrompt(output),
        productiveTurnTimeoutMillis,
        admittedModel,
        [denyAllRule()],
        undefined,
        "FORMAT_REPAIR",
        onCapture,
        retainedModel ?? undefined,
        assertOwner,
        cancellationSignal,
      ).catch((error: unknown) => {
        if (isProviderTurnFailure(error)) {
          throw providerTurnFailure(
            error.providerOutcome,
            "FORMAT_REPAIR",
            error,
          );
        }
        throw providerTurnFailure("FAILED", "FORMAT_REPAIR", error);
      });

      try {
        assertOwner();
        await server.client.session.update({
          sessionID,
          permissions: productivePermissions,
        });
        const rebound = await server.client.session.get({ sessionID });
        requireSessionBinding(rebound, admittedModel, productivePermissions);
      } catch (error) {
        throw providerTurnFailure("TRANSPORT_ERROR", "FORMAT_REPAIR", error);
      }

      try {
        events = parseCanonicalProviderEvents(repairedText, output);
      } catch (error) {
        throw providerTurnFailure("INVALID_OUTPUT", "FORMAT_REPAIR", error);
      }
    }

    if (events === null) {
      throw providerTurnFailure(
        "INVALID_OUTPUT",
        "PARSE",
        new TypeError("OpenCode provider turn produced no canonical events"),
      );
    }
    assertOwner();
    try {
      events = validateProviderAdmission(output, events);
    } catch (error) {
      throw providerTurnFailure("INVALID_OUTPUT", "ADMISSION", error);
    }
    if (formatRepairAttempted) formatRepairSucceeded = true;
  } catch (error) {
    localFailure = productiveInvocationFailureClassification(error);
    failure = isProviderTurnFailure(error)
      ? error
      : providerTurnFailure("FAILED", localFailure === null ? "PROVIDER" : "ADMISSION", error);
  }

  const endedAt = nowIsoDateTime();
  // Retain the actual pinned-protocol cause of this exact admitted turn. Facts
  // are read only from the failure's own error graph, bounded and redacted with
  // the same capture rules as stderr. A failure that supplies no code/status/
  // retry stays an honest generic failure rather than a fabricated detail.
  const failureDetail: ProviderTurnFailureDetail | null =
    failure === null
      ? null
      : (() => {
          const cause = failure.providerCause;
          const redactedFact = (key: string): string | null => {
            const value = providerFailureFact(cause, key);
            return value === null
              ? null
              : boundedDiagnosticLine(server.diagnosticStderr.redact(value));
          };
          return {
            promptId,
            providerSessionId: sessionID,
            message: boundedDiagnosticLine(
              server.diagnosticStderr.redact(providerBaseMessage(cause)),
            ),
            code: redactedFact("code"),
            status: redactedFact("status") ?? redactedFact("statusCode"),
            retry: [
              "retryAfter",
              "retry_after",
              "retry-after",
              "retryAfterSeconds",
              "retryAfterMs",
            ]
              .map((key) => redactedFact(key))
              .find((value): value is string => value !== null) ?? null,
          };
        })();
  const safeFailureMessage =
    failureDetail === null
      ? null
      : boundedDiagnosticLine(providerFailureDetailText(failureDetail));
  const diagnostic = ProviderDiagnosticRecordSchema.parse({
    providerId: admittedModel.providerID,
    modelId: admittedModel.id,
    providerSessionId: sessionID,
    promptId,
    startedAt,
    endedAt,
    outcome: failure?.providerOutcome ?? "SUCCEEDED",
    formatRepairAttempted,
    formatRepairSucceeded,
    failurePhase: failure?.providerFailurePhase ?? null,
    exceptionMessage: safeFailureMessage,
  });

  await sleep(0);
  await onDiagnostics(diagnostic, server.diagnosticStderr.snapshot());

  if (failureDetail !== null) {
    if (localFailure !== null) throw productiveInvocationFailure(localFailure,
      new TypeError(safeFailureMessage ?? "required local evidence unavailable", { cause: failure?.providerCause }));
    throw Object.assign(
      new TypeError(
        safeFailureMessage === null || safeFailureMessage.length === 0
          ? "OpenCode provider turn failed"
          : safeFailureMessage,
      ),
      { providerFailureDetail: failureDetail },
    );
  }
  if (events === null) {
    throw new TypeError(
      "OpenCode provider turn completed without canonical events",
    );
  }
  return events;
};

export const loginOpenCodeProviderInteractive = async (
  stateRoot: string,
  sourceEnvironment: NodeJS.ProcessEnv = process.env,
  cancellationSignal?: AbortSignal,
): Promise<TerminalProcessResult> => {
  assertNoOpenCodeSystemConfig();
  const binary = resolveOpenCodeBinary(sourceEnvironment);
  const environment = buildOpenCodeEnvironment(stateRoot, sourceEnvironment);
  const cwd = accountControlWorkspace(stateRoot);
  await assertOpenCodeBinaryVersion(binary, cwd, environment);
  return runTerminalProcess(
    [binary, "--standalone", "auth", "login"],
    cwd,
    environment,
    cancellationSignal,
  );
};
export const loginOpenCodeProvider = async (
  stateRoot: string,
  provider: string,
  sourceEnvironment: NodeJS.ProcessEnv = process.env,
  cancellationSignal?: AbortSignal,
): Promise<TerminalProcessResult> => {
  assertNoOpenCodeSystemConfig();
  const canonicalProvider = requireNonEmpty("provider", provider);
  const binary = resolveOpenCodeBinary(sourceEnvironment);
  const environment = buildOpenCodeEnvironment(stateRoot, sourceEnvironment);
  const cwd = accountControlWorkspace(stateRoot);
  await assertOpenCodeBinaryVersion(binary, cwd, environment);
  return runTerminalProcess(
    [binary, "--standalone", "auth", "login", canonicalProvider],
    cwd,
    environment,
    cancellationSignal,
  );
};
