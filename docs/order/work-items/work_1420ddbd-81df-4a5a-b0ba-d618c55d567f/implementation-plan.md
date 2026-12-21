<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-LIFECYCLE-CONTEXT-V5, GW-DOC-CANONICAL-CONTRACTS-V4 -->

# Implementation plan — autonomous post-signoff implementation and QA operations

Status: **implementation-ready**. The mandatory first execution step is complete: every pin in Requirement/design traceability has been codified into the canonical owners in P6 → P4 → P3 order — `GW-DOC-CANONICAL-CONTRACTS-V4` §40 (grammar, classification, `effectKey`, recovery, observer classification, signed carrier and grandfathering, events, provider admission, reviewer proof-event visibility, citations, executable proof and no-op consequence), P4 `execution-control-plane.md` §14, `opencode-integration.md` §6, `technical-architecture.md` and `workbench.md`, and P3 `validation-standard.md` §11 and `work-lifecycle.md` §2.4. T1–T7 may now start in dependency order. This document alone does not authorize production behavior; each task remains bound to its signed scope, changeSurface and gates.

Authority: `GW-DOC-LIFECYCLE-CONTEXT-V5`, `GW-DOC-CANONICAL-CONTRACTS-V4`, `GW-DOC-SPECIFICATION-STANDARD-V2`, `GW-DOC-TECHNICAL-ARCHITECTURE-V4`, `GW-DOC-EXECUTION-CONTROL-PLANE`, `GW-DOC-OPENCODE-INTEGRATION-V1`, `GW-DOC-VALIDATION-STANDARD-V1`, `GW-DOC-WORK-LIFECYCLE-V3`, and `GW-DOC-MINIMUM-CHANGE-V1`.

## Exact task units/dependencies/objectives

One active writer per path; the integration coordinator stages and commits. Tasks with overlapping paths are dependency-ordered, never concurrent. Design subsection references are to `solution-design.md`.

| planTaskId | independent on Approval.baselineCommit | task-local refs/concern scope | ordering-only dependsOn + rationale | physical forecast + semantic owner/effect boundary | independent gateIds/validation + safe overlap |
|---|---|---|---|---|---|
| T1 | Yes — additive core grammar and pure policy are provable against the baseline with no sibling candidate bytes. | `GW-DOC-CANONICAL-CONTRACTS-V4`, `GW-DOC-VALIDATION-STANDARD-V1`; concern `core`; design Contracts/state/data-flow changes §§5.1–5.3. | None — first executable task after owner codification. | `src/core/contracts.ts`, `src/core/execution.ts`; P6 grammar plus pure core proof/admission policy; no effect boundary. | `typecheck`; sole task on these core contract files; T2–T7 consume its exported types only after ordering. |
| T2 | No — consumes T1 operation/task/event grammar and types. | `GW-DOC-CANONICAL-CONTRACTS-V4`, `GW-DOC-OPENCODE-INTEGRATION-V1`; concern `core`; design Technical requirements/architecture §§4.1–4.2. | T1 — needs signed operation ids/classifications and event payload union; no candidate-byte transfer. | `src/core/provider-contract.ts`; provider terminal-action admission/projection owner; no permission or effect boundary. | `typecheck`; after T1, disjoint from T3/T4 files and safe to overlap those tasks. |
| T3 | No — resolves T1 signed block carrier, `criterionProofs` and `operationIds` grammar. | `GW-DOC-SPECIFICATION-STANDARD-V2`, `GW-DOC-CANONICAL-CONTRACTS-V4`, `GW-DOC-WORK-LIFECYCLE-V3`; concern `daemon`, `shell`; design Contracts/state/data-flow changes §5.2. | T1 — needs new signed task-block fields and pure resolvers; no candidate-byte transfer. | `src/daemon/approval-authority.ts`, `src/daemon/stage-prompt.ts`, `src/shell/sqlite.ts`; sign-off, stage-authoring admission and signed-PLAN task reconstruction owners; no effect boundary. | `typecheck`; after T1, disjoint from T2/T4 files and safe to overlap those tasks. |
| T4 | No — uses T1 manifest operation shape and evidence types. | `GW-DOC-TECHNICAL-ARCHITECTURE-V4`, `GW-DOC-CANONICAL-CONTRACTS-V4`, `GW-DOC-EXECUTION-CONTROL-PLANE`; concern `shell`; design Technical requirements/architecture §4.2 and Contracts/state/data-flow changes §5.1. | T1 — needs manifest operation schema and output/evidence types; no candidate-byte transfer. | `src/shell/process.ts`, `src/shell/candidate-workspace.ts`; shell process and disposable-copy effect boundary; never candidate-state owner. | `typecheck`; after T1, disjoint from T2/T3 files and safe to overlap those tasks. |
| T5 | No — integrates T1–T4 contracts and primitives. | `GW-DOC-EXECUTION-CONTROL-PLANE`, `GW-DOC-CANONICAL-CONTRACTS-V4`, `GW-DOC-OPENCODE-INTEGRATION-V1`, `GW-DOC-TECHNICAL-ARCHITECTURE-V4`, `GW-FR-003-DURABLE-BOUNDED-EXECUTION`; concern `daemon`; design Technical requirements/architecture §§4.2–4.3 and Contracts/state/data-flow changes §5.1. | T1, T2, T3, T4 — consumes grammar, provider admission, sign-off validation and shell execution/copy primitives; no candidate-byte transfer. | `src/daemon/execution-turn.ts`, `src/daemon/validation.ts`, `src/daemon/execution.ts`, `src/daemon/execution-settlement.ts`, `src/daemon/runtime.ts`; coordinator transaction/orchestration and effect-custody owner; sole owner of `OPERATION_RESULT` and `effectKey` transitions. | `typecheck`; starts only after T1–T4; safe overlap none while running; gates T6/T7. |
| T6 | No — needs T1 pure predicates and T5 admitted results. | `GW-DOC-VALIDATION-STANDARD-V1`, `GW-DOC-WORK-LIFECYCLE-V3`, `GW-FR-004-INDEPENDENT-VALIDATION`; concern `daemon`; design Contracts/state/data-flow changes §5.3. | T1, T5 — needs extended pure proof predicates and emitted operation-result lineage; no candidate-byte transfer. | `src/daemon/candidate-proof.ts`; validation proof-settlement decision owner; no Run-event emission or effect boundary. | `typecheck`; disjoint from T5 files; safe to overlap T7 UI after T5. |
| T7 | No — consumes T1 event/citation types and T5/T6 emitted semantics. | `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2`, `GW-DOC-WORKBENCH-UX-V2`; concern `ui`; design Technical requirements/architecture §4.4. | T1, T5, T6 — typed events/citations and settlement semantics must exist before read-only presentation; no candidate-byte transfer. | `ui/src/run-event-presentation.ts`, `ui/src/ExecutionWorkspace.tsx`, `ui/src/SignoffReview.tsx`; read-only presentation boundary; no effect. | `typecheck`, `build`; UI-only files disjoint from all daemon tasks; no shared mutation. |

