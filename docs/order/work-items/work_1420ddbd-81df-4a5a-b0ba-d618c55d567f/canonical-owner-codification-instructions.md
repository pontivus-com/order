# Canonical owner codification — instruction to the documentation agent

> **Completed and amended.** The canonical owners were codified in P6 → P4 → P3 order, then amended to the lean restart-safe profile: observer and `effectKey` required only for shared/external mutations, automatic re-observation or fresh-baseline replay after interruption, evidence-only no-op completion, and flat proof citations. This document is retained as the record of that work.

## Purpose

Make the canonical owners current so the implementation plan for autonomous post-signoff operations can actually start. Today the plan and design are ready, but the rules they depend on are not in the canonical documents. Code written before these edits would be inventing rules below their owner, which `AGENTS.md` forbids.

**This job is documentation only.** Do not change production code, tests, configuration, or `pontivus-order.toml`. Do not write or run tests.

## Source of truth

Read these two WorkItem documents first and treat them as the specification you are codifying:

- `docs/order/work-items/work_1420ddbd-81df-4a5a-b0ba-d618c55d567f/solution-design.md` — sections 4.1–4.4 and 5.1–5.3.
- `docs/order/work-items/work_1420ddbd-81df-4a5a-b0ba-d618c55d567f/implementation-plan.md` — section "Requirement/design traceability" (all resolved pins, including the signed task-block carrier, bootstrap grandfathering, reviewer proof-event visibility and observer-result classification) and "Module ownership/decomposition constraints".

Resolve every document path through root `pontivus-order.toml [refs]`. Do not guess paths. The owners you must edit are:

| Layer | Canonical document | Ref |
|---|---|---|
| P6 | `docs/contracts/canonical-contracts.md` | `GW-DOC-CANONICAL-CONTRACTS-V4` |
| P4 | `docs/architecture/execution-control-plane.md` | `GW-DOC-EXECUTION-CONTROL-PLANE` |
| P4 | `docs/architecture/opencode-integration.md` | `GW-DOC-OPENCODE-INTEGRATION-V1` |
| P4 | `docs/architecture/technical-architecture.md` | `GW-DOC-TECHNICAL-ARCHITECTURE-V4` |
| P4 | `docs/architecture/workbench.md` | `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2` |
| P3 | `docs/requirements/validation-standard.md` | `GW-DOC-VALIDATION-STANDARD-V1` |
| P3 | `docs/requirements/work-lifecycle.md` | `GW-DOC-WORK-LIFECYCLE-V3` |

## Mandatory working rules

- Work in the existing checkout of `release/v0.6.0`. No worktree, second clone, detached checkout or delegation to another checkout.
- Resolve the branch HEAD before editing. Never push to `master`; never force-push or rewrite history.
- Follow **Read → Apply → Edit → Audit diff → Commit** for the whole change set, as required by `AGENTS.md`.
  - **Read:** pin HEAD, read the complete affected documents and dependent references at that revision. Preserve original bytes and protected history.
  - **Apply:** identify the owning passage for each decision. Put each rule at its canonical owner. Dependent documents keep only their local consequence plus a reference to the owner.
  - **Edit:** manual, exact, unique-anchor direct patches. No scripts or bulk transformations. Re-read and resolve any anchor that is absent or ambiguous. Rewrite passages concisely; do not append corrective notes or duplicate meaning. Remove superseded text, preserve unrelated content.
  - **Audit:** compare the entire staged change set against pinned originals. Check actual paths, exact replacements, semantic preservation, canonical ownership, reference integrity, contradictions, scope and completeness. Read affected documents together. Correct and re-audit any defect.
  - **Commit:** one coherent commit for the audited set, then read back the committed tree and diff.
