import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  bunEval,
  createFakeOpenCode,
  createRepository,
  providerEnvironment,
  seedSignoffScript,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";

registerDaemonCleanup();

describe("daemon control plane", () => {
  it("U2-P02-PUBLICATION", () => {
    const repository = createRepository();
    const output = bunEval(`
      const fs = await import("node:fs");
      const rt = await import("./src/shell/runtime.ts");
      const core = await import("./src/core/work-item-source.ts");
      const fileWrite = await import("./src/shell/file-write.ts");
      const shell = await import("./src/shell/work-item-source.ts");
      const id = rt.newWorkItemId();
      const markdown = core.renderWorkItemSourceMarkdown({
        formatVersion: 1, id, projectId: "fixture", concernIds: ["shell"], schemaId: "change-v1",
      }, "publication proof");
      const created = shell.createWorkItemSourceFile(${JSON.stringify(repository)}, "docs/order/work-items", id, markdown);
      const target = ${JSON.stringify(repository)} + "/" + created.path;
      const mode = fs.statSync(target).mode & 0o777;
      let duplicate = null;
      try { shell.createWorkItemSourceFile(${JSON.stringify(repository)}, "docs/order/work-items", id, markdown); }
      catch (error) { duplicate = String(error); }
      const stale = shell.replaceWorkItemSourceFile(${JSON.stringify(repository)}, created.path,
        "sha256:" + "0".repeat(64), markdown.replace("publication proof", "stale proof"));
      const current = shell.readWorkItemSource(${JSON.stringify(repository)}, created.path);
      const removalTarget = ${JSON.stringify(repository)} + "/docs/remove-me.md";
      const removalBytes = ${JSON.stringify("remove me\n")};
      fs.writeFileSync(removalTarget, removalBytes, {mode:0o600});
      const removal = fileWrite.removeRegularFileExpectedHash(removalTarget, rt.sha256Text(removalBytes));
      console.log(JSON.stringify({created, mode, duplicate, stale, currentSha256: current.sha256,
        bytes: fs.readFileSync(target, "utf8"), removal, removalAbsent: !fs.existsSync(removalTarget)}));
    `) as {
      created: { path: string; sha256: string };
      mode: number;
      duplicate: string | null;
      stale: { tag: string; currentSha256?: string };
      currentSha256: string;
      bytes: string;
      removal: { tag: string };
      removalAbsent: boolean;
    };
    expect(output.mode).toBe(0o600);
    expect(output.duplicate).toContain("already exists");
    expect(output.stale).toEqual({
      tag: "STALE",
      currentSha256: output.created.sha256,
    });
    expect(output.currentSha256).toBe(output.created.sha256);
    expect(output.bytes).toContain("publication proof");
    expect(output.removal).toEqual({ tag: "REMOVED" });
    expect(output.removalAbsent).toBe(true);
  });

  it("U2-P08-SOURCE-SHELL", () => {
    const repository = createRepository();
    const output = bunEval(`
      const rt = await import("./src/shell/runtime.ts");
      const core = await import("./src/core/work-item-source.ts");
      const shell = await import("./src/shell/work-item-source.ts");
      const id = rt.newWorkItemId();
      const markdown = core.renderWorkItemSourceMarkdown({
        formatVersion: 1, id, projectId: "fixture", concernIds: ["shell"], schemaId: "change-v1",
      }, "source shell proof");
      const created = shell.createWorkItemSourceFile(${JSON.stringify(repository)}, "docs/order/work-items", id, markdown);
      shell.setWorkItemArchivedFile(${JSON.stringify(repository)}, "docs/order/work-items", id, true);
      const archived = shell.readWorkItemArchived(${JSON.stringify(repository)}, "docs/order/work-items", id);
      shell.setWorkItemArchivedFile(${JSON.stringify(repository)}, "docs/order/work-items", id, false);
      const restored = shell.readWorkItemArchived(${JSON.stringify(repository)}, "docs/order/work-items", id);
      const current = shell.readWorkItemSource(${JSON.stringify(repository)}, created.path);
      console.log(JSON.stringify({created, archived, restored, currentSha256: current.sha256}));
    `) as {
      created: { path: string; sha256: string };
      archived: boolean;
      restored: boolean;
      currentSha256: string;
    };
    expect(output.archived).toBe(true);
    expect(output.restored).toBe(false);
    expect(output.currentSha256).toBe(output.created.sha256);
  });


  // Each selection invokes only its own real source publication and failed
  // durable settlement. Recovery must adopt that exact effect, never replay it.
  it.each([
    ["U2-C02.01", "create"],
    ["U2-C02.03", "body"],
    ["U2-C02.03-FULL-SOURCE", "full-source"],
    ["U2-C02.04", "title"],
    ["U2-C02.05-ARCHIVE", "archive"],
    ["U2-C02.05-RESTORE", "restore"],
    ["U2-C02.05-ARCHIVE-UNCERTAIN", "archive-uncertain"],
    ["U2-C02.05-RESTORE-UNCERTAIN", "restore-uncertain"],
  ] as const)("%s", (_caseName, effect) => {
    const repository = createRepository();
    const unrelated = createRepository("unrelated-settlement");
    const state = tempDir("order-source-settlement-");
    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");

      const selectedEffect = ${JSON.stringify(effect)};
      const uncertain = selectedEffect.endsWith("-uncertain");
      const effect = selectedEffect.replace(/-uncertain$/, "");
      const fs = require("node:fs");
      const originalFsync = fs.fsyncSync;
      let markerTarget = null;
      let faultCount = 0;
      if (uncertain) {
        // Intercept only the exact marker parent's synchronization, after the
        // real link/unlink has happened and any creation temporary is gone.
        // Leave all other descriptors and fixture operations real.
        fs.fsyncSync = (fd) => {
          if (markerTarget !== null && fs.fstatSync(fd).isDirectory() &&
              fs.readlinkSync("/proc/self/fd/"+fd) === require("node:path").dirname(markerTarget) &&
              fs.existsSync(markerTarget) === (effect==="archive") &&
              !fs.readdirSync(require("node:path").dirname(markerTarget)).some(name=>name.startsWith(".order-write-"))) {
            faultCount++;
            markerTarget = null;
            throw Object.assign(new Error("fixture marker directory sync failure"),{code:"EIO"});
          }
          return originalFsync(fd);
        };
        if ((await import("node:fs")).fsyncSync !== fs.fsyncSync)
          throw Error("fixture cannot intercept the actual fsync binding");
      }
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const settings = await import("./src/daemon/settings.ts");
      const project = await import("./src/shell/project.ts");
      const shell = await import("./src/shell/work-item-source.ts");
      const core = await import("./src/core/work-item-source.ts");
      const server = await import("./src/daemon/server.ts");
      const root = ${JSON.stringify(repository)};
      const otherRoot = ${JSON.stringify(unrelated)};
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(database,${JSON.stringify(state)},process.env,{
        version:4,model:null,repositoryRoots:[root,otherRoot],referenceRoots:[],
      });
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(runtime);
      const manifest = project.readProjectManifestSnapshot(root);
      const sourceRoot = manifest.manifest.workItems.root;
      const recover = () => settings.reconcileExactRepositorySources(owner,root,manifest.sha256);
      const create = (projectId,title) => coord.createWorkItem(runtime,{
        projectId,schemaId:"change-v1",title,concernIds:["shell"],
      });
      try {
        const other = await create("unrelated-settlement","Unrelated owner");
        const unrelatedSnapshot = JSON.stringify({
          item:coord.getWorkItem(runtime,other.id),
          artifacts:sql.loadArtifactsForWorkItem(database,other.id),
          bytes:fs.readFileSync(otherRoot+"/"+other.sourcePath,"utf8"),
        });
        let item = effect==="create" ? null : await create("fixture","Original title");
        if(effect==="restore") item=await coord.setArchived(runtime,item.id,{expectedArchived:false,archived:true});
        const oldSource = item===null ? null : shell.readWorkItemSource(root,item.sourcePath);
        const oldRows = JSON.stringify(sql.loadWorkItems(database));
        const oldCount = sql.loadWorkItems(database).length;
        const oldHistory = item===null ? null : JSON.stringify({
          runs:coord.listRuns(runtime,item.id),artifacts:sql.loadArtifactsForWorkItem(database,item.id),
        });
        const expectedBody = oldSource===null ? null : oldSource.bodyMarkdown+String.fromCharCode(10,10)+"Exact settlement recovery proof."+String.fromCharCode(10);
        const expectedBytes = oldSource===null ? null :
          effect==="body"||effect==="full-source" ? core.recomposeWorkItemSourceBody(oldSource.markdown,expectedBody) :
          effect==="title" ? core.rewriteWorkItemSourceTitle(oldSource.markdown,"Revised title") : oldSource.markdown;
        if (uncertain) {
          markerTarget = root+"/"+core.workItemArchiveMarkerPath(sourceRoot,item.id);
        } else {
          database.exec(effect==="create"
            ? "CREATE TEMP TRIGGER refuse_source_settlement BEFORE INSERT ON workItems BEGIN SELECT RAISE(ABORT,'fixture source rollback'); END;"
            : "CREATE TEMP TRIGGER refuse_source_settlement BEFORE UPDATE ON workItems BEGIN SELECT RAISE(ABORT,'fixture source rollback'); END;");
        }
        let failure = null;
        try {
          if(effect==="create") await create("fixture","Recovered creation");
          else if(effect==="body") await coord.saveSourceBody(runtime,item.id,{expectedSha256:oldSource.sha256,bodyMarkdown:expectedBody});
          else if(effect==="full-source") await coord.saveSource(runtime,item.id,{expectedSha256:oldSource.sha256,markdown:expectedBytes});
          else if(effect==="title") await coord.updateTitle(runtime,item.id,{expectedSourceSha256:oldSource.sha256,title:"Revised title"});
          else await coord.setArchived(runtime,item.id,{expectedArchived:effect==="restore",archived:effect==="archive"});
        } catch(error) { failure=server.classifyHttpFailure(error); }
        if(uncertain && faultCount!==1) throw Error("actual marker synchronization fault was not observed exactly once");
        if(failure===null || failure.sourceDiagnostic===null) throw Error("settlement failure lacked its exact diagnostic");
        const diagnostic=failure.sourceDiagnostic;
        const id=diagnostic.workItemId;
        const path=diagnostic.path;
        const published=shell.readWorkItemSource(root,path);
        const markerPath=root+"/"+core.workItemArchiveMarkerPath(sourceRoot,id);
        const sourcePath=root+"/"+path;
        const fileIdentity=()=>{const stat=fs.statSync(sourcePath);return [stat.dev,stat.ino,fs.readFileSync(sourcePath,"utf8")];};
        const markerIdentity=()=>{if(!fs.existsSync(markerPath))return null;const stat=fs.statSync(markerPath);return [stat.dev,stat.ino,fs.readFileSync(markerPath,"utf8")];};
        const publication=JSON.stringify({source:fileIdentity(),marker:markerIdentity()});
        const marker=shell.readWorkItemArchived(root,sourceRoot,id);
        const afterFailure={
          exactDiagnostic:failure.status===409&&failure.code==="WORK_ITEM_SOURCE_CONFLICT"&&
            diagnostic.code==="SOURCE_SETTLEMENT_REQUIRED"&&diagnostic.projectId==="fixture"&&
            diagnostic.path===core.workItemDocumentPath(sourceRoot,id,"SOURCE")&&
            diagnostic.workItemId===published.metadata.id&&(item===null||id===item.id)&&
            failure.staleAuthorityOwner===null&&failure.message.includes(
              uncertain?"File publication readback or synchronization failed":"fixture source rollback"),
          rowsUnchanged:JSON.stringify(sql.loadWorkItems(database))===oldRows,
          publishedExact:effect==="create" ?
            published.title==="Recovered creation"&&published.metadata.projectId==="fixture"&&
            published.metadata.schemaId==="change-v1"&&JSON.stringify(published.metadata.concernIds)===JSON.stringify(["shell"]) :
            published.markdown===expectedBytes&&JSON.stringify(published.metadata)===JSON.stringify(oldSource.metadata),
          markerExact:marker===(effect==="archive"),
          notLatched:runtime.infrastructureFault===null,
          guardsReleased:runtime.operatorMutations.size===0&&runtime.repositoryPathMutations.size===0&&runtime.repositorySourceEffects.size===0,
        };
        if (!uncertain) database.exec("DROP TRIGGER refuse_source_settlement");
        await recover();
        const recovered=coord.getWorkItem(runtime,id);
        const recoveredSnapshot=JSON.stringify(recovered);
        const recoveredCount=sql.loadWorkItems(database).length;
        await recover();
        const history=JSON.stringify({runs:coord.listRuns(runtime,id),artifacts:sql.loadArtifactsForWorkItem(database,id)});
        const result={
          afterFailure,
          exactRecovery:recovered.id===id&&recovered.sourcePath===path&&recovered.sourceSha256===published.sha256&&
            recovered.title===published.title&&recovered.stage==="IDEA"&&recovered.status==="ACTIVE"&&
            recovered.outcome===null&&recovered.archived===(effect==="archive"),
          noDuplicate:recoveredCount===oldCount+(effect==="create"?1:0)&&sql.loadWorkItems(database).length===recoveredCount,
          noReplay:publication===JSON.stringify({source:fileIdentity(),marker:markerIdentity()}),
          idempotent:recoveredSnapshot===JSON.stringify(coord.getWorkItem(runtime,id)),
          historyPreserved:coord.listRuns(runtime,id).length===0&&(oldHistory===null||history===oldHistory),
          queueExact:coord.listWorkItems(runtime).some(row=>row.id===id)===(effect!=="archive")&&
            coord.listWorkItems(runtime,true).filter(row=>row.id===id).length===1,
          unrelatedUnchanged:unrelatedSnapshot===JSON.stringify({
            item:coord.getWorkItem(runtime,other.id),
            artifacts:sql.loadArtifactsForWorkItem(database,other.id),
            bytes:fs.readFileSync(otherRoot+"/"+other.sourcePath,"utf8"),
          }),
          guardsReleased:runtime.operatorMutations.size===0&&runtime.repositoryPathMutations.size===0&&runtime.repositorySourceEffects.size===0,
        };
        console.log(JSON.stringify(result));
      } finally { fs.fsyncSync=originalFsync; database.close(); }
    `);
    expect(output).toEqual({
      afterFailure:{
        exactDiagnostic:true,rowsUnchanged:true,publishedExact:true,markerExact:true,notLatched:true,guardsReleased:true,
      },
      exactRecovery:true,noDuplicate:true,noReplay:true,idempotent:true,historyPreserved:true,
      queueExact:true,unrelatedUnchanged:true,guardsReleased:true,
    });
  });

  it("U2-C02.02", () => {
    const selected = createRepository("root-recovery-selected");
    const other = createRepository("root-recovery-other");
    const state = tempDir("order-root-recovery-");
    const output = bunEval(`var coordinatorRuntimeOwner = coordinatorRuntimeOwner ?? await import("./src/daemon/runtime.ts");
var settingsReadiness = settingsReadiness ?? await import("./src/daemon/settings-readiness.ts");

      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const settings = await import("./src/daemon/settings.ts");
      const project = await import("./src/shell/project.ts");
      const core = await import("./src/core/work-item-source.ts");
      const contracts = await import("./src/core/contracts.ts");
      const selected = ${JSON.stringify(selected)};
      const other = ${JSON.stringify(other)};
      const state = ${JSON.stringify(state)};
      const db = sql.openOrderDatabase(state);
      const config = {version:4,model:null,repositoryRoots:[selected,other],referenceRoots:[]};
      const newRuntime = () => rt.createCoordinatorRuntime(db,state,process.env,config);
      const runtime = newRuntime();
      const one = await coord.createWorkItem(runtime,{projectId:"root-recovery-selected",schemaId:"change-v1",title:"Selected root",concernIds:["shell"]});
      const two = await coord.createWorkItem(runtime,{projectId:"root-recovery-other",schemaId:"change-v1",title:"Unrelated root",concernIds:["shell"]});
      const manifest = project.readProjectManifestSnapshot(selected);
      const oldRoot = manifest.manifest.workItems.root;
      const draft = path.join(selected,core.workItemDocumentPath(oldRoot,one.id,"R1"));
      fs.writeFileSync(draft,"# Retained draft\\n");
      await coord.reconcileSources(runtime,[selected]);
      const retained = coord.listArtifacts(runtime,one.id);
      if (!retained.some(artifact=>artifact.role==="R1"&&artifact.repositoryPath===core.workItemDocumentPath(oldRoot,one.id,"R1")))
        throw Error("unchanged SOURCE did not discover its present draft");
      const unrelatedBefore = coord.getWorkItem(runtime,two.id);
      const unrelatedPath = path.join(other,two.sourcePath);
      fs.writeFileSync(unrelatedPath,fs.readFileSync(unrelatedPath,"utf8").replace("# Unrelated root","# Changed outside selected root"));
      const draftConflict = path.join(selected,core.workItemDocumentPath(oldRoot,one.id,"R2"));
      fs.mkdirSync(draftConflict);
      const restarted = newRuntime();
      await settings.reconcileCoherentRepositorySources(restarted,[selected]);
      const isolated = restarted.repositorySourceAttention.has(selected);
      const owner = coordinatorRuntimeOwner.createCoordinatorRuntimeOwner(restarted);
      const states = await settingsReadiness.connectedRepositoryStates(config,restarted);
      const attempt = async (root,hash) => {
        try { await settings.reconcileExactRepositorySources(owner,root,hash); return null; }
        catch(error) { return String(error); }
      };
      let ordinaryRefusal = null;
      try { await rt.withRepositoryMutation(restarted,selected,["."],()=>{throw Error("ordinary mutation effect was admitted");}); }
      catch(error) { ordinaryRefusal = String(error); }
      const stale = await attempt(selected,"sha256:"+"0".repeat(64));
      const foreign = await attempt(state,manifest.sha256);
      const surplus = contracts.ReconcileWorkItemSourcesCommandSchema.safeParse({repositoryRoot:selected,expectedManifestSha256:manifest.sha256,extra:true}).success;
      sql.migrateWorkItemSourcePathsForRepository(db,selected,oldRoot,"docs/order/unselected");
      const mixed = await attempt(selected,manifest.sha256);
      sql.migrateWorkItemSourcePathsForRepository(db,selected,"docs/order/unselected",oldRoot);
      fs.rmdirSync(draftConflict);
      const beforeRecovery = coord.listArtifacts(restarted,one.id);
      const recovered = await attempt(selected,manifest.sha256);
      const repeated = await attempt(selected,manifest.sha256);
      let competing;
      await rt.withRepositoryMutation(restarted,selected,["."],async()=>{competing=await attempt(selected,manifest.sha256);});
      console.log(JSON.stringify({
        isolated, attention:states.find(x=>x.repositoryRoot===selected).attention,
        stale, foreign, surplus, mixed, recovered, repeated, ordinaryRefusal, competing,
        claimsReleased:restarted.repositoryPathMutations.size===0&&restarted.repositorySourceEffects.size===0,
        cleared:!restarted.repositorySourceAttention.has(selected),
        unchangedSnapshot:JSON.stringify(retained)===JSON.stringify(beforeRecovery)&&JSON.stringify(retained)===JSON.stringify(coord.listArtifacts(restarted,one.id)),
        unchangedOther:JSON.stringify(unrelatedBefore)===JSON.stringify(coord.getWorkItem(restarted,two.id)),
        unrelatedBytesRetained:fs.readFileSync(unrelatedPath,"utf8").includes("# Changed outside selected root"),
      }));
      db.close();
    `) as Record<string, unknown>;
    expect(output.isolated).toBe(true);
    expect(output.attention).toEqual(["WORKITEM_ROOT_INVALID"]);
    expect(String(output.stale)).toContain("manifest");
    expect(output.foreign).not.toBeNull();
    expect(output.surplus).toBe(false);
    expect(String(output.mixed)).toContain(
      "persisted WorkItem source paths disagree",
    );
    expect(output.recovered).toBeNull();
    expect(output.repeated).toBeNull();
    expect(String(output.ordinaryRefusal)).toContain("Repository source convergence is required");
    expect(String(output.competing)).toContain("REPOSITORY_MUTATION_IN_PROGRESS");
    expect(output.claimsReleased).toBe(true);
    expect(output.cleared).toBe(true);
    expect(output.unchangedSnapshot).toBe(true);
    expect(output.unchangedOther).toBe(true);
    expect(output.unrelatedBytesRetained).toBe(true);
  });

  it("rejects cross-project IDEA source reclassification outside the owning repository", () => {
    const originalRepository = createRepository("original");
    const reclassifiedRepository = createRepository("reclassified");
    const state = tempDir("order-daemon-r1-reclassification-");
    const workItemRoot = join(
      originalRepository,
      "docs",
      "order",
      "work-items",
    );
    mkdirSync(workItemRoot, { recursive: true });
    const binary = createFakeOpenCode("fix");

    const output = bunEval(
      `
      const sourceCore = await import("./src/core/work-item-source.ts");
      const sourceShell = await import("./src/shell/work-item-source.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [
            ${JSON.stringify(originalRepository)},
            ${JSON.stringify(reclassifiedRepository)},
          ],
          referenceRoots: [],
        },
      );
      const created = await coord.createWorkItem(runtime, {
        projectId: "original",
        schemaId: "change-v1",
        title: "reclassify before R1",
        concernIds: ["shell"],
      });
      const source = sourceShell.readWorkItemSource(
        runtime.config.repositoryRoots[0],
        created.sourcePath,
      );
      const changedMarkdown = sourceCore.renderWorkItemSourceMarkdown(
        { ...source.metadata, projectId: "reclassified" },
        source.title,
      );
      sourceShell.replaceWorkItemSourceFile(
        runtime.config.repositoryRoots[0],
        source.path,
        source.sha256,
        changedMarkdown,
      );
      const reconciliation = await coord.reconcileSources(runtime);
      let startError = null;
      try {
        await coord.startStageRun(runtime, created.id, "INTERACTIVE");
      } catch (error) {
        startError = error instanceof Error ? error.message : String(error);
      }
      const updated = coord.getWorkItem(runtime, created.id);
      console.log(JSON.stringify({
        codes: reconciliation.diagnostics.map((item) => item.code),
        projectId: updated.projectId,
        repositoryRoot: updated.repositoryRoot,
        startError,
        runCount: coord.listRuns(runtime, created.id).length,
      }));
      database.close();
    `,
      providerEnvironment(binary, state),
    ) as {
      codes: string[];
      projectId: string;
      repositoryRoot: string;
      startError: string | null;
      runCount: number;
    };

    expect(output.codes).toContain("UNRESOLVED_PROJECT");
    expect(output.projectId).toBe("original");
    expect(output.repositoryRoot).toBe(originalRepository);
    expect(output.startError).toContain("reconciliation is required");
    expect(output.runCount).toBe(0);
  });

  it.each([
    ["investigation-v1", "INVESTIGATION_COMPLETE"],
    ["audit-v1", "AUDIT_COMPLETE"],
    ["investigation-v2", "DUPLICATE"],
    ["audit-v2", "ALREADY_SATISFIED"],
    ["audit-v2", "DUPLICATE"],
    ["investigation-v2", "ALREADY_SATISFIED"],
  ] as const)(
    "enforces same-project %s %s lineage and delivery-only remediation",
    (parentSchemaId, parentOutcome) => {
      const repository = createRepository();
      const state = tempDir("order-daemon-remediation-");
      const workItemRoot = join(repository, "docs", "order", "work-items");
      mkdirSync(workItemRoot, { recursive: true });

      const output = bunEval(`
      const sql = await import("./src/shell/sqlite.ts");
      const sourceCore = await import("./src/core/work-item-source.ts");
      const sourceShell = await import("./src/shell/work-item-source.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );

      const parentId = rt.newWorkItemId();
      const parentMarkdown = sourceCore.renderWorkItemSourceMarkdown({
        formatVersion: 1,
        id: parentId,
        projectId: "fixture",
        concernIds: ["shell"],
        schemaId: ${JSON.stringify(parentSchemaId)},
      }, "finished investigation");
      const created = sourceShell.createWorkItemSourceFile(runtime.config.repositoryRoots[0], "docs/order/work-items", parentId,
        parentMarkdown,
      );
      const parentSource = sourceShell.readWorkItemSource(runtime.config.repositoryRoots[0], created.path,
      );
      sql.storeWorkItem(database, {
        id: parentId,
        projectId: "fixture",
        repositoryRoot: ${JSON.stringify(repository)},
        title: parentSource.title,
        origin: "DISCOVERED",
        schemaId: ${JSON.stringify(parentSchemaId)},
        sourcePath: parentSource.path,
        sourceSha256: parentSource.sha256,
        derivedFromWorkItemId: null,
        stage: "COMPLETE",
        status: "COMPLETE",
        outcome: ${JSON.stringify(parentOutcome)},
        concernIds: ["shell"],
        createdAt: rt.nowIsoDateTime(),
      });

      const child = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "remediate finding",
        concernIds: ["shell"],
        derivedFromWorkItemId: parentId,
      });

      let invalidChildRejected = false;
      try {
        await coord.createWorkItem(runtime, {
          projectId: "fixture",
          schemaId: "audit-v1",
          title: "not remediation",
          concernIds: ["shell"],
          derivedFromWorkItemId: parentId,
        });
      } catch {
        invalidChildRejected = true;
      }

      const selfId = rt.newWorkItemId();
      const selfMarkdown = sourceCore.renderWorkItemSourceMarkdown({
        formatVersion: 1,
        id: selfId,
        projectId: "fixture",
        concernIds: ["shell"],
        schemaId: "change-v1",
        derivedFromWorkItemId: selfId,
      }, "self linked");
      sourceShell.createWorkItemSourceFile(runtime.config.repositoryRoots[0], "docs/order/work-items", selfId, selfMarkdown);
      const reconciliation = await coord.reconcileSources(runtime);

      console.log(JSON.stringify({
        childParent: child.derivedFromWorkItemId,
        childSchema: child.schemaId,
        invalidChildRejected,
        selfCodes: reconciliation.diagnostics
          .map((item) => item.code),
      }));
      database.close();
    `) as {
        childParent: string | null;
        childSchema: string;
        invalidChildRejected: boolean;
        selfCodes: string[];
      };

      expect(output.childParent).toMatch(/^work_/);
      expect(output.childSchema).toBe("change-v1");
      expect(output.invalidChildRejected).toBe(true);
      expect(output.selfCodes).toContain("INVALID_SOURCE");
    },
  );

  it("U2-P03-MUTATION-CONSUMERS", () => {
    const repository = createRepository();
    const state = tempDir("order-mutation-consumers-");
    const output = bunEval(`
      const fs = await import("node:fs");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/daemon/runtime.ts");
      const repo = await import("./src/shell/repository.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const core = await import("./src/core/work-item-source.ts");
      const root = ${JSON.stringify(repository)};
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(database,${JSON.stringify(state)},process.env,{
        version:4,model:{providerID:"opencode",id:"glm-5.3-flash-free"},repositoryRoots:[root],referenceRoots:[],
      });
      const seed = title => coord.createWorkItem(runtime,{projectId:"fixture",schemaId:"change-v1",title,concernIds:["shell"]});
      const refuse = async operation => { try { await operation(); return null; } catch(error) { return error.message; } };
      try {
        const item = await seed("Original owner");
        const other = await seed("Independent owner");
        const source = await coord.getWorkItemSource(runtime,item.id);
        const otherSource = await coord.getWorkItemSource(runtime,other.id);
        const status = await coord.getDocumentationGitStatus(runtime,item.id);
        const command = {expectedHeadCommit:status.headCommit,expectedPaths:status.paths.filter(p=>p.state==="UNTRACKED"||p.state==="MODIFIED"||p.state==="DELETED").map(p=>({repositoryPath:p.repositoryPath,sha256:p.state==="DELETED"?null:p.workingTreeSha256}))};
        const before = JSON.stringify(coord.getWorkItem(runtime,item.id));
        const head = await repo.resolveHeadCommit(root);
        const marker = core.workItemArchiveMarkerPath("docs/order/work-items",item.id);
        let release;
        const hold = new Promise(resolve=>{release=resolve;});
        const claimed = rt.withRepositoryMutation(runtime,root,[source.path,marker],()=>hold);
        let refused, independent;
        try {
          refused = [await refuse(()=>coord.saveSource(runtime,item.id,{expectedSha256:source.sha256,markdown:source.markdown}))];
          refused.push(await refuse(()=>coord.updateTitle(runtime,item.id,{expectedSourceSha256:source.sha256,title:"Forbidden"})));
          refused.push(await refuse(()=>coord.setArchived(runtime,item.id,{expectedArchived:false,archived:true})));
          refused.push(await refuse(()=>coord.commitDocumentation(runtime,item.id,command)));
          refused.push(await refuse(()=>coord.reconcileSources(runtime,[root],true)));
          independent = await coord.updateTitle(runtime,other.id,{expectedSourceSha256:otherSource.sha256,title:"Independent changed"});
          if (JSON.stringify(coord.getWorkItem(runtime,item.id))!==before || fs.readFileSync(root+"/"+source.path,"utf8")!==source.markdown || fs.existsSync(root+"/"+marker) || await repo.resolveHeadCommit(root)!==head) throw Error("refused command performed an effect");
        } finally { release(); await claimed; }
        const committed = await coord.commitDocumentation(runtime,item.id,command);
        const title = await coord.updateTitle(runtime,item.id,{expectedSourceSha256:source.sha256,title:"Admitted owner"});
        const archived = await coord.setArchived(runtime,item.id,{expectedArchived:false,archived:true});
        console.log(JSON.stringify({refused,independent:independent.tag,committed:committed.gitCommit!==head,title:title.tag,archived:archived.archived,
          claimsReleased:runtime.repositoryPathMutations.size===0&&runtime.operatorMutations.size===0}));
      } finally { database.close(); }
    `) as {
      refused: string[];
      independent: string;
      committed: boolean;
      title: string;
      archived: boolean;
      claimsReleased: boolean;
    };
    expect(output).toEqual({
      refused: Array(5).fill("REPOSITORY_MUTATION_IN_PROGRESS"),
      independent: "UPDATED",
      committed: true,
      title: "UPDATED",
      archived: true,
      claimsReleased: true,
    });
  });

  it("persists source and archive-marker changes through exact documentation Git commands", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-documentation-git-");

    const output = bunEval(`
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "Git managed source",
        concernIds: ["shell"],
      });

      const sourceStatus = await coord.getDocumentationGitStatus(runtime, created.id);
      const sourceChanged = sourceStatus.paths.filter((path) =>
        path.state === "MODIFIED" || path.state === "UNTRACKED" || path.state === "DELETED"
      );
      const sourceCommit = await coord.commitDocumentation(runtime, created.id, {
        expectedHeadCommit: sourceStatus.headCommit,
        expectedPaths: sourceChanged.map((path) => ({
          repositoryPath: path.repositoryPath,
          sha256: path.state === "DELETED" ? null : path.workingTreeSha256,
        })),
      });

      await coord.setArchived(runtime, created.id, {
        expectedArchived: false,
        archived: true,
      });
      const archiveStatus = await coord.getDocumentationGitStatus(runtime, created.id);
      const archiveChanged = archiveStatus.paths.filter((path) =>
        path.state === "MODIFIED" || path.state === "UNTRACKED" || path.state === "DELETED"
      );
      const archiveCommit = await coord.commitDocumentation(runtime, created.id, {
        expectedHeadCommit: archiveStatus.headCommit,
        expectedPaths: archiveChanged.map((path) => ({
          repositoryPath: path.repositoryPath,
          sha256: path.state === "DELETED" ? null : path.workingTreeSha256,
        })),
      });

      await coord.setArchived(runtime, created.id, {
        expectedArchived: true,
        archived: false,
      });
      const restoreStatus = await coord.getDocumentationGitStatus(runtime, created.id);
      const restoreChanged = restoreStatus.paths.filter((path) =>
        path.state === "MODIFIED" || path.state === "UNTRACKED" || path.state === "DELETED"
      );
      const restoreCommit = await coord.commitDocumentation(runtime, created.id, {
        expectedHeadCommit: restoreStatus.headCommit,
        expectedPaths: restoreChanged.map((path) => ({
          repositoryPath: path.repositoryPath,
          sha256: path.state === "DELETED" ? null : path.workingTreeSha256,
        })),
      });

      const finalStatus = await coord.getDocumentationGitStatus(runtime, created.id);
      console.log(JSON.stringify({
        sourceStatus,
        sourceCommit,
        archiveStatus,
        archiveCommit,
        restoreStatus,
        restoreCommit,
        finalStatus,
      }));
      database.close();
    `) as {
      sourceStatus: {
        blockers: string[];
        paths: Array<{ repositoryPath: string; state: string }>;
      };
      sourceCommit: { repositoryPaths: string[]; gitCommit: string };
      archiveStatus: {
        paths: Array<{ repositoryPath: string; state: string }>;
      };
      archiveCommit: { repositoryPaths: string[] };
      restoreStatus: {
        paths: Array<{ repositoryPath: string; state: string }>;
      };
      restoreCommit: { repositoryPaths: string[] };
      finalStatus: { paths: Array<{ repositoryPath: string; state: string }> };
    };

    expect(output.sourceStatus.blockers).toEqual([]);
    expect(output.sourceStatus.paths).toEqual([
      expect.objectContaining({
        state: "UNTRACKED",
        repositoryPath: expect.stringMatching(/work-request\.md$/),
      }),
    ]);
    expect(output.sourceCommit.repositoryPaths).toHaveLength(1);
    expect(output.archiveStatus.paths).toContainEqual(
      expect.objectContaining({
        state: "UNTRACKED",
        repositoryPath: expect.stringMatching(/\.order-archived$/),
      }),
    );
    expect(output.archiveCommit.repositoryPaths).toContainEqual(
      expect.stringMatching(/\.order-archived$/),
    );
    expect(output.restoreStatus.paths).toContainEqual(
      expect.objectContaining({
        state: "DELETED",
        repositoryPath: expect.stringMatching(/\.order-archived$/),
      }),
    );
    expect(output.restoreCommit.repositoryPaths).toContainEqual(
      expect.stringMatching(/\.order-archived$/),
    );
    expect(
      output.finalStatus.paths.every((path) => path.state === "MATCHES_HEAD"),
    ).toBe(true);
  });

  it("edits the canonical title and archives/restores without lifecycle mutation", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-title-archive-");

    const output = bunEval(`
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const sourceShell = await import("./src/shell/work-item-source.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "Original title",
        concernIds: ["shell"],
      });
      const source = await coord.getWorkItemSource(runtime, created.id);
      const titleWrite = await coord.updateTitle(runtime, created.id, {
        expectedSourceSha256: source.sha256,
        title: "Renamed title",
      });
      const renamed = coord.getWorkItem(runtime, created.id);
      const beforeArchiveLifecycle = {
        stage: renamed.stage,
        status: renamed.status,
        outcome: renamed.outcome,
      };
      const archived = await coord.setArchived(runtime, created.id, {
        expectedArchived: false,
        archived: true,
      });
      const defaultQueue = coord.listWorkItems(runtime).map((item) => item.id);
      const allQueue = coord.listWorkItems(runtime, true).map((item) => item.id);
      const marker = sourceShell.readWorkItemArchived(
        runtime.config.repositoryRoots[0],
        "docs/order/work-items",
        created.id,
      );
      const restored = await coord.setArchived(runtime, created.id, {
        expectedArchived: true,
        archived: false,
      });
      console.log(JSON.stringify({
        titleWrite,
        renamed,
        beforeArchiveLifecycle,
        archived,
        defaultQueue,
        allQueue,
        marker,
        restored,
      }));
      database.close();
    `) as {
      titleWrite: { tag: string; sha256: string };
      renamed: {
        title: string;
        stage: string;
        status: string;
        outcome: string | null;
      };
      beforeArchiveLifecycle: {
        stage: string;
        status: string;
        outcome: string | null;
      };
      archived: {
        archived: boolean;
        stage: string;
        status: string;
        outcome: string | null;
      };
      defaultQueue: string[];
      allQueue: string[];
      marker: boolean;
      restored: {
        archived: boolean;
        stage: string;
        status: string;
        outcome: string | null;
      };
    };

    expect(output.titleWrite.tag).toBe("UPDATED");
    expect(output.renamed.title).toBe("Renamed title");
    expect(output.archived.archived).toBe(true);
    expect(output.marker).toBe(true);
    expect(output.defaultQueue).toEqual([]);
    expect(output.allQueue).toHaveLength(1);
    expect({
      stage: output.archived.stage,
      status: output.archived.status,
      outcome: output.archived.outcome,
    }).toEqual(output.beforeArchiveLifecycle);
    expect(output.restored.archived).toBe(false);
    expect({
      stage: output.restored.stage,
      status: output.restored.status,
      outcome: output.restored.outcome,
    }).toEqual(output.beforeArchiveLifecycle);
  });

  it("discovers an existing source and binds its exact hash into R1 context", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-discovery-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = bunEval(`
      const core = await import("./src/core/work-item-source.ts");
      const sourceShell = await import("./src/shell/work-item-source.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const authority = await import("./src/daemon/authority.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );

      const id = rt.newWorkItemId();
      const markdown = core.renderWorkItemSourceMarkdown({
        formatVersion: 1,
        id,
        projectId: "fixture",
        concernIds: ["shell"],
        schemaId: "change-v1",
      }, "discovered source");
      const created = sourceShell.createWorkItemSourceFile(runtime.config.repositoryRoots[0], "docs/order/work-items", id,
        markdown,
      );
      const reconciliation = await coord.reconcileSources(runtime);
      const discovered = coord.getWorkItem(runtime, id);
      sql.promoteIdeaToR1(database, id);
      const r1 = coord.getWorkItem(runtime, id);
      const before = await authority.resolveStageContext(runtime, r1, "R1");

      const source = sourceShell.readWorkItemSource(runtime.config.repositoryRoots[0], discovered.sourcePath,
      );
      const changedMarkdown = source.markdown.replace(
        "# discovered source",
        "# externally changed source",
      );
      const changed = sourceShell.replaceWorkItemSourceFile(runtime.config.repositoryRoots[0], source.path,
        source.sha256,
        changedMarkdown,
      );
      await coord.reconcileSources(runtime);
      const after = await authority.resolveStageContext(
        runtime,
        coord.getWorkItem(runtime, id),
        "R1",
      );
      const updated = coord.getWorkItem(runtime, id);

      console.log(JSON.stringify({
        registered: reconciliation.registered,
        created,
        origin: discovered.origin,
        schemaId: discovered.schemaId,
        sourcePath: discovered.sourcePath,
        sourceSha256: discovered.sourceSha256,
        beforeSourceSha256: before.source.sha256,
        beforeContextHash: before.contextHash,
        changed,
        afterSourceSha256: after.source.sha256,
        afterContextHash: after.contextHash,
        updatedStage: updated.stage,
        updatedTitle: updated.title,
      }));
      database.close();
    `) as {
      registered: string[];
      created: { path: string; sha256: string };
      origin: string;
      schemaId: string;
      sourcePath: string;
      sourceSha256: string;
      beforeSourceSha256: string;
      beforeContextHash: string;
      changed: { tag: string; sha256: string };
      afterSourceSha256: string;
      afterContextHash: string;
      updatedStage: string;
      updatedTitle: string;
    };

    expect(output.registered).toHaveLength(1);
    expect(output.origin).toBe("DISCOVERED");
    expect(output.schemaId).toBe("change-v1");
    expect(output.sourcePath).toBe(output.created.path);
    expect(output.sourceSha256).toBe(output.created.sha256);
    expect(output.beforeSourceSha256).toBe(output.created.sha256);
    expect(output.changed.tag).toBe("UPDATED");
    expect(output.afterSourceSha256).toBe(output.changed.sha256);
    expect(output.afterContextHash).not.toBe(output.beforeContextHash);
    expect(output.updatedStage).toBe("R1");
    expect(output.updatedTitle).toBe("externally changed source");
  });

  it("blocks productive stage start when the canonical source is missing without changing lifecycle state", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-missing-boundary-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = bunEval(`
      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "missing source boundary",
        concernIds: ["shell"],
      });
      fs.unlinkSync(path.join(runtime.config.repositoryRoots[0], created.sourcePath));
      let rejected = false;
      try {
        await coord.startStageRun(runtime, created.id, "INTERACTIVE");
      } catch {
        rejected = true;
      }
      const after = coord.getWorkItem(runtime, created.id);
      const diagnostics = await coord.getWorkItemSourceDiagnostics(runtime);
      console.log(JSON.stringify({
        rejected,
        stage: after.stage,
        status: after.status,
        diagnostics: diagnostics
          .filter((item) => item.workItemId === created.id)
          .map((item) => item.code),
      }));
      database.close();
    `) as {
      rejected: boolean;
      stage: string;
      status: string;
      diagnostics: string[];
    };

    expect(output).toEqual({
      rejected: true,
      stage: "IDEA",
      status: "ACTIVE",
      diagnostics: ["MISSING_SOURCE"],
    });
  });

  it("keeps completed source changes diagnostic-only and preserves terminal history", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-completed-source-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = bunEval(`
      const sourceShell = await import("./src/shell/work-item-source.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "completed immutable source",
        concernIds: ["shell"],
      });
      sql.updateWorkItemLifecycle(database, created.id, {
        stage: "COMPLETE",
        status: "COMPLETE",
        outcome: "DUPLICATE",
      });
      const terminal = coord.getWorkItem(runtime, created.id);
      const source = sourceShell.readWorkItemSource(runtime.config.repositoryRoots[0], terminal.sourcePath,
      );
      const write = sourceShell.replaceWorkItemSourceFile(runtime.config.repositoryRoots[0], source.path,
        source.sha256,
        source.markdown.replace(
          "# completed immutable source",
          "# changed after completion",
        ),
      );
      const reconciliation = await coord.reconcileSources(runtime);
      const after = coord.getWorkItem(runtime, created.id);
      console.log(JSON.stringify({
        write,
        codes: reconciliation.diagnostics
          .filter((item) => item.workItemId === created.id)
          .map((item) => item.code),
        stage: after.stage,
        status: after.status,
        outcome: after.outcome,
        sourceSha256: after.sourceSha256,
        originalSha256: terminal.sourceSha256,
      }));
      database.close();
    `) as {
      write: { tag: string };
      codes: string[];
      stage: string;
      status: string;
      outcome: string | null;
      sourceSha256: string;
      originalSha256: string;
    };

    expect(output.write.tag).toBe("UPDATED");
    expect(output.codes).toContain("COMPLETED_SOURCE_CHANGED");
    expect(output.stage).toBe("COMPLETE");
    expect(output.status).toBe("COMPLETE");
    expect(output.outcome).toBe("DUPLICATE");
    expect(output.sourceSha256).toBe(output.originalSha256);
  });

  it("does not invalidate lifecycle state for an identical-byte source save", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-noop-save-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = bunEval(`
      const sourceShell = await import("./src/shell/work-item-source.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "no-op source save",
        concernIds: ["shell"],
      });
      sql.updateWorkItemLifecycle(database, created.id, {
        stage: "PLAN",
        status: "ACTIVE",
        outcome: null,
      });
      const before = coord.getWorkItem(runtime, created.id);
      const source = sourceShell.readWorkItemSource(runtime.config.repositoryRoots[0], before.sourcePath,
      );
      const saved = await coord.saveSource(runtime, before.id, {
        expectedSha256: source.sha256,
        markdown: source.markdown,
      });
      const after = coord.getWorkItem(runtime, before.id);
      console.log(JSON.stringify({
        saved,
        beforeStage: before.stage,
        afterStage: after.stage,
        beforeSha: before.sourceSha256,
        afterSha: after.sourceSha256,
      }));
      database.close();
    `) as {
      saved: { tag: string; sha256: string };
      beforeStage: string;
      afterStage: string;
      beforeSha: string;
      afterSha: string;
    };

    expect(output.saved.tag).toBe("UPDATED");
    expect(output.beforeStage).toBe("PLAN");
    expect(output.afterStage).toBe("PLAN");
    expect(output.beforeSha).toBe(output.afterSha);
  });

  it("returns STALE before parsing a stale source-save buffer and never overwrites newer bytes", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-save-stale-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = bunEval(`
      const fs = await import("node:fs");
      const path = await import("node:path");
      const sourceShell = await import("./src/shell/work-item-source.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "source stale",
        concernIds: ["shell"],
      });
      const source = sourceShell.readWorkItemSource(runtime.config.repositoryRoots[0], created.sourcePath,
      );
      const newerMarkdown = source.markdown.replace("# source stale", "# newer source");
      const external = sourceShell.replaceWorkItemSourceFile(runtime.config.repositoryRoots[0], source.path,
        source.sha256,
        newerMarkdown,
      );
      const stale = await coord.saveSource(runtime, created.id, {
        expectedSha256: source.sha256,
        markdown: "this is not valid WorkItem Markdown",
      });
      const exact = fs.readFileSync(
        path.join(runtime.config.repositoryRoots[0], source.path),
        "utf8",
      );
      const after = coord.getWorkItem(runtime, created.id);
      console.log(JSON.stringify({
        external,
        stale,
        exact,
        title: after.title,
        stage: after.stage,
      }));
      database.close();
    `) as {
      external: { tag: string; sha256: string };
      stale: { tag: string; currentSha256: string };
      exact: string;
      title: string;
      stage: string;
    };

    expect(output.external.tag).toBe("UPDATED");
    expect(output.stale).toEqual({
      tag: "STALE",
      currentSha256: output.external.sha256,
    });
    expect(output.exact).toContain("# newer source");
    expect(output.exact).not.toContain("not valid");
    expect(output.title).toBe("newer source");
    expect(output.stage).toBe("IDEA");
  });

  it("revalidates a waiting STAGE Run before recording human input", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-resume-source-freshness-");

    const output = bunEval(
      seedSignoffScript(repository, state) +
        `var runControl = runControl ?? await import("./src/daemon/run-control.ts");

      sql.updateWorkItemLifecycle(database, work, {
        stage: "PLAN",
        status: "ACTIVE",
        outcome: null,
      });
      const planWorkItem = coord.getWorkItem(runtime, work);
      const context = await authority.resolveStageContext(runtime, planWorkItem, "PLAN");
      const waiting = runStore.insertRun(runtime, {
        id: rt.newRunId(),
        workItemId: work,
        executionTaskId: null,
        stage: "PLAN",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "WAITING_FOR_INPUT",
        attempt: runStore.nextAttempt(runtime, work, "PLAN", null),
        baselineCommit: approval.baselineCommit,
        contextHash: context.contextHash,
        providerSessionId: null,
        terminalClassification: null,
        startedAt: rt.nowIsoDateTime(),
        endedAt: null,
      });
      runStore.appendRunEvent(runtime, waiting.id, {
        tag: "STAGE_STARTED",
        stage: "PLAN",
        mode: "INTERACTIVE",
        contextHash: context.contextHash,
      });
      const request = runStore.appendRunEvent(runtime, waiting.id, {
        tag: "HUMAN_INPUT_REQUESTED",
        category: "INFORMATION",
        question: "clarify",
      });
      const waitingSource = sourceShell.readWorkItemSource(runtime.config.repositoryRoots[0], planWorkItem.sourcePath,
      );
      sourceShell.replaceWorkItemSourceFile(runtime.config.repositoryRoots[0], waitingSource.path,
        waitingSource.sha256,
        waitingSource.markdown.replace("# fixture", "# changed while waiting"),
      );

      let rejected = false;
      try {
        await coord.submitRunInput(runtime, waiting.id, "stale answer", request.id);
      } catch {
        rejected = true;
      }
      const beforeRecovery = {
        workItem: coord.getWorkItem(runtime, work),
        run: coord.listRuns(runtime, work).find((candidate) => candidate.id === waiting.id),
        events: coord.listRunEvents(runtime, waiting.id),
      };
      await runControl.cancelRun(runtime, waiting.id);
      await coord.reconcileSources(runtime);
      console.log(JSON.stringify({
        rejected,
        beforeRecovery: {
          workItem: beforeRecovery.workItem,
          runStatus: beforeRecovery.run?.status ?? null,
          receivedCount: beforeRecovery.events.filter((event) => event.event.tag === "HUMAN_INPUT_RECEIVED").length,
          conformanceFailures: beforeRecovery.events.filter((event) => event.event.tag === "CONFORMANCE_FAILED").length,
        },
        afterRecovery: coord.getWorkItem(runtime, work),
      }));
      database.close();
    `,
    ) as {
      rejected: boolean;
      beforeRecovery: {
        workItem: { stage: string; status: string };
        runStatus: string | null;
        receivedCount: number;
        conformanceFailures: number;
      };
      afterRecovery: { stage: string; status: string };
    };

    expect(output.rejected).toBe(true);
    expect(output.beforeRecovery.workItem).toMatchObject({
      stage: "PLAN",
      status: "ACTIVE",
    });
    expect(output.beforeRecovery.runStatus).toBe("WAITING_FOR_INPUT");
    expect(output.beforeRecovery.receivedCount).toBe(0);
    expect(output.beforeRecovery.conformanceFailures).toBe(0);
    expect(output.afterRecovery).toMatchObject({
      stage: "R1",
      status: "ACTIVE",
    });
  });

  it("rejects a resumed STAGE session after a clean source HEAD advance", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-stage-head-freshness-");

    const output = bunEval(
      seedSignoffScript(repository, state) +
        `
      const stageOwner = await import("./src/daemon/stage.ts");
      sql.updateWorkItemLifecycle(database, work, {
        stage: "PLAN",
        status: "ACTIVE",
        outcome: null,
      });
      const planWorkItem = coord.getWorkItem(runtime, work);
      const context = await authority.resolveStageContext(runtime, planWorkItem, "PLAN");
      const waiting = runStore.insertRun(runtime, {
        id: rt.newRunId(),
        workItemId: work,
        executionTaskId: null,
        stage: "PLAN",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: runStore.nextAttempt(runtime, work, "PLAN", null),
        baselineCommit: approval.baselineCommit,
        contextHash: context.contextHash,
        providerSessionId: "session_existing",
        terminalClassification: null,
        startedAt: rt.nowIsoDateTime(),
        endedAt: null,
      });
      const trigger = runStore.appendRunEvent(runtime, waiting.id, {
        tag: "OBSERVATION_RECORDED",
        title: "RESUME",
        detail: "resume after external commit",
        evidence: [],
      });
      runtime.activeProviders.set(waiting.id, {
        server: {
          process: { terminate: async () => undefined },
        },
        sessionId: "session_existing",
        trustedAccountId: "cred_existing",
        stageMaterialIdentity: "sha256:" + "a".repeat(64),
      });

      Bun.spawnSync(["git", "config", "user.email", "fixture@example.com"], { cwd: ${JSON.stringify(repository)} });
      Bun.spawnSync(["git", "config", "user.name", "Fixture"], { cwd: ${JSON.stringify(repository)} });
      await Bun.write(${JSON.stringify(repository)} + "/head-advance.txt", "committed change\\n");
      Bun.spawnSync(["git", "add", "head-advance.txt"], { cwd: ${JSON.stringify(repository)} });
      const committed = Bun.spawnSync(["git", "commit", "-m", "advance head"], { cwd: ${JSON.stringify(repository)} });
      if (committed.exitCode !== 0) {
        throw new Error(new TextDecoder().decode(committed.stderr));
      }

      const result = await stageOwner.runStageTurn(runtime, waiting, trigger.id, context);
      const events = runStore.listRunEvents(runtime, waiting.id);
      console.log(JSON.stringify({
        status: result.status,
        classification: result.terminalClassification,
        productiveFailures: events
          .filter((event) => event.event.tag === "PRODUCTIVE_INVOCATION_FAILED")
          .map((event) => event.event),
        providerFailures: events.filter((event) => event.event.tag === "PROVIDER_FAILED").length,
        activeProvider: runtime.activeProviders.has(waiting.id),
      }));
      database.close();
    `,
    ) as {
      status: string;
      classification: string | null;
      productiveFailures: Array<{ classification: string; detail: string }>;
      providerFailures: number;
      activeProvider: boolean;
    };

    expect(output.status).toBe("FAILED");
    expect(output.classification).toBe("PRECONDITION_FAILED");
    expect(output.productiveFailures).toEqual([
      expect.objectContaining({
        classification: "PRECONDITION_FAILED",
        detail: expect.stringContaining(
          "source HEAD no longer equals the Run baseline",
        ),
      }),
    ]);
    expect(output.providerFailures).toBe(0);
    expect(output.activeProvider).toBe(false);
  });

  it("routes an externally changed source through approval staleness to R1", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-stale-");

    const output = bunEval(
      seedSignoffScript(repository, state) +
        `var approvalAuthority = approvalAuthority ?? await import("./src/daemon/approval-authority.ts");

      const before = await approvalAuthority.approvalFreshness(runtime, approval);
      const current = coord.getWorkItem(runtime, work);
      const currentSource = sourceShell.readWorkItemSource(runtime.config.repositoryRoots[0], current.sourcePath);
      const changed = currentSource.markdown.replace("# fixture", "# changed fixture");
      const write = sourceShell.replaceWorkItemSourceFile(runtime.config.repositoryRoots[0], currentSource.path,
        currentSource.sha256,
        changed,
      );
      const after = await approvalAuthority.approvalFreshness(runtime, approval);
      await coord.reconcileSources(runtime);
      const updated = coord.getWorkItem(runtime, work);
      const tasks = await coord.listExecutionTasks(runtime, work);
      console.log(JSON.stringify({
        before,
        write,
        after,
        stage: updated.stage,
        status: updated.status,
        taskStates: tasks.map((task) => task.state),
      }));
      database.close();
    `,
    ) as {
      before: { fresh: boolean; changedOwners: string[] };
      write: { tag: string };
      after: { fresh: boolean; changedOwners: string[] };
      stage: string;
      status: string;
      taskStates: string[];
    };

    expect(output.before).toEqual({ fresh: true, changedOwners: [] });
    expect(output.write.tag).toBe("UPDATED");
    expect(output.after).toEqual({ fresh: false, changedOwners: ["R1"] });
    expect(output.stage).toBe("R1");
    expect(output.status).toBe("ACTIVE");
    expect(
      output.taskStates.every((stateValue) => stateValue === "BLOCKED"),
    ).toBe(true);
  });

  it("converges created and discovered sources through the same registered WorkItem semantics", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-registration-owner-");
    const output = bunEval(`
      const sourceCore = await import("./src/core/work-item-source.ts");
      const sourceShell = await import("./src/shell/work-item-source.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );

      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "registration semantics",
        concernIds: ["shell"],
      });

      const discoveredId = rt.newWorkItemId();
      sourceShell.createWorkItemSourceFile(
        ${JSON.stringify(repository)},
        "docs/order/work-items",
        discoveredId,
        sourceCore.renderWorkItemSourceMarkdown({
          formatVersion: 1,
          id: discoveredId,
          projectId: "fixture",
          concernIds: ["shell"],
          schemaId: "change-v1",
        }, "registration semantics"),
      );
      const reconciliation = await coord.reconcileSources(runtime);
      const discovered = coord.getWorkItem(runtime, discoveredId);
      const projection = (item) => ({
        projectId: item.projectId,
        title: item.title,
        schemaId: item.schemaId,
        stage: item.stage,
        status: item.status,
        outcome: item.outcome,
        concernIds: item.concernIds,
        archived: item.archived,
      });
      console.log(JSON.stringify({
        createdOrigin: created.origin,
        discoveredOrigin: discovered.origin,
        sameSemantics:
          JSON.stringify(projection(created)) === JSON.stringify(projection(discovered)),
        registered: reconciliation.registered,
      }));
      database.close();
    `) as {
      createdOrigin: string;
      discoveredOrigin: string;
      sameSemantics: boolean;
      registered: string[];
    };

    expect(output.createdOrigin).toBe("CREATED");
    expect(output.discoveredOrigin).toBe("DISCOVERED");
    expect(output.sameSemantics).toBe(true);
    expect(output.registered).toHaveLength(1);
  });

  it("keeps unresolved project and concern diagnostics as distinct typed source conditions", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-resolution-");
    const workItemRoot = join(repository, "docs", "order", "work-items");
    mkdirSync(workItemRoot, { recursive: true });

    const output = bunEval(`
      const sourceCore = await import("./src/core/work-item-source.ts");
      const sourceShell = await import("./src/shell/work-item-source.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );

      const unknownProjectId = rt.newWorkItemId();
      sourceShell.createWorkItemSourceFile(runtime.config.repositoryRoots[0], "docs/order/work-items", unknownProjectId,
        sourceCore.renderWorkItemSourceMarkdown({
          formatVersion: 1,
          id: unknownProjectId,
          projectId: "unknown-project",
          concernIds: [],
          schemaId: "change-v1",
        }, "unknown project"),
      );

      const unknownConcernId = rt.newWorkItemId();
      sourceShell.createWorkItemSourceFile(runtime.config.repositoryRoots[0], "docs/order/work-items", unknownConcernId,
        sourceCore.renderWorkItemSourceMarkdown({
          formatVersion: 1,
          id: unknownConcernId,
          projectId: "fixture",
          concernIds: ["missing"],
          schemaId: "change-v1",
        }, "unknown concern"),
      );

      const reconciliation = await coord.reconcileSources(runtime);
      console.log(JSON.stringify({
        codes: reconciliation.diagnostics.map((item) => item.code).sort(),
        count: coord.listWorkItems(runtime).length,
      }));
      database.close();
    `) as { codes: string[]; count: number };

    expect(output.codes).toEqual(["UNRESOLVED_CONCERN", "UNRESOLVED_PROJECT"]);
    expect(output.count).toBe(0);
  });

  it("keeps the deterministic source path authoritative when bytes are moved elsewhere", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-source-deterministic-boundary-");

    const output = bunEval(`
      const fs = await import("node:fs");
      const path = await import("node:path");
      const sql = await import("./src/shell/sqlite.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: [${JSON.stringify(repository)}],
          referenceRoots: [],
        },
      );
      const created = await coord.createWorkItem(runtime, {
        projectId: "fixture",
        schemaId: "change-v1",
        title: "deterministic source boundary",
        concernIds: ["shell"],
      });
      const original = path.join(runtime.config.repositoryRoots[0], created.sourcePath);
      const movedPath = path.join(runtime.config.repositoryRoots[0], "moved-work-request.md");
      fs.renameSync(original, movedPath);

      let rejected = false;
      try {
        await coord.startStageRun(runtime, created.id, "INTERACTIVE");
      } catch {
        rejected = true;
      }
      const reconciliation = await coord.reconcileSources(runtime);
      const after = coord.getWorkItem(runtime, created.id);
      console.log(JSON.stringify({
        rejected,
        runCount: coord.listRuns(runtime, created.id).length,
        sourcePath: after.sourcePath,
        codes: reconciliation.diagnostics
          .filter((item) => item.workItemId === created.id)
          .map((item) => item.code),
      }));
      database.close();
    `) as {
      rejected: boolean;
      runCount: number;
      sourcePath: string;
      codes: string[];
    };

    expect(output.rejected).toBe(true);
    expect(output.runCount).toBe(0);
    expect(output.sourcePath).toMatch(
      /^docs\/order\/work-items\/work_.+\/work-request\.md$/,
    );
    expect(output.codes).toContain("MISSING_SOURCE");
  });

  it("does not create duplicate WorkItems when a second repository reuses an existing WorkItem id", () => {
    const repositoryA = createRepository("duplicate-a");
    const repositoryB = createRepository("duplicate-b");
    const state = tempDir("order-daemon-source-duplicate-");

    const output = bunEval(`
      const sourceCore = await import("./src/core/work-item-source.ts");
      const sourceShell = await import("./src/shell/work-item-source.ts");
      const sql = await import("./src/shell/sqlite.ts");
      const rt = await import("./src/shell/runtime.ts");
      const coord = await import("./src/daemon/coordinator.ts");
      const database = sql.openOrderDatabase(${JSON.stringify(state)});
      const repositories = [
        ${JSON.stringify(repositoryA)},
        ${JSON.stringify(repositoryB)},
      ];
      const runtime = coord.createCoordinatorRuntime(
        database,
        ${JSON.stringify(state)},
        process.env,
        {
          version: 4,
          model: { providerID: "opencode", id: "glm-5.3-flash-free" },
          repositoryRoots: repositories,
          referenceRoots: [],
        },
      );
      const id = rt.newWorkItemId();
      for (const [index, repositoryRoot] of repositories.entries()) {
        const markdown = sourceCore.renderWorkItemSourceMarkdown({
          formatVersion: 1,
          id,
          projectId: index === 0 ? "duplicate-a" : "duplicate-b",
          concernIds: [],
          schemaId: "change-v1",
        }, "duplicate source");
        sourceShell.createWorkItemSourceFile(
          repositoryRoot,
          "docs/order/work-items",
          id,
          markdown,
        );
      }
      const reconciliation = await coord.reconcileSources(runtime);
      console.log(JSON.stringify({
        codes: reconciliation.diagnostics.map((item) => item.code),
        count: coord.listWorkItems(runtime).length,
      }));
      database.close();
    `) as { codes: string[]; count: number };

    expect(
      output.codes.filter((code) => code === "DUPLICATE_WORK_ITEM_ID"),
    ).toHaveLength(2);
    expect(output.count).toBe(0);
  });
});
