import {
  candidateSubmissionEvents,
  linkedSubmission,
  terminalExecutionMembers,
} from "../../src/core/candidate-verification";
import type {
  AbsoluteDirectoryPath,
  Approval,
  ArtifactRef,
  CandidateReviewEvent,
  EvidencePath,
  ExecutionTask,
  InstallationReadiness,
  InstallationReadinessBlocker,
  ProjectProductiveReadinessBlocker,
  InstructionModelReadiness,
  ProjectId,
  Run,
  RunEvent,
  RunEventId,
  RunRole,
  Sha256,
  WorkItem,
  WorkItemSourceDiagnostic,
  WorkStage,
} from "../../src/core/contracts.ts";
import type { StageRunInteraction } from "../../src/core/stage-admission";
import {
  type CurrentAttentionTag,
  type ExecutionOwner,
  type ExecutionTaskStateTag,
  reachStateForStage,
} from "../../src/core/workflow-observation";
import type {
  InstallationSettingsSection,
  InstalledProjectStatus,
  ProjectConfigurationSection,
} from "./settings-queries.ts";

type StageCompletionEvent = Extract<RunEvent["event"], { readonly tag: "STAGE_COMPLETED" }>;
type ReadinessOutcome = Extract<StageCompletionEvent["completion"], { readonly stage: "R3" }>["outcome"];

export const sourceDiagnosticsForWorkItem = (
  item: Pick<WorkItem, "id" | "projectId" | "sourcePath">,
  diagnostics: readonly WorkItemSourceDiagnostic[],
): readonly WorkItemSourceDiagnostic[] =>
  diagnostics.filter(
    (diagnostic) =>
      (diagnostic.projectId === item.projectId &&
        (diagnostic.workItemId === item.id || diagnostic.path === item.sourcePath)) ||
      (diagnostic.code === "DUPLICATE_WORK_ITEM_ID" && diagnostic.workItemId === item.id),
  );

export const workOutcomeProductLabel = (outcome: WorkItem["outcome"]): string => {
  switch (outcome) {
    case null:
      return "Complete";
    case "DISPROVEN":
      return "Disproven";
    case "DUPLICATE":
      return "Duplicate";
    case "ALREADY_SATISFIED":
      return "Already satisfied";
    case "INVESTIGATION_COMPLETE":
      return "Investigation complete";
    case "AUDIT_COMPLETE":
      return "Audit complete";
    case "CANDIDATE_DONE":
      return "Verified candidate";
  }
};

export const readinessOutcomeLabel = (outcome: ReadinessOutcome): string => {
  switch (outcome) {
    case "READY_FOR_SIGNOFF":
      return "Ready for sign-off";
    case "RETURN_TO_RESEARCH":
      return "Return to Research";
    case "RETURN_TO_REQUIREMENTS":
      return "Return to Requirements";
    case "RETURN_TO_DESIGN":
      return "Return to Solution design";
    case "RETURN_TO_PLAN":
      return "Return to Implementation plan";
  }
};

export const stageCompletionProductLabel = (completion: StageCompletionEvent["completion"]): string => {
  switch (completion.stage) {
    case "R3":
      return readinessOutcomeLabel(completion.outcome);
    case "R2":
      return "Requirements accepted";
    case "DESIGN":
      return "Solution design accepted";
    case "PLAN":
      return "Implementation plan accepted";
    case "R1":
      switch (completion.outcome) {
        case "CONFIRMED":
          return "Research confirmed the work request";
        case "DISPROVEN":
          return "Research disproved the work request";
        case "DUPLICATE":
          return "Duplicate work identified";
        case "ALREADY_SATISFIED":
          return "Work already satisfied";
        case "INVESTIGATION_COMPLETE":
          return "Investigation complete";
        case "AUDIT_COMPLETE":
          return "Audit complete";
      }
  }
};

/** Exact selected-Project identity required before any Project recovery link is produced. */
export type ProjectRecoveryTarget = Readonly<{
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath;
}>;

export type ReadinessRecoveryDestination =
  | Readonly<{ owner: "INSTALLATION"; section: InstallationSettingsSection }>
  | Readonly<{
      owner: "PROJECT";
      section: ProjectConfigurationSection;
      project: ProjectRecoveryTarget;
    }>;

type ReadinessBlocker = InstallationReadinessBlocker | ProjectProductiveReadinessBlocker;

export const projectReadinessBlockers = (
  readiness: InstallationReadiness | undefined,
  target: ProjectRecoveryTarget | null,
): readonly ReadinessBlocker[] => {
  if (readiness === undefined || target === null) return [];
  const row = readiness.projects.find(
    (project) => project.projectId === target.projectId && project.repositoryRoot === target.repositoryRoot,
  );
  const local = row?.blockers ?? ["REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION" as const];
  return [...new Set([...readiness.blockers.filter((code) => code !== "MODEL_INVALID"), ...local])];
};

