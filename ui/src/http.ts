import {
  ApprovalSchema,
  AbsoluteDirectoryPathSchema,
  AgentInstructionsPutSchema,
  AgentInstructionsStateSchema,
  CandidateReviewEventSchema,
  QaReportCommandSchema,
  QaSubmitCommandSchema,
  QaRetestFailedCommandSchema,
  QaDispositionCommandSchema,
  QaReanalysisCommandSchema,
  QaAcceptCommandSchema,
  QaPrepareTestCopyCommandSchema,
  ReconcileWorkItemSourcesCommandSchema,
  type CandidateReviewEvent,
  ArtifactRefSchema,
  CommitWorkItemDocumentationSchema,
  ConnectRepositorySchema,
  ConnectedRepositoryStateSchema,
  UpdateRepositoryGitIdentitySchema,
  CreateWorkItemSourceSchema,
  DisconnectRepositorySchema,
  ExpectedHashMarkdownWriteSchema,
  ExpectedHashWorkItemBodyWriteSchema,
  ExpectedHashWriteResultSchema,
  ExecutionTaskSchema,
  type ExecutionTaskAction,
  ActivateOpenCodeAccountSchema,
  InstallationReadinessSchema,
  MigrateWorkItemDocumentRootSchema,
  OpenCodeAccountIdSchema,
  OpenCodeModelRefSchema,
  OrderConfigStateSchema,
  OpenCodeAccountLoginAttemptSchema,
  OpenCodeAccountStateSchema,
  RemoveOpenCodeAccountSchema,
  RenameOpenCodeAccountSchema,
  StartOpenCodeAccountLoginSchema,
  SetWorkItemArchivedSchema,
  OrderHttpErrorSchema,
  ReconcileWorkItemAuthoritySchema,
  ResumeWorkItemSchema,
  StartWorkItemRunSchema,
  RunEventSchema,
  ProjectManifestSchema,
  RunSchema,
  Sha256Schema,
  SignoffPackageSchema,
  UpdateConfiguredModelSchema,
  UpdateReferenceRootsSchema,
  UpdateWorkItemTitleSchema,
  WorkItemDocumentationCommitSchema,
  WorkItemDocumentationGitStatusSchema,
  WorkItemSchema,
  WorkItemSchemaCatalogEntrySchema,
  WorkItemSourceDiagnosticsSchema,
  WorkItemSourceReconciliationSchema,
  WorkItemSourceSnapshotSchema,
  type AgentInstructionsPut,
  type AgentInstructionsState,
  type Approval,
  type AuthorityRef,
  type ArtifactRef,
  type CommitWorkItemDocumentation,
  type ConnectRepository,
  type ConnectedRepositoryState,
  type UpdateRepositoryGitIdentity,
  type CreateWorkItemSource,
  type DisconnectRepository,
  type ExpectedHashMarkdownWrite,
  type ExpectedHashWorkItemBodyWrite,
  type ExpectedHashWriteResult,
  type ExecutionTask,
  type ExecutionTaskId,
  type ActivateOpenCodeAccount,
  type InstallationReadiness,
  type MigrateWorkItemDocumentRoot,
  type OpenCodeAccountId,
  type OpenCodeAccountLoginAttempt,
  type OpenCodeAccountState,
  type OpenCodeModelRef,
  type OrderConfigState,
  type OrderHttpError,
  type ReconcileWorkItemAuthority,
  type StartWorkItemRun,
  type RemoveOpenCodeAccount,
  type RenameOpenCodeAccount,
  type StartOpenCodeAccountLogin,
  type ProjectManifest,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunId,
  type Sha256,
  type SignoffPackage,
  type SetWorkItemArchived,
  type UpdateConfiguredModel,
  type UpdateReferenceRoots,
  type UpdateWorkItemTitle,
  type WorkItem,
  type WorkItemDocumentationCommit,
  type WorkItemDocumentationGitStatus,
  type WorkItemId,
  type WorkItemSchemaCatalogEntry,
  type WorkItemSourceDiagnostic,
  type WorkItemSourceReconciliation,
  type WorkItemSourceSnapshot,
} from "../../src/core/contracts.ts";

