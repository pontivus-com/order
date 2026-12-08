import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const temporary: string[] = [];
const tempDir = (): string => {
  const path = mkdtempSync(join(tmpdir(), "order-sqlite-"));
  temporary.push(path);
  return path;
};
afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true });
});

const bun = (code: string, allowFailure = false) => {
  const result = spawnSync("bun", ["--eval", code], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env },
  });
  if (!allowFailure && result.status !== 0) {
    throw new Error(result.stderr);
  }
  return result;
};

// Actual predecessor v4 DDL, captured from 7c686470756d35a52ea5f13ffaeaef872f63b231:src/shell/sqlite.ts.
 // Test-only frozen fixture: never manufacture a v4 migration input by
 // relabeling a v5 DB. Current production schema stays owned by sqlite.ts.
const predecessorV4Schema = "\nCREATE TABLE workItems (\n  id TEXT PRIMARY KEY,\n  projectId TEXT NOT NULL,\n  repositoryRoot TEXT NOT NULL,\n  title TEXT NOT NULL,\n  origin TEXT NOT NULL,\n  stage TEXT NOT NULL,\n  status TEXT NOT NULL,\n  outcome TEXT,\n  concernIdsJson TEXT NOT NULL CHECK (json_valid(concernIdsJson)),\n  archived INTEGER NOT NULL CHECK (archived IN (0, 1)),\n  createdAt TEXT NOT NULL\n) STRICT;\n\nCREATE TABLE artifactRefs (\n  id TEXT PRIMARY KEY,\n  workItemId TEXT NOT NULL REFERENCES workItems(id),\n  repositoryPath TEXT NOT NULL,\n  role TEXT NOT NULL,\n  authorityLayer TEXT,\n  sha256 TEXT NOT NULL,\n  gitCommit TEXT\n) STRICT;\n\nCREATE INDEX artifactRefs_workItemId ON artifactRefs(workItemId);\n\nCREATE TABLE artifactDependencies (\n  artifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),\n  dependsOnArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),\n  PRIMARY KEY (artifactRefId, dependsOnArtifactRefId),\n  CHECK (artifactRefId <> dependsOnArtifactRefId)\n) STRICT;\n\nCREATE TABLE approvals (\n  id TEXT PRIMARY KEY,\n  workItemId TEXT NOT NULL REFERENCES workItems(id),\n  baselineCommit TEXT NOT NULL,\n  packageHash TEXT NOT NULL,\n  planArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),\n  r3ArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),\n  sourceSha256 TEXT NOT NULL,\n  approvedBy TEXT NOT NULL,\n  approvedAt TEXT NOT NULL\n) STRICT;\n\nCREATE UNIQUE INDEX approvals_packageHash ON approvals(packageHash);\n\nCREATE TABLE workItemSources (\n  workItemId TEXT PRIMARY KEY REFERENCES workItems(id),\n  schemaId TEXT NOT NULL,\n  sourcePath TEXT NOT NULL,\n  sourceSha256 TEXT NOT NULL,\n  derivedFromWorkItemId TEXT\n) STRICT;\n\nCREATE TABLE executionTasks (\n  id TEXT PRIMARY KEY,\n  approvalId TEXT NOT NULL REFERENCES approvals(id),\n  planTaskId TEXT NOT NULL,\n  state TEXT NOT NULL,\n  UNIQUE (approvalId, planTaskId)\n) STRICT;\n\nCREATE INDEX executionTasks_state ON executionTasks(state);\n\nCREATE TABLE runs (\n  id TEXT PRIMARY KEY,\n  workItemId TEXT NOT NULL REFERENCES workItems(id),\n  executionTaskId TEXT REFERENCES executionTasks(id),\n  stage TEXT NOT NULL,\n  mode TEXT NOT NULL,\n  role TEXT NOT NULL,\n  triggerEventId TEXT REFERENCES runEvents(id),\n  status TEXT NOT NULL,\n  attempt INTEGER NOT NULL CHECK (attempt >= 1),\n  baselineCommit TEXT NOT NULL,\n  contextHash TEXT NOT NULL,\n  providerSessionId TEXT,\n  terminalClassification TEXT,\n  startedAt TEXT NOT NULL,\n  endedAt TEXT\n) STRICT;\n\nCREATE INDEX runs_workItemId ON runs(workItemId);\nCREATE INDEX runs_executionTaskId ON runs(executionTaskId);\n\nCREATE TABLE runEvents (\n  id TEXT PRIMARY KEY,\n  runId TEXT NOT NULL REFERENCES runs(id),\n  sequence INTEGER NOT NULL CHECK (sequence >= 1),\n  occurredAt TEXT NOT NULL,\n  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)),\n  UNIQUE (runId, sequence)\n) STRICT;\n\nCREATE TABLE candidateReviewEvents (\n  id TEXT PRIMARY KEY,\n  approvalId TEXT NOT NULL REFERENCES approvals(id),\n  sequence INTEGER NOT NULL CHECK (sequence >= 1),\n  occurredAt TEXT NOT NULL,\n  actor TEXT CHECK (actor IS NULL OR length(trim(actor)) > 0),\n  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)),\n  UNIQUE (approvalId, sequence)\n) STRICT;\n\n";
describe("SQLite shell", () => {
  it("creates and reopens exact schema version 5 with required effective PRAGMAs", () => {
    const root = tempDir();
    const result = bun(`
      const s = await import("./src/shell/sqlite.ts");
      const idb = await import("./src/shell/installer-database.ts");
      const db = s.openOrderDatabase(${JSON.stringify(root)});
      const first = {
        version: db.query("PRAGMA user_version").get().user_version,
        journal: db.query("PRAGMA journal_mode").get().journal_mode,
        synchronous: db.query("PRAGMA synchronous").get().synchronous,
        foreignKeys: db.query("PRAGMA foreign_keys").get().foreign_keys,
        busy: db.query("PRAGMA busy_timeout").get().timeout,
        tables: db.query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(x => x.name),
        workItemColumns: db.query("PRAGMA table_info(workItems)").all().map(x => x.name),
      };
      db.close();
      const reopened = s.openOrderDatabase(${JSON.stringify(root)});
      const reopenedVersion = reopened.query("PRAGMA user_version").get().user_version;
      reopened.close();
      console.log(JSON.stringify({ first, reopenedVersion }));
    `);
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.first.version).toBe(5);
    expect(String(parsed.first.journal).toLowerCase()).toBe("wal");
    expect(parsed.first.synchronous).toBe(2);
    expect(parsed.first.foreignKeys).toBe(1);
    expect(parsed.first.busy).toBe(5000);
    expect(parsed.first.tables).toEqual([
      "approvals",
      "artifactDependencies",
      "artifactRefs",
      "candidateReviewEvents",
      "executionTasks",
      "runEvents",
      "runs",
      "workItemSources",
      "workItems",
    ]);
    expect(parsed.reopenedVersion).toBe(5);
    expect(parsed.first.workItemColumns).toContain("archived");
  });

  it("persists exact Acceptance events per Approval and rolls back the owning transaction", () => {
    const root = tempDir();
    const result = bun(`
      const s = await import("./src/shell/sqlite.ts");
      const idb = await import("./src/shell/installer-database.ts");
      const root = ${JSON.stringify(root)};
      const id = (prefix, n) => prefix + "_00000000-0000-4000-8000-" + String(n).padStart(12, "0");
      const time = "2026-11-28T00:00:00.000Z";
      const hash = "sha256:" + "a".repeat(64);
      const db = s.openOrderDatabase(root);
      const work = id("work", 1), first = id("approval", 1), second = id("approval", 2);
      db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo','title','origin','EXECUTION','ACTIVE',NULL,'[]',0,?2)").run(work,time);
      for (const [n, role] of [[1, "PLAN"], [2, "R3"]]) {
        db.query("INSERT INTO artifactRefs(id,workItemId,repositoryPath,role,authorityLayer,sha256,gitCommit) VALUES (?1,?2,?3,?4,NULL,?5,?6)").run(id("artifact",n),work,role+".md",role,hash,"b".repeat(40));
      }
      for (const [approval, digit] of [[first,"a"], [second,"c"]]) {
        db.query("INSERT INTO approvals VALUES (?1,?2,?3,?4,?5,?6,?7,'operator',?8)").run(approval,work,"b".repeat(40),"sha256:"+digit.repeat(64),id("artifact",1),id("artifact",2),hash,time);
      }
      const opened = (approvalId,n,sequence=1) => ({id:id("review",n),approvalId,sequence,occurredAt:time,actor:null,event:{tag:"OPENED",candidateHash:hash}});
      const report = (approvalId,n,sequence=2) => ({id:id("review",n),approvalId,sequence,occurredAt:time,actor:"operator",event:{
        tag:"REPORT",candidateHash:hash,taskId:id("task",1),candidateEventId:id("event",1),acceptanceRefs:[],expected:"expected",observed:"observed",reproduction:"steps",impact:"impact",evidence:[]
      }});
      const rejects = (fn) => { try { fn(); return false; } catch { return true; } };
      s.withTransaction(db, () => s.storeCandidateReviewEvent(db, opened(first,1)));
      s.withTransaction(db, () => s.storeCandidateReviewEvent(db, opened(second,2)));
      const gap = rejects(() => s.withTransaction(db, () => s.storeCandidateReviewEvent(db, report(first,3,3))));
      const wrongFirst = rejects(() => s.withTransaction(db, () => s.storeCandidateReviewEvent(db, report(id("approval",3),3,1))));
      const duplicateOpening = rejects(() => s.withTransaction(db, () => s.storeCandidateReviewEvent(db, opened(first,3,2))));
      const foreignApproval = rejects(() => s.withTransaction(db, () => s.storeCandidateReviewEvent(db, opened(id("approval",3),3))));
      const duplicateId = rejects(() => s.withTransaction(db, () => s.storeCandidateReviewEvent(db, report(second,1))));
      const wrongActor = rejects(() => s.withTransaction(db, () => s.storeCandidateReviewEvent(db, {...report(first,3),actor:null})));
      const rollback = rejects(() => s.withTransaction(db, () => {
        s.storeCandidateReviewEvent(db, report(first,3));
        db.query("UPDATE workItems SET title='uncommitted' WHERE id=?1").run(work);
        throw Error("abort owning transaction");
      }));
      const unchangedTitle = db.query("SELECT title FROM workItems WHERE id=?1").get(work).title;
      const afterRollback = s.loadCandidateReviewEvents(db,first).map(e=>e.id);
      s.withTransaction(db, () => s.storeCandidateReviewEvent(db,report(first,3)));
      db.close();
      const reopened = s.openOrderDatabase(root);
      const history = s.loadCandidateReviewEvents(reopened,first);
      const other = s.loadCandidateReviewEvents(reopened,second);
      reopened.query("UPDATE candidateReviewEvents SET eventJson=?1 WHERE id=?2").run(JSON.stringify({tag:"OPENED",candidateHash:hash}),id("review",3));
      const corruptRejected = rejects(() => s.loadCandidateReviewEvents(reopened,first));
      reopened.close();
      console.log(JSON.stringify({gap,wrongFirst,duplicateOpening,foreignApproval,duplicateId,wrongActor,rollback,unchangedTitle,afterRollback,history:history.map(e=>e.id),other:other.map(e=>e.id),corruptRejected}));
    `);
    expect(JSON.parse(result.stdout.trim())).toEqual({
      gap:true, wrongFirst:true, duplicateOpening:true, foreignApproval:true, duplicateId:true, wrongActor:true, rollback:true,
      unchangedTitle:"title", afterRollback:["review_00000000-0000-4000-8000-000000000001"],
      history:["review_00000000-0000-4000-8000-000000000001","review_00000000-0000-4000-8000-000000000003"],
      other:["review_00000000-0000-4000-8000-000000000002"], corruptRejected:true,
    });
  });

  it("keeps committed SQLite state after a real transaction rollback", () => {
    const root = tempDir();
    const result = bun(`
      const s = await import("./src/shell/sqlite.ts");
      const idb = await import("./src/shell/installer-database.ts");
      const root = ${JSON.stringify(root)};
      const work = "work_00000000-0000-4000-8000-000000000001";
      const time = "2026-11-28T00:00:00.000Z";
      const db = s.openOrderDatabase(root);
      db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo','initial','origin','EXECUTION','ACTIVE',NULL,'[]',0,?2)")
        .run(work, time);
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
      const afterRollback = db.query("SELECT title FROM workItems WHERE id=?1").get(work).title;
      db.close();
      const reopened = s.openOrderDatabase(root);
      const afterReopen = reopened.query("SELECT title FROM workItems WHERE id=?1").get(work).title;
      reopened.close();
      console.log(JSON.stringify({ rolledBack, afterRollback, afterReopen }));
    `);
    expect(JSON.parse(result.stdout.trim())).toEqual({
      rolledBack: true,
      afterRollback: "committed",
      afterReopen: "committed",
    });
  });

  it("reads distinct v1 WorkItem repository roots as installer migration evidence", () => {
    const root = tempDir();
    const result = bun(`
      const { Database } = await import("bun:sqlite");
      const r = await import("./src/shell/runtime.ts");
      const s = await import("./src/shell/sqlite.ts");
      const idb = await import("./src/shell/installer-database.ts");
      const path = r.statePaths(${JSON.stringify(root)}).database;
      const legacy = new Database(path, { create: true, strict: true });
      legacy.exec("CREATE TABLE workItems(repositoryRoot TEXT NOT NULL) STRICT;");
      legacy.query("INSERT INTO workItems(repositoryRoot) VALUES (?1), (?2), (?1);")
        .run("/workspace/a", "/workspace/b");
      legacy.exec("PRAGMA user_version = 1;");
      legacy.close();

      const roots = idb.readLegacyWorkItemRepositoryRootsForInstall(
        ${JSON.stringify(root)},
      );
      const reopened = new Database(path, { readonly: true, create: false, strict: true });
      const version = reopened.query("PRAGMA user_version").get().user_version;
      reopened.close();
      console.log(JSON.stringify({ roots, version }));
    `);
    expect(JSON.parse(result.stdout.trim())).toEqual({
      roots: ["/workspace/a", "/workspace/b"],
      version: 1,
    });
  });

  it("archives legacy v1 state for installer update and restores it on rollback", () => {
    const root = tempDir();
    const result = bun(`
      const { Database } = await import("bun:sqlite");
      const r = await import("./src/shell/runtime.ts");
      const s = await import("./src/shell/sqlite.ts");
      const idb = await import("./src/shell/installer-database.ts");
      const path = r.statePaths(${JSON.stringify(root)}).database;
      const legacy = new Database(path, { create: true, strict: true });
      legacy.exec("CREATE TABLE sentinel(value TEXT NOT NULL) STRICT;");
      legacy.exec("INSERT INTO sentinel(value) VALUES ('legacy');");
      legacy.exec("PRAGMA user_version = 1;");
      legacy.close();

      const archive = idb.prepareOrderDatabaseForInstall(${JSON.stringify(root)});
      if (archive === null) throw new Error("expected legacy archive");
      const current = s.openOrderDatabase(${JSON.stringify(root)});
      const currentVersion = current.query("PRAGMA user_version").get().user_version;
      current.close();

      idb.restoreOrderDatabaseAfterFailedInstall(archive);
      const restored = new Database(path, { readonly: true, create: false, strict: true });
      const restoredVersion = restored.query("PRAGMA user_version").get().user_version;
      const sentinel = restored.query("SELECT value FROM sentinel").get().value;
      restored.close();
      console.log(JSON.stringify({
        archiveDatabase: archive.archiveDatabase,
        currentVersion,
        restoredVersion,
        sentinel,
      }));
    `);
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.archiveDatabase).toContain(".legacy-v1.");
    expect(parsed.currentVersion).toBe(5);
    expect(parsed.restoredVersion).toBe(1);
    expect(parsed.sentinel).toBe("legacy");
  });

  it("migrates v2 source paths and lifecycle state in place while preserving runtime history", () => {
    const root = tempDir();
    const result = bun(`
      const s = await import("./src/shell/sqlite.ts");
      const idb = await import("./src/shell/installer-database.ts");
      const db = s.openOrderDatabase(${JSON.stringify(root)});
      const work = "work_11111111-1111-4111-8111-111111111111";
      const run = "run_11111111-1111-4111-8111-111111111111";
      db.exec("ALTER TABLE artifactRefs DROP COLUMN orderSourceJson; DROP TABLE candidateReviewEvents; ALTER TABLE workItems DROP COLUMN archived; PRAGMA user_version = 2;");
      db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo','title','origin','PLAN','ACTIVE',NULL,'[]','2026-11-11T03:30:00.000Z')").run(work);
      db.query("INSERT INTO workItemSources VALUES (?1,'change-v1','legacy.md',?2,NULL)")
        .run(work, "sha256:" + "a".repeat(64));
      db.query("INSERT INTO runs VALUES (?1,?2,NULL,'PLAN','INTERACTIVE','STAGE',NULL,'COMPLETED',1,?3,?4,NULL,NULL,'2026-11-11T03:30:00.000Z','2026-11-11T03:31:00.000Z')")
        .run(run, work, "b".repeat(40), "sha256:" + "c".repeat(64));
      db.close();

      const archive = idb.prepareOrderDatabaseForInstall(${JSON.stringify(root)});
      if (archive === null) throw new Error("expected v2 rollback archive");
      const paths = new Map([[work, "docs/order/work-items/" + work + "/work-request.md"]]);
      idb.migrateOrderDatabaseV2ToV3(
        ${JSON.stringify(root)},
        paths,
        new Map([[work, true]]),
      );
      idb.migrateOrderDatabaseV3ToV4(archive, idb.observeInstallerDatabaseCandidates(archive, true, undefined, true));
      idb.migrateOrderDatabaseV4ToV5(archive, idb.observeInstallerDatabaseCandidates(archive, true, undefined, true));
      const migrated = s.openOrderDatabase(${JSON.stringify(root)});
      const version = migrated.query("PRAGMA user_version").get().user_version;
      const sourcePath = migrated.query("SELECT sourcePath FROM workItemSources WHERE workItemId=?1").get(work).sourcePath;
      const lifecycle = migrated.query("SELECT stage,status,outcome,archived FROM workItems WHERE id=?1").get(work);
      const runCount = migrated.query("SELECT count(*) AS value FROM runs WHERE id=?1").get(run).value;
      migrated.close();
      console.log(JSON.stringify({ version, sourcePath, lifecycle, runCount, archive: archive.archiveDatabase }));
    `);
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.version).toBe(5);
    expect(parsed.sourcePath).toBe(
      "docs/order/work-items/work_11111111-1111-4111-8111-111111111111/work-request.md",
    );
    expect(parsed.lifecycle).toEqual({ stage: "R1", status: "ACTIVE", outcome: null, archived: 1 });
    expect(parsed.runCount).toBe(1);
    expect(parsed.archive).toContain(".legacy-v2.");
  });

  it("refuses v2 migration preflight while post-signoff execution is active", () => {
    const root = tempDir();
    const result = bun(`
      const s = await import("./src/shell/sqlite.ts");
      const idb = await import("./src/shell/installer-database.ts");
      const db = s.openOrderDatabase(${JSON.stringify(root)});
      const work = "work_11111111-1111-4111-8111-111111111111";
      db.exec("ALTER TABLE artifactRefs DROP COLUMN orderSourceJson; DROP TABLE candidateReviewEvents; ALTER TABLE workItems DROP COLUMN archived; PRAGMA user_version = 2;");
      db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo','title','origin','EXECUTION','ACTIVE',NULL,'[]','2026-11-11T03:30:00.000Z')").run(work);
      db.query("INSERT INTO workItemSources VALUES (?1,'change-v1','legacy.md',?2,NULL)")
        .run(work, "sha256:" + "a".repeat(64));
      db.close();
      idb.readOrderV2MigrationStateForInstall(${JSON.stringify(root)});
    `, true);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("prohibited while post-signoff execution is active");
  });

  it("archives a stopped v3 candidate, migrates additively, preserves legacy completion and restores exact original", () => {
    const root = tempDir();
    const result = bun(`
      const { readFileSync } = await import("node:fs");
      const s = await import("./src/shell/sqlite.ts");
      const idb = await import("./src/shell/installer-database.ts");
      const r = await import("./src/shell/runtime.ts");
      const path = r.statePaths(${JSON.stringify(root)}).database;
      const db = s.openOrderDatabase(${JSON.stringify(root)});
      db.exec("ALTER TABLE artifactRefs DROP COLUMN orderSourceJson; DROP TABLE candidateReviewEvents; PRAGMA user_version=3;");
      const id = "work_11111111-1111-4111-8111-111111111111";
      db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo','legacy','origin','COMPLETE','COMPLETE','CANDIDATE_DONE','[]',0,'2026-11-11T03:30:00.000Z')").run(id);
      db.query("INSERT INTO workItemSources VALUES (?1,'change-v1',?2,?3,NULL)").run(id, "docs/order/work-items/" + id + "/work-request.md", "sha256:" + "a".repeat(64));
      const prior = db.query("SELECT * FROM workItems").all();
      db.close();
      let ordinaryRejected = false;
      try { s.openOrderDatabase(${JSON.stringify(root)}).close(); } catch { ordinaryRejected = true; }
      const bytes = readFileSync(path).toString("base64");
      const archive = idb.prepareOrderDatabaseForInstall(${JSON.stringify(root)});
      if (archive === null || !archive.suffix.startsWith(".legacy-v3.")) throw Error("v3 archive missing");
      const prepared = idb.observeInstallerDatabaseCandidates(archive, false);
      idb.migrateOrderDatabaseV3ToV4(archive, prepared);
      idb.migrateOrderDatabaseV4ToV5(archive, idb.observeInstallerDatabaseCandidates(archive, true, undefined, true));
      const migrated = s.openOrderDatabase(${JSON.stringify(root)});
      const preserved = JSON.stringify(migrated.query("SELECT * FROM workItems").all()) === JSON.stringify(prior);
      const events = migrated.query("SELECT count(*) AS count FROM candidateReviewEvents").get().count;
      const version = migrated.query("PRAGMA user_version").get().user_version;
      migrated.close();
      idb.restoreOrderDatabaseAfterFailedInstall(archive);
      const restored = readFileSync(path).toString("base64") === bytes;
      console.log(JSON.stringify({ ordinaryRejected, preserved, events, version, restored }));
    `);
    expect(JSON.parse(result.stdout.trim())).toEqual({
      ordinaryRejected: true, preserved: true, events: 0, version: 5, restored: true,
    });
  });

  it("T05 migrates actual predecessor v4 schema with mixed lifecycle, signed closure and interrupted adoption; rollback restores exact bytes", () => {
    const root = tempDir();
    const result = bun(`
      const {Database}=await import("bun:sqlite");
      const fs=await import("node:fs");
      const s=await import("./src/shell/sqlite.ts");
      const idb=await import("./src/shell/installer-database.ts");
      const r=await import("./src/shell/runtime.ts");
      const c=await import("./src/core/canonical.ts");
      const root=${JSON.stringify(root)},path=r.statePaths(root).database;
      const id=(prefix,n)=>prefix+"_00000000-0000-4000-8000-"+String(n).padStart(12,"0");
      const time="2026-11-28T00:00:00.000Z",commit="a".repeat(40);
      const hash=value=>r.sha256Text(value);
      const db=new Database(path,{create:true,strict:true});
      db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;");
      db.exec(${JSON.stringify(predecessorV4Schema)});
      db.exec("PRAGMA user_version=4;");
      const stages=["COMPLETE","IDEA","R1","EXECUTION","AWAITING_ACCEPTANCE"];
      for(let index=0;index<stages.length;index++){
        const n=index+1,stage=stages[index],work=id("work",n);
        db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo',?2,'origin',?3,?4,?5,'[]',?6,?7)")
          .run(work,"Historical "+stage,stage,stage==="COMPLETE"?"COMPLETE":"ACTIVE",stage==="COMPLETE"?"CANDIDATE_DONE":null,stage==="COMPLETE"?1:0,time);
        db.query("INSERT INTO workItemSources VALUES (?1,'change-v1',?2,?3,NULL)")
          .run(work,"docs/order/work-items/"+work+"/work-request.md",hash("source "+n));
      }
      const work=id("work",5),sourceSha256=hash("source 5");
      const artifact=(n,repositoryPath,role,authorityLayer,content)=>({id:id("artifact",n),workItemId:work,repositoryPath,role,authorityLayer,sha256:hash(content),gitCommit:commit});
      const plan=artifact(1,"docs/plan.md","PLAN","P7","historical plan"),r3=artifact(2,"docs/r3.md","R3","P7","historical r3"),governance=artifact(3,"docs/authority.md","GOVERNANCE","P3","historical authority");
      for(const a of [plan,r3,governance]){
        db.query("INSERT INTO artifactRefs VALUES (?1,?2,?3,?4,?5,?6,?7)")
          .run(a.id,a.workItemId,a.repositoryPath,a.role,a.authorityLayer,a.sha256,a.gitCommit);
      }
      db.query("INSERT INTO artifactDependencies VALUES (?1,?2)").run(r3.id,plan.id);
      db.query("INSERT INTO artifactDependencies VALUES (?1,?2)").run(plan.id,governance.id);
      // Independent legacy seven-field projection, not a v5-derived
      // package hash stored as if it had been signed before migration.
      const project=a=>({repositoryPath:a.repositoryPath,role:a.role,authorityLayer:a.authorityLayer,sha256:a.sha256});
      const legacyPackage={workItemId:work,baselineCommit:commit,sourceSha256,plan:project(plan),r3:project(r3),materialArtifacts:[project(governance)]};
      const canonical=value=>value===null||typeof value!=="object"?JSON.stringify(value):
        Array.isArray(value)?"["+value.map(canonical).join(",")+"]":"{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";
      const oldPackageJson=canonical(legacyPackage),oldHash=hash(oldPackageJson),approval=id("approval",1);
      db.query("INSERT INTO approvals VALUES (?1,?2,?3,?4,?5,?6,?7,'operator',?8)").run(approval,work,commit,oldHash,plan.id,r3.id,sourceSha256,time);
      db.query("INSERT INTO executionTasks VALUES (?1,?2,'T1','CANDIDATE_DONE')").run(id("task",1),approval);
      db.query("INSERT INTO candidateReviewEvents VALUES (?1,?2,1,?3,NULL,?4)").run(id("review",1),approval,time,canonical({tag:"OPENED",candidateHash:hash("candidate")}));
      const interruptedWork=id("work",3),run=id("run",1),proposal=id("event",2);
      db.query("INSERT INTO runs VALUES (?1,?2,NULL,'R1','INTERACTIVE','STAGE',NULL,'RUNNING',1,?3,?4,'lost-session',NULL,?5,NULL)")
        .run(run,interruptedWork,commit,hash("context"),time);
      const payloads=[
        {tag:"STAGE_STARTED",stage:"R1",mode:"INTERACTIVE",contextHash:hash("context")},
        {tag:"ARTIFACT_PROPOSAL_CREATED",targetPath:"docs/order/work-items/"+interruptedWork+"/research.md",baseSha256:null,role:"R1",authorityLayer:"P1",unifiedDiff:"--- /dev/null\\n+++ b/doc.md\\n@@ -0,0 +1 @@\\n+new\\n",rationale:"historical interrupted proposal"},
        {tag:"ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",proposalEventId:proposal},
      ];
      for(let i=0;i<payloads.length;i++)db.query("INSERT INTO runEvents VALUES (?1,?2,?3,?4,?5)").run(id("event",i+1),run,i+1,time,JSON.stringify(payloads[i]));
      const snapshot=db=>db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>{
        const select=name==="artifactRefs"?"SELECT id,workItemId,repositoryPath,role,authorityLayer,sha256,gitCommit FROM artifactRefs":"SELECT * FROM "+name;
        return [name,db.query(select).all().map(canonical).sort()];
      });
      const before=snapshot(db);
      db.close();
      const original=fs.readFileSync(path).toString("base64");
      let runtimeRejected=false;
      try{s.openOrderDatabase(root).close()}catch{runtimeRejected=true}
      const archive=idb.prepareOrderDatabaseForInstall(root);
      if(!archive||!archive.suffix.startsWith(".legacy-v4."))throw Error("genuine v4 not archived");
      idb.migrateOrderDatabaseV4ToV5(archive,idb.observeInstallerDatabaseCandidates(archive,false));
      const migrated=s.openOrderDatabase(root);
      const rowsPreserved=canonical(before)===canonical(snapshot(migrated));
      const version=migrated.query("PRAGMA user_version").get().user_version;
      const nullSources=migrated.query("SELECT count(*) AS count FROM artifactRefs WHERE orderSourceJson IS NULL").get().count;
      const [loadedPlan,loadedR3,loadedGov]=[plan,r3,governance].map(a=>s.loadArtifact(migrated,a.id));
      const newPackageJson=c.canonicalApprovalPackageJson({workItemId:work,baselineCommit:commit,sourceSha256,plan:loadedPlan,r3:loadedR3,materialArtifacts:[loadedGov]});
      const storedHash=s.loadApproval(migrated,approval).packageHash;
      const legacyOmitted=[loadedPlan,loadedR3,loadedGov].every(a=>!Object.hasOwn(a,"orderSource"));
      const integrity=migrated.query("PRAGMA integrity_check").get().integrity_check;
      const foreignKeys=migrated.query("PRAGMA foreign_key_check").all();
      const reviewCount=s.loadCandidateReviewEvents(migrated,approval).length;
      migrated.close();
      idb.restoreOrderDatabaseAfterFailedInstall(archive);
      const restored=fs.readFileSync(path).toString("base64")===original;
      const restoredDb=new Database(path,{readonly:true,create:false,strict:true});
      const restoredVersion=restoredDb.query("PRAGMA user_version").get().user_version;
      const restoredRows=canonical(snapshot(restoredDb))===canonical(before);
      restoredDb.close();
      console.log(JSON.stringify({runtimeRejected,rowsPreserved,version,nullSources,legacyOmitted,integrity,foreignKeys,reviewCount,
        samePackage:oldPackageJson===newPackageJson&&storedHash===oldHash&&hash(newPackageJson)===oldHash,restored,restoredVersion,restoredRows}));
    `);
    expect(JSON.parse(result.stdout.trim())).toEqual({runtimeRejected:true,rowsPreserved:true,version:5,nullSources:3,
      legacyOmitted:true,integrity:"ok",foreignKeys:[],reviewCount:1,samePackage:true,restored:true,restoredVersion:4,restoredRows:true});
  });

  it("rejects unsupported schema versions", () => {
    const root = tempDir();
    const result = bun(`
      const { Database } = await import("bun:sqlite");
      const r = await import("./src/shell/runtime.ts");
      const s = await import("./src/shell/sqlite.ts");
      const idb = await import("./src/shell/installer-database.ts");
      const db = new Database(r.statePaths(${JSON.stringify(root)}).database, { create: true });
      db.exec("PRAGMA user_version = 1");
      db.close();
      s.openOrderDatabase(${JSON.stringify(root)});
    `, true);
    expect(result.status).not.toBe(0);
  });

  it("reconstructs ExecutionTask semantics from the signed PLAN instead of persistence copies", () => {
    const root = tempDir();
    const plan = `# plan

\`\`\`order-tasks
{"version":1,"tasks":[{"id":"T1","objective":"first","dependsOn":[],"scope":["src/a.ts"],"exclusions":[],"acceptanceRefs":[],"changeSurface":["src/a.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["core"]},{"id":"T2","objective":"second","dependsOn":["T1"],"scope":["src/b.ts"],"exclusions":[],"acceptanceRefs":[],"changeSurface":["src/b.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["core"]}]}
\`\`\`
`;
    const result = bun(`
      const s = await import("./src/shell/sqlite.ts");
      const idb = await import("./src/shell/installer-database.ts");
      const r = await import("./src/shell/runtime.ts");
      const db = s.openOrderDatabase(${JSON.stringify(root)});
      const work = "work_11111111-1111-4111-8111-111111111111";
      const planId = "artifact_11111111-1111-4111-8111-111111111111";
      const r3Id = "artifact_22222222-2222-4222-8222-222222222222";
      const approval = "approval_11111111-1111-4111-8111-111111111111";
      const t1 = "task_11111111-1111-4111-8111-111111111111";
      const t2 = "task_22222222-2222-4222-8222-222222222222";
      const commit = "a".repeat(40);
      const planBytes = new TextEncoder().encode(${JSON.stringify(plan)});
      const planHash = r.sha256(planBytes);
      const sourceHash = "sha256:" + "d".repeat(64);
      db.query("INSERT INTO workItems VALUES (?1,'fixture','/repo','title','origin','EXECUTION','ACTIVE',NULL,'[]',0,'2026-11-11T03:30:00.000Z')").run(work);
      db.query("INSERT INTO workItemSources VALUES (?1,'change-v1',?2,?3,NULL)").run(work, work + ".md", sourceHash);
      db.query("INSERT INTO artifactRefs(id,workItemId,repositoryPath,role,authorityLayer,sha256,gitCommit) VALUES (?1,?2,'docs/plan.md','PLAN','P7',?3,?4)").run(planId, work, planHash, commit);
      db.query("INSERT INTO artifactRefs(id,workItemId,repositoryPath,role,authorityLayer,sha256,gitCommit) VALUES (?1,?2,'docs/r3.md','R3',NULL,?3,?4)").run(r3Id, work, "sha256:" + "b".repeat(64), commit);
      db.query("INSERT INTO approvals VALUES (?1,?2,?3,?4,?5,?6,?7,'human','2026-11-11T03:31:00.000Z')").run(
        approval, work, commit, "sha256:" + "c".repeat(64), planId, r3Id, sourceHash
      );
      db.query("INSERT INTO executionTasks VALUES (?1,?2,'T1','CANDIDATE_DONE')").run(t1, approval);
      db.query("INSERT INTO executionTasks VALUES (?1,?2,'T2','TODO')").run(t2, approval);
      const reconstructed = s.reconstructExecutionTask(db, t2, planBytes);
      db.close();
      console.log(JSON.stringify(reconstructed));
    `);
    const task = JSON.parse(result.stdout.trim());
    expect(task.planTaskId).toBe("T2");
    expect(task.objective).toBe("second");
    expect(task.dependsOn).toEqual(["task_11111111-1111-4111-8111-111111111111"]);
    expect(task.state).toBe("TODO");
    expect(Object.keys(task).sort()).toEqual([
      "acceptanceRefs",
      "approvalId",
      "authorityRefs",
      "changeSurface",
      "concernIds",
      "dependsOn",
      "exclusions",
      "gateIds",
      "id",
      "objective",
      "planTaskId",
      "scope",
      "state",
    ]);
  });

  it("requires exactly one valid order-tasks block", () => {
    const result = bun(`
      const execution = await import("./src/core/execution.ts");
      const fence = String.fromCharCode(96).repeat(3);
      const text =
        fence + "order-tasks\\n{\\\"version\\\":1,\\\"tasks\\\":[]}\\n" + fence +
        "\\n" +
        fence + "order-tasks\\n{\\\"version\\\":1,\\\"tasks\\\":[]}\\n" + fence;
      execution.parseSignedTaskBlockFromPlan(new TextEncoder().encode(text));
    `, true);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("signed PLAN must contain exactly one order-tasks block");
  });

});
