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
  type ExternalArtifactRef,
  type ArtifactRefId,
  ExternalArtifactRefSchema,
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
  type LifecycleArtifactRef,
  type Registration,
  type ReadinessGap,
} from "../core/contracts.ts";

import { decodeLifecycleContent, type SourceContent } from "../core/lifecycle-content.ts";
import {
  artifactRoleForStage,
  authorityLayerForManifestLayer,
  changedApprovalMaterial,
  deduplicateArtifactsPreservingOrder,
  type PreSignoffStage,
  priorStagesForStage,
  projectAuthorityForSources,
  type ResolvedProjectAuthority,
  resolveProjectAuthority,
  admitRequirements,
  resolveSourceAwareAuthorityRefs,
  sortedMaterialProjection,
} from "../core/governance.ts";
import {
  admittedStageCompletion,
  currentStageConformanceRun,
  latestStageAuthorityDecision,
  publishedStageOutput,
  readinessRepairReceiptArtifact,
  repairReceiptHistory,
} from "../core/stage-admission";
import { allowedR1CompletionsForSchema } from "../core/work-item-source.ts";
import {
  readLifecycleBytes,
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
  loadArtifactDependencyEdgesForOwners,
  loadApproval,
  loadArtifact,
  loadArtifactsForWorkItem,
  loadCurrentApprovalForWorkItem,
  loadWorkItemDecisions,
  loadWorkItem,
  storeArtifact,
} from "../shell/sqlite.ts";

import { getRun, getRunEvent, listRunEvents, listRuns } from "./run.ts";
import { evidenceRefAtPath, readEvidenceRef } from "./run-evidence.ts";
import { acceptedStageConformanceArtifactRefId, stageContinuationChain } from "./run-history";
import { type CoordinatorRuntime, requireRepositorySourceAvailable } from "./runtime.ts";
import { readLifecycleRevision, selectedLifecycleRevision } from "../shell/lifecycle-revisions.ts";
import { readStageConformanceFeedback } from "./stage-feedback";
import { revalidateWorkItemSource } from "./work-item-source.ts";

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
  authorityLayer: ExternalArtifactRef["authorityLayer"],
  committedReads?: Map<string, Uint8Array | null>,
  baseline?: GitCommit,
  override?: Uint8Array,
): Promise<ExternalArtifactRef> => {
  const bytes = override ?? readWorkingTreeFile(workItem.repositoryRoot, path);
  const digest = sha256(bytes);
  const head = baseline ?? (await resolveHeadCommit(workItem.repositoryRoot));
  const committed = await readCommittedFileIfPresent(workItem.repositoryRoot, head, path, committedReads);
  const gitCommit: GitCommit | null = committed !== null && byteEqual(bytes, committed) ? head : null;
  return ExternalArtifactRefSchema.parse({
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
  authorityLayer: ExternalArtifactRef["authorityLayer"],
  materialize = true,
  committedReads?: Map<string, Uint8Array | null>,
  baseline?: GitCommit,
): Promise<ArtifactRef> => {
  const inspected = await inspectCurrentFileArtifact(workItem, path, role, authorityLayer, committedReads, baseline);
  const { id: _, ...snapshot } = inspected;
  const existing = findArtifactSnapshot(runtime.database, snapshot);
  if (existing !== null) return existing;
  if (materialize) storeArtifact(runtime.database, inspected);
  return inspected;
};

export const selectedProjectRequirements = (artifacts: readonly ArtifactRef[]) => {
  const selected = new Map<ExternalArtifactRef["repositoryPath"], ArtifactRef>();
  for (const artifact of artifacts) {
    if (!("repositoryPath" in artifact) || artifact.orderSource || artifact.authorityLayer !== "P3") continue;
    const prior = selected.get(artifact.repositoryPath);
    if (prior && prior.sha256 !== artifact.sha256) throw new TypeError("conflicting selected P3 source identities");
    selected.set(artifact.repositoryPath, artifact);
  }
  return selected;
};

export type ResolvedContext = Readonly<{
  source: Readonly<{ artifactRef: LifecycleArtifactRef; content: SourceContent }>;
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
  source: ResolvedContext["source"],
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
      .filter(
        (artifact): artifact is ExternalArtifactRef =>
          "repositoryPath" in artifact && artifact.orderSource === undefined && artifact.authorityLayer === "P1",
      )
      .map((artifact) => artifact.repositoryPath),
    contextHash: sha256Text(
      canonicalJson({
        stage,
        workItemId: workItem.id,
        sourceRevisionId: workItem.sourceRevisionId,
        resolvedAuthority: authority,
        materialArtifacts: sortedMaterialProjection(resolved),
        ...(upstreamConformance.length === 0 ? {} : { upstreamConformance }),
      }),
    ),
    upstreamConformance: upstreamConformance.length === 0 ? undefined : upstreamConformance,
  };
};

export const p3Material = (bytes: Uint8Array) => ({
  content: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
  sha256: sha256(bytes),
});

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
      new Map(sources.p3.map((path) => [path, p3Material(readWorkingTreeFile(workItem.repositoryRoot, path))])),
    ),
  ];
};