export type OrderHttpRequestFailure = Error & Readonly<{
  status: number;
  orderError: OrderHttpError;
}>;

export const isOrderHttpRequestFailure = (
  error: unknown,
): error is OrderHttpRequestFailure =>
  error instanceof Error &&
  "status" in error &&
  typeof error.status === "number" &&
  "orderError" in error &&
  OrderHttpErrorSchema.safeParse(error.orderError).success;

export const isCurrentStateConflict = (
  error: unknown,
): error is OrderHttpRequestFailure =>
  isOrderHttpRequestFailure(error) &&
  error.orderError.code === "CURRENT_STATE_CONFLICT";

export const sourceSettlementDiagnostic = (error: unknown): WorkItemSourceDiagnostic | null =>
  isOrderHttpRequestFailure(error) &&
  error.orderError.sourceDiagnostic?.code === "SOURCE_SETTLEMENT_REQUIRED"
    ? error.orderError.sourceDiagnostic : null;

const requestFailure = (
  status: number,
  orderError: OrderHttpError,
): OrderHttpRequestFailure =>
  Object.assign(new Error(orderError.message), {
    status,
    orderError: OrderHttpErrorSchema.parse(orderError),
  });

const request = async (path: string, init: RequestInit = {}): Promise<Response> => {
  if (!path.startsWith("/api/")) {
    throw new TypeError("Order browser requests must use relative /api paths");
  }
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
  });
  if (response.ok) return response;

  let value: unknown;
  try {
    value = await response.json();
  } catch (error) {
    throw new TypeError(
      `Order daemon returned non-JSON API failure HTTP ${response.status}`,
      { cause: error },
    );
  }
  const orderError = OrderHttpErrorSchema.parse(value);
  throw requestFailure(response.status, orderError);
};

const json = async (path: string, init?: RequestInit): Promise<unknown> =>
  (await request(path, init)).json();

const mutation = (
  method: "DELETE" | "PATCH" | "POST" | "PUT",
  body: unknown,
): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const listWorkItems = async (): Promise<readonly WorkItem[]> =>
  WorkItemSchema.array().parse(await json("/api/work-items"));

export const listWorkItemsIncludingArchived = async (): Promise<readonly WorkItem[]> =>
  WorkItemSchema.array().parse(await json("/api/work-items?includeArchived=true"));

export const getWorkItem = async (
  workItemId: WorkItemId,
): Promise<WorkItem> =>
  WorkItemSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}`,
  ));

export const observeWorkItemAuthorityCurrentness = async (
  workItemId: WorkItemId,
  expectedStage: WorkItem["stage"],
  expectedIdentity: string | null,
): Promise<WorkItem> => {
  const params = new URLSearchParams({view:"authority-currentness",expectedStage});
  params.set(expectedStage === "EXECUTION" ? "expectedApprovalId" : "expectedRunId",expectedIdentity ?? "none");
  const observed = WorkItemSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}?${params}`,
  ));
  if (observed.id !== workItemId || observed.stage !== expectedStage)
    throw new TypeError("authority currentness response owner changed");
  return observed;
};

export const listWorkItemSchemas = async (): Promise<readonly WorkItemSchemaCatalogEntry[]> =>
  WorkItemSchemaCatalogEntrySchema.array().parse(await json("/api/work-item-schemas"));

export const listProjects = async (): Promise<readonly ProjectManifest[]> =>
  ProjectManifestSchema.array().parse(await json("/api/projects"));

export const listWorkItemSourceDiagnostics = async (): Promise<readonly WorkItemSourceDiagnostic[]> =>
  WorkItemSourceDiagnosticsSchema.parse(await json("/api/work-item-sources/diagnostics"));

export const reconcileWorkItemSources = async (): Promise<WorkItemSourceReconciliation> =>
  WorkItemSourceReconciliationSchema.parse(await json(
    "/api/work-item-sources/reconcile",
    mutation("POST", {}),
  ));

