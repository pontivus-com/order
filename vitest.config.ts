import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Elapsed time is not a pass condition: cases prove their propositions or
    // they fail. No per-case wall-clock budget is imposed.
    testTimeout: 0,
    hookTimeout: 0,
  },
});
