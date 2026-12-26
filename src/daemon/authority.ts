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
  type EvidenceRef,
  type GitCommit,
  type OrderAuthorityCatalog,
  type ProjectManifest,
  type RepositoryPath,
  type RepositoryPattern,
  type Run,
  type RunEvent,
  type RunEventId,
  repositoryPathNamesAgentInstruction,
  type Sha256,
  type UpstreamReturnStage,
  UpstreamReturnStageSchema,
  type WorkItem,
  type WorkItemId,
  type WorkItemSourceSnapshot,
} from "../core/contracts.ts";

import { parseSignedPlan, parseSignedTaskBlockFromPlan } from "../core/execution.ts";
import {
  artifactRoleForStage,
  authorityLayerForManifestLayer,
  deduplicateArtifacts,
  deduplicateArtifactsPreservingOrder,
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
  admittedRepairCompletion,
  admittedStageCompletion,
  currentLifecycleOutput,
  currentStageConformanceRun,
  humanAcceptedStageCompletion,
  latestStageAuthorityDecision,
  readinessRepairReceiptArtifact,
  repairedStageContextHash,
} from "../core/stage-admission";
import {
  allowedR1CompletionsForSchema,
  authorityDispositionOwnerRefs,
  stageDocumentAuthorityRefs,
  stageTemplateForSchema,
  validateCurrentR2MaterialStructure,
  workItemDocumentPath,
} from "../core/work-item-source.ts";
import { retainOrderAuthority, verifyOrderAuthorityBytes } from "../shell/authority-bytes.ts";
import { readCurrentOrderAuthorityCatalog, readCurrentOrderAuthoritySource } from "../shell/authority-catalog.ts";
import {
  expandRepositoryPatterns,
  loadValidatedProjectManifest,
  readProjectManifestSnapshot,
  resolveAuthoritySources,
  resolveConcernAuthoritySources,
} from "../shell/project.ts";
import { readCommittedFile, readWorkingTreeFile, resolveHeadCommit } from "../shell/repository.ts";
import { byteEqual, newArtifactRefId, sha256, sha256Text } from "../shell/runtime.ts";
import {
  findArtifactSnapshot,
  loadApproval,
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

export const listArtifacts = (runtime: CoordinatorRuntime, workItemId: WorkItemId): readonly ArtifactRef[] =>
  loadArtifactsForWorkItem(runtime.database, workItemId);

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
  materialize = true,
): Promise<ArtifactRef> => {
  const inspected = await inspectCurrentFileArtifact(workItem, path, role, authorityLayer);
  const existing = findArtifactSnapshot(runtime.database, {
    workItemId: inspected.workItemId,
    repositoryPath: inspected.repositoryPath,
    role: inspected.role,
    authorityLayer: inspected.authorityLayer,
    sha256: inspected.sha256,
    gitCommit: inspected.gitCommit,
  });
  if (existing !== null) return existing;
  if (materialize) storeArtifact(runtime.database, inspected);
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
): Promise<readonly [ProjectManifest, ResolvedProjectAuthority]> => {
  const manifest = await loadValidatedProjectManifest(workItem.repositoryRoot);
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

const bodyContainsAuthorityRef = (body: string, authorityRef: AuthorityRef): boolean =>
  body.split(/[^A-Za-z0-9_-]+/).some((token) => token === authorityRef);

const stageTemplateAuthorityRefs = (workItem: WorkItem, stage: PreSignoffStage): readonly AuthorityRef[] => {
  const template = stageTemplateForSchema(workItem.schemaId, stage);
  return template === null ? [] : stageDocumentAuthorityRefs(workItem.schemaId, stage, template);
};

// One typed daemon integration of the existing pure R2 grammar and selected
// P3 authority. Never use the published v2 GW-prefix validator as a live veto.
export const requireCurrentR2Material = (
  schemaId: WorkItem["schemaId"],
  material: string | Uint8Array,
  authority: ResolvedProjectAuthority,
): readonly AuthorityRef[] => {
  if (schemaId !== "change-v2" && schemaId !== "defect-v2") return [];
  try {
    const markdown =
      typeof material === "string" ? material : new TextDecoder("utf-8", { fatal: true }).decode(material);
    validateCurrentR2MaterialStructure(schemaId, markdown);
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
    (workItem.schemaId.endsWith("-v2") &&
      artifact.repositoryPath !== workItemDocumentPath(manifest.workItems.root, workItem.id, role))
  )
    throw new TypeError("authority declarations require the exact canonical WorkItem output");
  if (sha256(bytes) !== artifact.sha256) throw new TypeError("authority declaration output bytes are stale");
  const projectOnly = role === "R2" && qualifyR2 ? requireCurrentR2Material(workItem.schemaId, bytes, authority) : [];
  const markdown = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const mandatory = stageTemplateAuthorityRefs(workItem, role);
  // V4 execution resolves signed task references per task. The legacy prose
  // declaration scan must not treat references inside the task block as common.
  const legacyProse =
    role === "PLAN" && !includeAllPlanTasks && !workItem.schemaId.endsWith("-v2")
      ? parseSignedPlan(bytes).prose
      : markdown;
  const explicit = workItem.schemaId.endsWith("-v2")
    ? stageDocumentAuthorityRefs(workItem.schemaId, role, markdown).filter((ref) => !mandatory.includes(ref))
    : authority.authorityRefs
        .map(([ref]) => ref)
        .filter((ref) => !mandatory.includes(ref) && bodyContainsAuthorityRef(legacyProse, ref));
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
  const currentV2 = workItem.schemaId.endsWith("-v2");
  if (
    currentV2 &&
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
        readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath),
      ),
    ),
    ...(currentV2 && producingOutput !== null
      ? [
          stageArtifactAuthorityRefs(
            workItem,
            manifest,
            authority,
            producingOutput,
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
  const explicit = [
    ...(currentV2 ? (manifest.stageAuthorityRefs[stage] ?? []) : []),
    ...declarations.flatMap((value) => value.explicit),
  ];
  const projectOnly = [
    ...authority.overrides.map((rule) => rule.authorityRef),
    ...authority.extensions.map((rule) => rule.authorityRef),
    ...declarations.flatMap((value) => value.projectOnly),
  ];
  const replaced = new Set<AuthorityRef>(authority.overrides.map((rule) => rule.defaultRuleId));
  const refs = resolveSourceAwareAuthorityRefs(
    authority,
    catalog.entries.map((entry) => entry.orderSource.ref).filter((ref) => !replaced.has(ref)),
    currentV2 ? manifest.refDependencies : {},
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
  // A declared project P1 instruction is mandatory provider material. An
  // undeclared instruction remains inadmissible; never infer P1 from filename.
  for (const layer of authority.layers) {
    if (layer.layer === "p1")
      for (const path of layer.sources) {
        if (repositoryPathNamesAgentInstruction(path)) applicablePaths.add(path);
      }
  }
  if (currentV2 && applicablePaths.has(workItemDocumentPath(manifest.workItems.root, workItem.id, stage))) {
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
  context: ResolvedContext;
  staleStage: PreSignoffStage | null;
}>;

export type StageConformanceResolution = Readonly<{
  context: ResolvedContext;
  outputs: readonly ArtifactRef[];
  staleStage: PreSignoffStage | null;
  admission?: StageUpstreamConformance;
}>;

export const currentArtifactBytesMatch = (workItem: WorkItem, artifact: ArtifactRef): boolean => {
  try {
    return sha256(readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath)) === artifact.sha256;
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
    const currentSha256 = sha256(readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath));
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

/** §11.2 repair completion lives on the R3 Run with stage=owner, not on an
 * owning-stage Run. This is the cross-Run consumer of the same pure predicate
 * used by admittedStageCompletion; no owning-stage Run is fabricated. */
const repairCompletionForOwner = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  owner: PreSignoffStage,
): {
  completion: ReturnType<typeof admittedRepairCompletion>;
  runId: Run["id"];
  contextHash: Sha256;
  evidence: readonly EvidenceRef[];
} | null => {
  if (owner === "R3") return null;
  const decisions = loadWorkItemDecisions(runtime.database, workItem.id);
  const artifacts = listArtifacts(runtime, workItem.id);
  for (const run of listRuns(runtime, workItem.id).filter((member) => member.stage === "R3")) {
    const events = listRunEvents(runtime, run.id);
    const conformance = events.findLast(
      (event) =>
        event.event.tag === "CONFORMANCE_PASSED" &&
        event.event.repairReceiptEventId != null &&
        event.event.stage === owner,
    );
    if (conformance?.event.tag !== "CONFORMANCE_PASSED") continue;
    const completion = admittedRepairCompletion(
      workItem.id,
      run,
      events,
      decisions,
      artifacts,
      conformance.event.contextHash,
    );
    if (completion !== null)
      return {
        completion,
        runId: run.id,
        contextHash: conformance.event.contextHash,
        evidence: conformance.event.evidence,
      };
  }
  return null;
};

const latestRunCandidateArtifacts = (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
  role: LifecycleRole,
  includePriorDrafts: boolean,
): readonly ArtifactRef[] => {
  const decisions = loadWorkItemDecisions(runtime.database, workItemId);
  const projectArtifacts = listArtifacts(runtime, workItemId);
  const repaired = repairCompletionForOwner(runtime, getWorkItem(runtime, workItemId), role);
  if (repaired?.completion != null) {
    const artifacts = artifactsForIds(runtime, workItemId, repaired.completion.artifactRefIds, role);
    if (artifacts.length > 0) return artifacts;
  }
  const runs = listRuns(runtime, workItemId)
    .filter((run) => run.role === "STAGE" && run.stage === role)
    .reverse();
  for (const [index, run] of runs.entries()) {
    const events = listRunEvents(runtime, run.id);
    const admitted = admittedStageCompletion(
      workItemId,
      run,
      events,
      decisions,
      projectArtifacts,
      repaired?.contextHash ?? repairedStageContextHash(events),
    );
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
  const candidates = latestRunCandidateArtifacts(runtime, workItem.id, stage, workItem.schemaId.endsWith("-v2"));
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

/** The human receipt selects the stage output; publication must have finished
 * before that output can enter a downstream context or signed package. */
export const humanAcceptedStageArtifact = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
): ArtifactRef | null => {
  const decisions = loadWorkItemDecisions(runtime.database, workItem.id);
  const receipt = latestStageAuthorityDecision(workItem.id, stage, decisions);
  if (receipt === undefined) return null;
  const artifacts = listArtifacts(runtime, workItem.id);
  if (receipt.event.tag === "READINESS_REPAIR_RECORDED") {
    const repaired = readinessRepairReceiptArtifact(workItem, stage, decisions, artifacts);
    return repaired !== null && currentArtifactBytesMatch(workItem, repaired) ? repaired : null;
  }
  if (receipt.event.decision.tag !== "ACCEPT") return null;
  const target = receipt.event.decision.target;
  const events =
    target.tag === "PROPOSAL" ? listRunEvents(runtime, getRunEvent(runtime, target.proposalEventId).runId) : [];
  const completion = humanAcceptedStageCompletion(workItem, stage, decisions, events, artifacts);
  const artifact = artifacts.find((member) => member.id === completion?.artifactRefIds[0]);
  return artifact !== undefined && currentArtifactBytesMatch(workItem, artifact) ? artifact : null;
};

export const currentStageDraftArtifacts = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  materializeArtifacts = true,
): Promise<readonly ArtifactRef[]> => {
  if (stage === "R3") return [];
  const candidates = latestRunCandidateArtifacts(runtime, workItem.id, stage, workItem.schemaId.endsWith("-v2"));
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
    try {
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
  const head = await resolveHeadCommit(workItem.repositoryRoot);
  for (const role of lifecycleRoleOrder) {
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
): Promise<StageContextResolution> => {
  const validated = await revalidateWorkItemSource(runtime, workItem.id);
  workItem = validated.workItem;
  const source = validated.source;
  const [manifest, authority] = await resolveCurrentStageAuthority(workItem, stage, catalog);
  const currentProjectManifestSha256 = readProjectManifestSnapshot(workItem.repositoryRoot).sha256;
  const resolveCurrentArtifact = (
    path: RepositoryPath,
    role: ArtifactRef["role"],
    authorityLayer: ArtifactRef["authorityLayer"],
  ): Promise<ArtifactRef> => currentFileArtifact(runtime, workItem, path, role, authorityLayer, materializeArtifacts);

  const priorOutputs: ArtifactRef[] = [];
  const upstreamConformance: StageUpstreamConformance[] = [];
  let staleStage: PreSignoffStage | null = null;
  for (const priorStage of priorStagesForStage(stage)) {
    const cached = memo.get(priorStage);
    const conformance =
      cached ??
      (await resolveStageConformanceStateWithMemo(runtime, workItem, priorStage, materializeArtifacts, memo, catalog));
    if (cached === undefined) memo.set(priorStage, conformance);
    if (conformance.staleStage !== null) {
      staleStage = conformance.staleStage;
      break;
    }
    priorOutputs.push(...conformance.outputs);
    if (stage === "R3" && conformance.admission !== undefined) {
      const run = getRun(runtime, conformance.admission.runId);
      const event = listRunEvents(runtime, run.id).findLast((value) => value.event.tag === "CONFORMANCE_PASSED");
      const feedback = event === undefined ? [] : readStageConformanceFeedback(runtime, run, event);
      if (workItem.schemaId.endsWith("-v2") && feedback === null) {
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
    workItem.schemaId.endsWith("-v2")
      ? producingOutput === undefined
        ? await currentProducingStageArtifact(runtime, workItem, manifest, stage)
        : producingOutput
      : null,
    producingOutput !== undefined && producingOutput !== null,
  );
  const materialAuthority = projectAuthorityForSources(
    authority,
    applicable.resolved.map((entry) => entry.path),
  );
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
    verifyOrderAuthorityBytes(artifact, bytes);
    if (materializeArtifacts) {
      retainOrderAuthority(runtime.stateRoot, runtime.config.repositoryRoots, artifact, bytes);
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
  );
};

const resolveStageConformanceStateWithMemo = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
  materializeArtifacts: boolean,
  memo: Map<PreSignoffStage, StageConformanceResolution>,
  catalog: OrderAuthorityCatalog,
): Promise<StageConformanceResolution> => {
  const humanArtifact = humanAcceptedStageArtifact(runtime, workItem, stage);
  if (humanArtifact !== null) {
    const state = await resolveStageContextStateWithMemo(
      runtime,
      workItem,
      stage,
      materializeArtifacts,
      memo,
      catalog,
      humanArtifact,
    );
    if (state.staleStage !== null) return { context: state.context, outputs: [], staleStage: state.staleStage };
    if (materializeArtifacts)
      withTransaction(runtime.database, () => {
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
  const repair = repairCompletionForOwner(runtime, workItem, stage);
  const decisions = loadWorkItemDecisions(runtime.database, workItem.id);
  const projectArtifacts = listArtifacts(runtime, workItem.id);
  const latestEvents = latestRun === null ? [] : listRunEvents(runtime, latestRun.id);
  const completion =
    repair?.completion ??
    (latestRun === null
      ? null
      : admittedStageCompletion(
          workItem.id,
          latestRun,
          latestEvents,
          decisions,
          projectArtifacts,
          repair?.contextHash ?? repairedStageContextHash(latestEvents),
        ));
  const conformanceEvent =
    latestRun === null
      ? null
      : (latestEvents.findLast((event) => event.event.tag === "CONFORMANCE_PASSED" && event.event.stage === stage) ??
        null);
  const admission =
    repair !== null
      ? {
          stage,
          runId: repair.runId,
          contextHash: repair.contextHash,
          outputArtifactRefIds: repair.completion?.artifactRefIds ?? [],
          evidence: repair.evidence,
          feedback: null,
        }
      : completion !== null && conformanceEvent?.event.tag === "CONFORMANCE_PASSED"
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
  const outputs = completion === null ? [] : completion.artifactRefIds.map((id) => getArtifact(runtime, id));
  const currentV2 = workItem.schemaId.endsWith("-v2");
  const outputBytesCurrent = outputs.every(
    (artifact) =>
      artifact.workItemId === workItem.id &&
      artifact.role === artifactRoleForStage(stage) &&
      currentArtifactBytesMatch(workItem, artifact),
  );
  const exactOutput =
    currentV2 && latestRun?.status === "COMPLETED" && outputs.length === 1 && outputBytesCurrent
      ? (outputs[0] ?? null)
      : null;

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
    );
  } catch (error) {
    if (exactOutput === null) throw error;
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
    );
    return {
      context: withoutOutput.context,
      outputs: [],
      staleStage: withoutOutput.staleStage ?? stage,
      admission: undefined,
    };
  }
  if (state.staleStage !== null) {
    return { context: state.context, outputs: [], staleStage: state.staleStage, admission: undefined };
  }
  if (
    completion === null ||
    latestRun === null ||
    latestRun.contextHash !== state.context.contextHash ||
    (stage === "R1" &&
      completion.completion.stage === "R1" &&
      !allowedR1CompletionsForSchema(workItem.schemaId).includes(completion.completion.outcome)) ||
    !outputBytesCurrent ||
    (currentV2 && exactOutput === null)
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
