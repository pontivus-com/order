import { artifactSemanticIdentityKey, compareArtifactSemanticIdentity } from "./canonical.ts";
import {
  type ArtifactRef,
  type ArtifactRefId,
  type AuthorityRef,
  type CommittedTreeEntry,
  defaultRuleIds,
  type ExecutionTask,
  type ExternalArtifactRef,
  type GitCommit,
  type OperationId,
  type OrderAuthorityCatalog,
  type ProjectManifest,
  type RepositoryPath,
  type RepositoryPattern,
  type WorkItemId,
  type WorkStage,
} from "./contracts.ts";
import {
  authorityLayerForManifestLayer,
  deduplicateArtifactsPreservingOrder,
  projectAuthorityLayers,
  type ResolvedProjectAuthority,
  resolveSourceAwareAuthorityRefs,
  selectSignedAuthorityMember,
} from "./governance.ts";

type Range = readonly [number, number];
type Selector = Readonly<{ kind: "heading" | "paragraph"; exact: string }>;
type Selection = Readonly<{
  ownerVersion: AuthorityRef;
  authorityLayer: "P1" | "P3" | "P4" | "P6";
  include: readonly Selector[];
  exclude: readonly Selector[];
  conditional: readonly Readonly<{
    requiresDefaults: readonly (typeof defaultRuleIds)[number][];
    include: readonly Selector[];
  }>[];
}>;
const h = (exact: string): Selector => ({ kind: "heading", exact });
const p = (exact: string): Selector => ({ kind: "paragraph", exact });
const sections = (...numbers: readonly number[]): readonly Selector[] => numbers.map((n) => h(`## ${n}.`));
const sub = (number: string): Selector => h(`### ${number} `);