export const readinessRecoveryDestination = (
  blocker: ReadinessBlocker,
  project: ProjectRecoveryTarget | null = null,
): ReadinessRecoveryDestination => {
  switch (blocker) {
    case "REPOSITORY_REQUIRED":
    case "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION":
    case "REPOSITORY_GIT_IDENTITY_REQUIRED":
    case "ORDER_AUTHORITY_REQUIRED":
      return { owner: "INSTALLATION", section: "repositories" };
    case "OPENCODE_ACCOUNT_REQUIRED":
    case "OPENCODE_ACCOUNT_OBSERVATION_FAILED":
    case "OPENCODE_MODEL_OBSERVATION_FAILED":
      return { owner: "INSTALLATION", section: "opencode" };
    case "PROJECT_CONFIGURATION_REQUIRED":
    case "PROJECT_MODEL_REQUIRED":
    case "PROJECT_MODEL_UNAVAILABLE":
    case "MODEL_INVALID":
      // With no exact Project target this is an installation/provider concern,
      // never a global productive model editor.
      return project === null
        ? { owner: "INSTALLATION", section: "opencode" }
        : { owner: "PROJECT", section: "models", project };
    case "PROJECT_REFERENCE_ROOT_CONFIGURATION_REQUIRES_ATTENTION":
      return project === null
        ? { owner: "INSTALLATION", section: "repositories" }
        : { owner: "PROJECT", section: "references", project };
  }
};

/** Per-Project model readiness: a missing local selection recovers to that Project's Models. */
export const projectModelReadinessRecovery = (
  target: ProjectRecoveryTarget,
  readiness: InstructionModelReadiness,
): ReadinessRecoveryDestination | null =>
  readiness.assignments.some((assignment) => assignment.origin === "MISSING")
    ? { owner: "PROJECT", section: "models", project: target }
    : null;

/** READY / ATTENTION / disconnected recovery from the exact installed-project view. */
export const installedProjectReadinessRecovery = (
  status: InstalledProjectStatus,
  target: ProjectRecoveryTarget,
  readiness: InstructionModelReadiness | null,
): ReadinessRecoveryDestination | null => {
  if (status === "DISCONNECTED" || status === "ATTENTION") {
    return { owner: "INSTALLATION", section: "repositories" };
  }
  return readiness === null ? null : projectModelReadinessRecovery(target, readiness);
};

export const installationReadinessBlockerText = (blocker: ReadinessBlocker): string => {
  switch (blocker) {
    case "REPOSITORY_REQUIRED":
      return "Target repository required";
    case "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION":
      return "Repository configuration needs attention";
    case "ORDER_AUTHORITY_REQUIRED":
      return "Installed Order framework authority is unavailable; repair the installation";
    case "REPOSITORY_GIT_IDENTITY_REQUIRED":
      return "Repository-local Git identity requires attention";
    case "MODEL_INVALID":
      return "Model unavailable / invalid";
    case "PROJECT_CONFIGURATION_REQUIRED":
      return "Configure this Project at its registered repository root";
    case "PROJECT_MODEL_REQUIRED":
      return "Select a default model for this Project";
    case "PROJECT_MODEL_UNAVAILABLE":
      return "Select an available Project model";
    case "PROJECT_REFERENCE_ROOT_CONFIGURATION_REQUIRES_ATTENTION":
      return "Reference-root configuration needs attention";
    case "OPENCODE_ACCOUNT_REQUIRED":
      return "OpenCode account required";
    case "OPENCODE_ACCOUNT_OBSERVATION_FAILED":
      return "OpenCode account status could not be observed; retry or repair provider startup";
    case "OPENCODE_MODEL_OBSERVATION_FAILED":
      return "OpenCode model catalog could not be observed; retry or repair provider startup";
  }
};

// Local unsent input, owned by the selected WorkItem workspace.
export type ActivityDraft = Readonly<{
  workItemId: Run["workItemId"];
  stage: Run["stage"];
  runId: Run["id"];
  requestEventId: RunEventId | null;
  text: string;
  sending: boolean;
}>;
export type ActivityDraftUpdate = (update: (current: ActivityDraft | null) => ActivityDraft | null) => void;

export const activityDraftMatches = (draft: ActivityDraft, run: Run, requestEventId: RunEventId | null): boolean =>
  draft.workItemId === run.workItemId &&
  draft.stage === run.stage &&
  draft.runId === run.id &&
  draft.requestEventId === requestEventId;

export const activityDraftCanRebind = (
  draft: ActivityDraft,
  current: Run,
  runs: readonly Run[],
  events: readonly RunEvent[],
): boolean => {
  if (current.role !== "STAGE" || draft.workItemId !== current.workItemId || draft.stage !== current.stage)
    return false;
  if (
    draft.requestEventId !== null &&
    !events.some(
      (event) =>
        event.runId === draft.runId && event.id === draft.requestEventId && event.event.tag === "HUMAN_INPUT_REQUESTED",
    )
  )
    return false;
  let run = current;
  while (run.id !== draft.runId) {
    const starts = events.filter((event) => event.runId === run.id && event.event.tag === "STAGE_STARTED");
    const start = starts[0]?.event;
    if (
      starts.length !== 1 ||
      start?.tag !== "STAGE_STARTED" ||
      start.stage !== run.stage ||
      start.mode !== run.mode ||
      start.contextHash !== run.contextHash ||
      start.continuedFromRunId === undefined
    )
      return false;
    const predecessor = runs.find((candidate) => candidate.id === start.continuedFromRunId);
    if (
      predecessor === undefined ||
      predecessor.role !== "STAGE" ||
      predecessor.workItemId !== current.workItemId ||
      predecessor.stage !== current.stage ||
      predecessor.attempt >= run.attempt
    )
      return false;
    run = predecessor;
  }
  return true;
};

export type ProposalSelection = Readonly<{
  runId: Run["id"];
  eventId: RunEventId;
}>;

// Shared typed join for exact event-text inspection from the one chronology
// adapter to the existing Context/Evidence inspection owner. Pure identity,
// not a parallel event store.
export type RunEventDetailSelection = Readonly<{
  runId: Run["id"];
  eventId: RunEvent["id"];
}>;

