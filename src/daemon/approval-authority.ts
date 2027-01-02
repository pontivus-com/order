import {
  applicableOrderSource,
  assertSignedClosureMembers,
  type SignedClosure,
  selectOrderAuthorityRanges,
  selectSignedExecutionPromptMaterial,
  signedAuthorityMember,
  signedContextUsesV4,
  signedOperationMaterialMembers,
} from "../core/authority-selection.ts";
import {
  candidateFindingDispositions,
  candidateMembershipCanonicalJson,
  candidateSubmissionEvents,
  linkedSubmission,
  orderedCandidateReviewEvents,
  reconstructCandidateRounds,
  terminalExecutionMembers,
  verifyCandidateRoundHashes,
} from "../core/candidate-verification";
import { canonicalApprovalPackageJson, canonicalJson, signedArtifactIdentity } from "../core/canonical.ts";
import {
  type Approval,
  ApprovalSchema,
  type ArtifactRef,
  type ArtifactRefId,
  type AuthorityRef,
  type CandidateReviewEvent,
  type CandidateReviewEventId,
  type ExecutionTask,
  type ExecutionTaskId,
  type ExternalArtifactRef,
  type GitCommit,
  type ProjectManifest,
  type ReadinessEdit,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunRole,
  type Sha256,
  type SignoffPackage,
  SignoffPackageSchema,
  type UpstreamReturnStage,
  UpstreamReturnStageSchema,
  type WorkItem,
  type WorkItemId,
} from "../core/contracts.ts";
import {
  admitSignedTaskBlockForSchema,
  aggregateTaskCompletion,
  assertCriterionVerificationSufficiency,
  deterministicTaskBlockFailure,
  isDeterministicTaskBlockFailure,
  materializeExecutionTasks,
  parseSignedPlan,
  type parseSignedTaskBlockFromPlan,
  requireRequirementCoverage,
  signedOperationCarrierIsAdmitted,
  type TaskValidationPurpose,
} from "../core/execution.ts";
import {
  authorityLayerForManifestLayer,
  changedApprovalMaterial,
  deduplicateArtifacts,
  deduplicateArtifactsPreservingOrder,
  type ExpandedAuthoritySources,
  materialIdentity,
  type PreSignoffStage,
  projectAuthorityForSources,
  projectAuthorityLayers,
  type ResolvedProjectAuthority,
  resolveProjectAuthority,
  sortedMaterialProjection,
} from "../core/governance.ts";
import { signoffOwnerIsAdmitted, signoffPackageIsAdmitted } from "../core/lifecycle";
import { artifactReturnOwner, routeApprovalStale, transitionWorkItem } from "../core/lifecycle.ts";
import {
  admittedTerminalR1Artifact,
  currentLifecycleOutput,
  latestStageAuthorityDecision,
} from "../core/stage-admission";
import { allowedR1CompletionsForSchema, isDeliverySchema } from "../core/work-item-source.ts";
import { approvedBytes, readArtifactBytes, readRetainedOrderAuthority } from "../shell/authority-bytes.ts";
import { readLifecycleRevision, selectedLifecycleRevision } from "../shell/lifecycle-revisions.ts";
import {
  loadValidatedProjectManifest,
  parseProjectManifestText,
  repositoryPatternMatches,
  resolveConcernGateIds,
  validateProjectManifestResolution,
} from "../shell/project.ts";
import {
  enumerateCommittedTree,
  readCommittedFile,
  readCommittedFileIfPresent,
  readWorkingTreeFile,
  resolveHeadCommit,
} from "../shell/repository.ts";
import { newApprovalId, newExecutionTaskId, nowIsoDateTime, sha256, sha256Text } from "../shell/runtime.ts";
import {
  loadApprovalsForWorkItem,
  loadArtifactDependencyEdges,
  loadArtifactDependencyEdgesForOwners,
  loadArtifactsForWorkItem,
  loadCandidateReviewEvents,
  loadTaskStatesForApproval,
  loadWorkItemDecisions,
  loadWorkItems,
  reconstructExecutionTasksForApproval,
  requireOrderDatabaseIntegrity,
  storeApproval,
  storeExecutionTask,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import {
  currentApprovalForWorkItem,
  getApproval,
  getArtifact,
  getWorkItem,
  humanAcceptedStageArtifact,
  inspectCurrentFileArtifact,
  listArtifacts,
  p3Material,
  type ResolvedContext,
  resolveStageConformanceState,
  resolveStageContextState,
  stageArtifactAuthorityRefs,
  staleAuthorityFailure,
  staleAuthorityOwnerForFailure,
} from "./authority.ts";
import { getRun, getRunEvent, listRunEvents, listRuns } from "./run.ts";
import { renderRequiredQaEvidence, validatePayloadEvidence } from "./run-evidence";
import {
  type CoordinatorRuntime,
  requireRepositoryMutationAvailable,
  withWorkItemOperatorMutation,
} from "./runtime.ts";
import { isSourceBoundaryFailure } from "./source-observation";
import { currentWorkItemSource, revalidateWorkItemSource } from "./work-item-source.ts";

export const observeCurrentApproval = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<Approval | null> => {
  const workItem = getWorkItem(runtime, workItemId);
  if (workItem.stage !== "EXECUTION" && workItem.stage !== "AWAITING_ACCEPTANCE" && workItem.stage !== "COMPLETE")
    return null;
  if (workItem.stage === "COMPLETE") {
    const runs = listRuns(runtime, workItemId);
    const terminalR1 = admittedTerminalR1Artifact(
      workItem,
      runs,
      runs.flatMap((run) => listRunEvents(runtime, run.id)),
      listArtifacts(runtime, workItemId),
      allowedR1CompletionsForSchema(workItem.schemaId),
      loadWorkItemDecisions(runtime.database, workItemId),
    );
    if (terminalR1 !== null) return null;
  }
  const approval = currentApprovalForWorkItem(runtime, workItemId);
  if (approval === null) throw new TypeError("required current or final Approval is missing");
  if (workItem.stage === "COMPLETE") {
    const before = terminalApprovalObservation(runtime, workItem, approval);
    await verifyApprovalClosureBytes(runtime, approval, "HISTORICAL");
    const tasks = await canonicalTasksForApproval(runtime, approval);
    const aggregate = aggregateTaskCompletion(tasks);
    if (!aggregate.complete || aggregate.outcome !== workItem.outcome) {
      throw new TypeError("final Approval lacks exact successful signed task completion evidence");
    }
    const members = terminalExecutionMembers(approval, tasks, before.runs, before.events, before.history);
    if (before.history.length) verifyCandidateHistory(runtime, approval, tasks, before);
    else verifyRetainedCandidateEvidence(runtime, [members], before.events, before.history);
    if (
      canonicalJson(
        terminalApprovalObservation(
          runtime,
          getWorkItem(runtime, workItemId),
          currentApprovalForWorkItem(runtime, workItemId),
        ),
      ) !== canonicalJson(before)
    ) {
      throw new TypeError("final Approval observation changed");
    }
  }
  return approval;
};
const approvalExecutionHistory = (runtime: CoordinatorRuntime, workItem: WorkItem, approval: Approval) => {
  const rows = taskRowsForApproval(runtime, approval.id);
  const taskIds = new Set(rows.map((row) => row.id));
  const runs = listRuns(runtime, workItem.id).filter(
    (run) => run.executionTaskId !== null && taskIds.has(run.executionTaskId),
  );
  return {
    workItem,
    approval,
    rows,
    runs,
    events: runs.flatMap((run) => listRunEvents(runtime, run.id)),
    history: observeCandidateReviewHistory(runtime, workItem.id, approval.id),
  };
};
const terminalApprovalObservation = (runtime: CoordinatorRuntime, workItem: WorkItem, approval: Approval | null) => {
  if (workItem.stage !== "COMPLETE" || approval === null || approval.workItemId !== workItem.id)
    throw new TypeError("final Approval identity unavailable");
  const observation = approvalExecutionHistory(runtime, workItem, approval);
  if (observation.runs.some((run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT"))
    throw new TypeError("terminal execution still has active Runs");
  return observation;
};
const verifyCandidateHistory = (
  runtime: CoordinatorRuntime,
  approval: Approval,
  tasks: readonly ExecutionTask[],
  { runs, events, history }: ReturnType<typeof approvalExecutionHistory>,
) => {
  const rounds = reconstructCandidateRounds(approval, tasks, runs, events, history);
  verifyCandidateRoundHashes(
    history,
    new Map(
      [...rounds].map(([id, members]) => [id, sha256Text(candidateMembershipCanonicalJson(approval.id, members))]),
    ),
  );
  verifyRetainedCandidateEvidence(runtime, rounds.values(), events, history);
};

export const verifyOfflineApprovalHistory = async (runtime: CoordinatorRuntime, item: WorkItem) => {
  const final = item.stage === "COMPLETE" ? await observeCurrentApproval(runtime, item.id) : null;
  for (const approval of observeApprovalHistory(runtime, item.id)) {
    if (approval.id === final?.id) continue;
    await verifyApprovalClosureBytes(runtime, approval, "HISTORICAL");
    const tasks = await canonicalTasksForApproval(runtime, approval);
    const observation = approvalExecutionHistory(runtime, item, approval);
    if (observation.history.length) verifyCandidateHistory(runtime, approval, tasks, observation);
  }
};
export const observeApprovalHistory = (runtime: CoordinatorRuntime, workItemId: WorkItemId): readonly Approval[] => {
  getWorkItem(runtime, workItemId);
  return loadApprovalsForWorkItem(runtime.database, workItemId);
};
export const signedManifestForClosure = async (
  runtime: CoordinatorRuntime,
  approval: Pick<Approval, "workItemId" | "baselineCommit">,
  closure: SignedClosure,
): Promise<Readonly<{ manifest: ProjectManifest; signed: readonly ArtifactRef[] }>> => {
  const workItem = getWorkItem(runtime, approval.workItemId);
  const signed = assertSignedClosureMembers(approval.workItemId, approval.baselineCommit, closure);
  const manifests = signed.filter((value) => value.role === "PROJECT_MANIFEST");
  if (manifests.length !== 1) throw new TypeError("signed project manifest membership is inconsistent");
  const manifestRef = manifests[0]!;
  if (
    !("repositoryPath" in manifestRef) ||
    manifestRef.workItemId !== workItem.id ||
    manifestRef.orderSource !== undefined
  )
    throw new TypeError("signed project manifest identity is inconsistent");
  const manifestBytes = await approvedBytes(runtime, workItem, approval.baselineCommit, manifestRef, true);
  if (sha256(manifestBytes) !== manifestRef.sha256)
    throw new TypeError("signed project manifest bytes do not match the Approval");
  // Keep parse/identity failures distinct from operational repository reads.
  let manifest: ProjectManifest;
  try {
    manifest = parseProjectManifestText(new TextDecoder("utf-8", { fatal: true }).decode(manifestBytes));
  } catch (error) {
    throw new TypeError("signed project manifest is invalid", { cause: error });
  }
  return { manifest, signed };
};
export const signedCriterionResolver = async (
  runtime: CoordinatorRuntime,
  approval: Pick<Approval, "workItemId" | "baselineCommit">,
  closure: SignedClosure,
): Promise<(ref: AuthorityRef) => ArtifactRef> => {
  const { manifest, signed } = await signedManifestForClosure(runtime, approval, closure);
  return (ref) => signedAuthorityMember(manifest, signed, ref, repositoryPatternMatches);
};
const signedAuthoritySources = (
  manifest: ProjectManifest,
  material: readonly ArtifactRef[],
): ExpandedAuthoritySources => {
  // Order-origin members are baseline-resolved manifest members too; their
  // paths must be present so every declared AuthorityRef resolves, while the
  // projection below still keeps only project-owned paths in the payload.
  const governance = material.filter(
    (artifact): artifact is ExternalArtifactRef => artifact.role === "GOVERNANCE" && artifact.authorityLayer !== null,
  );
  const sources: { [Layer in (typeof projectAuthorityLayers)[number]]: readonly string[] } = {
    p1: [],
    p2: [],
    p3: [],
    p4: [],
    p5: [],
    p6: [],
  };
  for (const layer of projectAuthorityLayers) {
    const expected = authorityLayerForManifestLayer(layer);
    const paths = governance
      .filter(
        (artifact) =>
          artifact.authorityLayer === expected &&
          manifest.authority[layer].some((pattern) => repositoryPatternMatches(pattern, artifact.repositoryPath)),
      )
      .map((artifact) => artifact.repositoryPath);
    sources[layer] = [...new Set(paths)].sort();
  }
  return sources;
};
const narrowRetainedOrderAuthority = (
  runtime: CoordinatorRuntime,
  material: readonly ArtifactRef[],
  inheritedDefaultRuleIds: ResolvedProjectAuthority["inheritedDefaultRuleIds"],
): readonly ArtifactRef[] =>
  material.flatMap((artifact) => {
    if (!("repositoryPath" in artifact)) return [];
    const source = artifact.orderSource;
    if (source === undefined) return [];
    const authorityLayer = artifact.authorityLayer;
    if (artifact.gitCommit === null || authorityLayer === null || !["P1", "P3", "P4", "P6"].includes(authorityLayer)) {
      throw new TypeError("signed Order authority is not an admitted governance member");
    }
    const bytes = readRetainedOrderAuthority(runtime.stateRoot, artifact);
    const selected = selectOrderAuthorityRanges(source.ref, bytes, source.ownerVersion);
    const projected = applicableOrderSource(
      {
        repositoryPath: artifact.repositoryPath,
        authorityLayer: authorityLayer as "P1" | "P3" | "P4" | "P6",
        sha256: artifact.sha256,
        orderSource: { ...source, ranges: selected.ranges },
        conditional: selected.conditional,
      },
      inheritedDefaultRuleIds,
    );
    if (canonicalJson(projected.ranges) !== canonicalJson(source.ranges)) {
      throw new TypeError("retained Order authority ranges do not match the signed projection");
    }
    return [{ ...artifact, orderSource: projected }];
  });
export const observeApprovalArtifacts = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
  taskId?: ExecutionTaskId,
  acceptanceRef?: AuthorityRef,
): Promise<readonly ArtifactRef[]> => {
  getWorkItem(runtime, workItemId);
  const approval = getApproval(runtime, approvalId);
  if (approval.workItemId !== workItemId) throw new TypeError("Approval does not exist for WorkItem");
  if ((taskId === undefined) !== (acceptanceRef === undefined)) {
    throw new TypeError("criterion observation requires both task and reference");
  }
  const closure = await verifyApprovalClosureBytes(runtime, approval, "HISTORICAL");
  if (closure.plan.role !== "PLAN" || closure.r3.role !== "R3") {
    throw new TypeError("Approval closure root identity is inconsistent");
  }
  if (taskId !== undefined && acceptanceRef !== undefined) {
    const tasks = await canonicalTasksForApproval(runtime, approval);
    const task = tasks.find((value) => value.id === taskId);
    if (task === undefined) throw new TypeError("execution task does not exist for Approval");
    if (!task.acceptanceRefs.includes(acceptanceRef)) {
      throw new TypeError("reference is not a signed acceptance criterion of this task");
    }
    const resolve = await signedCriterionResolver(runtime, approval, closure);
    return [resolve(acceptanceRef)];
  }
  return [
    ...new Map(
      [closure.plan, closure.r3, ...closure.material].map((artifact) => [artifact.id, artifact] as const),
    ).values(),
  ];
};
export const taskRowsForApproval = (
  runtime: CoordinatorRuntime,
  approvalId: Approval["id"],
): readonly { id: ExecutionTaskId; state: ExecutionTask["state"] }[] =>
  loadTaskStatesForApproval(runtime.database, approvalId).map(([id, state]) => ({ id, state }));
export const signedPlanBytes = async (runtime: CoordinatorRuntime, approval: Approval): Promise<Uint8Array> => {
  const workItem = getWorkItem(runtime, approval.workItemId);
  const { plan } = verifyDurableApprovalClosure(runtime, approval);
  return readArtifactBytes(runtime.stateRoot, workItem.repositoryRoot, plan, runtime.database);
};
export const canonicalTasksForApproval = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
): Promise<readonly ExecutionTask[]> => {
  const planBytes = await signedPlanBytes(runtime, approval);
  return reconstructExecutionTasksForApproval(runtime.database, approval.id, planBytes);
};
export const listExecutionTasks = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  selectedApprovalId?: Approval["id"],
): Promise<readonly ExecutionTask[]> => {
  const workItem = getWorkItem(runtime, workItemId);
  const approval =
    selectedApprovalId === undefined
      ? await observeCurrentApproval(runtime, workItemId)
      : getApproval(runtime, selectedApprovalId);
  if (approval === null) {
    if (canonicalJson(getWorkItem(runtime, workItemId)) !== canonicalJson(workItem)) {
      throw new TypeError("Approval task observation changed");
    }
    return [];
  }
  if (approval.workItemId !== workItemId) throw new TypeError("Approval does not exist for WorkItem");
  const before = taskRowsForApproval(runtime, approval.id);
  const owner = currentApprovalForWorkItem(runtime, workItemId);
  const historical =
    selectedApprovalId !== undefined &&
    (owner?.id !== approval.id ||
      (workItem.stage !== "EXECUTION" && workItem.stage !== "AWAITING_ACCEPTANCE" && workItem.stage !== "COMPLETE") ||
      (workItem.stage === "COMPLETE" &&
        (() => {
          const runs = listRuns(runtime, workItemId);
          return (
            admittedTerminalR1Artifact(
              workItem,
              runs,
              runs.flatMap((run) => listRunEvents(runtime, run.id)),
              listArtifacts(runtime, workItemId),
              allowedR1CompletionsForSchema(workItem.schemaId),
              loadWorkItemDecisions(runtime.database, workItemId),
            ) !== null
          );
        })()));
  // Zero rows are a lawful historical observation, not a missing-byte fallback.
  if (selectedApprovalId !== undefined) await verifyApprovalClosureBytes(runtime, approval, "HISTORICAL");
  if (historical && before.length === 0) return [];
  const tasks = await canonicalTasksForApproval(runtime, approval);
  if (tasks.length === 0) throw new TypeError("required signed task membership is missing");
  if (
    canonicalJson(getApproval(runtime, approval.id)) !== canonicalJson(approval) ||
    canonicalJson(taskRowsForApproval(runtime, approval.id)) !== canonicalJson(before) ||
    (selectedApprovalId === undefined &&
      (canonicalJson(getWorkItem(runtime, workItemId)) !== canonicalJson(workItem) ||
        currentApprovalForWorkItem(runtime, workItemId)?.id !== approval.id))
  ) {
    throw new TypeError("Approval task observation changed");
  }
  return tasks;
};
export const dependencyClosure = (runtime: CoordinatorRuntime, rootId: ArtifactRefId): readonly ArtifactRefId[] => {
  const rows = loadArtifactDependencyEdges(runtime.database);
  const dependencies = new Map<ArtifactRefId, ArtifactRefId[]>();
  for (const [artifactRefId, dependsOnArtifactRefId] of rows) {
    dependencies.set(artifactRefId, [...(dependencies.get(artifactRefId) ?? []), dependsOnArtifactRefId]);
  }

  const result = new Set<ArtifactRefId>();
  const visiting = new Set<ArtifactRefId>();
  const visit = (id: ArtifactRefId): void => {
    if (visiting.has(id)) {
      throw Object.assign(new TypeError("persisted ArtifactRef dependency graph contains a cycle"), { defect: true });
    }
    if (result.has(id)) return;
    visiting.add(id);
    for (const dependency of dependencies.get(id) ?? []) visit(dependency);
    visiting.delete(id);
    result.add(id);
  };
  visit(rootId);
  result.delete(rootId);
  return [...result].sort();
};
const expandLifecycleMaterialDependencies = (
  runtime: CoordinatorRuntime,
  artifacts: readonly ArtifactRef[],
  currentProjectManifestSha256?: Sha256,
  reviewedRoot?: ArtifactRefId,
): readonly ArtifactRef[] => {
  // Resolve each side against its own direct selection. Older upstream
  // snapshots must not replace a selected ref, even when their bytes match.
  const selected = new Set(artifacts.map(materialIdentity));
  const roots =
    reviewedRoot === undefined
      ? artifacts
          .filter(({ role }) => role === "R1" || role === "R2" || role === "DESIGN" || role === "PLAN" || role === "R3")
          .map(({ id }) => id)
      : [reviewedRoot];
  const inherited = roots
    .flatMap((root) => dependencyClosure(runtime, root).map((id) => getArtifact(runtime, id)))
    .filter((ref) => {
      if (ref.workItemId !== artifacts[0]?.workItemId)
        throw new Error("foreign WorkItem dependency in Approval material");
      // Only the live R3 resolves current gate patterns, including deletions.
      if (reviewedRoot === undefined && ref.role === "VERIFICATION_MATERIAL") return false;
      return !selected.has(materialIdentity(ref));
    });
  return deduplicateArtifacts(
    [...artifacts, ...inherited],
    currentProjectManifestSha256,
    new Set(artifacts.map((ref) => ref.id)),
  );
};
export const approvalClosure = (
  runtime: CoordinatorRuntime,
  approval: Approval,
): Readonly<{
  plan: ArtifactRef;
  r3: ArtifactRef;
  material: readonly ArtifactRef[];
}> => {
  const plan = getArtifact(runtime, approval.planArtifactRefId);
  const r3 = getArtifact(runtime, approval.r3ArtifactRefId);
  if (
    plan.workItemId !== approval.workItemId ||
    r3.workItemId !== approval.workItemId ||
    plan.role !== "PLAN" ||
    r3.role !== "R3" ||
    plan.id === r3.id
  ) {
    throw new TypeError("Approval roots do not match their exact WorkItem and roles");
  }
  const ids = dependencyClosure(runtime, r3.id);
  if (!ids.includes(plan.id)) {
    throw new TypeError("R3 dependency closure does not contain the signed PLAN");
  }
  const material = ids.filter((id) => id !== plan.id && id !== r3.id).map((id) => getArtifact(runtime, id));
  const closure = { plan, r3, material };
  assertSignedClosureMembers(approval.workItemId, approval.baselineCommit, closure);
  return closure;
};
const approvalPackageHash = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  baselineCommit: GitCommit,
  sourceSha256: Sha256,
  closure: SignedClosure,
) => {
  const { plan, r3, material } = closure;
  const edges = loadArtifactDependencyEdgesForOwners(
    runtime.database,
    [plan, r3, ...material].map((ref) => ref.id),
  );
  return sha256Text(
    canonicalApprovalPackageJson({
      workItemId,
      baselineCommit,
      sourceSha256,
      plan,
      r3,
      materialArtifacts: material,
      edges,
    }),
  );
};