// Exact logical owners, never guessed paths. The committed manifest supplies
// physical paths. Numbered heading anchors include the delimiter and must be
// unique in the pinned source. The exclusions below remove superseded law;
// current runtime refs supply the replacement, not prompt precedence.
const definition = (
  ownerVersion: AuthorityRef,
  authorityLayer: Selection["authorityLayer"],
  include: readonly Selector[],
  exclude: readonly Selector[] = [],
  conditional: Selection["conditional"] = [],
): Selection => ({ ownerVersion, authorityLayer, include, exclude, conditional });
const oldLifecycle = p("Authority applicability is deterministic. Every explicit ");
const oldTaskLookup = p(
  "Every \x60acceptanceRefs\x60 and \x60authorityRefs\x60 value must resolve through the same manifest's",
);
const oldRefLookup = p("- task \x60acceptanceRefs\x60 and \x60authorityRefs\x60 resolve by exact key lookup");
const oldStageRefs = p("- optional \x60stageAuthorityRefs\x60:");
const oldDependencies = p("- optional \x60refDependencies\x60:");
const defaultOwner = "GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1";
const lifecycle = "GW-DOC-LIFECYCLE-CONTEXT";
const technical = "GW-DOC-TECHNICAL-ARCHITECTURE";
const contracts = "GW-DOC-CANONICAL-CONTRACTS";
const documents = "GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM";
const specification = "GW-DOC-SPECIFICATION-STANDARD";
const kernel = definition(defaultOwner, "P1", sections(2, 3, 12, 13, 14, 15, 17, 18, 19));
const semanticClosure = h("### Semantic lifecycle closure and noninterference");
const defaultConditions: Readonly<Partial<Record<(typeof defaultRuleIds)[number], Selection["conditional"]>>> = {
  "GW-P1-DOD": [
    {
      requiresDefaults: ["GW-P1-DOD", "GW-P1-FCIS"],
      include: [p("- domain behavior is functions over canonical typed data")],
    },
    {
      requiresDefaults: ["GW-P1-DOD", "GW-P1-STRICT-TYPING"],
      include: [p("- tagged unions/enums plus explicit dispatch")],
    },
    {
      requiresDefaults: ["GW-P1-DOD", "GW-P1-FCIS", "GW-P1-SOC"],
      include: [p("- Order-style application code does not define")],
    },
    {
      requiresDefaults: ["GW-P1-DOD", "GW-P1-DRY", "GW-P1-CANONICAL-OWNERSHIP"],
      include: [p("- DTO families and parallel")],
    },
  ],
  "GW-P1-DRY": [
    {
      requiresDefaults: ["GW-P1-DRY", "GW-P1-CANONICAL-OWNERSHIP"],
      include: [p("- transport and persistence encode")],
    },
  ],
  "GW-P1-FCIS": [{ requiresDefaults: ["GW-P1-FCIS", "GW-P1-SOC"], include: [p("- vendor/framework objects stay")] }],
  "GW-P1-SOC": [{ requiresDefaults: ["GW-P1-SOC"], include: [p("Module size, LOC and function count may be used")] }],
  "GW-P1-CANONICAL-OWNERSHIP": [
    { requiresDefaults: ["GW-P1-CANONICAL-OWNERSHIP", "GW-P1-EXPLICIT-FLOW"], include: [semanticClosure] },
  ],
};
const defaultRules = Object.fromEntries(
  defaultRuleIds.map((ref, index) => [
    ref,
    definition(
      defaultOwner,
      "P1",
      [
        p(`${String(index + 1)}. **${ref} —`),
        ...(ref === "GW-P1-DOC-CANONICALITY" ? [h("### Canonical documentation ownership and reference law")] : []),
      ],
      [],
      defaultConditions[ref] ?? [],
    ),
  ]),
);
const workLifecycle = definition("GW-DOC-WORK-LIFECYCLE-V1", "P3", sections(1, 2, 3, 4, 5, 6));
const workLifecycleV2 = definition("GW-DOC-WORK-LIFECYCLE-V2", "P3", [h("### GW-FR-002-REPRODUCIBLE-AUTHORITY")]);
const workLifecycleV3 = definition("GW-DOC-WORK-LIFECYCLE-V3", "P3", sections(1, 2, 3, 4, 5, 6, 7));
const workLifecycleCurrent = definition("GW-DOC-WORK-LIFECYCLE-V4", "P3", sections(1, 2, 3, 4, 5, 6, 7));
const reproducibleAuthority = definition("GW-DOC-WORK-LIFECYCLE-V4", "P3", [h("### GW-FR-002-REPRODUCIBLE-AUTHORITY")]);
const validation = definition("GW-DOC-VALIDATION-STANDARD-V1", "P3", sections(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12));
const lifecycleV1 = definition(`${lifecycle}-V1`, "P3", sections(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13), [
  oldLifecycle,
]);
const lifecycleV2 = definition(`${lifecycle}-V2`, "P3", sections(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13), [
  oldLifecycle,
]);
const lifecycleV3 = definition(`${lifecycle}-V3`, "P3", [
  p("Authority applicability is deterministic. Mandatory Order kernel"),
  p("Current material comparison uses the source-aware semantic identity"),
]);
const lifecycleV4 = definition(`${lifecycle}-V4`, "P3", [
  ...lifecycleV3.include,
  p("R1, R2, DESIGN, PLAN and R3 may execute as bounded interactive Runs."),
  p("Execution context is selected from the verified signed Approval closure"),
  p("For R1/R2/DESIGN/PLAN/R3, the productive prompt makes the applicable stage conformance questions explicit"),
]);
const lifecycleV5 = definition(`${lifecycle}-V5`, "P3", [
  ...lifecycleV3.include,
  h("### R3 — Readiness review"),
  p("Failure refuses the unavailable AI operation and identifies its prerequisite."),
  p("Preapproval conformance is review evidence for the human"),
  p("Stage prompts expose the applicable assessment questions"),
  p("**Acceptance criterion:** model output, an old artifact/consent or restart cannot advance"),
  p("**Failure/negative behavior:** no model event or conformance result substitutes"),
  p("Execution context is selected from the verified signed Approval closure"),
]);
const technicalV1 = definition(`${technical}-V1`, "P4", sections(9, 10, 11));
const technicalV2 = definition(`${technical}-V2`, "P4", [...sections(9, 10, 11), sub("35.2"), sub("35.3")]);
const technicalSelections = [
  ...sections(12),
  p("Authority-array order and filesystem order"),
  p("The selected \x60authority.p1\x60–\x60authority.p6\x60 sources"),
];
const technicalV3 = definition(`${technical}-V3`, "P4", [
  ...technicalSelections,
  p("The pure resolved projection must preserve enough ref/source identity"),
]);
const technicalV4 = definition(`${technical}-V4`, "P4", [
  ...technicalSelections,
  p("The pure resolved projection preserves ref and source identity"),
]);
const contractsV1 = definition(`${contracts}-V1`, "P6", sections(7, 13, 14), [
  oldTaskLookup,
  oldRefLookup,
  p("\x60changeSurface\x60 contains exact literal"),
  p("Aggregate completion rules:"),
  p("- a dependency is satisfied only"),
  p("- when every task under the current Approval"),
  p("- if every task is"),
  p("- otherwise WorkItem outcome is"),
  p("- a \x60BLOCKED\x60 task"),
]);
const contractsV2 = definition(`${contracts}-V2`, "P6", sections(7, 13, 14), [
  oldTaskLookup,
  oldRefLookup,
  oldStageRefs,
  oldDependencies,
  p("Every \x60changeSurface\x60 value must be admitted"),
  p("- it is not signed authority, project-manifest"),
]);
const sourceBindingRef = "GW-SPEC-ORDER-SOURCE-BINDING";
const authorityDecisionsRef = "GW-SPEC-ORDER-AUTHORITY-DECISIONS";
const productiveAdmissionRef = "GW-SPEC-ORDER-PRODUCTIVE-ADMISSION";
const signedExecutionRef = "GW-SPEC-ORDER-SIGNED-EXECUTION";
const candidateAcceptanceRef = "GW-SPEC-ORDER-CANDIDATE-ACCEPTANCE";
const currentContracts = (include: readonly Selector[], exclude: readonly Selector[] = []) =>
  definition(`${contracts}-V4`, "P6", include, exclude);
