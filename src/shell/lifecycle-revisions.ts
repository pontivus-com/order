import type { Database } from "bun:sqlite";
import {
  ArtifactRefIdSchema,
  type ArtifactRefId,
  LifecycleArtifactRefSchema,
  type LifecycleArtifactRef,
  type LifecycleRole,
  type WorkItemId,
  type WorkItemSchemaId,
} from "../core/contracts.ts";
import { priorStagesForStage } from "../core/governance.ts";
import {
  decodeLifecycleContent,
  encodeLifecycleContent,
  type LifecycleContent,
  SourceContentSchema,
} from "../core/lifecycle-content.ts";
import { sha256Text } from "./runtime.ts";

export const lifecycleSchemaSql = `
CREATE TABLE artifactContents (
  artifactRefId TEXT PRIMARY KEY REFERENCES artifactRefs(id),
  baseArtifactRefId TEXT REFERENCES artifactRefs(id),
  contentJson TEXT NOT NULL CHECK (json_valid(contentJson))
) STRICT;

CREATE TABLE lifecycleHeads (
  workItemId TEXT NOT NULL REFERENCES workItems(id),
  role TEXT NOT NULL CHECK (role IN ('SOURCE','R1','R2','DESIGN','PLAN','R3')),
  artifactRefId TEXT NOT NULL,
  PRIMARY KEY (workItemId,role),
  FOREIGN KEY (workItemId,role,artifactRefId) REFERENCES artifactRefs(workItemId,role,id)
) STRICT;

CREATE TRIGGER noRefUpdate BEFORE UPDATE ON artifactRefs BEGIN SELECT RAISE(ABORT,'immutable reference'); END;
CREATE TRIGGER noRefDelete BEFORE DELETE ON artifactRefs BEGIN SELECT RAISE(ABORT,'immutable reference'); END;
CREATE TRIGGER noRefReplace BEFORE INSERT ON artifactRefs
WHEN EXISTS (SELECT 1 FROM artifactRefs WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'immutable reference'); END;

CREATE TRIGGER sealContent BEFORE INSERT ON artifactContents
WHEN EXISTS (SELECT 1 FROM artifactContents WHERE artifactRefId=NEW.artifactRefId)
OR NOT EXISTS (
  SELECT 1 FROM artifactRefs r WHERE r.id=NEW.artifactRefId AND r.repositoryPath IS NULL
  AND (NEW.baseArtifactRefId IS NULL OR EXISTS (
    SELECT 1 FROM artifactRefs b JOIN artifactContents c ON c.artifactRefId=b.id
    WHERE b.id=NEW.baseArtifactRefId AND b.workItemId=r.workItemId AND b.role=r.role
  ))
)
BEGIN SELECT RAISE(ABORT,'invalid or sealed revision'); END;
CREATE TRIGGER noContentUpdate BEFORE UPDATE ON artifactContents BEGIN SELECT RAISE(ABORT,'immutable content'); END;
CREATE TRIGGER noContentDelete BEFORE DELETE ON artifactContents BEGIN SELECT RAISE(ABORT,'immutable content'); END;

CREATE TRIGGER addDependency BEFORE INSERT ON artifactDependencies
WHEN EXISTS (SELECT 1 FROM artifactContents WHERE artifactRefId=NEW.artifactRefId)
OR NOT EXISTS (
  SELECT 1 FROM artifactRefs r JOIN artifactRefs d ON d.workItemId=r.workItemId
  WHERE r.id=NEW.artifactRefId AND d.id=NEW.dependsOnArtifactRefId
    AND r.repositoryPath IS NULL AND (d.repositoryPath IS NOT NULL OR EXISTS (
      SELECT 1 FROM artifactContents WHERE artifactRefId=d.id
    ))
)
BEGIN SELECT RAISE(ABORT,'invalid or sealed dependency'); END;
CREATE TRIGGER noDependencyUpdate BEFORE UPDATE ON artifactDependencies BEGIN SELECT RAISE(ABORT,'immutable dependency'); END;
CREATE TRIGGER noDependencyDelete BEFORE DELETE ON artifactDependencies BEGIN SELECT RAISE(ABORT,'immutable dependency'); END;
`;

const selectedId = (db: Database, workItemId: WorkItemId, role: LifecycleRole): ArtifactRefId | null => {
  const row = db
    .query<{ artifactRefId: string }, [string, string]>(
      "SELECT artifactRefId FROM lifecycleHeads WHERE workItemId=?1 AND role=?2",
    )
    .get(workItemId, role);
  return row === null ? null : ArtifactRefIdSchema.parse(row.artifactRefId);
};

const readRevision = (db: Database, id: ArtifactRefId, closure: Map<LifecycleRole, ArtifactRefId>) => {
  const row = db
    .query<LifecycleArtifactRef & { contentJson: string; baseArtifactRefId: string | null }, [string]>(
      `SELECT r.id,r.workItemId,r.role,r.sha256,c.baseArtifactRefId,c.contentJson
     FROM artifactRefs r JOIN artifactContents c ON c.artifactRefId=r.id WHERE r.id=?1`,
    )
    .get(ArtifactRefIdSchema.parse(id));
  if (!row) throw new TypeError("Missing lifecycle revision");
  const { contentJson, baseArtifactRefId, ...fields } = row;
  const ref = LifecycleArtifactRefSchema.parse(fields);
  const previous = closure.get(ref.role);
  if (previous !== undefined && previous !== id) throw new TypeError("Conflicting lifecycle dependency");
  closure.set(ref.role, id);
  const dependencies = db
    .query<{ id: string }, [string]>(
      "SELECT dependsOnArtifactRefId AS id FROM artifactDependencies WHERE artifactRefId=?1 ORDER BY id",
    )
    .all(id)
    .map((edge) => ArtifactRefIdSchema.parse(edge.id));
  const schema = dependencySchema(db, ref, dependencies, closure);
  const content = decodeLifecycleContent(ref.role, schema, contentJson);
  if (encodeLifecycleContent(ref.role, schema, content) !== contentJson || sha256Text(contentJson) !== ref.sha256)
    throw new TypeError("Invalid lifecycle revision encoding or digest");
  return {
    ref,
    baseArtifactRefId: ArtifactRefIdSchema.nullable().parse(baseArtifactRefId),
    content,
    dependencies,
    schemaId: schema,
  };
};

