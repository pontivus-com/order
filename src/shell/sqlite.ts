import { Database } from "bun:sqlite";
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { candidateReviewEventIsTerminal, orderedCandidateReviewEvents } from "../core/candidate-verification.ts";
import { canonicalJson } from "../core/canonical.ts";
import {
  type Approval,
  type ApprovalId,
  ApprovalIdSchema,
  ApprovalSchema,
  type ArtifactRef,
  type ArtifactRefId,
  ArtifactRefIdSchema,
  ArtifactRefSchema,
  type CandidateReviewEvent,
  CandidateReviewEventSchema,
  type ExecutionTask,
  type ExecutionTaskId,
  ExecutionTaskIdSchema,
  ExecutionTaskSchema,
  type ExecutionTaskState,
  ExecutionTaskStateSchema,
  type RepositoryPath,
  type Run,
  type RunEvent,
  type RunEventId,
  RunEventIdSchema,
  RunEventSchema,
  type RunId,
  RunIdSchema,
  RunSchema,
  type Sha256,
  Sha256Schema,
  type WorkItem,
  type WorkItemDecision,
  WorkItemDecisionSchema,
  type WorkItemId,
  WorkItemIdSchema,
  WorkItemSchema,
  type WorkItemSchemaId,
  WorkItemSchemaIdSchema,
  type WorkItemSourcePath,
  WorkItemSourcePathSchema,
  type WorkStage,
} from "../core/contracts.ts";
import {
  admitSignedTaskBlockForSchema,
  parseSignedTaskBlockFromPlan,
  successfulTaskStates,
} from "../core/execution.ts";
import { workItemSourcePathForId } from "../core/work-item-source.ts";
import { ensureSupportedStateRoot, settleStateRootCustody, sha256, statePaths } from "./runtime.ts";

export const orderSourceColumnSql =
  "orderSourceJson TEXT CHECK (orderSourceJson IS NULL OR (json_valid(orderSourceJson) AND role='GOVERNANCE' AND authorityLayer IS NOT NULL AND gitCommit IS NOT NULL))";

export const candidateReviewSchemaSql = `
CREATE TABLE candidateReviewEvents (
  id TEXT PRIMARY KEY,
  approvalId TEXT NOT NULL REFERENCES approvals(id),
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  occurredAt TEXT NOT NULL,
  actor TEXT CHECK (actor IS NULL OR length(trim(actor)) > 0),
  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)),
  UNIQUE (approvalId, sequence)
) STRICT;
`;

export const workItemDecisionsSchemaSql = `
CREATE TABLE workItemDecisions (
  id TEXT PRIMARY KEY,
  workItemId TEXT NOT NULL REFERENCES workItems(id),
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  occurredAt TEXT NOT NULL,
  sourceSha256 TEXT NOT NULL,
  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)),
  UNIQUE (workItemId, sequence)
) STRICT;
`;

const schemaSql = `
CREATE TABLE workItems (
  id TEXT PRIMARY KEY,
  projectId TEXT NOT NULL,
  repositoryRoot TEXT NOT NULL,
  title TEXT NOT NULL,
  origin TEXT NOT NULL,
  stage TEXT NOT NULL,
  status TEXT NOT NULL,
  outcome TEXT,
  concernIdsJson TEXT NOT NULL CHECK (json_valid(concernIdsJson)),
  archived INTEGER NOT NULL CHECK (archived IN (0, 1)),
  createdAt TEXT NOT NULL
) STRICT;

CREATE TABLE artifactRefs (
  id TEXT PRIMARY KEY,
  workItemId TEXT NOT NULL REFERENCES workItems(id),
  repositoryPath TEXT NOT NULL,
  role TEXT NOT NULL,
  authorityLayer TEXT,
  sha256 TEXT NOT NULL,
  gitCommit TEXT,
  ${orderSourceColumnSql}
) STRICT;

CREATE INDEX artifactRefs_workItemId ON artifactRefs(workItemId);

CREATE TABLE artifactDependencies (
  artifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  dependsOnArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  PRIMARY KEY (artifactRefId, dependsOnArtifactRefId),
  CHECK (artifactRefId <> dependsOnArtifactRefId)
) STRICT;

CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  workItemId TEXT NOT NULL REFERENCES workItems(id),
  baselineCommit TEXT NOT NULL,
  packageHash TEXT NOT NULL,
  planArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  r3ArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  sourceSha256 TEXT NOT NULL,
  approvedBy TEXT NOT NULL,
  approvedAt TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX approvals_packageHash ON approvals(packageHash);

CREATE TABLE workItemSources (
  workItemId TEXT PRIMARY KEY REFERENCES workItems(id),
  schemaId TEXT NOT NULL,
  sourcePath TEXT NOT NULL,
  sourceSha256 TEXT NOT NULL,
  derivedFromWorkItemId TEXT
) STRICT;

CREATE TABLE executionTasks (
  id TEXT PRIMARY KEY,
  approvalId TEXT NOT NULL REFERENCES approvals(id),
  planTaskId TEXT NOT NULL,
  state TEXT NOT NULL,
  UNIQUE (approvalId, planTaskId)
) STRICT;

CREATE INDEX executionTasks_state ON executionTasks(state);

CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  workItemId TEXT NOT NULL REFERENCES workItems(id),
  executionTaskId TEXT REFERENCES executionTasks(id),
  stage TEXT NOT NULL,
  mode TEXT NOT NULL,
  role TEXT NOT NULL,
  triggerEventId TEXT REFERENCES runEvents(id),
  status TEXT NOT NULL,
  attempt INTEGER NOT NULL CHECK (attempt >= 1),
  baselineCommit TEXT NOT NULL,
  historicalProvenanceSha256 TEXT NULL,
  contextHash TEXT NOT NULL,
  providerSessionId TEXT,
  terminalClassification TEXT,
  startedAt TEXT NOT NULL,
  endedAt TEXT
) STRICT;

CREATE INDEX runs_workItemId ON runs(workItemId);
CREATE INDEX runs_executionTaskId ON runs(executionTaskId);

CREATE TABLE runEvents (
  id TEXT PRIMARY KEY,
  runId TEXT NOT NULL REFERENCES runs(id),
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  occurredAt TEXT NOT NULL,
  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)),
  UNIQUE (runId, sequence)
) STRICT;
${candidateReviewSchemaSql}
${workItemDecisionsSchemaSql}
`;

