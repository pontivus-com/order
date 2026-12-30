import { isDeliverySchema } from "../core/work-item-source.ts";
import {
  applicableOrderSource,
  mandatoryOrderRuntimeRefs,
  operationMaterialPatterns,
  type StageAuthorityDeclarations,
} from "../core/authority-selection.ts";

import { canonicalJson, normalizeRepositoryPath } from "../core/canonical.ts";
import {
  type Approval,
  type ArtifactRef,
  type ArtifactRefId,
  ArtifactRefSchema,
  type AuthorityRef,
  type CandidateReviewEvent,
  EvidencePathSchema,
  type EvidenceRef,
  type GitCommit,
  type OrderAuthorityCatalog,
  type ProjectManifest,
  type ReadinessEdit,
  type RepositoryPath,
  type RepositoryPattern,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunId,
  repositoryPathNamesAgentInstruction,
  type Sha256,
  type UpstreamReturnStage,
  UpstreamReturnStageSchema,
  type WorkItem,
  type WorkItemDecision,
  type WorkItemId,
  type WorkItemSourceSnapshot,
} from "../core/contracts.ts";

import { parseSignedTaskBlockFromPlan } from "../core/execution.ts";
import {
  artifactRoleForStage,
  authorityLayerForManifestLayer,
  changedApprovalMaterial,
  deduplicateArtifacts,
  deduplicateArtifactsPreservingOrder,
  invalidatedArtifactIds,
  type PreSignoffStage,
  priorStagesForStage,
  projectAuthorityForSources,
  type ResolvedProjectAuthority,
  resolveProjectAuthority,
  requireProjectP3AuthorityRefs,
  resolveSourceAwareAuthorityRefs,
  sortedMaterialProjection,
} from "../core/governance.ts";
import {
  admittedStageCompletion,
  currentLifecycleOutput,
  currentStageConformanceRun,
  latestStageAuthorityDecision,
  publishedStageOutput,
  readinessRepairReceiptArtifact,
  repairReceiptHistory,
} from "../core/stage-admission";
import {
  allowedR1CompletionsForSchema,
  authorityDispositionOwnerRefs,
  stageDocumentAuthorityRefs,
  stageTemplateForSchema,
  validateStageDocumentStructure,
  workItemDocumentPath,
} from "../core/work-item-source.ts";
import {
  readRetainedOrderAuthority,
  retainOrderAuthority,
  verifyOrderAuthorityBytes,
} from "../shell/authority-bytes.ts";
import { readCurrentOrderAuthorityCatalog, readCurrentOrderAuthoritySource } from "../shell/authority-catalog.ts";
import {
  expandRepositoryPatterns,
  loadValidatedProjectManifest,
  parseProjectManifestText,
  readProjectManifestSnapshot,
  resolveAuthoritySources,
  resolveConcernAuthoritySources,
} from "../shell/project.ts";
import {
  readCommittedFileIfPresent,
  readWorkingTreeFile,
  readWorkingTreeFileIfPresent,
  resolveHeadCommit,
} from "../shell/repository.ts";
import { byteEqual, newArtifactRefId, sha256, sha256Text } from "../shell/runtime.ts";
import {
  findArtifactSnapshot,
  loadArtifactDependencyEdges,
  loadArtifactDependencyEdgesForOwners,
  loadApproval,
  loadApprovalsForWorkItem,
  loadArtifact,
  loadArtifactsForWorkItem,
  loadCurrentApprovalForWorkItem,
  loadWorkItemDecisions,
  loadWorkItem,
  storeArtifactDependency,
  storeArtifact,
  withTransaction,
} from "../shell/sqlite.ts";

import { getRun, getRunEvent, listRunEvents, listRuns } from "./run.ts";
import { evidenceRefAtPath, readEvidenceRef } from "./run-evidence.ts";
import { acceptedStageConformanceArtifactRefId, stageContinuationChain } from "./run-history";
import { type CoordinatorRuntime, requireRepositorySourceAvailable } from "./runtime.ts";
import { requireSelectedRepositorySourcePaths } from "./source-observation";
import { readStageConformanceFeedback } from "./stage-feedback";
import { revalidateWorkItemSource } from "./work-item-source.ts";

export { requireSelectedRepositorySourcePaths };

const STALE_AUTHORITY_FAILURE = "STALE_AUTHORITY";

