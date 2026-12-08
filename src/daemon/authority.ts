import {
  type Approval,
  type CandidateReviewEvent,
  type CandidateReviewEventId,
  type CandidateMembers,
  type Run,
  type RunEvent,
  type RunEventId,
  ApprovalSchema,
  type AuthorityRef,
  type OrderAuthorityCatalog,
  type ArtifactRef,
  type ArtifactRefId,
  ArtifactRefSchema,
  type ExecutionTask,
  type ExecutionTaskId,
  type GitCommit,
  type ProjectManifest,
  type RepositoryPath,
  repositoryPathNamesAgentInstruction,
  type RunRole,
  type Sha256,
  type EvidenceRef,
  type SignoffPackage,
  SignoffPackageSchema,
  type UpstreamReturnStage,
  UpstreamReturnStageSchema,
  type WorkItemSourceSnapshot,
  type WorkItem,
  type WorkItemId,
} from "../core/contracts.ts";
import {
  artifactSemanticIdentityKey,
  canonicalApprovalPackageJson,
  canonicalJson,
  signedArtifactIdentity,
  normalizeRepositoryPath,
} from "../core/canonical.ts";
import {
  admittedStageCompletion,
  admittedTerminalR1Artifact,
  candidateFindingDispositions,
  deriveAcceptanceDecision,
  candidateMembershipCanonicalJson,
  verifyCandidateRoundHashes,
  orderedCandidateReviewEvents,
  admitCurrentAcceptanceIdentity,
  admitHeldAcceptanceIdentity,
  candidateEvidenceLineage,
  currentQaReviewRequest,
  candidateSubmissionEvents,
  linkedSubmission,
  reconstructCandidateRounds,
  terminalExecutionMembers,
  artifactReturnOwner,
  routeApprovalStale,
  signoffOwnerIsAdmitted,
  signoffPackageIsAdmitted,
  transitionWorkItem,
} from "../core/lifecycle.ts";
import {
  approvalMaterialIsFresh,
  artifactRoleForStage,
  authorityLayerForManifestLayer,
  deduplicateArtifacts,
  deduplicateArtifactsPreservingOrder,
  projectAuthorityForSources,
  projectAuthorityLayers,
  resolveProjectAuthority,
  type ExpandedAuthoritySources,
  resolveSourceAwareAuthorityRefs,
  selectSignedAuthorityMember,
  type PreSignoffStage,
  type ResolvedProjectAuthority,
  priorStagesForStage,
  sortedMaterialProjection,
  materialIdentity,
} from "../core/governance.ts";
import {
  admitSignedTaskBlockForSchema,
  aggregateTaskCompletion,
  deterministicTaskBlockFailure,
  materializeExecutionTasks,
  parseSignedTaskBlockFromPlan,
  parseSignedPlan,
} from "../core/execution.ts";
import {
  allowedR1CompletionsForSchema,
  stageTemplateForSchema,
  stageDocumentAuthorityRefs,
  authorityDispositionOwnerRefs,
  workItemDocumentPath,
} from "../core/work-item-source.ts";
import {
  expandRepositoryPatterns,
  loadValidatedProjectManifest,
  parseProjectManifestText,
  repositoryPatternMatches,
  resolveAuthoritySources,
  resolveConcernAuthoritySources,
  resolveConcernGateIds,
  validateProjectManifestResolution,
} from "../shell/project.ts";
import {
  applicableOrderSource,
  mandatoryOrderRuntimeRefs,
  signedV4RuntimeRefs,
  selectOrderAuthorityRanges,
} from "../core/authority-selection.ts";
import { readCurrentOrderAuthorityCatalog, readCurrentOrderAuthoritySource } from "../shell/authority-catalog.ts";
import { readArtifactBytes, readRetainedOrderAuthority, retainOrderAuthority, verifyOrderAuthorityBytes } from "../shell/authority-bytes.ts";
import {
  enumerateCommittedTree,
  type CommittedTreeEntry,
  readCommittedFile,
  readWorkingTreeFile,
  resolveHeadCommit,
} from "../shell/repository.ts";
import {
  byteEqual,
  newApprovalId,
  newArtifactRefId,
  newExecutionTaskId,
  nowIsoDateTime,
  sha256,
  sha256Text,
} from "../shell/runtime.ts";
import {
  findArtifactSnapshot,
  blockExecutionTasksForApproval,
  loadApproval,
  loadApprovalsForWorkItem,
  loadCandidateReviewEvents,
  loadArtifact,
  loadArtifactDependencyEdges,
  loadArtifactDependencyEdgesForOwners,
  loadArtifactsForWorkItem,
  loadCurrentApprovalForWorkItem,
  loadTaskStatesForApproval,
  loadWorkItem,
  loadWorkItems,
  requireOrderDatabaseIntegrity,
  reconstructExecutionTasksForApproval,
  storeApproval,
  storeArtifact,
  storeArtifactDependency,
  storeExecutionTask,
  updateWorkItemLifecycle,
  withTransaction,
} from "../shell/sqlite.ts";
import {
  type CoordinatorRuntime,
  requireRepositorySourceAvailable,
  withWorkItemOperatorMutation,
} from "./runtime.ts";
import { getRun, getRunEvent, listRunEvents, listRuns, readStageConformanceFeedback, renderRequiredQaEvidence, stageContinuationChain, validatePayloadEvidence } from "./run.ts";
import {
  currentWorkItemSource,
  requireSelectedRepositorySourcePaths,
  isSourceBoundaryFailure,
  revalidateWorkItemSource,
} from "./work-item-source.ts";

export { requireSelectedRepositorySourcePaths };

const STALE_AUTHORITY_FAILURE = "STALE_AUTHORITY";

type StaleAuthorityFailure = TypeError & Readonly<{
  orderCode: typeof STALE_AUTHORITY_FAILURE;
  staleAuthorityOwner: UpstreamReturnStage;
}>;

export const staleAuthorityFailure = (
  staleAuthorityOwner: UpstreamReturnStage,
  message: string,
): StaleAuthorityFailure =>
  Object.assign(new TypeError(message), {
    orderCode: STALE_AUTHORITY_FAILURE as typeof STALE_AUTHORITY_FAILURE,
    staleAuthorityOwner: UpstreamReturnStageSchema.parse(staleAuthorityOwner),
  });

const isStaleAuthorityFailure = (
  error: unknown,
): error is StaleAuthorityFailure =>
  error instanceof TypeError &&
  "orderCode" in error &&
  (error as { orderCode?: unknown }).orderCode === STALE_AUTHORITY_FAILURE &&
  "staleAuthorityOwner" in error &&
  UpstreamReturnStageSchema.safeParse(
    (error as { staleAuthorityOwner?: unknown }).staleAuthorityOwner,
  ).success;

export const staleAuthorityOwnerForFailure = (
  error: unknown,
): UpstreamReturnStage | null =>
  isStaleAuthorityFailure(error)
    ? UpstreamReturnStageSchema.parse(error.staleAuthorityOwner)
    : null;

export const getWorkItem = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): WorkItem => loadWorkItem(runtime.database, workItemId);

export const listArtifacts = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): readonly ArtifactRef[] => loadArtifactsForWorkItem(runtime.database, workItemId);

export const getArtifact = (
  runtime: CoordinatorRuntime,
  artifactRefId: ArtifactRefId,
): ArtifactRef => loadArtifact(runtime.database, artifactRefId);

export const getApproval = (
  runtime: CoordinatorRuntime,
  approvalId: Approval["id"],
): Approval => loadApproval(runtime.database, approvalId);

export const currentApprovalForWorkItem = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Approval | null => loadCurrentApprovalForWorkItem(runtime.database, workItemId);

// Observational reads are distinct from the internal execution-owner lookup.
export const observeCurrentApproval = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<Approval | null> => {
  const workItem = getWorkItem(runtime, workItemId);
  if (workItem.stage !== "EXECUTION" && workItem.stage !== "AWAITING_ACCEPTANCE" && workItem.stage !== "COMPLETE") return null;
  if (workItem.stage === "COMPLETE") {
    const runs = listRuns(runtime, workItemId);
    const terminalR1 = admittedTerminalR1Artifact(
      workItem,
      runs,
      runs.flatMap((run) => listRunEvents(runtime, run.id)),
      listArtifacts(runtime, workItemId),
      allowedR1CompletionsForSchema(workItem.schemaId),
    );
    if (terminalR1 !== null) return null;
  }
  const approval = currentApprovalForWorkItem(runtime, workItemId);
  if (approval === null) throw new TypeError("required current or final Approval is missing");
  if (workItem.stage === "COMPLETE") {
    const before = terminalApprovalObservation(runtime, workItem, approval);
    await verifyApprovalClosureBytes(runtime, approval);
    const tasks = await canonicalTasksForApproval(runtime, approval);
    const aggregate = aggregateTaskCompletion(tasks);
    if (!aggregate.complete || aggregate.outcome !== workItem.outcome) {
      throw new TypeError("final Approval lacks exact successful signed task completion evidence");
    }
    const members = terminalExecutionMembers(approval, tasks, before.runs, before.events, before.history);
    const rounds = before.history.length === 0
      ? [members]
      : (() => {
        const reconstructed = reconstructCandidateRounds(approval, tasks, before.runs, before.events, before.history);
        verifyCandidateRoundHashes(before.history, new Map([...reconstructed].map(([id, round]) =>
          [id, sha256Text(candidateMembershipCanonicalJson(approval.id, round))])));
        return [...reconstructed.values()];
      })();
    verifyRetainedCandidateEvidence(runtime, rounds, before.events, before.history);
    if (canonicalJson(terminalApprovalObservation(runtime, getWorkItem(runtime, workItemId),
        currentApprovalForWorkItem(runtime, workItemId))) !== canonicalJson(before)) {
      throw new TypeError("final Approval observation changed");
    }
  }
  return approval;
};

const terminalApprovalObservation = (
  runtime: CoordinatorRuntime, workItem: WorkItem, approval: Approval | null,
) => {
  if (workItem.stage !== "COMPLETE" || approval === null || approval.workItemId !== workItem.id) {
    throw new TypeError("final Approval identity unavailable");
  }
  const rows = taskRowsForApproval(runtime, approval.id);
  const taskIds = new Set(rows.map(row => row.id));
  const runs = listRuns(runtime, workItem.id).filter(run =>
    run.executionTaskId !== null && taskIds.has(run.executionTaskId));
  if (runs.some(run => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT")) {
    throw new TypeError("terminal execution still has active Runs");
  }
  return { workItem, approval, rows, runs, events: runs.flatMap(run => listRunEvents(runtime, run.id)),
    history: observeCandidateReviewHistory(runtime, workItem.id, approval.id) };
};

export const observeApprovalHistory = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): readonly Approval[] => {
  getWorkItem(runtime, workItemId);
  return loadApprovalsForWorkItem(runtime.database, workItemId);
};

// Resolve explicit signed membership with the immutable manifest's actual
// pattern/layer law, not a current manifest, working tree or catalog.
const signedAuthorityMember = (
  manifest: ProjectManifest, signed: readonly ArtifactRef[], ref: AuthorityRef,
): ArtifactRef => {
  const path = manifest.refs[ref];
  const layers = path === undefined ? [] :
    (["p1","p2","p3","p4","p5","p6"] as const)
      .filter(layer => manifest.authority[layer].some(pattern => repositoryPatternMatches(pattern,path)))
      .map(authorityLayerForManifestLayer);
  return selectSignedAuthorityMember(ref,path,layers,signed);
};

export type SignedClosure = Readonly<{
  plan: ArtifactRef;
  r3: ArtifactRef;
  material: readonly ArtifactRef[];
}>;

const assertSignedClosureMembers = (
  workItemId: WorkItemId,
  baselineCommit: GitCommit,
  closure: SignedClosure,
): readonly ArtifactRef[] => {
  const signed = [closure.plan, closure.r3, ...closure.material];
  if (closure.plan.role !== "PLAN" || closure.r3.role !== "R3" ||
      closure.plan.orderSource !== undefined || closure.r3.orderSource !== undefined ||
      closure.plan.workItemId !== workItemId || closure.r3.workItemId !== workItemId ||
      closure.plan.gitCommit !== baselineCommit || closure.r3.gitCommit !== baselineCommit ||
      closure.plan.id === closure.r3.id) {
    throw new TypeError("signed Approval roots are foreign, partial, or outside the baseline");
  }
  const identities = new Set<string>();
  signed.forEach((artifact, index) => {
    if (artifact.workItemId !== workItemId) {
      throw new TypeError("signed closure contains an artifact from another WorkItem");
    }
    if (index >= 2 && (artifact.role === "PLAN" || artifact.role === "R3")) {
      throw new TypeError("signed closure contains an unbound PLAN or R3 member");
    }
    if (artifact.orderSource === undefined) {
      if (artifact.gitCommit !== baselineCommit) {
        throw new TypeError("signed project artifact is outside the Approval baseline");
      }
    } else if (artifact.role !== "GOVERNANCE" || artifact.gitCommit === null ||
        artifact.authorityLayer === null ||
        !["P1", "P3", "P4", "P6"].includes(artifact.authorityLayer)) {
      throw new TypeError("signed Order authority member is partial or malformed");
    }
    const identity = artifactSemanticIdentityKey(artifact);
    if (identities.has(identity)) {
      throw new TypeError("signed closure contains duplicate artifact identity");
    }
    identities.add(identity);
  });
  return signed;
};

