<!-- Order template: change-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2, GW-DOC-LIFECYCLE-CONTEXT-V5, GW-DOC-TECHNICAL-ARCHITECTURE-V4 -->

# Solution design — autonomous post-signoff implementation and QA operations

Status: **implementation-ready**. The resolved decisions in `implementation-plan.md` (Requirement/design traceability) have been codified into the P6 → P4 → P3 owners: `GW-DOC-CANONICAL-CONTRACTS-V4` §40 and the corresponding P4/P3 consequences listed there. T1–T7 may start in dependency order on `release/v0.6.0` under `GW-DOC-PUBLIC-REPOSITORY-DELIVERY`. This document alone does not authorize production behavior.

## Requirement-to-solution map

The mandate is already canonical and is not new scope:

- `GW-DOC-TECHNICAL-ARCHITECTURE-V4` §1 — Order is an unattended execution factory for approved implementation work.
- `GW-DOC-WORK-LIFECYCLE-V3` §2.4 — exact sign-off is the last routine human authorization; scheduling, independent V0–V7, bounded correction/retest and QA settlement run automatically; `AWAITING_ACCEPTANCE` is an automatic settlement carrier, not a human wait.
- `GW-DOC-VALIDATION-STANDARD-V1` — automatic QA settlement and correction.
- `GW-DOC-PROJECT-GOVERNANCE-INTEGRATION-V1` — the project resolves logical gates to exact commands; Order executes them.

The defect is realization, not authority: after sign-off the current system can *coordinate* work but cannot *execute* arbitrary implementation work or perform independent live QA. `GW-DOC-OPENCODE-INTEGRATION-V1` §6 denies shell/execute, web, subagents, schedule and all post-signoff external-directory access; `REVIEWER` is read/glob/grep only. `src/shell/opencode.ts::openCodePermissionRules` realizes this exactly.

This design records only local technical realization decisions. It does not restate or override a P1–P6 owner; canonical grammar and invariant wording remain with their owners.

### Gap analysis — evidence and design response

| # | Gap | Verified evidence | Design response |
|---|---|---|---|
| G1 | No autonomous implementation command execution. BUILDER/REMEDIATOR can only edit signed-scope files. | `src/shell/opencode.ts:711–781`; `GW-DOC-OPENCODE-INTEGRATION-V1` §6 — "All unlisted capabilities remain denied, including shell/execute … web and schedule". | §5.1 manifest operations; §4.2 coordinator execution; §4.1 role admission. |
| G2 | No independent live QA capability. REVIEWER has no command or external-state access. | `GW-DOC-OPENCODE-INTEGRATION-V1` §6 — REVIEWER "receives no external-directory allow"; no REVIEWER operation branch in `openCodePermissionRules`. | §4.1 READ_ONLY operation admission for REVIEWER; §5.2 citation in `REVIEW_PASSED`; §5.3 QA proof lineage. |
| G3 | Criterion proof is structural, not executable-proof. | `src/core/execution.ts:691–732` — ref resolution, gate-ID presence, non-empty evidence; its own comment disclaims criterion coverage inference. `src/daemon/candidate-proof.ts:168,171–177` — `TASK_ALREADY_SATISFIED` skips gate/reviewer proof even with `acceptanceRefs`. | §5.2 signed proof bindings; §5.3 current executable proof, no no-op bypass. |
| G4 | No executable-proof admission in PLAN/R3. | `src/daemon/stage-prompt.ts:275` is a semantic question only; `ExecutionTaskSchema` has `gateIds` only (`src/core/contracts.ts:980–990`); no `admittedOperationIds` projection exists. | §5.2 `operationIds`/`criterionProofs`, PLAN/R3 sufficiency. |
| G5 | No durable operation recovery. | Interruption restarts from `Approval.baselineCommit` with no re-observation; retries unbounded; semantic repair once per class (`src/core/execution.ts:258–266`). | §5.1 recovery bindings; §4.3 observation before mutation, fresh-restart law. |
| G6 | No operation contract, events or presentation. | `ProjectManifestSchema` (`src/core/contracts.ts:2272–2301`) has no `operations`; repo-wide grep finds no `operationIds`/`OperationRequest`/`OperationResult` in `src/` or `ui/src/`. | §5.1 grammar; §4.2 event pair; §4.4 UI. |
| G7 | Canonical owners lack the mechanism. | P4/P6 grammar owns gates/checkpoints only; `GW-DOC-EXECUTION-CONTROL-PLANE` §12.2 explicitly introduces "no … provider shell permission". | Canonical owner/affected boundaries owner-delta ordering before implementation. |

## Canonical owner/affected boundaries

Owner changes are prerequisites, not consequences of code, in this order:

1. **P6 `GW-DOC-CANONICAL-CONTRACTS-V4`** — operations grammar including classification semantics and observer-result classification, `effectKey` and recovery bindings; the signed task-block and `ExecutionTask` carrier for `operationIds`/`criterionProofs`; `REVIEW_PASSED.criterionProofCitations` and the reviewer proof-event visibility input; `OPERATION_REQUESTED`/`OPERATION_RESULT` events and provider-contract admission; no-op proof consequence; recovery consequence. All additive and backward-compatible.
2. **P4** — `GW-DOC-EXECUTION-CONTROL-PLANE` §§6/12: workspace/current-state execution, READ_ONLY ephemeral-copy execution, `effectKey` exclusion, role admission, provider-contract terminal action, reviewer proof-event input, observer-result classification, recovery continuation and the gate/operation distinction; `GW-DOC-OPENCODE-INTEGRATION-V1` §6: operations via provider-event contract, not OpenCode tools; `GW-DOC-TECHNICAL-ARCHITECTURE-V4`: execution as a shell/coordinator responsibility with no new semantic owner; `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2`: read-only presentation.
3. **P3** — `GW-DOC-VALIDATION-STANDARD-V1` executable-proof admission using signed bindings/citations; `GW-DOC-WORK-LIFECYCLE-V3` §2.4 no-op proof consequence.
4. Only then implement on `release/v0.6.0` under `GW-DOC-PUBLIC-REPOSITORY-DELIVERY`. No implicit sibling merge; cross-branch delivery is separately governed.

Affected boundaries stay with their existing owners: contracts and pure admission/derivation policy in `src/core`; signed-task and stage-authoring admission in `src/daemon`; process, replay and disposable-copy effects in `src/shell`; transactions and orchestration in the coordinator/daemon; read-only presentation in `ui/src`. No new module or semantic owner is introduced. Per-task production surface ownership is enumerated in `implementation-plan.md` Expected production and test/validation surface; any minimal same-layer physical decomposition needed to preserve an existing boundary is implementation-surface variance, and it may not create or move semantic ownership, public contracts, state semantics, effect boundaries, dependency direction or authorized behavior.

Architecture constraints remain binding (`GW-P1-*` via `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`, `GW-DOC-MINIMUM-CHANGE-V1`): extend existing canonical carriers; introduce no DTO, service/repository/controller, generic workflow controller, event bus, dependency-injection framework or second representation; pure core policy for admission/derivation, shell for concrete effects, daemon for transactions/orchestration, browser for presentation only; acyclic production graph by compiler-resolved review; correctness by strict compilation, canonical schema validity, effect/path isolation, dependency review and independent semantic review, not a structural scan.

## Existing capability/reuse, behavior to replace, and necessary new concepts

Reuse verbatim:

- gate manifest binding (`src/core/contracts.ts:2250–2259`) and array-form process custody (`src/shell/process.ts::runVerificationGate`);
- **`src/core/provider-contract.ts` terminal-action admission/projection** (`roleProviderTags`, `admittedGateIds` → `admittedOperationIds`, runtime tag/id rejection);
- **candidate replay, live-state capture and ephemeral copy** (`src/shell/candidate-workspace.ts::captureCandidate`, `proveWorkspaceEscapeConstraints`, `createFreshCheckout`, `prepareCandidateTestCopy` / `replayAndVerifyCandidate`, `discardCandidateTestCopy`, `src/daemon/candidate-proof.ts`);
- Run workspace execution and evidence custody (`src/daemon/validation.ts:197–274`), signed gate/task validation, criterion resolver;
- checkpoint request/result continuation (`src/daemon/execution-turn.ts`), reviewer V3/V5/V7 gates;
- `RunEvent`/`EvidenceRef` carrier and immutable evidence directory (`GW-DOC-CANONICAL-CONTRACTS-V4` §§9–10);
- Workbench Run-event presentation (`ui/src/run-event-presentation.ts`, `ui/src/ExecutionWorkspace.tsx`);
- workspace isolation, no-merge and no automatic delivery.

**Behavior to replace.** Structural gate-ID-only criterion proof and the `TASK_ALREADY_SATISFIED` proof bypass (G3/G4); absence of coordinator operation execution and live QA (G1/G2); and the prior ordered-checkpoint/all-gates-passed draft model (superseded because it conflicts with `GW-DOC-EXECUTION-CONTROL-PLANE` §12.2). Existing gate/checkpoint execution, process custody, candidate replay, signed-task validation, RunEvent/evidence custody and Workbench presentation remain unchanged.

**Necessary new concepts.** Only the additive manifest operation grammar (§5.1), signed criterion proof bindings/citations (§5.2), coordinator operation request/result events and execution (§4.2), observation-backed `effectKey` exclusion and recovery bindings (§5.1/§4.3), mixed-round no-op unavailable-proof handling (§5.3), and read-only presentation of the new events/citations (§4.4). No new sandbox, process runner, DTO, event table, module or semantic owner is introduced.

## Technical requirements/architecture

### 4.1 Role admission — canonical owner: P4 `GW-DOC-OPENCODE-INTEGRATION-V1`

Operations are admitted through the provider-event contract (§4.2), **not** by granting any OpenCode shell tool. OpenCode permission profiles remain unchanged.