- Use canonical identifiers throughout. Do not copy owner wording into this WorkItem or create a second specification. A new concern belongs at one canonical owner, cited by identifier.
- Keep all additions **additive and backward-compatible**. Existing manifests, signed tasks and `REVIEW_PASSED` events without the new fields must keep their original meaning. No second manifest version, no migration, no rewrite of stored `Approval` bytes.
- The bootstrap WorkItem's own signed `order-tasks` block (T1–T7), admitted before the extended grammar exists and omitting `operationIds`/`criterionProofs`, is expressly grandfathered under historical original §38 semantics: it must be neither rewritten nor retroactively rejected and gains no operation capability. New sign-off under the extended grammar applies the rejection rule only to newly admitted tasks; historical tasks remain valid.
- Do not touch these pre-existing uncommitted files — they belong to the user and are not part of this change set:
  - `src/core/stage-admission.ts`, `src/core/workflow-observation.ts`, `ui/src/ReadinessWorkspace.tsx`, `ui/src/WorkItemWorkspace.tsx`.
- If repository delivery rules require it, add a `[Unreleased]` entry to `CHANGELOG.md` recording the documentation change. Follow the governing delivery document; do not invent release semantics.

## Edit order and exact content

### Step 1 — P6: `docs/contracts/canonical-contracts.md`

Add the grammar and invariants at their existing owners. Every item below is already decided; do not reinterpret it.

1. **Manifest `[operations.<operationId>]`** — optional record with:
   - `argv` (non-empty array-form strings only; no shell/command/script/interpolation field), `cwd`, `timeoutSeconds`, `inheritEnv` (names only, resolved from the daemon runtime environment; values never written to manifest, events, prompts or evidence), `outputPaths` (optional unique repository-relative regular-file paths copied to Run evidence), `materialRefs` (freshness/evidence only, not an effect boundary), `classification` (`READ_ONLY` | `MUTATING`), `effectKey` (required only for shared/external mutation), `observeOperationId` and optional `rollbackOperationId`.
   - `READ_ONLY` means no mutation of shared/external state or canonical candidate state; writes only inside a disposable copy. `MUTATING` may change the Run working tree or external state. This is a **signed trust classification, not a runtime sandbox**; enforcement is by admission and workspace isolation, and misclassification returns upstream at sign-off.
   - Every `MUTATING` operation needs a manifest-resolved `READ_ONLY` `observeOperationId` that distinguishes applied from not-applied state, or it is not signable. Its signed contract maps exact `OPERATION_RESULT` exit `0` to `APPLIED`, exact exit `1` to `NOT_APPLIED`, and every other exit code, timeout, cancellation, typed not-executed outcome or missing/unverified evidence to `UNAVAILABLE`; the coordinator classifies only from the admitted canonical exit code and never parses stdout/stderr. An observer whose signed command cannot realize the fixed `0`/`1` distinction is not signable. `rollbackOperationId`, if present, is `MUTATING` and must also satisfy the observation rule; it may bind the same observation operation.
   - `effectKey`: at most one active `MUTATING` operation per key across Runs. A non-conflicting admitted `OPERATION_REQUESTED` holds the key until its exact `OPERATION_RESULT`. Conflicts and pre-invocation refusals settle as a typed not-executed `OPERATION_RESULT` naming the competing request, with no effect and no key ownership. A terminal Run alone never retires the key; retirement proof is the bound `observeOperationId`'s `OPERATION_RESULT` classified `APPLIED` or `NOT_APPLIED` on a later exact same-task/Approval Run lineage with read-back/hash-verified evidence. `UNAVAILABLE` or missing/unproved observation keeps the exclusion; restart reconstructs active/retired state from admitted `RunEvent` lineage only.
   - Additive with empty default; no second manifest version or migration.

2. **Signed task** — additive optional `operationIds` (unique, default empty) and `criterionProofs` carried identically on each signed `order-tasks` task definition (`SignedTaskDefinitionSchema`/`SignedTaskBlockSchema`) and on `ExecutionTask`; `materializeExecutionTasks` copies them into materialized tasks and signed-PLAN task reconstruction (`reconstructExecutionTasksForApproval`) reads them from verified PLAN bytes, while existing SQLite task row columns stay unchanged with no migration or second representation. `criterionProofs` has exactly one entry per signed `acceptanceRef`; each entry names one or more targets `{ kind: "GATE" | "OPERATION", id }`; every id must be in the task's signed `gateIds` / `operationIds` and resolve from the exact `Approval` closure. All targets are **cumulative (AND)**. New sign-off under the extended grammar rejects any task with `acceptanceRefs` lacking complete resolvable bindings. Historical tasks without the fields, including the bootstrap WorkItem's own signed T1–T7 block admitted before this grammar, keep their original meaning and gain no operation capability; they are neither rewritten nor retroactively rejected.