export const reconcileRepositorySources = async (
  repositoryRoot: string, expectedManifestSha256: ConnectedRepositoryState["manifestSha256"],
): Promise<WorkItemSourceReconciliation> =>
  WorkItemSourceReconciliationSchema.parse(await json(
    "/api/work-item-sources/reconcile",
    mutation("POST", ReconcileWorkItemSourcesCommandSchema.parse({repositoryRoot, expectedManifestSha256})),
  ));

export const reconcileProjectSources = async (
  projectId: string, repositoryRoot?: string,
): Promise<WorkItemSourceReconciliation> => {
  const matches = (await getConnectedRepositories()).filter(row => row.projectId === projectId);
  const selected = matches.length === 1 ? matches[0]! : null;
  if (selected === null || (repositoryRoot !== undefined && selected.repositoryRoot !== repositoryRoot) ||
      selected.workItemsRoot === null || selected.manifestSha256 === null ||
      (selected.status !== "READY" &&
        !(selected.attention.length === 1 && selected.attention[0] === "WORKITEM_ROOT_INVALID"))) {
    throw new TypeError("No unique, currently identified repository root is available for source reconciliation");
  }
  return reconcileRepositorySources(selected.repositoryRoot, selected.manifestSha256);
};

export const readReconciledWorkItem = async (
  projectId: string, workItemId: WorkItemId, sourcePath: string, repositoryRoot?: string,
): Promise<WorkItem | null> => {
  const repositories = (await getConnectedRepositories()).filter(row => row.projectId === projectId);
  if (repositories.length !== 1 || repositories[0]!.status !== "READY" ||
      (repositoryRoot !== undefined && repositories[0]!.repositoryRoot !== repositoryRoot)) {
    throw new TypeError("Current repository identity is not proved");
  }
  const root = repositories[0]!.repositoryRoot;
  const rows = (await listWorkItemsIncludingArchived()).filter(item => item.id === workItemId);
  if (rows.length === 0) return null;
  if (rows.length !== 1) throw new TypeError("WorkItem identity is ambiguous");
  const [item, source] = await Promise.all([getWorkItem(workItemId), getWorkItemSource(workItemId)]);
  if (item.id !== workItemId || item.projectId !== projectId || item.repositoryRoot !== root ||
      item.sourcePath !== sourcePath || source.path !== sourcePath ||
      source.metadata.id !== workItemId || source.metadata.projectId !== projectId ||
      source.sha256 !== item.sourceSha256) {
    throw new TypeError("Current WorkItem source identity is not proved");
  }
  return item;
};

export const createWorkItem = async (
  input: CreateWorkItemSource,
): Promise<WorkItem> =>
  WorkItemSchema.parse(await json(
    "/api/work-items",
    mutation("POST", CreateWorkItemSourceSchema.parse(input)),
  ));

export const getWorkItemSource = async (
  workItemId: WorkItemId,
): Promise<WorkItemSourceSnapshot> =>
  WorkItemSourceSnapshotSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/source`,
  ));

export const saveWorkItemSource = async (
  workItemId: WorkItemId,
  input: ExpectedHashMarkdownWrite,
): Promise<ExpectedHashWriteResult> =>
  ExpectedHashWriteResultSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/source`,
    mutation("PUT", ExpectedHashMarkdownWriteSchema.parse(input)),
  ));

export const saveWorkItemSourceBody = async (
  workItemId: WorkItemId,
  input: ExpectedHashWorkItemBodyWrite,
): Promise<ExpectedHashWriteResult> =>
  ExpectedHashWriteResultSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/source/body`,
    mutation("PUT", ExpectedHashWorkItemBodyWriteSchema.parse(input)),
  ));

export const updateWorkItemTitle = async (
  workItemId: WorkItemId,
  input: UpdateWorkItemTitle,
): Promise<ExpectedHashWriteResult> =>
  ExpectedHashWriteResultSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/title`,
    mutation("PATCH", UpdateWorkItemTitleSchema.parse(input)),
  ));