- **BUILDER / REMEDIATOR**: signed operations of either classification, limited to their task's signed `operationIds`. Native `edit` still handles in-scope file editing; operations add command execution and external work.
- **REVIEWER**: signed `READ_ONLY` operations only. These may write in the disposable copy (§4.2) but not external/shared state or the reviewed candidate. Before every reviewer turn the coordinator renders the exact admitted proof-event identities available on the authorized member lineage — the pre-review `GATE_PASSED` on the member reviewer Run for each bound GATE target and any admitted producer or reviewer `OPERATION_RESULT` for bound OPERATION targets — with their canonical payload and evidence. Where a bound `READ_ONLY` operation lacks an admitted result, the reviewer requests it via `OPERATION_REQUESTED` and waits for its `OPERATION_RESULT` before emitting the final `REVIEW_PASSED`; the reviewer cites the exact offered event identities in `criterionProofCitations` (§5.2).
- **STAGE / format-repair**: no operation request capability.

Role and classification narrowing is enforced by the provider projection (`admittedOperationIds`), not by inferred tool semantics. MCP/skill admissions remain separate trust decisions and are never used to circumvent classification.

### 4.2 Provider request, events and coordinator execution — canonical owner: P6 events, P4 execution control plane

**Provider request mechanism.** `OPERATION_REQUESTED` is a **provider-emittable terminal `RunEventPayload`**, admitted exactly like `GATE_CHECKPOINT_REQUESTED` through `src/core/provider-contract.ts`: role tag allowlist (`roleProviderTags`), output JSON-schema projection with `admittedOperationIds` (the analogue of `admittedGateIds` at `provider-contract.ts:364–366`), role/classification narrowing, and at most one terminal action per turn. Runtime decoding rejects a tag or id not admitted for the role (`provider-contract.ts:462–553`). It is **not** an OpenCode tool and adds no new permission. The coordinator executes the admitted request and returns `OPERATION_RESULT` as the next trigger in the same Run and provider session.

**Workspace truth.** Operations execute in the **exact Run workspace containing the Run's current state** — the BUILDER/REMEDIATOR's in-scope edits, or the REVIEWER's replayed candidate — with Git `HEAD` still at `Approval.baselineCommit`. Order never resets to a clean baseline checkout before an operation and never discards uncommitted current state for the operation. Prior external evidence is re-offered as admitted context (§4.3).

**READ_ONLY isolation and MUTATING custody.** `READ_ONLY` operations execute against an **ephemeral copy reproducing the exact Run workspace state at request admission**; the copy is discarded and its writes never become candidate state. For a REVIEWER the exact state is the verified admitted candidate replay (baseline plus `CANDIDATE_STATE_RECORDED` patch). For a BUILDER/REMEDIATOR the exact state is the current Git-visible workspace delta (tracked edits/deletions and untracked non-ignored files; ignored artifacts are not workspace truth) captured by the existing `captureCandidate` against `HEAD = Approval.baselineCommit` and materialized by a fresh baseline checkout plus the exact captured patch, with regenerated patch hash and changed paths verified equal to the captured snapshot. The materialized copy and live source must pass the existing `proveWorkspaceEscapeConstraints`; `.git` is ordinary checkout metadata, not a provider-read capability. All `outputPaths` files are copied into `<order-state>/evidence/<runId>/`, read back and hash-verified before the copy is discarded, so a REVIEWER or BUILDER can run real tests/builds without altering the reviewed candidate, live workspace or candidate state, or mislabelling the operation `MUTATING`. This consumes the existing `captureCandidate`, `createFreshCheckout`, `prepareCandidateTestCopy`/`replayAndVerifyCandidate` and `discardCandidateTestCopy` primitives; those primitives do not themselves prove escapes, snapshot live edits or copy outputs, so T4 supplies exactly those boundaries and no new sandbox. `MUTATING` operations execute in the exact Run workspace under the `effectKey` exclusion (§5.1).

**Result semantics and re-checks.** `OPERATION_RESULT` is coordinator-only, carrying request/operation identity, exit code, classification, evidence identities and timing; every admitted request receives one `OPERATION_RESULT`, including a typed not-executed result for a pre-invocation refusal with no effect. Immediately before the effect and after every awaited step the coordinator re-checks scheduler not stopped, exact Run/task/Approval membership, operation id in signed `operationIds`, classification allowed for the role, manifest byte freshness, and — for `MUTATING` — `effectKey` availability (the `runOwnedGate` custody pattern at `src/daemon/validation.ts:250–274`). A **nonzero exit is an observation, not an automatic failure**; classification is semantic (§5.2/§5.3). **No automatic MUTATING retry.** `READ_ONLY` retry is bounded to at most one automatic retry in the same Run.

**Observer-result classification.** A bound `observeOperationId` is a signed `READ_ONLY` operation whose exact admitted `OPERATION_RESULT` is classified only from its exit code: exit `0` is `APPLIED`, exit `1` is `NOT_APPLIED`, and every other exit code, timeout, cancellation, typed not-executed outcome or missing/unverified evidence is `UNAVAILABLE`. The observer's argv is signed to that contract; the coordinator never derives the distinction from stdout/stderr prose or from ordinary gate success semantics (§4.3/§5.1).

### 4.3 Recovery and bounded retry — canonical owner: P4 execution control plane, P6 §21/§38