export const recordRow = (value: unknown): Readonly<Record<string, unknown>> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("SQLite query did not return an object row");
  }
  return value as Readonly<Record<string, unknown>>;
};

export const queryScalar = (
  database: Database,
  sql: string,
  key: string,
  ...bindings: readonly (string | number | null)[]
): unknown => {
  const value = database.query(sql).get(...bindings);
  if (value === null) {
    throw new TypeError(`SQLite scalar query did not return ${key}`);
  }
  const row = recordRow(value);
  if (!(key in row)) {
    throw new TypeError(`SQLite scalar query did not return ${key}`);
  }
  return row[key];
};

export const queryTextScalar = (
  database: Database,
  sql: string,
  key: string,
  ...bindings: readonly (string | number | null)[]
): string => {
  const value = queryScalar(database, sql, key, ...bindings);
  if (typeof value !== "string") {
    throw new TypeError(`SQLite scalar ${key} must be text`);
  }
  return value;
};

export const queryIntegerScalar = (
  database: Database,
  sql: string,
  key: string,
  ...bindings: readonly (string | number | null)[]
): number => {
  const value = queryScalar(database, sql, key, ...bindings);
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new TypeError(`SQLite scalar ${key} must be an integer`);
  }
  return value;
};

export const configureDatabase = (database: Database): void => {
  database.exec("PRAGMA journal_mode = WAL;");
  database.exec("PRAGMA synchronous = FULL;");
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec("PRAGMA busy_timeout = 5000;");

  const journalMode = queryTextScalar(database, "PRAGMA journal_mode;", "journal_mode").toLowerCase();
  const synchronous = queryIntegerScalar(database, "PRAGMA synchronous;", "synchronous");
  const foreignKeys = queryIntegerScalar(database, "PRAGMA foreign_keys;", "foreign_keys");
  const busyTimeout = queryIntegerScalar(database, "PRAGMA busy_timeout;", "timeout");

  if (journalMode !== "wal") throw new TypeError("SQLite journal_mode must be WAL");
  if (synchronous !== 2) throw new TypeError("SQLite synchronous must be FULL");
  if (foreignKeys !== 1) throw new TypeError("SQLite foreign_keys must be ON");
  if (busyTimeout !== 5000) throw new TypeError("SQLite busy_timeout must be 5000");
};

export const sqliteVersionAtLeast337 = (value: string): boolean => {
  const parts = value.split(".").map((part) => Number(part));
  if (parts.length < 2 || parts.some((part) => !Number.isInteger(part) || part < 0)) return false;
  const [major = 0, minor = 0, patch = 0] = parts;
  if (major !== 3) return major > 3;
  if (minor !== 37) return minor > 37;
  return patch >= 0;
};

export const verifyCapabilities = (database: Database): void => {
  const version = queryTextScalar(database, "SELECT sqlite_version() AS version;", "version");
  if (!sqliteVersionAtLeast337(version)) {
    throw new TypeError(`SQLite >= 3.37 is required; found ${version}`);
  }

  const jsonValid = queryIntegerScalar(database, "SELECT json_valid('[]') AS valid;", "valid");
  if (jsonValid !== 1) throw new TypeError("SQLite JSON capability is required");
};

export const userVersion = (database: Database): number =>
  queryIntegerScalar(database, "PRAGMA user_version;", "user_version");

export const requireV4ReviewSchema = (database: Database): void => {
  const row = database
    .query("SELECT sql FROM sqlite_master WHERE type='table' AND name='candidateReviewEvents';")
    .get();
  if (row === null) throw new TypeError("Order SQLite v4 review table is missing");
  const actual = recordRow(row).sql;
  if (
    typeof actual !== "string" ||
    actual.replace(/\s+/g, " ").trim().replace(/;$/, "") !==
      candidateReviewSchemaSql.replace(/\s+/g, " ").trim().replace(/;$/, "")
  ) {
    throw new TypeError("Order SQLite v4 review table contract is inconsistent");
  }
};

export const requireV5ArtifactSchema = (database: Database): void => {
  const columns = database.query("PRAGMA table_info(artifactRefs);").all().map(recordRow);
  const expected = [
    "id",
    "workItemId",
    "repositoryPath",
    "role",
    "authorityLayer",
    "sha256",
    "gitCommit",
    "orderSourceJson",
  ];
  if (
    canonicalJson(columns.map((row) => row.name)) !== canonicalJson(expected) ||
    columns.at(-1)?.type !== "TEXT" ||
    columns.at(-1)?.notnull !== 0
  ) {
    throw new TypeError("Order SQLite v5 ArtifactRef columns are inconsistent");
  }
  const schema = queryTextScalar(
    database,
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='artifactRefs';",
    "sql",
  );
  if (!schema.replace(/\s+/g, " ").includes(orderSourceColumnSql))
    throw new TypeError("Order SQLite v5 authority-source constraint is inconsistent");
};

export const requireV6ProvenanceSchema = (database: Database): void => {
  const columns = database.query("PRAGMA table_info(runs);").all().map(recordRow);
  const names = columns.map((row) => row.name);
  if (!names.includes("historicalProvenanceSha256")) {
    throw new TypeError("Order SQLite v6 historical provenance column is missing");
  }
  const column = columns.find((row) => row.name === "historicalProvenanceSha256");
  if (column?.type !== "TEXT" || column?.notnull !== 0) {
    throw new TypeError("Order SQLite v6 historical provenance column contract is inconsistent");
  }
};

export const initializeSchema = (database: Database): void => {
  const version = userVersion(database);
  if (version === 7) {
    requireV4ReviewSchema(database);
    requireV5ArtifactSchema(database);
    requireV6ProvenanceSchema(database);
    requireV7DecisionSchema(database);
    return;
  }
  if (version !== 0) {
    throw new TypeError(`unsupported Order SQLite schema version: ${version}; installer migration required`);
  }
  database.transaction(() => {
    database.exec(schemaSql);
    requireV4ReviewSchema(database);
    requireV5ArtifactSchema(database);
    requireV6ProvenanceSchema(database);
    requireV7DecisionSchema(database);
    database.exec("PRAGMA user_version = 7;");
  })();
  if (userVersion(database) !== 7) throw new TypeError("Order SQLite schema initialization did not set user_version=7");
};

