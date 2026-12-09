/**
 * Bun-only scenario child for the daemon source control-plane proofs. Every
 * value printed as JSON is a canonical fact or id read back from production
 * storage; no database handle, runtime, provider or fs binding crosses this
 * process boundary. The Node-hosted parent owns the case identities and the
 * assertions. Signed WorkItem fixtures are produced by the released
 * daemon-fixtures.ts owner, never by a copied seed program.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { strict as assert } from "node:assert";
import { dirname, join } from "node:path";
import type { Database } from "bun:sqlite";
import { z } from "zod";

import {
  AuthorityLayerSchema,
  CommitWorkItemDocumentationSchema,
  ConcernIdSchema,
  CreateWorkItemSourceSchema,
  type CreateWorkItemSource,
  ExpectedHashMarkdownWriteSchema,
  OpenCodeAccountIdSchema,
  OrderConfigSchema,
  type OrderConfig,
  ReconcileWorkItemSourcesCommandSchema,
  RunEventPayloadSchema,
  RunSchema,
  type Run,
  Sha256Schema,
  UpdateWorkItemTitleSchema,
  WorkItemSchema,
  type WorkItem,
  WorkItemSourceMetadataSchema,
  WorkItemTitleSchema,
} from "../src/core/contracts.ts";
import {
  recomposeWorkItemSourceBody,
  renderWorkItemSourceMarkdown,
  rewriteWorkItemSourceTitle,
  workItemArchiveMarkerPath,
  workItemDocumentPath,
} from "../src/core/work-item-source.ts";
import { approvalFreshness } from "../src/daemon/approval-authority.ts";
import { currentFileArtifact, resolveStageContext } from "../src/daemon/authority.ts";
import {
  commitDocumentation,
  createCoordinatorRuntime,
  createWorkItem,
  getDocumentationGitStatus,
  getWorkItem,
  getWorkItemSource,
  getWorkItemSourceDiagnostics,
  listArtifacts,
  listExecutionTasks,
  listRunEvents,
  listRuns,
  listWorkItems,
  reconcileSources,
  saveSource,
  saveSourceBody,
  setArchived,
  startStageRun,
  submitRunInput,
  updateTitle,
} from "../src/daemon/coordinator.ts";
import { cancelRun } from "../src/daemon/run-control.ts";
import { appendRunEvent, insertRun, listRunEvents as listRunEventsOwner, nextAttempt } from "../src/daemon/run.ts";
import {
  createCoordinatorRuntimeOwner,
  type CoordinatorRuntime,
  withRepositoryMutation,
} from "../src/daemon/runtime.ts";
import { reconcileCoherentRepositorySources, reconcileExactRepositorySources } from "../src/daemon/settings.ts";
import { connectedRepositoryStates } from "../src/daemon/settings-readiness.ts";
import { classifyHttpFailure } from "../src/daemon/server.ts";
import { runStageTurn } from "../src/daemon/stage.ts";
import { removeRegularFileExpectedHash } from "../src/shell/file-write.ts";
import { readProjectManifestSnapshot } from "../src/shell/project.ts";
import { resolveHeadCommit } from "../src/shell/repository.ts";
import { newRunId, newWorkItemId, nowIsoDateTime, sha256Text } from "../src/shell/runtime.ts";
import {
  loadArtifactsForWorkItem,
  loadWorkItems,
  migrateWorkItemSourcePathsForRepository,
  openOrderDatabase,
  promoteIdeaToR1,
  storeWorkItem,
  updateWorkItemLifecycle,
} from "../src/shell/sqlite.ts";
import {
  createWorkItemSourceFile,
  readWorkItemArchived,
  readWorkItemSource,
  replaceWorkItemSourceFile,
  setWorkItemArchivedFile,
} from "../src/shell/work-item-source.ts";
import { conformStage, prepareSignoffFixture, signOffFixture } from "./daemon-fixtures.ts";

const requireArg = (args: readonly string[], index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`scenario argument ${index} is required`);
  return value;
};

const config = (roots: readonly string[], model: OrderConfig["model"] = null): OrderConfig =>
  OrderConfigSchema.parse({ version: 4, model, repositoryRoots: roots, referenceRoots: [] });

const shellModel = { providerID: "opencode", id: "glm-5.3-flash-free" };

const runtimeFor = (
  database: Database,
  stateRoot: string,
  roots: readonly string[],
  model: OrderConfig["model"] = shellModel,
): CoordinatorRuntime => createCoordinatorRuntime(database, stateRoot, process.env, config(roots, model));

const settlementBody = (bodyMarkdown: string): string =>
  `${bodyMarkdown}\n\nExact settlement recovery proof.\n`;

const createInput = (
  projectId: string,
  title: string,
  derivedFromWorkItemId: string | null = null,
): CreateWorkItemSource =>
  CreateWorkItemSourceSchema.parse({
    projectId,
    schemaId: "change-v1",
    title,
    concernIds: ["shell"],
    ...(derivedFromWorkItemId === null ? {} : { derivedFromWorkItemId }),
  });

const sourceMarkdown = (
  id: string,
  title: string,
  projectId = "fixture",
  schemaId = "change-v1",
  derivedFromWorkItemId: string | null = null,
): string =>
  renderWorkItemSourceMarkdown(
    WorkItemSourceMetadataSchema.parse({
      formatVersion: 1,
      id,
      projectId,
      concernIds: ["shell"],
      schemaId,
      ...(derivedFromWorkItemId === null ? {} : { derivedFromWorkItemId }),
    }),
    WorkItemTitleSchema.parse(title),
  );

/** The signed AWAITING_SIGNOFF WorkItem and its Approval, previously built by
 * seedSignoffScript, now owned by the released typed fixture module. */
const seedSignedFixture = async (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
): Promise<{ work: WorkItem; approval: Awaited<ReturnType<typeof signOffFixture>> }> => {
  const work = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", null);
  for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"] as const) {
    const artifact = await currentFileArtifact(
      runtime,
      work,
      { R1: "docs/r1.md", R2: "docs/r2.md", DESIGN: "docs/design.md", PLAN: "docs/plan.md", R3: "docs/r3.md" }[stage],
      stage,
      AuthorityLayerSchema.parse({ R1: "P1", R2: "P3", DESIGN: "P6", PLAN: "P7", R3: "P7" }[stage]),
    );
    await conformStage(runtime, work.id, stage, artifact);
  }
  const approval = await signOffFixture(runtime, work.id, "human");
  return { work, approval };
};

/** U2-P02: publication mode, duplicate refusal, stale guard and exact removal. */
const publication = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const id = newWorkItemId();
  const markdown = sourceMarkdown(id, "publication proof");
  const created = createWorkItemSourceFile(repository, "docs/order/work-items", id, markdown);
  const target = join(repository, created.path);
  const mode = statSync(target).mode & 0o777;
  let duplicate: string | null = null;
  try {
    createWorkItemSourceFile(repository, "docs/order/work-items", id, markdown);
  } catch (error) {
    duplicate = String(error);
  }
  const stale = replaceWorkItemSourceFile(
    repository,
    created.path,
    Sha256Schema.parse(`sha256:${"0".repeat(64)}`),
    markdown.replace("publication proof", "stale proof"),
  );
  const current = readWorkItemSource(repository, created.path);
  const removalTarget = join(repository, "docs/remove-me.md");
  const removalBytes = "remove me\n";
  writeFileSync(removalTarget, removalBytes, { mode: 0o600 });
  const removal = removeRegularFileExpectedHash(removalTarget, sha256Text(removalBytes));
  console.log(
    JSON.stringify({
      created,
      mode,
      duplicate,
      stale,
      currentSha256: current.sha256,
      bytes: readFileSync(target, "utf8"),
      removal,
      removalAbsent: !existsSync(removalTarget),
    }),
  );
};