export const setWorkItemArchived = async (
  workItemId: WorkItemId,
  input: SetWorkItemArchived,
): Promise<WorkItem> =>
  WorkItemSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/archive`,
    mutation("PATCH", SetWorkItemArchivedSchema.parse(input)),
  ));

export const getWorkItemDocumentationGitStatus = async (
  workItemId: WorkItemId,
): Promise<WorkItemDocumentationGitStatus> =>
  WorkItemDocumentationGitStatusSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/documentation-git-status`,
  ));

export const commitWorkItemDocumentation = async (
  workItemId: WorkItemId,
  input: CommitWorkItemDocumentation,
): Promise<WorkItemDocumentationCommit> =>
  WorkItemDocumentationCommitSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/documentation-commit`,
    mutation("POST", CommitWorkItemDocumentationSchema.parse(input)),
  ));

export const listArtifacts = async (
  workItemId: WorkItemId,
): Promise<readonly ArtifactRef[]> =>
  ArtifactRefSchema.array().parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/artifacts`,
  ));

export const listLifecycleArtifacts = async (
  workItemId: WorkItemId,
): Promise<readonly ArtifactRef[]> =>
  ArtifactRefSchema.array().parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/lifecycle-artifacts`,
  ));

export const getCurrentApproval = async (workItemId: WorkItemId): Promise<Approval | null> =>
  ApprovalSchema.nullable().parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/current-approval`,
  ));

export const listApprovals = async (workItemId: WorkItemId): Promise<readonly Approval[]> =>
  ApprovalSchema.array().parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/approvals`,
  ));

export const listApprovalArtifacts = async (
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  criterion?: Readonly<{ taskId: ExecutionTask["id"]; acceptanceRef: AuthorityRef }>,
): Promise<readonly ArtifactRef[]> => {
  const query = criterion === undefined ? "" : "?" + new URLSearchParams({
    taskId: criterion.taskId, acceptanceRef: criterion.acceptanceRef,
  }).toString();
  const artifacts = ArtifactRefSchema.array().parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/approvals/${encodeURIComponent(approvalId)}/artifacts${query}`,
  ));
  if (criterion !== undefined && artifacts.length !== 1) throw new TypeError("Expected exactly one signed criterion document");
  return artifacts;
};

const approvalQaPath = (workItemId: WorkItemId, approvalId: Approval["id"]): string =>
  `/api/work-items/${encodeURIComponent(workItemId)}/approvals/${encodeURIComponent(approvalId)}`;

export const listCandidateReviewEvents = async (
  workItemId: WorkItemId, approvalId: Approval["id"], expectedReviewSequence?: number, signal?: AbortSignal,
): Promise<readonly CandidateReviewEvent[]> =>
  CandidateReviewEventSchema.array().parse(await json(
    approvalQaPath(workItemId, approvalId) + "/qa-events" +
      (expectedReviewSequence === undefined ? "" : "?expectedReviewSequence=" + expectedReviewSequence),
    signal===undefined?undefined:{signal},
  ));

export const reportCandidateFinding = async (
  workItemId: WorkItemId, approvalId: Approval["id"], command: ReturnType<typeof QaReportCommandSchema.parse>,
): Promise<CandidateReviewEvent> =>
  CandidateReviewEventSchema.parse(await json(
    approvalQaPath(workItemId, approvalId) + "/qa/report", mutation("POST", QaReportCommandSchema.parse(command)),
  ));

export const submitCandidateFindings = async (
  workItemId: WorkItemId, approvalId: Approval["id"], command: ReturnType<typeof QaSubmitCommandSchema.parse>,
): Promise<CandidateReviewEvent> =>
  CandidateReviewEventSchema.parse(await json(
    approvalQaPath(workItemId, approvalId) + "/qa/submit", mutation("POST", QaSubmitCommandSchema.parse(command)),
  ));

export const recordCandidateRetestFailure = async (
  workItemId: WorkItemId, approvalId: Approval["id"], command: ReturnType<typeof QaRetestFailedCommandSchema.parse>,
): Promise<CandidateReviewEvent> =>
  CandidateReviewEventSchema.parse(await json(
    approvalQaPath(workItemId, approvalId) + "/qa/retest-failed", mutation("POST", QaRetestFailedCommandSchema.parse(command)),
  ));

