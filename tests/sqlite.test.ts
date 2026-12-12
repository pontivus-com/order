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

const runScenario = (
  name: string,
  root: string,
  allowFailure = false,
  ...args: string[]
): { stdout: string; stderr: string; status: number | null } => {
  const result = spawnSync("bun", [join(process.cwd(), "tests", "sqlite-scenarios.ts"), name, root, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env },
  });
  if (!allowFailure && result.status !== 0) {
    throw new Error(result.stderr);
  }
  return { stdout: result.stdout, stderr: result.stderr, status: result.status };
};

// Actual predecessor v4 DDL, captured from 7c686470756d35a52ea5f13ffaeaef872f63b231:src/shell/sqlite.ts.
 // Test-only frozen fixture: never manufacture a v4 migration input by
 // relabeling a v5 DB. Current production schema stays owned by sqlite.ts.
const predecessorV4Schema = "\nCREATE TABLE workItems (\n  id TEXT PRIMARY KEY,\n  projectId TEXT NOT NULL,\n  repositoryRoot TEXT NOT NULL,\n  title TEXT NOT NULL,\n  origin TEXT NOT NULL,\n  stage TEXT NOT NULL,\n  status TEXT NOT NULL,\n  outcome TEXT,\n  concernIdsJson TEXT NOT NULL CHECK (json_valid(concernIdsJson)),\n  archived INTEGER NOT NULL CHECK (archived IN (0, 1)),\n  createdAt TEXT NOT NULL\n) STRICT;\n\nCREATE TABLE artifactRefs (\n  id TEXT PRIMARY KEY,\n  workItemId TEXT NOT NULL REFERENCES workItems(id),\n  repositoryPath TEXT NOT NULL,\n  role TEXT NOT NULL,\n  authorityLayer TEXT,\n  sha256 TEXT NOT NULL,\n  gitCommit TEXT\n) STRICT;\n\nCREATE INDEX artifactRefs_workItemId ON artifactRefs(workItemId);\n\nCREATE TABLE artifactDependencies (\n  artifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),\n  dependsOnArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),\n  PRIMARY KEY (artifactRefId, dependsOnArtifactRefId),\n  CHECK (artifactRefId <> dependsOnArtifactRefId)\n) STRICT;\n\nCREATE TABLE approvals (\n  id TEXT PRIMARY KEY,\n  workItemId TEXT NOT NULL REFERENCES workItems(id),\n  baselineCommit TEXT NOT NULL,\n  packageHash TEXT NOT NULL,\n  planArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),\n  r3ArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),\n  sourceSha256 TEXT NOT NULL,\n  approvedBy TEXT NOT NULL,\n  approvedAt TEXT NOT NULL\n) STRICT;\n\nCREATE UNIQUE INDEX approvals_packageHash ON approvals(packageHash);\n\nCREATE TABLE workItemSources (\n  workItemId TEXT PRIMARY KEY REFERENCES workItems(id),\n  schemaId TEXT NOT NULL,\n  sourcePath TEXT NOT NULL,\n  sourceSha256 TEXT NOT NULL,\n  derivedFromWorkItemId TEXT\n) STRICT;\n\nCREATE TABLE executionTasks (\n  id TEXT PRIMARY KEY,\n  approvalId TEXT NOT NULL REFERENCES approvals(id),\n  planTaskId TEXT NOT NULL,\n  state TEXT NOT NULL,\n  UNIQUE (approvalId, planTaskId)\n) STRICT;\n\nCREATE INDEX executionTasks_state ON executionTasks(state);\n\nCREATE TABLE runs (\n  id TEXT PRIMARY KEY,\n  workItemId TEXT NOT NULL REFERENCES workItems(id),\n  executionTaskId TEXT REFERENCES executionTasks(id),\n  stage TEXT NOT NULL,\n  mode TEXT NOT NULL,\n  role TEXT NOT NULL,\n  triggerEventId TEXT REFERENCES runEvents(id),\n  status TEXT NOT NULL,\n  attempt INTEGER NOT NULL CHECK (attempt >= 1),\n  baselineCommit TEXT NOT NULL,\n  contextHash TEXT NOT NULL,\n  providerSessionId TEXT,\n  terminalClassification TEXT,\n  startedAt TEXT NOT NULL,\n  endedAt TEXT\n) STRICT;\n\nCREATE INDEX runs_workItemId ON runs(workItemId);\nCREATE INDEX runs_executionTaskId ON runs(executionTaskId);\n\nCREATE TABLE runEvents (\n  id TEXT PRIMARY KEY,\n  runId TEXT NOT NULL REFERENCES runs(id),\n  sequence INTEGER NOT NULL CHECK (sequence >= 1),\n  occurredAt TEXT NOT NULL,\n  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)),\n  UNIQUE (runId, sequence)\n) STRICT;\n\nCREATE TABLE candidateReviewEvents (\n  id TEXT PRIMARY KEY,\n  approvalId TEXT NOT NULL REFERENCES approvals(id),\n  sequence INTEGER NOT NULL CHECK (sequence >= 1),\n  occurredAt TEXT NOT NULL,\n  actor TEXT CHECK (actor IS NULL OR length(trim(actor)) > 0),\n  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)),\n  UNIQUE (approvalId, sequence)\n) STRICT;\n\n";