export type EvidenceSelection =
  | Readonly<{
      kind: "ARTIFACT";
      artifactId: ArtifactRef["id"];
      label: string;
    }>
  | Readonly<{
      kind: "EVIDENCE";
      runId: Run["id"];
      relativePath: EvidencePath;
    }>;

export type WorkflowStepPresentation = Readonly<{
  stage: WorkItem["stage"];
  label: string;
  purpose: string;
}>;

export const workflowSteps: readonly WorkflowStepPresentation[] = [
  { stage: "IDEA", label: "Work request", purpose: "Define the work that needs attention" },
  { stage: "R1", label: "Research", purpose: "Establish what is actually true" },
  { stage: "R2", label: "Requirements", purpose: "Define the required outcome" },
  { stage: "DESIGN", label: "Solution design", purpose: "Decide the correct technical solution" },
  { stage: "PLAN", label: "Implementation plan", purpose: "Define exactly how the change will be made" },
  { stage: "R3", label: "Readiness review", purpose: "Review readiness and choose whether to advance" },
  { stage: "AWAITING_SIGNOFF", label: "Approval", purpose: "Review and authorize the exact package" },
  { stage: "EXECUTION", label: "Implementation", purpose: "Execute and verify the approved change" },
  {
    stage: "AWAITING_ACCEPTANCE",
    label: "QA / Verification",
    purpose: "Independent verification of the approved candidate",
  },
  { stage: "COMPLETE", label: "Complete", purpose: "Inspect the final outcome" },
];

export const workflowPresentation = (stage: WorkItem["stage"]): WorkflowStepPresentation => {
  const found = workflowSteps.find((step) => step.stage === stage);
  if (!found) throw new TypeError(`unknown WorkItem stage: ${stage}`);
  return found;
};

export type WorkflowStepState = "CURRENT" | "HISTORICAL" | "UNREACHED";

export type WorkflowMaterial =
  | Readonly<{ kind: "SOURCE_DOCUMENT" }>
  | Readonly<{ kind: "STAGE_RUN"; runId: Run["id"]; eventId?: RunEventId }>
  | Readonly<{ kind: "STAGE_DOCUMENT"; artifactId: ArtifactRef["id"] }>
  | Readonly<{ kind: "SUPPORTING_DOCUMENT"; artifactId: ArtifactRef["id"] }>
  | Readonly<{ kind: "PROPOSAL"; runId: Run["id"]; eventId: RunEventId }>
  | Readonly<{ kind: "READINESS_REVIEW" }>
  | Readonly<{
      kind: "APPROVAL_PACKAGE";
      approvalId?: Approval["id"];
      packageHash?: Sha256;
      artifactId?: ArtifactRef["id"];
      taskId?: string;
    }>
  | Readonly<{
      kind: "EXECUTION_TASK";
      approvalId?: Approval["id"];
      taskId: ExecutionTask["id"] | null;
      runId: Run["id"] | null;
    }>
  | Readonly<{ kind: "EVIDENCE"; selection: EvidenceSelection }>
  | Readonly<{ kind: "ACCEPTANCE_REVIEW"; approvalId?: Approval["id"]; roundId?: string; findingId?: string }>
  | Readonly<{ kind: "TERMINAL_RESULT" }>
  | Readonly<{ kind: "STEP_STATE" }>
  | Readonly<{ kind: "UNREACHED" }>;

// Review and explicit technical Context consume the same selected signed round.
export const acceptanceRoundEntries = (events: readonly CandidateReviewEvent[]) =>
  events.flatMap((entry) =>
    entry.event.tag === "OPENED" ||
    entry.event.tag === "REVIEW_COMPLETED" ||
    entry.event.tag === "QA_REVIEW_REQUESTED" ||
    entry.event.tag === "VERIFIED" ||
    entry.event.tag === "VERIFICATION_HELD" ||
    entry.event.tag === "VERIFICATION_RESUMED"
      ? [{ ...entry, event: entry.event }]
      : [],
  );

export const resolveAcceptanceSelection = (
  material: Extract<WorkflowMaterial, { kind: "ACCEPTANCE_REVIEW" }>,
  approvals: readonly Approval[],
  histories: readonly CandidateReviewEvent[],
  currentApproval: Approval | null,
  requireCurrent = false,
) => {
  const approval =
    material.approvalId === undefined
      ? requireCurrent
        ? currentApproval
        : currentApproval !== null && histories.some((entry) => entry.approvalId === currentApproval.id)
          ? currentApproval
          : (approvals.findLast((value) => histories.some((entry) => entry.approvalId === value.id)) ?? null)
      : (approvals.find((value) => value.id === material.approvalId) ?? null);
  const history = histories.filter((entry) => entry.approvalId === approval?.id);
  const roundHistory = acceptanceRoundEntries(history);
  const latest = roundHistory.at(-1);
  const round = material.roundId === undefined ? latest : roundHistory.find((entry) => entry.id === material.roundId);
  const nextRound = round === undefined ? undefined : roundHistory.find((entry) => entry.sequence > round.sequence);
  const visibleHistory =
    round === undefined
      ? []
      : nextRound === undefined
        ? history
        : history.filter((entry) => entry.sequence < nextRound.sequence);
  return { approval, history, round, latest, visibleHistory };
};

