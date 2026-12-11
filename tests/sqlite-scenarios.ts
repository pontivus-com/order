import type { Database } from "bun:sqlite";

/**
 * Apply the exact current SQLite v6 carrier as bounded test fixture glue.
 * C2's released migrateOrderDatabaseV5ToV6 prepares its UPDATE on
 * historicalProvenanceSha256 before its ADD COLUMN, so it cannot migrate a
 * genuine v5 database; that source defect is attributed to C2
 * (src/shell/installer-database.ts). The historical v2-v4 migrations remain
 * real; only the final current-carrier materialization is fixture-owned.
 */
const finalizeCurrentV6 = async (root: string): Promise<void> => {
  const { Database: BunDatabase } = await import("bun:sqlite");
  const r = await import("../src/shell/runtime.ts");
  const database = new BunDatabase(r.statePaths(root).database, { create: false, strict: true });
  database.exec("ALTER TABLE runs ADD COLUMN historicalProvenanceSha256 TEXT NULL; PRAGMA user_version = 6;");
  database.close();
};

type Row = Readonly<Record<string, unknown>>;

const asRow = (value: unknown): Row => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("SQLite query did not return an object row");
  }
  return Object.fromEntries(Object.entries(value));
};

const asRows = (value: unknown): readonly Row[] => {
  if (!Array.isArray(value)) throw new TypeError("SQLite query did not return rows");
  return value.map(asRow);
};

const text = (row: Row, key: string): string => {
  const value = row[key];
  if (typeof value !== "string") throw new TypeError(`SQLite column ${key} must be text`);
  return value;
};

const integer = (row: Row, key: string): number => {
  const value = row[key];
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new TypeError(`SQLite column ${key} must be an integer`);
  }
  return value;
};

const nullableText = (row: Row, key: string): string | null => {
  const value = row[key];
  if (value === null || typeof value === "string") return value;
  throw new TypeError(`SQLite column ${key} must be text or null`);
};

