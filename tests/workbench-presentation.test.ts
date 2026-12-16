import { readFileSync } from "node:fs";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { stageRunCancellationIsAdmitted, stageRunInteraction } from "../src/core/stage-admission.ts";
import { latestApprovalTasks } from "../src/core/workflow-observation.ts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { StageRunMaterial } from "../ui/src/ActivityWorkspace.tsx";
import { describe, expect, it } from "vitest";

import {
  ArtifactRefSchema,
  ApprovalSchema,
  CandidateReviewEventSchema,
  ConnectedRepositoryStateSchema,
  ExecutionTaskSchema,
  HistoricalRunProvenanceV1Schema,
  InstructionModelReadinessChainSchema,
  OrderConfigV5Schema,
  RunEventSchema,
  RunInstructionProvenanceSchema,
  RunSchema,
  RunStatusSchema,
  WorkItemSchema,
  type ArtifactRef,
  type ExecutionTask,
  type Run,
  type RunEventPayload,
  type WorkItem,
} from "../src/core/contracts.ts";
import {
  sourceDiagnosticsForWorkItem,
  activityDraftCanRebind,
  activityDraftMatches,
  verifiedCandidateProofEvents,
  pendingProposalForEvents,
  resolveWorkflowMaterial,
  resolveAcceptanceSelection,
  resolveContextArtifact,
  selectedContextArtifactId,
  stageCompletionProductLabel,
  workflowMaterialIdentity,
  bindProspectiveApprovalSelection,
  prospectiveApprovalIsSuperseded,
  exactReadinessPackageDocuments,
  readinessOutcomeLabel,
  runStatusLabel,
  runTerminalClassificationLabel,
  workOutcomeProductLabel,
  workflowStepState,
  type ProposalSelection,
  type WorkflowMaterial,
} from "../ui/src/workbench-presentation.ts";
import {
  agentActivityRunEvents,
  conversationRunEvents,
  runEventPlane,
  runEventDisposition,
  agentActivityCategoryLabel,
  chronologyRunEvents,
  runEventPresentation,
  eventEvidence,
  workflowRunEvents,
} from "../ui/src/run-event-presentation.ts";
import {
  runInstructionEvidence,
  instructionPromptIds,
  parsePreparedRequestEvidence,
  parseProviderSubmissionEvidence,
  readTurnModelSelection,
  affectedRetainedModelChains,
  providerSubmissionLabel,
  assignmentModelKeyOf,
  assignmentModelChanges,
  modelRefLabel,
  modelOriginLabel,
  isHistoricalRunProvenance,
  retainedRunPresentation,
} from "../ui/src/instruction-presentation.ts";
import {
  classifyProposalChangeSegments,
  type MarkdownBlockParser,
  type MarkdownStructuralBlock,
  type ProposalChangeRun,
  type ProposalChangeSegment,
} from "../ui/src/document-change-presentation.ts";
import { exactInstalledProject, installedProjects } from "../ui/src/settings-queries.ts";

const uuidA = "11111111-1111-4111-8111-111111111111";
const uuidB = "22222222-2222-4222-8222-222222222222";
const uuidC = "33333333-3333-4333-8333-333333333333";
const uuidD = "44444444-4444-4444-8444-444444444444";
const uuidE = "55555555-5555-4555-8555-555555555555";
const uuidF = "66666666-6666-4666-8666-666666666666";
const uuidG = "77777777-7777-4777-8777-777777777777";
const uuidH = "88888888-8888-4888-8888-888888888888";
const uuidI = "99999999-9999-4999-8999-999999999999";
const commit = "a".repeat(40);
const hash = `sha256:${"a".repeat(64)}`;
const stamp = "2026-11-14T00:00:00.000Z";
const reachedAll = new Set<WorkItem["stage"]>([
  "IDEA",
  "R1",
  "R2",
  "DESIGN",
  "PLAN",
  "R3",
  "AWAITING_SIGNOFF",
  "EXECUTION",
  "COMPLETE",
]);

it("S-05 retains a disconnected Project grant beside a same-ID connected foreign root", () => {
  const config = OrderConfigV5Schema.parse({
    version: 5,
    repositoryRoots: ["/repo/a", "/repo/b"],
    projectReferences: [{ projectId: "order", repositoryRoot: "/repo/a", referenceRoots: ["/references/a"] }],
  });
  const foreignRoot = ConnectedRepositoryStateSchema.parse({
    repositoryRoot: "/repo/b",
    status: "READY",
    projectId: "order",
    workItemsRoot: "docs/order/work-items",
    manifestSha256: hash,
    gitIdentity: null,
    bootstrapManifestSha256: null,
    attention: [],
  });

  expect(installedProjects(config, [foreignRoot])).toEqual([
    { projectId: "order", repositoryRoot: "/repo/b", status: "READY", workItemsRoot: "docs/order/work-items", manifestSha256: hash },
    { projectId: "order", repositoryRoot: "/repo/a", status: "DISCONNECTED", workItemsRoot: null, manifestSha256: null },
  ]);
  expect(exactInstalledProject(config, [foreignRoot], "order", "/repo/a")?.status).toBe("DISCONNECTED");
  expect(exactInstalledProject(config, [foreignRoot], "order", "/repo/b")?.status).toBe("READY");
  expect(config.projectReferences).toEqual([
    { projectId: "order", repositoryRoot: "/repo/a", referenceRoots: ["/references/a"] },
  ]);
});

const workItem = (
  stage: WorkItem["stage"],
  outcome: WorkItem["outcome"] = null,
): WorkItem =>
  WorkItemSchema.parse({
    id: `work_${uuidA}`,
    projectId: "order",
    repositoryRoot: "/repo",
    title: "Presentation policy",
    origin: "test",
    schemaId: "change-v1",
    sourcePath: `work_${uuidA}.md`,
    sourceSha256: hash,
    derivedFromWorkItemId: null,
    stage,
    status: stage === "COMPLETE" ? "COMPLETE" : "ACTIVE",
    outcome,
    concernIds: [],
    archived: false,
    createdAt: stamp,
  });

const stageRun = (
  stage: "R1" | "R2" | "DESIGN" | "PLAN" | "R3",
  status: Run["status"],
  attempt: number,
  idSuffix: string,
): Run =>
  RunSchema.parse({
    id: `run_${idSuffix}`,
    workItemId: `work_${uuidA}`,
    executionTaskId: null,
    stage,
    mode: "INTERACTIVE",
    role: "STAGE",
    triggerEventId: null,
    status,
    attempt,
    baselineCommit: commit,
    contextHash: hash,
    providerSessionId: null,
    terminalClassification: status === "FAILED" ? "PROVIDER_FAILURE" : null,
    startedAt: stamp,
    endedAt:
      status === "COMPLETED" ||
      status === "BLOCKED" ||
      status === "FAILED" ||
      status === "CANCELLED"
        ? stamp
        : null,
  });

const artifact = (
  role: "R1" | "R2" | "DESIGN" | "PLAN" | "R3",
  idSuffix: string,
): ArtifactRef =>
  ArtifactRefSchema.parse({
    id: `artifact_${idSuffix}`,
    workItemId: `work_${uuidA}`,
    repositoryPath: `docs/${role.toLowerCase()}.md`,
    role,
    authorityLayer: "P7",
    sha256: hash,
    gitCommit: commit,
  });

const task = (idSuffix: string, state: ExecutionTask["state"]): ExecutionTask =>
  ExecutionTaskSchema.parse({
    id: `task_${idSuffix}`,
    approvalId: `approval_${uuidB}`,
    planTaskId: "T1",
    objective: "Implement the workbench",
    dependsOn: [],
    scope: ["ui/src/**"],
    exclusions: [],
    acceptanceRefs: [],
    changeSurface: ["ui/src/WorkItemWorkspace.tsx"],
    gateIds: [],
    authorityRefs: [],
    concernIds: [],
    state,
  });

const executionRun = (
  executionTask: ExecutionTask,
  status: Run["status"],
  idSuffix: string,
): Run =>
  RunSchema.parse({
    id: `run_${idSuffix}`,
    workItemId: `work_${uuidA}`,
    executionTaskId: executionTask.id,
    stage: "EXECUTION",
    mode: "UNATTENDED",
    role: "BUILDER",
    triggerEventId: null,
    status,
    attempt: 1,
    baselineCommit: commit,
    contextHash: hash,
    providerSessionId: null,
    terminalClassification: status === "FAILED" ? "PROVIDER_FAILURE" : null,
    startedAt: stamp,
    endedAt:
      status === "COMPLETED" ||
      status === "BLOCKED" ||
      status === "FAILED" ||
      status === "CANCELLED"
        ? stamp
        : null,
  });

type MaterialFixtureInput = Omit<
  Parameters<typeof resolveWorkflowMaterial>[0],
  | "currentStageRunId"
  | "currentAttention"
  | "stageInteraction"
  | "executionOwner"
> &
  Readonly<{
    currentStageRunId?: Run["id"] | null;
    currentAttention?: Parameters<
      typeof resolveWorkflowMaterial
    >[0]["currentAttention"];
    stageInteraction?: Parameters<
      typeof resolveWorkflowMaterial
    >[0]["stageInteraction"];
    executionOwner?: Parameters<
      typeof resolveWorkflowMaterial
    >[0]["executionOwner"];
    unresolvedInputRunId?: Run["id"] | null;
  }>;

const resolveFixtureMaterial = (
  input: MaterialFixtureInput,
): WorkflowMaterial => {
  const currentRun =
    [...input.runs]
      .filter(
        (run) => run.role === "STAGE" && run.stage === input.workItem.stage,
      )
      .sort(
        (left, right) =>
          left.attempt - right.attempt ||
          left.startedAt.localeCompare(right.startedAt) ||
          left.id.localeCompare(right.id),
      )
      .at(-1) ?? null;

  let stageInteraction = input.stageInteraction ?? null;
  let currentAttention = input.currentAttention ?? "ORDINARY";
  if (currentRun !== null && stageInteraction === null) {
    if (
      input.unresolvedInputRunId !== undefined &&
      input.unresolvedInputRunId === currentRun.id
    ) {
      stageInteraction = {
        tag: "REQUIRED_INPUT",
        requestEventId: `event_${uuidI}`,
      };
      if (currentAttention === "ORDINARY") currentAttention = "REQUIRED_INPUT";
    } else if (
      currentRun.status === "RUNNING" ||
      currentRun.status === "WAITING_FOR_INPUT"
    ) {
      stageInteraction = { tag: "OPEN" };
    } else {
      stageInteraction = { tag: "CLOSED" };
    }
  }
  if (currentAttention === "ORDINARY" && currentRun?.status === "BLOCKED") {
    currentAttention = "BLOCKER";
  } else if (
    currentAttention === "ORDINARY" &&
    (currentRun?.status === "FAILED" || currentRun?.status === "CANCELLED")
  ) {
    currentAttention = "RECOVERY";
  } else if (
    currentAttention === "ORDINARY" &&
    input.pendingProposal !== undefined &&
    input.pendingProposal !== null
  ) {
    currentAttention = "PROPOSAL_DECISION";
  }

  const tasks = input.tasks ?? [];
  const executionOwner =
    input.executionOwner ??
    (() => {
      const blocked = tasks.find((task) => task.state === "BLOCKED");
      if (blocked) return { tag: "BLOCKED_TASK" as const, taskId: blocked.id };
      const running = tasks.find((task) => task.state === "RUNNING");
      if (running) return { tag: "CURRENT_TASK" as const, taskId: running.id };
      return { tag: "NONE" as const };
    })();

  return resolveWorkflowMaterial({
    ...input,
    currentStageRunId: input.currentStageRunId ?? currentRun?.id ?? null,
    currentStageRunActive:
      currentRun?.status === "RUNNING" ||
      currentRun?.status === "WAITING_FOR_INPUT",
    currentAttention,
    stageInteraction,
    executionOwner,
  });
};

