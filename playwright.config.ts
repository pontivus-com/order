import { defineConfig } from "@playwright/test";
// Case-local roots, ports and address readback belong to browser-fixture.ts.
// Configuration discovery does not allocate or mutate fixture state.

export default defineConfig({
  testDir: "./tests",
  testMatch: "browser.spec.ts",
  workers: 1,
  retries: 0,
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
});
