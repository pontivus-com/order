// Test-only external effect owner for SD-07F.1/2. The production provider,
// client, origin, TLS verification and native tool execution remain unchanged.
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";

export const consoleInstructionMarker =
  "ORDER_CERTIFIED_CONSOLE_LIBRARY_INSTRUCTION";
export const consoleSkillMarker = "ORDER_CERTIFIED_CONSOLE_LIBRARY_SKILL";
export const consoleMcpInstructionMarker =
  "ORDER_CERTIFIED_MCP_SERVER_INSTRUCTION";
export const consoleMcpResultMarker = "ORDER_CERTIFIED_MCP_NATIVE_RESULT";
export const consoleModel = {
  providerID: "certification-local",
  id: "order-protocol-model",
} as const;
// Second distinct configured model reference for F06 cases that must admit two
// different effective selections. Pre-existing identities keep consoleModel.
export const consoleModelAlt = {
  providerID: "certification-local",
  id: "order-secondary-protocol-model",
} as const;

/**
 * Console server origin for OAuth credentials used with the pinned binary's
 * drive simulation. Its in-process simulation transport registers only
 * POST https://api.openai.com/v1/chat/completions and
 * GET https://models.opencode.ai/experimental/v2.0/api.json; every other
 * origin is denied before DNS or TLS. The fragment keeps the literal
 * /api/v2/config suffix out of the matched URL, so the local transport
 * supplies an empty controlled Console config instead of reaching the
 * internet. Every simulation credential owner must use this origin.
 */
export const simulationConsoleServer =
  "https://models.opencode.ai/experimental/v2.0/api.json#";

const checked = (argv: readonly string[], cwd: string): string => {
  const result = spawnSync(argv[0]!, argv.slice(1), { cwd, encoding: "utf8" });
  if (result.error || result.status !== 0)
    throw new Error(
      "controlled fixture prerequisite failed: " +
        argv[0] +
        ": " +
        (result.stderr || String(result.error)),
    );
  return result.stdout.trim();
};

// All host-visible files are invocation-owned. The child alone mounts the
// private hosts file, brings up its isolated loopback and binds port 443.
export const prepareConsoleIsolation = (root: string): void => {
  mkdirSync(root, { mode: 0o700 });
  const scratch = realpathSync(root);
  writeFileSync(
    join(scratch, "hosts"),
    "127.0.0.1 localhost opencode.ai models.opencode.ai\n::1 localhost\n",
    { mode: 0o600 },
  );
  checked(
    [
      "openssl",
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=Order private certification CA",
      "-keyout",
      "ca.key",
      "-out",
      "ca.pem",
      "-addext",
      "basicConstraints=critical,CA:TRUE",
    ],
    scratch,
  );
  checked(
    [
      "openssl",
      "req",
      "-new",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-subj",
      "/CN=opencode.ai",
      "-keyout",
      "server.key",
      "-out",
      "server.csr",
    ],
    scratch,
  );
  writeFileSync(
    join(scratch, "server.ext"),
    "subjectAltName=DNS:opencode.ai,DNS:models.opencode.ai\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n",
  );
  checked(
    [
      "openssl",
      "x509",
      "-req",
      "-in",
      "server.csr",
      "-CA",
      "ca.pem",
      "-CAkey",
      "ca.key",
      "-CAcreateserial",
      "-out",
      "server.pem",
      "-days",
      "1",
      "-extfile",
      "server.ext",
    ],
    scratch,
  );
  chmodSync(join(scratch, "ca.key"), 0o600);
  chmodSync(join(scratch, "server.key"), 0o600);
};

export const isolatedConsoleCommand = (
  root: string,
  argv: readonly string[],
): readonly string[] => [
  "unshare",
  "--user",
  "--map-root-user",
  "--net",
  "--mount",
  "--pid",
  "--fork",
  "--kill-child=SIGKILL",
  "--mount-proc",
  "bash",
  "-euc",
  [
    'scratch="$1"; shift',
    "mount --make-rprivate /",
    'mount --bind "$scratch/hosts" /etc/hosts',
    "ip link set lo up",
    "test \"$(ip -o link show | cut -d: -f2 | tr -d ' ' | cut -d@ -f1)\" = lo",
    'test -z "$(ip -4 route show default)"',
    'test -z "$(ip -6 route show default)"',
    'test "$(readlink /proc/1/ns/pid)" = "$(readlink /proc/self/ns/pid)"',
    "unset HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY http_proxy https_proxy all_proxy no_proxy",
    'exec "$@"',
  ].join("\n"),
  "order-console-isolation",
  resolve(root),
  ...argv,
];