describe("U2-P01 Research Start observation regression", () => {
  it("renders R1 while the new RUNNING Run precedes its STAGE_STARTED observation, then admits Cancel only after exact history", () => {
    const run = stageRun("R1", "RUNNING", 1, uuidB);
    const started = RunEventSchema.parse({
      id: `event_${uuidC}`, runId: run.id, sequence: 1, occurredAt: stamp,
      event: { tag: "STAGE_STARTED", stage: "R1", mode: run.mode, contextHash: run.contextHash },
    });
    // Server/domain admission remains strict: never manufacture a start event.
    expect(() => stageRunInteraction(run, [])).toThrow(/exactly one linked STAGE_STARTED/);
    expect(() => stageRunCancellationIsAdmitted(run, [])).toThrow(/exactly one linked STAGE_STARTED/);
    const client = new QueryClient();
    const render = (events: readonly (typeof started)[], coherent: boolean): string => renderToStaticMarkup(
      createElement(QueryClientProvider, { client, children:
        createElement(Theme, { theme: neutralTheme, mode: "light", children:
          createElement(StageRunMaterial, {
            stage: "R1", runs: [run], runEvents: events,
            selectedRunId: run.id, currentRunId: run.id,
            currentInteraction: coherent ? stageRunInteraction(run, events) : null,
            currentCancellationAdmitted: coherent && stageRunCancellationIsAdmitted(run, events),
            currentAttention: coherent ? "PROCESSING" : "CONVERGING",
            focusedRequiredInputEventId: null, activityDraft: null,
            onActivityDraftChange: () => {}, mutationsDisabled: !coherent,
            onRequiredInputFocused: () => {}, onSelectedRunChange: () => {},
            onOpenEvidence: () => {}, timelineView: null, onTimelineViewChange: () => {},
            onMutationRefresh: async () => {},
          }),
        }),
      }),
    );
    const incomplete = render([], false);
    expect(incomplete).toContain("Synchronizing workflow activity");
    expect(incomplete).not.toContain("Cancel current activity");
    expect(incomplete).not.toContain("Message input");
    const observed = render([started], true);
    expect(observed).toContain("Cancel current activity");
    expect(observed).not.toContain("Synchronizing workflow activity");
    const duplicate = RunEventSchema.parse({ ...started, id: `event_${uuidD}`, sequence: 2 });
    expect(() => stageRunInteraction(run, [started, duplicate])).toThrow(/exactly one linked STAGE_STARTED/);
    expect(render([started, duplicate], false)).not.toContain("Cancel current activity");
    client.clear();
  });
});

describe("IA32 execution feedback", () => {
  it("humanizes recorded terminal classification without fabricating a failure event", () => {
    expect(runTerminalClassificationLabel("PRECONDITION_FAILED")).toBe(
      "An execution prerequisite failed.",
    );
    expect(runTerminalClassificationLabel("PROVIDER_FAILURE")).toBe(
      "The agent provider failed.",
    );
    expect(runTerminalClassificationLabel("COORDINATOR_INTERRUPTED")).toBe(
      "The implementation attempt was interrupted.",
    );
    expect(runTerminalClassificationLabel(null)).toContain(
      "no matching terminal failure reason",
    );
  });
});