export const requireV7DecisionSchema = (database: Database): void => {
  const columns = database.query("PRAGMA table_info(workItemDecisions);").all().map(recordRow);
  const expected = ["id", "workItemId", "sequence", "occurredAt", "sourceSha256", "eventJson"];
  const normalizedSql = (sql: string) => sql.replace(/\s+/g, " ").trim().replace(/;$/, "");
  const sql = queryTextScalar(
    database,
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='workItemDecisions';",
    "sql",
  );
  const foreignKeys = database.query("PRAGMA foreign_key_list(workItemDecisions);").all().map(recordRow);
  const table = database
    .query("PRAGMA table_list('workItemDecisions');")
    .all()
    .map(recordRow)
    .find((row) => row.schema === "main");
  const indexes = database.query("PRAGMA index_list(workItemDecisions);").all().map(recordRow);
  const uniqueSequence = indexes.some((index) => {
    if (index.unique !== 1 || typeof index.name !== "string") return false;
    const indexed = database
      .query(`PRAGMA index_info("${index.name.replaceAll('"', '""')}");`)
      .all()
      .map(recordRow);
    return indexed.length === 2 && indexed[0]?.name === "workItemId" && indexed[1]?.name === "sequence";
  });
  if (
    normalizedSql(sql) !== normalizedSql(workItemDecisionsSchemaSql) ||
    table?.strict !== 1 ||
    columns.length !== expected.length ||
    columns.some(
      (column, index) =>
        column.name !== expected[index] ||
        column.type !== (index === 2 ? "INTEGER" : "TEXT") ||
        column.notnull !== 1 ||
        column.pk !== (index === 0 ? 1 : 0),
    ) ||
    foreignKeys.length !== 1 ||
    foreignKeys[0]?.table !== "workItems" ||
    foreignKeys[0]?.from !== "workItemId" ||
    foreignKeys[0]?.to !== "id" ||
    !uniqueSequence
  )
    throw new TypeError("Order SQLite v7 human decision schema is inconsistent");
};

export const loadWorkItemDecisions = (database: Database, workItemId: WorkItemId): readonly WorkItemDecision[] => {
  const rows = database
    .query(
      "SELECT id,workItemId,sequence,occurredAt,sourceSha256,eventJson FROM workItemDecisions WHERE workItemId=?1 ORDER BY sequence;",
    )
    .all(WorkItemIdSchema.parse(workItemId));
  return rows.map((value, index) => {
    const row = recordRow(value);
    const decision = WorkItemDecisionSchema.parse({
      id: row.id,
      workItemId: row.workItemId,
      sequence: row.sequence,
      occurredAt: row.occurredAt,
      sourceSha256: row.sourceSha256,
      event: persistedJson(row.eventJson),
    });
    if (decision.sequence !== index + 1 || canonicalJson(decision.event) !== row.eventJson)
      throw new TypeError("persisted WorkItem decision stream is not canonical");
    return decision;
  });
};

export const storeWorkItemDecision = (database: Database, input: WorkItemDecision): void => {
  const decision = WorkItemDecisionSchema.parse(input);
  const prior = loadWorkItemDecisions(database, decision.workItemId);
  if (decision.sequence !== prior.length + 1 || prior.some((entry) => entry.id === decision.id))
    throw new TypeError("WorkItem decision append identity or sequence conflict");
  database
    .query(
      "INSERT INTO workItemDecisions(id,workItemId,sequence,occurredAt,sourceSha256,eventJson) VALUES(?1,?2,?3,?4,?5,?6);",
    )
    .run(
      decision.id,
      decision.workItemId,
      decision.sequence,
      decision.occurredAt,
      decision.sourceSha256,
      canonicalJson(decision.event),
    );
  if (canonicalJson(loadWorkItemDecisions(database, decision.workItemId).at(-1)) !== canonicalJson(decision))
    throw new TypeError("WorkItem decision append readback differs");
};

const removeSqliteFiles = (path: string): void => {
  for (const candidate of [path, `${path}-wal`, `${path}-shm`]) {
    if (existsSync(candidate)) unlinkSync(candidate);
  }
};

export const verifyWalLocking = (stateRoot: string): void => {
  const path = join(stateRoot, `.order-wal-smoke-${crypto.randomUUID()}.sqlite3`);
  let first: Database | null = null;
  let second: Database | null = null;

  try {
    first = new Database(path, { create: true, strict: true });
    second = new Database(path, { create: true, strict: true });
    configureDatabase(first);
    configureDatabase(second);

    first.exec("CREATE TABLE smoke (value INTEGER NOT NULL) STRICT;");
    first.exec("INSERT INTO smoke(value) VALUES (1);");

    first.exec("BEGIN IMMEDIATE;");
    first.exec("UPDATE smoke SET value = 2;");
    const concurrentRead = queryIntegerScalar(second, "SELECT value FROM smoke;", "value");
    if (concurrentRead !== 1) {
      throw new TypeError("SQLite WAL smoke test did not preserve the concurrent reader snapshot");
    }
    first.exec("COMMIT;");

    const committedRead = queryIntegerScalar(second, "SELECT value FROM smoke;", "value");
    if (committedRead !== 2) {
      throw new TypeError("SQLite WAL smoke test did not expose the committed write");
    }
  } catch (error) {
    try {
      first?.exec("ROLLBACK;");
    } catch {
      // No active transaction is an expected cleanup state.
    }
    throw error;
  } finally {
    first?.close();
    second?.close();
    removeSqliteFiles(path);
  }
};