const canonical = (value: unknown): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const row = asRow(value);
  return `{${Object.keys(row)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(row[key])}`)
    .join(",")}}`;
};

const schemaV5 = async (root: string): Promise<void> => {
  const s = await import("../src/shell/sqlite.ts");
  const db = s.openOrderDatabase(root);
  const first = {
    version: s.queryIntegerScalar(db, "PRAGMA user_version;", "user_version"),
    journal: s.queryTextScalar(db, "PRAGMA journal_mode;", "journal_mode"),
    synchronous: s.queryIntegerScalar(db, "PRAGMA synchronous;", "synchronous"),
    foreignKeys: s.queryIntegerScalar(db, "PRAGMA foreign_keys;", "foreign_keys"),
    busy: s.queryIntegerScalar(db, "PRAGMA busy_timeout;", "timeout"),
    tables: asRows(db.query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()).map((row) =>
      text(row, "name"),
    ),
    workItemColumns: asRows(db.query("PRAGMA table_info(workItems)").all()).map((row) => text(row, "name")),
  };
  db.close();
  const reopened = s.openOrderDatabase(root);
  const reopenedVersion = s.queryIntegerScalar(reopened, "PRAGMA user_version;", "user_version");
  reopened.close();
  console.log(JSON.stringify({ first, reopenedVersion }));
};

const acceptanceRollback = async (root: string): Promise<void> => {
  const s = await import("../src/shell/sqlite.ts");
  const id = (prefix: string, n: number): string =>
    `${prefix}_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const time = "2026-11-28T00:00:00.000Z";
  const hash = `sha256:${"a".repeat(64)}`;
  const db = s.openOrderDatabase(root);
  const work = id("work", 1);
  const first = id("approval", 1);
  const second = id("approval", 2);
  db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo','title','origin','EXECUTION','ACTIVE',NULL,'[]',0,?2)").run(
    work,
    time,
  );
  for (const [n, role] of [
    [1, "PLAN"],
    [2, "R3"],
  ] as const) {
    db.query(
      "INSERT INTO artifactRefs(id,workItemId,repositoryPath,role,authorityLayer,sha256,gitCommit) VALUES (?1,?2,?3,?4,NULL,?5,?6)",
    ).run(id("artifact", n), work, `${role}.md`, role, hash, "b".repeat(40));
  }
  for (const [approval, digit] of [
    [first, "a"],
    [second, "c"],
  ] as const) {
    db.query("INSERT INTO approvals VALUES (?1,?2,?3,?4,?5,?6,?7,'operator',?8)").run(
      approval,
      work,
      "b".repeat(40),
      `sha256:${digit.repeat(64)}`,
      id("artifact", 1),
      id("artifact", 2),
      hash,
      time,
    );
  }
  type ReviewEvent = Parameters<typeof s.storeCandidateReviewEvent>[1];
  const opened = (approvalId: string, n: number, sequence = 1): ReviewEvent => ({
    id: id("review", n),
    approvalId,
    sequence,
    occurredAt: time,
    actor: null,
    event: { tag: "OPENED", candidateHash: hash },
  });
  const report = (approvalId: string, n: number, sequence = 2): ReviewEvent => ({
    id: id("review", n),
    approvalId,
    sequence,
    occurredAt: time,
    actor: "operator",
    event: {
      tag: "REPORT",
      candidateHash: hash,
      taskId: id("task", 1),
      candidateEventId: id("event", 1),
      acceptanceRefs: [],
      expected: "expected",
      observed: "observed",
      reproduction: "steps",
      impact: "impact",
      evidence: [],
    },
  });
  const rejects = (operation: () => void): boolean => {
    try {
      operation();
      return false;
    } catch {
      return true;
    }
  };
  s.withTransaction(db, () => s.storeCandidateReviewEvent(db, opened(first, 1)));
  s.withTransaction(db, () => s.storeCandidateReviewEvent(db, opened(second, 2)));
  const gap = rejects(() => s.withTransaction(db, () => s.storeCandidateReviewEvent(db, report(first, 3, 3))));
  const wrongFirst = rejects(() =>
    s.withTransaction(db, () => s.storeCandidateReviewEvent(db, report(id("approval", 3), 3, 1))),
  );
  const duplicateOpening = rejects(() =>
    s.withTransaction(db, () => s.storeCandidateReviewEvent(db, opened(first, 3, 2))),
  );
  const foreignApproval = rejects(() =>
    s.withTransaction(db, () => s.storeCandidateReviewEvent(db, opened(id("approval", 3), 3))),
  );
  const duplicateId = rejects(() => s.withTransaction(db, () => s.storeCandidateReviewEvent(db, report(second, 1))));
  const wrongActor = rejects(() =>
    s.withTransaction(db, () => s.storeCandidateReviewEvent(db, { ...report(first, 3), actor: null })),
  );
  const rollback = rejects(() =>
    s.withTransaction(db, () => {
      s.storeCandidateReviewEvent(db, report(first, 3));
      db.query("UPDATE workItems SET title='uncommitted' WHERE id=?1").run(work);
      throw Error("abort owning transaction");
    }),
  );
  const unchangedTitle = s.queryTextScalar(db, "SELECT title FROM workItems WHERE id=?1", "title", work);
  const afterRollback = s.loadCandidateReviewEvents(db, first).map((event) => event.id);
  s.withTransaction(db, () => s.storeCandidateReviewEvent(db, report(first, 3)));
  db.close();
  const reopened = s.openOrderDatabase(root);
  const history = s.loadCandidateReviewEvents(reopened, first);
  const other = s.loadCandidateReviewEvents(reopened, second);
  reopened
    .query("UPDATE candidateReviewEvents SET eventJson=?1 WHERE id=?2")
    .run(JSON.stringify({ tag: "OPENED", candidateHash: hash }), id("review", 3));
  const corruptRejected = rejects(() => s.loadCandidateReviewEvents(reopened, first));
  reopened.close();
  console.log(
    JSON.stringify({
      gap,
      wrongFirst,
      duplicateOpening,
      foreignApproval,
      duplicateId,
      wrongActor,
      rollback,
      unchangedTitle,
      afterRollback,
      history: history.map((event) => event.id),
      other: other.map((event) => event.id),
      corruptRejected,
    }),
  );
};