describe("workflow presentation policy", () => {
  it("scopes source diagnostics by project with only the exact duplicate ID exception", () => {
    const id = WorkItemSchema.shape.id.parse("work_" + uuidA);
    const selected = {
      id,
      projectId: "alpha",
      sourcePath: "docs/work-items/item.md",
    };
    const base = {
      projectId: "alpha",
      path: selected.sourcePath,
      workItemId: null,
      code: "INVALID_SOURCE" as const,
      detail: "diagnostic",
    };
    const diagnostics = [
      base,
      { ...base, projectId: "beta" },
      { ...base, projectId: "beta", workItemId: id },
      {
        ...base,
        projectId: "beta",
        workItemId: id,
        code: "DUPLICATE_WORK_ITEM_ID" as const,
      },
    ];
    expect(sourceDiagnosticsForWorkItem(selected, diagnostics)).toEqual([
      diagnostics[0],
      diagnostics[3],
    ]);
  });

  it("U2-C10.02 unsent activity input retains exact identity and only explicitly linked attempts can rebind", () => {
    const original = stageRun("R1", "CANCELLED", 1, uuidB);
    const linked = stageRun("R1", "CANCELLED", 2, uuidC);
    const current = stageRun("R1", "RUNNING", 3, uuidD);
    const independent = stageRun("R1", "RUNNING", 4, uuidE);
    const otherStage = stageRun("R2", "RUNNING", 4, uuidF);
    const draft = {
      workItemId: original.workItemId,
      stage: original.stage,
      runId: original.id,
      requestEventId: null,
      text: "Unsent review clarification",
      sending: false,
    };
    const start = (run: Run, predecessor: Run, suffix: string) =>
      RunEventSchema.parse({
        id: `event_${suffix}`,
        runId: run.id,
        sequence: 1,
        occurredAt: stamp,
        event: {
          tag: "STAGE_STARTED",
          stage: run.stage,
          mode: run.mode,
          contextHash: run.contextHash,
          continuedFromRunId: predecessor.id,
        },
      });
    const events = [
      start(linked, original, uuidG),
      start(current, linked, uuidH),
    ];
    const runs = [original, linked, current, independent, otherStage];
    expect(activityDraftMatches(draft, original, null)).toBe(true);
    expect(activityDraftMatches(draft, original, `event_${uuidI}`)).toBe(false);
    expect(activityDraftMatches(draft, current, null)).toBe(false);
    expect(activityDraftCanRebind(draft, current, runs, events)).toBe(true);
    expect(activityDraftCanRebind(draft, original, runs, events)).toBe(true);
    expect(activityDraftCanRebind(draft, current, runs, events.slice(1))).toBe(
      false,
    );
    expect(activityDraftCanRebind(draft, independent, runs, events)).toBe(
      false,
    );
    expect(activityDraftCanRebind(draft, otherStage, runs, events)).toBe(false);
    expect(
      activityDraftCanRebind(draft, current, runs, [
        ...events,
        start(current, original, uuidI),
      ]),
    ).toBe(false);
    expect(draft.text).toBe("Unsent review clarification");
  });

  it("binds Context to exact ArtifactRef identity rather than same-path bytes or a foreign WorkItem", () => {
    const item = workItem("PLAN");
    const historical = artifact("PLAN", uuidB);
    const current = ArtifactRefSchema.parse({
      ...historical,
      id: "artifact_" + uuidC,
      gitCommit: null,
      sha256: "sha256:" + "b".repeat(64),
    });
    const foreign = ArtifactRefSchema.parse({
      ...historical,
      workItemId: "work_" + uuidD,
    });
    const reported = {
      path: current.repositoryPath,
      sha256: current.sha256,
      artifactId: current.id,
    };
    const id = selectedContextArtifactId(
      { kind: "STAGE_DOCUMENT", artifactId: historical.id },
      reported,
    );
    expect(id).toBe(historical.id);
    expect(
      resolveContextArtifact(item.id, id, [foreign, current, historical]),
    ).toEqual(historical);
    expect(resolveContextArtifact(item.id, id, [current, foreign])).toBeNull();
    expect(
      selectedContextArtifactId({ kind: "SOURCE_DOCUMENT" }, reported),
    ).toBeNull();
    expect(
      selectedContextArtifactId(
        { kind: "APPROVAL_PACKAGE", artifactId: current.id },
        reported,
      ),
    ).toBe(current.id);
    expect(
      selectedContextArtifactId({ kind: "APPROVAL_PACKAGE" }, reported),
    ).toBeNull();
    expect(
      selectedContextArtifactId({ kind: "APPROVAL_PACKAGE" }, null),
    ).toBeNull();
  });

  it("keeps workflow semantics independent of theme selection", () => {
    const presentation = readFileSync(
      new URL("../ui/src/workbench-presentation.ts", import.meta.url),
      "utf8",
    );
    expect(presentation).not.toMatch(
      /data-theme|prefers-color-scheme|colorScheme|localStorage/,
    );
  });
  it("binds Approval identity to its exact parent and selected child", () => {
    const first: WorkflowMaterial = {
      kind: "APPROVAL_PACKAGE",
      approvalId: `approval_${uuidA}`,
    };
    const second: WorkflowMaterial = {
      kind: "APPROVAL_PACKAGE",
      approvalId: `approval_${uuidB}`,
    };
    expect(workflowMaterialIdentity(first)).not.toBe(
      workflowMaterialIdentity(second),
    );
    expect(
      workflowMaterialIdentity({ ...first, artifactId: `artifact_${uuidC}` }),
    ).not.toBe(workflowMaterialIdentity(first));
    expect(
      workflowMaterialIdentity({ ...first, taskId: `task_${uuidD}` }),
    ).not.toBe(workflowMaterialIdentity(first));
    expect(
      workflowMaterialIdentity({ kind: "APPROVAL_PACKAGE", packageHash: hash }),
    ).not.toBe(workflowMaterialIdentity(first));
  });

  it("preserves prospective package and child identity on a superseding observation", () => {
    const first = bindProspectiveApprovalSelection(
      { kind: "APPROVAL_PACKAGE" },
      hash,
    );
    const detail = { ...first, taskId: "T1" };
    const replacementHash = `sha256:${"b".repeat(64)}`;
    expect(bindProspectiveApprovalSelection(detail, replacementHash)).toEqual(
      detail,
    );
    expect(prospectiveApprovalIsSuperseded(detail, replacementHash)).toBe(true);
    expect(prospectiveApprovalIsSuperseded(detail, hash)).toBe(false);
    expect(bindProspectiveApprovalSelection(detail, null)).toEqual(detail);
    const replacement = bindProspectiveApprovalSelection(
      { kind: "APPROVAL_PACKAGE" },
      replacementHash,
    );
    expect(replacement).toEqual({
      kind: "APPROVAL_PACKAGE",
      packageHash: replacementHash,
    });
    expect(prospectiveApprovalIsSuperseded(replacement, replacementHash)).toBe(
      false,
    );
  });

  it("admits reviewed documents only from a closure containing the exact R3 root", () => {
    const root = artifact("R3", uuidB);
    const plan = artifact("PLAN", uuidC);
    const competing = ArtifactRefSchema.parse({
      ...root,
      id: "artifact_" + uuidD,
    });
    const foreign = ArtifactRefSchema.parse({
      ...plan,
      workItemId: "work_" + uuidE,
    });
    expect(exactReadinessPackageDocuments(root, [root, plan])).toEqual([plan]);
    expect(exactReadinessPackageDocuments(root, [competing, plan])).toBeNull();
    expect(exactReadinessPackageDocuments(root, [root, foreign])).toBeNull();
    expect(exactReadinessPackageDocuments(root, [root, root, plan])).toBeNull();
    expect(exactReadinessPackageDocuments(root, [plan])).toBeNull();
  });

  it("uses explicit canonical product labels and typed Readiness outcomes", () => {
    expect(
      stageCompletionProductLabel({ stage: "R1", outcome: "CONFIRMED" }),
    ).toBe("Research confirmed the work request");
    expect(
      stageCompletionProductLabel({ stage: "R1", outcome: "DISPROVEN" }),
    ).toBe("Research disproved the work request");
    expect(
      stageCompletionProductLabel({ stage: "R1", outcome: "DUPLICATE" }),
    ).toBe("Duplicate work identified");
    expect(
      stageCompletionProductLabel({
        stage: "R1",
        outcome: "ALREADY_SATISFIED",
      }),
    ).toBe("Work already satisfied");
    expect(
      stageCompletionProductLabel({
        stage: "R1",
        outcome: "INVESTIGATION_COMPLETE",
      }),
    ).toBe("Investigation complete");
    expect(
      stageCompletionProductLabel({ stage: "R1", outcome: "AUDIT_COMPLETE" }),
    ).toBe("Audit complete");
    expect(
      stageCompletionProductLabel({ stage: "R2", outcome: "ACCEPTED" }),
    ).toBe("Requirements accepted");
    expect(
      stageCompletionProductLabel({ stage: "DESIGN", outcome: "ACCEPTED" }),
    ).toBe("Solution design accepted");
    expect(
      stageCompletionProductLabel({ stage: "PLAN", outcome: "ACCEPTED" }),
    ).toBe("Implementation plan accepted");
    expect(
      stageCompletionProductLabel({
        stage: "R3",
        outcome: "READY_FOR_SIGNOFF",
      }),
    ).toBe("Ready for sign-off");
    expect(workOutcomeProductLabel(null)).toBe("Complete");
    expect(workOutcomeProductLabel("DISPROVEN")).toBe("Disproven");
    expect(workOutcomeProductLabel("DUPLICATE")).toBe("Duplicate");
    expect(workOutcomeProductLabel("ALREADY_SATISFIED")).toBe(
      "Already satisfied",
    );
    expect(workOutcomeProductLabel("INVESTIGATION_COMPLETE")).toBe(
      "Investigation complete",
    );
    expect(workOutcomeProductLabel("AUDIT_COMPLETE")).toBe("Audit complete");
    expect(workOutcomeProductLabel("CANDIDATE_DONE")).toBe(
      "Verified candidate",
    );

    expect(readinessOutcomeLabel("READY_FOR_SIGNOFF")).toBe(
      "Ready for sign-off",
    );
    expect(readinessOutcomeLabel("RETURN_TO_RESEARCH")).toBe(
      "Return to Research",
    );
    expect(readinessOutcomeLabel("RETURN_TO_REQUIREMENTS")).toBe(
      "Return to Requirements",
    );
    expect(readinessOutcomeLabel("RETURN_TO_DESIGN")).toBe(
      "Return to Solution design",
    );
    expect(readinessOutcomeLabel("RETURN_TO_PLAN")).toBe(
      "Return to Implementation plan",
    );
  });
  it("projects current, historical and unreached workflow steps", () => {
    const current = workItem("PLAN");
    const reached = new Set<WorkItem["stage"]>(["IDEA", "R1", "PLAN"]);
    expect(workflowStepState(current, reached, "PLAN")).toBe("CURRENT");
    expect(workflowStepState(current, reached, "R1")).toBe("HISTORICAL");
    expect(workflowStepState(current, reached, "R3")).toBe("UNREACHED");
  });

  it("shows an unreached persisted lifecycle draft without fabricating reach", () => {
    const plan = artifact("PLAN", uuidB);
    const reached = new Set<WorkItem["stage"]>(["IDEA", "R1", "R2", "DESIGN"]);
    expect(
      resolveFixtureMaterial({
        reachedStages: reached,
        workItem: workItem("DESIGN"),
        selectedStep: "PLAN",
        runs: [],
        artifacts: [plan],
      }),
    ).toEqual({
      kind: "STAGE_DOCUMENT",
      artifactId: plan.id,
    });
    expect(workflowStepState(workItem("DESIGN"), reached, "PLAN")).toBe(
      "UNREACHED",
    );
  });

  it("keeps an unreached lifecycle step empty when no repository draft exists", () => {
    const reached = new Set<WorkItem["stage"]>(["IDEA", "R1", "R2", "DESIGN"]);
    expect(
      resolveFixtureMaterial({
        reachedStages: reached,
        workItem: workItem("DESIGN"),
        selectedStep: "PLAN",
        runs: [],
        artifacts: [],
      }),
    ).toEqual({ kind: "UNREACHED" });
  });

  it("resolves current pre-signoff material by the canonical priority", () => {
    const failed = stageRun("R1", "FAILED", 3, uuidB);
    const waiting = stageRun("R1", "WAITING_FOR_INPUT", 2, uuidC);
    const running = stageRun("R1", "RUNNING", 1, uuidD);
    const research = artifact("R1", uuidE);
    const proposal: ProposalSelection = {
      runId: waiting.id,
      eventId: `event_${uuidF}`,
    };

    const base = {
      reachedStages: reachedAll,
      workItem: workItem("R1"),
      selectedStep: "R1" as const,
      runs: [failed, waiting, running],
      artifacts: [research],
      unresolvedInputRunId: waiting.id,
      pendingProposal: proposal,
    };

    expect(resolveFixtureMaterial(base)).toEqual({
      kind: "STAGE_RUN",
      runId: failed.id,
    });
    expect(
      resolveFixtureMaterial({
        ...base,
        runs: [waiting, running],
      }),
    ).toEqual({
      kind: "STAGE_RUN",
      runId: waiting.id,
    });
    expect(
      resolveFixtureMaterial({
        ...base,
        runs: [waiting],
        unresolvedInputRunId: null,
        pendingProposal: {
          runId: waiting.id,
          eventId: proposal.eventId,
        },
      }),
    ).toEqual({
      kind: "PROPOSAL",
      runId: waiting.id,
      eventId: proposal.eventId,
    });
    const runningProposal: ProposalSelection = {
      runId: running.id,
      eventId: proposal.eventId,
    };
    expect(
      resolveFixtureMaterial({
        ...base,
        runs: [running],
        unresolvedInputRunId: null,
        pendingProposal: runningProposal,
      }),
    ).toEqual({
      kind: "PROPOSAL",
      runId: runningProposal.runId,
      eventId: runningProposal.eventId,
    });
    expect(
      resolveFixtureMaterial({
        ...base,
        runs: [running],
        unresolvedInputRunId: null,
        pendingProposal: null,
      }),
    ).toEqual({
      kind: "STAGE_RUN",
      runId: running.id,
    });
    expect(
      resolveFixtureMaterial({
        ...base,
        runs: [],
        unresolvedInputRunId: null,
        pendingProposal: null,
      }),
    ).toEqual({
      kind: "STAGE_DOCUMENT",
      artifactId: research.id,
    });
    expect(
      resolveFixtureMaterial({
        ...base,
        runs: [],
        artifacts: [],
        unresolvedInputRunId: null,
        pendingProposal: null,
      }),
    ).toEqual({ kind: "STEP_STATE" });
  });

  it("defaults historical pre-signoff steps to their governed artifact, then latest Run", () => {
    const current = workItem("PLAN");
    const research = artifact("R1", uuidB);
    const oldRun = stageRun("R1", "COMPLETED", 1, uuidC);
    const newerRun = stageRun("R1", "COMPLETED", 2, uuidD);

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: current,
        selectedStep: "R1",
        runs: [newerRun, oldRun],
        artifacts: [research],
      }),
    ).toEqual({
      kind: "STAGE_DOCUMENT",
      artifactId: research.id,
    });

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: current,
        selectedStep: "R1",
        runs: [newerRun, oldRun],
        artifacts: [],
      }),
    ).toEqual({
      kind: "STAGE_RUN",
      runId: newerRun.id,
    });
  });

  it("preserves explicit historical inspection across current attention categories", () => {
    const current = stageRun("PLAN", "WAITING_FOR_INPUT", 2, uuidB);
    const historical = stageRun("PLAN", "COMPLETED", 1, uuidC);
    const historicalSelection = {
      kind: "STAGE_RUN",
      runId: historical.id,
    } as const;
    const base = {
      reachedStages: reachedAll,
      workItem: workItem("PLAN"),
      selectedStep: "PLAN" as const,
      runs: [historical, current],
      artifacts: [artifact("PLAN", uuidD)],
      currentStageRunId: current.id,
      explicitSelection: historicalSelection,
    };
    for (const currentAttention of [
      "REQUIRED_INPUT",
      "PROPOSAL_DECISION",
      "BLOCKER",
      "RECOVERY",
      "MUTATION_CONFLICT",
    ] as const) {
      expect(
        resolveFixtureMaterial({
          ...base,
          currentAttention,
          stageInteraction:
            currentAttention === "REQUIRED_INPUT"
              ? { tag: "REQUIRED_INPUT", requestEventId: `event_${uuidI}` }
              : { tag: "OPEN" },
          pendingProposal:
            currentAttention === "PROPOSAL_DECISION"
              ? { runId: current.id, eventId: `event_${uuidF}` }
              : null,
        }),
      ).toEqual(historicalSelection);
    }
  });

  it("resolves Readiness, Approval, Implementation and Complete without generic modes", () => {
    const pending = stageRun("R3", "RUNNING", 1, uuidB);
    const proposal = { runId: pending.id, eventId: `event_${uuidC}` as const };
    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("R3"),
        selectedStep: "R3",
        runs: [pending],
        artifacts: [],
        stageInteraction: { tag: "OPEN" },
        pendingProposal: proposal,
      }),
    ).toEqual({ kind: "PROPOSAL", ...proposal });
    const blocked = stageRun("R3", "BLOCKED", 1, uuidB);
    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("R3"),
        selectedStep: "R3",
        runs: [blocked],
        artifacts: [],
      }),
    ).toEqual({ kind: "STAGE_RUN", runId: blocked.id });

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("R3"),
        selectedStep: "R3",
        runs: [],
        artifacts: [],
      }),
    ).toEqual({ kind: "READINESS_REVIEW" });

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("AWAITING_SIGNOFF"),
        selectedStep: "AWAITING_SIGNOFF",
        runs: [],
        artifacts: [],
        approvalPackageAvailable: true,
      }),
    ).toEqual({ kind: "APPROVAL_PACKAGE" });

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("PLAN"),
        selectedStep: "AWAITING_SIGNOFF",
        runs: [],
        artifacts: [],
        approvalPackageAvailable: false,
      }),
    ).toEqual({ kind: "APPROVAL_PACKAGE" });

    const executionTask = task(uuidC, "RUNNING");
    const run = executionRun(executionTask, "RUNNING", uuidD);
    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("EXECUTION"),
        selectedStep: "EXECUTION",
        runs: [run],
        artifacts: [],
        tasks: [executionTask],
      }),
    ).toEqual({
      kind: "EXECUTION_TASK",
      taskId: executionTask.id,
      runId: run.id,
    });

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("COMPLETE", "CANDIDATE_DONE"),
        selectedStep: "COMPLETE",
        runs: [],
        artifacts: [],
      }),
    ).toEqual({ kind: "TERMINAL_RESULT" });
  });

  it("retains an explicit historical execution selection while its signed task bytes are unavailable", () => {
    const selected = {
      kind: "EXECUTION_TASK",
      approvalId: "approval_" + uuidB,
      taskId: "task_" + uuidC,
      runId: null,
    } as const;
    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("EXECUTION"),
        selectedStep: "EXECUTION",
        runs: [],
        artifacts: [],
        tasks: [],
        explicitSelection: selected,
      }),
    ).toEqual(selected);
    expect(workflowMaterialIdentity(selected)).not.toBe(
      workflowMaterialIdentity({
        ...selected,
        approvalId: "approval_" + uuidD,
      }),
    );
  });

  it("treats a missing execution-owner task as transport convergence only", () => {
    const executionTask = task(uuidC, "RUNNING");
    const run = executionRun(executionTask, "RUNNING", uuidD);
    const input = {
      workItem: workItem("EXECUTION"),
      selectedStep: "EXECUTION" as const,
      reachedStages: reachedAll,
      runs: [run],
      artifacts: [],
      currentStageRunId: null,
      stageInteraction: null,
      executionOwner: {
        tag: "CURRENT_TASK" as const,
        taskId: executionTask.id,
      },
      tasks: [],
    };

    expect(
      resolveWorkflowMaterial({
        ...input,
        currentAttention: "CONVERGING",
      }),
    ).toEqual({ kind: "STEP_STATE" });

    expect(() =>
      resolveWorkflowMaterial({
        ...input,
        currentAttention: "ORDINARY",
      }),
    ).toThrow(/execution owner must identify a loaded ExecutionTask/);
  });

  it("keeps an active current STAGE Run stable during transport convergence", () => {
    const plan = artifact("PLAN", uuidB);
    const running = stageRun("PLAN", "RUNNING", 1, uuidC);
    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("PLAN"),
        selectedStep: "PLAN",
        runs: [running],
        artifacts: [plan],
        currentAttention: "CONVERGING",
        stageInteraction: null,
      }),
    ).toEqual({ kind: "STAGE_RUN", runId: running.id });
  });

  it("U2-P01 retains coherent current proposal during ancillary transport convergence", () => {
    const running = stageRun("PLAN", "RUNNING", 1, uuidC);
    const proposal: ProposalSelection = { runId: running.id, eventId: `event_${uuidF}` };
    const input = {
      reachedStages: reachedAll,
      workItem: workItem("PLAN"),
      selectedStep: "PLAN" as const,
      runs: [running],
      artifacts: [],
      currentStageRunId: running.id,
      currentStageRunActive: true,
      currentAttention: "CONVERGING" as const,
      stageInteraction: { tag: "OPEN" as const },
      executionOwner: { tag: "NONE" as const },
    };
    expect(resolveWorkflowMaterial({ ...input, pendingProposal: proposal })).toEqual({
      kind: "PROPOSAL", ...proposal,
    });
    expect(resolveWorkflowMaterial({ ...input, stageInteraction: null, pendingProposal: null })).toEqual({
      kind: "STAGE_RUN", runId: running.id,
    });
    expect(resolveWorkflowMaterial({
      ...input, pendingProposal: proposal,
      stageInteraction: { tag: "REQUIRED_INPUT", requestEventId: `event_${uuidI}` },
    })).toEqual({ kind: "STAGE_RUN", runId: running.id });
  });

  it("keeps canonical lifecycle document material stable during transport convergence", () => {
    const plan = artifact("PLAN", uuidB);
    const completed = stageRun("PLAN", "COMPLETED", 1, uuidC);
    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("PLAN"),
        selectedStep: "PLAN",
        runs: [completed],
        artifacts: [plan],
        currentAttention: "CONVERGING",
        stageInteraction: { tag: "CLOSED" },
      }),
    ).toEqual({ kind: "STAGE_DOCUMENT", artifactId: plan.id });
  });

  it("U2-C10.02-DIRTY-DOCUMENT-IDENTITY", () => {
    const plan = artifact("PLAN", uuidB);
    const refreshed = artifact("PLAN", uuidC);
    const explicit: WorkflowMaterial = {
      kind: "STAGE_DOCUMENT",
      artifactId: plan.id,
    };
    const input = {
      reachedStages: reachedAll,
      workItem: workItem("PLAN"),
      selectedStep: "PLAN" as const,
      runs: [],
      artifacts: [],
      explicitSelection: explicit,
      currentAttention: "CONVERGING" as const,
    };
    expect(resolveFixtureMaterial({ ...input, dirtyDocument: true })).toEqual(
      explicit,
    );
    expect(resolveFixtureMaterial({ ...input, dirtyDocument: false })).toEqual({
      kind: "STEP_STATE",
    });
    expect(
      resolveFixtureMaterial({
        ...input,
        dirtyDocument: true,
        artifacts: [refreshed],
      }),
    ).toEqual({ kind: "STAGE_DOCUMENT", artifactId: refreshed.id });
  });

  it("preserves available explicit selection independently of current attention", () => {
    const research = artifact("R1", uuidB);
    const running = stageRun("R1", "RUNNING", 1, uuidC);
    const failed = stageRun("R1", "FAILED", 2, uuidD);
    const explicit: WorkflowMaterial = {
      kind: "STAGE_DOCUMENT",
      artifactId: research.id,
    };

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("R1"),
        selectedStep: "R1",
        runs: [running],
        artifacts: [research],
        explicitSelection: explicit,
        dirtyDocument: false,
      }),
    ).toEqual(explicit);

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("R1"),
        selectedStep: "R1",
        runs: [failed],
        artifacts: [research],
        explicitSelection: explicit,
        dirtyDocument: false,
      }),
    ).toEqual(explicit);

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("R1"),
        selectedStep: "R1",
        runs: [failed],
        artifacts: [research],
        explicitSelection: explicit,
        dirtyDocument: true,
      }),
    ).toEqual(explicit);

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("R1"),
        selectedStep: "R1",
        runs: [running],
        artifacts: [],
        explicitSelection: explicit,
        dirtyDocument: true,
      }),
    ).toEqual(explicit);
  });

  it("keeps explicit proposal inspection valid independently of default proposal priority", () => {
    const running = stageRun("PLAN", "RUNNING", 1, uuidB);
    const explicit: WorkflowMaterial = {
      kind: "PROPOSAL",
      runId: running.id,
      eventId: `event_${uuidC}`,
    };

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("PLAN"),
        selectedStep: "PLAN",
        runs: [running],
        artifacts: [],
        pendingProposal: null,
        explicitSelection: explicit,
      }),
    ).toEqual(explicit);
  });

  it("keeps explicit historical inspection while current attention remains independently owned", () => {
    const selectedAttempt = stageRun("PLAN", "FAILED", 2, uuidB);
    const currentBlocker = stageRun("PLAN", "BLOCKED", 4, uuidC);

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("PLAN"),
        selectedStep: "PLAN",
        runs: [selectedAttempt, currentBlocker],
        artifacts: [],
      }),
    ).toEqual({
      kind: "STAGE_RUN",
      runId: currentBlocker.id,
    });

    expect(
      resolveFixtureMaterial({
        reachedStages: reachedAll,
        workItem: workItem("PLAN"),
        selectedStep: "PLAN",
        runs: [selectedAttempt, currentBlocker],
        artifacts: [],
        explicitSelection: {
          kind: "STAGE_RUN",
          runId: selectedAttempt.id,
        },
      }),
    ).toEqual({
      kind: "STAGE_RUN",
      runId: selectedAttempt.id,
    });
  });

  it("discovers the latest unresolved canonical proposal from persisted events", () => {
    const proposalA = RunEventSchema.parse({
      id: `event_${uuidB}`,
      runId: `run_${uuidA}`,
      sequence: 1,
      occurredAt: stamp,
      event: {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: "docs/a.md",
        baseSha256: null,
        role: "R1",
        authorityLayer: "P1",
        rationale: "First proposal",
        unifiedDiff: "--- a/docs/a.md\n+++ b/docs/a.md\n",
      },
    });
    const disposedA = RunEventSchema.parse({
      id: `event_${uuidC}`,
      runId: `run_${uuidA}`,
      sequence: 2,
      occurredAt: stamp,
      event: {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: proposalA.id,
        disposition: "REJECTED",
        adoptedArtifactRefId: null,
      },
    });
    const proposalB = RunEventSchema.parse({
      id: `event_${uuidD}`,
      runId: `run_${uuidA}`,
      sequence: 3,
      occurredAt: stamp,
      event: {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: "docs/b.md",
        baseSha256: null,
        role: "R1",
        authorityLayer: "P1",
        rationale: "Current proposal",
        unifiedDiff: "--- a/docs/b.md\n+++ b/docs/b.md\n",
      },
    });

    expect(pendingProposalForEvents([proposalA, disposedA, proposalB])).toEqual(
      { runId: proposalB.runId, eventId: proposalB.id },
    );
    expect(pendingProposalForEvents([proposalA, disposedA])).toBeNull();
  });

  it("returns an explicit unreached material without mutating lifecycle meaning", () => {
    expect(
      resolveFixtureMaterial({
        reachedStages: new Set<WorkItem["stage"]>(["IDEA", "R1"]),
        workItem: workItem("R1"),
        selectedStep: "PLAN",
        runs: [],
        artifacts: [],
      }),
    ).toEqual({ kind: "UNREACHED" });
  });
});