describe("SQLite shell", () => {
  it("creates and reopens exact schema version 5 with required effective PRAGMAs", () => {
    const root = tempDir();
    const result = runScenario("schema-v5", root);
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.first.version).toBe(6);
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
    expect(parsed.reopenedVersion).toBe(6);
    expect(parsed.first.workItemColumns).toContain("archived");
  });

  it("persists exact Acceptance events per Approval and rolls back the owning transaction", () => {
    const root = tempDir();
    const result = runScenario("acceptance-rollback", root);
    expect(JSON.parse(result.stdout.trim())).toEqual({
      gap:true, wrongFirst:true, duplicateOpening:true, foreignApproval:true, duplicateId:true, wrongActor:true, rollback:true,
      unchangedTitle:"title", afterRollback:["review_00000000-0000-4000-8000-000000000001"],
      history:["review_00000000-0000-4000-8000-000000000001","review_00000000-0000-4000-8000-000000000003"],
      other:["review_00000000-0000-4000-8000-000000000002"], corruptRejected:true,
    });
  });

  it("keeps committed SQLite state after a real transaction rollback", () => {
    const root = tempDir();
    const result = runScenario("committed-rollback", root);
    expect(JSON.parse(result.stdout.trim())).toEqual({
      rolledBack: true,
      afterRollback: "committed",
      afterReopen: "committed",
    });
  });

  it("reads distinct v1 WorkItem repository roots as installer migration evidence", () => {
    const root = tempDir();
    const result = runScenario("v1-roots", root);
    expect(JSON.parse(result.stdout.trim())).toEqual({
      roots: ["/workspace/a", "/workspace/b"],
      version: 1,
    });
  });

  it("archives legacy v1 state for installer update and restores it on rollback", () => {
    const root = tempDir();
    const result = runScenario("v1-archive-rollback", root);
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.archiveDatabase).toContain(".legacy-v1.");
    expect(parsed.currentVersion).toBe(6);
    expect(parsed.restoredVersion).toBe(1);
    expect(parsed.sentinel).toBe("legacy");
  });

  it("migrates v2 source paths and lifecycle state in place while preserving runtime history", () => {
    const root = tempDir();
    const result = runScenario("v2-migrate", root);
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.version).toBe(6);
    expect(parsed.sourcePath).toBe(
      "docs/order/work-items/work_11111111-1111-4111-8111-111111111111/work-request.md",
    );
    expect(parsed.lifecycle).toEqual({ stage: "R1", status: "ACTIVE", outcome: null, archived: 1 });
    expect(parsed.runCount).toBe(1);
    expect(parsed.archive).toContain(".legacy-v2.");
  });

  it("refuses v2 migration preflight while post-signoff execution is active", () => {
    const root = tempDir();
    const result = runScenario("v2-preflight-active", root, true);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("prohibited while post-signoff execution is active");
  });

  it("archives a stopped v3 candidate, migrates additively, preserves legacy completion and restores exact original", () => {
    const root = tempDir();
    const result = runScenario("v3-candidate", root);
    expect(JSON.parse(result.stdout.trim())).toEqual({
      ordinaryRejected: true, preserved: true, events: 0, version: 6, restored: true,
    });
  });

  it("T05 migrates actual predecessor v4 schema with mixed lifecycle, signed closure and interrupted adoption; rollback restores exact bytes", () => {
    const root = tempDir();
    const result = runScenario("v4-mixed", root, false, predecessorV4Schema);
    expect(JSON.parse(result.stdout.trim())).toEqual({runtimeRejected:true,rowsPreserved:true,version:6,nullSources:3,
      legacyOmitted:true,integrity:"ok",foreignKeys:[],reviewCount:1,samePackage:true,restored:true,restoredVersion:4,restoredRows:true});
  });

  it("rejects unsupported schema versions", () => {
    const root = tempDir();
    const result = runScenario("unsupported-version", root, true);
    expect(result.status).not.toBe(0);
  });

  it("reconstructs ExecutionTask semantics from the signed PLAN instead of persistence copies", () => {
    const root = tempDir();
    const plan = `# plan

\`\`\`order-tasks
{"version":1,"tasks":[{"id":"T1","objective":"first","dependsOn":[],"scope":["src/a.ts"],"exclusions":[],"acceptanceRefs":[],"changeSurface":["src/a.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["core"]},{"id":"T2","objective":"second","dependsOn":["T1"],"scope":["src/b.ts"],"exclusions":[],"acceptanceRefs":[],"changeSurface":["src/b.ts"],"gateIds":["test"],"authorityRefs":[],"concernIds":["core"]}]}
\`\`\`
`;
    const result = runScenario("task-semantics", root, false, plan);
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
    const result = runScenario("tasks-block-invalid", "", true);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("signed PLAN must contain exactly one order-tasks block");
  });

});
