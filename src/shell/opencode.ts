import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import { OpenCode, type OpenCodeClient, type PermissionRule, type SessionInfo, type SessionMessageInfo } from "@opencode/client";
import { IsoDateTimeSchema, OpenCodeAccountIdSchema, OpenCodeAccountSchema, OpenCodeModelRefSchema, ModelSelectionOriginSchema, type ModelSelectionOrigin, ProviderDiagnosticRecordSchema, ProviderTurnOutcomeSchema, type ArtifactRef, type ExecutionTask, type OpenCodeAccount, type OpenCodeAccountId, type OpenCodeModelRef, type ProviderDiagnosticRecord, type ProviderTurnOutcome, repositoryPathNamesAgentInstruction, RepositoryPatternSchema, type RepositoryPath, type RepositoryPattern, type Run, type RunEventId, type RunEventPayload, RunEventPayloadSchema, type RunEventPayloadTag, type RunRole } from "../core/contracts.ts";
import { canonicalJson } from "../core/canonical.ts";

import { enumerateAgentInstructions, readWorkingTreeFile } from "./repository.ts";
import { processOutputLimitBytes, runProcess, runTerminalProcess, startManagedProcess, type ManagedProcess, type TerminalProcessResult } from "./process.ts";
import { nowIsoDateTime, secureTokenHex, sha256, sha256TextHex } from "./runtime.ts";
import { type RunEventPayloadJsonSchemaOptions } from "../core/provider-contract";
import { providerEventJsonSchemaTextForRole, providerEventSchemaForRole, providerTagsForRole } from "../core/execution";
import { proveWorkspaceEscapeConstraints, workspaceSymlinkPaths } from "./candidate-workspace";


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

export const startupTimeoutMillis = 60_000;

export const productiveTurnTimeoutMillis = 3_600_000;

export const terminalPollMillis = 250;

export const postInterruptPollMillis = 5_000;

const diagnosticStderrHeadBytes = 8 * 1024;

const diagnosticStderrTailBytes = 8 * 1024;

export const diagnosticLineCharacterLimit = 16 * 1024;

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
export const requireSelectedInstructionModel = (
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

export const boundedDiagnosticLine = (line: string): string => {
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

export const sleep = (milliseconds: number): Promise<void> =>
  new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));

export const requireAbsoluteStateRoot = (stateRoot: string): string => {
  if (!isAbsolute(stateRoot))
    throw new TypeError("OpenCode state root must be absolute");
  return stateRoot;
};

export const requireNonEmpty = (name: string, value: string | undefined): string => {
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

export const requireConfiguredModel = async (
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
export const awaitPluginReadiness = async (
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

export const startOpenCodeProviderProcess = async (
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

export const denyAllRule = (): PermissionRule => ({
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

export const requireSessionBinding = (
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

export type ProductiveInvocationClassification = Extract<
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

export const openCodeAccountIntegrationId = "opencode";

export const accountStatus = (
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

export const waitForOpenCodeLocationIntegration = async (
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
