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

import type { ScenarioOutputs } from "./opencode-scenarios.ts";
import { isSupportedOpenCodeVersion } from "../src/shell/opencode.ts";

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

const scenarioModule = "tests/opencode-scenarios.ts";

/** Launch one Bun-only scenario child. The child owns every runtime effect and
 * prints canonical facts as JSON; this Node host keeps the case identities and
 * all assertions. */
const runScenario = <T>(
  name: string,
  args: readonly string[],
  environment: Record<string, string> = {},
): T => {
  const result = spawnSync("bun", [scenarioModule, name, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, ...environment },
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout);
  }
  const value: unknown = JSON.parse(result.stdout.trim());
  if (typeof value !== "object" || value === null) {
    throw new TypeError("OpenCode scenario did not return a canonical fact projection");
  }
  return value as T;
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
      if (config.externalReadProbe) {
        // Enforce the exact external_directory rules the production shell bound
        // to this provider session. A marker outside the admitted Project grant
        // is refused by the provider workspace, not merely omitted from a rule
        // list assertion.
        const rules = session.permissions ?? [];
        const attempts = [];
        for (const [name, marker] of Object.entries(config.externalReadProbe.markers)) {
          const allowed = rules.some((rule) =>
            rule.action === "external_directory" &&
            rule.effect === "allow" &&
            marker.startsWith(rule.resource.replace(/\\*$/, "")),
          );
          try {
            if (!allowed) throw new Error("external_directory read denied: " + marker);
            attempts.push({ name, path: marker, allowed: true, read: readFileSync(marker, "utf8").trim() });
          } catch (error) {
            attempts.push({
              name,
              path: marker,
              allowed: false,
              read: null,
              denial: error instanceof Error ? error.message : String(error),
            });
          }
        }
        writeFileSync(config.externalReadProbe.recordPath, JSON.stringify(attempts));
      }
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

/**
 * Bun-only A/B STAGE isolation scenario. It writes a real v5 OrderConfig,
 * selects each Run Project's grant by exact ProjectId + canonical Git root,
 * and drives the real production admission/turn against a provider that
 * enforces the external_directory rules actually bound to its session.
 */
