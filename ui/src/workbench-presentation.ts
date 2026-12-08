import {
  InstructionBindingReferenceSchema,
  InstructionBindingSchema,
  ProviderPreparedRequestSchema,
  ProviderSubmissionSchema,
  type AgentActivityCategory,
  type Approval,
  type CandidateReviewEvent,
  canonicalEvidenceRefsAreRenderable,
  evidenceRefsInPayload,
  type EvidenceRef,
  type Sha256,
  type ArtifactRef,
  type EvidencePath,
  type ExecutionTask,
  type InstallationReadinessBlocker,
  type InstructionAssignment,
  type InstructionBinding,
  type InstructionBindingReference,
  type InstructionMethod,
  type InstructionModelReadiness,
  type OpenCodeModelRef,
  type ProviderPreparedRequest,
  type ProviderSubmission,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunRole,
  type WorkItem,
  type WorkItemSourceDiagnostic,
  type WorkStage,
} from "../../src/core/contracts.ts";
import {
  reachStateForStage,
  linkedSubmission,
  candidateSubmissionEvents,
  terminalExecutionMembers,
  type CurrentAttentionTag,
  type ExecutionOwner,
  type ExecutionTaskStateTag,
  type StageRunInteraction,
} from "../../src/core/lifecycle.ts";

type StageCompletionEvent = Extract<
  RunEvent["event"],
  { readonly tag: "STAGE_COMPLETED" }
>;
type ReadinessOutcome = Extract<
  StageCompletionEvent["completion"],
  { readonly stage: "R3" }
>["outcome"];

export const sourceDiagnosticsForWorkItem = (
  item: Pick<WorkItem, "id" | "projectId" | "sourcePath">,
  diagnostics: readonly WorkItemSourceDiagnostic[],
): readonly WorkItemSourceDiagnostic[] =>
  diagnostics.filter(diagnostic =>
    (diagnostic.projectId === item.projectId &&
      (diagnostic.workItemId === item.id || diagnostic.path === item.sourcePath)) ||
    (diagnostic.code === "DUPLICATE_WORK_ITEM_ID" && diagnostic.workItemId === item.id));

export const workOutcomeProductLabel = (
  outcome: WorkItem["outcome"],
): string => {
  switch (outcome) {
    case null: return "Complete";
    case "DISPROVEN": return "Disproven";
    case "DUPLICATE": return "Duplicate";
    case "ALREADY_SATISFIED": return "Already satisfied";
    case "INVESTIGATION_COMPLETE": return "Investigation complete";
    case "AUDIT_COMPLETE": return "Audit complete";
    case "CANDIDATE_DONE": return "Verified candidate";
  }
};

export const readinessOutcomeLabel = (
  outcome: ReadinessOutcome,
): string => {
  switch (outcome) {
    case "READY_FOR_SIGNOFF": return "Ready for sign-off";
    case "RETURN_TO_RESEARCH": return "Return to Research";
    case "RETURN_TO_REQUIREMENTS": return "Return to Requirements";
    case "RETURN_TO_DESIGN": return "Return to Solution design";
    case "RETURN_TO_PLAN": return "Return to Implementation plan";
  }
};

export const stageCompletionProductLabel = (
  completion: StageCompletionEvent["completion"],
): string => {
  switch (completion.stage) {
    case "R3": return readinessOutcomeLabel(completion.outcome);
    case "R2": return "Requirements accepted";
    case "DESIGN": return "Solution design accepted";
    case "PLAN": return "Implementation plan accepted";
    case "R1":
      switch (completion.outcome) {
        case "CONFIRMED": return "Research confirmed the work request";
        case "DISPROVEN": return "Research disproved the work request";
        case "DUPLICATE": return "Duplicate work identified";
        case "ALREADY_SATISFIED": return "Work already satisfied";
        case "INVESTIGATION_COMPLETE": return "Investigation complete";
        case "AUDIT_COMPLETE": return "Audit complete";
      }
  }
};

export type SettingsDestination = "repositories" | "opencode" | "model";

export const settingsDestinationForReadinessBlocker = (
  blocker: InstallationReadinessBlocker,
): SettingsDestination =>
  blocker === "OPENCODE_ACCOUNT_REQUIRED" || blocker === "OPENCODE_ACCOUNT_OBSERVATION_FAILED"
    ? "opencode"
    : blocker === "MODEL_INVALID" || blocker === "OPENCODE_MODEL_OBSERVATION_FAILED"
      ? "model"
      : "repositories";