- **Manifest-bound recovery only.** After interruption or failure, before any further `MUTATING` operation the replacement Run must execute the bound `observeOperationId` and admit its `OPERATION_RESULT` evidence; that observation result is also the retirement proof that releases the interrupted request's `effectKey` exclusion (§5.1). If the admitted observer result classifies `APPLIED`, the replacement continues from the observed state and must not re-apply the effect. If it classifies `NOT_APPLIED`, the replacement redoes the signed task after that observation. If it classifies `UNAVAILABLE` (any exit code other than `0`/`1`, timeout, cancellation, typed not-executed outcome or missing/unverified evidence), the owner holds or returns upstream with the exact reason; no provider-invented command is admitted and the `effectKey` remains held. Only an admitted `APPLIED` or `NOT_APPLIED` observation result retires the key.
- **Fresh restart law.** Replacement Runs start from a fresh baseline checkout. Uncommitted local implementation edits are not durable and are not assumed. The replacement redoes the task from the signed task and prior admitted `OPERATION_RESULT` evidence; no implicit workspace snapshot or partial-edit resume is introduced.
- **Cross-Run effect serialization.** The `effectKey` exclusion (§5.1) applies across Runs; conflicting concurrent `MUTATING` requests are refused or held with a typed reason, never executed in parallel.
- **Bounded retry.** At most one automatic retry for a `READ_ONLY` operation within the same Run; zero automatic retries for `MUTATING`; semantic repair remains once per classification (`src/core/execution.ts:258–266`); checkpoint attempts remain bounded by the existing settled-outcome count (`src/daemon/validation.ts::runCheckpointGate`). Exhaustion holds the owner with an exact reason.

### 4.4 Workbench presentation — canonical owner: P4 `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2`, P3 `GW-DOC-WORKBENCH-UX-V2`

No structural change. Criterion proof citations and operation classification/exit/evidence identity are rendered read-only through the existing Run-event/review presentation path (`ui/src/run-event-presentation.ts`, `ui/src/ExecutionWorkspace.tsx`, `ui/src/SignoffReview.tsx`). The UI never reclassifies a result, authorizes a retry or becomes a workflow authority (`GW-DOC-TECHNICAL-ARCHITECTURE-V4` FCIS/SoC).

## Contracts/state/data-flow changes

### 5.1 Manifest operation contract — canonical owner: P6 `GW-DOC-CANONICAL-CONTRACTS-V4`, consumed by P4

The project manifest gains an additive, optional `[operations.<operationId>]` record:

- `argv`: non-empty readonly string array — the exact executable and arguments.
- `cwd`: repository-relative path, default `.`, resolved inside the exact Run workspace.
- `timeoutSeconds`: bounded positive integer, same envelope as `VerificationSchema` (`src/core/contracts.ts:2250–2259`).
- `inheritEnv`: unique environment names only.
- `outputPaths`: optional unique repository-relative paths whose post-execution files are copied into Run evidence; each must be a regular file inside the exact workspace or disposable copy, never a symlink or escape.
- `materialRefs`: repository patterns declaring material for freshness/evidence binding only — **not** an effect boundary and not a sandbox constraint.
- `classification`: exactly `READ_ONLY` or `MUTATING`.
- `effectKey`: required for `MUTATING`, a canonical manifest-declared effect boundary identifier (see effect boundary below).
- `observeOperationId`, `rollbackOperationId`: recovery bindings for `MUTATING` (see recovery bindings below).

Grammar rules:

**Classification meaning and authority.** `READ_ONLY` means the operation must not mutate shared/external state or the Run's canonical candidate state; it may write only inside an ephemeral execution copy of the workspace (build caches, test artifacts, temp files). `MUTATING` means it may change the Run working tree or external state. This classification is a **signed trust classification, not a runtime sandbox**: the coordinator enforces it by admission (who may request which class, where it executes), not by inspecting effects. Misclassification is a sign-off/governance defect at the canonical owner, never something the coordinator silently repairs. Enforcing the manifest classification is part of sign-off authority.

**Recovery bindings on MUTATING operations.** Every `MUTATING` operation declares:

- `observeOperationId`: a manifest-resolved `READ_ONLY` operation whose result can distinguish applied from not-applied state for this effect. Its signed contract maps exact exit `0` to `APPLIED` and exact exit `1` to `NOT_APPLIED`; any other exit code, timeout, cancellation, typed not-executed outcome or missing/unverified evidence is `UNAVAILABLE`. The coordinator classifies only from the admitted canonical `OPERATION_RESULT` exit code and never parses stdout/stderr to infer it.
- `rollbackOperationId`: optional, a manifest-resolved `MUTATING` operation.

A `MUTATING` operation without a valid `observeOperationId` is **not signable**. An observer whose signed command cannot realize the fixed `0`/`1` distinction is not signable; capability is added at sign-off, never invented at runtime. Because the rollback operation is itself `MUTATING`, it must also satisfy this rule (directly or by binding the same observation operation).