export const verifyDurableApprovalClosure = (runtime: CoordinatorRuntime, approval: Approval) => {
  const closure = approvalClosure(runtime, approval);
  if (
    approvalPackageHash(runtime, approval.workItemId, approval.baselineCommit, approval.sourceSha256, closure) !==
    approval.packageHash
  )
    throw new TypeError("approval closure does not match the signed package hash");
  return closure;
};

export const verifyApprovalClosureBytes = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
  purpose: "CURRENT" | "HISTORICAL" = "CURRENT",
): Promise<ReturnType<typeof approvalClosure>> => {
  const closure = verifyDurableApprovalClosure(runtime, approval);
  const workItem = getWorkItem(runtime, approval.workItemId);
  for (const artifact of [closure.plan, closure.r3, ...closure.material]) {
    await approvedBytes(runtime, workItem, approval.baselineCommit, artifact, purpose === "HISTORICAL");
  }
  return closure;
};
export const protectedProjectPaths = (artifacts: readonly ArtifactRef[]) =>
  artifacts.flatMap((artifact) =>
    "repositoryPath" in artifact && !artifact.orderSource ? [artifact.repositoryPath] : [],
  );

const validateSignedTaskDefinition = (
  task: Pick<
    ExecutionTask,
    | "gateIds"
    | "concernIds"
    | "acceptanceRefs"
    | "authorityRefs"
    | "changeSurface"
    | "scope"
    | "exclusions"
    | "operationIds"
    | "criterionProofs"
  >,
  manifest: ProjectManifest,
  closureArtifacts: readonly ArtifactRef[],
  phase: "PLAN" | "SIGNED",
): void => {
  // Every failure here is a proved deterministic task-definition defect over
  // already-decoded canonical values, never an operational resolution failure.
  // Mark it with the canonical core owner so stage.ts can route to PLAN.
  try {
    // §40.3: the admitted operation projection is the exact signed task ids
    // resolved against the signed manifest operations record. A historical
    // task omitting both carriers is grandfathered untouched by the pure owner.
    signedOperationCarrierIsAdmitted(
      task,
      new Set(Object.keys(manifest.operations)),
      new Map(Object.entries(manifest.operations)),
      phase,
    );
    const materialPaths = new Set(protectedProjectPaths(closureArtifacts));
    for (const gateId of task.gateIds) {
      if (manifest.verification[gateId] === undefined) {
        throw new TypeError(`signed task references unresolved gate: ${gateId}`);
      }
    }
    for (const concernId of task.concernIds) {
      if (manifest.concerns[concernId] === undefined) {
        throw new TypeError(`signed task references unresolved concern: ${concernId}`);
      }
    }
    const signedGateIds = new Set(task.gateIds);
    for (const gateId of resolveConcernGateIds(manifest, task.concernIds)) {
      if (!signedGateIds.has(gateId)) {
        throw new TypeError(`signed task omits concern-required gate: ${gateId}`);
      }
    }
    for (const authorityRef of [...task.acceptanceRefs, ...task.authorityRefs]) {
      signedAuthorityMember(manifest, closureArtifacts, authorityRef, repositoryPatternMatches);
    }
    for (const path of task.changeSurface) {
      if (!task.scope.some((pattern) => repositoryPatternMatches(pattern, path))) {
        throw new TypeError(`changeSurface path is outside signed scope: ${path}`);
      }
      if (task.exclusions.some((pattern) => repositoryPatternMatches(pattern, path))) {
        throw new TypeError(`changeSurface path is excluded: ${path}`);
      }
      if (materialPaths.has(path)) {
        throw new TypeError(`changeSurface mutates signed material authority: ${path}`);
      }
    }
  } catch (error) {
    if (error instanceof TypeError && !("deterministicTaskBlockFailure" in error)) {
      throw deterministicTaskBlockFailure(error.message, error);
    }
    throw error;
  }
};
export const validateTaskDefinitions = async (
  database: CoordinatorRuntime["database"],
  workItem: WorkItem,
  manifest: ProjectManifest,
  closureArtifacts: readonly ArtifactRef[],
  planBytes: Uint8Array,
  edits: readonly ReadinessEdit[] = [],
  purpose: TaskValidationPurpose = "DELIVERY",
): Promise<ReturnType<typeof parseSignedTaskBlockFromPlan>> => {
  await validateProjectManifestResolution(workItem.repositoryRoot, manifest);
  const plan = parseSignedPlan(planBytes);
  const block = admitSignedTaskBlockForSchema(workItem.schemaId, plan.taskBlock, purpose);
  if (isDeliverySchema(workItem.schemaId)) {
    const document = async (role: "R2" | "DESIGN") => {
      const output = currentLifecycleOutput(workItem.id, role, closureArtifacts);
      if (!output) throw new TypeError(`PLAN coverage requires the selected ${role} output`);
      const edit = edits.find((member) => member.owner === role);
      if (edit && edit.postimageArtifactRefId !== output.id)
        throw new TypeError("Proposed revision differs from PLAN material");
      const bytes = await readArtifactBytes(undefined, workItem.repositoryRoot, output, database);
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    };
    requireRequirementCoverage(workItem.schemaId, await document("R2"), await document("DESIGN"), plan);
  }
  for (const task of block.tasks) validateSignedTaskDefinition(task, manifest, closureArtifacts, "PLAN");
  // Criterion sufficiency is not decided by gate counts or changeSurface
  // overlap. It is proved at sign-off against the exact signed R3/PLAN closure
  // by verifySignoffCriterionAdequacy; mechanical grammar/ref/gate resolution
  // above remains the only deterministic task-definition proof here.
  return block;
};
export const signedTaskSpecificationFailure = (error: unknown): boolean =>
  error instanceof TypeError && "signedSpecificationInvalid" in error && error.signedSpecificationInvalid === true;
