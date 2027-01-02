import {expect, test} from "bun:test";
import { Database } from "bun:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeSchema, configureDatabase, loadWorkItem, storeWorkItem, updateWorkItemSourceProjection, withTransaction } from "../src/shell/sqlite.ts";
import {readLifecycleRevision, selectLifecycleRevision, selectedLifecycleRevision, storeLifecycleRevision} from "../src/shell/lifecycle-revisions.ts";
import {decodeLifecycleContent, parseLifecycleContent} from "../src/core/lifecycle-content.ts";
import {createCoordinatorRuntime} from "../src/daemon/runtime.ts";
import {listWorkItems,updateTitle,setArchived} from "../src/daemon/coordinator.ts";
import {createWorkItemFromSource,currentWorkItemSource,saveWorkItemSource} from "../src/daemon/work-item-source.ts";

test("SQLite lifecycle preserves title and archive across restart and refuses stale overwrites", async()=>{
  const root=mkdtempSync(join(tmpdir(),"order-title-")), path=join(root,"state.sqlite");
  const config={version:5,repositoryRoots:[process.cwd()],projectReferences:[]} as const;
  let db=new Database(path,{strict:true,create:true});
  try {
    configureDatabase(db); initializeSchema(db);
    const runtime=createCoordinatorRuntime(db,root,{},config);
    const created=await createWorkItemFromSource(runtime,{projectId:"order",schemaId:"change-v3",title:"Original",concernIds:[],body:{outcome:"Preserve me"}});
    const revision=await updateTitle(runtime,created.id,{expectedSourceRevisionId:created.sourceRevisionId,title:"Revised"});
    await setArchived(runtime,created.id,{expectedArchived:false,archived:true});
    db.close(); db=new Database(path,{strict:true}); configureDatabase(db); initializeSchema(db);
    const reopened=createCoordinatorRuntime(db,root,{},config);
    expect(listWorkItems(reopened)).toEqual([]);
    expect(listWorkItems(reopened,true)).toEqual([{...created,title:"Revised",sourceRevisionId:revision.id,archived:true}]);
    await expect(setArchived(reopened,created.id,{expectedArchived:false,archived:true})).rejects.toThrow("archive state changed");
    await setArchived(reopened,created.id,{expectedArchived:true,archived:false});
    await expect(updateTitle(reopened,created.id,{expectedSourceRevisionId:created.sourceRevisionId,title:"Stale"})).rejects.toThrow("Stale or closed SOURCE");
    expect(listWorkItems(reopened)).toEqual([{...created,title:"Revised",sourceRevisionId:revision.id}]);
    expect(readLifecycleRevision(db,created.sourceRevisionId).content).toMatchObject({title:"Original",body:{outcome:"Preserve me"}});
  } finally { db.close(); rmSync(root,{recursive:true,force:true}); }
});

test("SQLite lifecycle accepts exact SOURCE and R1 for four kinds and refuses foreign role content", () => {
  const prose = {narrative: "# Keep  this\n\n  exact.\n"};
  const r1 = {formatVersion: 2, authorityRefs: [], body: prose};
  for (const schemaId of ["change-v3", "defect-v3", "investigation-v2", "audit-v2"] as const) {
    const delivery = schemaId === "change-v3" || schemaId === "defect-v3";
    const body = delivery ? {outcome: "Ship", ...prose} : prose;
    const source = {formatVersion: 2, projectId: "order", schemaId, concernIds: [], title: "Exact", body};
    expect<unknown>(decodeLifecycleContent("SOURCE", schemaId, JSON.stringify(source))).toEqual(source);
    expect<unknown>(parseLifecycleContent("R1", schemaId, r1)).toEqual(r1);
    expect(() => parseLifecycleContent("R1", schemaId, source)).toThrow();
    expect(() => parseLifecycleContent("SOURCE", schemaId, {...source, body: delivery ? prose : {outcome: "Ship"}})).toThrow();
    if (!delivery) expect(() => parseLifecycleContent("DESIGN", schemaId, r1)).toThrow();
  }
  expect(() => decodeLifecycleContent("R1", "change-v3",
    String.raw`{"formatVersion":2,"authorityRefs":[],"body":{"narrative":"a","narr\u0061tive":"b"}}`)).toThrow();
});

const source = {formatVersion: 2, projectId: "order", schemaId: "change-v3", concernIds: [], title: "Initial", body: {outcome: "Exact\n  text"}} as const;
const item = {id: `work_${randomUUID()}`, sourceRevisionId: `artifact_${randomUUID()}`, repositoryRoot: "/tmp/order", projectId: "order",
  origin: "CREATED", title: "Initial", schemaId: "change-v3", stage: "IDEA", status: "ACTIVE", archived: false, concernIds: [],
  outcome: null, derivedFromWorkItemId: null, createdAt: "2026-12-21T12:00:00.000Z"} as const;
const r1 = {body: {narrative: "Original"}, authorityRefs: [], formatVersion: 2} as const;
const ref = {id: `artifact_${randomUUID()}`, role: "R1", workItemId: item.id,
  sha256: "sha256:" + createHash("sha256").update('{"authorityRefs":[],"body":{"narrative":"Original"},"formatVersion":2}').digest("hex")} as const;

function create(path = ":memory:") {
  const db = new Database(path, {strict: true, create: true});
  if (path !== ":memory:") configureDatabase(db);
  else db.exec("PRAGMA foreign_keys=ON");
  initializeSchema(db);
  withTransaction(db, () => storeWorkItem(db, item, source));
  return db;
}