// One typed daemon integration of the existing pure R2 grammar and selected
// P3 authority.
export const requireCurrentR2Material = (
  schemaId: WorkItem["schemaId"],
  material: string | Uint8Array,
  authority: ResolvedProjectAuthority,
  additions: Registration["additions"] = [],
  gaps?: ReadinessGap[],
): readonly AuthorityRef[] => {
  try {
    const raw = typeof material === "string" ? material : new TextDecoder("utf-8", { fatal: true }).decode(material);
    const result = admitRequirements(authority, decodeLifecycleContent("R2", schemaId, raw).body, additions, !!gaps);
    gaps?.push(...result.gaps);
    return result.owners;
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
  if (artifact.workItemId !== workItem.id || "repositoryPath" in artifact)
    throw new TypeError("authority declarations require the exact canonical WorkItem output");
  if (sha256(bytes) !== artifact.sha256) throw new TypeError("authority declaration output bytes are stale");
  try {
    const projectOnly = role === "R2" && qualifyR2 ? requireCurrentR2Material(workItem.schemaId, bytes, authority) : [];
    const content = decodeLifecycleContent(
      role,
      workItem.schemaId,
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
    const mandatory = mandatoryOrderRuntimeRefs(role);
    const explicit = content.authorityRefs.filter((ref) => !mandatory.includes(ref));
    const tasks = "taskBlock" in content.body && includeAllPlanTasks ? content.body.taskBlock.tasks : [];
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
  runtime: CoordinatorRuntime,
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
      authorityLayer: NonNullable<ExternalArtifactRef["authorityLayer"]>;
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
      "repositoryPath" in producingOutput)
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
        repairBytes?.get(artifact.id) ?? readLifecycleBytes(runtime.database, artifact),
      ),
    ),
    ...(producingOutput !== null
      ? [
          stageArtifactAuthorityRefs(
            workItem,
            manifest,
            authority,
            producingOutput,
            repairBytes?.get(producingOutput.id) ?? readLifecycleBytes(runtime.database, producingOutput),
            true,
            qualifyProducingR2,
          ),
        ]
      : []),
  ];
  const mandatory = [
    ...mandatoryOrderRuntimeRefs(stage),
    ...authority.inheritedDefaultRuleIds,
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
    for (const layer of authority.layers)
      if (layer.layer === "p3") for (const path of layer.sources) applicablePaths.add(path);
  }
  // A declared project P1 instruction is mandatory provider material. An
  // undeclared instruction remains inadmissible; never infer P1 from filename.
  for (const layer of authority.layers) {
    if (layer.layer === "p1")
      for (const path of layer.sources) {
        if (repositoryPathNamesAgentInstruction(path)) applicablePaths.add(path);
      }
  }
  const resolved: Array<
    Readonly<{
      path: RepositoryPath;
      authorityLayer: NonNullable<ExternalArtifactRef["authorityLayer"]>;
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

export const currentArtifactBytesMatch = (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  artifact: ArtifactRef,
): boolean => {
  if (artifact.workItemId !== workItem.id) return false;
  if (!("repositoryPath" in artifact)) {
    const selected = selectedLifecycleRevision(runtime.database, workItem.id, artifact.role);
    return selected !== null && canonicalJson(selected.ref) === canonicalJson(artifact);
  }
  const bytes = readWorkingTreeFileIfPresent(workItem.repositoryRoot, artifact.repositoryPath);
  return bytes !== null && sha256(bytes) === artifact.sha256;
};

const lifecycleRoleOrder = ["R1", "R2", "DESIGN", "PLAN", "R3"] as const;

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
  if (receipt.sourceRevisionId === workItem.sourceRevisionId && !selected)
    throw new Error("repair receipt does not identify its persisted output");
  if (!selected || (!repairBytes?.has(selected.id) && !currentArtifactBytesMatch(runtime, workItem, selected)))
    throw staleAuthorityFailure(owner, "repair receipt no longer matches its source or output");
  return repairReceiptProof(runtime, receipt, selected);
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

      if (artifact.role !== "R3") continue;
      const proposal = events.find((candidate) => candidate.id === disposition.proposalEventId);
      if (
        proposal?.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
        proposal.runId !== member.id ||
        proposal.sequence >= event.sequence ||
        proposal.event.role !== "R3" ||
        proposal.event.target.kind !== "LIFECYCLE" ||
        proposal.event.target.candidateRevisionId !== artifact.id
      ) {
        throw new TypeError("R3 adoption does not identify its exact proposed output");
      }
      return currentArtifactBytesMatch(runtime, workItem, artifact) ? artifact : null;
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
    if (entitled.workItemId !== workItem.id || entitled.role !== stage || "repositoryPath" in entitled)
      throw new TypeError("accepted conformance output has foreign or partial identity");
    return currentArtifactBytesMatch(runtime, workItem, entitled) ? [entitled] : [];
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
  const current = selectedLifecycleRevision(runtime.database, workItem.id, stage);
  return current ? [current.ref] : [];
};