// The immutable baseline manifest is the only manifest law a signed closure may
// use. Shared with the signed criterion resolver so both consume the same exact
// committed bytes, never a current manifest, working tree or catalog.
export const signedManifestForClosure = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
  closure: SignedClosure,
): Promise<Readonly<{manifest:ProjectManifest;signed:readonly ArtifactRef[]}>> => {
  const workItem = getWorkItem(runtime, approval.workItemId);
  const signed = assertSignedClosureMembers(
    approval.workItemId,
    approval.baselineCommit,
    closure,
  );
  const manifests = signed.filter(value => value.role === "PROJECT_MANIFEST");
  if (manifests.length !== 1) throw new TypeError("signed project manifest membership is inconsistent");
  const manifestRef = manifests[0]!;
  if (manifestRef.gitCommit !== approval.baselineCommit || manifestRef.workItemId !== workItem.id ||
      manifestRef.orderSource !== undefined) throw new TypeError("signed project manifest identity is inconsistent");
  const manifestBytes = await readCommittedFile(workItem.repositoryRoot, approval.baselineCommit, manifestRef.repositoryPath);
  if (sha256(manifestBytes) !== manifestRef.sha256) throw new TypeError("signed project manifest bytes do not match the Approval");
  // Keep parse/identity failures distinct from operational repository reads.
  let manifest: ProjectManifest;
  try {
    manifest = parseProjectManifestText(new TextDecoder("utf-8", { fatal: true }).decode(manifestBytes));
  } catch (error) {
    throw new TypeError("signed project manifest is invalid", { cause: error });
  }
  return { manifest, signed };
};

const signedCriterionResolver = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
  closure: SignedClosure,
): Promise<(ref: AuthorityRef) => ArtifactRef> => {
  const { manifest, signed } = await signedManifestForClosure(runtime, approval, closure);
  return ref => signedAuthorityMember(manifest,signed,ref);
};

// Runtime semantics are pinned by Order-origin versioned membership, not by
// template references or a same-spelled project binding.
export const signedContextUsesV4 = (material: readonly ArtifactRef[]): boolean => {
  const prefix = "GW-DOC-LIFECYCLE-CONTEXT";
  const pins = material.filter(value => value.orderSource?.ref === prefix + "-V3" ||
    value.orderSource?.ref === prefix + "-V4");
  if (pins.length !== 1 || pins[0]!.orderSource!.ref !== pins[0]!.orderSource!.ownerVersion)
    throw new TypeError("signed execution lifecycle-context runtime pin is absent or ambiguous");
  return pins[0]!.orderSource!.ref === prefix + "-V4";
};

export type SignedPromptSelectionInput = Readonly<{
  workItemId: WorkItemId;
  closure: SignedClosure;
  manifest: ProjectManifest;
  task: ExecutionTask;
  v4?: Readonly<{
    authority: ResolvedProjectAuthority;
    declarations: readonly ReturnType<typeof stageArtifactAuthorityRefs>[];
    baselineTree: readonly CommittedTreeEntry[];
    tasks: readonly ExecutionTask[];
  }>;
}>;

const comparePromptArtifacts = (left: ArtifactRef, right: ArtifactRef): number => {
  if (left.repositoryPath !== right.repositoryPath) return left.repositoryPath < right.repositoryPath ? -1 : 1;
  if (left.role !== right.role) return left.role < right.role ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
};

// Pure prompt-payload selector. It consumes only the already-verified signed
// closure and immutable manifest/task facts; it never expands the working tree
// or the current Order catalog, and it never rewrites stored identity. The
// complete closure remains available for protection and verification.
export const selectSignedExecutionPromptMaterial = (
  input: SignedPromptSelectionInput,
): readonly ArtifactRef[] => {
  const { workItemId, closure, manifest, task } = input;
  if (closure.plan.gitCommit === null) {
    throw new TypeError("signed PLAN has no immutable baseline binding");
  }
  const signed = assertSignedClosureMembers(workItemId, closure.plan.gitCommit, closure);
  const resolve = (ref: AuthorityRef): ArtifactRef => signedAuthorityMember(manifest, signed, ref);
  const ordered = [...signed].sort(comparePromptArtifacts);
  const selected: ArtifactRef[] = [];
  const add = (artifact: ArtifactRef): void => { selected.push(artifact); };

  if (input.v4 !== undefined) {
    const { authority, declarations, baselineTree, tasks } = input.v4;
    const orderMembers = ordered.filter(value => value.orderSource !== undefined);
    const replaced = new Set<AuthorityRef>(authority.overrides.map(rule => rule.defaultRuleId));
    const catalogRefs = orderMembers.map(value => value.orderSource!.ref).filter(ref => !replaced.has(ref));
    const mandatory = [...signedV4RuntimeRefs(), ...authority.inheritedDefaultRuleIds,
      ...declarations.flatMap(value => value.mandatory)];
    const explicit = [...Object.values(manifest.stageAuthorityRefs).flatMap(refs => refs ?? []),
      ...declarations.flatMap(value => value.explicit)];
    const projectOnly = [...authority.overrides.map(rule => rule.authorityRef),
      ...authority.extensions.map(rule => rule.authorityRef), ...declarations.flatMap(value => value.projectOnly)];
    const common = ordered.filter(value => value.id !== closure.r3.id &&
      (value.role !== "GOVERNANCE" || value.authorityLayer === "P1"));
    const patternMembers = (pattern: string, concern: boolean): readonly ArtifactRef[] => {
      const entries = baselineTree.filter(entry => repositoryPatternMatches(pattern, entry.repositoryPath));
      if (entries.length === 0) throw new TypeError("signed pattern has no baseline members: " + pattern);
      return entries.map(entry => {
        if (entry.type !== "blob" || (entry.mode !== "100644" && entry.mode !== "100755"))
          throw new TypeError("signed pattern contains nonregular baseline member: " + entry.repositoryPath);
        const layers = projectAuthorityLayers.filter(layer =>
          manifest.authority[layer].some(value => repositoryPatternMatches(value, entry.repositoryPath)))
          .map(authorityLayerForManifestLayer);
        const members = ordered.filter(value => value.orderSource === undefined &&
          value.repositoryPath === entry.repositoryPath &&
          (concern ? value.role === "GOVERNANCE" &&
            (value.authorityLayer === null ? layers.length === 0 : layers.includes(value.authorityLayer))
            : value.role === "VERIFICATION_MATERIAL" && value.authorityLayer === null));
        if (members.length !== 1)
          throw new TypeError("signed pattern member absent or ambiguous: " + entry.repositoryPath);
        return members[0]!;
      });
    };
    const selectTask = (candidate: ExecutionTask): ReadonlySet<ArtifactRefId> => {
      const members = [...common];
      const refs = resolveSourceAwareAuthorityRefs(authority, catalogRefs, manifest.refDependencies,
        mandatory, [...explicit, ...candidate.authorityRefs, ...candidate.acceptanceRefs], projectOnly);
      for (const ref of refs.projectRefs) members.push(resolve(ref));
      for (const ref of refs.orderRefs) {
        const matches = orderMembers.filter(value => value.orderSource!.ref === ref);
        if (matches.length !== 1) throw new TypeError("signed Order reference absent or ambiguous: " + ref);
        members.push(matches[0]!);
      }
      for (const id of candidate.concernIds) {
        const concern = manifest.concerns[id];
        if (concern === undefined) throw new TypeError("unresolved signed concern: " + id);
        for (const pattern of concern.authority) members.push(...patternMembers(pattern, true));
      }
      for (const id of candidate.gateIds) {
        const gate = manifest.verification[id];
        if (gate === undefined) throw new TypeError("unresolved signed gate: " + id);
        for (const pattern of gate.materialRefs) members.push(...patternMembers(pattern, false));
      }
      return new Set(members.map(value => value.id));
    };
    const own = selectTask(task);
    const siblingOnly = new Set(tasks.filter(candidate => candidate.id !== task.id)
      .flatMap(candidate => [...selectTask(candidate)]));
    // Retain unknown provenance conservatively; omit only proved sibling-only
    // members. This is the single final ordered V4 projection.
    return deduplicateArtifactsPreservingOrder(ordered.filter(value => value.id !== closure.r3.id &&
      (own.has(value.id) || !siblingOnly.has(value.id))));
  }

  // Whole signed lifecycle outputs. R3 is the approval root, not injected
  // merely for membership.
  for (const role of ["R1","R2","DESIGN","PLAN"] as const) {
    for (const artifact of ordered.filter((value) => value.role === role)) add(artifact);
  }

  // The signed manifest and every admitted stage's signed stage refs.
  for (const artifact of ordered.filter((value) => value.role === "PROJECT_MANIFEST")) add(artifact);
  for (const stage of ["R1","R2","DESIGN","PLAN","R3"] as const) {
    for (const ref of manifest.stageAuthorityRefs[stage] ?? []) add(resolve(ref));
  }

  // Conservative common set: every signed P1 governance member, including
  // repository instructions (AGENTS.md) and inherited/override/extension law.
  for (const artifact of ordered.filter((value) =>
    value.role === "GOVERNANCE" && value.authorityLayer === "P1")) add(artifact);

  // The exact task's authority declarations. Missing or ambiguous membership
  // fails closed in signedAuthorityMember/selectSignedAuthorityMember.
  for (const ref of [...task.authorityRefs, ...task.acceptanceRefs]) add(resolve(ref));

  // Applicable concern authority: match immutable manifest patterns against
  // signed project governance paths only, never a current-tree expansion.
  const projectGovernance = ordered.filter((value) =>
    value.role === "GOVERNANCE" && value.orderSource === undefined);
  for (const concernId of task.concernIds) {
    const concern = manifest.concerns[concernId];
    if (concern === undefined) throw new TypeError(`signed task references unresolved concern: ${concernId}`);
    for (const pattern of concern.authority) {
      const matches = projectGovernance.filter((value) =>
        repositoryPatternMatches(pattern, value.repositoryPath));
      if (matches.length === 0)
        throw new TypeError(`signed concern authority is absent from verified closure: ${concernId}`);
      for (const match of matches) add(match);
    }
  }

  // Explicit verification material for the task's signed gates.
  for (const gateId of task.gateIds) {
    const gate = manifest.verification[gateId];
    if (gate === undefined) throw new TypeError(`signed task references unresolved gate: ${gateId}`);
    for (const pattern of gate.materialRefs) {
      const matches = ordered.filter((value) =>
        value.orderSource === undefined && repositoryPatternMatches(pattern, value.repositoryPath));
      if (matches.length === 0)
        throw new TypeError(`signed gate material is absent from verified closure: ${gateId}`);
      for (const match of matches) add(match);
    }
  }

  return deduplicateArtifactsPreservingOrder(selected);
};

// Reconstruct the project authority from the signed manifest and the verified
// baseline members only. The current tree and current Order catalog are not
// consulted; a required member that is absent fails closed in
// resolveProjectAuthority.
const signedAuthoritySources = (
  manifest: ProjectManifest,
  material: readonly ArtifactRef[],
): ExpandedAuthoritySources => {
  // Order-origin members are baseline-resolved manifest members too; their
  // paths must be present so every declared AuthorityRef resolves, while the
  // projection below still keeps only project-owned paths in the payload.
  const governance = material.filter((artifact) =>
    artifact.role === "GOVERNANCE" && artifact.authorityLayer !== null);
  const sources: { [Layer in typeof projectAuthorityLayers[number]]: readonly string[] } = {
    p1: [], p2: [], p3: [], p4: [], p5: [], p6: [],
  };
  for (const layer of projectAuthorityLayers) {
    const expected = authorityLayerForManifestLayer(layer);
    const paths = governance
      .filter((artifact) => artifact.authorityLayer === expected &&
        manifest.authority[layer].some((pattern) =>
          repositoryPatternMatches(pattern, artifact.repositoryPath)))
      .map((artifact) => artifact.repositoryPath);
    sources[layer] = [...new Set(paths)].sort();
  }
  return sources;
};

// Re-derive each retained Order member's exact ranges from its immutable
// baseline-resolved bytes. Current catalog versions and regenerated current
// ranges are never substituted; a changed selector fails closed.
const narrowRetainedOrderAuthority = (
  runtime: CoordinatorRuntime,
  material: readonly ArtifactRef[],
  inheritedDefaultRuleIds: ResolvedProjectAuthority["inheritedDefaultRuleIds"],
): readonly ArtifactRef[] => material.flatMap((artifact) => {
  const source = artifact.orderSource;
  if (source === undefined) return [];
  const authorityLayer = artifact.authorityLayer;
  if (artifact.gitCommit === null || authorityLayer === null ||
      !["P1", "P3", "P4", "P6"].includes(authorityLayer)) {
    throw new TypeError("signed Order authority is not an admitted governance member");
  }
  const bytes = readRetainedOrderAuthority(runtime.stateRoot, artifact);
  const selected = selectOrderAuthorityRanges(source.ref, bytes, source.ownerVersion);
  const projected = applicableOrderSource({
    repositoryPath: artifact.repositoryPath,
    authorityLayer: authorityLayer as "P1" | "P3" | "P4" | "P6",
    sha256: artifact.sha256,
    orderSource: { ...source, ranges: selected.ranges },
    conditional: selected.conditional,
  }, inheritedDefaultRuleIds);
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
  const closure = await verifyApprovalClosureBytes(runtime, approval);
  if (closure.plan.role !== "PLAN" || closure.r3.role !== "R3") {
    throw new TypeError("Approval closure root identity is inconsistent");
  }
  if (taskId !== undefined && acceptanceRef !== undefined) {
    const tasks = await canonicalTasksForApproval(runtime, approval);
    const task = tasks.find(value => value.id === taskId);
    if (task === undefined) throw new TypeError("execution task does not exist for Approval");
    if (!task.acceptanceRefs.includes(acceptanceRef)) {
      throw new TypeError("reference is not a signed acceptance criterion of this task");
    }
    const resolve = await signedCriterionResolver(runtime, approval, closure);
    return [resolve(acceptanceRef)];
  }
  return [...new Map([closure.plan, closure.r3, ...closure.material].map((artifact) =>
    [artifact.id, artifact] as const)).values()];
};

// History is an observational read independent of source or candidate availability.
export const observeCandidateReviewHistory = (
  runtime: CoordinatorRuntime, workItemId: WorkItemId, approvalId: Approval["id"],
): readonly CandidateReviewEvent[] => {
  getWorkItem(runtime, workItemId);
  const approval = getApproval(runtime, approvalId);
  if (approval.workItemId !== workItemId) throw new TypeError("Approval does not exist for WorkItem");
  return orderedCandidateReviewEvents(approvalId, loadCandidateReviewEvents(runtime.database, approvalId));
};

type AcceptanceObservationCode = "SOURCE_AUTHORITY_STALE" | "CANDIDATE_PROOF_UNAVAILABLE";
const acceptanceObservationFailure = (orderCode: AcceptanceObservationCode, message: string) =>
  Object.assign(new TypeError(message), { orderCode });

export const acceptanceObservationCodeForFailure = (error: unknown): AcceptanceObservationCode | null => {
  if (!(error instanceof TypeError) || !("orderCode" in error)) return null;
  return error.orderCode === "SOURCE_AUTHORITY_STALE" || error.orderCode === "CANDIDATE_PROOF_UNAVAILABLE" ? error.orderCode : null;
};

// The authority observation owner composes semantic failure classification.
// A queued submission with unavailable proof or stale source/material is not
// eligible; unrelated operational failures must still escape the scheduler.
export const candidateReviewObservationBlocksAdmission = (error: unknown): boolean =>
  acceptanceObservationCodeForFailure(error) !== null ||
  staleAuthorityOwnerForFailure(error) !== null ||
  isSourceBoundaryFailure(error);

export const requireCurrentAcceptanceIdentity = (
  runtime: CoordinatorRuntime, workItemId: WorkItemId, approvalId: Approval["id"], sequence: number,
  status: "ACTIVE" | "BLOCKED" = "ACTIVE",
) => {
  const workItem = getWorkItem(runtime, workItemId);
  const approval = getApproval(runtime, approvalId);
  if (approval.workItemId !== workItemId) throw new TypeError("Approval does not exist for WorkItem");
  const runs = listRuns(runtime, workItemId);
  const history = loadCandidateReviewEvents(runtime.database, approvalId);
  if (status === "BLOCKED") {
    const { history: held } = admitHeldAcceptanceIdentity(
      workItem, currentApprovalForWorkItem(runtime, workItemId), approvalId, sequence, history, runs,
    );
    return { workItem, approval, history: held, runs, rows: taskRowsForApproval(runtime, approvalId) };
  }
  const { history: current } = admitCurrentAcceptanceIdentity(
    workItem, currentApprovalForWorkItem(runtime, workItemId), approvalId, sequence,
    history, runs,
  );
  const rows = taskRowsForApproval(runtime, approvalId);
  if (rows.length === 0 || rows.some(value => value.state !== "CANDIDATE_DONE" && value.state !== "ALREADY_SATISFIED")) {
    throw new TypeError("current Acceptance task state is incoherent");
  }
  return { workItem, approval, history: current, runs, rows };
};

export const requireHeldAcceptanceIdentity = (
  runtime: CoordinatorRuntime, workItemId: WorkItemId, approvalId: Approval["id"], sequence: number,
) => requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence, "BLOCKED");

