<!-- Order template: change-r2-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION -->

# 0.6.0 functional design addendum — minimum concurrent execution and agent instruction delta

**Status:** revised preparatory functional design, not admitted R2. Supersedes the over-scoped draft at prior Git history. The Work request and accepted post-UAT R1 remain prerequisites. This document defines only the required behavioral delta; existing canonical requirements remain binding by reference.

## P2 intent and R1 factual basis

[Work request](work-request.md) owns operator intent; [research](research.md) supplies the factual basis (E01–E35 and supporting observations). The following deltas define observable product behavior; permanent meaning remains at the cited canonical owners.

## Functional authority disposition ledger

| Requirement | Disposition | Canonical owner |
|---|---|---|
| F01 | DELTA | GW-DOC-WORK-LIFECYCLE |
| F02 | DELTA | GW-DOC-SPECIFICATION-STANDARD |
| F03 | DELTA | GW-DOC-LIFECYCLE-CONTEXT |
| F04 | DELTA | GW-DOC-WORKBENCH-UX |
| F05 | DELTA | GW-DOC-LIFECYCLE-CONTEXT; GW-DOC-WORKBENCH-UX; GW-DOC-MARKDOWN-WORKBENCH; GW-DOC-OPENCODE-INTEGRATION; GW-DOC-CANONICAL-CONTRACTS (contract realization in DESIGN) |

## Required observable outcome/delta

**F01 — Concurrent execution.** Multiple approved WorkItems and multiple eligible independent tasks in each progress simultaneously under bounded capacity. Refill available slots promptly, permitting both levels of concurrency rather than monopolization by one plan. Task-local failure, cancellation or retry cannot interrupt unrelated approved work; independent siblings may progress despite a local blocker. Approval-wide authority/scope return remains approval-wide; derive aggregate blocked/active meaning from current Approval tasks. Preserve dependency eligibility, exact task/Run/Approval and candidate-set identity, isolation, causal role/validation/retry chain, stage order, upstream returns and single current Acceptance. No old Approval may progress after an upstream return or into new sign-off. DESIGN D01/D03 own realization.

**F02 — Parallel-efficient planning.** PLAN decomposes approved work into the minimum sufficient cohesive tasks, maximizing safe independent execution while avoiding needless fragmentation, redundant context and unjustified sequential dependencies. Each task remains independently executable and verifiable from the immutable Approval baseline; tightly coupled cumulative changes remain ordered internal steps of one task. Use the existing signed task contract. R3 rejects unsafe independence, conflicting effects, unneeded serial edges, unsupported execution assumptions and excessive duplication. Do not invent dependency kinds or a new graph contract.

**F03 — Context efficiency.** Each implementation role receives minimum-sufficient applicable signed authority and causal role/failure/candidate context, retaining complete Approval integrity, freshness and protected-path policy. Missing required material fails closed. DESIGN D02 owns selection and identity. No unrelated pre-signoff prompt change is required.

**F04 — Concurrent operation in existing Workbench.** Existing queue and Implementation master/detail must accurately show multiple active plans/tasks, task progress and blockers and permit exact eligible task start, active Run cancellation and blocked-task recovery. Preserve current/historical distinction, task selection, navigation and existing Acceptance behavior; adapt only consumers demonstrably affected by singular assumptions. No new dashboard, header redesign, dependency editor, metrics UI or independent control plane.

**F05 — Governed application-wide workflow prompts and discipline skills.** Ship useful, evaluated editable application-wide method defaults for each existing AI workflow step/role and the minimum required discipline coverage. Two independent concerns: Skills owns reusable Markdown methodology; Workflows owns each existing category/step's prompt reference and applicable skill references. Edit one skill once; assign it to several steps without copying its text. Each category's step assignment is independently editable. Common prompts may share one resource; editing a shared prompt must visibly identify all affected steps. Required skills always apply; conditional skills apply only on explicit exact project/concern matches against current WorkItem concerns (pre-signoff) or signed task concerns (execution). Multiple matches are deduplicated. No AI guessing, global assumed concern-name taxonomy or new work kind. Shipped defaults work without project setup; additional specialist selection is explicit, not inferred. Use existing Settings with separate Skills and Workflows destinations and existing Markdown editing. Inspect actual bound instruction/skill versions and Order-submitted prompt for the exact Run/turn in existing Technical Context/Evidence. Edits apply to new admission chains only, not active or historical work; existing authoritative freshness, signed scope, output protocol, permissions and verification remain binding. Managed skills provide methodology, not additional provider permissions or tools. Trusted Console capabilities remain separately governed.

## Acceptance criteria