export const recordCandidateDisposition = async (
  workItemId: WorkItemId, approvalId: Approval["id"], command: ReturnType<typeof QaDispositionCommandSchema.parse>,
): Promise<CandidateReviewEvent> =>
  CandidateReviewEventSchema.parse(await json(
    approvalQaPath(workItemId, approvalId) + "/qa/disposition", mutation("POST", QaDispositionCommandSchema.parse(command)),
  ));

export const requestCandidateReanalysis = async (
  workItemId: WorkItemId, approvalId: Approval["id"], command: ReturnType<typeof QaReanalysisCommandSchema.parse>,
): Promise<CandidateReviewEvent> =>
  CandidateReviewEventSchema.parse(await json(
    approvalQaPath(workItemId, approvalId) + "/qa/reanalysis", mutation("POST", QaReanalysisCommandSchema.parse(command)),
  ));

export const acceptCandidate = async (
  workItemId: WorkItemId, approvalId: Approval["id"], command: ReturnType<typeof QaAcceptCommandSchema.parse>,
): Promise<CandidateReviewEvent> =>
  CandidateReviewEventSchema.parse(await json(
    approvalQaPath(workItemId, approvalId) + "/qa/accept", mutation("POST", QaAcceptCommandSchema.parse(command)),
  ));

export const prepareCandidateTestCopy = async (
  workItemId: WorkItemId, approvalId: Approval["id"], command: ReturnType<typeof QaPrepareTestCopyCommandSchema.parse>,
): Promise<string> =>
  AbsoluteDirectoryPathSchema.parse(await json(
    approvalQaPath(workItemId, approvalId) + "/qa/prepare-test-copy", mutation("POST", QaPrepareTestCopyCommandSchema.parse(command)),
  ));

export const reconcileAcceptanceSource = async (
  workItemId: WorkItemId, expectedApprovalId: Approval["id"], expectedReviewSequence: number,
): Promise<WorkItemSourceReconciliation> =>
  WorkItemSourceReconciliationSchema.parse(await json(
    "/api/work-item-sources/reconcile",
    mutation("POST", ReconcileWorkItemSourcesCommandSchema.parse({workItemId, expectedApprovalId, expectedReviewSequence})),
  ));

export const listExecutionTasks = async (
  workItemId: WorkItemId,
  approvalId?: Approval["id"],
): Promise<readonly ExecutionTask[]> => {
  const query = approvalId === undefined ? "" : `?approvalId=${encodeURIComponent(approvalId)}`;
  const tasks = ExecutionTaskSchema.array().parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/tasks${query}`,
  ));
  if (approvalId !== undefined && tasks.some(task => task.approvalId !== approvalId)) {
    throw new TypeError("task response does not match selected Approval");
  }
  return tasks;
};

export const observeExecutionTaskActionEligibility = async (
  workItemId: WorkItemId,
  task: ExecutionTask,
  action: ExecutionTaskAction,
  expectedRunId: RunId | null,
  expectedRunEventSequence: number,
): Promise<ExecutionTask> => {
  const query = new URLSearchParams({
    view: "action-eligibility", action, expectedApprovalId: task.approvalId,
    executionTaskId: task.id, expectedRunId: expectedRunId ?? "none",
    expectedRunEventSequence: String(expectedRunEventSequence),
  });
  const observed = ExecutionTaskSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/tasks?${query}`,
  ));
  if (observed.id !== task.id || observed.approvalId !== task.approvalId ||
      observed.state !== task.state) throw new TypeError("execution eligibility identity changed");
  return observed;
};

export const listSignoffPackageArtifacts = async (
  workItemId: WorkItemId,
  expectedPackageHash: Sha256,
): Promise<readonly ArtifactRef[]> =>
  ArtifactRefSchema.array().parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/signoff-package/artifacts?expectedPackageHash=${encodeURIComponent(expectedPackageHash)}`,
  ));

export const getSignoffPackage = async (
  workItemId: WorkItemId,
): Promise<SignoffPackage> =>
  SignoffPackageSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/signoff-package`,
  ));

