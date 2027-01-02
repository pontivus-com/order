import {
  artifactSemanticIdentityKey,
  canonicalJson,
  compareArtifactSemanticIdentity,
  currentArtifactIdentity,
} from "./canonical.ts";
import {
  type ArtifactRef,
  type ArtifactRefId,
  type AuthorityRef,
  type ExternalArtifactRef,
  type ProviderProposal,
  type ConcernId,
  type DefaultRuleId,
  defaultRuleIds,
  GateIdSchema,
  type GateId,
  type GovernanceRule,
  type ProjectManifest,
  type ReadinessGap,
  type Registration,
  type RepositoryPath,
  type Run,
  type RunEventPayload,
  type Sha256,
  type WorkItem,
  type WorkItemDecision,
  type WorkItemId,
  type WorkStage,
} from "./contracts.ts";
import { stageOrder } from "./lifecycle.ts";
import { pinnedMarkdownBlocks } from "./markdown-blocks.ts";
import { decodeLifecycleContent, type R2Body } from "./lifecycle-content.ts";

export type PreSignoffStage = Extract<WorkStage, "R1" | "R2" | "DESIGN" | "PLAN" | "R3">;

export const projectAuthorityLayers = ["p1", "p2", "p3", "p4", "p5", "p6"] as const;
export type ManifestAuthorityLayer = (typeof projectAuthorityLayers)[number];

export const authorityLayersByStage: Readonly<Record<PreSignoffStage, readonly ManifestAuthorityLayer[]>> = {
  R1: ["p1", "p2"],
  R2: ["p1", "p2", "p3"],
  DESIGN: ["p1", "p2", "p3", "p4", "p5", "p6"],
  PLAN: ["p1", "p2", "p3", "p4", "p5", "p6"],
  R3: ["p1", "p2", "p3", "p4", "p5", "p6"],
};

export const artifactRoleByStage: Readonly<Record<PreSignoffStage, ArtifactRef["role"]>> = {
  R1: "R1",
  R2: "R2",
  DESIGN: "DESIGN",
  PLAN: "PLAN",
  R3: "R3",
};

export const artifactRoleRank: Readonly<Record<ArtifactRef["role"], number>> = {
  SOURCE: 0,
  R1: 1,
  R2: 2,
  DESIGN: 3,
  PLAN: 4,
  R3: 5,
  GOVERNANCE: 0,
  PROJECT_MANIFEST: 0,
  VERIFICATION_MATERIAL: 0,
};

export const outputRankByStage: Readonly<Record<PreSignoffStage, number>> = {
  R1: 0,
  R2: 1,
  DESIGN: 2,
  PLAN: 3,
  R3: 4,
};

export const authorityLayerByManifestLayer: Readonly<
  Record<ManifestAuthorityLayer, NonNullable<ExternalArtifactRef["authorityLayer"]>>
> = {
  p1: "P1",
  p2: "P2",
  p3: "P3",
  p4: "P4",
  p5: "P5",
  p6: "P6",
};

export const isPreSignoffStage = (stage: WorkStage): stage is PreSignoffStage =>
  stage === "R1" || stage === "R2" || stage === "DESIGN" || stage === "PLAN" || stage === "R3";

export const authorityLayersForStage = (stage: PreSignoffStage): readonly ManifestAuthorityLayer[] =>
  authorityLayersByStage[stage];

export const authorityLayerForManifestLayer = (
  layer: ManifestAuthorityLayer,
): NonNullable<ExternalArtifactRef["authorityLayer"]> => authorityLayerByManifestLayer[layer];

export type ExpandedAuthoritySources = Readonly<Record<ManifestAuthorityLayer, readonly RepositoryPath[]>>;

export type ResolvedAuthorityLayer = Readonly<{
  layer: ManifestAuthorityLayer;
  sources: readonly RepositoryPath[];
  precedence: readonly RepositoryPath[];
}>;

export type ResolvedProjectAuthority = Readonly<{
  layers: readonly ResolvedAuthorityLayer[];
  inheritedDefaultRuleIds: readonly DefaultRuleId[];
  overrides: readonly GovernanceRule[];
  extensions: readonly GovernanceRule[];
  fitnessGateIdsByDefaultRuleId: readonly (readonly [DefaultRuleId, readonly GateId[]])[];
  fitnessGateIds: readonly GateId[];
  authorityRefs: readonly (readonly [AuthorityRef, RepositoryPath])[];
  p3Declarations: readonly Readonly<{ source: RepositoryPath; sha256: Sha256; keys: readonly AuthorityRef[] }>[];
}>;