const verifyRetainedCandidateEvidence = (
  runtime: CoordinatorRuntime,
  rounds: Iterable<ReturnType<typeof terminalExecutionMembers>>,
  events: readonly RunEvent[],
  history: readonly CandidateReviewEvent[],
): void => {
  const required = new Set<RunEventId>();
  for (const members of rounds) {
    for (const [, id] of members) {
      required.add(id);
      const member = events.find(value => value.id === id);
      if (member?.event.tag === "CANDIDATE_RECORDED") {
        required.add(member.event.candidateStateEventId);
        for (const validation of member.event.validationEventIds) required.add(validation);
        for (const event of events.filter(value => value.runId === member.runId && value.event.tag === "REVIEW_PASSED")) required.add(event.id);
      }
    }
  }
  for (const entry of history) {
    if (entry.event.tag === "REPORT" || entry.event.tag === "RETEST_FAILED") {
      for (const id of entry.event.evidence) required.add(id);
    }
  }
  for (const id of required) {
    const matches = events.filter(value => value.id === id);
    if (matches.length !== 1) throw new TypeError("required candidate evidence event missing or ambiguous");
    const event = matches[0]!;
    validatePayloadEvidence(runtime, event.runId, event.event);
  }
};

// A proof read never materializes a draft, a Run, a checkout or an event.
// Source/material diagnostics must precede candidate evidence diagnostics.
export const observeCurrentCandidateReview = async (
  runtime: CoordinatorRuntime, workItemId: WorkItemId, approvalId: Approval["id"], sequence: number,
  status: "ACTIVE" | "BLOCKED" = "ACTIVE",
) => {
  const before = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence, status);
  const { approval, history, runs } = before;
  const recheck = () => {
    const after = requireCurrentAcceptanceIdentity(runtime, workItemId, approvalId, sequence, status);
    if (canonicalJson(after) !== canonicalJson(before)) throw new TypeError("current Acceptance observation changed");
  };
  try {
    const source = await currentWorkItemSource(runtime, workItemId);
    if (source.sha256 !== approval.sourceSha256) {
      throw acceptanceObservationFailure("SOURCE_AUTHORITY_STALE", "signed WorkItem source changed");
    }
    const freshness = await approvalFreshness(runtime, approval);
    if (!freshness.fresh) {
      // A source change during material inspection must not become material R1.
      const currentSource = await currentWorkItemSource(runtime, workItemId);
      if (currentSource.sha256 !== approval.sourceSha256) throw acceptanceObservationFailure("SOURCE_AUTHORITY_STALE", "signed WorkItem source changed");
      throw staleAuthorityFailure(routeApprovalStale(freshness.changedOwners), "signed material authority changed");
    }
    const closure = await verifyApprovalClosureBytes(runtime, approval);
    const tasks = await canonicalTasksForApproval(runtime, approval);
    const events = runs.flatMap(value => listRunEvents(runtime, value.id));
    let rounds: ReturnType<typeof reconstructCandidateRounds>;
    try {
      const resolve = await signedCriterionResolver(runtime, approval, closure);
      for (const task of tasks) {
        for (const ref of task.acceptanceRefs) resolve(ref);
      }
      rounds = reconstructCandidateRounds(approval, tasks, runs, events, history);
      verifyCandidateRoundHashes(history, new Map([...rounds].map(([id, members]) =>
        [id, sha256Text(candidateMembershipCanonicalJson(approval.id, members))])));
    } catch (error) {
      if (!(error instanceof TypeError) && !(error instanceof Error && error.name === "ZodError")) throw error;
      throw acceptanceObservationFailure("CANDIDATE_PROOF_UNAVAILABLE", error.message);
    }
    // Malformed stream semantics are a state conflict, not missing candidate proof.
    candidateFindingDispositions(history, rounds, tasks, runs, events);
    try {
      verifyRetainedCandidateEvidence(runtime, rounds.values(), events, history);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      throw acceptanceObservationFailure("CANDIDATE_PROOF_UNAVAILABLE", error.message);
    }
    recheck();
    return { approval, history, tasks, runs, runEvents: events, rounds };
  } catch (error) {
    recheck();
    throw error;
  }
};

type CandidateReviewProof = Awaited<ReturnType<typeof observeCurrentCandidateReview>>;

// The current reviewer lineage is the union of exact current member lineages.
// A retained finding may be discharged only by an admitted assessment inside
// that lineage, never by a historical label or a different candidate.
const currentReviewerRunIds = (proof: CandidateReviewProof): ReadonlySet<Run["id"]> => {
  const allowed = new Set<Run["id"]>();
  for (const round of proof.rounds.values()) {
    for (const [, eventId] of round) {
      const member = proof.runEvents.find(value => value.id === eventId);
      if (member === undefined) continue;
      for (const runId of candidateEvidenceLineage(member, proof.runs, proof.runEvents)) allowed.add(runId);
    }
  }
  return allowed;
};

type QaRoundEvent = Readonly<Omit<CandidateReviewEvent, "event"> & {
  event: Extract<CandidateReviewEvent["event"], { tag: "OPENED" | "REVIEW_COMPLETED" }>;
}>;

export const currentQaRound = (proof: CandidateReviewProof): Readonly<{
  round: QaRoundEvent;
  members: CandidateMembers;
}> => {
  const round = proof.history.findLast(value =>
    value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED");
  const roundEvent = round?.event;
  if (round === undefined || roundEvent === undefined ||
      (roundEvent.tag !== "OPENED" && roundEvent.tag !== "REVIEW_COMPLETED"))
    throw new TypeError("current QA round missing");
  const members = proof.rounds.get(round.id);
  if (members === undefined) throw new TypeError("current QA membership missing");
  return { round: { ...round, event: roundEvent }, members };
};

// Bind every retained REPORT to one admitted independent assessment in the
// exact current reviewer lineage. An unresolved or stale obligation returns
// null so settlement cannot fabricate a disposition or waive a signed finding.
export const verifiedLegacyFindingsForProof = (
  proof: CandidateReviewProof,
): readonly { findingId: CandidateReviewEventId; assessmentEventId: RunEventId }[] | null => {
  const findingIds = proof.history.filter(value => value.event.tag === "REPORT").map(value => value.id);
  if (findingIds.length === 0) return [];
  const allowed = currentReviewerRunIds(proof);
  const bindings: { findingId: CandidateReviewEventId; assessmentEventId: RunEventId }[] = [];
  for (const findingId of findingIds) {
    const admitted = proof.runEvents.filter(value =>
      (value.event.tag === "REVIEW_PASSED" || value.event.tag === "REVIEW_FAILED") &&
      allowed.has(value.runId) &&
      value.event.qaAssessments?.some(assessment =>
        assessment.findingId === findingId && assessment.evidence.length > 0));
    if (admitted.length === 0) return null;
    bindings.push({ findingId, assessmentEventId: admitted.at(-1)!.id });
  }
  return bindings;
};

// A coordinator QA review request is admitted only from independently evidenced
// FAIL_REPAIRABLE review output inside the exact current reviewer lineage, with
// no later successful correction for the same round. No REPORT/SUBMIT/failure
// is synthesized and a no-op or material defect has no such evidence.
export const repairableQaDefect = (proof: CandidateReviewProof): Readonly<{
  taskId: ExecutionTaskId;
  candidateEventId: RunEventId;
  acceptanceRefs: readonly AuthorityRef[];
  evidence: readonly RunEventId[];
  rationale: string;
}> | null => {
  if (currentQaReviewRequest(proof.approval.id, proof.history, proof.rounds,
      proof.tasks, proof.runs, proof.runEvents) !== null) return null;
  const allowed = currentReviewerRunIds(proof);
  const { members } = currentQaRound(proof);
  const failed = proof.runEvents.findLast(value => value.event.tag === "REVIEW_FAILED" &&
    allowed.has(value.runId) &&
    value.event.qaAssessments?.some(assessment => assessment.verdict === "FAIL_REPAIRABLE" &&
      assessment.evidence.length > 0));
  if (failed === undefined || failed.event.tag !== "REVIEW_FAILED") return null;
  if (proof.history.some(value => value.event.tag === "REVIEW_COMPLETED" && value.sequence > failed.sequence))
    return null;
  const assessment = failed.event.qaAssessments?.find(value => value.verdict === "FAIL_REPAIRABLE");
  if (assessment === undefined) return null;
  // A later independent passing assessment of the same issue in that exact
  // reviewer lineage means the defect was already repaired and re-proved.
  if (proof.runEvents.some(value => value.id !== failed.id && value.event.tag === "REVIEW_PASSED" &&
      allowed.has(value.runId) &&
      value.event.qaAssessments?.some(candidate => candidate.findingId === assessment.findingId &&
        (candidate.verdict === "SATISFIED" || candidate.verdict === "NOT_REPRODUCED"))))
    return null;
  const run = proof.runs.find(value => value.id === failed.runId);
  if (run === undefined || run.role !== "REVIEWER" || run.executionTaskId === null) return null;
  const task = proof.tasks.find(value => value.id === run.executionTaskId);
  const member = members.find(value => value[0] === run.executionTaskId);
  if (task === undefined || member === undefined || task.acceptanceRefs.length === 0) return null;
  return {
    taskId: task.id,
    candidateEventId: member[1],
    acceptanceRefs: task.acceptanceRefs,
    evidence: [failed.id],
    rationale: failed.event.summary,
  };
};

// Select the same exact queued member for the observer and the scheduler.
// Retained history alone does not authorize this selection.
export const queuedCandidateReviewMember = (
  proof: CandidateReviewProof,
) => {
  const request = currentQaReviewRequest(proof.approval.id, proof.history, proof.rounds,
    proof.tasks, proof.runs, proof.runEvents);
  if (request !== null && request.event.tag === "QA_REVIEW_REQUESTED") {
    const requestEvent = request.event;
    const task = proof.tasks.find(value => value.id === requestEvent.taskId);
    const member = [...proof.rounds.values()].at(-1)?.find(value => value[0] === requestEvent.taskId);
    if (task === undefined || task.state !== "CANDIDATE_DONE" || member === undefined ||
        member[1] !== requestEvent.candidateEventId)
      throw new TypeError("current QA request member is not eligible");
    return { task, member, submissionId: request.id };
  }
  const decision = deriveAcceptanceDecision({
    ...proof, current: true, coherent: true, mutationConflict: false,
    currentProof: proof.history, diagnostic: null,
  });
  if (decision.tag !== "QUEUED") return null;
  const input = candidateSubmissionEvents(proof.approval.id, proof.history, decision.submissionId);
  const report = input.find(value => value.event.tag === "REPORT");
  if (report?.event.tag !== "REPORT") throw new TypeError("queued QA report missing");
  const taskId = report.event.taskId;
  const task = proof.tasks.find(value => value.id === taskId);
  const member = Array.from(proof.rounds.values()).at(-1)?.find(value => value[0] === taskId);
  if (task === undefined || task.state !== "CANDIDATE_DONE" || member === undefined)
    throw new TypeError("queued QA member is not eligible");
  return { task, member, submissionId: decision.submissionId };
};

export const prepareQueuedCandidateReviewContext = async (
  runtime: CoordinatorRuntime,
  proof: Awaited<ReturnType<typeof observeCurrentCandidateReview>>,
  queued: NonNullable<ReturnType<typeof queuedCandidateReviewMember>>,
): Promise<ResolvedContext> => {
  try {
    return await approvalContext(runtime, proof.approval, queued.task, "REVIEWER", {
      submissionId: queued.submissionId, triggerEventId: queued.member[1],
    });
  } finally {
    const rechecked = await observeCurrentCandidateReview(
      runtime, proof.approval.workItemId, proof.approval.id, proof.history.length,
    );
    if (canonicalJson(rechecked.history) !== canonicalJson(proof.history) ||
        canonicalJson(rechecked.tasks) !== canonicalJson(proof.tasks) ||
        canonicalJson(rechecked.approval) !== canonicalJson(proof.approval))
      throw new TypeError("queued QA admission changed");
  }
};

export const observeCandidateReviewEvents = async (
  runtime: CoordinatorRuntime, workItemId: WorkItemId, approvalId: Approval["id"], sequence?: number,
): Promise<readonly CandidateReviewEvent[]> => {
  if (sequence === undefined) return observeCandidateReviewHistory(runtime, workItemId, approvalId);
  const proof = await observeCurrentCandidateReview(runtime, workItemId, approvalId, sequence);
  const queued = queuedCandidateReviewMember(proof);
  if (queued !== null) await prepareQueuedCandidateReviewContext(runtime, proof, queued);
  return proof.history;
};

export const taskRowsForApproval = (
  runtime: CoordinatorRuntime,
  approvalId: Approval["id"],
): readonly { id: ExecutionTaskId; state: ExecutionTask["state"] }[] =>
  loadTaskStatesForApproval(runtime.database, approvalId)
    .map(([id, state]) => ({ id, state }));

export const signedPlanBytes = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
): Promise<Uint8Array> => {
  const workItem = getWorkItem(runtime, approval.workItemId);
  const plan = getArtifact(runtime, approval.planArtifactRefId);
  if (plan.workItemId !== workItem.id || plan.role !== "PLAN" ||
      plan.orderSource !== undefined || plan.gitCommit !== approval.baselineCommit)
    throw new TypeError("signed PLAN identity does not match the Approval");
  const bytes = await readCommittedFile(workItem.repositoryRoot, approval.baselineCommit, plan.repositoryPath);
  if (sha256(bytes) !== plan.sha256) throw new TypeError("signed PLAN bytes do not match the Approval");
  return bytes;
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
  const approval = selectedApprovalId === undefined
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
  const historical = selectedApprovalId !== undefined &&
    (owner?.id !== approval.id || (workItem.stage !== "EXECUTION" &&
      workItem.stage !== "AWAITING_ACCEPTANCE" && workItem.stage !== "COMPLETE") ||
      (workItem.stage === "COMPLETE" && (() => {
        const runs = listRuns(runtime, workItemId);
        return admittedTerminalR1Artifact(workItem, runs, runs.flatMap(run => listRunEvents(runtime, run.id)),
          listArtifacts(runtime, workItemId), allowedR1CompletionsForSchema(workItem.schemaId)) !== null;
      })()));
  // Zero rows are a lawful historical observation, not a missing-byte fallback.
  if (historical && before.length === 0) return [];
  const tasks = await canonicalTasksForApproval(runtime, approval);
  if (tasks.length === 0) throw new TypeError("required signed task membership is missing");
  if (canonicalJson(getApproval(runtime, approval.id)) !== canonicalJson(approval) ||
      canonicalJson(taskRowsForApproval(runtime, approval.id)) !== canonicalJson(before) ||
      (selectedApprovalId === undefined &&
        (canonicalJson(getWorkItem(runtime, workItemId)) !== canonicalJson(workItem) ||
          currentApprovalForWorkItem(runtime, workItemId)?.id !== approval.id))) {
    throw new TypeError("Approval task observation changed");
  }
  return tasks;
};

