import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  openSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";

import { runCli } from "../src/cli.ts";
import { processSettlementUnproved, runProcess } from "../src/shell/process.ts";
import { claimStateRootCustody, settleStateRootCustody, statePaths } from "../src/shell/runtime.ts";

type ScenarioArgs = readonly string[];

const asErrorCode = (error: unknown): string | null =>
  typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : null;

const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};

const custodyState = (path: string): string | undefined => {
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  return typeof value === "object" && value !== null && "state" in value && typeof value.state === "string"
    ? value.state
    : undefined;
};

const waitForDescendantExit = async (pid: number): Promise<boolean> => {
  for (let index = 0; index < 40; index += 1) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (asErrorCode(error) === "ESRCH") return true;
      throw error;
    }
    await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 25));
  }
  return false;
};

const timeoutProcessGroup = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const pidFile = requireArg(args, 1);
  const env = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    PIDFILE: pidFile,
  };
  const result = await runProcess(
    ["bash", "-c", 'sleep 300 & echo "$!" > "$PIDFILE.tmp" && mv -- "$PIDFILE.tmp" "$PIDFILE" && wait'],
    root,
    env,
    1,
  );
  const pid = Number(readFileSync(pidFile, "utf8").trim());
  if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error("invalid descendant pid");
  console.log(
    JSON.stringify({
      timedOut: result.timedOut,
      cancelled: result.cancelled,
      descendantDead: await waitForDescendantExit(pid),
    }),
  );
};

const cancelledVerificationSpawn = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const marker = requireArg(args, 1);
  const controller = new AbortController();
  controller.abort();
  const result = await runProcess(
    ["bash", "-c", 'printf started > "$MARKER"'],
    root,
    { PATH: process.env.PATH ?? "/usr/bin:/bin", MARKER: marker },
    30,
    controller.signal,
  );
  console.log(
    JSON.stringify({
      cancelled: result.cancelled,
      timedOut: result.timedOut,
      spawned: existsSync(marker),
    }),
  );
};

const explicitCancellationGroupCleanup = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const pidFile = requireArg(args, 1);
  const controller = new AbortController();
  const env = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    PIDFILE: pidFile,
  };
  const running = runProcess(
    ["bash", "-c", 'sleep 300 & echo "$!" > "$PIDFILE.tmp" && mv -- "$PIDFILE.tmp" "$PIDFILE" && wait'],
    root,
    env,
    30,
    controller.signal,
  );
  for (let index = 0; index < 100 && !existsSync(pidFile); index += 1) {
    await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 10));
  }
  if (!existsSync(pidFile)) throw new Error("descendant pid was not recorded");
  const pid = Number(readFileSync(pidFile, "utf8").trim());
  if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error("invalid descendant pid");
  // The atomically published PID must identify a live descendant before cancellation.
  process.kill(pid, 0);
  controller.abort();
  const result = await running;
  console.log(
    JSON.stringify({
      timedOut: result.timedOut,
      cancelled: result.cancelled,
      descendantDead: await waitForDescendantExit(pid),
    }),
  );
};

const processDrain = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const leaderFile = requireArg(args, 1);
  const pidFile = requireArg(args, 2);
  const result = await runProcess(
    [
      "bash",
      "-c",
      'printf "%s" "$$" > "$LEADERFILE.tmp" && mv -- "$LEADERFILE.tmp" "$LEADERFILE"; sleep 300 & echo "$!" > "$PIDFILE.tmp" && mv -- "$PIDFILE.tmp" "$PIDFILE"; exit 0',
    ],
    root,
    { PATH: process.env.PATH ?? "/usr/bin:/bin", LEADERFILE: leaderFile, PIDFILE: pidFile },
    30,
  );
  const leader = Number(readFileSync(leaderFile, "utf8").trim());
  let groupDrained = false;
  try {
    process.kill(-leader, 0);
  } catch {
    groupDrained = true;
  }
  console.log(
    JSON.stringify({
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      cancelled: result.cancelled,
      groupDrained,
    }),
  );
};