**Effect boundary and cross-Run exclusion.** `effectKey` is the canonical, manifest-declared effect boundary for a `MUTATING` operation. The coordinator permits **at most one active MUTATING operation per `effectKey` across all Runs**. A non-conflicting admitted request holds the key from its admitted `OPERATION_REQUESTED` until its exact coordinator-only `OPERATION_RESULT` is admitted. A conflicting request is refused before effect with a typed not-executed `OPERATION_RESULT` carrying the exact competing request identity; it never acquires active ownership of the key. A pre-invocation refusal likewise records a typed not-executed `OPERATION_RESULT` with no effect. If the owning Run terminates with no result, the request remains active and blocks the `effectKey` until a `READ_ONLY` observation bound by that operation's `observeOperationId` records an admitted `OPERATION_RESULT` classified `APPLIED` or `NOT_APPLIED` on a later exact same-task/Approval successor Run lineage with read-back/hash-verified evidence; that observation result is the retirement proof. A `UNAVAILABLE` observation result, missing/unproved observation or terminal Run alone never retires the key; restart reconstructs the active/retired set from admitted `RunEvent` lineage only, and an unavailable/missing/unproved observation retains the exclusion. `materialRefs` remains repository material for freshness and evidence only and does not define this boundary.

**Environment names.** `inheritEnv` is a list of names only, resolved from the daemon runtime environment at execution time. Values are **never** copied into the manifest, any RunEvent, any prompt, or any evidence file — only the authorized names and the fact of resolution are recorded. The signer authorizes the exact names. A name absent from the daemon runtime environment is a typed precondition failure, not a substituted or empty value.

**No shell strings and static argv.** `argv` is array-form only; no `shell`, `command`, `script` or interpolation field. Typed argv parameters are permitted only if unavoidable, declared in the manifest grammar with a closed value domain, and never supplied as free-form provider text. Existing array-form process custody is reused unchanged (`src/shell/process.ts::runVerificationGate`).

**Backward compatibility.** The key is optional with an empty default. Signatures and manifests that predate operations remain valid; no blanket migration, no second manifest version, no automatic rewrite of stored `Approval` bytes.

### 5.2 Signed task authorization — canonical owner: P6

**Signed task-block carrier.** The additive optional fields below are carried identically on each task definition in the signed `order-tasks` block (`SignedTaskDefinitionSchema`) and on `ExecutionTask`. `materializeExecutionTasks` copies them into every materialized task and the signed-PLAN task reconstruction in `src/shell/sqlite.ts::reconstructExecutionTasksForApproval` reads them from the same verified PLAN bytes; the persisted SQLite task row columns remain unchanged, so no migration or second task representation is introduced.

**`ExecutionTask.operationIds` and `criterionProofs` (the critical binding).** `ExecutionTask` and its signed block definition gain additive optional `operationIds` (unique manifest operation ids, default empty) and `criterionProofs`:

- `operationIds` authorizes the task's requesting role to request those signed manifest operations; every id must resolve from the exact Approval manifest closure and no duplicate id is permitted;
- `criterionProofs` has exactly one entry per signed `acceptanceRef`, with no duplicate or extra refs;
- each entry names one or more proof targets `{ kind: "GATE" | "OPERATION", id }`;
- every target id must already be a member of the task's signed `gateIds` / `operationIds` respectively and resolve from the exact `Approval` closure.

All bound targets are cumulative (AND): a binding is complete only when every named target has current proof under §5.3. The reviewer remains the semantic classifier of whether that proof establishes the criterion. New sign-off **rejects** any task whose `acceptanceRefs` lack complete, resolvable proof bindings. Historical signed tasks without the fields retain their original semantics; they are neither retroactively invalidated nor granted new capability. The rejection rule applies to sign-off admitted under the extended grammar; a historical signed PLAN/order-tasks block admitted before the extended grammar that omits both fields — including the bootstrap WorkItem whose own T1–T7 block authorizes this work — remains valid under original semantics and gains no operation capability.

**Reviewer proof-event visibility and citations in `REVIEW_PASSED`.** Before every REVIEWER provider turn, the coordinator derives from admitted `RunEvent` lineage the exact proof-event identities available for the task's bound targets and renders each event's exact `RunEventId`, `RunId`, tag and canonical payload/evidence in the existing reviewer input: the pre-review `GATE_PASSED` on the exact member reviewer Run for each bound GATE target (the V3 pass), each admitted producer `OPERATION_RESULT` on the exact producer Run whose `CANDIDATE_STATE_RECORDED` is cited by the member's `CANDIDATE_RECORDED` and precedes that record, and each admitted `OPERATION_RESULT` on the exact member or direct QA-linked reviewer Run authorized by §5.3. Where a bound `READ_ONLY` operation lacks an admitted result on an authorized lineage, the reviewer requests it via `OPERATION_REQUESTED` and continues only after its `OPERATION_RESULT` is admitted and offered. The provider projection offers exactly those proof event ids for citation. `REVIEW_PASSED` gains an additive `criterionProofCitations`: one citation per signed criterion naming the exact offered `GATE_PASSED` or `OPERATION_RESULT` event(s) for every bound target; where a criterion binds multiple targets, the citation names the exact event for each bound target. The reviewer remains the semantic classifier; the coordinator mechanically checks that each cited event was offered for that criterion, is the exact bound kind/id, belongs to the exact current member lineage authorized for that proof kind and carries immutable, read-back/hash-verified evidence. Missing, extra, unoffered, foreign, wrong-kind, lineage-mismatched or not-yet-admitted citations are refused. A post-review V5/V7 `GATE_PASSED` is not yet admitted when `REVIEW_PASSED` is emitted and cannot be cited by it; those gates remain mandatory validation gates. New `REVIEW_PASSED` encodings must carry citations for tasks with `criterionProofs`; historical events without the field remain valid evidence under their original semantics.