type StaleAuthorityFailure = TypeError &
  Readonly<{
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

const isStaleAuthorityFailure = (error: unknown): error is StaleAuthorityFailure =>
  error instanceof TypeError &&
  "orderCode" in error &&
  (error as { orderCode?: unknown }).orderCode === STALE_AUTHORITY_FAILURE &&
  "staleAuthorityOwner" in error &&
  UpstreamReturnStageSchema.safeParse((error as { staleAuthorityOwner?: unknown }).staleAuthorityOwner).success;

export const staleAuthorityOwnerForFailure = (error: unknown): UpstreamReturnStage | null =>
  isStaleAuthorityFailure(error) ? UpstreamReturnStageSchema.parse(error.staleAuthorityOwner) : null;

export const getWorkItem = (runtime: CoordinatorRuntime, workItemId: WorkItemId): WorkItem =>
  loadWorkItem(runtime.database, workItemId);

// A decision's UUID locates its immutable reviewed material. These refs
// are never a physical lifecycle output, including after Return.
export const reviewedR3ArtifactId = (decisionId: RunEventId): ArtifactRefId =>
  decisionId.replace(/^event_/, "artifact_");

export const listArtifacts = (runtime: CoordinatorRuntime, workItemId: WorkItemId): readonly ArtifactRef[] => {
  const reviews = new Set(
    loadWorkItemDecisions(runtime.database, workItemId).map((receipt) => reviewedR3ArtifactId(receipt.id)),
  );
  return loadArtifactsForWorkItem(runtime.database, workItemId).filter((ref) => !reviews.has(ref.id));
};

export const getArtifact = (runtime: CoordinatorRuntime, artifactRefId: ArtifactRefId): ArtifactRef =>
  loadArtifact(runtime.database, artifactRefId);

export const getApproval = (runtime: CoordinatorRuntime, approvalId: Approval["id"]): Approval =>
  loadApproval(runtime.database, approvalId);

export const currentApprovalForWorkItem = (runtime: CoordinatorRuntime, workItemId: WorkItemId): Approval | null =>
  loadCurrentApprovalForWorkItem(runtime.database, workItemId);

export const inspectCurrentFileArtifact = async (
  workItem: WorkItem,
  path: RepositoryPath,
  role: ArtifactRef["role"],
  authorityLayer: ArtifactRef["authorityLayer"],
  committedReads?: Map<string, Uint8Array | null>,
  baseline?: GitCommit,
  override?: Uint8Array,
): Promise<ArtifactRef> => {
  const bytes = override ?? readWorkingTreeFile(workItem.repositoryRoot, path);
  const digest = sha256(bytes);
  const head = baseline ?? (await resolveHeadCommit(workItem.repositoryRoot));
  const committed = await readCommittedFileIfPresent(workItem.repositoryRoot, head, path, committedReads);
  const gitCommit: GitCommit | null = committed !== null && byteEqual(bytes, committed) ? head : null;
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
  materialize = true,
  committedReads?: Map<string, Uint8Array | null>,
  baseline?: GitCommit,
): Promise<ArtifactRef> => {
  const inspected = await inspectCurrentFileArtifact(workItem, path, role, authorityLayer, committedReads, baseline);
  const { id: _, ...snapshot } = inspected;
  const existing =
    role === "R3" && inspected.gitCommit === null
      ? (listArtifacts(runtime, workItem.id).findLast(
          (ref) => ref.role === "R3" && canonicalJson({ ...ref, id: inspected.id }) === canonicalJson(inspected),
        ) ?? null)
      : findArtifactSnapshot(runtime.database, snapshot);
  if (existing !== null) return existing;
  if (materialize) storeArtifact(runtime.database, inspected);
  return inspected;
};

export const selectedProjectRequirements = (artifacts: readonly ArtifactRef[]) => {
  const selected = new Map<ArtifactRef["repositoryPath"], ArtifactRef>();
  for (const artifact of artifacts) {
    if (artifact.orderSource || artifact.authorityLayer !== "P3") continue;
    const prior = selected.get(artifact.repositoryPath);
    if (prior && prior.sha256 !== artifact.sha256) throw new TypeError("conflicting selected P3 source identities");
    selected.set(artifact.repositoryPath, artifact);
  }
  return selected;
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

export const resolvedContext = (
  workItem: WorkItem,
  source: WorkItemSourceSnapshot,
  stage: PreSignoffStage,
  authority: ResolvedProjectAuthority,
  artifacts: readonly ArtifactRef[],
  upstreamConformance: readonly StageUpstreamConformance[] = [],
  currentProjectManifestSha256?: Sha256,
): ResolvedContext => {
  const resolved = deduplicateArtifactsPreservingOrder(artifacts, currentProjectManifestSha256);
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
  _stage: PreSignoffStage,
  catalog?: OrderAuthorityCatalog,
  proposed?: ProjectManifest,
): Promise<readonly [ProjectManifest, ResolvedProjectAuthority]> => {
  const manifest = proposed ?? (await loadValidatedProjectManifest(workItem.repositoryRoot));
  if (manifest.projectId !== workItem.projectId) {
    throw new TypeError("WorkItem projectId no longer matches pontivus-order.toml");
  }
  const sources = await resolveAuthoritySources(workItem.repositoryRoot, manifest);
  const admitted = catalog ?? (await readCurrentOrderAuthorityCatalog());
  return [
    manifest,
    resolveProjectAuthority(
      manifest,
      sources,
      admitted.entries.map((entry) => entry.orderSource.ref),
    ),
  ];
};

const stageTemplateAuthorityRefs = (workItem: WorkItem, stage: PreSignoffStage): readonly AuthorityRef[] => {
  const template = stageTemplateForSchema(workItem.schemaId, stage);
  return template === null ? [] : stageDocumentAuthorityRefs(workItem.schemaId, stage, template);
};

// One typed daemon integration of the existing pure R2 grammar and selected
// P3 authority.
export const requireCurrentR2Material = (
  schemaId: WorkItem["schemaId"],
  material: string | Uint8Array,
  authority: ResolvedProjectAuthority,
): readonly AuthorityRef[] => {
  if (!isDeliverySchema(schemaId)) return [];
  try {
    const markdown =
      typeof material === "string" ? material : new TextDecoder("utf-8", { fatal: true }).decode(material);
    validateStageDocumentStructure(schemaId, "R2", markdown);
    const refs = authorityDispositionOwnerRefs(schemaId, "R2", markdown);
    requireProjectP3AuthorityRefs(authority, refs);
    return refs;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "current R2 material is invalid";
    throw Object.assign(new TypeError(detail), { orderCode: "STAGE_AUTHORITY_PRECONDITION" as const });
  }
};

export const stageArtifactAuthorityRefs = (
  workItem: WorkItem,
  manifest: ProjectManifest,
  authority: ResolvedProjectAuthority,
  artifact: ArtifactRef,
  bytes: Uint8Array,
  includeAllPlanTasks = true,
  qualifyR2 = true,
): StageAuthorityDeclarations => {
  const role = artifact.role;
  if (role !== "R1" && role !== "R2" && role !== "DESIGN" && role !== "PLAN" && role !== "R3")
    throw new TypeError("authority declarations require a lifecycle output");
  if (
    artifact.orderSource !== undefined ||
    artifact.workItemId !== workItem.id ||
    artifact.repositoryPath !== workItemDocumentPath(manifest.workItems.root, workItem.id, role)
  )
    throw new TypeError("authority declarations require the exact canonical WorkItem output");
  if (sha256(bytes) !== artifact.sha256) throw new TypeError("authority declaration output bytes are stale");
  try {
    const projectOnly = role === "R2" && qualifyR2 ? requireCurrentR2Material(workItem.schemaId, bytes, authority) : [];
    const markdown = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const mandatory = stageTemplateAuthorityRefs(workItem, role);
    const explicit = stageDocumentAuthorityRefs(workItem.schemaId, role, markdown).filter(
      (ref) => !mandatory.includes(ref),
    );
    const tasks = role === "PLAN" && includeAllPlanTasks ? parseSignedTaskBlockFromPlan(bytes).tasks : [];
    return {
      mandatory,
      explicit: [...explicit, ...tasks.flatMap((task) => [...task.acceptanceRefs, ...task.authorityRefs])],
      operationPatterns: operationMaterialPatterns(
        manifest,
        tasks.flatMap((task) => task.operationIds ?? []),
      ),
      projectOnly,
    };
  } catch (error) {
    if (error instanceof Error) Object.assign(error, { rejectedDeclaration: true });
    throw error;
  }
};

const applicableAuthorityPaths = async (
  workItem: WorkItem,
  stage: PreSignoffStage,
  manifest: ProjectManifest,
  authority: ResolvedProjectAuthority,
  catalog: OrderAuthorityCatalog,
  upstreamArtifacts: readonly ArtifactRef[],
  producingOutput: ArtifactRef | null,
  qualifyProducingR2: boolean,
  repairBytes?: ReadonlyMap<ArtifactRefId, Uint8Array>,
): Promise<
  Readonly<{
    resolved: readonly Readonly<{
      path: RepositoryPath;
      authorityLayer: NonNullable<ArtifactRef["authorityLayer"]>;
    }>[];
    concernOnly: readonly RepositoryPath[];
    orderRefs: readonly AuthorityRef[];
    operationPatterns: readonly RepositoryPattern[];
  }>
> => {
  if (
    producingOutput !== null &&
    (producingOutput.workItemId !== workItem.id ||
      producingOutput.role !== stage ||
      producingOutput.authorityLayer !== null ||
      producingOutput.repositoryPath !== workItemDocumentPath(manifest.workItems.root, workItem.id, stage))
  ) {
    throw new TypeError("producing output does not have the exact current-stage identity");
  }
  const declarations = [
    ...upstreamArtifacts.map((artifact) =>
      stageArtifactAuthorityRefs(
        workItem,
        manifest,
        authority,
        artifact,
        repairBytes?.get(artifact.id) ?? readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath),
      ),
    ),
    ...(producingOutput !== null
      ? [
          stageArtifactAuthorityRefs(
            workItem,
            manifest,
            authority,
            producingOutput,
            repairBytes?.get(producingOutput.id) ??
              readWorkingTreeFile(workItem.repositoryRoot, producingOutput.repositoryPath),
            true,
            qualifyProducingR2,
          ),
        ]
      : []),
  ];
  const mandatory = [
    ...mandatoryOrderRuntimeRefs(stage),
    ...authority.inheritedDefaultRuleIds,
    ...stageTemplateAuthorityRefs(workItem, stage),
    ...declarations.flatMap((value) => value.mandatory),
  ];
  const explicit = [...(manifest.stageAuthorityRefs[stage] ?? []), ...declarations.flatMap((value) => value.explicit)];
  const projectOnly = [
    ...authority.overrides.map((rule) => rule.authorityRef),
    ...authority.extensions.map((rule) => rule.authorityRef),
    ...declarations.flatMap((value) => value.projectOnly),
  ];
  const replaced = new Set<AuthorityRef>(authority.overrides.map((rule) => rule.defaultRuleId));
  const refs = resolveSourceAwareAuthorityRefs(
    authority,
    catalog.entries.map((entry) => entry.orderSource.ref).filter((ref) => !replaced.has(ref)),
    manifest.refDependencies,
    mandatory,
    explicit,
    projectOnly,
  );
  const reachableRefs = new Map(authority.authorityRefs);
  const applicablePaths = new Set<RepositoryPath>();
  for (const ref of refs.projectRefs) {
    const path = reachableRefs.get(ref);
    if (path === undefined) throw new TypeError(`project authority is not reachable: ${ref}`);
    applicablePaths.add(path);
  }

  const concernPaths = await resolveConcernAuthoritySources(workItem.repositoryRoot, manifest, workItem.concernIds);
  concernPaths.forEach((path) => applicablePaths.add(path));
  // A missing registry entry cannot select its own declaration for review.
  if (isDeliverySchema(workItem.schemaId) && (stage === "R2" || stage === "R3")) {
    const own = workItemDocumentPath(manifest.workItems.root, workItem.id, stage);
    for (const layer of authority.layers)
      if (layer.layer === "p3") for (const path of layer.sources) if (path !== own) applicablePaths.add(path);
  }
  // A declared project P1 instruction is mandatory provider material. An
  // undeclared instruction remains inadmissible; never infer P1 from filename.
  for (const layer of authority.layers) {
    if (layer.layer === "p1")
      for (const path of layer.sources) {
        if (repositoryPathNamesAgentInstruction(path)) applicablePaths.add(path);
      }
  }
  if (applicablePaths.has(workItemDocumentPath(manifest.workItems.root, workItem.id, stage))) {
    throw new TypeError("producing lifecycle output cannot be its own governing dependency");
  }

  const resolved: Array<
    Readonly<{
      path: RepositoryPath;
      authorityLayer: NonNullable<ArtifactRef["authorityLayer"]>;
    }>
  > = [];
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
    orderRefs: refs.orderRefs,
    operationPatterns: [...new Set(declarations.flatMap((declaration) => declaration.operationPatterns))],
  };
};