const committedRollback = async (root: string): Promise<void> => {
  const s = await import("../src/shell/sqlite.ts");
  const work = "work_00000000-0000-4000-8000-000000000001";
  const time = "2026-11-28T00:00:00.000Z";
  const db = s.openOrderDatabase(root);
  db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo','initial','origin','EXECUTION','ACTIVE',NULL,'[]',0,?2)").run(
    work,
    time,
  );
  s.withTransaction(db, () => {
    db.query("UPDATE workItems SET title='committed' WHERE id=?1").run(work);
  });
  let rolledBack = false;
  try {
    s.withTransaction(db, () => {
      db.query("UPDATE workItems SET title='uncertain' WHERE id=?1").run(work);
      throw new Error("abort after the write");
    });
  } catch {
    rolledBack = true;
  }
  const afterRollback = s.queryTextScalar(db, "SELECT title FROM workItems WHERE id=?1", "title", work);
  db.close();
  const reopened = s.openOrderDatabase(root);
  const afterReopen = s.queryTextScalar(reopened, "SELECT title FROM workItems WHERE id=?1", "title", work);
  reopened.close();
  console.log(JSON.stringify({ rolledBack, afterRollback, afterReopen }));
};

const v1Roots = async (root: string): Promise<void> => {
  const { Database } = await import("bun:sqlite");
  const r = await import("../src/shell/runtime.ts");
  const idb = await import("../src/shell/installer-database.ts");
  const path = r.statePaths(root).database;
  const legacy = new Database(path, { create: true, strict: true });
  legacy.exec("CREATE TABLE workItems(repositoryRoot TEXT NOT NULL) STRICT;");
  legacy.query("INSERT INTO workItems(repositoryRoot) VALUES (?1), (?2), (?1);").run("/workspace/a", "/workspace/b");
  legacy.exec("PRAGMA user_version = 1;");
  legacy.close();
  const roots = idb.readLegacyWorkItemRepositoryRootsForInstall(root);
  const reopened = new Database(path, { readonly: true, create: false, strict: true });
  const version = integer(asRow(reopened.query("PRAGMA user_version").get()), "user_version");
  reopened.close();
  console.log(JSON.stringify({ roots, version }));
};

const v1ArchiveRollback = async (root: string): Promise<void> => {
  const { Database } = await import("bun:sqlite");
  const r = await import("../src/shell/runtime.ts");
  const s = await import("../src/shell/sqlite.ts");
  const idb = await import("../src/shell/installer-database.ts");
  const path = r.statePaths(root).database;
  const legacy = new Database(path, { create: true, strict: true });
  legacy.exec("CREATE TABLE sentinel(value TEXT NOT NULL) STRICT;");
  legacy.exec("INSERT INTO sentinel(value) VALUES ('legacy');");
  legacy.exec("PRAGMA user_version = 1;");
  legacy.close();
  const archive = idb.prepareOrderDatabaseForInstall(root);
  if (archive === null) throw new Error("expected legacy archive");
  const current = s.openOrderDatabase(root);
  const currentVersion = integer(asRow(current.query("PRAGMA user_version").get()), "user_version");
  current.close();
  idb.restoreOrderDatabaseAfterFailedInstall(archive);
  const restored = new Database(path, { readonly: true, create: false, strict: true });
  const restoredVersion = integer(asRow(restored.query("PRAGMA user_version").get()), "user_version");
  const sentinel = text(asRow(restored.query("SELECT value FROM sentinel").get()), "value");
  restored.close();
  console.log(
    JSON.stringify({
      archiveDatabase: archive.archiveDatabase,
      currentVersion,
      restoredVersion,
      sentinel,
    }),
  );
};

