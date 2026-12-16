import { createInterface } from "node:readline";
import { once } from "node:events";
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterAll, afterEach } from "vitest";

import { parseProjectAgentInstructionsConfig } from "../src/core/agent-instructions.ts";
import {
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  type OpenCodeModelRef,
  type OrderConfigV5,
  type ProjectId,
  ProjectIdSchema,
  type ProjectWorkflowSettings,
  ProjectWorkflowSettingsSchema,
} from "../src/core/contracts.ts";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { buildOrderConfig } from "../src/shell/config.ts";

const temporary: string[] = [];
const suiteTemporary: string[] = [];
let distOwned = false;

export const tempDir = (prefix: string): string => {
  const value = mkdtempSync(join(tmpdir(), prefix));
  temporary.push(value);
  return value;
};

/** Immutable/shared suite fixtures outlive individual test cleanup. */
export const suiteTempDir = (prefix: string): string => {
  const value = mkdtempSync(join(tmpdir(), prefix));
  suiteTemporary.push(value);
  return value;
};

/** Provide a minimal served entry point only when no real build artifact
 * exists. A pre-existing dist from the build gate is never overwritten or
 * deleted, so this suite cannot invalidate a later browser run. */
export const ensureFixtureDist = (): void => {
  const target = join(process.cwd(), "dist");
  if (existsSync(join(target, "index.html"))) return;
  mkdirSync(target, { recursive: true });
  writeFileSync(
    join(target, "index.html"),
    "<!doctype html><title>Order</title>",
  );
  distOwned = true;
};

const cleanupTemporaryState = (): void => {
  for (const path of temporary.splice(0)) {
    rmSync(path, { recursive: true, force: true });
  }
  if (distOwned) {
    rmSync(join(process.cwd(), "dist"), { recursive: true, force: true });
    distOwned = false;
  }
};

/** Register the shared temporary/dist cleanup exactly once per split test file. */
export const registerDaemonCleanup = (): void => {
  afterEach(cleanupTemporaryState);
  afterAll(() => {
    if (suiteRoot) rmSync(suiteRoot, { recursive: true, force: true });
    suiteRoot = undefined;
    for (const path of suiteTemporary.splice(0)) {
      rmSync(path, { recursive: true, force: true });
    }
  });
};

export const runGit = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

export const fixturePlan = `# fixture plan

\`\`\`order-tasks
{"version":1,"tasks":[{"id":"T1","objective":"make the target correct","dependsOn":[],"scope":["src/target.ts"],"exclusions":[],"acceptanceRefs":[],"changeSurface":["src/target.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["shell"]}]}
\`\`\`
`;

export const fixtureTask = (
  id: string,
  dependsOn: readonly string[] = [],
): string =>
  `{"id":"${id}","objective":"${id} task","dependsOn":${JSON.stringify(dependsOn)},"scope":["src/target.ts"],"exclusions":[],"acceptanceRefs":[],"changeSurface":["src/target.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["shell"]}`;

export const multiTaskPlan = (tasks: readonly string[]): string =>
  fixturePlan.replace(
    '{"version":1,"tasks":[{"id":"T1","objective":"make the target correct","dependsOn":[],"scope":["src/target.ts"],"exclusions":[],"acceptanceRefs":[],"changeSurface":["src/target.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["shell"]}]}',
    `{"version":1,"tasks":[${tasks.join(",")}]}`,
  );

export const currentV2StageFixture = (
  stage: "R1" | "R2" | "DESIGN" | "PLAN" | "R3",
): string => {
  const template = stageTemplateForSchema("change-v2", stage);
  if (template === null)
    throw new TypeError("missing current-v2 stage template");
  return stage === "R2"
    ? template.replace("|  |  |  |", "| Fixture requirement | LOCAL | — |")
    : template;
};

export const currentV2PlanTemplate = stageTemplateForSchema(
  "change-v2",
  "PLAN",
);
if (currentV2PlanTemplate === null) {
  throw new TypeError("missing current-v2 PLAN template");
}
export const vacuousCurrentV2Plan =
  currentV2PlanTemplate + '\n```order-tasks\n{"version":1,"tasks":[]}\n```\n';
export const currentV2R3Template = stageTemplateForSchema("change-v2", "R3");
if (currentV2R3Template === null) {
  throw new TypeError("missing current-v2 R3 template");
}