| Requirement | Minimum proof |
|---|---|
| F01 | Actual simultaneous execution of four independent tasks, two in each of two distinct approved WorkItems, under the proposed four-slot limit; demonstrate that overlap both for two Approvals against the same configured repository and across configured repositories (separate candidate sets, no combined correctness claim); dependency and admission refusal, capacity refill, task-local failure/cancel, restart, stale approval and exactly-once terminal/aggregate transitions. All existing verification and Acceptance law still holds. Cover the D03 transition matrix: sign-off, ordinary and QA execution, continuation gaps, mixed blocked/active, exact Resume, all-no-op, last-task race, stale return/new approval, source mutation and shutdown/restart. |
| F02 | Representative plan uses existing task contract, genuine parallel opportunities, no unnecessary serial edges, no unsafe overlap, dependency on another task's candidate bytes or joint correctness claim that separate candidate verification cannot establish; R3 rejects invalid decomposition. |
| F03 | Actual model request for Builder/Reviewer/Remediator omits unrelated signed material while retaining every deterministically selected mandatory/common/task reference, scope protection, role evidence and complete closure integrity. Compare authority projection and method selection separately with matched inputs; compare serial/concurrent execution with identical selected context/methods and final combined behavior; no loss of correctness. |
| F04 | Existing queue and master/detail show concurrent activity and exact task/Run controls, including blocked/active siblings, stale/historical selection, navigation and responsive/keyboard/theme regression. No false candidate acceptance or unrelated action target. |
| F05 | Every admitted existing AI category/step/role has a shipped nonempty evaluated default; edit skill once and reference from multiple independently editable assignments; shared-prompt impact visible; exact required/conditional concern matching, unrelated and unmapped concern omission, mixed-scope deduplication, invalid/missing resource reference rejection; obsolete project/concern selectors remain visibly inactive and never disable unrelated work; save/expected-hash conflict without runtime restart; new chain uses edited revision, existing stage attempt, task/role/retry/QA chain and historical evidence stay bound across restart; explicit first governed admission for eligible legacy tasks/QA preserves prior evidence without fabricating a historical prompt; actual prepared/submitted/unknown distinction and exact final prompt including machine contract/repair, selected method identities and separately observed native capability identity; unchanged authority, scope, permission and verification; no unneeded injected skill text. Fresh install and upgrade preserve valid saved edits. |

Measure matched representative serial vs concurrent execution elapsed time and actual token expenditure where provider usage is available; otherwise distinguish measured prompt size from token/billing estimates. Prove positive overlap, less avoidable context and improved elapsed time without weakening verification. Use the matched-workload protocol in DESIGN D02.2: positive actual overlap, strictly less avoidable injected input on the materiality case and lower end-to-end elapsed time on the overlap case, with unchanged required correctness. Real token expenditure is measured only from available provider usage, not inferred from fixture payload length. No telemetry product or arbitrary percentage target. Confirm representative workload and feasibility after UAT.

## Scope/exclusions

Only required changes to planning/context, concurrent admission and exact task/Run lifecycle, governed instruction defaults/editing/inspection, and affected presentation/transport/verification. No general-purpose agent builder, marketplace/import, arbitrary skill creation/deletion, external Library management, workflow transition editor, new work kind, condition DSL or override hierarchy. No material dependency transport, integrated candidate composition engine, graph editor, new priority/fairness policy, quotas, resource reservation subsystem or capacity UI. Preserve existing signed task and candidate-set semantics, authority and verification. Any new state, schema, migration or configuration mechanism requires the minimum-change justification and owner disposition in DESIGN; F05 admits only the required instruction configuration and evidence delta. No unrelated lifecycle redesign, provider change or automatic delivery.

## Failure/negative behavior

F01–F05 and their acceptance criteria own the changed negative behavior. Existing failure classification, freshness and validation remain binding under the referenced authorities. Unsafe independent execution returns to PLAN or stays coupled within one task; additional functional scope requires an explicit owner decision.

## Material compatibility/security/performance constraints

REFERENCE existing GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-PROJECT-GOVERNANCE-INTEGRATION, GW-DOC-VALIDATION-STANDARD, GW-DOC-OPENCODE-INTEGRATION, GW-DOC-MINIMUM-CHANGE and repository delivery. Existing semantic pins and historical evidence remain unchanged. Do not duplicate them as new functional requirements. Existing proof must be retained; add targeted concurrent-path evidence only.

## Open product/authority questions

The accepted post-UAT baseline and canonical owner reconciliation remain prerequisites for R2 admission. DESIGN D01–D05 owns candidate technical decisions and required feasibility/qualification. No additional product scope is authorized; demonstrated incompatibility returns to its owning stage.