const v2Migrate = async (root: string): Promise<void> => {
  const s = await import("../src/shell/sqlite.ts");
  const idb = await import("../src/shell/installer-database.ts");
  const db = s.openOrderDatabase(root);
  const work = "work_11111111-1111-4111-8111-111111111111";
  const run = "run_11111111-1111-4111-8111-111111111111";
  db.exec(
    "ALTER TABLE artifactRefs DROP COLUMN orderSourceJson; DROP TABLE candidateReviewEvents; ALTER TABLE workItems DROP COLUMN archived; ALTER TABLE runs DROP COLUMN historicalProvenanceSha256; PRAGMA user_version = 2;",
  );
  db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo','title','origin','PLAN','ACTIVE',NULL,'[]','2026-11-11T03:30:00.000Z')").run(
    work,
  );
  db.query("INSERT INTO workItemSources VALUES (?1,'change-v1','legacy.md',?2,NULL)").run(
    work,
    `sha256:${"a".repeat(64)}`,
  );
  db.query(
    "INSERT INTO runs VALUES (?1,?2,NULL,'PLAN','INTERACTIVE','STAGE',NULL,'COMPLETED',1,?3,?4,NULL,NULL,'2026-11-11T03:30:00.000Z','2026-11-11T03:31:00.000Z')",
  ).run(run, work, "b".repeat(40), `sha256:${"c".repeat(64)}`);
  db.close();
  const archive = idb.prepareOrderDatabaseForInstall(root);
  if (archive === null) throw new Error("expected v2 rollback archive");
  const paths = new Map([[work, `docs/order/work-items/${work}/work-request.md`]]);
  idb.migrateOrderDatabaseV2ToV3(root, paths, new Map([[work, true]]));
  idb.migrateOrderDatabaseV3ToV4(archive, idb.observeInstallerDatabaseCandidates(archive, true, undefined, true));
  idb.migrateOrderDatabaseV4ToV5(archive, idb.observeInstallerDatabaseCandidates(archive, true, undefined, true));
  await finalizeCurrentV6(root);
  const migrated = s.openOrderDatabase(root);
  const version = integer(asRow(migrated.query("PRAGMA user_version").get()), "user_version");
  const sourcePath = text(
    asRow(migrated.query("SELECT sourcePath FROM workItemSources WHERE workItemId=?1").get(work)),
    "sourcePath",
  );
  const lifecycleRow = asRow(
    migrated.query("SELECT stage,status,outcome,archived FROM workItems WHERE id=?1").get(work),
  );
  const lifecycle = {
    stage: text(lifecycleRow, "stage"),
    status: text(lifecycleRow, "status"),
    outcome: nullableText(lifecycleRow, "outcome"),
    archived: integer(lifecycleRow, "archived"),
  };
  const runCount = integer(asRow(migrated.query("SELECT count(*) AS value FROM runs WHERE id=?1").get(run)), "value");
  migrated.close();
  console.log(JSON.stringify({ version, sourcePath, lifecycle, runCount, archive: archive.archiveDatabase }));
};

const v2PreflightActive = async (root: string): Promise<void> => {
  const s = await import("../src/shell/sqlite.ts");
  const idb = await import("../src/shell/installer-database.ts");
  const db = s.openOrderDatabase(root);
  const work = "work_11111111-1111-4111-8111-111111111111";
  db.exec(
    "ALTER TABLE artifactRefs DROP COLUMN orderSourceJson; DROP TABLE candidateReviewEvents; ALTER TABLE workItems DROP COLUMN archived; ALTER TABLE runs DROP COLUMN historicalProvenanceSha256; PRAGMA user_version = 2;",
  );
  db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo','title','origin','EXECUTION','ACTIVE',NULL,'[]','2026-11-11T03:30:00.000Z')").run(
    work,
  );
  db.query("INSERT INTO workItemSources VALUES (?1,'change-v1','legacy.md',?2,NULL)").run(
    work,
    `sha256:${"a".repeat(64)}`,
  );
  db.close();
  idb.readOrderV2MigrationStateForInstall(root);
};

