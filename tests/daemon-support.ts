import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach } from "vitest";

import { stageTemplateForSchema } from "../src/core/work-item-source.ts";

const temporary: string[] = [];
let distOwned = false;

export const tempDir = (prefix: string): string => {
  const value = mkdtempSync(join(tmpdir(), prefix));
  temporary.push(value);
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

export const createRepository = (projectId = "fixture"): string => {
  const root = tempDir("order-daemon-repo-");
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
export const evidenceConfirmationFault = (
  role: "STAGE" | "BUILDER" | "REVIEWER" | "REMEDIATOR",
  kind: "sqlite" | "missing" | "corrupt" | "nonregular" | "unreadable",
  lookup: 1 | 5,
  target: "prepared" | "nested-qa" = "prepared",
): string => `
  const evidenceFaultFs = await import("node:fs");
  const awaitPathForQaEvidence = (await import("node:path")).join((await import("node:path")).dirname(runtime.environment.PONTIVUS_ORDER_OPENCODE_BIN),"qa-evidence-ref.json");
  const originalEvidenceQuery = database.query.bind(database);
  let evidenceFaultCount = 0;
  let evidenceFaultObserved = null;
  let evidenceFaultOriginal = null;
  Error.stackTraceLimit = 40;
  database.query = (statement) => {
    const query = originalEvidenceQuery(statement);
    if (!statement.startsWith("SELECT id, runId, sequence, occurredAt, eventJson FROM runEvents WHERE runId") ||
        !new Error().stack.includes("providerCaptureAtPath") ||
        !new Error().stack.includes("readConfirmedProviderTurnEvidence")) return query;
    return { all: (...args) => {
      const rows = query.all(...args);
      if (evidenceFaultObserved !== null) return rows;
      const owner = originalEvidenceQuery("SELECT role FROM runs WHERE id=?1").get(args[0]);
      if (owner?.role !== ${JSON.stringify(role)}) return rows;
      const diagnostic = rows.map(row=>JSON.parse(row.eventJson)).flatMap(event=>
        event.tag==="PROVIDER_DIAGNOSTICS_RECORDED" ? event.evidence : [])
        .findLast(ref=>ref.relativePath.endsWith("/diagnostic.json"));
      if (!diagnostic) return rows;
      evidenceFaultCount++;
      if (evidenceFaultCount !== ${lookup}) return rows;
      const diagnosticPath = rt.statePaths(runtime.stateRoot).evidence+"/"+args[0]+"/"+diagnostic.relativePath;
      const record = JSON.parse(evidenceFaultFs.readFileSync(diagnosticPath,"utf8"));
      if (record.outcome!=="SUCCEEDED"||record.formatRepairAttempted)
        throw new Error("Fault fixture did not reach a successful un-repaired turn");
      let prepared = diagnosticPath.replace(/diagnostic\\.json$/, "prepared.json");
      let nested = null;
      if (${JSON.stringify(target)} === "nested-qa") {
        const path = awaitPathForQaEvidence;
        nested = JSON.parse(evidenceFaultFs.readFileSync(path,"utf8"));
        if (nested.promptId !== record.promptId || !nested.ref.relativePath.startsWith("validation/"))
          throw new Error("Nested evidence does not identify the current productive turn");
        const offered = rows.map(row=>JSON.parse(row.eventJson)).flatMap(event=>event.evidence??[]);
        if (!offered.some(ref=>ref.relativePath===nested.ref.relativePath&&ref.sha256===nested.ref.sha256&&ref.mediaType===nested.ref.mediaType))
          throw new Error("Nested evidence is not a coordinator-produced reference");
        prepared=rt.statePaths(runtime.stateRoot).evidence+"/"+args[0]+"/"+nested.ref.relativePath;
        if (rt.sha256(evidenceFaultFs.readFileSync(prepared))!==nested.ref.sha256)
          throw new Error("Nested evidence was not intact at the final confirmation boundary");
      }
      evidenceFaultObserved = {runId:args[0],lookup:evidenceFaultCount,kind:${JSON.stringify(kind)},outcome:record.outcome,nested};
      evidenceFaultOriginal = {path:prepared,bytes:evidenceFaultFs.readFileSync(prepared)};
      switch (${JSON.stringify(kind)}) {
        case "sqlite": throw Object.assign(new Error("injected evidence database read"),{name:"SQLiteError",code:"SQLITE_IOERR"});
        case "missing": evidenceFaultFs.unlinkSync(prepared); break;
        case "corrupt": evidenceFaultFs.writeFileSync(prepared,"corrupt"); break;
        case "nonregular": evidenceFaultFs.unlinkSync(prepared); evidenceFaultFs.mkdirSync(prepared); break;
        case "unreadable": evidenceFaultFs.chmodSync(prepared,0); break;
      }
      return rows;
    }};
  };
`;

export const bunEval = (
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

export const providerEnvironment = (
  binary: string,
  stateRoot: string,
): Record<string, string> => ({
  PONTIVUS_ORDER_STATE_ROOT: stateRoot,
  PONTIVUS_ORDER_OPENCODE_BIN: binary,
  PONTIVUS_ORDER_OPENCODE_MODEL: "opencode/glm-5.3-flash-free",
});

/** Source injected into a `bunEval` script that already defined `runtime` as a
 * coordinator runtime. Starts a real authenticated loopback daemon and returns
 * `send(method, path, body, extraHeaders)` browser-equivalent helpers. It never
 * calls a production command directly: every command travels through the live
 * HTTP server. The caller must `await http.stop()` in its `finally`. */
export const daemonHttpHarness = (): string => `
const daemonServer = await import("./src/daemon/server.ts");
const daemonRuntimeOwner = await import("./src/daemon/runtime.ts");
const httpProbe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("probe") });
const httpPort = httpProbe.port;
await httpProbe.stop(true);
const daemonToken = "a".repeat(64);
const httpOwner = daemonRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
const http = daemonServer.startDaemonServer(httpOwner, daemonToken, daemonServer.resolveDaemonBind("127.0.0.1:" + httpPort));
const minted = await fetch(http.bind.origin + "/api/auth/connect-token", {
  method: "POST",
  headers: { authorization: "Bearer " + daemonToken, "content-type": "application/json" },
  body: "{}",
});
const connectBody = await minted.json();
const connected = await fetch(http.bind.origin + "/connect?token=" + connectBody.token, { redirect: "manual" });
const sessionCookie = connected.headers.get("set-cookie").split(";")[0];
const send = (method, path, body, extra) => {
  const isRead = method === "GET" || method === "HEAD";
  return fetch(http.bind.origin + path, {
    method,
    headers: { cookie: sessionCookie, origin: http.bind.origin, ...(isRead ? {} : { "content-type": "application/json" }), ...(extra ?? {}) },
    ...(isRead ? {} : { body: typeof body === "string" ? body : JSON.stringify(body ?? {}) }),
  });
};
`;

export const seedCandidateScript = (
  repository: string,
  state: string,
  planMarkdown: string | null = null,
  criterionRef: string | null = null,
  realPatch = false,
): string => `
${seedSignoffScript(repository, state, "", "human", "change-v1", planMarkdown)}
const fs = await import("node:fs");
const execution = await import("./src/daemon/execution.ts");
const qaSettlement = await import("./src/daemon/qa-settlement.ts");
const runEvidence = await import("./src/daemon/run-evidence.ts");
const candidateVerification = await import("./src/core/candidate-verification.ts");
const task = (await coord.listExecutionTasks(runtime, work))[0];
sql.setExecutionTaskState(database, task.id, "RUNNING");
const running = { ...task, state: "RUNNING" };
const workItem = coord.getWorkItem(runtime, work);
const ordinary = await approvalAuthority.approvalContext(runtime, approval, running, "BUILDER");
const builder = execution.createExecutionRun(runtime, workItem, running, approval, "BUILDER", null, ordinary.contextHash);
let patchBytes = new TextEncoder().encode("patch");
if (${JSON.stringify(realPatch)}) {
  const repo = await import("./src/shell/repository.ts");
  const workspace = await import("./src/shell/candidate-workspace.ts");
  const path = runtime.stateRoot + "/fixture-candidate-capture";
  await repo.createFreshCheckout(repositoryRoot, path, approval.baselineCommit);
  try {
    fs.writeFileSync(path+"/src/target.ts", "fixed\\n");
    const capture = await workspace.captureCandidate(path);
    patchBytes = capture.patch;
  } finally { fs.rmSync(path, {recursive:true,force:true}); }
}
const patch = runEvidence.writeRunEvidence(runtime, builder.id, "candidate/patch.diff", patchBytes, "text/x-diff");
const candidateState = runStore.appendRunEvent(runtime, builder.id, { tag: "CANDIDATE_STATE_RECORDED", patch, changedPaths: ["src/target.ts"] });
runStore.updateRun(runtime, builder.id, { status: "COMPLETED", endedAt: timestamp });
const ordinaryReview = await approvalAuthority.approvalContext(runtime, approval, running, "REVIEWER");
const reviewer = execution.createExecutionRun(runtime, workItem, running, approval, "REVIEWER", candidateState.id, ordinaryReview.contextHash);
const criterionRef = ${JSON.stringify(criterionRef)};
let criterionEvidence = [];
if (criterionRef !== null) {
  const gate = runEvidence.writeRunEvidence(runtime, reviewer.id, "validation/v3-gate-1-test.json",
    new TextEncoder().encode(JSON.stringify({ gateId: "test", exitCode: 0, timedOut: false, cancelled: false,
      stdout: "fixture verification passed", stderr: "" })), "application/json");
  criterionEvidence = [runEvidence.writeRunEvidence(runtime, reviewer.id, "validation/independent-review.txt",
    new TextEncoder().encode("Independent assessment of " + criterionRef + " against the fixture candidate and gate result."),
    "text/plain")];
  runStore.appendRunEvent(runtime, reviewer.id, { tag: "GATE_PASSED", gateId: "test", evidence: [gate] });
}
const validations = [];
for (const stage of ["V0","V1","V2","V3","V4","V5","V6","V7"]) {
  if (stage === "V4") runStore.appendRunEvent(runtime, reviewer.id, { tag: "REVIEW_PASSED", minimumChange: "MINIMUM_SUFFICIENT", minimumChangeSummary: null, evidence: criterionEvidence });
  validations.push(runStore.appendRunEvent(runtime, reviewer.id, { tag: "VALIDATION_PASSED", stage, evidence: [] }));
}
const member = runStore.appendRunEvent(runtime, reviewer.id, { tag: "CANDIDATE_RECORDED", candidateStateEventId: candidateState.id, validationEventIds: validations.map(value => value.id) });
runStore.updateRun(runtime, reviewer.id, { status: "COMPLETED", terminalClassification: "CANDIDATE_DONE", endedAt: timestamp });
sql.setExecutionTaskState(database, task.id, "CANDIDATE_DONE");
const members = [[task.id, member.id]];
for (const noOpTask of (await coord.listExecutionTasks(runtime, work)).filter(value => value.id !== task.id)) {
  sql.setExecutionTaskState(database, noOpTask.id, "RUNNING");
  const noOpRunning = {...noOpTask, state:"RUNNING"};
  const context = await approvalAuthority.approvalContext(runtime,approval,noOpRunning,"BUILDER");
  const noOpRun = execution.createExecutionRun(runtime,workItem,noOpRunning,approval,"BUILDER",null,context.contextHash);
  const noOp = runStore.appendRunEvent(runtime,noOpRun.id,{tag:"TASK_ALREADY_SATISFIED",summary:"fixture baseline already satisfies the second signed task"});
  runStore.updateRun(runtime,noOpRun.id,{status:"COMPLETED",terminalClassification:"ALREADY_SATISFIED",endedAt:timestamp});
  sql.setExecutionTaskState(database,noOpTask.id,"ALREADY_SATISFIED");
  members.push([noOpTask.id,noOp.id]);
}
members.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
const hash = rt.sha256Text(candidateVerification.candidateMembershipCanonicalJson(approval.id, members));
const append = (sequence, event) => {
  const value = { id: rt.newCandidateReviewEventId(), approvalId: approval.id, sequence, occurredAt: timestamp, actor: null, event };
  sql.storeCandidateReviewEvent(database, value);
  return value;
};
const opened = append(1, { tag: "OPENED", candidateHash: hash });
sql.updateWorkItemLifecycle(database, work, { stage: "AWAITING_ACCEPTANCE", status: "ACTIVE", outcome: null });
const patchPath = rt.statePaths(runtime.stateRoot).evidence + "/" + builder.id + "/candidate/patch.diff";
`;

export const seedSignoffScript = (
  repositoryRoot: string,
  stateRoot: string,
  beforeSignoff = "",
  approvedBy = "human",
  schemaId: "change-v1" | "change-v2" = "change-v1",
  planMarkdown: string | null = null,
): string => {
  const workItemRoot = join(repositoryRoot, "docs", "order", "work-items");
  mkdirSync(workItemRoot, { recursive: true });
  return `var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

  const sql = await import("./src/shell/sqlite.ts");
  const sourceCore = await import("./src/core/work-item-source.ts");
  const sourceShell = await import("./src/shell/work-item-source.ts");
  const rt = await import("./src/shell/runtime.ts");
  const repo = await import("./src/shell/repository.ts");
  const coord = await import("./src/daemon/coordinator.ts");
  const authority = await import("./src/daemon/authority.ts");
  const runStore = await import("./src/daemon/run.ts");

  const database = sql.openOrderDatabase(${JSON.stringify(stateRoot)});
  const repositoryRoot = ${JSON.stringify(repositoryRoot)};
  const runtime = coord.createCoordinatorRuntime(
    database,
    ${JSON.stringify(stateRoot)},
    process.env,
    {
      version: 4,
      model: { providerID: "opencode", id: "glm-5.3-flash-free" },
      repositoryRoots: [repositoryRoot],
      referenceRoots: [],
    },
  );
  const work = "work_11111111-1111-4111-8111-111111111111";
  const timestamp = "2026-11-11T04:00:00.000Z";

  const sourceMarkdown = sourceCore.renderWorkItemSourceMarkdown(
    {
      formatVersion: 1,
      id: work,
      projectId: "fixture",
      concernIds: ["shell"],
      schemaId: ${JSON.stringify(schemaId)},
    },
    "fixture",
  );
  const createdSource = sourceShell.createWorkItemSourceFile(
    repositoryRoot,
    "docs/order/work-items",
    work,
    sourceMarkdown,
  );
  const source = sourceShell.readWorkItemSource(
    repositoryRoot,
    createdSource.path,
  );
  const stagePaths = ${
    schemaId === "change-v2"
      ? `Object.fromEntries(["R1", "R2", "DESIGN", "PLAN", "R3"].map((stage) => [stage, sourceCore.workItemDocumentPath("docs/order/work-items", work, stage)]))`
      : JSON.stringify({
          R1: "docs/r1.md",
          R2: "docs/r2.md",
          DESIGN: "docs/design.md",
          PLAN: "docs/plan.md",
          R3: "docs/r3.md",
        })
  };
  ${
    schemaId === "change-v2"
      ? `for (const [stage, markdown] of Object.entries(${JSON.stringify({
          R1: currentV2StageFixture("R1"),
          R2: currentV2StageFixture("R2"),
          DESIGN: currentV2StageFixture("DESIGN"),
          PLAN: planMarkdown ?? vacuousCurrentV2Plan,
          R3: currentV2StageFixture("R3"),
        })})) await Bun.write(repositoryRoot + "/" + stagePaths[stage], markdown);`
      : planMarkdown === null
        ? ""
        : `await Bun.write(repositoryRoot + "/docs/plan.md", ${JSON.stringify(planMarkdown)});`
  }
  for (const argv of [
    ["git", "add", "--", createdSource.path${schemaId === "change-v2" ? ", ...Object.values(stagePaths)" : planMarkdown === null ? "" : ', "docs/plan.md"'}],
    ["git", "commit", "-qm", "seed WorkItem source"],
  ]) {
    const result = Bun.spawnSync(argv, {
      cwd: repositoryRoot,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (result.exitCode !== 0) {
      throw new TypeError(
        "failed to commit WorkItem source fixture: " +
          new TextDecoder().decode(result.stderr),
      );
    }
  }
  const baseline = await repo.resolveHeadCommit(repositoryRoot);
  sql.storeWorkItem(database, {
    id: work,
    projectId: "fixture",
    repositoryRoot,
    title: source.title,
    origin: "DISCOVERED",
    schemaId: source.metadata.schemaId,
    sourcePath: source.path,
    sourceSha256: source.sha256,
    derivedFromWorkItemId: null,
    stage: "AWAITING_SIGNOFF",
    status: "ACTIVE",
    outcome: null,
    concernIds: source.metadata.concernIds,
    createdAt: timestamp,
  });

  const seedWorkItem = coord.getWorkItem(runtime, work);
  const outputs = {
    R1: await authority.currentFileArtifact(runtime, seedWorkItem, stagePaths.R1, "R1", "P1"),
    R2: await authority.currentFileArtifact(runtime, seedWorkItem, stagePaths.R2, "R2", "P3"),
    DESIGN: await authority.currentFileArtifact(runtime, seedWorkItem, stagePaths.DESIGN, "DESIGN", "P6"),
    PLAN: await authority.currentFileArtifact(runtime, seedWorkItem, stagePaths.PLAN, "PLAN", "P7"),
    R3: await authority.currentFileArtifact(runtime, seedWorkItem, stagePaths.R3, "R3", "P7"),
  };

  const conform = async (stage, output) => {
    const state = await authority.resolveStageContextState(runtime, seedWorkItem, stage, true, output);
    if (state.staleStage !== null) throw new TypeError("fixture upstream context is stale: " + state.staleStage);
    const context = state.context;
    const run = runStore.insertRun(runtime, {
      id: rt.newRunId(),
      workItemId: work,
      executionTaskId: null,
      stage,
      mode: "INTERACTIVE",
      role: "STAGE",
      triggerEventId: null,
      status: "COMPLETED",
      attempt: runStore.nextAttempt(runtime, work, stage, null),
      baselineCommit: baseline,
      contextHash: context.contextHash,
      providerSessionId: null,
      terminalClassification: null,
      startedAt: timestamp,
      endedAt: timestamp,
    });
    sql.withTransaction(database, () => {
      for (const dependency of context.artifacts) {
        if (dependency.id !== output.id) {
          sql.storeArtifactDependency(database, output.id, dependency.id);
        }
      }
      runStore.appendRunEvent(runtime, run.id, {
        tag: "STAGE_COMPLETED",
        completion: { stage, outcome: stage === "R1" ? "CONFIRMED" : stage === "R3" ? "READY_FOR_SIGNOFF" : "ACCEPTED" },
        artifactRefIds: [output.id],
      });
      runStore.appendRunEvent(runtime, run.id, {
        tag: "CONFORMANCE_PASSED",
        stage,
        outputArtifactRefIds: [output.id],
        contextHash: context.contextHash,
        evidence: [],
      });
    });
  };

  await conform("R1", outputs.R1);
  await conform("R2", outputs.R2);
  await conform("DESIGN", outputs.DESIGN);
  await conform("PLAN", outputs.PLAN);
  await conform("R3", outputs.R3);

  ${beforeSignoff}

  const prepared = await approvalAuthority.computeSignoffPackage(runtime, work);
  const approval = await approvalAuthority.signOffWorkItem(
    runtime,
    work,
    prepared.packageHash,
    ${JSON.stringify(approvedBy)},
  );
`;
};