// Keep an explicitly inspected prospective package pinned until the operator
// deliberately selects another package. An unbound overview may bind once.
export const bindProspectiveApprovalSelection = (
  selection: Extract<WorkflowMaterial, { kind: "APPROVAL_PACKAGE" }>,
  currentPackageHash: Sha256 | null,
): Extract<WorkflowMaterial, { kind: "APPROVAL_PACKAGE" }> =>
  selection.approvalId !== undefined || selection.packageHash !== undefined || currentPackageHash === null
    ? selection
    : { kind: "APPROVAL_PACKAGE", packageHash: currentPackageHash };

export const prospectiveApprovalIsSuperseded = (
  selection: Extract<WorkflowMaterial, { kind: "APPROVAL_PACKAGE" }>,
  currentPackageHash: Sha256 | null,
): boolean =>
  selection.approvalId === undefined &&
  selection.packageHash !== undefined &&
  currentPackageHash !== null &&
  selection.packageHash !== currentPackageHash;

// Only the server's exact root-plus-dependency closure can establish package
// membership. The general artifact inventory cannot establish this relation.
export const exactReadinessPackageDocuments = (
  root: ArtifactRef,
  closure: readonly ArtifactRef[],
): readonly ArtifactRef[] | null => {
  if (
    root.role !== "R3" ||
    closure.some((artifact) => artifact.workItemId !== root.workItemId) ||
    new Set(closure.map((artifact) => artifact.id)).size !== closure.length ||
    !closure.some(
      (artifact) =>
        artifact.id === root.id &&
        artifact.role === "R3" &&
        artifact.repositoryPath === root.repositoryPath &&
        artifact.sha256 === root.sha256 &&
        artifact.authorityLayer === root.authorityLayer &&
        artifact.gitCommit === root.gitCommit,
    )
  )
    return null;
  return closure.filter(
    (artifact) =>
      artifact.role === "R1" || artifact.role === "R2" || artifact.role === "DESIGN" || artifact.role === "PLAN",
  );
};

// Exact identity, not a repository-path lookup. Document consumers report
// the ArtifactRef they actually opened; source identity remains separate.
export type ContextDocumentIdentity = Readonly<{
  path: string;
  sha256: ArtifactRef["sha256"] | null;
  artifactId: ArtifactRef["id"] | null;
}>;

export const selectedContextArtifactId = (
  material: WorkflowMaterial,
  _document: ContextDocumentIdentity | null,
): ArtifactRef["id"] | null => {
  if (material.kind === "STAGE_DOCUMENT" || material.kind === "SUPPORTING_DOCUMENT") return material.artifactId;
  if (material.kind === "APPROVAL_PACKAGE") return material.artifactId ?? null;
  return null;
};

export const resolveContextArtifact = (
  workItemId: WorkItem["id"],
  artifactId: ArtifactRef["id"] | null,
  artifacts: readonly ArtifactRef[],
): ArtifactRef | null =>
  artifactId === null
    ? null
    : (artifacts.find((artifact) => artifact.id === artifactId && artifact.workItemId === workItemId) ?? null);

export const materialPresentationStateLabel = (
  state: import("../../src/core/workflow-observation.ts").MaterialPresentationState,
): string => {
  switch (state.tag) {
    case "DRAFT":
      return "Draft";
    case "UPDATED_VALIDATION_REQUIRED":
      return "Updated — validation required";
    case "CURRENT":
      return "Current";
    case "STALE":
      return "Stale";
    case "HISTORICAL":
      return "Historical";
    case "SIGNED_LOCKED":
      return "Signed & locked";
  }
};

export const workflowMaterialLabel = (material: WorkflowMaterial): string => {
  switch (material.kind) {
    case "SOURCE_DOCUMENT":
      return "Work request";
    case "STAGE_RUN":
      return "Workflow attempt";
    case "STAGE_DOCUMENT":
      return "Governed document";
    case "SUPPORTING_DOCUMENT":
      return "Supporting document";
    case "PROPOSAL":
      return "Proposal review";
    case "READINESS_REVIEW":
      return "Readiness review";
    case "APPROVAL_PACKAGE":
      return "Approval package";
    case "EXECUTION_TASK":
      return "Implementation task";
    case "EVIDENCE":
      return "Evidence";
    case "ACCEPTANCE_REVIEW":
      return "Acceptance review";
    case "TERMINAL_RESULT":
      return "Final outcome";
    case "STEP_STATE":
      return "Workflow step";
    case "UNREACHED":
      return "Not yet reached";
  }
};

export const workflowMaterialRunId = (material: WorkflowMaterial): Run["id"] | null => {
  switch (material.kind) {
    case "STAGE_RUN":
    case "PROPOSAL":
      return material.runId;
    case "EXECUTION_TASK":
      return material.runId;
    case "EVIDENCE":
      return material.selection.kind === "EVIDENCE" ? material.selection.runId : null;
    default:
      return null;
  }
};

export const workflowMaterialIdentity = (material: WorkflowMaterial): string => {
  switch (material.kind) {
    case "SOURCE_DOCUMENT":
    case "READINESS_REVIEW":
    case "TERMINAL_RESULT":
    case "STEP_STATE":
    case "UNREACHED":
      return material.kind;
    case "ACCEPTANCE_REVIEW":
      return [
        material.kind,
        material.approvalId ?? "current",
        material.roundId ?? "latest",
        material.findingId ?? "",
      ].join(":");
    case "APPROVAL_PACKAGE":
      return [
        material.kind,
        material.approvalId ?? material.packageHash ?? "unresolved",
        material.artifactId ?? "",
        material.taskId ?? "",
      ].join(":");
    case "STAGE_RUN":
      return `${material.kind}:${material.runId}`;
    case "STAGE_DOCUMENT":
    case "SUPPORTING_DOCUMENT":
      return `${material.kind}:${material.artifactId}`;
    case "PROPOSAL":
      return `${material.kind}:${material.runId}:${material.eventId}`;
    case "EXECUTION_TASK":
      return (
        material.kind +
        ":" +
        (material.approvalId === undefined ? "" : `${material.approvalId}:`) +
        (material.taskId ?? "none") +
        ":" +
        (material.runId ?? "none")
      );
    case "EVIDENCE":
      return material.selection.kind === "ARTIFACT"
        ? `${material.kind}:ARTIFACT:${material.selection.artifactId}`
        : `${material.kind}:EVIDENCE:${material.selection.runId}:${material.selection.relativePath}`;
  }
};