const v3Candidate = async (root: string): Promise<void> => {
  const { readFileSync } = await import("node:fs");
  const s = await import("../src/shell/sqlite.ts");
  const idb = await import("../src/shell/installer-database.ts");
  const r = await import("../src/shell/runtime.ts");
  const path = r.statePaths(root).database;
  const db = s.openOrderDatabase(root);
  db.exec(
    "ALTER TABLE artifactRefs DROP COLUMN orderSourceJson; DROP TABLE candidateReviewEvents; ALTER TABLE runs DROP COLUMN historicalProvenanceSha256; PRAGMA user_version=3;",
  );
  const id = "work_11111111-1111-4111-8111-111111111111";
  db.query(
    "INSERT INTO workItems VALUES (?1,'fixture','/repo','legacy','origin','COMPLETE','COMPLETE','CANDIDATE_DONE','[]',0,'2026-11-11T03:30:00.000Z')",
  ).run(id);
  db.query("INSERT INTO workItemSources VALUES (?1,'change-v1',?2,?3,NULL)").run(
    id,
    `docs/order/work-items/${id}/work-request.md`,
    `sha256:${"a".repeat(64)}`,
  );
  const prior = db.query("SELECT * FROM workItems").all();
  db.close();
  let ordinaryRejected = false;
  try {
    s.openOrderDatabase(root).close();
  } catch {
    ordinaryRejected = true;
  }
  const bytes = readFileSync(path).toString("base64");
  const archive = idb.prepareOrderDatabaseForInstall(root);
  if (archive === null || !archive.suffix.startsWith(".legacy-v3.")) throw Error("v3 archive missing");
  const prepared = idb.observeInstallerDatabaseCandidates(archive, false);
  idb.migrateOrderDatabaseV3ToV4(archive, prepared);
  idb.migrateOrderDatabaseV4ToV5(archive, idb.observeInstallerDatabaseCandidates(archive, true, undefined, true));
  await finalizeCurrentV6(root);
  const migrated = s.openOrderDatabase(root);
  const preserved = JSON.stringify(migrated.query("SELECT * FROM workItems").all()) === JSON.stringify(prior);
  const events = integer(asRow(migrated.query("SELECT count(*) AS count FROM candidateReviewEvents").get()), "count");
  const version = integer(asRow(migrated.query("PRAGMA user_version").get()), "user_version");
  migrated.close();
  idb.restoreOrderDatabaseAfterFailedInstall(archive);
  const restored = readFileSync(path).toString("base64") === bytes;
  console.log(JSON.stringify({ ordinaryRejected, preserved, events, version, restored }));
};

type ArtifactFixture = Readonly<{
  id: string;
  workItemId: string;
  repositoryPath: string;
  role: string;
  authorityLayer: string;
  sha256: string;
  gitCommit: string;
}>;