export const openOrderDatabase = (stateRoot: string): Database => {
  ensureSupportedStateRoot(stateRoot);
  verifyWalLocking(stateRoot);

  const database = new Database(statePaths(stateRoot).database, {
    create: true,
    strict: true,
  });

  try {
    const version = userVersion(database);
    if (version !== 0 && version !== 7)
      throw new TypeError(`unsupported Order SQLite schema version: ${version}; installer migration required`);
    configureDatabase(database);
    verifyCapabilities(database);
    initializeSchema(database);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
};

export const requireOrderDatabaseIntegrity = (database: Database): void => {
  if (
    database.query("PRAGMA foreign_key_check;").all().length !== 0 ||
    queryTextScalar(database, "PRAGMA integrity_check;", "integrity_check") !== "ok"
  ) {
    throw new TypeError("Order database integrity verification failed");
  }
  if (
    database
      .query(
        "SELECT w.id FROM workItems w LEFT JOIN workItemSources s ON s.workItemId=w.id WHERE s.workItemId IS NULL;",
      )
      .all().length !== 0
  ) {
    throw new TypeError("persisted WorkItem has no canonical source owner");
  }
};

export const closeOrderDatabase = async (stateRoot: string, database: Database): Promise<void> => {
  database.close();
  await settleStateRootCustody(stateRoot);
};

// The SQLite owner is the only layer that can distinguish a callback
// rejection with proved rollback from an unproved transaction boundary.
// These are ephemeral facts about the actual exception, not durable state.
const rolledBackTransactionErrors = new WeakSet<object>();

export const transactionRollbackProved = (error: unknown): boolean =>
  typeof error === "object" && error !== null && rolledBackTransactionErrors.has(error);

export const transactionSettlementUnproved = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "orderCode" in error &&
  error.orderCode === "TRANSACTION_SETTLEMENT_UNPROVED";

export const withTransaction = <T>(database: Database, operation: () => T): T => {
  const nested = database.inTransaction;
  let callbackRejected = false;
  let callbackError: unknown;
  try {
    return database.transaction(() => {
      try {
        return operation();
      } catch (error) {
        callbackRejected = true;
        callbackError = error;
        throw error;
      }
    })();
  } catch (error) {
    // The transaction wrapper has returned the original callback exception
    // after rollback (or savepoint rollback/release) with the expected
    // transaction state restored. Never infer this from SQLITE_* alone.
    let restored = false;
    try {
      restored = database.inTransaction === nested;
    } catch {
      /* no proof */
    }
    if (callbackRejected && error === callbackError && restored && !transactionSettlementUnproved(error)) {
      if (typeof error === "object" && error !== null) rolledBackTransactionErrors.add(error);
      throw error;
    }
    throw Object.assign(new Error("SQLite transaction settlement remains unproved", { cause: error }), {
      orderCode: "TRANSACTION_SETTLEMENT_UNPROVED" as const,
    });
  }
};

export const persistedJson = (value: unknown): unknown => {
  if (typeof value !== "string") throw new TypeError("persisted JSON column must be text");
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new TypeError("persisted JSON is invalid", { cause: error });
  }
};

const workItemSelect = `SELECT w.id, w.projectId, w.repositoryRoot, w.title, w.origin,
          s.schemaId, s.sourcePath, s.sourceSha256, s.derivedFromWorkItemId,
          w.stage, w.status, w.outcome, w.concernIdsJson, w.archived, w.createdAt
   FROM workItems w
   JOIN workItemSources s ON s.workItemId = w.id`;
const artifactSelect =
  "SELECT id, workItemId, repositoryPath, role, authorityLayer, sha256, gitCommit, orderSourceJson FROM artifactRefs";
const parseArtifactRow = (value: unknown): ArtifactRef => {
  const { orderSourceJson, ...fields } = recordRow(value);
  if (orderSourceJson === null) return ArtifactRefSchema.parse(fields);
  const source = persistedJson(orderSourceJson);
  if (canonicalJson(source) !== orderSourceJson) throw new TypeError("noncanonical persisted Order authority source");
  return ArtifactRefSchema.parse({ ...fields, orderSource: source });
};
const approvalSelect =
  "SELECT id, workItemId, baselineCommit, packageHash, planArtifactRefId, r3ArtifactRefId, sourceSha256, approvedBy, approvedAt FROM approvals";
const runSelect =
  "SELECT id, workItemId, executionTaskId, stage, mode, role, triggerEventId, status, attempt, baselineCommit, contextHash, providerSessionId, terminalClassification, startedAt, endedAt FROM runs";

const parseWorkItemRow = (value: unknown): WorkItem => {
  const row = recordRow(value);
  const { concernIdsJson, archived, ...fields } = row;
  if (archived !== 0 && archived !== 1) {
    throw new TypeError("persisted WorkItem archived projection must be 0 or 1");
  }
  return WorkItemSchema.parse({
    ...fields,
    concernIds: persistedJson(concernIdsJson),
    archived: archived === 1,
  });
};

export const parseRunEventRow = (value: unknown): RunEvent => {
  const row = recordRow(value);
  return RunEventSchema.parse({
    id: row.id,
    runId: row.runId,
    sequence: row.sequence,
    occurredAt: row.occurredAt,
    event: persistedJson(row.eventJson),
  });
};

export const loadWorkItems = (database: Database): readonly WorkItem[] =>
  database.query(`${workItemSelect} ORDER BY createdAt, id;`).all().map(parseWorkItemRow);

export const migrateWorkItemSourcePathsForRepository = (
  database: Database,
  repositoryRoot: string,
  fromWorkItemsRoot: RepositoryPath,
  toWorkItemsRoot: RepositoryPath,
): readonly WorkItemId[] =>
  withTransaction(database, () => {
    if (fromWorkItemsRoot === toWorkItemsRoot) {
      throw new TypeError("WorkItem source-path migration must change the document root");
    }
    const workItems = loadWorkItems(database).filter((workItem) => workItem.repositoryRoot === repositoryRoot);
    const targetPaths = new Set<WorkItemSourcePath>();
    const update = database.query("UPDATE workItemSources SET sourcePath=?2 WHERE workItemId=?1;");
    for (const workItem of workItems) {
      const expected = workItemSourcePathForId(fromWorkItemsRoot, workItem.id);
      if (workItem.sourcePath !== expected) {
        throw new TypeError(`persisted WorkItem source path does not match current document root: ${workItem.id}`);
      }
      const target = workItemSourcePathForId(toWorkItemsRoot, workItem.id);
      if (targetPaths.has(target)) {
        throw new TypeError("WorkItem source-path migration produced a duplicate target path");
      }
      targetPaths.add(target);
      update.run(workItem.id, target);
    }
    for (const workItem of loadWorkItems(database).filter((item) => item.repositoryRoot === repositoryRoot)) {
      const expected = workItemSourcePathForId(toWorkItemsRoot, workItem.id);
      if (workItem.sourcePath !== expected) {
        throw new TypeError("WorkItem source-path migration did not settle exact target paths");
      }
    }
    return workItems.map((workItem) => workItem.id);
  });

export const loadWorkItem = (database: Database, workItemId: WorkItemId): WorkItem => {
  const row = database.query(`${workItemSelect} WHERE id = ?1;`).get(WorkItemIdSchema.parse(workItemId));
  if (row === null) throw new TypeError("WorkItem does not exist");
  return parseWorkItemRow(row);
};