/** U2-P08: source shell archive marker round trip. */
const sourceShell = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const id = newWorkItemId();
  const markdown = sourceMarkdown(id, "source shell proof");
  const created = createWorkItemSourceFile(repository, "docs/order/work-items", id, markdown);
  setWorkItemArchivedFile(repository, "docs/order/work-items", id, true);
  const archived = readWorkItemArchived(repository, "docs/order/work-items", id);
  setWorkItemArchivedFile(repository, "docs/order/work-items", id, false);
  const restored = readWorkItemArchived(repository, "docs/order/work-items", id);
  const current = readWorkItemSource(repository, created.path);
  console.log(JSON.stringify({ created, archived, restored, currentSha256: current.sha256 }));
};

/** U2-C02: one exact real source publication and its failed durable settlement,
 * followed by exact recovery. The uncertain variants inject one real marker
 * directory fsync fault after the link/unlink and after temporary files are gone. */
const sourceSettlement = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const unrelated = requireArg(args, 1);
  const state = requireArg(args, 2);
  const selectedEffect = requireArg(args, 3);
  const uncertain = selectedEffect.endsWith("-uncertain");
  const effect = selectedEffect.replace(/-uncertain$/, "");

  type Fsync = typeof import("node:fs")["fsyncSync"];
  const mutableFs = createRequire(import.meta.url)("node:fs") as { fsyncSync: Fsync };
  const importedFs = await import("node:fs");
  const originalFsync = mutableFs.fsyncSync;
  let markerTarget: string | null = null;
  let faultCount = 0;
  if (uncertain) {
    mutableFs.fsyncSync = ((fd: number): void => {
      if (
        markerTarget !== null &&
        importedFs.fstatSync(fd).isDirectory() &&
        importedFs.readlinkSync(`/proc/self/fd/${fd}`) === dirname(markerTarget) &&
        importedFs.existsSync(markerTarget) === (effect === "archive") &&
        !importedFs.readdirSync(dirname(markerTarget)).some((name) => name.startsWith(".order-write-"))
      ) {
        faultCount++;
        markerTarget = null;
        throw Object.assign(new Error("fixture marker directory sync failure"), { code: "EIO" });
      }
      return originalFsync(fd);
    }) as Fsync;
    if (importedFs.fsyncSync !== mutableFs.fsyncSync) {
      throw new TypeError("fixture cannot intercept the actual fsync binding");
    }
  }

  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository, unrelated], null);
    const owner = createCoordinatorRuntimeOwner(runtime);
    const manifest = readProjectManifestSnapshot(repository);
    const sourceRoot = manifest.manifest.workItems.root;
    const recover = () => reconcileExactRepositorySources(owner, repository, manifest.sha256);
    const create = (projectId: string, title: string) =>
      createWorkItem(runtime, createInput(projectId, title));

    try {
      const other = await create("unrelated-settlement", "Unrelated owner");
      const unrelatedSnapshot = JSON.stringify({
        item: getWorkItem(runtime, other.id),
        artifacts: loadArtifactsForWorkItem(database, other.id),
        bytes: readFileSync(join(unrelated, other.sourcePath), "utf8"),
      });
      let item: WorkItem | null = effect === "create" ? null : await create("fixture", "Original title");
      if (effect === "restore" && item !== null) {
        item = await setArchived(runtime, item.id, { expectedArchived: false, archived: true });
      }
      const oldSource = item === null ? null : readWorkItemSource(repository, item.sourcePath);
      const oldRows = JSON.stringify(loadWorkItems(database));
      const oldCount = loadWorkItems(database).length;
      const oldHistory =
        item === null
          ? null
          : JSON.stringify({
              runs: listRuns(runtime, item.id),
              artifacts: loadArtifactsForWorkItem(database, item.id),
            });
      const expectedBody = oldSource === null ? null : settlementBody(oldSource.bodyMarkdown);
      const expectedBytes =
        oldSource === null
          ? null
          : effect === "body" || effect === "full-source"
            ? recomposeWorkItemSourceBody(oldSource.markdown, settlementBody(oldSource.bodyMarkdown))
            : effect === "title"
              ? rewriteWorkItemSourceTitle(oldSource.markdown, WorkItemTitleSchema.parse("Revised title"))
              : oldSource.markdown;

      if (uncertain) {
        if (item === null) throw new TypeError("uncertain settlement requires a WorkItem");
        markerTarget = join(repository, workItemArchiveMarkerPath(sourceRoot, item.id));
      } else {
        database.exec(
          effect === "create"
            ? "CREATE TEMP TRIGGER refuse_source_settlement BEFORE INSERT ON workItems BEGIN SELECT RAISE(ABORT,'fixture source rollback'); END;"
            : "CREATE TEMP TRIGGER refuse_source_settlement BEFORE UPDATE ON workItems BEGIN SELECT RAISE(ABORT,'fixture source rollback'); END;",
        );
      }

      let failure: ReturnType<typeof classifyHttpFailure> | null = null;
      try {
        if (effect === "create") await create("fixture", "Recovered creation");
        else if (effect === "body" && oldSource !== null && expectedBody !== null) {
          await saveSourceBody(runtime, item!.id, {
            expectedSha256: oldSource.sha256,
            bodyMarkdown: expectedBody,
          });
        } else if (effect === "full-source" && oldSource !== null && expectedBytes !== null) {
          await saveSource(runtime, item!.id, {
            expectedSha256: oldSource.sha256,
            markdown: expectedBytes,
          });
        } else if (effect === "title" && oldSource !== null) {
          await updateTitle(runtime, item!.id, UpdateWorkItemTitleSchema.parse({
            expectedSourceSha256: oldSource.sha256,
            title: "Revised title",
          }));
        } else if (item !== null) {
          await setArchived(runtime, item.id, {
            expectedArchived: effect === "restore",
            archived: effect === "archive",
          });
        }
      } catch (error) {
        failure = classifyHttpFailure(error);
      }
      if (uncertain && faultCount !== 1) throw new Error("actual marker synchronization fault was not observed exactly once");
      if (failure === null || failure.sourceDiagnostic === null) {
        throw new Error("settlement failure lacked its exact diagnostic");
      }
      const diagnostic = failure.sourceDiagnostic;
      if (diagnostic.code !== "SOURCE_SETTLEMENT_REQUIRED") {
        throw new Error("settlement failure diagnostic was not SOURCE_SETTLEMENT_REQUIRED");
      }
      const id = diagnostic.workItemId;
      const path = diagnostic.path;
      if (id === null || path === null) {
        throw new Error("settlement diagnostic lacked exact path and WorkItem identity");
      }
      const published = readWorkItemSource(repository, path);
      const markerPath = join(repository, workItemArchiveMarkerPath(sourceRoot, id));
      const sourcePath = join(repository, path);
      const fileIdentity = (): readonly [number, number, string] => {
        const stat = statSync(sourcePath);
        return [stat.dev, stat.ino, readFileSync(sourcePath, "utf8")];
      };
      const markerIdentity = (): readonly [number, number, string] | null => {
        if (!existsSync(markerPath)) return null;
        const stat = statSync(markerPath);
        return [stat.dev, stat.ino, readFileSync(markerPath, "utf8")];
      };
      const publication = JSON.stringify({ source: fileIdentity(), marker: markerIdentity() });
      const marker = readWorkItemArchived(repository, sourceRoot, id);
      const afterFailure = {
        exactDiagnostic:
          failure.status === 409 &&
          failure.code === "WORK_ITEM_SOURCE_CONFLICT" &&
          diagnostic.code === "SOURCE_SETTLEMENT_REQUIRED" &&
          diagnostic.projectId === "fixture" &&
          diagnostic.path === workItemDocumentPath(sourceRoot, id, "SOURCE") &&
          diagnostic.workItemId === published.metadata.id &&
          (item === null || id === item.id) &&
          failure.staleAuthorityOwner === null &&
          failure.message.includes(uncertain ? "File publication readback or synchronization failed" : "fixture source rollback"),
        rowsUnchanged: JSON.stringify(loadWorkItems(database)) === oldRows,
        publishedExact:
          effect === "create"
            ? published.title === "Recovered creation" &&
              published.metadata.projectId === "fixture" &&
              published.metadata.schemaId === "change-v1" &&
              JSON.stringify(published.metadata.concernIds) === JSON.stringify(["shell"])
            : published.markdown === expectedBytes &&
              JSON.stringify(published.metadata) === JSON.stringify(oldSource!.metadata),
        markerExact: marker === (effect === "archive"),
        notLatched: runtime.infrastructureFault === null,
        guardsReleased:
          runtime.operatorMutations.size === 0 &&
          runtime.repositoryPathMutations.size === 0 &&
          runtime.repositorySourceEffects.size === 0,
      };
      if (!uncertain) database.exec("DROP TRIGGER refuse_source_settlement");
      await recover();
      const recovered = getWorkItem(runtime, id);
      const recoveredSnapshot = JSON.stringify(recovered);
      const recoveredCount = loadWorkItems(database).length;
      await recover();
      const history = JSON.stringify({
        runs: listRuns(runtime, id),
        artifacts: loadArtifactsForWorkItem(database, id),
      });
      console.log(
        JSON.stringify({
          afterFailure,
          exactRecovery:
            recovered.id === id &&
            recovered.sourcePath === path &&
            recovered.sourceSha256 === published.sha256 &&
            recovered.title === published.title &&
            recovered.stage === "IDEA" &&
            recovered.status === "ACTIVE" &&
            recovered.outcome === null &&
            recovered.archived === (effect === "archive"),
          noDuplicate:
            recoveredCount === oldCount + (effect === "create" ? 1 : 0) &&
            loadWorkItems(database).length === recoveredCount,
          noReplay: publication === JSON.stringify({ source: fileIdentity(), marker: markerIdentity() }),
          idempotent: recoveredSnapshot === JSON.stringify(getWorkItem(runtime, id)),
          historyPreserved:
            listRuns(runtime, id).length === 0 && (oldHistory === null || history === oldHistory),
          queueExact:
            listWorkItems(runtime).some((row) => row.id === id) === (effect !== "archive") &&
            listWorkItems(runtime, true).filter((row) => row.id === id).length === 1,
          unrelatedUnchanged:
            unrelatedSnapshot ===
            JSON.stringify({
              item: getWorkItem(runtime, other.id),
              artifacts: loadArtifactsForWorkItem(database, other.id),
              bytes: readFileSync(join(unrelated, other.sourcePath), "utf8"),
            }),
          guardsReleased:
            runtime.operatorMutations.size === 0 &&
            runtime.repositoryPathMutations.size === 0 &&
            runtime.repositorySourceEffects.size === 0,
        }),
      );
    } finally {
      mutableFs.fsyncSync = originalFsync;
    }
  } finally {
    database.close();
  }
};

