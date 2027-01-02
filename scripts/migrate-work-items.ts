import { Database } from "bun:sqlite";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { runCli } from "../src/cli.ts";
import { canonicalJson } from "../src/core/canonical.ts";
import { Sha256Schema, type WorkItem } from "../src/core/contracts.ts";
import { linkedRemediationIsAllowed } from "../src/core/work-item-source.ts";
import { claimStateRootCustody, settleStateRootCustody, sha256Text, statePaths } from "../src/shell/runtime.ts";
import {
  initializeSchema,
  loadWorkItems,
  openOrderDatabase,
  requireV8Schema,
  storeWorkItem,
  withTransaction,
} from "../src/shell/sqlite.ts";
import { inspectHistory, preserveProject } from "./migrate-work-items/history.ts";
import {
  exists,
  inventory,
  lockSource,
  predecessor,
  save,
  type Inventory,
  type Roots,
} from "./migrate-work-items/inventory.ts";
import { migrateOutputs } from "./migrate-work-items/outputs.ts";
import { convertSource, type Row } from "./migrate-work-items/source.ts";

const usage =
  "bun scripts/migrate-work-items.ts preview|apply --source-state-root PATH --project-root PATH [--project-root PATH ...] --destination PATH [--digest sha256:...]";
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const encoded = (value: unknown) => new TextEncoder().encode(canonicalJson(value) + "\n");
const privateDirectory = (path: string) => mkdirSync(path, { mode: 0o700 });

function argumentsForMigration() {
  const { values, positionals } = parseArgs({
    args: Bun.argv.slice(2),
    strict: true,
    allowPositionals: true,
    options: {
      "source-state-root": { type: "string" },
      "project-root": { type: "string", multiple: true },
      destination: { type: "string" },
      digest: { type: "string" },
    },
  });
  const { destination, digest, "source-state-root": source, "project-root": projects } = values;
  const [mode] = positionals;
  if (
    positionals.length !== 1 ||
    !source ||
    !projects?.length ||
    !destination ||
    !((mode === "preview" && digest === undefined) || (mode === "apply" && Sha256Schema.safeParse(digest).success))
  )
    throw new TypeError(usage);
  return { roots: { source, projects: projects.sort(), destination }, digest };
}

function projection(db: Database) {
  requireV8Schema(db);
  const tables = [
    "workItems",
    "artifactRefs",
    "artifactContents",
    "artifactDependencies",
    "lifecycleHeads",
    "workItemDecisions",
  ];
  return sha256Text(canonicalJson(tables.map((name) => db.query("SELECT * FROM " + name + " ORDER BY 1,2").all())));
}

async function convert(old: Database, db: Database, input: Inventory) {
  const rows = old
    .query<Row, []>(`SELECT w.*,s.schemaId,s.sourcePath,s.sourceSha256,s.derivedFromWorkItemId
     FROM workItems w LEFT JOIN workItemSources s ON s.workItemId=w.id ORDER BY w.id`)
    .all();
  const blockers: string[] = [];
  const items = [];
  const commits = new Map(input.projects.map((p) => [p.repositoryRoot, new Set<string>()]));
  for (const project of input.projects) {
    const ids = new Set(
      [...project.files.keys()]
        .filter((path) => path.startsWith(project.root + "/"))
        .map((path) => path.slice(project.root.length + 1).split("/")[0]!)
        .filter((id) => id.startsWith("work_")),
    );
    for (const id of ids) {
      const row = rows.find((r) => r.id === id);
      if (!row) blockers.push("File-only WorkItem: " + project.projectId + "/" + id);
      else if (row.repositoryRoot !== project.repositoryRoot)
        blockers.push("Duplicate WorkItem: " + project.projectId + "/" + id);
    }
  }
  for (const row of rows) {
    try {
      const project = input.projects.find(
        (p) => p.repositoryRoot === row.repositoryRoot && p.projectId === row.projectId,
      );
      if (!project) throw new TypeError("Foreign Project");
      const { item, source } = convertSource(row, project.files, project.root);
      const history = await inspectHistory(old, input.inputs.source, project, row);
      const outputs = withTransaction(db, () => {
        storeWorkItem(db, item, source);
        return migrateOutputs(old, db, item, history.read, project.files);
      });
      for (const commit of history.commits) commits.get(item.repositoryRoot)!.add(commit);
      const selected = db
        .query("SELECT role,artifactRefId FROM lifecycleHeads WHERE workItemId=?1 ORDER BY role")
        .all(item.id);
      items.push({ item, sourceSha256: row.sourceSha256, ...outputs, selected, history: history.archive });
    } catch (error) {
      blockers.push(row.id + ": " + message(error));
    }
  }
  const restored = loadWorkItems(db);
  if (restored.length !== items.length) throw new TypeError("Converted WorkItem count mismatch");
  for (const item of restored) {
    if (!item.derivedFromWorkItemId) continue;
    const parent = restored.find((p) => p.id === item.derivedFromWorkItemId);
    if (!parent || !linkedRemediationIsAllowed(parent, item.projectId, item.schemaId))
      blockers.push(item.id + ": missing or invalid parent " + item.derivedFromWorkItemId);
  }
  return {
    commits,
    report: {
      digest: input.digest,
      destination: input.inputs.destination,
      total: rows.length,
      converted: items.length,
      items,
      blockers,
    },
  };
}

