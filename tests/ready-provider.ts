/** One canonical ready-provider template per suite, written per case.
 *
 * The fake OpenCode binary is expensive only because the pinned admission
 * path polls `GET /api/plugin` every 100 ms for up to 10 s when a provider
 * advertises no plugins. The canonical harness already patches that catalog
 * in `addStageCompletionRationale`; this helper hoists the same patch into a
 * single suite-scoped template source and writes each case an isolated binary
 * through the existing `tempDir` fixture helper. No case assertion reads the
 * plugin catalog, and no provider mode response is altered. */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  createFakeOpenCode as buildFakeOpenCode,
  tempDir,
} from "./daemon-support.ts";

const PLUGIN_ANCHOR = '    if (request.method === "GET" && url.pathname === "/api/skill") {';
const PLUGIN_HANDLER = `    if (request.method === "GET" && url.pathname === "/api/plugin") {
      return json({ location: { directory: process.cwd() }, data: [{ id: "fixture", source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
    }
`;

let templateSource: string | null = null;
const readySource = (): string => {
  if (templateSource !== null) return templateSource;
  const source = readFileSync(buildFakeOpenCode(), "utf8");
  if (!source.includes(PLUGIN_ANCHOR))
    throw new TypeError("ready-provider template anchor missing");
  if (source.includes('url.pathname === "/api/plugin"'))
    throw new TypeError("ready-provider template already patched");
  templateSource = source.replace(PLUGIN_ANCHOR, PLUGIN_HANDLER + PLUGIN_ANCHOR);
  return templateSource;
};

/** Isolated, writable per-case provider binary with a ready plugin catalog. */
export const createFakeOpenCode = (mode = "fix"): string => {
  const root = tempDir("order-daemon-opencode-");
  const binary = join(root, "opencode");
  writeFileSync(binary, readySource(), { mode: 0o755 });
  writeFileSync(join(root, "mode"), mode);
  return binary;
};

/** Same bounded output-injection semantics as the canonical fixture helper. */
export const createFakeOpenCodeWithOutputs = (
  outputs: readonly string[],
  mode = "fix",
): string => {
  const binary = createFakeOpenCode(mode);
  writeFileSync(join(dirname(binary), "ordered-outputs.json"), JSON.stringify(outputs));
  return binary;
};
