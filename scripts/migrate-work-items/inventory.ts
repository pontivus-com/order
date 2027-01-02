import { Database } from "bun:sqlite";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { canonicalJson } from "../../src/core/canonical.ts";
import { ProjectIdSchema, RepositoryPathSchema } from "../../src/core/contracts.ts";
import { canonicalAbsolutePathIsWithinRoot } from "../../src/core/governance.ts";
import { readAgentInstructionsState } from "../../src/shell/agent-instructions-config.ts";
import { readOrderConfig } from "../../src/shell/config.ts";
import {
  acquireDescriptorLock,
  observeInstalledServiceContainment,
  requireEmptyServiceControlGroup,
} from "../../src/shell/process.ts";
import { proveRepositoryRoot, resolveHeadCommit } from "../../src/shell/repository.ts";
import { sha256, sha256Text, statePaths } from "../../src/shell/runtime.ts";
import { userVersion } from "../../src/shell/sqlite.ts";

export type Roots = { source: string; projects: string[]; destination: string };
export const exists = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;
const exactDirectory = (path: string) => {
  if (path === "/" || resolve(path) !== path || realpathSync(path) !== path || !lstatSync(path).isDirectory())
    throw new TypeError("Expected canonical absolute directory: " + path);
};
export function vacant({ destination }: Roots) {
  if (destination === "/" || resolve(destination) !== destination || exists(destination))
    throw new TypeError("Destination must be a new absolute directory");
  exactDirectory(dirname(destination));
}
const disjoint = (paths: string[]) => {
  for (const [i, a] of paths.entries())
    for (const b of paths.slice(i + 1))
      if (canonicalAbsolutePathIsWithinRoot(a, b) || canonicalAbsolutePathIsWithinRoot(b, a))
        throw new TypeError("Overlapping roots: " + a + " and " + b);
};

// Use the v7 daemon's existing lock without creating a lock or changing its
// custody record. A crashed writer must be settled by the original installation.
export function lockSource(roots: Roots) {
  const { source, projects, destination } = roots;
  vacant(roots);
  for (const root of [source, ...projects]) exactDirectory(root);
  disjoint([source, ...projects, destination]);
  const paths = statePaths(source);
  const descriptor = openSync(paths.lock, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    acquireDescriptorLock(descriptor);
    const check = () => {
      const held = fstatSync(descriptor);
      const named = lstatSync(paths.lock);
      if (
        !held.isFile() ||
        held.nlink !== 1 ||
        held.ino !== named.ino ||
        held.dev !== named.dev ||
        (held.mode & 0o777) !== 0o600
      )
        throw new TypeError("Lost source lock");
      const custody = z.object({ version: z.literal(1), stateRoot: z.literal(source), state: z.literal("DRAINED") });
      custody.parse(JSON.parse(utf8.decode(file(paths.custody))));
      const home = process.env.HOME;
      if (!home?.startsWith("/")) throw new TypeError("Cannot verify Order service location");
      const unit = join(process.env.XDG_CONFIG_HOME ?? join(home, ".config"), "systemd/user/pontivus-order.service");
      if (exists(unit)) {
        const service = observeInstalledServiceContainment("pontivus-order.service", unit, null, home, process.env);
        if (service.activity !== "inactive") throw new TypeError("Stop the Order service before migration");
        requireEmptyServiceControlGroup(service);
      }
      const operations = join(source, "operation-custody");
      if (
        exists(join(source, "work-item-conversion.pending")) ||
        exists(paths.database + "-journal") ||
        (exists(operations) && readdirSync(operations).length)
      )
        throw new TypeError("Unresolved predecessor effects");
      vacant(roots);
    };
    check();
    return { check, [Symbol.dispose]: () => closeSync(descriptor) };
  } catch (error) {
    closeSync(descriptor);
    throw error;
  }
}

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
export function file(path: string) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1 || realpathSync(path) !== path)
    throw new TypeError("Unsafe migration input: " + path);
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const actual = fstatSync(fd);
    if (stat.dev !== actual.dev || stat.ino !== actual.ino) throw new TypeError("Changed input: " + path);
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function collect(root: string, names: string[]) {
  const files = new Map<string, Uint8Array>();
  const visit = (name: string) => {
    const path = join(root, name);
    if (lstatSync(path).isDirectory()) {
      exactDirectory(path);
      for (const child of readdirSync(path).sort()) visit(join(name, child));
    } else files.set(name, file(path));
  };
  for (const name of names) if (exists(join(root, name))) visit(name);
  return files;
}
export function save(path: string, bytes: Uint8Array) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, bytes, { flag: "wx", mode: 0o600 });
  if (sha256(file(path)) !== sha256(bytes)) throw new TypeError("Readback mismatch: " + path);
}
const hashes = (files: Map<string, Uint8Array>) =>
  Array.from(files, ([path, bytes]) => ({ path, sha256: sha256(bytes) }));