/** U2-C02.02: selected-root recovery isolation and claims. */
const rootRecovery = async (args: readonly string[]): Promise<void> => {
  const selected = requireArg(args, 0);
  const other = requireArg(args, 1);
  const state = requireArg(args, 2);
  const database = openOrderDatabase(state);
  try {
    const settingsConfig = config([selected, other], null);
    const newRuntime = () => createCoordinatorRuntime(database, state, process.env, settingsConfig);
    const runtime = newRuntime();
    const one = await createWorkItem(runtime, createInput("root-recovery-selected", "Selected root"));
    const two = await createWorkItem(runtime, createInput("root-recovery-other", "Unrelated root"));
    const manifest = readProjectManifestSnapshot(selected);
    const oldRoot = manifest.manifest.workItems.root;
    const draft = join(selected, workItemDocumentPath(oldRoot, one.id, "R1"));
    writeFileSync(draft, "# Retained draft\n");
    await reconcileSources(runtime, [selected]);
    const retained = listArtifacts(runtime, one.id);
    if (
      !retained.some(
        (artifact) =>
          artifact.role === "R1" &&
          artifact.repositoryPath === workItemDocumentPath(oldRoot, one.id, "R1"),
      )
    ) {
      throw Error("unchanged SOURCE did not discover its present draft");
    }
    const unrelatedBefore = getWorkItem(runtime, two.id);
    const unrelatedPath = join(other, two.sourcePath);
    writeFileSync(
      unrelatedPath,
      readFileSync(unrelatedPath, "utf8").replace("# Unrelated root", "# Changed outside selected root"),
    );
    const draftConflict = join(selected, workItemDocumentPath(oldRoot, one.id, "R2"));
    mkdirSync(draftConflict);
    const restarted = newRuntime();
    await reconcileCoherentRepositorySources(restarted, [selected]);
    const isolated = restarted.repositorySourceAttention.has(selected);
    const owner = createCoordinatorRuntimeOwner(restarted);
    const states = await connectedRepositoryStates(settingsConfig, restarted);
    const selectedState = states.find((entry) => entry.repositoryRoot === selected);
    if (selectedState === undefined) throw Error("selected repository state is missing");
    const attempt = async (root: string, hash: string): Promise<string | null> => {
      try {
        await reconcileExactRepositorySources(owner, root, Sha256Schema.parse(hash));
        return null;
      } catch (error) {
        return String(error);
      }
    };
    let ordinaryRefusal: string | null = null;
    try {
      await withRepositoryMutation(restarted, selected, ["."], () => {
        throw Error("ordinary mutation effect was admitted");
      });
    } catch (error) {
      ordinaryRefusal = String(error);
    }
    const stale = await attempt(selected, `sha256:${"0".repeat(64)}`);
    const foreign = await attempt(state, manifest.sha256);
    const surplus = ReconcileWorkItemSourcesCommandSchema.safeParse({
      repositoryRoot: selected,
      expectedManifestSha256: manifest.sha256,
      extra: true,
    }).success;
    migrateWorkItemSourcePathsForRepository(database, selected, oldRoot, "docs/order/unselected");
    const mixed = await attempt(selected, manifest.sha256);
    migrateWorkItemSourcePathsForRepository(database, selected, "docs/order/unselected", oldRoot);
    rmdirSync(draftConflict);
    const beforeRecovery = listArtifacts(restarted, one.id);
    const recovered = await attempt(selected, manifest.sha256);
    const repeated = await attempt(selected, manifest.sha256);
    let competing: string | null = null;
    await withRepositoryMutation(restarted, selected, ["."], async () => {
      competing = await attempt(selected, manifest.sha256);
    });
    console.log(
      JSON.stringify({
        isolated,
        attention: selectedState.attention,
        stale,
        foreign,
        surplus,
        mixed,
        recovered,
        repeated,
        ordinaryRefusal,
        competing,
        claimsReleased:
          restarted.repositoryPathMutations.size === 0 && restarted.repositorySourceEffects.size === 0,
        cleared: !restarted.repositorySourceAttention.has(selected),
        unchangedSnapshot:
          JSON.stringify(retained) === JSON.stringify(beforeRecovery) &&
          JSON.stringify(retained) === JSON.stringify(listArtifacts(restarted, one.id)),
        unchangedOther: JSON.stringify(unrelatedBefore) === JSON.stringify(getWorkItem(restarted, two.id)),
        unrelatedBytesRetained: readFileSync(unrelatedPath, "utf8").includes("# Changed outside selected root"),
      }),
    );
  } finally {
    database.close();
  }
};

/** Cross-project IDEA source reclassification refusal. */
const reclassification = async (args: readonly string[]): Promise<void> => {
  const originalRepository = requireArg(args, 0);
  const reclassifiedRepository = requireArg(args, 1);
  const state = requireArg(args, 2);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [originalRepository, reclassifiedRepository]);
    const created = await createWorkItem(runtime, createInput("original", "reclassify before R1"));
    const source = readWorkItemSource(runtime.config.repositoryRoots[0]!, created.sourcePath);
    const changedMarkdown = renderWorkItemSourceMarkdown(
      WorkItemSourceMetadataSchema.parse({ ...source.metadata, projectId: "reclassified" }),
      source.title,
    );
    replaceWorkItemSourceFile(runtime.config.repositoryRoots[0]!, source.path, source.sha256, changedMarkdown);
    const reconciliation = await reconcileSources(runtime);
    let startError: string | null = null;
    try {
      await startStageRun(runtime, created.id, "INTERACTIVE");
    } catch (error) {
      startError = error instanceof Error ? error.message : String(error);
    }
    const updated = getWorkItem(runtime, created.id);
    console.log(
      JSON.stringify({
        codes: reconciliation.diagnostics.map((item) => item.code),
        projectId: updated.projectId,
        repositoryRoot: updated.repositoryRoot,
        startError,
        runCount: listRuns(runtime, created.id).length,
      }),
    );
  } finally {
    database.close();
  }
};

