import { spawn } from "node:child_process";

import { test as base } from "@playwright/test";

const healthURL = (): string => {
  const bind = process.env.PONTIVUS_ORDER_BROWSER_BIND ?? "127.0.0.1:17347";
  return "http://" + bind + "/api/health";
};

const waitForServer = async (child: ReturnType<typeof spawn>): Promise<void> => {
  const deadline = Date.now() + 600_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error("browser fixture server exited before readiness" +
        (lastError instanceof Error ? ": " + lastError.message : ""));
    }
    try {
      const response = await fetch(healthURL(), { signal: AbortSignal.timeout(2_000) });
      if (response.ok) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("browser fixture server did not become ready within 600 seconds");
};

const stopServer = async (child: ReturnType<typeof spawn>): Promise<void> => {
  if (child.exitCode !== null) return;
  child.kill("SIGTERM");
  await new Promise<void>((resolve) => child.once("exit", () => resolve()));
};

export const test = base.extend<{ browserFixture: void }>({
  browserFixture: [async ({}, use) => {
    const child = spawn("bun", ["tests/e2e-server.ts"], {
      cwd: process.cwd(),
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => { stderr += chunk; });
    try {
      await waitForServer(child);
      await use();
    } catch (error) {
      if (stderr.length > 0 && error instanceof Error) {
        error.message += "\n" + stderr;
      }
      throw error;
    } finally {
      await stopServer(child);
    }
  }, { auto: true }],
});