const requireValidSignedTaskDefinition = (
  task: ExecutionTask,
  manifest: ProjectManifest,
  signed: readonly ArtifactRef[],
): void => {
  try {
    validateSignedTaskDefinition(task, manifest, signed, "SIGNED");
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw Object.assign(new TypeError(error.message, { cause: error }), { signedSpecificationInvalid: true });
  }
};
export const verifyInitialSignedTaskSpecification = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
  task: ExecutionTask,
): Promise<void> => {
  const closure = await verifyApprovalClosureBytes(runtime, approval);
  const tasks = await canonicalTasksForApproval(runtime, approval);
  const member = tasks.find((value) => value.id === task.id);
  if (member === undefined || canonicalJson(member) !== canonicalJson(task))
    throw new TypeError("initial specification task membership changed");
  const { manifest, signed } = await signedManifestForClosure(runtime, approval, closure);
  requireValidSignedTaskDefinition(member, manifest, signed);
};
export const approvalContext = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
  task: ExecutionTask,
  role: Exclude<RunRole, "STAGE">,
  qa?: Readonly<{ submissionId: CandidateReviewEventId; triggerEventId: RunEventId }>,
): Promise<ResolvedContext> => {
  const validated = await revalidateWorkItemSource(runtime, approval.workItemId);
  if (!sourceMatchesApproval(runtime, approval, validated.source.artifactRef)) {
    throw new TypeError("current WorkItem source no longer matches Approval");
  }
  const closure = await verifyApprovalClosureBytes(runtime, approval);
  const material = deduplicateArtifacts([closure.plan, closure.r3, ...closure.material]);
  const { manifest, signed } = await signedManifestForClosure(runtime, approval, closure);
  const canonicalTasks = await canonicalTasksForApproval(runtime, approval);
  const member = canonicalTasks.find((value) => value.id === task.id);
  if (member === undefined || canonicalJson({ ...member, state: task.state }) !== canonicalJson(task))
    throw new TypeError("execution context task does not match signed membership");
  requireValidSignedTaskDefinition(member, manifest, signed);
  const signedGov = material.filter(
    (artifact): artifact is ExternalArtifactRef =>
      artifact.role === "GOVERNANCE" && artifact.orderSource === undefined && artifact.authorityLayer !== null,
  );
  const retainedOrder = material.filter(
    (artifact): artifact is ExternalArtifactRef => "repositoryPath" in artifact && artifact.orderSource !== undefined,
  );
  // D02.1a: authority identity and payload selection come from the verified
  // baseline manifest and signed members, never from the current tree/catalog.
  const usesV4 = signedContextUsesV4(material);
  const baselineTree = usesV4
    ? await enumerateCommittedTree(validated.workItem.repositoryRoot, approval.baselineCommit)
    : undefined;
  const expanded: ExpandedAuthoritySources =
    baselineTree === undefined
      ? signedAuthoritySources(manifest, signedGov)
      : projectAuthorityLayers.reduce<ExpandedAuthoritySources>(
          (sources, layer) => ({
            ...sources,
            [layer]: baselineTree
              .filter(
                (entry) =>
                  entry.type === "blob" &&
                  (entry.mode === "100644" || entry.mode === "100755") &&
                  manifest.authority[layer].some((pattern) => repositoryPatternMatches(pattern, entry.repositoryPath)),
              )
              .map((entry) => entry.repositoryPath),
          }),
          { p1: [], p2: [], p3: [], p4: [], p5: [], p6: [] },
        );
  const resolvedAuthority = resolveProjectAuthority(
    manifest,
    expanded,
    retainedOrder.map((artifact) => artifact.orderSource?.ref).filter((ref): ref is AuthorityRef => ref !== undefined),
    new Map(
      await Promise.all(
        expanded.p3.map(async (path) => {
          const bytes = await readCommittedFile(validated.workItem.repositoryRoot, approval.baselineCommit, path);
          const material = p3Material(bytes);
          const signedSource = signedGov.find(
            (artifact) => artifact.authorityLayer === "P3" && artifact.repositoryPath === path,
          );
          if (signedSource && signedSource.sha256 !== material.sha256)
            throw new TypeError("Signed P3 edition differs from the approved baseline: " + path);
          return [path, material] as const;
        }),
      ),
    ),
  );
  const authority = projectAuthorityForSources(
    resolvedAuthority,
    signedGov.map((artifact) => artifact.repositoryPath),
  );
  const v4 =
    baselineTree === undefined
      ? undefined
      : {
          authority: resolvedAuthority,
          declarations: await Promise.all(
            [closure.plan, closure.r3, ...closure.material]
              .filter((artifact) => ["R1", "R2", "DESIGN", "PLAN", "R3"].includes(artifact.role))
              .map(async (artifact) =>
                stageArtifactAuthorityRefs(
                  validated.workItem,
                  manifest,
                  resolvedAuthority,
                  artifact,
                  await readArtifactBytes(
                    runtime.stateRoot,
                    validated.workItem.repositoryRoot,
                    artifact,
                    runtime.database,
                  ),
                  false,
                ),
              ),
          ),
          baselineTree,
          tasks: canonicalTasks,
        };
  const narrowedOrder = narrowRetainedOrderAuthority(runtime, retainedOrder, authority.inheritedDefaultRuleIds);
  const narrowedById = new Map(narrowedOrder.map((artifact) => [artifact.id, artifact] as const));
  const selected = selectSignedExecutionPromptMaterial({
    baselineCommit: approval.baselineCommit,
    workItemId: approval.workItemId,
    closure,
    manifest,
    task,
    matcher: repositoryPatternMatches,
    ...(v4 === undefined ? {} : { v4 }),
  });
  const selectedIds = new Set(selected.map((artifact) => artifact.id));
  const promptArtifacts = deduplicateArtifactsPreservingOrder([
    ...selected.map((artifact) => narrowedById.get(artifact.id) ?? artifact),
    ...(usesV4 ? [] : narrowedOrder.filter((artifact) => !selectedIds.has(artifact.id))),
  ]);
  let qaContext: ResolvedContext["qa"];
  if (qa !== undefined) {
    if (role === "BUILDER" || task.approvalId !== approval.id)
      throw new TypeError("QA context requires exact signed reviewer or remediator");
    const history = loadCandidateReviewEvents(runtime.database, approval.id);
    const runs = listRuns(runtime, approval.workItemId);
    const events = runs.flatMap((value) => listRunEvents(runtime, value.id));
    const rounds = reconstructCandidateRounds(approval, canonicalTasks, runs, events, history);
    const trigger = getRunEvent(runtime, qa.triggerEventId);
    const triggerRun = getRun(runtime, trigger.runId);
    const input = candidateSubmissionEvents(approval.id, history, qa.submissionId);
    if (
      triggerRun.workItemId !== approval.workItemId ||
      triggerRun.executionTaskId !== task.id ||
      triggerRun.baselineCommit !== approval.baselineCommit ||
      input.some(
        (value) =>
          (value.event.tag === "REPORT" || value.event.tag === "QA_REVIEW_REQUESTED") && value.event.taskId !== task.id,
      )
    ) {
      throw new TypeError("QA context must bind the exact submitted task and trigger");
    }
    const submission = input[0]!;
    candidateFindingDispositions(
      history.filter((value) => value.sequence <= submission.sequence),
      rounds,
      canonicalTasks,
      runs,
      events,
    );
    const memberRound = history.findLast(
      (value) =>
        value.sequence < submission.sequence &&
        (value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED"),
    );
    const member = memberRound === undefined ? undefined : rounds.get(memberRound.id)?.find(([id]) => id === task.id);
    const direct = role === "REVIEWER" && trigger.event.tag === "CANDIDATE_RECORDED" && member?.[1] === trigger.id;
    const successor =
      linkedSubmission(triggerRun, runs, events, history) === submission.id &&
      (role === "REVIEWER"
        ? trigger.event.tag === "CANDIDATE_STATE_RECORDED"
        : trigger.event.tag === "VALIDATION_FAILED");
    if (!direct && !successor) throw new TypeError("QA context trigger is outside the exact submission lineage");
    renderRequiredQaEvidence(runtime, input);
    qaContext = { triggerEventId: qa.triggerEventId, events: input };
  }
  const { state: _mutableState, ...immutableTask } = task;
  const contextHash = sha256Text(
    canonicalJson({
      stage: "EXECUTION",
      role,
      workItemId: approval.workItemId,
      sourceRevisionId: validated.source.artifactRef.id,
      // Mutable task state is excluded for every role: admission computes the
      // hash on an eligible TODO task while reconstruction sees RUNNING, and
      // both must consume the same immutable signed identity.
      task: immutableTask,
      ...(qaContext === undefined ? {} : { triggerEventId: qaContext.triggerEventId, qaEvents: qaContext.events }),
      resolvedAuthority: authority,
      materialArtifacts: sortedMaterialProjection(material),
      ...(usesV4 ? { promptMaterial: promptArtifacts.map(signedArtifactIdentity) } : {}),
    }),
  );
  return {
    source: validated.source,
    authority,
    artifacts: material,
    promptArtifacts,
    p1Paths: signedGov
      .filter((artifact) => artifact.authorityLayer === "P1")
      .map((artifact) => artifact.repositoryPath),
    contextHash,
    ...(qaContext === undefined ? {} : { qa: qaContext }),
  };
};
export const approvalContextForRun = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
  task: ExecutionTask,
  run: Run,
): Promise<ResolvedContext> => {
  if (
    run.role === "STAGE" ||
    run.workItemId !== approval.workItemId ||
    run.executionTaskId !== task.id ||
    task.approvalId !== approval.id ||
    run.baselineCommit !== approval.baselineCommit
  )
    throw new TypeError("execution context Run identity conflict");
  const history = loadCandidateReviewEvents(runtime.database, approval.id);
  let context: ResolvedContext;
  if (history.length === 0) {
    context = await approvalContext(runtime, approval, task, run.role);
  } else {
    const runs = listRuns(runtime, approval.workItemId);
    const events = runs.flatMap((value) => listRunEvents(runtime, value.id));
    const submissionId = linkedSubmission(run, runs, events, history);
    if (submissionId === null) {
      context = await approvalContext(runtime, approval, task, run.role);
    } else {
      if (run.triggerEventId === null) throw new TypeError("QA Run lacks exact trigger");
      context = await approvalContext(runtime, approval, task, run.role, {
        submissionId,
        triggerEventId: run.triggerEventId,
      });
    }
  }
  // D02.1: ordinary and QA invocations must consume the same material that was
  // hashed at admission. Fail closed before any provider call on mismatch.
  if (context.contextHash !== run.contextHash) {
    throw new TypeError("execution Run context hash mismatch");
  }
  return context;
};
const currentApprovalMaterialSet = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
): Promise<Readonly<{ material: readonly ArtifactRef[]; staleStage: PreSignoffStage | null }>> => {
  const workItem = getWorkItem(runtime, approval.workItemId);
  const closure = approvalClosure(runtime, approval);
  const signed = deduplicateArtifacts([closure.plan, closure.r3, ...closure.material]);
  const signedManifest = signed.find((artifact) => artifact.role === "PROJECT_MANIFEST");
  if (signedManifest === undefined || !("repositoryPath" in signedManifest)) {
    throw new TypeError("Approval closure does not contain the project manifest");
  }

  const currentManifestBytes = readWorkingTreeFile(workItem.repositoryRoot, signedManifest.repositoryPath);
  if (sha256(currentManifestBytes) !== signedManifest.sha256) {
    return {
      material: [await inspectCurrentFileArtifact(workItem, signedManifest.repositoryPath, "PROJECT_MANIFEST", null)],
      staleStage: "R1",
    };
  }

  const currentState = await resolveStageContextState(
    runtime,
    workItem,
    "R3",
    false,
    selectedLifecycleRevision(runtime.database, workItem.id, "R3")?.ref ?? null,
  );
  if (currentState.staleStage !== null) return { material: [], staleStage: currentState.staleStage };
  const current = [...expandLifecycleMaterialDependencies(runtime, currentState.context.artifacts)];
  for (const artifact of signed) {
    if ("repositoryPath" in artifact) continue;
    const selected = selectedLifecycleRevision(runtime.database, workItem.id, artifact.role);
    if (!selected || selected.ref.id !== artifact.id)
      return { material: [], staleStage: artifactReturnOwner(artifact) };
    current.push(selected.ref);
  }
  return { material: deduplicateArtifacts(current), staleStage: null };
};