export const listRuns = async (
  workItemId: WorkItemId,
): Promise<readonly Run[]> =>
  RunSchema.array().parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/runs`,
  ));

export const listRunEvents = async (
  runId: RunId,
  afterSequence: number,
): Promise<readonly RunEvent[]> =>
  RunEventSchema.array().parse(await json(
    `/api/runs/${encodeURIComponent(runId)}/events?afterSequence=${afterSequence}`,
  ));

export const startInteractiveRun = async (
  workItemId: WorkItemId,
  command: StartWorkItemRun = { mode: "INTERACTIVE" },
): Promise<Run> =>
  RunSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/runs`,
    mutation("POST", StartWorkItemRunSchema.parse(command)),
  ));

export const submitRunInput = async (
  runId: RunId,
  text: string,
  requestEventId: RunEventId | null,
): Promise<RunEvent> =>
  RunEventSchema.parse(await json(
    `/api/runs/${encodeURIComponent(runId)}/input`,
    mutation("POST", { text, requestEventId }),
  ));

export const cancelRun = async (runId: RunId): Promise<Run> =>
  RunSchema.parse(await json(
    `/api/runs/${encodeURIComponent(runId)}/cancel`,
    mutation("POST", {}),
  ));

export const resumeWorkItem = async (
  workItemId: WorkItemId,
): Promise<WorkItem> =>
  WorkItemSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/resume`,
    mutation("POST", {}),
  ));

// Execution-stage resume targets one exact signed task; stage resume above
// keeps the empty body. No alternate endpoint or transport DTO is introduced.
export const resumeExecutionTask = async (
  workItemId: WorkItemId,
  executionTaskId: ExecutionTaskId,
  expectedApprovalId: Approval["id"],
  expectedRunId: RunId,
): Promise<WorkItem> =>
  WorkItemSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/resume`,
    mutation("POST", ResumeWorkItemSchema.parse({
      executionTaskId, expectedApprovalId, expectedRunId,
    })),
  ));

export const reconcileWorkItemAuthority = async (
  workItemId: WorkItemId,
  input: ReconcileWorkItemAuthority,
): Promise<WorkItem> =>
  WorkItemSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/reconcile-authority`,
    mutation("POST", ReconcileWorkItemAuthoritySchema.parse(input)),
  ));

export const signOffWorkItem = async (
  workItemId: WorkItemId,
  expectedPackageHash: string,
  approvedBy: string,
): Promise<Approval> =>
  ApprovalSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/signoff`,
    mutation("POST", {
      expectedPackageHash: Sha256Schema.parse(expectedPackageHash),
      approvedBy,
    }),
  ));

export const readProposalTarget = async (
  proposalEventId: RunEventId,
): Promise<Uint8Array> =>
  new Uint8Array(await (
    await request(
      `/api/run-events/${encodeURIComponent(proposalEventId)}/proposal-target`,
    )
  ).arrayBuffer());

// P6 §18 read-only pending-adoption proof. This is an independent observation
// keyed by exact proposal identity and Run sequence; it returns the unchanged
// persisted CREATED RunEvent, never an eligibility model or an authority grant.
// Raw target inspection above remains a separate, independent observation.
export const observeProposalAdoptionEligibility = async (
  proposalEventId: RunEventId,
  expectedRunEventSequence: number,
): Promise<RunEvent> => {
  if (!Number.isInteger(expectedRunEventSequence) || expectedRunEventSequence < 0) {
    throw new TypeError("proposal eligibility requires a canonical nonnegative sequence");
  }
  const query = new URLSearchParams({
    view: "adoption-eligibility",
    expectedRunEventSequence: String(expectedRunEventSequence),
  });
  const observed = RunEventSchema.parse(await json(
    `/api/run-events/${encodeURIComponent(proposalEventId)}/proposal-target?${query}`,
  ));
  if (observed.id !== proposalEventId ||
      observed.event.tag !== "ARTIFACT_PROPOSAL_CREATED") {
    throw new TypeError("proposal eligibility response is not the exact CREATED event");
  }
  return observed;
};