export const installationReadinessBlockerText = (
  blocker: InstallationReadinessBlocker,
): string => {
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
    case "REFERENCE_ROOT_CONFIGURATION_REQUIRES_ATTENTION":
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

export const activityDraftMatches = (
  draft: ActivityDraft, run: Run, requestEventId: RunEventId | null,
): boolean => draft.workItemId === run.workItemId && draft.stage === run.stage &&
  draft.runId === run.id && draft.requestEventId === requestEventId;

export const activityDraftCanRebind = (
  draft: ActivityDraft, current: Run, runs: readonly Run[], events: readonly RunEvent[],
): boolean => {
  if (current.role !== "STAGE" || draft.workItemId !== current.workItemId ||
      draft.stage !== current.stage) return false;
  if (draft.requestEventId !== null && !events.some(event =>
    event.runId === draft.runId && event.id === draft.requestEventId &&
    event.event.tag === "HUMAN_INPUT_REQUESTED")) return false;
  let run = current;
  while (run.id !== draft.runId) {
    const starts = events.filter(event => event.runId === run.id && event.event.tag === "STAGE_STARTED");
    const start = starts[0]?.event;
    if (starts.length !== 1 || start?.tag !== "STAGE_STARTED" ||
        start.stage !== run.stage || start.mode !== run.mode || start.contextHash !== run.contextHash ||
        start.continuedFromRunId === undefined) return false;
    const predecessor = runs.find(candidate => candidate.id === start.continuedFromRunId);
    if (predecessor === undefined || predecessor.role !== "STAGE" ||
        predecessor.workItemId !== current.workItemId || predecessor.stage !== current.stage ||
        predecessor.attempt >= run.attempt) return false;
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
  { stage: "R3", label: "Readiness review", purpose: "Independently verify that the work is ready" },
  { stage: "AWAITING_SIGNOFF", label: "Approval", purpose: "Review and authorize the exact package" },
  { stage: "EXECUTION", label: "Implementation", purpose: "Execute and verify the approved change" },
  { stage: "AWAITING_ACCEPTANCE", label: "QA / Verification", purpose: "Independent verification of the approved candidate" },
  { stage: "COMPLETE", label: "Complete", purpose: "Inspect the final outcome" },
];

export const workflowPresentation = (
  stage: WorkItem["stage"],
): WorkflowStepPresentation => {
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
  | Readonly<{ kind: "APPROVAL_PACKAGE"; approvalId?: Approval["id"]; packageHash?: Sha256; artifactId?: ArtifactRef["id"]; taskId?: string }>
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
export const acceptanceRoundEntries = (events: readonly CandidateReviewEvent[]) => events.flatMap(entry =>
  entry.event.tag === "OPENED" || entry.event.tag === "REVIEW_COMPLETED" ||
  entry.event.tag === "QA_REVIEW_REQUESTED" || entry.event.tag === "VERIFIED" ||
  entry.event.tag === "VERIFICATION_HELD" || entry.event.tag === "VERIFICATION_RESUMED"
    ? [{...entry,event:entry.event}] : []);

export const resolveAcceptanceSelection = (
  material: Extract<WorkflowMaterial,{kind:"ACCEPTANCE_REVIEW"}>,
  approvals: readonly Approval[], histories: readonly CandidateReviewEvent[],
  currentApproval: Approval | null,
  requireCurrent = false,
) => {
  const approval = material.approvalId === undefined
    ? (requireCurrent ? currentApproval : currentApproval !== null && histories.some(entry=>entry.approvalId===currentApproval.id) ? currentApproval :
      approvals.findLast(value=>histories.some(entry=>entry.approvalId===value.id)) ?? null)
    : approvals.find(value=>value.id===material.approvalId) ?? null;
  const history=histories.filter(entry=>entry.approvalId===approval?.id);
  const roundHistory=acceptanceRoundEntries(history);
  const latest=roundHistory.at(-1);
  const round=material.roundId===undefined?latest:roundHistory.find(entry=>entry.id===material.roundId);
  const nextRound=round===undefined?undefined:roundHistory.find(entry=>entry.sequence>round.sequence);
  const visibleHistory=round===undefined?[]:nextRound===undefined?history:history.filter(entry=>entry.sequence<nextRound.sequence);
  return {approval,history,round,latest,visibleHistory};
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
  selection.approvalId === undefined && selection.packageHash !== undefined &&
  currentPackageHash !== null && selection.packageHash !== currentPackageHash;

// Only the server's exact root-plus-dependency closure can establish package
// membership. The general artifact inventory cannot establish this relation.
export const exactReadinessPackageDocuments = (
  root: ArtifactRef,
  closure: readonly ArtifactRef[],
): readonly ArtifactRef[] | null => {
  if (root.role !== "R3" ||
      closure.some(artifact => artifact.workItemId !== root.workItemId) ||
      new Set(closure.map(artifact => artifact.id)).size !== closure.length ||
      !closure.some(artifact => artifact.id === root.id && artifact.role === "R3" &&
        artifact.repositoryPath === root.repositoryPath && artifact.sha256 === root.sha256 &&
        artifact.authorityLayer === root.authorityLayer && artifact.gitCommit === root.gitCommit)) return null;
  return closure.filter(artifact =>
    artifact.role === "R1" || artifact.role === "R2" ||
    artifact.role === "DESIGN" || artifact.role === "PLAN");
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
): ArtifactRef | null => artifactId === null ? null :
  artifacts.find(artifact => artifact.id === artifactId && artifact.workItemId === workItemId) ?? null;

export const materialPresentationStateLabel = (
  state: import("../../src/core/lifecycle.ts").MaterialPresentationState,
): string => {
  switch (state.tag) {
    case "DRAFT": return "Draft";
    case "UPDATED_VALIDATION_REQUIRED": return "Updated — validation required";
    case "CURRENT": return "Current";
    case "STALE": return "Stale";
    case "HISTORICAL": return "Historical";
    case "SIGNED_LOCKED": return "Signed & locked";
  }
};

export const workflowMaterialLabel = (
  material: WorkflowMaterial,
): string => {
  switch (material.kind) {
    case "SOURCE_DOCUMENT": return "Work request";
    case "STAGE_RUN": return "Workflow attempt";
    case "STAGE_DOCUMENT": return "Governed document";
    case "SUPPORTING_DOCUMENT": return "Supporting document";
    case "PROPOSAL": return "Proposal review";
    case "READINESS_REVIEW": return "Readiness review";
    case "APPROVAL_PACKAGE": return "Approval package";
    case "EXECUTION_TASK": return "Implementation task";
    case "EVIDENCE": return "Evidence";
    case "ACCEPTANCE_REVIEW": return "Acceptance review";
    case "TERMINAL_RESULT": return "Final outcome";
    case "STEP_STATE": return "Workflow step";
    case "UNREACHED": return "Not yet reached";
  }
};

export const workflowMaterialRunId = (
  material: WorkflowMaterial,
): Run["id"] | null => {
  switch (material.kind) {
    case "STAGE_RUN":
    case "PROPOSAL":
      return material.runId;
    case "EXECUTION_TASK":
      return material.runId;
    case "EVIDENCE":
      return material.selection.kind === "EVIDENCE"
        ? material.selection.runId
        : null;
    default:
      return null;
  }
};

export const workflowMaterialIdentity = (
  material: WorkflowMaterial,
): string => {
  switch (material.kind) {
    case "SOURCE_DOCUMENT":
    case "READINESS_REVIEW":
    case "TERMINAL_RESULT":
    case "STEP_STATE":
    case "UNREACHED":
      return material.kind;
    case "ACCEPTANCE_REVIEW":
      return [material.kind, material.approvalId ?? "current", material.roundId ?? "latest", material.findingId ?? ""].join(":");
    case "APPROVAL_PACKAGE":
      return [material.kind,material.approvalId??material.packageHash??"unresolved",material.artifactId??"",material.taskId??""].join(":");
    case "STAGE_RUN":
      return material.kind + ":" + material.runId;
    case "STAGE_DOCUMENT":
    case "SUPPORTING_DOCUMENT":
      return material.kind + ":" + material.artifactId;
    case "PROPOSAL":
      return material.kind + ":" + material.runId + ":" + material.eventId;
    case "EXECUTION_TASK":
      return material.kind + ":" + (material.approvalId === undefined ? "" : material.approvalId + ":") + (material.taskId ?? "none") + ":" + (material.runId ?? "none");
    case "EVIDENCE":
      return material.selection.kind === "ARTIFACT"
        ? material.kind + ":ARTIFACT:" + material.selection.artifactId
        : material.kind + ":EVIDENCE:" + material.selection.runId + ":" +
          material.selection.relativePath;
  }
};

// D05.3a/D05.4a binding and turn evidence is linked only by Order-owned
// PROVIDER_DIAGNOSTICS_RECORDED events. The browser inspects exactly those
// references; it never guesses an evidence path or reads an unlinked file.
export const instructionBindingPath = "instructions/binding.json";
export const instructionBindingReferencePath = "instructions/binding-reference.json";

const providerTurnEvidencePath =
  /^provider\/([^/]+)\/(prepared|submitted|submission-unconfirmed)\.json$/;
const providerRequestEvidencePath = /^provider\/([^/]+)\/request\.txt$/;
const nativeObservationEvidencePath = /(^|\/)native[^/]*\.json$/;

export type RunInstructionEvidence = Readonly<{
  binding: EvidenceRef | null;
  bindingReference: EvidenceRef | null;
  prepared: readonly EvidenceRef[];
  submitted: readonly EvidenceRef[];
  unconfirmed: readonly EvidenceRef[];
  requests: readonly EvidenceRef[];
  native: readonly EvidenceRef[];
}>;

export const runInstructionEvidence = (
  events: readonly RunEvent[],
): RunInstructionEvidence => {
  const byPath = new Map<EvidencePath, EvidenceRef>();
  for (const event of events) {
    if (event.event.tag !== "PROVIDER_DIAGNOSTICS_RECORDED") continue;
    for (const ref of event.event.evidence) {
      if (!byPath.has(ref.relativePath)) byPath.set(ref.relativePath, ref);
    }
  }
  const refs = [...byPath.values()];
  const turnRefs = (suffix: string): readonly EvidenceRef[] => refs.filter(ref =>
    providerTurnEvidencePath.test(ref.relativePath) && ref.relativePath.endsWith("/" + suffix));
  return {
    binding: refs.find(ref => ref.relativePath === instructionBindingPath) ?? null,
    bindingReference: refs.find(ref => ref.relativePath === instructionBindingReferencePath) ?? null,
    prepared: turnRefs("prepared.json"),
    submitted: turnRefs("submitted.json"),
    unconfirmed: turnRefs("submission-unconfirmed.json"),
    requests: refs.filter(ref => providerRequestEvidencePath.test(ref.relativePath)),
    native: refs.filter(ref => nativeObservationEvidencePath.test(ref.relativePath)),
  };
};

export const instructionPromptId = (path: EvidencePath): string | null =>
  providerTurnEvidencePath.exec(path)?.[1] ??
  providerRequestEvidencePath.exec(path)?.[1] ?? null;

export const instructionPromptIds = (
  evidence: RunInstructionEvidence,
): readonly string[] => [...new Set(
  [...evidence.prepared, ...evidence.submitted, ...evidence.unconfirmed, ...evidence.requests]
    .map(ref => instructionPromptId(ref.relativePath))
    .filter((id): id is string => id !== null),
)];

const parseEvidenceJson = <T>(
  bytes: Uint8Array,
  schema: { parse(value: unknown): T },
): T | null => {
  try {
    return schema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch {
    return null;
  }
};

export const parseInstructionBindingEvidence = (bytes: Uint8Array): InstructionBinding | null =>
  parseEvidenceJson(bytes, InstructionBindingSchema);

export const parseInstructionBindingReferenceEvidence = (bytes: Uint8Array): InstructionBindingReference | null =>
  parseEvidenceJson(bytes, InstructionBindingReferenceSchema);

export const parsePreparedRequestEvidence = (bytes: Uint8Array): ProviderPreparedRequest | null =>
  parseEvidenceJson(bytes, ProviderPreparedRequestSchema);

export const parseProviderSubmissionEvidence = (bytes: Uint8Array): ProviderSubmission | null =>
  parseEvidenceJson(bytes, ProviderSubmissionSchema);

export const validInstructionBindingReference = (
  reference: InstructionBindingReference,
  run: Pick<Run, "id" | "workItemId" | "executionTaskId">,
): boolean =>
  reference.runId === run.id &&
  reference.rootRunId !== run.id &&
  reference.workItemId === run.workItemId &&
  reference.executionTaskId === run.executionTaskId;

export const validInstructionBindingRoot = (
  binding: InstructionBinding,
  run: Pick<Run, "id" | "workItemId" | "executionTaskId" | "baselineCommit">,
): boolean =>
  binding.runId === run.id &&
  binding.workItemId === run.workItemId &&
  binding.executionTaskId === run.executionTaskId &&
  binding.baselineCommit === run.baselineCommit;

export type BoundInstructionMethodKey = Readonly<{
  kind: string | null;
  stage: string | null;
  role: RunRole | null;
  qa: boolean | null;
}>;

// A null component is genuinely unknown in an observed binding, so it is not
// asserted rather than being guessed from a newer default configuration.
export const boundInstructionMethods = (
  methods: readonly InstructionMethod[],
  key: BoundInstructionMethodKey,
): readonly InstructionMethod[] => methods.filter(method =>
  (key.kind === null || method.kind === key.kind) &&
  (key.stage === null || method.stage === key.stage) &&
  (key.role === null || method.role === key.role) &&
  (key.qa === null || method.qa === key.qa));

export const boundMethodKeyLabel = (method: InstructionMethod): string =>
  `${method.kind} · ${method.stage} · ${method.role} · ${method.qa ? "QA" : "Ordinary"}`;

export const boundSkillSelectionLabel = (
  skill: InstructionMethod["skills"][number],
): string => skill.selection === "REQUIRED" ? "Required" :
  `Conditional · ${skill.matches.map(match => match.projectId + "/" + match.concernId).join(", ") || "no recorded matches"}`;

export const providerSubmissionLabel = (
  status: ProviderSubmission["status"] | null,
): string => status === "CONFIRMED" ? "Confirmed" :
  status === "UNCONFIRMED" ? "Unconfirmed" : "Unrecorded";

// D06.1/D06.4 — bounded per-assignment model reference. These are structural
// views of the frozen configuration/evidence interface; no new query, endpoint
// or schema is introduced here. An absent entry means inherit the centralized
// `OrderConfig.model`; no default document is invented for shipped bytes.
export type AssignmentModelKey = Readonly<Pick<InstructionAssignment, "kind" | "stage" | "role" | "qa">>;
export type AssignmentModelEntry = Readonly<AssignmentModelKey & { readonly model: OpenCodeModelRef }>;
export type ModelSelectionView = Readonly<{
  readonly assignmentModels: readonly AssignmentModelEntry[];
}>;
export type EffectiveModelSelection = Readonly<{
  readonly model: OpenCodeModelRef | null;
  readonly origin: "INHERITED" | "ASSIGNMENT" | "LEGACY_PROVEN" | "LEGACY_DEFAULT" | null;
}>;

export const assignmentModelKeyOf = (key: AssignmentModelKey): string =>
  `${key.kind}/${key.stage}/${key.role}/${key.qa ? "QA" : "ORDINARY"}`;

const sameAssignmentModelKey = (left: AssignmentModelKey, right: AssignmentModelKey): boolean =>
  left.kind === right.kind && left.stage === right.stage &&
  left.role === right.role && left.qa === right.qa;

const sameModelRef = (left: OpenCodeModelRef | null, right: OpenCodeModelRef | null): boolean =>
  left === null || right === null ? left === right :
  left.providerID === right.providerID && left.id === right.id;

export const modelRefKey = (model: OpenCodeModelRef): string =>
  JSON.stringify([model.providerID, model.id]);

export const modelRefLabel = (model: OpenCodeModelRef | null): string =>
  model === null ? "Not configured" : `${model.providerID} / ${model.id}`;

export const modelOriginLabel = (origin: EffectiveModelSelection["origin"]): string =>
  origin === "ASSIGNMENT" ? "Explicit assignment" :
  origin === "INHERITED" ? "Inherited · centralized default" :
  origin === "LEGACY_PROVEN" ? "Legacy · proven prior model" :
  origin === "LEGACY_DEFAULT" ? "Legacy · new role default" :
  "Unresolved";

const assignmentModelEntryFor = (
  view: ModelSelectionView | null | undefined,
  key: AssignmentModelKey,
): AssignmentModelEntry | null =>
  (view?.assignmentModels ?? []).find((entry) => sameAssignmentModelKey(entry, key)) ?? null;

export const resolveAssignmentModel = (
  view: ModelSelectionView | null | undefined,
  defaultModel: OpenCodeModelRef | null,
  key: AssignmentModelKey,
): EffectiveModelSelection => {
  const entry = assignmentModelEntryFor(view, key);
  if (entry !== null) return { model: entry.model, origin: "ASSIGNMENT" };
  return { model: defaultModel, origin: defaultModel === null ? null : "INHERITED" };
};

export type AssignmentModelChange = Readonly<{
  key: string;
  label: string;
  before: EffectiveModelSelection;
  after: EffectiveModelSelection;
}>;

const assignmentModelKeyLabel = (key: AssignmentModelKey): string =>
  `${key.kind} · ${key.stage} · ${key.role} · ${key.qa ? "QA" : "Ordinary"}`;

// Read-only projection: which assignment keys would resolve to a different
// effective reference under the pending draft. Admitted chains are never
// re-resolved; only future admissions of the listed keys use the new value.
export const assignmentModelChanges = (
  beforeView: ModelSelectionView | null | undefined,
  afterView: ModelSelectionView | null | undefined,
  defaultModel: OpenCodeModelRef | null,
  assignments: readonly AssignmentModelKey[],
): readonly AssignmentModelChange[] => assignments
  .map((assignment) => {
    const before = resolveAssignmentModel(beforeView, defaultModel, assignment);
    const after = resolveAssignmentModel(afterView, defaultModel, assignment);
    return sameModelRef(before.model, after.model)
      ? null
      : {
          key: assignmentModelKeyOf(assignment),
          label: assignmentModelKeyLabel(assignment),
          before,
          after,
        };
  })
  .filter((change): change is AssignmentModelChange => change !== null);

// Retained facts are authoritative for the admitted chain. Only compare its
// exact assignment key to the proposed selection for a future admission.
export const affectedRetainedModelChains = (
  chains: InstructionModelReadiness["retainedChains"],
  assignment: AssignmentModelKey,
  pending?: EffectiveModelSelection,
): InstructionModelReadiness["retainedChains"] => chains.filter(chain =>
  sameAssignmentModelKey(chain, assignment) &&
  (pending === undefined
    ? chain.wouldUseEditedValue
    : chain.selectedModel !== null && pending.model !== null &&
      (!sameModelRef(chain.selectedModel, pending.model) || chain.origin !== pending.origin)),
);

// Read only the canonical versioned evidence. Historical unbound records
// carry no selection claim; alternative keys do not establish evidence.
export const readBindingModelSelections = (
  bytes: Uint8Array,
): readonly EffectiveModelSelection[] =>
  parseInstructionBindingEvidence(bytes)?.methods.map(method => ({
    model: method.model ?? null,
    origin: method.modelOrigin ?? null,
  })) ?? [];

export const readTurnModelSelection = (bytes: Uint8Array): EffectiveModelSelection | null => {
  const prepared = parsePreparedRequestEvidence(bytes);
  if (prepared === null) return null;
  if (prepared.version === 2) {
    return {
      model: prepared.admittedModel,
      origin: prepared.modelOrigin ?? null,
    };
  }
  return prepared.model === undefined || prepared.modelOrigin === undefined
    ? null : { model: prepared.model, origin: prepared.modelOrigin };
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
  return reach === "CURRENT"
    ? "CURRENT"
    : reach === "REACHED_HISTORICAL"
      ? "HISTORICAL"
      : "UNREACHED";
};

const runOrder = (left: Run, right: Run): number =>
  left.attempt - right.attempt ||
  left.startedAt.localeCompare(right.startedAt) ||
  left.id.localeCompare(right.id);

const latestRun = (
  runs: readonly Run[],
  predicate: (run: Run) => boolean,
): Run | null =>
  [...runs].filter(predicate).sort(runOrder).at(-1) ?? null;

const stageArtifact = (
  artifacts: readonly ArtifactRef[],
  stage: WorkItem["stage"],
): ArtifactRef | null => {
  if (
    stage !== "R1" &&
    stage !== "R2" &&
    stage !== "DESIGN" &&
    stage !== "PLAN" &&
    stage !== "R3"
  ) {
    return null;
  }
  return artifacts.find((artifact) => artifact.role === stage) ?? null;
};

const selectedMaterialIsAvailable = (
  input: WorkflowMaterialResolutionInput,
  selection: WorkflowMaterial,
): boolean => {
  const stepState = workflowStepState(input.workItem, input.reachedStages, input.selectedStep);
  if (stepState === "UNREACHED") {
    if (selection.kind === "UNREACHED") return true;
    if (selection.kind === "STAGE_DOCUMENT") {
      const artifact = input.artifacts.find(
        (candidate) => candidate.id === selection.artifactId,
      );
      return artifact !== undefined && artifact.role === input.selectedStep;
    }
    if (selection.kind === "READINESS_REVIEW") {
      return input.selectedStep === "R3" &&
        input.artifacts.some((artifact) => artifact.role === "R3");
    }
    return false;
  }

  switch (selection.kind) {
    case "SOURCE_DOCUMENT":
      return input.selectedStep === "IDEA" ||
        input.selectedStep === "R1" ||
        input.selectedStep === "R2" ||
        input.selectedStep === "DESIGN" ||
        input.selectedStep === "PLAN";
    case "STAGE_RUN":
      return input.runs.some(
        (run) => run.id === selection.runId && run.stage === input.selectedStep,
      );
    case "STAGE_DOCUMENT": {
      const artifact = input.artifacts.find(
        (candidate) => candidate.id === selection.artifactId,
      );
      return artifact !== undefined && artifact.role === input.selectedStep;
    }
    case "SUPPORTING_DOCUMENT":
      return input.artifacts.some(
        (artifact) => artifact.id === selection.artifactId,
      );
    case "PROPOSAL":
      return input.runs.some(
        (run) => run.id === selection.runId && run.stage === input.selectedStep,
      );
    case "READINESS_REVIEW":
      return input.selectedStep === "R3";
    case "APPROVAL_PACKAGE":
      return input.selectedStep === "AWAITING_SIGNOFF";
    case "EXECUTION_TASK":
      return input.selectedStep === "EXECUTION" &&
        executionTaskSelectionIsAvailable(input.tasks ?? [], input.runs, selection);
    case "EVIDENCE":
      return true;
    case "ACCEPTANCE_REVIEW": return input.selectedStep === "AWAITING_ACCEPTANCE";
    case "TERMINAL_RESULT":
      return input.selectedStep === "COMPLETE" &&
        input.workItem.stage === "COMPLETE";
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
  const task = tasks.find((candidate) =>
    candidate.id === selection.taskId &&
    (selection.approvalId === undefined || candidate.approvalId === selection.approvalId));
  if (task === undefined && tasks.length === 0) {
    return selection.approvalId !== undefined &&
      selection.taskId !== null &&
      selection.runId === null;
  }
  return (selection.taskId === null &&
    selection.approvalId !== undefined &&
    selection.runId === null) ||
    (task !== undefined &&
      (selection.runId === null || runs.some((run) =>
        run.id === selection.runId &&
        run.stage === "EXECUTION" &&
        run.executionTaskId === task.id)));
};

const latestStageRun = (
  input: WorkflowMaterialResolutionInput,
): Run | null =>
  latestRun(
    input.runs,
    (run) => run.stage === input.selectedStep && run.role === "STAGE",
  );

const currentStageRun = (
  input: WorkflowMaterialResolutionInput,
): Run | null => {
  // The current owner may only supply primary material while the current
  // workflow step is selected. Historical step inspection must resolve from
  // that step's own artifact/run, never from the WorkItem's later owner.
  if (input.selectedStep !== input.workItem.stage) return null;
  if (input.currentStageRunId === null) return null;
  const run = input.runs.find((candidate) => candidate.id === input.currentStageRunId);
  if (
    run === undefined ||
    run.role !== "STAGE" ||
    run.stage !== input.workItem.stage
  ) {
    throw new TypeError("currentStageRunId must identify the current STAGE owner");
  }
  return run;
};

const selectedExecutionTask = (
  input: WorkflowMaterialResolutionInput,
): ExecutionTask | null => {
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

const selectedExecutionRun = (
  input: WorkflowMaterialResolutionInput,
  task: ExecutionTask,
): Run | null => {
  const selectedRunId = input.selectedRunId ?? null;
  if (selectedRunId !== null) {
    const selected = input.runs.find(
      (run) =>
        run.id === selectedRunId &&
        run.executionTaskId === task.id,
    );
    if (selected) return selected;
  }
  return latestRun(
    input.runs,
    (run) => run.executionTaskId === task.id,
  );
};

export const resolveWorkflowMaterial = (
  input: WorkflowMaterialResolutionInput,
): WorkflowMaterial => {
  const stepState = workflowStepState(input.workItem, input.reachedStages, input.selectedStep);

  const explicit = input.explicitSelection ?? null;
  const explicitIsAvailable =
    explicit !== null && selectedMaterialIsAvailable(input, explicit);
  const explicitIsDirtyDocument =
    input.dirtyDocument === true &&
    explicitIsAvailable &&
    (
      explicit?.kind === "SOURCE_DOCUMENT" ||
      explicit?.kind === "STAGE_DOCUMENT" ||
      explicit?.kind === "SUPPORTING_DOCUMENT"
    );

  // An unavailable current artifact after Save or external drift must not
  // silently replace the document whose buffer owns the pending edit.
  if (input.dirtyDocument === true && explicit?.kind === "STAGE_DOCUMENT" &&
      ["R1", "R2", "DESIGN", "PLAN"].includes(input.selectedStep) &&
      !explicitIsAvailable && stepState !== "UNREACHED" &&
      stageArtifact(input.artifacts, input.selectedStep) === null) return explicit;

  if (input.selectedStep === "IDEA") {
    return explicitIsAvailable && explicit?.kind === "SOURCE_DOCUMENT"
      ? explicit
      : { kind: "SOURCE_DOCUMENT" };
  }

  if (
    input.selectedStep === "R1" ||
    input.selectedStep === "R2" ||
    input.selectedStep === "DESIGN" ||
    input.selectedStep === "PLAN"
  ) {
    const artifact = stageArtifact(input.artifacts, input.selectedStep);
    if (stepState === "UNREACHED") {
      return artifact
        ? { kind: "STAGE_DOCUMENT", artifactId: artifact.id }
        : { kind: "UNREACHED" };
    }
    if (stepState === "HISTORICAL") {
      if (explicitIsAvailable && explicit) return explicit;
      if (artifact) return { kind: "STAGE_DOCUMENT", artifactId: artifact.id };
      const historicalRun = latestRun(
        input.runs,
        (run) => run.stage === input.selectedStep && run.role === "STAGE",
      );
      return historicalRun
        ? { kind: "STAGE_RUN", runId: historicalRun.id }
        : { kind: "STEP_STATE" };
    }

    if (explicitIsAvailable && explicit) return explicit;

    const ownerRun = currentStageRun(input);
    if (
      ownerRun !== null &&
      (
        input.currentAttention === "BLOCKER" ||
        input.currentAttention === "RECOVERY" ||
        input.stageInteraction?.tag === "REQUIRED_INPUT"
      )
    ) {
      return { kind: "STAGE_RUN", runId: ownerRun.id };
    }

    const proposal = input.pendingProposal ?? null;
    if (
      proposal !== null &&
      input.runs.some(
        (run) => run.id === proposal.runId && run.stage === input.selectedStep,
      )
    ) {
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
      (
        (input.currentAttention === "CONVERGING" && input.currentStageRunActive === true) ||
        (input.stageInteraction !== null && input.stageInteraction.tag !== "CLOSED")
      )
    ) {
      return { kind: "STAGE_RUN", runId: ownerRun.id };
    }
    if (artifact) return { kind: "STAGE_DOCUMENT", artifactId: artifact.id };
    return { kind: "STEP_STATE" };
  }

  if (input.selectedStep === "R3") {
    if (stepState === "UNREACHED") {
      return stageArtifact(input.artifacts, "R3") !== null
        ? { kind: "READINESS_REVIEW" }
        : { kind: "UNREACHED" };
    }
    if (explicitIsAvailable && explicit) return explicit;

    const ownerRun = currentStageRun(input);
    if (
      ownerRun !== null &&
      (
        input.currentAttention === "BLOCKER" ||
        input.currentAttention === "RECOVERY" ||
        input.stageInteraction?.tag === "REQUIRED_INPUT"
      )
    ) {
      return { kind: "STAGE_RUN", runId: ownerRun.id };
    }
    const proposal = input.pendingProposal ?? null;
    if (proposal !== null && ownerRun?.id === proposal.runId) {
      return { kind: "PROPOSAL", runId: proposal.runId, eventId: proposal.eventId };
    }
    if (
      ownerRun !== null &&
      input.stageInteraction !== null &&
      input.stageInteraction.tag !== "CLOSED"
    ) {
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
    case "ELIGIBLE_TODO": return "Ready to start";
    case "DEPENDENCY_WAITING": return "Waiting on dependencies";
    case "RUNNING_WITH_ACTIVE_RUN": return "Running · active attempt";
    case "RUNNING_BETWEEN_ROLES": return "Running · between roles";
    case "BLOCKED": return "Blocked";
    case "CANDIDATE_DONE": return "Candidate ready";
    case "ALREADY_SATISFIED": return "No change required";
  }
  const exhaustive: never = tag;
  return exhaustive;
};

export const executionTaskStateTone = (
  tag: ExecutionTaskStateTag,
): "neutral" | "info" | "success" | "warning" | "danger" => {
  switch (tag) {
    case "ELIGIBLE_TODO":
    case "RUNNING_WITH_ACTIVE_RUN": return "info";
    case "RUNNING_BETWEEN_ROLES": return "warning";
    case "BLOCKED": return "danger";
    case "CANDIDATE_DONE":
    case "ALREADY_SATISFIED": return "success";
    case "DEPENDENCY_WAITING": return "neutral";
  }
  const exhaustive: never = tag;
  return exhaustive;
};

export const runIsActive = (
  run: Pick<Run, "status">,
): boolean =>
  run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT";

export const runNeedsAttention = (
  run: Pick<Run, "status">,
): boolean =>
  run.status === "BLOCKED" || run.status === "FAILED";

export const runStatusLabel = (status: Run["status"]): string => {
  switch (status) {
    case "RUNNING": return "Running";
    case "WAITING_FOR_INPUT": return "Waiting for you";
    case "COMPLETED": return "Completed";
    case "BLOCKED": return "Blocked";
    case "FAILED": return "Failed";
    case "CANCELLED": return "Cancelled";
  }
  const exhaustive: never = status;
  return exhaustive;
};

export const runTerminalClassificationLabel = (
  classification: Run["terminalClassification"],
): string => {
  switch (classification) {
    case "TEST_FAILURE": return "Required tests failed.";
    case "REVIEW_FAILURE": return "Independent review failed.";
    case "SPEC_INVALID": return "The approved specification is invalid.";
    case "APPROVAL_STALE": return "The approved authority is no longer current.";
    case "SCOPE_BREACH": return "Changes exceeded the approved scope.";
    case "GOVERNANCE_BREACH": return "A governing requirement was violated.";
    case "CHANGE_BLOAT": return "Review identified unnecessary changes.";
    case "ENVIRONMENT_BLOCKED": return "The execution environment is blocked.";
    case "PROVIDER_FAILURE": return "The agent provider failed.";
    case "PRECONDITION_FAILED": return "An execution prerequisite failed.";
    case "BLOCKED_FOR_REANALYSIS": return "The work requires upstream reanalysis.";
    case "COORDINATOR_INTERRUPTED": return "The implementation attempt was interrupted.";
    case "CANDIDATE_DONE":
    case "ALREADY_SATISFIED":
    case null: return "The approved task is blocked; no matching terminal failure reason is available.";
  }
};

export const runRoleLabel = (role: Run["role"]): string => {
  switch (role) {
    case "STAGE": return "Workflow agent";
    case "BUILDER": return "Implementation agent";
    case "REVIEWER": return "Independent review";
    case "REMEDIATOR": return "Remediation agent";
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
  const found = events.find((event) =>
    event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
    event.event.proposalEventId === proposalId);
  return found?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
    ? found.event.disposition
    : null;
};

export const pendingProposalForEvents = (
  events: readonly RunEvent[],
): ProposalSelection | null => {
  const proposal = [...events]
    .sort((left, right) =>
      right.sequence - left.sequence ||
      right.id.localeCompare(left.id))
    .find((event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_CREATED" &&
      proposalDispositionFor(events, event.id) === null);
  return proposal?.event.tag === "ARTIFACT_PROPOSAL_CREATED"
    ? { runId: proposal.runId, eventId: proposal.id }
    : null;
};

// One closed, role-aware classification owner. Conversation, ordinary
// chronology and technical-only records are disjoint planes; Issues is an
// overlapping filter predicate, not a second chronology. Filters and subject
// labels are presentation facts derived from canonical payload tags and the
// selected Run.role — never from prose, browser state or a persisted category.
export type ActivityViewFilter = "ALL" | "WORKFLOW" | "AGENT" | "CHECKS" | "ISSUES";
export type ActivityTimelineViewState = Readonly<{
  runId: Run["id"]; view: ActivityViewFilter; order: "newest" | "oldest";
}>;

export type RunEventDisposition = Readonly<{
  plane: "CONVERSATION" | "CHRONOLOGY" | "TECHNICAL";
  filters: readonly ActivityViewFilter[];
  subject: string;
}>;

export const agentActivityCategoryLabel = (
  category: AgentActivityCategory,
): string => {
  switch (category) {
    case "PREPARING_CONTEXT": return "Preparing context";
    case "READING": return "Reading";
    case "SEARCHING": return "Searching";
    case "EDITING": return "Preparing changes";
    case "RUNNING_CHECKS": return "Running checks";
    case "REVIEWING_RESULTS": return "Reviewing results";
    case "RETRYING": return "Retrying/recovering";
    case "WAITING_EXTERNAL": return "Waiting on external operation";
  }
  const exhaustive: never = category;
  return exhaustive;
};

const chronological = (
  subject: string, ...filters: ActivityViewFilter[]
): RunEventDisposition => ({
  plane: "CHRONOLOGY", filters: ["ALL", ...filters], subject,
});
const conversation = (subject: string): RunEventDisposition =>
  ({ plane: "CONVERSATION", filters: [], subject });
const technicalOnly = (subject: string): RunEventDisposition =>
  ({ plane: "TECHNICAL", filters: [], subject });

export const runEventDisposition = (
  event: RunEvent,
  role: RunRole,
): RunEventDisposition => {
  const payload = event.event;
  switch (payload.tag) {
    case "AGENT_MESSAGE_FINAL":
      // STAGE final messages are the causal conversation. Execution-role final
      // messages are read-only summaries; REVIEWER output is inadmissible as
      // chat and remains technical inspection only.
      if (role === "STAGE") return conversation("Agent update");
      if (role === "BUILDER" || role === "REMEDIATOR")
        return chronological("Final summary", "AGENT");
      return technicalOnly("Incompatible execution message");
    case "HUMAN_INPUT_REQUESTED":
    case "HUMAN_INPUT_RECEIVED":
      return role === "STAGE"
        ? conversation(payload.tag === "HUMAN_INPUT_REQUESTED" ? "Question" : "Your response")
        : technicalOnly("Incompatible execution input");
    case "AGENT_ACTIVITY_RECORDED":
      return payload.category === "RETRYING"
        ? chronological(agentActivityCategoryLabel(payload.category), "AGENT", "ISSUES")
        : chronological(agentActivityCategoryLabel(payload.category), "AGENT");
    case "PROVIDER_DIAGNOSTICS_RECORDED":
      return technicalOnly("Provider diagnostics");
    case "STAGE_STARTED":
      return chronological("Workflow step started", "WORKFLOW");
    case "STAGE_OUTCOME_PROPOSED":
      // A nonterminal typed outcome awaiting the one human decision. It is
      // authority material, not a conversational substitute.
      return chronological("Outcome proposed for review", "WORKFLOW");
    case "STAGE_DECISION_RECORDED":
      return chronological("Stage decision recorded", "WORKFLOW");
    case "STAGE_COMPLETED":
      return chronological("Workflow step completed", "WORKFLOW");
    case "STAGE_BLOCKED":
      return chronological("Workflow step blocked", "WORKFLOW", "ISSUES");
    case "ARTIFACT_PROPOSAL_CREATED":
    case "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED":
    case "ARTIFACT_PROPOSAL_DISPOSITIONED":
      return chronological("Document change", "WORKFLOW");
    case "TASK_ALREADY_SATISFIED":
    case "CANDIDATE_STATE_RECORDED":
    case "CANDIDATE_RECORDED":
      return chronological("Execution outcome", "WORKFLOW");
    case "GATE_CHECKPOINT_REQUESTED":
      return chronological("Verification requested", "CHECKS");
    case "CONFORMANCE_PASSED":
    case "GATE_PASSED":
    case "REVIEW_PASSED":
    case "VALIDATION_PASSED":
      return chronological("Check passed", "CHECKS");
    case "CONFORMANCE_FAILED":
    case "GATE_FAILED":
    case "REVIEW_FAILED":
    case "VALIDATION_FAILED":
      return chronological("Check failed", "CHECKS", "ISSUES");
    case "AUTHORITY_CHANGED":
    case "REPOSITORY_DRIFTED":
    case "PRODUCTIVE_INVOCATION_FAILED":
    case "PROVIDER_FAILED":
    case "EXECUTION_CONTINUATION_FAILED":
      return chronological("Failure or reconciliation", "WORKFLOW", "ISSUES");
    case "OBSERVATION_RECORDED":
      return chronological(payload.title, "WORKFLOW");
  }
  const exhaustive: never = payload;
  return exhaustive;
};

// Retained role-defaulting adapters. Callers with a selected Run must supply
// its canonical role; the default only serves inspection without a Run owner.
export type RunEventPlane = RunEventDisposition["plane"];

export const runEventPlane = (event: RunEvent, role: RunRole = "STAGE"): RunEventPlane =>
  runEventDisposition(event, role).plane;

export const conversationRunEvents = (
  events: readonly RunEvent[], role: RunRole = "STAGE",
): readonly RunEvent[] =>
  events.filter((event) => runEventDisposition(event, role).plane === "CONVERSATION");

// The complete ordinary-row collection for the single selected-Run chronology.
// RunEventTimeline consumes this once; no feature keeps a second operational
// list beside it.
export const chronologyRunEvents = (
  events: readonly RunEvent[], role: RunRole = "STAGE",
): readonly RunEvent[] =>
  events.filter((event) => runEventDisposition(event, role).plane === "CHRONOLOGY");

export const agentActivityRunEvents = (
  events: readonly RunEvent[], role: RunRole = "STAGE",
): readonly RunEvent[] =>
  events.filter((event) => {
    const disposition = runEventDisposition(event, role);
    return disposition.plane === "CHRONOLOGY" && disposition.filters.includes("AGENT");
  });

// Name retained for the shared timeline adapter; it now returns every ordinary
// chronology row in canonical identity order, not a workflow-only subset.
export const workflowRunEvents = (
  events: readonly RunEvent[], role: RunRole = "STAGE",
): readonly RunEvent[] => chronologyRunEvents(events, role);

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
  runId: run.id, role: run.role, stage: run.stage, attempt: run.attempt,
  identity: [run.id, run.role, run.stage, run.attempt].join(":"),
});

// A completed failed same-key refresh is distinguished from an in-flight read
// and from cold absence by retained data plus a non-zero failure counter.
// Bookkeeping is derived from the exact query observations, never persisted.
export type RefreshObservation = Readonly<{
  readonly dataUpdatedAt: number;
  readonly failureCount: number;
}>;

export const retainedRefreshFailureCount = (
  ...observations: readonly RefreshObservation[]
): number => observations.reduce((maximum, observation) =>
  observation.dataUpdatedAt > 0
    ? Math.max(maximum, observation.failureCount)
    : maximum, 0);

export const connectivityNoticeRequired = (failures: number): boolean => failures >= 3;

// Exact evidence identity: a reference collection is usable only when every
// member is canonical, unique by relative path and carries one unambiguous
// hash for that path. Ambiguous same-path identity is refused, not guessed.
export const uniqueAdmissibleEvidenceRefs = (
  refs: readonly EvidenceRef[],
): readonly EvidenceRef[] | null =>
  canonicalEvidenceRefsAreRenderable(refs) ? [...new Map(
    refs.map((ref) => [ref.relativePath, ref] as const),
  ).values()] : null;

export type RunEventPresentation = Readonly<{
  label: string;
  subject?: string;
  detail: string;
  tone: "neutral" | "success" | "warning" | "error";
}>;

const activityBasename = (path: string): string => path.split("/").at(-1) ?? path;
const activityClassification = (value: string): string => value.toLowerCase().replaceAll("_", " ");

export const runEventPresentation = (
  event: RunEvent, role: RunRole = "STAGE", events: readonly RunEvent[] = [], selectedRun?: Run,
): RunEventPresentation => {
  const payload = event.event;
  const selectedAttempt = selectedRun?.id === event.runId ? runRoleLabel(selectedRun.role) + " · Attempt " + selectedRun.attempt : undefined;
  const proposalSubject = (id: RunEvent["id"]): string | undefined => {
    const original = events.find(candidate => candidate.runId === event.runId && candidate.id === id);
    return original?.event.tag === "ARTIFACT_PROPOSAL_CREATED"
      ? lifecycleArtifactLabel(original.event.role) + " · " + activityBasename(original.event.targetPath) : undefined;
  };
  switch (payload.tag) {
    case "STAGE_STARTED":
      return {
        label: "Workflow step started",
        subject: workflowPresentation(payload.stage).label,
        detail: payload.continuedFromRunId === undefined ? "" : "Continued attempt",
        tone: "neutral",
      };
    case "AGENT_MESSAGE_FINAL":
      return {
        label: role === "STAGE" ? "Agent update" : "Final summary",
        detail: payload.text,
        tone: "neutral",
      };
    case "HUMAN_INPUT_REQUESTED":
      return { label: "Your input is needed", detail: payload.question, tone: "warning" };
    case "HUMAN_INPUT_RECEIVED":
      return { label: "Your response", detail: payload.text, tone: "neutral" };
    case "AGENT_ACTIVITY_RECORDED":
      return {
        label: agentActivityCategoryLabel(payload.category),
        subject: payload.resource === null ? undefined : activityBasename(payload.resource),
        detail: payload.resource === null ? payload.summary : payload.summary.replaceAll(payload.resource, activityBasename(payload.resource)),
        tone: payload.category === "RETRYING" ? "warning" : "neutral",
      };
    case "ARTIFACT_PROPOSAL_CREATED":
      return { label: "Document change proposed", subject: lifecycleArtifactLabel(payload.role) + " · " + activityBasename(payload.targetPath),
        detail: [payload.rationale.replaceAll(payload.targetPath, activityBasename(payload.targetPath)),
          (() => {
            const disposition = proposalDispositionFor(events.filter(candidate => candidate.runId === event.runId), event.id);
            return disposition === "ADOPTED" ? "Adopted" : disposition === "REJECTED" ? "Rejected" : "Pending review";
          })()].filter(Boolean).join(" · "), tone: "neutral" };
    case "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED":
      return { label: "Document adoption requested", subject: proposalSubject(payload.proposalEventId), detail: "", tone: "neutral" };
    case "ARTIFACT_PROPOSAL_DISPOSITIONED":
      return {
        label: payload.disposition === "ADOPTED" ? "Document change adopted" : "Document change rejected",
        subject: proposalSubject(payload.proposalEventId),
        detail: "",
        tone: payload.disposition === "ADOPTED" ? "success" : "neutral",
      };
    case "STAGE_OUTCOME_PROPOSED":
      return {
        label: "Outcome proposed for your review",
        subject: workflowPresentation(payload.completion.stage).label,
        detail: stageCompletionProductLabel(payload.completion),
        tone: "neutral",
      };
    case "STAGE_DECISION_RECORDED":
      return {
        label: payload.decision.tag === "ACCEPT" ? "Stage accepted" : "Return recorded",
        subject: workflowPresentation(payload.owningStage).label,
        detail: payload.decision.tag === "RETURN" ? payload.decision.reason : "",
        tone: payload.decision.tag === "ACCEPT" ? "success" : "warning",
      };
    case "STAGE_COMPLETED":
      return {
        label: "Workflow step completed",
        subject: workflowPresentation(payload.completion.stage).label,
        detail: stageCompletionProductLabel(payload.completion),
        tone: payload.completion.stage === "R3" && payload.completion.outcome !== "READY_FOR_SIGNOFF" ? "warning"
          : payload.completion.stage === "R1" && (payload.completion.outcome === "DISPROVEN" || payload.completion.outcome === "DUPLICATE") ? "neutral" : "success",
      };
    case "STAGE_BLOCKED":
      return { label: "Work is blocked", subject: workflowPresentation(payload.owningStage).label, detail: payload.reason, tone: "error" };
    case "TASK_ALREADY_SATISFIED":
      return { label: "No change required", subject: selectedAttempt, detail: payload.summary, tone: "success" };
    case "CONFORMANCE_PASSED":
      return { label: "Conformance passed", subject: workflowPresentation(payload.stage).label, detail: "", tone: "success" };
    case "CONFORMANCE_FAILED":
      return { label: "Conformance failed", subject: workflowPresentation(payload.stage).label, detail: payload.summary, tone: "error" };
    case "PROVIDER_DIAGNOSTICS_RECORDED":
      return { label: "Technical diagnostics available", detail: "Provider diagnostic evidence is available.", tone: "neutral" };
    case "PRODUCTIVE_INVOCATION_FAILED":
      return { label: "Agent setup blocked", subject: activityClassification(payload.classification), detail: payload.detail, tone: "error" };
    case "PROVIDER_FAILED":
      return { label: "Agent execution failed", detail: payload.detail, tone: "error" };
    case "GATE_CHECKPOINT_REQUESTED":
      return {
        label: "Verification requested",
        subject: payload.gateId,
        detail: "",
        tone: "neutral",
      };
    case "GATE_PASSED":
      return { label: "Verification passed", subject: payload.gateId, detail: "", tone: "success" };
    case "GATE_FAILED":
      return { label: "Verification failed", subject: payload.gateId, detail: activityClassification(payload.classification), tone: "error" };
    case "REVIEW_PASSED": {
      const adverse = (payload.qaAssessments ?? []).filter(item => item.verdict === "FAIL_REPAIRABLE" || item.verdict === "UPSTREAM");
      return { label: payload.minimumChange === "CHANGE_BLOAT" ? "Review requires change reduction"
        : adverse.length > 0 ? "Review recorded adverse findings" : "Independent review passed",
        subject: selectedAttempt,
        detail: [payload.minimumChangeSummary, ...adverse.map(item => item.rationale)].filter(Boolean).join(" · "),
        tone: payload.minimumChange === "CHANGE_BLOAT" || adverse.length > 0 ? "warning" : "success" };
    }
    case "REVIEW_FAILED":
      return { label: payload.classification === "BLOCKED_FOR_REANALYSIS" ? "Reanalysis required" : "Independent review failed",
        subject: payload.classification === "BLOCKED_FOR_REANALYSIS" ? workflowPresentation(payload.returnTo).label : selectedAttempt,
        detail: payload.summary, tone: "error" };
    case "VALIDATION_PASSED":
      return { label: "Validation passed", subject: activityClassification(payload.stage), detail: "", tone: "success" };
    case "VALIDATION_FAILED":
      return { label: "Validation failed", subject: activityClassification(payload.stage), detail: [activityClassification(payload.classification), payload.summary].filter(Boolean).join(" · "), tone: "error" };
    case "CANDIDATE_STATE_RECORDED":
      return {
        label: "Candidate state recorded",
        subject: selectedAttempt,
        detail: `${payload.changedPaths.length} changed ${payload.changedPaths.length === 1 ? "path" : "paths"}`,
        tone: "neutral",
      };
    case "CANDIDATE_RECORDED":
      return { label: "Verified candidate recorded", subject: selectedAttempt, detail: "Exact validation chain recorded", tone: "success" };
    case "AUTHORITY_CHANGED":
      return { label: "Approved authority changed", detail: "The approved authority changed and the current execution must be reconciled.", tone: "warning" };
    case "REPOSITORY_DRIFTED":
      return { label: "Repository changed", detail: "The repository baseline changed during execution.", tone: "warning" };
    case "EXECUTION_CONTINUATION_FAILED":
      return { label: "Continuation failed", subject: runRoleLabel(payload.nextRole),
        detail: [activityClassification(payload.classification), payload.returnTo === null ? null : `Return to ${workflowPresentation(payload.returnTo).label}`, payload.summary].filter(Boolean).join(" · "), tone: "error" };
    case "OBSERVATION_RECORDED":
      return { label: payload.title, detail: payload.detail, tone: "neutral" };
  }
  const exhaustive: never = payload;
  return exhaustive;
};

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
      const member = events.find(value => value.id === id);
      if (member?.event.tag === "TASK_ALREADY_SATISFIED") {
        result.push(member);
        continue;
      }
      if (member?.event.tag !== "CANDIDATE_RECORDED") return null;
      const ids = [member.event.candidateStateEventId, ...member.event.validationEventIds];
      for (const proofId of ids) {
        const matches = events.filter(value => value.id === proofId);
        if (matches.length !== 1) return null;
        result.push(matches[0]!);
      }
    }
    return result.length === 0 ? null : result;
  } catch { return null; }
};

export const eventEvidence = (
  event: RunEvent,
): readonly import("../../src/core/contracts.ts").EvidenceRef[] => {
  return evidenceRefsInPayload(event.event);
};

export const unresolvedHumanInput = (
  events: readonly RunEvent[],
): RunEvent | null => {
  const received = new Set(
    events
      .filter((event) => event.event.tag === "HUMAN_INPUT_RECEIVED")
      .map((event) =>
        event.event.tag === "HUMAN_INPUT_RECEIVED"
          ? event.event.requestEventId
          : null)
      .filter((id): id is RunEventId => id !== null),
  );
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (
      event?.event.tag === "HUMAN_INPUT_REQUESTED" &&
      !received.has(event.id)
    ) return event;
  }
  return null;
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

export const lifecycleArtifactRoleRank = (
  role: ArtifactRef["role"],
): number => lifecycleArtifactRoleOrder[role];

export const lifecycleArtifactLabel = (
  role: ArtifactRef["role"],
): string => {
  switch (role) {
    case "PROJECT_MANIFEST": return "Project manifest";
    case "R1": return workflowPresentation("R1").label;
    case "R2": return workflowPresentation("R2").label;
    case "DESIGN": return workflowPresentation("DESIGN").label;
    case "PLAN": return workflowPresentation("PLAN").label;
    case "R3": return workflowPresentation("R3").label;
    case "GOVERNANCE": return "Governance";
    case "VERIFICATION_MATERIAL": return "Verification material";
  }
};

export const executionQaSubmissionEvents = (
  task: ExecutionTask,
  run: Run,
  runs: readonly Run[],
  runEvents: readonly RunEvent[],
  reviewEvents: readonly CandidateReviewEvent[],
): readonly CandidateReviewEvent[] | null => {
  const history = reviewEvents.filter(entry => entry.approvalId === task.approvalId);
  if (history.length === 0) return null;
  const submissionId = linkedSubmission(run, runs, runEvents, history);
  return submissionId === null ? null : candidateSubmissionEvents(task.approvalId, history, submissionId);
};

// SD-02C: presentation-only structural classification of the exact change runs
// produced by interpretMarkdownProposal. This never reinterprets the patch,
// relocates content, changes a run's bytes/order/kind or participates in the
// Adopt/Reject decision. It only decides how each run is presented: a complete
// independent structural unit may render through the canonical Markdown leaf,
// anything else keeps its exact pre-wrapped source text.
export type ProposalChangeRun = Readonly<{
  kind: "context" | "removed" | "added";
  text: string;
}>;

export type MarkdownStructuralBlock = Readonly<{
  from: number;
  to: number;
  type: string;
}>;

export type ProposalChangeSegment = Readonly<{
  kind: ProposalChangeRun["kind"];
  text: string;
  structural: boolean;
}>;

export type MarkdownBlockParser =
  (text: string) => readonly MarkdownStructuralBlock[];

// Block kinds whose complete rendering is self-contained and shows the changed
// literal. Tables, HTML, comments and link-reference definitions are excluded:
// their rendered form can suppress or restructure exact source, so they keep
// the exact text fallback.
const structuralBlockTypes: ReadonlySet<string> = new Set([
  "ATXHeading1",
  "ATXHeading2",
  "ATXHeading3",
  "ATXHeading4",
  "ATXHeading5",
  "ATXHeading6",
  "SetextHeading1",
  "SetextHeading2",
  "Paragraph",
  "BulletList",
  "OrderedList",
  "Blockquote",
  "FencedCode",
  "CodeBlock",
  "HorizontalRule",
]);

// A block is independently renderable only when its own bytes contain no
// construct whose rendering can hide source: raw HTML/comment syntax, a link
// reference definition or a footnote. Continuation dependencies are rejected
// separately by requiring the block to be enclosed by the run.
const blockSourceIsSelfContained = (source: string): boolean =>
  !/<[A-Za-z!/?]/.test(source) &&
  !/^[ \t]*(?:[-*+]|\d+[.)])?[ \t]*\[[^\]]+\]:/m.test(source) &&
  !/\[\^/.test(source);

const structuralIntervals = (
  blocks: readonly MarkdownStructuralBlock[],
  runText: string,
  runStart: number,
  runLength: number,
): readonly Readonly<{ from: number; to: number; type: string }>[] =>
  blocks.flatMap((block) => {
    const from = block.from - runStart;
    const to = block.to - runStart;
    if (from < 0 || to > runLength || to <= from) return [];
    if (!structuralBlockTypes.has(block.type)) return [];
    if (!blockSourceIsSelfContained(runText.slice(from, to))) return [];
    return [{ from, to, type: block.type }];
  });

const mergeContiguous = (
  intervals: readonly Readonly<{ from: number; to: number }>[],
): readonly Readonly<{ from: number; to: number }>[] => {
  const sorted = [...intervals].sort((left, right) => left.from - right.from);
  const merged: { from: number; to: number }[] = [];
  for (const interval of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && interval.from <= last.to) last.to = Math.max(last.to, interval.to);
    else merged.push({ from: interval.from, to: interval.to });
  }
  return merged;
};

// Blank-line separators belong to the structural unit they separate. Attaching
// them to a rendered block keeps the visible source complete without emitting
// stray whitespace-only text regions.
const absorbSeparators = (
  text: string,
  intervals: readonly Readonly<{ from: number; to: number }>[],
): readonly Readonly<{ from: number; to: number }>[] => {
  const result = intervals.map((interval) => ({ from: interval.from, to: interval.to }));
  for (let index = 0; index < result.length; index += 1) {
    const current = result[index]!;
    const previousEnd = index === 0 ? 0 : result[index - 1]!.to;
    const nextStart = index === result.length - 1 ? text.length : result[index + 1]!.from;
    while (current.from > previousEnd && /[ \t\r\n]/.test(text[current.from - 1]!)) current.from -= 1;
    while (current.to < nextStart && /[ \t\r\n]/.test(text[current.to]!)) current.to += 1;
  }
  return result;
};

const segmentsForRun = (
  run: ProposalChangeRun,
  intervals: readonly Readonly<{ from: number; to: number }>[],
): readonly ProposalChangeSegment[] => {
  const segments: ProposalChangeSegment[] = [];
  let position = 0;
  for (const interval of intervals) {
    if (interval.from > position) {
      segments.push({ kind: run.kind, text: run.text.slice(position, interval.from), structural: false });
    }
    segments.push({ kind: run.kind, text: run.text.slice(interval.from, interval.to), structural: true });
    position = interval.to;
  }
  if (position < run.text.length) {
    segments.push({ kind: run.kind, text: run.text.slice(position), structural: false });
  }
  return segments;
};

export const classifyProposalChangeSegments = (
  runs: readonly ProposalChangeRun[],
  parseBlocks: MarkdownBlockParser,
): readonly (readonly ProposalChangeSegment[])[] => {
  if (runs.length === 0) return [];
  const original = runs.map((run) => run.kind === "added" ? "" : run.text).join("");
  const postimage = runs.map((run) => run.kind === "removed" ? "" : run.text).join("");
  const originalBlocks = runs.some((run) => run.kind !== "added") ? parseBlocks(original) : [];
  const postimageBlocks = runs.some((run) => run.kind !== "removed") ? parseBlocks(postimage) : [];
  let originalOffset = 0;
  let postimageOffset = 0;
  return runs.map((run) => {
    const inOriginal = run.kind === "added"
      ? []
      : structuralIntervals(originalBlocks, run.text, originalOffset, run.text.length);
    const inPostimage = run.kind === "removed"
      ? []
      : structuralIntervals(postimageBlocks, run.text, postimageOffset, run.text.length);
    // Unchanged context must be safe in both documents: the same run-local span
    // must delimit a complete block of the same kind in the original and the
    // postimage. Removed material is judged in the original and added material
    // in the postimage.
    const safe = run.kind === "context"
      ? inOriginal.filter((block) =>
          inPostimage.some((other) =>
            other.from === block.from && other.to === block.to && other.type === block.type))
      : run.kind === "added" ? inPostimage : inOriginal;
    const segments = segmentsForRun(
      run,
      absorbSeparators(run.text, mergeContiguous(safe)),
    );
    if (run.kind !== "added") originalOffset += run.text.length;
    if (run.kind !== "removed") postimageOffset += run.text.length;
    return segments;
  });
};
