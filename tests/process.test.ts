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

const bunEval = (code: string): unknown => {
  const result = spawnSync("bun", ["--eval", code], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env },
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout);
  }
  return JSON.parse(result.stdout.trim());
};

describe("process shell", () => {
  it("kills the entire detached process group on timeout", () => {
    const root = tempDir("order-process-timeout-");
    const pidFile = join(root, "descendant.pid");
    const output = bunEval(`
      const p = await import("./src/shell/process.ts");
      const fs = await import("node:fs");
      const pidFile = ${JSON.stringify(pidFile)};
      const env = {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        PIDFILE: pidFile,
      };
      const result = await p.runProcess(
        ["bash", "-c", 'sleep 300 & echo "$!" > "$PIDFILE.tmp" && mv -- "$PIDFILE.tmp" "$PIDFILE" && wait'],
        ${JSON.stringify(root)},
        env,
        1,
      );
      const pid = Number(fs.readFileSync(pidFile, "utf8").trim());
      if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error("invalid descendant pid");
      const dead = async () => {
        for (let i = 0; i < 40; i += 1) {
          try { process.kill(pid, 0); } catch (error) {
            if (error?.code === "ESRCH") return true;
            throw error;
          }
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        return false;
      };
      console.log(JSON.stringify({
        timedOut: result.timedOut,
        cancelled: result.cancelled,
        descendantDead: await dead(),
      }));
    `) as { timedOut: boolean; cancelled: boolean; descendantDead: boolean };

    expect(output).toEqual({
      timedOut: true,
      cancelled: false,
      descendantDead: true,
    });
  });

  it("does not spawn an already cancelled verification process", () => {
    const root = tempDir("order-process-pre-abort-");
    const marker = join(root, "spawned");
    const output = bunEval(`
      const p = await import("./src/shell/process.ts");
      const fs = await import("node:fs");
      const controller = new AbortController();
      controller.abort();
      const result = await p.runProcess(
        ["bash", "-c", 'printf started > "$MARKER"'],
        ${JSON.stringify(root)},
        {PATH:process.env.PATH ?? "/usr/bin:/bin",MARKER:${JSON.stringify(marker)}},
        30,controller.signal,
      );
      console.log(JSON.stringify({cancelled:result.cancelled,timedOut:result.timedOut,
        spawned:fs.existsSync(${JSON.stringify(marker)})}));
    `);
    expect(output).toEqual({
      cancelled: true,
      timedOut: false,
      spawned: false,
    });
  });

  it("uses the same group cleanup path for explicit cancellation", () => {
    const root = tempDir("order-process-cancel-");
    const pidFile = join(root, "descendant.pid");
    const output = bunEval(`
      const p = await import("./src/shell/process.ts");
      const fs = await import("node:fs");
      const pidFile = ${JSON.stringify(pidFile)};
      const controller = new AbortController();
      const env = {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        PIDFILE: pidFile,
      };
      const running = p.runProcess(
        ["bash", "-c", 'sleep 300 & echo "$!" > "$PIDFILE.tmp" && mv -- "$PIDFILE.tmp" "$PIDFILE" && wait'],
        ${JSON.stringify(root)},
        env,
        30,
        controller.signal,
      );
      for (let i = 0; i < 100 && !fs.existsSync(pidFile); i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (!fs.existsSync(pidFile)) throw new Error("descendant pid was not recorded");
      const pid = Number(fs.readFileSync(pidFile, "utf8").trim());
      if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error("invalid descendant pid");
      // The atomically published PID must identify a live descendant before cancellation.
      process.kill(pid, 0);
      controller.abort();
      const result = await running;
      const dead = async () => {
        for (let i = 0; i < 40; i += 1) {
          try { process.kill(pid, 0); } catch (error) {
            if (error?.code === "ESRCH") return true;
            throw error;
          }
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        return false;
      };
      console.log(JSON.stringify({
        timedOut: result.timedOut,
        cancelled: result.cancelled,
        descendantDead: await dead(),
      }));
    `) as { timedOut: boolean; cancelled: boolean; descendantDead: boolean };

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
    const output = bunEval(`
      const p = await import("./src/shell/process.ts");
      const fs = await import("node:fs");
      const leaderFile = ${JSON.stringify(leaderFile)};
      const pidFile = ${JSON.stringify(pidFile)};
      const result = await p.runProcess(
        ["bash", "-c", 'printf "%s" "$$" > "$LEADERFILE.tmp" && mv -- "$LEADERFILE.tmp" "$LEADERFILE"; sleep 300 & echo "$!" > "$PIDFILE.tmp" && mv -- "$PIDFILE.tmp" "$PIDFILE"; exit 0'],
        ${JSON.stringify(root)},
        {PATH:process.env.PATH ?? "/usr/bin:/bin",LEADERFILE:leaderFile,PIDFILE:pidFile},
        30,
      );
      const leader = Number(fs.readFileSync(leaderFile, "utf8").trim());
      let groupDrained = false;
      try { process.kill(-leader, 0); } catch { groupDrained = true; }
      console.log(JSON.stringify({
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        cancelled: result.cancelled,
        groupDrained,
      }));
    `) as {
      exitCode: number;
      timedOut: boolean;
      cancelled: boolean;
      groupDrained: boolean;
    };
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
    const output = bunEval(`
      const fs = await import("node:fs");
      const p = await import("./src/shell/process.ts");
      const r = await import("./src/shell/runtime.ts");
      const cli = await import("./src/cli.ts");
      const root = ${JSON.stringify(root)};
      const pidFile = ${JSON.stringify(pidFile)};
      const kill = process.kill.bind(process);
      process.kill = (pid, signal) => {
        if (fs.existsSync(pidFile) && pid === -Number(fs.readFileSync(pidFile, "utf8"))) {
          throw Object.assign(new Error("injected group observation failure"), { code: "EACCES" });
        }
        return kill(pid, signal);
      };
      let refused = false;
      try {
        await cli.runCli(["provider", "login", "openai"], {
          ...process.env,
          PONTIVUS_ORDER_STATE_ROOT: root,
          PONTIVUS_ORDER_OPENCODE_BIN: ${JSON.stringify(binary)}
        });
      } catch (error) {
        refused = p.processSettlementUnproved(error) &&
          p.processSettlementUnproved(new Error("wrapped", { cause: error }));
      } finally {
        process.kill = kill;
      }
      const recordPath = root + "/invocation-custody.json";
      const owned = JSON.parse(fs.readFileSync(recordPath, "utf8")).state === "OWNED";
      let duplicateRefused = false;
      try { r.claimStateRootCustody(root); } catch { duplicateRefused = true; }
      let groupDrained = false;
      try { kill(-Number(fs.readFileSync(pidFile, "utf8")), 0); }
      catch (error) { groupDrained = error.code === "ESRCH"; }
      if (groupDrained) await r.settleStateRootCustody(root);
      const drained = JSON.parse(fs.readFileSync(recordPath, "utf8")).state === "DRAINED";
      console.log(JSON.stringify({ refused, owned, duplicateRefused, groupDrained, drained }));
    `);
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
    const holderCode = `
      const fs = await import("node:fs");
      const r = await import("./src/shell/runtime.ts");
      const root = ${JSON.stringify(root)};
      r.claimStateRootCustody(root);
      let duplicateRefused = false;
      try { r.claimStateRootCustody(root); } catch { duplicateRefused = true; }
      const lockPath = r.statePaths(root).lock;
      const fd = fs.openSync(lockPath, fs.constants.O_RDWR | fs.constants.O_NOFOLLOW);
      const tryLock = (descriptor) => Bun.spawnSync(["flock", "-x", "-n", "-E", "75", "3"],
        { stdio: ["ignore", "ignore", "ignore", descriptor] }).exitCode;
      try {
        const contention = tryLock(fd);
        const ordinary = Bun.spawn(["sleep", "30"], { stdio: ["ignore", "ignore", "ignore"] });
        try {
          const lock = fs.fstatSync(fd);
          const inherited = fs.readdirSync("/proc/" + ordinary.pid + "/fd").some(entry => {
            const candidate = fs.statSync("/proc/" + ordinary.pid + "/fd/" + entry);
            return candidate.dev === lock.dev && candidate.ino === lock.ino;
          });
          fs.writeFileSync(${JSON.stringify(ready)}, JSON.stringify({duplicateRefused, contention, inherited}));
          while (!fs.existsSync(${JSON.stringify(release)})) await Bun.sleep(10);
          await r.settleStateRootCustody(root);
          // The child remains alive during release; no inherited lock may
          // prolong custody after the owning descriptor closes.
          if (tryLock(fd) !== 0) throw new Error("descriptor remained locked after owner release");
        } finally { ordinary.kill(); await ordinary.exited; }
      } finally { fs.closeSync(fd); }
    `;
    const holder = spawn("bun", ["--eval", holderCode], {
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
        const sameRoot = spawnSync(
          "bun",
          [
            "--eval",
            `
          const r = await import("./src/shell/runtime.ts");
          r.claimStateRootCustody(${JSON.stringify(root)});
        `,
          ],
          { cwd: process.cwd(), encoding: "utf8", env: { ...process.env } },
        );
        expect(sameRoot.status).not.toBe(0);

        const differentRoot = spawnSync(
          "bun",
          [
            "--eval",
            `
          const r = await import("./src/shell/runtime.ts");
          const root = ${JSON.stringify(otherRoot)};
          r.claimStateRootCustody(root);
          await r.settleStateRootCustody(root);
        `,
          ],
          { cwd: process.cwd(), encoding: "utf8", env: { ...process.env } },
        );
        expect(differentRoot.status).toBe(0);

        writeFileSync(release, "release");
        const settled = await holderExit;
        expect(settled.code).toBe(0);
        expect(
          JSON.parse(
            readFileSync(join(root, "invocation-custody.json"), "utf8"),
          ).state,
        ).toBe("DRAINED");

        const reacquired = spawnSync(
          "bun",
          [
            "--eval",
            `
          const r = await import("./src/shell/runtime.ts");
          const root = ${JSON.stringify(root)};
          r.claimStateRootCustody(root);
          await r.settleStateRootCustody(root);
        `,
          ],
          { cwd: process.cwd(), encoding: "utf8", env: { ...process.env } },
        );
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