export const fixtureManifest = `version = 1
projectId = "fixture"

[authority]
p1 = ["AGENTS.md"]
p2 = []
p3 = []
p4 = []
p5 = []
p6 = []

[refs]
GW-DOC-WORK-LIFECYCLE-V1 = "AGENTS.md"
GW-DOC-LIFECYCLE-CONTEXT-V1 = "AGENTS.md"
GW-DOC-LIFECYCLE-CONTEXT-V2 = "AGENTS.md"
GW-DOC-SPECIFICATION-STANDARD-V1 = "AGENTS.md"
GW-DOC-SPECIFICATION-STANDARD-V2 = "AGENTS.md"
GW-DOC-TECHNICAL-ARCHITECTURE-V1 = "AGENTS.md"
GW-DOC-TECHNICAL-ARCHITECTURE-V2 = "AGENTS.md"
GW-DOC-CANONICAL-CONTRACTS-V1 = "AGENTS.md"
GW-DOC-CANONICAL-CONTRACTS-V2 = "AGENTS.md"
GW-DOC-VALIDATION-STANDARD-V1 = "AGENTS.md"
GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION = "AGENTS.md"
GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW = "AGENTS.md"

[governance.fitness]
GW-P1-FCIS = ["architecture"]

[concerns.shell]
authority = ["AGENTS.md"]
paths = ["src/**"]
gates = ["test"]

[verification.architecture]
argv = ["bash", "-c", "test -f AGENTS.md"]
cwd = "."
timeoutSeconds = 30
inheritEnv = ["PATH"]
materialRefs = ["AGENTS.md"]

[verification.test]
argv = ["bash", "-c", "test -f src/target.ts"]
cwd = "."
timeoutSeconds = 30
inheritEnv = ["PATH"]
materialRefs = ["AGENTS.md"]
`;

let suiteRoot: string | undefined;
const fixtureCache = (): string => suiteRoot ??= mkdtempSync(join(tmpdir(), "order-daemon-cache-"));


export const createRepository = (projectId = "fixture"): string => {
  const root = tempDir("order-daemon-repo-");
  const template = join(fixtureCache(), "project");
  if (projectId === "fixture" && existsSync(template)) {
    cpSync(template, root, { recursive: true, verbatimSymlinks: true });
    return root;
  }
  mkdirSync(join(root, "docs"), { recursive: true });
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "AGENTS.md"), "# fixture authority\n");
  writeFileSync(
    join(root, "pontivus-order.toml"),
    fixtureManifest.replace(
      'projectId = "fixture"',
      `projectId = "${projectId}"`,
    ),
  );
  writeFileSync(join(root, "docs", "r1.md"), "# R1 confirmed\n");
  writeFileSync(join(root, "docs", "r2.md"), "# R2 accepted\n");
  writeFileSync(join(root, "docs", "design.md"), "# DESIGN accepted\n");
  writeFileSync(join(root, "docs", "plan.md"), fixturePlan);
  writeFileSync(join(root, "docs", "r3.md"), "# READY_FOR_SIGNOFF\n");
  writeFileSync(join(root, "src", "target.ts"), "original\n");
  runGit(root, "init");
  runGit(root, "config", "user.email", "fixture@example.com");
  runGit(root, "config", "user.name", "Fixture");
  runGit(root, "add", ".");
  runGit(root, "commit", "-m", "fixture baseline");
  if (projectId === "fixture") cpSync(root, template, { recursive: true, verbatimSymlinks: true });
  return root;
};

