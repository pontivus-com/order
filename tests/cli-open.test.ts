import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { remoteOpenSshArgv, runCli } from "../src/cli.ts";

describe("remote browser opening over SSH", () => {
  it("retains local-only bootstrap without an SSH target", () => {
    expect(remoteOpenSshArgv({})).toBeNull();
  });

  it("forwards only loopback and invokes remote bootstrap after SSH establishment", () => {
    expect(remoteOpenSshArgv({ PONTIVUS_ORDER_SSH_TARGET: "operator@vm", PONTIVUS_ORDER_BIND: "127.0.0.1:7347" })).toEqual([
      "-tt",
      "-o",
      "ExitOnForwardFailure=yes",
      "-L",
      "127.0.0.1:7347:127.0.0.1:7347",
      "operator@vm",
      'if command -v order >/dev/null 2>&1; then order open --no-tunnel; else "$HOME/.local/bin/order" open --no-tunnel; fi && exec "${SHELL:-/bin/sh}" -l',
    ]);
  });

  it("keeps the original one-time bootstrap when --no-tunnel is supplied", async () => {
    const root = mkdtempSync(join(tmpdir(), "order-open-direct-"));
    try {
      writeFileSync(join(root, "daemon-token"), "a".repeat(64), { mode: 0o600 });
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ token: "b".repeat(64) }), { status: 200 }),
      );
      const stdout: string[] = [];
      const code = await runCli(
        ["open", "--no-tunnel"],
        { PONTIVUS_ORDER_STATE_ROOT: root, PONTIVUS_ORDER_SSH_TARGET: "vm", PONTIVUS_ORDER_BIND: "127.0.0.1:7347" },
        (value) => stdout.push(value),
      );
      expect(code).toBe(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(stdout).toEqual(["http://127.0.0.1:7347/connect?token=" + "b".repeat(64) + "\n"]);
    } finally {
      vi.restoreAllMocks();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("uses the exact chosen port for an SSH host alias", () => {
    expect(remoteOpenSshArgv({ PONTIVUS_ORDER_SSH_TARGET: "uat-vm", PONTIVUS_ORDER_BIND: "127.0.0.1:7444" })?.[4])
      .toBe("127.0.0.1:7444:127.0.0.1:7444");
  });

  it("rejects unsafe SSH target strings and non-IPv4 binds", () => {
    expect(() => remoteOpenSshArgv({ PONTIVUS_ORDER_SSH_TARGET: "-oProxyCommand=bad" })).toThrow();
    expect(() => remoteOpenSshArgv({ PONTIVUS_ORDER_SSH_TARGET: "vm;touch /tmp/x" })).toThrow();
    expect(() => remoteOpenSshArgv({ PONTIVUS_ORDER_SSH_TARGET: "vm", PONTIVUS_ORDER_BIND: "[::1]:7347" }))
      .toThrow("IPv4 loopback");
  });
});
