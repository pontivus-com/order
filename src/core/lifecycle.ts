import type {
  ArtifactRef,
  Sha256,
  StageCompletion,
  UpstreamReturnStage,
  ValidationClassification,
  WorkItem,
  WorkStage,
} from "./contracts.ts";

export type { UpstreamReturnStage } from "./contracts.ts";

export const directlyEditableArtifactRoles = ["R1", "R2", "DESIGN", "PLAN"] as const;

export const artifactDirectEditIsAllowed = (
  workItem: Pick<WorkItem, "stage" | "status">,
  artifact: Pick<ArtifactRef, "role" | "authorityLayer" | "orderSource">,
): boolean => {
  if (artifact.orderSource !== undefined) return false;
  if (workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE" || workItem.stage === "COMPLETE")
    return false;
  if (!directlyEditableArtifactRoles.includes(artifact.role as (typeof directlyEditableArtifactRoles)[number])) {
    return false;
  }
  const owner = artifactReturnOwner(artifact);
  return owner !== "R3" && stageRank(owner) <= stageRank(workItem.stage);
};

export const artifactReturnOwner = (artifact: Pick<ArtifactRef, "role" | "authorityLayer">): UpstreamReturnStage => {
  if (artifact.role === "PROJECT_MANIFEST" || artifact.role === "R1") return "R1";
  if (
    artifact.role === "R2" ||
    artifact.authorityLayer === "P0" ||
    artifact.authorityLayer === "P1" ||
    artifact.authorityLayer === "P2" ||
    artifact.authorityLayer === "P3"
  )
    return "R2";
  if (
    artifact.role === "DESIGN" ||
    artifact.authorityLayer === "P4" ||
    artifact.authorityLayer === "P5" ||
    artifact.authorityLayer === "P6"
  )
    return "DESIGN";
  if (artifact.role === "R3") return "R3";
  if (
    artifact.role === "PLAN" ||
    artifact.role === "VERIFICATION_MATERIAL" ||
    artifact.authorityLayer === "P7" ||
    artifact.authorityLayer === "P8"
  )
    return "PLAN";
  return "DESIGN";
};

export const stageOrder: readonly WorkStage[] = [
  "IDEA",
  "R1",
  "R2",
  "DESIGN",
  "PLAN",
  "R3",
  "AWAITING_SIGNOFF",
  "EXECUTION",
  "AWAITING_ACCEPTANCE",
  "COMPLETE",
];

export const stageRank = (stage: WorkStage): number => stageOrder.indexOf(stage);

export const preSignoffResumeOwnerIsAdmitted = (workItem: Pick<WorkItem, "stage" | "status">): boolean =>
  workItem.status === "BLOCKED" &&
  stageRank(workItem.stage) >= stageRank("R1") &&
  stageRank(workItem.stage) <= stageRank("AWAITING_SIGNOFF");

/** P6 §6/§18: sign-off is owned by AWAITING_SIGNOFF / ACTIVE. This stage-order
 * policy stays with the canonical transition law that consumes it; stage
 * admission and authority consumers import it downward. */
export const signoffOwnerIsAdmitted = (workItem: Pick<WorkItem, "stage" | "status">): boolean =>
  workItem.stage === "AWAITING_SIGNOFF" && workItem.status === "ACTIVE";

export const signoffPackageIsAdmitted = (
  workItem: Pick<WorkItem, "stage" | "status">,
  expected: Sha256 | null | undefined,
  observed: Sha256 | null | undefined,
): boolean => signoffOwnerIsAdmitted(workItem) && expected != null && expected === observed;

export const earliestStage = (stages: readonly WorkStage[]): WorkStage | null => {
  if (stages.length === 0) return null;
  return [...stages].sort((left, right) => stageRank(left) - stageRank(right))[0] ?? null;
};

/** The one semantic destination of a stage-completion outcome. */
export const stageCompletionDestination = (completion: StageCompletion): WorkStage => {
  switch (completion.stage) {
    case "R1":
      return completion.outcome === "CONFIRMED" ? "R2" : "COMPLETE";
    case "R2":
      return "DESIGN";
    case "DESIGN":
      return "PLAN";
    case "PLAN":
      return "R3";
    case "R3":
      switch (completion.outcome) {
        case "READY_FOR_SIGNOFF":
          return "AWAITING_SIGNOFF";
        case "RETURN_TO_RESEARCH":
          return "R1";
        case "RETURN_TO_REQUIREMENTS":
          return "R2";
        case "RETURN_TO_DESIGN":
          return "DESIGN";
        case "RETURN_TO_PLAN":
          return "PLAN";
      }
  }
  throw new TypeError("unsupported stage completion");
};

export const evaluateStageCompletion = (
  workItem: Pick<WorkItem, "stage" | "schemaId">,
  completion: StageCompletion,
  allowedR1Completions: readonly StageCompletion["outcome"][] | null,
): Readonly<Pick<WorkItem, "stage" | "status" | "outcome">> => {
  if (workItem.stage !== completion.stage) {
    throw new TypeError(`completion stage ${completion.stage} does not own work item stage ${workItem.stage}`);
  }
  if (
    completion.stage === "R1" &&
    (allowedR1Completions === null || !allowedR1Completions.includes(completion.outcome))
  ) {
    throw new TypeError(`R1 outcome ${completion.outcome} is invalid for schema ${workItem.schemaId}`);
  }
  const destination = stageCompletionDestination(completion);
  if (completion.stage === "R1" && completion.outcome !== "CONFIRMED") {
    return { stage: destination, status: "COMPLETE", outcome: completion.outcome };
  }
  return { stage: destination, status: "ACTIVE", outcome: null };
};

const sourceChangeLifecycleState = (workItem: WorkItem): Readonly<Pick<WorkItem, "stage" | "status" | "outcome">> =>
  workItem.stage === "COMPLETE"
    ? { stage: "COMPLETE", status: "COMPLETE", outcome: workItem.outcome }
    : workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE"
      ? lifecycleTuple(workItem.stage, "BLOCKED", null)
      : lifecycleTuple(workItem.stage, "ACTIVE", null);

export const routeValidationFailure = (
  classification: ValidationClassification | "PRECONDITION_FAILED" | "BLOCKED_FOR_REANALYSIS",
  reanalysisReturnTo?: "R1" | "R2" | "DESIGN" | "PLAN",
): UpstreamReturnStage | null => {
  switch (classification) {
    case "SPEC_INVALID":
    case "SCOPE_BREACH":
      return "PLAN";
    case "GOVERNANCE_BREACH":
      return "DESIGN";
    case "APPROVAL_STALE":
      return null;
    case "BLOCKED_FOR_REANALYSIS":
      if (!reanalysisReturnTo) throw new TypeError("reanalysis failure requires returnTo");
      return reanalysisReturnTo;
    default:
      return null;
  }
};

export const routeApprovalStale = (changedMaterialOwners: readonly UpstreamReturnStage[]): UpstreamReturnStage => {
  const earliest = earliestStage(changedMaterialOwners);
  if (earliest === "R1" || earliest === "R2" || earliest === "DESIGN" || earliest === "PLAN" || earliest === "R3") {
    return earliest;
  }
  throw new TypeError("approval-stale routing requires at least one resolved material owner");
};

export type WorkItemTransitionCause =
  | Readonly<{ tag: "START_RESEARCH" }>
  | Readonly<{ tag: "STAGE_COMPLETED"; completion: StageCompletion }>
  | Readonly<{ tag: "HUMAN_STAGE_ACCEPTED"; completion: StageCompletion }>
  | Readonly<{ tag: "SOURCE_AUTHORITY_CHANGED" }>
  | Readonly<{ tag: "LIFECYCLE_ARTIFACT_CHANGED"; owner: UpstreamReturnStage }>
  | Readonly<{ tag: "STAGE_RETURN"; owner: UpstreamReturnStage }>
  | Readonly<{ tag: "CONFORMANCE_RETURN"; owner: UpstreamReturnStage }>
  | Readonly<{ tag: "BLOCK_CURRENT_OWNER" }>
  | Readonly<{ tag: "RESUME_CURRENT_OWNER" }>
  | Readonly<{ tag: "SIGN_OFF" }>
  | Readonly<{ tag: "RECONCILE_AUTHORITY"; owner: UpstreamReturnStage }>
  | Readonly<{ tag: "EXECUTION_RETURN"; owner: UpstreamReturnStage }>
  | Readonly<{ tag: "HUMAN_SIGNED_RETURN"; owner: UpstreamReturnStage }>
  | Readonly<{
      tag: "EXECUTION_COMPLETED";
      outcome: "CANDIDATE_DONE" | "ALREADY_SATISFIED";
    }>
  | Readonly<{ tag: "QA_REVIEW_STARTED" }>
  // P6 §38 current coordinator settlement (actor null).
  | Readonly<{ tag: "CANDIDATE_VERIFIED" }>
  | Readonly<{ tag: "QA_VERIFICATION_HELD" }>
  | Readonly<{ tag: "QA_VERIFICATION_RESUMED" }>;

const lifecycleTuple = (
  stage: WorkStage,
  status: WorkItem["status"],
  outcome: WorkItem["outcome"],
): Readonly<Pick<WorkItem, "stage" | "status" | "outcome">> => ({
  stage,
  status,
  outcome,
});

const requireActiveOwner = (workItem: WorkItem): void => {
  if (workItem.stage === "COMPLETE" || workItem.status === "COMPLETE") {
    throw new TypeError("completed WorkItem has no mutable lifecycle owner");
  }
};

export const transitionWorkItem = (
  workItem: WorkItem,
  cause: WorkItemTransitionCause,
  allowedR1Completions: readonly StageCompletion["outcome"][] | null = null,
): Readonly<Pick<WorkItem, "stage" | "status" | "outcome">> => {
  switch (cause.tag) {
    case "START_RESEARCH":
      if (workItem.stage !== "IDEA" || workItem.status !== "ACTIVE") {
        throw new TypeError("START_RESEARCH requires IDEA / ACTIVE");
      }
      return lifecycleTuple("R1", "ACTIVE", null);
    case "STAGE_COMPLETED":
      return lifecycleTuple(workItem.stage, workItem.status, workItem.outcome);
    case "HUMAN_STAGE_ACCEPTED":
      if (workItem.status !== "ACTIVE" && workItem.status !== "BLOCKED") {
        throw new TypeError("human Advance requires current authoring owner");
      }
      return evaluateStageCompletion(workItem, cause.completion, allowedR1Completions);
    case "SOURCE_AUTHORITY_CHANGED":
      return sourceChangeLifecycleState(workItem);
    case "LIFECYCLE_ARTIFACT_CHANGED":
      requireActiveOwner(workItem);
      if (
        (workItem.status !== "ACTIVE" && workItem.status !== "BLOCKED") ||
        stageRank(workItem.stage) < stageRank("R1") ||
        stageRank(workItem.stage) > stageRank("AWAITING_SIGNOFF") ||
        stageRank(cause.owner) > stageRank(workItem.stage)
      ) {
        throw new TypeError("lifecycle artifact owner has not been reached or is not editable");
      }
      return lifecycleTuple(workItem.stage, "ACTIVE", null);
    case "STAGE_RETURN":
      if (
        (workItem.status !== "ACTIVE" && workItem.status !== "BLOCKED") ||
        stageRank(workItem.stage) <= stageRank("IDEA") ||
        stageRank(workItem.stage) > stageRank("AWAITING_SIGNOFF") ||
        stageRank(cause.owner) >= stageRank(workItem.stage)
      ) {
        throw new TypeError("STAGE_RETURN requires an earlier reached pre-signoff owner");
      }
      return lifecycleTuple(cause.owner, "ACTIVE", null);
    case "CONFORMANCE_RETURN":
      if (
        workItem.status !== "ACTIVE" ||
        stageRank(workItem.stage) <= stageRank("R1") ||
        stageRank(workItem.stage) > stageRank("R3") ||
        stageRank(cause.owner) >= stageRank(workItem.stage)
      ) {
        throw new TypeError("CONFORMANCE_RETURN requires the proved earlier upstream owner and ACTIVE stage");
      }
      return lifecycleTuple(workItem.stage, "ACTIVE", null);
    case "BLOCK_CURRENT_OWNER":
      requireActiveOwner(workItem);
      if (workItem.stage === "IDEA" || workItem.status !== "ACTIVE") {
        throw new TypeError("BLOCK_CURRENT_OWNER requires ACTIVE owner after IDEA");
      }
      return lifecycleTuple(workItem.stage, "BLOCKED", null);
    case "RESUME_CURRENT_OWNER":
      requireActiveOwner(workItem);
      if (
        !preSignoffResumeOwnerIsAdmitted(workItem) &&
        !(workItem.stage === "EXECUTION" && workItem.status === "BLOCKED")
      ) {
        throw new TypeError("RESUME_CURRENT_OWNER requires BLOCKED pre-signoff or execution owner");
      }
      return lifecycleTuple(workItem.stage, "ACTIVE", null);
    case "SIGN_OFF":
      if (!signoffOwnerIsAdmitted(workItem)) {
        throw new TypeError("SIGN_OFF requires AWAITING_SIGNOFF / ACTIVE");
      }
      return lifecycleTuple("EXECUTION", "ACTIVE", null);
    case "RECONCILE_AUTHORITY": {
      const preSignoff =
        workItem.stage === "R1" ||
        workItem.stage === "R2" ||
        workItem.stage === "DESIGN" ||
        workItem.stage === "PLAN" ||
        workItem.stage === "R3";
      const allowed = preSignoff
        ? (workItem.status === "ACTIVE" || workItem.status === "BLOCKED") &&
          stageRank(cause.owner) < stageRank(workItem.stage)
        : workItem.stage === "AWAITING_SIGNOFF"
          ? workItem.status === "ACTIVE"
          : workItem.stage === "AWAITING_ACCEPTANCE" && (workItem.status === "ACTIVE" || workItem.status === "BLOCKED");
      if (!allowed) throw new TypeError("RECONCILE_AUTHORITY requires the exact earlier stale owner");
      return lifecycleTuple(
        workItem.stage,
        preSignoff || workItem.stage === "AWAITING_SIGNOFF" ? "ACTIVE" : "BLOCKED",
        null,
      );
    }
    case "EXECUTION_RETURN":
      if (
        (workItem.status !== "ACTIVE" && workItem.status !== "BLOCKED") ||
        (workItem.stage !== "EXECUTION" && !(workItem.stage === "AWAITING_ACCEPTANCE" && cause.owner === "PLAN"))
      ) {
        throw new TypeError("EXECUTION_RETURN requires active/blocked EXECUTION owner or Acceptance PLAN return");
      }
      return lifecycleTuple(workItem.stage, "BLOCKED", null);
    case "HUMAN_SIGNED_RETURN":
      if ((workItem.stage !== "EXECUTION" && workItem.stage !== "AWAITING_ACCEPTANCE") || workItem.status !== "BLOCKED")
        throw new TypeError("signed human Return requires paused delivery");
      return lifecycleTuple(cause.owner, "ACTIVE", null);
    case "EXECUTION_COMPLETED":
      if (workItem.stage !== "EXECUTION" || workItem.status !== "ACTIVE") {
        throw new TypeError("EXECUTION_COMPLETED requires EXECUTION owner / ACTIVE");
      }
      return cause.outcome === "CANDIDATE_DONE"
        ? lifecycleTuple("AWAITING_ACCEPTANCE", "ACTIVE", null)
        : lifecycleTuple("COMPLETE", "COMPLETE", cause.outcome);
    case "QA_REVIEW_STARTED":
      if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "ACTIVE")
        throw new TypeError("QA_REVIEW_STARTED requires active Acceptance");
      return lifecycleTuple("EXECUTION", "ACTIVE", null);
    case "CANDIDATE_VERIFIED":
      if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "ACTIVE")
        throw new TypeError("CANDIDATE_VERIFIED requires active Acceptance");
      return lifecycleTuple("COMPLETE", "COMPLETE", "CANDIDATE_DONE");
    case "QA_VERIFICATION_HELD":
      if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "ACTIVE")
        throw new TypeError("QA_VERIFICATION_HELD requires active Acceptance");
      return lifecycleTuple("AWAITING_ACCEPTANCE", "BLOCKED", null);
    case "QA_VERIFICATION_RESUMED":
      if (workItem.stage !== "AWAITING_ACCEPTANCE" || workItem.status !== "BLOCKED")
        throw new TypeError("QA_VERIFICATION_RESUMED requires held Acceptance");
      return lifecycleTuple("AWAITING_ACCEPTANCE", "ACTIVE", null);
  }
};
