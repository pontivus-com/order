import { TextInput } from "@astryxdesign/core/TextInput";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";

import type {
  Approval,
  ArtifactRef,
  ExecutionTask,
  Run,
  RunEvent,
  Sha256,
  SignedTaskDefinition,
  SignoffPackage,
  WorkItem,
} from "../../src/core/contracts.ts";
import { signoffOwnerIsAdmitted, signoffPackageIsAdmitted } from "../../src/core/lifecycle";
import type { MaterialPresentationState } from "../../src/core/workflow-observation";
import { ReadOnlyLifecycleDocumentMaterial } from "./DocumentWorkspace.tsx";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { type WorkbenchFact, WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchIcon } from "./primitives/WorkbenchIcon.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchResourceList } from "./primitives/WorkbenchResourceList.tsx";
import { WorkbenchReview } from "./primitives/WorkbenchReview.tsx";
import { WorkbenchErrorState, WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { invalidateWorkbenchMutation } from "./query-keys.ts";
import type { SubmittedSaveIdentity } from "./useWorkItemCommands.ts";
import {
  connectivityNoticeRequired,
  lifecycleArtifactLabel,
  lifecycleArtifactRoleRank,
  type WorkflowMaterial,
} from "./workbench-presentation.ts";

type ApprovalSelection = Extract<WorkflowMaterial, { kind: "APPROVAL_PACKAGE" }>;

const packageDocumentRoles = new Set<ArtifactRef["role"]>(["R1", "R2", "DESIGN", "PLAN", "R3"]);

const resourceItems = (prefix: string, label: string, values: readonly string[]) =>
  values.map((value, index) => ({
    id: `${prefix}:${index}`,
    label: value,
    detail: label,
  }));

// Signed criterion proof bindings and operation ids are immutable review facts
// carried by the approved task. Naming them read-only lets a human match the
// displayed acceptance verdict to its exact bound targets; the view neither
// infers acceptance nor grants any authority and adds no control or route.
const criterionProofFacts = (task: SignedTaskDefinition | ExecutionTask): readonly WorkbenchFact[] =>
  (task.criterionProofs ?? []).map((binding, index) => ({
    id: `criterion-proof:${index}:${binding.acceptanceRef}`,
    label: binding.acceptanceRef,
    value: binding.targets.map((target) => `${target.kind} · ${target.id}`).join(", ") || "No signed targets",
  }));

// Read-only projection of the proof-event identities cited by the reviewer
// verdict. It names only RunEventIds already recorded in the canonical event
// stream and the exact signed gate/operation target each one cites; admission
// and semantic acceptance stay with the daemon and the human reviewer. A
// package without recorded citations renders nothing new.
const criterionCitationFacts = (
  task: SignedTaskDefinition | ExecutionTask,
  events: readonly RunEvent[],
  runs: readonly Run[],
  workItemId: WorkItem["id"],
  approval: Approval | null,
): readonly WorkbenchFact[] => {
  // Bind the verdict to this exact task's current reviewer member under the
  // displayed Approval. The member's CANDIDATE_RECORDED and its REVIEW_PASSED
  // are committed on one reviewer Run, with the verdict earlier in that same
  // Run's sequence. Taking the first passing reviewer by attempt instead can
  // show an earlier reviewer's citations for a later member; both must come
  // from the single Run bound to (approval.id, task.id, baselineCommit). The
  // literal RunEventIds below still come only from that one verdict.
  const reviewerRuns = runs
    .filter(
      (run) =>
        run.role === "REVIEWER" &&
        run.workItemId === workItemId &&
        run.executionTaskId === task.id &&
        (approval === null || run.baselineCommit === approval.baselineCommit),
    )
    .sort((left, right) => right.attempt - left.attempt);
  const member = reviewerRuns
    .flatMap((run) => events.filter((event) => event.runId === run.id && event.event.tag === "CANDIDATE_RECORDED"))
    .at(0);
  const verdict =
    member === undefined
      ? null
      : (events.find(
          (event) =>
            event.runId === member.runId &&
            event.sequence < member.sequence &&
            event.event.tag === "REVIEW_PASSED" &&
            (event.event.criterionProofCitations?.length ?? 0) > 0,
        ) ?? null);
  if (verdict === null || verdict.event.tag !== "REVIEW_PASSED") return [];
  const byId = new Map(events.map((event) => [event.id, event] as const));
  const citations = verdict.event.criterionProofCitations ?? [];
  return (task.criterionProofs ?? []).flatMap((binding, index) => {
    const targets = new Set(binding.targets.map((target) => `${target.kind}:${target.id}`));
    const ids = citations.filter((id) => {
      const cited = byId.get(id);
      if (cited === undefined) return false;
      const key =
        cited.event.tag === "GATE_PASSED"
          ? `GATE:${cited.event.gateId}`
          : cited.event.tag === "OPERATION_RESULT" && cited.event.result === "EXECUTED"
            ? `OPERATION:${cited.event.operationId}`
            : null;
      return key !== null && targets.has(key);
    });
    return ids.length === 0
      ? []
      : [
          {
            id: `citation:${verdict.id}:${index}:${binding.acceptanceRef}`,
            label: `${binding.acceptanceRef} · cited proof events`,
            value: ids.join(", "),
          },
        ];
  });
};

const taskStateLabel = (task: SignedTaskDefinition | ExecutionTask): string | null => {
  if (!("state" in task)) return null;
  switch (task.state) {
    case "TODO":
      return "Not started";
    case "RUNNING":
      return "In progress";
    case "CANDIDATE_DONE":
      return "Candidate ready";
    case "ALREADY_SATISFIED":
      return "Already satisfied";
    case "BLOCKED":
      return "Blocked";
  }
};

const taskDetailSections = (
  task: SignedTaskDefinition | ExecutionTask,
  events: readonly RunEvent[],
  runs: readonly Run[],
  workItemId: WorkItem["id"],
  approval: Approval | null,
) => {
  const proofFacts = criterionProofFacts(task);
  const citationFacts = criterionCitationFacts(task, events, runs, workItemId, approval);
  return [
    {
      id: "boundaries",
      title: "Scope and boundaries",
      description: "The authorized scope and exclusions govern implementation.",
      content: (
        <WorkbenchResourceList
          label="Signed task boundaries"
          items={[
            ...resourceItems("scope", "Scope", task.scope),
            ...resourceItems("exclusion", "Exclusion", task.exclusions),
            ...resourceItems("dependency", "Dependency", task.dependsOn),
          ]}
          empty={<WorkbenchFacts items={[{ id: "boundaries", label: "Boundaries", value: "None" }]} />}
        />
      ),
    },
    {
      id: "verification",
      title: "Acceptance and authority",
      content: (
        <>
          <WorkbenchResourceList
            label="Signed acceptance and authority"
            items={[
              ...resourceItems("acceptance", "Acceptance", task.acceptanceRefs),
              ...resourceItems("gate", "Gate", task.gateIds),
              ...resourceItems("operation", "Signed operation", task.operationIds ?? []),
              ...resourceItems("authority", "Authority", task.authorityRefs),
              ...resourceItems("concern", "Concern", task.concernIds),
            ]}
            empty={<WorkbenchFacts items={[{ id: "verification", label: "Verification", value: "None" }]} />}
          />
          {proofFacts.length === 0 ? null : (
            <WorkbenchFacts label="Signed criterion proof bindings" items={proofFacts} />
          )}
          {citationFacts.length === 0 ? null : <WorkbenchFacts label="Cited proof events" items={citationFacts} />}
        </>
      ),
    },
    {
      id: "change-surface",
      title: "Expected change surface",
      description: "Physical change forecast, not an additional scope boundary.",
      content: (
        <WorkbenchResourceList
          label="Expected change surface"
          items={resourceItems("change", "Forecast", task.changeSurface)}
          empty={<WorkbenchFacts items={[{ id: "forecast", label: "Forecast", value: "None" }]} />}
        />
      ),
    },
  ] as const;
};

export const SignoffReview = ({
  workItem,
  packageValue,
  packageFetching,
  packageError,
  packageStale = false,
  packageSuperseded = false,
  selectedApproval,
  approvals,
  selection,
  onSelectionChange,
  materialStateForArtifact,
  artifacts,
  artifactsPending,
  artifactsError,
  tasks,
  tasksPending,
  tasksError,
  events,
  runs,
  refreshFailures = 0,
  mutationsDisabled = false,
  reviewNotice,
  reviewAction,
  returnAction,
  onOpenArtifactEvidence,
  onContextDocumentChange,
  onMutationError,
}: Readonly<{
  workItem: WorkItem;
  packageValue: SignoffPackage | null;
  packageFetching: boolean;
  packageError: unknown;
  packageStale?: boolean;
  packageSuperseded?: boolean;
  selectedApproval: Approval | null;
  approvals: readonly Approval[];
  selection: ApprovalSelection;
  onSelectionChange: (material: ApprovalSelection) => void;
  materialStateForArtifact: (artifact: ArtifactRef) => MaterialPresentationState | null;
  artifacts: readonly ArtifactRef[];
  artifactsPending: boolean;
  artifactsError: unknown;
  tasks: readonly ExecutionTask[];
  tasksPending: boolean;
  tasksError: unknown;
  events: readonly RunEvent[];
  runs: readonly Run[];
  refreshFailures?: number;
  mutationsDisabled?: boolean;
  reviewNotice?: ReactNode;
  reviewAction?: ReactNode;
  returnAction?: ReactNode;
  onOpenArtifactEvidence: (artifactId: ArtifactRef["id"]) => void;
  onContextDocumentChange: (path: string | null, sha256: Sha256 | null) => void;
  onMutationError?: (error: unknown, settled?: boolean, submission?: SubmittedSaveIdentity) => void;
}>) => {
  const queryClient = useQueryClient();
  const selectDetail = (detail: { artifactId?: ArtifactRef["id"]; taskId?: string } = {}): void =>
    onSelectionChange({
      kind: "APPROVAL_PACKAGE",
      approvalId: selection.approvalId,
      packageHash: selection.packageHash,
      ...detail,
    });
  const [approvedBy, setApprovedBy] = useState("");

  // WorkItemWorkspace is the single presentational stale owner; it supplies the
  // latched determination as `packageStale`. This view only consumes it.

  const prospectiveSelection = selectedApproval === null && selection.approvalId === undefined && packageValue !== null;
  const currentApproval =
    !packageSuperseded &&
    signoffOwnerIsAdmitted(workItem) &&
    selectedApproval === null &&
    selection.approvalId === undefined;
  const currentTasks = packageValue?.taskBlock.tasks ?? [];
  const approvalCompleted = selectedApproval !== null;
  const packageArtifacts = artifacts
    .filter((artifact) => packageDocumentRoles.has(artifact.role))
    .sort(
      (left, right) =>
        lifecycleArtifactRoleRank(left.role) - lifecycleArtifactRoleRank(right.role) ||
        left.repositoryPath.localeCompare(right.repositoryPath),
    );

  const selectedArtifact =
    selection.artifactId !== undefined
      ? (packageArtifacts.find((artifact) => artifact.id === selection.artifactId) ?? null)
      : null;
  const selectedTask =
    selection.taskId !== undefined
      ? prospectiveSelection
        ? (currentTasks.find((task) => task.id === selection.taskId) ?? null)
        : (tasks.find((task) => task.id === selection.taskId) ?? null)
      : null;

  useEffect(() => {
    if (selectedArtifact !== null) return;
    onContextDocumentChange(null, null);
  }, [onContextDocumentChange, selectedArtifact]);

  const invalidate = (): Promise<void> => invalidateWorkbenchMutation(queryClient, workItem.id);

  // One stable decision slot: retained review/input stay mounted, and only the
  // affected sign-off action is disabled when its required proof is missing.
  const signoffProofMissing = packageSuperseded
    ? "The inspected package was superseded."
    : packageStale
      ? "The approved authority is stale."
      : packageValue === null
        ? "No exact package observation is available."
        : !signoffPackageIsAdmitted(workItem, selection.packageHash, packageValue.packageHash)
          ? "The selected package identity changed."
          : packageError !== null
            ? "Current package observation failed."
            : artifactsError !== null
              ? "Package artifact proof failed."
              : artifacts.length === 0
                ? "The exact package closure is unavailable."
                : null;
  const signoff = useMutation({
    mutationFn: () => {
      if (
        !currentApproval ||
        mutationsDisabled ||
        packageValue === null ||
        signoffProofMissing !== null ||
        approvedBy.trim().length === 0
      ) {
        throw new TypeError("current sign-off package is unavailable");
      }
      return api.signOffWorkItem(workItem.id, packageValue.packageHash, approvedBy.trim());
    },
    onSuccess: async () => {
      setApprovedBy("");
      await invalidate();
    },
    onError: async (error) => {
      const settled = currentApproval;
      if (settled) await invalidate();
      onMutationError?.(error, settled);
    },
  });

  if (packageSuperseded && packageValue === null) {
    return (
      <div data-testid="review-workspace">
        <WorkbenchState
          kind="error"
          title="Inspected package is no longer current"
          description="The selected package has been superseded. Review the current work before authorizing another package."
          action={reviewAction ?? returnAction}
        />
      </div>
    );
  }

  const retainedReview = packageValue !== null || artifacts.length > 0 || tasks.length > 0;
  // Cold absence is the only loading state. An ordinary same-key fetch or a
  // failed background retrieval with retained data keeps the exact package,
  // artifact selection, review and operator input mounted.
  if (!retainedReview && (artifactsPending || (currentApproval ? packageFetching : tasksPending))) {
    return (
      <div data-testid="review-workspace">
        <WorkbenchState
          kind="loading"
          title={currentApproval ? "Resolving approval package…" : "Loading approval history…"}
          action={returnAction}
        />
      </div>
    );
  }

  // A genuine identity change is explicit; a failed refresh with retained data
  // stays inspectable and gates only the affected sign-off action.
  if (
    !retainedReview &&
    (artifactsError !== null || (currentApproval ? packageError !== null && !packageStale : tasksError !== null))
  ) {
    const error = artifactsError ?? (currentApproval ? packageError : tasksError);
    return (
      <div data-testid="review-workspace">
        <WorkbenchErrorState
          title={currentApproval ? "Approval package unavailable" : "Approval history unavailable"}
          description={error instanceof Error ? error.message : String(error)}
        />
        {returnAction}
      </div>
    );
  }

  if (selection.artifactId !== undefined) {
    return (
      <div className="order-document-inspection" data-testid="review-workspace">
        <div className="order-review-navigation">
          <WorkbenchAction
            label="Back to Approval"
            icon={<WorkbenchIcon name="back" />}
            tone="ghost"
            onClick={() => selectDetail()}
          />
          {reviewAction}
        </div>
        {packageSuperseded ? (
          <WorkbenchState
            kind="empty"
            title="Inspected package is no longer current"
            description="This document belongs to the superseded package."
          />
        ) : null}
        {selectedArtifact === null ? (
          <WorkbenchState kind="empty" title="Governed document is no longer available" />
        ) : (
          <ReadOnlyLifecycleDocumentMaterial
            workItem={workItem}
            artifact={selectedArtifact}
            materialState={materialStateForArtifact(selectedArtifact)}
            embeddedReadOnly={packageStale || packageSuperseded}
            onOpenArtifactEvidence={onOpenArtifactEvidence}
            onContextDocumentChange={onContextDocumentChange}
          />
        )}
      </div>
    );
  }

  if (selection.taskId !== undefined && selectedTask === null) {
    return (
      <div data-testid="review-workspace">
        <WorkbenchState
          kind="empty"
          title="Signed task is no longer available"
          action={
            <>
              <WorkbenchAction label="Back to Approval" onClick={() => selectDetail()} />
              {reviewAction}
            </>
          }
        />
      </div>
    );
  }

  const taskItems = (prospectiveSelection ? currentTasks : tasks).map((task, index) => {
    const state = taskStateLabel(task);
    return {
      id: `task:${task.id}`,
      label: task.objective,
      detail:
        (state === null ? "" : `${state} · `) +
        task.scope.length +
        " scope item" +
        (task.scope.length === 1 ? "" : "s") +
        " · " +
        task.gateIds.length +
        " gate" +
        (task.gateIds.length === 1 ? "" : "s"),
      action: (
        <WorkbenchAction
          label={`View task ${index + 1}`}
          icon={<WorkbenchIcon name="execution" />}
          tone="secondary"
          onClick={() => selectDetail({ taskId: task.id })}
        />
      ),
    };
  });

  const documentItems = packageArtifacts.map((artifact) => ({
    id: `artifact:${artifact.id}`,
    label: lifecycleArtifactLabel(artifact.role),
    action: (
      <WorkbenchAction
        label={`View ${lifecycleArtifactLabel(artifact.role)}`}
        icon={<WorkbenchIcon name="document" />}
        tone="secondary"
        onClick={() => selectDetail({ artifactId: artifact.id })}
      />
    ),
  }));

  const verdict = packageSuperseded
    ? {
        label: "Inspected package is no longer current",
        description: "This historical package is read-only. Return to the current work to review a replacement.",
        tone: "warning" as const,
        currentness: "Historical package",
      }
    : packageStale
      ? {
          label: "Package stale",
          description: "Sign-off is unavailable while ownership returns upstream.",
          tone: "warning" as const,
          currentness: "Historical package",
        }
      : currentApproval
        ? {
            label: "Ready for sign-off",
            description: "The current readiness result admits this exact package for authorization.",
            tone: "success" as const,
            currentness: "Current package",
          }
        : approvalCompleted
          ? {
              label: "Approved",
              description: "This package has already been authorized.",
              tone: "success" as const,
              currentness: "Approval history",
            }
          : {
              label: "Returned before sign-off",
              description: "Approval was reached without creating sign-off authority.",
              tone: "neutral" as const,
              currentness: "Approval history",
            };

  const approvalDecision = currentApproval ? (
    <div className="order-approval-decision">
      <TextInput
        label="Approved by"
        value={approvedBy}
        onChange={setApprovedBy}
        placeholder="Operator identity"
        isDisabled={mutationsDisabled || signoff.isPending}
        width="100%"
      />
      {signoffProofMissing === null ? null : (
        <WorkbenchNotice
          tone="warning"
          title="Sign off is unavailable"
          description={`${signoffProofMissing} The reviewed package and your input remain available.`}
        />
      )}
      <WorkbenchAction
        label="Sign off exact package"
        tone="primary"
        loading={signoff.isPending}
        disabled={
          mutationsDisabled || signoffProofMissing !== null || approvedBy.trim().length === 0 || signoff.isPending
        }
        onClick={() => signoff.mutate()}
      />
    </div>
  ) : undefined;

  const taskState = selectedTask === null ? null : taskStateLabel(selectedTask);
  const selectedTaskDescription =
    selectedTask === null
      ? undefined
      : taskState === null
        ? "Approval task detail"
        : `Approval task detail · ${taskState}`;

  const sections =
    selectedTask === null
      ? [
          {
            id: "tasks",
            title: packageSuperseded
              ? "Historical proposed tasks"
              : currentApproval
                ? "Signed tasks"
                : "Approved tasks",
            content: (
              <WorkbenchResourceList
                label="Authorized tasks"
                items={taskItems}
                empty={<WorkbenchState kind="empty" title="No signed tasks" />}
              />
            ),
          },
          {
            id: "documents",
            title: "Package documents",
            content: (
              <WorkbenchResourceList
                items={documentItems}
                empty={
                  <WorkbenchState
                    kind="empty"
                    title={
                      packageSuperseded ? "Exact historical package documents unavailable" : "No package documents"
                    }
                  />
                }
              />
            ),
          },
        ]
      : [...taskDetailSections(selectedTask, events, runs, workItem.id, selectedApproval)];
  const reviewSections = [
    ...(selectedTask === null &&
    (approvals.some((approval) => approval.id !== selectedApproval?.id) ||
      (selectedApproval !== null && workItem.stage === "AWAITING_SIGNOFF"))
      ? [
          {
            id: "approval-history",
            title: "Approval history",
            content: (
              <WorkbenchResourceList
                items={[
                  ...(workItem.stage === "AWAITING_SIGNOFF" && selectedApproval !== null
                    ? [
                        {
                          id: "prospective",
                          label: "Current package",
                          action: (
                            <WorkbenchAction
                              label="View current package"
                              onClick={() => onSelectionChange({ kind: "APPROVAL_PACKAGE" })}
                            />
                          ),
                        },
                      ]
                    : []),
                  ...approvals
                    .filter((approval) => approval.id !== selectedApproval?.id)
                    .map((approval) => ({
                      id: approval.id,
                      label: `Approved ${new Date(approval.approvedAt).toLocaleString()}`,
                      action: (
                        <WorkbenchAction
                          label={`View Approval ${new Date(approval.approvedAt).toLocaleString()}`}
                          onClick={() => onSelectionChange({ kind: "APPROVAL_PACKAGE", approvalId: approval.id })}
                        />
                      ),
                    })),
                ]}
              />
            ),
          },
        ]
      : []),
    ...(reviewNotice === undefined ? [] : [{ id: "notice", title: "Current package status", content: reviewNotice }]),
    ...(connectivityNoticeRequired(refreshFailures)
      ? [
          {
            id: "approval-connectivity",
            title: "Approval observation",
            content: (
              <div data-testid="approval-connectivity-notice">
                <WorkbenchNotice
                  tone="warning"
                  title="Approval observation is being retried"
                  description="The last coherent package, artifacts and review remain inspectable. Sign off stays disabled until proof is current."
                />
              </div>
            ),
          },
        ]
      : []),
    ...sections,
    ...(signoff.error === null
      ? []
      : [
          {
            id: "signoff-error",
            title: "Sign-off failed",
            content: (
              <WorkbenchErrorState
                title="Sign-off failed"
                description={signoff.error instanceof Error ? signoff.error.message : String(signoff.error)}
              />
            ),
          },
        ]),
  ];

  const decisions =
    selectedTask === null ? (
      <>
        {reviewAction ?? approvalDecision}
        {returnAction}
      </>
    ) : (
      <>
        <WorkbenchAction
          label="Back to Approval"
          icon={<WorkbenchIcon name="back" />}
          tone="ghost"
          onClick={() => selectDetail()}
        />
        {currentApproval ? (reviewAction ?? approvalDecision) : reviewAction}
        {returnAction}
      </>
    );

  return (
    <div className="order-review-workspace" data-testid="review-workspace">
      <WorkbenchReview
        title={selectedTask === null ? "Approval" : selectedTask.objective}
        description={
          selectedTaskDescription ?? (currentApproval ? "Authorize the current governed package." : undefined)
        }
        verdict={verdict}
        sections={reviewSections}
        decisions={decisions}
      />
    </div>
  );
};