3. **Events** — additive `OPERATION_REQUESTED` as a provider-emittable terminal `RunEventPayload`, admitted like `GATE_CHECKPOINT_REQUESTED` via the role-tag allowlist and output projection with `admittedOperationIds`, role/classification narrowing, and at most one terminal action per turn; runtime decode rejects unadmitted tags/ids. Additive, coordinator-only `OPERATION_RESULT` carrying request/operation identity, classification, exit code or typed not-executed outcome, immutable evidence identities and timing; one result per admitted request.

4. **`REVIEW_PASSED.criterionProofCitations` and reviewer proof-event input** — additive citations: one citation per signed criterion as `{ acceptanceRef, proofEventIds: readonly RunEventId[] }`, naming the exact proof event for every bound target. Before every REVIEWER provider turn the coordinator renders in existing reviewer input the exact admitted proof-event identities (`RunEventId`, `RunId`, tag, canonical payload and evidence) available on the authorized member lineage — pre-review `GATE_PASSED` on the exact member reviewer Run for each bound GATE target; admitted producer `OPERATION_RESULT` on the exact producer Run preceding its `CANDIDATE_STATE_RECORDED` cited by the member's `CANDIDATE_RECORDED`; and admitted `OPERATION_RESULT` on the member or direct QA-linked reviewer Run — and offers exactly those event ids for citation. Where a bound `READ_ONLY` operation lacks an admitted result, the reviewer requests it via `OPERATION_REQUESTED` and emits final `REVIEW_PASSED` only after its `OPERATION_RESULT` is admitted and offered. The reviewer classifies semantics; the coordinator mechanically checks that each cited event was offered for that criterion, is the exact bound kind/id, belongs to the authorized current member lineage and carries immutable read-back/hash-verified evidence. Unoffered, future, wrong-kind, foreign or lineage-mismatched citations are refused; post-review V5/V7 `GATE_PASSED` is not yet admitted and cannot be cited by the earlier `REVIEW_PASSED`. Historical `REVIEW_PASSED` events without citations stay valid.

5. **§38 proof admission** — for extended-grammar tasks: each bound gate needs `GATE_PASSED` with non-empty immutable evidence on the exact current member's reviewer Run before `CANDIDATE_RECORDED`; each bound operation needs `OPERATION_RESULT` with verified evidence on the authorized lineage — reviewer `READ_ONLY` operations on the member reviewer Run or the QA-linked REVIEWER Run triggered by that member's exact `QA_REVIEW_REQUESTED`, and producer operations (including `MUTATING`) on the exact BUILDER/REMEDIATOR Run whose `CANDIDATE_STATE_RECORDED` the member cites, with the result before that state record. A no-op BUILDER Run is never proof lineage. No success is inferred from exit code.

6. **No-op consequence** — a no-op member is evidence-only in every round: it completes at V1 with `COMPLETE / ALREADY_SATISFIED`, zero-diff proof and existing gate/reviewer evidence, whether or not it carries `acceptanceRefs`. All-no-op opens no Acceptance. No human hold, reanalysis, fabricated candidate, reviewer Run, proof, failure or automatic transition is introduced.

7. **§21 recovery consequence** — after interruption or failure, no further `MUTATING` operation until the bound `observeOperationId` runs and its `OPERATION_RESULT` is admitted. Classify only from the exact admitted exit code: `0` = `APPLIED`, `1` = `NOT_APPLIED`, anything else/timeout/cancellation/typed not-executed/missing-or-unverified = `UNAVAILABLE`. An `APPLIED` result continues from observed state without re-applying; `NOT_APPLIED` permits redoing the signed task only after that observation; `UNAVAILABLE` holds or returns upstream with the exact reason and retains the `effectKey`; only `APPLIED` or `NOT_APPLIED` retires it. Replacement Runs start from a fresh baseline and assume no lost uncommitted edits; no provider-invented recovery command is admitted.