export const loadArtifactsForWorkItem = (database: Database, workItemId: WorkItemId): readonly ArtifactRef[] =>
  database
    .query(`${artifactSelect} WHERE workItemId = ?1 ORDER BY repositoryPath, role, authorityLayer, id;`)
    .all(WorkItemIdSchema.parse(workItemId))
    .map(parseArtifactRow);

export const loadArtifact = (database: Database, artifactRefId: ArtifactRefId): ArtifactRef => {
  const row = database.query(`${artifactSelect} WHERE id = ?1;`).get(ArtifactRefIdSchema.parse(artifactRefId));
  if (row === null) throw new TypeError("ArtifactRef does not exist");
  return parseArtifactRow(row);
};

export const loadApproval = (database: Database, approvalId: ApprovalId): Approval => {
  const row = database.query(`${approvalSelect} WHERE id = ?1;`).get(ApprovalIdSchema.parse(approvalId));
  if (row === null) throw new TypeError("Approval does not exist");
  return ApprovalSchema.parse(row);
};

export const loadCurrentApprovalForWorkItem = (database: Database, workItemId: WorkItemId): Approval | null => {
  const row = database
    .query(`${approvalSelect} WHERE workItemId = ?1 ORDER BY approvedAt DESC, id DESC LIMIT 1;`)
    .get(WorkItemIdSchema.parse(workItemId));
  return row === null ? null : ApprovalSchema.parse(row);
};

export const loadApprovalsForWorkItem = (database: Database, workItemId: WorkItemId): readonly Approval[] =>
  database
    .query(`${approvalSelect} WHERE workItemId = ?1 ORDER BY approvedAt, id;`)
    .all(WorkItemIdSchema.parse(workItemId))
    .map((row) => ApprovalSchema.parse(row));

export const loadApprovals = (database: Database): readonly Approval[] =>
  database
    .query(`${approvalSelect} ORDER BY approvedAt, id;`)
    .all()
    .map((row) => ApprovalSchema.parse(row));

export const loadRun = (database: Database, runId: RunId): Run => {
  const row = database.query(`${runSelect} WHERE id = ?1;`).get(RunIdSchema.parse(runId));
  if (row === null) throw new TypeError("Run does not exist");
  return RunSchema.parse(row);
};

export const loadRunsForWorkItem = (database: Database, workItemId: WorkItemId): readonly Run[] =>
  database
    .query(`${runSelect} WHERE workItemId = ?1 ORDER BY startedAt, attempt, id;`)
    .all(WorkItemIdSchema.parse(workItemId))
    .map((row) => RunSchema.parse(row));

export const loadRunsForExecutionTask = (database: Database, executionTaskId: ExecutionTaskId): readonly Run[] =>
  database
    .query(`${runSelect} WHERE executionTaskId=?1 ORDER BY attempt, startedAt, id;`)
    .all(ExecutionTaskIdSchema.parse(executionTaskId))
    .map((row) => RunSchema.parse(row));

export const loadRunningRunForExecutionTask = (database: Database, executionTaskId: ExecutionTaskId): Run | null => {
  const row = database
    .query(`${runSelect} WHERE executionTaskId=?1 AND status='RUNNING' ORDER BY attempt DESC, startedAt DESC LIMIT 1;`)
    .get(ExecutionTaskIdSchema.parse(executionTaskId));
  return row === null ? null : RunSchema.parse(row);
};

export const loadRunningRuns = (database: Database): readonly Run[] =>
  database
    .query(`${runSelect} WHERE status='RUNNING' ORDER BY startedAt, id;`)
    .all()
    .map((row) => RunSchema.parse(row));

export const loadRunEvents = (database: Database, runId: RunId, afterSequence = 0): readonly RunEvent[] => {
  if (!Number.isInteger(afterSequence) || afterSequence < 0) {
    throw new TypeError("afterSequence must be a non-negative integer");
  }
  return database
    .query(
      "SELECT id, runId, sequence, occurredAt, eventJson FROM runEvents WHERE runId = ?1 AND sequence > ?2 ORDER BY sequence;",
    )
    .all(RunIdSchema.parse(runId), afterSequence)
    .map(parseRunEventRow);
};

export const loadRunEvent = (database: Database, eventId: RunEventId): RunEvent => {
  const row = database
    .query("SELECT id, runId, sequence, occurredAt, eventJson FROM runEvents WHERE id = ?1;")
    .get(RunEventIdSchema.parse(eventId));
  if (row === null) throw new TypeError("RunEvent does not exist");
  return parseRunEventRow(row);
};

export const nextRunEventSequence = (database: Database, runId: RunId): number =>
  queryIntegerScalar(
    database,
    "SELECT coalesce(max(sequence), 0) AS value FROM runEvents WHERE runId = ?1;",
    "value",
    RunIdSchema.parse(runId),
  ) + 1;

export const storeRunEvent = (database: Database, event: RunEvent): void => {
  const value = RunEventSchema.parse(event);
  const result = database
    .query(`INSERT INTO runEvents(id, runId, sequence, occurredAt, eventJson)
            SELECT ?1, ?2, ?3, ?4, ?5 FROM runs WHERE id=?2 AND historicalProvenanceSha256 IS NULL;`)
    .run(value.id, value.runId, value.sequence, value.occurredAt, canonicalJson(value.event));
  if (result.changes !== 1) throw new TypeError("Run event requires a current writable Run");
};

export const loadCandidateReviewEvents = (
  database: Database,
  approvalId: ApprovalId,
): readonly CandidateReviewEvent[] => {
  const id = ApprovalIdSchema.parse(approvalId);
  const rows = database
    .query(
      "SELECT id, approvalId, sequence, occurredAt, actor, eventJson FROM candidateReviewEvents WHERE approvalId=?1 ORDER BY sequence;",
    )
    .all(id);
  const parsed = rows.map((value) => {
    const row = recordRow(value);
    const event = CandidateReviewEventSchema.parse({
      id: row.id,
      approvalId: row.approvalId,
      sequence: row.sequence,
      occurredAt: row.occurredAt,
      actor: row.actor,
      event: persistedJson(row.eventJson),
    });
    if (event.actor !== row.actor || canonicalJson(event.event) !== row.eventJson) {
      throw new TypeError("persisted CandidateReviewEvent stream is not canonical");
    }
    return event;
  });
  // P6 §38.2: exact Approval identity, contiguous sequence and unique ids are
  // owned by A's pure stream orderer, not a second storage-side decision.
  return orderedCandidateReviewEvents(id, parsed);
};