const lifecycleHeader = p("- For each current lifecycle template use");
const sourceBinding = currentContracts([
  p("Absence of \x60orderSource\x60 preserves"),
  p("- optional \x60refs\x60:"),
  p("- each \x60refs.<AuthorityRef>\x60"),
  p("- \x60refs\x60 is an identity-to-source index"),
  oldStageRefs,
  oldDependencies,
  p("- canonical documentation concern references"),
  p("- explicit stage/task refs resolve"),
  lifecycleHeader,
  p("- a referenced source becomes material"),
]);
const authorityDecisions = currentContracts([sub("37.1"), sub("37.2")], [p("The projection is a functional result")]);
const productiveAdmission = currentContracts(
  [sub("36.1"), p("Before a resumed productive STAGE turn"), sub("36.3"), sub("36.5"), sub("36.7"), sub("37.3")],
  [h("#### Productive admission implementation realization")],
);
const signedExecution = currentContracts(
  [...sections(6, 7, 13, 14), sub("36.4"), sub("37.4"), sub("37.5"), sub("37.6"), sub("37.7"), sub("37.8")],
  [
    p("Approval query realization:"),
    p("The P4 Workbench \x60MaterialCurrentness\x60 projection"),
    p("The browser may provide"),
    p("Provider-specific permission realization:"),
  ],
);
const candidateAcceptance = currentContracts(
  [
    sub("38.1"),
    sub("38.2"),
    p("Original REPORT identity"),
    h("#### Acceptance observation and admission law"),
    h("#### Acceptance reanalysis and source invalidation law"),
    p("\x60QaFindingAssessment\x60 is"),
  ],
  [h("#### Acceptance event storage realization")],
);
const currentConcerns = [sourceBinding, authorityDecisions, productiveAdmission, signedExecution, candidateAcceptance];
const contractsV3 = definition(
  `${contracts}-V3`,
  "P6",
  currentConcerns
    .flatMap((value) => value.include)
    .map((s) => (s === lifecycleHeader ? p("- current-v2 lifecycle Markdown uses") : s)),
  currentConcerns.flatMap((value) => value.exclude),
);
const contractsV4 = definition(
  `${contracts}-V4`,
  "P6",
  [...currentConcerns.flatMap((value) => value.include), sub("11.1"), sub("11.2")],
  contractsV3.exclude,
);

const documentsV1 = definition(`${documents}-V1`, "P3", sections(3, 4, 5, 6, 7, 9));
const disposition = h("### GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION");
const documentsV2 = definition(`${documents}-V2`, "P3", [...sections(3, 4, 5, 6, 7, 9), disposition]);
const specificationV1 = definition(`${specification}-V1`, "P3", sections(1, 2, 3, 4, 5));
const topology = h("### GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW");
const specificationV2 = definition(`${specification}-V2`, "P3", sections(1, 2, 3, 4, 5));