### Step 2 — P4 `execution-control-plane.md`, `opencode-integration.md`, `technical-architecture.md`, `workbench.md`

- **execution-control-plane §§6/12:** operations are coordinator-executed work commands, distinct from gates and checkpoints; a checkpoint never substitutes for V3/V5/V7. Operations run in the exact Run workspace holding current edits or replayed candidate with `HEAD` at the Approval baseline — never reset to clean baseline. `READ_ONLY` runs in a disposable copy reproducing that exact state (REVIEWER: candidate replay; BUILDER/REMEDIATOR: captured live Git-visible delta); outputs are captured and hash-verified before discard; the copy never becomes candidate state. `MUTATING` runs in the exact workspace under `effectKey` exclusion. Every admitted request gets a result; nonzero exit is an observation; no automatic mutating retry; at most one automatic read-only retry per Run. Recovery continues through the bound observation under the fixed `0`=`APPLIED`/`1`=`NOT_APPLIED`/other=`UNAVAILABLE` exit-code classification and §21 custody; `UNAVAILABLE` retains the `effectKey`, only `APPLIED`/`NOT_APPLIED` retires it, and the coordinator never parses stdout/stderr for classification. Before every REVIEWER turn the coordinator offers exact admitted proof-event identities in existing reviewer input for citation.
- **opencode-integration §6:** operations are admitted through the provider-event contract, not an OpenCode shell tool. OpenCode permission profiles do not change. BUILDER/REMEDIATOR may request signed operations of either class; REVIEWER only signed `READ_ONLY`, requests any missing bound `READ_ONLY` operation via `OPERATION_REQUESTED` before final `REVIEW_PASSED`, receives exact admitted proof-event identities in reviewer input, and cites offered event ids in `criterionProofCitations`; STAGE and format-repair none. MCP/skill trust decisions are unchanged and cannot bypass classification.
- **technical-architecture:** assign responsibility without new semantic owners — pure grammar/admission/derivation in core, process and disposable-copy effects in shell, transactions/orchestration in daemon, read-only presentation in UI. Keep the graph acyclic; no DTO, service/repository/controller, generic workflow controller, event bus, dependency-injection framework, second representation or sandbox.
- **workbench:** render operation request/result events and criterion proof citations through the existing Run-event/review surfaces; read-only; no new screen, aggregate, transport object, status algebra or retry authority.

### Step 3 — P3 `validation-standard.md`, `work-lifecycle.md`

- **validation-standard:** QA admission uses the signed `criterionProofs` bindings and `criterionProofCitations` with cumulative AND and exact lineage; citations name only exact proof-event identities offered to the reviewer for that criterion/target, and unoffered, future, wrong-kind, foreign or lineage-mismatched citations are rejected (post-review V5/V7 `GATE_PASSED` cannot be cited by the earlier `REVIEW_PASSED`); a no-op member's proof unavailability is a hold with exact reason, never a silent skip, fabricated proof or invented failure; existing human recovery path owns the hold. Keep existing test-design constraints and do not authorize a test campaign.
- **work-lifecycle §2.4:** add the local consequence that automatic QA settlement can hold on unavailable proof for a criteria-bearing no-op member while all-no-op completion remains terminal; no automatic transition or waiver.

### Step 4 — WorkItem consistency and definition of done

After the canonical commits land, update this WorkItem:

1. In `implementation-plan.md`, change the status from "implementation-ready once the ... pins are codified" to unconditional **implementation-ready**, and allocate the codification work as the completed first task in the task table and the `order-tasks` block (or record it explicitly as a completed prerequisite with its paths and refs). Remove wording that still calls the work blocked.
2. In `solution-design.md`, update the status and closing note to say the owner codification is complete.
3. Verify every resolved pin from "Requirement/design traceability" appears in its canonical owner with no contradiction, including the signed task-block carrier, bootstrap grandfathering, reviewer proof-event visibility and observer-result classification. If any pin is missing or contradicted, stop and fix the doc set before declaring done.

**Done means:** all seven canonical documents edited and committed in P6 → P4 → P3 order, the full change set audited against pinned originals, the WorkItem status updated, and no production code or test changed. Only then may implementation task T1 begin.