// An R2 registration seals the same R1 bytes against the prospective
// manifest. Its accepted dependency, not the old R1 receipt alone, proves
// the new immutable reference. No other input may change.
export const registeredResearch = (
  runtime: CoordinatorRuntime,
  prior: ArtifactRef,
  requirements: ArtifactRef,
  registration: Registration,
) => {
  const dependencies = (id: ArtifactRefId) =>
    readLifecycleRevision(runtime.database, id).dependencies.map((dependency) => getArtifact(runtime, dependency));
  const next = dependencies(requirements.id).find((ref) => ref.role === "R1");
  if (
    prior.role !== "R1" ||
    requirements.role !== "R2" ||
    requirements.workItemId !== prior.workItemId ||
    !next ||
    "repositoryPath" in next ||
    next.workItemId !== prior.workItemId ||
    next.sha256 !== prior.sha256 ||
    readLifecycleRevision(runtime.database, next.id).baseArtifactRefId !== prior.id
  )
    throw new TypeError("Registration does not bind the accepted research");
  const before = dependencies(prior.id);
  const changes = changedApprovalMaterial(before, dependencies(next.id));
  if (
    changes.length !== 1 ||
    changes[0].role !== "PROJECT_MANIFEST" ||
    before.find((ref) => ref.role === "PROJECT_MANIFEST")?.sha256 !== registration.baseSha256 ||
    changes[0].sha256 !== registration.postimageSha256
  )
    throw new TypeError("Registration changed unrelated research inputs");
  return next;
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
  const decisions = loadWorkItemDecisions(runtime.database, workItem.id);
  const receipt = latestStageAuthorityDecision(workItem.id, stage, decisions);
  if (!receipt) return null;
  if (selection === "REVIEW_PRIOR_SOURCE") {
    if (workItem.stage !== "R3" || stage === "R3" || receipt.sourceRevisionId === workItem.sourceRevisionId)
      return null;
  } else {
    if (receipt.event.tag === "READINESS_REPAIR_RECORDED")
      return repairCompletionForOwner(runtime, workItem, stage, bases)?.artifact ?? null;
    if (receipt.sourceRevisionId !== workItem.sourceRevisionId) return null;
  }
  if (receipt.event.tag !== "STAGE_DECISION_RECORDED" || receipt.event.decision.tag !== "ACCEPT") return null;
  const target = receipt.event.decision.target;
  const events =
    target.tag === "PROPOSAL" ? listRunEvents(runtime, getRunEvent(runtime, target.proposalEventId).runId) : [];
  const artifacts = listArtifacts(runtime, workItem.id);
  const output = publishedStageOutput(workItem.id, stage, receipt, events, artifacts);
  if (!output) return null;
  if (currentArtifactBytesMatch(runtime, workItem, output)) return output;
  if (stage !== "R1") return null;
  // A later Return to R2 reopens requirements, not the accepted R1.
  // Follow settled registration receipts from this R1 decision only.
  let research = output;
  for (const accepted of decisions.slice(decisions.indexOf(receipt) + 1)) {
    if (
      accepted.sourceRevisionId !== receipt.sourceRevisionId ||
      accepted.event.tag !== "STAGE_DECISION_RECORDED" ||
      accepted.event.owningStage !== "R2"
    )
      continue;
    const { decision } = accepted.event;
    if (decision.tag !== "ACCEPT" || decision.target.tag !== "PROPOSAL") continue;
    const proposal = getRunEvent(runtime, decision.target.proposalEventId);
    if (proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED" || !proposal.event.registration) continue;
    const history = listRunEvents(runtime, proposal.runId);
    const requirements = publishedStageOutput(workItem.id, "R2", accepted, history, artifacts);
    if (requirements) research = registeredResearch(runtime, research, requirements, proposal.event.registration);
  }
  return currentArtifactBytesMatch(runtime, workItem, research) ? research : null;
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
): Promise<readonly ArtifactRef[]> => {
  if (stage === "R3") return [];
  const head = selectedLifecycleRevision(runtime.database, workItem.id, stage);
  return head ? [head.ref] : [];
};

export const currentLifecycleArtifacts = async (
  runtime: CoordinatorRuntime,
  workItemId: WorkItemId,
): Promise<readonly ArtifactRef[]> => {
  const workItem = getWorkItem(runtime, workItemId);
  requireRepositorySourceAvailable(runtime, workItem.repositoryRoot);
  return lifecycleRoleOrder.flatMap((role) => {
    const head = selectedLifecycleRevision(runtime.database, workItemId, role);
    return head ? [head.ref] : [];
  });
};

export const currentProducingStageArtifact = async (
  runtime: CoordinatorRuntime,
  workItem: WorkItem,
  stage: PreSignoffStage,
): Promise<ArtifactRef | null> => selectedLifecycleRevision(runtime.database, workItem.id, stage)?.ref ?? null;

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
        // An R2 registration is proposed against the accepted R1 context.
        // It cannot retroactively become a dependency of that revision.
        stage === "R2" && priorStage === "R1" && producingOutput && !reviewing ? undefined : files,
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
    runtime,
    workItem,
    stage,
    manifest,
    authority,
    catalog,
    priorOutputs,
    producingOutput === undefined ? await currentProducingStageArtifact(runtime, workItem, stage) : producingOutput,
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
    authorityLayer: ExternalArtifactRef["authorityLayer"],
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
    const artifact = await resolveCurrentArtifact(entry.path, "GOVERNANCE", entry.authorityLayer);
    if (
      entry.authorityLayer === "P3" &&
      authority.p3Declarations.find(({ source }) => source === entry.path)?.sha256 !== artifact.sha256
    )
      throw new TypeError("Selected P3 source changed during resolution: " + entry.path);
    artifacts.push(artifact);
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
    const artifact = ExternalArtifactRefSchema.parse({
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
  artifacts.push(source.artifactRef, ...priorOutputs);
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
) => {
  const previous = new Map<string, Uint8Array>();
  const proposed = new Map<string, Uint8Array>();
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

  const memo = new Map<PreSignoffStage, StageConformanceResolution>();
  const bytes = new Map<ArtifactRefId, Uint8Array>();
  const contexts = new Map<ArtifactRefId, ResolvedContext>();
  for (const owner of ["R1", "R2", "DESIGN", "PLAN"] as const) {
    const prior = original.context.artifacts.find((a) => a.role === owner && !("repositoryPath" in a));
    if (!prior) throw new TypeError("missing upstream document " + owner);
    const index = edits.findIndex((edit) => edit.owner === owner);
    const edit = edits[index];
    const output = edit ? outputs[index] : prior;
    if (edit) {
      if (
        edit.baseArtifactRefId !== prior.id ||
        edit.postimageArtifactRefId !== output.id ||
        output.workItemId !== item.id ||
        output.role !== owner ||
        (output.sha256 === prior.sha256) !== !!edit.revalidate
      )
        throw new TypeError("reviewed base changed");
      bytes.set(output.id, readLifecycleBytes(runtime.database, output));
    } else if (!currentArtifactBytesMatch(runtime, item, prior)) throw new TypeError("unchanged dependent drifted");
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
      if (changed !== !!edit?.revalidate) {
        throw new TypeError("dependent revalidation mismatch for " + owner);
      }
    }
    const sealed = loadArtifactDependencyEdgesForOwners(runtime.database, [output.id]).map(([, id]) =>
      getArtifact(runtime, id),
    );
    if (changedApprovalMaterial(sealed, state.context.artifacts).length)
      throw new TypeError("Prospective correction dependencies changed for " + owner);
    contexts.set(output.id, state.context);
    memo.set(owner, { context: state.context, outputs: [output], staleStage: null });
  }
  return { contexts, plan: memo.get("PLAN")!.outputs[0] };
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
  registration?: Registration,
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
      undefined,
      false,
      registration && new Map([["pontivus-order.toml", new TextEncoder().encode(registration.content)]]),
    );
  const prepared = await resolve(retainSources);
  if (prepared.staleStage !== null) throw staleAuthorityFailure(prepared.staleStage, "output dependency is stale");
  const current = await resolve(false);
  const selected = (context: ResolvedContext) => context.artifacts.filter((ref) => !("repositoryPath" in ref));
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
  registration?: Registration,
): ArtifactRefId[] => {
  if (item.id !== output.workItemId) throw new TypeError("Foreign output");
  return context.artifacts.map((ref) => {
    if (!("repositoryPath" in ref)) {
      if (!currentArtifactBytesMatch(runtime, item, ref)) throw new TypeError("Stale lifecycle input");
      return ref.id;
    }
    if (ref.orderSource !== undefined) readRetainedOrderAuthority(runtime.stateRoot, ref);
    else if (registration && ref.role === "PROJECT_MANIFEST") {
      if (
        ref.sha256 !== registration.postimageSha256 ||
        sha256(readWorkingTreeFile(item.repositoryRoot, ref.repositoryPath)) !== registration.baseSha256
      )
        throw new TypeError("Manifest changed before registration");
    } else if (sha256(readWorkingTreeFile(item.repositoryRoot, ref.repositoryPath)) !== ref.sha256)
      throw new TypeError("output dependency bytes changed before settlement");
    const { id: _, ...snapshot } = ref;
    const existing = findArtifactSnapshot(runtime.database, snapshot);
    if (existing === null) storeArtifact(runtime.database, ref);
    return existing?.id ?? ref.id;
  });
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
    proposal.event.target.kind !== "LIFECYCLE" ||
    sha256Text(canonicalJson(proposal.event)) !== event.revisionSha256 ||
    proof.target.postimageArtifactRefId !== artifact.id ||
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
      for (const ref of stored)
        if ("repositoryPath" in ref && ref.orderSource) readRetainedOrderAuthority(runtime.stateRoot, ref);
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
    const sealed = loadArtifactDependencyEdgesForOwners(runtime.database, [humanArtifact.id]).map(([, dependency]) =>
      getArtifact(runtime, dependency),
    );
    const changedMaterial = changedApprovalMaterial(sealed, state.context.artifacts);
    if (changedMaterial.length) return { context: state.context, outputs: [], staleStage: stage, changedMaterial };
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
      (repairBytes?.has(artifact.id) || currentArtifactBytesMatch(runtime, workItem, artifact)),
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