/** Same-project investigation/audit lineage and delivery-only remediation. */
const remediationLineage = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const parentSchemaId = requireArg(args, 2);
  const parentOutcome = requireArg(args, 3);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const root = runtime.config.repositoryRoots[0]!;
    const parentId = newWorkItemId();
    const parentMarkdown = renderWorkItemSourceMarkdown(
      WorkItemSourceMetadataSchema.parse({
        formatVersion: 1,
        id: parentId,
        projectId: "fixture",
        concernIds: ["shell"],
        schemaId: parentSchemaId,
      }),
      WorkItemTitleSchema.parse("finished investigation"),
    );
    const created = createWorkItemSourceFile(root, "docs/order/work-items", parentId, parentMarkdown);
    const parentSource = readWorkItemSource(root, created.path);
    storeWorkItem(
      database,
      WorkItemSchema.parse({
        id: parentId,
        projectId: "fixture",
        repositoryRoot: repository,
        title: parentSource.title,
        origin: "DISCOVERED",
        schemaId: parentSchemaId,
        sourcePath: parentSource.path,
        sourceSha256: parentSource.sha256,
        derivedFromWorkItemId: null,
        stage: "COMPLETE",
        status: "COMPLETE",
        outcome: parentOutcome,
        concernIds: ["shell"],
        archived: false,
        createdAt: nowIsoDateTime(),
      }),
    );
    const child = await createWorkItem(runtime, {
      ...createInput("fixture", "remediate finding"),
      derivedFromWorkItemId: parentId,
    });
    let invalidChildRejected = false;
    try {
      await createWorkItem(runtime, {
        ...CreateWorkItemSourceSchema.parse({
          projectId: "fixture",
          schemaId: "audit-v1",
          title: "not remediation",
          concernIds: ["shell"],
        }),
        derivedFromWorkItemId: parentId,
      });
    } catch {
      invalidChildRejected = true;
    }
    const selfId = newWorkItemId();
    createWorkItemSourceFile(
      root,
      "docs/order/work-items",
      selfId,
      sourceMarkdown(selfId, "self linked", "fixture", "change-v1", selfId),
    );
    const reconciliation = await reconcileSources(runtime);
    console.log(
      JSON.stringify({
        childParent: child.derivedFromWorkItemId,
        childSchema: child.schemaId,
        invalidChildRejected,
        selfCodes: reconciliation.diagnostics.map((item) => item.code),
      }),
    );
  } finally {
    database.close();
  }
};

/** U2-P03: exact repository-path claims admit only the owning consumer. */
const mutationConsumers = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const root = runtime.config.repositoryRoots[0]!;
    const seed = (title: string) => createWorkItem(runtime, createInput("fixture", title));
    const refuse = async (operation: () => Promise<unknown>): Promise<string | null> => {
      try {
        await operation();
        return null;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    };
    const item = await seed("Original owner");
    const other = await seed("Independent owner");
    const source = await getWorkItemSource(runtime, item.id);
    const otherSource = await getWorkItemSource(runtime, other.id);
    const status = await getDocumentationGitStatus(runtime, item.id);
    const command = CommitWorkItemDocumentationSchema.parse({
      expectedHeadCommit: status.headCommit,
      expectedPaths: status.paths
        .filter((path) => path.state === "UNTRACKED" || path.state === "MODIFIED" || path.state === "DELETED")
        .map((path) => ({
          repositoryPath: path.repositoryPath,
          sha256: path.state === "DELETED" ? null : path.workingTreeSha256,
        })),
    });
    const before = JSON.stringify(getWorkItem(runtime, item.id));
    const head = await resolveHeadCommit(root);
    const marker = workItemArchiveMarkerPath("docs/order/work-items", item.id);
    let release: () => void = () => undefined;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const claimed = withRepositoryMutation(runtime, root, [source.path, marker], () => hold);
    let refused: Array<string | null>;
    let independent: string;
    try {
      refused = [
        await refuse(() => saveSource(runtime, item.id, { expectedSha256: source.sha256, markdown: source.markdown })),
        await refuse(() =>
          updateTitle(runtime, item.id, UpdateWorkItemTitleSchema.parse({
            expectedSourceSha256: source.sha256,
            title: "Forbidden",
          })),
        ),
        await refuse(() => setArchived(runtime, item.id, { expectedArchived: false, archived: true })),
        await refuse(() => commitDocumentation(runtime, item.id, command)),
        await refuse(() => reconcileSources(runtime, [root], true)),
      ];
      const independentResult = await updateTitle(
        runtime,
        other.id,
        UpdateWorkItemTitleSchema.parse({ expectedSourceSha256: otherSource.sha256, title: "Independent changed" }),
      );
      independent = independentResult.tag;
      if (
        JSON.stringify(getWorkItem(runtime, item.id)) !== before ||
        readFileSync(join(root, source.path), "utf8") !== source.markdown ||
        existsSync(join(root, marker)) ||
        (await resolveHeadCommit(root)) !== head
      ) {
        throw Error("refused command performed an effect");
      }
    } finally {
      release();
      await claimed;
    }
    const committed = await commitDocumentation(runtime, item.id, command);
    const title = await updateTitle(
      runtime,
      item.id,
      UpdateWorkItemTitleSchema.parse({ expectedSourceSha256: source.sha256, title: "Admitted owner" }),
    );
    const archived = await setArchived(runtime, item.id, { expectedArchived: false, archived: true });
    console.log(
      JSON.stringify({
        refused,
        independent,
        committed: committed.gitCommit !== head,
        title: title.tag,
        archived: archived.archived,
        claimsReleased: runtime.repositoryPathMutations.size === 0 && runtime.operatorMutations.size === 0,
      }),
    );
  } finally {
    database.close();
  }
};

/** Source and archive-marker changes through exact documentation Git commands. */
const documentationGit = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const created = await createWorkItem(runtime, createInput("fixture", "Git managed source"));
    const changedPaths = (status: Awaited<ReturnType<typeof getDocumentationGitStatus>>) =>
      CommitWorkItemDocumentationSchema.parse({
        expectedHeadCommit: status.headCommit,
        expectedPaths: status.paths
          .filter((path) => path.state === "MODIFIED" || path.state === "UNTRACKED" || path.state === "DELETED")
          .map((path) => ({
            repositoryPath: path.repositoryPath,
            sha256: path.state === "DELETED" ? null : path.workingTreeSha256,
          })),
      });
    const sourceStatus = await getDocumentationGitStatus(runtime, created.id);
    const sourceCommit = await commitDocumentation(runtime, created.id, changedPaths(sourceStatus));
    await setArchived(runtime, created.id, { expectedArchived: false, archived: true });
    const archiveStatus = await getDocumentationGitStatus(runtime, created.id);
    const archiveCommit = await commitDocumentation(runtime, created.id, changedPaths(archiveStatus));
    await setArchived(runtime, created.id, { expectedArchived: true, archived: false });
    const restoreStatus = await getDocumentationGitStatus(runtime, created.id);
    const restoreCommit = await commitDocumentation(runtime, created.id, changedPaths(restoreStatus));
    const finalStatus = await getDocumentationGitStatus(runtime, created.id);
    console.log(
      JSON.stringify({ sourceStatus, sourceCommit, archiveStatus, archiveCommit, restoreStatus, restoreCommit, finalStatus }),
    );
  } finally {
    database.close();
  }
};

