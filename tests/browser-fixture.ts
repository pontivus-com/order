import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { isAbsolute, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";

import { test as base } from "@playwright/test";

const browserDeclarations = readFileSync(join(process.cwd(), "tests/browser.spec.ts"), "utf8");
const declaredCases = [...browserDeclarations.matchAll(
  /^(?:test|\(renderedAcceptanceDir[^;]*? \? test\.skip : test\))\(\s*"([^"]+)"/gm,
)].map((match) => match[1]!);
const declaredCaseIdentities = new Set(declaredCases);
if (declaredCaseIdentities.size !== declaredCases.length) {
  throw new TypeError("Duplicate declared browser case identity");
}

export const isDeclaredBrowserCase = (selectedCase: string): boolean =>
  selectedCase.length > 0 && declaredCaseIdentities.has(selectedCase);

// Empty cases declare their seed/control selection at the owning test.
// The child independently reads the same exact declaration before seeding.
const emptySelections = new Map<string, "empty" | "empty:expire-connect-token">();
for (const match of browserDeclarations.matchAll(/^test\("([^"]+)", \{ annotation: \{ type: "fixture-seed", description: "(empty|empty:expire-connect-token)" \} \},/gm)) {
  const title = match[1]!;
  const selection = z.enum(["empty", "empty:expire-connect-token"]).parse(match[2]);
  if (!isDeclaredBrowserCase(title) || emptySelections.has(title))
    throw new TypeError("Invalid empty browser fixture declaration: " + title);
  emptySelections.set(title, selection);
}
export const emptyBrowserFixtureSelection = (title: string) => emptySelections.get(title);

export type BrowserFixture = Readonly<{
  baseURL: string;
  fixtureControlURL: string;
  repositoryRoot: string;
  daemonToken: string;
}>;

const invocationOptions = () => {
  const namespace = process.env.PONTIVUS_ORDER_TEST_STATE_ROOT ??
    join(tmpdir(), "pontivus-order-browser-" + process.pid);
  if (!isAbsolute(namespace) || resolve(namespace) === "/" ||
      (process.env.PONTIVUS_ORDER_STATE_ROOT !== undefined &&
        resolve(namespace) === resolve(process.env.PONTIVUS_ORDER_STATE_ROOT))) {
    throw new TypeError("browser invocation requires a dedicated absolute namespace");
  }
  const bind = process.env.PONTIVUS_ORDER_BROWSER_BIND;
  const match = bind === undefined ? null : /^(127\.0\.0\.1|\[::1\]):(\d+)$/.exec(bind);
  const port = match === null ? undefined : Number(match[2]);
  const control = process.env.PONTIVUS_ORDER_E2E_FIXTURE_PORT;
  const controlPort = control === undefined ? undefined : Number(control);
  const validPort = (value: number | undefined) =>
    value === undefined || Number.isInteger(value) && value >= 1 && value <= 65535;
  if ((bind !== undefined && match === null) || !validPort(port) ||
      !validPort(controlPort) || (port !== undefined && port === controlPort))
    throw new TypeError("browser harness requires two distinct loopback ports");
  return { namespace, host: match?.[1] ?? "127.0.0.1", port, controlPort };
};

// Reserve both addresses at once, so independently allocated ports cannot
// alias. The selected child still has to bind and prove its own addresses.
const reservePorts = async (options: ReturnType<typeof invocationOptions>) => {
  const reservations = [createServer(), createServer()];
  const bind = async (index: number, host: string, port: number | undefined) => {
    const server = reservations[index]!;
    await new Promise<void>((done, fail) => {
      server.once("error", fail);
      server.listen(port ?? 0, host, () => {
        server.removeListener("error", fail);
        done();
      });
    });
    const address = server.address();
    if (address === null || typeof address === "string")
      throw new Error("browser fixture port reservation lacks an address");
    return address.port;
  };
  try {
    // Reserve an explicitly requested control port before selecting a dynamic
    // daemon port, and conversely for an explicitly requested daemon port.
    const host = options.host === "[::1]" ? "::1" : options.host;
    let daemonPort: number;
    let controlPort: number;
    if (options.controlPort !== undefined && options.port === undefined) {
      controlPort = await bind(1, "127.0.0.1", options.controlPort);
      daemonPort = await bind(0, host, options.port);
    } else {
      daemonPort = await bind(0, host, options.port);
      controlPort = await bind(1, "127.0.0.1", options.controlPort);
    }
    if (daemonPort === controlPort) throw new Error("browser fixture ports alias");
    return { bind: options.host + ":" + daemonPort, controlPort };
  } finally {
    await Promise.all(reservations.filter(server => server.listening).map(server =>
      new Promise<void>((done, fail) => server.close(error => error ? fail(error) : done())),
    ));
  }
};

