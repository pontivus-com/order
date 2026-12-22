import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statfsSync, unlinkSync } from "node:fs";
import { join, resolve, sep } from "node:path";

import { canonicalJson } from "../core/canonical.ts";
import { EffectKeySchema, type GateId, GateIdSchema, type ProjectManifest } from "../core/contracts.ts";
import { resolveVerificationGate } from "../core/governance.ts";
import { createRegularFileExclusive, fsyncParent } from "./file-write.ts";

export const processOutputLimitBytes = 64 * 1024 * 1024;
const terminationGraceMillis = 5_000;
const groupPollMillis = 50;

export type ProcessResult = Readonly<{
  exitCode: number;
  stdout: Uint8Array;
  stderr: Uint8Array;
  timedOut: boolean;
  cancelled: boolean;
}>;

export type TerminalProcessResult = Readonly<{
  exitCode: number;
  cancelled: boolean;
}>;

export type ManagedProcess = Readonly<{
  processGroupId: number;
  stdout: ReadableStream<Uint8Array> | number | undefined;
  stderr: ReadableStream<Uint8Array> | number | undefined;
  exited: Promise<number>;
  terminate: () => Promise<number>;
}>;

const sleep = (milliseconds: number): Promise<void> =>
  new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));

export const processSettlementUnproved = (error: unknown): boolean => {
  const visited = new Set<object>();
  const inspect = (value: unknown): boolean => {
    if (typeof value !== "object" || value === null || visited.has(value)) return false;
    visited.add(value);
    if ("code" in value && value.code === "PROCESS_SETTLEMENT_UNPROVED") return true;
    if (value instanceof AggregateError && value.errors.some(inspect)) return true;
    return "cause" in value && inspect(value.cause);
  };
  return inspect(error);
};

const unprovedSettlement = (cause: unknown): Error =>
  Object.assign(new Error("process group settlement could not be proved", { cause }), {
    code: "PROCESS_SETTLEMENT_UNPROVED" as const,
  });