export const adoptProposal = async (
  proposalEventId: RunEventId,
): Promise<ArtifactRef> =>
  ArtifactRefSchema.parse(await json(
    `/api/run-events/${encodeURIComponent(proposalEventId)}/adopt`,
    mutation("POST", {}),
  ));

export const rejectProposal = async (
  proposalEventId: RunEventId,
): Promise<RunEvent> => {
  const event = RunEventSchema.parse(await json(
    `/api/run-events/${encodeURIComponent(proposalEventId)}/reject`,
    mutation("POST", {}),
  ));
  if (event.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
      event.event.proposalEventId !== proposalEventId ||
      event.event.disposition !== "REJECTED") {
    throw new TypeError("proposal rejection response did not match the requested proposal");
  }
  return event;
};

export const startExecutionTask = async (
  workItemId: WorkItemId,
  executionTaskId: ExecutionTask["id"],
): Promise<Run> =>
  RunSchema.parse(await json(
    `/api/work-items/${encodeURIComponent(workItemId)}/tasks/${encodeURIComponent(executionTaskId)}/start`,
    mutation("POST", {}),
  ));

export const readArtifactContent = async (
  artifactId: ArtifactRef["id"],
): Promise<Uint8Array> =>
  new Uint8Array(await (
    await request(`/api/artifacts/${encodeURIComponent(artifactId)}/content`)
  ).arrayBuffer());

export const saveArtifactContent = async (
  artifactId: ArtifactRef["id"],
  input: ExpectedHashMarkdownWrite,
): Promise<ExpectedHashWriteResult> =>
  ExpectedHashWriteResultSchema.parse(await json(
    `/api/artifacts/${encodeURIComponent(artifactId)}/content`,
    mutation("PUT", ExpectedHashMarkdownWriteSchema.parse(input)),
  ));

export const readEvidence = async (
  runId: RunId,
  relativePath: string,
): Promise<Uint8Array> =>
  new Uint8Array(await (
    await request(
      `/api/runs/${encodeURIComponent(runId)}/evidence?path=${encodeURIComponent(relativePath)}`,
    )
  ).arrayBuffer());


export const getOrderConfigState = async (): Promise<OrderConfigState> =>
  OrderConfigStateSchema.parse(await json("/api/settings/config"));

export const getAgentInstructionsState = async (): Promise<AgentInstructionsState> =>
  AgentInstructionsStateSchema.parse(await json("/api/settings/agent-instructions"));

export const putAgentInstructions = async (
  input: AgentInstructionsPut,
): Promise<AgentInstructionsState> =>
  AgentInstructionsStateSchema.parse(await json(
    "/api/settings/agent-instructions",
    mutation("PUT", AgentInstructionsPutSchema.parse(input)),
  ));

export const getInstallationReadiness = async (): Promise<InstallationReadiness> =>
  InstallationReadinessSchema.parse(await json("/api/settings/readiness"));

export const getConnectedRepositories = async (): Promise<readonly ConnectedRepositoryState[]> =>
  ConnectedRepositoryStateSchema.array().readonly().parse(
    await json("/api/settings/repositories"),
  );

export const inspectRepositoryCandidate = async (root: string): Promise<ConnectedRepositoryState> => {
  const exact = AbsoluteDirectoryPathSchema.parse(root);
  const rows = ConnectedRepositoryStateSchema.array().length(1).parse(
    await json("/api/settings/repositories?candidateRoot="+encodeURIComponent(exact)));
  const result = rows[0]!;
  if (result.repositoryRoot !== exact) throw new TypeError("candidate repository identity changed");
  return result;
};

export const getAvailableOpenCodeModels = async (): Promise<readonly OpenCodeModelRef[]> =>
  OpenCodeModelRefSchema.array().readonly().parse(await json("/api/settings/models"));

export const connectRepository = async (
  input: ConnectRepository,
) =>
  await json(
    "/api/settings/repositories/connect",
    mutation("POST", ConnectRepositorySchema.parse(input)),
  );

export const updateRepositoryGitIdentity = async (
  input: UpdateRepositoryGitIdentity,
): Promise<ConnectedRepositoryState> =>
  ConnectedRepositoryStateSchema.parse(await json(
    "/api/settings/repositories/git-identity",
    mutation("PUT", UpdateRepositoryGitIdentitySchema.parse(input)),
  ));