export const inspectCurrentFileArtifact = async (
  workItem: WorkItem,
  path: RepositoryPath,
  role: ArtifactRef["role"],
  authorityLayer: ArtifactRef["authorityLayer"],
): Promise<ArtifactRef> => {
  const bytes = readWorkingTreeFile(workItem.repositoryRoot, path);
  const digest = sha256(bytes);
  const head = await resolveHeadCommit(workItem.repositoryRoot);
  let gitCommit: GitCommit | null = null;
  try {
    const committed = await readCommittedFile(workItem.repositoryRoot, head, path);
    if (byteEqual(bytes, committed)) gitCommit = head;
  } catch {
    gitCommit = null;
  }
  return ArtifactRefSchema.parse({
    id: newArtifactRefId(),
    workItemId: workItem.id,
    repositoryPath: path,
    role,
    authorityLayer,
    sha256: digest,
    gitCommit,
  });
};

export const currentFileArtifact = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  path: RepositoryPath,
  role: ArtifactRef["role"],
  authorityLayer: ArtifactRef["authorityLayer"],
): Promise<ArtifactRef> => {
  const inspected = await inspectCurrentFileArtifact(
    workItem,
    path,
    role,
    authorityLayer,
  );
  const existing = findArtifactSnapshot(runtime.database, {
    workItemId: inspected.workItemId,
    repositoryPath: inspected.repositoryPath,
    role: inspected.role,
    authorityLayer: inspected.authorityLayer,
    sha256: inspected.sha256,
    gitCommit: inspected.gitCommit,
  });
  if (existing !== null) return existing;
  storeArtifact(runtime.database, inspected);
  return inspected;
};

export type ResolvedContext = Readonly<{
  source: WorkItemSourceSnapshot;
  authority: ResolvedProjectAuthority;
  artifacts: readonly ArtifactRef[];
  // Selected signed prompt payload. `artifacts` remains the complete signed
  // material identity used for protection, verification and permission binding;
  // this projection only narrows what the rendered prompt includes.
  promptArtifacts?: readonly ArtifactRef[];
  p1Paths: readonly RepositoryPath[];
  contextHash: Sha256;
  qa?: Readonly<{ triggerEventId: RunEventId; events: readonly CandidateReviewEvent[] }>;
  /** Compact, admitted upstream completion material supplied to R3. */
  upstreamConformance?: readonly StageUpstreamConformance[];
}>;

export type StageUpstreamConformance = Readonly<{
  stage: PreSignoffStage;
  runId: Run["id"];
  contextHash: Sha256;
  outputArtifactRefIds: readonly ArtifactRefId[];
  evidence: readonly EvidenceRef[];
  /** null denotes historical proof that was never captured. */
  feedback: readonly RunEvent[] | null;
}>;

const resolvedContext = (
  workItem: WorkItem,
  source: WorkItemSourceSnapshot,
  stage: PreSignoffStage,
  authority: ResolvedProjectAuthority,
  artifacts: readonly ArtifactRef[],
  upstreamConformance: readonly StageUpstreamConformance[] = [],
): ResolvedContext => {
  const resolved = deduplicateArtifactsPreservingOrder(artifacts);
  return {
    source,
    authority,
    artifacts: resolved,
    p1Paths: resolved
      .filter((artifact) => artifact.orderSource === undefined && artifact.authorityLayer === "P1")
      .map((artifact) => artifact.repositoryPath),
    contextHash: sha256Text(
      canonicalJson({
        stage,
        workItemId: workItem.id,
        sourceSha256: workItem.sourceSha256,
        resolvedAuthority: authority,
        materialArtifacts: sortedMaterialProjection(resolved),
        ...(upstreamConformance.length === 0 ? {} : { upstreamConformance }),
      }),
    ),
    upstreamConformance: upstreamConformance.length === 0 ? undefined : upstreamConformance,
  };
};

export const resolveCurrentStageAuthority = async (
  workItem: WorkItem,
  stage: PreSignoffStage,
  catalog?: OrderAuthorityCatalog,
): Promise<readonly [ProjectManifest, ResolvedProjectAuthority]> => {
  const manifest = await loadValidatedProjectManifest(workItem.repositoryRoot);
  if (manifest.projectId !== workItem.projectId) {
    throw new TypeError("WorkItem projectId no longer matches pontivus-order.toml");
  }
  const sources = await resolveAuthoritySources(workItem.repositoryRoot, manifest);
  const admitted = catalog ?? await readCurrentOrderAuthorityCatalog();
  return [
    manifest,
    resolveProjectAuthority(manifest, sources,admitted.entries.map(entry=>entry.orderSource.ref)),
  ];
};


const bodyContainsAuthorityRef = (
  body: string,
  authorityRef: AuthorityRef,
): boolean =>
  body
    .split(/[^A-Za-z0-9_-]+/)
    .some((token) => token === authorityRef);

const stageTemplateAuthorityRefs = (
  workItem: WorkItem, stage: PreSignoffStage,
): readonly AuthorityRef[] => {
  const template=stageTemplateForSchema(workItem.schemaId,stage);
  return template===null?[]:stageDocumentAuthorityRefs(workItem.schemaId,stage,template);
};

const stageArtifactAuthorityRefs = (
  workItem: WorkItem, manifest: ProjectManifest, authority: ResolvedProjectAuthority,
  artifact: ArtifactRef, bytes: Uint8Array,
  includeAllPlanTasks = true,
): Readonly<{mandatory:readonly AuthorityRef[];explicit:readonly AuthorityRef[];projectOnly:readonly AuthorityRef[]}> => {
  const role=artifact.role;
  if(role!=="R1"&&role!=="R2"&&role!=="DESIGN"&&role!=="PLAN"&&role!=="R3")
    throw new TypeError("authority declarations require a lifecycle output");
  if(artifact.orderSource!==undefined||artifact.workItemId!==workItem.id||
    (workItem.schemaId.endsWith("-v2") &&
      artifact.repositoryPath!==workItemDocumentPath(manifest.workItems.root,workItem.id,role)))
    throw new TypeError("authority declarations require the exact canonical WorkItem output");
  if(sha256(bytes)!==artifact.sha256)throw new TypeError("authority declaration output bytes are stale");
  const markdown=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
  const mandatory=stageTemplateAuthorityRefs(workItem,role);
  // V4 execution resolves signed task references per task. The legacy prose
  // declaration scan must not treat references inside the task block as common.
  const legacyProse = role === "PLAN" && !includeAllPlanTasks && !workItem.schemaId.endsWith("-v2")
    ? parseSignedPlan(bytes).prose : markdown;
  const explicit=workItem.schemaId.endsWith("-v2")
    ? stageDocumentAuthorityRefs(workItem.schemaId,role,markdown).filter(ref=>!mandatory.includes(ref))
    : authority.authorityRefs.map(([ref])=>ref).filter(ref=>!mandatory.includes(ref)&&bodyContainsAuthorityRef(legacyProse,ref));
  return {mandatory,explicit:[...explicit,...(role==="PLAN"&&includeAllPlanTasks?
    parseSignedTaskBlockFromPlan(bytes).tasks.flatMap(task=>[...task.acceptanceRefs,...task.authorityRefs]):[])],
    projectOnly:authorityDispositionOwnerRefs(workItem.schemaId,role,markdown)};
};

const applicableAuthorityPaths = async (
  workItem: WorkItem,
  stage: PreSignoffStage,
  manifest: ProjectManifest,
  authority: ResolvedProjectAuthority,
  catalog: OrderAuthorityCatalog,
  upstreamArtifacts: readonly ArtifactRef[],
  producingOutput: ArtifactRef | null,
): Promise<Readonly<{
  resolved: readonly Readonly<{
    path: RepositoryPath;
    authorityLayer: NonNullable<ArtifactRef["authorityLayer"]>;
  }>[];
  concernOnly: readonly RepositoryPath[];
  orderRefs:readonly AuthorityRef[];
}>> => {
  const currentV2=workItem.schemaId.endsWith("-v2");
  if (currentV2 && producingOutput !== null &&
      (producingOutput.workItemId !== workItem.id ||
       producingOutput.role !== stage ||
       producingOutput.authorityLayer !== null ||
       producingOutput.repositoryPath !== workItemDocumentPath(manifest.workItems.root, workItem.id, stage))) {
    throw new TypeError("producing output does not have the exact current-stage identity");
  }
  const declarations=[...upstreamArtifacts,...(currentV2&&producingOutput!==null?[producingOutput]:[])]
    .map(artifact=>stageArtifactAuthorityRefs(workItem,manifest,authority,artifact,
      readWorkingTreeFile(workItem.repositoryRoot,artifact.repositoryPath)));
  const mandatory=[...mandatoryOrderRuntimeRefs(stage),...authority.inheritedDefaultRuleIds,
    ...stageTemplateAuthorityRefs(workItem,stage),...declarations.flatMap(value=>value.mandatory)];
  const explicit=[...(currentV2?manifest.stageAuthorityRefs[stage]??[]:[]),
    ...declarations.flatMap(value=>value.explicit)];
  const projectOnly=[...authority.overrides.map(rule=>rule.authorityRef),...authority.extensions.map(rule=>rule.authorityRef),
    ...declarations.flatMap(value=>value.projectOnly)];
  const replaced=new Set<AuthorityRef>(authority.overrides.map(rule=>rule.defaultRuleId));
  const refs=resolveSourceAwareAuthorityRefs(authority,
    catalog.entries.map(entry=>entry.orderSource.ref).filter(ref=>!replaced.has(ref)),
    currentV2?manifest.refDependencies:{},mandatory,explicit,projectOnly);
  const reachableRefs=new Map(authority.authorityRefs);
  const applicablePaths=new Set<RepositoryPath>();
  for(const ref of refs.projectRefs){
    const path=reachableRefs.get(ref);
    if(path===undefined)throw new TypeError("project authority is not reachable: "+ref);
    applicablePaths.add(path);
  }

  const concernPaths = await resolveConcernAuthoritySources(
    workItem.repositoryRoot,
    manifest,
    workItem.concernIds,
  );
  concernPaths.forEach((path) => applicablePaths.add(path));
  // A declared project P1 instruction is mandatory provider material. An
  // undeclared instruction remains inadmissible; never infer P1 from filename.
  for (const layer of authority.layers) {
    if (layer.layer === "p1") for (const path of layer.sources) {
      if (repositoryPathNamesAgentInstruction(path)) applicablePaths.add(path);
    }
  }
  if (
    currentV2 &&
    applicablePaths.has(workItemDocumentPath(manifest.workItems.root, workItem.id, stage))
  ) {
    throw new TypeError("producing lifecycle output cannot be its own governing dependency");
  }

  const resolved: Array<Readonly<{
    path: RepositoryPath;
    authorityLayer: NonNullable<ArtifactRef["authorityLayer"]>;
  }>> = [];
  const resolvedPaths = new Set<RepositoryPath>();
  for (const layer of authority.layers) {
    for (const path of layer.sources) {
      if (!applicablePaths.has(path)) continue;
      resolved.push({
        path,
        authorityLayer: authorityLayerForManifestLayer(layer.layer),
      });
      resolvedPaths.add(path);
    }
  }

  return {
    resolved,
    concernOnly: concernPaths.filter((path) => !resolvedPaths.has(path)),
    orderRefs:refs.orderRefs,
  };
};