const compareGovernanceRules = (left: GovernanceRule, right: GovernanceRule): number =>
  left.defaultRuleId.localeCompare(right.defaultRuleId) ||
  left.authorityRef.localeCompare(right.authorityRef) ||
  left.source.localeCompare(right.source);

const requireResolvedGovernanceRule = (
  manifest: ProjectManifest,
  p1Sources: ReadonlySet<RepositoryPath>,
  rule: GovernanceRule,
): void => {
  if (!p1Sources.has(rule.source)) {
    throw new TypeError(`governance source is not selected by resolved authority.p1: ${rule.source}`);
  }
  if (manifest.refs[rule.authorityRef] !== rule.source) {
    throw new TypeError(`governance authorityRef ${rule.authorityRef} does not resolve to ${rule.source}`);
  }
  for (const gateId of rule.gates) {
    if (manifest.verification[gateId] === undefined) {
      throw new TypeError(`unresolved governance GateId: ${gateId}`);
    }
  }
};

// Ref closure selects exact identities only; layer/precedence order remains owned by the resolver.
export const resolveAuthorityRefClosure = (
  authority: Pick<ResolvedProjectAuthority, "authorityRefs">,
  dependencies: ProjectManifest["refDependencies"],
  seeds: readonly AuthorityRef[],
  admittedOrderRefs: readonly AuthorityRef[] = [],
): readonly AuthorityRef[] => {
  const reachable = new Set([...authority.authorityRefs.map(([ref]) => ref), ...admittedOrderRefs]);
  const visited = new Set<AuthorityRef>();
  const pending = [...seeds];
  while (pending.length > 0) {
    const ref = pending.pop();
    if (ref === undefined || visited.has(ref)) continue;
    if (!reachable.has(ref)) throw new TypeError(`unresolved AuthorityRef: ${ref}`);
    visited.add(ref);
    if (Object.hasOwn(dependencies, ref)) {
      for (const dependency of dependencies[ref] ?? []) pending.push(dependency);
    }
  }
  return [...visited].sort();
};

// Explicit references use an exact project binding when declared. Only its
// absence permits an admitted Order binding. Mandatory Order selection is
// deliberately separate; the same spelling may independently select both.
export const explicitAuthorityOrigin = (
  ref: AuthorityRef,
  projectPath: RepositoryPath | undefined,
  admittedOrderRefs: readonly AuthorityRef[],
): "PROJECT" | "ORDER" => {
  if (projectPath !== undefined) return "PROJECT";
  if (admittedOrderRefs.includes(ref)) return "ORDER";
  throw new TypeError(`unresolved explicit AuthorityRef: ${ref}`);
};

// Signed selection consumes only the signed manifest and original member
// set. The caller supplies the exact project layers admitted by that
// manifest's repository-pattern law; no current source lookup is permitted.
export const selectSignedAuthorityMember = (
  ref: AuthorityRef,
  projectPath: RepositoryPath | undefined,
  projectLayers: readonly NonNullable<ExternalArtifactRef["authorityLayer"]>[],
  signed: readonly ArtifactRef[],
): ArtifactRef => {
  const governance = signed.filter(
    (member): member is ExternalArtifactRef => member.role === "GOVERNANCE" && member.authorityLayer !== null,
  );
  const orderRefs = governance.flatMap((member) => (member.orderSource === undefined ? [] : [member.orderSource.ref]));
  const origin = explicitAuthorityOrigin(ref, projectPath, orderRefs);
  const matches = governance.filter((member) =>
    origin === "PROJECT"
      ? member.orderSource === undefined &&
        member.repositoryPath === projectPath &&
        member.authorityLayer !== null &&
        projectLayers.includes(member.authorityLayer)
      : member.orderSource?.ref === ref,
  );
  if (matches.length !== 1)
    throw new TypeError(`signed reference does not resolve to an exact authority ArtifactRef: ${ref}`);
  return matches[0]!;
};