export async function inventory(roots: Roots) {
  const config = readOrderConfig(roots.source);
  if (canonicalJson([...config.repositoryRoots].sort()) !== canonicalJson(roots.projects))
    throw new TypeError("Explicit Project roots must match all configured repositories");
  for (const grant of config.projectReferences)
    for (const reference of grant.referenceRoots) disjoint([reference, roots.destination]);
  const state = collect(roots.source, [
    "order.sqlite3",
    "order.sqlite3-wal",
    "order.sqlite3-shm",
    "config.json",
    "agent-instructions.json",
    "evidence",
    "authority",
  ]);
  if (!state.has("order.sqlite3")) throw new TypeError("Missing predecessor database");
  if (state.has("agent-instructions.json")) readAgentInstructionsState(roots.source);
  const projects = await Promise.all(
    roots.projects.map(async (repositoryRoot) => {
      await proveRepositoryRoot(repositoryRoot);
      const manifest = file(join(repositoryRoot, "pontivus-order.toml"));
      const { projectId, workItems } = z
        .object({
          version: z.literal(1),
          projectId: ProjectIdSchema,
          workItems: z.strictObject({ root: RepositoryPathSchema.optional() }).optional(),
        })
        .parse(Bun.TOML.parse(utf8.decode(manifest)));
      const root = workItems?.root ?? "docs/order/work-items";
      if (root === "." || root.split("/").includes(".git")) throw new TypeError("Unsafe WorkItem root");
      const files = collect(repositoryRoot, [root]);
      files.set("pontivus-order.toml", manifest);
      const head = await resolveHeadCommit(repositoryRoot);
      return { repositoryRoot, projectId, root, head, files };
    }),
  );
  if (new Set(projects.map((p) => p.projectId)).size !== projects.length)
    throw new TypeError("Duplicate Project identity");
  for (const grant of config.projectReferences)
    if (!projects.some((p) => p.repositoryRoot === grant.repositoryRoot && p.projectId === grant.projectId))
      throw new TypeError("Foreign Project configuration");
  const inputs = {
    ...roots,
    state: hashes(state),
    projects: projects.map(({ files, ...p }) => ({ ...p, files: hashes(files) })),
  };
  return { projects, state, inputs, digest: sha256Text(canonicalJson(inputs)) };
}
export type Inventory = Awaited<ReturnType<typeof inventory>>;
export type Project = Inventory["projects"][number];

export function predecessor(state: Inventory["state"], scratch: string) {
  // SQLite opens a private snapshot so WAL recovery cannot touch the original
  // database or its shared-memory index. Never trust a supplied SHM index.
  for (const name of ["order.sqlite3", "order.sqlite3-wal"]) {
    const bytes = state.get(name);
    if (bytes) save(join(scratch, name), bytes);
  }
  const db = new Database(statePaths(scratch).database, { readonly: true, strict: true });
  try {
    db.exec("PRAGMA trusted_schema=OFF");
    if (userVersion(db) !== 7) throw new TypeError("Expected Order SQLite schema v7");
    // v7 databases upgraded by the old installer append archived and
    // historicalProvenanceSha256. Pin a6b14b31's named columns and keys
    // independently of their physical order and ALTER TABLE spelling.
    const schema = db
      .query(`SELECT s.name AS owner,c.name,c.type,c."notnull",c.pk,c.hidden,t.strict,
      f."table" AS parent,f."to" AS parentKey
      FROM sqlite_schema s JOIN pragma_table_list t ON t.schema='main' AND t.name=s.name
      JOIN pragma_table_xinfo(s.name) c
      LEFT JOIN pragma_foreign_key_list(s.name) f ON f."from"=c.name
      WHERE s.type='table' AND s.name NOT LIKE 'sqlite_%'
      ORDER BY s.name,c.name`)
      .all();
    if (
      db.query("SELECT 1 FROM sqlite_schema WHERE type IN ('view','trigger')").get() ||
      sha256Text(canonicalJson(schema)) !== "sha256:b1d636756ead90f42670f42163a05a6c815d35e35bff70863020595c09744097"
    )
      throw new TypeError("Unsupported v7 table definitions");
    if (
      db.query("PRAGMA foreign_key_check").get() ||
      db.query<{ integrity_check: string }, []>("PRAGMA integrity_check").get()?.integrity_check !== "ok"
    )
      throw new TypeError("Corrupt predecessor database");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