export type StageContextResolution = Readonly<{
  context: ResolvedContext;
  staleStage: PreSignoffStage | null;
}>;

export type StageConformanceResolution = Readonly<{
  context: ResolvedContext;
  outputs: readonly ArtifactRef[];
  staleStage: PreSignoffStage | null;
  admission?: StageUpstreamConformance;
}>;

const currentArtifactBytesMatch = (
  workItem: WorkItem,
  artifact: ArtifactRef,
): boolean => {
  try {
    return sha256(
      readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath),
    ) === artifact.sha256;
  } catch {
    return false;
  }
};

const persistedCurrentArtifactSnapshot = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  artifact: ArtifactRef,
): ArtifactRef | null => {
  try {
    const currentSha256 = sha256(
      readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath),
    );
    if (currentSha256 === artifact.sha256) return artifact;
    return findArtifactSnapshot(runtime.database, {
      workItemId: artifact.workItemId,
      repositoryPath: artifact.repositoryPath,
      role: artifact.role,
      authorityLayer: artifact.authorityLayer,
      sha256: currentSha256,
      gitCommit: null,
    });
  } catch {
    return null;
  }
};

const lifecycleRoleOrder = ["R1", "R2", "DESIGN", "PLAN", "R3"] as const;
type LifecycleRole = (typeof lifecycleRoleOrder)[number];

const artifactsForIds = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  ids: readonly ArtifactRefId[],
  role: LifecycleRole,
): readonly ArtifactRef[] =>
  ids
    .map((id) => getArtifact(runtime, id))
    .filter((artifact) => artifact.workItemId === workItemId && artifact.role === role);

const latestRunCandidateArtifacts = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  role: LifecycleRole,
  includePriorDrafts: boolean,
): readonly ArtifactRef[] => {
  const runs = listRuns(runtime, workItemId)
    .filter((run) => run.role === "STAGE" && run.stage === role)
    .reverse();
  for (const [index, run] of runs.entries()) {
    const events = listRunEvents(runtime, run.id);
    const admitted = admittedStageCompletion(workItemId, run, events);
    if (admitted !== null) {
      const artifacts = artifactsForIds(runtime, workItemId, admitted.artifactRefIds, role);
      if (artifacts.length > 0) return artifacts;
    }

    // A current-v2 R1–PLAN draft can survive a context-freshness return.
    // It remains a draft, never higher authority or downstream conformance.
    if (index !== 0 && !includePriorDrafts) continue;
    const completion = events.findLast((event) =>
      event.event.tag === "STAGE_COMPLETED" && event.event.completion.stage === role
    );
    if (completion?.event.tag === "STAGE_COMPLETED") {
      const artifacts = artifactsForIds(runtime, workItemId, completion.event.artifactRefIds, role);
      if (artifacts.length > 0) return artifacts;
    }

    const adopted = events
      .filter((event) =>
        event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        event.event.disposition === "ADOPTED" &&
        event.event.adoptedArtifactRefId !== null
      )
      .flatMap((event) =>
        event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        event.event.adoptedArtifactRefId !== null
          ? [event.event.adoptedArtifactRefId] : [])
      .map((id) => getArtifact(runtime, id))
      .filter((artifact) => artifact.workItemId === workItemId && artifact.role === role);
    if (adopted.length > 0) return deduplicateArtifacts(adopted);
  }
  return [];
};

/** R3 output is only the exact own-stage adoption from the selected attempt
 * chain or its exact terminal predecessor. A later matching snapshot is not that adoption. */
export const linkedR3OutputArtifact = (
  runtime: CoordinatorRuntime, workItem: WorkItem, run: Run,
): ArtifactRef | null => {
  if (run.workItemId !== workItem.id || run.stage !== "R3" || run.role !== "STAGE") {
    throw new TypeError("R3 output selection has a foreign Run");
  }
  const chain = stageContinuationChain(runtime, run);
  for (const member of [...chain].reverse()) {
    const events = listRunEvents(runtime, member.id)
      .filter(event => member.endedAt === null || event.occurredAt <= member.endedAt);
    for (const event of [...events].reverse()) {
      const disposition = event.event;
      if (disposition.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
          disposition.disposition !== "ADOPTED" || disposition.adoptedArtifactRefId === null) continue;
      const artifact = getArtifact(runtime, disposition.adoptedArtifactRefId);
      if (artifact.workItemId !== workItem.id) throw new TypeError("R3 adopted artifact belongs to another WorkItem");
      if (artifact.authorityLayer !== null) throw new TypeError("R3 adopted artifact has a partial authority identity");
      if (artifact.role !== "R3") continue;
      const proposal = events.find(candidate => candidate.id === disposition.proposalEventId);
      if (proposal?.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
          proposal.runId !== member.id || proposal.sequence >= event.sequence || proposal.event.role !== "R3" ||
          proposal.event.authorityLayer !== null ||
          proposal.event.targetPath !== artifact.repositoryPath) {
        throw new TypeError("R3 adoption does not identify its exact proposed output");
      }
      return currentArtifactBytesMatch(workItem, artifact) ? artifact : null;
    }
  }
  return null;
};

export const currentStageCompletionArtifacts = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
): readonly ArtifactRef[] => {
  if (stage === "R3") {
    const stageRuns = listRuns(runtime, workItem.id).filter(run => run.role === "STAGE" && run.stage === stage);
    const active = stageRuns.findLast(run =>
      (run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT"));
    if (active === undefined) return [];
    const predecessor = stageRuns
      .filter(run => run.attempt === active.attempt - 1)
      .at(-1) ?? null;
    for (const candidate of [active, predecessor]) {
      if (candidate === null) continue;
      const artifact = linkedR3OutputArtifact(runtime, workItem, candidate);
      if (artifact !== null) return [artifact];
    }
    return [];
  }
  const candidates = latestRunCandidateArtifacts(
    runtime, workItem.id, stage, workItem.schemaId.endsWith("-v2"),
  );
  return deduplicateArtifacts(
    candidates.flatMap((candidate) => {
      if (!candidate.repositoryPath.endsWith(".md")) return [];
      const current = persistedCurrentArtifactSnapshot(
        runtime,
        workItem,
        candidate,
      );
      return current === null ? [] : [current];
    }),
  );
};

export const currentStageDraftArtifacts = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  materializeArtifacts = true,
): Promise<readonly ArtifactRef[]> => {
  if (stage === "R3") return [];
  const candidates = latestRunCandidateArtifacts(
    runtime, workItem.id, stage, workItem.schemaId.endsWith("-v2"),
  );
  const semantic = new Map<string, ArtifactRef>();
  for (const candidate of candidates) {
    if (
      !candidate.repositoryPath.endsWith(".md") ||
      currentArtifactBytesMatch(workItem, candidate)
    ) {
      continue;
    }
    const key = canonicalJson([
      candidate.repositoryPath,
      candidate.role,
      candidate.authorityLayer,
    ]);
    semantic.set(key, candidate);
  }

  const drafts: ArtifactRef[] = [];
  for (const candidate of semantic.values()) {
    try {
      drafts.push(materializeArtifacts
        ? await currentFileArtifact(
            runtime, workItem, candidate.repositoryPath, candidate.role, candidate.authorityLayer,
          )
        : await inspectCurrentFileArtifact(
            workItem, candidate.repositoryPath, candidate.role, candidate.authorityLayer,
          ));
    } catch {
      // Missing/non-regular historical outputs have no current draft to review.
    }
  }
  return deduplicateArtifacts(drafts);
};

export const currentLifecycleArtifacts = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<readonly ArtifactRef[]> => {
  const workItem = getWorkItem(runtime, workItemId);
  requireRepositorySourceAvailable(runtime, workItem.repositoryRoot);
  const selected = requireSelectedRepositorySourcePaths(runtime, workItem.repositoryRoot);
  const current: ArtifactRef[] = [];

  const persisted = listArtifacts(runtime, workItemId);
  for (const role of lifecycleRoleOrder) {
    const semantic = new Map<string, ArtifactRef>();
    for (const candidate of persisted) {
      if (
        candidate.role !== role ||
        candidate.repositoryPath !== workItemDocumentPath(selected.manifest.workItems.root, workItem.id, role)
      ) {
        continue;
      }
      const key = canonicalJson([
        candidate.repositoryPath,
        candidate.role,
        candidate.authorityLayer,
      ]);
      const snapshot = persistedCurrentArtifactSnapshot(
        runtime,
        workItem,
        candidate,
      );
      if (snapshot !== null) semantic.set(key, snapshot);
    }
    current.push(...semantic.values());
  }

  const roleRank = new Map(
    lifecycleRoleOrder.map((role, index) => [role, index] as const),
  );
  return [...deduplicateArtifacts(current)].sort((left, right) => {
    const leftRank = roleRank.get(left.role as LifecycleRole) ?? 99;
    const rightRank = roleRank.get(right.role as LifecycleRole) ?? 99;
    if (leftRank !== rightRank) return leftRank - rightRank;
    if (left.repositoryPath !== right.repositoryPath) {
      return left.repositoryPath < right.repositoryPath ? -1 : 1;
    }
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
};

const currentProducingStageArtifact = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  manifest: ProjectManifest,
  stage: PreSignoffStage,
): Promise<ArtifactRef | null> => {
  if (stage === "R3") return currentStageCompletionArtifacts(runtime, workItem, stage)[0] ?? null;

  const expected = workItemDocumentPath(manifest.workItems.root, workItem.id, stage);
  const selected = deduplicateArtifacts([
    ...currentStageCompletionArtifacts(runtime, workItem, stage),
    ...await currentStageDraftArtifacts(runtime, workItem, stage, false),
  ].filter((artifact) => artifact.repositoryPath === expected));
  if (selected.length > 1) throw new TypeError("ambiguous current producing-stage output");
  return selected[0] ?? null;
};

export const resolveStageContextState = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  materializeArtifacts = true,
  producingOutput?: ArtifactRef | null,
): Promise<StageContextResolution> => {
  const validated = await revalidateWorkItemSource(runtime, workItem.id);
  workItem = validated.workItem;
  const source = validated.source;
  const catalog=await readCurrentOrderAuthorityCatalog();
  const [manifest, authority] = await resolveCurrentStageAuthority(workItem, stage,catalog);
  const resolveCurrentArtifact = (
    path: RepositoryPath,
    role: ArtifactRef["role"],
    authorityLayer: ArtifactRef["authorityLayer"],
  ): Promise<ArtifactRef> =>
    materializeArtifacts
      ? currentFileArtifact(runtime, workItem, path, role, authorityLayer)
      : inspectCurrentFileArtifact(workItem, path, role, authorityLayer);

  const priorOutputs: ArtifactRef[] = [];
  const upstreamConformance: StageUpstreamConformance[] = [];
  let staleStage: PreSignoffStage | null = null;
  for (const priorStage of priorStagesForStage(stage)) {
    const conformance = await resolveStageConformanceState(
      runtime,
      workItem,
      priorStage,
      materializeArtifacts,
    );
    if (conformance.staleStage !== null) {
      staleStage = conformance.staleStage;
      break;
    }
    priorOutputs.push(...conformance.outputs);
    if (stage === "R3" && conformance.admission !== undefined) {
      const run = getRun(runtime, conformance.admission.runId);
      const event = listRunEvents(runtime, run.id).findLast(value => value.event.tag === "CONFORMANCE_PASSED");
      if (event === undefined) throw new TypeError("upstream conformance event is unavailable");
      const feedback = readStageConformanceFeedback(runtime, run, event);
      if (workItem.schemaId.endsWith("-v2") && feedback === null) {
        throw new TypeError("current upstream conformance lacks exact captured input and rationale evidence");
      }
      upstreamConformance.push({...conformance.admission, feedback});
    }
  }

  const artifacts: ArtifactRef[] = [];
  const applicable = await applicableAuthorityPaths(
    workItem,
    stage,
    manifest,
    authority,
    catalog,
    priorOutputs,
    workItem.schemaId.endsWith("-v2")
      ? producingOutput === undefined
        ? await currentProducingStageArtifact(runtime, workItem, manifest, stage)
        : producingOutput
      : null,
  );
  const materialAuthority = projectAuthorityForSources(
    authority,
    applicable.resolved.map((entry) => entry.path),
  );
  for (const entry of applicable.resolved) {
    artifacts.push(
      await resolveCurrentArtifact(
        entry.path,
        "GOVERNANCE",
        entry.authorityLayer,
      ),
    );
  }
  for (const path of applicable.concernOnly) {
    artifacts.push(
      await resolveCurrentArtifact(path, "GOVERNANCE", null),
    );
  }
  const bytesByPath=new Map<RepositoryPath,Uint8Array>();
  for(const ref of applicable.orderRefs){
    const entry=catalog.entries.find(value=>value.orderSource.ref===ref);
    if(entry===undefined)throw new TypeError("Order catalog reference is absent: "+ref);
    let bytes=bytesByPath.get(entry.repositoryPath);
    if(bytes===undefined){
      bytes=await readCurrentOrderAuthoritySource(catalog,entry.repositoryPath);
      bytesByPath.set(entry.repositoryPath,bytes);
    }
    const artifact=ArtifactRefSchema.parse({
      id:newArtifactRefId(),workItemId:workItem.id,repositoryPath:entry.repositoryPath,
      role:"GOVERNANCE",authorityLayer:entry.authorityLayer,sha256:entry.sha256,gitCommit:catalog.gitCommit,
      orderSource:applicableOrderSource(entry,authority.inheritedDefaultRuleIds),
    });
    verifyOrderAuthorityBytes(artifact,bytes);
    if(materializeArtifacts){
      retainOrderAuthority(runtime.stateRoot,runtime.config.repositoryRoots,artifact,bytes);
      const {id:_,...snapshot}=artifact;
      const existing=findArtifactSnapshot(runtime.database,snapshot);
      if(existing!==null){artifacts.push(existing);continue;}
      storeArtifact(runtime.database,artifact);
    }
    artifacts.push(artifact);
  }

  artifacts.push(
    await resolveCurrentArtifact(
      normalizeRepositoryPath("pontivus-order.toml"),
      "PROJECT_MANIFEST",
      null,
    ),
  );

  if (stage === "PLAN" || stage === "R3") {
    for (const gate of Object.values(manifest.verification)) {
      for (const path of await expandRepositoryPatterns(
        workItem.repositoryRoot,
        gate.materialRefs,
      )) {
        artifacts.push(
          await resolveCurrentArtifact(
            path,
            "VERIFICATION_MATERIAL",
            null,
          ),
        );
      }
    }
  }

  artifacts.push(...priorOutputs);
  return {
    context: resolvedContext(
      workItem,
      source,
      stage,
      materialAuthority,
      artifacts,
      stage === "R3" ? upstreamConformance : [],
    ),
    staleStage,
  };
};
export const resolveStageConformanceState = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  materializeArtifacts = true,
): Promise<StageConformanceResolution> => {
  const latestRun = [...listRuns(runtime, workItem.id)]
    .reverse()
    .find((run) => run.role === "STAGE" && run.stage === stage);
  const completion = latestRun === undefined
    ? null
    : admittedStageCompletion(workItem.id, latestRun, listRunEvents(runtime, latestRun.id));
  const conformanceEvent = latestRun === undefined
    ? null
    : listRunEvents(runtime, latestRun.id).findLast((event) =>
        event.event.tag === "CONFORMANCE_PASSED" && event.event.stage === stage
      ) ?? null;
  const admission = completion !== null && conformanceEvent?.event.tag === "CONFORMANCE_PASSED"
    ? {
        stage,
        runId: latestRun!.id,
        contextHash: conformanceEvent.event.contextHash,
        outputArtifactRefIds: conformanceEvent.event.outputArtifactRefIds,
        evidence: conformanceEvent.event.evidence,
        feedback: null,
      }
    : undefined;
  // A bare CONFORMANCE_PASSED event is not admitted lifecycle authority.
  const outputs = completion === null
    ? []
    : completion.artifactRefIds.map((id) => getArtifact(runtime, id));
  const currentV2 = workItem.schemaId.endsWith("-v2");
  const outputBytesCurrent = outputs.every((artifact) =>
    artifact.workItemId === workItem.id &&
    artifact.role === artifactRoleForStage(stage) &&
    currentArtifactBytesMatch(workItem, artifact)
  );
  const exactOutput = currentV2 && latestRun?.status === "COMPLETED" &&
      outputs.length === 1 && outputBytesCurrent
    ? outputs[0] ?? null : null;

  let state: StageContextResolution;
  try {
    state = await resolveStageContextState(runtime, workItem, stage, materializeArtifacts, exactOutput);
  } catch (error) {
    if (exactOutput === null) throw error;
    // Invalid declarations cannot seed a downstream stage. Re-resolve only
    // the governing context without the rejected output and return its owner.
    const withoutOutput = await resolveStageContextState(runtime, workItem, stage, materializeArtifacts, null);
    return {
      context: withoutOutput.context, outputs: [],
      staleStage: withoutOutput.staleStage ?? stage,
      admission: undefined,
    };
  }
  if (state.staleStage !== null) {
    return { context: state.context, outputs: [], staleStage: state.staleStage, admission: undefined };
  }
  if (
    completion === null || latestRun === undefined ||
    latestRun.contextHash !== state.context.contextHash ||
    (stage === "R1" && completion.completion.stage === "R1" &&
      !allowedR1CompletionsForSchema(workItem.schemaId).includes(completion.completion.outcome)) ||
    !outputBytesCurrent || (currentV2 && exactOutput === null)
  ) {
    return { context: state.context, outputs: [], staleStage: stage, admission: undefined };
  }
  return { context: state.context, outputs, staleStage: null, admission };
};

