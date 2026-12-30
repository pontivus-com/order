# Order P6 canonical contracts

**Status:** Binding P6 contract standard
**Canonical concern ID:** `GW-DOC-CANONICAL-CONTRACTS`  
**Versioned concern ID:** `GW-DOC-CANONICAL-CONTRACTS-V4`

## 1. Purpose

**Stable P6 authority reference:** `GW-P6-V1-CONTRACTS` — the complete binding v1 contract set in this document.

This document owns the repository's exact v1 P6 contracts for canonical semantic data, the productive project manifest, the P7 machine-readable task block, SQLite persistence and local HTTP transport.


### 1.1 Product-identity contract

Public product identity is owned by `GW-DOC-PRODUCT-IDENTITY-V1`; live installation/process namespace and bounded predecessor migration are realized by `GW-DOC-TECHNICAL-ARCHITECTURE`, while this document owns the exact P6 names and contracts declared below.

The Order cutover is complete for the productive runtime. Current productive contracts use only:

- project manifest: `pontivus-order.toml`;
- executable task fence for newly authored productive plans: `order-tasks`;
- state override: `PONTIVUS_ORDER_STATE_ROOT`;
- database filename: `order.sqlite3`;
- exact Order config/runtime identities declared by this P6 contract and realized by `GW-DOC-TECHNICAL-ARCHITECTURE`.

The productive runtime does not retain Gateweft aliases or fallback readers. Gateweft naming is permitted only in historical provenance and the installer-owned, one-way migration boundary for the immediately preceding supported beta.

Stable `GW-*` authority identifiers, semantic schema meaning, WorkItem/lifecycle state, task semantics, authority-map meaning and database semantic schema are unchanged by the namespace transition.

This document does not redefine lifecycle meaning, validation semantics or authority precedence. Those remain owned by [GW-DOC-WORK-LIFECYCLE](../requirements/work-lifecycle.md), [GW-DOC-VALIDATION-STANDARD-V1](../requirements/validation-standard.md), [GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1](../governance/systems-governance.md) and [GW-DOC-LIFECYCLE-CONTEXT](../requirements/lifecycle-context.md).

There are no DTO/domain/persistence copies. One canonical schema owns each semantic type.

## 2. Canonical schema rule

Each canonical semantic type is declared once as a Zod schema in the v1 canonical owner `src/core/contracts.ts`.

The TypeScript type is inferred from that schema.

```ts
export const WorkItemSchema = z.strictObject({ /* exact fields below */ });
export type WorkItem = z.infer<typeof WorkItemSchema>;
```

Every canonical object schema uses `z.strictObject(...)` or an exactly equivalent strict composition; strip/passthrough object modes are forbidden for canonical ingress. Every external config/HTTP/provider/persistence ingress uses the owning canonical schema's `safeParse` (or the same schema's throwing parse at a shell boundary that converts failure to the required stable error) and only the parsed value enters the functional core.

Do not separately hand-author a domain interface, persistence interface, HTTP response interface, UI model or mapper between equivalent shapes.

Unknown fields fail ingress validation. Canonical JSON uses camelCase keys and UTF-8.

## 3. Scalar formats

Order-generated ids use a fixed prefix plus UUIDv4:

- Work item: `work_<uuid>`;
- Artifact ref: `artifact_<uuid>`;
- Approval: `approval_<uuid>`;
- Execution task: `task_<uuid>`;
- Run: `run_<uuid>`;
- Run event: `event_<uuid>`;
- Candidate review event: `review_<uuid>` (distinct canonical CandidateReviewEventId; §38);

Other scalar contracts:

```ts
type ProjectId = string;       // [a-z0-9][a-z0-9._-]*
type ConcernId = string;       // same grammar as ProjectId
type GateId = string;          // same grammar as ProjectId
type AuthorityRef = string;    // project-owned stable requirement/ADR/spec id
type RepositoryPath = string;     // normalized POSIX literal relative path; no glob chars, "..", or absolute paths
type RepositoryPattern = string;  // normalized POSIX Bun.Glob pattern over repository-relative paths; no ".." or absolute patterns
type GitCommit = string;       // full 40-char lowercase hex commit
type Sha256 = `sha256:${string}`; // exactly 64 lowercase hex chars after prefix
type IsoDateTime = string;     // exactly YYYY-MM-DDTHH:mm:ss.sssZ
```

Parsers enforce the comments above at ingress.

`IsoDateTime` is the deliberate Order subset of RFC 3339 grounded in [GW-DOC-EXTERNAL-FACTS §12.1](../references/external-facts.md): exactly 24 ASCII characters matching `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/`. Ingress additionally requires `Date.parse(value)` to be finite and `new Date(Date.parse(value)).toISOString() === value`. Generation calls `new Date(epochMillis).toISOString()` and rejects any result that does not match the 24-character grammar. Offsets, lowercase `t/z`, variable fractional precision, extended years and leap-second spellings are not canonical Order values.

Order-generated UUID identifiers use the platform `crypto.randomUUID()` UUIDv4 operation and prepend the canonical prefix. No UUID package is permitted.

One shell helper owns every Order authentication/provider secret and one-time connect token:

```ts
const secureTokenHex = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
};
```

`secureTokenHex()` always returns exactly 64 lowercase hexadecimal characters representing 256 CSPRNG bits. `Math.random`, timestamp-derived values, UUIDs, hashes of predictable inputs and third-party token generators are forbidden for these secrets/tokens.

One shell byte-hash function and one explicit UTF-8 adapter own every Order SHA-256 operation:

```ts
const utf8 = new TextEncoder();

const sha256Hex = (bytes: Uint8Array): string => {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(bytes);
  return hasher.digest("hex");
};

const sha256TextHex = (text: string): string =>
  sha256Hex(utf8.encode(text));
```

Exact repository-file identity passes the exact file bytes to `sha256Hex`. Canonical JSON and any other textual identity pass the exact canonical string to `sha256TextHex`. No hash call relies on an implicit string encoding. The canonical `Sha256` value is `sha256:${hex}`. `Bun.hash` is forbidden for canonical identity because it is non-cryptographic. The underlying UUID/CSPRNG/UTF-8/hash capability facts are grounded in [GW-DOC-EXTERNAL-FACTS](../references/external-facts.md).

## 4. WorkItem

```ts
type WorkStage =
  | "IDEA"
  | "R1"
  | "R2"
  | "DESIGN"
  | "PLAN"
  | "R3"
  | "AWAITING_SIGNOFF"
  | "EXECUTION"
  | "AWAITING_ACCEPTANCE"
  | "COMPLETE";

type WorkStatus = "ACTIVE" | "BLOCKED" | "COMPLETE";

type WorkOutcome =
  | "DISPROVEN"
  | "DUPLICATE"
  | "ALREADY_SATISFIED"
  | "INVESTIGATION_COMPLETE"
  | "AUDIT_COMPLETE"
  | "CANDIDATE_DONE";

type WorkItem = Readonly<{
  id: WorkItemId;
  projectId: ProjectId;
  repositoryRoot: string;
  title: string;
  origin: string;
  schemaId: WorkItemSchemaId;
  sourcePath: WorkItemSourcePath;
  sourceSha256: Sha256;
  derivedFromWorkItemId: WorkItemId | null;
  stage: WorkStage;
  status: WorkStatus;
  outcome: WorkOutcome | null;
  concernIds: readonly ConcernId[];
  archived: boolean;
  createdAt: IsoDateTime;
}>;
```

Invariants:

- `EXECUTION`, `AWAITING_ACCEPTANCE` and `COMPLETE` are WorkItem aggregate phases; AWAITING_ACCEPTANCE is the automatic QA settlement boundary; post-signoff task execution remains owned by `ExecutionTask` and [GW-DOC-VALIDATION-STANDARD-V1](../requirements/validation-standard.md);
- `status === "COMPLETE"` iff `stage === "COMPLETE"`;
- `outcome !== null` only when complete;
- IDEA is ACTIVE; pre-signoff owners including AWAITING_SIGNOFF are ACTIVE or BLOCKED with no current Approval; EXECUTION and AWAITING_ACCEPTANCE are ACTIVE or BLOCKED with exactly one current Approval. Nonterminal outcome is null; COMPLETE has its exact admitted terminal outcome. Entry and blocker evidence follows §§10/21;
- sign-off moves the WorkItem to `EXECUTION`;
- `WAITING_FOR_INPUT` is a Run status, never a WorkItem state;
- blocked work retains the owning stage;
- `kind` is never persisted beside `schemaId`; it is derived through the canonical WorkItem schema catalog;
- `sourcePath`, `sourceSha256`, `schemaId`, `derivedFromWorkItemId`, title/project/concerns and stable id are projections of the currently reconciled portable source, not independent authority;
- `archived` is the projection of the deterministic repository-native archive marker defined in §34; it is not lifecycle state and is not sourced from Work request Markdown;
- new R1 completion follows the schema/kind policy and exact human decision in §11.1; retained terminal WorkOutcomes/RunEvents remain readable with their original identities;
- provider questions, proposed outcomes and conformance results, and retained block events, describe the assistance Run, never select or block the human authoring phase (§11.1);
- the closed derived workflow-state language owned by `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2` is **not persisted on WorkItem**. Reach, interaction, proposal-decision, currentness, recovery, observation-coherence, current-attention and rail-marker values remain pure projections over canonical facts.

## 5. ArtifactRef

Current source-purpose binding concern: `GW-SPEC-ORDER-SOURCE-BINDING` (§5 and §14).
```ts
type AuthorityLayer =
  | "P0" | "P1" | "P2" | "P3" | "P4"
  | "P5" | "P6" | "P7" | "P8";

type ArtifactRole =
  | "R1"
  | "R2"
  | "DESIGN"
  | "PLAN"
  | "R3"
  | "GOVERNANCE"
  | "PROJECT_MANIFEST"
  | "VERIFICATION_MATERIAL";

type ArtifactRef = Readonly<{
  id: ArtifactRefId;
  workItemId: WorkItemId;
  repositoryPath: RepositoryPath;
  role: ArtifactRole;
  authorityLayer: AuthorityLayer | null;
  sha256: Sha256;
  gitCommit: GitCommit | null;
  orderSource?: Readonly<{ ref: AuthorityRef; ownerVersion: AuthorityRef; ranges: readonly (readonly [number, number])[] }>;
}>;
```

An ArtifactRef identifies a file snapshot for one WorkItem; project identity is derived from that WorkItem. It does not copy artifact content.

ArtifactRef rows are immutable. A changed file produces a new ArtifactRef. Persist only snapshots participating in a durable stage output, dependency, proposal/adoption, approval or verification binding. Incidental context reads remain ephemeral. Register a distinct new output per §11.2 member without rewriting signed or historical material.

For an adopted or inspected uncommitted pre-signoff file, `gitCommit` is null. Such an ArtifactRef may participate in pre-signoff context/conformance but cannot be used by Approval.

Absence of `orderSource` preserves the exact seven-field project ArtifactRef representation; null or explicit undefined is not an alternate encoding. Presence requires GOVERNANCE, a non-null admitted P1/P3/P4/P6 layer and non-null exact Order source commit. `repositoryPath` identifies the exact Order source file, `sha256` hashes its complete bytes, and ranges are sorted, nonempty, coalesced half-open UTF-8 byte ranges on code-point boundaries. `ref` is the exact selected logical reference and `ownerVersion` its versioned canonical document owner. Each selected ref has one material identity; duplicate semantic identities with contradictory material are invalid. Source admission proves the catalog, owner mapping, exact bytes and ranges. Order material retains its admitted independent source commit and exact bytes.

## 6. Approval

Current signed execution concern: `GW-SPEC-ORDER-SIGNED-EXECUTION` (§6–7, §13–14, §36.4 and §37.4–37.8).
```ts
type Approval = Readonly<{
  id: ApprovalId;
  workItemId: WorkItemId;
  baselineCommit: GitCommit;
  packageHash: Sha256;
  planArtifactRefId: ArtifactRefId;
  r3ArtifactRefId: ArtifactRefId;
  sourceSha256: Sha256;
  approvedBy: string;
  approvedAt: IsoDateTime;
}>;
```

Approval is immutable.

The pre-sign-off browser reads one computed canonical projection; it is not persisted and does not duplicate Approval state:

```ts
type SignoffPackage = Readonly<{
  baselineCommit: GitCommit;
  packageHash: Sha256;
  sourceSha256: Sha256;
  taskBlock: SignedTaskBlock;
}>;
```

`SignoffPackage` is derived from the same current R3 closure and canonical package hash used by the sign-off command. It exists only to let the operator inspect the exact baseline/hash/task records that will be submitted back as `expectedPackageHash`.

After §11.2 settlement each member replaces its prior current owner output and invalidates dependent older R3 review material. A separately accepted R3 proposal with unfinished §11 publication remains pending **physical settlement**, not a new phase decision or automatically `STALE_AUTHORITY`. Read-only sign-off observation reports the conflict until the original intent reconciles. A signable package exists only after current R3 acceptance, complete receipt-specific material closure and matching committed baseline. §6 computes its new hash. Historical approvals, artifacts and hashes stay immutable. §18 re-proves the current package before sign-off.

For signed document inspection, the exact Approval owns PLAN/R3 roots and their complete transitive material closure, without duplicate IDs; criterion membership is the exact signed task/reference member. At a preapproval authoring position there is no current Approval. EXECUTION/QA requires its exact latest Approval, including while delivery is paused; absence is inconsistent, not unsigned fallback. COMPLETE retains provenance only: current candidate completion requires VERIFIED; retained ACCEPT and historical completions keep original meaning. A current R1 terminal WorkItemDecision, or an independently proved retained R1 completion/pass, has no current Approval despite older Approval/task history. Execution-origin completion requires the exact Approval's full signed task membership and successful §7 aggregate with matching stored outcome, including all-no-op. Never infer origin from outcome, task count or historical reach. Missing/contradictory completion proof fails through the typed observation boundary. Historical membership retains every Approval independently of currentness/task count; explicit history uses exact same-WorkItem ApprovalId. Source remains separately bound by sourceSha256.

Approval query realization: A read-only current Approval query returns the existing `Approval | null`; a read-only Approval history query returns the existing `Approval[]` in canonical approvedAt/id order; a read-only exact Approval artifact query returns the existing `ArtifactRef[]` consisting of its PLAN and R3 roots plus their complete signed transitive material closure, with no duplicate IDs. Its criterion-filtered observation under §§18/38.1 returns the same canonical ArtifactRef array restricted to the exact signed task/reference member. These are existing canonical carriers, not a new aggregate, DTO or persisted membership index.

The signed package reuses the existing conformance dependency graph instead of copying authority into Approval fields. The originating WorkItem source is bound separately by exact source SHA-256 because it is not a repository ArtifactRef. New v2 approvals require non-null `sourceSha256`; preserved v1 approvals remain null-bound historical provenance and cannot authorize v2 execution.

Before sign-off rematerialize only project material against the target Git baseline; independent Order material retains its admitted source commit and exact bytes.

At sign-off Order requires:

- `planArtifactRefId` is the one signed `PLAN` ArtifactRef for the WorkItem at `baselineCommit`;
- `r3ArtifactRefId` is the exact human-reviewed R3 ArtifactRef whose mechanically proved package dependency closure includes that PLAN and every required current authority, project-manifest and verification-material member; no AI conformance event establishes or gates this package;
- every project ArtifactRef in that transitive closure has non-null `gitCommit === baselineCommit` and matching bytes; every Order ArtifactRef instead has its verified independent Order source commit and retained exact bytes;
- the current validated WorkItem source SHA-256 equals `SignoffPackage.sourceSha256`;
- the PLAN contains exactly one valid canonical `order-tasks` block.

`packageHash` is SHA-256 of canonical JSON over:

```ts
{
  workItemId,
  baselineCommit,
  sourceSha256,
  plan: {
    repositoryPath: plan.repositoryPath,
    role: plan.role,
    authorityLayer: plan.authorityLayer,
    sha256: plan.sha256,
  },
  r3: {
    repositoryPath: r3.repositoryPath,
    role: r3.role,
    authorityLayer: r3.authorityLayer,
    sha256: r3.sha256,
  },
  materialArtifacts: transitiveDependenciesExcludingPlanAndR3
    .sort(bySourceSemanticIdentity)
    .map(signedArtifactIdentity),
}
```

The PLAN and R3 roots are represented only by the dedicated `plan`/`r3` entries above; `materialArtifacts` contains their transitive material dependencies and excludes those two roots. Generated ArtifactRef ids, WorkItem foreign keys and dependency-edge row identities are deliberately excluded from package identity: they are persistence identities, not project authority. Sign-off requires no duplicate semantic source identity. Project identity is the existing `(repositoryPath, role, authorityLayer)` with exactly its existing four-field projection `{repositoryPath,role,authorityLayer,sha256}`; Order identity is `("ORDER", ref, role, authorityLayer)` and its signed projection adds `orderSource` and `gitCommit` to those four fields. Sort project material in the unchanged lexical path/role/layer order, then Order material by ref/role/layer. PLAN/R3, manifest and verification material are project-only. All-project historical packages retain byte-identical canonical JSON. Dependency membership must distinguish source and complete material identity.

No separate task-block hash, project-manifest pointer, validation copy, minimum-change copy or material-artifact list is persisted on Approval.

The PLAN bytes already bind the exact task definitions, including `gateIds`, `scope`, `exclusions` and `changeSurface`; the transitive dependency closure determines the material `pontivus-order.toml`, governance and verification source set that informed readiness, while the hash binds that set by semantic identity and bytes rather than by database row identity.

One pure `canonicalJson(value)` function owns every Order canonical-JSON identity. Its algorithm is exact:

1. accepted values are `null`, booleans, strings, finite JSON numbers, arrays of accepted values, and plain objects whose enumerable own string-keyed properties contain accepted values;
2. `undefined`, non-finite numbers, bigint, functions, symbols, Date/Map/Set/class instances, symbol-keyed data and cyclic values are rejected;
3. `null`, booleans, finite numbers and strings are emitted with `JSON.stringify(value)`; if that does not return a string, canonicalization fails;
4. arrays preserve semantic order and emit `[${elements.map(canonicalJson).join(",")}]`;
5. object keys are `Object.keys(value).sort()` using JavaScript's default UTF-16 code-unit ordering; emit each entry directly as `${JSON.stringify(key)}:${canonicalJson(value[key])}` between `{` and `}`;
6. no whitespace or trailing newline is emitted;
7. the final string is encoded as UTF-8 only when bytes are required for hashing/persistence.

The function never constructs a newly sorted object and then relies on ordinary property enumeration order. Array sorting happens only at the semantic owner before canonicalization when that specific contract declares an array order-insensitive; canonicalization itself never reorders arrays. The `JSON.stringify` primitive behavior relied upon here is grounded in [GW-DOC-EXTERNAL-FACTS §12.2](../references/external-facts.md).

Approval freshness is computed, not stored; no mutable `isStale` field exists.

At V0/V1 Order re-resolves the current source-aware material set using exact selection purpose, project manifest, authority/precedence, concern applicability, the admitted Order catalog and signed verification bindings. It compares the current set to the signed PLAN/R3 closure by the semantic identity above and complete current material projection. Current Order projection omits only `gitCommit`; changes to ref, ownerVersion, path, hash or ranges are material. Full-file hash intentionally detects changes outside selected ranges. Origin changes are material even if bytes match. Do not recompute old Approval or context hashes.

Freshness fails with `APPROVAL_STALE` when any signed material source changes bytes, disappears, changes semantic role/layer, when current resolution adds/removes a material authority, project-manifest or verification-material source, or when the current validated WorkItem source cannot be proven equal to the non-null source hash bound into the v2 approval. PLAN and R3 root paths/bytes are included in this comparison. A null-bound historical v1 approval is always non-executable under v2.

The current repository commit id is not itself a freshness input: an unrelated commit that leaves the resolved material set and all signed bytes unchanged does not stale approval. `baselineCommit` remains the immutable execution baseline used for isolated workspaces. Freshness comparison does not create or persist replacement ArtifactRefs merely to compare current bytes.

The P4 Workbench `MaterialCurrentness` projection consumes this canonical freshness result. It does not add an `isStale`, currentness or rail-status field to Approval/WorkItem/ArtifactRef. A consumer that cannot prove currentness must use the existing typed stale/precondition/diagnostic boundary rather than infer CURRENT from artifact existence.

## 7. ExecutionTask

```ts
type ExecutionTaskState =
  | "TODO"
  | "RUNNING"
  | "CANDIDATE_DONE"
  | "ALREADY_SATISFIED"
  | "BLOCKED";

type ExecutionTask = Readonly<{
  id: ExecutionTaskId;
  approvalId: ApprovalId;
  planTaskId: string;
  objective: string;
  dependsOn: readonly ExecutionTaskId[];
  scope: readonly RepositoryPattern[];
  exclusions: readonly RepositoryPattern[];
  acceptanceRefs: readonly AuthorityRef[];
  changeSurface: readonly RepositoryPath[];
  gateIds: readonly GateId[];
  operationIds?: readonly OperationId[];
  criterionProofs?: readonly CriterionProofBinding[];
  authorityRefs: readonly AuthorityRef[];
  concernIds: readonly ConcernId[];
  state: ExecutionTaskState;
}>;
```

Task content other than `state` is immutable after materialization. `operationIds` and `criterionProofs` are additive optional fields owned by §40; historical tasks without them keep original semantics and gain no operation capability.

`scope` plus `exclusions` is the signed task's hard repository-reach boundary. `changeSurface` contains the exact literal `RepositoryPath` values forecast by PLAN as the expected physical implementation surface; it is immutable signed review material, but it is **not** an exhaustive physical-path whitelist.

Every `changeSurface` value must be admitted by at least one `scope` pattern, admitted by no `exclusions` pattern, be unique, be disjoint from the project-origin material authority/project-manifest/verification sources in the Approval closure, and have a final path segment other than `AGENTS.md`. The instruction-path prohibition is existence-independent: a signed task cannot authorize creation of a new `AGENTS.md` merely because the path did not exist when the Approval was materialized. A worker never mutates the authority that authorizes its own execution.

A candidate path absent from `changeSurface` is not automatically a `SCOPE_BREACH`. It remains admissible only when all of the following hold:

- the path is admitted by signed `scope` and by no signed exclusion;
- it is not project-origin signed authority, project-manifest, verification-authority or repository-instruction material;
- the implementation/reviewer evidence proves the path is the **minimum same-layer physical decomposition required solely to preserve an already-approved responsibility/effect boundary**;
- canonical semantic ownership, public contracts, state meaning, dependency direction and authorized behavior are unchanged;
- V5 architecture/governance gates cover the resulting production module and pass;
- V4/V6 positively prove the variance is architecture-preserving and minimum-sufficient.

The signed `changeSurface` remains the comparison forecast in that case; Order records the actual changed paths in candidate evidence rather than mutating the task. A changed path outside signed `scope`, inside an exclusion, or representing a new/changed semantic owner, public contract, state model, effect boundary, dependency direction/external dependency, validation contract or authorized behavior is not architecture-preserving variance and returns through the existing `SCOPE_BREACH` / `GOVERNANCE_BREACH` / `SPEC_INVALID` ownership rules as applicable.

A post-signoff task remains `RUNNING` through implementation and V2-V7 validation; validation progress belongs to its Run/RunEvents and does not create another task state.

`CANDIDATE_DONE` and `ALREADY_SATISFIED` are successful dependency-satisfying terminal task states. `BLOCKED` is not.

Dependencies reference tasks in the same Approval. They control eligibility only. Every execution Run still starts from `Approval.baselineCommit`; Order does not merge or promote a successful dependency workspace into a later task's baseline. Therefore a downstream task must be independently executable from the approval baseline and must not require upstream candidate bytes. Cumulative repository changes that require one another are represented as ordered implementation steps inside one signed task.

The owning WorkItem is derived through `approvalId`; ExecutionTask does not duplicate `workItemId`.

Aggregate completion rules:

- a dependency is satisfied only when its task state is `CANDIDATE_DONE` or `ALREADY_SATISFIED`;
- when every task under current Approval succeeds, exact all-no-op proof completes; otherwise enter AWAITING_ACCEPTANCE/ACTIVE/null with atomic OPENED or REVIEW_COMPLETED under §38;
- if every task is `ALREADY_SATISFIED` with exact admitted no-op proof, WorkItem outcome is `ALREADY_SATISFIED`;
- otherwise outcome remains null until exact coordinator VERIFIED atomically sets COMPLETE/COMPLETE/CANDIDATE_DONE (retained historical ACCEPT remains immutable);
- a `BLOCKED` task never counts as completion.

## 8. Run

```ts
type RunMode = "INTERACTIVE" | "UNATTENDED";
type RunRole = "STAGE" | "BUILDER" | "REVIEWER" | "REMEDIATOR";

type RunStatus =
  | "RUNNING"
  | "WAITING_FOR_INPUT"
  | "COMPLETED"
  | "BLOCKED"
  | "FAILED"
  | "CANCELLED";

type ValidationClassification =
  | "TEST_FAILURE"
  | "REVIEW_FAILURE"
  | "SPEC_INVALID"
  | "APPROVAL_STALE"
  | "SCOPE_BREACH"
  | "GOVERNANCE_BREACH"
  | "CHANGE_BLOAT"
  | "ENVIRONMENT_BLOCKED"
  | "PROVIDER_FAILURE"
  | "ALREADY_SATISFIED";

type RunTerminalClassification =
  | ValidationClassification
  | "PRECONDITION_FAILED"
  | "BLOCKED_FOR_REANALYSIS"
  | "COORDINATOR_INTERRUPTED"
  | "CANDIDATE_DONE";

type Run = Readonly<{
  id: RunId;
  workItemId: WorkItemId;
  executionTaskId: ExecutionTaskId | null;
  stage: WorkStage;
  mode: RunMode;
  role: RunRole;
  triggerEventId: RunEventId | null;
  status: RunStatus;
  attempt: number;
  baselineCommit: GitCommit;
  contextHash: Sha256;
  providerSessionId: string | null;
  terminalClassification: RunTerminalClassification | null;
  startedAt: IsoDateTime;
  endedAt: IsoDateTime | null;
}>;
```

Rules:

- pre-signoff interactive Runs use `role = STAGE`, have no ExecutionTask, `triggerEventId = null`, and operate at their owning lifecycle stage;
- post-signoff Runs use `stage = EXECUTION`, reference an ExecutionTask and have role `BUILDER`, `REVIEWER` or `REMEDIATOR`;
- `BUILDER.triggerEventId = null`; `REVIEWER.triggerEventId` identifies exact CANDIDATE_STATE_RECORDED or prior CANDIDATE_RECORDED for admitted QA submission linked by REVIEW_STARTED; `REMEDIATOR.triggerEventId` identifies the exact repairable `VALIDATION_FAILED`/`REVIEW_FAILED` event it is authorized to correct;
- the candidate parent of a REMEDIATOR is derived through the triggering failure Run's reviewer trigger; it is not copied into another field;
- `WAITING_FOR_INPUT` is valid only for `INTERACTIVE/STAGE`;
- `providerSessionId` is the currently active OpenCode session pointer, never workflow authority;
- every post-signoff Run has its own derived workspace `<order-state>/workspaces/<runId>/` and fresh checkout at the Approval baseline; candidate state crosses Runs only through evidence replay;
- `contextHash` changes only through controlled re-resolution and requires provider-session replacement before the next productive prompt; QA-linked post-signoff Runs bind the exact immutable submission/report/retest input under §38.3 before admission, and must reconstruct that same input from admitted lineage before invoking the provider;
- terminal statuses require `endedAt`.

`attempt` is a durable Run ordinal, not a retry budget: post-signoff it is one plus the maximum prior Run attempt for the ExecutionTask; pre-signoff it is one plus the maximum prior attempt for the WorkItem/stage. Retry entitlement is computed from Run history under §21 rather than persisted as another counter.

## 9. EvidenceRef

`EvidenceRef` is a nested immutable value inside RunEvents, not a top-level semantic owner.

```ts
type EvidencePath = string;

type EvidenceRef = Readonly<{
  relativePath: EvidencePath;
  sha256: Sha256;
  mediaType: string;
}>;
```

`EvidencePath` is a non-empty normalized POSIX relative path with no absolute form, `..` segment, NUL or backslash ambiguity. It is relative to the producing Run evidence directory and may not escape it.

Before a RunEvent referencing evidence is persisted, Order proves the destination is beneath `<order-state>/evidence/<runId>/`, rejects symlinks/non-regular files, writes the exact bytes, reads them back and verifies the recorded SHA-256. A referenced evidence file is immutable. v1 adds no evidence table or automatic retention subsystem.

## 10. RunEvent

```ts
type RunEvent = Readonly<{
  id: RunEventId;
  runId: RunId;
  sequence: number;
  occurredAt: IsoDateTime;
  event: RunEventPayload;
}>;

type HumanInputCategory =
  | "INFORMATION"
  | "EVIDENCE"
  | "STAGE_CHOICE"
  | "AUTHORITY_DECISION"
  | "AUTHORITY_CONFLICT";

type ProposalDisposition = "ADOPTED" | "REJECTED";

type ValidationStage = "V0" | "V1" | "V2" | "V3" | "V4" | "V5" | "V6" | "V7";

type StageCompletion =
  | {
      stage: "R1";
      outcome:
        | "CONFIRMED"
        | "DISPROVEN"
        | "DUPLICATE"
        | "ALREADY_SATISFIED"
        | "INVESTIGATION_COMPLETE"
        | "AUDIT_COMPLETE";
    }
  | { stage: "R2"; outcome: "ACCEPTED" }
  | { stage: "DESIGN"; outcome: "ACCEPTED" }
  | { stage: "PLAN"; outcome: "ACCEPTED" }
  | {
      stage: "R3";
      outcome:
        | "READY_FOR_SIGNOFF"
        | "RETURN_TO_RESEARCH"
        | "RETURN_TO_REQUIREMENTS"
        | "RETURN_TO_DESIGN"
        | "RETURN_TO_PLAN";
    };

// StageCompletion retains the historical union for persisted evidence. For a newly
// admitted CHANGE/DEFECT R1 decision, only CONFIRMED is a valid successful outcome;
// the legacy negative R1 values do not create prospective dismissal authority.
// Retained RunEvent decision encoding; current commands use HumanStageDecision below.
type StageDecision =
  | {
      tag: "ACCEPT";
      outcomeEventId: RunEventId;
      target: { tag: "PROPOSAL"; proposalEventId: RunEventId } | { tag: "ARTIFACT"; artifactRefId: ArtifactRefId };
    }
  | { tag: "RETURN"; returnTo: "R1" | "R2" | "DESIGN" | "PLAN" | "R3"; reason: string };

type HumanStageDecision =
  | { tag: "START_RESEARCH" }
  | { tag: "ACCEPT"; completion: StageCompletion; target: { tag: "PROPOSAL"; proposalEventId: RunEventId } | { tag: "ARTIFACT"; artifactRefId: ArtifactRefId } }
  | { tag: "RETURN"; returnTo: "R1" | "R2" | "DESIGN" | "PLAN" | "R3"; reason: string };

type WorkItemDecision = Readonly<{
  id: RunEventId;
  workItemId: WorkItemId;
  sequence: number;
  occurredAt: IsoDateTime;
  sourceSha256: Sha256;
  event:
    | {
        tag: "STAGE_DECISION_RECORDED";
        owningStage: Exclude<WorkStage, "COMPLETE">;
        decision: HumanStageDecision;
        stageRunEntry?: true; // present only on new preapproval decisions selecting R1/R2/DESIGN/PLAN/R3
      }
    | { tag: "HISTORICAL_EVIDENCE"; runId: RunId; evidence: readonly EvidenceRef[] } // offline conversion only, nonempty and inert
    | {
        tag: "READINESS_REPAIR_RECORDED"; // §11.2; append-only human repair receipt, never provider-emittable
        proposalEventId: RunEventId;
        consentEventId: RunEventId;
        revisionSha256: Sha256;
        members: readonly { owner: UpstreamReturnStage; artifactRefId: ArtifactRefId; postimageSha256: Sha256; revalidate?: true }[];
      };
}>;

type AgentActivityCategory =
  | "PREPARING_CONTEXT"
  | "READING"
  | "SEARCHING"
  | "EDITING"
  | "RUNNING_CHECKS"
  | "REVIEWING_RESULTS"
  | "RETRYING"
  | "WAITING_EXTERNAL";

type StageEntryCause =
  | { tag: "CONFORMANCE"; completionEventId: RunEventId; conformanceEventId: RunEventId }
  | { tag: "CONFORMANCE_RETURN"; failureEventId: RunEventId; evidence: readonly EvidenceRef[] }
  | { tag: "RETURN"; decisionEventId: RunEventId }
  | { tag: "SOURCE_CHANGED"; priorSourceSha256: Sha256; sourceSha256: Sha256; saveRequestEventId: RunEventId | null }
  | { tag: "ARTIFACT_CHANGED"; priorArtifactRefId: ArtifactRefId; artifactRefId: ArtifactRefId; saveRequestEventId: RunEventId | null }
  | { tag: "AUTHORITY_CHANGED"; dispositionEventId: RunEventId | null; evidence: readonly EvidenceRef[] }
  | { tag: "SIGNED_RETURN"; approvalId: ApprovalId; reason: "SPEC_INVALID" | "SCOPE_BREACH" | "GOVERNANCE_BREACH" | "BLOCKED_FOR_REANALYSIS" | "APPROVAL_STALE" | "EXHAUSTED_ENTITLEMENT" | "CANDIDATE_PROOF_UNAVAILABLE" | "NO_OP_CHALLENGE" | "SOURCE_AUTHORITY_CHANGED"; controllingRunEventId: RunEventId | null; candidateReviewEventId: CandidateReviewEventId | null; evidence: readonly EvidenceRef[] };

type StageContinuationOperation =
  | { tag: "ENTRY"; entryEventId: RunEventId }
  | { tag: "ACCEPT"; decisionEventId: RunEventId }
  | { tag: "LINKED"; predecessorRunId: RunId; predecessorEventId: RunEventId };

// Request capture discriminator only. Follow-ups share the original persisted trigger.
type ProviderRequestKind = "PRODUCTIVE" | "FORMAT_REPAIR" | "R3_CORRECTION";

type ScopeEvidence = {
  sourceSha256: Sha256;
  deviations: readonly { owner: "R1" | "R2" | "DESIGN" | "PLAN"; start: number; end: number }[];
  question?: { taskId: string };
};

type RunEventPayload =
  | { tag: "STAGE_STARTED"; stage: WorkStage; mode: RunMode; contextHash: Sha256; humanDecisionId?: RunEventId; continuedFromRunId?: RunId; acceptedDecisionEventId?: RunEventId; reassessmentReceiptId?: RunEventId; entryEventId?: RunEventId | null; initialEntry?: boolean } // humanDecisionId binds the current phase epoch. Only §11.2 consumes a reassessment receipt.
  | { tag: "STAGE_ENTRY_RECORDED"; previousEntryEventId: RunEventId | null; from: WorkStage; to: StageCompletion["stage"]; cause: StageEntryCause }
  | { tag: "STAGE_SAVE_REQUESTED"; entryEventId: RunEventId | null; owningStage: StageCompletion["stage"] | "AWAITING_SIGNOFF"; target: { tag: "SOURCE" } | { tag: "ARTIFACT"; artifactRefId: ArtifactRefId }; baseSha256: Sha256; postimageSha256: Sha256; expectedRunId: RunId | null; expectedRunEventSequence: number; discardProposalEventId: RunEventId | null }
  | { tag: "STAGE_SAVE_ABORTED"; requestEventId: RunEventId }
  | { tag: "STAGE_SAVE_COMPLETED"; requestEventId: RunEventId }
  | { tag: "STAGE_CONTINUATION_HELD"; operation: StageContinuationOperation; classification: "PRECONDITION_FAILED" | "ENVIRONMENT_BLOCKED"; detail: string; evidence: readonly EvidenceRef[] }
  | { tag: "STAGE_CONTINUATION_RESUMED"; holdEventId: RunEventId }
  | { tag: "AGENT_MESSAGE_FINAL"; text: string; evidence: readonly EvidenceRef[] }
  | { tag: "HUMAN_INPUT_REQUESTED"; category: HumanInputCategory; question: string; scopeEvidence?: ScopeEvidence }
  | { tag: "HUMAN_INPUT_RECEIVED"; requestEventId: RunEventId | null; text: string }
  | {
      tag: "AGENT_ACTIVITY_RECORDED";
      category: AgentActivityCategory;
      summary: string;
      resource: RepositoryPath | null;
    }
  // Current encoding: complete desired document content against the pinned
  // base. Historical proposal conversion is specified below.
  | {
      tag: "ARTIFACT_PROPOSAL_CREATED";
      targetPath: RepositoryPath;
      baseSha256: Sha256 | null;
      role: ArtifactRole;
      authorityLayer: AuthorityLayer;
      content: string;
      rationale: string;
      supersedesProposalEventId: RunEventId | null;
      scopeEvidence?: ScopeEvidence; // §11.1
      registration?: { // §37.2, stored R2 or R3 lifecycle proposal
        baseSha256: Sha256; postimageSha256: Sha256;
        baseContent: string; content: string;
        additions: readonly { key: AuthorityRef; source: RepositoryPath; sourceSha256: Sha256 }[];
      };
      assessment?: { // required exactly for R3, see §11.2
        result: "CLEAR" | "FINDINGS";
        edits: readonly { owner: UpstreamReturnStage; artifactRefId: ArtifactRefId;
          targetPath: RepositoryPath; baseSha256: Sha256; content: string; revalidate?: true }[];
      };
    }
  | { tag: "HISTORICAL_EVIDENCE"; evidence: readonly EvidenceRef[] } // offline conversion only, nonempty and inert
  | {
      tag: "READINESS_FINDINGS_ACCEPTED"; // coordinator only
      proposalEventId: RunEventId;
      revisionSha256: Sha256;
      expectedRunEventSequence: number;
      expectedDecisionSequence: number;
      expectedSourceSha256: Sha256;
    }
  | {
      tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"; // §11.2 set
      proposalEventId: RunEventId;
      consentEventId: RunEventId;
      registration?: { baseGitMode: "100644" | "100755"; postimageSha256: Sha256 };
      stageDecisionEventId: null;
      members: readonly { owner: UpstreamReturnStage; baseGitMode: "100644" | "100755"; postimageSha256: Sha256 }[];
    }
  | {
      tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED";
      proposalEventId: RunEventId;
      registration?: { baseGitMode: "100644" | "100755"; postimageSha256: Sha256 };
      baseGitMode: "100644" | "100755" | null;
      postimageSha256: Sha256;
      stageDecisionEventId?: RunEventId | null; // absent only in retained historical encoding
    }
  | {
      tag: "ARTIFACT_PROPOSAL_DISPOSITIONED";
      proposalEventId: RunEventId;
      disposition: ProposalDisposition;
      adoptedArtifactRefId: ArtifactRefId | null;
    }
  | { tag: "STAGE_OUTCOME_PROPOSED"; completion: StageCompletion }
  | { tag: "STAGE_DECISION_RECORDED"; owningStage: StageCompletion["stage"] | "AWAITING_SIGNOFF"; decision: StageDecision }
  | { tag: "STAGE_COMPLETED"; completion: StageCompletion; artifactRefIds: readonly ArtifactRefId[] }
  | { tag: "STAGE_BLOCKED"; reason: string; owningStage: WorkStage }
  | {
      tag: "CONFORMANCE_PASSED";
      stage: WorkStage;
      outputArtifactRefIds: readonly ArtifactRefId[];
      contextHash: Sha256;
      evidence: readonly EvidenceRef[];
      repairReceiptEventId?: RunEventId | null; // §11.2 in-place repair receipt; null/absent for ordinary conformance
    }
  | {
      tag: "CONFORMANCE_FAILED";
      stage: WorkStage;
      defectiveLayer: AuthorityLayer | null;
      summary: string;
      evidence: readonly EvidenceRef[];
    }
  | { tag: "PROVIDER_DIAGNOSTICS_RECORDED"; evidence: readonly EvidenceRef[] }
  | {
      tag: "PRODUCTIVE_INVOCATION_FAILED";
      classification: "PRECONDITION_FAILED" | "ENVIRONMENT_BLOCKED";
      detail: string;
      evidence: readonly EvidenceRef[];
    }
  | {
      tag: "EXECUTION_CONTINUATION_FAILED";
      nextRole: "BUILDER" | "REVIEWER" | "REMEDIATOR";
      triggerEventId: RunEventId | null;
      classification: "PRECONDITION_FAILED" | "ENVIRONMENT_BLOCKED" | "SPEC_INVALID" | "APPROVAL_STALE";
      returnTo: "R1" | "R2" | "DESIGN" | "PLAN" | "R3" | null;
      summary: string;
      evidence: readonly EvidenceRef[];
    }
  | { tag: "PROVIDER_FAILED"; detail: string; evidence: readonly EvidenceRef[] }
  | { tag: "GATE_PASSED"; gateId: GateId; evidence: readonly EvidenceRef[] }
  | { tag: "GATE_FAILED"; gateId: GateId; classification: ValidationClassification; evidence: readonly EvidenceRef[] }
  | {
      tag: "REVIEW_PASSED";
      minimumChange: "MINIMUM_SUFFICIENT" | "CHANGE_BLOAT";
      minimumChangeSummary: string | null;
      evidence: readonly EvidenceRef[];
      qaAssessments?: readonly QaFindingAssessment[]; // required exactly for QA-linked reviewer, forbidden otherwise (§38)
      criterionProofCitations?: CriterionProofCitations; // §40.3, flat exact proof event ids
    }
  | { tag: "TASK_ALREADY_SATISFIED"; summary: string }
  | { tag: "REVIEW_FAILED"; classification: "REVIEW_FAILURE"; summary: string; evidence: readonly EvidenceRef[]; qaAssessments?: readonly QaFindingAssessment[] }
  | {
      tag: "REVIEW_FAILED";
      classification: "BLOCKED_FOR_REANALYSIS";
      returnTo: "R1" | "R2" | "DESIGN" | "PLAN";
      summary: string;
      evidence: readonly EvidenceRef[];
      qaAssessments?: readonly QaFindingAssessment[];
    }
  | { tag: "VALIDATION_PASSED"; stage: ValidationStage; evidence: readonly EvidenceRef[] }
  | {
      tag: "VALIDATION_FAILED";
      stage: ValidationStage;
      classification:
        | "TEST_FAILURE"
        | "REVIEW_FAILURE"
        | "SPEC_INVALID"
        | "PRECONDITION_FAILED"
        | "APPROVAL_STALE"
        | "SCOPE_BREACH"
        | "GOVERNANCE_BREACH"
        | "CHANGE_BLOAT"
        | "ENVIRONMENT_BLOCKED"
        | "PROVIDER_FAILURE"
        | "BLOCKED_FOR_REANALYSIS";
      summary: string;
      evidence: readonly EvidenceRef[];
    }
  | { tag: "CANDIDATE_STATE_RECORDED"; patch: EvidenceRef; changedPaths: readonly RepositoryPath[] }
  | { tag: "CANDIDATE_RECORDED"; candidateStateEventId: RunEventId; validationEventIds: readonly RunEventId[] }
  | { tag: "AUTHORITY_CHANGED"; priorArtifactRefId: ArtifactRefId; newArtifactRefId: ArtifactRefId }
  | { tag: "REPOSITORY_DRIFTED"; expectedCommit: GitCommit; actualCommit: GitCommit }
  | { tag: "OPERATION_REQUESTED"; operationId: OperationId; operationClass: OperationClassification }
  | ({ tag: "OPERATION_RESULT"; requestEventId: RunEventId; operationId: OperationId; evidence: readonly EvidenceRef[] } & (
      | { result: "EXECUTED"; exitCode: number }
      | { result: "NOT_EXECUTED"; reason: "PRECONDITION" | "ALREADY_APPLIED" }
      | { result: "NOT_EXECUTED"; reason: "CONFLICT"; competingRequestEventId: RunEventId }
      | { result: "INTERRUPTED" }
    ))
  | { tag: "OBSERVATION_RECORDED"; title: string; detail: string; evidence: readonly EvidenceRef[] };
```

`OPERATION_REQUESTED` and `OPERATION_RESULT` are additive variants owned by §40.3; historical encodings and readers of earlier variants are unchanged.

RunEvent invariants:

- every `HUMAN_INPUT_REQUESTED` is blocking and moves an interactive STAGE Run to `WAITING_FOR_INPUT`; there is no nonblocking question state;
- OPEN discussion uses `HUMAN_INPUT_RECEIVED(requestEventId=null)`. Non-null input answers the exact unresolved `HUMAN_INPUT_REQUESTED` once within the admitted lineage. Permit one productive turn at a time. §11.2 consent is a distinct coordinator event, never a question answer, feedback or provider trigger.
- one successful STAGE provider turn returns one non-empty provider-result array. The complete array is validated before any member is persisted;
- within one current STAGE provider-result array, `HUMAN_INPUT_REQUESTED`, `STAGE_OUTCOME_PROPOSED` and `STAGE_COMPLETED` are mutually exclusive and each occurs at most once. `STAGE_BLOCKED` remains a retained RunEvent encoding but is not current preapproval provider output. Outcomes use the owning stage/schema's allowed StageCompletion and bind exact offered material; an outcome proposal additionally requires a nonblank final message. These controls settle only the assistance Run under §11.1, never the WorkItem phase/status;
- a STAGE provider-result array contains at most one `AGENT_MESSAGE_FINAL`;
- a STAGE provider-result array with no controlling event contains exactly one `AGENT_MESSAGE_FINAL` whose `text.trim()` is non-empty; this applies to both ordinary OPEN turns and proposal-producing OPEN turns;
- a `HUMAN_INPUT_REQUESTED` question is itself the conversational anchor for REQUIRED_INPUT, so that controlling turn does not require `AGENT_MESSAGE_FINAL`; `STAGE_COMPLETED` likewise does not require a final message for a reply surface. Retained `STAGE_BLOCKED` events retain their original decoding. A completion with selected operator input requires the existing final-message evidence under §37.3, not an OPEN successor;
- `OBSERVATION_RECORDED`, `AGENT_ACTIVITY_RECORDED` and diagnostic/coordinator events never satisfy the conversational-anchor rule;
- a STAGE turn may create at most one `ARTIFACT_PROPOSAL_CREATED` in a settled OPEN-result or required-input batch, including a typed outcome proposal for its lifecycle role; never alongside terminal completion. New productive CREATED requires explicit supersedesProposalEventId (null for first draft, exact current head for replacement); one current head across the admitted linked stage lineage under §11. An unaccepted draft is not a turn lock;
- lifecycle proposals have null authorityLayer and match the producing stage. Only the nested §11.2 edits may target upstream documents.
- `ARTIFACT_PROPOSAL_CREATED.content` is complete literal document text against the pinned base/absence. Encode the decoded string once as UTF-8 without loss or replacement. Preserve those exact postimage bytes without normalization, trimming, repair or a terminal-LF requirement. Git derives presentation diffs from the exact base and content. Diffs carry no transport or publication authority.
- Under `GW-DOC-TECHNICAL-ARCHITECTURE` §7 only the converter decodes historical proposals with `unifiedDiff: string` in place of `content` and optional `supersedesProposalEventId`. Preserve the original proof for inspection. Never infer a new actionable proposal from historical evidence.
- current human `STAGE_DECISION_RECORDED` is carried by WorkItemDecision (§11.1); the same-tag RunEvent and `acceptedDecisionEventId` are retained historical encodings. `ARTIFACT_PROPOSAL_ADOPTION_REQUESTED.stageDecisionEventId` resolves a current WorkItem receipt before the historical RunEvent branch;
- a new ordinary `STAGE_STARTED` binds its exact current WorkItem decision epoch with `humanDecisionId`; reject a foreign/stale epoch, wrong selected phase or contradictory predecessor. Historical entryEventId/initialEntry pairs and STAGE_ENTRY_RECORDED chains remain validated immutable evidence, including fork/cycle/missing-link refusal. They are not pending human phase authority and are not created by current human decisions, Save or machine freshness reactions;
- STAGE_SAVE_REQUESTED is coordinator-only changed-byte write custody on an actual same-stage Run anchor. Prove exact WorkItem/root/target, base/postimage, current event fence, explicit draft-discard identity and physical drainage. A fenced request is expectedRunEventSequence+1 on expectedRunId; ordinary no-active writes use null/0/null. Until settled, fence competing appends, WorkItem mutations and overlapping repository/configuration effects. Recheck the original request and pre-request facts, not a newly observed fence. Exact regular-file durable postimage plus source/artifact validation admits STAGE_SAVE_COMPLETED, projection/snapshot, exact discard and any attempt retirement atomically; it creates no StageEntry, phase route or AI request. Exact base with settled staging/drain admits STAGE_SAVE_ABORTED without discarding the draft or changing lifecycle. Other/unproved bytes or identity retain §34.5 conflict. Without a same-stage Run, use existing exact filesystem/WorkItem settlement without fabricating an anchor. Unchanged-byte Save creates no request or invalidation. Recover the admitted write under §§18/21 without republishing or inferring consent from hashes;
- retained STAGE_CONTINUATION_HELD/RESUMED annotations preserve their exact ENTRY/ACCEPT/LINKED identities and original evidence. They describe assistance preparation, not human phase authority: neither an old hold nor its absence vetoes lawful Save/Return or causes automatic preparation. Explicit assistance Resume must prove its current human epoch, exact same-phase operation, actual resolved prerequisite and physical drainage; publication/Save custody remains separate. A refused recovery creates no event, Run or phase change;
- the P4 proposal-decision projection consumes §11's derived decision phase, without a separate persisted state;
- `ARTIFACT_PROPOSAL_DISPOSITIONED` with `ADOPTED` requires non-null `adoptedArtifactRefId`; `REJECTED` requires null;
- V4 reviewer `FAIL_REPAIRABLE` maps to `REVIEW_FAILED / REVIEW_FAILURE`; `BLOCKED_SPEC_OR_DESIGN` maps to `REVIEW_FAILED / BLOCKED_FOR_REANALYSIS` with an exact `returnTo` owning stage. A current productive `REVIEW_PASSED` also carries the reviewer's structured minimum-change proposition: `MINIMUM_SUFFICIENT` with null summary, or `CHANGE_BLOAT` with a non-empty removable-surface summary. This proposition is evidence only; scope, governance and change-bloat classifications remain coordinator-owned V2/V5/V6 results;
- `VALIDATION_FAILED / PRECONDITION_FAILED` is the durable owner of the blocking fact: it uses the applicable V0/V1 stage, a non-empty `summary`, and supporting EvidenceRefs where available before the Run/task block reaction;
- `EXECUTION_CONTINUATION_FAILED` is a strict coordinator-only annotation of an exact terminal post-signoff predecessor Run, solely for failure preparing its uniquely entitled successor before that successor's Run admission (§§17,21). No field is optional; BUILDER requires null trigger, REVIEWER/REMEDIATOR the exact non-null trigger permitted by §8, including retained QA lineage. PRECONDITION_FAILED/ENVIRONMENT_BLOCKED require null returnTo, SPEC_INVALID requires PLAN, APPROVAL_STALE requires the independently proved earliest changed material owner (R1/R2/DESIGN/PLAN/R3). Summary is trimmed nonblank human-actionable text without NUL; evidence is the existing immutable EvidenceRef array, empty when no additional artifact is needed. Evidence belongs to the predecessor Run, at unused paths read-back/hash-verified before event admission. Store the new tag through the existing RunEvent JSON carrier; existing event encodings and readers of old tags remain unchanged. The new tag is excluded from the role-specific provider schema projection governed by §25; it does not introduce a database schema version. RunEvent.runId identifies that predecessor, not the failed unadmitted successor. Neither a provider, STAGE Run, historical Approval, initial TODO admission, unproved owner, duplicate failure for the same predecessor nor a post-admission failure may produce this event. No predecessor status, terminal classification, endedAt, existing event bytes or evidence identity changes. See §21 for recovery and budget semantics.
- `CANDIDATE_STATE_RECORDED` is coordinator-only and may be emitted only after its patch EvidenceRef has been durably written/read-back/hash-verified; `changedPaths` is unique and canonically sorted;
- `CANDIDATE_RECORDED` is coordinator-only and may be emitted only in the final `REVIEWER` Run; `candidateStateEventId` equals ordinary Run trigger or exact prior CANDIDATE_RECORDED's candidateStateEventId for direct QA replay; `validationEventIds` must reference exactly one `VALIDATION_PASSED` event for each V0-V7 stage in V0→V7 order, and all eight pass events must have been emitted in that same final REVIEWER Run after its candidate replay was verified. No validation pass from an earlier candidate or Run is reusable;
- `VALIDATION_PASSED / V4` additionally requires a preceding `REVIEW_PASSED` event in that same REVIEWER Run; `VALIDATION_FAILED / V4` is derived from that Run's `REVIEW_FAILED` result rather than invented independently. After V5 passes, the coordinator maps that same `REVIEW_PASSED.minimumChange`: `MINIMUM_SUFFICIENT` permits `VALIDATION_PASSED / V6`, while `CHANGE_BLOAT` requires `VALIDATION_FAILED / V6 / CHANGE_BLOAT` carrying the review evidence and removable-surface summary;
- `TASK_ALREADY_SATISFIED` is provider-emittable only by a BUILDER. The coordinator accepts it as the V1 semantic no-op result only when the BUILDER workspace has zero changed paths. A zero-diff BUILDER Run without this explicit event is invalid provider output and must not become `ALREADY_SATISFIED`;
- provider output authorization is additionally constrained by Run role in §25; a valid-shaped but role-forbidden event is invalid provider output;
- `AGENT_ACTIVITY_RECORDED` is coordinator-owned observational state only and is never provider-emittable;
- `AGENT_ACTIVITY_RECORDED.summary` is non-empty, NUL-free and at most 160 characters; `resource` is either null or a validated repository-relative `RepositoryPath` of at most 240 characters;
- one productive provider turn persists at most 32 `AGENT_ACTIVITY_RECORDED` events; after that bound further detailed activity is dropped rather than persisted as raw/truncated provider payload;
- activity emission is coalesced to category/resource transitions or materially distinct bounded summaries; activity records never alter Run interaction, proposal state, lifecycle transition, recovery admission or provider completion semantics.

Raw provider token deltas/JSON, raw tool input/output/result/metadata and hidden reasoning are not RunEvents.

Use `ProviderRequestKind` in the existing prepared request capture. Only §25 can authorize a follow-up. It adds no RunEvent tag, operator input, decision, phase change or consent. Correlate its own §34.6 evidence through the existing `PROVIDER_DIAGNOSTICS_RECORDED` event.

## 11. Artifact-proposal lifecycle

An `ARTIFACT_PROPOSAL_CREATED` event id is its proposal identity.

Derive one current working draft head across the exact admitted linked STAGE lineage. A first CREATED has supersedesProposalEventId=null; a replacement names the exact current unaccepted head of the same WorkItem/stage, role, authorityLayer, targetPath and proved base. Each proposal carries complete replacement content against that base, not a patch chain. Superseded events remain immutable inspection evidence and are not human rejections. A target/base change requires explicit discard or authority re-resolution and a newly reviewed draft. Independent attempts do not inherit the head.

Derive the decision phase from ordered Run events and the corresponding WorkItem decisions. In this table disposition means the proposal's DISPOSITIONED event for ordinary adoption or discard, or the unique matching §11.2 receipt for a set. For a set match WorkItem, proposal, consent, revision and every ordered member. A missing observation never proves absence or completion. Refuse conflicting or duplicate closure.

```text
current unsuperseded CREATED without intent/disposition -> PENDING
current CREATED + ADOPTION_REQUESTED without disposition -> ADOPTION_IN_PROGRESS
superseded/dispositioned/no head -> NONE for that proposal
```

PENDING is material, not a competing turn owner. ADOPTION_IN_PROGRESS survives restart as exact durable intent. For §11.2 the matching set receipt closes that intent and retires the head. No new state field or draft aggregate. Re-admit exact base and lineage before refinement.

Before review and again at adoption, prove permitted target, base or established absence, regular-file mode, exact UTF-8 content and digest. Write existing files only for distinct bytes. Only Git produces derived presentation diffs. Persist one adoption intent before effects. Ordinary lifecycle acceptance binds the §11.1 WorkItem decision. Separate GOVERNANCE consent and §11.2 set consent require their own exact proofs. A null stage decision alone grants nothing. Preserve producer, head, role, layer, path, configuration, root and custody. Use the guarded crash-atomic writer, verify readback and commit the ArtifactRef, disposition and dependency invalidation. Observation cannot supply consent. Publication alone never selects a phase or triggers a provider turn. §11.2 owns set settlement and the subsequent independent review.

**Registration publication.** For §37.2 additions, bind the exact stored proposal to ordinary R2 acceptance or §11.2 consent. Resolve the resulting manifest and documents together at preview, acceptance and settlement. Guard the manifest, affected sources and documents in stable path order and recheck their bases before consent. Bind the manifest mode and postimage digest to the same durable adoption intent. Fence competing writes and approval against pending material across WorkItems. Publish changed documents in dependency order, then the manifest, including when it is the sole write. Recovery proves each recorded base or postimage and resumes only missing effects. Retain exact reviewed bytes and source identities, verify readback and resolve the resulting package from disk before closing the intent. Invalidate affected proof across consumers under §12. Never rewrite another WorkItem or transfer an approval.

Reconcile the same durable intent using admitted mode and exact target identity, authority and custody. Publish once only on a proved distinct base or admitted absence. An exact existing postimage and mode allow disposition after base, staging, durability and readback proof. Never infer a prior write or write again. If either identity or custody is uncertain, retain the conflict without mutation. Finish invocation-owned staging before disposition. For ordinary adoption register the exact ArtifactRef and disposition and invalidate affected conformance. For a set apply §11.2 settlement once. Without durable intent, drift refuses. Pending predecessor effects must be resolved under their original proof before offline conversion.

Reject explicitly discards only the exact current unaccepted head, with no durable intent or competing turn/effect. Append REJECTED with null adoptedArtifactRefId under the existing owner guard; no repository mutation or progression. Exact base/applicability proof is not a discard prerequisite. Replacement uses supersession, not invented rejection. Cancellation settles/discards the exact unaccepted head atomically with Run terminalization; durable accepted intent cannot be cancelled away. Reconcile it first or retain exact conflict.

### 11.1 WorkItem-owned human decisions and assistance history

**Evidence of requested scope.** For Change and Defect require the strict §10 `scopeEvidence` on every new R2, DESIGN, PLAN or R3 lifecycle proposal and every R3 input request, including without a proposal. Use the same scope projection for the productive request and either §25 follow-up. Match `sourceSha256` to the current admitted Work request. Apply §37.4 to the resulting package and GW-DOC-LIFECYCLE-CONTEXT to the meaning and completeness of the requested work. Evidence grants no decision or execution authority.

Only R3 FINDINGS may have nonempty `deviations`. Cite each existing scope conflict with a nonblank, in-bounds, zero-based half-open UTF-16 range in the exact base of its owner. Require a changed replacement of that owner. If the citation lies wholly in one level-two section whose title is unique in both versions, reject a byte-identical section even when another section changed. Revalidation cannot correct a cited conflict. For omissions check the resulting declarations and references without inventing a range. The reviewer assesses the combined correction, including moved, repeated or ambiguous text and edits within the cited section. Apply the same material checks at consent under §11.2.

Require `scopeEvidence.question` exactly for an R3 input request about a prerequisite of delegated execution. Its nonblank `taskId` must resolve uniquely in the current PLAN. An absent PLAN or empty task block cannot support it. Other requests use the existing §37.3 category and question text alone alongside the source hash and empty deviations. Proposals omit the question binding. Reject inconsistent evidence before persisting the provider response or entering WAITING_FOR_INPUT. Ordinary conversation remains available.

Preserve immutable originals under GW-DOC-TECHNICAL-ARCHITECTURE §7. Offline conversion of otherwise current proposals and input requests preserves event identities, ordering, links and meaning. Validate the current representation before activation. Conversion cannot create a task binding, consent or approval.

`GW-DOC-WORK-LIFECYCLE` owns human phase selection through final approval. Its exact durable carrier is `WorkItemDecision` (§10), an append-only per-WorkItem stream with contiguous positive sequence, canonical event JSON and an immutable `event_<uuid>` identity. Persist each human decision once independently of whether its entitled stage Run starts. Never fabricate a Run, provider outcome or RunEvent decision to carry a phase selection. Published pins, old decisions, completion/conformance events and entry links remain immutable evidence without automatic progression or restart authority. The §11.2 receipt selects corrected outputs by owner. It never replaces the last applicable R3 `STAGE_DECISION_RECORDED` epoch. Intervening human Return or new selection invalidates that epoch.

Under §18 source and decision-sequence checks and exclusive effect custody, `START_RESEARCH` selects R1 and entitles its ordinary stage Run. `ACCEPT` carries the operator's typed completion and exact reviewed lifecycle ArtifactRef or proposal. It requires neither an advisory outcome, live Run, OPEN interaction, model availability nor a subsequent conformance turn. Prove the current role, path and reviewed bytes or exact proposal content and base. New Change/Defect R1 admission requires CONFIRMED. Investigation/Audit retain their catalog terminal sets. Permanent-authority proposals require separate consent. Chat, Save, verdict and proposal creation cannot select a phase.

For every current Change or Defect schema under §31, enforce `GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION` on the reviewed R2 artifact or exact proposed bytes before ACCEPT and again on current R2 material entering DESIGN, including material behind earlier receipts. Require one correct three-column header and separator, nonempty exact three-cell rows, REFERENCE, DELTA or LOCAL, and resolvable non-shadow selected project P3 owners for REFERENCE and DELTA. Apply §37.4 coverage checks as DESIGN and PLAN become available. Failure refuses before mutation without rewriting history, decisions or pins. This material prerequisite is independent of AI conformance.

Commit the exact receipt and selected WorkItem phase atomically after physical effect drainage and identity recheck. New preapproval `START_RESEARCH`, advancing `ACCEPT` and `RETURN` receipts selecting R1/R2/DESIGN/PLAN/R3 carry `stageRunEntry: true`; terminal R1 decisions, R3 readiness acceptance and signed handback omit it. If the prior phase has an active Run, the human `ACCEPT` settles it as `COMPLETED` and human `RETURN` settles it as `CANCELLED` in that same transaction after its actual effects drain; an already terminal Run retains its status and events. No provider completion or conformance event is fabricated by this settlement. A proposal receipt is durable consent/custody for only its original reviewed publication, including interruption before an adoption intent exists. Publication/recovery under §11 settles that effect once; it never replays the phase decision, launches conformance or changes the already-selected phase/status. Fence conflicting mutations while the receipt's publication remains unsettled and expose the actual technical diagnostic. Do not synthesize a semantic BLOCKED phase to represent file or publication uncertainty. Initialize the selected phase's absent canonical template only after dependent publication settles; preserve existing bytes. Initialization failure preserves the committed human decision and phase and permits the exact explicit §18 Create draft recovery. After publication and initialization settle, the marked receipt entitles one ordinary destination-stage Run; an unmarked historical receipt never acquires that entitlement by inference.

`RETURN` carries the human-selected reached authoring target and nonblank reason. Recheck the actual current owner, receipt/source identities, any exact Run fence and reached history; settle the exact unaccepted head and drain concrete effects. A preapproval Return selects the target ACTIVE and entitles its ordinary Run after effects drain, without a historical StageEntry. Missing source may prevent Run preparation, but does not veto a persisted-identity-bound Return. For signed EXECUTION/QA, require current BLOCKED, exact current Approval and all old-Approval effects/publications drained; preserve old Approval/task/Run/QA history, block unfinished tasks, and select only the explicit human target without a Run-entry marker. This is the sole productive signed exit into authoring. Final sign-off remains a separate exact package command; signed task/QA automation remains §38.

The ordinary stage Run is admitted only at the selected authoring phase under §§18/35.12. Its new `STAGE_STARTED.humanDecisionId` binds the exact latest WorkItem decision epoch; linked continuation preserves that epoch. A pending entry exists only for the latest current marked receipt with no consuming Run; same-phase Retry rechecks that identity and physical custody and creates at most one Run using current Project configuration. Preparation failure retains the receipt and selected phase/ACTIVE with the actual diagnostic, without a fabricated Run or failure event. Provider questions, outcomes, conformance and failures, and retained block events, affect only the Run and its evidence. Recovery from a retained provider-blocked preapproval Run without unfinished accepted custody requires a deliberate fresh same-phase attempt; it does not replay the blocked dialogue as linked Retry. Independent human Advance/Return follows its exact decision admission. Unfinished accepted custody retains its exact linked recovery law. Source/material edits invalidate dependent Run decisions/proofs while retaining the human-selected phase; they are not phase decisions or new Run requests.

**Retained consent inspection.** Historical equivalent ACCEPT grouping remains derived from the unique explicit ACCEPT → matching proposal adoption request `stageDecisionEventId` → subsequent ADOPTED ArtifactRef graph, each alias's own exact typed outcome/target and same causal entry, with no intervening material invalidation. Preserve both decisions and their original Run branches; literal `continuedFromRunId` links identify the governing branch's leaf, refusing missing links, cycles, forks or competing roots. Hash equality, timestamps, attempt order and latest-Run selection never establish consent. This historical interpretation neither creates a WorkItem receipt nor dispatches old accepted conformance; new assistance requires the explicit current human epoch. Installer-converted historical bindings remain inspection-only under §35.12.

### 11.2 Accept findings

Apply §11.1 material checks and §37.4 document validation consistently at proposal, consent and settlement, including for a registration alone. Validate CLEAR against the current package by the same rules. A clean document review can remain in R3 without any delegated tasks. It grants neither executable admission nor a phase transition.

**Revision.** An initial or changed R3 assessment is a nonterminal OPEN proposal under `GW-DOC-SPECIFICATION-STANDARD` S12. Require `assessment` exactly for R3. CLEAR has neither edits nor registration. FINDINGS requires a changed document or a §37.2 addition and covers every finding in the displayed review. Include one full postimage per affected document owner. No subset or per-finding record is admissible. When the complete set cannot be supplied, use the existing question or failure path and preserve the prior review. A question or explanation alone cannot assert a replacement or clear result. Provider completion cannot close the conversation on delivery of an assessment.

**Material correction before admission.** Apply §25 only before recording a revision. During correction the original turn remains unsettled. The rejected batch supplies no message, draft, supersession or publication authority. Require the replacement to name the same previously admitted head or the same absence. Recheck the human decision epoch, source, authority, proposal bases, manifest and current head before dispatch and before recording the complete validated batch. An intervening change, outstanding input, consent or competing effect precludes correction. Until success the previous review remains inspectable and unavailable for acceptance.

For an automatic replacement preserve each original requested registration key, selected source and source digest, each substantive edit owner and each valid scope citation against the same base. Require corrections for mechanically established omissions too. Reapply §11.1 to all citations. Reject dropped obligations, a revalidation in place of a required edit or a change to CLEAR that evades a defect. A binding for an external owner requires its resulting R2 row and each resulting external REFERENCE or DELTA must resolve under §37.2. Verify coverage under §37.4. Discovery alone cannot establish applicability. A later ordinary conversational revision may withdraw obsolete findings. After acceptance use only publication recovery and independent reassessment.

**Selection.** A changed assessment replaces the entire current head under §10, even when only prose changes. A question suspends acceptance. After an explanation alone, re-enable the same revision only on a settled OPEN turn with unchanged material and no outstanding input. An invalid update leaves the previous assessment inspectable but unavailable for acceptance pending a complete revision. Re-prove original turn context for history. Current authority requires the unique latest head in the selected R3 lineage.

**Material.** Bind each edit to one current R1, R2, DESIGN or PLAN ArtifactRef, its deterministic repository path and base hash. Require distinct roles and paths in dependency order, exact UTF-8 content, valid structure and current authority. Resolve and validate the combined package before writing. For unchanged bytes preserve the output when its dependency closure is unchanged. When the closure changes, prove the same bytes against the resulting inputs and mark the edit and receipt member `revalidate: true`. Do not write that file. If validation fails, require a complete revised proposal. Protect source intent, signed material and all project configuration outside §37.2.

**Consent.** In R3/ACTIVE accept only the strict §18 command for the displayed revision. Verify SHA-256 over the UTF-8 canonical JSON of the complete CREATED payload, including ordered edits. Bind the original proposal id and producer to the selected linked lineage. Bind WorkItem, Run, pre-consent event and decision sequences and source hash to the current selected Run and WorkItem. Reject stale observations, competing turns and outstanding effects. Under the WorkItem guard and all target guards acquired in stable path order, recheck the full set. Co-commit `READINESS_FINDINGS_ACCEPTED` and its adjacent set adoption intent on the current Run in one SQLite transaction. Only this set form may reference a proposal from an earlier linked Run, with exact lineage and current head proved. No chat text, separate justification or provider turn supplies consent.

**Publication.** Guarded `submitReadinessRepair` and cold reconciliation use the same §11 unlocked writer within those guards. Bind each member by proposal and owner to its exact base, mode, staging custody and postimage digest. Publish changed bytes in dependency order under §11. Verify readback, mode, staging and durability. Retain each document postimage, including revalidated bytes, under the producing R3 Run at `readiness-repair/<proposalEventId>/<consentEventId>/<owner>.md` through §9 exclusive creation or identical-byte reuse. Reject symlinks and verify the EvidenceRef by readback and SHA-256 before settlement. Sequential writes can be visible on disk. Keep the entire intent pending until all members are proved.

**Settlement.** Re-resolve each owning context and the combined dependency closure with `materializeArtifacts=false`. Hash stable semantic snapshots, retain and verify original Order authority bytes and recheck currentness after awaits. In one SQLite transaction verify the original consent, intent, revision, selection and material again. Persist every new owning ArtifactRef before dependent edges. Preserve selected ids only for unchanged outputs with unchanged dependencies. Resolve or insert missing supporting snapshots before use. Never persist provisional dependency ids. Invalidate stale dependent proof. Record one `READINESS_REPAIR_RECORDED` with all ordered members and one receipt-bound §12 conformance per changed or revalidated owner with its own context, output, edges and physical evidence. The receipt is the terminal disposition of this set intent. Do not mark the R3 document itself adopted. Cancel the superseded Run once and invalidate its review for sign-off. Select each latest applicable receipt member by owner, exact output, hash, conformance, evidence and dependencies.

**Recovery.** Check for an exact previous command before live sequence admission. Return its proven receipt on identical retry. Refuse changed or ambiguous retries. Before durable consent no writes are authorized. After consent reconcile the same intent before further mutation, Run admission or sign-off. Inspect all members first. Verify already published bytes without rewriting them and finish only exact original bases. Foreign changes, failed validation or uncertain custody leave a visible unresolved intent. Never overwrite, fabricate completion or start reassessment from partial material.

**Reassessment.** An applicable set receipt entitles one independent R3 start. Resolve its consent event to the exact cancelled predecessor, retaining the original human selection epoch. Under WorkItem exclusion recheck R3/ACTIVE, epoch, latest applicable receipt, unchanged settled material, drained effects and the complete start history. Consume that receipt by writing its WorkItemDecision id in `STAGE_STARTED.reassessmentReceiptId` in the same transaction as the new Run, its humanDecisionId and instruction binding. This field is required only on the initial successor, mutually exclusive with continuation and conformance links. A foreign, ambiguous or duplicate link refuses admission. Neither a start request nor an attempt count proves consumption.

Live settlement, restart and an explicit retry before admission use that same check. A pending receipt takes precedence over ordinary same-epoch starts. Start only on an eligible root with freshly resolved context and no inherited provider session. After a committed start, recover the existing Run under ordinary rules even if its first provider call failed. Never consume the receipt again. Retain history and remain in R3. Only explicit Advance publishes reviewed R3 material under §11.1 without applying edits. Pending publication blocks sign-off under §§6 and 18.

## 12. Conformance evidence and dependency persistence

Conformance is persisted without another domain model.

Current human progression uses §11.1, independently of AI conformance. When a stage turn produces conformance evidence:

1. Order resolves the exact material ArtifactRefs used by the stage context, including applicable authority plus project-manifest and verification-material refs when they materially constrain that stage;
2. deterministic/mechanical checks and stage-local advisory review run against those exact bytes; PLAN task structure uses the canonical task parser;
3. on pass, for each output ArtifactRef Order inserts `artifactDependencies(output, dependency)` for every such material ArtifactRef from the resolved context;
4. the coordinator emits `CONFORMANCE_PASSED` or `CONFORMANCE_FAILED` with exact output/context/evidence identities. Selected operator input follows §37.3. Same-turn prepared/request/confirmed evidence proves its actual captured input, prompt, binding and output, including any §25 follow-up. Do not infer semantic coverage from chronology or message presence, recompute historical selection under current policy, or treat unavailable evidence as proved failure/success;
5. persist the stage result and dependency edges without changing the human-selected phase/status or admitting a successor. Final sign-off independently proves §6's current source/material, executable structure, exact refs and verification sufficiency; no model `CONFORMANCE_PASSED` event is a prerequisite.

A later material authority change walks `artifactDependencies` transitively to identify stale downstream artifacts.

Each `CONFORMANCE_PASSED` binds its Run contextHash except for §11.2. For each corrected or revalidated owner the coordinator computes the owning-stage contextHash from the settled package. Revalidation creates a fresh ArtifactRef with its own dependency edges and proof while preserving the original artifact and history. Bind the shared receipt through `repairReceiptEventId` and select its exact owner, artifactRefId and postimageSha256 member. Require the corresponding original R3 Run EvidenceRef verified under §9, conformance id and persisted dependency closure together. No invented provider feedback, phase selection or waiver of independent sign-off.

Conformance events are coordinator-owned. The model cannot emit them.

## 13. P7 task-block schema

```ts
type SignedTaskBlock = Readonly<{
  version: 1;
  tasks: readonly Readonly<{
    id: string;
    objective: string;
    dependsOn: readonly string[];
    scope: readonly RepositoryPattern[];
    exclusions: readonly RepositoryPattern[];
    acceptanceRefs: readonly AuthorityRef[];
    changeSurface: readonly RepositoryPath[];
    gateIds: readonly GateId[];
    operationIds?: readonly OperationId[];
    criterionProofs?: readonly CriterionProofBinding[];
    authorityRefs: readonly AuthorityRef[];
    concernIds: readonly ConcernId[];
  }>[];
}>;
```

`operationIds` and `criterionProofs` are additive optional signed-block fields owned by §40 and copied unchanged by `materializeExecutionTasks`. A block admitted before this grammar existed and omitting them is grandfathered under original §38 semantics: it is neither rewritten nor retroactively rejected and gains no operation capability. New sign-off under the extended grammar rejects a task whose `acceptanceRefs` lack complete resolvable proof bindings.

Task ids are unique, dependencies are acyclic and local to the block, arrays contain unique values, every `changeSurface` value has a final path segment other than `AGENTS.md`, and all gate/concern ids must resolve through `pontivus-order.toml`. For each task, every forecast `changeSurface` path must be admitted by signed `scope` and no exclusion. `concernIds` must cover every manifest concern selected by the task's forecast production paths and any broader production `scope` pattern the task intentionally signs; the task may not omit an applicable concern merely because another concern already contributes the same logical gate. `gateIds` must include every logical gate required by every signed `concernId`; concern-required gates are resolved before sign-off and become part of the immutable signed task rather than being appended dynamically during execution.

Task validation does not infer future decomposition paths. R3 instead proves that the signed scope/decomposition constraints are narrow enough to bound execution while still permitting the S8/S9 architecture-preserving variance rule above. A fixed forecast list must never be used to force a second responsibility into an existing module.

Every `acceptanceRefs` and `authorityRefs` value must resolve by the exact explicit-reference law in §14 and be a member of the complete admitted material closure. An unresolved reference is `SPEC_INVALID`; runtime never scans arbitrary prose or invents an alias/source mapping.

After Approval, Order maps block ids deterministically to generated ExecutionTask ids.

## 14. pontivus-order.toml v1 grammar

The shell reads the root `pontivus-order.toml` as UTF-8 text, calls `Bun.TOML.parse(text)`, treats the returned object as untrusted input, and validates it through the one canonical Order manifest Zod schema before any core function reads it. Parse failure, non-object structure, unknown keys or schema failure is `SPEC_INVALID`. Order does not import a TOML parser package and does not pass a file-backed `Bun.file()` Blob directly to `Bun.TOML.parse`.

```toml
version = 1
projectId = "example"

[authority]
p1 = ["AGENTS.md", "docs/principles.md"]
p2 = ["docs/product.md"]
p3 = ["docs/requirements.md"]
p4 = ["docs/architecture.md", "docs/legacy-architecture.md"]
p5 = ["docs/adr/*.md"]
p6 = ["docs/contracts/*.md"]

[refs]
P2-CONTROLLED-WORK = "docs/product.md"
FR-1 = "docs/requirements.md"
ADR-2 = "docs/adr/0002.md"
SPEC-3 = "docs/contracts/example.md"

[precedence]
p4 = ["docs/architecture.md", "docs/legacy-architecture.md"]

[[governance.overrides]]
defaultRuleId = "GW-P1-STRICT-TYPING"
source = "docs/principles.md"
authorityRef = "P1-TYPING-01"
gates = ["architecture"]

[[governance.extensions]]
defaultRuleId = "GW-P1-FCIS"
source = "AGENTS.md"
authorityRef = "P1-FCIS-EXT-01"
gates = ["architecture"]

[governance.fitness]
GW-P1-FCIS = ["architecture"]
GW-P1-SOC = ["architecture"]
GW-P1-STRICT-TYPING = ["architecture"]

[concerns.ui]
authority = ["docs/ui/design-system.md", "docs/ui/accessibility.md"]
paths = ["ui/**"]
gates = ["architecture"]

[verification.architecture]
argv = ["./scripts/verify-architecture"]
cwd = "."
timeoutSeconds = 600
inheritEnv = []
materialRefs = ["scripts/verify-architecture"]

[verification.backend-regression]
argv = ["./scripts/verify-backend"]
cwd = "."
timeoutSeconds = 1800
inheritEnv = []
materialRefs = ["scripts/verify-backend", "bun.lock"]
```

Exact schema:

- `version`: 1;
- `projectId`: ProjectId;
- `authority`: only `p1` through `p6`, each an array of RepositoryPattern values selecting project authority; array order is deterministic processing order only and does **not** create semantic precedence;
- optional `refs`: a map from `AuthorityRef` keys to literal `RepositoryPath` values; absent is equivalent to an empty map;
- each `refs.<AuthorityRef>` source path must resolve through at least one `authority.p1`–`authority.p6` source set;
- `refs` is an identity-to-source index only: semantic requirement/ADR/spec content remains owned by the referenced source file and is never copied into the manifest;
- optional `stageAuthorityRefs`: a strict map keyed only by R1, R2, DESIGN, PLAN or R3 with unique arrays of resolvable AuthorityRef keys. Apply to every current schema. Absent entries add nothing. Preserve pinned references, stage policy, source, effective P1, concern authority, admitted upstream references and dependencies. Missing required material blocks provider invocation. Do not infer applicability from prose or whole layers. The manifest grammar stays v1.
- optional `refDependencies`: a map from exactly resolvable `AuthorityRef` keys to unique arrays of exactly resolvable `AuthorityRef` keys (default empty). It owns explicit project-declared dependency edges, not a second registry or semantic precedence. Both ends must resolve by the explicit-reference law below. A visited-set transitive closure includes each reachable dependency once; cycles alone do not define precedence.
- canonical documentation concern references follow `GW-P1-DOC-CANONICALITY`: stable/versioned `GW-DOC-*` identifiers resolve through `refs`, while the referenced document remains the sole semantic owner;
- explicit stage/task refs resolve by exact valid project binding when declared, otherwise by exact applicable admitted Order catalog ref. Mandatory kernel, inherited defaults, pinned authoring and current runtime refs always use the Order catalog, not target aliases. R2 canonical owners, concern sources, precedence, overrides and extensions are project-only. Invalid project mappings never fall back; unresolved or ambiguous refs fail. No filename search, prose scan, nearest match or local alias inference. Preserve purpose through resolution before deduplicating by source identity;
- For each current lifecycle template use its first-line `<!-- Order template: ...; authority: ... -->` as explicit reference carrier. Require the exact template identity, every pinned reference and additional governing references used by that artifact. Encode tokens with canonical encodeURIComponent and decode once. Reject malformed, duplicate, missing or unresolved declarations. Unite these with R2 REFERENCE/DELTA owners and PLAN signed task acceptance/authority arrays before lookup, without filtering unknowns. Semantic review verifies complete declaration. Return missing declarations to the owning stage. Preserve original evidence during conversion.
- a referenced source becomes material context/approval input when the task/stage uses that ref, so its exact ArtifactRef participates in conformance dependency/freshness handling;
- optional `precedence.p1` through `precedence.p6`: arrays of literal RepositoryPath values, highest authority first, declaring same-layer precedence only among the listed sources;
- every precedence path must resolve from the matching `authority.<layer>` set;
- a conflict between same-layer authorities without an applicable explicit precedence relation remains `CONTRADICTORY_AUTHORITY`;
- `governance.overrides[]`: zero or more explicit default replacements;
- `governance.extensions[]`: zero or more compatible additions to a Order default;
- optional `governance.fitness`: a map from stable `GW-P1-*` default-rule ids to arrays of GateIds that mechanically validate the resolved rule's checkable propositions, whether that rule is inherited, overridden or extended;
- every override/extension entry contains:
  - `defaultRuleId`: one stable `GW-P1-*` id defined by [GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1](../governance/systems-governance.md);
  - `source`: one repository-relative project authority file;
  - `authorityRef`: a stable project-owned reference inside that source;
  - `gates`: zero or more GateIds that mechanically validate the rule;
- an override/extension source must also be reachable through the applicable `authority.p1` mapping;
- a Order P1 default is inherited exactly when no valid `governance.overrides` entry names its defaultRuleId;
- an extension adds to the inherited/resolved rule and never suppresses it;
- if an override/extension `gates` array is empty, that project rule adds no extra mechanical gate; otherwise its listed gates are required;
- `governance.fitness` gates are mandatory fitness sensors for the named resolved P1 rule and are additive with override/extension gates; a fitness gate does not suppress semantic review for propositions that cannot be proven mechanically;
- every fitness/override/extension GateId must resolve through `verification`;
- duplicate override entries for one defaultRuleId are invalid;
- `concerns.<ConcernId>.authority`: RepositoryPattern values selecting authority files;
- `concerns.<ConcernId>.paths`: RepositoryPattern values selecting deterministic repository surfaces;
- `concerns.<ConcernId>.gates`: GateId array;
- `verification.<GateId>.argv`: non-empty string array;
- the additive optional `operations.<OperationId>` record is owned by §40 and is not a second gate registry;
- `cwd`: RepositoryPath, default ".";
- `timeoutSeconds`: integer 1..86400;
- `inheritEnv`: environment variable names only;
- `materialRefs`: RepositoryPattern values selecting files whose bytes materially define the gate.

Unknown keys are rejected.

All repository-pattern matching is owned by one core utility using Bun.Glob semantics against normalized POSIX repository-relative paths. Literal RepositoryPath parsing and RepositoryPattern parsing are distinct; no call site may reinterpret one as the other.

The matcher fixes `Bun.Glob.scan` behavior to repository root with `dot=true`, `absolute=false`, `followSymlinks=false`, `throwErrorOnBrokenSymlink=true`, and `onlyFiles=true`. No call site supplies alternate Glob options.

Glob expansion is deterministic and path-sorted. Same-layer semantic precedence exists only through the explicit `precedence.<layer>` declaration; filesystem order and authority-array order never imply authority.

The resolved authority map therefore answers mechanically:

- project source(s) per P1-P6 layer;
- inherited Order P1 defaults;
- explicit overrides;
- compatible extensions;
- mechanical fitness gates attached directly to resolved Order P1 rules;
- additional mechanical gates attached to overrides/extensions;
- semantic-review obligations for rule propositions that are not mechanically provable.

## 15. SQLite location and connection

State-root resolution is exact:

1. if `PONTIVUS_ORDER_STATE_ROOT` is non-empty, it must be absolute and is used directly;
2. else if `XDG_STATE_HOME` is non-empty and absolute, use `$XDG_STATE_HOME/pontivus-order`;
3. else if `HOME` is non-empty and absolute, use `$HOME/.local/state/pontivus-order`;
4. otherwise startup fails and requires an explicit absolute `PONTIVUS_ORDER_STATE_ROOT`.

Relative values are invalid; Order never resolves them against cwd. This follows the grounded XDG state convention in [GW-DOC-EXTERNAL-FACTS](../references/external-facts.md).

Owned layout:

```text
order/
├── order.sqlite3
├── daemon-token
├── opencode/
├── evidence/<runId>/
└── workspaces/<runId>/
```

Database: `order.sqlite3`.

A target repository must be a local Git repository with a resolvable HEAD commit and a valid root `pontivus-order.toml` before a WorkItem can be created.

Order v1 productive daemon execution requires `process.platform === "linux"`. Windows/macOS startup is rejected before database/provider initialization; those hosts require a later P4/P6 integration contract.

The Order database must reside on one of the explicitly supported Linux local filesystem types below. SQLite WAL on a network, pseudo, in-memory, layered or otherwise unapproved filesystem is unsupported and blocks startup.

```text
ext2/ext3/ext4  0x0000ef53
XFS             0x58465342
Btrfs           0x9123683e
F2FS            0xf2f52010
```

Startup calls `statfsSync(stateRoot).type` and accepts only those exact values. NFS, CIFS/SMB, 9P, FUSE, overlayfs, tmpfs and every unknown value are rejected rather than guessed safe. The allowed values and Linux provenance are owned by [GW-DOC-EXTERNAL-FACTS](../references/external-facts.md).

After the filesystem-type check, startup also runs the two-connection WAL locking smoke test in the state root. Both checks must pass; neither substitutes for the other.

On every database open Order executes and verifies:

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = FULL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
```

Startup also proves SQLite version >= 3.37, `SELECT json_valid('[]') = 1`, effective journal mode `wal`, and foreign keys enabled.

A failed capability/pragmas check is fatal. Order never silently falls back to rollback journaling, disabled foreign keys, weaker synchronous durability or non-STRICT schema.

No ORM is used.

Order uses SQLite `PRAGMA user_version` as the productive schema marker:

- `0`: create the complete current v7 schema and set `user_version = 7`;
- `7`: verify the complete v7 schema and use the database;
- any other value, including otherwise valid v6: ordinary runtime startup fails before mutation.

The stopped installer is the sole version-transition owner. Preserve supported predecessor chains through v3/v4/v5 and the v5→v6 history-anchor transition in §35.12. Then v6→v7 adds only the empty WorkItem decision table in §16, verifying exact old rows, foreign keys, integrity and schema before advancing the marker. Never synthesize human receipts, rewrite old authority/history or infer prior phase decisions. Use the existing archived-original/candidate custody and rollback transaction; a repeat current-v7 update neither archives nor migrates it. The v6 history anchor remains inspection-only in v7.

## 16. SQLite schema

Canonical scalar column names use the same camelCase names as the semantic contracts. JSON arrays/objects are canonical JSON text guarded by `json_valid`.

```sql
CREATE TABLE workItems (
  id TEXT PRIMARY KEY,
  projectId TEXT NOT NULL,
  repositoryRoot TEXT NOT NULL,
  title TEXT NOT NULL,
  origin TEXT NOT NULL,
  stage TEXT NOT NULL,
  status TEXT NOT NULL,
  outcome TEXT,
  concernIdsJson TEXT NOT NULL CHECK (json_valid(concernIdsJson)),
  archived INTEGER NOT NULL CHECK (archived IN (0, 1)),
  createdAt TEXT NOT NULL
) STRICT;

CREATE TABLE artifactRefs (
  id TEXT PRIMARY KEY,
  workItemId TEXT NOT NULL REFERENCES workItems(id),
  repositoryPath TEXT NOT NULL,
  role TEXT NOT NULL,
  authorityLayer TEXT,
  sha256 TEXT NOT NULL,
  gitCommit TEXT,
  orderSourceJson TEXT CHECK (orderSourceJson IS NULL OR (json_valid(orderSourceJson) AND role='GOVERNANCE' AND authorityLayer IS NOT NULL AND gitCommit IS NOT NULL))
) STRICT;

CREATE INDEX artifactRefs_workItemId ON artifactRefs(workItemId);

CREATE TABLE artifactDependencies (
  artifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  dependsOnArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  PRIMARY KEY (artifactRefId, dependsOnArtifactRefId),
  CHECK (artifactRefId <> dependsOnArtifactRefId)
) STRICT;

CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  workItemId TEXT NOT NULL REFERENCES workItems(id),
  baselineCommit TEXT NOT NULL,
  packageHash TEXT NOT NULL,
  planArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  r3ArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  sourceSha256 TEXT NOT NULL,
  approvedBy TEXT NOT NULL,
  approvedAt TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX approvals_packageHash ON approvals(packageHash);

CREATE TABLE workItemSources (
  workItemId TEXT PRIMARY KEY REFERENCES workItems(id),
  schemaId TEXT NOT NULL,
  sourcePath TEXT NOT NULL UNIQUE,
  sourceSha256 TEXT NOT NULL,
  derivedFromWorkItemId TEXT
) STRICT;

CREATE TABLE executionTasks (
  id TEXT PRIMARY KEY,
  approvalId TEXT NOT NULL REFERENCES approvals(id),
  planTaskId TEXT NOT NULL,
  state TEXT NOT NULL,
  UNIQUE (approvalId, planTaskId)
) STRICT;

CREATE INDEX executionTasks_state ON executionTasks(state);

CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  workItemId TEXT NOT NULL REFERENCES workItems(id),
  executionTaskId TEXT REFERENCES executionTasks(id),
  stage TEXT NOT NULL,
  mode TEXT NOT NULL,
  role TEXT NOT NULL,
  triggerEventId TEXT REFERENCES runEvents(id),
  status TEXT NOT NULL,
  attempt INTEGER NOT NULL CHECK (attempt >= 1),
  baselineCommit TEXT NOT NULL,
  contextHash TEXT NOT NULL,
  providerSessionId TEXT,
  terminalClassification TEXT,
  startedAt TEXT NOT NULL,
  endedAt TEXT,
  historicalProvenanceSha256 TEXT CHECK (historicalProvenanceSha256 IS NULL OR length(historicalProvenanceSha256) = 64)
) STRICT;

CREATE INDEX runs_workItemId ON runs(workItemId);
CREATE INDEX runs_executionTaskId ON runs(executionTaskId);

CREATE TABLE runEvents (
  id TEXT PRIMARY KEY,
  runId TEXT NOT NULL REFERENCES runs(id),
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  occurredAt TEXT NOT NULL,
  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)),
  UNIQUE (runId, sequence)
) STRICT;

CREATE TABLE workItemDecisions (
  id TEXT PRIMARY KEY,
  workItemId TEXT NOT NULL REFERENCES workItems(id),
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  occurredAt TEXT NOT NULL,
  sourceSha256 TEXT NOT NULL,
  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)),
  UNIQUE (workItemId, sequence)
) STRICT;
```

The complete current schema also includes the candidateReviewEvents table defined in §38.4 and the source-aware custody law in §39. Rows representing complete canonical types are parsed through their canonical schemas before entering the core.

An `executionTasks` row deliberately stores only mutable task identity/state. To produce a canonical `ExecutionTask`, the shell reads `Approval.planArtifactRefId`, verifies that ArtifactRef is in the signed package closure at `baselineCommit`, parses its canonical task block, selects `planTaskId`, resolves its dependency task ids from the same Approval, combines that immutable definition with the row's `id`/`approvalId`/`state`, and validates the resulting `ExecutionTask` through its canonical schema.

SQLite therefore does not copy signed P7 task semantics into a second persistence representation.

Persistence is implemented as shell functions, not repository/service objects.

## 17. Transaction boundaries

The daemon additionally owns one process-local per-WorkItem operator-mutation guard. It is ephemeral synchronization only and has no SQLite/HTTP/domain representation. Operator mutations for the same WorkItem are rejected while that guard is held; they are not queued. The guard spans asynchronous inspection and any filesystem effect through final persistence so commands such as Start and Save cannot interleave after both passed an earlier precheck. Background provider execution is not held behind the guard for the duration of an OpenCode turn; provider-finalization versus Cancel is resolved by the final Run/WorkItem transactional recheck.

These are one SQLite transaction:

- register/reconcile a WorkItem projection after the canonical Markdown source already exists and has been read/hash/parse verified;
- source reconciliation projection updates whose source state is unambiguous, or explicit Acceptance source-authority invalidation under §38.3 without adopting an invalid source;
- human phase selection and its one WorkItemDecision receipt, with exact reviewed target/source/decision-sequence and applicable Approval CAS under §§11.1/18; the Run entitled by a marked receipt is separately admitted after material settlement, never fabricated in the decision transaction;
- assistance conformance event and exact output dependency edges under §12; it does not perform a WorkItem transition;
- append RunEvent plus Run-state update when one reaction requires both;
- successful STAGE provider-turn finalization: after the complete provider-result array, evidence and current context have been validated outside the transaction, reload the Run/WorkItem, prove the turn is still current/not cancelled, append the entire provider-result batch plus any coordinator-owned conformance/reaction events, and update Run/WorkItem state in one transaction; no partial provider-result batch is externally visible;
- accepted STAGE human input: recheck §18 current assistance identity and human epoch; append one HUMAN_INPUT_RECEIVED and applicable WAITING_FOR_INPUT → RUNNING update before scheduling the explicitly requested turn. Human decisions use the separate WorkItem receipt transaction above; RETURN commits exact draft discard, attempt retirement, invalidation and selected phase together;
- ordinary post-signoff task start: prove exact current Approval, selected eligible `TODO`, signed dependencies, material/readiness, no competing task effect and bounded admission capacity under §23; atomically set that task `RUNNING` and create its `BUILDER` Run. Independent active tasks do not exclude admission;
- queued Acceptance correction start: under §23 and §38.3 recheck exact current Approval, queued QA_REVIEW_REQUESTED or admitted retained SUBMIT, member, sequence, authority/proof and bounded admission under §23; atomically change the exact candidate-producing task from `CANDIDATE_DONE` to `RUNNING`, create its direct `REVIEWER` Run, append REVIEW_STARTED and return the WorkItem to EXECUTION / ACTIVE. No intermediate TODO or BUILDER;
- post-signoff continuation admission/failure: prove the exact current Approval/RUNNING task, latest terminal predecessor, unique role/trigger, QA lineage, retained binding/budget, dependencies and bounded capacity, with no competing active/undrained task effect. Prepare context/evidence, then recheck every identity and entitlement transactionally. Success creates one lawful successor and applicable REVIEW_STARTED. Proved pre-Run preparation failure appends the sole EXECUTION_CONTINUATION_FAILED on its actual predecessor and applies §21's task/aggregate reaction. A proved signed specification/authority defect instead pauses the current signed owner, retires competing old-Approval Runs and blocks unfinished tasks while preserving successful members; it never chooses an authoring phase. Drain effects before releasing capacity. No fictional Run, predecessor rewrite, duplicate charge or invented event when ownership/transaction integrity is unproved;
- initial ordinary TODO or queued QA preparation: a local preparation refusal creates no Run, event, task/submission change or budget effect. Report actual refusal and skip that exact task for this §23 refill pass. Independently proved invalid signed specification pauses the current signed owner under §21 after exact Approval/task/request and byte-proof recheck; no fictional Run or automatic authoring target. Preserve QA history. Read-only observation does not mutate;
- create Approval plus all materialized ExecutionTasks;
- persist §11 adoption intent before effects. Apply §11.2 to the whole accepted set during live publication and restart. Ordinary source/artifact Save retains separate §10 custody, readback and settlement;
- mutating Run candidate publication: append `CANDIDATE_STATE_RECORDED` and mark the producing Run `COMPLETED` after patch evidence has already been safely persisted/read-back/hashed;
- post-signoff terminal/no-op reaction: append the controlling validation/provider evidence where applicable, terminalize the Run, and update ExecutionTask/WorkItem according to the reaction matrix, including the atomic `ALREADY_SATISFIED`, `SPEC_INVALID` and `PRECONDITION_FAILED` branches;
- final candidate success: after the final REVIEWER Run has replay-verified its trigger candidate and produced its own current V0-V7 pass set (including REVIEW_PASSED-backed V4), append `CANDIDATE_RECORDED`, terminalize that REVIEWER Run as `COMPLETED / CANDIDATE_DONE`, set the ExecutionTask `CANDIDATE_DONE`, and apply the §38 aggregate transition to Acceptance with atomic OPENED/REVIEW_COMPLETED when applicable; no direct candidate-producing terminal completion. The coordinator then settles the exact round under §38; VERIFIED and COMPLETE, VERIFICATION_HELD and BLOCKED, and VERIFICATION_RESUMED and ACTIVE each commit atomically. No task replay or synthetic Run.

Filesystem/Git effects cannot be part of a SQLite transaction. For those: verify precondition -> perform one safe effect -> hash/read back -> persist result. If persistence fails, the next coordinator pass settles any §10 Save request or §11 adoption intent under its exact custody law before ordinary reconciliation; other effects use their existing verified repository settlement. Never blindly repeat mutation.

## 18. HTTP boundary

The daemon serves SPA and API from the same loopback origin.

Production static files are read only from `new URL("../../dist/", import.meta.url)` in `src/daemon/server.ts`, which resolves to the repository-root Vite `dist/` output under the fixed v1 layout. Startup requires `dist/index.html` to exist as a regular file. Static path resolution must remain inside that root; no current-working-directory fallback, Vite development server, or alternate static root is part of v1.

Browser API calls use relative URLs. The shared browser HTTP helper always calls `fetch(relativeUrl, { ...options, credentials: "same-origin" })` and does not override `mode`; standard fetch `cors` mode is therefore retained. JSON commands set `Content-Type: application/json` and encode the exact command body with ordinary JSON. Browser code never supplies an `Authorization` header.

CLI daemon calls authenticate only with the exact header `Authorization: Bearer <daemon-token>`. The daemon token is never accepted from a URL query parameter, cookie or JSON/form body. This Bearer transport is grounded in [GW-DOC-EXTERNAL-FACTS §12.3](../references/external-facts.md).

No generic `{data,error}` wrapper exists. Success returns the canonical value directly. JSON API responses use `Content-Type: application/json; charset=utf-8`; raw artifact/evidence-content responses return exact bytes with `Content-Type: application/octet-stream`. ArtifactRef does not own or infer a MIME type. `EvidenceRef.mediaType` is display metadata only and never makes same-origin evidence executable.

Errors use HTTP status plus:

```json
{"code":"STABLE_ERROR_CODE","message":"human-readable explanation"}
```

Queries:

```text
GET /api/health
  -> { "status": "ok", "version": "<order-version>" }

`GET /api/health` is the only unauthenticated `/api` query. It is liveness/version only, returns no project/work/provider state, and exists so local CLI/browser-test readiness can be checked before session bootstrap. Every work-state query below requires a valid browser session when called from the browser. Authenticated CLI commands use the Bearer contract explicitly named for those commands.

GET /api/work-items                              -> WorkItem[]
GET /api/work-items/:workItemId                 -> WorkItem
GET /api/work-item-schemas                       -> WorkItemSchemaCatalogEntry[]
GET /api/projects                                -> ProjectManifest[]
GET /api/work-item-sources/diagnostics           -> WorkItemSourceDiagnostic[]
GET /api/work-items/:workItemId/source           -> WorkItemSourceSnapshot
GET /api/work-items/:workItemId/lifecycle-artifacts -> ArtifactRef[]
GET /api/work-items/:workItemId/artifacts       -> ArtifactRef[]
GET /api/work-items/:workItemId/tasks           -> ExecutionTask[] (current/final Approval only)
GET /api/work-items/:workItemId/tasks?approvalId=<ApprovalId> -> ExecutionTask[] (exact selected Approval)
GET /api/work-items/:workItemId/signoff-package -> SignoffPackage
GET /api/work-items/:workItemId/signoff-package/artifacts?expectedPackageHash=<Sha256> -> ArtifactRef[]
GET /api/work-items/:workItemId/current-approval -> Approval | null
GET /api/work-items/:workItemId/approvals        -> Approval[]
GET /api/work-items/:workItemId/approvals/:approvalId/artifacts -> ArtifactRef[]
GET /api/work-items/:workItemId/runs            -> Run[]
GET /api/work-items/:workItemId/decisions       -> WorkItemDecision[]
GET /api/runs/:runId/events?afterSequence=<n>   -> RunEvent[]
GET /api/runs/:runId/evidence?path=<EvidencePath> -> raw evidence bytes
GET /api/run-events/:proposalEventId/proposal-target -> raw exact base bytes (empty for established absence)
GET /api/run-events/:proposalEventId/proposal-target?view=adoption-eligibility&expectedRunId=<RunId>&expectedRunEventSequence=<n> -> ARTIFACT_PROPOSAL_CREATED RunEvent
GET /api/artifacts/:artifactRefId/content       -> raw file bytes
```

All GET/query operations are observational: they may read/validate repository/runtime facts and report currentness/diagnostics, but they do not update WorkItem lifecycle/status/outcome, store a new ArtifactRef, apply source reconciliation, create Approval/tasks, or mutate repository bytes. Canonicalization/reconciliation of changed repository material occurs only through explicit mutation paths. Persisted WorkItem metadata and its decision history remain inspectable when source files are missing or source convergence is blocked; source-dependent reads/effects retain their exact diagnostics.

The tasks GET without query parameters resolves only the current/final Approval under §6; return an empty array only if that observation lawfully returns null. The selected-Approval list read accepts exactly one canonical `approvalId` and no other query parameter, including historical inspection. Prove exact same-WorkItem membership and reconstruct only the selected Approval's persisted task rows against its verified signed PLAN at the Approval baseline; never reconstruct another Approval to answer this request. Validate signed PLAN identity/hash, task definition identities and complete materialized membership. An explicitly selected historical Approval with no task rows may return an empty array under §6, but only where historical identity and absence of rows are proved, never because signed bytes are unavailable; current/final missing or partial membership fails. No partial, inferred or placeholder task definitions. Unavailable bytes retain their actual operational error; inconsistent canonical identity retains its integrity/conflict boundary. Missing or foreign WorkItem/Approval uses the existing not-found boundary; mixed/duplicate/malformed/unknown keys refuse as INVALID_REQUEST. Recheck current/final owner for the unqualified read and exact selected membership after awaited proof before returning the coherent canonical array. These reads never authorize mutation; historical selection does not require current source freshness. The distinct current action observation variant is:

```text
GET /api/work-items/:workItemId/tasks?view=action-eligibility&action=<CONTINUE|RESUME|CANCEL|RETURN_EXHAUSTED>&expectedApprovalId=<ApprovalId>&executionTaskId=<ExecutionTaskId>&expectedRunId=<RunId|none>&expectedRunEventSequence=<n>
  -> ExecutionTask
```

Require exactly one of every named query parameter and no others; parse canonical identifiers, action and canonical nonnegative integer sequence (malformed, repeated or unknown: HTTP 400/INVALID_REQUEST). `none` with sequence 0 means no Run; an existing latest Run requires its exact id and latest event sequence (0 if no events). Recheck exact current WorkItem EXECUTION, applicable status, Approval/task membership, latest Run/event sequence, source/authority and relevant task/QA facts after awaited read-only proof. Reuse the existing coordinator/execution policy: CONTINUE requires RUNNING without active Run, uniquely entitled next Run or deterministic exhaustion reaction, and §23 capacity unless already owned by its exact drive, not an unresolved continuation failure. CANCEL requires the exact current active Run, its current owned drive and the same read-only-provable settlement prerequisites as Cancel below, not productive readiness. For a persisted active Run without a drive awaiting §21 recovery, return the actual recovery prerequisite or current-state conflict pending settlement, never positive CANCEL or CONTINUE eligibility. Recheck drive identity with the canonical identities; RESUME requires exact current blocked task and admissible controlling failure with read-only-provable prerequisites; RETURN_EXHAUSTED requires exact exhausted budget, aggregate BLOCKED and no active/undrained Approval effects. CONTINUE may observe its own drive's preparation, never starts a drive. Return the exact canonical task, not authority to bypass final command checks or explicit human resolution. Unknown identity NOT_FOUND; changed/foreign/current-state/eligibility conflict CURRENT_STATE_CONFLICT; actual stale authority STALE_AUTHORITY with exact earlier owner; actual source conflict existing diagnostic; operational inability retains existing error classification. Never infer eligibility from unproved facts. No DTO, persisted eligibility, provider invocation, checkout, gate, reconciliation or mutation. Workbench binds action/identities/sequence and discards superseded responses; commands independently repeat admission under the mutation/transaction guard.

For proposal-target eligibility require exactly one `view=adoption-eligibility`, canonical `expectedRunId` and nonnegative integer `expectedRunEventSequence`. No other keys. Malformed queries return 400/INVALID_REQUEST. Resolve the exact proposal and linked Run. Check the §11 head, authority, base, postimage, owner, phase, sequence and publication availability before and after awaited proof. For §11.2 verify the entire set, including every current base. Return the unchanged persisted CREATED event only. Missing identity returns NOT_FOUND. Conflicts return CURRENT_STATE_CONFLICT with the reason. Preserve established stale authority, source and operational diagnostics. Transport failure never implies invalidity. Perform no mutation, intent, reconciliation, provider call or phase transition. Unqualified reads remain exact base inspection. Bind results to proposal, current Run and sequence and discard superseded responses. Require matching success before draft acceptance, Accept findings or governance consent. Recheck under guards at adoption. Reject and intent recovery retain separate admission.

`GET /api/work-items/:workItemId/lifecycle-artifacts` returns the current already-persisted lifecycle-role `ArtifactRef` snapshots whose repository bytes still match their persisted hashes. It may return a repository lifecycle draft materialized previously by explicit source reconciliation/direct Save/adoption even when no STAGE Run exists for that role. The query does not create that ArtifactRef on demand. If repository bytes have changed and no matching persisted snapshot exists, the changed bytes become current projection only through an explicit mutation/reconciliation path.

Lifecycle `ArtifactRef` existence is material evidence, not lifecycle-entry evidence. Reached-history derivation must not mark a lifecycle stage reached merely because its deterministic repository draft exists.

Commands:

```text
POST /api/tick
body {}
-> {
     "result": "NO_WORK" | "STARTED",
     "executionTaskId": "task_<uuid>" | null,
     "runId": "run_<uuid>" | null
   }

`POST /api/tick` is the global scheduler/operational command. It is admitted only through daemon/CLI Bearer authentication; the Workbench browser does not use it as a task-local action.

`NO_WORK` requires both ids null and means no new Run was admitted. `STARTED` requires both ids non-null and acknowledges the first newly admitted exact Run/task pair in the deterministic §23 pass; it is not completion or a batch count. Observing an owned drive or reattaching only its existing process-local ownership is not new admission; an abandoned Run is never relaunched.

If any coordinator tick is already active, the command returns HTTP 409 with error code `TICK_ALREADY_ACTIVE`. It does not queue another tick.

The former browser task-scoped Start route is not a productive command. Signed TODO admission uses only the existing scheduler and exact §17/23 task/run transaction. Stale clients invoking the retired route are refused without scheduling any task. The operational global tick remains authenticated and never becomes a Workbench task action.

POST /api/work-items
body { projectId, schemaId, title, concernIds, derivedFromWorkItemId? }
-> WorkItem

POST /api/work-item-sources/reconcile
body {} (ordinary reconciliation), { repositoryRoot, expectedManifestSha256 } (exact coherent-root recovery, §35.7), { workItemId, expectedSaveRequestEventId } (exact outstanding §10 Save settlement), or { workItemId, expectedApprovalId, expectedReviewSequence } (exact current Acceptance source return, §38.3)
-> WorkItemSourceReconciliation

Ordinary reconciliation is an explicit authority mutation: before applying changed projections prove no affected WorkItem has an active Run, outstanding custody request/intent or held operator guard; reject before partial mutation. The strict expectedSaveRequestEventId branch instead settles only the exact current unresolved §10 Save request for that WorkItem under the existing WorkItem and repository-target guards and after physical drainage. It may retain the request's exact fenced active Run, but does not admit ordinary reconciliation or a new write. Apply §10 postimage or base-abort settlement, returning existing WorkItemSourceReconciliation with updated=[workItemId] on committed material settlement (including artifact Save), unchanged=[workItemId] on abort, all other arrays empty. Stale/foreign/consumed request, competing effect or unproved custody refuses through the existing conflict/settlement diagnostic; no other WorkItem plans or new publication. The same pure custody admission and effect owner serve startup and explicit recovery. No read invokes settlement.

PUT /api/work-items/:workItemId/source
body { expectedSha256, markdown }
-> ExpectedHashWriteResult

PUT /api/artifacts/:artifactRefId/content
body { expectedSha256, markdown } or the same body with the exact settled-stage write fence below
-> ExpectedHashWriteResult
```

The old create body `{repositoryRoot,title,origin,concernIds}` is removed; projectId resolves through the exact configured catalog. Artifact PUT admits only reached editable Markdown under `GW-FR-022-GOVERNED-MARKDOWN-EDITING`. The exact settled-turn fence comprises expectedStage, expectedRunId, expectedRunEventSequence and discardProposalEventId together: null only with no current unaccepted head, otherwise its exact CREATED id. Prove the current human-selected owner, actual settled interaction/effects, exact hash and explicit discard; refuse stale/foreign/competing identities before write. Under §10 commit exact reviewed postimage, completion receipt where anchored, snapshot/projection, draft disposition and any attempt retirement atomically, preserving phase and invalidating dependent stage/package proof. No StageEntry or new phase Run. Ordinary no-active Save retains its strict body. Direct source/artifact editing remains read-only in EXECUTION/QA/COMPLETE; external signed-source drift uses exact reconciliation/pause under §21, then human Return before further authoring. Uncertain write retains §34.5 settlement without blind replay or source reconciliation disguised as stale Save. Separate title/archive/Git commands retain their own admission.

```text
POST /api/work-items/:workItemId/runs
body { mode: "INTERACTIVE" } | { mode: "INTERACTIVE", continueFromRunId: RunId, expectedAdoptedArtifactRefId: ArtifactRefId | null } | { mode: "INTERACTIVE", expectedTerminalRunId: RunId }
-> Run

All public stage Start branches are strict INTERACTIVE objects. Require a human-selected R1/R2/DESIGN/PLAN/R3 phase, its exact current WorkItem decision epoch, actual source/context/readiness and drained Save/publication/provider custody. The runs endpoint retries the exact pending marked receipt when no consuming Run exists; for a retained unmarked zero-Run receipt it permits deliberate same-phase Start without inventing a new human decision or retroactive entitlement. START_RESEARCH is the separate human decision in §11.1. A new Run records humanDecisionId, without a phase transition or new historical StageEntry. Linked Continue/Retry preserves exact same-phase predecessor/draft/question and epoch, re-proves current material and §35.12 binding, and refuses stale/foreign/competing identities. Pre-admission refusal reports its exact technical prerequisite without selecting or blocking the human phase.

The independent terminal-attempt branch binds the exact current same-WorkItem/same-phase FAILED/BLOCKED/CANCELLED predecessor and human epoch, with no active/undrained effect or unsettled publication/Save. It abandons assistance lineage without changing old Run/events or the selected phase. Do not infer that request from Retry refusal. Select current configuration without inheriting old dialogue/question binding; preserve durable human decisions and actual pending effects.

Reject mixed/unknown command keys, stale epochs, foreign/older predecessors or competing custody. Recheck exact identities/context/configuration after awaited preparation and in the guarded Run transaction. A linked Run binds continuedFromRunId to its actual predecessor, with same WorkItem/stage/role, decreasing attempt order and no cycle; drain old effects before transport and preserve terminal facts. Retained accepted-conformance history is inspection evidence under §11.1, not a current restart exception. No assistance branch selects phases or admits AWAITING_SIGNOFF, EXECUTION, QA or COMPLETE.

POST /api/runs/:runId/input
body { text, requestEventId: "event_<uuid>" | null }
-> HUMAN_INPUT_RECEIVED RunEvent

Derive STAGE interaction from the exact current Run and ordered events. Recheck material, session, phase and drained effect custody under `GW-DOC-LIFECYCLE-CONTEXT` and §35.12 before input commit. Apply §10 OPEN/null discussion or REQUIRED_INPUT/question identity. Refuse PROCESSING, CLOSED, stale authority or competing turns. An unaccepted draft permits discussion. Preserve routine linked replacement. Schedule the productive turn asynchronously after commit and return without waiting for provider completion.

POST /api/work-items/:workItemId/stage-decision
body { expectedStage: Exclude<WorkStage, "COMPLETE">, expectedApprovalId: ApprovalId | null, expectedDecisionSequence: number, expectedSourceSha256: Sha256, expectedRunId: RunId | null, expectedRunEventSequence: number, decision: HumanStageDecision }
-> WorkItemDecision

Use §11.1's exact human owner/target and persisted source/decision-sequence CAS. No Run means expectedRunId=null and Run-event sequence 0; otherwise bind the actual exact Run/event maximum. Preapproval requires expectedApprovalId=null (omission canonically defaults to null); signed EXECUTION/QA admits RETURN only with its exact non-null current Approval. Unknown, mixed, stale or foreign identity refuses before effects. Return the committed WorkItem receipt. Publication/initialization failure after receipt+phase commit reports technical settlement without replaying or rolling back that decision.

POST /api/work-items/:workItemId/readiness-repair
body { expectedStage: "R3", expectedRunId: RunId, expectedRunEventSequence: number, expectedDecisionSequence: number, expectedSourceSha256: Sha256, proposalEventId: RunEventId, revisionSha256: Sha256 }
-> WorkItemDecision

Call guarded `submitReadinessRepair` under §11.2. The client cannot submit target selections or replacement bytes. Return the set receipt after settlement. Conflicts use §34.5 HTTP 409.

POST /api/work-items/:workItemId/stage-document
body { expectedStage: "R1" | "R2" | "DESIGN" | "PLAN" | "R3", expectedSourceSha256: Sha256, expectedDecisionSequence: number }
-> ArtifactRef

This explicit Create draft command binds the persisted selected phase/source/decision sequence, exact repository/manifest and settled Save/publication/process custody. Resolve canonical path and schema template server-side; exclusively create only if absent, preserve existing regular-file bytes, verify readback and register the real current ArtifactRef. No client path, GET mutation, source fabrication, AI invocation or phase/status change. Unavailable prerequisites remain technical diagnostics.

POST /api/run-events/:proposalEventId/adopt
body {}
-> ArtifactRef

Only separate GOVERNANCE consent or reconciliation of retained already-durable intent uses this ingress. Current lifecycle draft publication uses stage ACCEPT. The persisted proposal content cannot be replaced by the request.

POST /api/run-events/:proposalEventId/reject
body {}
-> ARTIFACT_PROPOSAL_DISPOSITIONED RunEvent

POST /api/work-items/:workItemId/resume
body {} (R1/R2/DESIGN/PLAN/R3/AWAITING_SIGNOFF, BLOCKED) or { executionTaskId, expectedApprovalId, expectedRunId } (EXECUTION) or { expectedApprovalId, roundEventId, holdEventId, expectedCandidateHash, expectedReviewSequence, expectedRunEventSequence } (AWAITING_ACCEPTANCE/BLOCKED)
-> WorkItem

Parse exactly one strict command branch and prove its correspondence to the persisted current owner before source reconciliation, proof preparation or any mutation; repeat admission under the owner guard at commit. Empty-body Resume is restricted to the listed BLOCKED pre-signoff stages; it cannot resume EXECUTION or QA. Pre-signoff Resume requires the actual resolved prerequisite and no competing/undrained effect. Apply §10 hold consumption for its unique current ENTRY/ACCEPT/LINKED operation; the sole permitted active Run is that hold's exact settled or proved-uninvoked predecessor. All other pre-signoff Resume requires no active Run and existing admitted-Run/sign-off blocker proof. An unresolved Save request or adoption intent must settle first under its own custody law. Restore ACTIVE and continue only the exact entitled operation, without accepting or signing. Wrong branch or unresolved prerequisite refuses before source reconciliation or mutation. Post-signoff Resume requires EXECUTION/ACTIVE or BLOCKED, the exact current Approval, selected BLOCKED task and latest controlling terminal Run, no competing active/undrained task effect, resolved prerequisite, fresh signed authority, dependency and applicable capacity proof. Recheck all identities, entitlement and budgets in the transaction. Ordinary Run-terminal block returns only that task to TODO without reserving capacity; later exact start admits a fresh baseline BUILDER under existing law. Linked QA readmits only its exact entitled REVIEWER/REMEDIATOR continuation under §38, with fresh workspace/session and no budget reset. Recompute aggregate under §21; unrelated siblings remain eligible. Unknown or exhausted entitlement refuses; actual stale authority follows the explicit applicable return. No historical workspace reuse or persisted optimistic token.

For QA Resume apply §38.3 exact resolved hold admission; return the committed WorkItem and request automatic settlement, not a task Run.

For an unresolved `EXECUTION_CONTINUATION_FAILED` under §21, apply the same execution Resume body and common admission checks above, with expectedRunId identifying the exact terminal predecessor. Require the unique unresolved event and still-entitled successor; recheck event, retained method/model and entitlement in the transaction. Create that successor with fresh context/workspace/session and required QA linkage, task RUNNING and aggregate ACTIVE atomically. No ordinary TODO fallback, extra event/budget on failed recheck or predecessor mutation; §21 owns lineage and exhaustion.

POST /api/work-items/:workItemId/signoff
body { expectedPackageHash, approvedBy }
-> Approval

`GET /api/work-items/:workItemId/signoff-package` is valid only for ACTIVE/AWAITING_SIGNOFF after the human readiness decision. It proves the current exact source, R3/PLAN and resolved material, working-tree/baseline bytes, executable task structure/refs, §38.1 verification sufficiency and canonical package hash; no model CONFORMANCE_PASSED gate is required. The read performs no reconciliation, lifecycle mutation or execution authorization. Return the exact package only on proved currentness; preserve actual typed stale/precondition errors. Under §11.2 the recompute uses the new owning-stage ArtifactRef closure after a repair; no Approval or historical package hash is edited, and any hash displayed before the repair is stale.

`GET /api/work-items/:workItemId/signoff-package/artifacts?expectedPackageHash=<Sha256>` observes the prospective package, not signed Approval membership. Require exactly one parsed Sha256 query value; malformed/missing/repeated input is 400. Recompute the same ACTIVE/AWAITING_SIGNOFF package and return its persisted exact human-reviewed PLAN/R3 roots and complete material closure, unique and id-ordered, without GET-side snapshots. Prove identical WorkItem/path/role/layer/hash/baseline material; changed hash is 409/CURRENT_STATE_CONFLICT and actual stale/precondition errors retain their types. No partial closure, persistence, reconciliation or lifecycle/Approval/task effect. Exact artifact-content reads never substitute changed bytes. Browser identity binds WorkItem/package hash and discards superseded responses; Sign off independently repeats the proof. Source remains separately sourceSha256-bound; existing Approval/history contracts are unchanged.


`GET /api/work-items/:workItemId/current-approval` returns the current execution Approval for the exact WorkItem or null according to §6 and the canonical lifecycle/completion evidence, not a task-count approximation or the latest historical row at a pre-sign-off position. `GET /api/work-items/:workItemId/approvals` returns the persisted Approval history for that exact WorkItem in canonical approvedAt/id order, including historical approvals without task rows; it does not manufacture an Approval from reached stage or a prospective signoff package. `GET /api/work-items/:workItemId/approvals/:approvalId/artifacts` validates both IDs and same-WorkItem ownership and returns the exact immutable signed root-plus-dependency ArtifactRefs through the existing approval closure and baseline-byte verification owner. Missing/foreign Approval, missing closure or inconsistent baseline/hash fails via the existing typed HTTP error boundary; do not return partial membership or a prospective signoff package. All three queries are observational, valid for current/historical inspection including EXECUTION/AWAITING_ACCEPTANCE/COMPLETE, and perform no reconciliation, writes, lifecycle transition or authorization. The UI parses responses with existing ApprovalSchema/ArtifactRefSchema compositions, queries by exact WorkItem/Approval identity, and treats loading/error as unresolved rather than claiming signed or unsigned membership. Current and historical selections remain independent; signed membership is independent of currentness/editability.

The existing exact Approval artifacts GET also admits a closed criterion-filtered query: exactly one `taskId` (canonical ExecutionTaskId) and exactly one `acceptanceRef` (canonical AuthorityRef), both required together, with no other query key. With no query parameters retain the full closure read above unchanged. Reject duplicate, missing-half, unknown or malformed query input as HTTP 400 / INVALID_REQUEST. Resolve WorkItem and selected Approval ownership and the exact persisted task against that Approval's signed PLAN using the existing canonical task/closure owner. Missing or foreign WorkItem/Approval/task returns the existing not-found boundary; an otherwise valid reference not in that task's signed acceptanceRefs is a current-state conflict, not permission to inspect another task's authority. Use the same exact signed manifest and authority ArtifactRef verification as §38.1. Success is the existing `ArtifactRef[]` carrier with exactly one element: the matching signed ArtifactRef from the verified closure, with original id/path/hash/baseline, never a synthesized artifact or a path/string projection. Absent/ambiguous/corrupt signed resolution rejects through the existing observational error boundary; never return an empty or unrelated success. Operational failures retain their existing classification. The filtered read is valid for exact historical Approval/task as well as current inspection; it requires neither current sequence nor current source/authority freshness and cannot grant current proof or mutation. It creates no material, Run, approval or state. The browser binds it to exact WorkItemId/ApprovalId/ExecutionTaskId/AuthorityRef query identity, parses the existing canonical array and requires exactly one matching returned member before navigating by ArtifactRefId through existing signed document inspection; loading/error/mismatch is unresolved. No manifest parser, new route, aggregate response, DTO or persisted association. The sequence-bound current QA observation and command admission independently enforce §38.3 and retain its semantic proof diagnostics.

POST /api/work-items/:workItemId/reconcile-authority
body { expectedOwner } (AWAITING_SIGNOFF), { expectedOwner, expectedApprovalId, expectedReviewSequence } (AWAITING_ACCEPTANCE), { expectedOwner, expectedStage, expectedRunId } (pre-signoff), { expectedOwner, expectedApprovalId } (idle EXECUTION), or { reason: "RECOVERY_BUDGET_EXHAUSTED", expectedApprovalId, executionTaskId, expectedRunId } (aggregate-blocked EXECUTION)
-> WorkItem

`expectedOwner` binds a previously observed diagnostic STALE_AUTHORITY owner, not a selected human destination. Re-prove the exact WorkItem/Run or signed Approval/review identity, actual stale condition and physical drainage under the existing guard; restored/different/foreign identity refuses. Authoring reconciliation retains the selected phase; signed reconciliation and the exact exhausted-budget branch pause current EXECUTION/QA under §21, preserving tasks/history and without new authoring entry, Run or budget reset. Source reconciliation owns source projections. Only §11.1's unified human RETURN chooses the reached authoring destination using the WorkItem decision stream and its CAS. Strict §34.5 body/stage correspondence and precise diagnostics remain; no repository edits or inferred phase changes.

`approvedBy` is a non-empty human-readable local operator identity confirmed by the user. Sign-off independently repeats §38.1 verification-sufficiency admission before materializing tasks. The UI submits the exact currently displayed `SignoffPackage.packageHash`; the hash is not an editable browser-owned field. If the package changes between display and mutation, sign-off fails and the UI must refetch/review the new package.

POST /api/runs/:runId/cancel
body {}
-> Run

Cancelling a pre-signoff STAGE Run terminalizes it without advancing stage; settle its exact unaccepted head under §11. Unresolved Save request, accepted decision effect or continuation hold refuses ordinary cancellation until settled under §§10/11/21, preserving custody. Post-signoff Cancel first proves exact current Approval/task/latest Run and owned drive with admissible settlement; an unowned active Run awaiting §21 recovery refuses. Win the settlement before interruption: atomically mark that Run CANCELLED, block only its task, and recompute aggregate under §21. Only after commit interrupt/drain its exact provider/gate effects and abandon/retain workspace as evidence; a refused Cancel never interrupts the winner, and capacity is retained until drain. Human cancellation never triggers automatic retry; explicit resume is required.
```

All operator mutations enforce current state/preconditions under the per-WorkItem mutation guard. Any command that performs asynchronous inspection before its commit boundary reloads canonical DB state inside the final transaction and re-runs every DB-decidable admission check before persistence. A stale concurrent command is rejected rather than overwriting the winning transition. The guard is released in `finally` on success or failure and is never used as crash-recovery authority. The thin CLI uses only the health/tick/auth commands explicitly exposed by its v1 command surface; lifecycle mutations remain UI calls to these same HTTP endpoints.

## 19. Browser observation contract

v1 has no browser streaming transport and introduces no aggregate workflow-observation DTO.

The browser reads the existing canonical values through ordinary HTTP queries. For the selected WorkItem, the single-WorkItem query is the current WorkItem owner; the queue-list snapshot is not used as the only current-state observation.

While any Run for the selected WorkItem is active, the UI polls through the normal TanStack Query policy:

```text
GET /api/work-items/:workItemId
GET /api/work-items/:workItemId/runs
GET /api/runs/:runId/events?afterSequence=<last-seen>   # for each active Run
```

Historical RunEvents required to derive reached history are loaded from the same existing per-Run endpoint; no duplicate history API/model is introduced.

The browser owns exactly one `QueryClient`:

```ts
new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: 0,
    },
    mutations: {
      retry: false,
    },
  },
});
```

The selected WorkItem, active WorkItem Run list and active RunEvent queries use a 1000 ms interval while relevant Runs are active. No query or mutation relies on TanStack Query's implicit retry/focus/reconnect behavior as workflow behavior.

When an active Run is first observed terminal, the browser performs one terminal drain before exposing the resulting next action:

1. fetch RunEvents after the last seen sequence once more;
2. refetch the selected WorkItem;
3. refetch affected task/artifact/source-diagnostic/sign-off-package queries;
4. derive reached history/current attention from the resulting canonical values.

If canonical values temporarily show an unobserved reaction (for example a committed WorkItemDecision receipt and selected phase are observed before its publication or entitled Run), mutation controls remain suppressed and the affected queries are refetched. The browser never invents a missing phase transition or Run.

Successful mutations explicitly invalidate/refetch affected canonical query keys. Polling and the coherence barrier are presentation behavior, not another state mechanism. Missing an interval loses no information because RunEvents are persisted and sequence-ordered.

OpenCode token/progress deltas are not exposed by Order v1.

## 20. Local transport security

v1 binds the Order daemon to loopback only.

The daemon token is exactly one `secureTokenHex()` value from §3 stored at `<order-state>/daemon-token`.

- if the file does not exist, startup creates it without following a symlink, with owner read/write permission only, and writes exactly the 64-character token;
- if the file exists, startup requires a regular non-symlink file, owner-only access and exactly 64 lowercase hexadecimal characters before reusing it;
- inability to prove those file-safety conditions is a startup failure rather than permission weakening or token regeneration.

The CLI uses that exact token only through the Bearer header contract in §18.

On successful one-time connect-token consumption the daemon creates a fresh `secureTokenHex()` browser session id, stores only that id in daemon memory, and sends exactly:

```text
Set-Cookie: pontivus_order_session=<64-lowercase-hex>; Path=/; HttpOnly; SameSite=Strict
```

`Domain`, `Expires`, `Max-Age` and `Secure` are omitted. v1 is deliberately loopback HTTP rather than HTTPS, so a Secure-cookie contract is not invented. The cookie is therefore a host-scoped browser session cookie, while daemon memory remains the actual validity authority; daemon restart invalidates every prior browser session id.

Every browser mutation requires both a currently valid `pontivus_order_session` and an `Origin` header exactly equal to the daemon's own loopback origin. Missing, `null`, or different Origin is rejected. Because the shared browser helper retains default `cors` fetch mode, `Referrer-Policy: no-referrer` does not suppress the real Origin on those mutation requests; this behavior is grounded in [GW-DOC-EXTERNAL-FACTS §12.4](../references/external-facts.md).

- CORS is not enabled for other origins;
- the OpenCode child server is never exposed to browser code.

## 21. Interruption recovery

v1 has no worker lease subsystem and no retry counter/table. Signed operation recovery and `effectKey` retirement are owned by §40.2/§40.4 and consume this section's fresh-baseline replacement and physical-settlement law without a new state table or provider-invented command.

For post-signoff operational recovery Order derives the action key:

```text
(executionTaskId, role, triggerEventId)
```

For that exact key count only admitted `PROVIDER_FAILURE` Runs. The first permits automatic replacement and the second blocks the task. A shutdown, restart or involuntary abort of an owned drive is `COORDINATOR_INTERRUPTED` regardless of count. It preserves provider losses, checkpoint history and semantic repair charges and always entitles the interrupted action to continuation after settlement. Never reclassify an explicit §18 Cancel, an actual failed gate, a command timeout or a provider failure as a daemon interruption. Neither operational classification spends semantic repair entitlement.

While entitled, retain `RUNNING`. Under §17 admit one successor per terminal predecessor with a new Run id, fresh P5-D1 checkout and fresh OpenCode session, preserving role, trigger and QA submission. Reconstruct only from the current Approval and admitted task, Run and event lineage. Replay the exact triggering candidate where applicable. A lost builder workspace requires fresh implementation from the baseline. Recheck remaining obligations against verified evidence under §§38 and 40 before continuing. Never reset to `TODO` or repeat a completed transition.

At daemon startup, establish physical settlement of the preceding daemon's effects under `GW-DOC-TECHNICAL-ARCHITECTURE` §21 before source reconciliation, candidate reconciliation, Run retirement or admission. A prior terminal Run alone is not physical drainage; if proof fails, refuse productive startup with the exact operational prerequisite. Then:

- establish shared DB integrity and exact durable WorkItem/Approval/task/Run/event ownership before independent recovery; uncertain shared ownership or transaction settlement refuses productive admission. Resolve owner/root identity before signed material; unavailable local material is not shared corruption;
- for each exact current post-signoff Run left `RUNNING` without a live drive, prove physical settlement, signed task membership and the lawful reaction before changing durable state. A mutating Run with atomically persisted candidate publication and terminal completion is already settled. For orphan `candidate/patch.diff`, reconcile only from verified retained evidence and byte-identical regenerated patch/changed-path set; commit the missing publication and completion instead of charging a loss. Proved absence of orphan publication evidence or proved interruption without a candidate publication obligation admits `FAILED / COORDINATOR_INTERRUPTED`; never infer absence from missing proof, unreadable evidence or a regeneration mismatch. Abandon the interrupted workspace, never reuse it for productive work;
- apply the action-key rule above, §40 request settlement, task state and aggregate reaction atomically. Recheck current identities and sequence before commit. Never charge or retire an already committed terminal. Pre-Run failure follows the continuation law below;
- if locally unavailable signed material, orphan evidence or other required proof prevents the exact reaction or aggregate decision at cold recovery or live drive termination, preserve available evidence, retain the last committed Run/task/WorkItem facts, and defer only after exact physical settlement. Do not infer a loss, block, success, candidate loss or entitlement. Expose the actual operational prerequisite through existing owner diagnostics, refuse competing mutation or launch that would bypass settlement, for that owner. A later readiness/refill pass retries the same exact proof at the recovery owner, not the cold-start procedure or a same-Run provider launch. A proved current invalid specification or stale authority pauses signed delivery and exposes the concern for §11.1 human handback; where no successor entitlement is proved, do not append a continuation-failure event. Handback requires independent positive proof of the controlling cause and exact persisted Approval membership, never unavailable bytes;
- apply §23 capacity and refill to deferred recovery and continuation; durable state is retained until a controlling reaction is proved.

For preapproval recovery, establish physical custody and exact persisted owner first. Settle admitted §10 Save custody before ordinary reconciliation: exact postimage completes once, exact base aborts once, other/unproved observations retain scoped conflict and §34.5 diagnostics. Reconcile §11's exact pending human publication receipt or historical durable intent, including receipt-before-intent interruption, without a second human decision or phase replay. A current marked receipt may start its sole entitled Run after publication/initialization and physical effects settle; an unmarked historical receipt, old StageEntry or material/hold alone cannot start one. Never launch accepted conformance or infer a new phase. Preserve historical holds and dialogue/input/proposal evidence; stage recovery binds the current human epoch and same-phase operation under §18. For an actually admitted interrupted Run, the capture contract below distinguishes settled, uninvoked, interrupted and unproved transport; classify that Run only after drainage, preserving the selected WorkItem phase/status. Missing source does not hide metadata or prevent §11.1 human Return.

Capture every current STAGE transport under §10, including initial, accepted conformance and subsequent input triggers. The shell must await successful durable PREPARED capture before any prompt request or permitted deterministic resend. The daemon verifies exact Run, trigger, kind, prompt, session and binding, persists and read-back/hash-verifies request.txt and prepared.json, commits the corresponding PROVIDER_DIAGNOSTICS_RECORDED event and only then acknowledges PREPARED. Failure before acknowledgment forbids transport. Check ownership and cancellation again immediately before submission. CONFIRMED and UNCONFIRMED describe attempted transport and cannot authorize it.

Both §25 follow-ups require confirmed PRODUCTIVE lineage. Under the Run guard verify the ordered prefix in §34.6 and commit PREPARED once for the permitted next kind. This consumes that kind even if submission is uncertain. The existing same-ID transport reconciliation for PRODUCTIVE and FORMAT_REPAIR creates no new request. For R3_CORRECTION also verify successful completion, rejected material evidence and current §11.2 selection. Only the original owner may dispatch that correction once. Never resend it, recreate it on restart or substitute a new session. On cancellation, interruption or loss of ownership, drain outstanding effects and use the existing interrupted-turn reaction unless already settled. A rejected proposal alone cannot justify resuming a correction.

This ordering applies to new STAGE_STARTED encodings under §10. After proving prior effects drained and the exact current admitted trigger with no settled result, validate the complete durable Run history and applicable capture identities. For current-policy triggers, absence of a committed PREPARED diagnostic for that exact PRODUCTIVE trigger proves no productive submission. Retain unreferenced partial evidence without treating it as a committed capture or transport authority. If PREPARED exists, its interval includes both before and after transport. CONFIRMED, UNCONFIRMED or absent submission after PREPARED with no settled result all use the conservative interrupted-turn reaction after proof of drainage. Do not infer submission from PREPARED or non-invocation from missing confirmation. For retained history without the current admission law require positive settled-result evidence or existing interruption and custody proof. If history, trigger, evidence or physical custody is unreadable, corrupt, ambiguous or unproved, retain the last committed facts and expose the actual prerequisite without restarting or fabricating failure. A settled result takes precedence and is never replayed.

For an explicit assistance replacement, prove the current human epoch, exact same-stage input/draft/question lineage and §35.12 binding, then retire an active predecessor only atomically with admission after preparation/drain. Preserve admitted feedback without synthetic input or repeated consent. A preparation refusal creates no authoring phase transition or semantic WorkItem hold. A drained interrupted turn without settled result may terminalize the actually active Run FAILED/COORDINATOR_INTERRUPTED; terminal predecessors remain unchanged. No abandoned-Run relaunch, automatic accepted-conformance replay or automatic retry of refused recovery.

An `EXECUTION_CONTINUATION_FAILED` (§10) represents failure before an entitled successor exists, not an admitted Run failure or second terminal result of the predecessor. `PRODUCTIVE_INVOCATION_FAILED` and `VALIDATION_FAILED` retain their admitted-Run meanings; `OBSERVATION_RECORDED` is noncontrolling. Preserve prior action-key losses and repair attempts. Failed preparation adds no Run, loss or repair and cannot create new entitlement. Only actual invalid specification or stale authority permits the corresponding §17 return; local prerequisite/readiness failure blocks that task with aggregate reaction. Derive current unresolved failure from the unique event on the exact latest terminal predecessor under current Approval with BLOCKED task and no successor, separately from the predecessor's own terminal failure. No independent status/counter, duplicate annotation, automatic retry at tick/restart, foreign reuse or interrupted-Run charge. Explicit §18 Resume rechecks actual blocker resolution, then admits precisely the retained entitled role/trigger/submission and budget once; successor admission resolves the event by lineage, not a disposition field. Failed preparation/recheck retains the original block without new Run/event/budget. Actual later stale authority follows explicit current reconciliation; historical annotation remains inspectable. An admitted successor's subsequent failure follows its own Run history. Explicit human resume does not erase historical losses or create unlimited retry.

Before classifying a preparation, execution or QA prerequisite as failed, distinguish temporary unavailability from a proved blocker. If a known required resource is temporarily inaccessible and the same unchanged prerequisite can be checked read-only, defer under the local proof rule above. After drain, retain the last committed owner, expose the diagnostic and recheck once per existing §23 readiness/refill pass, including after restart. On restoration revalidate authority, ownership, capacity, sequence and entitlement before automatic continuation or §38 settlement. No extra timer, Run, retry charge, hold or Resume for this wait. A terminalized interrupted drive retains its §17 successor entitlement. An actual failed precondition, missing required declaration, proven corrupt proof or unresolved environment defect follows the blocking rules below and §38. This distinction also applies before recording EXECUTION_CONTINUATION_FAILED or VERIFICATION_HELD. Existing blocks and human cancellation retain §18 admission. Workbench observes durable facts only.

Post-signoff validation routing is deterministic:

- `ALREADY_SATISFIED` at V1 is accepted only when the BUILDER explicitly emits `TASK_ALREADY_SATISFIED` after inspecting the fresh baseline and the coordinator independently proves the workspace changed-path set is empty. That result atomically terminalizes the current BUILDER Run as `COMPLETED / ALREADY_SATISFIED`, sets the ExecutionTask `ALREADY_SATISFIED`, and, if all tasks are now successful terminals, applies §38.1: all-no-op enters COMPLETE/ALREADY_SATISFIED; a mixed set with any CANDIDATE_DONE enters AWAITING_ACCEPTANCE/ACTIVE with null outcome and atomic OPENED, including when the last task finishes as no-op. Zero diff without the explicit semantic result is provider-output failure, not successful no-op;
- `SPEC_INVALID` is not worker-repairable: pause current signed delivery under the human handback rule below;
- `PRECONDITION_FAILED` blocks the current ExecutionTask without automatic retry; explicit Resume under §18 requires actual resolution of the prerequisite under the existing Approval;
- one repairable `TEST_FAILURE`, `REVIEW_FAILURE` or `CHANGE_BLOAT` may create one REMEDIATOR Run for that failure class; recurrence after that repair blocks;
- `ENVIRONMENT_BLOCKED` blocks without consuming semantic repair budget;
- `SCOPE_BREACH`, `GOVERNANCE_BREACH` and `BLOCKED_FOR_REANALYSIS` pause current signed delivery without blind repair;
- `APPROVAL_STALE` identifies changed material's earliest owner diagnostically; it pauses delivery and does not select the human authoring destination.

For every task-local block, cancellation or exhausted budget, apply GW-DOC-WORK-LIFECYCLE §2.2 atomically from post-update current Approval task facts. All-success uses §38. A proved out-of-scope specification/authority defect pauses the existing EXECUTION or QA owner as BLOCKED: retire competing active old-Approval Runs, block unfinished tasks, preserve successful members and exact causal history, and drain effects before releasing capacity. The diagnostic target is not a phase command. Only §11.1's explicit human RETURN selects a reached authoring phase and retires productive ownership; old Approval history is never rewritten or reused as fresh authority. Actual resolved operational task/QA holds retain their existing same-Approval Resume law; fresh authority after handback requires human progression and explicit new sign-off.

For P4 execution presentation, the current `ExecutionOwner` and `ValidationBoundary` are derived only from the current Approval's tasks plus their canonical Runs/RunEvents. Historical task selection is not an input. A validation pass/failure from an earlier candidate/Run is not reusable as the current boundary unless the P6 candidate-chain rules above make it part of the exact current candidate. No execution-owner or validation-progress field is persisted.

## 22. Productive configuration and filesystem-access contract

Operator-owned productive configuration is one canonical strict value:

```ts
type OpenCodeModelRef = Readonly<{
  providerID: string;
  id: string;
}>;

type OrderConfig = Readonly<{
  version: 4;
  model: OpenCodeModelRef | null;
  repositoryRoots: readonly AbsoluteDirectoryPath[];
  referenceRoots: readonly AbsoluteDirectoryPath[];
}>;
```

The canonical Zod schemas for these concepts live in `src/core/contracts.ts`; no CLI/installer/daemon copy or DTO shape exists.

The productive config is versioned UTF-8 JSON at the installed stateRoot/config.json; **current v5** shape and authoritative Project reference grants are specified by §35.12. Historical v4 grammar retained above is migration input only. Physical writes remain under the existing owner-only atomic replacement and Settings expected-hash activation; no secondary config file, browser producer or environment/default fallback.

Config v4 invariants:

- when `model` is non-null, `providerID` and `id` are non-empty and contain no NUL;
- `model === null` is the sole canonical unconfigured-model state;
- `repositoryRoots` is a unique list of absolute canonical path identities that were proven as exact Git top-level realpaths when connected, and may be empty as a non-productive configuration state;
- live filesystem/Git/project-manifest validity is a readiness concern, not config-file parse validity, so a formerly valid configured root may remain represented while unavailable/drifted and can be repaired or disconnected through Settings;
- every currently READY target has a valid root `pontivus-order.toml` and READY targets have unique `ProjectManifest.projectId` values;
- a WorkItem repository must equal one configured target repository exactly; descendant containment is not a WorkItem-selection rule;
- `referenceRoots` remains a unique list of stored canonical path identities with STAGE-only read semantics; live availability is validated by readiness before productive use;
- every configured target repository and reference root is pairwise path-disjoint after canonical resolution, so STAGE external-reference permission cannot re-enter a target repository outside its admitted provider workspace;
- WorkItem source/document location is resolved inside each selected repository through §32, never through OrderConfig.

Config v4 is retained only as historical/migration input under §35.11; the current daemon/ordinary CLI contract is v5 in §35.12. Legacy v4 model and unscoped reference roots never supply productive values under v5. The installer retains exact old-state evidence for explicit per-Project adoption or separately approved recovery without copying settings to every configured Project.

For each STAGE OpenCode session, reference-root permissions retain the existing deny-first exact `external_directory` semantics. Target repositories and the WorkItem root do not become generic external-reference permissions.

Under current §35.12 there is no installation-global productive model. Every new Run resolves its model through its exact registered READY Project's explicit default or assignment-specific selection, without fallback to v4 model or another Project. Historical v4's singular model remains migration evidence only.

Host-edge environment remains deliberately narrow:

- `PONTIVUS_ORDER_BIND`: default `127.0.0.1:7347`; non-loopback values are rejected;
- `PONTIVUS_ORDER_STATE_ROOT`: source/development/install-time state-root selection;
- `PONTIVUS_ORDER_OPENCODE_BIN`: source/development launcher override; productive installation fixes the exact private binary;


OpenCode receives the existing explicit environment/private provider namespace. Provider secrets remain OpenCode-owned and are not fields of `OrderConfig`.

## 23. Daemon scheduler contract

The periodic coordinator scheduler is internal to `orderd` and uses one standard `setTimeout`; there is no scheduler package or second scheduling abstraction.

v1 has one fixed schedule:

- one tick immediately after startup recovery/preflight succeeds;
- after that tick settles, arm one `setTimeout` for exactly 3600 seconds;
- after every timer-originated tick settles, arm the next 3600-second `setTimeout`;
- at most one coordinator tick and one future timer are active at a time;
- each decision pass leaves owned task drives alone. For an unowned current RUNNING task, first establish exact durable identity and physical settlement under §21; an unowned persisted active Run requires the exact interruption/candidate recovery before any successor, never same-Run relaunch. Local unavailable proof defers only that owner; a terminal predecessor admits only the unique §17/21 continuation, classified preparation failure or exhaustion reaction. An unresolved continuation failure leaves the task BLOCKED and is not eligible for automatic continuation. Cold-start custody/integrity recovery runs once; live readiness rearm requests the same ordinary bounded decision pass, which may retry an exact deferred owner under §21;
- a timer callback never queues a second timer-originated tick while a coordinator tick is active; the next timer is armed only after the active tick settles;
- manual daemon/CLI `POST /api/tick` is rejected with a stable conflict response while a tick is already active; the Workbench browser never uses this operational command;
- normal signed task admission is automatic; browser task-scoped Start is retired. At each existing refill/recovery pass, also settle current ACTIVE QA rounds even when no task is eligible or active, under §38.3; this settlement consumes no task slot and does not create a Run;
- use the one existing scan of current Approvals for admitted roots, with a fixed four-task limit shared by ordinary and QA work: count distinct task IDs owned by existing execution drives (including between-role gaps, preparation and invalidated effects not yet drained) and the exact in-progress admission under the existing short decision exclusion, once per task. RUNNING is durable lifecycle state, not by itself a slot reservation. After §21 custody and durable ownership proof, a physically settled unowned task awaiting recovery/continuation does not reserve a slot; it must reacquire capacity under the same exclusion before any task effect or successor Run admission, including after material restoration. A drive may release ownership only after exact effect drain and durable settlement or the proved §21 local deferral; uncertain ownership/commit is fail-closed, never an unreserved live effect. Register the drive before releasing admission exclusion, including linked Resume and startup continuation; if registration fails retain admission exclusion/ownership or fail closed. No separate reservation subsystem, persisted claim or counter. First traverse existing eligible recovery/continuation in approvedAt/Approval id and planTaskId/task id order with the same one-per-WorkItem first traversal; then ordinary/queued eligibility, preferring WorkItems without admitted tasks; repeat traversals within capacity. EXECUTION/ACTIVE TODO and the sole current queued QA_REVIEW_REQUESTED or retained admitted SUBMIT at QA are alternative branches, not separate queues. Skip historical, unavailable and ineligible work; retain exact refused task IDs for the whole pass so local refusal cannot hide eligible siblings or abort unrelated Approvals. Actual stale authority or proof loss for queued QA follows §38.3 return/hold; actual SPEC_INVALID follows §17. Never infer semantic failure from operational inability. Recheck exact admission and canonical identities in the transaction; no substitution in the rejected attempt. Internal sign-off, ordinary or QA Resume, QA request admission, round opening/replacement, drained slot release and readiness restoration request one coalesced readiness-aware pass, deferred until any current decision pass releases; no busy loop or second timer;
- timer firing itself never creates an OpenCode Run. Only the admitted ordinary TODO-to-RUNNING BUILDER, admitted queued CANDIDATE_DONE-to-RUNNING REVIEWER under §38.3, or exact RUNNING-task continuation under §17 may do so. No eligible work produces NO_WORK.

Scheduler state is not another durable domain concept. After §21 establishes prior physical effect settlement, recover workflow from durable execution/task/Run state.

The productive user-level systemd unit defined by P4 supervises the daemon process only. It does not own or duplicate this scheduler. Order makes no guarantee of periodic execution while the supervised `orderd` process is not running.

## 24. Browser/CLI session bootstrap

The daemon token file is the CLI trust root.

`order open` runs on the installed VM by default and opens a foreground, temporary HTTPS UAT gateway on its non-loopback private IPv4 interface addresses, using the same TCP port as the existing loopback-only daemon. It requires OpenSSL for a one-day self-signed certificate with IP-address SANs and TLS 1.2 or newer; the certificate/key are invocation-local temporary files removed on gateway shutdown. On success:

1. all private-IP HTTPS listeners are bound before any connect token is minted;
2. the CLI authenticates to the unchanged loopback daemon with its owner-only Bearer token to mint one `secureTokenHex()` connect token, valid for 60 seconds;
3. the CLI prints an `https://<VM-private-IP>:<daemon-port>/connect?token=<one-time-token>` URL per bound interface and the certificate SHA-256 fingerprint;
4. the remote browser opens one printed URL; the gateway forwards browser HTTP requests only to the fixed loopback daemon. It rejects unrecognized Host/Origin, CLI-only paths and browser mutations without an exact HTTPS Origin, strips incoming Authorization/forwarding metadata, and rewrites the admitted browser mutation Origin to the daemon's exact loopback origin;
5. the one-time `/connect` response passes through the existing browser session cookie with the `Secure` attribute added for HTTPS. All other existing daemon authentication, session, CSRF and application semantics remain the authority. The gateway exists only while the foreground `order open` command is running, and closes on signal or failure.

The gateway must not bind a public interface or claim to configure VM, hypervisor, cloud or firewall port forwarding. An installation with no private IPv4 interface or without certificate generation fails explicitly instead of silently weakening transport. The browser must be able to reach a printed VM private address/port and explicitly verify the self-signed certificate fingerprint; Order does not silently trust a new certificate or change host trust stores.

`order open --no-tunnel` suppresses the UAT gateway entirely and retains the original one-shot local-only bootstrap:

1. read and validate the owner-only daemon token from §20;
2. mint one authenticated 60-second connect token via the loopback daemon;
3. write exactly one `http://<PONTIVUS_ORDER_BIND>/connect?token=<one-time-token>` URL to stdout;
4. consume the token once in the same-machine browser; establish the unchanged §20 session and redirect to `/`.

Core v1 does not shell out to `open`, `xdg-open`, `start`, or a browser-opener npm package. Automatic system-browser launching is outside the v1 correctness path and may be added only through a separately grounded packaging/integration decision.

The connect response uses `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.

The one-time token exists in daemon memory only, is never persisted, is accepted exactly once before its 60-second expiry, and is then removed whether consumed successfully or expired.

A browser without an authenticated local session may load only the connect/help surface, not project/work state.

Additional command:

```text
POST /api/auth/connect-token
Authorization: Bearer <daemon-token>
body {}
-> { "token": "<64-lowercase-hex>", "expiresAt": "<IsoDateTime>" }
```

This response is an authentication command result, not a domain semantic type.

## 25. Provider semantic output

Every productive response yields one ordered array of provider-emittable `RunEventPayload` values. Select the encoding before dispatch from the admitted Run role and stage. Only STAGE in R3 uses the Readiness projection below for every turn, including both follow-up kinds. All other turns use one JSON array of canonical events. Never select by response content or fall back between encodings.

Derive the prompt, all §10 request projections and pure batch admission from the same canonical union and captured Run role, stage, schema, offered material, signed task/gate and linked QA identities under §§10–11/37/38. Exclude human and coordinator events. Constrain representable fields in the schema and check the complete array before persistence or effects. Require complete literal `content` for proposals. Correlate each lifecycle role with its producing stage, null layer, deterministic path and exact captured hash or established absence. GOVERNANCE admits only existing project target/layer/hash tuples under §37.2. Never allow independent field combinations or Order-source targets. Retain exact request evidence. §11 rechecks live authority and postimages.

For §11.2 constrain each nested edit to an offered upstream tuple in that same projection. Provider-emittable tags by Run role are:

| Run role | Allowed provider tags |
|---|---|
| `STAGE` in R3 | `AGENT_MESSAGE_FINAL`, `HUMAN_INPUT_REQUESTED`, `ARTIFACT_PROPOSAL_CREATED`, `OBSERVATION_RECORDED` |
| `STAGE` outside R3 | `AGENT_MESSAGE_FINAL`, `HUMAN_INPUT_REQUESTED`, `ARTIFACT_PROPOSAL_CREATED`, `STAGE_OUTCOME_PROPOSED`, `STAGE_COMPLETED` (assistance result only), `OBSERVATION_RECORDED` |
| `BUILDER` | `AGENT_MESSAGE_FINAL`, `TASK_ALREADY_SATISFIED`, `GATE_CHECKPOINT_REQUESTED` (§37.6), `OPERATION_REQUESTED` (§40.3), `STAGE_BLOCKED` with `owningStage = EXECUTION`, `OBSERVATION_RECORDED` |
| `REMEDIATOR` | `AGENT_MESSAGE_FINAL`, `OPERATION_REQUESTED` (§40.3), `STAGE_BLOCKED` with `owningStage = EXECUTION`, `OBSERVATION_RECORDED` |
| `REVIEWER` | `REVIEW_PASSED`, `REVIEW_FAILED`, `OPERATION_REQUESTED` (§40.3, `READ_ONLY` only), `OBSERVATION_RECORDED` |

All other RunEvent tags are coordinator/human-owned, including `STAGE_STARTED`, retained `STAGE_ENTRY_RECORDED`/`STAGE_DECISION_RECORDED`, `STAGE_SAVE_REQUESTED`, `STAGE_SAVE_ABORTED`, `STAGE_SAVE_COMPLETED`, `STAGE_CONTINUATION_HELD`, `STAGE_CONTINUATION_RESUMED`, `HUMAN_INPUT_RECEIVED`, `AGENT_ACTIVITY_RECORDED`, proposal disposition, conformance, `PRODUCTIVE_INVOCATION_FAILED`, `EXECUTION_CONTINUATION_FAILED`, provider failure, gates, authority/repository drift, `VALIDATION_*` and `CANDIDATE_*`. `STAGE_BLOCKED` remains decodable for retained STAGE history and current signed execution roles, but a current STAGE producer cannot emit it. Current WorkItemDecision receipts are never provider-emittable. A valid-shaped but role-forbidden provider event is invalid output.

For STAGE specifically, the productive producer contract and the consumer validator bind the same complete-array grammar in §10. In particular, a non-controlling turn that would leave the Run OPEN is invalid unless it contains exactly one non-blank `AGENT_MESSAGE_FINAL`.

**Readiness projection.** GW-DOC-OPENCODE-INTEGRATION-V1 §9 frames one strict JSON object per header line and its ordered document bodies. Derive the advertised header schema and its decoder together. Preserve event order, tags, required and optional fields and contextual constraints from §10 except for these exact substitutions. Exclude Order-supplied fields from both allowed and required properties at every depth. Reject attempts to supply them. Keep the canonical event schemas unchanged.

| Header value | Order reconstruction |
|---|---|
| R3 proposal with `tag`, `rationale`, nonblank `text`, `evidence`, `result`, `edits`, `deviations` and applicable scope and registration fields below | Expand the proposal line into the proposal followed by its AGENT_MESSAGE_FINAL using the supplied `text` and `evidence`. Reject a separate message on proposal turns. Take `content` from the first body labelled R3. Bind role, null layer, path and base hash or absence from the unique captured R3 tuple and `supersedesProposalEventId` from the captured draft head, including explicit null. |
| Required `result` (FINDINGS or CLEAR) and `edits` (an array of distinct owner names in R1, R2, DESIGN, PLAN order, omitting unaffected owners) | Build `assessment`. Require one subsequent complete body per name in that order. Pair each with its unique offered `editBases` entry for owner, ArtifactRef, path and base hash. Only Order derives dependent revalidation under §11.2. |
| Proposal `deviations` lists `{owner, passage}` for each existing conflict. Use an empty list for omissions or no conflict. Input requests retain §11.1 `scopeEvidence` without the hash. | Bind `sourceSha256` from the admitted Work request. Resolve each nonblank literal passage exactly once in its owner's captured base, counting overlapping matches. Reject absent or ambiguous matches. Construct §11.1 UTF-16 ranges without normalization. |
| Optional proposal-level `registrationRequest` | Resolve the selections into §10 additions under §37.2. |

Without a proposal require zero bodies. CLEAR and registration-only FINDINGS each require the R3 body alone and an empty edit list. Never infer CLEAR or omitted fields from the bodies. Capture required identities before dispatch and preserve them through follow-up projection. Missing capture is a precondition failure. Never substitute current disk values for captured identities. Reconstruct directly into §10 events, then validate the entire canonical batch, currentness and combined package under §§11–11.2. Only admitted canonical events can supply a revision, consent digest or publication input. The encoding creates no additional persisted proposal or authority.

**Follow-up selection.** Select by the failed validation step, never by conversation text or exception wording. Per productive trigger permit at most one tool-disabled FORMAT_REPAIR. In R3 alone, evaluate the complete batch from the productive response or its successful re-encoding for one tool-disabled R3_CORRECTION. The correction is terminal. Never repeat, reverse or parallelize these steps. Failed re-encoding stops the turn. All requests share the original deadline.

- **FORMAT_REPAIR** may only request a complete re-encoding under the same admitted contextual contract, preserving content bytes. For R3 cite the failing structural rule without quoting rejected material. Verify identical bytes for every recoverable original body before admission. Reject ambiguous body boundaries or changed material. In R3 malformed encoding, duplicate JSON keys, broken framing or a missing declared body are formatting failures. A well-formed but forbidden role, event, field or identity, duplicate or unoffered owner, extra or reordered body, invalid source selection or contradictory batch fails admission without repair. An intact batch omitting a required owner from both the declaration and the bodies proceeds to material comparison.
- **R3_CORRECTION** applies only to a confirmed, completed STAGE response in R3/ACTIVE that passed schema, complete-batch, authority, identity and freshness checks and contains one R3 proposal and one final message only. Require one correction when the remaining defects are confined to missing or ineffective required document replacements detectable under §§11.1–11.2, missing eligible owner rows or bindings under §37.2, or missing downstream reference coverage under §37.4. A failed CLEAR with a provable omission requires FINDINGS. Collect independent discrepancies against the proposed package before dispatch. Never infer dependent defects from an unreadable prerequisite.

Any other failure excludes automatic correction, including conflicting sources, remapping, stale material, unauthorized effects, missing evidence, unresolved human decisions and transport failure. Preserve the applicable failure or input path. A valid required-input request never triggers correction.

For R3_CORRECTION supply the §34.6 discrepancies and original obligations in the same admitted session with unchanged binding, trigger, context, offered tuples and draft head. Narrow the output projection to exactly one complete R3 FINDINGS proposal plus one nonblank final message. Require the original scope citations in the replacement for subsequent consent checks. Reapply the full original admission path and §11.2 before persisting either event. Never combine batches or synthesize a result. Invalid correction output, including malformed framing, fails through `PROVIDER_FAILED / OUTPUT` with evidence for every attempted request. Preserve the actual classification for cancellation, drift, interruption or transport failure.

Order does not depend on legacy structured-output APIs.

## 26. OpenCode V2 state and reconciliation

Order owns:

```text
<order-state>/opencode/
├── home/
├── config/
├── data/
├── state/
├── cache/
└── opencode.db
```

The provider child receives the private HOME/XDG roots, dedicated `OPENCODE_DB`, `OPENCODE_DISABLE_PROJECT_CONFIG=1`, `OPENCODE_DISABLE_CLAUDE_CODE=1`, `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1`, `OPENCODE_DISABLE_AUTOUPDATE=1` and the Order-owned auth secret. `/etc/opencode` must be absent. The OpenCode build bound by `GW-DOC-EXTERNAL-FACTS` always includes its embedded Web UI in foreground `serve` and exposes no UI-only disable switch; Order therefore keeps the provider on its private random loopback listener and never exposes, forwards, links or consumes that UI. `OPENCODE_PURE=1`/`OPENCODE_DISABLE_EXTERNAL_SKILLS=1` are defense in depth only unless certified.

The v1 OpenCode version family and compatible client range are owned by `GW-DOC-EXTERNAL-FACTS`. Order starts exactly `opencode serve --hostname 127.0.0.1 --port 0`, parses only the pinned loopback startup endpoint, and requires authenticated `GET /api/info` (`client.server.info()`) to report a supported family version within 60 seconds, recording the observed version as readiness evidence. Plain foreground serve is retained; `--service` is not used.

Before productive use, Order also proves the repository `AGENTS.md` set is already resolved material P1 authority as required by [GW-DOC-OPENCODE-INTEGRATION-V1 §3](../architecture/opencode-integration.md).

For every new/replacement session Order creates the session at the exact Run workspace, switches to the model retained in that Run's immutable Project-specific instruction binding, reads actual model state back, installs the exact §22/§7 permission profile and only then updates providerSessionId. A replacement never consults current Settings or a historical installation-global default.

Only one request is admitted at a time per session. Persist the triggering Order RunEvent before prompt admission. The productive prompt ID is the deterministic shell projection:

```text
openCodePromptId =
  "msg_" +
  sha256Hex(
    canonicalJson({
      contextHash,
      runEventId: triggeringRunEvent.id,
      runId
    })
  )
```

For a §25 follow-up, `productivePromptId` is the original ID above and `kind` is the authorized §10 follow-up kind. Derive its ID as `"msg_" + sha256Hex(canonicalJson({ kind, productivePromptId }))` using UTF-8 and lowercase hex. Each request has exactly one ID. Admission for the OpenCode build bound by `GW-DOC-EXTERNAL-FACTS` remains idempotent for the same Session/input ID. Transport uncertainty never creates a follow-up or a fresh ID.

Before admission Order records the current `session.get().time.idle`, calls `session.prompt`, waits for strict idle advancement, reads the resulting `succeeded | failed | interrupted` outcome, and only on `succeeded` retrieves the final assistant result through `session.context`. Outcome without the idle advancement and `session.active` are not terminal authority. Event streaming and experimental `session.wait` remain non-authoritative.

Every productive turn has a 3600-second wall-clock bound. At expiry Order interrupts the session; inability to prove terminal success through the normal projection becomes `PROVIDER_FAILURE`.

Provider loss on post-signoff Runs follows §21's action-key budget. Read-only pre-signoff stage uncertainty may replace the session from canonical context except to resume or reissue an R3_CORRECTION. Mutating candidate state is never reconstructed from provider conversation/session state.

Credentials remain OpenCode-owned. Guided `order setup` uses the same private provider environment/database. When existing config plus private credentials cannot prove the configured model available, setup executes `opencode --standalone auth login` without a provider argument so the pinned OpenCode CLI owns provider/method selection. Order then starts its normal pinned private foreground OpenCode server in setup mode without requiring a preselected model, calls V2 `client.model.list` for the setup location, filters to entries with `enabled === true`, presents their exact `providerID/id` identities, and requires the operator to choose one before writing `OrderConfig`. The ordinary productive server path still requires the selected model and rejects it unless the same V2 catalog reports that exact entry enabled.

`order provider login <provider>` remains an explicit maintenance command and executes exactly `opencode --standalone auth login <provider>` in the same namespace. Because authentication in the OpenCode build bound by `GW-DOC-EXTERNAL-FACTS` calls `requireInteractive()` for key/form/code flows, setup/login inherit stdin/stdout/stderr from the current TTY and are not bounded-output semantic processes. Login text and secrets are never parsed or persisted by Order; the V2 model catalog is used only to select/verify the exact model identity written to canonical config.

## 27. UI state rule

TanStack Query owns daemon/server state in the UI.

Presentation-local state uses ordinary React component state, URL/search parameters, or refs.

v1 has no global client-state store.

Client state must not own WorkItem lifecycle, Approval, ExecutionTask state, Run status, canonical artifacts, proposal disposition or verification result.

## 28. UI composition boundary

P6 does not prescribe a feature-directory hierarchy. Order-specific UI composition may remain directly under `ui/src/` and is split only when the present semantic responsibility or independently testable boundary requires it under [GW-DOC-TECHNICAL-ARCHITECTURE §7](../architecture/technical-architecture.md).

Reusable Order-local primitives live in `ui/src/primitives/` only when they own a present reusable UI responsibility. They must remain project-neutral, vendor-clean, and free of deprecated Radix/Tremor imports or higher-level Order domain semantics.

## 29. External integration certification

Before `orderd` admits productive effects it validates the applicable deterministic local portion of this certification against [GW-DOC-EXTERNAL-FACTS](../references/external-facts.md): exact Bun pin, §21 physical custody and lock capability, SQLite §15 capabilities and actual engine version, Git binary/version/required commands, and exact OpenCode server/client version/readiness through authenticated server info and configured provider/model availability as applicable. Preserve configuration-capable startup under GW-DOC-TECHNICAL-ARCHITECTURE §34.13; an unavailable model/account/root blocks affected productive work, not authenticated Settings.

The following boundary invariants constrain implementation. Verification consumes `GW-DOC-VALIDATION-STANDARD`; Order repository agent permission and execution consume `GW-DOC-AGENT-OPERATING-RULES`.

- **State-root/XDG + daemon-token boundary:** an absolute `PONTIVUS_ORDER_STATE_ROOT` wins; relative `PONTIVUS_ORDER_STATE_ROOT` is rejected; absent override uses an absolute `XDG_STATE_HOME/pontivus-order`; absent XDG uses absolute `HOME/.local/state/pontivus-order`; relative XDG/HOME values are rejected rather than resolved against cwd; no usable absolute base fails startup. A missing daemon-token file is created as a non-symlink owner-only file containing exactly one 64-lowercase-hex `secureTokenHex()`; an existing unsafe, symlinked, incorrectly permissioned or malformed token file fails startup rather than being accepted or silently replaced.
- **OpenCode:** exact `opencode serve --hostname 127.0.0.1 --port 0` foreground bootstrap; bounded parsing of the loopback startup endpoint; 60-second authenticated exact-version readiness against `GW-DOC-EXTERNAL-FACTS`; private HOME/XDG/DB; failure when `/etc/opencode` exists; pinned project/Claude discovery-disable flags; admitted provider-workspace/instruction closure under `GW-DOC-OPENCODE-INTEGRATION-V1`; deny-first role permissions including `.git` and `.git/*` read denial plus mutating signed-scope capability envelopes with final immutable-path/symlink edit denies; multi-resource patch authorization; exact deterministic `msg_` prompt-id derivation; same-session/same-type same-id admission does not create a second user input; strictly advanced `time.idle` plus `succeeded | failed | interrupted`; successful final context retrieval; 3600-second productive-turn bound/interrupt; no `session.active`, experimental wait or event-stream correctness dependency.
- **Bun/Linux runtime boundary:** startup rejects any `process.platform` other than `"linux"`; the installed Bun and `@types/bun` exactly match `GW-DOC-EXTERNAL-FACTS`; `Bun.serve` binds only the configured loopback address with `development: false`; `Bun.TOML.parse` parses a UTF-8 manifest string that is then rejected on canonical-schema failure; `Bun.Glob` uses exactly the §14 options; UUID generation matches the canonical prefixed UUIDv4 grammar; the secure-token helper returns exactly 64 lowercase hexadecimal characters from a 32-byte `crypto.getRandomValues` call and no secret/token path uses `Math.random`; `Bun.CryptoHasher("sha256")` matches known SHA-256 vectors while `Bun.hash` is absent from canonical identity code; `statfsSync(stateRoot).type` accepts only the four §15 Linux filesystem magic values and the SQLite smoke test also passes; the one-shot/re-armed timer tests prove one immediate startup tick, exactly 3600 seconds between re-arms and no overlapping coordinator ticks.
- **Process cancellation boundary:** every spawned external command receives explicit argv/cwd/allowlisted env and is started with `detached: true`; unattended/correctness-bearing commands use bounded captured output, while the sole operator-facing provider-login path inherits the TTY and produces no parsed semantic evidence; Order does not pass Bun `timeout`/AbortSignal as cancellation authority. The integration fixture starts a child that itself starts a long-lived descendant, then proves both timeout and explicit cancellation follow the same Linux group path: `process.kill(-pgid, "SIGTERM")`, at most 5 seconds of bounded wait, signal-`0` existence check, `process.kill(-pgid, "SIGKILL")` if still present, child settlement, and final group nonexistence before the operation settles.
- **Git:** registered root equals `git rev-parse --show-toplevel`; every execution Run uses `git clone --no-local --no-checkout -- <source> <workspace>`, exact baseline verification/detached checkout/clean start, with Git system/global config and prompting disabled; candidate capture proves NUL-delimited no-rename changed paths including untracked files, temporary-index `--intent-to-add` inclusion of new files, binary/full-index/no-renames patch hashing, replay into a separate fresh checkout, and exact regenerated patch-hash/changed-path equality; gitlinks/submodules are not traversed automatically.
- **Artifact/evidence safety:** committed material hashes come from Git blob bytes at the approved commit; proposal/adoption accepts regular files only and rejects canonical targets outside repository root; evidence writes/readback reject escape/symlink/non-regular targets and evidence HTTP retrieval requires an exact persisted `(runId, EvidencePath)` reference plus current SHA-256 equality.
- **Package/lockfile boundary:** `package.json` contains exactly the direct runtime and dev dependency groups in [GW-DOC-EXTERNAL-FACTS §2](../references/external-facts.md), every version string is exact with no range/tag, `.bun-version` and `.node-version` exactly match `GW-DOC-EXTERNAL-FACTS`, committed `bun.lock` is present, and `bun ci` succeeds without changing either manifest or lockfile. The direct-dependency set contains none of the excluded convenience packages in [GW-DOC-EXTERNAL-FACTS §8](../references/external-facts.md), including router, jsdom/happy-dom, React Testing Library and Vitest-browser packages; transitive declaration/runtime helpers such as `@types/node`, `undici-types`, `playwright` and `playwright-core` are accepted only as lockfile-owned transitives of the declared direct dependencies.
- **TypeScript/build behavior:** the `tsc` build bound by `GW-DOC-EXTERNAL-FACTS` is the type-check authority and no compiler API is imported; the effective compiler options exactly match [GW-DOC-TECHNICAL-ARCHITECTURE §2](../architecture/technical-architecture.md): `target: "ESNext"`, `lib: ["ESNext","DOM","DOM.Iterable"]`, `module: "Preserve"`, `moduleResolution: "bundler"`, `moduleDetection: "force"`, `jsx: "react-jsx"`, `allowImportingTsExtensions: true`, `verbatimModuleSyntax: true`, `isolatedModules: true`, `strict: true`, `noEmit: true`, `types: ["bun"]`; `node node_modules/vite/bin/vite.js build` succeeds without `@vitejs/plugin-react`; the production bundle mounts with `react-dom/client.createRoot`; Vite config contains the required `tailwindcss()` plugin and application CSS contains exactly one `@import "tailwindcss";`; any explicitly authorized targeted Vitest case uses `environment: "node"` without a jsdom/happy-dom/browser-environment override.
- **Playwright/browser protocol behavior:** an explicitly authorized targeted browser check uses the Playwright-owned Chromium boundary under the Node pin in `GW-DOC-EXTERNAL-FACTS`; browser admission preserves fresh 64-lowercase-hex one-time connect tokens, single consumption, expiry rejection after 60 seconds, `303 Location: /`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, exact `pontivus_order_session=<64hex>; Path=/; HttpOnly; SameSite=Strict` attributes with no Domain/Expires/Max-Age/Secure, explicit browser `credentials: "same-origin"` with default cors mode, same-origin mutations carrying the exact real `Origin`, rejection of missing/null/wrong Origin, unauthenticated work-state rejection while the liveness-only `/api/health` remains public, Run/RunEvent polling/catch-up and absence of any required browser WebSocket/SSE transport. Firefox/WebKit are not certified v1 targets.
- **Serialization/time behavior:** the exact §3 24-character `IsoDateTime` parser/generator rejects offsets, extended years, variable fractions and invalid dates; canonical JSON requires recursive key sorting, array-order preservation, exact primitive escaping, and rejection of unsupported/non-finite/cyclic values; `TextEncoder` bytes are passed to the byte-only SHA-256 helper for non-ASCII text; package/task/context hashes are byte-for-byte deterministic for identical canonical inputs.
- **Browser state/schema behavior:** one QueryClient has exactly the §19 defaults; active Run/RunEvent polling is exactly 1000 ms and stops when inactive; successful mutations invalidate/refetch only affected keys; component-local presentation state remains React-local; URL/search state uses only native URL/URLSearchParams/History APIs and no router/global-state package is present. All HTTP/persistence/provider/config ingress that maps to canonical semantics rejects unknown object keys and proceeds only with the owning strict Zod schema's parsed value.
- **Local UI boundary:** repository-local primitives use only authorized public dependencies and pass project-neutral/vendor-clean plus Radix/Tremor forbidden-import checks; no private-source provenance is required at runtime or certification.
- **Workbench UI contract:** implementation conforms to the current `GW-DOC-WORKBENCH-UX-V2`, `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2`, `GW-DOC-WORKBENCH-THEME-V1` and `GW-TR-103-ASTRYX-FOUNDATION-CONFORMANCE` contracts on the real SPA. The affected UI change is assessed for canonical workflow-state/rail projection, selected-WorkItem observation, renderer-to-primitive coverage, responsive composition, current-action/feedback ownership, System/Light/Dark parity and pinned-Astryx interaction/accessibility behavior. Superseded queue/inspector, generic Panel/side-index, feature-local component and legacy theme systems are not preserved as compatibility behavior.
- **Source/config v2 boundary:** fresh-install config contains only exact validated target repositories plus the separate WorkItem root; duplicate project ids fail; broad parent target roots are not crawled; WorkItem root canonical realpath is disjoint from target repositories, reference roots and state root; v1 config does not start productively until explicit v2 reconfiguration succeeds.
- **Portable-source boundary:** exact source grammar/front-matter rejection, schemaId -> kind single mapping, template render/parse round-trip, duplicate-id diagnostics, moved-unchanged identity preservation, exact R1 source projection and productive-boundary targeted read-only freshness inspection are proven without a second parser or source reader.
- **Guarded Markdown writes:** exact-hash mismatch is non-mutating; same-old-hash writes cannot both succeed; preserve same-directory exclusive staging, file/parent fsync and readback. R3 readiness remains read-only in the human editor; arbitrary repository/candidate/runtime writes remain rejected.
- **Source-backed approval/schema:** sign-off binds a required non-null source SHA-256; V0/V1 reject changed/missing/invalid/duplicate/ambiguous source state before productive execution; fresh SQLite v2 creation includes the source projection and source-bound approval columns, and unsupported legacy schema versions fail before mutation.
- **Markdown workbench browser contract:** controlled creation, diagnostics/navigation and exact Save/Cancel/dirty/conflict behavior follow `GW-DOC-MARKDOWN-WORKBENCH`; phase decisions and stage Runs follow `GW-DOC-WORK-LIFECYCLE` and §§11.1/18; signed/candidate material remains protected.

Startup/CI evidence records the actual OpenCode, Bun, Node, TypeScript, Git and SQLite versions it observed. Package/lockfile certification records the exact frontend/library versions. The authoritative dated facts and provenance are in [GW-DOC-EXTERNAL-FACTS](../references/external-facts.md).

An external upgrade invalidating any certification item is P4/P6 material.

## 30. Implementation contract

A P7 implementation plan may decompose these contracts into repository changes, but it may not alter their semantic fields/invariants, HTTP and current SQLite-v7 contracts, source/approval binding, dependency direction, local host boundary, no-OOP/no-DTO rule or the technology/integration contracts owned by GW-DOC-TECHNICAL-ARCHITECTURE.

Any required change to those items returns to DESIGN/P6.


## 31. WorkItem source grammar, template catalog and predecessor contracts

§32 identifies the portable grammar and catalog used for current WorkItems. The predecessor installation layout and superseded lifecycle rules here are migration evidence only. No runtime layout selection or additional transport/persistence/UI DTO family is introduced.

#### Exact WorkItem source grammar (P6)

#### Source path

`WorkItemSourcePath` is a normalized POSIX path relative to `workItemRoot`. It is a distinct scalar because it resolves against a different root.

The canonical schema accepts only a non-empty relative path that does not start with `/` or `./`, does not end with `/`, contains no backslash or NUL, contains no empty/`.`/`..` path segment, and ends in `.md`:

```ts
const WorkItemSourcePathSchema = z.string().refine(isWorkItemSourcePath, "invalid WorkItemSourcePath");
```

`isWorkItemSourcePath` is one core helper implementing exactly those rules; call sites do not reinterpret path syntax independently.

#### Front matter

The file is UTF-8 text without a byte-order mark. v1 source grammar requires LF line endings; CRLF/mixed-line-ending source is invalid rather than normalized silently. Order-generated files use LF.

The first line is exactly:

```text
---
```

The metadata is one strict JSON object terminated by the next standalone `---` line.

Example:

```markdown
---
{
  "formatVersion": 1,
  "id": "work_550e8400-e29b-41d4-a716-446655440000",
  "projectId": "example-service",
  "concernIds": ["workflow"],
  "schemaId": "defect-v3"
}
---
# Agreement structure regression

## Observed behavior

...
```

The metadata contract is:

```ts
const WorkItemSourceMetadataSchema = z.strictObject({
  formatVersion: z.literal(1),
  id: WorkItemIdSchema,
  projectId: ProjectIdSchema,
  concernIds: z.array(ConcernIdSchema)
    .refine(unique, "duplicate concernIds")
    .refine((values) => values.every((value, index) => index === 0 || values[index - 1]! < value), "concernIds must be sorted")
    .readonly(),
  schemaId: WorkItemSchemaIdSchema,
  derivedFromWorkItemId: WorkItemIdSchema.optional(),
});
```

`derivedFromWorkItemId` is omitted for ordinary intake. It is used only when a completed investigation/audit creates a separately governed remediation WorkItem as required by `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`.

`formatVersion` versions only the portable front-matter grammar; `schemaId` pins the WorkItem workflow/template semantics. The two version concepts are deliberately named separately.

`kind` is not metadata; it is derived from `schemaId` through the canonical catalog.

Unknown metadata keys are rejected. `concernIds` are unique and lexicographically sorted in canonical source metadata; Order-generated sources always emit that order rather than creating byte churn from equivalent permutations.

#### Title/body

After front matter, the first non-empty body line must be exactly one level-1 Markdown heading beginning `# ` with non-empty text. That heading is the canonical human-readable WorkItem title.

The remainder is ordinary Markdown narrative governed by the pinned schema/template.

The source parser does not infer semantic section meaning from arbitrary heading text. Required template sections are validated only by the schema's exact structural rules, not by fuzzy keyword/title interpretation.

#### Source snapshot

One canonical semantic type represents a current validated source snapshot:

```ts
const WorkItemSourceSnapshotSchema = z.strictObject({
  path: WorkItemSourcePathSchema,
  sha256: Sha256Schema,
  metadata: WorkItemSourceMetadataSchema,
  markdown: z.string(),
});
```

`markdown` is the exact decoded UTF-8 source text whose bytes produced `sha256`.

No separate browser/persistence/source DTO variants exist.

Hash-guarded Markdown writes use one minimal canonical command result rather than transport-specific error parsing:

```ts
const ExpectedHashWriteResultSchema = z.discriminatedUnion("tag", [
  z.strictObject({ tag: z.literal("UPDATED"), sha256: Sha256Schema }),
  z.strictObject({ tag: z.literal("STALE"), currentSha256: Sha256Schema }),
]);
```

`STALE` is a non-mutating outcome. Invalid Markdown/metadata/role/state remains an ordinary invalid command and uses the existing HTTP error boundary; the browser never identifies a stale write by parsing an error-message string.

The shared scalar/command contracts are also canonical P6 types rather than repeated handler shapes:

```ts
const WorkItemTitleSchema = z.string()
  .min(1)
  .refine((value) => value === value.trim(), "title must not have outer whitespace")
  .refine((value) => !value.includes("\0"), "title must not contain NUL")
  .refine((value) => !value.includes("\n") && !value.includes("\r"), "title must be one line");

const MarkdownTextSchema = z.string()
  .refine((value) => !value.includes("\0"), "Markdown must not contain NUL")
  .refine((value) => !value.startsWith("\uFEFF"), "Markdown must not contain a BOM")
  .refine((value) => !value.includes("\r"), "Markdown must use LF line endings");

const ExpectedHashMarkdownWriteSchema = z.strictObject({
  expectedSha256: Sha256Schema,
  markdown: MarkdownTextSchema,
});

const CreateWorkItemSourceSchema = z.strictObject({
  projectId: ProjectIdSchema,
  schemaId: WorkItemSchemaIdSchema,
  title: WorkItemTitleSchema,
  concernIds: z.array(ConcernIdSchema).refine(unique, "duplicate concernIds").readonly(),
  derivedFromWorkItemId: WorkItemIdSchema.nullable().optional(),
});
```

HTTP handlers parse these exact canonical command values rather than reconstructing equivalent local request shapes. `derivedFromWorkItemId` is normalized to omission by the owning creation function before rendering source metadata, whose portable grammar omits the key when no parent exists.

#### WorkItem canonical projection (P6)

The runtime `WorkItem` remains the lifecycle aggregate projection, but its originating/classification fields become source-backed.

The v2 canonical shape is:

```ts
type WorkItem = Readonly<{
  id: WorkItemId;
  projectId: ProjectId;
  repositoryRoot: string;
  title: string;
  origin: string;
  schemaId: WorkItemSchemaId;
  sourcePath: WorkItemSourcePath;
  sourceSha256: Sha256;
  derivedFromWorkItemId: WorkItemId | null;
  stage: WorkStage;
  status: WorkStatus;
  outcome: WorkOutcome | null;
  concernIds: readonly ConcernId[];
  createdAt: IsoDateTime;
}>;
```

Rules:

- `id`, `projectId`, `title`, `schemaId`, `sourcePath`, `sourceSha256`, `derivedFromWorkItemId` and `concernIds` are a durable projection of the currently reconciled source, not independent authority;
- `repositoryRoot` is the current installation's resolved repository for `projectId` and is not written to Markdown;
- `origin` is non-authoritative system provenance. It is never operator input in v2 and is never used as originating intent. New browser-created rows use the exact system value `CREATED`; first registration of an externally authored source uses `DISCOVERED`;
- a projection mismatch is an invalid/stale source condition, never silently repaired by trusting SQLite over Markdown;
- `kind = workItemKindForSchema(schemaId)` whenever policy needs kind.

#### WorkItem schema catalog contract (P6)

```ts
const WorkItemKindSchema = z.enum([
  "CHANGE",
  "DEFECT",
  "INVESTIGATION",
  "AUDIT",
]);

const WorkItemSchemaIdSchema = z.enum([
  "change-v3",
  "defect-v3",
  "investigation-v2",
  "audit-v2",
]);

const WorkItemSchemaCatalogEntrySchema = z.strictObject({
  schemaId: WorkItemSchemaIdSchema,
  kind: WorkItemKindSchema,
  authoringDefault: z.boolean(),
});
```

The built-in catalog in `src/core/work-item-source.ts` owns the current schemaId → kind mapping and identifies the authoring default for each kind.

The authoring templates are owned in the same module as immutable Markdown strings keyed by schema id. They reference the owning lifecycle/functional document identifiers and do not copy the complete normative lifecycle rules.

Apply the immutable pin semantics of `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM` §6. Under `GW-DOC-TECHNICAL-ARCHITECTURE` §7 the core catalog resolves only current rows (Authoring default = yes). Other rows specify standalone conversion inputs only. Their historical outcomes describe evidence, with no new admission under a retired pin. Call sites do not maintain kind-specific switches.

| Schema | Authoring default | Intake template | R1 template | Later stage templates | Retained R1 outcome encodings | New R1 successful admission |
|---|---|---|---|---|---|---|
| `change-v1` | no | `change-intake-v1` | `change-r1-v1` | `delivery-r2-v1`, `delivery-design-v1`, `delivery-plan-v1`, `delivery-r3-v1` | `CONFIRMED`, `DISPROVEN`, `DUPLICATE`, `ALREADY_SATISFIED` | none |
| `defect-v1` | no | `defect-intake-v1` | `defect-r1-v1` | `delivery-r2-v1`, `delivery-design-v1`, `delivery-plan-v1`, `delivery-r3-v1` | `CONFIRMED`, `DISPROVEN`, `DUPLICATE`, `ALREADY_SATISFIED` | none |
| `change-v2` | no | `change-intake-v2` | `change-r1-v2` | `change-r2-v2`, `change-design-v2`, `change-plan-v2`, `delivery-r3-v2` | `CONFIRMED`, `DISPROVEN`, `DUPLICATE`, `ALREADY_SATISFIED` | none |
| `defect-v2` | no | `defect-intake-v2` | `defect-r1-v2` | `defect-r2-v2`, `defect-design-v2`, `defect-plan-v2`, `delivery-r3-v2` | `CONFIRMED`, `DISPROVEN`, `DUPLICATE`, `ALREADY_SATISFIED` | none |
| `change-v3` | yes | `change-intake-v2` | `change-r1-v2` | `change-r2-v2`, `change-design-v2`, `change-plan-v2`, `delivery-r3-v3` | `CONFIRMED`, `DISPROVEN`, `DUPLICATE`, `ALREADY_SATISFIED` | `CONFIRMED` only |
| `defect-v3` | yes | `defect-intake-v2` | `defect-r1-v2` | `defect-r2-v2`, `defect-design-v2`, `defect-plan-v2`, `delivery-r3-v3` | `CONFIRMED`, `DISPROVEN`, `DUPLICATE`, `ALREADY_SATISFIED` | `CONFIRMED` only |
| `investigation-v1` | no | `investigation-intake-v1` | `investigation-r1-v1` | none | `INVESTIGATION_COMPLETE`, `DUPLICATE`, `ALREADY_SATISFIED` | none |
| `audit-v1` | no | `audit-intake-v1` | `audit-r1-v1` | none | `AUDIT_COMPLETE`, `DUPLICATE`, `ALREADY_SATISFIED` | none |
| `investigation-v2` | yes | `investigation-intake-v2` | `investigation-r1-v2` | none | `INVESTIGATION_COMPLETE`, `DUPLICATE`, `ALREADY_SATISFIED` | Same kind-valid set, after human ACCEPT |
| `audit-v2` | yes | `audit-intake-v2` | `audit-r1-v2` | none | `AUDIT_COMPLETE`, `DUPLICATE`, `ALREADY_SATISFIED` | Same kind-valid set, after human ACCEPT |

The v1 template structures are intentionally small and reference the existing lifecycle/specification owners rather than copying their rules:

- `change-intake-v1`: Requested outcome; Current context; Constraints/non-goals; Evidence/references.
- `defect-intake-v1`: Observed behavior; Expected behavior; Reproduction/evidence; Behavior that must remain unchanged; Impact/context.
- `investigation-intake-v1`: Question; Why it matters; Known evidence/context; Investigation boundary.
- `audit-intake-v1`: Target under audit; Governing authority/criteria; Scope/exclusions; Requested evidence/verdict.
- `change-r1-v1`: Current state/absence; Evidence; Governing authority; Affected producer→consumer path; Downstream invariants; Unresolved facts; Verdict.
- `defect-r1-v1`: Observed symptom/reproduction; Proven root cause; Producer→carrier→consumer path; Downstream effects/invariants; Governing authority; Unresolved facts; Verdict.
- `investigation-r1-v1`: Question; Evidence for/against; Findings; Unresolved questions; Conclusion.
- `audit-r1-v1`: Target/criteria; Evidence by criterion; Findings; Verdict.
- `delivery-r2-v1`: Required observable outcome; Acceptance criteria; Scope/exclusions; Failure/negative behavior; Material compatibility/security/performance constraints.
- `delivery-design-v1`: Context/governing constraints; Goals/non-goals; Canonical owner/affected boundaries; Data/control flow; Decisions/rationale/alternatives; Failure behavior; Preservation/downstream invariants; Validation obligations.
- `delivery-plan-v1`: Exact task units/dependencies; requirement/design traceability; expected change surface; deletions/additions/modifications; validation sequence; canonical `order-tasks` block.
- `delivery-r3-v1`: Readiness verdict; evidence; adversarial findings; exact defective layer/return stage when not ready.

The v2 R1 authority-hygiene templates preserve the corresponding v1 R1 evidence structure and retained outcome encodings, but bind the current lifecycle-context V2 semantic snapshot. The prospective human-led admission constraint in the table applies independently of those retained encodings. Historical v1 templates retain their lifecycle-context V1 pins. `investigation-v2` and `audit-v2` remain human-accepted R1-terminal kinds and authorize no later lifecycle template.

The v2 delivery templates add only the authority-hygiene semantics owned by the corrected schema pins:

- `change-r2-v2`: P2 intent and R1 factual basis; a non-empty functional authority disposition table with columns `Requirement | Disposition | Canonical owner`; required observable outcome/delta; acceptance criteria; scope/exclusions; failure/negative behavior; material compatibility/security/performance constraints; open product/authority questions. Each disposition is exactly `REFERENCE | DELTA | LOCAL`; `REFERENCE`/`DELTA` require a `GW-*` canonical owner.
- `defect-r2-v2`: proven defect/root cause; the same non-empty functional authority disposition table/row grammar; expected corrected behavior; behavior that must remain unchanged; acceptance proving the original defect; regression/preservation acceptance; scope/exclusions; open product/authority questions.
- `change-design-v2` / `defect-design-v2`: kind-specific requirement-to-solution ownership plus the complete S7 design-content contract: canonical owner/boundaries; existing capability/reuse; behavior to replace/delete; genuinely necessary new concepts; technical/contracts/data-flow changes; decisions/rationale and rejected alternatives; preservation/downstream invariants; failure behavior; validation obligations. This does not change lifecycle semantics.
- `change-plan-v2` / `defect-plan-v2`: kind-specific exact implementation/remediation planning while carrying the complete `GW-DOC-SPECIFICATION-STANDARD` S8-S10 content contract: task objective/dependencies/traceability, module ownership/decomposition constraints and required architecture-feedback checkpoints, expected production and test/validation surface, required deletions/replacements, completion evidence, minimum-change forecast and complete logical verification contract, while retaining exactly one canonical `order-tasks` block as the sole executable-task representation.
- `delivery-r3-v2`: readiness verdict; authority topology review; P1-P7 traceability review; lifecycle package completeness; open decision/conflict ledger; evidence; adversarial findings; exact defective layer/return stage when not ready.

- `delivery-r3-v3`: retain the ordered v2 review obligations and authority references. Insert exactly one `## Findings` immediately after the verdict section. In `## Exact defective layer/return stage when not ready` identify the affected owners for the human without repeating findings or directing a transition. Keep concurrency checks in Adversarial findings. Use one Markdown block interpretation for validation and presentation. Only a document-level heading starts the section, which ends at the next heading of equal or higher rank or end of document. Ignore fenced examples. Reject missing, empty, duplicate or misplaced sections and contradictory result or edit data. Preserve the full source.

The v3 delivery schemas reuse the v2 intake through PLAN validators, including the R2 ledger grammar. §11.1 owns current R2 material and project-P3 admission. Resolve REFERENCE/DELTA through the selected project P3 source without a second lexical veto. Retain historical repository hygiene policy and independent R3 review of REFERENCE, DELTA and LOCAL. Apply retired template meanings only during conversion.


Artifact prerequisites are **not** copied into a second schema DAG. The schema selects the permitted stage/template set; prerequisite order and stage ownership remain resolved from `GW-DOC-WORK-LIFECYCLE` / `GW-DOC-LIFECYCLE-CONTEXT`. This is the local DRY consequence that must also be reflected when amending `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`.

#### Source diagnostics/reconciliation contracts (P6)

Invalid files must be visible even when no WorkItem can be materialized.

```ts
const WorkItemSourceDiagnosticCodeSchema = z.enum([
  "INVALID_SOURCE",
  "DUPLICATE_WORK_ITEM_ID",
  "UNSUPPORTED_SCHEMA",
  "UNRESOLVED_PROJECT",
  "UNRESOLVED_CONCERN",
  "SOURCE_RECLASSIFICATION_BLOCKED",
  "MISSING_SOURCE",
  "COMPLETED_SOURCE_CHANGED",
  "COMPLETED_SOURCE_MISSING",
]);

const WorkItemSourceDiagnosticSchema = z.strictObject({
  path: WorkItemSourcePathSchema.nullable(),
  workItemId: WorkItemIdSchema.nullable(),
  code: WorkItemSourceDiagnosticCodeSchema,
  detail: z.string().min(1),
});

const WorkItemSourceReconciliationSchema = z.strictObject({
  registered: z.array(WorkItemIdSchema).readonly(),
  updated: z.array(WorkItemIdSchema).readonly(),
  moved: z.array(WorkItemIdSchema).readonly(),
  unchanged: z.array(WorkItemIdSchema).readonly(),
  diagnostics: z.array(WorkItemSourceDiagnosticSchema).readonly(),
});
```

These are canonical typed results of the source boundary, not UI-specific DTOs. Diagnostics are derived from the current queue; Order does not introduce a diagnostics table, append-only log or daemon cache as another state owner. `GET /api/work-item-sources/diagnostics` performs the same canonical read-only scan/parse/classification used by reconciliation without applying projection mutations.

The reconciliation write path is deterministic:

```text
scan exact source files
  -> parse/validate all candidates
  -> detect duplicate stable ids before mutation
  -> resolve project/concerns/schema
  -> calculate desired WorkItem projections
  -> one SQLite transaction registers/updates projections whose source state is unambiguous
  -> diagnostics remain non-mutating for invalid/duplicate/unresolved candidates
```

The `registered`, `updated`, `moved` and `unchanged` sets are pairwise disjoint. `moved` means source path changed while the exact source SHA-256 stayed unchanged; a path change accompanied by changed bytes is `updated` and therefore follows source-change freshness.

A duplicate id detected by startup/explicit full reconciliation prevents either duplicate source from updating/materializing that WorkItem until resolved and remains a visible blocking queue diagnostic. Productive-boundary inspection is deliberately different: conforming to `GW-FR-013-PORTABLE-QUEUE-RECONCILIATION` and `GW-DOC-TECHNICAL-ARCHITECTURE`, it reads only the WorkItem's recorded source path and does not rescan the queue to discover another path, a moved source or a newly introduced duplicate. Invalid, missing, unresolved or valid-but-changed state of that recorded source is a source-boundary precondition/reconciliation-required condition for the attempted productive command: Order preserves the WorkItem's existing stage/status/outcome and rejects that command. A missing/moved/changed source becomes a lifecycle transition only through explicit reconciliation/save. No `SOURCE_INVALID`/`SOURCE_MISSING` WorkStatus variant is introduced.

Explicit source reconciliation applies valid title/body/concern changes and invalidates dependent proof without choosing an authoring phase (§11.1). Source schema/project reclassification remains allowed only for unprogressed IDEA with no STAGE Run; derivedFromWorkItemId is immutable. Forbidden changes retain SOURCE_RECLASSIFICATION_BLOCKED and the prior projection/classification. Signed invalidation pauses the existing owner under §§21/38.3 without adopting invalid bytes or choosing R1. Reads never apply plans. COMPLETE retains its immutable terminal projection and source-change/missing diagnostic.

#### Source create/update mutation

#### Create

Browser creation command is the canonical `CreateWorkItemSource` value parsed by `CreateWorkItemSourceSchema` in the canonical source/write-command subsection of this §31 contract.

The daemon:

1. resolves `projectId` to exactly one configured repository;
2. validates concerns against its manifest;
3. validates `schemaId` through the canonical catalog;
4. generates a new WorkItemId;
5. renders canonical Markdown from the schema template/title/metadata;
6. creates one source file exclusively under `workItemRoot`;
7. reads/hashes/parses it back;
8. reconciles/stores the WorkItem projection as IDEA/ACTIVE;
9. returns the canonical WorkItem.

If the source-file creation/read-back succeeds but SQLite projection persistence fails, the source file remains the authoritative durable producer. The daemon does not delete it or generate a replacement id; startup/manual reconciliation registers that same WorkItem id on the next pass.

The browser never constructs raw front matter itself.

#### WorkItem source edit

The source-save command is the canonical `ExpectedHashMarkdownWrite` value parsed by `ExpectedHashMarkdownWriteSchema` in the canonical source/write-command subsection of this §31 contract.

For `/api/work-items/:id/source`, the daemon:

1. inspects the current source bytes/projection without applying reconciliation;
2. requires current source hash == `expectedSha256`;
3. rejects direct UI source mutation when the WorkItem is `EXECUTION`, `AWAITING_ACCEPTANCE` or `COMPLETE`;
4. rejects direct source mutation while any Run for the WorkItem is active;
5. parses the proposed Markdown before writing and requires the stable id to remain the same;
6. permits `schemaId` and `projectId` changes only while the WorkItem is an unprogressed IDEA with no STAGE Run; `derivedFromWorkItemId` and stable id are immutable after creation; `concernIds` and title/body changes may occur pre-signoff;
7. immediately before the filesystem effect rechecks current WorkItem/active-Run admission and expected hash;
8. atomically writes the exact proposed Markdown through the source shell;
9. reads/hashes/parses the result;
10. persists the source projection and invalidates affected proof at the retained human-selected phase under §§10–12/18;
11. returns `ExpectedHashWriteResult { tag: "UPDATED", sha256: <new source hash> }`; the browser invalidates/reloads the canonical source and WorkItem queries.

A hash mismatch performs no write and returns `ExpectedHashWriteResult { tag: "STALE", currentSha256 }`. If the atomic source write succeeds but subsequent projection/lifecycle persistence fails, the daemon first attempts explicit reconciliation from the exact written bytes before returning. If that cannot complete, the response is an explicit reconciliation-required failure; it is not reported as though the filesystem mutation were rejected. The file is not blindly rolled back or rewritten.

There is no last-write-wins behavior and no merge algorithm. The expected-hash guard protects against stale state already observable when Order begins the write; v1 does not claim transactional locking against an unrelated external process racing the same filesystem path during that effect. Such external edits remain subject to subsequent source reconciliation/freshness checks.

#### Lifecycle Markdown editing

#### Editable roles

Direct operator editing admits only the lifecycle ArtifactRef roles owned by `GW-FR-022-GOVERNED-MARKDOWN-EDITING` in `GW-DOC-MARKDOWN-WORKBENCH`.

The target must be an existing regular `.md` repository file owned by the selected WorkItem and its current repository root. Direct editing is enabled only when the exact bytes decode as UTF-8 without BOM/NUL and already use LF-only line endings. A Markdown artifact that does not satisfy that text contract remains inspectable through the existing raw-content surface but is read-only; the workbench must not normalize its bytes merely by loading them into a browser textarea.

R3 remains read-only in the editor. Only §11.2 authorizes publication of reviewed upstream corrections. `GW-DOC-LIFECYCLE-CONTEXT` and `GW-DOC-WORK-LIFECYCLE` own assessment and progression.

`GOVERNANCE`, `PROJECT_MANIFEST`, `VERIFICATION_MATERIAL`, candidate files/evidence and every other role are not directly editable through the Markdown workspace. In addition, `artifactReturnOwner(artifact)` must be the current lifecycle stage or an already-reached upstream stage. If the WorkItem has returned to an earlier stage, any historical document owned by a later stage is read-only until normal progression reaches that stage again. `IDEA` permits only WorkItem-source editing because no lifecycle artifact stage has yet been reached.

#### Artifact save command

The artifact-save command reuses the same canonical `ExpectedHashMarkdownWrite` value from the canonical source/write-command subsection of this §31 contract; there is no artifact-specific duplicate request shape.

For `/api/artifacts/:artifactId/content`, PUT is accepted only for the editable roles above.

The daemon:

1. loads the canonical ArtifactRef and owning WorkItem;
2. rejects direct editing while the owning WorkItem is `EXECUTION`, `AWAITING_ACCEPTANCE` or `COMPLETE`;
3. rejects direct editing while any Run for the WorkItem is active;
4. proves the role is directly editable, the artifact owner is the current stage or an already-reached upstream stage, and path ends in `.md`;
5. proves current repository bytes hash to `expectedSha256` and the selected ArtifactRef hash;
6. immediately before the filesystem effect rechecks current WorkItem/active-Run admission and expected hash;
7. after `repository.ts` proves repository containment/symlink/regular-file preconditions, it invokes the shared `shell/file-write.ts` expected-hash replacement primitive;
8. reads/hash-verifies resulting bytes;
9. stores a new ArtifactRef snapshot with the same role/authority layer/path and new hash;
10. preserves the selected WorkItem phase with ACTIVE/null outcome and invalidates dependent assistance/package proof;
11. does not fabricate `CONFORMANCE_PASSED` except under the §11.2 repair disposition, which binds an explicit human repair receipt and exact postimage hash, never a provider assertion;
12. returns `ExpectedHashWriteResult { tag: "UPDATED", sha256: <new artifact hash> }`; the browser invalidates/reloads canonical ArtifactRef/WorkItem queries. A hash mismatch returns `STALE` and performs no repository write.

Current invalidation, exact write/receipt custody and post-effect settlement are owned by §§10–12/18/34.5. Explicit reconciliation may register current changed bytes without selecting a phase; GET remains observational. No blind replay or rollback of the human write.

#### Stage assessment of current material

The selected stage Run receives its exact deterministic document as draft material alongside governing context. Human editing never selects a phase or launches a Run. Revise R3 through its conversation. §11.2 supplies no editor Save path.

The deterministic path owner and real persisted snapshots remain canonical; drafts are not higher authority and arbitrary Markdown search is forbidden. Absent documents use the explicit phase-entry/Create draft initializer in §18, independently of AI or prior conformance output.

Human progression uses §11.1's exact receipt and reviewed material. AI result/conformance does not promote; changed bytes invalidate that attempted assistance result's proof.

Assistance output/conformance bindings use §12's exact known ArtifactRef, current role/path/bytes and pinned structural schema. The provider cannot invent persistence identity. Missing, ambiguous, wrong-role/path or stale output yields only the assistance diagnostic; human phase control remains §11.1.

#### Source-backed stage/context flow

Before every productive stage start/resume/promotion boundary:

```text
inspect current WorkItem source
  -> if reconciliation required: reject productive command with owning reconciliation reason
  -> else WorkItemSourceSnapshot
  -> resolve stage authority/upstream artifacts
  -> contextHash includes sourceSha256 as material root identity
  -> prompt projection
```

Productive inspection is non-mutating. Only the explicit reconcile/save paths apply a source projection/lifecycle change.

Prompt projection:

- R1: exact current WorkItem Markdown is included;
- R2: exact current WorkItem Markdown is included where source-backed P2 intent is required by `GW-DOC-LIFECYCLE-CONTEXT`;
- DESIGN/PLAN/R3: validated upstream artifacts remain the normal semantic carriers; raw source text is omitted unless the lifecycle context resolver says it is materially required;
- every pre-signoff source-backed stage context hash includes the exact source SHA-256 even when the source body is not rendered.

No prompt builder independently opens/scans a WorkItem source path.

`stage.ts` also obtains the current schema's stage template and allowed R1 completion set from the same `src/core/work-item-source.ts` catalog. It renders that template/instruction into the STAGE prompt alongside the stage decision boundary. INVESTIGATION/AUDIT therefore receive only their R1 template/terminal contract; CHANGE/DEFECT receive the delivery templates as they progress. `stage.ts` does not hard-code a second kind/outcome/template table.

#### Approval/source binding

`SignoffPackage` adds one required source identity field and v2-created `Approval` records carry the same binding:

```ts
SignoffPackage.sourceSha256: Sha256
Approval.sourceSha256: Sha256
```

Every Approval has the exact current source SHA-256 that participated in sign-off.

The approval package hash includes `sourceSha256` together with the existing exact signed package material. Concretely, the P6 `ApprovalPackageProjection` / `canonicalApprovalPackageJson(...)` input adds `sourceSha256`; `computeSignoffPackage()` supplies the current validated source hash; and V0 recomputation supplies `approval.sourceSha256`. There is one package-hash algorithm, not a source-specific parallel hash.

The source path is not hashed as semantic authority because an unchanged source may move while preserving WorkItem identity/content.

V0 validates the signed package/source binding from persisted approval material without consulting mutable current source bytes. V1 then performs canonical targeted read-only inspection of the WorkItem's recorded source path and compares the current source SHA-256 with `Approval.sourceSha256`. V1 does not apply source reconciliation and does not perform a full-queue duplicate/move discovery scan; duplicate-id discovery and lifecycle projection changes remain owned by explicit reconciliation.

A different hash, missing recorded source, invalid recorded source or unresolved recorded-source classification means current originating material cannot be proven equal to the signed source and yields `APPROVAL_STALE`; it pauses signed delivery before any productive builder/reviewer/remediator work. Human handback follows §11.1. Pure operational inability to access an otherwise unchanged configured filesystem remains classified by the existing environment/precondition rules rather than being mislabeled as semantic source change.

To reuse the existing approval-stale router without a parallel mechanism, a source-hash mismatch contributes `R1` as the changed owner when approval freshness computes its changed-owner set; no second stale-routing mechanism is introduced.

Raw source Markdown is not injected into execution prompts merely because it is approval-bound.

#### Kind-aware terminal lifecycle contract

No new lifecycle stages are introduced.

`WorkOutcome` adds:

```text
INVESTIGATION_COMPLETE
AUDIT_COMPLETE
```

R1 `StageCompletion` adds those outcomes.

`core/lifecycle.ts` remains the owner of terminal transition policy. `stage.ts` derives the current kind through the source catalog and supplies it as an explicit input when composing `evaluateStageCompletion()`; `core/lifecycle.ts` does not import the source-policy module merely to share the mapping.

`evaluateStageCompletion()` receives the schema-pinned **historical** allowed R1 set for exact reconstruction of previously accepted events; it does not admit new provider actions or human decisions. The **new** kind-specific R1 admission is the separate pure `prospectiveR1CompletionsForSchema()` decision consumed by the provider JSON projection, stage prompt and `stageDecisionIsAdmitted()`:

- CHANGE/DEFECT: new CONFIRMED selects R2 only through §11.1's human acceptance of exact current R1 material. Negative findings do not admit new terminal DISPROVEN, DUPLICATE or ALREADY_SATISFIED merely because historical schemas parse them;
- INVESTIGATION: exact human-accepted `INVESTIGATION_COMPLETE`, `DUPLICATE` or `ALREADY_SATISFIED` is terminal; `CONFIRMED`/`DISPROVEN` are not valid new completions;
- AUDIT: exact human-accepted `AUDIT_COMPLETE`, `DUPLICATE` or `ALREADY_SATISFIED` is terminal; `CONFIRMED`/`DISPROVEN` are not valid new completions.

A provider outcome outside its admitted projection is rejected before RunEvent persistence and cannot independently terminalize/promote. A human ACCEPT outside the catalog policy also refuses. Historical exact decisions/conformance remain immutable evidence; current progression/recovery uses §11.1 rather than replaying their old automatic obligation.

The terminal R1 ArtifactRef/evidence remains the result document. No investigation/audit-only stage, task type or workflow is created.

A separately created remediation WorkItem uses `derivedFromWorkItemId` in source metadata/projection; the completed source WorkItem remains terminal and unchanged. The **creation command** may set a non-null remediation link only when the referenced WorkItem currently exists, is `COMPLETE`, resolves to `INVESTIGATION` or `AUDIT`, the new schema resolves to `CHANGE` or `DEFECT`, and the new `projectId` equals the parent WorkItem's `projectId`. Cross-project follow-up is a separately created unlinked WorkItem. The persisted portable link itself is provenance, not execution authority: reconciliation validates its identifier grammar and rejects self-linking, but it does not require the prior installation's terminal runtime state to be reconstructable or even require the referenced source to be currently present. The linkage is immutable after creation and may not be used as a general WorkItem relationship graph.

#### OrderConfig v2

The new catalog-driven project selection requires a finite deterministic project catalog. The v1 allowance for broad parent `repositoryRoots` (including `$HOME`) cannot supply that without recursive repository guessing. v2 therefore narrows `repositoryRoots` to **exact configured target repositories**. This remains consistent with `GW-FR-008-GOVERNED-REPOSITORY-ACCESS`: every WorkItem target is still explicitly configured, but the configured unit is now the exact repository the operator can select.

```ts
const OrderConfigSchema = z.strictObject({
  version: z.literal(2),
  model: OpenCodeModelRefSchema,
  repositoryRoots: z.array(AbsoluteDirectoryPathSchema).min(1).refine(unique).readonly(),
  referenceRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique).readonly(),
  workItemRoot: AbsoluteDirectoryPathSchema,
});
```

Additional v2 invariants:

- every `repositoryRoots` entry is the exact canonical realpath returned by the existing Git top-level proof for that directory;
- every entry contains a valid root `pontivus-order.toml`;
- configured repositories have unique `ProjectManifest.projectId` values;
- a WorkItem repository must equal one configured repository root exactly; descendant containment is no longer a v2 WorkItem-selection rule;
- `referenceRoots` retain their existing STAGE-only read semantics and may still be arbitrary configured directories;
- `workItemRoot` is a separate absolute canonical directory and is not a target Git repository authority boundary;
- `workItemRoot` and every exact target `repositoryRoots` entry are path-disjoint after realpath resolution: neither may contain the other. This prevents repository/OpenCode mutation paths from becoming an alternate WorkItem-source writer and prevents the source scanner from traversing target repositories.
- `workItemRoot` and every configured `referenceRoots` entry are path-disjoint after canonical resolution: neither may contain the other. This prevents a STAGE provider's external-reference permission from becoming an alternate path for reading the queue or unrelated WorkItems outside the canonical source-context projection.
- `workItemRoot` and Order `stateRoot` are path-disjoint after canonical resolution: neither may contain the other. This prevents source discovery from traversing Order SQLite/evidence/workspaces/provider state and prevents runtime-state cleanup/replacement from becoming a WorkItem-source mutation path.

The productive WorkItem-root default is:

```text
$HOME/.local/share/pontivus-order-work-items
```

It is deliberately outside the default replaceable application installation root (`$HOME/.local/share/order`) and outside Order runtime/evidence/workspace state.

On a fresh v2 installation, the purpose-built installer collects one or more exact target repositories, validates each Git root/manifest/project id, then collects the WorkItem root (documented default or existing queue) before service activation.

Under the historical v2 contract, only config v2 was productive at daemon/ordinary CLI runtime. That contract is retained only as migration input for current v3 and is superseded by §32. For the supported v1 -> v2 beta update it retains the existing provider/model and reference-root values when valid and supplies the newly introduced `workItemRoot` from the canonical default `$HOME/.local/share/pontivus-order-work-items`. A configured v1 target that is already the exact Git top-level realpath is retained even when it lacks the newly required project manifest. In that one installer-only case, Order writes root `pontivus-order.toml` with `version = 1`, a `projectId` deterministically derived from the existing Git-root basename under `ProjectIdSchema`, P1 containing exactly `AGENTS.md` when that root file exists, and empty P2-P6. Optional refs, precedence, governance, concerns and verification remain absent/default-empty; the installer must not infer them from filenames, prose or package scripts. The generated bytes are parsed and resolution-validated through the same canonical manifest owner before the target is accepted. If the later installation fails, that attempt's newly created manifest is removed during rollback. A legacy configured root that is not itself an exact Git root may be narrowed only from distinct v1 `workItems.repositoryRoot` evidence still path-contained by that old configured root; each evidenced repository uses the same exact-root/manifest rule. No filesystem traversal or repository guessing is permitted. Only if this yields no exact target set does guided update ask the operator for one or more exact target repositories while retaining the other valid v1 choices. The resulting config file is written only as canonical v2. No dual productive config path exists. Fresh setup writes the complete v2 repository/reference/WorkItem-root choices from explicit current input; `order setup --reconfigure` changes an already-valid v2 configuration.

Rejected alternatives:

- recursively discovering every Git/Order repository under a broad v1 parent root is rejected because it turns a filesystem allowlist into a repository-discovery subsystem with traversal, ambiguity and performance policy not required by the product;
- adding a second project-registry file beside `OrderConfig` is rejected because it duplicates repository/project selection state;
- keeping free-text repository paths in the browser is rejected because it preserves the current operator error surface and bypasses the catalog-driven authoring requirement.

#### SQLite schema v2

`PRAGMA user_version = 2` was the historical productive schema marker for v2. Current productive schema semantics are owned by §32.

The existing lifecycle/provenance ownership remains in `workItems`. The fresh v2 schema adds the source projection and makes source binding mandatory on Approval:

```sql
CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  workItemId TEXT NOT NULL REFERENCES workItems(id),
  baselineCommit TEXT NOT NULL,
  packageHash TEXT NOT NULL,
  planArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  r3ArtifactRefId TEXT NOT NULL REFERENCES artifactRefs(id),
  sourceSha256 TEXT NOT NULL,
  approvedBy TEXT NOT NULL,
  approvedAt TEXT NOT NULL
) STRICT;

CREATE TABLE workItemSources (
  workItemId TEXT PRIMARY KEY REFERENCES workItems(id),
  schemaId TEXT NOT NULL,
  sourcePath TEXT NOT NULL UNIQUE,
  sourceSha256 TEXT NOT NULL,
  derivedFromWorkItemId TEXT
) STRICT;
```

`derivedFromWorkItemId` deliberately has no SQLite foreign key: it is portable cross-WorkItem provenance and may reference a WorkItem whose runtime state/source is not present on this installation. Creation-time authorization is enforced by the daemon command; persisted source reconciliation preserves the stable id without fabricating historical state.

The canonical `WorkItem` is reconstructed by joining its `workItems` row with exactly one `workItemSources` row and validating the combined value through `WorkItemSchema`. This is persistence decomposition of one aggregate, not a second domain/DTO shape. No source Markdown body is stored in SQLite.

`workItems.origin` remains the system-provenance text column. New writes never accept operator-supplied origin; they use `CREATED` or `DISCOVERED`. No lifecycle/context decision may use `origin` as a substitute for WorkItem-source Markdown.

Historical v2 fresh initialization created this schema and set `user_version = 2`. Current runtime opening/migration behavior is governed exclusively by §32; this paragraph does not authorize productive v2 startup.

Unknown valid source WorkItems discovered in the configured queue are reconciled as new IDEA records with origin `DISCOVERED`. Browser-created WorkItems use origin `CREATED`.

#### HTTP contract additions/replacements

All browser calls retain the existing same-origin session/origin rules.

#### Catalog/project queries

```text
GET /api/work-item-schemas
  -> WorkItemSchemaCatalogEntry[]

GET /api/projects
  -> ProjectManifest[]
```

The project query returns canonical `ProjectManifest` values **only** for currently configured, validated repository roots. It never imports the product source checkout or an example manifest as an implicit internal Project. Runtime `projectId` resolves from the exact connected repository/manifest; no fixed `order` ID, guessed alias, wildcard or second project DTO is admissible. Unique configured Project identities resolve WorkItem and project-scoped instruction selectors deterministically. A manifest in an unconnected repository is neither a registered Project nor a valid selector target.

#### Creation and reconciliation

```text
POST /api/work-items
body: { projectId, schemaId, title, concernIds, derivedFromWorkItemId? }
-> WorkItem

POST /api/work-item-sources/reconcile
body: see the strict reconciliation branches in §18
-> WorkItemSourceReconciliation

GET /api/work-item-sources/diagnostics
-> WorkItemSourceDiagnostic[]
```

The old create body `{repositoryRoot,title,origin,concernIds}` is removed. There is no dual compatibility path.

#### WorkItem source query/mutation

```text
GET /api/work-items/:workItemId/source
-> WorkItemSourceSnapshot

PUT /api/work-items/:workItemId/source
body: { expectedSha256, markdown }
-> ExpectedHashWriteResult
```

On `UPDATED`, the browser refetches the canonical `WorkItemSourceSnapshot`/`WorkItem`. On `STALE`, it leaves the unsaved textarea buffer untouched, marks the editor conflicted and blocks further Save attempts, and offers an explicit reload-current action that discards the local buffer only after operator action. It does not silently rebase the stale buffer onto the returned current hash. No composite source/update DTO is introduced.

#### Lifecycle Markdown query/mutation

Add one WorkItem-scoped query that returns only the **current** lifecycle Markdown snapshots as existing canonical `ArtifactRef` values:

```text
GET /api/work-items/:workItemId/lifecycle-artifacts
-> ArtifactRef[]
```

The existing authority/material owner resolves only the canonical deterministic lifecycle paths and already-persisted matching ArtifactRefs, including human-created/saved drafts with no Run history. Return only exact current-byte snapshots; GET never creates one. Explicit initialization, Save, adoption or reconciliation materializes missing snapshots. Exclude superseded paths/hashes; browser selection from unfiltered history is not a current-material rule.

Existing artifact content query remains:

```text
GET /api/artifacts/:artifactId/content
-> exact bytes
```

Add:

```text
PUT /api/artifacts/:artifactId/content
body: { expectedSha256, markdown }
-> ExpectedHashWriteResult
```

PUT is valid only for editable lifecycle Markdown roles defined in the lifecycle-Markdown-editing subsection of this §31 contract. On `UPDATED`, the browser refetches canonical ArtifactRef/WorkItem state. On `STALE`, no bytes change; the UI retains the unsaved buffer but blocks another Save until the operator explicitly reloads the new canonical bytes, preventing an implicit last-write-wins rebase.

#### Sign-off

Existing sign-off package queries return `SignoffPackage.sourceSha256`; sign-off returns an `Approval` with the same required non-null `sourceSha256`.

No generated HTTP client, generic mutation envelope or alternate API model is introduced.

## 32. Repository-native WorkItem v3 canonical contracts

This section owns repository-native paths and explicit documentation Git persistence. It supersedes §31's historical installation-global root, movable paths, config v2 and SQLite v2 semantics. Current human decision, editing, assistance and recovery contracts are §§10–12/18/21; §31 retains its portable source grammar, schema/template catalog and immutable predecessor encodings, not its old automatic lifecycle/editor restrictions.

### Offline WorkItem format conversion

Under `GW-DOC-TECHNICAL-ARCHITECTURE` §7 and `GW-DOC-INSTALLATION-READINESS` §6, distinguish installation layout from §31 document pins. Match each source by project, WorkItem id and deterministic path. Change and Defect use the current delivery pin for their original kind. Audit and Investigation retain their kind and terminal semantics. Include archived sources and installations with only repository drafts. Never infer an approval or a completed stage from a file.

The standalone tool keeps the immutable input snapshot and a restart record outside productive discovery. Bind each relative path to the exact root, old and intended SHA-256, mode and identity. Bind the stopped database snapshot and staged replacement to the same conversion. Verify the full input before effects. Publish only on exact original state, accept an exact output only after readback and stop on third-party changes. Verify the complete replacement before switching the stopped installation. A failed switch must remain recoverable from the verified originals. No application reader depends on the restart record.

Preserve the original signed material and history as immutable evidence. Carry compatible records unchanged. For retired payloads retain the exact original bytes under §9 evidence custody with their source identity, chronological position and digest. Derive current read-only inspection material linked to that evidence. Never insert a synthetic consent, completion, decision or executable proposal to stand in for an incompatible record. Preserve conversation text, sender, order, attempt and historical attribution. Require all productive rows and references in the staged installation to resolve under current contracts. An unrepresentable active obligation blocks cutover. Revalidate changed artifacts through §6 without rebinding an old approval to new bytes. Preserve terminal history. Verify inventory equality and current discovery before release of the stopped installation.

### 32.1 Project WorkItem-document root

`ProjectManifestSchema` remains manifest `version = 1` and gains one backward-compatible optional field whose absence has a canonical default:

```ts
const ProjectWorkItemsSchema = z.strictObject({
  root: RepositoryPathSchema.default("docs/order/work-items"),
});

const ProjectManifestSchema = z.strictObject({
  version: z.literal(1),
  projectId: ProjectIdSchema,
  authority: ...,
  refs: ...,
  precedence: ...,
  governance: ...,
  concerns: ...,
  verification: ...,
  workItems: ProjectWorkItemsSchema.optional()
    .default({ root: "docs/order/work-items" }),
});
```

The resolved `workItems.root`:

- is a normalized repository-relative literal path, not a glob;
- is not `.`;
- must not equal `.git` or begin `.git/`;
- contains no `.`/`..`/empty segment, backslash or NUL under `RepositoryPathSchema`;
- is interpreted only relative to the validated exact target repository.

Existing v1 manifests without `[workItems]` remain semantically valid and resolve to the default. A project that wants a different location declares, for example:

```toml
[workItems]
root = ".context/order"
```

No installation-local configuration overrides this project-owned choice.

### 32.2 Deterministic WorkItem document paths

One canonical core function resolves:

```text
<workItems.root>/<WorkItemId>/work-request.md
<workItems.root>/<WorkItemId>/research.md
<workItems.root>/<WorkItemId>/requirements.md
<workItems.root>/<WorkItemId>/solution-design.md
<workItems.root>/<WorkItemId>/implementation-plan.md
<workItems.root>/<WorkItemId>/readiness-review.md
```

The exact role mapping is:

```text
SOURCE  -> work-request.md
R1      -> research.md
R2      -> requirements.md
DESIGN  -> solution-design.md
PLAN    -> implementation-plan.md
R3      -> readiness-review.md
```

The directory component is exactly the stable `WorkItemId`; title is never part of the path.

`WorkItemSourcePath` is now a repository-relative source-path scalar and must equal the computed `SOURCE` path for that WorkItem/project. Productive v3 does not adopt a moved source location.

For v3-created WorkItems, an `ARTIFACT_PROPOSAL_CREATED` for R1/R2/DESIGN/PLAN/R3 is admitted only when `targetPath` equals the computed path for its role. The target path is the sole placement identity; there is no diff-path channel. The provider cannot select a different lifecycle-document path.

Pre-v3 lifecycle ArtifactRefs retain their recorded paths as immutable history. During v2→v3 migration, current lifecycle-role bytes are additionally materialized at their deterministic v3 paths under §32.10 and are rediscovered there as drafts. Productive v3 does not continue using an arbitrary pre-v3 path as the current placement policy.

### 32.3 WorkItem source diagnostics

The current v3 diagnostic schemas supersede the retained §31 diagnostic schemas. Project identity is required because the same repository-relative path may occur in multiple configured projects:

```ts
const WorkItemSourceDiagnosticCodeSchema = z.enum([
  "INVALID_SOURCE",
  "DUPLICATE_WORK_ITEM_ID",
  "UNSUPPORTED_SCHEMA",
  "UNRESOLVED_PROJECT",
  "UNRESOLVED_CONCERN",
  "SOURCE_RECLASSIFICATION_BLOCKED",
  "MISSING_SOURCE",
  "COMPLETED_SOURCE_CHANGED",
  "COMPLETED_SOURCE_MISSING",
  "SOURCE_SETTLEMENT_REQUIRED",
]);

const WorkItemSourceDiagnosticSchema = z.strictObject({
  projectId: ProjectIdSchema,
  path: WorkItemSourcePathSchema.nullable(),
  workItemId: WorkItemIdSchema.nullable(),
  code: WorkItemSourceDiagnosticCodeSchema,
  detail: z.string().min(1),
}).refine(
  (value) => value.code !== "SOURCE_SETTLEMENT_REQUIRED" ||
    (value.path !== null && value.workItemId !== null),
  "source settlement requires exact path and WorkItem identity",
);
```

`SOURCE_SETTLEMENT_REQUIRED` is reserved for direct source/document/marker mutation or exact admitted Save settlement failures under §34.5; its path is always the WorkItem's deterministic SOURCE path, including when the mutated target is a lifecycle document or marker. The daemon proves that identity against the admitted project/root. It is neither a scan/reconciliation-result diagnostic nor a durable state. All other variants retain their existing meanings and nullability.

Productive reconciliation scans only:

```text
<resolved workItems.root>/<direct WorkItemId directory>/work-request.md
```

A directory/source id mismatch is `INVALID_SOURCE`. A known expected path that is absent is `MISSING_SOURCE`. v3 does not emit/adopt a productive `MOVED` source disposition.


The current v3 reconciliation and read-only diagnostic scan share the same exact diagnostic collection schema:

```ts
const WorkItemSourceDiagnosticsSchema = z.array(WorkItemSourceDiagnosticSchema).readonly().refine(
  (values) => values.every((value) => value.code !== "SOURCE_SETTLEMENT_REQUIRED"),
  "source settlement is a command-only diagnostic",
);

const WorkItemSourceReconciliationSchema = z.strictObject({
  registered: z.array(WorkItemIdSchema).readonly(),
  updated: z.array(WorkItemIdSchema).readonly(),
  unchanged: z.array(WorkItemIdSchema).readonly(),
  diagnostics: WorkItemSourceDiagnosticsSchema,
});
```

The same collection schema governs `GET /api/work-item-sources/diagnostics` at both server and browser boundaries. Ordinary diagnostics apply to a selected WorkItem only within its exact project, with matching WorkItem id or deterministic SOURCE path. `DUPLICATE_WORK_ITEM_ID` also applies across projects for the exact colliding WorkItem id; a matching repository-relative path alone never transfers a foreign-project diagnostic. There is no productive `moved` outcome in v3. A source outside the computed deterministic path is invalid/misplaced and never adopted as the current source location.

After a valid source is established, Order inspects only the five deterministic lifecycle-document paths for that WorkItem. A present regular file is hashed and materialized/reused as an ArtifactRef for the corresponding role. `gitCommit` is current `HEAD` only when the working-tree bytes equal that exact `HEAD` blob; otherwise it is `null`. Discovery records no conformance/dependency edges and emits no stage-completion event. On a fresh runtime projection the WorkItem remains IDEA until the normal lifecycle revalidates those drafts.

Browser/source creation writes exactly the computed `SOURCE` path, never a caller-supplied path. After resolving the project, generate one identity and recheck the current configured repository, manifest/root, concerns and any linked-parent admission under the shared root/target mutation exclusion before creating anything. Publish the complete regular file exclusively (no overwrite), synchronize and verify exact bytes and identity before registering IDEA/ACTIVE. If publication is proved but projection settlement fails, retry only the exact existing registration/settlement under that guard, accepting an already committed identical projection; never delete the source or regenerate its id. If the effect or settlement cannot be proved, use §34.5 `SOURCE_SETTLEMENT_REQUIRED`; ordinary explicit/startup reconciliation under the current root law registers the same durable source, without replaying Create. A proved pre-publication refusal has no source/projection effect. Shared durable-integrity uncertainty follows §21. No new request-replay contract is implied.


### 32.4 OrderConfig v3

> Historical v3 cutover contract. The current runtime configuration contract is v5 under §35.12; v4 under §35.11 and v3 here remain migration inputs only.

```ts
const OrderConfigSchema = z.strictObject({
  version: z.literal(3),
  model: OpenCodeModelRefSchema,
  repositoryRoots: z.array(AbsoluteDirectoryPathSchema).min(1).refine(unique).readonly(),
  referenceRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique).readonly(),
});
```

All existing repository/reference-root invariants remain. `workItemRoot` is removed.

At the historic v3 cutover, ordinary productive runtime accepted only config v3 and v2 was installer-owned migration input. Current runtime behavior is superseded by §35.12.

### 32.5 SQLite schema v3

`PRAGMA user_version = 3` is the historical predecessor marker; productive v4 is owned by §38.

The physical `workItemSources` columns remain:

```sql
CREATE TABLE workItemSources (
  workItemId TEXT PRIMARY KEY REFERENCES workItems(id),
  schemaId TEXT NOT NULL,
  sourcePath TEXT NOT NULL,
  sourceSha256 TEXT NOT NULL,
  derivedFromWorkItemId TEXT
) STRICT;
```

The semantic change is that `sourcePath` is repository-relative and validated against the WorkItem/project's deterministic v3 source path. The old global-root-relative meaning is invalid under schema v3.

The unique constraint on source path alone is removed because two distinct target repositories may legitimately contain the same relative WorkItem path; WorkItem ids remain globally unique and reconciliation rejects duplicate ids across configured repositories.

Historical fresh initialization created v3 directly; productive initialization is v4.

Installer migration from schema v2:

- reads each existing WorkItem/project/source binding while the v2 daemon is stopped;
- performs the filesystem migration in §32.10;
- updates each persisted `sourcePath` to the computed repository-relative destination only after exact byte/hash verification;
- advances `user_version = 3` in the same SQLite migration transaction;
- preserves Run/RunEvent/ArtifactRef/Approval/ExecutionTask history.

Ordinary daemon startup rejects schema v2; no productive dual interpretation of `sourcePath` exists.

### 32.6 Documentation Git-status contracts

```ts
const WorkItemDocumentGitStateSchema = z.enum([
  "MATCHES_HEAD",
  "MODIFIED",
  "UNTRACKED",
  "DELETED",
  "MISSING",
  "IGNORED",
  "UNMERGED",
]);

const WorkItemDocumentGitPathStatusSchema = z.strictObject({
  repositoryPath: RepositoryPathSchema,
  workingTreeSha256: Sha256Schema.nullable(),
  headSha256: Sha256Schema.nullable(),
  state: WorkItemDocumentGitStateSchema,
});

const WorkItemDocumentationGitBlockerSchema = z.enum([
  "LIFECYCLE_INELIGIBLE",
  "ACTIVE_RUN",
  "DETACHED_HEAD",
  "GIT_OPERATION_ACTIVE",
  "MISSING_GIT_IDENTITY",
  "MISSING_DOCUMENT",
  "IGNORED_DOCUMENT",
  "UNMERGED_DOCUMENT",
]);

const WorkItemDocumentationGitStatusSchema = z.strictObject({
  workItemId: WorkItemIdSchema,
  headCommit: GitCommitSchema,
  branch: z.string().min(1).nullable(),
  authorName: z.string().min(1).nullable(),
  authorEmail: z.string().min(1).nullable(),
  blockers: z.array(WorkItemDocumentationGitBlockerSchema).readonly(),
  paths: z.array(WorkItemDocumentGitPathStatusSchema).readonly(),
});
```

The path set is exactly the current canonical WorkItem source plus current lifecycle Markdown ArtifactRefs. It is unique and repository-path sorted.

`MATCHES_HEAD` means exact current working-tree bytes equal the exact blob bytes at current `HEAD`. `UNTRACKED` means the current governed file has no `HEAD` blob. `MODIFIED` means both exist and differ. `DELETED` means the governed path is absent in the working tree but has a tracked `HEAD` blob and is intentionally part of the current WorkItem management/document set. Missing/ignored/unmerged states are blocking for documentation commit.

Unrelated repository paths are not returned.

`branch` is the short/current local branch when `HEAD` is symbolic and `null` for detached HEAD. `authorName`/`authorEmail` are read only from repository-local Git `user.name`/`user.email` under Order's system/global-config-disabled Git environment; either is `null` when absent.

`blockers` is a canonical, unique, sorted set computed by the daemon/shell boundary. A status query is read-only and may report multiple blockers.

### 32.7 Documentation commit command

```ts
const WorkItemDocumentationExpectedPathSchema = z.strictObject({
  repositoryPath: RepositoryPathSchema,
  sha256: Sha256Schema.nullable(),
}).superRefine((value, ctx) => {
  // null is admitted only when the current canonical path state is an exact tracked deletion.
});

const CommitWorkItemDocumentationSchema = z.strictObject({
  expectedHeadCommit: GitCommitSchema,
  expectedPaths: z.array(WorkItemDocumentationExpectedPathSchema)
    .min(1)
    .readonly(),
});

const WorkItemDocumentationCommitSchema = z.strictObject({
  workItemId: WorkItemIdSchema,
  gitCommit: GitCommitSchema,
  repositoryPaths: z.array(RepositoryPathSchema).min(1).readonly(),
});
```

`expectedPaths` must equal the complete current set whose state is `MODIFIED`, `UNTRACKED` or `DELETED`, sorted by repository path. Each non-null SHA-256 is the operator-reviewed current working-tree hash. `sha256 = null` is valid only for an exact tracked deletion such as restore removing the committed archive marker.

The daemon rejects the command without Git mutation when:

- WorkItem stage is not one of `IDEA`, `R1`, `R2`, `DESIGN`, `PLAN`, `R3`, `AWAITING_SIGNOFF`;
- the WorkItem has any active Run;
- `HEAD` is detached rather than attached to a local branch;
- merge/rebase/cherry-pick/revert/bisect/sequencer Git state is active;
- repository-local `user.name` or `user.email` is missing;
- current `HEAD` differs from `expectedHeadCommit`;
- the current changed/untracked governed path set differs from `expectedPaths`;
- any expected working-tree hash differs;
- any current governed path is missing, ignored or unmerged;
- no governed path requires a commit.

Eligibility blockers use HTTP 409/current-state conflict semantics; malformed request data remains 400.

The commit message is deterministic:

```text
docs(order): save <WorkItemId> documentation
```

No operator-controlled commit-message field is introduced in v3.

### 32.8 Git effect contract

The shell owns the effect.

For tracked expected paths it executes a path-scoped `git commit --only` using only those exact literal repository paths.

For expected paths that are genuinely untracked, it first makes only those paths known with `git add --intent-to-add -- <paths>`, then executes the same path-scoped commit. It records which intent-to-add entries it introduced. If commit creation fails, it removes only those newly introduced intent-to-add entries, leaving pre-existing index state untouched.

Before mutation, the shell:

- proves attached branch with `git symbolic-ref -q HEAD` and requires the returned symbolic ref to begin `refs/heads/`;
- resolves repository-local `user.name` and `user.email` with `git config --local --get`;
- resolves Git operation markers through `git rev-parse --git-path` and rejects active `MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `REBASE_HEAD`, `rebase-merge`, `rebase-apply`, `sequencer` or `BISECT_LOG`.

The commit process:

- uses argv arrays and `--` before literal paths;
- performs a dry-run/path-set proof before mutation;
- passes the exact resolved local identity as `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL`, preventing Git from deriving an ambient fallback identity;
- does not use `git add -A`, `git add .`, `git commit -a`, unrestricted `git commit`, `--no-verify`, reset of unrelated paths, stash, checkout, branch creation, push, pull, fetch, merge or rebase;
- lets normal Git hooks run;
- resolves the resulting `HEAD` commit and verifies each committed path's blob hash after success.

If a repository hook permits a commit but changes the committed governed bytes away from the expected hashes, the postcondition check returns `COMMIT_VERIFICATION_FAILED`, blocks further lifecycle use of that package and requires operator remediation. Order does not automatically reset/rewrite an already-created Git commit.

A commit-hook or Git failure leaves WorkItem lifecycle authority unchanged and returns a typed failure; working-tree document bytes are not reverted.

### 32.9 HTTP additions

```text
GET /api/work-items/:workItemId/documentation-git-status
-> WorkItemDocumentationGitStatus

POST /api/work-items/:workItemId/documentation-commit
body { expectedHeadCommit, expectedPaths: [{ repositoryPath, sha256 }] }
-> WorkItemDocumentationCommit
```

The browser never supplies repository root or arbitrary path inputs to these commands.

Existing source/lifecycle Markdown GET/PUT endpoints continue to operate, but all source paths now resolve under the selected repository and project documentation-root contract.

A successful documentation commit does not itself mutate WorkItem lifecycle state. It advances repository `HEAD`, so the browser invalidates/refetches documentation Git status, current source/lifecycle ArtifactRefs and the sign-off package query when that query is eligible. Any previously displayed sign-off package/hash is stale after the commit and cannot be reused for Approval.

### 32.10 v2 external-source migration contract

Installer migration is all-or-nothing with respect to productive activation.

Preflight the complete v2 installation before copying any:

1. reject migration if any WorkItem is currently `EXECUTION` or has an active post-signoff Run/task;
2. parse every v2 source through the historical canonical source grammar;
3. resolve each `projectId` to exactly one configured target repository;
4. load/validate that repository's manifest and resolved `workItems.root`;
5. compute every deterministic v3 document destination;
6. reject duplicate ids;
7. resolve each WorkItem's current lifecycle-role ArtifactRefs from existing runtime state;
8. for every source/lifecycle destination, require absence or exact-identical bytes.

After complete preflight, write absent destinations through the same atomic writer and read-back/hash each. The source is copied byte-identically. Current lifecycle-role bytes are copied byte-identically from their existing repository paths to the deterministic v3 paths when different.

Old ArtifactRefs/RunEvents/Approvals remain immutable historical records. The deterministic lifecycle files are rediscovered as draft ArtifactRefs; migration does not transfer old conformance events/dependency closure to those new paths.

Only after all repository writes verify may the SQLite/config migration commit. It updates source paths to v3 semantics and advances `user_version = 3`. After startup/reconciliation:

- IDEA remains IDEA;
- any non-COMPLETE pre-signoff/AWAITING_SIGNOFF WorkItem that had progressed beyond IDEA returns to `R1 / ACTIVE` with null outcome for governed revalidation;
- COMPLETE remains terminal and any historical Approval remains provenance only;
- no v2 Approval is rebound to a v3 baseline.

If later installer activation fails, installer rollback restores the prior config/database/application; repository copies that exactly duplicate migrated document intent may remain as explicit operator-visible files rather than being destructively removed from the project.

The old external source directory is never deleted automatically. It is reported as a retained legacy backup and is ignored by productive v3.

### 32.11 Approval/source binding

`Approval.sourceSha256` remains required.

At sign-off, `computeSignoffPackage()` proves the current `work-request.md` working-tree bytes equal the blob at the selected `baselineCommit` and that its SHA-256 equals `sourceSha256`.

V1 execution preflight resolves the deterministic current source path in the selected repository and compares its exact bytes with `Approval.sourceSha256`. A project-manifest/document-root change participates in ordinary project-manifest freshness and therefore cannot silently redirect approval to another source path.

Raw source Markdown remains omitted from execution prompts unless independently required by lifecycle context.

### 32.12 Required certification

The documentation boundary preserves these obligations:

- absent project override resolves to `docs/order/work-items`;
- deterministic lifecycle Markdown rediscovery creates draft ArtifactRefs without Run/conformance/stage fabrication;
- explicit project override resolves one repository-contained root;
- source creation/discovery uses only deterministic direct WorkItem paths;
- two configured repositories may use the same relative source path without persistence collision but may not contain the same WorkItem id;
- provider proposal with a non-canonical lifecycle path is rejected before mutation;
- v2 external sources migrate byte-identically to their selected repositories and productive v3 never reads the old root;
- documentation Git status is independent from unrelated repository changes;
- path-scoped documentation commit excludes unrelated staged and unstaged paths;
- untracked governed documents are committed successfully;
- a failing commit hook produces no commit and cleanup does not disturb pre-existing unrelated index entries;
- stale expected HEAD/document hashes reject without Git mutation;
- ignored/unmerged/missing governed documents reject;
- active Run, Implementation/Acceptance/Complete, detached HEAD and active merge/rebase/cherry-pick/revert/bisect/sequencer states reject without mutation;
- missing repository-local Git identity rejects before mutation and successful commits use the exact local identity for author/committer;
- Git save never pushes or changes branches;
- migration refuses active execution, materializes current lifecycle drafts at deterministic paths, and never rebinds a v2 Approval;
- sign-off rejects WorkItem documentation not represented by the selected baseline commit.

## 33. OpenCode saved-account management canonical contracts

This section is the binding P6 contract for OpenCode account management as governed by `GW-DOC-INSTALLATION-READINESS-V1` and technically realized by `GW-DOC-TECHNICAL-ARCHITECTURE`.

It manages saved **OpenCode Console login accounts** used by subsequent OpenCode work. It does not define provider/model selection and does not persist credential secrets in Order.

### 33.1 Canonical safe account projection

```ts
const OpenCodeAccountIdSchema = z.string()
  .min(1)
  .refine((value) => !value.includes("\0"), "account id must not contain NUL");

const OpenCodeAccountLabelSchema = z.string()
  .min(1)
  .max(320)
  .refine((value) => value === value.trim(), "account label must not have outer whitespace")
  .refine((value) => !value.includes("\0"), "account label must not contain NUL")
  .refine((value) => !value.includes("\n") && !value.includes("\r"), "account label must be one line");

const OpenCodeAccountStatusSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("READY") }),
  z.strictObject({
    status: z.literal("NEEDS_AUTH"),
    message: z.string().min(1),
    url: z.string().url().nullable(),
  }),
]);

const OpenCodeAccountSchema = z.strictObject({
  id: OpenCodeAccountIdSchema,
  label: OpenCodeAccountLabelSchema,
  active: z.boolean(),
  status: OpenCodeAccountStatusSchema,
});

const OpenCodeAccountMutationBlockerSchema = z.enum([
  "ACTIVE_RUN",
  "LOGIN_ATTEMPT_ACTIVE",
  "ACCOUNT_MUTATION_ACTIVE",
]);

const OpenCodeAccountStateSchema = z.strictObject({
  accounts: z.array(OpenCodeAccountSchema).readonly(),
  activeAccountId: OpenCodeAccountIdSchema.nullable(),
  mutationBlockers: z.array(OpenCodeAccountMutationBlockerSchema).readonly(),
});
```

This is one canonical Order-side safe projection of OpenCode account state, not a persistence DTO.

Projection rules are exact:

1. query pinned OpenCode integration `opencode`;
2. inspect the returned connections in their OpenCode-defined order;
3. the first connection overall is the active OpenCode connection under the pinned contract;
4. include as `accounts` only stored credential connections whose method is `oauth`;
5. mark an included account active only when its credential id equals the first connection's credential id;
6. `activeAccountId` is that id or `null` when the active connection is not an OAuth login account;
7. map an absent connection status to `READY`; map pinned `needs_auth` to `NEEDS_AUTH`;
8. sort the returned account list with the active account first, then by label/id for deterministic presentation.

The projection contains no OpenCode credential value or metadata.

Order never calls the pinned `credential.list` endpoint for this feature because its response includes secret credential material.

### 33.2 Account-label ownership

The account label is owned/persisted by OpenCode with the saved credential.

Order recommends that the operator use the exact login email as the label. Add/Rename requires the label to be unique among the current safe OAuth-account projection. Order does not claim that the label is independently verified against the authenticated email.

Credential id is immutable technical identity. Label changes do not create a new account.

### 33.3 Account-state query

```text
GET /api/opencode/accounts
-> OpenCodeAccountState
```

The query is read-only and allowed while Runs are active.

It starts/uses only the bounded private account-control process defined by P4 and returns the safe projection above.

### 33.4 Switch account

```ts
const ActivateOpenCodeAccountSchema = z.strictObject({
  expectedActiveAccountId: OpenCodeAccountIdSchema.nullable(),
});
```

```text
POST /api/opencode/accounts/:accountId/activate
body { expectedActiveAccountId }
-> OpenCodeAccountState
```

Admission requires:

- zero Runs with status `RUNNING` or `WAITING_FOR_INPUT`;
- no pending OpenCode account login attempt;
- no other account mutation in progress;
- current `activeAccountId` equals `expectedActiveAccountId`;
- `:accountId` is present in the freshly resolved safe account projection.

A target already active is an idempotent success.

The daemon passes only the proven credential id to the pinned OpenCode credential-activation operation, then refreshes the safe projection and requires `activeAccountId === accountId` before returning success.

No Order model/configuration field changes.

### 33.5 Rename account

```ts
const RenameOpenCodeAccountSchema = z.strictObject({
  label: OpenCodeAccountLabelSchema,
});
```

```text
PATCH /api/opencode/accounts/:accountId
body { label }
-> OpenCodeAccountState
```

Admission uses the same global no-active-Run/no-other-account-mutation boundary as Switch.

The daemon refreshes the safe account projection, proves the id is one of its OAuth login accounts, and rejects a label already used by any other account before calling the pinned credential-label update operation.

After mutation it refreshes and proves the exact new label.


### 33.5a Remove account

The pinned OpenCode 2.4.4 credential contract supports credential removal by credential id. Order exposes that capability only through the already-safe OAuth account projection.

```ts
const RemoveOpenCodeAccountSchema = z.strictObject({
  expectedActiveAccountId: OpenCodeAccountIdSchema.nullable(),
});
```

```text
DELETE /api/opencode/accounts/:accountId
body { expectedActiveAccountId }
-> OpenCodeAccountState
```

Admission requires the same installation-global mutation guard as Switch/Rename/Add and additionally:

- current `activeAccountId` equals `expectedActiveAccountId`;
- `:accountId` is present in the freshly resolved safe OAuth-account projection.

The daemon passes only that proven credential id to the pinned OpenCode credential-remove operation, then refreshes the safe account projection and requires that the removed id is absent before returning success.

Removing the active account is permitted only when no productive Run is active. OpenCode determines the remaining active connection, if any; Order does not silently activate a replacement credential. The returned `OpenCodeAccountState` is authoritative.

Removing the final account is valid and intentionally yields an account-required readiness blocker for productive OpenCode work. Removal does not alter any Project's saved model choices.

### 33.6 Add-account login

```ts
const StartOpenCodeAccountLoginSchema = z.strictObject({
  label: OpenCodeAccountLabelSchema,
});

const OpenCodeAccountLoginAttemptIdSchema = z.string().uuid();

const OpenCodeAccountLoginAttemptSchema = z.strictObject({
  id: OpenCodeAccountLoginAttemptIdSchema,
  authorizationUrl: z.string().url(),
  instructions: z.string().min(1),
  expiresAt: IsoDateTimeSchema,
  status: z.enum(["PENDING", "COMPLETED", "FAILED", "EXPIRED", "CANCELLED"]),
  message: z.string().min(1).nullable(),
});
```

```text
POST /api/opencode/accounts/login
body { label }
-> OpenCodeAccountLoginAttempt

GET /api/opencode/accounts/login/:attemptId
-> OpenCodeAccountLoginAttempt

DELETE /api/opencode/accounts/login/:attemptId
-> 204
```

Start admission requires the same global mutation eligibility as Switch/Rename and rejects a label already present in the current safe account projection.

The daemon creates one Order UUID attempt id and internally binds it to exactly one pinned OpenCode OAuth attempt plus its retained private control process.

The OpenCode operation is fixed to:

```text
integrationID = "opencode"
methodID      = "device"
label         = requested account label
custom form/server answer = absent
```

The returned authorization URL must be HTTPS and have the same origin as the pinned default OpenCode Console endpoint. Otherwise the login start fails and the control process is terminated.

The browser never receives the OpenCode provider attempt id, loopback endpoint, process password or credential values.

### 33.7 Login attempt lifecycle

Only one login attempt may exist at a time.

`GET` polls the bound pinned OpenCode attempt and normalizes:

- OpenCode `pending` -> `PENDING`;
- `complete` -> refresh safe account state, prove one account with the requested label is now active, then `COMPLETED`;
- `failed` -> `FAILED` with OpenCode's safe failure message;
- `expired` -> `EXPIRED`.

On terminal state the daemon terminates/releases the private account-control process after recording enough transient terminal detail to return the terminal response for the current browser interaction. No durable login-attempt table is introduced.

DELETE cancels a pending OpenCode attempt and terminates the process, producing no account mutation unless OpenCode had already completed before cancellation won the race; in that race the daemon refreshes account state and reports the actual completed outcome rather than claiming cancellation.

Daemon restart loses any unfinished login attempt. The browser then receives not-found/expired recovery and can start a new login. Already completed OpenCode credentials remain durable in OpenCode's database.

### 33.8 Global account-mutation invariant

For this section, an **active Order Run** is any Run whose status is:

```text
RUNNING
WAITING_FOR_INPUT
```

Before every Add/Switch/Rename/Remove mutation the daemon queries canonical Run state and proves no active Run exists across **all** WorkItems.

The check is repeated immediately before the OpenCode mutation/admission after acquiring the daemon's account-mutation serialization guard.

This is an installation-global invariant, not a selected-WorkItem check.

### 33.9 HTTP/security boundary

All endpoints use the existing authenticated same-origin Order browser contract.

Account ids and labels are inert data. The browser cannot supply:

- OpenCode integration id;
- OAuth method id;
- OpenCode server URL;
- credential value/metadata;
- provider/model override;
- private OpenCode process endpoint/password.

OpenCode-specific secret-bearing responses terminate in the shell and are not canonical Order values.

### 33.10 Provider preflight consequence

A successful Switch/Add does not prove that the new account is entitled to every configured model.

The next productive Run still executes the existing exact model/authentication availability proof. Failure remains `PROVIDER_FAILURE`/the current canonical provider-preflight failure path; Order never silently changes the configured model/provider to compensate.

### 33.11 Required certification

The saved-account boundary preserves these obligations:

- three saved OAuth accounts can coexist in the private OpenCode namespace;
- account query returns all three labels/opaque ids and exactly one active account when an OAuth account is active;
- switching A -> B -> A preserves all accounts and never changes any Project's default or assignment model;
- no secret credential value/metadata reaches Order HTTP/browser state;
- implementation never calls `credential.list` for the account manager;
- Add account drives the pinned `opencode`/`device` OAuth attempt and stores the requested label;
- successful Add makes the new account active;
- account login URL is validated before browser exposure;
- Add/Rename reject duplicate account labels and Rename changes label without changing credential id;
- Add/Switch/Rename/Remove all reject while any Run is RUNNING or WAITING_FOR_INPUT;
- removing a non-active account deletes only that credential and preserves the active account;
- removing the active account returns the actual refreshed OpenCode active-account state without Order choosing a replacement;
- removing the final account yields an empty safe account projection and account-required readiness;
- concurrent account mutations/login attempts are rejected deterministically;
- read-only account listing remains available during active Runs;
- switch/add affects only subsequently created OpenCode provider sessions;
- a configured-model preflight still fails normally when the selected account cannot use that model.

## 34. WorkItem management, API failure and provider diagnostic contracts

This section is the binding P6 closure for WorkItem management governed by `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM` and its technical realization in `GW-DOC-TECHNICAL-ARCHITECTURE`.

### 34.1 Deterministic archive marker

The archive marker path is:

```text
<workItems.root>/<WorkItemId>/.order-archived
```

Valid present bytes are exactly UTF-8:

```text
archived\n
```

A different/non-regular/symlink value at that path is a source-management conflict and blocks archive-state reconciliation for that WorkItem.

`WorkItem.archived` is derived from valid marker presence.

Fresh v3 SQLite initialization includes the `archived INTEGER NOT NULL CHECK (archived IN (0,1))` projection column in `workItems`. The v2→v3 installer initializes it from repository marker facts after source/document materialization; absence means false.

### 34.2 Direct title command

```ts
const UpdateWorkItemTitleSchema = z.strictObject({
  expectedSourceSha256: Sha256Schema,
  title: WorkItemTitleSchema,
});
```

```text
PATCH /api/work-items/:workItemId/title
body { expectedSourceSha256, title }
-> ExpectedHashWriteResult
```

The daemon:

1. inspects the deterministic Work request without applying reconciliation;
2. rejects `EXECUTION`/`AWAITING_ACCEPTANCE`/`COMPLETE`;
3. rejects title mutation while any Run for the WorkItem is active;
4. requires current source hash equal `expectedSourceSha256`;
5. calls the canonical pure source-title rewrite;
6. requires all parsed source identity/classification fields except title to remain identical;
7. writes through the existing guarded source replacement;
8. read-back/hash/parses and persists the source projection;
9. applies the canonical source-change reaction under §11.1: preserve the human-selected phase and invalidate affected assistance/package proof; no AI wake.

No title persistence occurs outside the Work request projection.

### 34.3 Archive command

```ts
const SetWorkItemArchivedSchema = z.strictObject({
  expectedArchived: z.boolean(),
  archived: z.boolean(),
});
```

```text
PATCH /api/work-items/:workItemId/archive
body { expectedArchived, archived }
-> WorkItem
```

Admission requires:

- current canonical `WorkItem.archived === expectedArchived`;
- `archived !== expectedArchived`;
- no Run for that WorkItem has status `RUNNING` or `WAITING_FOR_INPUT`;
- WorkItem stage is neither `EXECUTION` nor `AWAITING_ACCEPTANCE`.

Under the shared root/target and WorkItem mutation exclusion, recheck persisted identity, stage, Run exclusion, unchanged admitted source and exact marker/expected flag immediately before effect. For archive, exclusively publish the complete marker; for restore, remove only the exact validated marker. Synchronize the containing directory and prove marker presence/bytes or absence respectively before settling the archive projection. Return the same WorkItem with only `archived` changed after exact settlement. On post-effect failure retry only that marker projection settlement against the proved marker and current persisted identity, accepting an already committed identical projection. Do not repeat or reverse the marker effect. Unproved publication/settlement uses §34.5 `SOURCE_SETTLEMENT_REQUIRED`; explicit/startup reconciliation derives the flag from the valid marker independently of source revision. Independent source drift remains subject to ordinary source law, not an archive-induced lifecycle change.

No lifecycle transition or source/artifact mutation occurs.

```text
GET /api/work-items
-> non-archived WorkItem[]

GET /api/work-items?includeArchived=true
-> all WorkItem[]
```

The query value accepts only exact `true` or absence.

### 34.4 Archive marker in documentation Git status

The canonical governed WorkItem Git path set is:

- deterministic Work request;
- current deterministic lifecycle documents/ArtifactRefs;
- deterministic archive marker when either the working tree or `HEAD` contains it.

For the marker:

- absent/absent -> omitted;
- present/absent -> `UNTRACKED`;
- present/present identical -> `MATCHES_HEAD`;
- absent/present -> `DELETED`.

A `DELETED` expected path uses `sha256 = null`. Path-scoped commit verifies absence before committing the deletion.

No other canonical WorkItem document may use null expected hash.

### 34.5 Canonical HTTP error response

```ts
const UpstreamReturnStageSchema = z.enum([
  "R1",
  "R2",
  "DESIGN",
  "PLAN",
  "R3",
]);

const ReconcileWorkItemAuthoritySchema = z.union([
  z.strictObject({ expectedOwner: UpstreamReturnStageSchema }),
  z.strictObject({
    expectedOwner: UpstreamReturnStageSchema,
    expectedApprovalId: ApprovalIdSchema,
    expectedReviewSequence: z.number().int().nonnegative(),
  }),
  z.strictObject({ expectedOwner: UpstreamReturnStageSchema, expectedStage: UpstreamReturnStageSchema, expectedRunId: RunIdSchema.nullable() }),
  z.strictObject({ expectedOwner: UpstreamReturnStageSchema, expectedApprovalId: ApprovalIdSchema }),
  z.strictObject({ reason: z.literal("RECOVERY_BUDGET_EXHAUSTED"), expectedApprovalId: ApprovalIdSchema, executionTaskId: ExecutionTaskIdSchema, expectedRunId: RunIdSchema }),
]);

const ReconcileWorkItemSourcesCommandSchema = z.union([
  z.strictObject({}),
  z.strictObject({ repositoryRoot: AbsoluteDirectoryPathSchema, expectedManifestSha256: Sha256Schema }),
  z.strictObject({ workItemId: WorkItemIdSchema, expectedSaveRequestEventId: RunEventIdSchema }),
  z.strictObject({
    workItemId: WorkItemIdSchema,
    expectedApprovalId: ApprovalIdSchema,
    expectedReviewSequence: z.number().int().nonnegative(),
  }),
]);

const StableHttpErrorCodeSchema = z.string()
  .regex(/^[A-Z][A-Z0-9_]*$/);

const OrderHttpErrorSchema = z.strictObject({
  code: StableHttpErrorCodeSchema,
  message: z.string().min(1),
  sourceDiagnostic: WorkItemSourceDiagnosticSchema.nullable(),
  staleAuthorityOwner: UpstreamReturnStageSchema.nullable(),
}).refine(
  (value) => value.sourceDiagnostic?.code !== "SOURCE_SETTLEMENT_REQUIRED" ||
    (value.code === "WORK_ITEM_SOURCE_CONFLICT" && value.staleAuthorityOwner === null),
  "source settlement requires the source-conflict error boundary",
);
```

Every JSON API failure uses this one shape.

Status classification is:

- **400** — malformed JSON/request schema/path/query;
- **401/403** — existing authentication/origin failures;
- **404** — requested canonical entity/resource does not exist;
- **409** — optimistic concurrency, source-boundary, lifecycle/current-state or other known operation conflict;
- **500** — unexpected daemon defect.

A source-boundary 409 uses `WORK_ITEM_SOURCE_CONFLICT`, sets `sourceDiagnostic` to the exact diagnostic and `staleAuthorityOwner = null`. For Create, source/body/title Save, lifecycle-artifact Save, archive/restore (§§31–32/34.2–3), or §18 recovery of an exact admitted Save request, return §32.3 `SOURCE_SETTLEMENT_REQUIRED` if publication/removal or its required canonical settlement cannot be proved after the guarded attempt and available same-invocation settlement. A proved pre-effect refusal retains its ordinary failure; only after the persisted-owner admission checks have passed does observed expected-hash mismatch before effect retain `STALE`. A forbidden signed-stage or terminal Save never applies source reconciliation. The diagnostic identifies SOURCE even for artifact or marker mutations; detail reports actual safe failure and proved effect facts, never a fabricated success/refusal. Use the original command's exact target/identity for feedback. For a proved effect retry only its required projection/snapshot and lifecycle settlement under the same guard, accepting an already committed identical settlement; never republish, reverse, or repeat a lifecycle transition. After the invocation, resolve an outstanding §10 Save request exclusively by its exact §18 recovery or §21 startup settlement, including when its exact fenced Run remains active; retain the original request on conflict. Other source/marker effects and missing draft snapshots use existing explicit scoped reconciliation. Earlier stale lifecycle authority uses the exact §18 authority return, and a same-owner blocker uses the resolved Resume law. Matching bytes or a discovered ArtifactRef without the admitted request do not prove lost Save authorization; no inferred owner return from arbitrary files, no request-body replay or new intent for other direct mutations. Ordinary diagnostics and shared integrity failures (§21) retain their own classification. Consumers distinguish this diagnostic by code, never message parsing, retain the submitted target/draft and require actual coherent readback or explicit recovery/discard before any new deliberate mutation.

A known approval/material-currentness conflict uses `code = "STALE_AUTHORITY"`, `sourceDiagnostic = null`, and sets `staleAuthorityOwner` to the exact earliest canonical upstream owner in `R1 | R2 | DESIGN | PLAN | R3`. `STALE_AUTHORITY` requires a non-null owner; every other error code requires `staleAuthorityOwner = null`. Consumers use this field to derive `MaterialCurrentness.STALE(owner)`; parsing `message` for workflow semantics is forbidden.

**Current pre-sign-off Approval prerequisite failures (HTTP 409).** `GET /api/work-items/:id/signoff-package` and its expected-hash artifact-closure query remain read-only; the sign-off mutation re-proves the same preconditions. The existing `OrderHttpError` envelope is unchanged. When the failure is proved by the exact producer, use the following stable `code` with a safe, nonempty, specific `message`; `sourceDiagnostic` and `staleAuthorityOwner` are null for all five codes:

| Code | Exact producer predicate; never inferred from prose | Existing effect/recovery owner |
|---|---|---|
| `READINESS_PUBLICATION_PENDING` | The exact latest accepted R3 `PROPOSAL` has not settled, and read-only proof establishes either (a) a still-admitted first publication intent from that human receipt and original proposal, (b) an already-recorded original intent with admissible base/postimage and recoverable absent, prefix, complete or published staging custody, or (c) its original guarded effect positively in flight. Absent staging, an absent new-file target or a missing first intent alone is not conflict or progress. | Existing publisher/coordinator retries or completes only the original accepted operation; GET never creates an intent, consent or file |
| `READINESS_PUBLICATION_CONFLICT` | The same original accepted publication has a **stable, positively proved** incompatible target/base/postimage, Git mode, unsafe path, foreign/stale staging identity or indispensable original evidence that cannot be reconstructed under its existing intent. Missing normal staging, recoverable partial staging, an uncreated first intent, an in-flight change or an unavailable inspection is not such proof. | Preserve original receipt/intent and identify exact physical/evidence restoration under the existing guarded publisher; no new intent, rollback or automatic Return |
| `DOCUMENTATION_COMMIT_REQUIRED` | Current required uncommitted `source`/lifecycle Markdown is wholly inside the exact existing WorkItem documentation Git path set, independently of permission to commit it now. | Existing reviewed `documentation-commit` command, subject to its returned blockers/expected HEAD/paths; never an automatic commit |
| `SIGNOFF_BASELINE_CONFLICT` | A committed-baseline or current required project/Order material mismatch **not** correctly classified as current upstream `STALE_AUTHORITY`, source conflict or a WorkItem-document-only commit prerequisite. | Owning project/repository/authority action plus human Return where required; never the WorkItem-document commit for unrelated files |
| `SIGNOFF_PACKAGE_INVALID` | Current PLAN task grammar, task/criterion/gate/authority-reference sufficiency, or human-reviewed R3 package **input** is proved invalid against its exact canonical rule, with the failed role/task/ref/gate named safely. | Existing PLAN/R3 or source-authority correction and fresh independent review; no inferred Approval authorization |

Precedence: genuine `WORK_ITEM_SOURCE_CONFLICT`/unresolved Save custody and proved `STALE_AUTHORITY` retain their own typed boundaries; inspect the original accepted R3 publication *before* treating its absent output as stale. Distinguish positively admissible pending publication from proved incompatible custody; if original intent, target or staging cannot be safely observed, report existing observation/infrastructure/concurrency failure rather than inventing either code. A read-only inspector may stat/open/read/hash/check modes, links, custody and stability but never synchronize, stage, publish, clean up, adopt or mutate through either GET. To classify uncommitted material, examine the **complete** required changed-path set and current source/authority facts: `DOCUMENTATION_COMMIT_REQUIRED` applies only if every applicable uncommitted required path is within `WorkItemDocumentationGitStatus.paths`; otherwise use the actual stale/source boundary or `SIGNOFF_BASELINE_CONFLICT`. Git blockers determine whether the separate commit command is admitted, not whether commitment is required. Proved invalid human-authored PLAN/task/criterion/R3 *input* may use `SIGNOFF_PACKAGE_INVALID`. A valid changed originating WorkItem source whose existing source observation proves `UPDATED`, but which has no source-boundary diagnostic, keeps the existing `CURRENT_STATE_CONFLICT`/409 from `revalidateWorkItemSource`, with its specific reconciliation message and the separately observed source plan admitting the existing reconciliation command; do not fabricate a `WORK_ITEM_SOURCE_CONFLICT` diagnostic or new source code. An actual source-boundary diagnostic keeps `WORK_ITEM_SOURCE_CONFLICT`. Proved impossible persisted receipt/ArtifactRef/dependency relationships and internally inconsistent committed closure must reach existing `INTERNAL_ERROR`/500 by failure classification at that exact invariant owner (an ordinary internal `Error`, not a generic `TypeError` conflict); unexpected infrastructure failure also retains its existing 500 boundary. A changed package hash or concurrent owner remains an ordinary 409 identity conflict, and unavailable observation never proves material invalidity. Typed classification occurs at the owning failed predicate, not in a catch-all TypeError or parsed message. These codes never admit effects, choose Return destinations, or add a response shape/readiness flag; matching package/closure and explicit human sign-off still follow §§6/18.

For the exact current Acceptance observation and its rechecked recovery/mutation boundaries (§38.3), `SOURCE_AUTHORITY_STALE` is a known HTTP 409 for a valid recorded source whose bytes differ from the signed source. An actual source-boundary diagnostic retains `WORK_ITEM_SOURCE_CONFLICT` and its exact `sourceDiagnostic`; both source-stale branches identify R1 through the existing source owner, not by parsing the message. `CANDIDATE_PROOF_UNAVAILABLE` is a known HTTP 409 only after current signed source/material authority is proven and exact required candidate/member/criterion evidence is absent or corrupt. Both new stable codes retain the existing error shape with null semantic detail fields. The pure Acceptance recovery decision uses the source-specific classification, not the upstream owner alone: source drift and material drift may both return R1 but invoke different commands. Transport failures, operational filesystem inability, inconsistent review-stream identity, and query/sequence conflicts do not assert candidate-proof loss or a stale source. All other errors set both optional semantic detail fields to null.

Readiness refusals at existing Start/Resume/tick/Drive and affected productive command boundaries are known HTTP **409** conflicts. Reuse `OrderHttpErrorSchema` with a stable exact `InstallationReadinessBlockerSchema` or `ProjectProductiveReadinessBlockerSchema` code, nonempty safe message and null sourceDiagnostic/staleAuthorityOwner; do not introduce a parallel error representation or infer codes from message text. Preserve already-governing source-conflict, stale-authority and lifecycle classifications. Within the affected readiness check, return the actually failed exact Project/root/shared prerequisite, including observation failure separately from a proved unavailable model, before Run/Event/provider effects. The client routes Project-specific recovery to that exact registered Project and shared account/repository recovery to Installation Settings; it preserves the attempted action and does not infer eligibility from readiness summaries or HTTP prose. Historical model-selection inspection with missing, unanchored, malformed or disputed required provenance uses `HISTORICAL_INSPECTION_UNAVAILABLE` / 409 with the same error envelope, never fabricates successful history.

A proved malformed current R2 disposition ledger or unresolvable/non-P3/shadow R2 owner at the new R2 ACCEPT or productive DESIGN context/currentness boundary uses `STAGE_AUTHORITY_PRECONDITION` / HTTP 409 with a safe nonempty prerequisite message and null `sourceDiagnostic` and `staleAuthorityOwner`. It does not override an actual source conflict, stale upstream owner, stage continuation, authorization failure, infrastructure/internal defect or persisted provider failure. This code is for proved current R2 requirements only; never infer it from exception message strings. The outer server API catch must classify rather than converting every exception to 400. Unexpected 500 responses use a stable generic public message and do not expose stack traces/secrets; full safe diagnostic detail may be retained in daemon/provider evidence where governed.

### 34.6 Provider diagnostic evidence payload

```ts
const ProviderTurnOutcomeSchema = z.enum([
  "SUCCEEDED",
  "FAILED",
  "INTERRUPTED",
  "TIMEOUT",
  "TRANSPORT_ERROR",
  "INVALID_OUTPUT",
]);

const ProviderDiagnosticRecordSchema = z.strictObject({
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  providerSessionId: z.string().min(1),
  promptId: z.string().min(1),
  startedAt: IsoDateTimeSchema,
  endedAt: IsoDateTimeSchema,
  outcome: ProviderTurnOutcomeSchema,
  formatRepairAttempted: z.boolean(),
  formatRepairSucceeded: z.boolean().nullable(),
  failurePhase: z.enum([
    "ADMISSION",
    "TRANSPORT",
    "PROVIDER",
    "COMPLETION",
    "PARSE",
    "FORMAT_REPAIR",
  ]).nullable(),
  exceptionMessage: z.string().min(1).nullable(),
});
```

The JSON record is canonical diagnostic evidence. Observable OpenCode public tool/action/result material that is useful for diagnosis may be retained as additional bounded EvidenceRefs, but never hidden reasoning.

The coordinator-owned event is:

```ts
{ tag: "PROVIDER_DIAGNOSTICS_RECORDED"; evidence: readonly EvidenceRef[] }
```

It is not provider-emittable.

Every provider turn persists the diagnostic record before final turn reaction where possible. Non-empty bounded/redacted stderr is another EvidenceRef in the same event. On provider failure, `PROVIDER_FAILED.evidence` includes the diagnostic EvidenceRefs.

Known Order secrets are never persisted. Hidden chain-of-thought is never requested or recorded.

A provider turn may finish successfully at the OpenCode boundary and still fail Order's STAGE complete-batch admission. That failure has separate bounded diagnostic evidence:

```ts
type StageProviderBatchRejectionCode =
  | "EMPTY_BATCH"
  | "MULTIPLE_AGENT_MESSAGES"
  | "MULTIPLE_REQUIRED_INPUT"
  | "MULTIPLE_STAGE_BLOCK"
  | "MULTIPLE_STAGE_COMPLETION"
  | "MULTIPLE_CONTROLS"
  | "MULTIPLE_LIFECYCLE_PROPOSALS"
  | "PROPOSAL_WITH_CONTROL"
  | "UNRESOLVED_LIFECYCLE_PROPOSAL"
  | "PROPOSAL_ROLE_MISMATCH"
  | "COMPLETION_STAGE_MISMATCH"
  | "BLOCK_STAGE_MISMATCH"
  | "OPEN_REQUIRES_AGENT_MESSAGE";

type StageProviderBatchAdmissionDiagnostic = Readonly<{
  phase: "ORDER_STAGE_BATCH_ADMISSION";
  code: StageProviderBatchRejectionCode;
  eventTags: readonly string[]; // ordered, maximum 32
  truncated: boolean;
}>;
```

This JSON is Order-owned diagnostic evidence, not a provider event and not workflow state. It stores only the stable rejection code and ordered event-tag names. It never stores event bodies or the raw assistant response. `truncated` is true when the rejected batch contained more than 32 tags.

For a provider-successful but batch-rejected turn, the ordinary provider diagnostic may truthfully record `outcome = "SUCCEEDED"`. Order-admission evidence records why the batch was rejected. Persist no rejected effects or partial batch. Fail the Run through the existing provider-failure path with both sets of diagnostic evidence when available.

**R3 material rejection after batch admission.** Use the existing §21 capture and evidence store. Before preparing R3_CORRECTION retain under the productive prompt ID the minimal validated comparison inputs and SHA-256 over UTF-8 canonical JSON of the proposal actually compared, after any successful re-encoding and before daemon enrichment. Include the draft head or absence, source and manifest hashes, offered bases, required owners, scope citations and explicit §37.2 registration triples. Record each independent failure once by affected owner, exact key where applicable and §25 category (`REPLACEMENT_REQUIRED`, `ROW_REQUIRED`, `BINDING_REQUIRED` or `COVERAGE_REQUIRED`). Derive this evidence only from admitted identities and validator results. Exclude rejected event bodies, free-form errors, raw assistant output and hidden reasoning. If the complete comparison cannot be safely retained and verified, fail closed.

Verify each request, PREPARED and confirmed submission by §26 ID in §25 order against one trigger and §21 binding. Before correction require the successful productive diagnostic after the productive submission and any format submission. A format capture requires both `formatRepairAttempted` and `formatRepairSucceeded` true on that diagnostic. Without a format capture require false and null respectively. Reject missing, contradictory or out-of-order evidence. Verify the correction's own submission and diagnostic before admission. Its format flags remain false and null. Record a rejected replacement's material failures against its own ID. Use the existing evidence references for inspection and failure reporting. Neither rejection supplies a workflow event from the provider.

### 34.7 Required certification

The source and diagnostic boundaries preserve these obligations:

- title edit changes only the canonical H1 and uses source expected-hash/freshness behavior;
- archive creates exactly the marker, default queue hides it, Show archived returns it, restore removes it, and lifecycle/history is unchanged;
- clone/reconciliation derives `archived` from the marker;
- documentation Git status/commit handles archive marker add and tracked deletion without unrelated Git changes;
- malformed/absent/conflict/unexpected failures map to 400/404/409/500 respectively;
- source conflict returns the exact canonical diagnostic;
- stale approval/package conflict returns `STALE_AUTHORITY` with the exact diagnostic `staleAuthorityOwner`; reconciliation never selects an authoring phase, and signed human handback uses §11.1;
- provider diagnostic event/evidence is inspectable from Run history;
- a provider-successful but STAGE-batch-invalid turn records bounded `ORDER_STAGE_BATCH_ADMISSION` evidence with stable rejection code/tag sequence, persists no rejected effect and fails the Run;
- a batch-valid R3 proposal with several eligible material omissions, including after successful re-encoding, produces one distinct, durably prepared correction and only the complete admitted replacement becomes visible. Reject dropped obligations, invalid §25 sequences and replay across cancellation, restart or uncertain submission. Verify that failed correction permits neither acceptance nor writes;
- `AGENT_ACTIVITY_RECORDED` accepts only the closed category/summary/resource shape, is capped at 32 per productive turn, survives normal Run-event history/restart, and cannot change STAGE interaction/lifecycle semantics;
- unknown/raw provider activity, tool input/output/result/metadata, hidden reasoning and known secrets do not enter the activity event;
- live activity loss leaves provider completion/recovery unchanged and successful terminal context reconciliation may add only missing normalized activity records;
- repository lifecycle drafts can be returned with zero Run history without causing a reached stage or GET-side persistence;
- retired browser manual task Start cannot admit a Run; sign-off and automatic scheduler admit exact eligible tasks and no browser action invokes `/api/tick`;
- STAGE Cancel settles the unaccepted draft and refuses unsettled accepted intent under §11;
- stderr is bounded and known secrets are absent;
- no hidden reasoning or second diagnostic/log database is introduced.



## 35. Settings, readiness and human-first source-authoring contracts

This section is the P6 realization of the installation/configuration requirements owned by `GW-DOC-INSTALLATION-READINESS-V1`. It extends the existing configuration, project-manifest, WorkItem-source and OpenCode-account contracts without introducing a parallel settings model.

### 35.1 Canonical configuration identity

Every productive configuration read returns the exact canonical `OrderConfig` plus the SHA-256 of its canonical persisted UTF-8 bytes:

```ts
const OrderConfigStateSchema = z.strictObject({
  config: OrderConfigSchema,
  sha256: Sha256Schema,
});
```

The SHA is optimistic-concurrency identity only. It is not another configuration authority.

Every Settings mutation that changes `config.json` requires the caller's `expectedConfigSha256`. A stale hash returns a 409 conflict before mutation.

### 35.2 Connected repository projection

The browser consumes one canonical projection derived from `OrderConfig.repositoryRoots` plus each validated root manifest:

```ts
const ConnectedRepositoryStateSchema = z.strictObject({
  repositoryRoot: AbsoluteDirectoryPathSchema,
  status: z.enum(["READY", "ATTENTION"]),
  projectId: ProjectIdSchema.nullable(),
  workItemsRoot: RepositoryPathSchema.nullable(),
  manifestSha256: Sha256Schema.nullable(),
  attention: z.array(z.enum([
    "REPOSITORY_UNAVAILABLE",
    "REPOSITORY_IDENTITY_INVALID",
    "PROJECT_MANIFEST_MISSING",
    "PROJECT_MANIFEST_INVALID",
    "WORKITEM_ROOT_INVALID",
  ])).readonly(),
});
```

`repositoryRoot` is exact canonical Git top-level identity and remains available even when the manifest has drifted invalid. When `status === "READY"`, `projectId`, `workItemsRoot` and `manifestSha256` are non-null and describe the current validated manifest/effective document root. In `ATTENTION`, fields that cannot be proven are null and `attention` identifies the configuration defect. The projection does not copy the full project manifest into a new settings-owned shape. A document-root migration whose selected tree/manifest/current persisted source-path agreement or required post-commit source convergence cannot be proved reports ATTENTION with WORKITEM_ROOT_INVALID and the applicable source or operational diagnostic; retain proved fields, null only unproved fields. A proved root with only scheduler rearm failure is not an invalid root. Admission and isolation are governed by §35.7; this is derived observation, not a persisted quarantine state.

The existing project catalog remains authoritative for manifest concerns, authority and verification. Every editable productive workflow prompt, required/conditional method selection, Project-specific content and model choice must carry the exact currently registered READY ProjectId; STAGE external-reference grants are Project-specific. The shared catalog and shipped assignment templates remain reusable definitions but no editable shared assignment/model may change another Project's effective configuration. An old saved unregistered Project reference is retained inactive, never rebound. One canonical Project inventory and existing Settings expected-SHA custody are reused; no shadow registry or DTO.

### 35.3 Installation readiness projection

Readiness is a daemon-owned, on-demand observation of current canonical configuration and integration facts. It is not a persisted lifecycle state, a second Project registry or an independent mutation policy. The current strict query is:

```ts
const InstallationReadinessBlockerSchema = z.enum([
  "REPOSITORY_REQUIRED",
  "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION",
  "ORDER_AUTHORITY_REQUIRED",
  "MODEL_INVALID",
  "OPENCODE_ACCOUNT_REQUIRED",
  "OPENCODE_ACCOUNT_OBSERVATION_FAILED",
  "OPENCODE_MODEL_OBSERVATION_FAILED",
]);
const ProjectProductiveReadinessBlockerSchema = z.enum([
  "PROJECT_CONFIGURATION_REQUIRED",
  "PROJECT_MODEL_REQUIRED",
  "PROJECT_MODEL_UNAVAILABLE",
  "PROJECT_REFERENCE_ROOT_CONFIGURATION_REQUIRES_ATTENTION",
  "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION",
  "REPOSITORY_GIT_IDENTITY_REQUIRED",
]);
const ProjectProductiveReadinessSchema = z.strictObject({
  projectId: ProjectIdSchema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
  ready: z.boolean(),
  blockers: z.array(ProjectProductiveReadinessBlockerSchema).readonly(),
});
const InstallationReadinessSchema = z.strictObject({
  ready: z.boolean(),
  blockers: z.array(InstallationReadinessBlockerSchema).readonly(),
  projects: z.array(ProjectProductiveReadinessSchema).readonly(),
});
```

**Scope and classification.** Installation-level blockers describe common Order authority, account/provider observation and fresh bootstrap capability; they must not aggregate the failure of an unrelated configured Project. `REPOSITORY_REQUIRED` means zero configured target repositories; `REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION` at installation level means no admitted READY registered target despite configured roots, not that any one of several repositories is in ATTENTION. `ORDER_AUTHORITY_REQUIRED` means common governing authority cannot be established. A missing usable active account is `OPENCODE_ACCOUNT_REQUIRED`; failed account observation is `OPENCODE_ACCOUNT_OBSERVATION_FAILED`; failed model catalog observation is `OPENCODE_MODEL_OBSERVATION_FAILED`, **not** proof that any selected model is unavailable. `MODEL_INVALID` is a bootstrap capability blocker only when account/catalog observations succeeded and no registered READY Project has an explicitly selected usable productive model. Do not emit `MODEL_INVALID` merely because no registered Project can yet be identified or observation failed. A saved but unavailable Project model is reported against that Project, not as a global prohibition while another Project can work.

Each Project row is keyed to one **currently registered and independently verified READY** ProjectId + canonical repositoryRoot pair. Its blockers describe that Project's missing instruction-settings row, missing explicit default, unavailable selected default, invalid Project STAGE reference grant, repository-specific configuration, or missing required local Git identity respectively. A missing default remains a Project-level setup blocker even if one assignment-specific model can run; the exact assignment's independently valid selection is not prohibited merely by that summary. The former installation-global `REPOSITORY_GIT_IDENTITY_REQUIRED` and `REFERENCE_ROOT_CONFIGURATION_REQUIRES_ATTENTION` conditions are deliberately allocated to the affected Project/repository, with the latter represented as `PROJECT_REFERENCE_ROOT_CONFIGURATION_REQUIRES_ATTENTION`: do not preserve their global aggregation or interpret unscoped historical reference roots as current grants. A repository without a verifiable ProjectId remains an ATTENTION entry in the existing connected-repository projection, never a fabricated Project row. `projects[].ready` means zero row blockers and satisfied common provider/authority prerequisites; it is an overview, **not** the admission predicate for every role, stage or retained chain. Project A's degraded row never poisons Project B.

**Exact productive admission.** Before any new Run, RunEvent, provider or other productive effect, the existing daemon owner validates the WorkItem's exact READY Project/root identity and shared prerequisites, then applies §35.12's effective selection and binding lifetime for the operation. Check the selected effective method and its selected model against a successfully observed catalog; do not require every other assignment/default/retained-chain model to be usable. Check repository Git identity and Project reference grants only for the operation/effect that requires them; do not borrow another Project's configuration. Unprovable historical/nonproductive bindings do not admit new work. A missing Project settings row, required selection, model catalog observation or actual selected-model availability yields the corresponding **typed** affected prerequisite refusal rather than a generic internal defect. Installation and Project summary flags do not override this operation-specific predicate. Existing account mutation exclusion, source/approval/currentness, repository custody, and lifecycle checks remain in force; no readiness query alone grants mutation authority. The browser and installer use the same daemon-owned projection and refusal facts, not an independently reconstructed blocker policy.

The existing `GET /api/settings/readiness` returns this one strict `InstallationReadiness` to an authenticated browser session or the admitted daemon Bearer header for the installed local installer process. No other Settings endpoint gains Bearer admission. Public `/api/health` remains liveness/version only. The installer consumes the already-proven loopback bind and owner-only daemon token without redirects; after daemon activation it requires `ready === true`, zero installation-level blockers **and** its exact explicitly selected initial ProjectId + canonical repositoryRoot row with `ready === true` and zero row blockers. That initial Project must have its explicit usable default model under GW-FR-007/GW-FR-079; another READY Project does not substitute. An established update/recovery does not acquire a fresh-install readiness obligation. Unavailable, malformed, inconsistent or unauthorized observations fail applicable fresh installation before the §2 commit boundary. The readiness read is nonmutating and exposes no credential values.

### 35.4 Focused Settings commands

Settings mutates canonical state only through focused commands:

```ts
const ConnectRepositorySchema = z.strictObject({
  expectedConfigSha256: Sha256Schema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
});

const DisconnectRepositorySchema = z.strictObject({
  expectedConfigSha256: Sha256Schema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
});

const UpdateReferenceRootsSchema = z.strictObject({
  expectedConfigSha256: Sha256Schema,
  projectId: ProjectIdSchema,
  referenceRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique).readonly(),
});

const MigrateWorkItemDocumentRootSchema = z.strictObject({
  repositoryRoot: AbsoluteDirectoryPathSchema,
  expectedManifestSha256: Sha256Schema,
  targetWorkItemsRoot: RepositoryPathSchema,
});
```

There is no generic browser command that posts an arbitrary replacement `OrderConfig`, raw project-manifest object or TOML text.

Repository connect/disconnect and **Project-scoped** STAGE reference-root mutations produce validated v5 OrderConfig snapshots through the one configuration owner. Project default/assignment model edits go exclusively through the saved instruction document's exact Project row and expected-SHA writer; there is no global model command or fallback. Document-root migration stays owned by the selected repository manifest, not OrderConfig.

### 35.5 Configuration activation contract

A successful config-changing Settings mutation is not considered active merely because new bytes reached `config.json`.

The daemon owns one serialized configuration-activation boundary:

1. prove no active Run or account-login/account-mutation operation conflicts with reconfiguration;
2. verify the expected config hash;
3. build and fully validate the proposed immutable `OrderConfig`;
4. preflight the configured repository identities and the specific Project's proposed STAGE external-reference grants against the proposed v5 configuration; Project models are validated separately at their Project-keyed instruction Settings transaction and again at retained Run/provider admission, not via a global OrderConfig model;
5. quiesce the current coordinator scheduler;
6. construct a candidate `CoordinatorRuntime` over the same canonical database/state root using the proposed immutable config;
7. reconcile canonical repository sources under that candidate;
8. atomically persist the config bytes;
9. atomically replace the daemon's current coordinator-runtime reference with the candidate and start its scheduler;
10. return the new `OrderConfigState` and `InstallationReadiness`.

If candidate activation fails before the runtime swap, the old runtime/config remain authoritative and the old scheduler is resumed. If reconciliation changed projection state before a later activation failure, the old runtime performs canonical reconciliation before service resumes.

`CoordinatorRuntime.config` itself remains readonly. Reconfiguration replaces the whole immutable runtime snapshot; it never mutates `runtime.config` in place.

Only one configuration activation may run at a time.

### 35.6 Repository disconnect visibility

Disconnecting a repository removes it from the current productive configuration but does not delete its repository files or installation-local historical Run/evidence records.

Ordinary active-work queries project only WorkItems whose exact `repositoryRoot` remains in current `OrderConfig.repositoryRoots`. Historical records are retained in SQLite and become visible again when the same repository is validly reconnected/reconciled.

Disconnect is rejected while any active Run belongs to a WorkItem in that repository or a WorkItem in that repository is in EXECUTION or AWAITING_ACCEPTANCE, even with no active Run or queued review. Recheck the exact removed repository roots and their WorkItems at the existing serialized configuration-activation admission boundary (§35.5) before preflight, scheduler/configuration/runtime mutation; retain the broader existing active-Run/account guards. The denial does not change configuration, repository bytes, WorkItem/Approval/history, or scheduler state. Other repositories and completed historical work do not independently trigger this signed-work restriction.

### 35.7 Repository document-root migration contract

The project manifest remains the only document-root configuration authority.

Before migration, Order resolves:

- exact repository root;
- current validated manifest bytes + SHA-256;
- current effective `workItems.root`;
- target repository-relative root;
- complete deterministic governed WorkItem path set under the current root.

Migration admission requires:

- matching `expectedManifestSha256`;
- target path is repository-contained, non-Git and valid under the existing project-manifest contract;
- no active Run for any WorkItem in the repository;
- no WorkItem in the repository is in `EXECUTION` or `AWAITING_ACCEPTANCE`, including queued review or retest without an active Run; recheck within the existing serialized migration admission boundary before filesystem, manifest, database or scheduler mutation;
- destination contains no conflicting governed WorkItem bytes;
- no Git operation or filesystem condition makes the move untrustworthy.

Under the existing serialized Settings and repository effect exclusion, the shell project/document owner and daemon current-source projection owner perform one bounded migration. Hold target-repository exclusion through migration commit or compensation and required post-commit source convergence or established isolation; prevent overlapping path-dependent reads from presenting mixed projections as current and reject overlapping mutations/launches. Other repositories' admitted work is not stopped. No ordinary reconciliation or new draft materialization before the migration commit boundary.

1. Capture the exact original manifest, current governed tree (directory/file existence, regular-file/directory identity, modes and hashes) and affected persisted current source-path membership. Stage/copy every governed WorkItem directory to the target without changing bytes. A preexisting destination is admissible only on exact equality; never delete a preexisting or externally changed tree.
2. Verify the staged destination against the original snapshot, including an empty/absent tree. If copying fails before activation, the old selected root remains authoritative; clean only invocation-created partial bytes whose ownership and unchanged identity are proved.
3. Produce manifest bytes whose only semantic change is effective `workItems.root`; recheck expected original manifest and both trees before atomic manifest replacement selecting the verified target. Physical copies are not productive roots.
4. Transactionally update every affected current WorkItem deterministic source-path projection to the selected target, preserving IDs, source hashes and lifecycle history. Verify exact membership and manifest/tree/database agreement before former-tree cleanup. Zero affected known WorkItems means an empty projection update, not permission to skip tree verification.
5. Remove only the proved former tree after agreement; re-read/parse/hash selected manifest, governed tree and exact persisted path membership against the invocation snapshot. Successful readback of the selected complete target, exact manifest and paths, and completed former-tree removal is the invocation's migration commit boundary. No ordinary source reconciliation, source registration/update, lifecycle transition or draft ArtifactRef write occurs before that boundary. After commit, run ordinary reconciliation and required draft materialization only for the selected repository under the existing source owner. Global duplicate-ID inspection may be read-only; do not apply missing-source plans or mutations to unrelated roots. Report command success only after required target convergence and readback; successful root commit alone is not successful command completion.

Pre-commit failure handling (before any ordinary source effects): if the old root was not changed and remains proved current, return failure with old root sole productive. Otherwise attempt compensation while preserving a verified complete copy: restore missing former-tree entries from the verified destination/original snapshot only after proving every surviving entry matches the original; refuse foreign/conflicting bytes. Verify complete old tree before restoring original manifest and current source-path projections; independently attempt safe compensation steps, but delete only an invocation-created unchanged target after old tree/manifest/database agreement is proved. Never remove the last complete copy, overwrite unproved external bytes or claim successful rollback without proof.

If pre-commit compensation cannot prove the old root restored, return failure with actual primary and compensation diagnostics, without claiming migration success; isolate only the affected repository from productive admission and ordinary projection/draft mutation until the existing source/manifest owner freshly proves current selected-root consistency and required identities. If the manifest still selects a coherent complete target, preserve that selection after fresh proof; do not repeat failed cleanup or treat retained residual bytes as a productive root. No root is admitted as productive during unproved consistency. Preserve every surviving complete copy; expose §35.2 attention and applicable typed source conflict. An operator may explicitly restore the manifest/tree/source-path agreement and recheck through existing readiness/source admission. Never select an alternative root or guess which copy is authoritative. No second root authority or persisted migration status.

Post-commit failure handling: the proved selected root remains authoritative. A reconciliation transaction, subsequent draft materialization or final readback failure reports that the root change committed but source reconciliation is incomplete, with the last proved committed root and actual diagnostic; report the current selected root only if freshly proved. Never restore the former manifest or paths, delete the selected tree, undo ordinary source/lifecycle effects or rewrite historical ArtifactRefs. Keep that repository nonproductive and withhold affected current projections until the ordinary source owner proves current root agreement and completes/rechecks target-local reconciliation and applicable draft snapshots. Retain completed ordinary effects; retry through the existing ordinary reconciliation ingress, not the migration command. Re-inspect current sources, apply only still-needed changes under existing source/lifecycle law and reuse exact existing ArtifactRefs; no duplicate registration, transition, invalidation or snapshot. A legitimate ordinary missing/conflicting source follows its existing diagnostic law, not inferred migration corruption. A scheduler/readiness rearm failure after proved convergence reports an operational failure, not grounds for rollback or false root invalidity. Recheck actual readiness before further launch.

Before startup/ordinary reconciliation and all affected current-path proof/effect boundaries, compare actual validated selected manifest with every persisted deterministic current source path and required selected-tree/source identity. Refuse mixed/unproved membership before interpreting it as missing-source reconciliation. Under verified filesystem operations and atomic SQLite path updates, interruption before manifest activation leaves old complete; after activation/before path commit both complete copies are retained and mixed known paths refuse; after path commit the selected target is complete even if former cleanup is partial; rollback selects old only after proving complete old tree and preserves target until agreement. With zero known WorkItems, prove the selected tree independently of membership. On restart never infer historical migration success or repeat cleanup/compensation without the invocation snapshot. For each coherent selected root independently run existing ordinary source reconciliation, including any missing current snapshots, before productive admission; failed/unproved root or source convergence isolates that root without preventing unrelated coherent roots from starting. The existing explicit ordinary reconcile ingress accepts the strict §34.5 { repositoryRoot, expectedManifestSha256 } branch for exact configured canonical repository and current selected manifest identity. Under target-root exclusion recheck that identity, selected tree and persisted deterministic source paths before effects and after awaited proof; stale/foreign/mixed/unproved roots refuse with existing typed conflict/diagnostic. Reconcile only that target, reprove convergence before lifting exclusion, and admit coherent but unconverged roots without productive-ready filtering. The ordinary {} and exact Acceptance branches retain their distinct authority. Read-only observation cannot reconcile. Verify actual current root, source/projection agreement and applicable snapshot identities before lifting exclusion; preserve ordinary source diagnostics and legitimate changes. No reliance on a lost in-memory guard, new persisted migration marker or unproved power-loss/storage-failure guarantee. Residual trees are not automatically deleted; the manifest alone selects the root.

Existing ArtifactRefs and Approval/Run history are immutable historical records and are not path-rewritten. Repository draft discovery after migration may create new ArtifactRefs for the same unchanged lifecycle bytes at the new deterministic paths. Existing freshness/project-manifest rules then determine whether pre-signoff material requires revalidation; migration itself does not fabricate conformance or approval continuity.

The manifest mutation must preserve unrelated project configuration/authority. A generic parse-and-reserialize rewrite that changes unrelated manifest semantics/text is not an acceptable correctness mechanism.

### 35.8 WorkItem source authoring projection

`WorkItemSourceSnapshot` remains the one canonical source snapshot and is extended with the exact human-authored body derived by the core source parser:

```ts
const WorkItemSourceSnapshotSchema = z.strictObject({
  path: WorkItemSourcePathSchema,
  sha256: Sha256Schema,
  metadata: WorkItemSourceMetadataSchema,
  markdown: MarkdownTextSchema,
  bodyMarkdown: MarkdownTextSchema,
});
```

`markdown` is the exact complete portable file for technical inspection/audit. `bodyMarkdown` is the exact byte-preserving body region beginning with the canonical H1 and is the normal Source editor buffer.

Body save uses:

```ts
const settledStageWriteFenceFields = {
  expectedStage: UpstreamReturnStageSchema,
  expectedRunId: RunIdSchema,
  expectedRunEventSequence: z.number().int().nonnegative(),
  discardProposalEventId: RunEventIdSchema.nullable(),
} as const;

const sourceBodyWriteFields = {
  expectedSha256: Sha256Schema,
  bodyMarkdown: MarkdownTextSchema,
} as const;

const ExpectedHashWorkItemBodyWriteSchema = z.union([
  z.strictObject(sourceBodyWriteFields),
  z.strictObject({ ...sourceBodyWriteFields, ...settledStageWriteFenceFields }),
]);
```

The source core owner verifies the expected complete-file hash, parses the current metadata envelope, validates the proposed body, recomposes:

```text
current exact metadata envelope + proposed exact body
```

and persists through the existing expected-hash source-write effect. It must not regenerate, reorder or normalize the metadata envelope during a body-only save. For a confirmed conversational clarification in a settled authoring turn use §18's exact four-field current-owner fence with the same body-only ingress; ordinary Save has no fence fields. The current editable artifact Save schema likewise uses the existing strict ExpectedHashMarkdownWrite fields or those exact fields extended by settledStageWriteFenceFields; parse one whole strict branch, not independent optional keys. This is the current §18 extension of the retained §31 shape, not another source mutation path.

The existing full-source parser remains the authority for externally edited repository files.

### 35.9 Settings/account endpoint ownership

Existing OpenCode account endpoints and `OpenCodeAccountState` remain canonical. Settings reuses them; no settings-specific account shape/endpoints duplicate that owner.

Authenticated same-origin Settings endpoints are limited to canonical queries/commands for (the existing readiness GET also admits the bounded local installer Bearer read specified in §35.3):

- config state;
- installation readiness;
- connected repositories;
- connect/disconnect repository;
- update a selected registered READY Project's default/assignment model through the existing versioned instruction-Settings expected-SHA command (remove the installation-global model mutation);
- update STAGE reference roots for an exact selected READY Project through the existing versioned OrderConfig expected-SHA command;
- migrate repository document root.

The server remains transport-only and calls daemon command/query owners. UI `http.ts` parses canonical P6 schemas and owns no configuration policy.

### 35.10 Required failure semantics

Known Settings failures use the existing canonical HTTP error shape.

At minimum:

- stale config/manifest identity -> 409;
- active Run/login/mutation blocker -> 409;
- invalid repository/model/path input -> 400 when request-invalid, otherwise 409 when canonical current state prevents the requested operation;
- missing configured repository/project -> 404;
- unexpected activation/migration defect -> 500.

No failure path silently falls back to another repository, model, account or document root.


### 35.11 Historical OrderConfig v4 and bounded v3 migration

The first-class Settings/readiness design requires the daemon to start while installation configuration is incomplete. Config v3 cannot represent that state because it requires a model and at least one repository.

The historical v4 contract, retained solely as explicit migration input for the v5 contract in §35.12, was:

```ts
const OrderConfigSchema = z.strictObject({
  version: z.literal(4),
  model: OpenCodeModelRefSchema.nullable(),
  repositoryRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique).readonly(),
  referenceRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique).readonly(),
});
```

Config v4 distinguishes:

- **valid configuration state** — the file is structurally/canonically valid and the daemon may start;
- **productive readiness** — derived separately by `InstallationReadiness`.

A historical v4 config with zero repositories and/or model = null was structurally valid but not productively ready. Under v5, a missing model is reported against the specific registered Project rather than as a global productive default.

Reading an existing v4 config validates its schema, stored path syntax/uniqueness and state-root separation without requiring every configured external path to be currently reachable. Exact realpath/Git-root/directory proof is mandatory when a root is added or changed and is repeated by readiness before productive use. This preserves the last configured identity so Settings can repair/remove a path that later disappears or drifts.

The installer/update path performs one deterministic v3→v4 conversion:

```text
v3.model -> v4.model unchanged
v3.repositoryRoots -> v4.repositoryRoots unchanged
v3.referenceRoots -> v4.referenceRoots unchanged
version 3 -> 4
```

No semantic choices were introduced at the historical v3→v4 migration. The subsequent v4→v5 transition in §35.12 does not copy an old model or reference root to any Project without authorization.

A configuration-capable daemon/recovery flow may persist:

```json
{
  "version": 4,
  "model": null,
  "repositoryRoots": [],
  "referenceRoots": []
}
```

as a valid non-productive configuration so authenticated Settings can expose and repair readiness blockers. Fresh installation may use this shape only as an intermediate rollback-safe state, subject to `GW-FR-007-GUIDED-PRODUCTIVE-BOOTSTRAP` and `GW-FR-079-PRODUCTIVE-INSTALLATION-READINESS`. Its required readiness observation is §35.3; installation classification, commit, rollback and finalization are owned by `GW-DOC-TECHNICAL-ARCHITECTURE` §§2/34.13. An established update/recovery may remain configuration-capable; neither config validity nor retained bytes constitute proof of prior successful installation.

Historical v4 daemon startup under incomplete configuration performed the following; v5 startup and per-Project readiness supersede this policy:

- validates the config file;
- opens canonical state/database/session infrastructure;
- skips repository reconciliation when no repository is configured;
- skips model/provider preflight when `model === null`;
- starts the authenticated HTTP/UI surface;
- exposes readiness blockers;
- rejects productive commands whose prerequisites are absent with canonical 409 recovery errors.

It must not fabricate defaults merely to reach ready state.


### 35.12 Current Project-scoped productive configuration and admission

**Project and custody.** Current productive OrderConfig is v5. The only Project registration source remains the exact configured repository roots plus validated manifest identities; there is no internal Order Project or second Project registry. The global OpenCode credential/account and provider-model catalog are installation capabilities, not effective Project choices. Editable productive configuration always resolves against one exactly registered READY Project.

~~~ts
const OrderConfigV5Schema = z.strictObject({
  version: z.literal(5),
  repositoryRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique).readonly(),
  projectReferences: z.array(z.strictObject({
    projectId: ProjectIdSchema,
    repositoryRoot: AbsoluteDirectoryPathSchema,
    referenceRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique).readonly(),
  })).readonly(),
});
~~~

Project reference-grant rows have unique Project IDs and record the current exact canonical repositoryRoot as an identity fence, not a second registration authority. A new/changed grant requires that exact READY connected repository/manifest pair; a different root later using the same ProjectId cannot reactivate an old grant without explicit operator re-adoption. Previously saved disconnected rows remain literal and inactive. Reference paths must be current, canonical, and disjoint from **all** configured target repositories. STAGE is granted external_directory access only to the admitted Run Project's explicit roots; an absent grant means no external roots. No installation-global reference root can leak to another Project.

**One saved instruction-Settings owner.** The existing stateRoot/agent-instructions.json expected-SHA whole-document owner remains the only productive workflow configuration writer. Its current v3 branch retains `InstructionAssignmentSchema` and `InstructionConditionalSchema` as shared strict schema-building primitives for the current `InstructionAssignmentV3Schema`/conditional union; their predecessor-only document wrappers, saved-file unions, decoders and runtime entrypoints migrate to the installer tool. Reuse the existing skill/prompt/model-reference/Markdown schemas with strict Project-scoped overrides:

~~~ts
// Current v3 conditionals admit an exact Project-only pair or manifest-concern triple;
// the predecessor triple-only grammar remains installer input.
const ProjectOnlyConditionalSchema = z.strictObject({
  skillId: NonEmptyNoNulStringSchema,
  projectId: ProjectIdSchema,
});
const InstructionConditionalV3Schema = z.union([InstructionConditionalSchema, ProjectOnlyConditionalSchema]);
const InstructionAssignmentV3Schema = InstructionAssignmentSchema.extend({
  conditional: z.array(InstructionConditionalV3Schema).readonly(),
});
const ProjectWorkflowSettingsSchema = z.strictObject({
  projectId: ProjectIdSchema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
  defaultModel: OpenCodeModelRefSchema.nullable(),
  assignmentOverrides: z.array(InstructionAssignmentV3Schema).readonly(),
  assignmentModels: z.array(InstructionAssignmentModelRefSchema).readonly(),
  promptOverrides: z.array(z.strictObject({
    id: NonEmptyNoNulStringSchema,
    markdown: InstructionMarkdownSchema,
  })).readonly(),
  skillOverrides: z.array(z.strictObject({
    id: NonEmptyNoNulStringSchema,
    markdown: InstructionMarkdownSchema,
  })).readonly(),
});
const AgentInstructionsConfigV3Schema = z.strictObject({
  version: z.literal(3),
  skills: z.array(InstructionSkillV2Schema).readonly(),
  prompts: z.array(InstructionPromptSchema).readonly(),
  assignments: z.array(InstructionAssignmentV3Schema).readonly(),
  projectSettings: z.array(ProjectWorkflowSettingsSchema).readonly(),
});
~~~

The library of skill/prompt definitions and the 22 packaged template assignments are reusable source material, **not installation-wide editable effective workflows**. The shipped source has 22 skill definitions, 13 prompts, 22 assignment keys, 41 required skill placements and zero default Project bindings. New productive settings may only modify an exact Project's projectSettings entry; the shipped catalog/assignment templates cannot be mutated to alter another Project. Skill library content Save cannot overwrite a definition's ID when that definition is referenced by any packaged assignment template or saved Project assignment: Save creates a new `LOCAL` skill with a fresh `local/<UUIDv4>` ID and leaves the old definition, assignments, Project methods and retained Runs unchanged. Curated definitions also produce `LOCAL` derivatives rather than modifying their reviewed identity; only unreferenced `LOCAL` skills may be edited in place. Packaged required/conditional references count even without a saved Project override. Workflows alone explicitly adopts a new skill ID for one selected READY Project or saves that Project's own `skillOverrides` content for an existing skill, via the same expected-SHA transaction; other Projects remain unchanged. Skill-library creation/adoption makes definitions available, never assigned to a Project.

**Shipped v3 instruction adoption.** During stopped upgrade, the installer alone replaces a proven previous shipped R3 prompt and planning skill with their current packaged definitions. Match exact identities and prior bytes, verify the curated source record and effective content digest, and validate the complete candidate before one expected-SHA settings write. Already current definitions require no write. Preserve Project overrides, assignments, model choices, local definitions, unrelated settings and retained Run bindings. Never guess at a modified or ambiguous shipped identity. On failed proof or concurrent change leave the original intact and report the conflict. Use §35.12 effective selection for new Runs without runtime compatibility logic.

A projectSettings entry is unique by ProjectId and records the exact connected canonical repositoryRoot solely as an identity fence. A new/changed entry requires both values to match one current READY connected repository/manifest; disconnected identities and an unrelated root later claiming the same ProjectId remain inactive until explicitly adopted for that root. This is not a second Project registry. assignmentOverrides are sparse, full InstructionAssignment replacements selected by an existing kind/stage/role/QA template key, unique within their enclosing Project. Within that same Project assignmentModels are unique by that key. promptOverrides and skillOverrides must have unique admitted definition IDs. An exact conditional reference is either (skillId, projectId) or (skillId, projectId, concernId), with a Project ID **equal to the enclosing Project** and a concern admitted only when actually declared by that manifest. Project-wide skill refs remain usable without concerns.

**One effective-resolution law.** New Run admission proves the WorkItem's registered READY ProjectId **and exact canonical repositoryRoot pair** from the existing connected Project projection, selects that Project's assignment override or immutable shipped template, resolves its prompt/skill text through exact same-Project overrides or reviewed catalog definitions, and applies required plus exact project/concern skill references through one pure selector. The productive model is the selected Project's assignment-specific model, else its own explicit defaultModel; if absent, only that affected stage/role fails admission with an exact Project-specific recovery blocker. There is **no** installation-global provider/model default, internal Order Project, foreign Project fallback, copied saved legacy default, or silent provider-side model selection. Project A edits do not change Project B's effective prompt/skill/model bytes. The new strict v3 root binding includes admitted projectId and proved canonical repositoryRoot, exact method/source/model bytes, configuration SHA and Project-scoped origin PROJECT_ASSIGNMENT or PROJECT_DEFAULT. Old v1/v2 root/reference and provider-v1 bytes are **installer-only inputs**. A historical Run is never converted into a productive v3 root: existing current Runs continue through verified strict v3 binding; converted old Runs admit **read-only inspection only** and their historical method/model cannot authorize continuation, retry, repair, provider transport or dependent Run creation. A **separately authorized new v3 Run** may reference an immutable historical candidate, signed Approval, RunEvent or task predecessor only where the existing §18 and D05.3 eligibility, exact current Project/root, budget, human SUBMIT/explicit Start or Resume, and fresh v3 method/model binding independently admit that new Run. Such references are historical facts, not a permission inherited from the carrier. An existing pre-v3 Run is never rebound or resumed as a current productive Run. No current Settings/model selection supplies historical provenance.

**STAGE binding lifetime.** Each new stage Run entitled by a current marked phase receipt or lawful same-phase Continue/Retry/Resume replacement resolves the current saved Project method/model through the effective-resolution law above. Prove current Project/root/model, capture configuration SHA and recheck after awaited preparation and transactionally before Run creation. No predecessor configuration fallback. Preserve exact humanDecisionId epoch and actual predecessor/draft/question/material lineage independently of configuration selection. Record the new Run's own immutable v3 binding. Within an admitted Run, ordinary input, permitted session replacement and either §25 follow-up use its recorded binding. Missing or changed settings refuse only Run preparation and leave the human phase intact. Restart may settle a current marked pending entry once. Old unmarked acceptance does not request AI. Signed task/QA chains keep their existing binding lifetime.

**Canonical historical Run evidence (LEG-I01, decided).** The single current-format history grammar lives here, uses existing `RunId`, `WorkItemId`, `EvidenceRef`, `RunRole` and Project schemas, and is distinct from productive `RunInstructionProvenanceSchema`:

~~~ts
const HistoricalOriginalEvidenceSchema = z.strictObject({
  runId: RunIdSchema,
  kind: z.enum(["ROOT", "REFERENCE", "PREPARED", "SUBMITTED", "SESSION", "REPAIR", "DIAGNOSTIC"]),
  ref: EvidenceRefSchema,
});
const HistoricalModelProofSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("PROVED"),
    model: OpenCodeModelRefSchema,
    source: z.enum(["PREPARED", "CONFIRMED_SESSION", "CONFIRMED_DIAGNOSTIC"]),
    evidence: z.array(HistoricalOriginalEvidenceSchema).min(1).readonly(),
  }),
  z.strictObject({
    status: z.literal("UNKNOWN"),
    reason: z.enum(["NEVER_RECORDED", "NO_CONFIRMED_SELECTION"]),
  }),
]);
const HistoricalRunProvenanceV1Schema = z.strictObject({
  kind: z.literal("HISTORICAL_NONPRODUCTIVE"),
  version: z.literal(1), // the current history-carrier version, not an old parser
  runId: RunIdSchema,
  workItemId: WorkItemIdSchema,
  projectId: ProjectIdSchema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
  approvalId: ApprovalIdSchema.nullable(),
  executionTaskId: ExecutionTaskIdSchema.nullable(),
  stage: WorkStageSchema,
  role: RunRoleSchema,
  attempt: z.number().int().positive(),
  baselineCommit: GitCommitSchema,
  triggerEventId: RunEventIdSchema.nullable(),
  rootRunId: RunIdSchema,
  originalRoot: HistoricalOriginalEvidenceSchema,
  originalReference: HistoricalOriginalEvidenceSchema.nullable(),
  providerEvidence: z.array(HistoricalOriginalEvidenceSchema).readonly(),
  modelProof: HistoricalModelProofSchema,
});
// One current inspection contract; no historical parser, endpoint or DTO branch.
const RunModelSelectionInspectionSchema = z.union([
  RunInstructionProvenanceSchema,
  HistoricalRunProvenanceV1Schema,
]);
~~~

The stopped converter must prove exact Run/WorkItem/task/Approval/stage/role/attempt/baseline membership, the unique causal root and (for a linked Run) the exact same-chain original root/reference. Every `HistoricalOriginalEvidenceSchema` locator is an original persisted `EvidenceRef` of its actual producing Run, with matching SHA-checked bytes, capture event, prompt/trigger and sequence where applicable; `DIAGNOSTIC` locates the existing `provider/<promptId>/diagnostic.json`, never a reconstructed current observation. Retain real prepared/submitted/session/repair/diagnostic originals by their exact kinds. No source path is guessed from a label.

A `PROVED` model requires independently retained evidence that actually names the model: `PREPARED` means an SHA-checked v2 prepared capture with exact Run/root/binding, request, trigger, prompt and session membership, proving **selected request model only**, not successful submission/execution; `CONFIRMED_SESSION` requires a separately persisted, verifiable exact session-model observation, never a live readback or inferred current model; `CONFIRMED_DIAGNOSTIC` requires a persisted exact-turn diagnostic with `outcome=SUCCEEDED`, null failurePhase and exceptionMessage, coherent format-repair status, verified trigger/prompt/session, capture ordering and original EvidenceRef/SHA, under the producer's admitted model/session binding contract. A failed diagnostic is retained as actual original evidence but cannot independently prove successful binding. Validate **every** independently qualifying model claim and reject any distinct model before choosing a proof source; source priority is **only a deterministic representation rule**, never conflict arbitration. If agreeing witnesses exist, choose `CONFIRMED_DIAGNOSTIC` when a qualified successful diagnostic exists, otherwise `CONFIRMED_SESSION` when independently persisted confirmed session evidence exists, otherwise `PREPARED` for an eligible v2 prepared selection. The selected source does not elevate a prepared-only request to successful inference. Populate `modelProof.evidence` with **every distinct qualified model-witness EvidenceRef**, not an arbitrary first witness, and `providerEvidence` with every distinct verified original provider EvidenceRef, including failed diagnostics as history but not model proof. Within each array use the single stable order `(producing runId, producing RunEvent.sequence, kind, ref.relativePath, ref.sha256, ref.mediaType)` ascending, compare scalar fields lexically except the integer sequence numerically, and deduplicate only identical full `HistoricalOriginalEvidenceSchema` values. If one original EvidenceRef has ambiguous, absent or contradictory producing event/sequence/bytes, fail conversion rather than choosing a tie. Serialize the validated arrays and canonical carrier once; unchanged originals must produce byte-identical JSON and SHA on every re-entry. A historical bound root/reference claim alone is never proof of successful provider admission. `UNKNOWN/NEVER_RECORDED` is restricted to complete valid lineage with no independently recorded model claim; `UNKNOWN/NO_CONFIRMED_SELECTION` indicates an old method/request model claim without independently qualifying proof. Missing, malformed, foreign, ambiguous or conflicting **required** original evidence is `BLOCK_UNPROVABLE`, not UNKNOWN.

The carrier requires its original root and unique historical membership; the absence of a required root is not permission to make `originalRoot` nullable, omit the anchor, silently admit an unbound Run or invent a substitute. Preserve the original Run, its evidence and reversible prior installation under the existing failed-conversion policy. The D05.3 legacy task/QA boundary is **not** an exception to this installer requirement: a pre-v3 Run missing its required original root blocks conversion, irrespective of whether a later TODO/QA action might otherwise be eligible. After successful conversion, a task with no prior Run may start normally and an otherwise eligible completed legacy candidate may be referenced by a **new** independently admitted v3 Builder/QA Run; an existing pre-v3 Run may never receive a new v3 binding. An incomplete/malformed required historical carrier blocks the affected transition rather than creating a new Run from an unproved predecessor. The ProjectId/root pair records **verified current WorkItem membership**, not a retrospective Project origin for historical global model selections. Do not fabricate historical prompt, Project defaults, Approvals or provider calls.

**One durable SHA anchor, existing Run/evidence owners.** The immutable `<stateRoot>/evidence/<runId>/instructions/historical-provenance.v1.json` holds exactly `canonicalJson(HistoricalRunProvenanceV1Schema.parse(value)) + "\n"` encoded as UTF-8, published and reread through the existing no-follow, regular-file, same-Run immutable evidence writer. The **existing** `runs` table gains only nullable `historicalProvenanceSha256` in productive SQLite **v6**; its non-null SHA-256 is the independently persisted anchor for the exact bytes. This is not a second table, Run/event identity, general evidence registry, mutable workflow state or DTO; public `RunSchema` and ordinary Run SELECT fields remain unchanged. Fresh v6 Runs have NULL. The stopped installer inserts an anchor **only** for a validated converted historical Run with NULL, checks exact stored SHA on idempotent re-entry and rejects a different existing anchor; it does not update Run/RunEvent/Approval historical fields. It stages/publishes the immutable evidence bytes and anchor through existing installation snapshot/SQLite transaction and rollback custody, preserving prior originals; a staged orphan without an anchor is never admitted and is handled only by installer custody.

**One strict current inspection contract.** At existing authenticated `GET /api/runs/:id/evidence?view=model-selection`, return exactly one branch of `RunModelSelectionInspectionSchema`: a strict current-v3 `RunInstructionProvenanceSchema` object for the exact selected Run/method, or the anchored `HistoricalRunProvenanceV1Schema` object for a verified converted old Run. The pre-cutover implementation's array of method selections is **not** the current endpoint contract; migrate that producer and all browser/HTTP consumers in LEG-I04/S-05 without a compatibility response. The current object must be derived from the exact retained current Run binding and its own Project/model/method identity, never current Settings selection. Historical inspection reads its own v6 Run-row SHA, validates `Sha256Schema`, reads the fixed evidence path without following symlinks, checks exact SHA bytes, parses the **current** carrier and crosschecks Run/WorkItem/root/Approval plus original evidence locators/SHA as opaque referenced bytes without old parsing. Absent or ambiguous root/reference, missing/null anchor on a Run without strict current-v3 proof, corrupt carrier, disputed model source or mismatched original yields typed `HISTORICAL_INSPECTION_UNAVAILABLE` with the existing HTTP envelope and no fallback. A nonexistent Run retains normal 404. UI distinguishes the strict v3 productive object from the read-only PROVED/UNKNOWN history; a historical branch is never a productive model or continuation grant. Existing raw evidence GET retains its persisted-RunEvent-reference requirement; the fixed carrier is exposed only through model-selection inspection.

**Version transition and loss prevention.** Config v4 model/referenceRoots and v1/v2 global saved workflow/model edits are *historical inputs*, never implicitly productive under v5/v3. The supported installer/update retains exact original file bytes and SHA in protected rollback evidence, converts repository identities to v5 without assigning an old model/reference grant to any Project, and permits a configuration-capable daemon to expose the missing exact Project settings. An operator must select each registered READY Project, review the historic values and explicitly adopt only chosen Project models, references, workflows, prompts and skill content through the existing serialized expected-SHA Save. No automatic cloning, inferred owner, silent per-Project migration, data loss or old Run mutation. Prior binaries cannot activate against incompatible new config bytes; rollback requires separately authorized restoration of original files **before** activation.

**Transport/readiness/negative proof.** Existing authenticated agent-instructions GET/PUT, model catalog observation and OrderConfig GET/expected-SHA mutation remain canonical. Retire the productive installation-global PUT /api/settings/model route; do not add a per-Project storage service or a model-only writer. Project references are an OrderConfig concern; Project workflow/model settings remain one instruction-Settings concern. Consume §35.3's canonical shared/Project summaries and exact affected-operation admission, including observation failures, while preserving independent READY Project work. UI, daemon Settings, WorkItem STAGE/task admission, automatic drive, CLI, runtime replacement, legacy proof, provider preflight and evidence must use the same typed Project scope. Acceptance must show two distinct concurrently registered Projects with different models, prompts, skills and external reference grants; changing either must not alter the other's effective behavior, and a missing/disconnected/ATTENTION/legacy Project must never be substituted.

## 36. Productive OpenCode workspace and instruction-boundary contracts

This section is the P6 realization of `GW-DOC-OPENCODE-INTEGRATION-V1`. It extends the existing Run/RunEvent/task/provider contracts without introducing a second workspace or failure domain model.

### 36.1 Productive invocation failure event

Current productive admission concern: `GW-SPEC-ORDER-PRODUCTIVE-ADMISSION` (§36.1–36.3, §36.5, §36.7 and §37.3).
`PRODUCTIVE_INVOCATION_FAILED` is coordinator-owned and is emitted only when Order's own deterministic productive-invocation admission fails before the failing action can correctly be attributed to an admitted provider turn. It requires an admitted Run; failure preparing a successor before Run creation follows §§10/17/21.

Its classification is limited to existing terminal classifications `PRECONDITION_FAILED` and `ENVIRONMENT_BLOCKED`.

- repository snapshot/materialization failure, unresolved/stale provider-visible `AGENTS.md`, instruction symlink/escape, or another project admission invariant -> `PRECONDITION_FAILED`;
- missing/broken required local runtime/provider readiness that is not an admitted provider turn failure -> `ENVIRONMENT_BLOCKED` where the owning readiness/integration contract assigns that class.

The event detail is a non-empty human-actionable explanation. Evidence is the ordinary immutable `EvidenceRef[]` and defaults to empty when no additional evidence artifact is required.

`PROVIDER_FAILED` remains coordinator-owned but is reserved for an OpenCode process/session/productive-turn failure after Order has completed its local workspace/instruction admission for that action. A local pre-admission exception must not be persisted as `PROVIDER_FAILED` merely because the admitting shell function lives in `opencode.ts`.

### 36.2 STAGE provider-workspace material identity

No new persisted Run field is required.

For one live STAGE provider session the daemon carries one transient `Sha256` material identity derived through the existing canonical serializer/hash owner from:

~~~text
{
  baselineCommit: Run.baselineCommit,
  currentProjectDeltaSha256: <exact admitted working-tree projection hash>,
  contextHash: Run.contextHash
}
~~~

The identity belongs to the live `ActiveProvider` runtime binding only. It is not durable workflow authority. A daemon restart already terminalizes the lost live Run as `COORDINATOR_INTERRUPTED`, so no persisted provider-workspace record is introduced merely to reconstruct a lost provider process.

Before a resumed productive STAGE turn, Order recomputes/revalidates the current project delta and context. A mismatch prevents reuse of the existing session/workspace and follows the current stale/precondition reaction. Excluded ignored ambient bytes are absent from the admitted project delta and cannot invalidate this identity.

### 36.3 Instruction closure

For every productive provider workspace:

1. enumerate regular `AGENTS.md` paths inside the admitted workspace without following symlinks;
2. require every path to equal a resolved P1 repository path in the Run context/approval closure;
3. require provider-workspace bytes to hash exactly to the resolved ArtifactRef bytes;
4. reject a resolved repository instruction that should exist in the workspace but is missing or byte-different;
5. reject symlink/non-regular `AGENTS.md`;
6. reject any task `changeSurface` path whose final segment is `AGENTS.md`, regardless of current path existence.

This closure uses existing `RepositoryPath`, `ArtifactRef`, `Sha256` and authority-resolution owners. There is no `ProviderInstruction` DTO/domain type.

### 36.4 Candidate instruction immutability

V2/scope-governance candidate validation must reject any candidate whose changed-path set adds, removes or modifies an `AGENTS.md` path. The signed task grammar already prevents such a path from being authorized; candidate validation is the independent enforcement sensor, not a second permission source.

### 36.5 Productive admission ordering

For every STAGE/BUILDER/REVIEWER/REMEDIATOR session, Order completes the following admission sequence before the first productive prompt:

1. productive readiness for the role;
2. exact provider workspace materialization/proof;
3. workspace escape/symlink checks required by P4;
4. instruction closure;
5. deterministic Run configuration and base role-policy derivation from Order-owned inputs;
6. pinned provider process readiness;
7. trusted-integration preflight against that exact live process, including selected account identity plus exact visible skill ids and MCP server names;
8. derivation of the exact effective permission profile from the base role policy plus the admitted live trusted-integration set;
9. session creation;
10. exact model/permission read-back binding.

The distinction between step 5 and step 8 is normative: permissions that depend on provider-visible skills/MCPs cannot be finalized before the exact provider process has started and exposed those identities. Steps 1-5 are local Order admission and are not provider failures. Failures from step 6 onward are classified by the existing integration/failure contract according to the actual failing boundary; provider startup/readiness/session failures remain provider-origin where applicable, while a deterministic Order-side rejection of the returned integration set remains a local admission failure. Productive turn failures after step 10 remain ordinary provider failures.

### 36.6 External integration certification extension

The §29 productive OpenCode boundary additionally preserves `GW-TR-079-OPENCODE-INSTRUCTION-BOUNDARY-CERTIFICATION` through these obligations:

- ignored dependency `AGENTS.md` is absent from the provider workspace and cannot be reached by a guessed direct read;
- non-ignored/tracked nested project `AGENTS.md` is admitted only when resolved P1 bytes match;
- instruction symlinks/escapes fail closed;
- STAGE R1/R2/DESIGN/PLAN/R3 plus BUILDER/REVIEWER/REMEDIATOR all pass through one shared productive admission owner;
- external STAGE reference-root `AGENTS.md` remains non-authoritative and does not enter project instruction closure;
- existing and not-yet-existing `AGENTS.md` changeSurface paths are rejected;
- local admission failures persist `PRODUCTIVE_INVOCATION_FAILED`, not `PROVIDER_FAILED`;
- real admitted process/session/turn failure still persists `PROVIDER_FAILED` and retains the existing bounded operational recovery law;
- both §25 follow-up kinds remain deny-all;
- account-control operations remain isolated from project instruction scanning.


### 36.7 Effective model-context and trusted-integration closure

The productive admission contract realizes `GW-FR-105-PRODUCTIVE-MODEL-CONTEXT-AUTHORITY-CLOSURE` / `GW-TR-080-EFFECTIVE-INSTRUCTION-PREFLIGHT`.

Before the first productive inference Order proves, for the exact live provider process/session:

- repository/read-triggered `AGENTS.md` satisfies §36.3 with exact canonical path/bytes;
- Order role/canonical context comes only from the existing resolved context/prompt owners;
- ordinary host/global/project OpenCode configuration and compatibility discovery cannot contribute ambient instructions/skills;
- the generated Run-specific `OPENCODE_CONFIG_CONTENT` contains only Order-owned configuration explicitly admitted for the Run;
- configured reference roots are explicit non-authoritative context;
- any Order-configured skill or MCP is explicitly admitted and permissioned for the role;
- the active saved OpenCode Console account, when required, is the explicitly selected trusted integration identity for the Run. Its provider-native Library instructions/skills and allowed remote MCP/provider configuration are accepted as trusted integration context and are not promoted into Order canonical authority;
- account mutation/switching remains impossible while the Run is active;
- arbitrary API-managed session instruction entries are absent unless a future governed contract explicitly introduces them.

Trusted integration semantics may influence model execution, but they do not enlarge `ExecutionTask.changeSurface`, mutate `AGENTS.md`, override canonical P1-P7 authority, bypass permissions, adopt artifacts or satisfy validation/signoff.

The productive admission boundary proves and binds the selected integration/account identity plus exact Order-owned repository/context/config identities for the lifetime of the live provider binding. Order does not fabricate hashes for provider-native semantic bytes that OpenCode does not expose through its public API.

#### Productive admission implementation realization

These identities are transient admission/freshness state, not a separate durable evidence contract. Existing Run/provider diagnostics remain the durable execution evidence already owned elsewhere; this section does not require adding account/config identity fields to ProviderDiagnosticRecord or another persisted model.

No separate provider-instruction or Project registry model is introduced by the productive instruction-context projection. The existing versioned Project workflow settings and retained method binding are owned by §35.12; this section does not authorize an alternative persisted instruction store.


## 37. Authority-driven 0.6.0 contract closure

This section amends existing canonical contracts only where the fresh 0.6.0 DESIGN requires a stronger exact boundary.

### 37.1 Resolved authority input

Current authority decision concern: `GW-SPEC-ORDER-AUTHORITY-DECISIONS` (§37.1–37.2).
The ProjectManifest grammar in §14 is unchanged.

Before a productive stage consumes authority, Order derives one transient resolved authority projection from the validated manifest plus deterministic repository-pattern expansion:

- `authority.p1` through `authority.p6` remain the complete selected source sets;
- `precedence.<layer>` supplies precedence only between explicitly listed literal paths, highest first;
- authority-array/filesystem ordering is never precedence;
- P1 defaults are inherited unless one valid override names the stable default rule;
- compatible extensions remain additive;
- resolved fitness gates are the union required by §14.

The projection is a functional result, not a canonical persisted/transport type. The manifest plus referenced authority bytes remain the authority/evidence inputs.

### 37.2 Permanent authority proposals and requirement registration

Existing `ARTIFACT_PROPOSAL_CREATED` is the only proposal carrier.

For a non-lifecycle proposal:
- `role` MUST be `GOVERNANCE`;
- in R2, `authorityLayer` MUST be P2 or P3;
- in DESIGN, `authorityLayer` MUST be P4, P5 or P6;
- `targetPath` MUST be an existing current path selected by the validated ProjectManifest for that exact layer;
- `baseSha256` MUST equal current target bytes;
- the target MUST be re-resolved immediately before adoption;
- no new permanent authority file/owner may be created through this 0.6.0 path.

Lifecycle proposals retain their role, layer and path constraints. Ordinary publication follows §11. Only §11.2 accepts the nested correction set. Historical patch interpretation belongs to standalone conversion under `GW-DOC-TECHNICAL-ARCHITECTURE` §7.

**Requirement registration.** Only R2 and R3 lifecycle proposals may request missing `[refs]` bindings in the selected project manifest. The sole provider field for this is `registrationRequest`, a nonempty array when present. R2 supplies §10 additions unchanged. In the §25 R3 header each entry contains exactly `key` and `source`. Order resolves the path against the captured selected P3 material and supplies `sourceSha256` from that material. When the same selected source is the R2 document replaced in the proposal, use the digest of its exact proposed UTF-8 bytes instead. Reject missing or conflicting source identities. Reconstruct the complete §10 additions before eligibility checks. Apply §11.2 to those triples on automatic replacement, including refusal if a previously requested source digest changes.

Each key must identify one unambiguous declaration in a selected project P3 source, declared in the publishing R2 or explicitly referenced by the consuming ledger. For a WorkItem ledger require the exact leading identifier in one requirement cell. Reject inferred keys, ambiguous or unselected sources, collisions, removal and remapping. Ignore identical bindings. Recheck existing bindings when a source changes and use the proposed source bytes for simultaneous edits.

The daemon uses the shell manifest reader and writer to compute the §10 registration from exact source and manifest bytes. Insert only the missing bindings, preserve other settings, comments and mode, and validate the result. Omit registration when nothing changes. The stored revision binds the additions, source digests and both manifest images for preview and §11 publication. This permission does not extend to operation definitions, other configuration, governance file edits, signed material or builder writes.

### 37.3 Durable-decision human input

HumanInputCategory is unchanged.

`INFORMATION` and `EVIDENCE` are conversational-input categories.

`STAGE_CHOICE`, `AUTHORITY_DECISION` and `AUTHORITY_CONFLICT` are durable-decision categories. `HUMAN_INPUT_RECEIVED` records decision input only. It is never itself a P2-P7 authority artifact.

For an authoring stage Run, select exact committed input from its current/linked human epoch plus answered durable-decision obligations under GW-DOC-LIFECYCLE-CONTEXT. Where selected input accompanies completion, require the nonblank AGENT_MESSAGE_FINAL rationale and exact request/input/material/turn bindings in the existing evidence. Presence or chronology does not prove semantic coverage. Uncovered intent prompts clarification or an explicit proposed/human edit; unchanged already-covered intent requires no new write. This is advisory stage evidence under §§10–12, never a human progression prerequisite or authority artifact. Current human phase acceptance is the separate WorkItemDecision receipt in §11.1. Preserve historical event/selection semantics and exact captured evidence without retrospective reinterpretation or a second input ledger.

### 37.4 Signed task non-vacuity

Use the same version 1 `order-tasks` block and parser for ordinary PLAN document validation, §11.2 and executable admission. Require exactly one well-formed block and validate document structure, authority, coverage and dependencies in every case.

**Document validation.** When review or correction of the current package is the entire requested output, `tasks: []` records that no work is delegated. The array cannot establish intent. Under `GW-DOC-LIFECYCLE-CONTEXT`, missing tasks for requested delivery remain a coverage finding. Require every applicable R2 REFERENCE and DELTA key in the DESIGN authority header and, for an empty block, in the PLAN authority header. For any nonempty block require those keys in the union of relevant tasks' `authorityRefs` and `acceptanceRefs`. Header declarations cannot replace task bindings. Apply all per-task checks below and §§38.1 and 40 to every declared task, including in mixed packages.

**Executable admission.** Reject an empty block at every delivery admission boundary, including `READY_FOR_SIGNOFF` package validation and final sign-off. The existing single `SignedTaskBlock` remains the only executable task representation.

For every current Change/Defect PLAN package under §31 that proceeds to sign-off:

- `tasks` has at least one task;
- every task `id` and `objective` is trimmed and non-empty;
- every task has at least one `scope` entry;
- every task has at least one `acceptanceRef`;
- every task has at least one `changeSurface` entry;
- every task has at least one `gateId`;
- every task has at least one `authorityRef`;
- every task has at least one `concernId`;
- `dependsOn` and `exclusions` may remain empty;
- all existing uniqueness, DAG, ref, concern, path, gate and authority validation remains mandatory.

Investigation/Audit no-code terminal outcomes do not manufacture a signed task block because they do not enter PLAN/sign-off execution.

### 37.5 Approval identity

`Approval.approvedBy` remains a string field but canonical parsing normalizes it with trim and requires at least one non-whitespace character. NUL remains invalid under the existing string safety boundary.

The browser may provide earlier feedback, but every daemon/persistence ingress uses the canonical schema and cannot persist whitespace-only approval identity.

### 37.6 Builder checkpoint request

`RunEventPayload` gains:

```ts
{
  tag: "GATE_CHECKPOINT_REQUESTED";
  gateId: GateId;
}
```

Provider admission permits this event only for `BUILDER`. It is forbidden for STAGE, REVIEWER and REMEDIATOR.

The request carries no result/evidence and does not satisfy validation. Only the coordinator may emit the existing `GATE_PASSED` / `GATE_FAILED` events after executing the exact resolved gate.

The BUILDER turn contract permits at most one checkpoint request as the terminal action of that provider turn. The requested `gateId` must belong to the signed task's resolved gate set. The coordinator reacts, records the result and starts the next turn in the same live Run/session. Any other terminal completion/candidate handling waits until a subsequent turn that does not request a checkpoint.

This is an execution-baseline capability, not something a task may bootstrap for itself. Before sign-off, prove the exact baseline/runtime already admits GATE_CHECKPOINT_REQUESTED, executes the required coordinator gate and continues the same Run/session. That task's candidate bytes cannot establish its own running coordinator capability. Missing capability makes the package structurally unready/SPEC_INVALID; expose the prerequisite for human authoring resolution, without machine phase selection. Provider shell/execute permission is never a workaround.

### 37.7 Forecast variance admission

`changeSurface` remains the immutable expected-path forecast defined in §7. It is not duplicated by another allowed-path model.

V2 changed-path admission must deterministically reject:

- a path outside signed `scope`;
- a path admitted by `exclusions`;
- any `AGENTS.md` repository-instruction path;
- project-origin signed material authority, project-manifest/governance material, or immutable verification material that the task is not permitted to mutate. Independent Order-source material never establishes a project path merely because its repository-relative spelling matches.

If a changed production path passes those checks but is absent from `changeSurface`, forecast absence alone is not `SCOPE_BREACH`. The path remains candidate evidence and proceeds through ordinary V3-V6. V4/V5/V6 must then positively prove that it is the minimum same-layer physical decomposition needed solely to preserve an already-resolved responsibility/effect boundary and that canonical semantic ownership, public contracts, state meaning, effect boundaries, dependency direction/external dependencies, validation contract and authorized behavior are unchanged.

If those propositions change or cannot be proved, the candidate follows the existing `SCOPE_BREACH`, `GOVERNANCE_BREACH`, `BLOCKED_SPEC_OR_DESIGN` or `CHANGE_BLOAT` path as applicable. The worker cannot use forecast variance to add unrelated behavior, cleanup, dependency, authority, compatibility/fallback or verification scope.

No task mutation, dynamic scope expansion, second allowed-path list, variance DTO or persisted variance state is introduced. Existing candidate changed-path evidence plus V4-V6 evidence are the proof.

The coordinator re-applies this section's exact canonical `scope`/`exclusions`/protected-path validator to the current workspace diff before executing any requested in-task checkpoint; an invalid diff yields the existing V2 `SCOPE_BREACH` path and no checkpoint effect occurs. Final candidate V2 validation remains mandatory.

Provider-specific permission realization: The productive OpenCode permission profile is not a second scope owner. For BUILDER/REMEDIATOR, the shell projects each signed scope pattern into the minimum transient OpenCode wildcard envelope guaranteed to contain that canonical Bun.Glob scope, then appends last-match edit denies for Git metadata, all `AGENTS.md` paths, project-origin signed authority/project-manifest/verification material and workspace symlinks. Because the pinned OpenCode wildcard language cannot represent every Bun.Glob pattern exactly, this envelope may be a strict superset.

The independent reviewer supplies V6 semantic evidence without owning the validation classification. A current productive `REVIEW_PASSED` carries `minimumChange = MINIMUM_SUFFICIENT | CHANGE_BLOAT` and a null/non-null summary accordingly. After V4 and V5 pass, the coordinator emits V6 PASS only for `MINIMUM_SUFFICIENT`; `CHANGE_BLOAT` becomes coordinator-owned `VALIDATION_FAILED / V6 / CHANGE_BLOAT` and follows the existing single targeted reduction policy.

### 37.8 Execution-control baseline dependency

The §37.6 checkpoint protocol and §37.7 forecast-variance validator are coordinator/runtime capabilities. A dependent task may rely on them only when the exact Approval baseline/runtime already implements them.

Because same-Approval task dependencies do not transport candidate bytes and every Run starts from `Approval.baselineCommit`, a task cannot implement or modify the execution-control capability that determines whether that same task may continue. When the current baseline lacks a required capability, that correction is separately governed and integrated first; the dependent WorkItem is then freshly reconstructed/revalidated against the new exact baseline before sign-off.



## 38. Candidate acceptance canonical contracts

Authority: GW-DOC-WORK-LIFECYCLE §§2.2–2.4, GW-DOC-WORKBENCH-UX §14.8A, GW-DOC-VALIDATION-STANDARD §11.1 and GW-DOC-EXECUTION-CONTROL-PLANE. This section owns the carrier and command grammar; historical v3 records remain immutable. For tasks signed with the extended grammar, executable criterion proof, flat `criterionProofCitations` and evidence-only no-op completion are owned by §40.3/§40.4 and consumed here; historical tasks keep their original §38 gate/reviewer proof requirements.

### 38.1 Exact membership and stage invariants

Current candidate acceptance concern: `GW-SPEC-ORDER-CANDIDATE-ACCEPTANCE` (§38.1–38.3).
Retain WorkStage AWAITING_ACCEPTANCE (QA / Verification), WorkStatus and WorkOutcome. Exact all-success Approval tasks use all-no-op proof → COMPLETE/ALREADY_SATISFIED; otherwise → QA/ACTIVE/null with OPENED or REVIEW_COMPLETED. CANDIDATE_DONE is task technical success; only exact coordinator VERIFIED completes current candidate work. Genuine proof holds use VERIFICATION_HELD and QA/BLOCKED; exact resolved holds consume VERIFICATION_RESUMED and restore ACTIVE. Historical ACCEPT retains attribution/terminal meaning. Current Approval owns EXECUTION/QA, including paused delivery; COMPLETE retains provenance only. Prove source/authority before effects; drift uses §21's signed pause and §11.1's explicit human handback. Reads never mutate.

For each signed task select its unique latest admitted successful terminal Run: CANDIDATE_RECORDED (with exact same reviewer V0-V7 evidence and replayed patch) or admitted TASK_ALREADY_SATISFIED (zero diff, exact completed BUILDER). Derive an ordered array of (ExecutionTaskId, RunEventId) sorted by task id, covering exactly all signed tasks under ApprovalId. Canonical candidate-set hash is the existing Sha256 value over canonicalJson([ApprovalId, ordered array of [ExecutionTaskId, RunEventId]]). Core owns pure ordered membership and canonical string construction using the existing canonicalJson function, plus exact hash comparison; the daemon composes those pure values with the existing shell sha256Text adapter (§3) and passes verified typed hashes into the pure fold/admission decisions. The same boundary verifies every historical replacement hash before selection/command admission. The browser uses only admitted OPENED/REVIEW_COMPLETED hashes and never computes a candidate hash; no new hash function or shell import in core; no path/role/hash alias, browser-created identity, partial membership or candidate aggregate persistence. Recompute on each mutation. No-op entries are evidence only; no fabricated candidate or acceptance action for all-no-op. Multiple independent task patches remain separate; any cross-task integrated behavior must be authorized as a cumulative task; never merge them implicitly.


**Historical round reconstruction.** The initial OPENED round is reconstructed from the one admitted original (non-QA-linked) successful terminal event per signed task under this Approval; all tasks were successful at entry, and a terminal task cannot receive another ordinary Builder attempt without a new Approval. Reject absent/duplicate/contradictory original membership rather than choosing by timestamp. Sort the exact initial tuples and verify OPENED.candidateHash. Fold subsequent REVIEW_COMPLETED events in CandidateReviewEvent.sequence order: resolve submissionId to its exact admitted historical SUBMIT and REPORT set or coordinator QA_REVIEW_REQUESTED, its one owning task/member, and candidateEventId to the admitted successful reviewer for that exact lineage. Replace only that task's member in the prior round, recompute and verify candidateHash. Other members are unchanged. Validate each round's hash, member ownership and lineage; missing proof is unavailable, not latest-candidate substitution. No timestamp correlation, combinatorial search, extra persisted membership or browser-derived hash. VERIFIED or retained ACCEPT must equal the final reconstructed membership; VERIFIED also binds its exact final OPENED/REVIEW_COMPLETED round event. Historical inspection derives exact member/round facts from existing immutable carriers.

**Signed criterion and evidence inspection.** acceptanceRefs owns criterion identities. Resolve each through the selected Approval's exact signed manifest/project member, else exact bound orderSource.ref; never use current catalog/tree, prose search or inferred aliases for historical membership. The exact key is the display label when structured text is absent; inspect its existing signed document for content. Reuse §18's same canonical filtered ArtifactRef/content and RunEvent/EvidenceRef readers; no criterion DTO, registry or competing resolver. Final sign-off mechanically validates exact references, non-vacuous executable task/gate/concern structure, protected scope and complete current source/material bytes. Human readiness acceptance needs no model conformance or semantic adequacy verdict. The human-reviewed plan must define observable verification and resolve human-only authority before autonomous delivery; dependencies do not compose task candidates. At automatic QA settlement independently prove actual current gate/reviewer evidence discharges the signed obligations, rather than inferring coverage from green labels or whole-member status. Missing/ambiguous signed resolution or corrupt required proof is unavailable, never a criterion PASS; historical read failure remains observational.

### 38.2 Review event contract

One canonical append-only CandidateReviewEvent domain stream per Approval (not a DTO or second execution state machine). CandidateReviewEventId uses the exact `review_<uuid>` scalar in §3, parsed by the canonical schema, and is distinct from RunEventId. The existing shell identity owner adds `newCandidateReviewEventId()` using its existing private UUID generator with prefix `review`; the daemon alone requests identity/time for event admission and supplies them to the pure transition/persistence boundaries; no browser/provider or alternate generator; strict outer fields are id, approvalId, sequence, occurredAt, actor and event (the discriminated payload below). Schema-first strict discriminated union in core. Event id is finding id for historical REPORT and submission id for historical SUBMIT or current QA_REVIEW_REQUESTED; no duplicate status columns or copied candidate/task fields beyond exact references. Variants:
- OPENED { candidateHash } coordinator-only, atomic at initial entry to Acceptance; subsequent return records exact candidate hash via REVIEW_COMPLETED.
- REPORT { candidateHash, taskId, candidateEventId, acceptanceRefs: AuthorityRef[], expected, observed, reproduction, impact, evidence: RunEventId[] } human. All text nonblank; criterion refs are subset of selected signed task refs (may be empty for an unclassified observation), evidence IDs must belong to exact same WorkItem's admitted candidate lineage and resolve through existing evidence authorization. Candidate-producing and no-op members in a mixed set are reportable; no arbitrary filesystem or external URL trust. Optional screenshots/manual test output can be described in the reproduction/report text; native file upload is not required by this delta.
- SUBMIT { candidateHash, findingIds: nonempty unique ids } human; exact open or retest-failed reports on one current candidate-producing task/member (original REPORT remains immutable across successor candidates); one outstanding submission per Approval, all selected reports same current task. Other reports remain open; user may submit another after this round. Durable queued submission blocks settlement. This is a retained historical request, not a current human command.
- RETEST_FAILED { findingId, candidateHash, observed, rationale, evidence: RunEventId[] } human; exact current reviewed successor, nonblank observed/rationale, same admitted lineage; remains unresolved and resubmittable.
- REANALYSIS_REQUESTED is human-only, retaining strict reason shapes { reason: NO_OP_CHALLENGE, candidateHash: Sha256, findingIds: nonempty unique ids, owner: PLAN, rationale } or { reason: CANDIDATE_PROOF_UNAVAILABLE, candidateHash: null, findingIds: [], owner: PLAN, rationale }. The first binds the complete unresolved no-op finding set; the second binds exact Approval/sequence, repeated actual missing/corrupt proof and no active correction. Both preserve history and pause QA; the retained owner:PLAN concern field is not a phase command. Any authoring handback is the separate §11.1 human Return. No fabricated repair. This human path is for genuine unresolved findings or actually missing/corrupt proof, not for an operational interruption or an evidence-only no-op member under §40.4, which continue automatically.
- QA_REVIEW_REQUESTED { roundEventId: CandidateReviewEventId, candidateHash: Sha256, taskId: ExecutionTaskId, candidateEventId: RunEventId, acceptanceRefs: readonly AuthorityRef[], evidence: readonly RunEventId[], rationale: string, findingIds?: readonly CandidateReviewEventId[] } coordinator-only. Current initiation requires the exact current unheld candidate-producing member, no outstanding correction, and at least one retained REPORT without an independently proved current resolution. Bind every retained REPORT on that task (unique IDs in stream order), because replacement invalidates earlier assessments; each must have nonempty signed criterion refs and nonempty supporting evidence in the current member lineage. The request binds their exact criterion union and the current member event plus the union of original and latest preceding RETEST_FAILED evidence, retaining original identities and chronology. This is a request to independently verify an outstanding obligation, not a finding of failure; only actual independent V4 failure admits repair. Requests already retained without findingIds preserve their original self-owned assessment identity and drain under their admitted law; do not emit that shape for new requests. No synthetic REPORT, SUBMIT, failure or Run. A no-op or material scope/authority defect returns upstream; unsupported retained proof holds or requires reanalysis.
- REVIEW_STARTED { submissionId, runId } coordinator-only, atomically with the direct QA reviewer Run admission; direct QA reviewer operational replacements link their new runId to the same submission. Remediator and successor reviewer Runs inherit the submission through their exact candidate/failure Run trigger lineage, including operational replacements; no redundant start event, duplicate charge or second submission.
- REVIEW_COMPLETED { submissionId, candidateHash, candidateEventId } coordinator-only after successful new V0-V7 proof and return to Acceptance; reference exact new candidate proof for the requested task. Historical reports retain original retest history; current independent proof is required for any legacy report resolution used by VERIFIED. A failure/blocked/upstream result is derived from linked Run/WorkItem reaction, not an artificial successful completion.
- DISPOSITION { findingId, candidateHash, outcome: RESOLVED | WITHDRAWN, rationale, followupWorkItemId: WorkItemId | null, withdrawalAttestation: null | NOT_A_KNOWN_UNMET_OBLIGATION } human; RESOLVED requires null attestation; WITHDRAWN requires NOT_A_KNOWN_UNMET_OBLIGATION. RESOLVED requires retest against current candidate after successful correction/review, WITHDRAWN before submission requires rationale and explicit human attestation that observation is mistaken and not a known unmet obligation; after submission requires independent evidence that it is not an unmet signed obligation; optional separate same-project WorkItem reference for unrelated follow-up. This does not alter the existing Investigation/Audit-only portable derivedFromWorkItemId grammar. Never defer or waive a known binding defect. Later candidate change invalidates affected prior dispositions: findings for changed task require retest again, unrelated unchanged task decisions remain valid only if their exact candidate IDs are unchanged. On REVIEW_COMPLETED the submitted reports and formerly disposed reports for the replaced member become retest-required; other unsubmitted open/retest-failed reports remain open, never implicitly included in SUBMIT. For a formerly disposed report not submitted in this round, retest relies on the current member's complete fresh V0–V7 proof and any exact prior assessment identified as historical (or none for a pre-submit withdrawal), not an invented current finding assessment. RESOLVED is admissible on an exact retest-required report against that current proof; post-submission WITHDRAWN still requires independent supporting evidence for that finding and never waives a known unmet obligation.
- ACCEPT { candidateHash, candidateMembers: ordered tuple array above } retained historical human event; original attribution/sequence/terminal meaning preserved; no current command emits it.
- VERIFIED { roundEventId: CandidateReviewEventId, candidateHash: Sha256, candidateMembers: ordered tuple array above, resolvedLegacyFindings: readonly { findingId: CandidateReviewEventId; assessmentEventId: RunEventId }[] } coordinator-only. Exact current unheld round, full sorted membership, current signed authority and independently verified criterion proof. The legacy list covers every retained REPORT obligation requiring settlement, including those already discharged by independently proved current assessments; bind each original finding to an admitted assessment in the exact current reviewer lineage, including its hash-verified evidence. No duplicate ids, stale member assessment, fabricated disposition or unresolved finding. An unproved legacy obligation prevents VERIFIED.
- VERIFICATION_HELD { roundEventId: CandidateReviewEventId, candidateHash: Sha256, cause: CANDIDATE_PROOF_UNAVAILABLE | PRECONDITION_FAILED | ENVIRONMENT_BLOCKED, detail: string } coordinator-only. Bind exact current round/hash from retained OPENED/REVIEW_COMPLETED even when required bytes are unavailable; require actual classified unresolved prerequisite, nonblank detail, no current hold or active correction. Commit with QA/BLOCKED; do not change successful tasks or create a Run.
- VERIFICATION_RESUMED { roundEventId: CandidateReviewEventId, candidateHash: Sha256, holdEventId: CandidateReviewEventId } coordinator-only. Consume exactly the current unresolved hold under §38.3 with independently proved restored prerequisite and unchanged authority, atomically QA/ACTIVE. Hold identity and exact expected sequence are mandatory at command admission; no budget reset or second execution.

REPORT, SUBMIT, RETEST_FAILED, DISPOSITION and ACCEPT retain original decoded event shapes and actor/lineage law for history; no new normal-flow human QA mutation. REANALYSIS_REQUESTED retains its exact human recovery semantics for an explicit, actual no-op/proof-loss reanalysis, not routine acceptance. Already admitted legacy corrections drain under original proof/lineage; no synthetic human events. Coordinator-only variants use actor=null. All current controlling events bind exact Approval/current round, latest sequence and per-WorkItem mutation guard, rechecked transactionally after awaited proof. Stale, foreign, duplicate, competing or unproved admission refuses without effects. Reads return canonical event arrays; no DTO, new table, Run or status flag. Do not append to completed Runs except independently governed existing annotations. A terminal ACCEPT, VERIFIED or REANALYSIS_REQUESTED closes that Approval review stream: the pure fold and actual SQLite writer share this classification and refuse every subsequent append (including fresh id/next sequence); no event or lifecycle change on refused/rolled-back mutation.

#### Acceptance event storage realization

Reuse the existing SQLite table with id (CandidateReviewEventId per §3), approvalId FK, sequence integer >=1, occurredAt IsoDateTime, actor human identity normalized by trim, nonblank and no NUL as in §37.5 for human events / null for coordinator events, eventJson canonical validated union; unique (approvalId,sequence).

HTTP status realization for stale, foreign, duplicate, missing/corrupt evidence, unavailable candidate or active/queued correction uses the existing typed 409/404/400 as applicable.

The acceptance-event table retains its historical v3→v4 additive migration in §38.4. Current schema/opening and the complete stopped migration chain are §§15–16, preserving old rows, legacy COMPLETE and rollback custody without dual productive interpretation.


### 38.3 Admission and provider proof

Original REPORT identity and evidence remain immutable, as do retained SUBMIT, RETEST_FAILED and DISPOSITION meanings. Drain admitted correction with its original input and evidence law. Re-evaluate outstanding retained findings against exact current membership and independent proof; affected member replacement invalidates earlier resolution. A legacy finding with no independently proved current resolution requires targeted verification under the current request rule when entitled, with repair only after independent failure, or governed upstream reanalysis with the exact unresolved finding references carried into PLAN/R3 and new approval. No fabricated human decision, waiver, silent dropping or reinterpretation of historical events. A binding no-op defect requires PLAN reanalysis, never patch remediation of a nonexistent candidate. All-no-op terminal work remains terminal.

#### Acceptance observation and admission law

The proof owner reconstructs exact current Approval, successful signed task facts, round/member/hash, signed criteria, exact candidate patch, same-reviewer V0–V7 proof, retained finding resolution and stream sequence. Signed source/material currentness has priority; drift follows §21's pause and §11.1 human handback, never machine authoring selection. Missing/corrupt evidence with current authority is unavailable proof; malformed/foreign/changed identity or incoherent stream is conflict. Preserve operational classification. Rechecked read-only observation returns canonical sequence without mutation or inferred settlement.

The coordinator uses the same proof owner for automatic QA settlement in the existing refill/startup/recovery path, including when no task is runnable. Await proof outside transaction; under the existing owner guard reload exact WorkItem/Approval/task/round/sequence and every DB-decidable condition before any effect. If all current independent obligations are discharged, append VERIFIED and COMPLETE atomically. An outstanding request or hold excludes VERIFIED. If a retained signed finding requires exact targeted verification under §38.2, append one QA_REVIEW_REQUESTED; the existing scheduler admits direct REVIEWER replay of that member only, then bounded correction/retest on an actual classified independent failure under existing §17/21/23 budgets. Ordinary reviewer failures are handled before candidate success; successful current proof supplies no new defect-discovery trigger. If a genuine required proof/prerequisite is unavailable, record VERIFICATION_HELD and QA/BLOCKED atomically; no invented task failure. If identity changes refuse settlement and re-resolve the actual owner; no duplicate proof, Run or automatic retry on refusal. No redundant QA review when existing proof suffices.

QA Resume uses the closed §18 body: exact QA/BLOCKED, Approval, latest round/hash, unresolved hold, expected review sequence and maximum WorkItem Run-event sequence (zero if none). Re-prove restored prerequisite, unchanged current authority and no active/undrained correction, then recheck complete WorkItem/Approval/round/hold/Run facts and both sequences transactionally; the scalar maximum alone does not prove unchanged history. Append VERIFICATION_RESUMED and ACTIVE together, then request one automatic settlement pass. Changed/unresolved holds refuse. Signed defects, stale authority or exhausted recovery use §21 pause and §11.1 human handback rather than Resume or machine phase selection. Preserve exact proof-loss/no-op reanalysis concerns and old obligations. No manual verification override or ordinary human accept.

#### Acceptance transport and presentation realization

GET /api/work-items/:id/approvals/:approvalId/qa-events returns canonical CandidateReviewEvent[] after exact WorkItem/Approval ownership. Without query parameters it is historical inspection, independent of current proof. With exactly one expectedReviewSequence (canonical nonnegative integer), it observes exact current ACTIVE or BLOCKED QA under §38.3; no writes. The browser binds current observation independently from history, uses typed diagnostics and never calculates member hash or infers completion. Exact QA Resume uses the existing /api/work-items/:workItemId/resume strict QA branch under §18, returning WorkItem. Former report/submit/retest-failed/disposition/accept mutation routes have no current productive admission; stale clients refuse without writes. Retain read-only exact historical events and evidence. Explicit isolated inspection uses the existing POST /api/work-items/:id/approvals/:approvalId/qa/prepare-test-copy with the strict QaPrepareTestCopyCommandSchema body { expectedCandidateHash, expectedReviewSequence, taskId, candidateEventId } and returns the existing AbsoluteDirectoryPath (HTTP 200). Admit only current ACTIVE/AWAITING_ACCEPTANCE, exact successful §38.3 proof and matching current OPENED/REVIEW_COMPLETED round/hash/sequence, exact signed CANDIDATE_DONE task and its current CANDIDATE_RECORDED member; no held, terminal, historical, no-op, queued or in-progress correction, foreign/stale identity or competing effect. Under the WorkItem guard load that member's exact hash-verified CANDIDATE_STATE_RECORDED capture and signed baseline; replay into a fresh isolated checkout and verify patch hash and changed paths. Recheck current proof and identity before returning the copy; discard a failed or superseded copy. Never modify source, retained candidate/reviewer workspaces, signed evidence, lifecycle, events or task state; no provider call, settlement request, approval or user-run PASS. The copy is disposable inspection material, not delivery or a prerequisite for automatic verification. Existing exact reanalysis/reconcile-authority/source recovery routes bind current Approval/sequence and actual diagnostic under §38.3; no implicit authority edit. Reanalysis is a genuine recovery decision only, not routine workflow. No new response projection, state carrier or endpoint for settlement.

#### Acceptance reanalysis and source invalidation law

Both reanalysis branches retain their exact reason discriminant and Approval/review-sequence proof; proof-unavailable requires expectedCandidateHash=null and rechecked actual unavailable evidence. REANALYSIS_REQUESTED records the human recovery concern and pauses QA without selecting PLAN or requesting AI. For stale source, exact targeted reconciliation re-proves ACTIVE or BLOCKED/QA, current Approval/sequence, drained correction and canonical source/duplicate/identity facts under the WorkItem guard. A valid changed source applies only that WorkItem's admitted projection; missing/invalid/unresolved source never adopts invalid bytes, path, classification or hash. SOURCE_AUTHORITY_CHANGED preserves QA/BLOCKED, blocks unfinished tasks and retains successful task/Run/QA history. Recheck exact identity/classification before commit; unchanged/restored source, stale/foreign sequence, operational inability and competing effects refuse. Bulk {} reconciliation still refuses changed QA plans; startup/configuration leaves those projections untouched and observation exposes drift. No direct signed-source editor or implicit authoring phase. The human independently selects handback under §11.1 after §21 drainage, preserving original concerns and evidence.

`QaFindingAssessment` is the strict canonical nested value (not an event/DTO): `{ findingId: CandidateReviewEventId; verdict: SATISFIED | NOT_REPRODUCED | FAIL_REPAIRABLE | UPSTREAM; rationale: string; evidence: readonly EvidenceRef[] }`. QA-linked REVIEW_PASSED/REVIEW_FAILED carries a nonempty `qaAssessments` array; ordinary reviewer events omit it. For a current QA_REVIEW_REQUESTED the exact retained REPORT identities in findingIds are the assessment identities; for a retained request without findingIds its original request id remains the assessment identity. A request does not assert independent failure. The evidence uses the existing provider-admitted EvidenceRef carrier, not future coordinator-created RunEvent IDs; verify exact evidence scope before persisting the review event. The existing approvalContext owner in daemon/authority resolves the ordinary signed execution context plus the exact canonical QA_REVIEW_REQUESTED and its admitted evidence or the retained immutable SUBMIT; for either submission with findingIds resolve exact REPORT events in findingIds order (including their signed criterion refs and original member identity). For each submitted finding, also resolve its latest admitted RETEST_FAILED event strictly preceding that submission, if present, from the same Approval's immutable sequence; retain its observed behavior, rationale, evidence references and exact candidateHash/round alongside the original REPORT. Include no later event, foreign finding or unrelated report. A failed retest against an earlier member is identified as historical, not evidence against a different candidate; the current replay target is still the exact submitted member. Use the existing admitted evidence readers for referenced evidence; missing evidence is never represented as verified. The immutable ordered input is the exact request or SUBMIT followed by each bound REPORT and its optional preceding RETEST_FAILED; a retained request without findingIds contains only its original request. Use the existing canonical events and admitted referenced evidence, not a parallel persisted projection. For QA-linked Runs the existing contextHash projection includes the exact role, triggerEventId, immutable task fields (all canonical ExecutionTask fields except the mutable state), ordinary resolved authority/material/source inputs and these exact canonical submission/report/retest values. Render those same immutable task and submission/report/retest values plus existing role/trigger evidence in the provider prompt. Task state changes at admission or recovery cannot change this hash. The exact trigger exists before each Run is created; do not include its own Run ID or future REVIEW_STARTED ID. Ordinary Runs retain their existing context behavior and omit QA input. This is a local canonical JSON/hash input in the existing owner, not a new exported task representation or stored field. The initial scheduler obtains the input from the exact admitted queued request before computing contextHash and creating the fresh REVIEWER Run; the REVIEW_STARTED event and Run/task/lifecycle transition then commit atomically. After admission reconstruct from exact REVIEW_STARTED/direct trigger or successor candidate/failure lineage and verify the same canonical hash before provider invocation, never derive from future event IDs or current/latest unbound findings. Operational replacement uses the same immutable input, role and trigger; remediator/successor reviewer use their own role and trigger with the same submission/report/retest input. No second context store, hash owner or ambient chat. A failed finding requires a corresponding FAIL_REPAIRABLE or UPSTREAM assessment consistent with the existing failure class; mixed upstream/repairable findings route upstream, not a partial repair. Ordinary V4 may independently fail an obligation outside the submitted reports even when all submitted assessments are SATISFIED or NOT_REPRODUCED: in that case retain the ordinary REVIEW_FAILED classification, exact summary/evidence and complete assessment array; never invent a failing finding or convert ordinary V4 failure to PASS. A missing/invalid assessment is invalid provider output under existing bounded recovery, not a semantic failure or success. The coordinator continues to own V0–V7 and their existing failure reactions independently of finding assessments. Exact submitted IDs once each, same task and admitted lineage; PASS only SATISFIED/NOT_REPRODUCED plus ordinary V4 proof. Failure verdicts agree with existing failure classification/return owner. Coordinator atomically records REVIEW_STARTED with task RUNNING and EXECUTION; final successful reviewer records candidate and REVIEW_COMPLETED with return to Acceptance; blocked/upstream outcomes retain linked history. VERIFIED and terminal WorkItem update commit together under §38.3; historical ACCEPT retains original atomic meaning. Human disposition never provider-authored.

### 38.4 SQLite v4 acceptance-event foundation

```sql
CREATE TABLE candidateReviewEvents (
  id TEXT PRIMARY KEY,
  approvalId TEXT NOT NULL REFERENCES approvals(id),
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  occurredAt TEXT NOT NULL,
  actor TEXT CHECK (actor IS NULL OR length(trim(actor)) > 0),
  eventJson TEXT NOT NULL CHECK (json_valid(eventJson)),
  UNIQUE (approvalId, sequence)
) STRICT;
```

Historical v4 schema is v3 plus this table. Stopped-only additive migration verifies old rows before advancing each marker; legacy COMPLETE retains original provenance. The supported chain continues through §39/§35.12 to current v7 under §15, which owns fresh/current opening and archive/candidate rollback. No fabricated historical events or dual productive schema; config shape is independent.


## 39. Order-source material custody and additive SQLite v5

The full bytes are retained once per hash before dependent material persistence; observation never creates custody.

The source-aware ArtifactRef law in §§5–6 uses additive artifactRefs.orderSourceJson TEXT, NULL for old project rows and canonical JSON for Order material. Non-null requires valid JSON, GOVERNANCE role, non-null layer/commit; exact identity uses NULL-safe source equality and legacy parsing omits the member. The stopped v4→v5 migration verifies old rows, all new values NULL, foreign keys, integrity and schema before advancing its marker. Supported predecessor routes then consume §35.12's history-anchor migration and §15's current v7 transition under the same archive/candidate and rollback custody, without historical rebind, row rewriting or auto-promotion. Historical/current material reads share the source-aware shell reader; immutable authority/sha256/<hex> blobs remain in backup/restore. Project permissions, changeSurface, proposal targets and V2/V5 protection do not turn Order material into project paths. The distribution catalog remains derived data.

## 40. Signed operations and executable criterion proof

This section owns the grammar and invariants for post-signoff operations and executable acceptance proof. The additive scalar and nested values are:

```ts
type OperationId = string;      // same grammar as GateId
type EffectKey = string;        // same grammar as GateId
type OperationClassification = "READ_ONLY" | "MUTATING";
type CriterionProofTarget = Readonly<{ kind: "GATE" | "OPERATION"; id: string }>;
type CriterionProofBinding = Readonly<{
  acceptanceRef: AuthorityRef;
  targets: readonly CriterionProofTarget[];
}>;
type CriterionProofCitations = readonly RunEventId[]; // flat list of exact proof event ids
```

Gates and operations are distinct: gates are fixed validation-stage obligations with pass/fail semantics (§§9–10, 38); operations are signed, role-requested work commands with observation semantics. Neither registry substitutes for the other and no merged registry is introduced. Sign-off authority owns the trust classification; the coordinator enforces it by admission and workspace isolation, never by inspecting effects.

### 40.1 Manifest operation contract

The project manifest gains an additive optional `[operations.<operationId>]` strict record keyed by a canonical `OperationId`:

- `argv`: non-empty readonly array-form strings — the exact executable and arguments. No `shell`, `command`, `script` or interpolation field and no free-form provider text; typed parameters are allowed only if declared in this grammar with a closed value domain.
- `cwd`: repository-relative path, default `.`, resolved inside the exact Run workspace.
- `timeoutSeconds`: bounded positive integer under the same envelope as `verification.<GateId>.timeoutSeconds`.
- `inheritEnv`: unique environment names only, resolved from the daemon runtime environment at execution. Values are never copied into the manifest, any RunEvent, any prompt or any evidence file; only the authorized names and the fact of resolution are recorded. A name absent at runtime is a typed precondition failure, never a substituted or empty value.
- `outputPaths`: optional unique repository-relative paths whose post-execution regular files are copied into the Run evidence directory, read back and hash-verified; each must be inside the exact workspace or disposable copy and never a symlink or escape.
- `materialRefs`: repository patterns for freshness and evidence binding only; not an effect boundary and not a sandbox constraint.
- `classification`: exactly `READ_ONLY` or `MUTATING`. `READ_ONLY` must not mutate shared/external state or canonical candidate state; it may write only inside a disposable copy. `MUTATING` may change the Run working tree or external state. This is a signed trust classification, not a runtime sandbox: misclassification is a sign-off defect returned upstream, never silently repaired by the coordinator.
- `effectKey` and `observeOperationId` are an optional pair. Absence signs confinement to the disposable copy or Run workspace. Both are forbidden for `READ_ONLY` and required for every shared or external mutation, even if idempotent. All operations touching the same persistent resource must use the same key across Runs. Sign-off must establish this mapping and exclusive Order custody of writes during observation and execution. Reject effects spanning independently controlled boundaries.
- The observer must be a different, signed `READ_ONLY` operation in the same task. It must check the exact desired state independently of lost workspace bytes. Exit 0 proves the effect already holds, 1 proves execution is safe, including from any partial state, and any other outcome or unverified evidence is inconclusive. Reject at sign-off any effect without this reliable distinction, including one that can leave an unsafe partial state. Bind executable acceptance proof of persistent state to the observer. No rollback command.

The key is optional with an empty default. Manifests and signatures predating it remain valid; no second manifest version, migration or rewrite of stored Approval bytes.

### 40.2 Shared effects

Serialize shared requests by key across all Runs. Under coordinator admission exclusion, derive ownership from committed requests and results in the signed manifest context. Acquire with the request. Settle conflicts atomically with refusal and no ownership. Retain ownership until physical drain and result commit. A terminal Run alone cannot release a key. At startup settle outstanding custody before admitting competing effects (§21).

Before every shared invocation, including the first and any successor, run the bound check under that key as part of the request. Attach its verified evidence to the result. This coordinator precondition grants no independent provider action or criterion credit. Skip on 0, invoke once on 1. On inconclusive evidence refuse before mutation. A transient refusal waits for §21 readiness before offering the operation again. A conflict waits for the competing effect to drain. Neither authorizes an automatic mutation. A fresh request must reacquire the key and check again. Never infer external state from a clean checkout, recorded intent or an earlier precheck.

For every admitted request commit exactly one §10 result on its Run, matching the request id and operation id. Derive class and role from request and Run, timing from event timestamps. Use EXECUTED only for a proved completed invocation with integer exit code. NOT_EXECUTED maps conflict to CONFLICT, a satisfied precheck to ALREADY_APPLIED and any other proven pre-invocation refusal to PRECONDITION. Timeout, involuntary abort or missing outcome after drain yields INTERRUPTED with no assertion about external state. On a crash settle an open request this way in the §21 retirement transaction. For explicit Cancel or forced retirement with an open request record INTERRUPTED atomically with retirement and retain physical exclusion through drain (§18), including across restart. Never append a second result. An interrupted command alone does not charge provider loss or authorize blind retry. A live turn inspects evidence before further requests, and a replacement Run follows §21.

### 40.3 Signed task carrier, events and provider admission

Copy §13 fields unchanged into §7 from the verified PLAN, preserving absence. Missing `operationIds` grants no operations. A historical Approval with both fields absent keeps §38 semantics. No special WorkItem exemption for new sign-off. Require unique operation ids and exactly one binding per signed acceptanceRef with nonempty unique cumulative targets. Resolve every target in the task's signed gateIds or operationIds and exact Approval closure. Include the operation declarations and resolved materialRefs in freshness checks. Reject missing, foreign or ambiguous targets and unresolved observer bindings. A gate target must be available at V3. A shared mutation cannot be a target. Require its observer as a target whenever that mutation is authorized, so the reviewer can independently inspect the state even after producer loss.

`OPERATION_REQUESTED` is a terminal provider action under §25. Project only `admittedOperationIds` for the exact task and role. Decode against the same set and signed class. Reject an invalid batch before persistence, including any second terminal action. Before invocation recheck the Approval, task, current Run, sequence, workspace scope and request ownership. Use the coordinator-only §10 result under §40.2. A nonzero exit is an observation for semantic judgment. Before each REVIEWER turn supply the exact eligible event identities and verified evidence under §40.4.

`REVIEW_PASSED` gains an additive flat `criterionProofCitations?: readonly RunEventId[]` listing the exact proof events cited for the signed criterion bindings. The reviewer classifies semantics; the coordinator mechanically checks that each cited event is bound to a criterion by `criterionProofs`, belongs to the authorized current member lineage and carries immutable read-back/hash-verified evidence. Historical `REVIEW_PASSED` events without citations remain valid.

### 40.4 Executable proof and no-op consequence

For an extended task require the flat citation list at REVIEW_PASSED and verify again at §38 settlement. Match exactly one offered event per distinct bound (kind, id) across all criteria, reusing that id for a shared target. Reject omissions, duplicates, extras, future or unoffered ids. Require nonempty immutable evidence, read back and hash verified, for every target. A gate uses the exact V3 GATE_PASSED on the current candidate's REVIEWER Run before review. Checkpoints and later V5/V7 passes cannot substitute.

For operations require the latest EXECUTED result matching its admitted request, operation and class, with no later unresolved, refused or interrupted attempt for that target. READ_ONLY proof belongs to this candidate's reviewer or its exact §38 QA_REVIEW_REQUESTED and REVIEW_STARTED linked reviewing Run. A bound observer must establish the desired state on independent review, including after recovery. Workspace mutation proof belongs to the exact BUILDER or REMEDIATOR that emitted the cited CANDIDATE_STATE_RECORDED and precedes that event. No abandoned producer, no-op builder or sibling Run supplies proof. The reviewer judges sufficiency against the actual candidate. A nonzero observation can be valid evidence. An exit code alone never proves acceptance.

For a §21 V1 no-op, retain its zero-diff proof and existing evidence in every round. It requires no candidate, reviewer citation or reanalysis merely because of acceptanceRefs. For each authorized shared mutation require a current signed observer EXECUTED result on this BUILDER Run proving desired state with verified evidence after the last mutation attempt. Require the builder to request any missing check before TASK_ALREADY_SATISFIED. These V1 checks confer no candidate proof credit. Zero diff alone cannot discharge outstanding work. Only all-no-op membership completes the aggregate at V1. Mixed membership follows §38 for the candidates. Apply §21 to interruptions throughout.