export type StageContextResolution = Readonly<{
  changedMaterial?: readonly ArtifactRef[];
  revalidateIds?: readonly ArtifactRefId[];
  context: ResolvedContext;
  staleStage: PreSignoffStage | null;
}>;

export type StageConformanceResolution = StageContextResolution &
  Readonly<{
    outputs: readonly ArtifactRef[];
    admission?: StageUpstreamConformance;
  }>;

export const currentArtifactBytesMatch = (workItem: WorkItem, artifact: ArtifactRef): boolean => {
  const bytes = readWorkingTreeFileIfPresent(workItem.repositoryRoot, artifact.repositoryPath);
  return bytes !== null && sha256(bytes) === artifact.sha256;
};

const persistedCurrentArtifactSnapshot = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  artifact: ArtifactRef,
): ArtifactRef | null => {
  const bytes = readWorkingTreeFileIfPresent(workItem.repositoryRoot, artifact.repositoryPath);
  if (bytes === null) return null;
  const currentSha256 = sha256(bytes);
  if (currentSha256 === artifact.sha256) return artifact;
  // A same-hash R3 fallback could instead select review-only material.
  if (artifact.role === "R3") return null;
  return findArtifactSnapshot(runtime.database, {
    workItemId: artifact.workItemId,
    repositoryPath: artifact.repositoryPath,
    role: artifact.role,
    authorityLayer: artifact.authorityLayer,
    sha256: currentSha256,
    gitCommit: null,
  });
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

// A selected but unproved repair invalidates this owner. Falling through to
// an older ACCEPT or provider completion would silently change authority.
const repairCompletionForOwner = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  owner: PreSignoffStage,
  repairBytes?: ReadonlyMap<ArtifactRefId, Uint8Array>,
) => {
  const decisions = loadWorkItemDecisions(runtime.database, workItem.id);
  const receipt = latestStageAuthorityDecision(workItem.id, owner, decisions);
  if (receipt?.event.tag !== "READINESS_REPAIR_RECORDED") return null;
  const artifacts = listArtifacts(runtime, workItem.id);
  const selected = readinessRepairReceiptArtifact(workItem, owner, decisions, artifacts);
  if (receipt.sourceSha256 === workItem.sourceSha256 && !selected)
    throw new Error("repair receipt does not identify its persisted output");
  if (!selected || (!repairBytes?.has(selected.id) && !currentArtifactBytesMatch(workItem, selected)))
    throw staleAuthorityFailure(owner, "repair receipt no longer matches its source or output");
  return repairReceiptProof(runtime, receipt, selected);
};

const latestRunCandidateArtifacts = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  role: LifecycleRole,
  includePriorDrafts: boolean,
): readonly ArtifactRef[] => {
  const repaired = repairCompletionForOwner(runtime, getWorkItem(runtime, workItemId), role);
  if (repaired !== null) return [repaired.artifact];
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
    const completion = events.findLast(
      (event) => event.event.tag === "STAGE_COMPLETED" && event.event.completion.stage === role,
    );
    if (completion?.event.tag === "STAGE_COMPLETED") {
      const artifacts = artifactsForIds(runtime, workItemId, completion.event.artifactRefIds, role);
      if (artifacts.length > 0) return artifacts;
    }

    const adopted = events
      .filter(
        (event) =>
          event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
          event.event.disposition === "ADOPTED" &&
          event.event.adoptedArtifactRefId !== null,
      )
      .flatMap((event) =>
        event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && event.event.adoptedArtifactRefId !== null
          ? [event.event.adoptedArtifactRefId]
          : [],
      )
      .map((id) => getArtifact(runtime, id))
      .filter((artifact) => artifact.workItemId === workItemId && artifact.role === role);
    if (adopted.length > 0) return deduplicateArtifacts(adopted);
  }
  return [];
};