**PLAN/R3 sufficiency covers implementation and recovery, not only QA proof.** PLAN must declare each task's `operationIds` sufficient for the anticipated non-edit implementation work (build, test, format, codegen, migrations), for validation, and — for every `MUTATING` operation — its bound observation/rollback capability (§5.1). R3 rejects tasks lacking executable capability. Missing commands require adding signed manifest operations before sign-off; they are never inferred, auto-added, or supplied by provider prose. This extends the existing criterion-coverage question at `src/daemon/stage-prompt.ts:275` into a mechanical admission under `GW-DOC-SPECIFICATION-STANDARD-V2`.

**Gates and operations stay distinct.** `operationIds` are not `gateIds`. Gates are fixed validation-stage obligations (checkpoint, V3/V5/V7) with pass/fail semantics; operations are role-requested work commands with observation semantics (§4.2). Neither registry substitutes for the other and no merged registry is introduced (`GW-DOC-EXECUTION-CONTROL-PLANE` §12.2).

### 5.3 Executable-proof QA settlement — canonical owner: P3 `GW-DOC-VALIDATION-STANDARD-V1`, P6 §38

QA settlement is governed by `GW-DOC-WORK-LIFECYCLE-V3` §2.4 and P6 §38. Its exact mechanical rule:

- for tasks signed with the extended grammar, every signed `acceptanceRef` has a signed `criterionProofs` binding (§5.2); historical signed tasks without the field retain their original §38 gate/reviewer proof requirements, are neither retroactively invalidated nor granted operation capability;
- each bound gate target has `GATE_PASSED` with non-empty immutable evidence on the exact current member's reviewer Run before its `CANDIDATE_RECORDED`, and the exact pre-review `GATE_PASSED` event offered to the reviewer is the one cited; post-review V5/V7 passes remain mandatory gates but cannot be cited by the earlier `REVIEW_PASSED`;
- each bound operation target has `OPERATION_RESULT` with read-back/hash-verified evidence on the exact admitted member lineage authorized for the requesting role:
  - `READ_ONLY` operations requested by the member REVIEWER on that exact member reviewer Run, or on the direct QA-linked REVIEWER Run whose exact trigger is that member's current `QA_REVIEW_REQUESTED`; the reviewer requests any not-yet-admitted bound `READ_ONLY` operation and emits its final `REVIEW_PASSED` only after that result is admitted and offered for citation;
  - signed operations requested by the BUILDER/REMEDIATOR producer, including `MUTATING`, on the exact producer Run whose `CANDIDATE_STATE_RECORDED` event is cited by the member's `CANDIDATE_RECORDED`, with the result event preceding that `CANDIDATE_STATE_RECORDED` so it belongs to the captured member state;
  - a no-op BUILDER Run is never a candidate or operation-proof member lineage;
- `REVIEW_PASSED` cites each bound proof in `criterionProofCitations` (§5.2), naming only exact proof event identities the coordinator offered for that criterion/target;
- the reviewer's semantic PASS classifies success; the coordinator **never** infers success from an exit code alone.

"Cites each bound proof" is resolved through the exact §38 lineage: gate evidence lives on the candidate reviewer Run, a producer operation result lives on the exact producer Run that captured the member state, and a QA replay operation lives on the exact QA-linked reviewer Run; the citation must name the exact event identity offered in the reviewer proof-event input, not merely a tag, and no unoffered or future event id can be cited.

**No-op members.** `TASK_ALREADY_SATISFIED` is never proof by itself, and a no-op is not a candidate-producing member under §38.2: no fabricated candidate, `CANDIDATE_RECORDED`, reviewer Run or `QA_REVIEW_REQUESTED` is created for it. All-no-op remains `COMPLETE / ALREADY_SATISFIED` at V1 with zero-diff proof and no Acceptance (`src/core/candidate-verification.ts:392–397`). In a mixed round, a no-op member carrying non-empty signed `acceptanceRefs` has no lawful independent proof path: its proof is unavailable, so QA settlement records `VERIFICATION_HELD` (`CANDIDATE_PROOF_UNAVAILABLE`) and QA/BLOCKED with the exact round/member/obligation reason. No criterion is silently skipped, no proof is fabricated, and no failure is invented. The unresolved no-op hold remains pending the existing human recovery path: §38.2/§38.3 human `REANALYSIS_REQUESTED` (`CANDIDATE_PROOF_UNAVAILABLE`, or `NO_OP_CHALLENGE` where an unresolved no-op REPORT exists) or §11.1 human Return. Settlement emits no automatic upstream transition, patched remediation of a nonexistent candidate, fabricated proof or invented failure. A no-op member with no signed `acceptanceRefs` retains evidence-only behavior. Stale authority, unrecoverable proof, exhausted entitlement or out-of-scope defects pause delivery for human `Return`.