### T1 — Core operation contract and pure policy

**Objective and traceability.** Implement design Contracts/state/data-flow changes §§5.1–5.3 plus Technical requirements/architecture §4.2 at P6 and pure core policy.

**Production surface and module ownership.** `src/core/contracts.ts`, `src/core/execution.ts`; existing canonical grammar and pure admission/policy owners only. No new module, DTO, event table or semantic owner.

- In `src/core/contracts.ts`, add the strict additive grammar pinned by Requirement/design traceability and P6:
  - optional manifest `operations` record keyed by canonical `OperationId`, with `argv`, `cwd`, `timeoutSeconds`, `inheritEnv`, `outputPaths`, `materialRefs`, `classification`, `effectKey`, `observeOperationId`, `rollbackOperationId`; enforce unique ids/paths, valid MUTATING effect/recovery bindings, READ_ONLY observer, rollback recursion, no shell/interpolation field, same timeout envelope as verification gates;
  - additive optional `operationIds` (unique, default empty) and `criterionProofs` (one entry per `acceptanceRef`, non-empty unique targets, every target resolvable in task `gateIds`/`operationIds`) carried identically on `SignedTaskDefinitionSchema`/`SignedTaskBlockSchema` and `ExecutionTask`;
  - additive `OPERATION_REQUESTED` and coordinator-only `OPERATION_RESULT` payloads, including typed not-executed settlement for pre-invocation refusal;
  - additive `REVIEW_PASSED.criterionProofCitations` with the shape pinned in Requirement/design traceability — one entry per signed criterion naming the exact proof event for every bound target;
  - preserve historical encodings without the optional fields.
- In `src/core/execution.ts`, add pure decisions only (no effects): operation admission/membership/role-class check, manifest resolution and freshness input, effect-key exclusion/retirement selection and restart reconstruction input (Requirement/design traceability lifecycle), recovery-binding check, observer-result classification from the exact admitted `OPERATION_RESULT` exit code (`0`→`APPLIED`, `1`→`NOT_APPLIED`, all else `UNAVAILABLE`, never stdout/stderr), criterion proof verification with AND semantics and the exact Run-lineage identity for gate, producer-operation and QA-replay-operation targets, citation validation including offered-event membership, no-op proof unavailability, and bounded retry accounting; copy `operationIds`/`criterionProofs` through `materializeExecutionTasks` and admit signed block fields without rewriting historical blocks.

**Required deletions/replacements.** Replace the structural gate-ID-only criterion rule in `assertCriterionVerificationSufficiency` with the signed `criterionProofs` binding rule while retaining gate validation for GATE targets and historical semantics for tasks without the field; extend `criterionProofIsAdmitted` rather than duplicating schema or proof logic in the daemon.

**Test/validation surface and completion evidence.** Strict schema parse/refusal cases for malformed, duplicate, foreign, unresolved and misclassified declarations; `operationIds`/`criterionProofs` round-trip on the signed `order-tasks` carrier and `materializeExecutionTasks`; historical task encodings still parse; pure predicates produce literal-oracle results for AND/missing/unbound/mismatched citations, offered-event membership, producer-versus-QA-replay operation lineage, observer exit-code classification (`APPLIED`/`NOT_APPLIED`/`UNAVAILABLE`), effectKey retirement by observation only, and mixed-round no-op proof unavailability; `bunx tsc --noEmit` clean; focused tests only when explicitly named and authorized.

### T2 — Provider terminal-action admission

**Objective and traceability.** Implement design Technical requirements/architecture §§4.1–4.2 and the provider mechanism in Contracts/state/data-flow changes §5.1.

**Production surface and module ownership.** `src/core/provider-contract.ts`; existing provider terminal-action admission/projection owner. No new module, projection layer or tool permission.

- add `OPERATION_REQUESTED` to BUILDER, REMEDIATOR and REVIEWER role tags;
- add `admittedOperationIds` (plus role-allowed classification context) analogous to `admittedGateIds`; project `operationId` enum only over signed task operations admitted for that role/classification; return no schema branch when the set is empty;
- reject at runtime decode any operation tag/id/classification not admitted for the role, and preserve the one-terminal-action-per-turn rule;
- add no OpenCode tool permission and no broadened role capability.

**Required deletions/replacements.** No deletions; extend the existing allowlist/projection path and leave gate admission unchanged.

**Test/validation surface and completion evidence.** Role projection cases show REVIEWER only READ_ONLY and BUILDER/REMEDIATOR signed ids only; unsigned/foreign/wrong-class ids and mixed terminal actions are refused; `bunx tsc --noEmit` clean; focused tests only when explicitly named and authorized.

### T3 — Signed admission and PLAN/R3 sufficiency

**Objective and traceability.** Implement design Contracts/state/data-flow changes §5.2 and the role/reuse constraints in Existing capability/reuse, behavior to replace, and necessary new concepts.

**Production surface and module ownership.** `src/daemon/approval-authority.ts`, `src/daemon/stage-prompt.ts`, `src/shell/sqlite.ts`; existing signed-task admission, stage-authoring prompt and signed-PLAN task reconstruction owners. No second task schema or parser.

- In `src/daemon/approval-authority.ts`, extend signed-task validation to resolve `operationIds` and `criterionProofs` against the exact Approval manifest closure, reject unresolved/unbound/foreign/duplicate targets, and require new sign-off tasks with `acceptanceRefs` to carry complete proof bindings and sufficient signed operations for implementation/validation and MUTATING recovery. Accept the optional fields from the signed `order-tasks` block task definition (`SignedTaskDefinitionSchema`), not only materialized `ExecutionTask` rows. Keep historical signed tasks without the new optional fields under original semantics and never retroactively grant operation capability; the bootstrap WorkItem's own signed T1–T7 `order-tasks` block, signed before this task exists and omitting both fields, is expressly grandfathered under those original semantics and must be neither rewritten nor retroactively rejected.
- In `src/shell/sqlite.ts`, extend `reconstructExecutionTasksForApproval` to copy the optional `operationIds` and `criterionProofs` from the verified signed PLAN block task definition into the reconstructed `ExecutionTask` alongside the existing fields; existing SQLite task row columns and queries remain unchanged.
- In `src/daemon/stage-prompt.ts`, extend PLAN/R3 questions/instructions so tasks declare signed `operationIds` and proof bindings sufficient for anticipated build/test/format/codegen/migration/validation work and recovery; absent capability requires adding manifest operations before sign-off; prose-only checks are rejected; PLAN does not rely on a no-op completion to discharge signed `acceptanceRefs` in a mixed round.

**Required deletions/replacements.** Replace the pre-operation acceptance rule for extended-grammar tasks with complete binding validation; preserve historical semantics and do not introduce a second parser. `reconstructExecutionTasksForApproval` must read the same two fields from the verified PLAN bytes without a schema change or migration.

