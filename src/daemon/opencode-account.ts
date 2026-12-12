import { randomUUID } from "node:crypto";

import {
  type ActivateOpenCodeAccount,
  ActivateOpenCodeAccountSchema,
  type OpenCodeAccount,
  type OpenCodeAccountId,
  OpenCodeAccountIdSchema,
  OpenCodeAccountLabelSchema,
  type OpenCodeAccountLoginAttempt,
  type OpenCodeAccountLoginAttemptId,
  OpenCodeAccountLoginAttemptIdSchema,
  OpenCodeAccountLoginAttemptSchema,
  type OpenCodeAccountMutationBlocker,
  type OpenCodeAccountState,
  OpenCodeAccountStateSchema,
  type RemoveOpenCodeAccount,
  RemoveOpenCodeAccountSchema,
  type RenameOpenCodeAccount,
  RenameOpenCodeAccountSchema,
  type StartOpenCodeAccountLogin,
  StartOpenCodeAccountLoginSchema,
} from "../core/contracts.ts";
import { listOpenCodeAccounts, type OpenCodeProviderProcess, withDeadlineSignal } from "../shell/opencode.ts";
import {
  activateOpenCodeAccount,
  cancelOpenCodeAccountOAuth,
  pollOpenCodeAccountOAuth,
  removeOpenCodeAccount,
  renameOpenCodeAccount,
  startOpenCodeAccountControl,
  startOpenCodeAccountOAuth,
  stopOpenCodeAccountControl,
} from "../shell/opencode-account";
import { loadRunsForWorkItem, loadWorkItems } from "../shell/sqlite.ts";
import {
  type CoordinatorRuntime,
  type OpenCodeAccountLoginControl,
  requireRuntimeInfrastructureSound,
  retainUnprovedProcessSettlement,
} from "./runtime.ts";