export const resolveStageContext = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
): Promise<ResolvedContext> => {
  const state = await resolveStageContextState(runtime, workItem, stage);
  if (state.staleStage !== null) {
    throw new TypeError(
      `current upstream conformance is missing or stale: ${state.staleStage}`,
    );
  }
  return state.context;
};

export const dependencyClosure = (
  runtime: CoordinatorRuntime,
  rootId: ArtifactRefId,
): readonly ArtifactRefId[] => {
  const rows = loadArtifactDependencyEdges(runtime.database);
  const dependencies = new Map<ArtifactRefId, ArtifactRefId[]>();
  for (const [artifactRefId, dependsOnArtifactRefId] of rows) {
    dependencies.set(artifactRefId, [
      ...(dependencies.get(artifactRefId) ?? []),
      dependsOnArtifactRefId,
    ]);
  }

  const result = new Set<ArtifactRefId>();
  const visit = (id: ArtifactRefId): void => {
    for (const dependency of dependencies.get(id) ?? []) {
      if (result.has(dependency)) continue;
      result.add(dependency);
      visit(dependency);
    }
  };
  visit(rootId);
  return [...result].sort();
};

const expandLifecycleMaterialDependencies = (
  runtime: CoordinatorRuntime,
  artifacts: readonly ArtifactRef[],
): readonly ArtifactRef[] =>
  deduplicateArtifacts([
    ...artifacts,
    ...artifacts
      .filter((artifact) =>
        artifact.role === "R1" ||
        artifact.role === "R2" ||
        artifact.role === "DESIGN" ||
        artifact.role === "PLAN" ||
        artifact.role === "R3"
      )
      .flatMap((artifact) =>
        dependencyClosure(runtime, artifact.id).map((id) => getArtifact(runtime, id))
      ),
  ]);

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
  if (plan.workItemId !== approval.workItemId || r3.workItemId !== approval.workItemId ||
      plan.role !== "PLAN" || r3.role !== "R3" || plan.id === r3.id) {
    throw new TypeError("Approval roots do not match their exact WorkItem and roles");
  }
  const ids = dependencyClosure(runtime, r3.id);
  if (!ids.includes(plan.id)) {
    throw new TypeError("R3 dependency closure does not contain the signed PLAN");
  }
  const material = ids
    .filter((id) => id !== plan.id && id !== r3.id)
    .map((id) => getArtifact(runtime, id));
  const closure = { plan, r3, material };
  assertSignedClosureMembers(approval.workItemId, approval.baselineCommit, closure);
  return closure;
};

const verifyDurableApprovalClosure = (
  runtime: CoordinatorRuntime,
  approval: Approval,
): ReturnType<typeof approvalClosure> => {
  const workItem = getWorkItem(runtime, approval.workItemId);
  const closure = approvalClosure(runtime, approval);
  // Individual valid blobs do not establish complete signed membership.
  // Recompute the existing P6 package identity from the immutable closure
  // and signed source hash, never from the current WorkItem source.
  const packageHash = sha256Text(canonicalApprovalPackageJson({
    workItemId: approval.workItemId,
    baselineCommit: approval.baselineCommit,
    sourceSha256: approval.sourceSha256,
    plan: closure.plan,
    r3: closure.r3,
    materialArtifacts: closure.material,
  }));
  if (packageHash !== approval.packageHash) {
    throw new TypeError("approval closure does not match the signed package hash");
  }
  for (const artifact of [closure.plan, closure.r3, ...closure.material]) {
    if (
      artifact.workItemId !== workItem.id ||
      (artifact.orderSource === undefined && artifact.gitCommit !== approval.baselineCommit)
    ) {
      throw new TypeError("approval closure contains artifact outside its baseline");
    }
  }
  return closure;
};

// Cold invocation admission proves shared durable identity without reading
// a repository, signed PLAN bytes, retained artifact bytes or provider state.
export const requireDurableCoordinatorOwnership = (runtime: CoordinatorRuntime): void => {
  const database = runtime.database;
  requireOrderDatabaseIntegrity(database);
  const workItems = loadWorkItems(database);
  const artifactOwners = new Map<ArtifactRefId, WorkItemId>();
  for (const workItem of workItems) {
    for (const artifact of listArtifacts(runtime, workItem.id)) {
      artifactOwners.set(artifact.id, workItem.id);
    }
    const approvals = loadApprovalsForWorkItem(database, workItem.id);
    if ((workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE") &&
        approvals.length === 0) {
      throw new TypeError("current execution owner has no durable Approval: " + workItem.id);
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
          throw new TypeError("durable execution Run does not match its task Approval: " + run.id);
        }
      }
      for (const [index, event] of listRunEvents(runtime, run.id).entries()) {
        if (event.runId !== run.id || event.sequence !== index + 1 || eventOwners.has(event.id)) {
          throw new TypeError("durable RunEvent identity or sequence mismatch: " + run.id);
        }
        eventOwners.set(event.id, run);
      }
    }
    for (const run of runs) {
      if (run.triggerEventId === null) continue;
      const predecessor = eventOwners.get(run.triggerEventId);
      if (predecessor === undefined || predecessor.executionTaskId !== run.executionTaskId ||
          predecessor.attempt >= run.attempt) {
        throw new TypeError("durable execution Run trigger owner mismatch: " + run.id);
      }
    }
  }
  for (const [owner, dependency] of loadArtifactDependencyEdges(database)) {
    const workItemId = artifactOwners.get(owner);
    if (workItemId === undefined || artifactOwners.get(dependency) !== workItemId || owner === dependency) {
      throw new TypeError("durable artifact dependency owner mismatch: " + owner);
    }
  }
};

export const verifyApprovalClosureBytes = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
): Promise<ReturnType<typeof approvalClosure>> => {
  const closure = verifyDurableApprovalClosure(runtime, approval);
  const workItem = getWorkItem(runtime, approval.workItemId);
  for (const artifact of [closure.plan, closure.r3, ...closure.material]) {
    await readArtifactBytes(runtime.stateRoot, workItem.repositoryRoot, artifact);
  }
  return closure;
};

