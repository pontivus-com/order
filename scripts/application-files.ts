import { copyFileSync, lstatSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { GitCommitSchema, type OrderAuthorityCatalog } from "../src/core/contracts.ts";
import { applicationEntry } from "../src/installer/layout.ts";
import { orderCatalogFilename, verifyOrderAuthorityCatalog } from "../src/shell/authority-catalog.ts";

const copyFile = (from: string, to: string, path: string) => {
  const source = join(from, path);
  if (!lstatSync(source).isFile()) throw new TypeError("Expected regular application file: " + path);
  mkdirSync(dirname(join(to, path)), { recursive: true });
  copyFileSync(source, join(to, path));
};

export const copyApplicationAssets = (from: string, to: string, catalog: OrderAuthorityCatalog) => {
  const copyTree = (path: string) => {
    if (!lstatSync(join(from, path)).isDirectory()) throw new TypeError("Expected application directory: " + path);
    for (const entry of readdirSync(join(from, path), { withFileTypes: true })) {
      const child = join(path, entry.name);
      if (entry.isDirectory()) copyTree(child);
      else copyFile(from, to, child);
    }
  };
  copyTree("dist");
  if (!lstatSync(join(to, "dist/index.html")).isFile()) throw new TypeError("Missing browser entry");
  for (const path of new Set([
    "LICENSE",
    "resources/agent-instructions.json",
    "resources/agent-skill-library.json",
    "pontivus-order.toml",
    ...catalog.entries.map((entry) => entry.repositoryPath),
  ]))
    copyFile(from, to, path);
};

export const stageApplication = async (media: string, app: string, commit: string, bun: string) => {
  const exact = GitCommitSchema.parse(commit);
  const catalog = await verifyOrderAuthorityCatalog(media, exact);
  copyApplicationAssets(media, app, catalog);
  for (const path of [orderCatalogFilename, applicationEntry]) copyFile(media, app, path);
  await verifyOrderAuthorityCatalog(app, exact);
  const result = Bun.spawnSync([bun, "--no-install", join(app, applicationEntry), "--version"], { cwd: app });
  const { version } = await Bun.file(join(media, "package.json")).json();
  if (result.exitCode !== 0 || result.stdout.toString().trim() !== version)
    throw new TypeError("Staged application version check failed: " + result.stderr.toString().trim());
};