export type WorkflowMaterialResolutionInput = Readonly<{
  workItem: Pick<WorkItem, "stage" | "status" | "outcome">;
  selectedStep: WorkItem["stage"];
  reachedStages: ReadonlySet<WorkStage>;
  runs: readonly Run[];
  artifacts: readonly ArtifactRef[];
  currentStageRunId: Run["id"] | null;
  currentStageRunActive?: boolean;
  currentAttention: CurrentAttentionTag;
  stageInteraction: StageRunInteraction | null;
  executionOwner: ExecutionOwner;
  pendingProposal?: ProposalSelection | null;
  approvalPackageAvailable?: boolean;
  tasks?: readonly ExecutionTask[];
  selectedTaskId?: ExecutionTask["id"] | null;
  selectedRunId?: Run["id"] | null;
  explicitSelection?: WorkflowMaterial | null;
  dirtyDocument?: boolean;
}>;

export const workflowStepState = (
  workItem: Pick<WorkItem, "stage">,
  reachedStages: ReadonlySet<WorkStage>,
  selectedStep: WorkItem["stage"],
): WorkflowStepState => {
  const reach = reachStateForStage(workItem, reachedStages, selectedStep);
  return reach === "CURRENT" ? "CURRENT" : reach === "REACHED_HISTORICAL" ? "HISTORICAL" : "UNREACHED";
};

const runOrder = (left: Run, right: Run): number =>
  left.attempt - right.attempt || left.startedAt.localeCompare(right.startedAt) || left.id.localeCompare(right.id);

const latestRun = (runs: readonly Run[], predicate: (run: Run) => boolean): Run | null =>
  [...runs].filter(predicate).sort(runOrder).at(-1) ?? null;

const stageArtifact = (artifacts: readonly ArtifactRef[], stage: WorkItem["stage"]): ArtifactRef | null => {
  if (stage !== "R1" && stage !== "R2" && stage !== "DESIGN" && stage !== "PLAN" && stage !== "R3") {
    return null;
  }
  return artifacts.find((artifact) => artifact.role === stage) ?? null;
};

const selectedMaterialIsAvailable = (input: WorkflowMaterialResolutionInput, selection: WorkflowMaterial): boolean => {
  const stepState = workflowStepState(input.workItem, input.reachedStages, input.selectedStep);
  if (stepState === "UNREACHED") {
    if (selection.kind === "UNREACHED") return true;
    if (selection.kind === "STAGE_DOCUMENT") {
      const artifact = input.artifacts.find((candidate) => candidate.id === selection.artifactId);
      return artifact !== undefined && artifact.role === input.selectedStep;
    }
    if (selection.kind === "READINESS_REVIEW") {
      return input.selectedStep === "R3" && input.artifacts.some((artifact) => artifact.role === "R3");
    }
    return false;
  }

  switch (selection.kind) {
    case "SOURCE_DOCUMENT":
      return (
        input.selectedStep === "IDEA" ||
        input.selectedStep === "R1" ||
        input.selectedStep === "R2" ||
        input.selectedStep === "DESIGN" ||
        input.selectedStep === "PLAN"
      );
    case "STAGE_RUN":
      return input.runs.some((run) => run.id === selection.runId && run.stage === input.selectedStep);
    case "STAGE_DOCUMENT": {
      const artifact = input.artifacts.find((candidate) => candidate.id === selection.artifactId);
      return artifact !== undefined && artifact.role === input.selectedStep;
    }
    case "SUPPORTING_DOCUMENT":
      return input.artifacts.some((artifact) => artifact.id === selection.artifactId);
    case "PROPOSAL":
      return input.runs.some((run) => run.id === selection.runId && run.stage === input.selectedStep);
    case "READINESS_REVIEW":
      return input.selectedStep === "R3";
    case "APPROVAL_PACKAGE":
      return input.selectedStep === "AWAITING_SIGNOFF";
    case "EXECUTION_TASK":
      return (
        input.selectedStep === "EXECUTION" &&
        executionTaskSelectionIsAvailable(input.tasks ?? [], input.runs, selection)
      );
    case "EVIDENCE":
      return true;
    case "ACCEPTANCE_REVIEW":
      return input.selectedStep === "AWAITING_ACCEPTANCE";
    case "TERMINAL_RESULT":
      return input.selectedStep === "COMPLETE" && input.workItem.stage === "COMPLETE";
    case "STEP_STATE":
      return true;
    case "UNREACHED":
      return false;
  }
};

const executionTaskSelectionIsAvailable = (
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
  selection: Extract<WorkflowMaterial, { kind: "EXECUTION_TASK" }>,
): boolean => {
  const task = tasks.find(
    (candidate) =>
      candidate.id === selection.taskId &&
      (selection.approvalId === undefined || candidate.approvalId === selection.approvalId),
  );
  if (task === undefined && tasks.length === 0) {
    return selection.approvalId !== undefined && selection.taskId !== null && selection.runId === null;
  }
  return (
    (selection.taskId === null && selection.approvalId !== undefined && selection.runId === null) ||
    (task !== undefined &&
      (selection.runId === null ||
        runs.some((run) => run.id === selection.runId && run.stage === "EXECUTION" && run.executionTaskId === task.id)))
  );
};