// Call inside the existing owning WorkItem transaction. The append fences the
// canonical terminal classification at the actual writer: a fresh id with the
// next sequence cannot reopen a stream closed by ACCEPT, VERIFIED or
// REANALYSIS_REQUESTED. FK and UNIQUE remain enforced by SQL; the appended
// event is read back before the owning transaction may commit.
export const storeCandidateReviewEvent = (database: Database, input: CandidateReviewEvent): void => {
  const event = CandidateReviewEventSchema.parse(input);
  const history = loadCandidateReviewEvents(database, event.approvalId);
  if (
    event.sequence !== history.length + 1 ||
    (history.length === 0) !== (event.event.tag === "OPENED") ||
    history.some((entry) => entry.id === event.id || candidateReviewEventIsTerminal(entry.event.tag))
  ) {
    throw new TypeError("CandidateReviewEvent append identity or sequence conflict");
  }
  const eventJson = canonicalJson(event.event);
  database
    .query(
      "INSERT INTO candidateReviewEvents(id, approvalId, sequence, occurredAt, actor, eventJson) VALUES (?1,?2,?3,?4,?5,?6);",
    )
    .run(event.id, event.approvalId, event.sequence, event.occurredAt, event.actor, eventJson);
  const stored = loadCandidateReviewEvents(database, event.approvalId);
  if (stored.length !== history.length + 1 || canonicalJson(stored.at(-1)) !== canonicalJson(event)) {
    throw new TypeError("CandidateReviewEvent append readback differs");
  }
};

export const storeRun = (database: Database, run: Run): void => {
  const value = RunSchema.parse(run);
  database
    .query(
      `INSERT INTO runs(
        id, workItemId, executionTaskId, stage, mode, role, triggerEventId, status,
        attempt, baselineCommit, contextHash, providerSessionId, terminalClassification,
        startedAt, endedAt
      ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15);`,
    )
    .run(
      value.id,
      value.workItemId,
      value.executionTaskId,
      value.stage,
      value.mode,
      value.role,
      value.triggerEventId,
      value.status,
      value.attempt,
      value.baselineCommit,
      value.contextHash,
      value.providerSessionId,
      value.terminalClassification,
      value.startedAt,
      value.endedAt,
    );
};

export const updateStoredRun = (database: Database, run: Run): void => {
  const value = RunSchema.parse(run);
  const result = database
    .query(
      "UPDATE runs SET status=?2, providerSessionId=?3, terminalClassification=?4, endedAt=?5, contextHash=?6 WHERE id=?1 AND historicalProvenanceSha256 IS NULL;",
    )
    .run(
      value.id,
      value.status,
      value.providerSessionId,
      value.terminalClassification,
      value.endedAt,
      value.contextHash,
    );
  if (result.changes !== 1) throw new TypeError("Run update requires a current writable Run");
};

export const loadTaskStatesForApproval = (
  database: Database,
  approvalId: ApprovalId,
): readonly (readonly [ExecutionTaskId, ExecutionTaskState])[] =>
  database
    .query("SELECT id, state FROM executionTasks WHERE approvalId = ?1 ORDER BY planTaskId, id;")
    .all(ApprovalIdSchema.parse(approvalId))
    .map((value) => {
      const row = recordRow(value);
      return [ExecutionTaskIdSchema.parse(row.id), ExecutionTaskStateSchema.parse(row.state)] as const;
    });

export const findArtifactSnapshot = (database: Database, artifact: Omit<ArtifactRef, "id">): ArtifactRef | null => {
  const row = database
    .query(
      `${artifactSelect} WHERE workItemId=?1 AND repositoryPath=?2 AND role=?3 AND
       ((authorityLayer IS NULL AND ?4 IS NULL) OR authorityLayer=?4) AND sha256=?5 AND
       ((gitCommit IS NULL AND ?6 IS NULL) OR gitCommit=?6) AND orderSourceJson IS ?7
       ORDER BY id LIMIT 1;`,
    )
    .get(
      artifact.workItemId,
      artifact.repositoryPath,
      artifact.role,
      artifact.authorityLayer,
      artifact.sha256,
      artifact.gitCommit,
      artifact.orderSource === undefined ? null : canonicalJson(artifact.orderSource),
    );
  return row === null ? null : parseArtifactRow(row);
};

export const storeArtifact = (database: Database, artifact: ArtifactRef): void => {
  const value = ArtifactRefSchema.parse(artifact);
  database
    .query(
      "INSERT INTO artifactRefs(id, workItemId, repositoryPath, role, authorityLayer, sha256, gitCommit, orderSourceJson) VALUES (?1,?2,?3,?4,?5,?6,?7,?8);",
    )
    .run(
      value.id,
      value.workItemId,
      value.repositoryPath,
      value.role,
      value.authorityLayer,
      value.sha256,
      value.gitCommit,
      value.orderSource === undefined ? null : canonicalJson(value.orderSource),
    );
};

const parseArtifactDependencyEdge = (value: unknown): readonly [ArtifactRefId, ArtifactRefId] => {
  const row = recordRow(value);
  return [ArtifactRefIdSchema.parse(row.artifactRefId), ArtifactRefIdSchema.parse(row.dependsOnArtifactRefId)];
};

export const loadArtifactDependencyEdges = (database: Database): readonly (readonly [ArtifactRefId, ArtifactRefId])[] =>
  database
    .query("SELECT artifactRefId, dependsOnArtifactRefId FROM artifactDependencies;")
    .all()
    .map(parseArtifactDependencyEdge);

export const loadArtifactDependencyEdgesForOwners = (
  database: Database,
  ownerIds: readonly ArtifactRefId[],
): readonly (readonly [ArtifactRefId, ArtifactRefId])[] => {
  if (ownerIds.length === 0) return [];
  const canonicalIds = ownerIds.map((id) => ArtifactRefIdSchema.parse(id));
  return database
    .query(
      "SELECT artifactRefId, dependsOnArtifactRefId FROM artifactDependencies WHERE artifactRefId IN (" +
        canonicalIds.map(() => "?").join(",") +
        ");",
    )
    .all(...canonicalIds)
    .map(parseArtifactDependencyEdge);
};