/** Canonical title and archive marker with no lifecycle mutation. */
const titleArchive = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const root = runtime.config.repositoryRoots[0]!;
    const created = await createWorkItem(runtime, createInput("fixture", "Original title"));
    const source = await getWorkItemSource(runtime, created.id);
    const titleWrite = await updateTitle(
      runtime,
      created.id,
      UpdateWorkItemTitleSchema.parse({ expectedSourceSha256: source.sha256, title: "Renamed title" }),
    );
    const renamed = getWorkItem(runtime, created.id);
    const beforeArchiveLifecycle = { stage: renamed.stage, status: renamed.status, outcome: renamed.outcome };
    const archived = await setArchived(runtime, created.id, { expectedArchived: false, archived: true });
    const defaultQueue = listWorkItems(runtime).map((item) => item.id);
    const allQueue = listWorkItems(runtime, true).map((item) => item.id);
    const marker = readWorkItemArchived(root, "docs/order/work-items", created.id);
    const restored = await setArchived(runtime, created.id, { expectedArchived: true, archived: false });
    console.log(
      JSON.stringify({ titleWrite, renamed, beforeArchiveLifecycle, archived, defaultQueue, allQueue, marker, restored }),
    );
  } finally {
    database.close();
  }
};

/** Discover an existing source and bind its exact hash into R1 context. */
const sourceDiscovery = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const root = runtime.config.repositoryRoots[0]!;
    const id = newWorkItemId();
    const created = createWorkItemSourceFile(root, "docs/order/work-items", id, sourceMarkdown(id, "discovered source"));
    const reconciliation = await reconcileSources(runtime);
    const discovered = getWorkItem(runtime, id);
    promoteIdeaToR1(database, id);
    const r1 = getWorkItem(runtime, id);
    const before = await resolveStageContext(runtime, r1, "R1");
    const source = readWorkItemSource(root, discovered.sourcePath);
    const changed = replaceWorkItemSourceFile(
      root,
      source.path,
      source.sha256,
      source.markdown.replace("# discovered source", "# externally changed source"),
    );
    await reconcileSources(runtime);
    const after = await resolveStageContext(runtime, getWorkItem(runtime, id), "R1");
    const updated = getWorkItem(runtime, id);
    console.log(
      JSON.stringify({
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
      }),
    );
  } finally {
    database.close();
  }
};

/** Productive stage start is blocked when the canonical source is missing. */
const missingSourceBoundary = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const created = await createWorkItem(runtime, createInput("fixture", "missing source boundary"));
    unlinkSync(join(runtime.config.repositoryRoots[0]!, created.sourcePath));
    let rejected = false;
    try {
      await startStageRun(runtime, created.id, "INTERACTIVE");
    } catch {
      rejected = true;
    }
    const after = getWorkItem(runtime, created.id);
    const diagnostics = await getWorkItemSourceDiagnostics(runtime);
    console.log(
      JSON.stringify({
        rejected,
        stage: after.stage,
        status: after.status,
        diagnostics: diagnostics.filter((item) => item.workItemId === created.id).map((item) => item.code),
      }),
    );
  } finally {
    database.close();
  }
};

/** Completed sources stay diagnostic-only and preserve terminal history. */
const completedSource = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const root = runtime.config.repositoryRoots[0]!;
    const created = await createWorkItem(runtime, createInput("fixture", "completed immutable source"));
    updateWorkItemLifecycle(database, created.id, {
      stage: "COMPLETE",
      status: "COMPLETE",
      outcome: "DUPLICATE",
    });
    const terminal = getWorkItem(runtime, created.id);
    const source = readWorkItemSource(root, terminal.sourcePath);
    const write = replaceWorkItemSourceFile(
      root,
      source.path,
      source.sha256,
      source.markdown.replace("# completed immutable source", "# changed after completion"),
    );
    const reconciliation = await reconcileSources(runtime);
    const after = getWorkItem(runtime, created.id);
    console.log(
      JSON.stringify({
        write,
        codes: reconciliation.diagnostics.filter((item) => item.workItemId === created.id).map((item) => item.code),
        stage: after.stage,
        status: after.status,
        outcome: after.outcome,
        sourceSha256: after.sourceSha256,
        originalSha256: terminal.sourceSha256,
      }),
    );
  } finally {
    database.close();
  }
};

/** An identical-byte source save does not invalidate lifecycle state. */
const identicalByteSave = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const root = runtime.config.repositoryRoots[0]!;
    const created = await createWorkItem(runtime, createInput("fixture", "no-op source save"));
    updateWorkItemLifecycle(database, created.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
    const before = getWorkItem(runtime, created.id);
    const source = readWorkItemSource(root, before.sourcePath);
    const saved = await saveSource(runtime, before.id, {
      expectedSha256: source.sha256,
      markdown: source.markdown,
    });
    const after = getWorkItem(runtime, before.id);
    console.log(
      JSON.stringify({
        saved,
        beforeStage: before.stage,
        afterStage: after.stage,
        beforeSha: before.sourceSha256,
        afterSha: after.sourceSha256,
      }),
    );
  } finally {
    database.close();
  }
};

/** STALE is returned before parsing an invalid buffer, preserving newer bytes. */
const staleSaveBuffer = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const root = runtime.config.repositoryRoots[0]!;
    const created = await createWorkItem(runtime, createInput("fixture", "source stale"));
    const source = readWorkItemSource(root, created.sourcePath);
    const newerMarkdown = source.markdown.replace("# source stale", "# newer source");
    const external = replaceWorkItemSourceFile(root, source.path, source.sha256, newerMarkdown);
    const stale = await saveSource(runtime, created.id, {
      expectedSha256: source.sha256,
      markdown: "this is not valid WorkItem Markdown",
    });
    const exact = readFileSync(join(root, source.path), "utf8");
    // Adopt the external publication through the real source owner before the
    // canonical WorkItem readback; the STALE guard must have preserved the bytes.
    await reconcileSources(runtime);
    const after = getWorkItem(runtime, created.id);
    console.log(JSON.stringify({ external, stale, exact, title: after.title, stage: after.stage }));
  } finally {
    database.close();
  }
};

/** A waiting STAGE Run revalidates source freshness before recording input. */
const waitingRunRevalidation = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const root = runtime.config.repositoryRoots[0]!;
    const { work, approval } = await seedSignedFixture(runtime, repository);
    updateWorkItemLifecycle(database, work.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
    const planWorkItem = getWorkItem(runtime, work.id);
    const context = await resolveStageContext(runtime, planWorkItem, "PLAN");
    const waiting = insertRun(
      runtime,
      RunSchema.parse({
        id: newRunId(),
        workItemId: work.id,
        executionTaskId: null,
        stage: "PLAN",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "WAITING_FOR_INPUT",
        attempt: nextAttempt(runtime, work.id, "PLAN", null),
        baselineCommit: approval.baselineCommit,
        contextHash: context.contextHash,
        providerSessionId: null,
        terminalClassification: null,
        startedAt: nowIsoDateTime(),
        endedAt: null,
      }),
    );
    appendRunEvent(
      runtime,
      waiting.id,
      RunEventPayloadSchema.parse({ tag: "STAGE_STARTED", stage: "PLAN", mode: "INTERACTIVE", contextHash: context.contextHash }),
    );
    const request = appendRunEvent(
      runtime,
      waiting.id,
      RunEventPayloadSchema.parse({ tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "clarify" }),
    );
    const waitingSource = readWorkItemSource(root, planWorkItem.sourcePath);
    replaceWorkItemSourceFile(
      root,
      waitingSource.path,
      waitingSource.sha256,
      waitingSource.markdown.replace("# fixture", "# changed while waiting"),
    );
    let rejected = false;
    try {
      await submitRunInput(runtime, waiting.id, "stale answer", request.id);
    } catch {
      rejected = true;
    }
    const run = listRuns(runtime, work.id).find((candidate) => candidate.id === waiting.id);
    const events = listRunEventsOwner(runtime, waiting.id);
    await cancelRun(runtime, waiting.id);
    await reconcileSources(runtime);
    console.log(
      JSON.stringify({
        rejected,
        beforeRecovery: {
          workItem: getWorkItem(runtime, work.id),
          runStatus: run?.status ?? null,
          receivedCount: events.filter((event) => event.event.tag === "HUMAN_INPUT_RECEIVED").length,
          conformanceFailures: events.filter((event) => event.event.tag === "CONFORMANCE_FAILED").length,
        },
        afterRecovery: getWorkItem(runtime, work.id),
      }),
    );
  } finally {
    database.close();
  }
};

