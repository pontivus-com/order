import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const temporary: string[] = [];

const tempDir = (prefix: string): string => {
  const path = mkdtempSync(join(tmpdir(), prefix));
  temporary.push(path);
  return path;
};

afterEach(() => {
  for (const path of temporary.splice(0)) {
    rmSync(path, { recursive: true, force: true });
  }
});

const bunEval = (
  code: string,
  environment: Record<string, string> = {},
): unknown => {
  const result = spawnSync("bun", ["--eval", code], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, ...environment },
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout);
  }
  return JSON.parse(result.stdout.trim());
};

const fakeOpenCodeSource = `#!/usr/bin/env bun
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const args = process.argv.slice(2);
const configPath = join(dirname(process.argv[1]), ".fake-opencode.json");
const config = existsSync(configPath)
  ? JSON.parse(readFileSync(configPath, "utf8"))
  : {};

if (args.length === 1 && args[0] === "--version") {
  console.log("opencode v" + (config.version ?? "2.4.4"));
  process.exit(0);
}

if (
  (args.length === 3 || args.length === 4) &&
  args[0] === "--standalone" &&
  args[1] === "auth" &&
  args[2] === "login"
) {
  if (config.loginRecordPath) {
    writeFileSync(
      config.loginRecordPath,
      JSON.stringify({
        argv: args,
        cwd: process.cwd(),
        HOME: process.env.HOME,
        XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
        XDG_DATA_HOME: process.env.XDG_DATA_HOME,
        XDG_STATE_HOME: process.env.XDG_STATE_HOME,
        XDG_CACHE_HOME: process.env.XDG_CACHE_HOME,
        OPENCODE_DB: process.env.OPENCODE_DB,
        OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? null,
      }),
    );
  }
  process.exit(0);
}

if (
  args.length !== 5 ||
  args[0] !== "serve" ||
  args[1] !== "--hostname" ||
  args[2] !== "127.0.0.1" ||
  args[3] !== "--port" ||
  args[4] !== "0"
) {
  console.error("unexpected argv", JSON.stringify(args));
  process.exit(2);
}

const modelText = config.model ?? "opencode/glm-5.3-flash-free";
const slash = modelText.indexOf("/");
const model = {
  providerID: modelText.slice(0, slash),
  id: modelText.slice(slash + 1),
};
const sessions = new Map();
let sessionCounter = 0;
let promptCounter = 0;
let accountConnections = config.accountConnections ?? [];
let oauthStatus = config.oauthStatus ?? "pending";
let integrationListCount = 0;

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    if (!request.headers.get("authorization")?.startsWith("Basic ")) {
      return json({ message: "unauthorized" }, 401);
    }

    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/api/info") {
      return json({ version: config.serverVersion ?? "2.4.4" });
    }

    if (request.method === "GET" && url.pathname === "/api/plugin") {
      return json({
        location: { directory: process.cwd() },
        data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }],
      });
    }

    if (request.method === "GET" && url.pathname === "/api/model") {
      if (config.modelRecordPath) {
        writeFileSync(config.modelRecordPath, JSON.stringify({
          cwd: process.cwd(), integrationListCount,
          location: url.searchParams.get("location[directory]"),
        }));
      }
      if (config.requireModelIntegrationReady && integrationListCount <= (config.integrationUnavailableCount ?? 0)) {
        return json({ message: "Location plugins did not finish activating" }, 503);
      }
      return json({
        location: { directory: process.cwd() },
        data: config.models ?? [
          {
            providerID: model.providerID,
            id: model.id,
            enabled: config.modelEnabled ?? true,
          },
        ],
      });
    }
    if (request.method === "GET" && url.pathname === "/api/skill") {
      return json({ location: { directory: process.cwd() }, data: config.skills ?? [] });
    }
    if (request.method === "GET" && url.pathname === "/api/mcp") {
      return json({ location: { directory: process.cwd() }, data: config.mcps ?? [] });
    }

    const accountIntegration = {
      id: "opencode",
      name: "OpenCode",
      methods: [{ id: "device", type: "oauth", name: "Device" }],
      connections: accountConnections,
    };

    if (request.method === "GET" && url.pathname === "/api/integration") {
      integrationListCount += 1;
      return json({
        location: { directory: process.cwd() },
        data: integrationListCount <= (config.integrationUnavailableCount ?? 0)
          ? []
          : [accountIntegration],
      });
    }

    if (request.method === "GET" && url.pathname === "/api/integration/opencode") {
      return json({
        location: { directory: process.cwd() },
        data: accountIntegration,
      });
    }

    if (request.method === "POST" && url.pathname === "/api/integration/opencode/connect/oauth") {
      const body = await request.json();
      if (body.methodID !== "device" || typeof body.label !== "string" || body.answer !== undefined) {
        return json({ message: "invalid oauth request" }, 400);
      }
      return json({
        location: { directory: process.cwd() },
        data: {
          attemptID: "attempt_device",
          url: config.authorizationUrl ?? "https://opencode.ai/console/device",
          instructions: "Open the verification page and continue.",
          mode: "auto",
          time: { created: Date.now(), expires: Date.now() + 300000 },
        },
      });
    }

    if (
      request.method === "GET" &&
      url.pathname === "/api/integration/opencode/connect/oauth/attempt_device"
    ) {
      return json({
        location: { directory: process.cwd() },
        data: {
          status: oauthStatus,
          ...(oauthStatus === "failed" ? { message: "provider rejected login" } : {}),
          time: { created: Date.now() - 1000, expires: Date.now() + 300000 },
        },
      });
    }

    if (
      request.method === "DELETE" &&
      url.pathname === "/api/integration/opencode/connect/oauth/attempt_device"
    ) {
      oauthStatus = "expired";
      return new Response(null, { status: 204 });
    }

    const credentialMatch = /^\\/api\\/credential\\/([^/]+)(?:\\/(activate))?$/.exec(url.pathname);
    if (credentialMatch) {
      const id = decodeURIComponent(credentialMatch[1]);
      const index = accountConnections.findIndex((connection) =>
        connection.type === "credential" && connection.id === id
      );
      if (index < 0) return json({ message: "credential not found" }, 404);
      if (request.method === "PATCH" && credentialMatch[2] === undefined) {
        const body = await request.json();
        accountConnections[index] = { ...accountConnections[index], label: body.label };
        return new Response(null, { status: 204 });
      }
      if (request.method === "POST" && credentialMatch[2] === "activate") {
        const [selected] = accountConnections.splice(index, 1);
        accountConnections.unshift(selected);
        return new Response(null, { status: 204 });
      }
      if (request.method === "DELETE" && credentialMatch[2] === undefined) {
        accountConnections.splice(index, 1);
        return new Response(null, { status: 204 });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/session") {
      const body = await request.json();
      const id = "ses_" + (++sessionCounter);
      const session = {
        id,
        projectID: "project_fake",
        location: body.location ?? { directory: process.cwd() },
        time: { created: Date.now(), updated: Date.now() },
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        model: undefined,
        permissions: [],
        outcome: undefined,
        messages: [],
      };
      sessions.set(id, session);
      return json({ data: session });
    }

    const match = /^\\/api\\/session\\/([^/]+)(?:\\/(.*))?$/.exec(url.pathname);
    if (!match) return json({ message: "not found" }, 404);
    const session = sessions.get(decodeURIComponent(match[1]));
    if (!session) return json({ message: "not found" }, 404);
    const suffix = match[2] ?? "";

    if (request.method === "POST" && suffix === "model") {
      const body = await request.json();
      session.model = { ...body.model, variant: "default" };
      session.time.updated = Date.now();
      return new Response(null, { status: 204 });
    }

    if (request.method === "PATCH" && suffix === "") {
      const body = await request.json();
      if (body.permissions !== undefined) session.permissions = body.permissions;
      session.time.updated = Date.now();
      return new Response(null, { status: 204 });
    }

    if (request.method === "GET" && suffix === "") {
      const { messages, ...info } = session;
      return json({ data: info });
    }

    if (request.method === "POST" && suffix === "prompt") {
      const body = await request.json();
      promptCounter += 1;
      if (config.promptRecordPath) {
        writeFileSync(config.promptRecordPath, JSON.stringify({ count: promptCounter, body }));
      }
      if (config.failFirstPrompt && promptCounter === 1) {
        const failure = typeof config.failFirstPrompt === "object"
          ? config.failFirstPrompt
          : { body: { message: "injected uncertain prompt response" }, status: 503 };
        return json(failure.body, failure.status);
      }
      const terminalFailure = config.terminalFailure && typeof config.terminalFailure === "object"
        ? config.terminalFailure
        : null;
      if (terminalFailure && (terminalFailure.prompt ?? 1) === promptCounter) {
        const now = Date.now();
        session.messages.push({
          id: body.id,
          type: "user",
          text: body.text,
          time: { created: now },
        });
        if (terminalFailure.foreignAssistantError !== undefined) {
          session.messages.push({
            id: "msg_foreign_assistant_" + promptCounter,
            type: "assistant",
            agent: "build",
            model: terminalFailure.foreignAssistantModel ?? {
              providerID: "foreign-provider",
              id: "foreign-model",
            },
            time: { created: now, completed: now },
            error: terminalFailure.foreignAssistantError,
            content: [],
          });
        }
        session.messages.push({
          id: "msg_assistant_" + promptCounter,
          type: "assistant",
          agent: "build",
          model: terminalFailure.assistantModel ?? session.model,
          time: { created: now, completed: now },
          ...(terminalFailure.assistantError === undefined
            ? {}
            : { error: terminalFailure.assistantError }),
          content: [],
        });
        session.messages.push({
          id: "msg_idle_" + promptCounter,
          type: "idle",
          outcome: terminalFailure.outcome ?? "failed",
          time: { created: now },
        });
        session.time.idle = Math.max(now, (session.time.idle ?? 0) + 1);
        session.time.updated = now;
        session.outcome = terminalFailure.outcome ?? "failed";
        return json({ data: { id: body.id, type: "user", payload: { text: body.text } } });
      }
      const output =
        config.outputs?.[promptCounter - 1] ??
        '[{"tag":"AGENT_MESSAGE_FINAL","text":"ok","evidence":[]}]';
      const stderrLine = config.stderr?.[promptCounter - 1];
      if (typeof stderrLine === "string") console.error(stderrLine);
      const now = Date.now();
      session.messages.push({
        id: body.id,
        type: "user",
        text: body.text,
        time: { created: now },
      });
      session.messages.push({
        id: "msg_assistant_" + promptCounter,
        type: "assistant",
        agent: "build",
        model: session.model,
        time: { created: now, completed: now },
        ...(config.previousAssistantError !== undefined
          ? { error: config.previousAssistantError }
          : {}),
        content: [{ type: "text", text: output }],
      });
      session.messages.push({
        id: "msg_idle_" + promptCounter,
        type: "idle",
        outcome: "succeeded",
        time: { created: now },
      });
      session.time.idle = Math.max(now, (session.time.idle ?? 0) + 1);
      session.time.updated = now;
      session.outcome = "succeeded";
      return json({ data: { id: body.id, type: "user", payload: { text: body.text } } });
    }

    if (request.method === "GET" && suffix === "context") {
      return json({ data: session.messages });
    }

    if (request.method === "POST" && suffix === "interrupt") {
      session.time.idle = Math.max(Date.now(), (session.time.idle ?? 0) + 1);
      session.outcome = "interrupted";
      return json({ interrupted: true });
    }

    return json({ message: "not found" }, 404);
  },
});

console.log("server listening on http://127.0.0.1:" + server.port);
await new Promise(() => {});
`;

const createFakeOpenCode = (
  workspace: string,
  config: Record<string, unknown>,
): string => {
  const binary = join(workspace, "fake-opencode.ts");
  writeFileSync(binary, fakeOpenCodeSource, { mode: 0o755 });
  chmodSync(binary, 0o755);
  writeFileSync(join(workspace, ".fake-opencode.json"), JSON.stringify(config));
  return binary;
};

const providerEnvironment = (binary: string): Record<string, string> => ({
  PONTIVUS_ORDER_OPENCODE_BIN: binary,
  OPENAI_API_KEY: "must-not-leak",
});

const taskLiteral = `({
  id: "task_11111111-1111-4111-8111-111111111111",
  approvalId: "approval_11111111-1111-4111-8111-111111111111",
  planTaskId: "T1",
  objective: "test",
  dependsOn: [],
  scope: ["src/a.ts", "src/b.ts"],
  exclusions: [],
  acceptanceRefs: [],
  changeSurface: ["src/a.ts", "src/b.ts"],
  gateIds: ["test"],
  authorityRefs: [],
  concernIds: ["shell"],
  state: "TODO",
})`;

