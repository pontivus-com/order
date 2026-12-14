import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";

import { runCli } from "../src/cli.ts";
import { isPrivateUatAddress, startUatGateway } from "../src/shell/uat-gateway.ts";

describe("Order open VM access", () => {
  it("accepts private interface addresses and rejects public/loopback addresses", () => {
    for (const ip of ["10.0.2.15", "172.16.3.9", "172.31.1.2", "192.168.56.101"]) {
      expect(isPrivateUatAddress(ip)).toBe(true);
    }
    for (const ip of ["127.0.0.1", "172.32.0.1", "8.8.8.8", "0.0.0.0", "1.2.3.999"]) {
      expect(isPrivateUatAddress(ip)).toBe(false);
    }
    expect(() => startUatGateway("http://127.0.0.1:7347", 7347, [])).toThrow("private IPv4");
    expect(() => startUatGateway("http://127.0.0.1:7347", 7347, ["8.8.8.8"])).toThrow("private IPv4");
  });

  it("keeps the original direct loopback bootstrap with --no-tunnel", async () => {
    const root = mkdtempSync(join(tmpdir(), "order-open-direct-"));
    try {
      writeFileSync(join(root, "daemon-token"), "a".repeat(64), { mode: 0o600 });
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ token: "b".repeat(64) }), { status: 200 }),
      );
      const stdout: string[] = [];
      const code = await runCli(
        ["open", "--no-tunnel"],
        { PONTIVUS_ORDER_STATE_ROOT: root, PONTIVUS_ORDER_BIND: "127.0.0.1:7347" },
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

  it("proxies authenticated browser requests through the VM HTTPS listener", () => {
    const result = spawnSync("bun", ["tests/uat-gateway-scenario.ts"], {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 45_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    const resultJson: unknown = JSON.parse(result.stdout);
    expect(resultJson).toEqual({
      connect: 303,
      secureCookie: true,
      proxiedOrigin: true,
      strippedBearer: true,
      rejectedWrongOrigin: 403,
      blockedCliApi: 403,
      tls: true,
    });
  });
});