export const disconnectRepository = async (
  input: DisconnectRepository,
) =>
  await json(
    "/api/settings/repositories/disconnect",
    mutation("POST", DisconnectRepositorySchema.parse(input)),
  );

const activatedConfigState = (response: unknown): OrderConfigState => {
  if (typeof response !== "object" || response === null || !("configState" in response)) {
    throw new TypeError("Settings activation response has no configuration state");
  }
  return OrderConfigStateSchema.parse(response.configState);
};

export const updateConfiguredModel = async (
  input: UpdateConfiguredModel,
): Promise<OrderConfigState> =>
  activatedConfigState(await json(
    "/api/settings/model",
    mutation("PUT", UpdateConfiguredModelSchema.parse(input)),
  ));

export const updateReferenceRoots = async (
  input: UpdateReferenceRoots,
): Promise<OrderConfigState> =>
  activatedConfigState(await json(
    "/api/settings/reference-roots",
    mutation("PUT", UpdateReferenceRootsSchema.parse(input)),
  ));

export const migrateWorkItemDocumentRoot = async (
  input: MigrateWorkItemDocumentRoot,
): Promise<ConnectedRepositoryState> =>
  ConnectedRepositoryStateSchema.parse(await json(
    "/api/settings/repositories/document-root",
    mutation("PUT", MigrateWorkItemDocumentRootSchema.parse(input)),
  ));

export const getOpenCodeAccountState = async (): Promise<OpenCodeAccountState> =>
  OpenCodeAccountStateSchema.parse(await json("/api/opencode/accounts"));

export const activateOpenCodeAccount = async (
  accountId: OpenCodeAccountId,
  input: ActivateOpenCodeAccount,
): Promise<OpenCodeAccountState> =>
  OpenCodeAccountStateSchema.parse(await json(
    `/api/opencode/accounts/${encodeURIComponent(OpenCodeAccountIdSchema.parse(accountId))}/activate`,
    mutation("POST", ActivateOpenCodeAccountSchema.parse(input)),
  ));

export const renameOpenCodeAccount = async (
  accountId: OpenCodeAccountId,
  input: RenameOpenCodeAccount,
): Promise<OpenCodeAccountState> =>
  OpenCodeAccountStateSchema.parse(await json(
    `/api/opencode/accounts/${encodeURIComponent(OpenCodeAccountIdSchema.parse(accountId))}`,
    mutation("PATCH", RenameOpenCodeAccountSchema.parse(input)),
  ));

export const removeOpenCodeAccount = async (
  accountId: OpenCodeAccountId,
  input: RemoveOpenCodeAccount,
): Promise<OpenCodeAccountState> =>
  OpenCodeAccountStateSchema.parse(await json(
    `/api/opencode/accounts/${encodeURIComponent(OpenCodeAccountIdSchema.parse(accountId))}`,
    mutation("DELETE", RemoveOpenCodeAccountSchema.parse(input)),
  ));

export const startOpenCodeAccountLogin = async (
  input: StartOpenCodeAccountLogin,
): Promise<OpenCodeAccountLoginAttempt> =>
  OpenCodeAccountLoginAttemptSchema.parse(await json(
    "/api/opencode/accounts/login",
    mutation("POST", StartOpenCodeAccountLoginSchema.parse(input)),
  ));

export const getOpenCodeAccountLogin = async (
  attemptId: OpenCodeAccountLoginAttempt["id"],
): Promise<OpenCodeAccountLoginAttempt> =>
  OpenCodeAccountLoginAttemptSchema.parse(await json(
    `/api/opencode/accounts/login/${encodeURIComponent(attemptId)}`,
  ));

export const cancelOpenCodeAccountLogin = async (
  attemptId: OpenCodeAccountLoginAttempt["id"],
): Promise<void> => {
  await request(
    `/api/opencode/accounts/login/${encodeURIComponent(attemptId)}`,
    { method: "DELETE" },
  );
};
