/**
 * Bun-only scenario child for the OpenCode shell/account/setup proofs. Every
 * value printed as JSON is a canonical fact, rule, diagnostic or id read back
 * from production code or the local fixture files; no server, database handle,
 * runtime or provider object crosses the process boundary. The Node-hosted
 * vitest parent keeps the case identities and every assertion, while this
 * module performs the real provider transport, admission, permission and
 * installer effects inside one Bun process.
 *
 * The fake provider binary is a real provider fixture input created by the
 * parent; its Bun.serve implementation intentionally stays in the parent test.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Database } from "bun:sqlite";

import type { PermissionRule } from "@opencode/client";
import {
  type AdmittedArtifactProposalTuple,
  AdmittedArtifactProposalTupleSchema,
  type ArtifactRef,
  ArtifactRefSchema,
  type EvidenceRef,
  EvidenceRefSchema,
  type ExecutionTask,
  ExecutionTaskSchema,
  type OpenCodeModelRef,
  OpenCodeModelRefSchema,
  type ProviderDiagnosticRecord,
  type Run,
  type RunEventPayload,
  type RunEventId,
} from "../src/core/contracts.ts";
import * as cli from "../src/cli.ts";
import * as daemonAccounts from "../src/daemon/opencode-account.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import * as cfg from "../src/shell/config.ts";
import * as account from "../src/shell/opencode-account.ts";
import * as opencode from "../src/shell/opencode.ts";
import * as turn from "../src/shell/opencode-turn.ts";
import { loadValidatedProjectManifest } from "../src/shell/project.ts";
import { readWorkingTreeFile } from "../src/shell/repository.ts";
import { repositoryLocalIdentity } from "../src/shell/documentation-git.ts";
import { sha256, statePaths } from "../src/shell/runtime.ts";
import * as setup from "../src/shell/setup.ts";
import { openOrderDatabase } from "../src/shell/sqlite.ts";

type ScenarioArgs = readonly string[];
const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};
const requireBinary = (): string => {
  const value = process.env.PONTIVUS_ORDER_OPENCODE_BIN;
  if (value === undefined) throw new TypeError("missing pinned OpenCode binary");
  return value;
};

const MODEL: OpenCodeModelRef = OpenCodeModelRefSchema.parse({
  providerID: "opencode",
  id: "glm-5.3-flash-free",
});
const RUN: Pick<Run, "id" | "contextHash"> = {
  id: "run_11111111-1111-4111-8111-111111111111",
  contextHash: `sha256:${"a".repeat(64)}`,
};
const SECOND_RUN: Pick<Run, "id" | "contextHash"> = {
  id: "run_33333333-3333-4333-8333-333333333333",
  contextHash: `sha256:${"b".repeat(64)}`,
};
const TRIGGER = "event_22222222-2222-4222-8222-222222222222";
const SECOND_TRIGGER = "event_44444444-4444-4444-8444-444444444444";
const PROMPT = "Return the canonical event array.";

const TASK = ExecutionTaskSchema.parse({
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
});

/** Full canonical ArtifactRef carrying the exact bytes identity the old
 * injected programs supplied as a partial object. */
const instructionRef = (workspace: string, repositoryPath: "AGENTS.md" | "nested/AGENTS.md" = "AGENTS.md"): ArtifactRef =>
  ArtifactRefSchema.parse({
    id: "artifact_11111111-1111-4111-8111-111111111111",
    workItemId: "work_11111111-1111-4111-8111-111111111111",
    repositoryPath,
    role: "R1",
    authorityLayer: "P1",
    sha256: sha256(readWorkingTreeFile(workspace, repositoryPath)),
    gitCommit: null,
  });

const admitStage = async (state: string, workspace: string) =>
  opencode.admitProductiveOpenCode(
    state,
    workspace,
    MODEL,
    process.env,
    "STAGE",
    null,
    [instructionRef(workspace)],
    [],
  );

type DiagnosticProjection = {
  providerId: string;
  modelId: string;
  providerSessionId: string;
  promptId: string;
  outcome: string;
  failurePhase: string | null;
  formatRepairAttempted: boolean;
  formatRepairSucceeded: boolean | null;
  exceptionMessage: string | null;
};

const diagnosticProjection = (record: ProviderDiagnosticRecord): DiagnosticProjection => ({
  providerId: record.providerId,
  modelId: record.modelId,
  providerSessionId: record.providerSessionId,
  promptId: record.promptId,
  outcome: record.outcome,
  failurePhase: record.failurePhase,
  formatRepairAttempted: record.formatRepairAttempted,
  formatRepairSucceeded: record.formatRepairSucceeded,
  exceptionMessage: record.exceptionMessage,
});

/** Canonical projections printed by the scenarios. They are derived results
 * read back from production; no runtime or transport object crosses out. */
type ConfigProjection = {
  version: number;
  model: { providerID: string; id: string } | null;
  repositoryRoots: readonly string[];
  referenceRoots: readonly string[];
};
type ManifestProjection = {
  projectId: string;
  authority: {
    p1: readonly string[];
    p2: readonly string[];
    p3: readonly string[];
    p4: readonly string[];
    p5: readonly string[];
    p6: readonly string[];
  };
};

