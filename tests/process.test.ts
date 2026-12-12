import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const temporary: string[] = [];

const tempDir = (prefix: string): string => {
  const path = mkdtempSync(join(tmpdir(), prefix));
  temporary.push(path);
  return path;
};

afterEach(() => {
  for (const path of temporary.splice(0)) {
    rmSync(path, { recursive: true, force: true });
  }
});

const runScenario = <T>(name: string, args: readonly string[] = []): T => {
  const result = spawnSync("bun", ["tests/process-scenarios.ts", name, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env },
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout);
  }
  return JSON.parse(result.stdout.trim()) as T;
};

describe("process shell", () => {
  it("kills the entire detached process group on timeout", () => {
    const root = tempDir("order-process-timeout-");
    const pidFile = join(root, "descendant.pid");
    const output = runScenario<{ timedOut: boolean; cancelled: boolean; descendantDead: boolean }>(
      "timeout-process-group",
      [root, pidFile],
    );

    expect(output).toEqual({
      timedOut: true,
      cancelled: false,
      descendantDead: true,
    });
  });

  it("does not spawn an already cancelled verification process", () => {
    const root = tempDir("order-process-pre-abort-");
    const marker = join(root, "spawned");
    const output = runScenario<{ cancelled: boolean; timedOut: boolean; spawned: boolean }>(
      "cancelled-verification-spawn",
      [root, marker],
    );
    expect(output).toEqual({
      cancelled: true,
      timedOut: false,
      spawned: false,
    });
  });

  it("uses the same group cleanup path for explicit cancellation", () => {
    const root = tempDir("order-process-cancel-");
    const pidFile = join(root, "descendant.pid");
    const output = runScenario<{ timedOut: boolean; cancelled: boolean; descendantDead: boolean }>(
      "explicit-cancellation-cleanup",
      [root, pidFile],
    );

    expect(output).toEqual({
      timedOut: false,
      cancelled: true,
      descendantDead: true,
    });
  });

  it("U2-P06-PROCESS-DRAIN", () => {
    const root = tempDir("order-process-drain-");
    const leaderFile = join(root, "leader.pid");
    const pidFile = join(root, "descendant.pid");
    const output = runScenario<{
      exitCode: number;
      timedOut: boolean;
      cancelled: boolean;
      groupDrained: boolean;
    }>("process-drain", [root, leaderFile, pidFile]);
    expect(output).toEqual({
      exitCode: 0,
      timedOut: false,
      cancelled: false,
      groupDrained: true,
    });
  });

  it("U2-P06-DIRECT-CUSTODY retains ownership when terminal process settlement cannot be proved", () => {
    const fixture = tempDir("order-direct-custody-");
    const root = join(fixture, "state");
    const binary = join(fixture, "opencode");
    const pidFile = join(fixture, "login.pid");
    writeFileSync(
      binary,
      '#!/bin/sh\nif [ "$1" = "--version" ]; then printf "opencode v2.4.4\\n"; exit 0; fi\nprintf "%s" "$$" > ' +
        JSON.stringify(pidFile) +
        "\nexit 0\n",
      { mode: 0o700 },
    );
    const output = runScenario<{
      refused: boolean;
      owned: boolean;
      duplicateRefused: boolean;
      groupDrained: boolean;
      drained: boolean;
    }>("direct-custody", [root, pidFile, binary]);
    expect(output).toEqual({
      refused: true,
      owned: true,
      duplicateRefused: true,
      groupDrained: true,
      drained: true,
    });
  });

  it("U2-P06-STATE-ROOT-CLAIM", async () => {
    expect(
      spawnSync("bun", ["--version"], { encoding: "utf8" }).stdout.trim(),
    ).toBe("1.4.4");
    const root = tempDir("order-state-root-claim-");
    const otherRoot = tempDir("order-state-root-other-");
    const ready = join(root, "ready");
    const release = join(root, "release");
    const holder = spawn("bun", ["tests/process-scenarios.ts", "state-root-holder", root, ready, release], {
      cwd: process.cwd(),
      env: { ...process.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let holderStderr = "";
    holder.stderr?.on("data", (chunk) => {
      holderStderr += String(chunk);
    });
    const holderExit = new Promise<{
      code: number | null;
      signal: NodeJS.Signals | null;
    }>((resolve) => {
      holder.once("exit", (code, signal) => resolve({ code, signal }));
    });
    try {
      for (let index = 0; index < 120 && !existsSync(ready); index += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (!existsSync(ready))
        throw new Error("custody holder did not become ready: " + holderStderr);

      const observed = JSON.parse(readFileSync(ready, "utf8"));
      expect(observed).toEqual({
        duplicateRefused: true,
        contention: 75,
        inherited: false,
      });
      {
        const sameRoot = spawnSync("bun", ["tests/process-scenarios.ts", "claim-same-root", root], {
          cwd: process.cwd(),
          encoding: "utf8",
          env: { ...process.env },
        });
        expect(sameRoot.status).not.toBe(0);

        const differentRoot = spawnSync("bun", ["tests/process-scenarios.ts", "claim-different-root", otherRoot], {
          cwd: process.cwd(),
          encoding: "utf8",
          env: { ...process.env },
        });
        expect(differentRoot.status).toBe(0);

        writeFileSync(release, "release");
        const settled = await holderExit;
        expect(settled.code).toBe(0);
        expect(
          JSON.parse(
            readFileSync(join(root, "invocation-custody.json"), "utf8"),
          ).state,
        ).toBe("DRAINED");

        const reacquired = spawnSync("bun", ["tests/process-scenarios.ts", "reacquire-root", root], {
          cwd: process.cwd(),
          encoding: "utf8",
          env: { ...process.env },
        });
        expect(reacquired.status).toBe(0);
      }
    } finally {
      if (holder.exitCode === null && holder.signalCode === null) {
        holder.kill("SIGTERM");
        await holderExit;
      }
    }
  });
});
