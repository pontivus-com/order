import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import { OpenCode, type OpenCodeClient, type PermissionRule, type SessionInfo, type SessionMessageInfo } from "@opencode/client";
import { IsoDateTimeSchema, OpenCodeAccountIdSchema, OpenCodeAccountSchema, OpenCodeModelRefSchema, ModelSelectionOriginSchema, type ModelSelectionOrigin, ProviderDiagnosticRecordSchema, ProviderTurnOutcomeSchema, type ArtifactRef, type ExecutionTask, type OpenCodeAccount, type OpenCodeAccountId, type OpenCodeModelRef, type ProviderDiagnosticRecord, type ProviderTurnOutcome, repositoryPathNamesAgentInstruction, RepositoryPatternSchema, type RepositoryPath, type RepositoryPattern, type Run, type RunEventId, type RunEventPayload, RunEventPayloadSchema, type RunEventPayloadTag, type RunRole } from "../core/contracts.ts";
import { canonicalJson } from "../core/canonical.ts";

import { enumerateAgentInstructions, readWorkingTreeFile } from "./repository.ts";
import { processOutputLimitBytes, runProcess, runTerminalProcess, startManagedProcess, type ManagedProcess, type TerminalProcessResult } from "./process.ts";
import { nowIsoDateTime, secureTokenHex, sha256, sha256TextHex } from "./runtime.ts";

import { stopOpenCodeServer, usableActiveOpenCodeAccount, listOpenCodeAccounts, providerControlFetch, providerControlRequestHeaders, withDeadlineSignal, requireNonEmpty, requireAbsoluteStateRoot, type OpenCodeProviderProcess, startOpenCodeProviderProcess, sleep, awaitPluginReadiness, assertNoOpenCodeSystemConfig, resolveOpenCodeBinary, buildOpenCodeEnvironment, assertOpenCodeBinaryVersion, startupTimeoutMillis, type OpenCodeServer, openCodeAccountIntegrationId, accountStatus, waitForOpenCodeLocationIntegration } from "./opencode.ts";
import { type RunEventPayloadJsonSchemaOptions } from "../core/provider-contract";
import { providerEventJsonSchemaTextForRole, providerEventSchemaForRole, providerTagsForRole } from "../core/execution";
import { proveWorkspaceEscapeConstraints, workspaceSymlinkPaths } from "./candidate-workspace";

export const openCodeAccountMethodId = "device";

export const openCodeConsoleDefaultEndpoint = "https://opencode.ai/console";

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

export const accountControlWorkspace = (stateRoot: string): string => {
  const workspace = join(
    requireAbsoluteStateRoot(stateRoot),
    "opencode",
    "account-control",
  );
  mkdirSync(workspace, { recursive: true, mode: 0o700 });
  return workspace;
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

export const requireDefaultConsoleAuthorizationUrl = (value: string): string => {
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