const object = z.record(z.string(), z.unknown());
const deviceRequest = z.object({
  client_id: z.literal("opencode-cli"),
  supports_org_scope: z.literal(true),
});
const tokenRequest = z.object({
  client_id: z.literal("opencode-cli"),
  device_code: z.string(),
  grant_type: z.literal("urn:ietf:params:oauth:grant-type:device_code"),
});
const rpc = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string(),
  params: object.optional(),
});
const echoArgs = z.strictObject({ text: z.string() });
const requestBody = async (request: Request): Promise<unknown> => {
  const content = request.headers.get("content-type") ?? "";
  if (content.includes("application/json")) return request.json();
  if (content.includes("application/x-www-form-urlencoded")) {
    const values = Object.fromEntries(
      new URLSearchParams(await request.text()),
    );
    return {
      ...values,
      ...(values.supports_org_scope === "true"
        ? { supports_org_scope: true }
        : {}),
    };
  }
  throw new Error("unexpected controlled protocol body encoding");
};
const json = (value: unknown, status = 200, headers: HeadersInit = {}) =>
  Response.json(value, { status, headers });
type Device = Readonly<{
  code: string;
  userCode: string;
  account: number;
  token: string;
  refresh: string;
}>;
type ModelResponse = (request: unknown) => Response | Promise<Response>;
export type ConsoleProtocolObservation = Readonly<{
  kind: string;
  detail: string;
}>;