// Resolve by declared selection purpose before deduplicating any ref spelling.
export const resolveSourceAwareAuthorityRefs = (
  authority: Pick<ResolvedProjectAuthority, "authorityRefs">,
  catalogRefs: readonly AuthorityRef[],
  dependencies: ProjectManifest["refDependencies"],
  mandatoryOrder: readonly AuthorityRef[],
  explicit: readonly AuthorityRef[],
  projectOnly: readonly AuthorityRef[],
): Readonly<{ projectRefs: readonly AuthorityRef[]; orderRefs: readonly AuthorityRef[] }> => {
  const project = new Map(authority.authorityRefs);
  const order = new Set(catalogRefs);
  const projectRefs = new Set<AuthorityRef>();
  const orderRefs = new Set<AuthorityRef>();
  for (const ref of mandatoryOrder) {
    if (!order.has(ref)) throw new TypeError(`mandatory Order authority is unavailable: ${ref}`);
    orderRefs.add(ref);
  }
  for (const ref of projectOnly) {
    if (!project.has(ref)) throw new TypeError(`project-owned AuthorityRef is unavailable: ${ref}`);
    projectRefs.add(ref);
  }
  const mandatoryDependencies = mandatoryOrder.flatMap((ref) => dependencies[ref] ?? []);
  const closure = resolveAuthorityRefClosure(
    authority,
    dependencies,
    [...explicit, ...projectOnly, ...mandatoryDependencies],
    catalogRefs,
  );
  for (const ref of closure) {
    if (explicitAuthorityOrigin(ref, project.get(ref), catalogRefs) === "PROJECT") projectRefs.add(ref);
    else orderRefs.add(ref);
  }
  return { projectRefs: [...projectRefs].sort(), orderRefs: [...orderRefs].sort() };
};

export const resolveProjectAuthority = (
  manifest: ProjectManifest,
  expandedSources: ExpandedAuthoritySources,
  admittedOrderRefs: readonly AuthorityRef[] = [],
  p3Sources: ReadonlyMap<RepositoryPath, { content: string; sha256: Sha256 }> = new Map(),
): ResolvedProjectAuthority => {
  const layers: ResolvedAuthorityLayer[] = projectAuthorityLayers.map((layer) => {
    const supplied = expandedSources[layer];
    if (new Set(supplied).size !== supplied.length) {
      throw new TypeError(`resolved authority.${layer} contains duplicate paths`);
    }
    const selected = [...supplied].sort();
    const selectedSet = new Set(selected);
    const precedence = [...(manifest.precedence[layer] ?? [])];
    for (const path of precedence) {
      if (!selectedSet.has(path)) {
        throw new TypeError(`precedence.${layer} path is not selected by resolved authority.${layer}: ${path}`);
      }
    }
    const precedenceSet = new Set(precedence);
    return {
      layer,
      precedence,
      sources: [...precedence, ...selected.filter((path) => !precedenceSet.has(path))],
    };
  });

  const allSources = new Set(layers.flatMap((layer) => layer.sources));
  const authorityRefs: Array<readonly [AuthorityRef, RepositoryPath]> = [];
  for (const authorityRef of Object.keys(manifest.refs).sort()) {
    const path = manifest.refs[authorityRef];
    if (path === undefined) continue;
    if (!allSources.has(path)) {
      throw new TypeError(`AuthorityRef ${authorityRef} source is not selected by resolved authority: ${path}`);
    }
    authorityRefs.push([authorityRef, path]);
  }

  // Validate all declared edges and stage refs, including currently unused ones.
  resolveAuthorityRefClosure(
    { authorityRefs },
    manifest.refDependencies,
    [
      ...Object.keys(manifest.refDependencies),
      ...Object.values(manifest.stageAuthorityRefs).flatMap((refs) => refs ?? []),
    ],
    admittedOrderRefs,
  );

  const p1Sources = new Set(layers.find((layer) => layer.layer === "p1")?.sources ?? []);
  const overrides = [...manifest.governance.overrides].sort(compareGovernanceRules);
  const extensions = [...manifest.governance.extensions].sort(compareGovernanceRules);
  const overrideIds = new Set<DefaultRuleId>();
  for (const rule of overrides) {
    requireResolvedGovernanceRule(manifest, p1Sources, rule);
    if (overrideIds.has(rule.defaultRuleId)) {
      throw new TypeError(`duplicate governance override defaultRuleId: ${rule.defaultRuleId}`);
    }
    overrideIds.add(rule.defaultRuleId);
  }
  for (const rule of extensions) {
    requireResolvedGovernanceRule(manifest, p1Sources, rule);
  }

  const fitnessGateIdsByDefaultRuleId = defaultRuleIds.map((defaultRuleId) => {
    const gates = uniqueSorted([
      ...(manifest.governance.fitness[defaultRuleId] ?? []),
      ...overrides.filter((rule) => rule.defaultRuleId === defaultRuleId).flatMap((rule) => rule.gates),
      ...extensions.filter((rule) => rule.defaultRuleId === defaultRuleId).flatMap((rule) => rule.gates),
    ]);
    for (const gateId of gates) {
      if (manifest.verification[gateId] === undefined) {
        throw new TypeError(`unresolved governance GateId: ${gateId}`);
      }
    }
    return [defaultRuleId, gates] as const;
  });

  return {
    layers,
    inheritedDefaultRuleIds: defaultRuleIds.filter((defaultRuleId) => !overrideIds.has(defaultRuleId)),
    overrides,
    extensions,
    fitnessGateIdsByDefaultRuleId,
    fitnessGateIds: uniqueSorted(fitnessGateIdsByDefaultRuleId.flatMap(([, gateIds]) => gateIds)),
    authorityRefs,
    p3Declarations: expandedSources.p3.flatMap((source) => {
      const material = p3Sources.get(source);
      return material ? [{ source, sha256: material.sha256, keys: provisionKeys(material.content) }] : [];
    }),
  };
};