const _latestStageRun = (input: WorkflowMaterialResolutionInput): Run | null =>
  latestRun(input.runs, (run) => run.stage === input.selectedStep && run.role === "STAGE");

const currentStageRun = (input: WorkflowMaterialResolutionInput): Run | null => {
  // The current owner may only supply primary material while the current
  // workflow step is selected. Historical step inspection must resolve from
  // that step's own artifact/run, never from the WorkItem's later owner.
  if (input.selectedStep !== input.workItem.stage) return null;
  if (input.currentStageRunId === null) return null;
  const run = input.runs.find((candidate) => candidate.id === input.currentStageRunId);
  if (run === undefined || run.role !== "STAGE" || run.stage !== input.workItem.stage) {
    throw new TypeError("currentStageRunId must identify the current STAGE owner");
  }
  return run;
};

const selectedExecutionTask = (input: WorkflowMaterialResolutionInput): ExecutionTask | null => {
  const tasks = input.tasks ?? [];
  const selectedTaskId = input.selectedTaskId ?? null;
  if (selectedTaskId !== null) {
    const selected = tasks.find((task) => task.id === selectedTaskId);
    if (selected) return selected;
  }
  const executionOwner = input.executionOwner;
  if (executionOwner.tag !== "NONE") {
    const owned = tasks.find((task) => task.id === executionOwner.taskId);
    if (owned === undefined) {
      if (input.currentAttention === "CONVERGING") return tasks.at(0) ?? null;
      throw new TypeError("execution owner must identify a loaded ExecutionTask");
    }
    return owned;
  }
  return tasks.at(0) ?? null;
};

const selectedExecutionRun = (input: WorkflowMaterialResolutionInput, task: ExecutionTask): Run | null => {
  const selectedRunId = input.selectedRunId ?? null;
  if (selectedRunId !== null) {
    const selected = input.runs.find((run) => run.id === selectedRunId && run.executionTaskId === task.id);
    if (selected) return selected;
  }
  return latestRun(input.runs, (run) => run.executionTaskId === task.id);
};

export const resolveWorkflowMaterial = (input: WorkflowMaterialResolutionInput): WorkflowMaterial => {
  const stepState = workflowStepState(input.workItem, input.reachedStages, input.selectedStep);

  const explicit = input.explicitSelection ?? null;
  const explicitIsAvailable = explicit !== null && selectedMaterialIsAvailable(input, explicit);
  const _explicitIsDirtyDocument =
    input.dirtyDocument === true &&
    explicitIsAvailable &&
    (explicit?.kind === "SOURCE_DOCUMENT" ||
      explicit?.kind === "STAGE_DOCUMENT" ||
      explicit?.kind === "SUPPORTING_DOCUMENT");

  // An unavailable current artifact after Save or external drift must not
  // silently replace the document whose buffer owns the pending edit.
  if (
    input.dirtyDocument === true &&
    explicit?.kind === "STAGE_DOCUMENT" &&
    ["R1", "R2", "DESIGN", "PLAN"].includes(input.selectedStep) &&
    !explicitIsAvailable &&
    stepState !== "UNREACHED" &&
    stageArtifact(input.artifacts, input.selectedStep) === null
  )
    return explicit;

  if (input.selectedStep === "IDEA") {
    return explicitIsAvailable && explicit?.kind === "SOURCE_DOCUMENT" ? explicit : { kind: "SOURCE_DOCUMENT" };
  }

  if (
    input.selectedStep === "R1" ||
    input.selectedStep === "R2" ||
    input.selectedStep === "DESIGN" ||
    input.selectedStep === "PLAN"
  ) {
    const artifact = stageArtifact(input.artifacts, input.selectedStep);
    if (stepState === "UNREACHED") {
      return artifact ? { kind: "STAGE_DOCUMENT", artifactId: artifact.id } : { kind: "UNREACHED" };
    }
    if (stepState === "HISTORICAL") {
      if (explicitIsAvailable && explicit) return explicit;
      if (artifact) return { kind: "STAGE_DOCUMENT", artifactId: artifact.id };
      const historicalRun = latestRun(input.runs, (run) => run.stage === input.selectedStep && run.role === "STAGE");
      return historicalRun ? { kind: "STAGE_RUN", runId: historicalRun.id } : { kind: "STEP_STATE" };
    }

    if (explicitIsAvailable && explicit) return explicit;

    const ownerRun = currentStageRun(input);
    if (
      ownerRun !== null &&
      (input.currentAttention === "BLOCKER" ||
        input.currentAttention === "RECOVERY" ||
        input.stageInteraction?.tag === "REQUIRED_INPUT")
    ) {
      return { kind: "STAGE_RUN", runId: ownerRun.id };
    }

    const proposal = input.pendingProposal ?? null;
    if (proposal !== null && input.runs.some((run) => run.id === proposal.runId && run.stage === input.selectedStep)) {
      return {
        kind: "PROPOSAL",
        runId: proposal.runId,
        eventId: proposal.eventId,
      };
    }

    // A coherent, already observed proposal stays primary during unrelated
    // transport convergence. Mutation eligibility is independently fenced.
    if (
      ownerRun !== null &&
      ((input.currentAttention === "CONVERGING" && input.currentStageRunActive === true) ||
        (input.stageInteraction !== null && input.stageInteraction.tag !== "CLOSED"))
    ) {
      return { kind: "STAGE_RUN", runId: ownerRun.id };
    }
    if (artifact) return { kind: "STAGE_DOCUMENT", artifactId: artifact.id };
    return { kind: "STEP_STATE" };
  }

  if (input.selectedStep === "R3") {
    if (stepState === "UNREACHED") {
      return stageArtifact(input.artifacts, "R3") !== null ? { kind: "READINESS_REVIEW" } : { kind: "UNREACHED" };
    }
    if (explicitIsAvailable && explicit) return explicit;

    const ownerRun = currentStageRun(input);
    if (
      ownerRun !== null &&
      (input.currentAttention === "BLOCKER" ||
        input.currentAttention === "RECOVERY" ||
        input.stageInteraction?.tag === "REQUIRED_INPUT")
    ) {
      return { kind: "STAGE_RUN", runId: ownerRun.id };
    }
    const proposal = input.pendingProposal ?? null;
    if (proposal !== null && ownerRun?.id === proposal.runId) {
      return { kind: "PROPOSAL", runId: proposal.runId, eventId: proposal.eventId };
    }
    if (ownerRun !== null && input.stageInteraction !== null && input.stageInteraction.tag !== "CLOSED") {
      return { kind: "STAGE_RUN", runId: ownerRun.id };
    }
    return { kind: "READINESS_REVIEW" };
  }

  if (stepState === "UNREACHED") return { kind: "UNREACHED" };

  if (input.selectedStep === "AWAITING_SIGNOFF") {
    if (explicitIsAvailable && explicit?.kind === "APPROVAL_PACKAGE") return explicit;
    return { kind: "APPROVAL_PACKAGE" };
  }

  if (input.selectedStep === "AWAITING_ACCEPTANCE") {
    if (explicitIsAvailable && explicit !== null) return explicit;
    return { kind: "ACCEPTANCE_REVIEW" };
  }
  if (input.selectedStep === "EXECUTION") {
    if (
      explicitIsAvailable &&
      (explicit?.kind === "EVIDENCE" || (explicit?.kind === "EXECUTION_TASK" && explicit.approvalId !== undefined))
    ) {
      return explicit;
    }
    const task = selectedExecutionTask(input);
    if (!task) return { kind: "STEP_STATE" };
    const run = selectedExecutionRun(input, task);
    return {
      kind: "EXECUTION_TASK",
      taskId: task.id,
      runId: run?.id ?? null,
    };
  }

  if (explicitIsAvailable && explicit?.kind === "EVIDENCE") {
    return explicit;
  }
  return { kind: "TERMINAL_RESULT" };
};

