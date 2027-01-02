import { createInterface } from "node:readline/promises";
import type { Database } from "bun:sqlite";
import { backupOrder, restoreOrder } from "./shell/lifecycle-backup.ts";
import { readOrderConfig } from "./shell/config.ts";
import { loginOpenCodeProvider } from "./shell/opencode-account";

import { processSettlementUnproved } from "./shell/process.ts";
import { claimStateRootCustody, loadDaemonToken, resolveStateRoot, settleStateRootCustody } from "./shell/runtime.ts";
import { runGuidedSetup, type SetupQuestion } from "./shell/setup.ts";
import { startUatGateway, uatNetworkAddresses } from "./shell/uat-gateway.ts";
import { orderVersion } from "./version.ts";

const jsonHeaders = {
  "Content-Type": "application/json",
} as const;

const requireSuccess = async (response: Response): Promise<Response> => {
  if (response.ok) return response;
  let detail = `HTTP ${response.status}`;
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && "message" in body && typeof body.message === "string") {
      detail = body.message;
    }
  } catch {
    // Keep status detail when the daemon did not return canonical JSON.
  }
  throw new TypeError(detail);
};

const daemonRequest = async (
  environment: NodeJS.ProcessEnv,
  path: string,
  init: RequestInit = {},
): Promise<Response> => {
  const stateRoot = resolveStateRoot(environment);
  const token = loadDaemonToken(stateRoot);
  const { resolveDaemonBind } = await import("./daemon/server.ts");
  const bind = resolveDaemonBind(environment.PONTIVUS_ORDER_BIND);
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return requireSuccess(
    await fetch(`${bind.origin}${path}`, {
      ...init,
      headers,
    }),
  );
};

const waitForSignal = (): Promise<"SIGINT" | "SIGTERM"> =>
  new Promise((resolvePromise) => {
    const onInt = (): void => resolvePromise("SIGINT");
    const onTerm = (): void => resolvePromise("SIGTERM");
    process.once("SIGINT", onInt);
    process.once("SIGTERM", onTerm);
  });

type Question = SetupQuestion;

const terminalQuestion: Question = async (prompt) => {
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await input.question(prompt);
  } finally {
    input.close();
  }
};

const withDirectStateRootCustody = async <T>(
  environment: NodeJS.ProcessEnv,
  operation: () => Promise<T>,
): Promise<T> => {
  const stateRoot = resolveStateRoot(environment);
  claimStateRootCustody(stateRoot);
  let result: T;
  try {
    result = await operation();
  } catch (error) {
    if (processSettlementUnproved(error)) throw error;
    try {
      await settleStateRootCustody(stateRoot);
    } catch (settlement) {
      throw new AggregateError([error, settlement], "direct operation and custody settlement failed");
    }
    throw error;
  }
  await settleStateRootCustody(stateRoot);
  return result;
};

const verifyOfflineHistory = async (database: Database, stateRoot: string) => {
  const { createCoordinatorRuntime } = await import("./daemon/runtime.ts");
  const { verifyRecoveryHistory } = await import("./daemon/coordinator.ts");
  await verifyRecoveryHistory(createCoordinatorRuntime(database, stateRoot, {}, readOrderConfig(stateRoot)));
};

const usage =
  "usage: order --version | daemon | setup [--reconfigure] | open [--no-tunnel] | status | tick | provider login <provider> | backup --destination <directory> | restore --bundle <directory> --state-root <directory>";

export const runCli = async (
  argv: readonly string[],
  environment: NodeJS.ProcessEnv = process.env,
  writeStdout: (value: string) => void = (value) => process.stdout.write(value),
  writeStderr: (value: string) => void = (value) => process.stderr.write(value),
  question: Question = terminalQuestion,
): Promise<number> => {
  if (argv.length === 1 && argv[0] === "--version") {
    writeStdout(`${orderVersion}\n`);
    return 0;
  }

  if (
    (argv.length === 1 && argv[0] === "setup") ||
    (argv.length === 2 && argv[0] === "setup" && argv[1] === "--reconfigure")
  ) {
    return withDirectStateRootCustody(environment, () =>
      runGuidedSetup(argv.length === 2, environment, writeStdout, question),
    );
  }

  if (argv.length === 3 && argv[0] === "backup" && argv[1] === "--destination") {
    await backupOrder(environment, argv[2]!, verifyOfflineHistory);
    writeStdout(`COMPLETE ${argv[2]}\n`);
    return 0;
  }
  if (argv.length === 5 && argv[0] === "restore" && argv[1] === "--bundle" && argv[3] === "--state-root") {
    await restoreOrder(environment, argv[2]!, argv[4]!, verifyOfflineHistory);
    writeStdout(`COMPLETE ${argv[4]}\n`);
    return 0;
  }
  const { resolveDaemonBind, startOrderDaemon } = await import("./daemon/server.ts");
  if (argv.length === 1 && argv[0] === "daemon") {
    const daemon = await startOrderDaemon(environment);
    try {
      await waitForSignal();
    } finally {
      await daemon.stop();
    }
    return 0;
  }

  if (
    (argv.length === 1 && argv[0] === "open") ||
    (argv.length === 2 && argv[0] === "open" && argv[1] === "--no-tunnel")
  ) {
    const bind = resolveDaemonBind(environment.PONTIVUS_ORDER_BIND);
    const gateway = argv.length === 1 ? startUatGateway(bind.origin, bind.port, uatNetworkAddresses()) : null;
    try {
      const response = await daemonRequest(environment, "/api/auth/connect-token", {
        method: "POST",
        headers: jsonHeaders,
        body: "{}",
      });
      const body: unknown = await response.json();
      if (typeof body !== "object" || body === null || !("token" in body) || typeof body.token !== "string") {
        throw new TypeError("daemon returned an invalid connect-token response");
      }
      if (gateway === null) {
        writeStdout(`${bind.origin}/connect?token=${body.token}\n`);
        return 0;
      }
      for (const origin of gateway.origins) writeStdout(`${origin}/connect?token=${body.token}\n`);
      writeStderr(`UAT TLS certificate SHA-256: ${gateway.fingerprint}\n`);
      writeStderr(
        "Remote UAT requires connectivity to the printed VM address and port. The certificate is short-lived and self-signed; verify its SHA-256 fingerprint before trusting it. Press Ctrl+C to close access.\n",
      );
      await waitForSignal();
      return 0;
    } finally {
      if (gateway !== null) await gateway.stop();
    }
  }

  if (argv.length === 1 && argv[0] === "status") {
    const bind = resolveDaemonBind(environment.PONTIVUS_ORDER_BIND);
    const response = await requireSuccess(await fetch(`${bind.origin}/api/health`));
    writeStdout(`${JSON.stringify(await response.json())}\n`);
    return 0;
  }

  if (argv.length === 1 && argv[0] === "tick") {
    const response = await daemonRequest(environment, "/api/tick", {
      method: "POST",
      headers: jsonHeaders,
      body: "{}",
    });
    writeStdout(`${JSON.stringify(await response.json())}\n`);
    return 0;
  }

  if (argv.length === 3 && argv[0] === "provider" && argv[1] === "login" && argv[2] !== "") {
    return withDirectStateRootCustody(environment, async () => {
      const stateRoot = resolveStateRoot(environment);
      const result = await loginOpenCodeProvider(stateRoot, argv[2]!, environment);
      return result.cancelled ? 130 : result.exitCode;
    });
  }

  writeStderr(`${usage}\n`);
  return 2;
};

if (import.meta.main) {
  runCli(Bun.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