const waitForServer = async (
  child: ReturnType<typeof spawn>,
  childReady: () => boolean,
  healthURL: string,
  startupError: () => Error | undefined,
): Promise<void> => {
  const deadline = Date.now() + 180_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    const error = startupError();
    if (error !== undefined) throw error;
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(
        "browser fixture server exited before readiness" +
          (lastError instanceof Error ? ": " + lastError.message : ""),
      );
    }
    try {
      const response = await fetch(healthURL, {
        signal: AbortSignal.timeout(2_000),
      });
      if (response.ok && childReady()) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    "browser fixture server did not become ready within 180 seconds",
  );
};

const waitForExit = async (
  child: ReturnType<typeof spawn>,
  timeoutMs: number,
): Promise<boolean> => {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return await new Promise<boolean>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onExit = () => {
      if (timer !== undefined) clearTimeout(timer);
      resolve(true);
    };
    child.once("exit", onExit);
    timer = setTimeout(() => {
      child.removeListener("exit", onExit);
      resolve(false);
    }, timeoutMs);
  });
};

const groupIsPresent = (pid: number): boolean => {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw error;
  }
};

const stopServer = async (child: ReturnType<typeof spawn>): Promise<void> => {
  const pid = child.pid;
  if (pid === undefined) throw new Error("browser fixture process was not started");
  const wasAlive = child.exitCode === null && child.signalCode === null;
  if (wasAlive) child.kill("SIGTERM");
  const exited = !wasAlive || await waitForExit(child, 20_000);
  if (wasAlive && exited && child.exitCode === 0 && child.signalCode === null &&
      !groupIsPresent(pid)) return;

  // A non-graceful exit is not passing cleanup, even if the owned group can
  // be drained. Keep the case failure and any unproved state for diagnosis.
  if (groupIsPresent(pid)) process.kill(-pid, "SIGKILL");
  if (!exited && !(await waitForExit(child, 5_000))) {
    child.unref();
    throw new Error("browser fixture did not exit after bounded teardown");
  }
  const deadline = Date.now() + 5_000;
  while (groupIsPresent(pid) && Date.now() < deadline)
    await new Promise(done => setTimeout(done, 100));
  if (groupIsPresent(pid)) throw new Error("browser fixture child group did not drain");
  throw new Error("browser fixture did not prove graceful shutdown: " +
    (child.signalCode ?? child.exitCode));
};

