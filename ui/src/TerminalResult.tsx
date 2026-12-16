import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Markdown } from "@astryxdesign/core/Markdown";
import { useQueries, useQuery } from "@tanstack/react-query";

import {
  type ArtifactRef,
  MarkdownTextSchema,
  type RunEvent,
  type WorkItem,
  type WorkItemSchemaCatalogEntry,
} from "../../src/core/contracts.ts";
import { admittedTerminalR1Artifact } from "../../src/core/stage-admission";
import { linkedRemediationIsAllowed } from "../../src/core/work-item-source.ts";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchResourceList } from "./primitives/WorkbenchResourceList.tsx";
import { WorkbenchResult } from "./primitives/WorkbenchResult.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { WorkbenchSurface } from "./primitives/WorkbenchSurface.tsx";
import { workbenchQueryKeys } from "./query-keys.ts";
import { eventEvidence } from "./run-event-presentation.ts";
import {
  type EvidenceSelection,
  runRoleLabel,
  verifiedCandidateProofEvents,
  workOutcomeProductLabel,
} from "./workbench-presentation.ts";

const resultExplanation = (workItem: WorkItem): string => {
  switch (workItem.outcome) {
    case "DISPROVEN":
      return "The proposed work was disproven. No implementation is required.";
    case "DUPLICATE":
      return "The work is a duplicate of already governed work.";
    case "ALREADY_SATISFIED":
      return "The intent is already satisfied by the current repository state.";
    case "INVESTIGATION_COMPLETE":
      return "The investigation completed with an evidence-backed result.";
    case "AUDIT_COMPLETE":
      return "The audit completed with an evidence-backed result.";
    case "CANDIDATE_DONE":
      return "Implementation completed with a verified candidate. Detailed task and attempt history remains available under Implementation.";
    default:
      return "The WorkItem is complete.";
  }
};

const decodeResult = (bytes: Uint8Array): Readonly<{ kind: "MARKDOWN" | "TEXT"; value: string }> => {
  try {
    const value = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const markdown = MarkdownTextSchema.safeParse(value);
    return markdown.success ? { kind: "MARKDOWN", value: markdown.data } : { kind: "TEXT", value };
  } catch {
    const preview = Array.from(bytes.slice(0, 256), (value) => value.toString(16).padStart(2, "0")).join(" ");
    return {
      kind: "TEXT",
      value: `Binary result material (${bytes.byteLength} bytes)\n${preview}${bytes.byteLength > 256 ? " …" : ""}`,
    };
  }
};