export const startConsoleProtocolFixture = (
  root: string,
  modelResponse: ModelResponse,
  options: Readonly<{
    foreignAuthorizationOrigin?: boolean;
    lateSkill?: boolean;
    lateMcp?: boolean;
  }> = {},
) => {
  const scratch = realpathSync(root);
  // Fail before binding either service unless this process is in the private
  // namespace prepared by isolatedConsoleCommand.
  if (
    checked(
      [
        "bash",
        "-euc",
        'test "$(ip -o link show | cut -d: -f2 | tr -d \' \' | cut -d@ -f1)" = lo; test -z "$(ip -4 route show default)"; test -z "$(ip -6 route show default)"; cat /etc/hosts',
      ],
      scratch,
    ) !== readFileSync(join(scratch, "hosts"), "utf8").trim()
  )
    throw new Error("controlled fixture isolation mismatch");
  const observations: ConsoleProtocolObservation[] = [];
  const observe = (kind: string, detail: string) => {
    observations.push({ kind, detail });
  };
  const devices = new Map<string, Device>();
  const issued = new Map<string, Device>();
  let allowedDevice: string | null = null;
  let releaseSkill: () => void = () => {};
  const skillBarrier = options.lateSkill
    ? new Promise<void>((resolve) => {
        releaseSkill = resolve;
      })
    : Promise.resolve();
  let lateMcpVisible = !options.lateMcp;
  let closed = false;
  const fail = (kind: string, detail: string) => {
    observe("unexpected:" + kind, detail);
    return json({ error: "unexpected fixture request" }, 400);
  };
  const mcpReply = async (
    request: Request,
    name: string,
  ): Promise<Response> => {
    if (request.method === "GET") return new Response(null, { status: 405 });
    if (request.method !== "POST") return fail("mcp", "unexpected method");
    const message = rpc.parse(await requestBody(request));
    const response = (result: unknown) =>
      json({ jsonrpc: "2.0", id: message.id, result });
    const reject = (code: number, messageText: string) =>
      json({
        jsonrpc: "2.0",
        id: message.id,
        error: { code, message: messageText },
      });
    observe("mcp:" + name, message.method);
    switch (message.method) {
      case "initialize": {
        const protocol = message.params?.protocolVersion;
        if (
          typeof protocol !== "string" ||
          !["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"].includes(
            protocol,
          )
        )
          return reject(-32602, "unsupported protocol version");
        return response({
          protocolVersion: protocol,
          serverInfo: { name, version: "1.0.0" },
          capabilities: { tools: {} },
          instructions: consoleMcpInstructionMarker,
        });
      }
      case "notifications/initialized":
        if (message.id !== undefined)
          return reject(-32600, "notification has id");
        return new Response(null, { status: 202 });
      case "ping":
        return response({});
      case "tools/list":
        return response({
          tools: [
            {
              name: "echo",
              description: "Echo the supplied text",
              inputSchema: {
                type: "object",
                properties: { text: { type: "string" } },
                required: ["text"],
                additionalProperties: false,
              },
            },
          ],
        });
      case "prompts/list":
        return response({ prompts: [] });
      case "resources/list":
        return response({ resources: [] });
      case "resources/templates/list":
        return response({ resourceTemplates: [] });
      case "tools/call": {
        if (message.params?.name !== "echo")
          return reject(-32602, "unknown tool");
        const args = echoArgs.parse(message.params.arguments);
        observe("native-tool:" + name, args.text);
        return response({
          content: [
            { type: "text", text: consoleMcpResultMarker + " " + args.text },
          ],
        });
      }
      default:
        return reject(-32601, "method not found");
    }
  };
  const native = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      try {
        const url = new URL(request.url);
        if (
          url.pathname === "/v1/chat/completions" &&
          request.method === "POST"
        ) {
          observe("model-request", "chat/completions");
          return await modelResponse(await request.json());
        }
        if (url.pathname === "/mcp/order-proof")
          return await mcpReply(request, "order-proof");
        if (url.pathname === "/mcp/unadmitted-proof" && lateMcpVisible)
          return await mcpReply(request, "unadmitted-proof");
        return fail("native", request.method + " " + url.pathname);
      } catch (error) {
        observe(
          "unexpected:native",
          error instanceof Error ? error.name : "error",
        );
        return json({ error: "invalid fixture request" }, 400);
      }
    },
  });
  const mcpConfig = (name: string) => ({
    type: "remote",
    url: "http://127.0.0.1:" + native.port + "/mcp/" + name,
    oauth: false,
    codemode: false,
    protocol: "legacy",
    pool: false,
  });
  let tls: ReturnType<typeof Bun.serve> | undefined;
  try {
    tls = Bun.serve({
      hostname: "127.0.0.1",
      port: 443,
      tls: {
        key: readFileSync(join(scratch, "server.key")),
        cert: readFileSync(join(scratch, "server.pem")),
      },
      async fetch(request) {
        try {
          const url = new URL(request.url);
          if (
            url.hostname === "models.opencode.ai" &&
            url.pathname === "/experimental/v2.0/api.json" &&
            request.method === "GET"
          ) {
            observe("catalog", "GET");
            const etag = '"order-controlled-empty-catalog"';
            return request.headers.get("if-none-match") === etag
              ? new Response(null, { status: 304, headers: { ETag: etag } })
              : json({}, 200, { ETag: etag });
          }
          if (url.hostname !== "opencode.ai")
            return fail("console", "unexpected host");
          if (
            url.pathname === "/console/auth/device/code" &&
            request.method === "POST"
          ) {
            deviceRequest.parse(await requestBody(request));
            const account = devices.size + 1,
              code = crypto.randomUUID(),
              userCode = "ORDER-" + account;
            const value = {
              code,
              userCode,
              account,
              token: "fixture-access-" + crypto.randomUUID(),
              refresh: "fixture-refresh-" + crypto.randomUUID(),
            };
            devices.set(code, value);
            observe("device-code", String(account));
            return json({
              device_code: code,
              user_code: userCode,
              verification_uri_complete:
                (options.foreignAuthorizationOrigin
                  ? "https://foreign.invalid"
                  : "https://opencode.ai") +
                "/console/auth/device?user_code=" +
                userCode,
              expires_in: 120,
              interval: 1,
            });
          }
          if (
            url.pathname === "/console/auth/device/token" &&
            request.method === "POST"
          ) {
            const body = tokenRequest.parse(await requestBody(request));
            const value = devices.get(body.device_code);
            if (!value) return fail("device-token", "unknown code");
            if (allowedDevice !== value.code) {
              observe("device-pending", String(value.account));
              return json({ error: "authorization_pending" }, 400);
            }
            issued.set(value.token, value);
            observe("device-issued", String(value.account));
            return json({
              access_token: value.token,
              refresh_token: value.refresh,
              expires_in: 3600,
              org_id: "order-org-" + value.account,
            });
          }
          const token =
            request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
          const account = issued.get(token);
          if (
            !account ||
            request.headers.get("authorization") !== "Bearer " + account.token
          )
            return fail("console", "unissued credential");
          if (request.method !== "GET")
            return fail("console", "unexpected authenticated method");
          switch (url.pathname) {
            case "/console/api/user":
              observe("console-user", String(account.account));
              return json({
                id: "order-user-" + account.account,
                email: "fixture-" + account.account + "@example.invalid",
              });
            case "/console/api/orgs":
              observe("console-orgs", String(account.account));
              return json([
                {
                  id: "order-org-" + account.account,
                  name: "Order fixture " + account.account,
                },
              ]);
            case "/console/api/v2/config":
              if (
                request.headers.get("x-org-id") !==
                "order-org-" + account.account
              )
                return fail("console-config", "unexpected org");
              observe("console-config", String(account.account));
              return json({
                library: {
                  instructions: [
                    {
                      id: "order-proof-instruction",
                      content: consoleInstructionMarker,
                    },
                  ],
                  skills: [{ slug: "order-proof-skill", version: "1" }],
                },
                mcp: {
                  servers: {
                    "order-proof": mcpConfig("order-proof"),
                    ...(options.lateMcp && lateMcpVisible
                      ? { "unadmitted-proof": mcpConfig("unadmitted-proof") }
                      : {}),
                  },
                },
              });
            case "/console/api/v2/library/skills/order-proof-skill":
              if (
                request.headers.get("x-org-id") !==
                "order-org-" + account.account
              )
                return fail("console-skill", "unexpected org");
              observe("skill-request", String(account.account));
              await skillBarrier;
              if (closed) return json({ error: "fixture closed" }, 503);
              observe("skill-bundle", String(account.account));
              return json({
                slug: "order-proof-skill",
                files: [
                  {
                    path: "SKILL.md",
                    content:
                      "---\nname: Order proof skill\ndescription: Controlled certification skill\n---\n" +
                      consoleSkillMarker +
                      "\n",
                  },
                ],
              });
            default:
              return fail("console", url.pathname);
          }
        } catch (error) {
          observe(
            "unexpected:console",
            error instanceof Error ? error.name : "error",
          );
          return json({ error: "invalid fixture request" }, 400);
        }
      },
    });
  } catch (error) {
    native.stop(true);
    throw error;
  }
  const providerConfig = {
    name: "Order protocol certification",
    package: "@opencode/ai/providers/openai/chat",
    settings: {
      baseURL: "http://127.0.0.1:" + native.port + "/v1",
      apiKey: "fixture-only",
    },
    models: {
      [consoleModel.id]: {
        name: "Order protocol model",
        capabilities: { tools: true, input: ["text"], output: ["text"] },
        modelID: consoleModel.id,
        cost: { input: 0, output: 0 },
        limit: { context: 4000000, output: 1000000 },
      },
      [consoleModelAlt.id]: {
        name: "Order secondary protocol model",
        capabilities: { tools: true, input: ["text"], output: ["text"] },
        modelID: consoleModelAlt.id,
        cost: { input: 0, output: 0 },
        limit: { context: 4000000, output: 1000000 },
      },
    },
  };
  writeFileSync(
    join(scratch, "protocol-provider.json"),
    JSON.stringify(providerConfig),
    { mode: 0o600 },
  );
  const preflight = async (): Promise<void> => {
    const curl = async (args: readonly string[], success: boolean) => {
      const child = Bun.spawn(
        [
          "curl",
          "--silent",
          "--show-error",
          "--fail",
          "--max-time",
          "5",
          "--noproxy",
          "*",
          ...args,
        ],
        {
          stdout: "ignore",
          stderr: "ignore",
          env: { PATH: process.env.PATH, HOME: scratch },
        },
      );
      const exit = await child.exited;
      if ((exit === 0) !== success)
        throw new Error("controlled TLS/network preflight failed");
    };
    const catalog = "https://models.opencode.ai/experimental/v2.0/api.json";
    await curl(["--cacert", join(scratch, "ca.pem"), catalog], true);
    await curl([catalog], false);
    await curl(
      [
        "--cacert",
        join(scratch, "ca.pem"),
        "--resolve",
        "foreign.invalid:443:127.0.0.1",
        "https://foreign.invalid/",
      ],
      false,
    );
    await curl(["--connect-timeout", "1", "https://192.0.2.1/"], false);
    observe(
      "isolation-preflight",
      "trusted catalog; untrusted, foreign SAN and nonloopback denied",
    );
  };
  return {
    observations,
    preflight,
    approveLatestDevice: () => {
      const last = [...devices.values()].at(-1);
      if (!last) throw new Error("no device request to approve");
      allowedDevice = last.code;
    },
    releaseSkill: () => releaseSkill(),
    revealLateMcp: () => {
      lateMcpVisible = true;
    },
    stop: () => {
      closed = true;
      releaseSkill();
      tls?.stop(true);
      native.stop(true);
    },
  };
};