**Test/validation surface and completion evidence.** Sign-off refuses missing/foreign/unresolved proof bindings and missing recovery capability; signed task-block fields reconstruct through the existing `reconstructExecutionTasksForApproval` path with unchanged SQLite columns; PLAN/R3 prompt output states executable sufficiency; historical signed tasks, including the bootstrap T1–T7 block without `operationIds`/`criterionProofs`, remain valid with no retroactive rejection or operation capability; `bunx tsc --noEmit` clean; focused tests only when explicitly named and authorized.

### T4 — Shell operation invocation and ephemeral copy boundary

**Objective and traceability.** Implement design Technical requirements/architecture §4.2 and Contracts/state/data-flow changes §5.1, preserving the existing shell effect boundary.

**Production surface and module ownership.** `src/shell/process.ts`, `src/shell/candidate-workspace.ts`; existing process-custody and candidate-workspace shell owners. No new runner, sandbox or module.

- In `src/shell/process.ts`, add one helper that executes a manifest operation's exact array-form `argv`/`cwd`/timeout with existing `runProcess` custody and `inheritEnv` names resolved from the runtime environment. No shell string, no new runner; missing inherited env name is a typed precondition failure; values are never returned for persistence/logging.
- In `src/shell/candidate-workspace.ts`, extend the existing copy primitives with the Requirement/design traceability READ_ONLY boundary. Materialize a disposable copy that exactly reproduces the Run's current state: for REVIEWER replay the admitted candidate patch at `Approval.baselineCommit` via existing `prepareCandidateTestCopy`; for BUILDER/REMEDIATOR capture the live workspace Git-visible delta via existing `captureCandidate` against `HEAD = Approval.baselineCommit`, materialize it into a fresh baseline checkout, and verify regenerated patch hash/changed paths equal the capture. Run `proveWorkspaceEscapeConstraints` on source and copy, capture each declared `outputPaths` regular file into the Run evidence directory, read back and hash-verify before `discardCandidateTestCopy`.

**Required deletions/replacements.** No deletion of existing custody; extend the copy primitives with snapshot capture wiring, escape proof and output custody while preserving existing `prepareCandidateTestCopy`/`discardCandidateTestCopy` semantics and never capturing copy writes as candidate state.

**Test/validation surface and completion evidence.** Operation invocation runs exact argv/cwd/env/timeout through existing process custody; absent env refuses; REVIEWER copy and BUILDER/REMEDIATOR captured-edit copy both contain exact current state, leave source byte-identical, reject symlink escapes, and capture/hash declared outputs before discard; `bunx tsc --noEmit` clean; focused tests only when explicitly named and authorized.

### T5 — Coordinator operation execution, result, exclusion and recovery

**Objective and traceability.** Implement design Technical requirements/architecture §§4.2–4.3 and Contracts/state/data-flow changes §5.1 in the daemon execution owners.

**Production surface and module ownership.** `src/daemon/execution-turn.ts`, `src/daemon/validation.ts`, `src/daemon/execution.ts`, `src/daemon/execution-settlement.ts`, `src/daemon/runtime.ts`; existing coordinator transaction/orchestration and Run custody owners. Pure policy remains in T1; shell effects remain in T4. No parallel operation state model, event table or generic workflow controller.

- admit an `OPERATION_REQUESTED` terminal batch only through the existing provider-admission and signed-task/Approval/manifest re-check path; refuse unsigned/foreign/wrong-role/wrong-class requests before effect; preserve same-Run/provider-session continuation with `OPERATION_RESULT` as the next trigger; record a typed not-executed `OPERATION_RESULT` when an admitted request is refused before invocation;
- execute MUTATING operations in the exact Run workspace containing current edits or replayed candidate with HEAD at `Approval.baselineCommit`; execute READ_ONLY operations in the Requirement/design traceability disposable copy of the exact current state (REVIEWER admitted candidate replay; BUILDER/REMEDIATOR captured live-workspace delta); never reset to a clean baseline before an operation and never substitute baseline for uncommitted current edits;
- capture stdout/stderr and declared `outputPaths` as immutable evidence under the Run evidence directory, read back and hash-verify; append coordinator-only `OPERATION_RESULT` atomically carrying identity, classification, exit code or typed not-executed outcome and timing; nonzero exit is an observation, not automatic failure; classify a bound `observeOperationId` result only from its exact admitted exit code (`0` = `APPLIED`, `1` = `NOT_APPLIED`, every other exit code, timeout, cancellation, typed not-executed outcome or missing/unverified evidence = `UNAVAILABLE`), never from stdout/stderr;
- enforce at most one active MUTATING operation per `effectKey` across Runs with the Requirement/design traceability lifecycle and restart reconstruction from admitted `RunEvent` lineage; a conflicting request settles as a typed not-executed `OPERATION_RESULT` naming the competing request and never acquires ownership; an interrupted un-resulted request remains active and is retired only by its bound `observeOperationId` `OPERATION_RESULT` classified `APPLIED` or `NOT_APPLIED` on an exact later same-task/Approval Run lineage with hash-verified evidence; retain held keys when the observer result is `UNAVAILABLE` or proof is missing;
- require the bound `observeOperationId` before any further MUTATING operation after interruption/failure; an `APPLIED` observer result continues from observed state without re-applying the effect, a `NOT_APPLIED` result permits redoing the signed task only after that observation, and `UNAVAILABLE` or missing/failed observation/rollback holds or returns upstream with the exact reason; use `rollbackOperationId` only when signed (Requirement/design traceability recursion rule); replacement Runs start from fresh baseline and never assume lost uncommitted edits;
- before every REVIEWER provider turn, extend `reviewerInputs`/the reviewer prompt to render each exact admitted proof-event identity (`RunEventId`, `RunId`, tag, canonical payload and evidence) available on the authorized member lineage — the pre-review `GATE_PASSED` on the member reviewer Run for each bound GATE target, each admitted producer `OPERATION_RESULT` on the exact producer Run preceding its `CANDIDATE_STATE_RECORDED` cited by the member's `CANDIDATE_RECORDED`, and each admitted `OPERATION_RESULT` on the member or direct QA-linked reviewer Run — and offer exactly those event ids for `criterionProofCitations`; the reviewer requests any missing bound `READ_ONLY` operation via `OPERATION_REQUESTED` and continues to final `REVIEW_PASSED` only after its `OPERATION_RESULT` is admitted and offered; refuse unoffered, future, wrong-kind, lineage-mismatched or post-review-gate citations; the reviewer remains the semantic classifier;
- enforce zero automatic MUTATING retries, at most one automatic READ_ONLY retry within the same Run, and existing semantic-repair and checkpoint attempt bounds; re-check authority/ownership/freshness immediately before effect and after each awaited step.

