import { copyFileSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { AgentInstructionsConfigV3Schema, GitCommitSchema } from "../src/core/contracts.ts";
import { applicationEntry, installerToolsEntry } from "../src/installer/layout.ts";
import { committedCatalog, generateOrderAuthorityCatalog } from "../src/shell/authority-catalog.ts";
import { copyApplicationAssets } from "./application-files.ts";

const excluded =
  /legacy-codecs|legacy-conversion|(?:convert|migrate)-work-items|parseAgentInstructionsConfig|readOrderConfigForUpgrade|LegacyOrderConfigV2Schema/;

export const verifyApplicationBundles = async (output?: string) => {
  const shipped = JSON.parse(readFileSync("resources/agent-instructions.json", "utf8"));
  if (!AgentInstructionsConfigV3Schema.safeParse(shipped).success || "modelSelection" in shipped)
    throw new TypeError("packaged instruction asset is not strict shipped v3");

  for (const [input, path] of [
    ["src/cli.ts", applicationEntry],
    ["src/installer.ts", "installer.js"],
    ["scripts/installer-tools.ts", installerToolsEntry],
  ] as const) {
    const result = await Bun.build({
      entrypoints: [resolve(input)],
      target: "bun",
      minify: true,
      metafile: true,
      packages: output ? "bundle" : "external",
    });
    if (!result.success || result.outputs.length !== 1 || !result.metafile)
      throw new AggregateError(result.logs, "Cannot bundle " + input);
    for (const file of Object.keys(result.metafile.inputs)) {
      if (excluded.test(file) || (path !== installerToolsEntry && file.endsWith("shell/installer-database.ts")))
        throw new TypeError(`${input} contains a forbidden dependency: ${file}`);
    }
    const bundle = result.outputs[0]!;
    if (excluded.test(await bundle.text())) throw new TypeError("Predecessor code in " + path);
    if (output) await Bun.write(join(output, path), bundle);
  }
};

export const buildApplication = async (source: string, output: string, commit: string) => {
  const exact = GitCommitSchema.parse(commit);
  copyApplicationAssets(process.cwd(), output, await committedCatalog(source, exact));
  await generateOrderAuthorityCatalog(source, output, exact);
  await verifyApplicationBundles(output);
  const dist = join(output, "dist");
  for (const path of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    const file = join(path.parentPath, path.name);
    if (excluded.test(file.slice(dist.length)) || (path.isFile() && excluded.test(readFileSync(file, "utf8"))))
      throw new TypeError("Predecessor code in browser bundle: " + file);
  }
  for (const path of ["install.sh", ".bun-version", "package.json"]) copyFileSync(path, join(output, path));
};

if (import.meta.main) {
  const [source, output, commit] = Bun.argv.slice(2);
  if (!source || !output || !commit) throw new TypeError("Expected source, output and commit");
  await buildApplication(resolve(source), resolve(output), commit);
}