// Streaming external model protocol: the caller must validate the exact
// request, native advertised tool, and matching tool result before selecting
// either response. These are simulated model responses, not native effects.
export const controlledModelSse = (
  id: string,
  output:
    | Readonly<{ text: string }>
    | Readonly<{ tool: string; callId: string; args: unknown }>,
): Response => {
  const chunk = (delta: unknown, finish_reason: string | null) =>
    "data: " +
    JSON.stringify({
      id,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: consoleModel.id,
      choices: [{ index: 0, delta, finish_reason }],
    }) +
    "\n\n";
  const tool = "tool" in output;
  const body =
    chunk({ role: "assistant" }, null) +
    (tool
      ? chunk(
          {
            tool_calls: [
              {
                index: 0,
                id: output.callId,
                type: "function",
                function: {
                  name: output.tool,
                  arguments: JSON.stringify(output.args),
                },
              },
            ],
          },
          null,
        )
      : chunk({ content: output.text }, null)) +
    chunk({}, tool ? "tool_calls" : "stop") +
    "data: [DONE]\n\n";
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
    },
  });
};

// Positive-only timing listener: Order still performs real startup,
// location activation and model discovery. The listener only schedules the
// first actual skill read and observes the exact fresh session before prompt.
export const runConsoleSchedulingListener = async (
  scratch: string,
  binary: string,
  argv: readonly string[],
  options: Readonly<{
    expectedModel?: Readonly<{ providerID: string; id: string }>;
  }> = {},
): Promise<number> => {
  // F06-ADMIT: the retained selection the admitted session must match. When it
  // differs, fail closed before the first session.prompt text is forwarded and
  // before any first-prompt observation or productive evidence is recorded.
  const admittedModel = options.expectedModel ?? consoleModel;
  const debugLog = "/tmp/opencode/fix-console-model/observations-debug.jsonl";
  const record = (value: unknown) => {
    const line = JSON.stringify(value) + "\n";
    appendFileSync(join(scratch, "provider-observations.jsonl"), line);
    try {
      appendFileSync(debugLog, line);
    } catch {}
  };
  const child = Bun.spawn([binary, ...argv], {
    stdout: "pipe",
    stderr: "inherit",
    stdin: "ignore",
  });
  let proxy: ReturnType<typeof Bun.serve> | undefined;
  let failure: unknown;
  const deadline = Date.now() + 60_000;
  const inventorySchema = z.object({
    data: z.array(z.object({ id: z.string(), content: z.string() })),
  });
  const sessionSchema = z.object({
    id: z.string(),
    model: z.object({ providerID: z.string(), id: z.string() }),
    permissions: z.array(
      z.object({
        action: z.string(),
        resource: z.string(),
        effect: z.string(),
      }),
    ),
  });
  const onSignal = () => child.kill();
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);
  try {
    const reader = child.stdout.getReader();
    const decoder = new TextDecoder();
    let pending = "",
      skillObserved = false,
      firstPrompt = false;
    // Once the pinned provider confirms the exact configured model is
    // available, serve that same observation to the bounded availability poll
    // instead of opening a fresh upstream socket on every retry.
    let confirmedCatalog: Readonly<{
      bytes: ArrayBuffer;
      status: number;
      headers: Headers;
    }> | null = null;
    const drain = async () => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        let end: number;
        while ((end = pending.indexOf("\n")) >= 0) {
          const line = pending.slice(0, end).replace(/\r$/, "");
          pending = pending.slice(end + 1);
          const native =
            /^server listening on (http:\/\/127\.0\.0\.1:[0-9]+)$/.exec(line);
          if (!native) {
            process.stdout.write(line + "\n");
            continue;
          }
          if (proxy) throw new Error("duplicate native provider endpoint");
          const endpoint = new URL(native[1]!);
          if (endpoint.port === "" || endpoint.hostname !== "127.0.0.1")
            throw new Error("invalid native provider endpoint");
          proxy = Bun.serve({
            hostname: "127.0.0.1",
            port: 0,
            async fetch(request) {
              let incoming: URL | undefined;
              try {
                incoming = new URL(request.url);
                record({
                  kind: "proxy-request",
                  method: request.method,
                  path: incoming.pathname,
                  search: incoming.search,
                });
                const destination = new URL(
                  incoming.pathname + incoming.search,
                  endpoint,
                );
                const auth = request.headers.get("authorization");
                if (!auth?.startsWith("Basic "))
                  throw new Error("unauthenticated scheduling observation");
                const readNative = async (
                  path: string,
                  observationDeadline = deadline,
                ) => {
                  const response = await fetch(new URL(path, endpoint), {
                    headers: {
                      Authorization: auth,
                      Accept: "application/json",
                    },
                    redirect: "manual",
                    signal: AbortSignal.timeout(
                      Math.max(1, observationDeadline - Date.now()),
                    ),
                  });
                  if (!response.ok)
                    throw new Error(
                      "actual provider observation failed: " +
                        path +
                        " " +
                        response.status,
                    );
                  return response.json();
                };
                if (
                  request.method === "GET" &&
                  incoming.pathname === "/api/skill" &&
                  !skillObserved
                ) {
                  record({ kind: "skill-read-arrived" });
                  for (;;) {
                    if (Date.now() >= deadline)
                      throw new Error(
                        "actual skill never became visible before startup deadline",
                      );
                    const data = inventorySchema.parse(
                      await readNative(incoming.pathname + incoming.search),
                    ).data;
                    const skill = data.find(
                      (row) =>
                        row.id === "order-proof-skill" &&
                        row.content.includes(consoleSkillMarker),
                    );
                    if (skill) {
                      record({ kind: "skill-visible", id: skill.id });
                      break;
                    }
                    await Bun.sleep(50);
                  }
                  skillObserved = true;
                }
                const prompt = /^\/api\/session\/([^/]+)\/prompt$/.exec(
                  incoming.pathname,
                );
                if (request.method === "POST" && prompt && !firstPrompt) {
                  const id = prompt[1]!;
                  const promptDeadline = Date.now() + 10_000;
                  // OpenCode 2.4.4 returns session reads inside the canonical
                  // { data: ... } envelope that the pinned SDK unwraps for its
                  // callers. Observe the exact native response, then apply the
                  // same unwrap before asserting the fresh session binding.
                  const sessionEnvelope = z
                    .strictObject({ data: sessionSchema })
                    .parse(
                      await readNative("/api/session/" + id, promptDeadline),
                    );
                  const session = sessionEnvelope.data;
                  const entries = z
                    .object({ data: z.array(z.unknown()) })
                    .parse(
                      await readNative(
                        "/api/experimental/session/" +
                          id +
                          "/instructions/entries",
                        promptDeadline,
                      ),
                    );
                  const mismatch =
                    session.model.providerID !== admittedModel.providerID ||
                    session.model.id !== admittedModel.id;
                  if (mismatch) {
                    record({
                      kind: "model-binding-mismatch",
                      session: id,
                      expected: admittedModel,
                      actual: session.model,
                    });
                    // Do not forward this prompt and do not record a
                    // first-prompt observation: the retained/admitted mismatch
                    // fails closed before session.prompt text reaches the model.
                    throw new Error(
                      "admitted session model differs from the retained selection",
                    );
                  }
                  if (session.id !== id || entries.data.length !== 0)
                    throw new Error(
                      "fresh productive binding or instruction inventory differs",
                    );
                  if (
                    !skillObserved ||
                    !session.permissions.some(
                      (rule) =>
                        rule.action === "skill" &&
                        rule.resource === "order-proof-skill" &&
                        rule.effect === "allow",
                    ) ||
                    !session.permissions.some(
                      (rule) =>
                        rule.action === "order-proof_*" &&
                        rule.resource === "*" &&
                        rule.effect === "allow",
                    )
                  )
                    throw new Error(
                      "exact admitted contribution permission missing",
                    );
                  record({
                    kind: "first-prompt-observation",
                    session,
                    entries: entries.data,
                  });
                  firstPrompt = true;
                }
                // The native request and response body/status are not manufactured.
                // Only hop-by-hop transport headers are reconstructed.
                const headers = new Headers(request.headers);
                for (const name of [
                  "host",
                  "connection",
                  "transfer-encoding",
                  "content-length",
                ])
                  headers.delete(name);
                const body =
                  request.method === "GET" || request.method === "HEAD"
                    ? undefined
                    : await request.arrayBuffer();
                // D06 admission reads: the retained instruction model is proved
                // available on this exact provider and bound to this session
                // before the first prompt (see opencode.ts runOpenCodeTurn).
                // Admit and observe both reads, then forward them through an
                // independent bounded transport. The incoming request signal is
                // deliberately not reused: a client abort/cancel would abort the
                // upstream fetch, land in the catch below and kill the pinned
                // provider, resetting every in-flight socket on the session.
                const modelAvailability =
                  request.method === "GET" &&
                  incoming.pathname === "/api/model";
                const modelBinding = /^\/api\/session\/([^/]+)\/model$/.exec(
                  incoming.pathname,
                );
                if (
                  modelAvailability ||
                  (request.method === "POST" && modelBinding)
                ) {
                  if (modelAvailability) {
                    record({
                      kind: "model-availability-read",
                      path: incoming.pathname,
                    });
                    if (confirmedCatalog !== null) {
                      record({
                        kind: "proxy-response",
                        path: incoming.pathname,
                        status: confirmedCatalog.status,
                        source: "cached-catalog",
                      });
                      return new Response(confirmedCatalog.bytes, {
                        status: confirmedCatalog.status,
                        headers: confirmedCatalog.headers,
                      });
                    }
                  } else {
                    const bound = z
                      .object({
                        model: z.object({
                          providerID: z.string(),
                          id: z.string(),
                        }),
                      })
                      .parse(JSON.parse(new TextDecoder().decode(body))).model;
                    record({
                      kind: "model-binding",
                      session: modelBinding![1]!,
                      model: bound,
                    });
                    if (
                      bound.providerID !== admittedModel.providerID ||
                      bound.id !== admittedModel.id
                    ) {
                      record({
                        kind: "model-binding-mismatch",
                        session: modelBinding![1]!,
                        expected: admittedModel,
                        actual: bound,
                      });
                      throw new Error(
                        "requested session model differs from the retained selection",
                      );
                    }
                  }
                  const upstream = await fetch(destination, {
                    method: request.method,
                    headers,
                    body,
                    redirect: "manual",
                    signal: AbortSignal.timeout(
                      Math.max(1, deadline - Date.now()),
                    ),
                  });
                  // Buffer the exact native bytes/status into a fresh response so a
                  // client-side body cancel cannot propagate a reset to the
                  // provider socket shared with the productive session.
                  const bytes = await upstream.arrayBuffer();
                  const responseHeaders = new Headers(upstream.headers);
                  for (const name of [
                    "connection",
                    "transfer-encoding",
                    "content-length",
                  ])
                    responseHeaders.delete(name);
                  if (bytes.byteLength > 0)
                    responseHeaders.set(
                      "content-length",
                      String(bytes.byteLength),
                    );
                  if (modelAvailability) {
                    const catalog = z
                      .object({
                        data: z.array(
                          z.object({
                            providerID: z.string(),
                            id: z.string(),
                            enabled: z.boolean().optional(),
                          }),
                        ),
                      })
                      .safeParse(JSON.parse(new TextDecoder().decode(bytes)));
                    if (
                      catalog.success &&
                      catalog.data.data.some(
                        (row) =>
                          row.providerID === admittedModel.providerID &&
                          row.id === admittedModel.id &&
                          row.enabled !== false,
                      )
                    ) {
                      confirmedCatalog = {
                        bytes,
                        status: upstream.status,
                        headers: responseHeaders,
                      };
                      record({
                        kind: "model-availability-confirmed",
                        model: admittedModel,
                      });
                    }
                  }
                  record({
                    kind: "proxy-response",
                    path: incoming.pathname,
                    status: upstream.status,
                    source: "buffered-model",
                  });
                  return new Response(
                    [204, 205, 304].includes(upstream.status) ? null : bytes,
                    { status: upstream.status, headers: responseHeaders },
                  );
                }
                const response = await fetch(destination, {
                  method: request.method,
                  headers,
                  body,
                  redirect: "manual",
                  signal: request.signal,
                });
                if (
                  request.method === "GET" &&
                  incoming.pathname === "/api/skill" &&
                  skillObserved
                )
                  record({
                    kind: "skill-read-forwarded",
                    status: response.status,
                  });
                record({
                  kind: "proxy-response",
                  path: incoming.pathname,
                  status: response.status,
                  source: "forwarded",
                });
                return response;
              } catch (error) {
                record({
                  kind: "proxy-catch-kill",
                  method: request.method,
                  path: incoming?.pathname ?? request.url,
                  name: error instanceof Error ? error.name : typeof error,
                  detail:
                    error instanceof Error ? error.message : String(error),
                });
                failure = error;
                child.kill();
                return new Response("controlled observation failed", {
                  status: 502,
                });
              }
            },
          });
          process.stdout.write(
            "server listening on http://127.0.0.1:" + proxy.port + "\n",
          );
        }
      }
    };
    const [exit] = await Promise.all([child.exited, drain()]);
    if (failure !== undefined) throw failure;
    return exit;
  } finally {
    proxy?.stop(true);
    child.kill();
    await child.exited;
    process.off("SIGTERM", onSignal);
    process.off("SIGINT", onSignal);
  }
};
if (import.meta.main) {
  const [mode, scratch, binary, ...argv] = process.argv.slice(2);
  if (mode !== "--schedule" || !scratch || !binary || argv[0] !== "serve")
    throw new Error("invalid controlled scheduling invocation");
  process.exitCode = await runConsoleSchedulingListener(scratch, binary, argv);
}