// The child is already launched when its group id fails validation. Settle that
// child directly: signal it, observe its exit promise under a bounded wait, and
// retain every failure in the unproved-settlement cause. The settlement always
// rejects, because a valid group identity never existed for a drain to prove.
const containInvalidProcessGroup = (child: Bun.Subprocess, cause: unknown): Promise<never> => {
  const settlement = (async (): Promise<never> => {
    const failures: unknown[] = [cause];
    try {
      child.kill("SIGKILL");
    } catch (killFailure) {
      failures.push(killFailure);
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let observed = false;
    try {
      observed = await Promise.race([
        child.exited.then(
          () => true,
          (exitFailure: unknown) => {
            failures.push(exitFailure);
            return false;
          },
        ),
        new Promise<boolean>((resolvePromise) => {
          timer = setTimeout(() => resolvePromise(false), terminationGraceMillis);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (!observed) {
      failures.push(new TypeError("launched child termination was not observed within the containment bound"));
    }
    throw unprovedSettlement(new AggregateError(failures, "spawned process did not expose a valid process-group id"));
  })();
  // A caller may surface the synchronous throw without awaiting the settlement;
  // keep the bounded containment alive without an unhandled rejection.
  void settlement.catch(() => undefined);
  return settlement;
};

const asErrorCode = (error: unknown): string | null =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : null;

const processGroupExists = (processGroupId: number): boolean => {
  try {
    process.kill(-processGroupId, 0);
    return true;
  } catch (error) {
    if (asErrorCode(error) === "ESRCH") return false;
    throw error;
  }
};

const signalProcessGroup = (processGroupId: number, signal: "SIGTERM" | "SIGKILL"): void => {
  try {
    process.kill(-processGroupId, signal);
  } catch (error) {
    if (asErrorCode(error) === "ESRCH") return;
    throw error;
  }
};

const awaitGroupExit = async (processGroupId: number, deadlineMillis: number): Promise<boolean> => {
  while (Date.now() < deadlineMillis) {
    if (!processGroupExists(processGroupId)) return true;
    await sleep(groupPollMillis);
  }
  return !processGroupExists(processGroupId);
};

const terminateProcessGroup = async (processGroupId: number, childExit: Promise<number>): Promise<number> => {
  signalProcessGroup(processGroupId, "SIGTERM");
  const termDeadline = Date.now() + terminationGraceMillis;
  if (!(await awaitGroupExit(processGroupId, termDeadline))) {
    signalProcessGroup(processGroupId, "SIGKILL");
  }

  const exitCode = await childExit;
  const killDeadline = Date.now() + terminationGraceMillis;
  if (!(await awaitGroupExit(processGroupId, killDeadline))) {
    throw new TypeError("process group still exists after SIGKILL and child settlement");
  }
  return exitCode;
};

const validateProcessRequest = (
  argv: readonly string[],
  cwd: string,
  environment: Readonly<Record<string, string>>,
): void => {
  if (argv.length === 0 || argv[0] === "") {
    throw new TypeError("process argv must contain an executable");
  }
  if (cwd.length === 0) throw new TypeError("process cwd must be non-empty");
  if (process.platform !== "linux") {
    throw new TypeError("Order process-group execution requires Linux");
  }
  for (const [name, value] of Object.entries(environment)) {
    if (name.length === 0 || name.includes("=") || value.includes("\0")) {
      throw new TypeError("process environment contains an invalid entry");
    }
  }
};

export const startManagedProcess = (
  argv: readonly string[],
  cwd: string,
  environment: Readonly<Record<string, string>>,
  options: Readonly<{
    terminal?: boolean;
    stdin?: Uint8Array;
    fileDescriptor3?: number;
  }> = {},
): ManagedProcess => {
  validateProcessRequest(argv, cwd, environment);
  if (options.terminal && options.stdin !== undefined) {
    throw new TypeError("terminal process cannot also receive buffered stdin");
  }

  const stdio: ["ignore", "ignore", "ignore", number] | undefined =
    options.fileDescriptor3 === undefined ? undefined : ["ignore", "ignore", "ignore", options.fileDescriptor3];
  const child = Bun.spawn([...argv], {
    cwd,
    env: { ...environment },
    detached: true,
    ...(stdio === undefined
      ? {
          stdin: options.terminal ? "inherit" : (options.stdin ?? "ignore"),
          stdout: options.terminal ? "inherit" : "pipe",
          stderr: options.terminal ? "inherit" : "pipe",
        }
      : { stdio }),
  });

  const processGroupId = child.pid;
  if (!Number.isInteger(processGroupId) || processGroupId <= 0) {
    // The child was already launched before its group id failed validation. With
    // no valid id the group drain cannot signal it, so contain the launched child
    // directly and await its termination under a bound. Every caller surfaces
    // the same unproved-settlement failure as any other post-spawn drain, with
    // no child left uncontrolled outside a drain-covered try.
    const cause = new TypeError("spawned process did not expose a valid process-group id");
    const settlement = containInvalidProcessGroup(child, cause);
    throw Object.assign(new Error("process group settlement could not be proved", { cause }), {
      code: "PROCESS_SETTLEMENT_UNPROVED" as const,
      settlement,
    });
  }

  const exited = child.exited;
  return {
    processGroupId,
    stdout: child.stdout,
    stderr: child.stderr,
    exited,
    terminate: async () => {
      try {
        return await (processGroupExists(processGroupId) ? terminateProcessGroup(processGroupId, exited) : exited);
      } catch (error) {
        throw unprovedSettlement(error);
      }
    },
  };
};

// The invalid-pgid throw is synchronous. A custody caller awaits its bounded
// child containment before the failure reaches it, so no launched child escapes
// observation; callers that surface the throw directly still leave the bounded
// containment running.
const startSettledManagedProcess = async (...args: Parameters<typeof startManagedProcess>): Promise<ManagedProcess> => {
  try {
    return startManagedProcess(...args);
  } catch (error) {
    const settlement = (error as { settlement?: Promise<never> }).settlement;
    if (settlement !== undefined) return await settlement;
    throw error;
  }
};

// Acquire a Linux open-file-description lock through the bounded helper and
// retain the caller-owned descriptor after the helper exits.
export const acquireDescriptorLock = (descriptor: number): void => {
  if (!Number.isInteger(descriptor) || descriptor < 3) throw new TypeError("invalid lock descriptor");
  const result = Bun.spawnSync(["flock", "-x", "-n", "-E", "75", "3"], {
    stdio: ["ignore", "ignore", "ignore", descriptor],
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
  });
  if (result.exitCode === 75) throw new TypeError("descriptor lock is already owned");
  if (result.exitCode !== 0) {
    throw new TypeError(`descriptor lock acquisition failed: exit ${result.exitCode}`);
  }
};

type OrderServiceUnit = "pontivus-order.service" | "gateweft.service";

export type InstalledServiceContainment = Readonly<{
  unit: OrderServiceUnit;
  group: string;
  invocationId: string;
  mainPid: number;
  activity: "active" | "activating" | "inactive";
}>;

export type ServiceContainmentEffects = Readonly<{
  property: (unit: string, property: string, cwd: string, environment: NodeJS.ProcessEnv) => string;
  processGroup: (pid: number) => string;
  groupMembers: (group: string) => readonly number[];
}>;

const canonicalControlGroup = (group: string): string => {
  if (
    !group.startsWith("/") ||
    group === "/" ||
    resolve(group) !== group ||
    group.includes("\\") ||
    /[\x00-\x1f\x7f]/.test(group)
  ) {
    throw new TypeError("unsupported systemd control-group identity");
  }
  return group;
};

const processControlGroup = (pid: number): string => {
  if (!Number.isSafeInteger(pid) || pid < 1) throw new TypeError("invalid main process identity");
  const unified = readFileSync(`/proc/${pid}/cgroup`, "utf8")
    .split("\n")
    .filter((line) => line.startsWith("0::"));
  if (unified.length !== 1) throw new TypeError("unified process control-group membership is unavailable");
  const group = unified[0]?.slice(3);
  return group === "/" ? group : canonicalControlGroup(group);
};

const controlGroupMembers = (group: string): readonly number[] => {
  const mount = "/sys/fs/cgroup";
  if (realpathSync(mount) !== mount || statfsSync(mount).type !== 0x63677270) {
    throw new TypeError("unified Linux cgroup filesystem is unavailable");
  }
  const path = join(mount, canonicalControlGroup(group).slice(1));
  const members = new Set<number>();
  const visit = (directory: string): void => {
    const stat = lstatSync(directory, { throwIfNoEntry: false });
    if (stat === undefined) return;
    if (!stat.isDirectory() || realpathSync(directory) !== directory || statfsSync(directory).type !== 0x63677270)
      throw new TypeError("control-group directory identity changed");
    for (const line of readFileSync(join(directory, "cgroup.procs"), "utf8").trim().split(/\s+/).filter(Boolean)) {
      const pid = Number(line);
      if (!/^[1-9][0-9]*$/.test(line) || !Number.isSafeInteger(pid))
        throw new TypeError("invalid control-group member");
      members.add(pid);
    }
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw new TypeError("unexpected control-group alias");
      if (entry.isDirectory()) visit(join(directory, entry.name));
    }
  };
  visit(path);
  return [...members];
};

const serviceContainmentEffects: ServiceContainmentEffects = {
  property: (unit, property, cwd, environment) => {
    const result = Bun.spawnSync(["systemctl", "--user", "show", `--property=${property}`, "--value", "--", unit], {
      cwd,
      env: { ...environment },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    if (result.exitCode !== 0) throw new TypeError(`cannot observe systemd ${unit} ${property}`);
    return new TextDecoder("utf-8", { fatal: true }).decode(result.stdout).trim();
  },
  processGroup: processControlGroup,
  groupMembers: controlGroupMembers,
};

// A stopped unit can have no ControlGroup property. Resolve its exact path
// from the user manager root slice and the unit's effective slice hierarchy.
const inactiveUnitGroup = (unit: OrderServiceUnit, slice: string, root: string): string => {
  canonicalControlGroup(root);
  if (slice === "-.slice") return canonicalControlGroup(`${root}/${unit}`);
  if (!/^[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*\.slice$/.test(slice)) {
    throw new TypeError(`unsupported effective systemd slice: ${slice}`);
  }
  const parts = slice.slice(0, -6).split("-");
  return canonicalControlGroup(
    `${root}/${parts.map((_, i) => `${parts.slice(0, i + 1).join("-")}.slice`).join("/")}/${unit}`,
  );
};

export const observeInstalledServiceContainment = (
  unit: OrderServiceUnit,
  fragment: string,
  launcher: string | null,
  cwd: string,
  environment: NodeJS.ProcessEnv,
  effects: ServiceContainmentEffects = serviceContainmentEffects,
): InstalledServiceContainment => {
  const property = (name: string) => effects.property(unit, name, cwd, environment);
  if (property("Id") !== unit || property("FragmentPath") !== fragment) {
    throw new TypeError(`installed service identity does not match the selected unit: ${unit}`);
  }
  const execStart = property("ExecStart");
  const effectiveLauncher = /^\{ path=(.*?) ; argv\[\]=(.*?) ;/.exec(execStart);
  if (
    effectiveLauncher === null ||
    !effectiveLauncher[1]?.startsWith("/") ||
    (launcher !== null && effectiveLauncher[1] !== launcher) ||
    effectiveLauncher[2] !== `${effectiveLauncher[1]} daemon` ||
    execStart.split("{ path=").length !== 2
  )
    throw new TypeError(`installed service launcher identity mismatch: ${unit}`);
  const finalSignal = property("FinalKillSignal");
  if (
    property("KillMode") !== "control-group" ||
    property("SendSIGKILL") !== "yes" ||
    !["", "9", "SIGKILL", "KILL"].includes(finalSignal)
  ) {
    throw new TypeError(`installed service does not prove effective control-group containment: ${unit}`);
  }
  const activity = property("ActiveState");
  if (activity !== "active" && activity !== "activating" && activity !== "inactive") {
    throw new TypeError(`unsupported service activity: ${unit}: ${activity}`);
  }
  const mainPidText = property("MainPID");
  const mainPid = Number(mainPidText);
  if (!/^(0|[1-9][0-9]*)$/.test(mainPidText) || !Number.isSafeInteger(mainPid))
    throw new TypeError("invalid service MainPID");
  const invocationId = property("InvocationID");
  const actualGroup = property("ControlGroup");
  const root = effects.property("-.slice", "ControlGroup", cwd, environment);
  const expectedGroup = inactiveUnitGroup(unit, property("Slice"), root);
  const group = actualGroup === "" ? expectedGroup : canonicalControlGroup(actualGroup);
  if (group !== expectedGroup) throw new TypeError("service control group does not match its effective slice");
  if (activity === "inactive") {
    if (mainPid !== 0 || (invocationId !== "" && !/^[0-9a-f]{32}$/.test(invocationId))) {
      throw new TypeError("inactive service retains unexpected main-process identity");
    }
  } else if (
    actualGroup === "" ||
    mainPid < 1 ||
    !/^[0-9a-f]{32}$/.test(invocationId) ||
    /^0+$/.test(invocationId) ||
    effects.processGroup(mainPid) !== group
  ) {
    throw new TypeError("active installed service main-process containment cannot be proved");
  }
  return { unit, group, invocationId, mainPid, activity };
};

export const requireEmptyServiceControlGroup = (
  service: InstalledServiceContainment,
  exceptPid = 0,
  effects: ServiceContainmentEffects = serviceContainmentEffects,
): void => {
  const members = effects.groupMembers(service.group);
  if (members.some((pid) => pid !== exceptPid) || (exceptPid !== 0 && !members.includes(exceptPid))) {
    throw new TypeError(`installed service control group retains unproved processes: ${service.group}`);
  }
};

export const observeCurrentInstalledService = (environment: NodeJS.ProcessEnv): InstalledServiceContainment | null => {
  const group = processControlGroup(process.pid);
  if (!group.endsWith("/pontivus-order.service")) return null;
  const home = environment.HOME;
  if (home === undefined || !home.startsWith("/")) throw new TypeError("installed daemon HOME is unavailable");
  const fragment = join(environment.XDG_CONFIG_HOME ?? join(home, ".config"), "systemd/user/pontivus-order.service");
  const service = observeInstalledServiceContainment("pontivus-order.service", fragment, null, home, environment);
  if (
    service.group !== group ||
    service.mainPid !== process.pid ||
    service.activity === "inactive" ||
    environment.INVOCATION_ID !== service.invocationId
  ) {
    throw new TypeError("current daemon is not the verified installed service invocation");
  }
  return service;
};

const readBounded = async (
  stream: ReadableStream<Uint8Array> | number | undefined,
  requestStop: () => void,
): Promise<Uint8Array> => {
  if (!(stream instanceof ReadableStream)) return new Uint8Array();

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      length += value.byteLength;
      if (length > processOutputLimitBytes) {
        requestStop();
        throw new TypeError("process output exceeded the bounded capture limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
};

export const runProcess = async (
  argv: readonly string[],
  cwd: string,
  environment: Readonly<Record<string, string>>,
  timeoutSeconds: number,
  cancellationSignal?: AbortSignal,
  stdin?: Uint8Array,
  onSpawn?: (processGroupId: number) => void,
): Promise<ProcessResult> => {
  if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 86400) {
    throw new TypeError("process timeoutSeconds must be an integer from 1 through 86400");
  }

  if (cancellationSignal?.aborted) {
    return { exitCode: 1, stdout: new Uint8Array(), stderr: new Uint8Array(), timedOut: false, cancelled: true };
  }
  const child = await startSettledManagedProcess(argv, cwd, environment, { stdin });

  let stopReason: "TIMEOUT" | "CANCELLED" | "OUTPUT_LIMIT" | null = null;
  let resolveStop!: (reason: "TIMEOUT" | "CANCELLED" | "OUTPUT_LIMIT") => void;
  const stopPromise = new Promise<"TIMEOUT" | "CANCELLED" | "OUTPUT_LIMIT">((resolvePromise) => {
    resolveStop = resolvePromise;
  });
  const requestStop = (reason: "TIMEOUT" | "CANCELLED" | "OUTPUT_LIMIT"): void => {
    if (stopReason !== null) return;
    stopReason = reason;
    resolveStop(reason);
  };

  const stdoutPromise = readBounded(child.stdout, () => requestStop("OUTPUT_LIMIT"));
  const stderrPromise = readBounded(child.stderr, () => requestStop("OUTPUT_LIMIT"));
  const timeout = setTimeout(() => requestStop("TIMEOUT"), timeoutSeconds * 1000);
  const abortListener = (): void => requestStop("CANCELLED");
  if (cancellationSignal?.aborted) requestStop("CANCELLED");
  cancellationSignal?.addEventListener("abort", abortListener, { once: true });

  let exitCode: number;
  try {
    // Optional, additive notification for custody persistence; any failure is
    // settled by the same drain/finally path as the invocation itself.
    onSpawn?.(child.processGroupId);
    const outcome = await Promise.race([
      child.exited.then((code) => ({ kind: "EXIT" as const, code })),
      stopPromise.then((reason) => ({ kind: "STOP" as const, reason })),
    ]);
    exitCode = outcome.kind === "EXIT" ? outcome.code : await child.terminate();
    // A detached leader may exit while descendants still own the group. The
    // process-group proof is the settlement boundary on every exit path.
    if (processGroupExists(child.processGroupId)) {
      await child.terminate();
    } else {
      await child.exited;
    }

    const [stdout, stderr] = await Promise.all([stdoutPromise, stderrPromise]);
    return {
      exitCode,
      stdout,
      stderr,
      timedOut: stopReason === "TIMEOUT",
      cancelled: stopReason === "CANCELLED",
    };
  } catch (error) {
    try {
      if (processGroupExists(child.processGroupId)) {
        await child.terminate();
      } else {
        await child.exited;
      }
      await Promise.allSettled([stdoutPromise, stderrPromise]);
    } catch (settlement) {
      throw unprovedSettlement(new AggregateError([error, settlement], "process failure and failed drain"));
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    cancellationSignal?.removeEventListener("abort", abortListener);
  }
};

export const runTerminalProcess = async (
  argv: readonly string[],
  cwd: string,
  environment: Readonly<Record<string, string>>,
  cancellationSignal?: AbortSignal,
): Promise<TerminalProcessResult> => {
  if (cancellationSignal?.aborted) return { exitCode: 130, cancelled: true };
  const child = await startSettledManagedProcess(argv, cwd, environment, { terminal: true });
  let cancelled = false;
  let resolveStop!: () => void;
  const stopPromise = new Promise<void>((resolvePromise) => {
    resolveStop = resolvePromise;
  });
  const requestStop = (): void => {
    if (cancelled) return;
    cancelled = true;
    resolveStop();
  };
  const interrupt = (): void => requestStop();
  const terminate = (): void => requestStop();

  process.once("SIGINT", interrupt);
  process.once("SIGTERM", terminate);
  const abortListener = (): void => requestStop();
  if (cancellationSignal?.aborted) requestStop();
  cancellationSignal?.addEventListener("abort", abortListener, { once: true });

  try {
    const outcome = await Promise.race([
      child.exited.then((exitCode) => ({ kind: "EXIT" as const, exitCode })),
      stopPromise.then(() => ({ kind: "STOP" as const })),
    ]);
    const exitCode = outcome.kind === "EXIT" ? outcome.exitCode : await child.terminate();
    if (processGroupExists(child.processGroupId)) {
      await child.terminate();
    } else {
      await child.exited;
    }
    return { exitCode, cancelled };
  } catch (error) {
    try {
      await child.terminate();
    } catch (settlement) {
      throw unprovedSettlement(new AggregateError([error, settlement], "terminal process failure and failed drain"));
    }
    throw error;
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
    cancellationSignal?.removeEventListener("abort", abortListener);
  }
};

const inheritedEnvironment = (names: readonly string[], source: NodeJS.ProcessEnv): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const name of names) {
    const value = source[name];
    if (value !== undefined) result[name] = value;
  }
  return result;
};

// §40.1/§14 signed operation execution. Array-form argv only: this request
// has no shell, command, script or interpolation field and the executor never
// constructs one. inheritEnv names are resolved from the daemon runtime; their
// values stay inside this module, are never returned, serialized or persisted,
// and are only ever compared against captured bytes in memory.
export type OperationExecutionRequest = Readonly<{
  argv: readonly string[];
  cwd: string;
  timeoutSeconds: number;
  inheritEnv: readonly string[];
  stdin?: Uint8Array;
}>;

export type OperationDisclosureGuard = Readonly<{
  assertUndisclosed: (stdout: Uint8Array, stderr: Uint8Array, evidence: readonly Uint8Array[]) => void;
  assertBytesUndisclosed: (bytes: Uint8Array) => void;
}>;

const utf8Encoder = new TextEncoder();

const byteSequenceOccurs = (haystack: Uint8Array, needle: Uint8Array): boolean => {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let start = 0; start <= haystack.length - needle.length; start += 1) {
    let matched = true;
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (haystack[start + offset] !== needle[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
};

const resolveInheritedEnvironmentStrict = (
  names: readonly string[],
  source: NodeJS.ProcessEnv,
): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const name of names) {
    if (name.length === 0 || name.includes("=") || name.includes("\0")) {
      throw new TypeError("operation inheritEnv contains an invalid environment name");
    }
    const value = source[name];
    if (value === undefined) {
      throw new TypeError(`operation inheritEnv name is absent at runtime: ${name}`);
    }
    result[name] = value;
  }
  return result;
};

export const inheritedEnvironmentDisclosureGuard = (
  names: readonly string[],
  source: NodeJS.ProcessEnv,
): OperationDisclosureGuard => {
  const forbidden: Uint8Array[] = [];
  for (const value of Object.values(resolveInheritedEnvironmentStrict(names, source))) {
    if (value.length > 0) forbidden.push(utf8Encoder.encode(value));
  }
  const assertBytesUndisclosed = (bytes: Uint8Array): void => {
    if (forbidden.some((value) => byteSequenceOccurs(bytes, value))) {
      // The disclosed value is never named here and never persisted anywhere.
      throw new TypeError("inherited environment value was disclosed in operation output or evidence");
    }
  };
  return {
    assertBytesUndisclosed,
    assertUndisclosed: (stdout, stderr, evidence) => {
      assertBytesUndisclosed(stdout);
      assertBytesUndisclosed(stderr);
      for (const bytes of evidence) assertBytesUndisclosed(bytes);
    },
  };
};

// §40.2 cross-restart physical custody. Receipts are owner-only regular files
// named by the sanitized EffectKey; a group id is persisted only for a launched
// group and is reclaimed only after drainage.
const operationCustodyDirectory = (stateRoot: string): string => {
  const directory = join(resolve(stateRoot), "operation-custody");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = lstatSync(directory, { throwIfNoEntry: false });
  if (stat === undefined || !stat.isDirectory() || stat.isSymbolicLink()) {
    throw new TypeError("operation custody directory must be a real directory");
  }
  return directory;
};

export const writeOperationCustodyReceipt = (stateRoot: string, effectKey: string, processGroupId: number): void => {
  const key = EffectKeySchema.parse(effectKey);
  if (!Number.isSafeInteger(processGroupId) || processGroupId < 1) {
    throw new TypeError("operation custody receipt requires a positive process-group id");
  }
  const target = join(operationCustodyDirectory(stateRoot), key);
  // createRegularFileExclusive links a fully fsynced owner-only regular file
  // atomically and refuses an existing receipt for the same key.
  createRegularFileExclusive(target, utf8Encoder.encode(canonicalJson({ effectKey: key, processGroupId })), 0o600);
};

export const clearOperationCustodyReceipt = (stateRoot: string, effectKey: string): void => {
  const target = join(operationCustodyDirectory(stateRoot), EffectKeySchema.parse(effectKey));
  const stat = lstatSync(target, { throwIfNoEntry: false });
  if (stat === undefined) return;
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new TypeError("operation custody receipt is not a regular file");
  }
  unlinkSync(target);
  fsyncParent(target);
};

export const readOperationCustodyReceipts = (
  stateRoot: string,
): readonly { effectKey: string; processGroupId: number }[] => {
  const directory = operationCustodyDirectory(stateRoot);
  const receipts: { effectKey: string; processGroupId: number }[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = join(directory, entry.name);
    const stat = lstatSync(absolute);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new TypeError("unsafe operation custody entry");
    }
    const effectKey = EffectKeySchema.parse(entry.name);
    const parsed: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(readFileSync(absolute))),
    );
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new TypeError("malformed operation custody receipt");
    }
    const record = parsed as Record<string, unknown>;
    if (
      record.effectKey !== effectKey ||
      typeof record.processGroupId !== "number" ||
      !Number.isSafeInteger(record.processGroupId) ||
      record.processGroupId < 1
    ) {
      throw new TypeError("malformed operation custody receipt");
    }
    receipts.push({ effectKey, processGroupId: record.processGroupId });
  }
  return receipts.sort((left, right) =>
    left.effectKey < right.effectKey ? -1 : left.effectKey > right.effectKey ? 1 : 0,
  );
};

export const drainOperationProcessGroup = async (processGroupId: number): Promise<boolean> => {
  if (!Number.isSafeInteger(processGroupId) || processGroupId < 1) return false;
  try {
    if (!processGroupExists(processGroupId)) return true;
    await terminateProcessGroup(processGroupId, Promise.resolve(0));
    return !processGroupExists(processGroupId);
  } catch {
    return false;
  }
};

export const runOperation = async (
  request: OperationExecutionRequest,
  environment: NodeJS.ProcessEnv = process.env,
  cancellationSignal?: AbortSignal,
  onSpawn?: (processGroupId: number) => void,
): Promise<Readonly<{ result: ProcessResult; disclosureGuard: OperationDisclosureGuard; processGroupId: number }>> => {
  if (!Array.isArray(request.argv) || request.argv.length === 0) {
    throw new TypeError("operation argv must be a non-empty array-form list");
  }
  const disclosureGuard = inheritedEnvironmentDisclosureGuard(request.inheritEnv, environment);
  const inherited = resolveInheritedEnvironmentStrict(request.inheritEnv, environment);
  // runProcess owns array validation, process-group custody, bounded timeout
  // and output capture, and drains the group on success, refusal and
  // interruption. No disposable copy is reclaimed until this settles.
  let processGroupId: number | null = null;
  const result = await runProcess(
    request.argv,
    request.cwd,
    inherited,
    request.timeoutSeconds,
    cancellationSignal,
    request.stdin,
    (launched) => {
      processGroupId = launched;
      // Notify at spawn time so custody can be persisted before the process
      // is awaited; a crash during invocation is then still recoverable.
      onSpawn?.(launched);
    },
  );
  if (processGroupId === null || !Number.isSafeInteger(processGroupId) || processGroupId < 1) {
    throw new TypeError("operation did not expose a valid launched process-group id");
  }
  // Fail closed before returning any captured bytes that disclose a value.
  disclosureGuard.assertUndisclosed(result.stdout, result.stderr, []);
  return { result, disclosureGuard, processGroupId };
};

const resolveGateCwd = (repositoryRoot: string, cwd: string): string => {
  const lexicalRoot = resolve(repositoryRoot);
  const root = realpathSync(lexicalRoot);
  if (root !== lexicalRoot) throw new TypeError("verification repository root must be canonical");
  const target = cwd === "." ? root : resolve(root, cwd);
  const physicalTarget = realpathSync(target);
  if (physicalTarget !== root && !physicalTarget.startsWith(`${root}${sep}`)) {
    throw new TypeError("verification cwd escapes repository root");
  }
  return physicalTarget;
};

export const runVerificationGate = async (
  repositoryRoot: string,
  manifest: ProjectManifest,
  gateId: GateId,
  environment: NodeJS.ProcessEnv = process.env,
  cancellationSignal?: AbortSignal,
): Promise<ProcessResult> => {
  const canonicalGateId = GateIdSchema.parse(gateId);
  const gate = resolveVerificationGate(manifest, canonicalGateId);
  return runProcess(
    gate.argv,
    resolveGateCwd(repositoryRoot, gate.cwd),
    inheritedEnvironment(gate.inheritEnv, environment),
    gate.timeoutSeconds,
    cancellationSignal,
  );
};