const directCustody = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const pidFile = requireArg(args, 1);
  const binary = requireArg(args, 2);
  const kill = process.kill.bind(process);
  process.kill = (pid: number, signal?: string | number): true => {
    if (existsSync(pidFile) && pid === -Number(readFileSync(pidFile, "utf8"))) {
      throw Object.assign(new Error("injected group observation failure"), { code: "EACCES" });
    }
    return kill(pid, signal);
  };
  let refused = false;
  try {
    await runCli(["provider", "login", "openai"], {
      ...process.env,
      PONTIVUS_ORDER_STATE_ROOT: root,
      PONTIVUS_ORDER_OPENCODE_BIN: binary,
    });
  } catch (error) {
    refused = processSettlementUnproved(error) && processSettlementUnproved(new Error("wrapped", { cause: error }));
  } finally {
    process.kill = kill;
  }
  const recordPath = `${root}/invocation-custody.json`;
  const owned = custodyState(recordPath) === "OWNED";
  let duplicateRefused = false;
  try {
    claimStateRootCustody(root);
  } catch {
    duplicateRefused = true;
  }
  let groupDrained = false;
  try {
    kill(-Number(readFileSync(pidFile, "utf8")), 0);
  } catch (error) {
    groupDrained = asErrorCode(error) === "ESRCH";
  }
  if (groupDrained) await settleStateRootCustody(root);
  const drained = custodyState(recordPath) === "DRAINED";
  console.log(JSON.stringify({ refused, owned, duplicateRefused, groupDrained, drained }));
};

const stateRootHolder = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const ready = requireArg(args, 1);
  const release = requireArg(args, 2);
  claimStateRootCustody(root);
  let duplicateRefused = false;
  try {
    claimStateRootCustody(root);
  } catch {
    duplicateRefused = true;
  }
  const lockPath = statePaths(root).lock;
  const descriptor = openSync(lockPath, constants.O_RDWR | constants.O_NOFOLLOW);
  const tryLock = (owned: number): number =>
    Bun.spawnSync(["flock", "-x", "-n", "-E", "75", "3"], {
      stdio: ["ignore", "ignore", "ignore", owned],
    }).exitCode;
  try {
    const contention = tryLock(descriptor);
    const ordinary = Bun.spawn(["sleep", "30"], { stdio: ["ignore", "ignore", "ignore"] });
    try {
      const lock = fstatSync(descriptor);
      const inherited = readdirSync(`/proc/${ordinary.pid}/fd`).some((entry) => {
        const candidate = statSync(`/proc/${ordinary.pid}/fd/${entry}`);
        return candidate.dev === lock.dev && candidate.ino === lock.ino;
      });
      writeFileSync(ready, JSON.stringify({ duplicateRefused, contention, inherited }));
      while (!existsSync(release)) await Bun.sleep(10);
      await settleStateRootCustody(root);
      // The child remains alive during release; no inherited lock may
      // prolong custody after the owning descriptor closes.
      if (tryLock(descriptor) !== 0) throw new Error("descriptor remained locked after owner release");
    } finally {
      ordinary.kill();
      await ordinary.exited;
    }
  } finally {
    closeSync(descriptor);
  }
};

const claimSameRoot = async (args: ScenarioArgs): Promise<void> => {
  claimStateRootCustody(requireArg(args, 0));
};

const claimDifferentRoot = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  claimStateRootCustody(root);
  await settleStateRootCustody(root);
};

const reacquireRoot = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  claimStateRootCustody(root);
  await settleStateRootCustody(root);
};

const run = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "timeout-process-group":
      return timeoutProcessGroup(args);
    case "cancelled-verification-spawn":
      return cancelledVerificationSpawn(args);
    case "explicit-cancellation-cleanup":
      return explicitCancellationGroupCleanup(args);
    case "process-drain":
      return processDrain(args);
    case "direct-custody":
      return directCustody(args);
    case "state-root-holder":
      return stateRootHolder(args);
    case "claim-same-root":
      return claimSameRoot(args);
    case "claim-different-root":
      return claimDifferentRoot(args);
    case "reacquire-root":
      return reacquireRoot(args);
    default:
      throw new TypeError(`unknown scenario: ${String(name)}`);
  }
};

await run();