const lifecycleV6 = definition(`${lifecycle}-V6`, "P3", [
  ...lifecycleV3.include,
  h("### R3 — Readiness review"),
  p("For current R3 instructions select"),
  p("Execution context is selected from the verified signed Approval closure"),
]);
const technicalV5 = definition(`${technical}-V5`, "P4", technicalV4.include);
const documentsV3 = definition(`${documents}-V3`, "P3", [...sections(3, 4, 5, 6, 9, 11), disposition]);
const specificationV3 = definition(`${specification}-V3`, "P3", specificationV2.include);
const currentBinding = definition(`${contracts}-V5`, "P6", [
  ...sections(5),
  ...sourceBinding.include.filter((s) => s !== lifecycleHeader).slice(1),
]);
const contractsV5 = definition(`${contracts}-V5`, "P6", [...sections(4, 5, 6, 7, 11, 13, 14, 31, 37, 40)]);
export const orderAuthoritySelectors: Readonly<Record<string, Selection>> = {
  ...defaultRules,
  [defaultOwner]: kernel,
  "GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID": kernel,
  "GW-DOC-WORK-LIFECYCLE": workLifecycleCurrent,
  "GW-DOC-WORK-LIFECYCLE-V1": workLifecycle,
  "GW-DOC-WORK-LIFECYCLE-V2": workLifecycleV2,
  "GW-DOC-WORK-LIFECYCLE-V3": workLifecycleV3,
  "GW-DOC-WORK-LIFECYCLE-V4": workLifecycleCurrent,
  "GW-FR-002-REPRODUCIBLE-AUTHORITY": reproducibleAuthority,
  "GW-DOC-VALIDATION-STANDARD": validation,
  "GW-DOC-VALIDATION-STANDARD-V1": validation,
  [lifecycle]: lifecycleV6,
  [`${lifecycle}-V6`]: lifecycleV6,
  [`${lifecycle}-V1`]: lifecycleV1,
  [`${lifecycle}-V2`]: lifecycleV2,
  [`${lifecycle}-V3`]: lifecycleV3,
  [`${lifecycle}-V4`]: lifecycleV4,
  [`${lifecycle}-V5`]: lifecycleV5,
  [technical]: technicalV5,
  [`${technical}-V5`]: technicalV5,
  [`${technical}-V1`]: technicalV1,
  [`${technical}-V2`]: technicalV2,
  [`${technical}-V3`]: technicalV3,
  [`${technical}-V4`]: technicalV4,
  [contracts]: contractsV5,
  [`${contracts}-V5`]: contractsV5,
  [`${contracts}-V1`]: contractsV1,
  [`${contracts}-V2`]: contractsV2,
  [`${contracts}-V3`]: contractsV3,
  [`${contracts}-V4`]: contractsV4,
  [sourceBindingRef]: currentBinding,
  [authorityDecisionsRef]: { ...authorityDecisions, ownerVersion: `${contracts}-V5` },
  [productiveAdmissionRef]: { ...productiveAdmission, ownerVersion: `${contracts}-V5` },
  [signedExecutionRef]: {
    ...signedExecution,
    exclude: signedExecution.exclude.slice(2),
    ownerVersion: `${contracts}-V5`,
  },
  [candidateAcceptanceRef]: { ...candidateAcceptance, ownerVersion: `${contracts}-V5` },
  [documents]: documentsV3,
  [`${documents}-V3`]: documentsV3,
  [`${documents}-V1`]: documentsV1,
  [`${documents}-V2`]: documentsV2,
  "GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION": definition(`${documents}-V3`, "P3", [disposition]),
  [specification]: specificationV3,
  [`${specification}-V3`]: specificationV3,
  [`${specification}-V1`]: specificationV1,
  [`${specification}-V2`]: specificationV2,
  "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW": definition(`${specification}-V3`, "P3", [topology]),
};

type AuthorityStage = Extract<WorkStage, "R1" | "R2" | "DESIGN" | "PLAN" | "R3">;
const commonRuntimeRefs = [defaultOwner, `${lifecycle}-V4`, sourceBindingRef, productiveAdmissionRef] as const;
const r2RuntimeRefs = [...commonRuntimeRefs, authorityDecisionsRef] as const;
const designRuntimeRefs = [...r2RuntimeRefs, `${technical}-V3`] as const;
const planRuntimeRefs = [...designRuntimeRefs, signedExecutionRef, "GW-DOC-WORK-LIFECYCLE-V2"] as const;
const runtimeRefsByStageV4: Readonly<Record<AuthorityStage, readonly AuthorityRef[]>> = {
  R1: commonRuntimeRefs,
  R2: r2RuntimeRefs,
  DESIGN: designRuntimeRefs,
  PLAN: planRuntimeRefs,
  R3: [...planRuntimeRefs, candidateAcceptanceRef, "GW-DOC-VALIDATION-STANDARD-V1"],
};
export const signedV4RuntimeRefs = (): readonly AuthorityRef[] => runtimeRefsByStageV4.R3;
const currentReviewOwners = [`${lifecycle}-V6`, "GW-DOC-WORK-LIFECYCLE-V4"] as const;
const reviewRefs = [...signedV4RuntimeRefs(), ...currentReviewOwners];
export const mandatoryOrderRuntimeRefs = (stage: AuthorityStage): readonly AuthorityRef[] =>
  stage === "R3" ? reviewRefs : runtimeRefsByStageV4[stage];
export const reviewAuthorityPurpose = (owner: AuthorityRef): string | undefined => {
  if (currentReviewOwners.some((ref) => ref === owner)) return "Current Readiness instructions";
  if (owner.startsWith(`${lifecycle}-V`) || owner.startsWith("GW-DOC-WORK-LIFECYCLE-V"))
    return "Pinned artifact and signed execution evidence only. Do not follow earlier stage directions for this review.";
  return undefined;
};
export const mandatoryOrderInstallationRefs = (): readonly AuthorityRef[] =>
  [...new Set([...defaultRuleIds, ...Object.values(runtimeRefsByStageV4).flat(), ...currentReviewOwners])].sort();