export const executionTaskStateLabel = (tag: ExecutionTaskStateTag): string => {
  switch (tag) {
    case "ELIGIBLE_TODO":
      return "Ready to start";
    case "DEPENDENCY_WAITING":
      return "Waiting on dependencies";
    case "RUNNING_WITH_ACTIVE_RUN":
      return "Running · active attempt";
    case "RUNNING_BETWEEN_ROLES":
      return "Running · between roles";
    case "BLOCKED":
      return "Blocked";
    case "CANDIDATE_DONE":
      return "Candidate ready";
    case "ALREADY_SATISFIED":
      return "No change required";
  }
  const exhaustive: never = tag;
  return exhaustive;
};

export const executionTaskStateTone = (
  tag: ExecutionTaskStateTag,
): "neutral" | "info" | "success" | "warning" | "danger" => {
  switch (tag) {
    case "ELIGIBLE_TODO":
    case "RUNNING_WITH_ACTIVE_RUN":
      return "info";
    case "RUNNING_BETWEEN_ROLES":
      return "warning";
    case "BLOCKED":
      return "danger";
    case "CANDIDATE_DONE":
    case "ALREADY_SATISFIED":
      return "success";
    case "DEPENDENCY_WAITING":
      return "neutral";
  }
  const exhaustive: never = tag;
  return exhaustive;
};

export const runIsActive = (run: Pick<Run, "status">): boolean =>
  run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT";

export const runStatusLabel = (status: Run["status"]): string => {
  switch (status) {
    case "RUNNING":
      return "Running";
    case "WAITING_FOR_INPUT":
      return "Waiting for you";
    case "COMPLETED":
      return "Completed";
    case "BLOCKED":
      return "Blocked";
    case "FAILED":
      return "Failed";
    case "CANCELLED":
      return "Cancelled";
  }
  const exhaustive: never = status;
  return exhaustive;
};

export const runTerminalClassificationLabel = (classification: Run["terminalClassification"]): string => {
  switch (classification) {
    case "TEST_FAILURE":
      return "Required tests failed.";
    case "REVIEW_FAILURE":
      return "Independent review failed.";
    case "SPEC_INVALID":
      return "The approved specification is invalid.";
    case "APPROVAL_STALE":
      return "The approved authority is no longer current.";
    case "SCOPE_BREACH":
      return "Changes exceeded the approved scope.";
    case "GOVERNANCE_BREACH":
      return "A governing requirement was violated.";
    case "CHANGE_BLOAT":
      return "Review identified unnecessary changes.";
    case "ENVIRONMENT_BLOCKED":
      return "The execution environment is blocked.";
    case "PROVIDER_FAILURE":
      return "The agent provider failed.";
    case "PRECONDITION_FAILED":
      return "An execution prerequisite failed.";
    case "BLOCKED_FOR_REANALYSIS":
      return "The work requires upstream reanalysis.";
    case "COORDINATOR_INTERRUPTED":
      return "The implementation attempt was interrupted.";
    case "CANDIDATE_DONE":
    case "ALREADY_SATISFIED":
    case null:
      return "The approved task is blocked; no matching terminal failure reason is available.";
  }
};

