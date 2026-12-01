import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Browser harness addresses and state are invocation-local. An invocation may
// pin them with PONTIVUS_ORDER_BROWSER_BIND / PONTIVUS_ORDER_E2E_FIXTURE_PORT;
// otherwise each distinct state root derives its own pair of ports, so two
// invocations with separate state roots can run concurrently. The original
// fixed pair remains the default only for the legacy shared state root.
const legacyStateRoot = "/tmp/pontivus-order-browser-state";
const stateRoot = process.env.PONTIVUS_ORDER_TEST_STATE_ROOT ?? mkdtempSync(join(tmpdir(), "pontivus-order-browser-"));
function portFrom(seed: string): number {
  let hash = 2166136261;
  for (const character of seed) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return 20000 + ((hash >>> 0) % 40000);
}
const configuredBind = process.env.PONTIVUS_ORDER_BROWSER_BIND;
const configuredFixturePort = process.env.PONTIVUS_ORDER_E2E_FIXTURE_PORT;
const bind = configuredBind ?? "127.0.0.1:" +
  (stateRoot === legacyStateRoot ? 17347 : portFrom(stateRoot));
const parsedBind = /^(127\.0\.0\.1|\[::1\]):(\d+)$/.exec(bind);
const daemonPort = parsedBind === null ? -1 : Number(parsedBind[2]);
const fixturePort = configuredFixturePort === undefined
  ? (daemonPort >= 65535 ? 20000 : daemonPort + 1)
  : Number(configuredFixturePort);
if (parsedBind === null || !Number.isInteger(daemonPort) || daemonPort < 1 || daemonPort > 65535 ||
    !Number.isInteger(fixturePort) || fixturePort < 1 || fixturePort > 65535 || daemonPort === fixturePort) {
  throw new Error("browser harness requires two distinct loopback ports");
}
const baseURL = "http://" + bind;
// Workers and the web server inherit these resolved values; browser.spec.ts
// additionally reads the address descriptor written by tests/e2e-server.ts.
process.env.PONTIVUS_ORDER_TEST_STATE_ROOT = stateRoot;
process.env.PONTIVUS_ORDER_BROWSER_BIND = bind;
process.env.PONTIVUS_ORDER_E2E_FIXTURE_PORT = String(fixturePort);

export default defineConfig({
  testDir: "./tests",
  testMatch: "browser.spec.ts",
  workers: 1,
  retries: 0,
  use: {
    baseURL,
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
  webServer: {
    command: "bun tests/e2e-server.ts",
    url: baseURL + "/api/health",
    env: {
      PONTIVUS_ORDER_TEST_STATE_ROOT: stateRoot,
      PONTIVUS_ORDER_BROWSER_BIND: bind,
      PONTIVUS_ORDER_E2E_FIXTURE_PORT: String(fixturePort),
    },
    reuseExistingServer: false,
    // Fixture provisioning window only. This bounds daemon/Git fixture setup
    // before the first test starts; it is not a pass condition for any case.
    timeout: 600_000,
  },
});