**Required deletions/replacements.** Replace the no-operation/no-recovery behavior and absence of cross-Run effect exclusion with the pinned operation request/result lifecycle; preserve existing gate/checkpoint, candidate replay and evidence custody.

**Test/validation surface and completion evidence.** Terminal request admits/refuses per role/class/id; pre-invocation refusal records typed not-executed result with no active effectKey; workspace truth and same-session continuation hold; READ_ONLY copy (candidate and live-edit snapshot) and evidence read-back prevent source/candidate mutation; effectKey exclusion survives concurrent and restart scenarios and is retired only by an exact observer result classified `APPLIED` or `NOT_APPLIED` from exit `0`/`1`, while other exits/timeouts/typed not-executed/unverified evidence hold as `UNAVAILABLE`; replacement run re-observes and does not duplicate effect; reviewer proof-event input renders exact offered event identities and refuses unoffered/future/wrong-kind/lineage-mismatched/post-review-gate citations, with missing bound READ_ONLY operations completed before final `REVIEW_PASSED`; retry/observation refusals hold without new state model; `bunx tsc --noEmit` clean; focused tests only when explicitly named and authorized.

### T6 — Executable-proof QA settlement and no-op path

**Objective and traceability.** Implement design Contracts/state/data-flow changes §5.3 and the failure/compatibility consequences in Failure behavior and Compatibility/preservation.

**Production surface and module ownership.** `src/daemon/candidate-proof.ts`; existing QA proof/settlement decision owner. No duplicate proof logic or new settlement state model.

- verify GATE proof on the exact current member reviewer Run and OPERATION proof on the authorized member lineage (member or QA-linked REVIEWER Run for READ_ONLY replay; exact producer BUILDER/REMEDIATOR Run before its `CANDIDATE_STATE_RECORDED` for producer operations including MUTATING), using `criterionProofIsAdmitted` with the extended T1 pure predicates and no duplicate proof logic; historical tasks without `criterionProofs` retain their original §38 gate/reviewer proof requirements;
- remove the `TASK_ALREADY_SATISFIED` proof bypass: a mixed-round no-op member with non-empty `acceptanceRefs` has no fabricated candidate or reviewer path, so QA settlement returns unavailable proof and records `VERIFICATION_HELD` (`CANDIDATE_PROOF_UNAVAILABLE`) with exact member/obligation reason, never silently accepting the criterion;
- keep the Requirement/design traceability all-no-op resolution: all-no-op opens no Acceptance and completes at V1 with zero-diff proof; the mixed-round no-op hold remains pending existing human reanalysis/Return, never a synthetic proof, automatic transition, failure or candidate.

**Required deletions/replacements.** Remove the `TASK_ALREADY_SATISFIED` proof skip currently at `src/daemon/candidate-proof.ts:171–177`; replace it with the mixed-round unavailable-proof hold while preserving the all-no-op V1 completion path and no-op evidence-only behavior without `acceptanceRefs`.

**Test/validation surface and completion evidence.** GATE, producer-operation (including MUTATING) and QA-replay-operation citations verify only on their exact authorized member lineages; a no-op member with criteria in a mixed round holds as unavailable proof and cannot bypass or be accepted; all-no-op still completes at V1 without Acceptance and cannot open Acceptance; current review/gate evidence unchanged; `bunx tsc --noEmit` clean; focused tests only when explicitly named and authorized.

### T7 — Workbench presentation

**Objective and traceability.** Implement design Technical requirements/architecture §4.4 through existing read-only presentation surfaces.

**Production surface and module ownership.** `ui/src/run-event-presentation.ts`, `ui/src/ExecutionWorkspace.tsx`, `ui/src/SignoffReview.tsx`; existing browser presentation owner only. No new screen, aggregate, transport object, local status algebra or retry authority.

Render `OPERATION_REQUESTED` and `OPERATION_RESULT` and criterion proof citations through the existing Run-event/review presentation path. Show operation id, classification, requesting role, exit code, bounded evidence and result identity; render read-only.

**Required deletions/replacements.** No deletions; extend existing presentation surfaces only, with no reclassification or workflow authority.

**Test/validation surface and completion evidence.** Existing presentation surfaces render the new events/citations; UI never classifies/authorizes; `bun run format:check`, `bun run lint`, `bunx tsc --noEmit` and existing build gate clean; focused UI check only when explicitly named and authorized.

## Requirement/design traceability

Every formerly open decision is resolved here from existing canonical authority and current code. None is deferred. The first execution step codifies these pins into the canonical owners in order; T1–T7 then consume them. Any contradiction with a pin returns upstream rather than inventing semantics in code.