export const sourceMatchesApproval = (runtime: CoordinatorRuntime, approval: Approval, ref: ArtifactRef) =>
  ref.role === "SOURCE" &&
  ref.sha256 === approval.sourceSha256 &&
  approvalClosure(runtime, approval).material.some((member) => member.role === "SOURCE" && member.id === ref.id);
export const approvalFreshness = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
): Promise<
  Readonly<{
    fresh: boolean;
    changedOwners: readonly UpstreamReturnStage[];
  }>
> => {
  try {
    const source = await currentWorkItemSource(runtime, approval.workItemId);
    if (!sourceMatchesApproval(runtime, approval, source.artifactRef)) {
      return { fresh: false, changedOwners: ["R1"] };
    }
  } catch (error) {
    if (isSourceBoundaryFailure(error)) {
      return { fresh: false, changedOwners: ["R1"] };
    }
    throw error;
  }

  const closure = approvalClosure(runtime, approval);
  const signed = deduplicateArtifacts([closure.plan, closure.r3, ...closure.material]);
  const current = await currentApprovalMaterialSet(runtime, approval);

  if (current.staleStage !== null) return { fresh: false, changedOwners: [current.staleStage] };
  const changes = changedApprovalMaterial(signed, current.material);
  return { fresh: changes.length === 0, changedOwners: [...new Set(changes.map(artifactReturnOwner))] };
};
export const approvalChangedOwners = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
): Promise<readonly UpstreamReturnStage[]> => (await approvalFreshness(runtime, approval)).changedOwners;
export const currentMaterialFresh = async (runtime: CoordinatorRuntime, approval: Approval): Promise<boolean> =>
  (await approvalFreshness(runtime, approval)).fresh;
