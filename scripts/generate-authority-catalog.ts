import { realpathSync } from "node:fs";
import { GitCommitSchema } from "../src/core/contracts.ts";
import { generateOrderAuthorityCatalog, verifyOrderAuthorityCatalog } from "../src/shell/authority-catalog.ts";

const [mode, source, output, commit] = process.argv.slice(2);
if (mode === "generate" && source && output && commit)
  await generateOrderAuthorityCatalog(realpathSync(source), realpathSync(output), GitCommitSchema.parse(commit));
else if (mode === "verify" && source && output === undefined && commit === undefined)
  throw new TypeError("catalog verification requires exact source commit");
else if (mode === "verify" && source && output && commit === undefined)
  await verifyOrderAuthorityCatalog(realpathSync(source), GitCommitSchema.parse(output));
else throw new TypeError("usage: generate SOURCE OUTPUT COMMIT | verify SOURCE COMMIT");