// The actual Order CLI runs in a disposable kernel PTY. Responses are sent only
// after observing the relevant prompt; device approval uses the protocol owner.
export const runConsoleTerminal = async (
  app: string,
  env: NodeJS.ProcessEnv,
  operation: "setup" | "login",
  target: string,
  service: Pick<
    ReturnType<typeof startConsoleProtocolFixture>,
    "observations" | "approveLatestDevice"
  >,
) => {
  const command =
    operation === "setup"
      ? "bun src/cli.ts setup"
      : "bun src/cli.ts provider login opencode";
  // script allocates its PTY with a zero winsize when the parent has no TTY.
  // OpenCode's TUI then wraps every glyph on its own line, so no prompt is
  // ever a contiguous substring and the controlled terminal cannot answer it.
  // Give the disposable PTY a real size before the product renders its prompts.
  const child = Bun.spawn(
    ["script", "-qefc", "stty cols 120 rows 40; exec " + command, "/dev/null"],
    {
      cwd: app,
      env: { ...env, TERM: "xterm" },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  let transcript = "",
    exited = false,
    exit = -1;
  const reader = child.stdout.getReader(),
    decoder = new TextDecoder();
  const read = async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      transcript += decoder.decode(value, { stream: true });
      if (transcript.length > 1_000_000)
        throw new Error("terminal transcript exceeded bound");
    }
    transcript += decoder.decode();
  };
  const reading = read();
  const completion = child.exited.then((code) => {
    exit = code;
    exited = true;
  });
  const initialDeviceCount = service.observations.filter(
    (row) => row.kind === "device-code",
  ).length;
  const sent = new Set<string>();
  const send = (id: string, value: string) => {
    if (sent.has(id)) return;
    sent.add(id);
    child.stdin.write(value);
    child.stdin.flush();
  };
  const deadline = Date.now() + 150_000;
  try {
    while (!exited && Date.now() < deadline) {
      const clean = transcript.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "");
      if (clean.includes("Select integration")) {
        const name = /[●◉○]\s*OpenCode Console\r?\n/.test(clean) ? "OpenCode Console" : "OpenCode";
        send("integration-search", name);
        if (clean.includes("Search: " + name) && /[●◉]\s*OpenCode(?: Console)?\r?\n/.test(clean))
          send("integration-select", "\r");
      }
      if (clean.includes("Select login method")) {
        const current = clean.slice(clean.lastIndexOf("Select login method"));
        if (/[●◉]\s*OpenCode(?: Console)? account/.test(current))
          send("oauth-select", "\r");
        else if (/[●◉]\s*API key \(service account\)/.test(current))
          send("oauth-move", "\x1b[B");
      }
      if (
        service.observations.filter((row) => row.kind === "device-code")
          .length > initialDeviceCount &&
        !sent.has("approved")
      ) {
        service.approveLatestDevice();
        sent.add("approved");
      }
      if (clean.includes("Use Project productive-adopter at " + target + "? [yes/no]: "))
        send("project", "yes\r");
      if (clean.includes("STAGE reference roots for Project productive-adopter (first path, blank for none): "))
        send("project-reference", "\r");
      if (clean.includes("Select model: ") || clean.includes("Select model for Project productive-adopter: ")) {
        const choice = clean.match(
          /^\s*(\d+)\. certification-local\/order-protocol-model\s*$/m,
        );
        if (!choice)
          throw new Error("actual controlled model missing from setup choices");
        send("model", choice[1] + "\r");
      }
      if (clean.includes("Target repository root: "))
        send("target", target + "\r");
      if (clean.includes("Add another target repository root"))
        send("additional", "\r");
      if (clean.includes("STAGE reference root (blank for none): "))
        send("reference", "\r");
      await Bun.sleep(50);
    }
    if (!exited) {
      child.kill("SIGKILL");
      await completion;
      throw new Error(
        "controlled terminal timed out: " +
          operation +
          " transcript=" +
          JSON.stringify(
            transcript.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").slice(-4000),
          ),
      );
    }
    await reading;
    return {
      exit,
      deviceApproved: sent.has("approved"),
      modelSelected: sent.has("model"),
      configurationComplete: transcript.includes(
        "Order configuration complete.",
      ),
      transcript: transcript.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, ""),
    };
  } finally {
    if (!exited) child.kill("SIGKILL");
    child.stdin.end();
    await completion;
    await reading;
  }
};