/** A resumed STAGE session is rejected after a clean source HEAD advance. */
const resumedStageHeadAdvance = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const { work, approval } = await seedSignedFixture(runtime, repository);
    updateWorkItemLifecycle(database, work.id, { stage: "PLAN", status: "ACTIVE", outcome: null });
    const planWorkItem = getWorkItem(runtime, work.id);
    const context = await resolveStageContext(runtime, planWorkItem, "PLAN");
    const waiting = insertRun(
      runtime,
      RunSchema.parse({
        id: newRunId(),
        workItemId: work.id,
        executionTaskId: null,
        stage: "PLAN",
        mode: "INTERACTIVE",
        role: "STAGE",
        triggerEventId: null,
        status: "RUNNING",
        attempt: nextAttempt(runtime, work.id, "PLAN", null),
        baselineCommit: approval.baselineCommit,
        contextHash: context.contextHash,
        providerSessionId: "session_existing",
        terminalClassification: null,
        startedAt: nowIsoDateTime(),
        endedAt: null,
      }),
    );
    const trigger = appendRunEvent(
      runtime,
      waiting.id,
      RunEventPayloadSchema.parse({
        tag: "OBSERVATION_RECORDED",
        title: "RESUME",
        detail: "resume after external commit",
        evidence: [],
      }),
    );
    runtime.activeProviders.set(waiting.id, {
      server: { process: { terminate: async () => undefined } },
      sessionId: "session_existing",
      trustedAccountId: OpenCodeAccountIdSchema.parse("cred_existing"),
      stageMaterialIdentity: Sha256Schema.parse(`sha256:${"a".repeat(64)}`),
      cancellation: new AbortController(),
    } as unknown as typeof runtime.activeProviders extends Map<unknown, infer V> ? V : never);
    Bun.spawnSync(["git", "config", "user.email", "fixture@example.com"], { cwd: repository });
    Bun.spawnSync(["git", "config", "user.name", "Fixture"], { cwd: repository });
    await Bun.write(`${repository}/head-advance.txt`, "committed change\n");
    Bun.spawnSync(["git", "add", "head-advance.txt"], { cwd: repository });
    const committed = Bun.spawnSync(["git", "commit", "-m", "advance head"], { cwd: repository });
    if (committed.exitCode !== 0) throw new Error(new TextDecoder().decode(committed.stderr));
    const result = await runStageTurn(runtime, waiting, trigger.id, context);
    const events = listRunEventsOwner(runtime, waiting.id);
    console.log(
      JSON.stringify({
        status: result.status,
        classification: result.terminalClassification,
        productiveFailures: events
          .filter((event) => event.event.tag === "PRODUCTIVE_INVOCATION_FAILED")
          .map((event) => event.event),
        providerFailures: events.filter((event) => event.event.tag === "PROVIDER_FAILED").length,
        activeProvider: runtime.activeProviders.has(waiting.id),
      }),
    );
  } finally {
    database.close();
  }
};

/** External source change routes through approval staleness back to R1. */
const approvalStalenessR1 = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const root = runtime.config.repositoryRoots[0]!;
    const { work, approval } = await seedSignedFixture(runtime, repository);
    const before = await approvalFreshness(runtime, approval);
    const current = getWorkItem(runtime, work.id);
    const currentSource = readWorkItemSource(root, current.sourcePath);
    const write = replaceWorkItemSourceFile(
      root,
      currentSource.path,
      currentSource.sha256,
      currentSource.markdown.replace("# fixture", "# changed fixture"),
    );
    const after = await approvalFreshness(runtime, approval);
    await reconcileSources(runtime);
    const updated = getWorkItem(runtime, work.id);
    const tasks = await listExecutionTasks(runtime, work.id);
    console.log(
      JSON.stringify({
        before,
        write,
        after,
        stage: updated.stage,
        status: updated.status,
        taskStates: tasks.map((task) => task.state),
      }),
    );
  } finally {
    database.close();
  }
};

/** Created and discovered sources converge on one registered semantic. */
const sourceRegistrationOwner = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const root = runtime.config.repositoryRoots[0]!;
    const created = await createWorkItem(runtime, createInput("fixture", "registration semantics"));
    const discoveredId = newWorkItemId();
    createWorkItemSourceFile(root, "docs/order/work-items", discoveredId, sourceMarkdown(discoveredId, "registration semantics"));
    const reconciliation = await reconcileSources(runtime);
    const discovered = getWorkItem(runtime, discoveredId);
    const projection = (item: WorkItem) => ({
      projectId: item.projectId,
      title: item.title,
      schemaId: item.schemaId,
      stage: item.stage,
      status: item.status,
      outcome: item.outcome,
      concernIds: item.concernIds,
      archived: item.archived,
    });
    console.log(
      JSON.stringify({
        createdOrigin: created.origin,
        discoveredOrigin: discovered.origin,
        sameSemantics: JSON.stringify(projection(created)) === JSON.stringify(projection(discovered)),
        registered: reconciliation.registered,
      }),
    );
  } finally {
    database.close();
  }
};

/** Unresolved project and concern sources stay distinct typed diagnostics. */
const sourceResolution = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const root = runtime.config.repositoryRoots[0]!;
    const unknownProjectId = newWorkItemId();
    createWorkItemSourceFile(
      root,
      "docs/order/work-items",
      unknownProjectId,
      renderWorkItemSourceMarkdown(
        WorkItemSourceMetadataSchema.parse({
          formatVersion: 1,
          id: unknownProjectId,
          projectId: "unknown-project",
          concernIds: [],
          schemaId: "change-v1",
        }),
        WorkItemTitleSchema.parse("unknown project"),
      ),
    );
    const unknownConcernId = newWorkItemId();
    createWorkItemSourceFile(
      root,
      "docs/order/work-items",
      unknownConcernId,
      renderWorkItemSourceMarkdown(
        WorkItemSourceMetadataSchema.parse({
          formatVersion: 1,
          id: unknownConcernId,
          projectId: "fixture",
          concernIds: ["missing"],
          schemaId: "change-v1",
        }),
        WorkItemTitleSchema.parse("unknown concern"),
      ),
    );
    const reconciliation = await reconcileSources(runtime);
    console.log(
      JSON.stringify({
        codes: reconciliation.diagnostics.map((item) => item.code).sort(),
        count: listWorkItems(runtime).length,
      }),
    );
  } finally {
    database.close();
  }
};

/** The deterministic source path stays authoritative when bytes are moved. */
const deterministicSourceBoundary = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const root = runtime.config.repositoryRoots[0]!;
    const created = await createWorkItem(runtime, createInput("fixture", "deterministic source boundary"));
    renameSync(join(root, created.sourcePath), join(root, "moved-work-request.md"));
    let rejected = false;
    try {
      await startStageRun(runtime, created.id, "INTERACTIVE");
    } catch {
      rejected = true;
    }
    const reconciliation = await reconcileSources(runtime);
    const after = getWorkItem(runtime, created.id);
    console.log(
      JSON.stringify({
        rejected,
        runCount: listRuns(runtime, created.id).length,
        sourcePath: after.sourcePath,
        codes: reconciliation.diagnostics.filter((item) => item.workItemId === created.id).map((item) => item.code),
      }),
    );
  } finally {
    database.close();
  }
};

