import { copyFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { GitCommitSchema } from "../src/core/contracts.ts";
import { applicationEntry, installerToolsEntry, conversionEntry, offlineEntry } from "../src/installer/layout.ts";
import { committedCatalog, generateOrderAuthorityCatalog } from "../src/shell/authority-catalog.ts";
import { copyApplicationAssets } from "./application-files.ts";

export const buildApplication = async (source: string, output: string, commit: string) => {
  const exact = GitCommitSchema.parse(commit);
  copyApplicationAssets(process.cwd(), output, await committedCatalog(source, exact));
  await generateOrderAuthorityCatalog(source, output, exact);
  for (const [input, path] of [
    ["src/cli.ts", applicationEntry],
    ["src/installer.ts", "installer.js"],
    ["scripts/installer-tools.ts", installerToolsEntry],
    ["src/installer/legacy-conversion.ts", conversionEntry],
    ["scripts/convert-work-items.ts", offlineEntry],
  ] as const) {
    const result = await Bun.build({ entrypoints: [resolve(input)], target: "bun", minify: true });
    if (!result.success || result.outputs.length !== 1) throw new AggregateError(result.logs, "Cannot bundle " + input);
    await Bun.write(join(output, path), result.outputs[0]!);
  }
  for (const path of ["install.sh", ".bun-version", "package.json"]) copyFileSync(path, join(output, path));
};

if (import.meta.main) {
  const [source, output, commit] = Bun.argv.slice(2);
  if (!source || !output || !commit) throw new TypeError("Expected source, output and commit");
  await buildApplication(resolve(source), resolve(output), commit);
}
