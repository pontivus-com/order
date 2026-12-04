import { spawn } from "node:child_process";

import { test as base } from "@playwright/test";

const healthURL = (): string => {
  const bind = process.env.PONTIVUS_ORDER_BROWSER_BIND ?? "127.0.0.1:17347";
  return "http://" + bind + "/api/health";
};

const waitForServer = async (
  child: ReturnType<typeof spawn>,
  childReady: () => boolean,
): Promise<void> => {
  const deadline = Date.now() + 180_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(
        "browser fixture server exited before readiness" +
          (lastError instanceof Error ? ": " + lastError.message : ""),
      );
    }
    try {
      const response = await fetch(healthURL(), {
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

const stopServer = async (child: ReturnType<typeof spawn>): Promise<void> => {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise<void>((resolve) =>
    child.once("exit", () => resolve()),
  );
  child.kill("SIGTERM");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      exited,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error("browser fixture did not prove graceful shutdown"),
            ),
          20_000,
        );
      }),
    ]);
  } catch (error) {
    // Fail the case, preserving the unproved fixture custody record.
    child.kill("SIGKILL");
    await exited;
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
};

export const test = base.extend<{ browserFixture: void }>({
  browserFixture: [
    async ({}, use, testInfo) => {
      const selectedCase = testInfo.title;
      const child = spawn("bun", ["tests/e2e-server.ts"], {
        cwd: process.cwd(),
        env: { ...process.env, PONTIVUS_ORDER_E2E_CASE: selectedCase },
        stdio: ["ignore", "pipe", "pipe"],
      });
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
              report.repositoryRoot ===
                process.env.PONTIVUS_ORDER_TEST_STATE_ROOT + "-e2e-project" &&
              (report.case === undefined || report.case === selectedCase)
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
      try {
        await waitForServer(child, () => ready);
        await use();
      } catch (error) {
        if (error instanceof Error) {
          error.message +=
            "\nFixture stdout:\n" + outputTail + "\nFixture stderr:\n" + stderr;
        }
        throw error;
      } finally {
        await stopServer(child);
      }
    },
    { auto: true, timeout: 210_000 },
  ],
});