export const observeExecutionAuthorityCurrentness = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedApprovalId: Approval["id"],
): Promise<WorkItem> => {
  const workItem = getWorkItem(runtime, workItemId);
  const approval = currentApprovalForWorkItem(runtime, workItemId);
  if (workItem.stage !== "EXECUTION" || approval === null || approval.id !== expectedApprovalId)
    throw new TypeError("execution authority observation owner changed");
  await revalidateWorkItemSource(runtime, workItemId);
  const freshness = await approvalFreshness(runtime, approval);
  if (
    canonicalJson(getWorkItem(runtime, workItemId)) !== canonicalJson(workItem) ||
    canonicalJson(currentApprovalForWorkItem(runtime, workItemId)) !== canonicalJson(approval)
  )
    throw new TypeError("execution authority observation owner changed");
  if (!freshness.fresh)
    throw staleAuthorityFailure(routeApprovalStale(freshness.changedOwners), "execution Approval material is stale");
  return workItem;
};
export const latestR3Root = (runtime: CoordinatorRuntime, workItemId: WorkItemId): ArtifactRef => {
  const root = humanAcceptedStageArtifact(runtime, getWorkItem(runtime, workItemId), "R3");
  if (root === null) throw new TypeError("no current human-approved R3 root exists for sign-off");
  return root;
};
const verifySignoffCriterionAdequacy = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  closure: SignedClosure,
  manifest: ProjectManifest,
  taskBlock: ReturnType<typeof parseSignedTaskBlockFromPlan>,
  baselineCommit: GitCommit,
): Promise<void> => {
  const { r3, plan, material } = closure;
  const resolve = await signedCriterionResolver(
    runtime,
    {
      workItemId: workItem.id,
      baselineCommit,
    },
    closure,
  );
  const resolvedAcceptanceRefs = new Set<AuthorityRef>();
  for (const task of taskBlock.tasks) {
    for (const ref of task.acceptanceRefs) {
      const artifact = resolve(ref);
      if (artifact.workItemId !== workItem.id)
        throw new TypeError(`acceptanceRef ${ref} resolves outside the signed WorkItem`);
      resolvedAcceptanceRefs.add(ref);
    }
    for (const gateId of task.gateIds) {
      if (manifest.verification[gateId] === undefined)
        throw new TypeError(`signed task ${task.id} references unresolved verification gate ${gateId}`);
    }
  }
  assertCriterionVerificationSufficiency({
    tasks: taskBlock.tasks.map((task) => ({
      id: task.id,
      acceptanceRefs: task.acceptanceRefs,
      gateIds: task.gateIds,
    })),
    conformedR3: r3,
    conformedPlan: plan,
    conformedClosureArtifactRefIds: [r3.id, plan.id, ...material.map((member) => member.id)],
    baselineCommit,
    resolvedAcceptanceRefs,
    workItemSourceBound: material.some((member) => member.role === "SOURCE" && member.id === workItem.sourceRevisionId),
  });
};