export const test = base.extend<{ browserFixture: BrowserFixture }>({
  baseURL: async ({ browserFixture }, use) => {
    await use(browserFixture.baseURL);
  },
  browserFixture: [
    async ({}, use, testInfo) => {
      const selectedCase = testInfo.title;
      if (!isDeclaredBrowserCase(selectedCase)) {
        throw new TypeError(
          selectedCase.length === 0
            ? "browser fixture requires an exact declared case identity"
            : "browser fixture received an unknown case identity: " +
                selectedCase,
        );
      }
      const declaredSelection = emptyBrowserFixtureSelection(selectedCase);
      const annotations = testInfo.annotations.filter(annotation => annotation.type === "fixture-seed");
      if (declaredSelection !== undefined
        ? annotations.length !== 1 || annotations[0]?.description !== declaredSelection
        : annotations.length !== 0)
        throw new TypeError("Browser fixture annotation disagrees with exact declaration: " + selectedCase);
      const options = invocationOptions();
      const addresses = await reservePorts(options);
      mkdirSync(options.namespace, { recursive: true, mode: 0o700 });
      const ownedRoot = mkdtempSync(join(options.namespace, "case-"));
      const stateRoot = join(ownedRoot, "state");
      const repositoryRoot = stateRoot + "-e2e-project";
      const baseURL = "http://" + addresses.bind;
      const fixtureControlURL = "http://127.0.0.1:" + addresses.controlPort;
      const child = spawn("bun", ["tests/e2e-server.ts"], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PONTIVUS_ORDER_E2E_CASE: selectedCase,
          PONTIVUS_ORDER_TEST_STATE_ROOT: stateRoot,
          PONTIVUS_ORDER_BROWSER_BIND: addresses.bind,
          PONTIVUS_ORDER_E2E_FIXTURE_PORT: String(addresses.controlPort),
        },
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      let startupError: Error | undefined;
      child.once("error", error => { startupError = error; });
      // A responding port is insufficient: await the selected child reporting
      // its own private fixture identity after successfully binding the daemon.
      let stdout = "";
      let outputTail = "";
      let ready = false;
      child.stdout?.setEncoding("utf8");
      child.stdout?.on("data", (chunk: string) => {
        outputTail = (outputTail + chunk).slice(-12_000);
        stdout += chunk;
        let newline: number;
        while ((newline = stdout.indexOf("\n")) !== -1) {
          const line = stdout.slice(0, newline);
          stdout = stdout.slice(newline + 1);
          try {
            const report = JSON.parse(line);
            if (
              report.status === "ready" &&
              report.repositoryRoot === repositoryRoot &&
              report.case === selectedCase
            )
              ready = true;
          } catch {
            /* build and daemon logs are not the ready record */
          }
        }
      });
      let stderr = "";
      child.stderr?.setEncoding("utf8");
      child.stderr?.on("data", (chunk: string) => {
        stderr += chunk;
      });
      let failure: unknown;
      let failed = false;
      let stopped = false;
      try {
        await waitForServer(child, () => ready, baseURL + "/api/health", () => startupError);
        const observed = z.strictObject({
          baseURL: z.string(),
          fixtureControlURL: z.string(),
        }).parse(JSON.parse(readFileSync(join(stateRoot, "browser-addresses.json"), "utf8")));
        if (observed.baseURL !== baseURL || observed.fixtureControlURL !== fixtureControlURL)
          throw new Error("browser fixture ready address does not match its own allocation");
        const tokenPath = join(stateRoot, "daemon-token");
        const tokenStat = statSync(tokenPath);
        const daemonToken = readFileSync(tokenPath, "utf8").trim();
        if (!tokenStat.isFile() || (tokenStat.mode & 0o077) !== 0 ||
            !/^[0-9a-f]{64}$/.test(daemonToken))
          throw new Error("browser fixture ready daemon token is invalid");
        await use({ ...observed, repositoryRoot, daemonToken });
      } catch (error) {
        failed = true;
        failure = error;
      } finally {
        try {
          await stopServer(child);
          stopped = true;
        } catch (error) {
          failure = failed ? new AggregateError([failure, error], "browser fixture and teardown failed") : error;
          failed = true;
        }
        // The namespace is never removed or reused as mutable daemon state.
        // A failed child that never created state is safe to remove; otherwise
        // retain state if the child's own daemon custody cleanup was unproved.
        if (process.env.PONTIVUS_ORDER_E2E_KEEP_STATE !== "1" &&
            (stopped || ((child.pid === undefined || !groupIsPresent(child.pid)) &&
              !existsSync(stateRoot) && !existsSync(repositoryRoot)))) {
          try {
            rmSync(ownedRoot, { recursive: true, force: true });
          } catch (error) {
            failure = failed ? new AggregateError([failure, error], "browser fixture and root cleanup failed") : error;
            failed = true;
          }
        }
      }
      if (failed) {
        if (failure instanceof Error) {
          failure.message += "\nFixture root: " + ownedRoot +
            "\nFixture stdout:\n" + outputTail + "\nFixture stderr:\n" + stderr;
        }
        throw failure;
      }
    },
    { auto: true, timeout: 210_000 },
  ],
});