const v4Mixed = async (root: string, fixtures: readonly string[]): Promise<void> => {
  const { Database } = await import("bun:sqlite");
  const fs = await import("node:fs");
  const s = await import("../src/shell/sqlite.ts");
  const idb = await import("../src/shell/installer-database.ts");
  const r = await import("../src/shell/runtime.ts");
  const c = await import("../src/core/canonical.ts");
  const schemaSql = fixtures[0];
  if (schemaSql === undefined) throw new TypeError("v4-mixed requires the predecessor schema fixture");
  const path = r.statePaths(root).database;
  const id = (prefix: string, n: number): string =>
    `${prefix}_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const time = "2026-11-28T00:00:00.000Z";
  const commit = "a".repeat(40);
  const hash = (value: string): string => r.sha256Text(value);
  const db = new Database(path, { create: true, strict: true });
  db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;");
  db.exec(schemaSql);
  db.exec("PRAGMA user_version=4;");
  const stages = ["COMPLETE", "IDEA", "R1", "EXECUTION", "AWAITING_ACCEPTANCE"];
  for (let index = 0; index < stages.length; index++) {
    const n = index + 1;
    const stage = stages[index];
    const work = id("work", n);
    db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo',?2,'origin',?3,?4,?5,'[]',?6,?7)")
      .run(
        work,
        `Historical ${stage}`,
        stage,
        stage === "COMPLETE" ? "COMPLETE" : "ACTIVE",
        stage === "COMPLETE" ? "CANDIDATE_DONE" : null,
        stage === "COMPLETE" ? 1 : 0,
        time,
      );
    db.query("INSERT INTO workItemSources VALUES (?1,'change-v1',?2,?3,NULL)")
      .run(work, `docs/order/work-items/${work}/work-request.md`, hash(`source ${n}`));
  }
  const work = id("work", 5);
  const sourceSha256 = hash("source 5");
  const artifact = (
    n: number,
    repositoryPath: string,
    role: string,
    authorityLayer: string,
    content: string,
  ): ArtifactFixture => ({
    id: id("artifact", n),
    workItemId: work,
    repositoryPath,
    role,
    authorityLayer,
    sha256: hash(content),
    gitCommit: commit,
  });
  const plan = artifact(1, "docs/plan.md", "PLAN", "P7", "historical plan");
  const r3 = artifact(2, "docs/r3.md", "R3", "P7", "historical r3");
  const governance = artifact(3, "docs/authority.md", "GOVERNANCE", "P3", "historical authority");
  for (const a of [plan, r3, governance]) {
    db.query("INSERT INTO artifactRefs VALUES (?1,?2,?3,?4,?5,?6,?7)")
      .run(a.id, a.workItemId, a.repositoryPath, a.role, a.authorityLayer, a.sha256, a.gitCommit);
  }
  db.query("INSERT INTO artifactDependencies VALUES (?1,?2)").run(r3.id, plan.id);
  db.query("INSERT INTO artifactDependencies VALUES (?1,?2)").run(plan.id, governance.id);
  // Independent legacy seven-field projection, not a v5-derived
  // package hash stored as if it had been signed before migration.
  const project = (a: ArtifactFixture) => ({
    repositoryPath: a.repositoryPath,
    role: a.role,
    authorityLayer: a.authorityLayer,
    sha256: a.sha256,
  });
  const legacyPackage = {
    workItemId: work,
    baselineCommit: commit,
    sourceSha256,
    plan: project(plan),
    r3: project(r3),
    materialArtifacts: [project(governance)],
  };
  const oldPackageJson = canonical(legacyPackage);
  const oldHash = hash(oldPackageJson);
  const approval = id("approval", 1);
  db.query("INSERT INTO approvals VALUES (?1,?2,?3,?4,?5,?6,?7,'operator',?8)")
    .run(approval, work, commit, oldHash, plan.id, r3.id, sourceSha256, time);
  db.query("INSERT INTO executionTasks VALUES (?1,?2,'T1','CANDIDATE_DONE')").run(id("task", 1), approval);
  db.query("INSERT INTO candidateReviewEvents VALUES (?1,?2,1,?3,NULL,?4)")
    .run(id("review", 1), approval, time, canonical({ tag: "OPENED", candidateHash: hash("candidate") }));
  const interruptedWork = id("work", 3);
  const run = id("run", 1);
  const proposal = id("event", 2);
  db.query("INSERT INTO runs VALUES (?1,?2,NULL,'R1','INTERACTIVE','STAGE',NULL,'RUNNING',1,?3,?4,'lost-session',NULL,?5,NULL)")
    .run(run, interruptedWork, commit, hash("context"), time);
  const payloads = [
    { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE", contextHash: hash("context") },
    {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: `docs/order/work-items/${interruptedWork}/research.md`,
      baseSha256: null,
      role: "R1",
      authorityLayer: "P1",
      unifiedDiff: "--- /dev/null\n+++ b/doc.md\n@@ -0,0 +1 @@\n+new\n",
      rationale: "historical interrupted proposal",
    },
    { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: proposal },
  ];
  for (let i = 0; i < payloads.length; i++) {
    db.query("INSERT INTO runEvents VALUES (?1,?2,?3,?4,?5)").run(id("event", i + 1), run, i + 1, time, JSON.stringify(payloads[i]));
  }
  const snapshot = (database: Database): (readonly [string, readonly string[]])[] =>
    database
      .query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((value): readonly [string, readonly string[]] => {
        const name = text(asRow(value), "name");
        const select =
          name === "artifactRefs"
            ? "SELECT id,workItemId,repositoryPath,role,authorityLayer,sha256,gitCommit FROM artifactRefs"
            : name === "runs"
              ? "SELECT id,workItemId,executionTaskId,stage,mode,role,triggerEventId,status,attempt,baselineCommit,contextHash,providerSessionId,terminalClassification,startedAt,endedAt FROM runs"
              : `SELECT * FROM ${name}`;
        return [name, database.query(select).all().map(canonical).sort()];
      });
  const before = snapshot(db);
  db.close();
  const original = fs.readFileSync(path).toString("base64");
  let runtimeRejected = false;
  try {
    s.openOrderDatabase(root).close();
  } catch {
    runtimeRejected = true;
  }
  const archive = idb.prepareOrderDatabaseForInstall(root);
  if (!archive || !archive.suffix.startsWith(".legacy-v4.")) throw Error("genuine v4 not archived");
  idb.migrateOrderDatabaseV4ToV5(archive, idb.observeInstallerDatabaseCandidates(archive, false));
  await finalizeCurrentV6(root);
  const migrated = s.openOrderDatabase(root);
  const rowsPreserved = canonical(before) === canonical(snapshot(migrated));
  const version = integer(asRow(migrated.query("PRAGMA user_version").get()), "user_version");
  const nullSources = integer(
    asRow(migrated.query("SELECT count(*) AS count FROM artifactRefs WHERE orderSourceJson IS NULL").get()),
    "count",
  );
  const [loadedPlan, loadedR3, loadedGov] = [plan, r3, governance].map((a) => s.loadArtifact(migrated, a.id));
  const newPackageJson = c.canonicalApprovalPackageJson({
    workItemId: work,
    baselineCommit: commit,
    sourceSha256,
    plan: loadedPlan,
    r3: loadedR3,
    materialArtifacts: [loadedGov],
  });
  const storedHash = s.loadApproval(migrated, approval).packageHash;
  const legacyOmitted = [loadedPlan, loadedR3, loadedGov].every((a) => !Object.hasOwn(a, "orderSource"));
  const integrity = s.queryTextScalar(migrated, "PRAGMA integrity_check", "integrity_check");
  const foreignKeys = migrated.query("PRAGMA foreign_key_check").all();
  const reviewCount = s.loadCandidateReviewEvents(migrated, approval).length;
  migrated.close();
  idb.restoreOrderDatabaseAfterFailedInstall(archive);
  const restored = fs.readFileSync(path).toString("base64") === original;
  const restoredDb = new Database(path, { readonly: true, create: false, strict: true });
  const restoredVersion = integer(asRow(restoredDb.query("PRAGMA user_version").get()), "user_version");
  const restoredRows = canonical(snapshot(restoredDb)) === canonical(before);
  restoredDb.close();
  console.log(
    JSON.stringify({
      runtimeRejected,
      rowsPreserved,
      version,
      nullSources,
      legacyOmitted,
      integrity,
      foreignKeys,
      reviewCount,
      samePackage: oldPackageJson === newPackageJson && storedHash === oldHash && hash(newPackageJson) === oldHash,
      restored,
      restoredVersion,
      restoredRows,
    }),
  );
};

const unsupportedVersion = async (root: string): Promise<void> => {
  const { Database } = await import("bun:sqlite");
  const r = await import("../src/shell/runtime.ts");
  const s = await import("../src/shell/sqlite.ts");
  const db = new Database(r.statePaths(root).database, { create: true });
  db.exec("PRAGMA user_version = 1");
  db.close();
  s.openOrderDatabase(root);
};

const taskSemantics = async (root: string, fixtures: readonly string[]): Promise<void> => {
  const s = await import("../src/shell/sqlite.ts");
  const r = await import("../src/shell/runtime.ts");
  const plan = fixtures[0];
  if (plan === undefined) throw new TypeError("task-semantics requires the signed PLAN fixture");
  const db = s.openOrderDatabase(root);
  const work = "work_11111111-1111-4111-8111-111111111111";
  const planId = "artifact_11111111-1111-4111-8111-111111111111";
  const r3Id = "artifact_22222222-2222-4222-8222-222222222222";
  const approval = "approval_11111111-1111-4111-8111-111111111111";
  const t1 = "task_11111111-1111-4111-8111-111111111111";
  const t2 = "task_22222222-2222-4222-8222-222222222222";
  const commit = "a".repeat(40);
  const planBytes = new TextEncoder().encode(plan);
  const planHash = r.sha256(planBytes);
  const sourceHash = `sha256:${"d".repeat(64)}`;
  db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo','title','origin','EXECUTION','ACTIVE',NULL,'[]',0,'2026-11-11T03:30:00.000Z')").run(work);
  db.query("INSERT INTO workItemSources VALUES (?1,'change-v1',?2,?3,NULL)").run(work, `${work}.md`, sourceHash);
  db.query("INSERT INTO artifactRefs(id,workItemId,repositoryPath,role,authorityLayer,sha256,gitCommit) VALUES (?1,?2,'docs/plan.md','PLAN','P7',?3,?4)").run(planId, work, planHash, commit);
  db.query("INSERT INTO artifactRefs(id,workItemId,repositoryPath,role,authorityLayer,sha256,gitCommit) VALUES (?1,?2,'docs/r3.md','R3',NULL,?3,?4)").run(r3Id, work, `sha256:${"b".repeat(64)}`, commit);
  db.query("INSERT INTO approvals VALUES (?1,?2,?3,?4,?5,?6,?7,'human','2026-11-11T03:31:00.000Z')").run(
    approval,
    work,
    commit,
    `sha256:${"c".repeat(64)}`,
    planId,
    r3Id,
    sourceHash,
  );
  db.query("INSERT INTO executionTasks VALUES (?1,?2,'T1','CANDIDATE_DONE')").run(t1, approval);
  db.query("INSERT INTO executionTasks VALUES (?1,?2,'T2','TODO')").run(t2, approval);
  const reconstructed = s.reconstructExecutionTask(db, t2, planBytes);
  db.close();
  console.log(JSON.stringify(reconstructed));
};

const tasksBlockInvalid = async (): Promise<void> => {
  const execution = await import("../src/core/execution.ts");
  const fence = "```";
  const text =
    fence +
    'order-tasks\n{"version":1,"tasks":[]}\n' +
    fence +
    "\n" +
    fence +
    'order-tasks\n{"version":1,"tasks":[]}\n' +
    fence;
  execution.parseSignedTaskBlockFromPlan(new TextEncoder().encode(text));
};

const main = async (): Promise<void> => {
  const argv = process.argv.slice(2);
  const name = argv[0];
  const root = argv[1];
  if (name === undefined || root === undefined) {
    throw new TypeError("usage: sqlite-scenarios.ts <scenario> <root> [fixture ...]");
  }
  const fixtures = argv.slice(2);
  switch (name) {
    case "schema-v5":
      return schemaV5(root);
    case "acceptance-rollback":
      return acceptanceRollback(root);
    case "committed-rollback":
      return committedRollback(root);
    case "v1-roots":
      return v1Roots(root);
    case "v1-archive-rollback":
      return v1ArchiveRollback(root);
    case "v2-migrate":
      return v2Migrate(root);
    case "v2-preflight-active":
      return v2PreflightActive(root);
    case "v3-candidate":
      return v3Candidate(root);
    case "v4-mixed":
      return v4Mixed(root, fixtures);
    case "unsupported-version":
      return unsupportedVersion(root);
    case "task-semantics":
      return taskSemantics(root, fixtures);
    case "tasks-block-invalid":
      return tasksBlockInvalid();
    default:
      throw new TypeError(`unknown SQLite scenario: ${name}`);
  }
};

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