const changedMaterialFailure = (owner: ReturnType<typeof routeApprovalStale>, changes: readonly ArtifactRef[]) => {
  const paths = [
    ...new Set(
      changes.map((item) =>
        !("repositoryPath" in item)
          ? item.role
          : item.orderSource === undefined
            ? item.repositoryPath
            : `Order/${item.repositoryPath}`,
      ),
    ),
  ].sort();
  const more = paths.length > 3 ? ` and ${paths.length - 3} more` : "";
  return staleAuthorityFailure(
    owner,
    `Material differs from the readiness review in ${paths.slice(0, 3).join(", ")}${more}.`,
  );
};

export const computeSignoffPackage = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<
  Readonly<{
    baselineCommit: GitCommit;
    packageHash: Sha256;
    sourceSha256: Sha256;
    plan: ArtifactRef;
    r3: ArtifactRef;
    material: readonly ArtifactRef[];
    taskBlock: ReturnType<typeof parseSignedTaskBlockFromPlan>;
  }>
> => {
  const validatedSource = await revalidateWorkItemSource(runtime, workItemId);
  const workItem = validatedSource.workItem;
  try {
    requireOrderDatabaseIntegrity(runtime.database);
  } catch (error) {
    throw Object.assign(new TypeError("persisted Approval authority integrity is unproved", { cause: error }), {
      defect: true as const,
    });
  }
  if (!signoffOwnerIsAdmitted(workItem)) {
    throw new TypeError("WorkItem is not awaiting sign-off");
  }
  const decisions = loadWorkItemDecisions(runtime.database, workItemId);
  const accepted = latestStageAuthorityDecision(workItemId, "R3", decisions);
  if (!accepted || accepted.sourceRevisionId !== workItem.sourceRevisionId)
    throw new TypeError("Readiness lacks a current human decision");
  const currentR3 = await resolveStageConformanceState(runtime, workItem, "R3", false);
  if (currentR3.staleStage !== null || currentR3.outputs.length !== 1) {
    const returnTo = UpstreamReturnStageSchema.parse(currentR3.staleStage ?? "R3");
    if (currentR3.changedMaterial?.length) throw changedMaterialFailure(returnTo, currentR3.changedMaterial);
    throw staleAuthorityFailure(returnTo, `current R3 conformance is missing or stale: ${returnTo}`);
  }
  const r3Root = currentR3.outputs[0];
  if (r3Root === undefined) throw new TypeError("current R3 root is missing");
  // A conformed Return verdict must not become sign-off authority.
  if (latestR3Root(runtime, workItem.id).id !== r3Root.id) {
    throw new TypeError("current R3 sign-off root identity is inconsistent");
  }
  const baselineCommit = await resolveHeadCommit(workItem.repositoryRoot);
  const manifest = await loadValidatedProjectManifest(workItem.repositoryRoot);
  const reviewedId = r3Root.id;
  const review = readLifecycleRevision(runtime.database, reviewedId);
  if (!("checks" in review.content.body) || review.content.body.findings.length !== 0)
    throw new TypeError("Readiness must be complete and free of findings");
  const reviewed = loadArtifactDependencyEdgesForOwners(runtime.database, [reviewedId]).map(([, id]) =>
    getArtifact(runtime, id),
  );
  const currentMaterial = [r3Root, ...expandLifecycleMaterialDependencies(runtime, currentR3.context.artifacts)];
  const conformedClosure = [r3Root, ...dependencyClosure(runtime, r3Root.id).map((id) => getArtifact(runtime, id))];
  const changes = [
    ...changedApprovalMaterial(reviewed, currentR3.context.artifacts),
    ...changedApprovalMaterial(conformedClosure, currentMaterial),
  ];
  for (const ref of currentR3.context.artifacts) {
    if (ref.role !== "PLAN" && ref.role !== "DESIGN" && ref.role !== "R2" && ref.role !== "R1") continue;
    const receipt = latestStageAuthorityDecision(workItemId, ref.role, decisions);
    if (
      receipt?.event.tag === "READINESS_REPAIR_RECORDED" &&
      (!receipt.event.members.some((m) => m.owner === ref.role && m.artifactRefId === ref.id) ||
        !conformedClosure.some((member) => member.id === ref.id))
    )
      throw staleAuthorityFailure(ref.role, "Readiness does not include the current repaired output");
  }
  if (changes.length > 0) {
    const owner = routeApprovalStale(changes.map(artifactReturnOwner));
    throw changedMaterialFailure(owner, changes);
  }

  const plan = conformedClosure.find((ref) => ref.role === "PLAN");
  if (!plan) throw new TypeError("Readiness closure lacks a PLAN");
  const r3 = r3Root;
  const material = conformedClosure.filter((ref) => ref.id !== plan.id && ref.id !== r3.id);
  const closure = { plan, r3, material };
  assertSignedClosureMembers(workItemId, baselineCommit, closure);
  for (const artifact of conformedClosure) {
    if (!("repositoryPath" in artifact)) {
      if (selectedLifecycleRevision(runtime.database, workItem.id, artifact.role)?.ref.id !== artifact.id)
        throw staleAuthorityFailure(artifactReturnOwner(artifact), "Reviewed revision no longer selected");
    } else if (!artifact.orderSource) {
      const bytes = await readCommittedFileIfPresent(workItem.repositoryRoot, baselineCommit, artifact.repositoryPath);
      if (
        !bytes ||
        sha256(bytes) !== artifact.sha256 ||
        sha256(readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath)) !== artifact.sha256
      )
        throw Object.assign(new TypeError("Required Project material differs from the Git sign-off baseline"), {
          orderCode: "SIGNOFF_BASELINE_CONFLICT" as const,
        });
    } else readRetainedOrderAuthority(runtime.stateRoot, artifact);
  }
  const planBytes = await readArtifactBytes(runtime.stateRoot, workItem.repositoryRoot, plan, runtime.database);
  let taskBlock: ReturnType<typeof parseSignedTaskBlockFromPlan>;
  try {
    taskBlock = await validateTaskDefinitions(runtime.database, workItem, manifest, [plan, r3, ...material], planBytes);
  } catch (error) {
    if (!isDeterministicTaskBlockFailure(error)) throw error;
    throw Object.assign(new TypeError("reviewed PLAN contains invalid signed task material", { cause: error }), {
      orderCode: "SIGNOFF_PACKAGE_INVALID" as const,
    });
  }
  // A missing or partially resolved pattern must fail before Approval, even
  // if its missing files are invisible to the working-tree glob scan.
  if (taskBlock.tasks.some((task) => task.operationIds?.length)) {
    const baselineTree = await enumerateCommittedTree(workItem.repositoryRoot, baselineCommit);
    for (const task of taskBlock.tasks)
      signedOperationMaterialMembers(manifest, task, material, repositoryPatternMatches, baselineTree);
  }
  try {
    await verifySignoffCriterionAdequacy(
      runtime,
      workItem,
      { plan, r3, material },
      manifest,
      taskBlock,
      baselineCommit,
    );
  } catch (error) {
    if (!isDeterministicTaskBlockFailure(error)) throw error;
    throw Object.assign(new TypeError("reviewed PLAN verification binding is invalid", { cause: error }), {
      orderCode: "SIGNOFF_PACKAGE_INVALID" as const,
    });
  }
  if ((await resolveHeadCommit(workItem.repositoryRoot)) !== baselineCommit)
    throw new TypeError("Git HEAD changed during sign-off inspection");
  const sourceSha256 = validatedSource.source.artifactRef.sha256;
  const packageHash = approvalPackageHash(runtime, workItemId, baselineCommit, sourceSha256, closure);
  return { baselineCommit, packageHash, sourceSha256, plan, r3, material, taskBlock };
};
export const observeSignoffPackageArtifacts = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedPackageHash: Sha256,
): Promise<readonly ArtifactRef[]> => {
  const prepared = await computeSignoffPackage(runtime, workItemId);
  if (prepared.packageHash !== expectedPackageHash) {
    throw new TypeError("sign-off package identity changed");
  }
  return [prepared.plan, prepared.r3, ...prepared.material];
};
export const signoffPackageForWorkItem = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<SignoffPackage> => {
  const prepared = await computeSignoffPackage(runtime, workItemId);
  return SignoffPackageSchema.parse({
    baselineCommit: prepared.baselineCommit,
    packageHash: prepared.packageHash,
    sourceSha256: prepared.sourceSha256,
    taskBlock: prepared.taskBlock,
  });
};
export const inspectStaleSignoffAuthorityOwner = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<UpstreamReturnStage | null> => {
  try {
    await computeSignoffPackage(runtime, workItemId);
    return null;
  } catch (error) {
    const owner = staleAuthorityOwnerForFailure(error);
    if (owner !== null) return owner;
    throw error;
  }
};
const signOffWorkItemUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedPackageHash: Sha256,
  approvedBy: string,
): Promise<Approval> => {
  const prepared = await computeSignoffPackage(runtime, workItemId);
  if (!signoffPackageIsAdmitted(getWorkItem(runtime, workItemId), expectedPackageHash, prepared.packageHash)) {
    throw new TypeError("expectedPackageHash does not match the current sign-off package");
  }
  const finalBaseline = await resolveHeadCommit(getWorkItem(runtime, workItemId).repositoryRoot);
  if (finalBaseline !== prepared.baselineCommit) {
    throw new TypeError("sign-off baseline changed before commit");
  }
  const block = prepared.taskBlock;
  const approval = ApprovalSchema.parse({
    id: newApprovalId(),
    workItemId,
    baselineCommit: prepared.baselineCommit,
    packageHash: prepared.packageHash,
    planArtifactRefId: prepared.plan.id,
    r3ArtifactRefId: prepared.r3.id,
    sourceSha256: prepared.sourceSha256,
    approvedBy,
    approvedAt: nowIsoDateTime(),
  });
  const taskIds = block.tasks.map(() => newExecutionTaskId());
  const tasks = materializeExecutionTasks(approval.id, block, taskIds);

  withTransaction(runtime.database, () => {
    const current = getWorkItem(runtime, workItemId);
    if (current.stage !== "AWAITING_SIGNOFF" || current.status !== "ACTIVE")
      throw new TypeError("sign-off owner changed before commit");
    if (latestR3Root(runtime, workItemId).id !== prepared.r3.id) throw new TypeError("Readiness decision changed");
    for (const artifact of [prepared.plan, prepared.r3, ...prepared.material]) {
      if (!("repositoryPath" in artifact)) {
        if (selectedLifecycleRevision(runtime.database, current.id, artifact.role)?.ref.id !== artifact.id)
          throw staleAuthorityFailure(artifactReturnOwner(artifact), "Revision changed before sign-off");
      } else if (artifact.orderSource) readRetainedOrderAuthority(runtime.stateRoot, artifact);
      else if (sha256(readWorkingTreeFile(current.repositoryRoot, artifact.repositoryPath)) !== artifact.sha256)
        throw new TypeError("Project material changed before sign-off");
    }
    requireRepositoryMutationAvailable(runtime, current.repositoryRoot, ["pontivus-order.toml"]);
    const transition = transitionWorkItem(current, { tag: "SIGN_OFF" });
    storeApproval(runtime.database, approval);
    for (const task of tasks) {
      storeExecutionTask(runtime.database, task);
    }
    updateWorkItemLifecycle(runtime.database, workItemId, transition);
  });
  return approval;
};
export const signOffWorkItem = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedPackageHash: Sha256,
  approvedBy: string,
): Promise<Approval> =>
  withWorkItemOperatorMutation(runtime, workItemId, () =>
    signOffWorkItemUnlocked(runtime, workItemId, expectedPackageHash, approvedBy),
  );