export const runRoleLabel = (role: Run["role"]): string => {
  switch (role) {
    case "STAGE":
      return "Workflow agent";
    case "BUILDER":
      return "Implementation agent";
    case "REVIEWER":
      return "Independent review";
    case "REMEDIATOR":
      return "Remediation agent";
  }
};

export const runSummaryLabel = (run: Run): string => {
  const step = workflowPresentation(run.stage);
  return `${step.label} · ${runRoleLabel(run.role)} · Attempt ${run.attempt}`;
};

export const proposalDispositionFor = (
  events: readonly RunEvent[],
  proposalId: RunEventId,
): "ADOPTED" | "REJECTED" | null => {
  const found = events.find(
    (event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && event.event.proposalEventId === proposalId,
  );
  return found?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ? found.event.disposition : null;
};

export const pendingProposalForEvents = (events: readonly RunEvent[]): ProposalSelection | null => {
  const proposal = [...events]
    .sort((left, right) => right.sequence - left.sequence || right.id.localeCompare(left.id))
    .find(
      (event) => event.event.tag === "ARTIFACT_PROPOSAL_CREATED" && proposalDispositionFor(events, event.id) === null,
    );
  return proposal?.event.tag === "ARTIFACT_PROPOSAL_CREATED" ? { runId: proposal.runId, eventId: proposal.id } : null;
};

// Frozen presentation handoff identities (shared with the timeline owner).
// These are pure derived descriptors, not persisted workflow state.
export type SelectedRunObservation = Readonly<{
  runId: Run["id"];
  role: RunRole;
  stage: WorkItem["stage"];
  attempt: number;
  identity: string;
}>;

export const selectedRunObservation = (run: Run): SelectedRunObservation => ({
  runId: run.id,
  role: run.role,
  stage: run.stage,
  attempt: run.attempt,
  identity: [run.id, run.role, run.stage, run.attempt].join(":"),
});

// A completed failed same-key refresh is distinguished from an in-flight read
// and from cold absence by retained data plus a non-zero failure counter.
// Bookkeeping is derived from the exact query observations, never persisted.
export type RefreshObservation = Readonly<{
  readonly dataUpdatedAt: number;
  readonly failureCount: number;
}>;

export const retainedRefreshFailureCount = (...observations: readonly RefreshObservation[]): number =>
  observations.reduce(
    (maximum, observation) => (observation.dataUpdatedAt > 0 ? Math.max(maximum, observation.failureCount) : maximum),
    0,
  );

export const connectivityNoticeRequired = (failures: number): boolean => failures >= 3;

// Resolve evidence through the durable final candidate record, never by
// excluding unrelated historical execution events from final-outcome evidence.
export const verifiedCandidateProofEvents = (
  approval: Approval,
  tasks: readonly ExecutionTask[],
  runs: readonly Run[],
  events: readonly RunEvent[],
  history: readonly CandidateReviewEvent[],
): readonly RunEvent[] | null => {
  try {
    const members = terminalExecutionMembers(approval, tasks, runs, events, history);
    const result: RunEvent[] = [];
    for (const [, id] of members) {
      const member = events.find((value) => value.id === id);
      if (member?.event.tag === "TASK_ALREADY_SATISFIED") {
        result.push(member);
        continue;
      }
      if (member?.event.tag !== "CANDIDATE_RECORDED") return null;
      const ids = [member.event.candidateStateEventId, ...member.event.validationEventIds];
      for (const proofId of ids) {
        const matches = events.filter((value) => value.id === proofId);
        if (matches.length !== 1) return null;
        result.push(matches[0]!);
      }
    }
    return result.length === 0 ? null : result;
  } catch {
    return null;
  }
};

const lifecycleArtifactRoleOrder: Readonly<Record<ArtifactRef["role"], number>> = {
  PROJECT_MANIFEST: 0,
  R1: 1,
  R2: 2,
  DESIGN: 3,
  PLAN: 4,
  R3: 5,
  GOVERNANCE: 6,
  VERIFICATION_MATERIAL: 7,
};

export const lifecycleArtifactRoleRank = (role: ArtifactRef["role"]): number => lifecycleArtifactRoleOrder[role];

export const lifecycleArtifactLabel = (role: ArtifactRef["role"]): string => {
  switch (role) {
    case "PROJECT_MANIFEST":
      return "Project manifest";
    case "R1":
      return workflowPresentation("R1").label;
    case "R2":
      return workflowPresentation("R2").label;
    case "DESIGN":
      return workflowPresentation("DESIGN").label;
    case "PLAN":
      return workflowPresentation("PLAN").label;
    case "R3":
      return workflowPresentation("R3").label;
    case "GOVERNANCE":
      return "Governance";
    case "VERIFICATION_MATERIAL":
      return "Verification material";
  }
};

export const executionQaSubmissionEvents = (
  task: ExecutionTask,
  run: Run,
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
  reviewEvents: readonly CandidateReviewEvent[],
): readonly CandidateReviewEvent[] | null => {
  const history = reviewEvents.filter((entry) => entry.approvalId === task.approvalId);
  if (history.length === 0) return null;
  const submissionId = linkedSubmission(run, runs, runEvents, history);
  return submissionId === null ? null : candidateSubmissionEvents(task.approvalId, history, submissionId);
};