describe("OpenCode shell", () => {
  it("builds a private provider environment and preserves slash-bearing model ids", () => {
    const state = tempDir("order-opencode-env-");
    const output = bunEval(`
      const o = await import("./src/shell/opencode.ts");
      const env = o.buildOpenCodeEnvironment(
        ${JSON.stringify(state)},
        {
          PATH: process.env.PATH,
          LANG: "C.UTF-8",
          OPENAI_API_KEY: "secret",
        },
        "a".repeat(64),
      );
      console.log(JSON.stringify({ env }));
    `) as {
      env: Record<string, string>;
    };
    expect(output.env.HOME).toBe(join(state, "opencode", "home"));
    expect(output.env.XDG_CONFIG_HOME).toBe(join(state, "opencode", "config"));
    expect(output.env.XDG_DATA_HOME).toBe(join(state, "opencode", "data"));
    expect(output.env.XDG_STATE_HOME).toBe(join(state, "opencode", "state"));
    expect(output.env.XDG_CACHE_HOME).toBe(join(state, "opencode", "cache"));
    expect(output.env.OPENCODE_DB).toBe(join(state, "opencode", "opencode.db"));
    expect(output.env.OPENCODE_DISABLE_PROJECT_CONFIG).toBe("1");
    expect(output.env.OPENCODE_DISABLE_CLAUDE_CODE).toBe("1");
    expect(output.env.OPENCODE_DISABLE_CLAUDE_CODE_SKILLS).toBe("1");
    expect(output.env.OPENCODE_DISABLE_AUTOUPDATE).toBe("1");
    expect(output.env.OPENCODE_PASSWORD).toBe("a".repeat(64));
    expect(output.env.OPENAI_API_KEY).toBeUndefined();
  });

  it("fails closed on system config, unresolved AGENTS authority, and signed instruction mutation", () => {
    const workspace = tempDir("order-opencode-agents-");
    mkdirSync(join(workspace, "nested"));
    writeFileSync(join(workspace, "AGENTS.md"), "# root\n");
    writeFileSync(join(workspace, "nested", "AGENTS.md"), "# nested\n");
    const marker = join(workspace, "system-opencode");
    mkdirSync(marker);

    const output = bunEval(`
      const o = await import("./src/shell/opencode.ts");
      let systemRejected = false;
      let unresolvedRejected = false;
      let mutationRejected = false;
      const fs = await import("node:fs");
      const rt = await import("./src/shell/runtime.ts");
      const workspace = ${JSON.stringify(workspace)};
      const refs = ["AGENTS.md","nested/AGENTS.md"].map(path=>({
        repositoryPath:path,authorityLayer:"P1",sha256:rt.sha256(fs.readFileSync(workspace+"/"+path)),
      }));
      try { o.assertNoOpenCodeSystemConfig(${JSON.stringify(marker)}); } catch { systemRejected = true; }
      try {
        await o.assertAgentInstructionsResolved(
          ${JSON.stringify(workspace)},
          [refs[0]],
          null,
        );
      } catch { unresolvedRejected = true; }
      const task = {
        ...${taskLiteral},
        changeSurface: ["src/a.ts", "nested/AGENTS.md"],
      };
      try {
        await o.assertAgentInstructionsResolved(
          ${JSON.stringify(workspace)},
          refs,
          task,
        );
      } catch(error) { mutationRejected = String(error).includes("changeSurface contains signed repository instruction"); }
      await o.assertAgentInstructionsResolved(workspace,refs,null);
      console.log(JSON.stringify({ systemRejected, unresolvedRejected, mutationRejected }));
    `) as Record<string, boolean>;

    expect(output).toEqual({
      systemRejected: true,
      unresolvedRejected: true,
      mutationRejected: true,
    });
  });

  it("requires exact ArtifactRef bytes for every admitted AGENTS.md", () => {
    const workspace = tempDir("order-opencode-agent-bytes-");
    writeFileSync(join(workspace, "AGENTS.md"), "# authority\n");

    const output = bunEval(`
      const o = await import("./src/shell/opencode.ts");
      const rt = await import("./src/shell/runtime.ts");
      const path = ${JSON.stringify(workspace)};
      const good = {
        authorityLayer: "P1",
        repositoryPath: "AGENTS.md",
        sha256: rt.sha256(new TextEncoder().encode("# authority\\n")),
      };
      let matched = true;
      let mismatchRejected = false;
      let absentRejected = false;
      try { await o.assertAgentInstructionsResolved(path, [good], null); } catch { matched = false; }
      try {
        await o.assertAgentInstructionsResolved(
          path,
          [{ ...good, sha256: "sha256:" + "0".repeat(64) }],
          null,
        );
      } catch { mismatchRejected = true; }
      try {
        await o.assertAgentInstructionsResolved(
          path,
          [{ ...good, repositoryPath: "nested/AGENTS.md" }],
          null,
        );
      } catch { absentRejected = true; }
      console.log(JSON.stringify({ matched, mismatchRejected, absentRejected }));
    `) as Record<string, boolean>;

    expect(output).toEqual({
      matched: true,
      mismatchRejected: true,
      absentRejected: true,
    });
  });

  it("creates a signed-scope edit envelope with immutable-path hard denies", () => {
    const output = bunEval(`
      const o = await import("./src/shell/opencode.ts");
      const task = {
        ...${taskLiteral},
        scope: ["src/**"],
        changeSurface: ["src/a.ts"],
      };
      console.log(JSON.stringify(o.openCodePermissionRules(
        "BUILDER",
        task,
        [],
        [],
        [],
        ["src/authority.ts"],
        ["src/link"],
      )));
    `) as unknown[];

    expect(output).toEqual([
      { action: "*", resource: "*", effect: "deny" },
      { action: "read", resource: "*", effect: "allow" },
      { action: "glob", resource: "*", effect: "allow" },
      { action: "grep", resource: "*", effect: "allow" },
      { action: "read", resource: ".git", effect: "deny" },
      { action: "read", resource: ".git/*", effect: "deny" },
      { action: "edit", resource: "src/*", effect: "allow" },
      { action: "edit", resource: "*/AGENTS.md", effect: "deny" },
      { action: "edit", resource: ".git", effect: "deny" },
      { action: "edit", resource: ".git/*", effect: "deny" },
      { action: "edit", resource: "AGENTS.md", effect: "deny" },
      { action: "edit", resource: "src/authority.ts", effect: "deny" },
      { action: "edit", resource: "src/link", effect: "deny" },
      { action: "edit", resource: "src/link/*", effect: "deny" },
    ]);
  });

  it("derives exact pinned MCP namespaces and trusted integration permissions", () => {
    const output = bunEval(`
      const o = await import("./src/shell/opencode.ts");
      const rejected = [];
      for (const names of [["docs/search","docs_search"],["alpha","alpha_beta"]]) {
        try { o.openCodePermissionRules("STAGE",null,[],[],names); rejected.push(null); }
        catch (error) { rejected.push(String(error)); }
      }
      console.log(JSON.stringify({
        rejected,
        normalized: [
          o.normalizeOpenCodeMcpNamespace("docs/search"),
          o.normalizeOpenCodeMcpNamespace("alpha.beta gamma"),
        ],
        rules: o.openCodePermissionRules(
          "STAGE",
          null,
          [],
          ["z-skill", "a_skill", "z-skill"],
          ["docs/search", "alpha.beta gamma", "docs/search"],
        ),
      }));
    `) as {
      normalized: string[];
      rules: unknown[];
      rejected: (string | null)[];
    };
    expect(output.rejected).toEqual([
      expect.stringContaining("ambiguous OpenCode MCP action namespace"),
      expect.stringContaining("ambiguous OpenCode MCP action namespace"),
    ]);
    expect(output.normalized).toEqual(["docs_search", "alpha_beta_gamma"]);
    expect(output.rules).toEqual([
      { action: "*", resource: "*", effect: "deny" },
      { action: "read", resource: "*", effect: "allow" },
      { action: "glob", resource: "*", effect: "allow" },
      { action: "grep", resource: "*", effect: "allow" },
      { action: "read", resource: ".git", effect: "deny" },
      { action: "read", resource: ".git/*", effect: "deny" },
      { action: "skill", resource: "a_skill", effect: "allow" },
      { action: "skill", resource: "z-skill", effect: "allow" },
      { action: "alpha_beta_gamma_*", resource: "*", effect: "allow" },
      { action: "docs_search_*", resource: "*", effect: "allow" },
    ]);
    expect(output.rules).not.toContainEqual(
      expect.objectContaining({ action: "execute" }),
    );
  });

  it("lists only enabled exact models from the private V2 catalog", () => {
    const workspace = tempDir("order-opencode-models-");
    const state = tempDir("order-opencode-models-state-");
    const modelRecord = join(workspace, "model-record.json");
    const binary = createFakeOpenCode(workspace, {
      integrationUnavailableCount: 2,
      requireModelIntegrationReady: true,
      modelRecordPath: modelRecord,
      models: [
        { providerID: "zeta", id: "disabled", enabled: false },
        { providerID: "opencode", id: "glm-5.3-flash-free", enabled: true },
        { providerID: "anthropic", id: "claude", enabled: true },
      ],
    });

    const output = bunEval(
      `
      const account = await import("./src/shell/opencode-account.ts");
      console.log(JSON.stringify(await account.listAvailableOpenCodeModels(
        ${JSON.stringify(state)},
        process.env,
      )));
    `,
      providerEnvironment(binary),
    ) as unknown[];

    expect(output).toEqual([
      { providerID: "anthropic", id: "claude" },
      { providerID: "opencode", id: "glm-5.3-flash-free" },
    ]);
    const observation = JSON.parse(readFileSync(modelRecord, "utf8"));
    expect(observation.cwd).toBe(join(state, "opencode", "account-control"));
    expect(observation.location).toBe(observation.cwd);
    expect(observation.integrationListCount).toBeGreaterThanOrEqual(3);
  });

  it("waits for account integration registration before reading saved accounts", () => {
    const workspace = tempDir("order-opencode-account-readiness-");
    const state = tempDir("order-opencode-account-readiness-state-");
    const binary = createFakeOpenCode(workspace, {
      integrationUnavailableCount: 2,
      accountConnections: [],
    });

    const output = bunEval(
      `
      const o = await import("./src/shell/opencode.ts");
      const account = await import("./src/shell/opencode-account.ts");
      const control = await account.startOpenCodeAccountControl(
        ${JSON.stringify(state)},
        process.env,
      );
      try {
        console.log(JSON.stringify(await o.listOpenCodeAccounts(control)));
      } finally {
        await account.stopOpenCodeAccountControl(control);
      }
    `,
      providerEnvironment(binary),
    );

    expect(output).toEqual([]);
  });

  const pinnedOpenCodeBinary = process.env.PONTIVUS_ORDER_OPENCODE_BIN;
  const pinnedOpenCodeDriveRoot =
    process.env.PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT;
  const pinnedOpenCodeTest = pinnedOpenCodeBinary === undefined ? it.skip : it;
  const pinnedOpenCodeDriveConfigured =
    pinnedOpenCodeBinary !== undefined && pinnedOpenCodeDriveRoot !== undefined;
  if (
    process.env.PONTIVUS_ORDER_REQUIRE_OPENCODE_DRIVE === "1" &&
    !pinnedOpenCodeDriveConfigured
  ) {
    throw new Error(
      "PR verification requires exact OpenCode and OpenCode Drive verification tooling",
    );
  }
  const pinnedOpenCodeDriveTest = pinnedOpenCodeDriveConfigured ? it : it.skip;

  pinnedOpenCodeTest(
    "projects an empty account set through the real pinned OpenCode account-control process",
    () => {
      const state = tempDir("order-opencode-real-account-state-");

      const output = bunEval(
        `
      const o = await import("./src/shell/opencode.ts");
      const account = await import("./src/shell/opencode-account.ts");
      const control = await account.startOpenCodeAccountControl(
        ${JSON.stringify(state)},
        process.env,
      );
      try {
        console.log(JSON.stringify(await o.listOpenCodeAccounts(control)));
      } finally {
        await account.stopOpenCodeAccountControl(control);
      }
    `,
        {
          PONTIVUS_ORDER_OPENCODE_BIN: pinnedOpenCodeBinary!,
        },
      );

      expect(output).toEqual([]);
    },
  );

  pinnedOpenCodeDriveTest(
    "runs exact OpenCode 2.4.4 through Order production admission with Drive deterministic simulation",
    () => {
      const root = tempDir("order-opencode-drive-production-");
      const source = join(root, "source");
      mkdirSync(source);
      mkdirSync(join(source, "nested"));
      writeFileSync(join(source, "AGENTS.md"), "# Root authority\n");
      writeFileSync(
        join(source, "nested", "AGENTS.md"),
        "# Nested authority\n",
      );
      for (const argv of [
        ["init", "-q"],
        ["add", "."],
        [
          "-c",
          "user.name=Order test",
          "-c",
          "user.email=test@example.invalid",
          "commit",
          "-qm",
          "baseline",
        ],
      ]) {
        const result = spawnSync("git", argv, {
          cwd: source,
          encoding: "utf8",
        });
        if (result.status !== 0)
          throw new Error(result.stderr || String(result.error));
      }
      const scenario = join(root, "scenario.json");
      writeFileSync(
        scenario,
        JSON.stringify({
          prompt: "Return canonical events " + crypto.randomUUID(),
          steps: [],
          forbiddenContext: [],
        }),
      );
      const child = spawnSync(
        "bun",
        ["tests/run-drive-scenario.ts", root, source, scenario],
        { encoding: "utf8" },
      );
      if (child.status !== 0)
        throw new Error(child.stderr || String(child.error));
      const output = JSON.parse(child.stdout.trim().split("\n").at(-1)!);
      expect(output.version).toBe("2.4.4");
      expect(output.model).toMatchObject({
        providerID: "simulation",
        id: "order-sim-model",
      });
      expect(output.permissions).toEqual(
        expect.arrayContaining([
          { action: "*", resource: "*", effect: "deny" },
          { action: "read", resource: "*", effect: "allow" },
        ]),
      );
      expect(output.accountId.length).toBeGreaterThan(0);
      expect(output.exchanges).toEqual([
        {
          kind: "normal",
          id: expect.any(String),
          index: 0,
          model: "order-sim-model",
        },
      ]);
      expect(output.events).toEqual([
        {
          tag: "AGENT_MESSAGE_FINAL",
          text: "drive-production-admission",
          evidence: [],
        },
      ]);
      expect(output.diagnostics).toEqual([
        expect.objectContaining({
          outcome: "SUCCEEDED",
          providerId: "simulation",
          modelId: "order-sim-model",
          failurePhase: null,
        }),
      ]);
    },
    190_000,
  );

  it("U2-P08-ACCOUNT-OWNERSHIP serializes login initiation and terminal operations", () => {
    const workspace = tempDir("order-account-ownership-");
    const state = tempDir("order-account-ownership-state-");
    const binary = createFakeOpenCode(workspace, {
      accountConnections: [
        {
          type: "credential",
          id: "cred_existing",
          label: "existing@example.com",
          method: "oauth",
        },
      ],
      oauthStatus: "pending",
    });

    const output = bunEval(
      `
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const accounts = await import("./src/daemon/opencode-account.ts");
      const db = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = rt.createCoordinatorRuntime(db, ${JSON.stringify(state)}, process.env, {
        version: 4, model: null, repositoryRoots: [], referenceRoots: [],
      });
      const rejection = async operation => {
        try { await operation; return null; }
        catch (error) { return String(error); }
      };
      try {
        const first = accounts.startSavedOpenCodeAccountLogin(runtime, { label: "new@example.com" });
        const competingStart = await rejection(accounts.startSavedOpenCodeAccountLogin(runtime, { label: "other@example.com" }));
        const competingRename = await rejection(accounts.renameSavedOpenCodeAccount(runtime, "cred_existing", { label: "renamed@example.com" }));
        const attempt = await first;
        const singleOwner = runtime.activeAccountControls.size === 1 && runtime.openCodeAccountLogin?.id === attempt.id;
        const poll = accounts.pollSavedOpenCodeAccountLogin(runtime, attempt.id);
        const competingCancel = await rejection(accounts.cancelSavedOpenCodeAccountLogin(runtime, attempt.id));
        const pending = await poll;
        await accounts.cancelSavedOpenCodeAccountLogin(runtime, attempt.id);
        const terminal = await accounts.pollSavedOpenCodeAccountLogin(runtime, attempt.id);
        const released = runtime.activeAccountControls.size === 0 && runtime.openCodeAccountLogin === null &&
          !runtime.openCodeAccountMutationActive && runtime.pendingAccountControlOperations === 0;
        const next = await accounts.startSavedOpenCodeAccountLogin(runtime, { label: "next@example.com" });
        const oldRefused = await rejection(accounts.pollSavedOpenCodeAccountLogin(runtime, attempt.id));
        const nextStillOwned = runtime.openCodeAccountLogin?.id === next.id && runtime.activeAccountControls.size === 1;
        await accounts.cancelSavedOpenCodeAccountLogin(runtime, next.id);
        const retained = await accounts.openCodeAccountState(runtime);
        console.log(JSON.stringify({
          competingStart, competingRename, competingCancel, singleOwner, pending: pending.status,
          terminal: terminal.status, terminalId: terminal.id === attempt.id, released, oldRefused,
          nextStillOwned, distinctAttempts: attempt.id !== next.id,
          finalControls: runtime.activeAccountControls.size,
          labels: retained.accounts.map(account => account.label),
        }));
      } finally {
        await accounts.stopSavedOpenCodeAccountControl(runtime);
        db.close();
      }
    `,
      providerEnvironment(binary),
    ) as Record<string, unknown>;

    expect(output.competingStart).toContain("ACCOUNT_MUTATION_ACTIVE");
    expect(output.competingRename).toContain("ACCOUNT_MUTATION_ACTIVE");
    expect(output.competingCancel).toContain("ACCOUNT_MUTATION_ACTIVE");
    expect(output.oldRefused).toContain("login attempt does not exist");
    expect(output).toMatchObject({
      singleOwner: true,
      pending: "PENDING",
      terminal: "CANCELLED",
      terminalId: true,
      released: true,
      nextStillOwned: true,
      distinctAttempts: true,
      finalControls: 0,
      labels: ["existing@example.com"],
    });
  });

  it("projects and mutates saved accounts only through safe integration state", () => {
    const workspace = tempDir("order-opencode-accounts-");
    const state = tempDir("order-opencode-accounts-state-");
    const binary = createFakeOpenCode(workspace, {
      accountConnections: [
        {
          type: "credential",
          id: "cred_beta",
          label: "beta@example.com",
          method: "oauth",
        },
        {
          type: "credential",
          id: "cred_key",
          label: "secret-bearing key",
          method: "key",
        },
        {
          type: "credential",
          id: "cred_alpha",
          label: "alpha@example.com",
          method: "oauth",
          status: {
            status: "needs_auth",
            message: "Reconnect account",
            url: "https://opencode.ai/console/reconnect",
          },
        },
        {
          type: "credential",
          id: "cred_gamma",
          label: "gamma@example.com",
          method: "oauth",
        },
      ],
      authorizationUrl: "https://opencode.ai/console/device",
      oauthStatus: "pending",
    });

    const output = bunEval(
      `
      const o = await import("./src/shell/opencode.ts");
      const account = await import("./src/shell/opencode-account.ts");
      const control = await account.startOpenCodeAccountControl(
        ${JSON.stringify(state)},
        process.env,
      );
      try {
        const initial = await o.listOpenCodeAccounts(control);
        await account.renameOpenCodeAccount(control, "cred_alpha", "alpha+renamed@example.com");
        await account.activateOpenCodeAccount(control, "cred_alpha");
        const after = await o.listOpenCodeAccounts(control);
        await account.removeOpenCodeAccount(control, "cred_gamma");
        const afterNonActiveRemoval = await o.listOpenCodeAccounts(control);
        await account.removeOpenCodeAccount(control, "cred_alpha");
        const afterActiveRemoval = await o.listOpenCodeAccounts(control);
        await account.removeOpenCodeAccount(control, "cred_beta");
        const afterFinalRemoval = await o.listOpenCodeAccounts(control);
        const login = await account.startOpenCodeAccountOAuth(control, "new@example.com");
        const pending = await account.pollOpenCodeAccountOAuth(control, login.providerAttemptId);
        await account.cancelOpenCodeAccountOAuth(control, login.providerAttemptId);
        console.log(JSON.stringify({
          initial,
          after,
          afterNonActiveRemoval,
          afterActiveRemoval,
          afterFinalRemoval,
          login,
          pending,
          exposedKeys: Object.keys(control).sort(),
        }));
      } finally {
        await account.stopOpenCodeAccountControl(control);
      }
    `,
      providerEnvironment(binary),
    ) as {
      initial: Array<{ active: boolean }>;
      after: Array<{ id: string; active: boolean }>;
      afterNonActiveRemoval: Array<{ id: string; active: boolean }>;
      afterActiveRemoval: Array<{ id: string; active: boolean }>;
      afterFinalRemoval: Array<{ id: string; active: boolean }>;
      login: {
        providerAttemptId: string;
        authorizationUrl: string;
        instructions: string;
        expiresAt: string;
      };
      pending: unknown;
      exposedKeys: string[];
    };

    expect(output.initial).toEqual([
      {
        id: "cred_beta",
        label: "beta@example.com",
        active: true,
        status: { status: "READY" },
      },
      {
        id: "cred_alpha",
        label: "alpha@example.com",
        active: false,
        status: {
          status: "NEEDS_AUTH",
          message: "Reconnect account",
          url: "https://opencode.ai/console/reconnect",
        },
      },
      {
        id: "cred_gamma",
        label: "gamma@example.com",
        active: false,
        status: { status: "READY" },
      },
    ]);
    expect(output.after).toEqual([
      {
        id: "cred_alpha",
        label: "alpha+renamed@example.com",
        active: true,
        status: {
          status: "NEEDS_AUTH",
          message: "Reconnect account",
          url: "https://opencode.ai/console/reconnect",
        },
      },
      {
        id: "cred_beta",
        label: "beta@example.com",
        active: false,
        status: { status: "READY" },
      },
      {
        id: "cred_gamma",
        label: "gamma@example.com",
        active: false,
        status: { status: "READY" },
      },
    ]);
    expect(output.login.providerAttemptId).toBe("attempt_device");
    expect(output.login.authorizationUrl).toBe(
      "https://opencode.ai/console/device",
    );
    expect(new Date(output.login.expiresAt).toISOString()).toBe(
      output.login.expiresAt,
    );
    expect(output.pending).toEqual({ status: "PENDING", message: null });
    expect(output.initial).toHaveLength(3);
    expect(output.after.filter((account) => account.active)).toHaveLength(1);
    expect(output.afterNonActiveRemoval.map((account) => account.id)).toEqual([
      "cred_alpha",
      "cred_beta",
    ]);
    expect(
      output.afterNonActiveRemoval.find((account) => account.active)?.id,
    ).toBe("cred_alpha");
    expect(output.afterActiveRemoval).toEqual([
      expect.objectContaining({ id: "cred_beta", active: true }),
    ]);
    expect(output.afterFinalRemoval).toEqual([]);
    expect(JSON.stringify(output.initial)).not.toContain("cred_key");
    expect(JSON.stringify(output.after)).not.toContain("cred_key");
    expect(output.exposedKeys).not.toContain("password");
  });

  it("grants external-directory access only to STAGE reference roots", () => {
    const output = bunEval(`
      const o = await import("./src/shell/opencode.ts");
      console.log(JSON.stringify({
        stage: o.openCodePermissionRules("STAGE", null, ["/home/test/reference"]),
        reviewer: o.openCodePermissionRules("REVIEWER", ${taskLiteral}, ["/home/test/reference"]),
        builder: o.openCodePermissionRules("BUILDER", ${taskLiteral}, ["/home/test/reference"]),
      }));
    `) as { stage: unknown[]; reviewer: unknown[]; builder: unknown[] };

    expect(output.stage).toContainEqual({
      action: "external_directory",
      resource: "/home/test/reference/*",
      effect: "allow",
    });
    expect(output.reviewer).not.toContainEqual(
      expect.objectContaining({ action: "external_directory" }),
    );
    expect(output.builder).not.toContainEqual(
      expect.objectContaining({ action: "external_directory" }),
    );
  });

  it("exercises the productive-turn contract through the fake OpenCode fixture", () => {
    const workspace = tempDir("order-opencode-server-");
    const state = tempDir("order-opencode-state-");
    writeFileSync(join(workspace, "AGENTS.md"), "# authority\n");
    const binary = createFakeOpenCode(workspace, {
      accountConnections: [
        {
          type: "credential",
          id: "cred_productive",
          label: "productive@example.com",
          method: "oauth",
        },
      ],
      skills: [
        {
          id: "review",
          name: "Review",
          path: "/trusted/review",
          content: "review",
        },
        {
          id: "write-doc",
          name: "Write doc",
          path: "/trusted/write",
          content: "write",
        },
      ],
      mcps: [
        { name: "docs/search", status: { status: "connected" } },
        { name: "safe-server", status: { status: "connected" } },
      ],
      outputs: ['[{"tag":"AGENT_MESSAGE_FINAL","text":"done","evidence":[]}]'],
    });

    const output = bunEval(
      `
      const o = await import("./src/shell/opencode.ts");
      const turn = await import("./src/shell/opencode-turn.ts");
      const admission = await o.admitProductiveOpenCode(
        ${JSON.stringify(state)},
        ${JSON.stringify(workspace)},
        { providerID: "opencode", id: "glm-5.3-flash-free" },
        process.env,
        "STAGE",
        null,
          [{
            authorityLayer: "P1",
            repositoryPath: "AGENTS.md",
            sha256: (await import("./src/shell/runtime.ts")).sha256(
              (await import("./src/shell/repository.ts")).readWorkingTreeFile(
                ${JSON.stringify(workspace)},
                "AGENTS.md",
              ),
            ),
          }],
        [],
      );
        const server = admission.server;
        try {
          const sessionID = admission.sessionId;
        const run = {
          id: "run_11111111-1111-4111-8111-111111111111",
          contextHash: "sha256:" + "a".repeat(64),
        };
        const eventId = "event_22222222-2222-4222-8222-222222222222";
        const promptId = turn.openCodePromptId(run, eventId);
        let diagnostics = null;
        let diagnosticStderr = null;
        const events = await turn.runOpenCodeTurn(
          server,
          sessionID,
          run,
          eventId,
          "STAGE",
          null,
          [],
          "Return the canonical event array.",
          null,
          (record, stderr) => {
            diagnostics = record;
            diagnosticStderr = stderr === null ? null : new TextDecoder().decode(stderr);
          },
        );
        const session = await server.client.session.get({ sessionID });
        console.log(JSON.stringify({
          promptId,
          events,
          diagnostics,
          diagnosticStderr,
          model: session.model,
          permissions: session.permissions,
          exposedKeys: Object.keys(server).sort(),
        }));
      } finally {
        await o.stopOpenCodeServer(server);
      }
    `,
      providerEnvironment(binary),
    ) as {
      promptId: string;
      events: unknown[];
      model: unknown;
      diagnostics: {
        providerId: string;
        modelId: string;
        providerSessionId: string;
        promptId: string;
        outcome: string;
        formatRepairAttempted: boolean;
        formatRepairSucceeded: boolean | null;
        failurePhase: string | null;
        exceptionMessage: string | null;
      };
      diagnosticStderr: string | null;
      permissions: unknown[];
      exposedKeys: string[];
    };

    expect(output.promptId).toMatch(/^msg_[0-9a-f]{64}$/);
    expect(output.events).toEqual([
      { tag: "AGENT_MESSAGE_FINAL", text: "done", evidence: [] },
    ]);
    expect(output.diagnostics).toMatchObject({
      providerId: "opencode",
      modelId: "glm-5.3-flash-free",
      promptId: output.promptId,
      outcome: "SUCCEEDED",
      formatRepairAttempted: false,
      formatRepairSucceeded: null,
      failurePhase: null,
      exceptionMessage: null,
    });
    expect(output.diagnosticStderr).toBeNull();
    expect(output.model).toEqual({
      providerID: "opencode",
      id: "glm-5.3-flash-free",
      variant: "default",
    });
    expect(output.permissions).toEqual([
      { action: "*", resource: "*", effect: "deny" },
      { action: "read", resource: "*", effect: "allow" },
      { action: "glob", resource: "*", effect: "allow" },
      { action: "grep", resource: "*", effect: "allow" },
      { action: "read", resource: ".git", effect: "deny" },
      { action: "read", resource: ".git/*", effect: "deny" },
      { action: "skill", resource: "review", effect: "allow" },
      { action: "skill", resource: "write-doc", effect: "allow" },
      { action: "docs_search_*", resource: "*", effect: "allow" },
      { action: "safe-server_*", resource: "*", effect: "allow" },
    ]);
    expect(output.exposedKeys).toEqual([
      "binding",
      "client",
      "diagnosticStderr",
      "model",
      "process",
      "startupDeadline",
      "workspace",
    ]);
  });

  it("U2-P06", () => {
    const workspace = tempDir("order-opencode-transport-fence-");
    const state = tempDir("order-opencode-transport-fence-state-");
    const promptRecordPath = join(workspace, "prompt-record.json");
    writeFileSync(join(workspace, "AGENTS.md"), "# authority\n");
    const binary = createFakeOpenCode(workspace, {
      promptRecordPath,
      accountConnections: [
        {
          type: "credential",
          id: "cred_transport",
          label: "transport@example.com",
          method: "oauth",
        },
      ],
    });

    const output = bunEval(
      `
      const o = await import("./src/shell/opencode.ts");
      const turn = await import("./src/shell/opencode-turn.ts");
      const runtime = await import("./src/shell/runtime.ts");
      const repository = await import("./src/shell/repository.ts");
      const admission = await o.admitProductiveOpenCode(
        ${JSON.stringify(state)},
        ${JSON.stringify(workspace)},
        { providerID: "opencode", id: "glm-5.3-flash-free" },
        process.env,
        "STAGE",
        null,
        [{ authorityLayer: "P1", repositoryPath: "AGENTS.md",
          sha256: runtime.sha256(repository.readWorkingTreeFile(${JSON.stringify(workspace)}, "AGENTS.md")) }],
        [],
      );
      let diagnostic = null;
      let failure = null;
      Object.assign(admission.server, { binding: null });
      try {
        await turn.runOpenCodeTurn(
          admission.server,
          admission.sessionId,
          { id: "run_11111111-1111-4111-8111-111111111111", contextHash: "sha256:" + "a".repeat(64) },
          "event_22222222-2222-4222-8222-222222222222",
          "STAGE",
          null,
          [],
          "Return the canonical event array.",
          null,
          value => { diagnostic = value; },
        );
      } catch (error) {
        failure = String(error);
      } finally {
        await o.stopOpenCodeServer(admission.server);
      }
      console.log(JSON.stringify({ diagnostic, failure }));
    `,
      providerEnvironment(binary),
    ) as {
      diagnostic: {
        outcome: string;
        failurePhase: string;
        formatRepairAttempted: boolean;
      } | null;
      failure: string | null;
    };

    expect(output.failure).toContain("matching admitted permissions");
    expect(output.diagnostic).toMatchObject({
      outcome: "FAILED",
      failurePhase: "ADMISSION",
      formatRepairAttempted: false,
    });
    expect(existsSync(promptRecordPath)).toBe(false);
  });

  it("U2-P06-TRANSPORT-FENCE", () => {
    const workspace = tempDir("order-opencode-prepared-retirement-");
    const state = tempDir("order-opencode-prepared-retirement-state-");
    const promptRecordPath = join(workspace, "prompt-record.json");
    writeFileSync(join(workspace, "AGENTS.md"), "# authority\n");
    const binary = createFakeOpenCode(workspace, {
      promptRecordPath,
      accountConnections: [
        {
          type: "credential",
          id: "cred_transport",
          label: "transport@example.com",
          method: "oauth",
        },
      ],
    });
    const output = bunEval(
      `
      const o = await import("./src/shell/opencode.ts");
      const turn = await import("./src/shell/opencode-turn.ts");
      const runtime = await import("./src/shell/runtime.ts");
      const repository = await import("./src/shell/repository.ts");
      const admission = await o.admitProductiveOpenCode(
        ${JSON.stringify(state)}, ${JSON.stringify(workspace)},
        { providerID: "opencode", id: "glm-5.3-flash-free" }, process.env, "STAGE", null,
        [{ authorityLayer: "P1", repositoryPath: "AGENTS.md",
          sha256: runtime.sha256(repository.readWorkingTreeFile(${JSON.stringify(workspace)}, "AGENTS.md")) }],
        [],
      );
      const fs = await import("node:fs");
      const noPrompt = () => !fs.existsSync(${JSON.stringify(promptRecordPath)});
      const run = { id: "run_11111111-1111-4111-8111-111111111111", contextHash: "sha256:" + "a".repeat(64) };
      const trigger = "event_22222222-2222-4222-8222-222222222222";
      const refuse = async capture => {
        try {
          await turn.runOpenCodeTurn(admission.server, admission.sessionId, run, trigger,
            "STAGE", null, [], "Return the canonical event array.", null, () => {}, undefined,
            capture, () => {});
          return null;
        } catch (error) { return String(error); }
      };
      const missingCapture = await refuse(undefined);
      const missingNoPrompt = noPrompt();
      const rejectedCapture = await refuse(async event => {
        if (event.phase === "PREPARED") throw new TypeError("PREPARED acknowledgment rejected");
      });
      const rejectedNoPrompt = noPrompt();
      let delayedNoPrompt = false;
      let owned = true;
      const cancellation = new AbortController();
      const captures = [];
      let diagnostic = null;
      let failure = null;
      try {
        await turn.runOpenCodeTurn(
          admission.server, admission.sessionId,
          { id: "run_11111111-1111-4111-8111-111111111111", contextHash: "sha256:" + "a".repeat(64) },
          "event_22222222-2222-4222-8222-222222222222", "STAGE", null, [],
          "Return the canonical event array.", null, value => { diagnostic = value; }, undefined,
          async event => {
            captures.push(event.phase);
            if (event.phase === "PREPARED") {
              await Bun.sleep(25);
              delayedNoPrompt = noPrompt();
              owned = false;
              cancellation.abort(new TypeError("owner retired during PREPARED"));
            }
          },
          () => { if (!owned) throw new TypeError("owner retired during PREPARED"); },
          cancellation.signal,
        );
      } catch (error) { failure = String(error); }
      finally { await o.stopOpenCodeServer(admission.server); }
      console.log(JSON.stringify({ captures, diagnostic, failure, missingCapture, missingNoPrompt,
        rejectedCapture, rejectedNoPrompt, delayedNoPrompt }));
    `,
      providerEnvironment(binary),
    ) as {
      captures: string[];
      missingCapture: string | null;
      missingNoPrompt: boolean;
      rejectedCapture: string | null;
      rejectedNoPrompt: boolean;
      delayedNoPrompt: boolean;
      diagnostic: {
        outcome: string;
        failurePhase: string;
        formatRepairAttempted: boolean;
      } | null;
      failure: string | null;
    };
    expect(output.missingCapture).toContain("STAGE requires durable PREPARED capture");
    expect(output.missingNoPrompt).toBe(true);
    expect(output.rejectedCapture).toContain("PREPARED acknowledgment rejected");
    expect(output.rejectedNoPrompt).toBe(true);
    expect(output.delayedNoPrompt).toBe(true);
    expect(output.captures).toEqual(["PREPARED"]);
    expect(output.failure).toContain("owner retired during PREPARED");
    // Owner retirement is an aborted cancellation, classified as INTERRUPTED.
    expect(output.diagnostic).toMatchObject({
      outcome: "INTERRUPTED",
      failurePhase: "ADMISSION",
      formatRepairAttempted: false,
    });
    expect(existsSync(promptRecordPath)).toBe(false);
  });

  it.each(["RESEND", "REPAIR"] as const)(
    "U2-P06-TRANSPORT-FENCE-%s",
    (boundary) => {
      const workspace = tempDir("order-opencode-late-retirement-");
      const state = tempDir("order-opencode-late-retirement-state-");
      const promptRecordPath = join(workspace, "prompt-record.json");
      writeFileSync(join(workspace, "AGENTS.md"), "# authority\n");
      const binary = createFakeOpenCode(workspace, {
        promptRecordPath,
        failFirstPrompt: boundary === "RESEND",
        outputs: ["not valid canonical JSON"],
        accountConnections: [
          {
            type: "credential",
            id: "cred_transport",
            label: "transport@example.com",
            method: "oauth",
          },
        ],
      });
      const output = bunEval(
        `
      const o = await import("./src/shell/opencode.ts");
      const turn = await import("./src/shell/opencode-turn.ts");
      const runtime = await import("./src/shell/runtime.ts");
      const repository = await import("./src/shell/repository.ts");
      const fs = await import("node:fs");
      const boundary = ${JSON.stringify(boundary)};
      const admittedModels = [];
      const promptRecordPath = ${JSON.stringify(promptRecordPath)};
      const admission = await o.admitProductiveOpenCode(
        ${JSON.stringify(state)}, ${JSON.stringify(workspace)},
        { providerID: "opencode", id: "glm-5.3-flash-free" }, process.env, "STAGE", null,
        [{ authorityLayer: "P1", repositoryPath: "AGENTS.md",
          sha256: runtime.sha256(repository.readWorkingTreeFile(${JSON.stringify(workspace)}, "AGENTS.md")) }],
        [],
      );
      let owned = true;
      const cancellation = new AbortController();
      const captures = [];
      let diagnostic = null;
      let failure = null;
      try {
        await turn.runOpenCodeTurn(
          admission.server, admission.sessionId,
          { id: "run_11111111-1111-4111-8111-111111111111", contextHash: "sha256:" + "a".repeat(64) },
          "event_22222222-2222-4222-8222-222222222222", "STAGE", null, [],
          "Return the canonical event array.", null, value => { diagnostic = value; }, undefined,
          async event => {
            captures.push(event.phase === "PREPARED" ? event.kind + ":" + event.phase : event.phase);
            if (event.phase === "PREPARED") admittedModels.push(event.admittedModel);
            if (boundary === "REPAIR" && event.phase === "PREPARED" && event.kind === "FORMAT_REPAIR") {
              await Promise.resolve();
              owned = false;
              cancellation.abort(new TypeError("owner retired at " + boundary));
            }
          },
          () => {
            if (boundary === "RESEND" && fs.existsSync(promptRecordPath)) {
              owned = false;
              cancellation.abort(new TypeError("owner retired at " + boundary));
            }
            if (!owned) throw new TypeError("owner retired at " + boundary);
          },
          cancellation.signal,
        );
      } catch (error) { failure = String(error); }
      finally { await o.stopOpenCodeServer(admission.server); }
      console.log(JSON.stringify({ captures, admittedModels, diagnostic, failure }));
    `,
        providerEnvironment(binary),
      ) as {
        captures: string[];
        admittedModels: { providerID: string; id: string }[];
        diagnostic: {
          outcome: string;
          failurePhase: string;
          formatRepairAttempted: boolean;
        } | null;
        failure: string | null;
      };
      expect(output.failure).toContain("owner retired at " + boundary);
      expect(output.admittedModels).toEqual(
        Array.from({ length: boundary === "REPAIR" ? 2 : 1 }, () => ({
          providerID: "opencode",
          id: "glm-5.3-flash-free",
        })),
      );
      expect(output.captures).toEqual(
        boundary === "RESEND"
          ? ["PRODUCTIVE:PREPARED", "UNCONFIRMED"]
          : ["PRODUCTIVE:PREPARED", "CONFIRMED", "FORMAT_REPAIR:PREPARED"],
      );
      // An owner-retirement fence is an aborted cancellation, which the
      // canonical ProviderTurnOutcome classifies as INTERRUPTED; the phase and
      // capture boundaries still prove the exact transport retirement point.
      expect(output.diagnostic).toMatchObject({
        outcome: "INTERRUPTED",
        failurePhase: boundary === "RESEND" ? "ADMISSION" : "FORMAT_REPAIR",
        formatRepairAttempted: boundary === "REPAIR",
      });
      expect(JSON.parse(readFileSync(promptRecordPath, "utf8")).count).toBe(1);
    },
  );

  it("uses exactly one deny-all format repair and restores productive permissions", () => {
    const workspace = tempDir("order-opencode-repair-");
    const state = tempDir("order-opencode-repair-state-");
    writeFileSync(join(workspace, "AGENTS.md"), "# authority\n");
    const binary = createFakeOpenCode(workspace, {
      accountConnections: [
        {
          type: "credential",
          id: "cred_productive",
          label: "productive@example.com",
          method: "oauth",
        },
      ],
      skills: [
        {
          id: "repair-skill",
          name: "Repair skill",
          path: "/trusted/repair",
          content: "repair",
        },
      ],
      mcps: [{ name: "repair/server", status: { status: "connected" } }],
      outputs: [
        '[{"tag":"ARTIFACT_PROPOSAL_CREATED","targetPath":"docs/r1.md","baseSha256":null,"role":"R1","authorityLayer":"P1","unifiedDiff":"--- /dev/null\\n+++ b/docs/r1.md\\n@@ -0,0 +1 @@\\n+# R1","rationale":"Create R1"}]',
        '[{"tag":"ARTIFACT_PROPOSAL_CREATED","targetPath":"docs/r1.md","baseSha256":null,"role":"R1","authorityLayer":"P1","unifiedDiff":"--- /dev/null\\n+++ b/docs/r1.md\\n@@ -0,0 +1 @@\\n+# R1\\n","rationale":"Create R1"}]',
      ],
    });

    const output = bunEval(
      `
      const o = await import("./src/shell/opencode.ts");
      const turn = await import("./src/shell/opencode-turn.ts");
      const admission = await o.admitProductiveOpenCode(
        ${JSON.stringify(state)},
        ${JSON.stringify(workspace)},
        { providerID: "opencode", id: "glm-5.3-flash-free" },
        process.env,
        "STAGE",
        null,
          [{
            authorityLayer: "P1",
            repositoryPath: "AGENTS.md",
            sha256: (await import("./src/shell/runtime.ts")).sha256(
              (await import("./src/shell/repository.ts")).readWorkingTreeFile(
                ${JSON.stringify(workspace)},
                "AGENTS.md",
              ),
            ),
          }],
        [],
      );
        const server = admission.server;
        try {
          const sessionID = admission.sessionId;
        const run = {
          id: "run_11111111-1111-4111-8111-111111111111",
          contextHash: "sha256:" + "a".repeat(64),
        };
        let diagnostics = null;
        const events = await turn.runOpenCodeTurn(
          server,
          sessionID,
          run,
          "event_22222222-2222-4222-8222-222222222222",
          "STAGE",
          null,
          [],
          "Return events.",
          null,
          (record) => {
            diagnostics = record;
          },
        );
        const session = await server.client.session.get({ sessionID });
        const context = await server.client.session.context({ sessionID });
        console.log(JSON.stringify({
          events,
          diagnostics,
          permissions: session.permissions,
          userPrompts: context.filter((message) => message.type === "user").length,
        }));
      } finally {
        await o.stopOpenCodeServer(server);
      }
    `,
      providerEnvironment(binary),
    ) as {
      events: unknown[];
      diagnostics: {
        outcome: string;
        formatRepairAttempted: boolean;
        formatRepairSucceeded: boolean | null;
        failurePhase: string | null;
      };
      permissions: unknown[];
      userPrompts: number;
    };

    expect(output.events).toEqual([
      {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: "docs/r1.md",
        baseSha256: null,
        role: "R1",
        authorityLayer: "P1",
        unifiedDiff: "--- /dev/null\n+++ b/docs/r1.md\n@@ -0,0 +1 @@\n+# R1\n",
        rationale: "Create R1",
      },
    ]);
    expect(output.diagnostics).toMatchObject({
      outcome: "SUCCEEDED",
      formatRepairAttempted: true,
      formatRepairSucceeded: true,
      failurePhase: null,
    });
    expect(output.permissions).toEqual([
      { action: "*", resource: "*", effect: "deny" },
      { action: "read", resource: "*", effect: "allow" },
      { action: "glob", resource: "*", effect: "allow" },
      { action: "grep", resource: "*", effect: "allow" },
      { action: "read", resource: ".git", effect: "deny" },
      { action: "read", resource: ".git/*", effect: "deny" },
      { action: "skill", resource: "repair-skill", effect: "allow" },
      { action: "repair_server_*", resource: "*", effect: "allow" },
    ]);
    expect(output.userPrompts).toBe(2);
  });

  it("redacts and bounds provider stderr while recording invalid-output diagnostics", () => {
    const workspace = tempDir("order-opencode-diagnostics-");
    const state = tempDir("order-opencode-diagnostics-state-");
    writeFileSync(join(workspace, "AGENTS.md"), "# authority\n");
    const longTail = "x".repeat(30_000);
    const binary = createFakeOpenCode(workspace, {
      accountConnections: [
        {
          type: "credential",
          id: "cred_productive",
          label: "productive@example.com",
          method: "oauth",
        },
      ],
      outputs: ["not-json", "still-not-json"],
      stderr: ["provider emitted must-not-leak", longTail],
    });

    const output = bunEval(
      `
      const o = await import("./src/shell/opencode.ts");
      const turn = await import("./src/shell/opencode-turn.ts");
      const admission = await o.admitProductiveOpenCode(
        ${JSON.stringify(state)},
        ${JSON.stringify(workspace)},
        { providerID: "opencode", id: "glm-5.3-flash-free" },
        process.env,
        "STAGE",
        null,
          [{
            authorityLayer: "P1",
            repositoryPath: "AGENTS.md",
            sha256: (await import("./src/shell/runtime.ts")).sha256(
              (await import("./src/shell/repository.ts")).readWorkingTreeFile(
                ${JSON.stringify(workspace)},
                "AGENTS.md",
              ),
            ),
          }],
        [],
      );
        const server = admission.server;
        try {
          const sessionID = admission.sessionId;
        const run = {
          id: "run_11111111-1111-4111-8111-111111111111",
          contextHash: "sha256:" + "a".repeat(64),
        };
        let diagnostics = null;
        let stderrText = null;
        let failure = null;
        try {
          await turn.runOpenCodeTurn(
            server,
            sessionID,
            run,
            "event_22222222-2222-4222-8222-222222222222",
            "STAGE",
            null,
            [],
            "Return events.",
            null,
            (record, stderr) => {
              diagnostics = record;
              stderrText = stderr === null ? null : new TextDecoder().decode(stderr);
            },
          );
        } catch (error) {
          failure = error instanceof Error ? error.message : String(error);
        }
        console.log(JSON.stringify({ diagnostics, stderrText, failure }));
      } finally {
        await o.stopOpenCodeServer(server);
      }
    `,
      providerEnvironment(binary),
    ) as {
      diagnostics: {
        outcome: string;
        formatRepairAttempted: boolean;
        formatRepairSucceeded: boolean | null;
        failurePhase: string | null;
        exceptionMessage: string | null;
      };
      stderrText: string | null;
      failure: string | null;
    };

    expect(output.diagnostics).toMatchObject({
      outcome: "INVALID_OUTPUT",
      formatRepairAttempted: true,
      formatRepairSucceeded: false,
      failurePhase: "FORMAT_REPAIR",
    });
    expect(output.stderrText).toContain("[REDACTED SECRET LINE]");
    expect(output.stderrText).not.toContain("must-not-leak");
    expect(
      new TextEncoder().encode(output.stderrText ?? "").byteLength,
    ).toBeLessThan(17_000);
    expect(output.failure).not.toContain("must-not-leak");
  });

  it("preserves structured provider code and retry facts in the canonical failure evidence", () => {
    const workspace = tempDir("order-opencode-provider-quota-");
    const state = tempDir("order-opencode-provider-quota-state-");
    writeFileSync(join(workspace, "AGENTS.md"), "# authority\n");
    const binary = createFakeOpenCode(workspace, {
      failFirstPrompt: {
        body: {
          message: "provider account limit reached",
          code: "provider.free-limit",
          data: { quota: "0/10", retryAfter: 60 },
        },
        status: 502,
      },
      accountConnections: [{
        type: "credential",
        id: "cred_productive",
        label: "productive@example.com",
        method: "oauth",
      }],
    });
    const output = bunEval(
      `
      const o = await import("./src/shell/opencode.ts");
      const turn = await import("./src/shell/opencode-turn.ts");
      const runtime = await import("./src/shell/runtime.ts");
      const repository = await import("./src/shell/repository.ts");
      const admission = await o.admitProductiveOpenCode(
        ${JSON.stringify(state)}, ${JSON.stringify(workspace)},
        { providerID: "opencode", id: "glm-5.3-flash-free" }, process.env, "STAGE", null,
        [{ authorityLayer: "P1", repositoryPath: "AGENTS.md",
          sha256: runtime.sha256(repository.readWorkingTreeFile(${JSON.stringify(workspace)}, "AGENTS.md")) }],
        [],
      );
      let diagnostics = null;
      let failure = null;
      try {
        await turn.runOpenCodeTurn(
          admission.server, admission.sessionId,
          { id: "run_11111111-1111-4111-8111-111111111111", contextHash: "sha256:" + "a".repeat(64) },
          "event_22222222-2222-4222-8222-222222222222", "STAGE", null, [],
          "Return the canonical event array.", null,
          record => { diagnostics = record; },
        );
      } catch (error) { failure = error instanceof Error ? error.message : String(error); }
      await o.stopOpenCodeServer(admission.server);
      console.log(JSON.stringify({ diagnostics, failure }));
    `,
      providerEnvironment(binary),
    ) as {
      diagnostics: { exceptionMessage: string | null };
      failure: string | null;
    };
    // The canonical ProviderDiagnosticRecord carries bounded code/status/retry
    // facts only; retryAfter is normalized to `retry`. Quota is no longer part
    // of the canonical failure evidence under the current diagnostic contract.
    expect(output.diagnostics.exceptionMessage).toContain("provider.free-limit");
    expect(output.diagnostics.exceptionMessage).toContain("retry=60");
    expect(output.failure).toContain("provider.free-limit");
  });

  const terminalProviderFailure = (attributable: boolean) => {
    const workspace = tempDir("order-opencode-terminal-provider-failure-");
    const state = tempDir("order-opencode-terminal-provider-failure-state-");
    const promptRecordPath = join(workspace, "prompt-record.json");
    writeFileSync(join(workspace, "AGENTS.md"), "# authority\n");
    const binary = createFakeOpenCode(workspace, {
      promptRecordPath,
      previousAssistantError: {
        message: "previous prompt must not be attributed",
        code: "previous.code",
        status: 500,
      },
      terminalFailure: {
        prompt: 2,
        foreignAssistantError: {
          message: "foreign prompt must not be attributed",
          code: "foreign.code",
          status: 500,
        },
        ...(attributable ? { assistantError: {
          message: "provider account limit reached",
          code: "provider.free-limit",
          status: 429,
          data: {
            quota: "0/10",
            retryAfter: 60,
            secret: "must-not-leak",
          },
        } } : {}),
      },
      accountConnections: [{
        type: "credential",
        id: "cred_terminal_failure",
        label: "productive@example.com",
        method: "oauth",
      }],
    });
    const output = bunEval(
      `
      const o = await import("./src/shell/opencode.ts");
      const turn = await import("./src/shell/opencode-turn.ts");
      const runtime = await import("./src/shell/runtime.ts");
      const repository = await import("./src/shell/repository.ts");
      const admission = await o.admitProductiveOpenCode(
        ${JSON.stringify(state)}, ${JSON.stringify(workspace)},
        { providerID: "opencode", id: "glm-5.3-flash-free" }, process.env, "STAGE", null,
        [{ authorityLayer: "P1", repositoryPath: "AGENTS.md",
          sha256: runtime.sha256(repository.readWorkingTreeFile(${JSON.stringify(workspace)}, "AGENTS.md")) }],
        [],
      );
      const diagnostics = [];
      let first = null;
      let failure = null;
      try {
        first = await turn.runOpenCodeTurn(
          admission.server, admission.sessionId,
          { id: "run_11111111-1111-4111-8111-111111111111", contextHash: "sha256:" + "a".repeat(64) },
          "event_22222222-2222-4222-8222-222222222222", "STAGE", null, [],
          "Return the canonical event array.", null,
          record => { diagnostics.push(record); },
        );
        await turn.runOpenCodeTurn(
          admission.server, admission.sessionId,
          { id: "run_33333333-3333-4333-8333-333333333333", contextHash: "sha256:" + "b".repeat(64) },
          "event_44444444-4444-4444-8444-444444444444", "STAGE", null, [],
          "Return the second canonical event array.", null,
          record => { diagnostics.push(record); },
        );
      } catch (error) { failure = error instanceof Error ? error.message : String(error); }
      await o.stopOpenCodeServer(admission.server);
      console.log(JSON.stringify({ first, failure, diagnostics }));
    `,
      providerEnvironment(binary),
    ) as {
      first: unknown[] | null;
      failure: string | null;
      diagnostics: Array<{
        outcome: string;
        formatRepairAttempted: boolean;
        failurePhase: string | null;
        exceptionMessage: string | null;
      }>;
    };
    const promptRecord = JSON.parse(readFileSync(promptRecordPath, "utf8")) as {
      count: number;
    };

    expect(output.first).toEqual([{
      tag: "AGENT_MESSAGE_FINAL",
      text: "ok",
      evidence: [],
    }]);
    expect(output.failure).toBe(attributable
      ? "provider account limit reached [code=provider.free-limit, status=429, retry=60]"
      : "OpenCode productive turn ended with outcome failed");
    if (attributable) {
      // The discriminating cause is the exact supplied code/status/retry facts,
      // not neighbouring prompt attribution or unprojected diagnostic data.
      expect(output.failure).toContain("code=provider.free-limit");
      expect(output.failure).toContain("status=429");
      expect(output.failure).toContain("retry=60");
      expect(output.failure).not.toContain("quota");
      expect(output.failure).not.toContain("retryAfter");
    } else {
      expect(output.failure).not.toContain("provider.free-limit");
      expect(output.failure).not.toContain("status=429");
    }
    expect(output.failure).not.toContain("previous prompt");
    expect(output.failure).not.toContain("foreign prompt");
    expect(output.failure).not.toContain("must-not-leak");
    expect(output.diagnostics).toHaveLength(2);
    expect(output.diagnostics[1]).toMatchObject({
      outcome: "FAILED",
      formatRepairAttempted: false,
      failurePhase: "PROVIDER",
      exceptionMessage: output.failure,
    });
    expect(promptRecord.count).toBe(2);
  };

  it("EV-T01 uses the same evidence offer for productive and format-repair contracts", () => {
    const output = bunEval(`
      const o=await import("./src/shell/opencode.ts");
      const turn=await import("./src/shell/opencode-turn.ts");
      const ref={relativePath:"validation/test.txt",sha256:"sha256:"+"a".repeat(64),mediaType:"text/plain"};
      const findingId="review_00000000-0000-4000-8000-000000000001";
      const readSchema=text=>JSON.parse(text.split("Canonical role-specific RunEventPayload JSON Schema: ")[1]);
      const results=[];
      for(const role of ["STAGE","REVIEWER"]) for(const offered of [[],[ref]]) {
        const context={admittedEvidenceRefs:offered,...(role==="REVIEWER"?{qaFindingIds:[findingId]}:{})};
        const projection=turn.providerOutputProjectionForRole(role,context);
        const payload=(refs)=>role==="STAGE"?{tag:"AGENT_MESSAGE_FINAL",text:"src/target.ts:1",evidence:refs}:
          {tag:"REVIEW_PASSED",minimumChange:"MINIMUM_SUFFICIENT",minimumChangeSummary:null,evidence:[],
            qaAssessments:[{findingId,verdict:"SATISFIED",rationale:"inspect",evidence:refs}]};
        const accepts=(value)=>{try{projection.parseEvent(value);return true;}catch{return false;}};
        const foreign=payload([{...ref,relativePath:"src/target.ts"}]);
        const productive=readSchema(turn.productiveRequestText(projection,"Research"));
        const repair=readSchema(turn.formatRepairPrompt(projection));
        results.push({role,offered:offered.length,same:JSON.stringify(productive)===JSON.stringify(repair),
          admitted:accepts(payload(offered)),empty:accepts(payload([])),exact:accepts(payload([ref]))===Boolean(offered.length),
          refused:[foreign,payload([{...ref,relativePath:"validation/foreign.txt"}]),payload([{...ref,sha256:"sha256:"+"b".repeat(64)}])].every(value=>!accepts(value)),
          historical:projection.canonicalParseEvent(foreign).tag===foreign.tag});
      }
      console.log(JSON.stringify(results));
    `);
    expect(output).toEqual(["STAGE","REVIEWER"].flatMap(role=>[0,1].map(offered=>({
      role,offered,same:true,admitted:true,empty:true,exact:true,refused:true,historical:true,
    }))));
  });

  it("U2-DEC06-PROPOSAL-PRODUCTIVE-REPAIR-STAGE", () => {
    const output = bunEval(
      `
      const o = await import("./src/shell/opencode.ts");
      const turn = await import("./src/shell/opencode-turn.ts");
      const tuple = {
        role: "GOVERNANCE", authorityLayer: "P2",
        targetPath: "docs/product.md", baseSha256: null,
      };
      const projection = turn.providerOutputProjectionForRole("STAGE", {
        admittedProposalTuples: [tuple],
      });
      const legacy = turn.providerOutputProjectionForRole("STAGE");
      const proposal = {
        tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: "docs/product.md",
        baseSha256: null, role: "GOVERNANCE", authorityLayer: "P2",
        unifiedDiff: "--- a/docs/product.md\\n+++ b/docs/product.md\\n@@ -1 +1 @@\\n-old\\n+new\\n",
        rationale: "correlated proposal",
      };
      const refuse = (value) => {
        try { projection.parseEvent(value); return null; }
        catch (error) { return error instanceof Error ? error.message.slice(0, 90) : String(error); }
      };
      const wrongLayer = { ...proposal, authorityLayer: "P4" };
      const malformed = { ...proposal, tag: "NOT_A_CANONICAL_TAG" };
      const canonicalAccepts = (value) => {
        try { return projection.canonicalParseEvent(value).tag; }
        catch (error) { return null; }
      };
      console.log(JSON.stringify({
        role: projection.role,
        tuples: projection.context.admittedProposalTuples?.length ?? null,
        legacyTuples: legacy.context.admittedProposalTuples === undefined,
        schemaCorrelated: projection.schemaText.includes("docs/product.md") &&
          projection.schemaText.includes("GOVERNANCE"),
        admitted: projection.parseEvent(proposal).tag === "ARTIFACT_PROPOSAL_CREATED",
        wrongLayer: refuse(wrongLayer),
        wrongPath: refuse({ ...proposal, targetPath: "docs/requirements.md" }),
        wrongBase: refuse({ ...proposal, baseSha256: "sha256:" + "a".repeat(64) }),
        // Role-agnostic canonical parse admits the valid-shaped wrong tuple;
        // only the contextual parse refuses it, as a distinct admission refusal.
        canonicalAcceptsWrongLayer: canonicalAccepts(wrongLayer),
        canonicalRefusesMalformed: canonicalAccepts(malformed) === null,
        tagAdmitted: projection.tags.includes("ARTIFACT_PROPOSAL_CREATED"),
        repairUsesContext: turn.providerOutputProjectionForRole("STAGE", {
          admittedProposalTuples: [tuple],
        }).schemaText === projection.schemaText,
      }));
    `,
    ) as {
      role: string;
      tuples: number | null;
      legacyTuples: boolean;
      schemaCorrelated: boolean;
      admitted: boolean;
      wrongLayer: string | null;
      wrongPath: string | null;
      wrongBase: string | null;
      canonicalAcceptsWrongLayer: string | null;
      canonicalRefusesMalformed: boolean;
      tagAdmitted: boolean;
      repairUsesContext: boolean;
    };
    expect(output.role).toBe("STAGE");
    expect(output.tuples).toBe(1);
    expect(output.legacyTuples).toBe(true);
    expect(output.schemaCorrelated).toBe(true);
    expect(output.admitted).toBe(true);
    expect(output.wrongLayer).not.toBeNull();
    expect(output.wrongPath).not.toBeNull();
    expect(output.wrongBase).not.toBeNull();
    expect(output.canonicalAcceptsWrongLayer).toBe("ARTIFACT_PROPOSAL_CREATED");
    expect(output.canonicalRefusesMalformed).toBe(true);
    expect(output.tagAdmitted).toBe(true);
    expect(output.repairUsesContext).toBe(true);
  });

  it("U2-DEC06-PROPOSAL-PRODUCTIVE-REPAIR-EXECUTION", () => {
    const output = bunEval(
      `
      const o = await import("./src/shell/opencode.ts");
      const turn = await import("./src/shell/opencode-turn.ts");
      const finding = "review_11111111-1111-4111-8111-111111111111";
      const reviewer = turn.providerOutputProjectionForRole("REVIEWER", {
        qaFindingIds: [finding],
      });
      const ordinaryReviewer = turn.providerOutputProjectionForRole("REVIEWER");
      const builder = turn.providerOutputProjectionForRole("BUILDER", {
        admittedGateIds: ["test"],
      });
      const checkpoint = { tag: "GATE_CHECKPOINT_REQUESTED", gateId: "test" };
      const unsignedCheckpoint = { ...checkpoint, gateId: "architecture" };
      const admit = (projection, value) => {
        try { projection.parseEvent(value); return true; }
        catch { return false; }
      };
      const ordinaryVerdict = {
        tag: "REVIEW_PASSED", evidence: [],
        minimumChange: "MINIMUM_SUFFICIENT", minimumChangeSummary: null,
      };
      const qaVerdict = {
        ...ordinaryVerdict,
        qaAssessments: [{ findingId: finding, verdict: "SATISFIED",
          rationale: "checked", evidence: [] }],
      };
      const accept = (value, projection) => {
        try { projection.parseEvent(value); return true; }
        catch { return false; }
      };
      console.log(JSON.stringify({
        builderTags: turn.providerOutputProjectionForRole("BUILDER").tags,
        reviewerTags: reviewer.tags,
        remediatedTags: turn.providerOutputProjectionForRole("REMEDIATOR").tags,
        exactFinding: accept(qaVerdict, reviewer),
        missingFinding: accept({ ...qaVerdict, qaAssessments: [] }, reviewer),
        foreignFinding: accept({ ...qaVerdict, qaAssessments: [{
          ...qaVerdict.qaAssessments[0],
          findingId: "review_22222222-2222-4222-8222-222222222222",
        }] }, reviewer),
        submitNotProviderOutput: !reviewer.tags.includes("SUBMIT"),
        schemaConstrained: reviewer.schemaText.includes(finding),
        gateByteConstrained: builder.schemaText.includes('"const":"test"') &&
          builder.schemaText.includes("GATE_CHECKPOINT_REQUESTED"),
        signedGateAdmitted: admit(builder, checkpoint),
        unsignedGateRefused: admit(builder, unsignedCheckpoint),
        ordinaryVerdictAdmitted: admit(ordinaryReviewer, ordinaryVerdict),
        qaForbiddenOrdinary: admit(ordinaryReviewer, qaVerdict),
        qaAdmittedLinked: admit(reviewer, qaVerdict),
      }));
    `,
    ) as {
      builderTags: string[];
      reviewerTags: string[];
      remediatedTags: string[];
      exactFinding: boolean;
      missingFinding: boolean;
      foreignFinding: boolean;
      submitNotProviderOutput: boolean;
      schemaConstrained: boolean;
      gateByteConstrained: boolean;
      signedGateAdmitted: boolean;
      unsignedGateRefused: boolean;
      ordinaryVerdictAdmitted: boolean;
      qaForbiddenOrdinary: boolean;
      qaAdmittedLinked: boolean;
    };
    expect(output.builderTags).toContain("GATE_CHECKPOINT_REQUESTED");
    expect(output.reviewerTags).toContain("REVIEW_PASSED");
    expect(output.reviewerTags).not.toContain("GATE_CHECKPOINT_REQUESTED");
    expect(output.remediatedTags).not.toContain("GATE_CHECKPOINT_REQUESTED");
    expect(output.exactFinding).toBe(true);
    expect(output.missingFinding).toBe(false);
    expect(output.foreignFinding).toBe(false);
    expect(output.submitNotProviderOutput).toBe(true);
    expect(output.schemaConstrained).toBe(true);
    // Signed task.gateIds and the ordinary-vs-linked QA split are in the
    // actual rendered/parsed request schema bytes, not prompt prose alone.
    expect(output.gateByteConstrained).toBe(true);
    expect(output.signedGateAdmitted).toBe(true);
    expect(output.unsignedGateRefused).toBe(false);
    expect(output.ordinaryVerdictAdmitted).toBe(true);
    expect(output.qaForbiddenOrdinary).toBe(false);
    expect(output.qaAdmittedLinked).toBe(true);
  });

  it("U2-P10-PROVIDER-FAILURE-DETAIL", () => {
    terminalProviderFailure(true);
    terminalProviderFailure(false);
    const detail = bunEval(
      `
      const o = await import("./src/shell/opencode.ts");
      const turn = await import("./src/shell/opencode-turn.ts");
      const base = { promptId: "p", providerSessionId: "s" };
      console.log(JSON.stringify({
        exact: turn.providerFailureDetailText({ ...base, message: "account limit",
          code: "provider.free-limit", status: "429", retry: "60" }),
        generic: turn.providerFailureDetailText({ ...base, message: "",
          code: null, status: null, retry: null }),
        messageOnly: turn.providerFailureDetailText({ ...base, message: "turn failed",
          code: null, status: null, retry: null }),
      }));
    `,
    ) as { exact: string; generic: string; messageOnly: string };
    expect(detail.exact).toBe(
      "account limit [code=provider.free-limit, status=429, retry=60]",
    );
    expect(detail.generic).toBe("OpenCode provider turn failed without a supplied diagnostic");
    expect(detail.messageOnly).toBe("turn failed");
  });

  it("executes guided login without preselecting a provider", () => {
    const workspace = tempDir("order-opencode-guided-login-");
    const state = tempDir("order-opencode-guided-login-state-");
    const record = join(workspace, "guided-login-record.json");
    const binary = createFakeOpenCode(workspace, { loginRecordPath: record });

    const output = bunEval(
      `
      const account = await import("./src/shell/opencode-account.ts");
      const result = await account.loginOpenCodeProviderInteractive(
        ${JSON.stringify(state)},
        process.env,
      );
      console.log(JSON.stringify({ result, record: JSON.parse(await Bun.file(${JSON.stringify(record)}).text()) }));
    `,
      providerEnvironment(binary),
    ) as {
      result: { exitCode: number };
      record: { argv: string[]; cwd: string; OPENCODE_DB: string };
    };

    expect(output.result.exitCode).toBe(0);
    expect(output.record.argv).toEqual(["--standalone", "auth", "login"]);
    expect(output.record.cwd).toBe(join(state, "opencode", "account-control"));
    expect(output.record.OPENCODE_DB).toBe(
      join(state, "opencode", "opencode.db"),
    );
  });

  it("completes guided setup and reuses a valid persisted configuration", () => {
    const workspace = tempDir("order-setup-workspace-");
    const state = tempDir("order-setup-state-");
    writeFileSync(join(workspace, "AGENTS.md"), "# fixture authority\n");
    writeFileSync(
      join(workspace, "pontivus-order.toml"),
      `version = 1
projectId = "setup-fixture"

[authority]
p1 = ["AGENTS.md"]
p2 = []
p3 = []
p4 = []
p5 = []
p6 = []

[refs]

[governance.fitness]
GW-P1-FCIS = ["architecture"]

[concerns.core]
authority = ["AGENTS.md"]
paths = ["src/**"]
gates = ["architecture"]

[verification.architecture]
argv = ["bash", "-c", "true"]
cwd = "."
timeoutSeconds = 30
inheritEnv = ["PATH"]
materialRefs = ["AGENTS.md"]
`,
    );
    spawnSync("git", ["init", "-q"], { cwd: workspace });
    spawnSync("git", ["config", "user.name", "Order Test"], { cwd: workspace });
    spawnSync("git", ["config", "user.email", "order@example.invalid"], {
      cwd: workspace,
    });
    spawnSync("git", ["add", "."], { cwd: workspace });
    spawnSync("git", ["commit", "-qm", "fixture"], { cwd: workspace });
    const binary = createFakeOpenCode(workspace, {
      models: [
        { providerID: "opencode", id: "glm-5.3-flash-free", enabled: true },
      ],
      accountConnections: [
        {
          type: "credential",
          id: "cred_setup",
          label: "Setup account",
          method: "oauth",
        },
      ],
    });

    const output = bunEval(
      `
      const cli = await import("./src/cli.ts");
      const cfg = await import("./src/shell/config.ts");
      const setup = await import("./src/shell/setup.ts");
      const env = {
        ...process.env,
        HOME: ${JSON.stringify(workspace)},
        PONTIVUS_ORDER_STATE_ROOT: ${JSON.stringify(state)},
        PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)},
      };
      const answers = ["1", ${JSON.stringify(workspace)}, "", ""];
      const stdout = [];
      const first = await cli.runCli(
        ["setup"],
        env,
        (value) => stdout.push(value),
        () => {},
        async () => answers.shift() ?? "",
      );
      const config = cfg.readOrderConfig(${JSON.stringify(state)});
      const second = await cli.runCli(
        ["setup"],
        env,
        (value) => stdout.push(value),
        () => {},
        async () => { throw new Error("valid setup must not prompt"); },
      );
      const repository = await import("./src/shell/documentation-git.ts");
      const root = ${JSON.stringify(workspace)};
      const git = (...args) => {
        const result = Bun.spawnSync(["git", "-C", root, "config", "--local", ...args]);
        if (result.exitCode !== 0) throw new Error("fixture Git config mutation failed");
      };
      git("--unset-all", "user.email");
      const repairPrompts = [];
      const repairAnswers = ["repaired@example.invalid", "yes"];
      const repaired = await cli.runCli(
        ["setup"], env, (value) => stdout.push(value), () => {},
        async (prompt) => { repairPrompts.push(prompt); return repairAnswers.shift() ?? ""; },
      );
      const repairedIdentity = await repository.repositoryLocalIdentity(root);
      git("--unset-all", "user.name");
      git("--unset-all", "user.email");
      const cancelAnswers = ["Cancelled Name", "cancelled@example.invalid", "no"];
      const cancelled = await cli.runCli(
        ["setup"], env, (value) => stdout.push(value), () => {},
        async () => cancelAnswers.shift() ?? "",
      );
      const cancelledIdentity = await repository.repositoryLocalIdentity(root);
      const bothAnswers = ["Restored Name", "restored@example.invalid", "yes"];
      const bothRepaired = await cli.runCli(
        ["setup"], env, (value) => stdout.push(value), () => {},
        async () => bothAnswers.shift() ?? "",
      );
      const bothIdentity = await repository.repositoryLocalIdentity(root);
      git("--add", "user.name", "Duplicate Name");
      const ambiguousBefore = await repository.repositoryLocalIdentity(root);
      let ambiguousError = "";
      try {
        await cli.runCli(["setup"], env, (value) => stdout.push(value), () => {},
          async () => { throw new Error("ambiguous identity must not prompt for replacement"); });
      } catch (error) { ambiguousError = String(error); }
      const ambiguousAfter = await repository.repositoryLocalIdentity(root);
      git("--fixed-value", "--unset-all", "user.name", "Duplicate Name");
      git("user.email", "invalid" + String.fromCharCode(9) + "identity");
      const invalidBefore = await repository.repositoryLocalIdentity(root);
      let invalidError = "";
      try {
        await cli.runCli(["setup"], env, (value) => stdout.push(value), () => {},
          async () => { throw new Error("invalid identity must not prompt for replacement"); });
      } catch (error) { invalidError = String(error); }
      const invalidAfter = await repository.repositoryLocalIdentity(root);
      console.log(JSON.stringify({ first, second, config, stdout, repaired, repairPrompts,
        ambiguousBefore, ambiguousAfter, ambiguousError, invalidBefore, invalidAfter, invalidError,
        repairedIdentity, cancelled, cancelledIdentity, bothRepaired, bothIdentity,
        retainedConfig: cfg.readOrderConfig(${JSON.stringify(state)}) }));
    `,
      providerEnvironment(binary),
    ) as {
      first: number;
      second: number;
      config: {
        version: 4;
        model: { providerID: string; id: string };
        repositoryRoots: string[];
        referenceRoots: string[];
      };
      stdout: string[];
      repaired: number;
      repairPrompts: string[];
      repairedIdentity: unknown;
      cancelled: number;
      cancelledIdentity: unknown;
      bothRepaired: number;
      bothIdentity: unknown;
      retainedConfig: unknown;
      ambiguousBefore: unknown;
      ambiguousAfter: unknown;
      ambiguousError: string;
      invalidBefore: unknown;
      invalidAfter: unknown;
      invalidError: string;
    };

    expect(output.first).toBe(0);
    expect(output.second).toBe(0);
    expect(output.repaired).toBe(0);
    expect(output.repairPrompts).toEqual([
      "Git author email for " + workspace + ": ",
      "Confirm repository-local Git identity? [yes/no]: ",
    ]);
    expect(output.repairedIdentity).toEqual({
      authorNameValues: ["Order Test"],
      authorEmailValues: ["repaired@example.invalid"],
    });
    expect(output.cancelled).toBe(130);
    expect(output.cancelledIdentity).toEqual({
      authorNameValues: [],
      authorEmailValues: [],
    });
    expect(output.bothRepaired).toBe(0);
    expect(output.bothIdentity).toEqual({
      authorNameValues: ["Restored Name"],
      authorEmailValues: ["restored@example.invalid"],
    });
    expect(output.ambiguousBefore).toEqual({
      authorNameValues: ["Restored Name", "Duplicate Name"],
      authorEmailValues: ["restored@example.invalid"],
    });
    expect(output.ambiguousError).toContain(
      "Repair ambiguous or invalid repository-local Git identity",
    );
    expect(output.ambiguousAfter).toEqual(output.ambiguousBefore);
    expect(output.invalidBefore).toEqual({
      authorNameValues: ["Restored Name"],
      authorEmailValues: ["invalid\tidentity"],
    });
    expect(output.invalidError).toContain(
      "Repair ambiguous or invalid repository-local Git identity",
    );
    expect(output.invalidAfter).toEqual(output.invalidBefore);
    expect(output.retainedConfig).toEqual(output.config);
    expect(output.config.model).toEqual({
      providerID: "opencode",
      id: "glm-5.3-flash-free",
    });
    expect(output.config.version).toBe(4);
    expect(output.config.repositoryRoots).toEqual([workspace]);
    expect(output.config.referenceRoots).toEqual([]);
    expect(output.stdout.join("")).toContain(
      "Order configuration is already valid",
    );
  });

  it("deterministically migrates current v3 configuration to v4 without prompting", () => {
    const workspace = tempDir("order-setup-v3-upgrade-");
    const home = tempDir("order-setup-v3-upgrade-home-");
    const state = tempDir("order-setup-v3-upgrade-state-");
    writeFileSync(join(workspace, "AGENTS.md"), "# fixture authority\n");
    writeFileSync(
      join(workspace, "pontivus-order.toml"),
      `version = 1
projectId = "setup-v3-fixture"

[authority]
p1 = ["AGENTS.md"]
p2 = []
p3 = []
p4 = []
p5 = []
p6 = []

[refs]

[governance.fitness]
GW-P1-FCIS = ["architecture"]

[concerns.core]
authority = ["AGENTS.md"]
paths = ["src/**"]
gates = ["architecture"]

[verification.architecture]
argv = ["bash", "-c", "true"]
cwd = "."
timeoutSeconds = 30
inheritEnv = ["PATH"]
materialRefs = ["AGENTS.md"]
`,
    );
    spawnSync("git", ["init", "-q"], { cwd: workspace });
    spawnSync("git", ["config", "user.name", "Order Test"], { cwd: workspace });
    spawnSync("git", ["config", "user.email", "order@example.invalid"], {
      cwd: workspace,
    });
    spawnSync("git", ["add", "."], { cwd: workspace });
    spawnSync("git", ["commit", "-qm", "fixture"], { cwd: workspace });

    const binary = createFakeOpenCode(workspace, {
      models: [
        { providerID: "opencode", id: "glm-5.3-flash-free", enabled: true },
      ],
      accountConnections: [
        {
          type: "credential",
          id: "cred_setup",
          label: "Setup account",
          method: "oauth",
        },
      ],
    });
    const configPath = join(state, "config.json");
    writeFileSync(
      configPath,
      JSON.stringify({
        version: 3,
        model: { providerID: "opencode", id: "glm-5.3-flash-free" },
        repositoryRoots: [workspace],
        referenceRoots: [],
      }) + "\n",
      { mode: 0o600 },
    );
    chmodSync(configPath, 0o600);

    const output = bunEval(
      `
      const cfg = await import("./src/shell/config.ts");
      const setup = await import("./src/shell/setup.ts");
      const env = {
        ...process.env,
        HOME: ${JSON.stringify(home)},
        PONTIVUS_ORDER_STATE_ROOT: ${JSON.stringify(state)},
        PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)},
      };
      const stdout = [];
      const code = await setup.runInstallerGuidedSetup(
        env,
        (value) => stdout.push(value),
        async () => { throw new Error("v3→v4 migration must not prompt"); },
        true,
        { snapshot: cfg.captureInstallerConfigSnapshot(${JSON.stringify(state)}), onPublished: () => {} },
      );
      console.log(JSON.stringify({
        code,
        config: cfg.readOrderConfig(${JSON.stringify(state)}),
        stdout,
      }));
    `,
      providerEnvironment(binary),
    ) as {
      code: number;
      config: {
        version: 4;
        model: { providerID: string; id: string } | null;
        repositoryRoots: string[];
        referenceRoots: string[];
      };
      stdout: string[];
    };

    expect(output.code).toBe(0);
    expect(output.config).toEqual({
      version: 4,
      model: { providerID: "opencode", id: "glm-5.3-flash-free" },
      repositoryRoots: [workspace],
      referenceRoots: [],
    });
    expect(output.stdout.join("")).toContain(
      "configuration upgraded to version 4; existing provider/model/repository/reference choices retained",
    );
  });

  it("retains an exact v1 target and provisions its missing manifest without prompting", () => {
    const workspace = tempDir("order-setup-upgrade-exact-");
    const home = tempDir("order-setup-upgrade-home-");
    const state = tempDir("order-setup-upgrade-state-");
    writeFileSync(join(workspace, "AGENTS.md"), "# fixture authority\n");
    spawnSync("git", ["init", "-q"], { cwd: workspace });
    spawnSync("git", ["config", "user.name", "Order Test"], { cwd: workspace });
    spawnSync("git", ["config", "user.email", "order@example.invalid"], {
      cwd: workspace,
    });
    spawnSync("git", ["add", "AGENTS.md"], { cwd: workspace });
    spawnSync("git", ["commit", "-qm", "fixture"], { cwd: workspace });

    const binary = createFakeOpenCode(workspace, {
      models: [
        { providerID: "opencode", id: "glm-5.3-flash-free", enabled: true },
      ],
      accountConnections: [
        {
          type: "credential",
          id: "cred_setup",
          label: "Setup account",
          method: "oauth",
        },
      ],
    });
    const configPath = join(state, "config.json");
    writeFileSync(
      configPath,
      JSON.stringify({
        version: 1,
        model: { providerID: "opencode", id: "glm-5.3-flash-free" },
        repositoryRoots: [workspace],
        referenceRoots: [],
      }) + "\n",
      { mode: 0o600 },
    );
    chmodSync(configPath, 0o600);

    const output = bunEval(
      `
      const cfg = await import("./src/shell/config.ts");
      const project = await import("./src/shell/project.ts");
      const setup = await import("./src/shell/setup.ts");
      const env = {
        ...process.env,
        HOME: ${JSON.stringify(home)},
        PONTIVUS_ORDER_STATE_ROOT: ${JSON.stringify(state)},
        PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)},
      };
      const stdout = [];
      const created = [];
      const code = await setup.runInstallerGuidedSetup(
        env,
        (value) => stdout.push(value),
        async () => { throw new Error("unchanged exact legacy target must not prompt"); },
        true,
        { snapshot: cfg.captureInstallerConfigSnapshot(${JSON.stringify(state)}), onPublished: () => {} },
        (custody) => created.push({ path: custody.path, identified: custody.identity !== null }),
      );
      console.log(JSON.stringify({
        code,
        created,
        config: cfg.readOrderConfig(${JSON.stringify(state)}),
        manifest: await project.loadValidatedProjectManifest(${JSON.stringify(workspace)}),
        stdout,
      }));
    `,
      providerEnvironment(binary),
    ) as {
      code: number;
      created: { path: string; identified: boolean }[];
      config: {
        version: 4;
        model: { providerID: string; id: string };
        repositoryRoots: string[];
        referenceRoots: string[];
      };
      manifest: {
        projectId: string;
        authority: {
          p1: string[];
          p2: string[];
          p3: string[];
          p4: string[];
          p5: string[];
          p6: string[];
        };
      };
      stdout: string[];
    };

    expect(output.code).toBe(0);
    expect(output.created).toEqual([
      { path: join(workspace, "pontivus-order.toml"), identified: false },
      { path: join(workspace, "pontivus-order.toml"), identified: true },
    ]);
    expect(output.config.repositoryRoots).toEqual([workspace]);
    expect(output.config.referenceRoots).toEqual([]);
    expect(output.manifest.projectId).toBe(basename(workspace).toLowerCase());
    expect(output.manifest.authority.p1).toEqual(["AGENTS.md"]);
    expect(output.stdout.join("")).toContain(
      "created missing project manifest",
    );
    expect(output.stdout.join("")).toContain(
      "configuration upgraded to version 4",
    );
  });

  it("upgrades broad v1 target roots from persisted WorkItem repository evidence", () => {
    const legacyRoot = tempDir("order-setup-upgrade-parent-");
    const workspace = join(legacyRoot, "project");
    mkdirSync(workspace);
    const home = tempDir("order-setup-upgrade-home-");
    const state = tempDir("order-setup-upgrade-state-");
    writeFileSync(join(workspace, "AGENTS.md"), "# fixture authority\n");
    writeFileSync(
      join(workspace, "pontivus-order.toml"),
      `version = 1
projectId = "setup-upgrade-fixture"

[authority]
p1 = ["AGENTS.md"]
p2 = []
p3 = []
p4 = []
p5 = []
p6 = []

[refs]

[governance.fitness]
GW-P1-FCIS = ["architecture"]

[concerns.core]
authority = ["AGENTS.md"]
paths = ["src/**"]
gates = ["architecture"]

[verification.architecture]
argv = ["bash", "-c", "true"]
cwd = "."
timeoutSeconds = 30
inheritEnv = ["PATH"]
materialRefs = ["AGENTS.md"]
`,
    );
    spawnSync("git", ["init", "-q"], { cwd: workspace });
    spawnSync("git", ["config", "user.name", "Order Test"], { cwd: workspace });
    spawnSync("git", ["config", "user.email", "order@example.invalid"], {
      cwd: workspace,
    });
    spawnSync("git", ["add", "."], { cwd: workspace });
    spawnSync("git", ["commit", "-qm", "fixture"], { cwd: workspace });

    const binary = createFakeOpenCode(workspace, {
      models: [
        { providerID: "opencode", id: "glm-5.3-flash-free", enabled: true },
      ],
      accountConnections: [
        {
          type: "credential",
          id: "cred_setup",
          label: "Setup account",
          method: "oauth",
        },
      ],
    });
    const configPath = join(state, "config.json");
    writeFileSync(
      configPath,
      JSON.stringify({
        version: 1,
        model: { providerID: "opencode", id: "glm-5.3-flash-free" },
        repositoryRoots: [legacyRoot],
        referenceRoots: [],
      }) + "\n",
      { mode: 0o600 },
    );
    chmodSync(configPath, 0o600);

    const output = bunEval(
      `
      const { Database } = await import("bun:sqlite");
      const cli = await import("./src/cli.ts");
      const cfg = await import("./src/shell/config.ts");
      const runtime = await import("./src/shell/runtime.ts");
      const setup = await import("./src/shell/setup.ts");
      const legacy = new Database(
        runtime.statePaths(${JSON.stringify(state)}).database,
        { create: true, strict: true },
      );
      legacy.exec("CREATE TABLE workItems(repositoryRoot TEXT NOT NULL) STRICT;");
      legacy.query("INSERT INTO workItems(repositoryRoot) VALUES (?1);")
        .run(${JSON.stringify(workspace)});
      legacy.exec("PRAGMA user_version = 1;");
      legacy.close();

      const env = {
        ...process.env,
        HOME: ${JSON.stringify(home)},
        PONTIVUS_ORDER_STATE_ROOT: ${JSON.stringify(state)},
        PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)},
      };
      const stdout = [];
      let cliLegacyError = null;
      try {
        await cli.runCli(
          ["setup"],
          env,
          (value) => stdout.push(value),
          () => {},
          async () => { throw new Error("ordinary setup must reject before prompting"); },
        );
      } catch (error) {
        cliLegacyError = error instanceof Error ? error.message : String(error);
      }
      const code = await setup.runInstallerGuidedSetup(
        env,
        (value) => stdout.push(value),
        async () => { throw new Error("valid legacy installer update must not prompt"); },
        true,
        { snapshot: cfg.captureInstallerConfigSnapshot(${JSON.stringify(state)}), onPublished: () => {} },
      );
      console.log(JSON.stringify({
        code,
        cliLegacyError,
        config: cfg.readOrderConfig(${JSON.stringify(state)}),
        stdout,
      }));
    `,
      providerEnvironment(binary),
    ) as {
      code: number;
      cliLegacyError: string | null;
      config: {
        version: 4;
        model: { providerID: string; id: string };
        repositoryRoots: string[];
        referenceRoots: string[];
      };
      stdout: string[];
    };

    expect(output.code).toBe(0);
    expect(output.cliLegacyError).not.toBeNull();
    expect(output.config).toEqual({
      version: 4,
      model: { providerID: "opencode", id: "glm-5.3-flash-free" },
      repositoryRoots: [workspace],
      referenceRoots: [],
    });
    expect(output.stdout.join("")).toContain(
      "configuration upgraded to version 4",
    );
  });

  it("executes provider login through exact standalone argv in the private namespace", () => {
    const workspace = tempDir("order-opencode-login-");
    const state = tempDir("order-opencode-login-state-");
    const record = join(workspace, "login-record.json");
    const binary = createFakeOpenCode(workspace, { loginRecordPath: record });

    const output = bunEval(
      `
      const account = await import("./src/shell/opencode-account.ts");
      const result = await account.loginOpenCodeProvider(
        ${JSON.stringify(state)},
        "openai",
        process.env,
      );
      console.log(JSON.stringify(result));
    `,
      providerEnvironment(binary),
    ) as { exitCode: number; cancelled: boolean };

    const recordValue = JSON.parse(readFileSync(record, "utf8")) as {
      argv: string[];
      cwd: string;
      HOME: string;
      XDG_CONFIG_HOME: string;
      XDG_DATA_HOME: string;
      XDG_STATE_HOME: string;
      XDG_CACHE_HOME: string;
      OPENCODE_DB: string;
      OPENAI_API_KEY: string | null;
    };

    expect(output).toEqual({ exitCode: 0, cancelled: false });
    expect(recordValue.argv).toEqual([
      "--standalone",
      "auth",
      "login",
      "openai",
    ]);
    expect(recordValue.cwd).toBe(join(state, "opencode", "account-control"));
    expect(recordValue.HOME).toBe(join(state, "opencode", "home"));
    expect(recordValue.XDG_CONFIG_HOME).toBe(join(state, "opencode", "config"));
    expect(recordValue.XDG_DATA_HOME).toBe(join(state, "opencode", "data"));
    expect(recordValue.XDG_STATE_HOME).toBe(join(state, "opencode", "state"));
    expect(recordValue.XDG_CACHE_HOME).toBe(join(state, "opencode", "cache"));
    expect(recordValue.OPENCODE_DB).toBe(
      join(state, "opencode", "opencode.db"),
    );
    expect(recordValue.OPENAI_API_KEY).toBeNull();
  });

  it("requests identity encoding on control JSON without touching the event stream", () => {
    const output = bunEval(`
      const { providerControlRequestHeaders } = await import("./src/shell/opencode.ts");
      const json = providerControlRequestHeaders("/api/skill", { Authorization: "Basic abc" });
      const events = providerControlRequestHeaders("/api/event", { Accept: "text/event-stream" });
      console.log(JSON.stringify({
        jsonEncoding: json.get("accept-encoding"),
        jsonAuthorization: json.get("authorization"),
        eventEncoding: events.get("accept-encoding"),
        eventAccept: events.get("accept"),
      }));
    `) as {
      jsonEncoding: string | null;
      jsonAuthorization: string | null;
      eventEncoding: string | null;
      eventAccept: string | null;
    };

    expect(output).toEqual({
      jsonEncoding: "identity",
      jsonAuthorization: "Basic abc",
      eventEncoding: null,
      eventAccept: "text/event-stream",
    });
  });
});