test("SQLite lifecycle keeps proposed content separate and reopens the selected revision with exact history", () => {
  const dir = mkdtempSync(join(tmpdir(), "order-revision-"));
  const path = join(dir, "order.sqlite3");
  let db = create(path);
  try {
    withTransaction(db, () => storeLifecycleRevision(db, ref, null, r1, [item.sourceRevisionId]));
    expect(selectedLifecycleRevision(db,item.id,"R1")).toBeNull();
    expect(readLifecycleRevision(db,ref.id).content).toEqual(r1);
    withTransaction(db, () => selectLifecycleRevision(db,ref,null));
    db.close();
    db = new Database(path, {strict:true});
    configureDatabase(db);
    initializeSchema(db);
    expect(loadWorkItem(db,item.id)).toEqual(item);
    expect(selectedLifecycleRevision(db,item.id,"SOURCE")?.content).toEqual(source);
    expect(selectedLifecycleRevision(db,item.id,"R1")).toEqual({ref,baseArtifactRefId:null,content:r1,schemaId:"change-v3",dependencies:[item.sourceRevisionId]});
  } finally {
    db.close();
    rmSync(dir,{recursive:true});
  }
});

test("SQLite lifecycle same-base Save selects one winner and preserves losing draft and frozen dependencies", () => {
  using db = create();
  withTransaction(db, () => {
    storeLifecycleRevision(db,ref,null,r1,[item.sourceRevisionId]);
    selectLifecycleRevision(db,ref,null);
  });
  const winner = {...item,title:"Second",sourceRevisionId:`artifact_${randomUUID()}`};
  const loser = {...item,title:"Third",sourceRevisionId:`artifact_${randomUUID()}`};
  const draft = {...source,title:"Third"};
  withTransaction(db, () => updateWorkItemSourceProjection(db,winner,{...source,title:"Second"},item.sourceRevisionId));
  expect(() => withTransaction(db, () => updateWorkItemSourceProjection(db,loser,draft,item.sourceRevisionId))).toThrow();
  expect(loadWorkItem(db,item.id)).toEqual(winner);
  expect(draft).toEqual({...source,title:"Third"});
  expect(() => readLifecycleRevision(db,loser.sourceRevisionId)).toThrow();
  expect(readLifecycleRevision(db,item.sourceRevisionId).content).toEqual(source);
  expect(readLifecycleRevision(db,ref.id).dependencies).toEqual([item.sourceRevisionId]);
  expect(() => db.query("INSERT INTO artifactDependencies VALUES (?,?)").run(ref.id,winner.sourceRevisionId)).toThrow();
  expect(() => db.query("DELETE FROM artifactDependencies WHERE artifactRefId=?").run(ref.id)).toThrow();
  expect(() => db.query("UPDATE artifactContents SET contentJson='{}' WHERE artifactRefId=?").run(ref.id)).toThrow();
});

test("SQLite lifecycle refuses foreign input and rolls back failed selections atomically", () => {
  using db = create();
  const other = {...item,id:`work_${randomUUID()}`,sourceRevisionId:`artifact_${randomUUID()}`};
  withTransaction(db, () => storeWorkItem(db,other,source));
  expect(() => withTransaction(db, () => storeLifecycleRevision(db,ref,null,r1,[other.sourceRevisionId]))).toThrow();
  expect(() => withTransaction(db, () => {
    storeLifecycleRevision(db,ref,null,r1,[item.sourceRevisionId]);
    selectLifecycleRevision(db,ref,other.sourceRevisionId);
  })).toThrow();
  expect(selectedLifecycleRevision(db,item.id,"R1")).toBeNull();
  expect(() => readLifecycleRevision(db,ref.id)).toThrow();
  expect(loadWorkItem(db,item.id)).toEqual(item);
});

test("SQLite lifecycle admits four intakes and one concurrent same-base SOURCE Save without losing the other draft", async () => {
  using db = new Database(":memory:", {strict: true});
  db.exec("PRAGMA foreign_keys=ON");
  initializeSchema(db);
  const runtime = createCoordinatorRuntime(db,tmpdir(),{}, {version:5,repositoryRoots:[process.cwd()],projectReferences:[]});
  for (const schemaId of ["change-v3","defect-v3","investigation-v2","audit-v2"] as const) {
    const common = {projectId:"order",title:"Original",concernIds:[]};
    const input = schemaId === "change-v3" || schemaId === "defect-v3"
      ? {...common,schemaId,body:{outcome:"Exact\n  result"}} : {...common,schemaId,body:{narrative:"Inspect"}};
    const created = await createWorkItemFromSource(runtime,input);
    const {content} = await currentWorkItemSource(runtime,created.id);
    expect<unknown>(content).toEqual({...input,formatVersion:2});
    const drafts = ["First","Second"].map(title=>({...content,title}));
    const results = await Promise.allSettled(drafts.map(draft=>saveWorkItemSource(runtime,created.id,
      {expectedBaseRevisionId:created.sourceRevisionId,content:draft})));
    expect(results.filter(result=>result.status==="fulfilled")).toHaveLength(1);
    const selected = await currentWorkItemSource(runtime,created.id);
    expect(selected.artifactRef.id).not.toBe(created.sourceRevisionId);
    expect(selected.content.title).toBe(results[0]!.status==="fulfilled"?"First":"Second");
    expect(drafts.map(draft=>draft.title)).toEqual(["First","Second"]);
    expect(readLifecycleRevision(db,created.sourceRevisionId).content).toEqual(content);
  }
});