/** A reused WorkItem id in a second repository creates no duplicate. */
const duplicateWorkItemId = async (args: readonly string[]): Promise<void> => {
  const repositoryA = requireArg(args, 0);
  const repositoryB = requireArg(args, 1);
  const state = requireArg(args, 2);
  const database = openOrderDatabase(state);
  try {
    const repositories = [repositoryA, repositoryB];
    const runtime = runtimeFor(database, state, repositories);
    const id = newWorkItemId();
    for (const [index, repositoryRoot] of repositories.entries()) {
      createWorkItemSourceFile(
        repositoryRoot,
        "docs/order/work-items",
        id,
        sourceMarkdown(id, "duplicate source", index === 0 ? "duplicate-a" : "duplicate-b"),
      );
    }
    const reconciliation = await reconcileSources(runtime);
    console.log(
      JSON.stringify({
        codes: reconciliation.diagnostics.map((item) => item.code),
        count: listWorkItems(runtime).length,
      }),
    );
  } finally {
    database.close();
  }
};

// Canonical fact projections. They are derived schemas, not hand-written
// success summaries: the parent imports the inferred types and asserts them.
const SourceRefSchema = z.object({ path: z.string(), sha256: z.string() });
const TagSchema = z.object({ tag: z.string() });
const TaggedHashSchema = z.object({ tag: z.string(), sha256: z.string() });
const StaleResultSchema = z.object({ tag: z.string(), currentSha256: z.string().optional() });
const LifecycleSchema = z.object({ stage: z.string(), status: z.string(), outcome: z.string().nullable() });

export const PublicationOutputSchema = z.object({
  created: SourceRefSchema,
  mode: z.number(),
  duplicate: z.string().nullable(),
  stale: StaleResultSchema,
  currentSha256: z.string(),
  bytes: z.string(),
  removal: TagSchema,
  removalAbsent: z.boolean(),
});
export type PublicationOutput = z.infer<typeof PublicationOutputSchema>;

export const SourceShellOutputSchema = z.object({
  created: SourceRefSchema,
  archived: z.boolean(),
  restored: z.boolean(),
  currentSha256: z.string(),
});
export type SourceShellOutput = z.infer<typeof SourceShellOutputSchema>;

export const SettlementOutputSchema = z.object({
  afterFailure: z.object({
    exactDiagnostic: z.boolean(),
    rowsUnchanged: z.boolean(),
    publishedExact: z.boolean(),
    markerExact: z.boolean(),
    notLatched: z.boolean(),
    guardsReleased: z.boolean(),
  }),
  exactRecovery: z.boolean(),
  noDuplicate: z.boolean(),
  noReplay: z.boolean(),
  idempotent: z.boolean(),
  historyPreserved: z.boolean(),
  queueExact: z.boolean(),
  unrelatedUnchanged: z.boolean(),
  guardsReleased: z.boolean(),
});
export type SettlementOutput = z.infer<typeof SettlementOutputSchema>;

export const RootRecoveryOutputSchema = z.object({
  isolated: z.boolean(),
  attention: z.array(z.string()),
  stale: z.string().nullable(),
  foreign: z.string().nullable(),
  surplus: z.boolean(),
  mixed: z.string().nullable(),
  recovered: z.string().nullable(),
  repeated: z.string().nullable(),
  ordinaryRefusal: z.string().nullable(),
  competing: z.string().nullable(),
  claimsReleased: z.boolean(),
  cleared: z.boolean(),
  unchangedSnapshot: z.boolean(),
  unchangedOther: z.boolean(),
  unrelatedBytesRetained: z.boolean(),
});
export type RootRecoveryOutput = z.infer<typeof RootRecoveryOutputSchema>;

export const ReclassificationOutputSchema = z.object({
  codes: z.array(z.string()),
  projectId: z.string(),
  repositoryRoot: z.string(),
  startError: z.string().nullable(),
  runCount: z.number(),
});
export type ReclassificationOutput = z.infer<typeof ReclassificationOutputSchema>;

export const RemediationOutputSchema = z.object({
  childParent: z.string().nullable(),
  childSchema: z.string(),
  invalidChildRejected: z.boolean(),
  selfCodes: z.array(z.string()),
});
export type RemediationOutput = z.infer<typeof RemediationOutputSchema>;

export const MutationConsumersOutputSchema = z.object({
  refused: z.array(z.string().nullable()),
  independent: z.string(),
  committed: z.boolean(),
  title: z.string(),
  archived: z.boolean(),
  claimsReleased: z.boolean(),
});
export type MutationConsumersOutput = z.infer<typeof MutationConsumersOutputSchema>;

const GitStatusSchema = z.object({
  blockers: z.array(z.string()),
  paths: z.array(z.object({ repositoryPath: z.string(), state: z.string() })),
});
export const DocumentationGitOutputSchema = z.object({
  sourceStatus: GitStatusSchema,
  sourceCommit: z.object({ repositoryPaths: z.array(z.string()), gitCommit: z.string() }),
  archiveStatus: GitStatusSchema,
  archiveCommit: z.object({ repositoryPaths: z.array(z.string()) }),
  restoreStatus: GitStatusSchema,
  restoreCommit: z.object({ repositoryPaths: z.array(z.string()) }),
  finalStatus: GitStatusSchema,
});
export type DocumentationGitOutput = z.infer<typeof DocumentationGitOutputSchema>;

export const TitleArchiveOutputSchema = z.object({
  titleWrite: TaggedHashSchema,
  renamed: z.object({ title: z.string() }).merge(LifecycleSchema),
  beforeArchiveLifecycle: LifecycleSchema,
  archived: z.object({ archived: z.boolean() }).merge(LifecycleSchema),
  defaultQueue: z.array(z.string()),
  allQueue: z.array(z.string()),
  marker: z.boolean(),
  restored: z.object({ archived: z.boolean() }).merge(LifecycleSchema),
});
export type TitleArchiveOutput = z.infer<typeof TitleArchiveOutputSchema>;

export const SourceDiscoveryOutputSchema = z.object({
  registered: z.array(z.string()),
  created: SourceRefSchema,
  origin: z.string(),
  schemaId: z.string(),
  sourcePath: z.string(),
  sourceSha256: z.string(),
  beforeSourceSha256: z.string(),
  beforeContextHash: z.string(),
  changed: TaggedHashSchema,
  afterSourceSha256: z.string(),
  afterContextHash: z.string(),
  updatedStage: z.string(),
  updatedTitle: z.string(),
});
export type SourceDiscoveryOutput = z.infer<typeof SourceDiscoveryOutputSchema>;

export const MissingSourceOutputSchema = z.object({
  rejected: z.boolean(),
  stage: z.string(),
  status: z.string(),
  diagnostics: z.array(z.string()),
});
export type MissingSourceOutput = z.infer<typeof MissingSourceOutputSchema>;

export const CompletedSourceOutputSchema = z.object({
  write: TagSchema,
  codes: z.array(z.string()),
  stage: z.string(),
  status: z.string(),
  outcome: z.string().nullable(),
  sourceSha256: z.string(),
  originalSha256: z.string(),
});
export type CompletedSourceOutput = z.infer<typeof CompletedSourceOutputSchema>;

export const IdenticalByteOutputSchema = z.object({
  saved: TaggedHashSchema,
  beforeStage: z.string(),
  afterStage: z.string(),
  beforeSha: z.string(),
  afterSha: z.string(),
});
export type IdenticalByteOutput = z.infer<typeof IdenticalByteOutputSchema>;

export const StaleSaveOutputSchema = z.object({
  external: TaggedHashSchema,
  stale: StaleResultSchema,
  exact: z.string(),
  title: z.string(),
  stage: z.string(),
});
export type StaleSaveOutput = z.infer<typeof StaleSaveOutputSchema>;

export const WaitingRunOutputSchema = z.object({
  rejected: z.boolean(),
  beforeRecovery: z.object({
    workItem: z.object({ stage: z.string(), status: z.string() }),
    runStatus: z.string().nullable(),
    receivedCount: z.number(),
    conformanceFailures: z.number(),
  }),
  afterRecovery: z.object({ stage: z.string(), status: z.string() }),
});
export type WaitingRunOutput = z.infer<typeof WaitingRunOutputSchema>;

