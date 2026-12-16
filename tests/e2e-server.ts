/**
 * IA26 P7 fixture owner: a real Bun/SQLite/HTTP Workbench, not intercepted API
 * responses. Seeded histories prove rendered consumer behavior only. The seed
 * is not a substitute for productive provider/conformance/QA acceptance.
 *
 * Start after the production Vite build: bun tests/e2e-server.ts
 * The sole stdout line is the authenticated daemon origin for the Playwright
 * consumer. Browser authentication still uses the production /connect route.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { allowedR1CompletionsForSchema, stageTemplateForSchema, workItemDocumentPath } from "../src/core/work-item-source.ts";
import { transitionWorkItem } from "../src/core/lifecycle.ts";
import { currentFileArtifact } from "../src/daemon/authority.ts";
import { getWorkItem, resolveStageContextState } from "../src/daemon/authority.ts";
import { createWorkItem } from "../src/daemon/coordinator.ts";
import { appendRunEvent, insertRun, nextAttempt, updateRun } from "../src/daemon/run.ts";
import { approvalContext, listExecutionTasks } from "../src/daemon/approval-authority.ts";
import { createExecutionRun, prepareExecutionBinding } from "../src/daemon/execution.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { resolveHeadCommit } from "../src/shell/repository.ts";
import { newRunId, sha256Text } from "../src/shell/runtime.ts";
import { newCandidateReviewEventId } from "../src/shell/runtime.ts";
import { closeOrderDatabase, openOrderDatabase } from "../src/shell/sqlite.ts";
import { setExecutionTaskState, storeArtifactDependency, storeCandidateReviewEvent, updateWorkItemLifecycle, withTransaction } from "../src/shell/sqlite.ts";
import { CandidateReviewEventSchema } from "../src/core/contracts.ts";
import { writeOrderConfig } from "../src/shell/config.ts";
import {
  conformStage,
  ensureFixtureProjectSettings,
  openAuthenticatedDaemon,
  prepareSignoffFixture,
  seedCandidateFixture,
  signOffFixture,
} from "./daemon-fixtures.ts";
import { createFakeOpenCode, createRepository, fixturePlan, providerEnvironment } from "./daemon-support.ts";

const run = async (): Promise<void> => {
  const repositoryRoot = createRepository();
  const emptyRepositoryRoot = createRepository("empty");
  const stateRoot = mkdtempSync(join(tmpdir(), "order-ia26-state-"));
  const binary = createFakeOpenCode();
  Object.assign(process.env, providerEnvironment(binary, stateRoot));
  process.env.PONTIVUS_ORDER_STATE_ROOT = stateRoot;

  const config = {
    version: 5 as const,
    repositoryRoots: [repositoryRoot, emptyRepositoryRoot],
    projectReferences: [
      { projectId: "fixture" as const, repositoryRoot, referenceRoots: [] },
      { projectId: "empty" as const, repositoryRoot: emptyRepositoryRoot, referenceRoots: [] },
    ],
  };
  writeOrderConfig(stateRoot, config);
  ensureFixtureProjectSettings(stateRoot, repositoryRoot);
  const database = openOrderDatabase(stateRoot);
  const runtime = createCoordinatorRuntime(database, stateRoot, process.env, config);
  try {
    // The existing signed-fixture owner supplies real source, Git, ArtifactRefs,
    // immutable Approval, Runs and SQLite events. No browser-only state exists.
    const criterion = "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW";
    const signedPlan = fixturePlan.replace('"acceptanceRefs":[]',
      '"acceptanceRefs":["' + criterion + '"]');
    if (signedPlan === fixturePlan) throw new TypeError("fixture criterion was not bound");
    const work = await prepareSignoffFixture(runtime, repositoryRoot, "change-v1", signedPlan);
    for (const [stage, path, layer] of [
      ["R1", "docs/r1.md", "P1"],
      ["R2", "docs/r2.md", "P3"],
      ["DESIGN", "docs/design.md", "P6"],
      ["PLAN", "docs/plan.md", "P7"],
      ["R3", "docs/r3.md", "P7"],
    ] as const) {
      const artifact = await currentFileArtifact(runtime, work, path, stage, layer);
      if (stage !== "R3") {
        await conformStage(runtime, work.id, stage, artifact);
        continue;
      }
      // The R3 proposal is an actual persisted Run event and exact document
      // change. Its rejected disposition keeps sign-off bound to the original
      // R3 artifact while leaving a real Proposal/Context inspection surface.
      const resolved = await resolveStageContextState(runtime, work, "R3", true, artifact);
      if (resolved.staleStage !== null) throw new TypeError("fixture R3 context stale");
      const run = insertRun(runtime, {
        id: newRunId(), workItemId: work.id, executionTaskId: null,
        stage: "R3", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
        status: "COMPLETED", attempt: nextAttempt(runtime, work.id, "R3", null),
        baselineCommit: await resolveHeadCommit(repositoryRoot), contextHash: resolved.context.contextHash,
        providerSessionId: null, terminalClassification: null,
        startedAt: "2026-11-11T04:00:00.000Z", endedAt: "2026-11-11T04:00:00.000Z",
      });
      withTransaction(runtime.database, () => {
        for (const dependency of resolved.context.artifacts)
          if (dependency.id !== artifact.id) storeArtifactDependency(runtime.database, artifact.id, dependency.id);
        appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage: "R3", mode: "INTERACTIVE",
          contextHash: run.contextHash });
        appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL",
          text: "Proposed readiness wording requires explicit review.", evidence: [] });
        const proposal = appendRunEvent(runtime, run.id, {
          tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: "docs/r3.md",
          baseSha256: sha256Text("# READY_FOR_SIGNOFF\n"), role: "R3", authorityLayer: null,
          unifiedDiff: "--- a/docs/r3.md\n+++ b/docs/r3.md\n@@ -1 +1 @@\n-# READY_FOR_SIGNOFF\n+# Proposed readiness wording\n",
          rationale: "Inspect the exact proposed document change", supersedesProposalEventId: null,
        });
        appendRunEvent(runtime, run.id, { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
          proposalEventId: proposal.id, disposition: "REJECTED", adoptedArtifactRefId: null });
        appendRunEvent(runtime, run.id, { tag: "STAGE_COMPLETED",
          completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" }, artifactRefIds: [artifact.id] });
        appendRunEvent(runtime, run.id, { tag: "CONFORMANCE_PASSED", stage: "R3",
          outputArtifactRefIds: [artifact.id], contextHash: run.contextHash, evidence: [] });
      });
    }
    const approval = await signOffFixture(runtime, work.id, "fixture operator");
    await seedCandidateFixture(runtime, work, approval, {
      repositoryRoot, realPatch: true, criterionRef: criterion,
    });
    // A second, canonical source reaches Audit Complete through its own R1
    // Run and completion event. This is a UI fixture, never provider proof.
    const audit = await createWorkItem(runtime, {
      projectId: "fixture", schemaId: "audit-v2", title: "Fixture completed audit", concernIds: ["shell"],
    });
    updateWorkItemLifecycle(runtime.database, audit.id,
      transitionWorkItem(audit, { tag: "START_RESEARCH" }));
    const auditDocument = workItemDocumentPath("docs/order/work-items", audit.id, "R1");
    const auditTemplate = stageTemplateForSchema("audit-v2", "R1");
    if (auditTemplate === null) throw new TypeError("Audit Research template missing");
    mkdirSync(dirname(join(repositoryRoot, auditDocument)), { recursive: true });
    writeFileSync(join(repositoryRoot, auditDocument), auditTemplate);
    const add = Bun.spawnSync(["git", "add", "--", audit.sourcePath, auditDocument], { cwd: repositoryRoot });
    if (add.exitCode !== 0) throw new TypeError("Audit fixture Git add failed");
    const commit = Bun.spawnSync(["git", "commit", "-qm", "seed completed Audit source and R1"], { cwd: repositoryRoot });
    if (commit.exitCode !== 0) throw new TypeError("Audit fixture Git commit failed");
    const auditAtR1 = getWorkItem(runtime, audit.id);
    const artifact = await currentFileArtifact(runtime, auditAtR1, auditDocument, "R1", null);
    const context = await resolveStageContextState(runtime, auditAtR1, "R1", true, artifact);
    if (context.staleStage !== null) throw new TypeError("Audit fixture context stale");
    const run = insertRun(runtime, {
      id: newRunId(), workItemId: audit.id, executionTaskId: null, stage: "R1",
      mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "COMPLETED",
      attempt: nextAttempt(runtime, audit.id, "R1", null),
      baselineCommit: await resolveHeadCommit(repositoryRoot), contextHash: context.context.contextHash,
      providerSessionId: null, terminalClassification: null,
      startedAt: "2026-11-11T04:00:00.000Z", endedAt: "2026-11-11T04:00:00.000Z",
    });
    appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage: "R1", mode: "INTERACTIVE",
      contextHash: run.contextHash });
    const completion = { stage: "R1" as const, outcome: "AUDIT_COMPLETE" as const };
    appendRunEvent(runtime, run.id, { tag: "STAGE_OUTCOME_PROPOSED", completion });
    appendRunEvent(runtime, run.id, { tag: "STAGE_COMPLETED", completion, artifactRefIds: [artifact.id] });
    appendRunEvent(runtime, run.id, { tag: "CONFORMANCE_PASSED", stage: "R1",
      outputArtifactRefIds: [artifact.id], contextHash: run.contextHash, evidence: [] });
    updateWorkItemLifecycle(runtime.database, audit.id, transitionWorkItem(auditAtR1,
      { tag: "STAGE_COMPLETED", completion }, allowedR1CompletionsForSchema(audit.schemaId)));
    const blocked = await createWorkItem(runtime, {
      projectId: "fixture", schemaId: "change-v2", title: "Fixture blocked work", concernIds: ["shell"],
    });
    const blockedAdd = Bun.spawnSync(["git", "add", "--", blocked.sourcePath], { cwd: repositoryRoot });
    if (blockedAdd.exitCode !== 0) throw new TypeError("Blocked fixture Git add failed");
    const blockedCommit = Bun.spawnSync(["git", "commit", "-qm", "seed blocked WorkItem source"], { cwd: repositoryRoot });
    if (blockedCommit.exitCode !== 0) throw new TypeError("Blocked fixture Git commit failed");
    updateWorkItemLifecycle(runtime.database, blocked.id,
      transitionWorkItem(blocked, { tag: "START_RESEARCH" }));
    const blockedAtR1 = getWorkItem(runtime, blocked.id);
    const blockedContext = await resolveStageContextState(runtime, blockedAtR1, "R1", true, null);
    if (blockedContext.staleStage !== null) throw new TypeError("Blocked fixture context stale");
    const blockedRun = insertRun(runtime, {
      id: newRunId(), workItemId: blocked.id, executionTaskId: null, stage: "R1",
      mode: "INTERACTIVE", role: "STAGE", triggerEventId: null, status: "BLOCKED",
      attempt: nextAttempt(runtime, blocked.id, "R1", null),
      baselineCommit: await resolveHeadCommit(repositoryRoot), contextHash: blockedContext.context.contextHash,
      providerSessionId: null, terminalClassification: null,
      startedAt: "2026-11-11T04:00:00.000Z", endedAt: "2026-11-11T04:00:00.000Z",
    });
    appendRunEvent(runtime, blockedRun.id, { tag: "STAGE_STARTED", stage: "R1",
      mode: "INTERACTIVE", contextHash: blockedRun.contextHash });
    appendRunEvent(runtime, blockedRun.id, { tag: "STAGE_BLOCKED", owningStage: "R1",
      reason: "Required Research authority is unavailable" });
    updateWorkItemLifecycle(runtime.database, blocked.id,
      transitionWorkItem(blockedAtR1, { tag: "BLOCK_CURRENT_OWNER" }));
    // IA29 owns two additional, independent document fixtures. The IDEA
    // source remains editable; the R1 document is a real Git-backed current
    // ArtifactRef, not a browser-synthesized document response.
    const idea = await createWorkItem(runtime, {
      projectId: "fixture", schemaId: "change-v2", title: "Fixture editable work request",
      concernIds: ["document"],
    });
    const ideaAdd = Bun.spawnSync(["git", "add", "--", idea.sourcePath], { cwd: repositoryRoot });
    if (ideaAdd.exitCode !== 0) throw new TypeError("IA29 IDEA fixture Git add failed");
    const ideaCommit = Bun.spawnSync(["git", "commit", "-qm", "seed editable Work request"], { cwd: repositoryRoot });
    if (ideaCommit.exitCode !== 0) throw new TypeError("IA29 IDEA fixture Git commit failed");
    const document = await createWorkItem(runtime, {
      projectId: "fixture", schemaId: "change-v2", title: "Fixture editable Research document",
      concernIds: ["document"],
    });
    updateWorkItemLifecycle(runtime.database, document.id,
      transitionWorkItem(document, { tag: "START_RESEARCH" }));
    const documentPath = workItemDocumentPath("docs/order/work-items", document.id, "R1");
    const documentTemplate = stageTemplateForSchema("change-v2", "R1");
    if (documentTemplate === null) throw new TypeError("IA29 Research template missing");
    mkdirSync(dirname(join(repositoryRoot, documentPath)), { recursive: true });
    writeFileSync(join(repositoryRoot, documentPath), documentTemplate);
    const documentAdd = Bun.spawnSync(["git", "add", "--", document.sourcePath, documentPath], { cwd: repositoryRoot });
    if (documentAdd.exitCode !== 0) throw new TypeError("IA29 document fixture Git add failed");
    const documentCommit = Bun.spawnSync(["git", "commit", "-qm", "seed editable Research document"], { cwd: repositoryRoot });
    if (documentCommit.exitCode !== 0) throw new TypeError("IA29 document fixture Git commit failed");
    const documentAtR1 = getWorkItem(runtime, document.id);
    await currentFileArtifact(runtime, documentAtR1, documentPath, "R1", null);
    const staleSource = await createWorkItem(runtime, {
      projectId: "fixture", schemaId: "change-v2", title: "Fixture stale work request",
      concernIds: ["document"],
    });
    const staleSourceAdd = Bun.spawnSync(["git", "add", "--", staleSource.sourcePath], { cwd: repositoryRoot });
    if (staleSourceAdd.exitCode !== 0) throw new TypeError("IA29 stale source Git add failed");
    const staleSourceCommit = Bun.spawnSync(["git", "commit", "-qm", "seed source before external change"], { cwd: repositoryRoot });
    if (staleSourceCommit.exitCode !== 0) throw new TypeError("IA29 stale source Git commit failed");
    // A repository-side change after the SQLite identity is retained creates
    // an actual source reconciliation case for the Workbench to observe.
    const staleSourceFile = join(repositoryRoot, staleSource.sourcePath);
    const staleSourceBytes = await Bun.file(staleSourceFile).text();
    writeFileSync(staleSourceFile, staleSourceBytes + "\nExternal source edit awaiting reconciliation.\n");
    const staleDocument = await createWorkItem(runtime, {
      projectId: "fixture", schemaId: "change-v2", title: "Fixture stale Research document",
      concernIds: ["document"],
    });
    updateWorkItemLifecycle(runtime.database, staleDocument.id,
      transitionWorkItem(staleDocument, { tag: "START_RESEARCH" }));
    const staleDocumentPath = workItemDocumentPath("docs/order/work-items", staleDocument.id, "R1");
    mkdirSync(dirname(join(repositoryRoot, staleDocumentPath)), { recursive: true });
    writeFileSync(join(repositoryRoot, staleDocumentPath), documentTemplate);
    const staleDocumentAdd = Bun.spawnSync(["git", "add", "--", staleDocument.sourcePath, staleDocumentPath], { cwd: repositoryRoot });
    if (staleDocumentAdd.exitCode !== 0) throw new TypeError("IA29 stale document Git add failed");
    const staleDocumentCommit = Bun.spawnSync(["git", "commit", "-qm", "seed document before external change"], { cwd: repositoryRoot });
    if (staleDocumentCommit.exitCode !== 0) throw new TypeError("IA29 stale document Git commit failed");
    await currentFileArtifact(runtime, getWorkItem(runtime, staleDocument.id), staleDocumentPath, "R1", null);
    writeFileSync(join(repositoryRoot, staleDocumentPath), documentTemplate + "\nExternal document edit.\n");
    const staleDocumentSourceFile = join(repositoryRoot, staleDocument.sourcePath);
    const staleDocumentSourceBytes = await Bun.file(staleDocumentSourceFile).text();
    writeFileSync(staleDocumentSourceFile,
      staleDocumentSourceBytes + "\nExternal Work request change before Research review.\n");
    // IA30 phase fixtures retain real WorkItems, upstream conformance,
    // documents, Runs and causal RunEvents for each productive state. Each
    // current state has its own identity so capture order cannot manufacture
    // a lifecycle transition.
    const seedProductiveStage = async (
      target: "R1" | "R2" | "DESIGN" | "PLAN",
      variant: "open" | "required-input" | "processing" | "blocked" | "active" | "stale",
    ): Promise<void> => {
      const title = "Fixture IA30 " + target + " " + variant;
      const item = await createWorkItem(runtime, {
        projectId: "fixture", schemaId: "change-v2", title, concernIds: ["productive"],
      });
      const stages = ["R1", "R2", "DESIGN", "PLAN"] as const;
      const through = stages.slice(0, stages.indexOf(target) + 1);
      const paths = through.map((stage) => {
        const path = workItemDocumentPath("docs/order/work-items", item.id, stage);
        const template = stage === "PLAN" ? fixturePlan : stageTemplateForSchema("change-v2", stage);
        if (template === null) throw new TypeError("IA30 stage template missing: " + stage);
        mkdirSync(dirname(join(repositoryRoot, path)), { recursive: true });
        writeFileSync(join(repositoryRoot, path), template);
        return { stage, path };
      });
      const added = Bun.spawnSync(["git", "add", "--", item.sourcePath, ...paths.map((row) => row.path)],
        { cwd: repositoryRoot });
      if (added.exitCode !== 0) throw new TypeError("IA30 fixture Git add failed: " + title);
      const committed = Bun.spawnSync(["git", "commit", "-qm", "seed " + title], { cwd: repositoryRoot });
      if (committed.exitCode !== 0) throw new TypeError("IA30 fixture Git commit failed: " + title);
      updateWorkItemLifecycle(runtime.database, item.id,
        transitionWorkItem(item, { tag: "START_RESEARCH" }));
      for (const { stage, path } of paths) {
        const current = getWorkItem(runtime, item.id);
        const stageArtifact = await currentFileArtifact(runtime, current, path, stage, null);
        if (stage === target) {
          if (variant === "stale") {
            const sourceFile = join(repositoryRoot, item.sourcePath);
            writeFileSync(sourceFile, (await Bun.file(sourceFile).text()) + "\nIA30 external source change.\n");
          }
          if (variant === "active" || variant === "stale") return;
          const context = await resolveStageContextState(runtime, current, stage, true, stageArtifact);
          if (context.staleStage !== null) throw new TypeError("IA30 fixture stage context stale: " + title);
          const status = variant === "required-input" ? "WAITING_FOR_INPUT" :
            variant === "blocked" ? "BLOCKED" : "RUNNING";
          const run = insertRun(runtime, {
            id: newRunId(), workItemId: item.id, executionTaskId: null,
            stage, mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
            status, attempt: nextAttempt(runtime, item.id, stage, null),
            baselineCommit: await resolveHeadCommit(repositoryRoot),
            contextHash: context.context.contextHash, providerSessionId: null,
            terminalClassification: null,
            startedAt: "2026-11-11T04:00:00.000Z",
            endedAt: variant === "blocked" ? "2026-11-11T04:00:00.000Z" : null,
          });
          appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage,
            mode: "INTERACTIVE", contextHash: run.contextHash });
          if (variant === "open" || variant === "required-input" || variant === "blocked")
            appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL",
              text: title + " exact preceding agent turn.", evidence: [] });
          if (variant === "required-input")
            appendRunEvent(runtime, run.id, { tag: "HUMAN_INPUT_REQUESTED",
              category: "INFORMATION", question: "Which exact " + stage + " detail should be used?" });
          if (variant === "blocked") {
            appendRunEvent(runtime, run.id, { tag: "STAGE_BLOCKED", owningStage: stage,
              reason: "Required " + stage + " authority is unavailable" });
            updateWorkItemLifecycle(runtime.database, item.id,
              transitionWorkItem(current, { tag: "BLOCK_CURRENT_OWNER" }));
          }
          return;
        }
        await conformStage(runtime, item.id, stage, stageArtifact);
        const completion = stage === "R1" ?
          { stage: "R1" as const, outcome: "CONFIRMED" as const } :
          { stage, outcome: "ACCEPTED" as const };
        updateWorkItemLifecycle(runtime.database, item.id,
          transitionWorkItem(current, { tag: "STAGE_COMPLETED", completion },
            stage === "R1" ? allowedR1CompletionsForSchema(item.schemaId) : undefined));
      }
    };
    for (const variant of ["open", "required-input", "processing"] as const)
      await seedProductiveStage("R1", variant);
    for (const variant of ["open", "required-input", "processing", "blocked"] as const)
      await seedProductiveStage("R2", variant);
    for (const stage of ["DESIGN", "PLAN"] as const)
      for (const variant of ["active", "stale"] as const)
        await seedProductiveStage(stage, variant);
    const seedReviewBase = async (title: string) => {
      const item = await createWorkItem(runtime, {
        projectId: "fixture", schemaId: "change-v2", title, concernIds: ["review"],
      });
      const stages = ["R1", "R2", "DESIGN", "PLAN", "R3"] as const;
      const paths = stages.map((stage) => {
        const path = workItemDocumentPath("docs/order/work-items", item.id, stage);
        const content = stage === "PLAN" ? fixturePlan :
          stage === "R3" ? "# READY_FOR_SIGNOFF\n" : stageTemplateForSchema("change-v2", stage);
        if (content === null) throw new TypeError("IA31 stage template missing: " + stage);
        mkdirSync(dirname(join(repositoryRoot, path)), { recursive: true });
        writeFileSync(join(repositoryRoot, path), content);
        return { stage, path };
      });
      const add = Bun.spawnSync(["git", "add", "--", item.sourcePath, ...paths.map((row) => row.path)],
        { cwd: repositoryRoot });
      if (add.exitCode !== 0) throw new TypeError("IA31 fixture Git add failed: " + title);
      const commit = Bun.spawnSync(["git", "commit", "-qm", "seed " + title], { cwd: repositoryRoot });
      if (commit.exitCode !== 0) throw new TypeError("IA31 fixture Git commit failed: " + title);
      updateWorkItemLifecycle(runtime.database, item.id,
        transitionWorkItem(item, { tag: "START_RESEARCH" }));
      for (const { stage, path } of paths) {
        const current = getWorkItem(runtime, item.id);
        const layer = stage === "R1" ? "P1" : stage === "R2" ? "P3" :
          stage === "DESIGN" ? "P6" : "P7";
        const artifact = await currentFileArtifact(runtime, current, path, stage, layer);
        if (stage === "R3") return { item: current, artifact, path };
        await conformStage(runtime, item.id, stage, artifact);
        const completion = stage === "R1" ?
          { stage: "R1" as const, outcome: "CONFIRMED" as const } :
          { stage, outcome: "ACCEPTED" as const };
        updateWorkItemLifecycle(runtime.database, item.id,
          transitionWorkItem(current, { tag: "STAGE_COMPLETED", completion },
            stage === "R1" ? allowedR1CompletionsForSchema(item.schemaId) : undefined));
      }
      throw new TypeError("IA31 R3 fixture was not reached");
    };
    const approvalCurrent = await seedReviewBase("Fixture IA31 Approval current");
    await conformStage(runtime, approvalCurrent.item.id, "R3", approvalCurrent.artifact);
    updateWorkItemLifecycle(runtime.database, approvalCurrent.item.id,
      transitionWorkItem(approvalCurrent.item, {
        tag: "STAGE_COMPLETED", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" },
      }));
    const approvalSigned = await seedReviewBase("Fixture IA31 Approval signed");
    await conformStage(runtime, approvalSigned.item.id, "R3", approvalSigned.artifact);
    updateWorkItemLifecycle(runtime.database, approvalSigned.item.id,
      transitionWorkItem(approvalSigned.item, {
        tag: "STAGE_COMPLETED", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" },
      }));
    await signOffFixture(runtime, approvalSigned.item.id, "fixture operator");
    const approvalStale = await seedReviewBase("Fixture IA31 Approval stale");
    await conformStage(runtime, approvalStale.item.id, "R3", approvalStale.artifact);
    updateWorkItemLifecycle(runtime.database, approvalStale.item.id,
      transitionWorkItem(approvalStale.item, {
        tag: "STAGE_COMPLETED", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" },
      }));
    const approvalStaleSource = join(repositoryRoot, approvalStale.item.sourcePath);
    writeFileSync(approvalStaleSource,
      (await Bun.file(approvalStaleSource).text()) + "\nExternal source change after package readiness.\n");
    const readinessReturn = await seedReviewBase("Fixture IA31 R3 return");
    const returnContext = await resolveStageContextState(runtime, readinessReturn.item, "R3", true,
      readinessReturn.artifact);
    if (returnContext.staleStage !== null) throw new TypeError("IA31 return context stale");
    const returnRun = insertRun(runtime, {
      id: newRunId(), workItemId: readinessReturn.item.id, executionTaskId: null,
      stage: "R3", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
      status: "COMPLETED", attempt: nextAttempt(runtime, readinessReturn.item.id, "R3", null),
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: returnContext.context.contextHash, providerSessionId: null,
      terminalClassification: null, startedAt: "2026-11-11T04:00:00.000Z",
      endedAt: "2026-11-11T04:00:00.000Z",
    });
    const returned = { stage: "R3" as const, outcome: "RETURN_TO_PLAN" as const };
    withTransaction(runtime.database, () => {
      for (const dependency of returnContext.context.artifacts)
        if (dependency.id !== readinessReturn.artifact.id)
          storeArtifactDependency(runtime.database, readinessReturn.artifact.id, dependency.id);
      appendRunEvent(runtime, returnRun.id, { tag: "STAGE_STARTED", stage: "R3",
        mode: "INTERACTIVE", contextHash: returnRun.contextHash });
      appendRunEvent(runtime, returnRun.id, { tag: "STAGE_COMPLETED",
        completion: returned, artifactRefIds: [readinessReturn.artifact.id] });
      appendRunEvent(runtime, returnRun.id, { tag: "CONFORMANCE_PASSED", stage: "R3",
        outputArtifactRefIds: [readinessReturn.artifact.id],
        contextHash: returnRun.contextHash, evidence: [] });
    });
    updateWorkItemLifecycle(runtime.database, readinessReturn.item.id,
      transitionWorkItem(readinessReturn.item, { tag: "STAGE_COMPLETED", completion: returned }));
    const readinessInput = await seedReviewBase("Fixture IA31 R3 required-input");
    const inputContext = await resolveStageContextState(runtime, readinessInput.item, "R3", true,
      readinessInput.artifact);
    if (inputContext.staleStage !== null) throw new TypeError("IA31 input context stale");
    const inputRun = insertRun(runtime, {
      id: newRunId(), workItemId: readinessInput.item.id, executionTaskId: null,
      stage: "R3", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
      status: "WAITING_FOR_INPUT", attempt: nextAttempt(runtime, readinessInput.item.id, "R3", null),
      baselineCommit: await resolveHeadCommit(repositoryRoot),
      contextHash: inputContext.context.contextHash, providerSessionId: null,
      terminalClassification: null, startedAt: "2026-11-11T04:00:00.000Z", endedAt: null,
    });
    appendRunEvent(runtime, inputRun.id, { tag: "STAGE_STARTED", stage: "R3",
      mode: "INTERACTIVE", contextHash: inputRun.contextHash });
    appendRunEvent(runtime, inputRun.id, { tag: "AGENT_MESSAGE_FINAL",
      text: "Review the exact readiness concern before deciding.", evidence: [] });
    appendRunEvent(runtime, inputRun.id, { tag: "HUMAN_INPUT_REQUESTED",
      category: "AUTHORITY_DECISION", question: "Which exact readiness authority governs this decision?" });
    for (const variant of ["pending", "applying", "adopted", "rejected", "failed"] as const) {
      const seeded = await seedReviewBase("Fixture IA31 proposal " + variant);
      const resolved = await resolveStageContextState(runtime, seeded.item, "R3", true, seeded.artifact);
      if (resolved.staleStage !== null) throw new TypeError("IA31 proposal context stale: " + variant);
      const run = insertRun(runtime, {
        id: newRunId(), workItemId: seeded.item.id, executionTaskId: null,
        stage: "R3", mode: "INTERACTIVE", role: "STAGE", triggerEventId: null,
        status: "RUNNING", attempt: nextAttempt(runtime, seeded.item.id, "R3", null),
        baselineCommit: await resolveHeadCommit(repositoryRoot),
        contextHash: resolved.context.contextHash, providerSessionId: null,
        terminalClassification: null, startedAt: "2026-11-11T04:00:00.000Z", endedAt: null,
      });
      appendRunEvent(runtime, run.id, { tag: "STAGE_STARTED", stage: "R3",
        mode: "INTERACTIVE", contextHash: run.contextHash });
      appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL",
        text: "Inspect the exact readiness document change before deciding.", evidence: [] });
      const postimage = "# Proposed readiness wording\n";
      const proposal = appendRunEvent(runtime, run.id, {
        tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: seeded.path,
        baseSha256: seeded.artifact.sha256, role: "R3", authorityLayer: "P7",
        unifiedDiff: "--- a/" + seeded.path + "\n+++ b/" + seeded.path +
          "\n@@ -1 +1 @@\n-# READY_FOR_SIGNOFF\n+# Proposed readiness wording\n",
        rationale: "Review the exact proposed readiness wording", supersedesProposalEventId: null,
      });
      if (variant === "rejected") {
        appendRunEvent(runtime, run.id, { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
          proposalEventId: proposal.id, disposition: "REJECTED", adoptedArtifactRefId: null });
        continue;
      }
      if (variant === "pending" || variant === "failed") continue;
      const outcome = appendRunEvent(runtime, run.id, { tag: "STAGE_OUTCOME_PROPOSED",
        completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" } });
      const decision = appendRunEvent(runtime, run.id, { tag: "STAGE_DECISION_RECORDED",
        owningStage: "R3", decision: {
          tag: "ACCEPT", outcomeEventId: outcome.id,
          target: { tag: "PROPOSAL", proposalEventId: proposal.id },
        } });
      appendRunEvent(runtime, run.id, { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        proposalEventId: proposal.id, baseGitMode: "100644",
        postimageSha256: sha256Text(postimage), stageDecisionEventId: decision.id });
      if (variant === "adopted") {
        writeFileSync(join(repositoryRoot, seeded.path), postimage);
        const adopted = await currentFileArtifact(runtime, seeded.item, seeded.path, "R3", "P7");
        appendRunEvent(runtime, run.id, { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
          proposalEventId: proposal.id, disposition: "ADOPTED", adoptedArtifactRefId: adopted.id });
      }
    }
    // IA32: each task state starts from an independently signed immutable
    // Approval. Only the candidate fixture crosses into Acceptance.
    const seedExecutionBase = async (title: string) => {
      const seeded = await seedReviewBase(title);
      await conformStage(runtime, seeded.item.id, "R3", seeded.artifact);
      updateWorkItemLifecycle(runtime.database, seeded.item.id,
        transitionWorkItem(seeded.item, { tag: "STAGE_COMPLETED",
          completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" } }));
      const approval = await signOffFixture(runtime, seeded.item.id, "fixture operator");
      const task = (await listExecutionTasks(runtime, seeded.item.id))[0];
      if (task === undefined) throw new TypeError("IA32 signed plan has no task: " + title);
      return { item: getWorkItem(runtime, seeded.item.id), approval, task };
    };
    await seedExecutionBase("Fixture IA32 ready");
    for (const variant of ["running", "blocked"] as const) {
      const seeded = await seedExecutionBase("Fixture IA32 " + variant);
      setExecutionTaskState(runtime.database, seeded.task.id, "RUNNING");
      const runningTask = { ...seeded.task, state: "RUNNING" as const };
      const context = await approvalContext(runtime, seeded.approval, runningTask, "BUILDER");
      const run = createExecutionRun(runtime, seeded.item, runningTask, seeded.approval, "BUILDER", null,
        context.contextHash,
        await prepareExecutionBinding(runtime, seeded.item, runningTask, seeded.approval, "BUILDER", false));
      appendRunEvent(runtime, run.id, { tag: "AGENT_MESSAGE_FINAL",
        text: "Fixture IA32 " + variant + " exact Builder attempt.", evidence: [] });
      if (variant === "blocked") {
        appendRunEvent(runtime, run.id, { tag: "VALIDATION_FAILED", stage: "V0",
          classification: "BLOCKED_FOR_REANALYSIS", summary: "Exact signed task needs plan reanalysis", evidence: [] });
        updateRun(runtime, run.id, { status: "BLOCKED", terminalClassification: "BLOCKED_FOR_REANALYSIS",
          endedAt: new Date().toISOString() });
        setExecutionTaskState(runtime.database, seeded.task.id, "BLOCKED");
        updateWorkItemLifecycle(runtime.database, seeded.item.id,
          transitionWorkItem(seeded.item, { tag: "BLOCK_CURRENT_OWNER" }));
      }
    }
    const qaBlocked = await seedExecutionBase("Fixture IA32 QA blocked");
    const qaCandidate = await seedCandidateFixture(runtime, qaBlocked.item, qaBlocked.approval, {
      repositoryRoot, realPatch: true,
    });
    const held = CandidateReviewEventSchema.parse({
      id: newCandidateReviewEventId(), approvalId: qaBlocked.approval.id, sequence: 2,
      occurredAt: "2026-11-11T04:00:01.000Z", actor: null,
      event: { tag: "VERIFICATION_HELD", roundEventId: qaCandidate.openedEventId,
        candidateHash: qaCandidate.candidateHash, cause: "PRECONDITION_FAILED",
        detail: "Independent QA prerequisite is unavailable for this exact candidate." },
    });
    storeCandidateReviewEvent(runtime.database, held);
    updateWorkItemLifecycle(runtime.database, qaBlocked.item.id,
      transitionWorkItem(getWorkItem(runtime, qaBlocked.item.id), { tag: "QA_VERIFICATION_HELD" }));
    // A malformed repository source is a real queue diagnostic. It is never
    // inserted as a WorkItem or used to manufacture a lifecycle state.
    const invalid = join(repositoryRoot, "docs/order/work-items/work_22222222-2222-4222-8222-222222222222");
    mkdirSync(invalid, { recursive: true });
    writeFileSync(join(invalid, "work-request.md"), "invalid source fixture\n");
    const daemon = await openAuthenticatedDaemon(runtime);
    try {
      // stdout is solely the loopback address; all authoritative fixture
      // identities must be queried through the real authenticated API.
      process.stdout.write(daemon.origin + "\n");
      await new Promise<void>((resolve) => {
        process.once("SIGINT", () => resolve());
        process.once("SIGTERM", () => resolve());
      });
    } finally {
      await daemon.stop();
    }
  } finally {
    await closeOrderDatabase(stateRoot, database);
    rmSync(stateRoot, { recursive: true, force: true });
    rmSync(repositoryRoot, { recursive: true, force: true });
    rmSync(emptyRepositoryRoot, { recursive: true, force: true });
  }
};

await run().catch((error: unknown) => {
  process.stderr.write(String(error instanceof Error ? error.stack ?? error.message : error) + "\n");
  process.exitCode = 1;
});