export const requireDurableCoordinatorOwnership = (runtime: CoordinatorRuntime): void => {
  const database = runtime.database;
  requireOrderDatabaseIntegrity(database);
  const workItems = loadWorkItems(database);
  const artifactOwners = new Map<ArtifactRefId, WorkItemId>();
  for (const workItem of workItems) {
    // Custody covers every edge owner, including review-only snapshots.
    for (const artifact of loadArtifactsForWorkItem(database, workItem.id)) {
      artifactOwners.set(artifact.id, workItem.id);
    }
    const approvals = loadApprovalsForWorkItem(database, workItem.id);
    if ((workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE") && approvals.length === 0) {
      throw new TypeError(`current execution owner has no durable Approval: ${workItem.id}`);
    }
    const taskOwners = new Map<ExecutionTaskId, Approval>();
    for (const approval of approvals) {
      verifyDurableApprovalClosure(runtime, approval);
      for (const [taskId] of loadTaskStatesForApproval(database, approval.id)) {
        if (taskOwners.has(taskId)) throw new TypeError("duplicate durable execution task owner");
        taskOwners.set(taskId, approval);
      }
      orderedCandidateReviewEvents(approval.id, loadCandidateReviewEvents(database, approval.id));
    }
    const runs = listRuns(runtime, workItem.id);
    const eventOwners = new Map<RunEventId, Run>();
    for (const run of runs) {
      if (run.workItemId !== workItem.id) throw new TypeError("durable Run owner mismatch");
      if (run.executionTaskId !== null) {
        const approval = taskOwners.get(run.executionTaskId);
        if (approval === undefined || run.baselineCommit !== approval.baselineCommit) {
          throw new TypeError(`durable execution Run does not match its task Approval: ${run.id}`);
        }
      }
      for (const [index, event] of listRunEvents(runtime, run.id).entries()) {
        if (event.runId !== run.id || event.sequence !== index + 1 || eventOwners.has(event.id)) {
          throw new TypeError(`durable RunEvent identity or sequence mismatch: ${run.id}`);
        }
        eventOwners.set(event.id, run);
      }
    }
    for (const run of runs) {
      if (run.triggerEventId === null) continue;
      const predecessor = eventOwners.get(run.triggerEventId);
      if (
        predecessor === undefined ||
        predecessor.executionTaskId !== run.executionTaskId ||
        predecessor.attempt >= run.attempt
      ) {
        throw new TypeError(`durable execution Run trigger owner mismatch: ${run.id}`);
      }
    }
  }
  for (const [owner, dependency] of loadArtifactDependencyEdges(database)) {
    const workItemId = artifactOwners.get(owner);
    if (workItemId === undefined || artifactOwners.get(dependency) !== workItemId || owner === dependency) {
      throw new TypeError(`durable artifact dependency owner mismatch: ${owner}`);
    }
  }
};
export const verifyRetainedCandidateEvidence = (
  runtime: CoordinatorRuntime,
  rounds: Iterable<ReturnType<typeof terminalExecutionMembers>>,
  events: readonly RunEvent[],
  history: readonly CandidateReviewEvent[],
): void => {
  const required = new Set<RunEventId>();
  for (const members of rounds) {
    for (const [, id] of members) {
      required.add(id);
      const member = events.find((value) => value.id === id);
      if (member?.event.tag === "CANDIDATE_RECORDED") {
        required.add(member.event.candidateStateEventId);
        for (const validation of member.event.validationEventIds) required.add(validation);
        for (const event of events.filter(
          (value) =>
            value.runId === member.runId &&
            value.sequence < member.sequence &&
            (value.event.tag === "REVIEW_PASSED" || value.event.tag === "GATE_PASSED"),
        ))
          required.add(event.id);
      }
    }
  }
  for (const entry of history) {
    if (
      entry.event.tag === "REPORT" ||
      entry.event.tag === "RETEST_FAILED" ||
      entry.event.tag === "QA_REVIEW_REQUESTED"
    ) {
      for (const id of entry.event.evidence) required.add(id);
    }
  }
  for (const id of required) {
    const matches = events.filter((value) => value.id === id);
    if (matches.length !== 1) throw new TypeError("required candidate evidence event missing or ambiguous");
    const event = matches[0]!;
    validatePayloadEvidence(runtime, event.runId, event.event);
  }
};
export const observeCandidateReviewHistory = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  approvalId: Approval["id"],
): readonly CandidateReviewEvent[] => {
  getWorkItem(runtime, workItemId);
  const approval = getApproval(runtime, approvalId);
  if (approval.workItemId !== workItemId) throw new TypeError("Approval does not exist for WorkItem");
  return orderedCandidateReviewEvents(approvalId, loadCandidateReviewEvents(runtime.database, approvalId));
};