function dependencySchema(
  db: Database,
  ref: LifecycleArtifactRef,
  dependencies: readonly ArtifactRefId[],
  closure: Map<LifecycleRole, ArtifactRefId>,
): WorkItemSchemaId | undefined {
  const required = new Set<LifecycleRole>(ref.role === "SOURCE" ? [] : ["SOURCE", ...priorStagesForStage(ref.role)]);
  let schema: WorkItemSchemaId | undefined;
  const lookup = db.query<{ workItemId: string; role: LifecycleRole; repositoryPath: string | null }, [string]>(
    "SELECT workItemId,role,repositoryPath FROM artifactRefs WHERE id=?1",
  );
  for (const id of dependencies) {
    const dependency = lookup.get(id);
    if (!dependency || dependency.workItemId !== ref.workItemId) throw new TypeError("Missing or foreign dependency");
    if (dependency.repositoryPath !== null) continue;
    if (!required.delete(dependency.role)) throw new TypeError("Unexpected or duplicate upstream lifecycle role");
    const upstream = readRevision(db, id, closure);
    if (dependency.role === "SOURCE") schema = SourceContentSchema.parse(upstream.content).schemaId;
  }
  if (required.size) throw new TypeError("Incomplete lifecycle dependencies");
  return schema;
}

export const readLifecycleRevision = (db: Database, id: ArtifactRefId) => readRevision(db, id, new Map());

export const selectedLifecycleRevision = (db: Database, workItemId: WorkItemId, role: LifecycleRole) => {
  const id = selectedId(db, workItemId, role);
  if (id === null) return null;
  const revision = readLifecycleRevision(db, id);
  if (revision.ref.role !== role || revision.ref.workItemId !== workItemId)
    throw new TypeError("Foreign lifecycle selection");
  return revision;
};

export const storeLifecycleRevision = (
  db: Database,
  artifact: LifecycleArtifactRef,
  baseArtifactRefId: ArtifactRefId | null,
  content: LifecycleContent,
  dependencies: readonly ArtifactRefId[],
): void => {
  if (!db.inTransaction) throw new TypeError("Revision persistence requires transaction custody");
  const ref = LifecycleArtifactRefSchema.parse(artifact);
  const schema = dependencySchema(db, ref, dependencies, new Map());
  const text = encodeLifecycleContent(ref.role, schema, content);
  if (sha256Text(text) !== ref.sha256) throw new TypeError("Lifecycle content digest mismatch");
  db.query("INSERT INTO artifactRefs(id,workItemId,role,sha256) VALUES (?1,?2,?3,?4)").run(
    ref.id,
    ref.workItemId,
    ref.role,
    ref.sha256,
  );
  const edge = db.query("INSERT INTO artifactDependencies(artifactRefId,dependsOnArtifactRefId) VALUES (?1,?2)");
  for (const id of dependencies) edge.run(ref.id, id);
  db.query("INSERT INTO artifactContents(artifactRefId,baseArtifactRefId,contentJson) VALUES (?1,?2,?3)").run(
    ref.id,
    baseArtifactRefId,
    text,
  );
  readLifecycleRevision(db, ref.id);
};

export const selectLifecycleRevision = (
  db: Database,
  artifact: LifecycleArtifactRef,
  expectedBase: ArtifactRefId | null,
): void => {
  if (!db.inTransaction) throw new TypeError("Revision selection requires transaction custody");
  const ref = LifecycleArtifactRefSchema.parse(artifact);
  const closure = new Map<LifecycleRole, ArtifactRefId>();
  const revision = readRevision(db, ref.id, closure);
  if (
    revision.ref.workItemId !== ref.workItemId ||
    revision.ref.role !== ref.role ||
    revision.ref.sha256 !== ref.sha256 ||
    revision.baseArtifactRefId !== expectedBase
  )
    throw new TypeError("Lifecycle candidate identity mismatch");
  for (const [role, id] of closure) {
    if (role !== ref.role && selectedId(db, ref.workItemId, role) !== id)
      throw new TypeError("Stale upstream selection");
  }
  if (ref.role === "SOURCE") {
    const { projectId } = SourceContentSchema.parse(revision.content);
    if (!db.query("SELECT 1 FROM workItems WHERE id=?1 AND projectId=?2").get(ref.workItemId, projectId))
      throw new TypeError("Foreign SOURCE project");
  }
  const result =
    expectedBase === null
      ? db
          .query("INSERT INTO lifecycleHeads(workItemId,role,artifactRefId) VALUES (?1,?2,?3) ON CONFLICT DO NOTHING")
          .run(ref.workItemId, ref.role, ref.id)
      : db
          .query("UPDATE lifecycleHeads SET artifactRefId=?3 WHERE workItemId=?1 AND role=?2 AND artifactRefId=?4")
          .run(ref.workItemId, ref.role, ref.id, expectedBase);
  if (result.changes !== 1) throw new TypeError("Stale lifecycle selection");
};