describe("RunEvent presentation planes", () => {
  const event = (sequence: number, payload: RunEventPayload) =>
    RunEventSchema.parse({
      id: `event_00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
      runId: `run_${uuidB}`,
      sequence,
      occurredAt: stamp,
      event: payload,
    });

  // GW-FR-237 / §5.5: the presentation boundary shows only the closed activity
  // category, bounded summary and repository-relative resource basename. Raw
  // tool/provider material has no canonical field that could reach this row.
  it("V-07 bounded agent activity exposes only category, summary and repository-relative resource", () => {
    const resource = "docs/research/notes.md";
    const activity = event(1, {
      tag: "AGENT_ACTIVITY_RECORDED",
      category: "READING",
      summary: `Reading ${resource} for context`,
      resource,
    });
    expect(runEventPresentation(activity)).toEqual({
      label: agentActivityCategoryLabel("READING"),
      subject: "notes.md",
      detail: "Reading notes.md for context",
      tone: "neutral",
    });
    expect(() =>
      RunEventSchema.parse({
        ...activity,
        event: { ...activity.event, input: "secret", output: "secret", reasoning: "secret" },
      }),
    ).toThrow();
  });

  it("projects one chronology into conversation, activity and workflow without duplication", () => {
    const events = [
      event(1, {
        tag: "AGENT_MESSAGE_FINAL",
        text: "Ready for your reply",
        evidence: [],
      }),
      event(2, {
        tag: "HUMAN_INPUT_RECEIVED",
        requestEventId: null,
        text: "Continue",
      }),
      event(3, {
        tag: "AGENT_ACTIVITY_RECORDED",
        category: "READING",
        summary: "Reading repository material",
        resource: null,
      }),
      event(4, {
        tag: "OBSERVATION_RECORDED",
        title: "Observed",
        detail: "System evidence",
        evidence: [],
      }),
      event(5, {
        tag: "HUMAN_INPUT_REQUESTED",
        category: "INFORMATION",
        question: "Which constraint applies?",
      }),
      event(6, {
        tag: "STAGE_OUTCOME_PROPOSED",
        completion: { stage: "R1", outcome: "CONFIRMED" },
      }),
      event(7, {
        tag: "STAGE_DECISION_RECORDED",
        owningStage: "R1",
        decision: {
          tag: "ACCEPT",
          outcomeEventId: `event_${uuidE}`,
          target: { tag: "PROPOSAL", proposalEventId: `event_${uuidA}` },
        },
      }),
    ];

    expect(events.map((item) => runEventPlane(item))).toEqual([
      "CONVERSATION",
      "CONVERSATION",
      "CHRONOLOGY",
      "CHRONOLOGY",
      "CONVERSATION",
      "CHRONOLOGY",
      "CHRONOLOGY",
    ]);
    expect(conversationRunEvents(events).map((item) => item.sequence)).toEqual([
      1, 2, 5,
    ]);
    expect(agentActivityRunEvents(events).map((item) => item.sequence)).toEqual(
      [3],
    );
    expect(chronologyRunEvents(events).map((item) => item.sequence)).toEqual([
      3, 4, 6, 7,
    ]);
    expect(workflowRunEvents(events).map((item) => item.sequence)).toEqual([
      3, 4, 6, 7,
    ]);
    // A typed outcome and the human decision are authority chronology, never
    // conversational substitutes for the question/answer above.
    expect(runEventDisposition(events[5]!, "STAGE")).toEqual({
      plane: "CHRONOLOGY",
      filters: ["ALL", "WORKFLOW"],
      subject: "Outcome proposed for review",
    });
    expect(runEventDisposition(events[6]!, "STAGE")).toEqual({
      plane: "CHRONOLOGY",
      filters: ["ALL", "WORKFLOW"],
      subject: "Stage decision recorded",
    });
  });

  it("U2-DEC06-ACTIVITY-PROJECTION-ROLE", () => {
    const final = event(1, {
      tag: "AGENT_MESSAGE_FINAL",
      text: "Done",
      evidence: [],
    });
    expect(runEventDisposition(final, "STAGE")).toEqual({
      plane: "CONVERSATION",
      filters: [],
      subject: "Agent update",
    });
    for (const role of ["BUILDER", "REMEDIATOR"] as const) {
      expect(runEventDisposition(final, role)).toEqual({
        plane: "CHRONOLOGY",
        filters: ["ALL", "AGENT"],
        subject: "Final summary",
      });
      // Execution-role final summaries are read-only: one chronology row, never chat.
      expect(chronologyRunEvents([final], role)).toHaveLength(1);
      expect(conversationRunEvents([final], role)).toHaveLength(0);
    }
    // REVIEWER output is inadmissible as chat or activity.
    expect(runEventDisposition(final, "REVIEWER")).toEqual({
      plane: "TECHNICAL",
      filters: [],
      subject: "Incompatible execution message",
    });
    expect(conversationRunEvents([final], "REVIEWER")).toHaveLength(0);
    expect(agentActivityRunEvents([final], "REVIEWER")).toHaveLength(0);

    const question = event(2, {
      tag: "HUMAN_INPUT_REQUESTED",
      category: "INFORMATION",
      question: "Why?",
    });
    const answer = event(3, {
      tag: "HUMAN_INPUT_RECEIVED",
      requestEventId: question.id,
      text: "Because",
    });
    expect(runEventDisposition(question, "STAGE").plane).toBe("CONVERSATION");
    expect(runEventDisposition(answer, "STAGE").plane).toBe("CONVERSATION");
    expect(runEventDisposition(question, "BUILDER").plane).toBe("TECHNICAL");
    expect(runEventDisposition(answer, "REVIEWER").plane).toBe("TECHNICAL");

    // All eight activity categories occupy one AGENT-filtered chronology plane;
    // RETRYING alone also carries ISSUES and no category becomes a chat row.
    const categories = [
      "PREPARING_CONTEXT",
      "READING",
      "SEARCHING",
      "EDITING",
      "RUNNING_CHECKS",
      "REVIEWING_RESULTS",
      "RETRYING",
      "WAITING_EXTERNAL",
    ] as const;
    for (const [index, category] of categories.entries()) {
      const activity = event(index + 4, {
        tag: "AGENT_ACTIVITY_RECORDED",
        category,
        summary: "activity",
        resource: null,
      });
      const disposition = runEventDisposition(activity, "STAGE");
      expect(disposition.plane).toBe("CHRONOLOGY");
      expect(disposition.filters).toEqual(
        category === "RETRYING" ? ["ALL", "AGENT", "ISSUES"] : ["ALL", "AGENT"],
      );
      expect(disposition.subject).toBe(agentActivityCategoryLabel(category));
      expect(conversationRunEvents([activity], "STAGE")).toHaveLength(0);
    }

    const disposition = event(20, {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      proposalEventId: event(19, {
        tag: "AGENT_MESSAGE_FINAL",
        text: "x",
        evidence: [],
      }).id,
      disposition: "REJECTED",
      adoptedArtifactRefId: null,
    });
    expect(runEventDisposition(disposition, "STAGE")).toEqual({
      plane: "CHRONOLOGY",
      filters: ["ALL", "WORKFLOW"],
      subject: "Document change",
    });
  });

  it("U2-DEC06-ACTIVITY-PROJECTION-ORDER", () => {
    const proposal = event(1, {
      tag: "ARTIFACT_PROPOSAL_CREATED",
      targetPath: "docs/r1.md",
      baseSha256: null,
      role: "R1",
      authorityLayer: "P1",
      unifiedDiff:
        "--- a/docs/r1.md\n+++ b/docs/r1.md\n@@ -1 +1 @@\n-old\n+new\n",
      rationale: "Update research",
    });
    const activity = event(2, {
      tag: "AGENT_ACTIVITY_RECORDED",
      category: "RETRYING",
      summary: "retry",
      resource: null,
    });
    const check = event(3, {
      tag: "VALIDATION_FAILED",
      stage: "V1",
      classification: "TEST_FAILURE",
      summary: "failed",
      evidence: [],
    });
    const observation = event(4, {
      tag: "OBSERVATION_RECORDED",
      title: "Observed",
      detail: "detail",
      evidence: [],
    });
    const disposed = event(5, {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
      proposalEventId: proposal.id,
      disposition: "REJECTED",
      adoptedArtifactRefId: null,
    });
    const chronology = [proposal, activity, check, observation, disposed];
    expect(chronologyRunEvents(chronology).map((item) => item.sequence)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    // The shared chronology is the only ordinary-row owner.
    expect(workflowRunEvents(chronology)).toEqual(
      chronologyRunEvents(chronology),
    );
    expect(agentActivityRunEvents(chronology).map((item) => item.sequence)).toEqual([
      2,
    ]);
    expect(new Set(chronologyRunEvents(chronology).map((item) => item.id)).size).toBe(5);

    // Overlapping filters keep one row while belonging to both AGENT and ISSUES.
    expect(runEventDisposition(activity, "STAGE").filters).toContain("AGENT");
    expect(runEventDisposition(activity, "STAGE").filters).toContain("ISSUES");

    // Equal timestamps do not collapse or duplicate rows; sequence stays canonical.
    const equalStamp = chronology.map((item) => ({ ...item, occurredAt: stamp }));
    expect(equalStamp.map((item) => item.sequence)).toEqual([1, 2, 3, 4, 5]);
    expect(chronologyRunEvents(equalStamp).map((item) => item.sequence)).toEqual([
      1, 2, 3, 4, 5,
    ]);

    // Proposal disposition is resolved from unfiltered history, not a second list.
    expect(pendingProposalForEvents(chronology)).toBeNull();
    expect(pendingProposalForEvents([proposal])).not.toBeNull();
  });
});

describe("Run presentation", () => {
  it("labels every canonical Run status", () => {
    expect(
      RunStatusSchema.options.map((status) => runStatusLabel(status)),
    ).toEqual([
      "Running",
      "Waiting for you",
      "Completed",
      "Blocked",
      "Failed",
      "Cancelled",
    ]);
  });

  it("renders every current RunEvent tag through the production projection", () => {
    const eventId = `event_${uuidB}`;
    const artifactId = `artifact_${uuidC}`;
    const evidence = [
      {
        relativePath: "evidence.txt",
        sha256: hash,
        mediaType: "text/plain",
      },
    ];
    const validationIds = [
      uuidB,
      uuidC,
      uuidD,
      uuidE,
      uuidF,
      uuidG,
      uuidH,
      uuidI,
    ].map((value) => `event_${value}`);

    const payloads: readonly RunEventPayload[] = [
      {
        tag: "STAGE_STARTED",
        stage: "R1",
        mode: "INTERACTIVE",
        contextHash: hash,
      },
      { tag: "STAGE_OUTCOME_PROPOSED", completion: { stage: "R1", outcome: "CONFIRMED" } },
      {
        tag: "STAGE_DECISION_RECORDED",
        owningStage: "R1",
        decision: {
          tag: "ACCEPT",
          outcomeEventId: eventId,
          target: { tag: "PROPOSAL", proposalEventId: eventId },
        },
      },
      { tag: "AGENT_MESSAGE_FINAL", text: "Done", evidence },
      {
        tag: "HUMAN_INPUT_REQUESTED",
        category: "INFORMATION",
        question: "Clarify?",
      },
      { tag: "HUMAN_INPUT_RECEIVED", requestEventId: eventId, text: "Answer" },
      {
        tag: "ARTIFACT_PROPOSAL_CREATED",
        targetPath: "docs/r1.md",
        baseSha256: null,
        role: "R1",
        authorityLayer: "P1",
        unifiedDiff:
          "--- a/docs/r1.md\n+++ b/docs/r1.md\n@@ -1 +1 @@\n-old\n+new\n",
        rationale: "Update research",
      },
      { tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED", proposalEventId: eventId },
      {
        tag: "ARTIFACT_PROPOSAL_DISPOSITIONED",
        proposalEventId: eventId,
        disposition: "REJECTED",
        adoptedArtifactRefId: null,
      },
      {
        tag: "STAGE_COMPLETED",
        completion: { stage: "R1", outcome: "CONFIRMED" },
        artifactRefIds: [artifactId],
      },
      { tag: "STAGE_BLOCKED", reason: "Blocked", owningStage: "R1" },
      { tag: "TASK_ALREADY_SATISFIED", summary: "Already satisfied" },
      {
        tag: "CONFORMANCE_PASSED",
        stage: "R1",
        outputArtifactRefIds: [artifactId],
        contextHash: hash,
        evidence,
      },
      {
        tag: "CONFORMANCE_FAILED",
        stage: "R1",
        defectiveLayer: "P3",
        summary: "Nonconformant",
        evidence,
      },
      { tag: "PROVIDER_DIAGNOSTICS_RECORDED", evidence },
      {
        tag: "PRODUCTIVE_INVOCATION_FAILED",
        classification: "ENVIRONMENT_BLOCKED",
        detail: "Agent setup unavailable",
        evidence,
      },
      { tag: "PROVIDER_FAILED", detail: "Provider unavailable", evidence },
      { tag: "GATE_CHECKPOINT_REQUESTED", gateId: "test" },
      { tag: "GATE_PASSED", gateId: "test", evidence },
      {
        tag: "GATE_FAILED",
        gateId: "test",
        classification: "TEST_FAILURE",
        evidence,
      },
      { tag: "REVIEW_PASSED", evidence },
      {
        tag: "REVIEW_FAILED",
        classification: "REVIEW_FAILURE",
        summary: "Review failed",
        evidence,
      },
      { tag: "VALIDATION_PASSED", stage: "V0", evidence },
      {
        tag: "VALIDATION_FAILED",
        stage: "V1",
        classification: "TEST_FAILURE",
        summary: "Validation failed",
        evidence,
      },
      {
        tag: "CANDIDATE_STATE_RECORDED",
        patch: evidence[0]!,
        changedPaths: ["ui/src/WorkItemWorkspace.tsx"],
      },
      {
        tag: "CANDIDATE_RECORDED",
        candidateStateEventId: eventId,
        validationEventIds: validationIds,
      },
      {
        tag: "AUTHORITY_CHANGED",
        priorArtifactRefId: artifactId,
        newArtifactRefId: `artifact_${uuidD}`,
      },
      {
        tag: "REPOSITORY_DRIFTED",
        expectedCommit: commit,
        actualCommit: "b".repeat(40),
      },
      {
        tag: "OBSERVATION_RECORDED",
        title: "Observation",
        detail: "Detail",
        evidence,
      },
    ];

    const presentations = payloads.map((payload, index) => {
      const parsed = RunEventSchema.parse({
        id: eventId,
        runId: `run_${uuidA}`,
        sequence: index + 1,
        occurredAt: stamp,
        event: payload,
      });
      return [payload.tag, runEventPresentation(parsed)] as const;
    });

    expect(presentations.map(([tag]) => tag)).toEqual([
      "STAGE_STARTED",
      "STAGE_OUTCOME_PROPOSED",
      "STAGE_DECISION_RECORDED",
      "AGENT_MESSAGE_FINAL",
      "HUMAN_INPUT_REQUESTED",
      "HUMAN_INPUT_RECEIVED",
      "ARTIFACT_PROPOSAL_CREATED",
      "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
      "ARTIFACT_PROPOSAL_DISPOSITIONED",
      "STAGE_COMPLETED",
      "STAGE_BLOCKED",
      "TASK_ALREADY_SATISFIED",
      "CONFORMANCE_PASSED",
      "CONFORMANCE_FAILED",
      "PROVIDER_DIAGNOSTICS_RECORDED",
      "PRODUCTIVE_INVOCATION_FAILED",
      "PROVIDER_FAILED",
      "GATE_CHECKPOINT_REQUESTED",
      "GATE_PASSED",
      "GATE_FAILED",
      "REVIEW_PASSED",
      "REVIEW_FAILED",
      "VALIDATION_PASSED",
      "VALIDATION_FAILED",
      "CANDIDATE_STATE_RECORDED",
      "CANDIDATE_RECORDED",
      "AUTHORITY_CHANGED",
      "REPOSITORY_DRIFTED",
      "OBSERVATION_RECORDED",
    ]);
    for (const [, presentation] of presentations) {
      expect(presentation.label.length).toBeGreaterThan(0);
      expect(typeof presentation.detail).toBe("string");
    }
    expect(presentations.find(([tag]) => tag === "STAGE_OUTCOME_PROPOSED")?.[1])
      .toEqual({
        label: "Outcome proposed for your review",
        subject: "Research",
        detail: "Research confirmed the work request",
        tone: "neutral",
      });
    expect(presentations.find(([tag]) => tag === "STAGE_DECISION_RECORDED")?.[1])
      .toEqual({
        label: "Stage accepted",
        subject: "Research",
        detail: "",
        tone: "success",
      });
    const returned = RunEventSchema.parse({
      id: eventId,
      runId: `run_${uuidA}`,
      sequence: payloads.length + 1,
      occurredAt: stamp,
      event: {
        tag: "STAGE_DECISION_RECORDED",
        owningStage: "R1",
        decision: { tag: "RETURN", returnTo: "PLAN", reason: "Reanalyze the plan" },
      },
    });
    expect(runEventPresentation(returned)).toEqual({
      label: "Return recorded",
      subject: "Research",
      detail: "Reanalyze the plan",
      tone: "warning",
    });
    expect(
      presentations.find(
        ([tag]) => tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
      )?.[1].label,
    ).toBe("Document adoption requested");
    expect(
      presentations.find(
        ([tag]) => tag === "PROVIDER_DIAGNOSTICS_RECORDED",
      )?.[1].label,
    ).toBe("Technical diagnostics available");
    expect(
      presentations.find(([tag]) => tag === "PRODUCTIVE_INVOCATION_FAILED")?.[1]
        .label,
    ).toBe("Agent setup blocked");
    expect(
      presentations.find(([tag]) => tag === "PROVIDER_FAILED")?.[1].label,
    ).toBe("Agent execution failed");
    expect(
      presentations.find(([tag]) => tag === "GATE_CHECKPOINT_REQUESTED")?.[1],
    ).toEqual({
      label: "Verification requested",
      subject: "test",
      detail: "",
      tone: "neutral",
    });
  });
});

describe("verified candidate evidence projection", () => {
  it("uses only the final approval's exact candidate state and validation references", () => {
    const historical = task(uuidC, "CANDIDATE_DONE");
    const current = ExecutionTaskSchema.parse({
      ...task(uuidD, "CANDIDATE_DONE"),
      approvalId: "approval_" + uuidE,
    });
    const builder = RunSchema.parse({
      ...executionRun(current, "COMPLETED", uuidF),
      terminalClassification: "CANDIDATE_DONE",
    });
    const event = (
      run: Run,
      sequence: number,
      identity: number,
      payload: RunEventPayload,
    ) =>
      RunEventSchema.parse({
        id:
          "event_00000000-0000-4000-8000-" + String(identity).padStart(12, "0"),
        runId: run.id,
        sequence,
        occurredAt: stamp,
        event: payload,
      });
    const state = event(builder, 1, 1, {
      tag: "CANDIDATE_STATE_RECORDED",
      patch: {
        relativePath: "candidate.patch",
        sha256: hash,
        mediaType: "text/x-diff",
      },
      changedPaths: ["ui/src/WorkItemWorkspace.tsx"],
    });
    const approval = ApprovalSchema.parse({
      id: current.approvalId,
      workItemId: builder.workItemId,
      baselineCommit: commit,
      packageHash: hash,
      planArtifactRefId: "artifact_" + uuidA,
      r3ArtifactRefId: "artifact_" + uuidB,
      sourceSha256: hash,
      approvedBy: "test",
      approvedAt: stamp,
    });
    const reviewer = RunSchema.parse({
      ...executionRun(current, "COMPLETED", uuidG),
      attempt: 2,
      role: "REVIEWER",
      triggerEventId: state.id,
      terminalClassification: "CANDIDATE_DONE",
    });
    const independentReview = event(reviewer, 1, 12, {
      tag: "REVIEW_PASSED",
      minimumChange: "MINIMUM_SUFFICIENT",
      minimumChangeSummary: null,
      evidence: [],
    });
    const validations = (
      ["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7"] as const
    ).map((stage, i) =>
      event(reviewer, i + 2, i + 2, {
        tag: "VALIDATION_PASSED",
        stage,
        evidence: [],
      }),
    );
    const record = event(reviewer, 10, 10, {
      tag: "CANDIDATE_RECORDED",
      candidateStateEventId: state.id,
      validationEventIds: validations.map((v) => v.id),
    });
    const oldRun = executionRun(historical, "FAILED", uuidH);
    const oldEvent = event(oldRun, 1, 11, {
      tag: "PROVIDER_FAILED",
      detail: "Unrelated failed attempt",
      evidence: [],
    });
    const all = [state, independentReview, ...validations, record, oldEvent];
    expect(latestApprovalTasks([historical, current])).toEqual([current]);
    expect(
      verifiedCandidateProofEvents(
        approval,
        [historical, current],
        [builder, reviewer, oldRun],
        all,
        [],
      ),
    ).toEqual([state, ...validations]);
    for (const missing of [validations[2]!, record, independentReview]) {
      expect(
        verifiedCandidateProofEvents(
          approval,
          [current],
          [builder, reviewer],
          all.filter((v) => v.id !== missing.id),
          [],
        ),
      ).toBeNull();
    }
    const second = ExecutionTaskSchema.parse({
      ...current,
      id: "task_" + uuidH,
      planTaskId: "T2",
    });
    expect(
      verifiedCandidateProofEvents(
        approval,
        [current, second],
        [builder, reviewer],
        all,
        [],
      ),
    ).toBeNull();
    const foreign = RunSchema.parse({
      ...reviewer,
      baselineCommit: "b".repeat(40),
    });
    expect(
      verifiedCandidateProofEvents(
        approval,
        [current],
        [builder, foreign],
        all,
        [],
      ),
    ).toBeNull();
    const noOp = ExecutionTaskSchema.parse({
      ...second,
      state: "ALREADY_SATISFIED",
    });
    const noOpRun = RunSchema.parse({
      ...executionRun(noOp, "COMPLETED", uuidI),
      terminalClassification: "ALREADY_SATISFIED",
    });
    const noOpProof = event(noOpRun, 1, 13, {
      tag: "TASK_ALREADY_SATISFIED",
      summary: "exact no-op",
    });
    expect(
      verifiedCandidateProofEvents(
        approval,
        [current, noOp],
        [builder, reviewer, noOpRun],
        [...all, noOpProof],
        [],
      ),
    ).toEqual([state, ...validations, noOpProof]);
    expect(
      verifiedCandidateProofEvents(
        approval,
        [noOp],
        [noOpRun],
        [noOpProof],
        [],
      ),
    ).toEqual([noOpProof]);
    expect(
      verifiedCandidateProofEvents(approval, [noOp], [noOpRun], [], []),
    ).toBeNull();
    expect(
      verifiedCandidateProofEvents(
        approval,
        [noOp],
        [noOpRun],
        [noOpProof, noOpProof],
        [],
      ),
    ).toBeNull();
    expect(
      verifiedCandidateProofEvents(
        approval,
        [noOp],
        [noOpRun],
        [noOpProof],
        [
          CandidateReviewEventSchema.parse({
            id: "review_" + uuidA,
            approvalId: approval.id,
            sequence: 1,
            occurredAt: stamp,
            actor: null,
            event: { tag: "OPENED", candidateHash: hash },
          }),
        ],
      ),
    ).toBeNull();
    expect(
      verifiedCandidateProofEvents(
        approval,
        [current, noOp],
        [builder, reviewer, noOpRun],
        all,
        [],
      ),
    ).toBeNull();
  });
});

describe("exact Acceptance history selection", () => {
  it("does not substitute historical history when the required current Approval is loading or unavailable", () => {
    const approval = ApprovalSchema.parse({
      id: "approval_" + uuidA,
      workItemId: "work_" + uuidA,
      baselineCommit: commit,
      packageHash: hash,
      planArtifactRefId: "artifact_" + uuidA,
      r3ArtifactRefId: "artifact_" + uuidB,
      sourceSha256: hash,
      approvedBy: "operator",
      approvedAt: stamp,
    });
    const old = ApprovalSchema.parse({ ...approval, id: "approval_" + uuidB });
    const opened = CandidateReviewEventSchema.parse({
      id: "review_" + uuidA,
      approvalId: old.id,
      sequence: 1,
      occurredAt: stamp,
      actor: null,
      event: { tag: "OPENED", candidateHash: hash },
    });
    const current = { kind: "ACCEPTANCE_REVIEW" } as const;
    expect(
      resolveAcceptanceSelection(
        current,
        [old, approval],
        [opened],
        approval,
        true,
      ).approval?.id,
    ).toBe(approval.id);
    expect(
      resolveAcceptanceSelection(
        current,
        [old, approval],
        [opened],
        approval,
        true,
      ).round,
    ).toBeUndefined();
    expect(
      resolveAcceptanceSelection(current, [old, approval], [opened], null, true)
        .approval,
    ).toBeNull();
    expect(
      resolveAcceptanceSelection(
        { ...current, approvalId: old.id },
        [old, approval],
        [opened],
        approval,
        true,
      ).round?.id,
    ).toBe(opened.id);
    expect(
      resolveAcceptanceSelection(current, [old, approval], [opened], null)
        .approval?.id,
    ).toBe(old.id);
  });
});

describe("SD-02C structural change presentation", () => {
  // The same pinned public Markdown language parser used by DocumentChangeView.
  const blocks: MarkdownBlockParser = (text) => {
    if (text.length === 0) return [];
    const result: MarkdownStructuralBlock[] = [];
    const tree = markdownLanguage.parser.parse(text);
    for (
      let node = tree.topNode.firstChild;
      node !== null;
      node = node.nextSibling
    ) {
      result.push({ from: node.from, to: node.to, type: node.type.name });
    }
    return result;
  };
  const classify = (runs: readonly ProposalChangeRun[]) =>
    classifyProposalChangeSegments(runs, blocks);
  const joined = (segments: readonly ProposalChangeSegment[]) =>
    segments.map((segment) => segment.text).join("");
  const shape = (segments: readonly ProposalChangeSegment[]) =>
    segments.map(
      (segment) => (segment.structural ? "STRUCT:" : "TEXT:") + segment.text,
    );

  it("preserves every run byte and order while splitting only at complete block boundaries", () => {
    const runs: readonly ProposalChangeRun[] = [
      { kind: "context", text: "# Plan\n\n" },
      { kind: "removed", text: "Intro paragraph.\n" },
      { kind: "added", text: "Intro paragraph revised.\n" },
      { kind: "context", text: "\n## Steps\n\nStep one.\nStep two.\n" },
      {
        kind: "added",
        text: "Step three.\n\n| a | b |\n| - | - |\n\n<div>unsafe</div>\n\n[ref]: https://x.test\n",
      },
    ];
    const segments = classify(runs);
    expect(segments).toHaveLength(runs.length);
    runs.forEach((run, index) => {
      expect(joined(segments[index]!)).toBe(run.text);
      expect(
        segments[index]!.every((segment) => segment.kind === run.kind),
      ).toBe(true);
      expect(segments[index]!.every((segment) => segment.text.length > 0)).toBe(
        true,
      );
    });
    expect(segments.map(joined).join("")).toBe(
      runs.map((run) => run.text).join(""),
    );
  });

  it("renders complete independent headings and paragraphs but keeps unsafe constructs exact", () => {
    const segments = classify([
      { kind: "context", text: "# Plan\n\n" },
      { kind: "removed", text: "Intro paragraph.\n" },
      { kind: "added", text: "Intro paragraph revised.\n" },
      { kind: "context", text: "\n## Steps\n\n" },
      {
        kind: "added",
        text: "Step three.\n\n| a | b |\n| - | - |\n\n<div>unsafe</div>\n\n[ref]: https://x.test\n",
      },
    ]);
    expect(shape(segments[0]!)).toEqual(["STRUCT:# Plan\n\n"]);
    expect(shape(segments[1]!)).toEqual(["STRUCT:Intro paragraph.\n"]);
    expect(shape(segments[2]!)).toEqual(["STRUCT:Intro paragraph revised.\n"]);
    expect(shape(segments[3]!)).toEqual(["STRUCT:\n## Steps\n\n"]);
    // One complete paragraph renders; the table, raw HTML and reference
    // definition keep exact pre-wrapped source instead of being interpreted.
    expect(shape(segments[4]!)).toEqual([
      "STRUCT:Step three.\n\n",
      "TEXT:| a | b |\n| - | - |\n\n<div>unsafe</div>\n\n[ref]: https://x.test\n",
    ]);
  });

  it("keeps HTML comments and footnote definitions exact instead of interpreting them", () => {
    const runs: readonly ProposalChangeRun[] = [
      { kind: "context", text: "# Plan\n\n" },
      {
        kind: "added",
        text: "Body.\n\n<!-- hidden comment -->\n\n[^note]: hidden footnote\n",
      },
    ];
    const segments = classify(runs);
    expect(segments.map(joined).join("")).toBe(
      runs.map((run) => run.text).join(""),
    );
    expect(joined(segments[1]!)).toBe(runs[1]!.text);
    for (const segment of segments[1]!) {
      expect(segment.kind).toBe("added");
      if (segment.structural) expect(segment.text).not.toMatch(/<!--|\[\^/);
    }
    const fallback = segments[1]!
      .filter((segment) => !segment.structural)
      .map((segment) => segment.text)
      .join("");
    expect(fallback).toContain("<!-- hidden comment -->");
    expect(fallback).toContain("[^note]: hidden footnote");
  });

  it("keeps a continuation dependency exact when a paragraph spans change runs", () => {
    const segments = classify([
      { kind: "context", text: "Retained before\n" },
      { kind: "removed", text: "remove this line\n" },
      { kind: "context", text: "Retained after\n" },
    ]);
    expect(shape(segments[0]!)).toEqual(["TEXT:Retained before\n"]);
    expect(shape(segments[1]!)).toEqual(["TEXT:remove this line\n"]);
    expect(shape(segments[2]!)).toEqual(["TEXT:Retained after\n"]);
  });

  it("requires unchanged context to delimit the same complete block in both documents", () => {
    // The heading is complete in both documents; the trailing paragraph becomes
    // a continuation of the added line in the postimage, so only it falls back.
    const segments = classify([
      { kind: "context", text: "# Plan\n\n" },
      { kind: "context", text: "\n## Steps\n\nStep one.\nStep two.\n" },
      { kind: "added", text: "Step three.\n" },
    ]);
    expect(shape(segments[0]!)).toEqual(["STRUCT:# Plan\n\n"]);
    expect(
      segments[1]!
        .filter((segment) => segment.structural)
        .map((segment) => segment.text),
    ).toEqual(["\n## Steps\n\n"]);
    expect(segments[1]!.at(-1)).toMatchObject({
      structural: false,
      text: "Step one.\nStep two.\n",
    });
  });

  it("preserves exact bytes for CRLF and a missing final newline", () => {
    const runs: readonly ProposalChangeRun[] = [
      { kind: "removed", text: "## Title\r\n\r\nBody without newline" },
      { kind: "added", text: "## Title\r\n\r\nBody with newline\r\n" },
    ];
    const segments = classify(runs);
    expect(joined(segments[0]!)).toBe("## Title\r\n\r\nBody without newline");
    expect(joined(segments[1]!)).toBe("## Title\r\n\r\nBody with newline\r\n");
    expect(segments[0]!.some((segment) => segment.structural)).toBe(true);
  });

  it("renders a deletion-only paragraph and an unchanged heading independently", () => {
    const segments = classify([
      { kind: "context", text: "# Plan\n\n" },
      { kind: "removed", text: "Only paragraph.\n" },
      { kind: "context", text: "\nClosing paragraph.\n" },
    ]);
    expect(shape(segments[0]!)).toEqual(["STRUCT:# Plan\n\n"]);
    expect(shape(segments[1]!)).toEqual(["STRUCT:Only paragraph.\n"]);
    expect(shape(segments[2]!)).toEqual(["STRUCT:\nClosing paragraph.\n"]);
  });

  it("never fabricates structure for an incomplete fence or a cross-run list", () => {
    const fence = classify([
      { kind: "context", text: "```ts\n" },
      { kind: "removed", text: "const value = 1;\n" },
      { kind: "context", text: "```\n" },
    ]);
    for (const segments of fence) {
      expect(segments.every((segment) => !segment.structural)).toBe(true);
    }
    const list = classify([
      { kind: "context", text: "- item one\n" },
      { kind: "added", text: "- item two\n" },
    ]);
    for (const segments of list) {
      expect(segments.every((segment) => !segment.structural)).toBe(true);
    }
  });
});