const activeRunExists = (runtime: CoordinatorRuntime): boolean =>
  loadWorkItems(runtime.database).some((workItem) =>
    loadRunsForWorkItem(runtime.database, workItem.id).some(
      (run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT",
    ),
  );

const mutationBlockers = (runtime: CoordinatorRuntime): readonly OpenCodeAccountMutationBlocker[] => {
  const blockers: OpenCodeAccountMutationBlocker[] = [];
  if (activeRunExists(runtime)) blockers.push("ACTIVE_RUN");
  if (runtime.openCodeAccountLogin !== null) blockers.push("LOGIN_ATTEMPT_ACTIVE");
  if (runtime.openCodeAccountMutationActive) blockers.push("ACCOUNT_MUTATION_ACTIVE");
  return blockers;
};

const stateFromAccounts = (runtime: CoordinatorRuntime, accounts: readonly OpenCodeAccount[]): OpenCodeAccountState =>
  OpenCodeAccountStateSchema.parse({
    accounts,
    activeAccountId: accounts.find((account) => account.active)?.id ?? null,
    mutationBlockers: mutationBlockers(runtime),
  });

const startOwnedAccountControl = async (
  runtime: CoordinatorRuntime,
  allowActiveMutation = false,
): Promise<OpenCodeProviderProcess> => {
  requireRuntimeInfrastructureSound(runtime);
  if (runtime.openCodeAccountMutationActive && !allowActiveMutation) {
    throw new TypeError("OpenCode account control is blocked: ACCOUNT_MUTATION_ACTIVE");
  }
  runtime.pendingAccountControlOperations++;
  try {
    const control = await startOpenCodeAccountControl(runtime.stateRoot, runtime.environment);
    runtime.activeAccountControls.add(control);
    return control;
  } catch (error) {
    retainUnprovedProcessSettlement(runtime, error);
    throw error;
  } finally {
    runtime.pendingAccountControlOperations--;
  }
};

const stopOwnedAccountControl = async (
  runtime: CoordinatorRuntime,
  control: OpenCodeProviderProcess,
): Promise<void> => {
  try {
    await stopOpenCodeAccountControl(control);
    runtime.activeAccountControls.delete(control);
  } catch (error) {
    retainUnprovedProcessSettlement(runtime, error);
    throw error;
  }
};

const withAccountControl = async <T>(
  runtime: CoordinatorRuntime,
  effect: (control: OpenCodeProviderProcess) => Promise<T>,
  allowActiveMutation = false,
): Promise<T> => {
  const control = await startOwnedAccountControl(runtime, allowActiveMutation);
  let operationFailure: unknown = null;
  try {
    return await effect(control);
  } catch (error) {
    operationFailure = error;
    throw error;
  } finally {
    try {
      await stopOwnedAccountControl(runtime, control);
    } catch (error) {
      if (operationFailure !== null) {
        throw new AggregateError([operationFailure, error], "OpenCode account control custody could not be settled");
      }
      throw error;
    }
  }
};

export const openCodeAccountState = async (runtime: CoordinatorRuntime): Promise<OpenCodeAccountState> => {
  const accounts = await withAccountControl(runtime, (control) =>
    listOpenCodeAccounts(control, withDeadlineSignal(control.deadline, Math.max(1, control.deadline - Date.now()))),
  );
  return stateFromAccounts(runtime, accounts);
};

const requireMutationAdmission = (runtime: CoordinatorRuntime): void => {
  const blockers = mutationBlockers(runtime);
  if (blockers.length !== 0) {
    throw new TypeError(`OpenCode account mutation is blocked: ${blockers.join(",")}`);
  }
};

const beginMutation = (runtime: CoordinatorRuntime): void => {
  requireRuntimeInfrastructureSound(runtime);
  requireMutationAdmission(runtime);
  if (runtime.tickActive || runtime.operatorMutations.size !== 0) {
    throw new TypeError("OpenCode account mutation is blocked while coordinator work is being admitted");
  }
  if (runtime.activeAccountControls.size !== 0 || runtime.pendingAccountControlOperations !== 0) {
    throw new TypeError("OpenCode account mutation is blocked while account control is active");
  }
  runtime.openCodeAccountMutationActive = true;
};

const repeatMutationAdmission = (runtime: CoordinatorRuntime): void => {
  requireRuntimeInfrastructureSound(runtime);
  if (!runtime.openCodeAccountMutationActive) {
    throw new TypeError("OpenCode account mutation ownership changed");
  }
  if (activeRunExists(runtime)) {
    throw new TypeError("OpenCode account mutation is blocked: ACTIVE_RUN");
  }
  if (runtime.openCodeAccountLogin !== null) {
    throw new TypeError("OpenCode account mutation is blocked: LOGIN_ATTEMPT_ACTIVE");
  }
};

const requireAccount = (accounts: readonly OpenCodeAccount[], accountId: OpenCodeAccountId): OpenCodeAccount => {
  const account = accounts.find((candidate) => candidate.id === accountId);
  if (account === undefined) throw new TypeError("OpenCode account does not exist");
  return account;
};

const requireUniqueLabel = (
  accounts: readonly OpenCodeAccount[],
  label: string,
  exceptAccountId: OpenCodeAccountId | null,
): void => {
  if (accounts.some((account) => account.id !== exceptAccountId && account.label === label)) {
    throw new TypeError("OpenCode account label already exists");
  }
};

export const activateSavedOpenCodeAccount = async (
  runtime: CoordinatorRuntime,
  accountId: OpenCodeAccountId,
  input: ActivateOpenCodeAccount,
): Promise<OpenCodeAccountState> => {
  const id = OpenCodeAccountIdSchema.parse(accountId);
  const command = ActivateOpenCodeAccountSchema.parse(input);
  beginMutation(runtime);
  let accounts: readonly OpenCodeAccount[];
  try {
    accounts = await withAccountControl(
      runtime,
      async (control) => {
        const before = await listOpenCodeAccounts(control);
        const current = before.find((account) => account.active)?.id ?? null;
        if (current !== command.expectedActiveAccountId) {
          throw new TypeError("OpenCode active account changed");
        }
        const target = requireAccount(before, id);
        repeatMutationAdmission(runtime);
        if (!target.active) await activateOpenCodeAccount(control, id);
        const after = await listOpenCodeAccounts(control);
        if (!requireAccount(after, id).active) {
          throw new TypeError("OpenCode account activation was not retained");
        }
        return after;
      },
      true,
    );
  } finally {
    runtime.openCodeAccountMutationActive = false;
  }
  return stateFromAccounts(runtime, accounts);
};

export const renameSavedOpenCodeAccount = async (
  runtime: CoordinatorRuntime,
  accountId: OpenCodeAccountId,
  input: RenameOpenCodeAccount,
): Promise<OpenCodeAccountState> => {
  const id = OpenCodeAccountIdSchema.parse(accountId);
  const command = RenameOpenCodeAccountSchema.parse(input);
  beginMutation(runtime);
  let accounts: readonly OpenCodeAccount[];
  try {
    accounts = await withAccountControl(
      runtime,
      async (control) => {
        const before = await listOpenCodeAccounts(control);
        requireAccount(before, id);
        requireUniqueLabel(before, command.label, id);
        repeatMutationAdmission(runtime);
        await renameOpenCodeAccount(control, id, command.label);
        const after = await listOpenCodeAccounts(control);
        if (requireAccount(after, id).label !== command.label) {
          throw new TypeError("OpenCode account rename was not retained");
        }
        return after;
      },
      true,
    );
  } finally {
    runtime.openCodeAccountMutationActive = false;
  }
  return stateFromAccounts(runtime, accounts);
};

export const removeSavedOpenCodeAccount = async (
  runtime: CoordinatorRuntime,
  accountId: OpenCodeAccountId,
  input: RemoveOpenCodeAccount,
): Promise<OpenCodeAccountState> => {
  const id = OpenCodeAccountIdSchema.parse(accountId);
  const command = RemoveOpenCodeAccountSchema.parse(input);
  beginMutation(runtime);
  let accounts: readonly OpenCodeAccount[];
  try {
    accounts = await withAccountControl(
      runtime,
      async (control) => {
        const before = await listOpenCodeAccounts(control);
        const current = before.find((account) => account.active)?.id ?? null;
        if (current !== command.expectedActiveAccountId) {
          throw new TypeError("OpenCode active account changed");
        }
        requireAccount(before, id);
        repeatMutationAdmission(runtime);
        await removeOpenCodeAccount(control, id);
        const after = await listOpenCodeAccounts(control);
        if (after.some((account) => account.id === id)) {
          throw new TypeError("OpenCode account removal was not retained");
        }
        return after;
      },
      true,
    );
  } finally {
    runtime.openCodeAccountMutationActive = false;
  }
  return stateFromAccounts(runtime, accounts);
};

const pendingAttempt = (control: OpenCodeAccountLoginControl): OpenCodeAccountLoginAttempt =>
  OpenCodeAccountLoginAttemptSchema.parse({
    id: control.id,
    authorizationUrl: control.authorizationUrl,
    instructions: control.instructions,
    expiresAt: control.expiresAt,
    status: "PENDING",
    message: null,
  });

const releaseLogin = async (
  runtime: CoordinatorRuntime,
  terminal: OpenCodeAccountLoginAttempt,
): Promise<OpenCodeAccountLoginAttempt> => {
  const control = runtime.openCodeAccountLogin;
  if (control === null || control.id !== terminal.id) throw new TypeError("OpenCode login terminal ownership changed");
  await stopOwnedAccountControl(runtime, control.process);
  if (runtime.openCodeAccountLogin !== control)
    throw new TypeError("OpenCode login terminal ownership changed during settlement");
  runtime.openCodeAccountLogin = null;
  runtime.openCodeAccountLoginTerminal = terminal;
  return terminal;
};

export const startSavedOpenCodeAccountLogin = async (
  runtime: CoordinatorRuntime,
  input: StartOpenCodeAccountLogin,
): Promise<OpenCodeAccountLoginAttempt> => {
  const command = StartOpenCodeAccountLoginSchema.parse(input);
  // Own the mutation before the first awaited account observation.
  // The exact provider control observes and starts the same attempt.
  beginMutation(runtime);
  let control: OpenCodeProviderProcess | null = null;
  try {
    control = await startOwnedAccountControl(runtime, true);
    repeatMutationAdmission(runtime);
    const currentAccounts = await listOpenCodeAccounts(control);
    requireUniqueLabel(currentAccounts, command.label, null);
    const providerAttempt = await startOpenCodeAccountOAuth(control, command.label);
    repeatMutationAdmission(runtime);

    const id = OpenCodeAccountLoginAttemptIdSchema.parse(randomUUID());
    runtime.openCodeAccountLoginTerminal = null;
    runtime.openCodeAccountLogin = {
      id,
      providerAttemptId: providerAttempt.providerAttemptId,
      process: control,
      label: OpenCodeAccountLabelSchema.parse(command.label),
      authorizationUrl: providerAttempt.authorizationUrl,
      instructions: providerAttempt.instructions,
      expiresAt: providerAttempt.expiresAt,
    };
    control = null;
    return pendingAttempt(runtime.openCodeAccountLogin);
  } finally {
    try {
      if (control !== null) await stopOwnedAccountControl(runtime, control);
    } finally {
      runtime.openCodeAccountMutationActive = false;
    }
  }
};

const requireLogin = (
  runtime: CoordinatorRuntime,
  attemptId: OpenCodeAccountLoginAttemptId,
): OpenCodeAccountLoginControl => {
  const current = runtime.openCodeAccountLogin;
  if (current === null || current.id !== attemptId) {
    throw new TypeError("OpenCode account login attempt does not exist");
  }
  return current;
};

const withLoginOperation = async <T>(runtime: CoordinatorRuntime, operation: () => Promise<T>): Promise<T> => {
  requireRuntimeInfrastructureSound(runtime);
  if (runtime.openCodeAccountMutationActive)
    throw new TypeError("OpenCode account mutation is blocked: ACCOUNT_MUTATION_ACTIVE");
  runtime.openCodeAccountMutationActive = true;
  try {
    return await operation();
  } finally {
    runtime.openCodeAccountMutationActive = false;
  }
};

export const pollSavedOpenCodeAccountLogin = async (
  runtime: CoordinatorRuntime,
  attemptId: OpenCodeAccountLoginAttemptId,
): Promise<OpenCodeAccountLoginAttempt> =>
  withLoginOperation(runtime, async () => {
    const id = OpenCodeAccountLoginAttemptIdSchema.parse(attemptId);
    if (runtime.openCodeAccountLoginTerminal?.id === id) {
      return runtime.openCodeAccountLoginTerminal;
    }
    const control = requireLogin(runtime, id);
    const status = await pollOpenCodeAccountOAuth(control.process, control.providerAttemptId);
    if (status.status === "PENDING") return pendingAttempt(control);

    if (status.status === "COMPLETED") {
      const accounts = await listOpenCodeAccounts(control.process);
      const completedAccount = accounts.find((account) => account.label === control.label && account.active);
      if (completedAccount === undefined) {
        throw new TypeError("OpenCode login completed before the new account became the active safe projection");
      }
    }

    const terminal = OpenCodeAccountLoginAttemptSchema.parse({
      id: control.id,
      authorizationUrl: control.authorizationUrl,
      instructions: control.instructions,
      expiresAt: control.expiresAt,
      status: status.status,
      message: status.message,
    });
    return releaseLogin(runtime, terminal);
  });

export const cancelSavedOpenCodeAccountLogin = async (
  runtime: CoordinatorRuntime,
  attemptId: OpenCodeAccountLoginAttemptId,
): Promise<void> =>
  withLoginOperation(runtime, async () => {
    const id = OpenCodeAccountLoginAttemptIdSchema.parse(attemptId);
    if (runtime.openCodeAccountLoginTerminal?.id === id) return;

    const control = requireLogin(runtime, id);
    const status = await pollOpenCodeAccountOAuth(control.process, control.providerAttemptId);
    if (status.status !== "PENDING") {
      if (status.status === "COMPLETED") {
        const accounts = await listOpenCodeAccounts(control.process);
        if (!accounts.some((account) => account.label === control.label && account.active)) {
          throw new TypeError("OpenCode login completed before the new account became the active safe projection");
        }
      }
      await releaseLogin(
        runtime,
        OpenCodeAccountLoginAttemptSchema.parse({
          id: control.id,
          authorizationUrl: control.authorizationUrl,
          instructions: control.instructions,
          expiresAt: control.expiresAt,
          status: status.status,
          message: status.message,
        }),
      );
      return;
    }

    await cancelOpenCodeAccountOAuth(control.process, control.providerAttemptId);
    await releaseLogin(
      runtime,
      OpenCodeAccountLoginAttemptSchema.parse({
        id: control.id,
        authorizationUrl: control.authorizationUrl,
        instructions: control.instructions,
        expiresAt: control.expiresAt,
        status: "CANCELLED",
        message: null,
      }),
    );
  });

export const stopSavedOpenCodeAccountControl = async (runtime: CoordinatorRuntime): Promise<void> => {
  for (const control of [...runtime.activeAccountControls]) {
    await stopOwnedAccountControl(runtime, control);
  }
  runtime.openCodeAccountLogin = null;
  runtime.openCodeAccountLoginTerminal = null;
  runtime.openCodeAccountMutationActive = false;
};