## Decisions/rationale/rejected alternatives

| Decision | Rationale | Rejected alternative |
|---|---|---|
| Operations are admitted through the existing provider-event contract and coordinator execution, not an OpenCode shell tool. | Preserves the no-provider-shell permission envelope, role narrowing, signed task membership and immutable RunEvent/evidence audit. | Rejected: granting BUILDER/REVIEWER a shell/execute tool or provider-side command execution. |
| `READ_ONLY`/`MUTATING` is a signed trust classification enforced by admission and workspace isolation. | Keeps classification authority in sign-off and reuses coordinator/workspace boundaries without inventing a sandbox or effect scanner. | Rejected: mechanical syscall sandboxing or runtime effect inspection. |
| `READ_ONLY` uses a disposable copy reproducing exact current state via `captureCandidate`/`prepareCandidateTestCopy`, escape proof and evidence-before-discard. | Reuses existing checkout, patch-hash and evidence primitives; supports real tests/builds without mutating reviewed candidate or live edits. | Rejected: new sandbox/runner, executing `READ_ONLY` in place, or copying only baseline without current edits. |
| A `MUTATING` `effectKey` is held from `OPERATION_REQUESTED` through its exact `OPERATION_RESULT`, or through the bound observation result after interruption. | Guarantees cross-Run serialization and restart truth from immutable admitted RunEvent lineage; a terminal Run alone does not prove physical drainage. | Rejected: retiring on terminal Run/annotation, trusting in-memory locks, or adding a separate effect-lock table/service. |
| Interrupted mutation requires the manifest-bound observation before further mutation and never duplicates an observed-applied effect. | Restores durable correctness from the exact signed task without provider-invented recovery commands or implicit edit resume. | Rejected: automatic blind retry, assuming lost edits, or provider-chosen rollback. |
| Criterion proof uses signed `criterionProofs` and exact-event `criterionProofCitations` with cumulative AND semantics. | Makes `acceptanceRef` discharge mechanically checkable against exact member/producer/QA-replay lineage and immutable evidence. | Rejected: prose-only checks, inferred coverage from green labels, or gate-ID presence alone. |
| Mixed-round criteria-bearing no-op members hold as `CANDIDATE_PROOF_UNAVAILABLE` and await human reanalysis/Return; all-no-op V1 completion stays unchanged. | Respects §38.2 candidate-producing requirement and avoids fabricating a nonexistent candidate, reviewer Run or proof. | Rejected: fabricated no-op candidate/QA pass, silent criterion skip, or invented failure/patch remediation. |
| Signed task-block carrier adds `operationIds`/`criterionProofs` identically to the signed `order-tasks` definition and `ExecutionTask`, copied by `materializeExecutionTasks` and signed-PLAN reconstruction. | Keeps one canonical carrier and existing SQLite task row columns with no migration or second representation. | Rejected: daemon-only fields, a second task schema/store, or rewriting signed blocks. |
| Reviewer proof-event visibility renders exact admitted `RunEventId`/`RunId`/payload/evidence in the existing reviewer input and restricts citations to offered ids; the reviewer completes bound READ_ONLY operations before final `REVIEW_PASSED`. | Makes exact-event citations mechanically producible from the authorized member lineage; post-review V5/V7 passes are not citable by the earlier `REVIEW_PASSED`. | Rejected: reviewer guessing event ids, citing unoffered/future events, or inferring proof identities from labels. |
| Observer-result classification uses the signed observer's exact admitted `OPERATION_RESULT` exit code: `0` = `APPLIED`, `1` = `NOT_APPLIED`, all else = `UNAVAILABLE`; only `APPLIED`/`NOT_APPLIED` retires `effectKey`. | Gives one deterministic recovery law without parsing stdout/stderr or adding state; `UNAVAILABLE` retains exclusion and holds/returns upstream. | Rejected: coordinator semantic stdout parsing, exit-code success inference, or a new observation field/table. |
| Gates remain distinct from operations and share no merged registry. | Preserves gate pass/fail semantics vs operation observation semantics and avoids a second workflow representation. | Rejected: merging operations into `gateIds` or building a generic workflow/registry engine. |

## Compatibility/preservation

- Manifest and task additions are optional with empty defaults; historical manifest/task encodings parse and stored `Approval` bytes are never rewritten, with no second manifest version or blanket migration (§5.1).
- Historical signed tasks without `criterionProofs` retain their original §38 gate/reviewer proof requirements; historical `REVIEW_PASSED` events without citations remain valid evidence under original semantics; no retroactive invalidation and no retroactive operation capability. The bootstrap WorkItem's own signed `order-tasks` block (T1–T7, signed before T3 exists and omitting both fields) is expressly grandfathered under this historical rule and must be neither rewritten nor retroactively rejected; it gains no operation capability.
- All-no-op execution remains terminal at V1 with zero-diff proof and opens no Acceptance; historical `ACCEPT` retains original provenance; mixed-round no-op criteria hold as unavailable proof for human recovery rather than changing historical completion.
- Existing gate/checkpoint execution, signed-task/scope/approval-closure, workspace isolation, no-merge and no automatic delivery stay unchanged; OpenCode permission profiles and provider terminal-action limits are not broadened.
- Workbench presentation changes only the existing read-only Run-event/review surfaces; no new screen, aggregate, local status algebra, retry authority or projection is added.