export const coalesceAuthorityRanges = (ranges: readonly Range[]): readonly Range[] => {
  const merged: [number, number][] = [];
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const last = merged.at(-1);
    if (last !== undefined && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
};

const exactSpan = (text: string, selector: Selector): Range => {
  const lines = [...text.matchAll(/[^\n]*\n|[^\n]+$/g)];
  const lineText = (line: RegExpMatchArray) => line[0].replace(/\r?\n$/, "");
  const found = lines.flatMap((line, index) => {
    const content = lineText(line);
    const match =
      selector.kind === "heading"
        ? content === selector.exact ||
          (/\.$| $/.test(selector.exact) &&
            content.startsWith(selector.exact) &&
            (selector.exact.endsWith(" ") || content[selector.exact.length] === " "))
        : content.startsWith(selector.exact);
    return match ? [index] : [];
  });
  if (found.length !== 1) throw new TypeError(`missing or ambiguous Order authority selector: ${selector.exact}`);
  const index = found[0]!;
  const start = lines[index]?.index!;
  const depth = selector.kind === "heading" ? /^#+/.exec(lineText(lines[index]!))?.[0].length : 0;
  const listItem = /^(?:\d+\. |- )/.test(lineText(lines[index]!));
  let cursor = index + 1;
  for (; cursor < lines.length; cursor++) {
    const content = lineText(lines[cursor]!);
    if (
      selector.kind === "paragraph"
        ? content.trim() === "" || /^#{1,6} /.test(content) || (listItem && /^(?:\d+\. |- )/.test(content))
        : new RegExp(`^#{1,${depth}} `).test(content)
    )
      break;
  }
  const end = lines[cursor]?.index ?? text.length;
  if (start === end) throw new TypeError("empty Order authority selector");
  const encoder = new TextEncoder();
  return [encoder.encode(text.slice(0, start)).length, encoder.encode(text.slice(0, end)).length];
};

const subtract = (ranges: readonly Range[], excluded: Range): readonly Range[] =>
  ranges.flatMap(([start, end]) => {
    const [a, b] = excluded;
    if (end <= a || start >= b) return [[start, end] as const];
    return [...(start < a ? [[start, a] as const] : []), ...(end > b ? [[b, end] as const] : [])];
  });

export const selectOrderAuthorityRanges = (
  ref: AuthorityRef,
  bytes: Uint8Array,
  retainedOwnerVersion?: AuthorityRef,
): Readonly<{
  ranges: readonly Range[];
  conditional: OrderAuthorityCatalog["entries"][number]["conditional"];
}> => {
  const selectorRef = ref === lifecycle && retainedOwnerVersion === `${lifecycle}-V3` ? retainedOwnerVersion : ref;
  const selected = orderAuthoritySelectors[selectorRef];
  if (selected === undefined || (retainedOwnerVersion !== undefined && selected.ownerVersion !== retainedOwnerVersion))
    throw new TypeError(`Order reference/owner version is not admitted: ${ref}`);
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const ownerLine = `**Versioned concern ID:** \x60${selected.ownerVersion}\x60`;
  if (text.split(/\r?\n/).filter((line) => line.trimEnd() === ownerLine).length !== 1)
    throw new TypeError(`Order authority version header does not match ${selected.ownerVersion}`);
  let ranges = coalesceAuthorityRanges(selected.include.map((selector) => exactSpan(text, selector)));
  for (const exclusion of selected.exclude) {
    const range = exactSpan(text, exclusion);
    if (!ranges.some(([start, end]) => range[0] >= start && range[1] <= end))
      throw new TypeError("Order authority exclusion does not belong to selected material");
    ranges = subtract(ranges, range);
  }
  if (ranges.length === 0) throw new TypeError("empty Order authority projection");
  return {
    ranges,
    conditional: selected.conditional.map((value) => ({
      requiresDefaults: value.requiresDefaults,
      ranges: coalesceAuthorityRanges(value.include.map((selector) => exactSpan(text, selector))),
    })),
  };
};

export const applicableOrderSource = (
  entry: OrderAuthorityCatalog["entries"][number],
  inherited: readonly (typeof defaultRuleIds)[number][],
): NonNullable<ExternalArtifactRef["orderSource"]> => ({
  ...entry.orderSource,
  ranges: coalesceAuthorityRanges([
    ...entry.orderSource.ranges,
    ...entry.conditional
      .filter((value) => value.requiresDefaults.every((id) => inherited.includes(id)))
      .flatMap((value) => value.ranges),
  ]),
});

// Exact declared authority refs for one signed lifecycle output. Named once so
// the daemon producer and the pure selector share one immutable input shape.
export type StageAuthorityDeclarations = Readonly<{
  mandatory: readonly AuthorityRef[];
  explicit: readonly AuthorityRef[];
  projectOnly: readonly AuthorityRef[];
  operationPatterns: readonly RepositoryPattern[];
}>;

export type SignedClosure = Readonly<{
  plan: ArtifactRef;
  r3: ArtifactRef;
  material: readonly ArtifactRef[];
}>;

// Resolve explicit signed membership with the immutable manifest's actual
// pattern/layer law, not a current manifest, working tree or catalog. The
// matcher is the shell's existing deterministic glob rule, injected by the
// daemon composition boundary; core never imports shell or Bun.
export const signedAuthorityMember = (
  manifest: ProjectManifest,
  signed: readonly ArtifactRef[],
  ref: AuthorityRef,
  matcher: (pattern: RepositoryPattern, path: RepositoryPath) => boolean,
): ArtifactRef => {
  const path = manifest.refs[ref];
  const layers =
    path === undefined
      ? []
      : (["p1", "p2", "p3", "p4", "p5", "p6"] as const)
          .filter((layer) => manifest.authority[layer].some((pattern) => matcher(pattern, path)))
          .map(authorityLayerForManifestLayer);
  return selectSignedAuthorityMember(ref, path, layers, signed);
};

export const assertSignedClosureMembers = (
  workItemId: WorkItemId,
  _baselineCommit: GitCommit,
  closure: SignedClosure,
): readonly ArtifactRef[] => {
  const signed = [closure.plan, closure.r3, ...closure.material];
  if (
    closure.plan.role !== "PLAN" ||
    closure.r3.role !== "R3" ||
    closure.plan.workItemId !== workItemId ||
    closure.r3.workItemId !== workItemId ||
    closure.plan.id === closure.r3.id
  ) {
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
    if (
      "repositoryPath" in artifact &&
      artifact.orderSource &&
      (artifact.role !== "GOVERNANCE" ||
        artifact.gitCommit === null ||
        artifact.authorityLayer === null ||
        !["P1", "P3", "P4", "P6"].includes(artifact.authorityLayer))
    ) {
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

// Runtime semantics are pinned by Order-origin versioned membership, not by
// template references or a same-spelled project binding.
export const signedContextUsesV4 = (material: readonly ArtifactRef[]): boolean => {
  const prefix = "GW-DOC-LIFECYCLE-CONTEXT";
  const pins = material
    .filter((a): a is ExternalArtifactRef => "repositoryPath" in a)
    .filter((value) => value.orderSource?.ref === `${prefix}-V3` || value.orderSource?.ref === `${prefix}-V4`);
  if (pins.length !== 1 || pins[0]?.orderSource?.ref !== pins[0]?.orderSource?.ownerVersion)
    throw new TypeError("signed execution lifecycle-context runtime pin is absent or ambiguous");
  return pins[0]?.orderSource?.ref === `${prefix}-V4`;
};

export type SignedPromptSelectionInput = Readonly<{
  baselineCommit: GitCommit;
  workItemId: WorkItemId;
  closure: SignedClosure;
  manifest: ProjectManifest;
  task: ExecutionTask;
  /** The existing shell glob rule, passed at the daemon composition boundary. */
  matcher: (pattern: RepositoryPattern, path: RepositoryPath) => boolean;
  v4?: Readonly<{
    authority: ResolvedProjectAuthority;
    declarations: readonly StageAuthorityDeclarations[];
    baselineTree: readonly CommittedTreeEntry[];
    tasks: readonly ExecutionTask[];
  }>;
}>;

export const comparePromptArtifacts = (left: ArtifactRef, right: ArtifactRef): number => {
  if (!("repositoryPath" in left) || !("repositoryPath" in right)) return compareArtifactSemanticIdentity(left, right);
  if (left.repositoryPath !== right.repositoryPath) return left.repositoryPath < right.repositoryPath ? -1 : 1;
  if (left.role !== right.role) return left.role < right.role ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
};

// The single immutable-baseline pattern closure shared by concern authority,
// gate materialRefs and §40 operation materialRefs. It never expands the
// working tree or the current catalog; a missing or ambiguous signed member
// fails closed exactly as it does for signed gate material.
const signedPatternMembers = (
  manifest: ProjectManifest,
  ordered: readonly ArtifactRef[],
  baselineTree: readonly CommittedTreeEntry[],
  matcher: (pattern: RepositoryPattern, path: RepositoryPath) => boolean,
  pattern: RepositoryPattern,
  concern: boolean,
): readonly ArtifactRef[] => {
  const entries = baselineTree.filter((entry) => matcher(pattern, entry.repositoryPath));
  if (entries.length === 0) throw new TypeError(`signed pattern has no baseline members: ${pattern}`);
  return entries.map((entry) => {
    if (entry.type !== "blob" || (entry.mode !== "100644" && entry.mode !== "100755"))
      throw new TypeError(`signed pattern contains nonregular baseline member: ${entry.repositoryPath}`);
    const layers = projectAuthorityLayers
      .filter((layer) => manifest.authority[layer].some((value) => matcher(value, entry.repositoryPath)))
      .map(authorityLayerForManifestLayer);
    const members = ordered.filter(
      (value) =>
        "repositoryPath" in value &&
        value.orderSource === undefined &&
        value.repositoryPath === entry.repositoryPath &&
        (concern
          ? value.role === "GOVERNANCE" &&
            (value.authorityLayer === null ? layers.length === 0 : layers.includes(value.authorityLayer))
          : value.role === "VERIFICATION_MATERIAL" && value.authorityLayer === null),
    );
    if (members.length !== 1) throw new TypeError(`signed pattern member absent or ambiguous: ${entry.repositoryPath}`);
    return members[0]!;
  });
};

// PLAN/R3 collection and immutable baseline verification select the same
// dependencies. Unselected manifest operations contribute no material.
export const operationMaterialPatterns = (
  manifest: ProjectManifest,
  operationIds: readonly OperationId[],
): readonly RepositoryPattern[] =>
  operationIds.flatMap((id) => {
    const operation = manifest.operations[id];
    if (operation === undefined) throw new TypeError(`unresolved signed operation: ${id}`);
    return operation.materialRefs;
  });

/** §40.3: verify the exact baseline members at sign-off and prompt selection. */
export const signedOperationMaterialMembers = (
  manifest: ProjectManifest,
  task: Pick<ExecutionTask, "operationIds">,
  signed: readonly ArtifactRef[],
  matcher: (pattern: RepositoryPattern, path: RepositoryPath) => boolean,
  baselineTree: readonly CommittedTreeEntry[],
): readonly ArtifactRef[] => {
  const ordered = [...signed].sort(comparePromptArtifacts);
  const members: ArtifactRef[] = [];
  for (const pattern of operationMaterialPatterns(manifest, task.operationIds ?? []))
    members.push(...signedPatternMembers(manifest, ordered, baselineTree, matcher, pattern, false));
  return deduplicateArtifactsPreservingOrder(members);
};

// Pure prompt-payload selector. It consumes only the already-verified signed
// closure and immutable manifest/task facts; it never expands the working tree
// or the current Order catalog, and it never rewrites stored identity. The
// complete closure remains available for protection and verification.
export const selectSignedExecutionPromptMaterial = (input: SignedPromptSelectionInput): readonly ArtifactRef[] => {
  const { workItemId, closure, manifest, task, matcher } = input;
  const signed = assertSignedClosureMembers(workItemId, input.baselineCommit, closure);
  const resolve = (ref: AuthorityRef): ArtifactRef => signedAuthorityMember(manifest, signed, ref, matcher);
  const ordered = [...signed].sort(comparePromptArtifacts);
  const selected: ArtifactRef[] = [];
  const add = (artifact: ArtifactRef): void => {
    selected.push(artifact);
  };

  if (input.v4 !== undefined) {
    const { authority, declarations, baselineTree, tasks } = input.v4;
    const orderMembers = ordered.filter(
      (value): value is ExternalArtifactRef => "repositoryPath" in value && value.orderSource !== undefined,
    );
    const replaced = new Set<AuthorityRef>(authority.overrides.map((rule) => rule.defaultRuleId));
    const catalogRefs = orderMembers
      .map((value) => value.orderSource?.ref)
      .filter((ref): ref is AuthorityRef => ref !== undefined && !replaced.has(ref));
    const mandatory = [
      ...signedV4RuntimeRefs(),
      ...authority.inheritedDefaultRuleIds,
      ...declarations.flatMap((value) => value.mandatory),
    ];
    const explicit = [
      ...Object.values(manifest.stageAuthorityRefs).flatMap((refs) => refs ?? []),
      ...declarations.flatMap((value) => value.explicit),
    ];
    const projectOnly = [
      ...authority.overrides.map((rule) => rule.authorityRef),
      ...authority.extensions.map((rule) => rule.authorityRef),
      ...declarations.flatMap((value) => value.projectOnly),
    ];
    // Retain the original common gate inputs, including material also used
    // by operations. Operation-only inputs belong to their selecting tasks.
    const gatePatterns = Object.values(manifest.verification).flatMap((gate) => gate.materialRefs);
    const common = ordered.filter(
      (value) =>
        value.id !== closure.r3.id &&
        (value.role !== "VERIFICATION_MATERIAL" ||
          gatePatterns.some((pattern) => matcher(pattern, value.repositoryPath))) &&
        (value.role !== "GOVERNANCE" || value.authorityLayer === "P1"),
    );
    const patternMembers = (pattern: RepositoryPattern, concern: boolean): readonly ArtifactRef[] =>
      signedPatternMembers(manifest, ordered, baselineTree, matcher, pattern, concern);
    const selectTask = (candidate: ExecutionTask): ReadonlySet<ArtifactRefId> => {
      const members = [...common];
      const refs = resolveSourceAwareAuthorityRefs(
        authority,
        catalogRefs,
        manifest.refDependencies,
        mandatory,
        [...explicit, ...candidate.authorityRefs, ...candidate.acceptanceRefs],
        projectOnly,
      );
      for (const ref of refs.projectRefs) members.push(resolve(ref));
      for (const ref of refs.orderRefs) {
        const matches = orderMembers.filter((value) => value.orderSource?.ref === ref);
        if (matches.length !== 1) throw new TypeError(`signed Order reference absent or ambiguous: ${ref}`);
        members.push(matches[0]!);
      }
      for (const id of candidate.concernIds) {
        const concern = manifest.concerns[id];
        if (concern === undefined) throw new TypeError(`unresolved signed concern: ${id}`);
        for (const pattern of concern.authority) members.push(...patternMembers(pattern, true));
      }
      for (const id of candidate.gateIds) {
        const gate = manifest.verification[id];
        if (gate === undefined) throw new TypeError(`unresolved signed gate: ${id}`);
        for (const pattern of gate.materialRefs) members.push(...patternMembers(pattern, false));
      }
      // §40.3: operation materialRefs are freshness/evidence-only dependencies
      // of the exact signed task. Resolve them through the same immutable
      // baseline closure as gate material so operation-only drift is selected.
      members.push(...signedOperationMaterialMembers(manifest, candidate, signed, matcher, baselineTree));
      return new Set(members.map((value) => value.id));
    };
    const own = selectTask(task);
    const siblingOnly = new Set(
      tasks.filter((candidate) => candidate.id !== task.id).flatMap((candidate) => [...selectTask(candidate)]),
    );
    // Retain unknown provenance conservatively; omit only proved sibling-only
    // members. This is the single final ordered V4 projection.
    return deduplicateArtifactsPreservingOrder(
      ordered.filter((value) => value.id !== closure.r3.id && (own.has(value.id) || !siblingOnly.has(value.id))),
    );
  }

  // Whole signed lifecycle outputs. R3 is the approval root, not injected
  // merely for membership.
  for (const role of ["R1", "R2", "DESIGN", "PLAN"] as const) {
    for (const artifact of ordered.filter((value) => value.role === role)) add(artifact);
  }

  // The signed manifest and every admitted stage's signed stage refs.
  for (const artifact of ordered.filter((value) => value.role === "PROJECT_MANIFEST")) add(artifact);
  for (const stage of ["R1", "R2", "DESIGN", "PLAN", "R3"] as const) {
    for (const ref of manifest.stageAuthorityRefs[stage] ?? []) add(resolve(ref));
  }

  // Conservative common set: every signed P1 governance member, including
  // repository instructions (AGENTS.md) and inherited/override/extension law.
  for (const artifact of ordered.filter((value) => value.role === "GOVERNANCE" && value.authorityLayer === "P1"))
    add(artifact);

  // The exact task's authority declarations. Missing or ambiguous membership
  // fails closed in signedAuthorityMember/selectSignedAuthorityMember.
  for (const ref of [...task.authorityRefs, ...task.acceptanceRefs]) add(resolve(ref));

  // Applicable concern authority: match immutable manifest patterns against
  // signed project governance paths only, never a current-tree expansion.
  const projectGovernance = ordered.filter(
    (value): value is ExternalArtifactRef => value.role === "GOVERNANCE" && value.orderSource === undefined,
  );
  for (const concernId of task.concernIds) {
    const concern = manifest.concerns[concernId];
    if (concern === undefined) throw new TypeError(`signed task references unresolved concern: ${concernId}`);
    for (const pattern of concern.authority) {
      const matches = projectGovernance.filter((value) => matcher(pattern, value.repositoryPath));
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
      const matches = ordered.filter(
        (value) =>
          "repositoryPath" in value && value.orderSource === undefined && matcher(pattern, value.repositoryPath),
      );
      if (matches.length === 0) throw new TypeError(`signed gate material is absent from verified closure: ${gateId}`);
      for (const match of matches) add(match);
    }
  }

  return deduplicateArtifactsPreservingOrder(selected);
};