export const projectAuthorityForLayers = (
  authority: ResolvedProjectAuthority,
  layers: readonly ManifestAuthorityLayer[],
): ResolvedProjectAuthority => {
  const included = new Set(layers);
  const resolvedLayers = authority.layers.filter((entry) => included.has(entry.layer));
  const sourcePaths = new Set(resolvedLayers.flatMap((entry) => entry.sources));
  const includesP1 = included.has("p1");
  return {
    layers: resolvedLayers,
    inheritedDefaultRuleIds: includesP1 ? authority.inheritedDefaultRuleIds : [],
    overrides: includesP1 ? authority.overrides : [],
    extensions: includesP1 ? authority.extensions : [],
    fitnessGateIdsByDefaultRuleId: includesP1 ? authority.fitnessGateIdsByDefaultRuleId : [],
    fitnessGateIds: includesP1 ? authority.fitnessGateIds : [],
    p3Declarations: included.has("p3") ? authority.p3Declarations : [],
    authorityRefs: authority.authorityRefs.filter(([, path]) => sourcePaths.has(path)),
  };
};

export const projectAuthorityForSources = (
  authority: ResolvedProjectAuthority,
  sources: readonly RepositoryPath[],
): ResolvedProjectAuthority => {
  const included = new Set(sources);
  const layers = authority.layers.map((entry) => ({
    layer: entry.layer,
    sources: entry.sources.filter((path) => included.has(path)),
    precedence: entry.precedence.filter((path) => included.has(path)),
  }));
  const sourcePaths = new Set(layers.flatMap((entry) => entry.sources));
  for (const rule of [...authority.overrides, ...authority.extensions]) {
    if (!sourcePaths.has(rule.source)) {
      throw new TypeError(`material authority projection omitted applicable governance source: ${rule.source}`);
    }
  }
  return {
    layers,
    inheritedDefaultRuleIds: authority.inheritedDefaultRuleIds,
    overrides: authority.overrides,
    extensions: authority.extensions,
    fitnessGateIdsByDefaultRuleId: authority.fitnessGateIdsByDefaultRuleId,
    fitnessGateIds: authority.fitnessGateIds,
    p3Declarations: authority.p3Declarations.filter(({ source }) => included.has(source)),
    authorityRefs: authority.authorityRefs.filter(([, path]) => sourcePaths.has(path)),
  };
};

export const resolvedAuthoritySourcePaths = (
  authority: ResolvedProjectAuthority,
  layer: ManifestAuthorityLayer,
): readonly RepositoryPath[] => authority.layers.find((entry) => entry.layer === layer)?.sources ?? [];

const provisionKeys = (text: string): readonly AuthorityRef[] => {
  if (!text.includes("order-requirement:")) return [];
  const blocks = pinnedMarkdownBlocks(text);
  const keys: AuthorityRef[] = [];
  for (const [index, block] of blocks.entries()) {
    if (block.type !== "CommentBlock") continue;
    const line = text.slice(block.from, block.to);
    if (!/^<!--\s*order-requirement:/.test(line)) continue;
    const key = /^<!-- order-requirement:([A-Za-z][A-Za-z0-9._:-]*) -->$/.exec(line)?.[1];
    const heading = blocks[index - 1];
    const paragraph = blocks[index + 1];
    if (
      !key ||
      !heading ||
      !/^ATXHeading[1-6]$/.test(heading.type) ||
      text.slice(heading.to, block.from) !== "\n" ||
      paragraph?.type !== "Paragraph" ||
      !/^\n\n?$/.test(text.slice(block.to, paragraph.from)) ||
      !text.slice(paragraph.from, paragraph.to).trim()
    )
      throw new TypeError("Malformed P3 provision declaration");
    keys.push(key);
  }
  return keys;
};

const selectedProvision = (authority: ResolvedProjectAuthority, key: AuthorityRef) => {
  const selected = resolvedAuthoritySourcePaths(authority, "p3");
  const declarations = authority.p3Declarations.filter(({ keys }) => keys.includes(key));
  const owner = declarations[0];
  if (
    authority.p3Declarations.length !== selected.length ||
    !owner ||
    declarations.length !== 1 ||
    owner.keys.indexOf(key) !== owner.keys.lastIndexOf(key) ||
    !selected.includes(owner.source)
  )
    throw new TypeError("No unique selected P3 declaration for " + key);
  return owner;
};

