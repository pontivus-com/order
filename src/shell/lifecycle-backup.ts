import { Database } from "bun:sqlite";
import {
  chmodSync,
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statfsSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { canonicalJson } from "../core/canonical.ts";
import { AbsoluteDirectoryPathSchema, evidenceRefsInPayload, type WorkItem } from "../core/contracts.ts";
import { canonicalAbsolutePathIsWithinRoot } from "../core/governance.ts";
import { readArtifactBytes, readRetainedOrderAuthority } from "./authority-bytes.ts";
import { readOrderConfig } from "./config.ts";
import { observeInstalledServiceContainment, requireEmptyServiceControlGroup } from "./process.ts";
import { historicalGitRoot, retainHistoricalGit, verifyHistoricalGit } from "./repository.ts";
import {
  claimInstallerStateRootCustody,
  claimStateRootCustody,
  filesystemTypeIsSupported,
  readRunEvidenceBytes,
  releaseInstallerStateRootCustody,
  requireInstallerStateRootCustody,
  resolveStateRoot,
  sha256,
  statePaths,
} from "./runtime.ts";
import {
  loadApprovalsForWorkItem,
  loadArtifactsForWorkItem,
  loadRunEvents,
  loadRunsForWorkItem,
  loadWorkItems,
  requireV8Schema,
} from "./sqlite.ts";

const exactPath = (path: string, fresh = false) => {
  if (!path || path === "/" || resolve(path) !== path) throw new TypeError("Expected a canonical absolute directory");
  const parent = fresh ? dirname(path) : path;
  if (
    realpathSync(parent) !== parent ||
    !lstatSync(parent).isDirectory() ||
    !filesystemTypeIsSupported(statfsSync(parent).type)
  )
    throw new TypeError("Unsafe or unsupported storage directory");
  if (fresh && lstatSync(path, { throwIfNoEntry: false })) throw new TypeError("Destination must not exist");
};

const disjoint = (a: string, b: string) => {
  if (canonicalAbsolutePathIsWithinRoot(a, b) || canonicalAbsolutePathIsWithinRoot(b, a))
    throw new TypeError("Overlapping recovery or repository paths");
};

const stoppedService = (environment: NodeJS.ProcessEnv) => {
  const home = environment.HOME;
  if (!home?.startsWith("/")) throw new TypeError("Cannot establish installed service location");
  const fragment = join(environment.XDG_CONFIG_HOME ?? join(home, ".config"), "systemd/user/pontivus-order.service");
  const service = lstatSync(fragment, { throwIfNoEntry: false })
    ? observeInstalledServiceContainment("pontivus-order.service", fragment, null, home, environment)
    : undefined;
  if (service) {
    if (service.activity !== "inactive") throw new TypeError("Stop the Order service before recovery");
    requireEmptyServiceControlGroup(service);
  }
  return service;
};

const claimStoppedSource = (source: string, environment: NodeJS.ProcessEnv) => {
  exactPath(source);
  const service = stoppedService(environment);
  if (!lstatSync(statePaths(source).database).isFile()) throw new TypeError("Missing source database");
  const unmarked = claimInstallerStateRootCustody(source, service);
  return () => releaseInstallerStateRootCustody(source, unmarked);
};

const excluded = new Set([
  "order.sqlite3",
  "order.sqlite3-shm",
  "order.sqlite3-wal",
  "order.lock",
  "invocation-custody.json",
  "historical-git",
]);

// All paths come from a no-follow walk, never from the untrusted inventory.
const members = (root: string, target?: string, exclude?: ReadonlySet<string>) => {
  const entries: { path: string; mode: number; digest: string | null }[] = [];
  const visit = (dir: string) => {
    for (const name of readdirSync(join(root, dir)).sort()) {
      const path = join(dir, name);
      if (exclude?.has(path)) continue;
      const source = join(root, path);
      const stat = lstatSync(source);
      const mode = stat.mode & 0o700;
      const output = target && join(target, path);
      if (stat.isDirectory()) {
        entries.push({ path, mode, digest: null });
        if (output) mkdirSync(output, { mode: 0o700 });
        visit(path);
        if (output) chmodSync(output, mode);
      } else {
        if (!stat.isFile() || stat.nlink !== 1 || realpathSync(source) !== source)
          throw new TypeError("Unsafe backup member");
        const digest = sha256(readFileSync(source));
        if (output) {
          copyFileSync(source, output, constants.COPYFILE_EXCL);
          chmodSync(output, mode);
          if (sha256(readFileSync(output)) !== digest) throw new TypeError("Backup member readback failed");
        }
        entries.push({ path, mode, digest });
      }
    }
  };
  visit("");
  return entries;
};

const projectMaterial = (database: Database, stateRoot: string) => {
  const operations = join(stateRoot, "operation-custody");
  if (lstatSync(operations, { throwIfNoEntry: false }) && readdirSync(operations).length)
    throw new TypeError("Unsettled operation custody prevents recovery");
  const groups = new Map<string, { item: WorkItem; commits: Set<string> }>();
  const config = readOrderConfig(stateRoot);
  for (const item of loadWorkItems(database)) {
    if (!config.repositoryRoots.includes(item.repositoryRoot)) throw new TypeError("Unregistered historical project");
    const group = groups.get(item.repositoryRoot) ?? { item, commits: new Set<string>() };
    if (group.item.projectId !== item.projectId) throw new TypeError("Ambiguous historical project");
    groups.set(item.repositoryRoot, group);
    const events = loadRunsForWorkItem(database, item.id).flatMap((run) => {
      group.commits.add(run.baselineCommit);
      return loadRunEvents(database, run.id);
    });
    for (const { runId, event } of events) {
      for (const ref of evidenceRefsInPayload(event)) {
        if (sha256(readRunEvidenceBytes(stateRoot, runId, ref.relativePath)) !== ref.sha256)
          throw new TypeError("Corrupt Run evidence");
      }
    }
    for (const approval of loadApprovalsForWorkItem(database, item.id)) {
      group.commits.add(approval.baselineCommit);
    }
    for (const artifact of loadArtifactsForWorkItem(database, item.id)) {
      if (!("repositoryPath" in artifact)) continue;
      if (artifact.orderSource) readRetainedOrderAuthority(stateRoot, artifact);
      else if (artifact.gitCommit) group.commits.add(artifact.gitCommit);
    }
  }
  return groups;
};

const verifySnapshot = async (database: Database, stateRoot: string, source?: string) => {
  requireV8Schema(database);
  const groups = projectMaterial(database, stateRoot);
  for (const { item, commits } of groups.values()) {
    if (!commits.size) continue;
    if (source) await retainHistoricalGit(source, stateRoot, item, [...commits]);
    else await verifyHistoricalGit(historicalGitRoot(stateRoot, item), [...commits]);
  }
  const orderEditions = new Set<string>();
  for (const item of loadWorkItems(database)) {
    for (const artifact of loadArtifactsForWorkItem(database, item.id)) {
      if (!("repositoryPath" in artifact)) continue;
      if (artifact.orderSource) orderEditions.add(artifact.orderSource.ownerVersion);
      else if (artifact.gitCommit) await readArtifactBytes(stateRoot, historicalGitRoot(stateRoot, item), artifact);
    }
  }
  const projects = [...groups.values()].map(({ item, commits }) => ({
    projectId: item.projectId,
    repositoryRoot: item.repositoryRoot,
    commits: [...commits].sort(),
  }));
  return { projects, orderEditions: [...orderEditions].sort() };
};

const requireDisjointProjects = (stateRoot: string, paths: string[]) => {
  const config = readOrderConfig(stateRoot);
  for (const project of [...config.repositoryRoots, ...config.projectReferences.flatMap((ref) => ref.referenceRoots)]) {
    for (const path of paths) disjoint(project, path);
  }
};

const readonlyDatabase = (root: string) => {
  const path = statePaths(root).database;
  if (realpathSync(path) !== path || !lstatSync(path).isFile()) throw new TypeError("Invalid database path");
  return new Database(path, { readonly: true, create: false, strict: true });
};

const inventory = (source: string, state: string, proof: Awaited<ReturnType<typeof verifySnapshot>>) =>
  canonicalJson({ version: 1, source, ...proof, members: members(state) });

type VerifyHistory = (database: Database, root: string) => Promise<void>;

export const backupOrder = async (environment: NodeJS.ProcessEnv, bundle: string, verifyHistory: VerifyHistory) => {
  const source = resolveStateRoot(environment);
  exactPath(bundle, true);
  disjoint(source, bundle);
  const release = claimStoppedSource(source, environment);
  try {
    requireDisjointProjects(source, [source, bundle]);
    using db = readonlyDatabase(source);
    requireV8Schema(db);
    mkdirSync(bundle, { mode: 0o700 });
    const state = join(bundle, "state");
    mkdirSync(state, { mode: 0o700 });
    db.query("VACUUM INTO ?1").run(statePaths(state).database);
    chmodSync(statePaths(state).database, 0o600);
    members(source, state, excluded);
    using snapshot = readonlyDatabase(state);
    const proof = await verifySnapshot(snapshot, state, source);
    await verifyHistory(snapshot, state);
    requireInstallerStateRootCustody(source);
    const text = inventory(source, state, proof);
    const path = join(bundle, "inventory.json");
    writeFileSync(path, text, { mode: 0o400, flag: "wx" });
    if (readFileSync(path, "utf8") !== text) throw new TypeError("Inventory readback failed");
  } finally {
    release();
  }
};

export const restoreOrder = async (
  environment: NodeJS.ProcessEnv,
  bundle: string,
  target: string,
  verifyHistory: VerifyHistory,
) => {
  exactPath(bundle);
  exactPath(target, true);
  disjoint(bundle, target);
  const state = join(bundle, "state");
  const path = join(bundle, "inventory.json");
  if (
    lstatSync(bundle).mode & 0o077 ||
    !lstatSync(path).isFile() ||
    readdirSync(bundle).sort().join() !== "inventory.json,state"
  )
    throw new TypeError("Incomplete or unsafe backup");
  exactPath(state);
  const text = readFileSync(path, "utf8");
  const { source } = z.object({ source: AbsoluteDirectoryPathSchema }).parse(JSON.parse(text));
  disjoint(source, target);
  disjoint(source, bundle);
  const entries = members(state);
  if (entries.some((e) => ["order.lock", "invocation-custody.json"].includes(e.path)))
    throw new TypeError("Invalid custody material");
  using db = readonlyDatabase(state);
  const proof = await verifySnapshot(db, state);
  if (inventory(source, state, proof) !== text) throw new TypeError("Incomplete or altered backup inventory");
  requireDisjointProjects(state, [source, bundle, target]);
  if (resolve(source) !== source || source === "/") throw new TypeError("Invalid original state root");
  const release = lstatSync(source, { throwIfNoEntry: false }) ? claimStoppedSource(source, environment) : undefined;
  if (!release) stoppedService(environment);
  try {
    await verifyHistory(db, state);
    mkdirSync(target, { mode: 0o700 });
    claimStateRootCustody(target);
    let verifiedRoot = false;
    try {
      members(state, target);
      using restored = readonlyDatabase(target);
      const verified = await verifySnapshot(restored, target);
      await verifyHistory(restored, target);
      const copied = members(target, undefined, new Set(["order.lock", "invocation-custody.json"]));
      if (canonicalJson({ version: 1, source, ...verified, members: copied }) !== text)
        throw new TypeError("Restore readback failed");
      requireInstallerStateRootCustody(target);
      verifiedRoot = true;
    } finally {
      // A failed copy must stay unmarked: ordinary daemon custody refuses a populated, unmarked root.
      releaseInstallerStateRootCustody(target, !verifiedRoot);
    }
  } finally {
    release?.();
  }
};