const projectIsolationScenarioSource = `
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type ArtifactRef,
  ArtifactRefSchema,
  type OpenCodeModelRef,
  OpenCodeModelRefSchema,
} from "../src/core/contracts.ts";
import { buildOrderConfig, readOrderConfig, writeOrderConfig } from "../src/shell/config.ts";
import { admitProductiveOpenCode, stopOpenCodeServer } from "../src/shell/opencode.ts";
import { runOpenCodeTurn } from "../src/shell/opencode-turn.ts";
import { readWorkingTreeFile } from "../src/shell/repository.ts";
import { sha256 } from "../src/shell/runtime.ts";

const args = process.argv.slice(2);
const [state, rootsRoot, workspaceA, workspaceB, binaryA, binaryB, recordA, recordB] = args;
const MODEL: OpenCodeModelRef = OpenCodeModelRefSchema.parse({ providerID: "opencode", id: "glm-5.3-flash-free" });
const RUN = { id: "run_11111111-1111-4111-8111-111111111111", contextHash: "sha256:" + "a".repeat(64) };
const TRIGGER = "event_22222222-2222-4222-8222-222222222222";

const roots = rootsRoot;
mkdirSync(roots, { recursive: true });
const repoA = join(roots, "repo-a");
const repoB = join(roots, "repo-b");
const refA = join(roots, "reference-a");
const refB = join(roots, "reference-b");
for (const root of [repoA, repoB, refA, refB]) mkdirSync(root, { recursive: true });
writeFileSync(join(refA, "marker.txt"), "A reference evidence\\n");
writeFileSync(join(refB, "marker.txt"), "B reference evidence\\n");
writeFileSync(join(workspaceA, "AGENTS.md"), "# A authority\\n");
writeFileSync(join(workspaceB, "AGENTS.md"), "# B authority\\n");

writeOrderConfig(state, buildOrderConfig([repoA, repoB], [
  { projectId: "project-a", repositoryRoot: repoA, referenceRoots: [refA] },
  { projectId: "project-b", repositoryRoot: repoB, referenceRoots: [refB] },
]));
const config = readOrderConfig(state);
const grantFor = (projectId: string, repositoryRoot: string) => {
  const grants = config.projectReferences.filter(
    (grant) => grant.projectId === projectId && grant.repositoryRoot === repositoryRoot,
  );
  if (grants.length !== 1) throw new Error("no unique v5 reference grant for exact Project/root");
  return grants[0];
};
const artifactFor = (workspace: string): ArtifactRef => ArtifactRefSchema.parse({
  id: "artifact_11111111-1111-4111-8111-111111111111",
  workItemId: "work_11111111-1111-4111-8111-111111111111",
  repositoryPath: "AGENTS.md",
  role: "R1",
  authorityLayer: "P1",
  sha256: sha256(readWorkingTreeFile(workspace, "AGENTS.md")),
  gitCommit: null,
});
const admit = async (workspace: string, binary: string, grant: { referenceRoots: readonly string[] }, recordPath: string) => {
  const env = { ...process.env, PONTIVUS_ORDER_OPENCODE_BIN: binary };
  const admission = await admitProductiveOpenCode(
    state, workspace, MODEL, env, "STAGE", null, [artifactFor(workspace)], grant.referenceRoots,
  );
  try {
    const events = await runOpenCodeTurn(
      admission.server, admission.sessionId, RUN, TRIGGER, "STAGE", null, grant.referenceRoots,
      "Return the canonical event array.", null, () => {},
    );
    const session = await admission.server.client.session.get({ sessionID: admission.sessionId });
    return {
      grantRoots: grant.referenceRoots,
      permissions: session.permissions ?? [],
      events,
      probes: JSON.parse(readFileSync(recordPath, "utf8")),
    };
  } finally {
    await stopOpenCodeServer(admission.server);
  }
};
const a = await admit(workspaceA, binaryA, grantFor("project-a", repoA), recordA);
const b = await admit(workspaceB, binaryB, grantFor("project-b", repoB), recordB);
console.log(JSON.stringify({ version: config.version, grants: config.projectReferences, a, b }));
`;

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
    const output = runScenario<ScenarioOutputs["environment"]>("environment", [state]);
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

    const output = runScenario<ScenarioOutputs["agent-fence"]>("agent-fence", [workspace]);

    expect(output).toEqual({
      systemRejected: true,
      unresolvedRejected: true,
      mutationRejected: true,
    });
  });

  it("requires exact ArtifactRef bytes for every admitted AGENTS.md", () => {
    const workspace = tempDir("order-opencode-agent-bytes-");
    writeFileSync(join(workspace, "AGENTS.md"), "# authority\n");

    const output = runScenario<ScenarioOutputs["agent-bytes"]>("agent-bytes", [workspace]);

    expect(output).toEqual({
      matched: true,
      mismatchRejected: true,
      absentRejected: true,
    });
  });

  it("creates a signed-scope edit envelope with immutable-path hard denies", () => {
    const output = runScenario<ScenarioOutputs["permissions"]>("permissions", []);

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
    const output = runScenario<ScenarioOutputs["mcp"]>("mcp", []);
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

    const output = runScenario<ScenarioOutputs["models"]>("models", [state], providerEnvironment(binary));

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

    const output = runScenario<ScenarioOutputs["account-readiness"]>("account-readiness", [state], providerEnvironment(binary));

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

      const output = runScenario<ScenarioOutputs["real-account"]>("real-account", [state], { PONTIVUS_ORDER_OPENCODE_BIN: pinnedOpenCodeBinary! });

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
      expect(isSupportedOpenCodeVersion(output.version)).toBe(true);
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

    const output = runScenario<ScenarioOutputs["account-ownership"]>("account-ownership", [state], providerEnvironment(binary));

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

    const output = runScenario<ScenarioOutputs["accounts"]>("accounts", [state], providerEnvironment(binary));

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
    const output = runScenario<ScenarioOutputs["external-directory"]>("external-directory", []);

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

  it("S-UAT-04 denies foreign Project references on productive turn", () => {
    const state = tempDir("order-uat04-state-");
    const rootsRoot = tempDir("order-uat04-roots-");
    const workspaceA = tempDir("order-uat04-workspace-a-");
    const workspaceB = tempDir("order-uat04-workspace-b-");
    const markerA = join(rootsRoot, "reference-a", "marker.txt");
    const markerB = join(rootsRoot, "reference-b", "marker.txt");
    const recordA = join(state, "probe-a.json");
    const recordB = join(state, "probe-b.json");
    const binaryA = createFakeOpenCode(workspaceA, {
      accountConnections: [
        { type: "credential", id: "cred_uat_a", label: "A", method: "oauth" },
      ],
      externalReadProbe: { markers: { own: markerA, foreign: markerB }, recordPath: recordA },
    });
    const binaryB = createFakeOpenCode(workspaceB, {
      accountConnections: [
        { type: "credential", id: "cred_uat_b", label: "B", method: "oauth" },
      ],
      externalReadProbe: { markers: { own: markerB, foreign: markerA }, recordPath: recordB },
    });
    const scenario = join(state, "project-isolation-scenario.ts");
    writeFileSync(scenario, projectIsolationScenarioSource.replaceAll("../src/", `${process.cwd()}/src/`));
    const result = spawnSync(
      "bun",
      [scenario, state, rootsRoot, workspaceA, workspaceB, binaryA, binaryB, recordA, recordB],
      { cwd: process.cwd(), encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(result.stderr || result.stdout);
    type Probe = { name: string; path: string; allowed: boolean; read: string | null; denial?: string };
    const output = JSON.parse(result.stdout.trim().split("\n").at(-1)!) as {
      version: number;
      grants: readonly { projectId: string; repositoryRoot: string; referenceRoots: readonly string[] }[];
      a: { grantRoots: readonly string[]; permissions: readonly { action: string; resource: string; effect: string }[]; events: unknown[]; probes: readonly Probe[] };
      b: { grantRoots: readonly string[]; permissions: readonly { action: string; resource: string; effect: string }[]; events: unknown[]; probes: readonly Probe[] };
    };

    expect(output.version).toBe(5);
    expect(output.grants.map((grant) => grant.projectId).sort()).toEqual(["project-a", "project-b"]);
    for (const side of ["a", "b"] as const) {
      const admitted = output[side];
      const own = admitted.probes.find((probe) => probe.name === "own");
      const foreign = admitted.probes.find((probe) => probe.name === "foreign");
      expect(own?.allowed).toBe(true);
      expect(own?.read).toContain(side.toUpperCase() + " reference evidence");
      expect(foreign?.allowed).toBe(false);
      expect(foreign?.read).toBeNull();
      expect(foreign?.denial).toContain("external_directory read denied");
      expect(admitted.grantRoots).toEqual([admitted.probes.find((probe) => probe.name === "own")!.path.replace(/\/marker\.txt$/, "")]);
      expect(admitted.permissions).toContainEqual({
        action: "external_directory",
        resource: admitted.grantRoots[0] + "/*",
        effect: "allow",
      });
      expect(admitted.permissions.filter((rule) => rule.action === "external_directory")).toHaveLength(1);
    }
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

    const output = runScenario<ScenarioOutputs["productive-turn"]>("productive-turn", [state, workspace], providerEnvironment(binary));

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

    const output = runScenario<ScenarioOutputs["transport-fence"]>("transport-fence", [state, workspace], providerEnvironment(binary));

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
    const output = runScenario<ScenarioOutputs["capture-fence"]>("capture-fence", [state, workspace, promptRecordPath], providerEnvironment(binary));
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
      const output = runScenario<ScenarioOutputs["late-retirement"]>("late-retirement", [state, workspace, promptRecordPath, boundary], providerEnvironment(binary));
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

    const output = runScenario<ScenarioOutputs["repair"]>("repair", [state, workspace], providerEnvironment(binary));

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

    const output = runScenario<ScenarioOutputs["diagnostics"]>("diagnostics", [state, workspace], providerEnvironment(binary));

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
    const output = runScenario<ScenarioOutputs["quota"]>("quota", [state, workspace], providerEnvironment(binary));
    // The canonical ProviderDiagnosticRecord carries bounded code/status/retry
    // facts only; retryAfter is normalized to `retry`. Quota is no longer part
    // of the canonical failure evidence under the current diagnostic contract.
    if (output.diagnostics === null) throw new TypeError("quota turn emitted no canonical diagnostic");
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
    const output = runScenario<ScenarioOutputs["terminal-failure"]>("terminal-failure", [state, workspace, promptRecordPath, String(attributable)], providerEnvironment(binary));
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
    const output = runScenario<ScenarioOutputs["evidence-contract"]>("evidence-contract", []);
    expect(output).toEqual(["STAGE","REVIEWER"].flatMap(role=>[0,1].map(offered=>({
      role,offered,same:true,admitted:true,empty:true,exact:true,refused:true,historical:true,
    }))));
  });

  it("U2-DEC06-PROPOSAL-PRODUCTIVE-REPAIR-STAGE", () => {
    const output = runScenario<ScenarioOutputs["proposal-stage"]>("proposal-stage", []);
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
    const output = runScenario<ScenarioOutputs["proposal-execution"]>("proposal-execution", []);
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
    const detail = runScenario<ScenarioOutputs["failure-detail"]>("failure-detail", []);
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

    const output = runScenario<ScenarioOutputs["guided-login"]>("guided-login", [state, record], providerEnvironment(binary));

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

    const output = runScenario<ScenarioOutputs["setup"]>("setup", [workspace, state], providerEnvironment(binary));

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
    expect(output.config).not.toHaveProperty("model");
    expect(output.config.version).toBe(5);
    expect(output.config.repositoryRoots).toEqual([workspace]);
    expect(output.config.projectReferences).toEqual([]);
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

    const output = runScenario<ScenarioOutputs["v3-migration"]>("v3-migration", [home, state], providerEnvironment(binary));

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

    const output = runScenario<ScenarioOutputs["exact-v1"]>("exact-v1", [home, state, workspace], providerEnvironment(binary));

    expect(output.code).toBe(0);
    expect(output.created).toEqual([
      { path: join(workspace, "pontivus-order.toml"), identified: false },
      { path: join(workspace, "pontivus-order.toml"), identified: true },
    ]);
    expect(output.config.repositoryRoots).toEqual([workspace]);
    expect(output.config.projectReferences).toEqual([]);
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

    const output = runScenario<ScenarioOutputs["broad-v1"]>("broad-v1", [home, state, legacyRoot, workspace], providerEnvironment(binary));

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

    const output = runScenario<ScenarioOutputs["login-argv"]>("login-argv", [state], providerEnvironment(binary));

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
    const output = runScenario<ScenarioOutputs["control-headers"]>("control-headers", []);

    expect(output).toEqual({
      jsonEncoding: "identity",
      jsonAuthorization: "Basic abc",
      eventEncoding: null,
      eventAccept: "text/event-stream",
    });
  });
});
