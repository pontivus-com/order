import { afterEach, beforeEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { predecessor } from "./work-item-migration.test.ts";

const cli = [process.execPath, "scripts/migrate-work-items.ts"];
const at = "2026-12-21T12:00:00.000Z";
const hash = "sha256:" + "a".repeat(64);
let home: string, fixture: Awaited<ReturnType<typeof predecessor>>;
function originals() {
  const roots = [fixture.state, fixture.project, join(home, "other")].filter(path => existsSync(path));
  return roots.flatMap(root => readdirSync(root, { recursive: true, encoding: "utf8" }).sort()
    .map(path => join(root, path)).filter(path => statSync(path).isFile())
    .map(path => [path, readFileSync(path)]));
}

function invoke(digest?: string, refusal?: string | RegExp) {
  const before = originals();
  const mode = digest ? ["apply", "--digest", digest] : ["preview"];
  const result = Bun.spawnSync([...cli, ...mode, ...fixture.args], { env: fixture.env });
  expect(originals()).toEqual(before);
  const report = JSON.parse((result.stdout.length ? result.stdout : result.stderr).toString());
  expect(result.exitCode, JSON.stringify(report.blockers)).toBe(refusal ? 1 : 0);
  if (refusal instanceof RegExp) expect(report.blockers.join("\n")).toMatch(refusal);
  else if (refusal) expect(report.blockers.join("\n")).toContain(refusal);
  else expect(report.blockers).toEqual([]);
  return report;
}

const prefix = "I8 migration recovery: ";
beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "order-transfer-"));
  fixture = await predecessor(home);
});
afterEach(() => {
  execFileSync("chmod", ["-R", "u+rwX", home]);
  rmSync(home, { recursive: true, force: true });
});

for (const [label, sql, refusal] of [
  ["unsupported edition", "PRAGMA user_version=6", "Expected Order SQLite schema v7"],
  ["foreign Project", "UPDATE workItems SET projectId='outsider'", "Foreign Project"],
  ["unrepresentable signed completion", "UPDATE workItems SET status='COMPLETE', stage='COMPLETE', outcome='CANDIDATE_DONE' WHERE title='change-v3'",
    "A signed predecessor execution cannot become current execution or completion"],
] as const) test(prefix + label, () => {
  const db = new Database(fixture.dbPath);
  db.exec(sql);
  db.close();
  const report = invoke(undefined, refusal);
  if (label !== "unsupported edition") invoke(report.digest, refusal);
  expect(existsSync(fixture.destination)).toBe(false);
});

test(prefix + "a repeated WorkItem ID across configured Projects blocks the whole queue", () => {
  const { ids, state, project, args, destination } = fixture;
  const other = join(home, "other"), folder = join(other, "docs/order/work-items", ids[0]!);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(other, "pontivus-order.toml"), 'version = 1\nprojectId = "other"\n');
  const source = readFileSync(join(project, "docs/order/work-items", ids[0]!, "work-request.md"), "utf8");
  writeFileSync(join(folder, "work-request.md"), source.replace('"fixture"', '"other"'));
  execFileSync("git", ["init", "-q", other]);
  execFileSync("git", ["-C", other, "add", "."]);
  execFileSync("git", ["-C", other, "-c", "user.name=Fixture", "-c", "user.email=test@example.org", "commit", "-qm", "Initial"]);
  writeFileSync(join(state, "config.json"), JSON.stringify({ version: 5, repositoryRoots: [other, project].sort(), projectReferences: [] }));
  args.push("--project-root", other);
  const reason = "Duplicate WorkItem: other/" + ids[0];
  const preview = invoke(undefined, reason);
  invoke(preview.digest, reason);
  expect(existsSync(destination)).toBe(false);
});