export const storeArtifactDependency = (
  database: Database,
  artifactRefId: ArtifactRefId,
  dependsOnArtifactRefId: ArtifactRefId,
): void => {
  database
    .query("INSERT OR IGNORE INTO artifactDependencies(artifactRefId, dependsOnArtifactRefId) VALUES (?1,?2);")
    .run(ArtifactRefIdSchema.parse(artifactRefId), ArtifactRefIdSchema.parse(dependsOnArtifactRefId));
};

export const nextRunAttempt = (
  database: Database,
  workItemId: WorkItemId,
  stage: WorkStage,
  executionTaskId: ExecutionTaskId | null,
): number => {
  const value =
    executionTaskId === null
      ? queryIntegerScalar(
          database,
          "SELECT coalesce(max(attempt), 0) AS value FROM runs WHERE workItemId=?1 AND stage=?2 AND executionTaskId IS NULL;",
          "value",
          WorkItemIdSchema.parse(workItemId),
          stage,
        )
      : queryIntegerScalar(
          database,
          "SELECT coalesce(max(attempt), 0) AS value FROM runs WHERE executionTaskId=?1;",
          "value",
          ExecutionTaskIdSchema.parse(executionTaskId),
        );
  return value + 1;
};

const insertWorkItemRows = (database: Database, value: WorkItem): void => {
  database
    .query(
      "INSERT INTO workItems(id, projectId, repositoryRoot, title, origin, stage, status, outcome, concernIdsJson, archived, createdAt) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11);",
    )
    .run(
      value.id,
      value.projectId,
      value.repositoryRoot,
      value.title,
      value.origin,
      value.stage,
      value.status,
      value.outcome,
      canonicalJson(value.concernIds),
      value.archived ? 1 : 0,
      value.createdAt,
    );
  database
    .query(
      "INSERT INTO workItemSources(workItemId, schemaId, sourcePath, sourceSha256, derivedFromWorkItemId) VALUES (?1,?2,?3,?4,?5);",
    )
    .run(value.id, value.schemaId, value.sourcePath, value.sourceSha256, value.derivedFromWorkItemId);
};

export const storeWorkItem = (database: Database, workItem: WorkItem): void => {
  const value = WorkItemSchema.parse(workItem);
  database.transaction(() => insertWorkItemRows(database, value))();
};

export const updateWorkItemSourceProjection = (database: Database, workItem: WorkItem): void => {
  const value = WorkItemSchema.parse(workItem);
  database.transaction(() => {
    database
      .query(
        "UPDATE workItems SET projectId=?2, repositoryRoot=?3, title=?4, origin=?5, stage=?6, status=?7, outcome=?8, concernIdsJson=?9, archived=?10 WHERE id=?1;",
      )
      .run(
        value.id,
        value.projectId,
        value.repositoryRoot,
        value.title,
        value.origin,
        value.stage,
        value.status,
        value.outcome,
        canonicalJson(value.concernIds),
        value.archived ? 1 : 0,
      );
    database
      .query(
        "UPDATE workItemSources SET schemaId=?2, sourcePath=?3, sourceSha256=?4, derivedFromWorkItemId=?5 WHERE workItemId=?1;",
      )
      .run(value.id, value.schemaId, value.sourcePath, value.sourceSha256, value.derivedFromWorkItemId);
  })();
};

export const updateWorkItemArchivedProjection = (
  database: Database,
  workItemId: WorkItemId,
  archived: boolean,
): WorkItem => {
  database
    .query("UPDATE workItems SET archived=?2 WHERE id=?1;")
    .run(WorkItemIdSchema.parse(workItemId), archived ? 1 : 0);
  return loadWorkItem(database, workItemId);
};

export const loadWorkItemSourceProjection = (
  database: Database,
  workItemId: WorkItemId,
): Readonly<{
  schemaId: WorkItemSchemaId;
  sourcePath: WorkItemSourcePath;
  sourceSha256: Sha256;
  derivedFromWorkItemId: WorkItemId | null;
}> => {
  const row = database
    .query("SELECT schemaId, sourcePath, sourceSha256, derivedFromWorkItemId FROM workItemSources WHERE workItemId=?1;")
    .get(WorkItemIdSchema.parse(workItemId));
  if (row === null) throw new TypeError("WorkItem source projection does not exist");
  const value = recordRow(row);
  return {
    schemaId: WorkItemSchemaIdSchema.parse(value.schemaId),
    sourcePath: WorkItemSourcePathSchema.parse(value.sourcePath),
    sourceSha256: Sha256Schema.parse(value.sourceSha256),
    derivedFromWorkItemId:
      value.derivedFromWorkItemId === null ? null : WorkItemIdSchema.parse(value.derivedFromWorkItemId),
  };
};

export const updateWorkItemLifecycle = (
  database: Database,
  workItemId: WorkItemId,
  state: Readonly<Pick<WorkItem, "stage" | "status" | "outcome">>,
): void => {
  database
    .query("UPDATE workItems SET stage=?2, status=?3, outcome=?4 WHERE id=?1;")
    .run(WorkItemIdSchema.parse(workItemId), state.stage, state.status, state.outcome);
};

export const storeApproval = (database: Database, approval: Approval): void => {
  const value = ApprovalSchema.parse(approval);
  database
    .query(
      "INSERT INTO approvals(id, workItemId, baselineCommit, packageHash, planArtifactRefId, r3ArtifactRefId, sourceSha256, approvedBy, approvedAt) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9);",
    )
    .run(
      value.id,
      value.workItemId,
      value.baselineCommit,
      value.packageHash,
      value.planArtifactRefId,
      value.r3ArtifactRefId,
      value.sourceSha256,
      value.approvedBy,
      value.approvedAt,
    );
};

export const storeExecutionTask = (database: Database, task: ExecutionTask): void => {
  const value = ExecutionTaskSchema.parse(task);
  database
    .query("INSERT INTO executionTasks(id, approvalId, planTaskId, state) VALUES (?1,?2,?3,?4);")
    .run(value.id, value.approvalId, value.planTaskId, value.state);
};

export const setExecutionTaskState = (
  database: Database,
  executionTaskId: ExecutionTaskId,
  state: ExecutionTaskState,
): void => {
  database
    .query("UPDATE executionTasks SET state=?2 WHERE id=?1;")
    .run(ExecutionTaskIdSchema.parse(executionTaskId), ExecutionTaskStateSchema.parse(state));
};