## Failure behavior

- Unsigned, foreign, wrong-role or wrong-class operation requests are refused before effect; conflicting `effectKey` requests and pre-invocation refusals settle as typed not-executed `OPERATION_RESULT` with no effect and never acquire key ownership, naming the competing request identity where applicable.
- A missing `inheritEnv` runtime name is a typed precondition failure, never an empty or substituted value; env values are never persisted.
- A symlink/path escape, invalid or missing `outputPaths` regular file, or copy materialization/hash mismatch refuses capture; failed copies are discarded and never become candidate state or delivery.
- An interrupted/failed `MUTATING` Run without result keeps its `effectKey` held; the replacement Run must re-observe via the bound `observeOperationId`, must not re-apply an observed-applied effect, and holds or returns upstream with the exact reason when observation/rollback is missing, failed or unavailable. Fresh replacement starts at baseline and assumes no lost uncommitted edits.
- A nonzero exit is an observation for semantic classification, never an automatic failure or automatic `MUTATING` retry; `READ_ONLY` retry is at most one per Run and existing semantic-repair/checkpoint budgets remain bounded; exhaustion holds the owner with exact reason.
- Mixed-round criteria-bearing no-op members record `VERIFICATION_HELD` (`CANDIDATE_PROOF_UNAVAILABLE`) with QA/BLOCKED and exact member/obligation reason, pending human `REANALYSIS_REQUESTED` or §11.1 `Return`; no automatic transition, fabricated proof/failure/candidate or silent criterion skip.
- Stale authority, unrecoverable proof, exhausted entitlement or out-of-scope defects pause delivery for human `Return`; no automatic authority repair or retry.

## Validation obligations

These are **implementation-plan verification requirements**, not authorization for a test campaign in this WorkItem. Repository checks remain `bun run format:check`, `bun run lint`, `bunx tsc --noEmit` and an existing fast smoke check; **no new test campaign is authorized here**. Required proof items for the later implementation plan:

- missing, foreign, duplicate or mismatched `criterionProofs` bindings and `criterionProofCitations` are rejected; reviewer proof-event input renders exact offered `RunEventId`/`RunId`/payload/evidence for admitted proof events and unoffered, future, wrong-kind or lineage-mismatched citations are refused;
- the optional `operationIds`/`criterionProofs` fields round-trip identically from signed `order-tasks` block through `materializeExecutionTasks` and `reconstructExecutionTasksForApproval`; the bootstrap WorkItem's signed block without them remains valid under original semantics;
- READ_ONLY execution occurs in a disposable copy of the exact current workspace state (approved candidate for REVIEWER; captured live edits for BUILDER/REMEDIATOR) and leaves the source and reviewed candidate unchanged, with declared outputs captured and hash-verified before discard;
- MUTATING `effectKey` exclusion across concurrent Runs, including restart reconstruction; an interrupted request remains active until its bound observation result retires it; pre-invocation refusal produces a typed not-executed result;
- required observation/rollback bindings reject an unsignable MUTATING operation, and replacement Runs re-observe before mutating and avoid re-applying an applied effect; observer-result classification maps only the exact admitted `OPERATION_RESULT` exit code `0` to `APPLIED` and `1` to `NOT_APPLIED`, treating every other exit code, timeout, cancellation, typed not-executed outcome or missing/unverified evidence as `UNAVAILABLE`, and retires the `effectKey` only on `APPLIED`/`NOT_APPLIED`;
- workspace contains current edits / replayed candidate and `HEAD` stays at `Approval.baselineCommit`;
- provider terminal-action projection for `OPERATION_REQUESTED` (role allowlist, `admittedOperationIds`, one terminal action per turn);
- no-op member with criteria holds with unavailable proof in a mixed round for human reanalysis/Return without fabricated candidate/proof, and unchanged all-no-op rule;
- `inheritEnv` values never persisted in manifest, events, prompts or evidence;
- nonzero exit is an observation, no automatic MUTATING retry, bounds on READ_ONLY retry and semantic repair;
- unchanged gate/checkpoint, scope, approval-closure and no-merge behavior.

> `implementation-plan.md` in this WorkItem directory is the implementation allocation derived from this design. Its resolved owner decisions have been codified into the canonical owners listed in "Canonical owner/affected boundaries" (P6 §40 first, then the P4 and P3 consequences), so the plan is implementation-ready. The prior ordered-checkpoint/all-gates-passed draft is superseded and not retained; its model conflicted with `GW-DOC-EXECUTION-CONTROL-PLANE` §12.2.