| Pin | Resolved decision | Authority / code basis |
|---|---|---|
| **AND semantics** | All targets in a `criterionProofs` binding are cumulative: every bound target must have current proof on the admitted member lineage. No target is discharged by another target's evidence. | §38.1: "independently prove actual current gate/reviewer evidence discharges the signed obligations, rather than inferring coverage from green labels"; §38.3: "all current independent obligations are discharged". |
| **Citation shape** | `criterionProofCitations` has one entry per signed criterion: `{ acceptanceRef, proofEventIds: readonly RunEventId[] }`, naming the exact `GATE_PASSED` / `OPERATION_RESULT` event for every bound target. Reuses existing `AuthorityRef`/`RunEventId` carriers; no DTO or registry. | Existing strict nested-value pattern `QaFindingAssessment` (§38.3); criterion-filtered observation (§38.1/§18); design Contracts/state/data-flow changes §5.2. |
| **`effectKey` lifecycle** | A non-conflicting admitted `OPERATION_REQUESTED` holds the key from that event until its exact coordinator-only `OPERATION_RESULT` is admitted. A conflicting request is refused before effect with a typed not-executed `OPERATION_RESULT` carrying the competing request identity and never acquires ownership; any pre-invocation refusal likewise records a typed not-executed `OPERATION_RESULT` with no effect. If the owning Run terminates with no result, the request remains active and blocks the `effectKey` until the operation's bound `observeOperationId` records its `OPERATION_RESULT` on an exact later same-task/Approval Run lineage, with read-back/hash-verified evidence; that observation result is the retirement proof. A terminal Run, `EXECUTION_CONTINUATION_FAILED` or another settlement annotation alone proves nothing and never retires the key. At most one active operation per `effectKey` across Runs. Restart reconstructs the active/retired set from admitted `RunEvent` lineage only; missing/unproved observation retains the exclusion. | Checkpoint request/result custody (`src/daemon/validation.ts::runCheckpointGate`); §21 physical-settlement and terminal-predecessor recovery; §38.3 immutable lineage; design Contracts/state/data-flow changes §5.1. |
| **Proof Run identity** | GATE proof = `GATE_PASSED` on the exact current member's reviewer Run (the candidate Run with its same-reviewer V0–V7 evidence) before its `CANDIDATE_RECORDED`. OPERATION proof = `OPERATION_RESULT` on an authorized Run of the exact admitted member lineage: (a) the member reviewer Run or direct QA-linked REVIEWER Run (whose `triggerEventId` is that member's exact `QA_REVIEW_REQUESTED`) for signed `READ_ONLY` reviewer operations; (b) the exact BUILDER/REMEDIATOR producer Run whose `CANDIDATE_STATE_RECORDED` is cited by the member's `CANDIDATE_RECORDED`, for signed operations allowed to that role including `MUTATING`, with the result preceding that `CANDIDATE_STATE_RECORDED`. A no-op BUILDER Run is never candidate or operation-proof lineage. Citations name exact event ids; lineage and evidence are verified, never inferred. | §38.1 unique latest admitted successful terminal Run; §38.3 queued `QA_REVIEW_REQUESTED` → direct REVIEWER replay with immutable trigger/contextHash; final-reviewer replay rule; design Contracts/state/data-flow changes §5.3. |
| **Mixed-round no-op** | All-no-op completes `COMPLETE / ALREADY_SATISFIED` at V1 with zero-diff proof and opens no Acceptance. A no-op is not a candidate-producing member: no fabricated `CANDIDATE_RECORDED`, reviewer Run or `QA_REVIEW_REQUESTED` is created. In a mixed round, a no-op member with non-empty signed `acceptanceRefs` has no lawful independent proof path, so its criterion proof is unavailable: QA settlement records `VERIFICATION_HELD` (`CANDIDATE_PROOF_UNAVAILABLE`) with exact member/obligation reason and QA/BLOCKED; it never silently skips proof or accepts the criterion. The hold remains pending the existing human recovery path — §38.2/§38.3 human `REANALYSIS_REQUESTED` (`CANDIDATE_PROOF_UNAVAILABLE`, or `NO_OP_CHALLENGE` where an unresolved no-op `REPORT` exists) or §11.1 human Return — with no automatic transition, fabricated failure or patch remediation of a nonexistent candidate. A no-op member with no signed `acceptanceRefs` retains evidence-only behavior. | §38.1 "No-op entries are evidence only; no fabricated candidate or acceptance action for all-no-op"; §38.2 `QA_REVIEW_REQUESTED` requires the exact current candidate-producing member and says a no-op defect returns upstream; §38.3 all-no-op remains terminal; V1 `TASK_ALREADY_SATISFIED`; `src/daemon/candidate-proof.ts:171–177`; design Contracts/state/data-flow changes §5.3. |
| **Rollback recursion** | A `rollbackOperationId` is itself MUTATING and must carry a valid `observeOperationId`; it MAY bind the same observation operation as the rolled-back operation because both observe the same `effectKey` boundary. No new rule or registry is introduced. | Design Contracts/state/data-flow changes §5.1 recovery bindings applied uniformly to every MUTATING operation; single canonical `effectKey` boundary. |
| **Signed trust classification** | Accepted, not a blocker: READ_ONLY/MUTATING is a signed trust classification enforced by admission and workspace isolation, not by effect inspection. Misclassification returns upstream at sign-off; no mechanical sandbox or effect-scanning is introduced. | `GW-DOC-OPENCODE-INTEGRATION-V1` §6 capability-envelope law (signed `scope` is the semantic authorization owner); design Contracts/state/data-flow changes §5.1. |
| **READ_ONLY copy boundary** | The disposable copy reproduces the exact Run workspace state at request admission. For REVIEWER it is the verified admitted candidate replay (fresh checkout at `Approval.baselineCommit` plus `CANDIDATE_STATE_RECORDED` patch via existing `prepareCandidateTestCopy`). For BUILDER/REMEDIATOR it is the live workspace's exact Git-visible delta captured by existing `captureCandidate` (HEAD still at baseline) and replayed into a fresh baseline checkout with regenerated patch hash/changed paths equal to the capture. Both source and materialized copy prove `proveWorkspaceEscapeConstraints`; `.git` is ordinary checkout metadata, not a provider-read capability; declared `outputPaths` files are copied into the Run evidence directory and read-back/hash-verified before `discardCandidateTestCopy`. The copy is disposable inspection material, never candidate state or delivery. Existing `prepareCandidateTestCopy`/`discardCandidateTestCopy` supply only replay/discard; T4 adds snapshot capture wiring, escape proof and output custody. | `src/shell/candidate-workspace.ts:21–65` (`captureCandidate`), `73–168` (`materializeStageInspectionWorkspace`, `proveWorkspaceEscapeConstraints`), `169–222` (`replayAndVerifyCandidate`, `prepareCandidateTestCopy`, `discardCandidateTestCopy`); §38.3 "disposable inspection material, not delivery"; design Technical requirements/architecture §4.2. |
| **Signed task-block carrier** | The additive optional `operationIds` and `criterionProofs` fields are carried identically on each signed `order-tasks` task definition (`SignedTaskDefinitionSchema`/`SignedTaskBlockSchema`) and on `ExecutionTask`; `materializeExecutionTasks` copies them into every materialized task and `reconstructExecutionTasksForApproval` reads them from the same verified PLAN bytes into the reconstructed task. Existing SQLite task row columns, queries and schema remain unchanged; no second task representation, migration or rewrite of signed blocks. | Design Contracts/state/data-flow changes §5.2; `src/core/contracts.ts:980–994,2138–2155`; `src/core/execution.ts:45–86`; `src/shell/sqlite.ts:1198–1264`. |
| **Bootstrap grandfathering (self-hosting)** | This WorkItem's own signed `order-tasks` block (T1–T7) is approved before T3 exists and omits `operationIds`/`criterionProofs`. It is expressly grandfathered under the historical original §38 semantics: never rewritten, never retroactively rejected, and granted no operation capability. New sign-off admitted under the extended grammar still rejects tasks with `acceptanceRefs` lacking complete resolvable proof bindings. | Design Contracts/state/data-flow changes §5.2 and Compatibility/preservation; `GW-DOC-CANONICAL-CONTRACTS-V4` §38 historical evidence; transition boundary is T3's admission implementation on the already-signed bootstrap Approval. |
| **Reviewer proof-event visibility** | Before every REVIEWER provider turn, the coordinator renders in existing reviewer input the exact admitted proof-event identities (`RunEventId`, `RunId`, tag, canonical payload/evidence) available on the authorized member lineage: pre-review `GATE_PASSED` on the exact member reviewer Run for each bound GATE target; admitted producer `OPERATION_RESULT` on the exact producer Run preceding its `CANDIDATE_STATE_RECORDED` cited by the member's `CANDIDATE_RECORDED`; and admitted `OPERATION_RESULT` on the member or direct QA-linked reviewer Run. The provider projection offers exactly those event ids for `criterionProofCitations`; where a bound `READ_ONLY` operation lacks an admitted result, the reviewer requests it via `OPERATION_REQUESTED` and emits final `REVIEW_PASSED` only after its `OPERATION_RESULT` is admitted and offered. Unoffered, future, wrong-kind, foreign or lineage-mismatched citations are refused; post-review V5/V7 `GATE_PASSED` cannot be cited by the earlier `REVIEW_PASSED`. | Design Technical requirements/architecture §4.1 and Contracts/state/data-flow changes §5.2–§5.3; `GW-DOC-CANONICAL-CONTRACTS-V4` §38.1/§38.3; `src/daemon/execution-turn.ts:809–836,898–1135`; `src/core/provider-contract.ts`. |
| **Observer-result classification** | A bound `observeOperationId` `READ_ONLY` operation's exact admitted `OPERATION_RESULT` is classified only from its exit code: exit `0` = `APPLIED`, exit `1` = `NOT_APPLIED`; every other exit code, timeout, cancellation, typed not-executed outcome or missing/unverified evidence = `UNAVAILABLE`. The coordinator never infers the distinction from stdout/stderr prose or ordinary gate success. `APPLIED` avoids re-application; `NOT_APPLIED` permits redo after the observation; `UNAVAILABLE` holds/returns upstream and retains the `effectKey`; only `APPLIED`/`NOT_APPLIED` retires it. The observer argv is signed to this fixed exit-code contract; no new result field or table. | Design Technical requirements/architecture §§4.2–4.3 and Contracts/state/data-flow changes §5.1; `GW-DOC-CANONICAL-CONTRACTS-V4` §21; `src/daemon/validation.ts:250–274` custody pattern. |

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Canonical owner changes are prerequisites, in order: P6 `GW-DOC-CANONICAL-CONTRACTS-V4` grammar/events/proof consequence → P4 `GW-DOC-EXECUTION-CONTROL-PLANE`, `GW-DOC-OPENCODE-INTEGRATION-V1`, `GW-DOC-TECHNICAL-ARCHITECTURE-V4`, `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2` execution/role/recovery/presentation → P3 `GW-DOC-VALIDATION-STANDARD-V1`, `GW-DOC-WORK-LIFECYCLE-V3` proof/no-op consequences. No code task starts ahead of that codification.