export const linkedR3OutputArtifact = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  run: Run,
): ArtifactRef | null => {
  if (run.workItemId !== workItem.id || run.stage !== "R3" || run.role !== "STAGE") {
    throw new TypeError("R3 output selection has a foreign Run");
  }
  const chain = stageContinuationChain(runtime, run);
  for (const member of [...chain].reverse()) {
    const events = listRunEvents(runtime, member.id).filter(
      (event) => member.endedAt === null || event.occurredAt <= member.endedAt,
    );
    for (const event of [...events].reverse()) {
      const disposition = event.event;
      if (
        disposition.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
        disposition.disposition !== "ADOPTED" ||
        disposition.adoptedArtifactRefId === null
      )
        continue;
      const artifact = getArtifact(runtime, disposition.adoptedArtifactRefId);
      if (artifact.workItemId !== workItem.id) throw new TypeError("R3 adopted artifact belongs to another WorkItem");
      if (artifact.authorityLayer !== null) throw new TypeError("R3 adopted artifact has a partial authority identity");
      if (artifact.role !== "R3") continue;
      const proposal = events.find((candidate) => candidate.id === disposition.proposalEventId);
      if (
        proposal?.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
        proposal.runId !== member.id ||
        proposal.sequence >= event.sequence ||
        proposal.event.role !== "R3" ||
        proposal.event.authorityLayer !== null ||
        proposal.event.targetPath !== artifact.repositoryPath
      ) {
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
  const stageRuns = listRuns(runtime, workItem.id).filter((run) => run.role === "STAGE" && run.stage === stage);
  const active = stageRuns.findLast((run) => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT");
  // Every accepted conformance, including R3, is bound to the exact ArtifactRef
  // selected by the human decision, never an unrelated prior adoption.
  const start =
    active === undefined
      ? null
      : listRunEvents(runtime, active.id).find((event) => event.event.tag === "STAGE_STARTED");
  if (
    active !== undefined &&
    start?.event.tag === "STAGE_STARTED" &&
    "acceptedDecisionEventId" in start.event &&
    typeof start.event.acceptedDecisionEventId === "string"
  ) {
    const artifactId = acceptedStageConformanceArtifactRefId(runtime, active);
    const entitled = getArtifact(runtime, artifactId);
    if (entitled.workItemId !== workItem.id || entitled.role !== stage || entitled.authorityLayer !== null)
      throw new TypeError("accepted conformance output has foreign or partial identity");
    const current = persistedCurrentArtifactSnapshot(runtime, workItem, entitled);
    return current?.id === entitled.id ? [current] : [];
  }
  if (stage === "R3") {
    if (active === undefined) return [];
    const predecessor = stageRuns.filter((run) => run.attempt === active.attempt - 1).at(-1) ?? null;
    for (const candidate of [active, predecessor]) {
      if (candidate === null) continue;
      const artifact = linkedR3OutputArtifact(runtime, workItem, candidate);
      if (artifact !== null) return [artifact];
    }
    return [];
  }
  const candidates = latestRunCandidateArtifacts(runtime, workItem.id, stage, true);
  const observed = deduplicateArtifacts(
    candidates.flatMap((candidate) => {
      if (!candidate.repositoryPath.endsWith(".md")) return [];
      const current = persistedCurrentArtifactSnapshot(runtime, workItem, candidate);
      return current === null ? [] : [current];
    }),
  );
  const output = currentLifecycleOutput(workItem.id, stage, observed);
  return output === null ? [] : [output];
};

// A fresh review may inspect the unchanged published document against a new
// request. Never carry forward the old decision as evidence for that request.
const publishedDocument = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  selection: "CURRENT" | "REVIEW_PRIOR_SOURCE",
  bases?: ReadonlyMap<ArtifactRefId, Uint8Array>,
): ArtifactRef | null => {
  const receipt = latestStageAuthorityDecision(
    workItem.id,
    stage,
    loadWorkItemDecisions(runtime.database, workItem.id),
  );
  if (!receipt) return null;
  if (selection === "REVIEW_PRIOR_SOURCE") {
    if (workItem.stage !== "R3" || stage === "R3" || receipt.sourceSha256 === workItem.sourceSha256) return null;
  } else {
    if (receipt.event.tag === "READINESS_REPAIR_RECORDED")
      return repairCompletionForOwner(runtime, workItem, stage, bases)?.artifact ?? null;
    if (receipt.sourceSha256 !== workItem.sourceSha256) return null;
  }
  if (receipt.event.tag !== "STAGE_DECISION_RECORDED" || receipt.event.decision.tag !== "ACCEPT") return null;
  const target = receipt.event.decision.target;
  const events =
    target.tag === "PROPOSAL" ? listRunEvents(runtime, getRunEvent(runtime, target.proposalEventId).runId) : [];
  const output = publishedStageOutput(workItem.id, stage, receipt, events, listArtifacts(runtime, workItem.id));
  if (!output) return null;
  const bytes = bases?.get(output.id) ?? readWorkingTreeFileIfPresent(workItem.repositoryRoot, output.repositoryPath);
  if (!bytes || sha256(bytes) !== output.sha256) return null;
  if (selection === "REVIEW_PRIOR_SOURCE")
    validateStageDocumentStructure(workItem.schemaId, stage, new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  return output;
};

/** The human receipt selects the stage output; publication must have finished
 * before that output can enter a downstream context or signed package. */
export const humanAcceptedStageArtifact = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  repairBytes?: ReadonlyMap<ArtifactRefId, Uint8Array>,
): ArtifactRef | null => publishedDocument(runtime, workItem, stage, "CURRENT", repairBytes);

export const currentStageDraftArtifacts = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  materializeArtifacts = true,
): Promise<readonly ArtifactRef[]> => {
  if (stage === "R3") return [];
  const candidates = latestRunCandidateArtifacts(runtime, workItem.id, stage, true);
  const semantic = new Map<string, ArtifactRef>();
  for (const candidate of candidates) {
    if (!candidate.repositoryPath.endsWith(".md") || currentArtifactBytesMatch(workItem, candidate)) {
      continue;
    }
    const key = canonicalJson([candidate.repositoryPath, candidate.role, candidate.authorityLayer]);
    semantic.set(key, candidate);
  }

  const drafts: ArtifactRef[] = [];
  for (const candidate of semantic.values()) {
    // Only positive absence may be ignored. Integrity and inspection failures
    // must reach the authority owner rather than becoming an empty draft.
    if (readWorkingTreeFileIfPresent(workItem.repositoryRoot, candidate.repositoryPath) === null) continue;
    drafts.push(
      materializeArtifacts
        ? await currentFileArtifact(
            runtime,
            workItem,
            candidate.repositoryPath,
            candidate.role,
            candidate.authorityLayer,
          )
        : await inspectCurrentFileArtifact(
            workItem,
            candidate.repositoryPath,
            candidate.role,
            candidate.authorityLayer,
          ),
    );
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
  const head = await resolveHeadCommit(workItem.repositoryRoot);
  for (const role of lifecycleRoleOrder) {
    if (workItem.stage === "R3" && role !== "R3") {
      const selectedOutput =
        humanAcceptedStageArtifact(runtime, workItem, role) ??
        publishedDocument(runtime, workItem, role, "REVIEW_PRIOR_SOURCE");
      if (selectedOutput !== null) {
        current.push(selectedOutput);
        continue;
      }
    }
    const semantic = new Map<string, ArtifactRef>();
    for (const candidate of persisted) {
      if (
        candidate.role !== role ||
        candidate.repositoryPath !== workItemDocumentPath(selected.manifest.workItems.root, workItem.id, role)
      ) {
        continue;
      }
      const key = canonicalJson([candidate.repositoryPath, candidate.role, candidate.authorityLayer]);
      const snapshot = persistedCurrentArtifactSnapshot(runtime, workItem, candidate);
      // Equal working bytes can have both draft and committed snapshots.
      // Keep the current baseline regardless of ArtifactRef UUID ordering.
      if (snapshot !== null && semantic.get(key)?.gitCommit !== head) semantic.set(key, snapshot);
    }
    current.push(...semantic.values());
  }

  const roleRank = new Map(lifecycleRoleOrder.map((role, index) => [role, index] as const));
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

export const currentProducingStageArtifact = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  manifest: ProjectManifest,
  stage: PreSignoffStage,
): Promise<ArtifactRef | null> => {
  if (stage === "R3") {
    const output =
      humanAcceptedStageArtifact(runtime, workItem, stage) ??
      currentStageCompletionArtifacts(runtime, workItem, stage)[0] ??
      null;
    return currentLifecycleOutput(workItem.id, stage, output === null ? [] : [output]);
  }

  const expected = workItemDocumentPath(manifest.workItems.root, workItem.id, stage);
  const observed = deduplicateArtifacts(
    [
      ...currentStageCompletionArtifacts(runtime, workItem, stage),
      ...(await currentStageDraftArtifacts(runtime, workItem, stage, false)),
    ].filter((artifact) => artifact.repositoryPath === expected),
  );
  return currentLifecycleOutput(workItem.id, stage, observed);
};

// One evaluation-local memo and Order catalog eliminate repeated recursive
// authority derivation. No fact, artifact or result is reused across commands.
const resolveStageContextStateWithMemo = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  materializeArtifacts: boolean,
  memo: Map<PreSignoffStage, StageConformanceResolution>,
  catalog: OrderAuthorityCatalog,
  producingOutput?: ArtifactRef | null,
  retainRepairSources = false,
  repairBytes?: ReadonlyMap<ArtifactRefId, Uint8Array>,
  committedReads = new Map<string, Uint8Array | null>(),
  reviewing = false,
  files?: ReadonlyMap<string, Uint8Array>,
): Promise<StageContextResolution> => {
  const validated = await revalidateWorkItemSource(runtime, workItem.id);
  workItem = validated.workItem;
  const source = validated.source;
  const manifestBytes = files?.get("pontivus-order.toml");
  const [manifest, authority] = await resolveCurrentStageAuthority(
    workItem,
    stage,
    catalog,
    manifestBytes
      ? parseProjectManifestText(new TextDecoder("utf-8", { fatal: true }).decode(manifestBytes))
      : undefined,
  );
  const currentProjectManifestSha256 = manifestBytes
    ? sha256(manifestBytes)
    : readProjectManifestSnapshot(workItem.repositoryRoot).sha256;
  const priorOutputs: ArtifactRef[] = [];
  const upstreamConformance: StageUpstreamConformance[] = [];
  let changedMaterial: readonly ArtifactRef[] | undefined;
  let staleStage: PreSignoffStage | null = null;
  for (const priorStage of priorStagesForStage(stage)) {
    const cached = memo.get(priorStage);
    const conformance =
      cached ??
      (await resolveStageConformanceStateWithMemo(
        runtime,
        workItem,
        priorStage,
        materializeArtifacts,
        memo,
        catalog,
        repairBytes,
        committedReads,
        reviewing,
        files,
      ));
    if (cached === undefined) memo.set(priorStage, conformance);
    if (conformance.staleStage !== null) {
      changedMaterial = conformance.changedMaterial;
      staleStage = conformance.staleStage;
      break;
    }
    priorOutputs.push(...conformance.outputs);
    if (stage === "R3" && conformance.admission !== undefined) {
      const run = getRun(runtime, conformance.admission.runId);
      const selected = conformance.admission;
      const event = listRunEvents(runtime, run.id).findLast(
        ({ event }) =>
          event.tag === "CONFORMANCE_PASSED" &&
          event.stage === selected.stage &&
          event.contextHash === selected.contextHash &&
          canonicalJson(event.outputArtifactRefIds) === canonicalJson(selected.outputArtifactRefIds),
      );
      const feedback = event === undefined ? [] : readStageConformanceFeedback(runtime, run, event);
      if (feedback === null) {
        throw new TypeError("current upstream conformance lacks exact captured input and rationale evidence");
      }
      upstreamConformance.push({ ...conformance.admission, feedback });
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
    producingOutput === undefined
      ? await currentProducingStageArtifact(runtime, workItem, manifest, stage)
      : producingOutput,
    producingOutput !== undefined && producingOutput !== null,
    repairBytes,
  );
  const materialAuthority = projectAuthorityForSources(
    authority,
    applicable.resolved.map((entry) => entry.path),
  );
  const baseline = await resolveHeadCommit(workItem.repositoryRoot);
  const resolveCurrentArtifact = (
    path: RepositoryPath,
    role: ArtifactRef["role"],
    authorityLayer: ArtifactRef["authorityLayer"],
  ): Promise<ArtifactRef> => {
    const overlay = files?.get(path);
    return overlay
      ? inspectCurrentFileArtifact(workItem, path, role, authorityLayer, committedReads, baseline, overlay)
      : currentFileArtifact(
          runtime,
          workItem,
          path,
          role,
          authorityLayer,
          materializeArtifacts,
          committedReads,
          baseline,
        );
  };
  for (const entry of applicable.resolved) {
    artifacts.push(await resolveCurrentArtifact(entry.path, "GOVERNANCE", entry.authorityLayer));
  }
  for (const path of applicable.concernOnly) {
    artifacts.push(await resolveCurrentArtifact(path, "GOVERNANCE", null));
  }
  const bytesByPath = new Map<RepositoryPath, Uint8Array>();
  for (const ref of applicable.orderRefs) {
    const entry = catalog.entries.find((value) => value.orderSource.ref === ref);
    if (entry === undefined) throw new TypeError(`Order catalog reference is absent: ${ref}`);
    let bytes = bytesByPath.get(entry.repositoryPath);
    if (bytes === undefined) {
      bytes = await readCurrentOrderAuthoritySource(catalog, entry.repositoryPath);
      bytesByPath.set(entry.repositoryPath, bytes);
    }
    const artifact = ArtifactRefSchema.parse({
      id: newArtifactRefId(),
      workItemId: workItem.id,
      repositoryPath: entry.repositoryPath,
      role: "GOVERNANCE",
      authorityLayer: entry.authorityLayer,
      sha256: entry.sha256,
      gitCommit: catalog.gitCommit,
      orderSource: applicableOrderSource(entry, authority.inheritedDefaultRuleIds),
    });
    if (materializeArtifacts || retainRepairSources)
      retainOrderAuthority(runtime.stateRoot, runtime.config.repositoryRoots, artifact, bytes);
    else verifyOrderAuthorityBytes(artifact, bytes);
    if (materializeArtifacts) {
      const { id: _, ...snapshot } = artifact;
      const existing = findArtifactSnapshot(runtime.database, snapshot);
      if (existing !== null) {
        artifacts.push(existing);
        continue;
      }
      storeArtifact(runtime.database, artifact);
    }
    artifacts.push(artifact);
  }

  artifacts.push(
    await resolveCurrentArtifact(normalizeRepositoryPath("pontivus-order.toml"), "PROJECT_MANIFEST", null),
  );

  if (stage === "PLAN" || stage === "R3") {
    const paths = new Set<RepositoryPath>();
    for (const patterns of [
      ...Object.values(manifest.verification).map((gate) => gate.materialRefs),
      applicable.operationPatterns,
    ]) {
      for (const path of await expandRepositoryPatterns(workItem.repositoryRoot, patterns)) paths.add(path);
    }
    for (const path of paths) artifacts.push(await resolveCurrentArtifact(path, "VERIFICATION_MATERIAL", null));
  }

  if ((await resolveHeadCommit(workItem.repositoryRoot)) !== baseline)
    throw new TypeError("repository HEAD changed during stage material observation");
  artifacts.push(...priorOutputs);
  return {
    context: resolvedContext(
      workItem,
      source,
      stage,
      materialAuthority,
      artifacts,
      stage === "R3" ? upstreamConformance : [],
      currentProjectManifestSha256,
    ),
    staleStage,
    revalidateIds: [...memo.values()].flatMap((x) => x.revalidateIds ?? []),
    changedMaterial,
  };
};

export const resolveStageContextState = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  materializeArtifacts = true,
  producingOutput?: ArtifactRef | null,
): Promise<StageContextResolution> => {
  const catalog = await readCurrentOrderAuthorityCatalog();
  return resolveStageContextStateWithMemo(
    runtime,
    workItem,
    stage,
    materializeArtifacts,
    new Map(),
    catalog,
    producingOutput,
    false,
    undefined,
    undefined,
    stage === "R3" && workItem.stage === "R3",
  );
};

// Resolve all downstream contexts over the same prospective snapshots, before
// any file mutation and again at readback. No speculative SQL rows.
export const repairContexts = async (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  run: Run,
  edits: readonly ReadinessEdit[],
  outputs: readonly ArtifactRef[],
  bases: ReadonlyMap<ArtifactRefId, Uint8Array>,
  retain: boolean,
  registration?: import("../core/contracts").Registration,
  preview = false,
) => {
  const previous = new Map<string, Uint8Array>();
  const proposed = new Map<string, Uint8Array>();
  for (const e of edits) {
    const base = bases.get(e.artifactRefId);
    if (!base || sha256(base) !== e.baseSha256) throw new TypeError("changed repair base");
    previous.set(e.targetPath, base);
    proposed.set(e.targetPath, new TextEncoder().encode(e.content));
  }
  if (registration) {
    previous.set("pontivus-order.toml", new TextEncoder().encode(registration.baseContent));
    proposed.set("pontivus-order.toml", new TextEncoder().encode(registration.content));
  }
  const catalog = await readCurrentOrderAuthorityCatalog();
  const previousStages = new Map<PreSignoffStage, StageConformanceResolution>();
  const original = await resolveStageContextStateWithMemo(
    runtime,
    item,
    "R3",
    false,
    previousStages,
    catalog,
    undefined,
    false,
    bases,
    undefined,
    true,
    previous,
  );
  if (original.staleStage || original.context.contextHash !== run.contextHash)
    throw new TypeError("reviewed authority changed");
  const revalidations: ReadinessEdit[] = [];
  const memo = new Map<PreSignoffStage, StageConformanceResolution>();
  const bytes = new Map<ArtifactRefId, Uint8Array>();
  const contexts = new Map<ArtifactRefId, ResolvedContext>();
  for (const owner of ["R1", "R2", "DESIGN", "PLAN"] as const) {
    const prior = original.context.artifacts.find(
      (a) => a.role === owner && a.authorityLayer === null && !a.orderSource,
    );
    if (!prior) throw new TypeError("missing upstream document " + owner);
    const index = edits.findIndex((edit) => edit.owner === owner);
    const edit = edits[index];
    const output = edit ? outputs[index] : prior;
    if (edit) {
      if (
        edit.artifactRefId !== prior.id ||
        edit.baseSha256 !== prior.sha256 ||
        edit.targetPath !== prior.repositoryPath ||
        (output.sha256 === prior.sha256) !== !!edit.revalidate
      )
        throw new TypeError("reviewed base changed");
      if (owner !== "R2") validateStageDocumentStructure(item.schemaId, owner, edit.content);
      bytes.set(output.id, new TextEncoder().encode(edit.content));
    } else if (!currentArtifactBytesMatch(item, prior)) throw new TypeError("unchanged dependent drifted");
    const state = await resolveStageContextStateWithMemo(
      runtime,
      item,
      owner,
      false,
      memo,
      catalog,
      output,
      retain && !!edit,
      bytes,
      undefined,
      false,
      proposed,
    );
    if (state.staleStage) throw staleAuthorityFailure(state.staleStage, "stale findings material");
    if (!edit || edit.revalidate) {
      const before = previousStages.get(owner);
      if (!before) throw new TypeError("missing prior dependency context for " + owner);
      const changed =
        before.context.contextHash !== state.context.contextHash || before.revalidateIds?.includes(prior.id) === true;
      if (changed && !edit && preview) {
        const content = readWorkingTreeFile(item.repositoryRoot, prior.repositoryPath);
        if (sha256(content) !== prior.sha256) throw new TypeError("dependent changed during review");
        revalidations.push({
          owner,
          artifactRefId: prior.id,
          targetPath: prior.repositoryPath,
          baseSha256: prior.sha256,
          content: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(content),
          revalidate: true,
        });
      } else if (changed !== !!edit?.revalidate) {
        throw new TypeError("dependent revalidation mismatch for " + owner);
      }
    }
    contexts.set(output.id, state.context);
    memo.set(owner, { context: state.context, outputs: [output], staleStage: null });
  }
  return { contexts, plan: memo.get("PLAN")!.outputs[0], revalidations };
};

// Retain immutable sources before SQL. A reviewed proposal supplies its
// verified postimage until publication. Settled outputs are read from disk.
export const prepareOutputContext = async (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  owner: PreSignoffStage,
  output: ArtifactRef,
  postimage?: Uint8Array,
  retainSources = true,
) => {
  const resolve = async (retain: boolean) =>
    resolveStageContextStateWithMemo(
      runtime,
      item,
      owner,
      false,
      new Map(),
      await readCurrentOrderAuthorityCatalog(),
      output,
      retain,
      postimage && new Map([[output.id, postimage]]),
    );
  const prepared = await resolve(retainSources);
  if (prepared.staleStage !== null) throw staleAuthorityFailure(prepared.staleStage, "output dependency is stale");
  const current = await resolve(false);
  const selected = (context: ResolvedContext) =>
    context.artifacts.filter(
      (ref) =>
        ref.authorityLayer === null &&
        ref.role !== "GOVERNANCE" &&
        ref.role !== "PROJECT_MANIFEST" &&
        ref.role !== "VERIFICATION_MATERIAL",
    );
  if (
    current.staleStage !== null ||
    current.context.contextHash !== prepared.context.contextHash ||
    canonicalJson(selected(current.context)) !== canonicalJson(selected(prepared.context))
  )
    throw new TypeError("output material changed during authority preparation");
  return current.context;
};

export const storeOutputDependencies = (
  runtime: CoordinatorRuntime,
  item: WorkItem,
  output: ArtifactRef,
  context: ResolvedContext,
): void => {
  for (const ref of context.artifacts) {
    if (ref.orderSource !== undefined) readRetainedOrderAuthority(runtime.stateRoot, ref);
    else if (sha256(readWorkingTreeFile(item.repositoryRoot, ref.repositoryPath)) !== ref.sha256)
      throw new TypeError("output dependency bytes changed before settlement");
    let persisted = ref;
    if (ref.role === "GOVERNANCE" || ref.role === "PROJECT_MANIFEST" || ref.role === "VERIFICATION_MATERIAL") {
      const { id: _, ...snapshot } = ref;
      const existing = findArtifactSnapshot(runtime.database, snapshot);
      if (existing === null) storeArtifact(runtime.database, ref);
      else persisted = existing;
    } else if (canonicalJson(getArtifact(runtime, ref.id)) !== canonicalJson(ref))
      throw new TypeError("selected upstream output lost its persisted identity");
    storeArtifactDependency(runtime.database, output.id, persisted.id);
  }
};

// Replay only immutable facts. Current selection and filesystem freshness are
// separate checks, since a lost-response retry may follow another revision.
export const repairReceiptProof = (runtime: CoordinatorRuntime, receipt: WorkItemDecision, artifact: ArtifactRef) => {
  const event = receipt.event;
  if (event.tag !== "READINESS_REPAIR_RECORDED") throw new TypeError("expected repair receipt");
  const proposal = getRunEvent(runtime, event.proposalEventId);
  const run = getRun(runtime, getRunEvent(runtime, event.consentEventId).runId);
  const history = stageContinuationChain(runtime, run).flatMap((r) => listRunEvents(runtime, r.id));
  const proof = repairReceiptHistory(receipt, artifact, run, history);
  if (
    !proof ||
    proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
    !("content" in proposal.event) ||
    sha256Text(canonicalJson(proposal.event)) !== event.revisionSha256 ||
    sha256Text(proof.target.content) !== artifact.sha256 ||
    !proof.conformance.evidence[0]
  )
    throw new TypeError("repair receipt lacks its exact producing Run proof");
  const bytes = readEvidenceRef(runtime, proposal.runId, proof.conformance.evidence[0]);
  return { ...proof, bytes };
};

/** The selected Run owns the inspection link. A linked assessment can retain
 * its member bytes on a different producer only through a proved receipt. */
export const readReferencedEvidence = (runtime: CoordinatorRuntime, runId: RunId, relativePath: string): Uint8Array => {
  const path = EvidencePathSchema.parse(relativePath);
  const run = getRun(runtime, runId);
  const decisions = loadWorkItemDecisions(runtime.database, run.workItemId);
  let ref = evidenceRefAtPath(runtime, runId, path);
  for (const { event } of decisions) {
    if (event.tag !== "HISTORICAL_EVIDENCE" || event.runId !== runId) continue;
    for (const candidate of event.evidence) {
      if (candidate.relativePath !== path) continue;
      if (ref && canonicalJson(ref) !== canonicalJson(candidate)) throw new TypeError("ambiguous historical evidence");
      ref = candidate;
    }
  }
  if (!ref) throw new TypeError("evidence path is not referenced by a persisted event or decision");
  for (const { event } of listRunEvents(runtime, runId)) {
    if (
      event.tag !== "CONFORMANCE_PASSED" ||
      !event.repairReceiptEventId ||
      !event.evidence.some((member) => member.relativePath === path)
    )
      continue;
    const receipt = decisions.find((decision) => decision.id === event.repairReceiptEventId);
    const output = event.outputArtifactRefIds[0];
    if (!receipt || !output) throw new TypeError("missing repair evidence owner");
    const proof = repairReceiptProof(runtime, receipt, getArtifact(runtime, output));
    if (proof.run.id !== runId || canonicalJson(proof.conformance) !== canonicalJson(event))
      throw new TypeError("repair proof belongs to a different inspection");
    return proof.bytes;
  }
  return readEvidenceRef(runtime, runId, ref);
};

const resolveStageConformanceStateWithMemo = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  materializeArtifacts: boolean,
  memo: Map<PreSignoffStage, StageConformanceResolution>,
  catalog: OrderAuthorityCatalog,
  repairBytes?: ReadonlyMap<ArtifactRefId, Uint8Array>,
  committedReads = new Map<string, Uint8Array | null>(),
  reviewing = false,
  files?: ReadonlyMap<string, Uint8Array>,
): Promise<StageConformanceResolution> => {
  const repair = repairCompletionForOwner(runtime, workItem, stage, repairBytes);
  const document = reviewing ? publishedDocument(runtime, workItem, stage, "REVIEW_PRIOR_SOURCE", repairBytes) : null;
  const humanArtifact =
    document ?? repair?.artifact ?? humanAcceptedStageArtifact(runtime, workItem, stage, repairBytes);
  if (humanArtifact !== null) {
    const state = await resolveStageContextStateWithMemo(
      runtime,
      workItem,
      stage,
      materializeArtifacts,
      memo,
      catalog,
      humanArtifact,
      false,
      repairBytes,
      committedReads,
      false,
      files,
    );
    if (state.staleStage !== null) return { ...state, outputs: [] };
    if (document) return { context: state.context, outputs: [document], staleStage: null };
    if (repair !== null) {
      const stored = loadArtifactDependencyEdgesForOwners(runtime.database, [humanArtifact.id]).map(([, dependency]) =>
        getArtifact(runtime, dependency),
      );
      if (stored.some((ref) => ref.workItemId !== workItem.id))
        throw new Error("repair dependency belongs to another WorkItem");
      const changedMaterial = changedApprovalMaterial(stored, state.context.artifacts);
      if (
        repair.conformance.contextHash !== state.context.contextHash ||
        changedMaterial.length !== 0 ||
        state.context.artifacts.some(
          (ref) =>
            lifecycleRoleOrder.some((role) => role === ref.role) && !stored.some((member) => member.id === ref.id),
        )
      ) {
        // A fresh review may inspect the retained document, never inherit
        // its stale conformance for sign-off or another workflow step.
        if (reviewing && workItem.stage === "R3")
          return {
            context: state.context,
            outputs: [humanArtifact],
            staleStage: null,
            revalidateIds: [humanArtifact.id],
          };
        return { context: state.context, outputs: [], staleStage: stage, changedMaterial };
      }
      for (const ref of stored) if (ref.orderSource) readRetainedOrderAuthority(runtime.stateRoot, ref);
      return {
        context: state.context,
        outputs: [humanArtifact],
        staleStage: null,
        admission: {
          stage,
          runId: repair.run.id,
          contextHash: repair.conformance.contextHash,
          outputArtifactRefIds: [humanArtifact.id],
          evidence: repair.conformance.evidence,
          feedback: null,
        },
      };
    }
    if (materializeArtifacts && stage !== "R3")
      withTransaction(runtime.database, () => {
        // Reaccepting unchanged bytes can select an earlier signed snapshot.
        // Adding today's dependencies would change that Approval's immutable closure.
        if (humanArtifact.gitCommit !== null) {
          const approvals = loadApprovalsForWorkItem(runtime.database, workItem.id);
          if (approvals.length) {
            const affected = invalidatedArtifactIds([humanArtifact.id], loadArtifactDependencyEdges(runtime.database));
            if (approvals.some((approval) => affected.includes(approval.r3ArtifactRefId))) return;
          }
        }
        for (const dependency of state.context.artifacts) {
          if (dependency.id !== humanArtifact.id)
            storeArtifactDependency(runtime.database, humanArtifact.id, dependency.id);
        }
      });
    const run = listRuns(runtime, workItem.id)
      .filter((candidate) => candidate.role === "STAGE" && candidate.stage === stage)
      .at(-1);
    return {
      context: state.context,
      outputs: [humanArtifact],
      staleStage: null,
      ...(run === undefined
        ? {}
        : {
            admission: {
              stage,
              runId: run.id,
              contextHash: run.contextHash,
              outputArtifactRefIds: [humanArtifact.id],
              evidence: [],
              feedback: [],
            },
          }),
    };
  }
  const runs = listRuns(runtime, workItem.id);
  const latestRun = currentStageConformanceRun(
    workItem,
    stage,
    runs,
    runs.flatMap((run) => listRunEvents(runtime, run.id)),
  );
  const latestEvents = latestRun === null ? [] : listRunEvents(runtime, latestRun.id);
  const completion = latestRun === null ? null : admittedStageCompletion(workItem.id, latestRun, latestEvents);
  const conformanceEvent =
    latestRun === null
      ? null
      : (latestEvents.findLast((event) => event.event.tag === "CONFORMANCE_PASSED" && event.event.stage === stage) ??
        null);
  const admission =
    completion !== null && conformanceEvent?.event.tag === "CONFORMANCE_PASSED"
      ? {
          stage,
          runId: conformanceEvent.runId,
          contextHash: conformanceEvent.event.contextHash,
          outputArtifactRefIds: conformanceEvent.event.outputArtifactRefIds,
          evidence: conformanceEvent.event.evidence,
          feedback: null,
        }
      : undefined;
  // A bare CONFORMANCE_PASSED event is not admitted lifecycle authority.
  const outputs = completion === null ? [] : completion.artifactRefIds.map((id) => getArtifact(runtime, id));

  const outputBytesCurrent = outputs.every(
    (artifact) =>
      artifact.workItemId === workItem.id &&
      artifact.role === artifactRoleForStage(stage) &&
      (repairBytes?.has(artifact.id) || currentArtifactBytesMatch(workItem, artifact)),
  );
  const exactOutput =
    latestRun?.status === "COMPLETED" && outputs.length === 1 && outputBytesCurrent ? (outputs[0] ?? null) : null;

  let state: StageContextResolution;
  try {
    state = await resolveStageContextStateWithMemo(
      runtime,
      workItem,
      stage,
      materializeArtifacts,
      memo,
      catalog,
      exactOutput,
      false,
      repairBytes,
      committedReads,
    );
  } catch (error) {
    if (exactOutput === null || !(error instanceof Error && "rejectedDeclaration" in error)) throw error;
    // Invalid declarations cannot seed a downstream stage. Re-resolve only
    // the governing context without the rejected output and return its owner.
    const withoutOutput = await resolveStageContextStateWithMemo(
      runtime,
      workItem,
      stage,
      materializeArtifacts,
      memo,
      catalog,
      null,
      false,
      repairBytes,
      committedReads,
    );
    return {
      context: withoutOutput.context,
      outputs: [],
      staleStage: withoutOutput.staleStage ?? stage,
      admission: undefined,
    };
  }
  if (state.staleStage !== null) {
    return { ...state, outputs: [], admission: undefined };
  }
  if (
    completion === null ||
    latestRun === null ||
    latestRun.contextHash !== state.context.contextHash ||
    (stage === "R1" &&
      completion.completion.stage === "R1" &&
      !allowedR1CompletionsForSchema(workItem.schemaId).includes(completion.completion.outcome)) ||
    !outputBytesCurrent ||
    exactOutput === null
  ) {
    return { context: state.context, outputs: [], staleStage: stage, admission: undefined };
  }
  return { context: state.context, outputs, staleStage: null, admission };
};

export const resolveStageConformanceState = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  materializeArtifacts = true,
): Promise<StageConformanceResolution> => {
  const catalog = await readCurrentOrderAuthorityCatalog();
  return resolveStageConformanceStateWithMemo(runtime, workItem, stage, materializeArtifacts, new Map(), catalog);
};

export const resolveStageContext = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
): Promise<ResolvedContext> => {
  const state = await resolveStageContextState(runtime, workItem, stage);
  if (state.staleStage !== null) {
    throw new TypeError(`current upstream conformance is missing or stale: ${state.staleStage}`);
  }
  return state.context;
};