export const TerminalResult = ({
  workItem,
  schemas,
  onOpenEvidence,
  onCreateRemediation,
}: Readonly<{
  workItem: WorkItem;
  schemas: readonly WorkItemSchemaCatalogEntry[];
  onOpenEvidence: (selection: EvidenceSelection) => void;
  onCreateRemediation?: (workItem: WorkItem) => void;
}>) => {
  const evidenceBacked = workItem.outcome === "INVESTIGATION_COMPLETE" || workItem.outcome === "AUDIT_COMPLETE";
  const candidateDone = workItem.outcome === "CANDIDATE_DONE";
  const decisionsQuery = useQuery({
    queryKey: workbenchQueryKeys.workItemDecisions(workItem.id),
    queryFn: () => api.listWorkItemDecisions(workItem.id),
    enabled: workItem.stage === "COMPLETE" && !candidateDone,
    retry: false,
  });

  const finalApprovalQuery = useQuery({
    queryKey: workbenchQueryKeys.currentApproval(workItem.id),
    queryFn: () => api.getCurrentApproval(workItem.id),
    enabled: workItem.stage === "COMPLETE",
  });
  const finalApprovalId = finalApprovalQuery.data?.id ?? null;
  const signedExecution =
    finalApprovalQuery.isSuccess &&
    finalApprovalId !== null &&
    (candidateDone || workItem.outcome === "ALREADY_SATISFIED");
  const qaHistoryQuery = useQuery({
    queryKey: workbenchQueryKeys.qaHistory(workItem.id, finalApprovalId),
    queryFn: () => {
      if (finalApprovalId === null) throw new TypeError("Final Approval identity unavailable");
      return api.listCandidateReviewEvents(workItem.id, finalApprovalId);
    },
    enabled: signedExecution && finalApprovalId !== null,
    retry: false,
  });
  const terminalR1 = !candidateDone && finalApprovalQuery.isSuccess && finalApprovalQuery.data === null;
  const artifactsQuery = useQuery({
    queryKey: workbenchQueryKeys.artifacts(workItem.id),
    queryFn: () => api.listArtifacts(workItem.id),
    enabled: terminalR1,
  });
  const runsQuery = useQuery({
    queryKey: workbenchQueryKeys.runs(workItem.id),
    queryFn: () => api.listRuns(workItem.id),
    enabled: signedExecution || terminalR1,
  });
  const tasksQuery = useQuery({
    queryKey: workbenchQueryKeys.approvalTasks(workItem.id, finalApprovalId),
    queryFn: () => {
      if (finalApprovalId === null) throw new TypeError("Final Approval identity unavailable");
      return api.listExecutionTasks(workItem.id, finalApprovalId);
    },
    enabled: signedExecution,
  });
  const relevantRuns = (runsQuery.data ?? []).filter((run) =>
    signedExecution
      ? run.executionTaskId !== null &&
        tasksQuery.data?.some((task) => task.approvalId === finalApprovalId && task.id === run.executionTaskId) === true
      : run.stage === "R1" && run.role === "STAGE",
  );
  const eventQueries = useQueries({
    queries: relevantRuns.map((run) => ({
      queryKey: workbenchQueryKeys.runEvents(run.id),
      queryFn: () => api.listRunEvents(run.id, 0),
    })),
  });
  const allEvents = eventQueries.flatMap((query) => query.data ?? []);
  const eventsPending = runsQuery.isPending || eventQueries.some((query) => query.isPending);
  const eventsFailed = runsQuery.isError || eventQueries.some((query) => query.isError);
  // The canonical current/final Approval observation returns null only after
  // terminal R1 has been proven by the daemon. The canonical selector binds
  // human decision material or retained Run evidence; no last-artifact guess.
  const selectedArtifact = ((): ArtifactRef | null => {
    if (
      !terminalR1 ||
      !decisionsQuery.isSuccess ||
      eventsPending ||
      eventsFailed ||
      !artifactsQuery.isSuccess ||
      workItem.outcome === null
    )
      return null;
    try {
      return admittedTerminalR1Artifact(
        workItem,
        relevantRuns,
        allEvents,
        artifactsQuery.data,
        [workItem.outcome],
        decisionsQuery.data,
      );
    } catch {
      return null;
    }
  })();
  const contentQuery = useQuery({
    queryKey: workbenchQueryKeys.artifactContent(selectedArtifact?.id ?? null),
    queryFn: () => {
      if (selectedArtifact === null) throw new TypeError("terminal result artifact required");
      return api.readArtifactContent(selectedArtifact.id);
    },
    enabled: selectedArtifact !== null,
  });
  const proofPending =
    finalApprovalQuery.isPending ||
    (signedExecution && (eventsPending || tasksQuery.isPending || qaHistoryQuery.isPending));
  const proofFailed = finalApprovalQuery.isError || eventsFailed || tasksQuery.isError || qaHistoryQuery.isError;
  const exactProofEvents =
    signedExecution &&
    !proofPending &&
    !proofFailed &&
    finalApprovalQuery.data != null &&
    qaHistoryQuery.isSuccess &&
    tasksQuery.isSuccess
      ? verifiedCandidateProofEvents(
          finalApprovalQuery.data,
          tasksQuery.data,
          relevantRuns,
          allEvents,
          qaHistoryQuery.data,
        )
      : null;
  // A current candidate is completed by coordinator-only VERIFIED. A retained
  // human ACCEPT is historical attribution; it cannot replace automatic
  // verification, nor does it introduce a current human acceptance step.
  const events = exactProofEvents === null ? undefined : qaHistoryQuery.data;
  const verified = events?.find((entry) => entry.event.tag === "VERIFIED");
  const accepted = events?.find((entry) => entry.event.tag === "ACCEPT");
  const terminalDecision = terminalR1 && selectedArtifact !== null ? decisionsQuery.data?.at(-1) : undefined;
  const completionProvenance = proofPending
    ? "Loading completion proof…"
    : verified !== undefined
      ? `Verified automatically · ${new Date(verified.occurredAt).toLocaleString()}`
      : accepted !== undefined && accepted.actor !== null
        ? `Historical human acceptance by ${accepted.actor} · ${new Date(accepted.occurredAt).toLocaleString()}`
        : terminalDecision !== undefined
          ? `Human phase decision · ${new Date(terminalDecision.occurredAt).toLocaleString()}`
          : exactProofEvents !== null
            ? "Completion proof unavailable."
            : "Completion provenance unavailable.";
  const historicalAcceptance =
    verified !== undefined && accepted !== undefined && accepted.actor !== null
      ? `Accepted by ${accepted.actor} · ${new Date(accepted.occurredAt).toLocaleString()}`
      : null;
  const noOpConclusions = (exactProofEvents ?? []).flatMap((event) => {
    if (event.event.tag !== "TASK_ALREADY_SATISFIED") return [];
    const run = relevantRuns.find((candidate) => candidate.id === event.runId);
    const task = tasksQuery.data?.find(
      (candidate) => candidate.approvalId === finalApprovalId && candidate.id === run?.executionTaskId,
    );
    return task === undefined ? [] : [{ id: event.id, objective: task.objective, summary: event.event.summary }];
  });
  const candidateEvidence = (exactProofEvents ?? []).flatMap((event: RunEvent) => {
    const run = relevantRuns.find((candidate) => candidate.id === event.runId);
    return run === undefined
      ? []
      : eventEvidence(event).map((proof) => ({
          runId: run.id,
          role: run.role,
          attempt: run.attempt,
          proof,
        }));
  });
  const uniqueCandidateEvidence = candidateEvidence.filter(
    (candidate, index, all) =>
      all.findIndex(
        (other) => other.runId === candidate.runId && other.proof.relativePath === candidate.proof.relativePath,
      ) === index,
  );

  const linkedRemediationAvailable =
    terminalR1 &&
    selectedArtifact !== null &&
    schemas.some(
      (schema) => schema.authoringDefault && linkedRemediationIsAllowed(workItem, workItem.projectId, schema.schemaId),
    );
  const material = (
    <WorkbenchResult
      title={workOutcomeProductLabel(workItem.outcome)}
      status={<WorkbenchStatus tone={candidateDone || evidenceBacked ? "success" : "neutral"} label="Complete" />}
      summary={resultExplanation(workItem)}
      action={
        linkedRemediationAvailable && onCreateRemediation !== undefined ? (
          <WorkbenchAction
            label="Create linked remediation"
            tone="primary"
            onClick={() => onCreateRemediation(workItem)}
          />
        ) : undefined
      }
      resources={
        candidateDone || signedExecution
          ? {
              title: candidateDone ? "Verified candidate resources" : "No change required",
              content: (
                <div data-testid={candidateDone ? "candidate-result-material" : "no-op-result-material"}>
                  <WorkbenchFacts
                    label="Completion provenance"
                    items={[
                      { id: "completion-proof", label: "Completion proof", value: completionProvenance },
                      ...(historicalAcceptance === null
                        ? []
                        : [
                            {
                              id: "historical-acceptance",
                              label: "Historical human acceptance",
                              value: historicalAcceptance,
                            },
                          ]),
                    ]}
                  />
                  {noOpConclusions.length === 0 ? null : (
                    <WorkbenchResourceList
                      items={noOpConclusions.map((conclusion) => ({
                        id: conclusion.id,
                        label: conclusion.objective,
                        detail: conclusion.summary,
                      }))}
                    />
                  )}
                  {proofPending ? (
                    <WorkbenchState kind="loading" title="Loading execution proof…" />
                  ) : proofFailed || exactProofEvents === null ? (
                    <WorkbenchState
                      kind="error"
                      title={candidateDone ? "Candidate resources unavailable" : "No-op proof unavailable"}
                      description="The exact terminal execution evidence could not be established."
                    />
                  ) : uniqueCandidateEvidence.length === 0 ? (
                    candidateDone ? (
                      <WorkbenchState
                        kind="empty"
                        title="No exact verified candidate resource is available"
                        description="The verified task and attempt history remains available under Implementation."
                      />
                    ) : null
                  ) : (
                    <WorkbenchResourceList
                      items={uniqueCandidateEvidence.map((candidate, index) => {
                        const label = `${runRoleLabel(candidate.role)} evidence ${index + 1}`;
                        return {
                          id: `${candidate.runId}:${candidate.proof.relativePath}`,
                          label,
                          detail: `Attempt ${candidate.attempt} · ${candidate.proof.mediaType}`,
                          action: (
                            <WorkbenchAction
                              label={`Open ${label}`}
                              tone="secondary"
                              onClick={() =>
                                onOpenEvidence({
                                  kind: "EVIDENCE",
                                  runId: candidate.runId,
                                  relativePath: candidate.proof.relativePath,
                                })
                              }
                            />
                          ),
                        };
                      })}
                    />
                  )}
                </div>
              ),
            }
          : undefined
      }
      sections={
        !candidateDone && !signedExecution && (terminalR1 || finalApprovalQuery.isPending || finalApprovalQuery.isError)
          ? [
              {
                content: (
                  <div data-testid="result-material">
                    {finalApprovalQuery.isPending ||
                    (terminalR1 && (eventsPending || artifactsQuery.isPending || decisionsQuery.isPending)) ? (
                      <WorkbenchState kind="loading" title="Loading result…" />
                    ) : finalApprovalQuery.isError ||
                      eventsFailed ||
                      artifactsQuery.isError ||
                      decisionsQuery.isError ||
                      selectedArtifact === null ? (
                      <WorkbenchState
                        kind="error"
                        title="Result unavailable"
                        description="The exact admitted terminal Research output could not be resolved."
                      />
                    ) : contentQuery.isPending ? (
                      <WorkbenchState kind="loading" title="Loading result document…" />
                    ) : contentQuery.isError ? (
                      <WorkbenchState
                        kind="error"
                        title="Result document unavailable"
                        description="The exact admitted result bytes could not be read."
                      />
                    ) : contentQuery.data === undefined ? null : (
                      (() => {
                        const content = decodeResult(contentQuery.data);
                        return content.kind === "MARKDOWN" ? (
                          <div className="order-terminal-markdown">
                            <Markdown contentWidth="var(--order-prose-max-width)" contentAlign="start">
                              {content.value}
                            </Markdown>
                          </div>
                        ) : (
                          <div className="order-terminal-code">
                            <CodeBlock code={content.value} language="plaintext" hasCopyButton width="100%" />
                          </div>
                        );
                      })()
                    )}
                  </div>
                ),
              },
            ]
          : []
      }
    />
  );

  return (
    <div data-testid="result-workspace">
      <WorkbenchSurface material={material} />
    </div>
  );
};