for (const [label, reason] of [
  ["missing Git baseline", /git .*failed|missing exact Git commit/i],
  ["missing evidence", "referenced evidence does not exist"],
  ["unsettled proposal", "Unresolved effects:"],
  ["unresolved operation", "Unresolved effects:"],
] as const) test(prefix + label, () => {
  const { dbPath, ids, commit, destination } = fixture;
  const db = new Database(dbPath), run = "run_" + crypto.randomUUID();
  const baseline = label === "missing Git baseline" ? "f".repeat(40) : commit;
  db.query(`INSERT INTO runs(id,workItemId,stage,mode,role,status,attempt,baselineCommit,contextHash,startedAt,endedAt)
    VALUES (?,?,'R1','INTERACTIVE','STAGE','COMPLETED',1,?,?,?,?)`).run(run, ids[0]!, baseline, hash, at, at);
  const event = label === "missing evidence"
    ? { tag: "AGENT_MESSAGE_FINAL", text: "Review", evidence: [{ relativePath: "proof.txt", sha256: hash, mediaType: "text/plain" }] }
    : label === "unsettled proposal" ? { tag: "ARTIFACT_PROPOSAL_CREATED", role: "R1", authorityLayer: null, baseSha256: null,
      targetPath: "docs/order/work-items/" + ids[0] + "/research.md", content: "Draft", rationale: "Review", supersedesProposalEventId: null }
    : { tag: "OPERATION_REQUESTED", operationId: "check", operationClass: "READ_ONLY" };
  if (label !== "missing Git baseline")
    db.query("INSERT INTO runEvents VALUES (?,?,1,?,?)").run("event_" + crypto.randomUUID(), run, at, JSON.stringify(event));
  db.close();
  const preview = invoke(undefined, reason);
  expect(preview.blockers[0]).toContain(ids[0]!);
  invoke(preview.digest, reason);
  expect(existsSync(destination)).toBe(false);
});

test(prefix + "a v7 intake without a stated outcome cannot acquire one during transfer", () => {
  const { project, ids, dbPath, destination } = fixture;
  const path = join(project, "docs/order/work-items", ids[0]!, "work-request.md");
  const blank = readFileSync(path, "utf8").replace("Example Requested outcome", "");
  writeFileSync(path, blank);
  const db = new Database(dbPath);
  db.query("UPDATE workItemSources SET sourceSha256=? WHERE workItemId=?")
    .run("sha256:" + createHash("sha256").update(blank).digest("hex"), ids[0]!);
  db.close();
  const report = invoke(undefined, "outcome");
  expect(report.blockers[0]).toContain(ids[0]!);
  invoke(report.digest, "outcome");
  expect(existsSync(destination)).toBe(false);
});

test(prefix + "apply refuses changed inputs even when the settings remain valid", () => {
  const { digest } = invoke();
  appendFileSync(join(fixture.state, "config.json"), "\n");
  invoke(digest, "Inputs or mapping changed since preview");
  expect(existsSync(fixture.destination)).toBe(false);
});

test(prefix + "apply never replaces an occupied destination", () => {
  const { digest } = invoke(), { destination } = fixture;
  mkdirSync(destination);
  writeFileSync(join(destination, "keep"), "operator data");
  invoke(digest, "Destination must be a new absolute directory");
  expect(readdirSync(destination)).toEqual(["keep"]);
  expect(readFileSync(join(destination, "keep"), "utf8")).toBe("operator data");
});

test(prefix + "interrupted apply publishes nothing and the same preview retries exactly once", async () => {
  const { destination, args, env, ids } = fixture;
  const { digest } = invoke(), before = originals();
  // Interrupt on the first staging write, independent of temporary naming and machine speed.
  const watcher = watch(home, (event, name) => {
    if (event === "rename" && name && join(home, String(name)) !== destination) child.kill("SIGKILL");
  });
  const child = Bun.spawn([...cli, "apply", ...args, "--digest", digest], { env, stdout: "pipe", stderr: "pipe" });
  try { await child.exited; } finally { watcher.close(); }
  expect(child.signalCode).toBe("SIGKILL");
  expect(existsSync(destination)).toBe(false);
  expect(originals()).toEqual(before);
  expect(invoke(digest)).toMatchObject({ total: 4, converted: 4 });
  invoke(digest, "Destination must be a new absolute directory");
  using db = new Database(join(destination, "backup/state/order.sqlite3"), { readonly: true });
  expect(db.query("SELECT id FROM workItems ORDER BY id").values()).toEqual([...ids].sort().map(id => [id]));
  expect(db.query("SELECT count(*) FROM runs").values()).toEqual([[0]]);
  expect(db.query("SELECT count(*) FROM approvals").values()).toEqual([[0]]);
});