// All inputs to this check are already decoded canonical values. No repository
// or evidence read belongs inside the specification-failure classification.
const validateSignedTaskDefinition = (
  task: Pick<ExecutionTask, "gateIds" | "concernIds" | "acceptanceRefs" | "authorityRefs" | "changeSurface" | "scope" | "exclusions">,
  manifest: ProjectManifest,
  closureArtifacts: readonly ArtifactRef[],
): void => {
  // Every failure here is a proved deterministic task-definition defect over
  // already-decoded canonical values, never an operational resolution failure.
  // Mark it with the canonical core owner so stage.ts can route to PLAN.
  try {
    const materialPaths = new Set(
      closureArtifacts.filter(artifact=>artifact.orderSource===undefined).map(artifact=>artifact.repositoryPath),
    );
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
      signedAuthorityMember(manifest,closureArtifacts,authorityRef);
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

// §38.1 / GW-DOC-VALIDATION-STANDARD §11.1: an acceptance criterion is not
// ready or signable unless the task owns an executable gate that can discharge
// it, and integrated behavior claimed by two tasks belongs to one cumulative
// task. These are deterministic checks over the signed task block only; a
// genuinely human-only criterion must be resolved as exact pre-signoff evidence
// and cannot be discharged by autonomous execution.
type SignedTaskForSufficiency = Readonly<{
  id: string;
  acceptanceRefs: readonly AuthorityRef[];
  gateIds: readonly string[];
  changeSurface: readonly RepositoryPath[];
}>;

const assertCriterionVerificationSufficiency = (
  tasks: readonly SignedTaskForSufficiency[],
): void => {
  for (const task of tasks) {
    if (task.acceptanceRefs.length > 0 && task.gateIds.length === 0)
      throw deterministicTaskBlockFailure(
        `signed task ${task.id} has acceptance criteria without an executable verification gate`);
  }
  for (let index = 0; index < tasks.length; index++) {
    for (let other = index + 1; other < tasks.length; other++) {
      const left = tasks[index]!;
      const right = tasks[other]!;
      const shared = left.acceptanceRefs.filter(ref => right.acceptanceRefs.includes(ref));
      if (shared.length === 0) continue;
      const leftCumulative = right.changeSurface.every(path => left.changeSurface.includes(path));
      const rightCumulative = left.changeSurface.every(path => right.changeSurface.includes(path));
      if (!leftCumulative && !rightCumulative)
        throw deterministicTaskBlockFailure(
          `signed criterion ${shared[0]} has unproved cross-task integration`);
    }
  }
};

export const validateTaskDefinitions = async (
  workItem: WorkItem,
  manifest: ProjectManifest,
  closureArtifacts: readonly ArtifactRef[],
  planBytes: Uint8Array,
): Promise<ReturnType<typeof parseSignedTaskBlockFromPlan>> => {
  await validateProjectManifestResolution(workItem.repositoryRoot, manifest);
  const block = admitSignedTaskBlockForSchema(workItem.schemaId, parseSignedTaskBlockFromPlan(planBytes));
  for (const task of block.tasks) validateSignedTaskDefinition(task, manifest, closureArtifacts);
  assertCriterionVerificationSufficiency(block.tasks);
  return block;
};

// A semantic failure is positive proof only after closure, PLAN and task
// membership have been verified. Missing bytes or incoherent persisted state
// escape as their actual prerequisite failures, never SPEC_INVALID.
export const signedTaskSpecificationFailure = (error: unknown): boolean =>
  error instanceof TypeError && "signedSpecificationInvalid" in error &&
  error.signedSpecificationInvalid === true;

const requireValidSignedTaskDefinition = (
  task: ExecutionTask, manifest: ProjectManifest, signed: readonly ArtifactRef[],
): void => {
  try {
    validateSignedTaskDefinition(task, manifest, signed);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw Object.assign(new TypeError(error.message, { cause: error }), { signedSpecificationInvalid: true });
  }
};

export const verifyInitialSignedTaskSpecification = async (
  runtime: CoordinatorRuntime, approval: Approval, task: ExecutionTask,
): Promise<void> => {
  const closure = await verifyApprovalClosureBytes(runtime, approval);
  const tasks = await canonicalTasksForApproval(runtime, approval);
  const member = tasks.find(value => value.id === task.id);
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
  if (validated.workItem.sourceSha256 !== approval.sourceSha256) {
    throw new TypeError("current WorkItem source no longer matches Approval");
  }
  const closure = await verifyApprovalClosureBytes(runtime, approval);
  const material = deduplicateArtifacts([closure.plan, ...closure.material]);
  const { manifest, signed } = await signedManifestForClosure(runtime, approval, closure);
  const canonicalTasks = await canonicalTasksForApproval(runtime, approval);
  const member = canonicalTasks.find(value => value.id === task.id);
  if (member === undefined || canonicalJson({ ...member, state: task.state }) !== canonicalJson(task))
    throw new TypeError("execution context task does not match signed membership");
  requireValidSignedTaskDefinition(member, manifest, signed);
  const signedGov = material.filter((artifact) =>
    artifact.orderSource === undefined &&
    artifact.role === "GOVERNANCE" &&
    artifact.authorityLayer !== null);
  const retainedOrder = material.filter((artifact) => artifact.orderSource !== undefined);
  // D02.1a: authority identity and payload selection come from the verified
  // baseline manifest and signed members, never from the current tree/catalog.
  const usesV4 = signedContextUsesV4(material);
  const baselineTree = usesV4
    ? await enumerateCommittedTree(validated.workItem.repositoryRoot, approval.baselineCommit) : undefined;
  const expanded: ExpandedAuthoritySources = baselineTree === undefined
    ? signedAuthoritySources(manifest, signedGov)
    : projectAuthorityLayers.reduce<ExpandedAuthoritySources>((sources, layer) => ({
      ...sources,
      [layer]: baselineTree
        .filter(entry => entry.type === "blob" && (entry.mode === "100644" || entry.mode === "100755") &&
          manifest.authority[layer].some(pattern => repositoryPatternMatches(pattern, entry.repositoryPath)))
        .map(entry => entry.repositoryPath),
    }), { p1: [], p2: [], p3: [], p4: [], p5: [], p6: [] });
  const resolvedAuthority = resolveProjectAuthority(manifest, expanded,
    retainedOrder.map(artifact => artifact.orderSource!.ref));
  const authority = projectAuthorityForSources(resolvedAuthority, signedGov.map(artifact => artifact.repositoryPath));
  const v4 = baselineTree === undefined ? undefined : {
    authority: resolvedAuthority,
    declarations: await Promise.all([closure.plan, closure.r3, ...closure.material]
      .filter(artifact => ["R1","R2","DESIGN","PLAN","R3"].includes(artifact.role))
      .map(async artifact => stageArtifactAuthorityRefs(validated.workItem, manifest, resolvedAuthority, artifact,
        await readArtifactBytes(runtime.stateRoot, validated.workItem.repositoryRoot, artifact), false))),
    baselineTree,
    tasks: canonicalTasks,
  };
  const narrowedOrder = narrowRetainedOrderAuthority(
    runtime, retainedOrder, authority.inheritedDefaultRuleIds,
  );
  const narrowedById = new Map(
    narrowedOrder.map((artifact) => [artifact.id, artifact] as const),
  );
  const selected = selectSignedExecutionPromptMaterial({
    workItemId: approval.workItemId,
    closure,
    manifest,
    task,
    ...(v4 === undefined ? {} : {v4}),
  });
  const selectedIds = new Set(selected.map((artifact) => artifact.id));
  const promptArtifacts = deduplicateArtifactsPreservingOrder([
    ...selected.map((artifact) => narrowedById.get(artifact.id) ?? artifact),
    ...(usesV4 ? [] : narrowedOrder.filter((artifact) => !selectedIds.has(artifact.id))),
  ]);
  let qaContext: ResolvedContext["qa"];
  if (qa !== undefined) {
    if (role === "BUILDER" || task.approvalId !== approval.id) throw new TypeError("QA context requires exact signed reviewer or remediator");
    const history = loadCandidateReviewEvents(runtime.database, approval.id);
    const runs = listRuns(runtime, approval.workItemId);
    const events = runs.flatMap(value => listRunEvents(runtime, value.id));
    const rounds = reconstructCandidateRounds(approval, canonicalTasks, runs, events, history);
    const trigger = getRunEvent(runtime, qa.triggerEventId);
    const triggerRun = getRun(runtime, trigger.runId);
    const request = history.find(value => value.id === qa.submissionId && value.event.tag === "QA_REVIEW_REQUESTED");
    // A coordinator request is its own independent issue identity: no REPORT,
    // SUBMIT or human actor is synthesized for its read-only reviewer replay.
    const input = request?.event.tag === "QA_REVIEW_REQUESTED"
      ? [request]
      : candidateSubmissionEvents(approval.id, history, qa.submissionId);
    if (triggerRun.workItemId !== approval.workItemId || triggerRun.executionTaskId !== task.id ||
        triggerRun.baselineCommit !== approval.baselineCommit ||
        input.some(value => value.event.tag === "REPORT" && value.event.taskId !== task.id)) {
      throw new TypeError("QA context must bind the exact submitted task and trigger");
    }
    const submission = input[0]!;
    candidateFindingDispositions(history.filter(value => value.sequence <= submission.sequence), rounds, canonicalTasks, runs, events);
    const memberRound = history.findLast(value => value.sequence < submission.sequence &&
      (value.event.tag === "OPENED" || value.event.tag === "REVIEW_COMPLETED"));
    const member = memberRound === undefined ? undefined : rounds.get(memberRound.id)?.find(([id]) => id === task.id);
    const direct = role === "REVIEWER" && trigger.event.tag === "CANDIDATE_RECORDED" && member?.[1] === trigger.id;
    const successor = linkedSubmission(triggerRun, runs, events, history) === submission.id &&
      (role === "REVIEWER" ? trigger.event.tag === "CANDIDATE_STATE_RECORDED" : trigger.event.tag === "VALIDATION_FAILED");
    if (!direct && !successor) throw new TypeError("QA context trigger is outside the exact submission lineage");
    if (request?.event.tag === "QA_REVIEW_REQUESTED") {
      for (const id of request.event.evidence) getRunEvent(runtime, id);
    }
    renderRequiredQaEvidence(runtime, input);
    qaContext = { triggerEventId: qa.triggerEventId, events: input };
  }
  const { state: _mutableState, ...immutableTask } = task;
  const contextHash = sha256Text(
    canonicalJson({
      stage: "EXECUTION",
      role,
      workItemId: approval.workItemId,
      sourceSha256: approval.sourceSha256,
      // Mutable task state is excluded for every role: admission computes the
      // hash on an eligible TODO task while reconstruction sees RUNNING, and
      // both must consume the same immutable signed identity.
      task: immutableTask,
      ...(qaContext === undefined ? {} : { triggerEventId: qaContext.triggerEventId, qaEvents: qaContext.events }),
      resolvedAuthority: authority,
      materialArtifacts: sortedMaterialProjection(material),
      ...(usesV4 ? {promptMaterial: promptArtifacts.map(signedArtifactIdentity)} : {}),
    }),
  );
  return {
    source: validated.source,
    authority,
    artifacts: material,
    promptArtifacts,
    p1Paths: material
      .filter((artifact) => artifact.orderSource === undefined && artifact.authorityLayer === "P1")
      .map((artifact) => artifact.repositoryPath),
    contextHash,
    ...(qaContext === undefined ? {} : { qa: qaContext }),
  };
};

// Reconstruct the same immutable context after admission, without a second
// context store or an input derived from mutable task state.
export const approvalContextForRun = async (
  runtime: CoordinatorRuntime, approval: Approval, task: ExecutionTask, run: Run,
): Promise<ResolvedContext> => {
  if (run.role === "STAGE" || run.workItemId !== approval.workItemId ||
      run.executionTaskId !== task.id || task.approvalId !== approval.id ||
      run.baselineCommit !== approval.baselineCommit) throw new TypeError("execution context Run identity conflict");
  const history = loadCandidateReviewEvents(runtime.database, approval.id);
  let context: ResolvedContext;
  if (history.length === 0) {
    context = await approvalContext(runtime, approval, task, run.role);
  } else {
    const runs = listRuns(runtime, approval.workItemId);
    const events = runs.flatMap(value => listRunEvents(runtime, value.id));
    const submissionId = linkedSubmission(run, runs, events, history);
    if (submissionId === null) {
      context = await approvalContext(runtime, approval, task, run.role);
    } else {
      if (run.triggerEventId === null) throw new TypeError("QA Run lacks exact trigger");
      context = await approvalContext(runtime, approval, task, run.role, {
        submissionId, triggerEventId: run.triggerEventId,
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
): Promise<Readonly<{material:readonly ArtifactRef[];staleStage:PreSignoffStage|null}>> => {
  const workItem = getWorkItem(runtime, approval.workItemId);
  const closure = approvalClosure(runtime, approval);
  const signed = deduplicateArtifacts([closure.plan, closure.r3, ...closure.material]);
  const signedManifest = signed.find(
    (artifact) => artifact.role === "PROJECT_MANIFEST",
  );
  if (signedManifest === undefined) {
    throw new TypeError("Approval closure does not contain the project manifest");
  }

  const currentManifestBytes = readWorkingTreeFile(
    workItem.repositoryRoot,
    signedManifest.repositoryPath,
  );
  if (sha256(currentManifestBytes) !== signedManifest.sha256) {
    return {material:[
      await inspectCurrentFileArtifact(
        workItem,
        signedManifest.repositoryPath,
        "PROJECT_MANIFEST",
        null,
      ),
    ],staleStage:"R1"};
  }

  const currentState = await resolveStageContextState(
    runtime,
    workItem,
    "R3",
    false,
    currentArtifactBytesMatch(workItem, closure.r3) ? closure.r3 : null,
  );
  if(currentState.staleStage!==null)return {material:[],staleStage:currentState.staleStage};
  const current: ArtifactRef[] = [
    ...expandLifecycleMaterialDependencies(
      runtime,
      currentState.context.artifacts,
    ),
  ];

  for (const artifact of signed) {
    if (
      artifact.role === "R1" ||
      artifact.role === "R2" ||
      artifact.role === "DESIGN" ||
      artifact.role === "PLAN" ||
      artifact.role === "R3"
    ) {
      current.push(
        await inspectCurrentFileArtifact(
          workItem,
          artifact.repositoryPath,
          artifact.role,
          artifact.authorityLayer,
        ),
      );
    }
  }

  // Do not combine stale historical dependency rows with the replacement
  // projection. Earliest failed conformance is already the owning return.
  return {material:deduplicateArtifacts(current),staleStage:null};
};

const changedMaterialOwners = (
  signed: readonly ArtifactRef[],
  current: readonly ArtifactRef[],
): readonly UpstreamReturnStage[] => {
  const signedByIdentity = new Map(
    signed.map((artifact) => [artifactSemanticIdentityKey(artifact), artifact] as const),
  );
  const currentByIdentity = new Map(
    current.map((artifact) => [artifactSemanticIdentityKey(artifact), artifact] as const),
  );
  const identities = new Set([
    ...signedByIdentity.keys(),
    ...currentByIdentity.keys(),
  ]);
  const changedOwners: UpstreamReturnStage[] = [];

  for (const identity of identities) {
    const signedArtifact = signedByIdentity.get(identity);
    const currentArtifact = currentByIdentity.get(identity);
    if (
      signedArtifact !== undefined &&
      currentArtifact !== undefined &&
      materialIdentity(signedArtifact) === materialIdentity(currentArtifact)
    ) {
      continue;
    }
    const changedArtifact = currentArtifact ?? signedArtifact;
    if (changedArtifact !== undefined) {
      changedOwners.push(artifactReturnOwner(changedArtifact));
    }
  }

  return [...new Set(changedOwners)];
};

export const approvalFreshness = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
): Promise<Readonly<{
  fresh: boolean;
  changedOwners: readonly UpstreamReturnStage[];
}>> => {
  try {
    const source = await currentWorkItemSource(runtime, approval.workItemId);
    if (source.sha256 !== approval.sourceSha256) {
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

  if (current.staleStage!==null) return {fresh:false,changedOwners:[current.staleStage]};
  if (approvalMaterialIsFresh(signed, current.material)) {
    return { fresh: true, changedOwners: [] };
  }

  return {
    fresh: false,
    changedOwners: changedMaterialOwners(signed, current.material),
  };
};

export const approvalChangedOwners = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
): Promise<readonly UpstreamReturnStage[]> =>
  (await approvalFreshness(runtime, approval)).changedOwners;

export const currentMaterialFresh = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
): Promise<boolean> => (await approvalFreshness(runtime, approval)).fresh;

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
  if (canonicalJson(getWorkItem(runtime, workItemId)) !== canonicalJson(workItem) ||
      canonicalJson(currentApprovalForWorkItem(runtime, workItemId)) !== canonicalJson(approval))
    throw new TypeError("execution authority observation owner changed");
  if (!freshness.fresh)
    throw staleAuthorityFailure(routeApprovalStale(freshness.changedOwners), "execution Approval material is stale");
  return workItem;
};

export const latestR3Root = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): ArtifactRef => {
  const run = [...listRuns(runtime, workItemId)].reverse()
    .find((candidate) => candidate.stage === "R3" && candidate.role === "STAGE");
  const completion = run === undefined ? null :
    admittedStageCompletion(workItemId, run, listRunEvents(runtime, run.id));
  if (completion?.completion.stage !== "R3" ||
      completion.completion.outcome !== "READY_FOR_SIGNOFF") {
    throw new TypeError("no conformed R3 root exists for sign-off");
  }
  const root = getArtifact(runtime, completion.artifactRefIds[0]!);
  if (root.workItemId !== workItemId || root.role !== "R3") {
    throw new TypeError("R3 conformance must own exactly one R3 root ArtifactRef");
  }
  return root;
};

export const rematerializeCommittedApprovalClosure = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  baselineCommit: GitCommit,
  priorR3: ArtifactRef,
): Promise<Readonly<{
  plan: ArtifactRef;
  r3: ArtifactRef;
  material: readonly ArtifactRef[];
}>> => {
  const priorIds = [priorR3.id, ...dependencyClosure(runtime, priorR3.id)];
  const priorArtifacts = priorIds.map((id) => getArtifact(runtime, id));
  const priorPlans = priorArtifacts.filter((artifact) => artifact.role === "PLAN");
  if (priorPlans.length !== 1) {
    throw new TypeError("R3 closure must contain exactly one PLAN root");
  }
  const priorPlan = priorPlans[0];
  if (priorPlan === undefined) throw new TypeError("R3 closure PLAN root is missing");
  const idMap = new Map<ArtifactRefId, ArtifactRef>();

  for (const prior of priorArtifacts) {
    if (prior.orderSource !== undefined) {
      if (prior.workItemId !== workItem.id) throw new TypeError("foreign WorkItem authority in closure");
      readRetainedOrderAuthority(runtime.stateRoot,prior);
      idMap.set(prior.id,prior);
      continue;
    }
    const bytes = await readCommittedFile(
      workItem.repositoryRoot,
      baselineCommit,
      prior.repositoryPath,
    );
    const digest = sha256(bytes);
    if (digest !== prior.sha256) {
      throw new TypeError(
        `committed sign-off bytes differ from conformed ArtifactRef: ${prior.repositoryPath}`,
      );
    }

    const existing = findArtifactSnapshot(runtime.database, {
      workItemId: workItem.id,
      repositoryPath: prior.repositoryPath,
      role: prior.role,
      authorityLayer: prior.authorityLayer,
      sha256: digest,
      gitCommit: baselineCommit,
    });
    const committed = existing === null
      ? ArtifactRefSchema.parse({
          id: newArtifactRefId(),
          workItemId: workItem.id,
          repositoryPath: prior.repositoryPath,
          role: prior.role,
          authorityLayer: prior.authorityLayer,
          sha256: digest,
          gitCommit: baselineCommit,
        })
      : existing;

    idMap.set(prior.id, committed);
  }

  const r3 = idMap.get(priorR3.id);
  const plan = idMap.get(priorPlan.id);
  if (r3 === undefined || plan === undefined) {
    throw new TypeError("committed sign-off closure rematerialization failed");
  }
  const material = priorIds
    .filter((id) => id !== priorPlan.id && id !== priorR3.id)
    .map((id) => idMap.get(id))
    .filter((artifact): artifact is ArtifactRef => artifact !== undefined);
  return { plan, r3, material };
};

export const computeSignoffPackage = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<Readonly<{
  baselineCommit: GitCommit;
  packageHash: Sha256;
  sourceSha256: Sha256;
  plan: ArtifactRef;
  r3: ArtifactRef;
  material: readonly ArtifactRef[];
  taskBlock: ReturnType<typeof parseSignedTaskBlockFromPlan>;
  conformedR3: ArtifactRef;
}>> => {
  const validatedSource = await revalidateWorkItemSource(runtime, workItemId);
  const workItem = validatedSource.workItem;
  if (!signoffOwnerIsAdmitted(workItem)) {
    throw new TypeError("WorkItem is not awaiting sign-off");
  }
  const currentR3 = await resolveStageConformanceState(
    runtime,
    workItem,
    "R3",
    false,
  );
  if (currentR3.staleStage !== null || currentR3.outputs.length !== 1) {
    const returnTo = UpstreamReturnStageSchema.parse(
      currentR3.staleStage ?? "R3",
    );
    throw staleAuthorityFailure(
      returnTo,
      `current R3 conformance is missing or stale: ${returnTo}`,
    );
  }
  const r3Root = currentR3.outputs[0];
  if (r3Root === undefined) throw new TypeError("current R3 root is missing");
  // A conformed Return verdict must not become sign-off authority.
  if (latestR3Root(runtime, workItem.id).id !== r3Root.id) {
    throw new TypeError("current R3 sign-off root identity is inconsistent");
  }
  const conformedClosure = deduplicateArtifacts([
    r3Root,
    ...dependencyClosure(runtime, r3Root.id).map((id) => getArtifact(runtime, id)),
  ]);
  const currentMaterial = expandLifecycleMaterialDependencies(
    runtime,
    deduplicateArtifacts([
      ...currentR3.context.artifacts,
      r3Root,
    ]),
  );
  if (!approvalMaterialIsFresh(conformedClosure, currentMaterial)) {
    const owner = routeApprovalStale(
      changedMaterialOwners(conformedClosure, currentMaterial),
    );
    throw staleAuthorityFailure(
      owner,
      "R3 dependency closure does not match the current resolved material set",
    );
  }

  const baselineCommit = await resolveHeadCommit(workItem.repositoryRoot);
  let committedSource: Uint8Array;
  try {
    committedSource = await readCommittedFile(
      workItem.repositoryRoot,
      baselineCommit,
      workItem.sourcePath,
    );
  } catch (error) {
    throw new TypeError(
      "WorkItem source is not committed at the selected sign-off baseline",
      { cause: error },
    );
  }
  if (sha256(committedSource) !== workItem.sourceSha256) {
    throw new TypeError(
      "WorkItem source bytes do not match the selected sign-off baseline",
    );
  }

  const committedClosure = await rematerializeCommittedApprovalClosure(
    runtime,
    workItem,
    baselineCommit,
    r3Root,
  );
  const { plan, r3, material } = committedClosure;

  for (const artifact of [plan, r3, ...material]) {
    if (artifact.orderSource !== undefined) {
      readRetainedOrderAuthority(runtime.stateRoot,artifact);
      continue;
    }
    if (artifact.gitCommit !== baselineCommit) {
      throw new TypeError("sign-off material is not committed at the selected baseline");
    }
    const bytes = await readCommittedFile(
      workItem.repositoryRoot,
      baselineCommit,
      artifact.repositoryPath,
    );
    if (sha256(bytes) !== artifact.sha256) {
      throw new TypeError("sign-off material bytes do not match their ArtifactRef");
    }
    const workingBytes = readWorkingTreeFile(
      workItem.repositoryRoot,
      artifact.repositoryPath,
    );
    if (sha256(workingBytes) !== artifact.sha256) {
      throw new TypeError(
        `sign-off material has uncommitted or stale working-tree bytes: ${artifact.repositoryPath}`,
      );
    }
  }

  const planBytes = await readCommittedFile(
    workItem.repositoryRoot,
    baselineCommit,
    plan.repositoryPath,
  );
  const manifest = await loadValidatedProjectManifest(workItem.repositoryRoot);
  const taskBlock = await validateTaskDefinitions(
    workItem,
    manifest,
    [plan, r3, ...material],
    planBytes,
  );
  const packageHash = sha256Text(
    canonicalApprovalPackageJson({
      workItemId: workItem.id,
      baselineCommit,
      sourceSha256: workItem.sourceSha256,
      plan,
      r3,
      materialArtifacts: material,
    }),
  );
  return {
    baselineCommit,
    packageHash,
    sourceSha256: workItem.sourceSha256,
    plan,
    r3,
    material,
    taskBlock,
    conformedR3: r3Root,
  };
};

const persistCommittedApprovalClosure = (
  runtime: CoordinatorRuntime,
  priorR3: ArtifactRef,
  committed: Readonly<{
    plan: ArtifactRef;
    r3: ArtifactRef;
    material: readonly ArtifactRef[];
  }>,
): void => {
  const priorIds = [priorR3.id, ...dependencyClosure(runtime, priorR3.id)];
  const priorArtifacts = priorIds.map((id) => getArtifact(runtime, id));
  const committedArtifacts = [
    committed.plan,
    committed.r3,
    ...committed.material,
  ];

  const committedForPrior = (prior: ArtifactRef): ArtifactRef => {
    const matches = committedArtifacts.filter((artifact) =>
      artifactSemanticIdentityKey(artifact) === artifactSemanticIdentityKey(prior) &&
      materialIdentity(artifact) === materialIdentity(prior)
    );
    if (matches.length !== 1 || matches[0] === undefined) {
      throw new TypeError(
        "committed sign-off closure does not map one-to-one to conformed material",
      );
    }
    return matches[0];
  };

  for (const artifact of committedArtifacts) {
    const existing = findArtifactSnapshot(runtime.database, {
      workItemId: artifact.workItemId,
      repositoryPath: artifact.repositoryPath,
      role: artifact.role,
      authorityLayer: artifact.authorityLayer,
      sha256: artifact.sha256,
      gitCommit: artifact.gitCommit,
      ...(artifact.orderSource === undefined ? {} : { orderSource: artifact.orderSource }),
    });
    if (existing === null) storeArtifact(runtime.database, artifact);
  }

  for (const [ownerId, dependencyId] of loadArtifactDependencyEdgesForOwners(
    runtime.database,
    priorIds,
  )) {
    const priorOwner = priorArtifacts.find((artifact) => artifact.id === ownerId);
    const priorDependency = priorArtifacts.find(
      (artifact) => artifact.id === dependencyId,
    );
    if (priorOwner === undefined || priorDependency === undefined) {
      throw new TypeError("conformed dependency edge references missing material");
    }
    storeArtifactDependency(
      runtime.database,
      committedForPrior(priorOwner).id,
      committedForPrior(priorDependency).id,
    );
  }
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
  const persisted = [...new Set([prepared.conformedR3.id,
    ...dependencyClosure(runtime, prepared.conformedR3.id)])]
    .sort().map(id => getArtifact(runtime, id));
  const committed = [prepared.plan, prepared.r3, ...prepared.material];
  if (persisted.some(artifact => artifact.workItemId !== workItemId) ||
      persisted.length !== committed.length ||
      !approvalMaterialIsFresh(persisted, committed)) {
    throw new TypeError("prospective sign-off closure identity is inconsistent");
  }
  return persisted;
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

const inspectStaleSignoffAuthorityOwner = async (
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

const reconcileWorkItemAuthorityUnlocked = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedOwner: UpstreamReturnStage,
): Promise<WorkItem> => {
  const expected = UpstreamReturnStageSchema.parse(expectedOwner);
  const inspectedOwner = await inspectStaleSignoffAuthorityOwner(runtime, workItemId);
  if (inspectedOwner === null) {
    throw new TypeError("approval authority is current; reconciliation is not required");
  }
  if (inspectedOwner !== expected) {
    throw new TypeError("stale authority owner changed before reconciliation");
  }

  const recheckedOwner = await inspectStaleSignoffAuthorityOwner(runtime, workItemId);
  if (recheckedOwner === null) {
    throw new TypeError("approval authority became current before reconciliation");
  }
  if (recheckedOwner !== expected) {
    throw new TypeError("stale authority owner changed before reconciliation commit");
  }

  return withTransaction(runtime.database, () => {
    const current = getWorkItem(runtime, workItemId);
    const transition = transitionWorkItem(current, {
      tag: "RECONCILE_AUTHORITY",
      owner: expected,
    });
    updateWorkItemLifecycle(runtime.database, workItemId, transition);
    return getWorkItem(runtime, workItemId);
  });
};

export const reconcileWorkItemAuthority = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  expectedOwner: UpstreamReturnStage,
  acceptance?: Readonly<{expectedApprovalId:Approval["id"];expectedReviewSequence:number}>,
): Promise<WorkItem> =>
  withWorkItemOperatorMutation(runtime,workItemId,async()=>{
    if(acceptance===undefined) return reconcileWorkItemAuthorityUnlocked(runtime,workItemId,expectedOwner);
    const {expectedApprovalId,expectedReviewSequence}=acceptance;
    const before=requireCurrentAcceptanceIdentity(runtime,workItemId,expectedApprovalId,expectedReviewSequence);
    for(let i=0;i<2;i++){
      try { await observeCurrentCandidateReview(runtime,workItemId,expectedApprovalId,expectedReviewSequence); }
      catch(error) { if(staleAuthorityOwnerForFailure(error)===expectedOwner) continue; throw error; }
      throw new TypeError("signed material authority is current");
    }
    return withTransaction(runtime.database,()=>{
      const current=requireCurrentAcceptanceIdentity(runtime,workItemId,expectedApprovalId,expectedReviewSequence);
      if(canonicalJson(current)!==canonicalJson(before)) throw new TypeError("Acceptance authority return identity changed");
      blockExecutionTasksForApproval(runtime.database,expectedApprovalId);
      updateWorkItemLifecycle(runtime.database,workItemId,transitionWorkItem(current.workItem,{tag:"RECONCILE_AUTHORITY",owner:expectedOwner}));
      return getWorkItem(runtime,workItemId);
    });
  });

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
  const finalBaseline = await resolveHeadCommit(
    getWorkItem(runtime, workItemId).repositoryRoot,
  );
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
    if (current.sourceSha256 !== prepared.sourceSha256) {
      throw new TypeError("WorkItem source authority changed before sign-off commit");
    }
    if (
      sha256(
        readWorkingTreeFile(current.repositoryRoot, current.sourcePath),
      ) !== prepared.sourceSha256
    ) {
      throw new TypeError("WorkItem source bytes changed before sign-off commit");
    }
    for (const artifact of [
      prepared.plan,
      prepared.r3,
      ...prepared.material,
    ]) {
      if (artifact.orderSource !== undefined) {
        readRetainedOrderAuthority(runtime.stateRoot,artifact);
        continue;
      }
      if (
        sha256(
          readWorkingTreeFile(
            current.repositoryRoot,
            artifact.repositoryPath,
          ),
        ) !== artifact.sha256
      ) {
        throw new TypeError(
          `sign-off material changed before commit: ${artifact.repositoryPath}`,
        );
      }
    }
    const transition = transitionWorkItem(current, { tag: "SIGN_OFF" });
    persistCommittedApprovalClosure(
      runtime,
      prepared.conformedR3,
      prepared,
    );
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
  withWorkItemOperatorMutation(
    runtime,
    workItemId,
    () => signOffWorkItemUnlocked(
      runtime,
      workItemId,
      expectedPackageHash,
      approvedBy,
    ),
  );