describe("Run instruction inspection", () => {
  it("U2-P08-AFFECTED-WORK-PROJECTION", () => {
    const model = { providerID: "simulation", id: "old" };
    const otherModel = { providerID: "simulation", id: "new" };
    const key = { kind: "CHANGE", stage: "EXECUTION", role: "BUILDER", qa: false } as const;
    const retained = InstructionModelReadinessChainSchema.parse({
      ...key, workItemId: "work_" + uuidA, executionTaskId: "task_" + uuidB,
      rootRunId: "run_" + uuidC, status: "RUNNING",
      selectedModel: model, origin: "ASSIGNMENT", wouldUseEditedValue: false,
    });
    const changed = InstructionModelReadinessChainSchema.parse({
      ...retained, rootRunId: "run_" + uuidD, selectedModel: otherModel,
      wouldUseEditedValue: true,
    });
    const unrelated = InstructionModelReadinessChainSchema.parse({
      ...retained, rootRunId: "run_" + uuidE, role: "REVIEWER", wouldUseEditedValue: true,
    });
    const qa = InstructionModelReadinessChainSchema.parse({
      ...unrelated, rootRunId: "run_" + uuidF, role: "BUILDER", qa: true,
    });
    const unknown = InstructionModelReadinessChainSchema.parse({
      ...retained, rootRunId: "run_" + uuidG, selectedModel: null, origin: "NONE",
    });
    const chains = Object.freeze([retained, changed, unrelated, qa, unknown]);
    const original = JSON.stringify(chains);
    expect(affectedRetainedModelChains(chains, key)).toEqual([changed]);
    expect(affectedRetainedModelChains(chains, key, {
      model: otherModel, origin: "ASSIGNMENT",
    })).toEqual([retained]);
    expect(affectedRetainedModelChains(chains, key, {
      model, origin: "INHERITED",
    })).toEqual([retained, changed]);
    expect(affectedRetainedModelChains(chains, key, {
      model: null, origin: null,
    })).toEqual([]);
    expect(JSON.stringify(chains)).toBe(original);
  });

  const workItemId = `work_${uuidA}`;
  const runId = `run_${uuidB}`;
  const rootRunId = `run_${uuidC}`;
  const approvalId = `approval_${uuidD}`;
  const executionTaskId = `task_${uuidE}`;
  const ref = (relativePath: string, sha256: string = hash) =>
    ({ relativePath, sha256, mediaType: "application/json" }) as const;
  const diagnostic = (
    sequence: number,
    evidence: readonly ReturnType<typeof ref>[],
  ) =>
    RunEventSchema.parse({
      id: `event_00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
      runId,
      sequence,
      occurredAt: stamp,
      event: { tag: "PROVIDER_DIAGNOSTICS_RECORDED", evidence },
    });
  const encoded = (value: unknown): Uint8Array =>
    new TextEncoder().encode(JSON.stringify(value) + "\n");

  // Current produced provider-turn evidence is strict v2 only. Historical
  // binding/reference/provider bytes are never decoded here; their one admitted
  // read-only projection is the anchored HistoricalRunProvenanceV1 carrier.
  const prepared = {
    version: 2,
    runId,
    triggeringRunEventId: `event_${uuidF}`,
    providerSessionId: "session-1",
    promptId: "prompt-1",
    kind: "PRODUCTIVE",
    rootRunId,
    bindingSha256: hash,
    model: { providerID: "simulation", id: "order-sim-model" },
    modelOrigin: "INHERITED",
    admittedModel: { providerID: "simulation", id: "order-sim-model" },
    request: ref("provider/prompt-1/request.txt"),
  } as const;

  const submission = {
    version: 2,
    runId,
    promptId: "prompt-1",
    status: "CONFIRMED",
    preparedSha256: hash,
  } as const;

  it("classifies only linked provider-diagnostic references and deduplicates by exact path", () => {
    const preparedRef = ref("provider/prompt-1/prepared.json");
    const events = [
      diagnostic(1, [ref("instructions/binding.json"), preparedRef]),
      diagnostic(2, [
        preparedRef,
        ref("provider/prompt-1/submitted.json"),
        ref("instructions/binding-reference.json"),
        ref("provider/prompt-1/request.txt"),
        ref("provider/prompt-1/native-capabilities.json"),
      ]),
      diagnostic(3, [ref("provider/prompt-2/submission-unconfirmed.json")]),
      RunEventSchema.parse({
        id: `event_00000000-0000-4000-8000-${String(7).padStart(12, "0")}`,
        runId,
        sequence: 4,
        occurredAt: stamp,
        event: {
          tag: "AGENT_MESSAGE_FINAL",
          text: "Reply",
          evidence: [ref("not-instruction.txt")],
        },
      }),
    ];
    const evidence = runInstructionEvidence(events);
    expect(evidence.binding?.relativePath).toBe("instructions/binding.json");
    expect(evidence.bindingReference?.relativePath).toBe(
      "instructions/binding-reference.json",
    );
    expect(evidence.prepared.map((item) => item.relativePath)).toEqual([
      "provider/prompt-1/prepared.json",
    ]);
    expect(evidence.submitted.map((item) => item.relativePath)).toEqual([
      "provider/prompt-1/submitted.json",
    ]);
    expect(evidence.unconfirmed.map((item) => item.relativePath)).toEqual([
      "provider/prompt-2/submission-unconfirmed.json",
    ]);
    expect(evidence.requests.map((item) => item.relativePath)).toEqual([
      "provider/prompt-1/request.txt",
    ]);
    expect(evidence.native.map((item) => item.relativePath)).toEqual([
      "provider/prompt-1/native-capabilities.json",
    ]);
    expect(instructionPromptIds(evidence)).toEqual(["prompt-1", "prompt-2"]);
  });

  it("parses exact binding and turn bytes and rejects corrupt or wrong-version evidence", () => {
    expect(parsePreparedRequestEvidence(encoded(prepared))).toEqual(prepared);
    expect(parseProviderSubmissionEvidence(encoded(submission))).toEqual(
      submission,
    );
    expect(parsePreparedRequestEvidence(new TextEncoder().encode("not json"))).toBeNull();
    expect(parsePreparedRequestEvidence(encoded({ ...prepared, version: 1 }))).toBeNull();
    expect(parseProviderSubmissionEvidence(encoded({ ...submission, version: 1 }))).toBeNull();
    expect(readTurnModelSelection(encoded(prepared))).toEqual({
      model: prepared.admittedModel,
      origin: "INHERITED",
    });
    expect(readTurnModelSelection(encoded({ ...prepared, version: 1 }))).toBeNull();
    // The v2 codec binds the observed admission to the retained selection; a
    // conflicting admittedModel is not an admissible turn record.
    expect(
      readTurnModelSelection(
        encoded({ ...prepared, admittedModel: { ...prepared.admittedModel, id: "different" } }),
      ),
    ).toBeNull();
    expect(
      parseProviderSubmissionEvidence(encoded({ ...submission, status: "MAYBE" })),
    ).toBeNull();

    // The only historical carrier is the anchored read-only provenance object;
    // it never re-decodes old binding/reference/provider bytes.
    const current = RunInstructionProvenanceSchema.parse({
      runId,
      projectId: "order",
      repositoryRoot: "/repo",
      configurationSha256: hash,
      model: prepared.admittedModel,
      origin: "PROJECT_ASSIGNMENT",
      concerns: ["ui"],
      methodDigest: "method-digest",
      promptId: "change-r1",
      skillIds: ["research"],
    });
    const historical = HistoricalRunProvenanceV1Schema.parse({
      kind: "HISTORICAL_NONPRODUCTIVE",
      version: 1,
      runId,
      workItemId,
      projectId: "order",
      repositoryRoot: "/repo",
      approvalId: null,
      executionTaskId,
      stage: "R1",
      role: "STAGE",
      attempt: 1,
      baselineCommit: commit,
      triggerEventId: null,
      rootRunId,
      originalRoot: { runId: rootRunId, kind: "ROOT", ref: ref("instructions/binding.json") },
      originalReference: null,
      providerEvidence: [],
      modelProof: {
        status: "PROVED",
        model: prepared.admittedModel,
        source: "PREPARED",
        evidence: [{ runId, kind: "PREPARED", ref: ref("provider/prompt-1/prepared.json") }],
      },
    });
    expect(isHistoricalRunProvenance(current)).toBe(false);
    expect(isHistoricalRunProvenance(historical)).toBe(true);
    const currentView = retainedRunPresentation(current);
    expect(currentView.current).toBe(true);
    expect(currentView.model).toEqual(current.model);
    expect(currentView.originLabel).toBe("Project assignment");
    expect(currentView.statusLabel).toBe("Current v3 Project-effective provenance");
    expect(currentView.projectId).toBe("order");
    expect(currentView.repositoryRoot).toBe("/repo");
    // Current provenance identifies only the selected Run. The separate root
    // binding belongs to the retained provider evidence, not this projection.
    expect(currentView.rootRunId).toBeNull();
    expect(currentView.promptId).toBe("change-r1");
    expect(currentView.skillIds).toEqual(["research"]);
    const historicalView = retainedRunPresentation(historical);
    expect(historicalView.current).toBe(false);
    expect(historicalView.model).toEqual(prepared.admittedModel);
    expect(historicalView.originLabel).toBe("Historical · prepared");
    expect(historicalView.statusLabel).toBe("Historical r1 · stage · attempt 1 · proved");
    expect(historicalView.projectId).toBe("order");
    expect(historicalView.rootRunId).toBe(rootRunId);
    expect(historicalView.configurationSha256).toBeNull();
    expect(historicalView.skillIds).toEqual([]);
  });

  it("matches only known method components and labels skills by selection reason", () => {
    const key = { kind: "CHANGE", stage: "R1", role: "STAGE", qa: false } as const;
    const qaKey = { ...key, qa: true } as const;
    const otherKey = { ...key, stage: "R2" } as const;
    const model = { providerID: "simulation", id: "order-sim-model" };
    const otherModel = { providerID: "simulation", id: "other-model" };
    const beforeView = { assignmentModels: [{ ...key, model }, { ...qaKey, model: otherModel }] };
    const afterView = {
      assignmentModels: [{ ...key, model: otherModel }, { ...qaKey, model: otherModel }],
    };
    // Only exact assignment keys resolve to an explicit model; an unknown key
    // inherits the same default in both views and never becomes a change.
    expect(assignmentModelKeyOf(key)).toBe("CHANGE/R1/STAGE/ORDINARY");
    expect(assignmentModelKeyOf(qaKey)).toBe("CHANGE/R1/STAGE/QA");
    expect(modelRefLabel(null)).toBe("Not configured");
    expect(modelRefLabel(model)).toBe("simulation / order-sim-model");
    expect(modelOriginLabel("PROJECT_ASSIGNMENT")).toBe("Project assignment");
    expect(modelOriginLabel("PROJECT_DEFAULT")).toBe("Project default");
    expect(modelOriginLabel(null)).toBe("Unresolved");
    const changes = assignmentModelChanges(beforeView, afterView, null, [key, qaKey, otherKey]);
    expect(changes.map((change) => change.key)).toEqual([assignmentModelKeyOf(key)]);
    expect(changes[0]!.label).toBe("CHANGE · R1 · STAGE · ORDINARY");
    expect(changes[0]!.before).toEqual({ model, origin: "ASSIGNMENT" });
    expect(changes[0]!.after).toEqual({ model: otherModel, origin: "ASSIGNMENT" });
    expect(providerSubmissionLabel(null)).toBe("Unrecorded");
    expect(providerSubmissionLabel("UNCONFIRMED")).toBe("Unconfirmed");
    expect(providerSubmissionLabel("CONFIRMED")).toBe("Confirmed");
  });
});

it("EV-T07 exposes nested-only QA evidence through the shared event projection", () => {
  const ref = { relativePath: "qa/assessment.txt", sha256: hash, mediaType: "text/plain" };
  const event = RunEventSchema.parse({
    id: "event_" + uuidA, runId: "run_" + uuidB, sequence: 1, occurredAt: stamp,
    event: { tag: "REVIEW_PASSED", minimumChange: "MINIMUM_SUFFICIENT", minimumChangeSummary: null, evidence: [],
      qaAssessments: [{ findingId: "review_" + uuidC, verdict: "SATISFIED", rationale: "verified", evidence: [ref] }] },
  });
  expect(eventEvidence(event)).toEqual([ref]);
});