export const ResumedStageOutputSchema = z.object({
  status: z.string(),
  classification: z.string().nullable(),
  productiveFailures: z.array(z.object({ classification: z.string(), detail: z.string() })),
  providerFailures: z.number(),
  activeProvider: z.boolean(),
});
export type ResumedStageOutput = z.infer<typeof ResumedStageOutputSchema>;

export const ApprovalStalenessOutputSchema = z.object({
  before: z.object({ fresh: z.boolean(), changedOwners: z.array(z.string()) }),
  write: TagSchema,
  after: z.object({ fresh: z.boolean(), changedOwners: z.array(z.string()) }),
  stage: z.string(),
  status: z.string(),
  taskStates: z.array(z.string()),
});
export type ApprovalStalenessOutput = z.infer<typeof ApprovalStalenessOutputSchema>;

export const RegistrationOutputSchema = z.object({
  createdOrigin: z.string(),
  discoveredOrigin: z.string(),
  sameSemantics: z.boolean(),
  registered: z.array(z.string()),
});
export type RegistrationOutput = z.infer<typeof RegistrationOutputSchema>;

export const ResolutionOutputSchema = z.object({ codes: z.array(z.string()), count: z.number() });
export type ResolutionOutput = z.infer<typeof ResolutionOutputSchema>;

export const DeterministicOutputSchema = z.object({
  rejected: z.boolean(),
  runCount: z.number(),
  sourcePath: z.string(),
  codes: z.array(z.string()),
});
export type DeterministicOutput = z.infer<typeof DeterministicOutputSchema>;

export const DuplicateOutputSchema = z.object({ codes: z.array(z.string()), count: z.number() });
export type DuplicateOutput = z.infer<typeof DuplicateOutputSchema>;

/** CL-T03: a confirmed R2 clarification produces a real source Save and R1 return.
 * The synthetic completed R2 history is fixture setup, not a claim that the
 * provider itself resolved the ambiguous question. Only the Save is under test. */
const r2ClarificationSource = async (args: readonly string[]): Promise<void> => {
  const repository = requireArg(args, 0);
  const state = requireArg(args, 1);
  const database = openOrderDatabase(state);
  try {
    const runtime = runtimeFor(database, state, [repository]);
    const created = await createWorkItem(runtime, createInput("fixture", "ambiguous R2 intent"));
    updateWorkItemLifecycle(database, created.id, { stage: "R2", status: "ACTIVE", outcome: null });
    const current = getWorkItem(runtime, created.id);
    const source = readWorkItemSource(repository, current.sourcePath);
    const baseline = await resolveHeadCommit(repository);
    const run = insertRun(runtime, RunSchema.parse({
      id: newRunId(), workItemId: current.id, executionTaskId: null, stage: "R2",
      mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "COMPLETED",
      attempt: nextAttempt(runtime, current.id, "R2", null), baselineCommit: baseline,
      contextHash: sha256Text("R2 clarification fixture"),
      providerSessionId: null, terminalClassification: null,
      startedAt: nowIsoDateTime(), endedAt: nowIsoDateTime(),
    }));
    appendRunEvent(runtime, run.id, RunEventPayloadSchema.parse({
      tag: "STAGE_STARTED", stage: "R2", mode: "INTERACTIVE", contextHash: run.contextHash,
    }));
    const request = appendRunEvent(runtime, run.id, RunEventPayloadSchema.parse({
      tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION",
      question: "Which exact source text and observable acceptance criterion should be used?",
    }));
    const answer = appendRunEvent(runtime, run.id, RunEventPayloadSchema.parse({
      tag: "HUMAN_INPUT_RECEIVED", requestEventId: request.id,
      text: "Target the Work request: an observable LOCAL criterion and specific outcome.",
    }));
    appendRunEvent(runtime, run.id, RunEventPayloadSchema.parse({
      tag: "AGENT_MESSAGE_FINAL", evidence: [],
      text: "Proposed source revision; human confirmation is required before any Save.",
    }));
    const amendment = "\n## Confirmed clarification\n\nThe R2 target is the Work request.\n\n| Criterion | Class | Observable outcome |\n| --- | --- | --- |\n| Confirmed requirement | LOCAL | The source contains the operator-confirmed target and outcome. |\n";
    const nextMarkdown = source.markdown + amendment;
    const stale = await saveSource(runtime, current.id, {
      expectedSha256: sha256Text("unconfirmed source revision"),
      markdown: nextMarkdown,
    });
    assert.equal(stale.tag, "STALE");
    assert.equal(readWorkItemSource(repository, current.sourcePath).sha256, source.sha256);
    const saved = await saveSource(runtime, current.id, {
      expectedSha256: source.sha256,
      markdown: nextMarkdown,
    });
    assert.equal(saved.tag, "UPDATED");
    const settled = WorkItemSchema.parse(getWorkItem(runtime, current.id));
    const readback = readWorkItemSource(repository, current.sourcePath);
    assert.equal(settled.stage, "R1");
    assert.equal(settled.status, "ACTIVE");
    assert.equal(settled.sourceSha256, readback.sha256);
    assert.equal(readback.markdown, nextMarkdown);
    assert.ok(readback.markdown.includes("Confirmed requirement | LOCAL |"));
    const history = listRunEventsOwner(runtime, run.id);
    assert.deepEqual(history.map(event => event.event.tag), [
      "STAGE_STARTED", "HUMAN_INPUT_REQUESTED", "HUMAN_INPUT_RECEIVED", "AGENT_MESSAGE_FINAL",
      "STAGE_SAVE_REQUESTED", "STAGE_ENTRY_RECORDED",
    ]);
    assert.equal(
      history.find(event => event.event.tag === "HUMAN_INPUT_RECEIVED")?.event.tag,
      "HUMAN_INPUT_RECEIVED",
    );
    assert.notEqual(answer.id, request.id);
    console.log(JSON.stringify(settled));
  } finally {
    database.close();
  }
};

type ScenarioName =
  | "u2-p02-publication"
  | "u2-p08-source-shell"
  | "u2-c02-settlement"
  | "u2-c02-root-recovery"
  | "reclassification-refusal"
  | "remediation-lineage"
  | "u2-p03-mutation-consumers"
  | "documentation-git"
  | "title-archive"
  | "source-discovery"
  | "missing-source-boundary"
  | "completed-source"
  | "identical-byte-save"
  | "stale-save-buffer"
  | "waiting-run-revalidation"
  | "r2-clarification-source"
  | "resumed-stage-head-advance"
  | "approval-staleness-r1"
  | "source-registration-owner"
  | "source-resolution"
  | "deterministic-source-boundary"
  | "duplicate-work-item-id";

const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "u2-p02-publication":
      return publication(args);
    case "u2-p08-source-shell":
      return sourceShell(args);
    case "u2-c02-settlement":
      return sourceSettlement(args);
    case "u2-c02-root-recovery":
      return rootRecovery(args);
    case "reclassification-refusal":
      return reclassification(args);
    case "remediation-lineage":
      return remediationLineage(args);
    case "u2-p03-mutation-consumers":
      return mutationConsumers(args);
    case "documentation-git":
      return documentationGit(args);
    case "title-archive":
      return titleArchive(args);
    case "source-discovery":
      return sourceDiscovery(args);
    case "missing-source-boundary":
      return missingSourceBoundary(args);
    case "completed-source":
      return completedSource(args);
    case "identical-byte-save":
      return identicalByteSave(args);
    case "stale-save-buffer":
      return staleSaveBuffer(args);
    case "waiting-run-revalidation":
      return waitingRunRevalidation(args);
    case "r2-clarification-source":
      return r2ClarificationSource(args);
    case "resumed-stage-head-advance":
      return resumedStageHeadAdvance(args);
    case "approval-staleness-r1":
      return approvalStalenessR1(args);
    case "source-registration-owner":
      return sourceRegistrationOwner(args);
    case "source-resolution":
      return sourceResolution(args);
    case "deterministic-source-boundary":
      return deterministicSourceBoundary(args);
    case "duplicate-work-item-id":
      return duplicateWorkItemId(args);
    default:
      throw new TypeError(`unknown daemon source scenario: ${String(name)}`);
  }
};

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