async function publish(
  input: Inventory,
  working: string,
  result: string,
  commits: Map<string, Set<string>>,
  items: WorkItem[],
  proof: string,
) {
  const original = join(result, "original");
  for (const [name, bytes] of input.state) {
    save(join(original, "state", name), bytes);
    if (name === "config.json" || name === "agent-instructions.json" || name.startsWith("authority/"))
      save(join(working, name), bytes);
  }
  for (const project of input.projects)
    await preserveProject(
      input.inputs.source,
      original,
      project,
      items.filter((i) => i.repositoryRoot === project.repositoryRoot),
      commits.get(project.repositoryRoot)!,
    );
  save(join(original, "inventory.json"), encoded(input.inputs));
  const backup = join(result, "backup");
  const status = await runCli(
    ["backup", "--destination", backup],
    { ...process.env, PONTIVUS_ORDER_STATE_ROOT: working },
    () => {},
  );
  if (status !== 0) throw new TypeError("Current backup failed");
  using verified = new Database(statePaths(join(backup, "state")).database, { readonly: true });
  if (projection(verified) !== proof) throw new TypeError("Published revision graph differs from converted graph");
}

// Historical packs are read-only. Restore private directory permissions only
// within this invocation's unpublished scratch tree before cleanup.
function cleanup(path: string) {
  if (!exists(path)) return;
  if (lstatSync(path).isDirectory()) {
    chmodSync(path, 0o700);
    for (const entry of readdirSync(path)) cleanup(join(path, entry));
  }
  rmSync(path, { recursive: true });
}

async function migrate(roots: Roots, digest?: string) {
  using lock = lockSource(roots);
  const input = await inventory(roots);
  // Never open the original SQLite files, even for preview. WAL replay and
  // transient SQLite metadata stay in a disposable private snapshot.
  const scratch = mkdtempSync(join(dirname(roots.destination), ".order-migration-"));
  const working = join(scratch, "current");
  const result = join(scratch, "result");
  try {
    using old = predecessor(input.state, scratch);
    if (digest) {
      privateDirectory(working);
      claimStateRootCustody(working);
    }
    const db = digest ? openOrderDatabase(working) : new Database(":memory:");
    const converted = await (async () => {
      try {
        if (!digest) {
          db.exec("PRAGMA foreign_keys=ON");
          initializeSchema(db);
        }
        const converted = await convert(old, db, input);
        return { ...converted, proof: projection(db) };
      } finally {
        db.close();
        if (digest) await settleStateRootCustody(working);
      }
    })();
    const { report, commits, proof } = converted;
    report.digest = sha256Text(canonicalJson({ report, proof }));
    if (digest !== undefined && digest !== report.digest)
      throw new TypeError("Inputs or mapping changed since preview");
    if (digest && !report.blockers.length) {
      privateDirectory(result);
      await publish(
        input,
        working,
        result,
        commits,
        report.items.map((i) => i.item),
        proof,
      );
      save(join(result, "report.json"), encoded(report));
    }
    if ((await inventory(roots)).digest !== input.digest) throw new TypeError("Inputs changed during migration");
    lock.check();
    if (digest && !report.blockers.length) {
      // Same-parent rename, never replace an occupied destination.
      const moved = Bun.spawnSync(["mv", "-T", "--no-clobber", "--", result, roots.destination]);
      if (moved.exitCode !== 0 || exists(result))
        throw new TypeError("Cannot publish to occupied or unavailable destination");
    }
    return report;
  } finally {
    cleanup(scratch);
  }
}

if (Bun.argv.length === 3 && Bun.argv[2] === "--help") console.log(usage);
else
  try {
    process.umask(0o077);
    const { roots, digest } = argumentsForMigration();
    const report = await migrate(roots, digest);
    console.log(JSON.stringify({ mode: digest ? "apply" : "preview", ...report }));
    if (report.blockers.length) process.exitCode = 1;
  } catch (error) {
    console.error(JSON.stringify({ blockers: [message(error)] }));
    process.exitCode = 1;
  }