Reuse verbatim the existing owners:

- `VerificationSchema`/`ProjectManifestSchema` grammar and array-form process custody (`src/core/contracts.ts`, `src/shell/process.ts::runProcess` / `runVerificationGate`);
- provider terminal-action admission/projection (`src/core/provider-contract.ts::roleProviderTags`, `admittedGateIds`, runtime tag/id rejection);
- candidate replay, live-state snapshot and disposable copy (`src/shell/candidate-workspace.ts::captureCandidate` / `proveWorkspaceEscapeConstraints` / `prepareCandidateTestCopy` / `discardCandidateTestCopy`);
- Run workspace execution/evidence custody (`src/daemon/validation.ts`), signed task validation (`src/daemon/approval-authority.ts`), criterion resolver (`src/core/execution.ts`);
- checkpoint request/result same-Run/session continuation (`src/daemon/execution-turn.ts`), reviewer V3/V5/V7 gates;
- `RunEvent`/`EvidenceRef` carriage and immutable evidence directory;
- Workbench Run-event/review presentation (`ui/src/run-event-presentation.ts`, `ui/src/ExecutionWorkspace.tsx`, `ui/src/SignoffReview.tsx`).

Non-goals and prohibitions: no new process runner, sandbox, DTO, event table, parallel operation state model, generic workflow controller, or provider shell permission; no OpenCode permission-profile change; no implicit sibling merge, second checkout/worktree, or automatic delivery; no whole-suite or certification campaign; no test creation authorized by this plan alone.

Module/boundary responsibility stays with existing owners: pure grammar/admission/derivation in `src/core`, signed-task and stage-authoring admission in `src/daemon`, process/replay/disposable-copy effects in `src/shell`, transactions/orchestration in the coordinator/daemon, read-only presentation in `ui/src`; dependency direction remains acyclic and lower owners never import orchestration consumers. A minimal same-layer physical split required solely to preserve an already-approved responsibility/effect boundary is an architecture-preserving implementation necessity and needs no new plan task. Any split or new module that would change semantic ownership, public contracts, state semantics, effect boundaries, dependency direction or authorized behavior is a stop condition returning to DESIGN/PLAN under `GW-DOC-MINIMUM-CHANGE-V1` and `GW-DOC-TECHNICAL-ARCHITECTURE-V4`.

Architecture-feedback checkpoints reuse the project's existing fitness gates and are implementation feedback, not lifecycle stages or substitutes for V3/V5/V7 evidence:

- before T1: verify the P6 → P4 → P3 owner codification matches every pin and is free of contradiction;
- within T1 after grammar/schema edits and before pure-policy edits, within T4 after the process helper and before copy-boundary edits, and within T5 after admission/workspace execution and before effect-key/recovery edits: strict compilation plus semantic boundary/dependency review confirms the new step stays in the approved layer and preserves the effect boundary; a failure stops rather than proceeding on an assumed boundary;
- before each task handoff: `bunx tsc --noEmit` clean and changed files stay inside the task's forecast scope/changeSurface; the integration coordinator audits the joined diff before staging/committing.

## Expected production and test/validation surface

No new production module is expected. Minimal same-layer physical decomposition is permitted only as stated above.

| Task | Expected production surface | Owner/effect boundary |
|---|---|---|
| T1 | `src/core/contracts.ts`, `src/core/execution.ts` | P6 grammar plus pure core policy; no effects. |
| T2 | `src/core/provider-contract.ts` | Existing provider terminal-action admission/projection; no permission or effect change. |
| T3 | `src/daemon/approval-authority.ts`, `src/daemon/stage-prompt.ts`, `src/shell/sqlite.ts` | Signed-task admission, stage-authoring prompts and signed-PLAN task reconstruction; no effects. |
| T4 | `src/shell/process.ts`, `src/shell/candidate-workspace.ts` | Existing process custody and disposable-copy effects; never candidate-state owner. |
| T5 | `src/daemon/execution-turn.ts`, `src/daemon/validation.ts`, `src/daemon/execution.ts`, `src/daemon/execution-settlement.ts`, `src/daemon/runtime.ts` | Coordinator transactions/orchestration and effect custody; sole owner of operation result/effect-key transitions. |
| T6 | `src/daemon/candidate-proof.ts` | QA proof/settlement decision; no event emission. |
| T7 | `ui/src/run-event-presentation.ts`, `ui/src/ExecutionWorkspace.tsx`, `ui/src/SignoffReview.tsx` | Read-only presentation; no workflow authority. |

Proposed focused test/validation targets (only after an explicit current prompt names the exact test and target behavior, and only within the literal-oracle and 25-line function / 150-line file / two-small-helper limits of `GW-DOC-VALIDATION-STANDARD` §6.1):