export type ScenarioOutputs = {
  environment: { env: Readonly<Record<string, string>> };
  "agent-fence": { systemRejected: boolean; unresolvedRejected: boolean; mutationRejected: boolean };
  "agent-bytes": { matched: boolean; mismatchRejected: boolean; absentRejected: boolean };
  permissions: readonly PermissionRule[];
  mcp: { rejected: readonly (string | null)[]; normalized: readonly string[]; rules: readonly PermissionRule[] };
  models: readonly OpenCodeModelRef[];
  "account-readiness": readonly unknown[];
  "real-account": readonly unknown[];
  "account-ownership": {
    competingStart: string | null;
    competingRename: string | null;
    competingCancel: string | null;
    oldRefused: string | null;
    singleOwner: boolean;
    pending: string;
    terminal: string;
    terminalId: boolean;
    released: boolean;
    nextStillOwned: boolean;
    distinctAttempts: boolean;
    finalControls: number;
    labels: readonly string[];
  };
  accounts: {
    initial: ReadonlyArray<{ id: string; active: boolean }>;
    after: ReadonlyArray<{ id: string; active: boolean }>;
    afterNonActiveRemoval: ReadonlyArray<{ id: string; active: boolean }>;
    afterActiveRemoval: ReadonlyArray<{ id: string; active: boolean }>;
    afterFinalRemoval: ReadonlyArray<{ id: string; active: boolean }>;
    login: { providerAttemptId: string; authorizationUrl: string; instructions: string; expiresAt: string };
    pending: unknown;
    exposedKeys: readonly string[];
  };
  "external-directory": { stage: readonly PermissionRule[]; reviewer: readonly PermissionRule[]; builder: readonly PermissionRule[] };
  "productive-turn": {
    promptId: string;
    events: readonly RunEventPayload[];
    model: unknown;
    diagnostics: DiagnosticProjection | null;
    diagnosticStderr: string | null;
    permissions: readonly PermissionRule[];
    exposedKeys: readonly string[];
  };
  "transport-fence": { diagnostic: DiagnosticProjection | null; failure: string | null };
  "capture-fence": {
    captures: readonly string[];
    missingCapture: string | null;
    missingNoPrompt: boolean;
    rejectedCapture: string | null;
    rejectedNoPrompt: boolean;
    delayedNoPrompt: boolean;
    diagnostic: DiagnosticProjection | null;
    failure: string | null;
  };
  "late-retirement": {
    captures: readonly string[];
    admittedModels: readonly OpenCodeModelRef[];
    diagnostic: DiagnosticProjection | null;
    failure: string | null;
  };
  repair: {
    events: readonly RunEventPayload[];
    diagnostics: DiagnosticProjection | null;
    permissions: readonly PermissionRule[];
    userPrompts: number;
  };
  diagnostics: { diagnostics: DiagnosticProjection | null; stderrText: string | null; failure: string | null };
  quota: { diagnostics: { exceptionMessage: string | null } | null; failure: string | null };
  "terminal-failure": {
    first: readonly RunEventPayload[] | null;
    failure: string | null;
    diagnostics: readonly DiagnosticProjection[];
  };
  "evidence-contract": ReadonlyArray<{
    role: string;
    offered: number;
    same: boolean;
    admitted: boolean;
    empty: boolean;
    exact: boolean;
    refused: boolean;
    historical: boolean;
  }>;
  "proposal-stage": {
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
  "proposal-execution": {
    builderTags: readonly string[];
    reviewerTags: readonly string[];
    remediatedTags: readonly string[];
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
  "failure-detail": { exact: string; generic: string; messageOnly: string };
  "guided-login": { result: { exitCode: number }; record: { argv: readonly string[]; cwd: string; OPENCODE_DB: string } };
  setup: {
    first: number;
    second: number;
    config: ConfigProjection;
    stdout: readonly string[];
    repaired: number;
    repairPrompts: readonly string[];
    ambiguousBefore: unknown;
    ambiguousAfter: unknown;
    ambiguousError: string;
    invalidBefore: unknown;
    invalidAfter: unknown;
    invalidError: string;
    repairedIdentity: unknown;
    cancelled: number;
    cancelledIdentity: unknown;
    bothRepaired: number;
    bothIdentity: unknown;
    retainedConfig: ConfigProjection;
  };
  "v3-migration": {
    code: number;
    config: ConfigProjection;
    stdout: readonly string[];
  };
  "exact-v1": {
    code: number;
    created: readonly { path: string; identified: boolean }[];
    config: ConfigProjection;
    manifest: ManifestProjection;
    stdout: readonly string[];
  };
  "broad-v1": { code: number; cliLegacyError: string | null; config: ConfigProjection; stdout: readonly string[] };
  "login-argv": { exitCode: number; cancelled: boolean };
  "control-headers": {
    jsonEncoding: string | null;
    jsonAuthorization: string | null;
    eventEncoding: string | null;
    eventAccept: string | null;
  };
};

const emit = <K extends keyof ScenarioOutputs>(output: ScenarioOutputs[K]): void => {
  console.log(JSON.stringify(output));
};

const environment = async (args: ScenarioArgs): Promise<void> => {
  const env = opencode.buildOpenCodeEnvironment(
    requireArg(args, 0),
    { PATH: process.env.PATH, LANG: "C.UTF-8", OPENAI_API_KEY: "secret" },
    "a".repeat(64),
  );
  emit<"environment">({ env });
};

const agentFence = async (args: ScenarioArgs): Promise<void> => {
  const workspace = requireArg(args, 0);
  const marker = join(workspace, "system-opencode");
  const refs: readonly ArtifactRef[] = ["AGENTS.md", "nested/AGENTS.md"].map((path) =>
    ArtifactRefSchema.parse({
      id: "artifact_11111111-1111-4111-8111-111111111111",
      workItemId: "work_11111111-1111-4111-8111-111111111111",
      repositoryPath: path,
      role: "R1",
      authorityLayer: "P1",
      sha256: sha256(readFileSync(join(workspace, path))),
      gitCommit: null,
    }),
  );
  let systemRejected = false;
  let unresolvedRejected = false;
  let mutationRejected = false;
  try {
    opencode.assertNoOpenCodeSystemConfig(marker);
  } catch {
    systemRejected = true;
  }
  const primary = refs[0];
  if (primary === undefined) throw new TypeError("missing primary instruction reference");
  try {
    await opencode.assertAgentInstructionsResolved(workspace, [primary], null);
  } catch {
    unresolvedRejected = true;
  }
  // Intentionally invalid fixture: the signed-instruction mutation is rejected
  // by the production admission check, not by the canonical task schema.
  const mutated: ExecutionTask = {
    ...TASK,
    changeSurface: ["src/a.ts", "nested/AGENTS.md"],
  };
  try {
    await opencode.assertAgentInstructionsResolved(workspace, refs, mutated);
  } catch (error) {
    mutationRejected = String(error).includes("changeSurface contains signed repository instruction");
  }
  await opencode.assertAgentInstructionsResolved(workspace, refs, null);
  emit<"agent-fence">({ systemRejected, unresolvedRejected, mutationRejected });
};

const agentBytes = async (args: ScenarioArgs): Promise<void> => {
  const workspace = requireArg(args, 0);
  const good = ArtifactRefSchema.parse({
    id: "artifact_11111111-1111-4111-8111-111111111111",
    workItemId: "work_11111111-1111-4111-8111-111111111111",
    repositoryPath: "AGENTS.md",
    role: "R1",
    authorityLayer: "P1",
    sha256: sha256(new TextEncoder().encode("# authority\n")),
    gitCommit: null,
  });
  let matched = true;
  let mismatchRejected = false;
  let absentRejected = false;
  try {
    await opencode.assertAgentInstructionsResolved(workspace, [good], null);
  } catch {
    matched = false;
  }
  try {
    await opencode.assertAgentInstructionsResolved(
      workspace,
      [{ ...good, sha256: `sha256:${"0".repeat(64)}` }],
      null,
    );
  } catch {
    mismatchRejected = true;
  }
  try {
    await opencode.assertAgentInstructionsResolved(workspace, [{ ...good, repositoryPath: "nested/AGENTS.md" }], null);
  } catch {
    absentRejected = true;
  }
  emit<"agent-bytes">({ matched, mismatchRejected, absentRejected });
};

const permissions = async (): Promise<void> => {
  const task = ExecutionTaskSchema.parse({ ...TASK, scope: ["src/**"], changeSurface: ["src/a.ts"] });
  const rules = opencode.openCodePermissionRules(
    "BUILDER",
    task,
    [],
    [],
    [],
    ["src/authority.ts"],
    ["src/link"],
  );
  emit<"permissions">(rules);
};

const mcp = async (): Promise<void> => {
  const rejected: (string | null)[] = [];
  for (const names of [
    ["docs/search", "docs_search"],
    ["alpha", "alpha_beta"],
  ]) {
    try {
      opencode.openCodePermissionRules("STAGE", null, [], [], names);
      rejected.push(null);
    } catch (error) {
      rejected.push(String(error));
    }
  }
  const output: ScenarioOutputs["mcp"] = {
    rejected,
    normalized: [opencode.normalizeOpenCodeMcpNamespace("docs/search"), opencode.normalizeOpenCodeMcpNamespace("alpha.beta gamma")],
    rules: opencode.openCodePermissionRules("STAGE", null, [], ["z-skill", "a_skill", "z-skill"], [
      "docs/search",
      "alpha.beta gamma",
      "docs/search",
    ]),
  };
  emit<"mcp">(output);
};

const models = async (args: ScenarioArgs): Promise<void> => {
  emit<"models">(await account.listAvailableOpenCodeModels(requireArg(args, 0), process.env));
};

const listAccounts = async (args: ScenarioArgs): Promise<void> => {
  const control = await account.startOpenCodeAccountControl(requireArg(args, 0), process.env);
  try {
    emit<"account-readiness">(await opencode.listOpenCodeAccounts(control));
  } finally {
    await account.stopOpenCodeAccountControl(control);
  }
};

const accountOwnership = async (args: ScenarioArgs): Promise<void> => {
  const state = requireArg(args, 0);
  const database = openOrderDatabase(state);
  const runtime = createCoordinatorRuntime(database, state, process.env, {
    version: 4,
    model: null,
    repositoryRoots: [],
    referenceRoots: [],
  });
  const rejection = async (operation: Promise<unknown>): Promise<string | null> => {
    try {
      await operation;
      return null;
    } catch (error) {
      return String(error);
    }
  };
  try {
    const first = daemonAccounts.startSavedOpenCodeAccountLogin(runtime, { label: "new@example.com" });
    const competingStart = await rejection(
      daemonAccounts.startSavedOpenCodeAccountLogin(runtime, { label: "other@example.com" }),
    );
    const competingRename = await rejection(
      daemonAccounts.renameSavedOpenCodeAccount(runtime, "cred_existing", { label: "renamed@example.com" }),
    );
    const attempt = await first;
    const singleOwner = runtime.activeAccountControls.size === 1 && runtime.openCodeAccountLogin?.id === attempt.id;
    const poll = daemonAccounts.pollSavedOpenCodeAccountLogin(runtime, attempt.id);
    const competingCancel = await rejection(daemonAccounts.cancelSavedOpenCodeAccountLogin(runtime, attempt.id));
    const pending = await poll;
    await daemonAccounts.cancelSavedOpenCodeAccountLogin(runtime, attempt.id);
    const terminal = await daemonAccounts.pollSavedOpenCodeAccountLogin(runtime, attempt.id);
    const released =
      runtime.activeAccountControls.size === 0 &&
      runtime.openCodeAccountLogin === null &&
      !runtime.openCodeAccountMutationActive &&
      runtime.pendingAccountControlOperations === 0;
    const next = await daemonAccounts.startSavedOpenCodeAccountLogin(runtime, { label: "next@example.com" });
    const oldRefused = await rejection(daemonAccounts.pollSavedOpenCodeAccountLogin(runtime, attempt.id));
    const nextStillOwned = runtime.openCodeAccountLogin?.id === next.id && runtime.activeAccountControls.size === 1;
    await daemonAccounts.cancelSavedOpenCodeAccountLogin(runtime, next.id);
    const retained = await daemonAccounts.openCodeAccountState(runtime);
    const output: ScenarioOutputs["account-ownership"] = {
      competingStart,
      competingRename,
      competingCancel,
      singleOwner,
      pending: pending.status,
      terminal: terminal.status,
      terminalId: terminal.id === attempt.id,
      released,
      oldRefused,
      nextStillOwned,
      distinctAttempts: attempt.id !== next.id,
      finalControls: runtime.activeAccountControls.size,
      labels: retained.accounts.map((item) => item.label),
    };
    emit<"account-ownership">(output);
  } finally {
    await daemonAccounts.stopSavedOpenCodeAccountControl(runtime);
    database.close();
  }
};

const accounts = async (args: ScenarioArgs): Promise<void> => {
  const control = await account.startOpenCodeAccountControl(requireArg(args, 0), process.env);
  try {
    const initial = await opencode.listOpenCodeAccounts(control);
    await account.renameOpenCodeAccount(control, "cred_alpha", "alpha+renamed@example.com");
    await account.activateOpenCodeAccount(control, "cred_alpha");
    const after = await opencode.listOpenCodeAccounts(control);
    await account.removeOpenCodeAccount(control, "cred_gamma");
    const afterNonActiveRemoval = await opencode.listOpenCodeAccounts(control);
    await account.removeOpenCodeAccount(control, "cred_alpha");
    const afterActiveRemoval = await opencode.listOpenCodeAccounts(control);
    await account.removeOpenCodeAccount(control, "cred_beta");
    const afterFinalRemoval = await opencode.listOpenCodeAccounts(control);
    const login = await account.startOpenCodeAccountOAuth(control, "new@example.com");
    const pending = await account.pollOpenCodeAccountOAuth(control, login.providerAttemptId);
    await account.cancelOpenCodeAccountOAuth(control, login.providerAttemptId);
    const output: ScenarioOutputs["accounts"] = {
      initial,
      after,
      afterNonActiveRemoval,
      afterActiveRemoval,
      afterFinalRemoval,
      login,
      pending,
      exposedKeys: Object.keys(control).sort(),
    };
    emit<"accounts">(output);
  } finally {
    await account.stopOpenCodeAccountControl(control);
  }
};

const externalDirectory = async (): Promise<void> => {
  const output: ScenarioOutputs["external-directory"] = {
    stage: opencode.openCodePermissionRules("STAGE", null, ["/home/test/reference"]),
    reviewer: opencode.openCodePermissionRules("REVIEWER", TASK, ["/home/test/reference"]),
    builder: opencode.openCodePermissionRules("BUILDER", TASK, ["/home/test/reference"]),
  };
  emit<"external-directory">(output);
};

const productiveTurn = async (args: ScenarioArgs): Promise<void> => {
  const workspace = requireArg(args, 1);
  const admission = await admitStage(requireArg(args, 0), workspace);
  const server = admission.server;
  try {
    const sessionID = admission.sessionId;
    const promptId = turn.openCodePromptId(RUN, TRIGGER);
    let diagnostic: ProviderDiagnosticRecord | null = null;
    let diagnosticStderr: string | null = null;
    const events = await turn.runOpenCodeTurn(
      server,
      sessionID,
      RUN,
      TRIGGER,
      "STAGE",
      null,
      [],
      "Return the canonical event array.",
      null,
      (record, stderr) => {
        diagnostic = record;
        diagnosticStderr = stderr === null ? null : new TextDecoder().decode(stderr);
      },
    );
    const session = await server.client.session.get({ sessionID });
    const output: ScenarioOutputs["productive-turn"] = {
      promptId,
      events,
      diagnostics: diagnostic === null ? null : diagnosticProjection(diagnostic),
      diagnosticStderr,
      model: session.model,
      permissions: session.permissions ?? [],
      exposedKeys: Object.keys(server).sort(),
    };
    emit<"productive-turn">(output);
  } finally {
    await opencode.stopOpenCodeServer(server);
  }
};

const transportFence = async (args: ScenarioArgs): Promise<void> => {
  const workspace = requireArg(args, 1);
  const admission = await admitStage(requireArg(args, 0), workspace);
  let diagnostic: ProviderDiagnosticRecord | null = null;
  let failure: string | null = null;
  Object.assign(admission.server, { binding: null });
  try {
    await turn.runOpenCodeTurn(
      admission.server,
      admission.sessionId,
      RUN,
      TRIGGER,
      "STAGE",
      null,
      [],
      PROMPT,
      null,
      (record) => {
        diagnostic = record;
      },
    );
  } catch (error) {
    failure = String(error);
  } finally {
    await opencode.stopOpenCodeServer(admission.server);
  }
  const output: ScenarioOutputs["transport-fence"] = {
    diagnostic: diagnostic === null ? null : diagnosticProjection(diagnostic),
    failure,
  };
  emit<"transport-fence">(output);
};

const captureFence = async (args: ScenarioArgs): Promise<void> => {
  const workspace = requireArg(args, 1);
  const promptRecordPath = requireArg(args, 2);
  const admission = await admitStage(requireArg(args, 0), workspace);
  const noPrompt = (): boolean => !existsSync(promptRecordPath);
  const refuse = async (capture: turn.ProviderInvocationCapture | undefined): Promise<string | null> => {
    try {
      await turn.runOpenCodeTurn(
        admission.server,
        admission.sessionId,
        RUN,
        TRIGGER,
        "STAGE",
        null,
        [],
        PROMPT,
        null,
        () => {},
        undefined,
        capture,
        () => {},
      );
      return null;
    } catch (error) {
      return String(error);
    }
  };
  const missingCapture = await refuse(undefined);
  const missingNoPrompt = noPrompt();
  const rejectedCapture = await refuse(async (event) => {
    if (event.phase === "PREPARED") throw new TypeError("PREPARED acknowledgment rejected");
  });
  const rejectedNoPrompt = noPrompt();
  let delayedNoPrompt = false;
  let owned = true;
  const cancellation = new AbortController();
  const captures: string[] = [];
  let diagnostic: ProviderDiagnosticRecord | null = null;
  let failure: string | null = null;
  try {
    await turn.runOpenCodeTurn(
      admission.server,
      admission.sessionId,
      RUN,
      TRIGGER,
      "STAGE",
      null,
      [],
      PROMPT,
      null,
      (record) => {
        diagnostic = record;
      },
      undefined,
      async (event) => {
        captures.push(event.phase);
        if (event.phase === "PREPARED") {
          await Bun.sleep(25);
          delayedNoPrompt = noPrompt();
          owned = false;
          cancellation.abort(new TypeError("owner retired during PREPARED"));
        }
      },
      () => {
        if (!owned) throw new TypeError("owner retired during PREPARED");
      },
      cancellation.signal,
    );
  } catch (error) {
    failure = String(error);
  } finally {
    await opencode.stopOpenCodeServer(admission.server);
  }
  const output: ScenarioOutputs["capture-fence"] = {
    captures,
    missingCapture,
    missingNoPrompt,
    rejectedCapture,
    rejectedNoPrompt,
    delayedNoPrompt,
    diagnostic: diagnostic === null ? null : diagnosticProjection(diagnostic),
    failure,
  };
  emit<"capture-fence">(output);
};

const lateRetirement = async (args: ScenarioArgs): Promise<void> => {
  const workspace = requireArg(args, 1);
  const promptRecordPath = requireArg(args, 2);
  const boundary = requireArg(args, 3);
  const admission = await admitStage(requireArg(args, 0), workspace);
  let owned = true;
  const cancellation = new AbortController();
  const captures: string[] = [];
  const admittedModels: OpenCodeModelRef[] = [];
  let diagnostic: ProviderDiagnosticRecord | null = null;
  let failure: string | null = null;
  try {
    await turn.runOpenCodeTurn(
      admission.server,
      admission.sessionId,
      RUN,
      TRIGGER,
      "STAGE",
      null,
      [],
      PROMPT,
      null,
      (record) => {
        diagnostic = record;
      },
      undefined,
      async (event) => {
        captures.push(event.phase === "PREPARED" ? `${event.kind}:${event.phase}` : event.phase);
        if (event.phase === "PREPARED") admittedModels.push(event.admittedModel);
        if (boundary === "REPAIR" && event.phase === "PREPARED" && event.kind === "FORMAT_REPAIR") {
          await Promise.resolve();
          owned = false;
          cancellation.abort(new TypeError(`owner retired at ${boundary}`));
        }
      },
      () => {
        if (boundary === "RESEND" && existsSync(promptRecordPath)) {
          owned = false;
          cancellation.abort(new TypeError(`owner retired at ${boundary}`));
        }
        if (!owned) throw new TypeError(`owner retired at ${boundary}`);
      },
      cancellation.signal,
    );
  } catch (error) {
    failure = String(error);
  } finally {
    await opencode.stopOpenCodeServer(admission.server);
  }
  const output: ScenarioOutputs["late-retirement"] = {
    captures,
    admittedModels,
    diagnostic: diagnostic === null ? null : diagnosticProjection(diagnostic),
    failure,
  };
  emit<"late-retirement">(output);
};

const repair = async (args: ScenarioArgs): Promise<void> => {
  const workspace = requireArg(args, 1);
  const admission = await admitStage(requireArg(args, 0), workspace);
  const server = admission.server;
  try {
    const sessionID = admission.sessionId;
    let diagnostic: ProviderDiagnosticRecord | null = null;
    const events = await turn.runOpenCodeTurn(
      server,
      sessionID,
      RUN,
      TRIGGER,
      "STAGE",
      null,
      [],
      "Return events.",
      null,
      (record) => {
        diagnostic = record;
      },
    );
    const session = await server.client.session.get({ sessionID });
    const context = await server.client.session.context({ sessionID });
    const output: ScenarioOutputs["repair"] = {
      events,
      diagnostics: diagnostic === null ? null : diagnosticProjection(diagnostic),
      permissions: session.permissions ?? [],
      userPrompts: context.filter((message) => message.type === "user").length,
    };
    emit<"repair">(output);
  } finally {
    await opencode.stopOpenCodeServer(server);
  }
};

const diagnostics = async (args: ScenarioArgs): Promise<void> => {
  const workspace = requireArg(args, 1);
  const admission = await admitStage(requireArg(args, 0), workspace);
  const server = admission.server;
  try {
    const sessionID = admission.sessionId;
    let diagnostic: ProviderDiagnosticRecord | null = null;
    let stderrText: string | null = null;
    let failure: string | null = null;
    try {
      await turn.runOpenCodeTurn(
        server,
        sessionID,
        RUN,
        TRIGGER,
        "STAGE",
        null,
        [],
        "Return events.",
        null,
        (record, stderr) => {
          diagnostic = record;
          stderrText = stderr === null ? null : new TextDecoder().decode(stderr);
        },
      );
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
    const output: ScenarioOutputs["diagnostics"] = {
      diagnostics: diagnostic === null ? null : diagnosticProjection(diagnostic),
      stderrText,
      failure,
    };
    emit<"diagnostics">(output);
  } finally {
    await opencode.stopOpenCodeServer(server);
  }
};

const quota = async (args: ScenarioArgs): Promise<void> => {
  const workspace = requireArg(args, 1);
  const admission = await admitStage(requireArg(args, 0), workspace);
  const observed: { record: ProviderDiagnosticRecord | null } = { record: null };
  let failure: string | null = null;
  try {
    await turn.runOpenCodeTurn(
      admission.server,
      admission.sessionId,
      RUN,
      TRIGGER,
      "STAGE",
      null,
      [],
      PROMPT,
      null,
      (record) => {
        observed.record = record;
      },
    );
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }
  await opencode.stopOpenCodeServer(admission.server);
  const output: ScenarioOutputs["quota"] = {
    diagnostics: observed.record === null ? null : { exceptionMessage: observed.record.exceptionMessage },
    failure,
  };
  emit<"quota">(output);
};

const terminalFailure = async (args: ScenarioArgs): Promise<void> => {
  const workspace = requireArg(args, 1);
  const admission = await admitStage(requireArg(args, 0), workspace);
  const diagnostics: ProviderDiagnosticRecord[] = [];
  let first: readonly RunEventPayload[] | null = null;
  let failure: string | null = null;
  try {
    first = await turn.runOpenCodeTurn(
      admission.server,
      admission.sessionId,
      RUN,
      TRIGGER,
      "STAGE",
      null,
      [],
      PROMPT,
      null,
      (record) => {
        diagnostics.push(record);
      },
    );
    await turn.runOpenCodeTurn(
      admission.server,
      admission.sessionId,
      SECOND_RUN,
      SECOND_TRIGGER,
      "STAGE",
      null,
      [],
      "Return the second canonical event array.",
      null,
      (record) => {
        diagnostics.push(record);
      },
    );
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }
  await opencode.stopOpenCodeServer(admission.server);
  const output: ScenarioOutputs["terminal-failure"] = {
    first,
    failure,
    diagnostics: diagnostics.map(diagnosticProjection),
  };
  emit<"terminal-failure">(output);
};

const evidenceContract = async (): Promise<void> => {
  const ref: EvidenceRef = EvidenceRefSchema.parse({
    relativePath: "validation/test.txt",
    sha256: `sha256:${"a".repeat(64)}`,
    mediaType: "text/plain",
  });
  const findingId = "review_00000000-0000-4000-8000-000000000001";
  const readSchema = (text: string): unknown => {
    const part = text.split("Canonical role-specific RunEventPayload JSON Schema: ")[1];
    if (part === undefined) throw new TypeError("missing canonical schema text");
    return JSON.parse(part) as unknown;
  };
  const results: Array<ScenarioOutputs["evidence-contract"][number]> = [];
  for (const role of ["STAGE", "REVIEWER"] as const) {
    for (const offered of [[], [ref]] as const) {
      const context = {
        admittedEvidenceRefs: offered,
        ...(role === "REVIEWER" ? { qaFindingIds: [findingId] } : {}),
      };
      const projection = turn.providerOutputProjectionForRole(role, context);
      const payload = (refs: readonly EvidenceRef[]): unknown =>
        role === "STAGE"
          ? { tag: "AGENT_MESSAGE_FINAL", text: "src/target.ts:1", evidence: refs }
          : {
              tag: "REVIEW_PASSED",
              minimumChange: "MINIMUM_SUFFICIENT",
              minimumChangeSummary: null,
              evidence: [],
              qaAssessments: [{ findingId, verdict: "SATISFIED", rationale: "inspect", evidence: refs }],
            };
      const accepts = (value: unknown): boolean => {
        try {
          projection.parseEvent(value);
          return true;
        } catch {
          return false;
        }
      };
      const foreign = payload([{ ...ref, relativePath: "src/target.ts" }]);
      const productive = readSchema(turn.productiveRequestText(projection, "Research"));
      const repair = readSchema(turn.formatRepairPrompt(projection));
      results.push({
        role,
        offered: offered.length,
        same: canonicalText(productive) === canonicalText(repair),
        admitted: accepts(payload(offered)),
        empty: accepts(payload([])),
        exact: accepts(payload([ref])) === Boolean(offered.length),
        refused: [
          foreign,
          payload([{ ...ref, relativePath: "validation/foreign.txt" }]),
          payload([{ ...ref, sha256: `sha256:${"b".repeat(64)}` }]),
        ].every((value) => !accepts(value)),
        historical: projection.canonicalParseEvent(foreign).tag === (foreign as { tag: string }).tag,
      });
    }
  }
  emit<"evidence-contract">(results);
};

const includesTag = (tags: readonly string[], tag: string): boolean => tags.includes(tag);

const canonicalText = (value: unknown): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalText).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalText(item)}`);
  return `{${entries.join(",")}}`;
};

const proposalStage = async (): Promise<void> => {
  const tuple: AdmittedArtifactProposalTuple = AdmittedArtifactProposalTupleSchema.parse({
    role: "GOVERNANCE",
    authorityLayer: "P2",
    targetPath: "docs/product.md",
    baseSha256: null,
  });
  const projection = turn.providerOutputProjectionForRole("STAGE", { admittedProposalTuples: [tuple] });
  const legacy = turn.providerOutputProjectionForRole("STAGE");
  const proposal = {
    tag: "ARTIFACT_PROPOSAL_CREATED",
    targetPath: "docs/product.md",
    baseSha256: null,
    role: "GOVERNANCE",
    authorityLayer: "P2",
    unifiedDiff: "--- a/docs/product.md\n+++ b/docs/product.md\n@@ -1 +1 @@\n-old\n+new\n",
    rationale: "correlated proposal",
  };
  const refuse = (value: unknown): string | null => {
    try {
      projection.parseEvent(value);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message.slice(0, 90) : String(error);
    }
  };
  const wrongLayer = { ...proposal, authorityLayer: "P4" };
  const malformed = { ...proposal, tag: "NOT_A_CANONICAL_TAG" };
  const canonicalAccepts = (value: unknown): string | null => {
    try {
      return projection.canonicalParseEvent(value).tag;
    } catch {
      return null;
    }
  };
  const output: ScenarioOutputs["proposal-stage"] = {
    role: projection.role,
    tuples: projection.context.admittedProposalTuples?.length ?? null,
    legacyTuples: legacy.context.admittedProposalTuples === undefined,
    schemaCorrelated: projection.schemaText.includes("docs/product.md") && projection.schemaText.includes("GOVERNANCE"),
    admitted: projection.parseEvent(proposal).tag === "ARTIFACT_PROPOSAL_CREATED",
    wrongLayer: refuse(wrongLayer),
    wrongPath: refuse({ ...proposal, targetPath: "docs/requirements.md" }),
    wrongBase: refuse({ ...proposal, baseSha256: `sha256:${"a".repeat(64)}` }),
    canonicalAcceptsWrongLayer: canonicalAccepts(wrongLayer),
    canonicalRefusesMalformed: canonicalAccepts(malformed) === null,
    tagAdmitted: projection.tags.includes("ARTIFACT_PROPOSAL_CREATED"),
    repairUsesContext:
      turn.providerOutputProjectionForRole("STAGE", { admittedProposalTuples: [tuple] }).schemaText ===
      projection.schemaText,
  };
  emit<"proposal-stage">(output);
};

const proposalExecution = async (): Promise<void> => {
  const finding = "review_11111111-1111-4111-8111-111111111111";
  const reviewer = turn.providerOutputProjectionForRole("REVIEWER", { qaFindingIds: [finding] });
  const ordinaryReviewer = turn.providerOutputProjectionForRole("REVIEWER");
  const builder = turn.providerOutputProjectionForRole("BUILDER", { admittedGateIds: ["test"] });
  const checkpoint = { tag: "GATE_CHECKPOINT_REQUESTED", gateId: "test" };
  const unsignedCheckpoint = { ...checkpoint, gateId: "architecture" };
  const admit = (projection: turn.ProviderOutputProjection, value: unknown): boolean => {
    try {
      projection.parseEvent(value);
      return true;
    } catch {
      return false;
    }
  };
  const ordinaryVerdict = {
    tag: "REVIEW_PASSED",
    evidence: [],
    minimumChange: "MINIMUM_SUFFICIENT",
    minimumChangeSummary: null,
  };
  const qaVerdict = {
    ...ordinaryVerdict,
    qaAssessments: [{ findingId: finding, verdict: "SATISFIED", rationale: "checked", evidence: [] }],
  };
  const firstAssessment = qaVerdict.qaAssessments[0];
  if (firstAssessment === undefined) throw new TypeError("fixture QA verdict has no assessment");
  const output: ScenarioOutputs["proposal-execution"] = {
    builderTags: turn.providerOutputProjectionForRole("BUILDER").tags,
    reviewerTags: reviewer.tags,
    remediatedTags: turn.providerOutputProjectionForRole("REMEDIATOR").tags,
    exactFinding: admit(reviewer, qaVerdict),
    missingFinding: admit(reviewer, { ...qaVerdict, qaAssessments: [] }),
    foreignFinding: admit(reviewer, {
      ...qaVerdict,
      qaAssessments: [{ ...firstAssessment, findingId: "review_22222222-2222-4222-8222-222222222222" }],
    }),
    submitNotProviderOutput: !includesTag(reviewer.tags, "SUBMIT"),
    schemaConstrained: reviewer.schemaText.includes(finding),
    gateByteConstrained: builder.schemaText.includes('"const":"test"') &&
      builder.schemaText.includes("GATE_CHECKPOINT_REQUESTED"),
    signedGateAdmitted: admit(builder, checkpoint),
    unsignedGateRefused: admit(builder, unsignedCheckpoint),
    ordinaryVerdictAdmitted: admit(ordinaryReviewer, ordinaryVerdict),
    qaForbiddenOrdinary: admit(ordinaryReviewer, qaVerdict),
    qaAdmittedLinked: admit(reviewer, qaVerdict),
  };
  emit<"proposal-execution">(output);
};

const failureDetail = async (): Promise<void> => {
  const base = { promptId: "p", providerSessionId: "s" };
  const output: ScenarioOutputs["failure-detail"] = {
    exact: turn.providerFailureDetailText({ ...base, message: "account limit", code: "provider.free-limit", status: "429", retry: "60" }),
    generic: turn.providerFailureDetailText({ ...base, message: "", code: null, status: null, retry: null }),
    messageOnly: turn.providerFailureDetailText({ ...base, message: "turn failed", code: null, status: null, retry: null }),
  };
  emit<"failure-detail">(output);
};

const guidedLogin = async (args: ScenarioArgs): Promise<void> => {
  const state = requireArg(args, 0);
  const record = requireArg(args, 1);
  const result = await account.loginOpenCodeProviderInteractive(state, process.env);
  const recordValue: ScenarioOutputs["guided-login"]["record"] = JSON.parse(await Bun.file(record).text()) as {
    argv: string[];
    cwd: string;
    OPENCODE_DB: string;
  };
  emit<"guided-login">({ result: { exitCode: result.exitCode }, record: recordValue });
};

const setupEnvironment = (state: string, workspace: string, home?: string): NodeJS.ProcessEnv => ({
  ...process.env,
  ...(home === undefined ? {} : { HOME: home }),
  PONTIVUS_ORDER_STATE_ROOT: state,
  PONTIVUS_ORDER_OPENCODE_BIN: requireBinary(),
});

const guidedSetup = async (args: ScenarioArgs): Promise<void> => {
  const workspace = requireArg(args, 0);
  const state = requireArg(args, 1);
  const env = setupEnvironment(state, workspace, workspace);
  const answers = ["1", workspace, "", ""];
  const stdout: string[] = [];
  const first = await cli.runCli(["setup"], env, (value) => stdout.push(value), () => {}, async () => answers.shift() ?? "");
  const config = cfg.readOrderConfig(state);
  const second = await cli.runCli(
    ["setup"],
    env,
    (value) => stdout.push(value),
    () => {},
    async () => {
      throw new Error("valid setup must not prompt");
    },
  );
  const git = (...argv: string[]): void => {
    const result = Bun.spawnSync(["git", "-C", workspace, "config", "--local", ...argv]);
    if (result.exitCode !== 0) throw new Error("fixture Git config mutation failed");
  };
  git("--unset-all", "user.email");
  const repairPrompts: string[] = [];
  const repairAnswers = ["repaired@example.invalid", "yes"];
  const repaired = await cli.runCli(
    ["setup"],
    env,
    (value) => stdout.push(value),
    () => {},
    async (prompt) => {
      repairPrompts.push(prompt);
      return repairAnswers.shift() ?? "";
    },
  );
  const repairedIdentity = await repositoryLocalIdentity(workspace);
  git("--unset-all", "user.name");
  git("--unset-all", "user.email");
  const cancelAnswers = ["Cancelled Name", "cancelled@example.invalid", "no"];
  const cancelled = await cli.runCli(["setup"], env, (value) => stdout.push(value), () => {}, async () => cancelAnswers.shift() ?? "");
  const cancelledIdentity = await repositoryLocalIdentity(workspace);
  const bothAnswers = ["Restored Name", "restored@example.invalid", "yes"];
  const bothRepaired = await cli.runCli(["setup"], env, (value) => stdout.push(value), () => {}, async () => bothAnswers.shift() ?? "");
  const bothIdentity = await repositoryLocalIdentity(workspace);
  git("--add", "user.name", "Duplicate Name");
  const ambiguousBefore = await repositoryLocalIdentity(workspace);
  let ambiguousError = "";
  try {
    await cli.runCli(
      ["setup"],
      env,
      (value) => stdout.push(value),
      () => {},
      async () => {
        throw new Error("ambiguous identity must not prompt for replacement");
      },
    );
  } catch (error) {
    ambiguousError = String(error);
  }
  const ambiguousAfter = await repositoryLocalIdentity(workspace);
  git("--fixed-value", "--unset-all", "user.name", "Duplicate Name");
  git("user.email", `invalid${String.fromCharCode(9)}identity`);
  const invalidBefore = await repositoryLocalIdentity(workspace);
  let invalidError = "";
  try {
    await cli.runCli(
      ["setup"],
      env,
      (value) => stdout.push(value),
      () => {},
      async () => {
        throw new Error("invalid identity must not prompt for replacement");
      },
    );
  } catch (error) {
    invalidError = String(error);
  }
  const invalidAfter = await repositoryLocalIdentity(workspace);
  const output: ScenarioOutputs["setup"] = {
    first,
    second,
    config,
    stdout,
    repaired,
    repairPrompts,
    ambiguousBefore,
    ambiguousAfter,
    ambiguousError,
    invalidBefore,
    invalidAfter,
    invalidError,
    repairedIdentity,
    cancelled,
    cancelledIdentity,
    bothRepaired,
    bothIdentity,
    retainedConfig: cfg.readOrderConfig(state),
  };
  emit<"setup">(output);
};

const installerSetup = (state: string, home: string, established: boolean): NodeJS.ProcessEnv =>
  setupEnvironment(state, "", home);

const v3Migration = async (args: ScenarioArgs): Promise<void> => {
  const home = requireArg(args, 0);
  const state = requireArg(args, 1);
  const env = installerSetup(state, home, true);
  const stdout: string[] = [];
  const code = await setup.runInstallerGuidedSetup(
    env,
    (value) => stdout.push(value),
    async () => {
      throw new Error("v3→v4 migration must not prompt");
    },
    true,
    { snapshot: cfg.captureInstallerConfigSnapshot(state), onPublished: () => {} },
    () => {},
  );
  const output: ScenarioOutputs["v3-migration"] = { code, config: cfg.readOrderConfig(state), stdout };
  emit<"v3-migration">(output);
};

const exactV1 = async (args: ScenarioArgs): Promise<void> => {
  const home = requireArg(args, 0);
  const state = requireArg(args, 1);
  const env = installerSetup(state, home, true);
  const stdout: string[] = [];
  const created: { path: string; identified: boolean }[] = [];
  const code = await setup.runInstallerGuidedSetup(
    env,
    (value) => stdout.push(value),
    async () => {
      throw new Error("unchanged exact legacy target must not prompt");
    },
    true,
    { snapshot: cfg.captureInstallerConfigSnapshot(state), onPublished: () => {} },
    (custody) => created.push({ path: custody.path, identified: custody.identity !== null }),
  );
  const output: ScenarioOutputs["exact-v1"] = {
    code,
    created,
    config: cfg.readOrderConfig(state),
    manifest: await loadValidatedProjectManifest(requireArg(args, 2)),
    stdout,
  };
  emit<"exact-v1">(output);
};

const broadV1 = async (args: ScenarioArgs): Promise<void> => {
  const home = requireArg(args, 0);
  const state = requireArg(args, 1);
  const workspace = requireArg(args, 3);
  const legacy = new Database(statePaths(state).database, { create: true, strict: true });
  legacy.exec("CREATE TABLE workItems(repositoryRoot TEXT NOT NULL) STRICT;");
  legacy.query("INSERT INTO workItems(repositoryRoot) VALUES (?1);").run(workspace);
  legacy.exec("PRAGMA user_version = 1;");
  legacy.close();

  const env = installerSetup(state, home, true);
  const stdout: string[] = [];
  let cliLegacyError: string | null = null;
  try {
    await cli.runCli(
      ["setup"],
      env,
      (value) => stdout.push(value),
      () => {},
      async () => {
        throw new Error("ordinary setup must reject before prompting");
      },
    );
  } catch (error) {
    cliLegacyError = error instanceof Error ? error.message : String(error);
  }
  const code = await setup.runInstallerGuidedSetup(
    env,
    (value) => stdout.push(value),
    async () => {
      throw new Error("valid legacy installer update must not prompt");
    },
    true,
    { snapshot: cfg.captureInstallerConfigSnapshot(state), onPublished: () => {} },
    () => {},
  );
  const output: ScenarioOutputs["broad-v1"] = {
    code,
    cliLegacyError,
    config: cfg.readOrderConfig(state),
    stdout,
  };
  emit<"broad-v1">(output);
};

const loginArgv = async (args: ScenarioArgs): Promise<void> => {
  emit<"login-argv">(await account.loginOpenCodeProvider(requireArg(args, 0), "openai", process.env));
};

const controlHeaders = async (): Promise<void> => {
  const json = opencode.providerControlRequestHeaders("/api/skill", { Authorization: "Basic abc" });
  const events = opencode.providerControlRequestHeaders("/api/event", { Accept: "text/event-stream" });
  const output: ScenarioOutputs["control-headers"] = {
    jsonEncoding: json.get("accept-encoding"),
    jsonAuthorization: json.get("authorization"),
    eventEncoding: events.get("accept-encoding"),
    eventAccept: events.get("accept"),
  };
  emit<"control-headers">(output);
};

const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "environment":
      return environment(args);
    case "agent-fence":
      return agentFence(args);
    case "agent-bytes":
      return agentBytes(args);
    case "permissions":
      return permissions();
    case "mcp":
      return mcp();
    case "models":
      return models(args);
    case "account-readiness":
      return listAccounts(args);
    case "real-account":
      return listAccounts(args);
    case "account-ownership":
      return accountOwnership(args);
    case "accounts":
      return accounts(args);
    case "external-directory":
      return externalDirectory();
    case "productive-turn":
      return productiveTurn(args);
    case "transport-fence":
      return transportFence(args);
    case "capture-fence":
      return captureFence(args);
    case "late-retirement":
      return lateRetirement(args);
    case "repair":
      return repair(args);
    case "diagnostics":
      return diagnostics(args);
    case "quota":
      return quota(args);
    case "terminal-failure":
      return terminalFailure(args);
    case "evidence-contract":
      return evidenceContract();
    case "proposal-stage":
      return proposalStage();
    case "proposal-execution":
      return proposalExecution();
    case "failure-detail":
      return failureDetail();
    case "guided-login":
      return guidedLogin(args);
    case "setup":
      return guidedSetup(args);
    case "v3-migration":
      return v3Migration(args);
    case "exact-v1":
      return exactV1(args);
    case "broad-v1":
      return broadV1(args);
    case "login-argv":
      return loginArgv(args);
    case "control-headers":
      return controlHeaders();
    default:
      throw new TypeError(`unknown OpenCode scenario: ${String(name)}`);
  }
};

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