export const blockExecutionTasksForApproval = (database: Database, approvalId: ApprovalId): void => {
  const preserved = [...successfulTaskStates];
  database
    .query(
      `UPDATE executionTasks SET state='BLOCKED' WHERE approvalId=?1 AND state NOT IN (${preserved.map((_, index) => `?${index + 2}`).join(",")});`,
    )
    .run(ApprovalIdSchema.parse(approvalId), ...preserved);
};

export const loadRunningExecutionTaskLinks = (
  database: Database,
): readonly (readonly [ExecutionTaskId, ApprovalId, WorkItemId])[] =>
  database
    .query(
      `SELECT et.id AS taskId, et.approvalId AS approvalId, a.workItemId AS workItemId
       FROM executionTasks et
       JOIN approvals a ON a.id=et.approvalId
       JOIN workItems w ON w.id=a.workItemId
       WHERE et.state='RUNNING' AND w.stage='EXECUTION' AND w.status='ACTIVE'
         AND a.id=(SELECT current.id FROM approvals current
                   WHERE current.workItemId=a.workItemId
                   ORDER BY current.approvedAt DESC, current.id DESC LIMIT 1)
       ORDER BY a.approvedAt, a.id, et.planTaskId, et.id;`,
    )
    .all()
    .map((value) => {
      const row = recordRow(value);
      return [
        ExecutionTaskIdSchema.parse(row.taskId),
        ApprovalIdSchema.parse(row.approvalId),
        WorkItemIdSchema.parse(row.workItemId),
      ] as const;
    });

// Owner lookup for transient drives whose task is no longer RUNNING but whose
// effects have not settled. No new persisted facts; this only reads the
// existing task/Approval links.
export const loadExecutionTaskOwners = (database: Database): readonly (readonly [ExecutionTaskId, WorkItemId])[] =>
  database
    .query(
      `SELECT et.id AS taskId, a.workItemId AS workItemId
       FROM executionTasks et
       JOIN approvals a ON a.id=et.approvalId;`,
    )
    .all()
    .map((value) => {
      const row = recordRow(value);
      return [ExecutionTaskIdSchema.parse(row.taskId), WorkItemIdSchema.parse(row.workItemId)] as const;
    });

export const countRunningExecutionTasks = (database: Database): number =>
  queryIntegerScalar(database, "SELECT count(*) AS value FROM executionTasks WHERE state='RUNNING';", "value");

export const reconstructExecutionTask = (
  database: Database,
  executionTaskId: ExecutionTaskId,
  signedPlanBytes: Uint8Array,
): ExecutionTask => {
  const row = database
    .query("SELECT approvalId FROM executionTasks WHERE id = ?1;")
    .get(ExecutionTaskIdSchema.parse(executionTaskId));
  if (row === null) throw new TypeError("execution task does not exist");
  const approvalId = ApprovalIdSchema.parse(recordRow(row).approvalId);
  const task = reconstructExecutionTasksForApproval(database, approvalId, signedPlanBytes).find(
    (value) => value.id === executionTaskId,
  );
  if (task === undefined) throw new TypeError("execution task does not exist");
  return task;
};

// One exact signed PLAN and one persisted membership observation per Approval.
export const reconstructExecutionTasksForApproval = (
  database: Database,
  approvalId: ApprovalId,
  signedPlanBytes: Uint8Array,
): readonly ExecutionTask[] => {
  const approval = loadApproval(database, approvalId);
  const planArtifact = loadArtifact(database, approval.planArtifactRefId);

  if (
    planArtifact.role !== "PLAN" ||
    planArtifact.workItemId !== approval.workItemId ||
    planArtifact.gitCommit !== approval.baselineCommit
  ) {
    throw new TypeError("Approval PLAN ArtifactRef is not valid at the approval baseline");
  }
  if (sha256(signedPlanBytes) !== planArtifact.sha256) {
    throw new TypeError("signed PLAN bytes do not match Approval.planArtifactRefId");
  }

  const block = admitSignedTaskBlockForSchema(
    loadWorkItem(database, approval.workItemId).schemaId,
    parseSignedTaskBlockFromPlan(signedPlanBytes),
  );
  const rows = database
    .query("SELECT id, planTaskId, state FROM executionTasks WHERE approvalId = ?1 ORDER BY planTaskId, id;")
    .all(approval.id)
    .map(recordRow);
  const idByPlanTaskId = new Map<string, ExecutionTaskId>();
  for (const row of rows) {
    if (typeof row.planTaskId !== "string") {
      throw new TypeError("persisted execution task planTaskId must be text");
    }
    if (idByPlanTaskId.has(row.planTaskId)) {
      throw new TypeError("duplicate materialized plan task identity");
    }
    idByPlanTaskId.set(row.planTaskId, ExecutionTaskIdSchema.parse(row.id));
  }

  if (idByPlanTaskId.size !== block.tasks.length || block.tasks.some((task) => !idByPlanTaskId.has(task.id))) {
    throw new TypeError("materialized execution tasks do not match signed PLAN membership");
  }

  return rows.map((row) => {
    const planTaskId = row.planTaskId;
    const definition = block.tasks.find((task) => task.id === planTaskId);
    if (definition === undefined) throw new TypeError("execution task planTaskId is absent from the signed PLAN");
    return ExecutionTaskSchema.parse({
      id: ExecutionTaskIdSchema.parse(row.id),
      approvalId,
      planTaskId,
      objective: definition.objective,
      dependsOn: definition.dependsOn.map((dependency) => {
        const id = idByPlanTaskId.get(dependency);
        if (!id) throw new TypeError(`missing materialized dependency task ${dependency}`);
        return id;
      }),
      scope: definition.scope,
      exclusions: definition.exclusions,
      acceptanceRefs: definition.acceptanceRefs,
      changeSurface: definition.changeSurface,
      gateIds: definition.gateIds,
      // §40/§13: carry the additive signed carriers from the verified PLAN
      // block unchanged; a block predating them keeps them absent. No new
      // column, migration or parallel representation is introduced.
      ...(definition.operationIds === undefined ? {} : { operationIds: definition.operationIds }),
      ...(definition.criterionProofs === undefined ? {} : { criterionProofs: definition.criterionProofs }),
      authorityRefs: definition.authorityRefs,
      concernIds: definition.concernIds,
      state: ExecutionTaskStateSchema.parse(row.state),
    });
  });
};