| Verification item | Target |
|---|---|
| schema/refusal, criterionProofs AND, citation cardinality, historical compatibility | `tests/operations-contract.test.ts` |
| provider role/tag/id/class projection and one-terminal-action | `tests/operations-provider.test.ts` |
| signoff/PLAN/R3 rejection and sufficiency | `tests/operations-signoff.test.ts` |
| workspace truth, review and live-edit READ_ONLY copies unchanged, escape proof, evidence before discard, env-value non-persistence | `tests/operations-execution.test.ts` |
| effectKey concurrent/restart exclusion and observation-only retirement, re-observation before mutation, retry bounds, nonzero observation | `tests/operations-recovery.test.ts` |
| QA proof/settlement, producer-operation lineage, mixed no-op unavailable-proof hold for human reanalysis/Return, all-no-op unchanged | `tests/operations-qa-proof.test.ts` |
| Workbench event/citation read-only rendering | existing Run-event presentation verification / focused UI check |

## Required deletions/replacements

- Replace structural gate-ID-only criterion proof in `src/core/execution.ts` (`assertCriterionVerificationSufficiency`, `criterionProofIsAdmitted`) with complete signed `criterionProofs` bindings, cumulative AND semantics and exact lineage proof admission; retain gate validation and historical semantics for tasks without the field.
- Remove the `TASK_ALREADY_SATISFIED` proof bypass in `src/daemon/candidate-proof.ts` for mixed-round criteria-bearing no-op members; replace it with unavailable-proof `VERIFICATION_HELD` pending human reanalysis/Return, preserving all-no-op V1 completion and evidence-only behavior without `acceptanceRefs`.
- Replace the absence of coordinator operation execution/recovery/effect exclusion with the additive operation request/result lifecycle, disposable-copy READ_ONLY execution, observation-retired `effectKey` exclusion and bounded retry; keep existing gate/checkpoint, candidate replay and process custody unchanged.
- Supersede and do not retain the prior ordered-checkpoint/all-gates-passed draft model, which conflicts with `GW-DOC-EXECUTION-CONTROL-PLANE` §12.2.
- No production file or module deletion, no OpenCode permission removal or broadening, no new sandbox/DTO/event table/registry, and no second manifest version or migration.

## Completion evidence

- P6 → P4 → P3 owner codification completed first and verified against every Requirement/design traceability pin; no pin deferred or contradicted.
- T1–T7 completed in dependency order with each task's acceptance proof and module/effect boundary satisfied; strict compilation and bounded checks clean.
- Focused tests establish every design Validation obligations item only when explicitly named and authorized; existing compatibility/all-no-op/gate/checkpoint behavior remains proven.
- Minimum-sufficient diff within signed scope/changeSurface; compiler-resolved dependency review and independent semantic review confirm no new semantic owner, unauthorized change or bloat.
- No temporary workflow/scaffolding remains; integration coordinator stages/commits only the audited authorized paths on `release/v0.6.0`.
- A missing or contradicted pin, uncodified owner delta, architecture-boundary breach or unverified proof item blocks completion; it is never satisfied by prose or a waived check.

## Minimum-change forecast

- **Production files/symbols:** additive changes in the 17 existing production files listed in Expected production and test/validation surface; no new production module expected, subject only to the minimal same-layer boundary-preserving variance rule.
- **Schema/state/data flow:** additive optional manifest `operations`; additive optional task-definition and `ExecutionTask.operationIds`/`criterionProofs` carried through the signed `order-tasks` block, `materializeExecutionTasks` and `reconstructExecutionTasksForApproval`; additive `OPERATION_REQUESTED`/`OPERATION_RESULT` payloads and `REVIEW_PASSED.criterionProofCitations`; existing SQLite task row columns, no new SQLite table, migration, second manifest version, parallel state model or rewrite of stored `Approval` bytes. The bootstrap WorkItem's own signed block without the fields remains valid under original semantics.
- **Dependencies/configuration:** no new package, dependency, configuration format or provider shell permission; `inheritEnv` resolves names only from the daemon runtime environment without persisting values.
- **Documentation/contracts:** pinned P6/P4/P3 canonical owner documents updated in codification order; this WorkItem design/plan updated for consistency; `CHANGELOG.md` updated under `[Unreleased]` for repository delivery.
- **Verification changes:** no existing test edits unless explicitly authorized; focused test files only when named by a later prompt; otherwise existing fast repository checks only.
- This is a forecast, not a numeric LOC cap. A materially larger or semantically different required surface stops and returns through DESIGN/PLAN rather than silently expanding scope.

## Verification contract

The verification contract proves the five `GW-DOC-SPECIFICATION-STANDARD-V2` §S10 obligations:

| S10 obligation | Proof contract |
|---|---|
| Requested behavior now holds | T1–T7 acceptance proofs and, when separately named/authorized, focused targets in Expected production and test/validation surface. |
| Prior required behavior still holds | Historical encodings/compatibility, all-no-op V1 completion, no-op-without-acceptanceRefs evidence-only behavior, unchanged gate/checkpoint/replay/process custody and approval-closure isolation; strict compilation/lint/format and existing fast smoke. |
| Architecture/governance constraints still hold | Strict compilation, compiler-resolved dependency review and independent semantic review of module responsibility/effect direction under `GW-DOC-TECHNICAL-ARCHITECTURE-V4`; no unauthorized owner/module/dependency. |
| Diff contains no unauthorized change | Integration diff audit against signed scope/changeSurface and the forecast; no temporary workflow remains; format/lint/typecheck clean. |
| Minimum-sufficient implementation | Forecast surface not exceeded; additive reuse of existing owners, no speculative abstraction, dead code or parallel representation. |

Bounded repository checks: `bun run format:check`, `bun run lint`, `bunx tsc --noEmit`; existing fast smoke only. No whole suite, joined regression, certification inventory or new harness. These are implementation-plan verification requirements, not authority to edit tests or run a campaign. Per `GW-DOC-AGENT-OPERATING-RULES`, creating or editing a test requires an explicit current prompt naming the exact test and target behavior; otherwise proof remains unverified and is reported as a limitation, not claimed PASS.

## Canonical order-tasks block