export const fakeOpenCode = `#!/usr/bin/env bun
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const own = dirname(fileURLToPath(import.meta.url));
const mode = existsSync(join(own, "mode"))
  ? readFileSync(join(own, "mode"), "utf8").trim()
  : "fix";
// Bounded test-only output injection: an ordered list of canonical provider
// response strings, consumed one per prompt. It replaces mode-derived output
// only when explicitly supplied by a case fixture; no production path reads it.
const outputsPath = join(own, "ordered-outputs.json");
const orderedOutputs = existsSync(outputsPath)
  ? JSON.parse(readFileSync(outputsPath, "utf8"))
  : null;
let outputTurn = 0;

if (args.length === 1 && args[0] === "--version") {
  console.log("opencode v2.4.4");
  process.exit(0);
}

if (
  args.length === 4 &&
  args[0] === "--standalone" &&
  args[1] === "auth" &&
  args[2] === "login"
) {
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
  process.exit(2);
}

const model = { providerID: "opencode", id: "glm-5.3-flash-free" };
const sessions = new Map();
let nextSession = 0;
let nextAssistant = 0;
let accountConnections = existsSync(join(own, "account-removed"))
  ? []
  : [{
      type: "credential",
      id: "credential_fixture",
      method: "oauth",
      label: "fixture@example.com",
    }];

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
    if (request.method === "GET" && url.pathname === "/api/plugin") {
      return json({ location: { directory: process.cwd() }, data: [{ id: "fixture", source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
    }
    if (request.method === "GET" && url.pathname === "/api/info") {
      return json({ version: "2.4.4" });
    }
    const accountIntegration = {
      id: "opencode",
      name: "OpenCode",
      methods: [{ id: "device", type: "oauth", name: "Device" }],
      connections: accountConnections,
    };
    if (request.method === "GET" && url.pathname === "/api/integration") {
      return json({ location: { directory: process.cwd() }, data: [accountIntegration] });
    }
    if (request.method === "GET" && url.pathname === "/api/integration/opencode") {
      return json({ location: { directory: process.cwd() }, data: accountIntegration });
    }
    const credentialMatch = /^\\/api\\/credential\\/([^/]+)$/.exec(url.pathname);
    if (credentialMatch && request.method === "DELETE") {
      const id = decodeURIComponent(credentialMatch[1]);
      const index = accountConnections.findIndex((connection) => connection.id === id);
      if (index < 0) return json({ message: "credential not found" }, 404);
      accountConnections.splice(index, 1);
      writeFileSync(join(own, "account-removed"), "removed");
      return new Response(null, { status: 204 });
    }
    if (request.method === "GET" && url.pathname === "/api/model") {
      return json({
        location: { directory: process.cwd() },
        data: [{ ...model, enabled: true }],
      });
    }
    if (request.method === "GET" && url.pathname === "/api/skill") {
      return json({ location: { directory: process.cwd() }, data: [] });
    }
    if (request.method === "GET" && url.pathname === "/api/mcp") {
      return json({ location: { directory: process.cwd() }, data: [] });
    }
    if (request.method === "POST" && url.pathname === "/api/session") {
      const body = await request.json();
      const id = "ses_" + (++nextSession);
      const session = {
        id,
        location: body.location ?? { directory: process.cwd() },
        time: { created: Date.now(), updated: Date.now() },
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
      session.model = body.model;
      return new Response(null, { status: 204 });
    }
    if (request.method === "PATCH" && suffix === "") {
      const body = await request.json();
      if (body.permissions !== undefined) session.permissions = body.permissions;
      return new Response(null, { status: 204 });
    }
    if (request.method === "GET" && suffix === "") {
      const { messages, ...info } = session;
      return json({ data: info });
    }
    if (request.method === "POST" && suffix === "prompt") {
      const body = await request.json();
      const text = String(body.text ?? "");
      let output;
      const delayedPrompt =
        ((mode === "stage-delay" || mode === "stage-complete-delay") &&
          text.includes("Order lifecycle stage:")) ||
        (mode === "stage-accepted-settlement" && text.includes("Order lifecycle stage: R1")) ||
        (mode === "noop-delay" && text.includes("Order execution role: BUILDER"));
      if (delayedPrompt) {
        writeFileSync(join(own, "provider-started"), "started");
        while (!existsSync(join(own, "provider-release"))) {
          await Bun.sleep(10);
        }
      }
      if (text.includes("Order execution role: BUILDER")) {
        if (mode === "noop" || mode === "noop-delay" || mode === "missing-evidence-BUILDER-noop") {
          output = '[{"tag":"TASK_ALREADY_SATISFIED","summary":"baseline already satisfies the signed task"}]';
        } else if (mode === "empty") {
          output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"no candidate produced","evidence":[]}]';
        } else if (mode === "checkpoint" || mode === "checkpoint-fail" || mode === "missing-evidence-BUILDER-checkpoint") {
          writeFileSync(join(process.cwd(), "src", "target.ts"), "needs-review\\n");
          output = '[{"tag":"GATE_CHECKPOINT_REQUESTED","gateId":"test"}]';
        } else if (mode === "checkpoint-outside") {
          writeFileSync(join(process.cwd(), "docs", "outside.ts"), "outside\\n");
          output = '[{"tag":"GATE_CHECKPOINT_REQUESTED","gateId":"test"}]';
        } else if (mode === "qa-repair") {
          writeFileSync(join(process.cwd(), "src", "target.ts"), "candidate\\n");
          output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"candidate prepared","evidence":[]}]';
        } else if (mode === "missing-evidence-REVIEWER-pass" || mode === "evidence-review-pass") {
          writeFileSync(join(process.cwd(), "src", "target.ts"), "fixed\\n");
          output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"candidate prepared","evidence":[]}]';
        } else if (mode === "bloat") {
          writeFileSync(join(process.cwd(), "src", "target.ts"), "fixed\\n");
          writeFileSync(join(process.cwd(), "src", "extra.ts"), "removable\\n");
          output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"candidate prepared","evidence":[]}]';
        } else if (mode === "checkpoint-unsigned") {
          output = '[{"tag":"GATE_CHECKPOINT_REQUESTED","gateId":"architecture"}]';
        } else {
          writeFileSync(join(process.cwd(), "src", "target.ts"), "needs-review\\n");
          output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"candidate prepared","evidence":[]}]';
        }
      } else if (text.includes("Coordinator checkpoint result:") && mode === "checkpoint-fail") {
        output = '[{"tag":"STAGE_BLOCKED","reason":"signed checkpoint failed","owningStage":"EXECUTION"}]';
      } else if (text.includes("Order execution role: REMEDIATOR")) {
        if (mode === "fix" || mode === "checkpoint" || mode === "qa-repair") {
          writeFileSync(join(process.cwd(), "src", "target.ts"), "fixed\\n");
        } else if (mode === "bloat") {
          rmSync(join(process.cwd(), "src", "extra.ts"), { force: true });
        }
        output = mode === "evidence-remediator-block"
          ? '[{"tag":"STAGE_BLOCKED","reason":"fixture terminal block","owningStage":"EXECUTION"}]'
          : '[{"tag":"AGENT_MESSAGE_FINAL","text":"repair attempted","evidence":[]}]';
      } else if (text.includes("Order execution role: REVIEWER")) {
        const target = readFileSync(join(process.cwd(), "src", "target.ts"), "utf8");
        const hasV4Inputs =
          text.includes("V4 reviewer inputs supplied by the coordinator:") &&
          text.includes("Exact resulting candidate diff:") &&
          text.includes("Mechanical validation events completed before V4:") &&
          text.includes('"tag":"VALIDATION_PASSED"') &&
          text.includes('"stage":"V3"');
        if (target === "fixed\\n" && hasV4Inputs && mode === "bloat" &&
            existsSync(join(process.cwd(), "src", "extra.ts"))) {
          output = '[{"tag":"REVIEW_PASSED","minimumChange":"CHANGE_BLOAT","minimumChangeSummary":"src/extra.ts is removable","evidence":[]}]';
        } else {
          output = target === "fixed\\n" && hasV4Inputs
            ? '[{"tag":"REVIEW_PASSED","minimumChange":"MINIMUM_SUFFICIENT","minimumChangeSummary":null,"evidence":[]}]'
            : '[{"tag":"REVIEW_FAILED","classification":"REVIEW_FAILURE","summary":"target still needs repair or V4 inputs are incomplete","evidence":[]}]';
        }
        const hasQa = text.includes("Immutable submitted QA events");
        if (mode === "qa-repair" && hasV4Inputs && !hasQa && target === "candidate\\n") {
          output = '[{"tag":"REVIEW_PASSED","minimumChange":"MINIMUM_SUFFICIENT","minimumChangeSummary":null,"evidence":[]}]';
        }
        const payload=JSON.parse(output)[0];
        if (mode === "qa-repair") {
          const prefix = "Canonical role-specific RunEventPayload JSON Schema: ";
          const schemaLine = text.split("\\n").find(line=>line.startsWith(prefix));
          const schema = JSON.parse(schemaLine.slice(prefix.length));
          const branch = schema.anyOf.find(item=>item.properties?.tag?.const===payload.tag);
          const offered = branch.properties.evidence.items?.anyOf?.map(item=>item.properties)
            .find(ref=>ref.relativePath.const.startsWith("validation/"));
          if (!offered) throw new Error("QA fixture lacks an exact offered validation reference");
          payload.evidence=[{relativePath:offered.relativePath.const,sha256:offered.sha256.const,mediaType:offered.mediaType.const}];
        }
        if (hasQa) {
          const eventsLine=text.split("\\n").find(line=>line.startsWith("[{")&&(line.includes('"tag":"SUBMIT"')||line.includes('"tag":"QA_REVIEW_REQUESTED"')));
          const submission=JSON.parse(eventsLine)[0];
          const ids=submission.event.findingIds??[submission.id];
          payload.qaAssessments=ids.map(findingId=>({findingId,verdict:payload.tag==="REVIEW_PASSED"?"SATISFIED":"FAIL_REPAIRABLE",rationale:"independent fixture review of "+target,evidence:payload.evidence}));
        }
        output=JSON.stringify([payload]);
      } else if (mode === "stage-durable-history") {
        writeFileSync(join(own, "durable-history-prompt"), text);
        output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"history captured for inspection","evidence":[]}]';
      } else if (mode === "stage-durable-complete") {
        output = text.includes("Human input:")
          ? '[{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]'
          : text.includes("Owning-stage durable decision evidence across attempts") &&
            text.includes("Use the canonical authority.") &&
            text.includes("Which authority governs?") &&
            text.includes("A new attempt, unrelated adoption or prior chat answer alone is not coverage")
            ? '[{"tag":"AGENT_MESSAGE_FINAL","text":"prior durable decision requires current coverage","evidence":[]}]'
            : '[{"tag":"HUMAN_INPUT_REQUESTED","category":"AUTHORITY_DECISION","question":"Which authority governs?"}]';
      } else if (mode === "stage-invalid-batch") {
        output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"one","evidence":[]},{"tag":"AGENT_MESSAGE_FINAL","text":"two","evidence":[]}]';
      } else if (mode === "stage-invalid-r1" || mode === "stage-bound-r1") {
        const bindingPath = join(own, "binding-id");
        const bindingId = existsSync(bindingPath)
          ? readFileSync(bindingPath, "utf8").trim()
          : "";
        output = JSON.stringify([{
          tag: "STAGE_COMPLETED",
          completion: { stage: "R1", outcome: "CONFIRMED" },
          artifactRefIds: bindingId.length === 0 ? [] : [bindingId],
        }]);
      } else if (mode === "stage-accepted-settlement") {
        if (text.includes("Order lifecycle stage: R1")) {
          const artifactId = readFileSync(join(own, "binding-id"), "utf8").trim();
          output = JSON.stringify([
            {tag:"AGENT_MESSAGE_FINAL",text:"The selected Research output and human accepted outcome are verified.",evidence:[]},
            {tag:"STAGE_COMPLETED",completion:{stage:"R1",outcome:"CONFIRMED"},artifactRefIds:[artifactId]},
          ]);
        } else {
          output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"Next-stage work remains awaiting review.","evidence":[]}]';
        }
      } else if (mode === "stage-empty-output" || mode === "stage-complete-delay") {
        output = '[{"tag":"STAGE_COMPLETED","completion":{"stage":"R1","outcome":"CONFIRMED"},"artifactRefIds":[]}]';
      } else if (mode === "stage-plan-complete") {
        const bindingPath = join(own, "binding-id");
        const bindingId = existsSync(bindingPath)
          ? readFileSync(bindingPath, "utf8").trim()
          : "";
        output = JSON.stringify([{
          tag: "STAGE_COMPLETED",
          completion: { stage: "PLAN", outcome: "ACCEPTED" },
          artifactRefIds: bindingId.length === 0 ? [] : [bindingId],
        }]);
      } else if (mode === "stage-r3-ready") {
        const bindingPath = join(own, "binding-id");
        const bindingId = existsSync(bindingPath)
          ? readFileSync(bindingPath, "utf8").trim()
          : "";
        output = JSON.stringify([{
          tag: "STAGE_COMPLETED",
          completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" },
          artifactRefIds: bindingId.length === 0 ? [] : [bindingId],
        }]);
      } else {
        output = '[{"tag":"AGENT_MESSAGE_FINAL","text":"ok","evidence":[]}]';
      }

      const checkpointEvidence = mode === "checkpoint" && text.includes("Coordinator checkpoint result:");
      if (checkpointEvidence) {
        const prefix = "Canonical role-specific RunEventPayload JSON Schema: ";
        const schemaLine = text.split("\\n").find(line=>line.startsWith(prefix));
        const schema = JSON.parse(schemaLine.slice(prefix.length));
        const payload = {tag:"AGENT_MESSAGE_FINAL",text:"checkpoint evidence consumed",evidence:[]};
        const branch = schema.anyOf.find(item=>item.properties?.tag?.const===payload.tag);
        const offered = branch.properties.evidence.items?.anyOf?.map(item=>item.properties).find(ref=>ref.relativePath.const.startsWith("validation/"));
        if (!offered) throw new Error("productive fixture lacks an exact offered validation reference");
        payload.evidence=[{relativePath:offered.relativePath.const,sha256:offered.sha256.const,mediaType:offered.mediaType.const}];
        output=JSON.stringify([payload]);
      }

      if (Array.isArray(orderedOutputs)) {
        const replacement = orderedOutputs[outputTurn];
        outputTurn += 1;
        if (typeof replacement === "string") output = replacement;
      }

      if (mode.startsWith("missing-evidence-")) {
        const targetRole = mode.split("-")[2];
        if (text.includes("Order execution role: " + targetRole)) {
          const payloads = JSON.parse(output);
          const evidence = [{relativePath:"src/target.ts",sha256:"sha256:"+"a".repeat(64),mediaType:"text/plain"}];
          const payload = payloads.find(event => Array.isArray(event.evidence));
          if (!payload) payloads.unshift({tag:"OBSERVATION_RECORDED",title:"unoffered",detail:"invalid",evidence});
          else payload.evidence = evidence;
          output = JSON.stringify(payloads);
        }
      }

      const now = Date.now();
      session.messages.push({
        id: body.id,
        type: "user",
        text,
        time: { created: now },
      });
      session.messages.push({
        id: "msg_assistant_" + (++nextAssistant),
        type: "assistant",
        agent: "build",
        model: session.model,
        time: { created: now, completed: now },
        content: [{ type: "text", text: output }],
      });
      session.messages.push({
        id: "msg_idle_" + nextAssistant,
        type: "idle",
        outcome: "succeeded",
        time: { created: now },
      });
      session.time.idle = Math.max(now, (session.time.idle ?? 0) + 1);
      session.time.updated = now;
      session.outcome = "succeeded";
      return json({ data: { id: body.id, type: "user", payload: { text } } });
    }
    if (request.method === "GET" && suffix === "context") {
      if ((mode === "stage-missing-proof" || mode === "stage-corrupt-proof") &&
          existsSync(join(own, "evidence-root"))) {
        const root = readFileSync(join(own, "evidence-root"), "utf8");
        const prompt = session.messages.findLast(message => message.type === "user");
        if (prompt && existsSync(root)) {
          for (const run of readdirSync(root)) {
            const turn = join(root, run, "provider", prompt.id);
            const prepared = join(turn, "prepared.json");
            if (existsSync(join(turn, "submitted.json")) && existsSync(prepared)) {
              if (mode === "stage-missing-proof") rmSync(prepared);
              else writeFileSync(prepared, "corrupted");
              rmSync(join(own, "evidence-root"));
              break;
            }
          }
        }
      }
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

export const createFakeOpenCode = (mode = "fix"): string => {
  const root = tempDir("order-daemon-opencode-");
  const binary = join(root, "opencode");
  writeFileSync(binary, fakeOpenCode, { mode: 0o755 });
  chmodSync(binary, 0o755);
  writeFileSync(join(root, "mode"), mode);
  return binary;
};

/** Bounded fixture: emit exactly the supplied canonical responses, in order,
 * at each real prompt boundary of an otherwise unchanged fake provider. */
export const createFakeOpenCodeWithOutputs = (
  outputs: readonly string[],
  mode = "fix",
): string => {
  const binary = createFakeOpenCode(mode);
  writeFileSync(
    join(dirname(binary), "ordered-outputs.json"),
    JSON.stringify(outputs),
  );
  return binary;
};

/** Inject one failure at the existing SQL read during exact provider confirmation.
 * Four capture lookups complete a no-repair turn's initial confirmation. A
 * fifth lookup proves entry to its subsequent controlling settlement check.
 * No production policy, confirmation or persistence function is replaced. */
export const providerEnvironment = (
  binary: string,
  stateRoot: string,
): Record<string, string> => ({
  PONTIVUS_ORDER_STATE_ROOT: stateRoot,
  PONTIVUS_ORDER_OPENCODE_BIN: binary,
  PONTIVUS_ORDER_OPENCODE_MODEL: "opencode/glm-5.3-flash-free",
});

/* ------------------------------------------------------------------------- *
 * S-06/a shared Project-scoped productive fixtures (P6 §35.12 v5/v3).        *
 *                                                                           *
 * Every productive OrderConfig below is built only through S-02/a's         *
 * buildOrderConfig; every saved instruction document is parsed/converted     *
 * through the S-01/S-02/a owners and validated by the canonical v3 schema.   *
 * There is no second test config builder, no installation-global model or    *
 * reference root and no implicit `order` Project. Protected historical       *
 * v4/v1/v2 preimages stay in their owning suites as legacy evidence and are  *
 * never reused as productive defaults here.                                  *
 * ------------------------------------------------------------------------- */

export const FIXTURE_PROJECT_A_ID: ProjectId = ProjectIdSchema.parse("project-a");
export const FIXTURE_PROJECT_B_ID: ProjectId = ProjectIdSchema.parse("project-b");

export const FIXTURE_MODEL_A: OpenCodeModelRef = {
  providerID: "opencode",
  id: "fixture-model-a",
};
export const FIXTURE_MODEL_B: OpenCodeModelRef = {
  providerID: "opencode",
  id: "fixture-model-b",
};
/** Not offered by the fake provider: A is unavailable while B stays productive. */
export const FIXTURE_MODEL_UNAVAILABLE: OpenCodeModelRef = {
  providerID: "opencode",
  id: "fixture-model-unavailable",
};

export const FIXTURE_PROMPT_OVERRIDE_ID = "change-r1";
export const FIXTURE_SKILL_OVERRIDE_ID = "research";
export const FIXTURE_METHOD_MARKDOWN_A = "# Project A method\n\nA-only effective prompt and skill bytes.\n";
export const FIXTURE_METHOD_MARKDOWN_B = "# Project B method\n\nB-only effective prompt and skill bytes.\n";

const shippedInstructionBytes = (): Uint8Array =>
  new Uint8Array(readFileSync(new URL("../resources/agent-instructions.json", import.meta.url)));

// The shipped document is already strict v3; parse it through the canonical
// current owner rather than a stopped legacy-adoption converter.
const baseV3Instructions = (): AgentInstructionsConfigV3 =>
  parseProjectAgentInstructionsConfig(shippedInstructionBytes());

export type TwoProjectConfigInput = Readonly<{
  repositoryRootA: string;
  repositoryRootB: string;
  referenceRootA?: readonly string[];
  referenceRootB?: readonly string[];
}>;

/** Canonical v5: two exact ProjectIds, each fenced to its own canonical Git root. */
export const buildTwoProjectOrderConfig = (input: TwoProjectConfigInput): OrderConfigV5 =>
  buildOrderConfig(
    [input.repositoryRootA, input.repositoryRootB],
    [
      {
        projectId: FIXTURE_PROJECT_A_ID,
        repositoryRoot: input.repositoryRootA,
        referenceRoots: input.referenceRootA ?? [],
      },
      {
        projectId: FIXTURE_PROJECT_B_ID,
        repositoryRoot: input.repositoryRootB,
        referenceRoots: input.referenceRootB ?? [],
      },
    ],
  );

/** Project A is not registered; Project B alone remains fully productive. */
export const buildProductiveBOrderConfig = (input: Readonly<{
  repositoryRootB: string;
  referenceRootB?: readonly string[];
}>): OrderConfigV5 =>
  buildOrderConfig([input.repositoryRootB], [
    {
      projectId: FIXTURE_PROJECT_B_ID,
      repositoryRoot: input.repositoryRootB,
      referenceRoots: input.referenceRootB ?? [],
    },
  ]);

/** Prior/rollback productive state: registered roots, no Project grants. */
export const buildPriorOrderConfig = (repositoryRoots: readonly string[]): OrderConfigV5 =>
  buildOrderConfig(repositoryRoots, []);

export type ProjectWorkflowInput = Readonly<{
  projectId: ProjectId;
  repositoryRoot: string;
  defaultModel: OpenCodeModelRef;
  assignmentModel: OpenCodeModelRef;
  methodMarkdown: string;
  skillMarkdown: string;
}>;

/** One exact Project's explicit v3 method/model row; no global selection. */
export const buildProjectWorkflowSettings = (input: ProjectWorkflowInput): ProjectWorkflowSettings =>
  ProjectWorkflowSettingsSchema.parse({
    projectId: input.projectId,
    repositoryRoot: input.repositoryRoot,
    defaultModel: input.defaultModel,
    assignmentOverrides: [
      {
        kind: "CHANGE",
        stage: "R1",
        role: "STAGE",
        qa: false,
        promptId: FIXTURE_PROMPT_OVERRIDE_ID,
        required: [FIXTURE_SKILL_OVERRIDE_ID],
        conditional: [],
      },
    ],
    assignmentModels: [
      {
        kind: "CHANGE",
        stage: "R1",
        role: "STAGE",
        qa: false,
        model: input.assignmentModel,
      },
    ],
    promptOverrides: [{ id: FIXTURE_PROMPT_OVERRIDE_ID, markdown: input.methodMarkdown }],
    skillOverrides: [{ id: FIXTURE_SKILL_OVERRIDE_ID, markdown: input.skillMarkdown }],
  });

export type TwoProjectInstructionsInput = Readonly<{
  repositoryRootA: string;
  repositoryRootB: string;
  methodMarkdownA?: string;
  methodMarkdownB?: string;
  defaultModelA?: OpenCodeModelRef;
  defaultModelB?: OpenCodeModelRef;
  assignmentModelA?: OpenCodeModelRef;
  assignmentModelB?: OpenCodeModelRef;
}>;

/** Saved v3 document with two independent Project rows (distinct model/method). */
export const buildTwoProjectInstructions = (input: TwoProjectInstructionsInput): AgentInstructionsConfigV3 =>
  AgentInstructionsConfigV3Schema.parse({
    ...baseV3Instructions(),
    projectSettings: [
      buildProjectWorkflowSettings({
        projectId: FIXTURE_PROJECT_A_ID,
        repositoryRoot: input.repositoryRootA,
        defaultModel: input.defaultModelA ?? FIXTURE_MODEL_A,
        assignmentModel: input.assignmentModelA ?? input.defaultModelA ?? FIXTURE_MODEL_A,
        methodMarkdown: input.methodMarkdownA ?? FIXTURE_METHOD_MARKDOWN_A,
        skillMarkdown: "# Project A skill\n\nA-only skill bytes.\n",
      }),
      buildProjectWorkflowSettings({
        projectId: FIXTURE_PROJECT_B_ID,
        repositoryRoot: input.repositoryRootB,
        defaultModel: input.defaultModelB ?? FIXTURE_MODEL_B,
        assignmentModel: input.assignmentModelB ?? input.defaultModelB ?? FIXTURE_MODEL_B,
        methodMarkdown: input.methodMarkdownB ?? FIXTURE_METHOD_MARKDOWN_B,
        skillMarkdown: "# Project B skill\n\nB-only skill bytes.\n",
      }),
    ],
  });

export type ProjectScopedFixtures = Readonly<{
  projectAId: ProjectId;
  projectBId: ProjectId;
  modelA: OpenCodeModelRef;
  modelB: OpenCodeModelRef;
  unavailableModel: OpenCodeModelRef;
  orderConfig: OrderConfigV5;
  priorOrderConfig: OrderConfigV5;
  instructions: AgentInstructionsConfigV3;
  methodMarkdownA: string;
  methodMarkdownB: string;
}>;

/** One shared bundle for the A/B cases: isolation, unavailable A with
 * productive B, rollback and stale/no-effect refusal. Consumed read-only by
 * S-06/b/c/d, S-03 and S-04; none of those owners rebuilds a v4/global
 * default. */
export const buildProjectScopedFixtures = (
  input: TwoProjectConfigInput & Partial<TwoProjectInstructionsInput>,
): ProjectScopedFixtures => {
  const instructionsInput: TwoProjectInstructionsInput = {
    repositoryRootA: input.repositoryRootA,
    repositoryRootB: input.repositoryRootB,
    ...(input.methodMarkdownA === undefined ? {} : { methodMarkdownA: input.methodMarkdownA }),
    ...(input.methodMarkdownB === undefined ? {} : { methodMarkdownB: input.methodMarkdownB }),
    ...(input.defaultModelA === undefined ? {} : { defaultModelA: input.defaultModelA }),
    ...(input.defaultModelB === undefined ? {} : { defaultModelB: input.defaultModelB }),
    ...(input.assignmentModelA === undefined ? {} : { assignmentModelA: input.assignmentModelA }),
    ...(input.assignmentModelB === undefined ? {} : { assignmentModelB: input.assignmentModelB }),
  };
  return {
    projectAId: FIXTURE_PROJECT_A_ID,
    projectBId: FIXTURE_PROJECT_B_ID,
    modelA: FIXTURE_MODEL_A,
    modelB: FIXTURE_MODEL_B,
    unavailableModel: FIXTURE_MODEL_UNAVAILABLE,
    orderConfig: buildTwoProjectOrderConfig(input),
    priorOrderConfig: buildPriorOrderConfig([input.repositoryRootA, input.repositoryRootB]),
    instructions: buildTwoProjectInstructions(instructionsInput),
    methodMarkdownA: input.methodMarkdownA ?? FIXTURE_METHOD_MARKDOWN_A,
    methodMarkdownB: input.methodMarkdownB ?? FIXTURE_METHOD_MARKDOWN_B,
  };
};


// Use the installed authority reader on a clean immutable candidate. Generate
// and verify its exact catalog once per suite, outside the working tree.
// Uncommitted source must run in place so tests never exercise stale HEAD.
const preparedScenario = (modulePath: string): string => {
  const source = process.cwd();
  ensureFixtureDist();
  if (runGit(source, "status", "--porcelain", "--untracked-files=normal") !== "") return modulePath;
  const commit = runGit(source, "rev-parse", "HEAD");
  const root = join(fixtureCache(), commit);
  if (!existsSync(root)) {
    const staging = mkdtempSync(join(fixtureCache(), "candidate-"));
    const archive = join(fixtureCache(), commit + ".tar");
    try {
      execFileSync("git", ["archive", "--format=tar", "--output=" + archive, commit]);
      execFileSync("tar", ["-xf", archive, "-C", staging]);
      symlinkSync(join(source, "node_modules"), join(staging, "node_modules"), "dir");
      cpSync(join(source, "dist"), join(staging, "dist"), { recursive: true, verbatimSymlinks: true });
      execFileSync("bun", ["scripts/generate-authority-catalog.ts", "generate", source, staging, commit]);
      execFileSync("bun", ["scripts/generate-authority-catalog.ts", "verify", staging, commit]);
      if (runGit(source, "rev-parse", "HEAD") !== commit) throw new Error("Scenario candidate changed during setup");
      renameSync(staging, root);
    } finally {
      rmSync(archive, { force: true });
    }
  }
  return join(root, "tests", basename(modulePath));
};

// One lazy Bun child per suite. A crash invalidates the child, never a later case.
export const scenarioRunner = <Name extends string>(modulePath: string) => {
  const start = () => {
    const entry = preparedScenario(modulePath);
    const child = spawn("bun", [entry, "--suite"], { stdio: "pipe" });
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })[Symbol.asyncIterator]();
    const closed = once(child, "close").catch((error: unknown) => [String(error)]);
    let diagnostic = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => { diagnostic = (diagnostic + chunk).slice(-16384); });
    child.stdin.on("error", () => child.kill());
    return { child, entry, lines, closed, diagnostic: () => diagnostic };
  };
  let worker: ReturnType<typeof start> | undefined;
  let busy = false;
  afterAll(async () => {
    if (!worker) return;
    worker.child.stdin.end();
    worker.child.kill();
    await worker.closed;
    worker = undefined;
  });
  return async <T>(name: Name, args: readonly string[] = [], environment: Record<string, string> = {}): Promise<T> => {
    if (busy) throw new Error("Concurrent daemon scenarios are not supported");
    const active = worker ??= start();
    busy = true;
    try {
      if (active.entry !== modulePath && existsSync(join(process.cwd(), "dist/index.html"))) {
        const dist = join(dirname(active.entry), "..", "dist");
        if (!existsSync(dist)) cpSync(join(process.cwd(), "dist"), dist, { recursive: true });
      }
      active.child.stdin.write(JSON.stringify({ name, args, environment }) + "\n");
      let payload = "";
      for (;;) {
        const line = await active.lines.next();
        if (line.done) {
          const status = await active.closed;
          throw new Error(name + " exited " + status.join("/") + ": " + active.diagnostic());
        }
        if (line.value === "ORDER_SCENARIO_DONE") break;
        payload += line.value + "\n";
      }
      const value: unknown = JSON.parse(payload);
      if (typeof value !== "object" || value === null || (Array.isArray(value) && name !== "signed-context")) {
        throw new TypeError(name + " did not return a canonical fact object");
      }
      return value as T;
    } catch (error) {
      active.child.kill();
      await active.closed;
      worker = undefined;
      throw error;
    } finally {
      busy = false;
    }
  };
};