const requireProjectP3AuthorityRefs = (authority: ResolvedProjectAuthority, refs: readonly AuthorityRef[]): void => {
  for (const ref of refs) {
    if (!ref.trim() || ref.startsWith("WF-FR-")) throw new TypeError(`R2 canonical P3 owner is invalid: ${ref}`);
    const declarations = authority.authorityRefs.filter(([id]) => id === ref);
    if (declarations.length !== 1 || declarations[0]![1] !== selectedProvision(authority, ref).source)
      throw new TypeError(`R2 canonical P3 owner is not selected or uniquely resolved: ${ref}`);
  }
};

const isRegistrationKey = (key: string) => key.length > 0 && !/\s/.test(key) && !key.startsWith("WF-FR-");

const declarationCounts = (content: string) => {
  const counts = new Map<AuthorityRef, number>();
  try {
    for (const key of provisionKeys(content)) {
      if (isRegistrationKey(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return { counts, error: error.message };
  }
  return { counts, error: null };
};

const requirementComparison = (
  key: AuthorityRef,
  source: RepositoryPath,
  owners: ReadonlySet<AuthorityRef>,
  bindings: ReadonlyMap<AuthorityRef, RepositoryPath>,
) => {
  const bound = bindings.get(key);
  return {
    key,
    missingRow: !owners.has(key),
    missingBinding: bound === undefined,
    ...(bound !== undefined && bound !== source ? { boundElsewhere: bound } : {}),
  };
};

// Candidates for review only. The reviewer establishes applicability, including
// whether a local declaration is intended for reuse by this WorkItem.
export const requirementGaps = (
  schemaId: WorkItem["schemaId"],
  stage: "R2" | "R3",
  requirements: string | undefined,
  sources: ReadonlyMap<RepositoryPath, { content: string; sha256: Sha256 }>,
  refs: ProjectManifest["refs"],
) => {
  if (requirements === undefined && stage === "R3") return { error: "R3 requires a selected R2 revision" };
  let owners: Set<AuthorityRef>;
  try {
    owners = new Set(
      requirements === undefined ? [] : requirementOwners(decodeLifecycleContent("R2", schemaId, requirements).body),
    );
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return { error: error.message };
  }
  const gaps = [];
  const sourceErrors = [];
  const bindings = new Map(Object.entries(refs));
  for (const [source, { content, sha256 }] of sources) {
    if (!source.endsWith(".md")) continue;
    const { counts, error } = declarationCounts(content);
    if (error !== null) {
      sourceErrors.push({ source, sourceSha256: sha256, error });
      continue;
    }
    const candidates = [];
    for (const [key, count] of counts) {
      const facts = requirementComparison(key, source, owners, bindings);
      if (facts.missingRow || facts.missingBinding || facts.boundElsewhere || count > 1)
        candidates.push({ ...facts, ...(count > 1 ? { duplicate: true } : {}) });
    }
    if (candidates.length) gaps.push({ source, sourceSha256: sha256, candidates });
  }
  return { gaps, sourceErrors };
};

export const requirementOwners = (body: R2Body) =>
  body.requirements.flatMap(({ disposition }) => (disposition.kind === "LOCAL" ? [] : [disposition.authorityRef]));

/** Validate proposed and selected R2 with the same policy. Registration can
 * bind an existing project declaration, never an R2 row. */
export const admitRequirements = (
  authority: ResolvedProjectAuthority,
  requirements: R2Body,
  additions: Registration["additions"] = [],
  collectGaps = false,
) => {
  const existing = new Map(authority.authorityRefs);
  const owners = new Set(requirementOwners(requirements));
  for (const { id, disposition } of requirements.requirements)
    if (
      disposition.kind === "LOCAL" &&
      (existing.has(id) || authority.p3Declarations.some(({ keys }) => keys.includes(id)))
    )
      throw new TypeError("LOCAL obligation shadows a governed owner: " + id);
  requireProjectP3AuthorityRefs(
    authority,
    [...owners].filter((key) => existing.has(key)),
  );
  const missing: ReadinessGap[] = [];
  const seen = new Set<string>();
  for (const { key, source, sourceSha256 } of additions) {
    if (seen.has(key) || !isRegistrationKey(key)) throw new TypeError("Invalid or duplicate registration key: " + key);
    seen.add(key);
    const facts = requirementComparison(key, source, owners, existing);
    if (facts.boundElsewhere) throw new TypeError("Registration would remap " + key);
    const declaration = selectedProvision(authority, key);
    if (declaration.source !== source || declaration.sha256 !== sourceSha256)
      throw new TypeError(`Registration source changed for ${key}: ${source}`);
    if (facts.missingRow) missing.push({ owner: "R2", code: "ROW_REQUIRED", key });
    existing.set(key, source);
  }
  for (const key of owners) {
    if (existing.has(key)) continue;
    selectedProvision(authority, key);
    missing.push({ owner: "R2", code: "BINDING_REQUIRED", key });
  }
  if (!collectGaps && missing.length) throw new TypeError(missing.map(({ code, key }) => code + ": " + key).join(", "));
  return { owners: [...owners], gaps: missing };
};

const manifestLayerForAuthorityLayer = (
  authorityLayer: ExternalArtifactRef["authorityLayer"],
): ManifestAuthorityLayer | null => {
  switch (authorityLayer) {
    case "P1":
      return "p1";
    case "P2":
      return "p2";
    case "P3":
      return "p3";
    case "P4":
      return "p4";
    case "P5":
      return "p5";
    case "P6":
      return "p6";
    default:
      return null;
  }
};

export const permanentAuthorityProposalLayerIsAdmitted = (
  stage: PreSignoffStage,
  proposal: Pick<Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>, "role" | "authorityLayer">,
): boolean => {
  if (proposal.role !== "GOVERNANCE") return false;
  if (stage === "R2") {
    return proposal.authorityLayer === "P2" || proposal.authorityLayer === "P3";
  }
  if (stage === "DESIGN") {
    return proposal.authorityLayer === "P4" || proposal.authorityLayer === "P5" || proposal.authorityLayer === "P6";
  }
  return false;
};

export const permanentAuthorityProposalIsAdmitted = (
  stage: PreSignoffStage,
  proposal:
    | Pick<Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>, "role" | "authorityLayer" | "target">
    | ProviderProposal,
  authority: ResolvedProjectAuthority,
): boolean => {
  if (!permanentAuthorityProposalLayerIsAdmitted(stage, proposal)) return false;
  const layer = manifestLayerForAuthorityLayer(proposal.authorityLayer);
  const target = "target" in proposal ? proposal.target : proposal;
  if (
    !("targetPath" in target) ||
    !target.targetPath ||
    layer === null ||
    !resolvedAuthoritySourcePaths(authority, layer).includes(target.targetPath)
  )
    return false;
  if (layer !== "p3") return true;
  const prior = authority.p3Declarations.find(({ source }) => source === target.targetPath);
  if (!prior) return false;
  try {
    const keys = provisionKeys(target.content);
    if (keys.length !== new Set(keys).size || prior.keys.some((key) => !keys.includes(key))) return false;
    return (
      !authority.p3Declarations.some(
        ({ source, keys: other }) => source !== prior.source && other.some((key) => keys.includes(key)),
      ) && !authority.authorityRefs.some(([key, source]) => source !== prior.source && keys.includes(key))
    );
  } catch (error) {
    if (error instanceof TypeError) return false;
    throw error;
  }
};

export const artifactRoleForStage = (stage: PreSignoffStage): ArtifactRef["role"] => artifactRoleByStage[stage];

export type StageConformanceEvaluation =
  | Readonly<{ tag: "PASS"; output: ArtifactRef }>
  | Readonly<{ tag: "FAIL"; summary: string }>;

export const evaluateStageConformance = (
  stage: PreSignoffStage,
  workItemId: WorkItemId,
  selectedId: ArtifactRefId | null,
  outputs: readonly ArtifactRef[],
): StageConformanceEvaluation => {
  if (outputs.length !== 1) {
    return {
      tag: "FAIL",
      summary: `stage completion requires exactly one current output ArtifactRef; received ${outputs.length}`,
    };
  }
  const output = outputs[0];
  if (output.workItemId !== workItemId) {
    return { tag: "FAIL", summary: "stage output belongs to another WorkItem" };
  }
  if (output.role !== artifactRoleForStage(stage)) {
    return {
      tag: "FAIL",
      summary: `stage output role ${output.role} does not match ${stage}`,
    };
  }
  if (output.id !== selectedId || "repositoryPath" in output)
    return { tag: "FAIL", summary: "Stage output revision is no longer selected" };
  return { tag: "PASS", output };
};

export const priorStagesForStage = (stage: PreSignoffStage): readonly PreSignoffStage[] => {
  const preSignoffStages = stageOrder.filter(isPreSignoffStage);
  const index = preSignoffStages.indexOf(stage);
  if (index < 0) throw new TypeError(`unknown pre-signoff stage: ${stage}`);
  return preSignoffStages.slice(0, index);
};

export const stageContextIncludesArtifact = (stage: PreSignoffStage, artifact: Pick<ArtifactRef, "role">): boolean =>
  artifact.role === "SOURCE" ||
  (artifactRoleRank[artifact.role] > 0 && artifactRoleRank[artifact.role] <= outputRankByStage[stage]);

export const deduplicateArtifacts = (
  artifacts: readonly ArtifactRef[],
  currentProjectManifestSha256?: Sha256,
  preferredArtifactIds?: ReadonlySet<ArtifactRefId>,
): readonly ArtifactRef[] => {
  const byIdentity = new Map<string, ArtifactRef>();
  for (const artifact of artifacts) {
    const key = artifactSemanticIdentityKey(artifact);
    const current = byIdentity.get(key);
    if (current !== undefined && materialIdentity(current) !== materialIdentity(artifact)) {
      // A resumed campaign can retain older observations beside the current
      // one. Both share the semantic identity key; select the exact artifact
      // matching the committed manifest or present in the current resolved
      // context. Every other contradictory identity still fails.
      const manifestConflict =
        currentProjectManifestSha256 !== undefined &&
        current.role === "PROJECT_MANIFEST" &&
        artifact.role === "PROJECT_MANIFEST" &&
        current.repositoryPath === "pontivus-order.toml" &&
        artifact.repositoryPath === "pontivus-order.toml" &&
        (current.sha256 === currentProjectManifestSha256 || artifact.sha256 === currentProjectManifestSha256);
      const currentPreferred = preferredArtifactIds?.has(current.id) ?? false;
      const artifactPreferred = preferredArtifactIds?.has(artifact.id) ?? false;
      if (!manifestConflict && currentPreferred === artifactPreferred)
        throw new TypeError("resolved context contains contradictory semantic artifact identity");
      const keep = manifestConflict
        ? current.sha256 === currentProjectManifestSha256
          ? current
          : artifact
        : artifactPreferred
          ? artifact
          : current;
      byIdentity.set(key, keep);
      continue;
    }
    byIdentity.set(key, artifact);
  }
  return [...byIdentity.values()].sort(compareArtifactSemanticIdentity);
};

export const deduplicateArtifactsPreservingOrder = (
  artifacts: readonly ArtifactRef[],
  currentProjectManifestSha256?: Sha256,
): readonly ArtifactRef[] => {
  const byIdentity = new Map<string, ArtifactRef>();
  const result: ArtifactRef[] = [];
  for (const artifact of artifacts) {
    const key = artifactSemanticIdentityKey(artifact);
    const current = byIdentity.get(key);
    if (current !== undefined) {
      if (materialIdentity(current) !== materialIdentity(artifact)) {
        const manifestConflict =
          currentProjectManifestSha256 !== undefined &&
          current.role === "PROJECT_MANIFEST" &&
          artifact.role === "PROJECT_MANIFEST" &&
          current.repositoryPath === "pontivus-order.toml" &&
          artifact.repositoryPath === "pontivus-order.toml" &&
          (current.sha256 === currentProjectManifestSha256 || artifact.sha256 === currentProjectManifestSha256);
        if (!manifestConflict)
          throw new TypeError("resolved context contains contradictory semantic artifact identity");
        const keep = current.sha256 === currentProjectManifestSha256 ? current : artifact;
        const index = result.findIndex((member) => member.id === current.id);
        if (index >= 0) result[index] = keep;
        byIdentity.set(key, keep);
      }
      continue;
    }
    byIdentity.set(key, artifact);
    result.push(artifact);
  }
  return result;
};

export const uniqueSorted = <T extends string>(values: readonly T[]): readonly T[] => [...new Set(values)].sort();

export const canonicalAbsolutePathIsWithinRoot = (path: string, root: string): boolean =>
  path === root || (root === "/" ? path.startsWith("/") : path.startsWith(`${root}/`));

export const repositoryRootIsAllowed = (repositoryRoot: string, configuredRoots: readonly string[]): boolean =>
  configuredRoots.includes(repositoryRoot);

export const resolveConcernIds = (
  workItemConcernIds: readonly ConcernId[],
  upstreamConcernIds: readonly ConcernId[],
  surfaceConcernIds: readonly ConcernId[],
  taskConcernIds: readonly ConcernId[],
): readonly ConcernId[] =>
  uniqueSorted([...workItemConcernIds, ...upstreamConcernIds, ...surfaceConcernIds, ...taskConcernIds]);

export const resolveApplicableArtifactIds = (
  mandatoryArtifactIds: readonly ArtifactRefId[],
  explicitReferenceArtifactIds: readonly ArtifactRefId[],
  authorityDependencyArtifactIds: readonly ArtifactRefId[],
  repositoryEvidenceArtifactIds: readonly ArtifactRefId[],
): readonly ArtifactRefId[] =>
  uniqueSorted([
    ...mandatoryArtifactIds,
    ...explicitReferenceArtifactIds,
    ...authorityDependencyArtifactIds,
    ...repositoryEvidenceArtifactIds,
  ]);

export const materialIdentity = (value: ArtifactRef): string => canonicalJson(currentArtifactIdentity(value));

// A fresh closure has no differences. Duplicate identities on either side
// remain invalid even if their bytes match. Keep removed members for routing.
export const changedApprovalMaterial = (
  reviewed: readonly ArtifactRef[],
  current: readonly ArtifactRef[],
): readonly ArtifactRef[] => {
  const changed = new Map<string, ArtifactRef>();
  const index = (artifacts: readonly ArtifactRef[]) => {
    const members = new Map<string, ArtifactRef>();
    for (const artifact of artifacts) {
      const key = artifactSemanticIdentityKey(artifact);
      if (members.has(key)) changed.set(key, artifact);
      members.set(key, artifact);
    }
    return members;
  };
  const previous = index(reviewed);
  for (const [key, artifact] of index(current)) {
    const prior = previous.get(key);
    if (prior === undefined || materialIdentity(prior) !== materialIdentity(artifact)) changed.set(key, artifact);
    previous.delete(key);
  }
  for (const [key, artifact] of previous) changed.set(key, artifact);
  return [...changed.values()];
};

export const sortedMaterialProjection = (
  artifacts: readonly ArtifactRef[],
): readonly ReturnType<typeof currentArtifactIdentity>[] =>
  [...artifacts].sort(compareArtifactSemanticIdentity).map(currentArtifactIdentity);

export type ArtifactDependencyEdge = readonly [ArtifactRefId, ArtifactRefId];

export const invalidatedArtifactIds = (
  changedArtifactIds: readonly ArtifactRefId[],
  dependencyEdges: readonly ArtifactDependencyEdge[],
): readonly ArtifactRefId[] => {
  const invalid = new Set<ArtifactRefId>(changedArtifactIds);
  let changed = true;

  while (changed) {
    changed = false;
    for (const [artifactId, dependsOnArtifactId] of dependencyEdges) {
      if (invalid.has(dependsOnArtifactId) && !invalid.has(artifactId)) {
        invalid.add(artifactId);
        changed = true;
      }
    }
  }

  return [...invalid].sort();
};

export const currentRunRequiresProviderReplacement = (
  priorContextHash: Run["contextHash"],
  nextContextHash: Run["contextHash"],
): boolean => priorContextHash !== nextContextHash;

export const conformanceEventMatchesRun = (run: Run, payload: RunEventPayload): boolean =>
  payload.tag === "CONFORMANCE_PASSED" && payload.stage === run.stage && payload.contextHash === run.contextHash;

/**
 * Pure §11.2 repair conformance match. There is no provider Run and no
 * STAGE_COMPLETED: the coordinator binds the exact human receipt, the owner,
 * the single repaired ArtifactRef and its postimage hash, the repaired context
 * and non-empty repair evidence. Ordinary conformance is unaffected.
 */
export const conformanceEventMatchesRepair = (
  payload: RunEventPayload,
  receipt: WorkItemDecision,
  artifact: ArtifactRef,
  contextHash: Sha256,
): boolean => {
  if (
    payload.tag !== "CONFORMANCE_PASSED" ||
    receipt.event.tag !== "READINESS_REPAIR_RECORDED" ||
    payload.repairReceiptEventId !== receipt.id ||
    payload.stage !== artifact.role ||
    payload.contextHash !== contextHash ||
    payload.outputArtifactRefIds.length !== 1 ||
    payload.outputArtifactRefIds[0] !== artifact.id ||
    !receipt.event.members.some(
      (m) => m.owner === artifact.role && m.artifactRefId === artifact.id && m.postimageSha256 === artifact.sha256,
    ) ||
    payload.evidence.length === 0
  )
    return false;
  return true;
};

/** Pure canonical verification-gate resolution (P6 §18): one owner for the
 * manifest gate identity, consumed by the shell process boundary. */
export const resolveVerificationGate = (
  manifest: ProjectManifest,
  gateId: GateId,
): ProjectManifest["verification"][string] => {
  const canonicalGateId = GateIdSchema.parse(gateId);
  const verification = manifest.verification[canonicalGateId];
  if (verification === undefined) {
    throw new TypeError(`unresolved GateId: ${canonicalGateId}`);
  }
  return verification;
};