```order-tasks
{
  "version": 1,
  "tasks": [
    {
      "id": "T1",
      "objective": "Add the additive P6 operation/proof grammar (signed order-tasks carrier operationIds/criterionProofs, outputPaths, typed not-executed result) and pure core policy for signed operations, criterion proof bindings/citations with offered-event membership, observer exit-code classification, producer/QA-replay proof lineage, effect-key exclusion and observation-only retirement, recovery bindings, materializeExecutionTasks field copy and mixed-round no-op proof unavailability without new event tables, DTOs or runners.",
      "dependsOn": [],
      "scope": ["src/core/**"],
      "exclusions": [],
      "acceptanceRefs": ["GW-DOC-CANONICAL-CONTRACTS-V4", "GW-DOC-VALIDATION-STANDARD-V1"],
      "changeSurface": ["src/core/contracts.ts", "src/core/execution.ts"],
      "gateIds": ["typecheck"],
      "authorityRefs": ["GW-DOC-CANONICAL-CONTRACTS-V4", "GW-DOC-TECHNICAL-ARCHITECTURE-V4", "GW-DOC-VALIDATION-STANDARD-V1"],
      "concernIds": ["core"]
    },
    {
      "id": "T2",
      "objective": "Add OPERATION_REQUESTED to the existing provider terminal-action allowlist and projection with admittedOperationIds and role-class narrowing, rejecting unsigned, foreign and wrong-class requests without adding any OpenCode tool or permission.",
      "dependsOn": ["T1"],
      "scope": ["src/core/**"],
      "exclusions": [],
      "acceptanceRefs": ["GW-DOC-CANONICAL-CONTRACTS-V4", "GW-DOC-OPENCODE-INTEGRATION-V1"],
      "changeSurface": ["src/core/provider-contract.ts"],
      "gateIds": ["typecheck"],
      "authorityRefs": ["GW-DOC-CANONICAL-CONTRACTS-V4", "GW-DOC-OPENCODE-INTEGRATION-V1", "GW-DOC-TECHNICAL-ARCHITECTURE-V4"],
      "concernIds": ["core"]
    },
    {
      "id": "T3",
      "objective": "Extend signed-task validation, signed-PLAN task reconstruction and PLAN/R3 admission/prompts so operationIds and criterionProofs resolve from the signed order-tasks block against the exact Approval closure and reconstruct through existing SQLite columns, implementation/validation/recovery capability is declared before sign-off, prose-only proof and mixed-round no-op criterion reliance are rejected, and historical tasks including the bootstrap T1-T7 block remain compatible without new capability.",
      "dependsOn": ["T1"],
      "scope": ["src/daemon/**", "src/shell/sqlite.ts"],
      "exclusions": [],
      "acceptanceRefs": ["GW-DOC-SPECIFICATION-STANDARD-V2", "GW-DOC-CANONICAL-CONTRACTS-V4"],
      "changeSurface": ["src/daemon/approval-authority.ts", "src/daemon/stage-prompt.ts", "src/shell/sqlite.ts"],
      "gateIds": ["typecheck"],
      "authorityRefs": ["GW-DOC-SPECIFICATION-STANDARD-V2", "GW-DOC-CANONICAL-CONTRACTS-V4", "GW-DOC-WORK-LIFECYCLE-V3"],
      "concernIds": ["daemon", "shell"]
    },
    {
      "id": "T4",
      "objective": "Add the shell invocation path reusing existing array-form process custody with inheritEnv names and no value persistence, and apply the pinned READ_ONLY copy boundary for both admitted-candidate and live-workspace snapshots with escape proof and declared output capture/hash before discard.",
      "dependsOn": ["T1"],
      "scope": ["src/shell/**"],
      "exclusions": [],
      "acceptanceRefs": ["GW-DOC-TECHNICAL-ARCHITECTURE-V4", "GW-DOC-CANONICAL-CONTRACTS-V4"],
      "changeSurface": ["src/shell/process.ts", "src/shell/candidate-workspace.ts"],
      "gateIds": ["typecheck"],
      "authorityRefs": ["GW-DOC-TECHNICAL-ARCHITECTURE-V4", "GW-DOC-CANONICAL-CONTRACTS-V4", "GW-DOC-EXECUTION-CONTROL-PLANE"],
      "concernIds": ["shell"]
    },
    {
      "id": "T5",
      "objective": "Implement coordinator admission and execution of signed operations: exact workspace/current state, snapshot and candidate READ_ONLY copies, immutable evidence and outputPaths capture, coordinator-only atomic result including typed not-executed refusal, same-Run/session continuation, effectKey cross-Run exclusion with observer exit-code classification (0 APPLIED, 1 NOT_APPLIED, all else UNAVAILABLE) and observation-only retirement after interruption, restart reconstruction, manifest-bound re-observation/rollback recovery, fresh restart, bounded retries, and reviewer proof-event input offering exact admitted proof event identities for criterionProofCitations before final REVIEW_PASSED.",
      "dependsOn": ["T1", "T2", "T3", "T4"],
      "scope": ["src/daemon/**"],
      "exclusions": [],
      "acceptanceRefs": ["GW-DOC-EXECUTION-CONTROL-PLANE", "GW-DOC-CANONICAL-CONTRACTS-V4", "GW-FR-003-DURABLE-BOUNDED-EXECUTION"],
      "changeSurface": ["src/daemon/execution-turn.ts", "src/daemon/validation.ts", "src/daemon/execution.ts", "src/daemon/execution-settlement.ts", "src/daemon/runtime.ts"],
      "gateIds": ["typecheck"],
      "authorityRefs": ["GW-DOC-EXECUTION-CONTROL-PLANE", "GW-DOC-CANONICAL-CONTRACTS-V4", "GW-DOC-OPENCODE-INTEGRATION-V1", "GW-DOC-TECHNICAL-ARCHITECTURE-V4"],
      "concernIds": ["daemon"]
    },
    {
      "id": "T6",
      "objective": "Require current executable proof for every signed acceptance criterion under the pinned gate/producer-operation/QA-replay proof lineage, remove the no-op proof bypass by holding mixed-round criteria-bearing no-op members as CANDIDATE_PROOF_UNAVAILABLE pending human reanalysis/Return, preserve the all-no-op V1 completion rule and never fabricate a no-op candidate or reviewer pass.",
      "dependsOn": ["T1", "T5"],
      "scope": ["src/daemon/**"],
      "exclusions": [],
      "acceptanceRefs": ["GW-DOC-VALIDATION-STANDARD-V1", "GW-DOC-WORK-LIFECYCLE-V3", "GW-FR-004-INDEPENDENT-VALIDATION"],
      "changeSurface": ["src/daemon/candidate-proof.ts"],
      "gateIds": ["typecheck"],
      "authorityRefs": ["GW-DOC-VALIDATION-STANDARD-V1", "GW-DOC-WORK-LIFECYCLE-V3", "GW-DOC-CANONICAL-CONTRACTS-V4"],
      "concernIds": ["daemon"]
    },
    {
      "id": "T7",
      "objective": "Render operation request/result events and criterion proof citations read-only through the existing Workbench Run-event/review presentation with no new screen, DTO, workflow state or retry authority.",
      "dependsOn": ["T1", "T5", "T6"],
      "scope": ["ui/src/**"],
      "exclusions": [],
      "acceptanceRefs": ["GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2", "GW-DOC-WORKBENCH-UX-V2"],
      "changeSurface": ["ui/src/run-event-presentation.ts", "ui/src/ExecutionWorkspace.tsx", "ui/src/SignoffReview.tsx"],
      "gateIds": ["typecheck", "build"],
      "authorityRefs": ["GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2", "GW-DOC-WORKBENCH-UX-V2", "GW-DOC-TECHNICAL-ARCHITECTURE-V4"],
      "concernIds": ["ui"]
    }
  ]
}
```
